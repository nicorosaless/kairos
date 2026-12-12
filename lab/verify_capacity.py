"""Inverse PET capacity experiment. All outputs are synthetic proposals for review."""

import csv
import hashlib
import json
from tempfile import TemporaryDirectory

import instance as db
import ortools
from audit import audit, check
from capacity import catalog, cost, lower_envelope
from experiment import capacity_proofs
from multistudy import (
    CONFIG,
    PRIMARY,
    audit_joint,
    export_calendar,
    load_study,
    read_calendar,
    solve_joint,
)
from verify_frontier import check_inputs, deviation_days


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def stamp(s):
    return f"{db.when(s.date)} {db.clock(s.start)}"


def describe(base, old, new, study, openings, mode):
    stats = audit_joint(base, old, new, study, openings, mode)
    before = {s.key: s for s in base}
    changes = [
        {
            "participant": s.pid,
            "visit": s.visit,
            "activity": s.activity,
            "from": stamp(before[s.key]),
            "to": stamp(s),
        }
        for s in old
        if before[s.key] != s
    ]
    return {
        "joint_activities": len(old) + len(new),
        "primary": stats,
        "changes": changes,
        "extra_min": sum(h - l for l, h in openings.values()),
        "openings": [
            {
                "date": str(db.when(d)),
                "start": db.clock(l),
                "end": db.clock(h),
                "resources": [study["pet_policy"][k] for k in ("team", "room")],
                "status": "pending_authorization",
            }
            for d, (l, h) in sorted(openings.items())
        ],
        "secondary_pet": {s.pid: stamp(s) for s in new if s.visit == study["pet"]["id"]},
    }


def evaluate(directory, base, study, mode, options, relaxed):
    n = len(study["participants"])
    name = f"capacity_{audit(base)['days']}_{mode}_{n}"
    result = {
        "study": study["study"],
        "version": study["version"],
        "demand": n,
        "mode": mode,
        "pet_only_bound_min": relaxed,
    }
    solution = solve_joint(base, study, options)
    if solution is None:
        return {**result, "status": "INFEASIBLE"}
    old, new, patterns = solution
    openings = {p.date: p.opening for p in patterns if p.opening}
    policy = "fixed" if mode == "amended" else mode
    stats = describe(base, old, new, study, openings, policy)
    if options is not None:
        minutes, changes, days, _shift = cost(patterns, base)
        check(
            (minutes, changes, days) == (stats["extra_min"], len(stats["changes"]), len(openings)),
            "objective",
            name,
        )
        check(minutes >= relaxed, "PET lower bound", name)
    path = directory / f"{name}.csv"
    export_calendar(path, old, new, study)
    replayed = read_calendar(path, study)
    check(describe(base, *replayed, study, openings, policy) == stats, "round trip", name)
    return {
        **result,
        **stats,
        "status": "OPTIMAL",
        "validation": "pending_review",
        "calendar": path.name,
        "sha256": digest(path),
    }


def replacement(base):
    """E06 stays blocked. Quote exact substitute intervals under an equivalent onsite pair."""
    proof = capacity_proofs()["E06"]
    event = db.scenarios["E06"]
    first, last = map(db.day, event["data_o_periode"].split("/"))
    audit(base)
    blocked = sorted(
        (
            s
            for s in base
            if first <= s.date <= last
            and any(db.rooms[r]["group_id"] == event["target_id"] for r in s.resources)
        ),
        key=lambda s: s.start,
    )
    rows = []
    previous = db.cut("E06")
    for s in blocked:
        check(
            s.start >= previous and s.visit == "S" and s.resources == ("PET01", "PET_SALA"),
            "replacement",
            s,
        )
        previous = s.end + 10
        rows.append(
            {
                "study": PRIMARY[0],
                "version": PRIMARY[1],
                "participant": s.pid,
                "visit": s.visit,
                "activity": s.activity,
                "date": str(db.when(s.date)),
                "start": db.clock(s.start),
                "end": db.clock(s.end),
                "reserved_until": db.clock(previous),
                "substitute_team": "SIM_PET_B",
                "substitute_room": "SIM_ROOM_B",
                "status": "hypothetical_pending_authorization",
            }
        )
    check(
        sum(db.minute(r["reserved_until"]) - db.minute(r["start"]) for r in rows)
        == proof["lower_bound_min"],
        "replacement duration",
        proof,
    )
    return rows


