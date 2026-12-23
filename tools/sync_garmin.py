#!/usr/bin/env python3
"""Fetch Garmin Connect Personal API data and export static JSON for Hexo blog."""

from __future__ import annotations

import argparse
import json
import math
import os
import statistics
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from typing import Any

GLOBAL_BASE_URL = "https://personal.connectapi.garmin.com"
TOKEN_PATH = "/personalapitoken-service/personal-api/personal-api-key/token"
CN_TZ = timezone(timedelta(hours=8))


def load_api_key() -> tuple[str, str]:
    key = os.environ.get("GARMIN_PERSONAL_API_KEY", "").strip()
    base_url = os.environ.get("GARMIN_API_BASE_URL", GLOBAL_BASE_URL).strip() or GLOBAL_BASE_URL
    if not key:
        local_cfg = Path.home() / ".garmin-physio" / "config.json"
        if local_cfg.exists():
            try:
                saved = json.loads(local_cfg.read_text(encoding="utf-8"))
                key = str(saved.get("api_key") or "").strip()
                if saved.get("base_url"):
                    base_url = str(saved["base_url"]).strip()
            except Exception:
                pass
    return key, base_url.rstrip("/")


class GarminClient:
    def __init__(self, api_key: str, base_url: str = GLOBAL_BASE_URL, timeout: int = 25) -> None:
        self.api_key = api_key
        self.base_url = base_url.rstrip("/")
        self.timeout = timeout
        self._token: str | None = None
        self._expires_at = 0.0

    def get_token(self, force: bool = False) -> str:
        if not force and self._token and time.time() < self._expires_at:
            return self._token
        req = urllib.request.Request(
            f"{self.base_url}{TOKEN_PATH}",
            method="POST",
            headers={
                "Authorization": f"ApiKey {self.api_key}",
                "Accept": "application/json, text/plain, */*",
                "User-Agent": "blog-garmin-sync/1.0",
            },
            data=b"",
        )
        with urllib.request.urlopen(req, timeout=self.timeout) as resp:
            body = resp.read().decode("utf-8").strip()
        token = body.strip('"')
        if body.startswith("{"):
            parsed = json.loads(body)
            token = str(
                parsed.get("token") or parsed.get("access_token") or parsed.get("accessToken") or ""
            ).strip()
        if not token:
            raise RuntimeError("Empty token returned by Garmin Personal API")
        self._token = token
        self._expires_at = time.time() + 20 * 3600
        return token

    def get_json(self, path: str, params: dict[str, Any] | None = None) -> Any:
        url = f"{self.base_url}{path}"
        if params:
            url = f"{url}?{urllib.parse.urlencode({k: v for k, v in params.items() if v is not None})}"
        for attempt in range(2):
            token = self.get_token(force=(attempt == 1))
            req = urllib.request.Request(
                url,
                method="GET",
                headers={
                    "Authorization": f"Bearer {token}",
                    "Accept": "application/json",
                    "User-Agent": "blog-garmin-sync/1.0",
                },
            )
            try:
                with urllib.request.urlopen(req, timeout=self.timeout) as resp:
                    raw = resp.read().decode("utf-8").strip()
                    return json.loads(raw) if raw else None
            except urllib.error.HTTPError as e:
                if e.code == 401 and attempt == 0:
                    continue
                if e.code in (204, 404):
                    return None
                raise RuntimeError(f"GET {path} failed (HTTP {e.code})") from e
        return None


def _num(obj: Any, *keys: str) -> float | None:
    if not isinstance(obj, dict):
        return None
    for k in keys:
        v = obj.get(k)
        if isinstance(v, (int, float)) and not isinstance(v, bool) and math.isfinite(v):
            return float(v)
    return None


def _str(obj: Any, *keys: str) -> str | None:
    if not isinstance(obj, dict):
        return None
    for k in keys:
        v = obj.get(k)
        if isinstance(v, str) and v.strip():
            return v.strip()
    return None


def _extract_date(item: dict[str, Any]) -> str | None:
    for k in ("calendarDate", "date", "summaryDate"):
        v = item.get(k)
        if isinstance(v, str) and len(v) >= 10:
            return v[:10]
    return None


