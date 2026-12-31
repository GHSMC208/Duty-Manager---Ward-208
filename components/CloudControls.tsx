import React, { useState, useEffect, useMemo } from 'react';
import { ArrowRightLeft, CalendarClock, Check, CheckCircle2, RefreshCw, Search, Trash2, X } from 'lucide-react';
import { MONTHS } from '../constants';
import {
  ShiftType,
  type StaffMember,
  type Assignment,
  type RosterConfig,
  type AnnualLeavePlanData,
  type AppNotification,
  type DutyExchangeRequest,
  type ThemeType
} from '../types';
import { requireDb, run, logout, PASSWORD_RESET_REDIRECT_URL } from '../lib/cloudClient';
import {
  DUTY_REQUEST_DEADLINES_KEY,
  DUTY_SWAP_INBOX_KEY,
  HISTORY_PURGE_STATE_KEY,
  LOCAL_PENDING_SWAPS_KEY,
  buildSharedSwapInboxItems,
  daysUntilDutyRequestDeadline,
  emptyHistoryPurgeState,
  filterOutPurgedRequests,
  filterOutPurgedSwapLogs,
  getNextUnreleasedMonthKey,
  isDutySwapRequestText,
  isPastDutyRequestDeadline,
  isSwapResponseRow,
  namesMatch,
  parseDutyRequestDeadlines,
  parseDutySwapRequest,
  parseHistoryPurgeState,
  parseSwapResponseMarker,
  resolvePeerStatusForSwap,
  type DutyRequestDeadlinesMap,
  type HistoryPurgeState,
  type RawDutyRequestRow,
  type SharedSwapInboxItem
} from '../lib/dutySwapUtils';
import { StaffRequestsHistoryReport } from './StaffRequestsHistoryReport';
import { AdminHistoryResetPanel, type HistoryResetParams } from './AdminHistoryResetPanel';

function formatFriendlyRequestDate(dateStr?: string): string {
  if (!dateStr || !/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return dateStr || '';
  const [y, m, d] = dateStr.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric'
  });
}

