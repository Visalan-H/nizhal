import test from 'node:test';
import assert from 'node:assert/strict';
import { bearing, rideShade, sunPosition } from '../sun.js';

const CHENNAI = [13.08, 80.27];
const at = (ist) => new Date(`${ist}+05:30`);
const near = (a, b, tolerance) => assert.ok(Math.abs(a - b) < tolerance, `${a} is not near ${b}`);

const P = (lat, lon) => ['', lat, lon];
const NORTH = [P(13.0, 80.2), P(13.1, 80.2)];
const EAST = [P(13.0, 80.1), P(13.0, 80.2)];
const ride = (stops, when) => rideShade(stops, [0, 40], at(when)).sit;

test('noon sun is south in December and north in June', () => {
  const december = sunPosition(at('2026-12-21T12:07:00'), ...CHENNAI);
  near(december.elevation, 53.5, 0.3);
  near(december.azimuth, 180, 2);
  const june = sunPosition(at('2026-06-21T12:10:00'), ...CHENNAI);
  near(june.elevation, 79.6, 0.3);
  assert.ok(june.azimuth < 15 || june.azimuth > 345);
});

test('bearings', () => {
  near(bearing(...NORTH), 0, 0.01);
  near(bearing(...EAST), 90, 0.01);
  near(bearing(EAST[1], EAST[0]), 270, 0.01);
});

test('northbound: sit left in the morning, right in the evening', () => {
  assert.equal(ride(NORTH, '2026-12-23T08:00:00'), 'left');
  assert.equal(ride(NORTH, '2026-12-23T16:30:00'), 'right');
});

test('southbound is the opposite', () => {
  const south = [...NORTH].reverse();
  assert.equal(ride(south, '2026-12-23T08:00:00'), 'right');
  assert.equal(ride(south, '2026-12-23T16:30:00'), 'left');
});

test('eastbound at noon: the side flips between December and June', () => {
  assert.equal(ride(EAST, '2026-12-23T12:00:00'), 'left');
  assert.equal(ride(EAST, '2026-06-21T12:00:00'), 'right');
});

test('overhead sun gives either side, night gives dark', () => {
  assert.equal(ride(EAST, '2026-04-24T11:55:00'), 'either');
  assert.equal(ride(NORTH, '2026-12-23T21:00:00'), 'dark');
});
