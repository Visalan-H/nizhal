import { groupByNumber, plain, returnTrip, reversed, shortName } from './routes.js';
import { rideShade, sunPosition } from './sun.js';
import { allRoads, drawMap } from './map.js';
import { apart, hopAt, liveBuses, nearestStop, waysOf } from './live.js';
import { sunAhead, sunnySide, sunRuns } from './stop.js';
import { seats } from './draw.js';
import { distanceText, startHome } from './home.js';

const $ = (id) => document.getElementById(id);
const SAVED = 'nizhal-rides';
const RECENT_LIMIT = 3;
// Started in December 2026, but no stop list is published yet.
const TOO_NEW = ['170V', '63X', '114AX'];
const NEARBY = 3000; // Metres.
const LITTLE = 3; // Minutes of sun too few to compare.
const WARN_AT = 2; // Stops before the end of the ride.
const PHONE = 'phone'; // Stands for the bus id when the phone's place is enough.
const BACK_TO_NOW = 5 * 60000; // Time away after which the page returns to the current time.

let buses = new Map();
let trip = null; // { number, direction, board, exit }, or null before a bus is chosen.
let roads = [];
let recent = []; // The last trips, as { number, direction, board, exit, to }.
let hiddenAt = 0;
let live = true; // Follows the clock until the time or date is changed.
let home;
let riding = null; // The id of the live bus the rider is on.
let boarded = 0; // The stop where the ride began.
let located = false; // Whether the phone shared its place on this ride.
let warned = false;
let follower = 0;
let sound = null;
let lock = null; // Keeps the screen on during a ride.
let found = null; // What the finder last loaded: { live, labels, here }.

const directions = () => buses.get(trip.number) ?? [];
const current = () => directions()[trip.direction];

// Chennai time, whatever zone the phone is in.
const chennaiNow = () => new Date(Date.now() + 5.5 * 3600000).toISOString();
const startOf = (minute) => new Date(Date.parse(`${$('date').value}T00:00:00+05:30`) + minute * 60000);

function dateText() {
  const today = chennaiNow().slice(0, 10);
  if ($('date').value === today) return 'Today';
  return new Date(`${$('date').value}T00:00:00Z`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'UTC' });
}

function clockText(minute) {
  const hour = Math.floor(minute / 60);
  return `${hour % 12 || 12}:${String(minute % 60).padStart(2, '0')} ${hour < 12 ? 'am' : 'pm'}`;
}

function setNow() {
  const now = chennaiNow();
  live = true;
  $('date').value = now.slice(0, 10);
  $('time').value = Number(now.slice(11, 13)) * 60 + Number(now.slice(14, 16));
}

function ride(minute) {
  const { stops, times, legs } = current();
  const { board, exit } = trip;
  return rideShade(stops.slice(board, exit + 1), times.slice(board, exit + 1), legs.slice(board, exit), startOf(minute));
}

// The direction of a saved ride. A reversed one is not in the data, so it is made again.
function directionOf({ number, direction = 0, reversedFrom }) {
  const list = buses.get(number);
  if (!Number.isInteger(reversedFrom) || !list[reversedFrom]) return list[direction] ? direction : 0;
  const known = list.findIndex((way) => way.reversedFrom === reversedFrom);
  return known < 0 ? list.push(reversed(list[reversedFrom], reversedFrom)) - 1 : known;
}

function chooseBus(number, { direction = 0, board = 0, exit } = {}) {
  endRide();
  const last = buses.get(number)[direction].stops.length - 1;
  trip = { number, direction, board, exit: exit ?? last };
  // Holds the place of this trip in the list, so a later change replaces it.
  recent = [{ number }, ...recent];
  drawTrip();
}

// Keeps one trip for each bus and end stop. The current trip is the first.
function remember() {
  const { stops, reversedFrom } = current();
  const now = { ...trip, board: riding ? boarded : trip.board, to: stops.at(-1)[0], reversedFrom };
  recent = [now, ...recent.slice(1).filter(({ number, to }) => number !== now.number || to !== now.to)].slice(0, RECENT_LIMIT);
}

function save() {
  try {
    localStorage.setItem(SAVED, JSON.stringify({ recent, skip: $('skip').checked }));
  } catch {}
}

