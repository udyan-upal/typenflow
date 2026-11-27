import { contextBridge, ipcRenderer } from 'electron';

contextBridge.exposeInMainWorld('overlayAPI', {
  onRender: (callback: (payload: unknown) => void) => {
    ipcRenderer.on('overlay:render', (_event, payload) => callback(payload));
  },
});
