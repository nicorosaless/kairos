"""Build, export and replay conditional two-study response plans. No real reservations."""

import argparse
import csv
import json
from tempfile import TemporaryDirectory

import instance as db
import ortools
from audit import check
from capacity import common_window
from compound import design, master, recover
from disruptions import Alert, Portfolio, additional
from multistudy import CONFIG, PRIMARY, export_calendar, read_calendar
from verify_capacity import digest, stamp
from verify_frontier import check_inputs

SOURCES = [
    db.ROOT / "data.sha256",
    CONFIG,
    db.RESULTS / "robustness.json",
    db.RESULTS / "joint_143R.csv",
]


def openings(p, budget, original):
    planned = additional(p.study, original)
    rows = []
    for d, minutes in sorted(budget.items()):
        _, start, end = common_window(p.study["pet_policy"], d)
        check(0 < minutes <= end - start, "invalid opening", d)
        used = planned.get(d, (start, start))[1] - start
        check(used <= minutes, "missing time", d)
        rows.append(
            {
                "date": str(db.when(d)),
                "start": db.clock(start),
                "end": db.clock(start + minutes),
                "planned": used,
                "standby": minutes - used,
                "status": "pending_authorization",
            }
        )
    return rows


def delta(before, after):
    index = {s.key: s for s in before}
    return sorted(s for s in after if s != index[s.key])


def describe(p, a, original, plan):
    row = {"alert": a, "notice": str(db.when(a.day)) + " 08:00"}
    if plan is None:
        return {**row, "status": "INFEASIBLE"}
    primary = p.primary(a)
    old = delta(p.base, primary)
    new = delta(original, plan)
    slots = additional(p.study, plan)
    return {
        **row,
        "status": "covered",
        "primary": old,
        "secondary": new,
        "changes": len(old) + len(new),
        "people": len({s.pid for s in old}) + len({s.pid for s in new}),
        "minutes_used": sum(h - l for l, h in slots.values()),
    }


def record(directory, p, mode, original, budget, solutions=None):
    if solutions is None:
        solutions = {a: recover(p, a, original, budget) for a in p.alerts}
    cases = [describe(p, a, original, solutions[a]) for a in p.alerts]
    path = directory / f"paired_{len(p.ids)}_{mode}.csv"
    export_calendar(path, p.base, original, p.study)
    return {
        "calendar": path.name,
        "sha256": digest(path),
        "openings": openings(p, budget, original),
        "minutes": sum(budget.values()),
        "covered": sum(c["status"] == "covered" for c in cases),
        "cases": cases,
    }


def restore(original, edits):
    changed = {}
    for pid, v, a, t, resources in edits:
        s = db.Slot(pid, v, a, t, tuple(resources))
        changed[s.key] = s
    return [changed.get(s.key, s) for s in original]


def verify_policy(p, mode, row, directory, check_failures=False):
    path = directory / row["calendar"]
    check(digest(path) == row["sha256"], "calendar", path)
    primary, original = read_calendar(path, p.study)
    primary.sort(key=lambda s: (s.pid, s.start))
    budget = {
        db.day(r["date"]): db.minute(r["end"]) - db.minute(r["start"]) for r in row["openings"]
    }
    check(
        row["openings"] == openings(p, budget, original) and sum(budget.values()) == row["minutes"],
        "budget",
        mode,
    )
    p.audit(Alert(), primary, original, original, budget)
    covered = 0
    check(len(row["cases"]) == len(p.alerts), "case count", mode)
    for a, c in zip(p.alerts, row["cases"], strict=True):
        check(Alert(*c["alert"]) == a, "wrong alert", c["alert"])
        if c["status"] == "INFEASIBLE":
            check(mode != "robust", "missing robust plan", a)
            if check_failures:
                check(recover(p, a, original, budget) is None, "false failure", a)
            plan = None
        else:
            plan = restore(original, c["secondary"])
            p.audit(a, restore(primary, c["primary"]), plan, original, budget)
            covered += 1
        check(json.loads(json.dumps(describe(p, a, original, plan))) == c, "replay", a)
    check(covered == row["covered"], "coverage", mode)
    return original


