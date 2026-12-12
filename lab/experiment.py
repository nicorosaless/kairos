"""Reproduce the cohort experiment and export only independently checked proposals."""

import hashlib
import json
from time import perf_counter

import instance as db
import ortools
from audit import audit, check
from search import build, repair, tighten


def capacity_proofs():
    event = db.scenarios["E05"]
    pid = event["target_id"]
    row = db.people[pid]
    lo, hi = db.visits["B"]
    needed = sum(db.duration[a] for a in db.required(pid, "B"))
    check("dimarts i divendres 08:00-12:00" in event["accio"], "E05", "changed window")
    available = db.minute("12:00") - db.minute("08:00")
    anchors = {}
    for d in range(db.day(row["d0_min"]), db.day(row["d0_max"]) + 1):
        if db.when(d).isoweekday() in (2, 5):
            allowed = [x for x in range(d + lo, d + hi + 1) if db.when(x).isoweekday() in (2, 5)]
            anchors[str(db.when(d))] = len(allowed) * min(available, int(row["max_min_actius_dia"]))
    check(anchors and max(anchors.values()) < needed, "E05", "inconclusive bound")

    block = db.scenarios["E06"]
    first, last = map(db.day, block["data_o_periode"].split("/"))
    deadline = max(db.day(p["d0_max"]) + db.visits["S"][1] for p in db.people.values())
    free = [
        r
        for r in db.calendar
        if r["group_id"] == block["target_id"]
        and r["status"] == "FREE"
        and 0 <= db.day(r["data"]) <= deadline
        and not first <= db.day(r["data"]) <= last
    ]
    pet = [a for p in db.people for a in db.required(p, "S") if "PET" in db.groups[a]]
    check(not free and "A06" in pet, "E06", "inconclusive bound")
    return {
        "E05": {"participant": pid, "basal_required_min": needed, "upper_min_by_d0": anchors},
        "E06": {
            "deadline": str(db.when(deadline)),
            "usable_slots": 0,
            "amyloid": pet.count("A06"),
            "tau": pet.count("A07"),
            "lower_bound_min": sum(db.duration[a] + 10 for a in pet),
        },
    }


def run():
    db.RESULTS.mkdir(exist_ok=True)
    stats = {}
    data_hash = hashlib.sha256()
    for path in sorted(db.DATA.glob("*.csv")):
        data_hash.update(path.read_bytes())
    summary = {
        "ortools": ortools.__version__,
        "data_sha256": data_hash.hexdigest(),
        "proposals": stats,
        "proofs": capacity_proofs(),
    }

    def record(label, plan, start, scenario="base", previous=()):
        elapsed = perf_counter() - start
        metrics = audit(plan, scenario, previous)
        path = db.RESULTS / f"{label}.csv"
        db.write_plan(path, plan)
        restored = list(db.read_plan(path))
        check(metrics == audit(restored, scenario, previous), label, "round trip failed")
        metrics["compute_s"] = round(elapsed, 4)
        metrics["sha256"] = hashlib.sha256(path.read_bytes()).hexdigest()
        stats[label] = metrics
        print(
            label,
            metrics["days"],
            metrics["waiting_min"],
            metrics["transfer_min"],
            metrics["presence_min"],
            metrics["changed"],
            metrics["compute_s"],
            metrics["sha256"][:12],
        )

    print("method days idle_min transfer_min presence_min changed compute_s sha256")
    start = perf_counter()
    greedy = build("greedy")
    record("greedy", greedy, start)
    start = perf_counter()
    record("greedy_timed", tighten(greedy), start)
    start = perf_counter()
    record("first", build("first"), start)
    start = perf_counter()
    base = tighten(build("compact"))
    record("compact", base, start)
    for scenario in ("E01", "E02", "E03", "E04"):
        start = perf_counter()
        repaired = repair(base, scenario)
        record(scenario, repaired, start, scenario, base)
    path = db.RESULTS / "report.json"
    temp = path.with_suffix(".tmp")
    temp.write_text(json.dumps(summary, indent=2) + "\n")
    temp.replace(path)
    print(summary["proofs"])


if __name__ == "__main__":
    run()
