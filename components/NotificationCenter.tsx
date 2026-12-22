import React, { useState, useMemo } from 'react';
import {
  DutyExchangeRequest,
  AppNotification,
  UserAccount,
  StaffMember,
  WardInfo,
  WardTransferRequest,
  ThemeType
} from '../types';
import type { SharedSwapInboxItem } from '../lib/dutySwapUtils';
import {
  Bell,
  ChevronDown,
  ChevronUp,
  Check,
  X,
  ArrowRightLeft,
  CheckCircle2
} from 'lucide-react';

interface NotificationCenterProps {
  currentUser: UserAccount;
  currentStaff?: StaffMember | null;
  currentWard?: WardInfo;
  exchangeRequests: DutyExchangeRequest[];
  wardTransferRequests?: WardTransferRequest[];
  notifications: AppNotification[];
  cloudSwapInbox?: SharedSwapInboxItem[];
  theme?: ThemeType;
  onPeerRespond: (requestId: string, accept: boolean, note?: string) => void;
  onWsRespond: (requestId: string, approve: boolean, note?: string) => void;
  onTargetWsRespondTransfer?: (requestId: string, accept: boolean, note?: string) => void;
  onAdminRespondTransfer?: (requestId: string, approve: boolean, note?: string) => void;
  onMarkNotificationRead: (notificationId: string) => void;
  onClearNotifications: () => void;
  onOpenApprovals?: () => void;
}

