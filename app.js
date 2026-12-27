import { findBuses, groupByNumber, plain, returnTrip, reversed, shortName } from './routes.js';
import { rideShade, sunPosition } from './sun.js';
import { allRoads, drawMap } from './map.js';
import { apart, hopAt, liveBuses, nearestStop, waysOf } from './live.js';
import { sunnySide, sunRuns } from './stop.js';
import { drawRoad, seats } from './draw.js';
import { distanceText, startHome } from './home.js';

const $ = (id) => document.getElementById(id);
const SAVED = 'nizhal-trip-2';
const FIRST_VISIT = { number: '29C' };
const RECENT_LIMIT = 5;
// Started in December 2026, but no stop list is published yet.
const TOO_NEW = ['170V', '63X', '114AX'];
const NEARBY = 3000; // Metres.
const LITTLE = 3; // Minutes of sun too few to compare.
const WARN_AT = 2; // Stops before the end of the ride.
const BACK_TO_NOW = 5 * 60000; // Time away after which the page returns to the current time.

let buses = new Map();
let trip = { number: '', direction: 0, board: 0, exit: 0 };
let roads = [];
let recent = [];
let hiddenAt = 0;
let live = true; // Follows the clock until the time or date is changed.
let active = -1;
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

function chooseBus(number, saved = {}) {
  endRide();
  const list = buses.get(number);
  if (Number.isInteger(saved.reversedFrom) && list[saved.reversedFrom]) {
    const source = list[saved.reversedFrom];
    saved.direction = list.push(reversed(source, saved.reversedFrom)) - 1;
  }
  const direction = list[saved.direction] ? saved.direction : 0;
  trip = { number, direction, board: 0, exit: list[direction].stops.length - 1 };
  const known = saved.direction === direction && saved.board < saved.exit && saved.exit <= trip.exit;
  if (known) Object.assign(trip, { board: saved.board, exit: saved.exit });
  recent = [number, ...recent.filter((n) => n !== number)].slice(0, RECENT_LIMIT);
  $('number').value = number;
  fitNumber();
  closeMatches();
  drawTrip();
}

