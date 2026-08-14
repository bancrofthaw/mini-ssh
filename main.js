/* ══════════════════════════════════════════
   Mini SSH — Electron Main Process
   ══════════════════════════════════════════ */

const { app, BrowserWindow, ipcMain, dialog } = require('electron');
const { Client } = require('ssh2');
const dns = require('dns');
const net = require('net');
const path = require('path');
const fs = require('fs');

const SESSIONS_FILE = path.join(app.getPath('userData'), 'sessions.json');
const activeConnections = new Map();
const popupWindows = new Map();   // sessionId → BrowserWindow

// ── Sessions Persistence ──
function loadSessions() {
  try {
    if (fs.existsSync(SESSIONS_FILE)) {
      return JSON.parse(fs.readFileSync(SESSIONS_FILE, 'utf-8'));
    }
  } catch (e) { /* ignore */ }
  return [];
}

function saveSessions(list) {
  try {
    fs.writeFileSync(SESSIONS_FILE, JSON.stringify(list, null, 2));
  } catch (e) { /* ignore */ }
}

// ── DNS Resolution ──
function resolveHost(host) {
  return new Promise((resolve, reject) => {
    // Already an IP — use directly
    if (net.isIP(host)) {
      resolve({ address: host, family: net.isIP(host) === 6 ? 6 : 4, fromDNS: false });
      return;
    }

    // Domain name — resolve via system DNS
    dns.lookup(host, { family: 0, all: true }, (err, addresses) => {
      if (err || !addresses || addresses.length === 0) {
        reject(new Error(`DNS 解析失败: ${host} (${err?.message || '无解析结果'})`));
        return;
      }
      // Prefer IPv4, fallback to IPv6
      const ipv4 = addresses.find(a => a.family === 4);
      const picked = ipv4 || addresses[0];
      resolve({ address: picked.address, family: picked.family, fromDNS: true });
    });
  });
}

// ── SSH Connection ──
function createSSHConnection(win, sessionId, config, resolved) {
  const conn = new Client();
  const ctx = { conn, stream: null };

  conn.on('ready', () => {
    conn.shell({ term: 'xterm-256color', rows: 24, cols: 80 }, (err, stream) => {
      if (err) {
        win.webContents.send('ssh:error', { sessionId, error: err.message });
        return;
      }
      ctx.stream = stream;
      win.webContents.send('ssh:connected', { sessionId });

      stream.on('data', (data) => {
        const payload = { sessionId, data: data.toString('utf-8') };
        win.webContents.send('ssh:data', payload);
        broadcastToPopup(sessionId, 'ssh:data', payload);
      });

      stream.stderr.on('data', (data) => {
        const payload = { sessionId, data: data.toString('utf-8') };
        win.webContents.send('ssh:data', payload);
        broadcastToPopup(sessionId, 'ssh:data', payload);
      });

      stream.on('close', () => {
        win.webContents.send('ssh:disconnected', { sessionId });
        broadcastToPopup(sessionId, 'ssh:disconnected', { sessionId });
        closePopup(sessionId);
        activeConnections.delete(sessionId);
      });
    });
  });

  conn.on('error', (err) => {
    win.webContents.send('ssh:error', { sessionId, error: err.message });
    broadcastToPopup(sessionId, 'ssh:error', { sessionId, error: err.message });
    closePopup(sessionId);
    activeConnections.delete(sessionId);
  });

  conn.on('close', () => {
    win.webContents.send('ssh:disconnected', { sessionId });
    broadcastToPopup(sessionId, 'ssh:disconnected', { sessionId });
    closePopup(sessionId);
    activeConnections.delete(sessionId);
  });

  conn.connect({
    host: resolved.address,           // resolved IP for TCP connection
    port: config.port || 22,
    username: config.username || undefined,
    password: config.password || undefined,
    privateKey: config.privateKey || undefined,
    passphrase: config.passphrase || undefined,
    readyTimeout: 15000,
    keepaliveInterval: 30000,
    localHostname: config.host,       // preserve original host for known_hosts
  });

  activeConnections.set(sessionId, ctx);
}

// ── Popup Helpers ──
function broadcastToPopup(sessionId, channel, payload) {
  const popup = popupWindows.get(sessionId);
  if (popup && !popup.isDestroyed()) {
    popup.webContents.send(channel, payload);
  }
}

function closePopup(sessionId) {
  const popup = popupWindows.get(sessionId);
  if (popup && !popup.isDestroyed()) {
    popup.close();
  }
  popupWindows.delete(sessionId);
}

