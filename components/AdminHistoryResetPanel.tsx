import React, { useMemo, useState } from 'react';
import { AlertTriangle, Calendar, Trash2, X } from 'lucide-react';
import type { AppNotification, DutyExchangeRequest, StaffMember, ThemeType } from '../types';
import {
  isDutySwapRequestText,
  isSwapResponseRow,
  namesMatch,
  parseDutySwapRequest,
  type RawDutyRequestRow,
  type SharedSwapInboxItem
} from '../lib/dutySwapUtils';

export type HistoryResetTarget = 'requests' | 'logs' | 'both';

export interface HistoryResetParams {
  target: HistoryResetTarget;
  ownerId: string; // 'ALL' or member UUID
  ownerName?: string;
  startDate: string; // YYYY-MM-DD
  endDate: string; // YYYY-MM-DD
}

interface AdminHistoryResetPanelProps {
  items: RawDutyRequestRow[];
  members: Array<{ id: string; name: string }>;
  staff: StaffMember[];
  notifications: AppNotification[];
  exchangeRequests: DutyExchangeRequest[];
  cloudSwapInbox: SharedSwapInboxItem[];
  theme: ThemeType;
  defaultOwnerId?: string;
  onExecuteReset: (params: HistoryResetParams) => Promise<{ deletedRequests: number; clearedLogs: number }>;
  onClose: () => void;
}

function toIsoDate(year: number, monthIndexZeroBased: number, day: number): string {
  const d = new Date(year, monthIndexZeroBased, day);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function monthRange(year: number, monthIndexZeroBased: number): { start: string; end: string } {
  const lastDay = new Date(year, monthIndexZeroBased + 1, 0).getDate();
  return {
    start: toIsoDate(year, monthIndexZeroBased, 1),
    end: toIsoDate(year, monthIndexZeroBased, lastDay)
  };
}

function formatFriendlyDate(dateStr?: string): string {
  if (!dateStr || !/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return dateStr || '—';
  const [y, m, d] = dateStr.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric'
  });
}

