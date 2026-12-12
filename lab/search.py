"""Experimental, bounded, one-visit-at-a-time search for the synthetic exercise."""

from collections import defaultdict
from itertools import combinations, pairwise, product

import instance as db
from ortools.sat.python import cp_model as cp


def exclude(windows, start, end):
    remaining = []
    for left, right in windows:
        if start > left:
            remaining.append((left, min(right, start)))
        if end < right:
            remaining.append((max(left, end), right))
    return remaining


class Calendar:
    def __init__(self, scenario, retained=(), *, availability=None):
        self.scenario = scenario
        self.availability = db.availability if availability is None else availability
        self.event = db.scenarios.get(scenario, {})
        cancelled = self.event.get("reference") if scenario in ("E01", "E02") else None
        self.shock = scenario if isinstance(scenario, db.Shock) else None
        if self.shock:
            cancelled = self.shock.cancelled
        self.locks = {s.key: s for ref, s in db.fixed.items() if ref != cancelled}
        self.free = defaultdict(list)
        closed = {row["data"] for row in db.read("tancaments")}
        for row in db.calendar:
            if row["data"] in closed:
                continue
            if row["status"] == "FREE" or (
                row["status"] == "RESERVED" and row["reference"] == cancelled
            ):
                key = row["resource_id"], db.day(row["data"])
                self.free[key].append((db.minute(row["inici"]), db.minute(row["fi"])))
        if cancelled:
            original = db.fixed[cancelled]
            for rid in original.resources:
                key = rid, original.date
                merged = []
                for left, right in sorted(self.free[key]):
                    if merged and merged[-1][1] == left:
                        merged[-1] = merged[-1][0], right
                    else:
                        merged.append((left, right))
                self.free[key] = merged
        if scenario in ("E01", "E03"):
            key = self.event["target_id"], db.day(self.event["data_o_periode"])
            self.free[key] = exclude(
                self.free[key], db.minute(self.event["inici"]), db.minute(self.event["fi"])
            )
        if self.shock and self.shock.kind == "outage":
            self.free[self.shock.target, self.shock.date] = []
        for s in retained:
            self.reserve(s)
        self.trigger = db.cut(scenario)

    def reserve(self, slot):
        if slot.key in self.locks:
            return
        for rid in slot.resources:
            k = rid, slot.date
            self.free[k] = exclude(self.free[k], slot.start % db.DAY, slot.end % db.DAY + 10)

    def options(self, pid, visit, activity, dates):
        key = pid, visit, activity
        if key in self.locks:
            s = self.locks[key]
            if s.date in dates:
                yield s.start, s.start, s.resources
            return
        duration = db.duration[activity]
        pairs = list(product(*(db.members[group] for group in db.groups[activity])))
        for d in dates:
            if (
                self.shock
                and self.shock.kind == "absence"
                and pid == self.shock.target
                and d == self.shock.date
            ):
                continue
            for opened, closed in self.availability.get((pid, db.when(d).isoweekday()), ()):
                for resource, room in pairs:
                    for a, b in self.free[resource, d]:
                        for c, e in self.free[room, d]:
                            start = max(d * db.DAY + max(opened, a, c), self.trigger)
                            last = d * db.DAY + min(closed, b - 10, e - 10) - duration
                            if start <= last:
                                if self.scenario == "E02" and pid == self.event["target_id"]:
                                    cancelled = db.fixed[self.event["reference"]]
                                    if start < cancelled.end and last + duration > cancelled.start:
                                        if start + duration <= cancelled.start:
                                            yield (
                                                start,
                                                cancelled.start - duration,
                                                (resource, room),
                                            )
                                        start = cancelled.end
                                if start <= last:
                                    yield start, last, (resource, room)


