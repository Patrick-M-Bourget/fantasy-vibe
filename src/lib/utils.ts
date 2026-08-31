import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

/** Locale-aware date+time formatting, shared everywhere an ISO timestamp becomes user-facing text (Config's data-freshness lines, live draft session names) -- one format, not independently-formatted copies that could drift. Falls back to the raw string for an unparseable timestamp rather than showing "Invalid Date". */
export function formatTimestamp(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString();
}
