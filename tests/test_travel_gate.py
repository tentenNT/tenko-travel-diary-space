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
        self.assertEqual(diary_decision(state(), TODAY, EVENING, {"2027-01-05T17:00:00+09:00"})[0], "silent")

    def test_unreadable_state_wakes(self):
        self.assertEqual(diary_decision(None, TODAY, EVENING, set())[0], "wake")

    def test_exactly_diary_time_wakes(self):
        self.assertEqual(diary_decision(state(), TODAY, time(17, 0), set())[0], "wake")

    def test_reversed_plan_wakes(self):
        s = state(nextPlan={"start": "2027-01-06", "end": "2027-01-05"})
        self.assertEqual(diary_decision(s, TODAY, EVENING, set())[0], "wake")

    def test_missing_next_plan_key_wakes(self):
        s = state(); del s["nextPlan"]
        self.assertEqual(diary_decision(s, TODAY, EVENING, set())[0], "wake")

    def test_missing_recorded_key_wakes(self):
        s = state(); del s["diaryRecordedDates"]
        self.assertEqual(diary_decision(s, TODAY, EVENING, set())[0], "wake")

    def test_missing_end_wakes(self):
        s = state(nextPlan={"start": "2027-01-05"})
        self.assertEqual(diary_decision(s, TODAY, EVENING, set())[0], "wake")

    def test_invalid_end_wakes(self):
        s = state(nextPlan={"start": "2027-01-05", "end": "not-a-date"})
        self.assertEqual(diary_decision(s, TODAY, EVENING, set())[0], "wake")

    def test_retry_after_3_hours_wakes(self):
        # 17時に起動要求を出したが日記が記録されていない場合、20時半には再試行する
        woken = {"2027-01-05T17:00:00+09:00"}
        self.assertEqual(diary_decision(state(), TODAY, time(20, 30), woken)[0], "wake")

    def test_malformed_plan_wakes(self):
        self.assertEqual(diary_decision(state(nextPlan={"start": "x"}), TODAY, EVENING, set())[0], "wake")


if __name__ == "__main__":
    unittest.main()


class CliTest(unittest.TestCase):
    def run_cli(self, tmp, state_obj, now="2027-01-05T17:30:00+09:00", mode="diary"):
        import json as _json
        import subprocess
        state_path = Path(tmp) / "state.json"
        woken_path = Path(tmp) / "woken.txt"
        if state_obj is not None:
            state_path.write_text(_json.dumps(state_obj), encoding="utf-8")
        script = Path(__file__).resolve().parent.parent / "scripts" / "travel_gate.py"
        out = subprocess.run(
            [sys.executable, str(script), "--mode", mode, "--state", str(state_path),
             "--woken-file", str(woken_path), "--now", now],
            capture_output=True, text=True, check=True)
        return _json.loads(out.stdout), woken_path

    def test_cli_wake_records_timestamp_and_second_run_silent(self):
        import tempfile
        with tempfile.TemporaryDirectory() as tmp:
            first, woken_path = self.run_cli(tmp, state())
            self.assertEqual(first["decision"], "wake")
            self.assertIn("2027-01-05T17:30:00+09:00", woken_path.read_text())
            second, _ = self.run_cli(tmp, state())
            self.assertEqual(second["decision"], "silent")

    def test_cli_missing_state_wakes(self):
        import tempfile
        with tempfile.TemporaryDirectory() as tmp:
            result, _ = self.run_cli(tmp, None)
            self.assertEqual(result["decision"], "wake")

    def test_cli_invalid_now_wakes(self):
        import tempfile
        with tempfile.TemporaryDirectory() as tmp:
            result, _ = self.run_cli(tmp, state(), now="not-a-datetime")
            self.assertEqual(result["decision"], "wake")
