import React, { useState, useMemo } from 'react';
import { UserAccount, WardInfo, StaffMember, UserRole } from '../types';
import {
  Crown,
  ShieldCheck,
  Activity,
  UserCheck,
  UserPlus,
  Search,
  Edit3,
  Trash2,
  KeyRound,
  Ban,
  CheckCircle2,
  X,
  Mail,
  Phone,
  Award,
  Users,
  RefreshCw,
  Building2,
  Calendar,
  Lock,
  Unlock,
  AlertTriangle
} from 'lucide-react';
import {
  DEFAULT_INITIAL_PASSWORD,
  hasCustomPassword,
  resetUserPasswordToDefault,
  updateUserPassword
} from '../lib/authSecurityService';

interface AdminUserManagerProps {
  ward: WardInfo;
  users: UserAccount[];
  staff: StaffMember[];
  currentUser: UserAccount;
  onCreateUser: (user: Omit<UserAccount, 'id'>) => void;
  onUpdateUser: (id: string, updates: Partial<UserAccount>) => void;
  onDeleteUser: (id: string) => void;
  onToggleUserDisabled: (id: string) => void;
  onProvisionAllStaffAccounts: () => number;
  onNavigateToCalendar?: () => void;
  onNavigateToWardSettings?: () => void;
}

type RoleFilter = 'all' | 'admin' | 'head_nurse' | 'nurse_supervisor' | 'staff' | 'inactive';

