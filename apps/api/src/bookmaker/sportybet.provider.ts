import { Injectable, NotFoundException } from '@nestjs/common';
import { listingMarketIdsForMode, SPORTYBET_MARKET_IDS, SPORTYBET_SPORT_IDS, systemFixture } from '@myodd/shared';
import type {
  LiveFixture,
  BookmakerBooking,
  BookmakerFixture,
  BookmakerMarket,
  BookmakerSelection,
} from '@myodd/shared';
import type { BookmakerProvider, FixturesQuery } from './bookmaker.provider';
import { SportyBetClient, SportyBetHttpError } from './sportybet.client';
import {
  mapFixtures,
  mapLiveFixtures,
  mapEvent,
  mapShareResponse,
  toSharePayload,
} from './sportybet.mapper';

const DEFAULT_MARKETS = [
  SPORTYBET_MARKET_IDS.MATCH_RESULT,
  SPORTYBET_MARKET_IDS.DOUBLE_CHANCE,
  SPORTYBET_MARKET_IDS.OVER_UNDER,
  SPORTYBET_MARKET_IDS.BTTS,
].join(',');

@Injectable()
export class SportyBetProvider implements BookmakerProvider {
  constructor(private readonly client: SportyBetClient) {}

  async getLiveFixtures(sportId: string = SPORTYBET_SPORT_IDS.FOOTBALL): Promise<LiveFixture[]> {
    const region = this.client.regionCode;
    const sport = encodeURIComponent(sportId || SPORTYBET_SPORT_IDS.FOOTBALL);
    const data = await this.client.get<Parameters<typeof mapLiveFixtures>[0]>(
      `/api/${region}/factsCenter/configurableLiveOrPrematchEvents?sportId=${sport}&withTwoUpMarket=true&withOneUpMarket=true&_t=${Date.now()}`,
      { retries: 1 },
    );
    if (!Array.isArray(data)) throw new Error(sportId === SPORTYBET_SPORT_IDS.BASKETBALL
      ? 'Live basketball feed returned an unexpected format'
      : 'Live football feed returned an unexpected format');
    return mapLiveFixtures(data);
  }

  async getFixtures(query: FixturesQuery = {}): Promise<BookmakerFixture[]> {
    const region = this.client.regionCode;
    if (query.eventIds) {
      const ids = [...new Set(query.eventIds)];
      const results = await Promise.allSettled(ids.map(async eventId => {
        const data = await this.client.get<Parameters<typeof mapEvent>[0]>(
          `/api/${region}/factsCenter/event?eventId=${encodeURIComponent(eventId)}`,
          { cacheKey: query.fresh ? undefined : `sporty:event:${region}:${eventId}`, retries: 0, minIntervalMs: ids.length > 15 ? 40 : undefined },
        );
        const fixture = mapEvent(data);
        return query.systemOnly ? systemFixture(fixture, query.systemMode, query.ticketMinimum) : fixture;
      }));
      const fixtures = results.filter((result): result is PromiseFulfilledResult<BookmakerFixture> => result.status === 'fulfilled').map(result => result.value);
      const missing = ids.filter(id => !fixtures.some(fixture => fixture.eventId === id));
      if (missing.length) {
        const listed = await this.lookupListedEvents(missing, query);
        fixtures.push(...listed);
      }
      if (ids.length && !fixtures.length) throw (results[0] as PromiseRejectedResult).reason;
      return fixtures;
    }
    const pageSize = Math.min(query.pageSize ?? 50, 100);
    const pageNum = query.pageNum ?? 1;
    const timeline = Math.min(query.timelineHours ?? 48, 720);
    const marketId = (query.marketIds ?? DEFAULT_MARKETS.split(',')).join(',');
    const todayGames = query.todayGames ?? true;
    const sportId = query.sportId || SPORTYBET_SPORT_IDS.FOOTBALL;
    const t = Date.now();
    const path =
      `/api/${region}/factsCenter/pcUpcomingEvents` +
      `?sportId=${encodeURIComponent(sportId)}` +
      `&marketId=${encodeURIComponent(marketId)}` +
      `&pageSize=${pageSize}` +
      `&pageNum=${pageNum}` +
      `&todayGames=${todayGames}` +
      `&timeline=${timeline}` +
      `&_t=${t}`;

    const cacheKey = `sporty:fixtures:${region}:${sportId}:${pageNum}:${pageSize}:${timeline}:${todayGames}:${marketId}`;
    const data = await this.client.get<{
      totalNum?: number;
      tournaments?: unknown[];
    }>(path, { cacheKey: query.fresh ? undefined : cacheKey });
    const fixtures = mapFixtures(data as never).map(f => ({ ...f, sportId: f.sportId || sportId }));
    return query.systemOnly ? fixtures.map(f => systemFixture(f, query.systemMode, query.ticketMinimum)) : fixtures;
  }

