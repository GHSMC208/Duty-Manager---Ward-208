import React, { useState, useMemo, useEffect } from 'react';
import { WardInfo, UserAccount, StaffMember, UserRole } from '../types';
import {
  Building2,
  Users,
  ShieldCheck,
  Activity,
  UserPlus,
  Edit3,
  Trash2,
  Save,
  CheckCircle2,
  Printer,
  Mail,
  Phone,
  Award,
  X,
  Calendar,
  UserCheck,
  Briefcase,
  PhoneCall,
  Eye,
  Search,
  Table2,
  RefreshCw,
  ArrowRight
} from 'lucide-react';
import { ManpowerSummaryPrintModal } from './ManpowerSummaryPrintModal';

interface WardSettingsProps {
  ward: WardInfo;
  users: UserAccount[];
  staff: StaffMember[];
  currentUserRole: UserRole;
  currentUser: UserAccount;
  onUpdateWard: (updates: Partial<WardInfo>) => void;
  onCreateUser: (user: Omit<UserAccount, 'id'>) => void;
  onUpdateUser: (id: string, updates: Partial<UserAccount>) => void;
  onDeleteUser: (id: string) => void;
  onReplaceNurseSupervisor: (oldNsId: string, replacement: Omit<UserAccount, 'id'>) => void;
  onNavigateToCalendar?: () => void;
  onNavigateToStaff?: () => void;
  onNavigateToOnCall?: () => void;
}

