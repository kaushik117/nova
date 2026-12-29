import type { BrowserWindow } from 'electron';
import { lastToday } from '@shared/schedule';
import type { JobType, Opening, SearchItem, SearchRun, WorkMode } from '@shared/types';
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

const MAX_ITEMS = 400;

const FLEXIBLE = /\b(hybrid|remote(ly)?|work(ing)? from (home|anywhere)|wfh|telecommut\w*|flexible work(ing)?)\b/i;
const OFFICE = /\b(wfo|work(ing)? from (the |our )?office|office[- ]based|(five|5) days( a| per)?( week)? (in|from|at) (the |our )?office)\b|\b(work ?mode|mode of work|work ?place type|work (model|arrangement))\W{0,8}(on-?\s?site|in-office)|\b(this is an?|role is|position is|requires? you to work|fully|100%) (fully )?(on-?\s?site|in-office)/i;
/** LinkedIn ignores the work mode filter for anyone not signed in, so Apify's results are checked here. Only a clear statement counts. */
const officeOnly = (text: string): boolean => OFFICE.test(text) && !FLEXIBLE.test(text);

/** Whether the years a job asks for overlap the wanted range. An open “10+” is taken as 10 to 15. A job that doesn't say always passes. */
function yearsFit(min = 0, max = 0): boolean {
  const { yearsMin, yearsMax } = store.data.prefs;
  if (!min && !max) return true;
  const top = max || min + 5;
  return top >= yearsMin && (!yearsMax || min <= yearsMax);
}
const yearsText = (min = 0, max = 0): string => (min && max ? (min === max ? `${min}` : `${min} to ${max}`) : max ? `up to ${max}` : `${min}+`);

/** The most years a posting mentions anywhere, 0 if none. When even that is too low, the AI need not read it. */
function mostYears(text: string): number {
  let most = 0;
  for (const m of text.matchAll(/(\d{1,2})\s*(\+)?\s*(?:(?:-|–|—|to)\s*(\d{1,2})\s*(\+)?\s*)?(?:years?|yrs?)\b/gi)) {
    const top = Number(m[3] ?? m[1]);
    most = Math.max(most, m[2] || m[4] ? top + 5 : top);
  }
  return most;
}

/** Title, company and place as Nova's Apify text writes them. The same job is often posted several times. */
function printOf(text: string): string {
  const lines = text.split('\n', 6);
  return lines[1]?.startsWith('Company: ') ? [lines[0], lines[1], lines.find((l) => l.startsWith('Location: ')) ?? ''].join('|').toLowerCase() : '';
}

