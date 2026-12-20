import { Assignment, RosterConfig, ShiftType, StaffMember } from '../types';

export interface SequenceValidationResult {
  isValid: boolean;
  message?: string;
  prevShiftCode?: string;
  currShiftCode?: string;
}

export const getBaseShiftCode = (shift: ShiftType): '1' | '2' | '3' | 'W' | 'L' | 'O' | 'H' | 'P' | '-' => {
  if ([ShiftType.Morning, ShiftType.MorningSpecial, ShiftType.MorningOnCall, ShiftType.RequestedMorning].includes(shift)) {
    return '1';
  }
  if ([ShiftType.Evening, ShiftType.EveningOnCall, ShiftType.RequestedEvening].includes(shift)) {
    return '2';
  }
  if ([ShiftType.Night, ShiftType.NightOnCall, ShiftType.RequestedNight].includes(shift)) {
    return '3';
  }
  if ([ShiftType.Off, ShiftType.RequestedOff].includes(shift)) {
    return 'W';
  }
  if (shift === ShiftType.Leave) {
    return 'L';
  }
  if (shift === ShiftType.OtherLeave) {
    return 'O';
  }
  if (shift === ShiftType.PublicHoliday) {
    return 'H';
  }
  if (shift === ShiftType.CompensationLeave) {
    return 'P';
  }
  return '-';
};

export const isRestShift = (shift: ShiftType): boolean => {
  const base = getBaseShiftCode(shift);
  return base === 'W' || base === 'L' || base === 'O' || base === 'H' || base === 'P';
};

export const isWorkingDuty = (shift: ShiftType): boolean => {
  const base = getBaseShiftCode(shift);
  return base === '1' || base === '2' || base === '3';
};

export const isWsMember = (
  member?: { isWardSupervisor?: boolean; name?: string } | null
): boolean => {
  if (!member) return false;
  if (member.isWardSupervisor) return true;
  const trimmed = (member.name || '').trim();
  return trimmed.startsWith('WS') || trimmed.startsWith('(WS)');
};

export const isMsaMember = (
  member?: { isHa?: boolean; isWardSupervisor?: boolean; name?: string } | null
): boolean => {
  if (!member) return false;
  if (isWsMember(member)) return false;
  if (member.isHa) return true;
  const trimmed = (member.name || '').trim();
  return (
    trimmed.startsWith('HA') ||
    trimmed.startsWith('(HA)') ||
    trimmed.startsWith('MSA') ||
    trimmed.startsWith('(MSA)')
  );
};

/**
 * Strict Sequence Rules (Shift After Previous Day):
 * - Morning shift allowed only after: "W" (off), "L" (leave), "O" (other leave), "H" (holiday), "P" (comp leave), or "1" (morning).
 * - Evening shift allowed only after: "W", "L", "O", "H", "P", "1", or "2".
 * - Night shift allowed after: "W", "L", "O", "H", "P", "1", "2", or "3".
 */
