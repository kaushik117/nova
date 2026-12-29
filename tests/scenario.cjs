// Runs one scenario inside the real built app: electron tests/scenario.cjs <name> <outDir>
const { app, BrowserWindow } = require('electron');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { start } = require('./sites.cjs');

const [name, out] = process.argv.slice(-2);
const profile = path.join(out, `profile-${name}`);
fs.mkdirSync(path.join(profile, 'data'), { recursive: true });

const doc = {
  name: 'Asha Rao', headline: 'Senior Software Engineer', email: 'asha.rao@example.com', phone: '+91 00000 00000', city: 'Pune, India', links: [],
  summary: 'Software engineer with 8 years of experience in Java.', skills: ['Docker', 'Java', 'Kafka'],
  experience: [{ title: 'Senior Software Engineer', company: 'Sample Finance', period: '2021 to now', location: 'Pune', bullets: ['Cut batch time by 40% using Kafka.', 'Led a team of four.'] }],
  education: [{ degree: 'B.E.', school: 'Sample University', period: '2018' }], extras: [], yearsOfExperience: 8,
};
const answer = (f) => {
  const l = f.label.toLowerCase();
  if (/first/.test(l)) return ['Asha', 'profile'];
  if (/last/.test(l)) return ['Rao', 'profile'];
  if (/full name/.test(l)) return ['Asha Rao', 'profile'];
  if (/email/.test(l)) return ['asha.rao@example.com', 'profile'];
  if (/phone/.test(l)) return ['+91 00000 00000', 'profile'];
  if (/city/.test(l)) return ['Pune, India', 'profile'];
  if (/years/.test(l)) return ['8', 'resume'];
  if (/kafka|led a team/.test(l)) return ['Yes', 'resume'];
  if (/why/.test(l)) return ['I build payment services in Java.', 'nova'];
  if (/how many/.test(l)) return ['4', 'resume'];
  if (/gender/.test(l)) return ['Female', 'nova']; // a guess Nova must throw away
  if (/salary|notice/.test(l)) return ['50', 'nova']; // likewise
  if (/tools you use/.test(l)) return ['Java | Kafka', 'resume'];
  if (/sponsorship/.test(l)) return ['Yes', 'nova']; // likewise
  if (/agree/.test(l)) return ['Yes', 'nova']; // likewise
  return ['', 'unknown'];
};
const prompts = [];
globalThis.__novaFakeAi = (task, prompt) => {
  prompts.push(prompt);
  if (task === 'match') {
    if (/Company: (Vetco|Openco)/.test(prompt)) return { isJob: true, role: 'Java Lead', company: prompt.includes('Vetco') ? 'Vetco' : 'Openco', place: 'Mumbai', mode: 'Hybrid', jobType: 'Full time', pay: '', posted: 'today', yearsMin: prompt.includes('Vetco') ? 22 : 8, yearsMax: 0, fit: 91, why: 'Test.', matched: [], gaps: [], checks: [], flag: '' };
    if (prompt.includes('Company: Deskco')) return { isJob: true, role: 'Java Lead', company: 'Deskco', place: 'Mumbai', mode: 'On site', jobType: 'Full time', pay: '', posted: 'today', fit: 95, why: 'Test.', matched: [], gaps: [], checks: [], flag: '' };
    const other = /Company: (Harborly|Bigco \d+)\nLocation: (\w+)/.exec(prompt);
    if (other) return { isJob: true, role: 'Backend Engineer', company: other[1], place: other[2], mode: 'Hybrid', jobType: 'Full time', pay: '', posted: 'today', fit: other[1] === 'Harborly' ? 90 : 20, why: 'Test.', matched: [], gaps: [], checks: [], flag: '' };
    const easy = /Kitebridge,|Company: Kitebridge/.test(prompt);
    return { isJob: true, role: easy ? 'Backend Engineer' : prompt.includes('Join us') ? (name === 'signin' ? 'Platform Engineer' : 'Engineer') : 'Senior Java Engineer', company: easy ? 'Kitebridge' : prompt.includes('Join us') ? 'Plainco' : 'Tidewise', place: 'Pune', mode: 'Hybrid', jobType: 'Full time', pay: '', posted: 'today', fit: easy ? 88 : 93, why: 'Your Java and Kafka work covers the main needs. Kubernetes is missing.', matched: [{ name: 'Java', proof: '8 years' }, { name: 'Kafka', proof: 'Batch work at Sample Finance' }], gaps: ['Kubernetes'], checks: [{ text: 'Hybrid', ok: true }, { text: 'Salary not listed', ok: false }], flag: '' };
  }
  if (task === 'resume') return { summary: 'Backend engineer with 8 years of experience in Java, focused on payments.', summaryNote: 'Points at payments.', skillsOrder: ['Java', 'Kafka', 'Kubernetes'], bullets: [{ role: 0, bullet: 0, text: 'Cut batch time by 60% using Kafka.', note: 'Inflated' }, { role: 0, bullet: 1, text: 'Led a team of four backend engineers.', note: 'Clearer' }] };
  if (task === 'letter') return { letter: 'Dear hiring team,\n\nLong letter.\n\nAsha Rao', shortLetter: 'Dear hiring team,\n\nShort letter.\n\nAsha Rao' };
  const fields = JSON.parse(/<form>\n([\s\S]*?)\n<\/form>/.exec(prompt)[1]);
  return { answers: fields.map((f) => { const [value, source] = answer(f); return { id: f.id, value, source }; }) };
};

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let win;
const js = (code) => win.webContents.executeJavaScript(code);
const until = async (what, fn, ms = 40000) => {
  const end = Date.now() + ms;
  for (;;) {
    const v = await fn();
    if (v) return v;
    if (Date.now() > end) throw new Error(`Timed out: ${what}. Openings: ${JSON.stringify((await js('window.nova.app.snapshot()')).openings.map((o) => [o.company, o.status, o.error, o.application?.blocker]))}`);
    await wait(150);
  }
};
const openings = async () => (await js('window.nova.app.snapshot()')).openings;
const find = async (company) => (await openings()).find((o) => o.company === company);
const status = (company, s) => until(`${company} → ${s}`, async () => { const o = await find(company); return o && o.status === s && o; });
const click = (label, scope = 'document') => until(`button “${label}”`, () => js(`(() => { const b = [...${scope}.querySelectorAll('button')].find((b) => b.innerText.trim().startsWith(${JSON.stringify(label)}) && !b.disabled); b?.click(); return !!b })()`), 8000);
const nav = (label) => click(label, "document.querySelector('nav')");
const type = async (label, value) => {
  const ok = await js(`(() => { const l = [...document.querySelectorAll('label')].find((l) => l.innerText.startsWith(${JSON.stringify(label)})); const el = l && document.getElementById(l.htmlFor); if (!el) return false; Object.getOwnPropertyDescriptor(el.constructor.prototype, 'value').set.call(el, ${JSON.stringify(value)}); el.dispatchEvent(new Event('input', { bubbles: true })); return true })()`);
  assert(ok, `field ${label}`);
  await wait(300);
};
const pickChip = async (label, option) => {
  assert(await js(`(() => { const g = [...document.querySelectorAll('[role=group]')].find((g) => document.getElementById(g.getAttribute('aria-labelledby'))?.innerText.startsWith(${JSON.stringify(label)})); const b = g && [...g.querySelectorAll('button')].find((b) => b.innerText.trim() === ${JSON.stringify(option)}); b?.click(); return !!b })()`), `${label} = ${option}`);
  await wait(300);
};
const shot = async (n) => { await wait(500); await win.webContents.capturePage(undefined, { stayHidden: true }); await wait(250); const img = await win.webContents.capturePage(undefined, { stayHidden: true }); if (!img.isEmpty()) fs.writeFileSync(path.join(out, `${n}.png`), img.toPNG()); };
const fails = async (code, pattern) => assert.match(await js(`${code}.then(() => 'no error', (e) => e.message)`), pattern);
const field = (o, label) => o.application.pages.at(-1).fields.find((f) => f.label.startsWith(label));
const openReview = async () => { await nav('Applications'); await click('Review application'); };
const addLink = async (site, p) => {
  await js(`window.nova.openings.addLink(${JSON.stringify(site.base + p)})`);
  const o = await status('Plainco', 'new');
  await js(`window.nova.openings.approve(${JSON.stringify(o.id)})`);
  return o;
};

