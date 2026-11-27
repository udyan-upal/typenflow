import { app, ipcMain, nativeTheme, shell } from 'electron';
import type { AppRuleMode, AppRulesRepo } from './db/repos/appRules';
import type { EventsRepo } from './db/repos/events';
import type { AppSettings, SettingsRepo } from './db/repos/settings';
import type { HelperBridge } from './helper/HelperBridge';
import { inferAppKind, type AppRulesService } from './rules/AppRules';

export interface IpcDeps {
  settingsRepo: SettingsRepo;
  appRulesRepo: AppRulesRepo;
  appRules: AppRulesService;
  eventsRepo: EventsRepo;
  helper: HelperBridge;
  onSettingsChanged: (settings: AppSettings) => void;
}

export function registerIpcHandlers(deps: IpcDeps): void {
  const { settingsRepo, appRulesRepo, appRules, eventsRepo, helper, onSettingsChanged } = deps;

  ipcMain.handle('settings:get', () => settingsRepo.getAll());

  ipcMain.handle('settings:update', (_event, patch: Partial<AppSettings>) => {
    const updated = settingsRepo.update(patch);
    if (typeof patch.launchAtLogin === 'boolean') {
      app.setLoginItemSettings({ openAtLogin: patch.launchAtLogin });
    }
    if (patch.theme === 'system' || patch.theme === 'light' || patch.theme === 'dark') {
      nativeTheme.themeSource = patch.theme;
    }
    onSettingsChanged(updated);
    return updated;
  });

  ipcMain.handle('status:get', () => ({
    ...helper.status,
    appVersion: app.getVersion(),
    electronVersion: process.versions.electron,
  }));

  ipcMain.handle('helper:prompt', () => {
    helper.send({ c: 'prompt' });
    return true;
  });

  ipcMain.handle('system:openAppleIntelligence', () => {
    void shell.openExternal('x-apple.systempreferences:com.apple.Siri-Settings.extension');
    return true;
  });

  ipcMain.handle('system:openAccessibility', () => {
    void shell.openExternal(
      'x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility'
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
        inferAppKind(payload.bundleId)
      );
      return appRules.listInstalledWithRules();
    }
  );

  ipcMain.handle('stats:get', () => eventsRepo.getSummary());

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
      appleModel: helper.status.fm,
      engine: settings.engine,
      length: settings.length,
      tabAcceptsWholeLine: settings.tabAcceptsWholeLine,
      todayStats: stats.today,
    };
  });
}
