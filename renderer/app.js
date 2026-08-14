/* ══════════════════════════════════════════
   Mini SSH — Renderer Application
   ══════════════════════════════════════════ */

// ── State ──
let sessions = [];
let activeId = null;
const terms = {};
const fitAddons = {};
const connected = new Set();
const popupSessions = new Set();
let editingId = null;
let toastTimer = null;

// ── Init ──
async function init() {
  sessions = await window.mini.loadSessions();
  renderSessions();
  updateStatus();

  window.mini.onConnected(handleConnected);
  window.mini.onData(handleData);
  window.mini.onError(handleError);
  window.mini.onDisconnected(handleDisconnected);
  window.mini.onResolving(handleResolving);

  // Keyboard shortcuts
  document.addEventListener('keydown', (e) => {
    if (e.ctrlKey && e.key === 'n') { e.preventDefault(); openDialog(); }
    if (e.key === 'Escape') { closeDialog(); hideContextMenu(); }
  });

  document.addEventListener('click', (e) => {
    if (!e.target.closest('#ctx-menu')) hideContextMenu();
  });
}

// ── SSH Events ──
function handleResolving({ sessionId, host }) {
  updateConnectingText(sessionId, `DNS \u89e3\u6790 ${host}...`);
}

function handleConnected({ sessionId }) {
  connected.add(sessionId);
  removeConnecting(sessionId);
  renderSessions();
  updateEmptyState();
  updateStatus('已连接');

  const term = terms[sessionId];
  if (term) {
    term.focus();
    requestAnimationFrame(() => {
      try { fitAddons[sessionId]?.fit(); } catch (e) {}
    });
  }
}

function handleData({ sessionId, data }) {
  terms[sessionId]?.write(data);
}

function handleError({ sessionId, error }) {
  connected.delete(sessionId);
  removeConnecting(sessionId);
  toast(error, 'error');
  renderSessions();
  updateEmptyState();
  updateStatus('连接失败');

  if (terms[sessionId]) {
    terms[sessionId].write(`\r\n\x1b[31m\u2717 ${error}\x1b[0m\r\n`);
  }
}

function handleDisconnected({ sessionId }) {
  connected.delete(sessionId);
  try {
    if (terms[sessionId]) {
      terms[sessionId].write('\r\n\x1b[33m\u2190 \u8fde\u63a5\u5df2\u65ad\u5f00\x1b[0m\r\n');
    }
  } catch (e) { /* already cleaned up */ }
  // Clean up terminal resources
  if (terms[sessionId]) {
    terms[sessionId].dispose();
    delete terms[sessionId];
    delete fitAddons[sessionId];
    document.getElementById(`pane-${sessionId}`)?.remove();
  }
  if (activeId === sessionId) activeId = null;
  renderSessions();
  updateEmptyState();
  updateStatus();
}

// ── Terminal ──
function createTerminal(sessionId) {
  const pane = document.createElement('div');
  pane.className = 'terminal-pane';
  pane.id = `pane-${sessionId}`;

  const container = document.createElement('div');
  container.className = 'term-container';
  container.id = `term-${sessionId}`;
  pane.appendChild(container);
  document.getElementById('terminals').appendChild(pane);

  const term = new Terminal({
    cursorBlink: true,
    cursorStyle: 'bar',
    fontFamily: "'Cascadia Code','JetBrains Mono','Fira Code','Consolas',monospace",
    fontSize: 13,
    lineHeight: 1.45,
    theme: {
      background: '#1e1c1a',
      foreground: '#d6cfc4',
      cursor: '#c4aba0',
      selectionBackground: '#3a3530',
      black:   '#2c2825',
      red:     '#c49694',
      green:   '#a3a89b',
      yellow:  '#c4a882',
      blue:    '#9ba4b5',
      magenta: '#c0a8ba',
      cyan:    '#9bb5a8',
      white:   '#d6cfc4',
      brightBlack:   '#5d5346',
      brightRed:     '#d4a090',
      brightGreen:   '#b5baad',
      brightYellow:  '#d4b892',
      brightBlue:    '#aeb6c5',
      brightMagenta: '#d0b8ca',
      brightCyan:    '#adc5b8',
      brightWhite:   '#e8e1d5',
    },
    allowProposedApi: true,
    scrollback: 8000,
  });

  const fit = new FitAddon.FitAddon();
  const links = new WebLinksAddon.WebLinksAddon();
  term.loadAddon(fit);
  term.loadAddon(links);
  term.open(container);
  try { fit.fit(); } catch (e) {}

  term.onData((data) => {
    window.mini.sendInput(sessionId, data);
  });

  terms[sessionId] = term;
  fitAddons[sessionId] = fit;

  const observer = new ResizeObserver(() => {
    try { fit.fit(); } catch (e) {}
    window.mini.resize(sessionId, term.cols, term.rows);
  });
  observer.observe(container);

  // Terminal context menu
  container.addEventListener('contextmenu', (e) => {
    showTerminalCtx(e, sessionId);
  });

  return { term, fit };
}

