import { emptyWeek } from './schedule';
import type { AppData, Application, FormField, ModelOption, Preferences, ResumeChange, ResumeDoc, Settings, TaskKind } from './types';

export const DATA_VERSION = 1;

export const TASKS: { key: TaskKind; label: string }[] = [
  { key: 'match', label: 'Matching jobs' },
  { key: 'resume', label: 'Resumes' },
  { key: 'letter', label: 'Cover letters and follow-ups' },
  { key: 'form', label: 'Filling in forms' },
];

export const FALLBACK_MODELS: ModelOption[] = [
  { value: 'claude-opus-5-6', displayName: 'Opus 5.6' },
  { value: 'claude-sonnet-5-6', displayName: 'Sonnet 5.6' },
  { value: 'claude-haiku-5-5', displayName: 'Haiku 5.5' },
];

export const DEFAULT_PREFS: Preferences = {
  titles: [],
  locations: [],
  modes: ['Remote', 'Hybrid'],
  types: ['Full time'],
  minSalary: '',
  yearsMin: 0,
  yearsMax: 0,
  skipCompanies: [],
  minFit: 60,
  scheduleOn: false,
  schedule: emptyWeek(),
  readLimit: 50,
  dailyLimit: 10,
  letterWhen: 'asked',
};

export const DEFAULT_SETTINGS: Settings = {
  theme: 'system',
  notifications: true,
  enabled: { claude: true, chatgpt: false },
  tasks: { match: 'claude', resume: 'claude', letter: 'claude', form: 'claude' },
  claudeModel: 'claude-sonnet-5-6',
  chatgptModel: '',
  claudePath: '',
  codexPath: '',
  companyAccounts: true,
  searchWith: 'apify',
};

export function defaultData(): AppData {
  return {
    version: DATA_VERSION,
    onboarded: false,
    resume: null,
    answers: [],
    prefs: structuredClone(DEFAULT_PREFS),
    settings: structuredClone(DEFAULT_SETTINGS),
    openings: [],
    log: [], searches: [],
    seen: [],
    queue: [],
    swept: [],
    apifySwept: {},
  };
}

/** The resume as it will be sent: the original plus every change that hasn't been reverted. */
export function applyChanges(doc: ResumeDoc, changes: ResumeChange[]): ResumeDoc {
  const out = structuredClone(doc);
  for (const c of changes) {
    if (c.reverted) continue;
    if (c.kind === 'summary') out.summary = c.text;
    else if (c.kind === 'skills') out.skills = c.text.split(' | ');
    else {
      const role = out.experience[c.roleIndex ?? -1];
      if (role?.bullets[c.bulletIndex ?? -1] !== undefined) role.bullets[c.bulletIndex as number] = c.text;
    }
  }
  return out;
}

/** Stands in for a password wherever Nova shows or stores a form. */
export const PASSWORD_MASK = '••••••••••••';

export function letterOf(a: Application): string {
  return a.letterEdited ?? (a.letterKind === 'short' ? a.shortLetter : a.letter);
}

/** Required fields that are still empty. Files count as filled when Nova has a document for them. */
export function missingFields(fields: FormField[]): FormField[] {
  return fields.filter((f) => f.required && !f.value.trim());
}
