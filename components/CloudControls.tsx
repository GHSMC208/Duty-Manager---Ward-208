import React, { useState, useEffect } from 'react';
import { MONTHS } from '../constants';
import { ShiftType, type StaffMember, type Assignment, type RosterConfig, type AnnualLeavePlanData } from '../types';
import { requireDb, run, logout, PASSWORD_RESET_REDIRECT_URL } from '../lib/cloudClient';
import {
  DUTY_SWAP_INBOX_KEY,
  buildSharedSwapInboxItems,
  isDutySwapRequestText,
  isSwapResponseRow,
  parseDutySwapRequest,
  resolvePeerStatusForSwap,
  type RawDutyRequestRow
} from '../lib/dutySwapUtils';

export interface ApprovedDutyRequestInput {
  ownerId?: string;
  ownerName?: string;
  ownerEmail?: string;
  dutyDate: string;
  requestText: string;
}

export interface ApprovedDutyApplyResult {
  applied: boolean;
  reason?: 'already_released' | 'not_future_month' | 'staff_not_found' | 'shift_unrecognized' | 'invalid_date';
  staffId?: string;
  staffName?: string;
  shift?: ShiftType;
  displayCode?: string;
  year?: number;
  monthName?: string;
  monthKey?: string;
}

export interface ApprovedDutySwapInput {
  ownerId?: string;
  ownerName?: string;
  ownerEmail?: string;
  dutyDate: string;
  requestText: string;
}

export interface ApprovedDutySwapApplyResult {
  applied: boolean;
  reason?: 'invalid_swap' | 'staff_not_found';
  party1Name?: string;
  party2Name?: string;
  date1?: string;
  date2?: string;
  year?: number;
  monthName?: string;
  monthKey?: string;
  isReleasedMonth?: boolean;
}