async function doConnect(sessionId) {
  const s = sessions.find(x => x.id === sessionId);
  if (!s) return;

  if (!terms[sessionId]) createTerminal(sessionId);

  const container = document.getElementById(`term-${sessionId}`);
  let overlay = container.querySelector('.term-connecting');
  if (!overlay) {
    overlay = document.createElement('div');
    overlay.className = 'term-connecting';
    overlay.innerHTML = '<div class="conn-spinner"></div><span class="conn-text">\u6b63\u5728\u89e3\u6790\u5730\u5740...</span>';
    container.appendChild(overlay);
  } else {
    overlay.style.display = 'flex';
  }

  setActive(sessionId);
  updateStatus(`\u6b63\u5728\u8fde\u63a5 ${s.name}...`);

  const config = {
    host: s.host,
    port: s.port || 22,
    username: s.username,
  };

  if (s.authType === 'key') {
    // Use key content if provided, or read from file path
    if (s.privateKey) {
      config.privateKey = s.privateKey;
    } else if (s.keyPath) {
      const content = await window.mini.readFile(s.keyPath);
      if (content) config.privateKey = content;
    }
    if (s.passphrase) config.passphrase = s.passphrase;
  } else {
    config.password = s.password;
  }

  window.mini.connect(sessionId, config);
}

function updateConnectingText(sessionId, text) {
  const container = document.getElementById(`term-${sessionId}`);
  if (!container) return;
  const textEl = container.querySelector('.conn-text');
  if (textEl) textEl.textContent = text;
}

function removeConnecting(sessionId) {
  const container = document.getElementById(`term-${sessionId}`);
  if (!container) return;
  const overlay = container.querySelector('.term-connecting');
  if (overlay) overlay.style.display = 'none';
}

function doDisconnect(sessionId) {
  window.mini.disconnect(sessionId);
  connected.delete(sessionId);

  if (activeId === sessionId) {
    activeId = null;
    const next = sessions.find(s => connected.has(s.id));
    if (next) setActive(next.id);
  }

  renderSessions();
  updateEmptyState();
  updateStatus();
}

function setActive(sessionId) {
  activeId = sessionId;
  document.querySelectorAll('.terminal-pane').forEach(p => {
    p.classList.toggle('active', p.id === `pane-${sessionId}`);
  });

  const term = terms[sessionId];
  if (term && fitAddons[sessionId]) {
    requestAnimationFrame(() => {
      try { fitAddons[sessionId].fit(); term.focus(); } catch (e) {}
    });
  }

  renderSessions();
  updateEmptyState();
  updateStatus();
}

