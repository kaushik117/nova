import { Plus, Trash2 } from 'lucide-react';
import type { ResumeDoc } from '@shared/types';
import { PageFrame, Section } from '../components/Shell';
import { Button, Card, Chip, EmptyState, IconButton, Input, Label } from '../components/ui';
import { api } from '../lib/api';
import { attempt, useApp, useSnapshot } from '../lib/store';

export function ChooseResume({ label }: { label: string }) {
  const reading = useApp((s) => s.jobs).some((j) => j.kind === 'resume' && j.status === 'running');
  return (
    <Button variant="secondary" loading={reading} onClick={() => void attempt("Couldn't open that", () => api.resume.choose())}>
      {reading ? 'Reading your resume' : label}
    </Button>
  );
}

const CONTACT: [keyof ResumeDoc, string][] = [
  ['name', 'Full name'],
  ['headline', 'Headline'],
  ['email', 'Email'],
  ['phone', 'Phone'],
  ['city', 'City'],
];

export function ResumePage() {
  const { resume, answers } = useSnapshot();
  const save = (next: typeof answers): void => void attempt("Couldn't save", () => api.resume.saveAnswers(next));
  if (!resume) {
    return (
      <PageFrame title="Resume">
        <EmptyState title="Add your resume" action={<ChooseResume label="Choose a file" />}>
          Nova matches jobs against it and makes a tailored copy for each application.
        </EmptyState>
      </PageFrame>
    );
  }
  return (
    <PageFrame title="Resume and answers">
      <Card className="flex items-center gap-5 p-6">
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-lg font-black">{resume.fileName}</h2>
          <p className="mt-1 text-sm font-semibold text-muted">Your original. Nova makes a tailored copy for each application and never changes this one.</p>
        </div>
        <ChooseResume label="Replace resume" />
      </Card>
      <Section title="Contact details" description="Used to fill in forms. Correct anything Nova read wrongly.">
        <div className="grid grid-cols-2 gap-4" key={resume.importedAt}>
          {CONTACT.map(([k, label]) => (
            <div key={k}>
              <Label htmlFor={k}>{label}</Label>
              <Input id={k} defaultValue={String(resume.doc[k])} onBlur={(e) => e.target.value !== resume.doc[k] && void attempt("Couldn't save", () => api.resume.update({ [k]: e.target.value.trim() }))} />
            </div>
          ))}
        </div>
      </Section>
      <Section title="Skills Nova found" description="Turn off any you don’t want used.">
        <div className="flex flex-wrap gap-2">
          {resume.doc.skills.map((s) => (
            <Chip key={s} active={!resume.mutedSkills.includes(s)} onClick={() => void attempt("Couldn't save", () => api.resume.toggleSkill(s))}>
              {s}
            </Chip>
          ))}
        </div>
      </Section>
      <Section title="Saved answers" description="Job portals ask these again and again. Nova only answers personal questions, such as salary or work permits, from this list.">
        {answers.map((a) => (
          <div key={a.id} className="grid grid-cols-[1fr_1fr_36px] items-center gap-3">
            <Input aria-label="Question" defaultValue={a.question} placeholder="Question" onBlur={(e) => save(answers.map((x) => (x.id === a.id ? { ...x, question: e.target.value } : x)))} />
            <Input key={a.answer} aria-label={`Answer to ${a.question}`} defaultValue={a.answer} placeholder="Nova will ask each time" onBlur={(e) => save(answers.map((x) => (x.id === a.id ? { ...x, answer: e.target.value } : x)))} />
            <IconButton label={`Remove ${a.question}`} onClick={() => save(answers.filter((x) => x.id !== a.id))}>
              <Trash2 className="size-4" />
            </IconButton>
          </div>
        ))}
        <Button variant="outline" size="sm" className="self-start" icon={<Plus className="size-4" />} onClick={() => save([...answers, { id: crypto.randomUUID(), question: '', answer: '' }])}>
          Add an answer
        </Button>
      </Section>
    </PageFrame>
  );
}
