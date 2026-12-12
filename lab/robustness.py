"""Finite stochastic experiment on the screening phase, one disruption at a time."""

import argparse
import csv
import json
from collections import Counter
from itertools import product
from tempfile import TemporaryDirectory

import instance as db
import ortools
from audit import audit, check
from bounds import frontier, lower_bounds
from cohort import construct, repair_joint
from verify_capacity import digest
from verify_frontier import check_inputs, deviation_days

FAMILIES = ("PET", "RM", "absence", "report")
DELAYS = (1, 3, 5)
NOTICES = (0, 7)
BASES = tuple(range(140, 146))
# A construction order found in the laboratory. Its role is to produce a witness,
# never to define the bound or change the simulated incidents.
ORDER = ("P001", "P002", "P005", "P003", "P008", "P007", "P006", "P004", "P009", "P010")
DESIGN = "143R"
PROFILES = {
    "balanced": (1, 1, 1, 1),
    **{family: tuple(7 if other == family else 1 for other in FAMILIES) for family in FAMILIES},
}


def scenarios():
    """Common exogenous keys. Patient-relative dates are resolved on the original agenda."""
    last = max(db.day(p["d0_max"]) for p in db.people.values()) + db.visits["S"][1]
    for family, rid in (("PET", "PET01"), ("RM", "RM01")):
        dates = {
            r["data"]
            for r in db.calendar
            if r["resource_id"] == rid
            and r["status"] in ("FREE", "RESERVED")
            and 0 <= db.day(r["data"]) <= last
        }
        for iso in sorted(dates):
            yield family, iso, 0
    for pid in db.people:
        yield "absence", pid, 0
        for delay in DELAYS:
            yield "report", pid, delay


def realize(base, key, notice):
    family, target, delay = key
    if family in ("PET", "RM"):
        day = db.day(target)
        kind = "outage"
        target = family + "01"
        active = {s.pid for s in base if s.date == day and target in s.resources}
    else:
        activity = "A06" if family == "absence" else "A05"
        scan = next(s for s in base if s.key == (target, "S", activity))
        day = scan.date + int(family == "report")
        kind = family
        active = {target}
    # A missing report becomes known only when due. It cannot be anticipated.
    lead = 0 if kind == "report" else notice
    trigger = max(0, (day - lead) * db.DAY + 480)
    return db.Shock(kind, target, day, trigger, delay), active


def replay(base, case):
    """Apply just the exported delta to the matching baseline and recheck all constraints."""
    key = case["key"]
    shock, active = realize(base, key, case["notice"])
    check(tuple(case["shock"]) == shock, "shock", key)
    check(case["scope"] in ("direct", "cohort"), "scope", key)
    if case["status"] in ("INFEASIBLE", "UNKNOWN"):
        check(
            "delta" not in case and "metrics" not in case and case["scope"] == "cohort",
            "unexpected plan",
            key,
        )
        try:
            audit(base, shock, base)
        except ValueError:
            pass
        else:
            raise ValueError(f"Unchanged baseline feasible for {key}")
        return None
    check(case["status"] in ("unchanged", "FEASIBLE", "OPTIMAL"), "status", key)
    edits = {}
    for pid, v, a, t, resources in case["delta"]:
        s = db.Slot(pid, v, a, t, tuple(resources))
        check(v == "S" and (case["scope"] == "cohort" or pid in active), "scope", s)
        edits[s.key] = s
    result = [edits.get(s.key, s) for s in base]
    metrics = audit(result, shock, base)
    check(metrics["changed"] == len(case["delta"]), "edit count", key)
    check((case["status"] == "unchanged") == (not edits), "unchanged", key)
    if case["status"] == "OPTIMAL":
        check(case["changed_lower_bound"] == metrics["changed"], "bound", key)
    return {
        k: metrics[k] for k in ("days", "changed", "people_changed", "waiting_min", "presence_min")
    }


def evaluate(base, key, notice):
    shock, active = realize(base, key, notice)
    result, proof = repair_joint(base, shock, active=active)
    scope = "direct"
    if result is None:
        scope = "cohort"
        result, proof = repair_joint(base, shock)
    case = {"key": key, "notice": notice, "shock": shock, "scope": scope, **proof}
    if result is not None:
        before = {s.key: s for s in base}
        case["delta"] = [s for s in result if s != before[s.key]]
        case["metrics"] = replay(base, case)
    return case


def risk(cases, notice, weights):
    """Conditional on one incident. Keep solver uncertainty separate from proven failure."""
    check(
        len(weights) == len(FAMILIES) and all(w >= 0 for w in weights) and sum(weights) > 0,
        "weights",
        weights,
    )
    family_weight = dict(zip(FAMILIES, weights, strict=True))
    selected = [c for c in cases if c["notice"] == (0 if c["key"][0] == "report" else notice)]
    sizes = Counter(c["key"][0] for c in selected)
    check(set(sizes) == set(FAMILIES), "families", sizes)
    totals = Counter()
    for case in selected:
        family = case["key"][0]
        mass = family_weight[family] / sum(weights) / sizes[family]
        status = case["status"]
        if status in ("INFEASIBLE", "UNKNOWN"):
            totals[status] += mass
            continue
        metrics = case["metrics"]
        if status == "unchanged":
            totals["unchanged"] += mass
        else:
            totals[case["scope"]] += mass
        totals["covered"] += mass
        totals["changes"] += mass * metrics["changed"]
        if metrics["changed"] <= 3:
            totals["within_three"] += mass
    result = {
        k: round(totals[k], 8)
        for k in ("unchanged", "direct", "cohort", "INFEASIBLE", "UNKNOWN", "within_three")
    }
    result["changes_if_covered"] = (
        round(totals["changes"] / totals["covered"], 5) if totals["covered"] else None
    )
    return result


