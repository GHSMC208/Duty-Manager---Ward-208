import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  TabType,
  StaffMember,
  RosterConfig,
  Assignment,
  ShiftType,
  ThemeType,
  WardInfo,
  UserAccount,
  DutyExchangeRequest,
  AppNotification,
  AnnualLeavePlanData
} from './types';
import { ICONS, MONTHS } from './constants';
import {
  Building2,
  ShieldCheck,
  UserCheck,
  Lock,
  LogOut,
  Sparkles,
  Activity,
  Table2,
  Users,
  PhoneCall,
  Eye,
  Crown,
  CalendarRange,
  CreditCard
} from 'lucide-react';
import StaffManager from './components/StaffManager';
import RulesManager from './components/RulesManager';
import Generator from './components/Generator';
import CalendarView from './components/CalendarView';
import OnCallPrintView from './components/OnCallPrintView';
import StaffPortal from './components/StaffPortal';
import { AdminDutyCardView } from './components/AdminDutyCardView';
import { WardSettings } from './components/WardSettings';
import { NotificationCenter } from './components/NotificationCenter';
import { AnnualLeavePlanView } from './components/AnnualLeavePlanView';
import {
  Access,
  Controls,
  findStaffMemberForRequest,
  parseRequestedDutyShift,
  type ApprovedDutyRequestInput,
  type ApprovedDutyApplyResult,
  type ApprovedDutySwapInput,
  type ApprovedDutySwapApplyResult
} from './components/CloudControls';
import { logout, requireDb, run } from './lib/cloudClient';
import {
  createExchangeRequestHelper,
  handlePeerResponseHelper,
  handleWsResponseHelper
} from './lib/exchangeService';
import { INITIAL_WARD } from './lib/initialHospitalData';
import {
  INITIAL_ANNUAL_LEAVE_PLAN_2027,
  getAnnualLeaveRosterKey
} from './lib/initialAnnualLeavePlan';
import {
  escapeCsvCell,
  parseRotaScheduleCsv,
  type CsvImportResult
} from './utils/csvSchedule';
import {
  DUTY_SWAP_INBOX_KEY,
  HISTORY_PURGE_STATE_KEY,
  STAFF_CARD_SETTINGS_KEY,
  buildSharedSwapInboxItems,
  filterOutPurgedRequests,
  filterOutPurgedSwapLogs,
  formatSwapResponseText,
  isDutySwapRequestText,
  isSwapResponseRow,
  loadLocalStaffCardDoneBy,
  namesMatch,
  parseDutySwapRequest,
  parseHistoryPurgeState,
  parseStaffCardSettings,
  resolvePeerStatusForSwap,
  sanitizeUserSwapNote,
  saveLocalStaffCardDoneBy,
  toShiftTypeOrNone,
  type RawDutyRequestRow,
  type SharedSwapInboxItem
} from './lib/dutySwapUtils';
import type { HistoryResetParams } from './components/AdminHistoryResetPanel';

const INITIAL_CONFIG: RosterConfig = {
  year: 2025,
  month: 'December',
  nextMonthDeployDate: '2025-12-25',
  isNextMonthDeployed: false,
  wardName: INITIAL_WARD.code,
  wardId: INITIAL_WARD.id,
  minMorning: 7,
  minEvening: 6,
  minNight: 6,
  minMorningWeekend: 7,
  minEveningWeekend: 6,
  minNightWeekend: 6,
  minMorningHoliday: 5,
  minEveningHoliday: 5,
  minNightHoliday: 5,
  holidays: ['2025-12-25', '2025-12-31'],
  minSenior: 2,
  maxMale: 2,
  maxCaringHoursPerShift: 2,
  maxConsecutiveEvening: 2,
  maxConsecutiveNight: 2,
  maxConsecutiveDuty: 5,
  offAfterNight: 2,
  maxOffPerMonth: 10,
  haMinMorning: 2,
  haMinEvening: 2,
  haMinNight: 2,
  haMinMorningWeekend: 2,
  haMinEveningWeekend: 2,
  haMinNightWeekend: 2,
  haMinMorningHoliday: 1,
  haMinEveningHoliday: 1,
  haMinNightHoliday: 1,
  haMinSenior: 1,
  haMaxMale: 1,
  haMaxCaringHoursPerShift: 2,
  haMaxConsecutiveDuty: 5,
  haOffAfterNight: 2,
  haMaxOffPerMonth: 10
};

