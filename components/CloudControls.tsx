import React, { useState, useEffect } from 'react';
import { MONTHS } from '../constants';
import type { StaffMember, Assignment, RosterConfig } from '../types';
import { requireDb, run, logout } from '../lib/cloudClient';

const button =
  'rounded-lg bg-teal-700 px-4 py-2 text-sm font-bold text-white hover:bg-teal-800 disabled:opacity-50 cursor-pointer';
const minor =
  'text-sm font-semibold rounded-lg border px-3 py-2 bg-white text-slate-700 hover:bg-slate-100 disabled:opacity-50 cursor-pointer';
const field = 'border rounded-lg p-2 text-slate-900 bg-white min-w-0';
const card = 'bg-white text-slate-800 border rounded-2xl p-5 space-y-4 shadow-sm';

async function adminCall(body: Record<string, unknown>) {
  const client = requireDb();
  const { session } = await run(client.auth.getSession());
  if (!session) throw new Error('Sign in again.');
  const r = await fetch('/api/ward-users', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: 'Bearer ' + session.access_token
    },
    body: JSON.stringify(body)
  });
  if (!r.headers.get('content-type')?.includes('application/json')) {
    throw new Error('Deploy the api folder to Vercel to enable new logins.');
  }
  const data = await r.json();
  if (!r.ok) throw new Error(data.error || 'Account service unavailable.');
  return data;
}

export function Password({ recovery = false }: { recovery?: boolean }) {
  const [open, toggle] = useState(recovery);
  const [busy, wait] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  async function save(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const pw = String(f.get('password') || '');
    const again = String(f.get('again') || '');
    setError('');
    setSuccess('');

    if (pw.length < 12 || pw.length > 72) {
      setError('Password must be between 12 and 72 characters.');
      return;
    }
    if (pw !== again) {
      setError('Passwords must match.');
      return;
    }

    wait(true);
    try {
      const client = requireDb();
      if (recovery) {
        const hashParams = new URLSearchParams(window.location.hash.slice(1));
        const queryParams = new URLSearchParams(window.location.search);
        const accessToken = hashParams.get('access_token');
        const refreshToken = hashParams.get('refresh_token');
        const tokenHash = queryParams.get('token_hash');

        if (accessToken && refreshToken) {
          await run(client.auth.setSession({ access_token: accessToken, refresh_token: refreshToken }));
        } else if (tokenHash) {
          await run(client.auth.verifyOtp({ token_hash: tokenHash, type: 'recovery' }));
        } else {
          throw new Error('This password reset link is invalid or has expired. Request a new reset email.');
        }
        window.history.replaceState(null, '', window.location.pathname);
      }

      await run(client.auth.updateUser({ password: pw }));
      setSuccess('Password updated.');
      setTimeout(() => {
        if (recovery) {
          logout();
        } else {
          setSuccess('');
          toggle(false);
        }
      }, 900);
    } catch (err: any) {
      setError(err?.message || 'Unable to update password.');
      if (recovery) {
        window.history.replaceState(null, '', window.location.pathname);
      }
    } finally {
      wait(false);
    }
  }

  if (!open) {
    return (
      <button
        type="button"
        className={button}
        onClick={() => {
          setError('');
          setSuccess('');
          toggle(true);
        }}
      >
        Change password
      </button>
    );
  }

  return (
    <div className="fixed inset-0 bg-slate-900/80 grid place-items-center p-4 z-[99999]">
      <form className={card + ' w-full max-w-sm'} onSubmit={save}>
        <h2 className="font-bold text-lg">Set your Ward 208 password</h2>
        {(['password', 'again'] as const).map((n, i) => (
          <input
            key={n}
            className={field + ' w-full'}
            required
            name={n}
            type="password"
            minLength={12}
            maxLength={72}
            autoComplete="new-password"
            placeholder={i ? 'Repeat password' : 'New password · 12+ characters'}
          />
        ))}
        {error && (
          <p role="alert" className="text-red-700 text-sm font-medium">
            {error}
          </p>
        )}
        {success && (
          <p role="status" className="text-teal-700 text-sm font-semibold">
            {success}
          </p>
        )}
        <div className="flex items-center gap-3">
          <button type="submit" className={button} disabled={busy}>
            {busy ? 'Saving…' : 'Save password'}
          </button>
          <button
            className={minor}
            type="button"
            disabled={busy}
            onClick={() => (recovery ? window.location.replace(window.location.origin) : toggle(false))}
          >
            Cancel
          </button>
        </div>
      </form>
    </div>
  );
}

