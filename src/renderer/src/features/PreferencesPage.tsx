import { X } from 'lucide-react';
import { useState } from 'react';
import { DAYS, nextRun } from '@shared/schedule';
import type { JobType, Preferences, WorkMode } from '@shared/types';
import { PageFrame, Row, Section } from '../components/Shell';
import { Button, Chip, Input, Segmented, Toggle } from '../components/ui';
import { api } from '../lib/api';
import { attempt, useSnapshot } from '../lib/store';

const save = (patch: Partial<Preferences>): void => void attempt("Couldn't save", () => api.prefs.update(patch));
const split = (s: string): string[] => s.split(',').map((x) => x.trim()).filter(Boolean);

function ListInput({ id, value, placeholder, field }: { id: string; value: string[]; placeholder: string; field: 'titles' | 'locations' | 'skipCompanies' }) {
  const text = value.join(', ');
  return <Input key={text} id={id} defaultValue={text} placeholder={placeholder} onBlur={(e) => e.target.value !== text && save({ [field]: split(e.target.value) })} />;
}

function Choices<T extends string>({ all, on, onChange }: { all: T[]; on: T[]; onChange: (next: T[]) => void }) {
  return (
    <div className="flex flex-wrap gap-2">
      {all.map((x) => (
        <Chip key={x} active={on.includes(x)} onClick={() => onChange(on.includes(x) ? on.filter((y) => y !== x) : [...on, x])}>
          {x}
        </Chip>
      ))}
    </div>
  );
}

/** 0 is stored for an empty box and means no limit. */
function YearsInput({ field, label }: { field: 'yearsMin' | 'yearsMax'; label: string }) {
  const value = useSnapshot().prefs[field];
  return (
    <Input
      key={value}
      type="number"
      min={0}
      max={50}
      aria-label={label}
      placeholder="Any"
      defaultValue={value || ''}
      className="w-24"
      onBlur={(e) => {
        const input = e.target;
        if ((Number(input.value) || 0) === value) return;
        void attempt("Couldn't save", async () => {
          try {
            await api.prefs.update({ [field]: Number(input.value) || 0 });
          } catch (error) {
            input.value = value ? String(value) : '';
            throw error;
          }
        });
      }}
    />
  );
}

export function LookingFor() {
  const { prefs } = useSnapshot();
  return (
    <>
      <Row label="Job titles" hint="Separate with commas." htmlFor="titles">
        <ListInput id="titles" field="titles" value={prefs.titles} placeholder="Senior Java Engineer, Backend Engineer" />
      </Row>
      <Row label="Locations" htmlFor="locations">
        <ListInput id="locations" field="locations" value={prefs.locations} placeholder="Pune, Bengaluru" />
      </Row>
      <Row label="Work style">
        <Choices<WorkMode> all={['Remote', 'Hybrid', 'On site']} on={prefs.modes} onChange={(modes) => save({ modes })} />
      </Row>
      <Row label="Job type">
        <Choices<JobType> all={['Full time', 'Contract', 'Part time']} on={prefs.types} onChange={(types) => save({ types })} />
      </Row>
      <Row label="Years of experience" hint="What the job asks for. 10+ counts as 10 to 15. Jobs that don’t say are kept.">
        <div className="flex items-center gap-3 font-semibold">
          <YearsInput field="yearsMin" label="Lowest years of experience" />
          to
          <YearsInput field="yearsMax" label="Highest years of experience" />
          years
        </div>
      </Row>
      <Row label="Minimum salary" htmlFor="salary">
        <Input key={prefs.minSalary} id="salary" defaultValue={prefs.minSalary} placeholder="For example, ₹35 lakh a year" onBlur={(e) => e.target.value !== prefs.minSalary && save({ minSalary: e.target.value.trim() })} />
      </Row>
    </>
  );
}

const ORDER = [1, 2, 3, 4, 5, 6, 0];

