import { app, dialog, ipcMain, nativeTheme, shell } from 'electron';
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import type { AppRuleMode, AppRulesRepo } from './db/repos/appRules';
import type { EventsRepo } from './db/repos/events';
import type { SamplesRepo } from './db/repos/samples';
import type { AppSettings, SettingsRepo } from './db/repos/settings';
import type { SnippetsRepo } from './db/repos/snippets';
import type { VocabKind, VocabRepo } from './db/repos/vocab';
import type { HelperBridge } from './helper/HelperBridge';
import { PROMPT_VERSION } from './engines/prompts';
import type { WritingRecorder } from './personal/Recorder';
import type { BatteryMonitor } from './power/Battery';
import { inferAppKind, type AppRulesService } from './rules/AppRules';
import { GUARD_VERSION } from './suggest/quality';

/** Must match `appId` in electron-builder.yml. */
const APP_BUNDLE_ID = 'dev.typenflow.app';

export interface IpcDeps {
  settingsRepo: SettingsRepo;
  appRulesRepo: AppRulesRepo;
  appRules: AppRulesService;
  eventsRepo: EventsRepo;
  samplesRepo: SamplesRepo;
  vocabRepo: VocabRepo;
  snippetsRepo: SnippetsRepo;
  recorder: WritingRecorder;
  battery: BatteryMonitor;
  helper: HelperBridge;
  onSettingsChanged: (settings: AppSettings) => void;
}

