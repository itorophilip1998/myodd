import unittest
from unittest.mock import patch
from app.tools.intent import parse_intent, parse_rules
from app.schemas import Config
from app.tools.generation import generate_report
from test_flexible_generation import selection

class RiskModeTests(unittest.TestCase):
    def test_named_modes_enforce_per_ticket_odds_bands(self):
        for name, preference, low, high, slips in [('Investor Mode', 'VERY_LOW', 3, 6, 10), ('Investor modes', 'VERY_LOW', 3, 6, 10), ('Gamler Mode', 'MODERATE', 6.1, 20, 10), ('Gambler Mode', 'MODERATE', 6.1, 20, 10), ('Japa Mode', 'HIGHER', 20.01, 100, 4), ('Lagoslife Mode', 'VERY_HIGH', 100, None, 4)]:
            with self.subTest(mode=name):
                config = parse_rules(f'Create 4 codes. Exclude Chelsea. {name}')
                self.assertEqual(config.riskPreference, preference)
                self.assertEqual((config.minimumOdds, config.maximumOdds, config.numberOfSlips), (low, high, slips))
                self.assertIn('Chelsea', config.excludedTeams)
                if name.startswith('Investor'):
                    self.assertEqual((config.minimumSelections, config.maximumSelections, config.markets), (1, 50, []))
    def test_conflicting_typed_mode_range_is_explained(self):
        from app.tools.risk_modes import ModeConstraintError
        gambler = parse_rules('Gambler Mode between 100 and 500 odds')
        self.assertEqual((gambler.minimumOdds, gambler.maximumOdds), (6.1, 20))
        investor = parse_rules('Investor Mode between 100 and 500 odds')
        self.assertEqual((investor.minimumOdds, investor.maximumOdds), (3, 6))
        self.assertTrue(any('fixed ticket odds' in note for note in investor.unhandledRequests))
    def test_lagoslife_has_no_artificial_million_odds_ceiling(self):
        from app.schemas import Market
        config = parse_rules('Lagoslife Mode')
        # Per-leg Lagoslife cap is 1.35; SportyBet share caps at 20 legs.
        pool = [selection(
            event, odds=1.35, probability=.45, market='18', marketName='Over/Under',
            selectionName='Over 1.5', supported=Market.OVER_1_5,
        ) for event in range(70)]
        config.numberOfSlips = 1
        config.minimumSelections = 1
        config.maximumSelections = 20
        candidate = generate_report(pool, config, [])['candidates'][0]
        self.assertIsNone(config.maximumOdds)
        self.assertGreater(candidate['totalOdds'], 100)
        self.assertLessEqual(len(candidate['selections']), 20)
        self.assertTrue(all(s['odds'] <= 1.35 for s in candidate['selections']))
    @patch('app.tools.intent._parse_intent', return_value=Config())
    def test_saved_preferences_apply_only_to_unspecified_settings(self, _):
        result = parse_intent('Please make my next collection', [], {'riskMode': 'GAMBLER', 'ticketCount': 7, 'gamesPerTicket': 4})
        self.assertEqual((result.numberOfSlips, result.minimumSelections, result.minimumOdds, result.maximumOdds), (10, 1, 6.1, 20))
    def test_final_selection_overrides_earlier_mode(self):
        config = parse_rules('Investor Mode. Final request settings (take precedence): Risk mode: Lagos-Lifes Mode.')
        self.assertEqual(config.riskPreference, 'VERY_HIGH')
    @patch('app.tools.intent._parse_intent', return_value=Config(riskPreference='LOWER'))
    def test_keywords_are_applied_after_provider_interpretation(self, _):
        self.assertEqual(parse_intent('Japa Mode').riskPreference, 'HIGHER')
    def test_all_risk_modes_keep_random_targets_within_explicit_bounds_and_filters(self):
        pool = [selection(event, odds, .96 / odds, outcome=str(i)) for event in range(5) for i, odds in enumerate([1.5, 2, 3])]
        values = {}
        for mode in ['VERY_LOW', 'MODERATE', 'HIGHER', 'VERY_HIGH']:
            config = Config(numberOfSlips=1, minimumOdds=2, maximumOdds=5, minimumSelections=2, maximumSelections=2, riskPreference=mode, excludedTeams=['Home 4'])
            candidate = generate_report(pool, config, [])['candidates'][0]
            values[mode] = candidate['totalOdds']
            self.assertTrue(2 <= candidate['totalOdds'] <= 5)
            self.assertTrue(all(s['homeTeam'] != 'Home 4' for s in candidate['selections']))
        # Each mode now samples its own target; independent random draws need not be ordered.
        self.assertTrue(all(2 <= odds <= 5 for odds in values.values()))

    def test_unset_mode_defaults_to_investor(self):
        config = parse_rules('Create 4 codes. Exclude Chelsea.')
        self.assertEqual((config.riskMode, config.riskPreference, config.minimumOdds, config.maximumOdds), ('INVESTOR', 'VERY_LOW', 3, 6))

    def test_compact_odds_tokens_are_parsed(self):
        config = parse_rules('Create 3 codes between 100 and 200 odds using Lagoslife Mode')
        self.assertEqual((config.minimumOdds, config.maximumOdds), (100, 200))
        config = parse_rules('Create 3 codes between 2ks and 5ks using Lagoslife Mode')
        self.assertEqual((config.minimumOdds, config.maximumOdds), (2000, 5000))
        from app.tools.odds_format import format_odds, parse_odds_token
        self.assertEqual(format_odds(184775.21), '185k')
        self.assertEqual(format_odds(1e6), '1m')
        self.assertEqual(format_odds(999500), '1m')
        self.assertEqual(parse_odds_token('1.5m'), 1.5e6)
        self.assertEqual(parse_odds_token('1.5ms'), 1.5e6)

    def test_named_modes_enforce_safe_per_game_odds(self):
        from app.tools.odds_policy import within_mode_selection_odds
        self.assertTrue(within_mode_selection_odds(1.30, 'INVESTOR'))
        self.assertFalse(within_mode_selection_odds(1.31, 'INVESTOR'))
        self.assertTrue(within_mode_selection_odds(1.38, 'INVESTOR', 'Total Corners', 'Over 8.5'))
        self.assertFalse(within_mode_selection_odds(1.39, 'INVESTOR', 'Total Corners', 'Over 8.5'))
        self.assertTrue(within_mode_selection_odds(1.38, 'GAMBLER', 'Away or Over 2.5', 'Yes'))
        self.assertFalse(within_mode_selection_odds(1.35, 'INVESTOR', 'Home Team Goals', 'Over 0.5'))
        self.assertTrue(within_mode_selection_odds(1.22, 'INVESTOR', 'Over/Under', 'Over 1.5'))
        self.assertFalse(within_mode_selection_odds(1.23, 'INVESTOR', 'Over/Under', 'Over 1.5'))
        self.assertFalse(within_mode_selection_odds(1.35, 'INVESTOR', 'Over/Under', 'Over 1.5'))
        self.assertTrue(within_mode_selection_odds(1.30, 'GAMBLER'))
        self.assertFalse(within_mode_selection_odds(1.31, 'GAMBLER'))
        self.assertTrue(within_mode_selection_odds(1.35, 'JAPA'))
        self.assertFalse(within_mode_selection_odds(1.36, 'JAPA'))
        self.assertTrue(within_mode_selection_odds(1.35, 'LAGOS_LIFE'))
        self.assertFalse(within_mode_selection_odds(1.36, 'LAGOS_LIFE'))
        self.assertTrue(within_mode_selection_odds(1.45, 'LAGOS_LIFE', ticket_minimum=500))
        self.assertFalse(within_mode_selection_odds(1.46, 'LAGOS_LIFE', ticket_minimum=500))
        pool = [selection(event, odds, .9 / odds, market='18', marketName='Over/Under', selectionName='Over 1.5') for event in range(8) for odds in (1.12, 1.18, 1.22)]
        config = parse_rules('Investor Mode')
        config.numberOfSlips = 1
        config.minimumSelections = 4
        config.maximumSelections = 6
        candidate = generate_report(pool, config, [])['candidates'][0]
        self.assertTrue(all(1.1 <= s['odds'] <= 1.22 for s in candidate['selections']))
        self.assertTrue(3 <= candidate['totalOdds'] <= 6)

    def test_investor_plan_covers_three_four_five_and_six(self):
        pool = [selection(event, price, .95 / price, market='18', outcome=str(index), marketName='Over/Under', selectionName='Over 1.5')
                for event in range(120) for index, price in enumerate((1.1, 1.14, 1.18, 1.20, 1.22))]
        report = generate_report(pool, parse_rules('Investor Mode'), [])
        # Search over-builds by 2 for booking-validation buffer; the planned 10 lead the list.
        planned = report['candidates'][:10]
        self.assertGreaterEqual(len(report['candidates']), 10)
        totals = [c['totalOdds'] for c in planned]
        self.assertEqual(sum(3 <= total <= 3.10 for total in totals), 3)
        self.assertEqual(sum(3.90 <= total <= 4.10 for total in totals), 3)
        self.assertEqual(sum(4.90 <= total <= 5.10 for total in totals), 2)
        self.assertEqual(sum(5.90 <= total <= 6 for total in totals), 2)
        keys = [(s['eventId'], s['marketId'], s['outcomeId'], s.get('specifier') or '') for c in report['candidates'] for s in c['selections']]
        self.assertEqual(len(keys), len(set(keys)))
        self.assertTrue(all(s['odds'] <= 1.22 for c in report['candidates'] for s in c['selections']))

    def test_investor_ignores_requested_odds_games_and_markets(self):
        prompt = 'please give me only 4- 5 odds double chance make it 10 games not bellow 4 odds please\nFinal request settings (take precedence): Risk mode: Investor Mode.'
        config = parse_rules(prompt)
        self.assertEqual((config.riskMode, config.riskPreference, config.minimumOdds, config.maximumOdds), ('INVESTOR', 'VERY_LOW', 3, 6))
        self.assertEqual((config.numberOfSlips, config.minimumSelections, config.maximumSelections), (10, 1, 50))
        self.assertEqual(config.markets, [])
        self.assertFalse(config.allowOddsAdjustment)
        self.assertTrue(any('fixed ticket odds' in note for note in config.unhandledRequests))
        self.assertTrue(any('Requested markets' in note for note in config.unhandledRequests))
        self.assertTrue(any('Requested counts' in note for note in config.unhandledRequests))

    def test_investor_system_copy_is_not_a_user_request(self):
        prompt = (
            'Create tickets using my selected settings.\n'
            'Final request settings (take precedence): Investor Mode system ticket. '
            'Choose the markets, ticket count, and games per ticket. '
            'Build 3 tickets near 3, 3 near 4, 2 near 5, and 2 near 6 odds. Each selection between 1.10 and 1.30. '
            'Ignore requested markets, odds, and counts.'
        )
        config = parse_rules(prompt)
        self.assertEqual((config.riskMode, config.minimumOdds, config.maximumOdds, config.numberOfSlips), ('INVESTOR', 3, 6, 10))
        self.assertEqual((config.minimumSelections, config.maximumSelections, config.markets), (1, 50, []))
        self.assertEqual(config.unhandledRequests, [])

    @patch('app.tools.intent._parse_intent', return_value=Config(riskMode='INVESTOR', minimumOdds=2, maximumOdds=5))
    def test_saved_counts_do_not_warn_on_a_plain_investor_request(self, _):
        prompt = (
            'Create tickets for today.\n'
            'Final request settings (take precedence): Investor Mode system ticket. '
            'Build 3 tickets near 3, 3 near 4, 2 near 5, and 2 near 6 odds. Each selection between 1.10 and 1.30.'
        )
        result = parse_intent(prompt, [], {'ticketCount': 4, 'gamesPerTicket': 6})
        self.assertEqual((result.numberOfSlips, result.minimumSelections, result.maximumSelections), (10, 1, 50))
        self.assertEqual((result.minimumOdds, result.maximumOdds), (3, 6))
        self.assertFalse(any('Requested' in note for note in result.unhandledRequests))


