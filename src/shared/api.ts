// Typed contract between the renderer (window.nova) and the main process.
import type {
  AppSnapshot, Connections, JobInfo, LoginInfo, ModelOption, Preferences, Provider, ResumeDoc, SavedAnswer, Settings, Stage, Toast,
} from './types';

export interface Rpc {
  app: {
    snapshot(): Promise<AppSnapshot>;
    info(): Promise<{ version: string; dataDir: string }>;
    openDataFolder(): Promise<void>;
    resetData(): Promise<void>;
    setTitleBarTheme(theme: 'light' | 'dark'): Promise<void>;
    finishOnboarding(): Promise<void>;
  };
  connections: {
    status(): Promise<Connections>;
    check(which: Provider | 'linkedin' | 'apify'): Promise<void>;
    /** Checks the token with Apify, then keeps it encrypted. Null forgets it. */
    setApify(token: string | null): Promise<void>;
    models(): Promise<Record<Provider, ModelOption[]>>;
    /** Opens Nova's browser on LinkedIn's own sign-in page. Nova never sees the password. */
    openLinkedIn(): Promise<void>;
    signOutLinkedIn(): Promise<void>;
  };
  settings: { update(patch: Partial<Settings>): Promise<void> };
  prefs: { update(patch: Partial<Preferences>): Promise<void> };
  resume: {
    /** Opens a file picker, then reads the resume in the background. */
    choose(): Promise<boolean>;
    update(patch: Partial<ResumeDoc>): Promise<void>;
    toggleSkill(skill: string): Promise<void>;
    saveAnswers(answers: SavedAnswer[]): Promise<void>;
  };
  openings: {
    search(): Promise<void>;
    addLink(url: string): Promise<void>;
    approve(id: string): Promise<void>;
    reject(id: string): Promise<void>;
    restore(id: string): Promise<void>;
    openPosting(id: string): Promise<void>;
  };
  application: {
    setField(id: string, fieldId: string, value: string, remember?: boolean): Promise<void>;
    toggleChange(id: string, changeId: string): Promise<void>;
    setLetter(id: string, text: string | null, kind?: 'standard' | 'short'): Promise<void>;
    previewResume(id: string): Promise<void>;
    /** The user's approval of exactly what is on screen. `token` ties it to the page they saw. */
    approvePage(id: string, token: string): Promise<void>;
    /** Shows the browser window holding this application. */
    showBrowser(id: string): Promise<void>;
    /** The user dealt with a login, captcha or stubborn field; read the page again. */
    resume(id: string): Promise<void>;
    /** The user already has an account on this site: save it and sign in. */
    signIn(id: string, username: string, password: string): Promise<void>;
    confirmSent(id: string, sent: boolean): Promise<void>;
    setStage(id: string, stage: Stage): Promise<void>;
    draftFollowUp(id: string): Promise<string>;
    practice(id: string): Promise<boolean>;
  };
  /** Logins for company job sites. Only `reveal` ever returns a password. */
  logins: {
    list(): Promise<LoginInfo[]>;
    reveal(id: string): Promise<string>;
    copy(id: string): Promise<void>;
    save(login: { id?: string; site: string; username: string; password: string }): Promise<void>;
    remove(id: string): Promise<void>;
  };
  jobs: { list(): Promise<JobInfo[]>; cancel(id: string): Promise<void> };
}

/** Method names per group; the preload uses this to build the bridge. */
export const RPC_METHODS = {
  app: ['snapshot', 'info', 'openDataFolder', 'resetData', 'setTitleBarTheme', 'finishOnboarding'],
  connections: ['status', 'check', 'setApify', 'models', 'openLinkedIn', 'signOutLinkedIn'],
  settings: ['update'],
  prefs: ['update'],
  resume: ['choose', 'update', 'toggleSkill', 'saveAnswers'],
  openings: ['search', 'addLink', 'approve', 'reject', 'restore', 'openPosting'],
  application: [
    'setField', 'toggleChange', 'setLetter', 'previewResume', 'approvePage', 'showBrowser', 'resume', 'signIn', 'confirmSent', 'setStage', 'draftFollowUp', 'practice',
  ],
  logins: ['list', 'reveal', 'copy', 'save', 'remove'],
  jobs: ['list', 'cancel'],
} as const satisfies { [G in keyof Rpc]: readonly (keyof Rpc[G])[] };

export const RPC_CHANNEL = 'nova:rpc';

export interface EventMap {
  snapshot: AppSnapshot;
  jobs: JobInfo[];
  toast: Toast;
  connections: Connections;
  navigate: { name: string; params?: Record<string, string> };
}

export const EVENT_CHANNELS: { [K in keyof EventMap]: string } = {
  snapshot: 'nova:evt:snapshot',
  jobs: 'nova:evt:jobs',
  toast: 'nova:evt:toast',
  connections: 'nova:evt:connections',
  navigate: 'nova:evt:navigate',
};

export type NovaApi = Rpc & { on: { [K in keyof EventMap]: (cb: (payload: EventMap[K]) => void) => () => void } };
