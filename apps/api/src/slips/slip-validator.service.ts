import { Inject, Injectable } from '@nestjs/common';
import { combinedOdds, isSystemMode, isVirtualGame, MODE_ODDS, systemSelectionAllowed, withinModeSelectionOdds, type BookmakerFixture, type GenerationConfig, type ScoredSelection } from '@myodd/shared';
import { BOOKMAKER_PROVIDER, type BookmakerProvider } from '../bookmaker/bookmaker.provider';

@Injectable()
export class SlipValidatorService {
  constructor(@Inject(BOOKMAKER_PROVIDER) private readonly bookmaker: BookmakerProvider) {}

  async validate(selections: ScoredSelection[], config: GenerationConfig, fixtures?: BookmakerFixture[], capture?: (fixtures: BookmakerFixture[]) => Promise<unknown>) {
    const current = fixtures ?? await this.bookmaker.getFixtures({ fresh: true, eventIds: selections.map(selection => selection.eventId) });
    if (capture) await capture(current);
    const events = new Map(current.map(f => [f.eventId, f]));
    const seenEvents = new Set<string>();
    const seenMatches = new Set<string>();
    const validated: ScoredSelection[] = [];
    for (const leg of selections) {
      const event = events.get(leg.eventId);
      const market = event?.markets.find(m => m.marketId === leg.marketId && (m.specifier ?? '') === (leg.specifier ?? ''));
      const outcome = market?.outcomes.find(o => o.outcomeId === leg.outcomeId && o.isActive);
      if (!event || !market || !outcome || seenEvents.has(leg.eventId) || !Number.isFinite(outcome.odds) || !withinModeSelectionOdds(outcome.odds, config.riskMode, market.marketName, outcome.outcomeName, config.minimumOdds)) return null;
      if (!['', '0', 'active', 'open'].includes(market.status.toLowerCase())) return null;
      if (isVirtualGame(event)) return null;
      const systemPickMode = isSystemMode(config.riskMode)
        || config.riskMode === 'JAPA'
        || config.riskMode === 'LAGOS_LIFE';
      if (systemPickMode && !config.preserveOriginalSelections
        && (!systemSelectionAllowed(market, outcome, config.riskMode, config.minimumOdds) || /live|inplay|in play|finished|ended|closed|complete/i.test(event.matchStatus ?? ''))) return null;
      const kickoff = new Date(event.kickoffAt).getTime();
      if (!Number.isFinite(kickoff) || kickoff <= Date.now()) return null;
      if (config.kickoffBefore && kickoff > new Date(config.kickoffBefore).getTime()) return null;
      if (config.kickoffAfter && kickoff < new Date(config.kickoffAfter).getTime()) return null;
      if (config.marketPolicy === 'only') {
        const rules = [...(config.marketRules ?? []), ...(config.relatedMarketRules ?? [])];
        const matches = rules.length ? config.markets.includes(leg.supportedMarket) || rules.some(rule =>
          rule.marketId === leg.marketId && (rule.specifier === null || rule.specifier === leg.specifier)
          && (!rule.outcomeIds.length || rule.outcomeIds.includes(leg.outcomeId)))
          : config.markets.length ? config.markets.includes(leg.supportedMarket) : !config.marketQueries?.length;
        if (!matches) return null;
      }
      const teams = `${event.homeTeam} ${event.awayTeam}`.toLowerCase();
      const matchKey = [event.homeTeam, event.awayTeam].map(name => name.toLowerCase().replace(/\s+/g, ' ').trim()).sort().join('|');
      if (seenMatches.has(matchKey)) return null;
      if (config.excludedTeams.some(t => teams.includes(t.toLowerCase()))) return null;
      const league = event.league?.toLowerCase() ?? '';
      if (config.excludedLeagues?.some(l => league.includes(l.toLowerCase()))) return null;
      if (config.includedLeagues?.length && !config.includedLeagues.some(l => league.includes(l.toLowerCase()))) return null;
      if (config.minimumProbability != null && leg.probability < config.minimumProbability) return null;
      seenEvents.add(leg.eventId);
      seenMatches.add(matchKey);
      validated.push({ ...leg, odds: outcome.odds, homeTeam: event.homeTeam, awayTeam: event.awayTeam, kickoffAt: event.kickoffAt });
    }
    if (config.includedTeams?.some(team => !validated.some(s => `${s.homeTeam} ${s.awayTeam}`.toLowerCase().includes(team.toLowerCase())))) return null;
    const odds = combinedOdds(validated.map(s => s.odds!));
    if (validated.length < config.minimumSelections || validated.length > config.maximumSelections) return null;
    // Candidate checks honor the requested floor. Booking confirmation may still allow tiny price drift.
    if (odds + 1e-9 < config.minimumOdds || (config.maximumOdds != null && odds > config.maximumOdds)) return null;
    // Hard mode band when config still sits on it. Thin Goals Desk / nearest-odds soft floors
    // lower config.minimumOdds below MODE_ODDS — those tickets must not be dropped here.
    const modeBand = config.riskMode ? MODE_ODDS[config.riskMode as keyof typeof MODE_ODDS] : null;
    if (modeBand && config.minimumOdds >= modeBand.minimum && odds + 1e-9 < modeBand.minimum) return null;
    if (modeBand && modeBand.maximum != null && odds > modeBand.maximum) return null;
    return validated;
  }
}
