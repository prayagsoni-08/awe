const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('awe', {
  tintIcon: (data) => ipcRenderer.invoke('appearance:icon', data),
  appearance: (prefs) => ipcRenderer.invoke('appearance', prefs),
  fullscreen: (enabled) => ipcRenderer.invoke('reader:full', enabled),
  createCapture: (payload) => ipcRenderer.invoke('capture:create', payload),
  listCaptures: (filters) => ipcRenderer.invoke('capture:list', filters),
  listGroups: () => ipcRenderer.invoke('groups:list'),
  createGroup: (name, ids) => ipcRenderer.invoke('groups:create', name, ids),
  renameGroup: (id, name) => ipcRenderer.invoke('groups:rename', id, name),
  removeGroup: (id) => ipcRenderer.invoke('groups:remove', id),
  moveCaptures: (ids, destination) => ipcRenderer.invoke('groups:move', ids, destination),
  setPinned: (id, value) => ipcRenderer.invoke('capture:pin', id, value),
  getCapture: (id) => ipcRenderer.invoke('capture:get', id),
  batch: (ids, mode) => ipcRenderer.invoke('capture:batch', ids, mode),
  setFavorite: (id, favorite) => ipcRenderer.invoke('capture:favorite', id, favorite),
  updateNotes: (id, notes) => ipcRenderer.invoke('capture:notes', id, notes),
  updateCapture: (id, payload) => ipcRenderer.invoke('capture:update', id, payload),
  getAttachmentData: (id) => ipcRenderer.invoke('capture:attachment', id),
  captureScreen: () => ipcRenderer.invoke('capture:screenshot'),
  copyScreenshot: (id) => ipcRenderer.invoke('clipboard:image', id),
  copyText: (text) => ipcRenderer.invoke('clipboard:copy', text),
  copyRich: (payload) => ipcRenderer.invoke('clipboard:copy-rich', payload),
  saveClipboard: () => ipcRenderer.invoke('clipboard:save'),
  getReaderBackground: () => ipcRenderer.invoke('settings:background:get'),
  pickReaderBackground: () => ipcRenderer.invoke('settings:background:pick'),
  removeReaderBackground: () => ipcRenderer.invoke('settings:background:remove'),
  getSettings: () => ipcRenderer.invoke('settings:get'),
  copyBridgeToken: () => ipcRenderer.invoke('settings:copy-token'),
  openDataFolder: () => ipcRenderer.invoke('settings:open-folder'),
  createBackup: () => ipcRenderer.invoke('settings:create-backup'),
  openExternal: (url) => ipcRenderer.invoke('shell:open-external', url),
  onCaptureAdded: (callback) => {
    const listener = (_event, item) => callback(item);
    ipcRenderer.on('capture:added', listener);
    return () => ipcRenderer.removeListener('capture:added', listener);
  },
  onNotice: (callback) => {
    const listener = (_event, message) => callback(message);
    ipcRenderer.on('capture:notice', listener);
    return () => ipcRenderer.removeListener('capture:notice', listener);
  },
});
