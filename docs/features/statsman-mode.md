# Feature: Statsman engine

## Purpose

**Statsman** is the scoring engine and **strict pick gate** for **Investor, Gambler, Japa, and Lagos Life**. Elo 1X2 + 21-day decayed attack/defence for goals, corners, shots, SOT, cards; Poisson exact/excluded goals. Exact-hit goals are scored but **never ticketed**. Tackles and goal kicks are removed from every mode.

**Coverage:** 17 European domestic CSVs with full match stats, plus UCL form, plus seven extra `/new/` leagues (Denmark Superliga, Allsvenskan, Eliteserien, MLS, Brazil Serie A, Ekstraklasa, Romania Superliga) with **goals-only** history — corners/shots/cards fall back to priors there.

## Pick gates (Investor / Gambler / Japa / Lagos Life)

| Source signal | Ticket market |
| --- | --- |
| Goals / BTTS / double chance confidence ≥ **76%** | That Over/Under, BTTS, or DC line |
| Side 1X2 in **55–68%** | That team’s **Over 0.5**, or **opponent Clean Sheet No** |
| Side 1X2 ≥ **70%** | That team’s **Over 1.5** |
| Side 1X2 ≥ **80%** | That side’s Sporty **2UP** (to win / early payout) — not plain 1X2 |
| Side 1X2 ≥ **65%** **and** 1·over map ≥ **70%** | That side’s **1 / Over 2.5** or **2 / Over 2.5** |
| Side 1X2 ≥ **65%** | That side’s **win either half** |
| Corners / shots / SOT / cards ≥ **76%** | That Over/Under line |
| Match shots soft **O20.5** / SOT soft **O7.5** map ≥ **84%** | Sporty Over up to **+3** (e.g. O21.5–O23.5) when soft line is missing |
| Exact-hit goals | **Never ticketed** |
| Excluded Number of Goals ≥ **72%** on **P(total ≠ n)** (or P(total < n) for `n+`) | That exclude line — never price as P(hit) |
| Uncovered league (no domestic CSV) | Match **Over/Under**, **BTTS**, or **double chance** only when confidence ≥ **76%**; sides / counts / 2UP stay covered-only |

Raw 1X2 is never ticketed on these modes. Uncovered leagues/teams are skipped (no book-implied admits). Senior hygiene refuses the same pad leagues as Over 1.5 Machine / Goals Desk / GGSP. Filters improve selection quality; they do **not** guarantee wins.

## Ownership

| Layer | Location |
| --- | --- |
| Engine | `apps/ai/app/llms/statsman.py` |
| Pick filter | `apps/ai/app/tools/statsman_picks.py` (`STATSMAN_ENGINE_MODES` = Investor, Gambler, Japa, Lagos Life) |
| Data | `STATSMAN_DATA_DIR` (season CSVs via `scripts/sync-statsman-data.sh`) |

## Config

```env
PREDICTION_MODEL=statsman
STATSMAN_DATA_DIR=./data/statsman
```

## Related

- [investor-system-mode.md](./investor-system-mode.md)
