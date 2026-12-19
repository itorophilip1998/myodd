import { expect, it } from 'vitest';
import { clampOddsToMode, isVirtualGame, omitVirtualGames, withinModeOdds, withinModeSelectionOdds } from '@myodd/shared';

it('omits Simulated Reality / SRL virtual games from every mode slate', () => {
  expect(isVirtualGame({ homeTeam: 'Arsenal SRL', awayTeam: 'Chelsea', league: 'England' })).toBe(true);
  expect(isVirtualGame({ homeTeam: 'Arsenal', awayTeam: 'Chelsea srl', league: 'EPL' })).toBe(true);
  expect(isVirtualGame({ homeTeam: 'Arsenal', awayTeam: 'Chelsea', league: 'SRL Brazil' })).toBe(true);
  expect(isVirtualGame({ homeTeam: 'Home', awayTeam: 'Away', league: 'Simulated Reality League' })).toBe(true);
  expect(isVirtualGame({ homeTeam: 'Arsenal', awayTeam: 'Chelsea', league: 'Premier League' })).toBe(false);
  expect(isVirtualGame({ homeTeam: 'Israel', awayTeam: 'Spain', league: 'Nations' })).toBe(false);
  expect(omitVirtualGames([
    { homeTeam: 'Arsenal', awayTeam: 'Chelsea', league: 'EPL' },
    { homeTeam: 'Team A SRL', awayTeam: 'Team B', league: 'Cup' },
  ])).toEqual([{ homeTeam: 'Arsenal', awayTeam: 'Chelsea', league: 'EPL' }]);
});

it('enforces every mode boundary, including no artificial Lagoslife ceiling', () => {
  expect(withinModeOdds(3, 'INVESTOR')).toBe(true);
  expect(withinModeOdds(6, 'INVESTOR')).toBe(true);
  expect(withinModeOdds(6.01, 'INVESTOR')).toBe(false);
  expect(withinModeOdds(5, 'GAMBLER')).toBe(false);
  expect(withinModeOdds(6.1, 'GAMBLER')).toBe(true);
  expect(withinModeOdds(20, 'GAMBLER')).toBe(true);
  expect(withinModeOdds(20, 'JAPA')).toBe(false);
  expect(withinModeOdds(20.01, 'JAPA')).toBe(true);
  expect(withinModeOdds(100, 'JAPA')).toBe(true);
  expect(withinModeOdds(100, 'LAGOS_LIFE')).toBe(true);
  expect(withinModeOdds(99.99, 'LAGOS_LIFE')).toBe(false);
  expect(withinModeOdds(100.01, 'LAGOS_LIFE')).toBe(true);
  expect(withinModeOdds(1e120, 'LAGOS_LIFE')).toBe(true);
  expect(withinModeOdds(Infinity, 'LAGOS_LIFE')).toBe(false);
});

