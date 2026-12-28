import { create } from 'zustand';
import type { AppSnapshot, Connections, JobInfo, Opening, Toast } from '@shared/types';
import { api, errorText } from './api';

export type Route =
  | { name: 'matches'; id?: string }
  | { name: 'applications' }
  | { name: 'review'; id: string }
  | { name: 'activity' }
  | { name: 'resume' }
  | { name: 'preferences' }
  | { name: 'settings' };

interface AppState {
  ready: boolean;
  snapshot: AppSnapshot | null;
  jobs: JobInfo[];
  connections: Connections;
  route: Route;
  toasts: Toast[];
  navigate: (route: Route) => void;
  pushToast: (toast: Omit<Toast, 'id'> & { id?: string }) => void;
  dismissToast: (id: string) => void;
}

export const useApp = create<AppState>()((set) => ({
  ready: false,
  snapshot: null,
  jobs: [],
  connections: { apify: { state: 'unknown' }, linkedin: { state: 'unknown' }, claude: { state: 'unknown' }, chatgpt: { state: 'unknown' } },
  route: { name: 'matches' },
  toasts: [],
  navigate: (route) => set({ route }),
  pushToast: (toast) => set((s) => ({ toasts: [...s.toasts.slice(-3), { ...toast, id: toast.id ?? Math.random().toString(36).slice(2) }] })),
  dismissToast: (id) => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),
}));

/** Pages only render once the snapshot has loaded. */
export const useSnapshot = (): AppSnapshot => useApp((s) => s.snapshot) as AppSnapshot;

export function toastInfo(title: string, body?: string): void {
  useApp.getState().pushToast({ kind: 'info', title, body });
}

/** Run an API call, surfacing failures as a toast. */
export async function attempt<T>(title: string, fn: () => Promise<T>): Promise<T | undefined> {
  try {
    return await fn();
  } catch (error) {
    useApp.getState().pushToast({ kind: 'error', title, body: errorText(error) });
    return undefined;
  }
}

export const IN_PROGRESS = new Set<Opening['status']>(['preparing', 'ready', 'working', 'needs_you', 'unconfirmed', 'error']);
export const NEEDS_USER = new Set<Opening['status']>(['ready', 'needs_you', 'unconfirmed']);
export const isNew = (o: Opening, minFit: number): boolean => o.status === 'new' && o.fit >= minFit;

let booted = false;

export async function bootstrap(): Promise<void> {
  if (booted) return;
  booted = true;
  api.on.snapshot((snapshot) => useApp.setState({ snapshot }));
  api.on.jobs((jobs) => useApp.setState({ jobs }));
  api.on.connections((connections) => useApp.setState({ connections }));
  api.on.toast((toast) => useApp.getState().pushToast(toast));
  api.on.navigate((r) => useApp.setState({ route: { name: r.name, ...r.params } as Route }));
  const [snapshot, jobs, connections] = await Promise.all([api.app.snapshot(), api.jobs.list(), api.connections.status()]);
  useApp.setState({ snapshot, jobs, connections, ready: true });
}
