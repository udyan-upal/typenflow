import type { SuggestionLength } from '../db/repos/settings';

export function extractPartialWord(before: string): string {
  const match = before.match(/([A-Za-z0-9'_'-]+)$/);
  return match ? match[1] : '';
}

function extractLastWord(before: string): string {
  const match = before.trimEnd().match(/([A-Za-z0-9'_'-]+)$/);
  return match ? match[1] : '';
}

function stripQuotes(text: string): string {
  let out = text.trimStart();
  if (
    (out.startsWith('"') && out.endsWith('"')) ||
    (out.startsWith('“') && out.endsWith('”')) ||
    (out.startsWith("'") && out.endsWith("'"))
  ) {
    out = out.slice(1, -1);
  }
  return out;
}

function stripPrefixEcho(raw: string, before: string): string {
  if (!before || !raw) return raw;
  let out = raw.replace(/^▌+/, '');

  // Strip common chat-model prefixes like "-> " or "Continuation: "
  out = out.replace(/^(?:->|→|Continuation:)\s*/i, '');

  // 1. Exact tail overlap (4..60 chars)
  const maxCheck = Math.min(60, before.length, out.length);
  for (let len = maxCheck; len >= 4; len--) {
    const tail = before.slice(-len);
    if (out.startsWith(tail)) {
      return out.slice(len);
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
      return '';
    }

    if (
      lowerTrimmed.startsWith(lowerLast) &&
      trimmedLeading.length > lastWord.length &&
      /[\s,.;:!?)]/.test(trimmedLeading[lastWord.length])
    ) {
      // Model echoed the last word followed by a separator + continuation (e.g. "commit" -> " commit now")
      return trimmedLeading.slice(lastWord.length);
    }
  }

  // 3. Partial word echo right at caret (e.g. "comm" -> "commit now" => "it now")
  const partial = extractPartialWord(before);
  if (partial.length >= 2 && out.toLowerCase().startsWith(partial.toLowerCase())) {
    return out.slice(partial.length);
  }

  return out;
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

export function postProcessSuggestion(
  raw: string,
  before: string,
  length: SuggestionLength
): string {
  if (!raw) return '';

  // 1. Strip surrounding quotes first, then cut at first newline (v1 single-line)
  let text = stripQuotes(raw.trim());
  text = (text.split(/\r?\n/)[0] ?? '').replace(/^["“']+|["”']+$/g, '');

  // 2. Drop if model repeats the last 2-3+ words verbatim
  if (repeatsLastWords(before, text)) return '';

  // 3. Strip echoed prefix / repeated last word / partial word
  text = stripPrefixEcho(text, before);

  // 4. Normalize leading space relative to `before`
  const beforeEndsWithSpace = /\s$/.test(before);
  const beforeEndsWithWord = /[A-Za-z0-9,.;:!?)]$/.test(before);
  const partialWord = extractPartialWord(before);

  if (beforeEndsWithSpace) {
    text = text.replace(/^\s+/, '');
  } else if (
    beforeEndsWithWord &&
    !partialWord &&
    /^[A-Za-z0-9]/.test(text)
  ) {
    text = ' ' + text;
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
