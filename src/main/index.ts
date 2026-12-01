import { app, BrowserWindow, Menu, Tray, nativeImage, nativeTheme, screen } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import { openDatabase } from './db';
import { AppRulesRepo } from './db/repos/appRules';
import { EventsRepo } from './db/repos/events';
import { SamplesRepo } from './db/repos/samples';
import { type AppSettings, SettingsRepo } from './db/repos/settings';
import { SnippetsRepo } from './db/repos/snippets';
import { VocabRepo } from './db/repos/vocab';
import { AppleEngine } from './engines/AppleEngine';
import { HelperBridge } from './helper/HelperBridge';
import type { HelperMessage } from './helper/types';
import { registerIpcHandlers } from './ipc';
import { SampleCrypto } from './personal/crypto';
import { WritingRecorder } from './personal/Recorder';
import { BatteryMonitor } from './power/Battery';
import { AppRulesService } from './rules/AppRules';
import { type OverlayRenderPayload, SuggestionEngine } from './suggest/SuggestionEngine';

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
      Math.min(Math.round(caret.x), workArea.x + workArea.width - winWidth - 12),
    );
    const belowY = Math.round(caret.y + caret.h + 4);
    const aboveY = Math.round(caret.y - winHeight - 4);
    y = belowY + winHeight <= workArea.y + workArea.height ? belowY : Math.max(workArea.y, aboveY);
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

      if (field && field.w > 40 && caret.x >= field.x - 4 && caret.x <= field.x + field.w + 4) {
        const fieldSpaceRight = field.x + field.w - caret.x - 10;
        availableRight = Math.min(screenSpaceRight, fieldSpaceRight);
      }

      const MIN_INLINE_WIDTH = 140;
      const canInline = payload.caretExact !== false && availableRight >= MIN_INLINE_WIDTH;
      if (canInline) {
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
        const anchorY =
          payload.caretExact === false && field && field.h > 0
            ? Math.round(field.y + field.h + 4)
            : Math.round(caret.y + caret.h + 4);
        const anchorAboveY =
          payload.caretExact === false && field && field.h > 0
            ? Math.round(field.y - pillH - 4)
            : Math.round(caret.y - pillH - 4);

        winWidth = pillW;
        winHeight = pillH;
        if (payload.caretExact === false) {
          const leftAnchor = field && field.w > 20 ? Math.round(field.x) : Math.round(caret.x);
          x = Math.max(
            workArea.x + 12,
            Math.min(leftAnchor, workArea.x + workArea.width - winWidth - 12),
          );
        } else {
          const rightAnchor =
            field && field.w > 40
              ? Math.min(workArea.x + workArea.width - 12, Math.round(field.x + field.w))
              : Math.round(caret.x);
          x = Math.max(
            workArea.x + 12,
            Math.min(rightAnchor - winWidth, workArea.x + workArea.width - winWidth - 12),
          );
        }
        y =
          anchorY + winHeight <= workArea.y + workArea.height
            ? anchorY
            : Math.max(workArea.y, anchorAboveY);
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
  // Menu-bar apps are never frontmost on their own; show a Dock icon while the window is open
  // so it can be found with Cmd-Tab, and pull focus so it doesn't open behind other apps.
  void app.dock?.show();
  app.focus({ steal: true });

  if (settingsWin && !settingsWin.isDestroyed()) {
    settingsWin.show();
    settingsWin.focus();
    settingsWin.webContents.send('ui:navigate', initialView);
    return;
  }

  settingsWin = new BrowserWindow({
    width: 820,
    height: 600,
    minWidth: 660,
    minHeight: 480,
    title: 'Typenflow',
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
    app.dock?.hide();
  });
}

