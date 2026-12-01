import type { VocabKind } from '../db/repos/vocab';

const STOP_WORDS = new Set([
  'the',
  'be',
  'to',
  'of',
  'and',
  'a',
  'in',
  'that',
  'have',
  'i',
  'it',
  'for',
  'not',
  'on',
  'with',
  'he',
  'as',
  'you',
  'do',
  'at',
  'this',
  'but',
  'his',
  'by',
  'from',
  'they',
  'we',
  'say',
  'her',
  'she',
  'or',
  'an',
  'will',
  'my',
  'one',
  'all',
  'would',
  'there',
  'their',
  'what',
  'so',
  'up',
  'out',
  'if',
  'about',
  'who',
  'get',
  'which',
  'go',
  'me',
  'when',
  'make',
  'can',
  'like',
  'time',
  'no',
  'just',
  'him',
  'know',
  'take',
  'into',
  'year',
  'your',
  'good',
  'some',
  'could',
  'them',
  'see',
  'other',
  'than',
  'then',
  'now',
  'look',
  'only',
  'come',
  'its',
  'over',
  'think',
  'also',
  'back',
  'after',
  'use',
  'two',
  'how',
  'our',
  'work',
  'first',
  'well',
  'way',
  'even',
  'new',
  'want',
  'because',
  'any',
  'these',
  'give',
  'day',
  'most',
  'us',
  'is',
  'are',
  'was',
  'were',
  'been',
  'has',
  'had',
  'did',
  'does',
  'very',
  'here',
  'more',
  'much',
  'should',
  'need',
  'please',
  'thanks',
  'thank',
  'hello',
]);

export interface ExtractedTerm {
  term: string;
  kind: VocabKind;
}

/**
 * Extracts likely personal vocabulary from a sanitized writing segment:
 * - Capitalized proper nouns / product names (not at start of sentence)
 * - CamelCase, snake_case, hyphenated, or technical identifiers
 * - Non-stopword domain terms (>= 5 chars)
 */
export function extractVocabTerms(segment: string): ExtractedTerm[] {
  const results: ExtractedTerm[] = [];
  const seen = new Set<string>();

  const rawTokens = segment.split(/\s+/).filter(Boolean);

  for (let i = 0; i < rawTokens.length; i++) {
    const token = rawTokens[i].replace(/^[^A-Za-z0-9_@#-]+|[^A-Za-z0-9_+-]+$/g, '');
    if (token.length < 3 || token.length > 36) continue;
    if (/^\d+$/.test(token)) continue;

    const lower = token.toLowerCase();
    if (STOP_WORDS.has(lower)) continue;

    const prevToken = i > 0 ? rawTokens[i - 1] : '';
    const isSentenceStart = i === 0 || /[.!?]["”')\]]*$/.test(prevToken);

    // 1. CamelCase, snake_case, or kebab-case technical term (e.g. "CGEventTap", "mlx-lm", "useEffect")
    if (
      /[a-z][A-Z]/.test(token) ||
      (token.includes('-') && token.length >= 4) ||
      (token.includes('_') && token.length >= 4)
    ) {
      if (!seen.has(token)) {
        seen.add(token);
        results.push({ term: token, kind: 'word' });
      }
      continue;
    }

    // 2. Mid-sentence capitalized proper name (e.g. "Upal", "Notion")
    if (!isSentenceStart && /^[A-Z][a-zA-Z0-9]{2,}$/.test(token)) {
      if (!seen.has(token)) {
        seen.add(token);
        results.push({ term: token, kind: 'name' });
      }
      continue;
    }

    // 3. Longer domain-specific lowercase word (>= 6 chars)
    if (/^[a-z]{6,}$/.test(token)) {
      if (!seen.has(lower)) {
        seen.add(lower);
        results.push({ term: lower, kind: 'word' });
      }
    }
  }

  return results;
}
