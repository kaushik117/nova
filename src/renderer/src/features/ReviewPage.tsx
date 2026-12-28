import { ArrowLeft, FileText } from 'lucide-react';
import { useEffect, useState } from 'react';
import { applyChanges, letterOf, missingFields } from '@shared/constants';
import { approvalToken } from '@shared/token';
import type { Application, FieldSource, FormField, FormPage, Opening, ResumeDoc } from '@shared/types';
import { Mascot } from '../components/Mascot';
import { PageFrame } from '../components/Shell';
import { Badge, Button, Card, Chip, Input, Segmented, Select, Spinner, Textarea } from '../components/ui';
import { api } from '../lib/api';
import { cn, plural } from '../lib/format';
import { celebrate } from '../lib/confetti';
import { attempt, useApp, useSnapshot } from '../lib/store';
import { LoginModal, Secret } from './Logins';
import { route } from './MatchesPage';

const SOURCE: Record<FieldSource, { text: string; tone: 'neutral' | 'brand' | 'ok' | 'warn' | 'info' }> = {
  profile: { text: 'From your profile', tone: 'neutral' },
  resume: { text: 'From your resume', tone: 'neutral' },
  saved: { text: 'Your saved answer', tone: 'neutral' },
  nova: { text: 'Written by Nova', tone: 'brand' },
  you: { text: 'Your answer', tone: 'ok' },
  site: { text: 'Already on the form', tone: 'info' },
  vault: { text: 'Made by Nova, saved encrypted', tone: 'brand' },
  needed: { text: 'Left blank', tone: 'neutral' },
};

function Field({ id, f, page, locked, auth }: { id: string; page: number; f: FormField; locked: boolean; auth: FormPage['auth'] }) {
  const [changing, setChanging] = useState(false);
  const [value, setValue] = useState(f.value);
  const [saved, setSaved] = useState(false);
  useEffect(() => setValue(f.value), [f.value]);
  const empty = !f.value.trim();
  const need = f.required && empty;
  const badge = need ? { text: 'Needs your answer', tone: 'warn' as const } : SOURCE[empty ? 'needed' : f.source];
  const set = (v: string): void => {
    setValue(v);
    setSaved(false);
    void attempt("Couldn't change that", () => api.application.setField(id, f.id, v));
  };
  const key = `field-${page}-${f.id}`;
  const cls = need ? 'border-warn bg-warn-soft' : undefined;
  const picked = value.split(' | ').filter(Boolean);
  const wide = f.kind === 'long' || f.kind === 'multi' || f.label.length > 60 || (f.kind === 'choice' && f.inputType === 'radio' && f.options.length > 4);
  const chips = f.kind === 'multi' || (f.options.length <= 8 && (f.kind === 'check' || f.inputType === 'radio'));
  return (
    <div className={cn('min-w-0', wide && 'col-span-2')}>
      <div className="mb-1.5 flex flex-wrap items-center justify-between gap-1.5">
        <label htmlFor={key} id={`${key}-label`} className="text-[13.5px] font-extrabold">
          {f.label}
          {!f.required && <span className="font-semibold text-muted"> (optional)</span>}
        </label>
        <Badge tone={badge.tone}>{badge.text}</Badge>
      </div>
      {f.inputType === 'password' && auth ? (
        <div className="flex min-h-11 items-center rounded-2xl border-2 border-line bg-sunken px-4">
          <Secret id={auth.loginId} onEdit={locked ? undefined : () => setChanging(true)} />
          <LoginModal
            open={changing}
            title="Change password"
            note="Nova uses this password for the new account."
            site={auth.origin}
            passwordOnly
            onSave={({ password }) => api.logins.save({ id: auth.loginId, site: auth.origin, username: '', password })}
            onClose={() => setChanging(false)}
          />
        </div>
      ) : f.kind === 'file' ? (
        <div className={cn('flex h-11 items-center gap-2 rounded-2xl border-2 border-line bg-sunken px-4 text-sm font-semibold', cls)}>
          <FileText className="size-4 shrink-0" /> <span className="truncate">{f.value || 'Attach this yourself in Nova’s browser'}</span>
        </div>
      ) : chips ? (
        <div role="group" aria-labelledby={`${key}-label`} className={cn('flex flex-wrap gap-2 rounded-2xl', need && 'bg-warn-soft p-2')}>
          {f.options.map((o) => {
            const on = picked.includes(o);
            return (
              <Chip key={o} active={on} onClick={() => !locked && set(f.kind === 'multi' ? (on ? picked.filter((p) => p !== o) : [...picked, o]).join(' | ') : o)}>
                {o}
              </Chip>
            );
          })}
        </div>
      ) : f.options.length ? (
        <Select id={key} value={value} disabled={locked} className={cls} onChange={(e) => set(e.target.value)}>
          <option value="">Choose</option>
          {f.options.map((o) => (
            <option key={o}>{o}</option>
          ))}
        </Select>
      ) : f.kind === 'long' ? (
        <Textarea id={key} rows={5} value={value} readOnly={locked} className={cls} onChange={(e) => set(e.target.value)} />
      ) : (
        <Input id={key} value={value} readOnly={locked} type={f.inputType === 'date' || f.inputType === 'month' ? f.inputType : 'text'} className={cls} onChange={(e) => set(e.target.value)} />
      )}
      {!locked && f.source === 'you' && !empty && f.kind !== 'long' && (
        <button
          className="mt-1.5 text-[13px] font-bold text-brand-ink hover:underline disabled:no-underline"
          disabled={saved}
          onClick={() => void attempt("Couldn't save it", () => api.application.setField(id, f.id, value, true)).then(() => setSaved(true))}
        >
          {saved ? 'Saved for next time' : 'Use this answer next time'}
        </button>
      )}
    </div>
  );
}

