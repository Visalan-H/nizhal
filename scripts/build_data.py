"""Turn the Chennai One MTC feed into the files in data/.

Usage: python3 scripts/build_data.py <folder with the feed's .txt files>   (needs numpy)

stops.json   [name, lat, lon]
routes.json  [number, trips a day, stop indexes, minutes from first stop], busiest first per number
legs.json    [from stop, to stop, bearing, metres, bearing, metres, ...] along the road
"""
import csv
import json
import sys
from collections import defaultdict
from pathlib import Path

import numpy as np

FEED = Path(sys.argv[1])
OUT = Path(__file__).resolve().parent.parent / "data"
SCALE = np.array([110600.0, 108450.0])  # metres per degree of latitude and longitude at Chennai


def rows(name):
    with open(FEED / name, encoding="utf-8-sig", newline="") as f:
        yield from csv.DictReader(f)


def minutes(clock):
    h, m, s = map(int, clock.split(":"))
    return h * 60 + m + s / 60


def dense(line, step=20.0):
    """Add points so that no gap is longer than `step` metres."""
    parts = [line[:1]]
    for a, b in zip(line, line[1:]):
        n = max(1, int(np.ceil(np.hypot(*(b - a)) / step)))
        parts.append(a + (b - a) * (np.arange(1, n + 1) / n)[:, None])
    return np.concatenate(parts)


def place_stops(points, line):
    """Best position of each stop on the line, keeping the stops in order."""
    cost = np.hypot(points[:, None, 0] - line[None, :, 0], points[:, None, 1] - line[None, :, 1])
    total = cost.copy()
    for i in range(1, len(points)):
        total[i] += np.minimum.accumulate(total[i - 1])
    at = [int(np.argmin(total[-1]))]
    for i in range(len(points) - 2, -1, -1):
        at.append(int(np.argmin(total[i][: at[-1] + 1])))
    at.reverse()
    return at, max(cost[i, j] for i, j in enumerate(at))


def simplify(line, tolerance=25.0):
    if len(line) < 3:
        return line
    a, b = line[0], line[-1]
    d = b - a
    size = np.hypot(*d)
    rel = line - a
    away = np.abs(rel[:, 0] * d[1] - rel[:, 1] * d[0]) / size if size > 1 else np.hypot(rel[:, 0], rel[:, 1])
    i = int(np.argmax(away))
    if away[i] <= tolerance:
        return np.array([a, b])
    return np.concatenate([simplify(line[: i + 1], tolerance)[:-1], simplify(line[i:], tolerance)])


def measure(line):
    step = np.diff(line, axis=0)
    size = np.hypot(step[:, 0], step[:, 1])
    angle = np.degrees(np.arctan2(step[:, 1], step[:, 0])) % 360
    return [int(round(v)) for a, m in zip(angle, size) if m >= 1 for v in (a % 360, m)]


stops = {s["stop_id"]: (s["stop_name"].strip(), float(s["stop_lat"]), float(s["stop_lon"])) for s in rows("stops.txt")}
where = {k: np.array(v[1:]) * SCALE for k, v in stops.items()}
number = {r["route_id"]: r["route_short_name"].strip().upper() for r in rows("routes.txt")}
trips = {t["trip_id"]: (number[t["route_id"]], t["shape_id"]) for t in rows("trips.txt")}

calls = defaultdict(list)
for s in rows("stop_times.txt"):
    calls[s["trip_id"]].append((int(s["stop_sequence"]), s["stop_id"], minutes(s["departure_time"])))
shapes = defaultdict(list)
for p in rows("shapes.txt"):
    shapes[p["shape_id"]].append((int(p["shape_pt_sequence"]), float(p["shape_pt_lat"]), float(p["shape_pt_lon"])))

patterns = defaultdict(lambda: {"runs": [], "shape": None})
for trip, c in calls.items():
    c.sort()
    # The feed sometimes lists one place twice in a row.
    c = [x for i, x in enumerate(c) if i == 0 or np.hypot(*(where[x[1]] - where[c[i - 1][1]])) >= 1]
    if len(c) < 2:
        continue
    num, shape = trips[trip]
    p = patterns[num, tuple(x[1] for x in c)]
    p["runs"].append([x[2] - c[0][2] for x in c])
    p["shape"] = shape

# Keep one version per pair of end stops, plus any other version that runs often.
ends = defaultdict(list)
for (num, ids), p in patterns.items():
    ends[num, stops[ids[0]][0], stops[ids[-1]][0]].append((len(p["runs"]), num, ids, p))
routes = []
for versions in ends.values():
    versions.sort(key=lambda v: -v[0])
    routes += [v for v in versions if v[0] >= 0.2 * versions[0][0]]
routes.sort(key=lambda r: (r[1], -r[0], r[2]))

legs, straight, far = {}, 0, 0
for _, _, ids, p in sorted(routes, key=lambda r: -r[0]):
    line = dense(np.array([x[1:] for x in sorted(shapes[p["shape"]])]) * SCALE)
    at, worst = place_stops(np.array([where[s] for s in ids]), line)
    far += worst > 150
    for a, b, i, j in zip(ids, ids[1:], at, at[1:]):
        if (a, b) in legs:
            continue
        direct = np.hypot(*(where[b] - where[a]))
        road = line[i : j + 1]
        length = np.hypot(*np.diff(road, axis=0).T).sum() if j > i else 0
        if not 0.7 * direct - 100 <= length <= 3 * direct + 500 or length < 1:
            road = np.array([where[a], where[b]])
            straight += 1
        legs[a, b] = measure(simplify(road))

used = sorted({s for r in routes for s in r[2]})
index = {s: i for i, s in enumerate(used)}


def dump(name, records):
    lines = ",\n".join(json.dumps(r, ensure_ascii=False, separators=(",", ":")) for r in records)
    (OUT / name).write_text(f"[\n{lines}\n]\n", encoding="utf-8")


dump("stops.json", [[stops[s][0], round(stops[s][1], 5), round(stops[s][2], 5)] for s in used])
dump("routes.json", [[num, n, [index[s] for s in ids], [int(round(t)) for t in np.median(p["runs"], axis=0)]] for n, num, ids, p in routes])
dump("legs.json", [[index[a], index[b], *path] for (a, b), path in sorted(legs.items(), key=lambda x: (index[x[0][0]], index[x[0][1]]))])
print(f"{len({r[1] for r in routes})} bus numbers, {len(routes)} of {len(patterns)} versions, {len(used)} stops, {len(legs)} legs")
print(f"{straight} legs fell back to a straight line; {far} versions have a stop over 150 m from the road path")
