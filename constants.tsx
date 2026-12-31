
import React from 'react';
import { 
  Users, 
  Settings, 
  Edit, 
  Sparkles, 
  Calendar as CalendarIcon,
  Trash2,
  Download,
  Upload,
  Plus,
  Save,
  ChevronLeft,
  ChevronRight,
  CheckCircle2,
  Palette,
  Printer,
  ShieldCheck,
  Lock
} from 'lucide-react';
import { ShiftType, ThemeType } from './types';

export const MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December"
];

export const YEARS = [2024, 2025, 2026, 2027];

type ShiftStyle = { label: string; color: string; bg: string };

export const THEME_SHIFT_STYLES: Record<ThemeType, Record<ShiftType, ShiftStyle>> = {
  // Soft Clinical Slate & Cool Sky — calm, executive, crisp in color and grayscale print
  Professional: {
    [ShiftType.Morning]: { label: 'Morning', color: 'text-sky-950', bg: 'bg-sky-50' },
    [ShiftType.Evening]: { label: 'Evening', color: 'text-amber-950', bg: 'bg-amber-100/75' },
    [ShiftType.Night]: { label: 'Night', color: 'text-slate-950', bg: 'bg-slate-200/90' },
    [ShiftType.Off]: { label: 'Off', color: 'text-slate-500', bg: 'bg-white' },
    [ShiftType.Leave]: { label: 'Leave', color: 'text-rose-900', bg: 'bg-rose-100/80' },
    [ShiftType.OtherLeave]: { label: 'Other Leave', color: 'text-violet-900', bg: 'bg-violet-100/75' },
    [ShiftType.PublicHoliday]: { label: 'Holiday', color: 'text-rose-800', bg: 'bg-rose-50' },
    [ShiftType.CompensationLeave]: { label: 'Comp Leave', color: 'text-teal-900', bg: 'bg-teal-100/70' },
    [ShiftType.MorningSpecial]: { label: 'M-Special', color: 'text-sky-900', bg: 'bg-sky-100/75' },
    [ShiftType.MorningOnCall]: { label: 'M-OnCall', color: 'text-sky-900', bg: 'bg-sky-50/70 border border-dashed border-sky-400/80' },
    [ShiftType.EveningOnCall]: { label: 'E-OnCall', color: 'text-amber-900', bg: 'bg-amber-50/80 border border-dashed border-amber-400/80' },
    [ShiftType.NightOnCall]: { label: 'N-OnCall', color: 'text-slate-900', bg: 'bg-slate-100 border border-dashed border-slate-500/80' },
    [ShiftType.RequestedMorning]: { label: 'Req M', color: 'text-sky-950', bg: 'bg-sky-100/85' },
    [ShiftType.RequestedEvening]: { label: 'Req E', color: 'text-amber-950', bg: 'bg-amber-100' },
    [ShiftType.RequestedNight]: { label: 'Req N', color: 'text-slate-950', bg: 'bg-slate-300/75' },
    [ShiftType.RequestedOff]: { label: 'Req Off', color: 'text-slate-700', bg: 'bg-slate-100/80' },
    [ShiftType.None]: { label: 'None', color: 'text-slate-300', bg: 'bg-white' },
  },
  // Soft Botanical Pastel — gentle editorial color coding, easy on eyes & toner-friendly
  Colorful: {
    [ShiftType.Morning]: { label: 'Morning', color: 'text-emerald-950', bg: 'bg-emerald-50' },
    [ShiftType.Evening]: { label: 'Evening', color: 'text-orange-950', bg: 'bg-orange-100/75' },
    [ShiftType.Night]: { label: 'Night', color: 'text-indigo-950', bg: 'bg-indigo-100/90' },
    [ShiftType.Off]: { label: 'Off', color: 'text-slate-500', bg: 'bg-white' },
    [ShiftType.Leave]: { label: 'Leave', color: 'text-rose-900', bg: 'bg-rose-100/85' },
    [ShiftType.OtherLeave]: { label: 'Other Leave', color: 'text-purple-900', bg: 'bg-purple-100/80' },
    [ShiftType.PublicHoliday]: { label: 'Holiday', color: 'text-rose-800', bg: 'bg-rose-50' },
    [ShiftType.CompensationLeave]: { label: 'Comp Leave', color: 'text-teal-900', bg: 'bg-teal-100/80' },
    [ShiftType.MorningSpecial]: { label: 'M-Special', color: 'text-emerald-900', bg: 'bg-emerald-100/75' },
    [ShiftType.MorningOnCall]: { label: 'M-OnCall', color: 'text-emerald-900', bg: 'bg-emerald-50/70 border border-dashed border-emerald-400/80' },
    [ShiftType.EveningOnCall]: { label: 'E-OnCall', color: 'text-orange-900', bg: 'bg-orange-50/80 border border-dashed border-orange-400/80' },
    [ShiftType.NightOnCall]: { label: 'N-OnCall', color: 'text-indigo-900', bg: 'bg-indigo-50 border border-dashed border-indigo-400/80' },
    [ShiftType.RequestedMorning]: { label: 'Req M', color: 'text-emerald-950', bg: 'bg-emerald-100/85' },
    [ShiftType.RequestedEvening]: { label: 'Req E', color: 'text-orange-950', bg: 'bg-orange-100' },
    [ShiftType.RequestedNight]: { label: 'Req N', color: 'text-indigo-950', bg: 'bg-indigo-200/75' },
    [ShiftType.RequestedOff]: { label: 'Req Off', color: 'text-slate-700', bg: 'bg-slate-100/80' },
    [ShiftType.None]: { label: 'None', color: 'text-slate-300', bg: 'bg-white' },
  },
  // Soft Modern Mist & Periwinkle — refined low-saturation tones, zero harsh gradients
  Attractive: {
    [ShiftType.Morning]: { label: 'Morning', color: 'text-cyan-950', bg: 'bg-cyan-50/90' },
    [ShiftType.Evening]: { label: 'Evening', color: 'text-violet-950', bg: 'bg-violet-100/70' },
    [ShiftType.Night]: { label: 'Night', color: 'text-slate-950', bg: 'bg-slate-200/85' },
    [ShiftType.Off]: { label: 'Off', color: 'text-slate-500', bg: 'bg-white' },
    [ShiftType.Leave]: { label: 'Leave', color: 'text-rose-900', bg: 'bg-rose-100/80' },
    [ShiftType.OtherLeave]: { label: 'Other Leave', color: 'text-fuchsia-900', bg: 'bg-fuchsia-100/65' },
    [ShiftType.PublicHoliday]: { label: 'Holiday', color: 'text-rose-800', bg: 'bg-rose-50' },
    [ShiftType.CompensationLeave]: { label: 'Comp Leave', color: 'text-amber-900', bg: 'bg-amber-100/70' },
    [ShiftType.MorningSpecial]: { label: 'M-Special', color: 'text-cyan-900', bg: 'bg-cyan-100/70' },
    [ShiftType.MorningOnCall]: { label: 'M-OnCall', color: 'text-cyan-900', bg: 'bg-cyan-50/60 border border-dashed border-cyan-400/80' },
    [ShiftType.EveningOnCall]: { label: 'E-OnCall', color: 'text-violet-900', bg: 'bg-violet-50/80 border border-dashed border-violet-400/80' },
    [ShiftType.NightOnCall]: { label: 'N-OnCall', color: 'text-slate-900', bg: 'bg-slate-100 border border-dashed border-slate-500/80' },
    [ShiftType.RequestedMorning]: { label: 'Req M', color: 'text-cyan-950', bg: 'bg-cyan-100/85' },
    [ShiftType.RequestedEvening]: { label: 'Req E', color: 'text-violet-950', bg: 'bg-violet-100' },
    [ShiftType.RequestedNight]: { label: 'Req N', color: 'text-slate-950', bg: 'bg-slate-300/70' },
    [ShiftType.RequestedOff]: { label: 'Req Off', color: 'text-slate-700', bg: 'bg-slate-100/80' },
    [ShiftType.None]: { label: 'None', color: 'text-slate-300', bg: 'bg-white' },
  },
  // Warm Linen & Daylight Stone — gentle warm neutral palette for bright clinical stations
  Day: {
    [ShiftType.Morning]: { label: 'Morning', color: 'text-stone-900', bg: 'bg-amber-50' },
    [ShiftType.Evening]: { label: 'Evening', color: 'text-orange-950', bg: 'bg-orange-100/75' },
    [ShiftType.Night]: { label: 'Night', color: 'text-slate-950', bg: 'bg-stone-200/90' },
    [ShiftType.Off]: { label: 'Off', color: 'text-stone-500', bg: 'bg-white' },
    [ShiftType.Leave]: { label: 'Leave', color: 'text-rose-900', bg: 'bg-rose-100/80' },
    [ShiftType.OtherLeave]: { label: 'Other Leave', color: 'text-purple-900', bg: 'bg-purple-100/70' },
    [ShiftType.PublicHoliday]: { label: 'Holiday', color: 'text-rose-800', bg: 'bg-rose-50' },
    [ShiftType.CompensationLeave]: { label: 'Comp Leave', color: 'text-teal-900', bg: 'bg-teal-100/70' },
    [ShiftType.MorningSpecial]: { label: 'M-Special', color: 'text-amber-950', bg: 'bg-amber-100/75' },
    [ShiftType.MorningOnCall]: { label: 'M-OnCall', color: 'text-amber-900', bg: 'bg-amber-50/70 border border-dashed border-amber-400/80' },
    [ShiftType.EveningOnCall]: { label: 'E-OnCall', color: 'text-orange-900', bg: 'bg-orange-50/80 border border-dashed border-orange-400/80' },
    [ShiftType.NightOnCall]: { label: 'N-OnCall', color: 'text-stone-900', bg: 'bg-stone-100 border border-dashed border-stone-500/80' },
    [ShiftType.RequestedMorning]: { label: 'Req M', color: 'text-stone-950', bg: 'bg-amber-100/85' },
    [ShiftType.RequestedEvening]: { label: 'Req E', color: 'text-orange-950', bg: 'bg-orange-100' },
    [ShiftType.RequestedNight]: { label: 'Req N', color: 'text-stone-950', bg: 'bg-stone-300/75' },
    [ShiftType.RequestedOff]: { label: 'Req Off', color: 'text-stone-700', bg: 'bg-stone-100/80' },
    [ShiftType.None]: { label: 'None', color: 'text-stone-300', bg: 'bg-white' },
  },
  // Soft Midnight Slate — low-glare dark mode on screen, automatically converts to clean ink-friendly print
  Night: {
    [ShiftType.Morning]: { label: 'Morning', color: 'text-sky-200', bg: 'bg-[#1b2738]' },
    [ShiftType.Evening]: { label: 'Evening', color: 'text-amber-200', bg: 'bg-[#2a241d]' },
    [ShiftType.Night]: { label: 'Night', color: 'text-indigo-100', bg: 'bg-[#252942]' },
    [ShiftType.Off]: { label: 'Off', color: 'text-slate-400', bg: 'bg-[#151b24]' },
    [ShiftType.Leave]: { label: 'Leave', color: 'text-rose-200', bg: 'bg-[#301e26]' },
    [ShiftType.OtherLeave]: { label: 'Other Leave', color: 'text-violet-200', bg: 'bg-[#272038]' },
    [ShiftType.PublicHoliday]: { label: 'Holiday', color: 'text-rose-200', bg: 'bg-[#2a1b22]' },
    [ShiftType.CompensationLeave]: { label: 'Comp Leave', color: 'text-teal-200', bg: 'bg-[#192b2c]' },
    [ShiftType.MorningSpecial]: { label: 'M-Special', color: 'text-sky-100', bg: 'bg-[#1f3045]' },
    [ShiftType.MorningOnCall]: { label: 'M-OnCall', color: 'text-sky-200', bg: 'bg-[#182230] border border-dashed border-sky-400/40' },
    [ShiftType.EveningOnCall]: { label: 'E-OnCall', color: 'text-amber-200', bg: 'bg-[#241f18] border border-dashed border-amber-400/40' },
    [ShiftType.NightOnCall]: { label: 'N-OnCall', color: 'text-indigo-200', bg: 'bg-[#202338] border border-dashed border-indigo-400/40' },
    [ShiftType.RequestedMorning]: { label: 'Req M', color: 'text-sky-100', bg: 'bg-[#213247]' },
    [ShiftType.RequestedEvening]: { label: 'Req E', color: 'text-amber-100', bg: 'bg-[#332b21]' },
    [ShiftType.RequestedNight]: { label: 'Req N', color: 'text-indigo-100', bg: 'bg-[#2e3352]' },
    [ShiftType.RequestedOff]: { label: 'Req Off', color: 'text-slate-300', bg: 'bg-[#1e2633]' },
    [ShiftType.None]: { label: 'None', color: 'text-slate-600', bg: 'bg-[#121720]' },
  }
};

// Fallback for parts of the app that still use old logic or as a default
export const SHIFT_DETAILS = THEME_SHIFT_STYLES.Professional;

// Ordered list of all shift codes displayed in the Monthly Duty Summary
export const ALL_SUMMARY_SHIFT_CODES: ShiftType[] = [
  ShiftType.Morning,
  ShiftType.Evening,
  ShiftType.Night,
  ShiftType.Off,
  ShiftType.Leave,
  ShiftType.OtherLeave,
  ShiftType.PublicHoliday,
  ShiftType.CompensationLeave,
  ShiftType.MorningSpecial,
  ShiftType.MorningOnCall,
  ShiftType.EveningOnCall,
  ShiftType.NightOnCall,
  ShiftType.RequestedMorning,
  ShiftType.RequestedEvening,
  ShiftType.RequestedNight,
  ShiftType.RequestedOff
];

export const ICONS = {
  Users,
  Settings,
  Edit,
  Sparkles,
  CalendarIcon,
  Trash2,
  Download,
  Upload,
  Plus,
  Save,
  ChevronLeft,
  ChevronRight,
  CheckCircle2,
  Palette,
  Printer,
  ShieldCheck,
  Lock
};
