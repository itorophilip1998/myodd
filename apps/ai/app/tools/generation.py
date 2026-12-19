"""Build the generation report and apply expansion/fallback stages."""
from app.schemas import Config, ScoredSelection, Selection
from .selections import eligible, matches_preference, matches_related
from .search import (
    SPORTYBET_SHARE_MAX_LEGS,
    mode_plan,
    search,
    search_high_odds_plan,
    search_system_plan,
    target_leg_bounds,
    target_odds_window,
    uses_high_odds_plan,
    uses_system_plan,
)


def _high_odds_statsman_config(stage, config: Config) -> Config:
    """Japa / Lagos need long tickets, but SportyBet share rejects more than ~20 legs."""
    if config.riskMode not in ('JAPA', 'LAGOS_LIFE') or not stage:
        return config
    high = config.maximumOdds if config.maximumOdds is not None else 1e6
    least, most = target_leg_bounds(stage, config.minimumOdds, high)
    events = len({s.eventId for s in stage})
    least = max(config.minimumSelections, least)
    most = min(SPORTYBET_SHARE_MAX_LEGS, max(config.maximumSelections, most, least))
    if events:
        least = min(least, events, SPORTYBET_SHARE_MAX_LEGS)
        most = min(most, events, SPORTYBET_SHARE_MAX_LEGS)
    if least > most:
        least = most
    return config.model_copy(update={'minimumSelections': least, 'maximumSelections': most})