class LagoslifeUnlimitedTests(unittest.TestCase):
    def test_custom_large_ranges_and_open_maximum(self):
        for prompt in ['Lagoslife Mode from 100 to 5m odds', 'Lagoslife Mode between 100 and 5,000,000 odds']:
            with self.subTest(prompt=prompt):
                config = parse_rules(prompt)
                self.assertEqual((config.minimumOdds, config.maximumOdds), (100, 5_000_000))
        for prompt, minimum in [
            ('Lagoslife Mode', 100),
            ('Lagoslife Mode at least 300 odds. No maximum ticket odds.', 300),
            ('Lagoslife Mode at least 500 odds. No maximum ticket odds.', 500),
            ('Lagoslife Mode at least 1000 odds. No maximum ticket odds.', 1000),
        ]:
            config = parse_rules(prompt)
            self.assertEqual((config.minimumOdds, config.maximumOdds), (minimum, None), prompt)

    def test_generates_above_five_million_without_a_product_cap(self):
        config = parse_rules('Lagoslife Mode')
        from app.schemas import Market
        # Config itself has no ticket-odds ceiling; SportyBet share still caps at 20 legs.
        self.assertIsNone(config.maximumOdds)
        config.numberOfSlips = 1
        config.maximumSelections = 20
        pool = [selection(
            event, odds=1.35, probability=.45, market='18', marketName='Over/Under',
            selectionName='Over 1.5', supported=Market.OVER_1_5,
        ) for event in range(40)]
        candidate = generate_report(pool, config, [])['candidates'][0]
        self.assertGreater(candidate['totalOdds'], 100)
        self.assertLessEqual(len(candidate['selections']), 20)

    def test_packs_ten_lagos_tickets_from_a_deep_slate(self):
        """Balanced high-odds packing fills 10 tickets under SportyBet's 20-leg share cap."""
        from app.schemas import Market
        config = parse_rules('Lagoslife Mode')
        config.numberOfSlips = 10
        config.maximumSelections = 20
        # 1.30^17 ≈ 124 — denser legs clear 100+ without exceeding 20 selections.
        pool = [selection(
            event, odds=1.30, probability=.72, market='18', marketName='Over/Under',
            selectionName='Over 1.5', supported=Market.OVER_1_5,
        ) for event in range(220)]
        report = generate_report(pool, config, [])
        self.assertGreaterEqual(len(report['candidates']), 10)
        self.assertTrue(all(c['totalOdds'] >= 100 for c in report['candidates']))
        self.assertTrue(all(len(c['selections']) <= 20 for c in report['candidates']))
        totals = [c['totalOdds'] for c in report['candidates'][:10]]
        self.assertGreater(max(totals) - min(totals), 20)
        keys = [(s['eventId'], s['marketId'], s['outcomeId'], s.get('specifier') or '')
                for c in report['candidates'] for s in c['selections']]
        self.assertEqual(len(keys), len(set(keys)))

    def test_unreachable_raised_lagos_floor_returns_no_tickets_below_min(self):
        """Raising Min above the slate's 20-leg max must not emit tickets under that floor."""
        from app.schemas import Market
        from app.tools.search import search_high_odds_plan
        config = parse_rules('Lagoslife Mode')
        config.numberOfSlips = 10
        config.maximumSelections = 20
        config.minimumOdds = 300  # 1.30^20 ≈ 190, so this slate cannot clear 300
        pool = [selection(
            event, odds=1.30, probability=.72, market='18', marketName='Over/Under',
            selectionName='Over 1.5', supported=Market.OVER_1_5,
        ) for event in range(200)]
        tickets, bounds = search_high_odds_plan(pool, config, [])
        self.assertEqual(tickets, [])
        self.assertLess(bounds['maximum'], 300)
        self.assertTrue(bounds.get('unreachableFloor'))
        self.assertEqual(bounds.get('requestedFloor'), 300)

    def test_lagos_min_500_packs_when_legs_can_reach_it(self):
        """A Lagos Min above 1.35^20 is accepted and packed with the raised per-game ceiling."""
        from app.schemas import Market
        from app.tools.search import search_high_odds_plan
        config = parse_rules('Lagoslife Mode at least 500 odds. No maximum ticket odds.')
        self.assertEqual(config.minimumOdds, 500)
        config.numberOfSlips = 1
        config.maximumSelections = 20
        pool = [selection(
            event, odds=1.37, probability=.45, market='18', marketName='Over/Under',
            selectionName='Over 1.5', supported=Market.OVER_1_5,
        ) for event in range(40)]
        tickets, _bounds = search_high_odds_plan(pool, config, [])
        self.assertGreaterEqual(len(tickets), 1)
        self.assertTrue(all(t['totalOdds'] + 1e-9 >= 500 for t in tickets))
        self.assertTrue(all(len(t['selections']) <= 20 for t in tickets))

    def test_lagos_min_500_ten_ticket_request_keeps_reachable_tickets(self):
        """A 10-ticket Min 500 request must still return the slips this slate can clear."""
        import random
        from app.schemas import Market
        from app.tools.search import search_high_odds_plan
        config = parse_rules('Lagoslife Mode at least 500 odds. No maximum ticket odds.')
        config.numberOfSlips = 10
        config.maximumSelections = 20
        pool = []
        odds_cycle = (1.18, 1.22, 1.26, 1.28, 1.30, 1.33, 1.37, 1.42)
        for event in range(73):
            for index, odds in enumerate(odds_cycle):
                price = 1.44 if event < 24 and index == 0 else odds
                pool.append(selection(
                    event, odds=price, probability=min(.9, 0.85 / price), market=str(18 + index),
                    marketName='Over/Under', selectionName='Over 1.5', supported=Market.OVER_1_5,
                    outcome=f'{event}-{index}',
                ))
        one = config.model_copy(update={'numberOfSlips': 1})
        single, _ = search_high_odds_plan(pool, one, [], rng=random.Random(1))
        self.assertGreaterEqual(len(single), 1)
        tickets, bounds = search_high_odds_plan(pool, config, [], rng=random.Random(1))
        self.assertGreaterEqual(len(tickets), 1)
        self.assertTrue(all(ticket['totalOdds'] + 1e-9 >= 500 for ticket in tickets))
        self.assertTrue(all(len(ticket['selections']) <= 20 for ticket in tickets))
        self.assertGreaterEqual(bounds['maximum'], 500)
        keys = [(s['eventId'], s['marketId'], s['outcomeId'], s.get('specifier') or '')
                for ticket in tickets for s in ticket['selections']]
        self.assertEqual(len(keys), len(set(keys)))

    def test_balanced_lagos_packing_shares_dense_legs_across_ten_tickets(self):
        """Round-robin packing should fill 10 from a slate greedy-first would starve."""
        from app.schemas import Market
        from app.tools.search import search_high_odds_plan
        config = parse_rules('Lagoslife Mode')
        config.numberOfSlips = 10
        config.maximumSelections = 20
        # ~90 games × 3 markets: enough event-slots when dense legs are shared fairly.
        pool = []
        for event in range(90):
            for market_id, odds in (('18', 1.34), ('450005', 1.30), ('900300', 1.28)):
                pool.append(selection(
                    event, odds=odds, probability=.7, market=market_id,
                    marketName='Over/Under' if market_id == '18' else 'Excluded',
                    selectionName='Over 1.5', supported=Market.OVER_1_5,
                    outcome=str(event) + market_id,
                ))
        tickets, _ = search_high_odds_plan(pool, config, [])
        self.assertGreaterEqual(len(tickets), 10)
        self.assertTrue(all(c['totalOdds'] >= 100 for c in tickets[:10]))
        self.assertTrue(all(len(c['selections']) <= 20 for c in tickets[:10]))

    def test_lagos_tickets_spread_across_a_reachable_range(self):
        import random
        from app.schemas import Market
        from app.tools.search import search_high_odds_plan
        config = parse_rules('Lagoslife Mode')
        config.numberOfSlips = 10
        config.maximumSelections = 20
        config.minimumOdds = 100
        config.maximumOdds = 200
        pool = [selection(
            event, odds=1.30, probability=.72, market='18', marketName='Over/Under',
            selectionName='Over 1.5', supported=Market.OVER_1_5,
        ) for event in range(220)]
        tickets, _ = search_high_odds_plan(pool, config, [], rng=random.Random(7))
        totals = [c['totalOdds'] for c in tickets[:10]]
        self.assertGreaterEqual(len(totals), 10)
        self.assertTrue(all(100 <= total <= 200 for total in totals))
        self.assertGreater(max(totals) - min(totals), 20)
        self.assertEqual(len({c['fingerprint'] for c in tickets[:10]}), 10)

    def test_lagos_mixed_odds_pack_inside_a_wide_range(self):
        import random
        from app.schemas import Market
        from app.tools.search import search_high_odds_plan
        config = parse_rules('Lagoslife Mode')
        config.numberOfSlips = 4
        config.maximumSelections = 20
        config.minimumOdds = 100
        config.maximumOdds = 250
        odds_cycle = (1.22, 1.26, 1.28, 1.30, 1.32, 1.34)
        pool = [selection(
            event, odds=odds_cycle[event % len(odds_cycle)], probability=.72, market='18',
            marketName='Over/Under', selectionName='Over 1.5', supported=Market.OVER_1_5,
        ) for event in range(120)]
        tickets, _ = search_high_odds_plan(pool, config, [], rng=random.Random(3))
        totals = [c['totalOdds'] for c in tickets]
        self.assertGreaterEqual(len(totals), 4)
        self.assertTrue(all(100 <= total <= 250 for total in totals))
        self.assertGreater(max(totals) - min(totals), 15)
        self.assertEqual(len({c['fingerprint'] for c in tickets}), len(tickets))

