// Claude, through the Claude Agent SDK and the user's Claude Code sign-in.
import { app } from 'electron';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { query, type Options, type SDKResultMessage } from '@anthropic-ai/claude-agent-sdk';
import { FALLBACK_MODELS } from '@shared/constants';
import type { ConnectionStatus, ModelOption } from '@shared/types';
import { store } from '../store';
import { errorMessage, truncate } from '../util';

export function workspaceDir(): string {
  const dir = path.join(app.getPath('userData'), 'agent-workspace');
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

/** The SDK ships Claude Code as a native binary; in a packaged app it lives in app.asar.unpacked. */
function executable(): string | undefined {
  const custom = store.data.settings.claudePath.trim();
  if (custom) return custom;
  try {
    const require = createRequire(import.meta.url);
    const pkg = require.resolve(`@anthropic-ai/claude-agent-sdk-${process.platform}-${process.arch}/package.json`);
    const bin = path.join(path.dirname(pkg), process.platform === 'win32' ? 'claude.exe' : 'claude');
    const unpacked = bin.replace(`app.asar${path.sep}`, `app.asar.unpacked${path.sep}`);
    if (fs.existsSync(unpacked)) return unpacked;
  } catch {
    // Fall back to the SDK's own resolution.
  }
  return undefined;
}

// Job pages are untrusted text, so the model gets no tools at all: it can only return data.
function options(system: string, schema: object | undefined, controller: AbortController): Options {
  const env: Record<string, string | undefined> = { ...process.env, CLAUDE_AGENT_SDK_CLIENT_APP: `nova-job-agent/${app.getVersion()}` };
  delete env.ELECTRON_RUN_AS_NODE;
  const exe = executable();
  return {
    cwd: workspaceDir(),
    model: store.data.settings.claudeModel,
    systemPrompt: system,
    tools: [],
    allowedTools: [],
    settingSources: [],
    strictMcpConfig: true,
    permissionMode: 'dontAsk',
    persistSession: false,
    maxTurns: 6,
    abortController: controller,
    env,
    ...(exe ? { pathToClaudeCodeExecutable: exe } : {}),
    ...(schema ? { outputFormat: { type: 'json_schema' as const, schema: schema as Record<string, unknown> } } : {}),
  };
}

function friendly(raw: string): Error {
  if (/not logged in|run \/login|invalid api key|authentication|oauth token/i.test(raw)) {
    return new Error('Claude is not signed in. Open a terminal, run `claude`, use /login, then test the connection in Settings.');
  }
  if (/usage limit|rate.?limit|429|quota/i.test(raw)) return new Error('You have reached your Claude usage limit. Try again later, or switch this work to ChatGPT in Settings.');
  if (/model.{0,40}(not found|not available|does not exist|invalid)/i.test(raw)) return new Error('That Claude model is not available on your plan. Choose another in Settings.');
  return new Error(truncate(raw || 'Claude stopped unexpectedly.', 300));
}

let models: ModelOption[] = FALLBACK_MODELS;
export const claudeModels = (): ModelOption[] => models;

export async function runClaude(system: string, prompt: string, schema: object, controller: AbortController): Promise<unknown> {
  let result: SDKResultMessage | undefined;
  try {
    for await (const m of query({ prompt, options: options(system, schema, controller) })) if (m.type === 'result') result = m;
  } catch (error) {
    if (controller.signal.aborted) throw new Error('Cancelled');
    throw friendly(errorMessage(error));
  }
  if (controller.signal.aborted) throw new Error('Cancelled');
  if (!result) throw friendly('Claude finished without a result.');
  if (result.subtype !== 'success' || result.is_error) throw friendly(result.subtype === 'success' ? result.result : result.errors.join('; '));
  if (result.structured_output) return result.structured_output;
  return JSON.parse(result.result);
}

export async function checkClaude(): Promise<ConnectionStatus> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 90_000);
  try {
    const q = query({ prompt: 'Reply with the single word: ready', options: { ...options('Reply with exactly one word.', undefined, controller), maxTurns: 1 } });
    let account: Promise<{ email?: string; subscriptionType?: string }> | undefined;
    let list: Promise<{ value: string; displayName: string; resolvedModel?: string }[]> | undefined;
    let result: SDKResultMessage | undefined;
    for await (const m of q) {
      account ??= q.accountInfo().catch(() => ({}));
      list ??= q.supportedModels().catch(() => []);
      if (m.type === 'result') result = m;
    }
    if (!result || result.subtype !== 'success' || result.is_error) {
      throw friendly(result ? (result.subtype === 'success' ? result.result : result.errors.join('; ')) : 'No response from Claude.');
    }
    const found = ((await list) ?? []).filter((m) => m.value !== 'default');
    if (found.length) models = found.map(({ value, displayName, resolvedModel }) => ({ value, displayName, resolvedModel }));
    const who = (await account) ?? {};
    return { state: 'connected', detail: [who.email, who.subscriptionType && `${who.subscriptionType} plan`].filter(Boolean).join(', ') || 'Signed in' };
  } catch (error) {
    return { state: 'error', error: controller.signal.aborted ? 'Timed out while contacting Claude.' : friendly(errorMessage(error)).message };
  } finally {
    clearTimeout(timer);
  }
}
