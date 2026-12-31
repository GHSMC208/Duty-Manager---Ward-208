import { Assignment, ShiftType, StaffMember } from '../types';

export interface CsvImportResult {
  ok: boolean;
  importedShifts: number;
  clearedShifts: number;
  matchedStaffCount: number;
  matchedStaffIds: string[];
  coveredDates: string[];
  assignments: Assignment[];
  unmatchedRows: string[];
  invalidCellCount: number;
  error?: string;
}

const VALID_SHIFT_VALUES = new Set<string>(Object.values(ShiftType));

const SHIFT_ALIASES: Record<string, ShiftType> = {
  '1': ShiftType.Morning,
  M: ShiftType.Morning,
  AM: ShiftType.Morning,
  MORNING: ShiftType.Morning,
  DAY: ShiftType.Morning,
  '2': ShiftType.Evening,
  E: ShiftType.Evening,
  PM: ShiftType.Evening,
  EVENING: ShiftType.Evening,
  AFTERNOON: ShiftType.Evening,
  '3': ShiftType.Night,
  N: ShiftType.Night,
  NIGHT: ShiftType.Night,
  W: ShiftType.Off,
  OFF: ShiftType.Off,
  DO: ShiftType.Off,
  WO: ShiftType.Off,
  'DAY OFF': ShiftType.Off,
  'WEEKLY OFF': ShiftType.Off,
  L: ShiftType.Leave,
  AL: ShiftType.Leave,
  LEAVE: ShiftType.Leave,
  'ANNUAL LEAVE': ShiftType.Leave,
  O: ShiftType.OtherLeave,
  OL: ShiftType.OtherLeave,
  'OTHER LEAVE': ShiftType.OtherLeave,
  H: ShiftType.PublicHoliday,
  PH: ShiftType.PublicHoliday,
  HOLIDAY: ShiftType.PublicHoliday,
  'PUBLIC HOLIDAY': ShiftType.PublicHoliday,
  P: ShiftType.CompensationLeave,
  CL: ShiftType.CompensationLeave,
  COMP: ShiftType.CompensationLeave,
  'COMP LEAVE': ShiftType.CompensationLeave,
  'COMPENSATION LEAVE': ShiftType.CompensationLeave,
  '1S': ShiftType.MorningSpecial,
  O1: ShiftType.MorningOnCall,
  OC1: ShiftType.MorningOnCall,
  'ONCALL 1': ShiftType.MorningOnCall,
  'ON-CALL 1': ShiftType.MorningOnCall,
  O2: ShiftType.EveningOnCall,
  OC2: ShiftType.EveningOnCall,
  'ONCALL 2': ShiftType.EveningOnCall,
  'ON-CALL 2': ShiftType.EveningOnCall,
  O3: ShiftType.NightOnCall,
  OC3: ShiftType.NightOnCall,
  'ONCALL 3': ShiftType.NightOnCall,
  'ON-CALL 3': ShiftType.NightOnCall,
  R1: ShiftType.RequestedMorning,
  R2: ShiftType.RequestedEvening,
  R3: ShiftType.RequestedNight,
  RW: ShiftType.RequestedOff,
  ROFF: ShiftType.RequestedOff,
  '-': ShiftType.None,
  '--': ShiftType.None,
  '—': ShiftType.None,
  '–': ShiftType.None,
  NONE: ShiftType.None,
  NA: ShiftType.None,
  'N/A': ShiftType.None
};

const SUMMARY_ROW_LABELS = new Set([
  'total',
  'totals',
  'summary',
  'morning',
  'evening',
  'night',
  'off',
  'leave',
  'm',
  'e',
  'n',
  'w',
  'staff count',
  'daily total',
  'daily totals',
  'total morning',
  'total evening',
  'total night',
  'senior',
  'male',
  'female',
  'coverage'
]);

const SUMMARY_HEADER_TOKENS = new Set([
  'total',
  'totals',
  'hours',
  'hrs',
  'shifts',
  'm',
  'e',
  'n',
  'w',
  'off',
  'l',
  'leave',
  'morning',
  'evening',
  'night',
  'role',
  'designation',
  'title',
  'jobtitle',
  'category',
  'ward',
  'unit',
  'email',
  'phone',
  'sn',
  'no',
  'sr',
  'srno',
  's/n',
  '#'
]);

