// The pages before a bus is chosen: the front page, the search, the buses at a stop, and the buses to a place.

import { seats } from './draw.js';
import { apart } from './live.js';
import { findBuses, plain, shortName } from './routes.js';
import { areaOf, bothWays, commonSide, departuresByStop, findStops, ridesFrom, ridesTo, stopsNear, withArrivals } from './stop.js';

const $ = (id) => document.getElementById(id);
const SAVED = 'nizhal-stop';
const FEW = 8; // Buses shown before "Show all".
const NEARBY = 3000; // Metres.
const THERE = 500; // Metres from a place that need no bus.
const PLATE = /^[A-Z]{1,3}\d{3,5}$/; // The number painted on a bus, like K5016.

export function distanceText(metres) {
  if (metres < 100) return 'right here';
  return metres < 950 ? `${Math.round(metres / 100) * 100}\u00a0m away` : `${(metres / 1000).toFixed(1)}\u00a0km away`;
}

const capital = (text) => text[0].toUpperCase() + text.slice(1);

function element(tag, text = '', className = '', ...children) {
  const made = Object.assign(document.createElement(tag), { textContent: text, className });
  made.append(...children);
  return made;
}

function button(text, className, onClick, ...children) {
  const made = element('button', text, className, ...children);
  made.type = 'button';
  made.addEventListener('click', onClick);
  return made;
}

