#!/usr/bin/env python3
"""旅日記の門番判定。

フック本体を薄く保つため、判定はこのスクリプトに置く。
状態ファイル（JSON）は所有者側エージェントが前日判断・日記の実行時に更新する。

状態ファイルの形:
{
  "updatedAt": "2027-01-01T20:10:00+09:00",
  "lastTripDate": "2026-12-28",
  "tripsByMonth": {"2026-12": 2},
  "nextPlan": {"start": "2027-01-05", "end": "2027-01-05"} | null,
  "diaryRecordedDates": ["2026-12-22", "2026-12-28"],
  "overseasNotice": {"from": "2027-02-20", "to": "2027-03-01", "noticed": false} | null
}

判定は安全側に倒す。状態が読めない・壊れている場合は wake を返す。
"""
from __future__ import annotations

import argparse
import json
import sys
from datetime import date, datetime, time, timedelta
from pathlib import Path
from zoneinfo import ZoneInfo

JST = ZoneInfo("Asia/Tokyo")
DIARY_TIME = time(17, 0)
PREP_TIME = time(20, 10)


def parse_date(value):
    if not isinstance(value, str):
        return None
    try:
        return date.fromisoformat(value)
    except ValueError:
        return None


def diary_decision(state, today: date, now: time, woken_dates: set[str]):
    """旅の日の夕方だけ日記担当を起こす。"""
    if now < DIARY_TIME:
        return "silent", "before-diary-time"
    if today.isoformat() in woken_dates:
        return "silent", "already-woken-today"
    if not isinstance(state, dict):
        return "wake", "state-unreadable"
    recorded = state.get("diaryRecordedDates")
    if isinstance(recorded, list) and today.isoformat() in recorded:
        return "silent", "diary-already-recorded"
    plan = state.get("nextPlan")
    if plan is None:
        return "silent", "no-plan"
    if not isinstance(plan, dict):
        return "wake", "state-malformed"
    start = parse_date(plan.get("start"))
    end = parse_date(plan.get("end")) or start
    if start is None or end is None or end < start:
        return "wake", "state-malformed"
    if start <= today <= end:
        return "wake", "trip-day"
    return "silent", "not-trip-day"


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--mode", choices=["diary"], required=True)
    parser.add_argument("--state", required=True, help="状態ファイルのパス")
    parser.add_argument("--woken-file", required=True, help="起こした日付を記録するファイル")
    parser.add_argument("--dry-run", action="store_true", help="起こした記録を書かない")
    parser.add_argument("--now", help="判定時刻（ISO形式、省略時は現在時刻）")
    args = parser.parse_args(argv)

    now_dt = datetime.fromisoformat(args.now) if args.now else datetime.now(JST)
    if now_dt.tzinfo is None:
        now_dt = now_dt.replace(tzinfo=JST)
    now_dt = now_dt.astimezone(JST)

    try:
        state = json.loads(Path(args.state).read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        state = None

    woken_path = Path(args.woken_file)
    try:
        woken_dates = set(woken_path.read_text(encoding="utf-8").split())
    except OSError:
        woken_dates = set()

    decision, reason = diary_decision(state, now_dt.date(), now_dt.time(), woken_dates)

    if decision == "wake" and not args.dry_run:
        woken_path.parent.mkdir(parents=True, exist_ok=True)
        with woken_path.open("a", encoding="utf-8") as fh:
            fh.write(now_dt.date().isoformat() + "\n")

    print(json.dumps({"decision": decision, "reason": reason}, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    sys.exit(main())
