const { app, BrowserWindow, Tray, Menu, nativeImage, ipcMain, Notification } = require('electron');
const path = require('path');
const fs = require('fs');
const zlib = require('zlib');

let mainWindow = null;
let tray = null;
let isQuitting = false;

// ── Tiny PNG encoder for tray icon ──────────────────────────────────────────
function crc32Table() {
  const t = new Int32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let j = 0; j < 8; j++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
    t[i] = c;
  }
  return t;
}
const CRC_TABLE = crc32Table();
function crc32(buf) {
  let crc = 0xFFFFFFFF;
  for (let i = 0; i < buf.length; i++) crc = CRC_TABLE[(crc ^ buf[i]) & 0xFF] ^ (crc >>> 8);
  return (crc ^ 0xFFFFFFFF) >>> 0;
}
function pngChunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const typeB = Buffer.from(type, 'ascii');
  const crcB = Buffer.alloc(4); crcB.writeUInt32BE(crc32(Buffer.concat([typeB, data])));
  return Buffer.concat([len, typeB, data, crcB]);
}

function makeTrayIcon(size = 32, color = [231, 76, 60]) {
  const raw = Buffer.alloc((size * size * 4) + size);
  const [r, g, b] = color;
  for (let y = 0; y < size; y++) {
    raw[y * (size * 4 + 1)] = 0;
    for (let x = 0; x < size; x++) {
      const dx = x - size / 2 + 0.5, dy = y - size / 2 + 0.5;
      const dist = Math.sqrt(dx * dx + dy * dy);
      const i = y * (size * 4 + 1) + 1 + x * 4;
      if (dist <= size / 2 - 1.5) { [raw[i], raw[i + 1], raw[i + 2], raw[i + 3]] = [r, g, b, 255]; }
      else if (dist <= size / 2) {
        const aa = Math.round(255 * (size / 2 - dist) / 1.5);
        [raw[i], raw[i + 1], raw[i + 2], raw[i + 3]] = [r, g, b, aa];
      }
    }
  }
  const deflated = zlib.deflateSync(raw, { level: 9 });
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; ihdr[9] = 6;
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  return Buffer.concat([sig, pngChunk('IHDR', ihdr), pngChunk('IDAT', deflated), pngChunk('IEND', Buffer.alloc(0))]);
}

// ── Settings persistence ────────────────────────────────────────────────────
function settingsPath() {
  return path.join(app.getPath('userData'), 'settings.json');
}

function readSettings() {
  try {
    return JSON.parse(fs.readFileSync(settingsPath(), 'utf-8'));
  } catch { return {}; }
}

function writeSettings(data) {
  fs.writeFileSync(settingsPath(), JSON.stringify(data, null, 2), 'utf-8');
}

// ── Stats persistence ───────────────────────────────────────────────────────
function statsPath() {
  return path.join(app.getPath('userData'), 'stats.json');
}

function readStats() {
  try {
    return JSON.parse(fs.readFileSync(statsPath(), 'utf-8'));
  } catch { return {}; }
}

function writeStats(data) {
  fs.writeFileSync(statsPath(), JSON.stringify(data, null, 2), 'utf-8');
}

// ── Tasks persistence ───────────────────────────────────────────────────────
function tasksPath() {
  return path.join(app.getPath('userData'), 'tasks.json');
}

function readTasks() {
  try { return JSON.parse(fs.readFileSync(tasksPath(), 'utf-8')); }
  catch { return []; }
}

function writeTasks(data) {
  fs.writeFileSync(tasksPath(), JSON.stringify(data, null, 2), 'utf-8');
}

// ── Window ──────────────────────────────────────────────────────────────────
function createWindow() {
  mainWindow = new BrowserWindow({
    width: 420,
    height: 680,
    resizable: false,
    frame: false,
    autoHideMenuBar: true,
    backgroundColor: '#1a1a2e',
    icon: nativeImage.createFromBuffer(makeTrayIcon(64)),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      nodeIntegration: false,
      contextIsolation: true,
    },
  });

  Menu.setApplicationMenu(null);
  mainWindow.loadFile(path.join(__dirname, 'renderer', 'index.html'));

  mainWindow.on('close', (e) => {
    if (!isQuitting) {
      e.preventDefault();
      mainWindow.hide();
    }
  });

  mainWindow.on('show', () => { tray?.setHighlightMode('always'); });
}

// ── Tray ────────────────────────────────────────────────────────────────────
function createTray() {
  tray = new Tray(nativeImage.createFromBuffer(makeTrayIcon(32)));
  tray.setToolTip('番茄钟');
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: '显示 / 隐藏', click: () => { mainWindow?.isVisible() ? mainWindow.hide() : mainWindow?.show(); } },
    { type: 'separator' },
    { label: '退出', click: () => { isQuitting = true; app.quit(); } },
  ]));
  tray.on('click', () => { mainWindow?.isVisible() ? mainWindow.hide() : mainWindow?.show(); });
}

// ── IPC ─────────────────────────────────────────────────────────────────────
function setupIPC() {
  ipcMain.handle('settings:read', () => readSettings());
  ipcMain.handle('settings:write', (_, data) => { writeSettings(data); return true; });
  ipcMain.handle('stats:read', () => readStats());
  ipcMain.handle('stats:write', (_, data) => { writeStats(data); return true; });
  ipcMain.handle('tasks:read', () => readTasks());
  ipcMain.handle('tasks:write', (_, data) => { writeTasks(data); return true; });

  ipcMain.handle('notification:show', (_, { title, body }) => {
    if (Notification.isSupported()) new Notification({ title, body }).show();
  });

  ipcMain.handle('window:minimize', () => mainWindow?.minimize());
  ipcMain.handle('window:close', () => mainWindow?.hide());
  ipcMain.handle('window:maximize', () => { mainWindow?.isMaximized() ? mainWindow.unmaximize() : mainWindow?.maximize(); });
}

// ── App lifecycle ───────────────────────────────────────────────────────────
app.whenReady().then(() => {
  setupIPC();
  createWindow();
  createTray();
});

app.on('window-all-closed', () => {});
app.on('activate', () => { mainWindow?.show(); });
app.on('before-quit', () => { app.isQuitting = true; });
