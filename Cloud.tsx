/// <reference types="vite/client" />
import React, { useState, useEffect } from 'react';
import App from './App';
import { db, requireDb, run, logout, PASSWORD_RESET_REDIRECT_URL } from './lib/cloudClient';
import { Password, Requests } from './components/CloudControls';

const button =
  'rounded-lg bg-teal-700 px-4 py-2 text-sm font-bold text-white hover:bg-teal-800 disabled:opacity-50 cursor-pointer';
const field = 'border rounded-lg p-2 text-slate-900 bg-white min-w-0';
const card = 'bg-white text-slate-800 border rounded-2xl p-5 space-y-4 shadow-sm';

function isRecoveryFlow(): boolean {
  const hashParams = new URLSearchParams(window.location.hash.slice(1));
  const queryParams = new URLSearchParams(window.location.search);
  return (
    hashParams.get('type') === 'recovery' ||
    queryParams.get('type') === 'recovery' ||
    Boolean(queryParams.get('code'))
  );
}

function readAuthUrlError(): string {
  const hashParams = new URLSearchParams(window.location.hash.slice(1));
  const queryParams = new URLSearchParams(window.location.search);
  const rawError =
    hashParams.get('error_description') ||
    queryParams.get('error_description') ||
    hashParams.get('error') ||
    queryParams.get('error');
  return rawError ? rawError.replace(/\+/g, ' ') : '';
}

