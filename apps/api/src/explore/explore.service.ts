import { BadGatewayException, Inject, Injectable } from '@nestjs/common';
import { BOOKMAKER_PROVIDER, BookmakerProvider } from '../bookmaker/bookmaker.provider';
import { AiClient } from '../ai/ai.client';
import { RedisService } from '../redis/redis.service';
import { PrismaService } from '../prisma/prisma.service';
import { PredictionsService } from '../predictions/predictions.service';
import { Prisma } from '@prisma/client';
import {
  BASKETBALL_LISTING_MARKET_IDS,
  matchesBasketballPredictionMarket,
  matchesPredictionMarket,
  SPORTYBET_SPORT_IDS,
  type BasketballPredictionMarket,
  type PredictionMarket,
} from '@myodd/shared';

@Injectable()
export class ExploreService {
  private readonly pending = new Map<string, Promise<unknown>>();
  constructor(@Inject(BOOKMAKER_PROVIDER) private readonly bookmaker: BookmakerProvider,
    private readonly ai: AiClient, private readonly redis: RedisService, private readonly prisma: PrismaService,
    private readonly scores: PredictionsService) {}

  private async snapshot<T>(key: string, seconds: number, work: () => Promise<T>): Promise<T> {
    const cached = await this.redis.getJson<T>(key);
    if (cached) return cached;
    const active = this.pending.get(key); if (active) return active as Promise<T>;
    const task = work().then(async value => { await this.redis.setJson(key, value, seconds); return value; });
    this.pending.set(key, task);
    try { return await task; } finally { this.pending.delete(key); }
  }

  live(sport: 'football' | 'basketball' = 'football') {
    const sportId = sport === 'basketball' ? SPORTYBET_SPORT_IDS.BASKETBALL : SPORTYBET_SPORT_IDS.FOOTBALL;
    return this.snapshot(`explore:live:v2:${sport}`, 10, async () => {
      try {
        const fixtures = await this.bookmaker.getLiveFixtures(sportId);
        const games = fixtures.map(({ markets: _markets, ...game }) => game);
        const observedAt = new Date().toISOString();
        await this.prisma.trainingEvent.create({ data: { kind: 'LIVE_GAMES_SNAPSHOT', payload: JSON.parse(JSON.stringify({ games, observedAt, source: 'SportyBet', sport })) } });
        return { games, observedAt, source: 'SportyBet', refreshSeconds: 15, sport };
      } catch {
        throw new BadGatewayException(sport === 'basketball'
          ? 'The live basketball feed is temporarily unavailable. Please retry.'
          : 'The live football feed is temporarily unavailable. Please retry.');
      }
    });
  }

  async predictions(options: {
    market?: PredictionMarket | BasketballPredictionMarket;
    eventId?: string;
    limit?: number;
    sport?: 'football' | 'basketball';
  } = {}) {
    const sport = options.sport === 'basketball' ? 'basketball' : 'football';
    const sportId = sport === 'basketball' ? SPORTYBET_SPORT_IDS.BASKETBALL : SPORTYBET_SPORT_IDS.FOOTBALL;
    const marketIds = sport === 'basketball' ? [...BASKETBALL_LISTING_MARKET_IDS] : undefined;
    const snapshot = await this.snapshot(`explore:predictions:v3:${sport}`, 90, async () => {
      const pages = [];
      for (let pageNum = 1; pageNum <= 4; pageNum += 1) {
        const page = await this.bookmaker.getFixtures({
          pageNum, pageSize: 100, timelineHours: 72, todayGames: false, sportId, marketIds,
        });
        pages.push(...page);
        if (page.length < 100) break;
      }
      const listed = [...new Map(pages.map(f => [f.eventId, f])).values()]
        .filter(f => Number.isFinite(Date.parse(f.kickoffAt)) && Date.parse(f.kickoffAt) > Date.now());
      const detailed = listed.length ? await this.bookmaker.getFixtures({ eventIds: listed.slice(0, 60).map(f => f.eventId), sportId }).catch(() => []) : [];
      const byId = new Map(detailed.map(f => [f.eventId, f]));
      const fixtures = listed.map(f => {
        const detail = byId.get(f.eventId);
        if (!detail) return f;
        const markets = [...new Map([...f.markets, ...detail.markets].map(m => [`${m.marketId}:${m.specifier}`, m])).values()];
        return { ...f, markets, sportId: f.sportId || sportId };
      });
      const result = await this.ai.predict(fixtures);
      await this.scores.cacheScores(result.pool);
      const observedAt = new Date().toISOString();
      await this.prisma.trainingEvent.create({ data: { kind: 'PREDICTION_BROWSE_SNAPSHOT', payload: JSON.parse(JSON.stringify({ fixtures, ...result, observedAt, sport })) as Prisma.InputJsonValue } });
      const games = fixtures.map(({ markets: _markets, ...fixture }) => ({ ...fixture,
        predictions: result.pool.filter(s => s.eventId === fixture.eventId).map(s => ({ marketId: s.marketId, outcomeId: s.outcomeId,
          specifier: s.specifier, marketName: s.marketName, selectionName: s.selectionName, odds: s.odds, probability: s.probability,
          modelVersion: s.modelVersion, supportedMarket: s.supportedMarket })) })).filter(f => f.predictions.length);
      return { games, observedAt, modelVersion: result.modelVersion, source: 'SportyBet · Python prediction service', sport };
    });
    return { ...snapshot, games: snapshot.games.filter(g => !options.eventId || g.eventId === options.eventId).map(g => {
      const market = options.market ?? 'all';
      const matching = g.predictions
        .filter(p => sport === 'basketball'
          ? matchesBasketballPredictionMarket(p, market as BasketballPredictionMarket)
          : matchesPredictionMarket(p, market as PredictionMarket))
        .sort((a, b) => b.probability - a.probability);
      return { ...g, predictionCount: matching.length, predictions: matching.slice(0, options.limit ?? 50) };
    }).filter(g => g.predictionCount > 0) };
  }
}