def _chunks(start_d: date, end_d: date, span: int = 27) -> list[tuple[str, str]]:
    out = []
    cur = start_d
    while cur <= end_d:
        ce = min(end_d, cur + timedelta(days=span))
        out.append((cur.isoformat(), ce.isoformat()))
        cur = ce + timedelta(days=1)
    return out


def fetch_garmin(client: GarminClient, days: int = 42) -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
    end_d = datetime.now(CN_TZ).date()
    start_d = end_d - timedelta(days=days - 1)
    start_s = start_d.isoformat()
    chunks = _chunks(start_d, end_d, 27)
    by_date: dict[str, dict[str, Any]] = {}

    def day(d: str) -> dict[str, Any]:
        return by_date.setdefault(d, {"calendar_date": d})

    for cs, ce in chunks:
        res = client.get_json("/usersummary-service/v2/dailysummaries", {"startDate": cs, "endDate": ce})
        items = res.get("data", []) if isinstance(res, dict) else (res if isinstance(res, list) else [])
        for it in items:
            if not isinstance(it, dict):
                continue
            d = _extract_date(it)
            if not d:
                continue
            hr = it.get("heartRate") if isinstance(it.get("heartRate"), dict) else {}
            st = it.get("stress") if isinstance(it.get("stress"), dict) else {}
            bb = it.get("bodyBattery") if isinstance(it.get("bodyBattery"), dict) else {}
            rp = it.get("respiration") if isinstance(it.get("respiration"), dict) else {}
            rec = {
                "rhr": _num(hr, "restingValue", "restingHeartRate") or _num(it, "restingHeartRate"),
                "stress_avg": _num(st, "avgLevel", "overallStressLevel") or _num(it, "averageStressLevel"),
                "body_battery_high": _num(bb, "maxValue") or _num(it, "bodyBatteryHighestValue"),
                "body_battery_low": _num(bb, "minValue") or _num(it, "bodyBatteryLowestValue"),
                "respiration_avg": _num(rp, "avgValue") or _num(it, "averageRespirationValue"),
            }
            rec = {k: v for k, v in rec.items() if v is not None}
            if rec:
                day(d).update(rec)

    for cs, ce in chunks:
        res = client.get_json(f"/hrv-service/hrv/daily/{cs}/{ce}")
        items = res.get("hrvSummaries", []) if isinstance(res, dict) else (res if isinstance(res, list) else [])
        for it in items:
            if not isinstance(it, dict):
                continue
            d = _extract_date(it)
            if not d:
                continue
            base = it.get("baseline") if isinstance(it.get("baseline"), dict) else {}
            rec = {
                "hrv_avg": _num(it, "lastNightAvg", "lastNightAverage", "weeklyAvg"),
                "hrv_baseline_low": _num(base, "balancedLow", "lowBalanced"),
                "hrv_baseline_high": _num(base, "balancedUpper", "highBalanced"),
            }
            rec = {k: v for k, v in rec.items() if v is not None}
            if rec:
                day(d).update(rec)

    for cs, ce in chunks:
        res = client.get_json("/sleep-service/sleep/dailySleepSummariesByDate", {"startDate": cs, "endDate": ce})
        items = res if isinstance(res, list) else (res.get("sleepSummaries", []) if isinstance(res, dict) else [])
        for it in items:
            if not isinstance(it, dict):
                continue
            dto = it.get("dailySleepDTO") if isinstance(it.get("dailySleepDTO"), dict) else it
            d = _extract_date(dto) or _extract_date(it)
            if not d:
                continue
            scores = dto.get("sleepScores") if isinstance(dto.get("sleepScores"), dict) else {}
            overall = scores.get("overall") if isinstance(scores.get("overall"), dict) else {}
            rec = {
                "sleep_seconds": _num(dto, "sleepTimeSeconds", "combinedDuration"),
                "sleep_score": _num(overall, "value") or _num(dto, "overallSleepScore"),
                "respiration_sleep": _num(dto, "averageRespirationValue", "avgSleepRespirationValue"),
            }
            rec = {k: v for k, v in rec.items() if v is not None}
            if rec:
                day(d).update(rec)

    acts_raw = client.get_json("/activitylist-service/activities/search/activities", {"start": 0, "limit": 100})
    activities: list[dict[str, Any]] = []
    for act in acts_raw if isinstance(acts_raw, list) else []:
        if not isinstance(act, dict):
            continue
        start_local = _str(act, "startTimeLocal", "startTimeGMT") or ""
        d = start_local[:10]
        if len(d) != 10 or d < start_s:
            continue
        atype = act.get("activityType")
        type_key = atype.get("typeKey") if isinstance(atype, dict) else _str(act, "activityType")
        activities.append({
            "calendar_date": d,
            "name": _str(act, "activityName") or (type_key or "Workout"),
            "activity_type": type_key or "other",
            "duration_seconds": _num(act, "duration", "movingDuration", "elapsedDuration"),
            "distance_meters": _num(act, "distance"),
            "avg_hr": _num(act, "averageHR"),
            "max_hr": _num(act, "maxHR"),
            "avg_speed_mps": _num(act, "averageSpeed"),
            "aerobic_te": _num(act, "aerobicTrainingEffect"),
            "training_load": _num(act, "activityTrainingLoad", "trainingLoad"),
        })

    daily = [
        rec for _, rec in sorted(by_date.items())
        if any(rec.get(k) is not None for k in ("rhr", "hrv_avg", "sleep_seconds", "stress_avg", "body_battery_high"))
    ]
    activities.sort(key=lambda x: x["calendar_date"])
    return daily, activities