// ── Session List ──
function renderSessions() {
  const nav = document.getElementById('session-list');
  nav.innerHTML = sessions.map(s => `
    <div class="session-item ${s.id === activeId ? 'active' : ''} ${connected.has(s.id) ? 'connected' : ''}"
         data-id="${s.id}"
         oncontextmenu="showCtx(event,'${s.id}')">
      <span class="session-dot"></span>
      <div class="session-label">
        <div class="session-name">${esc(s.name)}</div>
        <div class="session-host">${esc(s.username)}@${esc(s.host)}:${s.port || 22}</div>
      </div>
      <div class="session-actions">
        <button class="btn-action" data-act="edit" title="\u7f16\u8f91">&#9998;</button>
        <button class="btn-action danger" data-act="delete" title="\u5220\u9664">&times;</button>
      </div>
    </div>
  `).join('');

  nav.querySelectorAll('.session-item').forEach(el => {
    el.addEventListener('click', (e) => {
      const act = e.target.closest('[data-act]');
      const id = el.dataset.id;
      if (act) {
        if (act.dataset.act === 'edit') openDialog(id);
        if (act.dataset.act === 'delete') deleteSession(id);
        return;
      }
      if (connected.has(id)) {
        if (popupSessions.has(id)) window.mini.focusPopup(id);
        else setActive(id);
      } else doConnect(id);
    });

    el.addEventListener('dblclick', () => {
      if (connected.has(el.dataset.id)) {
        if (popupSessions.has(el.dataset.id)) window.mini.focusPopup(el.dataset.id);
        else setActive(el.dataset.id);
      } else doConnect(el.dataset.id);
    });
  });

  window.mini.saveSessions(sessions);
}

function updateEmptyState() {
  const empty = document.getElementById('empty-state');
  const termsDiv = document.getElementById('terminals');
  const hasActive = activeId && connected.has(activeId);

  empty.style.display = hasActive ? 'none' : 'flex';
  if (hasActive) empty.style.opacity = '0';

  if (sessions.length === 0) {
    empty.querySelector('h2').textContent = 'Mini SSH';
    empty.querySelector('p').innerHTML = '\u70b9\u51fb\u5de6\u4fa7 <strong>+ \u65b0\u5efa</strong> \u521b\u5efa SSH \u4f1a\u8bdd<br>\u9009\u62e9\u4e00\u4e2a\u4f1a\u8bdd\u5f00\u59cb\u8fde\u63a5';
  }
}

// ── Dialog ──
function openDialog(id = null) {
  editingId = id;
  const dlg = document.getElementById('session-dialog');

  if (id) {
    document.getElementById('dlg-title').textContent = '\u7f16\u8f91\u4f1a\u8bdd';
    const s = sessions.find(x => x.id === id);
    if (s) {
      document.getElementById('f-name').value = s.name || '';
      document.getElementById('f-host').value = s.host || '';
      document.getElementById('f-port').value = s.port || 22;
      document.getElementById('f-user').value = s.username || '';
      if (s.authType === 'key') {
        switchAuth('key');
        document.getElementById('f-key-path').value = s.keyPath || '';
        document.getElementById('f-key-text').value = s.privateKey || '';
        document.getElementById('f-passphrase').value = s.passphrase || '';
      } else {
        switchAuth('password');
        document.getElementById('f-password').value = s.password || '';
      }
    }
  } else {
    document.getElementById('dlg-title').textContent = '\u65b0\u5efa\u4f1a\u8bdd';
    ['f-name','f-host','f-user','f-password','f-key-path','f-key-text','f-passphrase']
      .forEach(id => { document.getElementById(id).value = ''; });
    document.getElementById('f-port').value = '22';
    switchAuth('password');
  }

  dlg.showModal();
}

function closeDialog() {
  const dlg = document.getElementById('session-dialog');
  dlg.returnValue = '';
  dlg.close();
  editingId = null;
}

function switchAuth(type) {
  document.querySelectorAll('.auth-tab').forEach(t => {
    t.classList.toggle('active', t.dataset.auth === type);
  });
  document.getElementById('auth-password').hidden = type !== 'password';
  document.getElementById('auth-key').hidden = type !== 'key';
}

