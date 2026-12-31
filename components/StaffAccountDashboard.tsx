import React, { useState, useEffect, useMemo, useCallback } from 'react';
import {
  Calendar as CalendarIcon,
  Printer,
  Download,
  Copy,
  CheckCircle2,
  AlertCircle,
  Clock,
  Users,
  Sparkles,
  ShieldCheck,
  Send,
  FileText,
  CreditCard,
  Lock,
  RefreshCw,
  LogOut,
  Table2,
  Search,
  X,
  CalendarRange,
  ArrowLeftRight,
  Share2
} from 'lucide-react';
import { StaffMember, RosterConfig, Assignment, ShiftType, AnnualLeavePlanData } from '../types';
import { MONTHS, ALL_SUMMARY_SHIFT_CODES, SHIFT_DETAILS } from '../constants';
import { CardLayout } from './StaffCardsView';
import { StaffLicenseCardModal } from './StaffLicenseCardModal';
import { Password } from './CloudControls';
import { AnnualLeavePlanView } from './AnnualLeavePlanView';
import { isAnnualLeaveRosterKey } from '../lib/initialAnnualLeavePlan';
import { requireDb, run, logout } from '../lib/cloudClient';
import { shareDutyCardAsImage } from '../utils/dutyCardImage';
import {
  DUTY_SWAP_INBOX_KEY,
  LOCAL_PENDING_SWAPS_KEY,
  daysUntilDutyRequestDeadline,
  filterOutPurgedRequests,
  filterOutPurgedSwapLogs,
  formatSwapResponseText,
  isDutySwapRequestText,
  isPastDutyRequestDeadline,
  isSwapResponseRow,
  loadLocalStaffCardDoneBy,
  namesMatch,
  parseDutyRequestDeadlines,
  parseDutySwapRequest,
  parseHistoryPurgeState,
  parseStaffCardSettings,
  parseSwapResponseMarker,
  sanitizeUserSwapNote,
  saveLocalStaffCardDoneBy,
  type DutyRequestDeadlinesMap,
  type SharedSwapInboxItem,
  type PeerSwapStatus
} from '../lib/dutySwapUtils';

export interface StaffAccountMember {
  id: string;
  name: string;
  email?: string;
  role: string;
  enabled?: boolean;
}

interface PublishedRow {
  id?: string;
  name: string;
  email?: string;
  jobTitle?: string;
  phone?: string;
  licenseNumber?: string;
  licenseExpiry?: string;
  joinDate?: string;
  photoUrl?: string;
  licenseCardUrl?: string;
  isSenior?: boolean;
  isMale?: boolean;
  isHa?: boolean;
  isWardSupervisor?: boolean;
  hasCaringHours?: boolean;
  isAuthorizedDutyApprover?: boolean;
  maxMorning?: number;
  maxEvening?: number;
  maxNight?: number;
  maxOff?: number;
  wardName?: string;
  holidays?: string[];
  days: Record<string, string>;
}

interface PublishedRoster {
  month: string; // YYYY-MM
  rows: PublishedRow[];
  published_at?: string;
}

interface DutyRequestRecord {
  id: string;
  owner: string;
  duty_date: string;
  request: string;
  status: 'Pending' | 'Approved' | 'Declined' | string;
  created_at?: string;
}

function getPeriodKey(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
}

function parsePeriodKey(periodKey: string): { year: number; monthIdx: number; month: string; daysInMonth: number; startDayOfWeek: number } {
  const [yStr, mStr] = periodKey.split('-');
  const year = Number(yStr) || new Date().getFullYear();
  const monthIdx = Math.max(0, Math.min(11, (Number(mStr) || 1) - 1));
  const month = MONTHS[monthIdx] || 'January';
  const daysInMonth = new Date(year, monthIdx + 1, 0).getDate();
  const startDayOfWeek = new Date(year, monthIdx, 1).getDay();
  return { year, monthIdx, month, daysInMonth, startDayOfWeek };
}

function normalizeName(name?: string): string {
  return (name || '')
    .replace(/^\((?:HA|MSA|WS|NS|HN)\)\s*/i, '')
    .replace(/^(?:HA|MSA)\s+/i, '')
    .trim()
    .replace(/\s+/g, ' ')
    .toLowerCase();
}

function isMsaRow(row?: PublishedRow | null): boolean {
  if (!row || row.isWardSupervisor) return false;
  return Boolean(row.isHa) || /^(?:\((?:HA|MSA)\)|HA|MSA)\b/i.test((row.name || '').trim());
}

function getShiftTimeLabel(shift: string): string {
  if ([ShiftType.Morning, ShiftType.MorningSpecial, ShiftType.MorningOnCall, ShiftType.RequestedMorning].includes(shift as ShiftType)) {
    return '07:00 - 15:00 (8 hrs)';
  }
  if ([ShiftType.Evening, ShiftType.EveningOnCall, ShiftType.RequestedEvening].includes(shift as ShiftType)) {
    return '15:00 - 23:00 (8 hrs)';
  }
  if ([ShiftType.Night, ShiftType.NightOnCall, ShiftType.RequestedNight].includes(shift as ShiftType)) {
    return '23:00 - 07:00 (8 hrs)';
  }
  if ([ShiftType.Off, ShiftType.RequestedOff].includes(shift as ShiftType)) {
    return 'Scheduled Off Day';
  }
  if ([ShiftType.Leave, ShiftType.OtherLeave, ShiftType.CompensationLeave].includes(shift as ShiftType)) {
    return 'Approved Leave';
  }
  if (shift === ShiftType.PublicHoliday) {
    return 'Public Holiday';
  }
  return 'No Shift Assigned';
}

function addOneDay(year: number, monthIdx: number, day: number): { y: string; m: string; d: string } {
  const next = new Date(year, monthIdx, day + 1);
  return {
    y: String(next.getFullYear()),
    m: String(next.getMonth() + 1).padStart(2, '0'),
    d: String(next.getDate()).padStart(2, '0')
  };
}

type DutyRequestCode = 'W' | '1' | '2' | '3';

interface SwapSelection {
  targetStaffName: string;
  targetDate: string;
  myShift?: string;
  targetShift?: string;
}

const DUTY_CODE_POPUP_OPTIONS: Array<{
  code: DutyRequestCode;
  shortName: string;
  fullLabel: string;
  buttonClass: string;
  activeButtonClass: string;
  badgeClass: string;
  submittedBadgeClass: string;
  cellClass: string;
}> = [
  {
    code: 'W',
    shortName: 'Off',
    fullLabel: 'Requested Off (W)',
    buttonClass: 'bg-emerald-50 hover:bg-emerald-600 text-emerald-800 hover:text-white border-emerald-200 hover:border-emerald-600',
    activeButtonClass: 'bg-emerald-600 text-white border-emerald-700 ring-2 ring-emerald-300',
    badgeClass: 'bg-emerald-600 text-white',
    submittedBadgeClass: 'bg-emerald-100 text-emerald-800 border border-emerald-300',
    cellClass: 'bg-emerald-50 border-emerald-500 ring-2 ring-emerald-300/70 text-emerald-950'
  },
  {
    code: '1',
    shortName: 'Morning',
    fullLabel: 'Requested Morning (1)',
    buttonClass: 'bg-sky-50 hover:bg-sky-600 text-sky-800 hover:text-white border-sky-200 hover:border-sky-600',
    activeButtonClass: 'bg-sky-600 text-white border-sky-700 ring-2 ring-sky-300',
    badgeClass: 'bg-sky-600 text-white',
    submittedBadgeClass: 'bg-sky-100 text-sky-800 border border-sky-300',
    cellClass: 'bg-sky-50 border-sky-500 ring-2 ring-sky-300/70 text-sky-950'
  },
  {
    code: '2',
    shortName: 'Evening',
    fullLabel: 'Requested Evening (2)',
    buttonClass: 'bg-amber-50 hover:bg-amber-500 text-amber-900 hover:text-white border-amber-200 hover:border-amber-500',
    activeButtonClass: 'bg-amber-500 text-white border-amber-600 ring-2 ring-amber-300',
    badgeClass: 'bg-amber-500 text-white',
    submittedBadgeClass: 'bg-amber-100 text-amber-900 border border-amber-300',
    cellClass: 'bg-amber-50 border-amber-500 ring-2 ring-amber-300/70 text-amber-950'
  },
  {
    code: '3',
    shortName: 'Night',
    fullLabel: 'Requested Night (3)',
    buttonClass: 'bg-indigo-50 hover:bg-indigo-600 text-indigo-900 hover:text-white border-indigo-200 hover:border-indigo-600',
    activeButtonClass: 'bg-indigo-600 text-white border-indigo-700 ring-2 ring-indigo-300',
    badgeClass: 'bg-indigo-600 text-white',
    submittedBadgeClass: 'bg-indigo-100 text-indigo-800 border border-indigo-300',
    cellClass: 'bg-indigo-50 border-indigo-500 ring-2 ring-indigo-300/70 text-indigo-950'
  }
];

const DUTY_CODE_POPUP_MAP: Record<DutyRequestCode, (typeof DUTY_CODE_POPUP_OPTIONS)[number]> = {
  W: DUTY_CODE_POPUP_OPTIONS[0],
  '1': DUTY_CODE_POPUP_OPTIONS[1],
  '2': DUTY_CODE_POPUP_OPTIONS[2],
  '3': DUTY_CODE_POPUP_OPTIONS[3]
};

const SHORT_WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

function extractDutyCodeFromRequest(reqText: string): DutyRequestCode | null {
  const s = (reqText || '').trim();
  if (!s) return null;
  if (/duty\s+exchange|shift\s+swap|\bswap\b/i.test(s)) return null;
  if (/\((R?W)\)|\bOff\b/i.test(s) || /^R?W$/i.test(s)) return 'W';
  if (/\((R?1)\)|\bMorning\b/i.test(s) || /^R?1$/i.test(s)) return '1';
  if (/\((R?2)\)|\bEvening\b/i.test(s) || /^R?2$/i.test(s)) return '2';
  if (/\((R?3)\)|\bNight\b/i.test(s) || /^R?3$/i.test(s)) return '3';
  return null;
}

