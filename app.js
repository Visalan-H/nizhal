import { findBuses, groupByNumber, plain, returnTrip } from './routes.js';
import { rideShade } from './sun.js';

const $ = (id) => document.getElementById(id);
const SAVED = 'nizhal-trip-2';
const FIRST_VISIT = { number: '29C' };

let buses = new Map();
let trip = { number: '', direction: 0, board: 0, exit: 0 };
let active = -1;

const directions = () => buses.get(trip.number) ?? [];
const minutes = (n) => `${Math.round(n)} min`;

// Chennai time, whatever zone the phone is in.
const chennaiNow = () => new Date(Date.now() + 5.5 * 3600000).toISOString().slice(0, 16);

function options(select, labels, offset = 0) {
  select.replaceChildren(...labels.map((label, i) => new Option(label, i + offset)));
}

function chooseBus(number, saved = {}) {
  const list = buses.get(number);
  const direction = list[saved.direction] ? saved.direction : 0;
  trip = { number, direction, board: 0, exit: list[direction].stops.length - 1 };
  const known = saved.direction === direction && saved.board < saved.exit && saved.exit <= trip.exit;
  if (known) Object.assign(trip, { board: saved.board, exit: saved.exit });
  $('number').value = number;
  closeMatches();
  draw();
}

function directionLabels() {
  const names = directions().map((d) => `${d.stops[0][0]} to ${d.stops.at(-1)[0]}`);
  return names.map((name, i) => {
    const repeated = names.filter((n) => n === name).length > 1;
    const { stops, trips } = directions()[i];
    const via = repeated ? `, via ${stops[stops.length >> 1][0]}` : '';
    return `${name}${via}${trips ? ` (${trips} a day)` : ''}`;
  });
}

function drawControls() {
  const names = directions()[trip.direction].stops.map((s) => s[0]);
  options($('direction'), directionLabels());
  options($('board'), names.slice(0, -1));
  options($('exit'), names.slice(trip.board + 1), trip.board + 1);
  $('direction').value = trip.direction;
  $('board').value = trip.board;
  $('exit').value = trip.exit;
}

function draw() {
  drawControls();
  try {
    localStorage.setItem(SAVED, JSON.stringify({ ...trip, skip: $('skip').checked }));
  } catch {}
  const start = new Date(`${$('when').value}:00+05:30`);
  if (Number.isNaN(start.getTime())) {
    $('answer').dataset.sun = '';
    $('title').textContent = 'Pick a time';
    $('reason').textContent = 'The sun moves, so the answer needs a date and a time.';
    return;
  }
  const { stops, times, legs } = directions()[trip.direction];
  const range = [trip.board, trip.exit + 1];
  const road = legs.slice(trip.board, trip.exit);
  const ride = rideShade(stops.slice(...range), times.slice(...range), road, start);
  drawAnswer(ride);
  $('from').textContent = stops[trip.board][0];
  $('to').textContent = stops[trip.exit][0];
}

function verdict({ sit, minutes: sun, total }) {
  if (sit === 'dark') return ['Sit anywhere', 'The sun is down for this whole trip.'];
  if (sit === 'either') {
    return sun.left + sun.right < 1
      ? ['Either side', 'The sun is overhead or straight ahead, so no side gets much of it.']
      : ['Either side', 'Both sides get about the same sun on this trip.'];
  }
  const other = sit === 'left' ? 'right' : 'left';
  const facts = `Sun hits the ${other} side for ${minutes(sun[other])} of ${minutes(total)}, and the ${sit} side for ${minutes(sun[sit])}.`;
  if (sit === 'left' && $('skip').checked) {
    return ['Right, aisle seat', `The shade is on the left. On the right, stay away from the window. If you stand, keep to the left. ${facts}`];
  }
  return [`Sit ${sit}`, facts];
}

function drawAnswer(ride) {
  const sunny = { left: 'right', right: 'left' }[ride.sit] ?? '';
  const [title, reason] = verdict(ride);
  $('answer').dataset.sun = sunny;
  $('title').textContent = title;
  $('reason').textContent = reason;
  for (const side of ['left', 'right']) {
    $(side).textContent = ride.sit === 'dark' ? 'no sun' : `${minutes(ride.minutes[side])} of sun`;
  }
  $('bus').innerHTML = busPicture(ride, sunny);
  $('strip').innerHTML = ['left', 'right'].map((side) => {
    const parts = ride.pieces.map((p) => `<i style="flex:${p.length}"${p.side === side ? ' data-sun' : ''}></i>`).join('');
    return `<div class="track"><span>${side === 'left' ? 'Left' : 'Right'}</span><div>${parts}</div></div>`;
  }).join('');
}