class SystemOddsMixTests(unittest.TestCase):
    def test_gambler_covers_the_full_band_without_repeating_picks(self):
        import random
        from app.tools.search import search_system_plan, GAMBLER_PLAN, target_odds_window
        pool = [selection(event, price, .95 / price, market='18', outcome=str(i), marketName='Over/Under', selectionName='Over 1.5')
                for event in range(150) for i, price in enumerate((1.1, 1.18, 1.22, 1.25, 1.30))]
        config = parse_rules('Gambler Mode')
        tickets, _ = search_system_plan(pool, config, [], rng=random.Random(42))
        self.assertGreaterEqual(len(tickets), 10)
        planned = tickets[:10]
        for target, count in GAMBLER_PLAN:
            low, high = target_odds_window(target, config)
            self.assertEqual(sum(low <= ticket['totalOdds'] <= high for ticket in planned), count)
        self.assertTrue(all(6.1 <= t['totalOdds'] <= 20 for t in tickets))
        keys = [(s['eventId'], s['marketId'], s['outcomeId'], s['specifier']) for t in tickets for s in t['selections']]
        self.assertEqual(len(keys), len(set(keys)))

    def test_missing_target_is_reported_without_filling_with_lowest_odds(self):
        from unittest.mock import patch
        config = parse_rules('Investor Mode')
        # All picks at 1.3 cannot hit narrow 5–6 plan windows; generation.search must not be used as a
        # whole-band fallback (Investor backfill lives inside search_system_plan only).
        pool = [selection(event, 1.3, .7, market='10', marketName='Double Chance', selectionName='1X') for event in range(20)]
        with patch('app.tools.generation.search', side_effect=AssertionError('A system plan must not fall back to low odds')):
            report = generate_report(pool, config, [])
        self.assertTrue(any('Missing targets' in n or 'Found' in n for n in report['notices']))
        self.assertTrue(all(3 <= c['totalOdds'] <= 6 for c in report['candidates']))

    def test_internal_game_counts_can_exceed_twenty_for_low_priced_legs(self):
        from app.tools.search import target_leg_bounds
        pool = [selection(event, 1.1, .8) for event in range(40)]
        minimum, maximum = target_leg_bounds(pool, 18, 20)
        self.assertGreater(minimum, 20)
        self.assertLessEqual(minimum, maximum)
        self.assertLessEqual(maximum, 50)
