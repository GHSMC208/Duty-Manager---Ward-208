import React, { useState, useMemo, useEffect } from 'react';
import { motion } from 'motion/react';
import { 
  Mail, 
  Lock, 
  Unlock,
  UserCheck, 
  LogOut, 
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
  ChevronRight,
  User,
  HeartHandshake,
  KeyRound,
  Table2,
  CreditCard,
  Image as ImageIcon,
  X,
  CalendarRange,
  Share2
} from 'lucide-react';
import { StaffMember, RosterConfig, Assignment, ShiftType, ThemeType, UserAccount, DutyExchangeRequest, AppNotification, AnnualLeavePlanData } from '../types';
import { MONTHS, THEME_SHIFT_STYLES, ALL_SUMMARY_SHIFT_CODES } from '../constants';
import { CardLayout } from './StaffCardsView';
import { StaffLicenseCardModal } from './StaffLicenseCardModal';
import { PasswordAuthModal, PendingAuthUser } from './PasswordAuthModal';
import { AnnualLeavePlanView } from './AnnualLeavePlanView';
import { isMsaMember } from '../utils/sequenceRules';
import { shareDutyCardAsImage } from '../utils/dutyCardImage';

type PortalDutyRequestCode = 'W' | '1' | '2' | '3';

const PORTAL_DUTY_CODE_OPTIONS: Array<{
  code: PortalDutyRequestCode;
  shortName: string;
  shiftType: ShiftType;
  buttonClass: string;
  activeButtonClass: string;
  badgeClass: string;
  submittedBadgeClass: string;
  cellClass: string;
}> = [
  {
    code: 'W',
    shortName: 'Off',
    shiftType: ShiftType.RequestedOff,
    buttonClass: 'bg-emerald-50 hover:bg-emerald-600 text-emerald-800 hover:text-white border-emerald-200 hover:border-emerald-600',
    activeButtonClass: 'bg-emerald-600 text-white border-emerald-700 ring-2 ring-emerald-300',
    badgeClass: 'bg-emerald-600 text-white',
    submittedBadgeClass: 'bg-emerald-100 text-emerald-800 border border-emerald-300',
    cellClass: 'bg-emerald-50 border-emerald-500 ring-2 ring-emerald-300/70 text-emerald-950'
  },
  {
    code: '1',
    shortName: 'Morning',
    shiftType: ShiftType.RequestedMorning,
    buttonClass: 'bg-sky-50 hover:bg-sky-600 text-sky-800 hover:text-white border-sky-200 hover:border-sky-600',
    activeButtonClass: 'bg-sky-600 text-white border-sky-700 ring-2 ring-sky-300',
    badgeClass: 'bg-sky-600 text-white',
    submittedBadgeClass: 'bg-sky-100 text-sky-800 border border-sky-300',
    cellClass: 'bg-sky-50 border-sky-500 ring-2 ring-sky-300/70 text-sky-950'
  },
  {
    code: '2',
    shortName: 'Evening',
    shiftType: ShiftType.RequestedEvening,
    buttonClass: 'bg-amber-50 hover:bg-amber-500 text-amber-900 hover:text-white border-amber-200 hover:border-amber-500',
    activeButtonClass: 'bg-amber-500 text-white border-amber-600 ring-2 ring-amber-300',
    badgeClass: 'bg-amber-500 text-white',
    submittedBadgeClass: 'bg-amber-100 text-amber-900 border border-amber-300',
    cellClass: 'bg-amber-50 border-amber-500 ring-2 ring-amber-300/70 text-amber-950'
  },
  {
    code: '3',
    shortName: 'Night',
    shiftType: ShiftType.RequestedNight,
    buttonClass: 'bg-indigo-50 hover:bg-indigo-600 text-indigo-900 hover:text-white border-indigo-200 hover:border-indigo-600',
    activeButtonClass: 'bg-indigo-600 text-white border-indigo-700 ring-2 ring-indigo-300',
    badgeClass: 'bg-indigo-600 text-white',
    submittedBadgeClass: 'bg-indigo-100 text-indigo-800 border border-indigo-300',
    cellClass: 'bg-indigo-50 border-indigo-500 ring-2 ring-indigo-300/70 text-indigo-950'
  }
];

const PORTAL_DUTY_CODE_MAP: Record<PortalDutyRequestCode, (typeof PORTAL_DUTY_CODE_OPTIONS)[number]> = {
  W: PORTAL_DUTY_CODE_OPTIONS[0],
  '1': PORTAL_DUTY_CODE_OPTIONS[1],
  '2': PORTAL_DUTY_CODE_OPTIONS[2],
  '3': PORTAL_DUTY_CODE_OPTIONS[3]
};

const PORTAL_SHORT_WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

function shiftToPortalDutyCode(shift: ShiftType): PortalDutyRequestCode | null {
  if (shift === ShiftType.RequestedOff || shift === ShiftType.Off) return 'W';
  if (shift === ShiftType.RequestedMorning || shift === ShiftType.Morning) return '1';
  if (shift === ShiftType.RequestedEvening || shift === ShiftType.Evening) return '2';
  if (shift === ShiftType.RequestedNight || shift === ShiftType.Night) return '3';
  return null;
}

interface StaffPortalProps {
  staff: StaffMember[];
  config: RosterConfig;
  assignments: Assignment[];
  onUpdateAssignment: (staffId: string, date: string, shift: ShiftType) => void;
  appTheme?: ThemeType;
  loggedInStaffId?: string | null;
  onLogin?: (staffId: string) => void;
  onLogout?: () => void;
  onSwitchTab?: (tab: any) => void;
  onUpdateStaff?: (staffId: string, updates: Partial<StaffMember>) => void;

  currentUser?: UserAccount;
  exchangeRequests?: DutyExchangeRequest[];
  notifications?: AppNotification[];
  onRequestExchange?: (params: {
    requestor: StaffMember;
    target: StaffMember;
    type: 'swap' | 'transfer';
    requestorDate: string;
    requestorShift: ShiftType;
    targetDate?: string;
    targetShift?: ShiftType;
    reason?: string;
  }) => void;
  onPeerRespondExchange?: (requestId: string, accept: boolean, note?: string) => void;
  onWsRespondExchange?: (requestId: string, approve: boolean, note?: string) => void;
  onMarkNotificationRead?: (notificationId: string) => void;
  onClearNotifications?: () => void;
  onUpdateConfig?: (newConfig: RosterConfig) => void;
  annualLeavePlan?: AnnualLeavePlanData;
}

