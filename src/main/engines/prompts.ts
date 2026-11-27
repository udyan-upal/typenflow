import type { CompletionRequest } from './types';
import type { SuggestionLength } from '../db/repos/settings';

export function maxWordsForLength(length: SuggestionLength): number {
  switch (length) {
    case 'short':
      return 3;
    case 'medium':
      return 8;
    case 'sentence':
      return 18;
  }
}

export function maxTokensForLength(length: SuggestionLength): number {
  switch (length) {
    case 'short':
      return 10;
    case 'medium':
      return 20;
    case 'sentence':
      return 36;
  }
}

export function buildAppleInstructions(length: SuggestionLength): string {
  const maxWords = maxWordsForLength(length);
  return [
    'You are an inline autocomplete engine.',
    'Continue the user text directly from the cursor marker ▌.',
    'Output ONLY the continuation text — no quotes, no markdown, no explanation, and do not repeat words already before the cursor.',
    `Match the user's language, tone, and casing. Keep it on a single line, max ${maxWords} words.`,
  ].join(' ');
}

export function buildAppleUserPrompt(req: CompletionRequest): string {
  const lines: string[] = [];
  lines.push(`App: ${req.app.name || req.app.bundleId} (${req.app.kind})`);

  if (req.personal.aboutMe && req.personal.aboutMe.trim().length > 0) {
    lines.push(`Author context: ${req.personal.aboutMe.trim().slice(0, 200)}`);
  }

  if (req.personal.vocab.length > 0) {
    lines.push(`Preferred terms: ${req.personal.vocab.slice(0, 30).join(', ')}`);
  }

  const beforeTail = req.before.slice(-1500);
  const afterHead = req.after.slice(0, 300);

  lines.push(`Text: ${beforeTail}▌${afterHead}`);
  return lines.join('\n');
}
