"""Shared hospital calendar for NEURO-RUTA and a configurable synthetic imaging study."""

import csv
import json
from collections import defaultdict
from itertools import pairwise

import instance as db
from audit import audit, check
from capacity import cost
from cohort import select_pair
from ortools.sat.python import cp_model as cp
from search import Calendar

PRIMARY = (next(iter(db.people.values()))["study_id"], "2.1")
CONFIG = db.ROOT / "protocols" / "imaging.json"


def load_study(path=CONFIG, amended=False):
    study = json.loads(path.read_text())
    check(study["synthetic"] is True and study["study"] != PRIMARY[0], "study", "identity")
    people = study["participants"]
    check(people and len(set(people)) == len(people), "participants", "duplicate or empty")
    check(len({v["id"] for v in study["visits"]}) == len(study["visits"]), "visits", "duplicate")
    if amended:
        change = study["amendment"]
        matches = [v for v in study["visits"] if v["id"] == change["visit"]]
        check(len(matches) == 1 and change["version"] != study["version"], "amendment", "identity")
        matches[0]["window"][1] += change["extend_days"]
        study["version"] = change["version"]
    anchor = db.day(study["origin"])
    for i, visit in enumerate(study["visits"]):
        low, high = visit["window"]
        check(
            0 <= anchor + low <= anchor + high and (not i or visit["after_days"] >= 1),
            "window",
            visit,
        )
        visit["window"] = [anchor + low, anchor + high]
    pets = [v for v in study["visits"] if "PET" in db.groups[v["activity"]]]
    check(len(pets) == 1, "protocol", "expected one PET per participant")
    policy = study["pet_policy"]
    check(
        [db.rooms[policy[k]]["group_id"] for k in ("team", "room")]
        == db.groups[pets[0]["activity"]],
        "PET",
        "pair",
    )
    check(db.minute(policy["extend_until"]) >= db.minute(policy["extend_from"]), "PET", "extension")
    study["pet"] = pets[0]
    return study


def apply_patterns(base, patterns):
    moved = {s.key: s for p in patterns for s in p.retimed}
    return [moved.get(s.key, s) for s in base]


def standalone(base, s):
    return (
        s.visit == "S"
        and s.activity == "A06"
        and not any(t.pid == s.pid and t.date == s.date and t != s for t in base)
    )


def relocate(model, base, occupancy):
    """Keep solo amyloid scans on solo days, after consent and before review."""
    movable = [s for s in base if standalone(base, s)]
    cal = Calendar("base", [s for s in base if s not in movable])
    by_key = {s.key: s for s in base}
    moved = {}
    changes = []
    delays = []
    for s in movable:
        first = by_key[s.pid, "S", "A01"].date + 1
        last = by_key[s.pid, "S", "A08"].date - 1
        taken = {t.date for t in base if t.pid == s.pid and t != s}
        dates = [d for d in range(first, last + 1) if d not in taken]
        t, pairs = select_pair(model, cal, s.pid, (s.visit, s.activity), dates, occupancy)
        check(set(pairs) == {s.resources}, "PET", "one pair required")
        changed = model.new_bool_var("changed day")
        model.add(t == s.start).only_enforce_if(~changed)
        day = model.new_int_var(first, last, "new date")
        model.add_division_equality(day, t, db.DAY)
        model.add(day != s.date).only_enforce_if(changed)
        distance = model.new_int_var(0, last - first, "distance in days")
        model.add_abs_equality(distance, day - s.date)
        moved[s] = t
        changes.append(changed)
        delays.append(distance)
    span = db.visits["S"][1] - db.visits["S"][0]
    model.minimize(sum(changes) * (1 + span * len(movable)) + sum(delays))
    return movable, moved


