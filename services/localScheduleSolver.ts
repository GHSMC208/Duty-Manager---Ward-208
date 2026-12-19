import { StaffMember, RosterConfig, Assignment, ShiftType } from "../types";
import { MONTHS } from "../constants";
import {
  advanceSequenceState,
  computeInitialSequenceState,
  enforceSequenceCompliance,
  formatDateYMD,
  getBaseShiftCode,
  isShiftSequenceCompatible,
  StaffSequenceHistoryState,
  validateShiftSequence
} from "../utils/sequenceRules";

export interface SolverResult {
  assignments: Assignment[];
  stats: {
    totalAssigned: number;
    morningCount: number;
    eveningCount: number;
    nightCount: number;
    offCount: number;
    leaveCount: number;
    warnings: string[];
  };
}

/**
 * Local System Constraint Solver:
 * Generates an optimal 1-month duty schedule adhering strictly to clinical sequence rules,
 * previous-month transition history, forward anchor lookahead, operational headcounts,
 * mandatory night recovery periods, senior/gender/caring-hours balance, and individual limits
 * without requiring any external AI API key or internet connection.
 */
export const generateLocalRoster = (
  staff: StaffMember[],
  config: RosterConfig,
  existingAssignments: Assignment[]
): SolverResult => {
  const isHaStaff = (name: string, member?: StaffMember): boolean => {
    if (member?.isHa) return true;
    const trimmed = name.trim();
    return (
      trimmed.startsWith("HA") ||
      trimmed.startsWith("(HA)") ||
      trimmed.startsWith("MSA") ||
      trimmed.startsWith("(MSA)")
    );
  };

  const isWsStaff = (s?: StaffMember): boolean => {
    if (!s) return false;
    return !!s.isWardSupervisor || s.name.trim().startsWith("WS") || s.name.trim().startsWith("(WS)");
  };

  const parsedIdx = MONTHS.indexOf(config.month);
  const validMonthIdx = parsedIdx >= 0 ? parsedIdx : new Date().getMonth();
  const daysInMonth = new Date(config.year, validMonthIdx + 1, 0).getDate();

  // Filter staff pools
  const normalStaff = staff.filter(s => !s.isCounterPart && !isWsStaff(s));
  const regularNormalStaff = normalStaff.filter(s => !isHaStaff(s.name, s));
  const haNormalStaff = normalStaff.filter(s => isHaStaff(s.name, s));
  const wsStaffMembers = staff.filter(s => isWsStaff(s));

  // Map existing/anchored assignments for the target month
  const targetPrefix = `${config.year}-${String(validMonthIdx + 1).padStart(2, "0")}-`;
  const existingMap = new Map<string, ShiftType>(); // key: `${staffId}|${date}`

  existingAssignments.forEach(a => {
    if (a.date.startsWith(targetPrefix) && a.shift && a.shift !== ShiftType.None) {
      existingMap.set(`${a.staffId}|${a.date}`, a.shift);
    }
  });

  const warnings: string[] = [];

  // Helper to solve for a given group of staff members
  const solveGroup = (
    groupStaff: StaffMember[],
    isHA: boolean
  ): Map<string, ShiftType> => {
    const groupAssignments = new Map<string, ShiftType>();
    if (groupStaff.length === 0) return groupAssignments;

    // Minimum headcounts according to config
    const minM = isHA ? (config.haMinMorning ?? config.minMorning) : config.minMorning;
    const minE = isHA ? (config.haMinEvening ?? config.minEvening) : config.minEvening;
    const minN = isHA ? (config.haMinNight ?? config.minNight) : config.minNight;

    const minMWeekend = isHA ? (config.haMinMorningWeekend ?? config.minMorningWeekend) : config.minMorningWeekend;
    const minEWeekend = isHA ? (config.haMinEveningWeekend ?? config.minEveningWeekend) : config.minEveningWeekend;
    const minNWeekend = isHA ? (config.haMinNightWeekend ?? config.minNightWeekend) : config.minNightWeekend;

    const minMHoliday = isHA
      ? (config.haMinMorningHoliday ?? config.minMorningHoliday ?? config.minMorning)
      : (config.minMorningHoliday ?? config.minMorning);
    const minEHoliday = isHA
      ? (config.haMinEveningHoliday ?? config.minEveningHoliday ?? config.minEvening)
      : (config.minEveningHoliday ?? config.minEvening);
    const minNHoliday = isHA
      ? (config.haMinNightHoliday ?? config.minNightHoliday ?? config.minNight)
      : (config.minNightHoliday ?? config.minNight);

    const minSeniorVal = isHA ? (config.haMinSenior ?? config.minSenior) : config.minSenior;
    const maxMaleVal = isHA ? (config.haMaxMale ?? config.maxMale) : config.maxMale;
    const maxCaringHoursVal = isHA
      ? (config.haMaxCaringHoursPerShift ?? config.maxCaringHoursPerShift ?? 2)
      : (config.maxCaringHoursPerShift ?? 2);
    const maxConsecutiveDutyVal = isHA ? (config.haMaxConsecutiveDuty ?? config.maxConsecutiveDuty) : config.maxConsecutiveDuty;
    const offAfterNightVal = isHA ? (config.haOffAfterNight ?? config.offAfterNight) : config.offAfterNight;
    const maxConsecutiveNightVal = config.maxConsecutiveNight || 2;
    const maxConsecutiveEveningVal = config.maxConsecutiveEvening || 2;

    const seqRules = {
      maxConsecutiveDuty: maxConsecutiveDutyVal,
      maxConsecutiveEvening: maxConsecutiveEveningVal,
      maxConsecutiveNight: maxConsecutiveNightVal,
      offAfterNight: offAfterNightVal
    };

    const holidaysSet = new Set(config.holidays || []);

    interface StaffState {
      member: StaffMember;
      baseCounts: { '1': number; '2': number; '3': number; W: number };
      totalDutyDays: number;
      seq: StaffSequenceHistoryState;
    }

    const stateMap = new Map<string, StaffState>();
    groupStaff.forEach(s => {
      const initialSeq = computeInitialSequenceState(
        s.id,
        config.year,
        validMonthIdx,
        existingAssignments,
        seqRules
      );
      stateMap.set(s.id, {
        member: s,
        baseCounts: { '1': 0, '2': 0, '3': 0, W: 0 },
        totalDutyDays: 0,
        seq: initialSeq
      });
    });

    const getAnchorShift = (staffId: string, dateStr: string): ShiftType | undefined => {
      const existing = existingMap.get(`${staffId}|${dateStr}`);
      if (existing && existing !== ShiftType.None) return existing;
      return undefined;
    };

    const getDayType = (dayNum: number, dateStr: string): 'holiday' | 'weekend' | 'weekday' => {
      if (holidaysSet.has(dateStr)) return 'holiday';
      const d = new Date(config.year, validMonthIdx, dayNum);
      const dayOfWeek = d.getDay(); // 0 = Sun, 5 = Fri, 6 = Sat
      if (dayOfWeek === 5 || dayOfWeek === 6) return 'weekend';
      return 'weekday';
    };

    // Day by day generation
    for (let day = 1; day <= daysInMonth; day++) {
      const dateStr = formatDateYMD(config.year, validMonthIdx, day);
      const dayType = getDayType(day, dateStr);

      const targetM = dayType === 'holiday' ? minMHoliday : dayType === 'weekend' ? minMWeekend : minM;
      const targetE = dayType === 'holiday' ? minEHoliday : dayType === 'weekend' ? minEWeekend : minE;
      const targetN = dayType === 'holiday' ? minNHoliday : dayType === 'weekend' ? minNWeekend : minN;

      const dailyAssignments = new Map<string, ShiftType>();

      // 1. First Pass: Lock in all anchored/manual shifts for today
      groupStaff.forEach(s => {
        const anchor = getAnchorShift(s.id, dateStr);
        if (anchor) {
          dailyAssignments.set(s.id, anchor);
        }
      });

      const shiftMetrics = {
        '1': { total: 0, seniors: 0, males: 0, caring: 0 },
        '2': { total: 0, seniors: 0, males: 0, caring: 0 },
        '3': { total: 0, seniors: 0, males: 0, caring: 0 }
      };

      const recordShiftMetric = (member: StaffMember, shift: ShiftType) => {
        // Morning Special (1S) and standby on-call shifts (O1, O2, O3) are not counted toward regular daily shift totals
        if (
          shift === ShiftType.MorningSpecial ||
          shift === ShiftType.MorningOnCall ||
          shift === ShiftType.EveningOnCall ||
          shift === ShiftType.NightOnCall
        ) {
          return;
        }
        const base = getBaseShiftCode(shift);
        if (base === '1' || base === '2' || base === '3') {
          shiftMetrics[base].total++;
          if (member.isSenior) shiftMetrics[base].seniors++;
          if (member.isMale) shiftMetrics[base].males++;
          if (!member.isMale && member.hasCaringHours) shiftMetrics[base].caring++;
        }
      };

      groupStaff.forEach(s => {
        const locked = dailyAssignments.get(s.id);
        if (locked) recordShiftMetric(s, locked);
      });

      // Helper to check eligibility of a staff member for a specific shift
      const canTakeShift = (
        s: StaffMember,
        candidateShift: ShiftType,
        options: { ignoreSoftBalance?: boolean; ignoreMonthlyCap?: boolean } = {}
      ): boolean => {
        if (dailyAssignments.has(s.id)) return false;
        const st = stateMap.get(s.id)!;

        const getAnchorForDay = (d: number) => getAnchorShift(s.id, formatDateYMD(config.year, validMonthIdx, d));

        // HARD CONSTRAINT (NEVER RELAXED):
        // Strict sequence rule, previous-month continuity, night recovery, consecutive limits & forward anchor lookahead
        if (!isShiftSequenceCompatible(candidateShift, day, daysInMonth, st.seq, getAnchorForDay, seqRules)) {
          return false;
        }

        const candBase = getBaseShiftCode(candidateShift);

        // Soft balance limits per shift (male cap & caring-hours cap)
        if (!options.ignoreSoftBalance && (candBase === '1' || candBase === '2' || candBase === '3')) {
          if (s.isMale && maxMaleVal > 0 && shiftMetrics[candBase].males >= maxMaleVal) {
            return false;
          }
          if (!s.isMale && s.hasCaringHours && maxCaringHoursVal > 0 && shiftMetrics[candBase].caring >= maxCaringHoursVal) {
            return false;
          }
        }

        // Individual monthly limits
        if (!options.ignoreMonthlyCap) {
          if (candBase === '1' && s.maxMorning && st.baseCounts['1'] >= s.maxMorning) {
            return false;
          }
          if (candBase === '2' && s.maxEvening && st.baseCounts['2'] >= s.maxEvening) {
            return false;
          }
          if (candBase === '3' && s.maxNight && st.baseCounts['3'] >= s.maxNight) {
            return false;
          }
        }

        return true;
      };

      const pickCandidates = (
        shift: ShiftType,
        comparator: (a: StaffMember, b: StaffMember, needSenior: boolean) => number
      ): StaffMember | null => {
        const base = getBaseShiftCode(shift) as '1' | '2' | '3';
        const needSenior = !isHA && shiftMetrics[base].seniors < minSeniorVal;

        let eligible = groupStaff.filter(s => canTakeShift(s, shift));
        // If headcount cannot be met with strict male/caring-hour caps, relax soft balance caps first (NEVER sequence rules)
        if (eligible.length === 0) {
          eligible = groupStaff.filter(s => canTakeShift(s, shift, { ignoreSoftBalance: true }));
        }
        if (eligible.length === 0) return null;

        eligible.sort((a, b) => comparator(a, b, needSenior));
        return eligible[0];
      };

      // 2. Second Pass: Assign Night Shifts (3) - Most restrictive shift requiring recovery
      while (shiftMetrics['3'].total < targetN) {
        const chosen = pickCandidates(ShiftType.Night, (a, b, needSenior) => {
          const stA = stateMap.get(a.id)!;
          const stB = stateMap.get(b.id)!;
          if (needSenior && a.isSenior !== b.isSenior) return a.isSenior ? -1 : 1;
          // Avoid assigning nights to caring-hours staff when other staff are available
          if (a.hasCaringHours !== b.hasCaringHours) return a.hasCaringHours ? 1 : -1;
          // Continue active night streak (up to max) for smooth block scheduling
          const streakA = stA.seq.consecutiveNight > 0 && stA.seq.consecutiveNight < maxConsecutiveNightVal;
          const streakB = stB.seq.consecutiveNight > 0 && stB.seq.consecutiveNight < maxConsecutiveNightVal;
          if (streakA !== streakB) return streakA ? -1 : 1;
          if (stA.baseCounts['3'] !== stB.baseCounts['3']) return stA.baseCounts['3'] - stB.baseCounts['3'];
          return stA.totalDutyDays - stB.totalDutyDays;
        });

        if (!chosen) break;
        dailyAssignments.set(chosen.id, ShiftType.Night);
        recordShiftMetric(chosen, ShiftType.Night);
      }

      // 3. Third Pass: Assign Evening Shifts (2)
      while (shiftMetrics['2'].total < targetE) {
        const chosen = pickCandidates(ShiftType.Evening, (a, b, needSenior) => {
          const stA = stateMap.get(a.id)!;
          const stB = stateMap.get(b.id)!;
          if (needSenior && a.isSenior !== b.isSenior) return a.isSenior ? -1 : 1;
          // Prefer staff already on evening streak (cannot move to morning anyway) over staff who can cover morning
          const onEveA = getBaseShiftCode(stA.seq.prevShift) === '2';
          const onEveB = getBaseShiftCode(stB.seq.prevShift) === '2';
          if (onEveA !== onEveB) return onEveA ? -1 : 1;
          if (stA.baseCounts['2'] !== stB.baseCounts['2']) return stA.baseCounts['2'] - stB.baseCounts['2'];
          return stA.totalDutyDays - stB.totalDutyDays;
        });

        if (!chosen) break;
        dailyAssignments.set(chosen.id, ShiftType.Evening);
        recordShiftMetric(chosen, ShiftType.Evening);
      }

      // 4. Fourth Pass: Assign Morning Shifts (1)
      while (shiftMetrics['1'].total < targetM) {
        const chosen = pickCandidates(ShiftType.Morning, (a, b, needSenior) => {
          const stA = stateMap.get(a.id)!;
          const stB = stateMap.get(b.id)!;
          if (needSenior && a.isSenior !== b.isSenior) return a.isSenior ? -1 : 1;
          if (a.hasCaringHours !== b.hasCaringHours) return a.hasCaringHours ? -1 : 1;
          if (stA.baseCounts['1'] !== stB.baseCounts['1']) return stA.baseCounts['1'] - stB.baseCounts['1'];
          return stA.totalDutyDays - stB.totalDutyDays;
        });

        if (!chosen) break;
        dailyAssignments.set(chosen.id, ShiftType.Morning);
        recordShiftMetric(chosen, ShiftType.Morning);
      }

      // 5. Fifth Pass: Remaining unassigned staff get Off (W)
      groupStaff.forEach(s => {
        if (!dailyAssignments.has(s.id)) {
          dailyAssignments.set(s.id, ShiftType.Off);
        }
      });

      // 6. Update staff state tracking for next day
      groupStaff.forEach(s => {
        const assigned = dailyAssignments.get(s.id) || ShiftType.Off;
        groupAssignments.set(`${s.id}|${dateStr}`, assigned);

        const st = stateMap.get(s.id)!;
        const base = getBaseShiftCode(assigned);

        if (base === '1' || base === '2' || base === '3') {
          st.baseCounts[base]++;
          st.totalDutyDays++;
        } else if (base === 'W') {
          st.baseCounts.W++;
        }

        st.seq = advanceSequenceState(st.seq, assigned, seqRules);
      });
    }

    return groupAssignments;
  };

  // Run solver on Regular and MSA/HA groups
  const regularAssignmentsMap = solveGroup(regularNormalStaff, false);
  const haAssignmentsMap = solveGroup(haNormalStaff, true);

  const rawAssignments: Assignment[] = [];

  const addAssignment = (staffId: string, date: string, shift: ShiftType) => {
    rawAssignments.push({
      staffId,
      date,
      shift,
      wardId: config.wardId
    });
  };

  regularAssignmentsMap.forEach((shift, key) => {
    const [staffId, date] = key.split("|");
    addAssignment(staffId, date, shift);
  });

  haAssignmentsMap.forEach((shift, key) => {
    const [staffId, date] = key.split("|");
    addAssignment(staffId, date, shift);
  });

  // Include existing Ward Supervisor assignments or set sequence-safe regular default
  wsStaffMembers.forEach(ws => {
    const wsRules = {
      maxConsecutiveNight: config.maxConsecutiveNight || 2,
      offAfterNight: config.offAfterNight
    };
    let wsState = computeInitialSequenceState(ws.id, config.year, validMonthIdx, existingAssignments, wsRules);

    for (let day = 1; day <= daysInMonth; day++) {
      const dateStr = formatDateYMD(config.year, validMonthIdx, day);
      const anchor = existingMap.get(`${ws.id}|${dateStr}`);
      let shift: ShiftType;
      if (anchor) {
        shift = anchor;
      } else {
        const d = new Date(config.year, validMonthIdx, day);
        const dayOfWeek = d.getDay();
        const defaultShift = dayOfWeek === 5 || dayOfWeek === 6 ? ShiftType.Off : ShiftType.Morning;
        shift = validateShiftSequence(wsState.prevShift, defaultShift).isValid ? defaultShift : ShiftType.Off;
      }
      addAssignment(ws.id, dateStr, shift);
      wsState = advanceSequenceState(wsState, shift, wsRules);
    }
  });

  // Final deterministic sequence-compliance safety verification across all generated shifts
  const verified = enforceSequenceCompliance(
    staff,
    config,
    rawAssignments,
    existingAssignments,
    config.year,
    validMonthIdx
  );

  warnings.push(...verified.anchorConflictWarnings);

  // Calculate statistics
  let morningCount = 0;
  let eveningCount = 0;
  let nightCount = 0;
  let offCount = 0;
  let leaveCount = 0;

  verified.assignments.forEach(a => {
    const base = getBaseShiftCode(a.shift);
    if (base === '1') morningCount++;
    else if (base === '2') eveningCount++;
    else if (base === '3') nightCount++;
    else if (base === 'W') offCount++;
    else if (base === 'L' || base === 'P' || base === 'H' || base === 'O') leaveCount++;
  });

  return {
    assignments: verified.assignments,
    stats: {
      totalAssigned: verified.assignments.length,
      morningCount,
      eveningCount,
      nightCount,
      offCount,
      leaveCount,
      warnings
    }
  };
};