def _mean_sd(vals: list[float], min_sd: float) -> tuple[float | None, float | None]:
    clean = [float(v) for v in vals if v is not None and math.isfinite(v)]
    if len(clean) < 3:
        return (round(statistics.mean(clean), 2), None) if clean else (None, None)
    return round(statistics.mean(clean), 2), round(max(statistics.pstdev(clean), min_sd), 2)


def _z(val: float | None, mu: float | None, sd: float | None) -> float | None:
    if val is None or mu is None or sd is None or sd <= 0:
        return None
    return round((val - mu) / sd, 2)


def _trimp(act: dict[str, Any], rhr: float, max_hr: float) -> float:
    gl = act.get("training_load")
    if isinstance(gl, (int, float)) and gl > 0:
        return round(float(gl), 1)
    dur_min = float(act.get("duration_seconds") or 0) / 60.0
    if dur_min <= 0:
        return 0.0
    avg_hr = act.get("avg_hr")
    if isinstance(avg_hr, (int, float)) and avg_hr > rhr and max_hr > rhr + 20:
        hrr = max(0.05, min(1.05, (float(avg_hr) - rhr) / (max_hr - rhr)))
        return round(dur_min * hrr * 0.64 * math.exp(1.92 * hrr), 1)
    return round(dur_min * (0.4 + 0.35 * float(act.get("aerobic_te") or 1.5)), 1)


def _ef(act: dict[str, Any]) -> float | None:
    if "run" not in str(act.get("activity_type") or "").lower():
        return None
    avg_hr = act.get("avg_hr")
    speed = act.get("avg_speed_mps")
    dur = act.get("duration_seconds") or 0
    dist = act.get("distance_meters") or 0
    if (not speed or speed <= 0) and dist > 0 and dur > 0:
        speed = dist / dur
    if not avg_hr or avg_hr < 90 or not speed or speed <= 0.8 or dur < 600:
        return None
    return round((float(speed) * 60.0) / float(avg_hr), 3)


