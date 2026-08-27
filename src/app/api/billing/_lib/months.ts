/** Shared date + rounding helpers for the billing aggregation routes. */

/** First instant of the current calendar month. */
export function startOfCurrentMonth(now: Date = new Date()): Date {
  return new Date(now.getFullYear(), now.getMonth(), 1);
}

/** First instant of the month `monthsBack` months before the current one. */
export function monthStartAgo(monthsBack: number, now: Date = new Date()): Date {
  return new Date(now.getFullYear(), now.getMonth() - monthsBack, 1);
}

/** Round to cents to avoid floating-point noise in JSON responses. */
export function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

/** Percentage change from `previous` to `current` (null when undefined). */
export function deltaPercent(
  current: number,
  previous: number
): number | null {
  if (previous === 0) return null;
  return round2(((current - previous) / previous) * 100);
}

/** YYYY-MM key for a Date. */
export function monthKey(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}

/** Short human label ("Mar", "Apr") for a YYYY-MM key. */
export function monthLabel(key: string): string {
  const [y, m] = key.split("-").map(Number);
  return new Date(y, (m ?? 1) - 1, 1).toLocaleDateString("en-US", {
    month: "short",
  });
}
