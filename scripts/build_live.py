"""Matches trip labels in the live feed to directions in data/routes.json, and writes data/live.json.

Usage: python3 scripts/build_live.py <mtc.zip from maps.reclaim.city/gtfs>
Run it again after every rebuild of data/routes.json, because directions are stored by position.
"""
import csv
import io
import json
import sys
import zipfile
from collections import defaultdict
from math import hypot
from pathlib import Path

DATA = Path(__file__).resolve().parent.parent / "data"
NEAR = 300  # metres
ENOUGH = 0.7  # Share of a trip's stops that a direction must pass, in order.


def rows(feed, name):
    return csv.DictReader(io.TextIOWrapper(feed.open(name), "utf-8-sig"))


def label(trip):
    """'987-S-DOWN-88005' is one run of version '987-S-DOWN'."""
    return trip.rsplit("-", 1)[0]


def passed(trip, direction):
    """How many stops of the trip the direction passes, in the same order."""
    count = at = 0
    for x, y in trip:
        for i in range(at, len(direction)):
            if hypot(direction[i][0] - x, direction[i][1] - y) < NEAR:
                count, at = count + 1, i
                break
    return count


def flat(lat, lon):
    return float(lon) * 108450, float(lat) * 110600


directions = defaultdict(list)
stops = json.loads((DATA / "stops.json").read_text("utf-8"))
for number, _, indexes, *_ in json.loads((DATA / "routes.json").read_text("utf-8")):
    directions[number].append([flat(*stops[i][1:]) for i in indexes])

with zipfile.ZipFile(sys.argv[1]) as feed:
    number = {r["route_id"]: r["route_short_name"].strip().upper() for r in rows(feed, "routes.txt")}
    first = {}
    for t in rows(feed, "trips.txt"):
        first.setdefault((number[t["route_id"]], label(t["trip_id"])), t["trip_id"])
    places = {s["stop_id"]: flat(s["stop_lat"], s["stop_lon"]) for s in rows(feed, "stops.txt")}
    wanted, calls = set(first.values()), defaultdict(list)
    for s in rows(feed, "stop_times.txt"):
        if s["trip_id"] in wanted:
            calls[s["trip_id"]].append((int(s["stop_sequence"]), s["stop_id"]))

labels = {}
for (num, name), trip in sorted(first.items()):
    path = [places[stop] for _, stop in sorted(calls[trip])]
    scores = [passed(path, d) for d in directions.get(num, [])]
    if scores and max(scores) >= ENOUGH * len(path):
        # Prefer the direction that is no longer than it needs to be, then the busiest.
        best = min(range(len(scores)), key=lambda i: (-scores[i], len(directions[num][i]), i))
        labels.setdefault(num, {}).setdefault(best, []).append(name)

(DATA / "live.json").write_text(json.dumps(labels, separators=(",", ":")).replace('},"', '},\n"') + "\n", "utf-8")
print(f"{sum(len(n) for d in labels.values() for n in d.values())} of {len(first)} trip labels matched")
