import { Assignment, RosterConfig, ShiftType, StaffMember, ThemeType } from '../types';
import { ALL_SUMMARY_SHIFT_CODES, MONTHS, SHIFT_DETAILS } from '../constants';

export interface DutyCardGridCell {
  isPadding: boolean;
  dayNum: number | null;
  dateStr: string | null;
}

export interface ShareDutyCardOptions {
  member: StaffMember;
  config: RosterConfig;
  rosterTitle: string;
  footerText: string;
  colorMode: 'ClassicRetro' | 'AppTheme';
  appTheme: ThemeType | string;
  gridCells: DutyCardGridCell[];
  assignments: Assignment[];
}

export interface ShareDutyCardResult {
  status: 'shared' | 'downloaded' | 'cancelled' | 'error';
  copiedToClipboard?: boolean;
  message?: string;
}

interface Palette {
  bg: string;
  text: string;
  dashed?: string;
}

const THEME_HEX_STYLES: Record<ThemeType, Record<ShiftType, Palette>> = {
  Professional: {
    [ShiftType.Morning]: { bg: '#f0f9ff', text: '#082f49' },
    [ShiftType.Evening]: { bg: '#fef3c7', text: '#451a03' },
    [ShiftType.Night]: { bg: '#e2e8f0', text: '#020617' },
    [ShiftType.Off]: { bg: '#ffffff', text: '#64748b' },
    [ShiftType.Leave]: { bg: '#ffe4e6', text: '#881337' },
    [ShiftType.OtherLeave]: { bg: '#ede9fe', text: '#4c1d95' },
    [ShiftType.PublicHoliday]: { bg: '#fff1f2', text: '#9f1239' },
    [ShiftType.CompensationLeave]: { bg: '#ccfbf1', text: '#134e4a' },
    [ShiftType.MorningSpecial]: { bg: '#e0f2fe', text: '#0c4a6e' },
    [ShiftType.MorningOnCall]: { bg: '#f0f9ff', text: '#0c4a6e', dashed: '#38bdf8' },
    [ShiftType.EveningOnCall]: { bg: '#fffbeb', text: '#78350f', dashed: '#fbbf24' },
    [ShiftType.NightOnCall]: { bg: '#f1f5f9', text: '#0f172a', dashed: '#64748b' },
    [ShiftType.RequestedMorning]: { bg: '#e0f2fe', text: '#082f49' },
    [ShiftType.RequestedEvening]: { bg: '#fde68a', text: '#451a03' },
    [ShiftType.RequestedNight]: { bg: '#cbd5e1', text: '#020617' },
    [ShiftType.RequestedOff]: { bg: '#f1f5f9', text: '#334155' },
    [ShiftType.None]: { bg: '#ffffff', text: '#cbd5e1' }
  },
  Colorful: {
    [ShiftType.Morning]: { bg: '#ecfdf5', text: '#022c22' },
    [ShiftType.Evening]: { bg: '#ffedd5', text: '#431407' },
    [ShiftType.Night]: { bg: '#e0e7ff', text: '#1e1b4b' },
    [ShiftType.Off]: { bg: '#ffffff', text: '#64748b' },
    [ShiftType.Leave]: { bg: '#ffe4e6', text: '#881337' },
    [ShiftType.OtherLeave]: { bg: '#f3e8ff', text: '#581c87' },
    [ShiftType.PublicHoliday]: { bg: '#fff1f2', text: '#9f1239' },
    [ShiftType.CompensationLeave]: { bg: '#ccfbf1', text: '#134e4a' },
    [ShiftType.MorningSpecial]: { bg: '#d1fae5', text: '#064e3b' },
    [ShiftType.MorningOnCall]: { bg: '#ecfdf5', text: '#064e3b', dashed: '#34d399' },
    [ShiftType.EveningOnCall]: { bg: '#fff7ed', text: '#7c2d12', dashed: '#fb923c' },
    [ShiftType.NightOnCall]: { bg: '#eef2ff', text: '#312e81', dashed: '#818cf8' },
    [ShiftType.RequestedMorning]: { bg: '#d1fae5', text: '#022c22' },
    [ShiftType.RequestedEvening]: { bg: '#fed7aa', text: '#431407' },
    [ShiftType.RequestedNight]: { bg: '#c7d2fe', text: '#1e1b4b' },
    [ShiftType.RequestedOff]: { bg: '#f1f5f9', text: '#334155' },
    [ShiftType.None]: { bg: '#ffffff', text: '#cbd5e1' }
  },
  Attractive: {
    [ShiftType.Morning]: { bg: '#ecfeff', text: '#083344' },
    [ShiftType.Evening]: { bg: '#ede9fe', text: '#2e1065' },
    [ShiftType.Night]: { bg: '#e2e8f0', text: '#020617' },
    [ShiftType.Off]: { bg: '#ffffff', text: '#64748b' },
    [ShiftType.Leave]: { bg: '#ffe4e6', text: '#881337' },
    [ShiftType.OtherLeave]: { bg: '#fae8ff', text: '#701a75' },
    [ShiftType.PublicHoliday]: { bg: '#fff1f2', text: '#9f1239' },
    [ShiftType.CompensationLeave]: { bg: '#fef3c7', text: '#78350f' },
    [ShiftType.MorningSpecial]: { bg: '#cffafe', text: '#164e63' },
    [ShiftType.MorningOnCall]: { bg: '#ecfeff', text: '#164e63', dashed: '#22d3ee' },
    [ShiftType.EveningOnCall]: { bg: '#f5f3ff', text: '#4c1d95', dashed: '#a78bfa' },
    [ShiftType.NightOnCall]: { bg: '#f1f5f9', text: '#0f172a', dashed: '#64748b' },
    [ShiftType.RequestedMorning]: { bg: '#cffafe', text: '#083344' },
    [ShiftType.RequestedEvening]: { bg: '#ddd6fe', text: '#2e1065' },
    [ShiftType.RequestedNight]: { bg: '#cbd5e1', text: '#020617' },
    [ShiftType.RequestedOff]: { bg: '#f1f5f9', text: '#334155' },
    [ShiftType.None]: { bg: '#ffffff', text: '#cbd5e1' }
  },
  Day: {
    [ShiftType.Morning]: { bg: '#fffbeb', text: '#1c1917' },
    [ShiftType.Evening]: { bg: '#ffedd5', text: '#431407' },
    [ShiftType.Night]: { bg: '#e7e5e4', text: '#020617' },
    [ShiftType.Off]: { bg: '#ffffff', text: '#78716c' },
    [ShiftType.Leave]: { bg: '#ffe4e6', text: '#881337' },
    [ShiftType.OtherLeave]: { bg: '#f3e8ff', text: '#581c87' },
    [ShiftType.PublicHoliday]: { bg: '#fff1f2', text: '#9f1239' },
    [ShiftType.CompensationLeave]: { bg: '#ccfbf1', text: '#134e4a' },
    [ShiftType.MorningSpecial]: { bg: '#fef3c7', text: '#451a03' },
    [ShiftType.MorningOnCall]: { bg: '#fffbeb', text: '#78350f', dashed: '#fbbf24' },
    [ShiftType.EveningOnCall]: { bg: '#fff7ed', text: '#7c2d12', dashed: '#fb923c' },
    [ShiftType.NightOnCall]: { bg: '#f5f5f4', text: '#1c1917', dashed: '#78716c' },
    [ShiftType.RequestedMorning]: { bg: '#fef3c7', text: '#0c0a09' },
    [ShiftType.RequestedEvening]: { bg: '#fed7aa', text: '#431407' },
    [ShiftType.RequestedNight]: { bg: '#d6d3d1', text: '#0c0a09' },
    [ShiftType.RequestedOff]: { bg: '#f5f5f4', text: '#44403c' },
    [ShiftType.None]: { bg: '#ffffff', text: '#d6d3d1' }
  },
  Night: {
    [ShiftType.Morning]: { bg: '#1b2738', text: '#bae6fd' },
    [ShiftType.Evening]: { bg: '#2a241d', text: '#fde68a' },
    [ShiftType.Night]: { bg: '#252942', text: '#e0e7ff' },
    [ShiftType.Off]: { bg: '#151b24', text: '#94a3b8' },
    [ShiftType.Leave]: { bg: '#301e26', text: '#fecdd3' },
    [ShiftType.OtherLeave]: { bg: '#272038', text: '#ddd6fe' },
    [ShiftType.PublicHoliday]: { bg: '#2a1b22', text: '#fecdd3' },
    [ShiftType.CompensationLeave]: { bg: '#192b2c', text: '#99f6e4' },
    [ShiftType.MorningSpecial]: { bg: '#1f3045', text: '#e0f2fe' },
    [ShiftType.MorningOnCall]: { bg: '#182230', text: '#bae6fd', dashed: '#38bdf8' },
    [ShiftType.EveningOnCall]: { bg: '#241f18', text: '#fde68a', dashed: '#fbbf24' },
    [ShiftType.NightOnCall]: { bg: '#202338', text: '#c7d2fe', dashed: '#818cf8' },
    [ShiftType.RequestedMorning]: { bg: '#213247', text: '#e0f2fe' },
    [ShiftType.RequestedEvening]: { bg: '#332b21', text: '#fef3c7' },
    [ShiftType.RequestedNight]: { bg: '#2e3352', text: '#e0e7ff' },
    [ShiftType.RequestedOff]: { bg: '#1e2633', text: '#cbd5e1' },
    [ShiftType.None]: { bg: '#121720', text: '#475569' }
  }
};

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function fitText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string {
  if (ctx.measureText(text).width <= maxWidth) return text;
  let trimmed = text;
  while (trimmed.length > 1 && ctx.measureText(`${trimmed}…`).width > maxWidth) {
    trimmed = trimmed.slice(0, -1);
  }
  return `${trimmed}…`;
}

