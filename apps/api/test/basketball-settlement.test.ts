import { expect, it } from 'vitest';
import { basketballSettlementFromScore } from '../src/groups/basketball-settlement';

const finished = {
  provider: 'API_BASKETBALL' as const,
  fixtureId: 1,
  status: 'FT',
  phase: 'finished' as const,
  score: '101 : 98',
  checkedAt: new Date().toISOString(),
  finalScore: { home: 101, away: 98 },
};

it('settles basketball winner, totals, and handicap from the final score', () => {
  expect(basketballSettlementFromScore({ marketId: '219', outcomeId: '4', specifier: '', selectionName: 'Home' }, finished)).toBe('WON');
  expect(basketballSettlementFromScore({ marketId: '219', outcomeId: '5', specifier: '', selectionName: 'Away' }, finished)).toBe('LOST');
  expect(basketballSettlementFromScore({ marketId: '225', outcomeId: '12', specifier: 'total=198.5', selectionName: 'Over 198.5' }, finished)).toBe('WON');
  expect(basketballSettlementFromScore({ marketId: '225', outcomeId: '13', specifier: 'total=198.5', selectionName: 'Under 198.5' }, finished)).toBe('LOST');
  expect(basketballSettlementFromScore({ marketId: '223', outcomeId: '1714', specifier: 'hcp=-1.5', selectionName: 'Home (-1.5)' }, finished)).toBe('WON');
  expect(basketballSettlementFromScore({ marketId: '223', outcomeId: '1715', specifier: 'hcp=-1.5', selectionName: 'Away (+1.5)' }, finished)).toBe('LOST');
});