export const validateShiftSequence = (prevShift: ShiftType, currShift: ShiftType): SequenceValidationResult => {
  const prevBase = getBaseShiftCode(prevShift);
  const currBase = getBaseShiftCode(currShift);

  // If either shift is unassigned ('-'), sequence constraint is skipped
  if (prevBase === '-' || currBase === '-') {
    return { isValid: true };
  }

  // Off, Leave, Other Leave, Holiday, and Comp Leave are always allowed on current day
  if (currBase === 'W' || currBase === 'L' || currBase === 'O' || currBase === 'H' || currBase === 'P') {
    return { isValid: true };
  }

  // If previous day was Off ('W'), Leave ('L'), Other Leave ('O'), Holiday ('H'), or Comp Leave ('P'), any current shift is allowed
  if (prevBase === 'W' || prevBase === 'L' || prevBase === 'O' || prevBase === 'H' || prevBase === 'P') {
    return { isValid: true };
  }

  // Morning shift allowed ONLY after W, L, O, H, P, or 1
  if (currBase === '1') {
    if (prevBase === '1') return { isValid: true };
    return {
      isValid: false,
      message: `Morning shift (1) allowed only after W, L, O, H, P, or 1 (Found after '${prevBase}')`,
      prevShiftCode: prevBase,
      currShiftCode: currBase
    };
  }

  // Evening shift allowed ONLY after W, L, O, H, P, 1, or 2
  if (currBase === '2') {
    if (prevBase === '1' || prevBase === '2') return { isValid: true };
    return {
      isValid: false,
      message: `Evening shift (2) allowed only after W, L, O, H, P, 1, or 2 (Found after '${prevBase}')`,
      prevShiftCode: prevBase,
      currShiftCode: currBase
    };
  }

  // Night shift allowed after W, L, O, H, P, 1, 2, or 3
  if (currBase === '3') {
    if (prevBase === '1' || prevBase === '2' || prevBase === '3') return { isValid: true };
    return {
      isValid: false,
      message: `Night shift (3) allowed only after W, L, O, H, P, 1, 2, or 3 (Found after '${prevBase}')`,
      prevShiftCode: prevBase,
      currShiftCode: currBase
    };
  }

  return { isValid: true };
};

export interface StaffSequenceHistoryState {
  prevShift: ShiftType;
  consecutiveDuty: number;
  consecutiveEvening: number;
  consecutiveNight: number;
  mandatoryOffRemaining: number;
}

