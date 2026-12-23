import { findBuses, groupByNumber, plain, returnTrip, reversed } from './routes.js';
import { rideShade, sunPosition } from './sun.js';
import { allRoads, drawMap } from './map.js';

const $ = (id) => document.getElementById(id);
const SAVED = 'nizhal-trip-2';
const FIRST_VISIT = { number: '29C' };
const RECENT_LIMIT = 5;
// Started in December 2026, but no stop list is published yet.
const TOO_NEW = ['170V', '63X', '114AX'];
const BACK_TO_NOW = 5 * 60000; // Time away after which the page returns to the current time.

let buses = new Map();
let trip = { number: '', direction: 0, board: 0, exit: 0 };
let roads = [];
let recent = [];
let hiddenAt = 0;
let live = true; // Follows the clock until the time or date is changed.
let active = -1;

const directions = () => buses.get(trip.number) ?? [];
const current = () => directions()[trip.direction];

// Chennai time, whatever zone the phone is in.
const chennaiNow = () => new Date(Date.now() + 5.5 * 3600000).toISOString();
const startOf = (minute) => new Date(Date.parse(`${$('date').value}T00:00:00+05:30`) + minute * 60000);

const shortName = (stop) => stop.replace(/ Bus (Terminus|Terminal)$/i, ' B.T.').replace(/ Bus Stand$/i, ' B.S.');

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
    localStorage.setItem(SAVED, JSON.stringify({ ...trip, reversedFrom: current().reversedFrom, recent, skip: $('skip').checked }));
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
  const { stops, times, estimated, reversedFrom } = current();
  $('note').hidden = !estimated;
  $('note').textContent = reversedFrom !== undefined
    ? 'Return route unconfirmed. Check the stops before you board.'
    : 'Estimated route. Only the main stops are known.';
  const options = stops.map((s, i) => new Option(s[0], i));
  drawDirections();
  $('direction-text').textContent = shortName(stops.at(-1)[0]);
  $('board').replaceChildren(...options.slice(0, -1));
  $('exit').replaceChildren(...stops.map((s, i) => new Option(s[0], i)).slice(trip.board + 1));
  $('board').value = trip.board;
  $('exit').value = trip.exit;
  $('board-text').textContent = shortName(stops[trip.board][0]);
  $('exit-text').textContent = shortName(stops[trip.exit][0]);
  $('route-title').textContent = `${trip.number} to ${shortName(stops.at(-1)[0])}`;
  const minutes = times[trip.exit] - times[trip.board];
  $('summary').textContent = `${trip.exit - trip.board + 1} stops · ${minutes} min${estimated ? ' · Estimated route' : ''}`;
  save();
  drawDay();
  drawAnswer();
}

function drawDay() {
  const spans = [];
  const { min, max } = $('time');
  for (let minute = Number(min); minute < Number(max); minute += 15) {
    const { sit } = ride(minute);
    if (spans.at(-1)?.sit === sit) spans.at(-1).size++;
    else spans.push({ sit, size: 1 });
  }
  const words = { left: 'Left', right: 'Right', either: 'Any', dark: 'Dark' };
  const total = spans.reduce((sum, s) => sum + s.size, 0);
  $('day').innerHTML = spans
    .map((s) => `<span class="on-${s.sit}" style="flex:${s.size} 0 0">${s.size / total > 0.11 ? words[s.sit] : ''}</span>`)
    .join('');
}

function verdict({ sit, minutes }) {
  if (sit === 'dark') return ['Sit anywhere', 'The sun is down for this whole trip.'];
  if (sit === 'either') {
    return minutes.left + minutes.right < 1
      ? ['Either side', 'The sun is overhead or straight ahead.']
      : ['Either side', 'Both sides get about the same sun.'];
  }
  if (sit === 'left' && $('skip').checked) {
    return ['Right aisle seat', "The left is shadier but may be reserved."];
  }
  const other = sit === 'left' ? 'right' : 'left';
  const saved = Math.round(minutes[other]) - Math.round(minutes[sit]);
  return [`Sit on the ${sit}`, saved > 0 ? `About ${saved} min less sun on this trip.` : 'The sunlight is weaker on this side.'];
}

function sideNote({ sit, minutes }, side) {
  if (sit === 'dark') return 'No sun';
  return `${Math.round(minutes[side])} min sun`;
}