function drawDirections() {
  const list = directions();
  const main = document.createElement('optgroup');
  const short = document.createElement('optgroup');
  main.label = 'Main route';
  short.label = 'Fewer buses';
  const names = list.map((d) => `${d.stops[0][0]} to ${d.stops.at(-1)[0]}`);
  list.forEach(({ stops, trips }, i) => {
    const repeated = names.filter((n) => n === names[i]).length > 1;
    const via = repeated ? `, via ${stops[stops.length >> 1][0]}` : '';
    const count = trips ? ` (${trips} a day)` : '';
    (trips >= list[0].trips / 2 ? main : short).append(new Option(`${names[i]}${via}${count}`, i));
  });
  $('direction').replaceChildren(...[main, short].filter((group) => group.children.length));
  $('direction').value = trip.direction;
}

// Draws everything that depends on the bus, the stops or the date.
function drawTrip() {
  $('near-status').textContent = '';
  const { stops, times, estimated, reversedFrom } = current();
  $('note').hidden = !estimated;
  $('note').textContent = reversedFrom !== undefined
    ? 'Return route unconfirmed. Check the stops before you board.'
    : 'Estimated route. Only the main stops are known.';
  const options = stops.map((s, i) => new Option(s[0], i));
  drawDirections();
  $('trip-bus').textContent = trip.number;
  $('trip-to').textContent = shortName(stops[trip.exit][0]);
  $('direction-text').textContent = shortName(stops.at(-1)[0]);
  $('board').replaceChildren(...options.slice(0, -1));
  for (const id of ['exit', 'ride-exit']) {
    $(id).replaceChildren(...stops.map((s, i) => new Option(s[0], i)).slice(trip.board + 1));
    $(id).value = trip.exit;
  }
  $('board').value = trip.board;
  $('board-text').textContent = shortName(stops[trip.board][0]);
  $('exit-text').textContent = shortName(stops[trip.exit][0]);
  const minutes = times[trip.exit] - times[trip.board];
  $('calls-title').textContent = `${trip.exit - trip.board} stops, ${estimated ? 'about ' : ''}${minutes} min`;
  remember();
  save();
  drawAnswer();
}

// The closed options still show what the answer is for.
function drawOptions(minute) {
  const parts = [`From ${shortName(current().stops[trip.board][0])}`, live ? 'now' : clockText(minute)];
  if (dateText() !== 'Today') parts.push(dateText());
  if ($('skip').checked) parts.push("no ladies' seats");
  $('options-text').textContent = parts.join(', ');
}

function verdict({ sit, minutes }) {
  if (sit === 'dark') return ['Sit anywhere', 'The sun is down.'];
  if (sit === 'either') {
    return minutes.left + minutes.right < 1
      ? ['Either side', 'No sun from the side.']
      : ['Either side', 'Same sun on both sides.'];
  }
  if (sit === 'left' && $('skip').checked) {
    return ['Right aisle', 'The left may be reserved.'];
  }
  const other = sit === 'left' ? 'right' : 'left';
  const [less, more] = [Math.round(minutes[sit]), Math.round(minutes[other])];
  if (more < LITTLE) return [`Sit ${sit}`, 'Almost no side sun.'];
  return [`Sit ${sit}`, more > less ? less ? `${less} min of sun, not ${more}.` : `No sun. The other side gets ${more} min.` : 'Weaker sun on this side.'];
}

const sunnyOf = (sit) => ({ left: 'right', right: 'left' })[sit] ?? '';
const seatsFor = (sit) => seats(sunnyOf(sit), sit === 'left' && $('skip').checked);

// The answer in a few words, for a list of buses.
function shadeOf({ number, direction, board = 0, exit, minutes = 0 }) {
  const { stops, times, legs } = buses.get(number)[direction];
  const end = exit ?? stops.length - 1;
  const start = new Date(Date.now() + minutes * 60000);
  const result = rideShade(stops.slice(board, end + 1), times.slice(board, end + 1), legs.slice(board, end), start);
  const { sit, minutes: sun } = result;
  const answer = { sit, title: verdict(result)[0], sunny: sunnyOf(sit) };
  if (sit === 'dark') return { ...answer, label: 'Any', note: 'Sun is down' };
  if (sit === 'either') return { ...answer, label: 'Either', note: 'Same sun' };
  if (sit === 'left' && $('skip').checked) return { ...answer, label: 'Right aisle', note: 'Left may be reserved', aisle: true };
  const [less, more] = [Math.round(sun[sit]), Math.round(sun[answer.sunny])];
  const some = less ? `${less}\u00a0min of sun` : 'No sun';
  const note = more < LITTLE ? 'Almost no sun' : more > less ? some : 'Weaker sun';
  return { ...answer, label: sit === 'left' ? 'Left' : 'Right', note };
}