function saveSession() {
  const name = document.getElementById('f-name').value.trim();
  const host = document.getElementById('f-host').value.trim();
  const port = parseInt(document.getElementById('f-port').value) || 22;
  const username = document.getElementById('f-user').value.trim();

  if (!name || !host) {
    toast('\u8bf7\u586b\u5199\u4f1a\u8bdd\u540d\u79f0\u548c\u4e3b\u673a\u5730\u5740', 'error');
    return;
  }

  const authType = document.querySelector('.auth-tab.active').dataset.auth;

  const data = {
    name, host, port, username, authType,
    password: authType === 'password' ? document.getElementById('f-password').value : '',
    keyPath: authType === 'key' ? document.getElementById('f-key-path').value : '',
    privateKey: authType === 'key' ? document.getElementById('f-key-text').value : '',
    passphrase: authType === 'key' ? document.getElementById('f-passphrase').value : '',
  };

  if (editingId) {
    const idx = sessions.findIndex(s => s.id === editingId);
    if (idx !== -1) {
      data.id = editingId;
      sessions[idx] = data;
    }
  } else {
    data.id = 'sess_' + Date.now();
    sessions.push(data);
  }

  renderSessions();
  closeDialog();
}

function deleteSession(id) {
  if (connected.has(id)) {
    toast('\u8bf7\u5148\u65ad\u5f00\u8fde\u63a5', 'error');
    return;
  }
  sessions = sessions.filter(s => s.id !== id);
  if (activeId === id) activeId = null;
  if (terms[id]) {
    terms[id].dispose();
    delete terms[id];
    delete fitAddons[id];
    document.getElementById(`pane-${id}`)?.remove();
  }
  renderSessions();
  updateEmptyState();
  updateStatus();
}

// ── Context Menu ──
window.showCtx = function(event, sessionId) {
  event.preventDefault();
  hideContextMenu();

  const menu = document.createElement('div');
  menu.className = 'context-menu';
  menu.id = 'ctx-menu';
  menu.style.left = event.clientX + 'px';
  menu.style.top = event.clientY + 'px';

  const items = connected.has(sessionId)
    ? [{ label: '\u65ad\u5f00\u8fde\u63a5', act: () => doDisconnect(sessionId) }]
    : [{ label: '\u8fde\u63a5', act: () => doConnect(sessionId) }];

  items.push(
    { label: '\u7f16\u8f91', act: () => openDialog(sessionId) },
    { label: '\u72ec\u7acb\u7a97\u53e3', act: () => openPopup(sessionId) },
    { label: '\u5220\u9664', act: () => deleteSession(sessionId), cls: 'danger' },
  );

  menu.innerHTML = items.map((it, i) =>
    `<div class="ctx-item ${it.cls || ''}" data-idx="${i}">${it.label}</div>`
  ).join('');

  menu.querySelectorAll('.ctx-item').forEach(el => {
    el.addEventListener('click', () => {
      hideContextMenu();
      items[parseInt(el.dataset.idx)].act();
    });
  });

  document.body.appendChild(menu);

  const rect = menu.getBoundingClientRect();
  if (rect.right > innerWidth) menu.style.left = (event.clientX - rect.width) + 'px';
  if (rect.bottom > innerHeight) menu.style.top = (event.clientY - rect.height) + 'px';
};

function hideContextMenu() {
  document.getElementById('ctx-menu')?.remove();
}

// ── Popup Window ──
function openPopup(sessionId) {
  if (!connected.has(sessionId)) {
    toast('\u8bf7\u5148\u8fde\u63a5\u6b64\u4f1a\u8bdd', 'error');
    return;
  }
  document.getElementById(`pane-${sessionId}`)?.classList.remove('active');
  updateEmptyState();
  popupSessions.add(sessionId);
  window.mini.openPopup(sessionId);
}

window.mini.onPopupClosed(({ sessionId }) => {
  popupSessions.delete(sessionId);
  const pane = document.getElementById(`pane-${sessionId}`);
  if (pane) {
    pane.classList.add('active');
    if (!activeId) setActive(sessionId);
    requestAnimationFrame(() => {
      try { fitAddons[sessionId]?.fit(); } catch (e) {}
      terms[sessionId]?.focus();
    });
  }
  updateEmptyState();
  renderSessions();
});