// app: { stops, buses, recent(), missing(typed), shade(ride), feed(), place(), openBus(ride), go(state), back() }.
// A state is { page, to, area, pick }. `to` is the index of a stop, and `area` names the part of the city around it. With `pick`, the search chooses where the rider gets on.
export function startHome(app) {
  const departures = departuresByStop(app.buses);
  const places = departuresByStop(app.buses, true);
  let from = savedStop();
  let here = null;
  let feed = null; // { live, labels }, or null when live buses are not available.
  let all = false;
  let turn = 0;
  let state = {};
  let typed = ''; // The last search for a bus or a place, kept for the way back.

  function savedStop() {
    try {
      const [name, lat, lon] = JSON.parse(localStorage.getItem(SAVED));
      return app.stops.find((s) => s[0] === name && s[1] === lat && s[2] === lon) ?? null;
    } catch {
      return null;
    }
  }

  function setFrom(stop) {
    from = stop;
    try {
      localStorage.setItem(SAVED, JSON.stringify(stop));
    } catch {}
  }

  const say = (text) => {
    if ($('home-note').textContent !== text) $('home-note').textContent = text;
  };

  function sitBox({ label, sunny, aisle }) {
    return element('span', '', 'sit', seats(sunny, aisle), element('b', label));
  }

  function rideRow(ride, title, note, shade) {
    const number = element('b', ride.number, ride.number.length > 4 ? 'number long' : 'number');
    const text = element('span', '', '', element('strong', title), element('small', note));
    return button('', 'row', () => app.openBus(ride), number, text, ...(shade ? [sitBox(shade)] : []));
  }

  function card(ride) {
    const stop = app.buses.get(ride.number)[ride.direction].stops[ride.exit];
    const text = element('span', '', '', element('b', ride.number), element('small', shortName(stop[0])));
    return button('', 'card', () => app.openBus(ride), text, sitBox(app.shade(ride)));
  }

  function busGroup(number) {
    const rides = from ? ridesFrom(app.stops, app.buses, from) : [];
    const ways = bothWays(number, app.buses.get(number), rides).map((ride) => {
      const way = button(shortName(ride.to), 'go', () => app.openBus(ride));
      way.setAttribute('aria-label', `${number} to ${ride.to}`);
      return way;
    });
    return element('div', '', 'bus', element('h3', number), ...ways);
  }

  function placeRow(stop, repeated, metres) {
    const numbers = [...new Set(ridesFrom(app.stops, app.buses, stop).map((ride) => ride.number))].slice(0, 3);
    const note = metres !== undefined ? capital(distanceText(metres)) : repeated && numbers.length ? `Buses ${numbers.join(', ')}` : '';
    const row = button('', 'go', () => choose(stop), element('span', '', '', element('span', stop[0]), element('small', note)));
    if (!note) row.querySelector('small').remove();
    return row;
  }

  function choose(stop) {
    if (state.pick) {
      setFrom(stop);
      app.back();
    } else app.go({ page: 'place', to: app.stops.indexOf(stop) });
  }

  function drawFront() {
    const recent = app.recent();
    return [
      ...(recent.length ? [element('h3', 'Recent buses'), ...recent.map(card)] : []),
      button('Buses near me', 'btn', () => {
        app.go({ page: 'stop' });
        locate();
      }),
    ];
  }

  function drawSearch() {
    const text = $('search').value.trim();
    if (!text) {
      if (!state.pick) return [element('p', 'Like 29C, or Adyar.')];
      const near = here ? stopsNear(departures, here, 4).filter(({ metres }) => metres < NEARBY) : [];
      return near.length ? near.map(({ stop, metres }) => placeRow(stop, false, metres)) : [button('Use my location', 'btn', useLocation)];
    }
    const numbers = state.pick ? [] : findBuses(app.buses, text, 6);
    const stops = findStops(state.pick ? departures : places, text, 8);
    const area = state.pick ? null : areaOf(places, text);
    const list = [
      ...numbers.map(busGroup),
      ...(numbers.length && stops.length ? [element('h3', 'Places')] : []),
      ...(area ? [button(`Anywhere in ${area.name}`, 'go', () => app.go({ page: 'place', to: app.stops.indexOf(area.stop), area: area.name }))] : []),
      ...stops.map((stop) => placeRow(stop, stops.filter((other) => other[0] === stop[0]).length > 1)),
    ];
    if (list.length) return list;
    if (!state.pick && PLATE.test(plain(text))) return [button(`Find bus ${plain(text)}`, 'btn', () => findPlate(plain(text)))];
    return [element('p', app.missing(text))];
  }

  // The feed can have a bus on the wrong route, so the board on the bus decides.
  async function findPlate(plate) {
    const mine = ++turn;
    say(`Looking for ${plate}`);
    const loaded = await app.feed().catch((error) => console.error(error));
    if (mine !== turn || plain($('search').value) !== plate) return;
    const bus = loaded?.live.find(({ id }) => plain(id) === plate);
    if (!bus || !app.buses.has(bus.number)) {
      say(`${loaded ? `No live data for ${plate}` : 'No live buses now'}. Type the number on the front board.`);
      return;
    }
    say(`Live data says ${plate} is a ${bus.number}. It can be wrong. If the front board says another number, type that.`);
    $('board-list').replaceChildren(busGroup(bus.number));
  }

  // One row for each bus that goes there, soonest first.
  function ridesThere(to) {
    const rides = ridesTo(ridesFrom(app.stops, app.buses, from), app.buses, to, state.area);
    const seen = new Set();
    return withArrivals(rides, app.buses, feed?.live ?? [], feed?.labels ?? {}).filter(({ number }) => !seen.has(number) && seen.add(number));
  }

  const askFrom = () => [
    element('h2', 'Where do you get on?'),
    button('Use my location', 'btn main', useLocation),
    button('Type my stop', 'btn', () => app.go({ page: 'search', pick: true })),
  ];

  const comes = ({ minutes }) => (minutes === undefined ? '' : minutes < 1 ? 'Now' : `In ~${minutes}\u00a0min`);

  function withMore(rides, row) {
    const list = (all ? rides : rides.slice(0, FEW)).map(row);
    if (rides.length <= list.length) return list;
    return [...list, button(`All ${rides.length} buses`, 'more', () => {
      all = true;
      draw(state);
    })];
  }

  const fromLine = () => element('p', '', 'from', element('span', `From ${from[0]}`), button('Change', 'link', () => app.go({ page: 'search', pick: true })));

  function drawPlace() {
    const to = app.stops[state.to];
    if (!from) return askFrom();
    const top = [element('h2', state.area ?? to[0]), fromLine()];
    if (apart(from.slice(1), to.slice(1)) < THERE) return [...top, element('p', 'You are already there.')];
    const rides = ridesThere(to);
    if (!rides.length) return [...top, element('p', 'No direct bus from this stop.')];
    const shades = new Map(rides.map((ride) => [ride, app.shade(ride)]));
    const side = commonSide([...shades.values()].map(({ sit }) => sit));
    const best = side && [...shades.values()].find(({ sit }) => sit === side);
    const rows = withMore(rides, (ride) => rideRow(ride, comes(ride) || lasts(ride), comes(ride) ? lasts(ride) : side === 'dark' ? '' : shades.get(ride).note, best ? null : shades.get(ride)));
    const answer = best && element('div', '', 'one-answer', seats(best.sunny, best.aisle), element('strong', best.title), element('p', rides.length > 1 ? 'On any of these buses' : 'On this bus'));
    return [...top, ...(answer ? [answer] : []), ...rows];
  }

  const lasts = ({ number, direction, board, exit }) => {
    const { times } = app.buses.get(number)[direction];
    return `${(exit === undefined ? times.at(-1) : times[exit]) - times[board]}\u00a0min ride`;
  };

  function drawStop() {
    if (!from) return askFrom();
    const rides = withArrivals(ridesFrom(app.stops, app.buses, from), app.buses, feed?.live ?? [], feed?.labels ?? {});
    const dark = rides.every((ride) => app.shade(ride).sit === 'dark');
    const change = button('Change stop', 'link', () => app.go({ page: 'search', pick: true }));
    const away = here && apart(from.slice(1), here);
    const where = away !== null && away < NEARBY ? capital(distanceText(away)) : 'Buses from here';
    return [
      element('h2', from[0]),
      element('p', '', 'from', element('span', where), change),
      ...(rides.length && dark ? [element('p', 'The sun is down. Sit anywhere.')] : []),
      ...withMore(rides, (ride) => {
        const shade = app.shade(ride);
        const note = [comes(ride), dark ? lasts(ride) : shade.note].filter(Boolean).join('. ');
        return rideRow(ride, shortName(ride.to), note, dark ? null : shade);
      }),
    ];
  }

  function draw(next) {
    const moved = next !== state;
    if (moved) {
      all = false;
      turn++;
      say('');
    }
    state = next;
    const page = state.page ?? 'home';
    $('find').hidden = page === 'stop' || page === 'place';
    $('tagline').hidden = page !== 'home';
    $('search').placeholder = state.pick ? 'Your stop' : 'Bus number or place';
    $('search').setAttribute('aria-label', state.pick ? 'The stop where you get on' : 'Bus number or place');
    if (page === 'home') {
      typed = '';
      $('search').blur();
    }
    if (moved) $('search').value = state.pick ? '' : typed;
    const pages = { home: drawFront, search: drawSearch, stop: drawStop, place: drawPlace };
    $('board-list').replaceChildren(...pages[page]());
    if (moved && page === 'search' && !$('search').value) $('search').focus();
    if (moved && (page === 'stop' || page === 'place')) refresh();
  }

  async function refresh() {
    if (!from || !['stop', 'place'].includes(state.page)) return;
    const mine = ++turn;
    const loaded = await app.feed().catch((error) => console.error(error));
    if (mine !== turn) return;
    feed = loaded ?? null;
    say(feed ? '' : 'No live times now');
    draw(state);
  }

  // Finds the stop closest to the rider. Returns false when there is none.
  async function locate() {
    const mine = ++turn;
    say('Looking for your nearest stop');
    here = (await app.place()) ?? here;
    if (mine !== turn) return false;
    const [nearest] = here ? stopsNear(departures, here, 1) : [];
    if (!nearest || nearest.metres > NEARBY) {
      say(`${here ? 'No bus stop near you' : 'No location'}. ${from ? 'This is your last stop.' : 'Type your stop.'}`);
      return false;
    }
    setFrom(nearest.stop);
    say('');
    draw(state);
    refresh();
    return true;
  }

  async function useLocation() {
    const picking = state.pick;
    if ((await locate()) && picking) app.back();
  }

  $('search').addEventListener('focus', () => state.page !== 'search' && app.go({ page: 'search' }));
  $('search').addEventListener('input', () => {
    turn++;
    if (!state.pick) typed = $('search').value;
    say('');
    draw(state);
  });
  $('search').addEventListener('keydown', (e) => {
    if (e.key === 'Escape') return app.back();
    if (e.key !== 'Enter') return;
    // A bus goes two ways, so only a single result opens by itself.
    const found = $('board-list').querySelectorAll('button');
    if (found.length === 1) found[0].click();
    else $('search').blur();
  });

  // Asks for the place on its own only when the rider allowed it before.
  Promise.resolve(navigator.permissions?.query({ name: 'geolocation' }))
    .then(async (permission) => {
      if (permission?.state !== 'granted') return;
      here = await app.place();
      const [nearest] = here ? stopsNear(departures, here, 1) : [];
      if (nearest?.metres < NEARBY) setFrom(nearest.stop);
      if (!['stop', 'place'].includes(state.page)) return;
      draw(state);
      refresh();
    })
    .catch(() => {});

  return { draw, refresh };
}
