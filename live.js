// Live MTC buses from reclaim.city, and where they are on our routes. The feed is unofficial and can stop.

import { legLine } from './map.js';

const SHARED = 'api/live'; // Our cached copy. It exists only on the hosted site.
const FEED = 'https://maps.reclaim.city/mapsv2/rt/vehicle_positions.json';
const OLD = 15 * 60; // Seconds after which a position no longer helps.
const OFF_ROUTE = 400; // Metres.

const metres = ([lat, lon]) => [lon * 108450, lat * 110600];

export function apart(a, b) {
  const [[ax, ay], [bx, by]] = [metres(a), metres(b)];
  return Math.hypot(ax - bx, ay - by);
}

export function readFeed({ header, entity = [] }, now = Date.now() / 1000) {
  if (now - Number(header.timestamp) > OLD) throw new Error('The live feed is old');
  return entity.flatMap(({ vehicle: { vehicle, trip, position, timestamp } }) => {
    const age = Math.max(0, now - Number(timestamp));
    if (!position || !trip?.routeId || age > OLD) return [];
    return [{
      id: vehicle.id,
      number: trip.routeId.toUpperCase(),
      label: trip.tripId?.replace(/-[^-]*$/, ''),
      place: [position.latitude, position.longitude],
      age,
    }];
  });
}

export async function liveBuses() {
  const signal = AbortSignal.timeout(15000);
  let response = await fetch(SHARED, { signal });
  if (response.status === 404) response = await fetch(FEED, { signal });
  if (!response.ok) throw new Error(`Live feed: ${response.status}`);
  return readFeed(await response.json());
}

// The hop of a direction nearest to a place, from a given stop on. Null when the place is off the route.
export function hopAt({ stops, legs }, place, from = 0) {
  const [x, y] = metres(place);
  let hop = null;
  let least = OFF_ROUTE;
  for (let i = from; i < legs.length; i++) {
    const line = legLine(stops[i], stops[i + 1], legs[i]);
    for (let k = 1; k < line.length; k++) {
      const [ax, ay] = line[k - 1];
      const [dx, dy] = [line[k][0] - ax, line[k][1] - ay];
      const along = ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1);
      const t = Math.min(1, Math.max(0, along));
      const miss = Math.hypot(ax + t * dx - x, ay + t * dy - y);
      if (miss < least) [hop, least] = [i, miss];
    }
  }
  return hop;
}

// The stop closest to a place. The last stop counts only when it is clearly closer, because some routes end where they start.
export function nearestStop(stops, place) {
  const away = stops.map((stop) => apart(stop.slice(1), place));
  const last = away.length - 1;
  const stop = away.indexOf(Math.min(...away.slice(0, last)));
  return away[last] + 100 < away[stop] ? { stop: last, metres: away[last] } : { stop, metres: away[stop] };
}

// The ways a bus can be going, as { direction, hop }. One when the feed's trip label is known.
// Otherwise the busiest direction and its opposite, because the bearing in the feed is often wrong.
export function waysOf(directions, labels = {}, { label, place }) {
  const known = Object.keys(labels).find((direction) => labels[direction].includes(label));
  if (known !== undefined) {
    const hop = hopAt(directions[known], place);
    return hop === null ? [] : [{ direction: Number(known), hop }];
  }
  const ways = directions
    .map((d, direction) => ({ direction, hop: d.reversedFrom === undefined ? hopAt(d, place) : null }))
    .filter((way) => way.hop !== null);
  if (!ways.length) return [];
  const ends = ({ direction }) => [directions[direction].stops[0], directions[direction].stops.at(-1)].map((s) => s.slice(1));
  const [start, end] = ends(ways[0]);
  const back = ways.find((way) => apart(ends(way)[1], start) < apart(ends(way)[1], end));
  return back ? [ways[0], back] : [ways[0]];
}
