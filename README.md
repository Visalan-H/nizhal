# Nizhal

Tells you which side of a Chennai MTC bus to sit on to stay out of the sun.
Pick a bus number, your stops and a time.

It is a static site. No build step, no server, no API keys.

## Run

    npm start     # http://localhost:5173
    npm test

## How it works

- `sun.js` finds the sun's position and compares it with the direction of the road, piece by piece.
- `routes.js` looks up buses, directions and return trips.
- `map.js` draws the route map. Its background is the roads that all MTC buses use, so it needs no map service.
- `app.js` draws the page.
- `scripts/build_data.py` turns the source feed into `data/*.json`.

## Update the routes

Get the `.txt` files from
[data/chennai-one/mtc](https://github.com/reclaimchennai/ChennaiGTFS/tree/chennai-one-feeds/data/chennai-one/mtc), then:

    pip install numpy
    python3 scripts/build_data.py <folder> <April 2026 feed folder>

The April feed is `data/mtc-gtfs.zip` or the unified zip in
[ungalsoththu/ChennaiGTFS](https://github.com/ungalsoththu/ChennaiGTFS). It fills a few gaps.
`scripts/corrections.json` lists known faults in the main feed. `scripts/new_routes.json` lists routes newer than the feed.

## Limits

- Shade from buildings, trees and clouds is ignored.
- A few stretches with an unclear road path use a straight line between stops.
- Rare versions of a route with the same end stops as a common one are left out.
- When the feed has no return trip, the outward route is reversed.

Route data: [Reclaim Chennai](https://github.com/reclaimchennai/ChennaiGTFS/tree/chennai-one-feeds/data/chennai-one),
built from the Chennai One app. ODbL.
