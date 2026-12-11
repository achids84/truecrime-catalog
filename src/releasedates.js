// Movies only: the newest US release (not the premiere) of a title, for tc-ontv.
// TMDB's primary release date is the earliest release, which for festival documentaries is the
// festival premiere (for example SXSW in March), months before the TV or streaming release that
// people actually see. tc-ontv sorts a movie by its newest US release of type 2..6 that is on or
// before today. tc-new never uses this: it keeps the primary release date.
// A failed lookup never fails the build: the title is left out of tc-ontv for that build.

export const RELEASE_REGION = 'US';
// TMDB release types: 1 premiere, 2 limited theatrical, 3 theatrical, 4 digital, 5 physical, 6 TV.
export const LATER_RELEASE_TYPES = [2, 3, 4, 5, 6];

// body: /movie/{id}/release_dates response. Returns YYYY-MM-DD or null.
export function newestRelease(body, today, region = RELEASE_REGION) {
  let best = null;
  for (const country of body?.results ?? []) {
    if (country?.iso_3166_1 !== region) continue;
    for (const r of country.release_dates ?? []) {
      if (!LATER_RELEASE_TYPES.includes(Number(r?.type))) continue;
      const d = String(r?.release_date ?? '').slice(0, 10);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(d) || d > today) continue;
      if (best === null || d > best) best = d;
    }
  }
  return best;
}

// items: [{ id }] movies. Returns { dates: Map(id -> YYYY-MM-DD), requests, failed }.
export async function resolveReleaseDates(items, client, today) {
  const dates = new Map();
  let failed = 0;
  await Promise.all(
    items.map(async (it) => {
      try {
        const d = newestRelease(await client.get(`/movie/${it.id}/release_dates`), today);
        if (d) dates.set(it.id, d);
      } catch {
        failed++; // keeps its primary release date
      }
    }),
  );
  return { dates, requests: items.length, failed };
}
