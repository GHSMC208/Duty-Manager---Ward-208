import React, { useState, useEffect } from 'react';
import App from './App';
import { db, requireDb, run, logout } from './lib/cloudClient';
import { Requests } from './components/CloudControls';

const button =
  'rounded-lg bg-teal-700 px-4 py-2 text-sm font-bold text-white hover:bg-teal-800 disabled:opacity-50 cursor-pointer';
const field = 'border rounded-lg p-2 text-slate-900 bg-white min-w-0';
const card = 'bg-white text-slate-800 border rounded-2xl p-5 space-y-4 shadow-sm';

export default function Cloud() {
  const [session, set] = useState<any>();
  const [message, msg] = useState('');
  const [busy, wait] = useState(false);

  useEffect(() => {
    if (!db) return;
    const { data } = db.auth.onAuthStateChange(event => {
      if (event === 'SIGNED_OUT') set(null);
    });
    return () => data.subscription.unsubscribe();
  }, []);

  async function login(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    wait(true);
    msg('');
    try {
      const client = requireDb();
      const { user } = await run(
        client.auth.signInWithPassword({
          email: String(f.get('email')).trim(),
          password: String(f.get('password'))
        })
      );
      if (!user) throw new Error('Authentication failed.');
      const member = await run(client.from('w208_members').select('*').eq('id', user.id).maybeSingle());
      if (!member) throw new Error('Ward access is not enabled. Contact the supervisor.');
      const draft = member.role === 'admin' ? await run(client.from('w208_draft').select('*').single()) : null;
      set({ member: { ...member, email: user.email }, draft });
    } catch (err: any) {
      msg(err?.message || 'Sign in failed.');
      if (db) await db.auth.signOut({ scope: 'local' });
    } finally {
      wait(false);
    }
  }

  if (session) return session.draft ? <App initial={session.draft} account={session.member} /> : <Staff />;

  return (
    <main className="min-h-screen bg-slate-900 grid place-items-center p-5">
      <form onSubmit={login} className={card + ' w-full max-w-sm sm:p-8'}>
        <p className="font-bold text-teal-700 tracking-widest text-xs">CARDIAC CARE / WARD 208</p>
        <h1 className="text-3xl font-bold">Duty Manager</h1>
        <label className="block">
          Email
          <input className={field + ' w-full'} name="email" type="email" autoComplete="username" required />
        </label>
        <label className="block">
          Password
          <input className={field + ' w-full'} name="password" type="password" autoComplete="current-password" required />
        </label>
        <button className={button + ' w-full'} disabled={!db || busy}>
          {busy ? 'Signing in…' : 'Sign in'}
        </button>
        <p role="alert" className="text-red-700 text-sm">
          {db ? message : 'Configure both Supabase variables in Vercel and redeploy.'}
        </p>
        <p className="text-sm text-slate-500">Sign in again after a refresh. Contact your supervisor for access.</p>
      </form>
    </main>
  );
}

function Staff() {
  const [months, set] = useState<any[]>([]);
  const [idx, pick] = useState(0);
  const [errorMsg, setErrorMsg] = useState('');

  async function load() {
    setErrorMsg('');
    const client = requireDb();
    set(await run(client.from('w208_rosters').select('*').order('month', { ascending: false })));
    pick(0);
  }

  useEffect(() => {
    load().catch((e: any) => setErrorMsg(e?.message || 'Connection failed. Please try again.'));
  }, []);

  const roster = months[idx];
  const days = roster ? new Date(+roster.month.slice(0, 4), +roster.month.slice(-2), 0).getDate() : 0;

  return (
    <main className="p-5 space-y-5 max-w-screen-2xl mx-auto">
      <header className="flex items-center gap-4">
        <h1 className="flex-1 text-2xl font-bold">Ward 208 · Published duty</h1>
        <button
          className="text-sm font-semibold text-teal-700 hover:underline cursor-pointer"
          onClick={() => load().catch((e: any) => setErrorMsg(e?.message || 'Connection failed.'))}
        >
          Refresh
        </button>
        <button className={button} onClick={logout}>
          Sign out
        </button>
      </header>
      {errorMsg && (
        <p role="alert" className="text-sm text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
          {errorMsg}
        </p>
      )}
      {roster ? (
        <section className={card}>
          <select className={field} value={idx} onChange={e => pick(+e.target.value)}>
            {months.map((r, i) => (
              <option key={r.month} value={i}>
                {r.month}
              </option>
            ))}
          </select>
          <div className="overflow-auto">
            <table className="text-sm">
              <thead>
                <tr>
                  <th>Staff</th>
                  {Array.from({ length: days }, (_, i) => (
                    <th className="bg-slate-100 p-2" key={i}>
                      {i + 1}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {roster.rows.map((row: any, i: number) => (
                  <tr className="border-t" key={i}>
                    <th className="sticky left-0 bg-white text-left whitespace-nowrap p-2">{row.name}</th>
                    {Array.from({ length: days }, (_, j) => (
                      <td className="text-center border p-2" key={j}>
                        {row.days[String(j + 1).padStart(2, '0')] || '–'}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p>
            1 Morning · 2 Evening · 3 Night · W Off · L Leave · O Other leave · H Holiday · P Compensation leave ·
            O1–O3 On call · R Requested
          </p>
        </section>
      ) : (
        <p>No published schedule available.</p>
      )}
      <Requests />
    </main>
  );
}