it('enforces safe per-game odds inside named-mode tickets', () => {
  expect(withinModeSelectionOdds(1.1, 'INVESTOR')).toBe(true);
  expect(withinModeSelectionOdds(1.30, 'INVESTOR')).toBe(true);
  expect(withinModeSelectionOdds(1.31, 'INVESTOR')).toBe(false);
  expect(withinModeSelectionOdds(1.38, 'INVESTOR', 'Total Corners', 'Over 8.5')).toBe(true);
  expect(withinModeSelectionOdds(1.39, 'INVESTOR', 'Total Corners', 'Over 8.5')).toBe(false);
  expect(withinModeSelectionOdds(1.38, 'INVESTOR', 'Total shots on target', 'Over 8.5')).toBe(true);
  expect(withinModeSelectionOdds(1.38, 'GAMBLER', 'Home or Over 2.5', 'Yes')).toBe(true);
  expect(withinModeSelectionOdds(1.35, 'INVESTOR', 'Home Team Goals', 'Over 0.5')).toBe(false);
  expect(withinModeSelectionOdds(1.35, 'INVESTOR', 'Away team clean sheet', 'No')).toBe(false);
  expect(withinModeSelectionOdds(1.35, 'INVESTOR', 'Home win either half', 'Yes')).toBe(false);
  expect(withinModeSelectionOdds(1.22, 'INVESTOR', 'Over/Under', 'Over 1.5')).toBe(true);
  expect(withinModeSelectionOdds(1.23, 'INVESTOR', 'Over/Under', 'Over 1.5')).toBe(false);
  expect(withinModeSelectionOdds(1.35, 'INVESTOR', 'Over/Under', 'Over 1.5')).toBe(false);
  expect(withinModeSelectionOdds(1.35, 'INVESTOR', 'Excluded Goals', '2')).toBe(false);
  expect(withinModeSelectionOdds(1.30, 'GAMBLER')).toBe(true);
  expect(withinModeSelectionOdds(1.31, 'GAMBLER')).toBe(false);
  expect(withinModeSelectionOdds(1.22, 'OVER15_MACHINE')).toBe(true);
  expect(withinModeSelectionOdds(1.23, 'OVER15_MACHINE')).toBe(false);
  expect(withinModeSelectionOdds(1.09, 'GOALS_DESK_V2')).toBe(true);
  expect(withinModeSelectionOdds(1.08, 'GOALS_DESK_V2')).toBe(false);
  expect(withinModeSelectionOdds(1.40, 'GOALS_DESK_V2')).toBe(true);
  expect(withinModeSelectionOdds(1.41, 'GOALS_DESK_V2')).toBe(false);
  expect(withinModeOdds(4, 'OVER15_MACHINE')).toBe(true);
  expect(withinModeOdds(5, 'OVER15_MACHINE')).toBe(true);
  expect(withinModeOdds(6, 'OVER15_MACHINE')).toBe(true);
  expect(withinModeOdds(3.99, 'OVER15_MACHINE')).toBe(false);
  expect(withinModeOdds(6.01, 'OVER15_MACHINE')).toBe(false);
  expect(withinModeSelectionOdds(1.09, 'GGSP_V11')).toBe(true);
  expect(withinModeSelectionOdds(1.25, 'GGSP_V11')).toBe(true);
  expect(withinModeSelectionOdds(1.26, 'GGSP_V11')).toBe(false);
  expect(withinModeOdds(3, 'GGSP_V11')).toBe(true);
  expect(withinModeOdds(4, 'GGSP_V11')).toBe(true);
  expect(withinModeOdds(2.99, 'GGSP_V11')).toBe(false);
  expect(withinModeOdds(4.01, 'GGSP_V11')).toBe(false);
  expect(withinModeSelectionOdds(1.35, 'JAPA')).toBe(true);
  expect(withinModeSelectionOdds(1.36, 'JAPA')).toBe(false);
  expect(withinModeSelectionOdds(1.35, 'LAGOS_LIFE')).toBe(true);
  expect(withinModeSelectionOdds(1.36, 'LAGOS_LIFE')).toBe(false);
  expect(withinModeSelectionOdds(1.36, 'LAGOS_LIFE', '', '', 500)).toBe(true);
  expect(withinModeSelectionOdds(1.45, 'LAGOS_LIFE', '', '', 500)).toBe(true);
  expect(withinModeSelectionOdds(1.46, 'LAGOS_LIFE', '', '', 500)).toBe(false);
  expect(withinModeSelectionOdds(1.5, 'BASKETBALL')).toBe(true);
  expect(withinModeSelectionOdds(1.51, 'BASKETBALL')).toBe(false);
  expect(withinModeOdds(3, 'BASKETBALL')).toBe(true);
  expect(withinModeOdds(6, 'BASKETBALL')).toBe(true);
  expect(withinModeOdds(6.01, 'BASKETBALL')).toBe(false);
  expect(withinModeSelectionOdds(1.09, null)).toBe(false);
  expect(withinModeSelectionOdds(9, null)).toBe(true);
});

