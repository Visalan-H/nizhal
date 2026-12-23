// Draws a route on a canvas, over the roads that all MTC buses use. North is up.

const RAD = Math.PI / 180;
const SUN = '#ffc83d';
const point = ([, lat, lon]) => [lon * 108450, lat * 110600];

// The road from stop a to stop b as points in metres. Small rounding errors are spread along the way.
export function legLine(a, b, leg) {
  const start = point(a);
  const end = point(b);
  const line = [start];
  let length = 0;
  let [x, y] = start;
  for (let k = 0; k < leg.length; k += 2) {
    x += leg[k + 1] * Math.sin(leg[k] * RAD);
    y += leg[k + 1] * Math.cos(leg[k] * RAD);
    length += leg[k + 1];
    line.push([x, y, length]);
  }
  const miss = [end[0] - x, end[1] - y];
  return line.map(([px, py, at = 0]) => [px + (miss[0] * at) / (length || 1), py + (miss[1] * at) / (length || 1)]);
}

export const allRoads = (stops, roads) => roads.map(([a, b, ...leg]) => legLine(stops[a], stops[b], leg));

function trace(ctx, line, view) {
  line.forEach((p, i) => ctx[i ? 'lineTo' : 'moveTo'](...view(p)));
}

function fit(points, width, height) {
  const xs = points.map((p) => p[0]);
  const ys = points.map((p) => p[1]);
  const [left, right, bottom, top] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const pad = 46;
  const scale = Math.min((width - 2 * pad) / Math.max(right - left, 300), (height - 2 * pad) / Math.max(top - bottom, 300));
  const middle = [(left + right) / 2, (bottom + top) / 2];
  return {
    view: ([x, y]) => [width / 2 + (x - middle[0]) * scale, height / 2 - (y - middle[1]) * scale],
    shows: ([x, y]) => Math.abs(x - middle[0]) * scale < width / 2 + 60 && Math.abs(y - middle[1]) * scale < height / 2 + 60,
  };
}

function drawLabels(ctx, stops, places, order, colours, width, height) {
  const taken = [];
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  for (const { index, strong } of order) {
    const [x, y] = places[index];
    const text = stops[index][0];
    ctx.font = `${strong ? 700 : 400} ${strong ? 16 : 13}px 'Anek Latin', system-ui, sans-serif`;
    const w = ctx.measureText(text).width;
    const h = strong ? 20 : 16;
    const spots = [[x + 13, y], [x - 13 - w, y], [x - w / 2, y - 19], [x - w / 2, y + 20]];
    const spot = spots.find(([sx, sy]) => {
      const inside = sx > 4 && sx + w < width - 4 && sy - h / 2 > 4 && sy + h / 2 < height - 4;
      const clear = taken.every(([a, b, c, d]) => sx > c || sx + w < a || sy - h / 2 > d || sy + h / 2 < b);
      const offRoute = strong || places.every(([px, py]) => px < sx - 5 || px > sx + w + 5 || Math.abs(py - sy) > h / 2 + 4);
      return inside && clear && offRoute;
    });
    if (!spot) continue;
    const [sx, sy] = spot;
    taken.push([sx - 4, sy - h / 2 - 2, sx + w + 4, sy + h / 2 + 2]);
    ctx.lineWidth = 5;
    ctx.strokeStyle = colours.land;
    ctx.strokeText(text, sx, sy);
    ctx.fillStyle = colours.ink;
    ctx.fillText(text, sx, sy);
  }
}

// ride: { board, exit, pieces } where pieces follow the road from board to exit, in order.
export function drawMap(canvas, { stops, legs, roads, board, exit, pieces, azimuth }) {
  const width = canvas.clientWidth;
  const height = canvas.clientHeight;
  if (!width) return;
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
  };

  const lines = legs.map((leg, i) => legLine(stops[i], stops[i + 1], leg));
  const { view, shows } = fit(lines.slice(board, exit).flat(), width, height);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  ctx.beginPath();
  for (const line of roads) if (line.some(shows)) trace(ctx, line, view);
  ctx.strokeStyle = colours.road;
  ctx.lineWidth = 1.5;
  ctx.stroke();

  // The part of the route before you get on and after you get off.
  ctx.beginPath();
  lines.forEach((line, i) => (i < board || i >= exit) && trace(ctx, line, view));
  ctx.globalAlpha = 0.3;
  ctx.strokeStyle = colours.ink;
  ctx.lineWidth = 4;
  ctx.stroke();
  ctx.globalAlpha = 1;

  const ride = lines.slice(board, exit);
  ctx.beginPath();
  ride.forEach((line) => trace(ctx, line, view));
  ctx.strokeStyle = colours.land;
  ctx.lineWidth = 14;
  ctx.stroke();

  // One stripe for each side of the bus.
  let next = 0;
  ctx.lineWidth = 4.5;
  for (const line of ride) {
    for (let k = 1; k < line.length; k++) {
      const { side } = pieces[next++];
      const [ax, ay] = view(line[k - 1]);
      const [bx, by] = view(line[k]);
      const size = Math.hypot(bx - ax, by - ay) || 1;
      const ox = (-(by - ay) / size) * 2.7;
      const oy = ((bx - ax) / size) * 2.7;
      for (const [name, sign] of [['left', -1], ['right', 1]]) {
        ctx.beginPath();
        ctx.moveTo(ax + ox * sign, ay + oy * sign);
        ctx.lineTo(bx + ox * sign, by + oy * sign);
        ctx.strokeStyle = side === name ? SUN : colours.shade;
        ctx.stroke();
      }
    }
  }

  const places = stops.map((s) => view(point(s)));
  for (let i = board; i <= exit; i++) {
    const end = i === board || i === exit;
    ctx.beginPath();
    ctx.arc(...places[i], end ? 7 : 2, 0, 7);
    ctx.fillStyle = end ? colours.ink : colours.land;
    ctx.fill();
    if (end) {
      ctx.strokeStyle = colours.land;
      ctx.lineWidth = 3;
      ctx.stroke();
    }
  }

  const between = [];
  for (let step = exit - board; step > 1; step = Math.ceil(step / 2)) {
    for (let i = board + step; i < exit; i += step) if (!between.includes(i)) between.push(i);
    if (step === 2) break;
  }
  const order = [board, exit].map((index) => ({ index, strong: true })).concat(between.slice(0, 3).map((index) => ({ index })));
  drawLabels(ctx, stops, places, order, colours, width, height);

  if (azimuth === null) return;
  const dx = Math.sin(azimuth * RAD);
  const dy = -Math.cos(azimuth * RAD);
  const reach = Math.min((width / 2 - 24) / Math.abs(dx), (height / 2 - 24) / Math.abs(dy));
  ctx.translate(width / 2 + dx * reach, height / 2 + dy * reach);
  ctx.fillStyle = ctx.strokeStyle = SUN;
  ctx.lineWidth = 3;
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
