const { app, BrowserWindow, Menu, Tray, nativeImage, screen } = require('electron');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const readline = require('node:readline');

const HELPER_PATH = path.join(__dirname, 'build', 'typenflow-helper');

let tray = null;
let overlayWin = null;
let helperProc = null;

const state = {
  paused: false,
  mode: 'hello', // 'hello' | 'apple' | 'dot'
  trusted: false,
  macos: '',
  fm: 'unknown',
  activeApp: '',
  suggestion: '',
  keepRemainderUntil: 0,
  lastCtx: null,
  debounceTimer: null,
  activeFmReqId: null,
  fmReqSeq: 0,
};

// MARK: - Helper Bridge

function sendHelper(obj) {
  if (!helperProc || !helperProc.stdin || helperProc.stdin.destroyed) return;
  helperProc.stdin.write(`${JSON.stringify(obj)}\n`);
}

function disarmHelper() {
  sendHelper({
    c: 'state',
    tab: false,
    shiftTab: false,
    digits: 0,
    arrows: false,
    enter: false,
    esc: false,
  });
}

function armHelperForSuggestion() {
  sendHelper({
    c: 'state',
    tab: true,
    shiftTab: true,
    digits: 0,
    arrows: false,
    enter: false,
    esc: true,
  });
}

function startHelper() {
  if (!fs.existsSync(HELPER_PATH)) {
    console.error(`[typenflow] Helper binary missing at ${HELPER_PATH}. Run: pnpm run build:helper`);
    return;
  }

  helperProc = spawn(HELPER_PATH, [], {
    stdio: ['pipe', 'pipe', 'pipe'],
  });

  const rl = readline.createInterface({ input: helperProc.stdout });
  rl.on('line', (line) => {
    if (!line.trim()) return;
    try {
      const msg = JSON.parse(line);
      handleHelperMessage(msg);
    } catch (err) {
      console.error('[typenflow] Failed to parse helper JSON:', line);
    }
  });

  helperProc.stderr.on('data', (chunk) => {
    console.error('[helper stderr]', chunk.toString().trim());
  });

  helperProc.on('exit', (code, signal) => {
    console.log(`[typenflow] Helper exited (code=${code}, signal=${signal})`);
    helperProc = null;
  });
}

// MARK: - Overlay Window

