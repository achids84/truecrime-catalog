# ADDON-6: movies in New sorted by their newest US release

Branch `release-dates`, from `main` at dd997a6. 104 tests. Not deployed.

## Why

Festival documentaries carry their premiere as TMDB's primary release date. My Brother's Killer (TMDB movie 1620040) premiered at SXSW on 2026-03-12 and reached US TV (Investigation Discovery, TMDB release type 6) on 2026-12-03, so New placed it in March, far down the rail. It was already in the pool with an IMDb id; only its position was wrong.

## Change

- `src/universe.js`: `buildReleasePass(client, today)`, movies only. Discover with `region=US`, `with_release_type=2|3|4|5|6`, `release_date.gte` = today - 90 (`RECENT_DAYS`), `release_date.lte` = today, `popularity.desc`, 3 pages (`MAX_RECENT_PAGES`) per query: genres 99,80; genre 99 + keyword 33722; genre 99 + each extra set that runs in the movie New pass.
- `src/releasedates.js` (new): `newestRelease` (newest US release of type 2..6 on or before today), `resolveReleaseDates` (one `/movie/{id}/release_dates` per pass title; a failure is counted and the title keeps its primary date), `withNewDate` (sets `newDate` only when later than `date`).
- `src/lists.js`: `buildNew` filters and sorts on `newKey = newDate ?? date`. `contributions` takes whatever pass sets it is given.
- `src/build.js`: pass titles go through the exclusion list and IMDb resolution like every pool. Titles whose `newDate` is in the window join the movie New pool; New-pass titles found by the pass get `newDate` too. `status.json` gains `movieRelease { pool, lookups, lookupsFailed, newerThanPrimary }` and `Release` in `contributions['movie/tc-new']`. `newestNew.movie` is the newest sort key.
- `package.json` 0.1.7 to 0.1.8.

## Checks

- `test/release-dates.test.js`: parsing rules, request parameters and caps, failed lookup, end to end (a title with a March premiere and a US TV release today leads New with card year 2026; premiere-only, non-US, future and failed titles are left out).
- tc-trending (both types) and series tc-recent are byte-identical with the pass on and off.
- With the pass off (the fake's default) every existing assertion on movie tc-new still holds.
- Request budget: +9 discover requests when nothing matches; on a real build up to 27 discover pages plus one `/release_dates` request per title found (at most 540, in practice far fewer).

## Limits

- Not run against the real TMDB API from here (TMDB is not reachable from the session that wrote this).
- US releases only (`RELEASE_REGION`).
- Titles TMDB lists without genres, poster or release date still cannot appear: Deadly Women 2.0 (tv 341780) has no genres or keywords; The Boy on the Milk Carton (movie 1851456) has no genres, poster or release date. Those are TMDB data gaps, fixed by editing TMDB, not here.

## Pre-existing

`test/series-new.test.js` "Cinemeta client ... times out" leaves only an unref'd `AbortSignal.timeout` timer pending, so on Node 22 the runner cancels that file (16 tests reported cancelled) on main as well as here. With a ref'd keep-alive (`node --test --import <file with setTimeout(() => {}, 4000)>`) all 104 pass. Not changed in this branch.
