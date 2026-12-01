import type { AppKind } from '../db/repos/appRules';
import type { SuggestionLength } from '../db/repos/settings';
import { extractReference, type SuggestionContext } from '../context/build';
import type { CompletionRequest } from './types';

/**
 * Version the prompt explicitly. It feeds the suggestion cache key, so a prompt edit can
 * never keep serving text produced by the previous instructions.
 */
export const PROMPT_VERSION = 'p2-kind-policy-1';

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

interface KindPolicy {
  tone: string;
  wordCap: number;
  temperature: number;
  examples: Array<{ stage: string; continuation: string }>;
}

export const KIND_POLICY: Record<AppKind, KindPolicy> = {
  chat: {
    tone: 'casual, contractions, often lowercase, no sign-off',
    wordCap: 4,
    temperature: 0.15,
    examples: [
      { stage: 'that build is finally green ', continuation: ' so we can ship tonight' },
      { stage: 'on my way, just need to ', continuation: ' grab my laptop' },
    ],
  },
  mail: {
    tone: 'polite, complete clause, no greeting unless STAGE is one',
    wordCap: 6,
    temperature: 0.2,
    examples: [
      { stage: 'Thanks for sending over the ', continuation: ' updated proposal' },
      { stage: 'Could you confirm whether ', continuation: ' the invoice was approved' },
    ],
  },
  notes: {
    tone: 'terse; a bullet continuation only if STAGE is a bullet',
    wordCap: 8,
    temperature: 0.2,
    examples: [
      { stage: 'Next step: ', continuation: ' wire the settings toggle' },
      { stage: 'Open question — ', continuation: ' do we keep the cache warm' },
    ],
  },
  browser: {
    tone: 'neutral prose, no marketing filler',
    wordCap: 8,
    temperature: 0.2,
    examples: [
      { stage: 'The main tradeoff is ', continuation: ' latency against accuracy' },
      { stage: 'In practice this means ', continuation: ' the cache stays small' },
    ],
  },
  doc: {
    tone: 'neutral prose, no marketing filler',
    wordCap: 8,
    temperature: 0.2,
    examples: [
      { stage: 'The main tradeoff is ', continuation: ' latency against accuracy' },
      { stage: 'In practice this means ', continuation: ' the cache stays small' },
    ],
  },
  terminal: {
    tone: 'command fragment only, no prose',
    wordCap: 4,
    temperature: 0.15,
    examples: [
      { stage: 'git commit -m ', continuation: '"fix the cache key"' },
      { stage: 'pnpm exec vitest run ', continuation: ' tests/quality.test.ts' },
    ],
  },
  code: {
    tone: 'short technical phrase, no prose',
    wordCap: 4,
    temperature: 0.15,
    examples: [
      { stage: 'refactor the ', continuation: ' suggestion cache' },
      { stage: 'why does ', continuation: ' this test fail' },
    ],
  },
  other: {
    tone: 'neutral prose, match the register of STAGE',
    wordCap: 8,
    temperature: 0.2,
    examples: [
      { stage: 'The next step is ', continuation: ' to verify the guard' },
      { stage: 'I think ', continuation: ' the simpler version wins' },
    ],
  },
};

/** Effective word cap: the user's length setting, clamped by the app kind. */
export function effectiveWordBudget(length: SuggestionLength, kind: AppKind): number {
  return Math.min(maxWordsForLength(length), KIND_POLICY[kind].wordCap);
}

export function maxTokensForWords(words: number): number {
  return Math.ceil(words * 2.5) + 6;
}

export function temperatureForKind(kind: AppKind): number {
  return KIND_POLICY[kind].temperature;
}

/**
 * Static, kind-agnostic instructions. Keeping them identical across apps is what lets
 * `AppleModelService` reuse its prewarmed standby session; kind hints live in the prompt.
 */
