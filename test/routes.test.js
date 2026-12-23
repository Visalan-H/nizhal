import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { findBuses, groupByNumber, returnTrip } from '../routes.js';

const read = (name) => JSON.parse(readFileSync(new URL(`../data/${name}.json`, import.meta.url)));
const buses = groupByNumber(read('stops'), read('routes'));

test('every direction has matching stops and times that never go back', () => {
  for (const list of buses.values()) {
    for (const { stops, times } of list) {
      assert.equal(stops.length, times.length);
      assert.ok(stops.length > 1 && stops.every(Boolean));
      assert.ok(times.every((t, i) => i === 0 || t >= times[i - 1]));
    }
  }
});

test('exact bus number comes first, spaces and case ignored', () => {
  assert.equal(findBuses(buses, '29c')[0], '29C');
  assert.equal(findBuses(buses, '29 C')[0], '29C');
  assert.deepEqual(findBuses(buses, 'zzz'), []);
});

test('every trip has a way back that ends near the start', () => {
  for (const list of buses.values()) {
    for (let direction = 0, n = list.length; direction < n; direction++) {
      const { stops } = list[direction];
      const back = returnTrip(list, { direction, board: 0, exit: stops.length - 1 });
      const end = list[back.direction].stops[back.exit];
      assert.ok(back.board < back.exit);
      assert.ok(Math.hypot(end[1] - stops[0][1], end[2] - stops[0][2]) < 0.011);
    }
  }
});
