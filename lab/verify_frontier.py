"""Certify a two-objective frontier, then replay each incident independently."""

import argparse
import hashlib
import json
from pathlib import Path
from tempfile import TemporaryDirectory
from time import perf_counter

import instance as db
import ortools
from audit import audit, check
from bounds import frontier, lower_bounds
from cohort import construct, repair_joint
from experiment import capacity_proofs


def deviation_days(metrics):
    return sum(
        abs(db.day(iso) - db.day(db.people[p]["d0_preferit"])) for p, iso in metrics["d0"].items()
    )


def record(directory, label, plan, start, scenario="base", previous=()):
    elapsed = perf_counter() - start
    metrics = audit(plan, scenario, previous)
    path = directory / f"{label}.csv"
    db.write_plan(path, plan)
    serialized = list(db.read_plan(path))
    check(audit(serialized, scenario, previous) == metrics, label, "round trip")
    metrics["deviation"] = deviation_days(metrics)
    metrics["compute_s"] = round(elapsed, 4)
    metrics["sha256"] = hashlib.sha256(path.read_bytes()).hexdigest()
    return metrics


def certify(plan, target):
    metrics = audit(plan)
    check((metrics["days"], deviation_days(metrics)) == target, "unmatched lower bound", target)


def check_inputs():
    for line in (db.ROOT / "data.sha256").read_text().splitlines():
        expected, name = line.split()
        check(
            hashlib.sha256((db.ROOT / name).read_bytes()).hexdigest() == expected,
            "input changed",
            name,
        )


def run(verify_only=False):
    check_inputs()
    bounds = lower_bounds()
    budgets = frontier(bounds)
    if verify_only:
        report = json.loads((db.RESULTS / "frontier.json").read_text())
        check(bounds == report["bounds"], "bound mismatch", "instance")
        check(
            set(report["points"]) == {str(days) for days, _ in budgets}, "points", "unexpected set"
        )
        for target in budgets:
            name = f"joint_{target[0]}"
            base = list(db.read_plan(db.RESULTS / f"{name}.csv"))
            certify(base, target)
            for event in ("base", "E01", "E02", "E03", "E04"):
                suffix = "" if event == "base" else f"_{event}"
                path = db.RESULTS / f"{name}{suffix}.csv"
                expected = report["points"][str(target[0])][event]
                check(
                    hashlib.sha256(path.read_bytes()).hexdigest() == expected["sha256"],
                    "digest",
                    path,
                )
                metrics = audit(list(db.read_plan(path)), event, () if event == "base" else base)
                metrics["deviation"] = deviation_days(metrics)
                if event != "base" and expected["status"] in ("unchanged", "OPTIMAL"):
                    check(metrics["changed"] == expected["changed_lower_bound"], "changes", path)
                check(all(metrics[k] == expected[k] for k in metrics), "metrics", path)
        check(report["proofs"] == capacity_proofs(), "proof mismatch", "E05/E06")
        print("Verified", list(budgets))
        return

    db.RESULTS.mkdir(exist_ok=True)
    report = {
        "ortools": ortools.__version__,
        "bounds": bounds,
        "proofs": capacity_proofs(),
        "points": {},
    }
    with TemporaryDirectory(dir=db.RESULTS) as tmp:
        directory = Path(tmp)
        for target, budget in budgets.items():
            name = f"joint_{target[0]}"
            steps = []
            start = perf_counter()
            base = construct(budget, list(db.people), trace=steps)
            metrics = record(directory, name, base, start)
            certify(base, target)
            point = {"base": metrics, "local_blocks": steps}
            report["points"][str(target[0])] = point
            print(
                name,
                metrics["deviation"],
                metrics["presence_min"],
                metrics["waiting_min"],
                metrics["compute_s"],
                flush=True,
            )
            for event in ("E01", "E02", "E03", "E04"):
                start = perf_counter()
                plan, proof = repair_joint(base, event)
                result = record(directory, f"{name}_{event}", plan, start, event, base)
                point[event] = {**result, **proof}
                print(event, proof["status"], result["changed"], result["compute_s"], flush=True)
        for file in directory.glob("*.csv"):
            file.replace(db.RESULTS / file.name)
        summary = directory / "frontier.json"
        summary.write_text(json.dumps(report, indent=2) + "\n")
        summary.replace(db.RESULTS / summary.name)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--verify-only", action="store_true")
    run(parser.parse_args().verify_only)
