"""Bounded ticket combination search, diversity ranking and Investor allocation."""
import math
import random
import re

from .selections import event_choices, fingerprint, match_key, matches_preference, selection_key, unique_ticket
from .statsman_picks import (
    STATSMAN_ENGINE_MODES,
    is_excluded_goals_leg,
    is_statsman_count_leg,
    is_statsman_goals_leg,
    statsman_search_boost,
)


def varied_candidates(candidates, config, rng, limit, ceiling, repeatable=(), unique_matches=False):
    """Spread tickets across randomized targets; rank quality within each target.

    A pick (event, market, outcome, line) is used on at most one ticket.
    `repeatable` keys, such as pinned original selections, may appear again.
    When `unique_matches` is set, the same fixture (home/away) cannot appear on two tickets.
    """
    remaining = list(candidates)
    count = min(limit, len(remaining))
    if not count:
        return []
    repeatable = set(repeatable)
    low, high = math.log(config.minimumOdds), math.log(max(config.minimumOdds, ceiling))
    targets = [low + (index + rng.random()) / count * (high - low) for index in range(count)]
    rng.shuffle(targets)
    picked = []
    used_keys, used_events, used_matches = set(), set(), set()
    def fresh(candidate):
        return {selection_key(s) for s in candidate['selections']} - repeatable
    def ticket_matches(candidate):
        return {match_key(s) for s in candidate['selections']}
    for target in targets:
        compatible = [candidate for candidate in remaining if not (fresh(candidate) & used_keys)]
        if unique_matches:
            compatible = [candidate for candidate in compatible if not (ticket_matches(candidate) & used_matches)]
        if not compatible:
            break
        candidate = max(compatible, key=lambda c: (
            -len({s['eventId'] for s in c['selections']} & used_events), c['_preferred'],
            -abs(math.log(c['totalOdds']) - target), c['_original'], c['_rank']))
        picked.append(candidate)
        used_keys.update(fresh(candidate))
        used_events.update(s['eventId'] for s in candidate['selections'])
        used_matches.update(ticket_matches(candidate))
        remaining.remove(candidate)
    return picked


INVESTOR_PLAN = ((3.0, 3), (4.0, 3), (5.0, 2), (6.0, 2))
# Week-range Over 1.5 Machine: fill across 4–6 (no near-2 shortfall band).
OVER15_PLAN = ((4.0, 4), (5.0, 4), (6.0, 2))
# Goals Desk: O1.5 lane (O1.5 + Asian O2) at 3–5; O2.5 lane at 4–6. Never mix the two lanes.
GOALS_DESK_PLAN = ((3.0, 4), (4.0, 4), (5.0, 2))  # notice fallback only; search uses lane bands
# GGSP notice fallback only — search uses the full 3–4 band (see search_ggsp_plan).
GGSP_PLAN = ((3.0, 4), (3.5, 3), (4.0, 3))
GAMBLER_PLAN = tuple((round(6.1 + i * (20 - 6.1) / 9, 2), 1) for i in range(10))
SYSTEM_ODDS_SPAN = 0.10
OVER15_ODDS = (4.0, 6.0)
GOALS_DESK_ODDS = (3.0, 6.0)
GGSP_ODDS = (3.0, 4.0)
# SportyBet share/create rejects slips above this many legs (Lagos was packing 28–33 and failing).
SPORTYBET_SHARE_MAX_LEGS = 20


def uses_system_plan(config) -> bool:
    """Internal system plans cover the complete selected mode band."""
    if config.fixtureMode == 'original_only' or config.preserveOriginalSelections:
        return False
    if config.numberOfSlips != 10:
        return False
    if config.riskMode == 'OVER15_MACHINE':
        return (config.minimumOdds, config.maximumOdds) == OVER15_ODDS
    if config.riskMode == 'GOALS_DESK_V2':
        return (config.minimumOdds, config.maximumOdds) == GOALS_DESK_ODDS
    if config.riskMode == 'GGSP_V11':
        return (config.minimumOdds, config.maximumOdds) == GGSP_ODDS
    if config.riskMode == 'INVESTOR':
        return (config.minimumOdds, config.maximumOdds) == (3, 6)
    if config.riskMode == 'GAMBLER':
        return (config.minimumOdds, config.maximumOdds) == (6.1, 20)
    return False


def uses_high_odds_plan(config) -> bool:
    """Japa / Lagos pack long tickets; random search almost never fills 10."""
    return config.riskMode in ('JAPA', 'LAGOS_LIFE') and not config.preserveOriginalSelections


def _legs_to_clear_floor(odds_desc: list[float], floor: float, leg_cap: int) -> int | None:
    """Fewest densest legs whose product reaches floor, or None if impossible within leg_cap."""
    product = 1.0
    for index, odds in enumerate(odds_desc[:leg_cap]):
        product *= float(odds)
        if product + 1e-9 >= floor:
            return index + 1
    return None