app.whenReady().then(async () => {
  if (app.dock) {
    app.dock.hide();
  }

  const db = openDatabase();
  const settingsRepo = new SettingsRepo(db);
  nativeTheme.themeSource = settingsRepo.get('theme');

  const appRulesRepo = new AppRulesRepo(db);
  const eventsRepo = new EventsRepo(db);
  const samplesRepo = new SamplesRepo(db);
  const vocabRepo = new VocabRepo(db);
  const snippetsRepo = new SnippetsRepo(db);
  const appRules = new AppRulesService(appRulesRepo);

  const helper = new HelperBridge(resolveHelperPath());
  const appleEngine = new AppleEngine(helper);
  const sampleCrypto = new SampleCrypto();
  const recorder = new WritingRecorder(settingsRepo, samplesRepo, vocabRepo, sampleCrypto, helper);
  const battery = new BatteryMonitor();
  battery.start();

  // Prune expired samples per retentionDays on startup
  recorder.pruneRetention();

  overlayWin = createOverlayWindow();

  const suggestionEngine = new SuggestionEngine(
    helper,
    appleEngine,
    settingsRepo,
    appRules,
    eventsRepo,
    renderOverlay,
    {
      vocabRepo,
      snippetsRepo,
      recorder,
      isOnBattery: () => battery.isOnBattery(),
    },
  );

  const updateTray = () => {
    if (!tray) return;
    const settings = settingsRepo.getAll();
    const stats = eventsRepo.getSummary();
    const activeApp = helper.status.activeApp;
    const engineLabel =
      settings.engine === 'apple' ? `Apple Model (${helper.status.fm})` : 'Gemma 4 E2B (MLX)';
    const batteryNote =
      battery.isOnBattery() && settings.battery.onRequestOnly ? ' · Battery (⌥Tab)' : '';

    const menu = Menu.buildFromTemplate([
      { label: `Typenflow — ${engineLabel}${batteryNote}`, enabled: false },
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
          pauseTimer = setTimeout(
            () => {
              settingsRepo.set('enabled', true);
              pauseTimer = null;
              updateTray();
            },
            60 * 60 * 1000,
          );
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
        label: 'Quit Typenflow',
        click: () => app.quit(),
      },
    ]);

    tray.setContextMenu(menu);
    tray.setTitle(settings.enabled ? '' : '⏸');
  };

  tray = new Tray(resolveTrayIcon());
  tray.setToolTip('Typenflow');
  updateTray();

  registerIpcHandlers({
    settingsRepo,
    appRulesRepo,
    appRules,
    eventsRepo,
    samplesRepo,
    vocabRepo,
    snippetsRepo,
    recorder,
    battery,
    helper,
    onSettingsChanged: (updated: AppSettings) => {
      helper.send({ c: 'config', screen: updated.screenContext, transcript: updated.chatContext });
      suggestionEngine.clearCache();
      if (!updated.screenContext) {
        suggestionEngine.clearScreenContext();
      }
      if (!updated.enabled) {
        suggestionEngine.dismiss('none');
      } else if (battery.isOnBattery() && updated.battery.onRequestOnly) {
        helper.arm({ trigger: true });
      }
      updateTray();
    },
  });

  battery.on('change', (onBattery: boolean) => {
    const settings = settingsRepo.getAll();
    helper.arm({ trigger: Boolean(onBattery && settings.battery.onRequestOnly) });
    updateTray();
    if (settingsWin && !settingsWin.isDestroyed()) {
      settingsWin.webContents.send('battery:changed', { onBattery });
    }
  });

  helper.on('status', (status) => {
    if (status.fm === 'available') {
      void appleEngine.warmup();
    }
    recorder.syncIgnoreWords();
    const settings = settingsRepo.getAll();
    helper.send({ c: 'config', screen: settings.screenContext, transcript: settings.chatContext });
    if (battery.isOnBattery() && settings.battery.onRequestOnly) {
      helper.arm({ trigger: true });
    }
    updateTray();
    if (settingsWin && !settingsWin.isDestroyed()) {
      settingsWin.webContents.send('status:changed', {
        ...status,
        onBattery: battery.isOnBattery(),
      });
    }
  });

  helper.on('message', (msg: HelperMessage) => {
    switch (msg.t) {
      case 'app':
        appRules.recordSeen(msg.bundleId, msg.name);
        break;
      case 'screen':
        suggestionEngine.handleScreenContext(msg);
        break;
      case 'transcript':
        suggestionEngine.handleTranscript(msg);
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
      case 'scroll':
        suggestionEngine.dismiss('none');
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

  const needsSetup = () => !settingsRepo.get('onboardingDone') || !helper.status.trusted;

  // Decide on the first window once the helper reports permissions. Fall back to a timer
  // in case the helper never starts, so the user still sees something.
  let launchHandled = false;
  const handleLaunch = () => {
    if (launchHandled) return;
    launchHandled = true;
    clearTimeout(launchFallback);
    if (needsSetup()) {
      openSettingsWindow('onboarding');
    } else if (!app.getLoginItemSettings().wasOpenedAtLogin) {
      // Opened by the user (not by login): show Settings so the click visibly does something.
      openSettingsWindow('settings');
    }
  };
  const launchFallback = setTimeout(handleLaunch, 3000);
  helper.once('ready', handleLaunch);

  // Clicking the app in Finder/Launchpad/Spotlight while it is already running.
  app.on('activate', () => {
    if (!launchHandled) return handleLaunch();
    openSettingsWindow(needsSetup() ? 'onboarding' : 'settings');
  });

  helper.start();

  let shuttingDown = false;
  app.on('before-quit', () => {
    if (shuttingDown) return;
    shuttingDown = true;
    if (pauseTimer) clearTimeout(pauseTimer);
    clearTimeout(launchFallback);
    recorder.flush();
    // The helper's exit emits 'status'; detach first so no handler touches the closed DB.
    helper.removeAllListeners();
    battery.removeAllListeners();
    helper.stop();
    db.close();
  });
});

app.on('window-all-closed', () => {
  // Keep menu-bar app running when Settings/Onboarding window closes
});
