"""Replay the capacity export and challenge the separation between trials."""

import json
import unittest

import instance as db
from audit import audit
from capacity import catalog, common_window
from multistudy import CONFIG, audit_joint, load_study, read_calendar, solve_joint
from verify_capacity import describe, digest, replacement


class CapacityTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.base = list(db.read_plan(db.RESULTS / "joint_141.csv"))
        cls.report = json.loads((db.RESULTS / "capacity.json").read_text())
        cls.cases = cls.report["bases"]["141"]["cases"]

    def decode(self, case):
        study = load_study(amended=case["mode"] == "amended")
        study["participants"] = study["participants"][: case["demand"]]
        self.assertEqual(study["version"], case["version"])
        path = db.RESULTS / case["calendar"]
        self.assertEqual(digest(path), case["sha256"])
        old, new = read_calendar(path, study)
        openings = {
            db.day(o["date"]): (db.minute(o["start"]), db.minute(o["end"]))
            for o in case["openings"]
        }
        return old, new, study, openings

    def example(self, mode, demand=5):
        return self.decode(
            next(c for c in self.cases if c["mode"] == mode and c["demand"] == demand)
        )

    def test_all_exports(self):
        self.assertEqual(self.report["config_sha256"], digest(CONFIG))
        self.assertEqual(self.report["data_manifest_sha256"], digest(db.ROOT / "data.sha256"))
        for days, point in self.report["bases"].items():
            path = db.RESULTS / f"joint_{days}.csv"
            self.assertEqual(digest(path), point["sha256"])
            base = list(db.read_plan(path))
            self.assertEqual(len(point["cases"]), 20)
            for case in point["cases"]:
                with self.subTest(days=days, mode=case["mode"], n=case["demand"]):
                    if case["status"] == "INFEASIBLE":
                        self.assertEqual(case["mode"], "relocate")
                        self.assertNotIn("calendar", case)
                        continue
                    self.assertEqual(case["status"], "OPTIMAL")
                    mode = "fixed" if case["mode"] == "amended" else case["mode"]
                    stats = describe(base, *self.decode(case), mode)
                    self.assertEqual(stats, {k: case[k] for k in stats})
                    self.assertEqual(stats["joint_activities"], 478 + 5 * case["demand"])
                    self.assertEqual(stats["primary"]["d0"], point["base"]["d0"])
                    self.assertEqual(stats["primary"]["days"], int(days))
                    self.assertEqual(case["validation"], "pending_review")

    def test_protected_curve(self):
        for mode, expected in [
            ("fixed", [0, 0, 30, 60, 190]),
            ("retime", [0, 0, 30, 60, 90]),
            ("amended", [0, 0, 0, 0, 30]),
        ]:
            self.assertEqual([c["extra_min"] for c in self.cases if c["mode"] == mode], expected)
            self.assertEqual(
                [c["pet_only_bound_min"] for c in self.cases if c["mode"] == mode], expected
            )

    def test_shared_turnover(self):
        old, new, study, openings = self.example("fixed", 1)
        pet = next(s for s in new if s.visit == "P")
        first = next(s for s in old if s.resources == pet.resources and s.date == pet.date)
        self.assertEqual(first.end + 10, pet.start)
        for t in (first.start, first.end, first.end + 9):
            edited = [s._replace(start=t) if s == pet else s for s in new]
            with self.assertRaisesRegex(ValueError, "shared collision"):
                audit_joint(self.base, old, edited, study, openings)

    def test_required_visits(self):
        old, new, study, openings = self.example("fixed")
        for broken in (new[:-1], new + [new[0]]):
            with self.assertRaisesRegex(ValueError, "missing or duplicate"):
                audit_joint(self.base, old, broken, study, openings)

    def test_locked_agenda(self):
        for mode in ("retime", "relocate"):
            old, new, study, openings = self.example(mode)
            with self.assertRaisesRegex(ValueError, "protected appointment"):
                audit_joint(self.base, old, new, study, openings)
            stats = audit_joint(self.base, old, new, study, openings, mode)
            self.assertEqual(stats["changed"], 1 if mode == "retime" else 3)
            self.assertEqual(stats["presence_min"], audit(self.base)["presence_min"])

    def test_extra_capacity_not_assumed(self):
        old, new, study, openings = self.example("fixed")
        with self.assertRaisesRegex(ValueError, "resource unavailable"):
            audit_joint(self.base, old, new, study, {})
        d = next(iter(openings))
        l, h = openings[d]
        with self.assertRaisesRegex(ValueError, "unused opening"):
            audit_joint(self.base, old, new, study, {**openings, d: (l, h - 1)})
        self.assertEqual(common_window(study["pet_policy"], db.day("2027-02-10")), (480, 720, 720))

    def test_amendment_never_implicit(self):
        old, new, study, openings = self.example("amended")
        original = load_study()
        self.assertEqual(study["pet"]["window"][1] - original["pet"]["window"][1], 7)
        with self.assertRaisesRegex(ValueError, "second study window"):
            audit_joint(self.base, old, new, original, openings)
        with self.assertRaisesRegex(ValueError, "unknown study/version"):
            read_calendar(db.RESULTS / "capacity_141_amended_5.csv", original)

    def test_upstream_bottleneck(self):
        # Even with free PET capacity, every scan needs a prior MRI after consent.
        study = load_study()
        study["visits"][1]["window"] = study["visits"][3]["window"][:]
        study["visits"][1]["window"][0] = study["pet"]["window"][1]
        self.assertIsNone(solve_joint(self.base, study, catalog(self.base, study, False)))

    def test_blocked_group_stays_blocked(self):
        with self.assertRaisesRegex(ValueError, "R07"):
            audit(self.base, "E06", self.base)
        rows = replacement(self.base)
        self.assertEqual(len(rows), 14)
        self.assertEqual(sum(r["activity"] == "A07" for r in rows), 4)
        self.assertEqual(
            self.report["E06"]["sha256"], digest(db.RESULTS / "capacity_E06_substitute.csv")
        )


if __name__ == "__main__":
    unittest.main()
