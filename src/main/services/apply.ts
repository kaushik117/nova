// The apply flow. Nova fills and presses buttons on a job site only inside approvePage(),
// which needs a token for exactly what the user has on screen. Everything else only reads, with one
// exception: passSignIn() signs in to a site with a login the user saved for exactly that site.
import { app, clipboard, shell, type BrowserWindow } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import { applyChanges, letterOf, missingFields, PASSWORD_MASK } from '@shared/constants';
import { approvalToken } from '@shared/token';
import type { Application, FormField, FormPage, Opening } from '@shared/types';
import { ask, providerFor } from '../agent';
import { answerForm, followUp, writeLetter, type AnswerResult } from '../agent/prompts';
import { closeWindow, fill, getWindow, inFrame, load, openWindow, pause, press, readOptions, scan, settle, signature, type Scan } from '../browser/browser';
import { pressApply, pressSwitch, readPosting } from '../browser/page';
import { notify, toast } from '../events';
import { jobs, type Job } from '../jobs';
import * as logins from '../logins';
import { log, opening, patchOpening, store } from '../store';
import { errorMessage, nowIso } from '../util';
import { letterHtml, resumeDoc, resumeHtml, tailor, writePdf } from './resume';

const CONFIRMED = /application (was |has been |is )?(successfully )?(sent|submitted|received|complete)|thank(s| you) for (applying|your (application|interest|submission))|we('ve| have) received your application|successfully applied/i;
/** Stricter: job adverts also say “thank you for your interest”. */
const SENT_BY_USER = /application (was|has been|is) (successfully )?(sent|submitted|received)|thank(s| you) for (applying|your application|submitting your application)|we('ve| have) received your application|successfully applied/i;
/** Only the user, or an answer they saved, may settle these. */
const PERSONAL = /salary|compensation|\bctc\b|\bpay\b|notice period|start date|available to start|visa|sponsor|authori[sz]ed|authori[sz]ation|right to work|work permit|relocat|gender|\bsex\b|pronoun|ethnic|\brace\b|hispanic|latin|disab|veteran|criminal|convict|date of birth|\bage\b|religio|orientation|marital|passport|aadhaar|\bpan\b|social security|\botp\b|one-time|passcode|verification code|agree|consent|terms|privacy|certif(y|ication that)|acknowledge/i;

const VERIFY = /verify your|verification (link|code|e-?mail|message)|confirm your (e-?mail|account)|activate your|activation (link|code|e-?mail)|one-time (code|password)|check your (e-?mail|inbox)/i;

const isLetter = (f: Pick<FormField, 'label'>): boolean => /cover letter|covering letter|motivation letter/i.test(f.label);
const isResume = (f: Pick<FormField, 'label' | 'kind'>): boolean => f.kind === 'file' && /resume|résumé|\bcv\b/i.test(f.label);
const slug = (s: string): string => s.normalize('NFKD').replace(/[^\w]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 40);
const fileName = (o: Opening, what: string): string => `${slug(store.data.resume?.doc.name ?? 'Applicant')}_${slug(o.company) || 'Company'}_${what}.pdf`;
const windowKey = (id: string): string => `apply:${id}`;

function current(id: string): { o: Opening; a: Application } {
  const o = opening(id);
  if (!o.application) throw new Error('This application has not been prepared yet.');
  return { o, a: o.application };
}

// ---------------------------------------------------------------------------
// Reading a form page and drafting its answers
// ---------------------------------------------------------------------------

function matchOption(f: FormField, value: string): string {
  const norm = (s: string): string => s.replace(/\s+/g, ' ').trim().toLowerCase();
  const pick = (v: string): string | undefined => f.options.find((x) => norm(x) === norm(v));
  if (f.kind === 'multi') return value.split(' | ').map(pick).filter(Boolean).join(' | ');
  return pick(value) ?? '';
}

const isUsername = (f: Pick<FormField, 'label' | 'inputType' | 'kind'>): boolean => f.kind === 'text' && f.inputType !== 'password' && (f.inputType === 'email' || /e-?mail|user ?(name|id)|login/i.test(f.label));
/** A page worth showing as a form, rather than a dashboard with a stray box on it. */
const substantial = (s: Scan): boolean => !!s.action && (s.entry || s.inDialog || s.fields.some((f) => f.kind === 'file' || f.required) || s.fields.length >= 3);

async function letterFor(id: string, job: Job): Promise<void> {
  if (current(id).a.letter) return;
  job.activity('writing', 'Writing the cover letter');
  const r = await ask<{ letter: string; shortLetter: string }>('letter', job, writeLetter(opening(id), resumeDoc()));
  patchOpening(id, (o) => void (o.application && Object.assign(o.application, r)));
}

async function draftPage(id: string, s: Scan, job: Job, carry: FormField[] = [], keepSite = false): Promise<FormPage> {
  const o = opening(id);
  const fields: FormField[] = s.fields.map((f) => ({ ...f, source: f.value ? 'site' : 'needed' }));
  const win = getWindow(windowKey(id));
  if (win) await readOptions(win, fields);
  const wantsLetter = (f: FormField): boolean => isLetter(f) && (f.required || store.data.prefs.letterWhen === 'possible');
  if (fields.some(wantsLetter)) await letterFor(id, job);
  let auth: FormPage['auth'];
  if (s.auth) {
    const email = [...carry, ...current(id).a.pages.flatMap((p) => p.fields)].filter((f) => isUsername(f) && f.value).at(-1)?.value;
    const login = logins.draft(s.auth.origin, o.company, email ?? resumeDoc().email, s.auth.maxLength);
    auth = { mode: s.auth.mode, origin: s.auth.origin, loginId: login.id };
  }
  const byId = new Map<string, AnswerResult['answers'][number]>();
  const open = fields.filter((f) => f.kind !== 'file' && f.inputType !== 'password' && !isLetter(f));
  if (open.some((f) => !f.value)) {
    job.activity('thinking', `Drafting answers for “${s.title}”`);
    const r = await ask<AnswerResult>('form', job, answerForm(o, open, resumeDoc(), store.data.answers));
    for (const a of r.answers) byId.set(a.id, a);
  }
  for (const f of fields) {
    if (f.inputType === 'password') {
      if (auth) Object.assign(f, { value: PASSWORD_MASK, source: 'vault' });
      continue;
    }
    const mine = carry.find((c) => c.value && c.label === f.label && (c.kind === f.kind || f.inputType === 'combobox' || f.inputType === 'listbox'));
    if (f.kind === 'file') {
      if (isResume(f)) Object.assign(f, { value: fileName(o, 'Resume'), source: 'resume' });
      else if (wantsLetter(f)) Object.assign(f, { value: fileName(o, 'Cover_Letter'), source: 'nova' });
      continue;
    }
    // What the user just chose in the browser beats what was approved here earlier.
    if (mine && !(keepSite && f.source === 'site')) {
      Object.assign(f, { value: f.options.length ? matchOption(f, mine.value) : mine.value, source: mine.source });
      continue;
    }
    if (isLetter(f)) {
      if (wantsLetter(f)) Object.assign(f, { value: letterOf(current(id).a), source: 'nova' });
      continue;
    }
    if (f.source === 'site') continue;
    const a = byId.get(f.id);
    if (!a || a.source === 'unknown' || !a.value.trim()) continue;
    if (PERSONAL.test(f.label) && a.source !== 'saved') continue;
    const value = f.options.length ? matchOption(f, a.value) : a.value.trim();
    if (value) Object.assign(f, { value, source: a.source });
  }
  return { title: s.title, url: s.url, fields, action: s.action, auth, step: s.step, entry: s.entry || undefined, text: fields.length && !s.entry ? undefined : s.text.slice(0, 2500) };
}

function block(id: string, reason: string, loginSite?: string): void {
  patchOpening(id, (o) => {
    o.status = 'needs_you';
    if (o.application) Object.assign(o.application, { blocker: reason, loginSite });
  });
  const { company } = opening(id);
  log(`${company}: ${reason}`);
  notify('Nova needs you', `${company}: ${reason}`, { name: 'review', params: { id } });
}

function finish(id: string): void {
  patchOpening(id, (o) => {
    if (!o.application) return;
    o.status = 'submitted';
    o.application.submittedAt = nowIso();
    o.application.blocker = undefined;
    for (const p of o.application.pages) p.doneAt ??= nowIso();
  });
  const o = opening(id);
  log(`Sent your approved application to ${o.company} (${o.role}).`);
  toast({ kind: 'success', title: `Application sent to ${o.company}` });
  setTimeout(() => closeWindow(windowKey(id)), 4000);
}

/** Decides what the page in front of Nova means, and either drafts it for review or asks for help. */
async function present(id: string, s: Scan, job: Job, keepSite = false): Promise<void> {
  // Nova typed a new account's password earlier. Having left the sign-up page means the site took it.
  const before = current(id).a.pages.at(-1);
  // Signing in with a code usually ends back on the job page, not on the form.
  let arrived = !!before?.entry && !s.entry && !s.login;
  if (before?.auth && !s.login) {
    const login = logins.forOrigin(before.auth.origin);
    if (login?.state === 'unsure') {
      logins.patch(login.id, { state: 'saved', usedAt: nowIso() });
      log(`Created an account at ${new URL(login.origin).hostname}. The login is in Settings.`);
      arrived = true;
    }
  }
  for (let round = 0; round < 3; round++) {
    if (s.auth && store.data.settings.companyAccounts) {
      const r = await passSignIn(id, s, job);
      if (r.stuck) return block(id, r.stuck, s.auth.origin);
      s = r.s;
      arrived ||= r.signedIn;
    }
    // Sites often land on a dashboard after signing in, so go back to the job.
    if (s.login || !arrived || substantial(s) || VERIFY.test(s.text)) break;
    arrived = false;
    s = (await openForm(opening(id), job)).s;
  }
  if (s.login && !(s.auth?.mode === 'signup' && store.data.settings.companyAccounts && logins.usableOrigin(s.auth.origin))) {
    return block(id, 'The site wants you to sign in or create an account. Do that in Nova’s browser, then choose Continue.', s.auth?.origin);
  }
  if (!s.fields.length && VERIFY.test(s.text)) {
    return block(id, 'The site wants you to confirm your email address. Open the message it sent you and follow the link, then choose Continue.');
  }
  if (!s.action || (!s.fields.length && !s.inDialog)) {
    return block(id, 'Nova could not find an application form here. Open Nova’s browser, go to the form, then choose Continue.');
  }
  const { a } = current(id);
  const last = a.pages.at(-1);
  const replacing = last && !last.doneAt && signature(last) === signature(s);
  const page = await draftPage(id, s, job, a.pages.flatMap((p) => p.fields).filter((f) => f.source === 'you'), keepSite);
  patchOpening(id, (o) => {
    if (!o.application) return;
    const pages = o.application.pages;
    if (replacing) pages[pages.length - 1] = page;
    else {
      const prev = pages.at(-1);
      if (prev) prev.doneAt ??= nowIso();
      pages.push(page);
    }
    o.application.blocker = undefined;
    o.application.loginSite = undefined;
    o.status = 'ready';
  });
}

// ---------------------------------------------------------------------------
// Company-site accounts
// ---------------------------------------------------------------------------

/** One automatic attempt per site and application, so a wrong password can't lock the account. */
const tried = new Set<string>();

/**
 * Signs in with the login saved for exactly this site, or moves to the sign-up page when there is none.
 * Sign-up pages are only returned, so the user can approve them like any other page.
 */
async function passSignIn(id: string, start: Scan, job: Job): Promise<{ s: Scan; signedIn: boolean; stuck?: string }> {
  let s = start;
  const win = getWindow(windowKey(id));
  for (let turn = 0; win && turn < 3 && s.auth; turn++) {
    const { origin, mode } = s.auth;
    if (!logins.usableOrigin(origin)) break;
    const host = new URL(origin).hostname;
    const login = logins.forOrigin(origin);
    const want = login?.state === 'saved' ? 'signin' : login?.state === 'unsure' ? mode : 'signup';
    if (mode !== want) {
      let next = await scan(win, want);
      if (next.auth?.mode !== want) {
        if (!(await inFrame(win.webContents.mainFrame.framesInSubtree[s.auth.frame], pressSwitch, want))) {
          return { s, signedIn: false, stuck: want === 'signup' ? `${host} wants you to sign in, and Nova found no way to create an account there. Enter a login you already have, or sign in yourself in Nova’s browser, then choose Continue.` : `Nova has a login for ${host} but could not find its sign-in form. Sign in yourself in Nova’s browser, then choose Continue.` };
        }
        await settle(win, 1200);
        next = await scan(win, want);
      }
      s = next;
      continue;
    }
    if (mode === 'signup' || !login) break;
    const failed = (why: string): { s: Scan; signedIn: boolean; stuck: string } => ({ s, signedIn: false, stuck: `Nova could not sign in to ${host}: ${why} Update the login, or sign in yourself in Nova’s browser, then choose Continue.` });
    if (tried.has(`${id}|${origin}`)) return failed('the site did not accept the saved login.');
    const names = s.fields.filter((f) => f.kind === 'text' && f.inputType !== 'password');
    if (s.captcha) return failed('it wants to check you are human.');
    if (names.length > 1 || !s.action) return failed('its sign-in form asks for more than a username and password.');
    if (job.signal.aborted) throw new Error('Cancelled');
    job.activity('status', `Signing in to ${host}`);
    tried.add(`${id}|${origin}`);
    const items = s.fields.filter((f) => f.kind === 'text').map((f) => ({ ...f, value: f.inputType === 'password' ? logins.secretFor(login.id, origin) : login.username }));
    if ((await fill(win, items, origin)).length) return failed('the form refused the saved login.');
    await pause(300);
    const pressed = await press(win, s.action);
    if (!pressed) return failed('its button changed.');
    let now = s;
    for (let i = 0; i < 12; i++) {
      await settle(win, 600, 15_000);
      now = await scan(win, 'signin').catch(() => now);
      if (now.auth?.mode !== 'signin' || now.auth.origin !== origin || now.errors.length > s.errors.length) break;
    }
    if (now.auth?.mode === 'signin' && now.auth.origin === origin) return failed(now.errors[0] ? `it said “${now.errors[0]}”.` : 'the site did not accept the saved login.');
    logins.patch(login.id, { state: 'saved', usedAt: nowIso() });
    log(`Signed in to ${host} with your saved login.`);
    return { s: now, signedIn: true };
  }
  return { s, signedIn: false };
}

/** The user already has an account here: keep the login and carry on with it. */
export async function signIn(id: string, username: string, password: string): Promise<void> {
  const { o, a } = current(id);
  if (o.status !== 'ready' && o.status !== 'needs_you') throw new Error('This application is not waiting for a login.');
  const page = a.pages.at(-1);
  const site = a.loginSite ?? (page?.doneAt ? undefined : page?.auth?.origin);
  if (!site) throw new Error('The site is not asking for a login.');
  logins.save({ site, username, password, company: o.company });
  patchOpening(id, (x) => {
    if (x.application?.pages.at(-1)?.auth) x.application.pages.pop();
    x.status = 'needs_you';
  });
  await resume(id);
}

// ---------------------------------------------------------------------------
// Getting to the form
// ---------------------------------------------------------------------------

async function openForm(o: Opening, job: Job): Promise<{ win: BrowserWindow; s: Scan }> {
  const win = openWindow(windowKey(o.id), 'Nova browser');
  job.activity('fetch', 'Opening the application form');
  await load(win, o.url);
  // Openings found through Apify don't say whether this person applied before.
  if (o.source === 'linkedin') {
    if (/\/(authwall|login|uas|checkpoint)\b/.test(new URL(win.webContents.getURL()).pathname)) throw new Error('Sign in to LinkedIn in Settings first. Nova needs it to open the application.');
    const p = await inFrame(win.webContents.mainFrame, readPosting);
    if (p.applied) throw new Error('LinkedIn shows that you already applied to this job.');
    if (/no longer accepting applications/i.test(p.text)) throw new Error('This job no longer accepts applications.');
  }
  let s = await scan(win);
  for (let hop = 0; hop < 3 && !s.login; hop++) {
    const real = s.fields.filter((f) => f.kind === 'file' || f.required).length > 0 || s.fields.length >= 3;
    if (s.action && (s.inDialog || (real && o.source === 'link') || (real && hop > 0) || (s.entry && hop > 0))) break;
    const before = win.webContents.getURL();
    const hit = await inFrame(win.webContents.mainFrame, pressApply);
    if (!hit) break;
    await settle(win, 1500);
    // A new tab opens slightly after the click, and is loaded into this window.
    for (let i = 0; i < 12 && !o.easyApply && win.webContents.getURL() === before && !(await scan(win)).inDialog; i++) await pause(400);
    await settle(win, 900);
    s = await scan(win);
  }
  return { win, s };
}

async function guarded(id: string, label: string, kind: 'prepare' | 'apply', work: (job: Job) => Promise<void>, onError: (message: string) => void): Promise<void> {
  const job = jobs.start(kind, label, { refId: id, model: providerFor('form') });
  try {
    await work(job);
    job.done();
  } catch (error) {
    const message = job.signal.aborted ? 'Stopped at your request.' : errorMessage(error);
    job.fail(error);
    if (store.data.openings.some((o) => o.id === id)) onError(message);
  }
}

// ---------------------------------------------------------------------------
// First approval: prepare
// ---------------------------------------------------------------------------

export async function approve(id: string): Promise<void> {
  const o = opening(id);
  if (o.status !== 'new' && o.status !== 'error') throw new Error('This opening is already being handled.');
  resumeDoc();
  providerFor('form');
  patchOpening(id, { status: 'preparing', error: undefined, application: { changes: [], letter: '', shortLetter: '', letterEdited: null, letterKind: 'standard', pages: [], resumeFile: fileName(o, 'Resume'), stage: 'Applied' } });
  log(`You approved ${o.company} (${o.role}). Started preparing the application.`);
  void guarded(
    id,
    o.company,
    'prepare',
    async (job) => {
      job.activity('writing', 'Tailoring your resume');
      const changes = await tailor(o, job);
      patchOpening(id, (x) => void (x.application && (x.application.changes = changes)));
      const { s } = await openForm(opening(id), job);
      if (job.signal.aborted) throw new Error('Cancelled');
      await present(id, s, job);
      if (opening(id).status !== 'ready') return;
      log(`Prepared an application for ${o.company}. Waiting for your approval.`);
      toast({ kind: 'success', title: `${o.company} is ready for you to check`, action: { label: 'Review', route: 'review', params: { id } } });
      notify('Ready for your approval', `${o.role} at ${o.company}`, { name: 'review', params: { id } });
    },
    (message) => {
      closeWindow(windowKey(id));
      patchOpening(id, { status: 'error', error: message, application: undefined });
      toast({ kind: 'error', title: `Couldn't prepare ${o.company}`, body: message });
    },
  );
}

// ---------------------------------------------------------------------------
// Second approval: fill this page and press its button
// ---------------------------------------------------------------------------

function sentToday(): number {
  const day = new Date().toDateString();
  return store.data.openings.filter((o) => o.application?.submittedAt && new Date(o.application.submittedAt).toDateString() === day).length;
}

async function documents(id: string, page: FormPage): Promise<Map<string, { name: string; mime: string; base64: string }>> {
  const { o, a } = current(id);
  const out = new Map<string, { name: string; mime: string; base64: string }>();
  for (const f of page.fields) {
    if (f.kind !== 'file' || !f.value) continue;
    const html = isLetter(f) ? letterHtml(letterOf(a)) : resumeHtml(applyChanges(resumeDoc(), a.changes));
    const file = await writePdf(html, fileName(o, isLetter(f) ? 'Cover_Letter' : 'Resume'));
    out.set(f.id, { name: path.basename(file), mime: 'application/pdf', base64: fs.readFileSync(file).toString('base64') });
  }
  return out;
}

export async function approvePage(id: string, token: string): Promise<void> {
  const { o, a } = current(id);
  if (o.status !== 'ready') throw new Error('This application is not ready to approve.');
  if (token !== approvalToken(a, store.data.resume?.doc)) throw new Error('Something changed since you last looked. Check it once more, then approve.');
  const page = a.pages.at(-1);
  if (!page?.action) throw new Error('There is nothing to approve yet.');
  const missing = missingFields(page.fields);
  if (missing.length) throw new Error(`Still needed: ${missing.map((f) => f.label).join(', ')}.`);
  if (page.auth && !logins.usableOrigin(page.auth.origin)) throw new Error('Nova does not type passwords on this site.');
  if (page.action.kind === 'submit' && sentToday() >= store.data.prefs.dailyLimit) {
    throw new Error(`You have reached your limit of ${store.data.prefs.dailyLimit} applications today. Change it in Preferences, or send this tomorrow.`);
  }
  const action = page.action;
  patchOpening(id, { status: 'working' });
  let pressed = false;
  void guarded(
    id,
    o.company,
    'apply',
    async (job) => {
      const live = getWindow(windowKey(id));
      const win = live ?? (await openForm(o, job)).win;
      const mode = page.auth?.mode ?? null;
      const now = await scan(win, mode);
      if (signature(now) !== signature(page)) {
        // Never type approved answers into a form the user hasn't seen.
        if (!live) patchOpening(id, (x) => void (x.application && (x.application.pages = x.application.pages.map((p) => ({ ...p, doneAt: undefined })).slice(0, 1))));
        await present(id, now, job);
        toast({ kind: 'info', title: 'The form changed', body: 'Nothing was sent. Check the new version and approve it again.' });
        return;
      }
      job.activity('writing', 'Filling in the form');
      const docs = await documents(id, page);
      // Fresh ids come from the scan above; both lists have the same order because the signatures match.
      const items = now.fields
        .map((f, i) => ({ ...f, kind: page.fields[i].kind, value: page.fields[i].value, file: docs.get(page.fields[i].id) }))
        .filter((f, i) => (f.kind === 'file' ? !!f.file : f.value !== now.fields[i].value));
      if (page.auth) {
        const { loginId, origin } = page.auth;
        const username = page.fields.find((f) => isUsername(f) && f.value)?.value;
        // Saved before anything is typed: if Nova closes now, the new account's password is not lost.
        logins.patch(loginId, { ...(username ? { username } : {}), ...(logins.forOrigin(origin)?.state === 'draft' ? { state: 'unsure' as const } : {}) });
        for (const f of items) if (f.inputType === 'password') f.value = logins.secretFor(loginId, origin);
      }
      const failed = await fill(win, items, page.auth?.origin);
      if (failed.length) {
        win.show();
        return block(id, `Nova could not fill in ${failed.map((f) => `“${f.label}” (${f.reason})`).join(', ')}. Fix it in Nova’s browser, then choose Continue. Nothing was sent.`);
      }
      if (now.captcha) {
        win.show();
        return block(id, `Everything is filled in, but the site wants to check you are human. Solve that in Nova’s browser, press “${action.label}” there, then choose Continue.`);
      }
      if (job.signal.aborted) throw new Error('Cancelled');
      await pause(400);
      // Filling can reveal more questions. Stop and show them instead of pressing on.
      const after = await scan(win, mode);
      if (signature(after) !== signature(now)) {
        const known = new Set(page.fields.map((f) => f.label));
        const fresh = after.fields.filter((f) => !known.has(f.label));
        if (fresh.length || after.action?.label !== action.label) {
          patchOpening(id, (x) => void x.application?.pages.pop());
          const next = await draftPage(id, after, job, page.fields);
          patchOpening(id, (x) => {
            x.application?.pages.push(next);
            x.status = 'ready';
          });
          toast({ kind: 'info', title: 'The form asked for more', body: 'Nothing was sent. Check the new questions and approve again.' });
          return;
        }
      }
      // Some sites check a code as soon as its last character is typed.
      if (page.entry && !after.entry) return present(id, after, job);
      if (!after.action) throw new Error('The button to continue disappeared.');
      job.activity('status', `Pressing “${action.label}”`);
      const said = CONFIRMED.test(after.text);
      pressed = await press(win, { ...after.action, label: action.label });
      if (!pressed && page.entry) {
        await settle(win, 1500);
        const moved = await scan(win);
        if (signature(moved) !== signature(after)) return present(id, moved, job);
      }
      if (!pressed) throw new Error(`The “${action.label}” button changed, so Nova did not press it.`);
      log(`${o.company}: filled in “${page.title}” and pressed “${action.label}”, as you approved.`);
      let result = after;
      // “Thank you for your interest” after creating an account is not a sent application.
      const confirmed = (x: Scan): boolean => action.kind === 'submit' || !page.auth ? CONFIRMED.test(x.text) : false;
      for (let i = 0; i < 20; i++) {
        await settle(win, 600, 15_000);
        result = await scan(win, mode).catch(() => result);
        if ((confirmed(result) && !said) || signature(result) !== signature(after) || result.errors.length > after.errors.length) break;
      }
      if (confirmed(result) && !said) return finish(id);
      if (signature(result) === signature(after)) {
        if (result.errors.length || action.kind === 'next') {
          win.show();
          return block(id, `The site did not accept the form${result.errors.length ? `: ${result.errors.join(' ')}` : '.'} ${page.auth ? 'If you already have an account there, enter its login. Otherwise fix it' : 'Fix it'} in Nova’s browser, then choose Continue.`, page.auth?.origin);
        }
        return void patchOpening(id, { status: 'unconfirmed' });
      }
      if (action.kind === 'submit' && !(result.action && result.fields.length)) {
        log(`${o.company}: pressed “${action.label}” but saw no confirmation. Asked you to check.`);
        return void patchOpening(id, { status: 'unconfirmed' });
      }
      await present(id, result, job);
    },
    (message) => {
      if (pressed && action.kind === 'submit') patchOpening(id, { status: 'unconfirmed' });
      else block(id, `${message} Nothing more was sent. Choose Continue to try again.`);
    },
  );
}

/** After the user has dealt with something in the browser: read the page again. */
export async function resume(id: string): Promise<void> {
  const { o } = current(id);
  if (o.status !== 'needs_you') throw new Error('There is nothing to continue.');
  for (const key of tried) if (key.startsWith(`${id}|`)) tried.delete(key);
  patchOpening(id, { status: 'working' });
  void guarded(
    id,
    o.company,
    'apply',
    async (job) => {
      const live = getWindow(windowKey(id));
      if (!live) patchOpening(id, (x) => void (x.application && (x.application.pages = x.application.pages.slice(0, 1).map((p) => ({ ...p, doneAt: undefined })))));
      let s = live ? await scan(live) : (await openForm(o, job)).s;
      // The email was confirmed in the user's own browser, so this page never moves on by itself.
      if (live && !s.fields.length && VERIFY.test(s.text)) s = (await openForm(o, job)).s;
      // The form was closed or left. Sites keep a draft, so open the job again.
      else if (live && !s.login && !substantial(s)) s = (await openForm(o, job)).s;
      if (live && CONFIRMED.test(s.text) && !s.fields.length) return finish(id);
      await present(id, s, job, !!live);
    },
    (message) => block(id, message),
  );
}

/** The user may finish the form in Nova's browser. Notice it, so the list doesn't keep asking. */
export function watchBrowser(): void {
  let busy = false;
  setInterval(async () => {
    if (busy) return;
    busy = true;
    try {
      for (const o of store.data.openings.filter((x) => (x.status === 'needs_you' || x.status === 'ready') && x.application?.pages.length)) {
        const win = getWindow(windowKey(o.id));
        if (!win?.isVisible() || win.webContents.isLoadingMainFrame()) continue;
        const s = await scan(win).catch(() => null);
        if (!s || s.login || s.fields.some((f) => f.required || f.kind === 'file') || !SENT_BY_USER.test(s.text)) continue;
        if (opening(o.id).status !== o.status) continue;
        log(`${o.company}: you submitted the form in Nova’s browser.`);
        finish(o.id);
      }
    } finally {
      busy = false;
    }
  }, 2000);
}

// ---------------------------------------------------------------------------
// Edits and follow-through
// ---------------------------------------------------------------------------

const editable = (o: Opening): void => {
  if (o.status !== 'ready' && o.status !== 'needs_you') throw new Error('This application can no longer be edited.');
};

export function setField(id: string, fieldId: string, value: string, remember?: boolean): void {
  const { o, a } = current(id);
  editable(o);
  const field = a.pages.at(-1)?.fields.find((f) => f.id === fieldId);
  if (!field) throw new Error('That field is no longer on the form.');
  if (field.inputType === 'password') throw new Error('Change this password under Show.');
  if (field.kind === 'file') throw new Error('Nova fills file fields with your resume and cover letter.');
  patchOpening(id, () => {
    field.value = value;
    field.source = value.trim() ? 'you' : 'needed';
  });
  if (remember) {
    store.mutate((d) => {
      const saved = d.answers.find((x) => x.question.toLowerCase() === field.label.toLowerCase());
      if (saved) saved.answer = value;
      else d.answers.push({ id: `ans_${d.answers.length}_${field.label.length}`, question: field.label, answer: value });
    });
  }
}

export function toggleChange(id: string, changeId: string): void {
  editable(current(id).o);
  patchOpening(id, (o) => {
    const c = o.application?.changes.find((x) => x.id === changeId);
    if (c) c.reverted = !c.reverted;
  });
}

export function setLetter(id: string, text: string | null, kind?: 'standard' | 'short'): void {
  editable(current(id).o);
  patchOpening(id, (o) => {
    const a = o.application;
    if (!a) return;
    if (kind) a.letterKind = kind;
    a.letterEdited = text;
    // A letter pasted into a text box must stay in step with the letter tab.
    for (const f of a.pages.at(-1)?.fields ?? []) if (isLetter(f) && f.kind !== 'file' && f.source === 'nova') f.value = letterOf(a);
  });
}

export async function previewResume(id: string): Promise<void> {
  const { o, a } = current(id);
  const sent = path.join(app.getPath('userData'), 'data', 'documents', a.resumeFile);
  // Once sent, show the actual file; the master resume may have changed since.
  if (o.status === 'submitted' && fs.existsSync(sent)) return void (await shell.openPath(sent));
  await shell.openPath(await writePdf(resumeHtml(applyChanges(resumeDoc(), a.changes)), a.resumeFile.replace('.pdf', '_preview.pdf')));
}

export async function showBrowser(id: string): Promise<void> {
  const { o } = current(id);
  let win = getWindow(windowKey(id));
  if (!win) {
    win = openWindow(windowKey(id), 'Nova browser');
    void load(win, o.application?.pages.at(-1)?.url ?? o.url).catch(() => undefined);
  }
  win.show();
  win.focus();
}

export function confirmSent(id: string, sent: boolean): void {
  const { status } = current(id).o;
  if (status !== 'unconfirmed' && !(sent && (status === 'needs_you' || status === 'ready'))) throw new Error('This application is not waiting for that.');
  if (sent) finish(id);
  else block(id, 'You said it was not sent. Check the form in Nova’s browser, then choose Continue.');
}

export function reject(id: string): void {
  const o = opening(id);
  if (o.status === 'submitted') throw new Error('This application was already sent.');
  jobs.cancelFor(id);
  closeWindow(windowKey(id));
  patchOpening(id, { status: 'rejected', application: undefined });
  log(`You rejected ${o.company} (${o.role}).`);
}

export function restore(id: string): void {
  if (opening(id).status !== 'rejected') return;
  patchOpening(id, { status: 'new' });
  log(`You moved ${opening(id).company} back to review.`);
}

export async function draftFollowUp(id: string): Promise<string> {
  const { o } = current(id);
  const job = jobs.start('followup', `Follow-up to ${o.company}`, { refId: id, model: providerFor('letter') });
  try {
    const { text } = await ask<{ text: string }>('letter', job, followUp(o, resumeDoc()));
    job.done();
    return text;
  } catch (error) {
    job.fail(error);
    throw error;
  }
}

/** Ascend has no way to receive a job directly, so copy the description and open the app if it's installed. */
export async function practice(id: string): Promise<boolean> {
  const o = opening(id);
  clipboard.writeText(`${o.role} at ${o.company}\n\n${o.description}`);
  const exe = path.join(process.env.LOCALAPPDATA ?? '', 'Programs', 'Ascend', 'Ascend.exe');
  return fs.existsSync(exe) && (await shell.openPath(exe)) === '';
}
