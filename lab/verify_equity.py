"""Generate and independently replay joint scheduling proposals from the paired baseline."""

import argparse
import json
from collections import Counter
from tempfile import TemporaryDirectory

import instance as db
import ortools
from audit import check
from disruptions import Portfolio, additional
from equity import negotiate, scan, solve, templates
from multistudy import read_calendar
from verify_capacity import digest
from verify_compound import SOURCES, delta, restore, verify_policy
from verify_frontier import check_inputs

MODES = ("robust", "planned")
POLICIES = ("priority", "fixed", "efficient", "balanced")
SOURCE = db.RESULTS / "paired.json"


def impact(before, after):
    edits = delta(before, after)
    old = {s.key: s for s in before}
    touched = Counter(s.pid for s in edits)

    def days(slots):
        return Counter(pid for pid, _ in {(s.pid, s.date) for s in slots})

    start, end = days(before), days(after)
    return {
        "edits": edits,
        "people": len(touched),
        "shift": sum(abs(old[s.key].start - s.start) for s in edits),
        "days": {pid: end[pid] - start[pid] for pid in sorted(touched)},
    }


def describe(p, a, original, budget, primary, second):
    p.audit_response(a, primary, second, original, budget)
    check(
        any(
            all(scan(s) or s == t for s, t in zip(primary, template, strict=True))
            for template in templates(p, a)
        ),
        "unknown backbone",
        a,
    )
    n, i = impact(p.base, primary), impact(original, second)
    return {
        "neuro": n,
        "imagen": i,
        "people": n["people"] + i["people"],
        "changes": len(n["edits"]) + len(i["edits"]),
        "shift": n["shift"] + i["shift"],
        "worst_pct": max(n["people"] * 100 // len(db.people), i["people"] * 100 // len(p.ids)),
        "minutes": sum(h - l for l, h in additional(p.study, second).values()),
    }


def replay(p, a, original, budget, row):
    result = describe(
        p,
        a,
        original,
        budget,
        restore(p.base, row["neuro"]["edits"]),
        restore(original, row["imagen"]["edits"]),
    )
    check(json.loads(json.dumps(result)) == row, "changed response or metrics", a)


def run(saved=None):
    check_inputs()
    p = Portfolio()
    source = json.loads(SOURCE.read_text())
    check(source["sources"] == {s.name: digest(s) for s in SOURCES}, "sources", "paired")
    report = {
        "paired_sha256": digest(SOURCE),
        "ortools": ortools.__version__,
        "workers": 1,
        "synthetic": True,
        "modes": {},
    }
    initial = None
    for mode in MODES:
        baseline = source["demand"]["5"][mode]
        original = verify_policy(p, mode, baseline, db.RESULTS, check_failures=True)
        check(initial is None or original == initial, "different initial calendar", mode)
        initial = original
        budget = {db.day(t["date"]): t["planned"] + t["standby"] for t in baseline["openings"]}
        cases = []
        for j, (a, c) in enumerate(zip(p.alerts, baseline["cases"], strict=True)):
            ref = None
            if c["status"] == "covered":
                ref = describe(
                    p, a, original, budget, p.primary(a), restore(original, c["secondary"])
                )
            row = {"alert": a, "priority": ref}
            cap = ref["people"] if ref else len(db.people) + len(p.ids)
            for name in POLICIES[1:]:
                fair = name == "balanced"
                proposal = None
                if saved is not None:
                    proposal = saved["modes"][mode][j][name]
                    if proposal is not None:
                        replay(p, a, original, budget, proposal)
                if proposal is None:
                    if name == "fixed":
                        result = negotiate(
                            p, a, original, budget, p.primary(a), False, cap, lock_primary=True
                        )
                    else:
                        result = solve(p, a, original, budget, fair, cap)
                    proposal = describe(p, a, original, budget, *result[1:]) if result else None
                    if proposal:
                        rank = proposal["people"]
                        if fair:
                            population = len(db.people) * len(p.ids)
                            rank += (proposal["worst_pct"] * population // 100) * (
                                len(db.people) + len(p.ids) + 1
                            )
                        check(
                            result[0] == (rank, proposal["changes"], proposal["shift"]),
                            "objective",
                            a,
                        )
                check(proposal is not None or not ref, "lost coverage", a)
                if proposal and name == "fixed":
                    check(
                        restore(p.base, proposal["neuro"]["edits"]) == p.primary(a), "priority", a
                    )
                check(not proposal or proposal["people"] <= cap, "too many affected", a)
                row[name] = proposal
            eff, bal = row["efficient"], row["balanced"]
            check(
                not row["fixed"] or (eff and eff["people"] <= row["fixed"]["people"]),
                "fixed comparison",
                a,
            )
            check(bool(eff) == bool(bal), "different coverage", a)
            if eff:
                check(
                    eff["people"] <= bal["people"] and bal["worst_pct"] <= eff["worst_pct"],
                    "ranking",
                    a,
                )
                check(not ref or bal["worst_pct"] <= ref["worst_pct"], "worse share", a)
            cases.append(row)
        report["modes"][mode] = cases
        for key in POLICIES:
            rows = [c[key] for c in cases if c[key]]
            print(
                mode,
                key,
                len(rows),
                {k: sum(r[k] for r in rows) for k in ("people", "changes", "worst_pct")},
                flush=True,
            )
    if saved is not None:
        check(json.loads(json.dumps(report)) == saved, "report", "mismatch")
    return report


def render(report):
    p = Portfolio()
    initial = json.loads(SOURCE.read_text())["demand"]["5"]["robust"]
    plans = read_calendar(db.RESULTS / initial["calendar"], p.study)
    agenda = []
    index = {}
    for study, slots in zip(("neuro", "imagen"), plans, strict=True):
        for s in slots:
            index[study, s.key] = len(agenda)
            agenda.append(
                [
                    study,
                    s.pid,
                    s.visit,
                    s.activity,
                    s.start,
                    s.end - s.start,
                    " / ".join(s.resources),
                ]
            )

    def compact(row):
        if not row:
            return None
        edits = []
        for study in ("neuro", "imagen"):
            for pid, v, k, t, res in row[study]["edits"]:
                edits.append(
                    [index[study, (pid, v, k)], t, " / ".join(res), row[study]["days"][pid]]
                )
        return [row["neuro"]["people"], row["imagen"]["people"], row["minutes"], edits]

    rows = {
        mode: [[c["alert"], *[compact(c[k]) for k in POLICIES]] for c in cases]
        for mode, cases in report["modes"].items()
    }
    data = {"agenda": agenda, "cases": rows, "sha": initial["sha256"]}
    template = (db.ROOT / "lab" / "equity.html").read_text()
    payload = json.dumps(data, separators=(",", ":")).replace("<", "\\u003c")
    (db.RESULTS / "equidad.html").write_text(template.replace("/*DATA*/null", payload))


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--verify-only", action="store_true")
    args = parser.parse_args()
    path = db.RESULTS / "equity.json"
    if args.verify_only:
        run(json.loads(path.read_text()))
    else:
        with TemporaryDirectory(dir=db.RESULTS) as tmp:
            candidate = db.Path(tmp) / path.name
            candidate.write_text(json.dumps(run(), separators=(",", ":")) + "\n")
            run(json.loads(candidate.read_text()))
            candidate.replace(path)
    render(json.loads(path.read_text()))
