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

/**
 * Deterministic safety pass that guarantees every non-anchored generated assignment
 * strictly obeys all shift sequence rules, night recovery rules, and consecutive duty limits.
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

  const isHaMember = (s: StaffMember): boolean => {
    if (s.isHa) return true;
    const trimmed = s.name.trim();
    return (
      trimmed.startsWith('HA') ||
      trimmed.startsWith('(HA)') ||
      trimmed.startsWith('MSA') ||
      trimmed.startsWith('(MSA)')
    );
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

  for (const member of staff) {
    if (member.isCounterPart) continue;

    const isHA = isHaMember(member);
    const rules = {
      maxConsecutiveDuty: isHA ? (config.haMaxConsecutiveDuty ?? config.maxConsecutiveDuty) : config.maxConsecutiveDuty,
      maxConsecutiveEvening: config.maxConsecutiveEvening || 2,
      maxConsecutiveNight: config.maxConsecutiveNight || 2,
      offAfterNight: isHA ? (config.haOffAfterNight ?? config.offAfterNight) : config.offAfterNight
    };

    let state = computeInitialSequenceState(member.id, year, monthIdx, existingAssignments, rules);

    const getAnchorForDay = (d: number): ShiftType | undefined =>
      anchorMap.get(`${member.id}|${formatDateYMD(year, monthIdx, d)}`);

    for (let day = 1; day <= daysInMonth; day++) {
      const dateStr = formatDateYMD(year, monthIdx, day);
      const key = `${member.id}|${dateStr}`;
      const anchor = anchorMap.get(key);
      const existingGen = genMap.get(key);

      let chosenShift: ShiftType = anchor ?? existingGen?.shift ?? ShiftType.Off;

      if (anchor) {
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
        const valid = isShiftSequenceCompatible(chosenShift, day, daysInMonth, state, getAnchorForDay, rules);
        if (!valid) {
          // Try safe fallback shifts in priority order (preferring valid working shift only if same/compatible, else Off 'W')
          const fallbacks: ShiftType[] = [ShiftType.Off];
          const chosenBase = getBaseShiftCode(chosenShift);
          if (chosenBase === '1') {
            fallbacks.unshift(ShiftType.Evening, ShiftType.Night);
          } else if (chosenBase === '2') {
            fallbacks.unshift(ShiftType.Night);
          }
          const safeChoice =
            fallbacks.find(cand => isShiftSequenceCompatible(cand, day, daysInMonth, state, getAnchorForDay, rules)) ||
            ShiftType.Off;
          chosenShift = safeChoice;
          repairedCount++;
        }
      }

      repairedAssignments.push({
        staffId: member.id,
        date: dateStr,
        shift: chosenShift,
        wardId: existingGen?.wardId ?? config.wardId
      });

      state = advanceSequenceState(state, chosenShift, rules);
    }
  }

  return { assignments: repairedAssignments, repairedCount, anchorConflictWarnings };
};

