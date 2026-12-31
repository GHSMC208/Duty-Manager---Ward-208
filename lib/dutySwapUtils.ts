import { ShiftType, type StaffMember } from '../types';

export const DUTY_SWAP_INBOX_KEY = 'DUTY_SWAP_INBOX';
export const HISTORY_PURGE_STATE_KEY = 'HISTORY_PURGE_STATE';
export const DUTY_REQUEST_DEADLINES_KEY = 'DUTY_REQUEST_DEADLINES';
export const STAFF_CARD_SETTINGS_KEY = 'STAFF_CARD_SETTINGS';
export const LOCAL_PENDING_SWAPS_KEY = 'w208_pending_swaps_local_v1';
export const LOCAL_STAFF_CARD_DONE_BY_KEY = 'w208_staff_card_done_by_v1';

export interface StaffCardSettings {
  doneBy: string;
  updatedAt?: string;
  updatedBy?: string;
}

export function parseStaffCardSettings(rosterRows: unknown): StaffCardSettings | null {
  if (!Array.isArray(rosterRows)) return null;
  const row = rosterRows.find(
    (r: any) => r?.month === STAFF_CARD_SETTINGS_KEY && Array.isArray(r?.rows) && r.rows.length > 0
  ) as { rows?: unknown[] } | undefined;
  const raw = row?.rows?.[0] as Partial<StaffCardSettings> | undefined;
  if (!raw || typeof raw !== 'object') return null;
  if (typeof raw.doneBy !== 'string') return null;
  return {
    doneBy: raw.doneBy.slice(0, 60),
    updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : undefined,
    updatedBy: typeof raw.updatedBy === 'string' ? raw.updatedBy : undefined
  };
}

export function loadLocalStaffCardDoneBy(): string {
  try {
    return (localStorage.getItem(LOCAL_STAFF_CARD_DONE_BY_KEY) || '').slice(0, 60);
  } catch {
    return '';
  }
}

export function saveLocalStaffCardDoneBy(value: string): void {
  try {
    const clean = (value || '').slice(0, 60);
    if (clean.trim()) {
      localStorage.setItem(LOCAL_STAFF_CARD_DONE_BY_KEY, clean);
    } else {
      localStorage.removeItem(LOCAL_STAFF_CARD_DONE_BY_KEY);
    }
  } catch {
    // Ignore storage quota/restriction errors
  }
}

export type PeerSwapStatus = 'pending' | 'accepted' | 'declined';

export interface DutyRequestDeadlineEntry {
  targetMonth: string; // YYYY-MM
  deadlineDate: string; // YYYY-MM-DD (inclusive)
  updatedAt?: string;
  updatedBy?: string;
}

export type DutyRequestDeadlinesMap = Record<string, DutyRequestDeadlineEntry>;

export function getLocalTodayIso(baseDate: Date = new Date()): string {
  return `${baseDate.getFullYear()}-${String(baseDate.getMonth() + 1).padStart(2, '0')}-${String(baseDate.getDate()).padStart(2, '0')}`;
}

export function getNextUnreleasedMonthKey(
  publishedMonths: Record<string, unknown>,
  baseDate: Date = new Date()
): string {
  for (let offset = 1; offset <= 12; offset++) {
    const d = new Date(baseDate.getFullYear(), baseDate.getMonth() + offset, 1);
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    if (!publishedMonths[key]) return key;
  }
  const fallback = new Date(baseDate.getFullYear(), baseDate.getMonth() + 1, 1);
  return `${fallback.getFullYear()}-${String(fallback.getMonth() + 1).padStart(2, '0')}`;
}

