/** Africa/Lagos is UTC+01:00 year-round (no DST). */
const LAGOS_OFFSET = '+01:00';

/** Farthest selectable match day from today (Lagos): ~6 months. */
export const MATCH_DAY_MAX_HORIZON_DAYS = 183;

/** Calendar date `YYYY-MM-DD` in Africa/Lagos for the given instant. */
export function lagosDateYmd(date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Africa/Lagos',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date);
}

export function addLagosDays(ymd: string, days: number): string {
  const [y, m, d] = ymd.split('-').map(Number);
  const utc = Date.UTC(y, m - 1, d + days);
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'UTC',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date(utc));
}

/** Add calendar months, clamping the day into the target month (e.g. Jan 31 → Feb 28). */
export function addLagosMonths(ymd: string, months: number): string {
  const [y, m, d] = ymd.split('-').map(Number);
  const anchor = new Date(Date.UTC(y, m - 1 + months, 1));
  const last = new Date(Date.UTC(anchor.getUTCFullYear(), anchor.getUTCMonth() + 1, 0)).getUTCDate();
  const day = Math.min(d, last);
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'UTC',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date(Date.UTC(anchor.getUTCFullYear(), anchor.getUTCMonth(), day)));
}

/** Last calendar day of the Lagos month containing `ymd`. */
export function lagosMonthEndYmd(ymd: string): string {
  const [y, m] = ymd.split('-').map(Number);
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return `${y}-${String(m).padStart(2, '0')}-${String(last).padStart(2, '0')}`;
}

function lagosMidnightUtcIso(ymd: string): string {
  return new Date(`${ymd}T00:00:00${LAGOS_OFFSET}`).toISOString();
}

export type MatchDayWindow = {
  matchDate: string;
  /** Inclusive end day when a range is selected; equals `matchDate` for a single day. */
  matchDateEnd: string;
  kickoffAfter: string;
  kickoffBefore: string;
  /** True when the selected day is today in Lagos (rolling 24h window). */
  within24Hours: boolean;
  label: string;
};

/**
 * Kickoff window for generation.
 * - Today (default): from now through the next 24 hours.
 * - Another Lagos calendar day: that full day [00:00, next day 00:00).
 * - Optional end day extends the window through that day's end.
 * Past dates clamp to today.
 */
export function matchDayKickoffWindow(
  matchDate?: string | null,
  now = new Date(),
  matchDateEnd?: string | null,
): MatchDayWindow {
  const today = lagosDateYmd(now);
  let day = typeof matchDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(matchDate) ? matchDate : today;
  if (day < today) day = today;
  let end = typeof matchDateEnd === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(matchDateEnd) ? matchDateEnd : day;
  if (end < day) end = day;
  const max = matchDayMaxYmd(now);
  // Cap overshoot only when the start is still inside the selectable horizon (picker).
  // Leave explicitly far starts alone (tests / already-widened windows).
  if (day <= max && end > max) end = max;

  if (day === today && end === today) {
    const after = now.toISOString();
    const before = new Date(now.getTime() + 24 * 60 * 60 * 1000).toISOString();
    return {
      matchDate: day,
      matchDateEnd: end,
      kickoffAfter: after,
      kickoffBefore: before,
      within24Hours: true,
      label: 'today · next 24 hours',
    };
  }
  return {
    matchDate: day,
    matchDateEnd: end,
    kickoffAfter: day === today ? now.toISOString() : lagosMidnightUtcIso(day),
    kickoffBefore: lagosMidnightUtcIso(addLagosDays(end, 1)),
    within24Hours: false,
    label: day === end ? day : `${day} → ${end}`,
  };
}

/** Latest selectable match day (Lagos): today + ~6 months. */
export function matchDayMaxYmd(now = new Date()): string {
  return addLagosDays(lagosDateYmd(now), MATCH_DAY_MAX_HORIZON_DAYS);
}

/** Resolve common calendar requests locally so default controls cannot override the prompt. */
export function promptMatchDay(instruction: string, now = new Date()): { start: string; end: string } | null {
  const requested = instruction.match(/\b(?:on|match days?:)\s*(\d{4}-\d{2}-\d{2})(?:\s*(?:to|through)\s*(\d{4}-\d{2}-\d{2}))?/i);
  const dates = requested ? [requested[1], ...(requested[2] ? [requested[2]] : [])] : null;
  if (dates?.length && dates.every(day => Number.isFinite(new Date(`${day}T00:00:00+01:00`).getTime()))) return { start: dates[0], end: dates.at(-1)! };
  const today = lagosDateYmd(now);
  const max = matchDayMaxYmd(now);
  if (/\btomorrow\b/i.test(instruction)) { const day = addLagosDays(today, 1); return { start: day, end: day }; }
  if (/\bweekend\b/i.test(instruction)) {
    const weekday = new Date(`${today}T12:00:00+01:00`).getUTCDay();
    const saturday = addLagosDays(today, weekday === 0 ? 0 : (6 - weekday + 7) % 7);
    return { start: saturday, end: weekday === 0 ? saturday : addLagosDays(saturday, 1) };
  }
  if (/\bthis\s+month\b/i.test(instruction)) {
    const end = lagosMonthEndYmd(today);
    return { start: today, end: end > max ? max : end };
  }
  const monthsOut = instruction.match(/\b(?:next\s+)?(\d+)\s+months?\b/i);
  if (monthsOut) {
    const n = Math.min(6, Math.max(1, Number(monthsOut[1])));
    const end = addLagosMonths(today, n);
    return { start: today, end: end > max ? max : end };
  }
  if (/\btoday\b|\btonight\b/i.test(instruction)) return { start: today, end: today };
  return null;
}
