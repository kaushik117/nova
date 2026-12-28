// Nova: Electron main process entry.
import { app, BrowserWindow, Menu, nativeTheme, shell } from 'electron';
import path from 'node:path';
import icon from '../../resources/icon.png?asset';
import { setupBrowser } from './browser/browser';
import { scheduleSnapshot, setMainWindow } from './events';
import { registerIpc, TITLEBAR } from './ipc';
import { jobs } from './jobs';
import { check, watchLinkedIn } from './services/connections';
import { watchBrowser } from './services/apply';
import { startSchedule } from './services/search';
import { store } from './store';

app.setName('Nova');
if (process.platform === 'win32') app.setAppUserModelId('com.nova.jobagent');
// Optional isolated profile, for testing without touching real applications.
if (process.env.NOVA_USER_DATA) app.setPath('userData', process.env.NOVA_USER_DATA);

let win: BrowserWindow | null = null;

function resolvedTheme(): 'light' | 'dark' {
  const pref = store.data.settings.theme;
  if (pref === 'system') return nativeTheme.shouldUseDarkColors ? 'dark' : 'light';
  return pref;
}

function createWindow(): void {
  const colors = TITLEBAR[resolvedTheme()];
  win = new BrowserWindow({
    width: 1400,
    height: 900,
    minWidth: 1080,
    minHeight: 700,
    show: false,
    title: 'Nova',
    icon,
    backgroundColor: colors.color,
    titleBarStyle: 'hidden',
    titleBarOverlay: process.platform === 'win32' ? { ...colors, height: 48 } : undefined,
    autoHideMenuBar: true,
    webPreferences: { preload: path.join(import.meta.dirname, '../preload/index.cjs'), sandbox: true, contextIsolation: true, nodeIntegration: false, spellcheck: true },
  });
  setMainWindow(win);
  if (!process.env.NOVA_E2E) win.once('ready-to-show', () => win?.show());
  // Nova's browser windows may still be open but hidden, so closing this one has to quit the app.
  win.on('closed', () => {
    win = null;
    setMainWindow(null);
    app.quit();
  });
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) void shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (event, url) => {
    if (url !== win?.webContents.getURL()) event.preventDefault();
  });
  win.webContents.on('before-input-event', (_event, input) => {
    if (input.type === 'keyDown' && input.key === 'F12') win?.webContents.toggleDevTools();
  });
  if (!app.isPackaged && process.env.ELECTRON_RENDERER_URL) void win.loadURL(process.env.ELECTRON_RENDERER_URL);
  else void win.loadFile(path.join(import.meta.dirname, '../renderer/index.html'));
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (!win) return;
    if (win.isMinimized()) win.restore();
    win.focus();
  });
  void app.whenReady().then(() => {
    store.init();
    store.onChange(scheduleSnapshot);
    setupBrowser();
    registerIpc(() => win);
    Menu.setApplicationMenu(null);
    createWindow();
    watchLinkedIn();
    watchBrowser();
    nativeTheme.on('updated', () => {
      if (store.data.settings.theme === 'system' && process.platform === 'win32') win?.setTitleBarOverlay({ ...TITLEBAR[resolvedTheme()], height: 48 });
    });
    startSchedule();
    if (process.env.NOVA_E2E) return;
    setTimeout(() => void Promise.all([check('apify'), check('linkedin'), check('claude'), check('chatgpt')]), 600);
  });
  app.on('window-all-closed', () => app.quit());
  app.on('before-quit', () => {
    jobs.cancelAll();
    store.saveNow();
  });
}
