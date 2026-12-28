import type { BrowserWindow } from 'electron';
import { lastToday } from '@shared/schedule';
import type { JobType, Opening, WorkMode } from '@shared/types';
import { ask, providerFor } from '../agent';
import { matchJob, type MatchResult } from '../agent/prompts';
import { getWindow, inFrame, load, openWindow, pause } from '../browser/browser';
import { collectPostings, readPosting } from '../browser/page';
import { notify, toast } from '../events';
import { jobs, type Job } from '../jobs';
import { log, store } from '../store';
import { clamp, errorMessage, nowIso, uid } from '../util';
import { findJobs, hasToken } from './apify';
import { check, LINKEDIN, linkedInSignedIn } from './connections';
import { resumeDoc } from './resume';

// LinkedIn shows 25 openings a page. Runs are unhurried: they use the person's own account.
const PER_PAGE = 25;
const MAX_PAGES = 12;
const breather = (): Promise<void> => pause(process.env.NOVA_E2E ? 50 : 2500 + Math.random() * 2500);

const MODE: Record<WorkMode, string> = { 'On site': '1', Remote: '2', Hybrid: '3' };
const TYPE: Record<JobType, string> = { 'Full time': 'F', Contract: 'C', 'Part time': 'P' };

function searchUrls(): string[] {
  const { titles, locations, modes, types } = store.data.prefs;
  const urls: string[] = [];
  for (const place of locations.length ? locations : ['']) {
    for (const title of titles) {
      const q = new URLSearchParams({ keywords: title, f_TPR: 'r604800', sortBy: 'DD' });
      if (place) q.set('location', place);
      if (modes.length) q.set('f_WT', modes.map((m) => MODE[m]).join(','));
      if (types.length) q.set('f_JT', types.map((t) => TYPE[t]).join(','));
      urls.push(`${LINKEDIN}/jobs/search/?${q}`);
    }
  }
  return urls;
}

async function judge(text: string, job: Job, base: Pick<Opening, 'source' | 'url' | 'externalId' | 'easyApply'>): Promise<Opening | null> {
  const m = await ask<MatchResult>('match', job, matchJob(text, resumeDoc(), store.data.prefs));
  if (!m.isJob || !m.role) return null;
  const { isJob: _isJob, ...rest } = m;
  return { ...rest, ...base, id: uid('job_'), fit: clamp(Math.round(m.fit), 0, 100), description: text, status: 'new', foundAt: nowIso() };
}

const same = (a: string, b: string): boolean => a.trim().toLowerCase() === b.trim().toLowerCase();

function keep(o: Opening): boolean {
  const skip = store.data.prefs.skipCompanies.some((c) => same(c, o.company));
  const twin = store.data.openings.some((x) => same(x.role, o.role) && same(x.company, o.company) && same(x.place, o.place));
  if (skip || twin) return false;
  store.mutate((d) => void d.openings.push(o));
  return true;
}

function assertSignedIn(url: string, key: string): void {
  if (!/\/(authwall|login|uas|checkpoint)\b/.test(new URL(url).pathname)) return;
  getWindow(key)?.show();
  throw new Error('LinkedIn wants you to sign in or confirm it is you. Do that in the window Nova opened, then search again.');
}

const WEEK = 7 * 24 * 3600_000;
const known = (id: string): boolean => store.data.seen.includes(id) || store.data.queue.some((q) => q.id === id) || store.data.openings.some((o) => o.externalId === id);

/** Finds every opening of the last 7 days that Nova hasn't met before, and puts it in the queue. */
async function collect(win: BrowserWindow, job: Job): Promise<void> {
  const skip = store.data.prefs.skipCompanies.map((c) => c.toLowerCase()).filter(Boolean);
  for (const url of searchUrls()) {
    const q = new URL(url).searchParams;
    const met = new Set<string>();
    for (let page = 0; page < MAX_PAGES; page++) {
      if (job.signal.aborted) return;
      job.activity('fetch', `Looking for ${q.get('keywords')}${q.get('location') ? ` in ${q.get('location')}` : ''}, page ${page + 1}`);
      await load(win, page ? `${url}&start=${page * PER_PAGE}` : url);
      assertSignedIn(win.webContents.getURL(), 'search');
      const look = async (): Promise<{ id: string; text: string }[]> => (await inFrame(win.webContents.mainFrame, collectPostings)).filter((c) => !met.has(c.id));
      let cards = await look();
      // An empty page may just be slow. Look again before taking it for the end.
      if (!cards.length) {
        await breather();
        cards = await look();
      }
      for (const c of cards) met.add(c.id);
      const fresh = cards.filter((c) => !known(c.id) && !skip.some((s) => c.text.toLowerCase().includes(s)));
      store.mutate((d) => {
        for (const c of fresh) d.queue.push({ id: c.id, at: nowIso(), tries: 0 });
      });
      await breather();
      // Newest come first, so once a search was read to its end, a page of known openings means the rest are known too.
      const caughtUp = !fresh.length && store.data.swept.includes(url);
      if (cards.length && !caughtUp) continue;
      if (!cards.length && page) store.mutate((d) => void (d.swept = [...new Set([...d.swept, url])].slice(-200)));
      break;
    }
  }
}

