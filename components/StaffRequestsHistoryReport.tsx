import React, { useMemo, useState } from 'react';
import {
  ArrowLeft,
  ArrowRightLeft,
  Calendar,
  ChevronLeft,
  ChevronRight,
  Download,
  Printer,
  Search
} from 'lucide-react';
import { ShiftType, type StaffMember, type ThemeType } from '../types';
import {
  isDutySwapRequestText,
  isSwapResponseRow,
  namesMatch,
  parseDutySwapRequest,
  resolvePeerStatusForSwap,
  type RawDutyRequestRow
} from '../lib/dutySwapUtils';

export interface HistoryReportMember {
  id: string;
  name: string;
  role?: string;
  enabled?: boolean;
  email?: string;
}

interface StaffRequestsHistoryReportProps {
  items: RawDutyRequestRow[];
  members: HistoryReportMember[];
  memberEmails: Record<string, string>;
  staff: StaffMember[];
  publishedMonths: Record<string, string>;
  theme: ThemeType;
  initialStaffKey?: string | null;
  onClearInitialStaff?: () => void;
  parseRequestedDutyShift: (reqText: string) => { shift: ShiftType; displayCode: string } | null;
  findStaffMemberForRequest: (
    staffList: StaffMember[],
    ownerName?: string,
    ownerEmail?: string
  ) => StaffMember | null;
}

interface StaffProfile {
  key: string;
  memberId?: string;
  staffId?: string;
  name: string;
  email: string;
  subtitle: string;
  isSuspended?: boolean;
}

type DutyCategory = 'off' | 'morning' | 'evening' | 'night' | 'leave' | 'swap' | 'other';

interface NormalizedHistoryItem {
  id: string;
  dutyDate: string;
  monthKey: string;
  createdAt?: string;
  category: DutyCategory;
  isSwap: boolean;
  isColleagueSwap: boolean;
  label: string;
  detail?: string;
  note?: string;
  statusLabel: string;
  statusTone: 'positive' | 'pending' | 'declined';
  counterpartName?: string;
}

interface StaffWindowSummary {
  profile: StaffProfile;
  records: NormalizedHistoryItem[];
  monthCounts: [number, number, number];
  offCount: number;
  morningCount: number;
  eveningCount: number;
  nightCount: number;
  leaveCount: number;
  swapCount: number;
  approvedCount: number;
  pendingCount: number;
  declinedCount: number;
  total: number;
}

function addMonths(monthKey: string, delta: number): string {
  const [y, m] = monthKey.split('-').map(Number);
  const d = new Date(y, m - 1 + delta, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

function formatMonthLong(monthKey: string): string {
  const [y, m] = monthKey.split('-').map(Number);
  return new Date(y, m - 1, 1).toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
}

function formatMonthShort(monthKey: string): string {
  const [y, m] = monthKey.split('-').map(Number);
  return new Date(y, m - 1, 1).toLocaleDateString('en-US', { month: 'short', year: 'numeric' });
}

function formatShortDate(dateStr?: string): string {
  if (!dateStr) return '—';
  const clean = dateStr.slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(clean)) return dateStr;
  const [y, m, d] = clean.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric'
  });
}

function getDutyCategoryAndLabel(shift: ShiftType, rawText: string): { category: DutyCategory; label: string } {
  switch (shift) {
    case ShiftType.RequestedOff:
    case ShiftType.Off:
      return { category: 'off', label: 'Off (W)' };
    case ShiftType.RequestedMorning:
    case ShiftType.Morning:
      return { category: 'morning', label: 'Morning (1)' };
    case ShiftType.RequestedEvening:
    case ShiftType.Evening:
      return { category: 'evening', label: 'Evening (2)' };
    case ShiftType.RequestedNight:
    case ShiftType.Night:
      return { category: 'night', label: 'Night (3)' };
    case ShiftType.Leave:
      return { category: 'leave', label: 'Leave (L)' };
    case ShiftType.CompensationLeave:
      return { category: 'leave', label: 'Comp Leave (P)' };
    case ShiftType.PublicHoliday:
      return { category: 'leave', label: 'Public Holiday (H)' };
    case ShiftType.OtherLeave:
      return { category: 'leave', label: 'Other Leave (O)' };
    default:
      return { category: 'other', label: rawText };
  }
}