export async function renderDutyCardToPngBlob(options: ShareDutyCardOptions): Promise<Blob> {
  const { member, config, rosterTitle, footerText, colorMode, appTheme, gridCells, assignments } = options;

  const isRetro = colorMode === 'ClassicRetro';
  const resolvedTheme: ThemeType =
    appTheme in THEME_HEX_STYLES ? (appTheme as ThemeType) : 'Professional';
  const isDark = !isRetro && resolvedTheme === 'Night';
  const paletteMap = THEME_HEX_STYLES[resolvedTheme];

  // Map assignments by date for O(1) lookup
  const shiftByDate = new Map<string, ShiftType>();
  for (const a of assignments) {
    if (a.staffId === member.id && a.shift && a.shift !== ShiftType.None) {
      shiftByDate.set(a.date, a.shift);
    }
  }

  // Count active shift codes present in this calendar
  const codeCounts = new Map<ShiftType, number>();
  for (const cell of gridCells) {
    if (cell.isPadding || !cell.dateStr) continue;
    const shift = shiftByDate.get(cell.dateStr);
    if (shift && shift !== ShiftType.None) {
      codeCounts.set(shift, (codeCounts.get(shift) || 0) + 1);
    }
  }
  const activeSummaryCodes = ALL_SUMMARY_SHIFT_CODES.filter(code => (codeCounts.get(code) || 0) > 0);

  const numRows = Math.max(4, Math.ceil(gridCells.length / 7));
  const summaryRows = activeSummaryCodes.length > 0 ? Math.ceil(activeSummaryCodes.length / 4) : 0;

  // High-resolution crisp layout (1080px wide — ideal for WhatsApp, Messages, Photos)
  const W = 1080;
  const outerPad = 36;
  const cardX = outerPad;
  const cardY = outerPad;
  const cardW = W - outerPad * 2;
  const innerPad = 36;

  const headerH = 104;
  const weekdayH = 44;
  const cellH = 82;
  const gridH = numRows * cellH;
  const summaryGap = summaryRows > 0 ? 22 : 0;
  const summaryHeaderH = summaryRows > 0 ? 24 : 0;
  const summaryRowH = 44;
  const summaryH = summaryRows > 0 ? summaryGap + summaryHeaderH + summaryRows * summaryRowH : 0;
  const footerH = 48;

  const cardH = innerPad * 2 + headerH + weekdayH + gridH + summaryH + footerH;
  const H = cardH + outerPad * 2;

  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Canvas 2D context is unavailable in this browser.');
  }

  // Outer canvas background
  ctx.fillStyle = isDark ? '#0b1018' : '#f1f5f9';
  ctx.fillRect(0, 0, W, H);

  // Card surface + subtle shadow
  ctx.save();
  ctx.shadowColor = isDark ? 'rgba(0,0,0,0.45)' : 'rgba(15,23,42,0.12)';
  ctx.shadowBlur = 24;
  ctx.shadowOffsetY = 8;
  drawRoundedRect(ctx, cardX, cardY, cardW, cardH, 28);
  ctx.fillStyle = isDark ? '#18202c' : '#ffffff';
  ctx.fill();
  ctx.restore();

  // Outer card border
  drawRoundedRect(ctx, cardX, cardY, cardW, cardH, 28);
  ctx.lineWidth = isRetro ? 4 : 3;
  ctx.strokeStyle = isRetro ? '#0f172a' : isDark ? '#475569' : '#94a3b8';
  ctx.stroke();

  const contentX = cardX + innerPad;
  const contentW = cardW - innerPad * 2;
  let curY = cardY + innerPad;

  // --- HEADER ---
  const isHa =
    member.name.trim().startsWith('HA') ||
    member.name.trim().startsWith('(HA)') ||
    member.name.trim().startsWith('MSA') ||
    member.name.trim().startsWith('(MSA)') ||
    Boolean(member.isHa);

  const badgeText = (rosterTitle || 'DUTY').toUpperCase();
  ctx.font = '800 22px ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace';
  const badgeTextW = ctx.measureText(badgeText).width;
  const badgePadX = 18;
  const badgeW = Math.min(260, badgeTextW + badgePadX * 2);
  const badgeH = 44;
  const badgeX = contentX + contentW - badgeW;
  const badgeY = curY + 12;

  // Ward badge
  drawRoundedRect(ctx, badgeX, badgeY, badgeW, badgeH, 10);
  ctx.fillStyle = isDark ? '#0f172a' : '#f1f5f9';
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = isDark ? '#475569' : '#cbd5e1';
  ctx.stroke();
  ctx.fillStyle = isDark ? '#cbd5e1' : '#334155';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(fitText(ctx, badgeText, badgeW - 16), badgeX + badgeW / 2, badgeY + badgeH / 2 + 1);

  // Staff name
  const nameMaxW = contentW - badgeW - 24;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.font = '900 34px system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
  ctx.fillStyle = isHa
    ? isDark
      ? '#6ee7b7'
      : '#065f46'
    : isDark
    ? '#f8fafc'
    : '#0f172a';
  ctx.fillText(fitText(ctx, (member.name || 'Staff Member').toUpperCase(), nameMaxW), contentX, curY + 6);

  // Subtitle: Role · Month Year
  const roleLabel = member.jobTitle
    ? member.jobTitle
    : isHa
    ? 'MSA Staff'
    : member.isSenior
    ? 'Senior'
    : 'Junior';
  const subtitle = `${roleLabel.toUpperCase()}  ·  ${config.month.toUpperCase()} ${config.year}`;
  ctx.font = '700 18px system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
  ctx.fillStyle = isDark ? '#94a3b8' : '#64748b';
  ctx.fillText(fitText(ctx, subtitle, nameMaxW), contentX, curY + 52);

  // Header divider
  curY += headerH - 12;
  ctx.beginPath();
  ctx.moveTo(contentX, curY);
  ctx.lineTo(contentX + contentW, curY);
  ctx.lineWidth = 2;
  ctx.strokeStyle = isRetro ? '#94a3b8' : isDark ? '#334155' : '#cbd5e1';
  ctx.stroke();
  curY += 12;

  // --- WEEKDAYS ROW ---
  const weekdays = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];
  const colW = contentW / 7;
  ctx.font = '800 18px system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  weekdays.forEach((wd, idx) => {
    const isFriSat = idx === 5 || idx === 6;
    ctx.fillStyle = isFriSat
      ? isDark
        ? '#fbbf24'
        : '#b45309'
      : isDark
      ? '#cbd5e1'
      : '#475569';
    ctx.fillText(wd, contentX + idx * colW + colW / 2, curY + weekdayH / 2);
  });
  curY += weekdayH;

  // --- 7-COLUMN CALENDAR GRID ---
  const gridX = contentX;
  const gridY = curY;

  ctx.save();
  drawRoundedRect(ctx, gridX, gridY, contentW, gridH, 14);
  ctx.clip();

  const innerBorderColor = isRetro ? '#94a3b8' : isDark ? '#475569' : '#cbd5e1';

  gridCells.forEach((cell, idx) => {
    const col = idx % 7;
    const row = Math.floor(idx / 7);
    const cx = gridX + col * colW;
    const cy = gridY + row * cellH;
    const isWeekend = col === 5 || col === 6;
    const isHoliday = Boolean(cell.dateStr && config.holidays?.includes(cell.dateStr));

    if (cell.isPadding || !cell.dateStr) {
      ctx.fillStyle = isRetro ? '#ffffff' : isDark ? '#151b24' : '#f8fafc';
      ctx.fillRect(cx, cy, colW, cellH);
    } else {
      const shiftCode = shiftByDate.get(cell.dateStr);
      let bg = isDark ? '#18202c' : '#ffffff';
      let shiftColor = isDark ? '#f8fafc' : '#0f172a';
      let dayColor = isDark ? '#94a3b8' : '#64748b';
      let dashedColor: string | undefined;

      if (isRetro) {
        if (shiftCode === ShiftType.Off || shiftCode === ShiftType.RequestedOff) {
          bg = '#f1f5f9';
        } else if (isHoliday) {
          bg = '#fff1f2';
        } else if (isWeekend) {
          bg = '#fffbeb';
        }
      } else if (shiftCode && shiftCode !== ShiftType.None) {
        const pal = paletteMap[shiftCode];
        if (pal) {
          bg = pal.bg;
          shiftColor = pal.text;
          dashedColor = pal.dashed;
        }
      } else {
        if (isHoliday) {
          bg = isDark ? '#2c1c24' : '#fff1f2';
          dayColor = '#be123c';
        } else if (isWeekend) {
          bg = isDark ? '#27231c' : '#fffbeb';
          dayColor = '#b45309';
        }
      }

      ctx.fillStyle = bg;
      ctx.fillRect(cx, cy, colW, cellH);

      // Subtle top accent bar for holiday / weekend
      if (isHoliday) {
        ctx.fillStyle = isDark ? '#fb7185' : '#f43f5e';
        ctx.fillRect(cx, cy, colW, 4);
      } else if (isWeekend && !isRetro) {
        ctx.fillStyle = isDark ? 'rgba(251,191,36,0.45)' : 'rgba(245,158,11,0.35)';
        ctx.fillRect(cx, cy, colW, 3);
      }

      // Dashed inner outline for on-call shifts in theme mode
      if (dashedColor) {
        ctx.save();
        ctx.setLineDash([6, 4]);
        ctx.lineWidth = 2;
        ctx.strokeStyle = dashedColor;
        ctx.strokeRect(cx + 5, cy + 5, colW - 10, cellH - 10);
        ctx.restore();
      }

      // Day number (top-left)
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      ctx.font = '700 18px system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
      ctx.fillStyle = dayColor;
      ctx.fillText(String(cell.dayNum), cx + 10, cy + 8);

      // Shift code (prominent right/center-bottom)
      if (shiftCode && shiftCode !== ShiftType.None) {
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.font =
          shiftCode.length > 2
            ? '900 26px ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace'
            : '900 32px ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace';
        ctx.fillStyle = shiftColor;
        ctx.fillText(shiftCode, cx + colW / 2 + 6, cy + cellH / 2 + 9);
      }
    }

    // Inner cell borders
    ctx.strokeStyle = innerBorderColor;
    ctx.lineWidth = 1.5;
    if (col < 6) {
      ctx.beginPath();
      ctx.moveTo(cx + colW, cy);
      ctx.lineTo(cx + colW, cy + cellH);
      ctx.stroke();
    }
    if (row < numRows - 1) {
      ctx.beginPath();
      ctx.moveTo(cx, cy + cellH);
      ctx.lineTo(cx + colW, cy + cellH);
      ctx.stroke();
    }
  });

  ctx.restore();

  // Crisp outer border around the calendar grid
  drawRoundedRect(ctx, gridX, gridY, contentW, gridH, 14);
  ctx.lineWidth = 3;
  ctx.strokeStyle = isRetro ? '#0f172a' : isDark ? '#94a3b8' : '#475569';
  ctx.stroke();

  curY += gridH;

  // --- ACTIVE SHIFT CODES SUMMARY (only codes in this staff duty calendar) ---
  if (activeSummaryCodes.length > 0) {
    curY += summaryGap;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.font = '800 14px system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
    ctx.fillStyle = isDark ? '#94a3b8' : '#64748b';
    ctx.fillText(`MONTHLY DUTY SUMMARY (${config.month.toUpperCase()})`, contentX, curY);
    curY += summaryHeaderH;

    const gapX = 12;
    const cols = 4;
    const chipW = (contentW - gapX * (cols - 1)) / cols;
    const chipH = 36;

    activeSummaryCodes.forEach((code, idx) => {
      const col = idx % cols;
      const row = Math.floor(idx / cols);
      const sx = contentX + col * (chipW + gapX);
      const sy = curY + row * summaryRowH;
      const pal = paletteMap[code] || { bg: '#f8fafc', text: '#0f172a' };
      const label = SHIFT_DETAILS[code]?.label || code;
      const count = codeCounts.get(code) || 0;

      // Summary tile
      drawRoundedRect(ctx, sx, sy, chipW, chipH, 9);
      ctx.fillStyle = isDark ? '#11161f' : '#f8fafc';
      ctx.fill();
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = isDark ? '#334155' : '#e2e8f0';
      ctx.stroke();

      // Code pill inside tile
      drawRoundedRect(ctx, sx + 6, sy + 6, 42, chipH - 12, 6);
      ctx.fillStyle = isRetro ? '#ffffff' : pal.bg;
      ctx.fill();
      ctx.lineWidth = 1;
      ctx.strokeStyle = isDark ? '#475569' : '#cbd5e1';
      ctx.stroke();

      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = '900 14px ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace';
      ctx.fillStyle = isRetro ? '#0f172a' : pal.text;
      ctx.fillText(code, sx + 6 + 21, sy + chipH / 2 + 0.5);

      // Label
      ctx.textAlign = 'left';
      ctx.font = '700 14px system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
      ctx.fillStyle = isDark ? '#cbd5e1' : '#334155';
      ctx.fillText(fitText(ctx, label, chipW - 92), sx + 56, sy + chipH / 2 + 0.5);

      // Count (right-aligned)
      ctx.textAlign = 'right';
      ctx.font = '900 17px system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
      ctx.fillStyle = isDark ? '#f8fafc' : '#0f172a';
      ctx.fillText(String(count), sx + chipW - 10, sy + chipH / 2 + 0.5);
    });

    curY += summaryRows * summaryRowH;
  }

  // --- FOOTER ---
  const footerLineY = curY + 12;
  ctx.beginPath();
  ctx.moveTo(contentX, footerLineY);
  ctx.lineTo(contentX + contentW, footerLineY);
  ctx.lineWidth = 2;
  ctx.strokeStyle = isRetro ? '#94a3b8' : isDark ? '#334155' : '#cbd5e1';
  ctx.stroke();

  const shortMonth = (MONTHS.includes(config.month) ? config.month : 'Month').slice(0, 3).toUpperCase();
  ctx.font = '800 15px system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
  ctx.fillStyle = isDark ? '#94a3b8' : '#64748b';
  ctx.textBaseline = 'middle';

  ctx.textAlign = 'left';
  ctx.fillText(fitText(ctx, (footerText || 'Duty Schedule').toUpperCase(), contentW * 0.55), contentX, footerLineY + 22);

  ctx.textAlign = 'right';
  ctx.fillText(`VALID FOR ${shortMonth} ${config.year}`, contentX + contentW, footerLineY + 22);

  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(blob => {
      if (blob) {
        resolve(blob);
      } else {
        reject(new Error('Failed to generate duty card PNG image.'));
      }
    }, 'image/png');
  });
}