def render(report):
    data = {}
    for days, point in report["bases"].items():
        cases = []
        for case in point["cases"]:
            row = {k: case[k] for k in ("mode", "version", "demand", "status")}
            if case["status"] == "OPTIMAL":
                row.update(
                    {k: case[k] for k in ("changes", "extra_min", "openings", "joint_activities")}
                )
                row["delta"] = case["primary"]["presence_min"] - point["base"]["presence_min"]
            cases.append(row)
        data[days] = {"deviation": point["d0_deviation"], "cases": cases}
    template = (db.ROOT / "lab" / "capacity.html").read_text()
    payload = json.dumps(data, separators=(",", ":")).replace("<", "\\u003c")
    (db.RESULTS / "capacidad.html").write_text(template.replace("/*DATA*/null", payload))


def run():
    check_inputs()
    inputs = json.loads((db.RESULTS / "frontier.json").read_text())["points"]
    report = {
        "ortools": ortools.__version__,
        "workers": 1,
        "synthetic": True,
        "primary": PRIMARY,
        "data_manifest_sha256": digest(db.ROOT / "data.sha256"),
        "config_sha256": digest(CONFIG),
        "bases": {},
    }
    with TemporaryDirectory(dir=db.RESULTS) as tmp:
        directory = db.Path(tmp)
        for days in range(140, 146):
            path = db.RESULTS / f"joint_{days}.csv"
            check(digest(path) == inputs[str(days)]["base"]["sha256"], "base changed", path)
            base = list(db.read_plan(path))
            stats = audit(base)
            check(stats["days"] == days, "attendance", days)
            point = {
                "sha256": digest(path),
                "base": stats,
                "d0_deviation": deviation_days(stats),
                "cases": [],
            }
            report["bases"][days] = point
            if days == 141:
                rows = replacement(base)
                quote = directory / "capacity_E06_substitute.csv"
                with quote.open("w", newline="") as stream:
                    writer = csv.DictWriter(stream, fieldnames=rows[0].keys())
                    writer.writeheader()
                    writer.writerows(rows)
                with quote.open(newline="") as stream:
                    check(list(csv.DictReader(stream)) == rows, "round trip", quote)
                report["E06"] = {
                    **capacity_proofs()["E06"],
                    "status": "INFEASIBLE",
                    "base_days": days,
                    "conditional_substitute": quote.name,
                    "sha256": digest(quote),
                }
            for mode in ("fixed", "retime", "amended", "relocate"):
                study = load_study(amended=mode == "amended")
                total = len(study["participants"])
                options = None
                if mode != "relocate":
                    options = catalog(base, study, mode == "retime")
                    bounds = lower_envelope(options, base, total)
                for n in range(1, total + 1):
                    partial = {**study, "participants": study["participants"][:n]}
                    bound = (
                        cost(bounds[n], base)[0] if options is not None and n in bounds else None
                    )
                    case = evaluate(directory, base, partial, mode, options, bound)
                    point["cases"].append(case)
                print(
                    days,
                    mode,
                    [r.get("extra_min", r["status"]) for r in point["cases"][-total:]],
                    flush=True,
                )
        for file in directory.glob("*.csv"):
            file.replace(db.RESULTS / file.name)
        summary = directory / "capacity.json"
        summary.write_text(json.dumps(report, indent=2) + "\n")
        summary.replace(db.RESULTS / summary.name)
    render(report)


if __name__ == "__main__":
    run()
