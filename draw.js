// The seats and the road of the bus page.

const ROOM = 30; // Pixels that one name on the road needs.

function box(className, text = '') {
  const element = document.createElement('span');
  element.className = className;
  element.textContent = text;
  return element;
}

// Two seats on each side of the aisle. The shady ones are blue.
export function seats(sunny) {
  const row = box('seats');
  row.setAttribute('aria-hidden', 'true');
  row.append(...['left', 'left', 'aisle', 'right', 'right'].map((side) => box(side === sunny ? 'sun' : side)));
  return row;
}

// The ride as one straight road, from the first stop at the top. Its yellow edges are in the sun.
export function drawRoad(road, { stops, times }, { board, exit }, runs) {
  const height = road.clientHeight;
  if (!height) return;
  const total = times[exit] - times[board] || 1;
  const percent = (minutes) => `${(minutes / total) * 100}%`;
  const lane = box('lane');
  const notes = [];
  for (const { side, from, to, sun } of runs) {
    for (const edge of ['left', 'right']) {
      const strip = box(`${edge}${edge === side ? ' sun' : ''}`);
      strip.style.top = percent(from);
      strip.style.height = percent(to - from);
      lane.append(strip);
    }
    if (((to - from) / total) * height < ROOM + 8) continue;
    const note = box('note');
    const title = document.createElement('b');
    title.textContent = side === 'none' ? 'No side sun' : `Sun on ${side}`;
    note.append(title, `${Math.round(sun)} min`);
    note.style.top = percent((from + to) / 2);
    notes.push(note);
  }

  const taken = [];
  const names = [];
  const rest = Array.from({ length: Math.max(exit - board - 1, 0) }, (_, i) => board + 1 + i);
  const turns = runs.slice(1).map(({ stop }) => board + stop);
  for (const i of [board, exit, ...turns, ...rest]) {
    const minutes = times[i] - times[board];
    const y = (minutes / total) * height;
    if (taken.some((other) => Math.abs(other - y) < ROOM)) continue;
    taken.push(y);
    const name = box(i === board || i === exit ? 'name end' : 'name', stops[i][0]);
    name.style.top = percent(minutes);
    names.push(name);
  }
  road.replaceChildren(lane, ...names, ...notes);
}
