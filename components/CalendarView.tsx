import React, { useState, useEffect, useMemo, useRef } from 'react';
import { StaffMember, RosterConfig, Assignment, ShiftType, ThemeType, UserRole, UserAccount, WardInfo } from '../types';
import { ICONS, MONTHS } from '../constants';
import { 
  Table2, 
  PhoneCall, 
  Edit3, 
  Eye, 
  RotateCcw, 
  Trash2, 
  Upload, 
  Download, 
  Printer, 
  AlertTriangle, 
  CheckCircle2, 
  X, 
  Calendar as CalendarIcon, 
  Layers, 
  ChevronDown, 
  SlidersHorizontal,
  Lock,
  Send,
  Clock,
  History,
  Users
} from 'lucide-react';
import { isMsaMember } from '../utils/sequenceRules';
import { escapeCsvCell, type CsvImportResult } from '../utils/csvSchedule';
import ShiftGrid from './ShiftGrid';
import StaffCardsView from './StaffCardsView';
import DailyAssignmentsPrintView from './DailyAssignmentsPrintView';
import OnCallPrintView from './OnCallPrintView';

interface Props {
  staff: StaffMember[];
  allStaff?: StaffMember[];
  wards?: WardInfo[];
  currentWardId?: string;
  onSelectWard?: (wardId: string) => void;
  config: RosterConfig;
  assignments: Assignment[];
  onUpdateAssignment?: (staffId: string, date: string, shift: ShiftType) => void;
  onUpdateBatch?: (updates: Assignment[]) => void;
  onResetPreviousMonthLast5Days?: () => void;
  onResetCurrentMonth?: () => void;
  onExportCSV?: () => void;
  onImportCSV?: (csv: string, targetPeriod?: { year: number; month: string }) => CsvImportResult | void;
  theme?: ThemeType;
  onUpdateConfig?: (config: RosterConfig) => void;
  isTopAdmin?: boolean;
  currentUserRole?: UserRole;
  currentUser?: UserAccount;
  publishedMonths?: Record<string, string>;
  onReleaseMonth?: (year: number, monthName: string) => Promise<{ ok: boolean; error?: string }>;
  onUnreleaseMonth?: (year: number, monthName: string) => Promise<{ ok: boolean; error?: string }>;
  onSaveCardFooterText?: (text: string) => Promise<{ ok: boolean; error?: string }> | void;
}

