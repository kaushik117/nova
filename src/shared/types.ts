export type ISODate = string;
export type Provider = 'claude' | 'chatgpt';
export type ThemeMode = 'system' | 'light' | 'dark';
export type WorkMode = 'Remote' | 'Hybrid' | 'On site';
export type JobType = 'Full time' | 'Contract' | 'Part time';
export type TaskKind = 'match' | 'resume' | 'letter' | 'form';

// ---- Resume -----------------------------------------------------------------

export interface ResumeRole {
  title: string;
  company: string;
  period: string;
  location: string;
  bullets: string[];
}

export interface ResumeDoc {
  name: string;
  headline: string;
  email: string;
  phone: string;
  city: string;
  links: string[];
  summary: string;
  skills: string[];
  experience: ResumeRole[];
  education: { degree: string; school: string; period: string }[];
  extras: { title: string; items: string[] }[];
  yearsOfExperience: number;
}

export interface MasterResume {
  fileName: string;
  importedAt: ISODate;
  doc: ResumeDoc;
  /** Skills the user doesn't want used for matching. */
  mutedSkills: string[];
}

/** One tailoring edit. Reverting it restores the original wording. */
export interface ResumeChange {
  id: string;
  kind: 'summary' | 'skills' | 'bullet';
  title: string;
  note: string;
  original: string;
  text: string;
  roleIndex?: number;
  bulletIndex?: number;
  reverted: boolean;
}

// ---- Preferences and settings -------------------------------------------------

export interface SavedAnswer {
  id: string;
  question: string;
  answer: string;
}

export interface Preferences {
  titles: string[];
  locations: string[];
  modes: WorkMode[];
  types: JobType[];
  minSalary: string;
  /** Years of experience a job should ask for. 0 means no limit on that side. */
  yearsMin: number;
  yearsMax: number;
  skipCompanies: string[];
  minFit: number;
  /** When Nova searches by itself: times for each day of the week, Sunday first. */
  scheduleOn: boolean;
  schedule: string[][];
  /** Most openings read in one search. The rest wait for the next one. */
  readLimit: number;
  dailyLimit: number;
  letterWhen: 'asked' | 'possible';
}

export interface Settings {
  theme: ThemeMode;
  notifications: boolean;
  enabled: Record<Provider, boolean>;
  tasks: Record<TaskKind, Provider>;
  claudeModel: string;
  chatgptModel: string;
  claudePath: string;
  codexPath: string;
  /** Create accounts and sign in on company sites. When off, Nova hands every login to the user. */
  companyAccounts: boolean;
  /** Where openings come from: Apify's scraper, or LinkedIn itself in Nova's browser. */
  searchWith: 'apify' | 'linkedin';
}

// ---- Openings and applications ------------------------------------------------

/**
 * new → preparing → ready → (working ↔ ready / needs_you) → submitted
 * `unconfirmed`: Nova pressed submit but the site showed no clear confirmation.
 */
export type OpeningStatus = 'new' | 'preparing' | 'ready' | 'working' | 'needs_you' | 'unconfirmed' | 'submitted' | 'rejected' | 'error';
export type Stage = 'Applied' | 'Interview' | 'Offer' | 'Closed';
export type FieldSource = 'profile' | 'resume' | 'saved' | 'nova' | 'you' | 'site' | 'vault' | 'needed';
export type FieldKind = 'text' | 'long' | 'choice' | 'multi' | 'check' | 'file';

export interface FormField {
  /** Stable within one scan of one page; the page's elements carry it as data-nova-id. */
  id: string;
  frame: number;
  label: string;
  kind: FieldKind;
  inputType: string;
  options: string[];
  required: boolean;
  value: string;
  source: FieldSource;
}

export interface FormAction {
  id: string;
  frame: number;
  label: string;
  kind: 'next' | 'submit';
}

export type AuthMode = 'signin' | 'signup';

export interface FormPage {
  title: string;
  url: string;
  fields: FormField[];
  action: FormAction | null;
  step?: string;
  /** A sign-in step that asks only for an email address or a one-time code. */
  entry?: boolean;
  /** What the page says, kept only when it asks nothing, such as a final summary. */
  text?: string;
  /** This page creates an account. The password itself is never here, only which saved login holds it. */
  auth?: { mode: AuthMode; origin: string; loginId: string };
  /** Set once Nova has filled the page and pressed its button. */
  doneAt?: ISODate;
}

export interface Application {
  changes: ResumeChange[];
  letter: string;
  shortLetter: string;
  letterEdited: string | null;
  letterKind: 'standard' | 'short';
  pages: FormPage[];
  resumeFile: string;
  /** What the user has to do in the browser, or why Nova stopped. */
  blocker?: string;
  /** The site Nova is stuck signing in to, so the user can hand over a login for it. */
  loginSite?: string;
  submittedAt?: ISODate;
  stage: Stage;
}

