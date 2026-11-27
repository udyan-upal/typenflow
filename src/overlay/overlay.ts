interface RenderPayload {
  hidden?: boolean;
  text?: string;
  caret?: { x: number; y: number; w: number; h: number };
  font?: { size: number; family: string; color?: [number, number, number] } | null;
}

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

  root.className = 'overlay-root';
  root.textContent = '';

  const span = document.createElement('span');
  span.className = 'ghost-text';
  span.textContent = payload.text;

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

  if (payload.font && Array.isArray(payload.font.color) && payload.font.color.length >= 3) {
    const [r, g, b] = payload.font.color.map((c) => Math.round(Math.max(0, Math.min(1, c)) * 255));
    span.style.color = `rgba(${r}, ${g}, ${b}, 0.42)`;
  }

  const hint = document.createElement('span');
  hint.className = 'tab-hint';
  hint.textContent = '⇥';

  root.appendChild(span);
  root.appendChild(hint);
});

export {};
