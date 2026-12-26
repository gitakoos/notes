/** A date field as "2026-12-08", the form of a date input. Proton has it in seconds, at midnight in UTC. */
export function isoDay(seconds: string): string {
  const date = new Date(Number(seconds) * 1000);
  return Number.isNaN(date.getTime()) ? "" : date.toISOString().slice(0, 10);
}

/** The seconds of a day from a date input; null when it is none. */
export function daySeconds(day: string): string | null {
  const time = /^\d{4,6}-\d{2}-\d{2}$/.test(day) ? Date.parse(`${day}T00:00:00Z`) : NaN;
  return Number.isNaN(time) ? null : String(time / 1000);
}
