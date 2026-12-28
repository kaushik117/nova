// Nova's own browser: real windows with one saved session, separate from the user's normal browser.
import { app, BrowserWindow, session, type WebFrameMain } from 'electron';
import type { AuthMode, FormAction, FormField } from '@shared/types';
import icon from '../../../resources/icon.png?asset';
import { comboPage, fillPage, pressAction, scanPage, type FillItem, type RawField, type RawScan } from './page';

const PARTITION = 'persist:nova-browser';
const windows = new Map<string, BrowserWindow>();
let quitting = false;
app.on('before-quit', () => (quitting = true));

export const novaSession = (): Electron.Session => session.fromPartition(PARTITION);

export function setupBrowser(): void {
  const s = novaSession();
  s.setPermissionRequestHandler((_wc, _permission, done) => done(false));
  s.on('will-download', (event) => event.preventDefault());
}

export function openWindow(key: string, title: string): BrowserWindow {
  const existing = windows.get(key);
  if (existing && !existing.isDestroyed()) return existing;
  const win = new BrowserWindow({
    width: 1180,
    height: 860,
    show: false,
    title,
    icon,
    autoHideMenuBar: true,
    webPreferences: { partition: PARTITION, sandbox: true, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false },
  });
  win.on('page-title-updated', (e, page) => {
    e.preventDefault();
    win.setTitle(`Nova browser: ${page}`);
  });
  // Closing only hides the window, so a half-filled form isn't lost.
  win.on('close', (e) => {
    if (quitting) return;
    e.preventDefault();
    win.hide();
  });
  win.on('closed', () => windows.delete(key));
  // Company portals open in a new tab; keep them in this window so Nova can follow.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) void win.loadURL(url).catch(() => undefined);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e, url) => {
    if (!/^https?:\/\//i.test(url)) e.preventDefault();
  });
  windows.set(key, win);
  return win;
}

export function getWindow(key: string): BrowserWindow | null {
  const w = windows.get(key);
  return w && !w.isDestroyed() ? w : null;
}

export function closeWindow(key: string): void {
  getWindow(key)?.destroy();
  windows.delete(key);
}

export const pause = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

/** Waits for loading to stop and the page to go quiet. */
export async function settle(win: BrowserWindow, quiet = 900, max = 25_000): Promise<void> {
  const end = Date.now() + max;
  let still = 0;
  await pause(250);
  while (Date.now() < end && still < quiet) {
    if (win.isDestroyed()) throw new Error('The browser window was closed.');
    still = win.webContents.isLoadingMainFrame() ? 0 : still + 150;
    await pause(150);
  }
}

