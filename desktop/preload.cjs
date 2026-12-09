const { contextBridge, ipcRenderer, webUtils } = require('electron');

contextBridge.exposeInMainWorld('ambientOrb', {
  apiBase: process.env.AMBIENT_URL || 'http://localhost:3000',
  setIgnoreMouse: (ignore) => ipcRenderer.send('ambient:set-ignore-mouse', Boolean(ignore)),
  moveWindowBy: (dx, dy) => ipcRenderer.send('ambient:move-window', { dx, dy }),
  getPathForFile: (file) => {
    try {
      return webUtils.getPathForFile(file);
    } catch {
      return file?.path || '';
    }
  },
  readFile: (filePath) => ipcRenderer.invoke('ambient:read-file', filePath),
  openApp: () => ipcRenderer.invoke('ambient:open-app'),
  quit: () => ipcRenderer.send('ambient:quit'),
});
