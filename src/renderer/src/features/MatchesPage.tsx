import { Check, ExternalLink, Search } from 'lucide-react';
import { useState } from 'react';
import type { Opening } from '@shared/types';
import { Badge, Button, Card, EmptyState, IconButton, Input, Ring, Segmented } from '../components/ui';
import { PageFrame } from '../components/Shell';
import { Mascot } from '../components/Mascot';
import { api } from '../lib/api';
import { cn, relTime } from '../lib/format';
import { attempt, IN_PROGRESS, isNew, useApp, useSnapshot } from '../lib/store';

type Filter = 'new' | 'progress' | 'rejected';
export const route = (o: Opening): string => (o.easyApply ? 'LinkedIn Easy Apply' : o.source === 'linkedin' ? 'Company portal' : new URL(o.url).hostname.replace(/^www\./, ''));

const STATUS: Partial<Record<Opening['status'], { text: string; tone: 'ok' | 'brand' | 'warn' | 'bad' }>> = {
  preparing: { text: 'Preparing', tone: 'brand' },
  working: { text: 'Filling in', tone: 'brand' },
  ready: { text: 'Ready for you', tone: 'ok' },
  needs_you: { text: 'Needs you', tone: 'warn' },
  unconfirmed: { text: 'Check if sent', tone: 'warn' },
  error: { text: 'Stopped', tone: 'bad' },
};

function JobCard({ o, active, onPick }: { o: Opening; active: boolean; onPick: () => void }) {
  const status = STATUS[o.status];
  return (
    <button onClick={onPick} aria-pressed={active} data-state={active ? 'selected' : undefined} className="tile press flex w-full items-center gap-3.5 p-3.5 text-left">
      <Ring value={o.fit / 100} size={52} color={o.fit >= 85 ? 'var(--ok)' : o.fit >= 70 ? 'var(--brand)' : 'var(--warn)'} track="var(--border)">
        <span className="text-sm font-black text-ink">{o.fit}%</span>
      </Ring>
      <span className="min-w-0 flex-1">
        <span className="block text-[15px] leading-snug font-extrabold text-ink">{o.role}</span>
        <span className="block truncate text-[13px] font-semibold text-muted">{[o.company, o.place].filter(Boolean).join(', ')}</span>
        <span className="mt-1.5 flex flex-wrap gap-1.5">
          <Badge>{route(o)}</Badge>
          {status && <Badge tone={status.tone}>{status.text}</Badge>}
        </span>
      </span>
    </button>
  );
}

