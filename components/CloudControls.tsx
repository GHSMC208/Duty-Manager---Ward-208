import React, { useState, useEffect } from 'react';
import { MONTHS } from '../constants';
import type { StaffMember, Assignment, RosterConfig } from '../types';
import { requireDb, run } from '../lib/cloudClient';

const button =
  'rounded-lg bg-teal-700 px-4 py-2 text-sm font-bold text-white hover:bg-teal-800 disabled:opacity-50 cursor-pointer';
const field = 'border rounded-lg p-2 text-slate-900 bg-white min-w-0';
const card = 'bg-white text-slate-800 border rounded-2xl p-5 space-y-4 shadow-sm';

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
  const [confirmPublish, setConfirmPublish] = useState(false);
  const [confirmMigrate, setConfirmMigrate] = useState<StaffMember[] | null>(null);

  const serialized = JSON.stringify(data);
  const dirty = serialized !== saved;
  const monthIdx = MONTHS.indexOf(data.config.month);
  const month = data.config.year + '-' + String((monthIdx >= 0 ? monthIdx : 0) + 1).padStart(2, '0');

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
    if (publish && !confirmPublish) {
      setConfirmPublish(true);
      return;
    }
    setConfirmPublish(false);
    wait(true);
    msg('');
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
      const next = await run<number>(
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

  function migrate() {
    try {
      const list = JSON.parse(localStorage.getItem('hospital_ward_208_staff_v1') || 'null');
      if (!Array.isArray(list) || !list.length || !list.every(x => x.id && x.name)) {
        throw new Error('No previous directory on this browser and domain. Use Staff Directory to import CSV.');
      }
      setConfirmMigrate(list);
    } catch (e: any) {
      msg(e?.message || 'Unable to load previous staff.');
    }
  }

  return (
    <div className="no-print bg-slate-900 text-white px-5 py-3 flex items-center flex-wrap gap-3 text-sm">
      <strong>
        Ward 208 · {dirty ? 'Unsaved changes' : 'Saved'} · v{rev}
      </strong>
      <button className={button} disabled={busy} onClick={() => save(false)}>
        Save draft
      </button>
      {confirmPublish ? (
        <span className="inline-flex items-center gap-2 bg-amber-950/80 border border-amber-500/40 px-3 py-1 rounded-lg text-xs">
          <span>Publish {month} to all Ward 208 members?</span>
          <button
            className="rounded bg-amber-500 px-2.5 py-1 text-slate-950 font-bold hover:bg-amber-400 cursor-pointer"
            disabled={busy}
            onClick={() => save(true)}
          >
            Confirm
          </button>
          <button
            className="rounded bg-slate-700 px-2.5 py-1 text-white hover:bg-slate-600 cursor-pointer"
            onClick={() => setConfirmPublish(false)}
          >
            Cancel
          </button>
        </span>
      ) : (
        <button className={button} disabled={busy} onClick={() => save(true)}>
          Save &amp; publish {month}
        </button>
      )}
      {!rev && !data.staff.length && !confirmMigrate && (
        <button className="underline text-teal-300 hover:text-teal-200 cursor-pointer" onClick={migrate}>
          Load previous staff from this browser
        </button>
      )}
      {confirmMigrate && (
        <span className="inline-flex items-center gap-2 bg-slate-800 border border-slate-600 px-3 py-1 rounded-lg text-xs">
          <span>Load {confirmMigrate.length} staff from this browser?</span>
          <button
            className="rounded bg-teal-600 px-2.5 py-1 text-white font-bold hover:bg-teal-500 cursor-pointer"
            onClick={() => {
              restore(confirmMigrate);
              setConfirmMigrate(null);
              msg('Loaded previous staff into draft. Review before saving.');
            }}
          >
            Load
          </button>
          <button
            className="rounded bg-slate-700 px-2.5 py-1 text-white hover:bg-slate-600 cursor-pointer"
            onClick={() => setConfirmMigrate(null)}
          >
            Cancel
          </button>
        </span>
      )}
      <span role="status" className="text-slate-300">
        {busy ? 'Saving…' : status}
      </span>
    </div>
  );
}

