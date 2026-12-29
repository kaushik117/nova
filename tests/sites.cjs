// A stand-in LinkedIn and several company portals. Every POST is recorded in `sent`.
const http = require('node:http');

const page = (title, body) => `<!doctype html><title>${title}</title><body style="font:16px sans-serif;margin:30px">${body}</body>`;
const long = 'We build payment services in Java and Spring Boot with Kafka. You will design APIs, own services in production and work with product teams. '.repeat(4);
const post = `function send(path, data) { return fetch(path, { method: 'POST', body: JSON.stringify(data) }) }`;
const files = `async function readFile(el) { const f = el.files[0]; return f ? { name: f.name, size: f.size, head: await f.slice(0, 5).text() } : null }`;

const easyApply = `<main><h1>Backend Engineer</h1><p>Kitebridge, Pune. Posted 1 day ago</p><button onclick="document.getElementById('d').hidden=false">Easy Apply</button><p>${long}</p></main>
<div role="dialog" style="position:fixed;bottom:0">Your answers were saved. View in-progress applications <button>x</button></div><div id="d" role="dialog" aria-label="Apply to Kitebridge" hidden style="position:fixed;top:40px;left:200px;width:600px;background:#fff;border:1px solid"><h2>Apply to Kitebridge</h2><button aria-label="Dismiss">x</button>
<div id="s1"><h3>Contact info</h3><label for="ph">Mobile phone number*</label><input id="ph" required><label for="em">Email address*</label><select id="em"><option value="">Select</option><option>asha.rao@example.com</option></select>
<div id="rs"><div><label><input type="radio" name="rs" checked>Old_Resume.pdf</label></div><div><label><input type="radio" name="rs">Older.docx</label></div></div><button type="button" onclick="up()">Upload resume</button><button onclick="next()">Next</button></div>
<div id="e1" hidden><h3>Work experience</h3><p>Saved on your profile</p><button onclick="$('e1').hidden=true;$('e2').hidden=false">Next</button></div><div id="e2" hidden><h3>Education</h3><p>Saved on your profile</p><button onclick="$('e2').hidden=true;$('s2').hidden=false">Next</button></div>
<div id="s2" hidden><h3>Additional questions</h3><label for="yr">Years of Java experience*</label><input id="yr" required type="number"><label for="np">Notice period*</label><input id="np" required>
<fieldset><legend>Do you know Kafka?*</legend><label><input type="radio" name="k" value="y" required>Yes</label><label><input type="radio" name="k" value="n">No</label></fieldset><button onclick="submit()">Submit application</button></div>
<div id="s3" hidden><h3>Done</h3><p>Your application was sent to Kitebridge!</p></div></div>
<script>${post}${files}
const $=(i)=>document.getElementById(i);
let cv=null; function up(){const i=document.createElement('input');i.type='file';i.onchange=()=>setTimeout(()=>{cv=i;const d=document.createElement('div');d.innerHTML='<label><input type="radio" name="rs">'+i.files[0].name+'</label>';$('rs').prepend(d)},700);i.click()}
async function next(){ await send('/log/easy1',{ph:$('ph').value,em:$('em').value,cv:cv&&await readFile(cv),picked:document.querySelector('[name=rs]:checked').closest('label').innerText}); $('s1').hidden=true; $('e1').hidden=false }
async function submit(){ await send('/log/easy2',{yr:$('yr').value,np:$('np').value,k:document.querySelector('[name=k]:checked')?.value}); $('s2').hidden=true; $('s3').hidden=false }</script>`;