function Answers({ id, pages, locked }: { id: string; pages: FormPage[]; locked: boolean }) {
  const many = pages.length > 1;
  return (
    <>
      {pages.map((p, i) => {
        const past = !!p.doneAt || i < pages.length - 1;
        return (
          <Card key={`${i}-${p.url}`} className="p-6">
            <div className="flex items-center justify-between gap-3">
              <h3 className="text-[17px] font-black">{many ? `Page ${i + 1}: ${p.title}` : p.title}</h3>
              {past && <Badge tone="ok">Approved by you</Badge>}
            </div>
            {p.fields.length ? (
              <div className="mt-4 grid grid-cols-2 gap-x-5 gap-y-5">
                {p.entry && (
                  <p className="col-span-2 text-sm font-semibold text-muted">
                    {p.fields.some((f) => /code|otp|passcode/i.test(f.label)) ? 'The site sent you a code, usually by email. Enter it here soon, because codes expire.' : 'This site signs you in without a password. It will probably send you a code, and Nova will ask you for it next. Signing in may also create your account and accept the site’s terms.'}
                  </p>
                )}
                {p.fields.map((f) => (
                  <Field key={f.id + f.label} id={id} f={f} page={i} auth={p.auth} locked={locked || past} />
                ))}
              </div>
            ) : (
              <>
                <p className="mt-2 text-sm font-semibold text-muted">This page has nothing to fill in.{p.text && ' It says:'}</p>
                {p.text && <p className="selectable mt-3 max-h-80 overflow-y-auto rounded-2xl bg-sunken px-4 py-3 text-[13.5px] font-medium whitespace-pre-line">{p.text}</p>}
              </>
            )}
          </Card>
        );
      })}
    </>
  );
}