def verify(report, directory, prove=False):
    check_inputs()
    check(report["sources"] == {s.name: digest(s) for s in SOURCES}, "sources", "mismatch")
    check(set(report["demand"]) == set(map(str, range(1, 6))), "missing demand", "1..5")
    for n, r in report["demand"].items():
        p = Portfolio(int(n))
        solutions = {
            mode: verify_policy(p, mode, r[mode], directory, prove)
            for mode in ("nominal", "planned", "robust")
        }
        check(solutions["planned"] == solutions["robust"], "changed nominal schedule", n)
        check(all(not o["standby"] for o in r["planned"]["openings"]), "unplanned time", n)
        check(
            r["trace"][-1]["bound"] == r["robust"]["minutes"] and not r["trace"][-1]["failed"],
            "bound",
            n,
        )
        if prove:
            cuts = [Alert(*a) for step in r["trace"] for a in step["added"]]
            check(set(cuts) <= set(p.alerts), "invalid cuts", n)
            _, limits = master(p, cuts, True)
            check(sum(limits.values()) == r["robust"]["minutes"], "optimality", n)
            _, minimum = master(p, [], False)
            check(sum(minimum.values()) == r["nominal"]["minutes"], "nominal bound", n)
    with (directory / "paired_changes.csv").open(newline="") as stream:
        rows = list(csv.reader(stream))[1:]
    expected = [
        [str(v) for v in row]
        for row in change_rows(Portfolio(), "robust", report["demand"]["5"]["robust"], directory)
    ]
    check(rows == expected, "changes", "replay")


def change_rows(p, mode, row, directory):
    old, new = read_calendar(directory / row["calendar"], p.study)
    for i, c in enumerate(row["cases"], 1):
        a = Alert(*c["alert"])
        if c["status"] != "covered":
            continue
        for study, plan, edits in [
            (PRIMARY[0], old, c["primary"]),
            (p.study["study"], new, c["secondary"]),
        ]:
            before = {s.key: s for s in plan}
            for raw in edits:
                s = db.Slot(*raw)
                yield [
                    mode,
                    i,
                    c["notice"],
                    db.when(a.pet) if a.pet else "",
                    db.when(a.mri) if a.mri else "",
                    a.absent,
                    study,
                    *s.key,
                    stamp(before[s.key]),
                    stamp(s),
                    ";".join(s.resources),
                ]


def render(report):
    data = {}
    for n, r in report["demand"].items():
        groups = {"all": [], "same": [], "both": [], "absent": []}
        cases = r["robust"]["cases"]
        for i, c in enumerate(cases):
            a = Alert(*c["alert"])
            groups["all"].append(i)
            groups["absent" if a.absent else "both"].append(i)
            if a.absent or a.pet == a.mri:
                groups["same"].append(i)
        rows = []
        for mode in ("nominal", "planned", "robust"):
            row = {
                g: sum(r[mode]["cases"][i]["status"] == "covered" for i in ids)
                for g, ids in groups.items()
            }
            rows.append({**row, "minutes": r[mode]["minutes"]})
        data[n] = {
            "rows": rows,
            "openings": r["robust"]["openings"],
            "total": {g: len(ids) for g, ids in groups.items()},
            "peak": {g: max(cases[i]["changes"] for i in ids) for g, ids in groups.items()},
        }
    template = (db.ROOT / "lab" / "compound.html").read_text()
    (db.RESULTS / "doble.html").write_text(
        template.replace("/*DATA*/null", json.dumps(data, separators=(",", ":")))
    )


def run():
    check_inputs()
    report = {
        "ortools": ortools.__version__,
        "workers": 1,
        "synthetic": True,
        "sources": {s.name: digest(s) for s in SOURCES},
        "demand": {},
    }
    with TemporaryDirectory(dir=db.RESULTS) as tmp:
        directory = db.Path(tmp)
        for n in range(1, 6):
            p = Portfolio(n)
            initial, minimum = master(p, [], False)
            base, budget, solutions, trace = design(p)
            planned = {d: h - l for d, (l, h) in additional(p.study, base).items()}
            r = {
                "nominal": record(directory, p, "nominal", initial, minimum),
                "planned": record(directory, p, "planned", base, planned),
                "robust": record(directory, p, "robust", base, budget, solutions),
                "trace": trace,
            }
            report["demand"][n] = r
            print(
                n,
                len(p.alerts),
                [(k, r[k]["minutes"], r[k]["covered"]) for k in ("nominal", "planned", "robust")],
                flush=True,
            )
        with (directory / "paired_changes.csv").open("w", newline="") as out:
            w = csv.writer(out)
            w.writerow(
                [
                    "policy",
                    "case",
                    "notice",
                    "pet_down",
                    "mri_down",
                    "absent_imagen",
                    "study",
                    "participant",
                    "visit",
                    "activity",
                    "from",
                    "to",
                    "resources",
                ]
            )
            w.writerows(change_rows(p, "robust", r["robust"], directory))
        summary = directory / "paired.json"
        summary.write_text(json.dumps(report, indent=2) + "\n")
        verify(json.loads(summary.read_text()), directory)
        for path in directory.glob("*.csv"):
            path.replace(db.RESULTS / path.name)
        summary.replace(db.RESULTS / summary.name)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--verify-only", action="store_true")
    args = parser.parse_args()
    if args.verify_only:
        verify(json.loads((db.RESULTS / "paired.json").read_text()), db.RESULTS, prove=True)
    else:
        run()
    render(json.loads((db.RESULTS / "paired.json").read_text()))
    print("Paired alerts verified")
