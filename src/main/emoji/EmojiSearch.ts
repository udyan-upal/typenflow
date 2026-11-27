import { EMOJI_DATA, type EmojiEntry } from './emojiData';

export interface EmojiTriggerMatch {
  query: string;
  /** Number of characters to backspace (`:` + query length). */
  replaceLen: number;
}

export interface EmojiCandidate {
  emoji: string;
  shortcode: string;
  name: string;
}

const TRIGGER_REGEX = /(?:^|\s):([a-z0-9_+\-]{2,30})$/i;

export function matchEmojiTrigger(before: string): EmojiTriggerMatch | null {
  const match = before.match(TRIGGER_REGEX);
  if (!match) return null;
  const query = match[1].toLowerCase();
  return {
    query,
    replaceLen: query.length + 1, // include leading ':'
  };
}

export class EmojiSearch {
  private recency = new Map<string, number>();
  private tick = 0;

  constructor(private readonly entries: EmojiEntry[] = EMOJI_DATA) {}

  recordUsage(emoji: string): void {
    this.tick += 1;
    this.recency.set(emoji, this.tick);
  }

  search(query: string, limit: number = 5): EmojiCandidate[] {
    const q = query.trim().toLowerCase();
    if (q.length < 2) return [];

    const scored: Array<{ entry: EmojiEntry; score: number }> = [];

    for (const entry of this.entries) {
      const code = entry.shortcode.toLowerCase();
      const name = entry.name.toLowerCase();
      const aliases = (entry.aliases ?? []).map((a) => a.toLowerCase());

      let baseScore = 0;
      if (code === q || aliases.includes(q)) {
        baseScore = 1000;
      } else if (code.startsWith(q) || aliases.some((a) => a.startsWith(q))) {
        baseScore = 700 - Math.min(200, code.length);
      } else if (name.startsWith(q)) {
        baseScore = 500;
      } else if (code.includes(q) || aliases.some((a) => a.includes(q))) {
        baseScore = 300;
      } else if (name.includes(q)) {
        baseScore = 150;
      } else {
        continue;
      }

      const recentBoost = (this.recency.get(entry.emoji) ?? 0) * 50;
      scored.push({ entry, score: baseScore + recentBoost });
    }

    scored.sort((a, b) => b.score - a.score);

    return scored.slice(0, limit).map(({ entry }) => ({
      emoji: entry.emoji,
      shortcode: entry.shortcode,
      name: entry.name,
    }));
  }
}
