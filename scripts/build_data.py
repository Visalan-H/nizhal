"""Turn the ChennaiGTFS feed into data/stops.json and data/routes.json.

Usage: python3 scripts/build_data.py <unzipped feed folder>

stops.json   [name, lat, lon]
routes.json  [number, stop indexes, minutes from first stop, needs_reverse]
needs_reverse is 1 when the feed has no trip in the opposite direction.
"""
import csv
import json
import math
import sys
from collections import defaultdict
from pathlib import Path
from statistics import median

FEED = Path(sys.argv[1])
OUT = Path(__file__).resolve().parent.parent / "data"
MTC = "69"


def rows(name):
    with open(FEED / name, encoding="utf-8-sig", newline="") as f:
        yield from csv.DictReader(f)


def minutes(clock):
    h, m, s = map(int, clock.split(":"))
    return h * 60 + m + s / 60


def km(a, b):
    return math.hypot((b[1] - a[1]) * 111.0, (b[2] - a[2]) * 108.3)


def drop_misplaced(stops, times, where):
    """Remove stops that force a long detour: their map position is wrong."""
    i = 1
    while i < len(stops) - 1:
        a, b, c = (where[s] for s in stops[i - 1 : i + 2])
        there, back = km(a, b), km(b, c)
        if there > 1.5 and back > 1.5 and km(a, c) < 0.5 * (there + back):
            del stops[i], times[i]
        else:
            i += 1


where = {s["stop_id"]: (s["stop_name"].strip(), float(s["stop_lat"]), float(s["stop_lon"])) for s in rows("stops.txt")}
number = {r["route_id"]: " ".join(r["route_short_name"].upper().split()) for r in rows("routes.txt") if r["agency_id"] == MTC}
trip_route = {t["trip_id"]: t["route_id"] for t in rows("trips.txt") if t["route_id"] in number}

trips = defaultdict(list)
for s in rows("stop_times.txt"):
    if s["trip_id"] in trip_route:
        trips[s["trip_id"]].append((int(s["stop_sequence"]), s["stop_id"], minutes(s["departure_time"])))

patterns = defaultdict(list)
for trip, calls in trips.items():
    calls.sort()
    start = calls[0][2]
    key = (number[trip_route[trip]], tuple(c[1] for c in calls))
    patterns[key].append([c[2] - start for c in calls])

routes = []
for (num, stop_ids), runs in patterns.items():
    stops = list(stop_ids)
    times = [round(median(t)) for t in zip(*runs)]
    before = len(stops)
    drop_misplaced(stops, times, where)
    if len(stops) > 1:
        routes.append((num, stops, times, before - len(stops)))

by_number = defaultdict(list)
for r in routes:
    by_number[r[0]].append(r[1])


def has_return(num, stops):
    first, last = where[stops[0]], where[stops[-1]]
    return any(km(where[o[0]], last) < 1.5 and km(where[o[-1]], first) < 1.5 for o in by_number[num])


used = sorted({s for r in routes for s in r[1]})
index = {s: i for i, s in enumerate(used)}
routes.sort(key=lambda r: (r[0], r[1]))


def dump(name, records):
    lines = ",\n".join(json.dumps(r, ensure_ascii=False, separators=(",", ":")) for r in records)
    (OUT / name).write_text(f"[\n{lines}\n]\n", encoding="utf-8")


dump("stops.json", [[where[s][0], round(where[s][1], 5), round(where[s][2], 5)] for s in used])
dump("routes.json", [[n, [index[s] for s in st], t, 0 if has_return(n, st) else 1] for n, st, t, _ in routes])
print(f"{len(routes)} routes, {len(by_number)} bus numbers, {len(used)} stops, {sum(r[3] for r in routes)} misplaced stops dropped")
print("without a return trip:", sum(not has_return(r[0], r[1]) for r in routes))
