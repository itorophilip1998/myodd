import { afterEach, expect, it, vi } from 'vitest';
import type { BookmakerFixture, MatchDayWindow } from '@myodd/shared';
import { SystemFixtureLoader } from '../src/slips/system-fixtures';

const window: MatchDayWindow = { matchDate: '2099-01-01', matchDateEnd: '2099-01-01', kickoffAfter: '2098-12-31T23:00:00Z', kickoffBefore: '2099-01-01T23:00:00Z', within24Hours: false, label: '2099-01-01' };
function game(id: string, league: string, approved = false): BookmakerFixture {
  return { eventId: id, homeTeam: `Home ${id}`, awayTeam: `Away ${id}`, league, categoryName: 'International',
    kickoffAt: '2099-01-01T12:00:00Z', matchStatus: 'Not started', markets: approved ? [{
      marketId: '10', marketName: 'Double Chance', specifier: '', status: 'active',
      outcomes: [{ outcomeId: '9', outcomeName: '1X', odds: 1.25, isActive: true }],
    }] : [] };
}
afterEach(() => vi.restoreAllMocks());

it('finds women, U17 and international games on broad listings and recovers their full-board markets', async () => {
  const games = [game('w', 'Women World Cup'), game('u', 'U17 World Cup'), game('i', 'International Friendly')];
  const excluded = [
    { ...game('late', 'Women'), kickoffAt: window.kickoffBefore },
    { ...game('live', 'U17'), matchStatus: 'Live' },
    game('virtual', 'Simulated Reality League SRL'),
  ];
  const provider = { getFixtures: vi.fn(async (q: any) => {
    if (q.eventIds) return games.filter(g => q.eventIds.includes(g.eventId)).map(g => ({ ...g, markets: game(g.eventId, g.league, true).markets }));
    return q.marketIds[0] === '1' ? [...games, ...excluded] : [];
  }) };
  const loader = new SystemFixtureLoader(provider as any);
  expect((await loader.load(window, undefined, 'INVESTOR')).fixtures).toHaveLength(0);
  const [snapshot, shared] = await Promise.all([
    loader.load(window, undefined, 'INVESTOR', true), loader.load(window, undefined, 'INVESTOR', true),
  ]);
  expect(snapshot.fixtures.map(f => f.eventId).sort()).toEqual(['i', 'u', 'w']);
  expect(snapshot.coverage).toMatchObject({ dayGames: 3, gamesWithOptions: 3, detailGames: 3, missingDetails: 0 });
  expect(shared).toEqual(snapshot);
  const details = provider.getFixtures.mock.calls.filter(([q]) => q.eventIds);
  expect(details).toHaveLength(1);
  expect(details[0][0]).toMatchObject({ fallbackToListing: false, systemOnly: true, systemMode: 'INVESTOR' });
  expect(snapshot.fixtures.every(f => f.markets.every(m => m.marketId === '10'))).toBe(true);
});

it('continues beyond 2,000 listed games', async () => {
  const provider = { getFixtures: vi.fn(async (q: any) => q.pageNum <= 21
    ? Array.from({ length: 100 }, (_, i) => game(String((q.pageNum - 1) * 100 + i), 'International', true)) : []) };
  const snapshot = await new SystemFixtureLoader(provider as any).load(window, undefined, 'INVESTOR');
  expect(snapshot.fixtures).toHaveLength(2100);
  expect(snapshot.coverage.listingTruncated).toBe(false);
});

it('retains listed options on partial detail failures and rejects recovered live or unapproved boards', async () => {
  const listed = [game('ok', 'Women', true), game('failed', 'U17', true), game('live', 'International', true), game('bad', 'Women')];
  const provider = { getFixtures: vi.fn(async (q: any) => {
    if (!q.eventIds) return listed;
    return [{ ...listed[0] }, { ...listed[2], matchStatus: 'Live' }, { ...listed[3], markets: [{
      marketId: '1', marketName: '1X2', specifier: '', status: 'active',
      outcomes: [{ outcomeId: '1', outcomeName: 'Home', odds: 1.25, isActive: true }],
    }] }];
  }) };
  const snapshot = await new SystemFixtureLoader(provider as any).load(window, undefined, 'INVESTOR', true);
  expect(snapshot.fixtures.map(f => f.eventId).sort()).toEqual(['failed', 'ok']);
  expect(snapshot.coverage.missingDetails).toBe(1);
  expect(snapshot.notices.join(' ')).toContain('unavailable');
});

it('bounds full-board requests and prioritizes games missing listed options', async () => {
  const games = Array.from({ length: 205 }, (_, i) => game(String(i), 'International', i < 5));
  const provider = { getFixtures: vi.fn(async (q: any) => q.eventIds
    ? games.filter(g => q.eventIds.includes(g.eventId)).map(g => game(g.eventId, g.league, true))
    : games.slice((q.pageNum - 1) * 100, q.pageNum * 100)) };
  const snapshot = await new SystemFixtureLoader(provider as any).load(window, undefined, 'INVESTOR', true);
  expect(snapshot.coverage.detailGames).toBe(200);
  expect(snapshot.fixtures).toHaveLength(205);
  const requested = provider.getFixtures.mock.calls.filter(([q]) => q.eventIds).flatMap(([q]) => q.eventIds);
  expect(requested).toHaveLength(200);
  expect(requested).not.toContain('0');
  expect(snapshot.notices.join(' ')).toContain('200-game bound');
});
