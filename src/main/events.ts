// Main → renderer event bus, plus desktop notifications.
import { BrowserWindow, Notification } from 'electron';
import { EVENT_CHANNELS, type EventMap } from '@shared/api';
import type { Toast } from '@shared/types';
import { store } from './store';
import { uid } from './util';

let main: BrowserWindow | null = null;

/** Events go to Nova's own window only, never to the windows showing job sites. */
export function setMainWindow(win: BrowserWindow | null): void {
  main = win;
}

export function emit<K extends keyof EventMap>(event: K, payload: EventMap[K]): void {
  if (main && !main.isDestroyed()) main.webContents.send(EVENT_CHANNELS[event], payload);
}

export function toast(t: Omit<Toast, 'id'>): void {
  emit('toast', { ...t, id: uid('tst_') });
}

/** OS notification when the window isn't focused (e.g. a search finished in the background). */
export function notify(title: string, body: string, route?: EventMap['navigate']): void {
  if (!store.data.settings.notifications || !Notification.isSupported()) return;
  if (main?.isFocused()) return;
  const n = new Notification({ title, body, silent: false });
  n.on('click', () => {
    if (main && !main.isDestroyed()) {
      if (main.isMinimized()) main.restore();
      main.focus();
    }
    if (route) emit('navigate', route);
  });
  n.show();
}

let snapshotTimer: NodeJS.Timeout | null = null;

/** Coalesce bursts of store mutations into one snapshot push. */
export function scheduleSnapshot(): void {
  if (snapshotTimer) return;
  snapshotTimer = setTimeout(() => {
    snapshotTimer = null;
    emit('snapshot', store.snapshot());
  }, 40);
}
