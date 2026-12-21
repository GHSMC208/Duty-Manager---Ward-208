import type { AnnualLeaveMonthKey, AnnualLeavePlanData, AnnualLeaveCell } from '../types';

export const ANNUAL_LEAVE_MONTH_KEYS: AnnualLeaveMonthKey[] = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec'
];

export const ANNUAL_LEAVE_ROSTER_KEY_PREFIX = 'ANNUAL_LEAVE_PLAN_';

export const getAnnualLeaveRosterKey = (year: number): string => `${ANNUAL_LEAVE_ROSTER_KEY_PREFIX}${year}`;

export const isAnnualLeaveRosterKey = (key?: string): boolean =>
  typeof key === 'string' && key.startsWith(ANNUAL_LEAVE_ROSTER_KEY_PREFIX);

const cell = (range: string, color: AnnualLeaveCell['color']): AnnualLeaveCell => ({ range, color });

/**
 * Ward 208 CCU – 2027 Annual Leave Plan
 * Balance columns (Current Balance / Projected Balance) intentionally omitted per ward policy.
 */
export const INITIAL_ANNUAL_LEAVE_PLAN_2027: AnnualLeavePlanData = {
  year: 2027,
  title: 'ANNUAL LEAVE PLAN – WARD 208 CCU – 2027',
  isApproved: false,
  isReleased: false,
  entries: [
    {
      id: 'alp-01',
      staffName: 'Ebtisam Yusuf',
      cpr: '741006642',
      section: 'nursing',
      months: {
        Feb: cell('7-28', 'full_month'),
        Mar: cell('1-8', 'partial'),
        Dec: cell('1-15', 'first_half')
      }
    },
    {
      id: 'alp-02',
      staffName: 'Sreelatha Premraj',
      cpr: '640512763',
      section: 'nursing',
      months: {
        Sep: cell('1-30', 'full_month'),
        Oct: cell('1-15', 'first_half')
      }
    },
    {
      id: 'alp-03',
      staffName: 'Kefaya A.karim',
      cpr: '700504273',
      section: 'nursing',
      months: {
        Feb: cell('15-28', 'second_half'),
        Jul: cell('16-31', 'second_half'),
        Aug: cell('1-15', 'first_half')
      }
    },
    {
      id: 'alp-04',
      staffName: 'Mohammed Salim',
      cpr: '731122666',
      section: 'nursing',
      months: {
        Aug: cell('1-31', 'full_month'),
        Nov: cell('16-30', 'second_half')
      }
    },
    {
      id: 'alp-05',
      staffName: 'Sheeba John',
      cpr: '740564943',
      section: 'nursing',
      months: {
        May: cell('1-31', 'full_month'),
        Nov: cell('1-15', 'first_half')
      }
    },
    {
      id: 'alp-06',
      staffName: 'Roji Susan Kurian',
      cpr: '750424559',
      section: 'nursing',
      months: {
        Apr: cell('25-30', 'partial'),
        May: cell('1-31', 'full_month'),
        Dec: cell('16-31', 'second_half')
      }
    },
    {
      id: 'alp-07',
      staffName: 'Moji Titus',
      cpr: '750625449',
      section: 'nursing',
      months: {
        Aug: cell('16-31', 'second_half'),
        Sep: cell('1-30', 'full_month')
      }
    },
    {
      id: 'alp-08',
      staffName: 'Jasmine Thambi',
      cpr: '760556407',
      section: 'nursing',
      months: {
        Mar: cell('16-31', 'second_half'),
        Apr: cell('1-15', 'first_half'),
        Oct: cell('16-31', 'second_half')
      }
    },
    {
      id: 'alp-09',
      staffName: 'Majdi A.Wahab',
      cpr: '790108291',
      section: 'nursing',
      months: {
        Mar: cell('1-15', 'first_half'),
        Apr: cell('18-24', 'second_half'),
        Jun: cell('1-15', 'first_half'),
        Nov: cell('16-30', 'second_half')
      }
    },
    {
      id: 'alp-10',
      staffName: 'Jessna Joseph',
      cpr: '800348311',
      section: 'nursing',
      months: {
        Jan: cell('16-31', 'second_half'),
        May: cell('16-31', 'second_half'),
        Dec: cell('16-31', 'second_half')
      }
    },
    {
      id: 'alp-11',
      staffName: 'Jessy Mathew',
      cpr: '800566335',
      section: 'nursing',
      months: {
        May: cell('1-31', 'full_month'),
        Nov: cell('16-30', 'second_half')
      }
    },
    {
      id: 'alp-12',
      staffName: 'Sheeba Thomas',
      cpr: '811242641',
      section: 'nursing',
      months: {
        Jan: cell('1-15', 'first_half'),
        Jul: cell('1-31', 'full_month')
      }
    },
    {
      id: 'alp-13',
      staffName: 'Zainab Hasan',
      cpr: '820304409',
      section: 'nursing',
      months: {
        Jun: cell('16-30', 'second_half'),
        Oct: cell('16-31', 'second_half'),
        Dec: cell('1-15', 'first_half')
      }
    },
    {
      id: 'alp-14',
      staffName: 'Mariam Jawad Ahmed',
      cpr: '830401075',
      section: 'nursing',
      months: {
        Feb: cell('1-28', 'full_month'),
        Jun: cell('1-15', 'first_half')
      }
    },
    {
      id: 'alp-15',
      staffName: 'Seema Elias',
      cpr: '840147392',
      section: 'nursing',
      months: {
        Feb: cell('1-6', 'partial'),
        Jun: cell('1-9', 'partial'),
        Oct: cell('1-15', 'first_half'),
        Dec: cell('16-31', 'second_half')
      }
    },
    {
      id: 'alp-16',
      staffName: 'Jisha Mathai',
      cpr: '860328325',
      section: 'nursing',
      months: {
        Jan: cell('1-15', 'first_half'),
        Mar: cell('16-31', 'second_half'),
        Nov: cell('16-30', 'second_half')
      }
    },
    {
      id: 'alp-17',
      staffName: 'Divya M.Raveendran',
      cpr: '860564843',
      section: 'nursing',
      months: {
        Apr: cell('1-15', 'first_half'),
        Oct: cell('16-31', 'second_half'),
        Nov: cell('1-15', 'first_half')
      }
    },
    {
      id: 'alp-18',
      staffName: 'Aqeela Jassim',
      cpr: '880109254',
      section: 'nursing',
      months: {
        Jun: cell('1-30', 'full_month'),
        Sep: cell('1-15', 'first_half')
      }
    },
    {
      id: 'alp-19',
      staffName: 'Mahdi Jassim Ahmed',
      cpr: '880401680',
      section: 'nursing',
      months: {
        Apr: cell('16-30', 'second_half'),
        Jun: cell('10-17', 'partial'),
        Aug: cell('1-15', 'first_half')
      }
    },
    {
      id: 'alp-20',
      staffName: 'Shimi',
      cpr: '8805386635',
      section: 'nursing',
      months: {
        Jan: cell('1-15', 'first_half'),
        Dec: cell('1-31', 'full_month')
      }
    },
    {
      id: 'alp-21',
      staffName: 'Reshma Augu',
      cpr: '880787864',
      section: 'nursing',
      months: {
        Jul: cell('1-31', 'full_month'),
        Oct: cell('1-15', 'first_half')
      }
    },
    {
      id: 'alp-22',
      staffName: 'Sreelakashmi',
      cpr: '881285641',
      section: 'nursing',
      months: {
        Feb: cell('1-14', 'first_half'),
        Aug: cell('16-31', 'second_half'),
        Sep: cell('1-15', 'first_half')
      }
    },
    {
      id: 'alp-23',
      staffName: 'S.Hussain Hasan',
      cpr: '900704136',
      section: 'nursing',
      months: {
        Feb: cell('15-28', 'second_half'),
        Mar: cell('1-15', 'first_half'),
        Sep: cell('16-30', 'second_half')
      }
    },
    {
      id: 'alp-24',
      staffName: 'Zahra Radhi Mansoor',
      cpr: '910110298',
      section: 'nursing',
      months: {
        Mar: cell('16-31', 'second_half'),
        Nov: cell('1-15', 'first_half')
      }
    },
    {
      id: 'alp-25',
      staffName: 'Ashly Jacob',
      cpr: '910967938',
      section: 'nursing',
      months: {
        Feb: cell('7-13', 'partial'),
        Jul: cell('1-31', 'full_month')
      }
    },
    {
      id: 'alp-26',
      staffName: 'Huda Jaffer Saleh',
      cpr: '911103171',
      section: 'nursing',
      months: {
        Sep: cell('16-30', 'second_half'),
        Dec: cell('1-15', 'first_half')
      }
    },
    {
      id: 'alp-27',
      staffName: 'Chithra',
      cpr: '920456839',
      section: 'nursing',
      months: {
        Apr: cell('1-30', 'full_month'),
        Oct: cell('16-31', 'second_half')
      }
    },
    {
      id: 'alp-28',
      staffName: 'Alna Mariya',
      cpr: '920560857',
      section: 'nursing',
      months: {
        Jan: cell('1-15', 'first_half'),
        Aug: cell('1-31', 'full_month')
      }
    },
    {
      id: 'alp-29',
      staffName: 'Anu A Varghese',
      cpr: '921150121',
      section: 'nursing',
      months: {
        Apr: cell('1-30', 'full_month'),
        May: cell('1-15', 'first_half')
      }
    },
    {
      id: 'alp-30',
      staffName: 'Israa Jameel',
      cpr: '001008340',
      section: 'nursing',
      months: {
        Mar: cell('1-15', 'first_half'),
        Jul: cell('1-15', 'first_half')
      }
    },
    {
      id: 'alp-31',
      staffName: 'Ali Hasan',
      cpr: '010801006',
      section: 'nursing',
      months: {
        Jan: cell('16-31', 'second_half'),
        Jun: cell('16-30', 'second_half')
      }
    },
    {
      id: 'alp-32',
      staffName: 'S. Mohammed Fadhel',
      cpr: '011101288',
      section: 'nursing',
      months: {
        Mar: cell('16-31', 'second_half'),
        Nov: cell('1-15', 'first_half')
      }
    },
    {
      id: 'alp-33',
      staffName: 'Fatima Mohsin',
      cpr: '20500416',
      section: 'nursing',
      months: {
        Jan: cell('16-31', 'second_half'),
        Oct: cell('1-15', 'first_half')
      }
    },
    {
      id: 'alp-34',
      staffName: 'Esraa Khalil',
      cpr: '20803290',
      section: 'nursing',
      months: {}
    },
    {
      id: 'alp-msa-01',
      staffName: "Ammar Moh'd",
      cpr: '750306580',
      section: 'msa',
      months: {
        Feb: cell('21-28', 'second_half'),
        Mar: cell('1-8', 'first_half'),
        Jul: cell('16-31', 'second_half'),
        Aug: cell('1-15', 'first_half')
      }
    },
    {
      id: 'alp-msa-02',
      staffName: 'Hanan A.Rasool',
      cpr: '820701627',
      section: 'msa',
      months: {
        Feb: cell('8-21', 'first_half'),
        Jun: cell('6-19', 'first_half')
      }
    }
  ]
};