function busPicture({ sit, sunAngle }, sunny) {
  const seat = (x, y, side) =>
    `<rect x="${x}" y="${y}" width="19" height="17" rx="4" fill="${side === sunny ? '#ffd21f' : '#0b5cad'}"/>`;
  const seats = [];
  for (let y = 116; y < 320; y += 25) {
    // The gaps on the left are the two doors.
    if (y !== 116 && y !== 266) seats.push(seat(113, y, 'left'), seat(134, y, 'left'));
    seats.push(seat(168, y, 'right'), seat(189, y, 'right'));
  }
  const turn = (sunAngle * Math.PI) / 180;
  // Slide the sun along a box around the bus, so it never covers the seats.
  const reach = Math.min(105 / Math.abs(Math.sin(turn)), 182 / Math.abs(Math.cos(turn)));
  const x = 160 + reach * Math.sin(turn);
  const y = 205 - reach * Math.cos(turn);
  const rays = Array.from({ length: 12 }, (_, i) =>
    `<path d="M0-26V-35" transform="rotate(${i * 30})"/>`).join('');
  const sun = sit === 'dark' ? '' :
    `<g transform="translate(${x} ${y})" stroke="#c4162a" stroke-width="4" stroke-linecap="round"><circle r="19" fill="#c4162a"/>${rays}</g>`;
  return `
    <rect x="101" y="62" width="118" height="286" rx="16" fill="#0f2233"/>
    <rect x="105" y="66" width="110" height="278" rx="13" fill="#fff"/>
    <path d="M113 90Q160 66 207 90V76Q205 70 197 70H123Q115 70 113 76Z" fill="#9fc4e4"/>
    <circle cx="190" cy="101" r="8" fill="none" stroke="#0f2233" stroke-width="3"/>
    <path d="M103 114V135M103 264V285" stroke="#c4162a" stroke-width="5"/>
    ${seats.join('')}${sun}`;
}

function openMatches() {
  const found = findBuses(buses, $('number').value);
  active = -1;
  $('matches').replaceChildren(...found.map((number) => {
    const item = document.createElement('li');
    const name = document.createElement('b');
    const route = document.createElement('span');
    const { stops } = buses.get(number)[0];
    item.role = 'option';
    item.id = `bus-${plain(number)}`;
    item.dataset.number = number;
    name.textContent = number;
    route.textContent = `${stops[0][0]} to ${stops.at(-1)[0]}`;
    item.append(name, route);
    return item;
  }));
  $('matches').hidden = !found.length;
  $('number').setAttribute('aria-expanded', String(found.length > 0));
  const typed = $('number').value.trim();
  $('unknown').hidden = found.length > 0 || !typed;
  $('unknown').textContent = `No timetable for bus ${typed}. Check the number on the board.`;
}

function closeMatches() {
  $('matches').hidden = true;
  $('unknown').hidden = true;
  $('number').setAttribute('aria-expanded', 'false');
  $('number').removeAttribute('aria-activedescendant');
}

function moveActive(step) {
  const items = [...$('matches').children];
  if (!items.length) return;
  active = (active + step + items.length) % items.length;
  items.forEach((item, i) => item.setAttribute('aria-selected', String(i === active)));
  items[active].scrollIntoView({ block: 'nearest' });
  $('number').setAttribute('aria-activedescendant', items[active].id);
}

function listen() {
  $('number').addEventListener('input', openMatches);
  $('number').addEventListener('focus', (e) => e.target.select());
  $('number').addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      moveActive(e.key === 'ArrowDown' ? 1 : -1);
    } else if (e.key === 'Enter') {
      const item = $('matches').children[Math.max(active, 0)];
      if (item && !$('matches').hidden) chooseBus(item.dataset.number);
      e.target.blur();
    } else if (e.key === 'Escape') {
      e.target.blur();
    }
  });
  $('number').addEventListener('blur', () => {
    const exact = findBuses(buses, $('number').value, 1)[0];
    if (exact && exact !== trip.number && plain(exact) === plain($('number').value)) chooseBus(exact);
    $('number').value = trip.number;
    closeMatches();
  });
  // Keeps focus in the box, so blur does not close the list before the click lands.
  $('matches').addEventListener('mousedown', (e) => e.preventDefault());
  $('matches').addEventListener('click', (e) => {
    const item = e.target.closest('li');
    if (!item) return;
    chooseBus(item.dataset.number);
    $('number').blur();
  });

  $('direction').addEventListener('change', (e) => {
    const direction = Number(e.target.value);
    trip = { ...trip, direction, board: 0, exit: directions()[direction].stops.length - 1 };
    draw();
  });
  $('board').addEventListener('change', (e) => {
    trip.board = Number(e.target.value);
    if (trip.exit <= trip.board) trip.exit = directions()[trip.direction].stops.length - 1;
    draw();
  });
  $('exit').addEventListener('change', (e) => {
    trip.exit = Number(e.target.value);
    draw();
  });
  $('swap').addEventListener('click', () => {
    trip = { ...trip, ...returnTrip(directions(), trip) };
    draw();
  });
  $('when').addEventListener('change', draw);
  $('skip').addEventListener('change', draw);
  document.querySelector('.presets').addEventListener('click', (e) => {
    const { time } = e.target.dataset;
    if (!time) return;
    const day = ($('when').value || chennaiNow()).slice(0, 10);
    $('when').value = time === 'now' ? chennaiNow() : `${day}T${time}`;
    draw();
  });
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
  const saved = savedTrip();
  $('when').value = chennaiNow();
  $('skip').checked = Boolean(saved.skip);
  listen();
  chooseBus(saved.number, saved);
} catch (error) {
  console.error(error);
  $('title').textContent = 'Routes did not load';
  $('reason').textContent = 'Check your connection, then reload the page.';
}
