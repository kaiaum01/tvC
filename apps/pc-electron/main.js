const { app, BrowserWindow, desktopCapturer, session } = require('electron');
const fs = require('node:fs');
const path = require('node:path');

function resolveServerUrl() {
  const fromEnv = (process.env.TELACAST_SERVER_URL || '').trim();
  if (/^https?:\/\/[a-zA-Z0-9.-]+(:\d{1,5})?(\/.*)?$/.test(fromEnv)) {
    return fromEnv;
  }

  try {
    const raw = fs.readFileSync(path.join(__dirname, 'config.json'), 'utf8');
    const parsed = JSON.parse(raw);
    if (
      parsed &&
      typeof parsed.serverUrl === 'string' &&
      /^https?:\/\/[a-zA-Z0-9.-]+(:\d{1,5})?(\/.*)?$/.test(parsed.serverUrl.trim())
    ) {
      return parsed.serverUrl.trim();
    }
  } catch {
    // Fallback to local development server
  }

  return 'http://localhost:3000';
}

function createWindow() {
  const win = new BrowserWindow({
    width: 1320,
    height: 860,
    minWidth: 960,
    minHeight: 640,
    backgroundColor: '#0B0E14',
    title: 'TelaCast PC',
    icon: path.join(__dirname, 'build', 'icon.png'),
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  // Native screen capture + system loopback audio in Electron
  session.defaultSession.setDisplayMediaRequestHandler(async (_request, callback) => {
    try {
      const sources = await desktopCapturer.getSources({ types: ['screen', 'window'] });
      const primaryScreen = sources.find((s) => s.id.startsWith('screen:')) || sources[0];
      if (primaryScreen) {
        callback({ video: primaryScreen, audio: 'loopback' });
      } else {
        callback({});
      }
    } catch {
      callback({});
    }
  });

  win.loadURL(resolveServerUrl());
}

app.whenReady().then(() => {
  createWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