export const WardSettings: React.FC<WardSettingsProps> = ({
  ward,
  users,
  staff,
  currentUserRole,
  currentUser,
  onUpdateWard,
  onCreateUser,
  onUpdateUser,
  onDeleteUser,
  onReplaceNurseSupervisor,
  onNavigateToCalendar,
  onNavigateToStaff,
  onNavigateToOnCall
}) => {
  // Ward Profile Form State
  const [wardName, setWardName] = useState(ward.name);
  const [wardNumber, setWardNumber] = useState(ward.wardNumber || '208');
  const [wardCode, setWardCode] = useState(ward.code);
  const [wardDesc, setWardDesc] = useState(ward.description || '');
  const [feedback, setFeedback] = useState<string | null>(null);
  const [showPrintModal, setShowPrintModal] = useState(false);
  const [manpowerSearch, setManpowerSearch] = useState('');
  const [manpowerFilter, setManpowerFilter] = useState<'all' | 'nurses' | 'msa' | 'ws'>('all');
  const [confirmDeleteUserId, setConfirmDeleteUserId] = useState<string | null>(null);

  // Replace Nurse Supervisor Modal State
  const [replacingNs, setReplacingNs] = useState<UserAccount | null>(null);
  const [selectedPromoteStaffId, setSelectedPromoteStaffId] = useState<string>('');
  const [replaceName, setReplaceName] = useState('');
  const [replaceEmail, setReplaceEmail] = useState('');
  const [replaceJobTitle, setReplaceJobTitle] = useState('');
  const [replaceLicense, setReplaceLicense] = useState('');
  const [replaceLicenseExpiry, setReplaceLicenseExpiry] = useState('2028-12-31');
  const [replacePhone, setReplacePhone] = useState('');
  const [replacePhotoUrl, setReplacePhotoUrl] = useState<string | undefined>(undefined);

  // Add/Edit Leadership Account Modal
  const [isUserModalOpen, setIsUserModalOpen] = useState(false);
  const [editingUser, setEditingUser] = useState<UserAccount | null>(null);
  const [formName, setFormName] = useState('');
  const [formEmail, setFormEmail] = useState('');
  const [formRole, setFormRole] = useState<'head_nurse' | 'nurse_supervisor'>('nurse_supervisor');
  const [formJobTitle, setFormJobTitle] = useState('');
  const [formLicense, setFormLicense] = useState('');
  const [formLicenseExpiry, setFormLicenseExpiry] = useState('2028-12-31');
  const [formPhone, setFormPhone] = useState('');

  useEffect(() => {
    setWardName(ward.name);
    setWardNumber(ward.wardNumber || '');
    setWardCode(ward.code);
    setWardDesc(ward.description || '');
  }, [ward]);

  const showToast = (msg: string) => {
    setFeedback(msg);
    setTimeout(() => setFeedback(null), 3500);
  };

  const headNurses = useMemo(
    () => users.filter(u => u.role === 'head_nurse' || u.role === 'ward_supervisor' || u.nurseDesignation === 'HN'),
    [users]
  );

  const nurseSupervisors = useMemo(
    () => users.filter(u => u.role === 'nurse_supervisor' || u.nurseDesignation === 'NS'),
    [users]
  );

  const stats = useMemo(() => {
    const isHa = (s: StaffMember) =>
      !!s.isHa || s.name.trim().startsWith('(MSA)') || s.name.trim().startsWith('MSA') || s.name.trim().startsWith('(HA)');
    const isWs = (s: StaffMember) =>
      !!s.isWardSupervisor || s.name.trim().startsWith('(WS)') || s.name.trim().startsWith('WS');

    const total = staff.length;
    const msa = staff.filter(s => !isWs(s) && isHa(s)).length;
    const supervisors = staff.filter(s => isWs(s)).length;
    const nurses = total - msa - supervisors;
    const seniorNurses = staff.filter(s => !isWs(s) && !isHa(s) && s.isSenior).length;
    const authorizedApprovers = staff.filter(s => s.isAuthorizedDutyApprover).length;

    return { total, msa, supervisors, nurses, seniorNurses, authorizedApprovers };
  }, [staff]);

  const isAdmin = currentUserRole === 'admin' || currentUser.role === 'admin';

  const isNurseSupervisor =
    !isAdmin &&
    (currentUserRole === 'nurse_supervisor' ||
      currentUser.nurseDesignation === 'NS' ||
      Boolean(currentUser.jobTitle && currentUser.jobTitle.toLowerCase().includes('nurse supervisor')));

  const isHeadNurse =
    !isAdmin &&
    !isNurseSupervisor &&
    (currentUserRole === 'head_nurse' ||
      currentUserRole === 'ward_supervisor' ||
      currentUser.nurseDesignation === 'HN');

  // Admin & Nurse Supervisor can edit ward profile & leadership; Head Nurse can edit, delete, add, and replace Nurse Supervisors (NS)
  const canManage = isAdmin || isNurseSupervisor;
  const canManageNS = isAdmin || isNurseSupervisor || isHeadNurse;

  const isNsUser = (u: UserAccount) => u.role === 'nurse_supervisor' || u.nurseDesignation === 'NS';

  const promotableStaff = useMemo(() => {
    const isHa = (s: StaffMember) =>
      !!s.isHa || s.name.trim().startsWith('(MSA)') || s.name.trim().startsWith('MSA') || s.name.trim().startsWith('(HA)');
    return staff.filter(s => !isHa(s));
  }, [staff]);

  const filteredManpowerStaff = useMemo(() => {
    const isHa = (s: StaffMember) =>
      !!s.isHa || s.name.trim().startsWith('(MSA)') || s.name.trim().startsWith('MSA') || s.name.trim().startsWith('(HA)');
    const isWs = (s: StaffMember) =>
      !!s.isWardSupervisor || s.name.trim().startsWith('(WS)') || s.name.trim().startsWith('WS');

    const q = manpowerSearch.trim().toLowerCase();
    return staff.filter(s => {
      if (manpowerFilter === 'nurses' && (isHa(s) || isWs(s))) return false;
      if (manpowerFilter === 'msa' && (!isHa(s) || isWs(s))) return false;
      if (manpowerFilter === 'ws' && !isWs(s)) return false;
      if (!q) return true;
      return (
        s.name.toLowerCase().includes(q) ||
        s.id.toLowerCase().includes(q) ||
        (s.jobTitle || '').toLowerCase().includes(q) ||
        (s.licenseNumber || '').toLowerCase().includes(q) ||
        (s.phone || '').toLowerCase().includes(q)
      );
    });
  }, [staff, manpowerSearch, manpowerFilter]);

  const handleSaveWardProfile = (e: React.FormEvent) => {
    e.preventDefault();
    if (!canManage || !wardName.trim()) return;
    const cleanNumber = wardNumber.trim();
    const cleanCode = wardCode.trim().toUpperCase() || (cleanNumber ? `${cleanNumber} CCU` : wardName.trim().slice(0, 6).toUpperCase());
    onUpdateWard({
      name: wardName.trim(),
      wardNumber: cleanNumber || undefined,
      code: cleanCode,
      description: wardDesc.trim()
    });
    showToast(`Ward settings saved for ${wardName.trim()}${cleanNumber ? ` (Ward ${cleanNumber})` : ` (${cleanCode})`}.`);
  };

  const openAddUserModal = (role: 'head_nurse' | 'nurse_supervisor') => {
    if (role === 'head_nurse' && !canManage) return;
    if (role === 'nurse_supervisor' && !canManageNS) return;
    setEditingUser(null);
    setFormName('');
    setFormEmail('');
    setFormRole(isHeadNurse ? 'nurse_supervisor' : role);
    setFormJobTitle(
      role === 'head_nurse' && canManage ? 'Head Nurse (Ward In-Charge)' : `Nurse Supervisor (NS - ${ward.code})`
    );
    setFormLicense(
      role === 'head_nurse' && canManage
        ? `NUR-HN-${Math.floor(1000 + Math.random() * 9000)}`
        : `NUR-NS-${Math.floor(1000 + Math.random() * 9000)}`
    );
    setFormLicenseExpiry('2028-12-31');
    setFormPhone('');
    setIsUserModalOpen(true);
  };

  const openEditUserModal = (user: UserAccount) => {
    if (!canManage && !(canManageNS && isNsUser(user))) return;
    setEditingUser(user);
    setFormName(user.name);
    setFormEmail(user.email);
    setFormRole(user.role === 'head_nurse' || user.nurseDesignation === 'HN' ? 'head_nurse' : 'nurse_supervisor');
    setFormJobTitle(user.jobTitle || '');
    setFormLicense(user.licenseNumber || '');
    setFormLicenseExpiry(user.licenseExpiry || '2028-12-31');
    setFormPhone(user.phone || '');
    setIsUserModalOpen(true);
  };

  const openReplaceNsModal = (ns: UserAccount) => {
    if (!canManageNS || !isNsUser(ns)) return;
    setReplacingNs(ns);
    setSelectedPromoteStaffId('');
    setReplaceName('');
    setReplaceEmail('');
    setReplaceJobTitle(ns.jobTitle || `Nurse Supervisor (NS - ${ward.code})`);
    setReplaceLicense(`NUR-NS-${Math.floor(1000 + Math.random() * 9000)}`);
    setReplaceLicenseExpiry('2028-12-31');
    setReplacePhone('');
    setReplacePhotoUrl(undefined);
  };

  const handleSelectPromoteStaff = (staffId: string) => {
    setSelectedPromoteStaffId(staffId);
    if (!staffId) {
      setReplacePhotoUrl(undefined);
      return;
    }
    const chosen = staff.find(s => s.id === staffId);
    if (!chosen) return;
    setReplaceName(chosen.name.replace(/^\((WS|SN)\)\s*/i, '').trim());
    setReplaceEmail(chosen.email || `${chosen.id.toLowerCase()}@hospitals.gov.bh`);
    setReplaceLicense(chosen.licenseNumber || `NUR-NS-${Math.floor(1000 + Math.random() * 9000)}`);
    setReplaceLicenseExpiry(chosen.licenseExpiry || '2028-12-31');
    setReplacePhone(chosen.phone || '');
    setReplacePhotoUrl(chosen.photoUrl);
  };

  const handleConfirmReplaceNs = (e: React.FormEvent) => {
    e.preventDefault();
    if (!canManageNS || !replacingNs || !replaceName.trim() || !replaceEmail.trim()) return;
    const primaryHn = headNurses[0];
    onReplaceNurseSupervisor(replacingNs.id, {
      name: replaceName.trim(),
      email: replaceEmail.trim().toLowerCase(),
      role: 'nurse_supervisor',
      nurseDesignation: 'NS',
      wardId: ward.id,
      headNurseId: replacingNs.headNurseId || primaryHn?.id,
      headNurseName: replacingNs.headNurseName || primaryHn?.name,
      jobTitle: replaceJobTitle.trim() || `Nurse Supervisor (NS - ${ward.code})`,
      licenseNumber: replaceLicense.trim() || undefined,
      licenseExpiry: replaceLicenseExpiry || undefined,
      phone: replacePhone.trim() || undefined,
      photoUrl: replacePhotoUrl,
      isAuthorizedDutyApprover: true
    });
    showToast(`Replaced ${replacingNs.name} with ${replaceName.trim()} as Nurse Supervisor (NS).`);
    setReplacingNs(null);
  };

  const handleSaveUser = (e: React.FormEvent) => {
    e.preventDefault();
    const effectiveRole = isHeadNurse ? 'nurse_supervisor' : formRole;
    if (effectiveRole === 'head_nurse' && !canManage) return;
    if (effectiveRole === 'nurse_supervisor' && !canManageNS) return;
    if (!formName.trim() || !formEmail.trim()) return;

    const designation = effectiveRole === 'head_nurse' ? 'HN' : 'NS';
    const primaryHn = headNurses[0];

    if (editingUser) {
      if (!canManage && !isNsUser(editingUser)) return;
      onUpdateUser(editingUser.id, {
        name: formName.trim(),
        email: formEmail.trim().toLowerCase(),
        role: effectiveRole,
        nurseDesignation: designation,
        wardId: ward.id,
        jobTitle: formJobTitle.trim() || (effectiveRole === 'head_nurse' ? 'Head Nurse (Ward In-Charge)' : 'Nurse Supervisor (NS)'),
        licenseNumber: formLicense.trim() || undefined,
        licenseExpiry: formLicenseExpiry || undefined,
        phone: formPhone.trim() || undefined,
        isAuthorizedDutyApprover: effectiveRole === 'nurse_supervisor'
      });
      showToast(`Updated ${designation} account for ${formName.trim()}.`);
    } else {
      onCreateUser({
        name: formName.trim(),
        email: formEmail.trim().toLowerCase(),
        role: effectiveRole,
        nurseDesignation: designation,
        wardId: ward.id,
        headNurseId: effectiveRole === 'nurse_supervisor' ? primaryHn?.id : undefined,
        headNurseName: effectiveRole === 'nurse_supervisor' ? primaryHn?.name : undefined,
        jobTitle: formJobTitle.trim() || (effectiveRole === 'head_nurse' ? 'Head Nurse (Ward In-Charge)' : 'Nurse Supervisor (NS)'),
        licenseNumber: formLicense.trim() || undefined,
        licenseExpiry: formLicenseExpiry || undefined,
        phone: formPhone.trim() || undefined,
        isAuthorizedDutyApprover: effectiveRole === 'nurse_supervisor'
      });
      showToast(`Added ${formName.trim()} as ${effectiveRole === 'head_nurse' ? 'Head Nurse' : 'Nurse Supervisor'}.`);
    }

    setIsUserModalOpen(false);
  };

  const handleRemoveUser = (user: UserAccount) => {
    if (!canManage && !(canManageNS && isNsUser(user))) return;
    if (user.id === currentUser.id) {
      showToast('You cannot delete the currently signed-in account.');
      return;
    }
    if (confirmDeleteUserId !== user.id) {
      setConfirmDeleteUserId(user.id);
      return;
    }
    onDeleteUser(user.id);
    setConfirmDeleteUserId(null);
    showToast(`Removed ${user.name}.`);
  };

  return (
    <div className="space-y-6">
      {/* Feedback Banner */}
      {feedback && (
        <div className="p-3.5 bg-emerald-50 border border-emerald-200 text-emerald-900 rounded-2xl text-xs font-bold flex items-center gap-2 shadow-sm">
          <CheckCircle2 size={16} className="text-emerald-600 shrink-0" />
          <span>{feedback}</span>
        </div>
      )}

      {/* Top Ward Header & Quick Actions */}
      <div className="p-5 sm:p-6 bg-gradient-to-r from-slate-900 via-indigo-950 to-slate-900 text-white rounded-3xl shadow-lg flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex items-start sm:items-center gap-4">
          <div className="w-14 h-14 rounded-2xl bg-indigo-600/80 border border-indigo-400/40 flex items-center justify-center shrink-0 shadow-md">
            <Building2 size={28} className="text-white" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-xl sm:text-2xl font-black tracking-tight">{ward.name}</h2>
              <span className="px-2.5 py-0.5 bg-indigo-500/30 border border-indigo-400/40 rounded-lg text-xs font-mono font-black uppercase tracking-wider text-indigo-200">
                {ward.wardNumber ? `Ward ${ward.wardNumber}` : ward.code}
              </span>
              {isHeadNurse && (
                <span className="px-2.5 py-0.5 bg-amber-500/25 border border-amber-400/50 rounded-lg text-[10px] font-black uppercase tracking-wider text-amber-200 flex items-center gap-1">
                  <Eye size={12} />
                  Ward Manpower • Manage NS
                </span>
              )}
            </div>
            <p className="text-xs text-slate-300 mt-1">
              {ward.description || 'Single-Ward Clinical Nursing Operations & Shift Management'}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setShowPrintModal(true)}
            className="px-4 py-2.5 bg-white/10 hover:bg-white/20 text-white border border-white/20 rounded-xl text-xs font-black uppercase tracking-wider flex items-center gap-2 transition cursor-pointer"
          >
            <Printer size={15} />
            Manpower Summary
          </button>
          {canManage && onNavigateToStaff && (
            <button
              type="button"
              onClick={onNavigateToStaff}
              className="px-4 py-2.5 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl text-xs font-black uppercase tracking-wider flex items-center gap-2 transition shadow-md cursor-pointer"
            >
              <Users size={15} />
              Staff Directory
            </button>
          )}
          {onNavigateToCalendar && (
            <button
              type="button"
              onClick={onNavigateToCalendar}
              className="px-4 py-2.5 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl text-xs font-black uppercase tracking-wider flex items-center gap-2 transition shadow-md cursor-pointer"
            >
              {isHeadNurse ? <Table2 size={15} /> : <Calendar size={15} />}
              {isHeadNurse ? 'Table Grid' : 'Roster Schedule'}
            </button>
          )}
          {onNavigateToOnCall && (
            <button
              type="button"
              onClick={onNavigateToOnCall}
              className="px-4 py-2.5 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl text-xs font-black uppercase tracking-wider flex items-center gap-2 transition shadow-md cursor-pointer"
            >
              <PhoneCall size={15} />
              On-Call List
            </button>
          )}
        </div>
      </div>

      {/* Ward Manpower KPI Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
        <div className="p-4 bg-white rounded-2xl border border-slate-200 shadow-xs">
          <div className="text-[10px] font-black uppercase tracking-wider text-slate-400">Total Staff</div>
          <div className="text-2xl font-black text-slate-900 mt-1">{stats.total}</div>
        </div>
        <div className="p-4 bg-white rounded-2xl border border-slate-200 shadow-xs">
          <div className="text-[10px] font-black uppercase tracking-wider text-blue-500">Staff Nurses</div>
          <div className="text-2xl font-black text-blue-700 mt-1">{stats.nurses}</div>
        </div>
        <div className="p-4 bg-white rounded-2xl border border-slate-200 shadow-xs">
          <div className="text-[10px] font-black uppercase tracking-wider text-indigo-500">Senior Nurses</div>
          <div className="text-2xl font-black text-indigo-700 mt-1">{stats.seniorNurses}</div>
        </div>
        <div className="p-4 bg-white rounded-2xl border border-slate-200 shadow-xs">
          <div className="text-[10px] font-black uppercase tracking-wider text-emerald-500">MSA Staff</div>
          <div className="text-2xl font-black text-emerald-700 mt-1">{stats.msa}</div>
        </div>
        <div className="p-4 bg-white rounded-2xl border border-slate-200 shadow-xs">
          <div className="text-[10px] font-black uppercase tracking-wider text-cyan-600">Supervisors (NS)</div>
          <div className="text-2xl font-black text-cyan-700 mt-1">{nurseSupervisors.length}</div>
        </div>
        <div className="p-4 bg-white rounded-2xl border border-slate-200 shadow-xs">
          <div className="text-[10px] font-black uppercase tracking-wider text-amber-600">Swap Approvers</div>
          <div className="text-2xl font-black text-amber-700 mt-1">{stats.authorizedApprovers}</div>
        </div>
      </div>

      {/* Read-Only Ward Manpower Roster Table for Head Nurse */}
      {isHeadNurse && (
        <div className="bg-white rounded-3xl border border-slate-200 p-5 sm:p-6 shadow-xs space-y-4">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 border-b border-slate-100 pb-4">
            <div className="flex items-center gap-2.5">
              <div className="p-2 bg-amber-50 text-amber-600 rounded-xl">
                <Users size={18} />
              </div>
              <div>
                <div className="flex items-center gap-2 flex-wrap">
                  <h3 className="text-base font-black text-slate-900">{ward.code} Ward Manpower Roster</h3>
                  <span className="px-2 py-0.5 text-[10px] font-black uppercase rounded bg-amber-50 text-amber-700 border border-amber-200">
                    Read-Only
                  </span>
                </div>
                <p className="text-xs text-slate-500">
                  Complete staff manpower list, nursing classifications, license validity, and contact numbers
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="relative">
                <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  value={manpowerSearch}
                  onChange={(e) => setManpowerSearch(e.target.value)}
                  placeholder="Search ID, name, license..."
                  className="pl-8 pr-3 py-1.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-800 outline-none focus:bg-white focus:ring-2 focus:ring-indigo-500 w-48 sm:w-56"
                />
              </div>
              <div className="flex items-center bg-slate-100 p-1 rounded-xl border border-slate-200">
                {(
                  [
                    { id: 'all', label: `All (${stats.total})` },
                    { id: 'nurses', label: `Nurses (${stats.nurses})` },
                    { id: 'msa', label: `MSA (${stats.msa})` },
                    ...(stats.supervisors > 0 ? [{ id: 'ws' as const, label: `WS (${stats.supervisors})` }] : [])
                  ] as { id: 'all' | 'nurses' | 'msa' | 'ws'; label: string }[]
                ).map(opt => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setManpowerFilter(opt.id)}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-black transition cursor-pointer ${
                      manpowerFilter === opt.id
                        ? 'bg-white text-indigo-700 shadow-xs'
                        : 'text-slate-500 hover:text-slate-800'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="overflow-x-auto rounded-2xl border border-slate-200">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-[10px] font-black uppercase tracking-wider text-slate-500">
                  <th className="py-2.5 px-3">ID</th>
                  <th className="py-2.5 px-3">Staff Member</th>
                  <th className="py-2.5 px-3">Category &amp; Attributes</th>
                  <th className="py-2.5 px-3">License &amp; Expiry</th>
                  <th className="py-2.5 px-3">Contact</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredManpowerStaff.map(member => {
                  const isMsa =
                    !!member.isHa ||
                    member.name.trim().startsWith('(MSA)') ||
                    member.name.trim().startsWith('MSA') ||
                    member.name.trim().startsWith('(HA)');
                  const isWs =
                    !!member.isWardSupervisor ||
                    member.name.trim().startsWith('(WS)') ||
                    member.name.trim().startsWith('WS');

                  return (
                    <tr
                      key={member.id}
                      className={`transition ${member.isInactive ? 'bg-rose-50/40 opacity-75' : 'hover:bg-slate-50/80'}`}
                    >
                      <td className="py-2.5 px-3 font-mono font-bold text-slate-600 whitespace-nowrap">
                        {member.id}
                      </td>
                      <td className="py-2.5 px-3">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="font-extrabold text-slate-900">{member.name}</span>
                          {member.isInactive && (
                            <span className="px-1.5 py-0.5 text-[9px] font-black uppercase rounded bg-rose-100 text-rose-800 border border-rose-300">
                              Inactive
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-slate-500">
                          {member.jobTitle || (isWs ? 'Ward Supervisor' : isMsa ? 'Medical Service Aid' : 'Staff Nurse')}
                        </div>
                      </td>
                      <td className="py-2.5 px-3">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span
                            className={`px-2 py-0.5 rounded text-[10px] font-black uppercase border ${
                              isWs
                                ? 'bg-cyan-50 text-cyan-800 border-cyan-200'
                                : isMsa
                                ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                                : 'bg-blue-50 text-blue-800 border-blue-200'
                            }`}
                          >
                            {isWs ? 'WS' : isMsa ? 'MSA' : 'Staff Nurse'}
                          </span>
                          {member.isSenior && (
                            <span className="px-2 py-0.5 rounded text-[10px] font-black uppercase bg-indigo-50 text-indigo-700 border border-indigo-200">
                              Senior
                            </span>
                          )}
                          {member.isMale && (
                            <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-slate-100 text-slate-700 border border-slate-200">
                              Male
                            </span>
                          )}
                          {member.hasCaringHours && (
                            <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-pink-50 text-pink-700 border border-pink-200">
                              Caring Hrs
                            </span>
                          )}
                          {member.isAuthorizedDutyApprover && (
                            <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-amber-50 text-amber-800 border border-amber-200">
                              Swap Approver
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="py-2.5 px-3 whitespace-nowrap">
                        <div className="font-mono font-semibold text-slate-700">
                          {member.licenseNumber || '—'}
                        </div>
                        {member.licenseExpiry && (
                          <div className="text-[10px] text-slate-400">Exp: {member.licenseExpiry}</div>
                        )}
                      </td>
                      <td className="py-2.5 px-3">
                        <div className="space-y-0.5 text-[11px] text-slate-600">
                          {member.phone && (
                            <div className="flex items-center gap-1 font-mono">
                              <Phone size={11} className="text-slate-400" />
                              <span>{member.phone}</span>
                            </div>
                          )}
                          {member.email && (
                            <div className="flex items-center gap-1 font-mono text-slate-500">
                              <Mail size={11} className="text-slate-400" />
                              <span>{member.email}</span>
                            </div>
                          )}
                          {!member.phone && !member.email && <span className="text-slate-400">—</span>}
                        </div>
                      </td>
                    </tr>
                  );
                })}
                {filteredManpowerStaff.length === 0 && (
                  <tr>
                    <td colSpan={5} className="py-8 text-center text-xs text-slate-400">
                      No staff members match your current search or filter.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Main Two-Column Grid: Ward Profile & Leadership Team */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left: Ward Identity Form (or Read-Only Summary for Head Nurse) */}
        <div className="lg:col-span-5 bg-white rounded-3xl border border-slate-200 p-6 shadow-xs space-y-5">
          <div className="flex items-center gap-2.5 border-b border-slate-100 pb-4">
            <div className="p-2 bg-indigo-50 text-indigo-600 rounded-xl">
              <Building2 size={18} />
            </div>
            <div>
              <h3 className="text-base font-black text-slate-900">Ward Profile &amp; Identity</h3>
              <p className="text-xs text-slate-500">
                {canManage
                  ? 'Used on duty rosters, print sheets, staff cards, and CSV exports'
                  : 'Read-only ward profile overview'}
              </p>
            </div>
          </div>

          {canManage ? (
            <form onSubmit={handleSaveWardProfile} className="space-y-4">
              <div>
                <label className="block text-xs font-black uppercase tracking-wider text-slate-600 mb-1.5">
                  Ward Name
                </label>
                <input
                  type="text"
                  value={wardName}
                  onChange={(e) => setWardName(e.target.value)}
                  placeholder="e.g. CCU (Cardiac Care Unit)"
                  className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm font-bold text-slate-900 focus:bg-white focus:ring-2 focus:ring-indigo-500 outline-none"
                  required
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-black uppercase tracking-wider text-slate-600 mb-1.5">
                    Ward Number
                  </label>
                  <input
                    type="text"
                    value={wardNumber}
                    onChange={(e) => setWardNumber(e.target.value)}
                    placeholder="e.g. 208"
                    maxLength={12}
                    className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm font-mono font-bold text-slate-900 focus:bg-white focus:ring-2 focus:ring-indigo-500 outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-black uppercase tracking-wider text-slate-600 mb-1.5">
                    Short Ward Code
                  </label>
                  <input
                    type="text"
                    value={wardCode}
                    onChange={(e) => setWardCode(e.target.value)}
                    placeholder="e.g. 208 CCU"
                    maxLength={16}
                    className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm font-mono font-bold text-slate-900 uppercase focus:bg-white focus:ring-2 focus:ring-indigo-500 outline-none"
                    required
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-black uppercase tracking-wider text-slate-600 mb-1.5">
                  Ward Description
                </label>
                <textarea
                  value={wardDesc}
                  onChange={(e) => setWardDesc(e.target.value)}
                  rows={3}
                  placeholder="Brief clinical scope or unit notes..."
                  className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium text-slate-800 focus:bg-white focus:ring-2 focus:ring-indigo-500 outline-none resize-none"
                />
              </div>

              <button
                type="submit"
                className="w-full py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-black uppercase tracking-wider transition shadow-md flex items-center justify-center gap-2 cursor-pointer"
              >
                <Save size={15} />
                Save Ward Profile
              </button>
            </form>
          ) : (
            <div className="space-y-3">
              <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200/80">
                <div className="text-[10px] font-black uppercase tracking-wider text-slate-400">Ward Name</div>
                <div className="text-sm font-extrabold text-slate-900 mt-0.5">{ward.name}</div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200/80">
                  <div className="text-[10px] font-black uppercase tracking-wider text-slate-400">Ward Number</div>
                  <div className="text-sm font-mono font-extrabold text-indigo-700 mt-0.5">
                    {ward.wardNumber || '208'}
                  </div>
                </div>
                <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200/80">
                  <div className="text-[10px] font-black uppercase tracking-wider text-slate-400">Short Ward Code</div>
                  <div className="text-sm font-mono font-extrabold text-indigo-700 mt-0.5">{ward.code}</div>
                </div>
              </div>
              <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200/80">
                <div className="text-[10px] font-black uppercase tracking-wider text-slate-400">Clinical Scope</div>
                <div className="text-xs font-medium text-slate-700 mt-0.5">
                  {ward.description || 'Single-Ward Clinical Nursing Operations & Shift Management'}
                </div>
              </div>
            </div>
          )}

          {/* Compact Ward Reporting Structure */}
          <div className="pt-4 border-t border-slate-100 space-y-2.5">
            <div className="text-[11px] font-black uppercase tracking-wider text-slate-500">Ward Chain of Command</div>
            <div className="space-y-2 text-xs">
              <div className="p-3 rounded-2xl bg-amber-50/70 border border-amber-200/80 flex items-center justify-between">
                <div className="flex items-center gap-2 font-bold text-amber-950">
                  <ShieldCheck size={15} className="text-amber-600" />
                  <span>Head Nurse (HN)</span>
                </div>
                <span className="font-mono font-bold text-amber-800">{headNurses.length} assigned</span>
              </div>
              <div className="p-3 rounded-2xl bg-cyan-50/70 border border-cyan-200/80 flex items-center justify-between">
                <div className="flex items-center gap-2 font-bold text-cyan-950">
                  <Activity size={15} className="text-cyan-600" />
                  <span>Nurse Supervisors (NS)</span>
                </div>
                <span className="font-mono font-bold text-cyan-800">{nurseSupervisors.length} active</span>
              </div>
              <div className="p-3 rounded-2xl bg-emerald-50/70 border border-emerald-200/80 flex items-center justify-between">
                <div className="flex items-center gap-2 font-bold text-emerald-950">
                  <UserCheck size={15} className="text-emerald-600" />
                  <span>Staff Nurses (SN) &amp; MSAs</span>
                </div>
                <span className="font-mono font-bold text-emerald-800">{stats.total} on roster</span>
              </div>
            </div>
          </div>
        </div>

        {/* Right: Ward Leadership Accounts (Head Nurse & Nurse Supervisors) */}
        <div className="lg:col-span-7 bg-white rounded-3xl border border-slate-200 p-6 shadow-xs space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 pb-4">
            <div className="flex items-center gap-2.5">
              <div className="p-2 bg-cyan-50 text-cyan-600 rounded-xl">
                <ShieldCheck size={18} />
              </div>
              <div>
                <h3 className="text-base font-black text-slate-900">Ward Leadership Accounts</h3>
                <p className="text-xs text-slate-500">Head Nurse &amp; Nurse Supervisors operating {ward.code}</p>
              </div>
            </div>

            {(canManage || canManageNS) && (
              <div className="flex flex-wrap gap-2">
                {canManage && (
                  <button
                    type="button"
                    onClick={() => openAddUserModal('head_nurse')}
                    className="px-3 py-1.5 bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 rounded-xl text-xs font-black flex items-center gap-1.5 transition cursor-pointer"
                  >
                    <UserPlus size={14} />
                    Add Head Nurse
                  </button>
                )}
                {canManageNS && (
                  <button
                    type="button"
                    onClick={() => openAddUserModal('nurse_supervisor')}
                    className="px-3 py-1.5 bg-cyan-600 hover:bg-cyan-700 text-white rounded-xl text-xs font-black flex items-center gap-1.5 transition shadow-xs cursor-pointer"
                  >
                    <UserPlus size={14} />
                    Add Supervisor (NS)
                  </button>
                )}
              </div>
            )}
          </div>

          {/* Head Nurse Section */}
          <div className="space-y-3">
            <h4 className="text-[11px] font-black uppercase tracking-wider text-amber-700 flex items-center gap-1.5">
              <ShieldCheck size={14} />
              Head Nurse — Ward In-Charge ({headNurses.length})
            </h4>
            <div className="grid grid-cols-1 gap-3">
              {headNurses.map(hn => (
                <div
                  key={hn.id}
                  className="p-4 rounded-2xl bg-amber-50/40 border border-amber-200/80 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    {hn.photoUrl ? (
                      <img src={hn.photoUrl} alt={hn.name} className="w-11 h-11 rounded-xl object-cover border border-amber-300 shrink-0" />
                    ) : (
                      <div className="w-11 h-11 rounded-xl bg-amber-500 text-white font-black flex items-center justify-center shrink-0">
                        {hn.name.slice(0, 2).toUpperCase()}
                      </div>
                    )}
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-extrabold text-sm text-slate-900">{hn.name}</span>
                        <span className="px-2 py-0.5 text-[9px] font-black uppercase rounded bg-amber-100 text-amber-800 border border-amber-300">
                          HN
                        </span>
                        {hn.isDisabled && (
                          <span className="px-2 py-0.5 text-[9px] font-black uppercase rounded bg-rose-100 text-rose-800 border border-rose-300">
                            Inactive
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-slate-600 truncate">{hn.jobTitle || 'Head Nurse (Ward In-Charge)'}</p>
                      <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-500 mt-1">
                        <span className="flex items-center gap-1 font-mono"><Mail size={11} /> {hn.email}</span>
                        {hn.licenseNumber && <span className="flex items-center gap-1"><Award size={11} /> {hn.licenseNumber}</span>}
                        {hn.phone && <span className="flex items-center gap-1"><Phone size={11} /> {hn.phone}</span>}
                      </div>
                    </div>
                  </div>

                  {canManage && (
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => openEditUserModal(hn)}
                        className="p-2 text-slate-500 hover:text-indigo-600 hover:bg-white rounded-xl border border-transparent hover:border-slate-200 transition cursor-pointer"
                        title="Edit Head Nurse"
                      >
                        <Edit3 size={15} />
                      </button>
                      {hn.id !== currentUser.id && (
                        <button
                          type="button"
                          onClick={() => handleRemoveUser(hn)}
                          className={`p-2 rounded-xl border transition cursor-pointer ${
                            confirmDeleteUserId === hn.id
                              ? 'bg-rose-600 text-white border-rose-600 text-[10px] font-black px-2.5'
                              : 'text-slate-500 hover:text-rose-600 hover:bg-white border-transparent hover:border-slate-200'
                          }`}
                          title={confirmDeleteUserId === hn.id ? 'Click again to confirm removal' : 'Remove account'}
                        >
                          {confirmDeleteUserId === hn.id ? 'Confirm?' : <Trash2 size={15} />}
                        </button>
                      )}
                    </div>
                  )}
                </div>
              ))}
              {headNurses.length === 0 && (
                <div className="p-4 rounded-2xl border border-dashed border-slate-200 text-center text-xs text-slate-400">
                  No Head Nurse account assigned yet.
                </div>
              )}
            </div>
          </div>

          {/* Nurse Supervisors Section */}
          <div className="space-y-3">
            <h4 className="text-[11px] font-black uppercase tracking-wider text-cyan-700 flex items-center gap-1.5">
              <Activity size={14} />
              Nurse Supervisors — Shift &amp; Roster Leaders ({nurseSupervisors.length})
            </h4>
            <div className="grid grid-cols-1 gap-3">
              {nurseSupervisors.map(ns => (
                <div
                  key={ns.id}
                  className="p-4 rounded-2xl bg-cyan-50/40 border border-cyan-200/80 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    {ns.photoUrl ? (
                      <img src={ns.photoUrl} alt={ns.name} className="w-11 h-11 rounded-xl object-cover border border-cyan-300 shrink-0" />
                    ) : (
                      <div className="w-11 h-11 rounded-xl bg-cyan-600 text-white font-black flex items-center justify-center shrink-0">
                        {ns.name.slice(0, 2).toUpperCase()}
                      </div>
                    )}
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-extrabold text-sm text-slate-900">{ns.name}</span>
                        <span className="px-2 py-0.5 text-[9px] font-black uppercase rounded bg-cyan-100 text-cyan-800 border border-cyan-300">
                          NS • Rota Editor
                        </span>
                        {ns.isDisabled && (
                          <span className="px-2 py-0.5 text-[9px] font-black uppercase rounded bg-rose-100 text-rose-800 border border-rose-300">
                            Inactive
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-slate-600 truncate">{ns.jobTitle || 'Nurse Supervisor (NS)'}</p>
                      <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-500 mt-1">
                        <span className="flex items-center gap-1 font-mono"><Mail size={11} /> {ns.email}</span>
                        {ns.licenseNumber && <span className="flex items-center gap-1"><Award size={11} /> {ns.licenseNumber}</span>}
                        {ns.phone && <span className="flex items-center gap-1"><Phone size={11} /> {ns.phone}</span>}
                      </div>
                    </div>
                  </div>

                  {canManageNS && (
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => openReplaceNsModal(ns)}
                        className="px-2.5 py-1.5 bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 rounded-xl text-[11px] font-black flex items-center gap-1 transition cursor-pointer"
                        title="Replace this Nurse Supervisor with another person"
                      >
                        <RefreshCw size={13} />
                        Replace
                      </button>
                      <button
                        type="button"
                        onClick={() => openEditUserModal(ns)}
                        className="p-2 text-slate-500 hover:text-indigo-600 hover:bg-white rounded-xl border border-transparent hover:border-slate-200 transition cursor-pointer"
                        title="Edit Nurse Supervisor"
                      >
                        <Edit3 size={15} />
                      </button>
                      {ns.id !== currentUser.id && (
                        <button
                          type="button"
                          onClick={() => handleRemoveUser(ns)}
                          className={`p-2 rounded-xl border transition cursor-pointer ${
                            confirmDeleteUserId === ns.id
                              ? 'bg-rose-600 text-white border-rose-600 text-[10px] font-black px-2.5'
                              : 'text-slate-500 hover:text-rose-600 hover:bg-white border-transparent hover:border-slate-200'
                          }`}
                          title={confirmDeleteUserId === ns.id ? 'Click again to confirm deletion' : 'Delete Nurse Supervisor'}
                        >
                          {confirmDeleteUserId === ns.id ? 'Confirm?' : <Trash2 size={15} />}
                        </button>
                      )}
                    </div>
                  )}
                </div>
              ))}
              {nurseSupervisors.length === 0 && (
                <div className="p-4 rounded-2xl border border-dashed border-slate-200 text-center text-xs text-slate-400">
                  No Nurse Supervisor assigned yet.
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Add/Edit Leadership Account Modal */}
      {(canManage || canManageNS) && isUserModalOpen && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl shadow-2xl max-w-md w-full p-6 space-y-5 border border-slate-200">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2 font-black text-slate-900 text-base">
                <Briefcase size={18} className="text-indigo-600" />
                <span>
                  {editingUser
                    ? isHeadNurse
                      ? 'Edit Nurse Supervisor (NS)'
                      : 'Edit Ward Leadership Account'
                    : isHeadNurse
                    ? 'Add Nurse Supervisor (NS)'
                    : 'Add Ward Leadership Account'}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setIsUserModalOpen(false)}
                className="p-1.5 text-slate-400 hover:text-slate-700 rounded-lg hover:bg-slate-100 transition cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleSaveUser} className="space-y-3.5">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Role</label>
                {canManage ? (
                  <select
                    value={formRole}
                    onChange={(e) => setFormRole(e.target.value as 'head_nurse' | 'nurse_supervisor')}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-900 outline-none focus:ring-2 focus:ring-indigo-500"
                  >
                    <option value="nurse_supervisor">Nurse Supervisor (NS — Shift &amp; Roster Editor)</option>
                    <option value="head_nurse">Head Nurse (HN — Ward In-Charge)</option>
                  </select>
                ) : (
                  <div className="w-full px-3 py-2 bg-cyan-50 border border-cyan-200 rounded-xl text-xs font-black text-cyan-900">
                    Nurse Supervisor (NS — Shift &amp; Roster Editor)
                  </div>
                )}
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Full Name</label>
                <input
                  type="text"
                  value={formName}
                  onChange={(e) => setFormName(e.target.value)}
                  placeholder="e.g. Sarah Al-Mansoor"
                  className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs font-semibold text-slate-900 outline-none focus:ring-2 focus:ring-indigo-500"
                  required
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Hospital Email</label>
                <input
                  type="email"
                  value={formEmail}
                  onChange={(e) => setFormEmail(e.target.value)}
                  placeholder="name@hospitals.gov.bh"
                  className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs font-semibold text-slate-900 outline-none focus:ring-2 focus:ring-indigo-500"
                  required
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Job Title</label>
                <input
                  type="text"
                  value={formJobTitle}
                  onChange={(e) => setFormJobTitle(e.target.value)}
                  placeholder="e.g. Nurse Supervisor (NS - Team Alpha)"
                  className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs font-semibold text-slate-900 outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">License #</label>
                  <input
                    type="text"
                    value={formLicense}
                    onChange={(e) => setFormLicense(e.target.value)}
                    placeholder="NUR-NS-9100"
                    className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs font-mono text-slate-900 outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">License Expiry</label>
                  <input
                    type="date"
                    value={formLicenseExpiry}
                    onChange={(e) => setFormLicenseExpiry(e.target.value)}
                    className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs text-slate-900 outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Phone (Optional)</label>
                <input
                  type="text"
                  value={formPhone}
                  onChange={(e) => setFormPhone(e.target.value)}
                  placeholder="e.g. 39001122"
                  className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs text-slate-900 outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setIsUserModalOpen(false)}
                  className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-bold transition"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-black uppercase tracking-wider transition shadow-sm"
                >
                  {editingUser ? 'Save Changes' : 'Add Account'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Replace Nurse Supervisor Modal */}
      {canManageNS && replacingNs && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl shadow-2xl max-w-md w-full p-6 space-y-5 border border-slate-200 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2 font-black text-slate-900 text-base">
                <RefreshCw size={18} className="text-amber-600" />
                <span>Replace Nurse Supervisor (NS)</span>
              </div>
              <button
                type="button"
                onClick={() => setReplacingNs(null)}
                className="p-1.5 text-slate-400 hover:text-slate-700 rounded-lg hover:bg-slate-100 transition cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>

            {/* Outgoing NS Summary */}
            <div className="p-3.5 rounded-2xl bg-amber-50 border border-amber-200 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="text-[10px] font-black uppercase tracking-wider text-amber-700">Outgoing Nurse Supervisor</div>
                <div className="text-sm font-black text-slate-900 truncate">{replacingNs.name}</div>
                <div className="text-[11px] font-mono text-slate-500 truncate">{replacingNs.email}</div>
              </div>
              <ArrowRight size={18} className="text-amber-600 shrink-0" />
            </div>

            <form onSubmit={handleConfirmReplaceNs} className="space-y-3.5">
              {/* Quick-Fill from Ward Staff */}
              {promotableStaff.length > 0 && (
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Promote Existing Ward Nurse (Optional)
                  </label>
                  <select
                    value={selectedPromoteStaffId}
                    onChange={(e) => handleSelectPromoteStaff(e.target.value)}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-900 outline-none focus:ring-2 focus:ring-amber-500"
                  >
                    <option value="">— Enter new Nurse Supervisor details manually —</option>
                    {promotableStaff.map(s => (
                      <option key={s.id} value={s.id}>
                        {s.name} ({s.id}){s.isSenior ? ' • Senior' : ''}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Replacement Full Name</label>
                <input
                  type="text"
                  value={replaceName}
                  onChange={(e) => setReplaceName(e.target.value)}
                  placeholder="e.g. Dr. Nadia Al-Khalifa"
                  className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs font-semibold text-slate-900 outline-none focus:ring-2 focus:ring-amber-500"
                  required
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Hospital Email</label>
                <input
                  type="email"
                  value={replaceEmail}
                  onChange={(e) => setReplaceEmail(e.target.value)}
                  placeholder="name@hospitals.gov.bh"
                  className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs font-semibold text-slate-900 outline-none focus:ring-2 focus:ring-amber-500"
                  required
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Job Title</label>
                <input
                  type="text"
                  value={replaceJobTitle}
                  onChange={(e) => setReplaceJobTitle(e.target.value)}
                  placeholder={`Nurse Supervisor (NS - ${ward.code})`}
                  className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs font-semibold text-slate-900 outline-none focus:ring-2 focus:ring-amber-500"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">License #</label>
                  <input
                    type="text"
                    value={replaceLicense}
                    onChange={(e) => setReplaceLicense(e.target.value)}
                    placeholder="NUR-NS-9100"
                    className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs font-mono text-slate-900 outline-none focus:ring-2 focus:ring-amber-500"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">License Expiry</label>
                  <input
                    type="date"
                    value={replaceLicenseExpiry}
                    onChange={(e) => setReplaceLicenseExpiry(e.target.value)}
                    className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs text-slate-900 outline-none focus:ring-2 focus:ring-amber-500"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Phone (Optional)</label>
                <input
                  type="text"
                  value={replacePhone}
                  onChange={(e) => setReplacePhone(e.target.value)}
                  placeholder="e.g. 39001122"
                  className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs text-slate-900 outline-none focus:ring-2 focus:ring-amber-500"
                />
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setReplacingNs(null)}
                  className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-bold transition cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 bg-amber-600 hover:bg-amber-700 text-white rounded-xl text-xs font-black uppercase tracking-wider transition shadow-sm flex items-center gap-1.5 cursor-pointer"
                >
                  <RefreshCw size={13} />
                  Confirm Replacement
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Printable Manpower Summary Modal */}
      {showPrintModal && (
        <ManpowerSummaryPrintModal
          isOpen={showPrintModal}
          onClose={() => setShowPrintModal(false)}
          staff={staff}
          wards={[ward]}
          users={users}
          initialWardFilter={ward.id}
          currentUserRole={currentUserRole}
          currentUser={currentUser}
        />
      )}
    </div>
  );
};