// ── Terminal Context Menu ──
function showTerminalCtx(event, sessionId) {
  event.preventDefault();
  hideContextMenu();

  const term = terms[sessionId];
  if (!term) return;

  const menu = document.createElement('div');
  menu.className = 'context-menu';
  menu.id = 'ctx-menu';
  menu.style.left = event.clientX + 'px';
  menu.style.top = event.clientY + 'px';

  const hasSelection = term.hasSelection();

  const items = [
    {
      label: '\u590d\u5236',
      act: async () => {
        const sel = term.getSelection();
        if (sel) await navigator.clipboard.writeText(sel);
      },
      disabled: !hasSelection,
    },
    {
      label: '\u7c98\u8d34',
      act: async () => {
        try {
          const text = await navigator.clipboard.readText();
          window.mini.sendInput(sessionId, text);
        } catch (e) { /* clipboard empty or denied */ }
      },
    },
    { label: '\u2014', act: null },
    {
      label: '\u5168\u9009',
      act: () => { term.selectAll(); },
    },
    {
      label: '\u6e05\u5c4f',
      act: () => { term.clear(); },
    },
  ];

  menu.innerHTML = items.map((it, i) => {
    if (it.label === '\u2014') return '<div class="ctx-separator"></div>';
    const disabled = it.disabled ? ' disabled' : '';
    const cls = it.cls ? ' ' + it.cls : '';
    return `<div class="ctx-item${disabled}${cls}" data-idx="${i}">${it.label}</div>`;
  }).join('');

  menu.querySelectorAll('.ctx-item').forEach(el => {
    if (el.classList.contains('disabled')) return;
    el.addEventListener('click', () => {
      hideContextMenu();
      const idx = parseInt(el.dataset.idx);
      items[idx]?.act?.();
    });
  });

  document.body.appendChild(menu);

  const rect = menu.getBoundingClientRect();
  if (rect.right > innerWidth) menu.style.left = (event.clientX - rect.width) + 'px';
  if (rect.bottom > innerHeight) menu.style.top = (event.clientY - rect.height) + 'px';
}

// ── Toast ──
function toast(msg, type = '') {
  const el = document.getElementById('toast');
  el.textContent = msg;
  el.className = 'toast ' + type;
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.hidden = true; }, 3000);
}

// ── Status ──
function updateStatus(text) {
  const dot = document.getElementById('status-dot');
  const el = document.getElementById('status-text');

  dot.classList.toggle('on', connected.size > 0);

  if (text) {
    el.textContent = text;
  } else if (activeId && connected.has(activeId)) {
    const s = sessions.find(x => x.id === activeId);
    el.textContent = s ? `\u5df2\u8fde\u63a5: ${s.name}` : '\u5df2\u8fde\u63a5';
  } else {
    el.textContent = sessions.length ? `${sessions.length} \u4e2a\u4f1a\u8bdd` : '\u5c31\u7eea';
  }
}

// ── Helpers ──
function esc(s) {
  if (!s) return '';
  return String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
}

// ── Event Binding ──
document.getElementById('btn-new-session').addEventListener('click', () => openDialog());
document.getElementById('btn-dlg-close').addEventListener('click', closeDialog);
document.getElementById('btn-dlg-cancel').addEventListener('click', closeDialog);
document.getElementById('session-dialog').addEventListener('close', (e) => {
  if (document.getElementById('session-dialog').returnValue === 'save') saveSession();
});
document.getElementById('btn-dlg-save').addEventListener('click', (e) => {
  e.preventDefault();
  document.getElementById('session-dialog').close('save');
});

document.querySelectorAll('.auth-tab').forEach(t => {
  t.addEventListener('click', () => switchAuth(t.dataset.auth));
});

// Browse key file
document.getElementById('btn-browse-key').addEventListener('click', async () => {
  const filePath = await window.mini.openFile();
  if (filePath) {
    document.getElementById('f-key-path').value = filePath;
    const content = await window.mini.readFile(filePath);
    if (content) document.getElementById('f-key-text').value = content;
  }
});

// Window controls via double-click on sidebar top for drag area
document.getElementById('sidebar').addEventListener('dblclick', (e) => {
  if (e.target.closest('button') || e.target.closest('input') || e.target.closest('.session-item')) return;
  window.mini.maximize();
});

// ── Start ──
init();