function DayTimes({ day, week }: { day: number; week: string[][] }) {
  const [time, setTime] = useState('');
  const set = (times: string[]): void => save({ schedule: week.map((t, d) => (d === day ? times : t)) });
  const add = (): void => {
    if (!time) return;
    set([...week[day], time]);
    setTime('');
  };
  return (
    <div className="flex min-h-11 flex-wrap items-center gap-2">
      <span className="w-24 text-sm font-extrabold">{DAYS[day]}</span>
      {week[day].map((t) => (
        <Chip key={t} active onClick={() => set(week[day].filter((x) => x !== t))} icon={<X className="size-3.5" />}>
          <span aria-label={`Remove ${DAYS[day]} ${t}`}>{t}</span>
        </Chip>
      ))}
      <form
        className="flex items-center gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          add();
        }}
      >
        <Input type="time" aria-label={`New time for ${DAYS[day]}`} value={time} onChange={(e) => setTime(e.target.value)} className="h-9 w-32 px-3" />
        <Button type="submit" size="sm" variant="secondary" disabled={!time}>
          Add
        </Button>
      </form>
      {week[day].length > 0 && (
        <Button size="sm" variant="ghost" onClick={() => save({ schedule: week.map(() => week[day]) })}>
          Copy to every day
        </Button>
      )}
    </div>
  );
}

function Schedule() {
  const { prefs } = useSnapshot();
  const next = prefs.scheduleOn ? nextRun(prefs.schedule, new Date()) : null;
  const empty = prefs.schedule.every((d) => !d.length);
  return (
    <Section title="Search schedule" description="Each search looks at every LinkedIn opening posted in the last 7 days that Nova hasn’t shown you, and that you haven’t applied to or rejected.">
      <Row label="Search on a schedule" hint="Nova has to be open. A time missed earlier the same day runs when you open it.">
        <div className="flex items-center gap-4">
          <Toggle
            label="Search on a schedule"
            checked={prefs.scheduleOn}
            // Start from something useful rather than an empty week.
            onChange={(scheduleOn) => save({ scheduleOn, ...(scheduleOn && empty ? { schedule: DAYS.map((_, d) => (d >= 1 && d <= 5 ? ['09:00'] : [])) } : {}) })}
          />
          {prefs.scheduleOn && <span className="text-sm font-semibold text-muted">{next ? `Next: ${next.toLocaleString(undefined, { weekday: 'long', hour: '2-digit', minute: '2-digit' })}` : 'Add at least one time below.'}</span>}
        </div>
      </Row>
      {prefs.scheduleOn && (
        <div className="flex flex-col gap-1.5">
          {ORDER.map((d) => (
            <DayTimes key={d} day={d} week={prefs.schedule} />
          ))}
        </div>
      )}
      <Row label="Openings to read per search" hint="Any more wait for the next search. Fewer is easier on your AI plan.">
        <Segmented value={prefs.readLimit} onChange={(readLimit) => save({ readLimit })} options={[25, 50, 100].map((n) => ({ value: n, label: String(n) }))} />
      </Row>
    </Section>
  );
}

export function PreferencesPage() {
  const { prefs } = useSnapshot();
  return (
    <PageFrame title="Job preferences" width={980}>
      <Section title="What you’re looking for">
        <LookingFor />
        <Row label="Companies to skip" htmlFor="skip">
          <ListInput id="skip" field="skipCompanies" value={prefs.skipCompanies} placeholder="Your current employer, for example" />
        </Row>
      </Section>
      <Schedule />
      <Section title="How Nova works">
        <Row label="Lowest match to show" hint="Weaker matches stay hidden." htmlFor="fit">
          <div className="flex items-center gap-4">
            <input id="fit" type="range" min={0} max={95} step={5} value={prefs.minFit} onChange={(e) => save({ minFit: Number(e.target.value) })} className="h-11 flex-1 accent-[var(--brand)]" />
            <strong className="w-12 text-lg font-black">{prefs.minFit}%</strong>
          </div>
        </Row>
        <Row label="Most applications in a day" hint="A low number is safer for your LinkedIn account.">
          <Segmented value={prefs.dailyLimit} onChange={(dailyLimit) => save({ dailyLimit })} options={[5, 10, 20].map((n) => ({ value: n, label: String(n) }))} />
        </Row>
        <Row label="Cover letter">
          <Segmented
            value={prefs.letterWhen}
            onChange={(letterWhen) => save({ letterWhen })}
            options={[
              { value: 'asked', label: 'Only when required' },
              { value: 'possible', label: 'Whenever the form takes one' },
            ]}
          />
        </Row>
      </Section>
    </PageFrame>
  );
}
