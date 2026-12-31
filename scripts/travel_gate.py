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
import re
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


MONTH_KEY = re.compile(r"^\d{4}-(0[1-9]|1[0-2])$")
STATE_KEYS = {"updatedAt", "lastTripDate", "tripsByMonth", "nextPlan",
              "diaryRecordedDates", "overseasNotice"}


def valid_state(state) -> bool:
    """状態ファイル全体のスキーマ検証。不正なら安全側で起こす。"""
    if not isinstance(state, dict) or not STATE_KEYS.issubset(state):
        return False
    if not isinstance(state["updatedAt"], str):
        return False
    try:
        datetime.fromisoformat(state["updatedAt"])
    except ValueError:
        return False
    if state["lastTripDate"] is not None and parse_date(state["lastTripDate"]) is None:
        return False
    trips = state["tripsByMonth"]
    if not isinstance(trips, dict):
        return False
    for key, value in trips.items():
        if not isinstance(key, str) or not MONTH_KEY.match(key):
            return False
        if isinstance(value, bool) or not isinstance(value, int) or value < 0:
            return False
    plan = state["nextPlan"]
    if plan is not None:
        if not isinstance(plan, dict) or "start" not in plan or "end" not in plan:
            return False
        start, end = parse_date(plan["start"]), parse_date(plan["end"])
        if start is None or end is None or end < start:
            return False
    recorded = state["diaryRecordedDates"]
    if not isinstance(recorded, list) or not all(parse_date(d) for d in recorded):
        return False
    notice = state["overseasNotice"]
    if notice is not None:
        if not isinstance(notice, dict):
            return False
        if not {"from", "to", "noticed"}.issubset(notice):
            return False
        if not isinstance(notice["noticed"], bool):
            return False
        begin, finish = parse_date(notice["from"]), parse_date(notice["to"])
        if begin is None or finish is None or finish < begin:
            return False
    return True


RETRY_AFTER = timedelta(hours=3)


def recently_woken(woken_entries, today: date, now: time, mode: str) -> bool:
    """起動要求の記録が直近にあるか。

    起動済み記録は「起動要求を発行した」ことを示す。担当が実際に
    日記を記録すれば状態ファイルの記録済み日付で止まる。起動や担当の
    実行が失敗した場合は、RETRY_AFTER 経過後に再び起こして再試行する。
    記録は `mode:ISO時刻` の形だけを有効とする。モードの無い旧形式
    （日付のみ）の記録は意図的に無視する。門番の運用開始前であり
    移行すべき既存記録は無いため、無視しても抑止漏れは起きない。
    無視された記録がある日は、改めて起動要求が発行される。
    """
    now_dt = datetime.combine(today, now)
    for entry in woken_entries:
        parts = entry.split(":", 1)
        if len(parts) != 2 or parts[0] != mode:
            continue
        try:
            issued = datetime.fromisoformat(parts[1])
        except ValueError:
            continue
        if issued.tzinfo is not None:
            issued = issued.astimezone(JST).replace(tzinfo=None)
        elapsed = now_dt - issued
        if issued.date() == today and timedelta(0) <= elapsed < RETRY_AFTER:
            return True
    return False


def diary_decision(state, today: date, now: time, woken_dates: set[str]):
    """旅の日の夕方だけ日記担当を起こす。"""
    if now < DIARY_TIME:
        return "silent", "before-diary-time"
    if not isinstance(state, dict):
        return "wake", "state-unreadable"
    if not valid_state(state):
        return "wake", "state-malformed"
    if recently_woken(woken_dates, today, now, "diary"):
        return "silent", "already-woken-today"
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


def prep_decision(state, today: date, now: time, woken_dates: set[str]):
    """前日判断は、明らかに出ない夜だけ門番で弾く。

    起こす条件:
    - 明日が確定予定の開始日（前日便りが要る）
    - 海外回の予告期間内で、まだ予告していない
    - 明日と前回の旅の間隔が4日以上で、明日の月がまだ4回未満
    それ以外は起こさない。気まぐれの判断自体は起こされた側が行う。
    """
    if now < PREP_TIME:
        return "silent", "before-prep-time"
    if not isinstance(state, dict):
        return "wake", "state-unreadable"
    if not valid_state(state):
        return "wake", "state-malformed"
    if recently_woken(woken_dates, today, now, "prep"):
        return "silent", "already-woken-today"
    tomorrow = today + timedelta(days=1)

    if "nextPlan" not in state:
        return "wake", "state-malformed"
    plan = state["nextPlan"]
    if isinstance(plan, dict):
        if "start" not in plan or "end" not in plan:
            return "wake", "state-malformed"
        start = parse_date(plan["start"])
        end = parse_date(plan["end"])
        if start is None or end is None or end < start:
            return "wake", "state-malformed"
        if start == tomorrow:
            return "wake", "plan-tomorrow"
        if today < start <= today + timedelta(days=3):
            return "silent", "plan-within-3-days"
    elif plan is not None:
        return "wake", "state-malformed"

    notice = state.get("overseasNotice")
    if isinstance(notice, dict) and not notice.get("noticed"):
        if "from" not in notice or "to" not in notice:
            return "wake", "state-malformed"
        begin = parse_date(notice["from"])
        finish = parse_date(notice["to"])
        if begin is None or finish is None or finish < begin:
            return "wake", "state-malformed"
        if begin <= today <= finish:
            return "wake", "overseas-notice-window"
    elif notice is not None and not isinstance(notice, dict):
        return "wake", "state-malformed"

    trips = state.get("tripsByMonth")
    month_count = 0
    if isinstance(trips, dict):
        value = trips.get(tomorrow.strftime("%Y-%m"), 0)
        if isinstance(value, int):
            month_count = value
    if month_count >= 4:
        return "silent", "monthly-limit"

    last = parse_date(state.get("lastTripDate"))
    if state.get("lastTripDate") is not None and last is None:
        return "wake", "state-malformed"
    if last is None:
        return "wake", "no-last-trip"
    if (tomorrow - last).days >= 4:
        return "wake", "interval-ok"
    return "silent", "interval-too-short"


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--mode", choices=["diary", "prep"], required=True)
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
    except (OSError, UnicodeDecodeError, json.JSONDecodeError):
        state = None

    woken_path = Path(args.woken_file)
    woken_path.parent.mkdir(parents=True, exist_ok=True)
    # 読み取り・判定・記録を排他制御で一体化し、同時実行による二重起動を防ぐ。
    with woken_path.open("a+", encoding="utf-8") as fh:
        fcntl.flock(fh, fcntl.LOCK_EX)
        fh.seek(0)
        woken_entries = set(fh.read().split())
        if args.mode == "diary":
            decision, reason = diary_decision(state, now_dt.date(), now_dt.time(), woken_entries)
        else:
            decision, reason = prep_decision(state, now_dt.date(), now_dt.time(), woken_entries)
        if decision == "wake" and not args.dry_run:
            fh.write(f"{args.mode}:{now_dt.isoformat()}\n")
            fh.flush()

    print(json.dumps({"decision": decision, "reason": reason}, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    sys.exit(main())
