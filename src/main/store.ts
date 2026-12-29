// Single-file JSON persistence with atomic writes, a daily backup and crash recovery.
import { app } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import { DATA_VERSION, defaultData } from '@shared/constants';
import { cleanWeek } from '@shared/schedule';
import type { AppData, AppSnapshot, Opening } from '@shared/types';
import { nowIso, uid } from './util';

function normalize(raw: Partial<AppData>): AppData {
  const base = defaultData();
  const data: AppData = {
    ...base,
    ...raw,
    prefs: { ...base.prefs, ...raw.prefs },
    settings: {
      ...base.settings,
      ...raw.settings,
      enabled: { ...base.settings.enabled, ...raw.settings?.enabled },
      tasks: { ...base.settings.tasks, ...raw.settings?.tasks },
    },
    version: DATA_VERSION,
  };
  data.prefs.schedule = cleanWeek(data.prefs.schedule);
  // Earlier versions had only “once a day” and “every 4 hours”.
  const old = (raw.prefs as { frequency?: string } | undefined)?.frequency;
  if (old && !raw.prefs?.schedule) {
    data.prefs.scheduleOn = old !== 'manual';
    if (old !== 'manual') data.prefs.schedule = data.prefs.schedule.map(() => (old === 'daily' ? ['09:00'] : ['09:00', '13:00', '17:00']));
  }
  delete (data.prefs as { frequency?: string }).frequency;
  for (const r of data.searches) if (r.status === 'running') Object.assign(r, { status: 'stopped', error: 'Nova was closed during this search.' });
  for (const o of data.openings) {
    if (o.status === 'preparing') {
      o.status = 'new';
      o.application = undefined;
    } else if (o.status === 'working' && o.application) {
      // Nova may have pressed the site's submit button just before closing. Never assume either way.
      const last = o.application.pages.at(-1);
      if (last?.action?.kind === 'submit') o.status = 'unconfirmed';
      else {
        o.status = 'needs_you';
        o.application.blocker = 'Nova closed while filling in this form. Continue to open it again.';
      }
    }
  }
  return data;
}

class Store {
  data: AppData = defaultData();
  private file = '';
  private timer: NodeJS.Timeout | null = null;
  private listeners = new Set<() => void>();

  init(): void {
    fs.mkdirSync(this.dataDir(), { recursive: true });
    this.file = path.join(this.dataDir(), 'nova.json');
    for (const candidate of [this.file, `${this.file}.bak`]) {
      try {
        if (!fs.existsSync(candidate)) continue;
        this.data = normalize(JSON.parse(fs.readFileSync(candidate, 'utf8')) as Partial<AppData>);
        return;
      } catch (error) {
        console.error(`[store] failed to read ${candidate}`, error);
      }
    }
  }

  dataDir(): string {
    return path.join(app.getPath('userData'), 'data');
  }

  mutate<T>(fn: (data: AppData) => T): T {
    const result = fn(this.data);
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => this.saveNow(), 400);
    for (const l of this.listeners) l();
    return result;
  }

  onChange(listener: () => void): void {
    this.listeners.add(listener);
  }

  saveNow(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    if (!this.file) return;
    try {
      const tmp = `${this.file}.tmp`;
      const bak = `${this.file}.bak`;
      fs.writeFileSync(tmp, JSON.stringify(this.data), 'utf8');
      if (fs.existsSync(this.file) && (!fs.existsSync(bak) || Date.now() - fs.statSync(bak).mtimeMs > 20 * 3600_000)) fs.copyFileSync(this.file, bak);
      fs.renameSync(tmp, this.file);
    } catch (error) {
      console.error('[store] save failed', error);
    }
  }

  snapshot(): AppSnapshot {
    const { seen: _seen, queue, swept: _swept, apifySwept: _apify, ...rest } = this.data;
    return { ...rest, waiting: queue.length };
  }

  reset(): void {
    this.mutate(() => {
      this.data = { ...defaultData(), settings: this.data.settings };
    });
    this.saveNow();
  }
}

export const store = new Store();

export function log(text: string): void {
  store.mutate((d) => {
    d.log.unshift({ id: uid('log_'), at: nowIso(), text });
    d.log.length = Math.min(d.log.length, 500);
  });
}

export function opening(id: string): Opening {
  const o = store.data.openings.find((x) => x.id === id);
  if (!o) throw new Error('That opening is no longer in the list.');
  return o;
}

export function patchOpening(id: string, patch: Partial<Opening> | ((o: Opening) => void)): void {
  store.mutate((d) => {
    const o = d.openings.find((x) => x.id === id);
    if (!o) return;
    if (typeof patch === 'function') patch(o);
    else Object.assign(o, patch);
  });
}