export async function shareDutyCardAsImage(options: ShareDutyCardOptions): Promise<ShareDutyCardResult> {
  try {
    const blob = await renderDutyCardToPngBlob(options);
    const safeName = (options.member.name || 'staff')
      .replace(/[^a-z0-9]+/gi, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 40) || 'staff';
    const fileName = `duty_card_${safeName}_${options.config.month}_${options.config.year}.png`;
    const file = new File([blob], fileName, { type: 'image/png' });
    const shareTitle = `${options.member.name} — Duty Card (${options.config.month} ${options.config.year})`;
    const shareText = `Duty Card for ${options.member.name} · ${options.config.month} ${options.config.year} (${options.rosterTitle || 'Ward'})`;

    // 1. Prefer native Web Share API with PNG file (iOS Safari, Android Chrome, macOS Safari)
    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      const canShareFiles =
        typeof navigator.canShare === 'function' ? navigator.canShare({ files: [file] }) : false;
      if (canShareFiles) {
        try {
          await navigator.share({
            title: shareTitle,
            text: shareText,
            files: [file]
          });
          return {
            status: 'shared',
            message: 'Duty card picture shared!'
          };
        } catch (err: any) {
          if (err?.name === 'AbortError') {
            return { status: 'cancelled' };
          }
          // Fall through cleanly to download + clipboard when share is blocked (e.g. iframe preview)
        }
      }
    }

    // 2. Fallback: download crisp PNG picture + attempt clipboard image copy for instant paste into WhatsApp/Email
    let copiedToClipboard = false;
    if (
      typeof navigator !== 'undefined' &&
      navigator.clipboard &&
      typeof navigator.clipboard.write === 'function' &&
      typeof ClipboardItem !== 'undefined'
    ) {
      try {
        await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
        copiedToClipboard = true;
      } catch {
        // Clipboard image write is optional; download still succeeds
      }
    }

    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', fileName);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    window.setTimeout(() => URL.revokeObjectURL(url), 1500);

    return {
      status: 'downloaded',
      copiedToClipboard,
      message: copiedToClipboard
        ? 'Picture saved & copied to clipboard — ready to share!'
        : 'Duty card picture saved — ready to share!'
    };
  } catch (err: any) {
    return {
      status: 'error',
      message: err?.message || 'Unable to generate duty card picture.'
    };
  }
}