function Detail({ o, onHandled }: { o: Opening; onHandled: () => void }) {
  const navigate = useApp((s) => s.navigate);
  const job = useApp((s) => s.jobs).find((j) => j.refId === o.id && j.status === 'running');
  const where = o.easyApply ? 'Through LinkedIn Easy Apply' : o.source === 'linkedin' ? `Through ${o.company}’s own portal, which LinkedIn links to` : `On ${route(o)}`;
  const note: Partial<Record<Opening['status'], string>> = {
    new: 'Approving only prepares the application. You check everything before it is sent.',
    preparing: 'You can keep reviewing other openings meanwhile.',
    working: 'Nova is filling in the page you approved.',
    ready: 'Waiting for your approval.',
    rejected: 'Nova will not apply to this opening.',
  };
  return (
    <section aria-label="Opening details" className="flex min-w-0 flex-1 flex-col pt-6 pr-8 pl-2.5">
      <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto pr-1 pb-5">
        <Card>
          <div className="flex items-start gap-5">
            <div className="min-w-0 flex-1">
              <h2 className="text-[25px] leading-tight font-black tracking-tight">{o.role}</h2>
              <p className="mt-1 font-semibold text-muted">{[o.company, o.place, o.posted].filter(Boolean).join(', ')}</p>
            </div>
            <IconButton label="Open the posting in your browser" onClick={() => void attempt("Couldn't open it", () => api.openings.openPosting(o.id))}>
              <ExternalLink className="size-5" />
            </IconButton>
            <div className="text-right">
              <div className="text-[32px] leading-none font-black">{o.fit}%</div>
              <div className="mt-1 text-[13px] font-semibold text-muted">match</div>
            </div>
          </div>
          <div className="mt-3.5 flex flex-wrap gap-2">
            {o.checks.map((c) => (
              <Badge key={c.text} tone={c.ok ? 'ok' : 'warn'}>
                {c.text}
              </Badge>
            ))}
          </div>
          <p className="selectable mt-4 leading-relaxed font-semibold">{o.why}</p>
        </Card>
        {job && (
          <Card className="border-brand">
            <h3 className="text-[17px] font-black">Working on your application</h3>
            <ul className="mt-3 flex flex-col gap-2 text-sm font-semibold" aria-live="polite">
              {job.activity.map((a, i) => (
                <li key={a.at + a.text} className={cn('flex items-center justify-between gap-3', i < job.activity.length - 1 && 'text-muted')}>
                  {a.text}
                  <Badge tone={i < job.activity.length - 1 ? 'ok' : 'brand'}>{i < job.activity.length - 1 ? 'Done' : 'Working'}</Badge>
                </li>
              ))}
            </ul>
          </Card>
        )}
        {o.status === 'error' && <div className="rounded-3xl bg-bad-soft p-5 font-semibold text-bad-ink">{o.error}</div>}
        <div className="grid grid-cols-2 items-start gap-4">
          <Card>
            <h3 className="text-[17px] font-black">Skills you have</h3>
            <ul className="mt-2">
              {o.matched.map((s) => (
                <li key={s.name} className="flex gap-2 border-b border-line py-2.5 last:border-0">
                  <Check className="mt-0.5 size-[17px] shrink-0 text-ok" strokeWidth={3.5} />
                  <div>
                    <div className="font-extrabold">{s.name}</div>
                    <div className="text-[13px] font-semibold text-muted">{s.proof}</div>
                  </div>
                </li>
              ))}
              {!o.matched.length && <li className="py-2 text-sm font-semibold text-muted">None of its main skills are on your resume.</li>}
            </ul>
          </Card>
          <div className="flex flex-col gap-4">
            {o.gaps.length > 0 && (
              <Card>
                <h3 className="text-[17px] font-black">Not on your resume</h3>
                <div className="mt-3 flex flex-wrap gap-2">
                  {o.gaps.map((g) => (
                    <Badge key={g} tone="warn">
                      {g}
                    </Badge>
                  ))}
                </div>
                <p className="mt-3 text-[13px] font-semibold text-muted">Nova never adds a skill you don’t have.</p>
              </Card>
            )}
            {o.flag && (
              <div className="rounded-3xl bg-warn-soft p-5 text-warn-ink">
                <h3 className="text-[17px] font-black">Check before you approve</h3>
                <p className="mt-1.5 text-sm font-semibold">{o.flag}</p>
              </div>
            )}
            <Card>
              <h3 className="text-[17px] font-black">How Nova will apply</h3>
              <p className="mt-2 text-sm leading-relaxed font-semibold">
                {where}, with a resume tailored to this job. A cover letter is written if the form asks for one.
              </p>
            </Card>
          </div>
        </div>
        <details className="rounded-3xl border-2 border-line bg-elev p-5">
          <summary className="cursor-pointer font-extrabold">Full job description</summary>
          <p className="selectable mt-3 text-sm leading-relaxed font-medium whitespace-pre-line">{o.description}</p>
        </details>
      </div>
      <div className="flex shrink-0 items-center gap-3 border-t-2 border-line pt-3.5 pb-5">
        <p className="flex-1 text-[13px] font-semibold text-muted">{note[o.status]}</p>
        {(o.status === 'new' || o.status === 'error') && (
          <>
            <Button variant="secondary" onClick={() => void attempt("Couldn't reject it", () => api.openings.reject(o.id)).then(onHandled)}>
              Reject
            </Button>
            <Button onClick={() => void attempt("Couldn't start", () => api.openings.approve(o.id)).then(onHandled)}>{o.status === 'error' ? 'Try again' : 'Approve and prepare'}</Button>
          </>
        )}
        {(o.status === 'ready' || o.status === 'needs_you' || o.status === 'unconfirmed') && <Button onClick={() => navigate({ name: 'review', id: o.id })}>Review application</Button>}
        {o.status === 'rejected' && (
          <Button variant="secondary" onClick={() => void attempt("Couldn't move it back", () => api.openings.restore(o.id))}>
            Move back to review
          </Button>
        )}
      </div>
    </section>
  );
}

