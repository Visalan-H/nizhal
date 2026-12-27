import test from 'node:test';
import assert from 'node:assert/strict';
import { legLine, tidy } from '../map.js';

test('a drawn road starts and ends exactly at its stops', () => {
  const a = ['', 13.0, 80.2];
  const b = ['', 13.01, 80.21];
  const line = legLine(a, b, [0, 1000, 90, 1100]);
  assert.equal(line.length, 3);
  assert.deepEqual(line[0], [80.2 * 108450, 13.0 * 110600]);
  assert.ok(Math.abs(line[2][0] - 80.21 * 108450) < 0.01 && Math.abs(line[2][1] - 13.01 * 110600) < 0.01);
});

test('the small map drops hooks and short changes of side, and keeps both ends', () => {
  // Down the page, with a side road there and back.
  const points = [[0, 0], [0, 100], [12, 100], [0, 101], [0, 200]];
  const road = tidy(points, ['left', 'right', 'right', 'left']);
  assert.deepEqual(road, { points: [[0, 0], [0, 200]], sides: ['left'] });
});

test('the small map keeps a real bend and the side of each part', () => {
  const points = [[0, 0], [0, 100], [100, 100]];
  assert.deepEqual(tidy(points, ['left', 'right']), { points, sides: ['left', 'right'] });
});

test('the small map never hides a short stretch of sun behind shade', () => {
  const points = [[0, 0], [10, 0], [10, 200]];
  assert.ok(tidy([[0, 0], [0, 20], [0, 200]], ['left', 'none']).sides.includes('left'));
  assert.deepEqual(tidy(points, ['none', 'left']).sides, ['left']);
});
