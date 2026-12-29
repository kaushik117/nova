import { useEffect, useState } from 'react';
import { TASKS } from '@shared/constants';
import type { ConnectionStatus, ModelOption, Provider, Settings } from '@shared/types';
import { ConfirmModal, Modal } from '../components/Modal';
import { PageFrame, Row, Section } from '../components/Shell';
import { Badge, Button, Input, Label, Segmented, Select, Toggle } from '../components/ui';
import { api } from '../lib/api';
import { attempt, useApp, useSnapshot } from '../lib/store';
import { LoginList } from './Logins';

const save = (patch: Partial<Settings>): void => void attempt("Couldn't save", () => api.settings.update(patch));
const run = (fn: () => Promise<void>) => () => void attempt('That didn’t work', fn);

function Connection({ name, note, status, actions }: { name: string; note: string; status: ConnectionStatus; actions: React.ReactNode }) {
  const badge = {
    connected: <Badge tone="ok">Connected</Badge>,
    checking: <Badge tone="brand">Checking</Badge>,
    error: <Badge tone="bad">Not working</Badge>,
    off: <Badge>Not connected</Badge>,
    unknown: <Badge>Not checked</Badge>,
  }[status.state];
  return (
    <div className="flex items-center gap-4 rounded-2xl bg-sunken px-5 py-4">
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2.5 text-base font-extrabold">
          {name} {badge}
        </div>
        <p className="mt-1 text-[13.5px] font-semibold text-muted">{status.state === 'connected' && status.detail ? status.detail : note}</p>
        {status.error && <p className="selectable mt-1 text-[13.5px] font-semibold text-bad-ink">{status.error}</p>}
      </div>
      <div className="flex shrink-0 gap-2">{actions}</div>
    </div>
  );
}

function ApifyConnection() {
  const status = useApp((s) => s.connections.apify);
  const { searchWith } = useSnapshot().settings;
  const [open, setOpen] = useState(false);
  const [token, setToken] = useState('');
  const [busy, setBusy] = useState(false);
  const close = (): void => (setOpen(false), setToken(''));
  const submit = async (): Promise<void> => {
    setBusy(true);
    await attempt("Couldn't connect Apify", () => api.connections.setApify(token).then(close));
    setBusy(false);
  };
  const linked = status.state === 'connected' || status.state === 'error';
  if (searchWith !== 'apify' && !linked) return null;
  return (
    <>
      <Connection
        name="Apify"
        note="Finds LinkedIn openings without using your LinkedIn account."
        status={status}
        actions={
          <>
            {linked && (
              <Button variant="ghost" size="sm" onClick={run(() => api.connections.setApify(null))}>
                Disconnect
              </Button>
            )}
            <Button size="sm" variant={status.state === 'connected' ? 'secondary' : 'primary'} onClick={() => setOpen(true)}>
              {linked ? 'Change token' : 'Connect'}
            </Button>
          </>
        }
      />
      <Modal
        open={open}
        onClose={close}
        title="Connect Apify"
        width={520}
        footer={
          <>
            <Button variant="ghost" onClick={close}>
              Cancel
            </Button>
            <Button loading={busy} disabled={!token.trim()} onClick={() => void submit()}>
              Connect
            </Button>
          </>
        }
      >
        <ol className="flex list-decimal flex-col gap-2 pl-5 text-sm leading-relaxed font-semibold">
          <li>
            <a className="font-extrabold text-brand-ink underline" href="https://console.apify.com/sign-up" target="_blank" rel="noreferrer">
              Create a free Apify account
            </a>
            , or sign in to yours.
          </li>
          <li>
            Open{' '}
            <a className="font-extrabold text-brand-ink underline" href="https://console.apify.com/settings/integrations" target="_blank" rel="noreferrer">
              API &amp; Integrations
            </a>{' '}
            and choose <strong>Create a new token</strong>. Tokens expire after 90 days unless you pick another time.
          </li>
          <li>Copy the token and paste it here. Apify shows it only once.</li>
        </ol>
        <form
          className="mt-5"
          onSubmit={(e) => {
            e.preventDefault();
            if (token.trim()) void submit();
          }}
        >
          <Label htmlFor="apify-token">API token</Label>
          <Input id="apify-token" type="password" autoComplete="off" value={token} onChange={(e) => setToken(e.target.value)} placeholder="apify_api_…" />
        </form>
        <p className="mt-4 text-[13px] font-semibold text-muted">Nova keeps the token encrypted on this PC. Apify receives your job titles and locations, never your resume. Its free plan includes $5 of use a month, and each opening found costs about $0.0004.</p>
      </Modal>
    </>
  );
}

