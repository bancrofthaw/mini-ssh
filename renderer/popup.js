/* ══════════════════════════════════════════
   Mini SSH — Popup Window
   ══════════════════════════════════════════ */

const params = new URLSearchParams(window.location.search);
const sessionId = params.get('sessionId');

if (!sessionId) {
  document.body.innerHTML = '<div style="color:#d6cfc4;padding:20px;font-family:sans-serif">Error: no sessionId</div>';
  throw new Error('Missing sessionId');
}

const container = document.getElementById('terminal');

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
term.loadAddon(fit);
term.open(container);
try { fit.fit(); } catch (e) {}

term.onData((data) => {
  window.mini.sendInput(sessionId, data);
});

const observer = new ResizeObserver(() => {
  try { fit.fit(); } catch (e) {}
  window.mini.resize(sessionId, term.cols, term.rows);
});
observer.observe(container);

// ── Context Menu ──
container.addEventListener('contextmenu', (e) => {
  e.preventDefault();

  const old = document.getElementById('popup-ctx');
  if (old) old.remove();

  const menu = document.createElement('div');
  menu.id = 'popup-ctx';
  menu.style.cssText = 'position:fixed;z-index:999;min-width:140px;background:#2f2b26;border:1px solid #4a4238;border-radius:6px;padding:4px;font-family:system-ui;font-size:12px;color:#d6cfc4;';
  menu.style.left = e.clientX + 'px';
  menu.style.top = e.clientY + 'px';

  const hasSelection = term.hasSelection();

  const items = [
    { label: '\u590d\u5236', disabled: !hasSelection, act: async () => {
      const sel = term.getSelection();
      if (sel) await navigator.clipboard.writeText(sel);
    }},
    { label: '\u7c98\u8d34', act: async () => {
      try {
        const text = await navigator.clipboard.readText();
        window.mini.sendInput(sessionId, text);
      } catch (e) {}
    }},
    { label: '\u2014' },
    { label: '\u5168\u9009', act: () => term.selectAll() },
    { label: '\u6e05\u5c4f', act: () => term.clear() },
    { label: '\u2014' },
    { label: '\u8fd4\u56de\u4e3b\u7a97', act: () => window.close() },
  ];

  menu.innerHTML = items.map((it, i) => {
    if (it.label === '\u2014') return '<div style="height:1px;background:#4a4238;margin:3px 8px;"></div>';
    const style = it.disabled ? 'opacity:0.35;pointer-events:none;' : '';
    return `<div data-idx="${i}" style="padding:6px 12px;border-radius:4px;cursor:pointer;${style}">${it.label}</div>`;
  }).join('');

  menu.querySelectorAll('[data-idx]').forEach(el => {
    if (el.style.opacity === '0.35') return;
    el.addEventListener('mouseenter', () => { el.style.background = '#3a3530'; });
    el.addEventListener('mouseleave', () => { el.style.background = ''; });
    el.addEventListener('click', () => {
      menu.remove();
      items[parseInt(el.dataset.idx)]?.act?.();
    });
  });

  document.body.appendChild(menu);

  const rect = menu.getBoundingClientRect();
  if (rect.right > innerWidth) menu.style.left = (e.clientX - rect.width) + 'px';
  if (rect.bottom > innerHeight) menu.style.top = (e.clientY - rect.height) + 'px';
});

document.addEventListener('click', (e) => {
  if (!e.target.closest('#popup-ctx')) {
    document.getElementById('popup-ctx')?.remove();
  }
});

// ── SSH Events ──
window.mini.onData(({ sessionId: sid, data }) => {
  if (sid === sessionId) term.write(data);
});

window.mini.onError(({ sessionId: sid, error }) => {
  if (sid === sessionId) term.write(`\r\n\x1b[31m\u2717 ${error}\x1b[0m\r\n`);
});

window.mini.onDisconnected(({ sessionId: sid }) => {
  if (sid === sessionId) {
    term.write('\r\n\x1b[33m\u2190 \u8fde\u63a5\u5df2\u65ad\u5f00\x1b[0m\r\n');
  }
});

// Kick off
setTimeout(() => {
  term.focus();
  try { fit.fit(); } catch (e) {}
}, 200);
