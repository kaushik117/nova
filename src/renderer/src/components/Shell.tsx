import { FileText, History, LoaderCircle, Search, Send, Settings, SlidersHorizontal, X } from 'lucide-react';
import type { ReactNode } from 'react';
import { api } from '../lib/api';
import { cn, initials } from '../lib/format';
import { isNew, NEEDS_USER, useApp, useSnapshot, type Route } from '../lib/store';
import { Logo } from './Mascot';

const NAV: { name: 'matches' | 'applications' | 'activity' | 'resume' | 'preferences' | 'settings'; label: string; icon: typeof Search }[] = [
  { name: 'matches', label: 'Matches', icon: Search },
  { name: 'applications', label: 'Applications', icon: Send },
  { name: 'activity', label: 'Activity', icon: History },
  { name: 'resume', label: 'Resume', icon: FileText },
  { name: 'preferences', label: 'Preferences', icon: SlidersHorizontal },
  { name: 'settings', label: 'Settings', icon: Settings },
];

function JobsTray() {
  const jobs = useApp((s) => s.jobs).filter((j) => j.status === 'running');
  if (!jobs.length) return null;
  return (
    <div className="mx-3 mb-3 rounded-2xl bg-brand-soft p-3 text-brand-ink" aria-live="polite">
      <div className="mb-2 flex items-center gap-2 text-[13px] font-extrabold">
        <LoaderCircle className="size-3.5 animate-spin" /> Nova is working
      </div>
      <ul className="flex flex-col gap-2">
        {jobs.slice(0, 3).map((j) => (
          <li key={j.id} className="flex items-start gap-1">
            <div className="min-w-0 flex-1 text-[12.5px]">
              <div className="truncate font-bold">{j.label}</div>
              <div className="line-clamp-2 font-semibold">{j.activity.at(-1)?.text ?? 'Starting'}</div>
            </div>
            <button className="rounded-md p-1.5 hover:bg-elev" aria-label={`Stop: ${j.label}`} title="Stop" onClick={() => void api.jobs.cancel(j.id)}>
              <X className="size-3.5" />
            </button>
          </li>
        ))}
        {jobs.length > 3 && <li className="text-[12px] font-bold">+{jobs.length - 3} more</li>}
      </ul>
    </div>
  );
}

export function Sidebar() {
  const route = useApp((s) => s.route);
  const navigate = useApp((s) => s.navigate);
  const { openings, prefs, resume } = useSnapshot();
  const badges: Record<string, number> = {
    matches: openings.filter((o) => isNew(o, prefs.minFit)).length,
    applications: openings.filter((o) => NEEDS_USER.has(o.status)).length,
  };
  return (
    <aside className="flex w-[248px] shrink-0 flex-col border-r-2 border-line bg-elev">
      <div className="drag flex h-16 shrink-0 items-center gap-2.5 px-5">
        <Logo />
        <div className="leading-tight">
          <div className="text-[19px] font-black tracking-tight">Nova</div>
          <div className="text-xs font-bold text-muted">AI job agent</div>
        </div>
      </div>
      <nav className="flex flex-col gap-1 px-3 pt-2" aria-label="Main">
        {NAV.map(({ name, label, icon: Icon }) => {
          const active = route.name === name || (name === 'applications' && route.name === 'review');
          return (
            <button
              key={name}
              onClick={() => navigate({ name } as Route)}
              aria-current={active ? 'page' : undefined}
              className={cn(
                'flex h-12 items-center gap-3 rounded-2xl border-2 px-3.5 text-[14.5px] font-extrabold transition-colors',
                active ? 'border-brand/40 bg-brand-soft text-brand-ink' : 'border-transparent text-muted hover:bg-hover hover:text-ink',
              )}
            >
              <Icon className={cn('size-[22px]', active && 'text-brand')} strokeWidth={2.4} />
              <span className="flex-1 text-left">{label}</span>
              {badges[name] > 0 && <span className="min-w-6 rounded-full bg-[#c9354f] px-1.5 py-0.5 text-center text-xs font-black text-white">{badges[name]}</span>}
            </button>
          );
        })}
      </nav>
      <div className="flex-1" />
      <JobsTray />
      {resume && (
        <div className="flex items-center gap-3 border-t-2 border-line px-5 py-3.5">
          <div className="flex size-10 shrink-0 items-center justify-center rounded-full bg-[#6a50e8] text-sm font-black text-white" aria-hidden>
            {initials(resume.doc.name)}
          </div>
          <div className="min-w-0">
            <div className="truncate text-sm font-extrabold">{resume.doc.name}</div>
            <div className="truncate text-xs font-bold text-muted">{resume.doc.headline}</div>
          </div>
        </div>
      )}
    </aside>
  );
}

export function PageFrame({ title, right, children, scroll = true, width = 1040 }: { title: string; right?: ReactNode; children: ReactNode; scroll?: boolean; width?: number }) {
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <header className="drag flex h-16 shrink-0 items-center gap-4 border-b-2 border-line pr-[150px] pl-8">
        <h1 className="min-w-0 flex-1 truncate text-[19px] font-black tracking-tight">{title}</h1>
        {right}
      </header>
      {scroll ? (
        <div className="min-h-0 flex-1 overflow-y-auto">
          <div className="mx-auto flex w-full flex-col gap-5 px-8 py-7" style={{ maxWidth: width }}>
            {children}
          </div>
        </div>
      ) : (
        <div className="flex min-h-0 flex-1">{children}</div>
      )}
    </div>
  );
}

export function Section({ title, description, children }: { title: string; description?: ReactNode; children: ReactNode }) {
  return (
    <section className="rounded-3xl border-2 border-line bg-elev p-6 shadow-card">
      <h2 className="text-lg font-black">{title}</h2>
      {description && <p className="mt-1 text-sm font-semibold text-muted">{description}</p>}
      <div className="mt-5 flex flex-col gap-5">{children}</div>
    </section>
  );
}

export function Row({ label, hint, htmlFor, children }: { label: string; hint?: ReactNode; htmlFor?: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[240px_1fr] items-center gap-6">
      <div>
        <label htmlFor={htmlFor} className="text-sm font-extrabold">
          {label}
        </label>
        {hint && <div className="mt-0.5 text-[13px] font-semibold text-muted">{hint}</div>}
      </div>
      <div className="min-w-0">{children}</div>
    </div>
  );
}