export const StaffAccountDashboard: React.FC<{ account: StaffAccountMember }> = ({ account }) => {
  const [rosters, setRosters] = useState<PublishedRoster[]>([]);
  const [releasedAnnualLeavePlan, setReleasedAnnualLeavePlan] = useState<AnnualLeavePlanData | null>(null);
  const [dutyRequestDeadlines, setDutyRequestDeadlines] = useState<DutyRequestDeadlinesMap>({});
  const [savedCardDoneBy, setSavedCardDoneBy] = useState<string>(() => loadLocalStaffCardDoneBy());
  const [requests, setRequests] = useState<DutyRequestRecord[]>([]);
  const [sharedSwaps, setSharedSwaps] = useState<SharedSwapInboxItem[]>([]);
  const [respondingSwapId, setRespondingSwapId] = useState<string | null>(null);
  const [incomingSwapFeedback, setIncomingSwapFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const now = useMemo(() => new Date(), []);
  const prevKey = useMemo(() => getPeriodKey(new Date(now.getFullYear(), now.getMonth() - 1, 1)), [now]);
  const currKey = useMemo(() => getPeriodKey(new Date(now.getFullYear(), now.getMonth(), 1)), [now]);
  const nextKey = useMemo(() => getPeriodKey(new Date(now.getFullYear(), now.getMonth() + 1, 1)), [now]);

  const [selectedPeriodKey, setSelectedPeriodKey] = useState<string>(currKey);
  const [activeSubTab, setActiveSubTab] = useState<'card' | 'schedule' | 'ward_grid' | 'annual_leave' | 'requests'>('card');
  const [cardColorMode, setCardColorMode] = useState<'ClassicRetro' | 'AppTheme'>('ClassicRetro');
  const [printMode, setPrintMode] = useState<'card' | 'ward_grid' | 'annual_leave'>('card');
  const [wardGridSearch, setWardGridSearch] = useState<string>('');
  const [copiedSuccess, setCopiedSuccess] = useState(false);
  const [sharingPicture, setSharingPicture] = useState(false);
  const [sharePictureMsg, setSharePictureMsg] = useState<string | null>(null);
  const [expandedDate, setExpandedDate] = useState<string | null>(null);
  const [isLicenseCardModalOpen, setIsLicenseCardModalOpen] = useState(false);

  // Optional manual link if account name differs slightly from rota row name
  const linkStorageKey = `w208_staff_row_link_${account.id}`;
  const [linkedRowName, setLinkedRowName] = useState<string>(() => {
    try {
      return localStorage.getItem(linkStorageKey) || '';
    } catch {
      return '';
    }
  });

  // Request Shift / Leave form state
  const [requestMode, setRequestMode] = useState<'next_month' | 'next_released_month' | 'current_month'>('next_month');
  const [nextMonthDateCodes, setNextMonthDateCodes] = useState<Record<string, DutyRequestCode>>({});
  const [activePopupDate, setActivePopupDate] = useState<string | null>(null);
  const [swapDateSelections, setSwapDateSelections] = useState<Record<string, SwapSelection>>({});
  const [activeSwapModalDate, setActiveSwapModalDate] = useState<string | null>(null);
  const [swapDraftStaffName, setSwapDraftStaffName] = useState<string>('');
  const [swapDraftTargetDate, setSwapDraftTargetDate] = useState<string>('');
  const [swapStaffSearch, setSwapStaffSearch] = useState<string>('');
  const [swapModalError, setSwapModalError] = useState<string>('');
  const [requestNote, setRequestNote] = useState<string>('');
  const [submittingRequest, setSubmittingRequest] = useState(false);
  const [requestFeedback, setRequestFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  useEffect(() => {
    if (!activePopupDate && !activeSwapModalDate) return;
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') {
        setActivePopupDate(null);
        setActiveSwapModalDate(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activePopupDate, activeSwapModalDate]);

  const loadData = useCallback(async () => {
    setError('');
    setLoading(true);
    try {
      const client = requireDb();
      const [rosterList, requestList, sessionResult] = await Promise.all([
        run(client.from('w208_rosters').select('*').order('month', { ascending: false })),
        run(client.from('w208_requests').select('*').order('created_at', { ascending: false })),
        client.auth.getSession()
      ]);
      const allRows = Array.isArray(rosterList) ? rosterList : [];
      const normalizedRosters: PublishedRoster[] = allRows.filter(
        (r: any) =>
          typeof r?.month === 'string' &&
          /^\d{4}-\d{2}$/.test(r.month) &&
          Array.isArray(r?.rows) &&
          r.rows.length > 0
      );
      const annualLeaveRows = allRows.filter(
        (r: any) => typeof r?.month === 'string' && isAnnualLeaveRosterKey(r.month) && Array.isArray(r?.rows) && r.rows.length > 0
      );
      const latestPlan =
        annualLeaveRows
          .map((r: any) => r.rows[0] as AnnualLeavePlanData)
          .find((p: AnnualLeavePlanData) => Boolean(p && p.isApproved && p.isReleased && Array.isArray(p.entries))) || null;

      // Load Duty Exchange / Shift Swap inbox (prefers Vercel /api/duty-swaps, falls back to Supabase DUTY_SWAP_INBOX)
      const swapInboxRow = allRows.find(
        (r: any) => r?.month === DUTY_SWAP_INBOX_KEY && Array.isArray(r?.rows)
      );
      let loadedSwaps: SharedSwapInboxItem[] = Array.isArray(swapInboxRow?.rows)
        ? (swapInboxRow.rows as SharedSwapInboxItem[])
        : [];

      const accessToken = sessionResult?.data?.session?.access_token;
      if (accessToken) {
        try {
          const resp = await fetch('/api/duty-swaps', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: 'Bearer ' + accessToken
            },
            body: JSON.stringify({ action: 'list' })
          });
          if (resp.ok && resp.headers.get('content-type')?.includes('application/json')) {
            const payload = await resp.json();
            if (Array.isArray(payload?.swaps)) {
              loadedSwaps = payload.swaps as SharedSwapInboxItem[];
            }
          }
        } catch {
          // Pure SPA preview without Vercel /api — fallback already populated from w208_rosters
        }
      }

      // Merge any recently submitted same-browser swap records that haven't been mirrored yet
      try {
        const rawLocal = localStorage.getItem(LOCAL_PENDING_SWAPS_KEY);
        if (rawLocal) {
          const parsedLocal = JSON.parse(rawLocal);
          if (Array.isArray(parsedLocal)) {
            const knownIds = new Set(loadedSwaps.map(s => s.id));
            const weekAgo = Date.now() - 7 * 24 * 60 * 60 * 1000;
            const remainingLocal: SharedSwapInboxItem[] = [];
            for (const item of parsedLocal as SharedSwapInboxItem[]) {
              if (!item?.id || knownIds.has(item.id)) continue;
              const createdMs = item.createdAt ? Date.parse(item.createdAt) : Date.now();
              if (Number.isFinite(createdMs) && createdMs < weekAgo) continue;
              remainingLocal.push(item);
              loadedSwaps = [item, ...loadedSwaps];
            }
            if (remainingLocal.length !== parsedLocal.length) {
              localStorage.setItem(LOCAL_PENDING_SWAPS_KEY, JSON.stringify(remainingLocal));
            }
          }
        }
      } catch {
        // Ignore storage read errors
      }

      const purgeState = parseHistoryPurgeState(allRows);
      const parsedDeadlines = parseDutyRequestDeadlines(allRows);
      const parsedCardSettings = parseStaffCardSettings(allRows);
      const visibleRequests = filterOutPurgedRequests(Array.isArray(requestList) ? requestList : [], purgeState);
      const visibleSwaps = filterOutPurgedSwapLogs(loadedSwaps, purgeState);

      setRosters(normalizedRosters);
      setReleasedAnnualLeavePlan(latestPlan);
      setDutyRequestDeadlines(parsedDeadlines);
      if (parsedCardSettings) {
        setSavedCardDoneBy(parsedCardSettings.doneBy);
        saveLocalStaffCardDoneBy(parsedCardSettings.doneBy);
      }
      setRequests(visibleRequests);
      setSharedSwaps(visibleSwaps);
    } catch (e: any) {
      setError(e?.message || 'Unable to load published duty rota.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const rostersByMonth = useMemo(() => {
    const map: Record<string, PublishedRoster> = {};
    for (const r of rosters) {
      if (r?.month) map[r.month] = r;
    }
    return map;
  }, [rosters]);

  const activeRoster = rostersByMonth[selectedPeriodKey] || null;
  const activePeriod = useMemo(() => parsePeriodKey(selectedPeriodKey), [selectedPeriodKey]);
  const prevPeriod = useMemo(() => parsePeriodKey(prevKey), [prevKey]);
  const currPeriod = useMemo(() => parsePeriodKey(currKey), [currKey]);
  const nextPeriod = useMemo(() => parsePeriodKey(nextKey), [nextKey]);

  const isPrevPublished = Boolean(rostersByMonth[prevKey]);
  const isCurrPublished = Boolean(rostersByMonth[currKey]);
  const isNextPublished = Boolean(rostersByMonth[nextKey]);

  // First upcoming month whose duty roster has not yet been released
  const nextUnreleasedKey = useMemo(() => {
    for (let offset = 1; offset <= 12; offset++) {
      const candidate = getPeriodKey(new Date(now.getFullYear(), now.getMonth() + offset, 1));
      if (!rostersByMonth[candidate]) return candidate;
    }
    return nextKey;
  }, [now, rostersByMonth, nextKey]);
  const nextUnreleasedPeriod = useMemo(() => parsePeriodKey(nextUnreleasedKey), [nextUnreleasedKey]);
  const nextUnreleasedDeadlineDate = dutyRequestDeadlines[nextUnreleasedKey]?.deadlineDate || '';
  const isNextUnreleasedDeadlinePassed = isPastDutyRequestDeadline(nextUnreleasedDeadlineDate);
  const daysLeftNextUnreleasedDeadline = daysUntilDutyRequestDeadline(nextUnreleasedDeadlineDate);
  const formatFriendlyDeadlineDate = (iso: string) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return iso;
    const [y, m, d] = iso.split('-').map(Number);
    return new Date(y, m - 1, d).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
  };

  const extraArchiveMonths = useMemo(
    () => rosters.filter(r => r.month !== prevKey && r.month !== currKey && r.month !== nextKey),
    [rosters, prevKey, currKey, nextKey]
  );

  // Match signed-in staff account to their row across published rosters
  const findMatchingRow = useCallback(
    (rows: PublishedRow[] | undefined): PublishedRow | null => {
      if (!Array.isArray(rows) || rows.length === 0) return null;

      if (linkedRowName) {
        const linked = rows.find(r => r.name === linkedRowName);
        if (linked) return linked;
      }

      const accEmail = (account.email || '').trim().toLowerCase();
      if (accEmail) {
        const byEmail = rows.find(r => (r.email || '').trim().toLowerCase() === accEmail);
        if (byEmail) return byEmail;
      }

      const accName = normalizeName(account.name);
      if (accName) {
        const exact = rows.find(r => normalizeName(r.name) === accName);
        if (exact) return exact;

        const partial = rows.find(r => {
          const rn = normalizeName(r.name);
          return rn && (rn.includes(accName) || accName.includes(rn));
        });
        if (partial) return partial;
      }

      return null;
    },
    [account.email, account.name, linkedRowName]
  );

  // Most recent matched profile row (falls back across any published month so profile bar stays populated)
  const latestMatchedRow = useMemo(() => {
    const fromActive = findMatchingRow(activeRoster?.rows);
    if (fromActive) return fromActive;
    for (const r of rosters) {
      const m = findMatchingRow(r.rows);
      if (m) return m;
    }
    return null;
  }, [activeRoster, rosters, findMatchingRow]);

  const activeStaffRow = useMemo(() => findMatchingRow(activeRoster?.rows), [activeRoster, findMatchingRow]);

  // Synthesize StaffMember object for CardLayout & StaffLicenseCardModal
  const staffProfile: StaffMember = useMemo(() => {
    const row = activeStaffRow || latestMatchedRow;
    const displayName = row?.name || account.name || 'Staff Member';
    const isHa = Boolean(row?.isHa) || /^(?:\((?:HA|MSA)\)|HA|MSA)\b/i.test(displayName.trim());
    const fallbackTitle = isHa ? 'Medical Service Aid' : row?.isSenior ? 'Senior Staff Nurse' : 'Staff Nurse';

    return {
      id: row?.id || account.id.slice(0, 9).toUpperCase(),
      name: displayName,
      email: row?.email || account.email || '',
      jobTitle: row?.jobTitle || fallbackTitle,
      phone: row?.phone || '',
      licenseNumber: row?.licenseNumber || '',
      licenseExpiry: row?.licenseExpiry || '',
      joinDate: row?.joinDate || '',
      photoUrl: row?.photoUrl || undefined,
      licenseCardUrl: row?.licenseCardUrl || undefined,
      isSenior: Boolean(row?.isSenior),
      isMale: Boolean(row?.isMale),
      isHa,
      hasCaringHours: Boolean(row?.hasCaringHours),
      isAuthorizedDutyApprover: Boolean(row?.isAuthorizedDutyApprover),
      maxMorning: typeof row?.maxMorning === 'number' ? row.maxMorning : 8,
      maxEvening: typeof row?.maxEvening === 'number' ? row.maxEvening : 8,
      maxNight: typeof row?.maxNight === 'number' ? row.maxNight : 8,
      maxOff: typeof row?.maxOff === 'number' ? row.maxOff : 8
    };
  }, [activeStaffRow, latestMatchedRow, account]);

  const wardName = useMemo(() => {
    const fromRow = activeStaffRow?.wardName || latestMatchedRow?.wardName || activeRoster?.rows?.[0]?.wardName;
    return fromRow || '208 CCU';
  }, [activeStaffRow, latestMatchedRow, activeRoster]);

  const cardFooterText = savedCardDoneBy.trim() || `Done By ${wardName}`;

  const activeHolidays = useMemo(() => {
    const fromRow = activeStaffRow?.holidays || activeRoster?.rows?.[0]?.holidays;
    return Array.isArray(fromRow) ? fromRow : [];
  }, [activeStaffRow, activeRoster]);

  // Build RosterConfig & Assignment[] for active period so CardLayout renders natively
  const activeConfig: RosterConfig = useMemo(
    () => ({
      year: activePeriod.year,
      month: activePeriod.month,
      wardName,
      minMorning: 0,
      minEvening: 0,
      minNight: 0,
      minMorningWeekend: 0,
      minEveningWeekend: 0,
      minNightWeekend: 0,
      minMorningHoliday: 0,
      minEveningHoliday: 0,
      minNightHoliday: 0,
      holidays: activeHolidays,
      minSenior: 0,
      maxMale: 0,
      maxConsecutiveEvening: 2,
      maxConsecutiveNight: 2,
      maxConsecutiveDuty: 5,
      offAfterNight: 2
    }),
    [activePeriod.year, activePeriod.month, wardName, activeHolidays]
  );

  const staffAssignments: Assignment[] = useMemo(() => {
    if (!activeStaffRow?.days) return [];
    const list: Assignment[] = [];
    const monthNumStr = String(activePeriod.monthIdx + 1).padStart(2, '0');
    for (let d = 1; d <= activePeriod.daysInMonth; d++) {
      const dayKey = String(d).padStart(2, '0');
      const code = activeStaffRow.days[dayKey];
      if (code && code !== ShiftType.None) {
        list.push({
          staffId: staffProfile.id,
          date: `${activePeriod.year}-${monthNumStr}-${dayKey}`,
          shift: code as ShiftType
        });
      }
    }
    return list;
  }, [activeStaffRow, activePeriod, staffProfile.id]);

  // Calendar grid cells for CardLayout
  const gridCellsTemplate = useMemo(() => {
    const paddingBefore = Array.from({ length: activePeriod.startDayOfWeek }, () => ({
      isPadding: true,
      dayNum: null as number | null,
      dateStr: null as string | null
    }));

    const monthNumStr = String(activePeriod.monthIdx + 1).padStart(2, '0');
    const dayCells = Array.from({ length: activePeriod.daysInMonth }, (_, i) => {
      const d = i + 1;
      const dateStr = `${activePeriod.year}-${monthNumStr}-${String(d).padStart(2, '0')}`;
      return {
        isPadding: false,
        dayNum: d,
        dateStr
      };
    });

    const totalCells = paddingBefore.length + dayCells.length;
    const remainingCells = (7 - (totalCells % 7)) % 7;
    const paddingAfter = Array.from({ length: remainingCells }, () => ({
      isPadding: true,
      dayNum: null as number | null,
      dateStr: null as string | null
    }));

    return [...paddingBefore, ...dayCells, ...paddingAfter];
  }, [activePeriod]);

  // Monthly Duty Summary counts
  const stats = useMemo(() => {
    let morning = 0;
    let evening = 0;
    let night = 0;
    let off = 0;
    let leave = 0;
    let holiday = 0;
    let onCall = 0;
    let assignedDays = 0;
    const codeCounts = {} as Record<ShiftType, number>;
    ALL_SUMMARY_SHIFT_CODES.forEach(code => {
      codeCounts[code] = 0;
    });

    staffAssignments.forEach(a => {
      if (a.shift !== ShiftType.None) {
        assignedDays++;
        if (a.shift in codeCounts) {
          codeCounts[a.shift] = (codeCounts[a.shift] || 0) + 1;
        }
      }
      if ([ShiftType.Morning, ShiftType.MorningSpecial, ShiftType.RequestedMorning].includes(a.shift)) {
        morning++;
      } else if ([ShiftType.Evening, ShiftType.RequestedEvening].includes(a.shift)) {
        evening++;
      } else if ([ShiftType.Night, ShiftType.RequestedNight].includes(a.shift)) {
        night++;
      } else if ([ShiftType.MorningOnCall, ShiftType.EveningOnCall, ShiftType.NightOnCall].includes(a.shift)) {
        onCall++;
      } else if ([ShiftType.Off, ShiftType.RequestedOff].includes(a.shift)) {
        off++;
      } else if ([ShiftType.Leave, ShiftType.OtherLeave, ShiftType.CompensationLeave].includes(a.shift)) {
        leave++;
      } else if (a.shift === ShiftType.PublicHoliday) {
        holiday++;
      }
    });

    return {
      morning,
      evening,
      night,
      off,
      leave,
      holiday,
      onCall,
      assignedDays,
      codeCounts,
      totalWorkShifts: morning + evening + night
    };
  }, [staffAssignments]);

  // Print My Duty Card (portrait)
  const handlePrintCard = () => {
    setPrintMode('card');
    setTimeout(() => window.print(), 60);
  };

  // Share My Duty Card as high-resolution PNG picture
  const handleShareCardPicture = async () => {
    if (sharingPicture) return;
    setSharingPicture(true);
    setSharePictureMsg(null);
    const res = await shareDutyCardAsImage({
      member: staffProfile,
      config: activeConfig,
      rosterTitle: wardName,
      footerText: cardFooterText,
      colorMode: cardColorMode,
      appTheme: 'Professional',
      gridCells: gridCellsTemplate,
      assignments: staffAssignments
    });
    setSharingPicture(false);
    if (res.message) {
      setSharePictureMsg(res.message);
      window.setTimeout(() => setSharePictureMsg(null), 4000);
    }
  };

  // Print Ward Rota Grid (landscape)
  const handlePrintWardGrid = () => {
    setPrintMode('ward_grid');
    setTimeout(() => window.print(), 60);
  };

  // Copy Schedule Summary
  const handleCopySchedule = () => {
    let summary = `DUTY SCHEDULE CARD - ${staffProfile.name} (${staffProfile.id})\n`;
    summary += `Ward: ${wardName} | Period: ${activePeriod.month} ${activePeriod.year}\n`;
    summary += `--------------------------------------------------\n`;

    const monthNumStr = String(activePeriod.monthIdx + 1).padStart(2, '0');
    for (let day = 1; day <= activePeriod.daysInMonth; day++) {
      const dayKey = String(day).padStart(2, '0');
      const dateStr = `${activePeriod.year}-${monthNumStr}-${dayKey}`;
      const assignment = staffAssignments.find(a => a.date === dateStr);
      const shiftCode = assignment ? assignment.shift : ShiftType.None;
      const dayOfWeek = new Date(activePeriod.year, activePeriod.monthIdx, day).toLocaleDateString('en-US', { weekday: 'short' });
      summary += `${activePeriod.month.substring(0, 3)} ${dayKey} (${dayOfWeek}): ${shiftCode}\n`;
    }

    if (navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(summary).catch(() => {});
    }
    setCopiedSuccess(true);
    setTimeout(() => setCopiedSuccess(false), 3000);
  };

  // Export to Calendar (.ics)
  const handleDownloadICS = () => {
    let icsContent =
      'BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:-//AI Staff Rota Manager//Duty Card//EN\r\nCALSCALE:GREGORIAN\r\nMETHOD:PUBLISH\r\n';

    staffAssignments.forEach(a => {
      if (!a.shift || a.shift === ShiftType.None || a.shift === ShiftType.Off || a.shift === ShiftType.RequestedOff) return;

      const [yearStr, mStr, dStr] = a.date.split('-');
      let startTime = '070000';
      let endTime = '150000';
      let endYear = yearStr;
      let endMonth = mStr;
      let endDay = dStr;
      let shiftTitle = 'Morning Shift';

      if ([ShiftType.Evening, ShiftType.EveningOnCall, ShiftType.RequestedEvening].includes(a.shift)) {
        startTime = '150000';
        endTime = '230000';
        shiftTitle = 'Evening Shift';
      } else if ([ShiftType.Night, ShiftType.NightOnCall, ShiftType.RequestedNight].includes(a.shift)) {
        startTime = '230000';
        endTime = '070000';
        const nextDay = addOneDay(Number(yearStr), Number(mStr) - 1, Number(dStr));
        endYear = nextDay.y;
        endMonth = nextDay.m;
        endDay = nextDay.d;
        shiftTitle = 'Night Shift';
      } else if ([ShiftType.Leave, ShiftType.OtherLeave, ShiftType.CompensationLeave].includes(a.shift)) {
        shiftTitle = 'Approved Leave';
      } else if (a.shift === ShiftType.PublicHoliday) {
        shiftTitle = 'Public Holiday';
      }

      const dtStart = `${yearStr}${mStr}${dStr}T${startTime}`;
      const dtEnd = `${endYear}${endMonth}${endDay}T${endTime}`;

      icsContent += 'BEGIN:VEVENT\r\n';
      icsContent += `SUMMARY:Hospital Shift (${a.shift}) - ${shiftTitle}\r\n`;
      icsContent += `DTSTART:${dtStart}\r\n`;
      icsContent += `DTEND:${dtEnd}\r\n`;
      icsContent += `DESCRIPTION:Ward ${wardName} Duty Shift Assignment for ${staffProfile.name}\r\n`;
      icsContent += `LOCATION:Ward ${wardName}\r\n`;
      icsContent += 'STATUS:CONFIRMED\r\n';
      icsContent += 'END:VEVENT\r\n';
    });

    icsContent += 'END:VCALENDAR\r\n';

    const blob = new Blob([icsContent], { type: 'text/calendar;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', `${staffProfile.name.replace(/\s+/g, '_')}_duty_schedule_${activePeriod.month}_${activePeriod.year}.ics`);
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  // Save manual rota row link
  const handleSelectLinkedRow = (rowName: string) => {
    setLinkedRowName(rowName);
    try {
      if (rowName) {
        localStorage.setItem(linkStorageKey, rowName);
      } else {
        localStorage.removeItem(linkStorageKey);
      }
    } catch {
      // Ignore storage errors
    }
  };

  // If next month is unreleased by admin while viewing it in request mode, fall back cleanly
  useEffect(() => {
    if (requestMode === 'next_released_month' && !isNextPublished) {
      setRequestMode('next_month');
      setActiveSwapModalDate(null);
    }
  }, [requestMode, isNextPublished]);

  // Request submission target month:
  // - Next Unreleased Month: full duty code popup (W, 1, 2, 3, Clear)
  // - Current Ongoing Month & Next Released Month: strictly Duty Exchange / Shift Swap ONLY
  const isPopupCalendarMode = requestMode === 'next_month';
  const isNextReleasedMode = requestMode === 'next_released_month' && isNextPublished;
  const requestTargetKey = isPopupCalendarMode
    ? nextUnreleasedKey
    : isNextReleasedMode
    ? nextKey
    : currKey;
  const requestTargetPeriod = isPopupCalendarMode
    ? nextUnreleasedPeriod
    : isNextReleasedMode
    ? nextPeriod
    : currPeriod;
  const requestTargetPrefix = `${requestTargetPeriod.year}-${String(requestTargetPeriod.monthIdx + 1).padStart(2, '0')}-`;

  const requestTargetStaffDays = useMemo(() => {
    const targetRoster = rostersByMonth[requestTargetKey];
    const matched = findMatchingRow(targetRoster?.rows);
    return matched?.days || {};
  }, [rostersByMonth, requestTargetKey, findMatchingRow]);

  // Colleagues available for Duty Exchange / Shift Swap in the selected month
  const availableSwapColleagues = useMemo(() => {
    const targetRoster = rostersByMonth[requestTargetKey];
    const sourceRows: PublishedRow[] =
      targetRoster && targetRoster.rows.length > 0
        ? targetRoster.rows
        : (() => {
            const seen = new Map<string, PublishedRow>();
            for (const r of rosters) {
              for (const row of r.rows) {
                const k = normalizeName(row.name);
                if (k && !seen.has(k)) seen.set(k, row);
              }
            }
            return Array.from(seen.values());
          })();

    const selfNorm = normalizeName(staffProfile.name);
    const others = sourceRows.filter(r => normalizeName(r.name) && normalizeName(r.name) !== selfNorm);
    const sameGroup = others.filter(r => isMsaRow(r) === Boolean(staffProfile.isHa));
    const list = sameGroup.length > 0 ? sameGroup : others;
    return [...list].sort((a, b) => a.name.localeCompare(b.name));
  }, [rostersByMonth, requestTargetKey, rosters, staffProfile.name, staffProfile.isHa]);

  const filteredSwapColleagues = useMemo(() => {
    const q = swapStaffSearch.trim().toLowerCase();
    if (!q) return availableSwapColleagues;
    return availableSwapColleagues.filter(
      r => r.name.toLowerCase().includes(q) || (r.jobTitle || '').toLowerCase().includes(q)
    );
  }, [availableSwapColleagues, swapStaffSearch]);

  const selectedSwapColleagueRow = useMemo(
    () => availableSwapColleagues.find(r => r.name === swapDraftStaffName) || null,
    [availableSwapColleagues, swapDraftStaffName]
  );

  const selectedNextMonthEntries = useMemo(
    () =>
      Object.entries(nextMonthDateCodes)
        .filter(([date]) => date.startsWith(requestTargetPrefix))
        .sort(([a], [b]) => a.localeCompare(b)),
    [nextMonthDateCodes, requestTargetPrefix]
  );

  const selectedSwapEntries = useMemo(
    () =>
      Object.entries(swapDateSelections)
        .filter(([date]) => date.startsWith(requestTargetPrefix))
        .sort(([a], [b]) => a.localeCompare(b)),
    [swapDateSelections, requestTargetPrefix]
  );

  // Track any swap responses this staff member already submitted so UI updates immediately
  const myLocalSwapResponses = useMemo(() => {
    const map = new Map<string, PeerSwapStatus>();
    const chronological = [...requests].reverse();
    for (const r of chronological) {
      const marker = parseSwapResponseMarker(r.request);
      if (marker) {
        map.set(marker.swapId, marker.action === 'accept' ? 'accepted' : 'declined');
      }
    }
    return map;
  }, [requests]);

  const sharedSwapById = useMemo(() => {
    const map = new Map<string, SharedSwapInboxItem>();
    for (const s of sharedSwaps) {
      if (s?.id) map.set(s.id, s);
    }
    return map;
  }, [sharedSwaps]);

  // Incoming Duty Exchange / Shift Swap requests where this staff member is the 2nd party
  const incomingSwapRequests = useMemo(() => {
    return sharedSwaps
      .filter(
        s =>
          s.ownerId !== account.id &&
          (namesMatch(s.targetStaffName, staffProfile.name) || namesMatch(s.targetStaffName, account.name))
      )
      .map(s => {
        const localDecision = myLocalSwapResponses.get(s.id);
        return localDecision && s.peerStatus === 'pending'
          ? { ...s, peerStatus: localDecision }
          : s;
      });
  }, [sharedSwaps, account.id, account.name, staffProfile.name, myLocalSwapResponses]);

  const pendingIncomingSwaps = useMemo(
    () => incomingSwapRequests.filter(s => s.adminStatus === 'Pending' && s.peerStatus === 'pending'),
    [incomingSwapRequests]
  );

  // Filter out internal [SWAP_ACCEPT/DECLINE] response rows from the staff member's own request list
  const visibleMyRequests = useMemo(
    () => requests.filter(r => !isSwapResponseRow(r.request)),
    [requests]
  );

  const submittedRequestsForTargetMonthCount = useMemo(
    () => visibleMyRequests.filter(r => r.duty_date?.startsWith(requestTargetPrefix)).length,
    [visibleMyRequests, requestTargetPrefix]
  );

  const activeSelectedDateCount = isPopupCalendarMode ? selectedNextMonthEntries.length : selectedSwapEntries.length;

  const handleRespondIncomingSwap = async (swap: SharedSwapInboxItem, decision: 'accept' | 'decline') => {
    setIncomingSwapFeedback(null);
    setRespondingSwapId(swap.id);
    try {
      const client = requireDb();
      const { data: sessionData } = await client.auth.getSession();
      const accessToken = sessionData?.session?.access_token;

      let handledViaApi = false;
      if (accessToken) {
        try {
          const resp = await fetch('/api/duty-swaps', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: 'Bearer ' + accessToken
            },
            body: JSON.stringify({ action: 'respond', swapId: swap.id, decision })
          });
          if (resp.headers.get('content-type')?.includes('application/json')) {
            const data = await resp.json();
            if (!resp.ok) {
              throw new Error(data?.error || 'Unable to record your swap response.');
            }
            handledViaApi = true;
          }
        } catch (apiErr: any) {
          // Only rethrow if the API returned a real application error; ignore network/404 when running pure SPA preview
          if (apiErr?.message && !/failed to fetch|networkerror/i.test(apiErr.message)) {
            throw apiErr;
          }
        }
      }

      if (!handledViaApi) {
        // Direct Supabase RLS-safe fallback: record Party 2's verified decision row in w208_requests
        await run(
          client.from('w208_requests').insert({
            duty_date: swap.dutyDate,
            request: formatSwapResponseText(decision, swap)
          })
        );
        try {
          const rawLocal = localStorage.getItem(LOCAL_PENDING_SWAPS_KEY);
          if (rawLocal) {
            const parsedLocal = JSON.parse(rawLocal);
            if (Array.isArray(parsedLocal)) {
              const updatedLocal = parsedLocal.map((item: SharedSwapInboxItem) =>
                item.id === swap.id
                  ? {
                      ...item,
                      peerStatus: decision === 'accept' ? 'accepted' : 'declined',
                      peerRespondedBy: staffProfile.name || account.name,
                      peerRespondedAt: new Date().toISOString(),
                      adminStatus: decision === 'decline' ? 'Declined' : item.adminStatus
                    }
                  : item
              );
              localStorage.setItem(LOCAL_PENDING_SWAPS_KEY, JSON.stringify(updatedLocal));
            }
          }
        } catch {
          // Ignore storage update errors
        }
      }

      setIncomingSwapFeedback({
        type: 'success',
        text:
          decision === 'accept'
            ? `You accepted the Duty Exchange / Shift Swap with ${swap.ownerName}. Both parties have now agreed — sent to Admin for final approval.`
            : `You declined the Duty Exchange / Shift Swap request from ${swap.ownerName}.`
      });
      await loadData();
    } catch (err: any) {
      setIncomingSwapFeedback({
        type: 'error',
        text: err?.message || 'Unable to submit your response. Please try again.'
      });
    } finally {
      setRespondingSwapId(null);
    }
  };

  const handleSelectDutyCode = (dateStr: string, code: DutyRequestCode) => {
    setNextMonthDateCodes(prev => ({ ...prev, [dateStr]: code }));
    setActivePopupDate(null);
  };

  const handleClearDutyCode = (dateStr: string) => {
    setNextMonthDateCodes(prev => {
      const next = { ...prev };
      delete next[dateStr];
      return next;
    });
    setActivePopupDate(null);
  };

  const handleOpenSwapModal = (dateStr: string) => {
    const existing = swapDateSelections[dateStr];
    setActiveSwapModalDate(dateStr);
    setSwapDraftStaffName(existing?.targetStaffName || '');
    setSwapDraftTargetDate(existing?.targetDate || dateStr);
    setSwapStaffSearch('');
    setSwapModalError('');
  };

  const handleSaveSwapSelection = (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeSwapModalDate) return;
    const cleanStaff = swapDraftStaffName.trim();
    const cleanTargetDate = swapDraftTargetDate.trim() || activeSwapModalDate;
    if (!cleanStaff) {
      setSwapModalError('Please select a staff member to exchange or swap with.');
      return;
    }
    const myDayKey = activeSwapModalDate.slice(-2);
    const targetDayKey = cleanTargetDate.slice(-2);
    const myShift = requestTargetStaffDays[myDayKey] || '';
    const colleagueRow = availableSwapColleagues.find(r => r.name === cleanStaff);
    const targetShift = colleagueRow?.days?.[targetDayKey] || '';

    setSwapDateSelections(prev => ({
      ...prev,
      [activeSwapModalDate]: {
        targetStaffName: cleanStaff,
        targetDate: cleanTargetDate,
        myShift,
        targetShift
      }
    }));
    setActiveSwapModalDate(null);
    setSwapModalError('');
  };

  const handleClearSwapSelection = (dateStr: string) => {
    setSwapDateSelections(prev => {
      const next = { ...prev };
      delete next[dateStr];
      return next;
    });
    if (activeSwapModalDate === dateStr) {
      setActiveSwapModalDate(null);
    }
  };

  const handleSubmitRequests = async (e: React.FormEvent) => {
    e.preventDefault();
    setRequestFeedback(null);
    setActivePopupDate(null);
    setActiveSwapModalDate(null);

    const cleanNote = requestNote.trim();

    if (isPopupCalendarMode) {
      if (isNextUnreleasedDeadlinePassed) {
        setRequestFeedback({
          type: 'error',
          text: `Duty requests for ${requestTargetPeriod.month} ${requestTargetPeriod.year} closed on ${formatFriendlyDeadlineDate(nextUnreleasedDeadlineDate)}. Contact your Ward Supervisor if you need an exception.`
        });
        return;
      }
      if (selectedNextMonthEntries.length === 0) {
        setRequestFeedback({
          type: 'error',
          text: 'Please click a date on the calendar and choose a duty code (W, 1, 2, 3).'
        });
        return;
      }

      setSubmittingRequest(true);
      try {
        const client = requireDb();
        const payload = selectedNextMonthEntries.map(([duty_date, code]) => {
          const codeLabel = DUTY_CODE_POPUP_MAP[code].fullLabel;
          return {
            duty_date,
            request: (cleanNote ? `${codeLabel} — ${cleanNote}` : codeLabel).slice(0, 400)
          };
        });
        await run(client.from('w208_requests').insert(payload));
        setNextMonthDateCodes({});
        setRequestNote('');
        setRequestFeedback({
          type: 'success',
          text: `Entered ${payload.length} duty request${payload.length > 1 ? 's' : ''} for ${requestTargetPeriod.month} ${requestTargetPeriod.year} — automatically entered into the next month Rota Grid (no admin approval needed).`
        });
        await loadData();
      } catch (err: any) {
        setRequestFeedback({
          type: 'error',
          text: err?.message || 'Unable to submit request. Please try again.'
        });
      } finally {
        setSubmittingRequest(false);
      }
      return;
    }

    if (selectedSwapEntries.length === 0) {
      setRequestFeedback({
        type: 'error',
        text: 'Please click a date on the calendar and select a staff member & exchange date.'
      });
      return;
    }

    // Current ongoing month and released next month strictly permit Duty Exchange / Shift Swap only
    setSubmittingRequest(true);
    try {
      const client = requireDb();
      const safeNote = sanitizeUserSwapNote(cleanNote);
      const payload = selectedSwapEntries.map(([duty_date, sel]) => {
        const myShiftPart = sel.myShift ? ` (Shift: ${sel.myShift})` : '';
        const targetShiftPart = sel.targetShift ? ` (Shift: ${sel.targetShift})` : '';
        const baseText =
          sel.targetDate === duty_date
            ? `Duty Exchange / Shift Swap — With: ${sel.targetStaffName} on ${duty_date}${myShiftPart}${
                targetShiftPart ? ` ⇄ Colleague${targetShiftPart}` : ''
              }`
            : `Duty Exchange / Shift Swap — With: ${sel.targetStaffName} | My Date: ${duty_date}${myShiftPart} ⇄ Swap Date: ${sel.targetDate}${targetShiftPart}`;
        return {
          duty_date,
          request: (safeNote ? `${baseText} — ${safeNote}` : baseText).slice(0, 400)
        };
      });
      const insertedRows = await run(
        client
          .from('w208_requests')
          .insert(payload)
          .select('id,owner,duty_date,request,status,created_at')
      );

      // Cache newly inserted swap rows locally as a same-browser preview bridge until Admin syncs DUTY_SWAP_INBOX
      if (Array.isArray(insertedRows) && insertedRows.length > 0) {
        try {
          const existingRaw = localStorage.getItem(LOCAL_PENDING_SWAPS_KEY);
          const existingLocal: SharedSwapInboxItem[] = existingRaw ? JSON.parse(existingRaw) : [];
          const newLocalItems: SharedSwapInboxItem[] = insertedRows
            .map((row: any) => {
              const parsed = parseDutySwapRequest(row.request, row.duty_date);
              if (!parsed?.targetStaffName) return null;
              return {
                id: row.id,
                ownerId: row.owner || account.id,
                ownerName: staffProfile.name || account.name,
                dutyDate: parsed.myDate || row.duty_date,
                targetStaffName: parsed.targetStaffName,
                targetDate: parsed.targetDate || row.duty_date,
                myShift: parsed.myShift,
                targetShift: parsed.targetShift,
                note: parsed.note,
                requestText: row.request,
                peerStatus: 'pending' as PeerSwapStatus,
                adminStatus: row.status || 'Pending',
                createdAt: row.created_at || new Date().toISOString()
              };
            })
            .filter(Boolean) as SharedSwapInboxItem[];
          const merged = [...newLocalItems, ...(Array.isArray(existingLocal) ? existingLocal : [])].slice(0, 50);
          localStorage.setItem(LOCAL_PENDING_SWAPS_KEY, JSON.stringify(merged));
        } catch {
          // Ignore storage errors
        }
      }

      setSwapDateSelections(prev => {
        const next = { ...prev };
        for (const [duty_date] of selectedSwapEntries) delete next[duty_date];
        return next;
      });
      setRequestNote('');
      setRequestFeedback({
        type: 'success',
        text: `Submitted ${payload.length} Duty Exchange / Shift Swap request${payload.length > 1 ? 's' : ''} for ${requestTargetPeriod.month} ${requestTargetPeriod.year}. Waiting for the 2nd party to accept — once both parties accept, it will go to Admin for final approval.`
      });
      await loadData();
    } catch (err: any) {
      setRequestFeedback({
        type: 'error',
        text: err?.message || 'Unable to submit request. Please try again.'
      });
    } finally {
      setSubmittingRequest(false);
    }
  };

  const initials = useMemo(() => {
    const clean = (staffProfile.name || 'ST').trim();
    return clean.slice(0, 2).toUpperCase();
  }, [staffProfile.name]);

  const activeStatusBadge = useMemo(() => {
    if (selectedPeriodKey === currKey) {
      return {
        label: 'Current Active Month',
        cls: 'bg-slate-100 text-slate-700 border-slate-200'
      };
    }
    if (selectedPeriodKey === nextKey) {
      return {
        label: 'Next Month Duty',
        cls: 'bg-amber-100 text-amber-900 border-amber-300'
      };
    }
    if (selectedPeriodKey === prevKey) {
      return {
        label: 'Previous Month Archive',
        cls: 'bg-slate-100 text-slate-600 border-slate-200'
      };
    }
    return {
      label: 'Published Rota Archive',
      cls: 'bg-slate-100 text-slate-600 border-slate-200'
    };
  }, [selectedPeriodKey, currKey, nextKey, prevKey]);

  const showUnlinkedHint = Boolean(activeRoster && !activeStaffRow && activeRoster.rows.length > 0);

  const [wardGridRotaScope, setWardGridRotaScope] = useState<'nursing' | 'msa'>('nursing');

  useEffect(() => {
    setWardGridRotaScope(staffProfile.isHa ? 'msa' : 'nursing');
  }, [staffProfile.isHa]);

  const nursingWardRows = useMemo(
    () => (activeRoster?.rows || []).filter(r => !isMsaRow(r)),
    [activeRoster]
  );

  const msaWardRows = useMemo(
    () => (activeRoster?.rows || []).filter(r => isMsaRow(r)),
    [activeRoster]
  );

  const effectiveWardScope: 'nursing' | 'msa' = useMemo(() => {
    if (wardGridRotaScope === 'msa' && msaWardRows.length === 0 && nursingWardRows.length > 0) {
      return 'nursing';
    }
    if (wardGridRotaScope === 'nursing' && nursingWardRows.length === 0 && msaWardRows.length > 0) {
      return 'msa';
    }
    return wardGridRotaScope;
  }, [wardGridRotaScope, msaWardRows.length, nursingWardRows.length]);

  const scopedWardRows = effectiveWardScope === 'msa' ? msaWardRows : nursingWardRows;

  const filteredWardRows = useMemo(() => {
    const q = wardGridSearch.trim().toLowerCase();
    if (!q) return scopedWardRows;
    return scopedWardRows.filter(
      r =>
        r.name.toLowerCase().includes(q) ||
        (r.id || '').toLowerCase().includes(q) ||
        (r.jobTitle || '').toLowerCase().includes(q)
    );
  }, [scopedWardRows, wardGridSearch]);

  return (
    <div className="min-h-screen bg-[#f8fafc] text-slate-900 print:bg-white">
      {/* Dynamic print stylesheet: portrait card for My Duty Card, landscape A4 grid for Ward Rota Grid */}
      <style
        dangerouslySetInnerHTML={{
          __html:
            printMode === 'card'
              ? `
                @media print {
                  @page { size: portrait !important; margin: 15mm !important; }
                  .staff-dashboard-screen { display: none !important; }
                  .staff-dashboard-print-card {
                    display: flex !important;
                    align-items: center !important;
                    justify-content: center !important;
                    width: 100% !important;
                    min-height: 85vh !important;
                  }
                }
              `
              : `
                @media print {
                  @page { size: A4 landscape !important; margin: 6mm !important; }
                  .staff-dashboard-print-card { display: none !important; }
                  .staff-dashboard-screen { max-width: none !important; padding: 0 !important; }
                }
              `
        }}
      />

      {/* Print-only Personal Duty Card container */}
      <div className="hidden staff-dashboard-print-card">
        <div className="transform scale-150">
          <CardLayout
            member={staffProfile}
            config={activeConfig}
            rosterTitle={wardName}
            footerText={cardFooterText}
            colorMode={cardColorMode}
            appTheme="Professional"
            gridCells={gridCellsTemplate}
            assignments={staffAssignments}
            isPrint={true}
          />
        </div>
      </div>

      {/* Interactive Staff Dashboard Screen View */}
      <main className="staff-dashboard-screen max-w-[1400px] mx-auto px-4 sm:px-6 lg:px-8 py-5 sm:py-6 space-y-5">
        {/* Subtle Slim Account Utility Bar */}
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs no-print">
          <div className="flex items-center gap-2 text-slate-500 font-semibold">
            <span className="inline-flex items-center gap-1.5 text-slate-700 font-bold">
              <ShieldCheck size={14} className="text-indigo-600" />
              {wardName} · Staff Portal
            </span>
            {loading && <span className="text-slate-400 font-medium">Syncing…</span>}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Password />
            <button
              type="button"
              onClick={() => void loadData()}
              disabled={loading}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold transition cursor-pointer disabled:opacity-50"
            >
              <RefreshCw size={13} className={loading ? 'animate-spin' : ''} />
              Refresh
            </button>
            <button
              type="button"
              onClick={logout}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-semibold transition cursor-pointer"
            >
              <LogOut size={13} />
              Sign out
            </button>
          </div>
        </div>

        {error && (
          <div
            role="alert"
            className="p-4 bg-rose-50 border border-rose-200 text-rose-700 rounded-2xl text-xs font-semibold flex items-center gap-2.5 no-print"
          >
            <AlertCircle size={16} className="shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {/* Header Profile Bar (Matches reference dark navy rounded banner) */}
        <header className="bg-gradient-to-r from-slate-900 via-indigo-950 to-slate-900 text-white p-6 rounded-3xl shadow-xl flex flex-col md:flex-row justify-between items-start md:items-center gap-5 border border-indigo-800/40 no-print">
          <div className="flex items-center gap-4 min-w-0">
            <div className="relative shrink-0">
              {staffProfile.photoUrl ? (
                <img
                  src={staffProfile.photoUrl}
                  alt={staffProfile.name}
                  className="w-16 h-16 rounded-2xl object-cover shadow-lg border-2 border-indigo-400/50"
                />
              ) : (
                <div className="w-16 h-16 bg-gradient-to-br from-indigo-500 to-purple-600 rounded-2xl flex items-center justify-center text-white font-black text-xl shadow-lg border border-white/20">
                  {initials}
                </div>
              )}
            </div>

            <div className="space-y-1.5 min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-xl font-black text-white tracking-tight">{staffProfile.name}</h1>
                {staffProfile.jobTitle && (
                  <span className="px-2.5 py-0.5 bg-indigo-500/30 text-indigo-200 border border-indigo-400/30 rounded-full text-[11px] font-bold">
                    {staffProfile.jobTitle}
                  </span>
                )}
                <span className="px-2.5 py-0.5 bg-emerald-500/20 text-emerald-400 border border-emerald-500/30 rounded-full text-[10px] font-black uppercase flex items-center gap-1">
                  <CheckCircle2 size={10} /> Privileged Access
                </span>
                {staffProfile.isAuthorizedDutyApprover && (
                  <span className="px-2.5 py-0.5 bg-amber-500/20 text-amber-300 border border-amber-400/40 rounded-full text-[10px] font-black uppercase flex items-center gap-1">
                    <ShieldCheck size={10} className="text-amber-400" /> WS Authorised Duty Approver
                  </span>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-300 font-medium">
                <span>
                  ID: <strong className="text-white font-mono">{staffProfile.id}</strong>
                </span>
                <span>•</span>
                <span>
                  Ward: <strong className="text-amber-300">{wardName}</strong>
                </span>
                {staffProfile.email && (
                  <>
                    <span>•</span>
                    <span>
                      Email: <strong className="text-slate-200">{staffProfile.email}</strong>
                    </span>
                  </>
                )}
                {staffProfile.phone && (
                  <>
                    <span>•</span>
                    <span>
                      Phone: <strong className="text-slate-200">{staffProfile.phone}</strong>
                    </span>
                  </>
                )}
                {staffProfile.licenseNumber && (
                  <>
                    <span>•</span>
                    <span>
                      License: <strong className="text-indigo-200 font-mono">{staffProfile.licenseNumber}</strong>
                    </span>
                  </>
                )}
                {staffProfile.licenseExpiry && (
                  <>
                    <span>•</span>
                    <span>
                      Expires: <strong className="text-emerald-300 font-mono">{staffProfile.licenseExpiry}</strong>
                    </span>
                  </>
                )}
                {staffProfile.joinDate && (
                  <>
                    <span>•</span>
                    <span>
                      Joined Service: <strong className="text-teal-200 font-mono">{staffProfile.joinDate}</strong>
                    </span>
                  </>
                )}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 w-full md:w-auto justify-end shrink-0">
            <button
              type="button"
              onClick={() => setIsLicenseCardModalOpen(true)}
              className={`px-3.5 py-2 rounded-xl text-xs font-black transition flex items-center gap-1.5 border shadow-md uppercase tracking-wider cursor-pointer whitespace-nowrap ${
                staffProfile.licenseCardUrl
                  ? 'bg-emerald-600 hover:bg-emerald-500 text-white border-emerald-400/50 shadow-emerald-950/40 ring-2 ring-emerald-400/20'
                  : 'bg-indigo-900/80 hover:bg-indigo-800 text-indigo-100 border-indigo-700/60'
              }`}
              title="View official verified License Card details"
            >
              <CreditCard size={14} className={staffProfile.licenseCardUrl ? 'text-emerald-200' : 'text-indigo-300'} />
              <span>{staffProfile.licenseCardUrl ? 'Official License Card' : 'License Card'}</span>
              {staffProfile.licenseCardUrl ? (
                <span className="px-1.5 py-0.5 bg-emerald-300 text-emerald-950 text-[9px] font-black rounded-md leading-none">
                  VIEW
                </span>
              ) : (
                <span className="text-[10px] text-slate-400 font-normal lowercase">(info)</span>
              )}
            </button>
          </div>
        </header>

        {/* Duty Rota Viewing Period Bar */}
        <section className="p-4 bg-white rounded-3xl border border-slate-200 shadow-sm flex flex-col lg:flex-row items-start lg:items-center justify-between gap-4 no-print">
          <div className="flex items-center gap-3">
            <div className="p-2.5 bg-indigo-50 text-indigo-600 rounded-2xl border border-indigo-100 shrink-0">
              <CalendarIcon size={20} />
            </div>
            <div>
              <span className="text-[10px] font-black uppercase text-indigo-600 tracking-wider block">
                Duty Rota Viewing Period
              </span>
              <h2 className="text-sm font-black text-slate-800 flex flex-wrap items-center gap-2">
                <span>
                  {activePeriod.month} {activePeriod.year}
                </span>
                <span
                  className={`px-2 py-0.5 border rounded-full text-[10px] font-extrabold uppercase inline-flex items-center gap-1 ${activeStatusBadge.cls}`}
                >
                  {selectedPeriodKey === nextKey && <Sparkles size={10} className="text-amber-600" />}
                  {activeStatusBadge.label}
                </span>
              </h2>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 w-full lg:w-auto justify-start lg:justify-end">
            {/* Previous Month Button (Always visible so staff can inspect previous month duty) */}
            <button
              type="button"
              onClick={() => setSelectedPeriodKey(prevKey)}
              className={`px-3.5 py-2 rounded-2xl text-xs font-black uppercase transition-all border flex items-center gap-1.5 cursor-pointer whitespace-nowrap ${
                selectedPeriodKey === prevKey
                  ? 'bg-slate-900 text-white border-slate-900 shadow-sm'
                  : 'bg-slate-50 text-slate-700 hover:bg-slate-100 border-slate-200'
              }`}
            >
              <Clock size={13} />
              <span>
                {prevPeriod.month} {prevPeriod.year}
              </span>
              {isPrevPublished ? (
                <span
                  className={`px-1.5 py-0.5 text-[9px] font-extrabold rounded-md uppercase ${
                    selectedPeriodKey === prevKey
                      ? 'bg-slate-700 text-slate-200'
                      : 'bg-slate-200 text-slate-700'
                  }`}
                >
                  Previous
                </span>
              ) : (
                <span className="px-1.5 py-0.5 bg-amber-100 text-amber-800 text-[9px] font-extrabold rounded-md uppercase">
                  Not Released
                </span>
              )}
            </button>

            {/* Current Active Month Button */}
            <button
              type="button"
              onClick={() => setSelectedPeriodKey(currKey)}
              className={`px-4 py-2 rounded-2xl text-xs font-black uppercase transition-all border flex items-center gap-1.5 cursor-pointer whitespace-nowrap ${
                selectedPeriodKey === currKey
                  ? 'bg-slate-900 text-white border-slate-900 shadow-sm'
                  : 'bg-slate-50 text-slate-700 hover:bg-slate-100 border-slate-200'
              }`}
            >
              <Clock size={14} />
              <span>
                {currPeriod.month} {currPeriod.year}
              </span>
              {!isCurrPublished && (
                <span className="px-1.5 py-0.5 bg-amber-200 text-amber-900 text-[9px] font-extrabold rounded-md uppercase">
                  Pending
                </span>
              )}
            </button>

            {/* Next Month Button */}
            <button
              type="button"
              onClick={() => setSelectedPeriodKey(nextKey)}
              className={`px-4 py-2 rounded-2xl text-xs font-black uppercase transition-all border flex items-center gap-1.5 cursor-pointer whitespace-nowrap ${
                selectedPeriodKey === nextKey
                  ? 'bg-indigo-600 text-white border-indigo-600 shadow-sm'
                  : 'bg-indigo-50 text-indigo-900 hover:bg-indigo-100 border-indigo-200'
              }`}
            >
              <Sparkles size={14} className={selectedPeriodKey === nextKey ? 'text-amber-300' : 'text-amber-500'} />
              <span>
                {nextPeriod.month} {nextPeriod.year}
              </span>
              {isNextPublished ? (
                <span className="px-1.5 py-0.5 bg-emerald-500 text-white text-[9px] font-extrabold rounded-md uppercase">
                  Released
                </span>
              ) : (
                <span className="px-1.5 py-0.5 bg-amber-200 text-amber-900 text-[9px] font-extrabold rounded-md uppercase">
                  Pending Release
                </span>
              )}
            </button>

            {/* Optional archive selector if older published months exist */}
            {extraArchiveMonths.length > 0 && (
              <select
                value={extraArchiveMonths.some(m => m.month === selectedPeriodKey) ? selectedPeriodKey : ''}
                onChange={e => {
                  if (e.target.value) setSelectedPeriodKey(e.target.value);
                }}
                className="px-3 py-2 rounded-2xl text-xs font-bold bg-slate-50 border border-slate-200 text-slate-700 outline-none cursor-pointer"
                aria-label="Archive published rotas"
              >
                <option value="">Archive…</option>
                {extraArchiveMonths.map(r => {
                  const p = parsePeriodKey(r.month);
                  return (
                    <option key={r.month} value={r.month}>
                      {p.month} {p.year}
                    </option>
                  );
                })}
              </select>
            )}
          </div>
        </section>

        {/* Notice when selected month is not yet released */}
        {!loading && !activeRoster && activeSubTab !== 'annual_leave' && (
          <div className="bg-amber-50 border border-amber-200 p-5 rounded-3xl flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 text-amber-950 no-print">
            <div className="flex items-start gap-3">
              <div className="p-2.5 bg-amber-500 text-white rounded-2xl shrink-0">
                <Lock size={18} />
              </div>
              <div>
                <h3 className="text-sm font-black text-amber-950">
                  {activePeriod.month} {activePeriod.year} Duty Rota Not Released Yet
                </h3>
                <p className="text-xs text-amber-900/90 mt-0.5 leading-relaxed">
                  Your Ward Supervisor has not released the {activePeriod.month} {activePeriod.year} duty rota to staff yet. You can still submit your advance shift &amp; off-day preferences under the <strong>Request Shift / Leave</strong> tab.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setActiveSubTab('requests')}
              className="px-4 py-2 bg-amber-600 hover:bg-amber-700 text-white rounded-xl text-xs font-black uppercase tracking-wider shrink-0 transition cursor-pointer"
            >
              Request Shift / Leave
            </button>
          </div>
        )}

        {/* Helpful 1-click Profile Linker if account name doesn't match a published rota row */}
        {showUnlinkedHint && (
          <div className="bg-indigo-50 border border-indigo-200 p-4 rounded-2xl flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 text-xs text-indigo-950 no-print">
            <div className="flex items-center gap-2.5">
              <AlertCircle size={16} className="text-indigo-600 shrink-0" />
              <span>
                We couldn&apos;t automatically match <strong>{account.name}</strong> to a row in the {activePeriod.month} rota. Select your name on the rota to display your personal duty card:
              </span>
            </div>
            <select
              value={linkedRowName}
              onChange={e => handleSelectLinkedRow(e.target.value)}
              className="px-3 py-2 bg-white border border-indigo-300 rounded-xl text-xs font-bold text-slate-800 outline-none shrink-0"
            >
              <option value="">-- Select your rota name --</option>
              {activeRoster?.rows.map(r => (
                <option key={r.name} value={r.name}>
                  {r.name}
                </option>
              ))}
            </select>
          </div>
        )}

        {/* Navigation Sub-Tabs */}
        <nav className="grid grid-cols-2 sm:flex sm:flex-wrap gap-2 border-b border-slate-200 pb-3 no-print">
          <button
            type="button"
            onClick={() => setActiveSubTab('card')}
            className={`flex items-center justify-center sm:justify-start gap-1.5 sm:gap-2 px-3 sm:px-5 py-2.5 min-h-[42px] rounded-2xl text-[11px] sm:text-xs font-black uppercase transition-all cursor-pointer whitespace-nowrap min-w-0 ${
              activeSubTab === 'card'
                ? 'bg-indigo-600 text-white shadow-md shadow-indigo-600/20'
                : 'bg-white text-slate-600 hover:bg-slate-100 border border-slate-200'
            }`}
          >
            <CalendarIcon size={15} className="shrink-0" />
            <span className="truncate">My Duty Card</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveSubTab('schedule')}
            className={`flex items-center justify-center sm:justify-start gap-1.5 sm:gap-2 px-3 sm:px-5 py-2.5 min-h-[42px] rounded-2xl text-[11px] sm:text-xs font-black uppercase transition-all cursor-pointer whitespace-nowrap min-w-0 ${
              activeSubTab === 'schedule'
                ? 'bg-indigo-600 text-white shadow-md shadow-indigo-600/20'
                : 'bg-white text-slate-600 hover:bg-slate-100 border border-slate-200'
            }`}
          >
            <FileText size={15} className="shrink-0" />
            <span className="truncate">Monthly Schedule</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveSubTab('ward_grid')}
            className={`flex items-center justify-center sm:justify-start gap-1.5 sm:gap-2 px-3 sm:px-5 py-2.5 min-h-[42px] rounded-2xl text-[11px] sm:text-xs font-black uppercase transition-all cursor-pointer whitespace-nowrap min-w-0 ${
              activeSubTab === 'ward_grid'
                ? 'bg-indigo-600 text-white shadow-md shadow-indigo-600/20'
                : 'bg-white text-slate-600 hover:bg-slate-100 border border-slate-200'
            }`}
          >
            <Table2 size={15} className="shrink-0" />
            <span className="truncate">Ward Rota Grid</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveSubTab('annual_leave')}
            className={`flex items-center justify-center sm:justify-start gap-1.5 sm:gap-2 px-3 sm:px-5 py-2.5 min-h-[42px] rounded-2xl text-[11px] sm:text-xs font-black uppercase transition-all cursor-pointer whitespace-nowrap min-w-0 ${
              activeSubTab === 'annual_leave'
                ? 'bg-indigo-600 text-white shadow-md shadow-indigo-600/20'
                : 'bg-white text-slate-600 hover:bg-slate-100 border border-slate-200'
            }`}
          >
            <CalendarRange size={15} className="shrink-0" />
            <span className="truncate">Annual Leave Plan</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveSubTab('requests')}
            className={`col-span-2 sm:col-span-1 flex items-center justify-center sm:justify-start gap-1.5 sm:gap-2 px-3 sm:px-5 py-2.5 min-h-[42px] rounded-2xl text-[11px] sm:text-xs font-black uppercase transition-all cursor-pointer whitespace-nowrap min-w-0 ${
              activeSubTab === 'requests'
                ? 'bg-indigo-600 text-white shadow-md shadow-indigo-600/20'
                : 'bg-white text-slate-600 hover:bg-slate-100 border border-slate-200'
            }`}
          >
            <Send size={15} className="shrink-0" />
            <span className="truncate">Request Shift / Leave</span>
            {pendingIncomingSwaps.length > 0 && (
              <span
                className={`px-1.5 py-0.5 rounded-full text-[10px] font-black leading-none shrink-0 ${
                  activeSubTab === 'requests' ? 'bg-amber-400 text-slate-950' : 'bg-rose-600 text-white'
                }`}
                title={`${pendingIncomingSwaps.length} incoming Duty Exchange / Shift Swap request(s) awaiting your acceptance`}
              >
                {pendingIncomingSwaps.length}
              </span>
            )}
          </button>
        </nav>

        {/* Incoming Duty Exchange / Shift Swap Alert Banner when viewing other tabs */}
        {pendingIncomingSwaps.length > 0 && activeSubTab !== 'requests' && (
          <div className="bg-indigo-50 border border-indigo-200 p-4 rounded-3xl flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 text-indigo-950 no-print">
            <div className="flex items-start gap-3">
              <div className="p-2.5 bg-indigo-600 text-white rounded-2xl shrink-0">
                <ArrowLeftRight size={17} />
              </div>
              <div>
                <h3 className="text-sm font-black text-indigo-950">
                  {pendingIncomingSwaps.length} Incoming Duty Exchange / Shift Swap Request
                  {pendingIncomingSwaps.length > 1 ? 's' : ''} Awaiting Your Acceptance
                </h3>
                <p className="text-xs text-indigo-800/90 mt-0.5">
                  Both parties must accept a Duty Exchange / Shift Swap before the Admin can approve it.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setActiveSubTab('requests')}
              className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-black uppercase tracking-wider shrink-0 transition cursor-pointer"
            >
              Review &amp; Accept Swap
            </button>
          </div>
        )}

        {/* SUB-TAB 1: MY DUTY CARD */}
        {activeSubTab === 'card' && (
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            {/* Left 2 Columns: Personal Duty Calendar Card */}
            <div className="lg:col-span-2 bg-slate-900/5 p-4 sm:p-8 rounded-3xl border border-slate-200 flex flex-col items-center justify-center space-y-5 sm:space-y-6">
              <div className="flex flex-col sm:flex-row justify-between items-center w-full max-w-md gap-3">
                <div className="text-center sm:text-left">
                  <h3 className="font-black text-slate-800 text-sm uppercase tracking-wider">
                    Personal Duty Calendar Card
                  </h3>
                  <p className="text-xs text-slate-500 font-medium">
                    Valid for {activePeriod.month} {activePeriod.year}
                  </p>
                </div>

                <select
                  value={cardColorMode}
                  onChange={e => setCardColorMode(e.target.value as 'ClassicRetro' | 'AppTheme')}
                  className="px-3 py-1.5 bg-white border border-slate-200 rounded-xl text-xs font-bold text-slate-700 outline-none shadow-2xs cursor-pointer"
                  aria-label="Duty card color theme"
                >
                  <option value="ClassicRetro">Retro High-Contrast</option>
                  <option value="AppTheme">Current App Theme</option>
                </select>
              </div>

              {/* High-Fidelity Calendar Card */}
              <div className="w-full flex justify-center py-3 sm:py-4 overflow-hidden">
                <div className="transform scale-[1.12] sm:scale-125 my-3 sm:my-6 origin-center">
                  <CardLayout
                    member={staffProfile}
                    config={activeConfig}
                    rosterTitle={wardName}
                    footerText={cardFooterText}
                    colorMode={cardColorMode}
                    appTheme="Professional"
                    gridCells={gridCellsTemplate}
                    assignments={staffAssignments}
                  />
                </div>
              </div>

              {/* Primary Card Action Buttons */}
              <div className="flex flex-wrap justify-center gap-3 w-full max-w-lg pt-4 border-t border-slate-200/80">
                <button
                  type="button"
                  onClick={handleShareCardPicture}
                  disabled={sharingPicture}
                  className="flex items-center gap-2 px-4 py-2.5 bg-teal-600 hover:bg-teal-700 disabled:opacity-60 text-white rounded-xl text-xs font-black shadow-md transition uppercase cursor-pointer whitespace-nowrap shrink-0"
                >
                  <Share2 size={15} />
                  {sharingPicture ? 'Preparing…' : 'Share as Picture'}
                </button>

                <button
                  type="button"
                  onClick={handlePrintCard}
                  className="flex items-center gap-2 px-4 py-2.5 bg-rose-600 hover:bg-rose-700 text-white rounded-xl text-xs font-black shadow-md transition uppercase cursor-pointer whitespace-nowrap shrink-0"
                >
                  <Printer size={15} />
                  Print My Duty Card
                </button>

                <button
                  type="button"
                  onClick={handleDownloadICS}
                  className="flex items-center gap-2 px-4 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-black shadow-md transition uppercase cursor-pointer whitespace-nowrap shrink-0"
                >
                  <Download size={15} />
                  Export to Calendar (.ics)
                </button>

                <button
                  type="button"
                  onClick={handleCopySchedule}
                  className="flex items-center gap-2 px-4 py-2.5 bg-slate-800 hover:bg-slate-900 text-white rounded-xl text-xs font-black shadow-md transition uppercase cursor-pointer whitespace-nowrap shrink-0"
                >
                  <Copy size={15} />
                  {copiedSuccess ? 'Schedule Copied!' : 'Copy Summary'}
                </button>
              </div>
              {sharePictureMsg && (
                <p role="status" className="text-xs font-bold text-teal-700 text-center">
                  {sharePictureMsg}
                </p>
              )}
            </div>

            {/* Right Column: Monthly Duty Summary & Staff Privilege Features */}
            <div className="space-y-6">
              <div className="bg-white p-6 rounded-3xl border border-slate-200 shadow-sm space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="font-bold text-xs uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
                    <Clock size={14} className="text-indigo-600" />
                    Monthly Duty Summary ({activePeriod.month})
                  </h3>
                  <span className="text-[10px] font-bold text-slate-400 tabular-nums whitespace-nowrap">
                    {stats.totalWorkShifts} Duty · {stats.assignedDays} Days
                  </span>
                </div>

                {(() => {
                  const activeCodes = ALL_SUMMARY_SHIFT_CODES.filter(
                    code => (stats.codeCounts[code] || 0) > 0
                  );
                  if (activeCodes.length === 0) {
                    return (
                      <div className="py-6 px-4 text-center rounded-2xl border border-dashed border-slate-200 bg-slate-50/60">
                        <p className="text-xs font-semibold text-slate-500">
                          No shift codes scheduled in {activePeriod.month} yet.
                        </p>
                      </div>
                    );
                  }
                  const getLimitHint = (code: ShiftType): string | null => {
                    if (code === ShiftType.Morning) return `Max: ${staffProfile.maxMorning}`;
                    if (code === ShiftType.Evening) return `Max: ${staffProfile.maxEvening}`;
                    if (code === ShiftType.Night) return `Max: ${staffProfile.maxNight}`;
                    if (code === ShiftType.Off) return `Target: ${staffProfile.maxOff || 8}`;
                    return null;
                  };
                  return (
                    <div className="grid grid-cols-2 gap-2.5 tabular-nums">
                      {activeCodes.map(code => {
                        const style = SHIFT_DETAILS[code];
                        const count = stats.codeCounts[code] || 0;
                        const limitHint = getLimitHint(code);
                        return (
                          <div
                            key={code}
                            className="p-3 bg-slate-50/80 border border-slate-200 rounded-2xl flex flex-col justify-between gap-1.5"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span
                                className={`inline-flex items-center justify-center min-w-[28px] h-6 px-1.5 rounded-md text-[11px] font-black font-mono shrink-0 border border-slate-200/80 ${style.bg} ${style.color}`}
                              >
                                {code}
                              </span>
                              <span className="text-xl font-black text-slate-900 leading-none">
                                {count}
                              </span>
                            </div>
                            <div className="flex items-center justify-between gap-1">
                              <span className="text-[11px] font-bold text-slate-700 truncate">
                                {style.label}
                              </span>
                              {limitHint && (
                                <span className="text-[10px] font-semibold text-slate-400 shrink-0">
                                  {limitHint}
                                </span>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  );
                })()}
              </div>

              <div className="bg-indigo-50/60 p-6 rounded-3xl border border-indigo-100 text-indigo-950 space-y-3">
                <div className="flex items-center gap-2 font-black text-xs uppercase text-indigo-900">
                  <Sparkles size={16} className="text-amber-500" />
                  Staff Privilege Features
                </div>
                <ul className="text-xs text-indigo-900/80 space-y-2.5 leading-relaxed list-disc list-inside">
                  <li>
                    Export your shifts as an <strong>.ics calendar file</strong> and import directly into Google
                    Calendar, Outlook, or Apple Calendar.
                  </li>
                  <li>
                    Submit <strong>Shift &amp; Off Requests</strong> for upcoming dates directly from the Request tab.
                  </li>
                  <li>Check who is scheduled on duty alongside you for any day of the month.</li>
                </ul>
              </div>
            </div>
          </div>
        )}

        {/* SUB-TAB 2: MONTHLY SCHEDULE LIST */}
        {activeSubTab === 'schedule' && (
          <div className="bg-white p-6 rounded-3xl border border-slate-200 shadow-sm space-y-5">
            <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-3">
              <div>
                <h3 className="text-base font-black text-slate-800">
                  Monthly Duty Schedule List ({activePeriod.month} {activePeriod.year})
                </h3>
                <p className="text-xs text-slate-500">Day-by-day shift breakdown for {staffProfile.name}</p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setActiveSubTab('ward_grid')}
                  className="px-3 py-1.5 rounded-xl text-xs font-bold bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 flex items-center gap-1.5 transition cursor-pointer"
                >
                  <Table2 size={14} />
                  Open Full Ward Rota Grid
                </button>
                <div className="text-xs font-bold text-slate-600 bg-slate-100 px-3 py-1.5 rounded-xl tabular-nums">
                  Duty Shifts: <strong>{stats.totalWorkShifts}</strong> · Off Days: <strong>{stats.off}</strong>
                </div>
              </div>
            </div>

            <div className="overflow-x-auto border border-slate-200 rounded-2xl">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 text-slate-500 font-black uppercase text-[10px] border-b border-slate-200">
                  <tr>
                    <th className="py-3 px-4">Date</th>
                    <th className="py-3 px-4">Day</th>
                    <th className="py-3 px-4">Assigned Shift</th>
                    <th className="py-3 px-4">Timing &amp; Hours</th>
                    <th className="py-3 px-4">Co-Workers On Duty</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {Array.from({ length: activePeriod.daysInMonth }, (_, i) => {
                    const day = i + 1;
                    const dayKey = String(day).padStart(2, '0');
                    const monthNumStr = String(activePeriod.monthIdx + 1).padStart(2, '0');
                    const dateStr = `${activePeriod.year}-${monthNumStr}-${dayKey}`;
                    const dayOfWeek = new Date(activePeriod.year, activePeriod.monthIdx, day).toLocaleDateString(
                      'en-US',
                      { weekday: 'short' }
                    );
                    const isWeekend = dayOfWeek === 'Fri' || dayOfWeek === 'Sat';
                    const isHoliday = activeHolidays.includes(dateStr);

                    const shiftCode = activeStaffRow?.days?.[dayKey] || ShiftType.None;
                    const sameShiftCoWorkers =
                      shiftCode && shiftCode !== ShiftType.None && shiftCode !== ShiftType.Off && activeRoster
                        ? activeRoster.rows.filter(
                            r =>
                              r.name !== activeStaffRow?.name &&
                              isMsaRow(r) === Boolean(staffProfile.isHa) &&
                              r.days?.[dayKey] === shiftCode
                          )
                        : [];

                    const isExpanded = expandedDate === dateStr;

                    return (
                      <tr
                        key={dateStr}
                        className={`hover:bg-slate-50/80 transition-colors ${
                          isHoliday ? 'bg-rose-50/30' : isWeekend ? 'bg-amber-50/25' : ''
                        }`}
                      >
                        <td className="py-3 px-4 font-bold text-slate-800 tabular-nums whitespace-nowrap">
                          {activePeriod.month.substring(0, 3)} {dayKey}, {activePeriod.year}
                        </td>
                        <td className="py-3 px-4 font-extrabold uppercase text-[11px] text-slate-500 whitespace-nowrap">
                          <span className={isWeekend ? 'text-amber-600' : ''}>{dayOfWeek}</span>
                          {isHoliday && (
                            <span className="ml-1.5 px-1.5 py-0.5 bg-rose-100 text-rose-700 rounded text-[9px]">
                              Holiday
                            </span>
                          )}
                        </td>
                        <td className="py-3 px-4">
                          <span
                            className={`px-2.5 py-1 rounded-lg text-xs font-black font-mono inline-block ${
                              [ShiftType.Morning, ShiftType.MorningSpecial, ShiftType.RequestedMorning].includes(
                                shiftCode as ShiftType
                              )
                                ? 'bg-sky-100 text-sky-900 border border-sky-200'
                                : [ShiftType.Evening, ShiftType.RequestedEvening].includes(shiftCode as ShiftType)
                                ? 'bg-amber-100 text-amber-900 border border-amber-200'
                                : [ShiftType.Night, ShiftType.RequestedNight].includes(shiftCode as ShiftType)
                                ? 'bg-slate-800 text-white'
                                : [ShiftType.Off, ShiftType.RequestedOff].includes(shiftCode as ShiftType)
                                ? 'bg-slate-100 text-slate-600 border border-slate-200'
                                : [ShiftType.Leave, ShiftType.OtherLeave, ShiftType.CompensationLeave].includes(
                                    shiftCode as ShiftType
                                  )
                                ? 'bg-rose-100 text-rose-800 border border-rose-200'
                                : 'bg-slate-100 text-slate-500'
                            }`}
                          >
                            {shiftCode === ShiftType.None ? '—' : shiftCode}
                          </span>
                        </td>
                        <td className="py-3 px-4 text-slate-600 font-semibold whitespace-nowrap">
                          {getShiftTimeLabel(shiftCode)}
                        </td>
                        <td className="py-3 px-4">
                          {shiftCode &&
                          shiftCode !== ShiftType.None &&
                          shiftCode !== ShiftType.Off &&
                          shiftCode !== ShiftType.RequestedOff ? (
                            <div className="space-y-1">
                              <button
                                type="button"
                                onClick={() => setExpandedDate(isExpanded ? null : dateStr)}
                                className="text-[11px] font-bold text-indigo-600 hover:text-indigo-800 flex items-center gap-1 cursor-pointer"
                              >
                                <Users size={12} />
                                {sameShiftCoWorkers.length} Co-worker{sameShiftCoWorkers.length === 1 ? '' : 's'} on
                                Shift
                              </button>

                              {isExpanded && (
                                <div className="p-2.5 bg-slate-50 rounded-xl border border-slate-200 text-[11px] space-y-1 mt-1 max-w-xs">
                                  {sameShiftCoWorkers.length === 0 ? (
                                    <span className="text-slate-400">No other staff assigned to this shift.</span>
                                  ) : (
                                    sameShiftCoWorkers.map(cw => (
                                      <div
                                        key={cw.name}
                                        className="flex justify-between items-center gap-3 text-slate-700 font-medium"
                                      >
                                        <span className="truncate">{cw.name}</span>
                                        <span className="text-[9px] text-slate-400 font-mono shrink-0">
                                          {cw.isSenior ? 'Senior' : cw.isHa ? 'MSA' : 'Staff'}
                                        </span>
                                      </div>
                                    ))
                                  )}
                                </div>
                              )}
                            </div>
                          ) : (
                            <span className="text-slate-300 text-[11px]">-</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* SUB-TAB 3: WARD ROTA SCHEDULE (FULL ROTA GRID) */}
        {activeSubTab === 'ward_grid' && (
          <div className="bg-white p-5 sm:p-6 rounded-3xl border border-slate-200 shadow-sm space-y-4 print:border-none print:shadow-none print:p-0">
            <div className="flex flex-col lg:flex-row justify-between items-start lg:items-center gap-3 no-print">
              <div>
                <h3 className="text-base font-black text-slate-800 flex items-center gap-2">
                  <Table2 size={18} className={effectiveWardScope === 'msa' ? 'text-emerald-600' : 'text-indigo-600'} />
                  <span>
                    {wardName} {effectiveWardScope === 'msa' ? 'MSA Duty Rota' : 'Nursing Duty Rota'} ({activePeriod.month} {activePeriod.year})
                  </span>
                </h3>
                <p className="text-xs text-slate-500">
                  Read-only published {effectiveWardScope === 'msa' ? 'MSA' : 'nursing'} duty grid · {scopedWardRows.length} staff members · Your row is highlighted
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2 w-full lg:w-auto justify-start lg:justify-end">
                {nursingWardRows.length > 0 && msaWardRows.length > 0 && (
                  <div className="inline-flex flex-wrap max-w-full bg-slate-100 p-0.5 rounded-xl border border-slate-200">
                    <button
                      type="button"
                      onClick={() => setWardGridRotaScope('nursing')}
                      className={`px-2.5 py-1.5 rounded-lg text-[11px] font-black transition cursor-pointer whitespace-nowrap ${
                        effectiveWardScope === 'nursing'
                          ? 'bg-indigo-600 text-white shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      Nursing ({nursingWardRows.length})
                    </button>
                    <button
                      type="button"
                      onClick={() => setWardGridRotaScope('msa')}
                      className={`px-2.5 py-1.5 rounded-lg text-[11px] font-black transition cursor-pointer whitespace-nowrap ${
                        effectiveWardScope === 'msa'
                          ? 'bg-emerald-600 text-white shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      MSA ({msaWardRows.length})
                    </button>
                  </div>
                )}

                <div className="relative flex-1 sm:flex-initial min-w-[190px]">
                  <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                  <input
                    type="search"
                    value={wardGridSearch}
                    onChange={e => setWardGridSearch(e.target.value)}
                    placeholder="Filter staff name…"
                    className="w-full pl-8 pr-3 py-1.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-800 focus:bg-white focus:ring-2 focus:ring-indigo-500 outline-none"
                  />
                </div>

                <button
                  type="button"
                  onClick={handlePrintWardGrid}
                  disabled={!activeRoster}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-900 disabled:opacity-50 text-white text-xs font-black uppercase tracking-wider transition cursor-pointer whitespace-nowrap"
                >
                  <Printer size={14} />
                  Print {effectiveWardScope === 'msa' ? 'MSA' : 'Ward'} Rota
                </button>
              </div>
            </div>

            {/* Print-only title header for landscape Ward Rota printout */}
            <div className="hidden print:flex justify-between items-baseline border-b border-slate-400 pb-1.5 mb-2">
              <div className="font-black text-sm text-slate-900 uppercase">
                {wardName} — {effectiveWardScope === 'msa' ? 'MSA Duty Rota' : 'Nursing Duty Rota'} ({activePeriod.month} {activePeriod.year})
              </div>
              <div className="text-[10px] text-slate-600 font-semibold">
                Staff Copy · {staffProfile.name}
              </div>
            </div>

            {activeRoster ? (
              <div className="space-y-3">
                <div className="overflow-auto max-h-[72vh] print:max-h-none print:overflow-visible border border-slate-200 rounded-2xl print:rounded-none print:border-slate-400">
                  <table className="shift-grid-table text-xs border-collapse w-full">
                    <thead>
                      <tr>
                        <th className="sticky top-0 left-0 z-30 print:static bg-slate-100 text-slate-800 text-left px-3 py-2 border-b border-r border-slate-300 min-w-[175px] print-header-personnel">
                          Staff Member
                        </th>
                        {Array.from({ length: activePeriod.daysInMonth }, (_, i) => {
                          const day = i + 1;
                          const dayKey = String(day).padStart(2, '0');
                          const monthNumStr = String(activePeriod.monthIdx + 1).padStart(2, '0');
                          const dateStr = `${activePeriod.year}-${monthNumStr}-${dayKey}`;
                          const dow = new Date(activePeriod.year, activePeriod.monthIdx, day).getDay();
                          const dowShort = ['S', 'M', 'T', 'W', 'T', 'F', 'S'][dow];
                          const isWeekend = dow === 5 || dow === 6;
                          const isHoliday = activeHolidays.includes(dateStr);

                          return (
                            <th
                              key={day}
                              className={`sticky top-0 z-20 print:static p-1 text-center tabular-nums border-b border-l border-slate-200 min-w-[30px] ${
                                isHoliday
                                  ? 'bg-rose-100/80 text-rose-900 print-header-holiday'
                                  : isWeekend
                                  ? 'bg-amber-50/90 text-amber-900 print-header-weekend'
                                  : 'bg-slate-100 text-slate-800 print-header-day'
                              }`}
                            >
                              <div className="text-[11px] font-black leading-tight">{day}</div>
                              <div className="text-[9px] font-bold opacity-75 leading-tight">{dowShort}</div>
                            </th>
                          );
                        })}
                        <th className="sticky top-0 z-20 print:static bg-sky-50 text-sky-900 px-1.5 py-1 text-center border-b border-l border-slate-300 text-[10px] font-black print-total-col">
                          M
                        </th>
                        <th className="sticky top-0 z-20 print:static bg-amber-50 text-amber-900 px-1.5 py-1 text-center border-b border-l border-slate-200 text-[10px] font-black print-total-col">
                          E
                        </th>
                        <th className="sticky top-0 z-20 print:static bg-slate-200/80 text-slate-900 px-1.5 py-1 text-center border-b border-l border-slate-200 text-[10px] font-black print-total-col">
                          N
                        </th>
                        <th className="sticky top-0 z-20 print:static bg-emerald-50 text-emerald-900 px-1.5 py-1 text-center border-b border-l border-slate-200 text-[10px] font-black print-total-col">
                          W
                        </th>
                      </tr>
                    </thead>

                    <tbody>
                      {filteredWardRows.map((row, idx) => {
                        const isSelf = activeStaffRow?.name === row.name;
                        let rowM = 0;
                        let rowE = 0;
                        let rowN = 0;
                        let rowW = 0;

                        for (let d = 1; d <= activePeriod.daysInMonth; d++) {
                          const code = row.days?.[String(d).padStart(2, '0')] || '';
                          if (code === '1' || code === '1S' || code === 'R1') rowM++;
                          else if (code === '2' || code === 'R2') rowE++;
                          else if (code === '3' || code === 'R3') rowN++;
                          else if (code === 'W' || code === 'RW') rowW++;
                        }

                        return (
                          <tr
                            key={`${row.name}-${idx}`}
                            className={`border-t border-slate-200 ${
                              isSelf ? 'ring-1 ring-inset ring-indigo-400 bg-indigo-50/30' : 'hover:bg-slate-50/70'
                            }`}
                          >
                            <th
                              className={`sticky left-0 z-10 print:static text-left whitespace-nowrap px-3 py-1.5 font-semibold border-r border-slate-200 print-cell-personnel ${
                                isSelf ? 'bg-indigo-50 text-indigo-950 font-black' : 'bg-white text-slate-900'
                              }`}
                            >
                              <div className="flex items-center justify-between gap-2">
                                <span className="truncate max-w-[140px]">{row.name}</span>
                                <span className="flex items-center gap-1 shrink-0 no-print">
                                  {isSelf && (
                                    <span className="text-[9px] font-black uppercase bg-indigo-600 text-white px-1.5 py-0.5 rounded">
                                      You
                                    </span>
                                  )}
                                  {row.isWardSupervisor && (
                                    <span className="text-[9px] font-bold uppercase bg-violet-100 text-violet-800 px-1 py-0.5 rounded">
                                      WS
                                    </span>
                                  )}
                                  {!row.isWardSupervisor && row.isHa && (
                                    <span className="text-[9px] font-bold uppercase bg-emerald-100 text-emerald-800 px-1 py-0.5 rounded">
                                      MSA
                                    </span>
                                  )}
                                </span>
                              </div>
                            </th>

                            {Array.from({ length: activePeriod.daysInMonth }, (_, j) => {
                              const dayKey = String(j + 1).padStart(2, '0');
                              const code = row.days?.[dayKey] || '';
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
                                  key={dayKey}
                                  className={`text-center border-l border-slate-200/80 p-1.5 font-semibold tabular-nums ${softTint} ${
                                    code ? `shift-cell-${code}` : 'shift-cell--'
                                  }`}
                                >
                                  {code || '–'}
                                </td>
                              );
                            })}

                            <td className="text-center border-l border-slate-300 bg-sky-50/50 text-slate-800 font-bold tabular-nums px-1.5 py-1 print-total-col">
                              {rowM}
                            </td>
                            <td className="text-center border-l border-slate-200 bg-amber-50/50 text-slate-800 font-bold tabular-nums px-1.5 py-1 print-total-col">
                              {rowE}
                            </td>
                            <td className="text-center border-l border-slate-200 bg-slate-100/80 text-slate-900 font-bold tabular-nums px-1.5 py-1 print-total-col">
                              {rowN}
                            </td>
                            <td className="text-center border-l border-slate-200 bg-emerald-50/50 text-emerald-900 font-bold tabular-nums px-1.5 py-1 print-total-col">
                              {rowW}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                {filteredWardRows.length === 0 && (
                  <p className="text-xs text-slate-500 text-center py-4 no-print">
                    No staff members match &ldquo;{wardGridSearch}&rdquo;.
                  </p>
                )}

                <p className="text-[11px] text-slate-500">
                  1 Morning · 1S Morning Special · 2 Evening · 3 Night · W Off · L Leave · O Other leave · H Holiday · P Compensation leave · O1–O3 On call · R Requested
                </p>
              </div>
            ) : (
              <div className="p-8 text-center text-slate-400 text-xs bg-slate-50 rounded-2xl border border-dashed border-slate-200">
                No published ward rota is available for {activePeriod.month} {activePeriod.year} yet.
              </div>
            )}
          </div>
        )}

        {/* SUB-TAB 3: REQUEST SHIFT / LEAVE (Wired to real Supabase w208_requests) */}
        {activeSubTab === 'requests' && (
          <div className="space-y-6 max-w-4xl mx-auto">
            {/* Incoming Duty Exchange / Shift Swap Requests for 2nd Party Acceptance */}
            {incomingSwapRequests.length > 0 && (
              <div className="bg-white p-6 rounded-3xl border-2 border-indigo-200 shadow-sm space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
                  <div className="flex items-start gap-3">
                    <div className="p-2.5 bg-indigo-600 text-white rounded-2xl shrink-0">
                      <ArrowLeftRight size={18} />
                    </div>
                    <div>
                      <h3 className="text-base font-black text-slate-900">
                        Incoming Duty Exchange / Shift Swap Requests
                      </h3>
                      <p className="text-xs text-slate-500 mt-0.5">
                        A colleague has requested to exchange shifts with you. Accept or decline below — once both parties accept, the request goes to Admin for final approval.
                      </p>
                    </div>
                  </div>
                  {pendingIncomingSwaps.length > 0 && (
                    <span className="px-3 py-1 bg-amber-100 text-amber-900 border border-amber-300 rounded-xl text-xs font-black uppercase">
                      {pendingIncomingSwaps.length} Action Required
                    </span>
                  )}
                </div>

                {incomingSwapFeedback && (
                  <div
                    role={incomingSwapFeedback.type === 'error' ? 'alert' : 'status'}
                    className={`p-3.5 rounded-2xl text-xs font-bold flex items-center gap-2 border ${
                      incomingSwapFeedback.type === 'success'
                        ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                        : 'bg-rose-50 border-rose-200 text-rose-700'
                    }`}
                  >
                    {incomingSwapFeedback.type === 'success' ? (
                      <CheckCircle2 size={16} className="text-emerald-600 shrink-0" />
                    ) : (
                      <AlertCircle size={16} className="text-rose-600 shrink-0" />
                    )}
                    <span>{incomingSwapFeedback.text}</span>
                  </div>
                )}

                <div className="space-y-3">
                  {incomingSwapRequests.map(swap => {
                    const isPendingMyAction = swap.adminStatus === 'Pending' && swap.peerStatus === 'pending';
                    const isBusy = respondingSwapId === swap.id;
                    return (
                      <div
                        key={swap.id}
                        className={`p-4 rounded-2xl border flex flex-col sm:flex-row sm:items-center justify-between gap-4 ${
                          isPendingMyAction
                            ? 'bg-indigo-50/50 border-indigo-200'
                            : 'bg-slate-50/70 border-slate-200'
                        }`}
                      >
                        <div className="space-y-1.5 min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-xs font-black text-slate-900">
                              From: {swap.ownerName}
                            </span>
                            <span className="px-2 py-0.5 rounded-md bg-white border border-slate-200 text-[11px] font-bold text-indigo-800 font-mono">
                              {swap.dutyDate}
                              {swap.myShift ? ` (${swap.myShift})` : ''} ⇄ {swap.targetDate}
                              {swap.targetShift ? ` (${swap.targetShift})` : ''}
                            </span>
                          </div>
                          {swap.note && (
                            <p className="text-xs text-slate-600 font-medium break-words">
                              Note: {swap.note}
                            </p>
                          )}
                          <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                            <span className="px-2 py-0.5 rounded-md bg-emerald-50 border border-emerald-200 text-emerald-800 font-bold">
                              1st Party ({swap.ownerName}): Accepted
                            </span>
                            {swap.peerStatus === 'accepted' ? (
                              <span className="px-2 py-0.5 rounded-md bg-emerald-100 border border-emerald-300 text-emerald-900 font-bold">
                                2nd Party (You): Accepted
                              </span>
                            ) : swap.peerStatus === 'declined' ? (
                              <span className="px-2 py-0.5 rounded-md bg-rose-50 border border-rose-200 text-rose-800 font-bold">
                                2nd Party (You): Declined
                              </span>
                            ) : (
                              <span className="px-2 py-0.5 rounded-md bg-amber-100 border border-amber-300 text-amber-900 font-bold">
                                2nd Party (You): Pending Acceptance
                              </span>
                            )}
                          </div>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          {isPendingMyAction ? (
                            <>
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => void handleRespondIncomingSwap(swap, 'accept')}
                                className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white rounded-xl text-xs font-black uppercase tracking-wider transition flex items-center gap-1.5 cursor-pointer"
                              >
                                <CheckCircle2 size={14} />
                                {isBusy ? 'Saving…' : 'Accept Swap'}
                              </button>
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => void handleRespondIncomingSwap(swap, 'decline')}
                                className="px-3.5 py-2 bg-white hover:bg-rose-50 disabled:opacity-50 text-rose-700 border border-rose-200 rounded-xl text-xs font-black uppercase tracking-wider transition cursor-pointer"
                              >
                                Decline
                              </button>
                            </>
                          ) : (
                            <span
                              className={`px-3 py-1 rounded-full text-[10px] font-black uppercase border ${
                                swap.adminStatus === 'Approved'
                                  ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                                  : swap.adminStatus === 'Declined' || swap.peerStatus === 'declined'
                                  ? 'bg-rose-50 text-rose-700 border-rose-200'
                                  : 'bg-indigo-50 text-indigo-800 border-indigo-200'
                              }`}
                            >
                              {swap.adminStatus === 'Approved'
                                ? 'Approved by Admin'
                                : swap.peerStatus === 'declined'
                                ? 'Declined by You'
                                : swap.adminStatus === 'Declined'
                                ? 'Declined by Admin'
                                : 'Both Accepted · Awaiting Admin'}
                            </span>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Request Mode Switcher */}
            <div className="flex flex-col sm:flex-row items-center justify-between gap-4 bg-white p-4 rounded-2xl border border-slate-200 shadow-sm">
              <div className="flex items-center gap-2">
                <Send size={17} className="text-indigo-600" />
                <span className="text-xs font-black uppercase text-slate-800 tracking-wider">Request Period:</span>
              </div>

              <div className="flex flex-wrap bg-slate-100 p-1 rounded-2xl border border-slate-200 w-full sm:w-auto gap-1">
                <button
                  type="button"
                  onClick={() => {
                    setRequestMode('next_month');
                    setActivePopupDate(null);
                    setActiveSwapModalDate(null);
                    setRequestFeedback(null);
                  }}
                  className={`flex-1 sm:flex-initial px-4 py-2 rounded-xl text-xs font-black transition-all flex items-center justify-center gap-1.5 cursor-pointer ${
                    requestMode === 'next_month'
                      ? 'bg-indigo-600 text-white shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <Sparkles size={13} className={requestMode === 'next_month' ? 'text-amber-300' : 'text-amber-500'} />
                  {nextUnreleasedKey === nextKey
                    ? `Next Month (${nextUnreleasedPeriod.month} ${nextUnreleasedPeriod.year})`
                    : `Next Unreleased (${nextUnreleasedPeriod.month} ${nextUnreleasedPeriod.year})`}
                </button>

                {isNextPublished && (
                  <button
                    type="button"
                    onClick={() => {
                      setRequestMode('next_released_month');
                      setActivePopupDate(null);
                      setActiveSwapModalDate(null);
                      setRequestFeedback(null);
                    }}
                    className={`flex-1 sm:flex-initial px-4 py-2 rounded-xl text-xs font-black transition-all flex items-center justify-center gap-1.5 cursor-pointer ${
                      requestMode === 'next_released_month'
                        ? 'bg-indigo-600 text-white shadow-sm'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <RefreshCw size={13} />
                    Next Released ({nextPeriod.month} {nextPeriod.year})
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => {
                    setRequestMode('current_month');
                    setActivePopupDate(null);
                    setActiveSwapModalDate(null);
                    setRequestFeedback(null);
                  }}
                  className={`flex-1 sm:flex-initial px-4 py-2 rounded-xl text-xs font-black transition-all flex items-center justify-center gap-1.5 cursor-pointer ${
                    requestMode === 'current_month'
                      ? 'bg-indigo-600 text-white shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <Clock size={13} />
                  Current Month ({currPeriod.month} {currPeriod.year})
                </button>
              </div>
            </div>

            {/* Request Submission Card */}
            <div className="bg-white p-6 sm:p-8 rounded-3xl border border-slate-200 shadow-sm space-y-6">
              <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 border-b border-slate-100 pb-5">
                <div>
                  <span className="text-[10px] font-black uppercase tracking-widest text-indigo-600 bg-indigo-50 px-2.5 py-1 rounded-full border border-indigo-100">
                    {isPopupCalendarMode ? 'Staff Rota Request Portal' : 'Duty Exchange / Shift Swap Only'}
                  </span>
                  <h3 className="text-xl font-black text-slate-900 mt-2 flex items-center gap-2">
                    <Send size={20} className="text-indigo-600" />
                    {isPopupCalendarMode
                      ? 'Submit Shift, Off-Day or Leave Request'
                      : 'Submit Duty Exchange / Shift Swap Request'}
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    {isPopupCalendarMode
                      ? `Click any date in ${requestTargetPeriod.month} ${requestTargetPeriod.year} (next unreleased month) to choose a duty code (W, 1, 2, 3, Clear). Requests are entered automatically into the Rota Grid (no admin approval needed).`
                      : `Only Duty Exchange / Shift Swap requests are allowed for ${requestTargetPeriod.month} ${requestTargetPeriod.year} (${
                          isNextReleasedMode ? 'released next month' : 'current ongoing month'
                        }). Click a date to select a colleague and exchange date — both parties must accept before Admin approves.`}
                  </p>
                  {isPopupCalendarMode && nextUnreleasedKey !== nextKey && (
                    <p className="text-[11px] font-bold text-amber-700 mt-1">
                      {nextPeriod.month} {nextPeriod.year} is already released (Duty Exchange / Shift Swap only) — showing next unreleased month ({nextUnreleasedPeriod.month} {nextUnreleasedPeriod.year}) for advance duty requests.
                    </p>
                  )}
                  {isPopupCalendarMode && nextUnreleasedDeadlineDate && (
                    <div
                      className={`mt-2.5 inline-flex flex-wrap items-center gap-1.5 text-xs font-semibold px-3 py-1.5 rounded-xl border ${
                        isNextUnreleasedDeadlinePassed
                          ? 'bg-rose-50 border-rose-200 text-rose-800'
                          : daysLeftNextUnreleasedDeadline !== null && daysLeftNextUnreleasedDeadline <= 2
                          ? 'bg-amber-50 border-amber-200 text-amber-900'
                          : 'bg-slate-50 border-slate-200 text-slate-700'
                      }`}
                    >
                      {isNextUnreleasedDeadlinePassed ? (
                        <>
                          <Lock size={13} className="shrink-0" />
                          <span>
                            Requests closed on {formatFriendlyDeadlineDate(nextUnreleasedDeadlineDate)} · Contact your Ward Supervisor for exceptions
                          </span>
                        </>
                      ) : (
                        <>
                          <Clock size={13} className="shrink-0" />
                          <span className="tabular-nums">
                            Submission deadline: {formatFriendlyDeadlineDate(nextUnreleasedDeadlineDate)}
                            {daysLeftNextUnreleasedDeadline === 0
                              ? ' · Closes today'
                              : daysLeftNextUnreleasedDeadline !== null
                              ? ` · ${daysLeftNextUnreleasedDeadline} ${daysLeftNextUnreleasedDeadline === 1 ? 'day' : 'days'} left`
                              : ''}
                          </span>
                        </>
                      )}
                    </div>
                  )}
                </div>

                <div className="bg-indigo-50 px-4 py-2 rounded-2xl border border-indigo-100 text-xs font-black text-indigo-950 shrink-0">
                  {isPopupCalendarMode && isNextUnreleasedDeadlinePassed
                    ? 'Submissions Closed'
                    : activeSelectedDateCount > 0
                    ? `${activeSelectedDateCount} Ready to Submit`
                    : submittedRequestsForTargetMonthCount > 0 && isPopupCalendarMode
                    ? `${submittedRequestsForTargetMonthCount} Submitted on Calendar`
                    : 'Select dates below'}
                </div>
              </div>

              <form onSubmit={handleSubmitRequests} className="space-y-6">
                {/* Calendar Date Picker */}
                <div className="space-y-3">
                  <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-2">
                    <label className="block text-xs font-black text-slate-700 uppercase tracking-wider">
                      Click Dates in {requestTargetPeriod.month} {requestTargetPeriod.year}
                    </label>
                    <div className="flex items-center gap-2">
                      {isPopupCalendarMode && (
                        <button
                          type="button"
                          disabled={isNextUnreleasedDeadlinePassed}
                          onClick={() => {
                            if (isNextUnreleasedDeadlinePassed) return;
                            setActivePopupDate(null);
                            setNextMonthDateCodes(prev => {
                              const next = { ...prev };
                              for (let d = 1; d <= requestTargetPeriod.daysInMonth; d++) {
                                const dow = new Date(requestTargetPeriod.year, requestTargetPeriod.monthIdx, d).getDay();
                                if (dow === 5 || dow === 6) {
                                  next[`${requestTargetPrefix}${String(d).padStart(2, '0')}`] = 'W';
                                }
                              }
                              return next;
                            });
                          }}
                          className="px-2.5 py-1 bg-amber-50 hover:bg-amber-100 disabled:opacity-40 disabled:cursor-not-allowed text-amber-800 border border-amber-200 rounded-lg text-[11px] font-bold transition cursor-pointer"
                        >
                          + Select Weekends (Fri/Sat)
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={isPopupCalendarMode && isNextUnreleasedDeadlinePassed}
                        onClick={() => {
                          if (isPopupCalendarMode && isNextUnreleasedDeadlinePassed) return;
                          setActivePopupDate(null);
                          setActiveSwapModalDate(null);
                          if (isPopupCalendarMode) {
                            setNextMonthDateCodes({});
                          } else {
                            setSwapDateSelections(prev => {
                              const next = { ...prev };
                              Object.keys(next).forEach(k => {
                                if (k.startsWith(requestTargetPrefix)) delete next[k];
                              });
                              return next;
                            });
                          }
                        }}
                        className="px-2.5 py-1 bg-slate-100 hover:bg-slate-200 disabled:opacity-40 disabled:cursor-not-allowed text-slate-600 rounded-lg text-[11px] font-bold transition cursor-pointer"
                      >
                        Clear All
                      </button>
                    </div>
                  </div>

                  {activePopupDate && (
                    <div
                      className="fixed inset-0 z-30 bg-transparent"
                      onClick={() => setActivePopupDate(null)}
                      aria-hidden="true"
                    />
                  )}

                  <div className="p-4 bg-slate-50 border border-slate-200 rounded-2xl space-y-3">
                    <div className="grid grid-cols-7 gap-1 sm:gap-2 text-center text-[10px] font-black uppercase text-slate-400 border-b border-slate-200/80 pb-2">
                      <span>Sun</span>
                      <span>Mon</span>
                      <span>Tue</span>
                      <span>Wed</span>
                      <span>Thu</span>
                      <span className="text-amber-600">Fri</span>
                      <span className="text-amber-600">Sat</span>
                    </div>

                    <div className="grid grid-cols-7 gap-1 sm:gap-2">
                      {Array.from({ length: requestTargetPeriod.startDayOfWeek }, (_, i) => (
                        <div key={`pad-${i}`} className="h-14 opacity-0 pointer-events-none" />
                      ))}
                      {Array.from({ length: requestTargetPeriod.daysInMonth }, (_, i) => {
                        const d = i + 1;
                        const dayKey = String(d).padStart(2, '0');
                        const dateStr = `${requestTargetPrefix}${dayKey}`;
                        const dow = new Date(requestTargetPeriod.year, requestTargetPeriod.monthIdx, d).getDay();
                        const isWeekend = dow === 5 || dow === 6;

                        const draftCode = isPopupCalendarMode ? nextMonthDateCodes[dateStr] : undefined;
                        const draftMeta = draftCode ? DUTY_CODE_POPUP_MAP[draftCode] : null;
                        const swapSelection = !isPopupCalendarMode ? swapDateSelections[dateStr] : undefined;
                        const existingRequest = visibleMyRequests.find(r => r.duty_date === dateStr);
                        const existingCode = existingRequest ? extractDutyCodeFromRequest(existingRequest.request) : null;
                        const existingMeta = existingCode ? DUTY_CODE_POPUP_MAP[existingCode] : null;
                        const assignedShiftCode = !isPopupCalendarMode ? requestTargetStaffDays[dayKey] || '' : '';

                        const isSelected = isPopupCalendarMode ? Boolean(draftCode) : Boolean(swapSelection);
                        const isPopupOpen = isPopupCalendarMode && activePopupDate === dateStr;
                        const isFirstRow = requestTargetPeriod.startDayOfWeek + i < 7;
                        const horizPosClass =
                          dow <= 1 ? 'left-0' : dow >= 5 ? 'right-0' : 'left-1/2 -translate-x-1/2';
                        const vertPosClass = isFirstRow ? 'top-full mt-2' : 'bottom-full mb-2';
                        const swapColleagueShort = swapSelection
                          ? swapSelection.targetStaffName.split(/\s+/)[0]
                          : '';
                        const swapTargetDay =
                          swapSelection && swapSelection.targetDate !== dateStr
                            ? Number(swapSelection.targetDate.slice(-2))
                            : null;

                        return (
                          <div key={dateStr} className={`relative ${isPopupOpen ? 'z-40' : ''}`}>
                            <button
                              type="button"
                              disabled={isPopupCalendarMode && isNextUnreleasedDeadlinePassed}
                              onClick={() => {
                                if (isPopupCalendarMode) {
                                  if (isNextUnreleasedDeadlinePassed) return;
                                  setActivePopupDate(prev => (prev === dateStr ? null : dateStr));
                                } else {
                                  handleOpenSwapModal(dateStr);
                                }
                              }}
                              className={`w-full p-1 sm:p-2 rounded-xl border text-left transition-all flex flex-col justify-between min-h-[56px] sm:h-16 overflow-hidden ${
                                isPopupCalendarMode && isNextUnreleasedDeadlinePassed
                                  ? 'opacity-70 cursor-not-allowed'
                                  : 'cursor-pointer'
                              } ${
                                isPopupCalendarMode
                                  ? draftMeta
                                    ? `${draftMeta.cellClass} shadow-sm`
                                    : isPopupOpen
                                    ? 'bg-indigo-50 border-indigo-500 ring-2 ring-indigo-300 text-slate-900 shadow-sm'
                                    : existingRequest
                                    ? 'bg-white border-indigo-200 hover:border-indigo-400 text-slate-800 shadow-2xs'
                                    : isWeekend
                                    ? 'bg-amber-50/70 border-amber-200 hover:border-indigo-400 text-slate-800'
                                    : 'bg-white border-slate-200 hover:border-indigo-300 text-slate-800'
                                  : isSelected
                                  ? 'bg-indigo-600 text-white border-indigo-700 shadow-md ring-2 ring-indigo-400'
                                  : isWeekend
                                  ? 'bg-amber-50/70 border-amber-200 hover:border-indigo-400 text-slate-800'
                                  : 'bg-white border-slate-200 hover:border-indigo-300 text-slate-800'
                              }`}
                            >
                              <div className="flex justify-between items-center w-full gap-1">
                                <span
                                  className={`text-xs font-black tabular-nums ${
                                    !isPopupCalendarMode && isSelected ? 'text-white' : 'text-slate-800'
                                  }`}
                                >
                                  {d}
                                </span>
                                {isPopupCalendarMode && draftMeta ? (
                                  <span
                                    className={`inline-flex items-center justify-center min-w-[22px] h-5 px-1.5 rounded-md text-[11px] font-black leading-none shadow-xs ${draftMeta.badgeClass}`}
                                  >
                                    {draftMeta.code}
                                  </span>
                                ) : isPopupCalendarMode && existingMeta ? (
                                  <span
                                    className={`inline-flex items-center justify-center min-w-[22px] h-5 px-1.5 rounded-md text-[11px] font-black leading-none ${existingMeta.submittedBadgeClass}`}
                                  >
                                    {existingMeta.code}
                                  </span>
                                ) : !isPopupCalendarMode && isSelected ? (
                                  <ArrowLeftRight size={12} className="text-amber-300 shrink-0" />
                                ) : !isPopupCalendarMode && assignedShiftCode ? (
                                  <span className="inline-flex items-center justify-center min-w-[20px] h-5 px-1 rounded-md text-[10px] font-black leading-none bg-slate-100 text-slate-700 border border-slate-200">
                                    {assignedShiftCode}
                                  </span>
                                ) : null}
                              </div>

                              <div className="flex items-center justify-between gap-1 w-full">
                                {isPopupCalendarMode && draftMeta ? (
                                  <span className="text-[9px] font-extrabold uppercase tracking-tight opacity-80 truncate">
                                    {draftMeta.shortName}
                                  </span>
                                ) : !isPopupCalendarMode && swapSelection ? (
                                  <span className="text-[9px] font-black tracking-tight text-indigo-100 truncate">
                                    ⇄ {swapColleagueShort}
                                    {swapTargetDay ? ` · ${swapTargetDay}` : ''}
                                  </span>
                                ) : existingRequest ? (
                                  <span
                                    className={`text-[8px] font-black uppercase px-1.5 py-0.5 rounded truncate ${
                                      !isPopupCalendarMode && isSelected
                                        ? 'bg-indigo-800 text-amber-200'
                                        : (isPopupCalendarMode && existingCode && existingRequest.status !== 'Declined') ||
                                          existingRequest.status === 'Approved'
                                        ? 'bg-emerald-100 text-emerald-800'
                                        : existingRequest.status === 'Declined'
                                        ? 'bg-rose-100 text-rose-700'
                                        : 'bg-amber-100 text-amber-800'
                                    }`}
                                  >
                                    {isPopupCalendarMode && existingCode && existingRequest.status !== 'Declined'
                                      ? 'In Rota'
                                      : existingRequest.status}
                                  </span>
                                ) : null}
                              </div>
                            </button>

                            {isPopupOpen && (
                              <div
                                role="dialog"
                                aria-label={`Select duty code for ${requestTargetPeriod.month} ${d}`}
                                onClick={ev => ev.stopPropagation()}
                                className={`absolute ${vertPosClass} ${horizPosClass} z-50 w-60 bg-white border border-slate-200 rounded-2xl shadow-xl shadow-slate-900/15 p-3 space-y-2.5`}
                              >
                                <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-2">
                                  <div>
                                    <div className="text-[11px] font-black text-slate-900 leading-tight">
                                      {requestTargetPeriod.month.slice(0, 3)} {d} · {SHORT_WEEKDAYS[dow]}
                                    </div>
                                    <div className="text-[10px] font-bold text-slate-400">
                                      Select Duty Code
                                    </div>
                                  </div>
                                  <button
                                    type="button"
                                    onClick={() => setActivePopupDate(null)}
                                    className="p-1 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition cursor-pointer"
                                    aria-label="Close duty code selector"
                                  >
                                    <X size={14} />
                                  </button>
                                </div>

                                <div className="grid grid-cols-4 gap-1.5">
                                  {DUTY_CODE_POPUP_OPTIONS.map(opt => {
                                    const isCurrentCode = draftCode === opt.code;
                                    return (
                                      <button
                                        key={opt.code}
                                        type="button"
                                        onClick={() => handleSelectDutyCode(dateStr, opt.code)}
                                        className={`flex flex-col items-center justify-center py-2 px-1 rounded-xl border transition-all cursor-pointer ${
                                          isCurrentCode ? opt.activeButtonClass : opt.buttonClass
                                        }`}
                                      >
                                        <span className="text-sm font-black leading-none">{opt.code}</span>
                                        <span className="text-[9px] font-bold mt-1 opacity-85 leading-none">
                                          {opt.shortName}
                                        </span>
                                      </button>
                                    );
                                  })}

                                  <button
                                    type="button"
                                    onClick={() => handleClearDutyCode(dateStr)}
                                    className="col-span-4 flex items-center justify-center gap-1.5 py-2 px-2 rounded-xl border bg-slate-100 hover:bg-rose-600 text-slate-700 hover:text-white border-slate-200 hover:border-rose-600 transition-all cursor-pointer"
                                  >
                                    <span className="text-xs font-black leading-none">Clear</span>
                                    <span className="text-[10px] font-bold opacity-80 leading-none">Remove Selection</span>
                                  </button>
                                </div>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </div>

                {/* Shift Type (or Selected Duty Codes Summary for next unreleased month) & Note */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  {isPopupCalendarMode ? (
                    <div>
                      <label className="block text-xs font-black text-slate-700 uppercase mb-1.5">
                        Selected Duty Codes to Submit (W, 1, 2, 3)
                      </label>
                      <div className="min-h-[46px] p-2.5 bg-slate-50 border border-slate-200 rounded-2xl flex flex-wrap items-center gap-1.5">
                        {selectedNextMonthEntries.length === 0 ? (
                          <span className="text-xs font-medium text-slate-400 px-1">
                            Click any date above to select W (Off), 1 (Morning), 2 (Evening), or 3 (Night)
                          </span>
                        ) : (
                          selectedNextMonthEntries.map(([dateStr, code]) => {
                            const dayNum = Number(dateStr.split('-')[2]);
                            const meta = DUTY_CODE_POPUP_MAP[code];
                            return (
                              <span
                                key={dateStr}
                                className="inline-flex items-center gap-1.5 pl-2 pr-1 py-1 bg-white border border-slate-200 rounded-xl text-[11px] font-bold text-slate-800 shadow-2xs"
                              >
                                <span className="tabular-nums">
                                  {requestTargetPeriod.month.slice(0, 3)} {dayNum}
                                </span>
                                <span className={`px-1.5 py-0.5 rounded-md text-[10px] font-black leading-none ${meta.badgeClass}`}>
                                  {code}
                                </span>
                                <button
                                  type="button"
                                  onClick={() => handleClearDutyCode(dateStr)}
                                  className="p-0.5 rounded-md text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition cursor-pointer"
                                  aria-label={`Remove ${dateStr}`}
                                >
                                  <X size={11} />
                                </button>
                              </span>
                            );
                          })
                        )}
                      </div>
                    </div>
                  ) : (
                    <div className="space-y-2">
                      <label className="block text-xs font-black text-slate-700 uppercase">
                        Selected Duty Exchange / Shift Swaps
                      </label>
                      <div className="min-h-[46px] p-2.5 bg-indigo-50/50 border border-indigo-200 rounded-2xl space-y-2">
                        <div className="flex items-center justify-between gap-2 px-1">
                          <span className="text-xs font-black text-indigo-950 flex items-center gap-1.5">
                            <ArrowLeftRight size={13} className="text-indigo-600" />
                            Duty Exchange / Shift Swap
                          </span>
                          <span className="px-2 py-0.5 rounded-full bg-indigo-100 text-indigo-700 text-[10px] font-extrabold uppercase">
                            Only Option
                          </span>
                        </div>

                        {selectedSwapEntries.length === 0 ? (
                          <p className="text-[11px] font-medium text-slate-500 px-1">
                            Click any date on the calendar above to choose a staff member and exchange date.
                          </p>
                        ) : (
                          <div className="flex flex-wrap gap-1.5 pt-0.5">
                            {selectedSwapEntries.map(([dateStr, sel]) => {
                              const myDayNum = Number(dateStr.slice(-2));
                              const targetDayNum = Number(sel.targetDate.slice(-2));
                              return (
                                <span
                                  key={dateStr}
                                  className="inline-flex items-center gap-1.5 pl-2.5 pr-1 py-1 bg-white border border-indigo-200 rounded-xl text-[11px] font-bold text-slate-800 shadow-2xs"
                                >
                                  <button
                                    type="button"
                                    onClick={() => handleOpenSwapModal(dateStr)}
                                    className="inline-flex items-center gap-1 hover:text-indigo-700 cursor-pointer"
                                    title="Edit swap selection"
                                  >
                                    <span className="tabular-nums font-black text-indigo-700">
                                      {requestTargetPeriod.month.slice(0, 3)} {myDayNum}
                                      {sel.myShift ? ` (${sel.myShift})` : ''}
                                    </span>
                                    <span className="text-slate-400">⇄</span>
                                    <span className="truncate max-w-[140px]">{sel.targetStaffName}</span>
                                    <span className="tabular-nums text-slate-500">
                                      ({requestTargetPeriod.month.slice(0, 3)} {targetDayNum}
                                      {sel.targetShift ? ` · ${sel.targetShift}` : ''})
                                    </span>
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleClearSwapSelection(dateStr)}
                                    className="p-0.5 rounded-md text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition cursor-pointer"
                                    aria-label={`Remove swap on ${dateStr}`}
                                  >
                                    <X size={11} />
                                  </button>
                                </span>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    </div>
                  )}

                  <div>
                    <label className="block text-xs font-black text-slate-700 uppercase mb-1.5">
                      {isPopupCalendarMode
                        ? 'Note / Reason (no patient details)'
                        : 'Swap Colleague & Reason (no patient details)'}
                    </label>
                    <input
                      type="text"
                      maxLength={320}
                      disabled={isPopupCalendarMode && isNextUnreleasedDeadlinePassed}
                      value={requestNote}
                      onChange={e => setRequestNote(e.target.value)}
                      placeholder={
                        isPopupCalendarMode && isNextUnreleasedDeadlinePassed
                          ? `Submissions closed after ${formatFriendlyDeadlineDate(nextUnreleasedDeadlineDate)}`
                          : isPopupCalendarMode
                          ? 'e.g. Family commitment / Requested shift preference...'
                          : 'e.g. Swap with [Colleague Name] — my Evening (2) for Morning (1)...'
                      }
                      className="w-full p-3 bg-slate-50 border border-slate-200 rounded-2xl text-xs font-medium text-slate-800 outline-none focus:ring-2 focus:ring-indigo-500 disabled:opacity-50"
                    />
                  </div>
                </div>

                {requestFeedback && (
                  <div
                    role={requestFeedback.type === 'error' ? 'alert' : 'status'}
                    className={`p-4 rounded-2xl text-xs font-bold flex items-center gap-2 border ${
                      requestFeedback.type === 'success'
                        ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                        : 'bg-rose-50 border-rose-200 text-rose-700'
                    }`}
                  >
                    {requestFeedback.type === 'success' ? (
                      <CheckCircle2 size={17} className="text-emerald-600 shrink-0" />
                    ) : (
                      <AlertCircle size={17} className="text-rose-600 shrink-0" />
                    )}
                    <span>{requestFeedback.text}</span>
                  </div>
                )}

                <button
                  type="submit"
                  disabled={submittingRequest || (isPopupCalendarMode && isNextUnreleasedDeadlinePassed)}
                  className="w-full py-3.5 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 disabled:cursor-not-allowed text-white rounded-2xl font-black text-xs uppercase tracking-wider transition-all shadow-lg shadow-indigo-600/20 flex items-center justify-center gap-2 cursor-pointer"
                >
                  {isPopupCalendarMode && isNextUnreleasedDeadlinePassed ? <Lock size={15} /> : <Send size={15} />}
                  {submittingRequest
                    ? 'Submitting Request…'
                    : isPopupCalendarMode && isNextUnreleasedDeadlinePassed
                    ? `Duty Requests Closed (Deadline ${formatFriendlyDeadlineDate(nextUnreleasedDeadlineDate)})`
                    : isPopupCalendarMode
                    ? `Submit Request for ${requestTargetPeriod.month} ${requestTargetPeriod.year} (${activeSelectedDateCount} Date${activeSelectedDateCount === 1 ? '' : 's'})`
                    : `Submit Duty Exchange / Shift Swap for ${requestTargetPeriod.month} ${requestTargetPeriod.year} (${activeSelectedDateCount} Date${activeSelectedDateCount === 1 ? '' : 's'})`}
                </button>
              </form>
            </div>

            {/* Submitted Requests History Table */}
            <div className="bg-white p-6 rounded-3xl border border-slate-200 shadow-sm space-y-4">
              <div className="flex flex-wrap justify-between items-center gap-2">
                <div>
                  <h4 className="text-sm font-black text-slate-800">My Submitted Duty Requests</h4>
                  <p className="text-xs text-slate-500">
                    Next-month unreleased duty codes (W, 1, 2, 3) enter the Rota Grid automatically; Duty Exchange / Shift Swap requests require 2nd-party acceptance first, then Admin approval.
                  </p>
                </div>
                <span className="px-3 py-1 bg-indigo-50 text-indigo-700 border border-indigo-100 rounded-xl text-xs font-black tabular-nums">
                  {visibleMyRequests.length} Request{visibleMyRequests.length === 1 ? '' : 's'}
                </span>
              </div>

              {visibleMyRequests.length === 0 ? (
                <div className="p-8 text-center text-slate-400 text-xs bg-slate-50 rounded-2xl border border-dashed border-slate-200">
                  No shift or swap requests submitted yet. Select dates above to send a request.
                </div>
              ) : (
                <div className="overflow-x-auto border border-slate-200 rounded-2xl">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-50 text-slate-500 font-black uppercase text-[10px] border-b border-slate-200">
                      <tr>
                        <th className="py-3 px-4">Duty Date</th>
                        <th className="py-3 px-4">Request Details</th>
                        <th className="py-3 px-4 text-right">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {visibleMyRequests.map(req => {
                        const reqMonthKey = typeof req.duty_date === 'string' ? req.duty_date.slice(0, 7) : '';
                        const isSwap = isDutySwapRequestText(req.request);
                        const swapMeta = isSwap ? sharedSwapById.get(req.id) : undefined;
                        const isAutoEnteredNextMonth = Boolean(
                          !isSwap &&
                            req.status !== 'Declined' &&
                            reqMonthKey &&
                            reqMonthKey > currKey &&
                            !rostersByMonth[reqMonthKey] &&
                            extractDutyCodeFromRequest(req.request)
                        );
                        let displayStatus = isAutoEnteredNextMonth ? 'Auto-Entered' : req.status;
                        let badgeStyle =
                          isAutoEnteredNextMonth || req.status === 'Approved'
                            ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                            : req.status === 'Declined'
                            ? 'bg-rose-50 text-rose-700 border-rose-200'
                            : 'bg-amber-50 text-amber-800 border-amber-200';

                        if (isSwap) {
                          if (req.status === 'Approved') {
                            displayStatus = 'Approved by Admin';
                            badgeStyle = 'bg-emerald-50 text-emerald-700 border-emerald-200';
                          } else if (swapMeta?.peerStatus === 'declined') {
                            displayStatus = 'Declined by 2nd Party';
                            badgeStyle = 'bg-rose-50 text-rose-700 border-rose-200';
                          } else if (req.status === 'Declined') {
                            displayStatus = 'Declined by Admin';
                            badgeStyle = 'bg-rose-50 text-rose-700 border-rose-200';
                          } else if (swapMeta?.peerStatus === 'accepted') {
                            displayStatus = 'Both Accepted · Awaiting Admin';
                            badgeStyle = 'bg-indigo-50 text-indigo-800 border-indigo-200';
                          } else {
                            displayStatus = 'Waiting for 2nd Party';
                            badgeStyle = 'bg-amber-50 text-amber-800 border-amber-200';
                          }
                        }

                        return (
                          <tr key={req.id} className="hover:bg-slate-50">
                            <td className="py-3 px-4 font-bold text-slate-800 font-mono whitespace-nowrap">
                              {req.duty_date}
                            </td>
                            <td className="py-3 px-4 text-slate-700 font-medium break-words">{req.request}</td>
                            <td className="py-3 px-4 text-right whitespace-nowrap">
                              <span
                                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-black uppercase border ${badgeStyle}`}
                              >
                                {displayStatus}
                              </span>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        )}

        {/* SUB-TAB: ANNUAL LEAVE PLAN (AVAILABLE AFTER ADMIN APPROVAL & RELEASE) */}
        {activeSubTab === 'annual_leave' && (
          <AnnualLeavePlanView
            plan={releasedAnnualLeavePlan}
            canManage={false}
            currentStaffName={staffProfile.name}
            onPrint={() => {
              setPrintMode('annual_leave');
              setTimeout(() => window.print(), 60);
            }}
          />
        )}
      </main>

      {/* Duty Exchange / Shift Swap Selection Popup Modal */}
      {activeSwapModalDate && (() => {
        const myDayNum = Number(activeSwapModalDate.slice(-2));
        const myDow = new Date(requestTargetPeriod.year, requestTargetPeriod.monthIdx, myDayNum).getDay();
        const myShiftOnModalDate = requestTargetStaffDays[activeSwapModalDate.slice(-2)] || '';
        const targetDayKey = (swapDraftTargetDate || activeSwapModalDate).slice(-2);
        const targetDayNum = Number(targetDayKey);
        const colleagueShiftOnTargetDate = selectedSwapColleagueRow?.days?.[targetDayKey] || '';
        const hasExistingSwap = Boolean(swapDateSelections[activeSwapModalDate]);

        return (
          <div
            className="fixed inset-0 z-50 bg-slate-900/55 backdrop-blur-xs flex items-center justify-center p-4 no-print"
            onClick={() => setActiveSwapModalDate(null)}
          >
            <div
              role="dialog"
              aria-modal="true"
              aria-label="Select Staff and Date for Duty Exchange or Shift Swap"
              onClick={ev => ev.stopPropagation()}
              className="w-full max-w-lg bg-white rounded-3xl border border-slate-200 shadow-2xl overflow-hidden"
            >
              {/* Modal Header */}
              <div className="bg-gradient-to-r from-indigo-700 to-indigo-900 text-white px-6 py-4 flex items-start justify-between gap-3">
                <div>
                  <span className="inline-flex items-center gap-1.5 text-[10px] font-black uppercase tracking-widest text-indigo-200">
                    <ArrowLeftRight size={12} />
                    Duty Exchange / Shift Swap
                  </span>
                  <h4 className="text-base font-black mt-0.5">
                    Select Staff &amp; Date for Exchange / Swap
                  </h4>
                  <p className="text-xs text-indigo-100 mt-0.5">
                    Your Selected Date:{' '}
                    <strong className="text-white">
                      {SHORT_WEEKDAYS[myDow]}, {requestTargetPeriod.month} {myDayNum}, {requestTargetPeriod.year}
                    </strong>
                    {myShiftOnModalDate ? (
                      <span className="ml-2 inline-flex items-center px-2 py-0.5 rounded-md bg-white/15 border border-white/25 text-[11px] font-black text-amber-200">
                        Your Shift: {myShiftOnModalDate}
                      </span>
                    ) : null}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveSwapModalDate(null)}
                  className="p-1.5 rounded-xl bg-white/10 hover:bg-white/20 text-white transition cursor-pointer shrink-0"
                  aria-label="Close popup"
                >
                  <X size={16} />
                </button>
              </div>

              {/* Modal Body */}
              <form onSubmit={handleSaveSwapSelection} className="p-6 space-y-5">
                {/* Step 1: Select Staff Member */}
                <div className="space-y-2">
                  <label className="block text-xs font-black text-slate-700 uppercase tracking-wider">
                    1. Select Staff Member for Exchange / Swap
                  </label>

                  {availableSwapColleagues.length > 0 ? (
                    <div className="space-y-2">
                      <div className="relative">
                        <Search
                          size={14}
                          className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none"
                        />
                        <input
                          type="text"
                          value={swapStaffSearch}
                          onChange={e => setSwapStaffSearch(e.target.value)}
                          placeholder="Search colleague name..."
                          className="w-full pl-9 pr-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium text-slate-800 outline-none focus:ring-2 focus:ring-indigo-500"
                        />
                      </div>

                      <div className="max-h-48 overflow-y-auto border border-slate-200 rounded-2xl divide-y divide-slate-100 bg-white">
                        {filteredSwapColleagues.length === 0 ? (
                          <div className="p-4 text-center text-xs text-slate-400">
                            No staff member matches &ldquo;{swapStaffSearch}&rdquo;.
                          </div>
                        ) : (
                          filteredSwapColleagues.map(colleague => {
                            const isPicked = swapDraftStaffName === colleague.name;
                            const shiftOnTarget = colleague.days?.[targetDayKey] || '';
                            return (
                              <button
                                key={colleague.name}
                                type="button"
                                onClick={() => {
                                  setSwapDraftStaffName(colleague.name);
                                  setSwapModalError('');
                                }}
                                className={`w-full px-3.5 py-2.5 text-left flex items-center justify-between gap-2 transition cursor-pointer ${
                                  isPicked
                                    ? 'bg-indigo-600 text-white'
                                    : 'hover:bg-indigo-50/70 text-slate-800'
                                }`}
                              >
                                <div className="min-w-0">
                                  <div className="text-xs font-bold truncate">{colleague.name}</div>
                                  {colleague.jobTitle && (
                                    <div
                                      className={`text-[10px] truncate ${
                                        isPicked ? 'text-indigo-200' : 'text-slate-400'
                                      }`}
                                    >
                                      {colleague.jobTitle}
                                    </div>
                                  )}
                                </div>
                                <div className="flex items-center gap-2 shrink-0">
                                  {shiftOnTarget && (
                                    <span
                                      className={`px-2 py-0.5 rounded-md text-[10px] font-black ${
                                        isPicked
                                          ? 'bg-white/20 text-amber-200'
                                          : 'bg-slate-100 text-slate-700 border border-slate-200'
                                      }`}
                                    >
                                      Shift: {shiftOnTarget}
                                    </span>
                                  )}
                                  {isPicked && <CheckCircle2 size={14} className="text-amber-300" />}
                                </div>
                              </button>
                            );
                          })
                        )}
                      </div>
                    </div>
                  ) : (
                    <input
                      type="text"
                      value={swapDraftStaffName}
                      onChange={e => {
                        setSwapDraftStaffName(e.target.value);
                        setSwapModalError('');
                      }}
                      placeholder="Enter staff member full name..."
                      className="w-full p-3 bg-slate-50 border border-slate-200 rounded-2xl text-xs font-bold text-slate-800 outline-none focus:ring-2 focus:ring-indigo-500"
                    />
                  )}
                </div>

                {/* Step 2: Select Date for Exchange / Swap */}
                <div className="space-y-2">
                  <label className="block text-xs font-black text-slate-700 uppercase tracking-wider">
                    2. Select Date for Exchange / Swap ({requestTargetPeriod.month} {requestTargetPeriod.year})
                  </label>
                  <select
                    value={swapDraftTargetDate || activeSwapModalDate}
                    onChange={e => setSwapDraftTargetDate(e.target.value)}
                    className="w-full p-3 bg-slate-50 border border-slate-200 rounded-2xl text-xs font-bold text-slate-800 outline-none focus:ring-2 focus:ring-indigo-500 cursor-pointer"
                  >
                    {Array.from({ length: requestTargetPeriod.daysInMonth }, (_, idx) => {
                      const d = idx + 1;
                      const dKey = String(d).padStart(2, '0');
                      const dStr = `${requestTargetPrefix}${dKey}`;
                      const dDow = new Date(requestTargetPeriod.year, requestTargetPeriod.monthIdx, d).getDay();
                      const colShift = selectedSwapColleagueRow?.days?.[dKey] || '';
                      const sameTag = dStr === activeSwapModalDate ? ' (Same Date)' : '';
                      const shiftTag = colShift ? ` — Shift: [${colShift}]` : '';
                      return (
                        <option key={dStr} value={dStr}>
                          {requestTargetPeriod.month.slice(0, 3)} {dKey} ({SHORT_WEEKDAYS[dDow]})
                          {sameTag}
                          {shiftTag}
                        </option>
                      );
                    })}
                  </select>
                </div>

                {/* Live Exchange Preview */}
                {swapDraftStaffName.trim() && (
                  <div className="p-3.5 bg-indigo-50 border border-indigo-200 rounded-2xl text-xs text-indigo-950 flex flex-wrap items-center justify-between gap-2">
                    <div className="font-bold">
                      <span className="text-indigo-700 font-black">
                        My {requestTargetPeriod.month.slice(0, 3)} {myDayNum}
                        {myShiftOnModalDate ? ` [${myShiftOnModalDate}]` : ''}
                      </span>
                      <span className="mx-2 text-indigo-500 font-black">⇄</span>
                      <span className="font-black">{swapDraftStaffName.trim()}</span>
                      <span className="text-slate-600 ml-1">
                        · {requestTargetPeriod.month.slice(0, 3)} {targetDayNum}
                        {colleagueShiftOnTargetDate ? ` [${colleagueShiftOnTargetDate}]` : ''}
                      </span>
                    </div>
                  </div>
                )}

                {swapModalError && (
                  <div
                    role="alert"
                    className="p-3 bg-rose-50 border border-rose-200 text-rose-700 rounded-xl text-xs font-bold flex items-center gap-2"
                  >
                    <AlertCircle size={15} className="shrink-0" />
                    <span>{swapModalError}</span>
                  </div>
                )}

                {/* Modal Actions */}
                <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100">
                  <div>
                    {hasExistingSwap && (
                      <button
                        type="button"
                        onClick={() => handleClearSwapSelection(activeSwapModalDate)}
                        className="px-3.5 py-2.5 bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 rounded-xl text-xs font-black transition cursor-pointer"
                      >
                        Clear Date
                      </button>
                    )}
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setActiveSwapModalDate(null)}
                      className="px-4 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-black transition cursor-pointer"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      className="px-5 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-black uppercase tracking-wider shadow-md shadow-indigo-600/20 transition flex items-center gap-1.5 cursor-pointer"
                    >
                      <CheckCircle2 size={14} />
                      Confirm Swap Selection
                    </button>
                  </div>
                </div>
              </form>
            </div>
          </div>
        );
      })()}

      {/* Official License Card Modal */}
      {isLicenseCardModalOpen && (
        <StaffLicenseCardModal
          staff={staffProfile}
          isOpen={true}
          onClose={() => setIsLicenseCardModalOpen(false)}
          isReadOnly={true}
        />
      )}
    </div>
  );
};

export default StaffAccountDashboard;
