// The first page: the buses at one stop, each with the side to sit on.

import { seats } from './draw.js';
import { apart } from './live.js';
import { findBuses } from './routes.js';
import { departuresByStop, findStops, ridesFrom, stopsNear, withArrivals } from './stop.js';

const $ = (id) => document.getElementById(id);
const SAVED = 'nizhal-stop';
const FEW = 8; // Buses shown before "Show all".
const NEARBY = 3000; // Metres.

const element = (tag, text = '') => Object.assign(document.createElement(tag), { textContent: text });

export function distanceText(metres) {
  if (metres < 100) return 'right here';
  return metres < 950 ? `${Math.round(metres / 100) * 100} m away` : `${(metres / 1000).toFixed(1)} km away`;
}

// app: { stops, buses, recent(), missing(typed), shade(ride), feed(), place(), openBus(ride) }.
// A ride from the search has only a number.
export function startHome(app) {
  const departures = departuresByStop(app.buses);
  let stop = savedStop();
  let here = null;
  let feed = null; // { live, labels }, or null when live buses are not available.
  let all = false;
  let turn = 0;

  function savedStop() {
    try {
      const [name, lat, lon] = JSON.parse(localStorage.getItem(SAVED));
      return app.stops.find((s) => s[0] === name && s[1] === lat && s[2] === lon) ?? null;
    } catch {
      return null;
    }
  }

  const searching = () => document.activeElement === $('search') || $('search').value.trim() !== '';

  function row(lead, small, title, note, onClick) {
    const button = element('button');
    const first = element('span');
    const second = element('span');
    button.type = 'button';
    first.append(element('b', lead), element('small', small));
    second.append(element('strong', title), element('small', note));
    button.append(first, second);
    button.addEventListener('click', onClick);
    return button;
  }

  function rideRow(ride) {
    const { label, note, sunny } = app.shade(ride);
    const when = ride.minutes === undefined ? '' : ride.minutes < 1 ? 'Now' : `${ride.minutes} min`;
    const button = row(ride.number, when, ride.to, note, () => app.openBus(ride));
    if (ride.from !== stop[0]) button.children[1].append(element('small', `From ${ride.from}`));
    const sit = element('span');
    sit.className = 'sit';
    sit.append(seats(sunny), element('b', label));
    button.append(sit);
    return button;
  }

  function busRow(number) {
    const { stops } = app.buses.get(number)[0];
    return row(number, '', stops.at(-1)[0], `From ${stops[0][0]}`, () => {
      $('search').value = '';
      app.openBus((stop && ridesFrom(app.stops, app.buses, stop).find((ride) => ride.number === number)) ?? { number });
    });
  }

  function stopRow(found, metres) {
    const numbers = [...new Set(ridesFrom(app.stops, app.buses, found).map((ride) => ride.number))];
    const note = numbers.slice(0, 5).join(', ') + (numbers.length > 5 ? ` and ${numbers.length - 5} more` : '');
    const button = row('', '', found[0], [metres !== undefined && distanceText(metres), note].filter(Boolean).join('. '), () => choose(found));
    button.className = 'stop-row';
    return button;
  }

  const near = (limit) => stopsNear(departures, here, limit).filter(({ metres }) => metres < NEARBY);

  function drawSearch() {
    const typed = $('search').value.trim();
    const list = [];
    if (typed) {
      const buses = findBuses(app.buses, typed, 8).map(busRow);
      const stops = findStops(departures, typed, 8).map((s) => stopRow(s));
      list.push(...buses, ...stops);
      if (!list.length) list.push(element('p', app.missing(typed)));
    } else {
      if (here) list.push(element('h3', 'Stops near you'), ...near(4).map((n) => stopRow(n.stop, n.metres)));
      const recent = app.recent();
      if (recent.length) list.push(element('h3', 'Recent buses'), ...recent.map(busRow));
      if (!list.length) list.push(element('p', 'Type a bus number, or the name of a stop.'));
    }
    $('board-list').replaceChildren(...list);
  }

  function drawStop() {
    const rides = withArrivals(ridesFrom(app.stops, app.buses, stop), app.buses, feed?.live ?? [], feed?.labels ?? {});
    const list = (all ? rides : rides.slice(0, FEW)).map(rideRow);
    if (rides.length > list.length) {
      const more = element('button', `Show all ${rides.length} buses`);
      more.type = 'button';
      more.className = 'more';
      more.addEventListener('click', () => {
        all = true;
        draw();
      });
      list.push(more);
    }
    $('board-list').replaceChildren(...list);
  }

  function draw() {
    $('stop-name').textContent = stop?.[0] ?? 'Which side is shady?';
    $('locate').textContent = stop ? 'Nearest stop' : 'Find my nearest stop';
    $('home').classList.toggle('empty', !stop);
    if (searching() || !stop) drawSearch();
    else drawStop();
  }

  const say = (text) => ($('stop-note').textContent = text);

  function sayTimes() {
    const away = here && apart(stop.slice(1), here);
    const place = away !== null && away < NEARBY ? `${distanceText(away)[0].toUpperCase()}${distanceText(away).slice(1)}. ` : '';
    say(place + (feed ? 'Times are estimates.' : 'No live bus times now.'));
  }

  async function refresh() {
    if (!stop) return;
    const mine = ++turn;
    const loaded = await app.feed().catch((error) => console.error(error));
    if (mine !== turn) return;
    feed = loaded ?? null;
    sayTimes();
    if (!searching()) draw();
  }

  function choose(next) {
    stop = next;
    all = false;
    $('search').value = '';
    $('search').blur();
    try {
      localStorage.setItem(SAVED, JSON.stringify(stop));
    } catch {}
    say('Looking for live buses');
    draw();
    scrollTo(0, 0);
    refresh();
  }

  async function locate() {
    say('Looking for your nearest stop');
    here = await app.place();
    if (!here) return say('Your phone did not share your location. Search for your stop below.');
    const [nearest] = near(1);
    if (!nearest) return say('No bus stop near you. Search for one below.');
    choose(nearest.stop);
  }

  $('locate').addEventListener('click', locate);
  $('search').addEventListener('input', draw);
  $('search').addEventListener('focus', draw);
  $('search').addEventListener('blur', (e) => $('board-list').contains(e.relatedTarget) || draw());
  $('search').addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && $('search').value.trim()) $('board-list').querySelector('button')?.click();
    if (e.key === 'Escape') {
      $('search').value = '';
      $('search').blur();
    }
  });
  // Keeps focus in the box, so blur does not redraw the list before the click lands.
  $('board-list').addEventListener('mousedown', (e) => searching() && e.preventDefault());

  draw();
  if (stop) say('Looking for live buses');
  else say('See every bus at your stop, and the side to sit on.');
  // Asks for the place on its own only when the rider allowed it before.
  Promise.resolve(navigator.permissions?.query({ name: 'geolocation' }))
    .then((permission) => (permission?.state === 'granted' ? locate() : refresh()))
    .catch(refresh);

  return { draw, refresh, stopName: () => stop?.[0] };
}
