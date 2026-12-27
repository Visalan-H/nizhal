// The buses that call at a stop, when they get there, and where the sun is along a ride.

import { apart, hopAt } from './live.js';
import { plain } from './routes.js';

const SAME_NAME = 800; // Metres between the platforms of one named stop.
const SOON = 45; // Minutes. Estimates further ahead are too rough to show.
const BESIDE = 150; // Metres between stops that a rider sees as one place.

const between = (a, b) => apart(a.slice(1), b.slice(1));
const isAt = (stop, at) => between(stop, at) < (stop[0] === at[0] ? SAME_NAME : BESIDE);

// How many buses a day leave from each stop. Stops where every bus ends are not in it.
export function departuresByStop(buses) {
  const counts = new Map();
  for (const directions of buses.values()) {
    for (const { stops, trips } of directions) {
      for (const stop of new Set(stops.slice(0, -1))) counts.set(stop, (counts.get(stop) ?? 0) + trips);
    }
  }
  return counts;
}

// Every ride from a stop and the stops beside it, busiest first, as { number, direction, board, trips, to, from }.
export function ridesFrom(stops, buses, at) {
  const here = new Set(stops.filter((stop) => isAt(stop, at)));
  const rides = [];
  for (const [number, directions] of buses) {
    directions.forEach(({ stops: way, trips, reversedFrom }, direction) => {
      if (reversedFrom !== undefined) return;
      let board = -1;
      way.slice(0, -1).forEach((stop, i) => {
        if (here.has(stop) && (board < 0 || between(stop, at) < between(way[board], at))) board = i;
      });
      if (board >= 0 && !here.has(way.at(-1))) rides.push({ number, direction, board, trips, to: way.at(-1)[0], from: way[board][0] });
    });
  }
  return rides.sort((a, b) => b.trips - a.trips);
}

// One ride each way for a bus number. Rides from the chosen stop come first. A way that does not leave from it has no `board`.
export function bothWays(number, directions, rides) {
  const whole = directions
    .map(({ stops, reversedFrom }, direction) => ({ number, direction, reversedFrom, to: stops.at(-1)[0], from: stops[0][0] }))
    .filter((ride) => ride.reversedFrom === undefined);
  const ways = [...rides.filter((ride) => ride.number === number), ...whole];
  const end = (ride) => directions[ride.direction].stops.at(-1);
  const start = directions[ways[0].direction].stops[0];
  const back = ways.find((ride) => between(end(ride), start) < between(end(ride), end(ways[0])));
  return back ? [ways[0], back] : [ways[0]];
}

// Adds `minutes` to the rides with a live bus on the way, soonest first, and keeps one ride for each number and end stop.
// The minutes come from the timetable. The age of the fix is left out, because buses run later than the timetable.
export function withArrivals(rides, buses, live, labels) {
  const timed = rides.map((ride) => {
    const way = buses.get(ride.number)[ride.direction];
    const known = labels[ride.number]?.[ride.direction] ?? [];
    const waits = live
      .filter((bus) => bus.number === ride.number && known.includes(bus.label))
      .map((bus) => hopAt(way, bus.place))
      .filter((hop) => hop !== null && hop < ride.board)
      .map((hop) => way.times[ride.board] - way.times[hop])
      .filter((minutes) => minutes <= SOON);
    return waits.length ? { ...ride, minutes: Math.min(...waits) } : ride;
  });
  timed.sort((a, b) => (a.minutes ?? Infinity) - (b.minutes ?? Infinity) || b.trips - a.trips);
  const seen = new Set();
  return timed.filter(({ number, to }) => {
    const key = `${number} ${to}`;
    return !seen.has(key) && seen.add(key);
  });
}

// Stops with buses by distance, as { stop, metres }. Of the stops beside each other, only the busiest shows.
export function stopsNear(departures, place, limit) {
  const near = [...departures.keys()]
    .map((stop) => ({ stop, metres: apart(stop.slice(1), place) }))
    .sort((a, b) => a.metres - b.metres)
    .slice(0, 60);
  const found = [];
  for (const { stop, metres } of near) {
    if (found.some((other) => isAt(stop, other.stop))) continue;
    const group = near.filter((other) => between(other.stop, stop) < BESIDE);
    const busiest = group.reduce((a, b) => (departures.get(b.stop) > departures.get(a.stop) ? b : a), { stop, metres });
    if (!found.some((other) => isAt(busiest.stop, other.stop))) found.push(busiest);
  }
  return found.sort((a, b) => a.metres - b.metres).slice(0, limit);
}

export function findStops(departures, typed, limit) {
  const wanted = plain(typed);
  if (wanted.length < 2) return [];
  const later = (stop) => plain(stop[0]).indexOf(wanted) > 0;
  const matches = [...departures.keys()]
    .filter((stop) => plain(stop[0]).includes(wanted))
    .sort((a, b) => later(a) - later(b) || departures.get(b) - departures.get(a));
  const found = [];
  for (const stop of matches) if (!found.some((other) => other[0] === stop[0] && isAt(stop, other))) found.push(stop);
  return found.slice(0, limit);
}

export function sunnySide(pieces, hop) {
  const sum = { left: 0, right: 0, none: 0 };
  for (const p of pieces) if (p.hop === hop) sum[p.side] += p.length;
  return Object.keys(sum).reduce((a, b) => (sum[b] > sum[a] ? b : a), 'none');
}

// The ride as stretches with the sun mostly on one side: { side, from, to, stop, sun }. Minutes and stop count from the start
// of the ride. `sun` is the minutes of sun on that side.
export function sunRuns(times, pieces) {
  const runs = [];
  for (let hop = 0; hop < times.length - 1; hop++) {
    const side = sunnySide(pieces, hop);
    const to = times[hop + 1] - times[0];
    if (runs.at(-1)?.side !== side) runs.push({ side, from: times[hop] - times[0], stop: hop, sun: 0 });
    const run = runs.at(-1);
    run.to = to;
    for (const p of pieces) if (p.hop === hop && p.side === side) run.sun += p.length;
  }
  return runs;
}
