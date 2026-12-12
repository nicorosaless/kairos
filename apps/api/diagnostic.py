"""Proven capacity deficits on imaging equipment and room pairs, checked before any search.

For a period [a, b], every pending appointment whose admissible dates lie inside it needs
its duration plus 10 min of preparation on the equipment and on the room at the same time.
When the joint free time in the period is smaller, no reschedule exists however long the
solver runs. Each simplification only enlarges the free side, so a deficit is never claimed
where none exists: dates use the widest admissible D0, movable appointments release their
time, and participant hours, visit order and person absences are ignored.
"""

from collections import defaultdict
from math import ceil, gcd

PREP = 10


def overlap(xs, ys):
    return [(max(a, c), min(b, d)) for a, b in xs for c, d in ys if max(a, c) < min(b, d)]


def usable(windows, size, step):
    """Minutes that appointments of at least `size`, all multiples of `step`, can fill."""
    return sum((b - a) // step * step for a, b in windows if b - a >= size)


def worst(jobs, capacity):
    """Largest demand minus capacity over periods bounded by appointment windows."""
    best = (0, 0, 0, [], 0)
    for a in sorted({j[0] for j in jobs}):
        for b in sorted({j[1] for j in jobs if j[1] >= a}):
            inside = [j for j in jobs if a <= j[0] and j[1] <= b]
            free = sum(capacity.get(d, 0) for d in range(a, b + 1))
            need = sum(j[2] for j in inside)
            if need - free > best[0]:
                best = (need - free, a, b, inside, free)
    return best


def free_time(e, agenda, offer):
    """FREE windows after closures and accumulated blocks; `offer` adds the second trial's reinforcement."""
    cal = e.Calendar("base")
    if offer:
        # Same extension as engine.solve, applied before the blocks as there.
        policy = e.load_study()["pet_policy"]
        for d, (lo, hi) in e.OFFER.items():
            for rid in (policy["team"], policy["room"]):
                windows = cal.free[rid, d]
                if windows and windows[-1][1] == lo:
                    windows[-1] = (windows[-1][0], hi)
                else:
                    windows.append((lo, hi))
    for b in agenda["blocks"]:
        if b["resource"]:
            for d in range(b["day"], b["day"] + b["length"]):
                cal.free[b["resource"], d] = []
    return cal.free


def capacity(e, free, pair, span, sizes):
    """Joint free minutes per day on every resource of `pair`, from the notice time onwards."""
    step = 0
    for size in sizes:
        step = gcd(step, size)
    days = {}
    for d in span:
        joint = [(max(a, e.NOW - d * e.DAY), b) for a, b in free[pair[0], d]]
        for rid in pair[1:]:
            joint = overlap(joint, free[rid, d])
        days[d] = usable(joint, min(sizes), step)
    return days


def deficits(agenda):
    """Compute proven shortfalls on the prepared agenda, per trial and overall."""
    from . import engine as e

    db = e.db
    today = e.NOW // e.DAY
    slots = e.unpack(agenda)
    guest = {v["id"]: v["window"] for v in e.protocol(agenda)["visits"]}
    anchors = {s.pid: s.date for s in slots if s.visit == "B" and s.activity == "A09"}

    def dates(s):
        if s.visit not in db.visits:
            return guest[s.visit]
        p = db.people[s.pid]
        d0 = [db.day(p["d0_min"]), db.day(p["d0_max"]), anchors.get(s.pid, db.day(p["d0_min"]))]
        low, high = db.visits[s.visit]
        return max(today, min(d0) + low), max(d0) + high

    def pending(s):
        # A confirmed, unblocked appointment keeps its reservation, which is not FREE.
        confirmed = s in db.fixed.values() and not e.blocked(s, agenda)
        return s.start >= e.NOW and not confirmed

    # Activities whose equipment and room have a single member each: no alternative pair.
    pairs = {
        a: tuple(db.members[g][0] for g in groups)
        for a, groups in db.groups.items()
        if all(len(db.members[g]) == 1 for g in groups)
    }
    calendars = {offer: free_time(e, agenda, offer) for offer in (False, True)}
    messages = []
    for pair in sorted(set(pairs.values())):
        jobs = [
            (*dates(s), db.duration[s.activity] + PREP, s)
            for s in slots
            if pairs.get(s.activity) == pair and pending(s)
        ]
        jobs = [j for j in jobs if j[0] <= j[1]]
        if not jobs:
            continue
        sizes = {j[2] for j in jobs}

        span = range(min(j[0] for j in jobs), max(j[1] for j in jobs) + 1)
        alone, shared = (capacity(e, calendars[o], pair, span, sizes) for o in (False, True))
        primary = [j for j in jobs if j[3].visit in db.visits]
        own = worst(primary, alone) if primary else (0,)
        both = worst(jobs, shared)
        if own[0]:
            extra = sum(shared[d] - alone[d] for d in range(own[1], own[2] + 1))
            note = f" (el reforç horari és només d’{e.IMAGE})" if extra else ""
            messages.append(explain(e, own, pair, sizes, "", note))
        if both[0] > own[0]:
            lead = f"Amb {e.IMAGE} i el seu reforç horari, "
            messages.append(explain(e, both, pair, sizes, lead, ""))
    return messages


def explain(e, finding, pair, sizes, lead, note):
    deficit, a, b, inside, free = finding
    visits = {r["visit_id"]: r["nom"] for r in e.db.read("visites")}
    work = defaultdict(lambda: defaultdict(int))
    for *_, s in inside:
        primary = s.visit in e.db.visits
        who = f"{e.NEURO if primary else e.IMAGE} · {visits[s.visit] if primary else 'visita ' + s.visit}"
        work[who][e.db.activities[s.activity]["nom"]] += 1
    detail = "; ".join(
        f"{who} ({', '.join(f'{n} {name}' for name, n in counts.items())})"
        for who, counts in work.items()
    )
    label = " i ".join(pair)
    if len(sizes) == 1:
        (size,) = sizes
        n = ceil(deficit / size)
        ask = f"almenys {n} {'franja conjunta' if n == 1 else 'franges conjuntes'} de {size} min"
    else:
        ask = f"almenys {deficit} min conjunts en franges d’almenys {min(sizes)} min"
    period = f"entre el {e.db.when(a):%d/%m} i el {e.db.when(b):%d/%m}"
    message = (
        f"{lead}{label} {period}. Calen {deficit + free} min de capacitat conjunta per a "
        f"{detail}, amb {PREP} min de preparació per prova, i només n’hi ha {free} de lliures"
        f"{note}. Falten almenys {deficit} min de capacitat útil. Demana {ask} de {label} {period}, "
        "o escurça el bloqueig, abans de moure cites."
    )
    return {
        "message": message,
        "scope": "Conjunt dels dos assajos" if lead else e.NEURO,
        "period": period,
        "resources": label,
        "details": detail,
        "demand": deficit + free,
        "usable": free,
        "deficit": deficit,
        "request": ask,
    }
