import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { findBuses, groupByNumber, returnTrip } from '../routes.js';

const read = (name) => JSON.parse(readFileSync(new URL(`../data/${name}.json`, import.meta.url)));
const buses = groupByNumber(read('stops'), read('routes'), read('legs'));

test('every direction has matching stops and times that never go back', () => {
  for (const list of buses.values()) {
    for (const { stops, times, legs } of list) {
      assert.equal(stops.length, times.length);
      assert.equal(legs.length, stops.length - 1);
      assert.ok(legs.every((leg) => leg?.length >= 2 && leg.length % 2 === 0));
      assert.ok(stops.length > 1 && stops.every(Boolean));
      assert.ok(times.every((t, i) => i === 0 || t >= times[i - 1]));
    }
  }
});

test('exact bus number comes first, spaces and case ignored', () => {
  assert.equal(findBuses(buses, '29c')[0], '29C');
  assert.equal(findBuses(buses, '29 C')[0], '29C');
  assert.deepEqual(findBuses(buses, 'zzz'), []);
  assert.deepEqual(findBuses(buses, '29c', 2), ['29C', 'T29C']);
  assert.deepEqual(findBuses(buses, ' '), []);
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

test('well-known buses show their main route first', () => {
  const ends = (number) => {
    const { stops } = buses.get(number)[0];
    return [stops[0][0], stops.at(-1)[0]].map((n) => n.split(' ')[0]).sort().join(' - ');
  };
  assert.equal(ends('29C'), 'Besant - Perambur');
  assert.equal(ends('23C'), 'Ayanavaram - Besant');
  assert.equal(ends('57'), 'Redhills - Vallalar');
  assert.equal(ends('46'), 'M.G.R. - T.V.K.');
  assert.equal(ends('113'), 'Guindy - Redhills');
  assert.equal(ends('1'), 'Thiruvanmiyur - Thiruvottiyur');
});

test('no busy route jumps across the city and back', () => {
  const km = (a, b) => Math.hypot((a[1] - b[1]) * 110.6, (a[2] - b[2]) * 108.45);
  const jumps = [];
  for (const list of buses.values()) {
    for (const { number, trips, stops } of list.filter((d) => d.trips >= 10)) {
      for (let i = 1; i < stops.length - 1; i++) {
        const extra = km(stops[i - 1], stops[i]) + km(stops[i], stops[i + 1]) - km(stops[i - 1], stops[i + 1]);
        if (extra > 6) jumps.push(`${number} (${trips}) at ${stops[i][0]}`);
      }
    }
  }
  assert.deepEqual(jumps, []);
});

test('a return trip without a matching route identifies its source', () => {
  const list = [buses.get('29C')[0]];
  const back = returnTrip(list, { direction: 0, board: 0, exit: list[0].stops.length - 1 });
  assert.equal(list[back.direction].reversedFrom, 0);
  assert.equal(list[back.direction].estimated, true);
  assert.equal(list[back.direction].stops[0], list[0].stops.at(-1));
});
