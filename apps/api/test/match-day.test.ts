import { expect, it } from 'vitest';
import {
  MATCH_DAY_MAX_HORIZON_DAYS,
  addLagosDays,
  addLagosMonths,
  lagosDateYmd,
  lagosMonthEndYmd,
  matchDayKickoffWindow,
  matchDayMaxYmd,
  promptMatchDay,
} from '@myodd/shared';

it('defaults to today with a rolling 24-hour kickoff window', () => {
  const now = new Date('2026-10-17T10:00:00.000Z');
  const window = matchDayKickoffWindow(undefined, now);
  expect(window.matchDate).toBe(lagosDateYmd(now));
  expect(window.within24Hours).toBe(true);
  expect(window.kickoffAfter).toBe(now.toISOString());
  expect(window.kickoffBefore).toBe(new Date(now.getTime() + 24 * 3600 * 1000).toISOString());
  expect(window.label).toContain('24 hours');
});

it('uses a full Lagos calendar day for a future selected date', () => {
  const now = new Date('2026-10-17T10:00:00.000Z');
  const window = matchDayKickoffWindow('2026-10-19', now);
  expect(window.within24Hours).toBe(false);
  expect(window.matchDate).toBe('2026-10-19');
  expect(window.kickoffAfter).toBe(new Date('2026-10-19T00:00:00+01:00').toISOString());
  expect(window.kickoffBefore).toBe(new Date('2026-10-20T00:00:00+01:00').toISOString());
});

it('clamps past dates to today and exposes a multi-month selectable range', () => {
  const now = new Date('2026-10-17T22:30:00.000Z');
  const window = matchDayKickoffWindow('2026-10-01', now);
  expect(window.matchDate).toBe(lagosDateYmd(now));
  expect(window.within24Hours).toBe(true);
  expect(matchDayMaxYmd(now)).toBe(addLagosDays(lagosDateYmd(now), MATCH_DAY_MAX_HORIZON_DAYS));
});

it('allows month-scale ranges up to the six-month horizon', () => {
  const now = new Date('2026-10-17T10:00:00.000Z');
  const today = lagosDateYmd(now);
  const twoMonths = addLagosMonths(today, 2);
  const window = matchDayKickoffWindow(today, now, twoMonths);
  expect(window.matchDate).toBe(today);
  expect(window.matchDateEnd).toBe(twoMonths);
  expect(window.matchDateEnd <= matchDayMaxYmd(now)).toBe(true);
});

it('resolves this month and N-month prompt phrases', () => {
  const now = new Date('2026-10-17T10:00:00.000Z');
  const today = lagosDateYmd(now);
  expect(promptMatchDay('match days this month', now)).toEqual({
    start: today,
    end: lagosMonthEndYmd(today),
  });
  expect(promptMatchDay('next 2 months of games', now)).toEqual({
    start: today,
    end: addLagosMonths(today, 2),
  });
});
