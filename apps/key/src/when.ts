const MONTHS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
] as const;

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

const two = (value: number): string => String(value).padStart(2, "0");

function plural(count: number, unit: string): string {
  return `${count} ${unit}${count === 1 ? "" : "s"}`;
}

export function shortDay(iso: string, zone: "local" | "utc" = "local"): string {
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) return "--";
  const utc = zone === "utc";
  return `${utc ? at.getUTCDate() : at.getDate()} ${MONTHS[utc ? at.getUTCMonth() : at.getMonth()]}`;
}

export function dayOf(iso: string, now: Date = new Date()): string {
  const date = shortDay(iso);
  const at = new Date(iso);
  return Number.isNaN(at.getTime()) || at.getFullYear() === now.getFullYear()
    ? date
    : `${date} ${at.getFullYear()}`;
}

export function whenOf(iso: string, now: Date = new Date()): string {
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) return "--";
  const time = `${two(at.getHours())}:${two(at.getMinutes())}`;
  const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  if (at >= midnight) return `today ${time}`;
  if (at.getTime() >= midnight.getTime() - DAY) return `yesterday ${time}`;
  return dayOf(iso, now);
}

export function agoOf(iso: string, now: Date = new Date()): string {
  const then = Date.parse(iso);
  if (Number.isNaN(then)) return "--";
  const delta = now.getTime() - then;
  if (delta < MINUTE) return "now";
  if (delta < HOUR)
    return `${plural(Math.floor(delta / MINUTE), "minute")} ago`;
  if (delta < DAY) return `${plural(Math.floor(delta / HOUR), "hour")} ago`;
  return `${plural(Math.floor(delta / DAY), "day")} ago`;
}
