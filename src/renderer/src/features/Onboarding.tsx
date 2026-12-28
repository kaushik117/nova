import { CircleCheck } from 'lucide-react';
import { useState } from 'react';
import { Mascot } from '../components/Mascot';
import { Button, Card } from '../components/ui';
import { api } from '../lib/api';
import { attempt, useApp, useSnapshot } from '../lib/store';
import { LookingFor } from './PreferencesPage';
import { ChooseResume } from './ResumePage';
import { ConnectionList } from './SettingsPage';

export function Onboarding() {
  const [step, setStep] = useState(0);
  const { resume, prefs } = useSnapshot();
  const c = useApp((s) => s.connections);
  const steps = [
    {
      title: 'Connect Nova',
      text: 'Nova needs Claude or ChatGPT to read jobs and write applications. Apify finds openings on LinkedIn, and your LinkedIn sign-in is used to apply. You can add both later and paste job links instead.',
      body: <ConnectionList />,
      ready: c.claude.state === 'connected' || c.chatgpt.state === 'connected',
    },
    {
      title: 'Add your resume',
      text: 'A PDF, Word or text file. Nova matches jobs against it and tailors a copy for each application.',
      body: resume ? (
        <div className="flex items-center gap-4 rounded-2xl bg-sunken p-5">
          <CircleCheck className="size-6 shrink-0 text-ok" />
          <div className="min-w-0 flex-1">
            <div className="truncate font-extrabold">{resume.fileName}</div>
            <div className="text-sm font-semibold text-muted">
              {resume.doc.name}, {resume.doc.experience.length} roles, {resume.doc.skills.length} skills
            </div>
          </div>
          <ChooseResume label="Replace" />
        </div>
      ) : (
        <ChooseResume label="Choose a file" />
      ),
      ready: !!resume,
    },
    { title: 'What are you looking for?', text: 'You can change any of this later in Preferences.', body: <LookingFor />, ready: prefs.titles.length > 0 },
  ];
  const s = steps[step];
  const last = step === steps.length - 1;
  return (
    <div className="drag flex h-full flex-1 items-center justify-center overflow-y-auto p-10">
      <Card className="no-drag w-full max-w-[860px] p-8">
        <div className="flex items-center gap-5">
          <Mascot size={84} />
          <div>
            <div className="text-[13px] font-bold text-muted">
              Step {step + 1} of {steps.length}
            </div>
            <h1 className="text-[26px] leading-tight font-black tracking-tight">{s.title}</h1>
            <p className="mt-1 font-semibold text-muted">{s.text}</p>
          </div>
        </div>
        <div className="mt-7 flex flex-col gap-5">{s.body}</div>
        <div className="mt-8 flex justify-between">
          <Button variant="ghost" className={step ? '' : 'invisible'} onClick={() => setStep(step - 1)}>
            Back
          </Button>
          <Button disabled={!s.ready} onClick={() => (last ? void attempt("Couldn't finish", () => api.app.finishOnboarding()) : setStep(step + 1))}>
            {last ? 'Start using Nova' : 'Continue'}
          </Button>
        </div>
      </Card>
    </div>
  );
}
