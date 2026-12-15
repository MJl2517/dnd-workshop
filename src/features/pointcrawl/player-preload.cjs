const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('travelPlayer', {
  request: token => ipcRenderer.invoke('workshop:travel-player-request', token),
  fullscreen: value => ipcRenderer.invoke('workshop:player-fullscreen', value),
  panel: action => ipcRenderer.invoke('workshop:player-panel', action)
});
