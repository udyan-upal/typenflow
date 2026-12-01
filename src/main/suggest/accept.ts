export interface WordSplit {
  head: string;
  rest: string;
}

/**
 * Splits off the next word (leading whitespace + word + trailing punctuation)
 * so pressing Tab accepts word-by-word cleanly.
 */
export function splitNextWord(suggestion: string): WordSplit {
  const match = suggestion.match(/^(\s*\S+)/);
  if (!match) return { head: suggestion, rest: '' };
  const head = match[1];
  const rest = suggestion.slice(head.length);
  return { head, rest };
}

/**
 * Checks whether newly typed text (diff between previous `before` and current `before`)
 * matches the prefix of the currently shown suggestion.
 * Returns the trimmed remaining suggestion if it matches, or `null` if it diverged.
 */
export function matchTypeThrough(
  prevBefore: string,
  nextBefore: string,
  currentSuggestion: string,
): string | null {
  if (!currentSuggestion) return null;
  if (nextBefore.length <= prevBefore.length) return null;
  if (!nextBefore.startsWith(prevBefore)) return null;

  const typed = nextBefore.slice(prevBefore.length);
  if (!typed) return null;

  if (currentSuggestion.startsWith(typed)) {
    return currentSuggestion.slice(typed.length);
  }
  return null;
}

export function countWords(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  return trimmed.split(/\s+/).length;
}