def greedy(cal, pid, visit, d0, first, last):
    """Insert in protocol priority order, keeping the earliest compatible start."""
    required = db.required(pid, visit)
    chosen = {a: cal.locks[pid, visit, a] for a in required if (pid, visit, a) in cal.locks}
    if any(not first <= s.date <= last for s in chosen.values()):
        return None
    order = ("A01", "A06", "A07", "A05", "A03", "A02", "A08", "A09", "A04", "A10")
    for a in order:
        if a not in required or a in chosen:
            continue
        earliest = first * db.DAY
        if "A01" in chosen:
            earliest = chosen["A01"].end
        if a == "A01" and chosen:
            latest = min(s.start for s in chosen.values()) - db.duration[a]
        else:
            latest = (last + 1) * db.DAY
        if a == "A02":
            earliest = chosen["A03"].end
        if a == "A08":
            earliest = chosen["A02"].end
            for other, delay in (("A05", 1), ("A06", 1), ("A03", 2)):
                if other in chosen and (visit == "S" or other == "A05"):
                    earliest = max(earliest, (chosen[other].date + delay) * db.DAY + 480)
        if a == "A09":
            earliest = chosen["A08"].end
        if a == "A10":
            earliest = max(s.end for s in chosen.values())
        dates = [d0] if a == "A09" and visit == "B" else range(first, last + 1)
        best = None
        for left, right, pair in cal.options(pid, visit, a, dates):
            d = left // db.DAY
            if best and d > best.date:
                break
            if a == "A07" and "A06" in chosen and chosen["A06"].date == d:
                continue
            today = sorted((s for s in chosen.values() if s.date == d), key=lambda s: s.start)
            if sum(db.duration[s.activity] for s in today) + db.duration[a] > int(
                db.people[pid]["max_min_actius_dia"]
            ):
                continue
            t = max(left, earliest)
            for s in today:
                transfer = (
                    5
                    if db.rooms[pair[-1]]["edifici"] == db.rooms[s.resources[-1]]["edifici"]
                    else 15
                )
                gap = max(transfer, 10 if set(pair).intersection(s.resources) else 0)
                if t + db.duration[a] + (15 if a == "A04" else gap) <= s.start:
                    break
                t = max(t, s.end + (15 if s.activity == "A04" else gap))
            if t <= min(right, latest) and (not best or t < best.start):
                best = db.Slot(pid, visit, a, t, pair)
        if best is None:
            return None
        chosen[a] = best
    return list(chosen.values())