// A framework-style form: inputs are "controlled", the city is a suggestion list, and one answer reveals another question.
const portalForm = `<form id="f" onsubmit="return go(event)"><h2>Your application</h2>
<label>First name *<input name="first"></label><br><label>Last name *<input name="last"></label><br>
<span id="cl">City *</span><input id="city" role="combobox" aria-labelledby="cl" aria-required="true"><ul id="opts" role="listbox"></ul>
<label for="cvf">Resume/CV *</label><input id="cvf" type="file"><br><label for="clf">Cover Letter *</label><input id="clf" type="file" required><br>
<div><p id="tq">Are you willing to travel?</p><span>*</span><div><div><input type="radio" name="radio-group-_r_bm_" id="tr1" aria-labelledby="tq" value="on"><div><p>Yes</p></div></div><div><input type="radio" name="radio-group-_r_bm_" id="tr2" aria-labelledby="tq" value="on"><div><p>No</p></div></div></div></div><div id="wa"></div><div id="et"></div>
<label for="why">Why do you want to work here? *</label><textarea id="why"></textarea><br>
<fieldset><legend>Have you led a team? *</legend><input type="radio" id="ly" name="lead"><label for="ly">Yes</label><input type="radio" id="ln" name="lead"><label for="ln">No</label></fieldset><div id="extra"></div>
<label>Expected salary *<input name="salary" id="sal"></label><br><label>Gender<select id="gen"><option value="">Prefer not to say</option><option>Female</option><option>Male</option></select></label><br>
<label><input type="checkbox" id="agree" required> I agree to the privacy terms</label><br><input name="website" style="position:absolute;left:-9999px"><button type="submit">Submit application</button></form>
<script>${post}${files}
const $=(i)=>document.getElementById(i); const seen={}; let cityOk=false;
document.querySelectorAll('input[name=first],input[name=last]').forEach(i=>i.addEventListener('input',()=>seen[i.name]=i.value));
$('city').addEventListener('input',()=>{cityOk=false;setTimeout(()=>{$('opts').innerHTML=['Mumbai, India','Pune, India'].map(c=>'<li role="option">'+c+'</li>').join('');[...$('opts').children].forEach(li=>li.onclick=()=>{$('city').value=li.textContent;cityOk=true;$('opts').innerHTML=''})},300)});
// Like Greenhouse: opens on mouse UP, only while focused; options exist only while open; the choice is shown beside an empty input.
const picks={}; function menu(host,id,label,opts,multi){let open=false;picks[id]=[];const draw=()=>{const v=picks[id];const had=host.querySelector('input');
 if(!had){host.innerHTML='<span id="'+id+'-l">'+label+'</span><div class="shell"><div class="select__control"><div class="'+(multi?'value-container--is-multi':'value-container')+'"><span class="vals"></span><input id="'+id+'" role="combobox" aria-autocomplete="list" aria-required="true" aria-labelledby="'+id+'-l"></div></div><div class="menu"></div></div>';host.querySelector('.select__control').addEventListener('mouseup',()=>{open=!open;draw()});host.querySelector('input').addEventListener('blur',()=>{open=false;setTimeout(draw)})}
 host.querySelector('.vals').innerHTML=v.map(x=>'<div class="'+(multi?'select__multi-value__label':'select__single-value')+'">'+x+'</div>').join('');host.querySelector('input').setAttribute('aria-expanded',open);
 host.querySelector('.menu').innerHTML=open?opts.filter(x=>!v.includes(x)||!multi).map(x=>'<div role="option">'+x+'</div>').join(''):'';
 host.querySelectorAll('[role=option]').forEach(o=>o.onclick=()=>{picks[id]=multi?[...v,o.textContent]:[o.textContent];open=false;draw()})};draw()}
menu($('wa'),'wa1','Can you work here without sponsorship? *',['Yes','No','Not sure'],false);menu($('et'),'et1','Tools you use *',['Java','Kafka','Go','Rust','Perl','Ruby','Scala','Kotlin','Elm','C'],true);
$('ly').addEventListener('change',()=>{$('extra').innerHTML='<label>How many people? *<input id="many"></label>'});
async function go(e){e.preventDefault();await send('/log/portal',{picks,travel:[$('tr1').checked,$('tr2').checked],first:seen.first,last:seen.last,cityOk,city:$('city').value,cv:await readFile($('cvf')),cover:await readFile($('clf')),why:$('why').value,many:$('many')?.value,salary:$('sal').value,gender:$('gen').value,agree:$('agree').checked,trap:document.querySelector('[name=website]').value});document.body.innerHTML='<h1>Thank you for applying</h1>';return false}</script>`;

