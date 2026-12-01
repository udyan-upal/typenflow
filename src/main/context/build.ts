import type { AppKind } from '../db/repos/appRules';

export type ExternalSource = 'transcript' | 'screen';

/**
 * Budgeted, typed context handed to the prompt builder. Everything here is bounded so a
 * long document or a noisy transcript can never blow up the prompt (and the latency).
 */
export interface SuggestionContext {
  /** Text the model must continue from. */
  stage: string;
  meta: {
    kind: AppKind;
    appName: string;
    windowTitle: string;
    /** Placeholder / element description, when the helper exposes one. */
    hint?: string;
  };
  /** Background-only text (opt-in transcript or OCR). Never copied into the output. */
  external?: { source: ExternalSource; text: string };
  /** A link or attachment the user is about to share, extracted from `external`. */
  reference?: string;
  /** Style samples from the same app kind, opt-in via `settings.learn`. */
  style: string[];
  /** Preferred terms, deduped against the stage. */
  vocab: string[];
  /** Weak context from the next line(s); never rendered under the caret. */
  afterParagraph?: string;
}

export interface ContextBuildInput {
  before: string;
  after: string;
  appName: string;
  kind: AppKind;
  windowTitle?: string;
  hint?: string;
  external?: { source: ExternalSource; text: string };
  styleSamples?: string[];
  vocabTerms?: string[];
}

/** Total characters allowed across all prompt blocks (static instructions excluded). */
export const CONTEXT_BUDGET_CHARS = 1200;
const STAGE_MAX = 400;
const EXTERNAL_MAX = 600;
const AFTER_MAX = 200;
const STYLE_MAX = 120;
const MAX_STYLE_SAMPLES = 2;
const MAX_VOCAB_TERMS = 12;

