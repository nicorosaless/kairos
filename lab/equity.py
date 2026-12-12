"""Paired counterfactuals for joint imaging recourse. Synthetic lab only."""

from collections import defaultdict

import instance as db
from audit import check
from capacity import common_window
from ortools.sat.python import cp_model as cp
from search import Calendar, exclude

IMAGING = {"A05", "A06", "A07"}


def scan(s):
    return s.visit == "S" and s.activity in IMAGING


def templates(p, a):
    """Two audited non-imaging templates. Keep all non-S visits and D0 dates fixed."""
    yield p.base
    repaired = p.primary(a)
    if any(not scan(s) and s != t for s, t in zip(p.base, repaired, strict=True)):
        yield repaired


def domains(p, a, original, budget, template):
    # NEURO uses its ordinary slots. IMAGEN may also use its own authorized offer.
    hours = tuple(map(db.minute, p.study["hours"]))
    available = {("guest", d): [hours] for d in p.study["weekdays"]}
    cal = Calendar(a.outage(), availability=db.availability | available)
    cal.free["PET01", a.pet] = []
    fixed = defaultdict(list)
    by_key = {s.key: s for s in template}
    for s in template:
        if not scan(s):
            fixed[s.pid, s.date].append(s)
            if s.activity in IMAGING:
                cal.reserve(s)
    for s in p.base:
        if not scan(s):
            continue
        if s.start < a.trigger or s.key in cal.locks:
            yield 0, s, [(s.start, s.start)]
            continue
        # In this instance ordinary PET and MRI have disjoint weekdays.
        # R06 keeps the two PETs apart. Only one scan can fall on a person's day.
        pid = s.pid
        consent = by_key[pid, "S", "A01"]
        last = by_key[pid, "S", "A10"]
        end = last.date if s.activity == "A07" else by_key[pid, "S", "A08"].date - 1
        length = db.duration[s.activity]
        windows = []
        for l, h, pair in cal.options(*s.key, range(consent.date, end + 1)):
            check(pair == s.resources, "single imaging pair", pair)
            day = l // db.DAY
            others = fixed[pid, day]
            if length + sum(t.end - t.start for t in others) > int(
                db.people[pid]["max_min_actius_dia"]
            ):
                continue
            l = max(l, consent.end + 15)
            h = min(h, last.start - 15 - length)
            if l > h:
                continue
            slots = [(l, h + 1)]
            for t in others:
                slots = exclude(slots, t.start - 15 - length + 1, t.end + 15)
            windows.extend((x, y - 1) for x, y in slots)
        yield 0, s, windows

    for day, minutes in budget.items():
        left, regular, limit = common_window(p.study["pet_policy"], day)
        check(0 < minutes <= limit - regular, "PET budget", day)
        if day != a.pet:
            for rid in ("PET01", "PET_SALA"):
                cal.free[rid, day] = [(left, regular + minutes)]
    for s in original:
        if s.visit not in ("P", "M"):
            continue
        if s.start < a.trigger:
            yield 1, s, [(s.start, s.start)]
            continue
        lo, hi = p.visits[s.visit]["window"]
        dates = [d for d in range(lo, hi + 1) if not a.unavailable(s.pid, d)]
        yield (
            1,
            s,
            [
                (l, h)
                for l, h, pair in cal.options("guest", s.visit, s.activity, dates)
                if pair == s.resources
            ],
        )


def negotiate(p, a, original, budget, template, fair, cap, *, lock_primary=False):
    """Count distinct people within study. One additional appointment outweighs any time shift."""
    model = cp.CpModel()
    occupied = defaultdict(list)
    changed = defaultdict(list)
    distance = []
    horizon = 0
    days = {}
    starts = {}
    committed = {s.key: s.start for s in template}
    for before, after in zip(p.base, template, strict=True):
        if not scan(before) and before != after:
            changed[0, before.pid].append(1)
            distance.append(abs(after.start - before.start))
            horizon += distance[-1]
    for trial, s, windows in domains(p, a, original, budget, template):
        if not windows:
            return None
        t = model.new_int_var_from_domain(cp.Domain.from_intervals(windows), s.activity)
        if lock_primary and trial == 0:
            model.add(t == committed[s.key])
        starts[trial, s.key] = t
        occupied[s.resources].append(
            model.new_fixed_size_interval_var(t, s.end - s.start + 10, "scan")
        )
        d = model.new_int_var(0, max(h for _, h in windows) // db.DAY, "day")
        model.add_division_equality(d, t, db.DAY)
        days[trial, s.pid, s.activity] = d
        move = model.new_bool_var("move")
        model.add(t != s.start).only_enforce_if(move)
        model.add(t == s.start).only_enforce_if(~move)
        changed[trial, s.pid].append(move)
        bound = max(abs(x - s.start) for w in windows for x in w)
        diff = model.new_int_var(0, bound, "minutes")
        model.add_abs_equality(diff, t - s.start)
        distance.append(diff)
        horizon += bound
    for intervals in occupied.values():
        model.add_no_overlap(intervals)
    for pid in db.people:
        imaging = [days[0, pid, k] for k in sorted(IMAGING) if (0, pid, k) in days]
        model.add_all_different(imaging)
    support = {(s.pid, s.visit): s.date for s in p.fixed}
    for pid in p.ids:
        m, pet = days[1, pid, "A05"], days[1, pid, "A06"]
        model.add(m >= support[pid, "C"] + p.visits["M"]["after_days"])
        model.add(pet >= m + p.visits["P"]["after_days"])
        model.add(support[pid, "R"] >= pet + p.visits["R"]["after_days"])

    counts = [[], []]
    edits = []
    for (trial, _), moves in changed.items():
        flag = model.new_bool_var("affected")
        model.add_max_equality(flag, moves)
        counts[trial].append(flag)
        edits.extend(moves)
    n, i = map(sum, counts)
    total = n + i
    model.add(total <= cap)
    # Comparing ratios by a common denominator keeps all coefficients integral.
    peak = model.new_int_var(0, len(db.people) * len(p.ids), "worst share")
    model.add_max_equality(peak, [n * len(p.ids), i * len(db.people)])
    rank = peak * (len(changed) + 1) + total if fair else total
    model.minimize((rank * (len(edits) + 1) + sum(edits)) * (horizon + 1) + sum(distance))
    solver = cp.CpSolver()
    solver.parameters.num_search_workers = 1
    solver.parameters.linearization_level = 2
    solver.parameters.max_deterministic_time = 10
    solver.parameters.max_time_in_seconds = 30
    status = solver.solve(model)
    if status == cp.INFEASIBLE:
        return None
    check(status == cp.OPTIMAL, "unresolved", (a, solver.status_name(status)))

    def build(trial, slots):
        return [
            s._replace(start=solver.value(starts[trial, s.key])) if (trial, s.key) in starts else s
            for s in slots
        ]

    score = tuple(solver.value(x) for x in (rank, sum(edits), sum(distance)))
    return score, build(0, template), build(1, original)


def solve(p, a, original, budget, fair, cap):
    choices = [negotiate(p, a, original, budget, t, fair, cap) for t in templates(p, a)]
    return min((x for x in choices if x is not None), default=None)
