# Feature: Basketball Mode

## Purpose

Generate SportyBet **basketball** booking codes with Winner / Handicap / Totals options. Football engines (Statsman, Vedic, Goals Desk, GGSP) are never used.

## Product rules

| Setting | Value |
| --- | --- |
| Sport | `sr:sport:2` |
| Ticket odds | **3–6** |
| Per-leg odds | **1.10–1.50** |
| Options | Winner (219), Handicap (223), Total points (225) — overtime included |
| Scoring | Odds-implied basketball scorer |
| Explore / Live | Sport toggle (`football` \| `basketball`) |

## Ownership

| Layer | Location |
| --- | --- |
| Markets / policy | `packages/shared` (`SPORTYBET_BASKETBALL_MARKET_IDS`, `MODE_ODDS.BASKETBALL`) |
| Feed | `apps/api/src/bookmaker/sportybet.provider.ts` (`sportId`) |
| Agent | `apps/ai/app/agents/basketball.py`, `tools/basketball_picks.py` |
| Settlement | `basketball-results.service.ts`, `basketball-settlement.ts` |
| Explore | `explore.service.ts` / `GameExplorer.tsx` sport toggle |

## Non-goals (v1)

- Player props, odd/even, quarter markets
- eBasketball (`sr:sport:153`)
- Football Statsman / Flashscore bridges on basketball tickets
