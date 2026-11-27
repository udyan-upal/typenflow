import { app, BrowserWindow, Menu, Tray, nativeImage, nativeTheme, screen } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import { openDatabase } from './db';
import { AppRulesRepo } from './db/repos/appRules';
import { EventsRepo } from './db/repos/events';
import { AppSettings, SettingsRepo } from './db/repos/settings';
import { AppleEngine } from './engines/AppleEngine';
import { HelperBridge } from './helper/HelperBridge';
import type { HelperMessage } from './helper/types';
import { registerIpcHandlers } from './ipc';
import { AppRulesService } from './rules/AppRules';
import { OverlayRenderPayload, SuggestionEngine } from './suggest/SuggestionEngine';

let tray: Tray | null = null;
let overlayWin: BrowserWindow | null = null;
let settingsWin: BrowserWindow | null = null;
let pauseTimer: NodeJS.Timeout | null = null;

function resolveHelperPath(): string {
  if (app.isPackaged) {
    return path.join(process.resourcesPath, 'typenflow-helper');
  }
  return path.resolve(__dirname, '..', '..', 'build', 'typenflow-helper');
}

function resolveTrayIcon(): Electron.NativeImage {
  const candidates = [
    path.join(process.resourcesPath, 'assets', 'trayTemplate.png'),
    path.resolve(__dirname, '..', 'assets', 'trayTemplate.png'),
    path.resolve(__dirname, '..', '..', 'assets', 'trayTemplate.png'),
  ];
  for (const p of candidates) {
    if (fs.existsSync(p)) {
      const img = nativeImage.createFromPath(p);
      img.setTemplateImage(true);
      return img;
    }
  }
  return nativeImage.createEmpty();
}