export const AdminUserManager: React.FC<AdminUserManagerProps> = ({
  ward,
  users,
  staff,
  currentUser,
  onCreateUser,
  onUpdateUser,
  onDeleteUser,
  onToggleUserDisabled,
  onProvisionAllStaffAccounts,
  onNavigateToCalendar,
  onNavigateToWardSettings
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [roleFilter, setRoleFilter] = useState<RoleFilter>('all');
  const [feedback, setFeedback] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [passwordVersion, setPasswordVersion] = useState(0);

  // Create / Edit User Modal State
  const [isUserModalOpen, setIsUserModalOpen] = useState(false);
  const [editingUser, setEditingUser] = useState<UserAccount | null>(null);
  const [formRole, setFormRole] = useState<'admin' | 'head_nurse' | 'nurse_supervisor' | 'staff'>('nurse_supervisor');
  const [formDesignation, setFormDesignation] = useState<'SN' | 'MSA'>('SN');
  const [formName, setFormName] = useState('');
  const [formEmail, setFormEmail] = useState('');
  const [formJobTitle, setFormJobTitle] = useState('');
  const [formLicense, setFormLicense] = useState('');
  const [formLicenseExpiry, setFormLicenseExpiry] = useState('2028-12-31');
  const [formPhone, setFormPhone] = useState('');
  const [formStaffMemberId, setFormStaffMemberId] = useState('');
  const [formApprover, setFormApprover] = useState(true);
  const [formInitialPassword, setFormInitialPassword] = useState('');
  const [formError, setFormError] = useState<string | null>(null);

  // Password Reset / Set Modal State
  const [passwordTargetUser, setPasswordTargetUser] = useState<UserAccount | null>(null);
  const [newPasswordInput, setNewPasswordInput] = useState('');
  const [passwordError, setPasswordError] = useState<string | null>(null);

  const showToast = (msg: string) => {
    setFeedback(msg);
    setTimeout(() => setFeedback(null), 4000);
  };

  const getRoleCategory = (u: UserAccount): 'admin' | 'head_nurse' | 'nurse_supervisor' | 'staff' => {
    if (u.role === 'admin') return 'admin';
    if (u.role === 'nurse_supervisor' || u.nurseDesignation === 'NS') return 'nurse_supervisor';
    if (u.role === 'head_nurse' || u.role === 'ward_supervisor' || u.nurseDesignation === 'HN') return 'head_nurse';
    return 'staff';
  };

  const unprovisionedStaffCount = useMemo(() => {
    return staff.filter(s => {
      const sEmail = (s.email || `${s.id.toLowerCase()}@hospitals.gov.bh`).trim().toLowerCase();
      return !users.some(
        u =>
          (u.staffMemberId && u.staffMemberId.toLowerCase() === s.id.toLowerCase()) ||
          u.email.trim().toLowerCase() === sEmail
      );
    }).length;
  }, [staff, users]);

  const counts = useMemo(() => {
    const admins = users.filter(u => getRoleCategory(u) === 'admin').length;
    const headNurses = users.filter(u => getRoleCategory(u) === 'head_nurse').length;
    const supervisors = users.filter(u => getRoleCategory(u) === 'nurse_supervisor').length;
    const staffUsers = users.filter(u => getRoleCategory(u) === 'staff').length;
    const inactive = users.filter(u => !!u.isDisabled).length;
    return {
      total: users.length,
      admins,
      headNurses,
      supervisors,
      staffUsers,
      inactive
    };
  }, [users]);

  const filteredUsers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return users.filter(u => {
      const cat = getRoleCategory(u);
      if (roleFilter === 'inactive' && !u.isDisabled) return false;
      if (roleFilter !== 'all' && roleFilter !== 'inactive' && cat !== roleFilter) return false;
      if (!q) return true;
      return (
        u.name.toLowerCase().includes(q) ||
        u.email.toLowerCase().includes(q) ||
        (u.jobTitle || '').toLowerCase().includes(q) ||
        (u.licenseNumber || '').toLowerCase().includes(q) ||
        (u.staffMemberId || '').toLowerCase().includes(q) ||
        (u.phone || '').toLowerCase().includes(q)
      );
    });
  }, [users, searchQuery, roleFilter]);

  const openCreateModal = () => {
    setEditingUser(null);
    setFormRole('nurse_supervisor');
    setFormDesignation('SN');
    setFormName('');
    setFormEmail('');
    setFormJobTitle(`Nurse Supervisor (NS - ${ward.code})`);
    setFormLicense(`NUR-NS-${Math.floor(1000 + Math.random() * 9000)}`);
    setFormLicenseExpiry('2028-12-31');
    setFormPhone('');
    setFormStaffMemberId('');
    setFormApprover(true);
    setFormInitialPassword('');
    setFormError(null);
    setIsUserModalOpen(true);
  };

  const openEditModal = (u: UserAccount) => {
    const cat = getRoleCategory(u);
    setEditingUser(u);
    setFormRole(cat);
    setFormDesignation(u.nurseDesignation === 'MSA' || u.nurseDesignation === 'HA' ? 'MSA' : 'SN');
    setFormName(u.name);
    setFormEmail(u.email);
    setFormJobTitle(u.jobTitle || '');
    setFormLicense(u.licenseNumber || '');
    setFormLicenseExpiry(u.licenseExpiry || '2028-12-31');
    setFormPhone(u.phone || '');
    setFormStaffMemberId(u.staffMemberId || '');
    setFormApprover(!!u.isAuthorizedDutyApprover);
    setFormInitialPassword('');
    setFormError(null);
    setIsUserModalOpen(true);
  };

  const handleRoleChangeInModal = (nextRole: 'admin' | 'head_nurse' | 'nurse_supervisor' | 'staff') => {
    setFormRole(nextRole);
    if (!editingUser) {
      if (nextRole === 'admin') {
        setFormJobTitle('System Administrator');
        setFormApprover(true);
      } else if (nextRole === 'head_nurse') {
        setFormJobTitle(`Head Nurse (Ward ${ward.wardNumber || ward.code} In-Charge)`);
        setFormApprover(false);
      } else if (nextRole === 'nurse_supervisor') {
        setFormJobTitle(`Nurse Supervisor (NS - ${ward.code})`);
        setFormApprover(true);
      } else {
        setFormJobTitle('Staff Nurse (SN)');
        setFormApprover(false);
      }
    }
  };

  const handleLinkStaffSelection = (staffId: string) => {
    setFormStaffMemberId(staffId);
    if (!staffId) return;
    const member = staff.find(s => s.id === staffId);
    if (!member) return;
    if (!formName.trim()) setFormName(member.name);
    if (!formEmail.trim()) setFormEmail(member.email || `${member.id.toLowerCase()}@hospitals.gov.bh`);
    if (!formLicense.trim() && member.licenseNumber) setFormLicense(member.licenseNumber);
    if (member.licenseExpiry) setFormLicenseExpiry(member.licenseExpiry);
    if (!formPhone.trim() && member.phone) setFormPhone(member.phone);
    setFormDesignation(member.isHa || member.name.includes('(MSA)') ? 'MSA' : 'SN');
    if (member.jobTitle) setFormJobTitle(member.jobTitle);
  };

  const handleSaveUser = (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    const cleanName = formName.trim();
    const cleanEmail = formEmail.trim().toLowerCase();
    if (!cleanName || !cleanEmail) {
      setFormError('Full name and hospital email are required.');
      return;
    }

    const duplicate = users.find(
      u => u.email.trim().toLowerCase() === cleanEmail && (!editingUser || u.id !== editingUser.id)
    );
    if (duplicate) {
      setFormError(`Another account (${duplicate.name}) is already registered with ${cleanEmail}.`);
      return;
    }

    // Prevent demoting the last remaining admin
    if (editingUser && editingUser.role === 'admin' && formRole !== 'admin' && counts.admins <= 1) {
      setFormError('Cannot change role of the only remaining System Admin account.');
      return;
    }

    const role: UserRole = formRole;
    const nurseDesignation =
      formRole === 'admin'
        ? undefined
        : formRole === 'head_nurse'
        ? 'HN'
        : formRole === 'nurse_supervisor'
        ? 'NS'
        : formDesignation;

    const payload: Omit<UserAccount, 'id'> = {
      name: cleanName,
      email: cleanEmail,
      role,
      nurseDesignation,
      wardId: ward.id,
      staffMemberId: formRole === 'staff' && formStaffMemberId ? formStaffMemberId : undefined,
      jobTitle:
        formJobTitle.trim() ||
        (formRole === 'admin'
          ? 'System Administrator'
          : formRole === 'head_nurse'
          ? `Head Nurse (Ward ${ward.wardNumber || ward.code})`
          : formRole === 'nurse_supervisor'
          ? `Nurse Supervisor (NS - ${ward.code})`
          : formDesignation === 'MSA'
          ? 'Medical Service Aid (MSA)'
          : 'Staff Nurse (SN)'),
      licenseNumber: formLicense.trim() || undefined,
      licenseExpiry: formLicenseExpiry || undefined,
      phone: formPhone.trim() || undefined,
      isAuthorizedDutyApprover: formRole === 'admin' || formRole === 'nurse_supervisor' ? true : formApprover
    };

    if (editingUser) {
      onUpdateUser(editingUser.id, payload);
      showToast(`Updated account for ${cleanName}.`);
    } else {
      onCreateUser(payload);
      if (formInitialPassword.trim().length >= 4) {
        updateUserPassword(cleanEmail, formInitialPassword.trim(), payload.staffMemberId);
        setPasswordVersion(v => v + 1);
      }
      showToast(`Created ${role.replace('_', ' ')} account for ${cleanName} (${cleanEmail}).`);
    }

    setIsUserModalOpen(false);
  };

  const handleDeleteClick = (u: UserAccount) => {
    if (u.id === currentUser.id) {
      showToast('You cannot delete your currently active Admin session.');
      return;
    }
    if (u.role === 'admin' && counts.admins <= 1) {
      showToast('At least one System Admin account must remain active.');
      return;
    }
    if (confirmDeleteId !== u.id) {
      setConfirmDeleteId(u.id);
      return;
    }
    onDeleteUser(u.id);
    setConfirmDeleteId(null);
    showToast(`Deleted user account: ${u.name}.`);
  };

  const handleToggleInactive = (u: UserAccount) => {
    if (u.id === currentUser.id) {
      showToast('You cannot make your own currently signed-in account inactive.');
      return;
    }
    if (u.role === 'admin' && !u.isDisabled && users.filter(a => a.role === 'admin' && !a.isDisabled).length <= 1) {
      showToast('Cannot make the last active System Admin account inactive.');
      return;
    }
    onToggleUserDisabled(u.id);
    showToast(u.isDisabled ? `${u.name} is now Active.` : `${u.name} is now Inactive.`);
  };

  const handleSetCustomPassword = (e: React.FormEvent) => {
    e.preventDefault();
    if (!passwordTargetUser) return;
    setPasswordError(null);
    if (newPasswordInput.trim().length < 6) {
      setPasswordError('Password must be at least 6 characters long.');
      return;
    }
    const ok = updateUserPassword(
      passwordTargetUser.email,
      newPasswordInput.trim(),
      passwordTargetUser.staffMemberId
    );
    if (ok) {
      setPasswordVersion(v => v + 1);
      showToast(`Updated password for ${passwordTargetUser.name}.`);
      setPasswordTargetUser(null);
      setNewPasswordInput('');
    }
  };

  const handleResetDefaultPassword = () => {
    if (!passwordTargetUser) return;
    resetUserPasswordToDefault(passwordTargetUser.email, passwordTargetUser.staffMemberId);
    setPasswordVersion(v => v + 1);
    showToast(`Password for ${passwordTargetUser.name} reset to default (${DEFAULT_INITIAL_PASSWORD}).`);
    setPasswordTargetUser(null);
    setNewPasswordInput('');
  };

  const handleSyncStaffAccounts = () => {
    const added = onProvisionAllStaffAccounts();
    if (added > 0) {
      showToast(`Provisioned ${added} login account${added === 1 ? '' : 's'} from the ward staff directory.`);
    } else {
      showToast('All ward staff members already have registered user accounts.');
    }
  };

  const renderRoleBadge = (u: UserAccount) => {
    const cat = getRoleCategory(u);
    if (cat === 'admin') {
      return (
        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-lg text-[10px] font-black uppercase bg-violet-100 text-violet-800 border border-violet-300">
          <Crown size={11} />
          System Admin
        </span>
      );
    }
    if (cat === 'head_nurse') {
      return (
        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-lg text-[10px] font-black uppercase bg-amber-100 text-amber-800 border border-amber-300">
          <ShieldCheck size={11} />
          Head Nurse (HN)
        </span>
      );
    }
    if (cat === 'nurse_supervisor') {
      return (
        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-lg text-[10px] font-black uppercase bg-cyan-100 text-cyan-800 border border-cyan-300">
          <Activity size={11} />
          Nurse Supervisor (NS)
        </span>
      );
    }
    const isMsa = u.nurseDesignation === 'MSA' || u.nurseDesignation === 'HA';
    return (
      <span
        className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-lg text-[10px] font-black uppercase border ${
          isMsa
            ? 'bg-purple-100 text-purple-800 border-purple-300'
            : 'bg-emerald-100 text-emerald-800 border-emerald-300'
        }`}
      >
        <UserCheck size={11} />
        {isMsa ? 'MSA' : 'Staff Nurse (SN)'}
      </span>
    );
  };

  // Force re-evaluation of custom password status when passwordVersion changes
  void passwordVersion;

  return (
    <div className="space-y-6">
      {/* Feedback Toast */}
      {feedback && (
        <div className="p-3.5 bg-emerald-50 border border-emerald-200 text-emerald-900 rounded-2xl text-xs font-bold flex items-center gap-2 shadow-sm">
          <CheckCircle2 size={16} className="text-emerald-600 shrink-0" />
          <span>{feedback}</span>
        </div>
      )}

      {/* Top Admin Control Header */}
      <div className="p-5 sm:p-6 bg-gradient-to-r from-slate-900 via-violet-950 to-indigo-950 text-white rounded-3xl shadow-lg flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex items-start sm:items-center gap-4">
          <div className="w-14 h-14 rounded-2xl bg-violet-600/90 border border-violet-400/50 flex items-center justify-center shrink-0 shadow-md">
            <Crown size={28} className="text-white" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-xl sm:text-2xl font-black tracking-tight">Admin User Control Center</h2>
              <span className="px-2.5 py-0.5 bg-violet-500/30 border border-violet-400/40 rounded-lg text-xs font-mono font-black uppercase tracking-wider text-violet-200">
                {ward.wardNumber ? `Ward ${ward.wardNumber}` : ward.code} • {ward.name}
              </span>
            </div>
            <p className="text-xs text-slate-300 mt-1">
              Create, edit, promote/demote, make users active or inactive, reset passwords, and delete accounts across {ward.code}.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={openCreateModal}
            className="px-4 py-2.5 bg-violet-500 hover:bg-violet-400 text-white rounded-xl text-xs font-black uppercase tracking-wider flex items-center gap-2 transition shadow-md cursor-pointer"
          >
            <UserPlus size={15} />
            Create User
          </button>
          {unprovisionedStaffCount > 0 && (
            <button
              type="button"
              onClick={handleSyncStaffAccounts}
              className="px-4 py-2.5 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl text-xs font-black uppercase tracking-wider flex items-center gap-2 transition shadow-md cursor-pointer"
              title="Create login accounts for ward staff who are not yet in the user accounts list"
            >
              <RefreshCw size={15} />
              Sync Staff ({unprovisionedStaffCount})
            </button>
          )}
          {onNavigateToWardSettings && (
            <button
              type="button"
              onClick={onNavigateToWardSettings}
              className="px-3.5 py-2.5 bg-white/10 hover:bg-white/20 text-white border border-white/20 rounded-xl text-xs font-black uppercase tracking-wider flex items-center gap-1.5 transition cursor-pointer"
            >
              <Building2 size={14} />
              Ward Settings
            </button>
          )}
          {onNavigateToCalendar && (
            <button
              type="button"
              onClick={onNavigateToCalendar}
              className="px-3.5 py-2.5 bg-white/10 hover:bg-white/20 text-white border border-white/20 rounded-xl text-xs font-black uppercase tracking-wider flex items-center gap-1.5 transition cursor-pointer"
            >
              <Calendar size={14} />
              Roster
            </button>
          )}
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
        <div className="p-4 bg-white rounded-2xl border border-slate-200 shadow-xs">
          <div className="text-[10px] font-black uppercase tracking-wider text-slate-400">Total Users</div>
          <div className="text-2xl font-black text-slate-900 mt-1">{counts.total}</div>
        </div>
        <div className="p-4 bg-white rounded-2xl border border-slate-200 shadow-xs">
          <div className="text-[10px] font-black uppercase tracking-wider text-violet-600">System Admins</div>
          <div className="text-2xl font-black text-violet-700 mt-1">{counts.admins}</div>
        </div>
        <div className="p-4 bg-white rounded-2xl border border-slate-200 shadow-xs">
          <div className="text-[10px] font-black uppercase tracking-wider text-amber-600">Head Nurses (HN)</div>
          <div className="text-2xl font-black text-amber-700 mt-1">{counts.headNurses}</div>
        </div>
        <div className="p-4 bg-white rounded-2xl border border-slate-200 shadow-xs">
          <div className="text-[10px] font-black uppercase tracking-wider text-cyan-600">Supervisors (NS)</div>
          <div className="text-2xl font-black text-cyan-700 mt-1">{counts.supervisors}</div>
        </div>
        <div className="p-4 bg-white rounded-2xl border border-slate-200 shadow-xs">
          <div className="text-[10px] font-black uppercase tracking-wider text-emerald-600">Staff Accounts</div>
          <div className="text-2xl font-black text-emerald-700 mt-1">{counts.staffUsers}</div>
        </div>
        <div className="p-4 bg-white rounded-2xl border border-slate-200 shadow-xs">
          <div className="text-[10px] font-black uppercase tracking-wider text-rose-600">Inactive</div>
          <div className="text-2xl font-black text-rose-700 mt-1">{counts.inactive}</div>
        </div>
      </div>

      {/* Unified User Accounts Directory */}
      <div className="bg-white rounded-3xl border border-slate-200 p-5 sm:p-6 shadow-xs space-y-4">
        <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3 border-b border-slate-100 pb-4">
          <div className="flex items-center gap-2.5">
            <div className="p-2 bg-violet-50 text-violet-600 rounded-xl">
              <Users size={18} />
            </div>
            <div>
              <h3 className="text-base font-black text-slate-900">All Registered User Accounts</h3>
              <p className="text-xs text-slate-500">
                Manage roles, credentials, access status, and permissions for every user in {ward.code}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search name, email, ID..."
                className="pl-8 pr-3 py-1.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-800 outline-none focus:bg-white focus:ring-2 focus:ring-violet-500 w-52"
              />
            </div>

            <div className="flex flex-wrap items-center bg-slate-100 p-1 rounded-xl border border-slate-200 gap-0.5">
              {(
                [
                  { id: 'all', label: `All (${counts.total})` },
                  { id: 'admin', label: `Admin (${counts.admins})` },
                  { id: 'head_nurse', label: `HN (${counts.headNurses})` },
                  { id: 'nurse_supervisor', label: `NS (${counts.supervisors})` },
                  { id: 'staff', label: `Staff (${counts.staffUsers})` },
                  { id: 'inactive', label: `Inactive (${counts.inactive})` }
                ] as { id: RoleFilter; label: string }[]
              ).map(f => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setRoleFilter(f.id)}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-black transition cursor-pointer ${
                    roleFilter === f.id ? 'bg-white text-violet-700 shadow-xs' : 'text-slate-500 hover:text-slate-800'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="overflow-x-auto rounded-2xl border border-slate-200">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-[10px] font-black uppercase tracking-wider text-slate-500">
                <th className="py-3 px-3">User Account</th>
                <th className="py-3 px-3">Role &amp; Title</th>
                <th className="py-3 px-3">Access &amp; Security</th>
                <th className="py-3 px-3">License / Contact</th>
                <th className="py-3 px-3 text-right">Admin Controls</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredUsers.map(u => {
                const isSelf = u.id === currentUser.id;
                const customPwd = hasCustomPassword(u.email);
                return (
                  <tr
                    key={u.id}
                    className={`transition ${
                      u.isDisabled ? 'bg-rose-50/40 opacity-80' : 'hover:bg-slate-50/80'
                    }`}
                  >
                    <td className="py-3 px-3">
                      <div className="flex items-center gap-3">
                        {u.photoUrl ? (
                          <img
                            src={u.photoUrl}
                            alt={u.name}
                            className="w-9 h-9 rounded-xl object-cover border border-slate-200 shrink-0"
                          />
                        ) : (
                          <div className="w-9 h-9 rounded-xl bg-slate-800 text-white font-black text-xs flex items-center justify-center shrink-0">
                            {u.name.slice(0, 2).toUpperCase()}
                          </div>
                        )}
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="font-extrabold text-slate-900">{u.name}</span>
                            {isSelf && (
                              <span className="px-1.5 py-0.5 text-[9px] font-black uppercase rounded bg-indigo-100 text-indigo-700 border border-indigo-200">
                                You
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] font-mono text-slate-500 flex items-center gap-1">
                            <Mail size={10} />
                            <span>{u.email}</span>
                          </div>
                          {u.staffMemberId && (
                            <div className="text-[10px] font-mono text-slate-400">Staff ID: {u.staffMemberId}</div>
                          )}
                        </div>
                      </div>
                    </td>

                    <td className="py-3 px-3">
                      <div className="space-y-1">
                        {renderRoleBadge(u)}
                        <div className="text-[11px] text-slate-500">{u.jobTitle || '—'}</div>
                      </div>
                    </td>

                    <td className="py-3 px-3">
                      <div className="flex flex-wrap items-center gap-1.5">
                        {u.isDisabled ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-black uppercase bg-rose-100 text-rose-800 border border-rose-300">
                            <Ban size={10} />
                            Inactive
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-black uppercase bg-emerald-50 text-emerald-700 border border-emerald-200">
                            <CheckCircle2 size={10} />
                            Active
                          </span>
                        )}
                        <span
                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold border ${
                            customPwd
                              ? 'bg-indigo-50 text-indigo-700 border-indigo-200'
                              : 'bg-slate-100 text-slate-600 border-slate-200'
                          }`}
                        >
                          <Lock size={9} />
                          {customPwd ? 'Custom Pwd' : 'Default Pwd'}
                        </span>
                        {u.isAuthorizedDutyApprover && (
                          <span className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-amber-50 text-amber-800 border border-amber-200">
                            Swap Approver
                          </span>
                        )}
                      </div>
                    </td>

                    <td className="py-3 px-3 whitespace-nowrap">
                      <div className="space-y-0.5 text-[11px] text-slate-600">
                        {u.licenseNumber && (
                          <div className="flex items-center gap-1 font-mono">
                            <Award size={11} className="text-slate-400" />
                            <span>{u.licenseNumber}</span>
                          </div>
                        )}
                        {u.phone && (
                          <div className="flex items-center gap-1 font-mono">
                            <Phone size={11} className="text-slate-400" />
                            <span>{u.phone}</span>
                          </div>
                        )}
                        {!u.licenseNumber && !u.phone && <span className="text-slate-400">—</span>}
                      </div>
                    </td>

                    <td className="py-3 px-3">
                      <div className="flex items-center justify-end gap-1.5">
                        <button
                          type="button"
                          onClick={() => openEditModal(u)}
                          className="px-2.5 py-1.5 bg-slate-100 hover:bg-indigo-50 text-slate-700 hover:text-indigo-700 border border-slate-200 hover:border-indigo-200 rounded-xl text-[11px] font-bold flex items-center gap-1 transition cursor-pointer"
                          title="Edit user details and role"
                        >
                          <Edit3 size={13} />
                          Edit
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setPasswordTargetUser(u);
                            setNewPasswordInput('');
                            setPasswordError(null);
                          }}
                          className="p-1.5 bg-slate-100 hover:bg-amber-50 text-slate-600 hover:text-amber-700 border border-slate-200 hover:border-amber-200 rounded-xl transition cursor-pointer"
                          title="Set or reset user password"
                        >
                          <KeyRound size={14} />
                        </button>
                        {!isSelf && (
                          <>
                            <button
                              type="button"
                              onClick={() => handleToggleInactive(u)}
                              className={`px-2.5 py-1.5 rounded-xl border text-[11px] font-bold flex items-center gap-1 transition cursor-pointer ${
                                u.isDisabled
                                  ? 'bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border-emerald-200'
                                  : 'bg-rose-50 hover:bg-rose-100 text-rose-700 border-rose-200'
                              }`}
                              title={u.isDisabled ? 'Make user active again' : 'Make user inactive'}
                            >
                              {u.isDisabled ? (
                                <>
                                  <Unlock size={12} />
                                  <span>Activate</span>
                                </>
                              ) : (
                                <>
                                  <Ban size={12} />
                                  <span>Make Inactive</span>
                                </>
                              )}
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeleteClick(u)}
                              className={`p-1.5 rounded-xl border transition cursor-pointer ${
                                confirmDeleteId === u.id
                                  ? 'bg-rose-600 text-white border-rose-600 text-[10px] font-black px-2.5'
                                  : 'bg-slate-100 hover:bg-rose-50 text-slate-600 hover:text-rose-700 border-slate-200 hover:border-rose-200'
                              }`}
                              title={confirmDeleteId === u.id ? 'Click again to confirm deletion' : 'Delete user account'}
                            >
                              {confirmDeleteId === u.id ? 'Confirm?' : <Trash2 size={14} />}
                            </button>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}

              {filteredUsers.length === 0 && (
                <tr>
                  <td colSpan={5} className="py-10 text-center text-xs text-slate-400">
                    No user accounts match your current filter or search query.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Create / Edit User Modal */}
      {isUserModalOpen && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl shadow-2xl max-w-lg w-full p-6 space-y-5 border border-slate-200 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2 font-black text-slate-900 text-base">
                <Crown size={18} className="text-violet-600" />
                <span>{editingUser ? `Edit User — ${editingUser.name}` : 'Create New User Account'}</span>
              </div>
              <button
                type="button"
                onClick={() => setIsUserModalOpen(false)}
                className="p-1.5 text-slate-400 hover:text-slate-700 rounded-lg hover:bg-slate-100 transition cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>

            {formError && (
              <div className="p-3 bg-rose-50 border border-rose-200 text-rose-700 rounded-xl text-xs font-bold flex items-center gap-2">
                <AlertTriangle size={15} className="shrink-0" />
                <span>{formError}</span>
              </div>
            )}

            <form onSubmit={handleSaveUser} className="space-y-3.5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Account Role</label>
                  <select
                    value={formRole}
                    onChange={(e) =>
                      handleRoleChangeInModal(e.target.value as 'admin' | 'head_nurse' | 'nurse_supervisor' | 'staff')
                    }
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-900 outline-none focus:ring-2 focus:ring-violet-500"
                  >
                    <option value="admin">System Admin (Full Control)</option>
                    <option value="head_nurse">Head Nurse (HN)</option>
                    <option value="nurse_supervisor">Nurse Supervisor (NS)</option>
                    <option value="staff">Ward Staff (SN / MSA)</option>
                  </select>
                </div>

                {formRole === 'staff' && (
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">Staff Designation</label>
                    <select
                      value={formDesignation}
                      onChange={(e) => setFormDesignation(e.target.value as 'SN' | 'MSA')}
                      className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-900 outline-none focus:ring-2 focus:ring-violet-500"
                    >
                      <option value="SN">Staff Nurse (SN)</option>
                      <option value="MSA">Medical Service Aid (MSA)</option>
                    </select>
                  </div>
                )}
              </div>

              {formRole === 'staff' && (
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Link to Ward Staff Roster Member (Optional)
                  </label>
                  <select
                    value={formStaffMemberId}
                    onChange={(e) => handleLinkStaffSelection(e.target.value)}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-900 outline-none focus:ring-2 focus:ring-violet-500"
                  >
                    <option value="">— Not linked / standalone staff account —</option>
                    {staff.map(s => (
                      <option key={s.id} value={s.id}>
                        {s.name} ({s.id})
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Full Name</label>
                <input
                  type="text"
                  value={formName}
                  onChange={(e) => setFormName(e.target.value)}
                  placeholder="e.g. Dr. Fatima Al-Kooheji"
                  className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs font-semibold text-slate-900 outline-none focus:ring-2 focus:ring-violet-500"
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
                  className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs font-semibold text-slate-900 outline-none focus:ring-2 focus:ring-violet-500"
                  required
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Job Title</label>
                <input
                  type="text"
                  value={formJobTitle}
                  onChange={(e) => setFormJobTitle(e.target.value)}
                  placeholder={`e.g. Nurse Supervisor (NS - ${ward.code})`}
                  className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs font-semibold text-slate-900 outline-none focus:ring-2 focus:ring-violet-500"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">License #</label>
                  <input
                    type="text"
                    value={formLicense}
                    onChange={(e) => setFormLicense(e.target.value)}
                    placeholder="Optional"
                    className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs font-mono text-slate-900 outline-none focus:ring-2 focus:ring-violet-500"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">License Expiry</label>
                  <input
                    type="date"
                    value={formLicenseExpiry}
                    onChange={(e) => setFormLicenseExpiry(e.target.value)}
                    className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs text-slate-900 outline-none focus:ring-2 focus:ring-violet-500"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Phone (Optional)</label>
                  <input
                    type="text"
                    value={formPhone}
                    onChange={(e) => setFormPhone(e.target.value)}
                    placeholder="e.g. 39001122"
                    className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs text-slate-900 outline-none focus:ring-2 focus:ring-violet-500"
                  />
                </div>

                {!editingUser && (
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">
                      Initial Password (Default: {DEFAULT_INITIAL_PASSWORD})
                    </label>
                    <input
                      type="text"
                      value={formInitialPassword}
                      onChange={(e) => setFormInitialPassword(e.target.value)}
                      placeholder={`Leave blank for ${DEFAULT_INITIAL_PASSWORD}`}
                      className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs font-mono text-slate-900 outline-none focus:ring-2 focus:ring-violet-500"
                    />
                  </div>
                )}
              </div>

              {formRole === 'staff' && (
                <label className="flex items-center gap-2.5 p-3 rounded-xl bg-amber-50/70 border border-amber-200 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={formApprover}
                    onChange={(e) => setFormApprover(e.target.checked)}
                    className="rounded text-amber-600 focus:ring-amber-500"
                  />
                  <span className="text-xs font-bold text-amber-950">
                    Authorize this staff user to approve peer duty swap requests
                  </span>
                </label>
              )}

              <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setIsUserModalOpen(false)}
                  className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-bold transition cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 bg-violet-600 hover:bg-violet-700 text-white rounded-xl text-xs font-black uppercase tracking-wider transition shadow-sm cursor-pointer"
                >
                  {editingUser ? 'Save User Changes' : 'Create User Account'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Admin Set / Reset Password Modal */}
      {passwordTargetUser && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl shadow-2xl max-w-md w-full p-6 space-y-5 border border-slate-200">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2 font-black text-slate-900 text-base">
                <KeyRound size={18} className="text-amber-600" />
                <span>Manage User Password</span>
              </div>
              <button
                type="button"
                onClick={() => setPasswordTargetUser(null)}
                className="p-1.5 text-slate-400 hover:text-slate-700 rounded-lg hover:bg-slate-100 transition cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>

            <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200">
              <div className="text-sm font-black text-slate-900">{passwordTargetUser.name}</div>
              <div className="text-xs font-mono text-slate-500">{passwordTargetUser.email}</div>
            </div>

            {passwordError && (
              <div className="p-3 bg-rose-50 border border-rose-200 text-rose-700 rounded-xl text-xs font-bold">
                {passwordError}
              </div>
            )}

            <form onSubmit={handleSetCustomPassword} className="space-y-4">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Set New Password</label>
                <input
                  type="text"
                  value={newPasswordInput}
                  onChange={(e) => setNewPasswordInput(e.target.value)}
                  placeholder="Enter new password (min 4 chars)..."
                  className="w-full px-3 py-2.5 bg-white border border-slate-200 rounded-xl text-xs font-mono font-bold text-slate-900 outline-none focus:ring-2 focus:ring-amber-500"
                />
              </div>

              <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={handleResetDefaultPassword}
                  className="px-3.5 py-2 bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 rounded-xl text-xs font-black transition cursor-pointer"
                >
                  Reset to Default ({DEFAULT_INITIAL_PASSWORD})
                </button>
                <div className="flex items-center gap-2 justify-end">
                  <button
                    type="button"
                    onClick={() => setPasswordTargetUser(null)}
                    className="px-3.5 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-bold transition cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="px-4 py-2 bg-violet-600 hover:bg-violet-700 text-white rounded-xl text-xs font-black uppercase tracking-wider transition shadow-sm cursor-pointer"
                  >
                    Save Password
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
