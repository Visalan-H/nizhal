// One shared copy of the live feed for all riders. reclaim.city asks for at most one poll every 15 to 30 seconds.

const FEED = 'https://maps.reclaim.city/mapsv2/rt/vehicle_positions.json';

export async function GET() {
  try {
    const feed = await fetch(FEED, { headers: { 'User-Agent': 'bus-shade-app/1.0' }, signal: AbortSignal.timeout(8000) });
    if (!feed.ok) throw new Error(`Live feed: ${feed.status}`);
    return new Response(await feed.text(), {
      headers: { 'Content-Type': 'application/json', 'Cache-Control': 'public, s-maxage=20, stale-while-revalidate=40' },
    });
  } catch (error) {
    console.error(error);
    return Response.json({ error: 'The live feed is not available' }, { status: 502, headers: { 'Cache-Control': 'public, s-maxage=20' } });
  }
}
