// Draws a ride on a canvas, over the roads that all MTC buses use. North is up.

import { shortName } from './routes.js';

const RAD = Math.PI / 180;
const SUN = '#ffc83d';
const PAD = 40; // Pixels between the ride and the edge of the map.
const WIGGLE = 6; // Pixels a bend must stand out by to be drawn.
const HOOK = 22; // Pixels below which a sharp turn is a side trip.
const SHORT = 26; // Pixels below which a change of side is too small to see.
const SNAP = 4; // Pixels within which a change of side moves to the bend.
const point = ([, lat, lon]) => [lon * 108450, lat * 110600];
const length = ([ax, ay], [bx, by]) => Math.hypot(bx - ax, by - ay);

// The road from stop a to stop b as points in metres. Small rounding errors are spread along the way.
export function legLine(a, b, leg) {
  const start = point(a);
  const end = point(b);
  const line = [start];
  let done = 0;
  let [x, y] = start;
  for (let k = 0; k < leg.length; k += 2) {
    x += leg[k + 1] * Math.sin(leg[k] * RAD);
    y += leg[k + 1] * Math.cos(leg[k] * RAD);
    done += leg[k + 1];
    line.push([x, y, done]);
  }
  const miss = [end[0] - x, end[1] - y];
  return line.map(([px, py, at = 0]) => [px + (miss[0] * at) / (done || 1), py + (miss[1] * at) / (done || 1)]);
}

export const allRoads = (stops, roads) => roads.map(([a, b, ...leg]) => legLine(stops[a], stops[b], leg));

// Drops the points that stand out less than WIGGLE from the line around them.
function straighten(points, kept) {
  const far = (p, a, b) => {
    const size = length(a, b);
    return size < 1 ? length(a, p) : Math.abs((b[0] - a[0]) * (a[1] - p[1]) - (a[0] - p[0]) * (b[1] - a[1])) / size;
  };
  const between = (first, last) => {
    let most = WIGGLE;
    let at = -1;
    for (let i = first + 1; i < last; i++) {
      const away = far(points[kept[i]], points[kept[first]], points[kept[last]]);
      if (away > most) [most, at] = [away, i];
    }
    return at < 0 ? [] : [...between(first, at), kept[at], ...between(at, last)];
  };
  return [kept[0], ...between(0, kept.length - 1), kept.at(-1)];
}

function dropHooks(points, kept) {
  const left = [...kept];
  for (let i = 1; i < left.length - 1;) {
    const [a, b, c] = [left[i - 1], left[i], left[i + 1]].map((k) => points[k]);
    const [before, after] = [length(a, b), length(b, c)];
    const turn = ((b[0] - a[0]) * (c[0] - b[0]) + (b[1] - a[1]) * (c[1] - b[1])) / (before * after || 1);
    if (Math.min(before, after) < HOOK && turn < 0.1) {
      left.splice(i, 1);
      i = Math.max(1, i - 1);
    } else i++;
  }
  return left;
}

// The sunny sides along the road, as { side, end } with `end` in pixels from the start.
// Changes too short to see join the longer side next to them, but sun never turns into shade.
function sunSides(sides, ends) {
  const runs = [];
  sides.forEach((side, i) => {
    if (runs.at(-1)?.side === side) runs.at(-1).end = ends[i + 1];
    else runs.push({ side, end: ends[i + 1] });
  });
  const size = (i) => runs[i].end - (runs[i - 1]?.end ?? 0);
  for (let i = 0; i < runs.length;) {
    const near = [i - 1, i + 1].filter((k) => runs[k] && (runs[k].side !== 'none' || runs[i].side === 'none'));
    if (size(i) >= SHORT || !near.length) {
      i++;
      continue;
    }
    runs[i].side = runs[near.reduce((a, b) => (size(b) > size(a) ? b : a))].side;
    for (let k = runs.length - 1; k > 0; k--) if (runs[k].side === runs[k - 1].side) runs.splice(k - 1, 1);
    i = 0;
  }
  return runs;
}