def solve_visit(cal, pid, visit, d0, mode, old=(), upper=None):
    model = cp.CpModel()
    lo, hi = db.visits[visit]
    first = max(0, d0 + lo)
    last = min(d0 + hi, upper if upper is not None else d0 + hi)
    if mode == "greedy":
        return greedy(cal, pid, visit, d0, first, last)
    starts, days, choices = {}, {}, {}
    actions = db.required(pid, visit)
    prior = {s.activity: s for s in old}
    changed, intervals = [], []
    for a in actions:
        dates = [d0] if a == "A09" and visit == "B" else range(first, last + 1)
        options = list(cal.options(pid, visit, a, dates))
        if not options:
            return None
        choices[a] = options
        domain = cp.Domain.from_intervals([[l, r] for l, r, _ in options])
        starts[a] = model.new_int_var_from_domain(domain, a)
        days[a] = model.new_int_var(first, last, f"day_{a}")
        model.add_division_equality(days[a], starts[a], db.DAY)
        intervals.append(model.new_fixed_size_interval_var(days[a], 1, f"active_{a}"))
        if a in prior:
            move = model.new_bool_var(f"change_{a}")
            can_retain = any(
                l <= prior[a].start <= r and pair == prior[a].resources for l, r, pair in options
            )
            if can_retain:
                model.add(starts[a] == prior[a].start).only_enforce_if(~move)
                model.add(starts[a] != prior[a].start).only_enforce_if(move)
            else:
                model.add(move == 1)
            changed.append(move)

    model.add_cumulative(
        intervals, [db.duration[a] for a in actions], int(db.people[pid]["max_min_actius_dia"])
    )
    building = {a: db.rooms[choices[a][0][2][-1]]["edifici"] for a in actions}

    def gap(a, b):
        if building[a] != building[b] or a == "A04":
            return 15
        # Reserve a full turnaround if two tasks may use the same physical pair.
        return 10 if set(db.groups[a]) & set(db.groups[b]) else 5

    for a, b in combinations(actions, 2):
        before = model.new_bool_var(f"{a}_before_{b}")
        model.add(starts[b] >= starts[a] + db.duration[a] + gap(a, b)).only_enforce_if(before)
        model.add(starts[a] >= starts[b] + db.duration[b] + gap(b, a)).only_enforce_if(~before)
    for a in actions:
        if visit == "S" and a != "A01":
            model.add(starts[a] > starts["A01"])
        if a != "A10":
            model.add(starts[a] < starts["A10"])
    model.add(starts["A03"] < starts["A02"])
    if "A08" in actions:
        model.add(starts["A08"] > starts["A02"])
    if "A09" in actions:
        model.add(starts["A09"] > starts["A08"])
    if visit == "S":
        extra = 3 if cal.scenario == "E04" and pid == cal.event["target_id"] else 0
        model.add(days["A08"] >= days["A05"] + 1 + extra)
        model.add(days["A08"] >= days["A06"] + 1)
        model.add(days["A08"] >= days["A03"] + 2)
        if "A07" in actions:
            model.add(days["A07"] != days["A06"])
    if visit in ("W8", "W16"):
        model.add(days["A08"] >= days["A05"] + 1)

    if mode == "compact" or changed:
        # Count distinct days by the first occurrence in a stable activity order.
        used = []
        for i, a in enumerate(actions):
            new_day = model.new_bool_var(f"new_{a}")
            matches = []
            for b in actions[:i]:
                match = model.new_bool_var(f"same_{a}_{b}")
                model.add(days[a] == days[b]).only_enforce_if(match)
                model.add(days[a] != days[b]).only_enforce_if(~match)
                matches.append(match)
            model.add_bool_or([new_day, *matches])
            used.append(new_day)
        # One change dominates all possible days, one day dominates the span.
        span = model.new_int_var(0, (last - first + 1) * db.DAY, "span")
        earliest = model.new_int_var(first * db.DAY, (last + 1) * db.DAY, "first")
        model.add_min_equality(earliest, list(starts.values()))
        model.add(span == starts["A10"] - earliest)
        factor = (last - first + 1) * db.DAY + 1
        model.minimize((sum(changed) * (len(actions) + 1) + sum(used)) * factor + span)

    solver = cp.CpSolver()
    solver.parameters.num_search_workers = 1
    solver.parameters.max_deterministic_time = 0.05
    solver.parameters.max_time_in_seconds = 2
    solver.parameters.random_seed = 42
    status = solver.solve(model)
    if status not in (cp.OPTIMAL, cp.FEASIBLE):
        return None
    slots = []
    for a in actions:
        t = solver.value(starts[a])
        pairs = [pair for l, r, pair in choices[a] if l <= t <= r]
        pair = prior[a].resources if a in prior and prior[a].resources in pairs else pairs[0]
        slots.append(db.Slot(pid, visit, a, t, pair))
    return slots


def build(mode):
    cal = Calendar("base")
    plan = []
    for pid, row in db.people.items():
        anchors = range(db.day(row["d0_min"]), db.day(row["d0_max"]) + 1)
        for anchor in sorted(anchors, key=lambda x: abs(x - db.day(row["d0_preferit"]))):
            baseline = solve_visit(cal, pid, "B", anchor, mode)
            if not baseline:
                continue
            # This decomposition conservatively puts S and B on different dates.
            cutoff = min(s.date for s in baseline) - 1
            selection = solve_visit(cal, pid, "S", anchor, mode, upper=cutoff)
            if not selection:
                continue
            candidate = selection + baseline
            for visit in list(db.visits)[2:]:
                followup = solve_visit(cal, pid, visit, anchor, mode)
                if not followup:
                    break
                candidate.extend(followup)
            else:
                plan.extend(candidate)
                for slot in candidate:
                    cal.reserve(slot)
                break
        else:
            raise RuntimeError(f"{pid}: search incomplete, global feasibility unknown")
    return plan