export default function Cloud() {
  const [session, set] = useState<any>();
  const [message, msg] = useState(() => readAuthUrlError());
  const [notice, setNotice] = useState('');
  const [busy, wait] = useState(false);
  const [forgotMode, setForgotMode] = useState(false);
  const [emailInput, setEmailInput] = useState('');
  const [resetCooldown, setResetCooldown] = useState(0);

  useEffect(() => {
    if (resetCooldown <= 0) return;
    const t = window.setInterval(() => {
      setResetCooldown(prev => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => window.clearInterval(t);
  }, [resetCooldown]);

  useEffect(() => {
    if (readAuthUrlError()) {
      window.history.replaceState(null, '', window.location.pathname);
    }
  }, []);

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
    setNotice('');
    try {
      const client = requireDb();
      const { user } = await run(
        client.auth.signInWithPassword({
          email: String(f.get('email')).trim(),
          password: String(f.get('password'))
        })
      );
      const member = await run(client.from('w208_members').select('*').eq('id', user.id).maybeSingle());
      if (!member) throw new Error('Ward access is not enabled. Contact the supervisor.');
      const draft = member.role === 'admin' ? await run(client.from('w208_draft').select('*').single()) : null;
      set({ member: { ...member, email: user.email }, draft });
    } catch (err: any) {
      msg(err?.message || 'Sign in failed. Please try again.');
      if (db) await db.auth.signOut({ scope: 'local' });
    } finally {
      wait(false);
    }
  }

  async function requestPasswordReset(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (resetCooldown > 0) return;
    const cleanEmail = emailInput.trim();
    if (!cleanEmail) {
      msg('Please enter your ward email address.');
      return;
    }
    wait(true);
    msg('');
    setNotice('');
    try {
      const client = requireDb();
      await run(client.auth.resetPasswordForEmail(cleanEmail, { redirectTo: PASSWORD_RESET_REDIRECT_URL }));
      setResetCooldown(60);
      setNotice('If an account exists for that email, a password reset link has been sent. Check your inbox and spam folder.');
    } catch (err: any) {
      const raw = String(err?.message || '');
      if (/rate limit|over_email_send_rate_limit|429/i.test(raw)) {
        msg(
          'Email sending limit reached (Supabase default allows 2 reset emails per hour). Wait about an hour, configure custom SMTP in Supabase Auth settings, or ask a Ward 208 administrator to set your password directly in User Control.'
        );
      } else {
        msg(raw || 'Unable to send password reset email. Please try again.');
      }
    } finally {
      wait(false);
    }
  }

  if (db && isRecoveryFlow()) return <Password recovery />;
  if (session) return session.draft ? <App initial={session.draft} account={session.member} /> : <Staff />;

  return (
    <main className="min-h-screen bg-slate-900 grid place-items-center p-5">
      {forgotMode ? (
        <form onSubmit={requestPasswordReset} className={card + ' w-full max-w-sm sm:p-8'}>
          <p className="font-bold text-teal-700 tracking-widest text-xs">CARDIAC CARE / WARD 208</p>
          <h1 className="text-2xl font-bold">Reset password</h1>
          <p className="text-sm text-slate-600">
            Enter your registered email address and we will send you a link to set a new password.
          </p>
          <label className="block">
            Email
            <input
              className={field + ' w-full mt-1'}
              name="email"
              type="email"
              autoComplete="username"
              value={emailInput}
              onChange={e => setEmailInput(e.target.value)}
              placeholder="Enter your email address"
              required
            />
          </label>
          <button type="submit" className={button + ' w-full'} disabled={!db || busy || resetCooldown > 0}>
            {busy ? 'Sending link…' : resetCooldown > 0 ? `Wait ${resetCooldown}s before resending` : 'Send reset link'}
          </button>
          <button
            type="button"
            className="w-full text-sm font-semibold text-teal-700 hover:underline cursor-pointer"
            onClick={() => {
              setForgotMode(false);
              msg('');
              setNotice('');
            }}
          >
            Back to sign in
          </button>
          {notice && (
            <p role="status" className="text-teal-700 text-sm font-medium bg-teal-50 border border-teal-200 rounded-lg p-3">
              {notice}
            </p>
          )}
          <p role="alert" className="text-red-700 text-sm">
            {db ? message : 'Configure both Supabase variables in Vercel and redeploy.'}
          </p>
        </form>
      ) : (
        <form onSubmit={login} className={card + ' w-full max-w-sm sm:p-8'}>
          <p className="font-bold text-teal-700 tracking-widest text-xs">CARDIAC CARE / WARD 208</p>
          <h1 className="text-3xl font-bold">Duty Manager</h1>
          <label className="block">
            Email
            <input
              className={field + ' w-full mt-1'}
              name="email"
              type="email"
              autoComplete="username"
              value={emailInput}
              onChange={e => setEmailInput(e.target.value)}
              required
            />
          </label>
          <label className="block">
            <span className="flex items-center justify-between">
              <span>Password</span>
              <button
                type="button"
                className="text-xs font-semibold text-teal-700 hover:underline cursor-pointer"
                onClick={() => {
                  setForgotMode(true);
                  msg('');
                  setNotice('');
                }}
              >
                Forgot password?
              </button>
            </span>
            <input
              className={field + ' w-full mt-1'}
              name="password"
              type="password"
              autoComplete="current-password"
              required
            />
          </label>
          <button type="submit" className={button + ' w-full'} disabled={!db || busy}>
            {busy ? 'Signing in…' : 'Sign in'}
          </button>
          <p role="alert" className="text-red-700 text-sm">
            {db ? message : 'Configure both Supabase variables in Vercel and redeploy.'}
          </p>
          <p className="text-sm text-slate-500">Sign in again after a refresh. Contact your supervisor for access.</p>
        </form>
      )}
    </main>
  );
}

function getPeriodKey(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
}

function formatPeriodLabel(periodKey: string): string {
  const [y, m] = periodKey.split('-').map(Number);
  if (!y || !m) return periodKey;
  return new Date(y, m - 1, 1).toLocaleString('en-US', { month: 'long', year: 'numeric' });
}

function Staff() {
  const [months, set] = useState<any[]>([]);
  const [selectedMonthKey, setSelectedMonthKey] = useState<string>('');
  const [error, setError] = useState('');

  const now = new Date();
  const prevKey = getPeriodKey(new Date(now.getFullYear(), now.getMonth() - 1, 1));
  const currKey = getPeriodKey(new Date(now.getFullYear(), now.getMonth(), 1));
  const nextKey = getPeriodKey(new Date(now.getFullYear(), now.getMonth() + 1, 1));

  async function load() {
    setError('');
    const client = requireDb();
    const list = await run(client.from('w208_rosters').select('*').order('month', { ascending: false }));
    set(list || []);
    if (Array.isArray(list) && list.length) {
      const hasCurr = list.some((r: any) => r.month === currKey);
      const hasPrev = list.some((r: any) => r.month === prevKey);
      const hasNext = list.some((r: any) => r.month === nextKey);
      setSelectedMonthKey(prev => {
        if (prev && list.some((r: any) => r.month === prev)) return prev;
        if (hasCurr) return currKey;
        if (hasNext) return nextKey;
        if (hasPrev) return prevKey;
        return list[0].month;
      });
    }
  }

  useEffect(() => {
    load().catch((e: any) => setError(e?.message || 'Unable to load published rota.'));
  }, []);

  const byMonth = Object.fromEntries(months.map(r => [r.month, r]));
  const threeSlots = [
    { key: prevKey, title: 'Previous Month', fallbackStatus: 'Not published' },
    { key: currKey, title: 'Current Ongoing Month', fallbackStatus: 'Not published yet' },
    { key: nextKey, title: 'Next Scheduling Month', fallbackStatus: 'Pending release by supervisor' }
  ];

  const roster = byMonth[selectedMonthKey] || months[0];
  const days = roster ? new Date(+roster.month.slice(0, 4), +roster.month.slice(-2), 0).getDate() : 0;

  return (
    <main className="p-5 space-y-5 max-w-screen-2xl mx-auto">
      <header className="flex flex-wrap items-center gap-4">
        <h1 className="flex-1 text-2xl font-bold">Ward 208 · Published duty</h1>
        <Password />
        <button
          type="button"
          className="text-sm font-semibold rounded-lg border px-3 py-2 bg-white text-slate-700 hover:bg-slate-100 cursor-pointer"
          onClick={() => load().catch((e: any) => setError(e?.message || 'Refresh failed.'))}
        >
          Refresh
        </button>
        <button type="button" className={button} onClick={logout}>
          Sign out
        </button>
      </header>
      {error && (
        <p role="alert" className="text-red-700 text-sm bg-red-50 border border-red-200 rounded-lg px-4 py-2">
          {error}
        </p>
      )}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
        {threeSlots.map(slot => {
          const available = Boolean(byMonth[slot.key]);
          const isSelected = roster?.month === slot.key;
          return (
            <button
              key={slot.key}
              type="button"
              disabled={!available}
              onClick={() => available && setSelectedMonthKey(slot.key)}
              className={`text-left rounded-2xl border p-4 transition ${
                isSelected
                  ? 'bg-teal-50 border-teal-500 ring-2 ring-teal-500/20'
                  : available
                  ? 'bg-white border-slate-200 hover:border-teal-300 cursor-pointer'
                  : 'bg-slate-50 border-slate-200/80 opacity-75 cursor-not-allowed'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">{slot.title}</span>
                <span
                  className={`text-[11px] font-semibold px-2 py-0.5 rounded-md ${
                    available
                      ? 'bg-emerald-100 text-emerald-800'
                      : 'bg-amber-100 text-amber-800'
                  }`}
                >
                  {available ? 'Released' : slot.fallbackStatus}
                </span>
              </div>
              <div className="text-lg font-bold text-slate-900 mt-1">{formatPeriodLabel(slot.key)}</div>
            </button>
          );
        })}
      </div>
      {roster ? (
        <section className={card}>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="font-bold text-lg text-slate-900">{formatPeriodLabel(roster.month)}</h2>
            {months.length > 0 && (
              <select
                className={field}
                value={roster.month}
                onChange={e => setSelectedMonthKey(e.target.value)}
              >
                {months.map(r => (
                  <option key={r.month} value={r.month}>
                    {formatPeriodLabel(r.month)}
                    {r.month === currKey
                      ? ' (Current Ongoing)'
                      : r.month === prevKey
                      ? ' (Previous)'
                      : r.month === nextKey
                      ? ' (Next · Released)'
                      : ''}
                  </option>
                ))}
              </select>
            )}
          </div>
          <div className="overflow-auto max-h-[75vh] print:max-h-none print:overflow-visible">
            <table className="shift-grid-table text-sm border-collapse w-full">
              <thead>
                <tr>
                  <th className="sticky top-0 left-0 z-20 print:static bg-slate-100 text-slate-800 text-left p-2 shadow-[inset_0_-1px_0_0_rgba(148,163,184,0.45)] print:shadow-none print-header-personnel">
                    Staff
                  </th>
                  {Array.from({ length: days }, (_, i) => (
                    <th
                      className="sticky top-0 z-10 print:static bg-slate-100 text-slate-800 p-2 tabular-nums shadow-[inset_0_-1px_0_0_rgba(148,163,184,0.45)] print:shadow-none print-header-day"
                      key={i}
                    >
                      {i + 1}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {roster.rows.map((row: any, i: number) => (
                  <tr className="border-t border-slate-200" key={i}>
                    <th className="sticky left-0 print:static bg-white text-slate-900 text-left whitespace-nowrap p-2 font-semibold print-cell-personnel">{row.name}</th>
                    {Array.from({ length: days }, (_, j) => {
                      const code = row.days[String(j + 1).padStart(2, '0')] || '';
                      const softTint =
                        code === '1' || code === '1S' || code === 'R1'
                          ? 'bg-sky-50 text-sky-950'
                          : code === '2' || code === 'R2'
                          ? 'bg-amber-100/75 text-amber-950'
                          : code === '3' || code === 'R3'
                          ? 'bg-slate-200/90 text-slate-950 font-bold'
                          : code === 'L'
                          ? 'bg-rose-100/80 text-rose-900'
                          : code === 'O'
                          ? 'bg-violet-100/75 text-violet-900'
                          : code === 'H'
                          ? 'bg-rose-50 text-rose-800'
                          : code === 'P'
                          ? 'bg-teal-100/70 text-teal-900'
                          : code === 'W' || code === 'RW'
                          ? 'bg-white text-slate-500'
                          : 'bg-white text-slate-400';
                      return (
                        <td
                          className={`text-center border border-slate-200/90 p-2 font-semibold tabular-nums ${softTint} ${code ? `shift-cell-${code}` : 'shift-cell--'}`}
                          key={j}
                        >
                          {code || '–'}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="text-xs text-slate-600">
            1 Morning · 2 Evening · 3 Night · W Off · L Leave · O Other leave · H Holiday · P Compensation leave ·
            O1–O3 On call · R Requested
          </p>
        </section>
      ) : (
        <p className="text-slate-600">No published schedule available.</p>
      )}
      <Requests />
    </main>
  );
}