function splitSentences(text: string): string[] {
  return text
    .split(/(?<=[.!?…]["'”’)\]]?)\s+/)
    .map((sentence) => sentence.trim())
    .filter(Boolean);
}

/** Keep the tail of `text`, cut on a word boundary. */
function tailWords(text: string, max: number): string {
  const trimmed = text.trim();
  if (trimmed.length <= max) return trimmed;
  let cut = trimmed.slice(trimmed.length - max);
  const space = cut.search(/\s/);
  if (space > 0 && space < 60) cut = cut.slice(space + 1);
  return cut.trimStart();
}

/** Keep the head of `text`, cut on a word boundary. */
function headWords(text: string, max: number): string {
  const trimmed = text.trim();
  if (trimmed.length <= max) return trimmed;
  let cut = trimmed.slice(0, max);
  const space = cut.lastIndexOf(' ');
  if (space > 40) cut = cut.slice(0, space);
  return cut.trimEnd();
}

/**
 * The caret owns the sentence: continue the current sentence, pulling in the previous
 * one only when the current one is too short to carry meaning on its own.
 */
export function buildStage(before: string): string {
  const text = before.replace(/\s+$/, '');
  if (!text.trim()) return '';

  const lines = text
    .split(/\n+/)
    .map((line) => line.trim())
    .filter(Boolean);
  const line = lines[lines.length - 1] ?? text.trim();
  const sentences = splitSentences(line);

  let stage = sentences[sentences.length - 1] ?? line;
  if (stage.length < 40 && sentences.length > 1) {
    stage = `${sentences[sentences.length - 2]} ${stage}`;
  }
  // A line that starts lowercase is a wrapped continuation, not a new item/heading.
  if (stage.length < 40 && lines.length > 1 && /^[a-z]/.test(stage)) {
    stage = `${lines[lines.length - 2]} ${stage}`;
  }
  return tailWords(stage, STAGE_MAX);
}

/**
 * Only text strictly after the current line. Ghost text is never drawn over existing
 * characters, so the rest of the caret's own line is intentionally ignored.
 */
export function extractAfterParagraph(after: string): string | undefined {
  const lines = after.split('\n');
  if (lines.length < 2) return undefined;
  const rest = lines.slice(1).join('\n').trim();
  if (!rest) return undefined;
  return headWords(rest, AFTER_MAX);
}

const DOMAIN_RE =
  /(https?:\/\/\S+|www\.\S+|\b[\w-]+(?:\.[\w-]+)*\.(?:com|io|dev|ai|org|net|co|app|so)\b)/i;

/**
 * Pull the link/attachment the user is about to share out of the external text, with a
 * little surrounding title context. OCR flattens the window, so this is the only reliable
 * way to tell the model what the message is about.
 */
export function extractReference(text?: string): string | undefined {
  const flat = text?.replace(/\s+/g, ' ').trim();
  if (!flat) return undefined;

  const match = DOMAIN_RE.exec(flat);
  if (!match || match.index === undefined) return undefined;

  const before = flat.slice(0, match.index).trimEnd().split(' ').filter(Boolean);
  const after = flat
    .slice(match.index + match[0].length)
    .trimStart()
    .split(' ')
    .filter(Boolean);

  const reference = [...before.slice(-10), match[0], ...after.slice(0, 6)]
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!reference) return undefined;
  return reference.length > 240 ? `${reference.slice(0, 240).trimEnd()}…` : reference;
}

function uniqueTerms(terms: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of terms) {
    const term = raw.trim();
    if (!term) continue;
    const key = term.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(term);
  }
  return out;
}

export function buildSuggestionContext(input: ContextBuildInput): SuggestionContext {
  const stage = buildStage(input.before);

  const meta: SuggestionContext['meta'] = {
    kind: input.kind,
    appName: input.appName,
    windowTitle: (input.windowTitle ?? '').slice(0, 120),
  };
  const hint = input.hint?.trim();
  if (hint) meta.hint = hint.slice(0, 80);

  const externalText = input.external?.text.trim();
  // A link or attachment the user is about to send is the strongest signal we have.
  // It is derived from the external block, so it gets budget priority over it.
  const reference = extractReference(externalText);

  const metaChars = meta.appName.length + meta.windowTitle.length + (meta.hint?.length ?? 0);
  let remaining = CONTEXT_BUDGET_CHARS - stage.length - metaChars - (reference?.length ?? 0);

  let external: SuggestionContext['external'];
  if (externalText && remaining > 0) {
    const text = headWords(externalText, Math.min(EXTERNAL_MAX, remaining));
    if (text) {
      external = { source: input.external?.source ?? 'screen', text };
      remaining -= text.length;
    }
  }

  const style: string[] = [];
  if (remaining > 0) {
    for (const sample of (input.styleSamples ?? []).slice(0, MAX_STYLE_SAMPLES)) {
      const text = headWords(sample, Math.min(STYLE_MAX, remaining));
      if (!text) continue;
      style.push(text);
      remaining -= text.length;
      if (remaining <= 0) break;
    }
  }

  const contextLower = `${stage} ${external?.text ?? ''}`.toLowerCase();
  const vocab: string[] = [];
  if (remaining > 0) {
    for (const term of uniqueTerms(input.vocabTerms ?? [])) {
      if (vocab.length >= MAX_VOCAB_TERMS) break;
      if (contextLower.includes(term.toLowerCase())) continue;
      // +1 for the separator when the terms are joined in the prompt.
      if (term.length + 1 > remaining) break;
      vocab.push(term);
      remaining -= term.length + 1;
    }
  }

  let afterParagraph: string | undefined;
  const afterCandidate = extractAfterParagraph(input.after);
  if (afterCandidate && remaining > 0) {
    afterParagraph = headWords(afterCandidate, Math.min(AFTER_MAX, remaining));
  }

  const context: SuggestionContext = { stage, meta, style, vocab };
  if (external) context.external = external;
  if (reference) context.reference = reference;
  if (afterParagraph) context.afterParagraph = afterParagraph;
  return context;
}

/** Characters the assembled context will cost in the prompt (for tests/diagnostics). */
export function estimateContextChars(context: SuggestionContext): number {
  return (
    context.stage.length +
    context.meta.appName.length +
    context.meta.windowTitle.length +
    (context.meta.hint?.length ?? 0) +
    (context.external?.text.length ?? 0) +
    (context.reference?.length ?? 0) +
    context.style.reduce((sum, sample) => sum + sample.length, 0) +
    context.vocab.reduce((sum, term) => sum + term.length, 0) +
    (context.afterParagraph?.length ?? 0)
  );
}
