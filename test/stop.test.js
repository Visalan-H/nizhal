import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { groupByNumber } from '../routes.js';
import { rideShade } from '../sun.js';
import { bothWays, areaOf, commonSide, departuresByStop, findStops, ridesFrom, ridesTo, stopsNear, sunAhead, sunRuns, withArrivals } from '../stop.js';

const read = (name) => JSON.parse(readFileSync(new URL(`../data/${name}.json`, import.meta.url)));
const stops = read('stops');
const buses = groupByNumber(stops, read('routes'), read('legs'));
const labels = read('live');
const departures = departuresByStop(buses);
const market = stops.find(([name]) => name === 'Mandaveli Market');

test('a stop lists the rides that start there, and none that end there', () => {
  const rides = ridesFrom(stops, buses, market);
  assert.ok(rides.some((r) => r.number === '29C' && r.to.startsWith('Perambur')));
  for (const { number, direction, board, from } of rides) {
    const way = buses.get(number)[direction].stops;
    assert.equal(way[board][0], from);
    assert.ok(board < way.length - 1);
  }
});

test('a number gives one ride each way, from the chosen stop when the bus leaves from there', () => {
  const search = (number, at) => bothWays(number, buses.get(number), at ? ridesFrom(stops, buses, at) : []);
  const hall = stops.find(([name]) => name === 'AVM Rajeshwari Thirumana Mandapam');
  const [out, back] = search('29C', hall);
  assert.deepEqual([out.to, back.to].sort(), ['Besant Nagar B.T.', 'Perambur B.T.']);
  assert.ok(out.board > 0 && back.board > 0);

  // T29C ends at Thiruvanmiyur, so only the way to Perambur leaves from there.
  const end = stops.find(([name]) => name === 'Thiruvanmiyur');
  assert.deepEqual(search('T29C', end).map((r) => [r.to, r.board !== undefined]), [['Perambur B.T.', true], ['Thiruvanmiyur', false]]);
  assert.deepEqual(search('T29C').map((r) => r.to), ['Thiruvanmiyur', 'Perambur B.T.']);
});

test('rides to a place get off beside it, after the stop where they start', () => {
  const from = stops.find(([name]) => name === 'Jamalia');
  const to = stops.find(([name]) => name === 'Luz Corner');
  const rides = ridesTo(ridesFrom(stops, buses, from), buses, to);
  assert.ok(['29C', 'T29C'].every((number) => rides.some((r) => r.number === number)));
  assert.ok(!rides.some((r) => r.number === '242'));
  for (const { number, direction, board, exit } of rides) {
    assert.ok(exit > board);
    assert.match(buses.get(number)[direction].stops[exit][0], /Luz/);
  }
});

test('a part of the city counts as one place when it has several stops', () => {
  const places = departuresByStop(buses, true);
  const area = areaOf(places, 'adyar');
  assert.equal(area.name, 'Adyar');
  assert.equal(areaOf(places, 'adya'), null);
  assert.equal(areaOf(places, 'luz corner'), null);
  assert.equal(areaOf(places, ' '), null);
  assert.equal(areaOf(places, 't nagar').name, 'T. Nagar');
  // The busiest "Central" is the railway station, and its name starts with M.G.R.
  assert.equal(areaOf(places, 'central'), null);
  assert.match(findStops(places, 'central', 1)[0][0], /M\.G\.R\. Central/);

  const from = stops.find(([name]) => name === 'Jamalia');
  const rides = ridesTo(ridesFrom(stops, buses, from), buses, area.stop, area.name);
  assert.ok(rides.length > 3);
  for (const { number, direction, exit } of rides) assert.match(buses.get(number)[direction].stops[exit][0], /^Adyar|Signal|Malar/i);
});

test('a terminus where every bus ends can be a place to go', () => {
  const last = [...departuresByStop(buses, true).keys()].filter((stop) => !departures.has(stop));
  assert.ok(last.length > 0);
});

test('buses share one answer only when no two sides differ', () => {
  assert.equal(commonSide(['right', 'either', 'right']), 'right');
  assert.equal(commonSide(['right', 'left']), null);
  assert.equal(commonSide(['either', 'either']), 'either');
  assert.equal(commonSide(['dark', 'dark']), 'dark');
});

test('a rider hears how long the shade on their side lasts', () => {
  const run = (side, from, to) => ({ side, from, to });
  assert.equal(sunAhead([run('left', 0, 19), run('right', 19, 23)], 'right'), 'Shade for the next 19 min');
  assert.equal(sunAhead([run('right', 0, 4), run('left', 4, 20)], 'right'), 'Sun for 4 min, then shade');
  assert.equal(sunAhead([run('left', 0, 20), run('right', 20, 21)], 'right'), 'Shade all the way');
});

test('only a bus still on its way gives an arrival time', () => {
  const rides = ridesFrom(stops, buses, market);
  const ride = rides.find((r) => r.number === '29C' && labels['29C'][r.direction]);
  const way = buses.get('29C')[ride.direction];
  const bus = (i) => ({ number: '29C', label: labels['29C'][ride.direction][0], place: way.stops[i].slice(1) });
  const [first] = withArrivals(rides, buses, [bus(ride.board - 4)], labels);
  assert.equal(first.number, '29C');
  assert.ok(first.minutes > 0 && first.minutes <= way.times[ride.board]);
  assert.ok(withArrivals(rides, buses, [bus(ride.board + 4)], labels).every((r) => r.minutes === undefined));
  assert.ok(withArrivals(rides, buses, [{ ...bus(2), label: 'new-1' }], labels).every((r) => r.minutes === undefined));
});

test('each number and end stop shows once', () => {
  const keys = withArrivals(ridesFrom(stops, buses, market), buses, [], {}).map((r) => `${r.number} ${r.to}`);
  assert.equal(new Set(keys).size, keys.length);
});

test('stops are found by place and by name', () => {
  // St. Marys Road is closer to this place, but it is beside the market and has one bus.
  assert.equal(stopsNear(departures, [13.0293, 80.266], 3)[0].stop[0], 'Mandaveli Market');
  assert.ok(ridesFrom(stops, buses, market).some((r) => r.from === 'St. Marys Road'));
  assert.equal(findStops(departures, 'mandaveli mar', 5)[0][0], 'Mandaveli Market');
  assert.deepEqual(findStops(departures, ' ', 5), []);
  assert.deepEqual(findStops(departures, 'zzzz', 5), []);
});

test('sun stretches cover the whole ride without gaps', () => {
  const { stops: way, times, legs } = buses.get('29C')[0];
  const { pieces, minutes } = rideShade(way, times, legs, new Date('2026-12-24T08:30:00+05:30'));
  const runs = sunRuns(times, pieces);
  const right = runs.filter((run) => run.side === 'right').reduce((sum, run) => sum + run.sun, 0);
  assert.ok(right <= minutes.right && right > minutes.right * 0.9);
  assert.equal(runs[0].from, 0);
  assert.equal(runs.at(-1).to, times.at(-1) - times[0]);
  runs.slice(1).forEach((run, i) => {
    assert.equal(run.from, runs[i].to);
    assert.notEqual(run.side, runs[i].side);
  });
});
