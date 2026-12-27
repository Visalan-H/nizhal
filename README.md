# Nizhal

Tells you which side of a Chennai MTC bus to sit on to stay out of the sun.
Type a bus number or a place, and it shows the side to sit on. The map shows which side of the road the sun is on.
On the bus, it shows the stops left and warns you before yours.

It is a static site with one small cached function for live buses. No build step, no API keys.

## Run

    npm start     # http://localhost:5173
    npm test

## How it works

- `sun.js` finds the sun's position and compares it with the direction of the road, piece by piece.
- `routes.js` looks up buses, directions and return trips.
- `map.js` draws the route map. Its background is the roads that all MTC buses use, so it needs no map service.
- `live.js` reads live bus positions for arrival times, and for riders who do not share their location. `data/live.json` links the feed's trip labels to our directions.
- `stop.js` finds the buses at a stop, estimates when they arrive and splits a ride into sunny stretches.
- `home.js` draws the front page, the search and the lists of buses. `draw.js` draws the seats.
- `app.js` draws the bus page and the ride page.
- `scripts/build_data.py` turns the source feed into `data/*.json`.

## Update the routes

Get the `.txt` files from
[data/chennai-one/mtc](https://github.com/reclaimchennai/ChennaiGTFS/tree/chennai-one-feeds/data/chennai-one/mtc), then:

    pip install numpy
    python3 scripts/build_data.py <folder> <April 2026 feed folder>

The April feed is `data/chennai-unified-gtfs.zip` in
[ungalsoththu/ChennaiGTFS](https://github.com/ungalsoththu/ChennaiGTFS). It fills a few gaps.
`scripts/corrections.json` lists known faults in the main feed. `scripts/new_routes.json` lists routes newer than the feed.

Then get [mtc.zip](https://maps.reclaim.city/gtfs/mtc.zip) and link the live trip labels again:

    python3 scripts/build_live.py mtc.zip

## Limits

- Live buses come from an unofficial feed by [reclaim.city](https://api.reclaim.city/docs/). It can stop at any time. The rest of the page works without it.
- Arrival times are estimates: the timetable minutes from the bus's last known stop. A bus can come several minutes later.
- The stop warning needs the phone's location, and works only while the page is open.
- Phones share their location only with `https` pages. Without it, the rider picks from all live buses of that number.
- Shade from buildings, trees and clouds is ignored.
- A few stretches with an unclear road path use a straight line between stops.
- Rare versions of a route with the same end stops as a common one are left out.
- When the feed has no return trip, the outward route is reversed.

## Hosting

Vercel serves the files as they are. `api/live.js` keeps one copy of the live feed for 20 seconds and shares it with all riders, as [reclaim.city asks](https://api.reclaim.city/docs/). On a local server the page reads the feed directly.

GitHub runs the tests on every pull request. Vercel gives each pull request a preview link and puts `main` live at [nizhal.visalan.me](https://nizhal.visalan.me).

## Data licence

The files in `data/` are under [ODbL](https://opendatacommons.org/licenses/odbl/). Sources: [Reclaim Chennai](https://github.com/reclaimchennai/ChennaiGTFS/tree/chennai-one-feeds/data/chennai-one),
built from the Chennai One app, [Ungal Soththu](https://github.com/ungalsoththu/ChennaiGTFS), and © OpenStreetMap contributors for the road shapes.
Live bus data: MTC, via [reclaim.city](https://reclaim.city/).
