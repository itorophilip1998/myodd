import unittest

from app.tools.basketball_picks import apply_basketball_ticket_filter, basketball_market_allowed
from app.tools.odds_policy import within_mode_selection_odds
from app.tools.risk_modes import apply_named_mode
from app.schemas import Config, Market, ScoredSelection


def pick(event: int, market_id: str, odds: float, name: str, outcome='Home') -> ScoredSelection:
    return ScoredSelection(
        eventId=f'e{event}',
        marketId=market_id,
        outcomeId='4',
        specifier='',
        odds=odds,
        probability=0.9 / odds,
        confidence=0.5,
        modelVersion='odds-v2',
        supportedMarket=Market.HOME if market_id == '219' else Market.OTHER,
        marketName=name,
        selectionName=outcome,
        homeTeam=f'Home {event}',
        awayTeam=f'Away {event}',
        league='Test',
        kickoffAt='2099-01-01T12:00:00+00:00',
    )


class BasketballModeTests(unittest.TestCase):
    def test_named_mode_band(self):
        config = apply_named_mode(Config(), 'Basketball Mode')
        self.assertEqual(config.riskMode, 'BASKETBALL')
        self.assertEqual((config.minimumOdds, config.maximumOdds), (3.0, 6.0))

    def test_leg_cap(self):
        self.assertTrue(within_mode_selection_odds(1.5, 'BASKETBALL'))
        self.assertFalse(within_mode_selection_odds(1.51, 'BASKETBALL'))
        self.assertTrue(basketball_market_allowed('219', 'Winner (incl. overtime)', 1.4))
        self.assertFalse(basketball_market_allowed('219', 'Winner (incl. overtime)', 1.6))
        self.assertFalse(basketball_market_allowed('18', 'Over/Under', 1.2))

    def test_filter_keeps_one_pick_per_game(self):
        pool = [
            pick(1, '219', 1.35, 'Winner (incl. overtime)'),
            pick(1, '225', 1.40, 'Over/Under (incl. overtime)', 'Over 160.5'),
            pick(2, '223', 1.45, 'Handicap (incl. overtime)'),
            pick(3, '18', 1.20, 'Over/Under'),
        ]
        kept = apply_basketball_ticket_filter(pool)
        self.assertEqual(len(kept), 2)
        self.assertEqual({s.eventId for s in kept}, {'e1', 'e2'})


if __name__ == '__main__':
    unittest.main()
