import json
from datetime import UTC, date, datetime

import pytest

from waterways_pipeline import tides


def test_pack_turns_times_into_steps_and_feet_into_hundredths():
    rows = [{"t": "2026-12-20 03:14", "v": "4.876", "type": "H"}, {"t": "2026-12-20 09:47", "v": "-0.213", "type": "L"}]
    start = datetime(2026, 12, 20, tzinfo=UTC)
    assert tides.pack(rows, start) == ([194, 393], [488, -21])
    with pytest.raises(ValueError, match="order"):
        tides.pack(rows[::-1], start)


def test_due_only_when_the_year_is_running_out(tmp_path):
    f = tmp_path / "tides.json"
    assert tides.due(f, date(2026, 12, 26))
    f.write_text(json.dumps({"to": "2027-12-20T00:00:00Z"}))
    assert not tides.due(f, date(2026, 12, 26))
    assert tides.due(f, date(2027, 10, 1))


def test_build_asks_for_a_year_of_every_station(monkeypatch):
    asked = []

    def get_json(_url, params, refresh=False):
        asked.append(params)
        return {"predictions": [{"t": f"2026-{1 + i // 744:02d}-{1 + i // 24 % 31:02d} {i % 24:02d}:00", "v": "1.0"} for i in range(700)]}

    monkeypatch.setattr(tides, "get_json", get_json)
    out = tides.build(today=date(2026, 1, 2))
    assert (out["from"], out["to"]) == ("2026-01-01T00:00:00Z", "2027-01-01T00:00:00Z")
    assert asked[0]["begin_date"] == "20260101" and asked[0]["end_date"] == "20261231"
    assert len(out["stations"]) == len(asked) == len(json.loads((tides.CONFIG / "tides.json").read_text())["stations"])
