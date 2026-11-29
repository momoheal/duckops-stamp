const { app, BrowserWindow, Menu, protocol, session } = require('electron');
const { readFile } = require('node:fs/promises');
const path = require('node:path');

const origin = 'duckops://game';
const entry = `${origin}/index.html`;
const csp = [
  "default-src 'none'",
  "script-src 'unsafe-inline'",
  "style-src 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  "media-src 'self' data: blob:",
  "frame-src 'self' about:",
  "base-uri 'none'",
  "form-action 'none'",
].join('; ');

protocol.registerSchemesAsPrivileged([
  { scheme: 'duckops', privileges: { standard: true, secure: true } },
]);

function createWindow() {
  const window = new BrowserWindow({
    title: '鸭鸭鸭行动 3D',
    icon: path.join(__dirname, 'web', 'icon.png'),
    width: 1280,
    height: 720,
    minWidth: 800,
    minHeight: 420,
    backgroundColor: '#101911',
    webPreferences: {
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      webSecurity: true,
    },
  });
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  window.webContents.on('will-navigate', (event, url) => {
    if (url !== entry) event.preventDefault();
  });
  window.webContents.on('before-input-event', (event, input) => {
    if (input.type !== 'keyDown' || input.key !== 'F11') return;
    event.preventDefault();
    if (!input.isAutoRepeat) window.setFullScreen(!window.isFullScreen());
  });
  void window.loadURL(entry);
}

app.whenReady().then(async () => {
  const bytes = await readFile(path.join(__dirname, 'web', 'index.html'));
  protocol.handle('duckops', (request) => (
    request.method === 'GET' && request.url === entry
      ? new Response(bytes, { headers: { 'Content-Type': 'text/html; charset=utf-8', 'Content-Security-Policy': csp } })
      : new Response('Not found', { status: 404 })
  ));
  const allow = (permission) => permission === 'fullscreen';
  session.defaultSession.setPermissionCheckHandler((_contents, permission, requestingOrigin) => (
    allow(permission) && requestingOrigin === origin
  ));
  session.defaultSession.setPermissionRequestHandler((contents, permission, callback) => (
    callback(allow(permission) && contents.getURL() === entry)
  ));
  Menu.setApplicationMenu(null);
  createWindow();
}).catch((error) => {
  console.error('Failed to load the packaged game:', error.message);
  app.exit(1);
});

app.on('window-all-closed', () => app.quit());