export function Requests({ members }: { members?: any[] }) {
  const [items, set] = useState<any[]>([]);
  const [errorMsg, setErrorMsg] = useState('');

  async function load() {
    setErrorMsg('');
    const client = requireDb();
    set(await run(client.from('w208_requests').select('*').order('created_at', { ascending: false })));
  }

  useEffect(() => {
    load().catch((e: any) => setErrorMsg(e?.message || 'Connection failed. Please try again.'));
  }, []);

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setErrorMsg('');
    const form = e.currentTarget;
    const client = requireDb();
    await run(client.from('w208_requests').insert(Object.fromEntries(new FormData(form))));
    form.reset();
    await load();
  }

  async function decide(id: string, status: string) {
    setErrorMsg('');
    const client = requireDb();
    await run(client.from('w208_requests').update({ status }).eq('id', id).select().single());
    await load();
  }

  return (
    <section className={card}>
      <div className="flex justify-between items-center">
        <h2 className="font-bold text-xl">Duty requests</h2>
        <button
          className="text-sm font-semibold text-teal-700 hover:underline cursor-pointer"
          onClick={() => load().catch((e: any) => setErrorMsg(e?.message || 'Connection failed.'))}
        >
          Refresh
        </button>
      </div>
      {errorMsg && (
        <p role="alert" className="text-sm text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
          {errorMsg}
        </p>
      )}
      {members ? (
        <p>After approval, edit the roster and publish the revised month.</p>
      ) : (
        <form
          className="flex flex-wrap gap-2"
          onSubmit={e => submit(e).catch((err: any) => setErrorMsg(err?.message || 'Failed to submit request.'))}
        >
          <input name="duty_date" className={field} type="date" required />
          <input
            name="request"
            className={field + ' flex-1'}
            required
            maxLength={400}
            placeholder="Requested shift or swap · no patient details"
          />
          <button className={button}>Submit request</button>
        </form>
      )}
      {!items.length && <p>No requests to display.</p>}
      {items.map(r => (
        <div className="border-t pt-2 flex flex-wrap gap-3 items-center" key={r.id}>
          <strong>
            {members?.find(m => m.id === r.owner)?.name} {r.duty_date}
          </strong>
          <span className="flex-1 break-all">{r.request}</span>
          <span className="font-semibold text-xs uppercase">{r.status}</span>
          {members &&
            r.status === 'Pending' &&
            ['Approved', 'Declined'].map(s => (
              <button
                className={button}
                key={s}
                onClick={() =>
                  decide(r.id, s).catch((err: any) => setErrorMsg(err?.message || 'Failed to update request.'))
                }
              >
                {s === 'Approved' ? 'Approve' : 'Decline'}
              </button>
            ))}
        </div>
      ))}
    </section>
  );
}

export function Access() {
  const [members, list] = useState<any[]>([]);
  const [errorMsg, setErrorMsg] = useState('');
  const [pendingAction, setPendingAction] = useState<{ id: string; values: any; label: string } | null>(null);

  async function load() {
    setErrorMsg('');
    const client = requireDb();
    list(await run(client.from('w208_members').select('*').order('name')));
  }

  useEffect(() => {
    load().catch((e: any) => setErrorMsg(e?.message || 'Connection failed. Please try again.'));
  }, []);

  async function add(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setErrorMsg('');
    const form = e.currentTarget;
    const client = requireDb();
    await run(client.from('w208_members').insert(Object.fromEntries(new FormData(form))));
    form.reset();
    await load();
  }

  async function update(id: string, values: any) {
    setErrorMsg('');
    const client = requireDb();
    await run(client.from('w208_members').update(values).eq('id', id).select().single());
    setPendingAction(null);
    await load();
  }

  return (
    <div className="space-y-5">
      <Requests members={members} />
      <section className={card}>
        <h2 className="font-bold text-xl">Ward access</h2>
        <p>
          Create each login in Supabase Authentication first. Verify the UID and name before granting access. Staff
          Directory entries alone do not grant access.
        </p>
        {errorMsg && (
          <p role="alert" className="text-sm text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
            {errorMsg}
          </p>
        )}
        <form
          className="flex flex-wrap gap-2"
          onSubmit={e => add(e).catch((err: any) => setErrorMsg(err?.message || 'Failed to grant access.'))}
        >
          <input required className={field + ' flex-1'} placeholder="Supabase Auth user UID" name="id" />
          <input required className={field} name="name" placeholder="Full name" />
          <select className={field} name="role">
            <option>staff</option>
            <option>admin</option>
          </select>
          <button className={button}>Grant access</button>
        </form>
        {members.map(m => (
          <div className="flex flex-wrap items-center gap-3 border-t pt-2" key={m.id}>
            <span className="flex-1">
              {m.name} · {m.role} · {m.enabled ? 'Active' : 'Suspended'}
              <small className="block text-slate-500">{m.id}</small>
            </span>
            {pendingAction?.id === m.id ? (
              <div className="flex items-center gap-2">
                <span className="text-xs font-semibold text-amber-800">Confirm {pendingAction.label}?</span>
                <button
                  className={button}
                  onClick={() =>
                    update(m.id, pendingAction.values).catch((err: any) =>
                      setErrorMsg(err?.message || 'Failed to update access.')
                    )
                  }
                >
                  Confirm
                </button>
                <button
                  className="rounded-lg bg-slate-200 px-3 py-2 text-sm font-bold text-slate-700 hover:bg-slate-300 cursor-pointer"
                  onClick={() => setPendingAction(null)}
                >
                  Cancel
                </button>
              </div>
            ) : (
              <>
                <button
                  className={button}
                  onClick={() =>
                    setPendingAction({
                      id: m.id,
                      values: { role: m.role === 'admin' ? 'staff' : 'admin' },
                      label: `make ${m.role === 'admin' ? 'staff' : 'admin'}`
                    })
                  }
                >
                  Make {m.role === 'admin' ? 'staff' : 'admin'}
                </button>
                <button
                  className={button}
                  onClick={() =>
                    setPendingAction({
                      id: m.id,
                      values: { enabled: !m.enabled },
                      label: m.enabled ? 'suspend' : 'enable'
                    })
                  }
                >
                  {m.enabled ? 'Suspend' : 'Enable'}
                </button>
              </>
            )}
          </div>
        ))}
      </section>
    </div>
  );
}
