import React, { useState, useEffect, useMemo } from 'react';
import {
  TabType,
  StaffMember,
  RosterConfig,
  Assignment,
  ShiftType,
  ThemeType,
  WardInfo,
  UserAccount,
  UserRole,
  NurseDesignation,
  WardCategory,
  DutyExchangeRequest,
  AppNotification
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
  Crown
} from 'lucide-react';
import StaffManager from './components/StaffManager';
import RulesManager from './components/RulesManager';
import Generator from './components/Generator';
import CalendarView from './components/CalendarView';
import OnCallPrintView from './components/OnCallPrintView';
import StaffPortal from './components/StaffPortal';
import { WardSettings } from './components/WardSettings';
import { NotificationCenter } from './components/NotificationCenter';
import { Access, Controls } from './components/CloudControls';
import { logout } from './lib/cloudClient';
import {
  createExchangeRequestHelper,
  handlePeerResponseHelper,
  handleWsResponseHelper
} from './lib/exchangeService';
import { INITIAL_WARD } from './lib/initialHospitalData';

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
  const [config, setConfig] = useState<RosterConfig>(
    () =>
      initial?.data?.config ?? {
        ...INITIAL_CONFIG,
        month: MONTHS[new Date().getMonth()],
        year: new Date().getFullYear(),
        holidays: [],
        nextMonthDeployDate: ''
      }
  );
  const [assignments, setAssignments] = useState<Assignment[]>(initial?.data?.assignments ?? []);
  const [theme, setTheme] = useState<ThemeType>('Professional');
  const [loggedInStaffId, setLoggedInStaffId] = useState<string | null>(() => currentUser?.staffMemberId || null);

  // Duty Exchange & Notification State
  const [exchangeRequests, setExchangeRequests] = useState<DutyExchangeRequest[]>([]);
  const [notifications, setNotifications] = useState<AppNotification[]>([]);

  // Keep config synced with single ward info
  useEffect(() => {
    setConfig(prev => ({
      ...prev,
      wardName: ward.code || ward.name,
      wardId: ward.id
    }));
  }, [ward]);

  // Ensure view is scrolled to top on tab change or user login
  useEffect(() => {
    window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
  }, [activeTab, currentUser?.id]);

 const handleLogout=logout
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

  const escapeCsvCell = (value: unknown): string => {
    const str = value === null || value === undefined ? '' : String(value);
    if (/[",\r\n]/.test(str)) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };

  const parseCsvRows = (csvText: string): string[][] => {
    const text = csvText.replace(/^\uFEFF/, '');
    const rows: string[][] = [];
    let currentRow: string[] = [];
    let currentCell = '';
    let inQuotes = false;

    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (inQuotes) {
        if (ch === '"') {
          if (text[i + 1] === '"') {
            currentCell += '"';
            i++;
          } else {
            inQuotes = false;
          }
        } else {
          currentCell += ch;
        }
      } else {
        if (ch === '"') {
          inQuotes = true;
        } else if (ch === ',') {
          currentRow.push(currentCell);
          currentCell = '';
        } else if (ch === '\r') {
          if (text[i + 1] === '\n') i++;
          currentRow.push(currentCell);
          if (currentRow.some(cell => cell.trim() !== '')) rows.push(currentRow);
          currentRow = [];
          currentCell = '';
        } else if (ch === '\n') {
          currentRow.push(currentCell);
          if (currentRow.some(cell => cell.trim() !== '')) rows.push(currentRow);
          currentRow = [];
          currentCell = '';
        } else {
          currentCell += ch;
        }
      }
    }
    currentRow.push(currentCell);
    if (currentRow.some(cell => cell.trim() !== '')) rows.push(currentRow);
    return rows;
  };

  const handleExportStaff = () => {
    const headers = [
      'id',
      'name',
      'jobTitle',
      'email',
      'phone',
      'licenseNumber',
      'licenseExpiry',
      'joinDate',
      'role',
      'nurseDesignation',
      'category',
      'wardId',
      'isSenior',
      'isMale',
      'hasCaringHours',
      'maxMorning',
      'maxEvening',
      'maxNight',
      'maxOff',
      'isWardSupervisor',
      'isHa',
      'isAuthorizedDutyApprover',
      'isCounterPart',
      'counterPartOf',
      'counterPartStart',
      'counterPartEnd',
      'isInactive',
      'cnsId',
      'cnsName',
      'headNurseId',
      'headNurseName',
      'supervisorId',
      'supervisorName',
      'licenseCardUrl',
      'photoUrl'
    ];
    const rows = staff.map(s => {
      const linkedUser = users.find(
        u =>
          (u.staffMemberId && u.staffMemberId.toLowerCase() === s.id.toLowerCase()) ||
          (s.email && u.email && u.email.trim().toLowerCase() === s.email.trim().toLowerCase())
      );
      const licenseNumber = s.licenseNumber || linkedUser?.licenseNumber || '';
      const licenseExpiry = s.licenseExpiry || linkedUser?.licenseExpiry || '';
      const licenseCardUrl = s.licenseCardUrl || linkedUser?.licenseCardUrl || '';

      return [
        s.id,
        s.name,
        s.jobTitle || linkedUser?.jobTitle || '',
        s.email || linkedUser?.email || '',
        s.phone || linkedUser?.phone || '',
        licenseNumber,
        licenseExpiry,
        s.joinDate || linkedUser?.joinDate || '',
        s.role || linkedUser?.role || '',
        s.nurseDesignation || linkedUser?.nurseDesignation || '',
        s.category || linkedUser?.category || '',
        s.wardId || ward.id,
        s.isSenior ? 'true' : 'false',
        s.isMale ? 'true' : 'false',
        s.hasCaringHours ? 'true' : 'false',
        s.maxMorning ?? 0,
        s.maxEvening ?? 0,
        s.maxNight ?? 0,
        s.maxOff ?? 10,
        s.isWardSupervisor ? 'true' : 'false',
        s.isHa ? 'true' : 'false',
        s.isAuthorizedDutyApprover ? 'true' : 'false',
        s.isCounterPart ? 'true' : 'false',
        s.counterPartOf || '',
        s.counterPartStart || '',
        s.counterPartEnd || '',
        s.isInactive ? 'true' : 'false',
        s.cnsId || '',
        s.cnsName || '',
        s.headNurseId || '',
        s.headNurseName || '',
        s.supervisorId || '',
        s.supervisorName || '',
        licenseCardUrl,
        s.photoUrl || linkedUser?.photoUrl || ''
      ];
    });
    const csvContent = '\uFEFF' + [headers, ...rows].map(row => row.map(escapeCsvCell).join(',')).join('\n');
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
    const rows = parseCsvRows(csvData);
    if (rows.length < 2) return;
    const normalizeHeader = (h: string) => h.trim().toLowerCase().replace(/[^a-z0-9]/g, '');
    const headerCols = rows[0].map(normalizeHeader);
    const hasHeader = headerCols.includes('id') && headerCols.includes('name');

    const importedStaff: StaffMember[] = [];
    const parseBool = (val: string) => {
      const s = (val || '').trim().toLowerCase();
      return s === 'true' || s === '1' || s === 'yes';
    };
    const parseNum = (val: string, fallback: number) => {
      const n = parseInt((val || '').trim(), 10);
      return Number.isNaN(n) ? fallback : n;
    };
    const normalizeDateValue = (val: string): string => {
      const trimmed = (val || '').trim();
      if (!trimmed) return '';
      // Already YYYY-MM-DD or YYYY/MM/DD
      const isoMatch = trimmed.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/);
      if (isoMatch) {
        return `${isoMatch[1]}-${isoMatch[2].padStart(2, '0')}-${isoMatch[3].padStart(2, '0')}`;
      }
      // DD/MM/YYYY or DD / MM / YYYY or DD-MM-YYYY
      const dmyMatch = trimmed.match(/^(\d{1,2})\s*[-/]\s*(\d{1,2})\s*[-/]\s*(\d{4})$/);
      if (dmyMatch) {
        const p1 = parseInt(dmyMatch[1], 10);
        const p2 = parseInt(dmyMatch[2], 10);
        // If second part > 12, treat as MM/DD/YYYY; otherwise DD/MM/YYYY
        const day = p2 > 12 ? p2 : p1;
        const month = p2 > 12 ? p1 : p2;
        return `${dmyMatch[3]}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
      }
      return trimmed;
    };

    const getCol = (parts: string[], ...names: string[]): string => {
      for (const n of names) {
        const idx = headerCols.indexOf(normalizeHeader(n));
        if (idx !== -1 && idx < parts.length) {
          return parts[idx] ?? '';
        }
      }
      return '';
    };

    for (let i = 1; i < rows.length; i++) {
      const parts = rows[i];
      if (parts.length < 2) continue;

      if (hasHeader) {
        const id = getCol(parts, 'id', 'staffid').trim();
        const name = getCol(parts, 'name', 'fullname', 'staffname').trim();
        if (!id && !name) continue;

        const email = getCol(parts, 'email', 'emailaddress').trim();
        const phone = getCol(parts, 'phone', 'phonenumber', 'contact', 'mobile').trim();
        const jobTitle = getCol(parts, 'jobtitle', 'title', 'position').trim();
        const role = getCol(parts, 'role').trim();
        const nurseDesignation = getCol(parts, 'nursedesignation', 'designation').trim();
        const category = getCol(parts, 'category', 'division').trim();
        const wardId = getCol(parts, 'wardid').trim() || ward.id;
        const joinDate = normalizeDateValue(getCol(parts, 'joindate', 'dateofjoining'));
        const licenseNumber = getCol(
          parts,
          'licensenumber',
          'licencenumber',
          'licenseno',
          'licenceno',
          'license',
          'licence'
        ).trim();
        const licenseExpiry = normalizeDateValue(
          getCol(
            parts,
            'licenseexpiry',
            'licenceexpiry',
            'licenseexpirydate',
            'licenceexpirydate',
            'expirydate',
            'expiry'
          )
        );
        const licenseCardUrl = getCol(parts, 'licensecardurl', 'licencecardurl').trim();
        const photoUrl = getCol(parts, 'photourl').trim();
        const counterPartOf = getCol(parts, 'counterpartof').trim();
        const counterPartStart = normalizeDateValue(getCol(parts, 'counterpartstart'));
        const counterPartEnd = normalizeDateValue(getCol(parts, 'counterpartend'));
        const cnsId = getCol(parts, 'cnsid').trim();
        const cnsName = getCol(parts, 'cnsname').trim();
        const headNurseId = getCol(parts, 'headnurseid').trim();
        const headNurseName = getCol(parts, 'headnursename').trim();
        const supervisorId = getCol(parts, 'supervisorid').trim();
        const supervisorName = getCol(parts, 'supervisorname').trim();

        importedStaff.push({
          id,
          name,
          email: email || '',
          phone,
          jobTitle: jobTitle || undefined,
          role: (role || undefined) as UserRole | undefined,
          nurseDesignation: (nurseDesignation || undefined) as NurseDesignation | undefined,
          category: (category || undefined) as WardCategory | undefined,
          wardId,
          joinDate: joinDate || undefined,
          licenseNumber: licenseNumber || undefined,
          licenseExpiry: licenseExpiry || undefined,
          licenseCardUrl: licenseCardUrl || undefined,
          photoUrl: photoUrl || undefined,
          isSenior: parseBool(getCol(parts, 'issenior', 'senior')),
          isMale: parseBool(getCol(parts, 'ismale', 'male')),
          hasCaringHours: parseBool(getCol(parts, 'hascaringhours', 'caringhours')),
          maxMorning: parseNum(getCol(parts, 'maxmorning'), 0),
          maxEvening: parseNum(getCol(parts, 'maxevening'), 0),
          maxNight: parseNum(getCol(parts, 'maxnight'), 0),
          maxOff: parseNum(getCol(parts, 'maxoff'), 10),
          isWardSupervisor: parseBool(getCol(parts, 'iswardsupervisor')),
          isHa: parseBool(getCol(parts, 'isha', 'ismsa')),
          isAuthorizedDutyApprover: parseBool(getCol(parts, 'isauthorizeddutyapprover')),
          isCounterPart: parseBool(getCol(parts, 'iscounterpart')),
          counterPartOf: counterPartOf || undefined,
          counterPartStart: counterPartStart || undefined,
          counterPartEnd: counterPartEnd || undefined,
          isInactive: parseBool(getCol(parts, 'isinactive', 'inactive')),
          cnsId: cnsId || undefined,
          cnsName: cnsName || undefined,
          headNurseId: headNurseId || undefined,
          headNurseName: headNurseName || undefined,
          supervisorId: supervisorId || undefined,
          supervisorName: supervisorName || undefined
        });
      } else {
        if (parts.length < 7) continue;
        let id = '',
          name = '',
          email = '',
          jobTitle = '',
          joinDate = '',
          isSenior = 'false',
          isMale = 'false',
          hasCaringHours = 'false';
        let maxMorning = '0',
          maxEvening = '0',
          maxNight = '0',
          maxOff = '10',
          phone = '',
          isWardSupervisor = 'false';

        if (parts.length >= 14) {
          [id, name, email, jobTitle, joinDate, isSenior, isMale, hasCaringHours, maxMorning, maxEvening, maxNight, maxOff, phone, isWardSupervisor] = parts;
        } else if (parts.length >= 13) {
          [id, name, email, jobTitle, isSenior, isMale, hasCaringHours, maxMorning, maxEvening, maxNight, maxOff, phone, isWardSupervisor] = parts;
        } else if (parts.length >= 12) {
          [id, name, email, isSenior, isMale, hasCaringHours, maxMorning, maxEvening, maxNight, maxOff, phone, isWardSupervisor] = parts;
        } else {
          [id, name, isSenior, isMale, maxMorning, maxEvening, maxNight, phone, isWardSupervisor] = parts;
        }

        importedStaff.push({
          id: id.trim(),
          name: name.trim(),
          email: email.trim(),
          jobTitle: jobTitle.trim() || undefined,
          joinDate: joinDate.trim() || undefined,
          isSenior: parseBool(isSenior),
          isMale: parseBool(isMale),
          hasCaringHours: parseBool(hasCaringHours),
          maxMorning: parseNum(maxMorning, 0),
          maxEvening: parseNum(maxEvening, 0),
          maxNight: parseNum(maxNight, 0),
          maxOff: parseNum(maxOff, 10),
          phone: phone ? phone.trim() : '',
          isWardSupervisor: parseBool(isWardSupervisor),
          wardId: ward.id
        });
      }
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
      const row = [member.id, member.name.replace(/,/g, '')];
      for (let day = 1; day <= daysInMonth; day++) {
        const dateStr = `${config.year}-${(monthIdx + 1).toString().padStart(2, '0')}-${day.toString().padStart(2, '0')}`;
        const assignment = resolvedAssignments.find(a => a.staffId === member.id && a.date === dateStr);
        row.push(assignment ? assignment.shift : ShiftType.None);
      }
      return row;
    });
    const csvContent = [headers, ...rows].map(e => e.join(',')).join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.setAttribute('download', `duty_roster_${ward.code.replace(/\s+/g, '_')}_${config.month}_${config.year}.csv`);
    link.click();
  };

  const handleImportAssignments = (csvData: string) => {
    if (!hasFullWardAuthority) return;
    const lines = csvData.split(/\r?\n/).filter(line => line.trim().length > 0);
    if (lines.length < 2) return;
    const header = lines[0].split(',');
    const imported: Assignment[] = [];
    const monthIdx = MONTHS.indexOf(config.month);
    for (let i = 1; i < lines.length; i++) {
      const parts = lines[i].split(',');
      const staffId = parts[0].trim();
      if (!staffId) continue;
      for (let colIdx = 2; colIdx < header.length; colIdx++) {
        const dayNum = parseInt(header[colIdx]);
        if (isNaN(dayNum)) continue;
        const shift = parts[colIdx]?.trim() as ShiftType;
        if (shift && shift !== ShiftType.None) {
          const dateStr = `${config.year}-${(monthIdx + 1).toString().padStart(2, '0')}-${dayNum.toString().padStart(2, '0')}`;
          imported.push({ staffId, date: dateStr, shift, wardId: ward.id });
        }
      }
    }
    if (imported.length > 0) {
      const prefix=config.year+'-'+String(monthIdx+1).padStart(2,'0')+'-'
      setAssignments(prev=>[...prev.filter(a=>!a.date.startsWith(prefix)),...imported]);
    }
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

    // Head Nurse (HN) is strictly restricted to: Ward Manpower (with NS management), Table Grid, and On-Call List
    if (isCurrentUserHeadNurse && !['Wards', 'Calendar', 'OnCall'].includes(activeTab)) {
      return (
        <div className="max-w-xl mx-auto my-12 p-8 bg-white rounded-3xl border border-amber-200 shadow-xl text-center space-y-4">
          <div className="w-16 h-16 bg-amber-100 text-amber-700 rounded-full flex items-center justify-center mx-auto">
            <Eye size={32} />
          </div>
          <h3 className="text-xl font-black text-slate-900">Head Nurse Oversight Access</h3>
          <p className="text-xs text-slate-600 leading-relaxed">
            Your <strong>Head Nurse (HN)</strong> account for <strong>{ward.name}</strong> provides access to{' '}
            <strong>Ward Manpower &amp; NS Management</strong>, the <strong>Table Grid</strong>, and the <strong>On-Call List</strong>.
            Editing staff records, shift rules, or generating rosters is restricted to the <strong>Nurse Supervisor (NS)</strong> or <strong>System Admin</strong>.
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
            You are currently signed in as a <strong>Staff Member ({currentUser.name})</strong>. Managing staff, shift constraints, ward settings, or generating AI rosters requires <strong>Nurse Supervisor (NS)</strong> or <strong>System Admin</strong> access.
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
        return <Access account={currentUser} />;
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
          />
        );
      default:
        return null;
    }
  };

  const themeClasses = {
    Professional: 'bg-gray-50 text-gray-900',
    Colorful: 'bg-emerald-50 text-gray-900',
    Attractive: 'bg-indigo-50/30 text-indigo-950',
    Day: 'bg-yellow-50 text-amber-900',
    Night: 'bg-[#0b0e14] text-slate-200'
  };

  const containerClasses = {
    Professional: 'bg-white rounded-xl shadow-lg border border-gray-100 p-2 sm:p-6',
    Colorful: 'bg-white rounded-2xl shadow-xl border-2 border-emerald-100 p-2 sm:p-6',
    Attractive: 'bg-white/80 backdrop-blur-md rounded-[2.5rem] shadow-2xl border border-white p-2 sm:p-8',
    Day: 'bg-white rounded-3xl shadow-xl border-4 border-amber-100 p-2 sm:p-6',
    Night: 'bg-[#161b22] rounded-xl shadow-2xl border border-slate-700/50 p-2 sm:p-6'
  };

  // Single-ward role navigation tabs
  let visibleTabs: { id: TabType; icon: React.ReactNode; label: string }[] = [];
  if (isCurrentUserAdmin) {
    visibleTabs = [
      { id: 'Users', icon: <Crown size={18} />, label: 'User Control' },
      { id: 'Calendar', icon: <Table2 size={18} />, label: 'Roster Schedule' },
      { id: 'Generate', icon: <Sparkles size={18} />, label: 'AI Generator' },
      { id: 'Staff', icon: <ICONS.Users size={18} />, label: 'Staff Directory' },
      { id: 'Rules', icon: <ICONS.Settings size={18} />, label: 'Shift Rules' },
      { id: 'Wards', icon: <Building2 size={18} />, label: 'Ward Settings' }
    ];
  } else if (isCurrentUserNurseSupervisor) {
    visibleTabs = [
      { id: 'Calendar', icon: <Table2 size={18} />, label: 'Roster Schedule' },
      { id: 'Generate', icon: <Sparkles size={18} />, label: 'AI Generator' },
      { id: 'Staff', icon: <ICONS.Users size={18} />, label: 'Staff Directory' },
      { id: 'Rules', icon: <ICONS.Settings size={18} />, label: 'Shift Rules' },
      { id: 'Wards', icon: <Building2 size={18} />, label: 'Ward Settings' }
    ];
  } else if (isCurrentUserHeadNurse) {
    visibleTabs = [
      { id: 'Wards', icon: <Users size={18} />, label: 'Ward Manpower' },
      { id: 'Calendar', icon: <Table2 size={18} />, label: 'Table Grid' },
      { id: 'OnCall', icon: <PhoneCall size={18} />, label: 'On-Call List' }
    ];
  } else {
    visibleTabs = [
      { id: 'StaffPortal', icon: <UserCheck size={18} />, label: 'My Duty Card & Swaps' },
      { id: 'Calendar', icon: <Table2 size={18} />, label: 'Ward Duty Roster' }
    ];
  }

  return (
    <div
      className={`w-full min-h-screen max-w-[100vw] mx-auto px-2 sm:px-4 py-8 overflow-x-hidden transition-all duration-500 print:bg-white print:text-black print:p-0 print:m-0 print:min-h-0 ${themeClasses[theme]}`}
    >
      <Controls data={{ staff, config, assignments, ward, users }} revision={initial?.revision ?? 0} shifts={resolvedAssignments} restore={setStaff} />
      {/* Header */}
      <header className="flex flex-col items-center mb-8 no-print gap-4">
        <div className="text-center">
          <h1
            className={`text-4xl font-black mb-1 tracking-tight transition-all duration-500 ${
              theme === 'Attractive'
                ? 'bg-clip-text text-transparent bg-gradient-to-r from-indigo-600 to-fuchsia-600'
                : theme === 'Night'
                ? 'text-white'
                : theme === 'Day'
                ? 'text-amber-600'
                : ''
            }`}
          >
            AI Staff Roster Manager
          </h1>
          <p className={`${theme === 'Night' ? 'text-slate-400' : 'text-gray-500'} font-medium flex flex-wrap items-center justify-center gap-2`}>
            <span className="px-2.5 py-0.5 bg-indigo-100 text-indigo-800 rounded-md text-xs font-mono font-black">
              {ward.wardNumber ? `Ward ${ward.wardNumber}` : ward.code}
            </span>
            <span>{ward.name} — Duty Scheduling &amp; Shift Control</span>
          </p>
        </div>

        {/* User Role & Session Header Bar */}
        <div className="flex flex-wrap items-center justify-center gap-3 bg-white/95 dark:bg-slate-800/95 backdrop-blur-md px-5 py-2.5 rounded-2xl shadow-md border border-slate-200/80 dark:border-slate-700">
          <div className="flex items-center gap-2">
            {isCurrentUserAdmin ? (
              <span className="px-3 py-1 bg-violet-700 text-white rounded-xl text-xs font-black uppercase tracking-wider flex items-center gap-1.5 shadow-sm">
                <Crown size={14} />
                System Admin
              </span>
            ) : isCurrentUserNurseSupervisor ? (
              <span className="px-3 py-1 bg-cyan-600 text-white rounded-xl text-xs font-black uppercase tracking-wider flex items-center gap-1.5 shadow-sm">
                <Activity size={14} />
                Nurse Supervisor (NS)
              </span>
            ) : isCurrentUserHeadNurse ? (
              <span className="px-3 py-1 bg-amber-600 text-white rounded-xl text-xs font-black uppercase tracking-wider flex items-center gap-1.5 shadow-sm">
                <ShieldCheck size={14} />
                Head Nurse (HN)
              </span>
            ) : (
              <span className="px-3 py-1 bg-emerald-700 text-white rounded-xl text-xs font-black uppercase tracking-wider flex items-center gap-1.5 shadow-sm">
                <UserCheck size={14} />
                {currentUser.nurseDesignation === 'MSA' || currentUser.nurseDesignation === 'HA'
                  ? 'Medical Service Aid (MSA)'
                  : 'Staff Nurse (SN)'}
              </span>
            )}

            <div className="text-xs font-extrabold text-slate-800 dark:text-slate-100 flex items-center gap-1">
              <span>{currentUser.name}</span>
              <span className="text-[10px] font-mono text-slate-400 font-normal">({currentUser.email})</span>
            </div>
          </div>

          <div className="h-4 w-[1px] bg-slate-200 dark:bg-slate-700 hidden sm:block" />


          {/* Log Out Button */}
          <button
            onClick={handleLogout}
            className="px-3.5 py-1.5 bg-rose-50 hover:bg-rose-100 text-rose-700 rounded-xl text-xs font-black transition flex items-center gap-1.5 border border-rose-200 uppercase tracking-wider cursor-pointer"
            title="Log out and return to sign-in page"
          >
            <LogOut size={14} />
            Log Out
          </button>
        </div>

        {/* Theme Selector */}
        <div
          className={`flex p-1 rounded-full items-center gap-1 border transition-colors duration-500 ${
            theme === 'Night' ? 'bg-slate-800 border-slate-700' : 'bg-gray-200/50 border-gray-200'
          }`}
        >
          <div className="px-3 py-1 text-[10px] font-black uppercase text-gray-400">Theme:</div>
          {(['Professional', 'Colorful', 'Attractive', 'Day', 'Night'] as ThemeType[]).map(t => (
            <button
              key={t}
              onClick={() => setTheme(t)}
              className={`px-4 py-1.5 rounded-full text-xs font-bold transition-all cursor-pointer ${
                theme === t
                  ? theme === 'Night'
                    ? 'bg-slate-700 text-cyan-400 shadow-sm'
                    : 'bg-white text-blue-600 shadow-sm'
                  : theme === 'Night'
                  ? 'text-slate-500 hover:text-slate-300'
                  : 'text-gray-500 hover:text-gray-700'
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
          onPeerRespond={handlePeerRespondExchange}
          onWsRespond={handleWsRespondExchange}
          onMarkNotificationRead={handleMarkNotificationRead}
          onClearNotifications={handleClearNotifications}
        />
      </div>

      {/* Navigation Bar */}
      <nav className="flex justify-center mb-8 no-print">
        <div className="p-2 bg-slate-900/95 backdrop-blur-md rounded-3xl border border-slate-800/90 shadow-2xl flex flex-wrap sm:flex-nowrap gap-2 w-full xl:w-5/6 mx-auto transition-all duration-500">
          {visibleTabs.map(tab => {
            const isActive = activeTab === tab.id;

            let activeClass =
              'bg-gradient-to-r from-indigo-600 via-indigo-500 to-violet-600 text-white shadow-lg shadow-indigo-600/30 border-indigo-400/40';
            let inactiveClass =
              'bg-slate-800/80 hover:bg-slate-700/90 text-slate-300 hover:text-white border-slate-700/60';
            let iconColor = isActive ? 'text-white' : 'text-slate-400';

            if (tab.id === 'StaffPortal') {
              activeClass = 'bg-gradient-to-r from-indigo-600 via-indigo-500 to-violet-600 text-white shadow-lg shadow-indigo-600/30 border-indigo-300/40';
              inactiveClass = 'bg-indigo-950/70 hover:bg-indigo-900/90 text-indigo-200 hover:text-white border-indigo-800/60 shadow-xs';
              iconColor = isActive ? 'text-white' : 'text-indigo-400';
            } else if (tab.id === 'Calendar') {
              activeClass = 'bg-gradient-to-r from-blue-600 via-indigo-600 to-purple-600 text-white shadow-lg shadow-blue-600/30 border-blue-300/40';
              inactiveClass = 'bg-slate-800/90 hover:bg-slate-700/90 text-slate-200 hover:text-white border-slate-700/60 shadow-xs';
              iconColor = isActive ? 'text-white' : 'text-blue-400';
            } else if (tab.id === 'Wards') {
              activeClass = 'bg-gradient-to-r from-blue-600 via-indigo-600 to-cyan-600 text-white shadow-lg shadow-blue-600/30 border-blue-300/40';
              inactiveClass = 'bg-blue-950/70 hover:bg-blue-900/90 text-blue-200 hover:text-white border-blue-800/60 shadow-xs';
              iconColor = isActive ? 'text-white' : 'text-blue-400';
            } else if (tab.id === 'Staff') {
              activeClass = 'bg-gradient-to-r from-emerald-600 to-teal-600 text-white shadow-lg shadow-emerald-600/30 border-emerald-300/40';
              inactiveClass = 'bg-emerald-950/70 hover:bg-emerald-900/90 text-emerald-200 hover:text-white border-emerald-800/60 shadow-xs';
              iconColor = isActive ? 'text-white' : 'text-emerald-400';
            } else if (tab.id === 'Rules') {
              activeClass = 'bg-gradient-to-r from-amber-600 to-orange-600 text-white shadow-lg shadow-amber-600/30 border-amber-300/40';
              inactiveClass = 'bg-amber-950/70 hover:bg-amber-900/90 text-amber-200 hover:text-white border-amber-800/60 shadow-xs';
              iconColor = isActive ? 'text-white' : 'text-amber-400';
            } else if (tab.id === 'Generate') {
              activeClass = 'bg-gradient-to-r from-teal-500 via-cyan-600 to-blue-600 text-white shadow-lg shadow-cyan-600/30 border-cyan-300/40';
              inactiveClass = 'bg-teal-950/70 hover:bg-teal-900/90 text-teal-200 hover:text-white border-teal-800/60 shadow-xs';
              iconColor = isActive ? 'text-white' : 'text-teal-400';
            } else if (tab.id === 'OnCall') {
              activeClass = 'bg-gradient-to-r from-emerald-600 via-teal-600 to-cyan-600 text-white shadow-lg shadow-emerald-600/30 border-emerald-300/40';
              inactiveClass = 'bg-emerald-950/70 hover:bg-emerald-900/90 text-emerald-200 hover:text-white border-emerald-800/60 shadow-xs';
              iconColor = isActive ? 'text-white' : 'text-emerald-400';
            } else if (tab.id === 'Users') {
              activeClass = 'bg-gradient-to-r from-violet-600 via-purple-600 to-indigo-600 text-white shadow-lg shadow-violet-600/30 border-violet-300/40';
              inactiveClass = 'bg-violet-950/70 hover:bg-violet-900/90 text-violet-200 hover:text-white border-violet-800/60 shadow-xs';
              iconColor = isActive ? 'text-white' : 'text-violet-400';
            }

            return (
              <button
                key={tab.id}
                onClick={() => setActiveTab(tab.id as TabType)}
                className={`flex-1 flex items-center justify-center gap-2 py-3 px-3 sm:px-5 rounded-2xl transition-all duration-200 text-xs sm:text-sm font-black uppercase tracking-wider border active:scale-98 cursor-pointer ${
                  isActive ? activeClass : inactiveClass
                }`}
              >
                <span className={`shrink-0 transition-transform duration-200 ${isActive ? 'scale-110' : ''} ${iconColor}`}>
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
