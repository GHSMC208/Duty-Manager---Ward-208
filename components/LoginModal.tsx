import React, { useState } from 'react';
import { UserAccount, WardInfo, StaffMember } from '../types';
import {
  Shield,
  ShieldCheck,
  UserCheck,
  Mail,
  Sparkles,
  AlertCircle,
  ArrowRight,
  X,
  CheckCircle2,
  Lock,
  Activity,
  Search
} from 'lucide-react';
import { PasswordAuthModal, PendingAuthUser } from './PasswordAuthModal';

interface LoginModalProps {
  isOpen: boolean;
  onClose: () => void;
  users: UserAccount[];
  ward: WardInfo;
  staff: StaffMember[];
  onLoginUser: (user: UserAccount) => void;
  onLoginStaffByEmail: (email: string) => boolean;
  onLoginStaffById?: (staffId: string) => boolean;
  currentUser?: UserAccount;
}

export const LoginModal: React.FC<LoginModalProps> = ({
  isOpen,
  onClose,
  users,
  ward,
  staff,
  onLoginUser,
  onLoginStaffByEmail,
  onLoginStaffById,
  currentUser
}) => {
  const [inputEmail, setInputEmail] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [activeFilter, setActiveFilter] = useState<'all' | 'admin' | 'nurse_supervisor' | 'head_nurse' | 'staff'>('all');
  const [modalSearch, setModalSearch] = useState('');
  const [pendingAuthUser, setPendingAuthUser] = useState<PendingAuthUser | null>(null);
  const [isPasswordModalOpen, setIsPasswordModalOpen] = useState(false);

  if (!isOpen) return null;

  const handleQuickEmailLogin = (email: string) => {
    setErrorMsg(null);
    const clean = email.trim().toLowerCase();
    const matchedUser = users.find(u => u.email.trim().toLowerCase() === clean);
    if (matchedUser) {
      if (matchedUser.isDisabled) {
        setErrorMsg(`Account for ${matchedUser.name} is currently inactive.`);
        return;
      }
      setPendingAuthUser({
        id: matchedUser.id,
        name: matchedUser.name,
        email: matchedUser.email,
        role: matchedUser.role,
        nurseDesignation: matchedUser.nurseDesignation,
        jobTitle: matchedUser.jobTitle,
        photoUrl: matchedUser.photoUrl,
        wardName: ward.name,
        staffMemberId: matchedUser.staffMemberId,
        userAccount: matchedUser
      });
      setIsPasswordModalOpen(true);
      return;
    }

    const matchedStaff = staff.find(
      s =>
        (s.email && s.email.trim().toLowerCase() === clean) ||
        s.id.toLowerCase() === clean
    );
    if (matchedStaff) {
      const linkedUser = users.find(
        u =>
          (u.staffMemberId && u.staffMemberId.toLowerCase() === matchedStaff.id.toLowerCase()) ||
          (matchedStaff.email && u.email.trim().toLowerCase() === matchedStaff.email.trim().toLowerCase())
      );
      if (matchedStaff.isInactive || linkedUser?.isDisabled) {
        setErrorMsg(`Account for ${matchedStaff.name} is currently inactive.`);
        return;
      }
      setPendingAuthUser({
        id: matchedStaff.id,
        name: matchedStaff.name,
        email: matchedStaff.email || `${matchedStaff.id.toLowerCase()}@hospitals.gov.bh`,
        role: 'staff',
        nurseDesignation: matchedStaff.isHa ? 'MSA' : 'SN',
        jobTitle: matchedStaff.jobTitle || (matchedStaff.isHa ? 'Medical Service Aid' : 'Staff Nurse'),
        wardName: ward.name,
        staffMemberId: matchedStaff.id,
        staffMember: matchedStaff
      });
      setIsPasswordModalOpen(true);
      return;
    }

    setErrorMsg(`No ward account found for "${email}". Please select from the list below.`);
  };

  const handleEmailSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    const clean = inputEmail.trim().toLowerCase();

    if (!clean) {
      setErrorMsg('Please enter your registered email address or Staff ID.');
      return;
    }

    handleQuickEmailLogin(clean);
  };

  const handleSuccessAuthLogin = (authUser: PendingAuthUser) => {
    setIsPasswordModalOpen(false);
    if (authUser.userAccount) {
      onLoginUser(authUser.userAccount);
      onClose();
    } else if (authUser.staffMember) {
      if (authUser.staffMember.email) {
        const success = onLoginStaffByEmail(authUser.staffMember.email);
        if (success) {
          onClose();
          return;
        }
      }
      if (onLoginStaffById) {
        onLoginStaffById(authUser.staffMember.id);
      }
      onClose();
    } else {
      const clean = authUser.email.trim().toLowerCase();
      const u = users.find(acc => acc.email.toLowerCase() === clean);
      if (u) {
        onLoginUser(u);
        onClose();
        return;
      }
      const s = staff.find(st => st.email?.toLowerCase() === clean || st.id.toLowerCase() === authUser.id?.toLowerCase());
      if (s) {
        if (s.email && onLoginStaffByEmail(s.email)) {
          onClose();
          return;
        }
        if (onLoginStaffById) onLoginStaffById(s.id);
        onClose();
      }
    }
  };

  const registeredAccounts: Array<{
    name: string;
    email: string;
    role: 'admin' | 'nurse_supervisor' | 'head_nurse' | 'staff';
    detail: string;
    badge: string;
    color: string;
    isDisabled?: boolean;
  }> = [];

  users.forEach(u => {
    if (u.role === 'admin') {
      registeredAccounts.push({
        name: u.name,
        email: u.email,
        role: 'admin',
        detail: `System Admin • All Users & ${ward.code} Control`,
        badge: 'System Admin',
        color: 'bg-violet-100 text-violet-800 border-violet-300',
        isDisabled: u.isDisabled
      });
    } else if (u.role === 'nurse_supervisor' || u.nurseDesignation === 'NS') {
      registeredAccounts.push({
        name: u.name,
        email: u.email,
        role: 'nurse_supervisor',
        detail: `Nurse Supervisor (NS) • ${ward.code} Roster Editor`,
        badge: 'Nurse Supervisor (NS)',
        color: 'bg-cyan-100 text-cyan-800 border-cyan-200',
        isDisabled: u.isDisabled
      });
    } else if (u.role === 'head_nurse' || u.role === 'ward_supervisor' || u.nurseDesignation === 'HN') {
      registeredAccounts.push({
        name: u.name,
        email: u.email,
        role: 'head_nurse',
        detail: `Head Nurse (HN) • ${ward.code} View Ward & Manage NS`,
        badge: 'Head Nurse (HN)',
        color: 'bg-amber-100 text-amber-800 border-amber-200',
        isDisabled: u.isDisabled
      });
    } else if (u.role === 'staff') {
      const isMsa = u.nurseDesignation === 'MSA' || u.nurseDesignation === 'HA';
      registeredAccounts.push({
        name: u.name,
        email: u.email,
        role: 'staff',
        detail: `${u.jobTitle || (isMsa ? 'Medical Service Aid (MSA)' : 'Staff Nurse')}${u.staffMemberId ? ` (${u.staffMemberId})` : ''}`,
        badge: isMsa ? 'MSA' : 'Staff Nurse (SN)',
        color: isMsa ? 'bg-purple-100 text-purple-800 border-purple-200' : 'bg-emerald-100 text-emerald-800 border-emerald-200',
        isDisabled: u.isDisabled
      });
    }
  });

  staff.forEach(s => {
    const emailToUse = s.email || `${s.id.toLowerCase()}@hospitals.gov.bh`;
    if (!registeredAccounts.some(a => a.email.toLowerCase() === emailToUse.toLowerCase())) {
      const isHa = !!s.isHa || s.name.includes('(HA)') || s.name.includes('(MSA)');
      registeredAccounts.push({
        name: s.name,
        email: emailToUse,
        role: 'staff',
        detail: `${isHa ? 'Medical Service Aid (MSA)' : s.isSenior ? 'Senior Staff Nurse' : 'Staff Nurse'} (${s.id})`,
        badge: isHa ? 'MSA' : 'Staff Nurse (SN)',
        color: isHa ? 'bg-purple-100 text-purple-800 border-purple-200' : 'bg-emerald-100 text-emerald-800 border-emerald-200',
        isDisabled: !!s.isInactive
      });
    }
  });

  const filteredAccounts = registeredAccounts.filter(acc => {
    if (activeFilter !== 'all' && acc.role !== activeFilter) return false;

    if (modalSearch.trim()) {
      const q = modalSearch.toLowerCase().trim();
      return (
        acc.name.toLowerCase().includes(q) ||
        acc.email.toLowerCase().includes(q) ||
        acc.detail.toLowerCase().includes(q)
      );
    }
    return true;
  });

  return (
    <div className="fixed inset-0 bg-slate-900/80 backdrop-blur-md z-50 flex items-center justify-center p-4 overflow-y-auto">
      <div className="bg-white rounded-[2.5rem] p-5 sm:p-7 max-w-2xl w-full shadow-2xl border border-slate-100 space-y-5 relative my-6">
        <button
          onClick={onClose}
          className="absolute top-5 right-5 w-8 h-8 bg-slate-100 hover:bg-slate-200 text-slate-500 hover:text-slate-800 rounded-full flex items-center justify-center transition font-bold cursor-pointer"
        >
          <X size={16} />
        </button>

        <div className="space-y-1.5">
          <div className="inline-flex items-center gap-2 px-3 py-1 bg-indigo-50 border border-indigo-100 rounded-full text-indigo-700 text-[10px] font-black uppercase tracking-widest">
            <Lock size={12} className="text-indigo-600" />
            {ward.code} Account Switcher
          </div>
          <h2 className="text-xl sm:text-2xl font-black text-slate-900 tracking-tight">Switch Active User</h2>
          <p className="text-xs text-slate-500 leading-relaxed">
            Switch between {ward.name} accounts: Nurse Supervisor (NS), Head Nurse (HN), or Staff Nurse / MSA.
          </p>
        </div>

        <form onSubmit={handleEmailSubmit} className="space-y-3 bg-slate-50/80 p-4 rounded-2xl border border-slate-200/80">
          <div>
            <label className="block text-xs font-black uppercase text-slate-800 mb-1 flex items-center gap-1.5">
              <Mail size={13} className="text-indigo-600" />
              Email or Staff ID <span className="text-rose-500">*</span>
            </label>
            <div className="relative">
              <input
                type="text"
                value={inputEmail}
                onChange={(e) => {
                  setInputEmail(e.target.value);
                  setErrorMsg(null);
                }}
                placeholder="e.g. admin@hospitals.gov.bh, rachel.ns.ccu1@hospitals.gov.bh"
                className="w-full pl-9 pr-4 py-2.5 bg-white border border-slate-200 rounded-xl text-xs font-bold text-slate-900 focus:ring-2 focus:ring-indigo-600 outline-none shadow-sm placeholder:text-slate-400 placeholder:font-normal"
              />
              <Mail size={14} className="absolute left-3 top-3 text-slate-400" />
            </div>
          </div>

          {errorMsg && (
            <div className="p-3 bg-rose-50 border border-rose-200 text-rose-700 rounded-xl text-xs font-semibold flex items-start gap-2">
              <AlertCircle size={14} className="shrink-0 mt-0.5 text-rose-600" />
              <span>{errorMsg}</span>
            </div>
          )}

          <button
            type="submit"
            className="w-full py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-black uppercase tracking-wider transition shadow-md flex items-center justify-center gap-2 cursor-pointer"
          >
            <span>Authenticate &amp; Switch Session</span>
            <ArrowRight size={14} />
          </button>
        </form>

        <div className="space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <span className="text-[11px] font-black uppercase tracking-wider text-slate-600 flex items-center gap-1.5">
              <Sparkles size={13} className="text-indigo-600" />
              Ward Accounts Directory:
            </span>

            <div className="relative">
              <input
                type="text"
                value={modalSearch}
                onChange={(e) => setModalSearch(e.target.value)}
                placeholder="Search account..."
                className="pl-7 pr-3 py-1 bg-slate-100 border border-slate-200 rounded-lg text-xs text-slate-800 placeholder:text-slate-400 focus:outline-none focus:ring-1 focus:ring-indigo-500 w-36 sm:w-44"
              />
              <Search size={11} className="absolute left-2 top-2 text-slate-400" />
            </div>
          </div>

          <div className="flex flex-wrap gap-1 bg-slate-100 p-1 rounded-xl text-[11px] font-bold text-slate-600">
            <button
              onClick={() => setActiveFilter('all')}
              className={`flex-1 min-w-[50px] py-1 px-2 rounded-lg transition text-center cursor-pointer ${
                activeFilter === 'all' ? 'bg-white text-slate-900 shadow-sm' : 'hover:text-slate-900'
              }`}
            >
              All ({registeredAccounts.length})
            </button>
            <button
              onClick={() => setActiveFilter('admin')}
              className={`flex-1 min-w-[60px] py-1 px-2 rounded-lg transition text-center cursor-pointer ${
                activeFilter === 'admin' ? 'bg-violet-600 text-white shadow-sm' : 'hover:text-slate-900'
              }`}
            >
              Admin
            </button>
            <button
              onClick={() => setActiveFilter('nurse_supervisor')}
              className={`flex-1 min-w-[55px] py-1 px-2 rounded-lg transition text-center cursor-pointer ${
                activeFilter === 'nurse_supervisor' ? 'bg-cyan-600 text-white shadow-sm' : 'hover:text-slate-900'
              }`}
            >
              NS
            </button>
            <button
              onClick={() => setActiveFilter('head_nurse')}
              className={`flex-1 min-w-[55px] py-1 px-2 rounded-lg transition text-center cursor-pointer ${
                activeFilter === 'head_nurse' ? 'bg-amber-600 text-white shadow-sm' : 'hover:text-slate-900'
              }`}
            >
              HN
            </button>
            <button
              onClick={() => setActiveFilter('staff')}
              className={`flex-1 min-w-[70px] py-1 px-2 rounded-lg transition text-center cursor-pointer ${
                activeFilter === 'staff' ? 'bg-emerald-600 text-white shadow-sm' : 'hover:text-slate-900'
              }`}
            >
              SN / MSA
            </button>
          </div>

          <div className="max-h-56 overflow-y-auto space-y-1.5 pr-1">
            {filteredAccounts.map((account, idx) => {
              const isCurrent = currentUser?.email?.toLowerCase() === account.email.toLowerCase();
              return (
                <button
                  key={idx}
                  onClick={() => handleQuickEmailLogin(account.email)}
                  className={`w-full p-2.5 border rounded-xl text-left transition flex items-center justify-between group cursor-pointer ${
                    isCurrent
                      ? 'bg-indigo-50/80 border-indigo-300'
                      : account.isDisabled
                      ? 'bg-rose-50/40 border-rose-200/70 opacity-75'
                      : 'bg-slate-50 hover:bg-indigo-50/60 border-slate-200/70 hover:border-indigo-300'
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div
                      className={`w-8 h-8 rounded-lg flex items-center justify-center font-black text-xs shrink-0 ${
                        account.role === 'admin'
                          ? 'bg-violet-600 text-white'
                          : account.role === 'nurse_supervisor'
                          ? 'bg-cyan-500 text-slate-950'
                          : account.role === 'head_nurse'
                          ? 'bg-amber-500 text-slate-950'
                          : 'bg-emerald-500 text-slate-950'
                      }`}
                    >
                      {account.role === 'admin' && <Shield size={14} />}
                      {account.role === 'nurse_supervisor' && <Activity size={14} />}
                      {account.role === 'head_nurse' && <ShieldCheck size={14} />}
                      {account.role === 'staff' && <UserCheck size={14} />}
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="font-extrabold text-xs text-slate-900 truncate group-hover:text-indigo-600">
                          {account.name}
                        </span>
                        <span className={`px-1.5 py-0.2 text-[8px] font-black uppercase rounded border ${account.color}`}>
                          {account.badge}
                        </span>
                        {account.isDisabled && (
                          <span className="px-1.5 py-0.2 text-[8px] font-black uppercase rounded bg-rose-600 text-white">
                            Inactive
                          </span>
                        )}
                        {isCurrent && (
                          <span className="px-1.5 py-0.2 text-[8px] font-black uppercase rounded bg-indigo-600 text-white">
                            Active
                          </span>
                        )}
                      </div>
                      <p className="text-[10px] text-slate-500 truncate">
                        {account.email} • {account.detail}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-1 text-[11px] font-bold text-indigo-600 opacity-0 group-hover:opacity-100 transition shrink-0">
                    <span>{account.isDisabled ? 'Locked' : 'Switch'}</span>
                    <CheckCircle2 size={13} />
                  </div>
                </button>
              );
            })}

            {filteredAccounts.length === 0 && (
              <div className="p-4 text-center text-xs text-slate-400">
                No accounts found matching this filter.
              </div>
            )}
          </div>
        </div>
      </div>

      <PasswordAuthModal
        isOpen={isPasswordModalOpen}
        onClose={() => setIsPasswordModalOpen(false)}
        targetUser={pendingAuthUser}
        onSuccessLogin={handleSuccessAuthLogin}
      />
    </div>
  );
};
