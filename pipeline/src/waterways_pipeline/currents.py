"""Surface currents and the sea's height around Florida, from satellite altimetry: NOAA
AOML's near real time geostrophic currents and dynamic height, a 0.2° daily grid.

Altimeters measure how high the sea stands, and water flows around its hills and hollows,
so the currents are worked out from the height. That misses what wind and tide add, and the
grid has no values close to shore. AOML publishes each day a few days late, and the currents
later than the height, so the height is asked for on the currents' day.

The browser can't read NOAA's ERDDAP servers (no CORS), so each deploy refreshes
ocean/currents.json in the build. A server that's down or a grid that looks wrong raises,
and the deploy keeps the checked-in file.
"""

from __future__ import annotations

import base64
from datetime import UTC, datetime, timedelta

import numpy as np

from .fetch import get_json, log

#: AOML's own server first, then the West Coast node's copy of the same datasets.
SERVERS = ["https://cwcgom.aoml.noaa.gov/erddap/griddap", "https://coastwatch.pfeg.noaa.gov/erddap/griddap"]
#: Mexico to the Grand Banks: white sharks tagged off Canada swim down to Florida.
LAT0, LON0, STEP, ROWS, COLS = 16.9, -98.1, 0.2, 167, 216
#: Marks a cell with no value (land, or too near shore).
MISSING = -32768
#: Older than this, the feed has stalled.
MAX_AGE = timedelta(days=30)


def query(dataset: str, variables: list[str], when: str) -> str:
    """An ERDDAP griddap request for our box, on the grid's own points."""
    lat1, lon1 = LAT0 + (ROWS - 1) * STEP, LON0 + (COLS - 1) * STEP
    box = f"[({when})][({LAT0:.1f}):1:({lat1:.1f})][({LON0:.1f}):1:({lon1:.1f})]"
    return f"{dataset}.json?{','.join(v + box for v in variables)}"


def grid(body: dict, variable: str) -> tuple[str, np.ndarray]:
    """One variable of an ERDDAP table as (time, rows south to north), NaN where missing."""
    table = body["table"]
    t, la, lo, v = (table["columnNames"].index(n) for n in ("time", "latitude", "longitude", variable))
    out = np.full((ROWS, COLS), np.nan)
    for row in table["rows"]:
        r, c = round((row[la] - LAT0) / STEP), round((row[lo] - LON0) / STEP)
        if 0 <= r < ROWS and 0 <= c < COLS and row[v] is not None:
            out[r, c] = row[v]
    return table["rows"][0][t], out


def pack(a: np.ndarray) -> str:
    """Thousandths as base64 little-endian int16."""
    return base64.b64encode(np.where(np.isnan(a), MISSING, np.round(np.nan_to_num(a) * 1000)).astype("<i2").tobytes()).decode()


def check(time: str, u: np.ndarray, v: np.ndarray, h: np.ndarray, now: datetime) -> None:
    """Fail loudly on a stalled feed or a grid that can't be the sea around Florida."""
    age = now - datetime.fromisoformat(time)
    if age > MAX_AGE:
        raise ValueError(f"the newest currents are {age.days} days old")
    for name, a in (("u", u), ("v", v), ("height", h)):
        if (share := np.isfinite(a).mean()) < 0.4:
            raise ValueError(f"only {share:.0%} of the {name} grid has values")
    top = np.nanmax(np.hypot(u, v))
    # The Gulf Stream is always in the box, at 1.5 to 2.5 m/s.
    if not 0.8 < top < 4:
        raise ValueError(f"the fastest current is {top:.2f} m/s")


def fetch(server: str, now: datetime) -> dict:
    flow = get_json(f"{server}/{query('miamicurrents', ['u_current', 'v_current'], 'last')}", cache=False)
    time, u = grid(flow, "u_current")
    _, v = grid(flow, "v_current")
    height = get_json(f"{server}/{query('miamidynamicheight', ['sea_surface_height_above_geoid'], time)}", cache=False)
    _, h = grid(height, "sea_surface_height_above_geoid")
    check(time, u, v, h, now)
    return {
        "time": time, "lat0": LAT0, "lon0": LON0, "step": STEP, "rows": ROWS, "cols": COLS,
        "u": pack(u), "v": pack(v), "h": pack(h),
        "source": "NOAA AOML, near real time geostrophic currents and dynamic height",
    }


def build() -> dict:
    """ocean/currents.json, from the first server that answers with a good grid."""
    errors = []
    for server in SERVERS:
        try:
            return fetch(server, datetime.now(UTC))
        except Exception as err:  # noqa: BLE001
            log(f"currents: {server} failed ({err})")
            errors.append(err)
    raise RuntimeError("no currents from any server") from errors[-1]
