"""Try to attain the relaxed attendance bound using shared, minute-level calendars."""

from collections import defaultdict
from itertools import combinations

import instance as db
from audit import audit, check
from bounds import activity_days, protect_tau, window
from ortools.sat.python import cp_model as cp
from search import Calendar, tighten


def select_pair(model, cal, pid, key, dates, occupancy):
    """Choose one compatible pair and occupy both resources for the full turnover."""
    options = defaultdict(list)
    for left, right, pair in cal.options(pid, *key, dates):
        options[pair].append((left, right))
    if not options:
        return None, {}
    domain = cp.Domain.from_intervals([w for windows in options.values() for w in windows])
    start = model.new_int_var_from_domain(domain, str(key))
    choices = {}
    for pair, windows in options.items():
        use = model.new_bool_var(str((key, pair)))
        choices[pair] = use
        model.add_linear_expression_in_domain(
            start, cp.Domain.from_intervals(windows)
        ).only_enforce_if(use)
        interval = model.new_optional_fixed_size_interval_var(
            start, db.duration[key[1]] + 10, use, str(pair)
        )
        for rid in pair:
            occupancy[rid].append(interval)
    model.add_exactly_one(choices.values())
    return start, choices


def building_of(activity):
    rooms = db.members[db.groups[activity][-1]]
    buildings = {db.rooms[r]["edifici"] for r in rooms}
    check(len(buildings) == 1, "mixed buildings", activity)
    return next(iter(buildings))


def add_order(model, starts):
    for (visit, a), start in starts.items():
        if visit == "S" and a != "A01":
            model.add(starts["S", "A01"] < start)
        if visit == "B":
            model.add(starts["S", "A10"] < start)
        if a != "A10":
            model.add(start < starts[visit, "A10"])
        if a == "A02":
            model.add(starts[visit, "A03"] < start)
        if a == "A08":
            model.add(starts[visit, "A02"] < start)
        if a == "A09":
            model.add(starts[visit, "A08"] < start)
    # Each activity type has a single building in this instance. Spacing all
    # pairs is equivalent to spacing neighbors because each task takes >=20 min.
    building = {a: building_of(a) for _, a in starts}
    for left, right in combinations(starts, 2):
        a, b = left[1], right[1]
        transfer = 5 if building[a] == building[b] else 15
        forward = 15 if a == "A04" else transfer
        back = 15 if b == "A04" else transfer
        order = model.new_bool_var("before")
        model.add(starts[left] + db.duration[a] + forward <= starts[right]).only_enforce_if(order)
        model.add(starts[right] + db.duration[b] + back <= starts[left]).only_enforce_if(~order)