function createOverlayWindow(): BrowserWindow {
  const win = new BrowserWindow({
    width: 560,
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
      preload: path.join(__dirname, '..', 'preload', 'overlay.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  win.setAlwaysOnTop(true, 'screen-saver');
  win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  win.setIgnoreMouseEvents(true);
  void win.loadFile(path.join(__dirname, '..', 'overlay', 'index.html'));
  return win;
}

function renderOverlay(payload: OverlayRenderPayload): void {
  if (!overlayWin || overlayWin.isDestroyed()) return;

  const hasContent =
    !payload.hidden &&
    Boolean(payload.caret) &&
    (Boolean(payload.text) ||
      Boolean(payload.typo) ||
      (payload.emojis && payload.emojis.length > 0) ||
      (payload.alternatives && payload.alternatives.length > 0));

  if (!hasContent || !payload.caret) {
    overlayWin.webContents.send('overlay:render', { hidden: true });
    overlayWin.hide();
    return;
  }

  const caret = payload.caret;
  const field = payload.field;
  const mode = payload.mode ?? 'ghost';
  const display = screen.getDisplayNearestPoint({
    x: Math.round(caret.x),
    y: Math.round(caret.y),
  });
  const workArea = display.workArea;

  let placement: 'inline' | 'pill' = 'inline';
  let winWidth = 360;
  let winHeight = 36;
  let x = Math.round(caret.x);
  let y = Math.round(caret.y + caret.h + 4);

  const placeBelowCaret = (w: number, h: number) => {
    winWidth = Math.min(w, workArea.width - 24);
    winHeight = h;
    x = Math.max(
      workArea.x + 12,
      Math.min(Math.round(caret.x), workArea.x + workArea.width - winWidth - 12)
    );
    const belowY = Math.round(caret.y + caret.h + 4);
    const aboveY = Math.round(caret.y - winHeight - 4);
    y =
      belowY + winHeight <= workArea.y + workArea.height
        ? belowY
        : Math.max(workArea.y, aboveY);
  };

  if (mode === 'emoji') {
    placement = 'pill';
    const rows = payload.emojis?.length ?? 1;
    placeBelowCaret(250, rows * 30 + 16);
  } else if (mode === 'typo') {
    placement = 'pill';
    placeBelowCaret(300, 38);
  } else {
    const hasAlts = Boolean(payload.alternatives && payload.alternatives.length > 0);
    const hasText = Boolean(payload.text);

    if (!hasText && hasAlts) {
      placement = 'pill';
      placeBelowCaret(440, 36);
    } else {
      const screenSpaceRight = workArea.x + workArea.width - caret.x - 12;
      let availableRight = screenSpaceRight;

      if (
        field &&
        field.w > 40 &&
        caret.x >= field.x - 4 &&
        caret.x <= field.x + field.w + 4
      ) {
        const fieldSpaceRight = field.x + field.w - caret.x - 10;
        availableRight = Math.min(screenSpaceRight, fieldSpaceRight);
      }

      const MIN_INLINE_WIDTH = 140;
      if (availableRight >= MIN_INLINE_WIDTH) {
        placement = 'inline';
        winWidth = Math.min(560, Math.floor(availableRight));
        winHeight = Math.max(28, Math.round(caret.h) + 12) + (hasAlts ? 34 : 0);
        x = Math.round(caret.x);
        y = Math.round(caret.y);
        y = Math.max(workArea.y, Math.min(y, workArea.y + workArea.height - winHeight));
      } else {
        placement = 'pill';
        const pillW = Math.min(420, workArea.width - 24);
        const pillH = Math.max(34, Math.round(caret.h) + 18) + (hasAlts ? 34 : 0);
        const rightAnchor =
          field && field.w > 40
            ? Math.min(workArea.x + workArea.width - 12, Math.round(field.x + field.w))
            : Math.round(caret.x);
        winWidth = pillW;
        winHeight = pillH;
        x = Math.max(
          workArea.x + 12,
          Math.min(rightAnchor - winWidth, workArea.x + workArea.width - winWidth - 12)
        );
        const belowY = Math.round(caret.y + caret.h + 4);
        const aboveY = Math.round(caret.y - winHeight - 4);
        y =
          belowY + winHeight <= workArea.y + workArea.height
            ? belowY
            : Math.max(workArea.y, aboveY);
      }
    }
  }

  overlayWin.setBounds({ x, y, width: winWidth, height: winHeight }, false);
  overlayWin.webContents.send('overlay:render', {
    hidden: false,
    mode,
    text: payload.text ?? '',
    alternatives: payload.alternatives ?? [],
    typo: payload.typo ?? null,
    emojis: payload.emojis ?? [],
    selectedEmojiIndex: payload.selectedEmojiIndex ?? 0,
    font: payload.font ?? null,
    caret,
    ghostColor: payload.ghostColor ?? 'auto',
    placement,
  });
  overlayWin.showInactive();
}

function openSettingsWindow(initialView: 'settings' | 'onboarding' = 'settings'): void {
  if (settingsWin && !settingsWin.isDestroyed()) {
    settingsWin.show();
    settingsWin.focus();
    settingsWin.webContents.send('ui:navigate', initialView);
    return;
  }

  settingsWin = new BrowserWindow({
    width: 780,
    height: 560,
    minWidth: 640,
    minHeight: 460,
    title: 'typenflow',
    titleBarStyle: 'hiddenInset',
    webPreferences: {
      preload: path.join(__dirname, '..', 'preload', 'settings.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  const devUrl = process.env.TYPENFLOW_DEV_URL;
  if (devUrl) {
    void settingsWin.loadURL(`${devUrl}/?view=${initialView}`);
  } else {
    void settingsWin.loadFile(path.join(__dirname, '..', 'settings', 'index.html'), {
      query: { view: initialView },
    });
  }

  settingsWin.on('closed', () => {
    settingsWin = null;
  });
}

app.whenReady().then(() => {
  if (app.dock) {
    app.dock.hide();
  }

  const db = openDatabase();
  const settingsRepo = new SettingsRepo(db);
  nativeTheme.themeSource = settingsRepo.get('theme');
  const appRulesRepo = new AppRulesRepo(db);
  const eventsRepo = new EventsRepo(db);
  const appRules = new AppRulesService(appRulesRepo);

  const helper = new HelperBridge(resolveHelperPath());
  const appleEngine = new AppleEngine(helper);

  overlayWin = createOverlayWindow();

  const suggestionEngine = new SuggestionEngine(
    helper,
    appleEngine,
    settingsRepo,
    appRules,
    eventsRepo,
    renderOverlay
  );

  const updateTray = () => {
    if (!tray) return;
    const settings = settingsRepo.getAll();
    const stats = eventsRepo.getSummary();
    const activeApp = helper.status.activeApp;
    const engineLabel =
      settings.engine === 'apple'
        ? `Apple Model (${helper.status.fm})`
        : 'Gemma 4 E2B (MLX)';

    const menu = Menu.buildFromTemplate([
      { label: `typenflow — ${engineLabel}`, enabled: false },
      {
        label: helper.status.trusted
          ? `Words saved today: ${stats.today.wordsSaved}`
          : 'Accessibility permission needed…',
        enabled: !helper.status.trusted,
        click: () => helper.send({ c: 'prompt' }),
      },
      { type: 'separator' },
      {
        label: settings.enabled ? 'Pause' : 'Resume',
        click: () => {
          if (pauseTimer) {
            clearTimeout(pauseTimer);
            pauseTimer = null;
          }
          const next = !settings.enabled;
          settingsRepo.set('enabled', next);
          if (!next) suggestionEngine.dismiss('none');
          updateTray();
        },
      },
      {
        label: 'Pause for 1 hour',
        enabled: settings.enabled,
        click: () => {
          settingsRepo.set('enabled', false);
          suggestionEngine.dismiss('none');
          if (pauseTimer) clearTimeout(pauseTimer);
          pauseTimer = setTimeout(() => {
            settingsRepo.set('enabled', true);
            pauseTimer = null;
            updateTray();
          }, 60 * 60 * 1000);
          updateTray();
        },
      },
      {
        label: activeApp.name ? `Disable for ${activeApp.name}` : 'Disable for current app',
        enabled: Boolean(activeApp.bundleId),
        click: () => {
          if (!activeApp.bundleId) return;
          appRulesRepo.setMode(activeApp.bundleId, 'off', activeApp.name);
          suggestionEngine.dismiss('none');
          updateTray();
        },
      },
      { type: 'separator' },
      {
        label: 'Settings…',
        click: () => openSettingsWindow('settings'),
      },
      {
        label: 'Onboarding & Try It…',
        click: () => openSettingsWindow('onboarding'),
      },
      { type: 'separator' },
      {
        label: 'Quit typenflow',
        click: () => app.quit(),
      },
    ]);

    tray.setContextMenu(menu);
    tray.setTitle(settings.enabled ? '' : '⏸');
  };

  tray = new Tray(resolveTrayIcon());
  tray.setToolTip('typenflow');
  updateTray();

  registerIpcHandlers({
    settingsRepo,
    appRulesRepo,
    appRules,
    eventsRepo,
    helper,
    onSettingsChanged: (updated: AppSettings) => {
      if (!updated.enabled) {
        suggestionEngine.dismiss('none');
      }
      updateTray();
    },
  });

  helper.on('status', (status) => {
    if (status.fm === 'available') {
      void appleEngine.warmup();
    }
    updateTray();
    if (settingsWin && !settingsWin.isDestroyed()) {
      settingsWin.webContents.send('status:changed', status);
    }
  });

  helper.on('message', (msg: HelperMessage) => {
    switch (msg.t) {
      case 'app':
        appRules.recordSeen(msg.bundleId, msg.name);
        break;
      case 'ctx':
        suggestionEngine.handleContext(msg);
        break;
      case 'noctx':
        suggestionEngine.handleNoContext();
        break;
      case 'typing':
        suggestionEngine.handleTyping();
        break;
      case 'mouse':
      case 'focus':
        suggestionEngine.handleMouseOrFocus();
        break;
      case 'key':
        suggestionEngine.handleKey(msg.k, msg.n);
        updateTray();
        break;
      default:
        break;
    }
  });

  helper.start();

  // Show onboarding on first launch or if Accessibility is not yet granted
  const initialSettings = settingsRepo.getAll();
  if (!initialSettings.onboardingDone) {
    openSettingsWindow('onboarding');
  }

  app.on('before-quit', () => {
    if (pauseTimer) clearTimeout(pauseTimer);
    helper.stop();
    db.close();
  });
});

app.on('window-all-closed', () => {
  // Keep menu-bar app running when Settings/Onboarding window closes
});
