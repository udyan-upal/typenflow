import type { AppKind } from '../db/repos/appRules';

/**
 * Never change these casually: both values are part of the suggestion cache key so a
 * behaviour change cannot keep serving results produced by the previous rules.
 */
export const GUARD_VERSION = 'g1';

export type DropReason =
  | 'model-skip'
  | 'echo-context'
  | 'echo-window-title'
  | 'repeat-last-words'
  | 'duplicate-word'
  | 'starts-with-punctuation'
  | 'ends-mid-word'
  | 'low-information'
  | 'too-long'
  | 'verify-reject';

export interface AssessmentInput {
  /** Field text before the caret (any length; the guard only reads the tail). */
  before: string;
  /** Field text after the caret on the current line and below. */
  after: string;
  /** Opt-in transcript / OCR text shown on screen. Background only. */
  externalText?: string;
  windowTitle?: string;
  kind: AppKind;
  maxWords: number;
}

/** Tokens that are too common to count as an echo on their own. */
const STOP_WORDS = new Set([
  'a',
  'an',
  'and',
  'as',
  'at',
  'be',
  'but',
  'by',
  'for',
  'from',
  'i',
  'in',
  'is',
  'it',
  'not',
  'of',
  'on',
  'or',
  'so',
  'that',
  'the',
  'this',
  'to',
  'was',
  'we',
  'with',
  'you',
]);

const URL_OR_EMAIL_RE =
  /(https?:\/\/|www\.|[\w.+-]+@[\w-]+\.[a-z]{2,}\b|\b[\w-]+\.(?:com|io|dev|ai|org|net)\b)/i;

/**
 * Lowercase, unify quotes/dashes, and reduce punctuation to single spaces so that
 * `"Of data"`, `"of  data"` and `"of data."` compare equal.
 */
export function normalizeForMatch(text: string): string {
  return text
    .replace(/[\u2018\u2019\u02bc]/g, "'")
    .replace(/[\u201c\u201d]/g, '"')
    .replace(/[\u2013\u2014]/g, ' ')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}']+/gu, ' ')
    .trim()
    .replace(/\s+/g, ' ');
}

/** Normalized word tokens (punctuation dropped). */
export function tokenizeForMatch(text: string): string[] {
  const normalized = normalizeForMatch(text);
  return normalized ? normalized.split(' ') : [];
}

/** True for `<skip>`, `skip`, `none`, `n/a` — the model's "nothing to add" sentinel. */
export function isSkipSentinel(text: string): boolean {
  return /^\s*[<[]?\s*(?:skip|none|n\/a)\s*[>\]]?\s*$/i.test(text);
}

/**
 * True while a streaming delta could still become `<skip>`. Used to hold the paint
 * back so the sentinel never flashes on screen.
 */
export function shouldHoldBackForSkip(partial: string): boolean {
  const t = partial.trim().toLowerCase();
  if (!t) return false;
  if (t === 'skip') return true;
  if (!t.startsWith('<')) return false;
  return /^<?\s*s?k?i?p?\s*>?$/i.test(t) || t.startsWith('<skip');
}

function containsRun(haystack: string[], run: string[]): boolean {
  if (run.length === 0 || haystack.length === 0) return false;
  for (let i = 0; i + run.length <= haystack.length; i++) {
    let matched = true;
    for (let j = 0; j < run.length; j++) {
      if (haystack[i + j] !== run[j]) {
        matched = false;
        break;
      }
    }
    if (matched) return true;
  }
  return false;
}

/** Longest contiguous slice of `needle` that appears verbatim in `haystack`. */
function longestRun(haystack: string[], needle: string[]): string[] {
  let best: string[] = [];
  for (let start = 0; start < needle.length; start++) {
    for (let end = start + best.length + 1; end <= needle.length; end++) {
      const run = needle.slice(start, end);
      if (containsRun(haystack, run)) {
        best = run;
      } else {
        break;
      }
    }
  }
  return best;
}

function nonStopCount(tokens: string[]): number {
  return tokens.filter((t) => !STOP_WORDS.has(t)).length;
}

function startsWithBadPunctuation(text: string): boolean {
  return /^[,.;:)\]%]/.test(text) || /^[?!]/.test(text);
}