/** The same through Apify, which returns each posting in full. */
async function collectApify(job: Job): Promise<void> {
  const { titles, locations, types, skipCompanies } = store.data.prefs;
  const skip = skipCompanies.map((c) => c.toLowerCase()).filter(Boolean);
  let failed: unknown;
  let worked = false;
  for (const place of locations.length ? locations : [''])
    for (const title of titles) {
      if (job.signal.aborted) return;
      job.activity('fetch', `Looking for ${title}${place ? ` in ${place}` : ''} through Apify`);
      const key = `${title}|${place}`.toLowerCase();
      const last = store.data.apifySwept[key];
      const started = nowIso();
      const have = store.data.queue.filter((q) => q.post).map((q) => q.id);
      const skipIds = [...new Set([...store.data.openings.flatMap((o) => o.externalId ?? []), ...have, ...store.data.seen.slice(-3000)])];
      try {
        // Everything older was already returned by a complete search in the last 20 hours. Results cost money.
        const day = !!last && Date.now() - Date.parse(last) < 20 * 3600_000;
        const { found, complete } = await findJobs({ title, place, day, skip: skipIds }, job);
        worked = true;
        store.mutate((d) => {
          for (const f of found) {
            if (skipIds.includes(f.id) || d.queue.some((q) => q.id === f.id && q.post)) continue;
            const wrongType = types.length > 0 && /^(full.?time|part.?time|contract|temporary|internship|volunteer)$/i.test(f.contract) && !types.some((t) => t.replace(/\W/g, '').toLowerCase() === f.contract.replace(/\W/g, '').toLowerCase());
            if (wrongType || skip.some((s) => f.company.toLowerCase().includes(s))) continue;
            d.queue = d.queue.filter((q) => q.id !== f.id);
            d.queue.push({ id: f.id, at: nowIso(), tries: 0, post: { text: f.text, easyApply: f.easyApply } });
          }
          if (complete) d.apifySwept[key] = started;
        });
      } catch (error) {
        if (job.signal.aborted) return;
        failed = error;
        // One search can fail alone, but a bad token or empty credit stops them all.
        if (/token|run out|reach Apify/i.test(errorMessage(error))) break;
      }
    }
  if (failed && !worked && !store.data.queue.some((q) => q.post)) throw failed;
  if (failed) log(`Some searches on Apify failed: ${errorMessage(failed)}`);
}

/** LinkedIn's own filter covers the last 7 days; this catches ones that aged while they waited. */
const tooOld = (text: string): boolean => /\b([2-9]|\d\d) weeks? ago|\b\d+ (month|year)s? ago/i.test(text.slice(0, 700)) && !/reposted/i.test(text.slice(0, 700));

async function openPosting(url: string): Promise<ReturnType<typeof readPosting>> {
  const win = openWindow('search', 'Nova browser');
  await load(win, url);
  assertSignedIn(win.webContents.getURL(), 'search');
  return inFrame(win.webContents.mainFrame, readPosting);
}