function drawAnswer() {
  const minute = Number($('time').value);
  const result = ride(minute);
  const [title, reason] = verdict(result);
  $('clock').textContent = clockText(minute);
  $('time').setAttribute('aria-valuetext', `${clockText(minute)}, ${title}`);
  $('date-text').textContent = dateText();
  $('now').hidden = live;
  drawOptions(minute);
  // Same words must not be written again, or screen readers repeat them.
  if ($('title').textContent !== title) $('title').textContent = title;
  if ($('reason').textContent !== reason) $('reason').textContent = reason;
  $('seats').replaceChildren(seatsFor(result.sit));
  if (riding) drawRide(result, title, reason);
  drawCalls(result, minute);
  drawRoute(result, minute);
}

function drawRoute({ pieces }, minute) {
  const { stops, times, legs } = current();
  const { board, exit } = trip;
  const middle = minute + (times[exit] - times[board]) / 2;
  const sun = sunPosition(startOf(middle), stops[board][1], stops[board][2]);
  drawMap($('map'), { stops, legs, roads, board, exit, pieces, azimuth: sun.elevation > 0 ? sun.azimuth : null });
}

function drawRide({ sit, pieces }, title, reason) {
  const { stops, times } = current();
  const { board, exit } = trip;
  const left = exit - board;
  $('ride-bus').textContent = trip.number;
  $('ride-place').textContent = `near ${shortName(stops[board][0])}`;
  $('ride-seats').replaceChildren(seatsFor(sit));
  if ($('ride-title').textContent !== title) $('ride-title').textContent = title;
  const seated = sit === 'right' || (sit === 'left' && !$('skip').checked);
  $('ride-next').textContent = seated ? sunAhead(sunRuns(times.slice(board, exit + 1), pieces), sit) : reason;
  $('ride-left').textContent = left === 1 ? 'Next stop is yours' : `${left} stops left`;
  $('ride-minutes').textContent = `${times[exit] - times[board]} min`;
  $('ride-progress').max = exit - boarded;
  $('ride-progress').value = board - boarded;
  $('ride-exit-text').textContent = stops[exit][0];
  $('warn').disabled = !located;
  $('warn-note').textContent = located ? 'Keep this screen open' : 'Needs your location';
}

function drawCalls({ pieces }, minute) {
  const { stops, times } = current();
  const { board, exit } = trip;
  let before = '';
  $('calls').replaceChildren(...stops.map(([name], i) => {
    const riding = i >= board && i < exit;
    const side = riding ? sunnySide(pieces, i - board) : '';
    const item = document.createElement('li');
    const time = document.createElement('time');
    const rail = document.createElement('span');
    const stop = document.createElement('strong');
    const note = document.createElement('small');
    item.className = i < board || i > exit ? 'off' : `sun-${side}`;
    if (i === board || i === exit) item.classList.add('end');
    time.textContent = clockText((minute + times[i] - times[board] + 1440) % 1440);
    rail.className = 'rail';
    stop.textContent = name;
    if (i === exit) note.textContent = 'Get off';
    else if (riding && side !== before) note.textContent = side === 'none' ? 'Shade on both' : `Sun on ${side}`;
    before = side;
    item.append(time, rail, stop, note);
    return item;
  }));
}

// Null when the phone does not share its place. Browsers only share it with https pages.
function myPlace() {
  if (!window.isSecureContext || !navigator.geolocation) return Promise.resolve(null);
  return new Promise((resolve) => {
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => resolve([coords.latitude, coords.longitude]),
      () => resolve(null),
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 20000 },
    );
  });
}

