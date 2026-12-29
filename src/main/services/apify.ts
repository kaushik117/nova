// Finds LinkedIn openings through Apify, so searching never touches the person's LinkedIn account.
// Only job titles, places and known job ids are sent. The resume and logins never are.
import { safeStorage } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import type { ConnectionStatus } from '@shared/types';
import type { Job } from '../jobs';
import { store } from '../store';

const API = (process.env.NOVA_E2E && process.env.NOVA_APIFY_BASE) || 'https://api.apify.com/v2';
const ACTOR = 'valig~linkedin-jobs-scraper';
/** Per title and place. With the spending cap, one bad run can't use up a month's credit. */
export const PER_SEARCH = 200;
const MAX_USD = 0.15;

const file = (): string => path.join(store.dataDir(), 'apify.bin');
export const hasToken = (): boolean => fs.existsSync(file());

function token(): string {
  if (!hasToken()) throw new Error('Connect Apify in Settings first.');
  try {
    return safeStorage.decryptString(fs.readFileSync(file()));
  } catch {
    throw new Error('Nova can’t unlock your Apify token. Paste it again in Settings.');
  }
}

export function clearToken(): void {
  fs.rmSync(file(), { force: true });
}

/** Reading again is free, so a hiccup at Apify gets a few more tries. Starting a run is never repeated: it could be paid for twice. */
async function call<T>(route: string, opts: Parameters<typeof once>[1] = {}): Promise<T> {
  for (let tries = 1; ; tries++) {
    try {
      return await once<T>(route, opts);
    } catch (error) {
      if (opts.body || opts.method || opts.signal?.aborted || tries >= 4 || !/could not reach|error 5\d\d/i.test((error as Error).message)) throw error;
      await new Promise((r) => setTimeout(r, process.env.NOVA_E2E ? 50 : 3000 * tries));
    }
  }
}

async function once<T>(route: string, opts: { key?: string; body?: unknown; method?: string; signal?: AbortSignal } = {}): Promise<T> {
  const limit = AbortSignal.timeout(90_000);
  let res: Response;
  try {
    res = await fetch(`${API}/${route}`, {
      method: opts.method ?? (opts.body ? 'POST' : 'GET'),
      headers: { authorization: `Bearer ${opts.key ?? token()}`, ...(opts.body ? { 'content-type': 'application/json' } : {}) },
      body: opts.body ? JSON.stringify(opts.body) : undefined,
      signal: opts.signal ? AbortSignal.any([opts.signal, limit]) : limit,
    });
  } catch (error) {
    if (opts.signal?.aborted) throw error;
    throw new Error('Nova could not reach Apify. Check your connection.');
  }
  const json = (await res.json().catch(() => null)) as { error?: { message?: string } } | null;
  if (res.ok && json) return json as T;
  if (res.status === 401) throw new Error('Apify did not accept the token. It may have expired; create a new one and paste it in Settings.');
  if (/memory|concurrent/i.test(json?.error?.message ?? '')) throw new Error('Apify is busy with your other runs. Nova will try this search again next time.');
  if (res.status === 402 || /usage|limit|credit/i.test(json?.error?.message ?? '')) throw new Error(`Your Apify plan has run out for now: ${json?.error?.message ?? 'usage limit reached'}`);
  throw new Error(`Apify reported a problem: ${res.status >= 500 ? `error ${res.status}` : (json?.error?.message ?? `error ${res.status}`)}`);
}

async function describe(key?: string): Promise<string> {
  const me = await call<{ data: { username?: string } }>('users/me', { key });
  // The spend is a nicety; a token limited to running the scraper may not be allowed to see it.
  const usage = await call<{ data: { limits?: { maxMonthlyUsageUsd?: number }; current?: { monthlyUsageUsd?: number } } }>('users/me/limits', { key }).catch(() => null);
  const used = usage?.data.current?.monthlyUsageUsd;
  const max = usage?.data.limits?.maxMonthlyUsageUsd;
  return [me.data.username && `Signed in as ${me.data.username}`, used !== undefined && `$${used.toFixed(2)} used this month${max ? ` of $${max}` : ''}`].filter(Boolean).join(', ');
}

export async function connect(raw: string): Promise<void> {
  const key = raw.trim();
  if (!/^[\w-]{20,}$/.test(key)) throw new Error('That does not look like an Apify token. It usually starts with apify_api_.');
  if (!safeStorage.isEncryptionAvailable()) throw new Error('Windows encryption is not available, so Nova can’t keep the token on this PC.');
  await describe(key);
  fs.writeFileSync(file(), safeStorage.encryptString(key));
}

export async function checkApify(): Promise<ConnectionStatus> {
  if (!hasToken()) return { state: 'off' };
  try {
    return { state: 'connected', detail: await describe() };
  } catch (error) {
    return { state: 'error', error: (error as Error).message };
  }
}

interface RawJob {
  id?: string | number;
  url?: string;
  title?: string;
  location?: string;
  companyName?: string;
  experienceLevel?: string;
  contractType?: string;
  salary?: string;
  applyType?: string;
  postedTimeAgo?: string;
  postedDate?: string;
  description?: string;
}

export interface Found {
  id: string;
  company: string;
  contract: string;
  easyApply: boolean;
  text: string;
}

interface Run {
  data: { id: string; status: string; defaultDatasetId: string; statusMessage?: string };
}

/** Runs one search and waits for it. `complete` is false when there may be more than was returned. */
export async function findJobs(q: { title: string; place: string; day: boolean; skip: string[] }, job: Job): Promise<{ found: Found[]; complete: boolean }> {
  const { signal } = job;
  let run = await call<Run>(`acts/${ACTOR}/runs?waitForFinish=30&timeout=600&maxTotalChargeUsd=${MAX_USD}`, {
    body: { keywords: q.title, ...(q.place ? { location: q.place } : {}), datePosted: q.day ? 'r86400' : 'r604800', limit: PER_SEARCH, skipJobId: q.skip },
    signal,
  });
  const { id } = run.data;
  try {
    for (let i = 0; i < 25 && /^(READY|RUNNING|TIMING-OUT|ABORTING)$/.test(run.data.status); i++) run = await call<Run>(`actor-runs/${id}?waitForFinish=30`, { signal });
  } catch (error) {
    // Don't leave a run spending credit that nobody is waiting for.
    void call(`actor-runs/${id}/abort`, { method: 'POST' }).catch(() => undefined);
    throw error;
  }
  const ok = run.data.status === 'SUCCEEDED';
  const rows = await call<RawJob[]>(`datasets/${run.data.defaultDatasetId}/items?clean=true&format=json&limit=1000`, { signal });
  if (!ok && !rows.length) throw new Error(`The search on Apify did not finish (${run.data.status.toLowerCase()})${run.data.statusMessage ? `: ${run.data.statusMessage}` : '.'}`);
  const found = rows.flatMap((r): Found[] => {
    const key = String(r.id ?? '');
    if (!/^\d{6,}$/.test(key) || !r.title || !r.description) return [];
    const facts = [['Company', r.companyName], ['Location', r.location], ['Posted', r.postedTimeAgo || r.postedDate], ['Salary', r.salary], ['Job type', r.contractType], ['Level', r.experienceLevel]];
    return [{
      id: key,
      company: r.companyName ?? '',
      contract: r.contractType ?? '',
      easyApply: /easy/i.test(r.applyType ?? ''),
      text: [r.title, ...facts.filter(([, v]) => v).map(([k, v]) => `${k}: ${v}`), '', r.description].join('\n').slice(0, 16_000),
    }];
  });
  return { found, complete: ok && rows.length < PER_SEARCH };
}
