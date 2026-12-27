// Lookups over the route data.
// A direction is { number, trips, stops: [name, lat, lon][], times: minutes[], legs: [bearing, metres, ...][] }.

export const plain = (text) => text.toUpperCase().replace(/[^A-Z0-9]/g, '');
export const shortName = (stop) => stop.replace(/ Bus (Terminus|Terminal)$/i, ' B.T.').replace(/ Bus Stand$/i, ' B.S.');

const STARTS = 3; // How much more a number counts when it starts with the typed text.

const distance = (a, b) => Math.hypot(a[1] - b[1], (a[2] - b[2]) * 0.974);

export function groupByNumber(stops, routes, roads) {
  const legs = new Map(roads.map(([from, to, ...path]) => [`${from}-${to}`, path]));
  const buses = new Map();
  for (const [number, trips, indexes, times, estimated] of routes) {
    if (!buses.has(number)) buses.set(number, []);
    buses.get(number).push({
      number,
      trips,
      times,
      estimated: Boolean(estimated),
      stops: indexes.map((i) => stops[i]),
      legs: indexes.slice(1).map((to, i) => legs.get(`${indexes[i]}-${to}`)),
    });
  }
  return buses;
}

function reversedLeg(leg) {
  const back = [];
  for (let k = leg.length - 2; k >= 0; k -= 2) back.push((leg[k] + 180) % 360, leg[k + 1]);
  return back;
}

export function reversed({ number, stops, times, legs }, reversedFrom) {
  const end = times.at(-1);
  return {
    number,
    trips: 0,
    estimated: true,
    reversedFrom,
    stops: [...stops].reverse(),
    times: times.map((t) => end - t).reverse(),
    legs: legs.map(reversedLeg).reverse(),
  };
}

// The exact number first, then the busiest numbers that contain the text, like T29C for "29c".
export function findBuses(buses, typed, limit = 30) {
  const wanted = plain(typed);
  if (!wanted) return [];
  const rank = (number) => {
    const at = plain(number).indexOf(wanted);
    if (at < 0) return 0;
    if (plain(number) === wanted) return Infinity;
    const trips = buses.get(number).reduce((sum, way) => sum + way.trips, 1);
    return at === 0 ? trips * STARTS : trips;
  };
  return [...buses.keys()]
    .map((number) => [number, rank(number)])
    .filter(([, score]) => score)
    .sort(([a, x], [b, y]) => (x === y ? 0 : y - x) || a.localeCompare(b, 'en', { numeric: true }))
    .slice(0, limit)
    .map(([number]) => number);
}

function nearest(stops, target) {
  let best = 0;
  stops.forEach((s, i) => {
    if (distance(s, target) < distance(stops[best], target)) best = i;
  });
  return best;
}

// The way back between two stops: the busiest direction that passes within about 1 km of both.
// Adds a reversed copy when there is none.
export function returnTrip(directions, { direction, board, exit }) {
  const { stops } = directions[direction];
  for (let index = 0; index < directions.length; index++) {
    const other = directions[index].stops;
    const on = nearest(other, stops[exit]);
    const off = nearest(other, stops[board]);
    const miss = Math.max(distance(other[on], stops[exit]), distance(other[off], stops[board]));
    if (on < off && miss < 0.01) return { direction: index, board: on, exit: off };
  }
  directions.push(reversed(directions[direction], direction));
  return { direction: directions.length - 1, board: stops.length - 1 - exit, exit: stops.length - 1 - board };
}
