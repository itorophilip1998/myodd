import { SPORTYBET_BASKETBALL_MARKET_IDS, type SelectionSettlement } from '@myodd/shared';
import type { MatchEvidence } from './basketball-results.service';

/** Basketball final-score markets only (Winner / Handicap / Totals, OT included). */
export function basketballSettlementFromScore(
  leg: { marketId: string; outcomeId: string; specifier: string; marketName?: string; selectionName?: string },
  match: MatchEvidence,
): SelectionSettlement {
  if (match.provider !== 'API_BASKETBALL' || match.phase !== 'finished' || !match.finalScore) return 'UNKNOWN';
  const { home, away } = match.finalScore;
  if (![home, away].every(n => Number.isInteger(n) && n >= 0)) return 'UNKNOWN';
  if (/quarter|half|period|player|race|odd|even/i.test(leg.marketName ?? '')) return 'UNKNOWN';

  if (leg.marketId === SPORTYBET_BASKETBALL_MARKET_IDS.WINNER && !leg.specifier) {
    const won = ({ '4': home > away, '5': away > home } as Record<string, boolean>)[leg.outcomeId]
      ?? (/home/i.test(leg.selectionName ?? '') ? home > away : /away/i.test(leg.selectionName ?? '') ? away > home : undefined);
    return typeof won === 'boolean' ? (won ? 'WON' : 'LOST') : 'UNKNOWN';
  }

  if (leg.marketId === SPORTYBET_BASKETBALL_MARKET_IDS.TOTAL) {
    const line = leg.specifier.match(/^total=(\d+(?:\.\d+)?)$/);
    if (line) {
      const total = Number(line[1]);
      if (!Number.isFinite(total) || Number.isInteger(total)) return 'UNKNOWN'; // avoid push lines
      const points = home + away;
      const won = leg.outcomeId === '12' || /^over/i.test(leg.selectionName ?? '')
        ? points > total
        : leg.outcomeId === '13' || /^under/i.test(leg.selectionName ?? '')
          ? points < total
          : undefined;
      return typeof won === 'boolean' ? (won ? 'WON' : 'LOST') : 'UNKNOWN';
    }
  }

  if (leg.marketId === SPORTYBET_BASKETBALL_MARKET_IDS.HANDICAP) {
    const line = leg.specifier.match(/^hcp=(-?\d+(?:\.\d+)?)$/);
    if (line) {
      const hcp = Number(line[1]);
      if (!Number.isFinite(hcp) || Number.isInteger(hcp)) return 'UNKNOWN';
      const margin = home - away;
      // SportyBet lists home handicap in the specifier; away is the opposite side.
      const homeCovers = margin + hcp > 0;
      const awayCovers = !homeCovers && margin + hcp !== 0 ? margin + hcp < 0 : undefined;
      let won: boolean | undefined;
      if (leg.outcomeId === '1714' || /^home/i.test(leg.selectionName ?? '')) won = homeCovers;
      else if (leg.outcomeId === '1715' || /^away/i.test(leg.selectionName ?? '')) won = awayCovers ?? !homeCovers;
      return typeof won === 'boolean' ? (won ? 'WON' : 'LOST') : 'UNKNOWN';
    }
  }

  return 'UNKNOWN';
}
