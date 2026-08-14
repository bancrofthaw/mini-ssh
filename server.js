// ══════════════════════════════════════════
// Mini SSH — Server
// ══════════════════════════════════════════

const http = require('http');
const fs = require('fs');
const path = require('path');
const { Server } = require('socket.io');
const { Client } = require('ssh2');

const PORT = 8765;
const SESSIONS_FILE = path.join(__dirname, 'sessions.json');

// ── HTTP Server ──
const mime = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
};

const server = http.createServer((req, res) => {
  let filePath = path.join(__dirname, 'renderer',
    req.url === '/' ? 'index.html' : req.url);

  fs.readFile(filePath, (err, data) => {
    if (err) {
      res.writeHead(404);
      res.end('Not Found');
      return;
    }
    const ext = path.extname(filePath);
    res.writeHead(200, { 'Content-Type': mime[ext] || 'text/plain' });
    res.end(data);
  });
});

// ── Socket.IO ──
const io = new Server(server, {
  cors: { origin: '*' },
  maxHttpBufferSize: 1e8,
});

// ── Sessions ──
const activeConnections = new Map();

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

// ── SSH Connection ──
function createSSHConnection(socket, sessionId, config) {
  const conn = new Client();
  const ctx = { conn, stream: null, socket };

  conn.on('ready', () => {
    conn.shell({ term: 'xterm-256color', rows: 24, cols: 80 }, (err, stream) => {
      if (err) {
        socket.emit('ssh-error', { sessionId, error: err.message });
        return;
      }
      ctx.stream = stream;
      socket.emit('ssh-connected', { sessionId });

      stream.on('data', (data) => {
        socket.emit('ssh-data', { sessionId, data: data.toString('utf-8') });
      });

      stream.stderr.on('data', (data) => {
        socket.emit('ssh-data', { sessionId, data: data.toString('utf-8') });
      });

      stream.on('close', () => {
        socket.emit('ssh-disconnected', { sessionId });
        activeConnections.delete(sessionId);
      });
    });
  });

  conn.on('error', (err) => {
    socket.emit('ssh-error', { sessionId, error: err.message });
    activeConnections.delete(sessionId);
  });

  conn.on('close', () => {
    socket.emit('ssh-disconnected', { sessionId });
    activeConnections.delete(sessionId);
  });

  conn.connect({
    host: config.host,
    port: config.port || 22,
    username: config.username,
    password: config.password || undefined,
    privateKey: config.privateKey || undefined,
    passphrase: config.passphrase || undefined,
    readyTimeout: 15000,
    keepaliveInterval: 30000,
  });

  activeConnections.set(sessionId, ctx);
}

// ── Socket Events ──
io.on('connection', (socket) => {
  console.log(`[+] Client connected: ${socket.id}`);

  // Load sessions
  socket.on('sessions-load', () => {
    socket.emit('sessions-loaded', loadSessions());
  });

  // Save sessions
  socket.on('sessions-save', (list) => {
    saveSessions(list);
  });

  // Connect SSH
  socket.on('ssh-connect', ({ sessionId, config }) => {
    if (activeConnections.has(sessionId)) {
      socket.emit('ssh-error', { sessionId, error: '会话已存在' });
      return;
    }
    try {
      createSSHConnection(socket, sessionId, config);
    } catch (e) {
      socket.emit('ssh-error', { sessionId, error: e.message });
    }
  });

  // Disconnect SSH
  socket.on('ssh-disconnect', ({ sessionId }) => {
    const ctx = activeConnections.get(sessionId);
    if (ctx) {
      try { ctx.conn.end(); } catch (e) { /* ignore */ }
      activeConnections.delete(sessionId);
    }
  });

  // Send data to SSH
  socket.on('ssh-input', ({ sessionId, data }) => {
    const ctx = activeConnections.get(sessionId);
    if (ctx && ctx.stream) {
      ctx.stream.write(data);
    }
  });

  // Resize terminal
  socket.on('ssh-resize', ({ sessionId, cols, rows }) => {
    const ctx = activeConnections.get(sessionId);
    if (ctx && ctx.stream) {
      ctx.stream.setWindow(rows, cols);
    }
  });

  // Cleanup on disconnect
  socket.on('disconnect', () => {
    console.log(`[-] Client disconnected: ${socket.id}`);
    for (const [id, ctx] of activeConnections) {
      if (ctx.socket === socket) {
        try { ctx.conn.end(); } catch (e) { /* ignore */ }
        activeConnections.delete(id);
      }
    }
  });
});

// ── Start ──
server.listen(PORT, () => {
  console.log(`\n  ◇ Mini SSH Server`);
  console.log(`  → http://localhost:${PORT}\n`);
});