it('clamps a manual ticket-odds range into the selected mode band', () => {
  expect(clampOddsToMode(4, 5, 'INVESTOR')).toEqual({ minimum: 4, maximum: 5 });
  expect(clampOddsToMode(1, 10, 'INVESTOR')).toEqual({ minimum: 3, maximum: 6 });
  // Range fully below Gambler floor falls back to the mode band.
  expect(clampOddsToMode(4, 5, 'GAMBLER')).toEqual({ minimum: 6.1, maximum: 20 });
  expect(clampOddsToMode(7, 12, 'GAMBLER')).toEqual({ minimum: 7, maximum: 12 });
  expect(clampOddsToMode(50, null, 'LAGOS_LIFE')).toEqual({ minimum: 100, maximum: null });
  // Lagos Min is not silently rewritten, including floors above the old 1.35^20 packable cap.
  expect(clampOddsToMode(1000, null, 'LAGOS_LIFE')).toEqual({ minimum: 1000, maximum: null });
  expect(clampOddsToMode(300, null, 'LAGOS_LIFE')).toEqual({ minimum: 300, maximum: null });
  expect(clampOddsToMode(500, null, 'LAGOS_LIFE')).toEqual({ minimum: 500, maximum: null });
});


it('accepts any Lagoslife Min from the 100 floor and leaves its maximum unset', async () => {
  const { previewOddsFromPrompt, generateFromPromptSchema, maxPackableTicketOdds, lagosLifeLegOddsMax, unpackableMinOddsMessage } = await import('@myodd/shared');
  const { generateGuardrailMessage } = await import('../../web/src/lib/generate-guardrails');
  const packCap = maxPackableTicketOdds('LAGOS_LIFE')!;
  expect(packCap).toBe(404);
  expect(lagosLifeLegOddsMax(100)).toBe(1.35);
  expect(lagosLifeLegOddsMax(500)).toBe(1.45);
  expect(lagosLifeLegOddsMax(1000)).toBe(1.5);
  expect(unpackableMinOddsMessage(500, 'LAGOS_LIFE')).toBeNull();
  expect(unpackableMinOddsMessage(1000, 'LAGOS_LIFE')).toBeNull();
  for (const maximum of [5_000_000, 1e12, null]) {
    expect(generateGuardrailMessage({ instruction: '', wantsSplit: false, mode: 'LAGOS_LIFE', oddsSource: 'manual', rawMinOdds: 100, rawMaxOdds: maximum })).toBeNull();
    expect(generateFromPromptSchema.parse({ instruction: 'Lagoslife Mode', riskMode: 'LAGOS_LIFE', minimumOdds: 100, maximumOdds: maximum }).maximumOdds).toBe(maximum);
  }
  for (const instruction of ['Lagoslife Mode from 100 to 5m odds', 'Lagoslife Mode between 100 and 5,000,000 odds']) {
    expect(previewOddsFromPrompt(instruction)).toEqual({ minimum: 100, maximum: 5_000_000 });
    expect(generateGuardrailMessage({ instruction, wantsSplit: false, mode: 'LAGOS_LIFE', oddsSource: 'prompt' })).toBeNull();
  }
  expect(previewOddsFromPrompt('from 500 to unlimited odds')).toEqual({ minimum: 500, maximum: null });
  expect(generateGuardrailMessage({ instruction: '', wantsSplit: false, mode: 'LAGOS_LIFE', oddsSource: 'manual', rawMinOdds: 1000, rawMaxOdds: null })).toBeNull();
  expect(generateGuardrailMessage({ instruction: '', wantsSplit: false, mode: 'LAGOS_LIFE', oddsSource: 'manual', rawMinOdds: 500, rawMaxOdds: null })).toBeNull();
  expect(generateGuardrailMessage({ instruction: 'Lagoslife Mode at least 500 odds', wantsSplit: false, mode: 'LAGOS_LIFE', oddsSource: 'prompt' })).toBeNull();
  expect(generateGuardrailMessage({ instruction: '', wantsSplit: false, mode: 'LAGOS_LIFE', oddsSource: 'manual', rawMinOdds: 300, rawMaxOdds: null })).toBeNull();
  expect(generateGuardrailMessage({ instruction: '', wantsSplit: false, mode: 'LAGOS_LIFE', oddsSource: 'manual', rawMinOdds: 100, rawMaxOdds: Infinity })).toMatch(/valid Min and Max/);
});
