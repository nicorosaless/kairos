"""Inverse planning for shared PET capacity, in local minutes including turnover."""

from dataclasses import dataclass
from itertools import pairwise

import instance as db
from audit import check
from ortools.sat.python import cp_model as cp


@dataclass(frozen=True)
class Pattern:
    date: int
    starts: tuple[int, ...]
    retimed: tuple[db.Slot, ...]
    opening: tuple[int, int] | None

    @property
    def minutes(self):
        if self.opening is None:
            return 0
        return self.opening[1] - self.opening[0]


def common_window(policy, date):
    """Classify a day. Missing availability only gets an explicit hypothetical offer."""
    resources = (policy["team"], policy["room"])
    weekday = db.when(date).isoweekday()
    records = [
        r
        for r in db.calendar
        if r["resource_id"] in resources and r["data"] == db.when(date).isoformat()
    ]
    if not records and weekday in policy["additional_weekdays"]:
        left, right = map(db.minute, policy["additional_hours"])
        return left, left, right
    ranges = []
    for rid in resources:
        free = [
            (db.minute(r["inici"]), db.minute(r["fi"]))
            for r in records
            if r["resource_id"] == rid and r["status"] == "FREE"
        ]
        if not free:
            return None
        check(len(free) == 1, "PET", "expected a single opening per resource and day")
        ranges.append(free[0])
    left = max(l for l, _ in ranges)
    right = min(h for _, h in ranges)
    if left >= right:
        return None
    limit = right
    if all(h == db.minute(policy["extend_from"]) for _, h in ranges):
        limit = db.minute(policy["extend_until"])
        for row in records:
            if row["status"] != "FREE" and db.minute(row["fi"]) > right:
                limit = min(limit, db.minute(row["inici"]))
    return left, right, limit


def retiming_range(slot, base, left, right):
    """Retain the day, room, participant order, surrounding activities and report date."""
    windows = db.availability[slot.pid, db.when(slot.date).isoweekday()]
    check(len(windows) == 1, "PET", "expected one participant window")
    lower = max(windows[0][0], left)
    upper = min(windows[0][1], right - 10) - db.duration[slot.activity]
    for other in base:
        if other.pid != slot.pid or other.date != slot.date or slot == other:
            continue
        transfer = (
            5
            if db.rooms[other.resources[-1]]["edifici"] == db.rooms[slot.resources[-1]]["edifici"]
            else 15
        )
        if other.start < slot.start:
            pause = 15 if other.activity == "A04" else transfer
            lower = max(lower, other.end % db.DAY + pause)
        else:
            upper = min(upper, other.start % db.DAY - transfer - db.duration[slot.activity])
    return lower, upper


def day_pattern(base, study, date, limits, count, allow_moves):
    """Minimize paid minutes, then changed appointments and movement, on one day."""
    left, closing, limit = limits
    policy = study["pet_policy"]
    pair = (policy["team"], policy["room"])
    old = [s for s in base if s.date == date and set(pair).intersection(s.resources)]
    check(all(s.resources == pair for s in old), "PET", "incompatible room pairing")
    size = db.duration[study["pet"]["activity"]] + 10
    if count * size + sum(db.duration[s.activity] + 10 for s in old) > limit - left:
        return None
    model = cp.CpModel()
    windows = []
    retimed = []
    moved = []
    distances = []
    for s in old:
        original = s.start % db.DAY
        lo, hi = retiming_range(s, base, left, closing) if allow_moves else (original, original)
        t = model.new_int_var(lo, hi, "existing")
        windows.append(
            model.new_fixed_size_interval_var(t, db.duration[s.activity] + 10, "reserved")
        )
        different = model.new_bool_var("changed")
        model.add(t == original).only_enforce_if(~different)
        model.add(t != original).only_enforce_if(different)
        delta = model.new_int_var(0, db.DAY, "distance")
        model.add_abs_equality(delta, t - original)
        retimed.append((s, t))
        moved.append(different)
        distances.append(delta)

    opened, closed = map(db.minute, study["hours"])
    earliest = max(left, opened)
    latest = min(limit, closed + 10) - size
    if latest < earliest:
        return None
    starts = [model.new_int_var(earliest, latest, "new") for _ in range(count)]
    for a, b in pairwise(starts):
        model.add(a + size <= b)
    for t in starts:
        windows.append(model.new_fixed_size_interval_var(t, size, "new PET"))
    model.add_no_overlap(windows)
    extra = model.new_int_var(0, limit - closing, "extra")
    model.add_max_equality(extra, [0, starts[-1] + size - closing])
    # Each unit in a higher tier outweighs the entire range of the next tiers.
    priority = extra * (len(old) + 1) + sum(moved)
    priority = priority * (len(old) * db.DAY + 1) + sum(distances)
    model.minimize(priority * (count * db.DAY + 1) + sum(starts))
    solver = cp.CpSolver()
    solver.parameters.num_search_workers = 1
    solver.parameters.max_time_in_seconds = 2
    status = solver.solve(model)
    if status == cp.INFEASIBLE:
        return None
    check(status == cp.OPTIMAL, "unproved daily pattern", (date, solver.status_name(status)))
    replacements = tuple(
        s._replace(start=date * db.DAY + solver.value(t))
        for s, t in retimed
        if solver.value(t) != s.start % db.DAY
    )
    minutes = solver.value(extra)
    opening = (closing, closing + minutes) if minutes else None
    return Pattern(date, tuple(solver.value(t) for t in starts), replacements, opening)


def catalog(base, study, allow_moves):
    closed = {db.day(r["data"]) for r in db.read("tancaments")}
    first, last = study["pet"]["window"]
    options = {}
    for d in range(first, last + 1):
        if d in closed or db.when(d).isoweekday() not in study["weekdays"]:
            continue
        limits = common_window(study["pet_policy"], d)
        if limits is None:
            continue
        patterns = []
        for count in range(1, len(study["participants"]) + 1):
            pattern = day_pattern(base, study, d, limits, count, allow_moves)
            if pattern is None:
                break
            patterns.append(pattern)
        if patterns:
            options[d] = patterns
    return options


def cost(patterns, base):
    original = {s.key: s.start for s in base}
    changes = [s for pattern in patterns for s in pattern.retimed]
    return (
        sum(p.minutes for p in patterns),
        len(changes),
        sum(p.opening is not None for p in patterns),
        sum(abs(s.start - original[s.key]) for s in changes),
    )


def lower_envelope(options, base, total):
    """Relax all non-PET visits. Every feasible joint plan must pay at least this."""
    best = {0: ()}
    for patterns in options.values():
        updated = best.copy()
        for filled, plan in best.items():
            for pattern in patterns:
                demand = filled + len(pattern.starts)
                if demand > total:
                    continue
                candidate = (*plan, pattern)
                if demand not in updated or cost(candidate, base) < cost(updated[demand], base):
                    updated[demand] = candidate
        best = updated
    return best
