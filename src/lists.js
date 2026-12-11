// The two list builders. Items are normalized TMDB items that already carry item.imdb.
// All builders are pure and drop repeated IMDb ids before applying the cap.
import { byPopularity, daysBefore, RECENT_DAYS } from './universe.js';
import { dedupeByImdb } from './meta.js';

export const MAX_ITEMS = 300;
export const MIN_ITEMS = 20;

// Trending: `qualified` is already filtered by membership (see qualifyTrending) and kept in
// trending order. If fewer than `min` remain, pad from `padSource` (pass P) by popularity.desc.
export function buildTrending(qualified, padSource, { min = MIN_ITEMS, max = MAX_ITEMS } = {}) {
  const out = dedupeByImdb(qualified);
  const usedId = new Set(out.map((it) => it.id));
  const usedImdb = new Set(out.map((it) => it.imdb));
  let padded = 0;
  if (out.length < min) {
    for (const it of [...padSource].sort(byPopularity)) {
      if (out.length >= min) break;
      if (usedId.has(it.id) || usedImdb.has(it.imdb)) continue;
      usedId.add(it.id);
      usedImdb.add(it.imdb);
      out.push(it);
      padded++;
    }
  }
  return { items: out.slice(0, max), padded };
}

// New: from the date-sorted pass. Release/first-air date on or before today (YYYY-MM-DD),
// sorted by the real date descending, ties by popularity.
export function buildNew(items, today, { max = MAX_ITEMS } = {}) {
  return dedupeByImdb(
    items
      .filter((it) => it.date && it.date <= today)
      .sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : byPopularity(a, b))),
  ).slice(0, max);
}

// Recent (series only, tc-recent): items carry `sortDate` (last air date, else first air date).
// Only titles whose sortDate is within the last RECENT_DAYS days (and not in the future) qualify,
// newest first, ties by popularity, capped at `max`. `total` is the count before the cap.
export const RECENT_MAX = 100;
export function buildRecent(items, today, { days = RECENT_DAYS, max = RECENT_MAX } = {}) {
  const cutoff = daysBefore(today, days);
  const all = dedupeByImdb(
    items
      .filter((it) => it.sortDate && it.sortDate >= cutoff && it.sortDate <= today)
      .sort((a, b) => (a.sortDate < b.sortDate ? 1 : a.sortDate > b.sortDate ? -1 : byPopularity(a, b))),
  );
  return { items: all.slice(0, max), total: all.length };
}

// How many of `items` each pass (P, New) contributed (an item in several passes counts in each);
// genreRule = in no pass, i.e. admitted to Trending only by the genre_ids rule.
// Any extra pass (Recent, Release) is counted the same way, in the order passSets lists it.
export function contributions(items, passSets) {
  const passes = Object.keys(passSets);
  const out = { ...Object.fromEntries(passes.map((k) => [k, 0])), genreRule: 0 };
  for (const it of items) {
    let any = false;
    for (const k of passes) {
      if (passSets[k].has(it.id)) {
        out[k]++;
        any = true;
      }
    }
    if (!any) out.genreRule++;
  }
  return out;
}
