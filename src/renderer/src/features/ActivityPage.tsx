import type { SearchItem, SearchRun } from '@shared/types';
import { PageFrame } from '../components/Shell';
import { Badge, Card, EmptyState } from '../components/ui';
import { plural, relTime } from '../lib/format';
import { useApp, useSnapshot } from '../lib/store';

const STATE = { waiting: 'Not searched', searching: 'Searching', done: 'Done', error: 'Failed' };

function Items({ title, items, open }: { title: string; items: SearchItem[]; open?: boolean }) {
  const navigate = useApp((s) => s.navigate);
  if (!items.length) return null;
  return (
    <details open={open} className="mt-3 rounded-2xl bg-sunken px-4 py-2.5">
      <summary className="cursor-pointer font-black">
        {title} ({items.length})
      </summary>
      <ul>
        {[...items].sort((a, b) => (b.fit ?? 0) - (a.fit ?? 0)).map((i, n) => (
          <li key={n} className="flex gap-4 border-t border-line py-2.5 first:mt-2">
            <span className="w-11 shrink-0 font-black tabular-nums">{i.fit === undefined ? '' : `${i.fit}%`}</span>
            <div className="min-w-0 flex-1">
              {i.openingId && i.result === 'matched' ? (
                <button type="button" className="cursor-pointer text-left font-black text-brand hover:underline" onClick={() => navigate({ name: 'matches', id: i.openingId })}>
                  {i.title}
                </button>
              ) : (
                <a href={i.url} target="_blank" rel="noreferrer" className="font-black hover:underline">
                  {i.title}
                </a>
              )}
              <p className="text-muted">{[i.company, i.place].filter(Boolean).join(', ')}</p>
              <p>{i.reason}</p>
            </div>
          </li>
        ))}
      </ul>
    </details>
  );
}

function Run({ run, open }: { run: SearchRun; open: boolean }) {
  const found = run.rows.reduce((n, r) => n + r.found, 0);
  const live = run.status === 'running';
  const count = (r: SearchItem['result']): number => run.items.filter((i) => i.result === r).length;
  return (
    <details open={open} className="border-b border-line py-3.5 last:border-0">
      <summary className="flex cursor-pointer items-center gap-4 font-semibold">
        <time dateTime={run.at} title={new Date(run.at).toLocaleString()} className="w-24 shrink-0 text-[13px] text-muted">
          {relTime(run.at)}
        </time>
        <span className="min-w-0 flex-1">
          {found} new found, {run.read} read, <b className="font-black">{run.good} matched</b>, {count('low')} scored low, {count('dropped')} dropped
        </span>
        <Badge tone={live ? 'brand' : run.status === 'done' ? 'ok' : 'warn'}>{live ? 'Running' : { done: 'Finished', stopped: 'Stopped', error: 'Failed' }[run.status as 'done']}</Badge>
      </summary>
      <div className="selectable mt-3 pl-28 text-sm font-semibold">
        <p className="text-muted">
          Searched {run.via === 'apify' ? 'through Apify' : 'with your LinkedIn account'}
          {run.background && ', on schedule'}.
        </p>
        {run.error && <p className="mt-1 text-bad-ink">{run.error}</p>}
        <table className="mt-2 w-full">
          <thead>
            <tr className="text-left text-[13px] text-muted">
              <th className="py-1.5 font-semibold">Job title</th>
              <th className="font-semibold">Location</th>
              <th className="pr-6 text-right font-semibold">New found</th>
              <th className="w-28 font-semibold">Search</th>
            </tr>
          </thead>
          <tbody>
            {run.rows.map((r) => (
              <tr key={`${r.title}|${r.place}`} className="border-t border-line">
                <td className="py-1.5 pr-3">{r.title}</td>
                <td className="pr-3">{r.place || 'Anywhere'}</td>
                <td className="pr-6 text-right tabular-nums">{r.state === 'waiting' && !r.found ? '' : r.found}</td>
                <td className={r.state === 'error' ? 'text-bad-ink' : 'text-muted'} title={r.error}>
                  {live && r.state === 'waiting' ? 'Waiting' : STATE[r.state]}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="mt-2 text-muted">
          {run.known > 0 && `${plural(run.known, 'opening')} from earlier searches left out. `}
          {!live && !!run.left && `${plural(run.left, 'opening')} left to read in the next search.`}
        </p>
        <Items title="Matched" items={run.items.filter((i) => i.result === 'matched')} open />
        <Items title={`Scored below ${run.minFit}%`} items={run.items.filter((i) => i.result === 'low')} />
        <Items title="Dropped" items={run.items.filter((i) => i.result === 'dropped')} />
      </div>
    </details>
  );
}

export function ActivityPage() {
  const { log, searches } = useSnapshot();
  return (
    <PageFrame title="Activity" width={880}>
      {searches.length > 0 && (
        <Card className="px-6 py-4">
          <h2 className="text-[17px] font-black">Searches</h2>
          {searches.slice(0, 15).map((r, i) => (
            <Run key={r.id} run={r} open={i === 0} />
          ))}
        </Card>
      )}
      <p className="font-semibold text-muted">Everything Nova has done on your behalf, newest first.</p>
      {log.length ? (
        <Card className="px-6 py-2">
          <ul>
            {log.map((e) => (
              <li key={e.id} className="flex gap-5 border-b border-line py-3.5 font-semibold last:border-0">
                <time dateTime={e.at} title={new Date(e.at).toLocaleString()} className="w-24 shrink-0 text-[13px] leading-relaxed text-muted">
                  {relTime(e.at)}
                </time>
                <span className="selectable min-w-0 flex-1">{e.text}</span>
              </li>
            ))}
          </ul>
        </Card>
      ) : (
        <EmptyState title="Nothing yet" />
      )}
    </PageFrame>
  );
}
