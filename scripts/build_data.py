"""Turn the Chennai One MTC feed into the files in data/.

Usage: python3 scripts/build_data.py <Chennai One feed> <April 2026 feed>   (needs numpy)
Each feed is a folder of .txt files. The second one only fills the gaps named in corrections.json.

stops.json   [name, lat, lon]
routes.json  [number, trips a day, stop indexes, minutes from first stop, 1 if estimated], busiest first per number
legs.json    [from stop, to stop, bearing, metres, bearing, metres, ...] along the road
"""
import csv
import heapq
import json
import sys
from collections import defaultdict
from pathlib import Path

import numpy as np

FEED = Path(sys.argv[1])
APRIL = Path(sys.argv[2])
FIX = json.loads((Path(__file__).parent / "corrections.json").read_text())
OUT = Path(__file__).resolve().parent.parent / "data"
SCALE = np.array([110600.0, 108450.0])  # metres per degree of latitude and longitude at Chennai


def rows(name, feed=FEED):
    with open(feed / name, encoding="utf-8-sig", newline="") as f:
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

patterns = defaultdict(lambda: {"runs": [], "starts": [], "shape": None})
for trip, c in calls.items():
    c.sort()
    # The feed sometimes lists one place twice in a row.
    c = [x for i, x in enumerate(c) if i == 0 or np.hypot(*(where[x[1]] - where[c[i - 1][1]])) >= 1]
    if len(c) < 2:
        continue
    num, shape = trips[trip]
    p = patterns[num, tuple(x[1] for x in c)]
    p["runs"].append([x[2] - c[0][2] for x in c])
    p["starts"].append(c[0][2])
    p["shape"] = shape



def gap(a, b):
    return np.hypot(*(where[a] - where[b]))


def words(stop):
    return stops[stop][0].upper().replace(".", "").split()


same_name = defaultdict(list)
for k in stops:
    same_name[words(k)[0]].append(k)


def namesakes(stop):
    mine = words(stop)
    return [k for k in same_name[mine[0]] if k != stop and all(a == b for a, b in zip(mine, words(k)))]


def repair(ids, times):
    """Fix stops placed far off the route: use another stop of the same name, or drop the stop."""
    ids, times = list(ids), list(times)

    # An end stop may be a namesake elsewhere in the city.
    for end, inner in ((0, 1), (-1, -2)):
        best = min(namesakes(ids[end]), key=lambda k: gap(k, ids[inner]), default=None)
        if best and gap(ids[end], ids[inner]) > 5000 and gap(best, ids[inner]) < 3000:
            ids[end] = best
            fixed["moved"] += 1

    i = 1
    while i < len(ids) - 1:
        a, b, c = ids[i - 1 : i + 2]
        via = gap(a, b) + gap(b, c)
        best = min(namesakes(b), key=lambda k: gap(a, k) + gap(k, c), default=None)
        if best and via - gap(a, best) - gap(best, c) > 1500:
            b = ids[i] = best
            via = gap(a, b) + gap(b, c)
            fixed["moved"] += 1
        extra = via - gap(a, c)
        if (min(gap(a, b), gap(b, c)) > 1800 and gap(a, c) < 0.5 * via) or extra > 6000:
            del ids[i], times[i]
            fixed["dropped"] += 1
            continue
        if i < len(ids) - 2:
            d = ids[i + 2]
            # Two misplaced stops in a row.
            if min(gap(a, b), gap(c, d)) > 5000 and gap(a, d) < 0.4 * (gap(a, b) + gap(b, c) + gap(c, d)):
                del ids[i : i + 2], times[i : i + 2]
                fixed["dropped"] += 2
                continue
        i += 1
    keep = [i for i in range(len(ids)) if i == 0 or gap(ids[i], ids[i - 1]) >= 1]
    return tuple(ids[i] for i in keep), [times[i] for i in keep]


def starts(stop, text):
    return stops[stop][0].upper().startswith(text.upper())


