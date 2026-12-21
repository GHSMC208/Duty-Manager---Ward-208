import React, { useState, useMemo } from 'react';
import {
  CheckCircle2,
  Lock,
  Send,
  Printer,
  Search,
  Edit3,
  Plus,
  Trash2,
  X,
  RotateCcw,
  ShieldCheck,
  AlertCircle,
  CalendarRange
} from 'lucide-react';
import type {
  AnnualLeavePlanData,
  AnnualLeaveEntry,
  AnnualLeaveMonthKey,
  AnnualLeaveColor
} from '../types';
import { ANNUAL_LEAVE_MONTH_KEYS, INITIAL_ANNUAL_LEAVE_PLAN_2027 } from '../lib/initialAnnualLeavePlan';

interface AnnualLeavePlanViewProps {
  plan: AnnualLeavePlanData | null;
  canManage: boolean;
  isAdmin?: boolean;
  currentStaffName?: string;
  currentStaffCpr?: string;
  adminDisplayName?: string;
  onUpdatePlan?: (updater: (prev: AnnualLeavePlanData) => AnnualLeavePlanData) => void;
  onReleasePlan?: (planToRelease: AnnualLeavePlanData) => Promise<{ ok: boolean; error?: string }>;
  onUnreleasePlan?: (year: number) => Promise<{ ok: boolean; error?: string }>;
  onPrint?: () => void;
}

const CELL_COLORS: Record<AnnualLeaveColor, { bg: string; label: string; chipBg: string }> = {
  first_half: {
    bg: 'bg-[#ff0000] text-black',
    label: 'First half: 1–15',
    chipBg: 'bg-[#ff0000] text-black border-red-700'
  },
  second_half: {
    bg: 'bg-[#ffff00] text-black',
    label: 'Second half: 16–30',
    chipBg: 'bg-[#ffff00] text-black border-amber-500'
  },
  full_month: {
    bg: 'bg-[#92d050] text-black',
    label: 'Full Month',
    chipBg: 'bg-[#92d050] text-black border-emerald-700'
  },
  partial: {
    bg: 'bg-[#ffc000] text-black',
    label: 'Custom / Partial',
    chipBg: 'bg-[#ffc000] text-black border-amber-600'
  }
};