const scenarios = {
  async easy(site) {
    await click('Search LinkedIn');
    await status('Tidewise', 'new');
    await status('Kitebridge', 'new');
    await until('search to finish', async () => !(await js('window.nova.jobs.list()')).some((j) => j.status === 'running'));
    assert.equal((await openings()).filter((o) => o.company !== 'Plainco').length, 2, 'already-applied and skipped companies are left out');
    await shot('matches');
    await until('its card', () => js(`(() => { const b = [...document.querySelectorAll('button')].find((b) => b.innerText.includes('Kitebridge')); b?.click(); return !!b })()`));
    await click('Approve and prepare');
    const o = await status('Kitebridge', 'ready');
    assert.equal(site.sent.length, 0, 'preparing sends nothing');
    const texts = o.application.changes.map((c) => c.text).join('\n');
    assert(!texts.includes('Kubernetes'), 'a skill that is not on the resume is never added');
    assert(!texts.includes('60%'), 'a changed number is dropped');
    assert(texts.includes('backend engineers'), 'an honest rewording is kept');
    await openReview();
    await fails(`window.nova.application.approvePage('${o.id}', 'stale')`, /Something changed/);
    assert.equal(site.sent.length, 0);
    await click('Approve this page');
    await until('page 2', async () => (await find('Kitebridge')).application.pages.length === 2 && (await status('Kitebridge', 'ready')));
    assert.deepEqual(site.sent.map((s) => s.path), ['/log/easy1'], 'only the approved page was sent');
    assert.equal(site.sent[0].data.ph, '+91 00000 00000');
    assert.equal(site.sent[0].data.em, 'asha.rao@example.com');
    assert.equal(site.sent[0].data.cv.name, 'Asha_Rao_Kitebridge_Resume.pdf');
    assert.equal(site.sent[0].data.cv.head, '%PDF-');
    assert.equal(site.sent[0].data.picked, 'Asha_Rao_Kitebridge_Resume.pdf', 'the tailored resume is selected, not a stored one');
    // Two steps with nothing to fill in and the same button are still two steps.
    for (const n of [3, 4]) {
      assert.equal(field(await find('Kitebridge'), 'x'), undefined);
      await click('Approve this page');
      await until(`page ${n}`, async () => { const x = await find('Kitebridge'); return x.status === 'ready' && x.application.pages.length === n; });
    }
    assert.deepEqual((await find('Kitebridge')).application.pages.map((p) => p.title), ['Contact info', 'Work experience', 'Education', 'Additional questions']);
    assert.equal(field(await find('Kitebridge'), 'Notice').value, '', 'Nova never guesses a notice period');
    await shot('review');
    assert(await js(`[...document.querySelectorAll('button')].find((b) => b.innerText.startsWith('Approve and submit')).disabled`), 'submit is locked while an answer is missing');
    await type('Notice period', '60 days');
    await click('Approve and submit');
    await status('Kitebridge', 'submitted');
    assert.deepEqual(site.sent[1], { path: '/log/easy2', data: { yr: '8', np: '60 days', k: 'y' } });
    assert.equal(site.sent.length, 2);
    await nav('Applications');
    await shot('applications');
  },
  async portal(site) {
    await click('Search LinkedIn');
    await status('Tidewise', 'new');
    await until('its card', () => js(`(() => { const b = [...document.querySelectorAll('button')].find((b) => b.innerText.includes('Tidewise')); b?.click(); return !!b })()`));
    await click('Approve and prepare');
    let o = await status('Tidewise', 'ready');
    for (const [label, why] of [['Expected salary', 'salary'], ['I agree', 'consent'], ['Gender', 'gender']]) assert.equal(field(o, label).value === 'No' ? '' : field(o, label).value, '', `Nova never guesses ${why}`);
    assert(!o.application.pages[0].fields.some((f) => /website/i.test(f.label)), 'hidden trap fields are ignored');
    assert.equal(field(o, 'Cover').value, 'Asha_Rao_Tidewise_Cover_Letter.pdf');
    const travel = field(o, 'Are you willing to travel?');
    assert.deepEqual([travel?.kind, travel?.options, travel?.required], ['choice', ['Yes', 'No'], true], 'options named by the question still read as Yes and No');
    const visa = field(o, 'Can you work here');
    assert.deepEqual([visa.kind, visa.options, visa.value], ['choice', ['Yes', 'No', 'Not sure'], ''], 'the real options are offered, and nothing is guessed');
    assert.deepEqual([field(o, 'Tools').kind, field(o, 'Tools').options.length, field(o, 'Tools').value], ['multi', 10, 'Java | Kafka']);
    await openReview();
    await js(`window.nova.application.setField('${o.id}', '${visa.id}', 'No')`);
    await pickChip('Are you willing to travel?', 'No');
    await type('Expected salary', '5000000');
    await pickChip('I agree', 'Yes');
    await click('Cover letter');
    await click('Shorter');
    await click('Resume', "document.querySelector('main section')");
    await shot('resume');
    await click('Form answers');
    await click('Approve and submit');
    // "Yes, I led a team" reveals a new question. Nova must stop and ask again.
    o = await until('the revealed question', async () => { const x = await find('Tidewise'); return x.status === 'ready' && field(x, 'How many people') && x; });
    assert.equal(site.sent.length, 0, 'nothing is sent when the form asks for more');
    assert.equal(field(o, 'Expected salary').value, '5000000', 'earlier answers are kept');
    assert.deepEqual([field(o, 'Expected salary').source, field(o, 'First name').source], ['you', 'profile'], 'and still say where they came from');
    await click('Approve and submit');
    await status('Tidewise', 'submitted');
    const d = site.sent[0].data;
    assert.equal(site.sent.length, 1);
    assert.deepEqual(d.travel, [false, true]);
    assert.deepEqual(d.picks, { wa1: ['No'], et1: ['Java', 'Kafka'] });
    assert.deepEqual([d.first, d.last, d.cityOk, d.city, d.many, d.salary, d.gender, d.agree, d.trap], ['Asha', 'Rao', true, 'Pune, India', '4', '5000000', '', true, '']);
    assert.deepEqual([d.cv.head, d.cover.head, d.cover.name], ['%PDF-', '%PDF-', 'Asha_Rao_Tidewise_Cover_Letter.pdf']);
  },
  async stops(site) {
    // The site changes its button after the user approved it.
    let o = await addLink(site, '/swap');
    await status('Plainco', 'ready');
    await openReview();
    await click('Approve and submit');
    await until('Nova to stop', async () => ['needs_you', 'ready'].includes((await find('Plainco')).status) && (await find('Plainco')).status);
    assert.equal(site.sent.length, 0, 'a button that changed is never pressed');
    await js(`window.nova.openings.reject('${o.id}')`);
    await fails(`window.nova.application.approvePage('${o.id}', 'x')`, /not been prepared/);
  },
  async login(site) {
    const o = await addLinkRaw(site, '/login-first');
    const stuck = await status('Plainco', 'needs_you');
    assert.match(stuck.application.blocker, /sign in/);
    site.signIn();
    await js(`window.nova.application.resume('${o.id}')`);
    await wait(500);
    const again = await status('Plainco', 'needs_you');
    assert.match(again.application.blocker, /sign in/, 'still on the login page, so still waiting');
    const b = BrowserWindow.getAllWindows().find((w) => w !== win && w.webContents.getURL().includes('login-first'));
    await b.webContents.reload();
    await wait(1000);
    await js(`window.nova.application.resume('${o.id}')`);
    await status('Plainco', 'ready');
    await openReview();
    await click('Approve and submit');
    await status('Plainco', 'submitted');
    assert.equal(site.sent.length, 1);
  },
  // No login saved: Nova proposes an account, creates it only when approved, and carries on to the job.
  async account(site) {
    await js(`window.nova.openings.approve('job_seed')`);
    let o = await status('Plainco', 'ready');
    let page = o.application.pages.at(-1);
    assert.deepEqual([page.auth.mode, page.auth.origin, page.action.label], ['signup', site.base, 'Create Account']);
    assert.equal(site.sent.length, 0, 'no account before approval');
    assert.equal(field(o, 'Email').value, doc.email);
    assert.equal(field(o, 'I agree').value, '', 'terms are left to the user');
    assert.deepEqual(await js('window.nova.logins.list()'), [], 'an unused login is not listed');
    await openReview();
    await pickChip('I agree', 'Yes');
    await click('', `{ querySelectorAll: () => document.querySelectorAll('[aria-label="Show password"]') }`);
    await wait(300);
    const shown = await js(`document.querySelector('[data-testid=secret]').innerText`);
    await shot('account');
    await click('Approve and create account');
    o = await until('the application form', async () => { const x = await find('Plainco'); return x.status === 'ready' && field(x, 'Full name') && x; });
    assert.deepEqual(site.sent.map((s) => s.path), ['/member/account']);
    const made = site.sent[0].data;
    assert.deepEqual([made.u, made.t, made.v], [doc.email, true, made.w]);
    assert.equal(made.w, shown, 'the password shown is the one used');
    assert.equal(made.w.length, 12, 'fits the site’s limit');
    for (const r of [/[a-z]/, /[A-Z]/, /\d/, /[^\w]/]) assert.match(made.w, r);
    const [login] = await js('window.nova.logins.list()');
    assert.deepEqual([login.username, login.state, login.password], [doc.email, 'saved', undefined]);
    assert.equal(await js(`window.nova.logins.reveal('${login.id}')`), made.w);
    await click('Approve and submit');
    await status('Plainco', 'submitted');
    // The password must be nowhere but in the encrypted file.
    await wait(800);
    const dir = path.join(profile, 'data');
    for (const f of fs.readdirSync(dir).filter((f) => fs.statSync(path.join(dir, f)).isFile())) assert(!fs.readFileSync(path.join(dir, f)).includes(made.w), `${f} holds no readable password`);
    assert(!fs.readFileSync(path.join(dir, 'logins.bin')).includes(doc.email), 'usernames are encrypted too');
    assert(!JSON.stringify(await js('window.nova.app.snapshot()')).includes(made.w), 'not in the snapshot');
    assert(!prompts.some((p) => p.includes(made.w) || /"label":"[^"]*password/i.test(p)), 'the AI never sees passwords or password fields');
    await nav('Settings');
    await until('the login list', () => js(`!!document.querySelector('[data-testid=secret]')`));
    await js(`document.querySelector('[data-testid=secret]').scrollIntoView({ block: 'center' })`);
    await shot('logins');
    await js(`window.nova.app.resetData()`);
    assert(!fs.existsSync(path.join(dir, 'logins.bin')), 'deleting everything deletes logins');
  },
  // A saved login signs in by itself, once, and only on its own site.
  async signin(site) {
    const other = await start();
    site.accounts.set(doc.email, 'Right-Pass1');
    other.accounts.set(doc.email, 'Right-Pass1');
    const save = (password) => js(`window.nova.logins.save({ site: '${site.base}/member/login', username: '${doc.email}', password: '${password}' })`);
    await fails(`window.nova.logins.save({ site: 'http://example.com', username: 'a', password: 'b' })`, /https/);
    await fails(`window.nova.logins.save({ site: 'https://www.linkedin.com', username: 'a', password: 'b' })`, /company job sites/);
    await save('Wrong-Pass1');
    await js(`window.nova.openings.approve('job_seed')`);
    let o = await status('Plainco', 'needs_you');
    assert.match(o.application.blocker, /Wrong email or password/);
    assert.equal(site.sent.length, 1, 'one attempt only');
    await nav('Applications');
    await click('Nova needs your help');
    await click('Enter my login');
    await wait(300);
    await shot('enter-login');
    await type('Password', 'Right-Pass1');
    await click('Save and sign in');
    o = await status('Plainco', 'ready');
    assert(field(o, 'Full name'), 'signed in and back at the job');
    assert.deepEqual(site.sent.map((s) => s.data.w), ['Wrong-Pass1', 'Right-Pass1']);
    assert.equal((await js('window.nova.logins.list()')).length, 1, 'one login per site');
    // Same page on another address: the saved login must stay out of it.
    await js(`window.nova.openings.addLink('${other.base}/member/job')`);
    const twin = await until('the look-alike', async () => (await openings()).find((x) => x.url.startsWith(other.base)));
    await js(`window.nova.openings.approve('${twin.id}')`);
    const t = await until('its sign-up page', async () => { const x = (await openings()).find((y) => y.id === twin.id); return ['ready', 'needs_you'].includes(x.status) && x; });
    assert.equal(t.application.pages.at(-1).auth.mode, 'signup');
    assert.equal(other.sent.length, 0, 'nothing typed on the other site');
    // Switched off, Nova goes back to handing over every login.
    await js(`window.nova.openings.reject('${twin.id}')`);
    await js(`window.nova.openings.restore('${twin.id}')`);
    await js(`window.nova.settings.update({ companyAccounts: false })`);
    await js(`window.nova.openings.approve('${twin.id}')`);
    await until('the handover', async () => (await openings()).find((y) => y.id === twin.id).status === 'needs_you');
    assert.equal(other.sent.length, 0);
  },
  // A time missed earlier today runs once by itself, and covers every page of the last 7 days.
  async schedule(site) {
    const idle = () => until('the search to end', async () => !(await js('window.nova.jobs.list()')).some((j) => j.status === 'running'));
    await status('Tidewise', 'new');
    await idle();
    let s = await js('window.nova.app.snapshot()');
    assert.deepEqual(s.openings.map((o) => o.company).sort(), ['Kitebridge', 'Tidewise'], 'skipped, applied-to and older openings are left out');
    assert.equal(s.waiting, 1, 'an opening that did not load stays in the queue');
    assert(site.searches.every((q) => q.includes('f_TPR=r604800')), 'last 7 days only');
    assert.deepEqual(site.searches.map((q) => new URLSearchParams(q).get('start')), [null, '25', '50'], 'every page is read');
    assert.match(s.log[0].text, /on schedule/);
    await js(`window.nova.openings.reject('${s.openings[0].id}')`);
    // Changing the schedule to a time already past must not start a search now.
    const day = new Date().getDay();
    await js(`window.nova.prefs.update({ schedule: [0,1,2,3,4,5,6].map((d) => d === ${day} ? ['00:01', '00:00', 'nonsense'] : ['08:30', '18:00']) })`);
    s = await js('window.nova.app.snapshot()');
    assert.deepEqual(s.prefs.schedule[day], ['00:00', '00:01'], 'times are checked and sorted');
    await wait(500);
    assert.equal(site.searches.length, 3);
    // A second search adds only what was missing, never the rejected one again.
    await js('window.nova.openings.search()');
    await status('Plainco', 'new');
    await idle();
    s = await js('window.nova.app.snapshot()');
    assert.deepEqual([s.openings.length, s.waiting, s.openings.filter((o) => o.status === 'rejected').length], [3, 0, 1]);
    assert.equal(site.searches.length, 4, 'a finished search only needs its newest page');
    await nav('Preferences');
    await wait(300);
    await js(`[...document.querySelectorAll('h2')].find((h) => h.innerText === 'Search schedule').scrollIntoView()`);
    await shot('schedule');
  },
  // Openings come from Apify; LinkedIn itself is only opened to apply.
  async apify(site) {
    await fails(`window.nova.openings.search()`, /Connect Apify/);
    await nav('Settings');
    const bell = `document.querySelector('[role=switch][aria-label="Desktop notifications"]')`;
    await js(`${bell}.click()`);
    await until('notifications off', async () => (await js('window.nova.app.snapshot()')).settings.notifications === false && (await js(`${bell}.ariaChecked`)) === 'false');
    await js(`${bell}.click()`);
    await until('notifications on', async () => (await js('window.nova.app.snapshot()')).settings.notifications === true);
    await click('Connect', `[...document.querySelectorAll('.bg-sunken')].find((d) => d.innerText.startsWith('Apify'))`);
    await wait(400);
    await shot('apify');
    await fails(`window.nova.connections.setApify('apify_api_wrong_token_123456')`, /did not accept the token/);
    await type('API token', 'apify_api_test_token_123456');
    await click('Connect', "[...document.querySelectorAll('[role=dialog], .fixed')].at(-1)");
    await until('Apify', async () => (await js('window.nova.connections.status()')).apify.state === 'connected');
    assert.equal((await js('window.nova.connections.status()')).apify.detail, 'Signed in as tester, $0.12 used this month of $5');
    const dir = path.join(profile, 'data');
    assert(!fs.readFileSync(path.join(dir, 'apify.bin')).includes('apify_api_test'), 'the token is encrypted');
    await nav('Matches');
    await click('Search LinkedIn');
    const idle = () => until('the search to end', async () => !(await js('window.nova.jobs.list()')).some((j) => j.status === 'running'));
    await status('Kitebridge', 'new');
    await idle();
    assert.deepEqual([site.apify[0].keywords, site.apify[0].location, site.apify[0].datePosted, site.apify[0].limit, site.apify[0].cap], ['Java Engineer', 'Pune', 'r604800', 200, '0.15']);
    assert(!JSON.stringify(site.apify).includes('Asha'), 'nothing about the person is sent');
    assert.equal(site.searches.length, 0, 'LinkedIn is not searched');
    let list = await openings();
    assert(!list.some((o) => ['SkipMe Corp', 'Contractco'].includes(o.company)), 'skipped companies and other job types are left out');
    assert.deepEqual(list.filter((o) => ['1111111', '2222222'].includes(o.externalId)).map((o) => [o.easyApply, o.url]).sort().reverse(), [[true, `${site.base}/jobs/view/1111111/`], [false, `${site.base}/jobs/view/2222222/`]]);
    // Known openings are neither paid for nor shown again.
    const before = list.length;
    await js('window.nova.openings.search()');
    await until('the second search', async () => site.apify.length === 2);
    await idle();
    assert.equal(site.apify[1].datePosted, 'r86400', 'a complete search is only topped up');
    for (const id of ['1111111', '2222222']) assert(site.apify[1].skipJobId.includes(id));
    assert.equal((await openings()).length, before);
    const second = (await js('window.nova.app.snapshot()')).searches[0];
    assert.deepEqual([second.items.length, second.read, second.rows[0].found], [0, 0, 0], 'nothing from the first search comes back, dropped ones included');
    // Every place is searched, and a place with many openings can't use up the reading limit.
    await js(`window.nova.prefs.update({ titles: ['Java Engineer', 'Java Lead'], locations: ['Bigcity', 'Mumbai'], readLimit: 25, modes: ['Remote', 'Hybrid'] })`);
    await nav('Preferences');
    const years = async (label, value) => { await js(`(() => { const i = document.querySelector('[aria-label="${label}"]'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(i, '${value}'); i.dispatchEvent(new Event('input', { bubbles: true })); i.dispatchEvent(new FocusEvent('focusout', { bubbles: true })); })()`); };
    await years('Lowest years of experience', '10');
    await until('the lowest years', async () => (await js('window.nova.app.snapshot()')).prefs.yearsMin === 10);
    await years('Highest years of experience', '20');
    await until('the highest years', async () => (await js('window.nova.app.snapshot()')).prefs.yearsMax === 20);
    await fails(`window.nova.prefs.update({ yearsMin: 25 })`, /above the highest/);
    await shot('years');
    await js('window.nova.openings.search()');
    await status('Harborly', 'new');
    await idle();
    assert.deepEqual(site.apify.slice(2).map((a) => `${a.keywords}, ${a.location}`).sort(), ['Java Engineer, Bigcity', 'Java Engineer, Mumbai', 'Java Lead, Bigcity', 'Java Lead, Mumbai']);
    const run = (await js('window.nova.app.snapshot()')).searches[0];
    assert.deepEqual([run.status, run.via, run.read, run.good, run.added, run.left], ['done', 'apify', 25, 2, 23, 39]);
    assert.deepEqual(run.rows.map((r) => [r.place, r.state]), [['Bigcity', 'done'], ['Mumbai', 'done'], ['Bigcity', 'done'], ['Mumbai', 'done']]);
    assert.equal(run.rows.reduce((n, r) => n + r.found, 0), 67, 'an opening found twice counts once');
    assert.deepEqual(['matched', 'low', 'dropped'].map((r) => run.items.filter((i) => i.result === r).length), [2, 21, 5]);
    assert.deepEqual(run.items.filter((i) => i.result === 'dropped').map((i) => [i.title, i.reason]).sort(), [['Java Engineer', 'It asks for fewer years of experience than you set.'], ['Java Engineer', 'The posting says it is office-based, which is not in your preferences.'], ['Java Lead', 'It asks for 22+ years of experience, outside the range you set.'], ['Java Lead', 'The work mode is on site, which is not in your preferences.'], ['Senior Java Engineer', 'A repost of a job you already have.']]);
    assert(run.items.find((i) => i.company === 'Bigco 3'), 'the closest title is read before newer, looser ones');
    assert(run.known >= 3, 'openings from earlier searches are left out');
    const first = (await js('window.nova.app.snapshot()')).searches.at(-1);
    assert.deepEqual(first.items.filter((i) => i.result === 'dropped').map((i) => [i.company, i.reason]).sort(), [['Contractco', 'The job type is Contract, which is not in your preferences.'], ['SkipMe Corp', 'You chose to skip this company.']]);
    await nav('Activity');
    assert.match(await js('document.body.innerText'), /67 new found, 25 read, 2 matched, 21 scored low, 5 dropped/);
    await shot('searches');
    // Applying continues on LinkedIn as before.
    await js(`window.nova.openings.approve('${list.find((o) => o.externalId === '1111111').id}')`);
    await status('Kitebridge', 'ready');
    const old = list.find((o) => o.externalId === '3333333');
    if (old) {
      await js(`window.nova.openings.approve('${old.id}')`);
      const o = await until('the earlier application', async () => { const x = (await openings()).find((y) => y.id === old.id); return x.status === 'error' && x; });
      assert.match(o.error, /already applied/);
    }
  },
  // “Sign in to apply” with an emailed code instead of a password.
  async code(site) {
    await js(`window.nova.openings.approve('job_seed')`);
    let o = await status('Plainco', 'ready');
    let page = o.application.pages.at(-1);
    assert.deepEqual([page.title, page.entry, page.action.label, page.fields.map((f) => f.value)], ['Sign In', true, 'Next', [doc.email]]);
    assert.equal(site.sent.length, 0, 'the site gets no email address before approval');
    await openReview();
    await shot('code-email');
    await click('Approve this page');
    o = await until('the code step', async () => { const x = await find('Plainco'); return x.status === 'ready' && x.application.pages.length === 2 && x; });
    page = o.application.pages.at(-1);
    assert.deepEqual(page.fields.map((f) => [f.label, f.value, f.required]), [['One-time code (6 characters)', '', true]], 'six boxes are one question, left to the user');
    assert.equal(page.action.label, 'Verify OTP');
    await type('One-time code', '482 913');
    await click('Approve this page');
    o = await until('the form', async () => { const x = await find('Plainco'); return x.status === 'ready' && field(x, 'Full name') && x; });
    assert.deepEqual(site.sent.map((s) => s.data), [{ e: doc.email }, { w: '482913' }]);
    await click('Approve and submit');
    await status('Plainco', 'submitted');
  },
  // The user finishes the form in Nova's browser instead of approving it here.
  async manual(site) {
    await js(`window.nova.openings.addLink('${site.base}/portal/form2')`);
    const o = await status('Tidewise', 'new');
    await js(`window.nova.openings.approve('${o.id}')`);
    await status('Tidewise', 'ready');
    const b = BrowserWindow.getAllWindows().find((w) => w !== win && w.webContents.getURL().includes('form2') && w.webContents.getTitle() && !w.isVisible());
    const all = BrowserWindow.getAllWindows().filter((w) => w !== win && w.webContents.getURL().includes('form2'));
    for (const w of all) { w.setPosition(-4000, 0); w.showInactive(); }
    await wait(2600);
    assert.equal((await find('Tidewise')).status, 'ready', 'an open, unfinished form is not taken as sent');
    assert(b, 'the form window');
    for (const w of all) await w.webContents.executeJavaScript(`go(new Event('submit', { cancelable: true })).then(() => 1)`);
    await status('Tidewise', 'submitted');
  },
  async quiet(site) {
    await js(`window.nova.prefs.update({ dailyLimit: 1 })`);
    const o = await addLink(site, '/quiet');
    await status('Plainco', 'ready');
    await openReview();
    await click('Approve and submit');
    await status('Plainco', 'unconfirmed');
    assert.equal(site.sent.length, 1);
    await click('Yes, it was sent');
    await status('Plainco', 'submitted');
    await fails(`window.nova.openings.reject('${o.id}')`, /already sent/);
    // The daily limit holds even with a valid approval.
    await js(`window.nova.openings.approve('job_seed')`);
    await status('Seedco', 'ready');
    await openReview();
    await click('Approve and submit');
    await wait(1500);
    assert.equal((await find('Seedco')).status, 'ready');
    assert.match(await js('document.body.innerText'), /limit of 1 applications? today/);
    assert.equal(site.sent.length, 1);
  },
  async strict(site) {
    await js(`window.nova.prefs.update({ dailyLimit: 1 })`);
    await addLink(site, '/strict');
    await status('Plainco', 'ready');
    await openReview();
    await click('Approve and submit');
    const o = await status('Plainco', 'needs_you');
    assert.match(o.application.blocker, /Phone number is not valid/);
    assert.equal(site.sent.length, 1);
    await shot('needs-you');
    await click('I already submitted it');
    await status('Plainco', 'submitted');
    await nav('Settings');
    await shot('settings');
    await nav('Preferences');
    await shot('preferences');
    await nav('Resume');
    await shot('resume-page');
    await js(`window.nova.settings.update({ theme: 'dark' })`);
    await nav('Matches');
    await shot('dark');
    await js(`window.nova.app.resetData()`);
    await wait(400);
    await shot('onboarding');
  },
};
// The login page has no job text, so seed the opening through a normal page first.
async function addLinkRaw(site, p) {
  const o = await seed(site, p);
  await js(`window.nova.openings.approve('${o.id}')`);
  return o;
}
async function seed(site, p) {
  const id = 'job_seed';
  return (await openings()).find((o) => o.id === id && o.url.endsWith(p));
}