function hasAdjacentDuplicate(tokens: string[]): boolean {
  for (let i = 1; i < tokens.length; i++) {
    if (tokens[i] === tokens[i - 1]) return true;
  }
  return false;
}

function echoIn(candidate: string[], haystack: string[], allowPartialOverlap: boolean): boolean {
  if (candidate.length === 0 || haystack.length === 0) return false;

  // Short outputs: require the whole candidate to appear, otherwise a single common
  // word would kill every legitimate two-word suggestion.
  if (candidate.length <= 3) {
    return containsRun(haystack, candidate);
  }

  // Any three-word run that is not made only of stop words.
  for (let i = 0; i + 3 <= candidate.length; i++) {
    const run = candidate.slice(i, i + 3);
    if (run.every((t) => STOP_WORDS.has(t))) continue;
    if (containsRun(haystack, run)) return true;
  }

  // A long consecutive copy with only a couple of new words bolted on.
  if (!allowPartialOverlap) return false;
  const run = longestRun(haystack, candidate);
  const copied = nonStopCount(run);
  const total = nonStopCount(candidate);
  return copied >= 2 && total > 0 && copied / total >= 0.6;
}

function contextHaystack(input: AssessmentInput): string[] {
  return [
    ...tokenizeForMatch(input.before.slice(-600)),
    ...tokenizeForMatch(input.after.slice(0, 200)),
    ...tokenizeForMatch(input.externalText ?? ''),
  ];
}

function hasEchoReason(candidate: string[], input: AssessmentInput): DropReason | null {
  const title = tokenizeForMatch(input.windowTitle ?? '');
  if (title.length >= 2 && echoIn(candidate, title, false)) return 'echo-window-title';

  if (echoIn(candidate, contextHaystack(input), true)) return 'echo-context';
  return null;
}

function repeatLastWords(candidate: string[], beforeTokens: string[]): boolean {
  if (candidate.length < 2 || beforeTokens.length < 2) return false;
  const lastTwo = beforeTokens.slice(-2);
  return candidate[0] === lastTwo[0] && candidate[1] === lastTwo[1];
}

/**
 * Fast check for streaming deltas. Deliberately never reports a drop, never writes a
 * negative cache entry, and skips `ends-mid-word` so valid words are not hidden while
 * they are still arriving.
 */
export function isStreamPaintable(partial: string, input: AssessmentInput): boolean {
  const text = partial.trim();
  if (!text) return false;
  if (isSkipSentinel(text) || shouldHoldBackForSkip(text)) return false;
  if (startsWithBadPunctuation(text)) return false;

  const tokens = tokenizeForMatch(text);
  if (tokens.length === 0) return false;
  if (hasAdjacentDuplicate(tokens)) return false;
  if (hasEchoReason(tokens, input)) return false;

  return true;
}

/**
 * Authoritative check, run once the model has finished (or on cache/remainder reuse).
 * Returns the reason to drop, or `null` when the suggestion is worth showing.
 */
export function assessFinal(candidate: string, input: AssessmentInput): DropReason | null {
  if (isSkipSentinel(candidate)) return 'model-skip';

  const tokens = tokenizeForMatch(candidate);
  if (tokens.length === 0) return 'low-information';

  if (hasAdjacentDuplicate(tokens)) return 'duplicate-word';

  const text = candidate.trim();
  if (startsWithBadPunctuation(text)) return 'starts-with-punctuation';

  const beforeTokens = tokenizeForMatch(input.before.slice(-600));
  if (repeatLastWords(tokens, beforeTokens)) return 'repeat-last-words';

  const echo = hasEchoReason(tokens, input);
  if (echo) return echo;

  // A single word the user already wrote, or a link/mail address, is never useful.
  if (tokens.length === 1 && beforeTokens.slice(-10).includes(tokens[0])) {
    return 'low-information';
  }
  if (URL_OR_EMAIL_RE.test(text)) return 'low-information';

  const lastToken = tokens[tokens.length - 1] ?? '';
  if (/^[a-z]$/.test(lastToken) && lastToken !== 'a' && lastToken !== 'i') {
    return 'ends-mid-word';
  }
  if (/[-']$/.test(text)) return 'ends-mid-word';

  if (tokens.length > input.maxWords) return 'too-long';

  return null;
}