const wordsOf = (s: string): string[] => s.toLowerCase().split(/[^a-z0-9+#.]+/).filter(Boolean);
/** How much of a wanted job title the posting's own title contains, from 0 to 1. LinkedIn's results are loose. */
function closeness(text: string, titles: string[]): number {
  const have = wordsOf(text.split('\n', 1)[0]);
  return Math.max(0, ...titles.map((t) => {
    const want = wordsOf(t);
    return want.length ? want.filter((w) => have.some((h) => h === w || (w.length > 4 && h.startsWith(w)))).length / want.length : 0;
  }));
}

/** Adds one opening to the search's own log. */
function note(run: SearchRun, result: SearchItem['result'], reason: string, it: { id: string; text: string } & Partial<SearchItem>): void {
  // LinkedIn's card and Nova's Apify text both start with the job title.
  const lines = it.text.split('\n').map((l) => l.trim()).filter(Boolean);
  const fact = (name: string): string => lines.slice(0, 8).find((l) => l.startsWith(`${name}: `))?.slice(name.length + 2) ?? '';
  const item: SearchItem = {
    title: (it.title || lines[0] || 'Opening').slice(0, 140),
    company: (it.company ?? fact('Company')).slice(0, 80),
    place: (it.place ?? fact('Location')).slice(0, 80),
    url: `${LINKEDIN}/jobs/view/${it.id}/`,
    result,
    fit: it.fit,
    reason: reason.slice(0, 260),
    openingId: it.openingId,
  };
  store.mutate(() => {
    // A long list of dropped ones must not crowd out the matches.
    if (result !== 'dropped' || run.items.length < MAX_ITEMS) run.items.push(item);
  });
}

const WEEK = 7 * 24 * 3600_000;
const known = (id: string): boolean => store.data.seen.includes(id) || store.data.queue.some((q) => q.id === id) || store.data.openings.some((o) => o.externalId === id);

/** Finds every opening of the last 7 days that Nova hasn't met before, and puts it in the queue. */
async function collect(win: BrowserWindow, job: Job, run: SearchRun): Promise<void> {
  const skip = store.data.prefs.skipCompanies.map((c) => c.toLowerCase()).filter(Boolean);
  for (const url of searchUrls()) {
    const q = new URL(url).searchParams;
    const met = new Set<string>();
    const row = run.rows.find((r) => r.title === q.get('keywords') && r.place === (q.get('location') ?? ''));
    if (row) row.state = 'searching';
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
      const unmet = cards.filter((c) => !known(c.id));
      const skipped = unmet.filter((c) => skip.some((s) => c.text.toLowerCase().includes(s)));
      for (const c of skipped) note(run, 'dropped', 'You chose to skip this company.', c);
      const fresh = unmet.filter((c) => !skipped.includes(c));
      store.mutate((d) => {
        // Remembered, so later searches leave them out.
        d.seen = [...d.seen, ...skipped.map((c) => c.id)].slice(-20_000);
        if (row) row.found += unmet.length;
        run.known += cards.length - unmet.length;
        for (const c of fresh) d.queue.push({ id: c.id, at: nowIso(), tries: 0, from: url });
      });
      await breather();
      // Newest come first, so once a search was read to its end, a page of known openings means the rest are known too.
      const caughtUp = !fresh.length && store.data.swept.includes(url);
      if (cards.length && !caughtUp) continue;
      if (!cards.length && page) store.mutate((d) => void (d.swept = [...new Set([...d.swept, url])].slice(-200)));
      break;
    }
    store.mutate(() => {
      if (row) row.state = 'done';
    });
  }
}

const SIDE_BY_SIDE = 4;

/** The same through Apify, which returns each posting in full. Several searches run at once, because each takes a minute or two. */
async function collectApify(job: Job, run: SearchRun): Promise<void> {
  const { types, skipCompanies } = store.data.prefs;
  const skip = skipCompanies.map((c) => c.toLowerCase()).filter(Boolean);
  const todo = [...run.rows];
  let failed: unknown;
  let worked = false;
  let stop = false;
  const one = async (row: SearchRun['rows'][number]): Promise<void> => {
    const { title, place } = row;
    store.mutate(() => (row.state = 'searching'));
    const key = `${title}|${place}`.toLowerCase();
    const last = store.data.apifySwept[key];
    const started = nowIso();
    const have = store.data.queue.filter((q) => q.post).map((q) => q.id);
    const skipIds = [...new Set([...store.data.openings.flatMap((o) => o.externalId ?? []), ...have, ...store.data.seen.slice(-3000)])];
    run.known = Math.max(run.known, skipIds.length);
    try {
      // Everything older was already returned by a complete search in the last 20 hours. Results cost money.
      const day = !!last && Date.now() - Date.parse(last) < 20 * 3600_000;
      const { found, complete } = await findJobs({ title, place, day, skip: skipIds }, job);
      worked = true;
      store.mutate((d) => {
        for (const f of found) {
          // Another search may have found or even read it in the meantime.
          if (d.seen.includes(f.id) || d.openings.some((o) => o.externalId === f.id) || d.queue.some((q) => q.id === f.id && q.post)) continue;
          const wrongType = types.length > 0 && /^(full.?time|part.?time|contract|temporary|internship|volunteer)$/i.test(f.contract) && !types.some((t) => t.replace(/\W/g, '').toLowerCase() === f.contract.replace(/\W/g, '').toLowerCase());
          const unwanted = skip.some((s) => f.company.toLowerCase().includes(s));
          if (wrongType || unwanted) {
            row.found++;
            d.seen.push(f.id);
            note(run, 'dropped', unwanted ? 'You chose to skip this company.' : `The job type is ${f.contract}, which is not in your preferences.`, f);
            continue;
          }
          d.queue = d.queue.filter((q) => q.id !== f.id);
          d.queue.push({ id: f.id, at: nowIso(), tries: 0, from: key, post: { text: f.text, easyApply: f.easyApply } });
          row.found++;
        }
        if (complete) d.apifySwept[key] = started;
        row.state = 'done';
      });
    } catch (error) {
      if (job.signal.aborted) return;
      failed = error;
      store.mutate(() => Object.assign(row, { state: 'error', error: errorMessage(error) }));
      // One search can fail alone, but a bad token or empty credit stops them all.
      if (/token|run out|reach Apify/i.test(errorMessage(error))) stop = true;
    }
  };
  const lane = async (): Promise<void> => {
    for (let next = todo.shift(); next && !stop && !job.signal.aborted; next = todo.shift()) await one(next);
  };
  await Promise.all(Array.from({ length: SIDE_BY_SIDE }, lane));
  if (failed && !worked && !store.data.queue.some((q) => q.post)) throw failed;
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
  const { titles, locations } = store.data.prefs;
  // Every place for the first title, then every place for the next, so no place waits for another.
  const rows = titles.flatMap((title) => (locations.length ? locations : ['']).map((place) => ({ title, place, found: 0, state: 'waiting' as const })));
  const run: SearchRun = { id: uid('run_'), at: nowIso(), via: apify ? 'apify' : 'linkedin', background, status: 'running', rows, items: [], known: 0, read: 0, added: 0, good: 0, minFit: store.data.prefs.minFit };
  store.mutate((d) => {
    d.searches.unshift(run);
    d.searches.length = Math.min(d.searches.length, 20);
  });
  let failed = '';
  const drop = (id: string): void =>
    store.mutate((d) => {
      d.queue = d.queue.filter((q) => q.id !== id);
      d.seen = [...d.seen, id].slice(-20_000);
    });
  try {
    let gathering = apify;
    let gatherError: unknown;
    // Apify's results are read as they arrive. LinkedIn's own pages share one window with the reading, so they come first.
    const gather = apify
      ? collectApify(job, run).catch((error: unknown) => void (gatherError = error)).finally(() => (gathering = false))
      : collect(openWindow('search', 'Nova browser'), job, run);
    if (!apify) await gather;
    if (job.signal.aborted) return;
    const limit = store.data.prefs.readLimit;
    const read = new Set<string>();
    const share = new Map<string, number>();
    const turns = (from = ''): number => share.get(from) ?? 0;
    const waiting = (): typeof store.data.queue => store.data.queue.filter((q) => (q.post || !apify) && !read.has(q.id));
    const running = new Set<Promise<void>>();
    const near = new Map<string, number>();
    const rank = (q: (typeof store.data.queue)[number]): number => {
      if (!near.has(q.id)) near.set(q.id, q.post ? closeness(q.post.text, titles) : 0);
      return near.get(q.id) ?? 0;
    };
    const have = new Set(store.data.openings.map((o) => printOf(o.description)).filter(Boolean));
    const { modes, yearsMin } = store.data.prefs;
    const tooJunior = (text: string): boolean => {
      const most = yearsMin ? mostYears(text) : 0;
      return most > 0 && most < yearsMin;
    };
    const unwanted = (mode: string): boolean => modes.length > 0 && !modes.includes(mode as WorkMode);
    while (read.size < limit && !job.signal.aborted) {
      // Until every search is back, each may use only its share, so a slow one still gets read.
      const cap = gathering ? Math.max(1, Math.floor(limit / (run.rows.length + 1))) : limit;
      const rest = waiting().filter((q) => turns(q.from) < cap);
      const searches = gathering ? `${run.rows.filter((r) => r.state === 'done' || r.state === 'error').length} of ${run.rows.length} searches done` : '';
      if (!rest.length) {
        if (!gathering) break;
        job.activity('fetch', `Searching through Apify, ${searches}`);
        await pause(process.env.NOVA_E2E ? 50 : 1000);
        continue;
      }
      // Each title and place takes its turn, so one with hundreds of openings can't use up the limit.
      // Within a turn, the closest job title goes first, then the newest find.
      const { id, post, from } = rest.reduce((a, b) => ((turns(a.from) - turns(b.from) || rank(b) - rank(a) || b.at.localeCompare(a.at)) > 0 ? b : a));
      // Settled without the AI, so these don't use up the reading limit.
      const print = post ? printOf(post.text) : '';
      const reason = print && have.has(print) ? 'A repost of a job you already have.' : post && unwanted('On site') && officeOnly(post.text) ? 'The posting says it is office-based, which is not in your preferences.' : post && tooJunior(post.text) ? 'It asks for fewer years of experience than you set.' : '';
      if (reason) {
        drop(id);
        note(run, 'dropped', reason, { id, text: post?.text ?? '' });
        continue;
      }
      if (print) have.add(print);
      read.add(id);
      share.set(from ?? '', turns(from) + 1);
      job.activity('fetch', `Reading opening ${read.size} of ${gathering ? limit : Math.min(limit, read.size + rest.length - 1)}${searches && ` (Apify: ${searches})`}`);
      const url = `${LINKEDIN}/jobs/view/${id}/`;
      const p = post ? { text: post.text, apply: post.easyApply ? 'easy' : 'external', applied: false } : await openPosting(url);
      if (p.applied || tooOld(p.text) || /no longer accepting applications/i.test(p.text)) {
        drop(id);
        note(run, 'dropped', p.applied ? 'You already applied on LinkedIn.' : tooOld(p.text) ? 'It was posted more than 7 days ago.' : 'It no longer accepts applications.', { id, text: p.text });
        continue;
      }
      if (p.apply === 'none' || p.text.length < 200) {
        // Probably didn't load properly. Try again in later searches before giving up on it.
        store.mutate((d) => {
          const q = d.queue.find((x) => x.id === id);
          if (q) q.tries++;
        });
        if ((store.data.queue.find((x) => x.id === id)?.tries ?? 3) >= 3) {
          drop(id);
          note(run, 'dropped', 'The posting did not load after 3 tries.', { id, text: p.text });
        }
        await breather();
        continue;
      }
      const work = judge(p.text, job, { source: 'linkedin', url, externalId: id, easyApply: p.apply === 'easy' })
        .then((o) => {
          drop(id);
          const wrongMode = !!o?.mode && unwanted(o.mode);
          const wrongYears = !!o && !yearsFit(o.yearsMin, o.yearsMax);
          const kept = !!o && !wrongMode && !wrongYears && keep(o);
          const facts = { id, text: p.text, ...(o ? { title: o.role, company: o.company, place: o.place, fit: o.fit } : {}) };
          if (!o) note(run, 'dropped', 'It did not look like a job posting.', facts);
          else if (wrongMode) note(run, 'dropped', `The work mode is ${o.mode.toLowerCase()}, which is not in your preferences.`, facts);
          else if (wrongYears) note(run, 'dropped', `It asks for ${yearsText(o.yearsMin, o.yearsMax)} years of experience, outside the range you set.`, facts);
          else if (!kept) note(run, 'dropped', 'The same job is already in your list, or you skip this company.', facts);
          else note(run, o.fit >= run.minFit ? 'matched' : 'low', o.why, { ...facts, openingId: o.id });
          store.mutate(() => {
            run.read++;
            if (kept) run.added++;
            if (kept && o.fit >= run.minFit) run.good++;
          });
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
    if (gathering && !job.signal.aborted) job.activity('fetch', 'Waiting for the last Apify searches');
    await gather;
    if (job.signal.aborted) return;
    if (gatherError) throw gatherError;
    const { added, good } = run;
    if (failed && !added) throw new Error(failed);
    const left = store.data.queue.length;
    if (apify) void check('apify');
    if (failed) run.error = `Stopped early: ${failed}`;
    run.status = 'done';
    log(`Searched LinkedIn${apify ? ' through Apify' : ''}${background ? ' on schedule' : ''}. Added ${added} new ${added === 1 ? 'opening' : 'openings'}, ${good} of them a good fit.${left ? ` ${left} more will be read next time.` : ''}${failed ? ` Stopped early: ${failed}` : ''}`);
    job.done();
    if (good) notify('Nova found new matches', `${good} new ${good === 1 ? 'opening' : 'openings'} to review.`, { name: 'matches' });
    if (!background) toast({ kind: good ? 'success' : 'info', title: good ? `${good} new ${good === 1 ? 'match' : 'matches'}` : 'No new matches this time', body: added > good ? `${added - good} more scored below your ${store.data.prefs.minFit}% limit.` : undefined });
  } catch (error) {
    if (job.signal.aborted) return;
    run.status = 'error';
    run.error = errorMessage(error);
    job.fail(error);
    log(`Search stopped: ${errorMessage(error)}`);
    toast({ kind: 'error', title: 'Search stopped', body: errorMessage(error) });
    if (background) notify('Scheduled search stopped', errorMessage(error), { name: 'activity' });
  } finally {
    store.mutate((d) => {
      if (run.status === 'running') run.status = 'stopped';
      run.endedAt = nowIso();
      run.left = d.queue.length;
      for (const r of run.rows) if (r.state === 'searching') r.state = 'waiting';
    });
    if (run.status === 'stopped') log(`You stopped a search. It had read ${run.read} ${run.read === 1 ? 'opening' : 'openings'}, ${run.good} of them a good fit.`);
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
