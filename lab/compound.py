"""Two-stage optimization of shared PET openings under simultaneous alerts."""

from collections import defaultdict

import instance as db
from audit import check
from disruptions import Alert, additional
from ortools.sat.python import cp_model as cp


def solver_for(model):
    solver = cp.CpSolver()
    solver.parameters.num_search_workers = 1
    solver.parameters.max_deterministic_time = 4
    solver.parameters.max_time_in_seconds = 20
    status = solver.solve(model)
    if status == cp.INFEASIBLE:
        return None
    check(status == cp.OPTIMAL, "incomplete compound solve", solver.status_name(status))
    return solver


def appointments(model, p, a, limits, prior=None):
    """Keep identities and pre-alert appointment times in every branch."""
    support = {(s.pid, s.visit): s.date for s in p.fixed}
    times = {}
    for v, grid in (("M", p.mri[a.mri]), ("P", p.pet[a.pet])):
        occupied = []
        for pid in p.ids:
            allowed = [
                t
                for t, price in grid.items()
                if not a.unavailable(pid, t // db.DAY)
                and (
                    not price or not isinstance(limits, dict) or price <= limits.get(t // db.DAY, 0)
                )
            ]
            if not allowed:
                model.add_bool_or([])
                return {}
            t = model.new_int_var_from_domain(cp.Domain.from_values(allowed), v + pid)
            times[pid, v] = t
            occupied.append(t)
            if prior is not None:
                old = prior[pid, v]
                if isinstance(old, int):
                    if old < a.trigger:
                        model.add(t == old)
                    else:
                        model.add(t >= a.trigger)
                else:
                    past = model.new_bool_var("started")
                    model.add(old < a.trigger).only_enforce_if(past)
                    model.add(old >= a.trigger).only_enforce_if(~past)
                    model.add(t == old).only_enforce_if(past)
                    model.add(t >= a.trigger).only_enforce_if(~past)
            if not isinstance(limits, dict) and v == "P":
                for slot, price in grid.items():
                    if price:
                        model.add(t != slot).only_enforce_if(~limits(slot // db.DAY, price))
        model.add_all_different(occupied)
    for pid in p.ids:
        md = model.new_int_var(*p.visits["M"]["window"], "mri")
        pd = model.new_int_var(*p.visits["P"]["window"], "pet")
        model.add_division_equality(md, times[pid, "M"], db.DAY)
        model.add_division_equality(pd, times[pid, "P"], db.DAY)
        model.add(md >= support[pid, "C"] + p.visits["M"]["after_days"])
        model.add(pd >= md + p.visits["P"]["after_days"])
        model.add(support[pid, "R"] >= pd + p.visits["R"]["after_days"])
    return times


def materialize(p, times, solver):
    slots = list(p.fixed)
    for (pid, v), t in times.items():
        pair = ("RM01", "RM_SALA") if v == "M" else ("PET01", "PET_SALA")
        slots.append(db.Slot(pid, v, p.visits[v]["activity"], solver.value(t), pair))
    return slots


def master(p, branches, protect):
    """Lower bound by common PET capacity plus explicitly modelled recourse branches."""
    model = cp.CpModel()
    levels = defaultdict(set)
    for grid in p.pet.values():
        for t, price in grid.items():
            if price:
                levels[t // db.DAY].add(price)

    def openings():
        flags = {}
        minutes = []
        count = []
        for d in sorted(levels):
            last = 0
            for price in sorted(levels[d]):
                flag = model.new_bool_var("open")
                flags[d, price] = flag
                minutes.append((price - last) * flag)
                if last:
                    model.add_implication(flag, flags[d, last])
                else:
                    count.append(flag)
                last = price
        return flags, sum(minutes), sum(count)

    shared, total, n_days = openings()
    regular, nominal, _ = openings()
    for key in shared:
        model.add_implication(regular[key], shared[key])
    base = appointments(model, p, Alert(), lambda d, k: regular[d, k])
    for left, right in zip(p.ids, p.ids[1:]):
        model.add(base[left, "P"] < base[right, "P"])
    if protect:
        # Each new participant needs one usable PET interval even in the relaxation.
        for grid in p.pet.values():
            model.add(
                sum(shared[t // db.DAY, k] if k else 1 for t, k in grid.items()) >= len(p.ids)
            )
        for a in branches:
            appointments(model, p, a, lambda d, k: shared[d, k], base)
    # Strictly prefer less shared time, then less routine time, fewer dates and earlier scans.
    cap = sum(max(v) for v in levels.values())
    cost = (total * (cap + 1) + nominal) * (len(levels) + 1) + n_days
    horizon = (p.visits["P"]["window"][1] + 1) * db.DAY
    model.minimize(cost * (len(base) * horizon + 1) + sum(base.values()))
    solver = solver_for(model)
    check(solver is not None, "no joint reservation policy", branches)
    plan = materialize(p, base, solver)
    budget = {}
    for (d, k), flag in shared.items():
        if solver.value(flag):
            budget[d] = max(k, budget.get(d, 0))
    check(sum(budget.values()) == solver.value(total), "reserve mismatch", budget)
    check(
        sum(h - l for l, h in additional(p.study, plan).values()) == solver.value(nominal),
        "nominal",
        budget,
    )
    return plan, budget


def recover(p, a, base, budget):
    prior = {(s.pid, s.visit): s.start for s in base if s.visit in ("M", "P")}
    model = cp.CpModel()
    times = appointments(model, p, a, budget, prior)
    if not times:
        return None
    changed = []
    displacement = []
    horizon = (p.visits["P"]["window"][1] + 1) * db.DAY
    for key, t in times.items():
        move = model.new_bool_var("move")
        model.add(t == prior[key]).only_enforce_if(~move)
        diff = model.new_int_var(0, horizon, "distance")
        model.add_abs_equality(diff, t - prior[key])
        changed.append(move)
        displacement.append(diff)
    model.minimize(sum(changed) * (horizon * len(changed) + 1) + sum(displacement))
    solver = solver_for(model)
    if solver is None:
        return None
    return materialize(p, times, solver)


def design(p):
    """Add violated branches until every alert has a verified repair at the lower bound."""
    branches = []
    trace = []
    while True:
        base, budget = master(p, branches, True)
        solutions = {}
        failures = []
        for a in p.alerts:
            plan = recover(p, a, base, budget)
            if plan is None:
                check(a not in branches, "inconsistent recourse", a)
                failures.append(a)
            else:
                solutions[a] = plan
        trace.append(
            {
                "bound": sum(budget.values()),
                "branches": len(branches),
                "failed": len(failures),
                "added": failures[:5],
            }
        )
        if not failures:
            return base, budget, solutions, trace
        branches.extend(failures[:5])