def generate_report(pool: list[ScoredSelection], config: Config, original: list[Selection], expansion_attempted=False):
    notices = list(config.unhandledRequests)
    original_ids = {s.eventId for s in original}
    filtered = [s for s in pool if eligible(s, config)]
    if config.fixtureMode == 'original_only' and original:
        filtered = [s for s in filtered if s.eventId in original_ids]
    elif config.fixtureMode == 'upcoming':
        filtered = [s for s in filtered if s.eventId not in original_ids]
    original_pool = [s for s in filtered if s.eventId in original_ids]
    available_original = len({s.eventId for s in original_pool})
    if original_ids and available_original < len(original_ids):
        notices.append(f'{available_original} of {len(original_ids)} original matches have eligible pre-match markets; unavailable matches were skipped.')
    preserve_blocked = False
    if config.preserveOriginalSelections and original:
        eligible_keys = {(s.eventId, s.marketId, s.outcomeId, s.specifier) for s in filtered}
        if not all((s.eventId, s.marketId, s.outcomeId, s.specifier) in eligible_keys for s in original):
            notices.append('Some original picks are unavailable or conflict with your hard filters; the keep-picks instruction was preserved.')
            filtered = []
            original_pool = []
            preserve_blocked = True
    preferences = bool(config.markets or config.marketRules or config.marketQueries)
    preferred = [s for s in filtered if matches_preference(s, config)]
    has_expansion = any(s.eventId not in original_ids for s in pool)
    # Search the exact requested market across fixtures before considering related alternatives.
    exact_stages = []
    if original and config.fixtureMode != 'upcoming':
        exact_stages.append([s for s in original_pool if matches_preference(s, config)] if preferences else original_pool)
    if config.fixtureMode != 'original_only' or not original:
        exact_stages.append(preferred if preferences else filtered)
    candidates, bounds = [], None
    if uses_system_plan(config):
        stage = preferred if preferences else filtered
        candidates, bounds = search_system_plan(stage, config, original)
        exact_stages = []
    high_odds_mode = uses_high_odds_plan(config)
    if high_odds_mode and exact_stages:
        stage = preferred if preferences else filtered
        candidates, bounds = search_high_odds_plan(stage, config, original)
        exact_stages = []
    for stage in exact_stages:
        scoped = _high_odds_statsman_config(stage, config) if high_odds_mode else config
        current, possible = search(
            stage, scoped, original,
            steer=high_odds_mode,
            attempt_limit=24000 if high_odds_mode else None,
        )
        if possible:
            bounds = possible
        if len(current) >= len(candidates):
            candidates = current
        if len(candidates) >= config.numberOfSlips:
            break
    needs_expansion = (len(candidates) < config.numberOfSlips and config.fixtureMode == 'adaptive'
                       and bool(original) and not has_expansion and not expansion_attempted and not preserve_blocked)
    if not needs_expansion and not candidates and not uses_system_plan(config) and not high_odds_mode:
        # Hard filtering already limits this pool to exact or locally verified related rules.
        fallback_stages = [original_pool] if original and config.fixtureMode != 'upcoming' else []
        if config.fixtureMode != 'original_only' or not original:
            fallback_stages.append(filtered)
        for stage in fallback_stages:
            current, possible = search(stage, config, original)
            if possible:
                bounds = possible
            if len(current) >= len(candidates):
                candidates = current
            if len(candidates) >= config.numberOfSlips:
                break
    if high_odds_mode and len(candidates) < config.numberOfSlips and not needs_expansion:
        # Second pass over the full filtered pool if preferred markets were too thin.
        extra, possible = search_high_odds_plan(filtered, config, original)
        if possible:
            bounds = possible
        if len(extra) > len(candidates):
            candidates = extra
    if config.allowOddsAdjustment and not needs_expansion and len(candidates) < config.numberOfSlips and not high_odds_mode:
        candidates, bounds = search(filtered, config, original, allow_nearest=True)
    used_market_fallback = any(not matches_preference(ScoredSelection.model_validate(s), config) for c in candidates for s in c['selections'])
    used_related = sum(matches_related(ScoredSelection.model_validate(s), config) for c in candidates for s in c['selections'])
    if used_related:
        notices.append(f'Used {used_related} draw-preserving alternatives for the same requested period: equal-score or no-goal selections. These are narrower bets, not the exact 1X2 Draw market.')
    if preferences and not preferred:
        notices.append('Requested markets or outcomes are not available in this fixture pool.'
                       + (' Only matching or draw-preserving alternatives for the same period were considered.' if config.relatedMarketRules else ' The market restriction was kept.' if config.marketPolicy == 'only' else ' Other available markets were considered.'))
    elif used_market_fallback and not used_related:
        notices.append('Other markets were used where preferred markets could not produce enough combinations.')
    expanded_events = {s['eventId'] for c in candidates for s in c['selections']} - original_ids
    if original_ids and expanded_events:
        notices.append(f'Added {len(expanded_events)} upcoming matches to reach the requested odds or variety.')
    if any(s['modelVersion'] == 'odds-raw-v1' for c in candidates for s in c['selections']):
        notices.append('Specialty markets were ranked using bookmaker-implied estimates.')
    if any(s['modelVersion'] == 'odds-interval-v1' for c in candidates for s in c['selections']):
        notices.append('Interval results use margin-adjusted bookmaker probabilities, not a trained guarantee of match outcomes.')
    if high_odds_mode:
        candidates = [
            candidate for candidate in candidates
            if candidate['totalOdds'] + 1e-9 >= config.minimumOdds
            and (config.maximumOdds is None or candidate['totalOdds'] <= config.maximumOdds + 1e-9)
        ]
    adjusted = any(c['totalOdds'] < config.minimumOdds or (config.maximumOdds is not None and c['totalOdds'] > config.maximumOdds) for c in candidates)
    effective = config.model_copy(deep=True)
    if adjusted and config.allowOddsAdjustment and not high_odds_mode:
        effective.minimumOdds = min(config.minimumOdds, *(c['totalOdds'] for c in candidates))
        effective.maximumOdds = max(config.maximumOdds, *(c['totalOdds'] for c in candidates)) if config.maximumOdds is not None else None
        notices.append(f'Used your nearest-odds option: returned totals span {min(c["totalOdds"] for c in candidates):g}–{max(c["totalOdds"] for c in candidates):g}.')
    elif adjusted:
        candidates = [
            candidate for candidate in candidates
            if candidate['totalOdds'] + 1e-9 >= config.minimumOdds
            and (config.maximumOdds is None or candidate['totalOdds'] <= config.maximumOdds + 1e-9)
        ]
    if uses_system_plan(config) and len(candidates) < config.numberOfSlips:
        if config.riskMode == 'GOALS_DESK_V2':
            soft = (bounds or {}).get('goalsDeskSoftFloor') if isinstance(bounds, dict) else None
            soft_bit = (' ' + ' '.join(soft)) if soft else ''
            notices.append(
                'Goals Desk v2 lane plan (O1.5 lane incl. Asian Over 2 at 3–5; O2.5 lane at 4–6; lanes never mixed). '
                f'Found {len(candidates)} of {config.numberOfSlips}; missing targets could not be filled within the available markets and search budget.'
                f'{soft_bit}'
            )
        elif config.riskMode == 'GGSP_V11':
            eligible_events = len({s.eventId for s in filtered})
            notices.append(
                'GGSP v1.1 fills the 3–4 band with unique matches only (a ~3.0 ticket needs ~4–6 CLEAN legs). '
                f'CLEAN pool had {eligible_events} games; found {len(candidates)} of {config.numberOfSlips}. '
                'Widen the match day or wait for a deeper CLEAN slate to fill more tickets.'
            )
        else:
            grouped = []
            for target, count in mode_plan(config):
                low, high = target_odds_window(target, config)
                got = sum(1 for c in candidates if low <= c['totalOdds'] <= high)
                grouped.append(f'{got} of {count} at {target:g}')
            notices.append(f'{config.riskMode.title()} mixed-odds plan (' + ', '.join(grouped) + '). Missing targets could not be filled within the available markets and search budget; no out-of-band tickets were added.')
    elif high_odds_mode and len(candidates) < config.numberOfSlips:
        eligible_events = len({s.eventId for s in filtered})
        mode_label = (config.riskMode or '').replace('_', ' ').title()
        notices.append(
            f'{mode_label} packed {len(candidates)} of {config.numberOfSlips} '
            f'long tickets from {eligible_events} Statsman-eligible games (floor {config.minimumOdds:g}+, ≤20 legs). '
            'Widen the date range or wait for a deeper eligible slate — listing size alone is not enough after pick gates.'
        )
    if high_odds_mode and isinstance(bounds, dict) and bounds.get('unreachableFloor'):
        notices.append(
            f'Requested ticket odds from {bounds.get("requestedFloor", config.minimumOdds):g}+ could not be reached '
            f'with this slate (pool max ~{bounds.get("maximum", "?")}). '
            'Change the match days or lower Min. Tickets below the requested floor were not created.'
        )
    if len(candidates) < config.numberOfSlips:
        notices.append(f'Found {len(candidates)} of {config.numberOfSlips} requested unique combinations within the search budget.')
    if not candidates and bounds:
        notices.append(f'The eligible pool has theoretical odds bounds of {bounds["minimum"]:g}–{bounds["maximum"]:g} under your selection limits; intermediate totals are not guaranteed.')
        if bounds.get('maximum') is not None and config.minimumOdds > bounds['maximum'] + 1e-9:
            notices.append(
                f'Requested ticket odds from {config.minimumOdds:g}+ could not be reached with this slate '
                f'(pool max ~{bounds["maximum"]:g}). Change the match days or lower Min.'
            )
    for candidate in candidates:
        for field in ('_rank', '_preferred', '_original', '_distance'):
            candidate.pop(field, None)
    return {'candidates': candidates, 'notices': list(dict.fromkeys(notices)), 'needsExpansion': needs_expansion,
            'effectiveConfig': effective.model_dump(mode='json'),
            'diagnostics': {'requestedSlips': config.numberOfSlips, 'foundSlips': len(candidates),
                            'eligibleEvents': len({s.eventId for s in filtered}), 'preferredSelections': len(preferred),
                            'selectionPool': len(filtered), 'oddsBounds': bounds}}


def generate(pool, config, original):
    return generate_report(pool, config, original)['candidates']
