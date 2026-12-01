import type { SuggestionLength } from '../db/repos/settings';
import { normalizeForMatch } from './quality';

export { normalizeForMatch } from './quality';

// Common standalone function words that are rarely mid-word suffixes when followed by a space.
// Used when the model omits a leading space after a completed word (e.g. "screen" + "of the display").
const STANDALONE_WORD_STARTERS = new Set([
  'of',
  'the',
  'and',
  'for',
  'with',
  'that',
  'this',
  'from',
  'are',
  'was',
  'were',
  'will',
  'would',
  'could',
  'should',
  'have',
  'has',
  'had',
  'does',
  'did',
  'not',
  'but',
  'your',
  'our',
  'their',
  'they',
  'you',
  'when',
  'what',
  'where',
  'which',
  'who',
  'why',
  'how',
  'about',
  'into',
  'over',
  'after',
  'before',
  'between',
  'under',
  'there',
  'here',
  'just',
  'also',
  'only',
  'very',
  'more',
  'most',
  'some',
  'than',
  'then',
  'because',
  'while',
  'until',
  'since',
  'through',
]);

const BLOCK_CURSOR_RE = /[▌▍▎▏█▉▊▋▐▕]+/g;

export function extractPartialWord(before: string): string {
  const match = before.match(/([A-Za-z0-9'_'-]+)$/);
  return match ? match[1] : '';
}

function stripQuotes(text: string): string {
  const leading = text.match(/^[ \t]*/)?.[0] ?? '';
  let body = text.slice(leading.length);
  if (
    (body.startsWith('"') && body.endsWith('"')) ||
    (body.startsWith('“') && body.endsWith('”')) ||
    (body.startsWith("'") && body.endsWith("'"))
  ) {
    body = body.slice(1, -1);
  }
  return leading + body;
}

interface WordSpan {
  norm: string;
  end: number;
}

/** Whitespace words with their normalized form and the offset just past each word. */
function wordSpans(text: string): WordSpan[] {
  const spans: WordSpan[] = [];
  const re = /\S+/g;
  let match = re.exec(text);
  while (match !== null) {
    const norm = normalizeForMatch(match[0]);
    // A token made only of punctuation ("?", "--") carries no words to compare.
    if (norm) spans.push({ norm, end: match.index + match[0].length });
    match = re.exec(text);
  }
  return spans;
}

/**
 * Repair pass for a model that restates the tail of the user's text before continuing.
 * Runs on normalized words so casing and punctuation differences do not slip through,
 * but returns the *original* remainder so the suggestion keeps its spacing.
 */
function stripPrefixEcho(
  raw: string,
  before: string,
): { text: string; strippedPartialWord: boolean } {
  if (!before || !raw) return { text: raw, strippedPartialWord: false };

  let out = raw.replace(BLOCK_CURSOR_RE, '');
  // Strip common chat-model prefixes like "-> " or "Continuation: "
  out = out.replace(/^\s*(?:->|→|Continuation:)\s*/i, (m) => (/^\s/.test(m) ? ' ' : ''));

  const leading = out.match(/^[ \t]*/)?.[0] ?? '';
  const body = out.slice(leading.length);
  const beforeSpans = wordSpans(before);
  const bodySpans = wordSpans(body);

  // 1. Whole-word echo of the last N words (case-insensitive). A single short word is
  //    left alone so a legitimate " the …" continuation is not mangled.
  const maxK = Math.min(12, beforeSpans.length, bodySpans.length);
  for (let k = maxK; k >= 1; k--) {
    const beforeTail = beforeSpans
      .slice(-k)
      .map((s) => s.norm)
      .join(' ');
    const bodyHead = bodySpans
      .slice(0, k)
      .map((s) => s.norm)
      .join(' ');
    if (!beforeTail || beforeTail !== bodyHead) continue;
    if (k === 1) {
      if (bodySpans.length < 2) continue;
      if (bodySpans[0].norm.length < 3) continue;
    }
    return { text: body.slice(bodySpans[k - 1].end), strippedPartialWord: false };
  }

  // 2. Pure duplicate of the last word ("commit" -> "commit" / " commit")
  const lastNorm = beforeSpans[beforeSpans.length - 1]?.norm ?? '';
  if (lastNorm && normalizeForMatch(body) === lastNorm) {
    return { text: '', strippedPartialWord: false };
  }

  // 3. Partial word echo right at the caret (e.g. "comm" -> "commit now" => "it now")
  const partial = extractPartialWord(before);
  if (partial.length >= 2 && body.toLowerCase().startsWith(partial.toLowerCase())) {
    return { text: body.slice(partial.length), strippedPartialWord: true };
  }

  return { text: out, strippedPartialWord: false };
}

