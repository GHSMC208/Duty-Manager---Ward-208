import { WardInfo, UserAccount, StaffMember } from '../types';

export const INITIAL_WARD: WardInfo = {
  id: 'ward-208-ccu',
  name: 'CCU (Cardiac Care Unit)',
  code: '208 CCU',
  wardNumber: '208',
  description: 'Ward 208 — Cardiac Care Unit for acute coronary and cardiovascular monitoring',
  headNurseId: 'usr-hn-ccu',
  headNurseName: 'David Miller',
  supervisorId: 'usr-ns-ccu1',
  supervisorName: 'Rachel Adams',
  supervisorEmail: 'rachel.ns.ccu1@hospitals.gov.bh',
  assignedNsIds: ['usr-ns-ccu1', 'usr-ns-ccu2']
};

export const INITIAL_WARDS: WardInfo[] = [INITIAL_WARD];

export const INITIAL_USERS: UserAccount[] = [
  // 0. System Administrator - Full Control Over All Users & Ward Operations
  {
    id: 'usr-admin-208',
    name: 'Ward System Admin',
    email: 'admin@hospitals.gov.bh',
    role: 'admin',
    wardId: 'ward-208-ccu',
    jobTitle: 'System Administrator (All Users Control)',
    licenseNumber: 'ADM-208-0001',
    licenseExpiry: '2030-12-31',
    isAuthorizedDutyApprover: true
  },

  // 1. Nurse Supervisors (NS) - Primary Ward Shift & Roster Managers
  {
    id: 'usr-ns-ccu1',
    name: 'Rachel Adams',
    email: 'rachel.ns.ccu1@hospitals.gov.bh',
    role: 'nurse_supervisor',
    nurseDesignation: 'NS',
    wardId: 'ward-208-ccu',
    headNurseId: 'usr-hn-ccu',
    headNurseName: 'David Miller',
    jobTitle: 'Nurse Supervisor (NS - Ward 208 CCU)',
    licenseNumber: 'NUR-NS-9101',
    licenseExpiry: '2027-04-15',
    isAuthorizedDutyApprover: true,
    photoUrl: 'https://images.unsplash.com/photo-1582750433449-648ed127bb54?auto=format&fit=crop&q=80&w=250'
  },
  {
    id: 'usr-ns-ccu2',
    name: 'Marcus Bell',
    email: 'marcus.ns.ccu2@hospitals.gov.bh',
    role: 'nurse_supervisor',
    nurseDesignation: 'NS',
    wardId: 'ward-208-ccu',
    headNurseId: 'usr-hn-ccu',
    headNurseName: 'David Miller',
    jobTitle: 'Nurse Supervisor (NS - Ward 208 CCU)',
    licenseNumber: 'NUR-NS-9102',
    licenseExpiry: '2027-05-20',
    isAuthorizedDutyApprover: true,
    photoUrl: 'https://images.unsplash.com/photo-1537368910025-700350fe46c7?auto=format&fit=crop&q=80&w=250'
  },

  // 2. Head Nurse (HN) - Ward In-Charge
  {
    id: 'usr-hn-ccu',
    name: 'David Miller',
    email: 'david.hn.ccu@hospitals.gov.bh',
    role: 'head_nurse',
    nurseDesignation: 'HN',
    wardId: 'ward-208-ccu',
    assignedSupervisorIds: ['usr-ns-ccu1', 'usr-ns-ccu2'],
    jobTitle: 'Head Nurse (Ward 208 CCU In-Charge)',
    licenseNumber: 'NUR-HN-8012',
    licenseExpiry: '2027-08-31',
    isAuthorizedDutyApprover: false,
    photoUrl: 'https://images.unsplash.com/photo-1622253692010-333f2da6031d?auto=format&fit=crop&q=80&w=250'
  },

  // 3. Front-Line Ward Staff Accounts (Staff Nurses & Medical Service Aids)
  {
    id: 'usr-staff-s001',
    name: 'Israa Jameel Ahmed',
    email: 'ialhadi@hospitals.gov.bh',
    role: 'staff',
    nurseDesignation: 'SN',
    wardId: 'ward-208-ccu',
    staffMemberId: '001008340',
    jobTitle: 'Staff Nurse (SN)',
    licenseNumber: '11323672',
    licenseExpiry: '2026-09-30',
    photoUrl: 'https://images.unsplash.com/photo-1594824813566-832f91a511ef?auto=format&fit=crop&q=80&w=250'
  },
  {
    id: 'usr-staff-s002',
    name: 'S. Mohammed Fadhel',
    email: 'sm.fadhel@hospitals.gov.bh',
    role: 'staff',
    nurseDesignation: 'SN',
    wardId: 'ward-208-ccu',
    staffMemberId: '020801007',
    jobTitle: 'Senior Staff Nurse (SN)',
    licenseNumber: '11322900',
    licenseExpiry: '2026-08-20',
    photoUrl: 'https://images.unsplash.com/photo-1537368910025-700350fe46c7?auto=format&fit=crop&q=80&w=250'
  },
  {
    id: 'usr-staff-ha1',
    name: 'Ramesh Kumar',
    email: 'ramesh.k@hospitals.gov.bh',
    role: 'staff',
    nurseDesignation: 'MSA',
    wardId: 'ward-208-ccu',
    staffMemberId: '900801001',
    jobTitle: 'Medical Service Aid (MSA)',
    photoUrl: 'https://images.unsplash.com/photo-1612349317150-e413f6a5b16d?auto=format&fit=crop&q=80&w=250'
  }
];

