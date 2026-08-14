// ══════════════════════════════════════════
// Mini SSH — Preload Script
// ══════════════════════════════════════════

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('mini', {
  // Sessions
  loadSessions: () => ipcRenderer.invoke('sessions:load'),
  saveSessions: (list) => ipcRenderer.invoke('sessions:save', list),

  // SSH
  connect: (sessionId, config) => ipcRenderer.send('ssh:connect', { sessionId, config }),
  disconnect: (sessionId) => ipcRenderer.send('ssh:disconnect', { sessionId }),
  sendInput: (sessionId, data) => ipcRenderer.send('ssh:input', { sessionId, data }),
  resize: (sessionId, cols, rows) => ipcRenderer.send('ssh:resize', { sessionId, cols, rows }),

  // SSH Events
  onData: (cb) => {
    const handler = (_e, d) => cb(d);
    ipcRenderer.on('ssh:data', handler);
    return () => ipcRenderer.removeListener('ssh:data', handler);
  },
  onConnected: (cb) => {
    const handler = (_e, d) => cb(d);
    ipcRenderer.on('ssh:connected', handler);
    return () => ipcRenderer.removeListener('ssh:connected', handler);
  },
  onError: (cb) => {
    const handler = (_e, d) => cb(d);
    ipcRenderer.on('ssh:error', handler);
    return () => ipcRenderer.removeListener('ssh:error', handler);
  },
  onResolving: (cb) => {
    const handler = (_e, d) => cb(d);
    ipcRenderer.on('ssh:resolving', handler);
    return () => ipcRenderer.removeListener('ssh:resolving', handler);
  },
  onDisconnected: (cb) => {
    const handler = (_e, d) => cb(d);
    ipcRenderer.on('ssh:disconnected', handler);
    return () => ipcRenderer.removeListener('ssh:disconnected', handler);
  },
  onWindowMaximized: (cb) => {
    const handler = (_e, v) => cb(v);
    ipcRenderer.on('window:maximized', handler);
    return () => ipcRenderer.removeListener('window:maximized', handler);
  },

  // Window
  minimize: () => ipcRenderer.send('window:minimize'),
  maximize: () => ipcRenderer.send('window:maximize'),
  close: () => ipcRenderer.send('window:close'),

  // File dialog
  openFile: () => ipcRenderer.invoke('dialog:openFile'),
  readFile: (path) => ipcRenderer.invoke('dialog:readFile', path),

  // Popup window
  openPopup: (sessionId) => ipcRenderer.send('window:popup', { sessionId }),
  focusPopup: (sessionId) => ipcRenderer.send('popup:focus', { sessionId }),
  onPopupClosed: (cb) => {
    const handler = (_e, d) => cb(d);
    ipcRenderer.on('popup:closed', handler);
    return () => ipcRenderer.removeListener('popup:closed', handler);
  },
});
