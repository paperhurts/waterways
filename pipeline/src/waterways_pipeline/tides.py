"""NOAA CO-OPS high and low tide predictions for the ocean page, a year at a time.

Stations are in config/tides.json. `riv` marks the ones behind an inlet, whose tide comes
later and smaller than the beach's, so the page leaves them out of the shore's glow.
"""

from __future__ import annotations

import json
from datetime import UTC, date, datetime, timedelta
from pathlib import Path

from .config import CONFIG
from .fetch import get_json

API = "https://api.tidesandcurrents.noaa.gov/api/prod/datagetter"
#: CO-OPS gives at most a year of highs and lows per request.
SPAN = timedelta(days=365)
#: Fetch a new year once the file has less than this left.
SPARE = timedelta(days=90)


def due(path: Path, today: date) -> bool:
    """Whether the tide file is missing or running out."""
    if not path.exists():
        return True
    end = datetime.fromisoformat(json.loads(path.read_text(encoding="utf-8"))["to"]).date()
    return end - today < SPARE


def pack(predictions: list[dict], start: datetime) -> tuple[list[int], list[int]]:
    """Minutes since the tide before (the first: since the start), and heights in hundredths of a foot."""
    minutes = [round((datetime.fromisoformat(p["t"]).replace(tzinfo=UTC) - start).total_seconds() / 60) for p in predictions]
    if any(b <= a for a, b in zip(minutes, minutes[1:])):
        raise ValueError("tides out of order")
    return [b - a for a, b in zip([0, *minutes], minutes)], [round(float(p["v"]) * 100) for p in predictions]


def build(refresh: bool = False, today: date | None = None) -> dict:
    # Starts a day early: the page's chart reaches 12 hours back.
    first = (today or datetime.now(UTC).date()) - timedelta(days=1)
    start = datetime(first.year, first.month, first.day, tzinfo=UTC)
    stations = []
    for s in json.loads((CONFIG / "tides.json").read_text(encoding="utf-8"))["stations"]:
        body = get_json(API, {
            "product": "predictions", "application": "waterways", "station": s["id"], "datum": "MLLW", "units": "english",
            "time_zone": "gmt", "interval": "hilo", "format": "json",
            "begin_date": f"{first:%Y%m%d}", "end_date": f"{first + SPAN - timedelta(days=1):%Y%m%d}",
        }, refresh=refresh)
        # Two highs and two lows a day, or one of each on parts of the Gulf coast.
        if len(body.get("predictions", [])) < 600:
            raise ValueError(f"{s['id']} {s['name']}: {len(body.get('predictions', []))} tides in a year")
        t, h = pack(body["predictions"], start)
        stations.append({**s, "t": t, "h": h})
    iso = "%Y-%m-%dT%H:%M:%SZ"
    return {
        "from": start.strftime(iso), "to": (start + SPAN).strftime(iso), "units": "hundredths of a foot above mean lower low water",
        "stations": stations, "source": "NOAA CO-OPS high and low tide predictions",
    }