export const INITIAL_STAFF: StaffMember[] = [
  { id: '741006642', name: 'Ebtisam Yusuf Ali', email: 'esowayed@hospitals.gov.bh', jobTitle: 'Nursing Supervisor', isSenior: true, isMale: false, hasCaringHours: false, isWardSupervisor: true, maxMorning: 22, maxEvening: 0, maxNight: 0, maxOff: 8, phone: '37772982', licenseNumber: '11303629', licenseExpiry: '2027-08-01', licenseCardUrl: 'https://images.unsplash.com/photo-1584467735871-8e85353a8413?w=800&auto=format&fit=crop&q=80', joinDate: '2015-01-01', isAuthorizedDutyApprover: true, wardId: 'ward-208-ccu' },
  { id: '640512763', name: 'Sreelatha Premraj', email: 'sprimraj@hospitals.gov.bh', jobTitle: 'Senior Clinical Specialist', isSenior: true, isMale: false, hasCaringHours: false, maxMorning: 8, maxEvening: 8, maxNight: 8, maxOff: 8, phone: '36312115', licenseNumber: '11312115', licenseExpiry: '2027-01-10', joinDate: '2016-03-15', isAuthorizedDutyApprover: false, wardId: 'ward-208-ccu' },
  { id: '001008340', name: 'Israa Jameel Ahmed', email: 'ialhadi@hospitals.gov.bh', jobTitle: 'General Nursing Specialist', isSenior: false, isMale: false, hasCaringHours: false, maxMorning: 11, maxEvening: 5, maxNight: 7, maxOff: 8, phone: '34181228', licenseNumber: '11323672', licenseExpiry: '2026-09-30', licenseCardUrl: 'https://images.unsplash.com/photo-1576091160550-2173dba999ef?w=800&auto=format&fit=crop&q=80', joinDate: '2020-07-01', isAuthorizedDutyApprover: false, wardId: 'ward-208-ccu' },
  { id: '731122666', name: 'Mohammed Salim', email: 'mbhatti@hospitals.gov.bh', jobTitle: 'Critical Care Specialist', isSenior: true, isMale: true, hasCaringHours: false, maxMorning: 8, maxEvening: 8, maxNight: 8, maxOff: 8, phone: '36383567', licenseNumber: '11323567', licenseExpiry: '2027-05-15', joinDate: '2017-09-10', isAuthorizedDutyApprover: false, wardId: 'ward-208-ccu' },
  { id: '010801006', name: 'Ali Hasan Abbas', email: 'a.abbas@hospitals.gov.bh', jobTitle: 'General Nursing Specialist', isSenior: false, isMale: true, hasCaringHours: false, maxMorning: 10, maxEvening: 8, maxNight: 8, maxOff: 8, phone: '36676899', licenseNumber: '11322614', licenseExpiry: '2026-08-13', joinDate: '2021-02-15', isAuthorizedDutyApprover: false, wardId: 'ward-208-ccu' },
  { id: '020801007', name: 'S. Mohammed Fadhel', email: 'sm.fadhel@hospitals.gov.bh', jobTitle: 'Registered Nurse', isSenior: true, isMale: true, hasCaringHours: false, maxMorning: 9, maxEvening: 7, maxNight: 7, maxOff: 8, phone: '39482110', licenseNumber: '11322900', licenseExpiry: '2026-08-20', licenseCardUrl: 'https://images.unsplash.com/photo-1559839734-2b71ea197ec2?w=800&auto=format&fit=crop&q=80', joinDate: '2018-05-12', isAuthorizedDutyApprover: false, wardId: 'ward-208-ccu' },
  { id: '030801008', name: 'Kefaya Abdul-Kareem', email: 'kefaya.ak@hospitals.gov.bh', jobTitle: 'Registered Nurse', isSenior: true, isMale: false, hasCaringHours: true, maxMorning: 10, maxEvening: 6, maxNight: 6, maxOff: 8, phone: '38291044', licenseNumber: '11311029', licenseExpiry: '2026-02-09', joinDate: '2019-11-20', isAuthorizedDutyApprover: true, wardId: 'ward-208-ccu' },
  { id: '040801009', name: 'Fatima Al-Sayed', email: 'fatima.as@hospitals.gov.bh', jobTitle: 'Senior Staff Nurse', isSenior: true, isMale: false, hasCaringHours: false, maxMorning: 12, maxEvening: 8, maxNight: 6, maxOff: 8, phone: '39110022', licenseNumber: '11345091', licenseExpiry: '2027-11-15', joinDate: '2018-04-01', isAuthorizedDutyApprover: true, wardId: 'ward-208-ccu' },
  { id: '050801010', name: 'Zainab Mansoor', email: 'zainab.m@hospitals.gov.bh', jobTitle: 'Staff Nurse', isSenior: false, isMale: false, hasCaringHours: true, maxMorning: 10, maxEvening: 8, maxNight: 8, maxOff: 8, phone: '39221133', licenseNumber: '11356022', licenseExpiry: '2028-04-10', joinDate: '2022-06-15', isAuthorizedDutyApprover: false, wardId: 'ward-208-ccu' },
  { id: '060801011', name: 'Hussain Al-Majed', email: 'hussain.m@hospitals.gov.bh', jobTitle: 'Staff Nurse', isSenior: false, isMale: true, hasCaringHours: false, maxMorning: 12, maxEvening: 8, maxNight: 8, maxOff: 8, phone: '39332244', licenseNumber: '11367033', licenseExpiry: '2027-09-22', joinDate: '2021-08-10', isAuthorizedDutyApprover: false, wardId: 'ward-208-ccu' },
  { id: '900801001', name: '(MSA) Ramesh Kumar', email: 'ramesh.k@hospitals.gov.bh', jobTitle: 'Medical Service Aid', isHa: true, isSenior: false, isMale: true, hasCaringHours: false, maxMorning: 15, maxEvening: 10, maxNight: 8, maxOff: 8, phone: '39778899', licenseNumber: '', licenseExpiry: '', joinDate: '2020-01-15', wardId: 'ward-208-ccu' },
  { id: '900801002', name: '(MSA) Sunita Sharma', email: 'sunita.s@hospitals.gov.bh', jobTitle: 'Medical Service Aid', isHa: true, isSenior: false, isMale: false, hasCaringHours: false, maxMorning: 15, maxEvening: 10, maxNight: 8, maxOff: 8, phone: '39889900', licenseNumber: '', licenseExpiry: '', joinDate: '2021-04-20', wardId: 'ward-208-ccu' }
];