export const formatDateYMD = (year: number, monthIdx: number, day: number): string =>
  `${year}-${String(monthIdx + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;

export const advanceSequenceState = (
  state: StaffSequenceHistoryState,
  assignedShift: ShiftType,
  rules: { maxConsecutiveNight: number; offAfterNight: number }
): StaffSequenceHistoryState => {
  const prevBase = getBaseShiftCode(state.prevShift);
  const base = getBaseShiftCode(assignedShift);

  if (base === '-') {
    return { ...state, prevShift: ShiftType.None };
  }

  if (base === 'W' || base === 'L' || base === 'O' || base === 'H' || base === 'P') {
    // Exiting a night shift (even a single night) requires full offAfterNight recovery days
    let nextMandatoryOff = state.mandatoryOffRemaining;
    if (prevBase === '3' && nextMandatoryOff === 0 && rules.offAfterNight > 0) {
      nextMandatoryOff = rules.offAfterNight;
    }
    if (nextMandatoryOff > 0) {
      nextMandatoryOff = Math.max(0, nextMandatoryOff - 1);
    }
    return {
      prevShift: assignedShift,
      consecutiveDuty: 0,
      consecutiveEvening: 0,
      consecutiveNight: 0,
      mandatoryOffRemaining: nextMandatoryOff
    };
  }

  // Working duty ('1', '2', '3')
  const consecutiveDuty = state.consecutiveDuty + 1;
  if (base === '3') {
    const consecutiveNight = state.consecutiveNight + 1;
    const mandatoryOffRemaining =
      consecutiveNight >= rules.maxConsecutiveNight ? rules.offAfterNight : 0;
    return {
      prevShift: assignedShift,
      consecutiveDuty,
      consecutiveEvening: 0,
      consecutiveNight,
      mandatoryOffRemaining
    };
  }

  if (base === '2') {
    return {
      prevShift: assignedShift,
      consecutiveDuty,
      consecutiveEvening: state.consecutiveEvening + 1,
      consecutiveNight: 0,
      mandatoryOffRemaining: 0
    };
  }

  // Morning ('1')
  return {
    prevShift: assignedShift,
    consecutiveDuty,
    consecutiveEvening: 0,
    consecutiveNight: 0,
    mandatoryOffRemaining: 0
  };
};

/**
 * Hydrates a staff member's sequence/recovery state from the previous 10 days before Day 1.
 */
export const computeInitialSequenceState = (
  staffId: string,
  year: number,
  monthIdx: number,
  existingAssignments: Assignment[],
  rules: { maxConsecutiveNight: number; offAfterNight: number }
): StaffSequenceHistoryState => {
  const byDate = new Map<string, ShiftType>();
  for (const a of existingAssignments) {
    if (a.staffId === staffId && a.shift && a.shift !== ShiftType.None) {
      byDate.set(a.date, a.shift);
    }
  }

  let state: StaffSequenceHistoryState = {
    prevShift: ShiftType.None,
    consecutiveDuty: 0,
    consecutiveEvening: 0,
    consecutiveNight: 0,
    mandatoryOffRemaining: 0
  };

  for (let offset = -9; offset <= 0; offset++) {
    const d = new Date(year, monthIdx, offset);
    const key = formatDateYMD(d.getFullYear(), d.getMonth(), d.getDate());
    const shift = byDate.get(key) || ShiftType.None;
    state = advanceSequenceState(state, shift, rules);
  }

  return state;
};

/**
 * Checks whether assigning `candidateShift` on `day` (1-indexed) is compatible with:
 * 1) previous day's shift & recovery/consecutive counters, AND
 * 2) upcoming manual/requested anchors (forward lookahead).
 */
export const isShiftSequenceCompatible = (
  candidateShift: ShiftType,
  day: number,
  daysInMonth: number,
  state: StaffSequenceHistoryState,
  getAnchorForDay: (d: number) => ShiftType | undefined,
  rules: {
    maxConsecutiveDuty: number;
    maxConsecutiveEvening: number;
    maxConsecutiveNight: number;
    offAfterNight: number;
  }
): boolean => {
  const candBase = getBaseShiftCode(candidateShift);

  // Rest shifts are always valid sequence-wise
  if (candBase === 'W' || candBase === 'L' || candBase === 'O' || candBase === 'H' || candBase === 'P') {
    return true;
  }

  // 1. Recovery lock after night shift
  if (state.mandatoryOffRemaining > 0) {
    return false;
  }

  // 2. Strict previous-day -> today sequence check
  if (!validateShiftSequence(state.prevShift, candidateShift).isValid) {
    return false;
  }

  // 3. Consecutive duty / shift limits (backward)
  if (state.consecutiveDuty >= rules.maxConsecutiveDuty) {
    return false;
  }
  if (candBase === '3' && state.consecutiveNight >= rules.maxConsecutiveNight) {
    return false;
  }
  if (candBase === '2' && state.consecutiveEvening >= rules.maxConsecutiveEvening) {
    return false;
  }

  // 4. Forward lookahead into upcoming locked anchors
  if (day < daysInMonth) {
    const nextAnchor = getAnchorForDay(day + 1);
    if (nextAnchor && !validateShiftSequence(candidateShift, nextAnchor).isValid) {
      return false;
    }

    // Check consecutive duty overflow into consecutive anchored working days ahead
    let anchoredWorkAhead = 0;
    for (let d = day + 1; d <= Math.min(daysInMonth, day + rules.maxConsecutiveDuty + 1); d++) {
      const a = getAnchorForDay(d);
      if (a && isWorkingDuty(a)) {
        anchoredWorkAhead++;
      } else {
        break;
      }
    }
    if (state.consecutiveDuty + 1 + anchoredWorkAhead > rules.maxConsecutiveDuty) {
      return false;
    }

    // Check consecutive evening overflow into anchored evenings ahead
    if (candBase === '2') {
      let anchoredEvesAhead = 0;
      for (let d = day + 1; d <= Math.min(daysInMonth, day + rules.maxConsecutiveEvening + 1); d++) {
        const a = getAnchorForDay(d);
        if (a && getBaseShiftCode(a) === '2') {
          anchoredEvesAhead++;
        } else {
          break;
        }
      }
      if (state.consecutiveEvening + 1 + anchoredEvesAhead > rules.maxConsecutiveEvening) {
        return false;
      }
    }

    // Check night recovery window & consecutive nights into anchored days ahead
    if (candBase === '3') {
      let anchoredNightsAhead = 0;
      for (let d = day + 1; d <= Math.min(daysInMonth, day + rules.maxConsecutiveNight + 1); d++) {
        const a = getAnchorForDay(d);
        if (a && getBaseShiftCode(a) === '3') {
          anchoredNightsAhead++;
        } else {
          break;
        }
      }
      if (state.consecutiveNight + 1 + anchoredNightsAhead > rules.maxConsecutiveNight) {
        return false;
      }

      // After the night block ends (after `anchoredNightsAhead` nights), ensure the next `offAfterNight` days
      // do not contain a locked working anchor (1, 2, or 3).
      const recoveryStartDay = day + 1 + anchoredNightsAhead;
      for (let r = 0; r < rules.offAfterNight; r++) {
        const checkDay = recoveryStartDay + r;
        if (checkDay > daysInMonth) break;
        const a = getAnchorForDay(checkDay);
        if (a && isWorkingDuty(a)) {
          return false;
        }
      }
    }
  }

  return true;
};

export type StaffLimitBucket = '1' | '2' | '3' | 'W' | null;

/**
 * Maps a ShiftType to the monthly staff shift-limit bucket (matching ShiftGrid M / E / N / W totals).
 * Standby on-call duties (O1, O2, O3) and leaves (L, O, H, P) do not consume M/E/N/W shift caps.
 */
export const getStaffLimitBucket = (shift: ShiftType): StaffLimitBucket => {
  if (
    shift === ShiftType.Morning ||
    shift === ShiftType.RequestedMorning ||
    shift === ShiftType.MorningSpecial
  ) {
    return '1';
  }
  if (shift === ShiftType.Evening || shift === ShiftType.RequestedEvening) {
    return '2';
  }
  if (shift === ShiftType.Night || shift === ShiftType.RequestedNight) {
    return '3';
  }
  if (shift === ShiftType.Off || shift === ShiftType.RequestedOff) {
    return 'W';
  }
  return null;
};

export interface StaffShiftLimits {
  maxMorning: number;
  maxEvening: number;
  maxNight: number;
  maxOff: number;
}

const normalizeLimit = (value: number | undefined | null): number => {
  if (typeof value === 'number' && Number.isFinite(value) && value >= 0) {
    return Math.floor(value);
  }
  return Infinity;
};

/**
 * Resolves a staff member's effective monthly shift limits.
 * Critically, `0` is treated as a strict zero-shift limit (never as unlimited).
 */
export const getEffectiveStaffLimits = (
  member: StaffMember,
  config: RosterConfig,
  isHA: boolean
): StaffShiftLimits => {
  const maxMorning = normalizeLimit(member.maxMorning);
  const maxEvening = normalizeLimit(member.maxEvening);
  const maxNight = normalizeLimit(member.maxNight);

  const configMaxOffRaw = isHA
    ? (config.haMaxOffPerMonth ?? config.maxOffPerMonth)
    : config.maxOffPerMonth;
  const configMaxOff = normalizeLimit(configMaxOffRaw);
  const memberMaxOff = normalizeLimit(member.maxOff);

  let maxOff: number;
  if (Number.isFinite(configMaxOff)) {
    // StaffManager does not edit maxOff directly (defaults to 10); honor custom CSV maxOff if tighter, otherwise Shift Rules maxOffPerMonth
    if (Number.isFinite(memberMaxOff) && memberMaxOff !== 10) {
      maxOff = Math.min(memberMaxOff, configMaxOff);
    } else {
      maxOff = configMaxOff;
    }
  } else {
    maxOff = memberMaxOff;
  }

  return { maxMorning, maxEvening, maxNight, maxOff };
};

/**
 * Deterministic safety pass that guarantees every non-anchored generated assignment
 * strictly obeys ALL shift sequence rules, night recovery rules, consecutive duty limits,
 * AND individual staff monthly shift limits (maxMorning, maxEvening, maxNight, maxOff).
 */
export const enforceSequenceCompliance = (
  staff: StaffMember[],
  config: RosterConfig,
  generatedAssignments: Assignment[],
  existingAssignments: Assignment[],
  year: number,
  monthIdx: number
): { assignments: Assignment[]; repairedCount: number; anchorConflictWarnings: string[] } => {
  const daysInMonth = new Date(year, monthIdx + 1, 0).getDate();
  const targetPrefix = `${year}-${String(monthIdx + 1).padStart(2, '0')}-`;

  const getCountedDailyShiftCode = (shift: ShiftType): '1' | '2' | '3' | null => {
    if (shift === ShiftType.Morning || shift === ShiftType.RequestedMorning) return '1';
    if (shift === ShiftType.Evening || shift === ShiftType.RequestedEvening) return '2';
    if (shift === ShiftType.Night || shift === ShiftType.RequestedNight) return '3';
    return null;
  };

  // Locked manual/requested anchors for the target month
  const anchorMap = new Map<string, ShiftType>();
  for (const a of existingAssignments) {
    if (a.date.startsWith(targetPrefix) && a.shift && a.shift !== ShiftType.None) {
      anchorMap.set(`${a.staffId}|${a.date}`, a.shift);
    }
  }

  // Generated assignment map
  const genMap = new Map<string, Assignment>();
  for (const a of generatedAssignments) {
    if (a.date.startsWith(targetPrefix)) {
      genMap.set(`${a.staffId}|${a.date}`, a);
    }
  }

  let repairedCount = 0;
  const anchorConflictWarnings: string[] = [];
  const repairedAssignments: Assignment[] = [];

  // Track daily male nursing counts per shift (1-indexed day) so final compliance & W-promotion
  // NEVER exceed config.maxMale on any shift (MSAs and Ward Supervisors are excluded from nursing gender caps).
  const maxMaleLimit =
    typeof config.maxMale === 'number' && Number.isFinite(config.maxMale) && config.maxMale > 0
      ? Math.floor(config.maxMale)
      : Infinity;
  const dailyMaleCounts: Array<Record<'1' | '2' | '3', number>> = Array.from(
    { length: daysInMonth + 1 },
    () => ({ '1': 0, '2': 0, '3': 0 })
  );

  // Pre-count all locked anchors for male nursing staff so generated male shifts never crowd out anchors
  for (const member of staff) {
    if (member.isCounterPart || !member.isMale || isWsMember(member) || isMsaMember(member)) continue;
    for (let d = 1; d <= daysInMonth; d++) {
      const a = anchorMap.get(`${member.id}|${formatDateYMD(year, monthIdx, d)}`);
      if (a) {
        const code = getCountedDailyShiftCode(a);
        if (code) dailyMaleCounts[d][code]++;
      }
    }
  }

  if (Number.isFinite(maxMaleLimit)) {
    const shiftLabels: Record<'1' | '2' | '3', string> = { '1': 'Morning', '2': 'Evening', '3': 'Night' };
    for (let d = 1; d <= daysInMonth; d++) {
      for (const code of ['1', '2', '3'] as const) {
        if (dailyMaleCounts[d][code] > maxMaleLimit) {
          anchorConflictWarnings.push(
            `${formatDateYMD(year, monthIdx, d)} (${shiftLabels[code]}): manual entries already assign ${dailyMaleCounts[d][code]} male staff (limit ${maxMaleLimit}).`
          );
        }
      }
    }
  }

  for (const member of staff) {
    if (member.isCounterPart) continue;

    const isWS = isWsMember(member);
    const isHA = isMsaMember(member);
    const rules = {
      maxConsecutiveDuty: isHA ? (config.haMaxConsecutiveDuty ?? config.maxConsecutiveDuty) : config.maxConsecutiveDuty,
      maxConsecutiveEvening: config.maxConsecutiveEvening || 2,
      maxConsecutiveNight: config.maxConsecutiveNight || 2,
      offAfterNight: isHA ? (config.haOffAfterNight ?? config.offAfterNight) : config.offAfterNight
    };
    const limits = getEffectiveStaffLimits(member, config, isHA);

    // Pre-count all locked manual anchors in this month so generated shifts never crowd out future anchors
    const remainingAnchors: Record<'1' | '2' | '3' | 'W', number> = { '1': 0, '2': 0, '3': 0, W: 0 };
    for (let d = 1; d <= daysInMonth; d++) {
      const a = anchorMap.get(`${member.id}|${formatDateYMD(year, monthIdx, d)}`);
      if (a) {
        const b = getStaffLimitBucket(a);
        if (b) remainingAnchors[b]++;
      }
    }

    if (remainingAnchors['1'] > limits.maxMorning) {
      anchorConflictWarnings.push(
        `${member.name}: manual entries already exceed Max Morning limit (${remainingAnchors['1']}/${limits.maxMorning}).`
      );
    }
    if (remainingAnchors['2'] > limits.maxEvening) {
      anchorConflictWarnings.push(
        `${member.name}: manual entries already exceed Max Evening limit (${remainingAnchors['2']}/${limits.maxEvening}).`
      );
    }
    if (remainingAnchors['3'] > limits.maxNight) {
      anchorConflictWarnings.push(
        `${member.name}: manual entries already exceed Max Night limit (${remainingAnchors['3']}/${limits.maxNight}).`
      );
    }

    const usedCounts: Record<'1' | '2' | '3' | 'W', number> = { '1': 0, '2': 0, '3': 0, W: 0 };
    let state = computeInitialSequenceState(member.id, year, monthIdx, existingAssignments, rules);

    const getAnchorForDay = (d: number): ShiftType | undefined =>
      anchorMap.get(`${member.id}|${formatDateYMD(year, monthIdx, d)}`);

    const fitsWorkingLimit = (cand: ShiftType): boolean => {
      const b = getStaffLimitBucket(cand);
      if (b === '1') return usedCounts['1'] + remainingAnchors['1'] < limits.maxMorning;
      if (b === '2') return usedCounts['2'] + remainingAnchors['2'] < limits.maxEvening;
      if (b === '3') return usedCounts['3'] + remainingAnchors['3'] < limits.maxNight;
      return true;
    };

    const fitsMaleLimit = (dayNum: number, cand: ShiftType): boolean => {
      if (!member.isMale || isHA || isWS || !Number.isFinite(maxMaleLimit)) return true;
      const code = getCountedDailyShiftCode(cand);
      if (!code) return true;
      return dailyMaleCounts[dayNum][code] < maxMaleLimit;
    };

    const fitsOffLimit = (): boolean => usedCounts.W + remainingAnchors.W < limits.maxOff;

    const getRemainingRoom = (cand: ShiftType): number => {
      const b = getStaffLimitBucket(cand);
      if (b === '1') return limits.maxMorning - (usedCounts['1'] + remainingAnchors['1']);
      if (b === '2') return limits.maxEvening - (usedCounts['2'] + remainingAnchors['2']);
      if (b === '3') return limits.maxNight - (usedCounts['3'] + remainingAnchors['3']);
      return 0;
    };

    for (let day = 1; day <= daysInMonth; day++) {
      const dateStr = formatDateYMD(year, monthIdx, day);
      const key = `${member.id}|${dateStr}`;
      const anchor = anchorMap.get(key);
      const existingGen = genMap.get(key);

      let chosenShift: ShiftType = anchor ?? existingGen?.shift ?? ShiftType.Off;

      if (anchor) {
        const anchorBucket = getStaffLimitBucket(anchor);
        if (anchorBucket && remainingAnchors[anchorBucket] > 0) {
          remainingAnchors[anchorBucket]--;
        }

        // Anchor is sacred; check if two manual entries conflict so we can warn clearly
        const seq = validateShiftSequence(state.prevShift, anchor);
        if (!seq.isValid) {
          anchorConflictWarnings.push(
            `${member.name} (${dateStr}): manual entry '${anchor}' conflicts with previous shift '${state.prevShift}'.`
          );
        } else if (state.mandatoryOffRemaining > 0 && isWorkingDuty(anchor)) {
          anchorConflictWarnings.push(
            `${member.name} (${dateStr}): manual entry '${anchor}' falls inside mandatory recovery after Night shift.`
          );
        }
        chosenShift = anchor;
      } else {
        const seqValid = isShiftSequenceCompatible(chosenShift, day, daysInMonth, state, getAnchorForDay, rules);
        const workLimitValid = fitsWorkingLimit(chosenShift);
        const maleLimitValid = fitsMaleLimit(day, chosenShift);
        const chosenBucket = getStaffLimitBucket(chosenShift);
        const dow = new Date(year, monthIdx, day).getDay();
        const isWeekend = dow === 5 || dow === 6;

        const workingPool: ShiftType[] = isWS
          ? (isWeekend ? [] : [ShiftType.Morning])
          : [ShiftType.Morning, ShiftType.Evening, ShiftType.Night];

        if (!seqValid || !workLimitValid || !maleLimitValid) {
          const validWorkingCandidates = workingPool.filter(
            cand =>
              fitsWorkingLimit(cand) &&
              fitsMaleLimit(day, cand) &&
              isShiftSequenceCompatible(cand, day, daysInMonth, state, getAnchorForDay, rules)
          );

          if (!workLimitValid && maleLimitValid && fitsOffLimit()) {
            // Exceeded personal working shift cap while still having Off room -> safely assign Off
            chosenShift = ShiftType.Off;
          } else if (validWorkingCandidates.length > 0) {
            if (!seqValid) {
              // Sequence repair: prefer closest progression shift that fits limits and male cap
              const chosenBase = getBaseShiftCode(chosenShift);
              const prefOrder: ShiftType[] =
                chosenBase === '1'
                  ? [ShiftType.Evening, ShiftType.Night, ShiftType.Morning]
                  : chosenBase === '2'
                  ? [ShiftType.Night, ShiftType.Morning, ShiftType.Evening]
                  : [ShiftType.Morning, ShiftType.Evening, ShiftType.Night];
              chosenShift =
                prefOrder.find(c => validWorkingCandidates.includes(c)) ?? validWorkingCandidates[0];
            } else {
              // Exceeded male cap or working limit -> pick legal working shift with largest remaining quota
              validWorkingCandidates.sort((a, b) => getRemainingRoom(b) - getRemainingRoom(a));
              chosenShift = validWorkingCandidates[0];
            }
          } else {
            chosenShift = ShiftType.Off;
          }
          repairedCount++;
        } else if (chosenBucket === 'W' && !fitsOffLimit() && !isWS) {
          // Exceeded monthly Max Off Days -> promote to a legal working shift with remaining quota and male room
          const validWorkingCandidates = workingPool
            .filter(
              cand =>
                fitsWorkingLimit(cand) &&
                fitsMaleLimit(day, cand) &&
                isShiftSequenceCompatible(cand, day, daysInMonth, state, getAnchorForDay, rules)
            )
            .sort((a, b) => getRemainingRoom(b) - getRemainingRoom(a));

          if (validWorkingCandidates.length > 0) {
            chosenShift = validWorkingCandidates[0];
            repairedCount++;
          }
        }
      }

      if (!anchor && member.isMale && !isHA && !isWS) {
        const countedCode = getCountedDailyShiftCode(chosenShift);
        if (countedCode) {
          dailyMaleCounts[day][countedCode]++;
        }
      }

      repairedAssignments.push({
        staffId: member.id,
        date: dateStr,
        shift: chosenShift,
        wardId: existingGen?.wardId ?? config.wardId
      });

      const finalBucket = getStaffLimitBucket(chosenShift);
      if (finalBucket) {
        usedCounts[finalBucket]++;
      }
      state = advanceSequenceState(state, chosenShift, rules);
    }
  }

  return { assignments: repairedAssignments, repairedCount, anchorConflictWarnings };
};


