"""Create a self-contained research view of the measured synthetic schedules."""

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
    template = (db.ROOT / "lab" / "compare.html").read_text()
    (db.RESULTS / "comparador.html").write_text(template.replace("/*DATA*/null", json.dumps(plans)))
