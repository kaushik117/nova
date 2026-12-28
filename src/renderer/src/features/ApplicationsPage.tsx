import { useState } from 'react';
import type { Opening, Stage } from '@shared/types';
import { PageFrame } from '../components/Shell';
import { Button, Card, EmptyState, Select, Textarea } from '../components/ui';
import { api } from '../lib/api';
import { attempt, NEEDS_USER, toastInfo, useApp, useSnapshot } from '../lib/store';
import { route } from './MatchesPage';

const STAGES: Stage[] = ['Applied', 'Interview', 'Offer', 'Closed'];
const WAITING: Partial<Record<Opening['status'], string>> = { ready: 'Review application', needs_you: 'Nova needs your help', unconfirmed: 'Was it sent?' };

export function ApplicationsPage() {
  const { openings } = useSnapshot();
  const navigate = useApp((s) => s.navigate);
  const jobs = useApp((s) => s.jobs);
  const [draft, setDraft] = useState<{ company: string; text: string } | null>(null);
  const waiting = openings.filter((o) => NEEDS_USER.has(o.status));
  const sent = openings.filter((o) => o.status === 'submitted').sort((a, b) => (b.application?.submittedAt ?? '').localeCompare(a.application?.submittedAt ?? ''));
  const followUp = (o: Opening): void =>
    void attempt("Couldn't write it", () => api.application.draftFollowUp(o.id)).then((text) => text && setDraft({ company: o.company, text }));
  const practice = (o: Opening): void =>
    void attempt("Couldn't open Ascend", () => api.application.practice(o.id)).then((opened) => {
      if (opened !== undefined) toastInfo('Job description copied', opened ? 'Paste it into Company prep in Ascend.' : 'Open Ascend and paste it into Company prep.');
    });
  const th = 'px-3 py-3.5 text-left text-[13px] font-extrabold text-muted';
  return (
    <PageFrame title="Applications" width={1120}>
      <section>
        <h2 className="mb-3.5 text-lg font-black">Waiting for you</h2>
        <div className="flex flex-col gap-3">
          {waiting.map((o) => (
            <Card key={o.id} className="flex items-center gap-4">
              <div className="min-w-0 flex-1">
                <div className="text-base font-extrabold">{o.role}</div>
                <div className="text-sm font-semibold text-muted">
                  {o.company}, {route(o)}
                </div>
              </div>
              <Button variant={o.status === 'ready' ? 'primary' : 'secondary'} onClick={() => navigate({ name: 'review', id: o.id })}>
                {WAITING[o.status]}
              </Button>
            </Card>
          ))}
          {!waiting.length && <EmptyState title="Nothing is waiting">Approve a match and Nova will prepare it.</EmptyState>}
        </div>
      </section>
      <section>
        <h2 className="mb-3.5 text-lg font-black">Submitted</h2>
        {sent.length ? (
          <Card className="overflow-x-auto px-3 py-1.5">
            <table className="w-full min-w-[820px] text-sm font-semibold">
              <thead>
                <tr className="border-b border-line">
                  <th className={th}>Role</th>
                  <th className={th}>Applied through</th>
                  <th className={th}>Sent</th>
                  <th className={th}>Stage</th>
                  <th className={th}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {sent.map((o) => {
                  const stage = o.application?.stage ?? 'Applied';
                  return (
                    <tr key={o.id} className="border-b border-line last:border-0">
                      <th scope="row" className="px-3 py-3 text-left">
                        <div className="font-extrabold">{o.role}</div>
                        <div className="text-[13px] font-semibold text-muted">{o.company}</div>
                      </th>
                      <td className="px-3">{route(o)}</td>
                      <td className="px-3 whitespace-nowrap">{o.application?.submittedAt && new Date(o.application.submittedAt).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}</td>
                      <td className="px-3">
                        <Select aria-label={`Stage for ${o.company}`} className="w-[140px]" value={stage} onChange={(e) => void attempt("Couldn't save", () => api.application.setStage(o.id, e.target.value as Stage))}>
                          {STAGES.map((s) => (
                            <option key={s}>{s}</option>
                          ))}
                        </Select>
                      </td>
                      <td className="px-3">
                        <div className="flex gap-2">
                          <Button size="sm" variant="soft" onClick={() => navigate({ name: 'review', id: o.id })}>
                            What was sent
                          </Button>
                          {stage === 'Applied' && (
                            <Button size="sm" variant="soft" loading={jobs.some((j) => j.kind === 'followup' && j.refId === o.id && j.status === 'running')} onClick={() => followUp(o)}>
                              Draft follow-up
                            </Button>
                          )}
                          {stage === 'Interview' && (
                            <Button size="sm" variant="soft" onClick={() => practice(o)}>
                              Practice in Ascend
                            </Button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </Card>
        ) : (
          <EmptyState title="No applications sent yet">Everything you send is kept here with a copy of the answers and resume.</EmptyState>
        )}
        {draft && (
          <Card className="mt-4">
            <label htmlFor="followup" className="text-[17px] font-black">
              Follow-up to {draft.company}
            </label>
            <p className="mt-1 mb-3 text-sm font-semibold text-muted">Nova drafts it. You send it.</p>
            <Textarea id="followup" rows={8} value={draft.text} onChange={(e) => setDraft({ ...draft, text: e.target.value })} />
            <div className="mt-3.5 flex justify-end gap-3">
              <Button variant="ghost" onClick={() => setDraft(null)}>
                Close
              </Button>
              <Button onClick={() => void attempt("Couldn't copy", () => navigator.clipboard.writeText(draft.text)).then(() => toastInfo('Message copied'))}>Copy message</Button>
            </div>
          </Card>
        )}
      </section>
    </PageFrame>
  );
}