const CalendarView: React.FC<Props> = ({ 
  staff, 
  allStaff,
  wards,
  currentWardId,
  onSelectWard,
  config, 
  assignments, 
  onUpdateAssignment,
  onUpdateBatch,
  onResetPreviousMonthLast5Days,
  onResetCurrentMonth,
  onExportCSV, 
  onImportCSV,
  theme = 'Professional',
  onUpdateConfig,
  isTopAdmin = false,
  currentUserRole,
  currentUser,
  publishedMonths = {},
  onReleaseMonth,
  onUnreleaseMonth,
  onSaveCardFooterText
}) => {
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Role permissions
  const isAdmin = currentUserRole === 'admin' || currentUser?.role === 'admin';

  const isGcns = isTopAdmin || 
    currentUser?.nurseDesignation === 'GCNS';

  const isCns = currentUserRole === 'cns' || 
    currentUser?.role === 'cns' || 
    currentUser?.nurseDesignation === 'CNS';

  const isHeadNurse = !isAdmin && (currentUserRole === 'head_nurse' || 
    currentUserRole === 'ward_supervisor' || 
    currentUser?.role === 'head_nurse' || 
    currentUser?.role === 'ward_supervisor' || 
    currentUser?.nurseDesignation === 'HN');

  const isSupervisor = currentUserRole === 'nurse_supervisor' || 
    currentUser?.role === 'nurse_supervisor' || 
    currentUser?.nurseDesignation === 'NS';

  const isLeadership = isGcns || isCns || isHeadNurse;

  const isStaffOrMsa = !isAdmin && (currentUserRole === 'staff' || 
    currentUser?.role === 'staff' || 
    currentUser?.nurseDesignation === 'SN' || 
    currentUser?.nurseDesignation === 'MSA' ||
    currentUser?.nurseDesignation === 'HA');

  const isLoggedInMsa =
    currentUser?.nurseDesignation === 'MSA' ||
    currentUser?.nurseDesignation === 'HA';

  // Separate Nursing Duty Rota and dedicated MSA Duty Rota (MSAs are not counted in the nursing schedule)
  const nursingStaff = useMemo(() => staff.filter(s => !isMsaMember(s)), [staff]);
  const msaStaff = useMemo(() => staff.filter(s => isMsaMember(s)), [staff]);
  const [rotaScope, setRotaScope] = useState<'nursing' | 'msa'>(isLoggedInMsa ? 'msa' : 'nursing');
  const scopedStaff = rotaScope === 'msa' ? msaStaff : nursingStaff;
  const activeRotaLabel = rotaScope === 'msa' ? 'MSA Duty Rota' : 'Nursing Duty Rota';

  // Can the user edit the shifts? System Admin and Nurse Supervisors (NS) have authority to edit the duty rota
  const canEdit = (isAdmin || (isSupervisor && !isLeadership && !isStaffOrMsa)) && !!onUpdateAssignment;

  // View mode
  const [viewMode, setViewMode] = useState<'table' | 'cards' | 'daily' | 'oncall'>('table');
  
  // Edit mode vs Audit/View mode (always opens in View Only mode by default)
  const [isEditMode, setIsEditMode] = useState<boolean>(false);

  useEffect(() => {
    if (!canEdit) {
      setIsEditMode(false);
    }
  }, [canEdit]);
  const [showContextDays, setShowContextDays] = useState<boolean>(false);
  const [includeTotalsInPrint, setIncludeTotalsInPrint] = useState<boolean>(() => {
    try {
      return localStorage.getItem('rota_print_include_totals') === 'true';
    } catch {
      return false;
    }
  });
  const [confirmModal, setConfirmModal] = useState<'PREV_5' | 'CURRENT' | null>(null);
  const [feedbackMsg, setFeedbackMsg] = useState<string | null>(null);
  const [feedbackTone, setFeedbackTone] = useState<'success' | 'warning' | 'error'>('success');
  const [releaseError, setReleaseError] = useState<string | null>(null);
  const [isToolsOpen, setIsToolsOpen] = useState<boolean>(false);
  const [localPeriod, setLocalPeriod] = useState<{ year: number; month: string } | null>(null);
  const [releaseConfirmOpen, setReleaseConfirmOpen] = useState<boolean>(false);
  const [isReleasing, setIsReleasing] = useState<boolean>(false);

  const toggleIncludeTotalsInPrint = (checked: boolean) => {
    setIncludeTotalsInPrint(checked);
    try {
      localStorage.setItem('rota_print_include_totals', String(checked));
    } catch {
      // Ignore storage errors in restricted browsers
    }
  };

  // 3 operational rotas: Previous Month, Current Ongoing Month (released), Next Scheduling Month (requires release to staff)
  const rotaSlots = useMemo(() => {
    const now = new Date();
    const makeSlot = (offset: -1 | 0 | 1) => {
      const d = new Date(now.getFullYear(), now.getMonth() + offset, 1);
      const year = d.getFullYear();
      const monthIdx = d.getMonth();
      const month = MONTHS[monthIdx];
      const key = `${year}-${String(monthIdx + 1).padStart(2, '0')}`;
      return {
        id: offset === -1 ? ('previous' as const) : offset === 0 ? ('current' as const) : ('next' as const),
        title:
          offset === -1
            ? 'Previous Month'
            : offset === 0
            ? 'Current Ongoing Month'
            : 'Next Scheduling Month',
        year,
        month,
        monthIdx,
        key
      };
    };
    return [makeSlot(-1), makeSlot(0), makeSlot(1)] as const;
  }, []);

  const effectiveConfig = useMemo<RosterConfig>(() => {
    if (!canEdit && localPeriod) {
      return { ...config, year: localPeriod.year, month: localPeriod.month };
    }
    return config;
  }, [canEdit, localPeriod, config]);

  const feedbackTimerRef = useRef<number | null>(null);

  const showFeedback = (msg: string, tone: 'success' | 'warning' | 'error' = 'success') => {
    setReleaseError(null);
    setFeedbackTone(tone);
    setFeedbackMsg(msg);
    if (feedbackTimerRef.current) {
      window.clearTimeout(feedbackTimerRef.current);
    }
    feedbackTimerRef.current = window.setTimeout(() => {
      setFeedbackMsg(null);
      feedbackTimerRef.current = null;
    }, tone === 'error' ? 9000 : 6000);
  };

  useEffect(() => {
    return () => {
      if (feedbackTimerRef.current) {
        window.clearTimeout(feedbackTimerRef.current);
      }
    };
  }, []);

  const handlePrint = () => {
    window.print();
  };

  const monthIdx = useMemo(() => {
    const idx = MONTHS.indexOf(effectiveConfig.month);
    return idx >= 0 ? idx : 0;
  }, [effectiveConfig.month]);

  const activePeriodKey = useMemo(
    () => `${effectiveConfig.year}-${String(monthIdx + 1).padStart(2, '0')}`,
    [effectiveConfig.year, monthIdx]
  );

  const activeSlot = useMemo(
    () => rotaSlots.find(s => s.key === activePeriodKey) || null,
    [rotaSlots, activePeriodKey]
  );

  const slotShiftCounts = useMemo(() => {
    const staffIds = new Set(scopedStaff.map(s => s.id));
    const counts: Record<string, number> = {};
    for (const slot of rotaSlots) counts[slot.key] = 0;
    for (const a of assignments) {
      if (a.shift === ShiftType.None || !staffIds.has(a.staffId)) continue;
      const prefix = a.date.slice(0, 7);
      if (prefix in counts) counts[prefix] += 1;
    }
    return counts;
  }, [assignments, rotaSlots, scopedStaff]);

  const isPeriodReleased = (periodKey: string) => Boolean(publishedMonths[periodKey]);

  const activePeriodReleased = isPeriodReleased(activePeriodKey);
  const activePublishedAt = publishedMonths[activePeriodKey];

  const [unreleaseConfirmOpen, setUnreleaseConfirmOpen] = useState(false);
  const [isUnreleasing, setIsUnreleasing] = useState(false);

  const handleSelectRotaSlot = (slot: (typeof rotaSlots)[number]) => {
    setReleaseConfirmOpen(false);
    setUnreleaseConfirmOpen(false);
    setReleaseError(null);
    setIsEditMode(false);
    if (canEdit && onUpdateConfig) {
      onUpdateConfig(prev => ({
        ...prev,
        year: slot.year,
        month: slot.month
      }));
    } else {
      setLocalPeriod({ year: slot.year, month: slot.month });
    }
  };

  const handleConfirmRelease = async () => {
    if (!onReleaseMonth || isReleasing) return;
    setIsReleasing(true);
    setReleaseError(null);
    try {
      const res = await onReleaseMonth(effectiveConfig.year, effectiveConfig.month);
      if (res.ok) {
        setReleaseConfirmOpen(false);
        showFeedback(`${effectiveConfig.month} ${effectiveConfig.year} rota has been released to staff.`);
      } else {
        setReleaseError(res.error || 'Unable to release rota to staff.');
      }
    } catch (err: any) {
      setReleaseError(err?.message || 'Unable to release rota to staff.');
    } finally {
      setIsReleasing(false);
    }
  };

  const handleConfirmUnrelease = async () => {
    if (!onUnreleaseMonth || isUnreleasing) return;
    setIsUnreleasing(true);
    setReleaseError(null);
    try {
      const res = await onUnreleaseMonth(effectiveConfig.year, effectiveConfig.month);
      if (res.ok) {
        setUnreleaseConfirmOpen(false);
        showFeedback(`${effectiveConfig.month} ${effectiveConfig.year} rota has been unreleased and hidden from staff.`);
      } else {
        setReleaseError(res.error || 'Unable to unrelease rota.');
      }
    } catch (err: any) {
      setReleaseError(err?.message || 'Unable to unrelease rota.');
    } finally {
      setIsUnreleasing(false);
    }
  };

  const prevMonthLast5Days = useMemo(() => {
    return [-4, -3, -2, -1, 0].map(offset => {
      const d = new Date(effectiveConfig.year, monthIdx, offset);
      const y = d.getFullYear();
      const m = (d.getMonth() + 1).toString().padStart(2, '0');
      const day = d.getDate().toString().padStart(2, '0');
      return `${y}-${m}-${day}`;
    });
  }, [effectiveConfig.year, monthIdx]);

  const currentMonthDays = useMemo(() => {
    const totalDays = new Date(effectiveConfig.year, monthIdx + 1, 0).getDate();
    return Array.from({ length: totalDays }, (_, i) => {
      const day = (i + 1).toString().padStart(2, '0');
      const m = (monthIdx + 1).toString().padStart(2, '0');
      return `${effectiveConfig.year}-${m}-${day}`;
    });
  }, [effectiveConfig.year, monthIdx]);

  const prev5AssignmentsCount = useMemo(() => {
    const datesSet = new Set(prevMonthLast5Days);
    const staffIds = new Set(scopedStaff.map(s => s.id));
    return assignments.filter(a => datesSet.has(a.date) && a.shift !== ShiftType.None && staffIds.has(a.staffId)).length;
  }, [assignments, prevMonthLast5Days, scopedStaff]);

  const currentMonthAssignmentsCount = useMemo(() => {
    const datesSet = new Set(currentMonthDays);
    const staffIds = new Set(scopedStaff.map(s => s.id));
    return assignments.filter(a => datesSet.has(a.date) && a.shift !== ShiftType.None && staffIds.has(a.staffId)).length;
  }, [assignments, currentMonthDays, scopedStaff]);

  const totalCurrentMonthAllStaffCount = useMemo(() => {
    const datesSet = new Set(currentMonthDays);
    const staffIds = new Set(staff.map(s => s.id));
    return assignments.filter(a => datesSet.has(a.date) && a.shift !== ShiftType.None && staffIds.has(a.staffId)).length;
  }, [assignments, currentMonthDays, staff]);

  const executeResetPrev5 = () => {
    if (onUpdateBatch) {
      const updates: Assignment[] = [];
      scopedStaff.forEach(s => {
        prevMonthLast5Days.forEach(date => {
          updates.push({ staffId: s.id, date, shift: ShiftType.None });
        });
      });
      onUpdateBatch(updates);
    } else if (onResetPreviousMonthLast5Days) {
      onResetPreviousMonthLast5Days();
    }
    setConfirmModal(null);
    showFeedback(`Previous month's last 5 context days have been reset for ${activeRotaLabel}.`);
  };

  const executeResetCurrent = () => {
    if (onUpdateBatch) {
      const updates: Assignment[] = [];
      scopedStaff.forEach(s => {
        currentMonthDays.forEach(date => {
          updates.push({ staffId: s.id, date, shift: ShiftType.None });
        });
      });
      onUpdateBatch(updates);
    } else if (onResetCurrentMonth) {
      onResetCurrentMonth();
    }
    setConfirmModal(null);
    showFeedback(`${effectiveConfig.month} ${effectiveConfig.year} ${activeRotaLabel} duty entries have been reset.`);
  };

  const handleExportScopedCSV = () => {
    const totalDays = new Date(effectiveConfig.year, monthIdx + 1, 0).getDate();
    const headers = ['ID', 'Name', ...Array.from({ length: totalDays }, (_, i) => (i + 1).toString())];
    const rows = scopedStaff.map(member => {
      const row = [member.id, member.name];
      for (let day = 1; day <= totalDays; day++) {
        const dateStr = `${effectiveConfig.year}-${(monthIdx + 1).toString().padStart(2, '0')}-${day.toString().padStart(2, '0')}`;
        const assignment = assignments.find(a => a.staffId === member.id && a.date === dateStr);
        row.push(assignment ? assignment.shift : ShiftType.None);
      }
      return row;
    });
    const csvContent = '\uFEFF' + [headers, ...rows].map(row => row.map(escapeCsvCell).join(',')).join('\r\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    const wardSlug = (effectiveConfig.wardName || 'ward').replace(/\s+/g, '_');
    const prefix = rotaScope === 'msa' ? 'msa_duty_rota' : 'nursing_duty_rota';
    link.setAttribute('download', `${prefix}_${wardSlug}_${effectiveConfig.month}_${effectiveConfig.year}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const handleImportFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const inputEl = e.currentTarget;
    const file = inputEl.files?.[0];
    // Reset input synchronously so re-selecting the same edited file always triggers onChange
    inputEl.value = '';
    if (!file || !onImportCSV) return;

    const reader = new FileReader();
    reader.onerror = () => {
      showFeedback('Could not read the selected CSV file. Please try exporting it as UTF-8 CSV and uploading again.', 'error');
    };
    reader.onload = (event) => {
      const text = typeof event.target?.result === 'string' ? event.target.result : '';
      const result = onImportCSV(text, { year: effectiveConfig.year, month: effectiveConfig.month });
      if (!result) {
        showFeedback(`CSV schedule imported for ${effectiveConfig.month} ${effectiveConfig.year}.`, 'success');
        return;
      }
      if (!result.ok) {
        showFeedback(result.error || 'Failed to import CSV schedule.', 'error');
        return;
      }
      const notes: string[] = [];
      if (result.unmatchedRows.length > 0) {
        const preview = result.unmatchedRows.slice(0, 3).join(', ');
        notes.push(
          `${result.unmatchedRows.length} unmatched row${result.unmatchedRows.length > 1 ? 's' : ''} skipped (${preview}${result.unmatchedRows.length > 3 ? '…' : ''})`
        );
      }
      if (result.invalidCellCount > 0) {
        notes.push(`${result.invalidCellCount} unrecognized shift cell${result.invalidCellCount > 1 ? 's' : ''} skipped`);
      }
      const baseSummary = `Imported ${result.importedShifts} shift${result.importedShifts === 1 ? '' : 's'} for ${result.matchedStaffCount} staff into ${effectiveConfig.month} ${effectiveConfig.year}.`;
      showFeedback(
        notes.length > 0 ? `${baseSummary} Note: ${notes.join(' · ')}.` : baseSummary,
        notes.length > 0 ? 'warning' : 'success'
      );
    };
    reader.readAsText(file);
  };

  const activeViewMode =
    isStaffOrMsa && (viewMode === 'cards' || viewMode === 'daily' || viewMode === 'oncall')
      ? 'table'
      : isHeadNurse && (viewMode === 'cards' || viewMode === 'daily')
      ? 'table'
      : viewMode;

  const isNextUnreleasedForStaff = isStaffOrMsa && activeSlot?.id === 'next' && !activePeriodReleased;

  return (
    <div className="space-y-5" id="print-root">
      <input
        type="file"
        ref={fileInputRef}
        onChange={handleImportFileChange}
        accept=".csv,text/csv,text/plain,.txt"
        className="hidden"
      />

      {/* 3 Operational Rotas Switcher: Previous Month, Current Ongoing Month (Released), Next Scheduling Month (Requires Release) */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3 no-print">
        {rotaSlots.map(slot => {
          const isActive = activePeriodKey === slot.key;
          const released = isPeriodReleased(slot.key);
          const count = slotShiftCounts[slot.key] || 0;

          let statusLabel = '';
          let statusClasses = '';
          if (slot.id === 'previous') {
            statusLabel = released ? 'Previous · Released' : 'Previous Month';
            statusClasses = released
              ? 'bg-slate-100 text-slate-700 border border-slate-200'
              : 'bg-slate-100 text-slate-600 border border-slate-200';
          } else if (slot.id === 'current') {
            statusLabel = released ? 'Released to Staff' : 'Ongoing · Ready to Sync';
            statusClasses = released
              ? 'bg-emerald-100 text-emerald-800 border border-emerald-200'
              : 'bg-teal-50 text-teal-800 border border-teal-200';
          } else {
            statusLabel = released ? 'Released to Staff' : 'Requires Release to Staff';
            statusClasses = released
              ? 'bg-emerald-100 text-emerald-800 border border-emerald-200'
              : 'bg-amber-100 text-amber-900 border border-amber-200';
          }

          return (
            <button
              key={slot.key}
              type="button"
              onClick={() => handleSelectRotaSlot(slot)}
              className={`text-left p-4 rounded-2xl border transition-all cursor-pointer flex flex-col justify-between gap-2.5 ${
                isActive
                  ? slot.id === 'next' && !released
                    ? 'bg-amber-50/70 border-amber-400 ring-2 ring-amber-400/25 shadow-sm'
                    : slot.id === 'current'
                    ? 'bg-emerald-50/70 border-emerald-500 ring-2 ring-emerald-500/25 shadow-sm'
                    : 'bg-blue-50/70 border-blue-500 ring-2 ring-blue-500/25 shadow-sm'
                  : 'bg-white border-slate-200 hover:border-slate-300 hover:bg-slate-50/60 shadow-2xs'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-[10px] font-black uppercase tracking-wider text-slate-500">
                  {slot.id === 'previous' ? (
                    <History size={12} className="text-slate-400" />
                  ) : slot.id === 'current' ? (
                    <CheckCircle2 size={12} className="text-emerald-600" />
                  ) : (
                    <Clock size={12} className={released ? 'text-emerald-600' : 'text-amber-600'} />
                  )}
                  {slot.title}
                </span>
                <span className={`px-2 py-0.5 rounded-md text-[10px] font-extrabold ${statusClasses}`}>
                  {statusLabel}
                </span>
              </div>
              <div className="flex items-baseline justify-between gap-2">
                <span className="text-lg font-black text-slate-900 tracking-tight">
                  {slot.month} {slot.year}
                </span>
                <span className="text-[11px] font-semibold text-slate-500">
                  {count > 0 ? `${count} shifts` : 'No shifts yet'}
                </span>
              </div>
            </button>
          );
        })}
      </div>

      {/* Release / Publication Status Strip for Active Rota */}
      {canEdit && onReleaseMonth && (
        <div
          className={`p-3.5 rounded-2xl border flex flex-col gap-3 no-print ${
            activeSlot?.id === 'next' && !activePeriodReleased
              ? 'bg-amber-50 border-amber-200 text-amber-950'
              : activePeriodReleased
              ? 'bg-emerald-50/80 border-emerald-200 text-emerald-950'
              : 'bg-slate-50 border-slate-200 text-slate-800'
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 text-xs">
              {activePeriodReleased ? (
                <CheckCircle2 size={16} className="text-emerald-600 shrink-0" />
              ) : (
                <Clock size={16} className="text-amber-600 shrink-0" />
              )}
              <div>
                <span className="font-black">
                  {effectiveConfig.month} {effectiveConfig.year}
                  {activeSlot ? ` (${activeSlot.title})` : ''}:{' '}
                </span>
                {activePeriodReleased ? (
                  <span className="font-medium">
                    Already released to staff
                    {activePublishedAt ? ` · Last published ${new Date(activePublishedAt).toLocaleString()}` : ''}.
                  </span>
                ) : activeSlot?.id === 'next' ? (
                  <span className="font-medium">
                    Scheduling draft — not yet visible to staff. Release this rota when finalized.
                  </span>
                ) : activeSlot?.id === 'current' ? (
                  <span className="font-medium">
                    Current ongoing month — click Release to Staff to publish/sync the latest schedule to staff logins.
                  </span>
                ) : (
                  <span className="font-medium">Not yet published to staff archive.</span>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {!releaseConfirmOpen && !unreleaseConfirmOpen && (
                <>
                  {isAdmin && onUnreleaseMonth && activeSlot?.id === 'next' && activePeriodReleased && (
                    <button
                      type="button"
                      disabled={isUnreleasing || isReleasing}
                      onClick={() => {
                        setReleaseError(null);
                        setReleaseConfirmOpen(false);
                        setUnreleaseConfirmOpen(true);
                      }}
                      className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-black uppercase tracking-wider transition cursor-pointer disabled:opacity-50 bg-amber-100 hover:bg-amber-200 text-amber-950 border border-amber-300"
                    >
                      <Lock size={13} />
                      <span>Unrelease from Staff</span>
                    </button>
                  )}

                  <button
                    type="button"
                    disabled={isReleasing || isUnreleasing}
                    onClick={() => {
                      setReleaseError(null);
                      setUnreleaseConfirmOpen(false);
                      setReleaseConfirmOpen(true);
                    }}
                    className={`flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-black uppercase tracking-wider transition cursor-pointer disabled:opacity-50 ${
                      !activePeriodReleased
                        ? 'bg-teal-700 hover:bg-teal-800 text-white shadow-sm'
                        : 'bg-white hover:bg-emerald-100/70 text-emerald-900 border border-emerald-300'
                    }`}
                  >
                    <Send size={13} />
                    <span>{activePeriodReleased ? 'Re-release Updates' : 'Release to Staff'}</span>
                  </button>
                </>
              )}
            </div>
          </div>

          {releaseConfirmOpen && (
            <div className="bg-white border border-slate-200 rounded-xl px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-800">
              <span>
                Release <strong>{effectiveConfig.month} {effectiveConfig.year}</strong> ({totalCurrentMonthAllStaffCount}{' '}
                assigned shifts across Nursing &amp; MSA rotas) to all Ward 208 staff members?
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={isReleasing}
                  onClick={handleConfirmRelease}
                  className="px-3.5 py-1.5 bg-teal-700 hover:bg-teal-800 text-white rounded-lg font-bold transition cursor-pointer disabled:opacity-50"
                >
                  {isReleasing ? 'Releasing…' : 'Confirm release'}
                </button>
                <button
                  type="button"
                  disabled={isReleasing}
                  onClick={() => setReleaseConfirmOpen(false)}
                  className="px-3.5 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg font-bold transition cursor-pointer"
                >
                  Cancel
                </button>
              </div>
            </div>
          )}

          {unreleaseConfirmOpen && (
            <div className="bg-white border border-amber-300 rounded-xl px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-800">
              <span>
                Unrelease <strong>{effectiveConfig.month} {effectiveConfig.year}</strong> from all Ward 208 staff accounts? Staff will no longer see next month&apos;s rota until you release it again. Your draft shifts remain saved.
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={isUnreleasing}
                  onClick={handleConfirmUnrelease}
                  className="px-3.5 py-1.5 bg-amber-600 hover:bg-amber-700 text-white rounded-lg font-bold transition cursor-pointer disabled:opacity-50"
                >
                  {isUnreleasing ? 'Unreleasing…' : 'Confirm unrelease'}
                </button>
                <button
                  type="button"
                  disabled={isUnreleasing}
                  onClick={() => setUnreleaseConfirmOpen(false)}
                  className="px-3.5 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg font-bold transition cursor-pointer"
                >
                  Cancel
                </button>
              </div>
            </div>
          )}

          {releaseError && (
            <p role="alert" className="text-xs font-semibold text-rose-700 bg-rose-50 border border-rose-200 rounded-lg px-3 py-2">
              {releaseError}
            </p>
          )}
        </div>
      )}

      {/* Dedicated Duty Rota Switcher: Nursing Duty Rota vs MSA Duty Rota */}
      <div className="p-3 bg-white rounded-2xl border border-slate-200/90 shadow-2xs flex flex-col sm:flex-row sm:items-center justify-between gap-3 no-print">
        <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
          <div className="grid grid-cols-2 sm:inline-flex w-full sm:w-auto gap-1 p-1 bg-slate-100 rounded-xl border border-slate-200">
            <button
              type="button"
              onClick={() => setRotaScope('nursing')}
              className={`flex items-center justify-center gap-1.5 px-3 sm:px-4 py-2 min-h-[40px] rounded-lg text-xs font-black uppercase tracking-wider transition-all cursor-pointer whitespace-nowrap ${
                rotaScope === 'nursing'
                  ? 'bg-slate-900 text-white shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Users size={14} className="shrink-0" />
              <span className="truncate">Nursing Rota</span>
              <span
                className={`px-1.5 py-0.5 rounded-md text-[10px] font-black shrink-0 ${
                  rotaScope === 'nursing' ? 'bg-white/20 text-white' : 'bg-slate-200 text-slate-700'
                }`}
              >
                {nursingStaff.length}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setRotaScope('msa')}
              className={`flex items-center justify-center gap-1.5 px-3 sm:px-4 py-2 min-h-[40px] rounded-lg text-xs font-black uppercase tracking-wider transition-all cursor-pointer whitespace-nowrap ${
                rotaScope === 'msa'
                  ? 'bg-emerald-700 text-white shadow-xs'
                  : 'text-slate-600 hover:text-emerald-800'
              }`}
            >
              <Users size={14} className="shrink-0" />
              <span className="truncate">MSA Rota</span>
              <span
                className={`px-1.5 py-0.5 rounded-md text-[10px] font-black shrink-0 ${
                  rotaScope === 'msa' ? 'bg-white/20 text-white' : 'bg-emerald-100 text-emerald-800'
                }`}
              >
                {msaStaff.length}
              </span>
            </button>
          </div>
        </div>

        <p className="text-[11px] font-semibold text-slate-500">
          {rotaScope === 'msa'
            ? 'Dedicated Medical Service Aid (MSA) duty rota — tracked separately from the Nursing schedule.'
            : 'Nursing schedule only — MSA staff are not counted here and have their own dedicated MSA Duty Rota.'}
        </p>
      </div>

      {/* Top Controls & Action Bar */}
      <div className="p-4 sm:p-5 bg-white rounded-2xl border border-slate-200/90 shadow-sm flex flex-col xl:flex-row items-start xl:items-center justify-between gap-4 no-print">
        
        {/* Left: Ward Title, Ward Selector & View Modes */}
        <div className="flex flex-col sm:flex-row sm:items-center gap-4 flex-wrap">
          <div className="flex items-center gap-3 flex-wrap">
            <div className={`p-2.5 rounded-xl border shrink-0 ${rotaScope === 'msa' ? 'bg-emerald-50 text-emerald-700 border-emerald-200' : 'bg-blue-50 text-blue-600 border-blue-100'}`}>
              <CalendarIcon size={20} />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-lg sm:text-xl font-black text-slate-900 tracking-tight">
                  {effectiveConfig.wardName ? `${effectiveConfig.wardName} — ` : ''}{effectiveConfig.month} {effectiveConfig.year}
                </h2>
                <span className={`px-2 py-0.5 rounded-md text-[10px] font-black uppercase tracking-wider border ${
                  rotaScope === 'msa'
                    ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                    : 'bg-blue-50 text-blue-800 border-blue-200'
                }`}>
                  {activeRotaLabel}
                </span>
              </div>
              <p className="text-xs font-medium text-slate-500">
                {rotaScope === 'msa'
                  ? `Dedicated MSA Duty Rota & Assignments • ${scopedStaff.length} Active MSA Staff`
                  : `Official Nursing Duty Rota & Assignments • ${scopedStaff.length} Active Nursing Personnel`}
              </p>
            </div>
          </div>

          {/* Roster View Mode Segmented Controls */}
          <div className="w-full sm:w-auto grid grid-cols-2 sm:inline-flex gap-1 p-1 bg-slate-100/90 rounded-xl border border-slate-200 shadow-inner">
            <button
              onClick={() => setViewMode('table')}
              className={`flex items-center justify-center gap-1.5 px-3 py-2 min-h-[38px] rounded-lg text-xs font-black uppercase tracking-wider transition-all cursor-pointer whitespace-nowrap ${
                activeViewMode === 'table'
                  ? 'bg-white text-blue-600 shadow-xs'
                  : 'text-slate-500 hover:text-slate-800'
              }`}
            >
              <Table2 size={14} className="shrink-0" />
              <span>Table Grid</span>
            </button>
            {!isStaffOrMsa && !isHeadNurse && (
              <button
                onClick={() => setViewMode('cards')}
                className={`flex items-center justify-center gap-1.5 px-3 py-2 min-h-[38px] rounded-lg text-xs font-black uppercase tracking-wider transition-all cursor-pointer whitespace-nowrap ${
                  activeViewMode === 'cards'
                    ? 'bg-white text-blue-600 shadow-xs'
                    : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                <Layers size={14} className="shrink-0" />
                <span>Staff Cards</span>
              </button>
            )}
            {!isStaffOrMsa && !isHeadNurse && (
              <button
                onClick={() => setViewMode('daily')}
                className={`flex items-center justify-center gap-1.5 px-3 py-2 min-h-[38px] rounded-lg text-xs font-black uppercase tracking-wider transition-all cursor-pointer whitespace-nowrap ${
                  activeViewMode === 'daily'
                    ? 'bg-white text-blue-600 shadow-xs'
                    : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                <ICONS.Save size={14} className="shrink-0" />
                <span>Daily Sheet</span>
              </button>
            )}
            {!isStaffOrMsa && (
              <button
                onClick={() => setViewMode('oncall')}
                className={`flex items-center justify-center gap-1.5 px-3 py-2 min-h-[38px] rounded-lg text-xs font-black uppercase tracking-wider transition-all cursor-pointer whitespace-nowrap ${
                  activeViewMode === 'oncall'
                    ? 'bg-white text-blue-600 shadow-xs'
                    : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                <PhoneCall size={14} className="shrink-0" />
                <span>On-Call List</span>
              </button>
            )}
          </div>
        </div>

        {/* Right: Actions Toolbar (Edit Mode, Reset, Import, Export, Print) */}
        {activeViewMode === 'table' && (
          <div className="flex flex-wrap items-center gap-2 w-full xl:w-auto justify-start sm:justify-end shrink-0 pt-2 xl:pt-0 border-t xl:border-t-0 border-slate-100">
            {/* Edit / View Mode Switch for Supervisors */}
            {canEdit ? (
              <div className="flex p-0.5 bg-slate-100 rounded-xl border border-slate-200">
                <button
                  type="button"
                  onClick={() => setIsEditMode(true)}
                  className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                    isEditMode 
                      ? 'bg-indigo-600 text-white shadow-xs' 
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                  title="Enable interactive cell editing and shift assignment"
                >
                  <Edit3 size={13} />
                  <span>Edit Mode</span>
                </button>
                <button
                  type="button"
                  onClick={() => setIsEditMode(false)}
                  className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                    !isEditMode 
                      ? 'bg-white text-slate-800 shadow-xs' 
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                  title="Switch to protected view (prevent accidental edits)"
                >
                  <Eye size={13} />
                  <span>View Only</span>
                </button>
              </div>
            ) : (
              <div className="flex items-center gap-1.5 px-3 py-1.5 bg-amber-50 border border-amber-200/90 rounded-xl text-xs font-extrabold text-amber-900 shadow-2xs">
                <Lock size={13} className="text-amber-700" />
                <span>Protected Rota (View-Only) • Editing authorized solely for Nurse Supervisors (NS)</span>
              </div>
            )}

            {/* Context Days Toggle */}
            <button
              type="button"
              onClick={() => setShowContextDays(prev => !prev)}
              className={`px-3 py-2 rounded-xl text-xs font-bold transition border cursor-pointer ${
                showContextDays
                  ? 'bg-indigo-50 border-indigo-200 text-indigo-700'
                  : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
              }`}
              title="Show or hide the 5 context days from the previous month"
            >
              Context Days: {showContextDays ? 'On' : 'Off'}
            </button>

            {/* Supervisor Roster Tools (Reset & CSV Import) */}
            {canEdit && (
              <div className="relative">
                <button
                  type="button"
                  onClick={() => setIsToolsOpen(!isToolsOpen)}
                  className="flex items-center gap-1.5 px-3.5 py-2 bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 rounded-xl text-xs font-bold shadow-2xs transition cursor-pointer"
                >
                  <SlidersHorizontal size={14} />
                  <span>Manage</span>
                  <ChevronDown size={13} />
                </button>

                {isToolsOpen && (
                  <div className="absolute right-0 mt-1.5 w-60 bg-white rounded-2xl shadow-xl border border-slate-200 py-1.5 z-40 animate-in fade-in zoom-in-95 duration-150">
                    {onImportCSV && (
                      <button
                        type="button"
                        onClick={() => {
                          setIsToolsOpen(false);
                          fileInputRef.current?.click();
                        }}
                        className="w-full text-left px-3.5 py-2 text-xs text-slate-700 hover:bg-slate-50 flex items-center gap-2 font-medium cursor-pointer"
                      >
                        <Upload size={14} className="text-blue-600" />
                        <span>Import CSV Schedule</span>
                      </button>
                    )}

                    <div className="my-1 border-t border-slate-100" />

                    <button
                      type="button"
                      onClick={() => {
                        setIsToolsOpen(false);
                        setConfirmModal('PREV_5');
                      }}
                      className="w-full text-left px-3.5 py-2 text-xs text-amber-900 hover:bg-amber-50 flex items-center gap-2 font-medium cursor-pointer"
                    >
                      <RotateCcw size={14} className="text-amber-600" />
                      <span>Reset Prev 5 Days ({prev5AssignmentsCount})</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setIsToolsOpen(false);
                        setConfirmModal('CURRENT');
                      }}
                      className="w-full text-left px-3.5 py-2 text-xs text-rose-900 hover:bg-rose-50 flex items-center gap-2 font-medium cursor-pointer"
                    >
                      <Trash2 size={14} className="text-rose-600" />
                      <span>Reset Current Month ({currentMonthAssignmentsCount})</span>
                    </button>
                  </div>
                )}
              </div>
            )}

            {/* Export CSV */}
            {onExportCSV && (
              <button 
                onClick={handleExportScopedCSV}
                className="flex items-center gap-1.5 px-3.5 py-2 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 rounded-xl transition font-bold text-xs shadow-2xs cursor-pointer active:scale-95"
                title={`Download ${activeRotaLabel} as CSV File`}
              >
                <Download size={14} />
                <span>Export CSV</span>
              </button>
            )}



            {/* Print Options & Print / PDF */}
            <div className="flex items-center gap-1.5">
              {!isStaffOrMsa && (
                <label
                  className={`flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold transition border cursor-pointer select-none ${
                    includeTotalsInPrint
                      ? 'bg-sky-50 border-sky-300 text-sky-900'
                      : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                  }`}
                  title="Include the lower daily shift totals and Seniors/Males/CH rows when printing the table grid"
                >
                  <input
                    type="checkbox"
                    checked={includeTotalsInPrint}
                    onChange={(e) => toggleIncludeTotalsInPrint(e.target.checked)}
                    className="w-3.5 h-3.5 rounded text-sky-700 focus:ring-sky-500 cursor-pointer accent-sky-700"
                  />
                  <span>Print Totals</span>
                </label>
              )}

              <button 
                onClick={handlePrint}
                className="flex items-center gap-1.5 px-4 py-2 bg-slate-900 hover:bg-slate-800 text-white rounded-xl transition font-bold text-xs uppercase tracking-wider shadow-sm cursor-pointer active:scale-95"
                title={includeTotalsInPrint ? 'Print or Save Rota as PDF Document (including lower totals rows)' : 'Print or Save Rota as PDF Document'}
              >
                <Printer size={14} />
                <span>Print / PDF</span>
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Temporary Feedback Notification */}
      {feedbackMsg && (
        <div
          role={feedbackTone === 'error' ? 'alert' : 'status'}
          className={`p-3 border text-xs font-medium rounded-xl flex items-center justify-between shadow-2xs animate-in fade-in duration-200 no-print ${
            feedbackTone === 'error'
              ? 'bg-rose-50 border-rose-200 text-rose-900'
              : feedbackTone === 'warning'
              ? 'bg-amber-50 border-amber-200 text-amber-900'
              : 'bg-emerald-50 border-emerald-200 text-emerald-900'
          }`}
        >
          <div className="flex items-center gap-2">
            {feedbackTone === 'error' || feedbackTone === 'warning' ? (
              <AlertTriangle
                size={16}
                className={feedbackTone === 'error' ? 'text-rose-600 shrink-0' : 'text-amber-600 shrink-0'}
              />
            ) : (
              <CheckCircle2 size={16} className="text-emerald-600 shrink-0" />
            )}
            <span>{feedbackMsg}</span>
          </div>
          <button
            type="button"
            onClick={() => setFeedbackMsg(null)}
            className={`font-bold text-xs ml-4 cursor-pointer shrink-0 ${
              feedbackTone === 'error'
                ? 'text-rose-700 hover:text-rose-900'
                : feedbackTone === 'warning'
                ? 'text-amber-700 hover:text-amber-900'
                : 'text-emerald-700 hover:text-emerald-900'
            }`}
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Confirmation Modal for Resets */}
      {confirmModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs animate-in fade-in duration-150 no-print">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl max-w-md w-full p-6 space-y-4">
            <div className="flex items-start justify-between">
              <div className="flex items-center gap-3">
                <div className={`p-2.5 rounded-xl ${confirmModal === 'PREV_5' ? 'bg-amber-100 text-amber-700' : 'bg-rose-100 text-rose-700'}`}>
                  <AlertTriangle size={22} />
                </div>
                <div>
                  <h3 className="text-base font-bold text-slate-900">
                    {confirmModal === 'PREV_5' ? 'Reset Previous Month (Last 5 Days)?' : `Reset Current Month (${effectiveConfig.month} ${effectiveConfig.year})?`}
                  </h3>
                  <p className="text-xs text-slate-500">This action clears duty shift entries for active staff.</p>
                </div>
              </div>
              <button 
                onClick={() => setConfirmModal(null)} 
                className="text-slate-400 hover:text-slate-600 p-1 rounded-lg hover:bg-slate-100 cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>

            <div className="p-3.5 bg-slate-50 rounded-xl border border-slate-100 text-xs text-slate-700 space-y-2">
              {confirmModal === 'PREV_5' ? (
                <>
                  <p>
                    You are about to reset shift entries across the <strong className="text-slate-900">5 context days</strong> preceding {effectiveConfig.month} 1st:
                  </p>
                  <div className="flex flex-wrap gap-1 font-mono text-[11px] text-slate-800 font-bold">
                    {prevMonthLast5Days.map(d => (
                      <span key={d} className="px-2 py-0.5 bg-white rounded border border-slate-200 shadow-2xs">{d}</span>
                    ))}
                  </div>
                  <p className="text-amber-800 font-medium">
                    Currently assigned: <strong>{prev5AssignmentsCount}</strong> shift entries in this period.
                  </p>
                </>
              ) : (
                <>
                  <p>
                    You are about to reset <strong className="text-slate-900">all shift assignments</strong> in the <strong className="text-slate-900">{activeRotaLabel}</strong> for <strong className="text-slate-900">{effectiveConfig.month} {effectiveConfig.year}</strong> across {scopedStaff.length} staff members.
                  </p>
                  <p className="text-rose-800 font-medium">
                    Currently assigned: <strong>{currentMonthAssignmentsCount}</strong> shift entries will be wiped.
                  </p>
                </>
              )}
            </div>

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setConfirmModal(null)}
                className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-bold transition cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={confirmModal === 'PREV_5' ? executeResetPrev5 : executeResetCurrent}
                className={`px-4 py-2 text-white rounded-xl text-xs font-bold transition cursor-pointer ${
                  confirmModal === 'PREV_5'
                    ? 'bg-amber-600 hover:bg-amber-700 shadow-sm'
                    : 'bg-rose-600 hover:bg-rose-700 shadow-sm'
                }`}
              >
                {confirmModal === 'PREV_5' ? 'Confirm Reset 5 Days' : 'Confirm Wipe Current Month'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Sub-view Content Body */}
      {isNextUnreleasedForStaff ? (
        <div className="p-8 bg-amber-50/70 border border-amber-200 rounded-2xl text-center space-y-2 no-print">
          <div className="inline-flex p-3 bg-amber-100 text-amber-700 rounded-xl">
            <Lock size={22} />
          </div>
          <h3 className="text-base font-black text-slate-900">
            {effectiveConfig.month} {effectiveConfig.year} Rota Not Yet Released
          </h3>
          <p className="text-xs text-slate-600 max-w-md mx-auto">
            The Next Scheduling Month rota is currently being prepared by the Ward Supervisor and will appear here once released to staff.
          </p>
        </div>
      ) : (
        <>
          {activeViewMode === 'cards' && (
            <StaffCardsView
              key={rotaScope}
              staff={scopedStaff}
              config={effectiveConfig}
              assignments={assignments}
              onBack={() => setViewMode('table')}
              appTheme={theme}
              showBackButton={false}
              canSaveFooterText={isAdmin}
              onSaveFooterText={onSaveCardFooterText}
            />
          )}

          {activeViewMode === 'daily' && (
            <DailyAssignmentsPrintView
              key={rotaScope}
              staff={scopedStaff}
              config={effectiveConfig}
              assignments={assignments}
              onBack={() => setViewMode('table')}
              appTheme={theme}
              showBackButton={false}
            />
          )}

          {activeViewMode === 'oncall' && (
            <OnCallPrintView
              key={rotaScope}
              staff={scopedStaff}
              allStaff={scopedStaff}
              wards={wards}
              currentWardId={currentWardId}
              config={effectiveConfig}
              assignments={assignments}
              onBack={() => setViewMode('table')}
              appTheme={theme}
              showBackButton={false}
            />
          )}

          {activeViewMode === 'table' && (
            <>
              <div className="hidden print:block mb-4 text-center">
                {effectiveConfig.wardName && (
                  <h2 className="text-lg font-black uppercase tracking-widest text-gray-700 mb-0.5">{effectiveConfig.wardName}</h2>
                )}
                <h1 className="text-2xl font-black uppercase tracking-widest">
                  {effectiveConfig.month} {effectiveConfig.year} {rotaScope === 'msa' ? 'MSA DUTY ROTA' : 'NURSING DUTY ROTA'}
                </h1>
                <p className="text-[10px] text-gray-500 font-bold uppercase mt-1">Generated by AI Staff Manager</p>
              </div>

              <ShiftGrid
                key={rotaScope}
                staff={scopedStaff} 
                config={effectiveConfig} 
                assignments={assignments} 
                onUpdate={onUpdateAssignment}
                onUpdateBatch={onUpdateBatch}
                readOnly={!canEdit || !isEditMode} 
                hideContextDays={!showContextDays}
                includeTotalsInPrint={!isStaffOrMsa && includeTotalsInPrint}
                hideDailyTotals={isStaffOrMsa}
                rotaMode={rotaScope}
                theme={theme}
              />
              
              <div className="hidden print:block mt-8 border-t border-slate-300 pt-4">
                <div className="flex justify-between items-end">
                  <div className="space-y-4">
                    <div className="w-48 h-px bg-slate-400 mb-1" />
                    <p className="text-[10px] font-bold uppercase text-slate-500">Department Head Signature</p>
                  </div>
                  <div className="text-right">
                    <p className="text-[8px] font-black text-slate-400 uppercase tracking-widest">Printed on {new Date().toLocaleDateString()}</p>
                  </div>
                </div>
              </div>
            </>
          )}
        </>
      )}
    </div>
  );
};

export default CalendarView;