def repair(base, scenario, expand=True):
    if scenario not in ("E01", "E02", "E03", "E04"):
        raise ValueError(scenario)
    event = db.scenarios[scenario]
    if scenario in ("E01", "E03"):
        affected = {
            s.pid
            for s in base
            if s.date == db.day(event["data_o_periode"])
            and event["target_id"] in s.resources
            and s.start % db.DAY < db.minute(event["fi"])
            and s.end % db.DAY + 10 > db.minute(event["inici"])
        }
        if scenario == "E01":
            affected.add(db.fixed[event["reference"]].pid)
    else:
        affected = {"P001"}
    attempts = [sorted(affected)]
    if expand and scenario == "E03":
        latest = max(s.date for s in base if s.visit == "B" and s.pid in affected)
        neighbors = sorted(
            {
                s.pid
                for s in base
                if s.visit == "S"
                and s.pid not in affected
                and s.date < latest
                and event["target_id"] in s.resources
            }
        )
        attempts.extend(sorted(affected) + [neighbor] for neighbor in neighbors)
        attempts.append(sorted(affected) + neighbors)
    for participants in attempts:
        result = try_repair(base, scenario, participants)
        if result is not None:
            return result
    raise RuntimeError(f"{scenario}: no local repair found, global feasibility unknown")


def try_repair(base, scenario, participants):
    retained = [s for s in base if s.pid not in participants or s.visit != "S"]
    cal = Calendar(scenario, retained)
    for pid in participants:
        old = [s for s in base if s.pid == pid and s.visit == "S"]
        for s in old:
            if s.start < cal.trigger:
                cal.locks[s.key] = s
        basal = [s for s in base if s.pid == pid and s.visit == "B"]
        anchor = next(s.date for s in basal if s.activity == "A09")
        new = solve_visit(cal, pid, "S", anchor, "compact", old, min(s.date for s in basal) - 1)
        if not new:
            return None
        for slot in new:
            cal.reserve(slot)
        retained.extend(new)
    return retained


def tighten(plan):
    """Jointly shift appointment times on fixed days and resources to reduce idle time."""
    cal = Calendar("base")
    model = cp.CpModel()
    starts = {}
    daily = defaultdict(list)
    by_resource = defaultdict(list)
    for s in plan:
        windows = [
            [lo, hi] for lo, hi, pair in cal.options(*s.key, [s.date]) if pair == s.resources
        ]
        t = model.new_int_var_from_domain(cp.Domain.from_intervals(windows), str(s.key))
        starts[s.key] = t
        model.add_hint(t, s.start)
        daily[s.pid, s.date].append(s)
        for rid in s.resources:
            by_resource[rid, s.date].append(s)

    def preserve(sequence, turnaround):
        sequence.sort(key=lambda s: s.start)
        for a, b in pairwise(sequence):
            if turnaround:
                pause = 10
            else:
                cross = db.rooms[a.resources[-1]]["edifici"] != db.rooms[b.resources[-1]]["edifici"]
                pause = 15 if cross or a.activity == "A04" else 5
            model.add(starts[a.key] + db.duration[a.activity] + pause <= starts[b.key])

    spans = []
    for slots in daily.values():
        preserve(slots, False)
        spans.append(starts[slots[-1].key] - starts[slots[0].key])
    for slots in by_resource.values():
        preserve(slots, True)
    model.minimize(sum(spans))
    solver = cp.CpSolver()
    solver.parameters.num_search_workers = 1
    solver.parameters.max_deterministic_time = 0.3
    solver.parameters.max_time_in_seconds = 3
    if solver.solve(model) not in (cp.OPTIMAL, cp.FEASIBLE):
        return list(plan)
    return [s._replace(start=solver.value(starts[s.key])) for s in plan]
