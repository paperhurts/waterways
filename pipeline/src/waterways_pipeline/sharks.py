"""Great white sharks for the ocean page: Fisheries and Oceans Canada's satellite tag tracks.

Each tag records light and water temperature, and DFO's model (Wildlife Computers' GPE3)
turns those into positions through the day. The page wants one a day: the median of that
UTC day's positions, kept only on days the tag recorded something, since the model fills
in the rest. A leg that would cross land is bent around it through made-up points.

Rebuilds only the white sharks in animals.json; the other animals were made by hand.
"""

from __future__ import annotations

import csv
import heapq
import io
import json
import math
import re
import zipfile
from datetime import date, datetime
from pathlib import Path
from statistics import median

import numpy as np
import shapely

from .config import CACHE
from .fetch import download

URL = "https://api-proxy.edh-cde.dfo-mpo.gc.ca/catalogue/records/d6944567-65f1-429d-8055-1102354967aa/attachments/CSVMapsWhiteShark.zip"
#: The files hold 31 sharks in October 2026, and DFO adds more; fewer means something broke.
MIN_SHARKS = 31
#: The page lines each track up with one calendar year.
MAX_DAYS = 364
#: The scientists' names, by PTT: the files also use streamer colors ("White Red"), two of them twice.
NICKS = {
    "148994": "Dustin", "148977": "Gaston", "174056": "Lucas", "262257": "Ayden", "241480": "Claudine", "205666": "Eve", "241481": "Biock",
}
#: The scientists' own tag number, where a file gives one ("23P2361", "09A0465").
TAG = re.compile(r"\d\d[AP]\d{4}")
#: Miles a day: any farther from the day before is the tag misjudging the light, not swimming.
TOP_SPEED = 130
#: Daily positions wobble by more than a shark swims, which would count as miles. So the
#: count follows an average of the fixes on either side, this many and at most this many days off.
STEADY = 4
STEADY_DAYS = 12
#: Degrees between the cells of the grid that paths around land are found on.
CELL = 0.05

Point = tuple[float, float]


def read(name: str, text: str) -> tuple[str, str, list[tuple[datetime, bool, float, float]]]:
    """A file's PTT, the shark's id, and its rows: when, whether the tag recorded anything, lon, lat."""
    rows = [r for r in csv.reader(io.StringIO(text.lstrip("\ufeff")))][1:]
    ptt = next((r[1] for r in rows if r[1]), "") or re.findall(r"\d{5,6}", name)[-1]
    tag = TAG.search(rows[0][0])
    out = [(datetime.strptime(r[2], "%d-%b-%Y %H:%M:%S"), not r[3].startswith("None"), float(r[-1]), float(r[-2])) for r in rows if r]
    return ptt, tag.group() if tag else ptt, sorted(out)


def daily(rows: list[tuple[datetime, bool, float, float]]) -> tuple[date, dict[int, Point]]:
    """The first day, and a position for each day the tag recorded something."""
    first = rows[0][0].date()
    days: dict[int, list] = {}
    for r in rows:
        days.setdefault((r[0].date() - first).days, []).append(r)
    return first, {
        d: (round(median(r[2] for r in rs), 3), round(median(r[3] for r in rs), 3))
        for d, rs in sorted(days.items()) if d <= MAX_DAYS and any(r[1] for r in rs)
    }


class Sea:
    """Finds the way by water between two spots, on a grid of the page's own land."""

    def __init__(self, rings: list[list[int]]):
        land = []
        for ring in rings:
            pts = np.cumsum(np.array(ring).reshape(-1, 2), axis=0) / 1e4
            if len(pts) > 3:
                land.append(shapely.make_valid(shapely.Polygon(pts)))
        land_all = shapely.union_all(land)
        self.w, self.s, e, n = land_all.bounds
        self.cols, self.rows = int((e - self.w) / CELL) + 1, int((n - self.s) / CELL) + 1
        shapely.prepare(land_all)
        lon, lat = np.meshgrid(self.w + CELL * np.arange(self.cols), self.s + CELL * np.arange(self.rows))
        self.land = shapely.contains_xy(land_all, lon, lat)

    def cell(self, p: Point) -> tuple[int, int]:
        return round((p[0] - self.w) / CELL), round((p[1] - self.s) / CELL)

    def spot(self, c: tuple[int, int]) -> Point:
        return round(self.w + c[0] * CELL, 3), round(self.s + c[1] * CELL, 3)

    def dry(self, c: tuple[int, int]) -> bool:
        """On land. Past the edge of the page's map counts as sea."""
        return 0 <= c[0] < self.cols and 0 <= c[1] < self.rows and bool(self.land[c[1], c[0]])

    def clear(self, a: Point, b: Point) -> bool:
        """Whether the straight way between two spots stays off land, apart from the cells they sit in."""
        ends = {self.cell(a), self.cell(b)}
        n = max(1, math.ceil(math.hypot(b[0] - a[0], b[1] - a[1]) / (CELL / 3)))
        for i in range(n + 1):
            c = self.cell((a[0] + (b[0] - a[0]) * i / n, a[1] + (b[1] - a[1]) * i / n))
            if c not in ends and self.dry(c):
                return False
        return True

    def afloat(self, p: Point) -> tuple[int, int]:
        """The nearest cell of water."""
        c = self.cell(p)
        for r in range(40):
            ring = [(c[0] + i, c[1] + j) for i in range(-r, r + 1) for j in range(-r, r + 1) if max(abs(i), abs(j)) == r]
            wet = [q for q in ring if not self.dry(q)]
            if wet:
                return min(wet, key=lambda q: math.dist(q, c))
        return c

    def way(self, a: Point, b: Point) -> list[Point]:
        """The bends in the shortest way by water from a to b: none if it's clear, or if there's no way."""
        if self.clear(a, b):
            return []
        start, goal = self.afloat(a), self.afloat(b)
        kx = math.cos(math.radians((a[1] + b[1]) / 2))
        cost = lambda p, q: math.hypot((p[0] - q[0]) * kx, p[1] - q[1])
        heap, best, back = [(cost(start, goal), start)], {start: 0.0}, {}
        while heap:
            _, c = heapq.heappop(heap)
            if c == goal:
                break
            if len(best) > 400_000:
                return []
            for i, j in ((1, 0), (-1, 0), (0, 1), (0, -1), (1, 1), (1, -1), (-1, 1), (-1, -1)):
                q = (c[0] + i, c[1] + j)
                # Not between two cells of land that touch at a corner.
                if self.dry(q) or (i and j and (self.dry((c[0] + i, c[1])) or self.dry((c[0], c[1] + j)))):
                    continue
                g = best[c] + cost(c, q)
                if g < best.get(q, math.inf):
                    best[q], back[q] = g, c
                    heapq.heappush(heap, (g + cost(q, goal), q))
        else:
            return []
        cells = [goal]
        while cells[-1] != start:
            cells.append(back[cells[-1]])
        path = [a, *(self.spot(c) for c in reversed(cells)), b]
        # Pull the string tight: skip to the farthest spot in plain sight.
        out, i = [], 0
        while i < len(path) - 1:
            i = next((j for j in range(len(path) - 1, i + 1, -1) if self.clear(path[i], path[j])), i + 1)
            if i < len(path) - 1:
                out.append(path[i])
        return out


