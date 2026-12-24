import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { groupByNumber } from '../routes.js';
import { hopAt, nearestStop, readFeed, waysOf } from '../live.js';

const read = (name) => JSON.parse(readFileSync(new URL(`../data/${name}.json`, import.meta.url)));
const buses = groupByNumber(read('stops'), read('routes'), read('legs'));
const labels = read('live');
const list = buses.get('29C');
const stopAt = (direction, i) => list[direction].stops[i].slice(1);

const vehicle = (over) => ({ vehicle: {
  trip: { tripId: '1-S-UP-9', routeId: '57ct' },
  position: { latitude: 13, longitude: 80.2, bearing: 0 },
  timestamp: '1000',
  vehicle: { id: 'K0647' },
  ...over,
} });

test('the feed keeps buses with a route, a place and a recent fix', () => {
  const feed = { header: { timestamp: '1050' }, entity: [vehicle(), vehicle({ trip: undefined }), vehicle({ position: undefined }), vehicle({ timestamp: '1' })] };
  assert.deepEqual(readFeed(feed, 1060), [{ id: 'K0647', number: '57CT', label: '1-S-UP', place: [13, 80.2], age: 60 }]);
  assert.deepEqual(readFeed({ header: { timestamp: '1050' } }, 1060), []);
  assert.throws(() => readFeed(feed, 9000), /old/);
});

test('every trip label points to a direction we have', () => {
  for (const [number, directions] of Object.entries(labels)) {
    for (const direction of Object.keys(directions)) assert.ok(buses.get(number)[direction], `${number} ${direction}`);
  }
});

test('a known label gives one way, an unknown one gives both', () => {
  const place = stopAt(0, 10);
  const direction = Number(Object.keys(labels['29C']).at(-1));
  const one = waysOf(list, labels['29C'], { label: labels['29C'][direction][0], place: stopAt(direction, 3) });
  assert.deepEqual(one.map((w) => w.direction), [direction]);
  const both = waysOf(list, labels['29C'], { label: 'new-2024-K0647', place });
  assert.equal(both.length, 2);
  const [a, b] = both.map((w) => list[w.direction].stops.at(-1)[0]);
  assert.notEqual(a, b);
  assert.deepEqual(waysOf(list, undefined, { label: 'x', place: [12, 79] }), []);
});

test('a place is found on its hop, never behind the rider', () => {
  assert.ok([9, 10].includes(hopAt(list[0], stopAt(0, 10))));
  assert.equal(hopAt(list[0], stopAt(0, 2), 20), null);
  assert.equal(hopAt(list[0], [12, 79]), null);
});

test('the nearest stop is one to get on at', () => {
  const { stops } = list[0];
  const last = stops.length - 1;
  assert.deepEqual(nearestStop(stops, stopAt(0, 0)), { stop: 0, metres: 0 });
  assert.deepEqual(nearestStop(stops, stopAt(0, 10)), { stop: 10, metres: 0 });
  assert.equal(nearestStop(stops, stopAt(0, last)).stop, last);
  assert.ok(nearestStop(stops, [12, 79]).metres > 100000);
});

test('a route that ends where it starts is boarded at its start', () => {
  const loop = [['A', 13, 80.2], ['B', 13.02, 80.2], ['A, exit gate', 13.0005, 80.2]];
  assert.equal(nearestStop(loop, [13.0005, 80.2]).stop, 0);
});