// Starts the trip at the stop closest to the rider.
async function boardNearby() {
  const say = (text) => ($('near-status').textContent = text);
  say('Looking for your nearest stop');
  const here = await myPlace();
  if (riding) return;
  if (!here) return say('No location. Pick your stop.');
  const { stops } = current();
  const { stop, metres } = nearestStop(stops, here);
  if (metres > NEARBY) return say('This route has no stop near you.');
  if (stop === stops.length - 1) return say('This is the last stop. Tap the arrows at the top for the return trip.');
  trip.board = stop;
  if (trip.exit <= stop) trip.exit = stops.length - 1;
  drawTrip();
  say(`Get on at ${stops[stop][0]}, ${distanceText(metres)}.`);
}

// The phone's own place is enough to start a ride. Without it, the rider picks a live bus.
async function board() {
  $('near-status').textContent = 'Finding you on the road';
  const here = await myPlace();
  if (document.body.dataset.page !== 'bus') return;
  $('near-status').textContent = '';
  if (!here) return openFinder();
  const hop = hopAt(current(), here, trip.board) ?? hopAt(current(), here);
  if (hop === null) {
    $('near-status').textContent = `You are not on the ${trip.number} road. Check the bus, or wait at the stop.`;
    return;
  }
  if (hop >= trip.exit) {
    $('near-status').textContent = 'You are past your stop. Tap the arrows at the top if you go the other way.';
    return;
  }
  startRide(PHONE, trip, hop, true);
}

async function openFinder() {
  const mine = (found = {});
  $('finder-title').textContent = `Which ${trip.number} are you on?`;
  $('finder-status').textContent = 'Looking for live buses';
  $('finder-list').replaceChildren();
  $('plate').value = '';
  $('finder').showModal();
  try {
    const [live, labels, here] = await Promise.all([liveBuses(), load('live'), myPlace()]);
    if (found !== mine) return;
    found = { live, labels, here };
    drawFinder();
  } catch (error) {
    console.error(error);
    if (found === mine) $('finder-status').textContent = 'No live buses now. Close this and pick your stop.';
  }
}

function drawFinder() {
  const { live, labels, here } = found;
  if (!live) return;
  const plate = plain($('plate').value);
  const typed = plate.length > 2;
  const far = (bus) => (here ? apart(bus.place, here) : 0);
  const rows = live
    .filter((bus) => buses.has(bus.number))
    .filter((bus) => (typed ? plain(bus.id).includes(plate) : bus.number === trip.number && far(bus) < NEARBY))
    .sort((a, b) => far(a) - far(b))
    .slice(0, here || typed ? 3 : undefined)
    // The feed can have a bus on the wrong route, so the number on screen stays a choice.
    .flatMap((bus) => (bus.number === trip.number ? [bus] : [{ ...bus, number: trip.number, label: undefined }, bus]))
    .flatMap((bus) => waysOf(buses.get(bus.number), labels[bus.number], bus).map((way) => ({ bus, ...way })));
  const others = [...new Set(rows.map(({ bus }) => bus.number))].filter((number) => number !== trip.number);
  // Without a place to sort by, the direction on screen comes first, in the order of its stops.
  if (!here) rows.sort((a, b) => (b.bus.number === trip.number) - (a.bus.number === trip.number) || (b.direction === trip.direction) - (a.direction === trip.direction) || a.direction - b.direction || a.hop - b.hop);
  $('finder-list').replaceChildren(...rows.map((row) => finderRow(row, here, others.length > 0)));
  $('finder-title').textContent = others.length ? 'What does the board on the bus say?' : `Which ${trip.number} are you on?`;
  if (others.length) $('finder-status').textContent = `Live data for ${plate} says ${others.join(' or ')}. It can be wrong.`;
  else if (rows.length) $('finder-status').textContent = here || typed ? '' : 'Pick the one at your stop.';
  else if (typed) $('finder-status').textContent = `No live bus has ${plate} on it.`;
  else $('finder-status').textContent = `No live ${trip.number} ${here ? 'near you' : 'running'} now.`;
}

function finderRow({ bus, direction, hop }, here, mixed) {
  const { stops } = buses.get(bus.number)[direction];
  const row = document.createElement('button');
  const name = document.createElement('b');
  const to = document.createElement('strong');
  const where = document.createElement('small');
  const minutes = Math.round(bus.age / 60);
  row.type = 'button';
  name.textContent = bus.id;
  to.textContent = `${mixed ? `${bus.number} to` : 'To'} ${shortName(stops.at(-1)[0])}`;
  where.textContent = [
    stops[hop][0],
    here && distanceText(apart(bus.place, here)),
    minutes > 2 && `${minutes}\u00a0min ago`,
  ].filter(Boolean).join(', ');
  row.append(name, to, where);
  row.addEventListener('click', () => {
    startRide(bus.id, { number: bus.number, direction }, hop, false);
    $('finder').close();
  });
  return row;
}