export interface Opening {
  /** Total years of experience the job asks for, 0 when not stated. An open “10+” has no upper end. */
  yearsMin?: number;
  yearsMax?: number;
  id: string;
  source: 'linkedin' | 'link';
  url: string;
  externalId?: string;
  role: string;
  company: string;
  place: string;
  mode: string;
  jobType: string;
  pay: string;
  posted: string;
  description: string;
  easyApply: boolean;
  fit: number;
  why: string;
  matched: { name: string; proof: string }[];
  gaps: string[];
  checks: { text: string; ok: boolean }[];
  flag: string;
  status: OpeningStatus;
  error?: string;
  foundAt: ISODate;
  application?: Application;
}

/** A saved login without its password. */
export interface LoginInfo {
  id: string;
  /** Exact address the login belongs to, such as https://acme.wd5.myworkdayjobs.com */
  origin: string;
  company: string;
  username: string;
  /** draft: not used yet. unsure: typed into a sign-up page, no result seen. saved: accepted, or entered by the user. */
  state: 'draft' | 'unsure' | 'saved';
  createdAt: ISODate;
  usedAt?: ISODate;
}

export interface LogEntry {
  id: string;
  at: ISODate;
  text: string;
}

export interface AppData {
  version: number;
  onboarded: boolean;
  resume: MasterResume | null;
  answers: SavedAnswer[];
  prefs: Preferences;
  settings: Settings;
  openings: Opening[];
  log: LogEntry[];
  /** What each search found and read, newest first. */
  searches: SearchRun[];
  lastSearchAt?: ISODate;
  /** LinkedIn postings already read, so a search never spends time on them twice. */
  seen: string[];
  /** Postings found but not read yet, oldest first. `from` is the search that found it. */
  queue: { id: string; at: ISODate; tries: number; from?: string; post?: { text: string; easyApply: boolean } }[];
  /** When each Apify search last returned everything, so the next one can ask for less. */
  apifySwept: Record<string, ISODate>;
  /** Searches that were once read to their last page, so later runs only need the newer part. */
  swept: string[];
  /** The scheduled time last acted on, so each one runs once. */
  lastSlot?: ISODate;
}

export interface SearchItem {
  title: string;
  company: string;
  place: string;
  url: string;
  result: 'matched' | 'low' | 'dropped';
  fit?: number;
  /** Why it was dropped, or what the AI said about the fit. */
  reason: string;
  openingId?: string;
}

export interface SearchRun {
  id: string;
  at: ISODate;
  endedAt?: ISODate;
  via: 'apify' | 'linkedin';
  background: boolean;
  status: 'running' | 'done' | 'stopped' | 'error';
  error?: string;
  /** One per job title and place. `found` counts postings Nova had not met before. */
  rows: { title: string; place: string; found: number; state: 'waiting' | 'searching' | 'done' | 'error'; error?: string }[];
  /** Every opening this search dealt with, in the order it happened. */
  items: SearchItem[];
  /** Openings from earlier searches that this one left out. */
  known: number;
  read: number;
  added: number;
  /** Added and at or above the match limit of that moment. */
  good: number;
  minFit: number;
  /** Still unread when the search ended. */
  left?: number;
}

export type AppSnapshot = Omit<AppData, 'seen' | 'queue' | 'swept' | 'apifySwept'> & { waiting: number };

// ---- Runtime ------------------------------------------------------------------

export type JobKind = 'search' | 'link' | 'resume' | 'prepare' | 'apply' | 'followup';
export type ActivityKind = 'status' | 'fetch' | 'thinking' | 'writing' | 'retry';

export interface JobInfo {
  id: string;
  kind: JobKind;
  label: string;
  refId?: string;
  status: 'running' | 'done' | 'error' | 'cancelled';
  activity: { at: ISODate; kind: ActivityKind; text: string }[];
  model: string;
  startedAt: ISODate;
  endedAt?: ISODate;
  error?: string;
  background?: boolean;
}

export interface ModelOption {
  value: string;
  displayName: string;
  resolvedModel?: string;
}

export interface ConnectionStatus {
  state: 'unknown' | 'checking' | 'connected' | 'off' | 'error';
  detail?: string;
  error?: string;
}

export interface Connections {
  apify: ConnectionStatus;
  linkedin: ConnectionStatus;
  claude: ConnectionStatus;
  chatgpt: ConnectionStatus;
}

export interface Toast {
  id: string;
  kind: 'info' | 'success' | 'error' | 'achievement';
  title: string;
  body?: string;
  action?: { label: string; route: string; params?: Record<string, string> };
}