const normalizeMatch = (value?: string) =>
  (value || '')
    .toLowerCase()
    .replace(/^\((msa|ws|ha|cp)\)\s*/i, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

export const AnnualLeavePlanView: React.FC<AnnualLeavePlanViewProps> = ({
  plan,
  canManage,
  isAdmin = false,
  currentStaffName,
  currentStaffCpr,
  adminDisplayName = 'Ward Administrator',
  onUpdatePlan,
  onReleasePlan,
  onUnreleasePlan,
  onPrint
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [isEditMode, setIsEditMode] = useState(false);
  const [editingCell, setEditingCell] = useState<{
    entryId: string;
    month: AnnualLeaveMonthKey;
    range: string;
    color: AnnualLeaveColor;
  } | null>(null);
  const [addingRow, setAddingRow] = useState(false);
  const [newStaffName, setNewStaffName] = useState('');
  const [newStaffCpr, setNewStaffCpr] = useState('');
  const [newStaffSection, setNewStaffSection] = useState<'nursing' | 'msa'>('nursing');
  const [busyAction, setBusyAction] = useState(false);
  const [feedback, setFeedback] = useState<{ tone: 'success' | 'error'; text: string } | null>(null);
  const [confirmUnrelease, setConfirmUnrelease] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);

  const isVisibleToStaff = Boolean(plan && plan.isApproved && plan.isReleased);

  const filteredEntries = useMemo(() => {
    if (!plan) return { nursing: [] as AnnualLeaveEntry[], msa: [] as AnnualLeaveEntry[] };
    const q = searchQuery.trim().toLowerCase();
    const list = q
      ? plan.entries.filter(
          e => e.staffName.toLowerCase().includes(q) || e.cpr.toLowerCase().includes(q)
        )
      : plan.entries;
    return {
      nursing: list.filter(e => e.section === 'nursing'),
      msa: list.filter(e => e.section === 'msa')
    };
  }, [plan, searchQuery]);

  const isOwnRow = (entry: AnnualLeaveEntry): boolean => {
    if (canManage) return false;
    if (currentStaffCpr && entry.cpr && entry.cpr.trim() === currentStaffCpr.trim()) return true;
    const target = normalizeMatch(currentStaffName);
    const rowName = normalizeMatch(entry.staffName);
    if (!target || !rowName) return false;
    return target === rowName || target.includes(rowName) || rowName.includes(target);
  };

  if (!canManage && !isVisibleToStaff) {
    return (
      <div className="bg-white p-8 sm:p-10 rounded-3xl border border-slate-200 shadow-sm text-center max-w-2xl mx-auto space-y-4">
        <div className="w-14 h-14 mx-auto rounded-2xl bg-amber-50 border border-amber-200 text-amber-600 flex items-center justify-center">
          <Lock size={26} />
        </div>
        <div className="space-y-1.5">
          <h3 className="text-lg font-black text-slate-900">Annual Leave Plan Not Released Yet</h3>
          <p className="text-xs text-slate-600 leading-relaxed max-w-md mx-auto">
            The <strong>Ward 208 CCU Annual Leave Plan</strong> will appear here automatically for all staff once it has
            been approved and released by the Ward Administrator.
          </p>
        </div>
      </div>
    );
  }

  if (!plan) return null;

  const handleToggleApproval = () => {
    if (!onUpdatePlan || !isAdmin) return;
    setFeedback(null);
    setConfirmUnrelease(false);

    if (plan.isApproved) {
      if (plan.isReleased) {
        setFeedback({
          tone: 'error',
          text: 'Unrelease the plan from staff first before revoking admin approval.'
        });
        return;
      }
      onUpdatePlan(prev => ({
        ...prev,
        isApproved: false,
        approvedAt: undefined,
        approvedBy: undefined
      }));
      setFeedback({ tone: 'success', text: 'Admin approval revoked. Plan is back in draft review.' });
    } else {
      onUpdatePlan(prev => ({
        ...prev,
        isApproved: true,
        approvedAt: new Date().toISOString(),
        approvedBy: adminDisplayName
      }));
      setFeedback({
        tone: 'success',
        text: 'Annual Leave Plan approved. You can now release it to all Ward 208 staff.'
      });
    }
  };

  const handleRelease = async () => {
    if (!onReleasePlan || !isAdmin || busyAction) return;
    setFeedback(null);
    if (!plan.isApproved) {
      setFeedback({
        tone: 'error',
        text: 'Please approve the Annual Leave Plan before releasing it to staff.'
      });
      return;
    }
    setBusyAction(true);
    try {
      const res = await onReleasePlan(plan);
      if (res.ok) {
        setIsEditMode(false);
        setEditingCell(null);
        setFeedback({
          tone: 'success',
          text: `Annual Leave Plan (${plan.year}) has been released and is now visible to all Ward 208 staff accounts.`
        });
      } else {
        setFeedback({
          tone: 'error',
          text: res.error || 'Unable to release Annual Leave Plan. Please try again.'
        });
      }
    } finally {
      setBusyAction(false);
    }
  };

  const handleUnrelease = async () => {
    if (!onUnreleasePlan || !isAdmin || busyAction) return;
    setFeedback(null);
    setBusyAction(true);
    try {
      const res = await onUnreleasePlan(plan.year);
      if (res.ok) {
        setConfirmUnrelease(false);
        setFeedback({
          tone: 'success',
          text: `Annual Leave Plan (${plan.year}) has been unreleased from staff accounts. Your draft remains saved.`
        });
      } else {
        setFeedback({
          tone: 'error',
          text: res.error || 'Unable to unrelease Annual Leave Plan. Please try again.'
        });
      }
    } finally {
      setBusyAction(false);
    }
  };

  const handleSaveCell = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingCell || !onUpdatePlan) return;
    const cleanRange = editingCell.range.trim();
    onUpdatePlan(prev => ({
      ...prev,
      entries: prev.entries.map(entry => {
        if (entry.id !== editingCell.entryId) return entry;
        const nextMonths = { ...entry.months };
        if (!cleanRange) {
          delete nextMonths[editingCell.month];
        } else {
          nextMonths[editingCell.month] = {
            range: cleanRange,
            color: editingCell.color
          };
        }
        return { ...entry, months: nextMonths };
      })
    }));
    setEditingCell(null);
  };

  const handleClearCell = () => {
    if (!editingCell || !onUpdatePlan) return;
    onUpdatePlan(prev => ({
      ...prev,
      entries: prev.entries.map(entry => {
        if (entry.id !== editingCell.entryId) return entry;
        const nextMonths = { ...entry.months };
        delete nextMonths[editingCell.month];
        return { ...entry, months: nextMonths };
      })
    }));
    setEditingCell(null);
  };

  const handleAddRow = (e: React.FormEvent) => {
    e.preventDefault();
    if (!onUpdatePlan || !newStaffName.trim()) return;
    const newEntry: AnnualLeaveEntry = {
      id: `alp-${Date.now()}`,
      staffName: newStaffName.trim(),
      cpr: newStaffCpr.trim(),
      section: newStaffSection,
      months: {}
    };
    onUpdatePlan(prev => ({
      ...prev,
      entries: [...prev.entries, newEntry]
    }));
    setNewStaffName('');
    setNewStaffCpr('');
    setAddingRow(false);
  };

  const handleDeleteRow = (entryId: string) => {
    if (!onUpdatePlan) return;
    onUpdatePlan(prev => ({
      ...prev,
      entries: prev.entries.filter(e => e.id !== entryId)
    }));
  };

  const handleResetTemplate = () => {
    if (!onUpdatePlan) return;
    onUpdatePlan(prev => ({
      ...INITIAL_ANNUAL_LEAVE_PLAN_2027,
      isApproved: prev.isApproved,
      approvedAt: prev.approvedAt,
      approvedBy: prev.approvedBy,
      isReleased: prev.isReleased,
      releasedAt: prev.releasedAt,
      releasedBy: prev.releasedBy
    }));
    setConfirmReset(false);
    setFeedback({ tone: 'success', text: 'Restored default Ward 208 CCU 2027 Annual Leave Plan entries.' });
  };

  const renderStaffRow = (entry: AnnualLeaveEntry) => {
    const own = isOwnRow(entry);
    return (
      <tr
        key={entry.id}
        className={own ? 'bg-indigo-50/90 print:bg-white' : 'bg-white hover:bg-slate-50/70'}
      >
        <td className="border border-slate-700 px-2.5 py-1.5 text-[11px] sm:text-xs font-bold text-slate-900 whitespace-nowrap">
          <div className="flex items-center justify-between gap-2">
            <span className="flex items-center gap-1.5">
              <span>{entry.staffName}</span>
              {own && (
                <span className="px-1.5 py-0.5 rounded bg-indigo-600 text-white text-[9px] font-black uppercase no-print">
                  You
                </span>
              )}
            </span>
            {canManage && isEditMode && (
              <button
                type="button"
                onClick={() => handleDeleteRow(entry.id)}
                className="p-0.5 text-slate-400 hover:text-rose-600 transition cursor-pointer no-print"
                title="Remove row"
                aria-label={`Remove ${entry.staffName}`}
              >
                <Trash2 size={12} />
              </button>
            )}
          </div>
        </td>
        <td className="border border-slate-700 px-2 py-1.5 text-[11px] sm:text-xs font-bold text-slate-800 text-center tabular-nums whitespace-nowrap">
          {entry.cpr}
        </td>
        {ANNUAL_LEAVE_MONTH_KEYS.map(mKey => {
          const cellData = entry.months[mKey];
          const colorCls = cellData ? CELL_COLORS[cellData.color]?.bg || '' : '';
          return (
            <td
              key={mKey}
              onClick={() => {
                if (!canManage || !isEditMode) return;
                setEditingCell({
                  entryId: entry.id,
                  month: mKey,
                  range: cellData?.range || '',
                  color: cellData?.color || 'first_half'
                });
              }}
              className={`border border-slate-700 px-1 py-1.5 text-[11px] sm:text-xs font-bold text-center tabular-nums whitespace-nowrap min-w-[54px] ${colorCls} ${
                canManage && isEditMode ? 'cursor-pointer hover:ring-2 hover:ring-indigo-500 hover:ring-inset' : ''
              }`}
              title={
                canManage && isEditMode
                  ? `Click to edit ${entry.staffName} – ${mKey}`
                  : cellData
                  ? `${entry.staffName}: ${mKey} ${cellData.range}`
                  : undefined
              }
            >
              {cellData?.range || ''}
            </td>
          );
        })}
      </tr>
    );
  };

  return (
    <div className="space-y-5">
      {/* Admin / Supervisor Control & Approval Header */}
      {canManage && (
        <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 shadow-xs space-y-4 no-print">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[10px] font-black uppercase tracking-wider bg-slate-900 text-white">
                  <CalendarRange size={12} />
                  Annual Leave Plan
                </span>
                <span
                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-black uppercase border ${
                    plan.isApproved
                      ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                      : 'bg-amber-50 text-amber-800 border-amber-200'
                  }`}
                >
                  {plan.isApproved ? <ShieldCheck size={12} /> : <AlertCircle size={12} />}
                  {plan.isApproved ? 'Approved by Admin' : 'Pending Admin Approval'}
                </span>
                <span
                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-black uppercase border ${
                    plan.isReleased
                      ? 'bg-indigo-50 text-indigo-800 border-indigo-200'
                      : 'bg-slate-100 text-slate-600 border-slate-200'
                  }`}
                >
                  {plan.isReleased ? <CheckCircle2 size={12} /> : <Lock size={12} />}
                  {plan.isReleased ? 'Released to All Staff' : 'Not Released to Staff'}
                </span>
              </div>
              <p className="text-xs text-slate-500">
                Review and approve the {plan.year} Annual Leave Plan, then release it so all Ward 208 staff accounts can
                view it.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {isAdmin && (
                <>
                  <button
                    type="button"
                    disabled={busyAction}
                    onClick={handleToggleApproval}
                    className={`px-3.5 py-2 rounded-xl text-xs font-black transition flex items-center gap-1.5 cursor-pointer disabled:opacity-50 ${
                      plan.isApproved
                        ? 'bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-300'
                        : 'bg-slate-900 hover:bg-slate-800 text-white shadow-xs'
                    }`}
                  >
                    <ShieldCheck size={14} />
                    <span>{plan.isApproved ? 'Approved (Click to Revoke)' : 'Approve Plan'}</span>
                  </button>

                  {plan.isReleased ? (
                    <>
                      <button
                        type="button"
                        disabled={busyAction}
                        onClick={handleRelease}
                        className="px-3.5 py-2 rounded-xl text-xs font-black bg-teal-700 hover:bg-teal-800 text-white transition flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                      >
                        <Send size={13} />
                        <span>{busyAction ? 'Updating…' : 'Re-release Updates'}</span>
                      </button>
                      <button
                        type="button"
                        disabled={busyAction}
                        onClick={() => setConfirmUnrelease(true)}
                        className="px-3.5 py-2 rounded-xl text-xs font-black bg-amber-50 hover:bg-amber-100 text-amber-900 border border-amber-300 transition flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                      >
                        <Lock size={13} />
                        <span>Unrelease</span>
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      disabled={busyAction || !plan.isApproved}
                      onClick={handleRelease}
                      title={
                        plan.isApproved
                          ? 'Release approved Annual Leave Plan to all staff accounts'
                          : 'Approve the plan first before releasing to staff'
                      }
                      className="px-4 py-2 rounded-xl text-xs font-black bg-teal-700 hover:bg-teal-800 disabled:opacity-45 text-white transition flex items-center gap-1.5 shadow-xs cursor-pointer disabled:cursor-not-allowed"
                    >
                      <Send size={13} />
                      <span>{busyAction ? 'Releasing…' : 'Release to All Staff'}</span>
                    </button>
                  )}
                </>
              )}

              <button
                type="button"
                onClick={() => {
                  setIsEditMode(prev => !prev);
                  setEditingCell(null);
                  setAddingRow(false);
                }}
                className={`px-3.5 py-2 rounded-xl text-xs font-black border transition flex items-center gap-1.5 cursor-pointer ${
                  isEditMode
                    ? 'bg-indigo-600 text-white border-indigo-700 shadow-xs'
                    : 'bg-white hover:bg-slate-50 text-slate-700 border-slate-200'
                }`}
              >
                <Edit3 size={13} />
                <span>{isEditMode ? 'Done Editing' : 'Edit Plan'}</span>
              </button>
            </div>
          </div>

          {confirmUnrelease && (
            <div className="bg-amber-50 border border-amber-300 rounded-xl p-3 flex flex-wrap items-center justify-between gap-3 text-xs text-amber-950">
              <span>
                Unrelease the <strong>{plan.year} Annual Leave Plan</strong> from all staff accounts? Your draft and edits
                will remain saved.
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={busyAction}
                  onClick={handleUnrelease}
                  className="px-3 py-1.5 bg-amber-600 hover:bg-amber-700 text-white rounded-lg font-bold cursor-pointer disabled:opacity-50"
                >
                  {busyAction ? 'Unreleasing…' : 'Confirm Unrelease'}
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmUnrelease(false)}
                  className="px-3 py-1.5 bg-white border border-slate-200 text-slate-700 rounded-lg font-bold cursor-pointer"
                >
                  Cancel
                </button>
              </div>
            </div>
          )}

          {isEditMode && (
            <div className="bg-indigo-50/70 border border-indigo-200 rounded-xl p-3 flex flex-wrap items-center justify-between gap-3 text-xs text-indigo-950">
              <span className="font-semibold">
                Edit mode active: click any month cell in the table to change its leave dates or highlight color.
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setAddingRow(prev => !prev)}
                  className="px-3 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg font-bold flex items-center gap-1 cursor-pointer"
                >
                  <Plus size={13} />
                  <span>Add Staff Row</span>
                </button>
                {!confirmReset ? (
                  <button
                    type="button"
                    onClick={() => setConfirmReset(true)}
                    className="px-3 py-1.5 bg-white hover:bg-slate-100 border border-slate-200 text-slate-700 rounded-lg font-bold flex items-center gap-1 cursor-pointer"
                  >
                    <RotateCcw size={12} />
                    <span>Reset 2027 Plan</span>
                  </button>
                ) : (
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={handleResetTemplate}
                      className="px-2.5 py-1.5 bg-rose-600 hover:bg-rose-700 text-white rounded-lg font-bold cursor-pointer"
                    >
                      Confirm Reset
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmReset(false)}
                      className="px-2.5 py-1.5 bg-white border border-slate-200 text-slate-700 rounded-lg font-bold cursor-pointer"
                    >
                      Cancel
                    </button>
                  </div>
                )}
              </div>
            </div>
          )}

          {addingRow && isEditMode && (
            <form
              onSubmit={handleAddRow}
              className="bg-slate-50 border border-slate-200 rounded-xl p-3 flex flex-wrap items-end gap-3 text-xs"
            >
              <label className="flex-1 min-w-[160px]">
                <span className="block text-[10px] font-black uppercase text-slate-600 mb-1">Staff Name</span>
                <input
                  type="text"
                  required
                  value={newStaffName}
                  onChange={e => setNewStaffName(e.target.value)}
                  placeholder="Full name"
                  className="w-full px-3 py-2 bg-white border border-slate-200 rounded-lg font-medium text-slate-800 outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </label>
              <label className="w-40">
                <span className="block text-[10px] font-black uppercase text-slate-600 mb-1">CPR</span>
                <input
                  type="text"
                  value={newStaffCpr}
                  onChange={e => setNewStaffCpr(e.target.value)}
                  placeholder="CPR number"
                  className="w-full px-3 py-2 bg-white border border-slate-200 rounded-lg font-medium text-slate-800 outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </label>
              <label className="w-36">
                <span className="block text-[10px] font-black uppercase text-slate-600 mb-1">Section</span>
                <select
                  value={newStaffSection}
                  onChange={e => setNewStaffSection(e.target.value as 'nursing' | 'msa')}
                  className="w-full px-3 py-2 bg-white border border-slate-200 rounded-lg font-bold text-slate-800 outline-none focus:ring-2 focus:ring-indigo-500"
                >
                  <option value="nursing">Nursing</option>
                  <option value="msa">MSA</option>
                </select>
              </label>
              <div className="flex items-center gap-2">
                <button
                  type="submit"
                  className="px-3.5 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg font-bold cursor-pointer"
                >
                  Add Row
                </button>
                <button
                  type="button"
                  onClick={() => setAddingRow(false)}
                  className="px-3 py-2 bg-white border border-slate-200 text-slate-600 rounded-lg font-bold cursor-pointer"
                >
                  Cancel
                </button>
              </div>
            </form>
          )}

          {feedback && (
            <div
              role={feedback.tone === 'error' ? 'alert' : 'status'}
              className={`px-3.5 py-2.5 rounded-xl border text-xs font-bold flex items-center gap-2 ${
                feedback.tone === 'success'
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                  : 'bg-rose-50 border-rose-200 text-rose-700'
              }`}
            >
              {feedback.tone === 'success' ? (
                <CheckCircle2 size={15} className="text-emerald-600 shrink-0" />
              ) : (
                <AlertCircle size={15} className="text-rose-600 shrink-0" />
              )}
              <span>{feedback.text}</span>
            </div>
          )}
        </div>
      )}

      {/* Search & Print Toolbar */}
      <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-xs space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 no-print">
          <div className="flex items-center gap-2">
            <h3 className="text-sm font-black text-slate-900 uppercase tracking-wide">{plan.title}</h3>
            {plan.isApproved && plan.isReleased && (
              <span className="px-2 py-0.5 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-700 text-[10px] font-black uppercase">
                Approved &amp; Released
              </span>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                type="search"
                value={searchQuery}
                onChange={e => setSearchQuery(e.target.value)}
                placeholder="Search staff or CPR…"
                className="pl-8 pr-3 py-1.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium text-slate-800 outline-none focus:ring-2 focus:ring-indigo-500 w-52"
              />
            </div>
            <button
              type="button"
              onClick={() => (onPrint ? onPrint() : window.print())}
              className="px-3.5 py-1.5 bg-slate-900 hover:bg-slate-800 text-white rounded-xl text-xs font-black flex items-center gap-1.5 transition cursor-pointer"
            >
              <Printer size={13} />
              <span>Print Plan</span>
            </button>
          </div>
        </div>

        {/* Official Annual Leave Plan Table (Current Balance & Projected Balance removed) */}
        <div className="overflow-x-auto">
          <table className="w-full border-collapse border-2 border-slate-900 text-left">
            <thead>
              <tr>
                <th
                  colSpan={14}
                  className="bg-[#1b365d] text-white text-center py-2.5 px-4 text-sm sm:text-base font-black tracking-wide uppercase border border-slate-900"
                >
                  {plan.title}
                </th>
              </tr>
              <tr className="bg-[#b4c6e7] text-slate-900">
                <th className="border border-slate-800 px-2.5 py-2 text-xs font-black whitespace-nowrap">
                  Staff Name
                </th>
                <th className="border border-slate-800 px-2 py-2 text-xs font-black text-center whitespace-nowrap">
                  CPR
                </th>
                {ANNUAL_LEAVE_MONTH_KEYS.map(m => (
                  <th
                    key={m}
                    className="border border-slate-800 px-1.5 py-2 text-xs font-black text-center whitespace-nowrap"
                  >
                    {m}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {filteredEntries.nursing.map(renderStaffRow)}

              {filteredEntries.msa.length > 0 && (
                <>
                  <tr className="bg-slate-100">
                    <td
                      colSpan={14}
                      className="border border-slate-800 px-2.5 py-1.5 text-xs font-black text-slate-900 uppercase tracking-wider"
                    >
                      MSA
                    </td>
                  </tr>
                  {filteredEntries.msa.map(renderStaffRow)}
                </>
              )}

              {filteredEntries.nursing.length === 0 && filteredEntries.msa.length === 0 && (
                <tr>
                  <td colSpan={14} className="border border-slate-700 py-8 text-center text-xs text-slate-500">
                    No matching staff entries found.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        {/* Color Legend matching attached Ward 208 CCU plan */}
        <div className="grid grid-cols-1 sm:grid-cols-4 gap-2 pt-1 text-xs font-black text-center">
          <div className="bg-[#ff0000] text-black border border-slate-800 py-1.5 px-3">First half: 1–15</div>
          <div className="bg-[#ffff00] text-black border border-slate-800 py-1.5 px-3">Second half: 16–30</div>
          <div className="bg-[#92d050] text-black border border-slate-800 py-1.5 px-3">Full Month</div>
          <div className="bg-[#ffc000] text-black border border-slate-800 py-1.5 px-3">Partial / Custom</div>
        </div>
      </div>

      {/* Inline Cell Editor Modal (Admin Edit Mode) */}
      {editingCell && canManage && isEditMode && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[1px] grid place-items-center p-4 no-print"
          onClick={() => setEditingCell(null)}
        >
          <form
            onSubmit={handleSaveCell}
            onClick={e => e.stopPropagation()}
            className="w-full max-w-sm bg-white rounded-2xl border border-slate-200 shadow-xl p-5 space-y-4"
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <h4 className="text-sm font-black text-slate-900">
                  {plan.entries.find(e => e.id === editingCell.entryId)?.staffName}
                </h4>
                <p className="text-xs text-slate-500">
                  {editingCell.month} {plan.year} Annual Leave Dates
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditingCell(null)}
                className="p-1 text-slate-400 hover:text-slate-700 rounded-lg cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>

            <div className="space-y-2">
              <label className="block text-xs font-black uppercase text-slate-700">Date Range</label>
              <input
                type="text"
                autoFocus
                value={editingCell.range}
                onChange={e => setEditingCell(prev => (prev ? { ...prev, range: e.target.value } : null))}
                placeholder="e.g. 1-15, 16-31, 1-30"
                className="w-full px-3 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm font-bold text-slate-900 outline-none focus:ring-2 focus:ring-indigo-500"
              />
              <div className="flex flex-wrap gap-1.5 pt-1">
                {[
                  { label: '1-15', color: 'first_half' as AnnualLeaveColor },
                  { label: '16-30', color: 'second_half' as AnnualLeaveColor },
                  { label: '16-31', color: 'second_half' as AnnualLeaveColor },
                  { label: '1-30', color: 'full_month' as AnnualLeaveColor },
                  { label: '1-31', color: 'full_month' as AnnualLeaveColor }
                ].map(preset => (
                  <button
                    key={preset.label}
                    type="button"
                    onClick={() =>
                      setEditingCell(prev => (prev ? { ...prev, range: preset.label, color: preset.color } : null))
                    }
                    className="px-2 py-1 text-[11px] font-bold bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg cursor-pointer"
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-2">
              <label className="block text-xs font-black uppercase text-slate-700">Highlight Color</label>
              <div className="grid grid-cols-2 gap-2">
                {(Object.keys(CELL_COLORS) as AnnualLeaveColor[]).map(colorKey => (
                  <button
                    key={colorKey}
                    type="button"
                    onClick={() => setEditingCell(prev => (prev ? { ...prev, color: colorKey } : null))}
                    className={`px-3 py-2 rounded-xl border text-xs font-black transition cursor-pointer ${
                      CELL_COLORS[colorKey].chipBg
                    } ${editingCell.color === colorKey ? 'ring-2 ring-slate-900 ring-offset-1' : 'opacity-80 hover:opacity-100'}`}
                  >
                    {CELL_COLORS[colorKey].label}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={handleClearCell}
                className="px-3 py-2 text-xs font-bold text-rose-600 bg-rose-50 hover:bg-rose-100 border border-rose-200 rounded-xl cursor-pointer"
              >
                Clear Cell
              </button>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setEditingCell(null)}
                  className="px-3 py-2 text-xs font-bold text-slate-600 bg-slate-100 hover:bg-slate-200 rounded-xl cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 text-xs font-black text-white bg-indigo-600 hover:bg-indigo-700 rounded-xl cursor-pointer"
                >
                  Save Cell
                </button>
              </div>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};

export default AnnualLeavePlanView;