def solve_joint(base, study, options=None):
    """Select PET days and schedule the other visits against the shared calendar."""
    ids = study["participants"]
    pet = study["pet"]
    policy = study["pet_policy"]
    hours = tuple(map(db.minute, study["hours"]))
    # The only movable reservations in base are PET. No other task uses those resources.
    availability = {(study["study"] + "/" + p, d): [hours] for p in ids for d in study["weekdays"]}
    model = cp.CpModel()
    occupancy = defaultdict(list)
    movable, moved = relocate(model, base, occupancy) if options is None else ([], {})
    cal = Calendar("base", [s for s in base if s not in movable], availability=availability)
    tasks = {}
    selected = {}
    on_day = defaultdict(list)
    pet_days = []
    for pid in ids:
        previous = None
        for visit in study["visits"]:
            lo, hi = visit["window"]
            day = model.new_int_var(lo, hi, "day")
            if visit == pet and options is not None:
                choices = []
                for d in options:
                    use = model.new_bool_var("PET date")
                    model.add(day == d).only_enforce_if(use)
                    on_day[d].append(use)
                    choices.append(use)
                model.add_exactly_one(choices)
                # All secondary participants have the same windows and constraints.
                if pet_days:
                    model.add(day >= pet_days[-1])
                pet_days.append(day)
            else:
                key = visit["id"], visit["activity"]
                t, pairs = select_pair(
                    model, cal, study["study"] + "/" + pid, key, range(lo, hi + 1), occupancy
                )
                check(t is not None, "no feasible domain", key)
                model.add_division_equality(day, t, db.DAY)
                tasks[pid, *key] = t, pairs
            if previous is not None:
                model.add(day >= previous + visit["after_days"])
            previous = day
    for intervals in occupancy.values():
        model.add_no_overlap(intervals)
    for d, patterns in (options or {}).items():
        flags = [model.new_bool_var("pattern") for _ in patterns]
        model.add_at_most_one(flags)
        selected.update(zip(patterns, flags, strict=True))
        model.add(sum(on_day[d]) == sum(len(p.starts) * selected[p] for p in patterns))
    # Lexicographic objective. At most one opening per extra participant,
    # and at most one movement per original PET.
    n_pet = sum(policy["team"] in s.resources for s in base)
    objective = []
    for pattern, use in selected.items():
        minutes, changes, days, shift = cost([pattern], base)
        value = (minutes * (n_pet + 1) + changes) * (len(ids) + 1) + days
        objective.append((value * (n_pet * db.DAY + 1) + shift) * use)
    if options is not None:
        model.minimize(sum(objective))
    solver = cp.CpSolver()
    solver.parameters.num_search_workers = 1
    solver.parameters.max_time_in_seconds = 10
    status = solver.solve(model)
    if status == cp.INFEASIBLE:
        return None
    check(status == cp.OPTIMAL, "joint capacity not certified", solver.status_name(status))
    patterns = sorted((p for p, use in selected.items() if solver.value(use)), key=lambda p: p.date)
    times = [p.date * db.DAY + t for p in patterns for t in p.starts]
    new = [
        db.Slot(pid, pet["id"], pet["activity"], t, (policy["team"], policy["room"]))
        for pid, t in zip(ids if options is not None else [], times, strict=True)
    ]
    for key, (t, pairs) in tasks.items():
        rid = next(pair for pair, use in pairs.items() if solver.value(use))
        new.append(db.Slot(*key, solver.value(t), rid))
    old = [s._replace(start=solver.value(moved[s])) if s in moved else s for s in base]
    return apply_patterns(old, patterns), new, patterns


def audit_joint(base, old, new, study, openings, mode="fixed"):
    """Independently replay both protocols and resource occupancy from source CSVs."""
    audit(base)
    original = {s.key: s for s in base}
    stats = audit(old, "base", base)
    check(mode in ("fixed", "retime", "relocate"), "mode", mode)
    check(mode != "relocate" or not openings, "ordinary capacity", mode)
    for s in old:
        prev = original[s.key]
        if s != prev:
            if mode == "relocate":
                check(
                    s.date != prev.date
                    and standalone(base, prev)
                    and standalone(old, s)
                    and s.resources == prev.resources,
                    "solo PET",
                    s,
                )
            else:
                check(
                    mode == "retime"
                    and s.activity in ("A06", "A07")
                    and s.date == prev.date
                    and s.resources == prev.resources
                    and s.visit == "S",
                    "protected appointment",
                    s,
                )
                for t in base:
                    if t.pid == s.pid and t.date == s.date and t != prev:
                        check((t.start < s.start) == (t.start < prev.start), "order", s)

    audit_secondary(old, new, study, openings)
    return stats


def source_windows():
    windows = defaultdict(list)
    for r in db.calendar:
        windows[r["resource_id"], db.day(r["data"])].append(
            (db.minute(r["inici"]), db.minute(r["fi"]), r["status"])
        )
    return windows


