// Typed RPC surface exposed to the renderer through the preload bridge.
import { app, ipcMain, shell, type BrowserWindow } from 'electron';
import { cleanWeek } from '@shared/schedule';
import { RPC_CHANNEL, RPC_METHODS, type Rpc } from '@shared/api';
import { chatGptModels } from './agent/chatgpt';
import { claudeModels } from './agent/claude';
import { closeWindow } from './browser/browser';
import { jobs } from './jobs';
import * as logins from './logins';
import * as apply from './services/apply';
import { check, connections, openLinkedIn, signOutLinkedIn } from './services/connections';
import { clearToken, connect } from './services/apify';
import { chooseResume } from './services/resume';
import { addLink, search } from './services/search';
import { opening, patchOpening, store } from './store';
import { clamp, errorMessage, nowIso } from './util';

export const TITLEBAR = {
  light: { color: '#F6F6FB', symbolColor: '#2B2D42' },
  dark: { color: '#101120', symbolColor: '#E6E7F5' },
};

const strings = (v: string[]): string[] => [...new Set(v.map((s) => s.trim()).filter(Boolean))];

export function registerIpc(getMain: () => BrowserWindow | null): void {
  const handlers: Rpc = {
    app: {
      snapshot: async () => store.snapshot(),
      info: async () => ({ version: app.getVersion(), dataDir: store.dataDir() }),
      openDataFolder: async () => void (await shell.openPath(store.dataDir())),
      resetData: async () => {
        jobs.cancelAll();
        for (const o of store.data.openings) closeWindow(`apply:${o.id}`);
        logins.clearAll();
        clearToken();
        void check('apify');
        store.reset();
      },
      setTitleBarTheme: async (theme) => {
        const win = getMain();
        if (win && process.platform === 'win32') win.setTitleBarOverlay({ ...TITLEBAR[theme], height: 48 });
        win?.setBackgroundColor(TITLEBAR[theme].color);
      },
      finishOnboarding: async () => store.mutate((d) => void (d.onboarded = true)),
    },
    connections: {
      status: async () => connections(),
      check: (which) => check(which),
      setApify: async (token) => {
        if (token === null) clearToken();
        else await connect(String(token));
        await check('apify');
      },
      models: async () => ({ claude: claudeModels(), chatgpt: chatGptModels() }),
      openLinkedIn,
      signOutLinkedIn,
    },
    settings: {
      update: async (patch) => {
        const before = { ...store.data.settings.enabled };
        const { claudeModel: model, chatgptModel: gpt } = store.data.settings;
        store.mutate((d) => {
          d.settings = { ...d.settings, ...patch, enabled: { ...d.settings.enabled, ...patch.enabled }, tasks: { ...d.settings.tasks, ...patch.tasks } };
        });
        const { enabled, claudeModel, chatgptModel } = store.data.settings;
        if (enabled.claude !== before.claude || claudeModel !== model) void check('claude');
        if (enabled.chatgpt !== before.chatgpt || chatgptModel !== gpt) void check('chatgpt');
      },
    },
    prefs: {
      update: async (patch) => {
        const clean = { ...patch };
        if (clean.titles) clean.titles = strings(clean.titles);
        if (clean.locations) clean.locations = strings(clean.locations);
        if (clean.skipCompanies) clean.skipCompanies = strings(clean.skipCompanies);
        if (clean.minFit !== undefined) clean.minFit = clamp(Math.round(clean.minFit), 0, 100);
        if (clean.dailyLimit !== undefined) clean.dailyLimit = clamp(Math.round(clean.dailyLimit), 1, 30);
        if (clean.readLimit !== undefined) clean.readLimit = clamp(Math.round(clean.readLimit), 10, 100);
        if (clean.yearsMin !== undefined || clean.yearsMax !== undefined) {
          const year = (n: number): number => clamp(Math.round(Number(n)) || 0, 0, 50);
          const min = year(clean.yearsMin ?? store.data.prefs.yearsMin);
          const max = year(clean.yearsMax ?? store.data.prefs.yearsMax);
          if (max && min > max) throw new Error('The lowest number of years is above the highest.');
          Object.assign(clean, { yearsMin: min, yearsMax: max });
        }
        if (clean.schedule) clean.schedule = cleanWeek(clean.schedule);
        store.mutate((d) => {
          Object.assign(d.prefs, clean);
          // Adding a time that has already passed today means from tomorrow on, not right now.
          if (clean.schedule || clean.scheduleOn !== undefined) d.lastSlot = nowIso();
        });
      },
    },
    resume: {
      choose: () => chooseResume(getMain()),
      update: async (patch) => store.mutate((d) => void (d.resume && Object.assign(d.resume.doc, patch))),
      toggleSkill: async (skill) =>
        store.mutate((d) => {
          if (!d.resume) return;
          const m = d.resume.mutedSkills;
          d.resume.mutedSkills = m.includes(skill) ? m.filter((s) => s !== skill) : [...m, skill];
        }),
      saveAnswers: async (answers) => store.mutate((d) => void (d.answers = answers)),
    },
    openings: {
      search: () => new Promise((resolve, reject) => {
        // Report setup problems straight away, but don't hold the call open for the whole search.
        search().then(resolve, reject);
        setTimeout(resolve, 1500);
      }),
      addLink,
      approve: apply.approve,
      reject: async (id) => apply.reject(id),
      restore: async (id) => apply.restore(id),
      openPosting: async (id) => {
        const { url } = opening(id);
        if (/^https?:\/\//i.test(url)) await shell.openExternal(url);
      },
    },
    application: {
      setField: async (id, fieldId, value, remember) => apply.setField(id, fieldId, String(value), remember),
      toggleChange: async (id, changeId) => apply.toggleChange(id, changeId),
      setLetter: async (id, text, kind) => apply.setLetter(id, text, kind),
      previewResume: apply.previewResume,
      approvePage: apply.approvePage,
      showBrowser: apply.showBrowser,
      resume: apply.resume,
      signIn: async (id, username, password) => apply.signIn(id, String(username), String(password)),
      confirmSent: async (id, sent) => apply.confirmSent(id, sent),
      setStage: async (id, stage) => patchOpening(id, (o) => void (o.application && (o.application.stage = stage))),
      draftFollowUp: apply.draftFollowUp,
      practice: apply.practice,
    },
    logins: {
      list: async () => logins.list(),
      reveal: async (id) => logins.password(id),
      copy: async (id) => logins.copy(id),
      save: async ({ id, site, username, password }) => void logins.save({ id, site: String(site), username: String(username), password: String(password) }),
      remove: async (id) => logins.remove(id),
    },
    jobs: { list: async () => jobs.list(), cancel: async (id) => jobs.cancel(id) },
  };

  ipcMain.handle(RPC_CHANNEL, async (event, method: string, args: unknown[]) => {
    // Only Nova's own window may call in, never a job site.
    if (event.sender !== getMain()?.webContents) return { ok: false, error: 'Not allowed.' };
    const [group, name] = String(method).split('.');
    const allowed = (RPC_METHODS as unknown as Record<string, readonly string[]>)[group]?.includes(name);
    const fn = allowed ? (handlers as unknown as Record<string, Record<string, (...a: unknown[]) => unknown>>)[group][name] : undefined;
    if (!fn) return { ok: false, error: `Unknown method ${method}` };
    try {
      return { ok: true, value: await fn(...(Array.isArray(args) ? args : [])) };
    } catch (error) {
      return { ok: false, error: errorMessage(error) };
    }
  });
}
