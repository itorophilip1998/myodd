import { Injectable, Logger } from '@nestjs/common';
import { RedisService } from '../redis/redis.service';
import type { LegMatchPhase } from './play-leg-status';

type ResultGame = {
  id: number;
  date: string;
  status: { short: string };
  teams: { home: { name: string }; away: { name: string } };
  scores: { home: { total: number | null }; away: { total: number | null } };
};

export type MatchEvidence = {
  provider: 'API_BASKETBALL';
  fixtureId: number | string;
  status: string;
  phase: LegMatchPhase;
  score: string | null;
  checkedAt: string;
  finalScore?: { home: number; away: number };
};

function teamName(value: string) {
  return value.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}

export function matchBasketballGame(rows: ResultGame[], leg: {
  homeTeam?: string; awayTeam?: string; kickoffAt: Date | null;
}): MatchEvidence | null {
  if (!leg.homeTeam || !leg.awayTeam || !leg.kickoffAt || !Number.isFinite(leg.kickoffAt.getTime())) return null;
  const candidates = rows.filter(row => row?.id && row?.teams?.home && row?.teams?.away
    && typeof row.teams.home.name === 'string' && typeof row.teams.away.name === 'string'
    && teamName(row.teams.home.name ?? '') === teamName(leg.homeTeam!)
    && teamName(row.teams.away.name ?? '') === teamName(leg.awayTeam!)
    && Math.abs(Date.parse(row.date) - leg.kickoffAt!.getTime()) <= 90 * 60_000);
  if (candidates.length !== 1) return null;
  const row = candidates[0];
  const status = row.status?.short ?? '';
  const phase: LegMatchPhase = ['FT', 'AOT'].includes(status) ? 'finished'
    : ['Q1', 'Q2', 'Q3', 'Q4', 'OT', 'BT', 'HT', 'LIVE'].includes(status) ? 'live'
    : status === 'NS' ? 'prematch' : 'unknown';
  if (phase === 'unknown') return null;
  const home = row.scores?.home?.total;
  const away = row.scores?.away?.total;
  const score = Number.isInteger(home) && home! >= 0 && Number.isInteger(away) && away! >= 0 ? `${home} : ${away}` : null;
  return {
    provider: 'API_BASKETBALL',
    fixtureId: row.id,
    status,
    phase,
    score,
    checkedAt: new Date().toISOString(),
    finalScore: phase === 'finished' && score ? { home: home!, away: away! } : undefined,
  };
}

/** Independent basketball match progress via API-Sports basketball. */
@Injectable()
export class BasketballResultsService {
  private readonly logger = new Logger(BasketballResultsService.name);
  private readonly pending = new Map<string, Promise<ResultGame[]>>();
  private readonly recent = new Map<string, { expires: number; rows: ResultGame[] }>();

  constructor(private readonly redis: RedisService) {}

  async lookup(leg: { homeTeam?: string; awayTeam?: string; kickoffAt: Date | null }): Promise<MatchEvidence | null> {
    const key = (process.env.API_BASKETBALL_KEY ?? process.env.API_FOOTBALL_KEY ?? '').trim();
    if (!key || !leg.homeTeam || !leg.awayTeam || !leg.kickoffAt || !Number.isFinite(leg.kickoffAt.getTime())) return null;
    const date = leg.kickoffAt.toISOString().slice(0, 10);
    const recent = this.recent.get(date);
    if (recent && recent.expires > Date.now()) return matchBasketballGame(recent.rows, leg);
    let request = this.pending.get(date);
    if (!request) {
      request = this.fetchDate(date, key).then(rows => {
        if (this.recent.size >= 32) this.recent.delete(this.recent.keys().next().value!);
        this.recent.set(date, { expires: Date.now() + 60_000, rows });
        return rows;
      });
      this.pending.set(date, request);
      void request.finally(() => { this.pending.delete(date); });
    }
    return matchBasketballGame(await request, leg);
  }

  private async fetchDate(date: string, key: string): Promise<ResultGame[]> {
    const cacheKey = `basketball-results:v1:${date}`;
    const cached = await this.redis.getJson<ResultGame[]>(cacheKey).catch(() => null);
    if (Array.isArray(cached)) return cached;
    try {
      const response = await fetch(`https://v1.basketball.api-sports.io/games?date=${date}`, {
        headers: { 'x-apisports-key': key, Accept: 'application/json' },
        signal: AbortSignal.timeout(10_000),
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const data = await response.json() as { errors?: Record<string, unknown> | unknown[]; response?: ResultGame[] };
      if ((data.errors && Object.keys(data.errors).length) || !Array.isArray(data.response)) {
        throw new Error('Provider rejected the request or returned invalid games');
      }
      await this.redis.setJson(cacheKey, data.response, 60).catch(() => {});
      return data.response;
    } catch (err) {
      this.logger.warn(`Independent basketball match check unavailable: ${(err as Error).message}`);
      return [];
    }
  }
}