function startRide(id, { number, direction }, hop, byPhone) {
  const same = trip.number === number && trip.direction === direction;
  const { exit } = trip;
  if (!same) chooseBus(number, { direction });
  const board = hop;
  const way = current();
  endRide();
  riding = id;
  boarded = board;
  located = byPhone;
  trip = { ...trip, board, exit: same && exit > board ? exit : way.stops.length - 1 };
  warned = trip.exit - board <= WARN_AT;
  // Browsers let a page make sound later only if it starts here, on a tap.
  sound ??= window.AudioContext ? new AudioContext() : null;
  sound?.resume();
  follower = setInterval(followRide, located ? 20000 : 60000);
  keepScreenOn();
  setNow();
  drawTrip();
  drawPage();
}

async function keepScreenOn() {
  const mine = await navigator.wakeLock?.request('screen').catch(() => null);
  if (riding) lock = mine;
  else mine?.release();
}

function endRide() {
  riding = null;
  clearInterval(follower);
  lock?.release();
  lock = null;
  $('ride-alert').textContent = '';
}

function warnBeforeStop() {
  const left = trip.exit - trip.board;
  if (warned || !located || !$('warn').checked || left > WARN_AT) return;
  warned = true;
  $('ride-alert').textContent = 'Get ready. Your stop is close.';
  navigator.vibrate?.([400, 200, 400, 200, 400]);
  if (!sound) return;
  for (const at of [0, 0.5, 1]) {
    const beep = sound.createOscillator();
    beep.frequency.value = 880;
    beep.connect(sound.destination);
    beep.start(sound.currentTime + at);
    beep.stop(sound.currentTime + at + 0.25);
  }
}

// Moves the start of the ride along with the bus. A failed lookup leaves it where it was.
async function followRide() {
  const id = riding;
  const mine = await myPlace();
  const here = mine ?? (await liveBuses().catch(() => [])).find((bus) => bus.id === id)?.place;
  if (!here || riding !== id) return;
  located = Boolean(mine);
  const hop = hopAt(current(), here, trip.board);
  if (hop === null) return;
  if (hop >= trip.exit) return stopRide();
  if (hop !== trip.board) {
    trip.board = hop;
    drawTrip();
  }
  warnBeforeStop();
}

function stopRide() {
  endRide();
  trip.board = boarded;
  drawTrip();
  drawPage();
}

// Each page has its own step in the browser history, so the phone's back button works.
function drawPage() {
  if (history.state?.page === 'bus' && !trip) history.replaceState({}, '');
  const step = history.state ?? {};
  const onBus = step.page === 'bus';
  const page = onBus ? (riding ? 'ride' : 'bus') : step.page ?? 'home';
  if (document.body.dataset.page !== page) scrollTo(0, 0);
  document.body.dataset.page = page;
  $('resume').hidden = !riding;
  $('resume').textContent = `On the ${trip?.number}. Back to your ride`;
  if (onBus) return drawAnswer();
  setNow();
  home.draw(step);
}

function go(step) {
  history.pushState(step, '');
  drawPage();
  // Keyboard and screen reader users go on from the top of the new page.
  if (step.page !== 'search') $('main').focus({ preventScroll: true });
}

function openBus(ride) {
  chooseBus(ride.number, ride);
  setNow();
  document.querySelectorAll('.plan details').forEach((part) => (part.open = false));
  go({ page: 'bus' });
}

function listenToFinder() {
  $('ride').addEventListener('click', board);
  $('ride-end').addEventListener('click', stopRide);
  $('ride-exit').addEventListener('change', (e) => {
    trip.exit = Number(e.target.value);
    warned = trip.exit - trip.board <= WARN_AT;
    $('ride-alert').textContent = '';
    drawTrip();
  });
  $('plate').addEventListener('input', drawFinder);
  $('finder-close').addEventListener('click', () => $('finder').close());
  $('finder').addEventListener('click', (e) => e.target === $('finder') && $('finder').close());
  $('finder').addEventListener('close', () => (found = null));
}

