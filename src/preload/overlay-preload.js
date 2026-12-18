const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('aweOverlay', {
  onImage: (callback) => ipcRenderer.on('overlay:image', (_event, payload) => callback(payload)),
  saveRegion: (region) => ipcRenderer.invoke('overlay:save-region', region),
  cancel: () => ipcRenderer.invoke('overlay:cancel'),
});
