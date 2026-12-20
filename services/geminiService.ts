import { GoogleGenAI, Type } from "@google/genai";
import { StaffMember, RosterConfig, Assignment, ShiftType } from "../types";
import { MONTHS } from "../constants";
import {
  enforceSequenceCompliance,
  formatDateYMD,
  getEffectiveStaffLimits,
  getStaffLimitBucket
} from "../utils/sequenceRules";
import { optimizeGroupSchedule } from "./localScheduleSolver";

/**
 * Generates a full month staff duty roster using Gemini reasoning.
 * Includes previous-month boundary context, preserves all manual/requested anchors,
 * and runs a deterministic post-generation sequence compliance pass so 100% of
 * generated shifts obey clinical sequence and night-recovery rules.
 */
export const generateRoster = async (
  staff: StaffMember[],
  config: RosterConfig,
  manualAssignments: Assignment[],
  customApiKey?: string
): Promise<Assignment[]> => {
  const envKey =
    typeof process !== "undefined" && process.env
      ? process.env.GEMINI_API_KEY || process.env.API_KEY || ""
      : "";
  const activeKey = customApiKey?.trim() || envKey;
  if (!activeKey) {
    throw new Error("Missing Gemini API Key. Please provide a valid Gemini API key or use the Local System Generation option (no API key required).");
  }
  const ai = new GoogleGenAI({ apiKey: activeKey });

  const isHaStaff = (name: string, member?: StaffMember): boolean => {
    if (member?.isHa) return true;
    const trimmed = name.trim();
    return trimmed.startsWith('HA') || trimmed.startsWith('(HA)') || trimmed.startsWith('MSA') || trimmed.startsWith('(MSA)');
  };

  const isWsStaff = (s?: StaffMember): boolean => {
    if (!s) return false;
    return !!s.isWardSupervisor || s.name.trim().startsWith('WS') || s.name.trim().startsWith('(WS)');
  };

  const parsedIdx = MONTHS.indexOf(config.month);
  const monthIdx = parsedIdx >= 0 ? parsedIdx : new Date().getMonth();
  const daysInMonth = new Date(config.year, monthIdx + 1, 0).getDate();
  const targetPrefix = `${config.year}-${String(monthIdx + 1).padStart(2, '0')}-`;

  const prevBoundaryDates = new Set(
    [-4, -3, -2, -1, 0].map(offset => {
      const d = new Date(config.year, monthIdx, offset);
      return formatDateYMD(d.getFullYear(), d.getMonth(), d.getDate());
    })
  );

  const normalStaff = staff.filter(s => !s.isCounterPart && !isWsStaff(s));
  const regularNormalStaff = normalStaff.filter(s => !isHaStaff(s.name, s));
  const haNormalStaff = normalStaff.filter(s => isHaStaff(s.name, s));
  const wsStaffMembers = staff.filter(s => isWsStaff(s));

  const targetMonthManuals = manualAssignments.filter(
    a => a.date.startsWith(targetPrefix) && a.shift && a.shift !== ShiftType.None
  );
  const regularManualAssignments = targetMonthManuals.filter(a => regularNormalStaff.some(s => s.id === a.staffId));
  const haManualAssignments = targetMonthManuals.filter(a => haNormalStaff.some(s => s.id === a.staffId));
  const wsManualAssignments = targetMonthManuals.filter(a => wsStaffMembers.some(s => s.id === a.staffId));

  const validShiftValues = new Set<string>(Object.values(ShiftType));

  const generateForGroup = async (
    groupStaff: StaffMember[],
    groupManual: Assignment[],
    groupLabel: string
  ): Promise<Assignment[]> => {
    if (groupStaff.length === 0) return [];

    const groupIds = new Set(groupStaff.map(s => s.id));
    const prevContextAssignments = manualAssignments.filter(
      a => groupIds.has(a.staffId) && prevBoundaryDates.has(a.date) && a.shift && a.shift !== ShiftType.None
    );

    const isHA = groupLabel === "MSA Staff" || groupLabel === "HA Staff";
    const minM = isHA ? (config.haMinMorning ?? config.minMorning) : config.minMorning;
    const minE = isHA ? (config.haMinEvening ?? config.minEvening) : config.minEvening;
    const minN = isHA ? (config.haMinNight ?? config.minNight) : config.minNight;

    const minMWeekend = isHA ? (config.haMinMorningWeekend ?? config.minMorningWeekend) : config.minMorningWeekend;
    const minEWeekend = isHA ? (config.haMinEveningWeekend ?? config.minEveningWeekend) : config.minEveningWeekend;
    const minNWeekend = isHA ? (config.haMinNightWeekend ?? config.minNightWeekend) : config.minNightWeekend;

    const minMHoliday = isHA ? (config.haMinMorningHoliday ?? config.minMorningHoliday ?? config.minMorning) : (config.minMorningHoliday ?? config.minMorning);
    const minEHoliday = isHA ? (config.haMinEveningHoliday ?? config.minEveningHoliday ?? config.minEvening) : (config.minEveningHoliday ?? config.minEvening);
    const minNHoliday = isHA ? (config.haMinNightHoliday ?? config.minNightHoliday ?? config.minNight) : (config.minNightHoliday ?? config.minNight);

    const minSeniorVal = isHA ? (config.haMinSenior ?? config.minSenior) : config.minSenior;
    const maxMaleVal = isHA ? (config.haMaxMale ?? config.maxMale) : config.maxMale;
    const maxCaringHoursVal = isHA ? (config.haMaxCaringHoursPerShift ?? config.maxCaringHoursPerShift ?? 2) : (config.maxCaringHoursPerShift ?? 2);
    const maxConsecutiveDutyVal = isHA ? (config.haMaxConsecutiveDuty ?? config.maxConsecutiveDuty) : config.maxConsecutiveDuty;
    const offAfterNightVal = isHA ? (config.haOffAfterNight ?? config.offAfterNight) : config.offAfterNight;

    const balancingRules = isHA
      ? `2. BALANCING RULES:
       - Max Caring Hours staff per shift: ${maxCaringHoursVal}. Do NOT assign more than ${maxCaringHoursVal} female staff with caring hours (hasCaringHours: true) on duty in the same shift on any day.
       - Recovery: AT LEAST ${offAfterNightVal} Off (W) days MUST follow ANY Night (3) shift or Night shift series before returning to work.
       - Max Consecutive Duties: ${maxConsecutiveDutyVal} days max working before a 'W'.
       - Limits: Max ${config.maxConsecutiveEvening} Eve shifts and ${config.maxConsecutiveNight} Night shifts consecutively.`
      : `2. BALANCING RULES:
       - Every shift MUST have at least ${minSeniorVal} Senior staff members (isSenior: true) from this category if available.
       - STRICT HARD LIMIT — Max Male staff per shift: ${maxMaleVal}. NEVER assign more than ${maxMaleVal} male staff members (isMale: true) to the same shift (Morning, Evening, or Night) on any date.
       - Max Caring Hours staff per shift: ${maxCaringHoursVal}. Do NOT assign more than ${maxCaringHoursVal} female staff with caring hours (hasCaringHours: true) on duty in the same shift on any day.
       - Recovery: AT LEAST ${offAfterNightVal} Off (W) days MUST follow ANY Night (3) shift or Night shift series before returning to work.
       - Max Consecutive Duties: ${maxConsecutiveDutyVal} days max working before a 'W'.
       - Limits: Max ${config.maxConsecutiveEvening} Eve shifts and ${config.maxConsecutiveNight} Night shifts consecutively.`;

    const staffLimitBudgetSummary = groupStaff.map(s => {
      const lim = getEffectiveStaffLimits(s, config, isHA);
      const anchored = { M: 0, E: 0, N: 0, W: 0 };
      groupManual.forEach(a => {
        if (a.staffId !== s.id) return;
        const b = getStaffLimitBucket(a.shift);
        if (b === '1') anchored.M++;
        else if (b === '2') anchored.E++;
        else if (b === '3') anchored.N++;
        else if (b === 'W') anchored.W++;
      });
      return {
        staffId: s.id,
        maxMorning: lim.maxMorning,
        maxEvening: lim.maxEvening,
        maxNight: lim.maxNight,
        maxOff: lim.maxOff,
        alreadyAnchored: anchored
      };
    });

    const prompt = `
    TASK: Generate a complete monthly duty rota for ${config.month} ${config.year} (${daysInMonth} days) for the "${groupLabel}" staff category.
    
    CRITICAL INSTRUCTION:
    Any assignment in CURRENT MANUAL ASSIGNMENTS (ANCHORS) is SACRED.
    You MUST NOT change these. You MUST include them in your output exactly as they are AND ensure the days BEFORE and AFTER every anchor obey all shift sequence rules.

    STAFF DATABASE (INCLUDING INDIVIDUAL LIMITS) FOR ${groupLabel.toUpperCase()} STAFF:
    ${JSON.stringify(groupStaff)}

    STRICT MONTHLY SHIFT LIMITS PER STAFF (INCLUDING ANCHORS — ZERO VIOLATIONS ALLOWED):
    ${JSON.stringify(staffLimitBudgetSummary)}

    ROTA RULES (100% ADHERENCE REQUIRED FOR THIS CATEGORY):
    1. OPERATIONAL HEADCOUNT (DAILY MINIMUMS FOR THIS CATEGORY - NOTE: Morning Special 1S, Ward Supervisors WS, and on-call duties O1/O2/O3 are NOT counted towards these daily shift totals):
       - On Holidays (${config.holidays && config.holidays.length > 0 ? `specifically the following dates: ${config.holidays.join(', ')}` : 'None defined'}):
         * Morning (1, R1 only — exclude 1S): >= ${minMHoliday} staff
         * Evening (2, R2): >= ${minEHoliday} staff
         * Night (3, R3): >= ${minNHoliday} staff
       - On Weekdays (Sunday, Monday, Tuesday, Wednesday, Thursday) (excluding any holidays listed above):
         * Morning (1, R1 only — exclude 1S): >= ${minM} staff
         * Evening (2, R2): >= ${minE} staff
         * Night (3, R3): >= ${minN} staff
       - On Weekends (Friday, Saturday) (excluding any holidays listed above):
         * Morning (1, R1 only — exclude 1S): >= ${minMWeekend} staff
         * Evening (2, R2): >= ${minEWeekend} staff
         * Night (3, R3): >= ${minNWeekend} staff

    ${balancingRules}

    3. STRICT INDIVIDUAL STAFF SHIFT LIMITS & W (OFF) OPTIMIZATION (HARD CONSTRAINTS):
       - For EVERY staff member, total monthly Morning (1 + R1 + 1S) <= maxMorning, Evening (2 + R2) <= maxEvening, Night (3 + R3) <= maxNight, and Off (W + RW) <= maxOff.
       - A limit of 0 (for example, maxNight: 0 or maxEvening: 0) means ZERO shifts of that type may be assigned.
       - Manual/requested anchors in alreadyAnchored count toward these monthly limits! Never exceed any staff member's maxMorning, maxEvening, maxNight, or maxOff.
       - Actively reduce total staff Off (W) days as much as needed (down to and below each staff member's monthly maxOff limit, strictly within maxMorning, maxEvening, maxNight, and sequence rules) so ALL daily minimum shift headcounts (Morning, Evening, Night) are fully covered with zero shortages.
       - Use efficient forward-rotating duty stretches (e.g., 1 -> 1 -> 1 -> 2 -> 2 -> W or 1 -> 1 -> 2 -> 3 -> 3 -> W -> W) instead of short trapped stretches (like W -> 2 -> 2 -> W), and pair Night shifts into consecutive blocks (up to maxConsecutiveNight) to conserve mandatory recovery W days and maximize daily shift coverage.
       - Female staff members with "hasCaringHours: true" have caring duties: prioritize giving them regular morning/day shifts or off days and minimize irregular night assignments wherever possible to accommodate their caring hours.

    4. STRICT SEQUENCE RULES (SHIFT AFTER PREVIOUS DAY - ZERO VIOLATIONS ALLOWED):
       - Morning shift (1, 1S, O1, R1) is ALLOWED ONLY AFTER: "W" (off), "L" (leave), "O" (other leave), "H" (holiday), "P" (compensation leave), or "1" (morning). NEVER after Evening (2) or Night (3).
       - Evening shift (2, O2, R2) is ALLOWED ONLY AFTER: "W", "L", "O", "H", "P", "1" (morning), or "2" (evening). NEVER after Night (3).
       - Night shift (3, O3, R3) is ALLOWED AFTER: "W", "L", "O", "H", "P", "1", "2", or "3".
       - You MUST ALSO check Day 1 against PREVIOUS MONTH BOUNDARY CONTEXT below so Day 1 obeys sequence rules, consecutive duty caps, and night recovery!
       - Distribute duties fairly among all staff not on Leave (L) or Compensation Leave (P).

    PREVIOUS MONTH BOUNDARY CONTEXT (DO NOT OUTPUT THESE DATES — USE ONLY TO VALIDATE DAY 1+ SEQUENCES & NIGHT RECOVERY):
    ${JSON.stringify(prevContextAssignments)}

    CURRENT MANUAL ASSIGNMENTS (ANCHORS FOR ${config.month} ${config.year}) FOR ${groupLabel.toUpperCase()} STAFF:
    ${JSON.stringify(groupManual)}

    OUTPUT:
    Return a JSON array where every staffId has one entry for every day of ${config.month} ${config.year} (${daysInMonth} days).
    Fields: "staffId", "date" (YYYY-MM-DD), "shift" (string code).
  `;

    try {
      const response = await ai.models.generateContent({
        model: "gemini-2.5-flash",
        contents: prompt,
        config: {
          thinkingConfig: { thinkingBudget: 16384 },
          responseMimeType: "application/json",
          responseSchema: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                staffId: { type: Type.STRING },
                date: { type: Type.STRING },
                shift: { type: Type.STRING },
              },
              required: ["staffId", "date", "shift"],
            },
          },
        },
      });

      const text = response.text;
      if (!text) throw new Error(`AI returned empty response for ${groupLabel}`);

      const parsed: Assignment[] = JSON.parse(text.trim());
      const sanitized: Assignment[] = parsed
        .filter(a => a && groupIds.has(a.staffId) && typeof a.date === 'string' && a.date.startsWith(targetPrefix))
        .map(a => ({
          staffId: a.staffId,
          date: a.date,
          shift: (validShiftValues.has(a.shift) ? a.shift : ShiftType.Off) as ShiftType,
          wardId: config.wardId
        }));

      // FORCED SAFETY LAYER: Re-apply manual overrides for this group
      const manualMap = new Map<string, ShiftType>();
      groupManual.forEach(a => manualMap.set(`${a.staffId}|${a.date}`, a.shift));

      const finalAssignments = sanitized.map(a => {
        const key = `${a.staffId}|${a.date}`;
        if (manualMap.has(key)) {
          return { ...a, shift: manualMap.get(key)! };
        }
        return a;
      });

      const finalKeys = new Set(finalAssignments.map(a => `${a.staffId}|${a.date}`));
      groupManual.forEach(ma => {
        const key = `${ma.staffId}|${ma.date}`;
        if (!finalKeys.has(key)) finalAssignments.push(ma);
      });

      return finalAssignments;
    } catch (error) {
      console.error(`Error generating rota for ${groupLabel}:`, error);
      throw error;
    }
  };

  try {
    const [regularAssignments, haAssignments] = await Promise.all([
      generateForGroup(regularNormalStaff, regularManualAssignments, "Regular Staff"),
      generateForGroup(haNormalStaff, haManualAssignments, "MSA Staff")
    ]);

    // Default weekdays Morning / weekends Off for Ward Supervisors if not manually set
    const wsAssignments: Assignment[] = [...wsManualAssignments];
    const wsManualKeys = new Set(wsManualAssignments.map(a => `${a.staffId}|${a.date}`));
    for (const ws of wsStaffMembers) {
      for (let day = 1; day <= daysInMonth; day++) {
        const dateStr = formatDateYMD(config.year, monthIdx, day);
        if (!wsManualKeys.has(`${ws.id}|${dateStr}`)) {
          const dow = new Date(config.year, monthIdx, day).getDay();
          wsAssignments.push({
            staffId: ws.id,
            date: dateStr,
            shift: dow === 5 || dow === 6 ? ShiftType.Off : ShiftType.Morning,
            wardId: config.wardId
          });
        }
      }
    }

    const combinedRaw = [...regularAssignments, ...haAssignments, ...wsAssignments];

    // DETERMINISTIC SEQUENCE & SHIFT-LIMIT COMPLIANCE PASS:
    const compliant = enforceSequenceCompliance(
      staff,
      config,
      combinedRaw,
      manualAssignments,
      config.year,
      monthIdx
    );

    // DETERMINISTIC COVERAGE & W-REDUCTION OPTIMIZATION PASS:
    // Tightens any remaining excess W days down to <= maxOff and fills any remaining daily minimum shortages
    const compliantMap = new Map<string, ShiftType>();
    compliant.assignments.forEach(a => compliantMap.set(`${a.staffId}|${a.date}`, a.shift));

    const optRegular = optimizeGroupSchedule(
      regularNormalStaff,
      config,
      false,
      monthIdx,
      manualAssignments,
      compliantMap
    );
    const optHa = optimizeGroupSchedule(
      haNormalStaff,
      config,
      true,
      monthIdx,
      manualAssignments,
      compliantMap
    );

    const wsSet = new Set(wsStaffMembers.map(s => s.id));
    const optimizedAssignments: Assignment[] = compliant.assignments.filter(a => wsSet.has(a.staffId));
    optRegular.assignmentsMap.forEach((shift, key) => {
      const [staffId, date] = key.split("|");
      optimizedAssignments.push({ staffId, date, shift, wardId: config.wardId });
    });
    optHa.assignmentsMap.forEach((shift, key) => {
      const [staffId, date] = key.split("|");
      optimizedAssignments.push({ staffId, date, shift, wardId: config.wardId });
    });

    const verified = enforceSequenceCompliance(
      staff,
      config,
      optimizedAssignments,
      manualAssignments,
      config.year,
      monthIdx
    );

    return verified.assignments;
  } catch (error) {
    console.error("Rota Generation Error:", error);
    throw error;
  }
};