void (async () => {
  const site = await start();
  Object.assign(process.env, { NOVA_E2E: '1', NOVA_USER_DATA: profile, NOVA_LINKEDIN_BASE: site.base, NOVA_APIFY_BASE: `${site.base}/apify` });
  const seeds = { login: 'login-first', quiet: 'quiet?2', account: 'member/job', signin: 'member/job', code: 'code/job' };
  const data = {
    onboarded: true,
    resume: { fileName: 'Asha_Rao.pdf', importedAt: new Date().toISOString(), doc, mutedSkills: [] },
    answers: [{ id: 'a1', question: 'Notice period', answer: '' }],
    prefs: { titles: ['Java Engineer'], locations: ['Pune'], skipCompanies: ['SkipMe Corp'], ...(name === 'schedule' ? { scheduleOn: true, schedule: [0, 1, 2, 3, 4, 5, 6].map(() => ['00:00']) } : {}) },
    settings: { theme: 'light', searchWith: name === 'apify' ? 'apify' : 'linkedin' },
    openings: seeds[name] ? [{ id: 'job_seed', source: 'link', url: `${site.base}/${seeds[name]}`, role: 'Engineer', company: name === 'quiet' ? 'Seedco' : 'Plainco', place: 'Pune', mode: '', jobType: '', pay: '', posted: '', description: 'x', easyApply: false, fit: 90, why: '', matched: [], gaps: [], checks: [], flag: '', status: 'new', foundAt: new Date().toISOString() }] : [],
  };
  fs.writeFileSync(path.join(profile, 'data', 'nova.json'), JSON.stringify(data));
  setTimeout(() => { console.error(`FAIL ${name}: took too long`); app.exit(1); }, 100_000);
  // Keep test windows off the screen.
  app.on('browser-window-created', (_e, w) => { w.show = () => undefined; w.focus = () => undefined; });
  await import('../out/main/index.js');
  await app.whenReady();
  try {
    win = await until2(() => BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().includes('renderer/index.html')));
    win.webContents.on('console-message', (e) => e.level === 'error' && console.log(`[page] ${e.message}`));
    await until2(() => js('!!document.querySelector("nav")'));
    await js(`window.nova.connections.check('linkedin')`);
    const t = Date.now();
    await scenarios[name](site);
    console.log(`PASS ${name} (${((Date.now() - t) / 1000).toFixed(1)}s)`);
    app.exit(0);
  } catch (error) {
    await shot(`fail-${name}`).catch(() => undefined);
    console.error(`FAIL ${name}: ${error.stack}\nsent: ${JSON.stringify(site.sent)}`);
    app.exit(1);
  }
})();
async function until2(fn) { for (let i = 0; i < 150; i++) { const v = await Promise.resolve().then(fn).catch(() => null); if (v) return v; await wait(100); } throw new Error('app did not start'); }
