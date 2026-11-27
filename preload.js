const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('overlayAPI', {
  onRender: (callback) => {
    ipcRenderer.on('overlay:render', (_event, payload) => callback(payload));
  },
});
