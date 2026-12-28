import { applyChanges, letterOf } from './constants';
import type { Application, ResumeDoc } from './types';

/**
 * Fingerprint of everything the user is looking at when they approve: the current page's answers,
 * the button Nova will press, the resume and the letter. The main process refuses a stale one.
 */
export function approvalToken(a: Application, doc: ResumeDoc | undefined): string {
  const page = a.pages.at(-1);
  const text = JSON.stringify([a.pages.length, page?.url, page?.fields.map((f) => [f.id, f.label, f.value]), page?.action, letterOf(a), doc && applyChanges(doc, a.changes)]);
  let h1 = 0x811c9dc5;
  let h2 = 5381;
  for (let i = 0; i < text.length; i++) {
    h1 = Math.imul(h1 ^ text.charCodeAt(i), 0x01000193);
    h2 = (Math.imul(h2, 33) + text.charCodeAt(i)) | 0;
  }
  return `${text.length}-${(h1 >>> 0).toString(36)}-${(h2 >>> 0).toString(36)}`;
}
