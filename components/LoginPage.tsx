import React, { useState, useMemo } from 'react';
import { UserAccount, WardInfo, StaffMember } from '../types';
import {
  ShieldCheck,
  UserCheck,
  Mail,
  Lock,
  ArrowRight,
  Sparkles,
  CheckCircle2,
  AlertCircle,
  Search,
  Hospital,
  ChevronRight,
  Activity,
  Crown
} from 'lucide-react';
import { PasswordAuthModal, PendingAuthUser } from './PasswordAuthModal';

interface LoginPageProps {
  users: UserAccount[];
  ward: WardInfo;
  staff: StaffMember[];
  onLoginUser: (user: UserAccount) => void;
  onLoginStaffByEmail: (email: string) => boolean;
  onLoginStaffById: (staffId: string) => boolean;
}

export const LoginPage: React.FC<LoginPageProps> = ({
  users,
  ward,
  staff,
  onLoginUser,
  onLoginStaffByEmail,
  onLoginStaffById
}) => {
  const [selectedRoleTab, setSelectedRoleTab] = useState<'admin' | 'nurse_supervisor' | 'head_nurse' | 'staff'>('admin');
  const [emailInput, setEmailInput] = useState('');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [searchTerm, setSearchTerm] = useState('');
  const [staffRoleFilter, setStaffRoleFilter] = useState<'all' | 'sn' | 'ha'>('all');
  const [pendingAuthUser, setPendingAuthUser] = useState<PendingAuthUser | null>(null);
  const [isPasswordModalOpen, setIsPasswordModalOpen] = useState(false);

  const adminUsers = useMemo(
    () => users.filter(u => u.role === 'admin'),
    [users]
  );

  const nurseSupervisorUsers = useMemo(
    () => users.filter(u => u.role === 'nurse_supervisor' || u.nurseDesignation === 'NS'),
    [users]
  );

  const headNurseUsers = useMemo(
    () => users.filter(u => u.role === 'head_nurse' || u.role === 'ward_supervisor' || u.nurseDesignation === 'HN'),
    [users]
  );

  const filteredStaffList = useMemo(() => {
    return staff.filter(s => {
      const matchesSearch =
        searchTerm === '' ||
        s.name.toLowerCase().includes(searchTerm.toLowerCase()) ||
        s.id.toLowerCase().includes(searchTerm.toLowerCase()) ||
        (s.email && s.email.toLowerCase().includes(searchTerm.toLowerCase())) ||
        (s.jobTitle && s.jobTitle.toLowerCase().includes(searchTerm.toLowerCase()));

      let matchesRole = true;
      if (staffRoleFilter === 'sn') {
        matchesRole = !s.isHa && !s.name.includes('(HA)') && !s.name.includes('(MSA)');
      } else if (staffRoleFilter === 'ha') {
        matchesRole = !!s.isHa || s.name.includes('(HA)') || s.name.includes('(MSA)');
      }

      return matchesSearch && matchesRole;
    });
  }, [staff, searchTerm, staffRoleFilter]);

  const handleEmailFormSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);
    const cleanEmail = emailInput.trim().toLowerCase();

    if (!cleanEmail) {
      setErrorMessage('Please enter your registered hospital email address or staff ID.');
      return;
    }

    const matchedUser = users.find(
      u =>
        u.email.trim().toLowerCase() === cleanEmail ||
        (u.staffMemberId && u.staffMemberId.toLowerCase() === cleanEmail)
    );

    if (matchedUser) {
      handleQuickAccountLogin(matchedUser);
      return;
    }

    const matchedStaff = staff.find(
      s =>
        (s.email && s.email.trim().toLowerCase() === cleanEmail) ||
        s.id.toLowerCase() === cleanEmail
    );

    if (matchedStaff) {
      handleQuickStaffLogin(matchedStaff);
      return;
    }

    setErrorMessage(`No account found for "${emailInput}". Please select one of the ward accounts below.`);
  };

  const handleQuickAccountLogin = (accountUser: UserAccount) => {
    setErrorMessage(null);
    if (accountUser.isDisabled) {
      setErrorMessage(`The account for ${accountUser.name} (${accountUser.email}) is currently inactive.`);
      return;
    }
    setPendingAuthUser({
      id: accountUser.id,
      name: accountUser.name,
      email: accountUser.email,
      role: accountUser.role,
      nurseDesignation: accountUser.nurseDesignation,
      jobTitle: accountUser.jobTitle,
      photoUrl: accountUser.photoUrl,
      wardName: ward.name,
      staffMemberId: accountUser.staffMemberId,
      userAccount: accountUser
    });
    setIsPasswordModalOpen(true);
  };

  const handleQuickStaffLogin = (staffMember: StaffMember) => {
    setErrorMessage(null);
    const matchedUser = users.find(
      u =>
        (staffMember.email && u.email.trim().toLowerCase() === staffMember.email.trim().toLowerCase()) ||
        (u.staffMemberId && u.staffMemberId.toLowerCase() === staffMember.id.toLowerCase())
    );
    if (staffMember.isInactive || matchedUser?.isDisabled) {
      setErrorMessage(`The account for ${staffMember.name} is currently inactive.`);
      return;
    }
    const cleanEmail = staffMember.email || (matchedUser ? matchedUser.email : `${staffMember.id.toLowerCase()}@hospitals.gov.bh`);
    setPendingAuthUser({
      id: matchedUser ? matchedUser.id : staffMember.id,
      name: staffMember.name,
      email: cleanEmail,
      role: matchedUser ? matchedUser.role : 'staff',
      nurseDesignation: matchedUser?.nurseDesignation || (staffMember.isHa ? 'MSA' : 'SN'),
      jobTitle: staffMember.jobTitle || (staffMember.isHa ? 'Medical Service Aid (MSA)' : 'Staff Nurse (SN)'),
      wardName: ward.name,
      staffMemberId: staffMember.id,
      userAccount: matchedUser,
      staffMember: staffMember
    });
    setIsPasswordModalOpen(true);
  };

  const handleSuccessAuthLogin = (authUser: PendingAuthUser) => {
    setIsPasswordModalOpen(false);
    if (authUser.userAccount) {
      onLoginUser(authUser.userAccount);
    } else if (authUser.staffMember) {
      if (authUser.staffMember.email) {
        const success = onLoginStaffByEmail(authUser.staffMember.email);
        if (success) return;
      }
      onLoginStaffById(authUser.staffMember.id);
    } else {
      const clean = authUser.email.trim().toLowerCase();
      const u = users.find(acc => acc.email.toLowerCase() === clean);
      if (u) {
        onLoginUser(u);
        return;
      }
      const s = staff.find(st => st.email?.toLowerCase() === clean || st.id.toLowerCase() === authUser.id?.toLowerCase());
      if (s) {
        if (s.email && onLoginStaffByEmail(s.email)) return;
        onLoginStaffById(s.id);
      }
    }
  };

  return (
    <div id="login-page-container" className="min-h-screen bg-gradient-to-b from-slate-900 via-slate-900 to-indigo-950 text-slate-100 flex flex-col justify-between p-4 sm:p-6 lg:p-8">
      {/* Top Bar / Ward Header */}
      <header className="max-w-6xl w-full mx-auto flex flex-col sm:flex-row items-center justify-between gap-4 py-3 border-b border-slate-800/80">
        <div className="flex items-center gap-3">
          <div className="w-11 h-11 rounded-2xl bg-indigo-600/90 border border-indigo-400/30 flex items-center justify-center shadow-lg shadow-indigo-600/30">
            <Hospital size={24} className="text-white" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <span className="text-lg font-black tracking-tight text-white">AI Staff Roster Manager</span>
              <span className="px-2 py-0.5 text-[10px] font-black uppercase tracking-wider bg-indigo-500/20 text-indigo-300 border border-indigo-500/30 rounded-md">
                {ward.wardNumber ? `Ward ${ward.wardNumber}` : ward.code}
              </span>
            </div>
            <p className="text-xs text-slate-400">{ward.name} • Single-Ward Duty Roster Portal</p>
          </div>
        </div>

        <div className="flex items-center gap-3 text-xs font-semibold text-slate-400">
          <div className="flex items-center gap-1.5 px-3 py-1 bg-slate-800/80 rounded-full border border-slate-700">
            <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse"></span>
            <span>{ward.code} Active</span>
          </div>
          <div className="flex items-center gap-1.5 px-3 py-1 bg-slate-800/80 rounded-full border border-slate-700">
            <span>{staff.length} Ward Personnel</span>
          </div>
        </div>
      </header>

      {/* Main Login Screen Content */}
      <main className="max-w-5xl w-full mx-auto my-6 sm:my-8 space-y-6">
        <div className="text-center space-y-2 max-w-2xl mx-auto">
          <div className="inline-flex items-center gap-2 px-4 py-1 rounded-full bg-indigo-500/10 border border-indigo-500/30 text-indigo-300 text-xs font-black uppercase tracking-widest">
            <Lock size={13} className="text-indigo-400" />
            {ward.name} Sign-In
          </div>
          <h1 className="text-2xl sm:text-3xl font-black text-white tracking-tight">
            Select Your Ward Role to Sign In
          </h1>
          <p className="text-xs sm:text-sm text-slate-300">
            Sign in as System Admin, Nurse Supervisor (NS), Head Nurse (HN), or Ward Staff Nurse (SN) / Medical Service Aid (MSA).
          </p>
        </div>

        {/* 4 Single-Ward Role Tabs */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {/* 0. System Admin */}
          <button
            id="role-tab-admin"
            type="button"
            onClick={() => {
              setSelectedRoleTab('admin');
              setErrorMessage(null);
            }}
            className={`p-5 rounded-3xl text-left transition-all duration-200 border relative overflow-hidden flex flex-col justify-between cursor-pointer ${
              selectedRoleTab === 'admin'
                ? 'bg-slate-800/95 border-violet-500 ring-2 ring-violet-500/50 shadow-2xl shadow-violet-600/20'
                : 'bg-slate-800/40 border-slate-700/60 hover:bg-slate-800/70 hover:border-slate-600'
            }`}
          >
            <div className="space-y-2.5">
              <div className="flex items-center justify-between">
                <div className="w-10 h-10 rounded-2xl bg-violet-500 text-white flex items-center justify-center shadow-lg shadow-violet-500/30">
                  <Crown size={20} />
                </div>
                <span className="px-2 py-0.5 text-[9px] font-black uppercase tracking-wider rounded-lg bg-violet-500/20 text-violet-300 border border-violet-500/30">
                  All Users
                </span>
              </div>
              <div>
                <h3 className="text-base font-black text-white">System Admin</h3>
                <p className="text-[11px] text-violet-200/80 mt-0.5 font-medium">Full User &amp; Ward Control</p>
              </div>
              <p className="text-xs text-slate-300 leading-relaxed">
                Create, edit, promote/demote, suspend, reset passwords, and delete all ward user accounts.
              </p>
            </div>
            <div className="mt-4 pt-3 border-t border-slate-700/60 flex items-center justify-between text-xs font-black">
              <span className={selectedRoleTab === 'admin' ? 'text-violet-400' : 'text-slate-400'}>
                {selectedRoleTab === 'admin' ? 'Selected' : 'Select'}
              </span>
              <ChevronRight size={14} className={selectedRoleTab === 'admin' ? 'text-violet-400' : 'text-slate-500'} />
            </div>
          </button>

          {/* 1. Nurse Supervisor (NS) */}
          <button
            id="role-tab-nurse-supervisor"
            type="button"
            onClick={() => {
              setSelectedRoleTab('nurse_supervisor');
              setErrorMessage(null);
            }}
            className={`p-5 rounded-3xl text-left transition-all duration-200 border relative overflow-hidden flex flex-col justify-between cursor-pointer ${
              selectedRoleTab === 'nurse_supervisor'
                ? 'bg-slate-800/95 border-cyan-500 ring-2 ring-cyan-500/50 shadow-2xl shadow-cyan-600/20'
                : 'bg-slate-800/40 border-slate-700/60 hover:bg-slate-800/70 hover:border-slate-600'
            }`}
          >
            <div className="space-y-2.5">
              <div className="flex items-center justify-between">
                <div className="w-10 h-10 rounded-2xl bg-cyan-500 text-slate-950 flex items-center justify-center shadow-lg shadow-cyan-500/30">
                  <Activity size={20} />
                </div>
                <span className="px-2 py-0.5 text-[9px] font-black uppercase tracking-wider rounded-lg bg-cyan-500/20 text-cyan-300 border border-cyan-500/30">
                  Primary Editor
                </span>
              </div>
              <div>
                <h3 className="text-base font-black text-white">Nurse Supervisor (NS)</h3>
                <p className="text-[11px] text-cyan-200/80 mt-0.5 font-medium">Shift &amp; Roster Manager</p>
              </div>
              <p className="text-xs text-slate-300 leading-relaxed">
                Full operational control: edit and generate the duty roster, manage ward staff, shift rules, and approve duty exchanges.
              </p>
            </div>
            <div className="mt-4 pt-3 border-t border-slate-700/60 flex items-center justify-between text-xs font-black">
              <span className={selectedRoleTab === 'nurse_supervisor' ? 'text-cyan-400' : 'text-slate-400'}>
                {selectedRoleTab === 'nurse_supervisor' ? 'Selected' : 'Select'}
              </span>
              <ChevronRight size={14} className={selectedRoleTab === 'nurse_supervisor' ? 'text-cyan-400' : 'text-slate-500'} />
            </div>
          </button>

          {/* 2. Head Nurse (HN) */}
          <button
            id="role-tab-head-nurse"
            type="button"
            onClick={() => {
              setSelectedRoleTab('head_nurse');
              setErrorMessage(null);
            }}
            className={`p-5 rounded-3xl text-left transition-all duration-200 border relative overflow-hidden flex flex-col justify-between cursor-pointer ${
              selectedRoleTab === 'head_nurse'
                ? 'bg-slate-800/95 border-amber-500 ring-2 ring-amber-500/50 shadow-2xl shadow-amber-600/20'
                : 'bg-slate-800/40 border-slate-700/60 hover:bg-slate-800/70 hover:border-slate-600'
            }`}
          >
            <div className="space-y-2.5">
              <div className="flex items-center justify-between">
                <div className="w-10 h-10 rounded-2xl bg-amber-500 text-slate-950 flex items-center justify-center shadow-lg shadow-amber-500/30">
                  <ShieldCheck size={20} />
                </div>
                <span className="px-2 py-0.5 text-[9px] font-black uppercase tracking-wider rounded-lg bg-amber-500/20 text-amber-300 border border-amber-500/30">
                  Ward In-Charge
                </span>
              </div>
              <div>
                <h3 className="text-base font-black text-white">Head Nurse (HN)</h3>
                <p className="text-[11px] text-amber-200/80 mt-0.5 font-medium">{ward.code} Ward Oversight &amp; NS Control</p>
              </div>
              <p className="text-xs text-slate-300 leading-relaxed">
                View ward manpower, table grid duty roster, and on-call list, plus edit, delete, or replace Nurse Supervisors (NS).
              </p>
            </div>
            <div className="mt-4 pt-3 border-t border-slate-700/60 flex items-center justify-between text-xs font-black">
              <span className={selectedRoleTab === 'head_nurse' ? 'text-amber-400' : 'text-slate-400'}>
                {selectedRoleTab === 'head_nurse' ? 'Selected' : 'Select'}
              </span>
              <ChevronRight size={14} className={selectedRoleTab === 'head_nurse' ? 'text-amber-400' : 'text-slate-500'} />
            </div>
          </button>

          {/* 3. Staff Nurse (SN) / MSA */}
          <button
            id="role-tab-staff"
            type="button"
            onClick={() => {
              setSelectedRoleTab('staff');
              setErrorMessage(null);
            }}
            className={`p-5 rounded-3xl text-left transition-all duration-200 border relative overflow-hidden flex flex-col justify-between cursor-pointer ${
              selectedRoleTab === 'staff'
                ? 'bg-slate-800/95 border-emerald-500 ring-2 ring-emerald-500/50 shadow-2xl shadow-emerald-600/20'
                : 'bg-slate-800/40 border-slate-700/60 hover:bg-slate-800/70 hover:border-slate-600'
            }`}
          >
            <div className="space-y-2.5">
              <div className="flex items-center justify-between">
                <div className="w-10 h-10 rounded-2xl bg-emerald-500 text-slate-950 flex items-center justify-center shadow-lg shadow-emerald-500/30">
                  <UserCheck size={20} />
                </div>
                <span className="px-2 py-0.5 text-[9px] font-black uppercase tracking-wider rounded-lg bg-emerald-500/20 text-emerald-300 border border-emerald-500/30">
                  Staff Portal
                </span>
              </div>
              <div>
                <h3 className="text-base font-black text-white">Staff Nurse (SN) / MSA</h3>
                <p className="text-[11px] text-emerald-200/80 mt-0.5 font-medium">Frontline Ward Personnel</p>
              </div>
              <p className="text-xs text-slate-300 leading-relaxed">
                Access your personal monthly duty card, submit shift requests and peer-to-peer swaps, and view the ward roster.
              </p>
            </div>
            <div className="mt-4 pt-3 border-t border-slate-700/60 flex items-center justify-between text-xs font-black">
              <span className={selectedRoleTab === 'staff' ? 'text-emerald-400' : 'text-slate-400'}>
                {selectedRoleTab === 'staff' ? 'Selected' : 'Select'}
              </span>
              <ChevronRight size={14} className={selectedRoleTab === 'staff' ? 'text-emerald-400' : 'text-slate-500'} />
            </div>
          </button>
        </div>

        {/* Selected Role Interactive Portal Card */}
        <div className="bg-slate-800/90 rounded-[2.5rem] border border-slate-700/80 p-5 sm:p-7 shadow-2xl backdrop-blur-xl space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-5 border-b border-slate-700">
            <div className="flex items-center gap-3">
              <div
                className={`w-10 h-10 rounded-2xl flex items-center justify-center ${
                  selectedRoleTab === 'admin'
                    ? 'bg-violet-500 text-white'
                    : selectedRoleTab === 'nurse_supervisor'
                    ? 'bg-cyan-500 text-slate-950'
                    : selectedRoleTab === 'head_nurse'
                    ? 'bg-amber-500 text-slate-950'
                    : 'bg-emerald-500 text-slate-950'
                }`}
              >
                {selectedRoleTab === 'admin' && <Crown size={20} />}
                {selectedRoleTab === 'nurse_supervisor' && <Activity size={20} />}
                {selectedRoleTab === 'head_nurse' && <ShieldCheck size={20} />}
                {selectedRoleTab === 'staff' && <UserCheck size={20} />}
              </div>
              <div>
                <h2 className="text-lg sm:text-xl font-black text-white">
                  {selectedRoleTab === 'admin' && `System Admin — ${ward.code}`}
                  {selectedRoleTab === 'nurse_supervisor' && `Nurse Supervisor (NS) — ${ward.code}`}
                  {selectedRoleTab === 'head_nurse' && `Head Nurse (HN) — ${ward.code}`}
                  {selectedRoleTab === 'staff' && `Ward Staff (SN / MSA) — ${ward.code}`}
                </h2>
                <p className="text-xs text-slate-400">
                  {selectedRoleTab === 'admin' && 'Sign in with your System Admin account to control all ward users'}
                  {selectedRoleTab === 'nurse_supervisor' && 'Select your Nurse Supervisor profile or enter your hospital email'}
                  {selectedRoleTab === 'head_nurse' && 'Select your Head Nurse profile or enter your hospital email'}
                  {selectedRoleTab === 'staff' && 'Select your name from the ward staff roster or enter Staff ID / email'}
                </p>
              </div>
            </div>

            <form onSubmit={handleEmailFormSubmit} className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
              <div className="relative min-w-[220px]">
                <input
                  type="text"
                  value={emailInput}
                  onChange={(e) => {
                    setEmailInput(e.target.value);
                    setErrorMessage(null);
                  }}
                  placeholder={selectedRoleTab === 'staff' ? 'Enter Staff ID or Email...' : 'Enter Hospital Email...'}
                  className="w-full pl-9 pr-3 py-2.5 bg-slate-900/90 border border-slate-700 rounded-xl text-xs text-white placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
                <Mail size={14} className="absolute left-3 top-3 text-slate-400" />
              </div>
              <button
                type="submit"
                className="px-4 py-2.5 bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-black uppercase tracking-wider rounded-xl transition shadow-md flex items-center justify-center gap-1.5 shrink-0 cursor-pointer"
              >
                <span>Sign In</span>
                <ArrowRight size={14} />
              </button>
            </form>
          </div>

          {errorMessage && (
            <div className="p-4 bg-rose-500/10 border border-rose-500/30 text-rose-300 rounded-2xl text-xs font-semibold flex items-start gap-2.5">
              <AlertCircle size={16} className="shrink-0 mt-0.5 text-rose-400" />
              <span>{errorMessage}</span>
            </div>
          )}

          {/* TAB 0: SYSTEM ADMIN */}
          {selectedRoleTab === 'admin' && (
            <div className="space-y-4">
              <span className="text-xs font-black uppercase tracking-wider text-violet-300 flex items-center gap-1.5">
                <Sparkles size={14} className="text-violet-400" />
                {ward.code} System Administrator Accounts (1-Click Sign In):
              </span>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {adminUsers.map((adm) => (
                  <div
                    key={adm.id}
                    className="p-5 rounded-2xl bg-slate-900/70 border border-violet-500/30 hover:border-violet-400 transition-all flex flex-col justify-between space-y-4"
                  >
                    <div className="flex items-center gap-3">
                      <div className="w-12 h-12 rounded-2xl bg-violet-600/30 border border-violet-500/40 text-violet-200 flex items-center justify-center font-black text-sm">
                        <Crown size={22} />
                      </div>
                      <div>
                        <div className="flex items-center gap-2 flex-wrap">
                          <h4 className="font-extrabold text-sm text-white">{adm.name}</h4>
                          <span className="px-2 py-0.5 text-[9px] font-black uppercase rounded bg-violet-500/20 text-violet-300 border border-violet-500/40">
                            ADMIN
                          </span>
                          {adm.isDisabled && (
                            <span className="px-2 py-0.5 text-[9px] font-black uppercase rounded bg-rose-500/20 text-rose-300 border border-rose-500/40">
                              INACTIVE
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-violet-200/80 font-medium">{adm.jobTitle || 'System Administrator'}</p>
                        <p className="text-[11px] font-mono text-slate-400">{adm.email}</p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleQuickAccountLogin(adm)}
                      className={`w-full py-2.5 text-xs font-black uppercase tracking-wider rounded-xl transition flex items-center justify-center gap-2 shadow-lg cursor-pointer ${
                        adm.isDisabled
                          ? 'bg-slate-700 text-slate-300 hover:bg-slate-600'
                          : 'bg-violet-600 hover:bg-violet-500 text-white shadow-violet-600/20'
                      }`}
                    >
                      <CheckCircle2 size={14} />
                      {adm.isDisabled ? 'Account Inactive' : `Sign In as ${adm.name}`}
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* TAB 1: NURSE SUPERVISORS */}
          {selectedRoleTab === 'nurse_supervisor' && (
            <div className="space-y-4">
              <span className="text-xs font-black uppercase tracking-wider text-cyan-300 flex items-center gap-1.5">
                <Sparkles size={14} className="text-cyan-400" />
                {ward.code} Nurse Supervisors (1-Click Sign In):
              </span>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {nurseSupervisorUsers.map((ns) => (
                  <div
                    key={ns.id}
                    className="p-5 rounded-2xl bg-slate-900/70 border border-cyan-500/30 hover:border-cyan-400 transition-all flex flex-col justify-between space-y-4"
                  >
                    <div className="flex items-center gap-3">
                      {ns.photoUrl ? (
                        <img src={ns.photoUrl} alt={ns.name} className="w-12 h-12 rounded-2xl object-cover border border-cyan-400/40" />
                      ) : (
                        <div className="w-12 h-12 rounded-2xl bg-cyan-600/30 border border-cyan-500/40 text-cyan-300 flex items-center justify-center font-black text-sm">
                          {ns.name.slice(0, 2).toUpperCase()}
                        </div>
                      )}
                      <div>
                        <div className="flex items-center gap-2 flex-wrap">
                          <h4 className="font-extrabold text-sm text-white">{ns.name}</h4>
                          <span className="px-2 py-0.5 text-[9px] font-black uppercase rounded bg-cyan-500/20 text-cyan-300 border border-cyan-500/40">
                            NS
                          </span>
                          {ns.isDisabled && (
                            <span className="px-2 py-0.5 text-[9px] font-black uppercase rounded bg-rose-500/20 text-rose-300 border border-rose-500/40">
                              INACTIVE
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-cyan-200/80 font-medium">{ns.jobTitle || 'Nurse Supervisor'}</p>
                        <p className="text-[11px] font-mono text-slate-400">{ns.email}</p>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => handleQuickAccountLogin(ns)}
                      className={`w-full py-3 rounded-xl font-black text-xs uppercase tracking-wider transition shadow-lg flex items-center justify-center gap-2 cursor-pointer ${
                        ns.isDisabled
                          ? 'bg-slate-700 text-slate-300 hover:bg-slate-600'
                          : 'bg-cyan-600 hover:bg-cyan-500 text-white'
                      }`}
                    >
                      <CheckCircle2 size={15} />
                      {ns.isDisabled ? 'Account Inactive' : `Sign In as ${ns.name.split(' ')[0]} (NS)`}
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* TAB 2: HEAD NURSE */}
          {selectedRoleTab === 'head_nurse' && (
            <div className="space-y-4">
              <span className="text-xs font-black uppercase tracking-wider text-amber-300 flex items-center gap-1.5">
                <Sparkles size={14} className="text-amber-400" />
                {ward.code} Head Nurse Account (1-Click Sign In):
              </span>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {headNurseUsers.map((hn) => (
                  <div
                    key={hn.id}
                    className="p-5 rounded-2xl bg-slate-900/70 border border-amber-500/30 hover:border-amber-400 transition-all flex flex-col justify-between space-y-4"
                  >
                    <div className="flex items-center gap-3">
                      {hn.photoUrl ? (
                        <img src={hn.photoUrl} alt={hn.name} className="w-12 h-12 rounded-2xl object-cover border border-amber-400/40" />
                      ) : (
                        <div className="w-12 h-12 rounded-2xl bg-amber-600/30 border border-amber-500/40 text-amber-300 flex items-center justify-center font-black text-sm">
                          {hn.name.slice(0, 2).toUpperCase()}
                        </div>
                      )}
                      <div>
                        <div className="flex items-center gap-2 flex-wrap">
                          <h4 className="font-extrabold text-sm text-white">{hn.name}</h4>
                          <span className="px-2 py-0.5 text-[9px] font-black uppercase rounded bg-amber-500/20 text-amber-300 border border-amber-500/40">
                            HN
                          </span>
                          {hn.isDisabled && (
                            <span className="px-2 py-0.5 text-[9px] font-black uppercase rounded bg-rose-500/20 text-rose-300 border border-rose-500/40">
                              INACTIVE
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-amber-200/80 font-medium">{hn.jobTitle || 'Head Nurse (Ward In-Charge)'}</p>
                        <p className="text-[11px] font-mono text-slate-400">{hn.email}</p>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => handleQuickAccountLogin(hn)}
                      className={`w-full py-3 rounded-xl font-black text-xs uppercase tracking-wider transition shadow-lg flex items-center justify-center gap-2 cursor-pointer ${
                        hn.isDisabled
                          ? 'bg-slate-700 text-slate-300 hover:bg-slate-600'
                          : 'bg-amber-500 hover:bg-amber-400 text-slate-950'
                      }`}
                    >
                      <CheckCircle2 size={15} />
                      {hn.isDisabled ? 'Account Inactive' : `Sign In as ${hn.name.split(' ')[0]} (HN)`}
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* TAB 3: STAFF NURSE / MSA */}
          {selectedRoleTab === 'staff' && (
            <div className="space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-center gap-1.5 text-xs font-bold">
                  <button
                    type="button"
                    onClick={() => setStaffRoleFilter('all')}
                    className={`px-3 py-1.5 rounded-xl transition cursor-pointer ${
                      staffRoleFilter === 'all' ? 'bg-emerald-600 text-white' : 'bg-slate-900 text-slate-400 hover:text-white'
                    }`}
                  >
                    All ({staff.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setStaffRoleFilter('sn')}
                    className={`px-3 py-1.5 rounded-xl transition cursor-pointer ${
                      staffRoleFilter === 'sn' ? 'bg-emerald-600 text-white' : 'bg-slate-900 text-slate-400 hover:text-white'
                    }`}
                  >
                    Staff Nurses
                  </button>
                  <button
                    type="button"
                    onClick={() => setStaffRoleFilter('ha')}
                    className={`px-3 py-1.5 rounded-xl transition cursor-pointer ${
                      staffRoleFilter === 'ha' ? 'bg-purple-600 text-white' : 'bg-slate-900 text-slate-400 hover:text-white'
                    }`}
                  >
                    MSA Staff
                  </button>
                </div>

                <div className="relative">
                  <input
                    type="text"
                    value={searchTerm}
                    onChange={(e) => setSearchTerm(e.target.value)}
                    placeholder="Search name, ID, email..."
                    className="w-full sm:w-64 pl-8 pr-3 py-2 bg-slate-900/90 border border-slate-700 rounded-xl text-xs text-white placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  />
                  <Search size={13} className="absolute left-2.5 top-2.5 text-slate-400" />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 max-h-80 overflow-y-auto pr-1">
                {filteredStaffList.map((member) => {
                  const isHa = !!member.isHa || member.name.includes('(MSA)') || member.name.includes('(HA)');
                  const linkedUser = users.find(
                    u =>
                      (member.email && u.email.trim().toLowerCase() === member.email.trim().toLowerCase()) ||
                      (u.staffMemberId && u.staffMemberId.toLowerCase() === member.id.toLowerCase())
                  );
                  const isInactive = !!member.isInactive || !!linkedUser?.isDisabled;
                  return (
                    <button
                      key={member.id}
                      type="button"
                      onClick={() => handleQuickStaffLogin(member)}
                      className={`p-3.5 rounded-2xl border text-left transition flex items-center justify-between gap-2 group cursor-pointer ${
                        isInactive
                          ? 'bg-slate-900/40 border-rose-500/40 opacity-65'
                          : 'bg-slate-900/70 hover:bg-slate-900 border-slate-700/70 hover:border-emerald-500/60'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="font-extrabold text-xs text-white truncate group-hover:text-emerald-300">
                            {member.name}
                          </span>
                          <span
                            className={`px-1.5 py-0.5 text-[8px] font-black uppercase rounded ${
                              isHa ? 'bg-purple-500/20 text-purple-300' : 'bg-emerald-500/20 text-emerald-300'
                            }`}
                          >
                            {isHa ? 'MSA' : 'SN'}
                          </span>
                          {isInactive && (
                            <span className="px-1.5 py-0.5 text-[8px] font-black uppercase rounded bg-rose-500/20 text-rose-300 border border-rose-500/40">
                              INACTIVE
                            </span>
                          )}
                        </div>
                        <p className="text-[10px] text-slate-400 truncate mt-0.5">
                          {member.id} • {member.jobTitle || (isHa ? 'Medical Service Aid' : 'Staff Nurse')}
                        </p>
                      </div>
                      <ArrowRight size={14} className="text-slate-500 group-hover:text-emerald-400 shrink-0" />
                    </button>
                  );
                })}
                {filteredStaffList.length === 0 && (
                  <div className="col-span-full py-8 text-center text-xs text-slate-400">
                    No ward staff match your search filter.
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </main>

      <footer className="max-w-6xl w-full mx-auto text-center text-[11px] text-slate-500 py-3 border-t border-slate-800/80">
        {ward.name} ({ward.code}) • Single-Ward Clinical Duty Scheduling Portal
      </footer>

      <PasswordAuthModal
        isOpen={isPasswordModalOpen}
        onClose={() => setIsPasswordModalOpen(false)}
        targetUser={pendingAuthUser}
        onSuccessLogin={handleSuccessAuthLogin}
      />
    </div>
  );
};