def plan_block(cal, pid, block, count, d0=None, deviation=None, trace=None, *, robust=False):
    """Open S and B jointly, or one follow-up, with at most count attendance days."""
    model = cp.CpModel()
    if block == "initial":

        def candidate_dates(person, visit, activity):
            options = cal.options(person, visit, activity, window(person, visit))
            return sorted({lo // db.DAY for lo, _, _ in options})

        days, indices = activity_days(model, pid, candidate_dates, count)
        if robust:
            protect_tau(model, days)
            if ("S", "A07") in days:
                reserve = model.new_int_var_from_domain(
                    cp.Domain.from_values(candidate_dates(pid, "S", "A07")), "later PET"
                )
                model.add(reserve > days["S", "A07"])
                model.add(reserve > days["S", "A06"])
                for (visit, _), d in days.items():
                    if visit == "B":
                        model.add(reserve <= d)
            # Heuristic buffers for a late MRI report and a lost imaging day.
            mri_weekdays = {db.when(d).isoweekday() for d in candidate_dates(pid, "S", "A05")}
            mri_buffer = 8 if len(mri_weekdays) == 1 else 6
            for (v, _), d in days.items():
                if v == "B":
                    model.add(days["S", "A05"] + mri_buffer <= d)
                    model.add(days["S", "A06"] + 5 <= d)
        if deviation is not None:
            target = db.day(db.people[pid]["d0_preferit"])
            model.add_linear_constraint(days["B", "A09"] - target, -deviation, deviation)
    else:
        lo, hi = db.visits[block]
        dates = [model.new_int_var(d0 + lo, d0 + hi, "day") for _ in range(count)]
        for i in range(1, count):
            model.add(dates[i] > dates[i - 1])
        days, indices = {}, {}
        for a in db.required(pid, block):
            key = block, a
            day = model.new_int_var(d0 + lo, d0 + hi, str(key))
            index = model.new_int_var(0, count - 1, "index")
            model.add_element(index, dates, day)
            days[key], indices[key] = day, index
        model.add_cumulative(
            [model.new_fixed_size_interval_var(day, 1, str(k)) for k, day in days.items()],
            [db.duration[a] for _, a in days],
            int(db.people[pid]["max_min_actius_dia"]),
        )
        if block in ("W8", "W16"):
            model.add(days[block, "A08"] > days[block, "A05"])

    occupancy = defaultdict(list)
    starts, choices = {}, {}
    opening = [model.new_int_var(0, db.DAY, "in") for _ in range(count)]
    closing = [model.new_int_var(0, db.DAY, "out") for _ in range(count)]
    spans = [end - start for start, end in zip(opening, closing, strict=True)]
    for span in spans:
        model.add(span >= 0)
    on_date = [defaultdict(list) for _ in range(count)]
    for key, day in days.items():
        v, a = key
        possible = window(pid, v) if block == "initial" else range(d0 + lo, d0 + hi + 1)
        start, choices[key] = select_pair(model, cal, pid, key, possible, occupancy)
        if start is None:
            return None
        starts[key] = start
        clock = model.new_int_var(0, db.DAY - 1, "clock")
        model.add(start == day * db.DAY + clock)
        for i in range(count):
            here = model.new_bool_var("here")
            floor = building_of(a)
            on_date[i][floor].append((here, db.duration[a]))
            model.add(indices[key] == i).only_enforce_if(here)
            model.add(indices[key] != i).only_enforce_if(~here)
            model.add(opening[i] <= clock).only_enforce_if(here)
            model.add(closing[i] >= clock + db.duration[a]).only_enforce_if(here)
    # Each day needs its active minutes, at least five minutes between tasks,
    # and at least one ten-minute surcharge if it spans two buildings.
    for span, buildings in zip(spans, on_date, strict=True):
        workload = sum(
            (duration + 5) * present for group in buildings.values() for present, duration in group
        )
        used = []
        for group in buildings.values():
            active = model.new_bool_var("uses_building")
            model.add_max_equality(active, [present for present, _ in group])
            used.append(active)
        model.add(span >= workload - 5 + 10 * (sum(used) - 1))
    for uses in occupancy.values():
        model.add_no_overlap(uses)
    add_order(model, starts)
    model.minimize(sum(spans))
    solver = cp.CpSolver()
    solver.parameters.num_search_workers = 1
    solver.parameters.max_deterministic_time = 0.25 if block == "initial" else 0.035
    solver.parameters.max_time_in_seconds = 3
    status = solver.solve(model)
    if status == cp.UNKNOWN:
        solver.parameters.max_deterministic_time *= 5
        solver.parameters.max_time_in_seconds = 8
        status = solver.solve(model)
    if trace is not None:
        trace.append(
            {
                "participant": pid,
                "block": block,
                "status": solver.status_name(status),
                "presence_min": solver.objective_value,
                "bound_min": solver.best_objective_bound,
            }
        )
    if status not in (cp.FEASIBLE, cp.OPTIMAL):
        if status == cp.MODEL_INVALID:
            raise ValueError(solver.solution_info())
        return None
    return [
        db.Slot(
            pid,
            v,
            a,
            solver.value(start),
            next(pair for pair, use in choices[v, a].items() if solver.value(use)),
        )
        for (v, a), start in starts.items()
    ]


def construct(bounds, order, trace=None, *, robust=False):
    cal = Calendar("base")
    plan = []
    for pid in order:
        slots = plan_block(
            cal,
            pid,
            "initial",
            bounds[pid]["initial"],
            deviation=bounds[pid]["deviation"],
            trace=trace,
            robust=robust,
        )
        if slots is None:
            raise RuntimeError(f"{pid} initial: search incomplete")
        for s in slots:
            cal.reserve(s)
        plan.extend(slots)
    anchors = {s.pid: s.date for s in plan if s.visit == "B" and s.activity == "A09"}
    # When a scarce resource was taken by an earlier patient, reopen that
    # follow-up round for the cohort and give the blocked patient priority.
    for visit in list(db.visits)[2:]:
        priority = list(order)
        tried = set()
        while tuple(priority) not in tried:
            tried.add(tuple(priority))
            cal = Calendar("base", plan)
            round_slots = []
            for pid in priority:
                count = bounds[pid]["followup"][visit]
                slots = plan_block(cal, pid, visit, count, anchors[pid], trace=trace)
                if slots is None:
                    priority.remove(pid)
                    priority.insert(0, pid)
                    break
                for s in slots:
                    cal.reserve(s)
                round_slots.extend(slots)
            else:
                plan.extend(round_slots)
                break
        else:
            raise RuntimeError(f"{visit}: search incomplete for tried orders")
    return tighten(plan)


def repair_joint(base, scenario, *, active=None):
    """Repair all selections at once, keeping the basal and later visits fixed."""
    shock = scenario if isinstance(scenario, db.Shock) else None
    if not shock and scenario not in ("E01", "E02", "E03", "E04"):
        raise ValueError(f"Unsupported incident: {scenario}")
    audit(base)
    try:
        audit(base, scenario, base)
    except ValueError:
        pass
    else:
        return list(base), {"status": "unchanged", "changed_lower_bound": 0}

    model = cp.CpModel()
    if active is None:
        active = set(db.people)
    cal = Calendar(scenario, [s for s in base if s.pid not in active or s.visit not in ("S", "B")])
    occupancy = defaultdict(list)
    changed = []
    displacement = []
    decisions = {}
    anchors = {s.pid: s.date for s in base if s.visit == "B" and s.activity == "A09"}
    initial = [s for s in base if s.visit in ("S", "B")]
    for pid, anchor in anchors.items():
        if pid not in active:
            continue
        starts, days = {}, {}
        intervals, demands = [], []
        for s in initial:
            if s.pid != pid:
                continue
            key = s.visit, s.activity
            if s.start < cal.trigger or s.visit == "B":
                cal.locks[s.key] = s
            low, high = db.visits[s.visit]
            dates = range(max(0, anchor + low), anchor + high + 1)
            t, pairs = select_pair(model, cal, pid, key, dates, occupancy)
            if t is None:
                if shock:
                    return None, {"status": "INFEASIBLE", "empty_domain": s.key}
                raise RuntimeError(f"No candidate for {s.key} in the repair neighborhood")
            starts[key] = t
            decisions[s.key] = t, pairs
            date = model.new_int_var(dates.start, dates.stop - 1, "date")
            model.add_division_equality(date, t, db.DAY)
            days[key] = date
            intervals.append(model.new_fixed_size_interval_var(date, 1, "active"))
            demands.append(db.duration[s.activity])
            if s.key in cal.locks:
                continue
            move = model.new_bool_var("changed")
            if s.resources in pairs:
                model.add(t == s.start).only_enforce_if(~move)
                model.add_implication(~move, pairs[s.resources])
            else:
                model.add(move == 1)
            changed.append(move)
            distance = model.new_int_var(0, len(dates) * db.DAY, "distance")
            model.add_abs_equality(distance, t - s.start)
            displacement.append(distance)
        model.add_cumulative(intervals, demands, int(db.people[pid]["max_min_actius_dia"]))
        add_order(model, starts)
        extra = 3 if scenario == "E04" and pid == cal.event["target_id"] else 0
        if shock and shock.kind == "report" and pid == shock.target:
            extra = shock.delay
        for a, delay in (("A03", 2), ("A05", 1 + extra), ("A06", 1)):
            model.add(starts["S", "A08"] >= (days["S", a] + delay) * db.DAY + 480)
        if ("S", "A07") in days:
            model.add(days["S", "A07"] != days["S", "A06"])
    for uses in occupancy.values():
        model.add_no_overlap(uses)
    weight = len(changed) * (db.visits["S"][1] - db.visits["S"][0] + 1) * db.DAY + 1
    model.minimize(sum(changed) * weight + sum(displacement))
    solver = cp.CpSolver()
    solver.parameters.num_search_workers = 1
    solver.parameters.max_deterministic_time = 1.5
    solver.parameters.max_time_in_seconds = 6
    status = solver.solve(model)
    if status not in (cp.OPTIMAL, cp.FEASIBLE):
        if shock and status in (cp.INFEASIBLE, cp.UNKNOWN):
            return None, {"status": solver.status_name(status)}
        raise RuntimeError(f"Repair with fixed B: {solver.status_name(status)}")
    result = [s for s in base if s.key not in decisions]
    for key, (t, pairs) in decisions.items():
        pair = next(pair for pair, use in pairs.items() if solver.value(use))
        result.append(db.Slot(*key, solver.value(t), pair))
    audit(result, scenario, base)
    return result, {
        "status": solver.status_name(status),
        "changed_lower_bound": int(solver.best_objective_bound) // weight,
    }
