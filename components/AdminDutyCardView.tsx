import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowLeftRight,
  Calendar as CalendarIcon,
  CheckCircle2,
  Clock,
  Copy,
  CreditCard,
  Download,
  FileText,
  Printer,
  Search,
  Send,
  Share2,
  ShieldCheck,
  UserCheck,
  Users,
  X
} from 'lucide-react';
import { Assignment, RosterConfig, ShiftType, StaffMember, ThemeType, UserAccount } from '../types';
import { ALL_SUMMARY_SHIFT_CODES, MONTHS, THEME_SHIFT_STYLES } from '../constants';
import { CardLayout } from './StaffCardsView';
import { StaffLicenseCardModal } from './StaffLicenseCardModal';
import { isMsaMember, isWsMember } from '../utils/sequenceRules';
import { shareDutyCardAsImage } from '../utils/dutyCardImage';
import { namesMatch, type SharedSwapInboxItem } from '../lib/dutySwapUtils';

interface AdminSwapDraftSelection {
  targetStaffId: string;
  targetStaffName: string;
  targetDate: string;
  myShift: string;
  targetShift: string;
}

interface AdminDutyCardViewProps {
  currentUser: UserAccount;
  staff: StaffMember[];
  config: RosterConfig;
  assignments: Assignment[];
  appTheme: ThemeType;
  publishedMonths?: Record<string, string>;
  cloudSwapInbox?: SharedSwapInboxItem[];
  onSubmitAdminSwap?: (
    items: Array<{
      myDate: string;
      targetDate: string;
      targetStaffName: string;
      myShift?: string;
      targetShift?: string;
      fromStaffName: string;
      note?: string;
    }>
  ) => Promise<{ ok: boolean; count?: number; error?: string }>;
  onRespondIncomingAdminSwap?: (
    swap: SharedSwapInboxItem,
    decision: 'accept' | 'decline'
  ) => Promise<{ ok: boolean; message?: string; error?: string }>;
  onFinalizeAcceptedSwap?: (
    swap: SharedSwapInboxItem
  ) => Promise<{ ok: boolean; message?: string; error?: string }>;
}

const SHIFT_TIMINGS: Record<string, string> = {
  [ShiftType.Morning]: '07:00 – 15:00 (8 hrs)',
  [ShiftType.MorningSpecial]: '07:00 – 15:00 (Special)',
  [ShiftType.RequestedMorning]: '07:00 – 15:00 (Requested)',
  [ShiftType.Evening]: '15:00 – 23:00 (8 hrs)',
  [ShiftType.RequestedEvening]: '15:00 – 23:00 (Requested)',
  [ShiftType.Night]: '23:00 – 07:00 (8 hrs)',
  [ShiftType.RequestedNight]: '23:00 – 07:00 (Requested)',
  [ShiftType.Off]: 'Scheduled Off Day',
  [ShiftType.RequestedOff]: 'Requested Off Day',
  [ShiftType.Leave]: 'Approved Annual Leave',
  [ShiftType.OtherLeave]: 'Other Leave',
  [ShiftType.PublicHoliday]: 'Public Holiday',
  [ShiftType.CompensationLeave]: 'Compensation Leave',
  [ShiftType.MorningOnCall]: '07:00 – 15:00 (On-Call)',
  [ShiftType.EveningOnCall]: '15:00 – 23:00 (On-Call)',
  [ShiftType.NightOnCall]: '23:00 – 07:00 (On-Call)',
  [ShiftType.None]: 'Not Scheduled'
};