export function parseDutyRequestDeadlines(rosterRows: unknown): DutyRequestDeadlinesMap {
  if (!Array.isArray(rosterRows)) return {};
  const row = rosterRows.find(
    (r: any) => r?.month === DUTY_REQUEST_DEADLINES_KEY && Array.isArray(r?.rows) && r.rows.length > 0
  ) as { rows?: unknown[] } | undefined;
  const raw = row?.rows?.[0];
  if (!raw || typeof raw !== 'object') return {};
  const out: DutyRequestDeadlinesMap = {};
  for (const [k, v] of Object.entries(raw as Record<string, any>)) {
    if (!/^\d{4}-\d{2}$/.test(k) || !v || typeof v !== 'object') continue;
    const deadlineDate = typeof v.deadlineDate === 'string' ? v.deadlineDate.trim() : '';
    if (!/^\d{4}-\d{2}-\d{2}$/.test(deadlineDate)) continue;
    out[k] = {
      targetMonth: k,
      deadlineDate,
      updatedAt: typeof v.updatedAt === 'string' ? v.updatedAt : undefined,
      updatedBy: typeof v.updatedBy === 'string' ? v.updatedBy : undefined
    };
  }
  return out;
}

export function isPastDutyRequestDeadline(deadlineDate?: string, todayIso: string = getLocalTodayIso()): boolean {
  if (!deadlineDate || !/^\d{4}-\d{2}-\d{2}$/.test(deadlineDate)) return false;
  return todayIso > deadlineDate;
}

export function daysUntilDutyRequestDeadline(deadlineDate?: string, todayIso: string = getLocalTodayIso()): number | null {
  if (!deadlineDate || !/^\d{4}-\d{2}-\d{2}$/.test(deadlineDate)) return null;
  const [ty, tm, td] = todayIso.split('-').map(Number);
  const [dy, dm, dd] = deadlineDate.split('-').map(Number);
  const todayUtc = Date.UTC(ty, tm - 1, td);
  const deadlineUtc = Date.UTC(dy, dm - 1, dd);
  return Math.round((deadlineUtc - todayUtc) / (24 * 60 * 60 * 1000));
}

export interface HistoryPurgeState {
  deletedRequestIds: string[];
  deletedSwapLogIds: string[];
  lastUpdatedAt?: string;
  lastResetSummary?: string;
}

export function emptyHistoryPurgeState(): HistoryPurgeState {
  return { deletedRequestIds: [], deletedSwapLogIds: [] };
}

export function parseHistoryPurgeState(rosterRows: unknown): HistoryPurgeState {
  if (!Array.isArray(rosterRows)) return emptyHistoryPurgeState();
  const row = rosterRows.find(
    (r: any) => r?.month === HISTORY_PURGE_STATE_KEY && Array.isArray(r?.rows) && r.rows.length > 0
  ) as { rows?: unknown[] } | undefined;
  const raw = row?.rows?.[0] as Partial<HistoryPurgeState> | undefined;
  if (!raw || typeof raw !== 'object') return emptyHistoryPurgeState();
  return {
    deletedRequestIds: Array.isArray(raw.deletedRequestIds)
      ? Array.from(new Set(raw.deletedRequestIds.filter((id): id is string => typeof id === 'string' && id.length > 0)))
      : [],
    deletedSwapLogIds: Array.isArray(raw.deletedSwapLogIds)
      ? Array.from(new Set(raw.deletedSwapLogIds.filter((id): id is string => typeof id === 'string' && id.length > 0)))
      : [],
    lastUpdatedAt: typeof raw.lastUpdatedAt === 'string' ? raw.lastUpdatedAt : undefined,
    lastResetSummary: typeof raw.lastResetSummary === 'string' ? raw.lastResetSummary : undefined
  };
}

export function filterOutPurgedRequests<T extends { id?: string }>(
  rows: T[],
  purge: HistoryPurgeState
): T[] {
  if (!purge.deletedRequestIds.length) return rows;
  const hidden = new Set(purge.deletedRequestIds);
  return rows.filter(r => !r?.id || !hidden.has(r.id));
}