function formatFriendlyDate(dateStr?: string): string {
  if (!dateStr || !/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return dateStr || '';
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  return dt.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

function cleanNotificationText(text: string): string {
  return (text || '').replace(/[\u{1F300}-\u{1FAFF}\u2600-\u27BF]/gu, '').replace(/\s+/g, ' ').trim();
}

export const NotificationCenter: React.FC<NotificationCenterProps> = ({
  currentUser,
  currentStaff,
  exchangeRequests,
  notifications,
  cloudSwapInbox = [],
  theme = 'Professional',
  onPeerRespond,
  onWsRespond,
  onMarkNotificationRead,
  onClearNotifications,
  onOpenApprovals
}) => {
  const [activeTab, setActiveTab] = useState<'pending_action' | 'activity' | 'history'>('pending_action');
  const [responseNotes, setResponseNotes] = useState<Record<string, string>>({});
  const [isOpen, setIsOpen] = useState<boolean>(false);

  const userEmail = (currentUser.email || currentStaff?.email || '').toLowerCase().trim();
  const userStaffId = currentStaff?.id || currentUser.staffMemberId || '';
  const isHeadNurse =
    currentUser.role === 'head_nurse' ||
    currentUser.role === 'ward_supervisor' ||
    currentUser.nurseDesignation === 'HN';

  const isWardApprover =
    !isHeadNurse &&
    (currentUser.role === 'admin' || currentUser.role === 'nurse_supervisor' || currentUser.nurseDesignation === 'NS');

  const isAuthorizedApprover =
    !isHeadNurse && !!(currentStaff?.isAuthorizedDutyApprover || currentUser.isAuthorizedDutyApprover);

  const myNotifications = useMemo(
    () =>
      notifications.filter(n => {
        if (n.recipientEmail && n.recipientEmail.toLowerCase().trim() === userEmail) return true;
        if (userStaffId && n.recipientStaffId === userStaffId) return true;
        if ((isWardApprover || isHeadNurse) && (n.recipientRole === 'ward_supervisor' || n.type === 'exchange_ws_request')) {
          return true;
        }
        if (isAuthorizedApprover && n.type === 'exchange_ws_request') return true;
        return false;
      }),
    [notifications, userEmail, userStaffId, isWardApprover, isHeadNurse, isAuthorizedApprover]
  );

  const unreadCount = myNotifications.filter(n => !n.isRead).length;

  const pendingPeerRequestsForMe = useMemo(
    () =>
      exchangeRequests.filter(req => {
        if (req.status !== 'pending_peer') return false;
        if (userStaffId && req.targetStaffId === userStaffId) return true;
        if (userEmail && req.targetStaffEmail.toLowerCase().trim() === userEmail) return true;
        return false;
      }),
    [exchangeRequests, userStaffId, userEmail]
  );

  const pendingWsRequestsForMe = useMemo(
    () =>
      exchangeRequests.filter(req => {
        if (req.status !== 'pending_ws') return false;
        return isWardApprover || isAuthorizedApprover;
      }),
    [exchangeRequests, isWardApprover, isAuthorizedApprover]
  );

  // Live cloud Duty Exchange / Shift Swap status for Admin / Supervisor
  const pendingCloudSwapsReady = useMemo(
    () =>
      isWardApprover
        ? cloudSwapInbox.filter(s => s.adminStatus === 'Pending' && s.peerStatus === 'accepted')
        : [],
    [cloudSwapInbox, isWardApprover]
  );

  const pendingCloudSwapsAwaitingPeer = useMemo(
    () =>
      isWardApprover
        ? cloudSwapInbox.filter(s => s.adminStatus === 'Pending' && s.peerStatus === 'pending')
        : [],
    [cloudSwapInbox, isWardApprover]
  );

  const totalActionableCount =
    pendingPeerRequestsForMe.length + pendingWsRequestsForMe.length + pendingCloudSwapsReady.length;

  const totalPendingSwaps =
    totalActionableCount + pendingCloudSwapsAwaitingPeer.length;

  const handleNoteChange = (reqId: string, val: string) => {
    setResponseNotes(prev => ({ ...prev, [reqId]: val }));
  };

  // Theme tokens matching App.tsx across all 5 themes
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

  const subtleDivider = isNight
    ? 'border-slate-700/70'
    : theme === 'Day'
    ? 'border-stone-200/80'
    : 'border-slate-200/80';

  const mutedText = isNight
    ? 'text-slate-400'
    : theme === 'Day'
    ? 'text-stone-500'
    : 'text-slate-500';

  const headingText = isNight
    ? 'text-slate-100'
    : theme === 'Day'
    ? 'text-stone-900'
    : 'text-slate-900';

  const iconSurface = isNight
    ? 'bg-slate-800 text-sky-300'
    : theme === 'Colorful'
    ? 'bg-emerald-50 text-emerald-700'
    : theme === 'Attractive'
    ? 'bg-indigo-50 text-indigo-700'
    : theme === 'Day'
    ? 'bg-stone-100 text-stone-700'
    : 'bg-slate-100 text-slate-700';

  const primaryBtn = isNight
    ? 'bg-sky-600 hover:bg-sky-500 text-white'
    : theme === 'Colorful'
    ? 'bg-emerald-700 hover:bg-emerald-800 text-white'
    : theme === 'Attractive'
    ? 'bg-indigo-700 hover:bg-indigo-800 text-white'
    : theme === 'Day'
    ? 'bg-stone-800 hover:bg-stone-900 text-stone-50'
    : 'bg-slate-800 hover:bg-slate-900 text-white';

  const secondaryBtn = isNight
    ? 'border-slate-700 bg-slate-800/80 hover:bg-slate-800 text-slate-200'
    : theme === 'Day'
    ? 'border-stone-200 bg-white hover:bg-stone-50 text-stone-700'
    : 'border-slate-200 bg-white hover:bg-slate-50 text-slate-700';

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

  // Build concise, scannable summary parts (zero pill clutter)
  const summaryParts: string[] = [];
  if (totalActionableCount > 0) {
    summaryParts.push(`${totalActionableCount} ready for approval`);
  }
  if (pendingCloudSwapsAwaitingPeer.length > 0) {
    summaryParts.push(`${pendingCloudSwapsAwaitingPeer.length} awaiting colleague`);
  }
  if (unreadCount > 0) {
    summaryParts.push(`${unreadCount} unread`);
  }

  return (
    <section
      aria-label="Notifications"
      className={`w-full xl:w-5/6 mx-auto mb-5 rounded-2xl border transition-colors duration-200 no-print ${surfaceClass}`}
    >
      {/* Compact Single-Row Bar */}
      <div className="px-4 py-3 flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          onClick={() => setIsOpen(prev => !prev)}
          className="flex items-center gap-3 min-w-0 flex-1 text-left cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 rounded-xl"
          aria-expanded={isOpen}
        >
          <span className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${iconSurface}`}>
            <Bell size={16} />
          </span>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className={`text-sm font-semibold ${headingText}`}>Notifications</span>
              <span aria-hidden="true" className={mutedText}>·</span>
              {summaryParts.length > 0 ? (
                <span
                  className={`text-xs font-semibold tabular-nums ${
                    totalActionableCount > 0
                      ? isNight
                        ? 'text-amber-300'
                        : 'text-amber-700'
                      : mutedText
                  }`}
                >
                  {summaryParts.join(' · ')}
                </span>
              ) : (
                <span className={`text-xs ${mutedText}`}>All caught up</span>
              )}
            </div>
          </div>
        </button>

        <div className="flex items-center gap-2 shrink-0">
          {isWardApprover && (pendingCloudSwapsReady.length > 0 || pendingCloudSwapsAwaitingPeer.length > 0) && onOpenApprovals && (
            <button
              type="button"
              onClick={onOpenApprovals}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${primaryBtn}`}
            >
              Review Swaps ({pendingCloudSwapsReady.length + pendingCloudSwapsAwaitingPeer.length})
            </button>
          )}
          <button
            type="button"
            onClick={() => setIsOpen(prev => !prev)}
            className={`px-3 py-1.5 rounded-lg border text-xs font-semibold transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer ${secondaryBtn}`}
            aria-expanded={isOpen}
          >
            <span>{isOpen ? 'Hide' : 'Details'}</span>
            {isOpen ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
          </button>
        </div>
      </div>

      {/* Expanded Concise Panel */}
      {isOpen && (
        <div className={`border-t px-4 py-4 space-y-4 ${subtleDivider}`}>
          {/* Segmented Filter Controls */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className={`inline-flex items-center gap-1 p-1 rounded-xl border ${segmentWrap}`}>
              <button
                type="button"
                onClick={() => setActiveTab('pending_action')}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer tabular-nums ${
                  activeTab === 'pending_action' ? segmentActive : segmentInactive
                }`}
              >
                Needs Action ({totalPendingSwaps})
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('activity')}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer tabular-nums ${
                  activeTab === 'activity' ? segmentActive : segmentInactive
                }`}
              >
                Updates ({myNotifications.length})
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('history')}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer tabular-nums ${
                  activeTab === 'history' ? segmentActive : segmentInactive
                }`}
              >
                Swap Log ({exchangeRequests.length + cloudSwapInbox.length})
              </button>
            </div>

            {activeTab === 'activity' && myNotifications.length > 0 && (
              <button
                type="button"
                onClick={onClearNotifications}
                className={`text-xs font-semibold hover:underline cursor-pointer ${mutedText}`}
              >
                Clear updates
              </button>
            )}
          </div>

          {/* TAB 1: NEEDS ACTION */}
          {activeTab === 'pending_action' && (
            <div className={`divide-y ${subtleDivider}`}>
              {totalPendingSwaps === 0 ? (
                <div className="py-6 text-center space-y-1">
                  <CheckCircle2 size={20} className="mx-auto text-emerald-600" />
                  <p className={`text-sm font-medium ${headingText}`}>Nothing needs your approval right now</p>
                  <p className={`text-xs ${mutedText}`}>
                    Shift swaps accepted by both colleagues will appear here for quick review.
                  </p>
                </div>
              ) : (
                <>
                  {/* Cloud Swap Approvals Ready for Admin */}
                  {pendingCloudSwapsReady.map(swap => (
                    <div key={swap.id} className="py-3 flex flex-wrap items-center justify-between gap-3">
                      <div className="space-y-0.5 min-w-0">
                        <div className={`text-sm font-semibold flex flex-wrap items-center gap-1.5 ${headingText}`}>
                          <span>{swap.ownerName}</span>
                          <ArrowRightLeft size={13} className={mutedText} />
                          <span>{swap.targetStaffName}</span>
                          <span aria-hidden="true" className={mutedText}>·</span>
                          <span className="font-mono text-xs tabular-nums">
                            {formatFriendlyDate(swap.dutyDate)}
                            {swap.targetDate && swap.targetDate !== swap.dutyDate
                              ? ` / ${formatFriendlyDate(swap.targetDate)}`
                              : ''}
                          </span>
                        </div>
                        <div className={`text-xs ${isNight ? 'text-emerald-300' : 'text-emerald-700'} font-medium`}>
                          Both colleagues accepted · Ready for Admin approval
                          {swap.myShift || swap.targetShift
                            ? ` · Shift ${swap.myShift || '—'} ⇄ ${swap.targetShift || '—'}`
                            : ''}
                        </div>
                      </div>
                      {onOpenApprovals && (
                        <button
                          type="button"
                          onClick={onOpenApprovals}
                          className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${primaryBtn}`}
                        >
                          Approve in Duty Requests
                        </button>
                      )}
                    </div>
                  ))}

                  {/* Cloud Swaps Still Awaiting 2nd Party */}
                  {pendingCloudSwapsAwaitingPeer.map(swap => (
                    <div key={swap.id} className="py-3 flex flex-wrap items-center justify-between gap-3">
                      <div className="space-y-0.5 min-w-0">
                        <div className={`text-sm font-semibold flex flex-wrap items-center gap-1.5 ${headingText}`}>
                          <span>{swap.ownerName}</span>
                          <ArrowRightLeft size={13} className={mutedText} />
                          <span>{swap.targetStaffName}</span>
                          <span aria-hidden="true" className={mutedText}>·</span>
                          <span className="font-mono text-xs tabular-nums">{formatFriendlyDate(swap.dutyDate)}</span>
                        </div>
                        <div className={`text-xs ${isNight ? 'text-amber-300' : 'text-amber-700'} font-medium`}>
                          Waiting for {swap.targetStaffName} to accept before Admin approval
                        </div>
                      </div>
                      {onOpenApprovals && (
                        <button
                          type="button"
                          onClick={onOpenApprovals}
                          className={`px-3 py-1.5 rounded-lg border text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${secondaryBtn}`}
                        >
                          View
                        </button>
                      )}
                    </div>
                  ))}

                  {/* Local Peer Requests Awaiting My Acceptance */}
                  {pendingPeerRequestsForMe.map(req => (
                    <div key={req.id} className="py-3.5 space-y-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className={`text-sm font-semibold ${headingText}`}>
                          {req.requestorStaffName} requested a shift swap ·{' '}
                          <span className="font-mono text-xs tabular-nums">
                            {formatFriendlyDate(req.requestorDate)} ({req.requestorShift})
                          </span>
                        </div>
                        <span className={`text-xs tabular-nums ${mutedText}`}>{req.createdAt}</span>
                      </div>
                      {req.reason && <p className={`text-xs ${mutedText}`}>Note: {req.reason}</p>}
                      <div className="flex flex-wrap items-center gap-2">
                        <input
                          type="text"
                          placeholder="Optional note…"
                          value={responseNotes[req.id] || ''}
                          onChange={e => handleNoteChange(req.id, e.target.value)}
                          className={`flex-1 min-w-[180px] px-3 py-1.5 rounded-lg border text-xs outline-none ${inputClass}`}
                        />
                        <button
                          type="button"
                          onClick={() => onPeerRespond(req.id, true, responseNotes[req.id])}
                          className="px-3.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
                        >
                          <Check size={14} /> Accept
                        </button>
                        <button
                          type="button"
                          onClick={() => onPeerRespond(req.id, false, responseNotes[req.id])}
                          className={`px-3 py-1.5 rounded-lg border text-xs font-semibold inline-flex items-center gap-1 whitespace-nowrap cursor-pointer ${secondaryBtn}`}
                        >
                          <X size={14} /> Decline
                        </button>
                      </div>
                    </div>
                  ))}

                  {/* Local WS Requests Ready for Final Approval */}
                  {pendingWsRequestsForMe.map(req => (
                    <div key={req.id} className="py-3.5 space-y-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className={`text-sm font-semibold ${headingText}`}>
                          {req.requestorStaffName} ⇄ {req.targetStaffName} ·{' '}
                          <span className="font-mono text-xs tabular-nums">
                            {formatFriendlyDate(req.requestorDate)} ({req.requestorShift})
                          </span>
                        </div>
                        <span className={`text-xs font-medium ${isNight ? 'text-emerald-300' : 'text-emerald-700'}`}>
                          Both colleagues accepted
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <input
                          type="text"
                          placeholder="Optional decision note…"
                          value={responseNotes[req.id] || ''}
                          onChange={e => handleNoteChange(req.id, e.target.value)}
                          className={`flex-1 min-w-[180px] px-3 py-1.5 rounded-lg border text-xs outline-none ${inputClass}`}
                        />
                        <button
                          type="button"
                          onClick={() => onWsRespond(req.id, true, responseNotes[req.id])}
                          className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1 whitespace-nowrap cursor-pointer ${primaryBtn}`}
                        >
                          <Check size={14} /> Approve
                        </button>
                        <button
                          type="button"
                          onClick={() => onWsRespond(req.id, false, responseNotes[req.id])}
                          className={`px-3 py-1.5 rounded-lg border text-xs font-semibold inline-flex items-center gap-1 whitespace-nowrap cursor-pointer ${secondaryBtn}`}
                        >
                          <X size={14} /> Decline
                        </button>
                      </div>
                    </div>
                  ))}
                </>
              )}
            </div>
          )}

          {/* TAB 2: UPDATES */}
          {activeTab === 'activity' && (
            <div className={`divide-y max-h-72 overflow-y-auto ${subtleDivider}`}>
              {myNotifications.length === 0 ? (
                <p className={`py-6 text-center text-xs ${mutedText}`}>No recent updates.</p>
              ) : (
                myNotifications.map(notif => (
                  <button
                    key={notif.id}
                    type="button"
                    onClick={() => onMarkNotificationRead(notif.id)}
                    className="w-full py-3 text-left flex flex-wrap items-start justify-between gap-2 cursor-pointer"
                  >
                    <div className="space-y-0.5 min-w-0 flex-1">
                      <div className={`text-xs font-semibold ${notif.isRead ? mutedText : headingText}`}>
                        {cleanNotificationText(notif.title)}
                        {!notif.isRead && (
                          <span className={`ml-2 font-semibold ${isNight ? 'text-sky-300' : 'text-indigo-600'}`}>
                            · New
                          </span>
                        )}
                      </div>
                      <p className={`text-xs ${mutedText}`}>{cleanNotificationText(notif.message)}</p>
                    </div>
                    <span className={`text-[11px] font-mono tabular-nums shrink-0 ${mutedText}`}>
                      {notif.createdAt}
                    </span>
                  </button>
                ))
              )}
            </div>
          )}

          {/* TAB 3: SWAP LOG */}
          {activeTab === 'history' && (
            <div className="overflow-x-auto">
              {exchangeRequests.length === 0 && cloudSwapInbox.length === 0 ? (
                <p className={`py-6 text-center text-xs ${mutedText}`}>No shift swaps recorded yet.</p>
              ) : (
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className={`border-b ${subtleDivider} ${mutedText}`}>
                      <th className="py-2 pr-4 font-semibold">Colleagues</th>
                      <th className="py-2 pr-4 font-semibold">Date &amp; Shift</th>
                      <th className="py-2 text-right font-semibold">Status</th>
                    </tr>
                  </thead>
                  <tbody className={`divide-y ${subtleDivider}`}>
                    {cloudSwapInbox.map(swap => {
                      const statusLabel =
                        swap.adminStatus === 'Approved'
                          ? 'Approved'
                          : swap.peerStatus === 'declined'
                          ? 'Declined by colleague'
                          : swap.adminStatus === 'Declined'
                          ? 'Declined by admin'
                          : swap.peerStatus === 'accepted'
                          ? 'Ready for admin'
                          : 'Awaiting colleague';
                      const statusTone =
                        swap.adminStatus === 'Approved'
                          ? isNight
                            ? 'text-emerald-300'
                            : 'text-emerald-700'
                          : swap.adminStatus === 'Declined' || swap.peerStatus === 'declined'
                          ? isNight
                            ? 'text-rose-300'
                            : 'text-rose-700'
                          : swap.peerStatus === 'accepted'
                          ? isNight
                            ? 'text-sky-300'
                            : 'text-indigo-700'
                          : isNight
                          ? 'text-amber-300'
                          : 'text-amber-700';

                      return (
                        <tr key={swap.id}>
                          <td className={`py-2.5 pr-4 font-medium ${headingText}`}>
                            {swap.ownerName} ⇄ {swap.targetStaffName}
                          </td>
                          <td className={`py-2.5 pr-4 font-mono tabular-nums ${mutedText}`}>
                            {formatFriendlyDate(swap.dutyDate)}
                            {swap.myShift || swap.targetShift
                              ? ` · ${swap.myShift || '—'} ⇄ ${swap.targetShift || '—'}`
                              : ''}
                          </td>
                          <td className={`py-2.5 text-right font-semibold whitespace-nowrap ${statusTone}`}>
                            {statusLabel}
                          </td>
                        </tr>
                      );
                    })}
                    {exchangeRequests.map(req => {
                      const statusLabel =
                        req.status === 'approved'
                          ? 'Approved'
                          : req.status === 'pending_peer'
                          ? 'Awaiting colleague'
                          : req.status === 'pending_ws'
                          ? 'Ready for admin'
                          : req.status === 'refused_by_peer'
                          ? 'Declined by colleague'
                          : 'Declined by admin';
                      return (
                        <tr key={req.id}>
                          <td className={`py-2.5 pr-4 font-medium ${headingText}`}>
                            {req.requestorStaffName} ⇄ {req.targetStaffName}
                          </td>
                          <td className={`py-2.5 pr-4 font-mono tabular-nums ${mutedText}`}>
                            {formatFriendlyDate(req.requestorDate)} · {req.requestorShift}
                          </td>
                          <td className={`py-2.5 text-right font-semibold whitespace-nowrap ${mutedText}`}>
                            {statusLabel}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              )}
            </div>
          )}
        </div>
      )}
    </section>
  );
};
