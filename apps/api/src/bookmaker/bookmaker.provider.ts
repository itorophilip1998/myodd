import type {
  LiveFixture,
  BookmakerBooking,
  BookmakerFixture,
  BookmakerMarket,
  BookmakerSelection,
} from '@myodd/shared';

export interface FixturesQuery {
  fresh?: boolean;
  systemOnly?: boolean;
  /** When systemOnly, which fixed mode filters listing outcomes (defaults Investor). */
  systemMode?: 'OVER15_MACHINE' | 'GOALS_DESK_V2' | 'GGSP_V11' | 'INVESTOR' | 'GAMBLER' | 'JAPA' | 'LAGOS_LIFE' | null;
  /** Lagoslife Min, used to raise the per-game ceiling when 1.35^20 cannot reach it. */
  ticketMinimum?: number | null;
  eventIds?: string[];
  timelineHours?: number;
  pageSize?: number;
  pageNum?: number;
  todayGames?: boolean;
  marketIds?: string[];
  /** Sportradar sport id. Defaults to football `sr:sport:1`. */
  sportId?: string;
}

export interface BookmakerProvider {
  getLiveFixtures(sportId?: string): Promise<LiveFixture[]>;
  getFixtures(query?: FixturesQuery): Promise<BookmakerFixture[]>;
  getMarkets(eventId: string): Promise<BookmakerMarket[]>;
  getBooking(code: string, options?: { fresh?: boolean }): Promise<BookmakerBooking>;
  createBooking(selections: BookmakerSelection[]): Promise<BookmakerBooking>;
}

export const BOOKMAKER_PROVIDER = Symbol('BOOKMAKER_PROVIDER');
