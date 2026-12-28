import { app, BrowserWindow, dialog } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import mammoth from 'mammoth';
import { extractText, getDocumentProxy } from 'unpdf';
import type { ResumeChange, ResumeDoc } from '@shared/types';
import { ask, providerFor } from '../agent';
import { parseResume, tailorResume, type TailorResult } from '../agent/prompts';
import { toast } from '../events';
import { jobs, type Job } from '../jobs';
import { log, store } from '../store';
import { errorMessage, nowIso, uid } from '../util';
import type { Opening } from '@shared/types';

async function readFile(file: string): Promise<string> {
  const data = fs.readFileSync(file);
  const ext = path.extname(file).toLowerCase();
  if (ext === '.docx') return (await mammoth.extractRawText({ buffer: data })).value;
  if (ext === '.pdf') return (await extractText(await getDocumentProxy(new Uint8Array(data)), { mergePages: true })).text;
  if (ext === '.txt' || ext === '.md') return data.toString('utf8');
  throw new Error('Choose a PDF, Word (.docx) or text file.');
}

export async function importResume(file: string): Promise<void> {
  const job = jobs.start('resume', 'Reading your resume', { model: providerFor('resume') });
  try {
    job.activity('status', 'Opening the file');
    const text = (await readFile(file)).trim();
    if (text.length < 100) throw new Error('No text was found in that file. If it is a scan, export a text PDF or Word file instead.');
    job.activity('thinking', 'Finding your skills and experience');
    const doc = await ask<ResumeDoc>('resume', job, parseResume(text));
    if (!doc.name && !doc.experience.length) throw new Error('That file does not look like a resume.');
    store.mutate((d) => {
      d.resume = { fileName: path.basename(file), importedAt: nowIso(), doc, mutedSkills: [] };
      if (!d.prefs.titles.length && doc.headline) d.prefs.titles = [doc.headline];
      if (!d.prefs.locations.length && doc.city) d.prefs.locations = [doc.city];
      if (!d.answers.length) {
        d.answers = ['Work authorization', 'Willing to relocate', 'Notice period', 'Expected salary'].map((question) => ({ id: uid('ans_'), question, answer: '' }));
      }
    });
    log(`Read your resume, ${path.basename(file)}.`);
    job.done();
  } catch (error) {
    job.fail(error);
    if (!job.signal.aborted) toast({ kind: 'error', title: "Couldn't read that resume", body: errorMessage(error) });
  }
}

export async function chooseResume(win: BrowserWindow | null): Promise<boolean> {
  const opts = { title: 'Choose your resume', properties: ['openFile' as const], filters: [{ name: 'Resume', extensions: ['pdf', 'docx', 'txt', 'md'] }] };
  const res = win ? await dialog.showOpenDialog(win, opts) : await dialog.showOpenDialog(opts);
  if (res.canceled || !res.filePaths[0]) return false;
  providerFor('resume');
  void importResume(res.filePaths[0]);
  return true;
}

export function resumeDoc(): ResumeDoc {
  const r = store.data.resume;
  if (!r) throw new Error('Add your resume first.');
  return { ...r.doc, skills: r.doc.skills.filter((s) => !r.mutedSkills.includes(s)) };
}

const numbers = (s: string): string[] => s.match(/\d+(?:[.,]\d+)*/g) ?? [];

/** Turns the model's suggestions into edits, dropping any that add a skill or change a number. */
export function toChanges(doc: ResumeDoc, r: TailorResult): ResumeChange[] {
  const out: ResumeChange[] = [];
  const known = new Set(numbers(JSON.stringify(doc)));
  const add = (c: Omit<ResumeChange, 'id' | 'reverted'>): void => {
    if (c.text.trim() && c.text.trim() !== c.original.trim()) out.push({ ...c, id: uid('chg_'), reverted: false });
  };
  if (numbers(r.summary).every((n) => known.has(n))) add({ kind: 'summary', title: 'Summary', note: r.summaryNote, original: doc.summary, text: r.summary });
  const wanted = r.skillsOrder.map((s) => doc.skills.find((k) => k.toLowerCase() === s.trim().toLowerCase())).filter((s): s is string => !!s);
  const ordered = [...new Set([...wanted, ...doc.skills])];
  add({ kind: 'skills', title: 'Skills order', note: 'Skills this job asks for come first. None were added.', original: doc.skills.join(' | '), text: ordered.join(' | ') });
  for (const b of r.bullets.slice(0, 4)) {
    const role = doc.experience[b.role];
    const original = role?.bullets[b.bullet];
    if (original === undefined || out.some((c) => c.roleIndex === b.role && c.bulletIndex === b.bullet)) continue;
    const before = numbers(original).sort().join();
    if (numbers(b.text).sort().join() !== before) continue;
    add({ kind: 'bullet', title: `${role.company || role.title}, bullet ${b.bullet + 1}`, note: b.note, original, text: b.text, roleIndex: b.role, bulletIndex: b.bullet });
  }
  return out;
}

