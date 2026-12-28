// ChatGPT, through the Codex CLI and the user's "Sign in with ChatGPT" session.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { ConnectionStatus, ModelOption } from '@shared/types';
import { store } from '../store';
import { errorMessage, truncate, uid } from '../util';
import { workspaceDir } from './claude';

// Job pages are untrusted text, so Codex runs without the user's own setup and with every tool switched off.
const TOOLS = [
  'shell_tool', 'unified_exec', 'code_mode_host', 'view_image', 'image_generation', 'browser_use', 'browser_use_external', 'in_app_browser', 'computer_use',
  'apps', 'plugins', 'remote_plugin', 'hooks', 'goals', 'sleep_tool', 'tool_suggest', 'skill_mcp_dependency_install',
];

const TOO_OLD = 'Your Codex is too old. Run `npm install -g @openai/codex@latest` in a terminal, then connect again.';
const NOT_FOUND = 'Codex was not found. Install it with `npm install -g @openai/codex@latest`, run `codex login`, then connect again.';

/** npm installs a .cmd shim, which can't be spawned without a shell, so find the real program behind it. */
function command(): { file: string; pre: string[] } {
  const custom = store.data.settings.codexPath.trim();
  const names = process.platform === 'win32' ? ['codex.exe', 'codex.cmd'] : ['codex'];
  const dirs = (process.env.PATH ?? process.env.Path ?? '').split(path.delimiter);
  if (process.env.APPDATA) dirs.push(path.join(process.env.APPDATA, 'npm'));
  const found = custom || dirs.flatMap((d) => names.map((n) => path.join(d, n))).find((f) => fs.existsSync(f));
  if (!found) throw new Error(NOT_FOUND);
  if (!/\.(cmd|js)$/i.test(found)) return { file: found, pre: [] };
  const script = found.endsWith('.js') ? found : path.join(path.dirname(found), 'node_modules', '@openai', 'codex', 'bin', 'codex.js');
  if (!fs.existsSync(script)) throw new Error(NOT_FOUND);
  // Electron doubles as Node here, so a separate Node install isn't needed.
  return { file: process.execPath, pre: [script] };
}

function run(args: string[], input: string, signal: AbortSignal): Promise<{ code: number | null; out: string }> {
  const { file, pre } = command();
  return new Promise((resolve, reject) => {
    const child = spawn(file, [...pre, ...args], { cwd: workspaceDir(), windowsHide: true, env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' } });
    let out = '';
    const add = (b: Buffer): void => void (out = (out + b.toString('utf8')).slice(-20_000));
    child.stdout.on('data', add);
    child.stderr.on('data', add);
    child.on('error', reject);
    child.on('close', (code) => resolve({ code, out }));
    signal.addEventListener('abort', () => child.kill(), { once: true });
    child.stdin.on('error', () => undefined);
    child.stdin.end(input);
  });
}

/** Codex keeps a list of the models this account can use. Empty if it hasn't fetched one yet. */
export function chatGptModels(): ModelOption[] {
  try {
    const file = path.join(process.env.CODEX_HOME ?? path.join(os.homedir(), '.codex'), 'models_cache.json');
    const { models } = JSON.parse(fs.readFileSync(file, 'utf8')) as { models?: { slug: string; display_name?: string; visibility?: string }[] };
    return (models ?? []).filter((m) => m.visibility === 'list').map((m) => ({ value: m.slug, displayName: m.display_name ?? m.slug }));
  } catch {
    return [];
  }
}

const BAD_MODEL = 'Your ChatGPT plan cannot use this model. Choose another in Settings.';

function friendly(raw: string): Error {
  if (/not logged in|401|unauthorized|codex login/i.test(raw)) return new Error('ChatGPT is not signed in. Install Codex, run `codex login` in a terminal, then connect again.');
  if (/usage limit|rate.?limit|429|quota/i.test(raw)) return new Error('You have reached your ChatGPT usage limit. Try again later, or switch this work to Claude in Settings.');
  if (/requires a newer version of codex|upgrade to the latest|unexpected argument|unknown feature/i.test(raw)) return new Error(TOO_OLD);
  if (/model_not_found|model is not supported|model.{0,40}does not exist/i.test(raw)) return new Error(BAD_MODEL);
  const line = raw.split('\n').filter((l) => /error/i.test(l)).at(-1) ?? raw.trim().split('\n').at(-1);
  return new Error(truncate(line || 'ChatGPT stopped unexpectedly.', 300));
}

export async function runChatGpt(system: string, prompt: string, schema: object, controller: AbortController): Promise<unknown> {
  const base = path.join(os.tmpdir(), uid('nova-'));
  const schemaFile = `${base}.schema.json`;
  const outFile = `${base}.out.json`;
  try {
    fs.writeFileSync(schemaFile, JSON.stringify(schema));
    const model = store.data.settings.chatgptModel.trim();
    const args = [
      'exec', '--skip-git-repo-check', '--sandbox', 'read-only', '--color', 'never', '--ephemeral', '--ignore-user-config', '--ignore-rules',
      '--no-subagents', '--web-search', 'disabled', ...TOOLS.flatMap((t) => ['--disable', t]),
      '--output-schema', schemaFile, '--output-last-message', outFile, ...(model ? ['--model', model] : []), '-',
    ];
    const { code, out } = await run(args, `${system}\n\n${prompt}`, controller.signal);
    if (controller.signal.aborted) throw new Error('Cancelled');
    if (code !== 0 || !fs.existsSync(outFile)) throw friendly(out);
    return JSON.parse(fs.readFileSync(outFile, 'utf8'));
  } finally {
    fs.rmSync(schemaFile, { force: true });
    fs.rmSync(outFile, { force: true });
  }
}

export async function checkChatGpt(): Promise<ConnectionStatus> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 90_000);
  try {
    const login = await run(['login', 'status'], '', controller.signal);
    if (!/logged in/i.test(login.out) || /not logged in/i.test(login.out)) return { state: 'error', error: friendly('not logged in').message };
    const schema = { type: 'object', additionalProperties: false, required: ['ok'], properties: { ok: { type: 'boolean' } } };
    const ping = (): Promise<unknown> => runChatGpt('You are a connectivity check.', 'Return ok = true.', schema, controller);
    try {
      await ping();
    } catch (error) {
      // Codex's own default can be a model this account no longer has. Use one it does have, in Nova only.
      const usable = chatGptModels()[0];
      if (errorMessage(error) !== BAD_MODEL || !usable || usable.value === store.data.settings.chatgptModel) throw error;
      store.mutate((d) => void (d.settings.chatgptModel = usable.value));
      await ping();
    }
    return { state: 'connected', detail: /chatgpt/i.test(login.out) ? 'Signed in with ChatGPT' : 'Signed in with an API key' };
  } catch (error) {
    return { state: 'error', error: controller.signal.aborted ? 'Timed out while contacting ChatGPT.' : errorMessage(error) };
  } finally {
    clearTimeout(timer);
  }
}
