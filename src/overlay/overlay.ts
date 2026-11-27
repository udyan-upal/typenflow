type GhostColorPreset = 'auto' | 'mist' | 'sky' | 'lavender';

interface RenderPayload {
  hidden?: boolean;
  text?: string;
  caret?: { x: number; y: number; w: number; h: number };
  font?: { size: number; family: string; color?: [number, number, number] } | null;
  ghostColor?: GhostColorPreset;
  placement?: 'inline' | 'pill';
}

const GHOST_PRESET_COLORS: Record<Exclude<GhostColorPreset, 'auto'>, string> = {
  mist: 'rgba(156, 163, 175, 0.72)',
  sky: 'rgba(125, 211, 252, 0.76)',
  lavender: 'rgba(196, 181, 253, 0.78)',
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

  if (!payload || payload.hidden || !payload.text) {
    root.className = 'overlay-root hidden';
    root.textContent = '';
    return;
  }

  const isPill = payload.placement === 'pill';
  root.className = isPill ? 'overlay-root pill' : 'overlay-root';
  root.textContent = '';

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

  if (payload.font && payload.font.family) {
    span.style.fontFamily = `"${payload.font.family}", -apple-system, BlinkMacSystemFont, sans-serif`;
  }

  const preset = payload.ghostColor ?? 'auto';
  if (preset !== 'auto' && preset in GHOST_PRESET_COLORS) {
    span.style.color = GHOST_PRESET_COLORS[preset];
  } else if (payload.font && Array.isArray(payload.font.color) && payload.font.color.length >= 3) {
    const [r, g, b] = payload.font.color.map((c) => Math.round(Math.max(0, Math.min(1, c)) * 255));
    span.style.color = `rgba(${r}, ${g}, ${b}, ${isPill ? 0.72 : 0.42})`;
  }

  const hint = document.createElement('span');
  hint.className = 'tab-hint';
  hint.textContent = '⇥';

  root.appendChild(span);
  root.appendChild(hint);
});

export {};
