/** Seven lists of "HH:MM" times, Sunday first, in the PC's own time zone. */
export type WeekSchedule = string[][];

export const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
export const emptyWeek = (): WeekSchedule => DAYS.map(() => []);

export function cleanWeek(week: unknown): WeekSchedule {
  return DAYS.map((_, d) => {
    const times = Array.isArray(week) && Array.isArray(week[d]) ? (week[d] as unknown[]) : [];
    return [...new Set(times.filter((t): t is string => typeof t === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(t)))].sort();
  });
}

function on(now: Date, offset: number, time: string): Date {
  const [h, m] = time.split(':').map(Number);
  return new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset, h, m);
}

/** The latest time today that has already come round. Earlier days are never made up for. */
export function lastToday(week: WeekSchedule, now: Date): Date | null {
  return week[now.getDay()].map((t) => on(now, 0, t)).filter((t) => t <= now).at(-1) ?? null;
}

export function nextRun(week: WeekSchedule, now: Date): Date | null {
  for (let i = 0; i <= 7; i++) {
    const hit = week[(now.getDay() + i) % 7].map((t) => on(now, i, t)).find((t) => t > now);
    if (hit) return hit;
  }
  return null;
}
