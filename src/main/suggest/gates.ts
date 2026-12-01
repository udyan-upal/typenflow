import type { AppSettings } from '../db/repos/settings';
import type { HelperContext } from '../helper/types';
import type { AppDecision } from '../rules/AppRules';
import { extractPartialWord } from './postprocess';

export interface GateResult {
  pass: boolean;
  reason?: string;
}

/** Recent field history used by the precision gates. All optional: pure callers work. */
export interface GateHistory {
  /** `before` value of the last time a model request was scheduled in this field. */
  lastRequestBefore?: string;
  lastRequestAt?: number;
  /** `before` value of the last request that was dropped by the quality gate. */
  lastDropBefore?: string;
  lastDropAt?: number;
  /** Option+Tab (or any explicit user trigger) relaxes the soft precision gates. */
  manual?: boolean;
  /** The user is typing through a suggestion already on screen; do not re-gate it. */
  typingThrough?: boolean;
  now?: number;
}

const SEARCH_FIELD_DESC_RE = /\b(search|address|url|find|filter|username|email|login)\b/i;
const URL_TAIL_RE = /(https?:\/\/\S*|www\.\S*)$/i;
const EMAIL_TAIL_RE = /\S+@\S*$/;
/**
 * Punctuation, symbols and emoji only — nothing new to continue from. Plain whitespace is
 * deliberately excluded: a trailing space is the word boundary where the next suggestion
 * matters most, and blocking it would freeze the pipeline mid-sentence.
 */
const NO_INFO_DELTA_RE = /^[\p{P}\p{S}]+$/u;

export function shouldSuggest(
  ctx: HelperContext,
  settings: AppSettings,
  appDecision: AppDecision,
  history: GateHistory = {},
): GateResult {
  if (!settings.enabled) {
    return { pass: false, reason: 'disabled' };
  }

  if (!appDecision.allowed) {
    return { pass: false, reason: appDecision.reason ?? 'app-disallowed' };
  }

  if (ctx.role === 'AXSecureTextField' || ctx.subrole === 'AXSecureTextField') {
    return { pass: false, reason: 'secure-field' };
  }

  // Never complete in search/address inputs: a wrong ghost there is pure noise.
  if (ctx.subrole === 'AXSearchField') {
    return { pass: false, reason: 'search-field' };
  }
  if (ctx.role === 'AXTextField' && SEARCH_FIELD_DESC_RE.test(ctx.desc || '')) {
    return { pass: false, reason: 'search-or-url-field' };
  }

  if (!ctx.caret) {
    return { pass: false, reason: 'no-caret' };
  }

  if (ctx.selLen > 0) {
    return { pass: false, reason: 'selection-non-empty' };
  }

  // Do not show ghost text over existing text on the same line
  const restOfLine = (ctx.after || '').split('\n')[0];
  if (restOfLine.trim().length > 0) {
    return { pass: false, reason: 'text-after-caret' };
  }

  // Require at least 2 non-whitespace characters before the caret
  const nonSpaceCount = ctx.before.replace(/\s+/g, '').length;
  if (nonSpaceCount < 2) {
    return { pass: false, reason: 'too-short' };
  }

  // Wait for a space right after sentence-ending punctuation
  if (/[.!?]$/.test(ctx.before)) {
    return { pass: false, reason: 'after-sentence-punctuation' };
  }

  if (URL_TAIL_RE.test(ctx.before) || EMAIL_TAIL_RE.test(ctx.before)) {
    return { pass: false, reason: 'url-or-email' };
  }

  // Soft precision gates: an explicit trigger (Option+Tab) overrides all of them,
  // and they never interrupt typing through a suggestion that is already on screen.
  if (!history.manual && !history.typingThrough) {
    const partialWord = extractPartialWord(ctx.before);
    const alternativesAvailable = settings.alternatives && (ctx.wordCompletions?.length ?? 0) > 0;
    if (partialWord.length > 0 && partialWord.length < 3 && !alternativesAvailable) {
      return { pass: false, reason: 'short-partial-word' };
    }

    // Repainting a suggestion for the same text after only spaces/punctuation/emoji
    // is always noise; wait for an actual new word.
    const lastBefore = history.lastRequestBefore;
    if (lastBefore && ctx.before.startsWith(lastBefore)) {
      const delta = ctx.before.slice(lastBefore.length);
      if (delta.length > 0 && NO_INFO_DELTA_RE.test(delta)) {
        return { pass: false, reason: 'no-new-info' };
      }
    }

    const now = history.now ?? Date.now();
    if (
      history.lastDropBefore === ctx.before &&
      typeof history.lastDropAt === 'number' &&
      now - history.lastDropAt < 1500
    ) {
      return { pass: false, reason: 'recent-drop-jitter' };
    }
  }

  return { pass: true };
}