export async function search(background = false): Promise<void> {
  if (jobs.list().some((j) => j.kind === 'search' && j.status === 'running')) return;
  resumeDoc();
  providerFor('match');
  if (!store.data.prefs.titles.length) throw new Error('Add at least one job title in Preferences first.');
  const apify = store.data.settings.searchWith === 'apify';
  if (apify && !hasToken()) throw new Error('Connect Apify in Settings first.');
  if (!apify && !(await linkedInSignedIn())) throw new Error('Sign in to LinkedIn in Settings first.');
  const job = jobs.start('search', 'Searching LinkedIn', { model: providerFor('match'), background });
  store.mutate((d) => {
    d.lastSearchAt = nowIso();
    d.queue = d.queue.filter((q) => Date.now() - Date.parse(q.at) < WEEK);
  });
  let added = 0;
  let good = 0;
  let failed = '';
  const drop = (id: string): void =>
    store.mutate((d) => {
      d.queue = d.queue.filter((q) => q.id !== id);
      d.seen = [...d.seen, id].slice(-20_000);
    });
  try {
    if (apify) await collectApify(job);
    else await collect(openWindow('search', 'Nova browser'), job);
    if (job.signal.aborted) return;
    // The newest finds are read first, so a long queue never holds up today's openings.
    const todo = store.data.queue.filter((q) => q.post || !apify).sort((a, b) => b.at.localeCompare(a.at)).slice(0, store.data.prefs.readLimit);
    const running = new Set<Promise<void>>();
    for (const [i, { id, post }] of todo.entries()) {
      if (job.signal.aborted) break;
      job.activity('fetch', `Reading opening ${i + 1} of ${todo.length}`);
      const url = `${LINKEDIN}/jobs/view/${id}/`;
      const p = post ? { text: post.text, apply: post.easyApply ? 'easy' : 'external', applied: false } : await openPosting(url);
      if (p.applied || tooOld(p.text) || /no longer accepting applications/i.test(p.text)) {
        drop(id);
        continue;
      }
      if (p.apply === 'none' || p.text.length < 200) {
        // Probably didn't load properly. Try again in later searches before giving up on it.
        store.mutate((d) => {
          const q = d.queue.find((x) => x.id === id);
          if (q) q.tries++;
        });
        if ((store.data.queue.find((x) => x.id === id)?.tries ?? 3) >= 3) drop(id);
        await breather();
        continue;
      }
      const work = judge(p.text, job, { source: 'linkedin', url, externalId: id, easyApply: p.apply === 'easy' })
        .then((o) => {
          drop(id);
          if (o && keep(o)) {
            added++;
            if (o.fit >= store.data.prefs.minFit) good++;
          }
        })
        .catch((error: unknown) => void (failed = errorMessage(error)))
        .finally(() => running.delete(work));
      running.add(work);
      // Two AI reads at a time is plenty.
      if (running.size >= 2) await Promise.race(running);
      // The AI is out of reach or over its limit. Whatever is left stays in the queue.
      if (failed) break;
      if (!post) await breather();
    }
    await Promise.all(running);
    if (job.signal.aborted) return;
    if (failed && !added) throw new Error(failed);
    const left = store.data.queue.length;
    if (apify) void check('apify');
    log(`Searched LinkedIn${apify ? ' through Apify' : ''}${background ? ' on schedule' : ''}. Added ${added} new ${added === 1 ? 'opening' : 'openings'}, ${good} of them a good fit.${left ? ` ${left} more will be read next time.` : ''}${failed ? ` Stopped early: ${failed}` : ''}`);
    job.done();
    if (good) notify('Nova found new matches', `${good} new ${good === 1 ? 'opening' : 'openings'} to review.`, { name: 'matches' });
    if (!background) toast({ kind: good ? 'success' : 'info', title: good ? `${good} new ${good === 1 ? 'match' : 'matches'}` : 'No new matches this time', body: added > good ? `${added - good} more scored below your ${store.data.prefs.minFit}% limit.` : undefined });
  } catch (error) {
    if (job.signal.aborted) return;
    job.fail(error);
    log(`Search stopped: ${errorMessage(error)}`);
    toast({ kind: 'error', title: 'Search stopped', body: errorMessage(error) });
    if (background) notify('Scheduled search stopped', errorMessage(error), { name: 'activity' });
  }
}

export async function addLink(raw: string): Promise<void> {
  resumeDoc();
  const url = /^https?:\/\//i.test(raw.trim()) ? raw.trim() : `https://${raw.trim()}`;
  if (!URL.canParse(url) || !new URL(url).hostname.match(/\.|^localhost$/)) throw new Error('That does not look like a web link.');
  if (store.data.openings.some((o) => o.url === url)) throw new Error('That opening is already in your list.');
  const job = jobs.start('link', `Reading ${new URL(url).hostname}`, { model: providerFor('match') });
  void (async () => {
    try {
      const win = openWindow('link', 'Nova browser');
      job.activity('fetch', 'Opening the page');
      await load(win, url);
      const linked = /(^|\.)linkedin\.com$/.test(new URL(win.webContents.getURL()).hostname);
      if (linked) assertSignedIn(win.webContents.getURL(), 'link');
      const p = await inFrame(win.webContents.mainFrame, readPosting);
      job.activity('thinking', 'Comparing it with your resume');
      const o = await judge(p.text, job, { source: linked ? 'linkedin' : 'link', url, easyApply: linked && p.apply === 'easy' });
      if (!o) throw new Error('Nova could not find a job posting on that page.');
      if (!keep(o)) throw new Error(`${o.role} at ${o.company} is already in your list, or you chose to skip that company.`);
      log(`Read the link you added: ${o.role} at ${o.company}, ${o.fit}% match.`);
      job.done();
      toast({ kind: 'success', title: `Added ${o.company}`, body: `${o.fit}% match`, action: { label: 'See it', route: 'matches', params: { id: o.id } } });
    } catch (error) {
      job.fail(error);
      if (!job.signal.aborted) toast({ kind: 'error', title: "Couldn't add that job", body: errorMessage(error) });
    }
  })();
}

/** Runs each scheduled time once. A time missed earlier today, with Nova closed or the PC asleep, runs as soon as it can. */
export function startSchedule(): void {
  const tick = (): void => {
    const { onboarded, prefs, lastSlot } = store.data;
    if (!onboarded || !prefs.scheduleOn) return;
    const slot = lastToday(prefs.schedule, new Date());
    if (!slot || (lastSlot && Date.parse(lastSlot) >= slot.getTime())) return;
    // Wait for a running search instead of losing this one.
    if (jobs.list().some((j) => j.kind === 'search' && j.status === 'running')) return;
    store.mutate((d) => void (d.lastSlot = slot.toISOString()));
    search(true).catch((error: unknown) => {
      log(`The scheduled search could not start: ${errorMessage(error)}`);
      notify('Scheduled search could not start', errorMessage(error), { name: 'settings' });
    });
  };
  // At start, leave time for the connections to be checked.
  setTimeout(() => {
    tick();
    setInterval(tick, 20_000);
  }, process.env.NOVA_E2E ? 1500 : 15_000);
}