function ResumeTab({ id, a, doc, locked }: { id: string; a: Application; doc: ResumeDoc; locked: boolean }) {
  const d = applyChanges(doc, a.changes);
  const lit = (kind: string, r?: number, b?: number): string | undefined =>
    a.changes.some((c) => c.kind === kind && !c.reverted && c.roleIndex === r && c.bulletIndex === b) ? 'rounded bg-[#fff0c2]' : undefined;
  const h = 'mt-5 mb-1 text-sm font-extrabold text-[#3a2ba8]';
  return (
    <div className="flex items-start gap-5">
      <article className="selectable min-w-0 flex-1 rounded-lg border-2 border-line bg-white px-10 py-9 text-[13.5px] leading-relaxed font-medium text-[#1d1e33]">
        <h3 className="text-2xl font-black">{d.name}</h3>
        <p className="text-[#5e6180]">{[d.headline, d.city, d.phone, d.email].filter(Boolean).join(', ')}</p>
        {d.summary && (
          <>
            <h4 className={h}>Summary</h4>
            <p className={lit('summary')}>{d.summary}</p>
          </>
        )}
        <h4 className={h}>Skills</h4>
        <p className={lit('skills')}>{d.skills.join(', ')}</p>
        <h4 className={h}>Experience</h4>
        {d.experience.map((x, r) => (
          <div key={r} className="mb-3">
            <p className="font-extrabold">
              {[x.title, x.company].filter(Boolean).join(', ')} <span className="font-medium text-[#5e6180]">{x.period}</span>
            </p>
            <ul className="list-disc pl-5">
              {x.bullets.map((b, i) => (
                <li key={i} className={lit('bullet', r, i)}>
                  {b}
                </li>
              ))}
            </ul>
          </div>
        ))}
        {d.education.length > 0 && <h4 className={h}>Education</h4>}
        {d.education.map((e, i) => (
          <p key={i}>{[e.degree, e.school, e.period].filter(Boolean).join(', ')}</p>
        ))}
        {d.extras.map((x) => (
          <div key={x.title}>
            <h4 className={h}>{x.title}</h4>
            <ul className="list-disc pl-5">
              {x.items.map((t) => (
                <li key={t}>{t}</li>
              ))}
            </ul>
          </div>
        ))}
      </article>
      <div className="flex w-[250px] shrink-0 flex-col gap-3">
        <div>
          <h3 className="text-[17px] font-black">What Nova changed</h3>
          <p className="mt-1 text-[13px] font-semibold text-muted">{a.changes.length ? 'Highlighted on the page. Everything else is your original resume.' : 'Nothing. This is your original resume.'}</p>
        </div>
        {a.changes.map((c) => (
          <Card key={c.id} className="rounded-2xl p-4">
            <div className="text-sm font-extrabold">{c.title}</div>
            <p className="mt-1 mb-2.5 text-[13px] font-semibold text-muted">{c.note}</p>
            {!locked && (
              <Chip active={!c.reverted} onClick={() => void attempt("Couldn't change it", () => api.application.toggleChange(id, c.id))}>
                {c.reverted ? 'Use Nova’s version' : 'Use my original'}
              </Chip>
            )}
          </Card>
        ))}
        <Button variant="secondary" size="sm" onClick={() => void attempt("Couldn't open the PDF", () => api.application.previewResume(id))}>
          Open as PDF
        </Button>
      </div>
    </div>
  );
}

function LetterTab({ id, a, locked }: { id: string; a: Application; locked: boolean }) {
  const text = letterOf(a);
  const [value, setValue] = useState(text);
  useEffect(() => setValue(text), [text]);
  const use = (kind: 'standard' | 'short') => () => void attempt("Couldn't switch", () => api.application.setLetter(id, null, kind));
  return (
    <Card className="p-6">
      <div className="mb-3.5 flex items-center justify-between gap-3">
        <label htmlFor="letter" className="text-[17px] font-black">
          Cover letter
        </label>
        {!locked && (
          <div className="flex gap-2">
            <Chip active={a.letterEdited === null && a.letterKind === 'standard'} onClick={use('standard')}>
              Standard
            </Chip>
            <Chip active={a.letterEdited === null && a.letterKind === 'short'} onClick={use('short')}>
              Shorter
            </Chip>
          </div>
        )}
      </div>
      <Textarea
        id="letter"
        rows={18}
        value={value}
        readOnly={locked}
        onChange={(e) => {
          setValue(e.target.value);
          void attempt("Couldn't save the letter", () => api.application.setLetter(id, e.target.value));
        }}
      />
    </Card>
  );
}