export function MatchesPage({ id }: { id?: string }) {
  const { openings, prefs, settings, lastSearchAt, waiting, searches } = useSnapshot();
  const jobs = useApp((s) => s.jobs).filter((j) => j.status === 'running');
  const viaApify = settings.searchWith === 'apify';
  const source = useApp((s) => s.connections[viaApify ? 'apify' : 'linkedin'].state);
  const navigate = useApp((s) => s.navigate);
  const groups: Record<Filter, Opening[]> = {
    new: openings.filter((o) => isNew(o, prefs.minFit)),
    progress: openings.filter((o) => IN_PROGRESS.has(o.status)),
    rejected: openings.filter((o) => o.status === 'rejected'),
  };
  const [filter, setFilter] = useState<Filter>(() => (id ? ((Object.keys(groups) as Filter[]).find((g) => groups[g].some((o) => o.id === id)) ?? 'new') : 'new'));
  const [picked, setPicked] = useState(id);
  const [link, setLink] = useState('');
  const list = groups[filter].sort((a, b) => b.fit - a.fit);
  const current = list.find((o) => o.id === picked) ?? list[0];
  const search = jobs.find((j) => j.kind === 'search');
  const searching = !!search;
  const adding = jobs.some((j) => j.kind === 'link');
  const hidden = openings.filter((o) => o.status === 'new').length - groups.new.length;
  const add = (): void =>
    void attempt("Couldn't add that link", async () => {
      await api.openings.addLink(link);
      setLink('');
    });
  return (
    <PageFrame
      title="Matches"
      scroll={false}
      right={
        <div className="no-drag flex items-center gap-3">
          {search ? (
            <>
              <button type="button" className="max-w-md cursor-pointer truncate text-[13px] font-semibold text-muted hover:underline" title="See the search log" onClick={() => navigate({ name: 'activity' })}>
                {search.activity.at(-1)?.text}
              </button>
              <Button size="sm" variant="ghost" onClick={() => void attempt("Couldn't stop", () => api.jobs.cancel(search.id))}>
                Stop
              </Button>
            </>
          ) : (
            lastSearchAt && (
              <button type="button" className="cursor-pointer text-[13px] font-semibold text-muted hover:underline" title="See the search log" onClick={() => navigate({ name: 'activity' })}>
                Searched {relTime(lastSearchAt)}
                {searches[0] && `: ${searches[0].read} read, ${searches[0].good} matched`}
                {waiting > 0 && `, ${waiting} more to read next time`}
              </button>
            )
          )}
          {source === 'connected' ? (
            <Button size="sm" loading={searching} icon={<Search className="size-4" />} onClick={() => void attempt("Couldn't search", () => api.openings.search())}>
              Search LinkedIn
            </Button>
          ) : (
            <Button size="sm" variant="secondary" onClick={() => navigate({ name: 'settings' })}>
              Connect {viaApify ? 'Apify' : 'LinkedIn'}
            </Button>
          )}
        </div>
      }
    >
      <section aria-label="Openings" className="flex w-[412px] shrink-0 flex-col gap-3.5 overflow-y-auto py-6 pr-4 pl-8">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            add();
          }}
        >
          <label htmlFor="link" className="mb-1.5 block text-[13px] font-extrabold">
            Found a job yourself?
          </label>
          <div className="flex gap-2">
            <Input id="link" value={link} onChange={(e) => setLink(e.target.value)} placeholder="Paste the job link" />
            <Button variant="secondary" type="submit" loading={adding} disabled={!link.trim()}>
              Add
            </Button>
          </div>
        </form>
        <Segmented<Filter>
          size="sm"
          className="self-start"
          value={filter}
          onChange={setFilter}
          options={[
            { value: 'new', label: `To review (${groups.new.length})` },
            { value: 'progress', label: `In progress (${groups.progress.length})` },
            { value: 'rejected', label: `Rejected (${groups.rejected.length})` },
          ]}
        />
        {list.map((o) => (
          <JobCard key={o.id} o={o} active={o.id === current?.id} onPick={() => setPicked(o.id)} />
        ))}
        {filter === 'new' && hidden > 0 && (
          <p className="text-[13px] font-semibold text-muted">
            {hidden} more scored below {prefs.minFit}%. Lower the limit in Preferences to see {hidden === 1 ? 'it' : 'them'}.
          </p>
        )}
      </section>
      {current ? (
        <Detail key={current.id} o={current} onHandled={() => setPicked(undefined)} />
      ) : (
        <div className="flex flex-1 items-center justify-center pr-8">
          <EmptyState icon={<Mascot mood={searching ? 'thinking' : 'happy'} />} title={searching ? 'Reading new openings' : { new: 'No openings to review', progress: 'Nothing in progress', rejected: 'Nothing rejected' }[filter]}>
            {filter === 'new' && (searching ? 'Matches appear here as Nova finds them.' : 'Search LinkedIn, or paste a link to a job you found.')}
            {filter === 'progress' && 'Approve a match and Nova will prepare the application.'}
          </EmptyState>
        </div>
      )}
    </PageFrame>
  );
}
