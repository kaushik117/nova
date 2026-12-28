import { PageFrame } from '../components/Shell';
import { Card, EmptyState } from '../components/ui';
import { relTime } from '../lib/format';
import { useSnapshot } from '../lib/store';

export function ActivityPage() {
  const { log } = useSnapshot();
  return (
    <PageFrame title="Activity" width={880}>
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
