import { contextBridge, ipcRenderer } from 'electron';

contextBridge.exposeInMainWorld('typenflow', {
  getSettings: () => ipcRenderer.invoke('settings:get'),
  updateSettings: (patch: Record<string, unknown>) => ipcRenderer.invoke('settings:update', patch),
  getStatus: () => ipcRenderer.invoke('status:get'),
  promptAccessibility: () => ipcRenderer.invoke('helper:prompt'),
  promptScreenRecording: () => ipcRenderer.invoke('helper:promptScreen'),
  openAppleIntelligence: () => ipcRenderer.invoke('system:openAppleIntelligence'),
  openAccessibility: () => ipcRenderer.invoke('system:openAccessibility'),
  openScreenRecording: () => ipcRenderer.invoke('system:openScreenRecording'),
  relaunch: () => ipcRenderer.invoke('app:relaunch'),
  resetAccessibility: () => ipcRenderer.invoke('system:resetAccessibility'),
  listApps: () => ipcRenderer.invoke('apps:list'),
  setAppMode: (bundleId: string, mode: string, name?: string) =>
    ipcRenderer.invoke('apps:setMode', { bundleId, mode, name }),
  getStats: () => ipcRenderer.invoke('stats:get'),
  getDiagnostics: () => ipcRenderer.invoke('diagnostics:get'),
  // M4 Personalization
  getPersonalization: () => ipcRenderer.invoke('personal:get'),
  addVocab: (term: string, kind?: string) =>
    ipcRenderer.invoke('personal:addVocab', { term, kind }),
  pinVocab: (term: string, pinned: boolean) =>
    ipcRenderer.invoke('personal:pinVocab', { term, pinned }),
  blockVocab: (term: string, blocked: boolean) =>
    ipcRenderer.invoke('personal:blockVocab', { term, blocked }),
  removeVocab: (term: string) => ipcRenderer.invoke('personal:removeVocab', { term }),
  exportLearnedData: () => ipcRenderer.invoke('personal:export'),
  wipeLearnedData: () => ipcRenderer.invoke('personal:wipe'),
  // M5 Snippets
  listSnippets: () => ipcRenderer.invoke('snippets:list'),
  upsertSnippet: (trigger: string, body: string) =>
    ipcRenderer.invoke('snippets:upsert', { trigger, body }),
  removeSnippet: (trigger: string) => ipcRenderer.invoke('snippets:remove', { trigger }),
  // M4 Battery
  getBatteryStatus: () => ipcRenderer.invoke('battery:status'),
  onBatteryChanged: (callback: (payload: { onBattery: boolean }) => void) => {
    const handler = (_event: unknown, payload: { onBattery: boolean }) => callback(payload);
    ipcRenderer.on('battery:changed', handler);
    return () => ipcRenderer.removeListener('battery:changed', handler);
  },
  onStatusChanged: (callback: (status: unknown) => void) => {
    const handler = (_event: unknown, status: unknown) => callback(status);
    ipcRenderer.on('status:changed', handler);
    return () => ipcRenderer.removeListener('status:changed', handler);
  },
  onNavigate: (callback: (view: string) => void) => {
    const handler = (_event: unknown, view: string) => callback(view);
    ipcRenderer.on('ui:navigate', handler);
    return () => ipcRenderer.removeListener('ui:navigate', handler);
  },
});
