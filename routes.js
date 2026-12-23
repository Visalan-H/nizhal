// Lookups over the route data. A direction is { number, stops: [name, lat, lon][], times: minutes[] }.

export const plain = (text) => text.toUpperCase().replace(/[^A-Z0-9]/g, '');

const distance = (a, b) => Math.hypot(a[1] - b[1], (a[2] - b[2]) * 0.974);

export function groupByNumber(stops, routes) {
  const buses = new Map();
  for (const [number, indexes, times, needsReverse] of routes) {
    const route = { number, stops: indexes.map((i) => stops[i]), times };
    if (!buses.has(number)) buses.set(number, []);
    buses.get(number).push(route);
    if (needsReverse) buses.get(number).push(reversed(route));
  }
  return buses;
}

export function reversed({ number, stops, times }) {
  const end = times.at(-1);
  return { number, stops: [...stops].reverse(), times: times.map((t) => end - t).reverse() };
}

export function findBuses(buses, typed, limit = 30) {
  const wanted = plain(typed);
  if (!wanted) return [];
  const starts = [...buses.keys()].filter((n) => plain(n).startsWith(wanted));
  return starts
    .sort((a, b) => plain(a).length - plain(b).length || a.localeCompare(b, 'en', { numeric: true }))
    .slice(0, limit);
}

export function nearest(stops, target) {
  let best = 0;
  stops.forEach((s, i) => {
    if (distance(s, target) < distance(stops[best], target)) best = i;
  });
  return best;
}

// The way back between two stops. Adds a reversed copy when no listed direction passes within about 1 km of both.
export function returnTrip(directions, { direction, board, exit }) {
  const { stops } = directions[direction];
  let best = null;
  directions.forEach((d, index) => {
    const on = nearest(d.stops, stops[exit]);
    const off = nearest(d.stops, stops[board]);
    if (on >= off) return;
    const miss = Math.max(distance(d.stops[on], stops[exit]), distance(d.stops[off], stops[board]));
    if (miss < 0.01 && (!best || miss < best.miss)) best = { direction: index, board: on, exit: off, miss };
  });
  if (best) return { direction: best.direction, board: best.board, exit: best.exit };
  directions.push(reversed(directions[direction]));
  return { direction: directions.length - 1, board: stops.length - 1 - exit, exit: stops.length - 1 - board };
}
