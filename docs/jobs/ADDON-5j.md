# ADDON-5j: Movie rail New on TV and streaming

Branch `addon-5j`, from `main` at dd997a6. 103 tests (99 + 4 new). Pushed, not merged, not deployed.

## Why

My Brother's Killer (TMDB movie 1620040) premiered at SXSW on 2026-03-12, which is its TMDB primary release date, and reached US TV on 2026-12-03. Movie New sorts by the primary date, so it sits far down New. Movie New keeps that sort; this job adds a separate rail instead.

## Change

- `src/releasedates.js` (new): `newestRelease` (newest US release of type 2..6 on or before today, from `/movie/{id}/release_dates`) and `resolveReleaseDates` (one lookup per title; a failure is counted, never thrown).
- `src/universe.js`: `buildReleasePass(client, today)`: discover movie, `region=US`, `with_release_type=2|3|4|5|6`, `release_date.gte` = today - 90, `release_date.lte` = today, `popularity.desc`, 3 pages per query; queries 99,80 and 99 + 33722 plus the movie New-pass extra sets (7).
- `src/build.js`: pass M (movies) goes through the exclusion list and into the IMDb pool only. It is kept out of unionIds, padding, tc-new and tc-recent. tc-ontv = M titles with an IMDb id and a resolved date, through `buildRecent` (90 days, newest first, ties by popularity, cap 100). New `status.json` field `movieOnTv` { pool, lookups, lookupsFailed, beforeCap } and `contributions['movie/tc-ontv']`.
- `src/writer.js`: `ONTV_CATALOG` { id 'tc-ontv', name 'New on TV and streaming' }; movies are `[tc-trending, tc-new, tc-ontv]`, so the new rail is last and the existing rails keep their positions. `REQUIRED` is unchanged, so tc-ontv is exempt from the 20-title rule. Landing page text names it.
- `src/lists.js`: `contributions` counts whatever passes it is given (same key order as before for existing rails).
- `package.json:3` 0.1.7 to 0.1.8.
- Tests: `test/ontv.test.js` (new, 4 tests); `test/fake-tmdb.js` gets `opts.releases` (off by default); manifest, file count and request budget expectations in `test/build.test.js`, `test/writer.test.js`, `test/exclude.test.js`. The file count formula now writes no skip=0 page for an empty list, matching `planOutput`.

## Checks

- `node --test`: 103 pass, 0 fail, run with a 4 second keepalive import. Without it, `test/series-new.test.js` is cancelled on Node 22 on main as well (the Cinemeta timeout test leaves an unref'd `AbortSignal.timeout` timer). Not changed in this job.
- Replay: the same mocked TMDB and Cinemeta responses through main and this branch, later-release data on, extras off and on. Every `catalog/movie/tc-new/**`, `catalog/movie/tc-trending/**`, `catalog/series/tc-trending/**` and `catalog/series/tc-recent/**` file is byte-identical (55 files with extras off, 57 with extras on). Only `manifest.json`, `index.html`, `status.json` differ, plus the 8 new `catalog/movie/tc-ontv` files. Not replayed against recorded real TMDB responses: this environment cannot reach api.themoviedb.org.
- `npm run check-exclude`: valid (14 movie ids, 4 series ids).
- All changed files LF.

## Requests

Mocked, per build: +11 discover (3 pages of the base query, 8 other queries one empty page each) and +63 release_dates (58 titles, one failing with 5 retries). First run only: +60 external_ids for the new pool titles; cached after that. Main warm 677, branch warm 751.

Real TMDB, per build: up to 27 discover (9 queries, 3 pages each) plus one release_dates lookup per pool title with an IMDb id (at most 540, likely tens). Lookups are not cached. Client concurrency stays at 10.

## Limits

- The rail depends on TMDB having a US release of type 2..6 with a date. A title with only a premiere, or only a non-US release, is not listed.
- The rail can be short or empty; that does not fail the build.
- A failed lookup leaves that title out of the rail for that build only.