function Panel({ o, a, doc }: { o: Opening; a: Application; doc?: ResumeDoc }) {
  const navigate = useApp((s) => s.navigate);
  const job = useApp((s) => s.jobs).find((j) => j.refId === o.id && j.status === 'running');
  const page = a.pages.at(-1);
  const missing = missingFields(page?.fields ?? []);
  const [login, setLogin] = useState(false);
  const account = !!page?.auth && !page.doneAt;
  const site = a.loginSite ?? (account ? page?.auth?.origin : undefined);
  const all = a.pages.flatMap((p) => p.fields);
  const final = page?.action?.kind === 'submit';
  const stored = all.find((f) => f.label === 'Resume on file');
  const resumeFact = all.some((f) => f.kind === 'file' && f.value === a.resumeFile) ? a.resumeFile : stored ? `${stored.value || 'None chosen'} (already on the site, not tailored)` : 'Not asked for yet';
  const title = {
    ready: missing.length ? 'Almost ready' : account && !final ? 'Ready to create an account' : page?.entry ? 'Ready to sign in' : final ? 'Ready to send' : 'Ready to continue',
    working: 'Filling in the form',
    needs_you: 'Nova needs your help',
    unconfirmed: 'Was it sent?',
    submitted: 'Application sent',
  }[o.status as string];
  const open = (): void => void attempt("Couldn't open the browser", () => api.application.showBrowser(o.id));
  const fact = (k: string, v: string) => (
    <div>
      <dt className="text-[13px] font-semibold text-muted">{k}</dt>
      <dd className="font-extrabold break-words">{v}</dd>
    </div>
  );
  return (
    <aside aria-label="Approval" className="w-[324px] shrink-0 overflow-y-auto py-6 pr-8 pl-3">
      <Card className="flex flex-col gap-4">
        <div className="flex items-center gap-3">
          <Mascot size={62} bob={false} mood={o.status === 'submitted' ? 'celebrate' : o.status === 'working' ? 'thinking' : 'happy'} />
          <h2 className="text-[17px] leading-tight font-black">{title}</h2>
        </div>
        <dl className="flex flex-col gap-2.5 text-sm">
          {fact('Goes to', o.easyApply ? 'LinkedIn Easy Apply' : page ? new URL(page.url).hostname.replace(/^www\./, '') : route(o))}
          {fact('Resume', resumeFact)}
          {fact('Cover letter', a.letter ? 'Included' : 'Not asked for')}
          {fact('Form answers', `${all.filter((f) => f.value.trim()).length} of ${all.length} filled in`)}
        </dl>
        {o.status === 'working' && (
          <div className="flex items-center gap-2 text-sm font-semibold" aria-live="polite">
            <Spinner /> {job?.activity.at(-1)?.text ?? 'Starting'}
          </div>
        )}
        {o.status === 'needs_you' && (
          <>
            <p className="rounded-2xl bg-warn-soft px-3.5 py-3 text-[13.5px] font-semibold text-warn-ink">{a.blocker}</p>
            {site && <Button onClick={() => setLogin(true)}>Enter my login</Button>}
            <Button variant={site ? 'secondary' : 'primary'} onClick={open}>
              Open Nova’s browser
            </Button>
            <Button variant="secondary" onClick={() => void attempt("Couldn't continue", () => api.application.resume(o.id))}>
              Continue
            </Button>
            {a.pages.length > 0 && (
              <Button variant="ghost" onClick={() => void attempt("Couldn't save that", () => api.application.confirmSent(o.id, true))}>
                I already submitted it
              </Button>
            )}
          </>
        )}
        {o.status === 'unconfirmed' && (
          <>
            <p className="rounded-2xl bg-warn-soft px-3.5 py-3 text-[13.5px] font-semibold text-warn-ink">Nova pressed “{page?.action?.label}” but the site showed no clear confirmation. Check the page, or your email.</p>
            <Button variant="secondary" onClick={open}>
              Open Nova’s browser
            </Button>
            <Button onClick={() => void attempt("Couldn't save that", () => api.application.confirmSent(o.id, true))}>Yes, it was sent</Button>
            <Button variant="secondary" onClick={() => void attempt("Couldn't save that", () => api.application.confirmSent(o.id, false))}>
              No, it wasn’t
            </Button>
          </>
        )}
        {o.status === 'ready' && page?.action && (
          <>
            {missing.length > 0 && (
              <p className="rounded-2xl bg-warn-soft px-3.5 py-3 text-[13.5px] font-semibold text-warn-ink">
                <strong className="font-extrabold">Nova needs your answer:</strong> {missing.map((f) => f.label).join(', ')}
              </p>
            )}
            <Button
              variant={final ? 'success' : 'primary'}
              className="h-auto min-h-11 py-2.5 whitespace-normal"
              // Ascend's green is too light for white text on the most important button in the app.
              style={final && !missing.length ? { background: '#14804a', boxShadow: '0 4px 0 #0d5c34' } : undefined}
              disabled={missing.length > 0}
              onClick={() => void attempt("Couldn't approve", () => api.application.approvePage(o.id, approvalToken(a, doc)))}
            >
              {final ? 'Approve and submit' : account ? 'Approve and create account' : 'Approve this page'}
            </Button>
            <p className="text-[13px] font-semibold text-muted">
              {final
                ? `Nova fills in this page and presses “${page.action.label}”. Until then, this page is not sent.`
                : account
                  ? `Nova fills in this page and presses “${page.action.label}”. The login is kept encrypted in Settings. Your application is not sent yet.`
                  : `Nova fills in this page, presses “${page.action.label}” and shows you the next one. The site may save what you approve as a draft.`}
            </p>
            {account && (
              <Button variant="secondary" onClick={() => setLogin(true)}>
                I already have an account
              </Button>
            )}
            <Button variant="ghost" onClick={open}>
              See the form in Nova’s browser
            </Button>
          </>
        )}
        {(o.status === 'ready' || o.status === 'needs_you') && (
          <Button variant="ghost" onClick={() => void attempt("Couldn't stop", () => api.openings.reject(o.id)).then(() => navigate({ name: 'applications' }))}>
            Don’t apply
          </Button>
        )}
        {site && (
          <LoginModal
            open={login}
            title="Your login"
            note="Nova keeps it encrypted on this PC and signs in with it."
            site={site}
            username={doc?.email}
            saveLabel="Save and sign in"
            onSave={({ username, password }) => api.application.signIn(o.id, username, password)}
            onClose={() => setLogin(false)}
          />
        )}
        {o.status === 'submitted' && (
          <>
            <p className="text-sm font-semibold text-muted">This is what was sent. It can no longer be edited.</p>
            <Button onClick={() => navigate({ name: 'matches' })}>See more matches</Button>
          </>
        )}
      </Card>
    </aside>
  );
}

