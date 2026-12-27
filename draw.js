// Two seats on each side of the aisle. The shady ones are blue. The aisle seat can have a ring.
export function seats(sunny, ringed = false) {
  const row = document.createElement('span');
  row.className = 'seats';
  row.setAttribute('aria-hidden', 'true');
  row.append(...['left', 'left', 'aisle', 'right', 'right'].map((side) => {
    const seat = document.createElement('span');
    seat.className = side === sunny ? 'sun' : side;
    return seat;
  }));
  if (ringed) row.children[3].classList.add('ringed');
  return row;
}
