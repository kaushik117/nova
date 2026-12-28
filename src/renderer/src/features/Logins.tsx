import { Copy, Eye, EyeOff, Pencil, Trash2 } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { PASSWORD_MASK } from '@shared/constants';
import type { LoginInfo } from '@shared/types';
import { ConfirmModal, Modal } from '../components/Modal';
import { Badge, Button, IconButton, Input, Label } from '../components/ui';
import { api } from '../lib/api';
import { attempt, toastInfo, useSnapshot } from '../lib/store';

const host = (origin: string): string => new URL(origin).host;

/** Shows a password for 30 seconds at a time, and forgets it when hidden. */
export function Secret({ id, onEdit }: { id: string; onEdit?: () => void }) {
  const [shown, setShown] = useState<string>();
  useEffect(() => {
    if (shown === undefined) return;
    const t = setTimeout(() => setShown(undefined), 30_000);
    return () => clearTimeout(t);
  }, [shown]);
  return (
    <div className="flex items-center gap-1">
      <span data-testid="secret" className={shown === undefined ? 'mr-1 text-sm font-bold text-muted' : 'selectable mr-1 font-mono text-sm font-bold break-all'}>
        {shown ?? PASSWORD_MASK}
      </span>
      <IconButton
        label={shown === undefined ? 'Show password' : 'Hide password'}
        onClick={() => (shown === undefined ? void attempt("Couldn't show it", () => api.logins.reveal(id)).then(setShown) : setShown(undefined))}
      >
        {shown === undefined ? <Eye className="size-4" /> : <EyeOff className="size-4" />}
      </IconButton>
      <IconButton label="Copy password" onClick={() => void attempt("Couldn't copy it", () => api.logins.copy(id).then(() => toastInfo('Password copied', 'Nova clears it from the clipboard in 45 seconds.')))}>
        <Copy className="size-4" />
      </IconButton>
      {onEdit && (
        <IconButton label="Change password" onClick={onEdit}>
          <Pencil className="size-4" />
        </IconButton>
      )}
    </div>
  );
}

/** Add a login, change one, or give Nova the login for the site it is waiting on. */
export function LoginModal({
  open,
  title,
  note,
  login,
  site,
  username: startName = '',
  passwordOnly = false,
  saveLabel = 'Save',
  onSave,
  onClose,
}: {
  open: boolean;
  title: string;
  note?: string;
  login?: LoginInfo;
  /** Fixed site, when the user isn't choosing one. */
  site?: string;
  username?: string;
  passwordOnly?: boolean;
  saveLabel?: string;
  onSave: (v: { site: string; username: string; password: string }) => Promise<void>;
  onClose: () => void;
}) {
  const [address, setAddress] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  useEffect(() => {
    if (!open) return;
    setAddress('');
    setUsername(login?.username ?? startName);
    setPassword('');
  }, [open, login, startName]);
  const fixed = site ?? login?.origin;
  const ready = (fixed || address.trim()) && (passwordOnly || username.trim()) && (password || login);
  const submit = (): void => void attempt("Couldn't save the login", () => onSave({ site: fixed ?? address, username, password }).then(onClose));
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={title}
      subtitle={note}
      width={460}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button disabled={!ready} onClick={submit}>
            {saveLabel}
          </Button>
        </>
      }
    >
      <form
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          if (ready) submit();
        }}
      >
        <div>
          <Label htmlFor="login-site">Site</Label>
          <Input id="login-site" value={fixed ? host(fixed) : address} disabled={!!fixed} placeholder="careers.example.com" onChange={(e) => setAddress(e.target.value)} />
        </div>
        {!passwordOnly && (
          <div>
            <Label htmlFor="login-user">Email or username</Label>
            <Input id="login-user" value={username} autoComplete="off" onChange={(e) => setUsername(e.target.value)} />
          </div>
        )}
        <div>
          <Label htmlFor="login-pass" hint={login && 'Leave empty to keep the current one'}>
            Password
          </Label>
          <Input id="login-pass" type="password" value={password} autoComplete="new-password" onChange={(e) => setPassword(e.target.value)} />
        </div>
        <button type="submit" hidden />
      </form>
    </Modal>
  );
}

export function LoginList() {
  const snapshot = useSnapshot();
  const [logins, setLogins] = useState<LoginInfo[]>([]);
  const [error, setError] = useState('');
  const [editing, setEditing] = useState<LoginInfo | 'new'>();
  const [removing, setRemoving] = useState<LoginInfo>();
  const refresh = useCallback(() => api.logins.list().then((l) => (setLogins(l), setError('')), (e: Error) => setError(e.message)), []);
  // Nova can add a login while this page is open, and every such step also changes the snapshot.
  useEffect(() => void refresh(), [refresh, snapshot]);
  const current = editing === 'new' ? undefined : editing;
  if (error) return <p className="text-sm font-semibold text-bad-ink">{error}</p>;
  return (
    <div className="flex flex-col gap-3">
      {logins.map((l) => (
        <div key={l.id} className="flex items-center gap-4 rounded-2xl bg-sunken px-5 py-3.5">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2.5 text-[15px] font-extrabold">
              <span className="truncate">{l.company || host(l.origin)}</span>
              {l.state === 'unsure' && <Badge tone="warn">Not confirmed</Badge>}
            </div>
            <p className="selectable truncate text-[13.5px] font-semibold text-muted">
              {l.username}
              {l.company && `, ${host(l.origin)}`}
            </p>
          </div>
          <Secret id={l.id} />
          <div className="flex">
            <IconButton label={`Edit the login for ${host(l.origin)}`} onClick={() => setEditing(l)}>
              <Pencil className="size-4" />
            </IconButton>
            <IconButton label={`Delete the login for ${host(l.origin)}`} onClick={() => setRemoving(l)}>
              <Trash2 className="size-4" />
            </IconButton>
          </div>
        </div>
      ))}
      {!logins.length && <p className="text-sm font-semibold text-muted">No logins yet. Nova adds one when it creates an account for you.</p>}
      <div>
        <Button variant="secondary" size="sm" onClick={() => setEditing('new')}>
          Add a login
        </Button>
      </div>
      <LoginModal
        open={!!editing}
        title={current ? 'Change login' : 'Add a login'}
        note={current ? 'This changes what Nova uses. It does not change the password on the site.' : undefined}
        login={current}
        onSave={(v) => api.logins.save({ ...v, id: current?.id }).then(refresh)}
        onClose={() => setEditing(undefined)}
      />
      <ConfirmModal
        open={!!removing}
        title="Delete this login?"
        body={removing && `Nova forgets the password for ${host(removing.origin)}. The account on the site stays, and you may need to reset its password to get back in.`}
        confirmLabel="Delete login"
        danger
        onConfirm={() => removing && void attempt("Couldn't delete it", () => api.logins.remove(removing.id).then(refresh))}
        onClose={() => setRemoving(undefined)}
      />
    </div>
  );
}