export function ConnectionList() {
  const c = useApp((s) => s.connections);
  const { enabled } = useSnapshot().settings;
  const ai = (p: Provider) =>
    enabled[p] ? (
      <>
        <Button variant="ghost" size="sm" onClick={() => save({ enabled: { ...enabled, [p]: false } })}>
          Disconnect
        </Button>
        <Button variant="secondary" size="sm" disabled={c[p].state === 'checking'} onClick={run(() => api.connections.check(p))}>
          Test
        </Button>
      </>
    ) : (
      <Button size="sm" onClick={() => save({ enabled: { ...enabled, [p]: true } })}>
        Connect
      </Button>
    );
  return (
    <div className="flex flex-col gap-3">
      <Connection name="Claude" note="Uses your Claude subscription through your Claude Code sign-in." status={c.claude} actions={ai('claude')} />
      <Connection name="ChatGPT" note="Uses your ChatGPT subscription through your Codex sign-in." status={c.chatgpt} actions={ai('chatgpt')} />
      <ApifyConnection />
      <Connection
        name="LinkedIn"
        note="You sign in on LinkedIn’s own page, in Nova’s browser. Nova never sees your password."
        status={c.linkedin}
        actions={
          c.linkedin.state === 'connected' ? (
            <>
              <Button variant="ghost" size="sm" onClick={run(() => api.connections.signOutLinkedIn())}>
                Sign out
              </Button>
              <Button variant="secondary" size="sm" onClick={run(() => api.connections.openLinkedIn())}>
                Open
              </Button>
            </>
          ) : (
            <Button size="sm" onClick={run(() => api.connections.openLinkedIn())}>
              Sign in
            </Button>
          )
        }
      />
      <p className="text-[13px] font-semibold text-muted">LinkedIn’s terms don’t allow automated tools, and it can restrict accounts that use them. Searching through Apify keeps your account out of searches. Applying still uses it, so keep applications few.</p>
    </div>
  );
}

function ModelSelect({ id, value, models, fallback, onChange }: { id: string; value: string; models: ModelOption[]; fallback?: string; onChange: (v: string) => void }) {
  return (
    <Select id={id} value={value} onChange={(e) => onChange(e.target.value)}>
      {fallback && <option value="">{fallback}</option>}
      {value && !models.some((m) => m.value === value) && <option value={value}>{value}</option>}
      {models.map((m) => (
        <option key={m.value} value={m.value}>
          {m.displayName}
        </option>
      ))}
    </Select>
  );
}