export function filterOutPurgedSwapLogs(
  items: SharedSwapInboxItem[],
  purge: HistoryPurgeState
): SharedSwapInboxItem[] {
  if (!purge.deletedRequestIds.length && !purge.deletedSwapLogIds.length) return items;
  const hiddenReqs = new Set(purge.deletedRequestIds);
  const hiddenLogs = new Set(purge.deletedSwapLogIds);
  return items.filter(item => {
    if (!item?.id) return false;
    if (hiddenReqs.has(item.id)) return false;
    if (hiddenLogs.has(item.id)) return false;
    return true;
  });
}

export interface ParsedDutySwap {
  fromStaffName?: string;
  targetStaffName: string;
  myDate: string;
  targetDate: string;
  myShift?: string;
  targetShift?: string;
  note?: string;
}

export interface SharedSwapInboxItem {
  id: string;
  ownerId: string;
  ownerName: string;
  dutyDate: string;
  targetStaffName: string;
  targetDate: string;
  myShift?: string;
  targetShift?: string;
  note?: string;
  requestText: string;
  peerStatus: PeerSwapStatus;
  peerRespondedBy?: string;
  peerRespondedAt?: string;
  adminStatus: 'Pending' | 'Approved' | 'Declined' | string;
  createdAt?: string;
}

export interface RawDutyRequestRow {
  id: string;
  owner: string;
  duty_date: string;
  request: string;
  status: string;
  created_at?: string;
}

const SWAP_RESPONSE_RE = /^\[SWAP_(ACCEPT|DECLINE):([0-9a-f-]{8,64})\]/i;

export function parseSwapResponseMarker(
  text?: string
): { action: 'accept' | 'decline'; swapId: string } | null {
  const m = SWAP_RESPONSE_RE.exec((text || '').trim());
  if (!m) return null;
  return {
    action: m[1].toLowerCase() === 'accept' ? 'accept' : 'decline',
    swapId: m[2]
  };
}

export function isSwapResponseRow(text?: string): boolean {
  return parseSwapResponseMarker(text) !== null;
}

export function isDutySwapRequestText(text?: string): boolean {
  const s = (text || '').trim();
  if (!s || isSwapResponseRow(s)) return false;
  return /duty\s+exchange|shift\s+swap/i.test(s);
}

export function sanitizeUserSwapNote(note?: string): string {
  return (note || '')
    .replace(/\[(?:SWAP_(?:ACCEPT|DECLINE)|Peer)[^\]]*\]/gi, '')
    .trim();
}

export function formatSwapResponseText(
  action: 'accept' | 'decline',
  swap: { id: string; ownerName?: string; dutyDate: string; targetDate?: string }
): string {
  const tag = action === 'accept' ? 'SWAP_ACCEPT' : 'SWAP_DECLINE';
  const verb = action === 'accept' ? 'Accepted' : 'Declined';
  const dates =
    swap.targetDate && swap.targetDate !== swap.dutyDate
      ? `${swap.dutyDate} ⇄ ${swap.targetDate}`
      : swap.dutyDate;
  const withPart = swap.ownerName ? ` with ${swap.ownerName}` : '';
  return `[${tag}:${swap.id}] ${verb} Duty Exchange / Shift Swap${withPart} (${dates})`.slice(0, 400);
}