const missing = (typed) => (TOO_NEW.includes(plain(typed))
  ? `Bus ${typed.toUpperCase()} is new or just changed. Its stops are not published yet.`
  : `Nothing found for ${typed}.`);

function listen() {
  listenToFinder();
  $('near').addEventListener('click', boardNearby);
  $('back').addEventListener('click', () => history.back());
  $('resume').addEventListener('click', () => go({ page: 'bus' }));
  addEventListener('popstate', drawPage);
  $('direction').addEventListener('change', (e) => {
    const direction = Number(e.target.value);
    endRide();
    trip = { ...trip, direction, board: 0, exit: directions()[direction].stops.length - 1 };
    drawTrip();
  });
  $('board').addEventListener('change', (e) => {
    endRide();
    trip.board = Number(e.target.value);
    if (trip.exit <= trip.board) trip.exit = current().stops.length - 1;
    drawTrip();
  });
  $('exit').addEventListener('change', (e) => {
    trip.exit = Number(e.target.value);
    drawTrip();
  });
  $('swap').addEventListener('click', () => {
    $('swap').classList.toggle('turned');
    endRide();
    trip = { ...trip, ...returnTrip(directions(), trip) };
    drawTrip();
  });
  $('skip').addEventListener('change', () => {
    save();
    drawAnswer();
  });
  $('time').addEventListener('input', () => {
    live = false;
    endRide();
    drawAnswer();
  });
  $('date').addEventListener('change', () => {
    if (!$('date').value) $('date').value = chennaiNow().slice(0, 10);
    live = false;
    endRide();
    drawAnswer();
  });
  $('now').addEventListener('click', () => {
    refreshNow();
    $('time').focus();
  });
  const options = document.querySelector('.options');
  options.addEventListener('toggle', () => options.open && options.scrollIntoView({ block: 'nearest' }));
  const redrawMap = () => {
    if (!trip) return;
    const minute = Number($('time').value);
    drawRoute(ride(minute), minute);
  };
  const resized = new ResizeObserver(redrawMap);
  resized.observe($('map'));
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', redrawMap);
  document.fonts?.ready.then(redrawMap);
  setInterval(() => live && !document.hidden && refreshNow(), 60000);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) hiddenAt = Date.now();
    else if (riding) {
      keepScreenOn();
      refreshNow();
      followRide();
    }
    else if (live || Date.now() - hiddenAt > BACK_TO_NOW) refreshNow();
  });
}

function refreshNow() {
  setNow();
  if (history.state?.page === 'bus') drawAnswer();
  else {
    home.draw(history.state ?? {});
    home.refresh();
  }
}

// Drops saved rides that the data no longer has.
function savedRides() {
  try {
    const { recent: rides, skip } = JSON.parse(localStorage.getItem(SAVED));
    $('skip').checked = Boolean(skip);
    return rides.filter(({ number }) => buses.has(number))
      .map((ride) => ({ ...ride, direction: directionOf(ride) }))
      .filter(({ number, direction, board, exit, to }) => {
        const { stops } = buses.get(number)[direction];
        return stops.at(-1)[0] === to && board >= 0 && board < exit && exit < stops.length;
      });
  } catch {
    return [];
  }
}

async function load(name) {
  const response = await fetch(`data/${name}.json`);
  if (!response.ok) throw new Error(`${name}: ${response.status}`);
  return response.json();
}

try {
  const [stops, routes, legs] = await Promise.all(['stops', 'routes', 'legs'].map(load));
  buses = groupByNumber(stops, routes, legs);
  roads = allRoads(stops, legs);
  recent = savedRides();
  trip = recent[0] ? { ...recent[0] } : null;
  setNow();
  if (trip) drawTrip();
  let labels;
  home = startHome({
    stops,
    buses,
    openBus,
    go,
    back: () => history.back(),
    missing,
    recent: () => recent,
    shade: shadeOf,
    place: myPlace,
    feed: async () => ({ live: await liveBuses(), labels: (labels ??= await load('live')) }),
  });
  listen();
  drawPage();
} catch (error) {
  console.error(error);
  $('board-list').textContent = 'Routes did not load. Check your connection, then reload the page.';
}