export async function load(win: BrowserWindow, url: string): Promise<void> {
  if (!/^https?:\/\//i.test(url)) throw new Error('That is not a web link.');
  try {
    await win.loadURL(url);
  } catch (error) {
    // Redirects abort the first navigation; anything else is a real failure.
    if (!/ERR_ABORTED/.test(String(error))) throw new Error('The page could not be opened. Check the link and your connection.');
  }
  await settle(win);
}

/* eslint-disable-next-line @typescript-eslint/no-explicit-any */
export async function inFrame<A extends any[], R>(frame: WebFrameMain, fn: (...args: A) => R, ...args: A): Promise<Awaited<R>> {
  return (await frame.executeJavaScript(`(${fn.toString()})(...${JSON.stringify(args)})`, true)) as Awaited<R>;
}

export interface Scan extends Omit<RawScan, 'fields' | 'action' | 'auth'> {
  fields: (RawField & { frame: number })[];
  action: FormAction | null;
  /** `origin` comes from the browser itself, not from the page. */
  auth: { mode: AuthMode; maxLength: number; origin: string; frame: number } | null;
}

/** Portals often embed their form in an iframe, so every frame is read and the results are joined. */
export async function scan(win: BrowserWindow, prefer: AuthMode | null = null): Promise<Scan> {
  const frames = win.webContents.mainFrame.framesInSubtree;
  const reads = await Promise.all(
    frames.map((f) =>
      Promise.race([inFrame(f, scanPage, prefer).catch(() => null), pause(8000).then(() => null)]),
    ),
  );
  const top = reads[0];
  if (!top) throw new Error('Nova could not read this page.');
  const signIn = reads.findIndex((r) => r?.auth);
  const auth = reads[signIn]?.auth;
  const fields = reads.flatMap((r, frame) => (r && (!auth || frame === signIn) ? r.fields.map((f) => ({ ...f, id: `${frame}:${f.id}`, frame })) : []));
  // The button must come from the same frame as the form.
  const home = reads.findIndex((r) => r && r.fields.length > 0 && r.action);
  const at = auth ? signIn : home >= 0 ? home : reads.findIndex((r) => r?.action);
  const best = at >= 0 ? reads[at] : null;
  const embedded = at > 0 ? best : null;
  return {
    ...top,
    title: embedded?.title || top.title,
    // Embedded forms also show their confirmation inside the frame, once the form itself is gone.
    text: reads.map((r) => r?.text ?? '').filter(Boolean).join('\n').slice(0, 30000),
    fields,
    action: best?.action ? { ...best.action, frame: at } : null,
    login: reads.some((r) => r?.login),
    auth: auth ? { ...auth, origin: frames[signIn].origin, frame: signIn } : null,
    entry: at >= 0 && !!best?.entry,
    captcha: reads.some((r) => r?.captcha),
    errors: [...new Set(reads.flatMap((r) => r?.errors ?? []))],
  };
}

export async function fill(win: BrowserWindow, items: (FillItem & { frame: number })[], origin?: string): Promise<{ id: string; label: string; reason: string }[]> {
  const frames = win.webContents.mainFrame.framesInSubtree;
  const failed: { id: string; label: string; reason: string }[] = [];
  for (const index of new Set(items.map((i) => i.frame))) {
    const mine = items.filter((i) => i.frame === index);
    if (!frames[index]) failed.push(...mine.map((i) => ({ id: i.id, label: i.label, reason: 'the form is no longer on the page' })));
    // Checked at the last moment: a saved password must never reach another site.
    else if (origin && frames[index].origin !== origin) failed.push(...mine.map((i) => ({ id: i.id, label: i.label, reason: 'the page moved to another site' })));
    else {
      const plain = mine.filter((i) => !isCombo(i));
      failed.push(...(await inFrame(frames[index], fillPage, plain.map((i) => ({ ...i, id: i.id.split(':')[1] })))));
      for (const i of mine.filter(isCombo)) {
        if (!i.value) {
          failed.push({ id: i.id, label: i.label, reason: 'you left it blank here, but the site has something selected' });
          continue;
        }
        const r = await inFrame(frames[index], comboPage, i.id.split(':')[1], i.kind === 'multi' ? i.value.split(' | ') : [i.value]);
        if (r.failed) failed.push({ id: i.id, label: i.label, reason: r.failed });
      }
    }
  }
  return failed;
}

/** Opens each styled dropdown once to learn its options, so the user picks from the real list. */
export async function readOptions(win: BrowserWindow, fields: FormField[]): Promise<void> {
  const frames = win.webContents.mainFrame.framesInSubtree;
  for (const f of fields.filter(isCombo).slice(0, 40)) {
    const r = await Promise.race([inFrame(frames[f.frame], comboPage, f.id.split(':')[1], null).catch(() => null), pause(4000).then(() => null)]);
    // One or none means the list only fills in as you type, such as a city search.
    if (!r || r.options.length < (r.multi ? 1 : 2)) continue;
    // Multiple-choice menus leave out what is already picked, so put that back.
    f.options = r.multi ? [...new Set([...f.value.split(' | ').filter(Boolean), ...r.options])] : r.options;
    // “India +91” may be shown as just “+91” once chosen.
    if (f.value && !r.multi && !r.options.includes(f.value)) {
      const same = r.options.filter((o) => o.endsWith(` ${f.value}`));
      if (same.length === 1) f.value = same[0];
      else f.options = [f.value, ...r.options];
    }
    f.kind = r.multi ? 'multi' : 'choice';
  }
}

export async function press(win: BrowserWindow, action: FormAction): Promise<boolean> {
  const frame = win.webContents.mainFrame.framesInSubtree[action.frame];
  return frame ? inFrame(frame, pressAction, action.label) : false;
}

const isCombo = (f: Pick<FormField, 'inputType'>): boolean => f.inputType === 'combobox' || f.inputType === 'listbox';

/** Identifies a form page by what it asks, ignoring what has been typed. */
export function signature(p: { fields: Pick<FormField, 'label' | 'kind' | 'inputType'>[]; action: Pick<FormAction, 'label'> | null; auth?: { mode: AuthMode; origin: string } | null; step?: string }): string {
  return JSON.stringify([p.fields.map((f) => [f.label, isCombo(f) ? 'combo' : f.kind]), p.action?.label ?? '', p.auth?.mode, p.auth?.origin, p.step ?? '']);
}