// A road simple enough for a small map. `sides` holds the sunny side of each piece between two points.
export function tidy(points, sides) {
  const all = points.map((_, i) => i);
  const kept = straighten(points, dropHooks(points, straighten(points, all)));
  const ends = [0];
  for (let i = 1; i < points.length; i++) ends.push(ends[i - 1] + length(points[i - 1], points[i]));
  const runs = sunSides(sides, ends);
  const road = { points: [points[0]], sides: [] };
  kept.slice(1).forEach((to, k) => {
    const [a, b] = [points[kept[k]], points[to]];
    const [start, end] = [ends[kept[k]], ends[to]];
    for (const run of runs) {
      if (run.end < start + SNAP) continue;
      const last = run.end > end - SNAP;
      const part = last ? 1 : (run.end - start) / (end - start);
      road.points.push(last ? b : [a[0] + (b[0] - a[0]) * part, a[1] + (b[1] - a[1]) * part]);
      road.sides.push(run.side);
      if (last) return;
    }
    road.points.push(b);
    road.sides.push(runs.at(-1).side);
  });
  return road;
}

function trace(ctx, line) {
  line.forEach((p, i) => ctx[i ? 'lineTo' : 'moveTo'](...p));
}

function fit(points, width, height) {
  const xs = points.map((p) => p[0]);
  const ys = points.map((p) => p[1]);
  const [left, right, bottom, top] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const scale = Math.min((width - 2 * PAD) / Math.max(right - left, 300), (height - 2 * PAD) / Math.max(top - bottom, 300));
  const middle = [(left + right) / 2, (bottom + top) / 2];
  return ([x, y]) => [width / 2 + (x - middle[0]) * scale, height / 2 - (y - middle[1]) * scale];
}

// The road moved sideways by some pixels. Positive is to the right of the bus.
function shifted(road, pixels) {
  const normals = road.slice(1).map((b, i) => {
    const a = road[i];
    const size = length(a, b) || 1;
    return [-(b[1] - a[1]) / size, (b[0] - a[0]) / size];
  });
  return road.map(([x, y], i) => {
    const [a, b] = [normals[i - 1] ?? normals[i], normals[i] ?? normals[i - 1]];
    const spread = Math.max(0.6, 1 + a[0] * b[0] + a[1] * b[1]);
    return [x + ((a[0] + b[0]) / spread) * pixels, y + ((a[1] + b[1]) / spread) * pixels];
  });
}

function cutTo(ctx, name, width) {
  let text = name;
  while (ctx.measureText(text).width > width) text = `${text.slice(0, -2).trimEnd()}…`;
  return text;
}

// The best spot for the name of an end: inside the map, clear of the boxes in `taken`, then clear of the road.
function spotFor([x, y], size, [width, height], taken, road) {
  const box = ([sx, sy]) => [sx - 4, sy - 11, sx + size + 4, sy + 11];
  const middle = Math.max(6, Math.min(x - size / 2, width - 6 - size));
  const outside = y > height / 2 ? 23 : -23;
  const cost = (spot) => {
    const [a, b, c, d] = box(spot);
    const hits = taken.filter((other) => a < other[2] && c > other[0] && b < other[3] && d > other[1]).length;
    return hits * 1000 + road.filter(([px, py]) => px > a && px < c && py > b && py < d).length;
  };
  const spots = [[x + 17, y], [x - 17 - size, y], [middle, y + outside], [middle, y - outside]]
    .filter(([sx, sy]) => sx >= 6 && sx + size <= width - 6 && sy > 12 && sy < height - 12);
  const spot = spots.reduce((a, b) => (cost(b) < cost(a) ? b : a));
  return { spot, box: box(spot), hits: cost(spot) >= 1000 };
}

function drawSun(ctx, x, y) {
  ctx.translate(x, y);
  ctx.fillStyle = ctx.strokeStyle = SUN;
  ctx.lineWidth = 3;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.arc(0, 0, 9, 0, 7);
  ctx.fill();
  ctx.beginPath();
  for (let a = 0; a < 360; a += 45) {
    ctx.moveTo(13 * Math.cos(a * RAD), 13 * Math.sin(a * RAD));
    ctx.lineTo(18 * Math.cos(a * RAD), 18 * Math.sin(a * RAD));
  }
  ctx.stroke();
}

