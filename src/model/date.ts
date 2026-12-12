const DAY_MS = 86400000;
const WEEKDAYS = ["周日", "周一", "周二", "周三", "周四", "周五", "周六"];

export function parseISODate(value: string | undefined | null): Date | null {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(year, month - 1, day);
  if (
    date.getFullYear() !== year ||
    date.getMonth() !== month - 1 ||
    date.getDate() !== day
  ) {
    return null;
  }
  return date;
}

export function toISODate(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function todayISO(): string {
  return toISODate(new Date());
}

export function addDays(iso: string, days: number): string {
  const date = parseISODate(iso);
  if (!date) return iso;
  date.setDate(date.getDate() + days);
  return toISODate(date);
}

export function endFromDuration(start: string, durationDays: number): string {
  return addDays(start, Math.max(1, Math.trunc(durationDays)) - 1);
}

export function endFromWorkingDays(start: string, workingDays: number): string {
  const date = parseISODate(start);
  if (!date) return start;
  let remaining = Math.max(0, Math.trunc(workingDays));
  while (remaining > 0) {
    const weekday = date.getDay();
    if (weekday !== 0 && weekday !== 6) remaining -= 1;
    if (remaining > 0) date.setDate(date.getDate() + 1);
  }
  return toISODate(date);
}

export function daysInclusive(start: string, end: string): number {
  const startDate = parseISODate(start);
  const endDate = parseISODate(end);
  if (!startDate || !endDate) return 0;
  return Math.round((utcDay(endDate) - utcDay(startDate)) / DAY_MS) + 1;
}

export function dayIndex(iso: string): number {
  const date = parseISODate(iso);
  return date ? utcDay(date) / DAY_MS : Number.NaN;
}

export function isWeekend(iso: string): boolean {
  const date = parseISODate(iso);
  if (!date) return false;
  const weekday = date.getDay();
  return weekday === 0 || weekday === 6;
}

export function workingDaysInclusive(start: string, end: string): number {
  const startIndex = dayIndex(start);
  const endIndex = dayIndex(end);
  if (!Number.isFinite(startIndex) || !Number.isFinite(endIndex) || endIndex < startIndex) {
    return 0;
  }
  let count = 0;
  for (let index = startIndex; index <= endIndex; index += 1) {
    const date = new Date(index * DAY_MS);
    const weekday = date.getUTCDay();
    if (weekday !== 0 && weekday !== 6) count += 1;
  }
  return count;
}

export function formatDate(iso: string | undefined): string {
  const date = parseISODate(iso);
  if (!date) return "未设置";
  return new Intl.DateTimeFormat("zh-CN", {
    month: "short",
    day: "numeric"
  }).format(date);
}

export function formatDateLong(iso: string | undefined): string {
  const date = parseISODate(iso);
  if (!date) return "未设置";
  return `${iso} ${WEEKDAYS[date.getDay()]}`;
}

export function formatRange(start: string | undefined, end: string | undefined): string {
  if (!start && !end) return "未设置";
  if (start && !end) return `${formatDate(start)} 起`;
  if (!start && end) return `至 ${formatDate(end)}`;
  return `${formatDate(start)} – ${formatDate(end)}`;
}

export function formatDateInput(iso: string | undefined): string {
  return parseISODate(iso) ? String(iso) : "";
}

function utcDay(date: Date): number {
  return Date.UTC(date.getFullYear(), date.getMonth(), date.getDate());
}
