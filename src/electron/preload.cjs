const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('workshop', {
  updates: action => ipcRenderer.invoke('workshop:updates',action),
  onUpdate: callback => { ipcRenderer.on('workshop:update-status',(_,state)=>callback(state)); },
  generator: action=>ipcRenderer.invoke('workshop:generator',action),
  load: () => ipcRenderer.invoke('workshop:load'),
  act: action => ipcRenderer.invoke('workshop:act', action),
  art: (slot, operation) => ipcRenderer.invoke('workshop:art', slot, operation),
  profile: action => ipcRenderer.invoke('workshop:profile', action),
  partyFile: action => ipcRenderer.invoke('workshop:party-file', action),
  contextCover: action => ipcRenderer.invoke('workshop:context-cover', action),
  audio: action => ipcRenderer.invoke('workshop:audio', action),
  npcPortrait: action => ipcRenderer.invoke('workshop:npc-portrait', action),
  combatPortrait: action => ipcRenderer.invoke('workshop:combat-portrait', action),
  stock: action => ipcRenderer.invoke('workshop:stock', action),
  cardArt: action => ipcRenderer.invoke('workshop:card-art', action),
  pointcrawl: action => ipcRenderer.invoke('workshop:pointcrawl', action),
  room: action=>ipcRenderer.invoke('workshop:room',action),
  onRoomExchange:callback=>{
    const receive=(_,pair)=>callback(pair);
    ipcRenderer.on('workshop:room-exchange',receive);
    return ()=>ipcRenderer.removeListener('workshop:room-exchange',receive);
  },
  onRoomRoll: callback=>{
    const receive=(_,roll)=>callback(roll);
    ipcRenderer.on('workshop:room-roll',receive);
    return ()=>{ipcRenderer.removeListener('workshop:room-roll',receive);};
  },
  onRoom: callback=>ipcRenderer.on('workshop:room-update',()=>callback()),
  playerHub: action => ipcRenderer.invoke('workshop:player-hub', action),
  onPartyUpdated: callback=>ipcRenderer.on('workshop:party-updated',(_event,data)=>callback(data)),
  onTravelRequest: callback => { ipcRenderer.on('workshop:travel-requested', (_event, data) => callback(data)); },
  battleDisplay: campaignId => ipcRenderer.invoke('workshop:battle-display', campaignId),
  onPlayerDisplay: callback => { ipcRenderer.on('workshop:player-display', (_event, image) => callback(image)); },
  reputationFile: action => ipcRenderer.invoke('workshop:reputation-file', action),
  reference: action => ipcRenderer.invoke('workshop:reference', action),
  onBlur: callback => { ipcRenderer.on('workshop:blur', () => callback()); },
  toggleTimer: (mode, campaignId) => ipcRenderer.invoke('workshop:timer-toggle', mode, campaignId),
  onTimerChanged: callback => { ipcRenderer.on('workshop:timer-changed', (_event, snapshot) => callback(snapshot)); }
});
