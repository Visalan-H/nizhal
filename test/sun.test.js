import test from 'node:test';
import assert from 'node:assert/strict';
import { rideShade, sunPosition } from '../sun.js';

const CHENNAI = [13.08, 80.27];
const at = (ist) => new Date(`${ist}+05:30`);
const near = (a, b, tolerance) => assert.ok(Math.abs(a - b) < tolerance, `${a} is not near ${b}`);

const STOPS = [['', 13.0, 80.2], ['', 13.1, 80.2]];
const NORTH = 0;
const EAST = 90;
const SOUTH = 180;
const ride = (bearing, when) => rideShade(STOPS, [0, 40], [[bearing, 9000]], at(when)).sit;

test('noon sun is south in December and north in June', () => {
  const december = sunPosition(at('2026-12-21T12:07:00'), ...CHENNAI);
  near(december.elevation, 53.5, 0.3);
  near(december.azimuth, 180, 2);
  const june = sunPosition(at('2026-06-21T12:10:00'), ...CHENNAI);
  near(june.elevation, 79.6, 0.3);
  assert.ok(june.azimuth < 15 || june.azimuth > 345);
});

test('northbound: sit left in the morning, right in the evening', () => {
  assert.equal(ride(NORTH, '2026-12-23T08:00:00'), 'left');
  assert.equal(ride(NORTH, '2026-12-23T16:30:00'), 'right');
});

test('southbound is the opposite', () => {
  assert.equal(ride(SOUTH, '2026-12-23T08:00:00'), 'right');
  assert.equal(ride(SOUTH, '2026-12-23T16:30:00'), 'left');
});

test('eastbound at noon: the side flips between December and June', () => {
  assert.equal(ride(EAST, '2026-12-23T12:00:00'), 'left');
  assert.equal(ride(EAST, '2026-06-21T12:00:00'), 'right');
});

test('overhead sun gives either side, night gives dark', () => {
  assert.equal(ride(EAST, '2026-04-24T11:55:00'), 'either');
  assert.equal(ride(NORTH, '2026-12-23T21:00:00'), 'dark');
});

test('each piece of road counts by its length', () => {
  const { minutes } = rideShade(STOPS, [0, 40], [[NORTH, 3000, SOUTH, 1000]], at('2026-12-23T08:00:00'));
  near(minutes.right, 30, 0.01);
  near(minutes.left, 10, 0.01);
});