export function buildAppleInstructions(): string {
  return [
    'You are an inline autocomplete engine. You continue the text the user is typing.',
    'You receive DATA blocks:',
    '- CONTEXT: background only. Use it for names, topics and references; never repeat its sentences verbatim.',
    '- STAGE: the text that ends at the cursor. Continue from its exact end.',
    'Rules:',
    '1. Output only the continuation: no quotes, labels, commentary, URLs or emoji.',
    '2. Never repeat words that already appear at the end of STAGE.',
    '3. One clause, one line. Respect MAX_WORDS.',
    '4. Add a leading space only when starting a new word; omit it when finishing the word at the cursor.',
    '5. Match the language, register, casing and punctuation of STAGE.',
    '6. If REFERENCE is given, write the message about it: name its subject or say what it is.',
    '7. If there is no clear, useful continuation, output exactly <skip>.',
  ].join('\n');
}

function fallbackStage(before: string): string {
  return (before.trimEnd().split('\n').pop() ?? before).slice(-400).trim();
}

export function buildAppleUserPrompt(req: CompletionRequest): string {
  const kind = req.app.kind;
  const policy = KIND_POLICY[kind];
  const maxWords = effectiveWordBudget(req.length, kind);
  const context: SuggestionContext | undefined = req.context;
  const reference = context?.reference ?? extractReference(req.screenContext) ?? undefined;

  const lines: string[] = [];
  lines.push(
    reference
      ? 'TASK: continue STAGE and make the message about REFERENCE.'
      : 'TASK: continue STAGE from its exact end.',
  );
  lines.push(`APP: ${req.app.name || req.app.bundleId} (${kind})`);
  lines.push(`TONE: ${policy.tone}`);
  lines.push(`MAX_WORDS: ${maxWords}`);
  lines.push('');

  const contextLines: string[] = [];
  const windowTitle = context?.meta.windowTitle ?? req.app.windowTitle ?? '';
  if (windowTitle.trim()) contextLines.push(`Window: ${windowTitle.trim().slice(0, 120)}`);
  if (req.personal.aboutMe?.trim()) {
    contextLines.push(`Author: ${req.personal.aboutMe.trim().slice(0, 200)}`);
  }
  if (context?.meta.hint) contextLines.push(`Field: ${context.meta.hint}`);
  if (context?.external?.text.trim()) {
    const label = context.external.source === 'transcript' ? 'Message history' : 'Visible screen';
    contextLines.push(`${label}: ${context.external.text.trim()}`);
  }
  if (context?.afterParagraph) {
    contextLines.push(`Text after the current line: ${context.afterParagraph}`);
  }
  const style = context?.style ?? [];
  if (style.length > 0) contextLines.push(`Writing samples: ${style.join(' | ')}`);
  const vocab = context?.vocab ?? req.personal.vocab ?? [];
  if (vocab.length > 0) contextLines.push(`Preferred terms: ${vocab.slice(0, 12).join(', ')}`);
  const legacyExternal = !context?.external && req.screenContext?.trim();
  if (legacyExternal)
    contextLines.push(`Visible screen: ${req.screenContext?.trim().slice(0, 800)}`);

  if (contextLines.length > 0) {
    lines.push('CONTEXT (background only; use it for names and topics, never repeat sentences):');
    lines.push(...contextLines);
    lines.push('');
  }

  if (reference) {
    lines.push('REFERENCE (the link or attachment the user is sharing):');
    lines.push(reference);
    lines.push('');
  }

  const stage = (context?.stage ?? fallbackStage(req.before)).trim();
  lines.push('STAGE (text ending at the cursor):');
  lines.push(stage);
  lines.push('');

  lines.push('Examples:');
  for (const example of policy.examples) {
    lines.push(`STAGE: "${example.stage}" -> "${example.continuation.trim()}"`);
  }
  if (kind === 'chat' || kind === 'mail') {
    lines.push('STAGE: "1.32PB of data opensourced by nvidia. guess what ? " -> <skip>');
  }
  lines.push('Output the continuation now:');
  return lines.join('\n');
}

export function buildVerifyPrompt(req: CompletionRequest, candidate: string): string {
  const stage = (req.context?.stage ?? fallbackStage(req.before)).trim();
  return [
    'Decide whether CANDIDATE is a natural next few words immediately continuing STAGE.',
    'Answer only YES or NO.',
    '',
    'STAGE:',
    stage,
    '',
    'CANDIDATE:',
    candidate.trim(),
  ].join('\n');
}
