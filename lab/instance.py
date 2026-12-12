"""Input snapshot of the synthetic 2027 NEURO-RUTA 02 v2.1 scheduling exercise."""

import csv
from collections import defaultdict
from datetime import date, datetime, timedelta
from pathlib import Path
from typing import NamedTuple

ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / "data"
RESULTS = ROOT / "results"
START = date(2027, 1, 31)
DAY = 1440


def read(name):
    with (DATA / f"{name}.csv").open(encoding="utf-8-sig", newline="") as stream:
        return list(csv.DictReader(stream))


def minute(clock):
    hours, minutes = map(int, clock.split(":"))
    return 60 * hours + minutes


def day(iso):
    return (date.fromisoformat(iso) - START).days


def when(index):
    return START + timedelta(days=index)


def clock(t):
    return f"{t % DAY // 60:02}:{t % 60:02}"


class Slot(NamedTuple):
    pid: str
    visit: str
    activity: str
    start: int
    resources: tuple[str, ...]

    @property
    def key(self):
        return self[:3]

    @property
    def end(self):
        return self.start + duration[self.activity]

    @property
    def date(self):
        return self.start // DAY


people = {r["participant_id"]: r for r in read("participants")}
visits = {r["visit_id"]: (int(r["dia_min"]), int(r["dia_max"])) for r in read("visites")}
activities = {r["activity_id"]: r for r in read("activitats")}
groups = {a: r["grups_simultanis"].split(";") for a, r in activities.items()}
duration = {a: int(r["durada_min"]) for a, r in activities.items()}
soa = read("schedule_of_activities")
scenarios = {r["scenario_id"]: r for r in read("incidencies")}
rooms = {r["resource_id"]: r for r in read("recursos")}
members = defaultdict(list)
for rid, resource in rooms.items():
    members[resource["group_id"]].append(rid)
availability = defaultdict(list)
for r in read("disponibilitat_participants"):
    availability[r["participant_id"], int(r["dia_setmana_iso"])].append(
        (minute(r["inici"]), minute(r["fi"]))
    )
calendar = read("calendaris_2027")
fixed = {
    r["appointment_id"]: Slot(
        r["participant_id"],
        r["visit_id"],
        r["activity_id"],
        day(r["data"]) * DAY + minute(r["inici"]),
        tuple(r["resource_ids"].split(";")),
    )
    for r in read("cites_inicials")
}


def required(pid, visit):
    tau = people[pid]["accepta_tau"] == people[pid]["elegible_tau"] == "YES"
    return [r["activity_id"] for r in soa if r[visit] == "X" or (tau and r[visit] == "O")]


class Shock(NamedTuple):
    """Single synthetic disruption, with absolute notification time in minutes."""

    kind: str
    target: str
    date: int
    trigger: int
    delay: int = 0

    @property
    def cancelled(self):
        return next(
            (
                ref
                for ref, s in fixed.items()
                if s.date == self.date
                and (
                    (self.kind == "outage" and self.target in s.resources)
                    or (self.kind == "absence" and self.target == s.pid)
                )
            ),
            None,
        )


def cut(scenario):
    if isinstance(scenario, Shock):
        return scenario.trigger
    if scenario == "base":
        return 0
    stamp = datetime.fromisoformat(scenarios[scenario]["trigger_at"])
    return (stamp.date() - START).days * DAY + stamp.hour * 60 + stamp.minute


def write_plan(path, plan):
    with path.open("w", newline="") as stream:
        writer = csv.writer(stream)
        writer.writerow(
            ["participant_id", "visit_id", "activity_id", "data", "inici", "fi", "resource_ids"]
        )
        for slot in sorted(plan, key=lambda x: (x.pid, x.start)):
            writer.writerow(
                [
                    *slot.key,
                    when(slot.date).isoformat(),
                    clock(slot.start),
                    clock(slot.end),
                    ";".join(slot.resources),
                ]
            )


def read_plan(path):
    with path.open(newline="") as stream:
        for r in csv.DictReader(stream):
            slot = Slot(
                r["participant_id"],
                r["visit_id"],
                r["activity_id"],
                day(r["data"]) * DAY + minute(r["inici"]),
                tuple(r["resource_ids"].split(";")),
            )
            if r["fi"] != clock(slot.end):
                raise ValueError(f"{slot.key} duración inválida")
            yield slot
