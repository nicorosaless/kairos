"""Paired alerts for 143R and IMAGEN-PILOTO. Local times in minutes since 31 January."""

import json
from itertools import product
from typing import NamedTuple

import instance as db
from audit import audit, check
from capacity import common_window
from multistudy import audit_secondary, load_study, source_windows
from search import Calendar, exclude
from verify_capacity import digest


class Alert(NamedTuple):
    pet: int = 0
    mri: int = 0
    absent: str = ""

    @property
    def day(self):
        return min(filter(bool, (self.pet, self.mri)), default=0)

    @property
    def trigger(self):
        return self.day * db.DAY + 480 if self.day else 0

    def unavailable(self, pid, d):
        return self.absent == pid and self.day <= d < self.day + 7

    def outage(self):
        # The only confirmed imaging reservation is AP002 on RM01.
        if self.mri:
            return db.Shock("outage", "RM01", self.mri, self.trigger)
        if self.pet:
            return db.Shock("outage", "PET01", self.pet, self.trigger)
        return "base"


def paired_alerts(study):
    lo, hi = study["pet"]["window"]
    pdays = [d for d in range(lo, hi + 1) if common_window(study["pet_policy"], d)]
    mdays = sorted(
        {
            db.day(r["data"])
            for r in db.calendar
            if r["resource_id"] == "RM01"
            and r["status"] == "FREE"
            and r["data"].startswith("2027-02-")
        }
    )
    for p, m in product(pdays, mdays):
        yield Alert(p, m)
    for pid in study["participants"]:
        for p in pdays:
            yield Alert(pet=p, absent=pid)
        for m in mdays:
            yield Alert(mri=m, absent=pid)


def additional(study, slots):
    """Only request the prefix used on each date. A closed day cannot be used."""
    openings = {}
    for s in slots:
        if s.activity != "A06":
            continue
        _, regular, limit = common_window(study["pet_policy"], s.date)
        end = s.end + 10 - s.date * db.DAY
        check(end <= limit, "PET closing", s)
        if end > regular:
            openings[s.date] = (regular, max(end, openings.get(s.date, (0, 0))[1]))
    return openings


