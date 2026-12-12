"""Falsification probes for a common capacity commitment and two simultaneous alerts."""

import json
import unittest

import instance as db
from compound import recover
from disruptions import Alert, Portfolio
from multistudy import read_calendar
from verify_compound import restore


class CompoundTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.p = Portfolio()
        cls.rows = json.loads((db.RESULTS / "paired.json").read_text())["demand"]
        cls.plan = cls.rows["5"]["robust"]
        cls.old, cls.new = read_calendar(db.RESULTS / cls.plan["calendar"], cls.p.study)
        cls.budget = {db.day(r["date"]): r["planned"] + r["standby"] for r in cls.plan["openings"]}
        cls.cases = {Alert(*c["alert"]): c for c in cls.plan["cases"]}

    def response(self, a):
        c = self.cases[a]
        return restore(self.old, c["primary"]), restore(self.new, c["secondary"])

    def test_capacity_curve(self):
        for k, r in self.rows.items():
            n = int(k)
            self.assertEqual(r["robust"]["minutes"], 130 * n + 30)
            self.assertEqual(r["planned"]["minutes"], 130 * n)
            self.assertEqual(r["robust"]["covered"], 144 + 26 * n)
            self.assertEqual(r["robust"]["sha256"], r["planned"]["sha256"])
        self.assertEqual(len(self.old) + len(self.new), 503)
        self.assertEqual(set(self.cases), set(self.p.alerts))
        self.assertEqual(sum(bool(a.absent) or a.pet == a.mri for a in self.cases), 137)

    def test_joint_closure_needs_last_minute_of_turnover(self):
        a = Alert(11, 11)
        primary, second = self.response(a)
        self.p.audit(a, primary, second, self.new, self.budget)
        short = {**self.budget, 26: 29}
        with self.assertRaisesRegex(ValueError, "over budget"):
            self.p.audit(a, primary, second, self.new, short)
        self.assertIsNone(recover(self.p, a, self.new, short))
        self.assertIsNotNone(recover(self.p, a, self.new, self.budget))
        with self.assertRaisesRegex(ValueError, "PET outage"):
            self.p.audit(a, primary, self.new, self.new, self.budget)

    def test_same_id_different_people(self):
        a = Alert(pet=10, absent="P001")
        primary, second = self.response(a)
        self.assertTrue(any(s.pid == "P001" and s.date == 12 for s in primary))
        self.assertFalse(any(s.pid == "P001" and 10 <= s.date <= 16 for s in second))
        self.p.audit(a, primary, second, self.new, self.budget)
        with self.assertRaisesRegex(ValueError, "secondary absence"):
            self.p.audit(a, primary, self.new, self.new, self.budget)

    def test_two_closures_include_initial_reservation(self):
        a = Alert(3, 2)
        primary, second = self.response(a)
        self.assertNotIn(db.fixed["AP002"], primary)
        self.assertIn(db.fixed["AP001"], primary)
        self.assertEqual(a.trigger, 2 * db.DAY + 480)
        self.p.audit(a, primary, second, self.new, self.budget)
        with self.assertRaisesRegex(ValueError, "MRI outage"):
            self.p.audit(a, primary, self.new, self.new, self.budget)

    def test_no_retroactive_edit(self):
        a = Alert(11, 11)
        primary, second = self.response(a)
        edited = [s._replace(start=s.start + 1) if s.visit == "M" else s for s in second]
        with self.assertRaisesRegex(ValueError, "protected secondary"):
            self.p.audit(a, primary, edited, self.new, self.budget)
        edited = [s._replace(start=8 * db.DAY + 480) if s.visit == "P" else s for s in second]
        with self.assertRaisesRegex(ValueError, "protected secondary"):
            self.p.audit(a, primary, edited, self.new, self.budget)

    def test_cross_study_collision_after_repair(self):
        a = Alert(pet=10, absent="P001")
        primary, second = self.response(a)
        pet = next(s for s in primary if s.pid == "P005" and s.activity == "A07" and s.visit == "S")
        edited = [
            s._replace(start=pet.start) if s.pid == "P001" and s.visit == "P" else s for s in second
        ]
        with self.assertRaisesRegex(ValueError, "shared collision"):
            self.p.audit(a, primary, edited, self.new, self.budget)


if __name__ == "__main__":
    unittest.main()