function save() {
  try {
    localStorage.setItem(SAVED, JSON.stringify({ ...trip, board: riding ? boarded : trip.board, reversedFrom: current().reversedFrom, recent, skip: $('skip').checked }));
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
  $('route-title').textContent = `${estimated ? 'About ' : ''}${minutes} min to ${shortName(stops[trip.exit][0])}`;
  $('calls-title').textContent = `All ${stops.length} stops`;
  save();
  drawAnswer();
}

// The closed options still show another day or skipped seats. The road shows the stops.
function drawOptions() {
  const changes = [];
  if (dateText() !== 'Today') changes.push(dateText());
  if ($('skip').checked) changes.push("No ladies' seats");
  $('options-text').textContent = changes.join('. ') || 'Stops and day';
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
  return [`Sit ${sit}`, more > less ? `${less} min of sun, not ${more}.` : 'Weaker sun on this side.'];
}

const sunnyOf = (sit) => ({ left: 'right', right: 'left' })[sit] ?? '';
const seatsFor = (sit) => seats(sunnyOf(sit), sit === 'left' && $('skip').checked);

// The answer in a few words, for one line of the stop page.
function shadeOf({ number, direction, board, minutes = 0 }) {
  const { stops, times, legs } = buses.get(number)[direction];
  const start = new Date(Date.now() + minutes * 60000);
  const { sit, minutes: sun } = rideShade(stops.slice(board), times.slice(board), legs.slice(board), start);
  const sunny = sunnyOf(sit);
  if (sit === 'dark') return { label: 'Any', note: 'Sun is down', sunny };
  if (sit === 'either') return { label: 'Either', note: 'Same sun', sunny };
  if (sit === 'left' && $('skip').checked) return { label: 'Right aisle', note: 'Left may be reserved', sunny, aisle: true };
  const [less, more] = [Math.round(sun[sit]), Math.round(sun[sunny])];
  const note = more < LITTLE ? 'Almost no sun' : more > less ? `${less} min sun` : 'Weaker sun';
  return { label: sit === 'left' ? 'Left' : 'Right', note, sunny };
}

function drawAnswer() {
  const minute = Number($('time').value);
  const result = ride(minute);
  const [title, reason] = verdict(result);
  $('clock').textContent = clockText(minute);
  $('time').setAttribute('aria-valuetext', `${clockText(minute)}, ${title}`);
  $('date-text').textContent = dateText();
  $('now').hidden = live;
  drawOptions();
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
  drawRoad($('road'), current(), trip, sunRuns(times.slice(board, exit + 1), pieces));
  const middle = minute + (times[exit] - times[board]) / 2;
  const sun = sunPosition(startOf(middle), stops[board][1], stops[board][2]);
  drawMap($('map'), { stops, legs, roads, board, exit, pieces, azimuth: sun.elevation > 0 ? sun.azimuth : null });
}

function nextSun([now, ...later]) {
  const turn = later.find(({ side, from, to }) => side !== 'none' && side !== now.side && to - from > 1);
  if (now.side === 'none') return turn ? `Sun on the ${turn.side} in ${turn.from} min` : 'No more side sun';
  return turn ? `Sun moves ${turn.side} in ${turn.from} min` : `Sun stays on the ${now.side}`;
}

function drawRide({ sit, pieces }, title, reason) {
  const { stops, times } = current();
  const { board, exit } = trip;
  const left = exit - board;
  $('ride-bus').textContent = trip.number;
  $('ride-place').textContent = `Near ${stops[board][0]}`;
  $('ride-seats').replaceChildren(seatsFor(sit));
  if ($('ride-title').textContent !== title) $('ride-title').textContent = title;
  $('ride-next').textContent = sit === 'dark' ? reason : nextSun(sunRuns(times.slice(board, exit + 1), pieces));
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
  if (!here) return say('No location. Pick your stop below.');
  const { stops } = current();
  const { stop, metres } = nearestStop(stops, here);
  if (metres > NEARBY) return say('This route has no stop near you.');
  if (stop === stops.length - 1) return say('This is the last stop. Tap the arrows for the return trip.');
  trip.board = stop;
  if (trip.exit <= stop) trip.exit = stops.length - 1;
  drawTrip();
  say(`Get on at ${stops[stop][0]}, ${distanceText(metres)}.`);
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
  if (others.length) $('finder-status').textContent = `Live data says ${others.join(' or ')}, but it can be wrong. Check the board on the bus.`;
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
  row.addEventListener('click', () => startRide(bus, direction, hop));
  return row;
}

function startRide(bus, direction, hop) {
  const { here } = found;
  const same = trip.number === bus.number && trip.direction === direction;
  const { exit } = trip;
  if (trip.number !== bus.number) chooseBus(bus.number);
  const way = directions()[direction];
  // The phone knows its place better than the feed does.
  const board = (here && hopAt(way, here)) ?? hop;
  endRide();
  riding = bus.id;
  boarded = board;
  located = Boolean(here);
  trip = { ...trip, direction, board, exit: same && exit > board ? exit : way.stops.length - 1 };
  warned = trip.exit - board <= WARN_AT;
  // Browsers let a page make sound later only if it starts here, on a tap.
  sound ??= window.AudioContext ? new AudioContext() : null;
  sound?.resume();
  follower = setInterval(followRide, located ? 20000 : 60000);
  keepScreenOn();
  setNow();
  drawTrip();
  $('finder').close();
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

// The bus page has its own step in the browser history, so the phone's back button returns to the stop.
function drawPage() {
  const onBus = history.state?.page === 'bus';
  const page = onBus ? (riding ? 'ride' : 'bus') : 'home';
  if (document.body.dataset.page !== page) scrollTo(0, 0);
  document.body.dataset.page = page;
  $('back').textContent = home.stopName() ?? 'All buses';
  $('resume').hidden = !riding;
  $('resume').textContent = `On the ${trip.number}. Back to your ride`;
  if (onBus) return drawAnswer();
  setNow();
  home.draw();
}

function openPage() {
  if (history.state?.page !== 'bus') history.pushState({ page: 'bus' }, '');
  drawPage();
}

function openBus({ number, direction, board }) {
  const exit = direction === undefined ? undefined : buses.get(number)[direction].stops.length - 1;
  chooseBus(number, { direction, board, exit });
  setNow();
  openPage();
}

function listenToFinder() {
  $('ride').addEventListener('click', openFinder);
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

function matchRow(number) {
  const row = document.createElement('div');
  const name = document.createElement('b');
  const route = document.createElement('span');
  const { stops } = buses.get(number)[0];
  row.setAttribute('role', 'option');
  row.id = `bus-${plain(number)}`;
  row.dataset.number = number;
  name.textContent = number;
  route.textContent = `${stops[0][0]} to ${stops.at(-1)[0]}`;
  row.append(name, route);
  return row;
}

function openMatches(found, heading) {
  active = -1;
  $('number').removeAttribute('aria-activedescendant');
  $('matches').replaceChildren(...found.map(matchRow));
  $('matches').setAttribute('role', 'listbox');
  $('matches').setAttribute('aria-label', heading ?? 'Matching buses');
  if (heading && found.length) {
    const title = document.createElement('p');
    title.textContent = heading;
    $('matches').prepend(title);
  }
  $('matches').scrollTop = 0;
  $('matches').hidden = !found.length;
  $('number').setAttribute('aria-expanded', String(found.length > 0));
}

function showNote(text) {
  const note = document.createElement('p');
  note.setAttribute('role', 'status');
  note.textContent = text;
  $('matches').replaceChildren(note);
  $('matches').hidden = false;
}

function closeMatches() {
  $('matches').hidden = true;
  $('number').setAttribute('aria-expanded', 'false');
  $('number').removeAttribute('aria-activedescendant');
}

function fitNumber() {
  $('number').classList.toggle('long', $('number').value.length > 4);
}

const missing = (typed) => (TOO_NEW.includes(plain(typed))
  ? `Bus ${typed.toUpperCase()} is new or just changed. Its stops are not published yet.`
  : `Nothing found for ${typed}.`);

function onType() {
  const typed = $('number').value.trim();
  fitNumber();
  const found = findBuses(buses, typed);
  openMatches(found);
  if (typed && !found.length) showNote(missing(typed));
}

const rows = () => [...$('matches').querySelectorAll('[role=option]')];

function moveActive(step) {
  const items = rows();
  if (!items.length) return;
  active = active < 0 && step < 0 ? items.length - 1 : (active + step + items.length) % items.length;
  items.forEach((item, i) => item.setAttribute('aria-selected', String(i === active)));
  items[active].scrollIntoView({ block: 'nearest' });
  $('number').setAttribute('aria-activedescendant', items[active].id);
}

function listenToNumber() {
  const box = $('number');
  box.addEventListener('input', onType);
  // An empty box shows the recent buses, ready for a new number.
  box.addEventListener('focus', () => {
    box.value = '';
    fitNumber();
    openMatches(recent, 'Recent buses');
  });
  box.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      moveActive(e.key === 'ArrowDown' ? 1 : -1);
    } else if (e.key === 'Enter') {
      const row = rows()[active] ?? (box.value.trim() ? rows()[0] : null);
      if (row) chooseBus(row.dataset.number);
      box.blur();
    } else if (e.key === 'Escape') {
      box.value = '';
      box.blur();
    }
  });
  box.addEventListener('blur', () => {
    const exact = findBuses(buses, box.value, 1)[0];
    if (exact && exact !== trip.number && plain(exact) === plain(box.value)) chooseBus(exact);
    box.value = trip.number;
    fitNumber();
    closeMatches();
  });
  // Keeps focus in the box, so blur does not close the list before the click lands.
  $('matches').addEventListener('mousedown', (e) => e.preventDefault());
  $('matches').addEventListener('click', (e) => {
    const row = e.target.closest('[role=option]');
    if (!row) return;
    chooseBus(row.dataset.number);
    box.blur();
  });
}

function listen() {
  listenToNumber();
  listenToFinder();
  $('near').addEventListener('click', boardNearby);
  $('back').addEventListener('click', () => history.back());
  $('resume').addEventListener('click', openPage);
  addEventListener('popstate', () => {
    drawPage();
    if (history.state?.page !== 'bus') home.refresh();
  });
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
    const minute = Number($('time').value);
    drawRoute(ride(minute), minute);
  };
  const resized = new ResizeObserver(redrawMap);
  resized.observe($('map'));
  resized.observe($('road'));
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
  else home.refresh();
}

function savedTrip() {
  try {
    const saved = JSON.parse(localStorage.getItem(SAVED));
    if (buses.has(saved?.number)) return saved;
  } catch {}
  return FIRST_VISIT;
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
  const saved = savedTrip();
  recent = (saved.recent ?? []).filter((number) => buses.has(number));
  $('skip').checked = Boolean(saved.skip);
  setNow();
  chooseBus(saved.number, saved);
  let labels;
  home = startHome({
    stops,
    buses,
    openBus,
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
  $('stop-name').textContent = 'Routes did not load';
  $('stop-note').textContent = 'Check your connection, then reload the page.';
}
