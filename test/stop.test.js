import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { groupByNumber } from '../routes.js';
import { rideShade } from '../sun.js';
import { bothWays, departuresByStop, findStops, ridesFrom, stopsNear, sunRuns, withArrivals } from '../stop.js';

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