function formatConciseDutyLabel(shift: ShiftType, rawText: string): string {
  switch (shift) {
    case ShiftType.RequestedOff:
      return 'Off (W)';
    case ShiftType.RequestedMorning:
      return 'Morning (1)';
    case ShiftType.RequestedEvening:
      return 'Evening (2)';
    case ShiftType.RequestedNight:
      return 'Night (3)';
    case ShiftType.Leave:
      return 'Leave (L)';
    case ShiftType.CompensationLeave:
      return 'Comp Leave (P)';
    case ShiftType.PublicHoliday:
      return 'Public Holiday (H)';
    case ShiftType.OtherLeave:
      return 'Other Leave (O)';
    default:
      return rawText;
  }
}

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
  notifications = [],
  exchangeRequests = [],
  cloudSwapInbox = [],
  theme = 'Professional',
  onApplyApprovedRequest,
  onApplyApprovedSwap,
  onNavigateToMonth,
  onHistoryPurged
}: {
  account: any;
  staff?: StaffMember[];
  assignments?: Assignment[];
  publishedMonths?: Record<string, string>;
  notifications?: AppNotification[];
  exchangeRequests?: DutyExchangeRequest[];
  cloudSwapInbox?: SharedSwapInboxItem[];
  theme?: ThemeType;
  onApplyApprovedRequest?: (req: ApprovedDutyRequestInput) => ApprovedDutyApplyResult;
  onApplyApprovedSwap?: (req: ApprovedDutySwapInput) => ApprovedDutySwapApplyResult;
  onNavigateToMonth?: (year: number, monthName: string) => void;
  onHistoryPurged?: (params: HistoryResetParams, nextCloudSwapInbox: SharedSwapInboxItem[]) => void;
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
  const [reportStaffKey, setReportStaffKey] = useState<string | null>(null);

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
      <section className={`${card} no-print`}>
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
                  setReportStaffKey(`member:${m.id}`);
                  setTimeout(() => {
                    document
                      .getElementById('duty-requests-section')
                      ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                  }, 50);
                }}
              >
                Requests Report
              </button>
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
        notifications={notifications}
        exchangeRequests={exchangeRequests}
        cloudSwapInbox={cloudSwapInbox}
        theme={theme}
        initialReportStaffKey={reportStaffKey}
        onClearInitialReportStaff={() => setReportStaffKey(null)}
        onApplyApprovedRequest={onApplyApprovedRequest}
        onApplyApprovedSwap={onApplyApprovedSwap}
        onNavigateToMonth={onNavigateToMonth}
        onHistoryPurged={onHistoryPurged}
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
  notifications = [],
  exchangeRequests = [],
  cloudSwapInbox = [],
  theme = 'Professional',
  initialReportStaffKey = null,
  onClearInitialReportStaff,
  onApplyApprovedRequest,
  onApplyApprovedSwap,
  onNavigateToMonth,
  onHistoryPurged
}: {
  members?: any[];
  memberEmails?: Record<string, string>;
  staff?: StaffMember[];
  assignments?: Assignment[];
  publishedMonths?: Record<string, string>;
  notifications?: AppNotification[];
  exchangeRequests?: DutyExchangeRequest[];
  cloudSwapInbox?: SharedSwapInboxItem[];
  theme?: ThemeType;
  initialReportStaffKey?: string | null;
  onClearInitialReportStaff?: () => void;
  onApplyApprovedRequest?: (req: ApprovedDutyRequestInput) => ApprovedDutyApplyResult;
  onApplyApprovedSwap?: (req: ApprovedDutySwapInput) => ApprovedDutySwapApplyResult;
  onNavigateToMonth?: (year: number, monthName: string) => void;
  onHistoryPurged?: (params: HistoryResetParams, nextCloudSwapInbox: SharedSwapInboxItem[]) => void;
}) {
  const [items, set] = useState<RawDutyRequestRow[]>([]);
  const [purgeState, setPurgeState] = useState<HistoryPurgeState>(() => emptyHistoryPurgeState());
  const [deadlinesMap, setDeadlinesMap] = useState<DutyRequestDeadlinesMap>({});
  const [deadlineDraftDate, setDeadlineDraftDate] = useState<string>('');
  const [savingDeadline, setSavingDeadline] = useState(false);
  const [loading, setLoading] = useState(false);
  const [status, setStatus] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<'queue' | 'report'>('queue');
  const [resetPanelOpen, setResetPanelOpen] = useState(false);
  const [focusedReportStaffKey, setFocusedReportStaffKey] = useState<string | null>(initialReportStaffKey);
  const [filterTab, setFilterTab] = useState<'all' | 'needs_action' | 'swaps' | 'duties'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [applyNotice, setApplyNotice] = useState<{
    tone: 'success' | 'warning';
    text: string;
    year?: number;
    monthName?: string;
  } | null>(null);

  useEffect(() => {
    if (initialReportStaffKey && members) {
      setFocusedReportStaffKey(initialReportStaffKey);
      setViewMode('report');
    }
  }, [initialReportStaffKey, members]);

  function openStaffReport(memberId?: string) {
    if (!members) return;
    setFocusedReportStaffKey(memberId ? `member:${memberId}` : null);
    setViewMode('report');
  }

  const now = new Date();
  const currentMonthKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  const nextUnreleasedMonthKey = useMemo(() => getNextUnreleasedMonthKey(publishedMonths), [publishedMonths]);
  const nextUnreleasedMonthLabel = useMemo(() => {
    const [y, m] = nextUnreleasedMonthKey.split('-').map(Number);
    return new Date(y, m - 1, 1).toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
  }, [nextUnreleasedMonthKey]);
  const savedDeadlineDate = deadlinesMap[nextUnreleasedMonthKey]?.deadlineDate || '';
  const isDeadlinePassed = isPastDutyRequestDeadline(savedDeadlineDate);
  const daysLeftToDeadline = daysUntilDutyRequestDeadline(savedDeadlineDate);

  useEffect(() => {
    setDeadlineDraftDate(savedDeadlineDate);
  }, [savedDeadlineDate, nextUnreleasedMonthKey]);

  const memberNameById = useMemo(() => {
    const map = new Map<string, string>();
    if (Array.isArray(members)) {
      for (const m of members) {
        if (m?.id && m?.name) map.set(m.id, m.name);
      }
    }
    return map;
  }, [members]);

  async function publishSwapInboxSnapshot(allRows: RawDutyRequestRow[], activePurge: HistoryPurgeState = purgeState) {
    if (!members) return [];
    try {
      const client = requireDb();
      const rawInbox = buildSharedSwapInboxItems(allRows, memberNameById, memberEmails, staff);
      const inboxItems = filterOutPurgedSwapLogs(rawInbox, activePurge);
      await client
        .from('w208_rosters')
        .upsert(
          { month: DUTY_SWAP_INBOX_KEY, rows: inboxItems, published_at: new Date().toISOString() },
          { onConflict: 'month' }
        );
      return inboxItems;
    } catch {
      return [];
    }
  }

  async function load() {
    setLoading(true);
    try {
      const client = requireDb();
      const [list, metaRosterRows] = await Promise.all([
        run(client.from('w208_requests').select('*').order('created_at', { ascending: false })),
        run(
          client
            .from('w208_rosters')
            .select('month,rows')
            .in('month', [HISTORY_PURGE_STATE_KEY, DUTY_REQUEST_DEADLINES_KEY])
        ).catch(() => [])
      ]);
      const activePurge = parseHistoryPurgeState(metaRosterRows);
      setPurgeState(activePurge);
      setDeadlinesMap(parseDutyRequestDeadlines(metaRosterRows));
      let rows: RawDutyRequestRow[] = filterOutPurgedRequests(Array.isArray(list) ? list : [], activePurge);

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
          .reverse();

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
          rows = filterOutPurgedRequests(Array.isArray(refreshed) ? refreshed : rows, activePurge);
        }
      }

      set(rows);
      if (members) {
        void publishSwapInboxSnapshot(rows, activePurge);
      }
    } finally {
      setLoading(false);
    }
  }

  async function handleExecuteHistoryReset(params: HistoryResetParams): Promise<{ deletedRequests: number; clearedLogs: number }> {
    if (!members) return { deletedRequests: 0, clearedLogs: 0 };
    setStatus('');
    setApplyNotice(null);

    const client = requireDb();
    const { data: sessionData } = await client.auth.getSession();
    const accessToken = sessionData?.session?.access_token;

    let deletedRequests = 0;
    let clearedLogs = 0;
    let handledViaApi = false;
    let nextPurge: HistoryPurgeState = {
      deletedRequestIds: [...purgeState.deletedRequestIds],
      deletedSwapLogIds: [...purgeState.deletedSwapLogIds]
    };

    // 1. Prefer server-side Vercel admin endpoint (hard-deletes rows in Postgres via service role)
    if (accessToken) {
      try {
        const resp = await fetch('/api/duty-swaps', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: 'Bearer ' + accessToken
          },
          body: JSON.stringify({
            action: 'purge_history',
            target: params.target,
            startDate: params.startDate,
            endDate: params.endDate,
            ownerId: params.ownerId
          })
        });
        if (resp.headers.get('content-type')?.includes('application/json')) {
          const payload = await resp.json();
          if (resp.ok && payload?.ok) {
            handledViaApi = true;
            deletedRequests = Number(payload.deletedRequestsCount || 0);
            clearedLogs = Number(payload.clearedLogsCount || 0);
            if (payload.purgeState) {
              nextPurge = payload.purgeState;
            }
          } else if (resp.status >= 400 && resp.status < 500) {
            throw new Error(payload?.error || 'Unable to reset history.');
          }
        }
      } catch (err: any) {
        if (err?.message && !/fetch|network|json/i.test(err.message)) {
          throw err;
        }
      }
    }

    // 2. Direct Supabase RLS-safe fallback (works seamlessly in SPA preview and on existing DB schemas)
    const inRange = (raw?: string) => {
      const d = (raw || '').slice(0, 10);
      return /^\d{4}-\d{2}-\d{2}$/.test(d) && d >= params.startDate && d <= params.endDate;
    };

    if (!handledViaApi) {
      const reqIdsToPurge = new Set<string>();
      const nextDeletedReqIds = new Set<string>(nextPurge.deletedRequestIds);
      const nextDeletedLogIds = new Set<string>(nextPurge.deletedSwapLogIds);

      if (params.target === 'requests' || params.target === 'both') {
        for (const r of items) {
          if (isSwapResponseRow(r.request)) continue;
          const dateVal = /^\d{4}-\d{2}-\d{2}$/.test(r.duty_date || '')
            ? r.duty_date
            : (r.created_at || '').slice(0, 10);
          if (!inRange(dateVal)) continue;

          if (params.ownerId !== 'ALL') {
            const parsedSwap = isDutySwapRequestText(r.request) ? parseDutySwapRequest(r.request, r.duty_date) : null;
            const isPeer = Boolean(
              parsedSwap?.targetStaffName && params.ownerName && namesMatch(parsedSwap.targetStaffName, params.ownerName)
            );
            if (r.owner !== params.ownerId && !isPeer) continue;
          }
          reqIdsToPurge.add(r.id);
        }

        // Also purge companion swap response marker rows
        for (const r of items) {
          const marker = parseSwapResponseMarker(r.request);
          if (marker && reqIdsToPurge.has(marker.swapId)) {
            reqIdsToPurge.add(r.id);
          }
        }

        const idsArray = Array.from(reqIdsToPurge);
        if (idsArray.length > 0) {
          // Attempt hard delete (succeeds if admin DELETE policy is enabled on w208_requests)
          await client.from('w208_requests').delete().in('id', idsArray).then(() => {}, () => {});
          idsArray.forEach(id => nextDeletedReqIds.add(id));
          deletedRequests = idsArray.filter(id => {
            const row = items.find(x => x.id === id);
            return row && !isSwapResponseRow(row.request);
          }).length;
        }
      }

      if (params.target === 'logs' || params.target === 'both') {
        for (const s of cloudSwapInbox) {
          const dateVal = /^\d{4}-\d{2}-\d{2}$/.test(s.dutyDate || '')
            ? s.dutyDate
            : (s.createdAt || '').slice(0, 10);
          if (!inRange(dateVal)) continue;
          if (params.ownerId !== 'ALL') {
            const matchesOwner =
              s.ownerId === params.ownerId || (params.ownerName ? namesMatch(s.ownerName, params.ownerName) : false);
            const matchesPeer = Boolean(params.ownerName && namesMatch(s.targetStaffName, params.ownerName));
            if (!matchesOwner && !matchesPeer) continue;
          }
          if (!nextDeletedLogIds.has(s.id)) {
            nextDeletedLogIds.add(s.id);
            clearedLogs++;
          }
        }
      }

      nextPurge = {
        deletedRequestIds: Array.from(nextDeletedReqIds),
        deletedSwapLogIds: Array.from(nextDeletedLogIds),
        lastUpdatedAt: new Date().toISOString(),
        lastResetSummary: `Cleared ${params.target} (${params.startDate} to ${params.endDate})`
      };

      await run(
        client
          .from('w208_rosters')
          .upsert(
            { month: HISTORY_PURGE_STATE_KEY, rows: [nextPurge], published_at: new Date().toISOString() },
            { onConflict: 'month' }
          )
      );
    }

    // 3. Also prune matching entries from local preview pending swap cache
    try {
      const rawLocal = localStorage.getItem(LOCAL_PENDING_SWAPS_KEY);
      if (rawLocal) {
        const parsedLocal = JSON.parse(rawLocal);
        if (Array.isArray(parsedLocal)) {
          const filteredLocal = parsedLocal.filter((item: SharedSwapInboxItem) => {
            if (!item?.id) return false;
            if (nextPurge.deletedRequestIds.includes(item.id) || nextPurge.deletedSwapLogIds.includes(item.id)) {
              return false;
            }
            const dateVal = /^\d{4}-\d{2}-\d{2}$/.test(item.dutyDate || '')
              ? item.dutyDate
              : (item.createdAt || '').slice(0, 10);
            if (!inRange(dateVal)) return true;
            if (params.ownerId === 'ALL') return false;
            const matchesOwner =
              item.ownerId === params.ownerId || (params.ownerName ? namesMatch(item.ownerName, params.ownerName) : false);
            const matchesPeer = Boolean(params.ownerName && namesMatch(item.targetStaffName, params.ownerName));
            return !matchesOwner && !matchesPeer;
          });
          localStorage.setItem(LOCAL_PENDING_SWAPS_KEY, JSON.stringify(filteredLocal));
        }
      }
    } catch {
      // Ignore storage errors
    }

    // Count local in-session notification & exchange log items cleared by App.tsx
    let localLogsCleared = 0;
    if (params.target === 'logs' || params.target === 'both') {
      const matchedStaff = params.ownerName ? staff.find(s => namesMatch(s.name, params.ownerName)) : null;
      localLogsCleared += exchangeRequests.filter(req => {
        const d = /^\d{4}-\d{2}-\d{2}$/.test(req.requestorDate || '') ? req.requestorDate : (req.createdAt || '').slice(0, 10);
        if (!inRange(d)) return false;
        if (params.ownerId === 'ALL') return true;
        return Boolean(
          (params.ownerName && (namesMatch(req.requestorStaffName, params.ownerName) || namesMatch(req.targetStaffName, params.ownerName))) ||
            (matchedStaff && (req.requestorStaffId === matchedStaff.id || req.targetStaffId === matchedStaff.id))
        );
      }).length;
      localLogsCleared += notifications.filter(notif => {
        if (!inRange(notif.createdAt)) return false;
        if (params.ownerId === 'ALL') return true;
        return Boolean(
          (matchedStaff?.email && notif.recipientEmail?.toLowerCase() === matchedStaff.email.toLowerCase()) ||
            (matchedStaff && notif.recipientStaffId === matchedStaff.id) ||
            (params.ownerName &&
              (notif.title?.toLowerCase().includes(params.ownerName.toLowerCase()) ||
                notif.message?.toLowerCase().includes(params.ownerName.toLowerCase())))
        );
      }).length;
    }
    const totalClearedLogs = clearedLogs + localLogsCleared;

    setPurgeState(nextPurge);
    const remainingRows = filterOutPurgedRequests<RawDutyRequestRow>(items, nextPurge);
    const nextInbox = await publishSwapInboxSnapshot(remainingRows, nextPurge);
    onHistoryPurged?.(params, nextInbox);
    await load();
    setResetPanelOpen(false);

    const summaryParts: string[] = [];
    if (params.target !== 'logs') {
      summaryParts.push(`${deletedRequests} ${deletedRequests === 1 ? 'request' : 'requests'}`);
    }
    if (params.target !== 'requests') {
      summaryParts.push(`${totalClearedLogs} ${totalClearedLogs === 1 ? 'log entry' : 'log entries'}`);
    }
    const scopeText = params.ownerName ? params.ownerName : 'All Staff';
    setApplyNotice({
      tone: 'success',
      text: `History reset complete: cleared ${summaryParts.join(' and ')} for ${scopeText} (${formatFriendlyRequestDate(params.startDate)} – ${formatFriendlyRequestDate(params.endDate)}).`
    });

    return { deletedRequests, clearedLogs: totalClearedLogs };
  }

  async function handleSaveDeadline() {
    if (!members || savingDeadline) return;
    const cleanDate = deadlineDraftDate.trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(cleanDate)) {
      setStatus('Please pick a valid deadline date.');
      return;
    }
    setSavingDeadline(true);
    setStatus('');
    try {
      const client = requireDb();
      const nextMap: DutyRequestDeadlinesMap = {
        ...deadlinesMap,
        [nextUnreleasedMonthKey]: {
          targetMonth: nextUnreleasedMonthKey,
          deadlineDate: cleanDate,
          updatedAt: new Date().toISOString()
        }
      };
      await run(
        client
          .from('w208_rosters')
          .upsert(
            { month: DUTY_REQUEST_DEADLINES_KEY, rows: [nextMap], published_at: new Date().toISOString() },
            { onConflict: 'month' }
          )
      );
      setDeadlinesMap(nextMap);
      setApplyNotice({
        tone: 'success',
        text: `Duty request deadline for ${nextUnreleasedMonthLabel} set to ${formatFriendlyRequestDate(cleanDate)}.`
      });
    } catch (e: any) {
      setStatus(e?.message || 'Unable to save deadline date.');
    } finally {
      setSavingDeadline(false);
    }
  }

  async function handleClearDeadline() {
    if (!members || savingDeadline || !savedDeadlineDate) return;
    setSavingDeadline(true);
    setStatus('');
    try {
      const client = requireDb();
      const nextMap: DutyRequestDeadlinesMap = { ...deadlinesMap };
      delete nextMap[nextUnreleasedMonthKey];
      await run(
        client
          .from('w208_rosters')
          .upsert(
            { month: DUTY_REQUEST_DEADLINES_KEY, rows: [nextMap], published_at: new Date().toISOString() },
            { onConflict: 'month' }
          )
      );
      setDeadlinesMap(nextMap);
      setDeadlineDraftDate('');
      setApplyNotice({
        tone: 'success',
        text: `Removed duty request deadline for ${nextUnreleasedMonthLabel}. Staff can now submit duty requests anytime.`
      });
    } catch (e: any) {
      setStatus(e?.message || 'Unable to clear deadline date.');
    } finally {
      setSavingDeadline(false);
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

  function applyRequestToRota(r: RawDutyRequestRow, verb: string) {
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
        text: `${verb}: ${res.staffName} · ${formatFriendlyRequestDate(r.duty_date)} → ${res.displayCode}`,
        year: res.year,
        monthName: res.monthName
      });
    } else if (res.reason === 'already_released') {
      setApplyNotice({
        tone: 'warning',
        text: `${res.monthName} ${res.year} is already released, so its rota grid was not overwritten.`
      });
    } else if (res.reason === 'not_future_month') {
      setApplyNotice({
        tone: 'warning',
        text: `Auto-sync applies to next unreleased months only; edit the current month grid directly.`
      });
    } else if (res.reason === 'staff_not_found') {
      setApplyNotice({
        tone: 'warning',
        text: `No matching staff entry found in Staff Directory for "${member?.name || 'this user'}".`
      });
    } else if (res.reason === 'shift_unrecognized') {
      setApplyNotice({
        tone: 'warning',
        text: `Request did not include a recognized duty code (W, 1, 2, 3).`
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
      setStatus('Both colleagues must accept this shift swap before Admin approval.');
      return;
    }

    setBusyId(r.id);
    try {
      const client = requireDb();
      await run(client.from('w208_requests').update({ status: nextStatus }).eq('id', r.id).select().single());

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
                ? `${formatFriendlyRequestDate(swapRes.date1)} ⇄ ${formatFriendlyRequestDate(swapRes.date2)}`
                : formatFriendlyRequestDate(swapRes.date1);
            setApplyNotice({
              tone: 'success',
              text: `Approved & swapped on Rota Grid: ${swapRes.party1Name} ⇄ ${swapRes.party2Name} (${datesLabel}).${
                swapRes.isReleasedMonth
                  ? ` Re-publish ${swapRes.monthName} ${swapRes.year} to update staff cards.`
                  : ''
              }`,
              year: swapRes.year,
              monthName: swapRes.monthName
            });
          } else {
            setApplyNotice({
              tone: 'warning',
              text: `Shift swap approved (${formatFriendlyRequestDate(r.duty_date)}). Update the Rota Grid manually if staff names differ.`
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

  // Enrich and prioritize visible requests
  const enrichedRows = useMemo(() => {
    return items
      .filter(r => !isSwapResponseRow(r.request))
      .map(r => {
        const member = members?.find(m => m.id === r.owner);
        const ownerName = member?.name || 'Staff Member';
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
        const peerColleagueLabel = parsedSwap?.targetStaffName || 'Colleague';

        // Sort priority: 0 = Ready to Approve swap, 1 = Pending swap awaiting peer / other pending, 2 = Decided swaps, 3 = Next-month duties
        const priority =
          needsAdminDecision && isSwap && canAdminApproveSwap
            ? 0
            : needsAdminDecision
            ? 1
            : isSwap
            ? 2
            : 3;

        return {
          r,
          ownerName,
          ownerEmail,
          isSwap,
          parsedSwap,
          swapPeer,
          parsedShift,
          isAutoUnreleasedDutyRequest,
          isSyncedInGrid,
          canManualSync,
          needsAdminDecision,
          canAdminApproveSwap,
          peerColleagueLabel,
          priority
        };
      })
      .sort((a, b) => {
        if (a.priority !== b.priority) return a.priority - b.priority;
        return String(b.r.created_at || b.r.duty_date || '').localeCompare(String(a.r.created_at || a.r.duty_date || ''));
      });
  }, [items, members, memberEmails, currentMonthKey, publishedMonths, memberNameById, staff, assignments, onApplyApprovedRequest]);

  const counts = useMemo(() => {
    let needsAction = 0;
    let readyToApprove = 0;
    let swaps = 0;
    let duties = 0;
    let unsyncedDuties = 0;
    for (const row of enrichedRows) {
      if (row.needsAdminDecision) {
        needsAction++;
        if (row.canAdminApproveSwap) readyToApprove++;
      }
      if (row.isSwap) swaps++;
      else duties++;
      if (row.canManualSync) unsyncedDuties++;
    }
    return {
      all: enrichedRows.length,
      needsAction,
      readyToApprove,
      swaps,
      duties,
      unsyncedDuties
    };
  }, [enrichedRows]);

  const filteredRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return enrichedRows.filter(row => {
      if (filterTab === 'needs_action' && !row.needsAdminDecision) return false;
      if (filterTab === 'swaps' && !row.isSwap) return false;
      if (filterTab === 'duties' && row.isSwap) return false;
      if (q) {
        const hay = `${row.ownerName} ${row.peerColleagueLabel} ${row.r.duty_date} ${row.r.request}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [enrichedRows, filterTab, searchQuery]);

  function handleSyncAllToGrid() {
    if (!onApplyApprovedRequest) return;
    const targets = enrichedRows.filter(row => row.canManualSync);
    if (targets.length === 0) return;
    let syncedCount = 0;
    let lastYear: number | undefined;
    let lastMonthName: string | undefined;
    for (const row of targets) {
      const res = onApplyApprovedRequest({
        ownerId: row.r.owner,
        ownerName: row.ownerName,
        ownerEmail: row.ownerEmail,
        dutyDate: row.r.duty_date,
        requestText: row.r.request
      });
      if (res.applied) {
        syncedCount++;
        lastYear = res.year;
        lastMonthName = res.monthName;
      }
    }
    if (syncedCount > 0) {
      setApplyNotice({
        tone: 'success',
        text: `Synced ${syncedCount} next-month duty request${syncedCount === 1 ? '' : 's'} into the Rota Schedule grid.`,
        year: lastYear,
        monthName: lastMonthName
      });
    }
  }

  // Theme tokens matching App.tsx
  const isNight = theme === 'Night';
  const surfaceClass = isNight
    ? 'bg-[#18202c] border-slate-700/80 text-slate-100'
    : theme === 'Day'
    ? 'bg-[#fffefb] border-stone-200/90 text-stone-900'
    : theme === 'Colorful'
    ? 'bg-white border-emerald-200/80 text-slate-900'
    : theme === 'Attractive'
    ? 'bg-white border-indigo-200/70 text-slate-900'
    : 'bg-white border-slate-200/90 text-slate-900';

  const dividerClass = isNight
    ? 'border-slate-700/70'
    : theme === 'Day'
    ? 'border-stone-200/80'
    : 'border-slate-200/80';

  const headingText = isNight
    ? 'text-slate-100'
    : theme === 'Day'
    ? 'text-stone-900'
    : 'text-slate-900';

  const mutedText = isNight
    ? 'text-slate-400'
    : theme === 'Day'
    ? 'text-stone-500'
    : 'text-slate-500';

  const primaryActionBtn = isNight
    ? 'bg-sky-600 hover:bg-sky-500 text-white disabled:opacity-40'
    : theme === 'Colorful'
    ? 'bg-emerald-700 hover:bg-emerald-800 text-white disabled:opacity-40'
    : theme === 'Attractive'
    ? 'bg-indigo-700 hover:bg-indigo-800 text-white disabled:opacity-40'
    : theme === 'Day'
    ? 'bg-stone-800 hover:bg-stone-900 text-stone-50 disabled:opacity-40'
    : 'bg-slate-800 hover:bg-slate-900 text-white disabled:opacity-40';

  const secondaryActionBtn = isNight
    ? 'border-slate-700 bg-slate-800/80 hover:bg-slate-800 text-slate-200 disabled:opacity-40'
    : theme === 'Day'
    ? 'border-stone-200 bg-white hover:bg-stone-50 text-stone-700 disabled:opacity-40'
    : 'border-slate-200 bg-white hover:bg-slate-50 text-slate-700 disabled:opacity-40';

  const segmentWrap = isNight
    ? 'bg-slate-900/70 border-slate-700/80'
    : theme === 'Day'
    ? 'bg-stone-100/90 border-stone-200/80'
    : 'bg-slate-100/90 border-slate-200/80';

  const segmentActive = isNight
    ? 'bg-[#253348] text-sky-100 shadow-2xs'
    : 'bg-white text-slate-900 shadow-2xs';

  const segmentInactive = isNight
    ? 'text-slate-400 hover:text-slate-200'
    : 'text-slate-600 hover:text-slate-900';

  const inputClass = isNight
    ? 'bg-slate-900/70 border-slate-700 text-slate-100 placeholder:text-slate-500 focus:border-sky-500'
    : 'bg-slate-50 border-slate-200 text-slate-900 placeholder:text-slate-400 focus:bg-white focus:border-slate-400';

  const rowHover = isNight
    ? 'hover:bg-slate-800/40'
    : theme === 'Day'
    ? 'hover:bg-stone-50/70'
    : 'hover:bg-slate-50/70';

  return (
    <section id="duty-requests-section" className={`rounded-2xl border p-5 sm:p-6 space-y-5 transition-colors ${surfaceClass}`}>
      {/* Header Row */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <h2 className={`text-lg font-bold tracking-tight ${headingText}`}>
            {members && viewMode === 'report'
              ? 'Staff Requests History Report'
              : 'Duty Requests & Swap Approvals'}
          </h2>
          {members && (
            <p className={`text-xs ${mutedText}`}>
              {viewMode === 'report'
                ? 'Review each staff member’s duty preferences and shift swaps for one or multiple months'
                : 'Shift swaps unlock for approval after both colleagues accept · Next-month duty codes (W, 1, 2, 3) sync to the rota grid automatically'}
            </p>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto no-print">
          {members && (
            <div className={`w-full sm:w-auto grid grid-cols-2 sm:inline-flex items-center gap-1 p-1 rounded-xl border ${segmentWrap}`}>
              <button
                type="button"
                onClick={() => setViewMode('queue')}
                className={`px-3 py-2 sm:py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer text-center ${
                  viewMode === 'queue' ? segmentActive : segmentInactive
                }`}
              >
                Requests Queue
              </button>
              <button
                type="button"
                onClick={() => setViewMode('report')}
                className={`px-3 py-2 sm:py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer text-center ${
                  viewMode === 'report' ? segmentActive : segmentInactive
                }`}
              >
                Staff Report
              </button>
            </div>
          )}

          {members && (
            <button
              type="button"
              onClick={() => setResetPanelOpen(prev => !prev)}
              className={`px-3 py-2 rounded-lg border text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                resetPanelOpen
                  ? isNight
                    ? 'border-rose-700 bg-rose-950/60 text-rose-200'
                    : 'border-rose-300 bg-rose-50 text-rose-800'
                  : secondaryActionBtn
              }`}
            >
              <Trash2 size={13} />
              Reset History
            </button>
          )}

          <button
            type="button"
            disabled={loading}
            className={`px-3.5 py-2 rounded-lg border text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${secondaryActionBtn}`}
            onClick={() => load().catch((e: any) => setStatus(e?.message || 'Refresh failed.'))}
          >
            <RefreshCw size={13} className={loading ? 'animate-spin' : ''} />
            {loading ? 'Refreshing…' : 'Refresh'}
          </button>
        </div>
      </div>

      {/* Next Unreleased Month Deadline Bar (Admin Only) */}
      {members && (
        <div
          className={`rounded-xl border px-4 py-3 flex flex-wrap items-center justify-between gap-3 no-print ${
            isNight
              ? 'bg-slate-900/50 border-slate-700/70'
              : theme === 'Day'
              ? 'bg-stone-50/80 border-stone-200/80'
              : 'bg-slate-50/70 border-slate-200/80'
          }`}
        >
          <div className="space-y-0.5 min-w-0">
            <div className={`text-xs font-semibold flex flex-wrap items-center gap-1.5 ${headingText}`}>
              <CalendarClock size={14} className={mutedText} />
              <span>Request Deadline</span>
              <span aria-hidden="true" className={mutedText}>·</span>
              <span>{nextUnreleasedMonthLabel} (Next Unreleased)</span>
            </div>
            <p className="text-xs tabular-nums">
              {!savedDeadlineDate ? (
                <span className={mutedText}>No deadline set · Staff can submit duty requests anytime</span>
              ) : isDeadlinePassed ? (
                <span className={isNight ? 'text-rose-300 font-medium' : 'text-rose-700 font-medium'}>
                  Closed on {formatFriendlyRequestDate(savedDeadlineDate)} · Staff submissions are locked
                </span>
              ) : daysLeftToDeadline === 0 ? (
                <span className={isNight ? 'text-amber-300 font-medium' : 'text-amber-700 font-medium'}>
                  Closes today ({formatFriendlyRequestDate(savedDeadlineDate)}) · Last day for staff submissions
                </span>
              ) : (
                <span className={isNight ? 'text-emerald-300 font-medium' : 'text-emerald-700 font-medium'}>
                  Open until {formatFriendlyRequestDate(savedDeadlineDate)} · {daysLeftToDeadline}{' '}
                  {daysLeftToDeadline === 1 ? 'day' : 'days'} left
                </span>
              )}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <input
              type="date"
              value={deadlineDraftDate}
              disabled={savingDeadline}
              aria-label={`Duty request deadline for ${nextUnreleasedMonthLabel}`}
              onChange={e => setDeadlineDraftDate(e.target.value)}
              className={`rounded-lg border px-2.5 py-1.5 text-xs font-mono tabular-nums outline-none ${inputClass}`}
            />
            <button
              type="button"
              disabled={savingDeadline || !deadlineDraftDate || deadlineDraftDate === savedDeadlineDate}
              onClick={() => void handleSaveDeadline()}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer transition-colors ${primaryActionBtn}`}
            >
              {savingDeadline ? 'Saving…' : savedDeadlineDate ? 'Update Deadline' : 'Set Deadline'}
            </button>
            {savedDeadlineDate && (
              <button
                type="button"
                disabled={savingDeadline}
                onClick={() => void handleClearDeadline()}
                className={`px-2.5 py-1.5 rounded-lg border text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer transition-colors ${secondaryActionBtn}`}
              >
                Clear
              </button>
            )}
          </div>
        </div>
      )}

      {/* Admin Delete / Reset History by Period Panel */}
      {members && resetPanelOpen && (
        <AdminHistoryResetPanel
          items={items}
          members={members}
          staff={staff}
          notifications={notifications}
          exchangeRequests={exchangeRequests}
          cloudSwapInbox={cloudSwapInbox}
          theme={theme}
          defaultOwnerId={
            focusedReportStaffKey && focusedReportStaffKey.startsWith('member:')
              ? focusedReportStaffKey.slice('member:'.length)
              : 'ALL'
          }
          onExecuteReset={handleExecuteHistoryReset}
          onClose={() => setResetPanelOpen(false)}
        />
      )}

      {/* Feedback Alerts */}
      {status && (
        <p role="alert" className={`text-xs font-semibold ${isNight ? 'text-rose-300' : 'text-rose-700'}`}>
          {status}
        </p>
      )}

      {applyNotice && (
        <div
          role="status"
          className={`rounded-xl border px-4 py-3 text-xs flex flex-wrap items-center justify-between gap-3 ${
            applyNotice.tone === 'success'
              ? isNight
                ? 'bg-emerald-950/40 border-emerald-800/60 text-emerald-200'
                : 'bg-emerald-50/80 border-emerald-200 text-emerald-900'
              : isNight
              ? 'bg-amber-950/40 border-amber-800/60 text-amber-200'
              : 'bg-amber-50/80 border-amber-200 text-amber-900'
          }`}
        >
          <span className="font-medium flex items-center gap-2">
            <CheckCircle2 size={15} className="shrink-0" />
            {applyNotice.text}
          </span>
          {applyNotice.tone === 'success' && applyNotice.year && applyNotice.monthName && onNavigateToMonth && (
            <button
              type="button"
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer ${primaryActionBtn}`}
              onClick={() => onNavigateToMonth(applyNotice.year!, applyNotice.monthName!)}
            >
              Open {applyNotice.monthName} {applyNotice.year} Grid
            </button>
          )}
        </div>
      )}

      {/* Staff Direct Submit Form (non-admin fallback view) */}
      {!members && (
        <form
          className="flex flex-wrap gap-2"
          onSubmit={e => submit(e).catch((err: any) => setStatus(err?.message || 'Submission failed.'))}
        >
          <input name="duty_date" className={`rounded-lg border px-3 py-2 text-xs outline-none ${inputClass}`} type="date" required />
          <input
            name="request"
            className={`rounded-lg border px-3 py-2 text-xs outline-none flex-1 min-w-[200px] ${inputClass}`}
            required
            maxLength={400}
            placeholder="Requested shift or swap · no patient details"
          />
          <button type="submit" className={`px-4 py-2 rounded-lg text-xs font-semibold cursor-pointer ${primaryActionBtn}`}>
            Submit Request
          </button>
        </form>
      )}

      {/* 3-Month Staff History Report Mode (Admin) */}
      {members && viewMode === 'report' ? (
        <StaffRequestsHistoryReport
          items={items}
          members={members}
          memberEmails={memberEmails}
          staff={staff}
          publishedMonths={publishedMonths}
          theme={theme}
          initialStaffKey={focusedReportStaffKey}
          onClearInitialStaff={() => {
            setFocusedReportStaffKey(null);
            onClearInitialReportStaff?.();
          }}
          parseRequestedDutyShift={parseRequestedDutyShift}
          findStaffMemberForRequest={findStaffMemberForRequest}
        />
      ) : (
        <>
          {/* Filter Bar + Search + Bulk Sync */}
          {members && enrichedRows.length > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className={`inline-flex flex-wrap items-center gap-1 p-1 rounded-xl border ${segmentWrap}`}>
                {(
                  [
                    { id: 'all', label: `All (${counts.all})` },
                    { id: 'needs_action', label: `Needs Action (${counts.needsAction})` },
                    { id: 'swaps', label: `Shift Swaps (${counts.swaps})` },
                    { id: 'duties', label: `Next Month Duties (${counts.duties})` }
                  ] as const
                ).map(tab => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setFilterTab(tab.id)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap tabular-nums cursor-pointer ${
                      filterTab === tab.id ? segmentActive : segmentInactive
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {counts.unsyncedDuties > 0 && (
                  <button
                    type="button"
                    onClick={handleSyncAllToGrid}
                    className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer tabular-nums ${primaryActionBtn}`}
                  >
                    Sync All to Grid ({counts.unsyncedDuties})
                  </button>
                )}
                <div className="relative">
                  <Search size={13} className={`absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none ${mutedText}`} />
                  <input
                    type="search"
                    value={searchQuery}
                    onChange={e => setSearchQuery(e.target.value)}
                    placeholder="Search staff or date…"
                    className={`pl-8 pr-3 py-1.5 rounded-lg border text-xs outline-none w-48 sm:w-56 ${inputClass}`}
                  />
                </div>
              </div>
            </div>
          )}

          {/* Empty State */}
          {filteredRows.length === 0 ? (
            <div className={`py-8 text-center border-t ${dividerClass}`}>
              <p className={`text-sm font-medium ${headingText}`}>
                {enrichedRows.length === 0
                  ? 'No duty requests yet'
                  : filterTab === 'needs_action'
                  ? 'No requests need your approval right now'
                  : 'No matching requests found'}
              </p>
              <p className={`text-xs mt-1 ${mutedText}`}>
                {enrichedRows.length === 0
                  ? 'Shift swaps and next-month staff duty preferences will appear here.'
                  : 'Try switching filters or clearing the search box.'}
              </p>
            </div>
          ) : (
        /* Clean Hairline-Divided Request List */
        <div className={`divide-y border-t ${dividerClass}`}>
          {filteredRows.map(row => {
            const {
              r,
              ownerName,
              isSwap,
              parsedSwap,
              swapPeer,
              parsedShift,
              isAutoUnreleasedDutyRequest,
              isSyncedInGrid,
              canManualSync,
              needsAdminDecision,
              canAdminApproveSwap,
              peerColleagueLabel
            } = row;

            const isBusy = busyId === r.id;

            // Render Shift Swap row with clean, scannable two-party status
            if (isSwap) {
              const swapDateLabel =
                parsedSwap?.targetDate && parsedSwap.targetDate !== parsedSwap.myDate
                  ? `${formatFriendlyRequestDate(parsedSwap.myDate)} ⇄ ${formatFriendlyRequestDate(parsedSwap.targetDate)}`
                  : formatFriendlyRequestDate(parsedSwap?.myDate || r.duty_date);

              const shiftDetail =
                parsedSwap?.myShift || parsedSwap?.targetShift
                  ? `Shift ${parsedSwap.myShift || '—'} ⇄ ${parsedSwap.targetShift || '—'}`
                  : 'Shift swap';

              const isApproved = r.status === 'Approved';
              const isDeclined = r.status === 'Declined' || swapPeer?.peerStatus === 'declined';

              return (
                <div
                  key={r.id}
                  className={`py-3.5 px-2 -mx-2 rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-3 transition-colors ${rowHover}`}
                >
                  <div className="space-y-1 min-w-0 flex-1">
                    <div className={`text-sm font-semibold flex flex-wrap items-center gap-1.5 ${headingText}`}>
                      {members ? (
                        <button
                          type="button"
                          onClick={() => openStaffReport(r.owner)}
                          title={`View request history report for ${ownerName}`}
                          className="hover:underline cursor-pointer text-left"
                        >
                          {ownerName}
                        </button>
                      ) : (
                        <span>{ownerName}</span>
                      )}
                      <ArrowRightLeft size={13} className={mutedText} />
                      <span>{peerColleagueLabel}</span>
                      <span aria-hidden="true" className={mutedText}>·</span>
                      <span className="font-mono text-xs tabular-nums">{swapDateLabel}</span>
                    </div>

                    <div className={`text-xs flex flex-wrap items-center gap-1.5 ${mutedText}`}>
                      <span>{shiftDetail}</span>
                      {parsedSwap?.note && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="truncate max-w-md">{parsedSwap.note}</span>
                        </>
                      )}
                    </div>

                    {/* Friendly step status only while Pending (never stale "Awaiting" on already approved swaps!) */}
                    {r.status === 'Pending' && (
                      <div className="text-xs font-medium">
                        {swapPeer?.peerStatus === 'accepted' ? (
                          <span className={isNight ? 'text-emerald-300' : 'text-emerald-700'}>
                            Both colleagues accepted ({ownerName} &amp; {swapPeer.respondedBy || peerColleagueLabel}) · Ready for your approval
                          </span>
                        ) : swapPeer?.peerStatus === 'declined' ? (
                          <span className={isNight ? 'text-rose-300' : 'text-rose-700'}>
                            Declined by {swapPeer.respondedBy || peerColleagueLabel}
                          </span>
                        ) : (
                          <span className={isNight ? 'text-amber-300' : 'text-amber-700'}>
                            1. {ownerName} requested · 2. Waiting for {peerColleagueLabel} to accept · 3. Admin approval locked
                          </span>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Right Status / Action Zone */}
                  <div className="flex items-center gap-2 shrink-0">
                    {needsAdminDecision ? (
                      <>
                        <button
                          type="button"
                          disabled={isBusy || !canAdminApproveSwap}
                          title={
                            !canAdminApproveSwap
                              ? `Waiting for ${peerColleagueLabel} to accept before Admin can approve`
                              : 'Approve shift swap and update rota grid'
                          }
                          className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer ${primaryActionBtn}`}
                          onClick={() => decide(r, 'Approved').catch((err: any) => setStatus(err?.message || 'Update failed.'))}
                        >
                          <Check size={13} />
                          {isBusy ? 'Saving…' : canAdminApproveSwap ? 'Approve' : 'Awaiting Peer'}
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          className={`px-3 py-1.5 rounded-lg border text-xs font-semibold inline-flex items-center gap-1 whitespace-nowrap cursor-pointer ${secondaryActionBtn}`}
                          onClick={() => decide(r, 'Declined').catch((err: any) => setStatus(err?.message || 'Update failed.'))}
                        >
                          <X size={13} />
                          Decline
                        </button>
                      </>
                    ) : (
                      <span
                        className={`text-xs font-semibold whitespace-nowrap ${
                          isApproved
                            ? isNight
                              ? 'text-emerald-300'
                              : 'text-emerald-700'
                            : isDeclined
                            ? isNight
                              ? 'text-rose-300'
                              : 'text-rose-700'
                            : mutedText
                        }`}
                      >
                        {isApproved
                          ? 'Approved'
                          : swapPeer?.peerStatus === 'declined'
                          ? 'Declined by colleague'
                          : r.status}
                      </span>
                    )}
                  </div>
                </div>
              );
            }

            // Render Next-Month Duty Request row (compact, scannable, zero clutter)
            const conciseDuty = parsedShift ? formatConciseDutyLabel(parsedShift.shift, r.request) : r.request;
            const notePart = r.request.includes(' — ') ? r.request.split(' — ').slice(1).join(' — ').trim() : '';

            return (
              <div
                key={r.id}
                className={`py-2.5 px-2 -mx-2 rounded-xl flex flex-wrap items-center justify-between gap-3 transition-colors ${rowHover}`}
              >
                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 min-w-0 flex-1 text-sm">
                  {members ? (
                    <button
                      type="button"
                      onClick={() => openStaffReport(r.owner)}
                      title={`View request history report for ${ownerName}`}
                      className={`font-semibold hover:underline cursor-pointer text-left ${headingText}`}
                    >
                      {ownerName}
                    </button>
                  ) : (
                    <span className={`font-semibold ${headingText}`}>{ownerName}</span>
                  )}
                  <span aria-hidden="true" className={mutedText}>·</span>
                  <span className={`font-mono text-xs tabular-nums ${mutedText}`}>
                    {formatFriendlyRequestDate(r.duty_date)}
                  </span>
                  <span aria-hidden="true" className={mutedText}>·</span>
                  <span className={`text-xs font-medium ${headingText}`}>{conciseDuty}</span>
                  {notePart && (
                    <>
                      <span aria-hidden="true" className={mutedText}>·</span>
                      <span className={`text-xs truncate max-w-xs ${mutedText}`}>{notePart}</span>
                    </>
                  )}
                </div>

                <div className="flex items-center gap-2.5 shrink-0">
                  <span
                    className={`text-xs font-semibold whitespace-nowrap ${
                      isSyncedInGrid || r.status === 'Approved' || (isAutoUnreleasedDutyRequest && r.status !== 'Declined')
                        ? isNight
                          ? 'text-emerald-300'
                          : 'text-emerald-700'
                        : r.status === 'Declined'
                        ? isNight
                          ? 'text-rose-300'
                          : 'text-rose-700'
                        : isNight
                        ? 'text-amber-300'
                        : 'text-amber-700'
                    }`}
                  >
                    {isSyncedInGrid
                      ? 'In Rota Grid'
                      : isAutoUnreleasedDutyRequest && r.status !== 'Declined'
                      ? 'Auto-Entered'
                      : r.status}
                  </span>

                  {canManualSync && (
                    <button
                      type="button"
                      className={`px-2.5 py-1 rounded-lg border text-xs font-semibold whitespace-nowrap cursor-pointer ${secondaryActionBtn}`}
                      onClick={() => applyRequestToRota(r, 'Synced')}
                    >
                      Sync
                    </button>
                  )}

                  {needsAdminDecision && (
                    <>
                      <button
                        type="button"
                        disabled={isBusy}
                        className={`px-3 py-1 rounded-lg text-xs font-semibold whitespace-nowrap cursor-pointer ${primaryActionBtn}`}
                        onClick={() => decide(r, 'Approved').catch((err: any) => setStatus(err?.message || 'Update failed.'))}
                      >
                        {isBusy ? 'Saving…' : 'Approve'}
                      </button>
                      <button
                        type="button"
                        disabled={isBusy}
                        className={`px-2.5 py-1 rounded-lg border text-xs font-semibold whitespace-nowrap cursor-pointer ${secondaryActionBtn}`}
                        onClick={() => decide(r, 'Declined').catch((err: any) => setStatus(err?.message || 'Update failed.'))}
                      >
                        Decline
                      </button>
                    </>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
        </>
      )}
    </section>
  );
}
