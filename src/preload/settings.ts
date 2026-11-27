import { contextBridge, ipcRenderer } from 'electron';

contextBridge.exposeInMainWorld('typenflow', {
  getSettings: () => ipcRenderer.invoke('settings:get'),
  updateSettings: (patch: Record<string, unknown>) => ipcRenderer.invoke('settings:update', patch),
  getStatus: () => ipcRenderer.invoke('status:get'),
  promptAccessibility: () => ipcRenderer.invoke('helper:prompt'),
  openAppleIntelligence: () => ipcRenderer.invoke('system:openAppleIntelligence'),
  openAccessibility: () => ipcRenderer.invoke('system:openAccessibility'),
  listApps: () => ipcRenderer.invoke('apps:list'),
  setAppMode: (bundleId: string, mode: string, name?: string) =>
    ipcRenderer.invoke('apps:setMode', { bundleId, mode, name }),
  getStats: () => ipcRenderer.invoke('stats:get'),
  getDiagnostics: () => ipcRenderer.invoke('diagnostics:get'),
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