// The pieces follow the road from board to exit, in order.
export function drawMap(canvas, { stops, legs, roads, board, exit, pieces, azimuth }) {
  const width = canvas.clientWidth;
  const height = canvas.clientHeight;
  if (!width || !height) return;
  const ratio = window.devicePixelRatio || 1;
  canvas.width = width * ratio;
  canvas.height = height * ratio;
  const ctx = canvas.getContext('2d');
  ctx.scale(ratio, ratio);
  const style = getComputedStyle(canvas);
  const colours = {
    land: style.backgroundColor,
    ink: style.color,
    road: style.borderTopColor,
    shade: style.outlineColor,
    paper: style.caretColor,
  };

  const lines = legs.slice(board, exit).map((leg, i) => legLine(stops[board + i], stops[board + i + 1], leg));
  const view = fit(lines.flat(), width, height);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  ctx.beginPath();
  for (const line of roads) {
    const path = line.map(view);
    if (path.some(([x, y]) => x > -60 && x < width + 60 && y > -60 && y < height + 60)) trace(ctx, path);
  }
  ctx.strokeStyle = colours.road;
  ctx.lineWidth = 1.3;
  ctx.stroke();

  const { points, sides } = tidy(lines.flatMap((line, i) => (i ? line.slice(1) : line)).map(view), pieces.map((p) => p.side));
  ctx.beginPath();
  trace(ctx, points);
  ctx.strokeStyle = colours.paper;
  ctx.lineWidth = 16;
  ctx.stroke();

  // One stripe for each side of the bus.
  ctx.lineCap = 'butt';
  ctx.lineWidth = 5;
  for (const [name, pixels] of [['left', -3], ['right', 3]]) {
    const stripe = shifted(points, pixels);
    for (const sunny of [false, true]) {
      ctx.beginPath();
      sides.forEach((side, i) => {
        if ((side === name) !== sunny) return;
        if (i === 0 || (sides[i - 1] === name) !== sunny) ctx.moveTo(...stripe[i]);
        ctx.lineTo(...stripe[i + 1]);
      });
      ctx.strokeStyle = sunny ? SUN : colours.shade;
      ctx.stroke();
    }
  }

  const taken = [];
  let sun = null;
  if (azimuth !== null) {
    const [dx, dy] = [Math.sin(azimuth * RAD), -Math.cos(azimuth * RAD)];
    const reach = Math.min((width / 2 - 32) / Math.abs(dx), (height / 2 - 32) / Math.abs(dy));
    sun = [width / 2 + dx * reach, height / 2 + dy * reach];
    taken.push([sun[0] - 22, sun[1] - 22, sun[0] + 22, sun[1] + 22]);
  }
  const road = points.slice(1).flatMap((b, i) => {
    const count = Math.ceil(length(points[i], b) / 4);
    return Array.from({ length: count }, (_, n) => [0, 1].map((axis) => points[i][axis] + ((b[axis] - points[i][axis]) * n) / count));
  });
  if (sun && road.some(([x, y]) => Math.hypot(x - sun[0], y - sun[1]) < 24)) [sun, taken.length] = [null, 0];
  ctx.font = "700 16px 'Anek Latin', system-ui, sans-serif";
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  for (const [[x, y], stop] of [[points[0], stops[board]], [points.at(-1), stops[exit]]]) {
    ctx.beginPath();
    ctx.arc(x, y, 7.5, 0, 7);
    ctx.fillStyle = colours.ink;
    ctx.fill();
    ctx.strokeStyle = colours.paper;
    ctx.lineWidth = 3;
    ctx.stroke();
    const name = cutTo(ctx, shortName(stop[0]), width - 24);
    const { spot, box, hits } = spotFor([x, y], ctx.measureText(name).width, [width, height], taken, road);
    if (hits) sun = null;
    taken.push(box);
    ctx.lineWidth = 6;
    ctx.strokeStyle = colours.land;
    ctx.strokeText(name, ...spot);
    ctx.fillText(name, ...spot);
  }
  if (sun) drawSun(ctx, ...sun);
}