  private async lookupListedEvents(eventIds: string[], query: FixturesQuery): Promise<BookmakerFixture[]> {
    const wanted = new Set(eventIds);
    const found = new Map<string, BookmakerFixture>();
    const marketIds = query.systemOnly ? listingMarketIdsForMode(query.systemMode) : query.marketIds;
    for (let pageNum = 1; pageNum <= 20 && found.size < wanted.size; pageNum += 1) {
      const page = await this.getFixtures({
        pageNum,
        pageSize: 100,
        todayGames: false,
        timelineHours: query.timelineHours ?? 168,
        marketIds,
        systemOnly: query.systemOnly,
        systemMode: query.systemMode,
        ticketMinimum: query.ticketMinimum,
        sportId: query.sportId,
        fresh: query.fresh,
      });
      for (const fixture of page) {
        if (wanted.has(fixture.eventId)) found.set(fixture.eventId, fixture);
      }
      if (page.length < 100) break;
    }
    return [...found.values()];
  }

  async getMarkets(eventId: string): Promise<BookmakerMarket[]> {
    const fixtures = await this.getFixtures({
      eventIds: [eventId],
    });
    const match = fixtures.find((f) => f.eventId === eventId);
    if (!match) {
      throw new NotFoundException(`Event not found: ${eventId}`);
    }
    return match.markets;
  }

  async getBooking(code: string, options: { fresh?: boolean } = {}): Promise<BookmakerBooking> {
    const region = this.client.regionCode;
    const normalized = code.trim().toUpperCase();
    const path = `/api/${region}/orders/share/${encodeURIComponent(normalized)}`;
    const cacheKey = `sporty:booking:${region}:${normalized}`;
    try {
      const data = await this.client.get<Record<string, unknown>>(path, {
        cacheKey: options.fresh ? undefined : cacheKey,
        retries: 2,
      });
      return mapShareResponse(data as never, region);
    } catch (err) {
      if (err instanceof SportyBetHttpError && err.code === 'NOT_FOUND') {
        throw new NotFoundException(`Booking code not found: ${normalized}`);
      }
      if ((err as Error).message === 'NO_BOOKING_CODE') {
        throw new NotFoundException(`Booking code not found: ${normalized}`);
      }
      throw err;
    }
  }

  async createBooking(
    selections: BookmakerSelection[],
  ): Promise<BookmakerBooking> {
    if (selections.length === 0) {
      throw new SportyBetHttpError('No selections provided', 'BAD_REQUEST');
    }
    // SportyBet share rejects oversized multipiles; fail before the POST with a clear cause.
    if (selections.length > 20) {
      throw new SportyBetHttpError(
        `SportyBet rejects bookings with more than 20 selections (got ${selections.length})`,
        'BAD_REQUEST',
      );
    }
    const region = this.client.regionCode;
    const path = `/api/${region}/orders/share`;
    const payload = toSharePayload(selections);
    const data = await this.client.post<Record<string, unknown>>(path, payload);
    const booking = mapShareResponse(data as never, region);
    // Creation may return only the code; read it back to verify the accepted outcomes and prices.
    return this.getBooking(booking.code, { fresh: true });
  }
}