export const AdminHistoryResetPanel: React.FC<AdminHistoryResetPanelProps> = ({
  items,
  members,
  staff,
  notifications,
  exchangeRequests,
  cloudSwapInbox,
  theme,
  defaultOwnerId = 'ALL',
  onExecuteReset,
  onClose
}) => {
  const now = new Date();
  const initialRange = monthRange(now.getFullYear(), now.getMonth());

  const [target, setTarget] = useState<HistoryResetTarget>('both');
  const [ownerId, setOwnerId] = useState<string>(defaultOwnerId);
  const [startDate, setStartDate] = useState<string>(initialRange.start);
  const [endDate, setEndDate] = useState<string>(initialRange.end);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const sortedMembers = useMemo(
    () => [...members].sort((a, b) => (a.name || '').localeCompare(b.name || '')),
    [members]
  );

  const selectedMember = useMemo(
    () => (ownerId !== 'ALL' ? members.find(m => m.id === ownerId) || null : null),
    [members, ownerId]
  );

  const selectedStaff = useMemo(() => {
    if (!selectedMember) return null;
    return staff.find(s => namesMatch(s.name, selectedMember.name)) || null;
  }, [selectedMember, staff]);

  const isDateRangeValid =
    /^\d{4}-\d{2}-\d{2}$/.test(startDate) &&
    /^\d{4}-\d{2}-\d{2}$/.test(endDate) &&
    startDate <= endDate;

  // Live preview of matching requests and logs for the chosen period and staff scope
  const impact = useMemo(() => {
    if (!isDateRangeValid) {
      return { dutyRequests: 0, swapRequests: 0, totalRequests: 0, logEntries: 0 };
    }

    const inRange = (raw?: string) => {
      const d = (raw || '').slice(0, 10);
      return /^\d{4}-\d{2}-\d{2}$/.test(d) && d >= startDate && d <= endDate;
    };

    let dutyRequests = 0;
    let swapRequests = 0;

    for (const r of items) {
      if (isSwapResponseRow(r.request)) continue;
      const dateVal = /^\d{4}-\d{2}-\d{2}$/.test(r.duty_date || '')
        ? r.duty_date
        : (r.created_at || '').slice(0, 10);
      if (!inRange(dateVal)) continue;

      const isSwap = isDutySwapRequestText(r.request);
      if (selectedMember) {
        const parsedSwap = isSwap ? parseDutySwapRequest(r.request, r.duty_date) : null;
        const isPeer = Boolean(parsedSwap?.targetStaffName && namesMatch(parsedSwap.targetStaffName, selectedMember.name));
        if (r.owner !== selectedMember.id && !isPeer) continue;
      }

      if (isSwap) swapRequests++;
      else dutyRequests++;
    }

    let logEntries = 0;
    const seenCloudSwapIds = new Set<string>();

    // Cloud swap log entries shown in NotificationCenter -> Swap Log
    for (const s of cloudSwapInbox) {
      const dateVal = /^\d{4}-\d{2}-\d{2}$/.test(s.dutyDate || '')
        ? s.dutyDate
        : (s.createdAt || '').slice(0, 10);
      if (!inRange(dateVal)) continue;
      if (selectedMember) {
        const matchesOwner = s.ownerId === selectedMember.id || namesMatch(s.ownerName, selectedMember.name);
        const matchesPeer = namesMatch(s.targetStaffName, selectedMember.name);
        if (!matchesOwner && !matchesPeer) continue;
      }
      seenCloudSwapIds.add(s.id);
      logEntries++;
    }

    // In-session local exchange request logs
    for (const req of exchangeRequests) {
      const dateVal = /^\d{4}-\d{2}-\d{2}$/.test(req.requestorDate || '')
        ? req.requestorDate
        : (req.createdAt || '').slice(0, 10);
      if (!inRange(dateVal)) continue;
      if (selectedMember) {
        const matchesReq = namesMatch(req.requestorStaffName, selectedMember.name) || (selectedStaff && req.requestorStaffId === selectedStaff.id);
        const matchesTarget = namesMatch(req.targetStaffName, selectedMember.name) || (selectedStaff && req.targetStaffId === selectedStaff.id);
        if (!matchesReq && !matchesTarget) continue;
      }
      logEntries++;
    }

    // In-session notification logs
    for (const notif of notifications) {
      if (!inRange(notif.createdAt)) continue;
      if (selectedMember) {
        const matchesEmail = Boolean(selectedStaff?.email && notif.recipientEmail?.toLowerCase() === selectedStaff.email.toLowerCase());
        const matchesId = Boolean(selectedStaff && notif.recipientStaffId === selectedStaff.id);
        const matchesName = Boolean(
          (notif.title && notif.title.toLowerCase().includes(selectedMember.name.toLowerCase())) ||
            (notif.message && notif.message.toLowerCase().includes(selectedMember.name.toLowerCase()))
        );
        if (!matchesEmail && !matchesId && !matchesName) continue;
      }
      logEntries++;
    }

    return {
      dutyRequests,
      swapRequests,
      totalRequests: dutyRequests + swapRequests,
      logEntries,
      cloudSwapCount: seenCloudSwapIds.size
    };
  }, [items, cloudSwapInbox, exchangeRequests, notifications, selectedMember, selectedStaff, startDate, endDate, isDateRangeValid]);

  const affectedTotal =
    target === 'requests'
      ? impact.totalRequests
      : target === 'logs'
      ? impact.logEntries
      : impact.totalRequests + impact.logEntries;

  function applyPreset(preset: 'this_month' | 'last_month' | 'next_month' | 'last_3_months' | 'older_than_3m') {
    setConfirmOpen(false);
    setError('');
    const y = now.getFullYear();
    const m = now.getMonth();
    if (preset === 'this_month') {
      const r = monthRange(y, m);
      setStartDate(r.start);
      setEndDate(r.end);
    } else if (preset === 'last_month') {
      const r = monthRange(y, m - 1);
      setStartDate(r.start);
      setEndDate(r.end);
    } else if (preset === 'next_month') {
      const r = monthRange(y, m + 1);
      setStartDate(r.start);
      setEndDate(r.end);
    } else if (preset === 'last_3_months') {
      const first = monthRange(y, m - 2);
      const last = monthRange(y, m);
      setStartDate(first.start);
      setEndDate(last.end);
    } else {
      const cutoff = monthRange(y, m - 3);
      setStartDate('2020-01-01');
      setEndDate(cutoff.end);
    }
  }

  async function handleConfirmReset() {
    if (!isDateRangeValid || busy) return;
    setBusy(true);
    setError('');
    try {
      await onExecuteReset({
        target,
        ownerId,
        ownerName: selectedMember?.name,
        startDate,
        endDate
      });
      setConfirmOpen(false);
    } catch (e: any) {
      setError(e?.message || 'Unable to reset history. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  // Theme tokens matching CloudControls.tsx
  const isNight = theme === 'Night';
  const panelSurface = isNight
    ? 'bg-slate-900/60 border-slate-700/80 text-slate-100'
    : theme === 'Day'
    ? 'bg-stone-50/90 border-stone-200/90 text-stone-900'
    : 'bg-slate-50/80 border-slate-200/90 text-slate-900';
  const headingText = isNight ? 'text-slate-100' : theme === 'Day' ? 'text-stone-900' : 'text-slate-900';
  const mutedText = isNight ? 'text-slate-400' : theme === 'Day' ? 'text-stone-500' : 'text-slate-500';
  const dividerClass = isNight ? 'border-slate-700/70' : theme === 'Day' ? 'border-stone-200/80' : 'border-slate-200/80';
  const inputClass = isNight
    ? 'bg-slate-900 border-slate-700 text-slate-100 focus:border-sky-500'
    : 'bg-white border-slate-200 text-slate-900 focus:border-slate-400';
  const segmentWrap = isNight
    ? 'bg-slate-950/60 border-slate-700/80'
    : theme === 'Day'
    ? 'bg-stone-100 border-stone-200'
    : 'bg-white border-slate-200';
  const segmentActive = isNight ? 'bg-[#253348] text-sky-100 shadow-2xs' : 'bg-slate-900 text-white';
  const segmentInactive = isNight ? 'text-slate-400 hover:text-slate-200' : 'text-slate-600 hover:text-slate-900';
  const secondaryBtn = isNight
    ? 'border-slate-700 bg-slate-800/80 hover:bg-slate-800 text-slate-200 disabled:opacity-40'
    : 'border-slate-200 bg-white hover:bg-slate-50 text-slate-700 disabled:opacity-40';
  const dangerBtn = isNight
    ? 'bg-rose-600 hover:bg-rose-500 text-white disabled:opacity-40'
    : 'bg-rose-700 hover:bg-rose-800 text-white disabled:opacity-40';

  const targetSummaryText =
    target === 'requests'
      ? 'staff requests'
      : target === 'logs'
      ? 'activity & swap logs'
      : 'staff requests and logs';

  return (
    <div className={`rounded-xl border p-4 sm:p-5 space-y-4 no-print ${panelSurface}`}>
      <div className="flex items-start justify-between gap-3">
        <div className="space-y-0.5">
          <h3 className={`text-sm font-bold flex items-center gap-2 ${headingText}`}>
            <Trash2 size={14} className={isNight ? 'text-rose-300' : 'text-rose-700'} />
            Delete or Reset Staff History by Period
          </h3>
          <p className={`text-xs ${mutedText}`}>
            Clear staff request records, activity/swap logs, or both for a specific date range. Saved Rota Schedule grid entries are not changed.
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          disabled={busy}
          aria-label="Close history reset panel"
          className={`p-1.5 rounded-lg border cursor-pointer transition-colors ${secondaryBtn}`}
        >
          <X size={14} />
        </button>
      </div>

      {/* Controls Grid */}
      <div className="grid gap-4 md:grid-cols-3">
        {/* 1. What to clear */}
        <div className="space-y-1.5">
          <span className={`block text-xs font-semibold ${mutedText}`}>What to delete / reset</span>
          <div className={`inline-flex w-full p-1 rounded-lg border ${segmentWrap}`}>
            {(
              [
                { id: 'requests', label: 'Requests' },
                { id: 'logs', label: 'Logs' },
                { id: 'both', label: 'Both' }
              ] as const
            ).map(opt => (
              <button
                key={opt.id}
                type="button"
                disabled={busy}
                onClick={() => {
                  setTarget(opt.id);
                  setConfirmOpen(false);
                }}
                className={`flex-1 px-2.5 py-1.5 rounded-md text-xs font-semibold whitespace-nowrap cursor-pointer transition-colors ${
                  target === opt.id ? segmentActive : segmentInactive
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        {/* 2. Staff Scope */}
        <label className="space-y-1.5 block">
          <span className={`block text-xs font-semibold ${mutedText}`}>Staff member</span>
          <select
            value={ownerId}
            disabled={busy}
            onChange={e => {
              setOwnerId(e.target.value);
              setConfirmOpen(false);
            }}
            className={`w-full rounded-lg border px-3 py-2 text-xs font-semibold outline-none cursor-pointer ${inputClass}`}
          >
            <option value="ALL">All Staff ({members.length})</option>
            {sortedMembers.map(m => (
              <option key={m.id} value={m.id}>
                {m.name}
              </option>
            ))}
          </select>
        </label>

        {/* 3. Date Range */}
        <div className="space-y-1.5">
          <span className={`block text-xs font-semibold ${mutedText}`}>Specific period</span>
          <div className="grid grid-cols-2 gap-2">
            <input
              type="date"
              value={startDate}
              disabled={busy}
              aria-label="Start date"
              onChange={e => {
                setStartDate(e.target.value);
                setConfirmOpen(false);
              }}
              className={`rounded-lg border px-2.5 py-1.5 text-xs font-mono tabular-nums outline-none ${inputClass}`}
            />
            <input
              type="date"
              value={endDate}
              disabled={busy}
              aria-label="End date"
              onChange={e => {
                setEndDate(e.target.value);
                setConfirmOpen(false);
              }}
              className={`rounded-lg border px-2.5 py-1.5 text-xs font-mono tabular-nums outline-none ${inputClass}`}
            />
          </div>
        </div>
      </div>

      {/* Quick Period Presets */}
      <div className="flex flex-wrap items-center gap-1.5">
        <span className={`text-xs font-medium mr-1 inline-flex items-center gap-1 ${mutedText}`}>
          <Calendar size={12} />
          Quick period:
        </span>
        {(
          [
            { id: 'this_month', label: 'This Month' },
            { id: 'last_month', label: 'Last Month' },
            { id: 'next_month', label: 'Next Month' },
            { id: 'last_3_months', label: 'Last 3 Months' },
            { id: 'older_than_3m', label: 'Older than 3 Months' }
          ] as const
        ).map(preset => (
          <button
            key={preset.id}
            type="button"
            disabled={busy}
            onClick={() => applyPreset(preset.id)}
            className={`px-2.5 py-1 rounded-lg border text-xs font-semibold whitespace-nowrap cursor-pointer transition-colors ${secondaryBtn}`}
          >
            {preset.label}
          </button>
        ))}
      </div>

      {!isDateRangeValid && (
        <p role="alert" className={`text-xs font-semibold ${isNight ? 'text-amber-300' : 'text-amber-700'}`}>
          Select a valid date range where the start date is on or before the end date.
        </p>
      )}

      {error && (
        <p role="alert" className={`text-xs font-semibold ${isNight ? 'text-rose-300' : 'text-rose-700'}`}>
          {error}
        </p>
      )}

      {/* Impact Preview + Two-Step Action Footer */}
      <div className={`pt-3 border-t flex flex-wrap items-center justify-between gap-3 ${dividerClass}`}>
        <div className="text-xs space-y-0.5">
          <div className={`font-semibold tabular-nums ${headingText}`}>
            {target !== 'logs' && (
              <span>
                {impact.totalRequests} {impact.totalRequests === 1 ? 'request' : 'requests'}
                {impact.totalRequests > 0 ? ` (${impact.dutyRequests} duty · ${impact.swapRequests} swap)` : ''}
              </span>
            )}
            {target === 'both' && <span className={`mx-1.5 ${mutedText}`}>·</span>}
            {target !== 'requests' && (
              <span>
                {impact.logEntries} {impact.logEntries === 1 ? 'log entry' : 'log entries'}
              </span>
            )}
          </div>
          <div className={mutedText}>
            Scope: {selectedMember ? selectedMember.name : 'All Staff'} · {formatFriendlyDate(startDate)} – {formatFriendlyDate(endDate)}
          </div>
        </div>

        {!confirmOpen ? (
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={busy}
              onClick={onClose}
              className={`px-3 py-1.5 rounded-lg border text-xs font-semibold whitespace-nowrap cursor-pointer ${secondaryBtn}`}
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={busy || !isDateRangeValid || affectedTotal === 0}
              onClick={() => setConfirmOpen(true)}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors ${dangerBtn}`}
            >
              <Trash2 size={13} />
              {affectedTotal === 0 ? 'Nothing to Clear' : 'Delete / Reset Selected'}
            </button>
          </div>
        ) : (
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <span className={`text-xs font-semibold inline-flex items-center gap-1.5 ${isNight ? 'text-rose-300' : 'text-rose-700'}`}>
              <AlertTriangle size={13} />
              Permanently reset {targetSummaryText}?
            </span>
            <button
              type="button"
              disabled={busy}
              onClick={handleConfirmReset}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap cursor-pointer transition-colors ${dangerBtn}`}
            >
              {busy ? 'Resetting…' : 'Confirm Reset'}
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => setConfirmOpen(false)}
              className={`px-3 py-1.5 rounded-lg border text-xs font-semibold whitespace-nowrap cursor-pointer ${secondaryBtn}`}
            >
              Cancel
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