function normalizeMatchName(name?: string | null): string {
  return (name || '')
    .toLowerCase()
    .replace(/\((ws|ns|hn|sn|ha|msa)\)/gi, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

export const AdminDutyCardView: React.FC<AdminDutyCardViewProps> = ({
  currentUser,
  staff,
  config,
  assignments,
  appTheme,
  publishedMonths = {},
  cloudSwapInbox = [],
  onSubmitAdminSwap,
  onRespondIncomingAdminSwap,
  onFinalizeAcceptedSwap
}) => {
  const isNight = appTheme === 'Night';
  const shiftStyles = THEME_SHIFT_STYLES[appTheme] || THEME_SHIFT_STYLES.Professional;
  const storageKey = `w208_admin_duty_staff_${currentUser.id}`;

  // Auto-resolve which staff row belongs to the signed-in Admin / Supervisor
  const defaultMatchedStaffId = useMemo(() => {
    if (staff.length === 0) return '';

    try {
      const saved = localStorage.getItem(storageKey);
      if (saved && staff.some(s => s.id === saved)) return saved;
    } catch {
      // ignore storage restrictions
    }

    if (currentUser.staffMemberId && staff.some(s => s.id === currentUser.staffMemberId)) {
      return currentUser.staffMemberId;
    }

    const userEmail = (currentUser.email || '').trim().toLowerCase();
    if (userEmail) {
      const byEmail = staff.find(s => (s.email || '').trim().toLowerCase() === userEmail);
      if (byEmail) return byEmail.id;
    }

    const normUserName = normalizeMatchName(currentUser.name);
    if (normUserName) {
      const byName = staff.find(s => normalizeMatchName(s.name) === normUserName);
      if (byName) return byName.id;
    }

    const wsRow = staff.find(s => isWsMember(s));
    if (wsRow) return wsRow.id;

    return staff[0].id;
  }, [staff, currentUser, storageKey]);

  const [selectedStaffId, setSelectedStaffId] = useState<string>(defaultMatchedStaffId);

  useEffect(() => {
    if (!selectedStaffId || !staff.some(s => s.id === selectedStaffId)) {
      setSelectedStaffId(defaultMatchedStaffId);
    }
  }, [defaultMatchedStaffId, selectedStaffId, staff]);

  const handleSelectStaffId = (nextId: string) => {
    setSelectedStaffId(nextId);
    try {
      localStorage.setItem(storageKey, nextId);
    } catch {
      // ignore
    }
  };

  const selectedMember = useMemo(
    () => staff.find(s => s.id === selectedStaffId) || staff[0] || null,
    [staff, selectedStaffId]
  );

  // Operational 3-month slots (Previous, Current, Next) anchored on today + active config month if outside
  const periodOptions = useMemo(() => {
    const now = new Date();
    const makeSlot = (offset: -1 | 0 | 1) => {
      const d = new Date(now.getFullYear(), now.getMonth() + offset, 1);
      const year = d.getFullYear();
      const monthIdx = d.getMonth();
      const month = MONTHS[monthIdx];
      const key = `${year}-${String(monthIdx + 1).padStart(2, '0')}`;
      return {
        key,
        year,
        month,
        monthIdx,
        daysInMonth: new Date(year, monthIdx + 1, 0).getDate(),
        tag: offset === -1 ? 'Previous' : offset === 0 ? 'Current' : 'Next'
      };
    };

    const slots = [makeSlot(-1), makeSlot(0), makeSlot(1)];
    const cfgMonthIdx = Math.max(0, MONTHS.indexOf(config.month));
    const cfgKey = `${config.year}-${String(cfgMonthIdx + 1).padStart(2, '0')}`;
    if (!slots.some(s => s.key === cfgKey)) {
      slots.push({
        key: cfgKey,
        year: config.year,
        month: config.month,
        monthIdx: cfgMonthIdx,
        daysInMonth: new Date(config.year, cfgMonthIdx + 1, 0).getDate(),
        tag: 'Active Rota'
      });
    }
    return slots;
  }, [config.month, config.year]);

  const initialPeriodKey = useMemo(() => {
    const cfgMonthIdx = Math.max(0, MONTHS.indexOf(config.month));
    return `${config.year}-${String(cfgMonthIdx + 1).padStart(2, '0')}`;
  }, [config.month, config.year]);

  const [selectedPeriodKey, setSelectedPeriodKey] = useState<string>(initialPeriodKey);

  useEffect(() => {
    if (!periodOptions.some(p => p.key === selectedPeriodKey)) {
      setSelectedPeriodKey(initialPeriodKey);
    }
  }, [periodOptions, selectedPeriodKey, initialPeriodKey]);

  const activePeriod = useMemo(
    () => periodOptions.find(p => p.key === selectedPeriodKey) || periodOptions[1] || periodOptions[0],
    [periodOptions, selectedPeriodKey]
  );

  const [activeSubTab, setActiveSubTab] = useState<'card' | 'schedule' | 'exchange'>('card');
  const [cardColorMode, setCardColorMode] = useState<'ClassicRetro' | 'AppTheme'>('ClassicRetro');
  const [copiedSuccess, setCopiedSuccess] = useState(false);
  const [sharingPicture, setSharingPicture] = useState(false);
  const [sharePictureMsg, setSharePictureMsg] = useState<string | null>(null);
  const [isLicenseModalOpen, setIsLicenseModalOpen] = useState(false);

  // Admin Duty Exchange / Shift Swap state
  const [swapSelections, setSwapSelections] = useState<Record<string, AdminSwapDraftSelection>>({});
  const [activeSwapModalDate, setActiveSwapModalDate] = useState<string | null>(null);
  const [swapDraftStaffId, setSwapDraftStaffId] = useState<string>('');
  const [swapDraftTargetDate, setSwapDraftTargetDate] = useState<string>('');
  const [swapStaffSearch, setSwapStaffSearch] = useState<string>('');
  const [swapModalError, setSwapModalError] = useState<string>('');
  const [swapNote, setSwapNote] = useState<string>('');
  const [submittingSwap, setSubmittingSwap] = useState(false);
  const [swapFeedback, setSwapFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [busySwapId, setBusySwapId] = useState<string | null>(null);

  useEffect(() => {
    if (!activeSwapModalDate) return;
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') setActiveSwapModalDate(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeSwapModalDate]);

  const displayConfig = useMemo<RosterConfig>(
    () => ({
      ...config,
      year: activePeriod.year,
      month: activePeriod.month
    }),
    [config, activePeriod]
  );

  const monthPrefix = `${activePeriod.year}-${String(activePeriod.monthIdx + 1).padStart(2, '0')}-`;

  const memberAssignments = useMemo(() => {
    if (!selectedMember) return [];
    return assignments.filter(a => a.staffId === selectedMember.id && a.date.startsWith(monthPrefix));
  }, [assignments, selectedMember, monthPrefix]);

  // Calendar grid cells for CardLayout
  const gridCells = useMemo(() => {
    const startDay = new Date(activePeriod.year, activePeriod.monthIdx, 1).getDay();
    const paddingBefore = Array.from({ length: startDay }, () => ({
      isPadding: true,
      dayNum: null as number | null,
      dateStr: null as string | null
    }));

    const dayCells = Array.from({ length: activePeriod.daysInMonth }, (_, i) => {
      const day = i + 1;
      const dateStr = `${activePeriod.year}-${String(activePeriod.monthIdx + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
      return {
        isPadding: false,
        dayNum: day,
        dateStr
      };
    });

    const totalCells = paddingBefore.length + dayCells.length;
    const remaining = (7 - (totalCells % 7)) % 7;
    const paddingAfter = Array.from({ length: remaining }, () => ({
      isPadding: true,
      dayNum: null as number | null,
      dateStr: null as string | null
    }));

    return [...paddingBefore, ...dayCells, ...paddingAfter];
  }, [activePeriod]);

  // Per-code summary counts (only codes present in this duty calendar will be rendered)
  const stats = useMemo(() => {
    let morning = 0;
    let evening = 0;
    let night = 0;
    let off = 0;
    let assignedDays = 0;
    const codeCounts = {} as Record<ShiftType, number>;
    ALL_SUMMARY_SHIFT_CODES.forEach(code => {
      codeCounts[code] = 0;
    });

    memberAssignments.forEach(a => {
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
      } else if ([ShiftType.Off, ShiftType.RequestedOff].includes(a.shift)) {
        off++;
      }
    });

    const activeCodes = ALL_SUMMARY_SHIFT_CODES.filter(code => (codeCounts[code] || 0) > 0);
    return {
      morning,
      evening,
      night,
      off,
      assignedDays,
      codeCounts,
      activeCodes,
      totalWorkShifts: morning + evening + night
    };
  }, [memberAssignments]);

  // Colleagues eligible to swap with the selected Admin / Supervisor profile
  const swapColleagues = useMemo(() => {
    if (!selectedMember) return [];
    return staff
      .filter(s => s.id !== selectedMember.id && !s.isInactive)
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [staff, selectedMember]);

  const filteredSwapColleagues = useMemo(() => {
    const q = swapStaffSearch.trim().toLowerCase();
    if (!q) return swapColleagues;
    return swapColleagues.filter(
      c =>
        c.name.toLowerCase().includes(q) ||
        c.id.toLowerCase().includes(q) ||
        (c.jobTitle || '').toLowerCase().includes(q)
    );
  }, [swapColleagues, swapStaffSearch]);

  const getShiftForMemberOnDate = (staffId: string, dateStr: string): string => {
    const found = assignments.find(a => a.staffId === staffId && a.date === dateStr);
    return found && found.shift !== ShiftType.None ? found.shift : '';
  };

  const selectedSwapEntries = useMemo(
    () =>
      Object.entries(swapSelections)
        .filter(([date]) => date.startsWith(monthPrefix))
        .sort(([a], [b]) => a.localeCompare(b)),
    [swapSelections, monthPrefix]
  );

  // Incoming & Sent Duty Exchange items involving this Admin / Duty Profile
  const incomingSwapsForAdmin = useMemo(() => {
    if (!selectedMember) return [];
    return cloudSwapInbox.filter(
      s =>
        s.ownerId !== currentUser.id &&
        (namesMatch(s.targetStaffName, selectedMember.name) || namesMatch(s.targetStaffName, currentUser.name))
    );
  }, [cloudSwapInbox, currentUser.id, currentUser.name, selectedMember]);

  const sentSwapsByAdmin = useMemo(() => {
    if (!selectedMember) return [];
    return cloudSwapInbox.filter(
      s =>
        s.ownerId === currentUser.id ||
        namesMatch(s.ownerName, selectedMember.name)
    );
  }, [cloudSwapInbox, currentUser.id, selectedMember]);

  const swapAttentionCount = useMemo(() => {
    const incomingPending = incomingSwapsForAdmin.filter(
      s => s.adminStatus === 'Pending' && s.peerStatus === 'pending'
    ).length;
    const sentReadyToApply = sentSwapsByAdmin.filter(
      s => s.adminStatus === 'Pending' && s.peerStatus === 'accepted'
    ).length;
    return incomingPending + sentReadyToApply;
  }, [incomingSwapsForAdmin, sentSwapsByAdmin]);

  const openSwapModalForDate = (dateStr: string) => {
    const existing = swapSelections[dateStr];
    setActiveSwapModalDate(dateStr);
    setSwapDraftStaffId(existing?.targetStaffId || '');
    setSwapDraftTargetDate(existing?.targetDate || dateStr);
    setSwapStaffSearch('');
    setSwapModalError('');
  };

  const handleConfirmSwapSelection = () => {
    if (!activeSwapModalDate || !selectedMember) return;
    const targetStaff = swapColleagues.find(c => c.id === swapDraftStaffId);
    if (!targetStaff) {
      setSwapModalError('Please choose a staff colleague to exchange duty with.');
      return;
    }
    const targetDate = swapDraftTargetDate || activeSwapModalDate;
    const myShift = getShiftForMemberOnDate(selectedMember.id, activeSwapModalDate);
    const targetShift = getShiftForMemberOnDate(targetStaff.id, targetDate);

    setSwapSelections(prev => ({
      ...prev,
      [activeSwapModalDate]: {
        targetStaffId: targetStaff.id,
        targetStaffName: targetStaff.name,
        targetDate,
        myShift,
        targetShift
      }
    }));
    setActiveSwapModalDate(null);
    setSwapModalError('');
  };

  const handleRemoveSwapSelection = (dateStr: string) => {
    setSwapSelections(prev => {
      const next = { ...prev };
      delete next[dateStr];
      return next;
    });
    if (activeSwapModalDate === dateStr) {
      setActiveSwapModalDate(null);
    }
  };

  const handleSubmitAdminSwaps = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedMember || !onSubmitAdminSwap) return;
    if (selectedSwapEntries.length === 0) {
      setSwapFeedback({
        type: 'error',
        text: 'Click a date on the calendar below and pick a colleague and swap date first.'
      });
      return;
    }
    setSubmittingSwap(true);
    setSwapFeedback(null);
    const res = await onSubmitAdminSwap(
      selectedSwapEntries.map(([myDate, sel]) => ({
        myDate,
        targetDate: sel.targetDate,
        targetStaffName: sel.targetStaffName,
        myShift: sel.myShift,
        targetShift: sel.targetShift,
        fromStaffName: selectedMember.name,
        note: swapNote.trim() || undefined
      }))
    );
    setSubmittingSwap(false);
    if (!res.ok) {
      setSwapFeedback({ type: 'error', text: res.error || 'Unable to submit duty exchange request.' });
      return;
    }
    setSwapSelections(prev => {
      const next = { ...prev };
      selectedSwapEntries.forEach(([d]) => delete next[d]);
      return next;
    });
    setSwapNote('');
    const count = res.count || selectedSwapEntries.length;
    setSwapFeedback({
      type: 'success',
      text: `Sent ${count} Duty Exchange request${count > 1 ? 's' : ''} — waiting for colleague acceptance. Once they accept in their Staff Portal, you can apply it to the Rota Grid.`
    });
  };

  const handleIncomingDecision = async (swap: SharedSwapInboxItem, decision: 'accept' | 'decline') => {
    if (!onRespondIncomingAdminSwap || busySwapId) return;
    setBusySwapId(swap.id);
    setSwapFeedback(null);
    const res = await onRespondIncomingAdminSwap(swap, decision);
    setBusySwapId(null);
    setSwapFeedback(
      res.ok
        ? { type: 'success', text: res.message || 'Swap updated.' }
        : { type: 'error', text: res.error || 'Unable to process request.' }
    );
  };

  const handleFinalizeSwap = async (swap: SharedSwapInboxItem) => {
    if (!onFinalizeAcceptedSwap || busySwapId) return;
    setBusySwapId(swap.id);
    setSwapFeedback(null);
    const res = await onFinalizeAcceptedSwap(swap);
    setBusySwapId(null);
    setSwapFeedback(
      res.ok
        ? { type: 'success', text: res.message || 'Swap applied to Rota Schedule.' }
        : { type: 'error', text: res.error || 'Unable to apply swap.' }
    );
  };

  const handlePrintCard = () => {
    window.print();
  };

  const handleShareCardPicture = async () => {
    if (!selectedMember || sharingPicture) return;
    setSharingPicture(true);
    setSharePictureMsg(null);
    const res = await shareDutyCardAsImage({
      member: selectedMember,
      config: displayConfig,
      rosterTitle: config.wardName || 'Ward 208',
      footerText: config.cardFooterText?.trim() || `Done By ${config.wardName || 'Ward 208'}`,
      colorMode: cardColorMode,
      appTheme,
      gridCells,
      assignments: memberAssignments
    });
    setSharingPicture(false);
    if (res.message) {
      setSharePictureMsg(res.message);
      window.setTimeout(() => setSharePictureMsg(null), 4000);
    }
  };

  const handleCopySummary = () => {
    if (!selectedMember) return;
    let text = `ADMIN DUTY CARD - ${selectedMember.name} (${selectedMember.id})\n`;
    text += `Ward: ${config.wardName || 'Ward 208'} | Period: ${activePeriod.month} ${activePeriod.year}\n`;
    text += `--------------------------------------------------\n`;
    for (let day = 1; day <= activePeriod.daysInMonth; day++) {
      const dateStr = `${monthPrefix}${String(day).padStart(2, '0')}`;
      const dow = new Date(activePeriod.year, activePeriod.monthIdx, day).toLocaleDateString('en-US', {
        weekday: 'short'
      });
      const entry = memberAssignments.find(a => a.date === dateStr);
      const code = entry ? entry.shift : ShiftType.None;
      const label = shiftStyles[code]?.label || code;
      text += `${String(day).padStart(2, '0')} (${dow}): ${code}${code !== ShiftType.None ? ` — ${label}` : ''}\n`;
    }
    text += `--------------------------------------------------\n`;
    if (stats.activeCodes.length > 0) {
      text += `Summary: ${stats.activeCodes
        .map(c => `${c} (${shiftStyles[c]?.label || c}): ${stats.codeCounts[c]}`)
        .join(' | ')}\n`;
    }
    navigator.clipboard.writeText(text).then(() => {
      setCopiedSuccess(true);
      window.setTimeout(() => setCopiedSuccess(false), 2500);
    });
  };

  const handleDownloadICS = () => {
    if (!selectedMember) return;
    let ics = 'BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:-//AI Staff Rota Manager//Admin Duty Card//EN\r\nCALSCALE:GREGORIAN\r\nMETHOD:PUBLISH\r\n';
    const stamp = new Date().toISOString().replace(/[-:]/g, '').split('.')[0] + 'Z';
    const wardLabel = config.wardName || 'Ward 208';

    memberAssignments.forEach(a => {
      if (a.shift === ShiftType.None) return;
      const [y, m, d] = a.date.split('-').map(Number);
      const pad = (n: number) => String(n).padStart(2, '0');
      const label = shiftStyles[a.shift]?.label || a.shift;
      const isNightShift = [ShiftType.Night, ShiftType.RequestedNight, ShiftType.NightOnCall].includes(a.shift);
      const isMorningShift = [
        ShiftType.Morning,
        ShiftType.MorningSpecial,
        ShiftType.RequestedMorning,
        ShiftType.MorningOnCall
      ].includes(a.shift);
      const isEveningShift = [ShiftType.Evening, ShiftType.RequestedEvening, ShiftType.EveningOnCall].includes(a.shift);

      ics += 'BEGIN:VEVENT\r\n';
      ics += `UID:${selectedMember.id}-${a.date}-${a.shift}@ward208\r\n`;
      ics += `DTSTAMP:${stamp}\r\n`;

      if (isMorningShift) {
        ics += `DTSTART:${y}${pad(m)}${pad(d)}T070000\r\n`;
        ics += `DTEND:${y}${pad(m)}${pad(d)}T150000\r\n`;
      } else if (isEveningShift) {
        ics += `DTSTART:${y}${pad(m)}${pad(d)}T150000\r\n`;
        ics += `DTEND:${y}${pad(m)}${pad(d)}T230000\r\n`;
      } else if (isNightShift) {
        const nextDay = new Date(y, m - 1, d + 1);
        ics += `DTSTART:${y}${pad(m)}${pad(d)}T230000\r\n`;
        ics += `DTEND:${nextDay.getFullYear()}${pad(nextDay.getMonth() + 1)}${pad(nextDay.getDate())}T070000\r\n`;
      } else {
        const nextDay = new Date(y, m - 1, d + 1);
        ics += `DTSTART;VALUE=DATE:${y}${pad(m)}${pad(d)}\r\n`;
        ics += `DTEND;VALUE=DATE:${nextDay.getFullYear()}${pad(nextDay.getMonth() + 1)}${pad(nextDay.getDate())}\r\n`;
      }

      ics += `SUMMARY:${a.shift} — ${label} (${wardLabel})\r\n`;
      ics += `DESCRIPTION:Admin Duty Card for ${selectedMember.name} · ${SHIFT_TIMINGS[a.shift] || label}\r\n`;
      ics += 'END:VEVENT\r\n';
    });

    ics += 'END:VCALENDAR\r\n';
    const blob = new Blob([ics], { type: 'text/calendar;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute(
      'download',
      `duty_card_${selectedMember.name.replace(/\s+/g, '_')}_${activePeriod.month}_${activePeriod.year}.ics`
    );
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const getLimitHint = (code: ShiftType): string | null => {
    if (!selectedMember) return null;
    if (code === ShiftType.Morning) return `Max: ${selectedMember.maxMorning}`;
    if (code === ShiftType.Evening) return `Max: ${selectedMember.maxEvening}`;
    if (code === ShiftType.Night) return `Max: ${selectedMember.maxNight}`;
    if (code === ShiftType.Off) return `Target: ${selectedMember.maxOff || 8}`;
    return null;
  };

  const isPeriodPublished = Boolean(publishedMonths[activePeriod.key]);

  if (!selectedMember) {
    return (
      <div
        className={`max-w-2xl mx-auto p-8 rounded-3xl border text-center space-y-3 ${
          isNight ? 'bg-[#18202c] border-slate-700 text-slate-200' : 'bg-white border-slate-200 text-slate-700'
        }`}
      >
        <CreditCard size={32} className="mx-auto text-slate-400" />
        <h3 className="text-lg font-black">No Staff Profile Found</h3>
        <p className="text-xs text-slate-500">
          Add your Admin / Ward Supervisor record in the <strong>Staff Directory</strong> first to view your duty card.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <style>{`
        @media print {
          @page { size: A4 portrait; margin: 12mm; }
          .admin-duty-card-print-wrap {
            display: flex !important;
            justify-content: center !important;
            padding: 8mm 0 !important;
          }
          .admin-duty-card-scale {
            transform: scale(1.65) !important;
            transform-origin: top center !important;
          }
        }
      `}</style>

      {/* Top Header Bar: Admin Profile Linker + Period Switcher */}
      <div
        className={`p-5 rounded-3xl border shadow-sm space-y-4 no-print ${
          isNight ? 'bg-[#18202c] border-slate-700/90 text-slate-100' : 'bg-white border-slate-200 text-slate-900'
        }`}
      >
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex items-start gap-3.5 min-w-0">
            <div
              className={`p-3 rounded-2xl shrink-0 border ${
                isNight
                  ? 'bg-sky-900/30 text-sky-300 border-sky-700/50'
                  : 'bg-indigo-50 text-indigo-700 border-indigo-200'
              }`}
            >
              <CreditCard size={22} />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-lg font-black tracking-tight truncate">Admin Duty Card</h2>
                <span
                  className={`text-xs font-semibold ${
                    isNight ? 'text-slate-400' : 'text-slate-500'
                  }`}
                >
                  · {selectedMember.name} ({selectedMember.id})
                </span>
              </div>
              <p className={`text-xs mt-0.5 ${isNight ? 'text-slate-400' : 'text-slate-500'}`}>
                Personal duty calendar &amp; active shift code summary for{' '}
                <strong>
                  {activePeriod.month} {activePeriod.year}
                </strong>{' '}
                · {isPeriodPublished ? 'Released to Staff' : 'Admin Draft'}
              </p>
            </div>
          </div>

          {/* Linked Admin / Staff Selector + License Card */}
          <div className="flex flex-wrap items-center gap-2.5 w-full lg:w-auto">
            <label className="flex flex-wrap sm:flex-nowrap items-center gap-2 text-xs font-bold w-full sm:w-auto">
              <span className={`shrink-0 ${isNight ? 'text-slate-400' : 'text-slate-500'}`}>Duty Profile:</span>
              <select
                value={selectedMember.id}
                onChange={e => handleSelectStaffId(e.target.value)}
                className={`flex-1 sm:flex-initial min-w-0 w-full sm:max-w-[230px] px-3 py-2 min-h-[40px] rounded-xl border text-xs font-bold cursor-pointer ${
                  isNight
                    ? 'bg-[#11161f] border-slate-700 text-slate-100'
                    : 'bg-slate-50 border-slate-200 text-slate-800'
                }`}
              >
                {staff.map(member => (
                  <option key={member.id} value={member.id}>
                    {member.name}
                    {isWsMember(member) ? ' (WS)' : ''} · {member.id}
                  </option>
                ))}
              </select>
            </label>

            {selectedMember.licenseNumber && (
              <button
                type="button"
                onClick={() => setIsLicenseModalOpen(true)}
                className={`flex items-center justify-center gap-1.5 px-3.5 py-2 min-h-[40px] rounded-xl text-xs font-bold border transition cursor-pointer whitespace-nowrap shrink-0 ${
                  isNight
                    ? 'bg-slate-800 border-slate-700 text-sky-300 hover:bg-slate-700'
                    : 'bg-indigo-50 border-indigo-200 text-indigo-700 hover:bg-indigo-100'
                }`}
              >
                <ShieldCheck size={14} />
                <span>License Card</span>
              </button>
            )}
          </div>
        </div>

        {/* Period Switcher + Sub-view Tabs */}
        <div
          className={`pt-3.5 border-t flex flex-col lg:flex-row lg:items-center justify-between gap-3 ${
            isNight ? 'border-slate-700/80' : 'border-slate-100'
          }`}
        >
          <div className="flex flex-wrap items-center gap-2">
            {periodOptions.map(period => {
              const isActive = period.key === activePeriod.key;
              return (
                <button
                  key={period.key}
                  type="button"
                  onClick={() => setSelectedPeriodKey(period.key)}
                  className={`px-3.5 py-2 rounded-xl text-xs font-bold border transition cursor-pointer whitespace-nowrap shrink-0 ${
                    isActive
                      ? isNight
                        ? 'bg-sky-600 text-white border-sky-500'
                        : 'bg-slate-900 text-white border-slate-900'
                      : isNight
                      ? 'bg-[#11161f] text-slate-300 border-slate-700 hover:border-slate-500'
                      : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                  }`}
                >
                  {period.month.slice(0, 3)} {period.year} · {period.tag}
                </button>
              );
            })}
          </div>

          <div
            className={`w-full lg:w-auto flex flex-wrap gap-1 p-1 rounded-xl border ${
              isNight ? 'bg-[#11161f] border-slate-700' : 'bg-slate-100 border-slate-200'
            }`}
          >
            <button
              type="button"
              onClick={() => setActiveSubTab('card')}
              className={`flex-1 sm:flex-initial flex items-center justify-center gap-1.5 px-3 py-2 min-h-[40px] rounded-lg text-xs font-bold transition cursor-pointer whitespace-nowrap ${
                activeSubTab === 'card'
                  ? isNight
                    ? 'bg-slate-700 text-white'
                    : 'bg-white text-indigo-700 shadow-2xs'
                  : isNight
                  ? 'text-slate-400 hover:text-slate-200'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <CalendarIcon size={14} className="shrink-0" />
              <span>Duty Card</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveSubTab('schedule')}
              className={`flex-1 sm:flex-initial flex items-center justify-center gap-1.5 px-3 py-2 min-h-[40px] rounded-lg text-xs font-bold transition cursor-pointer whitespace-nowrap ${
                activeSubTab === 'schedule'
                  ? isNight
                    ? 'bg-slate-700 text-white'
                    : 'bg-white text-indigo-700 shadow-2xs'
                  : isNight
                  ? 'text-slate-400 hover:text-slate-200'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <FileText size={14} className="shrink-0" />
              <span>Monthly Schedule</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveSubTab('exchange')}
              className={`flex-1 sm:flex-initial flex items-center justify-center gap-1.5 px-3 py-2 min-h-[40px] rounded-lg text-xs font-bold transition cursor-pointer whitespace-nowrap ${
                activeSubTab === 'exchange'
                  ? isNight
                    ? 'bg-slate-700 text-white'
                    : 'bg-white text-indigo-700 shadow-2xs'
                  : isNight
                  ? 'text-slate-400 hover:text-slate-200'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <ArrowLeftRight size={14} className="shrink-0" />
              <span>Duty Exchange</span>
              {swapAttentionCount > 0 && (
                <span className="ml-0.5 px-1.5 py-0.5 rounded-full text-[10px] font-black leading-none bg-amber-500 text-white tabular-nums">
                  {swapAttentionCount}
                </span>
              )}
            </button>
          </div>
        </div>
      </div>

      {/* SUB-TAB 1: DUTY CARD + MONTHLY DUTY SUMMARY */}
      {activeSubTab === 'card' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 sm:gap-6 items-start">
          {/* Left: Duty Card & Actions */}
          <div
            className={`lg:col-span-7 p-4 sm:p-6 rounded-3xl border shadow-sm space-y-5 flex flex-col items-center print:border-0 print:shadow-none print:p-0 ${
              isNight ? 'bg-[#18202c] border-slate-700/90' : 'bg-white border-slate-200'
            }`}
          >
            <div className="w-full flex flex-wrap items-center justify-between gap-2 no-print">
              <h3
                className={`text-xs font-black uppercase tracking-wider flex items-center gap-1.5 ${
                  isNight ? 'text-slate-300' : 'text-slate-500'
                }`}
              >
                <UserCheck size={14} className="text-indigo-500" />
                Personal Duty Card · {activePeriod.month} {activePeriod.year}
              </h3>

              <div
                className={`inline-flex p-1 rounded-xl border ${
                  isNight ? 'bg-[#11161f] border-slate-700' : 'bg-slate-100 border-slate-200'
                }`}
              >
                <button
                  type="button"
                  onClick={() => setCardColorMode('ClassicRetro')}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition cursor-pointer ${
                    cardColorMode === 'ClassicRetro'
                      ? isNight
                        ? 'bg-slate-700 text-white'
                        : 'bg-white text-slate-900 shadow-2xs'
                      : 'text-slate-500'
                  }`}
                >
                  Classic
                </button>
                <button
                  type="button"
                  onClick={() => setCardColorMode('AppTheme')}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition cursor-pointer ${
                    cardColorMode === 'AppTheme'
                      ? isNight
                        ? 'bg-slate-700 text-white'
                        : 'bg-white text-indigo-700 shadow-2xs'
                      : 'text-slate-500'
                  }`}
                >
                  Theme Colors
                </button>
              </div>
            </div>

            {/* Scaled Duty Card */}
            <div className="admin-duty-card-print-wrap w-full flex justify-center py-4 sm:py-10 overflow-hidden">
              <div className="admin-duty-card-scale transform scale-[1.12] sm:scale-150 origin-center my-3 sm:my-10">
                <CardLayout
                  member={selectedMember}
                  config={displayConfig}
                  rosterTitle={config.wardName || 'Ward 208'}
                  footerText={config.cardFooterText?.trim() || `Done By ${config.wardName || 'Ward 208'}`}
                  colorMode={cardColorMode}
                  appTheme={appTheme}
                  gridCells={gridCells}
                  assignments={memberAssignments}
                />
              </div>
            </div>

            {/* Card Actions */}
            <div className="flex flex-wrap items-center justify-center gap-2.5 pt-2 w-full no-print">
              <button
                type="button"
                onClick={handleShareCardPicture}
                disabled={sharingPicture}
                className="flex items-center gap-2 px-4 py-2.5 bg-teal-600 hover:bg-teal-700 disabled:opacity-60 text-white rounded-xl text-xs font-black uppercase shadow-sm transition cursor-pointer whitespace-nowrap shrink-0"
              >
                <Share2 size={15} />
                {sharingPicture ? 'Preparing…' : 'Share as Picture'}
              </button>

              <button
                type="button"
                onClick={handlePrintCard}
                className="flex items-center gap-2 px-4 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-black uppercase shadow-sm transition cursor-pointer whitespace-nowrap shrink-0"
              >
                <Printer size={15} />
                Print Duty Card
              </button>

              <button
                type="button"
                onClick={handleDownloadICS}
                className="flex items-center gap-2 px-4 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-black uppercase shadow-sm transition cursor-pointer whitespace-nowrap shrink-0"
              >
                <Download size={15} />
                Export Calendar (.ics)
              </button>

              <button
                type="button"
                onClick={handleCopySummary}
                className={`flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-black uppercase shadow-sm transition cursor-pointer whitespace-nowrap shrink-0 ${
                  isNight
                    ? 'bg-slate-700 hover:bg-slate-600 text-white'
                    : 'bg-slate-800 hover:bg-slate-900 text-white'
                }`}
              >
                <Copy size={15} />
                {copiedSuccess ? 'Schedule Copied!' : 'Copy Summary'}
              </button>
            </div>
            {sharePictureMsg && (
              <p
                role="status"
                className={`text-xs font-bold text-center no-print ${
                  isNight ? 'text-teal-300' : 'text-teal-700'
                }`}
              >
                {sharePictureMsg}
              </p>
            )}
          </div>

          {/* Right: Monthly Duty Summary (Only Active Codes in This Calendar) */}
          <div className="lg:col-span-5 space-y-5 no-print">
            <div
              className={`p-6 rounded-3xl border shadow-sm space-y-4 ${
                isNight ? 'bg-[#18202c] border-slate-700/90 text-slate-100' : 'bg-white border-slate-200 text-slate-900'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <h3
                  className={`font-bold text-xs uppercase tracking-wider flex items-center gap-1.5 ${
                    isNight ? 'text-slate-400' : 'text-slate-400'
                  }`}
                >
                  <Clock size={14} className="text-indigo-500" />
                  Monthly Duty Summary ({activePeriod.month})
                </h3>
                <span className="text-[10px] font-bold text-slate-400 tabular-nums whitespace-nowrap">
                  {stats.totalWorkShifts} Duty · {stats.assignedDays} Days
                </span>
              </div>

              {stats.activeCodes.length === 0 ? (
                <div
                  className={`py-6 px-4 text-center rounded-2xl border border-dashed ${
                    isNight
                      ? 'border-slate-700 bg-[#11161f] text-slate-400'
                      : 'border-slate-200 bg-slate-50/60 text-slate-500'
                  }`}
                >
                  <p className="text-xs font-semibold">
                    No shift codes scheduled for {selectedMember.name} in {activePeriod.month} {activePeriod.year} yet.
                  </p>
                </div>
              ) : (
                <div className="grid grid-cols-2 gap-2.5 tabular-nums">
                  {stats.activeCodes.map(code => {
                    const style = shiftStyles[code];
                    const count = stats.codeCounts[code] || 0;
                    const limitHint = getLimitHint(code);
                    return (
                      <div
                        key={code}
                        className={`p-3 rounded-2xl border flex flex-col justify-between gap-1.5 ${
                          isNight ? 'bg-[#11161f] border-slate-700' : 'bg-slate-50/80 border-slate-200'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span
                            className={`inline-flex items-center justify-center min-w-[28px] h-6 px-1.5 rounded-md text-[11px] font-black font-mono shrink-0 border ${
                              isNight ? 'border-slate-700' : 'border-slate-200/80'
                            } ${style.bg} ${style.color}`}
                          >
                            {code}
                          </span>
                          <span
                            className={`text-xl font-black leading-none ${
                              isNight ? 'text-slate-100' : 'text-slate-900'
                            }`}
                          >
                            {count}
                          </span>
                        </div>
                        <div className="flex items-center justify-between gap-1">
                          <span
                            className={`text-[11px] font-bold truncate ${
                              isNight ? 'text-slate-300' : 'text-slate-700'
                            }`}
                          >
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
              )}
            </div>
          </div>
        </div>
      )}

      {/* SUB-TAB 2: MONTHLY SCHEDULE LIST */}
      {activeSubTab === 'schedule' && (
        <div
          className={`p-6 rounded-3xl border shadow-sm space-y-4 no-print ${
            isNight ? 'bg-[#18202c] border-slate-700/90 text-slate-100' : 'bg-white border-slate-200 text-slate-900'
          }`}
        >
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <h3 className="text-base font-black">
                Monthly Duty Schedule ({activePeriod.month} {activePeriod.year})
              </h3>
              <p className={`text-xs ${isNight ? 'text-slate-400' : 'text-slate-500'}`}>
                Day-by-day shifts and co-workers on duty with {selectedMember.name}
              </p>
            </div>
            <div className={`text-xs font-bold tabular-nums ${isNight ? 'text-slate-300' : 'text-slate-600'}`}>
              {stats.totalWorkShifts} Duty Shifts · {stats.off} Off Days
            </div>
          </div>

          <div
            className={`overflow-x-auto border rounded-2xl ${
              isNight ? 'border-slate-700' : 'border-slate-200'
            }`}
          >
            <table className="w-full text-left text-xs">
              <thead
                className={`font-black uppercase text-[10px] border-b ${
                  isNight
                    ? 'bg-[#11161f] text-slate-400 border-slate-700'
                    : 'bg-slate-50 text-slate-500 border-slate-200'
                }`}
              >
                <tr>
                  <th className="py-3 px-4">Date</th>
                  <th className="py-3 px-4">Day</th>
                  <th className="py-3 px-4">Assigned Shift</th>
                  <th className="py-3 px-4">Timing</th>
                  <th className="py-3 px-4">Co-Workers On Same Shift</th>
                </tr>
              </thead>
              <tbody className={`divide-y ${isNight ? 'divide-slate-800' : 'divide-slate-100'}`}>
                {Array.from({ length: activePeriod.daysInMonth }, (_, i) => {
                  const day = i + 1;
                  const dateStr = `${monthPrefix}${String(day).padStart(2, '0')}`;
                  const dayOfWeek = new Date(activePeriod.year, activePeriod.monthIdx, day).toLocaleDateString(
                    'en-US',
                    { weekday: 'short' }
                  );
                  const isWeekend = dayOfWeek === 'Fri' || dayOfWeek === 'Sat';
                  const isHoliday = config.holidays?.includes(dateStr);
                  const entry = memberAssignments.find(a => a.date === dateStr);
                  const code = entry ? entry.shift : ShiftType.None;
                  const style = shiftStyles[code];

                  const coworkers =
                    code !== ShiftType.None && code !== ShiftType.Off && code !== ShiftType.RequestedOff
                      ? assignments
                          .filter(a => a.date === dateStr && a.shift === code && a.staffId !== selectedMember.id)
                          .map(a => staff.find(s => s.id === a.staffId))
                          .filter(
                            (cw): cw is StaffMember =>
                              Boolean(cw) && isMsaMember(cw) === isMsaMember(selectedMember)
                          )
                      : [];

                  return (
                    <tr
                      key={dateStr}
                      className={
                        isNight
                          ? isHoliday
                            ? 'bg-rose-950/20'
                            : isWeekend
                            ? 'bg-amber-950/15'
                            : 'hover:bg-slate-800/40'
                          : isHoliday
                          ? 'bg-rose-50/40'
                          : isWeekend
                          ? 'bg-amber-50/30'
                          : 'hover:bg-slate-50/80'
                      }
                    >
                      <td className="py-2.5 px-4 font-bold tabular-nums whitespace-nowrap">
                        {activePeriod.month.slice(0, 3)} {String(day).padStart(2, '0')}, {activePeriod.year}
                      </td>
                      <td className="py-2.5 px-4 font-semibold whitespace-nowrap">
                        <span className={isWeekend ? 'text-amber-600 font-bold' : ''}>{dayOfWeek}</span>
                      </td>
                      <td className="py-2.5 px-4 whitespace-nowrap">
                        <span
                          className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md font-bold text-[11px] border ${
                            isNight ? 'border-slate-700' : 'border-slate-200/80'
                          } ${style.bg} ${style.color}`}
                        >
                          <span className="font-mono font-black">{code}</span>
                          {code !== ShiftType.None && <span>{style.label}</span>}
                        </span>
                      </td>
                      <td className={`py-2.5 px-4 whitespace-nowrap ${isNight ? 'text-slate-400' : 'text-slate-500'}`}>
                        {SHIFT_TIMINGS[code] || style.label}
                      </td>
                      <td className="py-2.5 px-4">
                        {coworkers.length === 0 ? (
                          <span className="text-slate-400">—</span>
                        ) : (
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <Users size={12} className="text-slate-400 shrink-0" />
                            <span className={isNight ? 'text-slate-300' : 'text-slate-700'}>
                              {coworkers.map(c => c.name).join(', ')}
                            </span>
                          </div>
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

      {/* SUB-TAB 3: ADMIN DUTY EXCHANGE / SHIFT SWAP */}
      {activeSubTab === 'exchange' && (
        <div className="space-y-6 no-print">
          {swapFeedback && (
            <div
              role={swapFeedback.type === 'error' ? 'alert' : 'status'}
              className={`p-3.5 rounded-2xl border text-xs font-semibold flex items-center justify-between gap-3 ${
                swapFeedback.type === 'error'
                  ? isNight
                    ? 'bg-rose-950/40 border-rose-800 text-rose-200'
                    : 'bg-rose-50 border-rose-200 text-rose-800'
                  : isNight
                  ? 'bg-emerald-950/40 border-emerald-800 text-emerald-200'
                  : 'bg-emerald-50 border-emerald-200 text-emerald-800'
              }`}
            >
              <div className="flex items-center gap-2">
                {swapFeedback.type === 'error' ? (
                  <AlertCircle size={15} className="shrink-0" />
                ) : (
                  <CheckCircle2 size={15} className="shrink-0" />
                )}
                <span>{swapFeedback.text}</span>
              </div>
              <button
                type="button"
                onClick={() => setSwapFeedback(null)}
                className="text-xs font-bold opacity-80 hover:opacity-100 cursor-pointer shrink-0"
              >
                Dismiss
              </button>
            </div>
          )}

          {/* Incoming Duty Exchange Requests targeting Admin */}
          {incomingSwapsForAdmin.filter(s => s.adminStatus === 'Pending').length > 0 && (
            <div
              className={`p-5 rounded-3xl border shadow-sm space-y-3 ${
                isNight
                  ? 'bg-[#18202c] border-amber-700/60 text-slate-100'
                  : 'bg-amber-50/50 border-amber-200 text-slate-900'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-black flex items-center gap-2">
                  <ArrowLeftRight size={16} className="text-amber-600" />
                  Incoming Duty Exchange Requests for You
                </h3>
                <span className="text-xs font-bold text-amber-700 tabular-nums">
                  {incomingSwapsForAdmin.filter(s => s.adminStatus === 'Pending').length} pending
                </span>
              </div>
              <div className="space-y-2.5">
                {incomingSwapsForAdmin
                  .filter(s => s.adminStatus === 'Pending')
                  .map(swap => {
                    const isBusy = busySwapId === swap.id;
                    const datesLabel =
                      swap.targetDate && swap.targetDate !== swap.dutyDate
                        ? `${swap.dutyDate} (${swap.myShift || '—'}) ⇄ ${swap.targetDate} (${swap.targetShift || '—'})`
                        : `${swap.dutyDate} (${swap.myShift || '—'} ⇄ ${swap.targetShift || '—'})`;
                    return (
                      <div
                        key={swap.id}
                        className={`p-4 rounded-2xl border flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                          isNight ? 'bg-[#11161f] border-slate-700' : 'bg-white border-amber-200/80'
                        }`}
                      >
                        <div className="space-y-1 min-w-0">
                          <div className="text-xs font-black">
                            From {swap.ownerName} · <span className="font-mono tabular-nums">{datesLabel}</span>
                          </div>
                          {swap.note && (
                            <p className={`text-xs ${isNight ? 'text-slate-400' : 'text-slate-600'}`}>
                              Note: {swap.note}
                            </p>
                          )}
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => handleIncomingDecision(swap, 'accept')}
                            className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-bold transition cursor-pointer whitespace-nowrap"
                          >
                            {isBusy ? 'Applying…' : 'Accept & Apply'}
                          </button>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => handleIncomingDecision(swap, 'decline')}
                            className={`px-3 py-2 rounded-xl border text-xs font-bold transition cursor-pointer whitespace-nowrap ${
                              isNight
                                ? 'border-slate-600 text-slate-300 hover:bg-slate-800'
                                : 'border-slate-200 text-slate-700 hover:bg-slate-100'
                            }`}
                          >
                            Decline
                          </button>
                        </div>
                      </div>
                    );
                  })}
              </div>
            </div>
          )}

          {/* Request New Duty Exchange Calendar Form */}
          <form
            onSubmit={handleSubmitAdminSwaps}
            className={`p-4 sm:p-6 rounded-3xl border shadow-sm space-y-5 ${
              isNight ? 'bg-[#18202c] border-slate-700/90 text-slate-100' : 'bg-white border-slate-200 text-slate-900'
            }`}
          >
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <h3 className="text-sm sm:text-base font-black flex items-center gap-2">
                  <ArrowLeftRight size={17} className="text-indigo-500 shrink-0" />
                  <span>Request Duty Exchange / Shift Swap ({activePeriod.month} {activePeriod.year})</span>
                </h3>
                <p className={`text-xs mt-0.5 ${isNight ? 'text-slate-400' : 'text-slate-500'}`}>
                  Tap any date on your calendar to choose a colleague and swap date. The colleague will receive your request in their Staff Portal to accept or decline before the rota is updated.
                </p>
              </div>
              {selectedSwapEntries.length > 0 && (
                <button
                  type="button"
                  onClick={() => setSwapSelections({})}
                  className={`text-xs font-bold px-3 py-1.5 rounded-xl border transition cursor-pointer self-start sm:self-auto whitespace-nowrap ${
                    isNight
                      ? 'border-slate-700 text-slate-300 hover:bg-slate-800'
                      : 'border-slate-200 text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  Clear All ({selectedSwapEntries.length})
                </button>
              )}
            </div>

            {/* Interactive Monthly Swap Calendar */}
            <div
              className={`rounded-2xl border p-2 sm:p-4 ${
                isNight ? 'bg-[#11161f] border-slate-700' : 'bg-slate-50/70 border-slate-200'
              }`}
            >
              <div className="grid grid-cols-7 gap-1 sm:gap-1.5 mb-2 text-center text-[10px] font-black uppercase tracking-wider">
                {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((d, idx) => (
                  <div
                    key={d}
                    className={idx >= 5 ? 'text-amber-600' : isNight ? 'text-slate-400' : 'text-slate-500'}
                  >
                    {d}
                  </div>
                ))}
              </div>
              <div className="grid grid-cols-7 gap-1 sm:gap-1.5 tabular-nums">
                {gridCells.map((cell, idx) => {
                  if (cell.isPadding || !cell.dateStr) {
                    return <div key={`pad-${idx}`} className="min-h-[54px] sm:h-18 rounded-xl" />;
                  }
                  const dateStr = cell.dateStr;
                  const myShift = getShiftForMemberOnDate(selectedMember.id, dateStr);
                  const queued = swapSelections[dateStr];
                  const isWeekend = idx % 7 === 5 || idx % 7 === 6;

                  return (
                    <button
                      key={dateStr}
                      type="button"
                      onClick={() => openSwapModalForDate(dateStr)}
                      className={`min-h-[54px] sm:h-18 p-1 sm:p-2 rounded-xl border text-left flex flex-col justify-between transition cursor-pointer overflow-hidden ${
                        queued
                          ? 'bg-indigo-600 border-indigo-600 text-white shadow-sm'
                          : isNight
                          ? isWeekend
                            ? 'bg-amber-950/20 border-slate-700 hover:border-indigo-400 text-slate-100'
                            : 'bg-[#18202c] border-slate-700 hover:border-indigo-400 text-slate-100'
                          : isWeekend
                          ? 'bg-amber-50/60 border-amber-200/80 hover:border-indigo-400 text-slate-900'
                          : 'bg-white border-slate-200 hover:border-indigo-400 text-slate-900'
                      }`}
                    >
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-0.5 sm:gap-1">
                        <span className="text-[11px] sm:text-xs font-black leading-none">{cell.dayNum}</span>
                        {myShift && (
                          <span
                            className={`self-start sm:self-auto px-1 sm:px-1.5 py-0.5 rounded text-[9px] sm:text-[10px] font-mono font-black leading-none ${
                              queued
                                ? 'bg-white/20 text-white'
                                : isNight
                                ? 'bg-slate-800 text-slate-200'
                                : 'bg-slate-100 text-slate-700'
                            }`}
                          >
                            {myShift}
                          </span>
                        )}
                      </div>
                      {queued ? (
                        <span className="text-[9px] sm:text-[10px] font-bold truncate leading-tight text-indigo-100">
                          ⇄ {queued.targetStaffName.split(' ')[0]}
                        </span>
                      ) : (
                        <span
                          className={`hidden sm:block text-[9px] font-semibold truncate ${
                            isNight ? 'text-slate-500' : 'text-slate-400'
                          }`}
                        >
                          Tap to swap
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Queued Swap Selections Summary */}
            {selectedSwapEntries.length > 0 && (
              <div className="space-y-2">
                <p className="text-[11px] font-black uppercase tracking-wider text-slate-400">
                  Selected Duty Exchanges ({selectedSwapEntries.length})
                </p>
                <div className="space-y-2">
                  {selectedSwapEntries.map(([myDate, sel]) => (
                    <div
                      key={myDate}
                      className={`p-3 rounded-2xl border flex flex-wrap items-center justify-between gap-2 text-xs ${
                        isNight
                          ? 'bg-[#11161f] border-indigo-700/60 text-slate-100'
                          : 'bg-indigo-50/60 border-indigo-200 text-slate-800'
                      }`}
                    >
                      <div className="flex flex-wrap items-center gap-2 font-semibold tabular-nums">
                        <span className="font-mono font-black">{myDate}</span>
                        <span>({sel.myShift || 'No shift'})</span>
                        <ArrowLeftRight size={13} className="text-indigo-500 shrink-0" />
                        <span className="font-bold">{sel.targetStaffName}</span>
                        <span className="font-mono font-black">{sel.targetDate}</span>
                        <span>({sel.targetShift || 'No shift'})</span>
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => openSwapModalForDate(myDate)}
                          className="text-xs font-bold text-indigo-600 hover:underline cursor-pointer"
                        >
                          Edit
                        </button>
                        <button
                          type="button"
                          onClick={() => handleRemoveSwapSelection(myDate)}
                          className="text-xs font-bold text-rose-600 hover:underline cursor-pointer"
                        >
                          Remove
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Note + Submit */}
            <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
              <div className="md:col-span-8">
                <label className="block text-[11px] font-black uppercase tracking-wider text-slate-400 mb-1.5">
                  Optional Note / Reason
                </label>
                <input
                  type="text"
                  value={swapNote}
                  onChange={e => setSwapNote(e.target.value)}
                  maxLength={180}
                  placeholder="e.g. Swapping Morning (1) for Evening (2)..."
                  className={`w-full px-3.5 py-2.5 rounded-xl border text-xs font-medium outline-none focus:ring-2 focus:ring-indigo-500/30 ${
                    isNight
                      ? 'bg-[#11161f] border-slate-700 text-slate-100 placeholder:text-slate-500'
                      : 'bg-slate-50 border-slate-200 text-slate-800 placeholder:text-slate-400'
                  }`}
                />
              </div>
              <div className="md:col-span-4">
                <button
                  type="submit"
                  disabled={submittingSwap || selectedSwapEntries.length === 0 || !onSubmitAdminSwap}
                  className="w-full flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-xs font-black uppercase shadow-sm transition cursor-pointer whitespace-nowrap"
                >
                  <Send size={14} />
                  {submittingSwap
                    ? 'Sending…'
                    : `Send Swap Request${selectedSwapEntries.length > 0 ? ` (${selectedSwapEntries.length})` : ''}`}
                </button>
              </div>
            </div>
          </form>

          {/* Sent Duty Exchange Requests Tracker */}
          <div
            className={`p-6 rounded-3xl border shadow-sm space-y-3.5 ${
              isNight ? 'bg-[#18202c] border-slate-700/90 text-slate-100' : 'bg-white border-slate-200 text-slate-900'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-black">Your Sent Duty Exchange Requests</h3>
              <span className="text-xs font-semibold text-slate-400 tabular-nums">
                {sentSwapsByAdmin.length} total
              </span>
            </div>

            {sentSwapsByAdmin.length === 0 ? (
              <p className={`text-xs ${isNight ? 'text-slate-400' : 'text-slate-500'}`}>
                No duty exchange requests sent yet. Select a date above to request a shift swap with a colleague.
              </p>
            ) : (
              <div className="space-y-2.5">
                {sentSwapsByAdmin.map(swap => {
                  const isBusy = busySwapId === swap.id;
                  const datesLabel =
                    swap.targetDate && swap.targetDate !== swap.dutyDate
                      ? `${swap.dutyDate} (${swap.myShift || '—'}) ⇄ ${swap.targetDate} (${swap.targetShift || '—'})`
                      : `${swap.dutyDate} (${swap.myShift || '—'} ⇄ ${swap.targetShift || '—'})`;
                  const canFinalize = swap.adminStatus === 'Pending' && swap.peerStatus === 'accepted';
                  return (
                    <div
                      key={swap.id}
                      className={`p-3.5 rounded-2xl border flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                        isNight ? 'bg-[#11161f] border-slate-700' : 'bg-slate-50/70 border-slate-200'
                      }`}
                    >
                      <div className="space-y-1 min-w-0">
                        <div className="text-xs font-black flex flex-wrap items-center gap-1.5">
                          <span>With {swap.targetStaffName}</span>
                          <span className="text-slate-400">·</span>
                          <span className="font-mono tabular-nums">{datesLabel}</span>
                        </div>
                        <div className="text-[11px] font-semibold flex flex-wrap items-center gap-2">
                          <span className="text-emerald-600">1st Party (You): Accepted</span>
                          <span className="text-slate-400">·</span>
                          {swap.peerStatus === 'accepted' ? (
                            <span className="text-emerald-600">
                              2nd Party ({swap.targetStaffName}): Accepted
                            </span>
                          ) : swap.peerStatus === 'declined' ? (
                            <span className="text-rose-600">
                              2nd Party ({swap.targetStaffName}): Declined
                            </span>
                          ) : (
                            <span className="text-amber-600">
                              Awaiting 2nd Party ({swap.targetStaffName})
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        {canFinalize ? (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => handleFinalizeSwap(swap)}
                            className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-bold transition cursor-pointer whitespace-nowrap"
                          >
                            {isBusy ? 'Applying…' : 'Approve & Apply to Rota'}
                          </button>
                        ) : (
                          <span
                            className={`text-xs font-bold ${
                              swap.adminStatus === 'Approved'
                                ? 'text-emerald-600'
                                : swap.adminStatus === 'Declined' || swap.peerStatus === 'declined'
                                ? 'text-rose-600'
                                : 'text-amber-600'
                            }`}
                          >
                            {swap.adminStatus === 'Approved'
                              ? 'Approved & Applied'
                              : swap.adminStatus === 'Declined' || swap.peerStatus === 'declined'
                              ? 'Declined'
                              : 'Pending Colleague'}
                          </span>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Duty Exchange Colleague & Date Popup Modal */}
      {activeSwapModalDate && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs no-print"
          onClick={() => setActiveSwapModalDate(null)}
        >
          <div
            className={`w-full max-w-lg rounded-3xl border shadow-2xl p-6 space-y-4 ${
              isNight ? 'bg-[#18202c] border-slate-700 text-slate-100' : 'bg-white border-slate-200 text-slate-900'
            }`}
            onClick={e => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-base font-black flex items-center gap-2">
                  <ArrowLeftRight size={17} className="text-indigo-500" />
                  Select Colleague &amp; Exchange Date
                </h3>
                <p className={`text-xs mt-0.5 tabular-nums ${isNight ? 'text-slate-400' : 'text-slate-500'}`}>
                  Your date: <strong>{activeSwapModalDate}</strong> · Current shift:{' '}
                  <strong className="font-mono">
                    {getShiftForMemberOnDate(selectedMember.id, activeSwapModalDate) || 'None'}
                  </strong>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setActiveSwapModalDate(null)}
                className={`p-1.5 rounded-xl transition cursor-pointer ${
                  isNight ? 'hover:bg-slate-800 text-slate-400' : 'hover:bg-slate-100 text-slate-500'
                }`}
              >
                <X size={17} />
              </button>
            </div>

            {/* Colleague Exchange Date Picker */}
            <div>
              <label className="block text-[11px] font-black uppercase tracking-wider text-slate-400 mb-1.5">
                Colleague&apos;s Exchange Date
              </label>
              <input
                type="date"
                value={swapDraftTargetDate}
                min={`${monthPrefix}01`}
                max={`${monthPrefix}${String(activePeriod.daysInMonth).padStart(2, '0')}`}
                onChange={e => setSwapDraftTargetDate(e.target.value)}
                className={`w-full px-3.5 py-2 rounded-xl border text-xs font-bold tabular-nums ${
                  isNight ? 'bg-[#11161f] border-slate-700 text-slate-100' : 'bg-slate-50 border-slate-200 text-slate-800'
                }`}
              />
            </div>

            {/* Search & Pick Colleague */}
            <div className="space-y-2">
              <label className="block text-[11px] font-black uppercase tracking-wider text-slate-400">
                Select Staff Member ({filteredSwapColleagues.length})
              </label>
              <div className="relative">
                <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  value={swapStaffSearch}
                  onChange={e => setSwapStaffSearch(e.target.value)}
                  placeholder="Search colleague by name or ID..."
                  className={`w-full pl-8 pr-3 py-2 rounded-xl border text-xs font-medium outline-none focus:ring-2 focus:ring-indigo-500/30 ${
                    isNight
                      ? 'bg-[#11161f] border-slate-700 text-slate-100 placeholder:text-slate-500'
                      : 'bg-slate-50 border-slate-200 text-slate-800 placeholder:text-slate-400'
                  }`}
                />
              </div>

              <div
                className={`max-h-56 overflow-y-auto rounded-2xl border divide-y ${
                  isNight ? 'border-slate-700 divide-slate-800' : 'border-slate-200 divide-slate-100'
                }`}
              >
                {filteredSwapColleagues.length === 0 ? (
                  <p className="p-4 text-xs text-slate-400 text-center">No matching colleagues found.</p>
                ) : (
                  filteredSwapColleagues.map(colleague => {
                    const isPicked = swapDraftStaffId === colleague.id;
                    const colleagueShift = getShiftForMemberOnDate(
                      colleague.id,
                      swapDraftTargetDate || activeSwapModalDate
                    );
                    return (
                      <button
                        key={colleague.id}
                        type="button"
                        onClick={() => {
                          setSwapDraftStaffId(colleague.id);
                          setSwapModalError('');
                        }}
                        className={`w-full px-3.5 py-2.5 text-left flex items-center justify-between gap-2 transition cursor-pointer ${
                          isPicked
                            ? 'bg-indigo-600 text-white'
                            : isNight
                            ? 'hover:bg-slate-800/80 text-slate-100'
                            : 'hover:bg-slate-50 text-slate-800'
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="text-xs font-bold truncate">{colleague.name}</div>
                          <div
                            className={`text-[10px] truncate ${
                              isPicked ? 'text-indigo-100' : 'text-slate-400'
                            }`}
                          >
                            {colleague.jobTitle || (isMsaMember(colleague) ? 'MSA' : colleague.isSenior ? 'Senior' : 'Junior')} · {colleague.id}
                          </div>
                        </div>
                        <span
                          className={`px-2 py-0.5 rounded-md text-[11px] font-mono font-black shrink-0 ${
                            isPicked
                              ? 'bg-white/20 text-white'
                              : isNight
                              ? 'bg-slate-800 text-slate-200'
                              : 'bg-slate-100 text-slate-700'
                          }`}
                        >
                          {colleagueShift || '—'}
                        </span>
                      </button>
                    );
                  })
                )}
              </div>
            </div>

            {swapModalError && (
              <p role="alert" className="text-xs font-bold text-rose-600">
                {swapModalError}
              </p>
            )}

            <div className="flex items-center justify-between gap-2 pt-2">
              {swapSelections[activeSwapModalDate] ? (
                <button
                  type="button"
                  onClick={() => handleRemoveSwapSelection(activeSwapModalDate)}
                  className="px-3.5 py-2 rounded-xl text-xs font-bold text-rose-600 hover:bg-rose-50 cursor-pointer"
                >
                  Remove Date
                </button>
              ) : (
                <span />
              )}
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setActiveSwapModalDate(null)}
                  className={`px-4 py-2 rounded-xl text-xs font-bold border cursor-pointer ${
                    isNight
                      ? 'border-slate-700 text-slate-300 hover:bg-slate-800'
                      : 'border-slate-200 text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleConfirmSwapSelection}
                  className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-black uppercase cursor-pointer"
                >
                  Save Exchange
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {isLicenseModalOpen && (
        <StaffLicenseCardModal
          staffMember={selectedMember}
          wardName={config.wardName || 'Ward 208'}
          onClose={() => setIsLicenseModalOpen(false)}
        />
      )}
    </div>
  );
};

export default AdminDutyCardView;
