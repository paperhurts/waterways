import base64
from datetime import UTC, datetime

import numpy as np
import pytest

from waterways_pipeline import currents as K

NOW = datetime(2026, 12, 26, tzinfo=UTC)
TIME = "2026-12-21T00:00:00Z"


def test_query_asks_for_both_variables_on_our_grid():
    q = K.query("miamicurrents", ["u_current", "v_current"], "last")
    box = "[(last)][(16.9):1:(50.1)][(-98.1):1:(-55.1)]"
    assert q == f"miamicurrents.json?u_current{box},v_current{box}"


def test_grid_places_rows_by_position_and_keeps_gaps():
    body = {"table": {"columnNames": ["time", "latitude", "longitude", "u_current"], "rows": [
        [TIME, 17.1, -97.9, 0.5],  # float32 positions don't land exactly on the grid
        [TIME, 16.899999, -98.1, None],
    ]}}
    time, a = K.grid(body, "u_current")
    assert time == TIME
    assert a[1, 1] == 0.5 and np.isnan(a[0, 0]) and np.isfinite(a).sum() == 1


def test_pack_is_thousandths_with_a_gap_marker():
    raw = np.frombuffer(base64.b64decode(K.pack(np.array([1.2344, -0.5, np.nan]))), "<i2")
    assert raw.tolist() == [1234, -500, K.MISSING]


def test_check_refuses_stale_empty_or_becalmed_grids():
    still, fast = np.zeros((K.ROWS, K.COLS)), np.full((K.ROWS, K.COLS), 1.5)
    K.check(TIME, fast, still, still, NOW)
    with pytest.raises(ValueError, match="days old"):
        K.check("2026-10-01T00:00:00Z", fast, still, still, NOW)
    with pytest.raises(ValueError, match="grid has values"):
        K.check(TIME, fast, still, np.full_like(still, np.nan), NOW)
    with pytest.raises(ValueError, match="fastest"):
        K.check(TIME, still, still, still, NOW)


def test_build_falls_back_to_the_second_server(monkeypatch):
    def fetch(server, _now):
        if server == K.SERVERS[0]:
            raise OSError("down")
        return {"time": TIME}
    monkeypatch.setattr(K, "fetch", fetch)
    assert K.build() == {"time": TIME}
