# Nova: AI job agent (Windows)

Nova finds jobs on LinkedIn that match your resume, prepares each application, and submits only what you approve.
It uses the same stack and look as Ascend: Electron, React, Tailwind, and the Claude Agent SDK.
The clickable prototype is
[prototype/nova-prototype.html](prototype/nova-prototype.html) (open it in any browser).

## Run it

```powershell
npm install
npm run dev        # development, with hot reload
npm run build      # type-check and build
npm run start      # run the built app
npm test           # build, then run the end-to-end tests
npm run dist       # Windows installer, in dist\
```

You need Windows 10 or 11, Node.js 20+ (only to build), and at least one of:

- **Claude**: run `claude` in a terminal and use `/login`.
- **ChatGPT**: install a current Codex (`npm install -g @openai/codex@latest`; old versions such as 0.75 fail), then run `codex login` and sign in with ChatGPT.

To search, connect Apify in Settings: create a free account, make an API token and paste it into Nova. Each title and location is one run, capped at 200 openings and $0.15. Tokens expire after 90 days by default.
To apply through LinkedIn, also sign in to LinkedIn in Settings.

## How it works

1. **Search.** Nova finds LinkedIn openings for your titles and locations through [Apify](https://apify.com) (the `valig/linkedin-jobs-scraper` actor), without using your LinkedIn account. In Settings you can switch to searching with your own LinkedIn session instead. Run it by hand, or set times for each day of the week in Preferences. It covers everything posted in the last 7 days except openings you already have, applied to or rejected. Nova has to be open; a time missed earlier the same day runs when you open it. Within one search, the closest job titles are read first. Reposts, office-only jobs and jobs outside your years of experience are dropped; LinkedIn does not filter public searches by work mode, so Nova checks it in the posting. The Activity page lists what each search found per title and location, what matched, what scored low and what was dropped, with the reasons. Or paste a link to any job.
2. **Match.** The AI scores each posting against your resume, and shows the skills you have, the ones you lack, and anything worth checking.
3. **First approval.** Nova tailors your resume, opens the application form and drafts every answer. Nothing is typed into the site yet.
4. **Second approval.** You see each answer and where it came from, the resume with changes highlighted, and the cover letter. When you approve, Nova fills in that page and presses its button.
5. **Longer forms** are approved one page at a time, because the later pages don't exist until the earlier ones are sent.

## Rules built into the code

- Nothing is typed or pressed on a site without an approval tied to exactly what was on screen. If the form or its button changes, Nova stops and asks again. The one exception is signing in with a login you saved, described below.
- Nova can't add a skill to your resume or change a number in it. Such edits are dropped.
- Salary, notice period, work permits, demographics and consent boxes are never guessed. They come from your saved answers or from you.
- One-time codes and captchas are always handed to you.
- Company-site accounts: you approve the sign-up page like any other page, and terms are left for you to accept. Nova signs in by itself only with a login saved for exactly that site address, over https, once per try. LinkedIn, Google and other shared sign-ins are always left to you.
- Some sites sign you in with an emailed code instead of a password. Nova shows the email step for approval, then asks you for the code. It never reads your email.
- Passwords never go to the AI, the activity log or Nova's normal data file.
- Job pages are treated as untrusted. The AI that reads them has no tools: no files, no shell, no web.
- If a site shows no clear confirmation, Nova asks you instead of assuming the application was sent.

## Limits to know about

- LinkedIn's terms don't allow automated tools, and it can restrict accounts that use them. Each search pages through the last 7 days, reads up to the number of openings you set (the rest wait for the next search), and there is a daily application limit.
- LinkedIn and job portals change their pages often. When Nova can't read a form, it says so and lets you finish in its browser.
- Google sign-in often refuses embedded browsers, so use your LinkedIn email and password.
- Company-site logins are in `logins.bin`, encrypted with your Windows account. See, copy, change or delete them in Settings. The file can't be opened on another PC or Windows account, so copy the passwords you need before moving. Anyone using your unlocked Windows account can see them.
- Apify receives your job titles, locations and the ids of LinkedIn jobs Nova already knows. It never receives your resume or logins. The token is in `apify.bin`, encrypted like the logins. The actor is made by a third party and can change or stop working.
- Everything is stored on this PC in `%APPDATA%\Nova\data`. Job pages and your resume are sent to the AI you connect.

## Code map

```
src/shared/            types, IPC contract, approval token
src/main/agent/        Claude and ChatGPT runners, prompts
src/main/logins.ts     encrypted company-site logins
src/main/browser/      Nova's browser window; page.ts reads and fills forms
src/main/services/     search, apify, apply (the approval flow), resume and PDFs, connections
src/renderer/src/      screens and components
tests/                 fake LinkedIn and portals, and the scenarios run against the real app
```