// ── Window ──
let mainWindow = null;

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1100,
    height: 700,
    minWidth: 700,
    minHeight: 400,
    frame: false,
    titleBarStyle: 'hidden',
    backgroundColor: '#f0ece5',
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });

  mainWindow.loadFile(path.join(__dirname, 'renderer', 'index.html'));

  mainWindow.once('ready-to-show', () => {
    mainWindow.show();
  });

  mainWindow.on('maximize', () => {
    mainWindow.webContents.send('window:maximized', true);
  });

  mainWindow.on('unmaximize', () => {
    mainWindow.webContents.send('window:maximized', false);
  });

  mainWindow.on('close', () => {
    // Disconnect all SSH before window closes — strip listeners to prevent IPC to dying window
    for (const [id, ctx] of activeConnections) {
      try {
        ctx.conn.removeAllListeners();
        if (ctx.stream) ctx.stream.removeAllListeners();
        ctx.conn.end();
      } catch (e) { /* ignore */ }
    }
    activeConnections.clear();
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
    for (const [id, ctx] of activeConnections) {
      try {
        ctx.conn.removeAllListeners();
        if (ctx.stream) ctx.stream.removeAllListeners();
        ctx.conn.end();
      } catch (e) { /* ignore */ }
    }
    activeConnections.clear();
  });
}

// ── IPC Handlers ──
function setupIPC() {
  // Sessions
  ipcMain.handle('sessions:load', () => loadSessions());

  ipcMain.handle('sessions:save', (_e, list) => {
    saveSessions(list);
  });

  // SSH
  ipcMain.on('ssh:connect', async (_e, { sessionId, config }) => {
    if (activeConnections.has(sessionId)) {
      mainWindow?.webContents.send('ssh:error', { sessionId, error: '会话已存在' });
      return;
    }
    try {
      // DNS resolution
      mainWindow?.webContents.send('ssh:resolving', { sessionId, host: config.host });
      const resolved = await resolveHost(config.host);
      createSSHConnection(mainWindow, sessionId, config, resolved);
    } catch (e) {
      mainWindow?.webContents.send('ssh:error', { sessionId, error: e.message });
    }
  });

  ipcMain.on('ssh:disconnect', (_e, { sessionId }) => {
    const ctx = activeConnections.get(sessionId);
    if (ctx) {
      try { ctx.conn.end(); } catch (e) { /* ignore */ }
      activeConnections.delete(sessionId);
    }
  });

  ipcMain.on('ssh:input', (_e, { sessionId, data }) => {
    const ctx = activeConnections.get(sessionId);
    if (ctx && ctx.stream) {
      ctx.stream.write(data);
    }
  });

  ipcMain.on('ssh:resize', (_e, { sessionId, cols, rows }) => {
    const ctx = activeConnections.get(sessionId);
    if (ctx && ctx.stream) {
      ctx.stream.setWindow(rows, cols);
    }
  });

  // Window controls
  ipcMain.on('window:minimize', () => {
    mainWindow?.minimize();
  });

  ipcMain.on('window:maximize', () => {
    if (mainWindow?.isMaximized()) {
      mainWindow.unmaximize();
    } else {
      mainWindow?.maximize();
    }
  });

  ipcMain.on('window:close', () => {
    mainWindow?.close();
  });

  // Popup window
  ipcMain.on('window:popup', (_e, { sessionId }) => {
    // Close existing popup for this session if any
    closePopup(sessionId);

    const popup = new BrowserWindow({
      width: 780,
      height: 520,
      minWidth: 400,
      minHeight: 200,
      frame: false,
      titleBarStyle: 'hidden',
      backgroundColor: '#1e1c1a',
      webPreferences: {
        preload: path.join(__dirname, 'preload.js'),
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: false,
      },
    });

    popup.loadFile(path.join(__dirname, 'renderer', 'popup.html'), {
      query: { sessionId },
    });

    popupWindows.set(sessionId, popup);

    popup.on('closed', () => {
      popupWindows.delete(sessionId);
      mainWindow?.webContents.send('popup:closed', { sessionId });
    });
  });

  // Focus existing popup
  ipcMain.on('popup:focus', (_e, { sessionId }) => {
    const popup = popupWindows.get(sessionId);
    if (popup && !popup.isDestroyed()) {
      popup.show();
      popup.focus();
    }
  });

  // File dialog for key file
  ipcMain.handle('dialog:openFile', async () => {
    const result = await dialog.showOpenDialog(mainWindow, {
      properties: ['openFile'],
      filters: [
        { name: '所有文件', extensions: ['*'] },
        { name: '密钥文件', extensions: ['pem', 'key', 'ppk', 'txt'] },
      ],
    });
    if (!result.canceled && result.filePaths.length > 0) {
      return result.filePaths[0];
    }
    return null;
  });

  ipcMain.handle('dialog:readFile', async (_e, filePath) => {
    try {
      if (fs.existsSync(filePath)) {
        return fs.readFileSync(filePath, 'utf-8');
      }
    } catch (e) { /* ignore */ }
    return null;
  });
}

// ── App Lifecycle ──
app.whenReady().then(() => {
  setupIPC();
  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

app.on('window-all-closed', () => {
  app.quit();
});

app.on('before-quit', () => {
  for (const [id, ctx] of activeConnections) {
    try {
      ctx.conn.removeAllListeners();
      if (ctx.stream) ctx.stream.removeAllListeners();
      ctx.conn.end();
    } catch (e) { /* ignore */ }
  }
  activeConnections.clear();
});
