export type ClockFn = () => Date;

export const defaultClock: ClockFn = () => new Date();

export function shouldEnforceOpenHours(): boolean {
  return process.env.ENFORCE_OPEN_HOURS !== "false";
}

function parseTimeToMinutes(hhmm: string): number {
  const [hStr, mStr] = hhmm.trim().split(":");
  const h = Number(hStr);
  const m = Number(mStr);
  if (!Number.isFinite(h) || !Number.isFinite(m)) {
    throw new Error(`Invalid time format: ${hhmm}`);
  }
  return h * 60 + m;
}

/**
 * Returns minutes since midnight in Asia/Kolkata (0..1439).
 */
export function getKolkataMinutesOfDay(now: Date): number {
  const formatter = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Kolkata",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
  const parts = formatter.formatToParts(now);
  const hour = Number(parts.find((p) => p.type === "hour")?.value ?? "0") % 24;
  const minute = Number(parts.find((p) => p.type === "minute")?.value ?? "0");
  return hour * 60 + minute;
}

/**
 * Checks if `now` falls within `openHours` (e.g. "10:00-23:00" or "18:00-02:00")
 * in Asia/Kolkata timezone.
 */
export function isWithinOpenHours(openHours: string, now: Date): boolean {
  const [startStr, endStr] = openHours.split("-");
  if (!startStr || !endStr) return true;
  const start = parseTimeToMinutes(startStr);
  const end = parseTimeToMinutes(endStr);
  const current = getKolkataMinutesOfDay(now);

  if (start <= end) {
    return current >= start && current <= end;
  }
  // Crosses midnight, e.g. 18:00-02:00
  return current >= start || current <= end;
}
