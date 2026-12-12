"""Regression probes on the synthetic CSVs emitted by experiment.py."""

import unittest

import instance as db
from audit import audit
from bounds import frontier, lower_bounds
from experiment import capacity_proofs
from search import Calendar, repair


class ReplayTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.base = list(db.read_plan(db.RESULTS / "compact.csv"))

    def modified(self, key, **values):
        return [s._replace(**values) if s.key == key else s for s in self.base]

    def test_cohort(self):
        for name in ("greedy", "greedy_timed", "first", "compact"):
            stats = audit(list(db.read_plan(db.RESULTS / f"{name}.csv")))
            self.assertEqual((stats["participants"], stats["activities"]), (10, 478))

    def test_independent_events(self):
        for event in ("E01", "E02", "E03", "E04"):
            with self.subTest(event=event):
                repaired = list(db.read_plan(db.RESULTS / f"{event}.csv"))
                self.assertGreater(audit(repaired, event, self.base)["changed"], 0)
                with self.assertRaises(ValueError):
                    audit(self.base, event, self.base)

    def test_broader_neighborhood_for_pet(self):
        with self.assertRaisesRegex(RuntimeError, "unknown"):
            repair(self.base, "E03", expand=False)
        repaired = list(db.read_plan(db.RESULTS / "E03.csv"))
        self.assertEqual(audit(repaired, "E03", self.base)["people_changed"], 3)

    def test_structural_proofs(self):
        proofs = capacity_proofs()
        self.assertEqual(proofs["E05"]["upper_min_by_d0"], {"2027-02-23": 240})
        self.assertEqual(proofs["E05"]["basal_required_min"], 310)
        self.assertEqual(proofs["E06"]["lower_bound_min"], 1820)
        for event in proofs:
            with self.assertRaises(ValueError):
                audit(self.base, event, self.base)

    def test_missing_tau(self):
        with self.assertRaisesRegex(ValueError, "SoA"):
            audit([s for s in self.base if s.key != ("P001", "S", "A07")])

    def test_capacity_and_calendar_bounds(self):
        bounds = lower_bounds()
        self.assertEqual(
            sum(sum(b["options"][0]["followup"].values()) for b in bounds.values()), 97
        )
        self.assertEqual(
            list(frontier(bounds)), [(140, 11), (141, 8), (142, 6), (143, 4), (144, 3), (145, 2)]
        )

    def test_released_reservation_and_participant_absence(self):
        original = db.fixed["AP001"]
        windows = Calendar("E02").options(*original.key, [original.date])
        blocks = [(l, r) for l, r, pair in windows if pair == original.resources]
        # A consent ending at 09:00 can use the released 09:00–09:10 preparation time.
        self.assertTrue(any(l <= original.start - 30 <= r for l, r in blocks))
        self.assertFalse(any(l <= original.start - 29 <= r for l, r in blocks))
        moved = self.modified(original.key, start=original.start - 30)
        audit(moved, "E02", self.base)
        with self.assertRaisesRegex(ValueError, "R10"):
            audit(self.modified(original.key, start=original.start - 29), "E02", self.base)

    def test_resource_change_same_time(self):
        consent = db.fixed["AP001"]
        event_base = self.modified(("P001", "S", "A08"), resources=("NEU02", "CON02"))
        changed = [s._replace(start=s.start - 30) if s == consent else s for s in event_base]
        stats = audit(changed, "E02", self.base)
        self.assertEqual(stats["changed"], 2)

    def test_wrong_room(self):
        with self.assertRaisesRegex(ValueError, "R07"):
            audit(self.modified(("P001", "S", "A06"), resources=("PET01", "RM_SALA")))

    def test_hidden_turnaround_overrun(self):
        # The scanner reopens at 13:00 and closes at 14:00. 13:01 fits the
        # scan alone but not its post-procedure buffer.
        repaired = list(db.read_plan(db.RESULTS / "E01.csv"))
        bad = [
            s._replace(start=db.day("2027-02-02") * db.DAY + 781)
            if s.key == ("P001", "S", "A05")
            else s
            for s in repaired
        ]
        with self.assertRaisesRegex(ValueError, "R07"):
            audit(bad, "E01", self.base)

    def test_history_is_immutable(self):
        bad = self.modified(("P001", "S", "A03"), start=db.DAY + 580)
        with self.assertRaisesRegex(ValueError, "R10"):
            audit(bad, "E01", self.base)


if __name__ == "__main__":
    unittest.main()