function escapeCsvCell(value: string | number): string {
  const str = String(value ?? '');
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export const StaffRequestsHistoryReport: React.FC<StaffRequestsHistoryReportProps> = ({
  items,
  members,
  memberEmails,
  staff,
  publishedMonths,
  theme,
  initialStaffKey,
  onClearInitialStaff,
  parseRequestedDutyShift,
  findStaffMemberForRequest
}) => {
  const now = new Date();
  const currentMonthKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  const nextMonthKey = addMonths(currentMonthKey, 1);

  // Default 3-month window includes next month whenever any requests exist for next month
  const defaultEndMonthKey = useMemo(() => {
    const hasNextMonthRequest = items.some(
      r => !isSwapResponseRow(r.request) && typeof r.duty_date === 'string' && r.duty_date.slice(0, 7) >= nextMonthKey
    );
    return hasNextMonthRequest ? nextMonthKey : currentMonthKey;
  }, [items, nextMonthKey, currentMonthKey]);

  const [endMonthKey, setEndMonthKey] = useState<string>(defaultEndMonthKey);
  const [selectedStaffKey, setSelectedStaffKey] = useState<string>(initialStaffKey || 'ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [detailFilter, setDetailFilter] = useState<'all' | 'duties' | 'swaps'>('all');
  const [showOnlyActive, setShowOnlyActive] = useState(false);

  // Sync if parent jumps directly to a specific staff member
  React.useEffect(() => {
    if (initialStaffKey) {
      setSelectedStaffKey(initialStaffKey);
      setDetailFilter('all');
    }
  }, [initialStaffKey]);

  // If items finish loading after mount and defaultEndMonthKey shifts to include next month while user hasn't navigated
  const [userChangedWindow, setUserChangedWindow] = useState(false);
  React.useEffect(() => {
    if (!userChangedWindow) {
      setEndMonthKey(defaultEndMonthKey);
    }
  }, [defaultEndMonthKey, userChangedWindow]);

  const windowMonths = useMemo<[string, string, string]>(() => {
    return [addMonths(endMonthKey, -2), addMonths(endMonthKey, -1), endMonthKey];
  }, [endMonthKey]);

  const windowMonthSet = useMemo(() => new Set<string>(windowMonths), [windowMonths]);

  const memberNameById = useMemo(() => {
    const map = new Map<string, string>();
    for (const m of members) {
      if (m?.id && m?.name) map.set(m.id, m.name);
    }
    return map;
  }, [members]);

  // Canonical unified list of staff profiles (all ward members + any directory staff without a login)
  const staffProfiles = useMemo<StaffProfile[]>(() => {
    const profiles: StaffProfile[] = [];
    const matchedStaffIds = new Set<string>();

    for (const m of members) {
      const email = (memberEmails[m.id] || m.email || '').trim();
      const matched = findStaffMemberForRequest(staff, m.name, email);
      if (matched) matchedStaffIds.add(matched.id);

      const subtitleParts: string[] = [];
      if (matched?.jobTitle) subtitleParts.push(matched.jobTitle);
      else if (m.role) subtitleParts.push(m.role === 'admin' ? 'Administrator' : 'Staff');
      if (email) subtitleParts.push(email);
      if (m.enabled === false) subtitleParts.push('Suspended');

      profiles.push({
        key: `member:${m.id}`,
        memberId: m.id,
        staffId: matched?.id,
        name: m.name || matched?.name || 'Staff Member',
        email,
        subtitle: subtitleParts.join(' · '),
        isSuspended: m.enabled === false
      });
    }

    for (const s of staff) {
      if (s.isInactive || matchedStaffIds.has(s.id)) continue;
      // Avoid duplicates if name already matched
      if (profiles.some(p => namesMatch(p.name, s.name))) continue;
      const subtitleParts: string[] = [];
      if (s.jobTitle) subtitleParts.push(s.jobTitle);
      if (s.email) subtitleParts.push(s.email);
      profiles.push({
        key: `staff:${s.id}`,
        staffId: s.id,
        name: s.name,
        email: s.email || '',
        subtitle: subtitleParts.join(' · ')
      });
    }

    return profiles.sort((a, b) => a.name.localeCompare(b.name));
  }, [members, memberEmails, staff, findStaffMemberForRequest]);

  // Build per-staff 3-month summaries & detailed records
  const summaries = useMemo<StaffWindowSummary[]>(() => {
    const visibleRequests = items.filter(r => !isSwapResponseRow(r.request));

    const summaryMap = new Map<string, StaffWindowSummary>();
    for (const profile of staffProfiles) {
      summaryMap.set(profile.key, {
        profile,
        records: [],
        monthCounts: [0, 0, 0],
        offCount: 0,
        morningCount: 0,
        eveningCount: 0,
        nightCount: 0,
        leaveCount: 0,
        swapCount: 0,
        approvedCount: 0,
        pendingCount: 0,
        declinedCount: 0,
        total: 0
      });
    }

    const addRecordToProfile = (profileKey: string, rec: NormalizedHistoryItem) => {
      const target = summaryMap.get(profileKey);
      if (!target) return;
      target.records.push(rec);
      const mIdx = windowMonths.indexOf(rec.monthKey);
      if (mIdx >= 0 && mIdx <= 2) {
        target.monthCounts[mIdx]++;
      }
      target.total++;
      if (rec.category === 'off') target.offCount++;
      else if (rec.category === 'morning') target.morningCount++;
      else if (rec.category === 'evening') target.eveningCount++;
      else if (rec.category === 'night') target.nightCount++;
      else if (rec.category === 'leave') target.leaveCount++;
      else if (rec.category === 'swap') target.swapCount++;

      if (rec.statusTone === 'positive') target.approvedCount++;
      else if (rec.statusTone === 'declined') target.declinedCount++;
      else target.pendingCount++;
    };

    for (const r of visibleRequests) {
      const dutyDate = typeof r.duty_date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(r.duty_date)
        ? r.duty_date
        : (r.created_at || '').slice(0, 10);
      const monthKey = dutyDate.slice(0, 7);
      if (!windowMonthSet.has(monthKey)) continue;

      const isSwap = isDutySwapRequestText(r.request);
      const ownerProfile = staffProfiles.find(p => p.memberId === r.owner);
      const ownerName = ownerProfile?.name || memberNameById.get(r.owner) || 'Staff Member';

      if (isSwap) {
        const parsedSwap = parseDutySwapRequest(r.request, dutyDate);
        const swapPeer = resolvePeerStatusForSwap(r, items, memberNameById, memberEmails, staff);
        const targetName = parsedSwap?.targetStaffName || 'Colleague';

        const isApproved = r.status === 'Approved';
        const isDeclined = r.status === 'Declined' || swapPeer.peerStatus === 'declined';
        const statusTone: 'positive' | 'pending' | 'declined' = isApproved
          ? 'positive'
          : isDeclined
          ? 'declined'
          : 'pending';
        const statusLabel = isApproved
          ? 'Approved'
          : swapPeer.peerStatus === 'declined'
          ? 'Declined by colleague'
          : r.status === 'Declined'
          ? 'Declined'
          : swapPeer.peerStatus === 'accepted'
          ? 'Ready for approval'
          : 'Awaiting colleague';

        const swapDateRange =
          parsedSwap?.targetDate && parsedSwap.targetDate !== parsedSwap.myDate
            ? `${formatShortDate(parsedSwap.myDate)} ⇄ ${formatShortDate(parsedSwap.targetDate)}`
            : undefined;
        const shiftText =
          parsedSwap?.myShift || parsedSwap?.targetShift
            ? `Shift ${parsedSwap.myShift || '—'} ⇄ ${parsedSwap.targetShift || '—'}`
            : undefined;
        const detail = [shiftText, swapDateRange].filter(Boolean).join(' · ') || undefined;

        if (ownerProfile) {
          addRecordToProfile(ownerProfile.key, {
            id: r.id,
            dutyDate,
            monthKey,
            createdAt: r.created_at,
            category: 'swap',
            isSwap: true,
            isColleagueSwap: false,
            label: `Shift swap with ${targetName}`,
            detail,
            note: parsedSwap?.note,
            statusLabel,
            statusTone,
            counterpartName: targetName
          });
        }

        // Also record on the 2nd-party colleague's history so admin sees both participants
        if (targetName) {
          const peerProfile = staffProfiles.find(
            p => p.key !== ownerProfile?.key && namesMatch(p.name, targetName)
          );
          if (peerProfile) {
            addRecordToProfile(peerProfile.key, {
              id: `${r.id}:peer`,
              dutyDate: parsedSwap?.targetDate && windowMonthSet.has(parsedSwap.targetDate.slice(0, 7))
                ? parsedSwap.targetDate
                : dutyDate,
              monthKey: parsedSwap?.targetDate && windowMonthSet.has(parsedSwap.targetDate.slice(0, 7))
                ? parsedSwap.targetDate.slice(0, 7)
                : monthKey,
              createdAt: r.created_at,
              category: 'swap',
              isSwap: true,
              isColleagueSwap: true,
              label: `Swap requested by ${ownerName}`,
              detail,
              note: parsedSwap?.note,
              statusLabel,
              statusTone,
              counterpartName: ownerName
            });
          }
        }
      } else if (ownerProfile) {
        const parsedShift = parseRequestedDutyShift(r.request);
        const { category, label } = parsedShift
          ? getDutyCategoryAndLabel(parsedShift.shift, r.request)
          : { category: 'other' as DutyCategory, label: r.request };
        const notePart = r.request.includes(' — ')
          ? r.request.split(' — ').slice(1).join(' — ').trim()
          : undefined;
        const isNextUnreleased = Boolean(monthKey > currentMonthKey && !publishedMonths[monthKey]);
        const isAutoEntered = Boolean(isNextUnreleased && parsedShift && r.status !== 'Declined');

        const statusTone: 'positive' | 'pending' | 'declined' =
          r.status === 'Approved' || isAutoEntered
            ? 'positive'
            : r.status === 'Declined'
            ? 'declined'
            : 'pending';
        const statusLabel =
          r.status === 'Approved'
            ? 'Approved'
            : isAutoEntered
            ? 'Auto-Entered'
            : r.status || 'Pending';

        addRecordToProfile(ownerProfile.key, {
          id: r.id,
          dutyDate,
          monthKey,
          createdAt: r.created_at,
          category,
          isSwap: false,
          isColleagueSwap: false,
          label,
          note: notePart,
          statusLabel,
          statusTone
        });
      }
    }

    // Sort each staff member's records chronologically descending by duty date
    for (const s of summaryMap.values()) {
      s.records.sort((a, b) => b.dutyDate.localeCompare(a.dutyDate) || String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
    }

    return Array.from(summaryMap.values()).sort((a, b) => {
      if (b.total !== a.total) return b.total - a.total;
      return a.profile.name.localeCompare(b.profile.name);
    });
  }, [
    items,
    staffProfiles,
    windowMonths,
    windowMonthSet,
    memberNameById,
    memberEmails,
    staff,
    parseRequestedDutyShift,
    currentMonthKey,
    publishedMonths
  ]);

  const wardTotals = useMemo(() => {
    let totalRequests = 0;
    let staffWithRequests = 0;
    let totalOff = 0;
    let totalShifts = 0;
    let totalSwaps = 0;

    // Count unique requests (avoid double-counting peer swap copies in ward totals)
    for (const s of summaries) {
      if (s.total > 0) staffWithRequests++;
      for (const rec of s.records) {
        if (rec.isColleagueSwap) continue;
        totalRequests++;
        if (rec.category === 'off') totalOff++;
        else if (rec.category === 'morning' || rec.category === 'evening' || rec.category === 'night') totalShifts++;
        else if (rec.category === 'swap') totalSwaps++;
      }
    }
    return { totalRequests, staffWithRequests, totalOff, totalShifts, totalSwaps };
  }, [summaries]);

  const selectedSummary = useMemo(() => {
    if (selectedStaffKey === 'ALL') return null;
    return summaries.find(s => s.profile.key === selectedStaffKey) || null;
  }, [summaries, selectedStaffKey]);

  const filteredOverview = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return summaries.filter(s => {
      if (showOnlyActive && s.total === 0) return false;
      if (!q) return true;
      return `${s.profile.name} ${s.profile.email} ${s.profile.subtitle}`.toLowerCase().includes(q);
    });
  }, [summaries, searchQuery, showOnlyActive]);

  const filteredDetailRecords = useMemo(() => {
    if (!selectedSummary) return [];
    return selectedSummary.records.filter(rec => {
      if (detailFilter === 'swaps') return rec.isSwap;
      if (detailFilter === 'duties') return !rec.isSwap;
      return true;
    });
  }, [selectedSummary, detailFilter]);

  function shiftWindow(delta: number) {
    setUserChangedWindow(true);
    setEndMonthKey(prev => addMonths(prev, delta));
  }

  function resetToLatestWindow() {
    setUserChangedWindow(false);
    setEndMonthKey(defaultEndMonthKey);
  }

  function selectStaff(key: string) {
    setSelectedStaffKey(key);
    setDetailFilter('all');
    if (key === 'ALL' && onClearInitialStaff) {
      onClearInitialStaff();
    }
  }

  function handleExportCsv() {
    const periodSlug = `${windowMonths[0]}_to_${windowMonths[2]}`;
    let rows: Array<Array<string | number>> = [];
    let filename = `ward_requests_3mo_${periodSlug}.csv`;

    if (selectedSummary) {
      const safeName = selectedSummary.profile.name.replace(/[^a-z0-9]+/gi, '_').replace(/^_|_$/g, '');
      filename = `staff_requests_${safeName}_${periodSlug}.csv`;
      rows = [
        ['Staff Member', 'Duty Date', 'Month', 'Request Type', 'Details', 'Note', 'Status', 'Submitted Date'],
        ...selectedSummary.records.map(rec => [
          selectedSummary.profile.name,
          rec.dutyDate,
          formatMonthShort(rec.monthKey),
          rec.label,
          rec.detail || (rec.isColleagueSwap ? 'Colleague party' : ''),
          rec.note || '',
          rec.statusLabel,
          rec.createdAt ? rec.createdAt.slice(0, 10) : ''
        ])
      ];
    } else {
      rows = [
        [
          'Staff Member',
          'Email',
          formatMonthShort(windowMonths[0]),
          formatMonthShort(windowMonths[1]),
          formatMonthShort(windowMonths[2]),
          'Off (W)',
          'Morning (1)',
          'Evening (2)',
          'Night (3)',
          'Shift Swaps',
          'Approved / Auto',
          'Pending',
          'Declined',
          '3-Month Total'
        ],
        ...filteredOverview.map(s => [
          s.profile.name,
          s.profile.email,
          s.monthCounts[0],
          s.monthCounts[1],
          s.monthCounts[2],
          s.offCount,
          s.morningCount,
          s.eveningCount,
          s.nightCount,
          s.swapCount,
          s.approvedCount,
          s.pendingCount,
          s.declinedCount,
          s.total
        ])
      ];
    }

    const csv = rows.map(row => row.map(escapeCsvCell).join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', filename);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  }

  // Theme tokens aligned with CloudControls / App.tsx
  const isNight = theme === 'Night';
  const headingText = isNight ? 'text-slate-100' : theme === 'Day' ? 'text-stone-900' : 'text-slate-900';
  const mutedText = isNight ? 'text-slate-400' : theme === 'Day' ? 'text-stone-500' : 'text-slate-500';
  const dividerClass = isNight ? 'border-slate-700/70' : theme === 'Day' ? 'border-stone-200/80' : 'border-slate-200/80';
  const subtleSurface = isNight
    ? 'bg-slate-900/50 border-slate-700/70'
    : theme === 'Day'
    ? 'bg-stone-50/80 border-stone-200/80'
    : 'bg-slate-50/70 border-slate-200/80';
  const rowHover = isNight ? 'hover:bg-slate-800/40' : theme === 'Day' ? 'hover:bg-stone-50/80' : 'hover:bg-slate-50/80';
  const inputClass = isNight
    ? 'bg-slate-900/70 border-slate-700 text-slate-100 placeholder:text-slate-500 focus:border-sky-500'
    : 'bg-slate-50 border-slate-200 text-slate-900 placeholder:text-slate-400 focus:bg-white focus:border-slate-400';
  const secondaryBtn = isNight
    ? 'border-slate-700 bg-slate-800/80 hover:bg-slate-800 text-slate-200'
    : theme === 'Day'
    ? 'border-stone-200 bg-white hover:bg-stone-50 text-stone-700'
    : 'border-slate-200 bg-white hover:bg-slate-50 text-slate-700';
  const accentText = isNight
    ? 'text-sky-300'
    : theme === 'Colorful'
    ? 'text-emerald-700'
    : theme === 'Attractive'
    ? 'text-indigo-700'
    : theme === 'Day'
    ? 'text-stone-800'
    : 'text-slate-800';
  const segmentWrap = isNight
    ? 'bg-slate-900/70 border-slate-700/80'
    : theme === 'Day'
    ? 'bg-stone-100/90 border-stone-200/80'
    : 'bg-slate-100/90 border-slate-200/80';
  const segmentActive = isNight ? 'bg-[#253348] text-sky-100 shadow-2xs' : 'bg-white text-slate-900 shadow-2xs';
  const segmentInactive = isNight ? 'text-slate-400 hover:text-slate-200' : 'text-slate-600 hover:text-slate-900';

  const windowSpanLabel = `${formatMonthShort(windowMonths[0])} – ${formatMonthShort(windowMonths[2])}`;

  return (
    <div className="space-y-5">
      {/* Report Toolbar: Staff Picker + 3-Month Period Navigator + Export/Print */}
      <div className={`flex flex-wrap items-center justify-between gap-3 pt-4 border-t ${dividerClass} no-print`}>
        <div className="flex flex-wrap items-center gap-2.5">
          {/* Staff Selector */}
          <label className="inline-flex items-center gap-2 text-xs">
            <span className={`font-semibold whitespace-nowrap ${mutedText}`}>Staff</span>
            <select
              value={selectedStaffKey}
              onChange={e => selectStaff(e.target.value)}
              className={`rounded-lg border px-3 py-1.5 text-xs font-semibold outline-none min-w-[200px] max-w-[260px] cursor-pointer ${inputClass}`}
            >
              <option value="ALL">All Staff Overview ({staffProfiles.length})</option>
              {summaries.map(s => (
                <option key={s.profile.key} value={s.profile.key}>
                  {s.profile.name} ({s.total})
                </option>
              ))}
            </select>
          </label>

          {/* 3-Month Period Stepper */}
          <div className={`inline-flex items-center rounded-lg border ${dividerClass} overflow-hidden`}>
            <button
              type="button"
              onClick={() => shiftWindow(-1)}
              title="Previous 3-month window"
              className={`px-2 py-1.5 transition-colors cursor-pointer ${rowHover} ${mutedText}`}
            >
              <ChevronLeft size={14} />
            </button>
            <span className={`px-3 py-1.5 text-xs font-semibold tabular-nums whitespace-nowrap inline-flex items-center gap-1.5 ${headingText}`}>
              <Calendar size={12} className={mutedText} />
              {windowSpanLabel}
            </span>
            <button
              type="button"
              onClick={() => shiftWindow(1)}
              title="Next 3-month window"
              className={`px-2 py-1.5 transition-colors cursor-pointer ${rowHover} ${mutedText}`}
            >
              <ChevronRight size={14} />
            </button>
          </div>

          {endMonthKey !== defaultEndMonthKey && (
            <button
              type="button"
              onClick={resetToLatestWindow}
              className={`text-xs font-semibold underline underline-offset-2 whitespace-nowrap cursor-pointer ${accentText}`}
            >
              Latest 3 months
            </button>
          )}
        </div>

        {/* Export & Print */}
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handleExportCsv}
            className={`px-3 py-1.5 rounded-lg border text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors ${secondaryBtn}`}
          >
            <Download size={13} />
            Export CSV
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className={`px-3 py-1.5 rounded-lg border text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors ${secondaryBtn}`}
          >
            <Printer size={13} />
            Print
          </button>
        </div>
      </div>

      {/* MODE B: INDIVIDUAL STAFF 3-MONTH REPORT */}
      {selectedSummary ? (
        <div className="space-y-5">
          {/* Individual Header */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="space-y-0.5">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => selectStaff('ALL')}
                  className={`inline-flex items-center gap-1 text-xs font-semibold hover:underline cursor-pointer no-print ${accentText}`}
                >
                  <ArrowLeft size={13} />
                  All Staff
                </button>
                <span aria-hidden="true" className={`text-xs no-print ${mutedText}`}>/</span>
                <h3 className={`text-base font-bold tracking-tight ${headingText}`}>
                  {selectedSummary.profile.name}
                </h3>
              </div>
              <p className={`text-xs ${mutedText}`}>
                {selectedSummary.profile.subtitle ? `${selectedSummary.profile.subtitle} · ` : ''}
                3-Month History Report ({windowSpanLabel})
              </p>
            </div>
          </div>

          {/* 4-Column Unboxed Summary Strip */}
          <div className={`grid grid-cols-2 lg:grid-cols-4 border-y divide-y lg:divide-y-0 lg:divide-x ${dividerClass}`}>
            <div className="py-3.5 pr-4">
              <div className={`text-xs font-medium ${mutedText}`}>Total Requests</div>
              <div className={`text-2xl font-bold tabular-nums mt-0.5 ${headingText}`}>{selectedSummary.total}</div>
              <div className={`text-xs tabular-nums mt-0.5 ${mutedText}`}>
                {selectedSummary.approvedCount} approved · {selectedSummary.pendingCount} pending · {selectedSummary.declinedCount} declined
              </div>
            </div>
            <div className="py-3.5 lg:px-4">
              <div className={`text-xs font-medium ${mutedText}`}>Requested Off (W)</div>
              <div className={`text-2xl font-bold tabular-nums mt-0.5 ${headingText}`}>{selectedSummary.offCount}</div>
              <div className={`text-xs tabular-nums mt-0.5 ${mutedText}`}>
                {selectedSummary.leaveCount > 0 ? `${selectedSummary.leaveCount} leave entries` : 'Next-month off days'}
              </div>
            </div>
            <div className="py-3.5 pr-4 lg:px-4">
              <div className={`text-xs font-medium ${mutedText}`}>Shift Preferences</div>
              <div className={`text-2xl font-bold tabular-nums mt-0.5 ${headingText}`}>
                {selectedSummary.morningCount + selectedSummary.eveningCount + selectedSummary.nightCount}
              </div>
              <div className={`text-xs tabular-nums mt-0.5 ${mutedText}`}>
                {selectedSummary.morningCount} Morning · {selectedSummary.eveningCount} Evening · {selectedSummary.nightCount} Night
              </div>
            </div>
            <div className="py-3.5 lg:pl-4">
              <div className={`text-xs font-medium ${mutedText}`}>Shift Swaps</div>
              <div className={`text-2xl font-bold tabular-nums mt-0.5 ${headingText}`}>{selectedSummary.swapCount}</div>
              <div className={`text-xs mt-0.5 ${mutedText}`}>Initiated &amp; colleague swaps</div>
            </div>
          </div>

          {/* Month-by-Month 3-Column Breakdown */}
          <div className={`grid grid-cols-1 sm:grid-cols-3 rounded-xl border divide-y sm:divide-y-0 sm:divide-x ${subtleSurface}`}>
            {windowMonths.map((mKey, idx) => {
              const monthRecs = selectedSummary.records.filter(rec => rec.monthKey === mKey);
              const mOff = monthRecs.filter(rec => rec.category === 'off').length;
              const mMorn = monthRecs.filter(rec => rec.category === 'morning').length;
              const mEve = monthRecs.filter(rec => rec.category === 'evening').length;
              const mNight = monthRecs.filter(rec => rec.category === 'night').length;
              const mSwaps = monthRecs.filter(rec => rec.category === 'swap').length;
              const mLeave = monthRecs.filter(rec => rec.category === 'leave').length;

              const parts: string[] = [];
              if (mOff > 0) parts.push(`Off (W): ${mOff}`);
              if (mMorn > 0) parts.push(`Morning (1): ${mMorn}`);
              if (mEve > 0) parts.push(`Evening (2): ${mEve}`);
              if (mNight > 0) parts.push(`Night (3): ${mNight}`);
              if (mSwaps > 0) parts.push(`Swaps: ${mSwaps}`);
              if (mLeave > 0) parts.push(`Leave: ${mLeave}`);

              return (
                <div key={mKey} className="p-3.5 space-y-1">
                  <div className="flex items-baseline justify-between gap-2">
                    <span className={`text-xs font-semibold ${headingText}`}>{formatMonthLong(mKey)}</span>
                    <span className={`text-sm font-bold tabular-nums ${headingText}`}>
                      {selectedSummary.monthCounts[idx]}
                    </span>
                  </div>
                  <p className={`text-xs tabular-nums ${mutedText}`}>
                    {parts.length > 0 ? parts.join(' · ') : 'No requests'}
                  </p>
                </div>
              );
            })}
          </div>

          {/* Detailed Chronological Log */}
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h4 className={`text-xs font-semibold ${headingText}`}>
                Request Details ({filteredDetailRecords.length})
              </h4>
              <div className={`inline-flex items-center gap-1 p-0.5 rounded-lg border no-print ${segmentWrap}`}>
                {(
                  [
                    { id: 'all', label: `All (${selectedSummary.total})` },
                    { id: 'duties', label: `Duties (${selectedSummary.total - selectedSummary.swapCount})` },
                    { id: 'swaps', label: `Swaps (${selectedSummary.swapCount})` }
                  ] as const
                ).map(t => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setDetailFilter(t.id)}
                    className={`px-2.5 py-1 rounded-md text-xs font-semibold whitespace-nowrap tabular-nums cursor-pointer transition-colors ${
                      detailFilter === t.id ? segmentActive : segmentInactive
                    }`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>
            </div>

            {filteredDetailRecords.length === 0 ? (
              <div className={`py-8 text-center border-t ${dividerClass}`}>
                <p className={`text-sm font-medium ${headingText}`}>
                  No requests recorded for {selectedSummary.profile.name} in {windowSpanLabel}
                </p>
                <p className={`text-xs mt-1 ${mutedText}`}>
                  Use the period arrows above to check an earlier or later 3-month window.
                </p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className={`border-y text-xs font-semibold ${dividerClass} ${mutedText}`}>
                      <th className="py-2.5 pr-4 whitespace-nowrap">Duty Date</th>
                      <th className="py-2.5 px-3 whitespace-nowrap">Request</th>
                      <th className="py-2.5 px-3">Details / Note</th>
                      <th className="py-2.5 px-3 whitespace-nowrap">Status</th>
                      <th className="py-2.5 pl-3 text-right whitespace-nowrap">Submitted</th>
                    </tr>
                  </thead>
                  <tbody className={`divide-y ${dividerClass}`}>
                    {filteredDetailRecords.map(rec => (
                      <tr key={rec.id} className={`text-xs transition-colors ${rowHover}`}>
                        <td className={`py-2.5 pr-4 font-mono tabular-nums whitespace-nowrap font-medium ${headingText}`}>
                          {formatShortDate(rec.dutyDate)}
                        </td>
                        <td className={`py-2.5 px-3 whitespace-nowrap font-semibold ${headingText}`}>
                          <span className="inline-flex items-center gap-1.5">
                            {rec.isSwap && <ArrowRightLeft size={12} className={mutedText} />}
                            {rec.label}
                          </span>
                        </td>
                        <td className={`py-2.5 px-3 ${mutedText}`}>
                          {[rec.detail, rec.isColleagueSwap ? 'Colleague party' : undefined, rec.note]
                            .filter(Boolean)
                            .join(' · ') || '—'}
                        </td>
                        <td className="py-2.5 px-3 whitespace-nowrap font-semibold">
                          <span
                            className={
                              rec.statusTone === 'positive'
                                ? isNight
                                  ? 'text-emerald-300'
                                  : 'text-emerald-700'
                                : rec.statusTone === 'declined'
                                ? isNight
                                  ? 'text-rose-300'
                                  : 'text-rose-700'
                                : isNight
                                ? 'text-amber-300'
                                : 'text-amber-700'
                            }
                          >
                            {rec.statusLabel}
                          </span>
                        </td>
                        <td className={`py-2.5 pl-3 text-right font-mono tabular-nums whitespace-nowrap ${mutedText}`}>
                          {formatShortDate(rec.createdAt)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      ) : (
        /* MODE A: ALL STAFF 3-MONTH OVERVIEW TABLE */
        <div className="space-y-4">
          {/* Ward 3-Month KPI Strip */}
          <div className={`grid grid-cols-2 lg:grid-cols-4 border-y divide-y lg:divide-y-0 lg:divide-x ${dividerClass}`}>
            <div className="py-3.5 pr-4">
              <div className={`text-xs font-medium ${mutedText}`}>Ward Requests ({windowSpanLabel})</div>
              <div className={`text-2xl font-bold tabular-nums mt-0.5 ${headingText}`}>{wardTotals.totalRequests}</div>
            </div>
            <div className="py-3.5 lg:px-4">
              <div className={`text-xs font-medium ${mutedText}`}>Staff with Requests</div>
              <div className={`text-2xl font-bold tabular-nums mt-0.5 ${headingText}`}>
                {wardTotals.staffWithRequests}
                <span className={`text-sm font-normal ${mutedText}`}> / {staffProfiles.length}</span>
              </div>
            </div>
            <div className="py-3.5 pr-4 lg:px-4">
              <div className={`text-xs font-medium ${mutedText}`}>Off (W) &amp; Shift Codes</div>
              <div className={`text-2xl font-bold tabular-nums mt-0.5 ${headingText}`}>
                {wardTotals.totalOff + wardTotals.totalShifts}
              </div>
              <div className={`text-xs tabular-nums mt-0.5 ${mutedText}`}>
                {wardTotals.totalOff} Off · {wardTotals.totalShifts} Shift preferences
              </div>
            </div>
            <div className="py-3.5 lg:pl-4">
              <div className={`text-xs font-medium ${mutedText}`}>Shift Swaps</div>
              <div className={`text-2xl font-bold tabular-nums mt-0.5 ${headingText}`}>{wardTotals.totalSwaps}</div>
              <div className={`text-xs mt-0.5 ${mutedText}`}>Select any staff row to inspect</div>
            </div>
          </div>

          {/* Overview Search + Filter */}
          <div className="flex flex-wrap items-center justify-between gap-3 no-print">
            <div className="relative">
              <Search size={13} className={`absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none ${mutedText}`} />
              <input
                type="search"
                value={searchQuery}
                onChange={e => setSearchQuery(e.target.value)}
                placeholder="Filter staff by name or email…"
                className={`pl-8 pr-3 py-1.5 rounded-lg border text-xs outline-none w-60 sm:w-72 ${inputClass}`}
              />
            </div>

            <label className={`inline-flex items-center gap-2 text-xs font-medium cursor-pointer select-none ${mutedText}`}>
              <input
                type="checkbox"
                checked={showOnlyActive}
                onChange={e => setShowOnlyActive(e.target.checked)}
                className="rounded cursor-pointer"
              />
              Show only staff with requests in this 3-month period
            </label>
          </div>

          {/* Staff Summary Table */}
          {filteredOverview.length === 0 ? (
            <div className={`py-8 text-center border-t ${dividerClass}`}>
              <p className={`text-sm font-medium ${headingText}`}>No matching staff found</p>
              <p className={`text-xs mt-1 ${mutedText}`}>
                Try clearing the search filter or unchecking the activity filter.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className={`border-y text-xs font-semibold ${dividerClass} ${mutedText}`}>
                    <th className="py-2.5 pr-4">Staff Member</th>
                    <th className="py-2.5 px-2.5 text-right whitespace-nowrap tabular-nums">
                      {formatMonthShort(windowMonths[0])}
                    </th>
                    <th className="py-2.5 px-2.5 text-right whitespace-nowrap tabular-nums">
                      {formatMonthShort(windowMonths[1])}
                    </th>
                    <th className="py-2.5 px-2.5 text-right whitespace-nowrap tabular-nums">
                      {formatMonthShort(windowMonths[2])}
                    </th>
                    <th className="py-2.5 px-2.5 text-right whitespace-nowrap">Off (W)</th>
                    <th className="py-2.5 px-2.5 text-right whitespace-nowrap">Shifts (1/2/3)</th>
                    <th className="py-2.5 px-2.5 text-right whitespace-nowrap">Swaps</th>
                    <th className="py-2.5 px-2.5 text-right whitespace-nowrap">Total</th>
                    <th className="py-2.5 pl-3 text-right whitespace-nowrap no-print">Report</th>
                  </tr>
                </thead>
                <tbody className={`divide-y ${dividerClass}`}>
                  {filteredOverview.map(s => {
                    const shiftsTotal = s.morningCount + s.eveningCount + s.nightCount;
                    return (
                      <tr
                        key={s.profile.key}
                        onClick={() => selectStaff(s.profile.key)}
                        className={`text-xs cursor-pointer transition-colors ${rowHover}`}
                      >
                        <td className="py-2.5 pr-4">
                          <div className={`font-semibold ${headingText}`}>{s.profile.name}</div>
                          {s.profile.subtitle && (
                            <div className={`text-[11px] truncate max-w-xs ${mutedText}`}>{s.profile.subtitle}</div>
                          )}
                        </td>
                        <td className={`py-2.5 px-2.5 text-right font-mono tabular-nums ${s.monthCounts[0] > 0 ? headingText : mutedText}`}>
                          {s.monthCounts[0]}
                        </td>
                        <td className={`py-2.5 px-2.5 text-right font-mono tabular-nums ${s.monthCounts[1] > 0 ? headingText : mutedText}`}>
                          {s.monthCounts[1]}
                        </td>
                        <td className={`py-2.5 px-2.5 text-right font-mono tabular-nums ${s.monthCounts[2] > 0 ? headingText : mutedText}`}>
                          {s.monthCounts[2]}
                        </td>
                        <td className={`py-2.5 px-2.5 text-right font-mono tabular-nums ${s.offCount > 0 ? headingText : mutedText}`}>
                          {s.offCount}
                        </td>
                        <td className={`py-2.5 px-2.5 text-right font-mono tabular-nums ${shiftsTotal > 0 ? headingText : mutedText}`}>
                          {shiftsTotal}
                        </td>
                        <td className={`py-2.5 px-2.5 text-right font-mono tabular-nums ${s.swapCount > 0 ? headingText : mutedText}`}>
                          {s.swapCount}
                        </td>
                        <td className={`py-2.5 px-2.5 text-right font-mono tabular-nums font-bold ${headingText}`}>
                          {s.total}
                        </td>
                        <td className="py-2.5 pl-3 text-right whitespace-nowrap no-print">
                          <span className={`font-semibold hover:underline ${accentText}`}>View →</span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
