"""Lower bounds for the synthetic cohort. All relaxations leave D0 free."""

from itertools import pairwise
from math import ceil

import instance as db
from audit import check
from ortools.sat.python import cp_model as cp


def window(pid, visit):
    lo, hi = db.visits[visit]
    row = db.people[pid]
    return range(max(0, db.day(row["d0_min"]) + lo), db.day(row["d0_max"]) + hi + 1)


def activity_days(model, pid, possible_days, count):
    """Put S and B in at most count shared dates; drop time-of-day and shared capacity."""
    first = window(pid, "S").start
    last = window(pid, "B").stop - 1
    dates = [model.new_int_var(first, last, f"date_{i}") for i in range(count)]
    for left, right in pairwise(dates):
        model.add(left < right)
    days = {}
    indices = {}
    actions = []
    loads = []
    limit = int(db.people[pid]["max_min_actius_dia"])
    for visit in ("S", "B"):
        for a in db.required(pid, visit):
            key = (visit, a)
            valid = possible_days(pid, visit, a)
            check(valid, "empty domain", (pid, key))
            d = model.new_int_var_from_domain(cp.Domain.from_values(valid), str(key))
            days[key] = d
            index = model.new_int_var(0, count - 1, f"index_{key}")
            indices[key] = index
            model.add_element(index, dates, d)
            actions.append(model.new_fixed_size_interval_var(d, 1, str(key)))
            loads.append(db.duration[a])
    model.add_cumulative(actions, loads, limit)
    anchor = days["B", "A09"]
    model.add(anchor >= db.day(db.people[pid]["d0_min"]))
    model.add(anchor <= db.day(db.people[pid]["d0_max"]))
    for (visit, a), d in days.items():
        low, high = db.visits[visit]
        model.add_linear_constraint(d - anchor, low, high)
        model.add(d <= days[visit, "A10"])
        if visit == "S":
            model.add(d >= days["S", "A01"])
        else:
            model.add(d >= days["S", "A10"])
    for visit in ("S", "B"):
        model.add(days[visit, "A03"] <= days[visit, "A02"])
        model.add(days[visit, "A02"] <= days[visit, "A08"])
    model.add(days["B", "A08"] <= anchor)
    for a, delay in (("A03", 2), ("A05", 1), ("A06", 1)):
        model.add(days["S", "A08"] >= days["S", a] + delay)
    if ("S", "A07") in days:
        model.add(days["S", "A07"] != days["S", "A06"])
    return days, indices


def relaxed_dates(pid, visit, activity):
    """Necessary conditions only. Ignore exact hours, buffers and other patients."""
    for slot in db.fixed.values():
        if slot.key == (pid, visit, activity):
            return [slot.date]
    possible = {d for d in window(pid, visit) if db.availability[pid, db.when(d).isoweekday()]}
    for group in db.groups[activity]:
        possible.intersection_update(free_dates[group])
    return sorted(possible)


free_dates = {group: set() for group in db.members}
for row in db.calendar:
    if row["status"] == "FREE":
        free_dates[db.rooms[row["resource_id"]]["group_id"]].add(db.day(row["data"]))


def protect_tau(model, days):
    """Same-day PET loss must leave a later date before the fixed basal starts."""
    if ("S", "A07") in days:
        for (visit, _), day in days.items():
            if visit == "B":
                model.add(days["S", "A07"] < day)


def patient_options(pid, followups, *, robust=False):
    row = db.people[pid]
    limit = int(row["max_min_actius_dia"])
    minutes = {v: sum(db.duration[a] for a in db.required(pid, v)) for v in db.visits}
    follow = {v: ceil(minutes[v] / limit) for v in followups}
    raw = ceil((minutes["S"] + minutes["B"]) / limit)
    target = db.day(row["d0_preferit"])
    first, last = db.day(row["d0_min"]), db.day(row["d0_max"])
    floor = min(abs(d - target) for d in relaxed_dates(pid, "B", "A09") if first <= d <= last)
    options = []
    excluded = []
    max_count = sum(len(db.required(pid, v)) for v in ("S", "B"))
    for count in range(raw, max_count + 1):
        model = cp.CpModel()
        days, _ = activity_days(model, pid, relaxed_dates, count)
        if robust:
            protect_tau(model, days)
        deviation = model.new_int_var(0, max(abs(first - target), abs(last - target)), "deviation")
        model.add_abs_equality(deviation, days["B", "A09"] - target)
        model.minimize(deviation)
        solver = cp.CpSolver()
        solver.parameters.num_search_workers = 1
        solver.parameters.max_deterministic_time = 1
        status = solver.solve(model)
        if status == cp.INFEASIBLE:
            excluded.append(count)
            continue
        check(status == cp.OPTIMAL, "unproved relaxation", (pid, count, solver.status_name(status)))
        delta = solver.value(deviation)
        if not options or delta < options[-1]["deviation"]:
            options.append(
                {
                    "initial": count,
                    "followup": follow,
                    "days": count + sum(follow.values()),
                    "deviation": delta,
                }
            )
        if delta == floor:
            break
    check(options, "relaxation has no solution", pid)
    return {"capacity": raw, "excluded": excluded, "options": options}


def lower_bounds(*, robust=False):
    # A person's follow-ups cannot share dates with other visits for the same D0.
    followups = list(db.visits)[2:]
    end = max(db.visits[v][1] for v in ("S", "B"))
    for v in followups:
        check(db.visits[v][0] > end, "overlapping window", v)
        end = db.visits[v][1]
    return {pid: patient_options(pid, followups, robust=robust) for pid in db.people}


def frontier(bounds):
    """Min-plus convolution. Keep one allocation per nondominated aggregate point."""
    states = {(0, 0): {}}
    for pid, row in bounds.items():
        candidates = {}
        for (used, cost), assignment in states.items():
            for option in row["options"]:
                point = used + option["days"], cost + option["deviation"]
                candidates[point] = {**assignment, pid: option}
        states = {}
        best = float("inf")
        for point in sorted(candidates):
            if point[1] < best:
                states[point] = candidates[point]
                best = point[1]
    return states


if __name__ == "__main__":
    for point in frontier(lower_bounds()):
        print(point)
