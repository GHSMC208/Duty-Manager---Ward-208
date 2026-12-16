import { WardInfo, UserAccount, StaffMember } from '../types';

export const INITIAL_WARD: WardInfo = {
  id: 'ward-208-ccu',
  name: 'CCU (Cardiac Care Unit)',
  code: '208 CCU',
  wardNumber: '208',
  description: 'Ward 208 — Cardiac Care Unit for acute coronary and cardiovascular monitoring',
};
export const INITIAL_WARDS=[INITIAL_WARD];
export const INITIAL_USERS: UserAccount[]=[];
export const INITIAL_STAFF: StaffMember[]=[];