function createOverlayWindow() {
  overlayWin = new BrowserWindow({
    width: 600,
    height: 44,
    x: 0,
    y: 0,
    show: false,
    frame: false,
    transparent: true,
    focusable: false,
    hasShadow: false,
    resizable: false,
    movable: false,
    skipTaskbar: true,
    type: 'panel',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  overlayWin.setAlwaysOnTop(true, 'screen-saver');
  overlayWin.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  overlayWin.setIgnoreMouseEvents(true);
  overlayWin.loadFile(path.join(__dirname, 'overlay.html'));
}

function hideOverlay() {
  state.suggestion = '';
  cancelPendingFm();
  disarmHelper();
  if (overlayWin && !overlayWin.isDestroyed()) {
    overlayWin.webContents.send('overlay:render', { hidden: true });
    overlayWin.hide();
  }
}

function showOverlayAtCaret(ctx, payload) {
  if (!overlayWin || overlayWin.isDestroyed() || !ctx || !ctx.caret) return;

  const caret = ctx.caret;
  const display = screen.getDisplayNearestPoint({
    x: Math.round(caret.x),
    y: Math.round(caret.y),
  });
  const workArea = display.workArea;

  const winWidth = payload.mode === 'dot' ? 24 : 560;
  const winHeight = Math.max(28, Math.round(caret.h) + 12);

  let x = Math.round(caret.x);
  let y = Math.round(caret.y - 2);

  if (payload.mode === 'dot') {
    x = Math.round(caret.x - 4);
    y = Math.round(caret.y + caret.h / 2 - 4);
  }

  // Clamp to display work area
  x = Math.max(workArea.x, Math.min(x, workArea.x + workArea.width - winWidth));
  y = Math.max(workArea.y, Math.min(y, workArea.y + workArea.height - winHeight));

  overlayWin.setBounds({ x, y, width: winWidth, height: winHeight }, false);
  overlayWin.webContents.send('overlay:render', {
    hidden: false,
    mode: payload.mode,
    text: payload.text || '',
    font: ctx.font || null,
    caret,
  });
  overlayWin.showInactive();
}

// MARK: - Suggestion Helpers (M0 Spike)

function splitNextWord(suggestion) {
  const match = suggestion.match(/^(\s*\S+[^\s]*)/);
  if (!match) return { head: suggestion, rest: '' };
  const head = match[1];
  const rest = suggestion.slice(head.length);
  return { head, rest };
}

function cancelPendingFm() {
  if (state.debounceTimer) {
    clearTimeout(state.debounceTimer);
    state.debounceTimer = null;
  }
  if (state.activeFmReqId) {
    sendHelper({ c: 'fm.cancel', id: state.activeFmReqId });
    state.activeFmReqId = null;
  }
}

function shouldSuggest(ctx) {
  if (state.paused) return false;
  if (!ctx || !ctx.caret) return false;
  if (ctx.selLen > 0) return false;

  // Only suggest when rest of current line after caret is empty/whitespace
  const afterLine = (ctx.after || '').split('\n')[0];
  if (afterLine.trim().length > 0) return false;

  return true;
}

function handleContext(ctx) {
  state.lastCtx = ctx;

  // Log lightweight context summary for M0 debugging (without dumping full text)
  console.log(
    `[ctx #${ctx.seq}] app=${ctx.bundleId} role=${ctx.role} beforeLen=${ctx.before.length} caret=(${Math.round(ctx.caret.x)},${Math.round(ctx.caret.y)},h=${Math.round(ctx.caret.h)})`
  );

  if (!shouldSuggest(ctx)) {
    hideOverlay();
    return;
  }

  // After a Tab (next-word) accept, keep the remaining suggestion and move it to the new caret
  if (state.suggestion && Date.now() < state.keepRemainderUntil) {
    showOverlayAtCaret(ctx, { mode: 'ghost', text: state.suggestion });
    armHelperForSuggestion();
    return;
  }
  state.keepRemainderUntil = 0;

  if (state.mode === 'dot') {
    disarmHelper();
    showOverlayAtCaret(ctx, { mode: 'dot' });
    return;
  }

  if (state.mode === 'hello') {
    const needsLeadingSpace = ctx.before.length > 0 && !/\s$/.test(ctx.before);
    const ghost = needsLeadingSpace ? ' hello world' : 'hello world';
    state.suggestion = ghost;
    showOverlayAtCaret(ctx, { mode: 'ghost', text: ghost });
    armHelperForSuggestion();
    return;
  }

  if (state.mode === 'apple') {
    if (ctx.before.trim().length < 2) {
      hideOverlay();
      return;
    }
    cancelPendingFm();
    state.debounceTimer = setTimeout(() => {
      const reqId = `fm_${++state.fmReqSeq}`;
      state.activeFmReqId = reqId;
      state.suggestion = '';
      const beforeTail = ctx.before.slice(-1200);
      sendHelper({
        c: 'fm.generate',
        id: reqId,
        instructions:
          'You are an autocomplete engine. Continue the user text from the cursor. Output ONLY the continuation, no quotes, no explanation. Single line, max 8 words.',
        prompt: `App: ${ctx.bundleId}\nText before cursor: ${beforeTail}`,
        maxTokens: 20,
        temperature: 0.2,
      });
    }, 180);
  }
}

function handleKey(msg) {
  if (msg.k === 'esc') {
    hideOverlay();
    return;
  }

  if (!state.suggestion) {
    hideOverlay();
    return;
  }

  if (msg.k === 'tab') {
    const { head, rest } = splitNextWord(state.suggestion);
    console.log(`[accept word] "${head}" (remaining: "${rest}")`);
    sendHelper({ c: 'insert', text: head, back: 0 });
    if (rest.length > 0) {
      state.suggestion = rest;
      state.keepRemainderUntil = Date.now() + 600;
      showOverlayAtCaret(state.lastCtx, { mode: 'ghost', text: rest });
      armHelperForSuggestion();
    } else {
      state.keepRemainderUntil = 0;
      hideOverlay();
    }
    return;
  }

  if (msg.k === 'shifttab' || msg.k === 'grave') {
    const full = state.suggestion;
    console.log(`[accept all via ${msg.k}] "${full}"`);
    state.keepRemainderUntil = 0;
    hideOverlay();
    sendHelper({ c: 'insert', text: full, back: 0 });
  }
}

function handleHelperMessage(msg) {
  switch (msg.t) {
    case 'ready':
      state.trusted = Boolean(msg.trusted);
      state.macos = msg.macos || '';
      state.fm = msg.fm || 'unknown';
      console.log(`[typenflow] Helper ready: macOS ${state.macos}, trusted=${state.trusted}, fm=${state.fm}`);
      updateTrayMenu();
      if (state.fm === 'available') {
        sendHelper({ c: 'fm.prewarm' });
      }
      break;

    case 'perm':
      state.trusted = Boolean(msg.trusted);
      console.log(`[typenflow] Accessibility trust changed: ${state.trusted}`);
      updateTrayMenu();
      break;

    case 'app':
      state.activeApp = msg.name || msg.bundleId || '';
      updateTrayMenu();
      break;

    case 'ctx':
      handleContext(msg);
      break;

    case 'noctx':
      hideOverlay();
      break;

    case 'typing':
    case 'mouse':
    case 'focus':
      hideOverlay();
      break;

    case 'key':
      handleKey(msg);
      break;

    case 'fm.delta':
      if (msg.id && msg.id.startsWith('test_')) {
        process.stdout.write(msg.text || '');
        return;
      }
      if (msg.id !== state.activeFmReqId) return;
      state.suggestion = (state.suggestion + (msg.text || '')).split('\n')[0];
      if (state.suggestion.trim().length > 0 && state.lastCtx) {
        showOverlayAtCaret(state.lastCtx, { mode: 'ghost', text: state.suggestion });
        armHelperForSuggestion();
      }
      break;

    case 'fm.done':
      if (msg.id && msg.id.startsWith('test_')) {
        process.stdout.write('\n[typenflow] FoundationModels test complete.\n');
        return;
      }
      if (msg.id === state.activeFmReqId) {
        state.activeFmReqId = null;
      }
      break;

    case 'fm.error':
      console.error(`[fm.error ${msg.id}] ${msg.msg}`);
      if (msg.id === state.activeFmReqId) {
        state.activeFmReqId = null;
      }
      break;

    case 'log':
      console.log(`[helper] ${msg.m}`);
      break;

    default:
      break;
  }
}

// MARK: - Menu Bar Tray

function updateTrayMenu() {
  if (!tray) return;

  const permLabel = state.trusted
    ? 'Accessibility: Granted ✓'
    : 'Accessibility: Not Granted (Click to Prompt)';
  const fmLabel = `Apple Model: ${state.fm}`;

  const menu = Menu.buildFromTemplate([
    { label: `typenflow (M0 Spike) — macOS ${state.macos || '?'}`, enabled: false },
    { label: fmLabel, enabled: false },
    {
      label: permLabel,
      enabled: !state.trusted,
      click: () => sendHelper({ c: 'prompt' }),
    },
    { type: 'separator' },
    {
      label: 'Mode: Ghost Text ("hello world")',
      type: 'radio',
      checked: state.mode === 'hello',
      click: () => {
        state.mode = 'hello';
        hideOverlay();
        updateTrayMenu();
      },
    },
    {
      label: 'Mode: Apple Model (Live FoundationModels)',
      type: 'radio',
      enabled: state.fm === 'available',
      checked: state.mode === 'apple',
      click: () => {
        state.mode = 'apple';
        hideOverlay();
        updateTrayMenu();
      },
    },
    {
      label: 'Mode: Red Caret Dot (Debug)',
      type: 'radio',
      checked: state.mode === 'dot',
      click: () => {
        state.mode = 'dot';
        hideOverlay();
        updateTrayMenu();
      },
    },
    { type: 'separator' },
    {
      label: state.paused ? 'Resume' : 'Pause',
      click: () => {
        state.paused = !state.paused;
        if (state.paused) hideOverlay();
        updateTrayMenu();
      },
    },
    {
      label: 'Test Apple Model (Terminal Log)',
      enabled: state.fm === 'available',
      click: () => {
        const testId = `test_${Date.now()}`;
        console.log(`[typenflow] Running FoundationModels test (${testId})...`);
        sendHelper({
          c: 'fm.generate',
          id: testId,
          instructions: 'Continue the user text from the cursor. Output ONLY the continuation, max 6 words.',
          prompt: 'Thanks for sending over the',
          maxTokens: 16,
          temperature: 0.2,
        });
      },
    },
    { type: 'separator' },
    {
      label: 'Quit typenflow',
      click: () => app.quit(),
    },
  ]);

  tray.setContextMenu(menu);
  tray.setTitle(state.paused ? 'tf ⏸' : 'tf');
}

function createTray() {
  const emptyIcon = nativeImage.createEmpty();
  tray = new Tray(emptyIcon);
  tray.setToolTip('typenflow — M0 Spike');
  updateTrayMenu();
}

// MARK: - App Lifecycle

app.whenReady().then(() => {
  if (app.dock) {
    app.dock.hide();
  }
  createOverlayWindow();
  createTray();
  startHelper();
});

app.on('before-quit', () => {
  sendHelper({ c: 'quit' });
  if (helperProc) {
    helperProc.kill();
  }
});

app.on('window-all-closed', (e) => {
  e.preventDefault();
});
