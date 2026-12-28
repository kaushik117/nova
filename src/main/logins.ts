// Logins for company job sites. Encrypted with Windows' per-user key (Electron safeStorage) and kept
// out of nova.json, the snapshot, the activity log and every AI prompt.
import { clipboard, safeStorage } from 'electron';
import { randomInt } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { LoginInfo } from '@shared/types';
import { store } from './store';
import { nowIso, uid } from './util';

interface Login extends LoginInfo {
  password: string;
}

let cache: Login[] | null = null;
const file = (): string => path.join(store.dataDir(), 'logins.bin');

function all(): Login[] {
  if (cache) return cache;
  if (!safeStorage.isEncryptionAvailable()) throw new Error('Windows encryption is not available, so Nova can’t keep logins on this PC.');
  if (!fs.existsSync(file())) return (cache = []);
  try {
    cache = JSON.parse(safeStorage.decryptString(fs.readFileSync(file()))) as Login[];
  } catch {
    // Left untouched on disk: it may open again under the right Windows account.
    throw new Error('Nova can’t unlock your saved logins. They only open on the PC and Windows account that saved them.');
  }
  return cache;
}

function write(next: Login[]): void {
  const tmp = `${file()}.tmp`;
  fs.writeFileSync(tmp, safeStorage.encryptString(JSON.stringify(next)));
  fs.renameSync(tmp, file());
  cache = next;
}

const get = (id: string): Login => {
  const l = all().find((x) => x.id === id);
  if (!l) throw new Error('That login is no longer saved.');
  return l;
};

/** Big sign-in providers hold far more than a job application, so those are always left to the user. */
const PROVIDERS = /(^|\.)(linkedin|google|facebook|apple|icloud|microsoft|microsoftonline|live|indeed|github)\.com$/i;

/** Passwords only go to encrypted pages (or this PC), and never to a shared sign-in provider. */
export function usableOrigin(origin: string): boolean {
  try {
    const u = new URL(origin);
    return (u.protocol === 'https:' || (u.protocol === 'http:' && u.hostname === '127.0.0.1')) && !PROVIDERS.test(u.hostname);
  } catch {
    return false;
  }
}

export function list(): LoginInfo[] {
  return all()
    .filter((l) => l.state !== 'draft')
    .map(({ password: _password, ...rest }) => rest);
}

export const forOrigin = (origin: string): LoginInfo | undefined => all().find((l) => l.origin === origin);
export const password = (id: string): string => get(id).password;

/** The password for one site. Throws unless `origin` is exactly the site it was saved for. */
export function secretFor(id: string, origin: string): string {
  const l = get(id);
  if (l.origin !== origin || !usableOrigin(origin)) throw new Error('This page is not the site that login belongs to, so Nova did not type it.');
  return l.password;
}

export function patch(id: string, change: Partial<Pick<Login, 'username' | 'password' | 'state' | 'usedAt'>>): void {
  get(id);
  write(all().map((l) => (l.id === id ? { ...l, ...change } : l)));
}

/** A login for an account that doesn't exist yet. Reused until the site accepts it. */
export function draft(origin: string, company: string, username: string, maxLength: number): LoginInfo {
  const old = forOrigin(origin);
  if (old) return old;
  const l: Login = { id: uid('login_'), origin, company, username, password: generate(maxLength), state: 'draft', createdAt: nowIso() };
  write([...all(), l]);
  return l;
}

/** The user typed or changed a login. There is one per site. */
export function save(input: { id?: string; site: string; username: string; password: string; company?: string }): LoginInfo {
  const username = input.username.trim();
  if (input.id) {
    const l = get(input.id);
    patch(l.id, { username: username || l.username, ...(input.password ? { password: input.password } : {}) });
    return get(l.id);
  }
  let origin = '';
  try {
    origin = new URL(/^https?:\/\//i.test(input.site) ? input.site : `https://${input.site.trim()}`).origin;
  } catch {
    throw new Error('That is not a web address.');
  }
  if (!usableOrigin(origin)) throw new Error('Nova only keeps logins for company job sites with a secure (https) address.');
  if (!username || !input.password) throw new Error('Enter both the email or username and the password.');
  const old = forOrigin(origin);
  const l: Login = { id: old?.id ?? uid('login_'), origin, company: input.company ?? old?.company ?? '', username, password: input.password, state: 'saved', createdAt: old?.createdAt ?? nowIso() };
  write([...all().filter((x) => x.origin !== origin), l]);
  return l;
}

export function remove(id: string): void {
  write(all().filter((l) => l.id !== id));
}

export function clearAll(): void {
  fs.rmSync(file(), { force: true });
  cache = null;
}

export function copy(id: string): void {
  const secret = password(id);
  clipboard.writeText(secret);
  setTimeout(() => {
    void Promise.resolve(clipboard.readText()).then((now) => now === secret && clipboard.clear());
  }, 45_000);
}

/** Random, with every kind of character that sites commonly insist on. */
function generate(maxLength: number): string {
  const sets = ['ABCDEFGHJKLMNPQRSTUVWXYZ', 'abcdefghijkmnpqrstuvwxyz', '23456789', '!@#$%*'];
  const length = maxLength > 0 ? Math.min(18, Math.max(8, maxLength)) : 18;
  const pick = (s: string): string => s[randomInt(s.length)];
  const out = sets.map(pick);
  while (out.length < length) out.push(pick(sets.join('')));
  for (let i = out.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out.join('');
}
