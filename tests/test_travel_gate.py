import sys
import unittest
from datetime import date, time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "scripts"))
from travel_gate import diary_decision, prep_decision

TODAY = date(2027, 1, 5)
EVENING = time(17, 30)


def state(**over):
    base = {
        "updatedAt": "2027-01-05T12:00:00+09:00",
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
        self.assertEqual(diary_decision(state(), TODAY, EVENING, {"diary:2027-01-05T17:00:00+09:00"})[0], "silent")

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
        woken = {"diary:2027-01-05T17:00:00+09:00"}
        self.assertEqual(diary_decision(state(), TODAY, time(20, 30), woken)[0], "wake")

    def test_malformed_plan_wakes(self):
        self.assertEqual(diary_decision(state(nextPlan={"start": "x"}), TODAY, EVENING, set())[0], "wake")


if __name__ == "__main__":
    unittest.main()


class PrepDecisionTest(unittest.TestCase):
    # TODAY = 2027-01-05、明日は 2027-01-06
    NIGHT = time(20, 30)

    def test_before_time_silent(self):
        self.assertEqual(prep_decision(state(), TODAY, time(20, 9), set())[0], "silent")

    def test_exactly_prep_time_plan_tomorrow_wakes(self):
        s = state(nextPlan={"start": "2027-01-06", "end": "2027-01-06"})
        self.assertEqual(prep_decision(s, TODAY, time(20, 10), set())[0], "wake")

    def test_plan_within_3_days_silent(self):
        s = state(nextPlan={"start": "2027-01-08", "end": "2027-01-08"})
        self.assertEqual(prep_decision(s, TODAY, self.NIGHT, set())[0], "silent")

    def test_interval_ok_wakes(self):
        # 前回 2026-12-28、明日 2027-01-06 は9日後
        self.assertEqual(prep_decision(state(nextPlan=None), TODAY, self.NIGHT, set())[0], "wake")

    def test_interval_too_short_silent(self):
        s = state(nextPlan=None, lastTripDate="2027-01-04")
        self.assertEqual(prep_decision(s, TODAY, self.NIGHT, set())[0], "silent")

    def test_interval_exactly_4_days_wakes(self):
        s = state(nextPlan=None, lastTripDate="2027-01-02")
        self.assertEqual(prep_decision(s, TODAY, self.NIGHT, set())[0], "wake")

    def test_monthly_limit_silent(self):
        s = state(nextPlan=None, tripsByMonth={"2027-01": 4})
        self.assertEqual(prep_decision(s, TODAY, self.NIGHT, set())[0], "silent")

    def test_monthly_limit_plan_tomorrow_still_wakes(self):
        s = state(nextPlan={"start": "2027-01-06", "end": "2027-01-06"},
                  tripsByMonth={"2027-01": 4})
        self.assertEqual(prep_decision(s, TODAY, self.NIGHT, set())[0], "wake")

    def test_overseas_notice_window_wakes(self):
        s = state(nextPlan=None, lastTripDate="2027-01-04",
                  overseasNotice={"from": "2027-01-05", "to": "2027-01-12", "noticed": False})
        self.assertEqual(prep_decision(s, TODAY, self.NIGHT, set())[0], "wake")

    def test_overseas_notice_done_no_wake(self):
        s = state(nextPlan=None, lastTripDate="2027-01-04",
                  overseasNotice={"from": "2027-01-05", "to": "2027-01-12", "noticed": True})
        self.assertEqual(prep_decision(s, TODAY, self.NIGHT, set())[0], "silent")

    def test_already_woken_silent(self):
        self.assertEqual(prep_decision(state(nextPlan=None), TODAY, self.NIGHT, {"prep:2027-01-05T20:10:00+09:00"})[0], "silent")

    def test_unreadable_state_wakes(self):
        self.assertEqual(prep_decision(None, TODAY, self.NIGHT, set())[0], "wake")

    def test_no_last_trip_wakes(self):
        s = state(nextPlan=None, lastTripDate=None)
        self.assertEqual(prep_decision(s, TODAY, self.NIGHT, set())[0], "wake")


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
            self.assertIn("diary:2027-01-05T17:30:00+09:00", woken_path.read_text())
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


class SchemaAndWokenTest(unittest.TestCase):
    NIGHT = time(20, 30)

    def test_other_mode_woken_does_not_suppress(self):
        woken = {"diary:2027-01-05T17:00:00+09:00"}
        self.assertEqual(prep_decision(state(nextPlan=None), TODAY, self.NIGHT, woken)[0], "wake")
        woken = {"prep:2027-01-05T16:00:00+09:00"}
        self.assertEqual(diary_decision(state(), TODAY, EVENING, woken)[0], "wake")

    def test_future_woken_record_does_not_suppress(self):
        woken = {"diary:2027-01-05T23:00:00+09:00"}
        self.assertEqual(diary_decision(state(), TODAY, EVENING, woken)[0], "wake")

    def test_missing_trips_by_month_wakes(self):
        s = state(nextPlan=None); del s["tripsByMonth"]
        self.assertEqual(prep_decision(s, TODAY, self.NIGHT, set())[0], "wake")

    def test_negative_trip_count_wakes(self):
        s = state(nextPlan=None, tripsByMonth={"2027-01": -1})
        self.assertEqual(prep_decision(s, TODAY, self.NIGHT, set())[0], "wake")

    def test_bool_trip_count_wakes(self):
        s = state(nextPlan=None, tripsByMonth={"2027-01": True})
        self.assertEqual(prep_decision(s, TODAY, self.NIGHT, set())[0], "wake")

    def test_bad_month_key_wakes(self):
        s = state(nextPlan=None, tripsByMonth={"2027-13": 1})
        self.assertEqual(prep_decision(s, TODAY, self.NIGHT, set())[0], "wake")

    def test_notice_noticed_not_bool_wakes(self):
        s = state(nextPlan=None, overseasNotice={
            "from": "2027-01-05", "to": "2027-01-12", "noticed": "yes"})
        self.assertEqual(prep_decision(s, TODAY, self.NIGHT, set())[0], "wake")

    def test_notice_bad_dates_even_when_noticed_wakes(self):
        s = state(nextPlan=None, overseasNotice={
            "from": "bad", "to": "2027-01-12", "noticed": True})
        self.assertEqual(prep_decision(s, TODAY, self.NIGHT, set())[0], "wake")

    def test_cli_shared_woken_file_modes_do_not_interfere(self):
        import tempfile
        cli = CliTest()
        with tempfile.TemporaryDirectory() as tmp:
            first, _ = cli.run_cli(tmp, state(), now="2027-01-05T17:30:00+09:00", mode="diary")
            self.assertEqual(first["decision"], "wake")
            # 同じwoken-fileでも前日判断は日記の起動記録で止まらない
            s = state(nextPlan={"start": "2027-01-06", "end": "2027-01-06"})
            second, _ = cli.run_cli(tmp, s, now="2027-01-05T20:30:00+09:00", mode="prep")
            self.assertEqual(second["decision"], "wake")


class SchemaMoreTest(unittest.TestCase):
    NIGHT = time(20, 30)

    def assert_wakes(self, s):
        self.assertEqual(prep_decision(s, TODAY, self.NIGHT, set())[0], "wake")
        self.assertEqual(diary_decision(s, TODAY, EVENING, set())[0], "wake")

    def test_bad_updated_at_wakes(self):
        self.assert_wakes(state(updatedAt="not-a-datetime"))
        self.assert_wakes(state(updatedAt=12345))

    def test_bad_last_trip_date_wakes(self):
        self.assert_wakes(state(lastTripDate="2026/12/28"))
        self.assert_wakes(state(lastTripDate=20261228))

    def test_bad_recorded_dates_wakes(self):
        self.assert_wakes(state(diaryRecordedDates="2026-12-28"))
        self.assert_wakes(state(diaryRecordedDates=["2026-13-01"]))

    def test_bad_next_plan_wakes(self):
        self.assert_wakes(state(nextPlan="2027-01-06"))
        self.assert_wakes(state(nextPlan={"start": "bad", "end": "2027-01-06"}))
        self.assert_wakes(state(nextPlan={"start": "2027-01-07", "end": "2027-01-06"}))

    def test_old_format_woken_record_ignored(self):
        # モードの無い旧形式は意図的に無視され、抑止しない
        woken = {"2027-01-05"}
        self.assertEqual(diary_decision(state(), TODAY, EVENING, woken)[0], "wake")


class BrokenStateNotHiddenTest(unittest.TestCase):
    NIGHT = time(20, 30)

    def test_diary_broken_state_wakes_despite_recent_woken(self):
        woken = {"diary:2027-01-05T17:00:00+09:00"}
        self.assertEqual(diary_decision(None, TODAY, EVENING, woken)[0], "wake")
        bad = state(tripsByMonth={"2027-01": -1})
        self.assertEqual(diary_decision(bad, TODAY, EVENING, woken)[0], "wake")

    def test_prep_broken_state_wakes_despite_recent_woken(self):
        woken = {"prep:2027-01-05T20:10:00+09:00"}
        self.assertEqual(prep_decision(None, TODAY, self.NIGHT, woken)[0], "wake")
        bad = state(updatedAt="bad")
        self.assertEqual(prep_decision(bad, TODAY, self.NIGHT, woken)[0], "wake")

    def test_valid_state_recent_woken_still_silent(self):
        woken = {"diary:2027-01-05T17:00:00+09:00"}
        self.assertEqual(diary_decision(state(), TODAY, EVENING, woken)[0], "silent")
        woken = {"prep:2027-01-05T20:10:00+09:00"}
        self.assertEqual(prep_decision(state(nextPlan=None), TODAY, self.NIGHT, woken)[0], "silent")


class InvalidUtf8StateTest(unittest.TestCase):
    def test_cli_invalid_utf8_state_wakes(self):
        import json as _json
        import subprocess
        import tempfile
        with tempfile.TemporaryDirectory() as tmp:
            state_path = Path(tmp) / "state.json"
            state_path.write_bytes(b'{"nextPlan": "\xff\xfe"}')
            woken_path = Path(tmp) / "woken.txt"
            script = Path(__file__).resolve().parent.parent / "scripts" / "travel_gate.py"
            out = subprocess.run(
                [sys.executable, str(script), "--mode", "diary", "--state", str(state_path),
                 "--woken-file", str(woken_path), "--now", "2027-01-05T17:30:00+09:00"],
                capture_output=True, text=True, check=True)
            self.assertEqual(_json.loads(out.stdout)["decision"], "wake")