def miles(a: Point, b: Point) -> float:
    """As the page measures a track (src/ocean/animals.ts)."""
    return math.hypot((b[0] - a[0]) * 69.17 * math.cos(math.radians(b[1])), (b[1] - a[1]) * 69)


def possible(spots: dict[int, Point]) -> dict[int, Point]:
    """Without the days that are too far from the last one kept."""
    out: dict[int, Point] = {}
    last = None
    for d, p in spots.items():
        if last is None or miles(out[last], p) <= TOP_SPEED * (d - last):
            out[d] = p
            last = d
    return out


def steadied(spots: dict[int, Point]) -> list[Point]:
    days = list(spots)
    out = []
    for i, d in enumerate(days):
        near = [spots[q] for q in days[max(0, i - STEADY) : i + STEADY + 1] if abs(q - d) <= STEADY_DAYS]
        out.append((sum(p[0] for p in near) / len(near), sum(p[1] for p in near) / len(near)))
    return out


def track(ptt: str, tag: str, rows: list, sea: Sea) -> dict:
    first, spots = daily(rows)
    spots = possible(spots)
    days = list(spots)
    steady = steadied(spots)
    path: list[float] = [days[0], *spots[days[0]], 1]
    far = 0.0
    for i, (d0, d1) in enumerate(zip(days, days[1:])):
        a, b = spots[d0], spots[d1]
        stops = [a, *sea.way(a, b), b]
        legs = [miles(p, q) for p, q in zip(stops, stops[1:])]
        so_far = 0.0
        for leg, p in zip(legs, stops[1:-1]):
            so_far += leg
            path += [round(d0 + (d1 - d0) * so_far / (sum(legs) or 1), 2), *p, 0]
        path += [d1, *b, 1]
        # The steadied leg, as much longer as the way around land made this one.
        far += miles(steady[i], steady[i + 1]) * (sum(legs) / miles(a, b) if len(legs) > 1 and miles(a, b) else 1)
    lon, lat = path[1::4], path[2::4]
    return {
        "kind": "white", "id": tag, **({"nick": NICKS[ptt]} if ptt in NICKS else {}), "how": "light", "src": "dfo",
        "start": first.isoformat(), "days": days[-1], "fixes": len(days), "gap": max(b - a for a, b in zip(days, days[1:])), "miles": round(far),
        "path": path, "n": round(max(lat), 1), "s": round(min(lat), 1), "w": round(min(lon), 1), "e": round(max(lon), 1),
    }


def build(ocean: Path, refresh: bool = False) -> dict:
    """animals.json with its white sharks redone, longest track first."""
    path = CACHE / "white-sharks.zip"
    if refresh or not path.exists():
        download(URL, path)
    sea = Sea(json.loads((ocean / "coast.json").read_text(encoding="utf-8"))["land"])
    with zipfile.ZipFile(path) as z:
        files = {Path(n).stem: z.read(n).decode("utf-8") for n in sorted(z.namelist()) if n.endswith(".csv")}
    whites = [track(*read(name, text), sea) for name, text in files.items()]
    if len(whites) < MIN_SHARKS:
        raise ValueError(f"only {len(whites)} white sharks")
    others = [a for a in json.loads((ocean / "animals.json").read_text(encoding="utf-8"))["animals"] if a["src"] != "dfo"]
    return {"animals": [*sorted(whites, key=lambda a: (-a["days"], a["id"])), *others]}
