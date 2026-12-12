"""Regression tests for study identity, timing, counterfactuals and review metrics."""

import json
import unittest
from copy import deepcopy

import instance as db
from disruptions import Alert, Portfolio
from equity import solve
from multistudy import read_calendar
from verify_equity import describe, replay


class EquityTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.p = Portfolio()
        base = json.loads((db.RESULTS / "paired.json").read_text())["demand"]["5"]
        cls.cases = json.loads((db.RESULTS / "equity.json").read_text())["modes"]
        _, cls.original = read_calendar(db.RESULTS / base["robust"]["calendar"], cls.p.study)
        cls.budgets = {
            m: {db.day(r["date"]): r["planned"] + r["standby"] for r in base[m]["openings"]}
            for m in cls.cases
        }

    def response(self, mode, a, cap):
        budget = self.budgets[mode]
        _, primary, secondary = solve(self.p, a, self.original, budget, True, cap)
        return describe(self.p, a, self.original, budget, primary, secondary)

    def test_denominators_and_shared_ids(self):
        r = self.response("robust", Alert(3, 2), 9)
        self.assertEqual((r["neuro"]["people"], r["imagen"]["people"]), (4, 2))
        self.assertEqual((r["worst_pct"], r["people"], r["changes"]), (40, 6, 12))
        self.assertEqual(self.cases["robust"][0]["fixed"]["worst_pct"], 100)

    def test_tradeoff_without_standby(self):
        a = Alert(pet=10, absent="P001")
        cheap = self.response("planned", a, 15)
        reserve = self.response("robust", a, 3)
        self.assertIsNone(solve(self.p, a, self.original, self.budgets["planned"], True, 3))
        self.assertEqual((cheap["people"], reserve["people"]), (4, 3))
        self.assertEqual((cheap["neuro"]["days"]["P005"], reserve["neuro"]["days"]["P005"]), (2, 1))
        self.assertIn("P001", cheap["imagen"]["days"])
        self.assertIn("P001", cheap["neuro"]["days"])

    def test_replay_rejects_bad_metrics_or_duplicates(self):
        for mutation in ("duplicate", "extra_day"):
            r = deepcopy(self.cases["robust"][0]["balanced"])
            if mutation == "duplicate":
                r["imagen"]["edits"].append(r["imagen"]["edits"][0])
            else:
                r["neuro"]["days"]["P005"] += 1
            with self.assertRaisesRegex(ValueError, "changed response"):
                replay(self.p, Alert(3, 2), self.original, self.budgets["robust"], r)

    def test_pairwise_comparison(self):
        for m, cases in self.cases.items():
            self.assertEqual(len(cases), 274)
            self.assertEqual(sum(r["fixed"] is None for r in cases), 0 if m == "robust" else 34)
            for r in cases:
                b = r["balanced"]
                self.assertIsNotNone(b)
                self.assertLessEqual(b["minutes"], sum(self.budgets[m].values()))
                for k in ("people", "worst_pct", "changes", "shift"):
                    self.assertEqual(b[k], r["efficient"][k])
                if r["priority"]:
                    self.assertLessEqual(b["people"], r["priority"]["people"])
                    self.assertLessEqual(b["worst_pct"], r["priority"]["worst_pct"])


if __name__ == "__main__":
    unittest.main()
