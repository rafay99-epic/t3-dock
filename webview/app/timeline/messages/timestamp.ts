// T3 web's message timestamps (apps/web/src/timestampFormat.ts) with its default "locale" format and
// English strings: formatDayAwareTimestamp for the row, formatChatTimestampTooltip for the hover title.

const timeFormatter = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" });
const numericDate = new Intl.DateTimeFormat(undefined, { month: "numeric", day: "numeric" });
const numericDateWithYear = new Intl.DateTimeFormat(undefined, { month: "numeric", day: "numeric", year: "numeric" });
const monthName = new Intl.DateTimeFormat("en-US", { month: "long" });

function parse(isoDate: string): Date | null {
  const date = new Date(isoDate);
  return Number.isNaN(date.getTime()) ? null : date;
}

/** Days since the epoch in local time, so differences are whole days across DST shifts. */
function dayIndex(date: Date): number {
  return Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / 86_400_000;
}

/** "5:14 PM" today, "yesterday at 5:14 PM", else "11/24 5:14 PM" (year added when it differs). */
export function formatDayAwareTimestamp(isoDate: string, nowMs: number = Date.now()): string {
  const date = parse(isoDate);
  if (!date) return "";
  const time = timeFormatter.format(date);
  const now = new Date(nowMs);
  const dayDiff = dayIndex(now) - dayIndex(date);
  if (dayDiff <= 0) return time;
  if (dayDiff === 1) return `yesterday at ${time}`;
  return `${(date.getFullYear() === now.getFullYear() ? numericDate : numericDateWithYear).format(date)} ${time}`;
}

function ordinalSuffix(day: number): string {
  const lastTwo = day % 100;
  if (lastTwo >= 11 && lastTwo <= 13) return "th";
  return ({ 1: "st", 2: "nd", 3: "rd" } as Record<number, string>)[day % 10] ?? "th";
}

/** "5:14 PM, 29th November 2026". */
export function formatChatTimestampTooltip(isoDate: string): string {
  const date = parse(isoDate);
  if (!date) return "";
  const day = date.getDate();
  return `${timeFormatter.format(date)}, ${day}${ordinalSuffix(day)} ${monthName.format(date)} ${date.getFullYear()}`;
}