export function registerIpcHandlers(deps: IpcDeps): void {
  const {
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
    onSettingsChanged,
  } = deps;

  ipcMain.handle('settings:get', () => settingsRepo.getAll());

  ipcMain.handle('settings:update', (_event, patch: Partial<AppSettings>) => {
    const updated = settingsRepo.update(patch);
    if (typeof patch.launchAtLogin === 'boolean') {
      app.setLoginItemSettings({ openAtLogin: patch.launchAtLogin });
    }
    if (patch.theme === 'system' || patch.theme === 'light' || patch.theme === 'dark') {
      nativeTheme.themeSource = patch.theme;
    }
    if (typeof patch.retentionDays === 'number') {
      recorder.pruneRetention();
    }
    onSettingsChanged(updated);
    return updated;
  });

  ipcMain.handle('status:get', () => ({
    ...helper.status,
    onBattery: battery.isOnBattery(),
    appVersion: app.getVersion(),
    electronVersion: process.versions.electron,
  }));

  ipcMain.handle('helper:prompt', () => {
    helper.send({ c: 'prompt' });
    return true;
  });

  ipcMain.handle('helper:promptScreen', () => {
    helper.send({ c: 'screen.prompt' });
    return true;
  });

  ipcMain.handle('system:openAppleIntelligence', () => {
    void shell.openExternal('x-apple.systempreferences:com.apple.Siri-Settings.extension');
    return true;
  });

  ipcMain.handle('system:openAccessibility', () => {
    void shell.openExternal(
      'x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility',
    );
    return true;
  });

  ipcMain.handle('system:openScreenRecording', () => {
    void shell.openExternal(
      'x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture',
    );
    return true;
  });

  ipcMain.handle('app:relaunch', () => {
    // Screen Recording (and sometimes Accessibility) only take effect after a restart.
    app.relaunch();
    app.quit();
    return true;
  });

  ipcMain.handle('system:resetAccessibility', async () => {
    // A reinstall/rebuild changes the ad-hoc signature, so macOS keeps a stale entry that
    // shows "on" but no longer matches. Drop our own entry, then ask again.
    // Only in the packaged app: unpackaged, the bundle is Electron's, not ours.
    if (app.isPackaged) {
      await new Promise<void>((resolve) => {
        execFile('/usr/bin/tccutil', ['reset', 'Accessibility', APP_BUNDLE_ID], () => resolve());
      });
    }
    helper.send({ c: 'prompt' });
    void shell.openExternal(
      'x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility',
    );
    return true;
  });

  ipcMain.handle('apps:list', () => appRules.listInstalledWithRules());

  ipcMain.handle(
    'apps:setMode',
    (_event, payload: { bundleId: string; mode: AppRuleMode; name?: string }) => {
      appRulesRepo.setMode(
        payload.bundleId,
        payload.mode,
        payload.name,
        inferAppKind(payload.bundleId),
      );
      return appRules.listInstalledWithRules();
    },
  );

  ipcMain.handle('stats:get', () => eventsRepo.getSummary());

  // Personalization (M4)
  ipcMain.handle('personal:get', () => ({
    sampleCount: samplesRepo.count(),
    vocab: vocabRepo.list(200),
  }));

  ipcMain.handle('personal:addVocab', (_event, payload: { term: string; kind?: VocabKind }) => {
    vocabRepo.addManual(payload.term, payload.kind ?? 'word');
    recorder.syncIgnoreWords();
    return {
      sampleCount: samplesRepo.count(),
      vocab: vocabRepo.list(200),
    };
  });

  ipcMain.handle('personal:pinVocab', (_event, payload: { term: string; pinned: boolean }) => {
    vocabRepo.setPinned(payload.term, payload.pinned);
    recorder.syncIgnoreWords();
    return vocabRepo.list(200);
  });

  ipcMain.handle('personal:blockVocab', (_event, payload: { term: string; blocked: boolean }) => {
    vocabRepo.setBlocked(payload.term, payload.blocked);
    recorder.syncIgnoreWords();
    return vocabRepo.list(200);
  });

  ipcMain.handle('personal:removeVocab', (_event, payload: { term: string }) => {
    vocabRepo.remove(payload.term);
    recorder.syncIgnoreWords();
    return vocabRepo.list(200);
  });

  ipcMain.handle('personal:export', async () => {
    const today = new Date().toISOString().slice(0, 10);
    const { canceled, filePath } = await dialog.showSaveDialog({
      title: 'Export typenflow learned data',
      defaultPath: `typenflow-export-${today}.json`,
      filters: [{ name: 'JSON', extensions: ['json'] }],
    });
    if (canceled || !filePath) {
      return { saved: false };
    }
    const payload = recorder.exportData();
    fs.writeFileSync(filePath, JSON.stringify(payload, null, 2), 'utf8');
    return { saved: true, path: filePath };
  });

  ipcMain.handle('personal:wipe', () => {
    recorder.wipeAll();
    return {
      sampleCount: 0,
      vocab: [],
    };
  });

  // Snippets (M5)
  ipcMain.handle('snippets:list', () => snippetsRepo.list());

  ipcMain.handle('snippets:upsert', (_event, payload: { trigger: string; body: string }) =>
    snippetsRepo.upsert(payload.trigger, payload.body),
  );

  ipcMain.handle('snippets:remove', (_event, payload: { trigger: string }) =>
    snippetsRepo.remove(payload.trigger),
  );

  // Battery (M4)
  ipcMain.handle('battery:status', () => ({
    onBattery: battery.isOnBattery(),
  }));

  ipcMain.handle('diagnostics:get', () => {
    const settings = settingsRepo.getAll();
    const stats = eventsRepo.getSummary();
    return {
      app: 'typenflow',
      version: app.getVersion(),
      macos: helper.status.macos,
      electron: process.versions.electron,
      node: process.versions.node,
      helperRunning: helper.status.running,
      accessibilityTrusted: helper.status.trusted,
      screenRecordingTrusted: helper.status.screenTrusted,
      appleModel: helper.status.fm,
      onBattery: battery.isOnBattery(),
      engine: settings.engine,
      length: settings.length,
      tabAcceptsWholeLine: settings.tabAcceptsWholeLine,
      learnEnabled: settings.learn,
      screenContextEnabled: settings.screenContext,
      chatContextEnabled: settings.chatContext,
      verifySuggestions: settings.verifySuggestions,
      adaptivePrecision: settings.adaptivePrecision,
      learnedSamples: samplesRepo.count(),
      todayStats: stats.today,
      latency: stats.latency,
      promptVersion: PROMPT_VERSION,
      guardVersion: GUARD_VERSION,
      quality: eventsRepo.getDiagnosticsSummary(),
    };
  });
}