export function SettingsPage() {
  const { settings } = useSnapshot();
  const c = useApp((s) => s.connections);
  const [models, setModels] = useState<Record<Provider, ModelOption[]>>({ claude: [], chatgpt: [] });
  const [info, setInfo] = useState<{ version: string; dataDir: string }>();
  const [confirm, setConfirm] = useState(false);
  useEffect(() => void api.connections.models().then(setModels), [c.claude.state, c.chatgpt.state]);
  useEffect(() => void api.app.info().then(setInfo), []);
  const { enabled } = settings;
  const both = enabled.claude && enabled.chatgpt;
  return (
    <PageFrame title="Settings" width={980}>
      <Section title="Connections">
        <ConnectionList />
      </Section>
      <Section title="Notifications">
        <Row label="Desktop notifications" hint="New matches, applications that need you, and scheduled searches that fail. Shown only while you are using another window.">
          <Toggle label="Desktop notifications" checked={settings.notifications} onChange={(notifications) => save({ notifications })} />
        </Row>
      </Section>
      <Section title="Finding jobs">
        <Row label="Search LinkedIn with" hint={settings.searchWith === 'apify' ? 'Your LinkedIn account is only used to apply.' : 'Nova searches with your own LinkedIn account, which raises the risk of a restriction.'}>
          <Segmented
            value={settings.searchWith}
            onChange={(searchWith) => save({ searchWith })}
            options={[
              { value: 'apify' as const, label: 'Apify' },
              { value: 'linkedin' as const, label: 'My LinkedIn account' },
            ]}
          />
        </Row>
      </Section>
      <Section title="Which AI does what" description={both ? 'Pick one for each kind of work.' : enabled.claude || enabled.chatgpt ? 'Connect both to split the work between them.' : 'Connect Claude or ChatGPT above. Nova can’t work without one.'}>
        {both &&
          TASKS.map((t) => (
            <Row key={t.key} label={t.label}>
              <Segmented<Provider>
                value={settings.tasks[t.key]}
                onChange={(p) => save({ tasks: { ...settings.tasks, [t.key]: p } })}
                options={[
                  { value: 'claude', label: 'Claude' },
                  { value: 'chatgpt', label: 'ChatGPT' },
                ]}
              />
            </Row>
          ))}
        {enabled.claude && (
          <Row label="Claude model" htmlFor="claude-model">
            <ModelSelect id="claude-model" value={settings.claudeModel} models={models.claude} onChange={(claudeModel) => save({ claudeModel })} />
          </Row>
        )}
        {enabled.chatgpt && (
          <Row label="ChatGPT model" htmlFor="gpt-model">
            <ModelSelect id="gpt-model" value={settings.chatgptModel} models={models.chatgpt} fallback="Codex default" onChange={(chatgptModel) => save({ chatgptModel })} />
          </Row>
        )}
      </Section>
      <Section title="Company site logins" description="Encrypted on this PC with your Windows account, and never sent to an AI. Anyone using your unlocked Windows account can open them here.">
        <Row label="Use company accounts" hint="Off: Nova stops at every login and hands you the browser.">
          <Toggle label="Use company accounts" checked={settings.companyAccounts} onChange={(companyAccounts) => save({ companyAccounts })} />
        </Row>
        <LoginList />
      </Section>
      <Section title="Approval">
        <p className="leading-relaxed font-semibold">
          Nova asks before it prepares an application, and again before each page of the form is sent. This can’t be turned off. A new account is a page you approve too. Signing in with a login saved for that site happens on its own. One-time codes and checks that you are human always come to you.
        </p>
      </Section>
      <Section title="App">
        <Row label="Theme">
          <Segmented
            value={settings.theme}
            onChange={(theme) => save({ theme })}
            options={[
              { value: 'system', label: 'System' },
              { value: 'light', label: 'Light' },
              { value: 'dark', label: 'Dark' },
            ]}
          />
        </Row>
        <Row label="Your data" hint="Kept on this PC. Job pages and your resume are sent to the AI you connect.">
          <div className="flex gap-3">
            <Button variant="secondary" onClick={run(() => api.app.openDataFolder())}>
              Open data folder
            </Button>
            <Button variant="ghost" onClick={() => setConfirm(true)}>
              Delete everything
            </Button>
          </div>
        </Row>
        {info && <p className="text-[13px] font-semibold text-muted">Nova {info.version}</p>}
      </Section>
      <ConfirmModal
        open={confirm}
        title="Delete everything?"
        body="This deletes your resume, preferences, matches, application history and saved company logins and your Apify token from Nova. Passwords Nova made for you can’t be recovered, so copy any you need first. Applications you already sent are not affected. PDFs in the documents folder are kept."
        confirmLabel="Delete everything"
        danger
        onConfirm={() => void attempt("Couldn't delete", () => api.app.resetData())}
        onClose={() => setConfirm(false)}
      />
    </PageFrame>
  );
}
