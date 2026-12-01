import type { AppSettings } from '../db/repos/settings';
import type { HelperContext } from '../helper/types';
import type { AppDecision } from '../rules/AppRules';

export interface GateResult {
  pass: boolean;
  reason?: string;
}

export function shouldSuggest(
  ctx: HelperContext,
  settings: AppSettings,
  appDecision: AppDecision,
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

  return { pass: true };
}
