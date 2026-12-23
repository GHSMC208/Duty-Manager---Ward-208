/// <reference types="vite/client" />
import React, { useState, useEffect } from 'react';
import App from './App';
import { db, dbConfigError, requireDb, run, PASSWORD_RESET_REDIRECT_URL } from './lib/cloudClient';
import { Password } from './components/CloudControls';
import { StaffAccountDashboard } from './components/StaffAccountDashboard';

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
      if (db) await db.auth.signOut({ scope: 'local' }).catch(() => {});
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

  const isAiStudioPreview =
    typeof window !== 'undefined' &&
    (/\.run\.app$/i.test(window.location.hostname) || window.location.hostname === 'localhost');

  const missingDbNotice =
    dbConfigError ||
    (isAiStudioPreview
      ? 'To sign in from AI Studio App Preview, open Settings → Secrets and add VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY (the same public values from your Supabase / Vercel project), then reload the preview.'
      : 'Configure VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY in your environment variables and redeploy.');

  if (db && isRecoveryFlow()) return <Password recovery />;
  if (session) return session.draft ? <App initial={session.draft} account={session.member} /> : <StaffAccountDashboard account={session.member} />;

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
          {(db ? message : missingDbNotice) && (
            <p role="alert" className="text-red-700 text-sm">
              {db ? message : missingDbNotice}
            </p>
          )}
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
          {(db ? message : missingDbNotice) && (
            <p role="alert" className="text-red-700 text-sm">
              {db ? message : missingDbNotice}
            </p>
          )}
          <p className="text-sm text-slate-500">Sign in again after a refresh. Contact your supervisor for access.</p>
        </form>
      )}
    </main>
  );
}
