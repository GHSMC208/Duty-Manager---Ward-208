import { StaffMember, RosterConfig, Assignment, ShiftType } from "../types";
import { MONTHS } from "../constants";
import {
  advanceSequenceState,
  computeInitialSequenceState,
  enforceSequenceCompliance,
  formatDateYMD,
  getBaseShiftCode,
  getEffectiveStaffLimits,
  getStaffLimitBucket,
  isShiftSequenceCompatible,
  isWorkingDuty,
  StaffSequenceHistoryState,
  StaffShiftLimits,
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

interface GroupRuleParams {
  minM: number;
  minE: number;
  minN: number;
  minMWeekend: number;
  minEWeekend: number;
  minNWeekend: number;
  minMHoliday: number;
  minEHoliday: number;
  minNHoliday: number;
  minSeniorVal: number;
  maxMaleVal: number;
  maxCaringHoursVal: number;
  maxConsecutiveDutyVal: number;
  maxConsecutiveEveningVal: number;
  maxConsecutiveNightVal: number;
  offAfterNightVal: number;
  seqRules: {
    maxConsecutiveDuty: number;
    maxConsecutiveEvening: number;
    maxConsecutiveNight: number;
    offAfterNight: number;
  };
  holidaysSet: Set<string>;
}

const getGroupRuleParams = (config: RosterConfig, isHA: boolean): GroupRuleParams => {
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
  // Gender balance (Max Male per shift) applies strictly to Nursing staff; RulesManager specifies it is not considered for MSA staff
  const maxMaleVal = isHA ? 0 : config.maxMale;
  const maxCaringHoursVal = isHA
    ? (config.haMaxCaringHoursPerShift ?? config.maxCaringHoursPerShift ?? 2)
    : (config.maxCaringHoursPerShift ?? 2);
  const maxConsecutiveDutyVal = isHA ? (config.haMaxConsecutiveDuty ?? config.maxConsecutiveDuty) : config.maxConsecutiveDuty;
  const offAfterNightVal = isHA ? (config.haOffAfterNight ?? config.offAfterNight) : config.offAfterNight;
  const maxConsecutiveNightVal = config.maxConsecutiveNight || 2;
  const maxConsecutiveEveningVal = config.maxConsecutiveEvening || 2;

  return {
    minM,
    minE,
    minN,
    minMWeekend,
    minEWeekend,
    minNWeekend,
    minMHoliday,
    minEHoliday,
    minNHoliday,
    minSeniorVal,
    maxMaleVal,
    maxCaringHoursVal,
    maxConsecutiveDutyVal,
    maxConsecutiveEveningVal,
    maxConsecutiveNightVal,
    offAfterNightVal,
    seqRules: {
      maxConsecutiveDuty: maxConsecutiveDutyVal,
      maxConsecutiveEvening: maxConsecutiveEveningVal,
      maxConsecutiveNight: maxConsecutiveNightVal,
      offAfterNight: offAfterNightVal
    },
    holidaysSet: new Set(config.holidays || [])
  };
};

const isCountedForDailyShiftTotal = (shift: ShiftType): '1' | '2' | '3' | null => {
  // Morning Special (1S) and standby on-call duties (O1, O2, O3) are excluded from regular daily shift totals
  if (shift === ShiftType.Morning || shift === ShiftType.RequestedMorning) return '1';
  if (shift === ShiftType.Evening || shift === ShiftType.RequestedEvening) return '2';
  if (shift === ShiftType.Night || shift === ShiftType.RequestedNight) return '3';
  return null;
};

interface DailyTarget {
  '1': number;
  '2': number;
  '3': number;
}

interface ScheduleScore {
  maleOverflow: number;
  totalShortage: number;
  totalExcessOff: number;
  seniorShortage: number;
  softBalanceOverflow: number;
  offSpreadPenalty: number;
}

const isScoreBetter = (a: ScheduleScore, b: ScheduleScore): boolean => {
  if (a.maleOverflow !== b.maleOverflow) return a.maleOverflow < b.maleOverflow;
  if (a.totalShortage !== b.totalShortage) return a.totalShortage < b.totalShortage;
  if (a.totalExcessOff !== b.totalExcessOff) return a.totalExcessOff < b.totalExcessOff;
  if (a.seniorShortage !== b.seniorShortage) return a.seniorShortage < b.seniorShortage;
  if (a.softBalanceOverflow !== b.softBalanceOverflow) return a.softBalanceOverflow < b.softBalanceOverflow;
  return a.offSpreadPenalty < b.offSpreadPenalty;
};

/**
 * Full-month deterministic optimizer for a single staff pool (Regular or MSA/HA).
 * Improves daily minimum coverage (M/E/N) and reduces excess Off (W) days down to each staff
 * member's monthly limit while strictly preserving:
 * - all manual/requested anchors
 * - 100% of shift sequence, night recovery, and consecutive-duty rules
 * - 100% of individual staff monthly working shift limits (Max M, Max E, Max N)
 */
export const optimizeGroupSchedule = (
  groupStaff: StaffMember[],
  config: RosterConfig,
  isHA: boolean,
  validMonthIdx: number,
  existingAssignments: Assignment[],
  initialMap: Map<string, ShiftType>,
  options?: { runDeepDP?: boolean; dpSweeps?: number }
): { assignmentsMap: Map<string, ShiftType>; score: ScheduleScore } => {
  const daysInMonth = new Date(config.year, validMonthIdx + 1, 0).getDate();
  const targetPrefix = `${config.year}-${String(validMonthIdx + 1).padStart(2, "0")}-`;
  const params = getGroupRuleParams(config, isHA);

  const dateStrings: string[] = Array.from({ length: daysInMonth }, (_, i) =>
    formatDateYMD(config.year, validMonthIdx, i + 1)
  );

  const dailyTargets: DailyTarget[] = dateStrings.map((dateStr, idx) => {
    const dayNum = idx + 1;
    if (params.holidaysSet.has(dateStr)) {
      return { '1': params.minMHoliday, '2': params.minEHoliday, '3': params.minNHoliday };
    }
    const dow = new Date(config.year, validMonthIdx, dayNum).getDay();
    if (dow === 5 || dow === 6) {
      return { '1': params.minMWeekend, '2': params.minEWeekend, '3': params.minNWeekend };
    }
    return { '1': params.minM, '2': params.minE, '3': params.minN };
  });

  // Locked anchors for this month
  const anchorMap = new Map<string, ShiftType>();
  existingAssignments.forEach(a => {
    if (a.date.startsWith(targetPrefix) && a.shift && a.shift !== ShiftType.None) {
      anchorMap.set(`${a.staffId}|${a.date}`, a.shift);
    }
  });

  // Per-staff working arrays and metadata
  const staffCount = groupStaff.length;
  const grid: ShiftType[][] = [];
  const anchored: boolean[][] = [];
  const limitsList: StaffShiftLimits[] = [];
  const initialSeqList: StaffSequenceHistoryState[] = [];
  const anchorCountsList: Array<Record<'1' | '2' | '3' | 'W', number>> = [];
  const countsList: Array<Record<'1' | '2' | '3' | 'W', number>> = [];
  // Track anchors that were already intrinsically conflicting with boundary or previous anchors
  const intrinsicAnchorInvalid: boolean[][] = [];

  for (let sIdx = 0; sIdx < staffCount; sIdx++) {
    const s = groupStaff[sIdx];
    const limits = getEffectiveStaffLimits(s, config, isHA);
    limitsList.push(limits);

    const initSeq = computeInitialSequenceState(
      s.id,
      config.year,
      validMonthIdx,
      existingAssignments,
      params.seqRules
    );
    initialSeqList.push(initSeq);

    const row: ShiftType[] = [];
    const ancRow: boolean[] = [];
    const ancCounts: Record<'1' | '2' | '3' | 'W', number> = { '1': 0, '2': 0, '3': 0, W: 0 };
    const curCounts: Record<'1' | '2' | '3' | 'W', number> = { '1': 0, '2': 0, '3': 0, W: 0 };

    for (let d = 0; d < daysInMonth; d++) {
      const key = `${s.id}|${dateStrings[d]}`;
      const anc = anchorMap.get(key);
      const shift = anc ?? initialMap.get(key) ?? ShiftType.Off;
      row.push(shift);
      ancRow.push(Boolean(anc));
      if (anc) {
        const b = getStaffLimitBucket(anc);
        if (b) ancCounts[b]++;
      }
      const cb = getStaffLimitBucket(shift);
      if (cb) curCounts[cb]++;
    }

    // Compute which anchors are intrinsically invalid even if all non-anchored days are Off
    const intrRow: boolean[] = Array(daysInMonth).fill(false);
    let simState = initSeq;
    for (let d = 0; d < daysInMonth; d++) {
      const simShift = ancRow[d] ? row[d] : ShiftType.Off;
      if (ancRow[d] && isWorkingDuty(simShift)) {
        const base = getBaseShiftCode(simShift);
        const bad =
          simState.mandatoryOffRemaining > 0 ||
          !validateShiftSequence(simState.prevShift, simShift).isValid ||
          simState.consecutiveDuty >= params.seqRules.maxConsecutiveDuty ||
          (base === '2' && simState.consecutiveEvening >= params.seqRules.maxConsecutiveEvening) ||
          (base === '3' && simState.consecutiveNight >= params.seqRules.maxConsecutiveNight);
        intrRow[d] = bad;
      }
      simState = advanceSequenceState(simState, simShift, params.seqRules);
    }

    grid.push(row);
    anchored.push(ancRow);
    anchorCountsList.push(ancCounts);
    countsList.push(curCounts);
    intrinsicAnchorInvalid.push(intrRow);
  }

  // Daily metrics cache: [day][shift '1'|'2'|'3']
  type DayMetrics = Record<'1' | '2' | '3', { total: number; seniors: number; males: number; caring: number }>;
  const dayMetrics: DayMetrics[] = Array.from({ length: daysInMonth }, () => ({
    '1': { total: 0, seniors: 0, males: 0, caring: 0 },
    '2': { total: 0, seniors: 0, males: 0, caring: 0 },
    '3': { total: 0, seniors: 0, males: 0, caring: 0 }
  }));

  const adjustDayMetric = (sIdx: number, d: number, shift: ShiftType, delta: 1 | -1) => {
    const counted = isCountedForDailyShiftTotal(shift);
    if (!counted) return;
    const s = groupStaff[sIdx];
    const m = dayMetrics[d][counted];
    m.total += delta;
    if (s.isSenior) m.seniors += delta;
    if (s.isMale) m.males += delta;
    if (!s.isMale && s.hasCaringHours) m.caring += delta;
  };

  for (let sIdx = 0; sIdx < staffCount; sIdx++) {
    for (let d = 0; d < daysInMonth; d++) {
      adjustDayMetric(sIdx, d, grid[sIdx][d], 1);
    }
  }

  const isStaffRowValid = (sIdx: number): boolean => {
    const row = grid[sIdx];
    const ancRow = anchored[sIdx];
    const intrRow = intrinsicAnchorInvalid[sIdx];
    const limits = limitsList[sIdx];
    const ancCounts = anchorCountsList[sIdx];

    let c1 = 0;
    let c2 = 0;
    let c3 = 0;
    let state = initialSeqList[sIdx];

    for (let d = 0; d < daysInMonth; d++) {
      const sh = row[d];
      const b = getStaffLimitBucket(sh);
      if (b === '1') c1++;
      else if (b === '2') c2++;
      else if (b === '3') c3++;

      const shouldValidate = !ancRow[d] || !intrRow[d];
      if (shouldValidate && isWorkingDuty(sh)) {
        const base = getBaseShiftCode(sh);
        if (state.mandatoryOffRemaining > 0) return false;
        if (!validateShiftSequence(state.prevShift, sh).isValid) return false;
        if (state.consecutiveDuty >= params.seqRules.maxConsecutiveDuty) return false;
        if (base === '2' && state.consecutiveEvening >= params.seqRules.maxConsecutiveEvening) return false;
        if (base === '3' && state.consecutiveNight >= params.seqRules.maxConsecutiveNight) return false;
      }

      state = advanceSequenceState(state, sh, params.seqRules);
    }

    const effMaxM = Math.max(limits.maxMorning, ancCounts['1']);
    const effMaxE = Math.max(limits.maxEvening, ancCounts['2']);
    const effMaxN = Math.max(limits.maxNight, ancCounts['3']);
    if (c1 > effMaxM || c2 > effMaxE || c3 > effMaxN) return false;

    return true;
  };

  const setCell = (sIdx: number, d: number, newShift: ShiftType) => {
    const oldShift = grid[sIdx][d];
    if (oldShift === newShift) return;
    adjustDayMetric(sIdx, d, oldShift, -1);
    const oldB = getStaffLimitBucket(oldShift);
    if (oldB) countsList[sIdx][oldB]--;

    grid[sIdx][d] = newShift;
    adjustDayMetric(sIdx, d, newShift, 1);
    const newB = getStaffLimitBucket(newShift);
    if (newB) countsList[sIdx][newB]++;
  };

  const wouldExceedMaxMale = (sIdx: number, d: number, newShift: ShiftType): boolean => {
    if (params.maxMaleVal <= 0 || !groupStaff[sIdx].isMale) return false;
    const newCode = isCountedForDailyShiftTotal(newShift);
    if (!newCode) return false;
    const oldCode = isCountedForDailyShiftTotal(grid[sIdx][d]);
    if (oldCode === newCode) return false;
    return dayMetrics[d][newCode].males >= params.maxMaleVal;
  };

  const wouldGroupMoveExceedMaxMale = (
    changes: Array<{ sIdx: number; d: number; newShift: ShiftType }>
  ): boolean => {
    if (params.maxMaleVal <= 0) return false;
    const maleDeltas = new Map<string, number>();
    for (const ch of changes) {
      if (!groupStaff[ch.sIdx].isMale) continue;
      const oldCode = isCountedForDailyShiftTotal(grid[ch.sIdx][ch.d]);
      const newCode = isCountedForDailyShiftTotal(ch.newShift);
      if (oldCode === newCode) continue;
      if (oldCode) {
        const k = `${ch.d}|${oldCode}`;
        maleDeltas.set(k, (maleDeltas.get(k) || 0) - 1);
      }
      if (newCode) {
        const k = `${ch.d}|${newCode}`;
        maleDeltas.set(k, (maleDeltas.get(k) || 0) + 1);
      }
    }
    for (const [k, delta] of maleDeltas.entries()) {
      if (delta <= 0) continue;
      const [dStr, code] = k.split('|') as [string, '1' | '2' | '3'];
      const d = Number(dStr);
      if (dayMetrics[d][code].males + delta > params.maxMaleVal) {
        return true;
      }
    }
    return false;
  };

  const canApplySingle = (
    sIdx: number,
    d: number,
    newShift: ShiftType,
    ignoreMaleCapForAtomicSwap = false
  ): boolean => {
    if (anchored[sIdx][d]) return false;
    const oldShift = grid[sIdx][d];
    if (oldShift === newShift) return false;
    if (!ignoreMaleCapForAtomicSwap && wouldExceedMaxMale(sIdx, d, newShift)) return false;
    grid[sIdx][d] = newShift;
    const ok = isStaffRowValid(sIdx);
    grid[sIdx][d] = oldShift;
    return ok;
  };

  const canApplyPairSameStaff = (
    sIdx: number,
    d1: number,
    sh1: ShiftType,
    d2: number,
    sh2: ShiftType,
    ignoreMaleCapForAtomicSwap = false
  ): boolean => {
    if (d1 === d2 || anchored[sIdx][d1] || anchored[sIdx][d2]) return false;
    if (
      !ignoreMaleCapForAtomicSwap &&
      wouldGroupMoveExceedMaxMale([
        { sIdx, d: d1, newShift: sh1 },
        { sIdx, d: d2, newShift: sh2 }
      ])
    ) {
      return false;
    }
    const old1 = grid[sIdx][d1];
    const old2 = grid[sIdx][d2];
    grid[sIdx][d1] = sh1;
    grid[sIdx][d2] = sh2;
    const ok = isStaffRowValid(sIdx);
    grid[sIdx][d1] = old1;
    grid[sIdx][d2] = old2;
    return ok;
  };

  const shiftCodeToType = (code: '1' | '2' | '3'): ShiftType =>
    code === '1' ? ShiftType.Morning : code === '2' ? ShiftType.Evening : ShiftType.Night;

  const getStaffRemainingWorkingRoom = (sIdx: number, code: '1' | '2' | '3'): number => {
    const lim = limitsList[sIdx];
    const maxVal = code === '1' ? lim.maxMorning : code === '2' ? lim.maxEvening : lim.maxNight;
    return maxVal - countsList[sIdx][code];
  };

  const getStaffExcessOff = (sIdx: number): number => {
    const maxOff = limitsList[sIdx].maxOff;
    if (!Number.isFinite(maxOff)) return 0;
    return Math.max(0, countsList[sIdx].W - maxOff);
  };

  const violatesSoftBalanceIfAdded = (sIdx: number, d: number, code: '1' | '2' | '3'): boolean => {
    const s = groupStaff[sIdx];
    const m = dayMetrics[d][code];
    if (!s.isMale && s.hasCaringHours && params.maxCaringHoursVal > 0 && m.caring >= params.maxCaringHoursVal) return true;
    return false;
  };

  // Iterative optimization loop:
  // A) Direct shortage fill (W -> needed shift)
  // B) Same-day swap to cover shortage (A: surplus/other -> needed, B: W -> other)
  // C) Cross-day shift move from surplus day to short day
  // D) Reduce excess W (> maxOff) down to <= maxOff
  const hasAnyShortage = (): boolean => {
    for (let d = 0; d < daysInMonth; d++) {
      if (
        dayMetrics[d]['1'].total < dailyTargets[d]['1'] ||
        dayMetrics[d]['2'].total < dailyTargets[d]['2'] ||
        dayMetrics[d]['3'].total < dailyTargets[d]['3']
      ) {
        return true;
      }
    }
    return false;
  };

  // E) Consolidate isolated single nights into 2-night blocks to free up mandatory recovery W days
  const runLocalSwapPasses = (maxIters: number) => {
    for (let iter = 0; iter < maxIters; iter++) {
      let improved = false;

    // --- STAGE M: Hard Max-Male Per Shift Repair (eliminates any > maxMaleVal shift first) ---
    if (params.maxMaleVal > 0) {
      for (let d = 0; d < daysInMonth; d++) {
        for (const overCode of ['1', '2', '3'] as const) {
          while (dayMetrics[d][overCode].males > params.maxMaleVal) {
            let fixedMale = false;
            const overType = shiftCodeToType(overCode);

            // Candidate non-anchored male staff currently assigned to overCode on day d
            const maleCandidates: number[] = [];
            for (let mIdx = 0; mIdx < staffCount; mIdx++) {
              if (!groupStaff[mIdx].isMale || anchored[mIdx][d]) continue;
              if (isCountedForDailyShiftTotal(grid[mIdx][d]) !== overCode) continue;
              maleCandidates.push(mIdx);
            }
            if (maleCandidates.length === 0) break;

            // M1: Same-day swap of a male on overCode with a female on another shift (otherCode) that has male room
            for (const mIdx of maleCandidates) {
              if (fixedMale) break;
              for (const otherCode of ['1', '2', '3'] as const) {
                if (otherCode === overCode) continue;
                if (dayMetrics[d][otherCode].males >= params.maxMaleVal) continue;
                if (getStaffRemainingWorkingRoom(mIdx, otherCode) <= 0) continue;
                const otherType = shiftCodeToType(otherCode);
                if (!canApplySingle(mIdx, d, otherType)) continue;

                for (let fIdx = 0; fIdx < staffCount; fIdx++) {
                  if (groupStaff[fIdx].isMale || anchored[fIdx][d]) continue;
                  if (isCountedForDailyShiftTotal(grid[fIdx][d]) !== otherCode) continue;
                  if (getStaffRemainingWorkingRoom(fIdx, overCode) <= 0) continue;
                  if (!canApplySingle(fIdx, d, overType)) continue;

                  setCell(mIdx, d, otherType);
                  setCell(fIdx, d, overType);
                  improved = true;
                  fixedMale = true;
                  break;
                }
                if (fixedMale) break;
              }
            }

            // M2: Same-day swap of a male on overCode with an Off female (preserves daily shift total)
            if (!fixedMale) {
              for (const mIdx of maleCandidates) {
                if (fixedMale) break;
                if (!canApplySingle(mIdx, d, ShiftType.Off)) continue;

                let bestF = -1;
                for (let fIdx = 0; fIdx < staffCount; fIdx++) {
                  if (groupStaff[fIdx].isMale || anchored[fIdx][d] || grid[fIdx][d] !== ShiftType.Off) continue;
                  if (getStaffRemainingWorkingRoom(fIdx, overCode) <= 0) continue;
                  if (!canApplySingle(fIdx, d, overType)) continue;
                  if (
                    bestF === -1 ||
                    getStaffExcessOff(fIdx) > getStaffExcessOff(bestF) ||
                    (getStaffExcessOff(fIdx) === getStaffExcessOff(bestF) && countsList[fIdx].W > countsList[bestF].W)
                  ) {
                    bestF = fIdx;
                  }
                }

                if (bestF !== -1) {
                  setCell(mIdx, d, ShiftType.Off);
                  setCell(bestF, d, overType);
                  improved = true;
                  fixedMale = true;
                }
              }
            }

            // M3: Move male directly to another shift on day d with male room, OR set male to Off
            if (!fixedMale) {
              for (const mIdx of maleCandidates) {
                if (fixedMale) break;
                for (const otherCode of ['1', '2', '3'] as const) {
                  if (otherCode === overCode) continue;
                  if (dayMetrics[d][otherCode].males >= params.maxMaleVal) continue;
                  if (getStaffRemainingWorkingRoom(mIdx, otherCode) <= 0) continue;
                  const otherType = shiftCodeToType(otherCode);
                  if (canApplySingle(mIdx, d, otherType)) {
                    setCell(mIdx, d, otherType);
                    improved = true;
                    fixedMale = true;
                    break;
                  }
                }
                if (!fixedMale && canApplySingle(mIdx, d, ShiftType.Off)) {
                  setCell(mIdx, d, ShiftType.Off);
                  improved = true;
                  fixedMale = true;
                }
              }
            }

            if (!fixedMale) break;
          }
        }
      }
    }

    // --- STAGE A: Direct Shortage Fill (W -> needed shift) ---
    for (let d = 0; d < daysInMonth; d++) {
      const shiftOrder: Array<'3' | '2' | '1'> = ['3', '2', '1'];
      for (const shCode of shiftOrder) {
        const target = dailyTargets[d][shCode];
        while (dayMetrics[d][shCode].total < target) {
          const shType = shiftCodeToType(shCode);
          const needSenior = !isHA && dayMetrics[d][shCode].seniors < params.minSeniorVal;
          const candidates: number[] = [];

          for (let sIdx = 0; sIdx < staffCount; sIdx++) {
            if (anchored[sIdx][d] || grid[sIdx][d] !== ShiftType.Off) continue;
            if (getStaffRemainingWorkingRoom(sIdx, shCode) <= 0) continue;
            if (canApplySingle(sIdx, d, shType)) {
              candidates.push(sIdx);
            }
          }

          if (candidates.length === 0) break;

          candidates.sort((a, b) => {
            const exA = getStaffExcessOff(a);
            const exB = getStaffExcessOff(b);
            if (exA !== exB) return exB - exA; // Reduce excess W first!
            if (needSenior && groupStaff[a].isSenior !== groupStaff[b].isSenior) {
              return groupStaff[a].isSenior ? -1 : 1;
            }
            const softA = violatesSoftBalanceIfAdded(a, d, shCode) ? 1 : 0;
            const softB = violatesSoftBalanceIfAdded(b, d, shCode) ? 1 : 0;
            if (softA !== softB) return softA - softB;
            if (shCode === '3' && groupStaff[a].hasCaringHours !== groupStaff[b].hasCaringHours) {
              return groupStaff[a].hasCaringHours ? 1 : -1;
            }
            if (countsList[a].W !== countsList[b].W) return countsList[b].W - countsList[a].W;
            return getStaffRemainingWorkingRoom(b, shCode) - getStaffRemainingWorkingRoom(a, shCode);
          });

          setCell(candidates[0], d, shType);
          improved = true;
        }
      }
    }

    // --- STAGE B: Same-Day Role Swap to Cover Remaining Shortages ---
    for (let d = 0; d < daysInMonth; d++) {
      const shiftOrder: Array<'1' | '2' | '3'> = ['1', '2', '3'];
      for (const needCode of shiftOrder) {
        while (dayMetrics[d][needCode].total < dailyTargets[d][needCode]) {
          const needType = shiftCodeToType(needCode);
          let filled = false;

          for (let aIdx = 0; aIdx < staffCount && !filled; aIdx++) {
            if (anchored[aIdx][d]) continue;
            const curCode = isCountedForDailyShiftTotal(grid[aIdx][d]);
            if (!curCode || curCode === needCode) continue;
            if (getStaffRemainingWorkingRoom(aIdx, needCode) <= 0) continue;
            if (!canApplySingle(aIdx, d, needType)) continue;

            // Case B1: curCode has surplus on day d -> simply move A from curCode -> needCode
            if (dayMetrics[d][curCode].total > dailyTargets[d][curCode]) {
              setCell(aIdx, d, needType);
              improved = true;
              filled = true;
              break;
            }

            // Case B2: find an Off nurse B on day d who can cover curCode
            const curType = shiftCodeToType(curCode);
            let bestB = -1;
            for (let bIdx = 0; bIdx < staffCount; bIdx++) {
              if (bIdx === aIdx || anchored[bIdx][d] || grid[bIdx][d] !== ShiftType.Off) continue;
              if (getStaffRemainingWorkingRoom(bIdx, curCode) <= 0) continue;
              if (
                wouldGroupMoveExceedMaxMale([
                  { sIdx: aIdx, d, newShift: needType },
                  { sIdx: bIdx, d, newShift: curType }
                ])
              ) {
                continue;
              }
              if (!canApplySingle(bIdx, d, curType, true)) continue;
              if (
                bestB === -1 ||
                getStaffExcessOff(bIdx) > getStaffExcessOff(bestB) ||
                (getStaffExcessOff(bIdx) === getStaffExcessOff(bestB) && countsList[bIdx].W > countsList[bestB].W)
              ) {
                bestB = bIdx;
              }
            }

            if (bestB !== -1) {
              setCell(aIdx, d, needType);
              setCell(bestB, d, curType);
              improved = true;
              filled = true;
            }
          }

          if (!filled) break;
        }
      }
    }

    // --- STAGE C: Cross-Day Shift Rebalance & 2-Staff Rest-Day Shift Chain ---
    for (let dShort = 0; dShort < daysInMonth; dShort++) {
      const shiftOrder: Array<'3' | '2' | '1'> = ['3', '2', '1'];
      for (const needCode of shiftOrder) {
        while (dayMetrics[dShort][needCode].total < dailyTargets[dShort][needCode]) {
          const needType = shiftCodeToType(needCode);
          let moved = false;

          for (let sIdx = 0; sIdx < staffCount && !moved; sIdx++) {
            if (anchored[sIdx][dShort] || grid[sIdx][dShort] !== ShiftType.Off) continue;
            const hasNeedRoom = getStaffRemainingWorkingRoom(sIdx, needCode) > 0;

            // C1: Direct move from a day that ALREADY has a surplus
            for (let dOther = 0; dOther < daysInMonth && !moved; dOther++) {
              if (dOther === dShort || anchored[sIdx][dOther]) continue;
              const otherCode = isCountedForDailyShiftTotal(grid[sIdx][dOther]);
              if (!otherCode) continue;
              if (otherCode !== needCode && !hasNeedRoom) continue;
              if (dayMetrics[dOther][otherCode].total <= dailyTargets[dOther][otherCode]) continue;

              if (canApplyPairSameStaff(sIdx, dOther, ShiftType.Off, dShort, needType)) {
                setCell(sIdx, dOther, ShiftType.Off);
                setCell(sIdx, dShort, needType);
                improved = true;
                moved = true;
                break;
              }
            }

            // C2: 2-Staff Chain — move Staff A's W from dShort -> dOther while an Off colleague B covers dOther!
            // Eliminates synchronized rest-day walls even when no day has surplus, AND reduces B's W by 1.
            if (!moved) {
              for (let dOther = 0; dOther < daysInMonth && !moved; dOther++) {
                if (dOther === dShort || anchored[sIdx][dOther]) continue;
                const otherCode = isCountedForDailyShiftTotal(grid[sIdx][dOther]);
                if (!otherCode) continue;
                if (otherCode !== needCode && !hasNeedRoom) continue;

                // Only check colleague B if A's swap itself is valid
                if (!canApplyPairSameStaff(sIdx, dOther, ShiftType.Off, dShort, needType)) continue;

                const otherType = shiftCodeToType(otherCode);
                let bestB = -1;
                for (let bIdx = 0; bIdx < staffCount; bIdx++) {
                  if (bIdx === sIdx || anchored[bIdx][dOther] || grid[bIdx][dOther] !== ShiftType.Off) continue;
                  if (getStaffRemainingWorkingRoom(bIdx, otherCode) <= 0) continue;
                  if (
                    wouldGroupMoveExceedMaxMale([
                      { sIdx, d: dOther, newShift: ShiftType.Off },
                      { sIdx, d: dShort, newShift: needType },
                      { sIdx: bIdx, d: dOther, newShift: otherType }
                    ])
                  ) {
                    continue;
                  }
                  if (!canApplySingle(bIdx, dOther, otherType, true)) continue;
                  if (
                    bestB === -1 ||
                    getStaffExcessOff(bIdx) > getStaffExcessOff(bestB) ||
                    (getStaffExcessOff(bIdx) === getStaffExcessOff(bestB) && countsList[bIdx].W > countsList[bestB].W)
                  ) {
                    bestB = bIdx;
                  }
                }

                if (bestB !== -1) {
                  setCell(sIdx, dOther, ShiftType.Off);
                  setCell(sIdx, dShort, needType);
                  setCell(bestB, dOther, otherType);
                  improved = true;
                  moved = true;
                }
              }
            }
          }

          if (!moved) break;
        }
      }
    }

    // --- STAGE B3: 2-Day Sequence Unlock for Morning/Evening Shortages ---
    // If nurse A has [E, W] on [d-1, d], converting [E, W] -> [M, M/E] (with surplus or colleague swap on d-1)
    // breaks the E->M sequence deadlock and fills day d's shortage while reducing A's W by 1.
    for (let d = 1; d < daysInMonth; d++) {
      for (const needCode of ['1', '2'] as const) {
        while (dayMetrics[d][needCode].total < dailyTargets[d][needCode]) {
          const needType = shiftCodeToType(needCode);
          let unlocked = false;

          for (let sIdx = 0; sIdx < staffCount && !unlocked; sIdx++) {
            if (anchored[sIdx][d] || grid[sIdx][d] !== ShiftType.Off) continue;
            if (anchored[sIdx][d - 1] || grid[sIdx][d - 1] !== ShiftType.Evening) continue;
            if (!canApplyPairSameStaff(sIdx, d - 1, ShiftType.Morning, d, needType)) continue;

            if (dayMetrics[d - 1]['2'].total > dailyTargets[d - 1]['2']) {
              setCell(sIdx, d - 1, ShiftType.Morning);
              setCell(sIdx, d, needType);
              improved = true;
              unlocked = true;
              break;
            }

            // Cover d-1 Evening with a colleague B (either from Off -> E, or swap M -> E)
            let bestB = -1;
            let bestBScore = -Infinity;
            for (let bIdx = 0; bIdx < staffCount; bIdx++) {
              if (bIdx === sIdx || anchored[bIdx][d - 1]) continue;
              const bCur = grid[bIdx][d - 1];
              if (bCur !== ShiftType.Off && bCur !== ShiftType.Morning) continue;
              if (getStaffRemainingWorkingRoom(bIdx, '2') <= 0) continue;
              if (
                wouldGroupMoveExceedMaxMale([
                  { sIdx, d: d - 1, newShift: ShiftType.Morning },
                  { sIdx, d, newShift: needType },
                  { sIdx: bIdx, d: d - 1, newShift: ShiftType.Evening }
                ])
              ) {
                continue;
              }
              if (!canApplySingle(bIdx, d - 1, ShiftType.Evening, true)) continue;
              const score =
                (bCur === ShiftType.Off ? 100 : 0) +
                getStaffExcessOff(bIdx) * 50 +
                countsList[bIdx].W;
              if (score > bestBScore) {
                bestBScore = score;
                bestB = bIdx;
              }
            }

            if (bestB !== -1) {
              setCell(sIdx, d - 1, ShiftType.Morning);
              setCell(sIdx, d, needType);
              setCell(bestB, d - 1, ShiftType.Evening);
              improved = true;
              unlocked = true;
            }
          }

          if (!unlocked) break;
        }
      }
    }

    // --- STAGE B3b: 3-Day Trapped [2, 2, W] Unlock for Short Days ---
    // When a nurse is trapped in [2, 2, W] on [d-2, d-1, d]:
    // - For Morning (1) shortage: try [1, 1, 1] directly, OR [1, 2, 2] + same-day colleague swap (2 -> 1) on day d!
    // - For Evening (2) shortage: try [1, 2, 2] or [1, 1, 2] with colleague Evening swap on d-2 (and d-1).
    for (let d = 2; d < daysInMonth; d++) {
      for (const needCode of ['1', '2'] as const) {
        while (dayMetrics[d][needCode].total < dailyTargets[d][needCode]) {
          let unlocked = false;
          const patterns: Array<{ shifts: [ShiftType, ShiftType, ShiftType]; needsDayDSwap2to1: boolean }> =
            needCode === '1'
              ? [
                  { shifts: [ShiftType.Morning, ShiftType.Evening, ShiftType.Evening], needsDayDSwap2to1: true },
                  { shifts: [ShiftType.Morning, ShiftType.Morning, ShiftType.Morning], needsDayDSwap2to1: false }
                ]
              : [
                  { shifts: [ShiftType.Morning, ShiftType.Evening, ShiftType.Evening], needsDayDSwap2to1: false },
                  { shifts: [ShiftType.Morning, ShiftType.Morning, ShiftType.Evening], needsDayDSwap2to1: false }
                ];

          for (let sIdx = 0; sIdx < staffCount && !unlocked; sIdx++) {
            if (anchored[sIdx][d] || grid[sIdx][d] !== ShiftType.Off) continue;
            if (anchored[sIdx][d - 1] || grid[sIdx][d - 1] !== ShiftType.Evening) continue;
            if (anchored[sIdx][d - 2] || grid[sIdx][d - 2] !== ShiftType.Evening) continue;

            for (const { shifts: [p0, p1, p2], needsDayDSwap2to1 } of patterns) {
              const old0 = grid[sIdx][d - 2];
              const old1 = grid[sIdx][d - 1];
              const old2 = grid[sIdx][d];
              grid[sIdx][d - 2] = p0;
              grid[sIdx][d - 1] = p1;
              grid[sIdx][d] = p2;
              const sOk = isStaffRowValid(sIdx);
              grid[sIdx][d - 2] = old0;
              grid[sIdx][d - 1] = old1;
              grid[sIdx][d] = old2;
              if (!sOk) continue;

              // If pattern puts Evening on day d to solve a Morning shortage, find a colleague on day d to swap 2 -> 1
              let dayDSwapIdx = -1;
              if (needsDayDSwap2to1) {
                for (let cIdx = 0; cIdx < staffCount; cIdx++) {
                  if (cIdx === sIdx || anchored[cIdx][d] || grid[cIdx][d] !== ShiftType.Evening) continue;
                  if (getStaffRemainingWorkingRoom(cIdx, '1') <= 0) continue;
                  if (canApplySingle(cIdx, d, ShiftType.Morning)) {
                    dayDSwapIdx = cIdx;
                    break;
                  }
                }
                if (dayDSwapIdx === -1) continue;
              }

              // Find Evening coverage for vacated Evening days (d-2, and d-1 if p1 !== Evening)
              const vacatedDays: number[] = [d - 2];
              if (p1 !== ShiftType.Evening) vacatedDays.push(d - 1);

              const helpers: Array<{ bIdx: number; day: number }> = [];
              let allCovered = true;
              for (const vd of vacatedDays) {
                if (dayMetrics[vd]['2'].total > dailyTargets[vd]['2']) continue;
                let bestB = -1;
                let bestScore = -Infinity;
                for (let bIdx = 0; bIdx < staffCount; bIdx++) {
                  if (bIdx === sIdx || bIdx === dayDSwapIdx || anchored[bIdx][vd]) continue;
                  // Don't reuse same helper across adjacent days without checking combined validity
                  if (helpers.some(h => h.bIdx === bIdx)) continue;
                  const bCur = grid[bIdx][vd];
                  if (bCur !== ShiftType.Off && bCur !== ShiftType.Morning) continue;
                  if (getStaffRemainingWorkingRoom(bIdx, '2') <= 0) continue;
                  if (!canApplySingle(bIdx, vd, ShiftType.Evening)) continue;
                  const sc =
                    (bCur === ShiftType.Off ? 100 : 0) +
                    getStaffExcessOff(bIdx) * 50 +
                    countsList[bIdx].W;
                  if (sc > bestScore) {
                    bestScore = sc;
                    bestB = bIdx;
                  }
                }
                if (bestB === -1) {
                  allCovered = false;
                  break;
                }
                helpers.push({ bIdx: bestB, day: vd });
              }

              if (allCovered) {
                const groupChanges: Array<{ sIdx: number; d: number; newShift: ShiftType }> = [
                  { sIdx, d: d - 2, newShift: p0 },
                  { sIdx, d: d - 1, newShift: p1 },
                  { sIdx, d, newShift: p2 }
                ];
                if (dayDSwapIdx !== -1) {
                  groupChanges.push({ sIdx: dayDSwapIdx, d, newShift: ShiftType.Morning });
                }
                for (const h of helpers) {
                  groupChanges.push({ sIdx: h.bIdx, d: h.day, newShift: ShiftType.Evening });
                }
                if (wouldGroupMoveExceedMaxMale(groupChanges)) continue;

                setCell(sIdx, d - 2, p0);
                setCell(sIdx, d - 1, p1);
                setCell(sIdx, d, p2);
                if (dayDSwapIdx !== -1) {
                  setCell(dayDSwapIdx, d, ShiftType.Morning);
                }
                for (const h of helpers) {
                  setCell(h.bIdx, h.day, ShiftType.Evening);
                }
                improved = true;
                unlocked = true;
                break;
              }
            }
          }

          if (!unlocked) break;
        }
      }
    }

    // --- STAGE B3c: 2-Day [2, W] -> [1, 2] + Same-Day (2 -> 1) Swap for Morning Shortages ---
    for (let d = 1; d < daysInMonth; d++) {
      while (dayMetrics[d]['1'].total < dailyTargets[d]['1']) {
        let unlocked = false;
        for (let sIdx = 0; sIdx < staffCount && !unlocked; sIdx++) {
          if (anchored[sIdx][d] || grid[sIdx][d] !== ShiftType.Off) continue;
          if (anchored[sIdx][d - 1] || grid[sIdx][d - 1] !== ShiftType.Evening) continue;
          if (!canApplyPairSameStaff(sIdx, d - 1, ShiftType.Morning, d, ShiftType.Evening)) continue;

          // Need a colleague on day d to swap Evening -> Morning
          let dayDSwapIdx = -1;
          for (let cIdx = 0; cIdx < staffCount; cIdx++) {
            if (cIdx === sIdx || anchored[cIdx][d] || grid[cIdx][d] !== ShiftType.Evening) continue;
            if (getStaffRemainingWorkingRoom(cIdx, '1') <= 0) continue;
            if (
              wouldGroupMoveExceedMaxMale([
                { sIdx, d: d - 1, newShift: ShiftType.Morning },
                { sIdx, d, newShift: ShiftType.Evening },
                { sIdx: cIdx, d, newShift: ShiftType.Morning }
              ])
            ) {
              continue;
            }
            if (canApplySingle(cIdx, d, ShiftType.Morning, true)) {
              dayDSwapIdx = cIdx;
              break;
            }
          }
          if (dayDSwapIdx === -1) continue;

          if (dayMetrics[d - 1]['2'].total > dailyTargets[d - 1]['2']) {
            setCell(sIdx, d - 1, ShiftType.Morning);
            setCell(sIdx, d, ShiftType.Evening);
            setCell(dayDSwapIdx, d, ShiftType.Morning);
            improved = true;
            unlocked = true;
            break;
          }

          // Find colleague on d-1 to cover Evening
          let bestB = -1;
          let bestScore = -Infinity;
          for (let bIdx = 0; bIdx < staffCount; bIdx++) {
            if (bIdx === sIdx || bIdx === dayDSwapIdx || anchored[bIdx][d - 1]) continue;
            const bCur = grid[bIdx][d - 1];
            if (bCur !== ShiftType.Off && bCur !== ShiftType.Morning) continue;
            if (getStaffRemainingWorkingRoom(bIdx, '2') <= 0) continue;
            if (
              wouldGroupMoveExceedMaxMale([
                { sIdx, d: d - 1, newShift: ShiftType.Morning },
                { sIdx, d, newShift: ShiftType.Evening },
                { sIdx: dayDSwapIdx, d, newShift: ShiftType.Morning },
                { sIdx: bIdx, d: d - 1, newShift: ShiftType.Evening }
              ])
            ) {
              continue;
            }
            if (!canApplySingle(bIdx, d - 1, ShiftType.Evening, true)) continue;
            const sc = (bCur === ShiftType.Off ? 100 : 0) + getStaffExcessOff(bIdx) * 50 + countsList[bIdx].W;
            if (sc > bestScore) {
              bestScore = sc;
              bestB = bIdx;
            }
          }
          if (bestB !== -1) {
            setCell(sIdx, d - 1, ShiftType.Morning);
            setCell(sIdx, d, ShiftType.Evening);
            setCell(dayDSwapIdx, d, ShiftType.Morning);
            setCell(bestB, d - 1, ShiftType.Evening);
            improved = true;
            unlocked = true;
          }
        }
        if (!unlocked) break;
      }
    }

    // --- STAGE B4: Next-Day [W, 1] -> [2, 2] Unlock for Evening Shortages ---
    // If nurse A has [W, 1] on [d, d+1], converting to [2, 2] (with surplus or colleague swap on d+1)
    // breaks the E->M forward block, fills day d's Evening shortage, and reduces A's W by 1.
    for (let d = 0; d < daysInMonth - 1; d++) {
      while (dayMetrics[d]['2'].total < dailyTargets[d]['2']) {
        let unlocked = false;
        for (let sIdx = 0; sIdx < staffCount && !unlocked; sIdx++) {
          if (anchored[sIdx][d] || grid[sIdx][d] !== ShiftType.Off) continue;
          if (anchored[sIdx][d + 1] || grid[sIdx][d + 1] !== ShiftType.Morning) continue;
          if (getStaffRemainingWorkingRoom(sIdx, '2') < 2) continue;
          if (!canApplyPairSameStaff(sIdx, d, ShiftType.Evening, d + 1, ShiftType.Evening)) continue;

          if (dayMetrics[d + 1]['1'].total > dailyTargets[d + 1]['1']) {
            setCell(sIdx, d, ShiftType.Evening);
            setCell(sIdx, d + 1, ShiftType.Evening);
            improved = true;
            unlocked = true;
            break;
          }

          // Find a colleague B on d+1 (Off or Evening) who can cover Morning (1)
          let bestB = -1;
          let bestScore = -Infinity;
          for (let bIdx = 0; bIdx < staffCount; bIdx++) {
            if (bIdx === sIdx || anchored[bIdx][d + 1]) continue;
            const bCur = grid[bIdx][d + 1];
            if (bCur !== ShiftType.Off && bCur !== ShiftType.Evening) continue;
            if (getStaffRemainingWorkingRoom(bIdx, '1') <= 0) continue;
            if (
              wouldGroupMoveExceedMaxMale([
                { sIdx, d, newShift: ShiftType.Evening },
                { sIdx, d: d + 1, newShift: ShiftType.Evening },
                { sIdx: bIdx, d: d + 1, newShift: ShiftType.Morning }
              ])
            ) {
              continue;
            }
            if (!canApplySingle(bIdx, d + 1, ShiftType.Morning, true)) continue;
            const sc =
              (bCur === ShiftType.Off ? 100 : 0) +
              getStaffExcessOff(bIdx) * 50 +
              countsList[bIdx].W;
            if (sc > bestScore) {
              bestScore = sc;
              bestB = bIdx;
            }
          }

          if (bestB !== -1) {
            setCell(sIdx, d, ShiftType.Evening);
            setCell(sIdx, d + 1, ShiftType.Evening);
            setCell(bestB, d + 1, ShiftType.Morning);
            improved = true;
            unlocked = true;
          }
        }
        if (!unlocked) break;
      }
    }

    // --- STAGE C3: Atomic Night-Shortage Recovery-Window Repair ---
    // When day d is short on Night (3), single-cell insertion fails if nurse A works during [d+1..d+offAfterNight].
    // Atomically assign A: d -> Night, [d+1..recEnd] -> Off, and cover every non-surplus vacated shift with Off colleagues.
    for (let d = 0; d < daysInMonth; d++) {
      while (dayMetrics[d]['3'].total < dailyTargets[d]['3']) {
        let repaired = false;
        const recEnd = Math.min(daysInMonth - 1, d + params.offAfterNightVal);

        // Prefer staff with highest excess W (or most W room) and remaining Night capacity
        const candOrder = Array.from({ length: staffCount }, (_, i) => i)
          .filter(sIdx => {
            if (anchored[sIdx][d] || grid[sIdx][d] === ShiftType.Night) return false;
            if (getStaffRemainingWorkingRoom(sIdx, '3') <= 0) return false;
            const cur = grid[sIdx][d];
            if (cur !== ShiftType.Off && !isCountedForDailyShiftTotal(cur)) return false;
            return true;
          })
          .sort((a, b) => {
            const wA = grid[a][d] === ShiftType.Off ? 1 : 0;
            const wB = grid[b][d] === ShiftType.Off ? 1 : 0;
            if (wA !== wB) return wB - wA;
            return getStaffRemainingWorkingRoom(b, '3') - getStaffRemainingWorkingRoom(a, '3');
          });

        for (const sIdx of candOrder) {
          // Verify no recovery day is anchored to a working shift
          let blockedAnchor = false;
          for (let k = d + 1; k <= recEnd; k++) {
            if (anchored[sIdx][k] && isWorkingDuty(grid[sIdx][k])) {
              blockedAnchor = true;
              break;
            }
          }
          if (blockedAnchor) continue;

          if (wouldExceedMaxMale(sIdx, d, ShiftType.Night)) continue;

          // Save and test sIdx row with d -> Night and non-anchored [d+1..recEnd] -> Off
          const saved: ShiftType[] = [];
          for (let k = d; k <= recEnd; k++) saved.push(grid[sIdx][k]);
          grid[sIdx][d] = ShiftType.Night;
          for (let k = d + 1; k <= recEnd; k++) {
            if (!anchored[sIdx][k]) grid[sIdx][k] = ShiftType.Off;
          }
          const rowOk = isStaffRowValid(sIdx);
          for (let k = d; k <= recEnd; k++) grid[sIdx][k] = saved[k - d];
          if (!rowOk) continue;

          // Check every day k in [d..recEnd] where sIdx vacates a counted M/E shift
          const covers: Array<{ bIdx: number; day: number; shift: ShiftType }> = [];
          const usedHelpers = new Set<number>([sIdx]);
          let allCovered = true;

          for (let k = d; k <= recEnd; k++) {
            const oldSh = saved[k - d];
            const oldCode = isCountedForDailyShiftTotal(oldSh);
            if (!oldCode) continue;
            // If k is anchored, sIdx didn't change it (only possible for k > d if non-working, already skipped)
            if (k > d && anchored[sIdx][k]) continue;
            // If day k already has surplus on oldCode, no helper needed
            if (dayMetrics[k][oldCode].total > dailyTargets[k][oldCode]) continue;

            // Find an Off colleague on day k to cover oldCode
            const coverType = shiftCodeToType(oldCode);
            let bestB = -1;
            let bestScore = -Infinity;
            for (let bIdx = 0; bIdx < staffCount; bIdx++) {
              if (usedHelpers.has(bIdx) || anchored[bIdx][k] || grid[bIdx][k] !== ShiftType.Off) continue;
              if (getStaffRemainingWorkingRoom(bIdx, oldCode) <= 0) continue;
              if (
                wouldGroupMoveExceedMaxMale([
                  { sIdx, d: k, newShift: k === d ? ShiftType.Night : ShiftType.Off },
                  { sIdx: bIdx, d: k, newShift: coverType }
                ])
              ) {
                continue;
              }
              if (!canApplySingle(bIdx, k, coverType, true)) continue;
              const score = getStaffExcessOff(bIdx) * 100 + countsList[bIdx].W * 10 + getStaffRemainingWorkingRoom(bIdx, oldCode);
              if (score > bestScore) {
                bestScore = score;
                bestB = bIdx;
              }
            }

            if (bestB === -1) {
              allCovered = false;
              break;
            }
            usedHelpers.add(bestB);
            covers.push({ bIdx: bestB, day: k, shift: coverType });
          }

          if (allCovered) {
            const atomicChanges: Array<{ sIdx: number; d: number; newShift: ShiftType }> = [
              { sIdx, d, newShift: ShiftType.Night }
            ];
            for (let k = d + 1; k <= recEnd; k++) {
              if (!anchored[sIdx][k]) atomicChanges.push({ sIdx, d: k, newShift: ShiftType.Off });
            }
            for (const c of covers) {
              atomicChanges.push({ sIdx: c.bIdx, d: c.day, newShift: c.shift });
            }
            if (wouldGroupMoveExceedMaxMale(atomicChanges)) continue;

            setCell(sIdx, d, ShiftType.Night);
            for (let k = d + 1; k <= recEnd; k++) {
              if (!anchored[sIdx][k]) setCell(sIdx, k, ShiftType.Off);
            }
            for (const c of covers) {
              setCell(c.bIdx, c.day, c.shift);
            }
            improved = true;
            repaired = true;
            break;
          }
        }

        if (!repaired) break;
      }
    }

    // --- STAGE D: Reduce Excess Off Days (W > maxOff) ---
    const staffOrderByExcess = Array.from({ length: staffCount }, (_, i) => i)
      .filter(i => getStaffExcessOff(i) > 0)
      .sort((a, b) => getStaffExcessOff(b) - getStaffExcessOff(a));

    for (const sIdx of staffOrderByExcess) {
      while (getStaffExcessOff(sIdx) > 0) {
        let bestMove: { d: number; shCode: '1' | '2' | '3'; priority: number } | null = null;

        for (let d = 0; d < daysInMonth; d++) {
          if (anchored[sIdx][d] || grid[sIdx][d] !== ShiftType.Off) continue;

          // Prefer Morning -> Evening -> Night (avoid creating unnecessary 2-day recovery W from Nights unless needed)
          const candCodes: Array<'1' | '2' | '3'> = ['1', '2', '3'];
          for (const shCode of candCodes) {
            const room = getStaffRemainingWorkingRoom(sIdx, shCode);
            if (room <= 0) continue;
            const shType = shiftCodeToType(shCode);
            if (!canApplySingle(sIdx, d, shType)) continue;

            const deficit = Math.max(0, dailyTargets[d][shCode] - dayMetrics[d][shCode].total);
            const needSenior = !isHA && groupStaff[sIdx].isSenior && dayMetrics[d][shCode].seniors < params.minSeniorVal;
            const softPenalty = violatesSoftBalanceIfAdded(sIdx, d, shCode) ? -40 : 0;
            const caringNightPenalty = shCode === '3' && groupStaff[sIdx].hasCaringHours ? -60 : 0;
            const shiftBaseScore = shCode === '1' ? 30 : shCode === '2' ? 20 : 5;
            const coverageRatio = dayMetrics[d][shCode].total / Math.max(1, dailyTargets[d][shCode]);
            const priority =
              deficit * 1000 +
              (needSenior ? 200 : 0) +
              shiftBaseScore +
              softPenalty +
              caringNightPenalty -
              coverageRatio * 25 +
              Math.min(room, 15);

            if (!bestMove || priority > bestMove.priority) {
              bestMove = { d, shCode, priority };
            }
          }
        }

        if (!bestMove) break;
        setCell(sIdx, bestMove.d, shiftCodeToType(bestMove.shCode));
        improved = true;
      }
    }

    const wardStillShort = hasAnyShortage();

    // --- STAGE E: Replace Isolated Single Night on Surplus Day if Excess W or Ward Has Shortages ---
    // Converting an isolated single Night (which forces `offAfterNight` recovery W days) into Morning/Evening
    // on a Night-surplus day unlocks recovery days that Stage A/D can then turn from W into working shifts.
    for (let sIdx = 0; sIdx < staffCount; sIdx++) {
      if (getStaffExcessOff(sIdx) <= 0 && !wardStillShort) continue;
      for (let d = 0; d < daysInMonth; d++) {
        if (anchored[sIdx][d] || grid[sIdx][d] !== ShiftType.Night) continue;
        if (dayMetrics[d]['3'].total <= dailyTargets[d]['3']) continue;
        const prevIsN = d > 0 && getBaseShiftCode(grid[sIdx][d - 1]) === '3';
        const nextIsN = d < daysInMonth - 1 && getBaseShiftCode(grid[sIdx][d + 1]) === '3';
        if (prevIsN || nextIsN) continue;

        const replacements: Array<'1' | '2'> = ['1', '2'];
        let replaced = false;
        for (const repCode of replacements) {
          if (getStaffRemainingWorkingRoom(sIdx, repCode) <= 0) continue;
          const repType = shiftCodeToType(repCode);
          if (canApplySingle(sIdx, d, repType)) {
            setCell(sIdx, d, repType);
            improved = true;
            replaced = true;
            break;
          }
        }
        if (replaced) break;
      }
    }

    // --- STAGE E2: Transfer a Night / Night-Block to a Headroom Colleague (or Adjacent-Night Colleague when Short) ---
    // Moving an isolated single night onto a colleague already working an adjacent night costs 0 extra recovery W
    // while freeing `offAfterNight` recovery days on sIdx to resolve shortages or excess W!
    for (let sIdx = 0; sIdx < staffCount; sIdx++) {
      const hasExcessW = getStaffExcessOff(sIdx) > 0;
      if (!hasExcessW && !wardStillShort) continue;
      let transferred = false;

      // E2a: Single-night transfer (when excessW === 0 and wardStillShort, ONLY merge onto an adjacent night so isolated nights strictly decrease!)
      for (let d = 0; d < daysInMonth && !transferred; d++) {
        if (anchored[sIdx][d] || grid[sIdx][d] !== ShiftType.Night) continue;
        const prevIsN = d > 0 && getBaseShiftCode(grid[sIdx][d - 1]) === '3';
        const nextIsN = d < daysInMonth - 1 && getBaseShiftCode(grid[sIdx][d + 1]) === '3';
        if (prevIsN || nextIsN) continue;

        const repCodes: Array<'1' | '2'> = ['1', '2'];
        for (const repCode of repCodes) {
          if (getStaffRemainingWorkingRoom(sIdx, repCode) <= 0) continue;
          const repType = shiftCodeToType(repCode);
          if (!canApplySingle(sIdx, d, repType)) continue;

          // Find a colleague B who can take Night on day d without exceeding B's maxOff or creating a shortage
          for (let bIdx = 0; bIdx < staffCount && !transferred; bIdx++) {
            if (bIdx === sIdx || anchored[bIdx][d]) continue;
            const bCur = grid[bIdx][d];
            if (bCur === ShiftType.Night) continue;
            // If sIdx doesn't have excess W, require B to already be adjacent to a Night (strictly reduces total isolated nights & ward W!)
            if (!hasExcessW) {
              const bAdjN =
                (d > 0 && getBaseShiftCode(grid[bIdx][d - 1]) === '3') ||
                (d < daysInMonth - 1 && getBaseShiftCode(grid[bIdx][d + 1]) === '3');
              if (!bAdjN) continue;
            }
            const bCurCode = isCountedForDailyShiftTotal(bCur);
            if (bCur !== ShiftType.Off && !bCurCode) continue;
            // If B was working a shift other than repCode, make sure removing B from bCurCode does not create a shortage
            if (bCurCode && bCurCode !== repCode && dayMetrics[d][bCurCode].total <= dailyTargets[d][bCurCode]) {
              continue;
            }
            if (getStaffRemainingWorkingRoom(bIdx, '3') <= 0) continue;
            if (
              wouldGroupMoveExceedMaxMale([
                { sIdx, d, newShift: repType },
                { sIdx: bIdx, d, newShift: ShiftType.Night }
              ])
            ) {
              continue;
            }
            if (!canApplySingle(bIdx, d, ShiftType.Night, true)) continue;

            // Only accept if B won't end up with excess W (taking Night on day d doesn't add W unless B already has W after d, which canApplySingle verified)
            const bNewW = countsList[bIdx].W - (bCur === ShiftType.Off ? 1 : 0);
            if (Number.isFinite(limitsList[bIdx].maxOff) && bNewW > limitsList[bIdx].maxOff) continue;

            setCell(sIdx, d, repType);
            setCell(bIdx, d, ShiftType.Night);
            improved = true;
            transferred = true;
          }
          if (transferred) break;
        }
      }

      // E2b: 2-Night block transfer ([d, d+1] = [3, 3] followed by recovery W's) from excess-W nurse sIdx to headroom nurse bIdx
      if (hasExcessW && !transferred && params.maxConsecutiveNightVal >= 2 && params.offAfterNightVal >= 1) {
        for (let d = 0; d < daysInMonth - 1 && !transferred; d++) {
          if (anchored[sIdx][d] || anchored[sIdx][d + 1]) continue;
          if (grid[sIdx][d] !== ShiftType.Night || grid[sIdx][d + 1] !== ShiftType.Night) continue;
          // Ensure this is a clean 2-night block (not part of a 3-night block) and actually has at least 1 recovery W in-month
          if (d > 0 && getBaseShiftCode(grid[sIdx][d - 1]) === '3') continue;
          if (d + 2 < daysInMonth && getBaseShiftCode(grid[sIdx][d + 2]) === '3') continue;
          if (d + 2 >= daysInMonth || grid[sIdx][d + 2] !== ShiftType.Off || anchored[sIdx][d + 2]) continue;

          // Candidate replacements for sIdx on [d, d+1] and freed recovery day d+2 (reducing sIdx's W by 1 immediately)
          const replacementCombos: Array<[ShiftType, ShiftType, ShiftType]> = [
            [ShiftType.Morning, ShiftType.Morning, ShiftType.Morning],
            [ShiftType.Evening, ShiftType.Evening, ShiftType.Morning],
            [ShiftType.Morning, ShiftType.Evening, ShiftType.Evening],
            [ShiftType.Morning, ShiftType.Morning, ShiftType.Evening],
            [ShiftType.Evening, ShiftType.Morning, ShiftType.Morning], // invalid E->M filtered by isStaffRowValid
            [ShiftType.Morning, ShiftType.Off, ShiftType.Morning]
          ].filter(([s0, s1]) => !(s0 === ShiftType.Evening && s1 === ShiftType.Morning)) as Array<[ShiftType, ShiftType, ShiftType]>;

          for (let bIdx = 0; bIdx < staffCount && !transferred; bIdx++) {
            if (bIdx === sIdx) continue;
            if (getStaffExcessOff(bIdx) > 0) continue;
            if (anchored[bIdx][d] || anchored[bIdx][d + 1]) continue;
            if (grid[bIdx][d] === ShiftType.Night || grid[bIdx][d + 1] === ShiftType.Night) continue;

            // Check that B has enough N room (2) and enough W headroom if recovery days aren't already W
            if (getStaffRemainingWorkingRoom(bIdx, '3') < 2) continue;

            const recEnd = Math.min(daysInMonth - 1, d + 1 + params.offAfterNightVal);
            let bBlocked = false;
            let bExtraW = 0;
            const bOldShifts: ShiftType[] = [];
            for (let k = d; k <= recEnd; k++) {
              if (anchored[bIdx][k]) {
                // Allowed only if k >= d+2 and anchor is already Off/Leave (non-working)
                if (k < d + 2 || isWorkingDuty(grid[bIdx][k])) {
                  bBlocked = true;
                  break;
                }
              }
              bOldShifts.push(grid[bIdx][k]);
              if (k < d + 2 && grid[bIdx][k] === ShiftType.Off) bExtraW--;
              if (k >= d + 2 && grid[bIdx][k] !== ShiftType.Off && !anchored[bIdx][k]) bExtraW++;
            }
            if (bBlocked) continue;
            if (Number.isFinite(limitsList[bIdx].maxOff) && countsList[bIdx].W + bExtraW > limitsList[bIdx].maxOff) {
              continue;
            }

            // Test B row validity if B takes [3, 3, W, ...] on [d..recEnd]
            for (let k = d; k <= recEnd; k++) {
              if (!anchored[bIdx][k]) {
                grid[bIdx][k] = k < d + 2 ? ShiftType.Night : ShiftType.Off;
              }
            }
            const bRowOk = isStaffRowValid(bIdx);
            for (let k = d; k <= recEnd; k++) {
              grid[bIdx][k] = bOldShifts[k - d];
            }
            if (!bRowOk) continue;

            // Now find a combo for sIdx on [d, d+1, d+2] that keeps sIdx valid, reduces sIdx's W, and preserves all daily minimums
            const sOld0 = grid[sIdx][d];
            const sOld1 = grid[sIdx][d + 1];
            const sOld2 = grid[sIdx][d + 2];

            // Build candidate combos starting with matching B's vacated shifts on d, d+1, d+2
            const preferredCombos: Array<[ShiftType, ShiftType, ShiftType]> = [];
            const matchOrM = (sh: ShiftType) =>
              sh === ShiftType.Evening ? ShiftType.Evening : ShiftType.Morning;
            preferredCombos.push([matchOrM(bOldShifts[0]), matchOrM(bOldShifts[1]), matchOrM(bOldShifts[2] ?? ShiftType.Morning)]);
            for (const c of replacementCombos) {
              if (c[1] !== ShiftType.Off) preferredCombos.push(c);
            }

            for (const [n0, n1, n2] of preferredCombos) {
              grid[sIdx][d] = n0;
              grid[sIdx][d + 1] = n1;
              grid[sIdx][d + 2] = n2;
              const sRowOk = isStaffRowValid(sIdx);
              grid[sIdx][d] = sOld0;
              grid[sIdx][d + 1] = sOld1;
              grid[sIdx][d + 2] = sOld2;
              if (!sRowOk) continue;

              // Check daily targets across [d..recEnd] do not drop below target (or worsen existing shortage)
              let dailyOk = true;
              for (let k = d; k <= recEnd && dailyOk; k++) {
                const delta: Record<'1' | '2' | '3', number> = { '1': 0, '2': 0, '3': 0 };
                const bOldC = isCountedForDailyShiftTotal(bOldShifts[k - d]);
                if (bOldC) delta[bOldC]--;
                const bNewSh = anchored[bIdx][k] ? grid[bIdx][k] : (k < d + 2 ? ShiftType.Night : ShiftType.Off);
                const bNewC = isCountedForDailyShiftTotal(bNewSh);
                if (bNewC) delta[bNewC]++;

                if (k <= d + 2) {
                  const sOldC = isCountedForDailyShiftTotal(k === d ? sOld0 : k === d + 1 ? sOld1 : sOld2);
                  if (sOldC) delta[sOldC]--;
                  const sNewC = isCountedForDailyShiftTotal(k === d ? n0 : k === d + 1 ? n1 : n2);
                  if (sNewC) delta[sNewC]++;
                }

                for (const code of ['1', '2', '3'] as const) {
                  if (delta[code] < 0) {
                    const newTot = dayMetrics[k][code].total + delta[code];
                    if (newTot < dailyTargets[k][code]) {
                      dailyOk = false;
                      break;
                    }
                  }
                }
              }

              if (dailyOk) {
                const e2bChanges: Array<{ sIdx: number; d: number; newShift: ShiftType }> = [
                  { sIdx, d, newShift: n0 },
                  { sIdx, d: d + 1, newShift: n1 },
                  { sIdx, d: d + 2, newShift: n2 }
                ];
                for (let k = d; k <= recEnd; k++) {
                  if (!anchored[bIdx][k]) {
                    e2bChanges.push({ sIdx: bIdx, d: k, newShift: k < d + 2 ? ShiftType.Night : ShiftType.Off });
                  }
                }
                if (wouldGroupMoveExceedMaxMale(e2bChanges)) continue;

                for (let k = d; k <= recEnd; k++) {
                  if (!anchored[bIdx][k]) {
                    setCell(bIdx, k, k < d + 2 ? ShiftType.Night : ShiftType.Off);
                  }
                }
                setCell(sIdx, d, n0);
                setCell(sIdx, d + 1, n1);
                setCell(sIdx, d + 2, n2);
                improved = true;
                transferred = true;
                break;
              }
            }
          }
        }
      }
    }

    // --- STAGE F: Unblock Trapped W After Evening Streak ([2, W] -> [1, 1/2] and [2, 2, W] -> [1, 1, 1] / [1, 2, 2]) ---
    for (let sIdx = 0; sIdx < staffCount; sIdx++) {
      if (getStaffExcessOff(sIdx) <= 0) continue;
      let unblocked = false;
      for (let d = 1; d < daysInMonth && !unblocked; d++) {
        if (anchored[sIdx][d] || grid[sIdx][d] !== ShiftType.Off) continue;
        if (anchored[sIdx][d - 1] || grid[sIdx][d - 1] !== ShiftType.Evening) continue;

        // Case F1: [d-1, d] = [2, W] -> [1, 1/2]
        for (const dNew of [ShiftType.Morning, ShiftType.Evening]) {
          if (!canApplyPairSameStaff(sIdx, d - 1, ShiftType.Morning, d, dNew)) continue;

          if (dayMetrics[d - 1]['2'].total > dailyTargets[d - 1]['2']) {
            setCell(sIdx, d - 1, ShiftType.Morning);
            setCell(sIdx, d, dNew);
            improved = true;
            unblocked = true;
            break;
          }

          // Find a colleague B on Morning at d-1 who can swap to Evening
          for (let bIdx = 0; bIdx < staffCount; bIdx++) {
            if (bIdx === sIdx || anchored[bIdx][d - 1] || grid[bIdx][d - 1] !== ShiftType.Morning) continue;
            if (getStaffRemainingWorkingRoom(bIdx, '2') <= 0) continue;
            if (
              wouldGroupMoveExceedMaxMale([
                { sIdx, d: d - 1, newShift: ShiftType.Morning },
                { sIdx, d, newShift: dNew },
                { sIdx: bIdx, d: d - 1, newShift: ShiftType.Evening }
              ])
            ) {
              continue;
            }
            if (!canApplySingle(bIdx, d - 1, ShiftType.Evening, true)) continue;

            setCell(sIdx, d - 1, ShiftType.Morning);
            setCell(sIdx, d, dNew);
            setCell(bIdx, d - 1, ShiftType.Evening);
            improved = true;
            unblocked = true;
            break;
          }
          if (unblocked) break;
        }

        // Case F2: [d-2, d-1, d] = [2, 2, W] -> [1, 2, 2] or [1, 1, 1]
        if (!unblocked && d >= 2 && !anchored[sIdx][d - 2] && grid[sIdx][d - 2] === ShiftType.Evening) {
          const f2Patterns: Array<[ShiftType, ShiftType, ShiftType]> = [
            [ShiftType.Morning, ShiftType.Evening, ShiftType.Evening],
            [ShiftType.Morning, ShiftType.Morning, ShiftType.Morning]
          ];
          for (const [p0, p1, p2] of f2Patterns) {
            const old0 = grid[sIdx][d - 2];
            const old1 = grid[sIdx][d - 1];
            const old2 = grid[sIdx][d];
            grid[sIdx][d - 2] = p0;
            grid[sIdx][d - 1] = p1;
            grid[sIdx][d] = p2;
            const ok = isStaffRowValid(sIdx);
            grid[sIdx][d - 2] = old0;
            grid[sIdx][d - 1] = old1;
            grid[sIdx][d] = old2;
            if (!ok) continue;

            const vacDays = p1 === ShiftType.Evening ? [d - 2] : [d - 2, d - 1];
            const helpers: Array<{ bIdx: number; day: number }> = [];
            let allOk = true;
            for (const vd of vacDays) {
              if (dayMetrics[vd]['2'].total > dailyTargets[vd]['2']) continue;
              let foundB = -1;
              for (let bIdx = 0; bIdx < staffCount; bIdx++) {
                if (bIdx === sIdx || anchored[bIdx][vd] || grid[bIdx][vd] !== ShiftType.Morning) continue;
                if (helpers.some(h => h.bIdx === bIdx)) continue;
                if (getStaffRemainingWorkingRoom(bIdx, '2') <= 0) continue;
                if (canApplySingle(bIdx, vd, ShiftType.Evening, true)) {
                  foundB = bIdx;
                  break;
                }
              }
              if (foundB === -1) {
                allOk = false;
                break;
              }
              helpers.push({ bIdx: foundB, day: vd });
            }

            if (allOk) {
              const f2Changes: Array<{ sIdx: number; d: number; newShift: ShiftType }> = [
                { sIdx, d: d - 2, newShift: p0 },
                { sIdx, d: d - 1, newShift: p1 },
                { sIdx, d, newShift: p2 }
              ];
              for (const h of helpers) {
                f2Changes.push({ sIdx: h.bIdx, d: h.day, newShift: ShiftType.Evening });
              }
              if (wouldGroupMoveExceedMaxMale(f2Changes)) continue;

              setCell(sIdx, d - 2, p0);
              setCell(sIdx, d - 1, p1);
              setCell(sIdx, d, p2);
              for (const h of helpers) setCell(h.bIdx, h.day, ShiftType.Evening);
              improved = true;
              unblocked = true;
              break;
            }
          }
        }
      }
    }

    // --- STAGE E3: Merge Two Adjacent Isolated Single Nights into One 2-Night Block ---
    // If nurse A has an isolated Night at day d ([3, W, W]) and colleague B has an isolated Night
    // at day d-1 ([3, W, W, shift]), extending B to [3, 3, W, W] on [d-1..d+offAfterNight] while A replaces
    // day d with M/E and covers B's shifted recovery day eliminates an entire 2-day recovery W block!
    if (params.maxConsecutiveNightVal >= 2 && params.offAfterNightVal >= 1) {
      for (let sIdx = 0; sIdx < staffCount; sIdx++) {
        if (getStaffExcessOff(sIdx) <= 0 && !wardStillShort) continue;
        let merged = false;

        for (let d = 1; d < daysInMonth && !merged; d++) {
          if (anchored[sIdx][d] || grid[sIdx][d] !== ShiftType.Night) continue;
          if (getBaseShiftCode(grid[sIdx][d - 1]) === '3') continue;
          if (d < daysInMonth - 1 && getBaseShiftCode(grid[sIdx][d + 1]) === '3') continue;

          const recEnd = Math.min(daysInMonth - 1, d + params.offAfterNightVal);

          for (let bIdx = 0; bIdx < staffCount && !merged; bIdx++) {
            if (bIdx === sIdx) continue;
            if (anchored[bIdx][d] || grid[bIdx][d] !== ShiftType.Off) continue;
            // B must have an isolated single Night on d-1
            if (getBaseShiftCode(grid[bIdx][d - 1]) !== '3') continue;
            if (d >= 2 && getBaseShiftCode(grid[bIdx][d - 2]) === '3') continue;
            if (getStaffRemainingWorkingRoom(bIdx, '3') <= 0) continue;

            // Check B's new recovery window [d+1..recEnd]
            let bBlocked = false;
            const bSaved: ShiftType[] = [];
            let bDeltaW = -1; // d changes W -> 3
            for (let k = d; k <= recEnd; k++) {
              bSaved.push(grid[bIdx][k]);
              if (k > d) {
                if (anchored[bIdx][k]) {
                  if (isWorkingDuty(grid[bIdx][k])) {
                    bBlocked = true;
                    break;
                  }
                } else if (grid[bIdx][k] !== ShiftType.Off) {
                  bDeltaW++;
                }
              }
            }
            if (bBlocked) continue;
            if (Number.isFinite(limitsList[bIdx].maxOff) && countsList[bIdx].W + bDeltaW > limitsList[bIdx].maxOff) {
              continue;
            }

            // Test B row validity
            grid[bIdx][d] = ShiftType.Night;
            for (let k = d + 1; k <= recEnd; k++) {
              if (!anchored[bIdx][k]) grid[bIdx][k] = ShiftType.Off;
            }
            const bOk = isStaffRowValid(bIdx);
            for (let k = d; k <= recEnd; k++) grid[bIdx][k] = bSaved[k - d];
            if (!bOk) continue;

            // Now test A replacing d: 3 -> repType and covering any non-surplus shift B vacated on recEnd
            const bVacShift = recEnd > d && !anchored[bIdx][recEnd] ? bSaved[recEnd - d] : ShiftType.Off;
            const bVacCode = isCountedForDailyShiftTotal(bVacShift);
            const needCoverRecEnd = bVacCode !== null && dayMetrics[recEnd][bVacCode].total <= dailyTargets[recEnd][bVacCode];

            for (const repCode of ['1', '2'] as const) {
              if (getStaffRemainingWorkingRoom(sIdx, repCode) <= 0) continue;
              const repType = shiftCodeToType(repCode);

              if (needCoverRecEnd && bVacCode) {
                // A covers recEnd with bVacShift (A was on recovery W at recEnd)
                if (anchored[sIdx][recEnd] || grid[sIdx][recEnd] !== ShiftType.Off) continue;
                const extraRoom = bVacCode === repCode ? 2 : 1;
                if (getStaffRemainingWorkingRoom(sIdx, bVacCode) < extraRoom) continue;
                const e3Changes: Array<{ sIdx: number; d: number; newShift: ShiftType }> = [
                  { sIdx: bIdx, d, newShift: ShiftType.Night },
                  { sIdx, d, newShift: repType },
                  { sIdx, d: recEnd, newShift: shiftCodeToType(bVacCode) }
                ];
                for (let k = d + 1; k <= recEnd; k++) {
                  if (!anchored[bIdx][k]) e3Changes.push({ sIdx: bIdx, d: k, newShift: ShiftType.Off });
                }
                if (wouldGroupMoveExceedMaxMale(e3Changes)) continue;
                if (!canApplyPairSameStaff(sIdx, d, repType, recEnd, shiftCodeToType(bVacCode), true)) continue;

                // Apply atomic merge
                setCell(bIdx, d, ShiftType.Night);
                for (let k = d + 1; k <= recEnd; k++) {
                  if (!anchored[bIdx][k]) setCell(bIdx, k, ShiftType.Off);
                }
                setCell(sIdx, d, repType);
                setCell(sIdx, recEnd, shiftCodeToType(bVacCode));
                improved = true;
                merged = true;
                break;
              } else {
                // recEnd either already Off or has surplus — just verify all vacated days on [d+1..recEnd] have surplus
                let surplusOk = true;
                for (let k = d + 1; k <= recEnd; k++) {
                  if (anchored[bIdx][k]) continue;
                  const c = isCountedForDailyShiftTotal(bSaved[k - d]);
                  if (c && dayMetrics[k][c].total <= dailyTargets[k][c]) {
                    surplusOk = false;
                    break;
                  }
                }
                if (!surplusOk) continue;
                const e3Changes: Array<{ sIdx: number; d: number; newShift: ShiftType }> = [
                  { sIdx: bIdx, d, newShift: ShiftType.Night },
                  { sIdx, d, newShift: repType }
                ];
                for (let k = d + 1; k <= recEnd; k++) {
                  if (!anchored[bIdx][k]) e3Changes.push({ sIdx: bIdx, d: k, newShift: ShiftType.Off });
                }
                if (wouldGroupMoveExceedMaxMale(e3Changes)) continue;
                if (!canApplySingle(sIdx, d, repType, true)) continue;

                setCell(bIdx, d, ShiftType.Night);
                for (let k = d + 1; k <= recEnd; k++) {
                  if (!anchored[bIdx][k]) setCell(bIdx, k, ShiftType.Off);
                }
                setCell(sIdx, d, repType);
                improved = true;
                merged = true;
                break;
              }
            }
          }
        }
      }
    }

    // --- STAGE G: Cross-Staff W Rebalancing Swap ---
    // If staff A still has excess W (> maxOff) and colleague B has W headroom (W + 1 <= maxOff),
    // swap (A: W -> sh, B: sh -> W) on any valid day d. Daily shift totals remain 100% identical!
    for (let sIdx = 0; sIdx < staffCount; sIdx++) {
      if (getStaffExcessOff(sIdx) <= 0) continue;
      let swapped = false;

      for (let d = 0; d < daysInMonth && !swapped; d++) {
        if (anchored[sIdx][d] || grid[sIdx][d] !== ShiftType.Off) continue;

        for (let bIdx = 0; bIdx < staffCount && !swapped; bIdx++) {
          if (bIdx === sIdx || anchored[bIdx][d]) continue;
          const bMaxOff = limitsList[bIdx].maxOff;
          if (Number.isFinite(bMaxOff) && countsList[bIdx].W + 1 > bMaxOff) continue;
          if (countsList[bIdx].W + 1 >= countsList[sIdx].W) continue;

          const bShift = grid[bIdx][d];
          const bCode = isCountedForDailyShiftTotal(bShift);
          if (!bCode) continue;
          if (getStaffRemainingWorkingRoom(sIdx, bCode) <= 0) continue;

          // Preserve senior minimum coverage
          if (
            !isHA &&
            groupStaff[bIdx].isSenior &&
            !groupStaff[sIdx].isSenior &&
            dayMetrics[d][bCode].seniors <= params.minSeniorVal
          ) {
            continue;
          }

          if (
            wouldGroupMoveExceedMaxMale([
              { sIdx, d, newShift: bShift },
              { sIdx: bIdx, d, newShift: ShiftType.Off }
            ])
          ) {
            continue;
          }
          if (!canApplySingle(sIdx, d, bShift, true)) continue;
          if (!canApplySingle(bIdx, d, ShiftType.Off)) continue;

          setCell(sIdx, d, bShift);
          setCell(bIdx, d, ShiftType.Off);
          improved = true;
          swapped = true;
        }
      }
    }

    // --- STAGE H: Senior Coverage Repair (Non-HA) ---
    if (!isHA && params.minSeniorVal > 0) {
      for (let d = 0; d < daysInMonth; d++) {
        for (const needCode of ['3', '2', '1'] as const) {
          while (dayMetrics[d][needCode].seniors < params.minSeniorVal) {
            const needType = shiftCodeToType(needCode);
            let fixed = false;

            // H1: Swap a Senior working another shift (with senior surplus) with a Junior on needCode
            for (let senIdx = 0; senIdx < staffCount && !fixed; senIdx++) {
              if (!groupStaff[senIdx].isSenior || anchored[senIdx][d]) continue;
              const senCurCode = isCountedForDailyShiftTotal(grid[senIdx][d]);
              if (!senCurCode || senCurCode === needCode) continue;
              if (dayMetrics[d][senCurCode].seniors <= params.minSeniorVal) continue;
              if (getStaffRemainingWorkingRoom(senIdx, needCode) <= 0) continue;
              if (!canApplySingle(senIdx, d, needType, true)) continue;

              const senCurType = shiftCodeToType(senCurCode);
              for (let jrIdx = 0; jrIdx < staffCount; jrIdx++) {
                if (groupStaff[jrIdx].isSenior || anchored[jrIdx][d]) continue;
                if (isCountedForDailyShiftTotal(grid[jrIdx][d]) !== needCode) continue;
                if (getStaffRemainingWorkingRoom(jrIdx, senCurCode) <= 0) continue;
                if (
                  wouldGroupMoveExceedMaxMale([
                    { sIdx: senIdx, d, newShift: needType },
                    { sIdx: jrIdx, d, newShift: senCurType }
                  ])
                ) {
                  continue;
                }
                if (!canApplySingle(jrIdx, d, senCurType, true)) continue;

                setCell(senIdx, d, needType);
                setCell(jrIdx, d, senCurType);
                improved = true;
                fixed = true;
                break;
              }
            }

            // H2: Assign an Off Senior directly to needCode (and optionally release a Junior to Off if surplus & W < maxOff)
            if (!fixed) {
              for (let senIdx = 0; senIdx < staffCount && !fixed; senIdx++) {
                if (!groupStaff[senIdx].isSenior || anchored[senIdx][d] || grid[senIdx][d] !== ShiftType.Off) continue;
                if (getStaffRemainingWorkingRoom(senIdx, needCode) <= 0) continue;
                if (!canApplySingle(senIdx, d, needType, true)) continue;

                const senNeedsMaleSwap = wouldExceedMaxMale(senIdx, d, needType);

                // Prefer swapping with a Junior on needCode who has W headroom (and MUST swap with a Male Junior if male cap is full)
                let jrSwap = -1;
                if (senNeedsMaleSwap || dayMetrics[d][needCode].total >= dailyTargets[d][needCode]) {
                  for (let jrIdx = 0; jrIdx < staffCount; jrIdx++) {
                    if (groupStaff[jrIdx].isSenior || anchored[jrIdx][d]) continue;
                    if (isCountedForDailyShiftTotal(grid[jrIdx][d]) !== needCode) continue;
                    if (senNeedsMaleSwap && !groupStaff[jrIdx].isMale) continue;
                    const jrMaxOff = limitsList[jrIdx].maxOff;
                    if (Number.isFinite(jrMaxOff) && countsList[jrIdx].W + 1 > jrMaxOff) continue;
                    if (canApplySingle(jrIdx, d, ShiftType.Off)) {
                      jrSwap = jrIdx;
                      break;
                    }
                  }
                }

                if (senNeedsMaleSwap && jrSwap === -1) continue;

                setCell(senIdx, d, needType);
                if (jrSwap !== -1) setCell(jrSwap, d, ShiftType.Off);
                improved = true;
                fixed = true;
              }
            }

            if (!fixed) break;
          }
        }
      }
    }

      if (!improved) break;
    }
  };

  runLocalSwapPasses(35);

  const computeCurrentScore = (): ScheduleScore => {
    let maleOverflow = 0;
    let totalShortage = 0;
    let seniorShortage = 0;
    let softBalanceOverflow = 0;
    for (let d = 0; d < daysInMonth; d++) {
      for (const shCode of ['1', '2', '3'] as const) {
        const m = dayMetrics[d][shCode];
        totalShortage += Math.max(0, dailyTargets[d][shCode] - m.total);
        if (!isHA) {
          seniorShortage += Math.max(0, params.minSeniorVal - m.seniors);
        }
        if (params.maxMaleVal > 0) {
          maleOverflow += Math.max(0, m.males - params.maxMaleVal);
        }
        if (params.maxCaringHoursVal > 0) {
          softBalanceOverflow += Math.max(0, m.caring - params.maxCaringHoursVal);
        }
      }
    }

    let totalExcessOff = 0;
    let sumW = 0;
    for (let sIdx = 0; sIdx < staffCount; sIdx++) {
      totalExcessOff += getStaffExcessOff(sIdx);
      sumW += countsList[sIdx].W;
    }
    const avgW = staffCount > 0 ? sumW / staffCount : 0;
    let offSpreadPenalty = 0;
    for (let sIdx = 0; sIdx < staffCount; sIdx++) {
      const diff = countsList[sIdx].W - avgW;
      offSpreadPenalty += diff * diff;
    }

    return {
      maleOverflow,
      totalShortage,
      totalExcessOff,
      seniorShortage,
      softBalanceOverflow,
      offSpreadPenalty
    };
  };

  // --- STAGE I: Full-Month Single-Staff Exact Sequence+Limit DP with Guided Local Search (GLS) ---
  // Re-optimizes an entire 31-day row for one staff member at a time using dynamic programming over
  // exact sequence states (prevShift, consecutiveDuty, consecutiveEvening, consecutiveNight, mandatoryOffRemaining)
  // while strictly preserving every anchor, max male per shift, and individual monthly shift limits.
  const runDeepDP = options?.runDeepDP ?? true;
  const dpSweeps = options?.dpSweeps ?? 12;

  if (runDeepDP && staffCount > 0 && dpSweeps > 0) {
    let bestScore = computeCurrentScore();
    const isPerfect = (sc: ScheduleScore) =>
      sc.maleOverflow === 0 &&
      sc.totalShortage === 0 &&
      sc.totalExcessOff === 0 &&
      sc.seniorShortage === 0 &&
      sc.softBalanceOverflow === 0;

    if (!isPerfect(bestScore)) {
      let bestGrid: ShiftType[][] = grid.map(row => row.slice());

      // Precompute suffix anchored working-limit counts per staff so DP strictly reserves future anchors
      const remAncM: number[][] = [];
      const remAncE: number[][] = [];
      const remAncN: number[][] = [];
      for (let sIdx = 0; sIdx < staffCount; sIdx++) {
        const aM = new Array<number>(daysInMonth + 1).fill(0);
        const aE = new Array<number>(daysInMonth + 1).fill(0);
        const aN = new Array<number>(daysInMonth + 1).fill(0);
        for (let d = daysInMonth - 1; d >= 0; d--) {
          aM[d] = aM[d + 1];
          aE[d] = aE[d + 1];
          aN[d] = aN[d + 1];
          if (anchored[sIdx][d]) {
            const b = getStaffLimitBucket(grid[sIdx][d]);
            if (b === '1') aM[d]++;
            else if (b === '2') aE[d]++;
            else if (b === '3') aN[d]++;
          }
        }
        remAncM.push(aM);
        remAncE.push(aE);
        remAncN.push(aN);
      }

      const dayWeights: Array<Record<'1' | '2' | '3', number>> = Array.from({ length: daysInMonth }, () => ({
        '1': 10000,
        '2': 10000,
        '3': 10000
      }));

      type DPNode = {
        prevCode: number; // 0=rest, 1=M, 2=E, 3=N
        cd: number;
        ce: number;
        cn: number;
        mandOff: number;
        usedM: number;
        usedE: number;
        usedN: number;
        usedW: number;
        score: number;
        parentIdx: number;
        shift: ShiftType;
      };

      const baseToNum = (b: ReturnType<typeof getBaseShiftCode>): number => {
        if (b === '1') return 1;
        if (b === '2') return 2;
        if (b === '3') return 3;
        return 0;
      };

      const candidateNonAnchored: ShiftType[] = [
        ShiftType.Off,
        ShiftType.Morning,
        ShiftType.Evening,
        ShiftType.Night
      ];

      const reoptimizeStaffRowDP = (sIdx: number, packMode: boolean): boolean => {
        const member = groupStaff[sIdx];
        const lim = limitsList[sIdx];
        const initSeq = initialSeqList[sIdx];
        const hasFinM = Number.isFinite(lim.maxMorning);
        const hasFinE = Number.isFinite(lim.maxEvening);
        const hasFinN = Number.isFinite(lim.maxNight);
        const hasFinW = Number.isFinite(lim.maxOff);

        // Compute day metrics excluding sIdx's current assignments
        const otherTotM = new Int16Array(daysInMonth);
        const otherTotE = new Int16Array(daysInMonth);
        const otherTotN = new Int16Array(daysInMonth);
        const otherSenM = new Int16Array(daysInMonth);
        const otherSenE = new Int16Array(daysInMonth);
        const otherSenN = new Int16Array(daysInMonth);
        const otherMaleM = new Int16Array(daysInMonth);
        const otherMaleE = new Int16Array(daysInMonth);
        const otherMaleN = new Int16Array(daysInMonth);
        const otherCarM = new Int16Array(daysInMonth);
        const otherCarE = new Int16Array(daysInMonth);
        const otherCarN = new Int16Array(daysInMonth);

        const isSen = !isHA && member.isSenior ? 1 : 0;
        const isMale = member.isMale ? 1 : 0;
        const isCar = !member.isMale && member.hasCaringHours ? 1 : 0;

        for (let d = 0; d < daysInMonth; d++) {
          const curCode = isCountedForDailyShiftTotal(grid[sIdx][d]);
          otherTotM[d] = dayMetrics[d]['1'].total - (curCode === '1' ? 1 : 0);
          otherTotE[d] = dayMetrics[d]['2'].total - (curCode === '2' ? 1 : 0);
          otherTotN[d] = dayMetrics[d]['3'].total - (curCode === '3' ? 1 : 0);
          otherSenM[d] = dayMetrics[d]['1'].seniors - (curCode === '1' ? isSen : 0);
          otherSenE[d] = dayMetrics[d]['2'].seniors - (curCode === '2' ? isSen : 0);
          otherSenN[d] = dayMetrics[d]['3'].seniors - (curCode === '3' ? isSen : 0);
          otherMaleM[d] = dayMetrics[d]['1'].males - (curCode === '1' ? isMale : 0);
          otherMaleE[d] = dayMetrics[d]['2'].males - (curCode === '2' ? isMale : 0);
          otherMaleN[d] = dayMetrics[d]['3'].males - (curCode === '3' ? isMale : 0);
          otherCarM[d] = dayMetrics[d]['1'].caring - (curCode === '1' ? isCar : 0);
          otherCarE[d] = dayMetrics[d]['2'].caring - (curCode === '2' ? isCar : 0);
          otherCarN[d] = dayMetrics[d]['3'].caring - (curCode === '3' ? isCar : 0);
        }

        // Precompute per-day shift step scores:
        // In packMode (ward still has shortages), working on tight days (otherTot === target) is rewarded positively
        // so nurses actively reduce their W (strictly within monthly shift limits) and create +1 cushion that unlocks
        // colleagues to slide onto short days! In cleanup mode (packMode === false), surplus shifts have a small cost
        // so unneeded surplus is trimmed while preserving 0 shortages and W <= maxOff.
        const stepScore1 = new Float64Array(daysInMonth);
        const stepScore2 = new Float64Array(daysInMonth);
        const stepScore3 = new Float64Array(daysInMonth);

        for (let d = 0; d < daysInMonth; d++) {
          const t1 = dailyTargets[d]['1'];
          const t2 = dailyTargets[d]['2'];
          const t3 = dailyTargets[d]['3'];

          let s1: number;
          if (otherTotM[d] < t1) s1 = dayWeights[d]['1'];
          else if (packMode) s1 = otherTotM[d] === t1 ? 95 : otherTotM[d] === t1 + 1 ? 25 : -40;
          else s1 = -15 - Math.min(20, (otherTotM[d] - t1) * 8);
          if (isSen && otherSenM[d] < params.minSeniorVal) s1 += 350;
          if (isMale && params.maxMaleVal > 0 && otherMaleM[d] >= params.maxMaleVal) s1 -= 100000;
          if (isCar && params.maxCaringHoursVal > 0 && otherCarM[d] >= params.maxCaringHoursVal) s1 -= 90;
          stepScore1[d] = s1;

          let s2: number;
          if (otherTotE[d] < t2) s2 = dayWeights[d]['2'];
          else if (packMode) s2 = otherTotE[d] === t2 ? 70 : otherTotE[d] === t2 + 1 ? 15 : -45;
          else s2 = -18 - Math.min(20, (otherTotE[d] - t2) * 8);
          if (isSen && otherSenE[d] < params.minSeniorVal) s2 += 350;
          if (isMale && params.maxMaleVal > 0 && otherMaleE[d] >= params.maxMaleVal) s2 -= 100000;
          if (isCar && params.maxCaringHoursVal > 0 && otherCarE[d] >= params.maxCaringHoursVal) s2 -= 90;
          stepScore2[d] = s2;

          let s3: number;
          if (otherTotN[d] < t3) s3 = dayWeights[d]['3'];
          else if (packMode) s3 = otherTotN[d] === t3 ? 20 : -60;
          else s3 = -25 - Math.min(20, (otherTotN[d] - t3) * 8);
          if (isSen && otherSenN[d] < params.minSeniorVal) s3 += 350;
          if (isMale && params.maxMaleVal > 0 && otherMaleN[d] >= params.maxMaleVal) s3 -= 100000;
          if (isCar && params.maxCaringHoursVal > 0 && otherCarN[d] >= params.maxCaringHoursVal) s3 -= 90;
          if (member.hasCaringHours) s3 -= 40;
          stepScore3[d] = s3;
        }

        // Compute current row's weighted score so we only replace if strictly improved
        let currentRowScore = 0;
        let curWRunning = 0;
        for (let d = 0; d < daysInMonth; d++) {
          const sh = grid[sIdx][d];
          const c = isCountedForDailyShiftTotal(sh);
          if (c === '1') currentRowScore += stepScore1[d];
          else if (c === '2') currentRowScore += stepScore2[d];
          else if (c === '3') currentRowScore += stepScore3[d];
          if (getStaffLimitBucket(sh) === 'W') {
            curWRunning++;
            if (hasFinW && curWRunning > lim.maxOff) {
              currentRowScore -= 1800;
            }
          }
        }

        const layers: DPNode[][] = new Array(daysInMonth + 1);
        layers[0] = [
          {
            prevCode: baseToNum(getBaseShiftCode(initSeq.prevShift)),
            cd: initSeq.consecutiveDuty,
            ce: initSeq.consecutiveEvening,
            cn: initSeq.consecutiveNight,
            mandOff: initSeq.mandatoryOffRemaining,
            usedM: 0,
            usedE: 0,
            usedN: 0,
            usedW: 0,
            score: 0,
            parentIdx: -1,
            shift: ShiftType.Off
          }
        ];

        const BEAM_PER_SEQ = 5;

        for (let d = 0; d < daysInMonth; d++) {
          const prevLayer = layers[d];
          if (prevLayer.length === 0) return false;

          const isAnc = anchored[sIdx][d];
          const ancShift = grid[sIdx][d];
          const allowInvalidAnc = isAnc && intrinsicAnchorInvalid[sIdx][d];
          const choices = isAnc ? [ancShift] : candidateNonAnchored;
          const futureM = remAncM[sIdx][d + 1];
          const futureE = remAncE[sIdx][d + 1];
          const futureN = remAncN[sIdx][d + 1];

          // Group next states by seqKey, deduplicating by resource profile
          const buckets = new Map<number, Map<number, DPNode>>();

          for (let pIdx = 0; pIdx < prevLayer.length; pIdx++) {
            const st = prevLayer[pIdx];

            for (let cIdx = 0; cIdx < choices.length; cIdx++) {
              const sh = choices[cIdx];
              const base = getBaseShiftCode(sh);
              const nextCode = baseToNum(base);
              const working = isWorkingDuty(sh);

              if (working && !allowInvalidAnc) {
                if (st.mandOff > 0) continue;
                if (st.cd >= params.maxConsecutiveDutyVal) continue;
                if (st.prevCode === 2 && nextCode === 1) continue; // E -> M forbidden
                if (st.prevCode === 3 && (nextCode === 1 || nextCode === 2)) continue; // N -> M/E forbidden
                if (nextCode === 2 && st.ce >= params.maxConsecutiveEveningVal) continue;
                if (nextCode === 3 && st.cn >= params.maxConsecutiveNightVal) continue;
              }

              const bucket = getStaffLimitBucket(sh);
              const nextM = st.usedM + (bucket === '1' ? 1 : 0);
              const nextE = st.usedE + (bucket === '2' ? 1 : 0);
              const nextN = st.usedN + (bucket === '3' ? 1 : 0);
              const nextW = st.usedW + (bucket === 'W' ? 1 : 0);

              if (!isAnc) {
                if (bucket === '1' && nextM + futureM > lim.maxMorning) continue;
                if (bucket === '2' && nextE + futureE > lim.maxEvening) continue;
                if (bucket === '3' && nextN + futureN > lim.maxNight) continue;
                // HARD CONSTRAINT: Never place a male staff member onto a shift that already reached maxMaleVal
                if (isMale && params.maxMaleVal > 0) {
                  const candCounted = isCountedForDailyShiftTotal(sh);
                  if (
                    (candCounted === '1' && otherMaleM[d] >= params.maxMaleVal) ||
                    (candCounted === '2' && otherMaleE[d] >= params.maxMaleVal) ||
                    (candCounted === '3' && otherMaleN[d] >= params.maxMaleVal)
                  ) {
                    continue;
                  }
                }
              }

              // Advance sequence state (matches advanceSequenceState 100%)
              let nPrev: number;
              let nCd: number;
              let nCe: number;
              let nCn: number;
              let nMand: number;

              if (base === '-') {
                nPrev = 0;
                nCd = st.cd;
                nCe = st.ce;
                nCn = st.cn;
                nMand = st.mandOff;
              } else if (!working) {
                let mOff = st.mandOff;
                if (st.prevCode === 3 && mOff === 0 && params.offAfterNightVal > 0) {
                  mOff = params.offAfterNightVal;
                }
                if (mOff > 0) mOff = Math.max(0, mOff - 1);
                nPrev = 0;
                nCd = 0;
                nCe = 0;
                nCn = 0;
                nMand = mOff;
              } else if (nextCode === 3) {
                const cnVal = st.cn + 1;
                nPrev = 3;
                nCd = st.cd + 1;
                nCe = 0;
                nCn = cnVal;
                nMand = cnVal >= params.maxConsecutiveNightVal ? params.offAfterNightVal : 0;
              } else if (nextCode === 2) {
                nPrev = 2;
                nCd = st.cd + 1;
                nCe = st.ce + 1;
                nCn = 0;
                nMand = 0;
              } else {
                nPrev = 1;
                nCd = st.cd + 1;
                nCe = 0;
                nCn = 0;
                nMand = 0;
              }

              // Step score
              let delta = 0;
              const counted = isCountedForDailyShiftTotal(sh);
              if (counted === '1') delta += stepScore1[d];
              else if (counted === '2') delta += stepScore2[d];
              else if (counted === '3') delta += stepScore3[d];

              if (bucket === 'W' && hasFinW && nextW > lim.maxOff) {
                delta -= 1800;
              }

              const nextScore = st.score + delta;
              const seqKey = (((nPrev * 16 + nCd) * 8 + nCe) * 8 + nCn) * 8 + nMand;
              const rM = hasFinM ? nextM : 0;
              const rE = hasFinE ? nextE : 0;
              const rN = hasFinN ? nextN : 0;
              const rW = hasFinW ? Math.min(nextW, lim.maxOff + 1) : 0;
              const resKey = (((rM * 32 + rE) * 32 + rN) * 32) + rW;

              let resMap = buckets.get(seqKey);
              if (!resMap) {
                resMap = new Map<number, DPNode>();
                buckets.set(seqKey, resMap);
              }
              const existing = resMap.get(resKey);
              if (!existing || nextScore > existing.score) {
                resMap.set(resKey, {
                  prevCode: nPrev,
                  cd: nCd,
                  ce: nCe,
                  cn: nCn,
                  mandOff: nMand,
                  usedM: nextM,
                  usedE: nextE,
                  usedN: nextN,
                  usedW: nextW,
                  score: nextScore,
                  parentIdx: pIdx,
                  shift: sh
                });
              }
            }
          }

          const nextLayer: DPNode[] = [];
          buckets.forEach(resMap => {
            if (resMap.size <= BEAM_PER_SEQ) {
              resMap.forEach(node => nextLayer.push(node));
            } else {
              const arr = Array.from(resMap.values());
              arr.sort((a, b) => b.score - a.score);
              const chosen = new Set<DPNode>();
              for (let i = 0; i < Math.min(BEAM_PER_SEQ, arr.length); i++) {
                chosen.add(arr[i]);
              }
              // Preserve best low-resource boundary nodes so finite limits aren't starved
              if (hasFinM) {
                let bestLowM = arr[0];
                for (let i = 1; i < arr.length; i++) {
                  if (arr[i].usedM < bestLowM.usedM || (arr[i].usedM === bestLowM.usedM && arr[i].score > bestLowM.score)) {
                    bestLowM = arr[i];
                  }
                }
                chosen.add(bestLowM);
              }
              if (hasFinE) {
                let bestLowE = arr[0];
                for (let i = 1; i < arr.length; i++) {
                  if (arr[i].usedE < bestLowE.usedE || (arr[i].usedE === bestLowE.usedE && arr[i].score > bestLowE.score)) {
                    bestLowE = arr[i];
                  }
                }
                chosen.add(bestLowE);
              }
              if (hasFinN) {
                let bestLowN = arr[0];
                for (let i = 1; i < arr.length; i++) {
                  if (arr[i].usedN < bestLowN.usedN || (arr[i].usedN === bestLowN.usedN && arr[i].score > bestLowN.score)) {
                    bestLowN = arr[i];
                  }
                }
                chosen.add(bestLowN);
              }
              chosen.forEach(node => nextLayer.push(node));
            }
          });

          layers[d + 1] = nextLayer;
        }

        const finalLayer = layers[daysInMonth];
        if (!finalLayer || finalLayer.length === 0) return false;

        let bestNodeIdx = 0;
        for (let i = 1; i < finalLayer.length; i++) {
          if (finalLayer[i].score > finalLayer[bestNodeIdx].score) {
            bestNodeIdx = i;
          }
        }

        if (finalLayer[bestNodeIdx].score <= currentRowScore + 0.5) {
          return false;
        }

        // Backtrack optimal 31-day row
        const newRow = new Array<ShiftType>(daysInMonth);
        let curIdx = bestNodeIdx;
        for (let d = daysInMonth; d >= 1; d--) {
          const node = layers[d][curIdx];
          newRow[d - 1] = node.shift;
          curIdx = node.parentIdx;
        }

        // Verify belt-and-suspenders full row compliance before committing
        const oldRow = grid[sIdx].slice();
        for (let d = 0; d < daysInMonth; d++) {
          grid[sIdx][d] = newRow[d];
        }
        const valid = isStaffRowValid(sIdx);
        for (let d = 0; d < daysInMonth; d++) {
          grid[sIdx][d] = oldRow[d];
        }
        if (!valid) return false;

        let changed = false;
        for (let d = 0; d < daysInMonth; d++) {
          if (grid[sIdx][d] !== newRow[d]) {
            setCell(sIdx, d, newRow[d]);
            changed = true;
          }
        }
        return changed;
      };

      // Phase 1: Shortage-Elimination & W-Packing Sweeps (reduce W up to shift limits to eliminate every daily shortage!)
      for (let sweep = 0; sweep < dpSweeps; sweep++) {
        if (isPerfect(bestScore)) break;
        const currentlyShort = hasAnyShortage();

        // Build deterministic rotated staff order (highest-W / excess-W staff prioritized on even sweeps)
        const order = Array.from({ length: staffCount }, (_, i) => (i + sweep * 7) % staffCount);
        if (sweep % 2 === 0) {
          order.sort((a, b) => {
            const exDiff = getStaffExcessOff(b) - getStaffExcessOff(a);
            if (exDiff !== 0) return exDiff;
            return countsList[b].W - countsList[a].W;
          });
        }

        let sweepChanged = false;
        for (const sIdx of order) {
          const moved = reoptimizeStaffRowDP(sIdx, currentlyShort);
          if (moved) {
            sweepChanged = true;
            const sc = computeCurrentScore();
            if (isScoreBetter(sc, bestScore)) {
              bestScore = sc;
              bestGrid = grid.map(row => row.slice());
              if (isPerfect(bestScore)) break;
            }
          }
        }

        if (isPerfect(bestScore)) break;

        // Interleave fast multi-staff swaps (B/C/B3b/C3/E3/H) every 3 sweeps to capitalize on newly created cushions!
        if (sweep % 3 === 2) {
          runLocalSwapPasses(6);
          const scAfterSwap = computeCurrentScore();
          if (isScoreBetter(scAfterSwap, bestScore)) {
            bestScore = scAfterSwap;
            bestGrid = grid.map(row => row.slice());
            if (isPerfect(bestScore)) break;
          }
        }

        // Guided Local Search (GLS): escalate weights on stubbornly short (day, shift) slots
        // so other nurses shift off tight days to cover stubborn shortages, freeing multi-staff chains!
        let shortSlots = 0;
        for (let d = 0; d < daysInMonth; d++) {
          for (const code of ['1', '2', '3'] as const) {
            if (dayMetrics[d][code].total < dailyTargets[d][code]) {
              shortSlots++;
              dayWeights[d][code] = Math.min(30000, dayWeights[d][code] + (sweepChanged ? 3000 : 5000));
            } else if (dayWeights[d][code] > 10000) {
              dayWeights[d][code] = Math.max(10000, dayWeights[d][code] - 800);
            }
          }
        }

        if (shortSlots === 0 && !sweepChanged) break;
      }

      // Restore the best schedule ever achieved across Phase 1 and run a multi-staff swap polish pass
      for (let sIdx = 0; sIdx < staffCount; sIdx++) {
        for (let d = 0; d < daysInMonth; d++) {
          if (grid[sIdx][d] !== bestGrid[sIdx][d]) {
            setCell(sIdx, d, bestGrid[sIdx][d]);
          }
        }
      }
      runLocalSwapPasses(8);
      {
        const scPost = computeCurrentScore();
        if (isScoreBetter(scPost, bestScore)) {
          bestScore = scPost;
          bestGrid = grid.map(row => row.slice());
        } else {
          for (let sIdx = 0; sIdx < staffCount; sIdx++) {
            for (let d = 0; d < daysInMonth; d++) {
              if (grid[sIdx][d] !== bestGrid[sIdx][d]) {
                setCell(sIdx, d, bestGrid[sIdx][d]);
              }
            }
          }
        }
      }

      // Phase 2: Cleanup Sweep (trim unnecessary overstaffing & polish Senior/Male/Caring balance without reintroducing any shortage or excess W)
      if (!isPerfect(bestScore)) {
        for (let d = 0; d < daysInMonth; d++) {
          dayWeights[d]['1'] = 10000;
          dayWeights[d]['2'] = 10000;
          dayWeights[d]['3'] = 10000;
        }
        for (let sweep = 0; sweep < 2; sweep++) {
          let changed = false;
          for (let sIdx = 0; sIdx < staffCount; sIdx++) {
            if (reoptimizeStaffRowDP(sIdx, false)) {
              changed = true;
              const sc = computeCurrentScore();
              if (isScoreBetter(sc, bestScore)) {
                bestScore = sc;
                bestGrid = grid.map(row => row.slice());
              }
            }
          }
          if (!changed) break;
        }
        for (let sIdx = 0; sIdx < staffCount; sIdx++) {
          for (let d = 0; d < daysInMonth; d++) {
            if (grid[sIdx][d] !== bestGrid[sIdx][d]) {
              setCell(sIdx, d, bestGrid[sIdx][d]);
            }
          }
        }
      }
    }
  }

  // Build result map & compute final composite score
  const assignmentsMap = new Map<string, ShiftType>();
  for (let sIdx = 0; sIdx < staffCount; sIdx++) {
    const s = groupStaff[sIdx];
    for (let d = 0; d < daysInMonth; d++) {
      assignmentsMap.set(`${s.id}|${dateStrings[d]}`, grid[sIdx][d]);
    }
  }

  return {
    assignmentsMap,
    score: computeCurrentScore()
  };
};

/**
 * Local System Constraint Solver:
 * Generates an optimal 1-month duty schedule adhering strictly to clinical sequence rules,
 * previous-month transition history, forward anchor lookahead, operational headcounts,
 * mandatory night recovery periods, senior/gender/caring-hours balance, and strict individual
 * shift limits (Max M, Max E, Max N, Max Off) without requiring any external AI API key.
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

  type StrategyOptions = {
    paceOffBudget: boolean;
    minimizeOff: boolean;
    preferNightBlocks: boolean;
    staggerDay1Nights: boolean;
    forwardRotate: boolean;
    packShortW: boolean;
    fillOrder: Array<'3' | '2' | '1'>;
  };

  // Forward construction pass for a given strategy
  const constructGroupSchedule = (
    groupStaff: StaffMember[],
    isHA: boolean,
    strategy: StrategyOptions
  ): Map<string, ShiftType> => {
    const groupAssignments = new Map<string, ShiftType>();
    if (groupStaff.length === 0) return groupAssignments;

    const params = getGroupRuleParams(config, isHA);

    interface StaffState {
      member: StaffMember;
      limits: StaffShiftLimits;
      baseCounts: { '1': number; '2': number; '3': number; W: number };
      remainingAnchors: { '1': number; '2': number; '3': number; W: number };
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
        params.seqRules
      );
      const remainingAnchors = { '1': 0, '2': 0, '3': 0, W: 0 };
      for (let d = 1; d <= daysInMonth; d++) {
        const a = existingMap.get(`${s.id}|${formatDateYMD(config.year, validMonthIdx, d)}`);
        if (a) {
          const b = getStaffLimitBucket(a);
          if (b) remainingAnchors[b]++;
        }
      }
      stateMap.set(s.id, {
        member: s,
        limits: getEffectiveStaffLimits(s, config, isHA),
        baseCounts: { '1': 0, '2': 0, '3': 0, W: 0 },
        remainingAnchors,
        totalDutyDays: 0,
        seq: initialSeq
      });
    });

    const getAnchorShift = (staffId: string, dateStr: string): ShiftType | undefined => {
      const existing = existingMap.get(`${staffId}|${dateStr}`);
      if (existing && existing !== ShiftType.None) return existing;
      return undefined;
    };

    const getCommittedCount = (st: StaffState, bucket: '1' | '2' | '3' | 'W'): number =>
      st.baseCounts[bucket] + st.remainingAnchors[bucket];

    const getLimitForBucket = (st: StaffState, bucket: '1' | '2' | '3' | 'W'): number => {
      if (bucket === '1') return st.limits.maxMorning;
      if (bucket === '2') return st.limits.maxEvening;
      if (bucket === '3') return st.limits.maxNight;
      return st.limits.maxOff;
    };

    const getRemainingCapacity = (st: StaffState, bucket: '1' | '2' | '3' | 'W'): number =>
      getLimitForBucket(st, bucket) - getCommittedCount(st, bucket);

    const getUtilizationRatio = (st: StaffState, bucket: '1' | '2' | '3'): number => {
      const lim = getLimitForBucket(st, bucket);
      if (!Number.isFinite(lim)) return getCommittedCount(st, bucket) / 31;
      if (lim <= 0) return 1;
      return getCommittedCount(st, bucket) / lim;
    };

    const getDayType = (dayNum: number, dateStr: string): 'holiday' | 'weekend' | 'weekday' => {
      if (params.holidaysSet.has(dateStr)) return 'holiday';
      const d = new Date(config.year, validMonthIdx, dayNum);
      const dayOfWeek = d.getDay(); // 0 = Sun, 5 = Fri, 6 = Sat
      if (dayOfWeek === 5 || dayOfWeek === 6) return 'weekend';
      return 'weekday';
    };

    // Day by day generation
    for (let day = 1; day <= daysInMonth; day++) {
      const dateStr = formatDateYMD(config.year, validMonthIdx, day);
      const dayType = getDayType(day, dateStr);
      const daysRemaining = daysInMonth - day + 1;

      const targets: Record<'1' | '2' | '3', number> = {
        '1': dayType === 'holiday' ? params.minMHoliday : dayType === 'weekend' ? params.minMWeekend : params.minM,
        '2': dayType === 'holiday' ? params.minEHoliday : dayType === 'weekend' ? params.minEWeekend : params.minE,
        '3': dayType === 'holiday' ? params.minNHoliday : dayType === 'weekend' ? params.minNWeekend : params.minN
      };

      const dailyAssignments = new Map<string, ShiftType>();

      // 1. First Pass: Lock in all anchored/manual shifts for today & release today's anchor from future reservation
      groupStaff.forEach(s => {
        const anchor = getAnchorShift(s.id, dateStr);
        if (anchor) {
          dailyAssignments.set(s.id, anchor);
          const st = stateMap.get(s.id)!;
          const b = getStaffLimitBucket(anchor);
          if (b && st.remainingAnchors[b] > 0) {
            st.remainingAnchors[b]--;
          }
        }
      });

      const shiftMetrics = {
        '1': { total: 0, seniors: 0, males: 0, caring: 0 },
        '2': { total: 0, seniors: 0, males: 0, caring: 0 },
        '3': { total: 0, seniors: 0, males: 0, caring: 0 }
      };

      const recordShiftMetric = (member: StaffMember, shift: ShiftType) => {
        const counted = isCountedForDailyShiftTotal(shift);
        if (!counted) return;
        shiftMetrics[counted].total++;
        if (member.isSenior) shiftMetrics[counted].seniors++;
        if (member.isMale) shiftMetrics[counted].males++;
        if (!member.isMale && member.hasCaringHours) shiftMetrics[counted].caring++;
      };

      groupStaff.forEach(s => {
        const locked = dailyAssignments.get(s.id);
        if (locked) recordShiftMetric(s, locked);
      });

      const canTakeShift = (
        s: StaffMember,
        candidateShift: ShiftType,
        options: { ignoreSoftBalance?: boolean } = {}
      ): boolean => {
        if (dailyAssignments.has(s.id)) return false;
        const st = stateMap.get(s.id)!;

        const getAnchorForDay = (d: number) => getAnchorShift(s.id, formatDateYMD(config.year, validMonthIdx, d));

        // HARD CONSTRAINT 1 (NEVER RELAXED): sequence, recovery, consecutive caps, forward anchors
        if (!isShiftSequenceCompatible(candidateShift, day, daysInMonth, st.seq, getAnchorForDay, params.seqRules)) {
          return false;
        }

        // HARD CONSTRAINT 2 (NEVER RELAXED): strict monthly shift limits (0 = zero allowed; future anchors reserved)
        const bucket = getStaffLimitBucket(candidateShift);
        if (bucket === '1' && getCommittedCount(st, '1') >= st.limits.maxMorning) return false;
        if (bucket === '2' && getCommittedCount(st, '2') >= st.limits.maxEvening) return false;
        if (bucket === '3' && getCommittedCount(st, '3') >= st.limits.maxNight) return false;

        const candBase = getBaseShiftCode(candidateShift);

        // HARD CONSTRAINT 3 (NEVER RELAXED): max male staff per shift
        if (
          s.isMale &&
          params.maxMaleVal > 0 &&
          (candBase === '1' || candBase === '2' || candBase === '3') &&
          shiftMetrics[candBase].males >= params.maxMaleVal
        ) {
          return false;
        }

        // Soft balance limit per shift (caring-hours cap)
        if (!options.ignoreSoftBalance && (candBase === '1' || candBase === '2' || candBase === '3')) {
          if (!s.isMale && s.hasCaringHours && params.maxCaringHoursVal > 0 && shiftMetrics[candBase].caring >= params.maxCaringHoursVal) {
            return false;
          }
        }

        return true;
      };

      // Estimate expected monthly night load per night-eligible staff to pace mandatory night recovery W accurately
      const nightEligibleCount = Math.max(
        1,
        groupStaff.filter(m => (stateMap.get(m.id)?.limits.maxNight ?? 0) > 0).length
      );
      const avgNightsTarget = (params.minN * daysInMonth) / nightEligibleCount;

      // Reserve enough W days for mandatory future rest/recovery so early optional W does not cause excess W later
      const getEstimatedFutureMandatoryW = (st: StaffState): number => {
        const minRestBuffer = Math.floor((daysRemaining - 1) / (params.maxConsecutiveDutyVal + 1));
        if (st.limits.maxNight <= 0) return minRestBuffer;
        const expectedTotalN = Math.min(st.limits.maxNight, Math.round(avgNightsTarget));
        const remExpectedN = Math.max(0, expectedTotalN - getCommittedCount(st, '3'));
        const blockSize = Math.max(1, params.maxConsecutiveNightVal);
        const expectedNightRecW = Math.ceil(remExpectedN / blockSize) * params.offAfterNightVal;
        return Math.max(minRestBuffer, expectedNightRecW);
      };

      const getOffPressure = (st: StaffState): number => {
        if (!Number.isFinite(st.limits.maxOff)) return 0;
        const remOff = getRemainingCapacity(st, 'W');
        if (remOff <= 0) return 3; // Must work!
        const mandW = getEstimatedFutureMandatoryW(st);
        if (remOff <= mandW) return 2; // Tight on W budget — strongly prefer working today
        const pacedRatio = remOff / Math.max(1, daysRemaining);
        if (pacedRatio < 0.28) return 1;
        return 0;
      };

      const pickCandidates = (
        shift: ShiftType,
        comparator: (a: StaffMember, b: StaffMember, needSenior: boolean) => number
      ): StaffMember | null => {
        const base = getBaseShiftCode(shift) as '1' | '2' | '3';
        const needSenior = !isHA && shiftMetrics[base].seniors < params.minSeniorVal;

        let eligible = groupStaff.filter(s => canTakeShift(s, shift));
        if (eligible.length === 0) {
          eligible = groupStaff.filter(s => canTakeShift(s, shift, { ignoreSoftBalance: true }));
        }
        if (eligible.length === 0) return null;

        eligible.sort((a, b) => comparator(a, b, needSenior));
        return eligible[0];
      };

      const assignShiftPass = (code: '1' | '2' | '3') => {
        const shiftType = code === '1' ? ShiftType.Morning : code === '2' ? ShiftType.Evening : ShiftType.Night;
        const idealDutyBeforeNightBlock = Math.max(
          0,
          params.maxConsecutiveDutyVal - Math.min(params.maxConsecutiveNightVal, 2)
        );
        let day2ContinuingNights = 0;
        const day2MaxContinuing = Math.floor(targets['3'] / 2);

        while (shiftMetrics[code].total < targets[code]) {
          const chosen = pickCandidates(shiftType, (a, b, needSenior) => {
            const stA = stateMap.get(a.id)!;
            const stB = stateMap.get(b.id)!;

            if (needSenior && a.isSenior !== b.isSenior) return a.isSenior ? -1 : 1;

            if (code === '3') {
              // 1. Strongly continue active night streaks (up to maxConsecutiveNight) to halve recovery W consumption.
              // On Day 2 in staggerDay1Nights mode, stagger half the Day-1 crew to prevent month-long wave lockstep.
              const rawStreakA = stA.seq.consecutiveNight > 0 && stA.seq.consecutiveNight < params.maxConsecutiveNightVal;
              const rawStreakB = stB.seq.consecutiveNight > 0 && stB.seq.consecutiveNight < params.maxConsecutiveNightVal;
              const suppressStagger =
                strategy.staggerDay1Nights &&
                day === 2 &&
                targets['3'] >= 2 &&
                params.maxConsecutiveNightVal >= 2 &&
                day2ContinuingNights >= day2MaxContinuing;

              const streakA = rawStreakA && !suppressStagger;
              const streakB = rawStreakB && !suppressStagger;
              if (streakA !== streakB) return streakA ? -1 : 1;
              if (suppressStagger && rawStreakA !== rawStreakB) return rawStreakA ? 1 : -1;

              // 2. For fresh night blocks, strongly prefer full 2-night block capability + optimal duty-streak timing
              // (e.g., placing [3, 3] at consecutiveDuty=3 gives [1,1,2,3,3,W,W] = 5:2 ratio instead of [W,W,3,3,W,W] = 2:2!)
              const canBlockA =
                params.maxConsecutiveNightVal >= 2 &&
                day < daysInMonth &&
                getRemainingCapacity(stA, '3') >= 2 &&
                stA.seq.consecutiveDuty + 2 <= params.maxConsecutiveDutyVal;
              const canBlockB =
                params.maxConsecutiveNightVal >= 2 &&
                day < daysInMonth &&
                getRemainingCapacity(stB, '3') >= 2 &&
                stB.seq.consecutiveDuty + 2 <= params.maxConsecutiveDutyVal;

              if (!rawStreakA && !rawStreakB) {
                const recNeededA = Math.min(params.offAfterNightVal, Math.max(0, daysInMonth - day - (canBlockA ? 1 : 0)));
                const recNeededB = Math.min(params.offAfterNightVal, Math.max(0, daysInMonth - day - (canBlockB ? 1 : 0)));
                const affordA = !Number.isFinite(stA.limits.maxOff) || getRemainingCapacity(stA, 'W') >= recNeededA;
                const affordB = !Number.isFinite(stB.limits.maxOff) || getRemainingCapacity(stB, 'W') >= recNeededB;
                if (affordA !== affordB) return affordA ? -1 : 1;

                // Prefer full 2-night block over isolated single night (halves mandatory recovery W per night!)
                if (strategy.preferNightBlocks && canBlockA !== canBlockB) {
                  return canBlockA ? -1 : 1;
                }

                // Fairly distribute night blocks across night-eligible staff
                const blockSize = Math.max(1, params.maxConsecutiveNightVal);
                const blocksA = Math.floor(getCommittedCount(stA, '3') / blockSize);
                const blocksB = Math.floor(getCommittedCount(stB, '3') / blockSize);
                if (strategy.forwardRotate && canBlockA && canBlockB) {
                  // When forward-rotating, allow optimal consecutiveDuty timing (e.g., [1,1,2,3,3,W,W] = 5:2)
                  // to win over a 1-block difference so fresh-off-W staff don't get stuck in [W,W,3,3,W,W]!
                  if (Math.abs(blocksA - blocksB) >= 2) return blocksA - blocksB;
                  const distA = Math.abs(stA.seq.consecutiveDuty - idealDutyBeforeNightBlock);
                  const distB = Math.abs(stB.seq.consecutiveDuty - idealDutyBeforeNightBlock);
                  if (distA !== distB) return distA - distB;
                  if (blocksA !== blocksB) return blocksA - blocksB;
                } else {
                  if (blocksA !== blocksB) return blocksA - blocksB;
                  // Optimal consecutiveDuty placement before starting a 2-night block (3 -> 2 -> 1 -> 0)
                  if (canBlockA && canBlockB) {
                    const distA = Math.abs(stA.seq.consecutiveDuty - idealDutyBeforeNightBlock);
                    const distB = Math.abs(stB.seq.consecutiveDuty - idealDutyBeforeNightBlock);
                    if (distA !== distB) return distA - distB;
                  }
                }
              }

              // 5. Within the same tier, prefer staff coming off Evening (they cannot work Morning anyway)
              const fromEveA = getBaseShiftCode(stA.seq.prevShift) === '2';
              const fromEveB = getBaseShiftCode(stB.seq.prevShift) === '2';
              if (fromEveA !== fromEveB) return fromEveA ? -1 : 1;

              // 6. Avoid assigning nights to caring-hours staff when others are available
              if (a.hasCaringHours !== b.hasCaringHours) return a.hasCaringHours ? 1 : -1;
            }

            if (code === '2') {
              // Strongly prefer staff already on Evening (they cannot work Morning anyway)
              const onEveA = getBaseShiftCode(stA.seq.prevShift) === '2';
              const onEveB = getBaseShiftCode(stB.seq.prevShift) === '2';
              if (onEveA !== onEveB) return onEveA ? -1 : 1;

              // Forward-rotation discipline: avoid starting Evening on consecutiveDuty === 0 (fresh off W),
              // which traps staff in [W, 2, 2, W] (2 work : 1 W). Instead finish Morning stretches with Evening
              // ([1, 1, 1, 2, 2, W] = 5 work : 1 W, or [1, 1, 2, 3, 3, W, W] = 5 work : 2 W)!
              if (strategy.forwardRotate && !onEveA && !onEveB) {
                const idealStartE = Math.max(1, params.maxConsecutiveDutyVal - params.maxConsecutiveEveningVal);
                const rankStartE = (st: StaffState): number => {
                  const cd = st.seq.consecutiveDuty;
                  if (cd === 0) return st.limits.maxMorning <= 0 ? 5 : 100;
                  if (cd >= idealStartE) return cd - idealStartE; // 3 -> 0, 4 -> 1
                  // Non-night staff at cd=1..2 cannot roll into Nights [3,3], so prefer keeping them on Morning until cd=3!
                  const noNightPenalty = st.limits.maxNight <= 0 ? 20 : 0;
                  return 10 + noNightPenalty + (idealStartE - cd); // Night-eligible: 2->11, 1->12; No-night: 2->31, 1->32
                };
                const rA = rankStartE(stA);
                const rB = rankStartE(stB);
                if (rA !== rB) return rA - rB;
              }
            }

            // Prioritize staff with higher Off pressure (exhausted or tight W budget)
            const pressA = getOffPressure(stA);
            const pressB = getOffPressure(stB);
            if (pressA !== pressB) return pressB - pressA;

            if (code === '1') {
              if (a.hasCaringHours !== b.hasCaringHours) {
                return a.hasCaringHours ? -1 : 1;
              }
              // Forward-rotation discipline: fresh-off-W staff (consecutiveDuty 0, 1, 2) start on Morning
              // so they build long 5-day forward-rotating stretches (1 -> 1 -> 1 -> 2 -> 2 -> W).
              if (strategy.forwardRotate && stA.seq.consecutiveDuty !== stB.seq.consecutiveDuty) {
                return stA.seq.consecutiveDuty - stB.seq.consecutiveDuty;
              }
            }

            // Balance proportionally against each staff member's shift limit
            const utilDiff = getUtilizationRatio(stA, code) - getUtilizationRatio(stB, code);
            if (Math.abs(utilDiff) > 0.001) return utilDiff;
            const capDiff = getRemainingCapacity(stB, code) - getRemainingCapacity(stA, code);
            if (capDiff !== 0) return capDiff;
            if (strategy.paceOffBudget && stA.seq.consecutiveDuty !== stB.seq.consecutiveDuty) {
              return stA.seq.consecutiveDuty - stB.seq.consecutiveDuty;
            }
            return stA.totalDutyDays - stB.totalDutyDays;
          });

          if (!chosen) break;
          if (code === '3' && day === 2 && stateMap.get(chosen.id)!.seq.consecutiveNight > 0) {
            day2ContinuingNights++;
          }
          dailyAssignments.set(chosen.id, shiftType);
          recordShiftMetric(chosen, shiftType);
        }
      };

      // Execute daily minimum passes in strategy order
      for (const code of strategy.fillOrder) {
        assignShiftPass(code);
      }

      // 5. Fifth Pass: Remaining unassigned staff get Off (W) unless W budget is tight/exhausted
      // Avoid burning early optional W on consecutiveDuty 1-3 when future mandatory rest/night-recovery needs that W budget!
      groupStaff.forEach(s => {
        if (dailyAssignments.has(s.id)) return;
        const st = stateMap.get(s.id)!;
        const remOff = getRemainingCapacity(st, 'W');
        const mandW = getEstimatedFutureMandatoryW(st);
        const shouldAvoidW =
          remOff <= 0 ||
          (strategy.packShortW &&
            st.seq.consecutiveDuty > 0 &&
            st.seq.consecutiveDuty <= Math.max(2, params.maxConsecutiveDutyVal - 2) &&
            getRemainingCapacity(st, '1') > Math.ceil(daysRemaining * 0.35)) ||
          (strategy.minimizeOff &&
            Number.isFinite(st.limits.maxOff) &&
            (remOff <= mandW + 1 || (st.seq.consecutiveDuty > 0 && st.seq.consecutiveDuty <= 2 && remOff <= mandW + 2)) &&
            st.seq.consecutiveDuty < params.maxConsecutiveDutyVal) ||
          (strategy.paceOffBudget &&
            getOffPressure(st) >= 2 &&
            st.seq.consecutiveDuty < Math.max(2, params.maxConsecutiveDutyVal - 1));

        if (shouldAvoidW) {
          // Prefer Morning first (preserves full 1/2/3 next-day flexibility!), then Evening, then Night only when W exhausted
          const candidates: ShiftType[] =
            remOff <= 0
              ? [ShiftType.Morning, ShiftType.Evening, ShiftType.Night]
              : strategy.packShortW
              ? [ShiftType.Morning]
              : [ShiftType.Morning, ShiftType.Evening];

          const rankCand = (a: ShiftType, b: ShiftType) => {
            // In minimizeOff mode, strongly prefer Morning over Evening so tomorrow stays 100% flexible (1, 2, or 3)
            if (strategy.minimizeOff && a !== b) {
              if (a === ShiftType.Morning && b !== ShiftType.Morning && getRemainingCapacity(st, '1') > 1) return -1;
              if (b === ShiftType.Morning && a !== ShiftType.Morning && getRemainingCapacity(st, '1') > 1) return 1;
            }
            const bA = getStaffLimitBucket(a) as '1' | '2' | '3';
            const bB = getStaffLimitBucket(b) as '1' | '2' | '3';
            const ratioA = shiftMetrics[bA].total / Math.max(1, targets[bA]);
            const ratioB = shiftMetrics[bB].total / Math.max(1, targets[bB]);
            if (Math.abs(ratioA - ratioB) > 0.05) return ratioA - ratioB;
            return getRemainingCapacity(st, bB) - getRemainingCapacity(st, bA);
          };

          const strictValid = candidates.filter(sh => canTakeShift(s, sh)).sort(rankCand);
          const relaxedValid =
            strictValid.length > 0
              ? strictValid
              : remOff <= 0 || strategy.minimizeOff || strategy.packShortW
              ? candidates.filter(sh => canTakeShift(s, sh, { ignoreSoftBalance: true })).sort(rankCand)
              : [];

          if (relaxedValid.length > 0) {
            dailyAssignments.set(s.id, relaxedValid[0]);
            recordShiftMetric(s, relaxedValid[0]);
            return;
          }
        }
        dailyAssignments.set(s.id, ShiftType.Off);
      });

      // 6. Update staff state tracking for next day
      groupStaff.forEach(s => {
        const assigned = dailyAssignments.get(s.id) || ShiftType.Off;
        groupAssignments.set(`${s.id}|${dateStr}`, assigned);

        const st = stateMap.get(s.id)!;
        const limitBucket = getStaffLimitBucket(assigned);
        const base = getBaseShiftCode(assigned);

        if (limitBucket) {
          st.baseCounts[limitBucket]++;
        }
        if (base === '1' || base === '2' || base === '3') {
          st.totalDutyDays++;
        }

        st.seq = advanceSequenceState(st.seq, assigned, params.seqRules);
      });
    }

    return groupAssignments;
  };

  // Evaluate multiple fast construction strategies + full-month local search and keep the best schedule
  const solveGroup = (groupStaff: StaffMember[], isHA: boolean): Map<string, ShiftType> => {
    if (groupStaff.length === 0) return new Map<string, ShiftType>();

    const strategies: StrategyOptions[] = [
      // Forward-rotating 5-day stretch strategies (prevent [W, 2, 2, W] traps & minimize W to cover daily minimums!)
      { paceOffBudget: true, minimizeOff: true, preferNightBlocks: true, staggerDay1Nights: true, forwardRotate: true, packShortW: false, fillOrder: ['3', '2', '1'] },
      { paceOffBudget: true, minimizeOff: true, preferNightBlocks: true, staggerDay1Nights: false, forwardRotate: true, packShortW: false, fillOrder: ['3', '2', '1'] },
      { paceOffBudget: false, minimizeOff: true, preferNightBlocks: true, staggerDay1Nights: true, forwardRotate: true, packShortW: true, fillOrder: ['3', '2', '1'] },
      { paceOffBudget: true, minimizeOff: true, preferNightBlocks: true, staggerDay1Nights: true, forwardRotate: true, packShortW: false, fillOrder: ['3', '1', '2'] },
      { paceOffBudget: false, minimizeOff: false, preferNightBlocks: true, staggerDay1Nights: true, forwardRotate: true, packShortW: false, fillOrder: ['3', '2', '1'] },
      { paceOffBudget: true, minimizeOff: true, preferNightBlocks: true, staggerDay1Nights: true, forwardRotate: true, packShortW: true, fillOrder: ['2', '3', '1'] },
      // Classic fallback for unusual custom constraints/anchors
      { paceOffBudget: true, minimizeOff: true, preferNightBlocks: true, staggerDay1Nights: true, forwardRotate: false, packShortW: false, fillOrder: ['3', '2', '1'] }
    ];

    let bestResult: { assignmentsMap: Map<string, ShiftType>; score: ScheduleScore } | null = null;

    for (const strat of strategies) {
      const initial = constructGroupSchedule(groupStaff, isHA, strat);
      const optimized = optimizeGroupSchedule(
        groupStaff,
        config,
        isHA,
        validMonthIdx,
        existingAssignments,
        initial,
        { runDeepDP: false }
      );

      if (!bestResult || isScoreBetter(optimized.score, bestResult.score)) {
        bestResult = optimized;
      }

      // Perfect coverage + zero male overflow + zero excess W + zero senior shortage -> no need to try further strategies
      if (
        bestResult.score.maleOverflow === 0 &&
        bestResult.score.totalShortage === 0 &&
        bestResult.score.totalExcessOff === 0 &&
        bestResult.score.seniorShortage === 0 &&
        bestResult.score.softBalanceOverflow === 0
      ) {
        break;
      }
    }

    // Run Full-Month Exact Single-Staff DP + Guided Local Search (GLS) + interleaved multi-staff swaps
    // on the winning candidate whenever any male overflow, daily shortage, excess W, senior shortage, or balance overflow remains!
    if (
      bestResult &&
      (bestResult.score.maleOverflow > 0 ||
        bestResult.score.totalShortage > 0 ||
        bestResult.score.totalExcessOff > 0 ||
        bestResult.score.seniorShortage > 0 ||
        bestResult.score.softBalanceOverflow > 0)
    ) {
      const refined = optimizeGroupSchedule(
        groupStaff,
        config,
        isHA,
        validMonthIdx,
        existingAssignments,
        bestResult.assignmentsMap,
        { runDeepDP: true, dpSweeps: 12 }
      );
      if (isScoreBetter(refined.score, bestResult.score)) {
        bestResult = refined;
      }
    }

    return bestResult ? bestResult.assignmentsMap : new Map<string, ShiftType>();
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

  // Include existing Ward Supervisor assignments or set sequence-safe & limit-safe regular default
  wsStaffMembers.forEach(ws => {
    const wsRules = {
      maxConsecutiveNight: config.maxConsecutiveNight || 2,
      offAfterNight: config.offAfterNight
    };
    const wsLimits = getEffectiveStaffLimits(ws, config, false);
    let wsRemainingMorningAnchors = 0;
    for (let d = 1; d <= daysInMonth; d++) {
      const a = existingMap.get(`${ws.id}|${formatDateYMD(config.year, validMonthIdx, d)}`);
      if (a && getStaffLimitBucket(a) === '1') {
        wsRemainingMorningAnchors++;
      }
    }
    let wsUsedMorning = 0;
    let wsState = computeInitialSequenceState(ws.id, config.year, validMonthIdx, existingAssignments, wsRules);

    for (let day = 1; day <= daysInMonth; day++) {
      const dateStr = formatDateYMD(config.year, validMonthIdx, day);
      const anchor = existingMap.get(`${ws.id}|${dateStr}`);
      let shift: ShiftType;
      if (anchor) {
        if (getStaffLimitBucket(anchor) === '1' && wsRemainingMorningAnchors > 0) {
          wsRemainingMorningAnchors--;
        }
        shift = anchor;
      } else {
        const d = new Date(config.year, validMonthIdx, day);
        const dayOfWeek = d.getDay();
        const isWeekend = dayOfWeek === 5 || dayOfWeek === 6;
        const canWorkMorning =
          !isWeekend &&
          wsUsedMorning + wsRemainingMorningAnchors < wsLimits.maxMorning &&
          validateShiftSequence(wsState.prevShift, ShiftType.Morning).isValid;
        shift = canWorkMorning ? ShiftType.Morning : ShiftType.Off;
      }
      if (getStaffLimitBucket(shift) === '1') {
        wsUsedMorning++;
      }
      addAssignment(ws.id, dateStr, shift);
      wsState = advanceSequenceState(wsState, shift, wsRules);
    }
  });

  // Final deterministic sequence-compliance & shift-limit verification across all generated shifts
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