export async function tailor(o: Opening, job: Job): Promise<ResumeChange[]> {
  const doc = resumeDoc();
  return toChanges(doc, await ask<TailorResult>('resume', job, tailorResume(o, doc)));
}

// ---- PDF ---------------------------------------------------------------------

const esc = (s: string): string => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c] as string);
const page = (body: string): string => `<!doctype html><html lang="en"><meta charset="utf-8"><style>
body{font:10.5pt/1.45 Calibri,'Segoe UI',Arial,sans-serif;color:#1a1a1a;margin:0}h1{font-size:21pt;margin:0;line-height:1.15}
h2{font-size:11.5pt;color:#3a2ba8;border-bottom:1px solid #cfcfe0;margin:14pt 0 5pt;padding-bottom:2pt;break-after:avoid}
p{margin:0 0 6pt}ul{margin:2pt 0 8pt;padding-left:15pt}li{margin:0 0 2pt}.r{display:flex;justify-content:space-between;gap:12pt;font-weight:700;break-after:avoid}.m{color:#555;font-weight:400}
.l p{font-size:11.5pt;line-height:1.6;margin:0 0 11pt;white-space:pre-line}</style><body>${body}</body></html>`;

export function resumeHtml(d: ResumeDoc): string {
  const section = (title: string, body: string): string => (body ? `<h2>${esc(title)}</h2>${body}` : '');
  const ul = (items: string[]): string => (items.length ? `<ul>${items.map((b) => `<li>${esc(b)}</li>`).join('')}</ul>` : '');
  const row = (a: string, b: string): string => `<div class="r"><span>${esc(a)}</span><span class="m">${esc(b)}</span></div>`;
  return page(
    `<h1>${esc(d.name)}</h1><p class="m">${esc([d.headline, d.city, d.phone, d.email, ...d.links].filter(Boolean).join('  |  '))}</p>` +
      section('Summary', d.summary ? `<p>${esc(d.summary)}</p>` : '') +
      section('Skills', d.skills.length ? `<p>${esc(d.skills.join(', '))}</p>` : '') +
      section('Experience', d.experience.map((x) => row([x.title, x.company].filter(Boolean).join(', '), [x.period, x.location].filter(Boolean).join(', ')) + ul(x.bullets)).join('')) +
      section('Education', d.education.map((x) => row([x.degree, x.school].filter(Boolean).join(', '), x.period)).join('')) +
      d.extras.map((x) => section(x.title, ul(x.items))).join(''),
  );
}

export const letterHtml = (text: string): string => page(`<div class="l">${text.split(/\n{2,}/).map((p) => `<p>${esc(p.trim())}</p>`).join('')}</div>`);

export function documentsDir(): string {
  const dir = path.join(app.getPath('userData'), 'data', 'documents');
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

export async function writePdf(html: string, fileName: string): Promise<string> {
  const win = new BrowserWindow({ show: false, webPreferences: { javascript: false, sandbox: true } });
  try {
    await win.loadURL(`data:text/html;charset=utf-8;base64,${Buffer.from(html).toString('base64')}`);
    const pdf = await win.webContents.printToPDF({ pageSize: 'A4', margins: { top: 0.6, bottom: 0.6, left: 0.7, right: 0.7 }, printBackground: true });
    const file = path.join(documentsDir(), fileName);
    fs.writeFileSync(file, pdf);
    return file;
  } finally {
    win.destroy();
  }
}