function drawAnswer() {
  const minute = Number($('time').value);
  const result = ride(minute);
  const sunny = { left: 'right', right: 'left' }[result.sit] ?? '';
  const [title, reason] = verdict(result);
  $('clock').textContent = clockText(minute);
  $('time').setAttribute('aria-valuetext', `${clockText(minute)}, ${title}`);
  $('date-text').textContent = dateText();
  $('now').setAttribute('aria-pressed', String(live));
  // Same words must not be written again, or screen readers repeat them.
  if ($('title').textContent !== title) $('title').textContent = title;
  if ($('reason').textContent !== reason) $('reason').textContent = reason;
  $('left').textContent = sideNote(result, 'left');
  $('right').textContent = sideNote(result, 'right');
  $('answer').dataset.sunny = sunny;
  $('bus').setAttribute('aria-label', sunny ? `Bus facing up. More intense sun on the ${sunny}.` : 'Bus facing up. Both sides are similar.');
  shineFrom(result);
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

function sunnySide(pieces, hop) {
  const sum = { left: 0, right: 0, none: 0 };
  for (const p of pieces) if (p.hop === hop) sum[p.side] += p.length;
  return Object.keys(sum).reduce((a, b) => (sum[b] > sum[a] ? b : a), 'none');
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

// Puts the light where the sun is, as seen from the bus. The front of the bus points up.
function shineFrom({ sit, sunAngle }) {
  const turn = (sunAngle * Math.PI) / 180;
  const reach = 52 / Math.max(Math.abs(Math.sin(turn)), Math.abs(Math.cos(turn)));
  $('answer').dataset.light = sit === 'dark' ? 'off' : 'on';
  $('answer').style.setProperty('--sun-x', `${50 + reach * Math.sin(turn)}%`);
  $('answer').style.setProperty('--sun-y', `${50 - reach * Math.cos(turn)}%`);
}

function busPicture() {
  const seat = (x, y, side) =>
    `<rect class="seat ${side}" x="${x}" y="${y}" width="19" height="17" rx="5"/>`;
  const seats = [];
  for (let y = 116; y < 320; y += 25) {
    // The gaps on the left are the two doors.
    if (y !== 116 && y !== 266) seats.push(seat(113, y, 'left'), seat(134, y, 'left'));
    seats.push(seat(168, y, 'right'), seat(189, y, 'right'));
  }
  return `
    <path class="tyres" d="M101 96v22m118-22v22M101 293v22m118-22v22"/>
    <path class="mirror" d="M103 80L90 74V88M217 80L230 74V88"/>
    <path class="body" d="M102 76Q102 64 114 63Q160 57 206 63Q218 64 218 76V342Q218 348 212 348H108Q102 348 102 342Z"/>
    <path class="glass" d="M110 74Q160 64 210 74V86Q160 78 110 86Z"/>
    <path class="lights" d="M112 69l10-1m76 0 10 1"/>
    <path class="rear" d="M111 341h9m80 0h9"/>
    <circle class="wheel" cx="190" cy="100" r="7"/>
    <path class="door" d="M102 117V132M102 267V282"/>
    ${seats.join('')}`;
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

function onType() {
  const typed = $('number').value.trim();
  fitNumber();
  const found = findBuses(buses, typed);
  openMatches(found);
  if (typed && !found.length) showNote(TOO_NEW.includes(plain(typed))
    ? `Bus ${typed.toUpperCase()} is new or just changed. MTC has not published its stops yet.`
    : `No timetable for bus ${typed}. Check the number on the board.`);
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
  $('direction').addEventListener('change', (e) => {
    const direction = Number(e.target.value);
    trip = { ...trip, direction, board: 0, exit: directions()[direction].stops.length - 1 };
    drawTrip();
  });
  $('board').addEventListener('change', (e) => {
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
    trip = { ...trip, ...returnTrip(directions(), trip) };
    drawTrip();
  });
  $('skip').addEventListener('change', () => {
    save();
    drawAnswer();
  });
  $('time').addEventListener('input', () => {
    live = false;
    drawAnswer();
  });
  $('date').addEventListener('change', () => {
    if (!$('date').value) $('date').value = chennaiNow().slice(0, 10);
    live = false;
    drawDay();
    drawAnswer();
  });
  $('now').addEventListener('click', refreshNow);
  $('more').addEventListener('click', () => $('route').scrollIntoView());
  const redrawMap = () => {
    const minute = Number($('time').value);
    drawRoute(ride(minute), minute);
  };
  new ResizeObserver(redrawMap).observe($('map'));
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', redrawMap);
  document.fonts?.ready.then(redrawMap);
  setInterval(() => live && !document.hidden && refreshNow(), 60000);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) hiddenAt = Date.now();
    else if (live || Date.now() - hiddenAt > BACK_TO_NOW) refreshNow();
  });
}

function refreshNow() {
  const day = $('date').value;
  setNow();
  if (day !== $('date').value) drawDay();
  drawAnswer();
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
  $('bus').innerHTML = busPicture();
  const [stops, routes, legs] = await Promise.all(['stops', 'routes', 'legs'].map(load));
  buses = groupByNumber(stops, routes, legs);
  roads = allRoads(stops, legs);
  const saved = savedTrip();
  recent = (saved.recent ?? []).filter((number) => buses.has(number));
  $('skip').checked = Boolean(saved.skip);
  setNow();
  chooseBus(saved.number, saved);
  listen();
} catch (error) {
  console.error(error);
  $('title').textContent = 'Routes did not load';
  $('reason').textContent = 'Check your connection, then reload the page.';
}
