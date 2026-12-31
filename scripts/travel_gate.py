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
import fcntl
import json
import sys
from datetime import date, datetime, time, timedelta
from pathlib import Path
from zoneinfo import ZoneInfo

JST = ZoneInfo("Asia/Tokyo")
DIARY_TIME = time(17, 0)


def parse_date(value):
    if not isinstance(value, str):
        return None
    try:
        return date.fromisoformat(value)
    except ValueError:
        return None


RETRY_AFTER = timedelta(hours=3)


def recently_woken(woken_entries, today: date, now: time) -> bool:
    """起動要求の記録が直近にあるか。

    起動済み記録は「起動要求を発行した」ことを示す。担当が実際に
    日記を記録すれば状態ファイルの記録済み日付で止まる。起動や担当の
    実行が失敗した場合は、RETRY_AFTER 経過後に再び起こして再試行する。
    旧形式（日付のみ）の記録は、その日の0時に発行したものとして扱う。
    """
    now_dt = datetime.combine(today, now)
    for entry in woken_entries:
        try:
            issued = datetime.fromisoformat(entry)
        except ValueError:
            continue
        if issued.tzinfo is not None:
            issued = issued.astimezone(JST).replace(tzinfo=None)
        if issued.date() == today and now_dt - issued < RETRY_AFTER:
            return True
    return False


def diary_decision(state, today: date, now: time, woken_dates: set[str]):
    """旅の日の夕方だけ日記担当を起こす。"""
    if now < DIARY_TIME:
        return "silent", "before-diary-time"
    if recently_woken(woken_dates, today, now):
        return "silent", "already-woken-today"
    if not isinstance(state, dict):
        return "wake", "state-unreadable"
    if "diaryRecordedDates" not in state or "nextPlan" not in state:
        return "wake", "state-malformed"
    recorded = state["diaryRecordedDates"]
    if not isinstance(recorded, list) or not all(parse_date(d) for d in recorded):
        return "wake", "state-malformed"
    if today.isoformat() in recorded:
        return "silent", "diary-already-recorded"
    plan = state["nextPlan"]
    if plan is None:
        return "silent", "no-plan"
    if not isinstance(plan, dict) or "start" not in plan or "end" not in plan:
        return "wake", "state-malformed"
    start = parse_date(plan["start"])
    end = parse_date(plan["end"])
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

    try:
        now_dt = datetime.fromisoformat(args.now) if args.now else datetime.now(JST)
    except ValueError:
        print(json.dumps({"decision": "wake", "reason": "invalid-now"}, ensure_ascii=False))
        return 0
    if now_dt.tzinfo is None:
        now_dt = now_dt.replace(tzinfo=JST)
    now_dt = now_dt.astimezone(JST)

    try:
        state = json.loads(Path(args.state).read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        state = None

    woken_path = Path(args.woken_file)
    woken_path.parent.mkdir(parents=True, exist_ok=True)
    # 読み取り・判定・記録を排他制御で一体化し、同時実行による二重起動を防ぐ。
    with woken_path.open("a+", encoding="utf-8") as fh:
        fcntl.flock(fh, fcntl.LOCK_EX)
        fh.seek(0)
        woken_entries = set(fh.read().split())
        decision, reason = diary_decision(state, now_dt.date(), now_dt.time(), woken_entries)
        if decision == "wake" and not args.dry_run:
            fh.write(now_dt.isoformat() + "\n")
            fh.flush()

    print(json.dumps({"decision": decision, "reason": reason}, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    sys.exit(main())