export function Controls({
  data,
  revision,
  shifts,
  restore
}: {
  data: { staff: StaffMember[]; config: RosterConfig; assignments: Assignment[]; ward: any; users: any[] };
  revision: number;
  shifts: Assignment[];
  restore: (s: StaffMember[]) => void;
}) {
  const [rev, change] = useState(revision);
  const [busy, wait] = useState(false);
  const [saved, mark] = useState(revision ? JSON.stringify(data) : '');
  const [status, msg] = useState('');
  const [pendingAction, setPendingAction] = useState<null | { type: 'publish' } | { type: 'migrate'; list: StaffMember[] }>(null);

  const serialized = JSON.stringify(data);
  const dirty = serialized !== saved;
  const month = data.config.year + '-' + String(MONTHS.indexOf(data.config.month) + 1).padStart(2, '0');

  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = true;
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  async function save(publish: boolean) {
    wait(true);
    msg('');
    setPendingAction(null);
    try {
      const client = requireDb();
      const rows = data.staff
        .filter(s => !s.isInactive)
        .map(s => ({
          name: s.name,
          days: Object.fromEntries(
            shifts
              .filter(a => a.staffId === s.id && a.date.startsWith(month + '-'))
              .map(a => [a.date.slice(-2), a.shift])
          )
        }));
      if (publish && !rows.some(r => Object.keys(r.days).length)) {
        throw new Error('No duties to publish for this month.');
      }
      const next = await run(
        client.rpc('w208_save', {
          expected: rev,
          payload: data,
          period: publish ? month : null,
          snapshot: publish ? rows : null
        })
      );
      change(next);
      mark(serialized);
      msg(publish ? 'Published ' + month : 'Draft saved');
    } catch (e: any) {
      msg(e?.message || 'Connection failed. Please try again.');
    } finally {
      wait(false);
    }
  }

  function requestMigrate() {
    try {
      const list = JSON.parse(localStorage.getItem('hospital_ward_208_staff_v1') || 'null');
      if (!Array.isArray(list) || !list.length || !list.every(x => x.id && x.name)) {
        throw new Error('No previous directory on this browser and domain. Use Staff Directory to import CSV.');
      }
      setPendingAction({ type: 'migrate', list });
    } catch (e: any) {
      msg(e?.message || 'Unable to load browser directory.');
    }
  }

  return (
    <div className="no-print bg-slate-900 text-white px-5 py-3 flex flex-col gap-2 text-sm mb-4 rounded-xl">
      <div className="flex items-center flex-wrap gap-3">
        <Password />
        <strong>
          Ward 208 · {dirty ? 'Unsaved changes' : 'Saved'} · v{rev}
        </strong>
        <button type="button" className={button} disabled={busy} onClick={() => save(false)}>
          Save draft
        </button>
        <button
          type="button"
          className={button}
          disabled={busy}
          onClick={() => setPendingAction({ type: 'publish' })}
        >
          Save &amp; publish {month}
        </button>
        {!rev && !data.staff.length && (
          <button
            type="button"
            className="underline text-teal-300 hover:text-white cursor-pointer"
            onClick={requestMigrate}
          >
            Load previous staff from this browser
          </button>
        )}
        <span role="status" className="text-teal-200 font-medium">
          {busy ? 'Saving…' : status}
        </span>
      </div>

      {pendingAction?.type === 'publish' && (
        <div className="bg-slate-800 border border-teal-500/40 rounded-lg px-4 py-2.5 flex flex-wrap items-center justify-between gap-3">
          <span>
            Publish <strong>{month}</strong> to all Ward 208 members? This replaces any previous publication for this month.
          </span>
          <div className="flex gap-2">
            <button type="button" className={button} disabled={busy} onClick={() => save(true)}>
              Confirm publish
            </button>
            <button
              type="button"
              className="rounded-lg border border-slate-600 px-3 py-1.5 text-sm font-semibold text-slate-200 hover:bg-slate-700 cursor-pointer"
              onClick={() => setPendingAction(null)}
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      {pendingAction?.type === 'migrate' && (
        <div className="bg-slate-800 border border-amber-500/40 rounded-lg px-4 py-2.5 flex flex-wrap items-center justify-between gap-3">
          <span>Load {pendingAction.list.length} staff from this browser? Review before saving.</span>
          <div className="flex gap-2">
            <button
              type="button"
              className={button}
              onClick={() => {
                restore(pendingAction.list);
                setPendingAction(null);
                msg(`Loaded ${pendingAction.list.length} staff from browser.`);
              }}
            >
              Confirm load
            </button>
            <button
              type="button"
              className="rounded-lg border border-slate-600 px-3 py-1.5 text-sm font-semibold text-slate-200 hover:bg-slate-700 cursor-pointer"
              onClick={() => setPendingAction(null)}
            >
              Cancel
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

type PendingConfirm = {
  message: string;
  confirmLabel: string;
  runAction: () => Promise<void>;
};

export function Access({
  account,
  onAccountUpdated
}: {
  account: any;
  onAccountUpdated?: (patch: { name?: string; email?: string }) => void;
}) {
  const [members, list] = useState<any[]>([]);
  const [emails, setEmails] = useState<Record<string, string>>({});
  const [notice, msg] = useState('');
  const [warning, warn] = useState('');
  const [busy, wait] = useState(false);
  const [mode, show] = useState('');
  const [query, search] = useState('');
  const [pendingConfirm, setPendingConfirm] = useState<PendingConfirm | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  const [editEmail, setEditEmail] = useState('');

  async function load() {
    const client = requireDb();
    list(await run(client.from('w208_members').select('*').order('name')));
    try {
      setEmails((await adminCall({ action: 'list' })).emails || {});
      warn('');
    } catch (e: any) {
      warn(e?.message || 'Account service unavailable.');
    }
  }

  useEffect(() => {
    load().catch((e: any) => msg(e?.message || 'Failed to load members.'));
  }, []);

  async function perform(work: () => Promise<string>) {
    if (busy) return;
    wait(true);
    msg('');
    setPendingConfirm(null);
    try {
      const text = await work();
      msg(text);
      await load();
    } catch (e: any) {
      msg(e?.message || 'Action failed. Please try again.');
    } finally {
      wait(false);
    }
  }

  function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const fields = Object.fromEntries(new FormData(form)) as Record<string, string>;
    fields.name = (fields.name || '').trim();
    if (!fields.name) return msg('Enter a name.');
    const dest = fields.email || fields.id;
    const currentMode = mode;

    setPendingConfirm({
      message:
        `Grant ${fields.role} access to ${fields.name} (${dest})? ` +
        (fields.role === 'admin' ? 'Admins can manage every ward account and roster.' : ''),
      confirmLabel: currentMode === 'new' ? 'Create user' : 'Grant access',
      runAction: async () => {
        await perform(async () => {
          const client = requireDb();
          if (currentMode === 'new') {
            await adminCall({ action: 'create', ...fields });
          } else {
            await run(client.from('w208_members').insert(fields));
          }
          form.reset();
          show('');
          search('');
          return (
            'Access granted to ' +
            fields.name +
            '. ' +
            (currentMode === 'new' ? 'Share the initial password privately. No email was sent.' : '')
          );
        });
      }
    });
  }

  function requestUpdate(m: any, patch: Record<string, unknown>) {
    if (m.id === account?.id) return;
    const change = patch.name
      ? 'Rename to ' + patch.name
      : patch.role
      ? 'Change role to ' + patch.role
      : patch.enabled
      ? 'Restore access'
      : 'Suspend access';

    setPendingConfirm({
      message: `${change} for ${m.name} (${emails[m.id] || m.id})?`,
      confirmLabel: 'Confirm',
      runAction: async () => {
        await perform(async () => {
          const client = requireDb();
          await run(client.from('w208_members').update(patch).eq('id', m.id).select().single());
          setEditingId(null);
          return 'Ward access updated.';
        });
      }
    });
  }

  function requestProfileEdit(m: any) {
    const cleanName = editName.trim();
    const currentEmail = (emails[m.id] || (m.id === account?.id ? account?.email : '') || '').trim();
    const cleanEmail = editEmail.trim().toLowerCase();

    if (!cleanName || cleanName.length > 100) {
      msg('Name must be between 1 and 100 characters.');
      return;
    }
    if (cleanEmail && !/^\S+@[^@\s]+\.[^@\s]+$/.test(cleanEmail)) {
      msg('Enter a valid email address.');
      return;
    }

    const nameChanged = cleanName !== m.name;
    const emailChanged = Boolean(cleanEmail && cleanEmail !== currentEmail.toLowerCase());
    if (!nameChanged && !emailChanged) {
      setEditingId(null);
      return;
    }

    const changes: string[] = [];
    if (nameChanged) changes.push(`name to "${cleanName}"`);
    if (emailChanged) changes.push(`email to "${cleanEmail}"`);

    const isSelf = m.id === account?.id;
    setPendingConfirm({
      message:
        `Update ${changes.join(' and ')} for ${m.name}${isSelf ? ' (your admin account)' : ''}?` +
        (emailChanged ? ' The new email will be required on the next sign-in.' : ''),
      confirmLabel: 'Save changes',
      runAction: async () => {
        await perform(async () => {
          if (!isSelf && nameChanged && !emailChanged) {
            const client = requireDb();
            await run(client.from('w208_members').update({ name: cleanName }).eq('id', m.id).select().single());
          } else {
            const payload: Record<string, string> = { action: 'update', id: m.id, name: cleanName };
            if (emailChanged) payload.email = cleanEmail;
            await adminCall(payload);
          }

          if (isSelf) {
            onAccountUpdated?.({
              ...(nameChanged ? { name: cleanName } : {}),
              ...(emailChanged ? { email: cleanEmail } : {})
            });
          }

          setEditingId(null);
          return emailChanged
            ? `Updated ${cleanName}. Use ${cleanEmail} on the next sign-in.`
            : `Updated display name to ${cleanName}.`;
        });
      }
    });
  }

  const filtered = members.filter(m =>
    (m.name + ' ' + (emails[m.id] || (m.id === account?.id ? account?.email || '' : '')))
      .toLowerCase()
      .includes(query.trim().toLowerCase())
  );

  return (
    <div className="space-y-5">
      <section className={card}>
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex-1">
            <h2 className="font-bold text-xl">Ward access</h2>
            <p className="text-sm text-slate-500">
              {members.filter(m => m.enabled).length} active · {members.filter(m => !m.enabled).length} suspended
            </p>
          </div>
          <button
            type="button"
            disabled={busy}
            className={minor}
            onClick={() => load().catch((e: any) => msg(e?.message || 'Refresh failed.'))}
          >
            Refresh
          </button>
          <button
            type="button"
            disabled={busy}
            className={minor}
            onClick={() => {
              show('link');
              setPendingConfirm(null);
            }}
          >
            Link existing login
          </button>
          <button
            type="button"
            disabled={busy}
            className={button}
            onClick={() => {
              show('new');
              msg('');
              setPendingConfirm(null);
            }}
          >
            + Add new user
          </button>
        </div>

        {warning && (
          <p role="alert" className="text-amber-800 text-sm bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
            {warning}
          </p>
        )}

        {mode && (
          <form key={mode} onSubmit={submit} className="bg-slate-50 border rounded-xl p-4 space-y-4">
            <h3 className="font-bold">{mode === 'new' ? 'Create a login' : 'Link a verified Supabase account'}</h3>
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4 text-sm">
              <label>
                Full name
                <input required maxLength={100} className={field + ' block w-full mt-1'} name="name" />
              </label>
              {mode === 'new' ? (
                <>
                  <label>
                    Email
                    <input
                      required
                      type="email"
                      autoComplete="off"
                      name="email"
                      className={field + ' block w-full mt-1'}
                    />
                  </label>
                  <label>
                    Initial password
                    <input
                      required
                      minLength={12}
                      maxLength={72}
                      name="password"
                      type="password"
                      placeholder="At least 12 characters"
                      autoComplete="new-password"
                      className={field + ' block w-full mt-1'}
                    />
                  </label>
                </>
              ) : (
                <label>
                  Verified Auth UID
                  <input required name="id" className={field + ' block w-full mt-1'} />
                </label>
              )}
              <label>
                Access level
                <select name="role" className={field + ' block w-full mt-1'}>
                  <option value="staff">Staff</option>
                  <option value="admin">Administrator</option>
                </select>
              </label>
            </div>
            {mode === 'new' && (
              <label className="flex gap-2 items-center text-sm">
                <input type="checkbox" required />
                I verified the email belongs to this person. Login will be enabled immediately without a verification
                email.
              </label>
            )}
            <div className="flex gap-3">
              <button type="submit" disabled={busy} className={button}>
                {mode === 'new' ? 'Create user' : 'Grant access'}
              </button>
              <button
                type="button"
                disabled={busy}
                className={minor}
                onClick={() => {
                  show('');
                  setPendingConfirm(null);
                }}
              >
                Cancel
              </button>
            </div>
          </form>
        )}

        {pendingConfirm && (
          <div className="bg-teal-50 border border-teal-200 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3 text-sm">
            <span className="font-medium text-slate-800">{pendingConfirm.message}</span>
            <div className="flex gap-2">
              <button
                type="button"
                disabled={busy}
                className={button}
                onClick={() => pendingConfirm.runAction()}
              >
                {pendingConfirm.confirmLabel}
              </button>
              <button
                type="button"
                disabled={busy}
                className={minor}
                onClick={() => setPendingConfirm(null)}
              >
                Cancel
              </button>
            </div>
          </div>
        )}

        {(busy || notice) && (
          <p role="status" className="font-semibold text-teal-800 break-words text-sm">
            {busy ? 'Working…' : notice}
          </p>
        )}

        <input
          className={field + ' w-full sm:max-w-md'}
          type="search"
          placeholder="Search name or email"
          value={query}
          onChange={e => search(e.target.value)}
        />

        {filtered.map(m => {
          const isSelf = m.id === account?.id;
          const displayEmail = emails[m.id] || (isSelf ? account?.email : '') || '';
          const isEditing = editingId === m.id;

          return (
            <div className="border-t pt-4 space-y-3" key={m.id}>
              <div className="flex flex-wrap items-center gap-3">
                <div className="flex-1 min-w-48 break-words">
                  <strong>
                    {m.name} {isSelf ? '(you)' : ''}
                  </strong>
                  <div className="text-sm text-slate-500">{displayEmail || m.id}</div>
                </div>
                <span className="text-sm font-semibold capitalize">{m.role}</span>
                <span className={m.enabled ? 'text-teal-700 font-medium text-sm' : 'text-red-700 font-medium text-sm'}>
                  {m.enabled ? 'Active' : 'Suspended'}
                </span>
                <button
                  type="button"
                  disabled={busy}
                  className={minor}
                  onClick={() => {
                    if (isEditing) {
                      setEditingId(null);
                    } else {
                      setEditingId(m.id);
                      setEditName(m.name);
                      setEditEmail(displayEmail);
                      setPendingConfirm(null);
                      msg('');
                    }
                  }}
                >
                  {isEditing ? 'Close' : 'Edit'}
                </button>
                {!isSelf && (
                  <>
                    <button
                      type="button"
                      disabled={busy}
                      className={minor}
                      onClick={() => requestUpdate(m, { role: m.role === 'admin' ? 'staff' : 'admin' })}
                    >
                      Make {m.role === 'admin' ? 'staff' : 'admin'}
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      className={minor}
                      onClick={() => requestUpdate(m, { enabled: !m.enabled })}
                    >
                      {m.enabled ? 'Suspend' : 'Restore'}
                    </button>
                  </>
                )}
                {displayEmail && m.enabled && (
                  <button
                    type="button"
                    disabled={busy}
                    className={minor}
                    onClick={() => {
                      setPendingConfirm({
                        message: `Send password reset email to ${displayEmail}?`,
                        confirmLabel: 'Send reset link',
                        runAction: async () => {
                          await perform(async () => {
                            const client = requireDb();
                            await run(
                              client.auth.resetPasswordForEmail(displayEmail, { redirectTo: window.location.origin })
                            );
                            return 'Reset requested. Check the email inbox and spam folder.';
                          });
                        }
                      });
                    }}
                  >
                    Send reset link
                  </button>
                )}
              </div>

              {isEditing && (
                <form
                  onSubmit={e => {
                    e.preventDefault();
                    requestProfileEdit(m);
                  }}
                  className="bg-slate-50 border rounded-xl p-4 space-y-3"
                >
                  <div className="grid gap-3 sm:grid-cols-2 text-sm">
                    <label>
                      Display name
                      <input
                        required
                        maxLength={100}
                        className={field + ' block w-full mt-1'}
                        value={editName}
                        onChange={e => setEditName(e.target.value)}
                      />
                    </label>
                    <label>
                      Login email
                      <input
                        type="email"
                        maxLength={254}
                        className={field + ' block w-full mt-1'}
                        value={editEmail}
                        onChange={e => setEditEmail(e.target.value)}
                        placeholder="name@hospitals.gov.bh"
                      />
                    </label>
                  </div>
                  {isSelf && (
                    <p className="text-xs text-slate-500">
                      To prevent lockouts, you cannot demote or suspend your own admin account. Use Change password in
                      the top bar to update your password.
                    </p>
                  )}
                  <div className="flex gap-2">
                    <button type="submit" disabled={busy} className={button}>
                      Save changes
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      className={minor}
                      onClick={() => {
                        setEditingId(null);
                        setPendingConfirm(null);
                      }}
                    >
                      Cancel
                    </button>
                  </div>
                </form>
              )}
            </div>
          );
        })}
        {!filtered.length && <p className="text-sm text-slate-500">No matching members.</p>}
        <p className="text-xs text-slate-500">
          Suspension blocks ward data access and preserves prior requests. Roster entries are managed separately in
          Staff Directory.
        </p>
      </section>
      <Requests members={members} />
    </div>
  );
}

export function Requests({ members }: { members?: any[] }) {
  const [items, set] = useState<any[]>([]);
  const [status, setStatus] = useState('');

  async function load() {
    const client = requireDb();
    set(await run(client.from('w208_requests').select('*').order('created_at', { ascending: false })));
  }

  useEffect(() => {
    load().catch((e: any) => setStatus(e?.message || 'Unable to load requests.'));
  }, []);

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    setStatus('');
    const client = requireDb();
    await run(client.from('w208_requests').insert(Object.fromEntries(new FormData(form))));
    form.reset();
    await load();
  }

  async function decide(id: string, nextStatus: string) {
    setStatus('');
    const client = requireDb();
    await run(client.from('w208_requests').update({ status: nextStatus }).eq('id', id).select().single());
    await load();
  }

  return (
    <section className={card}>
      <div className="flex justify-between items-center">
        <h2 className="font-bold text-xl">Duty requests</h2>
        <button
          type="button"
          className={minor}
          onClick={() => load().catch((e: any) => setStatus(e?.message || 'Refresh failed.'))}
        >
          Refresh
        </button>
      </div>
      {status && (
        <p role="alert" className="text-red-700 text-sm">
          {status}
        </p>
      )}
      {members ? (
        <p className="text-sm text-slate-600">After approval, edit the roster and publish the revised month.</p>
      ) : (
        <form
          className="flex flex-wrap gap-2"
          onSubmit={e => submit(e).catch((err: any) => setStatus(err?.message || 'Submission failed.'))}
        >
          <input name="duty_date" className={field} type="date" required />
          <input
            name="request"
            className={field + ' flex-1'}
            required
            maxLength={400}
            placeholder="Requested shift or swap · no patient details"
          />
          <button type="submit" className={button}>
            Submit request
          </button>
        </form>
      )}
      {!items.length && <p className="text-sm text-slate-500">No requests to display.</p>}
      {items.map(r => (
        <div className="border-t pt-2 flex flex-wrap items-center gap-3 text-sm" key={r.id}>
          <strong>
            {members?.find(m => m.id === r.owner)?.name} {r.duty_date}
          </strong>
          <span className="flex-1 break-all">{r.request}</span>
          <span className="font-semibold">{r.status}</span>
          {members &&
            r.status === 'Pending' &&
            ['Approved', 'Declined'].map(s => (
              <button
                type="button"
                className={button}
                key={s}
                onClick={() => decide(r.id, s).catch((err: any) => setStatus(err?.message || 'Update failed.'))}
              >
                {s === 'Approved' ? 'Approve' : 'Decline'}
              </button>
            ))}
        </div>
      ))}
    </section>
  );
}
