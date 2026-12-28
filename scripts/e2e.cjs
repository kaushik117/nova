// Runs every scenario in its own app instance with its own throwaway profile, three at a time (NOVA_E2E_JOBS changes that).
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const electron = require('electron');

const only = process.argv.slice(2);
const names = only.length ? only : ['easy', 'portal', 'stops', 'login', 'quiet', 'strict', 'account', 'signin', 'manual', 'schedule', 'apify', 'code'];
const out = process.env.NOVA_E2E_OUT || fs.mkdtempSync(path.join(os.tmpdir(), 'nova-e2e-'));
const env = { ...process.env };
delete env.ELECTRON_RUN_AS_NODE;
let failed = 0;
const run = (name) =>
  new Promise((done) => {
    fs.rmSync(path.join(out, `profile-${name}`), { recursive: true, force: true });
    const child = spawn(electron, [path.join(__dirname, '..', 'tests', 'scenario.cjs'), name, out], { env });
    let text = '';
    child.stdout.on('data', (b) => (text += b));
    child.stderr.on('data', (b) => (text += b));
    child.on('close', (code) => {
      if (code) failed++;
      console.log(text.split('\n').filter((l) => l.trim() && !/^\[\d+:/.test(l)).join('\n') || `exit ${code}: ${name}`);
      done();
    });
  });
const queue = [...names];
Promise.all(Array.from({ length: Number(process.env.NOVA_E2E_JOBS) || 3 }).map(async () => { while (queue.length) await run(queue.shift()); })).then(() => {
  console.log(failed ? `${failed} failed. Output in ${out}` : `All ${names.length} scenarios passed.`);
  process.exit(failed ? 1 : 0);
});