const normalizeStaffMatchName = (value?: string) =>
  (value || '')
    .toLowerCase()
    .replace(/^\((msa|ws|ha|cp)\)\s*/i, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

export function findStaffMemberForRequest(
  staffList: StaffMember[],
  ownerName?: string,
  ownerEmail?: string
): StaffMember | null {
  if (!Array.isArray(staffList) || staffList.length === 0) return null;
  const pools = [staffList.filter(s => !s.isInactive), staffList];
  const targetEmail = (ownerEmail || '').trim().toLowerCase();
  const targetName = normalizeStaffMatchName(ownerName);

  for (const pool of pools) {
    if (targetEmail) {
      const byEmail = pool.find(s => (s.email || '').trim().toLowerCase() === targetEmail);
      if (byEmail) return byEmail;
    }
    if (targetName) {
      const exact = pool.find(s => normalizeStaffMatchName(s.name) === targetName);
      if (exact) return exact;

      const partial = pool.find(s => {
        const sn = normalizeStaffMatchName(s.name);
        return sn && (sn.includes(targetName) || targetName.includes(sn));
      });
      if (partial) return partial;

      const targetTokens = targetName.split(' ').filter(t => t.length >= 2);
      if (targetTokens.length >= 2) {
        const byTokens = pool.find(s => {
          const staffTokens = new Set(normalizeStaffMatchName(s.name).split(' ').filter(Boolean));
          return targetTokens.every(tok => staffTokens.has(tok));
        });
        if (byTokens) return byTokens;
      }
    }
  }
  return null;
}

export function parseRequestedDutyShift(reqText: string): { shift: ShiftType; displayCode: string } | null {
  const mainPart = (reqText || '').split(/\s+[—–-]\s+/)[0].trim();
  if (!mainPart) return null;
  if (/duty\s+exchange|shift\s+swap|\bswap\b/i.test(mainPart)) return null;

  if (/\((R?W)\)/i.test(mainPart) || /^R?W$/i.test(mainPart) || /\b(requested\s+)?off\b/i.test(mainPart)) {
    return { shift: ShiftType.RequestedOff, displayCode: 'W (Requested Off)' };
  }
  if (/\((R?1)\)/i.test(mainPart) || /^R?1$/i.test(mainPart) || /\bmorning\b/i.test(mainPart)) {
    return { shift: ShiftType.RequestedMorning, displayCode: '1 (Requested Morning)' };
  }
  if (/\((R?2)\)/i.test(mainPart) || /^R?2$/i.test(mainPart) || /\bevening\b/i.test(mainPart)) {
    return { shift: ShiftType.RequestedEvening, displayCode: '2 (Requested Evening)' };
  }
  if (/\((R?3)\)/i.test(mainPart) || /^R?3$/i.test(mainPart) || /\bnight\b/i.test(mainPart)) {
    return { shift: ShiftType.RequestedNight, displayCode: '3 (Requested Night)' };
  }
  if (/\((P)\)/i.test(mainPart) || /^P$/i.test(mainPart) || /\bcomp(ensation)?\s+leave\b/i.test(mainPart)) {
    return { shift: ShiftType.CompensationLeave, displayCode: 'P (Comp Leave)' };
  }
  if (/\((H)\)/i.test(mainPart) || /^H$/i.test(mainPart) || /\bpublic\s+holiday\b/i.test(mainPart)) {
    return { shift: ShiftType.PublicHoliday, displayCode: 'H (Public Holiday)' };
  }
  if (/\((O)\)/i.test(mainPart) || /^O$/i.test(mainPart) || /\bother\s+leave\b/i.test(mainPart)) {
    return { shift: ShiftType.OtherLeave, displayCode: 'O (Other Leave)' };
  }
  if (/\((L)\)/i.test(mainPart) || /^L$/i.test(mainPart) || /\bleave\b/i.test(mainPart)) {
    return { shift: ShiftType.Leave, displayCode: 'L (Leave)' };
  }
  return null;
}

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

    if (pw.length < 6 || pw.length > 72) {
      setError('Password must be between 6 and 72 characters.');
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
        const code = queryParams.get('code');

        if (accessToken && refreshToken) {
          await run(client.auth.setSession({ access_token: accessToken, refresh_token: refreshToken }));
        } else if (tokenHash) {
          await run(client.auth.verifyOtp({ token_hash: tokenHash, type: 'recovery' }));
        } else if (code) {
          await run(client.auth.exchangeCodeForSession(code));
        } else {
          throw new Error('This password reset link is invalid or has expired. Request a new reset email.');
        }
        window.history.replaceState(null, '', window.location.pathname);
      }

      let keptSame = false;
      try {
        await run(client.auth.updateUser({ password: pw }));
      } catch (updateErr: any) {
        const msgText = String(updateErr?.message || '');
        if (/different from the old password|same password|same_password/i.test(msgText)) {
          keptSame = true;
        } else {
          throw updateErr;
        }
      }
      setSuccess(keptSame ? 'Current password kept.' : 'Password updated.');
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
        <p className="text-xs text-slate-500">
          Enter a new password (6–72 characters), or re-enter your current password to keep it.
        </p>
        {(['password', 'again'] as const).map((n, i) => (
          <input
            key={n}
            className={field + ' w-full'}
            required
            name={n}
            type="password"
            minLength={6}
            maxLength={72}
            autoComplete="new-password"
            placeholder={i ? 'Repeat password' : 'New password · 6+ characters'}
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
  restore,
  flushRef,
  publishRef,
  unpublishRef,
  onPublishedMonthsChange
}: {
  data: {
    staff: StaffMember[];
    config: RosterConfig;
    assignments: Assignment[];
    ward: any;
    users: any[];
    annualLeavePlan?: AnnualLeavePlanData;
  };
  revision: number;
  shifts: Assignment[];
  restore: (s: StaffMember[]) => void;
  flushRef?: React.MutableRefObject<(() => Promise<boolean>) | null>;
  publishRef?: React.MutableRefObject<((periodOverride?: string) => Promise<{ ok: boolean; error?: string }>) | null>;
  unpublishRef?: React.MutableRefObject<((periodOverride?: string) => Promise<{ ok: boolean; error?: string }>) | null>;
  onPublishedMonthsChange?: (months: Record<string, string>) => void;
}) {
  const serialized = JSON.stringify(data);
  const [rev, change] = useState(revision);
  const [busy, wait] = useState(false);
  const [saved, mark] = useState(serialized);
  const [status, msg] = useState('');
  const [isError, setIsError] = useState(false);
  const [publishedMap, setPublishedMap] = useState<Record<string, string>>({});
  const [pendingAction, setPendingAction] = useState<
    null | { type: 'publish' } | { type: 'unpublish' } | { type: 'migrate'; list: StaffMember[] }
  >(null);

  const dirty = serialized !== saved;
  const month = data.config.year + '-' + String(MONTHS.indexOf(data.config.month) + 1).padStart(2, '0');

  // Refs keep latest state accessible to serialized async saves and pre-logout flush
  const revRef = React.useRef(revision);
  const dataRef = React.useRef(data);
  const shiftsRef = React.useRef(shifts);
  const serializedRef = React.useRef(serialized);
  const savedRef = React.useRef(saved);
  const inFlightRef = React.useRef<Promise<{ ok: boolean; error?: string }> | null>(null);
  const queuedSaveRef = React.useRef(false);
  const autoSavePausedRef = React.useRef(false);
  const timerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const publishedMapRef = React.useRef<Record<string, string>>({});
  const onPublishedMonthsChangeRef = React.useRef(onPublishedMonthsChange);

  dataRef.current = data;
  shiftsRef.current = shifts;
  serializedRef.current = serialized;
  savedRef.current = saved;
  onPublishedMonthsChangeRef.current = onPublishedMonthsChange;

  const refreshPublishedMonths = React.useCallback(async () => {
    try {
      const client = requireDb();
      const list = await run(client.from('w208_rosters').select('month,published_at,rows').order('month', { ascending: false }));
      const nextMap: Record<string, string> = {};
      if (Array.isArray(list)) {
        for (const item of list) {
          if (item?.month && /^\d{4}-\d{2}$/.test(item.month) && Array.isArray(item.rows) && item.rows.length > 0) {
            nextMap[item.month] = item.published_at || new Date().toISOString();
          }
        }
      }
      publishedMapRef.current = nextMap;
      setPublishedMap(nextMap);
      onPublishedMonthsChangeRef.current?.(nextMap);
    } catch {
      // Ignore non-fatal metadata read errors when offline/unconfigured
    }
  }, []);

  useEffect(() => {
    void refreshPublishedMonths();
  }, [refreshPublishedMonths]);

  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = true;
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  const executeSave = React.useCallback(
    async (publish: boolean, isAuto = false, periodOverride?: string): Promise<{ ok: boolean; error?: string }> => {
      if (timerRef.current) {
        clearTimeout(timerRef.current);
        timerRef.current = null;
      }

      if (inFlightRef.current) {
        if (!publish) {
          queuedSaveRef.current = true;
          return inFlightRef.current;
        }
        await inFlightRef.current;
      }

      const runSave = async (): Promise<{ ok: boolean; error?: string }> => {
        const snapData = dataRef.current;
        const snapSerialized = serializedRef.current;
        const snapShifts = shiftsRef.current;
        const snapMonth =
          periodOverride ||
          snapData.config.year + '-' + String(MONTHS.indexOf(snapData.config.month) + 1).padStart(2, '0');

        if (!publish && isAuto && snapSerialized === savedRef.current) {
          return { ok: true };
        }

        wait(true);
        setIsError(false);
        if (!isAuto) msg('');
        setPendingAction(null);

        try {
          const client = requireDb();
          const wardLabel = snapData.config.wardName || snapData.ward?.code || snapData.ward?.name || 'Ward 208';
          const monthHolidays = (snapData.config.holidays || []).filter((h: string) => h.startsWith(snapMonth + '-'));
          const rows = snapData.staff
            .filter(s => !s.isInactive)
            .map(s => ({
              id: s.id,
              name: s.name,
              email: s.email || '',
              jobTitle: s.jobTitle || '',
              phone: s.phone || '',
              licenseNumber: s.licenseNumber || '',
              licenseExpiry: s.licenseExpiry || '',
              joinDate: s.joinDate || '',
              photoUrl: s.photoUrl || '',
              licenseCardUrl: s.licenseCardUrl || '',
              isSenior: Boolean(s.isSenior),
              isMale: Boolean(s.isMale),
              isHa: Boolean(s.isHa),
              isWardSupervisor: Boolean(s.isWardSupervisor),
              hasCaringHours: Boolean(s.hasCaringHours),
              isAuthorizedDutyApprover: Boolean(s.isAuthorizedDutyApprover),
              maxMorning: s.maxMorning,
              maxEvening: s.maxEvening,
              maxNight: s.maxNight,
              maxOff: s.maxOff,
              wardName: wardLabel,
              holidays: monthHolidays,
              days: Object.fromEntries(
                snapShifts
                  .filter(a => a.staffId === s.id && a.date.startsWith(snapMonth + '-'))
                  .map(a => [a.date.slice(-2), a.shift])
              )
            }));
          if (publish && !rows.some(r => Object.keys(r.days).length)) {
            throw new Error(`No duties to release for ${snapMonth}. Assign shifts first.`);
          }
          const next = await run(
            client.rpc('w208_save', {
              expected: revRef.current,
              payload: snapData,
              period: publish ? snapMonth : null,
              snapshot: publish ? rows : null
            })
          );
          revRef.current = next;
          savedRef.current = snapSerialized;
          autoSavePausedRef.current = false;
          change(next);
          mark(snapSerialized);
          if (publish) {
            const updatedMap = { ...publishedMapRef.current, [snapMonth]: new Date().toISOString() };
            publishedMapRef.current = updatedMap;
            setPublishedMap(updatedMap);
            onPublishedMonthsChangeRef.current?.(updatedMap);
          }
          msg(publish ? 'Released ' + snapMonth + ' to staff' : isAuto ? 'Auto-saved' : 'Draft saved');
          return { ok: true };
        } catch (e: any) {
          const errMsg = e?.message || 'Connection failed. Please try again.';
          setIsError(true);
          msg(errMsg);
          if (isAuto) {
            autoSavePausedRef.current = true;
          }
          return { ok: false, error: errMsg };
        } finally {
          wait(false);
          inFlightRef.current = null;
          if (queuedSaveRef.current && !autoSavePausedRef.current) {
            queuedSaveRef.current = false;
            if (serializedRef.current !== savedRef.current) {
              void executeSave(false, true);
            }
          } else {
            queuedSaveRef.current = false;
          }
        }
      };

      const p = runSave();
      inFlightRef.current = p;
      return p;
    },
    []
  );

  // Automatically save draft changes shortly after any edit or CSV import
  useEffect(() => {
    if (!dirty || autoSavePausedRef.current) return;
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => {
      timerRef.current = null;
      void executeSave(false, true);
    }, 700);
    return () => {
      if (timerRef.current) {
        clearTimeout(timerRef.current);
        timerRef.current = null;
      }
    };
  }, [dirty, serialized, executeSave]);

  // Expose flush helper so Log Out finishes saving any pending draft changes first
  useEffect(() => {
    if (!flushRef) return;
    flushRef.current = async () => {
      if (timerRef.current) {
        clearTimeout(timerRef.current);
        timerRef.current = null;
      }
      while (inFlightRef.current) {
        await inFlightRef.current;
      }
      if (serializedRef.current !== savedRef.current) {
        const res = await executeSave(false, false);
        return res.ok;
      }
      return true;
    };
    return () => {
      flushRef.current = null;
    };
  }, [flushRef, executeSave]);

  // Unrelease (unpublish) a previously released month from staff visibility while preserving the admin draft
  const executeUnpublish = React.useCallback(
    async (periodOverride?: string): Promise<{ ok: boolean; error?: string }> => {
      if (timerRef.current) {
        clearTimeout(timerRef.current);
        timerRef.current = null;
      }
      while (inFlightRef.current) {
        await inFlightRef.current;
      }

      const snapData = dataRef.current;
      const targetMonth =
        periodOverride ||
        snapData.config.year + '-' + String(MONTHS.indexOf(snapData.config.month) + 1).padStart(2, '0');

      wait(true);
      setIsError(false);
      msg('');
      setPendingAction(null);

      try {
        const client = requireDb();
        // Try deleting the published row first; if DELETE is not granted in an existing DB, safely clear rows to []
        const delRes = await client.from('w208_rosters').delete().eq('month', targetMonth);
        if (delRes.error) {
          await run(client.from('w208_rosters').update({ rows: [] }).eq('month', targetMonth));
        }

        const updatedMap = { ...publishedMapRef.current };
        delete updatedMap[targetMonth];
        publishedMapRef.current = updatedMap;
        setPublishedMap(updatedMap);
        onPublishedMonthsChangeRef.current?.(updatedMap);
        msg('Unreleased ' + targetMonth + ' from staff');
        return { ok: true };
      } catch (e: any) {
        const errMsg = e?.message || 'Unable to unrelease schedule. Please try again.';
        setIsError(true);
        msg(errMsg);
        return { ok: false, error: errMsg };
      } finally {
        wait(false);
      }
    },
    []
  );

  // Expose publish helper so Rota Schedule can release a month directly to staff
  useEffect(() => {
    if (!publishRef) return;
    publishRef.current = async (periodOverride?: string) => {
      autoSavePausedRef.current = false;
      return executeSave(true, false, periodOverride);
    };
    return () => {
      publishRef.current = null;
    };
  }, [publishRef, executeSave]);

  // Expose unpublish helper so admins can unrelease next month duty from staff
  useEffect(() => {
    if (!unpublishRef) return;
    unpublishRef.current = async (periodOverride?: string) => executeUnpublish(periodOverride);
    return () => {
      unpublishRef.current = null;
    };
  }, [unpublishRef, executeUnpublish]);

  function save(publish: boolean) {
    autoSavePausedRef.current = false;
    void executeSave(publish, false);
  }

  const nowDate = new Date();
  const nextMonthDate = new Date(nowDate.getFullYear(), nowDate.getMonth() + 1, 1);
  const nextMonthPeriodKey = `${nextMonthDate.getFullYear()}-${String(nextMonthDate.getMonth() + 1).padStart(2, '0')}`;
  const isCurrentBarNextMonthReleased = month === nextMonthPeriodKey && Boolean(publishedMap[month]);

  function requestMigrate() {
    try {
      const list = JSON.parse(localStorage.getItem('hospital_ward_208_staff_v1') || 'null');
      if (!Array.isArray(list) || !list.length || !list.every(x => x.id && x.name)) {
        throw new Error('No previous directory on this browser and domain. Use Staff Directory to import CSV.');
      }
      setPendingAction({ type: 'migrate', list });
    } catch (e: any) {
      setIsError(true);
      msg(e?.message || 'Unable to load browser directory.');
    }
  }

  return (
    <div className="no-print bg-slate-900 text-white px-5 py-3 flex flex-col gap-2 text-sm mb-4 rounded-xl">
      <div className="flex items-center flex-wrap gap-3">
        <Password />
        <strong>
          Ward 208 · {busy ? 'Saving…' : dirty ? 'Unsaved changes' : 'Saved'} · v{rev}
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
        {isCurrentBarNextMonthReleased && (
          <button
            type="button"
            className="rounded-lg bg-amber-600 px-3.5 py-2 text-sm font-bold text-white hover:bg-amber-700 disabled:opacity-50 cursor-pointer"
            disabled={busy}
            onClick={() => setPendingAction({ type: 'unpublish' })}
          >
            Unrelease {month}
          </button>
        )}
        {!rev && !data.staff.length && (
          <button
            type="button"
            className="underline text-teal-300 hover:text-white cursor-pointer"
            onClick={requestMigrate}
          >
            Load previous staff from this browser
          </button>
        )}
        <span role="status" className={isError ? 'text-amber-300 font-semibold' : 'text-teal-200 font-medium'}>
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

      {pendingAction?.type === 'unpublish' && (
        <div className="bg-slate-800 border border-amber-500/40 rounded-lg px-4 py-2.5 flex flex-wrap items-center justify-between gap-3">
          <span>
            Unrelease <strong>{month}</strong> from staff accounts? Staff will no longer see next month&apos;s rota until you publish it again. Your draft remains saved.
          </span>
          <div className="flex gap-2">
            <button
              type="button"
              className="rounded-lg bg-amber-600 px-4 py-2 text-sm font-bold text-white hover:bg-amber-700 disabled:opacity-50 cursor-pointer"
              disabled={busy}
              onClick={() => void executeUnpublish(month)}
            >
              Confirm unrelease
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
  staff = [],
  assignments = [],
  publishedMonths = {},
  onApplyApprovedRequest,
  onApplyApprovedSwap,
  onNavigateToMonth
}: {
  account: any;
  staff?: StaffMember[];
  assignments?: Assignment[];
  publishedMonths?: Record<string, string>;
  onApplyApprovedRequest?: (req: ApprovedDutyRequestInput) => ApprovedDutyApplyResult;
  onApplyApprovedSwap?: (req: ApprovedDutySwapInput) => ApprovedDutySwapApplyResult;
  onNavigateToMonth?: (year: number, monthName: string) => void;
}) {
  const [members, list] = useState<any[]>([]);
  const [emails, setEmails] = useState<Record<string, string>>({});
  const [notice, msg] = useState('');
  const [warning, warn] = useState('');
  const [busy, wait] = useState(false);
  const [mode, show] = useState('');
  const [query, search] = useState('');
  const [pendingConfirm, setPendingConfirm] = useState<PendingConfirm | null>(null);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  const [passwordUserId, setPasswordUserId] = useState<string | null>(null);
  const [newPass, setNewPass] = useState('');
  const [confirmPass, setConfirmPass] = useState('');

  function closePasswordEditor() {
    setPasswordUserId(null);
    setNewPass('');
    setConfirmPass('');
  }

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
        (fields.role === 'admin' ? 'Admins can manage every ward account and rota.' : ''),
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
          setRenamingId(null);
          return 'Ward access updated.';
        });
      }
    });
  }

  function requestSetPassword(m: any, e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    msg('');
    if (newPass.length < 6 || newPass.length > 72) {
      msg('Password must be between 6 and 72 characters.');
      return;
    }
    if (newPass !== confirmPass) {
      msg('Passwords must match.');
      return;
    }
    const passwordToSet = newPass;
    setPendingConfirm({
      message: `Set password for ${m.name} (${emails[m.id] || m.id})? This replaces their login password immediately (reusing a previous password is allowed).`,
      confirmLabel: 'Set password',
      runAction: async () => {
        await perform(async () => {
          await adminCall({ action: 'set_password', id: m.id, password: passwordToSet });
          closePasswordEditor();
          return `Password updated for ${m.name}.${m.id !== account?.id ? ' Share it privately with the user.' : ''}`;
        });
      }
    });
  }

  const filtered = members.filter(m =>
    (m.name + ' ' + (emails[m.id] || '')).toLowerCase().includes(query.trim().toLowerCase())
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
                      minLength={6}
                      maxLength={72}
                      name="password"
                      type="password"
                      placeholder="At least 6 characters"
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

        {filtered.map(m => (
          <div className="border-t pt-4 space-y-3" key={m.id}>
            <div className="flex flex-wrap items-center gap-3">
              <div className="flex-1 min-w-48 break-words">
                {renamingId === m.id ? (
                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      className={field + ' text-sm'}
                      maxLength={100}
                      value={renameDraft}
                      onChange={e => setRenameDraft(e.target.value)}
                      placeholder="New display name"
                    />
                    <button
                      type="button"
                      disabled={busy}
                      className={button}
                      onClick={() => {
                        const trimmed = renameDraft.trim();
                        if (trimmed && trimmed !== m.name && trimmed.length <= 100) {
                          requestUpdate(m, { name: trimmed });
                        } else {
                          setRenamingId(null);
                        }
                      }}
                    >
                      Save
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      className={minor}
                      onClick={() => setRenamingId(null)}
                    >
                      Cancel
                    </button>
                  </div>
                ) : (
                  <>
                    <strong>
                      {m.name} {m.id === account?.id ? '(you)' : ''}
                    </strong>
                    <div className="text-sm text-slate-500">{emails[m.id] || m.id}</div>
                  </>
                )}
              </div>
              <span className="text-sm font-semibold capitalize">{m.role}</span>
              <span className={m.enabled ? 'text-teal-700 font-medium text-sm' : 'text-red-700 font-medium text-sm'}>
                {m.enabled ? 'Active' : 'Suspended'}
              </span>
              {m.id !== account?.id && (
                <>
                  <button
                    type="button"
                    disabled={busy}
                    className={minor}
                    onClick={() => {
                      closePasswordEditor();
                      setRenamingId(m.id);
                      setRenameDraft(m.name);
                    }}
                  >
                    Rename
                  </button>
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
              <button
                type="button"
                disabled={busy}
                className={minor}
                onClick={() => {
                  setRenamingId(null);
                  setPendingConfirm(null);
                  msg('');
                  if (passwordUserId === m.id) {
                    closePasswordEditor();
                  } else {
                    setPasswordUserId(m.id);
                    setNewPass('');
                    setConfirmPass('');
                  }
                }}
              >
                Set password
              </button>
              {emails[m.id] && m.enabled && (
                <button
                  type="button"
                  disabled={busy}
                  className={minor}
                  onClick={() => {
                    const email = emails[m.id];
                    setPendingConfirm({
                      message: `Send password reset email to ${email}?`,
                      confirmLabel: 'Send reset link',
                      runAction: async () => {
                        await perform(async () => {
                          const client = requireDb();
                          try {
                            await run(
                              client.auth.resetPasswordForEmail(email, { redirectTo: PASSWORD_RESET_REDIRECT_URL })
                            );
                          } catch (err: any) {
                            const raw = String(err?.message || '');
                            if (/rate limit|over_email_send_rate_limit|429/i.test(raw)) {
                              throw new Error(
                                'Email rate limit exceeded (Supabase default allows 2 emails/hour). Use "Set password" instead to update their password immediately.'
                              );
                            }
                            throw err;
                          }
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

            {passwordUserId === m.id && (
              <form
                onSubmit={e => requestSetPassword(m, e)}
                className="bg-slate-50 border rounded-xl p-3 flex flex-wrap items-end gap-3 text-sm"
              >
                <label className="flex-1 min-w-44">
                  <span className="block text-xs font-semibold text-slate-600 mb-1">
                    New password (6–72 characters)
                  </span>
                  <input
                    required
                    type="password"
                    minLength={6}
                    maxLength={72}
                    autoComplete="new-password"
                    value={newPass}
                    onChange={e => setNewPass(e.target.value)}
                    placeholder="Enter new or existing password"
                    className={field + ' w-full'}
                  />
                </label>
                <label className="flex-1 min-w-44">
                  <span className="block text-xs font-semibold text-slate-600 mb-1">Repeat password</span>
                  <input
                    required
                    type="password"
                    minLength={6}
                    maxLength={72}
                    autoComplete="new-password"
                    value={confirmPass}
                    onChange={e => setConfirmPass(e.target.value)}
                    placeholder="Repeat password"
                    className={field + ' w-full'}
                  />
                </label>
                <div className="flex gap-2">
                  <button type="submit" disabled={busy} className={button}>
                    Save password
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    className={minor}
                    onClick={() => {
                      closePasswordEditor();
                      setPendingConfirm(null);
                    }}
                  >
                    Cancel
                  </button>
                </div>
              </form>
            )}
          </div>
        ))}
        {!filtered.length && <p className="text-sm text-slate-500">No matching members.</p>}
        <p className="text-xs text-slate-500">
          Suspension blocks ward data access and preserves prior requests. Rota entries are managed separately in
          Staff Directory.
        </p>
      </section>
      <Requests
        members={members}
        memberEmails={emails}
        staff={staff}
        assignments={assignments}
        publishedMonths={publishedMonths}
        onApplyApprovedRequest={onApplyApprovedRequest}
        onApplyApprovedSwap={onApplyApprovedSwap}
        onNavigateToMonth={onNavigateToMonth}
      />
    </div>
  );
}

export function Requests({
  members,
  memberEmails = {},
  staff = [],
  assignments = [],
  publishedMonths = {},
  onApplyApprovedRequest,
  onApplyApprovedSwap,
  onNavigateToMonth
}: {
  members?: any[];
  memberEmails?: Record<string, string>;
  staff?: StaffMember[];
  assignments?: Assignment[];
  publishedMonths?: Record<string, string>;
  onApplyApprovedRequest?: (req: ApprovedDutyRequestInput) => ApprovedDutyApplyResult;
  onApplyApprovedSwap?: (req: ApprovedDutySwapInput) => ApprovedDutySwapApplyResult;
  onNavigateToMonth?: (year: number, monthName: string) => void;
}) {
  const [items, set] = useState<any[]>([]);
  const [status, setStatus] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [applyNotice, setApplyNotice] = useState<{
    tone: 'success' | 'warning';
    text: string;
    year?: number;
    monthName?: string;
  } | null>(null);

  const now = new Date();
  const currentMonthKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;

  const memberNameById = React.useMemo(() => {
    const map = new Map<string, string>();
    if (Array.isArray(members)) {
      for (const m of members) {
        if (m?.id && m?.name) map.set(m.id, m.name);
      }
    }
    return map;
  }, [members]);

  async function publishSwapInboxSnapshot(allRows: RawDutyRequestRow[]) {
    if (!members) return;
    try {
      const client = requireDb();
      const inboxItems = buildSharedSwapInboxItems(allRows, memberNameById, memberEmails, staff);
      await client
        .from('w208_rosters')
        .upsert(
          { month: DUTY_SWAP_INBOX_KEY, rows: inboxItems, published_at: new Date().toISOString() },
          { onConflict: 'month' }
        );
    } catch {
      // Non-fatal mirror sync
    }
  }

  async function load() {
    const client = requireDb();
    const list = await run(client.from('w208_requests').select('*').order('created_at', { ascending: false }));
    let rows: RawDutyRequestRow[] = Array.isArray(list) ? list : [];

    // Automatically enter pending next-month unreleased duty code requests into the Rota Grid (no admin approval needed)
    if (members && onApplyApprovedRequest && rows.length > 0) {
      const pendingAutoReqs = [...rows]
        .filter(r => {
          if (r.status !== 'Pending') return false;
          if (isSwapResponseRow(r.request) || isDutySwapRequestText(r.request)) return false;
          const mKey = typeof r.duty_date === 'string' ? r.duty_date.slice(0, 7) : '';
          if (!mKey || mKey <= currentMonthKey || publishedMonths[mKey]) return false;
          return Boolean(parseRequestedDutyShift(r.request));
        })
        .reverse(); // chronological order so newest request for same date wins

      const appliedIds: string[] = [];
      for (const r of pendingAutoReqs) {
        const member = members.find(m => m.id === r.owner);
        const ownerEmail = memberEmails[r.owner] || member?.email || '';
        const res = onApplyApprovedRequest({
          ownerId: r.owner,
          ownerName: member?.name,
          ownerEmail,
          dutyDate: r.duty_date,
          requestText: r.request
        });
        if (res.applied) {
          appliedIds.push(r.id);
        }
      }

      if (appliedIds.length > 0) {
        await client
          .from('w208_requests')
          .update({ status: 'Approved' })
          .in('id', appliedIds)
          .eq('status', 'Pending');
      }

      // Auto-decline swaps that were declined by the 2nd party
      const peerDeclinedIds: string[] = [];
      for (const r of rows) {
        if (r.status !== 'Pending' || !isDutySwapRequestText(r.request)) continue;
        const resolved = resolvePeerStatusForSwap(r, rows, memberNameById, memberEmails, staff);
        if (resolved.peerStatus === 'declined') {
          peerDeclinedIds.push(r.id, ...resolved.responseRowIds);
        }
      }
      if (peerDeclinedIds.length > 0) {
        await client
          .from('w208_requests')
          .update({ status: 'Declined' })
          .in('id', Array.from(new Set(peerDeclinedIds)))
          .eq('status', 'Pending');
      }

      if (appliedIds.length > 0 || peerDeclinedIds.length > 0) {
        const refreshed = await run(client.from('w208_requests').select('*').order('created_at', { ascending: false }));
        rows = Array.isArray(refreshed) ? refreshed : rows;
      }
    }

    set(rows);
    if (members) {
      void publishSwapInboxSnapshot(rows);
    }
  }

  useEffect(() => {
    load().catch((e: any) => setStatus(e?.message || 'Unable to load requests.'));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [members?.length, staff.length]);

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    setStatus('');
    const client = requireDb();
    await run(client.from('w208_requests').insert(Object.fromEntries(new FormData(form))));
    form.reset();
    await load();
  }

  function applyRequestToRota(r: any, verb: string) {
    if (!onApplyApprovedRequest) return;
    const member = members?.find(m => m.id === r.owner);
    const ownerEmail = memberEmails[r.owner] || member?.email || '';
    const res = onApplyApprovedRequest({
      ownerId: r.owner,
      ownerName: member?.name,
      ownerEmail,
      dutyDate: r.duty_date,
      requestText: r.request
    });

    if (res.applied) {
      setApplyNotice({
        tone: 'success',
        text: `${verb} & added to Rota Schedule (${res.monthName} ${res.year}): ${res.staffName} · ${r.duty_date} → ${res.displayCode}`,
        year: res.year,
        monthName: res.monthName
      });
    } else if (res.reason === 'already_released') {
      setApplyNotice({
        tone: 'warning',
        text: `${verb} (${r.duty_date}). ${res.monthName} ${res.year} is already released, so its table grid was not overwritten automatically.`
      });
    } else if (res.reason === 'not_future_month') {
      setApplyNotice({
        tone: 'warning',
        text: `${verb} (${r.duty_date}). Auto-fill applies to next unreleased months only; edit the current month grid manually if needed.`
      });
    } else if (res.reason === 'staff_not_found') {
      setApplyNotice({
        tone: 'warning',
        text: `${verb} (${r.duty_date}), but no matching staff row was found in Staff Directory for "${member?.name || 'this user'}".`
      });
    } else if (res.reason === 'shift_unrecognized') {
      setApplyNotice({
        tone: 'warning',
        text: `${verb} (${r.duty_date}), but the request text did not contain a standard duty code (W, 1, 2, 3).`
      });
    }
  }

  async function decide(r: RawDutyRequestRow, nextStatus: string) {
    setStatus('');
    setApplyNotice(null);

    const isSwap = isDutySwapRequestText(r.request);
    const swapPeer = isSwap
      ? resolvePeerStatusForSwap(r, items, memberNameById, memberEmails, staff)
      : null;

    if (isSwap && nextStatus === 'Approved' && swapPeer?.peerStatus !== 'accepted') {
      setStatus('Both parties must accept this Duty Exchange / Shift Swap before Admin approval.');
      return;
    }

    setBusyId(r.id);
    try {
      const client = requireDb();
      await run(client.from('w208_requests').update({ status: nextStatus }).eq('id', r.id).select().single());

      // Also finalize any paired 2nd-party response rows so they don't stay Pending
      if (swapPeer && swapPeer.responseRowIds.length > 0) {
        await client
          .from('w208_requests')
          .update({ status: nextStatus })
          .in('id', swapPeer.responseRowIds)
          .eq('status', 'Pending');
      }

      if (nextStatus === 'Approved') {
        if (isSwap && onApplyApprovedSwap) {
          const member = members?.find(m => m.id === r.owner);
          const ownerEmail = memberEmails[r.owner] || member?.email || '';
          const swapRes = onApplyApprovedSwap({
            ownerId: r.owner,
            ownerName: member?.name,
            ownerEmail,
            dutyDate: r.duty_date,
            requestText: r.request
          });
          if (swapRes.applied) {
            const datesLabel =
              swapRes.date2 && swapRes.date2 !== swapRes.date1
                ? `${swapRes.date1} ⇄ ${swapRes.date2}`
                : swapRes.date1;
            setApplyNotice({
              tone: 'success',
              text: `Approved & swapped on Rota Grid (${swapRes.party1Name} ⇄ ${swapRes.party2Name} · ${datesLabel}).${
                swapRes.isReleasedMonth
                  ? ` Re-publish ${swapRes.monthName} ${swapRes.year} to push the updated swap to staff cards.`
                  : ''
              }`,
              year: swapRes.year,
              monthName: swapRes.monthName
            });
          } else {
            setApplyNotice({
              tone: 'warning',
              text: `Duty Exchange / Shift Swap approved (${r.duty_date}). Update the Rota Grid manually if staff names differ from Staff Directory.`
            });
          }
        } else if (!isSwap) {
          applyRequestToRota(r, 'Approved');
        }
      }
      await load();
    } finally {
      setBusyId(null);
    }
  }

  const visibleItems = items.filter(r => !isSwapResponseRow(r.request));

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
      {applyNotice && (
        <div
          role="status"
          className={`rounded-xl border px-3.5 py-2.5 text-sm flex flex-wrap items-center justify-between gap-2 ${
            applyNotice.tone === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-amber-50 border-amber-200 text-amber-900'
          }`}
        >
          <span className="font-semibold">{applyNotice.text}</span>
          {applyNotice.tone === 'success' && applyNotice.year && applyNotice.monthName && onNavigateToMonth && (
            <button
              type="button"
              className="rounded-lg bg-teal-700 px-3 py-1.5 text-xs font-bold text-white hover:bg-teal-800 cursor-pointer"
              onClick={() => onNavigateToMonth(applyNotice.year!, applyNotice.monthName!)}
            >
              Open {applyNotice.monthName} {applyNotice.year} Rota Grid
            </button>
          )}
        </div>
      )}
      {members ? (
        <p className="text-sm text-slate-600">
          Next-month unreleased duty requests (W, 1, 2, 3) are automatically entered into the Rota Schedule (table
          grid) without requiring admin approval. Duty Exchange / Shift Swap requests must be accepted by{' '}
          <strong>both parties</strong> first before Admin can approve them.
        </p>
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
      {!visibleItems.length && <p className="text-sm text-slate-500">No requests to display.</p>}
      {visibleItems.map(r => {
        const member = members?.find(m => m.id === r.owner);
        const ownerEmail = memberEmails[r.owner] || member?.email || '';
        const monthKey = typeof r.duty_date === 'string' ? r.duty_date.slice(0, 7) : '';
        const isNextUnreleased = Boolean(monthKey && monthKey > currentMonthKey && !publishedMonths[monthKey]);
        const isSwap = isDutySwapRequestText(r.request);
        const parsedSwap = isSwap ? parseDutySwapRequest(r.request, r.duty_date) : null;
        const swapPeer = isSwap
          ? resolvePeerStatusForSwap(r, items, memberNameById, memberEmails, staff)
          : null;
        const parsedShift = isSwap ? null : parseRequestedDutyShift(r.request);
        const matchedStaff = members ? findStaffMemberForRequest(staff, member?.name, ownerEmail) : null;
        const existingGridAssignment =
          matchedStaff && r.duty_date
            ? assignments.find(a => a.staffId === matchedStaff.id && a.date === r.duty_date && a.shift !== ShiftType.None)
            : null;
        const isAutoUnreleasedDutyRequest = Boolean(!isSwap && isNextUnreleased && parsedShift);
        const isSyncedInGrid = Boolean(
          !isSwap &&
            (r.status === 'Approved' || isAutoUnreleasedDutyRequest) &&
            existingGridAssignment &&
            (!parsedShift || existingGridAssignment.shift === parsedShift.shift)
        );
        const canManualSync = Boolean(
          members &&
            onApplyApprovedRequest &&
            !isSwap &&
            (r.status === 'Approved' || isAutoUnreleasedDutyRequest) &&
            isNextUnreleased &&
            matchedStaff &&
            parsedShift &&
            !isSyncedInGrid
        );
        const needsAdminDecision = Boolean(members && r.status === 'Pending' && !isAutoUnreleasedDutyRequest);
        const canAdminApproveSwap = !isSwap || swapPeer?.peerStatus === 'accepted';
        const peerColleagueLabel = parsedSwap?.targetStaffName || '2nd Party';

        return (
          <div className="border-t pt-3 flex flex-wrap items-center gap-3 text-sm" key={r.id}>
            <div className="flex-1 min-w-[260px] space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <strong>
                  {member?.name} · {r.duty_date}
                </strong>
                {isSwap && (
                  <span className="rounded-md bg-indigo-50 border border-indigo-200 px-2 py-0.5 text-[11px] font-bold text-indigo-800">
                    Duty Exchange / Shift Swap
                  </span>
                )}
              </div>
              <div className="text-slate-700 break-words">{r.request}</div>
              {isSwap && (
                <div className="flex flex-wrap items-center gap-1.5 pt-0.5 text-xs">
                  <span className="rounded-md bg-emerald-50 border border-emerald-200 px-2 py-0.5 font-semibold text-emerald-800">
                    1st Party ({member?.name || 'Requestor'}): Accepted
                  </span>
                  {swapPeer?.peerStatus === 'accepted' ? (
                    <span className="rounded-md bg-emerald-100 border border-emerald-300 px-2 py-0.5 font-bold text-emerald-900">
                      2nd Party ({swapPeer.respondedBy || peerColleagueLabel}): Accepted — Ready for Admin Approval
                    </span>
                  ) : swapPeer?.peerStatus === 'declined' ? (
                    <span className="rounded-md bg-rose-50 border border-rose-200 px-2 py-0.5 font-bold text-rose-800">
                      2nd Party ({swapPeer.respondedBy || peerColleagueLabel}): Declined
                    </span>
                  ) : (
                    <span className="rounded-md bg-amber-50 border border-amber-200 px-2 py-0.5 font-bold text-amber-900">
                      Awaiting 2nd Party Acceptance ({peerColleagueLabel})
                    </span>
                  )}
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <span
                className={`font-semibold ${
                  r.status === 'Approved' || (isAutoUnreleasedDutyRequest && r.status !== 'Declined')
                    ? 'text-emerald-700'
                    : r.status === 'Declined' || swapPeer?.peerStatus === 'declined'
                    ? 'text-rose-700'
                    : isSwap && swapPeer?.peerStatus === 'accepted'
                    ? 'text-indigo-700'
                    : 'text-amber-700'
                }`}
              >
                {isAutoUnreleasedDutyRequest && r.status !== 'Declined'
                  ? 'Auto-Entered'
                  : isSwap && r.status === 'Pending'
                  ? swapPeer?.peerStatus === 'accepted'
                    ? 'Both Accepted · Pending Admin'
                    : swapPeer?.peerStatus === 'declined'
                    ? 'Declined by 2nd Party'
                    : 'Waiting for 2nd Party'
                  : r.status}
              </span>

              {isSyncedInGrid && (
                <span className="rounded-md bg-emerald-50 border border-emerald-200 px-2 py-0.5 text-xs font-bold text-emerald-800">
                  In Rota Grid
                </span>
              )}
              {canManualSync && (
                <button
                  type="button"
                  className={minor}
                  onClick={() => applyRequestToRota(r, 'Synced')}
                >
                  Add to Rota Grid
                </button>
              )}
              {needsAdminDecision && (
                <>
                  <button
                    type="button"
                    disabled={busyId === r.id || !canAdminApproveSwap}
                    title={
                      !canAdminApproveSwap
                        ? `Waiting for ${peerColleagueLabel} to accept before Admin can approve`
                        : 'Approve request'
                    }
                    className={button}
                    onClick={() => decide(r, 'Approved').catch((err: any) => setStatus(err?.message || 'Update failed.'))}
                  >
                    {busyId === r.id ? 'Saving…' : 'Approve'}
                  </button>
                  <button
                    type="button"
                    disabled={busyId === r.id}
                    className={minor}
                    onClick={() => decide(r, 'Declined').catch((err: any) => setStatus(err?.message || 'Update failed.'))}
                  >
                    {busyId === r.id ? 'Saving…' : 'Decline'}
                  </button>
                </>
              )}
            </div>
          </div>
        );
      })}
    </section>
  );
}
