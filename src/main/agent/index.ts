import type { Provider, TaskKind } from '@shared/types';
import type { Job } from '../jobs';
import { store } from '../store';
import { runChatGpt } from './chatgpt';
import { runClaude } from './claude';

/** The provider chosen for this kind of work, or the other one if the chosen one is off. */
export function providerFor(task: TaskKind): Provider {
  const { enabled, tasks } = store.data.settings;
  if (enabled[tasks[task]]) return tasks[task];
  const other = (['claude', 'chatgpt'] as const).find((p) => enabled[p]);
  if (!other) throw new Error('Connect Claude or ChatGPT in Settings first.');
  return other;
}

/** Test hook: scripts/e2e.cjs supplies canned replies so the form engine can be tested without an AI. */
type Fake = (task: TaskKind, prompt: string) => unknown;
const fake = (): Fake | undefined => (process.env.NOVA_E2E ? (globalThis as { __novaFakeAi?: Fake }).__novaFakeAi : undefined);

export async function ask<T>(task: TaskKind, job: Job, prompt: { system: string; user: string; schema: object }): Promise<T> {
  const canned = fake();
  if (canned) return canned(task, prompt.user) as T;
  const run = providerFor(task) === 'claude' ? runClaude : runChatGpt;
  return (await run(prompt.system, prompt.user, prompt.schema, job.controller)) as T;
}
