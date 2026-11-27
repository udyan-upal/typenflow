import { PASSWORD_MANAGER_BUNDLE_IDS } from '../db/repos/appRules';

const SECRET_PATTERNS: RegExp[] = [
  // OpenAI / Anthropic / Stripe / generic sk- keys
  /\bsk-[A-Za-z0-9_-]{16,}\b/g,
  // GitHub tokens
  /\bgh[pousr]_[A-Za-z0-9]{20,}\b/g,
  // AWS Access Key IDs
  /\bAKIA[0-9A-Z]{16}\b/g,
  // Google API keys
  /\bAIza[0-9A-Za-z_-]{20,}\b/g,
  // Slack tokens
  /\bxox[baprs]-[0-9A-Za-z-]{10,}\b/g,
  // JWTs
  /\beyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g,
  // Long hex strings (>= 24 chars)
  /\b[a-fA-F0-9]{24,}\b/g,
  // Long high-entropy base64/token-like strings (>= 24 chars containing both letters & digits)
  /\b(?=[A-Za-z0-9+/=_-]{24,}\b)(?=.*[A-Za-z])(?=.*\d)[A-Za-z0-9+/=_-]{24,}\b/g,
];

export function passesLuhn(digits: string): boolean {
  if (digits.length < 13 || digits.length > 19) return false;
  let sum = 0;
  let shouldDouble = false;
  for (let i = digits.length - 1; i >= 0; i--) {
    let d = digits.charCodeAt(i) - 48;
    if (d < 0 || d > 9) return false;
    if (shouldDouble) {
      d *= 2;
      if (d > 9) d -= 9;
    }
    sum += d;
    shouldDouble = !shouldDouble;
  }
  return sum % 10 === 0;
}

function stripCreditCardNumbers(text: string): string {
  return text.replace(/\b(?:\d[ -]?){13,19}\b/g, (match) => {
    const digits = match.replace(/\D/g, '');
    return passesLuhn(digits) ? '' : match;
  });
}

export function sanitizeWritingSegment(text: string, bundleId?: string): string | null {
  if (bundleId && PASSWORD_MANAGER_BUNDLE_IDS.has(bundleId)) {
    return null;
  }

  let cleaned = text;
  for (const re of SECRET_PATTERNS) {
    cleaned = cleaned.replace(re, ' ');
  }
  cleaned = stripCreditCardNumbers(cleaned);

  // Normalize whitespace
  cleaned = cleaned.replace(/\s+/g, ' ').trim();

  // Require at least 3 real words
  const words = cleaned.split(/\s+/).filter((w) => /[A-Za-z0-9]/.test(w));
  if (words.length < 3) {
    return null;
  }

  return cleaned;
}
