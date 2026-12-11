// ADDON-6: movies in New are sorted by their newest US release, not the festival premiere.
// No network: mocked TMDB only.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runBuild } from '../src/build.js';
import { buildReleasePass } from '../src/universe.js';
import { newestRelease, resolveReleaseDates, withNewDate } from '../src/releasedates.js';
import { buildNew } from '../src/lists.js';
import { createClient } from '../src/tmdb.js';
import { mockFetch } from './helpers.js';
import { fakeTmdb, TODAY } from './fake-tmdb.js';

const TODAY_STR = '2026-11-17';
async function setup() {
  const root = await mkdtemp(join(tmpdir(), 'rel-'));
  return { root, distDir: join(root, 'dist'), idmapPath: join(root, 'data', 'idmap.json'), tvDatesPath: join(root, 'data', 'tvdates.json') };
}
const run = (p, fetchImpl) => runBuild({ token: 'tok', fetchImpl, now: TODAY, version: '9.9.9', sleep: async () => {}, excludePath: join(p.root, 'none.json'), ...p });
const readText = (p, rel) => readFile(join(p.distDir, rel), 'utf8');
const read = async (p, rel) => JSON.parse(await readText(p, rel));
const tmdbId = (m) => Number(m.id.slice(2)) - 1000000;

test('newestRelease: newest US release of type 2..6 on or before today; premiere, other countries, future and junk ignored', () => {
  const body = (...countries) => ({ results: countries });
  const us = (...r) => ({ iso_3166_1: 'US', release_dates: r });
  const rd = (type, d) => ({ type, release_date: `${d}T00:00:00.000Z` });
  assert.equal(newestRelease(body(us(rd(1, '2026-03-12'), rd(6, '2026-12-03'))), '2026-12-11'), '2026-12-03');
  assert.equal(newestRelease(body(us(rd(1, '2026-03-12'))), '2026-12-11'), null); // premiere only
  assert.equal(newestRelease(body({ iso_3166_1: 'GB', release_dates: [rd(6, '2026-12-03')] }), '2026-12-11'), null);
  assert.equal(newestRelease(body(us(rd(4, '2026-12-16'))), '2026-12-11'), null); // not yet released
  assert.equal(newestRelease(body(us(rd(3, '2026-05-01'), rd(4, '2026-09-01'), rd(6, '2026-07-01'))), '2026-12-11'), '2026-09-01');
  assert.equal(newestRelease(body(us({ type: 6, release_date: 'garbage' }, { type: 6 })), '2026-12-11'), null);
  assert.equal(newestRelease({}, '2026-12-11'), null);
});

test('withNewDate only moves a title later, and buildNew sorts by it while the card date stays', () => {
  const it = (id, date) => ({ id, imdb: `tt${id}`, kind: 'movie', name: `M${id}`, date, popularity: 1, poster_path: '/p.jpg' });
  const items = withNewDate([it(1, '2026-03-12'), it(2, '2026-11-10'), it(3, '2026-11-15')], new Map([[1, '2026-12-03'], [3, '2026-11-01']]));
  assert.equal(items[0].newDate, '2026-12-03');
  assert.equal(items[0].date, '2026-03-12');
  assert.equal(items[2].newDate, undefined); // an earlier later-release never moves a title back
  assert.deepEqual(buildNew(items, '2026-12-11').map((x) => x.id), [1, 3, 2]);
});

test('later-release pass: movies only, US, release types 2..6, last 90 days, 3-page cap, same genre and keyword sets as New', async () => {
  const f = mockFetch(fakeTmdb({ releases: true }));
  const client = createClient({ token: 'tok', fetchImpl: f, sleep: async () => {} });
  const items = await buildReleasePass(client, TODAY_STR);
  const calls = f.calls.map((c) => new URL(c.url));
  for (const u of calls) {
    assert.ok(u.pathname.endsWith('/discover/movie'));
    assert.equal(u.searchParams.get('region'), 'US');
    assert.equal(u.searchParams.get('with_release_type'), '2|3|4|5|6');
    assert.equal(u.searchParams.get('release_date.gte'), '2026-08-19');
    assert.equal(u.searchParams.get('release_date.lte'), TODAY_STR);
    assert.equal(u.searchParams.get('sort_by'), 'popularity.desc');
  }
  const base = calls.filter((u) => u.searchParams.get('with_genres') === '99,80');
  assert.equal(base.length, 3); // 50 pages available, capped at 3
  const kws = calls.filter((u) => u.searchParams.get('with_keywords')).map((u) => u.searchParams.get('with_keywords'));
  assert.deepEqual([...new Set(kws)].sort(), ['10175', '10291', '10714', '208458', '210662', '2149', '33722', '6019']);
  assert.ok(!kws.includes('9826') && !kws.includes('294521')); // tv-only sets
  assert.equal(items.length, 60);
});

test('resolveReleaseDates: a failed lookup is counted and never throws', async () => {
  const f = mockFetch(fakeTmdb({ releases: true }));
  const client = createClient({ token: 'tok', fetchImpl: f, sleep: async () => {}, maxRetries: 1 });
  const r = await resolveReleaseDates([3001, 3005, 3006, 3007, 3008].map((id) => ({ id })), client, TODAY_STR);
  assert.equal(r.requests, 5);
  assert.equal(r.failed, 1);
  assert.deepEqual([...r.dates], [[3001, '2026-11-10']]); // 1 + 3001 % 17
});

test('build: a festival title released on US TV leads New with its premiere year on the card; Trending and series files unchanged', async () => {
  const off = await setup();
  await run(off, mockFetch(fakeTmdb()));
  const on = await setup();
  await run(on, mockFetch(fakeTmdb({ releases: true })));

  const newest = [
    ...(await read(on, 'catalog/movie/tc-new.json')).metas,
    ...(await read(on, 'catalog/movie/tc-new/skip=100.json')).metas,
    ...(await read(on, 'catalog/movie/tc-new/skip=200.json')).metas,
  ];
  assert.equal(newest[0].id, 'tt1003042'); // US TV release today (1 + 3042 % 17 = 17), ahead of New-pass ties (higher popularity)
  assert.equal(newest[0].releaseInfo, '2026'); // card year from the primary date, unchanged
  const ids = newest.map(tmdbId);
  for (const id of [3005, 3006, 3007, 3008]) assert.ok(!ids.includes(id), `${id} left out`);
  assert.ok(!ids.includes(3025) && !ids.includes(3050), 'no IMDb id (every 25th) still means no card');
  assert.equal(newest.length, 300); // capped

  const status = await read(on, 'status.json');
  // 60 pass titles; 4 dropped (3005 failed, 3006 premiere only, 3007 not US, 3008 future)
  assert.deepEqual(status.movieRelease, { pool: 56, lookups: 60, lookupsFailed: 1, newerThanPrimary: 54 });
  assert.equal(status.newestNew.movie, TODAY_STR);
  assert.ok(status.contributions['movie/tc-new'].Release > 0);

  for (const rel of ['catalog/movie/tc-trending.json', 'catalog/series/tc-trending.json', 'catalog/series/tc-recent.json']) {
    assert.equal(await readText(on, rel), await readText(off, rel), rel);
  }
});
