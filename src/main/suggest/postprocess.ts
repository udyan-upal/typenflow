import type { SuggestionLength } from '../db/repos/settings';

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

function extractLastWord(before: string): string {
  const match = before.trimEnd().match(/([A-Za-z0-9'_'-]+)$/);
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

function stripPrefixEcho(raw: string, before: string): { text: string; strippedPartialWord: boolean } {
  if (!before || !raw) return { text: raw, strippedPartialWord: false };
  let out = raw.replace(BLOCK_CURSOR_RE, '');

  // Strip common chat-model prefixes like "-> " or "Continuation: "
  out = out.replace(/^\s*(?:->|→|Continuation:)\s*/i, (m) => (/^\s/.test(m) ? ' ' : ''));

  // 1. Exact tail overlap (4..60 chars)
  const maxCheck = Math.min(60, before.length, out.length);
  for (let len = maxCheck; len >= 4; len--) {
    const tail = before.slice(-len);
    if (out.startsWith(tail)) {
      return { text: out.slice(len), strippedPartialWord: false };
    }
  }

  // 2. Repeated last word (handles both "commit" -> "commit now" AND "commit" -> " commit" / " commit now")
  const lastWord = extractLastWord(before);
  if (lastWord.length >= 2) {
    const trimmedLeading = out.replace(/^\s+/, '');
    const lowerTrimmed = trimmedLeading.toLowerCase();
    const lowerLast = lastWord.toLowerCase();

    if (lowerTrimmed === lowerLast) {
      // Pure duplicate of the last word (e.g. "commit" -> "commit" or " commit")
      return { text: '', strippedPartialWord: false };
    }

    if (
      lowerTrimmed.startsWith(lowerLast) &&
      trimmedLeading.length > lastWord.length &&
      /[\s,.;:!?)]/.test(trimmedLeading[lastWord.length])
    ) {
      // Model echoed the last word followed by a separator + continuation (e.g. "commit" -> " commit now")
      return { text: trimmedLeading.slice(lastWord.length), strippedPartialWord: false };
    }
  }

  // 3. Partial word echo right at caret (e.g. "comm" -> "commit now" => "it now")
  const partial = extractPartialWord(before);
  if (partial.length >= 2 && out.toLowerCase().startsWith(partial.toLowerCase())) {
    return { text: out.slice(partial.length), strippedPartialWord: true };
  }

  return { text: out, strippedPartialWord: false };
}

function repeatsLastWords(before: string, suggestion: string): boolean {
  const beforeWords = before
    .toLowerCase()
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  const suggWords = suggestion
    .toLowerCase()
    .trim()
    .split(/\s+/)
    .filter(Boolean);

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

function trimToLength(text: string, length: SuggestionLength): string {
  if (length === 'sentence') {
    const match = text.match(/^([\s\S]*?[.?!])(?:\s|$)/);
    if (match) return match[1];
    return takeWords(text, 18);
  }
  const maxWords = length === 'short' ? 3 : 8;
  return takeWords(text, maxWords);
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
  length: SuggestionLength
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
      if (
        (rawHadLeadingSpace || textHasLeadingSpace) &&
        /^[A-Za-z0-9("“']/.test(trimmedStart)
      ) {
        text = ' ' + trimmedStart;
      } else if (!textHasLeadingSpace && looksLikeStandaloneWordStart(trimmedStart)) {
        text = ' ' + trimmedStart;
      }
    }
  }

  // 4b. Capitalize first letter when starting a new sentence after . ! ?
  if (/[.!?]["”')\]]*\s*$/.test(before)) {
    text = text.replace(/^(\s*)([a-z])/, (_m, ws: string, ch: string) => `${ws}${ch.toUpperCase()}`);
  }

  // 5. Cut to configured suggestion length
  text = trimToLength(text, length);

  // 6. Drop empty, punctuation-only, or repeated words
  const trimmed = text.trim();
  if (!trimmed) return '';
  if (/^[\p{P}\p{S}\s]+$/u.test(trimmed)) return '';
  if (repeatsLastWords(before, text)) return '';

  return text;
}