def _typical_legs_to_clear_floor(event_odds: list[float], floor: float, leg_cap: int) -> int:
    """Legs needed at a typical (median) event price, so capacity is not overstated."""
    if not event_odds:
        return leg_cap
    typical = sorted(event_odds)[len(event_odds) // 2]
    product = 1.0
    for index in range(leg_cap):
        product *= float(typical)
        if product + 1e-9 >= floor:
            return index + 1
    return leg_cap


def search_high_odds_plan(pool, config, original, rng=None):
    """Balance dense legs across tickets so early slips do not starve later ones.

    Lagos/Japa must clear 100+ (or 20+) with ≤20 SportyBet legs. A greedy first-ticket
    grab of every 1.30+ leg left only ~6 of 10 fillable; deal one leg at a time to the
    neediest ticket instead. After the floor, steer each ticket toward its own target
    so totals spread across the requested range instead of clustering.

    A high Min such as 500 can still starve every ticket if the same dense legs are
    split across 10 slips. When that happens, pack fewer simultaneous tickets and
    keep the reachable slips instead of returning none.
    """
    rng = rng or random.Random()
    events = event_choices(pool, config)
    if not events:
        return [], None
    leg_cap = min(SPORTYBET_SHARE_MAX_LEGS, max(2, int(config.maximumSelections or SPORTYBET_SHARE_MAX_LEGS)))
    max_event_odds = sorted((max(s.odds for s in options) for options in events.values()), reverse=True)
    min_event_odds = sorted(min(s.odds for s in options) for options in events.values())
    upper_bound = math.prod(max_event_odds[:min(leg_cap, len(max_event_odds))])
    lower_bound = math.prod(min_event_odds[:1]) if min_event_odds else 1.0
    bounds = {'minimum': round(lower_bound, 2), 'maximum': round(min(upper_bound, 1e12), 2)}
    # Honor the requested floor. If this slate cannot reach it, return nothing below Min.
    if upper_bound + 1e-9 < config.minimumOdds:
        bounds = {
            **bounds,
            'requestedFloor': round(config.minimumOdds, 2),
            'unreachableFloor': True,
        }
        return [], bounds
    if config.maximumOdds is not None and lower_bound > config.maximumOdds + 1e-9:
        return [], bounds

    working = config
    pack_floor = float(working.minimumOdds)
    ceiling = working.maximumOdds if working.maximumOdds is not None else upper_bound
    ceiling = min(float(ceiling), upper_bound)
    # Booking buffer only when the slate has spare depth — otherwise +3 starves every ticket
    # below the floor (e.g. 220×1.30 across 13 tickets → 17 legs ≈ 86 < 100).
    dense_legs = _legs_to_clear_floor(max_event_odds, pack_floor, leg_cap) or leg_cap
    typical_legs = _typical_legs_to_clear_floor(max_event_odds, pack_floor, leg_cap)
    legs_needed = max(dense_legs, typical_legs)
    selection_count = sum(len(options) for options in events.values())
    unique_capacity = max(1, len(events) // max(1, legs_needed))
    selection_capacity = max(1, selection_count // max(1, legs_needed))
    # Prefer unique matches only when the slate can still fill the requested tickets.
    prefer_unique_matches = unique_capacity >= max(1, working.numberOfSlips)
    capacity = unique_capacity if prefer_unique_matches else selection_capacity
    requested = min(working.numberOfSlips, capacity)

    def candidate_from_ticket(ticket, product):
        rounded = round(product, 2)
        if len(ticket) < 2 or rounded + 1e-9 < working.minimumOdds:
            return None
        if working.maximumOdds is not None and rounded > working.maximumOdds + 1e-9:
            return None
        if not unique_ticket(ticket):
            return None
        joint_log = sum(math.log(max(.000001, s.probability)) for s in ticket)
        return {
            'selections': [s.model_dump(mode='json') for s in ticket],
            'totalOdds': rounded,
            'slipScore': round(math.exp(joint_log) * 100, 8),
            'fingerprint': fingerprint(ticket),
            '_rank': joint_log,
            '_preferred': 1.0,
            '_original': 0.0,
            '_goals': sum(1 for s in ticket if is_statsman_goals_leg(s)) / len(ticket),
        }

    def pack_batch(pack_want: int, blocked: set, used_matches_global: set):
        tickets: list[list] = [[] for _ in range(pack_want)]
        products = [1.0] * pack_want
        used_events = [set() for _ in range(pack_want)]
        log_low = math.log(max(working.minimumOdds, 1.01))
        log_high = math.log(max(working.minimumOdds, ceiling, 1.01))
        if pack_want and log_high - log_low > 1e-9:
            targets = [
                math.exp(log_low + (index + rng.random()) / pack_want * (log_high - log_low))
                for index in range(pack_want)
            ]
            rng.shuffle(targets)
        else:
            targets = [working.minimumOdds] * pack_want

        def unused_match_available() -> bool:
            if not prefer_unique_matches:
                return False
            for options in events.values():
                if options and match_key(options[0]) not in used_matches_global:
                    return True
            return False

        def remaining_event_caps(ticket_idx: int, skip_used_matches: bool) -> list[tuple]:
            caps = []
            for eid, options in events.items():
                if eid in used_events[ticket_idx]:
                    continue
                if skip_used_matches and options and match_key(options[0]) in used_matches_global:
                    continue
                usable = [float(s.odds) for s in options if selection_key(s) not in blocked]
                if usable:
                    caps.append((eid, max(usable)))
            caps.sort(key=lambda item: item[1], reverse=True)
            return caps

        def floor_reachable(ticket_idx: int, nxt: float, event_id, caps: list[tuple]) -> bool:
            if nxt + 1e-9 >= pack_floor:
                return True
            rem = leg_cap - len(tickets[ticket_idx]) - 1
            if rem <= 0:
                return False
            others = [odds for eid, odds in caps if eid != event_id]
            if len(others) < rem:
                return False
            return nxt * math.prod(others[:rem]) + 1e-9 >= pack_floor

        def best_available(ticket_idx: int, aiming: float, clearing_floor: bool):
            best = None
            best_key = None
            skip_used_matches = unused_match_available()
            caps = remaining_event_caps(ticket_idx, skip_used_matches)
            slots = max(1, leg_cap - len(tickets[ticket_idx]))
            want_leg = (max(aiming, pack_floor) / max(products[ticket_idx], 1e-9)) ** (1 / slots)
            reachable = []
            fallback = []
            for eid, options in events.items():
                if eid in used_events[ticket_idx]:
                    continue
                if skip_used_matches and match_key(options[0]) in used_matches_global:
                    continue
                for s in options:
                    if selection_key(s) in blocked:
                        continue
                    nxt = products[ticket_idx] * float(s.odds)
                    if working.maximumOdds is not None and nxt > working.maximumOdds + 1e-9:
                        continue
                    if (
                        not clearing_floor
                        and products[ticket_idx] + 1e-9 >= working.minimumOdds
                        and abs(math.log(max(nxt, 1.01)) - math.log(max(aiming, 1.01)))
                        > abs(math.log(max(products[ticket_idx], 1.01)) - math.log(max(aiming, 1.01))) + 1e-9
                    ):
                        continue
                    keeps_floor = floor_reachable(ticket_idx, nxt, eid, caps)
                    if clearing_floor:
                        key = (
                            1 if keeps_floor else 0,
                            -abs(math.log(max(float(s.odds), 1.01)) - math.log(max(want_leg, 1.01))),
                            float(s.probability or 0) * statsman_search_boost(s),
                            1.0 if is_statsman_goals_leg(s) else 0.0,
                            rng.random(),
                        )
                    else:
                        # After the floor, prefer the leg that lands closest to this ticket's target.
                        key = (
                            -abs(math.log(max(nxt, 1.01)) - math.log(max(aiming, 1.01))),
                            float(s.probability or 0) * statsman_search_boost(s),
                            1.0 if is_statsman_goals_leg(s) else 0.0,
                            rng.random(),
                        )
                    (reachable if keeps_floor or not clearing_floor else fallback).append((key, s))
            pool_for_pick = reachable or fallback
            for key, candidate in pool_for_pick:
                if best_key is None or key > best_key:
                    best, best_key = candidate, key
            return best

        def deal(ticket_idx: int, pick) -> None:
            tickets[ticket_idx].append(pick)
            used_events[ticket_idx].add(pick.eventId)
            used_matches_global.add(match_key(pick))
            products[ticket_idx] *= float(pick.odds)
            blocked.add(selection_key(pick))

        # Phase 1: clear the requested floor while steering toward each ticket's own target.
        while True:
            needy = [
                i for i in range(pack_want)
                if products[i] + 1e-9 < pack_floor and len(tickets[i]) < leg_cap
            ]
            if not needy:
                break
            needy.sort(key=lambda i: (products[i], len(tickets[i])))
            progressed = False
            for i in needy:
                pick = best_available(i, max(targets[i], pack_floor), clearing_floor=True)
                if pick is None:
                    continue
                nxt = products[i] * float(pick.odds)
                if working.maximumOdds is not None and nxt > working.maximumOdds + 1e-9:
                    continue
                deal(i, pick)
                progressed = True
            if not progressed:
                break

        # Phase 2: keep dealing toward each ticket's own target so totals do not cluster at Min.
        while True:
            needy = [
                i for i in range(pack_want)
                if products[i] + 1e-9 >= pack_floor
                and products[i] + 1e-9 < targets[i]
                and len(tickets[i]) < leg_cap
            ]
            if not needy:
                break
            needy.sort(key=lambda i: (products[i] / max(targets[i], 1.01), len(tickets[i])))
            progressed = False
            for i in needy:
                pick = best_available(i, targets[i], clearing_floor=False)
                if pick is None:
                    continue
                nxt = products[i] * float(pick.odds)
                if working.maximumOdds is not None and nxt > working.maximumOdds + 1e-9:
                    continue
                deal(i, pick)
                progressed = True
            if not progressed:
                break

        found = []
        for ticket, product in zip(tickets, products):
            candidate = candidate_from_ticket(ticket, product)
            if candidate:
                found.append(candidate)
        return found

    def remember(found_tickets):
        blocked_keys = {
            (s['eventId'], s['marketId'], s['outcomeId'], s.get('specifier') or '')
            for candidate in found_tickets for s in candidate['selections']
        }
        used_matches = {
            match_key(s) for candidate in found_tickets for s in candidate['selections']
        }
        return blocked_keys, used_matches

    found = []
    # Try the requested width first, then shrink the simultaneous pack. Splitting a
    # 500+ floor across too many tickets can leave every slip short even when fewer
    # tickets would clear Min from the same slate.
    if requested:
        for want in range(requested, 0, -1):
            trial = pack_batch(want, set(), set())
            if len(trial) > len(found):
                found = trial
            if len(found) >= requested:
                break
    blocked, used_matches_global = remember(found)
    leftover_events = len({
        s.eventId for s in pool
        if selection_key(s) not in blocked and (not prefer_unique_matches or match_key(s) not in used_matches_global)
    })
    extra_want = min(3, max(0, leftover_events // max(1, legs_needed)), max(0, capacity - len(found)))
    if extra_want and len(found) >= min(requested, working.numberOfSlips):
        found.extend(pack_batch(extra_want, blocked, used_matches_global))
        blocked, used_matches_global = remember(found)

    pack_want = min(working.numberOfSlips + 3, max(len(found), requested, working.numberOfSlips))
    # Finish leftover tickets one at a time so unused dense legs can still clear Min.
    while found and len(found) < pack_want:
        blocked_before, matches_before = set(blocked), set(used_matches_global)
        extra = pack_batch(1, blocked, used_matches_global)
        if not extra:
            # A failed ticket must not keep the picks it consumed.
            blocked, used_matches_global = blocked_before, matches_before
            break
        found.extend(extra)
        blocked, used_matches_global = remember(found)

    if len(found) >= pack_want:
        return found[:pack_want], bounds

    # Last resort only when packing found nothing: random search is a poor high-floor filler
    # and must not rewrite the slate's theoretical odds bounds.
    remaining = [s for s in pool if selection_key(s) not in blocked]
    if remaining and not found:
        remaining_events = event_choices(remaining, working)
        remaining_max = sorted((max(s.odds for s in options) for options in remaining_events.values()), reverse=True)
        remaining_upper = math.prod(remaining_max[:min(leg_cap, len(remaining_max))]) if remaining_max else 0.0
        if remaining_upper + 1e-9 >= working.minimumOdds:
            least, most = target_leg_bounds(remaining, working.minimumOdds, working.maximumOdds or 1e6)
            events_left = len({s.eventId for s in remaining})
            least = min(max(least, 2), events_left, leg_cap) if events_left else least
            most = min(max(most, least), events_left, leg_cap) if events_left else min(most, leg_cap)
            scoped = working.model_copy(update={
                'numberOfSlips': pack_want,
                'minimumSelections': least,
                'maximumSelections': most,
            })
            extra, _possible = search(
                remaining, scoped, original, rng=rng, blocked=blocked, steer=True, attempt_limit=8000,
            )
            extra = [
                candidate for candidate in extra
                if candidate['totalOdds'] + 1e-9 >= working.minimumOdds
                and (working.maximumOdds is None or candidate['totalOdds'] <= working.maximumOdds + 1e-9)
            ]
            found.extend(extra)
    if len(found) > pack_want:
        found = varied_candidates(found, working, rng, pack_want, ceiling)
    return found[:pack_want], bounds


def mode_plan(config):
    if config.riskMode == 'GAMBLER':
        return GAMBLER_PLAN
    if config.riskMode == 'OVER15_MACHINE':
        return OVER15_PLAN
    if config.riskMode == 'GOALS_DESK_V2':
        return GOALS_DESK_PLAN
    if config.riskMode == 'GGSP_V11':
        return GGSP_PLAN
    return INVESTOR_PLAN


def _unique_matches_for(config) -> bool:
    """Over 1.5 Machine / GGSP never reuse the same fixture across tickets in one generation."""
    return config.riskMode in ('OVER15_MACHINE', 'GGSP_V11')


def _goals_total_line(selection) -> float | None:
    specifier = getattr(selection, 'specifier', None) or (selection.get('specifier') if isinstance(selection, dict) else '') or ''
    name = getattr(selection, 'selectionName', None) or (selection.get('selectionName') if isinstance(selection, dict) else '') or ''
    for part in specifier.split('|'):
        if part.startswith('total='):
            try:
                return float(part.split('=', 1)[1])
            except ValueError:
                return None
    match = re.search(r'(\d+(?:\.\d+)?)', name)
    return float(match.group(1)) if match else None


def _goals_desk_lane_pool(pool, line: float):
    return [s for s in pool if (got := _goals_total_line(s)) is not None and abs(got - line) < 1e-6]


def _unique_event_product(pool) -> float:
    """Max combined odds using one pick per event (the priced leg already chosen)."""
    by_event: dict[str, float] = {}
    for selection in pool:
        by_event[selection.eventId] = max(by_event.get(selection.eventId, 0.0), float(selection.odds))
    if not by_event:
        return 0.0
    product = 1.0
    for odds in by_event.values():
        product *= odds
    return product


def _goals_desk_lane_band(lane_pool, nominal_low: float, nominal_high: float) -> tuple[float, float, str | None]:
    """Keep nominal 3–5 / 4–6 when the slate can fill it; otherwise drop the floor to the pool product.

    Short O1.5 legs (~1.15–1.25) need 5–6 uniques to clear 3.0. A thin desk day often only
    clears 3–4 SportyBet legs after Flashscore + pace gates — without this, search returns 0.
    """
    product = _unique_event_product(lane_pool)
    if product <= 1.0:
        return nominal_low, nominal_high, None
    if product + 1e-9 >= nominal_low:
        return nominal_low, nominal_high, None
    # Soft floor must stay ≤ pool product (max(1.5, …) used to block ultra-thin 1.1–1.4 products).
    soft_low = max(1.1, round(product * 0.98, 2))
    soft_high = max(nominal_high, round(product * 1.02, 2))
    note = (
        f'Goals Desk lane soft-floor {soft_low:g}–{soft_high:g} '
        f'(pool product {product:.2f} < nominal {nominal_low:g}).'
    )
    return soft_low, soft_high, note


def search_goals_desk_plan(pool, config, original, rng=None):
    """O1.5 lane (Over 1.5 + Asian Over 2) at 3–5, then O2.5 lane at 4–6. Never mix lanes."""
    rng = rng or random.Random()
    blocked = set()
    found = []
    bounds = None
    # Asian Over 2 converted from cheap O1.5 stays in the same O1.5 ticket lane.
    o15_lane = _goals_desk_lane_pool(pool, 1.5) + _goals_desk_lane_pool(pool, 2.0)
    o25_lane = _goals_desk_lane_pool(pool, 2.5)
    lanes = (
        (o15_lane, 3.0, 5.0),
        (o25_lane, 4.0, 6.0),
    )
    soft_notes: list[str] = []
    for lane_pool, nominal_low, nominal_high in lanes:
        need = config.numberOfSlips - len(found)
        if need <= 0 or not lane_pool:
            continue
        band_low, band_high, soft_note = _goals_desk_lane_band(lane_pool, nominal_low, nominal_high)
        if soft_note:
            soft_notes.append(soft_note)
        least, most = target_leg_bounds(lane_pool, band_low, band_high)
        # Thin soft-floor days: allow using every unique leg on one ticket.
        events = len({s.eventId for s in lane_pool})
        if soft_note:
            least = max(1, min(least, events))
            most = max(most, events)
        scoped = config.model_copy(update={
            'numberOfSlips': need, 'minimumOdds': band_low, 'maximumOdds': band_high,
            'minimumSelections': least, 'maximumSelections': most,
        })
        tickets, possible = search(
            lane_pool, scoped, original, rng=rng, blocked=blocked, steer=True, attempt_limit=16000,
        )
        if possible:
            bounds = possible
        found.extend(tickets)
        for ticket in tickets:
            blocked.update(selection_key(s) for s in ticket['selections'])
    # Stash soft-floor notes on bounds dict so generate_report can surface them if needed.
    if soft_notes and isinstance(bounds, dict):
        bounds = {**bounds, 'goalsDeskSoftFloor': soft_notes}
    elif soft_notes and bounds is None:
        bounds = {'goalsDeskSoftFloor': soft_notes}
    return found[:config.numberOfSlips], bounds

def search_ggsp_plan(pool, config, original, rng=None):
    """Fill up to 10 tickets across the full 3–4 band; never reuse a fixture.

    Unlike Investor/Over15 sliced targets (±0.10), GGSP needs the whole band — CLEAN
    O1.5 pools are thin and each ~3.0 ticket burns 5–10 unique games.
    """
    rng = rng or random.Random()
    band_low, band_high = GGSP_ODDS
    least, most = target_leg_bounds(pool, band_low, band_high)
    scoped = config.model_copy(update={
        'numberOfSlips': config.numberOfSlips,
        'minimumOdds': band_low,
        'maximumOdds': band_high,
        'minimumSelections': least,
        'maximumSelections': most,
    })
    return search(
        pool, scoped, original, rng=rng, steer=True, attempt_limit=16000, unique_matches=True,
    )


def target_odds_window(target: float, config=None) -> tuple[float, float]:
    minimum, maximum = (config.minimumOdds, config.maximumOdds) if config else (3., 6.)
    return max(minimum, target - SYSTEM_ODDS_SPAN), min(maximum, target + SYSTEM_ODDS_SPAN)


def target_leg_bounds(pool, low: float, high: float) -> tuple[int, int]:
    prices = [s.odds for s in pool if s.odds > 1]
    if not prices:
        return 1, 50
    cheapest, dearest = min(prices), max(prices)
    minimum = 1
    while dearest ** minimum < low and minimum < 50:
        minimum += 1
    maximum = minimum
    while cheapest ** (maximum + 1) <= high and maximum < 50:
        maximum += 1
    return minimum, maximum


def search_system_plan(pool, config, original, rng=None):
    if config.riskMode == 'GOALS_DESK_V2':
        return search_goals_desk_plan(pool, config, original, rng=rng)
    if config.riskMode == 'GGSP_V11':
        return search_ggsp_plan(pool, config, original, rng=rng)
    rng = rng or random.Random()
    blocked = set()
    used_matches = set()
    remaining_pool = list(pool)
    found = []
    bounds = None
    unique_matches = _unique_matches_for(config)
    # Over-build by 2 so final bookmaker validation can drop a few without ending at 8/10.
    want = config.numberOfSlips + (2 if config.riskMode in ('INVESTOR', 'GAMBLER') else 0)
    for target, count in mode_plan(config):
        need = min(count, want - len(found))
        if need <= 0:
            break
        if unique_matches and used_matches:
            remaining_pool = [s for s in remaining_pool if match_key(s) not in used_matches]
        low, high = target_odds_window(target, config)
        least, most = target_leg_bounds(remaining_pool, low, high)
        scoped = config.model_copy(update={
            'numberOfSlips': need, 'minimumOdds': low, 'maximumOdds': high,
            'minimumSelections': least, 'maximumSelections': most,
        })
        tickets, possible = search(
            remaining_pool, scoped, original, rng=rng, blocked=blocked, steer=True,
            attempt_limit=22000, unique_matches=unique_matches,
        )
        if possible:
            bounds = possible
        found.extend(tickets)
        for ticket in tickets:
            blocked.update(selection_key(s) for s in ticket['selections'])
            used_matches.update(match_key(s) for s in ticket['selections'])
    # Investor / Gambler: fill leftovers (incl. validation buffer) across the mode band.
    if config.riskMode in ('INVESTOR', 'GAMBLER') and len(found) < want:
        need = want - len(found)
        band_low, band_high = (3.0, 6.0) if config.riskMode == 'INVESTOR' else (6.1, 20.0)
        least, most = target_leg_bounds(remaining_pool, band_low, band_high)
        scoped = config.model_copy(update={
            'numberOfSlips': need, 'minimumOdds': band_low, 'maximumOdds': band_high,
            'minimumSelections': least, 'maximumSelections': most,
        })
        extra, possible = search(
            remaining_pool, scoped, original, rng=rng, blocked=blocked, steer=True,
            attempt_limit=22000, unique_matches=unique_matches,
        )
        if possible:
            bounds = possible
        found.extend(extra)
        for ticket in extra:
            blocked.update(selection_key(s) for s in ticket['selections'])
    return found[:want], bounds


def search(pool, config, original, allow_nearest=False, rng=None, blocked=(), steer=False, attempt_limit=None, unique_matches=None):
    events = event_choices(pool, config)
    if len(events) < config.minimumSelections:
        return [], None
    if unique_matches is None:
        unique_matches = _unique_matches_for(config)
    original_ids = {s.eventId for s in original}
    original_keys = {(s.eventId, s.marketId, s.outcomeId, s.specifier) for s in original}
    if config.preserveOriginalSelections:
        for event in original_ids:
            events[event] = [s for s in pool if (s.eventId, s.marketId, s.outcomeId, s.specifier) in original_keys and s.eventId == event]
        if any(not events[event] for event in original_ids) or len(original_keys) != len(original_ids):
            return [], None
    original_fingerprint = fingerprint(original) if original else None
    rng = rng or random.Random()
    maximum = min(config.maximumSelections, len(events))
    minimum = max(config.minimumSelections, len(original_ids)) if config.preserveOriginalSelections else config.minimumSelections
    if minimum > maximum:
        return [], None
    blocked = set(blocked)
    event_ids = [event for event in sorted(events) if any(selection_key(s) not in blocked for s in events[event])]
    maximum = min(maximum, len(event_ids))
    if minimum > maximum:
        return [], None
    results = {}
    nearest = {}
    max_event_odds = sorted((max(s.odds for s in options) for options in events.values()), reverse=True)
    upper_bound = math.prod(max_event_odds[:maximum])
    min_event_odds = sorted(min(s.odds for s in options) for options in events.values())
    lower_bound = math.prod(min_event_odds[:config.minimumSelections])
    ceiling = config.maximumOdds if config.maximumOdds is not None else max(config.minimumOdds, min(upper_bound, 1e300))
    # Investor / VERY_LOW maximizes estimated joint probability within the hard odds band.
    exponent, appetite, penalty = {
        'VERY_LOW': (4.5, 0, .85), 'LOWER': (2, 0, .15), 'MODERATE': (1, .4, 0),
        'HIGHER': (.7, 1.15, -.05), 'VERY_HIGH': (.35, 1.6, -.15),
    }[config.riskPreference]
    statsman_mode = config.riskMode in STATSMAN_ENGINE_MODES
    weights = {
        event: [
            max(.001, s.probability) ** exponent
            * (5 if matches_preference(s, config) else 1)
            * (statsman_search_boost(s) if statsman_mode else 1.0)
            for s in options
        ]
        for event, options in events.items()
    }
    if not allow_nearest and (upper_bound < config.minimumOdds or (config.maximumOdds is not None and lower_bound > config.maximumOdds + .005)):
        return [], {'minimum': round(lower_bound, 2), 'maximum': round(min(upper_bound, 1e12), 2)}
    attempts = attempt_limit if attempt_limit is not None else min(12000, max(900, config.numberOfSlips * 100))
    center = math.sqrt(config.minimumOdds * max(config.minimumOdds, ceiling))
    for attempt in range(attempts):
        # Vary lengths and targets while keeping explicitly fixed counts/ranges intact.
        legs = rng.randint(minimum, maximum)
        target_log = math.log(center) if steer else rng.uniform(math.log(config.minimumOdds), math.log(max(config.minimumOdds, ceiling)))
        chosen = (sorted(original_ids) + rng.sample([event for event in event_ids if event not in original_ids], legs - len(original_ids))
                  if config.preserveOriginalSelections else rng.sample(event_ids, legs))
        if original_ids and attempt % 3 != 0:
            chosen.sort(key=lambda event: event not in original_ids)
        picked = []
        log_odds = 0.0
        for index, event in enumerate(chosen):
            choices = events[event]
            if blocked:
                choices = [s for s in choices if selection_key(s) not in blocked]
            if not choices:
                break
            if config.preserveOriginalSelections and event in original_ids:
                choices = [s for s in choices if (s.eventId, s.marketId, s.outcomeId, s.specifier) in original_keys]
                if not choices:
                    break
            remaining = legs - index
            # ~28% of legs: force shots/SOT only (not corners/bookings) so goals stay primary.
            shots_choices = [
                s for s in choices
                if is_statsman_count_leg(s) and re.search(r'\bshots?\b', f'{s.marketName} {s.selectionName}', re.I)
            ] if statsman_mode else []
            force_shots = bool(shots_choices) and rng.random() < 0.28
            if force_shots:
                cw = [max(.001, s.probability) ** exponent * statsman_search_boost(s) for s in shots_choices]
                selection = rng.choices(shots_choices, weights=cw)[0]
            elif steer or attempt % 4 in (1, 2):
                target = (target_log - log_odds) / remaining
                pool = choices
                if statsman_mode and any(is_statsman_goals_leg(s) for s in pool):
                    # Drop excluded + demote corners/cards out of the steer shortlist when goals exist.
                    trimmed = [
                        s for s in pool
                        if not is_excluded_goals_leg(s)
                        and not (
                            is_statsman_count_leg(s)
                            and not re.search(r'\bshots?\b', f'{s.marketName} {s.selectionName}', re.I)
                        )
                    ]
                    # Keep high-map shots/SOT (≥84%) beside goals; drop soft corners/bookings.
                    if not trimmed:
                        trimmed = [s for s in pool if not is_excluded_goals_leg(s)]
                    if trimmed:
                        pool = trimmed

                def _steer_pen(s):
                    if matches_preference(s, config):
                        pref = 0.0
                    else:
                        pref = 0.12
                    if statsman_mode and is_excluded_goals_leg(s):
                        return pref + 0.65
                    name = f'{s.marketName} {s.selectionName}'.casefold()
                    if statsman_mode and is_statsman_count_leg(s) and not re.search(r'\bshots?\b', name):
                        return pref + 0.35  # corners / bookings behind goals
                    if not statsman_mode or is_statsman_goals_leg(s) or (
                        is_statsman_count_leg(s) and s.probability >= 0.84
                    ):
                        path = 0.0
                    else:
                        path = 0.08
                    return pref + path

                ordering = sorted(
                    pool,
                    key=lambda s: abs(math.log(s.odds) - target) + _steer_pen(s),
                )[:min(6, len(pool))]
                selection = ordering[0] if steer and attempt % 3 != 0 else rng.choice(ordering)
            elif choices is events[event]:
                selection = rng.choices(choices, weights=weights[event])[0]
            else:
                # Filtered choice list — rebuild weights for this subset.
                sw = [max(.001, s.probability) ** exponent
                      * (5 if matches_preference(s, config) else 1)
                      * (statsman_search_boost(s) if statsman_mode else 1.0) for s in choices]
                selection = rng.choices(choices, weights=sw)[0]
            picked.append(selection)
            log_odds += math.log(selection.odds)
        if len(picked) != legs or not unique_ticket(picked):
            continue
        if not all(any(team.casefold() in f'{s.homeTeam} {s.awayTeam}'.casefold() for s in picked) for team in config.includedTeams):
            continue
        if config.preserveOriginalSelections and not original_keys.issubset({(s.eventId, s.marketId, s.outcomeId, s.specifier) for s in picked}):
            continue
        odds = math.prod(s.odds for s in picked)
        within = math.isfinite(odds) and config.minimumOdds <= round(odds, 2) and (config.maximumOdds is None or round(odds, 2) <= config.maximumOdds)
        if not within and not allow_nearest:
            continue
        key = fingerprint(picked)
        if key == original_fingerprint:
            continue
        joint_log = sum(math.log(max(.000001, s.probability)) for s in picked)
        volatility = sum(math.log(s.odds) ** 2 for s in picked) / legs
        preference_count = sum(matches_preference(s, config) for s in picked)
        original_count = sum(s.eventId in original_ids for s in picked)
        goals_legs = sum(1 for s in picked if is_statsman_goals_leg(s)) if statsman_mode else 0
        excluded_legs = sum(1 for s in picked if is_excluded_goals_leg(s)) if statsman_mode else 0
        # Prefer real goals-path legs; crush tickets that leaned on excluded/exact goals.
        ranking = (
            joint_log + appetite * math.log(odds) - penalty * volatility
            + (0.10 * goals_legs if statsman_mode else 0)
            - (1.25 * excluded_legs if statsman_mode else 0)
        )
        candidate = {'selections': [s.model_dump(mode='json') for s in picked],
                     'totalOdds': round(odds, 2), 'slipScore': round(math.exp(joint_log) * 100, 8),
                     'fingerprint': key, '_rank': ranking, '_preferred': preference_count / legs,
                     '_original': original_count / legs, '_goals': goals_legs / legs if legs else 0}
        if within:
            results[key] = candidate
            if steer and attempt >= 300 and attempt % 50 == 0 and len(results) >= max(32, config.numberOfSlips * 16):
                probe = random.Random()
                probe.setstate(rng.getstate())
                enough = varied_candidates(
                    results.values(), config, probe, config.numberOfSlips, ceiling,
                    unique_matches=unique_matches,
                )
                if len(enough) == config.numberOfSlips:
                    break
            if len(results) > max(100, config.numberOfSlips * 12):
                retained = varied_candidates(
                    results.values(), config, rng, max(50, config.numberOfSlips * 6), ceiling,
                    original_keys if config.preserveOriginalSelections else (),
                    unique_matches=unique_matches,
                )
                results = {c['fingerprint']: c for c in retained}
        elif allow_nearest:
            candidate['_distance'] = max(math.log(config.minimumOdds / odds), math.log(odds / config.maximumOdds) if config.maximumOdds is not None else 0, 0)
            if len(nearest) < config.numberOfSlips * 4 or candidate['_distance'] < max(s['_distance'] for s in nearest.values()):
                nearest[key] = candidate
                if len(nearest) > config.numberOfSlips * 4:
                    del nearest[max(nearest, key=lambda k: nearest[k]['_distance'])]
    repeatable = original_keys if config.preserveOriginalSelections else ()
    ranked = varied_candidates(
        results.values(), config, rng, config.numberOfSlips, ceiling, repeatable,
        unique_matches=unique_matches,
    )
    if allow_nearest and len(ranked) < config.numberOfSlips:
        repeatable_keys = set(repeatable)
        used = set()
        used_matches = set()
        for ticket in ranked:
            used.update({selection_key(s) for s in ticket['selections']} - repeatable_keys)
            used_matches.update(match_key(s) for s in ticket['selections'])
        for candidate in sorted(nearest.values(), key=lambda c: (c['_distance'], -c['_rank'])):
            fresh = {selection_key(s) for s in candidate['selections']} - repeatable_keys
            if fresh & used:
                continue
            if unique_matches and ({match_key(s) for s in candidate['selections']} & used_matches):
                continue
            ranked.append(candidate)
            used.update(fresh)
            used_matches.update(match_key(s) for s in candidate['selections'])
            if len(ranked) >= config.numberOfSlips:
                break
    ranked.sort(key=lambda c: (c['_preferred'], c['_original'], c['_rank']), reverse=True)
    return ranked[:config.numberOfSlips], {'minimum': round(lower_bound, 2), 'maximum': round(min(upper_bound, 1e12), 2)}