export function escapeCsvCell(value: string | number | null | undefined): string {
  const str = String(value ?? '');
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function detectDelimiter(lines: string[]): string {
  const sample = lines.slice(0, 10);
  const candidates = [',', ';', '\t'];
  let bestDelim = ',';
  let bestScore = -1;

  for (const delim of candidates) {
    let score = 0;
    for (const line of sample) {
      let inQuotes = false;
      let count = 0;
      for (let i = 0; i < line.length; i++) {
        const ch = line[i];
        if (ch === '"') {
          inQuotes = !inQuotes;
        } else if (!inQuotes && ch === delim) {
          count++;
        }
      }
      score += count;
    }
    if (score > bestScore) {
      bestScore = score;
      bestDelim = delim;
    }
  }
  return bestScore > 0 ? bestDelim : ',';
}

function parseCsvRows(rawText: string, delimiter: string): string[][] {
  const rows: string[][] = [];
  let currentRow: string[] = [];
  let currentCell = '';
  let inQuotes = false;

  for (let i = 0; i < rawText.length; i++) {
    const ch = rawText[i];

    if (inQuotes) {
      if (ch === '"') {
        if (rawText[i + 1] === '"') {
          currentCell += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        currentCell += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === delimiter) {
      currentRow.push(currentCell.trim());
      currentCell = '';
    } else if (ch === '\r' || ch === '\n') {
      if (ch === '\r' && rawText[i + 1] === '\n') {
        i++;
      }
      currentRow.push(currentCell.trim());
      if (currentRow.some(cell => cell.length > 0)) {
        rows.push(currentRow);
      }
      currentRow = [];
      currentCell = '';
    } else {
      currentCell += ch;
    }
  }

  currentRow.push(currentCell.trim());
  if (currentRow.some(cell => cell.length > 0)) {
    rows.push(currentRow);
  }

  return rows;
}

function normalizeIdKey(val: string): string {
  return val.trim().toLowerCase();
}

function normalizeNumericId(val: string): string | null {
  const trimmed = val.trim();
  if (!trimmed) return null;
  // Handle Excel turning "0012" into "12" or "12.0"
  const match = trimmed.match(/^0*(\d+)(?:\.0+)?$/);
  return match ? match[1] : null;
}

function normalizeNameKey(val: string): string {
  return val
    .trim()
    .toLowerCase()
    .replace(/[.,/_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function formatIsoDate(year: number, monthIdx: number, day: number): string {
  return `${year}-${String(monthIdx + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

function getPrevMonthContextDates(year: number, monthIdx: number): Set<string> {
  const set = new Set<string>();
  for (let offset = 5; offset >= 1; offset--) {
    const d = new Date(year, monthIdx, 1 - offset);
    set.add(formatIsoDate(d.getFullYear(), d.getMonth(), d.getDate()));
  }
  return set;
}

interface ParsedDayColumn {
  colIdx: number;
  date: string;
}

function parseHeaderDayCell(
  rawHeader: string,
  year: number,
  monthIdx: number,
  daysInMonth: number,
  prevContextDates: Set<string>
): string | null {
  const cell = rawHeader.trim();
  if (!cell) return null;

  const lower = cell.toLowerCase().replace(/\s+/g, '');
  if (SUMMARY_HEADER_TOKENS.has(lower)) return null;

  // 1. Full ISO date: YYYY-MM-DD or YYYY/MM/DD
  const isoMatch = cell.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:\b|$)/);
  if (isoMatch) {
    const y = parseInt(isoMatch[1], 10);
    const m = parseInt(isoMatch[2], 10);
    const d = parseInt(isoMatch[3], 10);
    if (m >= 1 && m <= 12 && d >= 1 && d <= 31) {
      const exactIso = `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      if (y === year && m === monthIdx + 1 && d <= daysInMonth) {
        return exactIso;
      }
      if (prevContextDates.has(exactIso)) {
        return exactIso;
      }
      // If importing a CSV template from another month into the active month, map day number into active month
      if (d <= daysInMonth) {
        return formatIsoDate(year, monthIdx, d);
      }
    }
    return null;
  }

  // 2. DD/MM/YYYY or DD-MM-YYYY
  const dmyMatch = cell.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{2,4})$/);
  if (dmyMatch) {
    const p1 = parseInt(dmyMatch[1], 10);
    const p2 = parseInt(dmyMatch[2], 10);
    const rawY = parseInt(dmyMatch[3], 10);
    const y = rawY < 100 ? 2000 + rawY : rawY;
    // Prefer DD/MM unless p2 > 12 (meaning MM/DD)
    const day = p2 > 12 ? p2 : p1;
    const month = p2 > 12 ? p1 : p2;
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      const exactIso = `${y}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
      if (y === year && month === monthIdx + 1 && day <= daysInMonth) {
        return exactIso;
      }
      if (prevContextDates.has(exactIso)) {
        return exactIso;
      }
      if (day <= daysInMonth) {
        return formatIsoDate(year, monthIdx, day);
      }
    }
    return null;
  }

  // 3. Bare day number: "1", "01", ..., "31"
  if (/^\d{1,2}$/.test(cell)) {
    const day = parseInt(cell, 10);
    if (day >= 1 && day <= daysInMonth) {
      return formatIsoDate(year, monthIdx, day);
    }
    return null;
  }

  // 4. Prefixed/suffixed day header: "Day 1", "D1", "D01", "1 (Fri)", "01-Mon", "1 Jan", "01-Jan", "Jan 1"
  const dayLabelMatch =
    cell.match(/^(?:day|d)\s*[-_:#]?\s*0*(\d{1,2})(?:\b|$)/i) ||
    cell.match(/^0*(\d{1,2})(?:\s*[-/ (]\s*(?:sun|mon|tue|wed|thu|fri|sat|jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\)?)$/i) ||
    cell.match(/^(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*[\s-]+0*(\d{1,2})$/i);

  if (dayLabelMatch) {
    const day = parseInt(dayLabelMatch[1], 10);
    if (day >= 1 && day <= daysInMonth) {
      return formatIsoDate(year, monthIdx, day);
    }
  }

  return null;
}

export function normalizeImportedShift(rawCell: string): { valid: boolean; shift: ShiftType } {
  const trimmed = (rawCell || '').trim();
  if (!trimmed) {
    return { valid: true, shift: ShiftType.None };
  }
  const upper = trimmed.toUpperCase().replace(/\s+/g, ' ');
  if (VALID_SHIFT_VALUES.has(upper)) {
    return { valid: true, shift: upper as ShiftType };
  }
  if (upper in SHIFT_ALIASES) {
    return { valid: true, shift: SHIFT_ALIASES[upper] };
  }
  // Handle Excel numeric formatting like "1.0", "2.0", "3.0"
  const numericFloat = upper.match(/^([123])\.0+$/);
  if (numericFloat) {
    return { valid: true, shift: numericFloat[1] as ShiftType };
  }
  return { valid: false, shift: ShiftType.None };
}

export function parseRotaScheduleCsv(params: {
  csvData: string;
  year: number;
  monthIdx: number;
  staffList: StaffMember[];
  wardId: string;
}): CsvImportResult {
  const { csvData, year, monthIdx, staffList, wardId } = params;

  const emptyFailure = (error: string): CsvImportResult => ({
    ok: false,
    importedShifts: 0,
    clearedShifts: 0,
    matchedStaffCount: 0,
    matchedStaffIds: [],
    coveredDates: [],
    assignments: [],
    unmatchedRows: [],
    invalidCellCount: 0,
    error
  });

  if (!csvData || !csvData.trim()) {
    return emptyFailure('The selected CSV file is empty.');
  }

  // Strip UTF-8 BOM if present
  let cleanedText = csvData.replace(/^\uFEFF/, '');

  // Handle Excel explicit separator hint on first line (e.g. "sep=;" or "sep=,")
  let explicitDelimiter: string | null = null;
  const firstLineEnd = cleanedText.search(/\r?\n/);
  const firstLine = (firstLineEnd >= 0 ? cleanedText.slice(0, firstLineEnd) : cleanedText).trim();
  const sepMatch = firstLine.match(/^sep=(.)$/i);
  if (sepMatch) {
    explicitDelimiter = sepMatch[1];
    cleanedText = firstLineEnd >= 0 ? cleanedText.slice(firstLineEnd).replace(/^\r?\n/, '') : '';
  }

  const rawLines = cleanedText.split(/\r?\n/).filter(l => l.trim().length > 0);
  if (rawLines.length < 2) {
    return emptyFailure('CSV must include a header row and at least one staff schedule row.');
  }

  const delimiter = explicitDelimiter || detectDelimiter(rawLines);
  const rows = parseCsvRows(cleanedText, delimiter);
  if (rows.length < 2) {
    return emptyFailure('CSV must include a header row and at least one staff schedule row.');
  }

  const daysInMonth = new Date(year, monthIdx + 1, 0).getDate();
  const prevContextDates = getPrevMonthContextDates(year, monthIdx);

  // Locate the header row (scans first 10 rows to tolerate title/subtitle lines exported by spreadsheets)
  let headerRowIndex = -1;
  let dayColumns: ParsedDayColumn[] = [];

  for (let r = 0; r < Math.min(rows.length, 10); r++) {
    const candidateCols: ParsedDayColumn[] = [];
    const seenDates = new Set<string>();
    const row = rows[r];

    for (let c = 0; c < row.length; c++) {
      const parsedDate = parseHeaderDayCell(row[c], year, monthIdx, daysInMonth, prevContextDates);
      if (parsedDate && !seenDates.has(parsedDate)) {
        seenDates.add(parsedDate);
        candidateCols.push({ colIdx: c, date: parsedDate });
      }
    }

    if (candidateCols.length > dayColumns.length) {
      dayColumns = candidateCols;
      headerRowIndex = r;
    }
  }

  if (headerRowIndex === -1 || dayColumns.length === 0) {
    return emptyFailure(
      'No day columns (1–31 or YYYY-MM-DD dates) were found in the CSV header. Use "Export CSV" to download a compatible template.'
    );
  }

  const headerRow = rows[headerRowIndex];
  const dayColIdxSet = new Set(dayColumns.map(d => d.colIdx));

  // Detect ID and Name columns from header labels
  let idColIdx = -1;
  let nameColIdx = -1;

  for (let c = 0; c < headerRow.length; c++) {
    if (dayColIdxSet.has(c)) continue;
    const norm = headerRow[c].trim().toLowerCase().replace(/[^a-z0-9]/g, '');
    if (idColIdx === -1 && (norm === 'id' || norm === 'staffid' || norm === 'empid' || norm === 'employeeid' || norm === 'code' || norm === 'badge')) {
      idColIdx = c;
    } else if (
      nameColIdx === -1 &&
      (norm === 'name' || norm === 'staffname' || norm === 'staff' || norm === 'employee' || norm === 'personnel' || norm === 'nurse' || norm === 'fullname')
    ) {
      nameColIdx = c;
    }
  }

  // Fallback column detection if headers weren't labeled explicitly
  const nonDayBeforeFirstDay = Array.from({ length: dayColumns[0].colIdx }, (_, i) => i).filter(
    i => !dayColIdxSet.has(i)
  );
  if (idColIdx === -1 && nameColIdx === -1) {
    if (nonDayBeforeFirstDay.length >= 2) {
      idColIdx = nonDayBeforeFirstDay[0];
      nameColIdx = nonDayBeforeFirstDay[1];
    } else if (nonDayBeforeFirstDay.length === 1) {
      // Single identifier column could be either ID or Name
      idColIdx = nonDayBeforeFirstDay[0];
      nameColIdx = nonDayBeforeFirstDay[0];
    } else {
      return emptyFailure('Could not find a Staff ID or Staff Name column before the day columns.');
    }
  }

  // Build lookup indices for ward staff (prefer active staff over inactive if duplicate names ever exist)
  const orderedStaff = [...staffList].sort((a, b) => Number(!!a.isInactive) - Number(!!b.isInactive));
  const byExactId = new Map<string, StaffMember>();
  const byLowerId = new Map<string, StaffMember>();
  const byNumericId = new Map<string, StaffMember>();
  const byNormName = new Map<string, StaffMember>();

  for (const s of orderedStaff) {
    const trimmedId = s.id.trim();
    if (trimmedId) {
      if (!byExactId.has(trimmedId)) byExactId.set(trimmedId, s);
      const lowerId = normalizeIdKey(trimmedId);
      if (!byLowerId.has(lowerId)) byLowerId.set(lowerId, s);
      const numId = normalizeNumericId(trimmedId);
      if (numId && !byNumericId.has(numId)) byNumericId.set(numId, s);
    }
    const normName = normalizeNameKey(s.name);
    if (normName && !byNormName.has(normName)) {
      byNormName.set(normName, s);
    }
  }

  const resolveStaffMember = (rawId: string, rawName: string): StaffMember | null => {
    const trimmedId = (rawId || '').trim();
    const trimmedName = (rawName || '').trim();

    if (trimmedId) {
      const exact = byExactId.get(trimmedId);
      if (exact) return exact;

      const lower = byLowerId.get(normalizeIdKey(trimmedId));
      if (lower) return lower;

      const num = normalizeNumericId(trimmedId);
      if (num) {
        const byNum = byNumericId.get(num);
        if (byNum) return byNum;
      }
    }

    if (trimmedName) {
      const norm = normalizeNameKey(trimmedName);
      const exactName = byNormName.get(norm);
      if (exactName) return exactName;

      // Also check "Last, First" -> "First Last" reversal
      if (trimmedName.includes(',')) {
        const [last, first] = trimmedName.split(',').map(p => p.trim());
        if (first && last) {
          const flipped = byNormName.get(normalizeNameKey(`${first} ${last}`));
          if (flipped) return flipped;
        }
      }
    }

    // If only one identifier column was present, try rawId as a name too
    if (trimmedId && trimmedId !== trimmedName) {
      const asName = byNormName.get(normalizeNameKey(trimmedId));
      if (asName) return asName;
    }

    return null;
  };

  const importedAssignments: Assignment[] = [];
  const matchedStaffIdSet = new Set<string>();
  const unmatchedRows: string[] = [];
  let clearedShifts = 0;
  let invalidCellCount = 0;

  for (let r = headerRowIndex + 1; r < rows.length; r++) {
    const parts = rows[r];
    const rawId = idColIdx >= 0 ? (parts[idColIdx] || '').trim() : '';
    const rawName = nameColIdx >= 0 ? (parts[nameColIdx] || '').trim() : '';

    if (!rawId && !rawName) continue;

    // Skip footer / daily total summary rows (e.g., "Total", "Morning", "Evening", "Night")
    const idLower = rawId.toLowerCase();
    const nameLower = rawName.toLowerCase();
    if (
      (idLower && SUMMARY_ROW_LABELS.has(idLower) && (!nameLower || SUMMARY_ROW_LABELS.has(nameLower))) ||
      (!idLower && nameLower && SUMMARY_ROW_LABELS.has(nameLower)) ||
      idLower.startsWith('total ') ||
      nameLower.startsWith('total ')
    ) {
      continue;
    }

    const member = resolveStaffMember(rawId, rawName);
    if (!member) {
      const label = rawName && rawId && rawName !== rawId ? `${rawName} (${rawId})` : rawName || rawId;
      unmatchedRows.push(label);
      continue;
    }

    matchedStaffIdSet.add(member.id);

    for (const col of dayColumns) {
      const rawCell = parts[col.colIdx] ?? '';
      const parsed = normalizeImportedShift(rawCell);
      if (!parsed.valid) {
        invalidCellCount++;
        continue;
      }
      if (parsed.shift === ShiftType.None) {
        clearedShifts++;
        continue;
      }
      importedAssignments.push({
        staffId: member.id,
        date: col.date,
        shift: parsed.shift,
        wardId
      });
    }
  }

  if (matchedStaffIdSet.size === 0) {
    const sampleUnmatched = unmatchedRows.slice(0, 3).join(', ');
    return emptyFailure(
      sampleUnmatched
        ? `No staff rows matched this ward (unrecognized: ${sampleUnmatched}${unmatchedRows.length > 3 ? '…' : ''}). Check that the ID or Name column matches your Staff List.`
        : 'No staff rows were found below the CSV header.'
    );
  }

  return {
    ok: true,
    importedShifts: importedAssignments.length,
    clearedShifts,
    matchedStaffCount: matchedStaffIdSet.size,
    matchedStaffIds: Array.from(matchedStaffIdSet),
    coveredDates: dayColumns.map(d => d.date),
    assignments: importedAssignments,
    unmatchedRows,
    invalidCellCount
  };
}