fixed = defaultdict(int)
versions = defaultdict(lambda: {"starts": [], "times": None, "shape": None})
for (num, ids), p in patterns.items():
    num = FIX["rename"].get(num, num)
    if num in FIX["drop_numbers"]:
        continue
    if any(num == d[0] and starts(ids[0], d[1]) and starts(ids[-1], d[2]) and (len(d) == 3 or len(ids) == d[3]) for d in FIX["drop_versions"]):
        fixed["versions"] += 1
        continue
    unwanted = FIX["drop_stops"].get(num, []) + FIX["drop_stop_names"]
    keep = [i for i, k in enumerate(ids) if k not in unwanted and stops[k][0] not in unwanted]
    times = np.median(p["runs"], axis=0)
    ids, times = repair([ids[i] for i in keep], [times[i] - times[keep[0]] for i in keep])
    if len(ids) < 2:
        continue
    v = versions[num, ids]
    v["starts"] += p["starts"]
    v["times"], v["shape"] = times, p["shape"]

# Gaps filled from the April feed. Its stops have no road path, so these use straight lines.
april_number = {r["route_id"]: r["route_short_name"].strip().upper() for r in rows("routes.txt", APRIL)}
wanted = {b for b, _ in FIX["add_from_april"]}
april_trips = {t["trip_id"]: april_number[t["route_id"]].split()[0] for t in rows("trips.txt", APRIL)}
april_trips = {k: v for k, v in april_trips.items() if v in wanted}
april_stops = {s["stop_id"]: s for s in rows("stops.txt", APRIL)}
april_calls = defaultdict(list)
for s in rows("stop_times.txt", APRIL):
    if s["trip_id"] in april_trips:
        april_calls[s["trip_id"]].append((int(s["stop_sequence"]), s["stop_id"], minutes(s["departure_time"])))
for trip, c in april_calls.items():
    c.sort()
    first = april_stops[c[0][1]]["stop_name"].upper()
    if not any(b == april_trips[trip] and start.upper() in first for b, start in FIX["add_from_april"]):
        continue
    for _, k, _ in c:
        if k not in stops:
            q = april_stops[k]
            stops[k] = (q["stop_name"].strip(), float(q["stop_lat"]), float(q["stop_lon"]))
            where[k] = np.array(stops[k][1:]) * SCALE
            same_name[words(k)[0]].append(k)
    ids, times = repair([x[1] for x in c], [x[2] - c[0][2] for x in c])
    v = versions[april_trips[trip], ids]
    v["starts"].append(c[0][2])
    v["times"] = times

# The feed lists some trips twice, once with stops left out. Keep the fuller list.
by_number = defaultdict(list)
for (num, ids), v in versions.items():
    by_number[num].append((ids, v))
routes = []
for num, found in by_number.items():
    found.sort(key=lambda x: -len(x[0]))
    kept = []
    for ids, v in found:
        mine = {round(t) for t in v["starts"]}
        for other, o in kept:
            shared = len(mine & {round(t) for t in o["starts"]})
            if gap(ids[0], other[0]) < 1500 and gap(ids[-1], other[-1]) < 2500 and shared >= 0.8 * min(len(mine), len(o["starts"])) and min(len(mine), len(o["starts"])) >= 0.5 * max(len(mine), len(o["starts"])):
                o["count"] = max(o["count"], len(v["starts"]))
                fixed["duplicates"] += 1
                break
        else:
            v["count"] = len(v["starts"])
            kept.append((ids, v))
    # Keep one version per pair of end stops, plus any other version that runs often.
    ends = defaultdict(int)
    for ids, v in kept:
        key = stops[ids[0]][0], stops[ids[-1]][0]
        ends[key] = max(ends[key], v["count"])
    routes += [(v["count"], num, ids, v) for ids, v in kept if v["count"] >= 0.2 * ends[stops[ids[0]][0], stops[ids[-1]][0]]]
routes.sort(key=lambda r: (r[1], -r[0], r[2]))