def audit_secondary(old, new, study, openings, *, windows=None):
    """Replay the second study and shared resources after the primary audit."""
    by_key = {s.key: s for s in new}
    expected = {
        (pid, v["id"], v["activity"]) for pid in study["participants"] for v in study["visits"]
    }
    check(
        len(new) == len(by_key) and set(by_key) == expected, "second study", "missing or duplicate"
    )
    for pid in study["participants"]:
        previous = None
        for visit in study["visits"]:
            s = by_key[pid, visit["id"], visit["activity"]]
            lo, hi = visit["window"]
            check(lo <= s.date <= hi, "second study window", s)
            if previous:
                check(s.date - previous.date >= visit["after_days"], "study order", s)
            previous = s

    busy = defaultdict(list)
    for sid, plan in ((PRIMARY[0], old), (study["study"], new)):
        for s in plan:
            for rid in s.resources:
                busy[rid].append((s.start, s.end + 10, sid, s.key))
    for rid, intervals in busy.items():
        for left, right in pairwise(sorted(intervals)):
            check(left[1] <= right[0], "shared collision", (rid, left, right))

    policy = study["pet_policy"]
    pair = (policy["team"], policy["room"])
    closed = {db.day(r["data"]) for r in db.read("tancaments")}
    if windows is None:
        windows = source_windows()
    for d, (l, h) in openings.items():
        check(d not in closed and 0 <= l < h <= db.DAY, "opening", d)
        check(
            any(s.date == d and s.resources == pair and s.end + 10 == d * db.DAY + h for s in new),
            "unused opening",
            d,
        )
        for rid in pair:
            existing = windows[rid, d]
            if existing:
                check(
                    l == db.minute(policy["extend_from"])
                    and h <= db.minute(policy["extend_until"])
                    and any(b == l and status == "FREE" for _, b, status in existing)
                    and all(b <= l or a >= h for a, b, _ in existing),
                    "extension",
                    d,
                )
            else:
                start, end = map(db.minute, policy["additional_hours"])
                check(
                    db.when(d).isoweekday() in policy["additional_weekdays"]
                    and l == start
                    and h <= end,
                    "extra session",
                    d,
                )
    start, end = map(db.minute, study["hours"])
    for s in new:
        if s.visit == study["pet"]["id"]:
            check(s.resources == pair, "PET pair", s)
        check(
            s.date not in closed
            and db.when(s.date).isoweekday() in study["weekdays"]
            and start <= s.start % db.DAY
            and s.end <= s.date * db.DAY + end,
            "second availability",
            s,
        )
        check(
            [db.rooms[r]["group_id"] for r in s.resources] == db.groups[s.activity], "resources", s
        )
        for rid in s.resources:
            left = s.start % db.DAY
            right = s.end + 10 - s.date * db.DAY
            free = [(a, b) for a, b, status in windows[rid, s.date] if status == "FREE"]
            if s.date in openings and rid in pair:
                a, b = openings[s.date]
                free.append((a, b))
                free.extend([(l, b) for l, h in free if h == a])
            check(any(a <= left and b >= right for a, b in free), "resource unavailable", (rid, s))


def export_calendar(path, old, new, study):
    with path.open("w", newline="") as f:
        writer = csv.writer(f)
        writer.writerow(
            [
                "study",
                "version",
                "participant",
                "visit",
                "activity",
                "date",
                "start",
                "end",
                "reserved_until",
                "resources",
            ]
        )
        for identity, slots in [(PRIMARY, old), ((study["study"], study["version"]), new)]:
            for s in sorted(slots, key=lambda x: (x.pid, x.start)):
                writer.writerow(
                    [
                        *identity,
                        *s.key,
                        db.when(s.date),
                        db.clock(s.start),
                        db.clock(s.end),
                        db.clock(s.end + 10),
                        ";".join(s.resources),
                    ]
                )


def read_calendar(path, study):
    groups = {PRIMARY: [], (study["study"], study["version"]): []}
    with path.open(newline="") as f:
        for r in csv.DictReader(f):
            identity = r["study"], r["version"]
            check(identity in groups, "unknown study/version", identity)
            s = db.Slot(
                r["participant"],
                r["visit"],
                r["activity"],
                db.day(r["date"]) * db.DAY + db.minute(r["start"]),
                tuple(r["resources"].split(";")),
            )
            check(
                db.clock(s.end) == r["end"] and db.clock(s.end + 10) == r["reserved_until"],
                "duration",
                s,
            )
            groups[identity].append(s)
    return tuple(groups.values())