const simple = (action, after) => `<main><h1>Join us</h1><p>${long}</p><form onsubmit="return go(event)"><label for="n">Full name *</label><input id="n"><label for="m">Email *</label><input id="m"><label for="p">Phone *</label><input id="p"><button id="b">${action}</button></form></main>
<script>${post}async function go(e){e.preventDefault();await send('/log/simple',{n:document.getElementById('n').value});${after};return false}</script>`;

// A company portal with accounts. Signing in lands on a dashboard, not back on the job.
const signInPage = `<h1>Sign in</h1><form onsubmit="return go(event)"><label for="u">Email *</label><input id="u" type="email"><label for="w">Password *</label><input id="w" type="password" autocomplete="current-password"><button type="button" aria-label="Show password">eye</button><button>Sign In</button></form><p id="e" role="alert"></p><button>Sign in with Google</button><a href="/member/register">Create Account</a>
<script>${post}async function go(e){e.preventDefault();const r=await (await send('/member/session',{u:document.getElementById('u').value,w:document.getElementById('w').value})).text();if(r==='ok')location.href='/member/home';else document.getElementById('e').textContent='Wrong email or password.';return false}</script>`;
const registerPage = `<h1>Create account</h1><form onsubmit="return go(event)"><label for="u">Email Address *</label><input id="u" type="email"><label for="w">Password *</label><input id="w" type="password" maxlength="12"><label for="v">Verify New Password *</label><input id="v" type="password" maxlength="12"><label><input type="checkbox" id="t" required> I agree to the terms</label><button>Create Account</button></form><a href="/member/login">Sign In</a>
<script>${post}async function go(e){e.preventDefault();const g=(i)=>document.getElementById(i).value;await send('/member/account',{u:g('u'),w:g('w'),v:g('v'),t:document.getElementById('t').checked});location.href='/member/home';return false}</script>`;