def _pace(speed_mps: float | None) -> str | None:
    if not speed_mps or speed_mps <= 0.1:
        return None
    sec_km = 1000.0 / float(speed_mps)
    m, s = int(sec_km // 60), int(round(sec_km % 60))
    if s == 60:
        m += 1
        s = 0
    return f"{m}:{s:02d}/km"


def _human_brief(
    *,
    hrv: float | None,
    hrv_z: float | None,
    rhr: float | None,
    rhr_delta: float | None,
    resp: float | None,
    resp_delta: float | None,
    resp_z: float | None,
    sleep_h: float | None,
    sleep_score: float | None,
    sleep_debt_3d: float,
    stress: float | None,
    stress_z: float | None,
    bb_high: float | None,
    acwr: float | None,
    daily_load: float,
    days_since_workout: int | None,
) -> dict[str, Any]:
    immune_combo = (
        hrv_z is not None and hrv_z <= -1.0
        and rhr_delta is not None and rhr_delta >= 3.0
        and resp_delta is not None and resp_delta >= 0.8
    )
    cardio_bad = (hrv_z is not None and hrv_z <= -1.3) or (rhr_delta is not None and rhr_delta >= 4.0)
    cardio_warn = (hrv_z is not None and hrv_z <= -0.6) or (rhr_delta is not None and rhr_delta >= 2.0)
    cardio_great = ((hrv_z is not None and hrv_z >= 0.4) or (rhr_delta is not None and rhr_delta <= -1.5)) and not cardio_warn
    resp_bad = (resp_delta is not None and resp_delta >= 1.2) or (resp_z is not None and resp_z >= 1.8)
    resp_warn = resp_delta is not None and resp_delta >= 0.7
    sleep_short = sleep_h is not None and sleep_h < 6.2
    sleep_mild = (sleep_h is not None and sleep_h < 6.9) or (sleep_score is not None and sleep_score < 65) or sleep_debt_3d >= 2.2
    stress_high = (stress is not None and stress >= 40) or (stress_z is not None and stress_z >= 1.4)
    energy_low = bb_high is not None and bb_high < 55
    load_spike = acwr is not None and acwr > 1.45
    load_heavy = acwr is not None and acwr > 1.3

    actions: list[dict[str, str]] = []
    if immune_combo or resp_bad:
        actions.append({
            "tag": "注意休息",
            "level": "bad",
            "text": "心率、HRV 或呼吸出现同步波动，像是在感冒前兆或重度疲劳边缘，今天别硬练，多喝水、早睡并留意体温。",
        })
    if sleep_short:
        actions.append({
            "tag": "建议补觉",
            "level": "warn",
            "text": f"昨晚只睡了 {sleep_h:.1f} 小时，明显缺觉。白天有空小睡 20–30 分钟，今晚尽量早点睡把精力补回来。",
        })
    elif sleep_mild:
        txt = (
            f"最近 3 天累计少睡了约 {sleep_debt_3d:.1f} 小时，今晚提前半小时上床，睡前少看手机。"
            if sleep_debt_3d >= 2.2
            else (f"昨晚睡了 {sleep_h:.1f} 小时，睡眠质量偏浅，今晚尽量早睡一点提高深睡恢复。" if sleep_h is not None else "近期睡眠修复不够充分，今晚提前安排休息。")
        )
        actions.append({"tag": "早点休息", "level": "warn", "text": txt})

    if stress_high or energy_low:
        if stress_high and energy_low:
            txt = "今天压力偏大且身体电量没充够，下班后别再高强度用脑，散步、洗个热水澡或早点放空。"
        elif stress_high:
            txt = "全天精神紧绷、压力偏高，抽 15–20 分钟离开屏幕走走、深呼吸或听音乐，把神经松下来。"
        else:
            txt = "醒来精力储备偏低，今天把事情排松一点，避免透支。"
        actions.append({"tag": "释放压力", "level": "warn", "text": txt})

    if immune_combo or resp_bad or load_spike or (cardio_bad and (sleep_short or energy_low)):
        actions.append({"tag": "暂缓运动", "level": "bad", "text": "身体还没缓过来，今天彻底休息或只做温和拉伸，养好状态再跑更划算。"})
    elif cardio_bad or load_heavy:
        actions.append({"tag": "以轻松为主", "level": "warn", "text": "身体带着一点残余疲劳，如果出门活动，控制在轻松慢走或 20–30 分钟极慢跑，不要追配速。"})
    elif sleep_short or stress_high:
        gap = f"已经 {days_since_workout} 天没运动了，" if (days_since_workout is not None and days_since_workout >= 5) else ""
        actions.append({"tag": "适合轻松慢跑", "level": "steady", "text": f"心肺底子恢复得不错，{gap}如果白天不犯困，出门慢跑 25–35 分钟反而有助于解压助眠；若犯困就优先补觉。"})
    else:
        if days_since_workout is not None and days_since_workout >= 5:
            actions.append({"tag": "适合去跑步", "level": "good", "text": f"各项恢复状态都很好，而且已经休了 {days_since_workout} 天，今天很适合出门慢跑 30–50 分钟把运动节奏找回来。"})
        elif daily_load > 0:
            actions.append({"tag": "做好课后恢复", "level": "good", "text": "今天已经完成运动，记得补水、拉伸并按时吃好晚饭，明天状态会更稳。"})
        else:
            actions.append({"tag": "适合跑步训练", "level": "good", "text": "身体恢复充分、精力在线，今天可以按计划出门跑步，状态好也可以适当加点节奏强度。"})

    if immune_combo or resp_bad or (cardio_bad and sleep_short):
        tone, headline, short_label = "bad", "身体偏疲劳，今天建议先休息", "宜休息"
    elif sleep_short and not cardio_bad and not stress_high:
        tone, headline, short_label = "warn", "心肺恢复不错，但昨晚明显缺觉，优先补觉", "宜补觉"
    elif stress_high or energy_low:
        tone, headline, short_label = "warn", "今天压力或消耗偏大，先放缓节奏减压", "宜减压"
    elif sleep_mild or cardio_warn or load_heavy:
        tone, headline, short_label = "steady", "状态整体平稳，适合轻松活动，今晚早睡", "可慢跑"
    else:
        tone, headline, short_label = "good", "身体状态很好，适合出门跑步", "适合运动"

    sleep_state, sleep_lvl = (
        ("暂无记录", "muted") if sleep_h is None else (
            (f"明显不足（{sleep_h:.1f} 小时）", "bad") if sleep_short else (
                (f"偏少或偏浅（{sleep_h:.1f} 小时）", "warn") if sleep_mild else (f"充足（{sleep_h:.1f} 小时）", "good")
            )
        )
    )
    cardio_state, cardio_lvl = (
        ("暂无记录", "muted") if (rhr is None and hrv is None) else (
            ("偏疲劳，恢复不足", "bad") if cardio_bad else (
                ("略有疲劳", "warn") if cardio_warn else (("恢复很好", "good") if cardio_great else ("平稳正常", "good"))
            )
        )
    )
    stress_state, stress_lvl = (
        ("暂无记录", "muted") if (stress is None and bb_high is None) else (
            ("压力大 · 精力偏低", "bad") if (stress_high and energy_low) else (
                ("压力偏大，需要放松", "warn") if stress_high else (
                    ("精力储备偏低", "warn") if energy_low else ("较放松 · 精力充足", "good")
                )
            )
        )
    )
    resp_state, resp_lvl = (
        ("暂无记录", "muted") if resp is None else (
            ("明显偏快，留意感冒或疲劳", "bad") if resp_bad else (("略偏快", "warn") if resp_warn else ("平稳正常", "good"))
        )
    )
    move_state, move_lvl = (
        ("今日已运动", "good") if daily_load > 0 else (
            ("近期负荷过猛，宜减量", "bad") if load_spike else (
                (f"已休 {days_since_workout} 天，可重新开跑", "steady") if (days_since_workout is not None and days_since_workout >= 5) else (
                    (f"距上次运动 {days_since_workout} 天", "good") if days_since_workout is not None else ("近期无运动记录", "muted")
                )
            )
        )
    )

    return {
        "tone": tone,
        "headline": headline,
        "short_label": short_label,
        "actions": actions,
        "states": [
            {"label": "睡眠", "value": sleep_state, "level": sleep_lvl},
            {"label": "心肺恢复", "value": cardio_state, "level": cardio_lvl},
            {"label": "压力与精力", "value": stress_state, "level": stress_lvl},
            {"label": "呼吸状态", "value": resp_state, "level": resp_lvl},
            {"label": "运动节奏", "value": move_state, "level": move_lvl},
        ],
    }


def build_payload(daily_rows: list[dict[str, Any]], activities: list[dict[str, Any]]) -> dict[str, Any]:
    if not daily_rows:
        return {"has_data": False, "last_sync": datetime.now(CN_TZ).strftime("%Y-%m-%d %H:%M:%S")}

    by_date = {r["calendar_date"]: r for r in daily_rows}
    all_dates = sorted(by_date.keys())
    start_d, end_d = date.fromisoformat(all_dates[0]), date.fromisoformat(all_dates[-1])
    eff_max_hr = max([float(a["max_hr"]) for a in activities if isinstance(a.get("max_hr"), (int, float))] + [190.0])
    rhr_vals = [float(r["rhr"]) for r in daily_rows if isinstance(r.get("rhr"), (int, float))]
    default_rhr = statistics.median(rhr_vals) if rhr_vals else 55.0

    acts_by_date: dict[str, list[dict[str, Any]]] = {}
    enriched_acts: list[dict[str, Any]] = []
    for a in activities:
        d = a["calendar_date"]
        load = _trimp(a, float(by_date.get(d, {}).get("rhr") or default_rhr), eff_max_hr)
        ef = _ef(a)
        item = {
            "calendar_date": d,
            "name": a["name"],
            "activity_type": a["activity_type"],
            "distance_km": round(float(a.get("distance_meters") or 0) / 1000.0, 2),
            "duration_min": round(float(a.get("duration_seconds") or 0) / 60.0, 1),
            "pace_str": _pace(a.get("avg_speed_mps")) if "run" in str(a.get("activity_type") or "").lower() else None,
            "avg_hr": a.get("avg_hr"),
            "computed_load": load,
            "ef_m_per_beat": ef,
        }
        acts_by_date.setdefault(d, []).append(item)
        enriched_acts.append(item)

    alpha_atl = 1.0 - math.exp(-1.0 / 7.0)
    alpha_ctl = 1.0 - math.exp(-1.0 / 28.0)
    first_loads = [sum(x["computed_load"] for x in acts_by_date.get((start_d + timedelta(days=o)).isoformat(), [])) for o in range(min(7, (end_d - start_d).days + 1))]
    seed_load = statistics.mean(first_loads) if first_loads else 0.0
    atl, ctl = seed_load, max(seed_load, 1.0)

    hist_rhr: list[float] = []
    hist_hrv: list[float] = []
    hist_resp: list[float] = []
    hist_sleep: list[float] = []
    hist_stress: list[float] = []
    last_workout: date | None = None
    series: list[dict[str, Any]] = []

    cur = start_d
    while cur <= end_d:
        d_s = cur.isoformat()
        raw = by_date.get(d_s)
        day_acts = acts_by_date.get(d_s, [])
        daily_load = round(sum(x["computed_load"] for x in day_acts), 1)
        days_since = (cur - last_workout).days if last_workout is not None else None
        if day_acts:
            last_workout = cur

        atl = atl + alpha_atl * (daily_load - atl)
        ctl = ctl + alpha_ctl * (daily_load - ctl)
        acwr = round(atl / ctl, 2) if ctl >= 8.0 else None

        rhr = raw.get("rhr") if raw else None
        hrv = raw.get("hrv_avg") if raw else None
        resp = (raw.get("respiration_sleep") if raw.get("respiration_sleep") is not None else raw.get("respiration_avg")) if raw else None
        sleep_h = round(float(raw["sleep_seconds"]) / 3600.0, 2) if (raw and raw.get("sleep_seconds")) else None
        sleep_score = raw.get("sleep_score") if raw else None
        stress = raw.get("stress_avg") if raw else None
        bb_high = raw.get("body_battery_high") if raw else None
        bb_low = raw.get("body_battery_low") if raw else None

        rhr_mu, rhr_sd = _mean_sd(hist_rhr[-28:], 1.2)
        hrv_mu, hrv_sd = _mean_sd(hist_hrv[-28:], 3.0)
        if (hrv_mu is None or hrv_sd is None) and raw and raw.get("hrv_baseline_low") and raw.get("hrv_baseline_high"):
            lo, hi = float(raw["hrv_baseline_low"]), float(raw["hrv_baseline_high"])
            if hi > lo:
                hrv_mu, hrv_sd = round((lo + hi) / 2.0, 2), round(max((hi - lo) / 2.0, 3.0), 2)
        resp_mu, resp_sd = _mean_sd(hist_resp[-28:], 0.35)
        stress_mu, stress_sd = _mean_sd(hist_stress[-28:], 4.0)

        rhr_delta = round(rhr - rhr_mu, 1) if (rhr is not None and rhr_mu is not None) else None
        resp_delta = round(resp - resp_mu, 2) if (resp is not None and resp_mu is not None) else None
        recent_sl = [s for s in (hist_sleep[-2:] + ([sleep_h] if sleep_h is not None else [])) if s is not None]
        sleep_debt_3d = round(sum(max(0.0, 7.5 - s) for s in recent_sl), 2)

        hb = _human_brief(
            hrv=hrv, hrv_z=_z(hrv, hrv_mu, hrv_sd),
            rhr=rhr, rhr_delta=rhr_delta,
            resp=resp, resp_delta=resp_delta, resp_z=_z(resp, resp_mu, resp_sd),
            sleep_h=sleep_h, sleep_score=sleep_score, sleep_debt_3d=sleep_debt_3d,
            stress=stress, stress_z=_z(stress, stress_mu, stress_sd),
            bb_high=bb_high, acwr=acwr, daily_load=daily_load, days_since_workout=days_since,
        )

        series.append({
            "date": d_s,
            "has_metrics": raw is not None,
            "rhr": rhr,
            "hrv": hrv,
            "hrv_band_low": round(hrv_mu - hrv_sd, 1) if (hrv_mu is not None and hrv_sd is not None) else (raw.get("hrv_baseline_low") if raw else None),
            "hrv_band_high": round(hrv_mu + hrv_sd, 1) if (hrv_mu is not None and hrv_sd is not None) else (raw.get("hrv_baseline_high") if raw else None),
            "respiration": resp,
            "sleep_hours": sleep_h,
            "stress": stress,
            "body_battery_high": bb_high,
            "body_battery_low": bb_low,
            "daily_load": daily_load,
            "atl": round(atl, 1),
            "ctl": round(ctl, 1),
            "human_brief": hb,
        })

        if rhr is not None:
            hist_rhr.append(float(rhr))
        if hrv is not None:
            hist_hrv.append(float(hrv))
        if resp is not None:
            hist_resp.append(float(resp))
        if sleep_h is not None:
            hist_sleep.append(float(sleep_h))
        if stress is not None:
            hist_stress.append(float(stress))
        cur += timedelta(days=1)

    ef_points = [
        {"date": a["calendar_date"], "ef": a["ef_m_per_beat"]}
        for a in enriched_acts
        if a.get("ef_m_per_beat") is not None
    ][-20:]
    ef_interp = "看运动量积累与心肺效率变化"
    if len(ef_points) >= 4:
        mid = len(ef_points) // 2
        early = statistics.mean(p["ef"] for p in ef_points[:mid])
        recent = statistics.mean(p["ef"] for p in ef_points[mid:])
        if early > 0:
            pct = (recent - early) / early * 100.0
            if pct >= 2.0:
                ef_interp = f"近期跑步效率提升 +{pct:.1f}%，相同心率下跑得更快"
            elif pct <= -2.0:
                ef_interp = f"近期跑步效率略降 {pct:.1f}%，可能受疲劳或温度影响"
            else:
                ef_interp = f"跑步效率保持稳定（{recent:.3f} 米/心跳）"
    elif ef_points:
        ef_interp = f"最近一次跑步效率 {ef_points[-1]['ef']:.3f} 米/心跳"

    return {
        "has_data": True,
        "last_sync": datetime.now(CN_TZ).strftime("%Y-%m-%d %H:%M:%S"),
        "ef_interpretation": ef_interp,
        "ef_points": ef_points,
        "series": series,
        "recent_activities": list(reversed(enriched_acts[-25:])),
    }


def main() -> None:
    parser = argparse.ArgumentParser(description="Sync Garmin Personal API into static blog JSON")
    parser.add_argument("--out", default="source/garmin/data.json", help="Output JSON path")
    parser.add_argument("--days", type=int, default=42, help="Number of days to sync")
    args = parser.parse_args()

    out_path = Path(args.out)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    api_key, base_url = load_api_key()

    if not api_key:
        if out_path.exists():
            print("No GARMIN_PERSONAL_API_KEY found; keeping existing data.json.", file=sys.stderr)
            return
        placeholder = {
            "has_data": False,
            "last_sync": "",
            "message": "尚未配置 GARMIN_PERSONAL_API_KEY，请在 GitHub Repository Secrets 中添加后触发工作流。",
        }
        out_path.write_text(json.dumps(placeholder, ensure_ascii=False, indent=2), encoding="utf-8")
        print(f"Wrote empty placeholder to {out_path}", file=sys.stderr)
        return

    client = GarminClient(api_key=api_key, base_url=base_url)
    daily, activities = fetch_garmin(client, days=args.days)
    payload = build_payload(daily, activities)
    out_path.write_text(json.dumps(payload, ensure_ascii=False), encoding="utf-8")
    print(f"Synced {len(daily)} days and {len(activities)} activities -> {out_path}")


if __name__ == "__main__":
    main()