def verify(report, directory=db.RESULTS):
    check_inputs()
    check(report["data_sha256"] == digest(db.ROOT / "data.sha256"), "input manifest", "changed")
    check(set(report["bases"]) == {*map(str, BASES), DESIGN}, "bases", "missing or extra")
    expected = {
        (key, n) for key, n in product(scenarios(), NOTICES) if key[0] != "report" or n == 0
    }
    sources = json.loads((db.RESULTS / "frontier.json").read_text())["points"]
    bounds = list(frontier(lower_bounds(robust=True)))
    check([tuple(p) for p in report["robust_frontier"]] == bounds, "robust frontier", bounds)
    check(tuple(report["design_order"]) == ORDER, "design order", DESIGN)
    witnessed = set()
    for days, row in report["bases"].items():
        path = (directory if days == DESIGN else db.RESULTS) / f"joint_{days}.csv"
        check(digest(path) == row["sha256"], "digest", days)
        if days != DESIGN:
            check(row["sha256"] == sources[days]["base"]["sha256"], "source", days)
        base = list(db.read_plan(path))
        metrics = audit(base)
        check(metrics["days"] == int(days.removesuffix("R")), "attendance", days)
        cases = row["cases"]
        keys = {(tuple(c["key"]), c["notice"]) for c in cases}
        check(keys == expected and len(keys) == len(cases), "incomplete scenarios", days)
        for case in cases:
            check(replay(base, case) == case.get("metrics"), "metrics", case["key"])
        if all(c.get("metrics") for c in cases):
            witnessed.add((metrics["days"], deviation_days(metrics)))
    check(set(bounds) <= witnessed, "missing robust witness", set(bounds) - witnessed)
    return bounds


def summarize(report):
    rows = []
    for days, point in sorted(report["bases"].items()):
        baseline = audit(list(db.read_plan(db.RESULTS / f"joint_{days}.csv")))
        for profile, weights in PROFILES.items():
            for notice in NOTICES:
                stats = risk(point["cases"], notice, weights)
                rows.append(
                    dict(
                        days=days,
                        deviation=deviation_days(baseline),
                        notice=notice,
                        profile=profile,
                        **stats,
                    )
                )
    with (db.RESULTS / "robustness.csv").open("w", newline="") as out:
        writer = csv.DictWriter(out, fieldnames=rows[0].keys())
        writer.writeheader()
        writer.writerows(rows)
    template = (db.ROOT / "lab" / "robustness.html").read_text()
    (db.RESULTS / "robustez.html").write_text(
        template.replace("/*DATA*/null", json.dumps(rows, separators=(",", ":")))
    )


def experiment(path):
    base = list(db.read_plan(path))
    cases = []
    for key, notice in product(scenarios(), NOTICES):
        if key[0] == "report" and notice:
            continue
        cases.append(evaluate(base, key, notice))
    print(path.stem, Counter((c["scope"], c["status"]) for c in cases), flush=True)
    return {"sha256": digest(path), "cases": cases}


def run(design_only=False):
    check_inputs()
    path = db.RESULTS / "robustness.json"
    if design_only:
        report = json.loads(path.read_text())
        check(report["ortools"] == ortools.__version__, "version", report["ortools"])
    else:
        inputs = json.loads((db.RESULTS / "frontier.json").read_text())["points"]
        report = {
            "ortools": ortools.__version__,
            "workers": 1,
            "data_sha256": digest(db.ROOT / "data.sha256"),
            "bases": {},
        }
        for days in map(str, BASES):
            source = db.RESULTS / f"joint_{days}.csv"
            check(digest(source) == inputs[days]["base"]["sha256"], "base", days)
            report["bases"][days] = experiment(source)
    with TemporaryDirectory(dir=db.RESULTS) as tmp:
        directory = db.Path(tmp)
        candidate = directory / f"joint_{DESIGN}.csv"
        budgets = frontier(lower_bounds(robust=True))
        plan = construct(budgets[min(budgets)], ORDER, robust=True)
        db.write_plan(candidate, plan)
        report["bases"][DESIGN] = experiment(candidate)
        report["design_order"] = ORDER
        report["robust_frontier"] = list(budgets)
        summary = directory / path.name
        summary.write_text(json.dumps(report, indent=2) + "\n")
        verify(json.loads(summary.read_text()), directory)
        candidate.replace(db.RESULTS / candidate.name)
        summary.replace(path)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    group = parser.add_mutually_exclusive_group()
    group.add_argument("--verify-only", action="store_true")
    group.add_argument("--design-only", action="store_true")
    args = parser.parse_args()
    if not args.verify_only:
        run(args.design_only)
    report = json.loads((db.RESULTS / "robustness.json").read_text())
    if args.verify_only:
        verify(report)
    summarize(report)
    print("Verified", sum(len(p["cases"]) for p in report["bases"].values()), "cases")