legs, last_choice = {}, {}
for _, _, ids, v in sorted(routes, key=lambda r: -r[0]):
    if v["shape"]:
        line = dense(np.array([x[1:] for x in sorted(shapes[v["shape"]])]) * SCALE)
        at, _ = place_stops(np.array([where[s] for s in ids]), line)
    for n, (a, b) in enumerate(zip(ids, ids[1:])):
        last_choice[a, b] = measure(np.array([where[a], where[b]]))
        if (a, b) in legs or not v["shape"]:
            continue
        i, j = at[n], at[n + 1]
        road = line[i : j + 1]
        length = np.hypot(*np.diff(road, axis=0).T).sum() if j > i else 0
        if length >= 1 and 0.7 * gap(a, b) - 100 <= length <= 1.8 * gap(a, b) + 500:
            legs[a, b] = measure(simplify(road))
straight = len(last_choice) - len(legs)
legs = {**last_choice, **legs}

# New routes: join their main points along roads that other buses already use.
roads = defaultdict(list)
for (a, b), path in legs.items():
    roads[a].append((b, sum(path[1::2])))
known = [k for k in stops if k in roads]
for a in known:
    roads[a] += [(b, 3 * gap(a, b) + 50) for b in known if a != b and abs(where[a] - where[b]).max() < 200]


def road_to(starts_at, targets):
    """Cheapest way from any start (stop -> cost so far) to every target stop."""
    done, back, queue = {}, {}, [(c, k, "") for k, c in starts_at.items()]
    heapq.heapify(queue)
    left = set(targets)
    while queue and left:
        cost, k, came = heapq.heappop(queue)
        if k in done:
            continue
        done[k], back[k] = cost, came
        left.discard(k)
        for b, length in roads[k]:
            if b not in done:
                heapq.heappush(queue, (cost + length, b, k))
    return done, back


def join(points):
    layers = [[k for k in known if stops[k][0].upper() == p.upper()] for p in points]
    cost, steps = {k: 0 for k in layers[0]}, []
    for layer in layers[1:]:
        done, back = road_to(cost, layer)
        steps.append(back)
        cost = {k: done[k] for k in layer if k in done}
    at = min(cost, key=cost.get)
    chosen, paths = [at], []
    for back in reversed(steps):
        path = [at]
        while back[at]:
            at = back[at]
            path.append(at)
        paths.append(path[::-1])
        chosen.append(at)
    return chosen[::-1], paths[::-1]


estimated = set()
for num, (count, points) in json.loads((Path(__file__).parent / "new_routes.json").read_text())["routes"].items():
    for order in (points, points[::-1]):
        ids, paths = join(order)
        times = [0.0]
        for a, b, path in zip(ids, ids[1:], paths):
            pieces = [v for x, y in zip(path, path[1:]) for v in legs.get((x, y)) or measure(np.array([where[x], where[y]]))]
            legs[a, b] = pieces
            times.append(times[-1] + sum(pieces[1::2]) / 250)  # 15 km an hour
        routes.append((count, num, tuple(ids), {"times": times}))
        estimated.add(num)
routes.sort(key=lambda r: (r[1], -r[0], r[2]))

used = sorted({s for r in routes for s in r[2]})
index = {s: i for i, s in enumerate(used)}


def dump(name, records):
    lines = ",\n".join(json.dumps(r, ensure_ascii=False, separators=(",", ":")) for r in records)
    (OUT / name).write_text(f"[\n{lines}\n]\n", encoding="utf-8")


dump("stops.json", [[stops[s][0], round(stops[s][1], 5), round(stops[s][2], 5)] for s in used])
dump("routes.json", [[num, n, [index[s] for s in ids], [int(round(t)) for t in v["times"]]] + [1] * (num in estimated) for n, num, ids, v in routes])
dump("legs.json", [[index[a], index[b], *path] for (a, b), path in sorted(((k, v) for k, v in legs.items() if k[0] in index and k[1] in index), key=lambda x: (index[x[0][0]], index[x[0][1]]))])
print(f"{len({r[1] for r in routes})} bus numbers, {len(routes)} versions, {len(used)} stops, {len(legs)} legs, {straight} of them straight lines")
print("fixed:", dict(fixed))
