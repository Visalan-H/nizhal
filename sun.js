// Which side of a bus gets the sun. Angles are in degrees, bearings clockwise from north.

const RAD = Math.PI / 180;
const wrap = (deg) => ((deg % 360) + 360) % 360;

// Below this share of full side-on light, the sun is overhead or straight ahead.
const NOTICEABLE = 0.17;
// Below this gap in average light, both sides feel the same.
const SAME = 0.08;

export function sunPosition(date, lat, lon) {
  const days = date.getTime() / 86400000 + 2440587.5 - 2451545;
  const anomaly = (357.5291 + 0.98560028 * days) * RAD;
  const centre = 1.9148 * Math.sin(anomaly) + 0.02 * Math.sin(2 * anomaly);
  const longitude = (280.4665 + 0.98564736 * days + centre) * RAD;
  const tilt = 23.4393 * RAD;
  const declination = Math.asin(Math.sin(tilt) * Math.sin(longitude));
  const ascension = Math.atan2(Math.cos(tilt) * Math.sin(longitude), Math.cos(longitude));
  const hour = (280.46062 + 360.98564737 * days + lon) * RAD - ascension;
  const phi = lat * RAD;
  const elevation = Math.asin(
    Math.sin(phi) * Math.sin(declination) + Math.cos(phi) * Math.cos(declination) * Math.cos(hour),
  );
  const azimuth = Math.atan2(
    Math.sin(hour),
    Math.cos(hour) * Math.sin(phi) - Math.tan(declination) * Math.cos(phi),
  );
  return { azimuth: wrap(azimuth / RAD + 180), elevation: elevation / RAD };
}

// stops: [name, lat, lon]. times: minutes from the first stop. start: Date at stops[0].
// legs: the road from each stop to the next, as [bearing, metres, bearing, metres, ...].
export function rideShade(stops, times, legs, start) {
  const pieces = [];
  const total = { left: 0, right: 0, day: 0, all: 0 };
  const minutes = { left: 0, right: 0 };
  let x = 0;
  let y = 0;

  legs.forEach((leg, i) => {
    const hop = times[i + 1] - times[i];
    const road = leg.reduce((sum, value, k) => (k % 2 ? sum + value : sum), 0);
    const middle = (times[i] + times[i + 1]) / 2 - times[0];
    const sun = sunPosition(new Date(start.getTime() + middle * 60000), stops[i][1], stops[i][2]);
    const flat = Math.cos(sun.elevation * RAD);
    total.all += hop;
    for (let k = 0; k < leg.length; k += 2) {
      const length = (hop * leg[k + 1]) / road;
      let side = 'none';
      if (sun.elevation > 0) {
        const angle = (sun.azimuth - leg[k]) * RAD;
        const light = flat * Math.sin(angle);
        total.day += length;
        total[light > 0 ? 'right' : 'left'] += Math.abs(light) * length;
        x += light * length;
        y += flat * Math.cos(angle) * length;
        if (Math.abs(light) > NOTICEABLE) {
          side = light > 0 ? 'right' : 'left';
          minutes[side] += length;
        }
      }
      pieces.push({ hop: i, length, side });
    }
  });

  const gap = total.all ? (total.right - total.left) / total.all : 0;
  let sit = gap > 0 ? 'left' : 'right';
  if (Math.abs(gap) < SAME) sit = 'either';
  if (!total.day) sit = 'dark';
  return { sit, minutes, total: total.all, pieces, sunAngle: wrap(Math.atan2(x, y) / RAD) };
}
