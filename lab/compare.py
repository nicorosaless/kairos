"""Create a self-contained research view of the measured synthetic schedules."""

import hashlib
import json
from collections import defaultdict

import instance as db
from audit import audit, check


def summarize(name):
    plan = list(db.read_plan(db.RESULTS / f"{name}.csv"))
    stats = audit(plan)
    days = defaultdict(list)
    for slot in plan:
        days[slot.pid, slot.date].append(slot)
    per_person = {pid: [0, 0] for pid in db.people}
    for (pid, _), tasks in days.items():
        per_person[pid][0] += 1
        per_person[pid][1] += max(s.end for s in tasks) - min(s.start for s in tasks)
    check(sum(v[1] for v in per_person.values()) == stats["presence_min"], name, "presence")
    return {"stats": stats, "patients": per_person}


if __name__ == "__main__":
    plans = {name: summarize(name) for name in ("greedy", "greedy_timed", "compact")}
    source = db.RESULTS / "frontier.json"
    if source.exists():
        report = json.loads(source.read_text())
        plans["frontier"] = {}
        for days, row in report["points"].items():
            name = f"joint_{days}"
            path = db.RESULTS / f"{name}.csv"
            check(
                hashlib.sha256(path.read_bytes()).hexdigest() == row["base"]["sha256"],
                name,
                "digest",
            )
            plan = summarize(name)
            plan["deviation"] = row["base"]["deviation"]
            plan["incidents"] = [row[event]["changed"] for event in ("E01", "E02", "E03", "E04")]
            plans["frontier"][days] = plan
    template = (db.ROOT / "lab" / "compare.html").read_text()
    (db.RESULTS / "comparador.html").write_text(template.replace("/*DATA*/null", json.dumps(plans)))