export function normalizeSwapName(name?: string): string {
  return (name || '')
    .replace(/^\((?:HA|MSA|WS|NS|HN|CP)\)\s*/i, '')
    .replace(/^(?:HA|MSA)\s+/i, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

export function namesMatch(a?: string, b?: string): boolean {
  const na = normalizeSwapName(a);
  const nb = normalizeSwapName(b);
  if (!na || !nb) return false;
  if (na === nb) return true;
  if (na.length >= 4 && nb.length >= 4 && (na.includes(nb) || nb.includes(na))) {
    return true;
  }
  const ta = na.split(' ').filter(t => t.length >= 2);
  const tb = nb.split(' ').filter(t => t.length >= 2);
  if (ta.length >= 2 && tb.length >= 2) {
    const setA = new Set(ta);
    const setB = new Set(tb);
    if (ta.every(tok => setB.has(tok)) || tb.every(tok => setA.has(tok))) {
      return true;
    }
  }
  return false;
}

export function parseDutySwapRequest(text?: string, fallbackDate = ''): ParsedDutySwap | null {
  const raw = (text || '').trim();
  if (!isDutySwapRequestText(raw)) return null;

  const fromMatch = /From:\s*([^|—\n]+?)(?:\s*\|\s*|\s+With:)/i.exec(raw);
  const fromStaffName = fromMatch ? fromMatch[1].trim() || undefined : undefined;

  // Format 1 (Cross-date):
  // Duty Exchange / Shift Swap — [From: <Sender> |] With: <Name> | My Date: YYYY-MM-DD (Shift: X) ⇄ Swap Date: YYYY-MM-DD (Shift: Y) — <note>
  const crossRe =
    /With:\s*([^|—\n]+?)\s*\|\s*My Date:\s*(\d{4}-\d{2}-\d{2})(?:\s*\(Shift:\s*([^)]+)\))?\s*⇄\s*Swap Date:\s*(\d{4}-\d{2}-\d{2})(?:\s*\(Shift:\s*([^)]+)\))?(?:\s*[—–-]\s*(.+))?$/i;
  const crossMatch = crossRe.exec(raw);
  if (crossMatch) {
    return {
      fromStaffName,
      targetStaffName: crossMatch[1].trim(),
      myDate: crossMatch[2].trim(),
      myShift: crossMatch[3]?.trim() || undefined,
      targetDate: crossMatch[4].trim(),
      targetShift: crossMatch[5]?.trim() || undefined,
      note: crossMatch[6]?.trim() || undefined
    };
  }

  // Format 2 (Same-date):
  // Duty Exchange / Shift Swap — [From: <Sender> |] With: <Name> on YYYY-MM-DD (Shift: X) ⇄ Colleague (Shift: Y) — <note>
  const sameRe =
    /With:\s*(.+?)\s+on\s+(\d{4}-\d{2}-\d{2})(?:\s*\(Shift:\s*([^)]+)\))?(?:\s*⇄\s*Colleague\s*\(Shift:\s*([^)]+)\))?(?:\s*[—–-]\s*(.+))?$/i;
  const sameMatch = sameRe.exec(raw);
  if (sameMatch) {
    return {
      fromStaffName,
      targetStaffName: sameMatch[1].trim(),
      myDate: sameMatch[2].trim(),
      targetDate: sameMatch[2].trim(),
      myShift: sameMatch[3]?.trim() || undefined,
      targetShift: sameMatch[4]?.trim() || undefined,
      note: sameMatch[5]?.trim() || undefined
    };
  }

  // Loose fallback if request text starts with "Duty Exchange / Shift Swap" with a "With: <Name>" fragment
  const looseWith = /With:\s*([^|—–\n]+)/i.exec(raw);
  return {
    fromStaffName,
    targetStaffName: looseWith ? looseWith[1].trim() : '',
    myDate: fallbackDate,
    targetDate: fallbackDate,
    note: raw
  };
}

