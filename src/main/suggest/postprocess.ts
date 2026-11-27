import type { SuggestionLength } from '../db/repos/settings';

export function extractPartialWord(before: string): string {
  const match = before.match(/([A-Za-z0-9'_'-]+)$/);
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

  const maxCheck = Math.min(60, before.length, out.length);
  for (let len = maxCheck; len >= 4; len--) {
    const tail = before.slice(-len);
    if (out.startsWith(tail)) {
      return out.slice(len);
    }
  }

  const partial = extractPartialWord(before);
  if (partial.length >= 2 && out.toLowerCase().startsWith(partial.toLowerCase())) {
    return out.slice(partial.length);
  }

  return out;
}

function repeatsLastThreeWords(before: string, suggestion: string): boolean {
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

  if (beforeWords.length < 3 || suggWords.length < 3) return false;
  const lastThree = beforeWords.slice(-3).join(' ');
  const firstThree = suggWords.slice(0, 3).join(' ');
  return lastThree === firstThree;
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

  // 2. Drop if model repeats the last 3+ words verbatim
  if (repeatsLastThreeWords(before, text)) return '';

  // 3. Strip echoed prefix / partial word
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

  // 5. Cut to configured suggestion length
  text = trimToLength(text, length);

  // 6. Drop empty, punctuation-only, or 3-word repetition
  const trimmed = text.trim();
  if (!trimmed) return '';
  if (/^[\p{P}\p{S}\s]+$/u.test(trimmed)) return '';
  if (repeatsLastThreeWords(before, text)) return '';

  return text;
}
