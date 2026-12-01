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
    'You are an inline autocomplete engine for macOS.',
    'Predict ONLY the next words that naturally continue what the user has already typed, starting immediately at the end of the text before the cursor.',
    'Strict rules:',
    '1. NEVER repeat the last word or phrase before the cursor.',
    '2. Output ONLY the raw continuation — no quotes, no cursor symbols, no commentary, no labels, no markdown.',
    '3. Include a leading space when starting a new word after a completed word; omit the leading space only when finishing a partial word or adding punctuation.',
    '4. Match the exact context, topic, language, tone, and casing of the existing text and window title.',
    '5. If the text before the cursor ends a sentence (. ! ?), begin a new sentence with a capital letter.',
    `6. Stay on a single line and keep it concise (max ${maxWords} words).`,
    'Examples:',
    'Text before cursor: "Thanks for send" -> ing over the updated slides',
    'Text before cursor: "commit" ->  the latest changes and push',
    'Text before cursor: "Used with purpose. " -> It helps you stay focused.',
  ].join('\n');
}

export function buildAppleUserPrompt(req: CompletionRequest): string {
  const lines: string[] = [];
  const appLabel = req.app.name || req.app.bundleId;
  lines.push(`App: ${appLabel} (${req.app.kind})`);

  if (req.app.windowTitle && req.app.windowTitle.trim().length > 0) {
    lines.push(`Window: ${req.app.windowTitle.trim().slice(0, 120)}`);
  }

  if (req.personal.aboutMe && req.personal.aboutMe.trim().length > 0) {
    lines.push(`Author: ${req.personal.aboutMe.trim().slice(0, 200)}`);
  }

  if (req.personal.vocab.length > 0) {
    lines.push(`Preferred terms: ${req.personal.vocab.slice(0, 30).join(', ')}`);
  }

  if (req.screenContext && req.screenContext.trim().length > 0) {
    lines.push(
      `Visible screen context (for background understanding only): ${req.screenContext.trim().slice(0, 800)}`,
    );
  }

  const beforeTail = req.before.slice(-1500);
  const afterHead = req.after.slice(0, 300);

  lines.push(`Text before cursor: ${beforeTail}`);
  if (afterHead.trim().length > 0) {
    lines.push(`Text after cursor: ${afterHead}`);
  }
  lines.push(
    'Continue directly from the end of "Text before cursor" without repeating the last word:',
  );
  return lines.join('\n');
}