type Tab = 'form' | 'resume' | 'letter';

export function ReviewPage({ id }: { id: string }) {
  const { openings, resume } = useSnapshot();
  const navigate = useApp((s) => s.navigate);
  const [tab, setTab] = useState<Tab>('form');
  const o = openings.find((x) => x.id === id);
  const a = o?.application;
  const sent = o?.status === 'submitted';
  const [wasOpen] = useState(!sent);
  useEffect(() => {
    if (sent && wasOpen) celebrate();
  }, [sent, wasOpen]);
  useEffect(() => {
    if (!a) navigate({ name: 'applications' });
  }, [a, navigate]);
  if (!o || !a) return null;
  const locked = o.status !== 'ready' && o.status !== 'needs_you';
  const count = a.pages.length;
  return (
    <PageFrame title="Review application" scroll={false}>
      <section className="flex min-w-0 flex-1 flex-col gap-4 overflow-y-auto py-6 pr-3 pl-8">
        <div className="flex items-center gap-3">
          <Button variant="ghost" size="sm" icon={<ArrowLeft className="size-4" />} onClick={() => navigate({ name: 'applications' })}>
            Back
          </Button>
          <div className="min-w-0 flex-1">
            <h2 className="truncate text-xl font-black">{o.role}</h2>
            <p className="text-sm font-semibold text-muted">
              {o.company}
              {count > 1 && `, ${plural(count, 'page')} so far`}
            </p>
          </div>
          <Segmented<Tab>
            value={tab}
            onChange={setTab}
            options={[{ value: 'form' as const, label: 'Form answers' }, { value: 'resume' as const, label: 'Resume' }, ...(a.letter ? [{ value: 'letter' as const, label: 'Cover letter' }] : [])]}
          />
        </div>
        {tab === 'form' && (a.pages.length ? <Answers id={id} pages={a.pages} locked={locked} /> : <Card className="font-semibold text-muted">Nova has not reached the form yet.</Card>)}
        {tab === 'resume' && resume && <ResumeTab id={id} a={a} doc={resume.doc} locked={locked} />}
        {tab === 'letter' && <LetterTab id={id} a={a} locked={locked} />}
      </section>
      <Panel o={o} a={a} doc={resume?.doc} />
    </PageFrame>
  );
}