export const StaffPortal: React.FC<StaffPortalProps> = ({
  staff,
  config,
  assignments,
  onUpdateAssignment,
  appTheme = 'Professional',
  loggedInStaffId,
  onLogin,
  onLogout,
  onSwitchTab,
  currentUser,
  exchangeRequests = [],
  notifications = [],
  onRequestExchange,
  onPeerRespondExchange,
  onWsRespondExchange,
  onMarkNotificationRead,
  onClearNotifications,
  onUpdateConfig,
  onUpdateStaff,
  annualLeavePlan
}) => {
  // Local sign-in state
  const [inputEmail, setInputEmail] = useState('');
  const [inputPin, setInputPin] = useState('');
  const [authError, setAuthError] = useState<string | null>(null);
  const [activeSubTab, setActiveSubTab] = useState<'card' | 'schedule' | 'annual_leave' | 'requests'>('card');
  const [copiedSuccess, setCopiedSuccess] = useState(false);
  const [sharingPicture, setSharingPicture] = useState(false);
  const [sharePictureMsg, setSharePictureMsg] = useState<string | null>(null);
  const [cardColorMode, setCardColorMode] = useState<'ClassicRetro' | 'AppTheme'>('ClassicRetro');
  const [isLicenseCardModalOpen, setIsLicenseCardModalOpen] = useState<boolean>(false);

  // Shift Request Form state
  const [requestCategory, setRequestCategory] = useState<'next_month' | 'next_released_exchange' | 'current_month_exchange'>('next_month');
  const [requestDates, setRequestDates] = useState<string[]>([]);
  const [requestDateCodes, setRequestDateCodes] = useState<Record<string, PortalDutyRequestCode>>({});
  const [activeRequestPopupDate, setActiveRequestPopupDate] = useState<string | null>(null);
  const [requestSingleDate, setRequestSingleDate] = useState<string>('');
  const [requestShift, setRequestShift] = useState<ShiftType>(ShiftType.RequestedOff);
  const [requestNote, setRequestNote] = useState<string>('');
  const [requestSubmittedMsg, setRequestSubmittedMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!activeRequestPopupDate) return;
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') setActiveRequestPopupDate(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeRequestPopupDate]);

  // Current Month Duty Exchange state
  const [exchangeMyDate, setExchangeMyDate] = useState<string>('');
  const [exchangeTargetStaffId, setExchangeTargetStaffId] = useState<string>('');
  const [exchangeType, setExchangeType] = useState<'swap' | 'transfer'>('swap');
  const [exchangeTargetDate, setExchangeTargetDate] = useState<string>('');
  const [exchangeReason, setExchangeReason] = useState<string>('');
  const [exchangeSubmittedMsg, setExchangeSubmittedMsg] = useState<string | null>(null);

  const [exchangeLogs, setExchangeLogs] = useState<Array<{
    id: string;
    date1: string;
    shift1: ShiftType;
    staff1Id: string;
    staff1Name: string;
    date2?: string;
    shift2?: ShiftType;
    staff2Id: string;
    staff2Name: string;
    type: 'swap' | 'transfer';
    reason?: string;
    timestamp: string;
  }>>([]);

  // Roster Month Selection & 5 Days Prior Rule state
  const [selectedViewPeriod, setSelectedViewPeriod] = useState<'previous' | 'current' | 'next'>('current');
  const [simulate5DaysPrior, setSimulate5DaysPrior] = useState<boolean>(false);

  // Date constants and math for current config month
  const monthIdx = useMemo(() => {
    const idx = MONTHS.indexOf(config.month);
    return idx === -1 ? 0 : idx;
  }, [config.month]);

  const daysInMonth = useMemo(() => {
    return new Date(config.year, monthIdx + 1, 0).getDate();
  }, [config.year, monthIdx]);

  const startDayOfWeek = useMemo(() => {
    return new Date(config.year, monthIdx, 1).getDay();
  }, [config.year, monthIdx]);

  // Calculate Previous Month info
  const prevMonthInfo = useMemo(() => {
    const currentIdx = MONTHS.indexOf(config.month);
    const validIdx = currentIdx === -1 ? 0 : currentIdx;
    if (validIdx === 0) {
      return { month: 'December', year: config.year - 1, monthIdx: 11 };
    }
    return { month: MONTHS[validIdx - 1], year: config.year, monthIdx: validIdx - 1 };
  }, [config.month, config.year]);

  // Calculate Next Month info
  const nextMonthInfo = useMemo(() => {
    const currentIdx = MONTHS.indexOf(config.month);
    const validIdx = currentIdx === -1 ? 11 : currentIdx;
    if (validIdx === 11) {
      return { month: 'January', year: config.year + 1, monthIdx: 0 };
    }
    return { month: MONTHS[validIdx + 1], year: config.year, monthIdx: validIdx + 1 };
  }, [config.month, config.year]);

  // Target month details for advance shift/leave requests (always next unreleased month)
  const targetMonthDetails = useMemo(() => {
    if (config.isNextMonthDeployed) {
      const mIdx = nextMonthInfo.monthIdx === 11 ? 0 : nextMonthInfo.monthIdx + 1;
      const yr = nextMonthInfo.monthIdx === 11 ? nextMonthInfo.year + 1 : nextMonthInfo.year;
      return {
        month: MONTHS[mIdx],
        year: yr,
        monthIdx: mIdx,
        daysInMonth: new Date(yr, mIdx + 1, 0).getDate()
      };
    }
    const days = new Date(nextMonthInfo.year, nextMonthInfo.monthIdx + 1, 0).getDate();
    return {
      month: nextMonthInfo.month,
      year: nextMonthInfo.year,
      monthIdx: nextMonthInfo.monthIdx,
      daysInMonth: days
    };
  }, [nextMonthInfo, config.isNextMonthDeployed]);

  const exchangeMonthDetails = useMemo(() => {
    if (requestCategory === 'next_released_exchange' && config.isNextMonthDeployed) {
      return {
        month: nextMonthInfo.month,
        year: nextMonthInfo.year,
        monthIdx: nextMonthInfo.monthIdx,
        daysInMonth: new Date(nextMonthInfo.year, nextMonthInfo.monthIdx + 1, 0).getDate(),
        isNextReleased: true
      };
    }
    return {
      month: config.month,
      year: config.year,
      monthIdx,
      daysInMonth,
      isNextReleased: false
    };
  }, [requestCategory, config.isNextMonthDeployed, config.month, config.year, monthIdx, daysInMonth, nextMonthInfo]);

  useEffect(() => {
    if (requestCategory === 'next_released_exchange' && !config.isNextMonthDeployed) {
      setRequestCategory('next_month');
      setExchangeMyDate('');
      setExchangeTargetDate('');
    }
  }, [requestCategory, config.isNextMonthDeployed]);

  // Specified Deployment Date & 5 Days Prior Rule calculations for regular staff and HAs
  const todayDay = useMemo(() => new Date().getDate(), []);
  const unlockDay = useMemo(() => Math.max(1, daysInMonth - 4), [daysInMonth]); // Day 27 for 31-day month, Day 26 for 30-day month
  const is5DaysPriorReached = useMemo(() => todayDay >= unlockDay, [todayDay, unlockDay]);

  const todayStr = useMemo(() => new Date().toISOString().split('T')[0], []);
  const specifiedDeployDate = useMemo(() => {
    if (config.nextMonthDeployDate) return config.nextMonthDeployDate;
    const mStr = (monthIdx + 1).toString().padStart(2, '0');
    return `${config.year}-${mStr}-25`;
  }, [config.nextMonthDeployDate, config.year, monthIdx]);

  const isDeployDateReached = useMemo(() => todayStr >= specifiedDeployDate, [todayStr, specifiedDeployDate]);

  const nextMonthPrefix = useMemo(() => `${nextMonthInfo.year}-${(nextMonthInfo.monthIdx + 1).toString().padStart(2, '0')}-`, [nextMonthInfo]);
  const isNextMonthGenerated = useMemo(() => assignments.some(a => a.date.startsWith(nextMonthPrefix)), [assignments, nextMonthPrefix]);

  const isNextMonthUnlocked = useMemo(() => {
    return !!(
      config.isNextMonthDeployed || 
      isDeployDateReached || 
      is5DaysPriorReached || 
      simulate5DaysPrior || 
      currentUser?.role === 'nurse_supervisor' ||
      currentUser?.role === 'admin'
    );
  }, [config.isNextMonthDeployed, isDeployDateReached, is5DaysPriorReached, simulate5DaysPrior, currentUser]);

  // Active display month metadata (Previous Month vs Current Month vs Next Month if unlocked)
  const activeDisplayMonthInfo = useMemo(() => {
    if (selectedViewPeriod === 'previous') {
      const prevDays = new Date(prevMonthInfo.year, prevMonthInfo.monthIdx + 1, 0).getDate();
      return {
        month: prevMonthInfo.month,
        year: prevMonthInfo.year,
        monthIdx: prevMonthInfo.monthIdx,
        daysInMonth: prevDays,
        startDayOfWeek: new Date(prevMonthInfo.year, prevMonthInfo.monthIdx, 1).getDay(),
        isPrevMonth: true,
        isNextMonth: false
      };
    }
    if (selectedViewPeriod === 'next' && isNextMonthUnlocked) {
      return {
        month: nextMonthInfo.month,
        year: nextMonthInfo.year,
        monthIdx: nextMonthInfo.monthIdx,
        daysInMonth: targetMonthDetails.daysInMonth,
        startDayOfWeek: new Date(nextMonthInfo.year, nextMonthInfo.monthIdx, 1).getDay(),
        isPrevMonth: false,
        isNextMonth: true
      };
    }
    return {
      month: config.month,
      year: config.year,
      monthIdx: monthIdx,
      daysInMonth: daysInMonth,
      startDayOfWeek: startDayOfWeek,
      isPrevMonth: false,
      isNextMonth: false
    };
  }, [selectedViewPeriod, isNextMonthUnlocked, prevMonthInfo, nextMonthInfo, targetMonthDetails, config.month, config.year, monthIdx, daysInMonth, startDayOfWeek]);

  const activeConfig: RosterConfig = useMemo(() => ({
    ...config,
    month: activeDisplayMonthInfo.month,
    year: activeDisplayMonthInfo.year
  }), [config, activeDisplayMonthInfo]);

  // Day expansion state for "Who's working with me"
  const [expandedDate, setExpandedDate] = useState<string | null>(null);
  const [pendingAuthUser, setPendingAuthUser] = useState<PendingAuthUser | null>(null);
  const [isPasswordModalOpen, setIsPasswordModalOpen] = useState(false);

  // Selected staff object if logged in (auto-matches currentUser by staffMemberId, email, or name)
  const currentStaff = useMemo(() => {
    if (loggedInStaffId) {
      const byLoggedId = staff.find(s => s.id === loggedInStaffId);
      if (byLoggedId) return byLoggedId;
    }
    if (currentUser?.role === 'staff') {
      if (currentUser.staffMemberId) {
        const byMemberId = staff.find(s => s.id.toLowerCase() === currentUser.staffMemberId!.toLowerCase());
        if (byMemberId) return byMemberId;
      }
      if (currentUser.email) {
        const cleanEmail = currentUser.email.trim().toLowerCase();
        const byEmail = staff.find(s => (s.email || '').trim().toLowerCase() === cleanEmail);
        if (byEmail) return byEmail;
      }
      if (currentUser.name) {
        const cleanName = currentUser.name.trim().toLowerCase();
        const byName = staff.find(s => s.name.trim().toLowerCase() === cleanName);
        if (byName) return byName;
      }
    }
    return null;
  }, [staff, loggedInStaffId, currentUser]);

  // Quick sign in helper for demo testing
  const handleQuickSignIn = (member: StaffMember) => {
    setAuthError(null);
    setPendingAuthUser({
      id: member.id,
      name: member.name,
      email: member.email || `${member.id.toLowerCase()}@hospitals.gov.bh`,
      role: 'staff',
      nurseDesignation: member.isHa ? 'MSA' : 'SN',
      jobTitle: member.jobTitle || (member.isHa ? 'Medical Service Aid' : 'Staff Nurse'),
      staffMemberId: member.id,
      staffMember: member
    });
    setIsPasswordModalOpen(true);
  };

  // Handle email sign in submission
  const handleSignIn = (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    const cleanEmail = inputEmail.trim().toLowerCase();

    if (!cleanEmail) {
      setAuthError('Please enter your hospital email address.');
      return;
    }

    const matchedStaff = staff.find(s => 
      (s.email && s.email.trim().toLowerCase() === cleanEmail) ||
      s.id.toLowerCase() === cleanEmail
    );

    if (matchedStaff) {
      handleQuickSignIn(matchedStaff);
      setInputEmail('');
      setInputPin('');
    } else {
      setAuthError(`No staff member found with email "${cleanEmail}". Please check your email or select a demo staff member below.`);
    }
  };

  const handleSuccessStaffLogin = (authUser: PendingAuthUser) => {
    setIsPasswordModalOpen(false);
    if (onLogin && authUser.staffMemberId) {
      onLogin(authUser.staffMemberId);
    }
  };

  // Calendar grid template structure for CardLayout
  const gridCellsTemplate = useMemo(() => {
    const paddingBefore = Array.from({ length: activeDisplayMonthInfo.startDayOfWeek }, (_, i) => ({
      isPadding: true,
      dayNum: null,
      dateStr: null
    }));

    const dayCells = Array.from({ length: activeDisplayMonthInfo.daysInMonth }, (_, i) => {
      const d = i + 1;
      const dateStr = `${activeDisplayMonthInfo.year}-${(activeDisplayMonthInfo.monthIdx + 1).toString().padStart(2, '0')}-${d.toString().padStart(2, '0')}`;
      return {
        isPadding: false,
        dayNum: d,
        dateStr
      };
    });

    const totalCells = paddingBefore.length + dayCells.length;
    const remainingCells = (7 - (totalCells % 7)) % 7;
    
    const paddingAfter = Array.from({ length: remainingCells }, (_, i) => ({
      isPadding: true,
      dayNum: null,
      dateStr: null
    }));

    return [...paddingBefore, ...dayCells, ...paddingAfter];
  }, [activeDisplayMonthInfo]);

  // Active monthly assignments for current logged in staff
  const staffAssignments = useMemo(() => {
    if (!currentStaff) return [];
    const monthPrefix = `${activeDisplayMonthInfo.year}-${(activeDisplayMonthInfo.monthIdx + 1).toString().padStart(2, '0')}-`;
    return assignments.filter(a => a.staffId === currentStaff.id && a.date.startsWith(monthPrefix));
  }, [assignments, currentStaff, activeDisplayMonthInfo]);

  // Stats calculation
  const stats = useMemo(() => {
    let morning = 0, evening = 0, night = 0, off = 0, leave = 0, holiday = 0, onCall = 0, assignedDays = 0;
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

  // Print current staff duty card
  const handlePrintCard = () => {
    window.print();
  };

  // Share duty card as high-resolution PNG picture
  const handleShareCardPicture = async () => {
    if (!currentStaff || sharingPicture) return;
    setSharingPicture(true);
    setSharePictureMsg(null);
    const res = await shareDutyCardAsImage({
      member: currentStaff,
      config: activeConfig,
      rosterTitle: config.wardName || '208 CCU',
      footerText: config.cardFooterText?.trim() || `Done By ${config.wardName || 'Ward'}`,
      colorMode: cardColorMode,
      appTheme,
      gridCells: gridCellsTemplate,
      assignments: staffAssignments
    });
    setSharingPicture(false);
    if (res.message) {
      setSharePictureMsg(res.message);
      window.setTimeout(() => setSharePictureMsg(null), 4000);
    }
  };

  // Copy schedule summary text to clipboard
  const handleCopySchedule = () => {
    if (!currentStaff) return;
    let summary = `DUTY SCHEDULE CARD - ${currentStaff.name} (${currentStaff.id})\n`;
    summary += `Ward: ${config.wardName || '208 CCU'} | Period: ${activeDisplayMonthInfo.month} ${activeDisplayMonthInfo.year}\n`;
    summary += `--------------------------------------------------\n`;

    for (let day = 1; day <= activeDisplayMonthInfo.daysInMonth; day++) {
      const dateStr = `${activeDisplayMonthInfo.year}-${(activeDisplayMonthInfo.monthIdx + 1).toString().padStart(2, '0')}-${day.toString().padStart(2, '0')}`;
      const assignment = staffAssignments.find(a => a.date === dateStr);
      const shiftCode = assignment ? assignment.shift : ShiftType.None;
      const dayOfWeek = new Date(activeDisplayMonthInfo.year, activeDisplayMonthInfo.monthIdx, day).toLocaleDateString('en-US', { weekday: 'short' });
      summary += `${activeDisplayMonthInfo.month.substring(0, 3)} ${day.toString().padStart(2, '0')} (${dayOfWeek}): ${shiftCode}\n`;
    }

    navigator.clipboard.writeText(summary);
    setCopiedSuccess(true);
    setTimeout(() => setCopiedSuccess(false), 3000);
  };

  // Download iCalendar file (.ics)
  const handleDownloadICS = () => {
    if (!currentStaff) return;
    let icsContent = "BEGIN:VCALENDAR\nVERSION:2.0\nPRODID:-//AI Staff Rota Manager//Duty Card//EN\nCALSCALE:GREGORIAN\nMETHOD:PUBLISH\n";

    staffAssignments.forEach(a => {
      if (!a.shift || a.shift === ShiftType.None || a.shift === ShiftType.Off) return;

      const [yearStr, mStr, dStr] = a.date.split('-');
      let startTime = '070000';
      let endTime = '150000';
      let shiftTitle = 'Morning Shift';

      if ([ShiftType.Evening, ShiftType.EveningOnCall, ShiftType.RequestedEvening].includes(a.shift)) {
        startTime = '150000';
        endTime = '230000';
        shiftTitle = 'Evening Shift';
      } else if ([ShiftType.Night, ShiftType.NightOnCall, ShiftType.RequestedNight].includes(a.shift)) {
        startTime = '230000';
        endTime = '070000'; // next day
        shiftTitle = 'Night Shift';
      } else if (a.shift === ShiftType.Leave) {
        shiftTitle = 'On Leave';
      }

      const dtStart = `${yearStr}${mStr}${dStr}T${startTime}`;
      const dtEnd = `${yearStr}${mStr}${dStr}T${endTime}`;

      icsContent += "BEGIN:VEVENT\n";
      icsContent += `SUMMARY:Hospital Shift (${a.shift}) - ${shiftTitle}\n`;
      icsContent += `DTSTART:${dtStart}\n`;
      icsContent += `DTEND:${dtEnd}\n`;
      icsContent += `DESCRIPTION:Ward ${config.wardName || '208 CCU'} Duty Shift Assignment for ${currentStaff.name}\n`;
      icsContent += `LOCATION:Ward ${config.wardName || '208 CCU'}\n`;
      icsContent += "STATUS:CONFIRMED\n";
      icsContent += "END:VEVENT\n";
    });

    icsContent += "END:VCALENDAR";

    const blob = new Blob([icsContent], { type: 'text/calendar;charset=utf-8;' });
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.setAttribute("download", `${currentStaff.name.replace(/\s+/g, '_')}_duty_schedule_${config.month}_${config.year}.ics`);
    link.click();
  };

  // Submitted requests for current staff in target selected month
  const submittedRequestsForTargetMonth = useMemo(() => {
    if (!currentStaff) return [];
    const prefix = `${targetMonthDetails.year}-${(targetMonthDetails.monthIdx + 1).toString().padStart(2, '0')}-`;
    return assignments.filter(a => 
      a.staffId === currentStaff.id && 
      a.date.startsWith(prefix) && 
      [ShiftType.RequestedOff, ShiftType.RequestedMorning, ShiftType.RequestedEvening, ShiftType.RequestedNight, ShiftType.Leave, ShiftType.OtherLeave, ShiftType.CompensationLeave].includes(a.shift)
    );
  }, [assignments, currentStaff, targetMonthDetails]);

  const targetMonthPrefix = `${targetMonthDetails.year}-${(targetMonthDetails.monthIdx + 1).toString().padStart(2, '0')}-`;
  const selectedPortalDateCodeEntries = useMemo(
    () =>
      Object.entries(requestDateCodes)
        .filter(([date]) => date.startsWith(targetMonthPrefix))
        .sort(([a], [b]) => a.localeCompare(b)),
    [requestDateCodes, targetMonthPrefix]
  );

  // Submit Shift Request for single or multiple dates
  const handleShiftRequestSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentStaff) return;
    setActiveRequestPopupDate(null);

    if (selectedPortalDateCodeEntries.length === 0) {
      setRequestSubmittedMsg("Please click a date on the calendar and select a duty code (W, 1, 2, 3).");
      return;
    }

    selectedPortalDateCodeEntries.forEach(([dateStr, code]) => {
      onUpdateAssignment(currentStaff.id, dateStr, PORTAL_DUTY_CODE_MAP[code].shiftType);
    });

    setRequestSubmittedMsg(
      `Successfully submitted ${selectedPortalDateCodeEntries.length} duty request(s) for ${targetMonthDetails.month} ${targetMonthDetails.year}!`
    );
    setRequestDateCodes({});
    setRequestDates([]);
    setRequestSingleDate('');
    setTimeout(() => setRequestSubmittedMsg(null), 4000);
  };

  // Submit Current Month Duty Exchange / Shift Swap
  const handleDutyExchangeSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentStaff) return;
    if (!exchangeMyDate) {
      setExchangeSubmittedMsg("Please select your duty date in the current month for exchange.");
      return;
    }
    if (!exchangeTargetStaffId) {
      setExchangeSubmittedMsg("Please select a colleague to exchange duty with.");
      return;
    }

    const targetStaffMember = staff.find(s => s.id === exchangeTargetStaffId);
    if (!targetStaffMember) return;

    // Find current staff shift on exchangeMyDate
    const myShiftObj = assignments.find(a => a.staffId === currentStaff.id && a.date === exchangeMyDate);
    const myShift = myShiftObj ? myShiftObj.shift : ShiftType.None;

    const targetDate = exchangeTargetDate || exchangeMyDate;
    const targetShiftObj = assignments.find(a => a.staffId === targetStaffMember.id && a.date === targetDate);
    const targetShift = targetShiftObj ? targetShiftObj.shift : ShiftType.None;

    if (onRequestExchange) {
      onRequestExchange({
        requestor: currentStaff,
        target: targetStaffMember,
        type: exchangeType,
        requestorDate: exchangeMyDate,
        requestorShift: myShift,
        targetDate: targetDate,
        targetShift: targetShift,
        reason: exchangeReason
      });

      setExchangeSubmittedMsg(
        `Duty Exchange Request Submitted! An in-app application and email notification have been sent to ${targetStaffMember.name} (${targetStaffMember.email || targetStaffMember.id.toLowerCase() + '@hospitals.gov.bh'}). Once ${targetStaffMember.name} accepts, the Ward Supervisor will receive an email & application notification for final approval.`
      );
    } else {
      // Fallback direct execution
      if (exchangeType === 'swap') {
        onUpdateAssignment(currentStaff.id, exchangeMyDate, targetShift !== ShiftType.None ? targetShift : ShiftType.Morning);
        onUpdateAssignment(targetStaffMember.id, exchangeMyDate, myShift !== ShiftType.None ? myShift : ShiftType.Morning);
        if (targetDate !== exchangeMyDate) {
          onUpdateAssignment(currentStaff.id, targetDate, targetShift !== ShiftType.None ? targetShift : ShiftType.Morning);
          onUpdateAssignment(targetStaffMember.id, targetDate, myShift !== ShiftType.None ? myShift : ShiftType.Morning);
        }
      } else {
        onUpdateAssignment(currentStaff.id, exchangeMyDate, ShiftType.Off);
        onUpdateAssignment(targetStaffMember.id, exchangeMyDate, myShift !== ShiftType.None ? myShift : ShiftType.Morning);
      }
      setExchangeSubmittedMsg(`Duty Exchange successfully executed with ${targetStaffMember.name}!`);
    }

    setExchangeMyDate('');
    setExchangeTargetDate('');
    setExchangeReason('');
    setTimeout(() => setExchangeSubmittedMsg(null), 6000);
  };

  const handleRevertExchange = (logId: string) => {
    const log = exchangeLogs.find(l => l.id === logId);
    if (!log) return;

    if (log.type === 'swap') {
      onUpdateAssignment(log.staff1Id, log.date1, log.shift1);
      onUpdateAssignment(log.staff2Id, log.date1, log.shift2 || ShiftType.None);
      if (log.date2 && log.date2 !== log.date1) {
        onUpdateAssignment(log.staff1Id, log.date2, ShiftType.None);
        onUpdateAssignment(log.staff2Id, log.date2, log.shift2 || ShiftType.None);
      }
    } else {
      onUpdateAssignment(log.staff1Id, log.date1, log.shift1);
      onUpdateAssignment(log.staff2Id, log.date1, ShiftType.None);
    }

    setExchangeLogs(prev => prev.filter(l => l.id !== logId));
    setExchangeSubmittedMsg("Duty exchange reverted! Original shift assignments restored on rota.");
  };

  // Helper for shift timing description
  const getShiftTimeLabel = (shift: ShiftType) => {
    if ([ShiftType.Morning, ShiftType.MorningSpecial, ShiftType.MorningOnCall, ShiftType.RequestedMorning].includes(shift)) {
      return '07:00 - 15:00 (8 hrs)';
    }
    if ([ShiftType.Evening, ShiftType.EveningOnCall, ShiftType.RequestedEvening].includes(shift)) {
      return '15:00 - 23:00 (8 hrs)';
    }
    if ([ShiftType.Night, ShiftType.NightOnCall, ShiftType.RequestedNight].includes(shift)) {
      return '23:00 - 07:00 (8 hrs)';
    }
    if ([ShiftType.Off, ShiftType.RequestedOff].includes(shift)) {
      return 'Scheduled Off Day';
    }
    if ([ShiftType.Leave, ShiftType.OtherLeave, ShiftType.CompensationLeave].includes(shift)) {
      return 'Approved Leave';
    }
    if (shift === ShiftType.PublicHoliday) {
      return 'Public Holiday';
    }
    return 'No Shift Assigned';
  };

  // IF NOT SIGNED IN: Render Login Screen
  if (!currentStaff) {
    return (
      <div className="max-w-2xl mx-auto py-6 px-4 space-y-8">
        {/* Banner Card */}
        <div className="bg-gradient-to-br from-slate-900 via-indigo-950 to-slate-900 text-white p-8 rounded-3xl shadow-2xl relative overflow-hidden border border-indigo-800/40">
          <div className="absolute top-0 right-0 w-64 h-64 bg-indigo-500/10 rounded-full blur-3xl pointer-events-none" />
          
          <div className="flex items-center gap-3 mb-3">
            <div className="p-2.5 bg-indigo-500/20 text-indigo-400 rounded-2xl border border-indigo-500/30">
              <ShieldCheck size={28} />
            </div>
            <div>
              <span className="text-[10px] font-black uppercase tracking-widest text-indigo-400 bg-indigo-950/80 px-2.5 py-0.5 rounded-full border border-indigo-800/60">
                Staff Duty Privilege Portal
              </span>
              <h2 className="text-2xl font-black text-white tracking-tight mt-0.5">Staff Email Sign In</h2>
            </div>
          </div>
          
          <p className="text-xs text-slate-300 leading-relaxed max-w-lg">
            Sign in with your registered hospital email address to view your personal duty schedule card, monthly shift details, print your rota, and submit shift preferences.
          </p>
        </div>

        {/* Sign In Form */}
        <div className="bg-white p-6 sm:p-8 rounded-3xl border border-slate-200 shadow-xl space-y-6">
          <form onSubmit={handleSignIn} className="space-y-5">
            <div>
              <label className="block text-xs font-black text-slate-700 uppercase tracking-wider mb-2">
                Registered Hospital Email Address
              </label>
              <div className="relative">
                <input 
                  type="email"
                  value={inputEmail}
                  onChange={(e) => setInputEmail(e.target.value)}
                  placeholder="e.g. ialhadi@hospitals.gov.bh"
                  className="w-full pl-11 pr-4 py-3 bg-slate-50 border border-slate-200 rounded-2xl text-sm font-semibold text-slate-800 focus:bg-white focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500 outline-none transition-all"
                />
                <Mail size={18} className="absolute left-4 top-3.5 text-slate-400" />
              </div>
            </div>

            <div>
              <div className="flex justify-between items-center mb-2">
                <label className="block text-xs font-black text-slate-700 uppercase tracking-wider">
                  Security Passcode / PIN <span className="text-slate-400 font-medium text-[10px] lowercase">(optional)</span>
                </label>
                <span className="text-[10px] font-bold text-indigo-600">Default: 1234</span>
              </div>
              <div className="relative">
                <input 
                  type="password"
                  value={inputPin}
                  onChange={(e) => setInputPin(e.target.value)}
                  placeholder="••••"
                  maxLength={6}
                  className="w-full pl-11 pr-4 py-3 bg-slate-50 border border-slate-200 rounded-2xl text-sm font-semibold text-slate-800 focus:bg-white focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500 outline-none transition-all"
                />
                <KeyRound size={18} className="absolute left-4 top-3.5 text-slate-400" />
              </div>
            </div>

            {authError && (
              <div className="p-4 bg-rose-50 border border-rose-200 text-rose-700 rounded-2xl text-xs font-semibold flex items-start gap-2.5 animate-shake">
                <AlertCircle size={18} className="shrink-0 mt-0.5" />
                <span>{authError}</span>
              </div>
            )}

            <button
              type="submit"
              className="w-full py-3.5 bg-indigo-600 text-white rounded-2xl font-black text-sm hover:bg-indigo-700 transition-all shadow-lg shadow-indigo-600/20 flex items-center justify-center gap-2 uppercase tracking-wider"
            >
              <UserCheck size={18} />
              Sign In to View My Duty Card
            </button>
          </form>

          {/* Quick Demo Sign-In Selector */}
          <div className="pt-6 border-t border-slate-100 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-black text-slate-400 uppercase tracking-wider flex items-center gap-1.5">
                <Sparkles size={14} className="text-amber-500" />
                Quick Demo Sign-In (Click any staff email):
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-48 overflow-y-auto pr-1">
              {staff.map(member => (
                <button
                  key={member.id}
                  onClick={() => handleQuickSignIn(member)}
                  className="flex items-center justify-between p-3 bg-slate-50 hover:bg-indigo-50/70 border border-slate-200 hover:border-indigo-200 rounded-2xl transition-all text-left group"
                >
                  <div className="min-w-0 pr-2">
                    <div className="font-bold text-xs text-slate-800 group-hover:text-indigo-900 truncate">
                      {member.name || `Staff ${member.id}`}
                    </div>
                    <div className="text-[10px] font-mono text-slate-400 truncate">
                      {member.email || `${member.id.toLowerCase()}@hospitals.gov.bh`}
                    </div>
                  </div>
                  <span className={`text-[9px] font-black px-2 py-0.5 rounded-full shrink-0 ${
                    member.isSenior 
                      ? 'bg-indigo-100 text-indigo-700' 
                      : 'bg-amber-100 text-amber-800'
                  }`}>
                    {member.isSenior ? 'Senior' : 'Junior'}
                  </span>
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>
    );
  }

  // SIGNED IN: Staff Duty Card Privilege Portal
  return (
    <div className="space-y-6">
      {/* Header Profile Bar */}
      <div className="bg-gradient-to-r from-slate-900 via-indigo-950 to-slate-900 text-white p-6 rounded-3xl shadow-xl flex flex-col md:flex-row justify-between items-start md:items-center gap-6 border border-indigo-800/40">
        <div className="flex items-center gap-4">
          <div className="relative shrink-0">
            {currentStaff.photoUrl ? (
              <img
                src={currentStaff.photoUrl}
                alt={currentStaff.name}
                className="w-16 h-16 rounded-2xl object-cover shadow-lg border-2 border-indigo-400/50"
              />
            ) : (
              <div
                className="w-16 h-16 bg-gradient-to-br from-indigo-500 to-purple-600 rounded-2xl flex items-center justify-center text-white font-black text-xl shadow-lg border border-white/20"
              >
                {currentStaff.name ? currentStaff.name.slice(0, 2).toUpperCase() : 'ST'}
              </div>
            )}
          </div>
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-xl font-black text-white">{currentStaff.name || `Staff ${currentStaff.id}`}</h2>
              {currentStaff.jobTitle && (
                <span className="px-2.5 py-0.5 bg-indigo-500/30 text-indigo-200 border border-indigo-400/30 rounded-full text-[11px] font-bold">
                  {currentStaff.jobTitle}
                </span>
              )}
              <span className="px-2.5 py-0.5 bg-emerald-500/20 text-emerald-400 border border-emerald-500/30 rounded-full text-[10px] font-black uppercase flex items-center gap-1">
                <CheckCircle2 size={10} /> Privileged Access
              </span>
              {currentStaff.isAuthorizedDutyApprover && (
                <span className="px-2.5 py-0.5 bg-amber-500/20 text-amber-300 border border-amber-400/40 rounded-full text-[10px] font-black uppercase flex items-center gap-1">
                  <ShieldCheck size={10} className="text-amber-400" /> WS Authorised Duty Approver
                </span>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-300 font-medium">
              <span>ID: <strong className="text-white font-mono">{currentStaff.id}</strong></span>
              <span>•</span>
              <span>Ward: <strong className="text-amber-300">{config.wardName || '208 CCU'}</strong></span>
              <span>•</span>
              <span>Email: <strong className="text-slate-200">{currentStaff.email || `${currentStaff.id}@hospitals.gov.bh`}</strong></span>
              {currentStaff.phone && (
                <>
                  <span>•</span>
                  <span>Phone: <strong className="text-slate-200">{currentStaff.phone}</strong></span>
                </>
              )}
              {currentStaff.licenseNumber && (
                <>
                  <span>•</span>
                  <span>License: <strong className="text-indigo-200 font-mono">{currentStaff.licenseNumber}</strong></span>
                </>
              )}
              {currentStaff.licenseExpiry && (
                <>
                  <span>•</span>
                  <span>Expires: <strong className="text-emerald-300 font-mono">{currentStaff.licenseExpiry}</strong></span>
                </>
              )}
              {currentStaff.joinDate && (
                <>
                  <span>•</span>
                  <span>Joined Service: <strong className="text-teal-200 font-mono">{currentStaff.joinDate}</strong></span>
                </>
              )}
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 w-full md:w-auto justify-end">
          {/* Official License Card Picture Button */}
          <button
            onClick={() => setIsLicenseCardModalOpen(true)}
            className={`px-3.5 py-2 rounded-xl text-xs font-black transition flex items-center gap-1.5 border shadow-md uppercase tracking-wider ${
              currentStaff.licenseCardUrl
                ? 'bg-emerald-600 hover:bg-emerald-500 text-white border-emerald-400/50 shadow-emerald-950/40 ring-2 ring-emerald-400/20'
                : 'bg-indigo-900/80 hover:bg-indigo-800 text-indigo-100 border-indigo-700/60'
            }`}
            title="View official verified License Card picture in high-resolution"
          >
            <CreditCard size={14} className={currentStaff.licenseCardUrl ? 'text-emerald-200' : 'text-indigo-300'} />
            <span>{currentStaff.licenseCardUrl ? 'Official License Card' : 'License Card'}</span>
            {currentStaff.licenseCardUrl ? (
              <span className="px-1.5 py-0.5 bg-emerald-300 text-emerald-950 text-[9px] font-black rounded-md leading-none">
                VIEW
              </span>
            ) : (
              <span className="text-[10px] text-slate-400 font-normal lowercase">
                (info)
              </span>
            )}
          </button>
        </div>
      </div>

      {/* Roster Month Selection Bar (Current Month vs Next Month 5-Days-Prior Rule) */}
      <div className="p-4 bg-white rounded-3xl border border-slate-200 shadow-sm flex flex-col sm:flex-row items-center justify-between gap-4 no-print">
        <div className="flex items-center gap-3 w-full sm:w-auto">
          <div className="p-2.5 bg-indigo-50 text-indigo-600 rounded-2xl border border-indigo-100 shrink-0">
            <CalendarIcon size={20} />
          </div>
          <div>
            <span className="text-[10px] font-black uppercase text-indigo-600 tracking-wider block">
              Duty Rota Viewing Period
            </span>
            <h3 className="text-sm font-black text-slate-800 flex items-center gap-2">
              <span>{activeDisplayMonthInfo.month} {activeDisplayMonthInfo.year}</span>
              {activeDisplayMonthInfo.isPrevMonth ? (
                <span className="px-2 py-0.5 bg-slate-100 text-slate-600 border border-slate-200 rounded-full text-[10px] font-extrabold uppercase">
                  Previous Month
                </span>
              ) : activeDisplayMonthInfo.isNextMonth ? (
                <span className="px-2 py-0.5 bg-amber-100 text-amber-900 border border-amber-300 rounded-full text-[10px] font-extrabold uppercase flex items-center gap-1">
                  <Sparkles size={10} className="text-amber-600" /> Next Month Duty
                </span>
              ) : (
                <span className="px-2 py-0.5 bg-slate-100 text-slate-700 border border-slate-200 rounded-full text-[10px] font-extrabold uppercase">
                  Current Active Month
                </span>
              )}
            </h3>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto justify-start sm:justify-end">
          {/* Previous Month Button */}
          <button
            type="button"
            onClick={() => setSelectedViewPeriod('previous')}
            className={`px-3.5 py-2 rounded-2xl text-xs font-black uppercase transition-all border flex items-center gap-1.5 ${
              selectedViewPeriod === 'previous'
                ? 'bg-slate-900 text-white border-slate-900 shadow-sm'
                : 'bg-slate-50 text-slate-700 hover:bg-slate-100 border-slate-200'
            }`}
          >
            <Clock size={14} />
            <span>{prevMonthInfo.month} {prevMonthInfo.year}</span>
            <span className={`px-1.5 py-0.5 text-[9px] font-extrabold rounded-md uppercase ${selectedViewPeriod === 'previous' ? 'bg-slate-700 text-slate-200' : 'bg-slate-200 text-slate-700'}`}>
              Previous
            </span>
          </button>

          {/* Current Month Button */}
          <button
            type="button"
            onClick={() => setSelectedViewPeriod('current')}
            className={`px-4 py-2 rounded-2xl text-xs font-black uppercase transition-all border flex items-center gap-1.5 ${
              selectedViewPeriod === 'current'
                ? 'bg-slate-900 text-white border-slate-900 shadow-sm'
                : 'bg-slate-50 text-slate-700 hover:bg-slate-100 border-slate-200'
            }`}
          >
            <Clock size={14} />
            {config.month} {config.year}
          </button>

          {/* Next Month Button with 5-Days-Prior Tag */}
          <button
            type="button"
            onClick={() => setSelectedViewPeriod('next')}
            className={`px-4 py-2 rounded-2xl text-xs font-black uppercase transition-all border flex items-center gap-1.5 ${
              selectedViewPeriod === 'next'
                ? 'bg-indigo-600 text-white border-indigo-600 shadow-sm'
                : 'bg-indigo-50 text-indigo-900 hover:bg-indigo-100 border-indigo-200'
            }`}
          >
            <Sparkles size={14} className="text-amber-400" />
            <span>{nextMonthInfo.month} {nextMonthInfo.year}</span>
            {isNextMonthUnlocked ? (
              <span className="px-1.5 py-0.5 bg-emerald-500 text-white text-[9px] font-extrabold rounded-md uppercase">
                Unlocked (5 Days Prior)
              </span>
            ) : (
              <span className="px-1.5 py-0.5 bg-amber-200 text-amber-900 text-[9px] font-extrabold rounded-md uppercase">
                Day {unlockDay} Unlock
              </span>
            )}
          </button>

          {/* Test 5-Days-Prior Simulation Toggle */}
          <button
            type="button"
            onClick={() => setSimulate5DaysPrior(!simulate5DaysPrior)}
            className={`px-3 py-2 rounded-2xl text-[10px] font-black uppercase transition-all border flex items-center gap-1 ${
              simulate5DaysPrior
                ? 'bg-emerald-600 text-white border-emerald-600'
                : 'bg-slate-100 text-slate-600 hover:bg-slate-200 border-slate-200'
            }`}
            title="Hospital Policy Test: Toggle 5 days prior next month duty view simulation"
          >
            <ShieldCheck size={12} />
            {simulate5DaysPrior ? '5 Days Prior Sim ON' : 'Test 5 Days Prior'}
          </button>
        </div>
      </div>

      {/* Policy Notification Banner when Next Month is selected */}
      {selectedViewPeriod === 'next' && !isNextMonthUnlocked && (
        <div className="bg-amber-50 border-2 border-amber-300 p-6 rounded-3xl shadow-sm space-y-4 text-amber-950">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="p-3 bg-amber-500 text-white rounded-2xl shadow-xs">
                <Lock size={22} />
              </div>
              <div>
                <span className="text-[10px] font-black uppercase tracking-widest text-amber-800 bg-amber-200/80 px-2.5 py-0.5 rounded-full border border-amber-300">
                  Hospital Policy • Rota Release Protocol
                </span>
                <h3 className="text-base font-black text-amber-950 mt-1">
                  Next Month ({nextMonthInfo.month} {nextMonthInfo.year}) Duty Rota Release Notice
                </h3>
              </div>
            </div>

            {(currentUser?.role === 'nurse_supervisor' || currentUser?.role === 'admin') && (
              <button
                type="button"
                onClick={() => {
                  if (onUpdateConfig) {
                    onUpdateConfig({ ...config, isNextMonthDeployed: true });
                  }
                }}
                className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-black uppercase tracking-wider rounded-2xl shadow-sm flex items-center gap-1.5 self-start sm:self-auto transition"
              >
                <Sparkles size={14} />
                Deploy Schedule to Staff Right Now
              </button>
            )}
          </div>

          <p className="text-xs text-amber-900 font-medium leading-relaxed">
            All regular nursing staff and Medical Service Aids (MSA) can view their next month duty schedule once generated by the Ward Supervisor and deployed on the <strong>specified deployment date ({specifiedDeployDate})</strong>.
          </p>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1 text-xs">
            <div className="p-3 bg-white/80 rounded-2xl border border-amber-200">
              <span className="text-[10px] font-black uppercase text-amber-600 block">Current Date</span>
              <span className="font-mono font-black text-amber-900 text-sm">{todayStr}</span>
            </div>
            <div className="p-3 bg-white/80 rounded-2xl border border-amber-200">
              <span className="text-[10px] font-black uppercase text-amber-600 block">Specified Deployment Date</span>
              <span className="font-mono font-black text-amber-900 text-sm">{specifiedDeployDate}</span>
            </div>
            <div className="p-3 bg-amber-100/80 rounded-2xl border border-amber-300 flex flex-col justify-between">
              <span className="text-[10px] font-black uppercase text-amber-800 block">Status</span>
              <span className="font-mono font-black text-amber-950 text-sm">
                {isNextMonthGenerated ? 'Generated (Pending Deploy Date)' : 'Awaiting WS Generation'}
              </span>
            </div>
          </div>

          <div className="pt-2 flex flex-col sm:flex-row items-center justify-between gap-3 border-t border-amber-200/80">
            <span className="text-[11px] text-amber-900 font-semibold italic">
              Want to preview next month's duty right now for testing? Click below to simulate the deployment window.
            </span>
            <button
              type="button"
              onClick={() => setSimulate5DaysPrior(true)}
              className="px-4 py-2 bg-amber-600 hover:bg-amber-700 text-white rounded-xl text-xs font-black uppercase tracking-wider transition shadow-sm flex items-center gap-1.5 shrink-0"
            >
              <Sparkles size={14} />
              Simulate Specified Release Window Now
            </button>
          </div>
        </div>
      )}

      {selectedViewPeriod === 'next' && isNextMonthUnlocked && (
        <div className="bg-emerald-50 border border-emerald-200 p-4 rounded-2xl text-emerald-900 text-xs font-bold flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <CheckCircle2 size={18} className="text-emerald-600 shrink-0" />
            <span>
              <strong>Next Month Duty Rota ({nextMonthInfo.month} {nextMonthInfo.year}) Unlocked & Deployed:</strong> All regular staff and Medical Service Aids (MSA) can now view their own next month duty schedule (Specified Deployment Date: {specifiedDeployDate}).
            </span>
          </div>
          <div className="flex items-center gap-2 self-start sm:self-auto shrink-0">
            {(currentUser?.role === 'nurse_supervisor' || currentUser?.role === 'admin') && (
              <button
                type="button"
                onClick={() => {
                  if (onUpdateConfig) {
                    onUpdateConfig({ ...config, isNextMonthDeployed: false });
                  }
                }}
                className="px-2.5 py-1 bg-amber-100 hover:bg-amber-200 text-amber-900 border border-amber-300 rounded-lg text-[10px] font-black uppercase transition"
                title="Re-lock schedule to draft mode"
              >
                Re-Lock Schedule
              </button>
            )}
            <span className="px-2.5 py-1 bg-emerald-600 text-white rounded-lg text-[10px] font-black uppercase">
              Deployed & Active
            </span>
          </div>
        </div>
      )}

      {/* Navigation Sub-Tabs inside Staff Portal */}
      <div className="grid grid-cols-2 sm:flex sm:flex-wrap gap-2 border-b border-slate-200 pb-3 no-print">
        <button
          onClick={() => setActiveSubTab('card')}
          className={`flex items-center justify-center sm:justify-start gap-1.5 sm:gap-2 px-3 sm:px-5 py-2.5 min-h-[42px] rounded-2xl text-[11px] sm:text-xs font-black uppercase transition-all whitespace-nowrap min-w-0 cursor-pointer ${
            activeSubTab === 'card'
              ? 'bg-indigo-600 text-white shadow-md'
              : 'bg-white text-slate-600 hover:bg-slate-100 border border-slate-200'
          }`}
        >
          <CalendarIcon size={15} className="shrink-0" />
          <span className="truncate">My Duty Card</span>
        </button>

        <button
          onClick={() => setActiveSubTab('schedule')}
          className={`flex items-center justify-center sm:justify-start gap-1.5 sm:gap-2 px-3 sm:px-5 py-2.5 min-h-[42px] rounded-2xl text-[11px] sm:text-xs font-black uppercase transition-all whitespace-nowrap min-w-0 cursor-pointer ${
            activeSubTab === 'schedule'
              ? 'bg-indigo-600 text-white shadow-md'
              : 'bg-white text-slate-600 hover:bg-slate-100 border border-slate-200'
          }`}
        >
          <FileText size={15} className="shrink-0" />
          <span className="truncate">Monthly Schedule</span>
        </button>

        {onSwitchTab && (
          <button
            type="button"
            onClick={() => onSwitchTab('Calendar')}
            className="flex items-center justify-center sm:justify-start gap-1.5 sm:gap-2 px-3 sm:px-5 py-2.5 min-h-[42px] rounded-2xl text-[11px] sm:text-xs font-black uppercase transition-all bg-white text-slate-600 hover:bg-slate-100 border border-slate-200 cursor-pointer whitespace-nowrap min-w-0"
          >
            <Table2 size={15} className="shrink-0" />
            <span className="truncate">Ward Rota Grid</span>
          </button>
        )}

        <button
          onClick={() => setActiveSubTab('annual_leave')}
          className={`flex items-center justify-center sm:justify-start gap-1.5 sm:gap-2 px-3 sm:px-5 py-2.5 min-h-[42px] rounded-2xl text-[11px] sm:text-xs font-black uppercase transition-all cursor-pointer whitespace-nowrap min-w-0 ${
            activeSubTab === 'annual_leave'
              ? 'bg-indigo-600 text-white shadow-md'
              : 'bg-white text-slate-600 hover:bg-slate-100 border border-slate-200'
          }`}
        >
          <CalendarRange size={15} className="shrink-0" />
          <span className="truncate">Annual Leave Plan</span>
        </button>

        <button
          onClick={() => setActiveSubTab('requests')}
          className={`col-span-2 sm:col-span-1 flex items-center justify-center sm:justify-start gap-1.5 sm:gap-2 px-3 sm:px-5 py-2.5 min-h-[42px] rounded-2xl text-[11px] sm:text-xs font-black uppercase transition-all whitespace-nowrap min-w-0 cursor-pointer ${
            activeSubTab === 'requests'
              ? 'bg-indigo-600 text-white shadow-md'
              : 'bg-white text-slate-600 hover:bg-slate-100 border border-slate-200'
          }`}
        >
          <Send size={15} className="shrink-0" />
          <span className="truncate">Request Shift / Leave</span>
        </button>
      </div>

      {/* SUB-TAB 1: MY DUTY CARD VIEW */}
      {activeSubTab === 'card' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5 sm:gap-6">
          {/* Main Duty Card Display */}
          <div className="lg:col-span-2 bg-slate-900/5 p-4 sm:p-6 rounded-3xl border border-slate-200 flex flex-col items-center justify-center space-y-5 sm:space-y-6">
            <div className="flex flex-col sm:flex-row justify-between items-center w-full max-w-md gap-3">
              <div className="text-center sm:text-left">
                <h3 className="font-black text-slate-800 text-sm uppercase tracking-wider">
                  Personal Duty Calendar Card
                </h3>
                <p className="text-xs text-slate-500 font-medium">Valid for {activeDisplayMonthInfo.month} {activeDisplayMonthInfo.year}</p>
              </div>

              <div className="flex items-center gap-2">
                <select
                  value={cardColorMode}
                  onChange={(e) => setCardColorMode(e.target.value as 'ClassicRetro' | 'AppTheme')}
                  className="px-3 py-1.5 bg-white border border-slate-200 rounded-xl text-xs font-bold text-slate-700 outline-none"
                >
                  <option value="ClassicRetro">Retro High-Contrast</option>
                  <option value="AppTheme">Current App Theme</option>
                </select>
              </div>
            </div>

            {/* Render High-Fidelity Card */}
            <div className="w-full flex justify-center py-3 sm:py-4 overflow-hidden">
              <div className="print-card-item transform scale-[1.12] sm:scale-125 my-3 sm:my-6 origin-center">
                <CardLayout 
                  member={currentStaff}
                  config={activeConfig}
                  rosterTitle={config.wardName || '208 CCU'}
                  footerText={config.cardFooterText?.trim() || `Done By ${config.wardName || 'Ward'}`}
                  colorMode={cardColorMode}
                  appTheme={appTheme}
                  gridCells={gridCellsTemplate}
                  assignments={assignments}
                />
              </div>
            </div>

            {/* Actions for Duty Card */}
            <div className="flex flex-wrap justify-center gap-3 w-full max-w-lg pt-4 border-t border-slate-200/80">
              <button
                type="button"
                onClick={handleShareCardPicture}
                disabled={sharingPicture}
                className="flex items-center gap-2 px-4 py-2.5 bg-teal-600 hover:bg-teal-700 disabled:opacity-60 text-white rounded-xl text-xs font-black shadow-md transition uppercase cursor-pointer whitespace-nowrap shrink-0"
              >
                <Share2 size={16} />
                {sharingPicture ? 'Preparing…' : 'Share as Picture'}
              </button>

              <button
                onClick={handlePrintCard}
                className="flex items-center gap-2 px-4 py-2.5 bg-rose-600 hover:bg-rose-700 text-white rounded-xl text-xs font-black shadow-md transition uppercase cursor-pointer whitespace-nowrap shrink-0"
              >
                <Printer size={16} />
                Print My Duty Card
              </button>

              <button
                onClick={handleDownloadICS}
                className="flex items-center gap-2 px-4 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-black shadow-md transition uppercase cursor-pointer whitespace-nowrap shrink-0"
              >
                <Download size={16} />
                Export to Calendar (.ics)
              </button>

              <button
                onClick={handleCopySchedule}
                className="flex items-center gap-2 px-4 py-2.5 bg-slate-800 hover:bg-slate-900 text-white rounded-xl text-xs font-black shadow-md transition uppercase cursor-pointer whitespace-nowrap shrink-0"
              >
                <Copy size={16} />
                {copiedSuccess ? 'Schedule Copied!' : 'Copy Summary'}
              </button>
            </div>
            {sharePictureMsg && (
              <p role="status" className="text-xs font-bold text-teal-700 text-center">
                {sharePictureMsg}
              </p>
            )}
          </div>

          {/* Side Summary & Instructions */}
          <div className="space-y-6">
            <div className="bg-white p-6 rounded-3xl border border-slate-200 shadow-sm space-y-4">
              <div className="flex items-center justify-between gap-2">
                <h3 className="font-bold text-xs uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
                  <Clock size={14} className="text-indigo-600" />
                  Monthly Duty Summary ({activeDisplayMonthInfo.month})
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
                        No shift codes scheduled in {activeDisplayMonthInfo.month} yet.
                      </p>
                    </div>
                  );
                }
                const getLimitHint = (code: ShiftType): string | null => {
                  if (code === ShiftType.Morning) return `Max: ${currentStaff.maxMorning}`;
                  if (code === ShiftType.Evening) return `Max: ${currentStaff.maxEvening}`;
                  if (code === ShiftType.Night) return `Max: ${currentStaff.maxNight}`;
                  if (code === ShiftType.Off) return `Target: ${currentStaff.maxOff || 10}`;
                  return null;
                };
                return (
                  <div className="grid grid-cols-2 gap-2.5 tabular-nums">
                    {activeCodes.map(code => {
                      const style = (THEME_SHIFT_STYLES[appTheme] || THEME_SHIFT_STYLES.Professional)[code];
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
              <ul className="text-xs text-indigo-900/80 space-y-2 leading-relaxed list-disc list-inside">
                <li>Export your shifts as an <strong>.ics calendar file</strong> and import directly into Google Calendar, Outlook, or Apple Calendar.</li>
                <li>Submit <strong>Shift & Off Requests</strong> for upcoming dates directly from the Request tab.</li>
                <li>Check who is scheduled on duty alongside you for any day of the month.</li>
              </ul>
            </div>
          </div>
        </div>
      )}

      {/* SUB-TAB 2: MONTHLY SCHEDULE LIST */}
      {activeSubTab === 'schedule' && (
        <div className="bg-white p-6 rounded-3xl border border-slate-200 shadow-sm space-y-4">
          <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-2">
            <div>
              <h3 className="text-base font-black text-slate-800">
                Monthly Duty Schedule List ({activeDisplayMonthInfo.month} {activeDisplayMonthInfo.year})
              </h3>
              <p className="text-xs text-slate-500">Day-by-day shift breakdown for {currentStaff.name}</p>
            </div>

            <div className="text-xs font-bold text-slate-600 bg-slate-100 px-3 py-1.5 rounded-xl">
              Total Duty Shifts: <strong>{stats.totalWorkShifts}</strong> | Off Days: <strong>{stats.off}</strong>
            </div>
          </div>

          <div className="overflow-x-auto border border-slate-200 rounded-2xl">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 text-slate-500 font-black uppercase text-[10px] border-b border-slate-200">
                <tr>
                  <th className="py-3 px-4">Date</th>
                  <th className="py-3 px-4">Day</th>
                  <th className="py-3 px-4">Assigned Shift</th>
                  <th className="py-3 px-4">Timing & Hours</th>
                  <th className="py-3 px-4">Co-Workers On Duty</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {Array.from({ length: activeDisplayMonthInfo.daysInMonth }, (_, i) => {
                  const day = i + 1;
                  const dateStr = `${activeDisplayMonthInfo.year}-${(activeDisplayMonthInfo.monthIdx + 1).toString().padStart(2, '0')}-${day.toString().padStart(2, '0')}`;
                  const dayOfWeek = new Date(activeDisplayMonthInfo.year, activeDisplayMonthInfo.monthIdx, day).toLocaleDateString('en-US', { weekday: 'short' });
                  const isWeekend = dayOfWeek === 'Sat' || dayOfWeek === 'Sun';
                  const isHoliday = config.holidays?.includes(dateStr);

                  const assignment = staffAssignments.find(a => a.date === dateStr);
                  const shiftCode = assignment ? assignment.shift : ShiftType.None;

                  // Find co-workers on same shift within the same duty rota (Nursing vs MSA)
                  const sameShiftCoWorkers = assignments
                    .filter(a => a.date === dateStr && a.shift === shiftCode && a.staffId !== currentStaff.id)
                    .map(a => staff.find(s => s.id === a.staffId))
                    .filter((cw): cw is StaffMember => Boolean(cw) && isMsaMember(cw) === isMsaMember(currentStaff));

                  const isExpanded = expandedDate === dateStr;

                  return (
                    <tr key={dateStr} className={`hover:bg-slate-50/80 transition-colors ${isHoliday ? 'bg-rose-50/30' : isWeekend ? 'bg-amber-50/20' : ''}`}>
                      <td className="py-3 px-4 font-bold text-slate-800">
                        {activeDisplayMonthInfo.month.substring(0, 3)} {day.toString().padStart(2, '0')}, {activeDisplayMonthInfo.year}
                      </td>
                      <td className="py-3 px-4 font-extrabold uppercase text-[11px] text-slate-500">
                        <span className={isWeekend ? 'text-amber-600' : ''}>{dayOfWeek}</span>
                        {isHoliday && <span className="ml-1 px-1.5 py-0.5 bg-rose-100 text-rose-700 rounded text-[9px]">Holiday</span>}
                      </td>
                      <td className="py-3 px-4">
                        <span className={`px-2.5 py-1 rounded-lg text-xs font-black font-mono inline-block ${
                          [ShiftType.Morning, ShiftType.RequestedMorning].includes(shiftCode) ? 'bg-slate-800 text-white' :
                          [ShiftType.Evening, ShiftType.RequestedEvening].includes(shiftCode) ? 'bg-blue-600 text-white' :
                          [ShiftType.Night, ShiftType.RequestedNight].includes(shiftCode) ? 'bg-slate-900 text-white' :
                          [ShiftType.Off, ShiftType.RequestedOff].includes(shiftCode) ? 'bg-slate-100 text-slate-600 border border-slate-200' :
                          shiftCode === ShiftType.Leave ? 'bg-rose-600 text-white' : 'bg-slate-200 text-slate-700'
                        }`}>
                          {shiftCode || 'None'}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-slate-600 font-semibold">
                        {getShiftTimeLabel(shiftCode)}
                      </td>
                      <td className="py-3 px-4">
                        {shiftCode && shiftCode !== ShiftType.None && shiftCode !== ShiftType.Off ? (
                          <div className="space-y-1">
                            <button
                              onClick={() => setExpandedDate(isExpanded ? null : dateStr)}
                              className="text-[11px] font-bold text-indigo-600 hover:text-indigo-800 flex items-center gap-1"
                            >
                              <Users size={12} />
                              {sameShiftCoWorkers.length} Co-workers on Shift
                            </button>

                            {isExpanded && (
                              <div className="p-2 bg-slate-50 rounded-xl border border-slate-200 text-[11px] space-y-1 mt-1">
                                {sameShiftCoWorkers.length === 0 ? (
                                  <span className="text-slate-400">No other staff assigned to this shift.</span>
                                ) : (
                                  sameShiftCoWorkers.map(cw => (
                                    <div key={cw.id} className="flex justify-between text-slate-700 font-medium">
                                      <span>{cw.name}</span>
                                      <span className="text-[9px] text-slate-400 font-mono">{cw.isSenior ? 'Senior' : isMsaMember(cw) ? 'MSA' : 'Junior'}</span>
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

      {/* SUB-TAB 3: REQUEST SHIFT / LEAVE */}
      {activeSubTab === 'requests' && (
        <div className="space-y-8 max-w-4xl mx-auto">
          {/* Request Category Switcher */}
          <div className="flex flex-col sm:flex-row items-center justify-between gap-4 bg-white p-4 rounded-2xl border border-slate-200 shadow-sm">
            <div className="flex items-center gap-2">
              <Send size={18} className="text-indigo-600" />
              <span className="text-xs font-black uppercase text-slate-800 tracking-wider">Request Mode:</span>
            </div>

            <div className="flex flex-wrap bg-slate-100 p-1 rounded-2xl border border-slate-200 w-full sm:w-auto gap-1">
              <button
                type="button"
                onClick={() => setRequestCategory('next_month')}
                className={`flex-1 sm:flex-initial px-4 py-2 rounded-xl text-xs font-black transition-all flex items-center justify-center gap-2 cursor-pointer ${
                  requestCategory === 'next_month'
                    ? 'bg-indigo-600 text-white shadow-md'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Sparkles size={14} className="text-amber-300" />
                {config.isNextMonthDeployed
                  ? `Next Unreleased (${targetMonthDetails.month} ${targetMonthDetails.year})`
                  : `Next Month Requests (${targetMonthDetails.month} ${targetMonthDetails.year})`}
              </button>

              {config.isNextMonthDeployed && (
                <button
                  type="button"
                  onClick={() => {
                    setRequestCategory('next_released_exchange');
                    setExchangeMyDate('');
                    setExchangeTargetDate('');
                  }}
                  className={`flex-1 sm:flex-initial px-4 py-2 rounded-xl text-xs font-black transition-all flex items-center justify-center gap-2 cursor-pointer ${
                    requestCategory === 'next_released_exchange'
                      ? 'bg-indigo-600 text-white shadow-md'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <HeartHandshake size={14} />
                  Next Released Exchange ({nextMonthInfo.month} {nextMonthInfo.year})
                </button>
              )}

              <button
                type="button"
                onClick={() => {
                  setRequestCategory('current_month_exchange');
                  setExchangeMyDate('');
                  setExchangeTargetDate('');
                }}
                className={`flex-1 sm:flex-initial px-4 py-2 rounded-xl text-xs font-black transition-all flex items-center justify-center gap-2 cursor-pointer ${
                  requestCategory === 'current_month_exchange'
                    ? 'bg-indigo-600 text-white shadow-md'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <HeartHandshake size={14} />
                Current Month Duty Exchange ({config.month} {config.year})
              </button>
            </div>
          </div>

          {/* CATEGORY 1: NEXT MONTH ADVANCE REQUESTS */}
          {requestCategory === 'next_month' && (
            <>
              {/* Header Card */}
              <div className="bg-white p-6 sm:p-8 rounded-3xl border border-slate-200 shadow-sm space-y-6">
                <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 border-b border-slate-100 pb-5">
                  <div>
                    <span className="text-[10px] font-black uppercase tracking-widest text-indigo-600 bg-indigo-50 px-2.5 py-1 rounded-full border border-indigo-100">
                      Staff Rota Privilege Portal
                    </span>
                    <h3 className="text-xl font-black text-slate-900 mt-2 flex items-center gap-2">
                      <Send size={22} className="text-indigo-600" />
                      Submit Next Month Shift & Leave Requests
                    </h3>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Submit your advance shift preferences, off-day requests, or leave for different dates in next month ({targetMonthDetails.month} {targetMonthDetails.year}).
                    </p>
                  </div>

                  {/* Target Month Indicator */}
                  <div className="bg-indigo-50 px-4 py-2 rounded-2xl border border-indigo-100 flex items-center gap-2">
                    <Sparkles size={16} className="text-amber-500" />
                    <span className="text-xs font-black text-indigo-950">
                      Planning for {targetMonthDetails.month} {targetMonthDetails.year}
                    </span>
                  </div>
                </div>

                <form onSubmit={handleShiftRequestSubmit} className="space-y-6">
                  {/* Target Period Banner */}
                  <div className="p-4 bg-indigo-50/70 border border-indigo-100 rounded-2xl flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3">
                    <div className="flex items-center gap-3">
                      <div className="p-2 bg-indigo-600 text-white rounded-xl">
                        <CalendarIcon size={20} />
                      </div>
                      <div>
                        <span className="text-[10px] font-black uppercase text-indigo-600 tracking-wider">
                          Target Rota Month
                        </span>
                        <h4 className="text-sm font-black text-indigo-950">
                          {targetMonthDetails.month} {targetMonthDetails.year} (Advance Next Month Rota Requests)
                        </h4>
                      </div>
                    </div>

                    <div className="text-xs font-extrabold text-indigo-900 bg-white px-3 py-1.5 rounded-xl border border-indigo-100">
                      {selectedPortalDateCodeEntries.length > 0
                        ? `${selectedPortalDateCodeEntries.length} Ready to Submit`
                        : submittedRequestsForTargetMonth.length > 0
                        ? `${submittedRequestsForTargetMonth.length} Submitted on Calendar`
                        : 'Click dates to pick W, 1, 2, 3'}
                    </div>
                  </div>

                  {/* Multi-Date Interactive Calendar Picker */}
                  <div className="space-y-3">
                    <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-2">
                      <label className="block text-xs font-black text-slate-700 uppercase tracking-wider">
                        Click Dates in {targetMonthDetails.month} {targetMonthDetails.year} to Request
                      </label>

                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            setActiveRequestPopupDate(null);
                            setRequestDateCodes(prev => {
                              const next = { ...prev };
                              for (let d = 1; d <= targetMonthDetails.daysInMonth; d++) {
                                const dateStr = `${targetMonthDetails.year}-${(targetMonthDetails.monthIdx + 1).toString().padStart(2, '0')}-${d.toString().padStart(2, '0')}`;
                                const dayOfWeek = new Date(targetMonthDetails.year, targetMonthDetails.monthIdx, d).getDay();
                                if (dayOfWeek === 5 || dayOfWeek === 6) {
                                  next[dateStr] = 'W';
                                }
                              }
                              return next;
                            });
                          }}
                          className="px-2.5 py-1 bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 rounded-lg text-[11px] font-bold transition cursor-pointer"
                        >
                          + Select Weekends (Fri/Sat)
                        </button>

                        <button
                          type="button"
                          onClick={() => {
                            setActiveRequestPopupDate(null);
                            setRequestDateCodes({});
                            setRequestDates([]);
                            setRequestSingleDate('');
                          }}
                          className="px-2.5 py-1 bg-slate-100 hover:bg-slate-200 text-slate-600 rounded-lg text-[11px] font-bold transition cursor-pointer"
                        >
                          Clear All
                        </button>
                      </div>
                    </div>

                    {activeRequestPopupDate && (
                      <div
                        className="fixed inset-0 z-30 bg-transparent"
                        onClick={() => setActiveRequestPopupDate(null)}
                        aria-hidden="true"
                      />
                    )}

                    {/* Calendar Grid Box */}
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
                        {(() => {
                          const firstDow = new Date(targetMonthDetails.year, targetMonthDetails.monthIdx, 1).getDay();
                          return (
                            <>
                              {Array.from({ length: firstDow }, (_, i) => (
                                <div key={`pad-${i}`} className="h-14 bg-transparent opacity-0 pointer-events-none" />
                              ))}

                              {/* Day Cards */}
                              {Array.from({ length: targetMonthDetails.daysInMonth }, (_, i) => {
                                const d = i + 1;
                                const dateStr = `${targetMonthDetails.year}-${(targetMonthDetails.monthIdx + 1).toString().padStart(2, '0')}-${d.toString().padStart(2, '0')}`;
                                const dayOfWeek = new Date(targetMonthDetails.year, targetMonthDetails.monthIdx, d).getDay();
                                const isWeekend = dayOfWeek === 5 || dayOfWeek === 6;

                                const draftCode = requestDateCodes[dateStr];
                                const draftMeta = draftCode ? PORTAL_DUTY_CODE_MAP[draftCode] : null;
                                const existingReq = assignments.find(a => a.staffId === currentStaff.id && a.date === dateStr);
                                const existingCode =
                                  existingReq && existingReq.shift !== ShiftType.None
                                    ? shiftToPortalDutyCode(existingReq.shift)
                                    : null;
                                const existingMeta = existingCode ? PORTAL_DUTY_CODE_MAP[existingCode] : null;

                                const isPopupOpen = activeRequestPopupDate === dateStr;
                                const isFirstRow = firstDow + i < 7;
                                const horizPosClass =
                                  dayOfWeek <= 1 ? 'left-0' : dayOfWeek >= 5 ? 'right-0' : 'left-1/2 -translate-x-1/2';
                                const vertPosClass = isFirstRow ? 'top-full mt-2' : 'bottom-full mb-2';

                                return (
                                  <div key={dateStr} className={`relative ${isPopupOpen ? 'z-40' : ''}`}>
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setActiveRequestPopupDate(prev => (prev === dateStr ? null : dateStr));
                                      }}
                                      className={`w-full p-2 rounded-xl border text-left transition-all flex flex-col justify-between h-16 relative cursor-pointer ${
                                        draftMeta
                                          ? `${draftMeta.cellClass} shadow-sm`
                                          : isPopupOpen
                                          ? 'bg-indigo-50 border-indigo-500 ring-2 ring-indigo-300 text-slate-900 shadow-sm'
                                          : existingMeta
                                          ? 'bg-white border-indigo-200 hover:border-indigo-400 text-slate-800 shadow-2xs'
                                          : isWeekend
                                          ? 'bg-amber-50/70 border-amber-200 hover:border-indigo-400 text-slate-800'
                                          : 'bg-white border-slate-200 hover:border-indigo-300 text-slate-800'
                                      }`}
                                    >
                                      <div className="flex justify-between items-center w-full gap-1">
                                        <span className="text-xs font-black text-slate-800 tabular-nums">
                                          {d}
                                        </span>
                                        {draftMeta ? (
                                          <span
                                            className={`inline-flex items-center justify-center min-w-[22px] h-5 px-1.5 rounded-md text-[11px] font-black leading-none shadow-xs ${draftMeta.badgeClass}`}
                                          >
                                            {draftMeta.code}
                                          </span>
                                        ) : existingMeta ? (
                                          <span
                                            className={`inline-flex items-center justify-center min-w-[22px] h-5 px-1.5 rounded-md text-[11px] font-black leading-none ${existingMeta.submittedBadgeClass}`}
                                          >
                                            {existingMeta.code}
                                          </span>
                                        ) : null}
                                      </div>

                                      <div className="flex items-center justify-between gap-1 w-full">
                                        {draftMeta ? (
                                          <span className="text-[9px] font-extrabold uppercase tracking-tight opacity-80 truncate">
                                            {draftMeta.shortName}
                                          </span>
                                        ) : existingReq && existingReq.shift !== ShiftType.None ? (
                                          <span className="text-[8px] font-black uppercase px-1.5 py-0.5 rounded bg-indigo-100 text-indigo-800 truncate">
                                            Submitted
                                          </span>
                                        ) : null}
                                      </div>
                                    </button>

                                    {isPopupOpen && (
                                      <div
                                        role="dialog"
                                        aria-label={`Select duty code for ${targetMonthDetails.month} ${d}`}
                                        onClick={ev => ev.stopPropagation()}
                                        className={`absolute ${vertPosClass} ${horizPosClass} z-50 w-60 bg-white border border-slate-200 rounded-2xl shadow-xl shadow-slate-900/15 p-3 space-y-2.5`}
                                      >
                                        <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-2">
                                          <div>
                                            <div className="text-[11px] font-black text-slate-900 leading-tight">
                                              {targetMonthDetails.month.slice(0, 3)} {d} · {PORTAL_SHORT_WEEKDAYS[dayOfWeek]}
                                            </div>
                                            <div className="text-[10px] font-bold text-slate-400">
                                              Select Duty Code
                                            </div>
                                          </div>
                                          <button
                                            type="button"
                                            onClick={() => setActiveRequestPopupDate(null)}
                                            className="p-1 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition cursor-pointer"
                                            aria-label="Close duty code selector"
                                          >
                                            <X size={14} />
                                          </button>
                                        </div>

                                        <div className="grid grid-cols-4 gap-1.5">
                                          {PORTAL_DUTY_CODE_OPTIONS.map(opt => {
                                            const isCurrentCode = draftCode === opt.code;
                                            return (
                                              <button
                                                key={opt.code}
                                                type="button"
                                                onClick={() => {
                                                  setRequestDateCodes(prev => ({ ...prev, [dateStr]: opt.code }));
                                                  setActiveRequestPopupDate(null);
                                                }}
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
                                            onClick={() => {
                                              if (requestDateCodes[dateStr]) {
                                                setRequestDateCodes(prev => {
                                                  const next = { ...prev };
                                                  delete next[dateStr];
                                                  return next;
                                                });
                                              } else if (existingReq && existingReq.shift !== ShiftType.None) {
                                                onUpdateAssignment(currentStaff.id, dateStr, ShiftType.None);
                                              }
                                              setActiveRequestPopupDate(null);
                                            }}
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
                            </>
                          );
                        })()}
                      </div>
                    </div>
                  </div>

                  {/* Selected Duty Codes Summary and Note Controls */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-xs font-black text-slate-700 uppercase mb-1">
                        Selected Duty Codes to Submit (W, 1, 2, 3)
                      </label>
                      <div className="min-h-[46px] p-2.5 bg-slate-50 border border-slate-200 rounded-2xl flex flex-wrap items-center gap-1.5">
                        {selectedPortalDateCodeEntries.length === 0 ? (
                          <span className="text-xs font-medium text-slate-400 px-1">
                            Click any date above to select W (Off), 1 (Morning), 2 (Evening), or 3 (Night)
                          </span>
                        ) : (
                          selectedPortalDateCodeEntries.map(([dateStr, code]) => {
                            const dayNum = Number(dateStr.split('-')[2]);
                            const meta = PORTAL_DUTY_CODE_MAP[code];
                            return (
                              <span
                                key={dateStr}
                                className="inline-flex items-center gap-1.5 pl-2 pr-1 py-1 bg-white border border-slate-200 rounded-xl text-[11px] font-bold text-slate-800 shadow-2xs"
                              >
                                <span className="tabular-nums">
                                  {targetMonthDetails.month.slice(0, 3)} {dayNum}
                                </span>
                                <span className={`px-1.5 py-0.5 rounded-md text-[10px] font-black leading-none ${meta.badgeClass}`}>
                                  {code}
                                </span>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setRequestDateCodes(prev => {
                                      const next = { ...prev };
                                      delete next[dateStr];
                                      return next;
                                    });
                                  }}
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

                    <div>
                      <label className="block text-xs font-black text-slate-700 uppercase mb-1">
                        Note / Reason for Rota Manager
                      </label>
                      <input
                        type="text"
                        value={requestNote}
                        onChange={(e) => setRequestNote(e.target.value)}
                        placeholder="e.g. Annual Leave / Family Duty..."
                        className="w-full p-3 bg-slate-50 border border-slate-200 rounded-2xl text-xs font-medium text-slate-800 outline-none focus:ring-2 focus:ring-indigo-500"
                      />
                    </div>
                  </div>

                  {requestSubmittedMsg && (
                    <div className="p-4 bg-emerald-50 border border-emerald-200 text-emerald-800 rounded-2xl text-xs font-bold flex items-center gap-2">
                      <CheckCircle2 size={18} className="text-emerald-600" />
                      <span>{requestSubmittedMsg}</span>
                    </div>
                  )}

                  <button
                    type="submit"
                    className="w-full py-4 bg-indigo-600 hover:bg-indigo-700 text-white rounded-2xl font-black text-xs uppercase tracking-wider transition-all shadow-lg shadow-indigo-600/20 flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <Send size={16} />
                    Submit Requests for {targetMonthDetails.month} {targetMonthDetails.year} ({selectedPortalDateCodeEntries.length} Selected Dates)
                  </button>
                </form>
              </div>

              {/* Submitted Requests List Table */}
              <div className="bg-white p-6 rounded-3xl border border-slate-200 shadow-sm space-y-4">
                <div className="flex justify-between items-center">
                  <div>
                    <h4 className="text-sm font-black text-slate-800">
                      My Active Requests for {targetMonthDetails.month} {targetMonthDetails.year}
                    </h4>
                    <p className="text-xs text-slate-500">
                      Showing requests submitted by {currentStaff.name} ({currentStaff.id})
                    </p>
                  </div>

                  <span className="px-3 py-1 bg-indigo-50 text-indigo-700 border border-indigo-100 rounded-xl text-xs font-black">
                    {submittedRequestsForTargetMonth.length} Request(s)
                  </span>
                </div>

                {submittedRequestsForTargetMonth.length === 0 ? (
                  <div className="p-8 text-center text-slate-400 text-xs bg-slate-50 rounded-2xl border border-dashed border-slate-200">
                    No shift requests submitted yet for {targetMonthDetails.month} {targetMonthDetails.year}. Select dates above to make your requests.
                  </div>
                ) : (
                  <div className="overflow-x-auto border border-slate-200 rounded-2xl">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-slate-50 text-slate-500 font-black uppercase text-[10px] border-b border-slate-200">
                        <tr>
                          <th className="py-3 px-4">Date</th>
                          <th className="py-3 px-4">Requested Shift</th>
                          <th className="py-3 px-4">Status</th>
                          <th className="py-3 px-4 text-right">Action</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {submittedRequestsForTargetMonth.map(req => {
                          const [, , dayStr] = req.date.split('-');
                          const dayNum = parseInt(dayStr, 10);
                          const dayOfWeek = new Date(targetMonthDetails.year, targetMonthDetails.monthIdx, dayNum).toLocaleDateString('en-US', { weekday: 'short' });

                          return (
                            <tr key={req.date} className="hover:bg-slate-50">
                              <td className="py-3 px-4 font-bold text-slate-800">
                                {targetMonthDetails.month.substring(0, 3)} {dayStr} ({dayOfWeek})
                              </td>
                              <td className="py-3 px-4">
                                <span className="px-2.5 py-1 bg-indigo-600 text-white rounded-lg font-black font-mono text-xs inline-block">
                                  {req.shift}
                                </span>
                              </td>
                              <td className="py-3 px-4">
                                <span className="text-[10px] font-bold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-full border border-emerald-200 flex items-center gap-1 w-fit">
                                  <CheckCircle2 size={10} /> Active Rota Request
                                </span>
                              </td>
                              <td className="py-3 px-4 text-right">
                                <button
                                  onClick={() => {
                                    onUpdateAssignment(currentStaff.id, req.date, ShiftType.None);
                                  }}
                                  className="px-2.5 py-1 bg-rose-50 hover:bg-rose-100 text-rose-700 rounded-lg text-[11px] font-bold transition"
                                >
                                  Withdraw Request
                                </button>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </>
          )}

          {/* CATEGORY 2: CURRENT ONGOING / NEXT RELEASED MONTH DUTY EXCHANGE ONLY */}
          {(requestCategory === 'current_month_exchange' || requestCategory === 'next_released_exchange') && (
            <div className="space-y-8">
              {/* Form Card */}
              <div className="bg-white p-6 sm:p-8 rounded-3xl border border-slate-200 shadow-sm space-y-6">
                <div className="border-b border-slate-100 pb-5">
                  <span className="text-[10px] font-black uppercase tracking-widest text-indigo-600 bg-indigo-50 px-2.5 py-1 rounded-full border border-indigo-100">
                    {exchangeMonthDetails.isNextReleased
                      ? `Released Next Month Rota (${exchangeMonthDetails.month} ${exchangeMonthDetails.year})`
                      : `Current Ongoing Rota (${exchangeMonthDetails.month} ${exchangeMonthDetails.year})`}
                  </span>
                  <h3 className="text-xl font-black text-slate-900 mt-2 flex items-center gap-2">
                    <HeartHandshake size={22} className="text-indigo-600" />
                    Duty Exchange & Shift Swap Portal
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Only Duty Exchange / Shift Swap requests are allowed for {exchangeMonthDetails.month} {exchangeMonthDetails.year}.
                  </p>
                </div>

                <form onSubmit={handleDutyExchangeSubmit} className="space-y-6">
                  {/* Step 1: My Duty Date */}
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-xs font-black text-slate-700 uppercase mb-1">
                        1. Select My Duty Date ({exchangeMonthDetails.month} {exchangeMonthDetails.year})
                      </label>
                      <select
                        value={exchangeMyDate}
                        onChange={(e) => setExchangeMyDate(e.target.value)}
                        required
                        className="w-full p-3 bg-slate-50 border border-slate-200 rounded-2xl text-xs font-bold text-slate-800 outline-none focus:ring-2 focus:ring-indigo-500"
                      >
                        <option value="">-- Choose my date to exchange --</option>
                        {Array.from({ length: exchangeMonthDetails.daysInMonth }, (_, i) => {
                          const d = i + 1;
                          const dateStr = `${exchangeMonthDetails.year}-${(exchangeMonthDetails.monthIdx + 1).toString().padStart(2, '0')}-${d.toString().padStart(2, '0')}`;
                          const dayOfWeek = new Date(exchangeMonthDetails.year, exchangeMonthDetails.monthIdx, d).toLocaleDateString('en-US', { weekday: 'short' });
                          const myAssignedShift = assignments.find(a => a.staffId === currentStaff.id && a.date === dateStr)?.shift || ShiftType.None;
                          return (
                            <option key={dateStr} value={dateStr}>
                              {exchangeMonthDetails.month.substring(0, 3)} {d.toString().padStart(2, '0')} ({dayOfWeek}) - Shift: [{myAssignedShift}]
                            </option>
                          );
                        })}
                      </select>
                      {exchangeMyDate && (
                        <p className="text-[11px] font-bold text-indigo-600 mt-1">
                          Current Assigned Shift: [{assignments.find(a => a.staffId === currentStaff.id && a.date === exchangeMyDate)?.shift || ShiftType.None}]
                        </p>
                      )}
                    </div>

                    {/* Step 2: Target Colleague */}
                    <div>
                      <label className="block text-xs font-black text-slate-700 uppercase mb-1">
                        2. Select Colleague to Exchange With
                      </label>
                      <select
                        value={exchangeTargetStaffId}
                        onChange={(e) => setExchangeTargetStaffId(e.target.value)}
                        required
                        className="w-full p-3 bg-slate-50 border border-slate-200 rounded-2xl text-xs font-bold text-slate-800 outline-none focus:ring-2 focus:ring-indigo-500"
                      >
                        <option value="">-- Select Colleague --</option>
                        {staff
                          .filter(s => s.id !== currentStaff.id && isMsaMember(s) === isMsaMember(currentStaff))
                          .map(s => (
                            <option key={s.id} value={s.id}>
                              {s.name} ({s.id}) {s.isSenior ? '[Senior]' : isMsaMember(s) ? '[MSA]' : ''}
                            </option>
                          ))}
                      </select>
                    </div>
                  </div>

                  {/* Step 3: Exchange Type */}
                  <div className="space-y-2">
                    <label className="block text-xs font-black text-slate-700 uppercase">
                      3. Exchange Agreement Type
                    </label>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <button
                        type="button"
                        onClick={() => setExchangeType('swap')}
                        className={`p-3.5 rounded-2xl border text-left transition-all flex items-center gap-3 ${
                          exchangeType === 'swap'
                            ? 'bg-indigo-50 border-indigo-500 ring-2 ring-indigo-300 text-indigo-950 font-black'
                            : 'bg-white border-slate-200 text-slate-700 font-bold hover:bg-slate-50'
                        }`}
                      >
                        <div className={`p-2 rounded-xl ${exchangeType === 'swap' ? 'bg-indigo-600 text-white' : 'bg-slate-100 text-slate-500'}`}>
                          <Copy size={16} />
                        </div>
                        <div>
                          <div className="text-xs">🔄 Mutual Shift Swap (2-Way)</div>
                          <div className="text-[10px] text-slate-500 font-normal">Swap my duty with colleague's duty</div>
                        </div>
                      </button>

                      <button
                        type="button"
                        onClick={() => setExchangeType('transfer')}
                        className={`p-3.5 rounded-2xl border text-left transition-all flex items-center gap-3 ${
                          exchangeType === 'transfer'
                            ? 'bg-indigo-50 border-indigo-500 ring-2 ring-indigo-300 text-indigo-950 font-black'
                            : 'bg-white border-slate-200 text-slate-700 font-bold hover:bg-slate-50'
                        }`}
                      >
                        <div className={`p-2 rounded-xl ${exchangeType === 'transfer' ? 'bg-indigo-600 text-white' : 'bg-slate-100 text-slate-500'}`}>
                          <Send size={16} />
                        </div>
                        <div>
                          <div className="text-xs">➡️ Duty Coverage (1-Way)</div>
                          <div className="text-[10px] text-slate-500 font-normal">Colleague covers my duty (I take Off)</div>
                        </div>
                      </button>
                    </div>
                  </div>

                  {/* Step 4: Colleague's Date (for Mutual Swap) */}
                  {exchangeType === 'swap' && (
                    <div>
                      <label className="block text-xs font-black text-slate-700 uppercase mb-1">
                        4. Select Colleague's Duty Date to Take in Swap ({exchangeMonthDetails.month} {exchangeMonthDetails.year})
                      </label>
                      <select
                        value={exchangeTargetDate}
                        onChange={(e) => setExchangeTargetDate(e.target.value)}
                        className="w-full p-3 bg-slate-50 border border-slate-200 rounded-2xl text-xs font-bold text-slate-800 outline-none focus:ring-2 focus:ring-indigo-500"
                      >
                        <option value="">-- Same date as mine ({exchangeMyDate || 'Select Date 1 First'}) --</option>
                        {Array.from({ length: exchangeMonthDetails.daysInMonth }, (_, i) => {
                          const d = i + 1;
                          const dateStr = `${exchangeMonthDetails.year}-${(exchangeMonthDetails.monthIdx + 1).toString().padStart(2, '0')}-${d.toString().padStart(2, '0')}`;
                          const dayOfWeek = new Date(exchangeMonthDetails.year, exchangeMonthDetails.monthIdx, d).toLocaleDateString('en-US', { weekday: 'short' });
                          const targetShift = exchangeTargetStaffId 
                            ? (assignments.find(a => a.staffId === exchangeTargetStaffId && a.date === dateStr)?.shift || ShiftType.None)
                            : ShiftType.None;
                          return (
                            <option key={dateStr} value={dateStr}>
                              {exchangeMonthDetails.month.substring(0, 3)} {d.toString().padStart(2, '0')} ({dayOfWeek}) - Colleague Shift: [{targetShift}]
                            </option>
                          );
                        })}
                      </select>
                    </div>
                  )}

                  {/* Step 5: Reason */}
                  <div>
                    <label className="block text-xs font-black text-slate-700 uppercase mb-1">
                      Reason / Exchange Agreement Notes
                    </label>
                    <input
                      type="text"
                      value={exchangeReason}
                      onChange={(e) => setExchangeReason(e.target.value)}
                      placeholder="e.g. Mutual shift swap / Medical appointment..."
                      className="w-full p-3 bg-slate-50 border border-slate-200 rounded-2xl text-xs font-medium text-slate-800 outline-none focus:ring-2 focus:ring-indigo-500"
                    />
                  </div>

                  {exchangeSubmittedMsg && (
                    <div className="p-4 bg-emerald-50 border border-emerald-200 text-emerald-800 rounded-2xl text-xs font-bold flex items-center gap-2">
                      <CheckCircle2 size={18} className="text-emerald-600" />
                      <span>{exchangeSubmittedMsg}</span>
                    </div>
                  )}

                  <button
                    type="submit"
                    className="w-full py-4 bg-indigo-600 hover:bg-indigo-700 text-white rounded-2xl font-black text-xs uppercase tracking-wider transition-all shadow-lg shadow-indigo-600/20 flex items-center justify-center gap-2"
                  >
                    <HeartHandshake size={18} />
                    Execute Duty Exchange & Update Rota
                  </button>
                </form>
              </div>

              {/* Exchange Logs Card */}
              <div className="bg-white p-6 rounded-3xl border border-slate-200 shadow-sm space-y-4">
                <div className="flex justify-between items-center border-b border-slate-100 pb-3">
                  <div>
                    <h4 className="text-sm font-black text-slate-800 flex items-center gap-2">
                      <Clock size={16} className="text-indigo-600" />
                      Current Session Duty Exchange History ({config.month} {config.year})
                    </h4>
                    <p className="text-xs text-slate-500">
                      Record of executed duty swaps and coverage transfers
                    </p>
                  </div>
                  <span className="px-3 py-1 bg-indigo-50 text-indigo-700 rounded-xl text-xs font-black border border-indigo-100">
                    {exchangeLogs.length} Exchange Log(s)
                  </span>
                </div>

                {exchangeLogs.length === 0 ? (
                  <div className="p-8 text-center text-slate-400 text-xs bg-slate-50 rounded-2xl border border-dashed border-slate-200">
                    No duty exchanges executed yet for {config.month} {config.year}. Use the form above to initiate a duty swap or coverage with a colleague.
                  </div>
                ) : (
                  <div className="overflow-x-auto border border-slate-200 rounded-2xl">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-slate-50 text-slate-500 font-black uppercase text-[10px] border-b border-slate-200">
                        <tr>
                          <th className="py-3 px-4">Time</th>
                          <th className="py-3 px-4">Type</th>
                          <th className="py-3 px-4">Staff Members</th>
                          <th className="py-3 px-4">Date(s) & Shifts</th>
                          <th className="py-3 px-4">Reason</th>
                          <th className="py-3 px-4 text-right">Action</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {exchangeLogs.map(log => (
                          <tr key={log.id} className="hover:bg-slate-50">
                            <td className="py-3 px-4 font-mono text-[11px] text-slate-400">{log.timestamp}</td>
                            <td className="py-3 px-4">
                              <span className={`px-2 py-0.5 rounded-full text-[10px] font-black border ${
                                log.type === 'swap' 
                                  ? 'bg-indigo-50 text-indigo-700 border-indigo-200' 
                                  : 'bg-emerald-50 text-emerald-700 border-emerald-200'
                              }`}>
                                {log.type === 'swap' ? '2-Way Swap' : '1-Way Transfer'}
                              </span>
                            </td>
                            <td className="py-3 px-4 font-bold text-slate-800">
                              {log.staff1Name} ↔ {log.staff2Name}
                            </td>
                            <td className="py-3 px-4 font-mono text-slate-700">
                              <div>{log.date1} (Shift: {log.shift1})</div>
                              {log.date2 && log.date2 !== log.date1 && (
                                <div className="text-[10px] text-slate-400">Target Date: {log.date2}</div>
                              )}
                            </td>
                            <td className="py-3 px-4 text-slate-500">{log.reason || '-'}</td>
                            <td className="py-3 px-4 text-right">
                              <button
                                onClick={() => handleRevertExchange(log.id)}
                                className="px-2.5 py-1 bg-rose-50 hover:bg-rose-100 text-rose-700 rounded-lg text-[11px] font-bold transition"
                              >
                                Revert Exchange
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {/* SUB-TAB: ANNUAL LEAVE PLAN */}
      {activeSubTab === 'annual_leave' && (
        <AnnualLeavePlanView
          plan={annualLeavePlan?.isApproved && annualLeavePlan?.isReleased ? annualLeavePlan : null}
          canManage={false}
          currentStaffName={currentStaff.name}
        />
      )}

      {/* Official License Card Modal (Personal Profile View) */}
      {isLicenseCardModalOpen && currentStaff && (
        <StaffLicenseCardModal
          staff={currentStaff}
          isOpen={true}
          onClose={() => setIsLicenseCardModalOpen(false)}
          isReadOnly={true}
        />
      )}

      {/* Password Authentication & OTP Reset Popup Modal */}
      <PasswordAuthModal
        isOpen={isPasswordModalOpen}
        onClose={() => setIsPasswordModalOpen(false)}
        targetUser={pendingAuthUser}
        onSuccessLogin={handleSuccessStaffLogin}
      />
    </div>
  );
};

export default StaffPortal;
