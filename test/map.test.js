import test from 'node:test';
import assert from 'node:assert/strict';
import { legLine } from '../map.js';

test('a drawn road starts and ends exactly at its stops', () => {
  const a = ['', 13.0, 80.2];
  const b = ['', 13.01, 80.21];
  const line = legLine(a, b, [0, 1000, 90, 1100]);
  assert.equal(line.length, 3);
  assert.deepEqual(line[0], [80.2 * 108450, 13.0 * 110600]);
  assert.ok(Math.abs(line[2][0] - 80.21 * 108450) < 0.01 && Math.abs(line[2][1] - 13.01 * 110600) < 0.01);
});
