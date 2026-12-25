/**
 * Utilidades de fecha 100 % en zona horaria local.
 * Nunca se usa new Date("YYYY-MM-DD") para evitar desfases UTC.
 */

export const MONTHS_SHORT_ES = [
  'ene',
  'feb',
  'mar',
  'abr',
  'may',
  'jun',
  'jul',
  'ago',
  'sep',
  'oct',
  'nov',
  'dic',
];

export const MONTHS_LONG_ES = [
  'enero',
  'febrero',
  'marzo',
  'abril',
  'mayo',
  'junio',
  'julio',
  'agosto',
  'septiembre',
  'octubre',
  'noviembre',
  'diciembre',
];

export const WEEKDAYS_SHORT_ES = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'];

export const WEEKDAYS_LONG_ES = [
  'domingo',
  'lunes',
  'martes',
  'miércoles',
  'jueves',
  'viernes',
  'sábado',
];

export function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

export function toDateStr(date: Date): string {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

export function buildValidDateStr(
  year: number,
  monthIndex: number,
  day: number
): string | null {
  if (
    !Number.isInteger(year) ||
    !Number.isInteger(monthIndex) ||
    !Number.isInteger(day) ||
    monthIndex < 0 ||
    monthIndex > 11 ||
    day < 1 ||
    day > 31
  ) {
    return null;
  }
  const d = new Date(year, monthIndex, day, 0, 0, 0, 0);
  if (d.getFullYear() !== year || d.getMonth() !== monthIndex || d.getDate() !== day) {
    return null;
  }
  return toDateStr(d);
}

export function parseLocalDate(dateStr: string): Date {
  const parts = dateStr.split('-').map(Number);
  const y = parts[0] || 2026;
  const m = parts[1] || 1;
  const d = parts[2] || 1;
  return new Date(y, m - 1, d, 0, 0, 0, 0);
}

export function getTodayStr(now: Date = new Date()): string {
  return toDateStr(now);
}

/**
 * Convierte un timestamp ISO a YYYY-MM-DD en la zona horaria local del dispositivo.
 */
export function toLocalDateFromIso(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return getTodayStr();
  return toDateStr(d);
}

export function addDays(dateStr: string, days: number): string {
  const d = parseLocalDate(dateStr);
  d.setDate(d.getDate() + days);
  return toDateStr(d);
}

export function addMonths(dateStr: string, months: number): string {
  const d = parseLocalDate(dateStr);
  const originalDay = d.getDate();
  d.setDate(1);
  d.setMonth(d.getMonth() + months);
  const lastDay = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
  d.setDate(Math.min(originalDay, lastDay));
  return toDateStr(d);
}

export function diffCalendarDays(fromStr: string, toStr: string): number {
  const a = parseLocalDate(fromStr);
  const b = parseLocalDate(toStr);
  const utcA = Date.UTC(a.getFullYear(), a.getMonth(), a.getDate());
  const utcB = Date.UTC(b.getFullYear(), b.getMonth(), b.getDate());
  return Math.round((utcB - utcA) / 86_400_000);
}

export function getDayOfWeek(dateStr: string): number {
  return parseLocalDate(dateStr).getDay();
}

export function startOfWeekMonday(dateStr: string): string {
  const d = parseLocalDate(dateStr);
  const day = d.getDay();
  const offset = day === 0 ? -6 : 1 - day;
  d.setDate(d.getDate() + offset);
  return toDateStr(d);
}

export function getWeekDates(dateStr: string): string[] {
  const monday = startOfWeekMonday(dateStr);
  return Array.from({ length: 7 }, (_, i) => addDays(monday, i));
}

export function getMonthGridDates(year: number, monthIndex: number): string[] {
  const firstOfMonth = new Date(year, monthIndex, 1);
  const firstStr = toDateStr(firstOfMonth);
  const gridStart = startOfWeekMonday(firstStr);
  const lastOfMonth = new Date(year, monthIndex + 1, 0);
  const totalDays = diffCalendarDays(gridStart, toDateStr(lastOfMonth)) + 1;
  const rows = Math.max(5, Math.ceil(totalDays / 7));
  return Array.from({ length: rows * 7 }, (_, i) => addDays(gridStart, i));
}

export function formatShortDateES(dateStr: string, includeYear = false): string {
  const d = parseLocalDate(dateStr);
  const base = `${d.getDate()} ${MONTHS_SHORT_ES[d.getMonth()]}`;
  return includeYear ? `${base} ${d.getFullYear()}` : base;
}

export function formatLongDateES(dateStr: string): string {
  const d = parseLocalDate(dateStr);
  const wd = WEEKDAYS_LONG_ES[d.getDay()];
  const capWd = wd.charAt(0).toUpperCase() + wd.slice(1);
  return `${capWd}, ${d.getDate()} de ${MONTHS_LONG_ES[d.getMonth()]}`;
}

export function formatMonthYearES(year: number, monthIndex: number): string {
  const m = MONTHS_LONG_ES[monthIndex];
  return `${m.charAt(0).toUpperCase() + m.slice(1)} ${year}`;
}

export function formatRelativeDate(
  dateStr: string,
  dueTime: string | null = null,
  now: Date = new Date()
): string {
  const today = getTodayStr(now);
  const diff = diffCalendarDays(today, dateStr);
  let label: string;

  if (diff === 0) label = 'Hoy';
  else if (diff === 1) label = 'Mañana';
  else if (diff === -1) label = 'Ayer';
  else if (diff > 1 && diff < 7) {
    const wd = WEEKDAYS_LONG_ES[parseLocalDate(dateStr).getDay()];
    label = wd.charAt(0).toUpperCase() + wd.slice(1);
  } else {
    const sameYear = parseLocalDate(dateStr).getFullYear() === now.getFullYear();
    label = formatShortDateES(dateStr, !sameYear);
  }

  return dueTime ? `${label} ${dueTime}` : label;
}

export function isOverdue(
  dueDate: string | null,
  dueTime: string | null,
  now: Date = new Date()
): boolean {
  if (!dueDate) return false;
  const today = getTodayStr(now);
  const diff = diffCalendarDays(today, dueDate);
  if (diff < 0) return true;
  if (diff > 0) return false;
  if (!dueTime) return false;
  const [hh, mm] = dueTime.split(':').map(Number);
  const nowMinutes = now.getHours() * 60 + now.getMinutes();
  return hh * 60 + mm < nowMinutes;
}

/**
 * Evalúa si un recordatorio (fecha y hora locales) ya venció respecto a `now`.
 */
export function isReminderDue(
  dateStr: string,
  timeStr: string,
  now: Date = new Date()
): boolean {
  const d = parseLocalDate(dateStr);
  const [hh, mm] = timeStr.split(':').map(Number);
  d.setHours(hh || 0, mm || 0, 0, 0);
  return d.getTime() <= now.getTime();
}

export interface DateBadgeMeta {
  label: string;
  color: string;
  tone: 'overdue' | 'today' | 'tomorrow' | 'soon' | 'future';
}

export function getDateBadgeMeta(
  dueDate: string,
  dueTime: string | null = null,
  now: Date = new Date()
): DateBadgeMeta {
  const today = getTodayStr(now);
  const diff = diffCalendarDays(today, dueDate);
  const label = formatRelativeDate(dueDate, dueTime, now);

  if (isOverdue(dueDate, dueTime, now)) {
    return { label, color: 'var(--date-overdue)', tone: 'overdue' };
  }
  if (diff === 0) {
    return { label, color: 'var(--date-today)', tone: 'today' };
  }
  if (diff === 1) {
    return { label, color: 'var(--date-tomorrow)', tone: 'tomorrow' };
  }
  if (diff >= 2 && diff <= 7) {
    return { label, color: 'var(--date-soon)', tone: 'soon' };
  }
  return { label, color: 'var(--date-future)', tone: 'future' };
}

export function getWeekendDate(now: Date = new Date()): string {
  const today = getTodayStr(now);
  const dow = now.getDay();
  const offset = dow === 6 ? 0 : (6 - dow + 7) % 7;
  return addDays(today, offset);
}

export function getNextMondayDate(now: Date = new Date()): string {
  const today = getTodayStr(now);
  const dow = now.getDay();
  const offset = dow === 0 ? 1 : 8 - dow;
  return addDays(today, offset);
}

export function timeToMinutes(timeStr: string): number {
  const [h, m] = timeStr.split(':').map(Number);
  return (h || 0) * 60 + (m || 0);
}

export function minutesToTime(totalMinutes: number): string {
  const clamped = Math.max(0, Math.min(23 * 60 + 59, Math.round(totalMinutes)));
  return `${pad2(Math.floor(clamped / 60))}:${pad2(clamped % 60)}`;
}

export function formatDuration(minutes: number): string {
  if (minutes < 60) return `${minutes}m`;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return m === 0 ? `${h}h` : `${h}h ${m}m`;
}

export function generateId(prefix = 'id'): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;
  }
  const rand = Math.random().toString(36).slice(2, 9);
  return `${prefix}_${Date.now().toString(36)}_${rand}`;
}
