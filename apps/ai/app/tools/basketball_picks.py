"""Basketball Mode pick filter — Winner / Handicap / Totals with per-leg odds band."""
from __future__ import annotations

from app.schemas import ScoredSelection
from app.tools.odds_policy import within_mode_selection_odds

BASKETBALL_MARKET_IDS = {'219', '223', '225'}


def basketball_market_allowed(market_id: str, market_name: str, odds: float) -> bool:
    if str(market_id) not in BASKETBALL_MARKET_IDS:
        return False
    name = (market_name or '').casefold()
    if str(market_id) == '219' and 'winner' not in name and '1x2' not in name:
        # Still accept known id even if name varies.
        pass
    return within_mode_selection_odds(odds, 'BASKETBALL', market_name, '')


def apply_basketball_ticket_filter(pool: list[ScoredSelection]) -> list[ScoredSelection]:
    kept: list[ScoredSelection] = []
    seen_events: set[str] = set()
    for pick in sorted(pool, key=lambda s: (-float(s.probability or 0), float(s.odds or 99), s.eventId)):
        if pick.eventId in seen_events:
            continue
        if not basketball_market_allowed(pick.marketId, pick.marketName or '', float(pick.odds or 0)):
            continue
        kept.append(pick)
        seen_events.add(pick.eventId)
    return kept