function repeatsLastWords(before: string, suggestion: string): boolean {
  const beforeWords = before.toLowerCase().trim().split(/\s+/).filter(Boolean);
  const suggWords = suggestion.toLowerCase().trim().split(/\s+/).filter(Boolean);

  if (beforeWords.length === 0 || suggWords.length === 0) return false;

  // Drop 3+ word repetition
  if (beforeWords.length >= 3 && suggWords.length >= 3) {
    if (beforeWords.slice(-3).join(' ') === suggWords.slice(0, 3).join(' ')) {
      return true;
    }
  }

  // Drop 2-word exact repetition
  if (beforeWords.length >= 2 && suggWords.length >= 2) {
    if (beforeWords.slice(-2).join(' ') === suggWords.slice(0, 2).join(' ')) {
      return true;
    }
  }

  // Drop single-word exact duplicate of the last word
  if (suggWords.length === 1 && beforeWords[beforeWords.length - 1] === suggWords[0]) {
    return true;
  }

  return false;
}

function countWords(text: string): number {
  const trimmed = text.trim();
  return trimmed ? trimmed.split(/\s+/).length : 0;
}

function trimToLength(text: string, length: SuggestionLength, maxWords?: number): string {
  const cap = maxWords ?? (length === 'sentence' ? 18 : length === 'short' ? 3 : 8);

  if (length === 'sentence') {
    const match = text.match(/^([\s\S]*?[.?!])(?:\s|$)/);
    if (match && countWords(match[1]) <= cap) return match[1];
    return takeWords(text, cap);
  }

  return takeWords(text, cap);
}

function takeWords(text: string, maxWords: number): string {
  const leadingSpace = text.match(/^\s*/)?.[0] ?? '';
  const body = text.slice(leadingSpace.length);
  const tokens = body.split(/(\s+)/);
  let words = 0;
  let out = leadingSpace;

  for (const tok of tokens) {
    if (!tok) continue;
    if (/^\s+$/.test(tok)) {
      if (words < maxWords) out += tok;
    } else {
      if (words >= maxWords) break;
      out += tok;
      words += 1;
    }
  }
  return out.trimEnd();
}

function looksLikeStandaloneWordStart(text: string): boolean {
  if (/^I(?:\s|'[a-z])/.test(text)) return true;
  const match = text.match(/^([A-Za-z]+)\s+/);
  if (!match) return false;
  return STANDALONE_WORD_STARTERS.has(match[1].toLowerCase());
}

export function postProcessSuggestion(
  raw: string,
  before: string,
  length: SuggestionLength,
  maxWords?: number,
): string {
  if (!raw) return '';

  // 0. Remove any block-cursor Unicode glyphs (e.g. ▌) anywhere in output and keep first line
  const firstLine = (raw.replace(BLOCK_CURSOR_RE, '').split(/\r?\n/)[0] ?? '').trimEnd();
  if (!firstLine.trim()) return '';

  // Remember whether the model explicitly started with a leading space before quote stripping
  const rawHadLeadingSpace = /^[ \t]/.test(firstLine);

  // 1. Strip surrounding quotes while preserving leading space
  let text = stripQuotes(firstLine).replace(/^([ \t]*)["“']+|["”']+$/g, '$1');

  // 2. Drop if model repeats the last 2-3+ words verbatim
  if (repeatsLastWords(before, text)) return '';

  // 3. Strip echoed prefix / repeated last word / partial word
  const echoResult = stripPrefixEcho(text, before);
  text = echoResult.text;

  // 4. Smart leading space relative to `before`
  const beforeEndsWithSpace = /\s$/.test(before);
  const beforeEndsWithWord = /[A-Za-z0-9,.;:!?)]$/.test(before);
  const partialWord = extractPartialWord(before);
  const textHasLeadingSpace = /^[ \t]/.test(text);
  const trimmedStart = text.trimStart();

  if (beforeEndsWithSpace) {
    text = trimmedStart;
  } else if (beforeEndsWithWord && trimmedStart.length > 0) {
    if (!partialWord && /^[A-Za-z0-9("“']/.test(trimmedStart)) {
      text = ' ' + trimmedStart;
    } else if (partialWord && !echoResult.strippedPartialWord) {
      if ((rawHadLeadingSpace || textHasLeadingSpace) && /^[A-Za-z0-9("“']/.test(trimmedStart)) {
        text = ' ' + trimmedStart;
      } else if (!textHasLeadingSpace && looksLikeStandaloneWordStart(trimmedStart)) {
        text = ' ' + trimmedStart;
      }
    }
  }

  // 4b. Capitalize first letter when starting a new sentence after . ! ?
  if (/[.!?]["”')\]]*\s*$/.test(before)) {
    text = text.replace(
      /^(\s*)([a-z])/,
      (_m, ws: string, ch: string) => `${ws}${ch.toUpperCase()}`,
    );
  }

  // 5. Cut to configured suggestion length (kind-aware cap wins when provided)
  text = trimToLength(text, length, maxWords);

  // 6. Drop empty, punctuation-only, or repeated words
  const trimmed = text.trim();
  if (!trimmed) return '';
  if (/^[\p{P}\p{S}\s]+$/u.test(trimmed)) return '';
  if (repeatsLastWords(before, text)) return '';

  return text;
}
