import sys
import unittest
from datetime import date, time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "scripts"))
from travel_gate import diary_decision

TODAY = date(2027, 1, 5)
EVENING = time(17, 30)


def state(**over):
    base = {
        "lastTripDate": "2026-12-28",
        "tripsByMonth": {"2026-12": 2},
        "nextPlan": {"start": "2027-01-05", "end": "2027-01-05"},
        "diaryRecordedDates": ["2026-12-22", "2026-12-28"],
        "overseasNotice": None,
    }
    base.update(over)
    return base


class DiaryDecisionTest(unittest.TestCase):
    def test_trip_day_wakes(self):
        self.assertEqual(diary_decision(state(), TODAY, EVENING, set())[0], "wake")

    def test_before_time_silent(self):
        self.assertEqual(diary_decision(state(), TODAY, time(16, 59), set())[0], "silent")

    def test_no_plan_silent(self):
        self.assertEqual(diary_decision(state(nextPlan=None), TODAY, EVENING, set())[0], "silent")

    def test_not_trip_day_silent(self):
        s = state(nextPlan={"start": "2027-01-07", "end": "2027-01-07"})
        self.assertEqual(diary_decision(s, TODAY, EVENING, set())[0], "silent")

    def test_multi_day_trip_wakes(self):
        s = state(nextPlan={"start": "2027-01-04", "end": "2027-01-06"})
        self.assertEqual(diary_decision(s, TODAY, EVENING, set())[0], "wake")

    def test_already_recorded_silent(self):
        s = state(diaryRecordedDates=["2027-01-05"])
        self.assertEqual(diary_decision(s, TODAY, EVENING, set())[0], "silent")

    def test_already_woken_silent(self):
        self.assertEqual(diary_decision(state(), TODAY, EVENING, {"2027-01-05"})[0], "silent")

    def test_unreadable_state_wakes(self):
        self.assertEqual(diary_decision(None, TODAY, EVENING, set())[0], "wake")

    def test_exactly_diary_time_wakes(self):
        self.assertEqual(diary_decision(state(), TODAY, time(17, 0), set())[0], "wake")

    def test_reversed_plan_wakes(self):
        s = state(nextPlan={"start": "2027-01-06", "end": "2027-01-05"})
        self.assertEqual(diary_decision(s, TODAY, EVENING, set())[0], "wake")

    def test_malformed_plan_wakes(self):
        self.assertEqual(diary_decision(state(nextPlan={"start": "x"}), TODAY, EVENING, set())[0], "wake")


if __name__ == "__main__":
    unittest.main()
