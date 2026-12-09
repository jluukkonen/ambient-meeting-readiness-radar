import { app, BrowserWindow, ipcMain, screen, shell } from 'electron';
import { readFile, stat } from 'node:fs/promises';
import { basename, extname, join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

const AMBIENT_URL = process.env.AMBIENT_URL || 'http://localhost:3000';
const MAX_UPLOAD_BYTES = 20 * 1024 * 1024; // 20 MB

const TEXT_EXTS = new Set([
  '.md',
  '.txt',
  '.ics',
  '.eml',
  '.csv',
  '.json',
  '.log',
  '.yaml',
  '.yml',
  '.tex',
  '.bib',
]);

let mainWindow = null;

function createOrbWindow() {
  const primary = screen.getPrimaryDisplay();
  const { width: workW, height: workH, x: workX, y: workY } = primary.workArea;

  const winW = 368;
  const winH = 440;
  const x = workX + workW - winW - 18;
  const y = workY + workH - winH - 18;

  mainWindow = new BrowserWindow({
    width: winW,
    height: winH,
    x,
    y,
    transparent: true,
    frame: false,
    hasShadow: false,
    resizable: false,
    maximizable: false,
    minimizable: false,
    fullscreenable: false,
    alwaysOnTop: true,
    backgroundColor: '#00000000',
    webPreferences: {
      preload: join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });

  mainWindow.setAlwaysOnTop(true, 'floating');
  mainWindow.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  mainWindow.setIgnoreMouseEvents(true, { forward: true });

  void mainWindow.loadFile(join(__dirname, 'index.html'));

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

ipcMain.on('ambient:set-ignore-mouse', (_event, ignore) => {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  mainWindow.setIgnoreMouseEvents(Boolean(ignore), { forward: true });
});

ipcMain.on('ambient:move-window', (_event, { dx, dy }) => {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  if (typeof dx !== 'number' || typeof dy !== 'number') return;
  const [currX, currY] = mainWindow.getPosition();
  mainWindow.setPosition(Math.round(currX + dx), Math.round(currY + dy));
});

ipcMain.handle('ambient:read-file', async (_event, filePath) => {
  if (typeof filePath !== 'string' || !filePath.trim()) {
    throw new Error('Missing file path.');
  }
  const info = await stat(filePath);
  if (!info.isFile()) {
    throw new Error('Please drop a file (not a folder).');
  }
  if (info.size > MAX_UPLOAD_BYTES) {
    throw new Error('File is larger than 20 MB.');
  }

  const name = basename(filePath);
  const ext = extname(name).toLowerCase();
  const buf = await readFile(filePath);
  const textContent = TEXT_EXTS.has(ext)
    ? buf.toString('utf8').slice(0, 120_000)
    : undefined;

  return {
    name,
    size: info.size,
    lastModified: info.mtime.toISOString(),
    textContent,
    base64Content: buf.toString('base64'),
  };
});

ipcMain.handle('ambient:open-app', async () => {
  await shell.openExternal(AMBIENT_URL);
});

ipcMain.on('ambient:quit', () => {
  app.quit();
});

app.whenReady().then(() => {
  createOrbWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createOrbWindow();
  });
});

app.on('window-all-closed', () => {
  app.quit();
});
