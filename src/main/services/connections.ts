import type { Connections, Provider } from '@shared/types';
import { checkChatGpt } from '../agent/chatgpt';
import { checkClaude } from '../agent/claude';
import { load, novaSession, openWindow } from '../browser/browser';
import { emit } from '../events';
import { store } from '../store';
import { checkApify } from './apify';

export const LINKEDIN = process.env.NOVA_LINKEDIN_BASE ?? 'https://www.linkedin.com';

const state: Connections = { apify: { state: 'unknown' }, linkedin: { state: 'unknown' }, claude: { state: 'unknown' }, chatgpt: { state: 'unknown' } };
export const connections = (): Connections => state;

function set<K extends keyof Connections>(key: K, value: Connections[K]): void {
  state[key] = value;
  emit('connections', { ...state });
}

export async function linkedInSignedIn(): Promise<boolean> {
  if (process.env.NOVA_LINKEDIN_BASE) return true;
  // Only checks that LinkedIn's sign-in cookie exists; its value is never read or stored by Nova.
  return (await novaSession().cookies.get({ url: LINKEDIN, name: 'li_at' })).length > 0;
}

export async function check(which: Provider | 'linkedin' | 'apify'): Promise<void> {
  if (which === 'apify') return set('apify', await checkApify());
  if (which === 'linkedin') {
    set('linkedin', (await linkedInSignedIn()) ? { state: 'connected', detail: 'Signed in, in Nova’s browser' } : { state: 'off' });
    return;
  }
  if (!store.data.settings.enabled[which]) return set(which, { state: 'off' });
  if (state[which].state === 'checking') return;
  set(which, { state: 'checking' });
  const result = await (which === 'claude' ? checkClaude() : checkChatGpt());
  set(which, store.data.settings.enabled[which] ? result : { state: 'off' });
}

export async function openLinkedIn(): Promise<void> {
  const win = openWindow('linkedin', 'Nova browser');
  win.show();
  await load(win, `${LINKEDIN}/${(await linkedInSignedIn()) ? 'jobs/' : 'login'}`);
}

export async function signOutLinkedIn(): Promise<void> {
  await novaSession().clearStorageData({ storages: ['cookies', 'localstorage', 'indexdb', 'cachestorage', 'serviceworkers'] });
  await check('linkedin');
}

export function watchLinkedIn(): void {
  novaSession().cookies.on('changed', (_e, cookie) => {
    if (cookie.name === 'li_at' && cookie.domain?.endsWith('linkedin.com')) void check('linkedin');
  });
}