class Portfolio:
    def __init__(self, demand=None):
        self.study = load_study()
        self.windows = source_windows()
        if demand is not None:
            check(1 <= demand <= len(self.study["participants"]), "demand", demand)
            self.study["participants"] = self.study["participants"][:demand]
        self.ids = self.study["participants"]
        self.visits = {v["id"]: v for v in self.study["visits"]}
        check(
            [(k, v["activity"]) for k, v in self.visits.items()]
            == [("C", "A01"), ("M", "A05"), ("P", "A06"), ("R", "A02"), ("F", "A04")],
            "study",
            "unexpected sequence",
        )
        self.alerts = list(paired_alerts(self.study))
        source = db.RESULTS / "joint_143R.csv"
        report = json.loads((db.RESULTS / "robustness.json").read_text())
        record = report["bases"]["143R"]
        check(
            record["sha256"] == digest(source)
            and report["data_sha256"] == digest(db.ROOT / "data.sha256"),
            "143R",
            "digest",
        )
        self.base = list(db.read_plan(source))
        audit(self.base)
        self.edits = {}
        for c in record["cases"]:
            family, date, _ = c["key"]
            if family in ("PET", "RM") and not c["notice"]:
                check(c["status"] in ("unchanged", "OPTIMAL"), "primary response", c["key"])
                check(
                    not any(
                        (a == "A05" if family == "PET" else a in ("A06", "A07"))
                        for _, _, a, _, _ in c["delta"]
                    ),
                    "coupled primary repair",
                    c["key"],
                )
                self.edits[family, db.day(date)] = {
                    tuple(r[:3]): db.Slot(*r[:4], tuple(r[4])) for r in c["delta"]
                }
        self.fixed = self.support()
        self.pet = {d: self.pet_grid(d) for d in {a.pet for a in self.alerts}}
        self.mri = {d: self.mri_grid(d) for d in {a.mri for a in self.alerts}}

    def primary(self, a):
        p = self.edits.get(("PET", a.pet), {})
        m = self.edits.get(("RM", a.mri), {})
        check(not p.keys() & m.keys(), "conflicting repairs", a)
        changes = p | m
        return [changes.get(s.key, s) for s in self.base]

    def support(self):
        # Consent precedes the first alert. Fix reviews after the last possible absence.
        occupied = set(self.base)
        for edits in self.edits.values():
            occupied.update(edits.values())
        prefix = self.study["study"] + "/"
        hours = tuple(map(db.minute, self.study["hours"]))
        available = {(prefix + pid, d): [hours] for pid in self.ids for d in self.study["weekdays"]}
        cal = Calendar("base", sorted(occupied), availability=available)
        slots = []
        for pid in self.ids:
            for visit in ("C", "R", "F"):
                v = self.visits[visit]
                lo, hi = v["window"]
                if visit == "R":
                    lo = max(lo, max(a.day for a in self.alerts if a.absent) + 7)
                if visit == "F":
                    lo = max(lo, slots[-1].date + v["after_days"])
                when, _, pair = min(
                    cal.options(prefix + pid, visit, v["activity"], range(lo, hi + 1))
                )
                s = db.Slot(pid, visit, v["activity"], when, pair)
                slots.append(s)
                cal.reserve(s)
        return slots

    def pet_grid(self, down):
        """Earliest nonoverlapping 130-minute slots in each common free segment."""
        slots = {}
        primary = self.primary(Alert(pet=down))
        lo, hi = self.visits["P"]["window"]
        start, end = map(db.minute, self.study["hours"])
        size = db.duration["A06"] + 10
        closed = {db.day(r["data"]) for r in db.read("tancaments")}
        for d in range(lo, hi + 1):
            limits = common_window(self.study["pet_policy"], d)
            if (
                d == down
                or not limits
                or d in closed
                or db.when(d).isoweekday() not in self.study["weekdays"]
            ):
                continue
            left, regular, limit = limits
            windows = [(max(start, left), min(end + 10, limit))]
            for s in primary:
                if s.date == d and "PET01" in s.resources:
                    windows = exclude(windows, s.start % db.DAY, s.end % db.DAY + 10)
            for l, h in windows:
                for t in range(l, h - size + 1, size):
                    slots[d * db.DAY + t] = max(0, t + size - regular)
        return slots

    def mri_grid(self, down):
        a = Alert(mri=down)
        cal = Calendar(
            a.outage(),
            self.primary(a),
            availability={
                ("guest", w): [tuple(map(db.minute, self.study["hours"]))]
                for w in self.study["weekdays"]
            },
        )
        # Include pre-alert slots. The coupled model locks them to the initial plan.
        cal.trigger = 0
        lo, hi = self.visits["M"]["window"]
        size = db.duration["A05"] + 10
        return {
            t: 0
            for l, h, _ in cal.options("guest", "M", "A05", range(lo, hi + 1))
            for t in range(l, h + 1, size)
        }

    def audit(self, a, primary, second, original, budget):
        check(primary == self.primary(a), "primary policy", a)
        return self.audit_response(a, primary, second, original, budget)

    def audit_response(self, a, primary, second, original, budget):
        """Check feasibility independently of how the two trials were prioritized."""
        check(
            {s for s in primary if s.visit != "S"} == {s for s in self.base if s.visit != "S"},
            "basal or follow-up",
            a,
        )
        stats = audit(primary, a.outage(), self.base)
        before = {s.key: s for s in original}
        check(
            {s for s in second if s.visit not in ("M", "P")} == set(self.fixed), "fixed support", a
        )
        for s in primary + second:
            check(not (s.date == a.pet and "PET01" in s.resources), "PET outage", s)
            check(not (s.date == a.mri and "RM01" in s.resources), "MRI outage", s)
        for s in second:
            check(not a.unavailable(s.pid, s.date), "secondary absence", s)
            prior = before[s.key]
            if s.visit not in ("M", "P") or min(s.start, prior.start) < a.trigger:
                check(s == prior, "protected secondary", s)
        used = additional(self.study, second)
        check(all(h - l <= budget.get(d, 0) for d, (l, h) in used.items()), "over budget", a)
        audit_secondary(primary, second, self.study, used, windows=self.windows)
        return stats
