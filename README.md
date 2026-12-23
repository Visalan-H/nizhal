# Nizhal

Tells you which side of a Chennai MTC bus to sit on to stay out of the sun.
Pick a bus number, your stops and a time.

It is a static site. No build step, no server, no API keys.

## Run

    npm start     # http://localhost:5173
    npm test

## How it works

- `sun.js` finds the sun's position and compares it with the bus's direction between each pair of stops.
- `routes.js` looks up buses, directions and return trips.
- `app.js` draws the page.
- `scripts/build_data.py` turns the source feed into `data/*.json`.

## Update the routes

Download and unzip the
[feed](https://raw.githubusercontent.com/ungalsoththu/ChennaiGTFS/main/data/chennai-unified-gtfs.zip), then:

    python3 scripts/build_data.py <unzipped folder>

## Limits

- The feed has no road shapes, so the bus is assumed to go straight from stop to stop.
- Shade from buildings, trees and clouds is ignored.
- Stops that force a long detour are dropped, because their map position is wrong.
- When the feed has no return trip, the outward route is reversed.

Route data: [ChennaiGTFS](https://github.com/ungalsoththu/ChennaiGTFS), ODbL.
