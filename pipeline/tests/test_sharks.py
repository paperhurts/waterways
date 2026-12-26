from datetime import datetime

from waterways_pipeline import sharks

HEAD = "\ufeffDeployID,PTT,Date,Type,a,b,c,d,e,f,g,h,Latitude,Longitude\n"
ISLAND = [[-650000, 450000, 20000, 0, 0, 20000, -20000, 0, 0, -20000]]


def test_read_takes_the_tag_number_or_the_ptt():
    row = ",06-Jul-2017 16:00:00,{},,,,,,,,,41.9,-69.875\n"
    ptt, tag, rows = sharks.read("WH_1", HEAD + "23P2361  Gaston Male,148977" + row.format("None / Aucun"))
    assert (ptt, tag, rows) == ("148977", "23P2361", [(datetime(2017, 7, 6, 16), False, -69.875, 41.9)])
    assert sharks.read("WH_205514_3_GPE3", HEAD + "," + row.format("SST"))[:2] == ("205514", "205514")


def test_daily_is_the_median_of_days_with_a_reading():
    at = lambda d, h: datetime(2024, 8, d, h)
    first, spots = sharks.daily([
        (at(1, 0), True, -60.0, 45.0), (at(1, 6), False, -61.0, 45.5), (at(1, 9), False, -65.0, 46.0),
        (at(2, 0), False, -62.0, 45.0), (at(3, 0), True, -63.0, 45.0),
    ])
    assert first.isoformat() == "2024-08-01"
    assert spots == {0: (-61.0, 45.5), 2: (-63.0, 45.0)}


def test_possible_drops_a_jump_but_not_what_follows():
    spots = {0: (-60.0, 45.0), 1: (-60.0, 48.0), 2: (-60.0, 46.0)}
    assert list(sharks.possible(spots)) == [0, 2]


def test_way_goes_around_land():
    sea = sharks.Sea(ISLAND)
    a, b = (-65.5, 46.0), (-62.5, 46.0)
    assert sea.way(a, (-65.5, 47.5)) == []
    bends = sea.way(a, b)
    assert bends
    stops = [a, *bends, b]
    assert all(sea.clear(p, q) for p, q in zip(stops, stops[1:]))
    # Around two corners is 240 miles at best.
    assert sum(sharks.miles(p, q) for p, q in zip(stops, stops[1:])) < 248