export function resolvePeerStatusForSwap(
  swapRow: RawDutyRequestRow,
  allRows: RawDutyRequestRow[],
  memberNameById: Map<string, string>,
  memberEmailById?: Record<string, string>,
  staffList?: StaffMember[]
): {
  peerStatus: PeerSwapStatus;
  responseRowIds: string[];
  respondedBy?: string;
  respondedAt?: string;
} {
  const parsed = parseDutySwapRequest(swapRow.request, swapRow.duty_date);
  const targetStaffName = parsed?.targetStaffName || '';

  // Find target staff email if available so email-matched accounts still validate even if display names differ
  let targetStaffEmail = '';
  if (targetStaffName && Array.isArray(staffList)) {
    const matchedStaff = staffList.find(s => namesMatch(s.name, targetStaffName));
    targetStaffEmail = (matchedStaff?.email || '').trim().toLowerCase();
  }

  const matchingResponses: Array<{
    row: RawDutyRequestRow;
    action: 'accept' | 'decline';
    responderName: string;
  }> = [];

  for (const row of allRows) {
    if (!row?.id || row.id === swapRow.id) continue;
    const marker = parseSwapResponseMarker(row.request);
    if (!marker || marker.swapId !== swapRow.id) continue;
    // Party 1 can never act as Party 2 on their own swap request
    if (row.owner && swapRow.owner && row.owner === swapRow.owner) continue;

    const responderName = memberNameById.get(row.owner) || '';
    const responderEmail = (memberEmailById?.[row.owner] || '').trim().toLowerCase();

    // Verify responder is Party 2 whenever we have a target colleague name
    if (targetStaffName) {
      const nameMatches = responderName ? namesMatch(responderName, targetStaffName) : false;
      const emailMatches = Boolean(targetStaffEmail && responderEmail && responderEmail === targetStaffEmail);
      if (!nameMatches && !emailMatches) continue;
    }

    matchingResponses.push({
      row,
      action: marker.action,
      responderName: responderName || targetStaffName || 'Colleague'
    });
  }

  if (matchingResponses.length === 0) {
    return { peerStatus: 'pending', responseRowIds: [] };
  }

  // Sort chronologically so the latest valid response from Party 2 wins
  matchingResponses.sort((a, b) =>
    String(a.row.created_at || '').localeCompare(String(b.row.created_at || ''))
  );
  const latest = matchingResponses[matchingResponses.length - 1];
  return {
    peerStatus: latest.action === 'accept' ? 'accepted' : 'declined',
    responseRowIds: matchingResponses.map(m => m.row.id),
    respondedBy: latest.responderName,
    respondedAt: latest.row.created_at
  };
}

export function buildSharedSwapInboxItems(
  allRows: RawDutyRequestRow[],
  memberNameById: Map<string, string>,
  memberEmailById?: Record<string, string>,
  staffList?: StaffMember[]
): SharedSwapInboxItem[] {
  const cutoffMs = Date.now() - 60 * 24 * 60 * 60 * 1000;
  const items: SharedSwapInboxItem[] = [];

  for (const row of allRows) {
    if (!row?.id || !isDutySwapRequestText(row.request)) continue;
    const createdMs = row.created_at ? Date.parse(row.created_at) : Date.now();
    // Always include Pending swaps; include recently decided swaps (last 60 days) for status visibility
    if (row.status !== 'Pending' && Number.isFinite(createdMs) && createdMs < cutoffMs) continue;

    const parsed = parseDutySwapRequest(row.request, row.duty_date);
    if (!parsed || !parsed.targetStaffName) continue;

    const resolved = resolvePeerStatusForSwap(row, allRows, memberNameById, memberEmailById, staffList);
    items.push({
      id: row.id,
      ownerId: row.owner,
      ownerName: parsed.fromStaffName || memberNameById.get(row.owner) || 'Staff Member',
      dutyDate: parsed.myDate || row.duty_date,
      targetStaffName: parsed.targetStaffName,
      targetDate: parsed.targetDate || row.duty_date,
      myShift: parsed.myShift,
      targetShift: parsed.targetShift,
      note: parsed.note,
      requestText: row.request,
      peerStatus: resolved.peerStatus,
      peerRespondedBy: resolved.respondedBy,
      peerRespondedAt: resolved.respondedAt,
      adminStatus: row.status,
      createdAt: row.created_at
    });
  }

  items.sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
  return items;
}

export function toShiftTypeOrNone(code?: string): ShiftType {
  const clean = (code || '').trim();
  if (!clean) return ShiftType.None;
  const values = Object.values(ShiftType) as string[];
  return values.includes(clean) ? (clean as ShiftType) : ShiftType.None;
}
