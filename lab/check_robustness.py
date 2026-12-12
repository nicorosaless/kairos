"""Regression checks for the finite experiment and audit of saved interventions."""

import json
import unittest
from collections import Counter

import instance as db
from audit import audit
from capacity import catalog, cost, lower_envelope
from cohort import repair_joint
from multistudy import audit_joint, load_study, solve_joint
from robustness import (
    BASES,
    PROFILES,
    evaluate,
    realize,
    replay,
    risk,
    scenarios,
    verify,
)
from search import Calendar


class RobustnessTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.report = json.loads((db.RESULTS / "robustness.json").read_text())
        cls.base = list(db.read_plan(db.RESULTS / "joint_141.csv"))
        cls.cases = cls.report["bases"]["141"]["cases"]

    def test_population_and_witnesses(self):
        self.assertEqual(
            Counter(k[0] for k in scenarios()), {"PET": 14, "RM": 14, "absence": 10, "report": 30}
        )
        self.assertEqual(verify(self.report), [(143, 5), (144, 3), (145, 2)])
        for point in self.report["bases"].values():
            self.assertEqual(len(point["cases"]), 106)
            failed = {
                (tuple(c["key"]), c["notice"])
                for c in point["cases"]
                if c["status"] == "INFEASIBLE"
            }
            for key, notice in failed:
                if notice:
                    self.assertIn((key, 0), failed)

    def test_robust_witness(self):
        cases = self.report["bases"]["143R"]["cases"]
        self.assertTrue(all(c.get("metrics") for c in cases))
        old = self.report["bases"]["143"]["cases"]
        fail = next(c for c in old if c["status"] == "INFEASIBLE")
        self.assertEqual(fail["key"], ["PET", "2027-03-10", 0])
        improved = next(c for c in cases if c["key"] == fail["key"] and not c["notice"])
        self.assertEqual(improved["status"], "unchanged")

    def test_second_study_budget(self):
        # Separate experiment. No claim of robustness after admitting a second cohort.
        base = list(db.read_plan(db.RESULTS / "joint_143R.csv"))
        study = load_study()
        options = catalog(base, study, False)
        old, new, patterns = solve_joint(base, study, options)
        stats = audit_joint(
            base, old, new, study, {p.date: p.opening for p in patterns if p.opening}
        )
        self.assertEqual(stats["changed"], 0)
        self.assertEqual(cost(patterns, base)[0], 420)
        self.assertEqual(cost(lower_envelope(options, base, 5)[5], base)[0], 420)

    def test_infeasible_rechecked_with_all_selections(self):
        for days in BASES:
            base = list(db.read_plan(db.RESULTS / f"joint_{days}.csv"))
            for case in self.report["bases"][str(days)]["cases"]:
                if case["status"] == "INFEASIBLE":
                    shock, _ = realize(base, case["key"], case["notice"])
                    plan, proof = repair_joint(base, shock)
                    self.assertIsNone(plan)
                    self.assertEqual(proof["status"], "INFEASIBLE")

    def test_weights_and_unknown(self):
        # Ten absences and thirty report delays get the same family probability.
        fake = [
            {
                "key": k,
                "notice": 0,
                "status": "UNKNOWN" if k[0] == "absence" else "unchanged",
                "metrics": {"changed": 0},
            }
            for k in scenarios()
        ]
        values = risk(fake, 0, PROFILES["balanced"])
        self.assertEqual(
            (values["UNKNOWN"], values["INFEASIBLE"], values["within_three"]), (0.25, 0, 0.75)
        )
        self.assertEqual(risk(fake, 0, PROFILES["absence"])["UNKNOWN"], 0.7)
        with self.assertRaisesRegex(ValueError, "weights"):
            risk(fake, 0, (0, 0, 0, 0))

    def test_reserved_mri_and_notice(self):
        shock, active = realize(self.base, ("RM", "2027-02-02", 0), 7)
        self.assertIn("P001", active)
        self.assertEqual(shock.trigger, 0)
        self.assertEqual(shock.cancelled, "AP002")
        calendar = Calendar(shock)
        self.assertNotIn(db.fixed["AP002"].key, calendar.locks)
        self.assertIn(db.fixed["AP001"].key, calendar.locks)
        self.assertFalse(calendar.free["RM01", shock.date])
        with self.assertRaises(ValueError):
            audit(self.base, shock, self.base)

    def test_absence_removes_whole_day(self):
        shock, _ = realize(self.base, ("absence", "P004", 0), 0)
        self.assertEqual(shock.trigger, db.day("2027-02-05") * db.DAY + 480)
        self.assertFalse(list(Calendar(shock).options("P004", "S", "A02", [shock.date])))
        with self.assertRaisesRegex(ValueError, "absence"):
            audit(self.base, shock, self.base)

    def test_report_known_only_when_due(self):
        key = ("report", "P006", 5)
        shock, _ = realize(self.base, key, 7)
        self.assertEqual(shock, realize(self.base, key, 0)[0])
        self.assertEqual(shock.trigger, db.day("2027-02-19") * db.DAY + 480)
        with self.assertRaisesRegex(ValueError, "R04"):
            audit(self.base, shock, self.base)
        case = evaluate(self.base, key, 0)
        self.assertEqual(case["metrics"], replay(self.base, case))
        self.assertTrue(all(row[2] != "A05" for row in case["delta"]))

    def test_reject_tampered_delta_and_trigger(self):
        case = next(c for c in self.cases if c.get("delta"))
        with self.assertRaises(ValueError):
            replay(self.base, {**case, "delta": []})
        with self.assertRaisesRegex(ValueError, "shock"):
            replay(self.base, {**case, "shock": [*case["shock"][:3], -1, 0]})

    def test_risk_mass(self):
        for row in self.report["bases"].values():
            for profile in PROFILES.values():
                for notice in (0, 7):
                    values = risk(row["cases"], notice, profile)
                    self.assertAlmostEqual(
                        sum(
                            values[k]
                            for k in ("unchanged", "direct", "cohort", "UNKNOWN", "INFEASIBLE")
                        ),
                        1,
                    )
                    self.assertLessEqual(values["within_three"], 1 - values["INFEASIBLE"] + 1e-7)


if __name__ == "__main__":
    unittest.main()
