"""Independent check of a complete proposed schedule, without OR-Tools."""

import argparse
from collections import defaultdict
from itertools import pairwise
from statistics import median

import instance as db


def check(ok, rule, detail):
    if not ok:
        raise ValueError(f"{rule} {detail}")


def audit(plan, scenario="base", previous=(), *, released=()):
    by_key = {s.key: s for s in plan}
    check(len(by_key) == len(plan), "SoA", "duplicates")
    expected = set()
    for pid, row in db.people.items():
        for task in db.soa:
            for visit in db.visits:
                marker = task[visit]
                check(marker in {"X", "O", "-"}, "SoA", marker)
                if marker == "X" or (
                    marker == "O" and row["accepta_tau"] == "YES" and row["elegible_tau"] == "YES"
                ):
                    expected.add((pid, visit, task["activity_id"]))
    check(set(by_key) == expected, "SoA", sorted(expected.symmetric_difference(by_key))[:5])
    event = db.scenarios.get(scenario, {})
    cancelled = event.get("reference") if scenario in ("E01", "E02") else None
    shock = scenario if isinstance(scenario, db.Shock) else None
    if shock:
        check(shock.kind in ("outage", "absence", "report"), "unknown shock", shock)
        cancelled = shock.cancelled
    check(set(released) <= db.fixed.keys(), "unknown cancellation", released)
    for ref, original in db.fixed.items():
        new = by_key[original.key]
        if ref == cancelled:
            check(new.start != original.start, "R10", ref)
        elif ref in released:
            check(new != original, "R10", ref)
        else:
            check(new == original, "R10", ref)
    before = {s.key: s for s in previous}
    if scenario != "base":
        check(set(before) == expected, "R10", "missing base")
        for s in plan:
            if min(s.start, before[s.key].start) < db.cut(scenario):
                check(s == before[s.key], "R10", s)

    closed = {db.day(r["data"]) for r in db.read("tancaments")}
    free = defaultdict(list)
    for r in db.calendar:
        if r["status"] == "FREE" or (r["status"] == "RESERVED" and r["reference"] == cancelled):
            free[r["resource_id"], db.day(r["data"])].append(
                (db.minute(r["inici"]), db.minute(r["fi"]))
            )
    if cancelled:
        original = db.fixed[cancelled]
        for rid in original.resources:
            intervals = free[rid, original.date]
            intervals.sort()
            for i in range(len(intervals) - 1, 0, -1):
                if intervals[i - 1][1] == intervals[i][0]:
                    intervals[i - 1 : i + 1] = [(intervals[i - 1][0], intervals[i][1])]
    occupied = defaultdict(list)
    daily = defaultdict(list)
    d0s = {}
    for pid, participant in db.people.items():
        anchor = by_key[pid, "B", "A09"].date
        d0s[pid] = db.when(anchor).isoformat()
        check(participant["d0_min"] <= d0s[pid] <= participant["d0_max"], "R02", pid)
        previous_end = 0
        for visit, (lo, hi) in db.visits.items():
            task = {a: by_key[pid, visit, a] for a in db.activities if (pid, visit, a) in by_key}
            label = (pid, visit)
            first = min(s.start for s in task.values())
            check(first >= previous_end, "R12", label)
            check(all(lo <= s.date - anchor <= hi for s in task.values()), "R02", label)
            check(task["A03"].end <= task["A02"].start, "R03", label)
            check(task["A10"].start == max(s.start for s in task.values()), "R03", label)
            previous_end = task["A10"].end
            if visit == "S":
                check(task["A01"].start == first, "R01", pid)
                if "A07" in task:
                    check(task["A06"].date != task["A07"].date, "R06", pid)
            if "A08" in task:
                check(task["A02"].end <= task["A08"].start, "R03", label)
                delays = {}
                if visit == "S":
                    delays = {"A03": 2, "A05": 1, "A06": 1}
                    if scenario == "E04" and pid == event["target_id"]:
                        delays["A05"] += 3
                    if shock and shock.kind == "report" and pid == shock.target:
                        delays["A05"] += shock.delay
                elif visit in ("W8", "W16"):
                    delays = {"A05": 1}
                for a, delay in delays.items():
                    report = (task[a].date + delay) * db.DAY + 480
                    check(report <= task["A08"].start, "R04/R05/R09", (label, a))
            if "A09" in task:
                check(task["A08"].end <= task["A09"].start, "R05", label)

    for s in plan:
        check(s.start >= 0 and s.date not in closed, "calendar", s)
        if shock and s.date == shock.date:
            if shock.kind == "outage":
                check(shock.target not in s.resources, "outage", s)
            if shock.kind == "absence":
                check(s.pid != shock.target, "absence", s)
        if scenario == "E02" and s.pid == event["target_id"]:
            original = db.fixed[cancelled]
            check(s.end <= original.start or s.start >= original.end, "R10", s)
        daily[s.pid, s.date].append(s)
        weekday = db.when(s.date).isoweekday()
        windows = db.availability[s.pid, weekday]
        if scenario == "E05" and s.pid == event["target_id"]:
            windows = [(480, 720)] if weekday in (2, 5) else []
        t = s.start % db.DAY
        finish = t + db.duration[s.activity]
        check(any(l <= t and finish <= h for l, h in windows), "R09", s)
        check([db.rooms[r]["group_id"] for r in s.resources] == db.groups[s.activity], "R07", s)
        for rid in s.resources:
            occupied[rid].append((s.start, s.end + 10, s.key))
            if s not in db.fixed.values():
                check(
                    any(l <= t and finish + 10 <= h for l, h in free[rid, s.date]), "R07", (rid, s)
                )
            else:
                check(
                    any(
                        r["status"] == "RESERVED"
                        and r["resource_id"] == rid
                        and db.fixed.get(r["reference"]) == s
                        and db.day(r["data"]) == s.date
                        and db.minute(r["inici"]) == t
                        and db.minute(r["fi"]) == finish + 10
                        for r in db.calendar
                    ),
                    "R07",
                    (rid, s),
                )
            if (
                scenario in ("E01", "E03")
                and rid == event["target_id"]
                and s.date == db.day(event["data_o_periode"])
            ):
                check(
                    finish + 10 <= db.minute(event["inici"]) or t >= db.minute(event["fi"]),
                    "R07",
                    s,
                )
            if scenario == "E06" and db.rooms[rid]["group_id"] == "PET":
                start, end = map(db.day, event["data_o_periode"].split("/"))
                check(not start <= s.date <= end, "R07", s)
    for rid, bookings in occupied.items():
        for a, b in pairwise(sorted(bookings)):
            check(a[1] <= b[0], "R07", (rid, a, b))

    idle = travel = presence = 0
    per_person = defaultdict(int)
    for (pid, index), slots in daily.items():
        slots.sort(key=lambda s: s.start)
        presence += slots[-1].end - slots[0].start
        per_person[pid] += 1
        check(
            sum(db.duration[s.activity] for s in slots)
            <= int(db.people[pid]["max_min_actius_dia"]),
            "R08",
            (pid, index),
        )
        for a, b in pairwise(slots):
            same = db.rooms[a.resources[-1]]["edifici"] == db.rooms[b.resources[-1]]["edifici"]
            transfer = 5 if same else 15
            gap = max(transfer, 15 if a.activity == "A04" else 0)
            check(b.start >= a.end + gap, "R08", (a, b))
            travel += transfer
            idle += b.start - a.end - gap
    moved = [s for s in plan if s.key in before and s != before[s.key]]
    return {
        "activities": len(plan),
        "participants": len(d0s),
        "days": len(daily),
        "median_days": median(per_person.values()),
        "max_days": max(per_person.values()),
        "waiting_min": idle,
        "transfer_min": travel,
        "presence_min": presence,
        "changed": len(moved),
        "people_changed": len({s.pid for s in moved}),
        "d0": d0s,
    }


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("plan", type=db.Path)
    parser.add_argument("--scenario", default="base", choices=["base", *db.scenarios])
    parser.add_argument("--base", type=db.Path)
    args = parser.parse_args()
    base = list(db.read_plan(args.base)) if args.base else []
    print(audit(list(db.read_plan(args.plan)), args.scenario, base))
