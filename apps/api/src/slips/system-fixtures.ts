import { isVirtualGame, listingMarketIdsForMode, SPORTYBET_SPORT_IDS, systemFixture, type BookmakerFixture, type GenerationConfig, type MatchDayWindow } from '@myodd/shared';
import type { BookmakerProvider } from '../bookmaker/bookmaker.provider';

const PAGE_SIZE = 100, MAX_PAGES = 20;
/** Prefer a deep same-day slate before thin-day widen. Stop early only after this many in-window games. */
const ENOUGH_DAY_GAMES = 220;
/** Always take at least this many football listing pages when SportyBet keeps returning full pages. */
const MIN_FOOTBALL_PAGES = 3;
export interface SystemFixtureSnapshot {
  fixtures: BookmakerFixture[];
  coverage: { listedGames: number; dayGames: number; leagues: number; gamesWithOptions: number;
    detailGames: number; missingDetails: number; listingTruncated: boolean; listingFailures: number };
  notices: string[];
}
function inWindow(fixture: BookmakerFixture, window: MatchDayWindow) {
  const kickoff = Date.parse(fixture.kickoffAt);
  return kickoff > Date.now() && kickoff >= Date.parse(window.kickoffAfter) && kickoff < Date.parse(window.kickoffBefore)
    && !/live|inplay|in play|finished|ended|closed|complete/i.test(fixture.matchStatus ?? '')
    && !isVirtualGame(fixture);
}

function sleep(ms: number) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

export class SystemFixtureLoader {
  private readonly snapshots = new Map<string, { until: number; value: Promise<SystemFixtureSnapshot> }>();
  constructor(private readonly provider: BookmakerProvider) {}

  async load(
    window: MatchDayWindow,
    onProgress?: (detail: string) => Promise<unknown>,
    mode?: GenerationConfig['riskMode'],
  ): Promise<SystemFixtureSnapshot> {
    const key = `${mode ?? 'INVESTOR'}:${window.matchDate}:${window.matchDateEnd}:${window.kickoffBefore.slice(0, 16)}`;
    let entry = this.snapshots.get(key);
    if (!entry || entry.until <= Date.now()) {
      const value = this.fetch(window, onProgress, mode);
      entry = { until: Infinity, value }; this.snapshots.set(key, entry);
      try { const snapshot = await value; entry.until = Date.now() + (snapshot.notices.length ? 5000 : 30000); }
      catch (error) { this.snapshots.delete(key); throw error; }
      if (this.snapshots.size > 8) for (const [oldKey, old] of this.snapshots) if (oldKey !== key && old.until !== Infinity) this.snapshots.delete(oldKey);
    }
    const snapshot = await entry.value;
    const fixtures = snapshot.fixtures.filter(f => inWindow(f, window));
    return { ...snapshot, fixtures, coverage: { ...snapshot.coverage, gamesWithOptions: fixtures.length } };
  }

  private async fetch(
    window: MatchDayWindow,
    onProgress?: (detail: string) => Promise<unknown>,
    mode?: GenerationConfig['riskMode'],
  ): Promise<SystemFixtureSnapshot> {
    const timelineHours = Math.min(168, Math.max(24, Math.ceil((Date.parse(window.kickoffBefore) - Date.now()) / 3600000) + 6));
    const listed = new Map<string, BookmakerFixture>();
    let ended = false, failures = 0, rateLimited = false;
    const marketIds = listingMarketIdsForMode(mode);
    const basketball = mode === 'BASKETBALL';
    const sportId = basketball ? SPORTYBET_SPORT_IDS.BASKETBALL : SPORTYBET_SPORT_IDS.FOOTBALL;
    // Basketball books are smaller; football still needs pacing so page 2+ is not rate-limited away.
    const maxPages = basketball ? 6 : MAX_PAGES;
    const pageSize = basketball ? 50 : PAGE_SIZE;
    const pageGapMs = basketball ? 800 : 450;
    // Japa / Lagos Life share Investor listing markets; SportyBet systemMode only accepts the fixed set.
    const systemMode = mode === 'OVER15_MACHINE' || mode === 'GOALS_DESK_V2' || mode === 'GGSP_V11' || mode === 'GAMBLER'
      ? mode
      : 'INVESTOR';

    for (let pageNum = 1; pageNum <= maxPages && !ended; pageNum += 1) {
      if (onProgress) await onProgress(`Loading games, page ${pageNum}`);
      if (pageNum > 1) await sleep(pageGapMs);

      let page: BookmakerFixture[] | null = null;
      let pageError: unknown;
      for (let attempt = 1; attempt <= 3 && !page; attempt += 1) {
        try {
          page = await this.provider.getFixtures({
            pageNum, pageSize, timelineHours, todayGames: false,
            marketIds, systemOnly: !basketball, systemMode: basketball ? null : systemMode, sportId,
            fresh: true,
          });
        } catch (error) {
          pageError = error;
          const message = error instanceof Error ? error.message : String(error);
          if (/rate limit/i.test(message) && attempt < 3) {
            rateLimited = true;
            await sleep(2000 * attempt);
            continue;
          }
          break;
        }
      }

      if (!page) {
        failures += 1;
        const message = pageError instanceof Error ? pageError.message : String(pageError ?? '');
        if (/rate limit/i.test(message)) {
          rateLimited = true;
          // Brief cool-down, then try the next page once we already have a partial slate.
          if (listed.size) {
            await sleep(2500);
            if (failures >= 3) { ended = true; break; }
            continue;
          }
        }
        continue;
      }

      for (const fixture of page) listed.set(fixture.eventId, fixture);
      const inDay = [...listed.values()].filter(f => inWindow(f, window)).length;
      const minPagesDone = basketball || pageNum >= MIN_FOOTBALL_PAGES;
      if (page.length < pageSize || (minPagesDone && inDay >= ENOUGH_DAY_GAMES)) ended = true;
    }

    if (!listed.size && failures) {
      throw new Error(
        basketball
          ? (rateLimited
            ? 'SportyBet rate-limited the basketball feed. Wait a moment and try again.'
            : 'The daily basketball feed is unavailable. Please retry.')
          : (rateLimited
            ? 'SportyBet rate-limited the football feed. Wait a moment and try again.'
            : 'The daily football feed is unavailable. Please retry.'),
      );
    }
    const day = [...listed.values()].filter(f => inWindow(f, window)).sort((a, b) => a.kickoffAt.localeCompare(b.kickoffAt) || a.eventId.localeCompare(b.eventId));
    const fixtures = (basketball ? day : day.map(f => systemFixture(f, mode))).filter(f => f.markets.length);
    const notices = [
      failures ? `${failures} daily fixture pages were unavailable; coverage is partial.` : '',
      rateLimited && listed.size ? 'SportyBet rate-limited later listing pages; using the games already loaded.' : '',
      !ended ? 'The daily fixture listing reached its page bound or was incomplete; coverage is partial.' : '',
    ].filter(Boolean);
    return { fixtures, notices, coverage: { listedGames: listed.size, dayGames: day.length,
      leagues: new Set(day.map(f => f.league)).size, gamesWithOptions: fixtures.length,
      detailGames: 0, missingDetails: 0, listingTruncated: !ended, listingFailures: failures } };
  }
}
