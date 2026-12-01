type GhostColorPreset = 'auto' | 'mist' | 'sky' | 'lavender' | 'bronze';

interface TypoPayload {
  word: string;
  back: number;
  len: number;
  fix: string;
  trail: string;
  partial: boolean;
}

interface EmojiCandidate {
  emoji: string;
  shortcode: string;
  name: string;
}

interface RenderPayload {
  hidden?: boolean;
  mode?: 'ghost' | 'typo' | 'emoji';
  text?: string;
  alternatives?: string[];
  typo?: TypoPayload | null;
  emojis?: EmojiCandidate[];
  selectedEmojiIndex?: number;
  caret?: { x: number; y: number; w: number; h: number };
  font?: { size: number; family: string; color?: [number, number, number] } | null;
  ghostColor?: GhostColorPreset;
  placement?: 'inline' | 'pill';
}

const GHOST_PRESET_COLORS: Record<Exclude<GhostColorPreset, 'auto'>, string> = {
  mist: 'rgba(156, 163, 175, 0.72)',
  sky: 'rgba(125, 211, 252, 0.76)',
  lavender: 'rgba(196, 181, 253, 0.78)',
  bronze: 'rgba(207, 160, 114, 0.78)',
};

declare global {
  interface Window {
    overlayAPI: {
      onRender: (cb: (payload: RenderPayload) => void) => void;
    };
  }
}

const root = document.getElementById('root');

window.overlayAPI.onRender((payload) => {
  if (!root) return;

  if (!payload || payload.hidden) {
    root.className = 'overlay-root hidden';
    root.textContent = '';
    return;
  }

  root.className = 'overlay-root';
  root.textContent = '';

  const mode = payload.mode ?? 'ghost';

  // 1. Typo correction pill: `teh → the ⇥`
  if (mode === 'typo' && payload.typo) {
    const pill = document.createElement('div');
    pill.className = 'floating-card typo-pill';

    const wrong = document.createElement('span');
    wrong.className = 'typo-wrong';
    wrong.textContent = payload.typo.word;

    const arrow = document.createElement('span');
    arrow.className = 'typo-arrow';
    arrow.textContent = '→';

    const fix = document.createElement('span');
    fix.className = 'typo-fix';
    fix.textContent = payload.typo.fix;

    const hint = document.createElement('span');
    hint.className = 'tab-hint';
    hint.textContent = '⇥';

    pill.append(wrong, arrow, fix, hint);
    root.appendChild(pill);
    return;
  }

  // 2. Emoji picker list
  if (mode === 'emoji' && payload.emojis && payload.emojis.length > 0) {
    const list = document.createElement('div');
    list.className = 'floating-card emoji-list';
    const selectedIdx = payload.selectedEmojiIndex ?? 0;

    payload.emojis.forEach((item, idx) => {
      const row = document.createElement('div');
      row.className = idx === selectedIdx ? 'emoji-row selected' : 'emoji-row';

      const num = document.createElement('span');
      num.className = 'alt-num';
      num.textContent = String(idx + 1);

      const glyph = document.createElement('span');
      glyph.className = 'emoji-char';
      glyph.textContent = item.emoji;

      const code = document.createElement('span');
      code.className = 'emoji-code';
      code.textContent = `:${item.shortcode}:`;

      row.append(num, glyph, code);
      list.appendChild(row);
    });

    root.appendChild(list);
    return;
  }

  // 3. Ghost text + optional 1–5 word alternatives bar
  const hasText = Boolean(payload.text);
  const hasAlts = Boolean(payload.alternatives && payload.alternatives.length > 0);
  if (!hasText && !hasAlts) {
    root.className = 'overlay-root hidden';
    return;
  }

  if (hasText && payload.text) {
    const isPill = payload.placement === 'pill';
    const line = document.createElement('div');
    line.className = isPill ? 'ghost-line pill' : 'ghost-line';

    if (!isPill && payload.caret && payload.caret.h > 0) {
      line.style.height = `${Math.round(payload.caret.h)}px`;
      line.style.paddingTop = '1px';
    }

    const span = document.createElement('span');
    span.className = 'ghost-text';
    span.textContent = isPill ? payload.text.trimStart() : payload.text;

    const fontSize =
      payload.font && payload.font.size > 0
        ? payload.font.size
        : payload.caret && payload.caret.h > 0
          ? Math.max(11, Math.round(payload.caret.h * 0.78))
          : 14;

    span.style.fontSize = `${fontSize}px`;

    if (payload.font?.family) {
      span.style.fontFamily = `"${payload.font.family}", -apple-system, BlinkMacSystemFont, sans-serif`;
    }

    const preset = payload.ghostColor ?? 'auto';
    if (preset !== 'auto' && preset in GHOST_PRESET_COLORS) {
      span.style.color = GHOST_PRESET_COLORS[preset];
    } else if (
      payload.font &&
      Array.isArray(payload.font.color) &&
      payload.font.color.length >= 3
    ) {
      const [r, g, b] = payload.font.color.map((c) =>
        Math.round(Math.max(0, Math.min(1, c)) * 255),
      );
      span.style.color = `rgba(${r}, ${g}, ${b}, ${isPill ? 0.72 : 0.42})`;
    }

    const hint = document.createElement('span');
    hint.className = 'tab-hint';
    hint.textContent = '⇥';

    line.append(span, hint);
    root.appendChild(line);
  }

  if (hasAlts && payload.alternatives) {
    const bar = document.createElement('div');
    bar.className = 'floating-card alts-bar';

    payload.alternatives.slice(0, 5).forEach((word, idx) => {
      const item = document.createElement('span');
      item.className = 'alt-item';

      const num = document.createElement('span');
      num.className = 'alt-num';
      num.textContent = String(idx + 1);

      const label = document.createElement('span');
      label.textContent = word;

      item.append(num, label);
      bar.appendChild(item);
    });

    root.appendChild(bar);
  }
});

export {};