const App: React.FC<{ initial: any; account: UserAccount }> = ({ initial, account }) => {
  const [ward, setWard] = useState<WardInfo>(initial?.data?.ward ?? INITIAL_WARD);
  const [users, setUsers] = useState<UserAccount[]>(initial?.data?.users ?? []);
  const [currentUser, setCurrentUser] = useState<UserAccount>(account);
  const [activeTab, setActiveTab] = useState<TabType>(() => {
    if (currentUser?.role === 'admin') return 'Users';
    if (currentUser?.role === 'staff') return 'StaffPortal';
    const isNs =
      currentUser?.role === 'nurse_supervisor' ||
      currentUser?.nurseDesignation === 'NS' ||
      Boolean(currentUser?.jobTitle && currentUser.jobTitle.toLowerCase().includes('nurse supervisor'));
    const isHn =
      !isNs &&
      (currentUser?.role === 'head_nurse' ||
        currentUser?.role === 'ward_supervisor' ||
        currentUser?.nurseDesignation === 'HN');
    if (isHn) return 'Wards';
    return 'Calendar';
  });

  const [staff, setStaff] = useState<StaffMember[]>(initial?.data?.staff ?? []);
  const activeStaff = useMemo(() => staff.filter(s => !s.isInactive), [staff]);
  const [config, setConfig] = useState<RosterConfig>(() => {
    const base: RosterConfig =
      initial?.data?.config ?? {
        ...INITIAL_CONFIG,
        month: MONTHS[new Date().getMonth()],
        year: new Date().getFullYear(),
        holidays: [],
        nextMonthDeployDate: ''
      };
    const localDoneBy = loadLocalStaffCardDoneBy();
    if (!base.cardFooterText && localDoneBy) {
      return { ...base, cardFooterText: localDoneBy };
    }
    return base;
  });
  const [assignments, setAssignments] = useState<Assignment[]>(initial?.data?.assignments ?? []);
  const [theme, setTheme] = useState<ThemeType>('Professional');
  const [loggedInStaffId, setLoggedInStaffId] = useState<string | null>(() => currentUser?.staffMemberId || null);

  // Duty Exchange & Notification State
  const [exchangeRequests, setExchangeRequests] = useState<DutyExchangeRequest[]>([]);
  const [notifications, setNotifications] = useState<AppNotification[]>([]);
  const [cloudSwapInbox, setCloudSwapInbox] = useState<SharedSwapInboxItem[]>([]);
  const [publishedMonths, setPublishedMonths] = useState<Record<string, string>>({});
  const [annualLeavePlan, setAnnualLeavePlan] = useState<AnnualLeavePlanData>(
    () => initial?.data?.annualLeavePlan ?? INITIAL_ANNUAL_LEAVE_PLAN_2027
  );

  const flushDraftSaveRef = useRef<(() => Promise<boolean>) | null>(null);
  const publishMonthRef = useRef<((periodOverride?: string) => Promise<{ ok: boolean; error?: string }>) | null>(null);
  const unpublishMonthRef = useRef<((periodOverride?: string) => Promise<{ ok: boolean; error?: string }>) | null>(null);

  // Keep config synced with single ward info without triggering unnecessary initial updates
  useEffect(() => {
    const nextWardName = ward.code || ward.name;
    setConfig(prev => {
      if (prev.wardName === nextWardName && prev.wardId === ward.id) return prev;
      return {
        ...prev,
        wardName: nextWardName,
        wardId: ward.id
      };
    });
  }, [ward]);

  // Ensure view is scrolled to top on tab change or user login
  useEffect(() => {
    window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
  }, [activeTab, currentUser?.id]);

  const handleLogout = async () => {
    if (flushDraftSaveRef.current) {
      await flushDraftSaveRef.current();
    }
    logout();
  };
  // Check if current user is System Admin — full control over all users & ward operations
  const isCurrentUserAdmin = !!currentUser && currentUser.role === 'admin';

  // Check if current user is Nurse Supervisor (NS) — authority to edit/generate duty rota
  const isCurrentUserNurseSupervisor =
    !!currentUser &&
    !isCurrentUserAdmin &&
    (currentUser.role === 'nurse_supervisor' ||
      currentUser.nurseDesignation === 'NS' ||
      (currentUser.jobTitle && currentUser.jobTitle.toLowerCase().includes('nurse supervisor')));

  // Full ward operational authority (System Admin or Nurse Supervisor)
  const hasFullWardAuthority = isCurrentUserAdmin || isCurrentUserNurseSupervisor;

  // Check if current user is Head Nurse (HN) — view ward + manage NS accounts
  const isCurrentUserHeadNurse =
    !!currentUser &&
    !hasFullWardAuthority &&
    (currentUser.role === 'head_nurse' ||
      currentUser.role === 'ward_supervisor' ||
      currentUser.nurseDesignation === 'HN');

  // Guarded config update handler (Head Nurse is read-only)
  const handleUpdateConfig = (next: React.SetStateAction<RosterConfig>) => {
    if (!hasFullWardAuthority) return;
    setConfig(next);
  };

  // Release a specific rota month (Previous, Current Ongoing, or Next Scheduling Month) to staff
  const handleReleaseRotaMonth = async (
    year: number,
    monthName: string
  ): Promise<{ ok: boolean; error?: string }> => {
    if (!hasFullWardAuthority) {
      return { ok: false, error: 'Only ward administrators or supervisors can release rotas.' };
    }
    const idx = MONTHS.indexOf(monthName);
    if (idx < 0) return { ok: false, error: 'Invalid rota month.' };
    const periodKey = `${year}-${String(idx + 1).padStart(2, '0')}`;
    if (!publishMonthRef.current) {
      return { ok: false, error: 'Cloud publishing service is not connected.' };
    }
    const result = await publishMonthRef.current(periodKey);
    if (result.ok) {
      const now = new Date();
      const nextMonthDate = new Date(now.getFullYear(), now.getMonth() + 1, 1);
      if (year === nextMonthDate.getFullYear() && idx === nextMonthDate.getMonth()) {
        setConfig(prev => ({ ...prev, isNextMonthDeployed: true }));
      }
    }
    return result;
  };

  // Admin-only: Unrelease next scheduling month duty so staff can no longer view it while edits continue
  const handleUnreleaseRotaMonth = async (
    year: number,
    monthName: string
  ): Promise<{ ok: boolean; error?: string }> => {
    if (!isCurrentUserAdmin) {
      return { ok: false, error: 'Only System Admin can unrelease a published rota.' };
    }
    const idx = MONTHS.indexOf(monthName);
    if (idx < 0) return { ok: false, error: 'Invalid rota month.' };
    const periodKey = `${year}-${String(idx + 1).padStart(2, '0')}`;
    if (!unpublishMonthRef.current) {
      return { ok: false, error: 'Cloud publishing service is not connected.' };
    }
    const result = await unpublishMonthRef.current(periodKey);
    if (result.ok) {
      const now = new Date();
      const nextMonthDate = new Date(now.getFullYear(), now.getMonth() + 1, 1);
      if (year === nextMonthDate.getFullYear() && idx === nextMonthDate.getMonth()) {
        setConfig(prev => ({ ...prev, isNextMonthDeployed: false }));
      }
    }
    return result;
  };

  // Sync Annual Leave Plan release status from Supabase w208_rosters on load
  useEffect(() => {
    let active = true;
    const syncAnnualLeaveRelease = async () => {
      try {
        const client = requireDb();
        const key = getAnnualLeaveRosterKey(annualLeavePlan.year);
        const publishedRow = await run(
          client.from('w208_rosters').select('rows,published_at').eq('month', key).maybeSingle()
        );
        if (!active) return;
        const publishedPlan =
          publishedRow && Array.isArray(publishedRow.rows) && publishedRow.rows[0]
            ? (publishedRow.rows[0] as AnnualLeavePlanData)
            : null;
        if (publishedPlan && publishedPlan.isApproved && publishedPlan.isReleased) {
          setAnnualLeavePlan(prev => {
            if (prev.isReleased && prev.releasedAt === publishedPlan.releasedAt) return prev;
            if (hasFullWardAuthority) {
              return {
                ...prev,
                isApproved: true,
                isReleased: true,
                approvedAt: prev.approvedAt || publishedPlan.approvedAt,
                approvedBy: prev.approvedBy || publishedPlan.approvedBy,
                releasedAt: publishedPlan.releasedAt || publishedRow.published_at || new Date().toISOString(),
                releasedBy: prev.releasedBy || publishedPlan.releasedBy
              };
            }
            return publishedPlan;
          });
        } else {
          setAnnualLeavePlan(prev =>
            prev.isReleased
              ? { ...prev, isReleased: false, releasedAt: undefined, releasedBy: undefined }
              : prev
          );
        }
      } catch {
        // Ignore offline/unconfigured cloud read errors
      }
    };
    void syncAnnualLeaveRelease();
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hasFullWardAuthority]);

  // Sync Admin's last saved Staff Card "Done By" text from Supabase w208_rosters on load
  useEffect(() => {
    let active = true;
    const syncStaffCardSettings = async () => {
      try {
        const client = requireDb();
        const rows = await run(
          client.from('w208_rosters').select('month,rows').eq('month', STAFF_CARD_SETTINGS_KEY)
        );
        if (!active) return;
        const settings = parseStaffCardSettings(rows);
        if (settings) {
          saveLocalStaffCardDoneBy(settings.doneBy);
          setConfig(prev =>
            prev.cardFooterText === settings.doneBy
              ? prev
              : { ...prev, cardFooterText: settings.doneBy }
          );
        }
      } catch {
        // Ignore offline/unconfigured cloud read errors
      }
    };
    void syncStaffCardSettings();
    return () => {
      active = false;
    };
  }, []);

  const handleSaveStaffCardDoneBy = async (
    nextDoneBy: string
  ): Promise<{ ok: boolean; error?: string }> => {
    if (!isCurrentUserAdmin) {
      return { ok: false, error: 'Only Admin can save the default Done By footer text.' };
    }
    const cleanText = (nextDoneBy || '').slice(0, 60);
    saveLocalStaffCardDoneBy(cleanText);
    setConfig(prev =>
      prev.cardFooterText === cleanText ? prev : { ...prev, cardFooterText: cleanText }
    );
    setTimeout(() => {
      void flushDraftSaveRef.current?.();
    }, 150);

    try {
      const client = requireDb();
      await run(
        client
          .from('w208_rosters')
          .upsert(
            {
              month: STAFF_CARD_SETTINGS_KEY,
              rows: [
                {
                  doneBy: cleanText,
                  updatedAt: new Date().toISOString(),
                  updatedBy: currentUser?.name || 'Admin'
                }
              ],
              published_at: new Date().toISOString()
            },
            { onConflict: 'month' }
          )
      );
      return { ok: true };
    } catch (err: any) {
      return { ok: false, error: err?.message || 'Saved locally, but could not sync to cloud.' };
    }
  };

  const handleUpdateAnnualLeavePlan = (updater: (prev: AnnualLeavePlanData) => AnnualLeavePlanData) => {
    if (!hasFullWardAuthority) return;
    setAnnualLeavePlan(prev => updater(prev));
  };

  const handleReleaseAnnualLeavePlan = async (
    planToRelease: AnnualLeavePlanData
  ): Promise<{ ok: boolean; error?: string }> => {
    if (!isCurrentUserAdmin) {
      return { ok: false, error: 'Only System Admin can release the Annual Leave Plan to staff.' };
    }
    if (!planToRelease.isApproved) {
      return { ok: false, error: 'Please approve the Annual Leave Plan before releasing it.' };
    }
    const releasedAt = new Date().toISOString();
    const releasedPlan: AnnualLeavePlanData = {
      ...planToRelease,
      isApproved: true,
      isReleased: true,
      approvedAt: planToRelease.approvedAt || releasedAt,
      approvedBy: planToRelease.approvedBy || currentUser?.name || 'Ward Administrator',
      releasedAt,
      releasedBy: currentUser?.name || 'Ward Administrator'
    };
    try {
      const client = requireDb();
      const key = getAnnualLeaveRosterKey(releasedPlan.year);
      await run(
        client
          .from('w208_rosters')
          .upsert({ month: key, rows: [releasedPlan], published_at: releasedAt }, { onConflict: 'month' })
      );
      setAnnualLeavePlan(releasedPlan);
      setTimeout(() => {
        if (flushDraftSaveRef.current) {
          void flushDraftSaveRef.current();
        }
      }, 60);
      return { ok: true };
    } catch (e: any) {
      return { ok: false, error: e?.message || 'Unable to release Annual Leave Plan to cloud.' };
    }
  };

  const handleUnreleaseAnnualLeavePlan = async (year: number): Promise<{ ok: boolean; error?: string }> => {
    if (!isCurrentUserAdmin) {
      return { ok: false, error: 'Only System Admin can unrelease the Annual Leave Plan.' };
    }
    try {
      const client = requireDb();
      const key = getAnnualLeaveRosterKey(year);
      // Try deleting the published row first; if DELETE is not granted in an existing DB, safely clear rows to []
      const delRes = await client.from('w208_rosters').delete().eq('month', key);
      if (delRes.error) {
        await run(client.from('w208_rosters').update({ rows: [] }).eq('month', key));
      }
      setAnnualLeavePlan(prev => ({
        ...prev,
        isReleased: false,
        releasedAt: undefined,
        releasedBy: undefined
      }));
      setTimeout(() => {
        if (flushDraftSaveRef.current) {
          void flushDraftSaveRef.current();
        }
      }, 60);
      return { ok: true };
    } catch (e: any) {
      return { ok: false, error: e?.message || 'Unable to unrelease Annual Leave Plan.' };
    }
  };

  // Single Ward Update Handler
  const handleUpdateWard = (updates: Partial<WardInfo>) => {
    if (!hasFullWardAuthority) return;
    setWard(prev => {
      const next = { ...prev, ...updates };
      try {
      } catch (e) {
        console.error('Failed to persist hospital_single_ward_info', e);
      }
      return next;
    });
  };

  const isNurseSupervisorAccount = (u: Partial<UserAccount>) =>
    u.role === 'nurse_supervisor' || u.nurseDesignation === 'NS';

  // User CRUD (Admin controls all users; NS manages leadership; HN can add/edit/delete/replace NS accounts)
  const handleCreateUser = (newUserData: Omit<UserAccount, 'id'>) => {
    const allowed =
      isCurrentUserAdmin ||
      (isCurrentUserNurseSupervisor && newUserData.role !== 'admin') ||
      (isCurrentUserHeadNurse && isNurseSupervisorAccount(newUserData));
    if (!allowed) return;
    const newId = `usr-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
    const newUser: UserAccount = {
      ...newUserData,
      id: newId,
      wardId: ward.id,
      ...(isCurrentUserHeadNurse
        ? { role: 'nurse_supervisor', nurseDesignation: 'NS', isAuthorizedDutyApprover: true }
        : {})
    };
    setUsers(prev => [...prev, newUser]);
    if (isNurseSupervisorAccount(newUser) && !ward.supervisorId) {
      setWard(prev => {
        const next = { ...prev, supervisorId: newUser.id, supervisorEmail: newUser.email };
        try {
        } catch (e) {
          console.error('Failed to persist hospital_single_ward_info', e);
        }
        return next;
      });
    }
  };

  const handleUpdateUser = (id: string, updates: Partial<UserAccount>) => {
    const targetUser = users.find(u => u.id === id);
    const allowed =
      isCurrentUserAdmin ||
      (isCurrentUserNurseSupervisor && targetUser?.role !== 'admin' && updates.role !== 'admin') ||
      (isCurrentUserHeadNurse && !!targetUser && isNurseSupervisorAccount(targetUser));
    if (!allowed) return;

    const sanitizedUpdates: Partial<UserAccount> = isCurrentUserHeadNurse
      ? {
          ...updates,
          role: 'nurse_supervisor',
          nurseDesignation: 'NS',
          isAuthorizedDutyApprover: true
        }
      : updates;

    setUsers(prev => prev.map(u => (u.id === id ? { ...u, ...sanitizedUpdates, wardId: ward.id } : u)));
    setCurrentUser(prev => {
      if (prev && prev.id === id) {
        const updated = { ...prev, ...sanitizedUpdates, wardId: ward.id };
        try {
        } catch (e) {
          console.error(e);
        }
        return updated;
      }
      return prev;
    });
    if (ward.supervisorId === id && sanitizedUpdates.email) {
      setWard(prev => {
        const next = { ...prev, supervisorEmail: sanitizedUpdates.email };
        try {
        } catch (e) {
          console.error('Failed to persist hospital_single_ward_info', e);
        }
        return next;
      });
    }
  };

  const handleDeleteUser = (id: string) => {
    const targetUser = users.find(u => u.id === id);
    const allowed =
      isCurrentUserAdmin ||
      (isCurrentUserNurseSupervisor && targetUser?.role !== 'admin') ||
      (isCurrentUserHeadNurse && !!targetUser && isNurseSupervisorAccount(targetUser));
    if (!allowed) return;
    if (currentUser && id === currentUser.id) return;

    const remainingUsers = users.filter(u => u.id !== id);
    setUsers(remainingUsers);

    if (ward.supervisorId === id) {
      const nextNs = remainingUsers.find(u => isNurseSupervisorAccount(u));
      setWard(prev => {
        const next = {
          ...prev,
          supervisorId: nextNs?.id,
          supervisorEmail: nextNs?.email
        };
        try {
        } catch (e) {
          console.error('Failed to persist hospital_single_ward_info', e);
        }
        return next;
      });
    }
  };

  const handleToggleUserDisabled = (id: string) => {
    if (!isCurrentUserAdmin) return;
    if (currentUser && id === currentUser.id) return;
    const targetUser = users.find(u => u.id === id);
    if (!targetUser) return;
    if (
      targetUser.role === 'admin' &&
      !targetUser.isDisabled &&
      users.filter(u => u.role === 'admin' && !u.isDisabled).length <= 1
    ) {
      return;
    }
    const nextDisabled = !targetUser.isDisabled;
    setUsers(prev => prev.map(u => (u.id === id ? { ...u, isDisabled: nextDisabled } : u)));

    // Sync linked staff directory record when Admin toggles a staff user's inactive status
    const targetEmailLower = targetUser.email.trim().toLowerCase();
    setStaff(prev =>
      prev.map(s => {
        const matchesId =
          !!targetUser.staffMemberId && s.id.toLowerCase() === targetUser.staffMemberId.toLowerCase();
        const matchesEmail = !!s.email && s.email.trim().toLowerCase() === targetEmailLower;
        if (matchesId || matchesEmail) {
          return { ...s, isInactive: nextDisabled };
        }
        return s;
      })
    );
  };

  const handleProvisionAllStaffAccounts = (): number => {
    if (!isCurrentUserAdmin) return 0;
    const toAdd: UserAccount[] = [];
    staff.forEach((s, idx) => {
      const cleanEmail = (s.email || `${s.id.toLowerCase()}@hospitals.gov.bh`).trim().toLowerCase();
      const exists = users.some(
        u =>
          (u.staffMemberId && u.staffMemberId.toLowerCase() === s.id.toLowerCase()) ||
          u.email.trim().toLowerCase() === cleanEmail
      );
      if (!exists) {
        const isMsa = !!s.isHa || s.name.includes('(MSA)') || s.name.includes('(HA)');
        toAdd.push({
          id: `usr-staff-${s.id}-${Date.now()}-${idx}`,
          name: s.name,
          email: cleanEmail,
          role: 'staff',
          nurseDesignation: isMsa ? 'MSA' : 'SN',
          wardId: ward.id,
          staffMemberId: s.id,
          jobTitle: s.jobTitle || (isMsa ? 'Medical Service Aid (MSA)' : 'Staff Nurse (SN)'),
          licenseNumber: s.licenseNumber,
          licenseExpiry: s.licenseExpiry,
          phone: s.phone,
          isAuthorizedDutyApprover: !!s.isAuthorizedDutyApprover,
          photoUrl: s.photoUrl,
          isDisabled: !!s.isInactive
        });
      }
    });
    if (toAdd.length > 0) {
      setUsers(prev => [...prev, ...toAdd]);
    }
    return toAdd.length;
  };

  const handleReplaceNurseSupervisor = (oldNsId: string, replacementData: Omit<UserAccount, 'id'>) => {
    if (!hasFullWardAuthority && !isCurrentUserHeadNurse) return;
    const oldNs = users.find(u => u.id === oldNsId);
    if (!oldNs || !isNurseSupervisorAccount(oldNs)) return;

    const newNsId = `usr-ns-${Date.now()}`;
    const newNs: UserAccount = {
      ...replacementData,
      id: newNsId,
      role: 'nurse_supervisor',
      nurseDesignation: 'NS',
      wardId: ward.id,
      headNurseId: replacementData.headNurseId || oldNs.headNurseId,
      headNurseName: replacementData.headNurseName || oldNs.headNurseName,
      isAuthorizedDutyApprover: true
    };

    setUsers(prev =>
      prev.map(u => {
        if (u.id === oldNsId) return newNs;
        if (u.assignedSupervisorIds && u.assignedSupervisorIds.includes(oldNsId)) {
          return {
            ...u,
            assignedSupervisorIds: u.assignedSupervisorIds.map(sid => (sid === oldNsId ? newNsId : sid))
          };
        }
        return u;
      })
    );

    if (ward.supervisorId === oldNsId) {
      setWard(prev => {
        const next = { ...prev, supervisorId: newNsId, supervisorEmail: newNs.email };
        try {
        } catch (e) {
          console.error('Failed to persist hospital_single_ward_info', e);
        }
        return next;
      });
    }
  };

  // Staff CRUD
  const handleAddStaff = () => {
    if (!hasFullWardAuthority) return;
    const todayStr = new Date().toISOString().split('T')[0];
    setStaff(prev => {
      const nextIdNum = prev.length > 0 ? Math.max(...prev.map(s => parseInt(s.id.replace(/\D/g, '') || '0'))) + 1 : 1;
      const nextId = `S${nextIdNum.toString().padStart(3, '0')}`;
      return [
        ...prev,
        {
          id: nextId,
          name: '',
          email: '',
          jobTitle: 'Staff Nurse',
          isSenior: false,
          isMale: false,
          hasCaringHours: false,
          maxMorning: 15,
          maxEvening: 10,
          maxNight: 8,
          maxOff: 10,
          phone: '',
          licenseNumber: `RN-2025-${nextIdNum.toString().padStart(4, '0')}`,
          licenseExpiry: '2028-12-31',
          joinDate: todayStr,
          wardId: ward.id
        }
      ];
    });
  };

  const handleAddCounterPartStaff = () => {
    if (!hasFullWardAuthority) return;
    const todayStr = new Date().toISOString().split('T')[0];
    setStaff(prev => {
      const nextIdNum = prev.length > 0 ? Math.max(...prev.map(s => parseInt(s.id.replace(/\D/g, '') || '0'))) + 1 : 1;
      const nextId = `S${nextIdNum.toString().padStart(3, '0')}`;
      const firstNonCounterPart = prev.find(s => !s.isCounterPart);
      return [
        ...prev,
        {
          id: nextId,
          name: 'Counterpart Staff',
          email: '',
          jobTitle: 'Counterpart Nurse',
          isSenior: false,
          isMale: false,
          hasCaringHours: false,
          maxMorning: 0,
          maxEvening: 0,
          maxNight: 0,
          maxOff: 0,
          phone: '',
          licenseNumber: `CP-2025-${nextIdNum.toString().padStart(4, '0')}`,
          licenseExpiry: '2028-12-31',
          joinDate: todayStr,
          isCounterPart: true,
          counterPartOf: firstNonCounterPart ? firstNonCounterPart.id : '',
          wardId: ward.id
        }
      ];
    });
  };

  const handleAddHaStaff = () => {
    if (!hasFullWardAuthority) return;
    const todayStr = new Date().toISOString().split('T')[0];
    setStaff(prev => {
      const nextIdNum = prev.length > 0 ? Math.max(...prev.map(s => parseInt(s.id.replace(/\D/g, '') || '0'))) + 1 : 1;
      const nextId = `S${nextIdNum.toString().padStart(3, '0')}`;
      return [
        ...prev,
        {
          id: nextId,
          name: '(MSA) ',
          email: '',
          jobTitle: 'Medical Service Aid',
          isHa: true,
          isSenior: false,
          isMale: false,
          hasCaringHours: false,
          maxMorning: 15,
          maxEvening: 10,
          maxNight: 8,
          maxOff: 10,
          phone: '',
          licenseNumber: `MSA-2025-${nextIdNum.toString().padStart(4, '0')}`,
          licenseExpiry: '2028-12-31',
          joinDate: todayStr,
          wardId: ward.id
        }
      ];
    });
  };

  const handleAddWsStaff = () => {
    if (!hasFullWardAuthority) return;
    const todayStr = new Date().toISOString().split('T')[0];
    setStaff(prev => {
      const nextIdNum = prev.length > 0 ? Math.max(...prev.map(s => parseInt(s.id.replace(/\D/g, '') || '0'))) + 1 : 1;
      const nextId = `S${nextIdNum.toString().padStart(3, '0')}`;
      return [
        ...prev,
        {
          id: nextId,
          name: '(WS) Ward Supervisor',
          email: '',
          jobTitle: 'Ward Supervisor',
          isSenior: false,
          isMale: false,
          hasCaringHours: false,
          maxMorning: 15,
          maxEvening: 10,
          maxNight: 8,
          maxOff: 10,
          phone: '',
          licenseNumber: `WS-2025-${nextIdNum.toString().padStart(4, '0')}`,
          licenseExpiry: '2028-12-31',
          joinDate: todayStr,
          isWardSupervisor: true,
          wardId: ward.id
        }
      ];
    });
  };

  const resolvedAssignments = useMemo(() => {
    const counterpartStaff = staff.filter(s => s.isCounterPart && s.counterPartOf);
    if (counterpartStaff.length === 0) return assignments;

    const mirroredAssignments: Assignment[] = [];
    counterpartStaff.forEach(s => {
      const targetAssignments = assignments.filter(a => a.staffId === s.counterPartOf);
      targetAssignments.forEach(ta => {
        const isInPeriod =
          (!s.counterPartStart || ta.date >= s.counterPartStart) &&
          (!s.counterPartEnd || ta.date <= s.counterPartEnd);
        if (isInPeriod) {
          mirroredAssignments.push({
            staffId: s.id,
            date: ta.date,
            shift: ta.shift,
            wardId: ward.id
          });
        }
      });
    });

    return [...assignments, ...mirroredAssignments];
  }, [assignments, staff, ward.id]);

  const updateStaff = (id: string, updates: Partial<StaffMember>) => {
    if (isCurrentUserHeadNurse) return;
    if (updates.isInactive !== undefined && !hasFullWardAuthority) return;
    if (updates.id !== undefined && updates.id !== id) {
      const cleanNewId = updates.id.trim();
      if (!cleanNewId) {
        return;
      }
      if (staff.some(s => s.id === cleanNewId)) {
        return;
      }

      setStaff(prev =>
        prev.map(s => {
          const isTarget = s.id === id;
          const sUpdates = isTarget ? { ...updates, id: cleanNewId } : {};
          const newObj = { ...s, ...sUpdates };
          if (s.counterPartOf === id) {
            newObj.counterPartOf = cleanNewId;
          }
          return newObj;
        })
      );

      setAssignments(prev => prev.map(a => (a.staffId === id ? { ...a, staffId: cleanNewId } : a)));
      return;
    }

    const targetMember = staff.find(s => s.id === id);
    setStaff(prev => prev.map(s => (s.id === id ? { ...s, ...updates } : s)));

    // When NS or Admin marks a staff member inactive/active, sync their linked staff user account
    if (updates.isInactive !== undefined && targetMember) {
      const nextInactive = updates.isInactive;
      const memberEmail = (targetMember.email || `${targetMember.id.toLowerCase()}@hospitals.gov.bh`).trim().toLowerCase();
      setUsers(prev =>
        prev.map(u => {
          if (u.role !== 'staff') return u;
          const matchesId = !!u.staffMemberId && u.staffMemberId.toLowerCase() === id.toLowerCase();
          const matchesEmail = u.email.trim().toLowerCase() === memberEmail;
          if (matchesId || matchesEmail) {
            return { ...u, isDisabled: nextInactive };
          }
          return u;
        })
      );
    }
  };

  const handleSetStaffInactiveMultiple = (ids: string[], isInactive: boolean) => {
    if (!hasFullWardAuthority || ids.length === 0) return;
    const idSet = new Set(ids.map(i => i.toLowerCase()));
    const affectedEmails = new Set(
      staff
        .filter(s => idSet.has(s.id.toLowerCase()))
        .map(s => (s.email || `${s.id.toLowerCase()}@hospitals.gov.bh`).trim().toLowerCase())
    );

    setStaff(prev => prev.map(s => (idSet.has(s.id.toLowerCase()) ? { ...s, isInactive } : s)));
    setUsers(prev =>
      prev.map(u => {
        if (u.role !== 'staff') return u;
        const matchesId = !!u.staffMemberId && idSet.has(u.staffMemberId.toLowerCase());
        const matchesEmail = affectedEmails.has(u.email.trim().toLowerCase());
        if (matchesId || matchesEmail) {
          return { ...u, isDisabled: isInactive };
        }
        return u;
      })
    );
  };

  const removeMultipleStaff = (ids: string[]) => {
    if (!hasFullWardAuthority) return;
    setStaff(prev => prev.filter(s => !ids.includes(s.id)));
    setAssignments(prev => prev.filter(a => !ids.includes(a.staffId)));
  };

  const updateAssignment = (staffId: string, date: string, shift: ShiftType, isSystemBypass: boolean = false) => {
    if (!isSystemBypass && !hasFullWardAuthority) {
      return;
    }
    setAssignments(prev => {
      const filtered = prev.filter(a => !(a.staffId === staffId && a.date === date));
      if (shift === ShiftType.None) return filtered;
      return [...filtered, { staffId, date, shift, wardId: ward.id }];
    });
  };

  // Automatically place approved staff duty requests for the next unreleased month into the Rota Schedule grid
  const handleApplyApprovedDutyRequest = (req: ApprovedDutyRequestInput): ApprovedDutyApplyResult => {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec((req.dutyDate || '').trim());
    if (!match) {
      return { applied: false, reason: 'invalid_date' };
    }
    const year = Number(match[1]);
    const monthIdx = Number(match[2]) - 1;
    const monthName = MONTHS[monthIdx];
    if (!monthName) {
      return { applied: false, reason: 'invalid_date' };
    }
    const monthKey = `${match[1]}-${match[2]}`;

    if (publishedMonths[monthKey]) {
      return { applied: false, reason: 'already_released', year, monthName, monthKey };
    }

    const now = new Date();
    const currentMonthKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
    if (monthKey <= currentMonthKey) {
      return { applied: false, reason: 'not_future_month', year, monthName, monthKey };
    }

    const parsedShift = parseRequestedDutyShift(req.requestText);
    if (!parsedShift) {
      return { applied: false, reason: 'shift_unrecognized', year, monthName, monthKey };
    }

    const matchedStaff = findStaffMemberForRequest(staff, req.ownerName, req.ownerEmail);
    if (!matchedStaff) {
      return { applied: false, reason: 'staff_not_found', year, monthName, monthKey };
    }

    updateAssignment(matchedStaff.id, req.dutyDate, parsedShift.shift, true);
    setTimeout(() => {
      void flushDraftSaveRef.current?.();
    }, 150);

    return {
      applied: true,
      staffId: matchedStaff.id,
      staffName: matchedStaff.name,
      shift: parsedShift.shift,
      displayCode: parsedShift.displayCode,
      year,
      monthName,
      monthKey
    };
  };

  // Apply an Admin-approved Duty Exchange / Shift Swap (accepted by both parties) onto the Rota Schedule grid
  const handleApplyApprovedDutySwap = (req: ApprovedDutySwapInput): ApprovedDutySwapApplyResult => {
    const parsed = parseDutySwapRequest(req.requestText, req.dutyDate);
    if (!parsed || !parsed.targetStaffName) {
      return { applied: false, reason: 'invalid_swap' };
    }
    const date1 = parsed.myDate || req.dutyDate;
    const date2 = parsed.targetDate || date1;
    const dateMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date1);
    if (!dateMatch) {
      return { applied: false, reason: 'invalid_swap' };
    }
    const year = Number(dateMatch[1]);
    const monthIdx = Number(dateMatch[2]) - 1;
    const monthName = MONTHS[monthIdx];
    const monthKey = `${dateMatch[1]}-${dateMatch[2]}`;

    const party1 =
      (parsed.fromStaffName ? findStaffMemberForRequest(staff, parsed.fromStaffName) : null) ||
      findStaffMemberForRequest(staff, req.ownerName, req.ownerEmail);
    const party2 = findStaffMemberForRequest(staff, parsed.targetStaffName);
    if (!party1 || !party2 || party1.id === party2.id) {
      return { applied: false, reason: 'staff_not_found', year, monthName, monthKey };
    }

    const findShift = (staffId: string, d: string): ShiftType =>
      assignments.find(a => a.staffId === staffId && a.date === d)?.shift ?? ShiftType.None;

    const p1Date1Shift =
      findShift(party1.id, date1) !== ShiftType.None
        ? findShift(party1.id, date1)
        : toShiftTypeOrNone(parsed.myShift);
    const p2Date2Shift =
      findShift(party2.id, date2) !== ShiftType.None
        ? findShift(party2.id, date2)
        : toShiftTypeOrNone(parsed.targetShift);

    const updates: Assignment[] = [];
    if (date1 === date2) {
      updates.push(
        { staffId: party1.id, date: date1, shift: p2Date2Shift, wardId: ward.id },
        { staffId: party2.id, date: date1, shift: p1Date1Shift, wardId: ward.id }
      );
    } else {
      const p1Date2Shift = findShift(party1.id, date2);
      const p2Date1Shift = findShift(party2.id, date1);
      updates.push(
        { staffId: party1.id, date: date1, shift: p2Date1Shift !== ShiftType.None ? p2Date1Shift : ShiftType.Off, wardId: ward.id },
        { staffId: party2.id, date: date1, shift: p1Date1Shift, wardId: ward.id },
        { staffId: party1.id, date: date2, shift: p2Date2Shift, wardId: ward.id },
        { staffId: party2.id, date: date2, shift: p1Date2Shift !== ShiftType.None ? p1Date2Shift : ShiftType.Off, wardId: ward.id }
      );
    }

    updateAssignmentsBatch(updates, true);
    setTimeout(() => {
      void flushDraftSaveRef.current?.();
    }, 150);

    return {
      applied: true,
      party1Name: party1.name,
      party2Name: party2.name,
      date1,
      date2,
      year,
      monthName,
      monthKey,
      isReleasedMonth: Boolean(publishedMonths[monthKey])
    };
  };

  // Immediately refresh and republish DUTY_SWAP_INBOX after Admin creates or updates a Duty Exchange
  const syncCloudSwapInboxNow = async () => {
    const client = requireDb();
    const [allReqsRaw, membersRaw, metaRowsRaw] = await Promise.all([
      run(client.from('w208_requests').select('id,owner,duty_date,request,status,created_at').order('created_at', { ascending: false })),
      run(client.from('w208_members').select('id,name')),
      run(client.from('w208_rosters').select('month,rows').in('month', [HISTORY_PURGE_STATE_KEY]))
    ]);
    const allReqs: RawDutyRequestRow[] = Array.isArray(allReqsRaw) ? allReqsRaw : [];
    const members: Array<{ id: string; name?: string }> = Array.isArray(membersRaw) ? membersRaw : [];
    const memberNameById = new Map<string, string>();
    for (const m of members) {
      if (m?.id && m?.name) memberNameById.set(m.id, m.name);
    }
    for (const u of latestUsersRef.current) {
      if (u?.id && u?.name && !memberNameById.has(u.id)) memberNameById.set(u.id, u.name);
    }
    const purgeState = parseHistoryPurgeState(metaRowsRaw);
    const filteredReqs = filterOutPurgedRequests(allReqs, purgeState);
    const memberEmailById: Record<string, string> = {};
    for (const u of latestUsersRef.current) {
      if (u?.id && u?.email) memberEmailById[u.id] = u.email;
    }
    const rawInbox = buildSharedSwapInboxItems(filteredReqs, memberNameById, memberEmailById, latestStaffRef.current);
    const inboxItems = filterOutPurgedSwapLogs(rawInbox, purgeState);
    setCloudSwapInbox(inboxItems);
    if (isCurrentUserAdmin) {
      await client
        .from('w208_rosters')
        .upsert(
          { month: DUTY_SWAP_INBOX_KEY, rows: inboxItems, published_at: new Date().toISOString() },
          { onConflict: 'month' }
        );
      lastSyncedSwapInboxJsonRef.current = JSON.stringify(inboxItems);
    }
  };

  // Admin / Supervisor creates Duty Exchange / Shift Swap request(s) with another staff member
  const handleSubmitAdminDutySwap = async (
    items: Array<{
      myDate: string;
      targetDate: string;
      targetStaffName: string;
      myShift?: string;
      targetShift?: string;
      fromStaffName: string;
      note?: string;
    }>
  ): Promise<{ ok: boolean; count?: number; error?: string }> => {
    if (!hasFullWardAuthority) {
      return { ok: false, error: 'Not authorized to submit admin duty exchanges.' };
    }
    if (!items.length) {
      return { ok: false, error: 'Select at least one date and colleague to exchange with.' };
    }
    try {
      const client = requireDb();
      const payload = items.map(item => {
        const safeNote = sanitizeUserSwapNote(item.note);
        const myShiftPart = item.myShift && item.myShift !== ShiftType.None ? ` (Shift: ${item.myShift})` : '';
        const targetShiftPart =
          item.targetShift && item.targetShift !== ShiftType.None ? ` (Shift: ${item.targetShift})` : '';
        const fromPrefix = item.fromStaffName ? `From: ${item.fromStaffName} | ` : '';
        const baseText =
          item.targetDate === item.myDate
            ? `Duty Exchange / Shift Swap — ${fromPrefix}With: ${item.targetStaffName} on ${item.myDate}${myShiftPart}${
                targetShiftPart ? ` ⇄ Colleague${targetShiftPart}` : ''
              }`
            : `Duty Exchange / Shift Swap — ${fromPrefix}With: ${item.targetStaffName} | My Date: ${item.myDate}${myShiftPart} ⇄ Swap Date: ${item.targetDate}${targetShiftPart}`;
        return {
          duty_date: item.myDate,
          request: (safeNote ? `${baseText} — ${safeNote}` : baseText).slice(0, 400)
        };
      });

      await run(client.from('w208_requests').insert(payload));
      await syncCloudSwapInboxNow();
      return { ok: true, count: payload.length };
    } catch (err: any) {
      return { ok: false, error: err?.message || 'Unable to submit duty exchange request.' };
    }
  };

  // Admin responds to an incoming Duty Exchange request where a colleague requested to swap with Admin
  const handleRespondIncomingAdminSwap = async (
    swap: SharedSwapInboxItem,
    decision: 'accept' | 'decline'
  ): Promise<{ ok: boolean; message?: string; error?: string }> => {
    try {
      const client = requireDb();
      // Record Party 2 response row for audit trail
      await run(
        client.from('w208_requests').insert({
          duty_date: swap.dutyDate,
          request: formatSwapResponseText(decision, swap)
        })
      );

      if (decision === 'decline') {
        if (isCurrentUserAdmin) {
          await run(client.from('w208_requests').update({ status: 'Declined' }).eq('id', swap.id));
        }
        await syncCloudSwapInboxNow();
        return { ok: true, message: `Declined duty exchange request from ${swap.ownerName}.` };
      }

      // Admin accepts: both parties now agree -> apply directly to Rota Schedule and mark Approved
      const applied = handleApplyApprovedDutySwap({
        ownerName: swap.ownerName,
        dutyDate: swap.dutyDate,
        requestText: swap.requestText
      });

      if (!applied.applied) {
        await syncCloudSwapInboxNow();
        return {
          ok: false,
          error: 'Recorded your acceptance, but could not match both staff rows in the rota grid automatically.'
        };
      }

      if (isCurrentUserAdmin) {
        await run(client.from('w208_requests').update({ status: 'Approved' }).eq('id', swap.id));
      }
      await syncCloudSwapInboxNow();
      return {
        ok: true,
        message: `Accepted & applied shift swap between ${applied.party1Name} and ${applied.party2Name} in the Rota Schedule.`
      };
    } catch (err: any) {
      return { ok: false, error: err?.message || 'Unable to process swap response.' };
    }
  };

  // Finalize and apply an Admin-initiated Duty Exchange once the colleague (2nd party) has accepted
  const handleFinalizeAcceptedAdminSwap = async (
    swap: SharedSwapInboxItem
  ): Promise<{ ok: boolean; message?: string; error?: string }> => {
    if (swap.peerStatus !== 'accepted') {
      return { ok: false, error: `Waiting for ${swap.targetStaffName} to accept this swap first.` };
    }
    try {
      const client = requireDb();
      const applied = handleApplyApprovedDutySwap({
        ownerName: swap.ownerName,
        dutyDate: swap.dutyDate,
        requestText: swap.requestText
      });
      if (!applied.applied) {
        return {
          ok: false,
          error: 'Could not match both staff rows in the Rota Schedule to apply this swap.'
        };
      }
      if (isCurrentUserAdmin) {
        await run(client.from('w208_requests').update({ status: 'Approved' }).eq('id', swap.id));
      }
      await syncCloudSwapInboxNow();
      return {
        ok: true,
        message: `Approved & applied shift swap between ${applied.party1Name} and ${applied.party2Name} in the Rota Schedule.`
      };
    } catch (err: any) {
      return { ok: false, error: err?.message || 'Unable to finalize duty exchange.' };
    }
  };

  // Automatically enter next-month unreleased staff duty requests directly into the Rota Schedule grid (no admin approval needed)
  // and keep the shared Duty Exchange / Shift Swap inbox synced for 2-party acceptance
  const autoSyncRequestsInFlightRef = useRef(false);
  const autoAppliedReqIdsRef = useRef<Set<string>>(new Set());
  const lastSyncedSwapInboxJsonRef = useRef<string>('');
  const latestStaffRef = useRef(staff);
  const latestUsersRef = useRef(users);
  const latestWardIdRef = useRef(ward.id);
  latestStaffRef.current = staff;
  latestUsersRef.current = users;
  latestWardIdRef.current = ward.id;

  useEffect(() => {
    if (!hasFullWardAuthority) return;
    let active = true;

    const syncUnreleasedDutyRequestsToGrid = async () => {
      if (!active || autoSyncRequestsInFlightRef.current) return;
      if (latestStaffRef.current.length === 0) return;
      autoSyncRequestsInFlightRef.current = true;
      try {
        const client = requireDb();
        const [allReqsRaw, memberRows, rosterRows] = await Promise.all([
          run(
            client
              .from('w208_requests')
              .select('id,owner,duty_date,request,status,created_at')
              .order('created_at', { ascending: false })
          ),
          run(client.from('w208_members').select('id,name')),
          run(client.from('w208_rosters').select('month,rows'))
        ]);
        if (!active) return;

        const purgeState = parseHistoryPurgeState(rosterRows);
        const allReqs: RawDutyRequestRow[] = filterOutPurgedRequests(
          Array.isArray(allReqsRaw) ? allReqsRaw : [],
          purgeState
        );
        const publishedSet = new Set<string>();
        let existingSwapInboxRows: unknown[] = [];
        if (Array.isArray(rosterRows)) {
          for (const r of rosterRows) {
            if (typeof r?.month === 'string' && /^\d{4}-\d{2}$/.test(r.month) && Array.isArray(r.rows) && r.rows.length > 0) {
              publishedSet.add(r.month);
            } else if (r?.month === DUTY_SWAP_INBOX_KEY && Array.isArray(r.rows)) {
              existingSwapInboxRows = r.rows;
            }
          }
        }

        const memberNameById = new Map<string, string>();
        if (Array.isArray(memberRows)) {
          for (const m of memberRows) {
            if (m?.id && m?.name) memberNameById.set(m.id, m.name);
          }
        }

        const now = new Date();
        const currentMonthKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
        const batchUpdates: Assignment[] = [];
        const appliedRequestIds: string[] = [];

        // Chronological order so newer request for same date wins
        const pendingChronological = [...allReqs].filter(r => r.status === 'Pending').reverse();
        for (const req of pendingChronological) {
          if (!req?.id || autoAppliedReqIdsRef.current.has(req.id)) continue;
          if (isSwapResponseRow(req.request) || isDutySwapRequestText(req.request)) continue;
          const dateStr = typeof req.duty_date === 'string' ? req.duty_date.trim() : '';
          if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) continue;
          const monthKey = dateStr.slice(0, 7);
          // Only auto-enter future UNRELEASED months (never ongoing or already-released months)
          if (monthKey <= currentMonthKey || publishedSet.has(monthKey)) continue;

          const parsedShift = parseRequestedDutyShift(req.request || '');
          if (!parsedShift) continue;

          const ownerName = memberNameById.get(req.owner) || '';
          const matchedUser = latestUsersRef.current.find(
            u => u.id === req.owner || (ownerName && u.name.trim().toLowerCase() === ownerName.trim().toLowerCase())
          );
          const matchedStaff = findStaffMemberForRequest(
            latestStaffRef.current,
            ownerName || matchedUser?.name,
            matchedUser?.email
          );
          if (!matchedStaff) continue;

          batchUpdates.push({
            staffId: matchedStaff.id,
            date: dateStr,
            shift: parsedShift.shift,
            wardId: latestWardIdRef.current
          });
          appliedRequestIds.push(req.id);
          autoAppliedReqIdsRef.current.add(req.id);
        }

        if (active && batchUpdates.length > 0) {
          // Enter all next-month unreleased duty requests directly into the Rota Schedule grid
          setAssignments(prev => {
            const map = new Map<string, Assignment>();
            for (const a of prev) {
              map.set(`${a.staffId}|${a.date}`, a);
            }
            for (const u of batchUpdates) {
              map.set(`${u.staffId}|${u.date}`, u);
            }
            return Array.from(map.values());
          });

          if (isCurrentUserAdmin && appliedRequestIds.length > 0) {
            await client
              .from('w208_requests')
              .update({ status: 'Approved' })
              .in('id', appliedRequestIds)
              .eq('status', 'Pending');
          }

          setTimeout(() => {
            void flushDraftSaveRef.current?.();
          }, 180);
        }

        // Auto-decline any Pending Duty Exchange / Shift Swap that the 2nd party declined
        if (active && isCurrentUserAdmin && allReqs.length > 0) {
          const declinedSwapIds = new Set<string>();
          for (const req of allReqs) {
            if (req.status !== 'Pending' || !isDutySwapRequestText(req.request)) continue;
            const resolved = resolvePeerStatusForSwap(req, allReqs, memberNameById, undefined, latestStaffRef.current);
            if (resolved.peerStatus === 'declined') {
              declinedSwapIds.add(req.id);
              resolved.responseRowIds.forEach(rid => declinedSwapIds.add(rid));
            }
          }
          if (declinedSwapIds.size > 0) {
            await client
              .from('w208_requests')
              .update({ status: 'Declined' })
              .in('id', Array.from(declinedSwapIds))
              .eq('status', 'Pending');
            for (const req of allReqs) {
              if (declinedSwapIds.has(req.id)) req.status = 'Declined';
            }
          }
        }

        // Publish shared Duty Exchange / Shift Swap inbox snapshot so 2nd-party staff can accept/decline
        if (active) {
          const rawInbox = buildSharedSwapInboxItems(allReqs, memberNameById, undefined, latestStaffRef.current);
          const inboxItems = filterOutPurgedSwapLogs(rawInbox, purgeState);
          setCloudSwapInbox(inboxItems);
          if (isCurrentUserAdmin) {
            const nextJson = JSON.stringify(inboxItems);
            const existingJson = JSON.stringify(existingSwapInboxRows);
            if (nextJson !== lastSyncedSwapInboxJsonRef.current && nextJson !== existingJson) {
              await client
                .from('w208_rosters')
                .upsert(
                  { month: DUTY_SWAP_INBOX_KEY, rows: inboxItems, published_at: new Date().toISOString() },
                  { onConflict: 'month' }
                );
              lastSyncedSwapInboxJsonRef.current = nextJson;
            } else {
              lastSyncedSwapInboxJsonRef.current = nextJson;
            }
          }
        }
      } catch {
        // Ignore non-fatal cloud sync errors when offline/unconfigured
      } finally {
        autoSyncRequestsInFlightRef.current = false;
      }
    };

    void syncUnreleasedDutyRequestsToGrid();
    const onFocus = () => {
      void syncUnreleasedDutyRequestsToGrid();
    };
    window.addEventListener('focus', onFocus);
    const intervalId = window.setInterval(() => {
      void syncUnreleasedDutyRequestsToGrid();
    }, 15000);

    return () => {
      active = false;
      window.removeEventListener('focus', onFocus);
      window.clearInterval(intervalId);
    };
  }, [hasFullWardAuthority, isCurrentUserAdmin, activeTab, config.month, config.year, staff.length]);

  const handleNavigateToRotaMonth = (year: number, monthName: string) => {
    if (MONTHS.includes(monthName)) {
      handleUpdateConfig(prev => ({
        ...prev,
        year,
        month: monthName
      }));
    }
    setActiveTab('Calendar');
  };

  // Duty Exchange Workflow Handlers
  const handleCreateExchangeRequest = (params: {
    requestor: StaffMember;
    target: StaffMember;
    type: 'swap' | 'transfer';
    requestorDate: string;
    requestorShift: ShiftType;
    targetDate?: string;
    targetShift?: ShiftType;
    reason?: string;
  }) => {
    const supervisorEmail = ward.supervisorEmail || 'rachel.ns.ccu1@hospitals.gov.bh';
    const result = createExchangeRequestHelper({
      ...params,
      wardId: ward.id,
      wardSupervisorEmail: supervisorEmail
    });

    setExchangeRequests(prev => [result.request, ...prev]);
    setNotifications(prev => [...result.notifications, ...prev]);
  };

  const handlePeerRespondExchange = (requestId: string, accept: boolean, note?: string) => {
    const req = exchangeRequests.find(r => r.id === requestId);
    if (!req) return;

    const supervisorEmail = ward.supervisorEmail || 'rachel.ns.ccu1@hospitals.gov.bh';
    const authorizedStaffInWard = staff.filter(s => s.isAuthorizedDutyApprover);
    const result = handlePeerResponseHelper(req, accept, note || '', supervisorEmail, authorizedStaffInWard);

    setExchangeRequests(prev => prev.map(r => (r.id === requestId ? result.updatedRequest : r)));
    setNotifications(prev => [...result.notifications, ...prev]);
  };

  const handleWsRespondExchange = (requestId: string, approve: boolean, note?: string) => {
    if (isCurrentUserHeadNurse) return;
    const req = exchangeRequests.find(r => r.id === requestId);
    if (!req || !currentUser) return;

    const loggedInStaff = staff.find(s => s.id === loggedInStaffId);
    let wsName = currentUser.name || 'Ward Supervisor';
    if (loggedInStaff && loggedInStaff.isAuthorizedDutyApprover && currentUser.role === 'staff') {
      wsName = `${loggedInStaff.name} (Authorised Staff)`;
    }

    const result = handleWsResponseHelper(req, approve, note || '', wsName);

    setExchangeRequests(prev => prev.map(r => (r.id === requestId ? result.updatedRequest : r)));
    setNotifications(prev => [...result.notifications, ...prev]);

    if (approve && result.assignmentsToUpdate.length > 0) {
      result.assignmentsToUpdate.forEach(upd => {
        updateAssignment(upd.staffId, upd.date, upd.shift, true);
      });
    }
  };

  const handleMarkNotificationRead = (notificationId: string) => {
    setNotifications(prev => prev.map(n => (n.id === notificationId ? { ...n, isRead: true } : n)));
  };

  const handleClearNotifications = () => {
    setNotifications([]);
  };

  const handleHistoryPurged = (params: HistoryResetParams, nextCloudSwapInbox: SharedSwapInboxItem[]) => {
    setCloudSwapInbox(nextCloudSwapInbox);
    if (params.target === 'logs' || params.target === 'both') {
      const inRange = (raw?: string) => {
        const d = (raw || '').slice(0, 10);
        return /^\d{4}-\d{2}-\d{2}$/.test(d) && d >= params.startDate && d <= params.endDate;
      };
      const matchedStaff = params.ownerName ? staff.find(s => namesMatch(s.name, params.ownerName)) : null;

      setExchangeRequests(prev =>
        prev.filter(req => {
          const d = /^\d{4}-\d{2}-\d{2}$/.test(req.requestorDate || '')
            ? req.requestorDate
            : (req.createdAt || '').slice(0, 10);
          if (!inRange(d)) return true;
          if (params.ownerId === 'ALL') return false;
          const matchesStaff = Boolean(
            (params.ownerName &&
              (namesMatch(req.requestorStaffName, params.ownerName) || namesMatch(req.targetStaffName, params.ownerName))) ||
              (matchedStaff && (req.requestorStaffId === matchedStaff.id || req.targetStaffId === matchedStaff.id))
          );
          return !matchesStaff;
        })
      );

      setNotifications(prev =>
        prev.filter(notif => {
          if (!inRange(notif.createdAt)) return true;
          if (params.ownerId === 'ALL') return false;
          const matchesStaff = Boolean(
            (matchedStaff?.email && notif.recipientEmail?.toLowerCase() === matchedStaff.email.toLowerCase()) ||
              (matchedStaff && notif.recipientStaffId === matchedStaff.id) ||
              (params.ownerName &&
                (notif.title?.toLowerCase().includes(params.ownerName.toLowerCase()) ||
                  notif.message?.toLowerCase().includes(params.ownerName.toLowerCase())))
          );
          return !matchesStaff;
        })
      );
    }
  };

  const updateAssignmentsBatch = (updates: Assignment[], isSystemBypass: boolean = false) => {
    if (!isSystemBypass && !hasFullWardAuthority) {
      return;
    }
    setAssignments(prev => {
      const newAssignmentsMap = new Map<string, ShiftType>();
      prev.forEach(a => newAssignmentsMap.set(`${a.staffId}|${a.date}`, a.shift));

      updates.forEach(u => {
        if (u.shift === ShiftType.None) {
          newAssignmentsMap.delete(`${u.staffId}|${u.date}`);
        } else {
          newAssignmentsMap.set(`${u.staffId}|${u.date}`, u.shift);
        }
      });

      const result: Assignment[] = [];
      newAssignmentsMap.forEach((shift, key) => {
        const [staffId, date] = key.split('|');
        result.push({ staffId, date, shift, wardId: ward.id });
      });
      return result;
    });
  };

  const handleResetPrevMonthLast5Days = () => {
    if (!hasFullWardAuthority) return;
    const monthIdx = MONTHS.indexOf(config.month) >= 0 ? MONTHS.indexOf(config.month) : 0;
    const prevMonthDates = new Set(
      [-4, -3, -2, -1, 0].map(offset => {
        const d = new Date(config.year, monthIdx, offset);
        const y = d.getFullYear();
        const m = (d.getMonth() + 1).toString().padStart(2, '0');
        const day = d.getDate().toString().padStart(2, '0');
        return `${y}-${m}-${day}`;
      })
    );

    setAssignments(prev => prev.filter(a => !prevMonthDates.has(a.date)));
  };

  const handleResetCurrentMonth = () => {
    if (!hasFullWardAuthority) return;
    const monthIdx = MONTHS.indexOf(config.month) >= 0 ? MONTHS.indexOf(config.month) : 0;
    const totalDays = new Date(config.year, monthIdx + 1, 0).getDate();
    const currentMonthDates = new Set(
      Array.from({ length: totalDays }, (_, i) => {
        const day = (i + 1).toString().padStart(2, '0');
        const m = (monthIdx + 1).toString().padStart(2, '0');
        return `${config.year}-${m}-${day}`;
      })
    );

    setAssignments(prev => prev.filter(a => !currentMonthDates.has(a.date)));
  };

  const handleExportStaff = () => {
    const headers = [
      'id',
      'name',
      'email',
      'jobTitle',
      'joinDate',
      'licenseNumber',
      'licenseExpiry',
      'isSenior',
      'isMale',
      'hasCaringHours',
      'maxMorning',
      'maxEvening',
      'maxNight',
      'maxOff',
      'phone',
      'isWardSupervisor'
    ];
    const rows = staff.map(s => {
      const linkedUser = users.find(
        u =>
          (u.staffMemberId && u.staffMemberId.toLowerCase() === s.id.toLowerCase()) ||
          (s.email && u.email && u.email.trim().toLowerCase() === s.email.trim().toLowerCase())
      );
      const licenseNumber = s.licenseNumber || linkedUser?.licenseNumber || '';
      const licenseExpiry = s.licenseExpiry || linkedUser?.licenseExpiry || '';
      return [
        s.id,
        s.name.replace(/,/g, ''),
        (s.email || '').replace(/,/g, ''),
        (s.jobTitle || '').replace(/,/g, ''),
        (s.joinDate || '').replace(/,/g, ''),
        licenseNumber.replace(/,/g, ''),
        licenseExpiry.replace(/,/g, ''),
        s.isSenior ? 'true' : 'false',
        s.isMale ? 'true' : 'false',
        s.hasCaringHours ? 'true' : 'false',
        s.maxMorning,
        s.maxEvening,
        s.maxNight,
        s.maxOff ?? 10,
        (s.phone || '').replace(/,/g, ''),
        s.isWardSupervisor ? 'true' : 'false'
      ];
    });
    const csvContent = [headers, ...rows].map(e => e.join(',')).join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', `staff_list_${ward.code.replace(/\s+/g, '_')}.csv`);
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const handleImportStaff = (csvData: string) => {
    if (!hasFullWardAuthority) return;
    const lines = csvData.replace(/^\uFEFF/, '').split(/\r?\n/);
    if (lines.length < 2) return;
    const normalizeHeader = (h: string) => h.trim().toLowerCase().replace(/[^a-z0-9]/g, '');
    const headerCols = lines[0].split(',').map(normalizeHeader);
    const hasEmailCol = headerCols.includes('email');

    const importedStaff: StaffMember[] = [];
    const parseBool = (val: string) => {
      const s = (val || '').trim().toLowerCase();
      return s === 'true' || s === '1' || s === 'yes';
    };
    const normalizeDateValue = (val: string): string => {
      const trimmed = (val || '').trim();
      if (!trimmed) return '';
      const isoMatch = trimmed.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/);
      if (isoMatch) {
        return `${isoMatch[1]}-${isoMatch[2].padStart(2, '0')}-${isoMatch[3].padStart(2, '0')}`;
      }
      const dmyMatch = trimmed.match(/^(\d{1,2})\s*[-/]\s*(\d{1,2})\s*[-/]\s*(\d{4})$/);
      if (dmyMatch) {
        const p1 = parseInt(dmyMatch[1], 10);
        const p2 = parseInt(dmyMatch[2], 10);
        const day = p2 > 12 ? p2 : p1;
        const month = p2 > 12 ? p1 : p2;
        return `${dmyMatch[3]}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
      }
      return trimmed;
    };
    const findColIdx = (...names: string[]) => {
      for (const n of names) {
        const idx = headerCols.indexOf(normalizeHeader(n));
        if (idx !== -1) return idx;
      }
      return -1;
    };

    for (let i = 1; i < lines.length; i++) {
      const line = lines[i].trim();
      if (!line) continue;
      const parts = line.split(',');
      if (parts.length < 7) continue;

      let id = '',
        name = '',
        email = '',
        jobTitle = '',
        joinDate = '',
        licenseNumber = '',
        licenseExpiry = '',
        isSenior = 'false',
        isMale = 'false',
        hasCaringHours = 'false';
      let maxMorning = '0',
        maxEvening = '0',
        maxNight = '0',
        maxOff = '10',
        phone = '',
        isWardSupervisor = 'false';

      if (hasEmailCol) {
        const idIdx = findColIdx('id');
        const nameIdx = findColIdx('name');
        const emailIdx = findColIdx('email');
        const jobTitleIdx = findColIdx('jobtitle');
        const joinDateIdx = findColIdx('joindate', 'dateofjoining');
        const licenseNumIdx = findColIdx('licensenumber', 'licencenumber', 'licenseno', 'licenceno');
        const licenseExpIdx = findColIdx('licenseexpiry', 'licenceexpiry', 'licenseexpirydate', 'licenceexpirydate', 'expirydate');
        const seniorIdx = findColIdx('issenior');
        const maleIdx = findColIdx('ismale');
        const caringIdx = findColIdx('hascaringhours');
        const morningIdx = findColIdx('maxmorning');
        const eveningIdx = findColIdx('maxevening');
        const nightIdx = findColIdx('maxnight');
        const offIdx = findColIdx('maxoff');
        const phoneIdx = findColIdx('phone');
        const wsIdx = findColIdx('iswardsupervisor');

        id = idIdx !== -1 ? parts[idIdx] || '' : '';
        name = nameIdx !== -1 ? parts[nameIdx] || '' : '';
        email = emailIdx !== -1 ? parts[emailIdx] || '' : '';
        jobTitle = jobTitleIdx !== -1 ? parts[jobTitleIdx] || '' : '';
        joinDate = joinDateIdx !== -1 ? parts[joinDateIdx] || '' : '';
        licenseNumber = licenseNumIdx !== -1 ? parts[licenseNumIdx] || '' : '';
        licenseExpiry = licenseExpIdx !== -1 ? parts[licenseExpIdx] || '' : '';
        isSenior = seniorIdx !== -1 ? parts[seniorIdx] || 'false' : 'false';
        isMale = maleIdx !== -1 ? parts[maleIdx] || 'false' : 'false';
        hasCaringHours = caringIdx !== -1 ? parts[caringIdx] || 'false' : 'false';
        maxMorning = morningIdx !== -1 ? parts[morningIdx] || '0' : '0';
        maxEvening = eveningIdx !== -1 ? parts[eveningIdx] || '0' : '0';
        maxNight = nightIdx !== -1 ? parts[nightIdx] || '0' : '0';
        maxOff = offIdx !== -1 ? parts[offIdx] || '10' : '10';
        phone = phoneIdx !== -1 ? parts[phoneIdx] || '' : '';
        isWardSupervisor = wsIdx !== -1 ? parts[wsIdx] || 'false' : 'false';
      } else {
        if (parts.length >= 16) {
          [id, name, email, jobTitle, joinDate, licenseNumber, licenseExpiry, isSenior, isMale, hasCaringHours, maxMorning, maxEvening, maxNight, maxOff, phone, isWardSupervisor] = parts;
        } else if (parts.length >= 14) {
          [id, name, email, jobTitle, joinDate, isSenior, isMale, hasCaringHours, maxMorning, maxEvening, maxNight, maxOff, phone, isWardSupervisor] = parts;
        } else if (parts.length >= 13) {
          [id, name, email, jobTitle, isSenior, isMale, hasCaringHours, maxMorning, maxEvening, maxNight, maxOff, phone, isWardSupervisor] = parts;
        } else if (parts.length >= 12) {
          [id, name, email, isSenior, isMale, hasCaringHours, maxMorning, maxEvening, maxNight, maxOff, phone, isWardSupervisor] = parts;
        } else {
          [id, name, isSenior, isMale, maxMorning, maxEvening, maxNight, phone, isWardSupervisor] = parts;
        }
      }

      importedStaff.push({
        id: id.trim(),
        name: name.trim(),
        email: email.trim(),
        jobTitle: jobTitle.trim() || undefined,
        joinDate: normalizeDateValue(joinDate) || undefined,
        licenseNumber: licenseNumber.trim() || undefined,
        licenseExpiry: normalizeDateValue(licenseExpiry) || undefined,
        isSenior: parseBool(isSenior),
        isMale: parseBool(isMale),
        hasCaringHours: parseBool(hasCaringHours),
        maxMorning: parseInt(maxMorning) || 0,
        maxEvening: parseInt(maxEvening) || 0,
        maxNight: parseInt(maxNight) || 0,
        maxOff: parseInt(maxOff) || 10,
        phone: phone ? phone.trim() : '',
        isWardSupervisor: parseBool(isWardSupervisor),
        wardId: ward.id
      });
    }
    if (importedStaff.length > 0) {
      setStaff(importedStaff);
    }
  };

  const handleExportAssignments = () => {
    const monthIdx = MONTHS.indexOf(config.month);
    const daysInMonth = new Date(config.year, monthIdx + 1, 0).getDate();
    const headers = ['ID', 'Name', ...Array.from({ length: daysInMonth }, (_, i) => (i + 1).toString())];
    const rows = staff.map(member => {
      const row = [member.id, member.name];
      for (let day = 1; day <= daysInMonth; day++) {
        const dateStr = `${config.year}-${(monthIdx + 1).toString().padStart(2, '0')}-${day.toString().padStart(2, '0')}`;
        const assignment = resolvedAssignments.find(a => a.staffId === member.id && a.date === dateStr);
        row.push(assignment ? assignment.shift : ShiftType.None);
      }
      return row;
    });
    const csvContent = '\uFEFF' + [headers, ...rows].map(row => row.map(escapeCsvCell).join(',')).join('\r\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', `duty_rota_${ward.code.replace(/\s+/g, '_')}_${config.month}_${config.year}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const handleImportAssignments = (
    csvData: string,
    targetPeriod?: { year: number; month: string }
  ): CsvImportResult => {
    if (!hasFullWardAuthority) {
      return {
        ok: false,
        importedShifts: 0,
        clearedShifts: 0,
        matchedStaffCount: 0,
        matchedStaffIds: [],
        coveredDates: [],
        assignments: [],
        unmatchedRows: [],
        invalidCellCount: 0,
        error: 'Only System Admin or Nurse Supervisor can import CSV schedules.'
      };
    }

    const targetYear = targetPeriod?.year ?? config.year;
    const targetMonthName = targetPeriod?.month ?? config.month;
    const monthIdx = MONTHS.indexOf(targetMonthName);
    if (monthIdx < 0) {
      return {
        ok: false,
        importedShifts: 0,
        clearedShifts: 0,
        matchedStaffCount: 0,
        matchedStaffIds: [],
        coveredDates: [],
        assignments: [],
        unmatchedRows: [],
        invalidCellCount: 0,
        error: `Invalid target month "${targetMonthName}".`
      };
    }

    const result = parseRotaScheduleCsv({
      csvData,
      year: targetYear,
      monthIdx,
      staffList: staff,
      wardId: ward.id
    });

    if (!result.ok) {
      return result;
    }

    // Deduplicate imported assignments by staffId + date (keep latest row if duplicated in CSV)
    const dedupedMap = new Map<string, Assignment>();
    for (const item of result.assignments) {
      dedupedMap.set(`${item.staffId}__${item.date}`, item);
    }
    const dedupedImported = Array.from(dedupedMap.values());

    // Replace only the matched staff + covered dates so importing Nursing CSV preserves MSA shifts (and vice versa)
    const matchedStaffIdSet = new Set(result.matchedStaffIds);
    const coveredDateSet = new Set(result.coveredDates);

    setAssignments(prev => [
      ...prev.filter(a => !(matchedStaffIdSet.has(a.staffId) && coveredDateSet.has(a.date))),
      ...dedupedImported
    ]);

    return {
      ...result,
      importedShifts: dedupedImported.length,
      assignments: dedupedImported
    };
  };

  const handleGenerateRoster = (newAssignments: Assignment[]) => {
    if (!hasFullWardAuthority) return;
    setAssignments(newAssignments);
  };



  const renderTabContent = () => {
    // User Control tab is strictly restricted to System Admin
    if (activeTab === 'Users' && !isCurrentUserAdmin) {
      return (
        <div className="max-w-xl mx-auto my-12 p-8 bg-white rounded-3xl border border-violet-200 shadow-xl text-center space-y-4">
          <div className="w-16 h-16 bg-violet-100 text-violet-700 rounded-full flex items-center justify-center mx-auto">
            <Crown size={32} />
          </div>
          <h3 className="text-xl font-black text-slate-900">System Admin Privilege Required</h3>
          <p className="text-xs text-slate-600 leading-relaxed">
            Controlling all ward user accounts, roles, suspensions, and password resets requires a{' '}
            <strong>System Admin</strong> account.
          </p>
          <div className="pt-2 flex justify-center gap-3">
            <button
              onClick={() => setActiveTab(isCurrentUserHeadNurse ? 'Wards' : isCurrentUserNurseSupervisor ? 'Calendar' : 'StaffPortal')}
              className="px-5 py-2.5 bg-indigo-600 text-white rounded-xl text-xs font-black uppercase tracking-wider shadow-md hover:bg-indigo-700 cursor-pointer"
            >
              Return to My Dashboard
            </button>
          </div>
        </div>
      );
    }

    // Head Nurse (HN) is strictly restricted to: Ward Manpower (with NS management), Table Grid, On-Call List, and Annual Leave Plan
    if (isCurrentUserHeadNurse && !['Wards', 'Calendar', 'OnCall', 'AnnualLeave'].includes(activeTab)) {
      return (
        <div className="max-w-xl mx-auto my-12 p-8 bg-white rounded-3xl border border-amber-200 shadow-xl text-center space-y-4">
          <div className="w-16 h-16 bg-amber-100 text-amber-700 rounded-full flex items-center justify-center mx-auto">
            <Eye size={32} />
          </div>
          <h3 className="text-xl font-black text-slate-900">Head Nurse Oversight Access</h3>
          <p className="text-xs text-slate-600 leading-relaxed">
            Your <strong>Head Nurse (HN)</strong> account for <strong>{ward.name}</strong> provides access to{' '}
            <strong>Ward Manpower &amp; NS Management</strong>, the <strong>Table Grid</strong>, and the <strong>On-Call List</strong>.
            Editing staff records, shift rules, or generating rotas is restricted to the <strong>Nurse Supervisor (NS)</strong> or <strong>System Admin</strong>.
          </p>
          <div className="pt-2 flex flex-wrap justify-center gap-2.5">
            <button
              onClick={() => setActiveTab('Wards')}
              className="px-4 py-2.5 bg-amber-600 text-white rounded-xl text-xs font-black uppercase tracking-wider shadow-md hover:bg-amber-700 cursor-pointer"
            >
              Ward Manpower
            </button>
            <button
              onClick={() => setActiveTab('Calendar')}
              className="px-4 py-2.5 bg-indigo-600 text-white rounded-xl text-xs font-black uppercase tracking-wider shadow-md hover:bg-indigo-700 cursor-pointer"
            >
              Table Grid
            </button>
            <button
              onClick={() => setActiveTab('OnCall')}
              className="px-4 py-2.5 bg-emerald-600 text-white rounded-xl text-xs font-black uppercase tracking-wider shadow-md hover:bg-emerald-700 cursor-pointer"
            >
              On-Call List
            </button>
          </div>
        </div>
      );
    }

    // Restricted View Notice for Staff Users attempting to access management tabs
    if (!hasFullWardAuthority && !isCurrentUserHeadNurse && ['Wards', 'Staff', 'Rules', 'Manual', 'Generate', 'Users'].includes(activeTab)) {
      return (
        <div className="max-w-xl mx-auto my-12 p-8 bg-white rounded-3xl border border-slate-200 shadow-xl text-center space-y-4">
          <div className="w-16 h-16 bg-amber-100 text-amber-700 rounded-full flex items-center justify-center mx-auto">
            <Lock size={32} />
          </div>
          <h3 className="text-xl font-black text-slate-900">Supervisor Privilege Required</h3>
          <p className="text-xs text-slate-600 leading-relaxed">
            You are currently signed in as a <strong>Staff Member ({currentUser.name})</strong>. Managing staff, shift constraints, ward settings, or generating AI rotas requires <strong>Nurse Supervisor (NS)</strong> or <strong>System Admin</strong> access.
          </p>
          <div className="pt-2 flex justify-center gap-3">
            <button
              onClick={() => setActiveTab('StaffPortal')}
              className="px-5 py-2.5 bg-indigo-600 text-white rounded-xl text-xs font-black uppercase tracking-wider shadow-md hover:bg-indigo-700 cursor-pointer"
            >
              Go to My Personal Duty Card
            </button>
          </div>
        </div>
      );
    }

    switch (activeTab) {
      case 'Users':
        return (
          <Access
            account={currentUser}
            staff={staff}
            assignments={assignments}
            publishedMonths={publishedMonths}
            notifications={notifications}
            exchangeRequests={exchangeRequests}
            cloudSwapInbox={cloudSwapInbox}
            theme={theme}
            onApplyApprovedRequest={handleApplyApprovedDutyRequest}
            onApplyApprovedSwap={handleApplyApprovedDutySwap}
            onNavigateToMonth={handleNavigateToRotaMonth}
            onHistoryPurged={handleHistoryPurged}
          />
        );
      case 'Wards':
        return (
          <WardSettings
            ward={ward}
            users={users}
            staff={staff}
            currentUserRole={currentUser.role}
            currentUser={currentUser}
            onUpdateWard={handleUpdateWard}
            onCreateUser={handleCreateUser}
            onUpdateUser={handleUpdateUser}
            onDeleteUser={handleDeleteUser}
            onReplaceNurseSupervisor={handleReplaceNurseSupervisor}
            onNavigateToCalendar={() => setActiveTab('Calendar')}
            onNavigateToStaff={hasFullWardAuthority ? () => setActiveTab('Staff') : undefined}
            onNavigateToOnCall={() => setActiveTab('OnCall')}
          />
        );
      case 'Staff':
        return (
          <StaffManager
            staff={staff}
            wards={[ward]}
            users={users}
            onAdd={handleAddStaff}
            onAddHa={handleAddHaStaff}
            onAddWs={handleAddWsStaff}
            onAddCounterPart={handleAddCounterPartStaff}
            config={config}
            onUpdate={updateStaff}
            onSetInactiveMultiple={handleSetStaffInactiveMultiple}
            onRemoveMultiple={removeMultipleStaff}
            onExport={handleExportStaff}
            onImport={handleImportStaff}
            theme={theme}
            currentUserRole={currentUser.role}
          />
        );
      case 'Rules':
        return (
          <RulesManager
            config={config}
            onUpdate={handleUpdateConfig}
            staff={activeStaff}
            assignments={resolvedAssignments}
          />
        );
      case 'Calendar':
      case 'Manual':
        return (
          <CalendarView
            staff={activeStaff}
            allStaff={activeStaff}
            wards={[ward]}
            currentWardId={ward.id}
            config={config}
            assignments={resolvedAssignments}
            onUpdateAssignment={updateAssignment}
            onUpdateBatch={updateAssignmentsBatch}
            onResetPreviousMonthLast5Days={handleResetPrevMonthLast5Days}
            onResetCurrentMonth={handleResetCurrentMonth}
            onExportCSV={handleExportAssignments}
            onImportCSV={handleImportAssignments}
            theme={theme}
            onUpdateConfig={handleUpdateConfig}
            isTopAdmin={false}
            currentUserRole={currentUser.role}
            currentUser={currentUser}
            publishedMonths={publishedMonths}
            onReleaseMonth={hasFullWardAuthority ? handleReleaseRotaMonth : undefined}
            onUnreleaseMonth={isCurrentUserAdmin ? handleUnreleaseRotaMonth : undefined}
            onSaveCardFooterText={isCurrentUserAdmin ? handleSaveStaffCardDoneBy : undefined}
          />
        );
      case 'Generate':
        return (
          <Generator
            staff={activeStaff}
            config={config}
            assignments={assignments}
            onGenerate={handleGenerateRoster}
            onComplete={() => setActiveTab('Calendar')}
            onUpdateConfig={handleUpdateConfig}
            currentUserRole={currentUser.role}
          />
        );
      case 'OnCall':
        return (
          <OnCallPrintView
            staff={activeStaff}
            allStaff={activeStaff}
            wards={[ward]}
            currentWardId={ward.id}
            config={config}
            assignments={resolvedAssignments}
            onBack={() => setActiveTab('Calendar')}
            appTheme={theme}
            showBackButton={false}
          />
        );
      case 'StaffPortal':
        return (
          <StaffPortal
            staff={activeStaff}
            config={config}
            assignments={resolvedAssignments}
            onUpdateAssignment={updateAssignment}
            appTheme={theme}
            loggedInStaffId={loggedInStaffId}
            onLogin={setLoggedInStaffId}
            onLogout={() => setLoggedInStaffId(null)}
            onSwitchTab={setActiveTab}
            currentUser={currentUser}
            exchangeRequests={exchangeRequests}
            notifications={notifications}
            onRequestExchange={handleCreateExchangeRequest}
            onPeerRespondExchange={handlePeerRespondExchange}
            onWsRespondExchange={handleWsRespondExchange}
            onMarkNotificationRead={handleMarkNotificationRead}
            onClearNotifications={handleClearNotifications}
            onUpdateConfig={handleUpdateConfig}
            onUpdateStaff={updateStaff}
            annualLeavePlan={annualLeavePlan}
          />
        );
      case 'AdminDutyCard':
        return (
          <AdminDutyCardView
            currentUser={currentUser}
            staff={activeStaff}
            config={config}
            assignments={resolvedAssignments}
            appTheme={theme}
            publishedMonths={publishedMonths}
            cloudSwapInbox={cloudSwapInbox}
            onSubmitAdminSwap={handleSubmitAdminDutySwap}
            onRespondIncomingAdminSwap={handleRespondIncomingAdminSwap}
            onFinalizeAcceptedSwap={handleFinalizeAcceptedAdminSwap}
          />
        );
      case 'AnnualLeave':
        return (
          <AnnualLeavePlanView
            plan={annualLeavePlan}
            canManage={hasFullWardAuthority}
            isAdmin={isCurrentUserAdmin}
            currentStaffName={currentUser?.name}
            adminDisplayName={currentUser?.name || 'Ward Administrator'}
            onUpdatePlan={hasFullWardAuthority ? handleUpdateAnnualLeavePlan : undefined}
            onReleasePlan={isCurrentUserAdmin ? handleReleaseAnnualLeavePlan : undefined}
            onUnreleasePlan={isCurrentUserAdmin ? handleUnreleaseAnnualLeavePlan : undefined}
          />
        );
      default:
        return null;
    }
  };

  const themeClasses = {
    Professional: 'bg-[#f8fafc] text-slate-900',
    Colorful: 'bg-[#f5f9f7] text-slate-900',
    Attractive: 'bg-[#f6f7fb] text-slate-900',
    Day: 'bg-[#faf8f4] text-stone-900',
    Night: 'bg-[#11161f] text-slate-100'
  };

  const containerClasses = {
    Professional: 'bg-white rounded-2xl shadow-sm border border-slate-200/90 p-2 sm:p-6',
    Colorful: 'bg-white rounded-2xl shadow-sm border border-emerald-200/70 p-2 sm:p-6',
    Attractive: 'bg-white rounded-2xl shadow-sm border border-indigo-200/60 p-2 sm:p-6',
    Day: 'bg-[#fffefb] rounded-2xl shadow-sm border border-stone-200/90 p-2 sm:p-6',
    Night: 'bg-[#18202c] rounded-2xl shadow-lg border border-slate-700/70 p-2 sm:p-6'
  };

  // Single-ward role navigation tabs
  let visibleTabs: { id: TabType; icon: React.ReactNode; label: string }[] = [];
  if (isCurrentUserAdmin) {
    visibleTabs = [
      { id: 'Users', icon: <Crown size={18} />, label: 'User Control' },
      { id: 'Calendar', icon: <Table2 size={18} />, label: 'Rota Schedule' },
      { id: 'AdminDutyCard', icon: <CreditCard size={18} />, label: 'My Duty Card' },
      { id: 'Generate', icon: <Sparkles size={18} />, label: 'AI Generator' },
      { id: 'AnnualLeave', icon: <CalendarRange size={18} />, label: 'Annual Leave Plan' },
      { id: 'Staff', icon: <ICONS.Users size={18} />, label: 'Staff Directory' },
      { id: 'Rules', icon: <ICONS.Settings size={18} />, label: 'Shift Rules' },
      { id: 'Wards', icon: <Building2 size={18} />, label: 'Ward Settings' }
    ];
  } else if (isCurrentUserNurseSupervisor) {
    visibleTabs = [
      { id: 'Calendar', icon: <Table2 size={18} />, label: 'Rota Schedule' },
      { id: 'AdminDutyCard', icon: <CreditCard size={18} />, label: 'My Duty Card' },
      { id: 'Generate', icon: <Sparkles size={18} />, label: 'AI Generator' },
      { id: 'AnnualLeave', icon: <CalendarRange size={18} />, label: 'Annual Leave Plan' },
      { id: 'Staff', icon: <ICONS.Users size={18} />, label: 'Staff Directory' },
      { id: 'Rules', icon: <ICONS.Settings size={18} />, label: 'Shift Rules' },
      { id: 'Wards', icon: <Building2 size={18} />, label: 'Ward Settings' }
    ];
  } else if (isCurrentUserHeadNurse) {
    visibleTabs = [
      { id: 'Wards', icon: <Users size={18} />, label: 'Ward Manpower' },
      { id: 'Calendar', icon: <Table2 size={18} />, label: 'Table Grid' },
      { id: 'AnnualLeave', icon: <CalendarRange size={18} />, label: 'Annual Leave Plan' },
      { id: 'OnCall', icon: <PhoneCall size={18} />, label: 'On-Call List' }
    ];
  } else {
    visibleTabs = [
      { id: 'StaffPortal', icon: <UserCheck size={18} />, label: 'My Duty Card & Swaps' },
      { id: 'Calendar', icon: <Table2 size={18} />, label: 'Ward Duty Rota' },
      { id: 'AnnualLeave', icon: <CalendarRange size={18} />, label: 'Annual Leave Plan' }
    ];
  }

  return (
    <div
      className={`w-full min-h-screen max-w-[100vw] mx-auto px-2 sm:px-4 py-4 sm:py-8 overflow-x-hidden transition-all duration-500 print:bg-white print:text-black print:p-0 print:m-0 print:min-h-0 ${themeClasses[theme]}`}
    >
      <Controls
        data={{ staff, config, assignments, ward, users, annualLeavePlan }}
        revision={initial?.revision ?? 0}
        shifts={resolvedAssignments}
        restore={setStaff}
        flushRef={flushDraftSaveRef}
        publishRef={publishMonthRef}
        unpublishRef={unpublishMonthRef}
        onPublishedMonthsChange={setPublishedMonths}
      />
      {/* Header */}
      <header className="flex flex-col items-center mb-5 sm:mb-8 no-print gap-3 sm:gap-4">
        <div className="text-center">
          <h1
            className={`text-3xl sm:text-4xl font-extrabold mb-1 tracking-tight transition-colors duration-300 ${
              theme === 'Attractive'
                ? 'text-slate-900'
                : theme === 'Night'
                ? 'text-slate-100'
                : theme === 'Day'
                ? 'text-stone-800'
                : theme === 'Colorful'
                ? 'text-teal-950'
                : 'text-slate-900'
            }`}
          >
            AI Staff Rota Manager
          </h1>
          <p className={`${theme === 'Night' ? 'text-slate-400' : 'text-slate-500'} text-sm font-medium flex flex-wrap items-center justify-center gap-2`}>
            <span className={`font-mono font-semibold ${theme === 'Night' ? 'text-sky-300' : 'text-slate-700'}`}>
              {ward.wardNumber ? `Ward ${ward.wardNumber}` : ward.code}
            </span>
            <span aria-hidden="true">·</span>
            <span>{ward.name} — Duty Scheduling &amp; Shift Control</span>
          </p>
        </div>

        {/* User Role & Session Header Bar */}
        <div
          className={`flex flex-wrap items-center justify-center gap-3 px-4 py-2 rounded-xl border transition-colors ${
            theme === 'Night'
              ? 'bg-[#18202c] border-slate-700/80 text-slate-100'
              : 'bg-white border-slate-200/90 text-slate-800 shadow-2xs'
          }`}
        >
          <div className="flex flex-wrap items-center justify-center gap-2">
            {isCurrentUserAdmin ? (
              <span className={`px-2.5 py-1 rounded-lg text-xs font-semibold flex items-center gap-1.5 border ${
                theme === 'Night'
                  ? 'bg-violet-950/60 text-violet-200 border-violet-800/60'
                  : 'bg-violet-50 text-violet-800 border-violet-200/80'
              }`}>
                <Crown size={13} />
                System Admin
              </span>
            ) : isCurrentUserNurseSupervisor ? (
              <span className={`px-2.5 py-1 rounded-lg text-xs font-semibold flex items-center gap-1.5 border ${
                theme === 'Night'
                  ? 'bg-sky-950/60 text-sky-200 border-sky-800/60'
                  : 'bg-sky-50 text-sky-800 border-sky-200/80'
              }`}>
                <Activity size={13} />
                Nurse Supervisor (NS)
              </span>
            ) : isCurrentUserHeadNurse ? (
              <span className={`px-2.5 py-1 rounded-lg text-xs font-semibold flex items-center gap-1.5 border ${
                theme === 'Night'
                  ? 'bg-amber-950/60 text-amber-200 border-amber-800/60'
                  : 'bg-amber-50 text-amber-800 border-amber-200/80'
              }`}>
                <ShieldCheck size={13} />
                Head Nurse (HN)
              </span>
            ) : (
              <span className={`px-2.5 py-1 rounded-lg text-xs font-semibold flex items-center gap-1.5 border ${
                theme === 'Night'
                  ? 'bg-emerald-950/60 text-emerald-200 border-emerald-800/60'
                  : 'bg-emerald-50 text-emerald-800 border-emerald-200/80'
              }`}>
                <UserCheck size={13} />
                {currentUser.nurseDesignation === 'MSA' || currentUser.nurseDesignation === 'HA'
                  ? 'Medical Service Aid (MSA)'
                  : 'Staff Nurse (SN)'}
              </span>
            )}

            <div className={`text-xs font-semibold flex flex-wrap items-center justify-center gap-1.5 ${theme === 'Night' ? 'text-slate-100' : 'text-slate-800'}`}>
              <span>{currentUser.name}</span>
              <span className={`text-[11px] font-mono font-normal break-all sm:break-normal ${theme === 'Night' ? 'text-slate-400' : 'text-slate-500'}`}>({currentUser.email})</span>
            </div>
          </div>

          <div className={`h-4 w-px hidden sm:block ${theme === 'Night' ? 'bg-slate-700' : 'bg-slate-200'}`} />

          {/* Log Out Button */}
          <button
            onClick={handleLogout}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition flex items-center gap-1.5 border cursor-pointer ${
              theme === 'Night'
                ? 'bg-rose-950/40 hover:bg-rose-950/70 text-rose-200 border-rose-800/50'
                : 'bg-rose-50/80 hover:bg-rose-100 text-rose-800 border-rose-200/80'
            }`}
            title="Log out and return to sign-in page"
          >
            <LogOut size={13} />
            Log Out
          </button>
        </div>

        {/* Theme Selector */}
        <div
          className={`flex flex-wrap justify-center p-1 rounded-xl items-center gap-1 border transition-colors duration-300 ${
            theme === 'Night'
              ? 'bg-[#18202c] border-slate-700/80'
              : theme === 'Day'
              ? 'bg-stone-100/90 border-stone-200'
              : theme === 'Colorful'
              ? 'bg-emerald-50/80 border-emerald-200/70'
              : theme === 'Attractive'
              ? 'bg-indigo-50/60 border-indigo-200/60'
              : 'bg-slate-100/90 border-slate-200/90'
          }`}
        >
          <span className={`px-2.5 py-1 text-[11px] font-semibold ${theme === 'Night' ? 'text-slate-400' : 'text-slate-500'}`}>
            Theme
          </span>
          {(['Professional', 'Colorful', 'Attractive', 'Day', 'Night'] as ThemeType[]).map(t => (
            <button
              key={t}
              onClick={() => setTheme(t)}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer whitespace-nowrap ${
                theme === t
                  ? theme === 'Night'
                    ? 'bg-slate-700/90 text-sky-200 shadow-2xs'
                    : theme === 'Colorful'
                    ? 'bg-white text-emerald-800 shadow-2xs border border-emerald-200/80'
                    : theme === 'Attractive'
                    ? 'bg-white text-indigo-800 shadow-2xs border border-indigo-200/80'
                    : theme === 'Day'
                    ? 'bg-white text-stone-900 shadow-2xs border border-stone-200/90'
                    : 'bg-white text-slate-900 shadow-2xs border border-slate-200/80'
                  : theme === 'Night'
                  ? 'text-slate-400 hover:text-slate-200'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {t}
            </button>
          ))}
        </div>
      </header>

      {/* Notification Center */}
      <div className="no-print">
        <NotificationCenter
          currentUser={currentUser}
          currentStaff={staff.find(s => s.id === loggedInStaffId)}
          currentWard={ward}
          exchangeRequests={exchangeRequests}
          notifications={notifications}
          cloudSwapInbox={cloudSwapInbox}
          theme={theme}
          onPeerRespond={handlePeerRespondExchange}
          onWsRespond={handleWsRespondExchange}
          onMarkNotificationRead={handleMarkNotificationRead}
          onClearNotifications={handleClearNotifications}
          onOpenApprovals={
            isCurrentUserAdmin
              ? () => {
                  setActiveTab('Users');
                  setTimeout(() => {
                    document.getElementById('duty-requests-section')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                  }, 80);
                }
              : undefined
          }
        />
      </div>

      {/* Navigation Bar */}
      <nav className="flex justify-center mb-5 sm:mb-6 no-print">
        <div
          className={`p-1.5 rounded-2xl border ${
            visibleTabs.length > 4
              ? 'grid grid-cols-2 sm:grid-cols-4 xl:flex xl:flex-nowrap'
              : 'grid grid-cols-2 sm:flex sm:flex-nowrap'
          } gap-1.5 w-full xl:w-5/6 mx-auto transition-colors duration-300 ${
            theme === 'Night'
              ? 'bg-[#18202c] border-slate-700/80 shadow-md'
              : theme === 'Day'
              ? 'bg-stone-100/90 border-stone-200/90 shadow-2xs'
              : theme === 'Colorful'
              ? 'bg-emerald-50/70 border-emerald-200/70 shadow-2xs'
              : theme === 'Attractive'
              ? 'bg-indigo-50/50 border-indigo-200/60 shadow-2xs'
              : 'bg-slate-100/90 border-slate-200/90 shadow-2xs'
          }`}
        >
          {visibleTabs.map(tab => {
            const isActive = activeTab === tab.id;

            const activeClass =
              theme === 'Night'
                ? 'bg-[#253348] text-sky-100 border-sky-400/30 shadow-xs'
                : theme === 'Colorful'
                ? 'bg-emerald-700 text-white border-emerald-700 shadow-xs'
                : theme === 'Attractive'
                ? 'bg-indigo-700 text-white border-indigo-700 shadow-xs'
                : theme === 'Day'
                ? 'bg-stone-800 text-stone-50 border-stone-800 shadow-xs'
                : 'bg-slate-800 text-white border-slate-800 shadow-xs';

            const inactiveClass =
              theme === 'Night'
                ? 'bg-transparent hover:bg-slate-800/80 text-slate-300 hover:text-slate-100 border-transparent'
                : theme === 'Day'
                ? 'bg-transparent hover:bg-white/80 text-stone-700 hover:text-stone-900 border-transparent'
                : 'bg-transparent hover:bg-white/85 text-slate-600 hover:text-slate-900 border-transparent';

            const iconColor = isActive
              ? theme === 'Night'
                ? 'text-sky-300'
                : 'text-white'
              : theme === 'Night'
              ? 'text-slate-400'
              : 'text-slate-500';

            return (
              <button
                key={tab.id}
                onClick={() => setActiveTab(tab.id as TabType)}
                className={`xl:flex-1 flex items-center justify-center gap-1.5 sm:gap-2 min-h-[42px] py-2 px-2.5 sm:px-3.5 rounded-xl transition-all duration-150 text-xs sm:text-[13px] font-semibold border cursor-pointer whitespace-nowrap min-w-0 ${
                  isActive ? activeClass : inactiveClass
                }`}
              >
                <span className={`shrink-0 ${iconColor}`}>
                  {tab.icon}
                </span>
                <span className="truncate">{tab.label}</span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* Main Container */}
      <main
        className={`min-h-[600px] w-full mx-auto transition-all duration-700 ${containerClasses[theme]} print:bg-transparent print:shadow-none print:border-none print:p-0 print:min-h-0`}
      >
        {renderTabContent()}
      </main>


    </div>
  );
};

export default App;