exports.start = () =>
  new Promise((resolve) => {
    const sent = [];
    let signedIn = false;
    const apify = [];
    let hiccup = false;
    const searches = [];
    let late = 0;
    const accounts = new Map();
    let session = null;
    let sessions = 0;
    const server = http.createServer((req, res) => {
      const url = new URL(req.url, 'http://x');
      const html = (t, b) => { res.setHeader('content-type', 'text/html'); res.end(page(t, b)); };
      if (url.pathname.startsWith('/apify/')) {
        const json = (code, v) => { res.statusCode = code; res.setHeader('content-type', 'application/json'); res.end(JSON.stringify(v)); };
        if (req.headers.authorization !== 'Bearer apify_api_test_token_123456') return json(401, { error: { message: 'User was not found or authentication token is not valid' } });
        const route = url.pathname.slice(7);
        if (route === 'users/me') return json(200, { data: { username: 'tester' } });
        if (route === 'users/me/limits') return json(200, { data: { limits: { maxMonthlyUsageUsd: 5 }, current: { monthlyUsageUsd: 0.12 } } });
        if (route === 'acts/valig~linkedin-jobs-scraper/runs') {
          let body = '';
          req.on('data', (c) => (body += c));
          req.on('end', () => { apify.push({ ...JSON.parse(body), cap: url.searchParams.get('maxTotalChargeUsd') }); const n = apify.length; json(201, { data: { id: `run${n}`, status: 'RUNNING', defaultDatasetId: `ds${n}` } }); });
          return;
        }
        const run = /^actor-runs\/run(\d+)$/.exec(route);
        // Apify's gateway sometimes fails for a moment.
        if (run && !hiccup) return (hiccup = true), json(502, null);
        if (run) return json(200, { data: { id: `run${run[1]}`, status: 'SUCCEEDED', defaultDatasetId: `ds${run[1]}` } });
        const asked = apify[Number(/^datasets\/ds(\d+)\/items$/.exec(route)?.[1]) - 1];
        const row = (id, title, companyName, more) => ({ id, title, companyName, location: 'Pune', contractType: 'Full-time', applyType: 'EXTERNAL', postedTimeAgo: '2 days ago', description: long, ...more });
        // A place with more openings than one search may read.
        if (asked?.location === 'Bigcity') return json(200, Array.from({ length: 60 }, (_, i) => row(String(9000000 + i), i === 3 ? 'Java Lead' : `Role ${i}`, `Bigco ${i}`, { location: 'Bigcity' })));
        if (asked?.location === 'Mumbai') return json(200, [row('8888888', 'Backend Engineer', 'Harborly', { location: 'Mumbai' }), row('8888881', 'Java Engineer', 'Officeco', { location: 'Mumbai', description: `Work Mode: Work from Office. Support for onsite teams. ${long}` }), row('8888882', 'Java Lead', 'Deskco', { location: 'Mumbai' }), row('8888884', 'Java Engineer', 'Juniorco', { location: 'Mumbai', description: `Needs 3 - 5 years, with 2+ yrs of Kafka. ${long}` }), row('8888885', 'Java Lead', 'Vetco', { location: 'Mumbai', description: `Needs 22+ years. ${long}` }), row('8888886', 'Java Lead', 'Openco', { location: 'Mumbai', description: `Needs 8+ years. ${long}` }), row('8888883', 'Senior Java Engineer', 'Tidewise')]);
        if (asked) return json(200, [row('1111111', 'Backend Engineer', 'Kitebridge', { applyType: 'EASY_APPLY' }), row('2222222', 'Senior Java Engineer', 'Tidewise'), row('4444444', 'Java Lead', 'SkipMe Corp'), row('7777777', 'Java Contractor', 'Contractco', { contractType: 'Contract' }), row('3333333', 'Old one', 'Join us')].filter((r) => !asked.skipJobId.includes(r.id)));
        return json(404, { error: { message: 'no such route' } });
      }
      if (req.method === 'POST') {
        let body = '';
        req.on('data', (c) => (body += c));
        req.on('end', () => {
          const data = JSON.parse(body || '{}');
          sent.push({ path: url.pathname, data });
          if (url.pathname === '/member/account') accounts.set(data.u, data.w);
          if (url.pathname.startsWith('/member/')) {
            if (url.pathname === '/member/code' ? data.w !== '482913' : accounts.get(data.u) !== data.w) return res.end('no');
            session = String(++sessions);
            res.setHeader('set-cookie', `member=${session}; Path=/`);
          }
          res.end('ok');
        });
        return;
      }
      const p = url.pathname;
      if (p === '/jobs/search/') searches.push(url.search);
      if (p === '/jobs/search/' && url.searchParams.get('start') === '25') return html('Jobs', `<ul><li><a href="/jobs/view/5555555/">Second page</a></li><li><a href="/jobs/view/6666666/">Aged</a></li></ul>`);
      if (p === '/jobs/search/' && url.searchParams.get('start')) return html('Jobs', 'No more');
      if (p === '/jobs/view/5555555/') { late++; return html('Loading', late < 2 ? 'Loading' : `<main><h1>Join us</h1><p>Plainco, Pune. 6 days ago</p><button>Apply</button><p>${long}</p></main>`); }
      if (p === '/jobs/view/6666666/') return html('Aged', `<main><h1>Aged role</h1><p>Agedco, Pune. 3 weeks ago</p><button>Apply</button><p>${long}</p></main>`);
      if (p === '/jobs/search/') return html('Jobs', `<ul><li><a href="/jobs/view/1111111/">Backend Engineer</a> Kitebridge</li><li><a href="/jobs/view/2222222/">Senior Java Engineer</a> Tidewise</li><li><a href="/jobs/view/3333333/">Old one</a> Palette</li><li><a href="/jobs/view/4444444/">Java Lead</a> SkipMe Corp</li></ul>`);
      if (p === '/jobs/view/1111111/') return html('Backend Engineer', easyApply);
      if (p === '/jobs/view/2222222/') return html('Senior Java Engineer', `<main><h1>Senior Java Engineer</h1><p>Tidewise, Pune</p><button onclick="window.open('/portal','_blank')">Apply</button><p>${long}</p></main>`);
      if (p === '/jobs/view/3333333/') return html('Old', `<main><h1>Old one</h1><p>Applied 2 days ago</p><button>Apply</button><p>${long}</p></main>`);
      if (p === '/portal') return html('Tidewise careers', `<h1>Senior Java Engineer</h1><p>${long}</p><a href="/portal/apply" style="display:inline-block">Apply now</a>`);
      if (p === '/portal/apply') return html('Tidewise careers', `<h1>Apply</h1><input type="search" placeholder="Search jobs"><iframe src="/portal/form" style="width:900px;height:900px"></iframe>`);
      if (p === '/portal/form') return html('Form', portalForm);
      if (p === '/portal/form2') return html('Senior Java Engineer at Tidewise', `<main><h1>Senior Java Engineer</h1><p>Tidewise, Pune. Hybrid, full time. Must have: Java, Spring Boot, Kafka, Kubernetes.</p><p>${long}</p>${portalForm}</main>`);
      if (p === '/quiet') return html('Quiet', simple('Submit', `document.querySelector('main').innerHTML='<p>All set.</p>'`));
      if (p === '/strict') return html('Strict', simple('Submit', `const a=document.createElement('p');a.setAttribute('role','alert');a.textContent='Phone number is not valid.';document.querySelector('form').append(a)`));
      if (p === '/swap') return html('Swap', simple('Submit', '') + `<script>document.getElementById('p').addEventListener('input',()=>document.getElementById('b').textContent='Pay ₹500 and submit')</script>`);
      if (p === '/login-first') {
        if (!signedIn) return html('Sign in', `<h1>Sign in</h1><form><label for="u">Email</label><input id="u"><label for="w">Password</label><input id="w" type="password"><button>Sign in</button></form>`);
        return html('Form', simple('Submit', `document.querySelector('main').innerHTML='<p>Thank you for applying</p>'`));
      }
      if (p.startsWith('/code/')) {
        const inside = session && (req.headers.cookie ?? '').includes(`member=${session}`);
        if (p === '/code/form') return html('Form', simple('Submit', `document.querySelector('main').innerHTML='<p>Thank you for applying</p>'`));
        return html('TurboJobs', `<nav><button>Candidate Login</button></nav><main><h1>Join us</h1><input placeholder="Search for Jobs"><p>${long}</p>${inside ? '<button onclick="location.href=\'/code/form\'">Apply Now</button>' : '<button onclick="document.getElementById(\'d\').hidden=false">Sign in to apply</button>'}</main>
<div id="d" role="dialog" hidden style="position:fixed;top:40px;left:200px;width:500px;background:#fff"><div id="c1"><h3>Sign In</h3><p>Welcome</p><p>Enter your email ID</p><span>*</span><div><input id="ce" type="text" placeholder="name@domain"></div><p>By signing in, you agree to our Terms and Conditions</p><button onclick="one()">Next</button></div>
<div id="c2" hidden><h3>Sign In</h3><p>Enter the OTP we sent</p>${'<input class="o" type="tel" maxlength="1" style="width:30px">'.repeat(6)}<button>Resend OTP</button><button onclick="two()">Verify OTP</button></div></div>
<script>${post}async function one(){await send('/log/code1',{e:document.getElementById('ce').value});document.getElementById('c1').hidden=true;document.getElementById('c2').hidden=false}
async function two(){const w=[...document.querySelectorAll('.o')].map(x=>x.value).join('');if(await (await send('/member/code',{w})).text()==='ok')location.reload()}</script>`);
      }
      if (p.startsWith('/member/')) {
        const inside = session && (req.headers.cookie ?? '').includes(`member=${session}`);
        if (p === '/member/job') return html('Engineer', `<main><h1>Join us</h1><p>${long}</p><a href="/member/apply" style="display:inline-block">Apply</a></main>`);
        if (p === '/member/login') return html('Sign in', signInPage);
        if (p === '/member/register') return html('Register', registerPage);
        if (p === '/member/home') return html('Home', '<h1>Welcome back</h1><p>You have no applications yet.</p>');
        if (p === '/member/apply') return inside ? html('Form', simple('Submit', `document.querySelector('main').innerHTML='<p>Thank you for applying</p>'`)) : html('Sign in', signInPage);
      }
      res.statusCode = 404;
      res.end('not found');
    });
    server.listen(0, '127.0.0.1', () => resolve({ base: `http://127.0.0.1:${server.address().port}`, sent, signIn: () => (signedIn = true), signOut: () => (session = null), accounts, searches, apify, close: () => server.close() }));
  });
