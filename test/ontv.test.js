// ADDON-5j: the movie rail tc-ontv (New on TV and streaming). Movie New, both Trending rails and
// series tc-recent must not change. No network: mocked TMDB only.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { runBuild } from '../src/build.js';
import { buildReleasePass } from '../src/universe.js';
import { newestRelease, resolveReleaseDates } from '../src/releasedates.js';
import { createClient } from '../src/tmdb.js';
import { mockFetch } from './helpers.js';
import { fakeTmdb, TODAY } from './fake-tmdb.js';

const TODAY_STR = '2026-11-17';
async function setup() {
  const root = await mkdtemp(join(tmpdir(), 'ontv-'));
  return { root, distDir: join(root, 'dist'), idmapPath: join(root, 'data', 'idmap.json'), tvDatesPath: join(root, 'data', 'tvdates.json') };
}
const run = (p, fetchImpl) => runBuild({ token: 'tok', fetchImpl, now: TODAY, version: '9.9.9', sleep: async () => {}, excludePath: join(p.root, 'none.json'), ...p });
const readText = (p, rel) => readFile(join(p.distDir, rel), 'utf8');
const read = async (p, rel) => JSON.parse(await readText(p, rel));
const tmdbId = (m) => Number(m.id.slice(2)) - 1000000;
async function walk(dir) {
  const out = [];
  for (const e of await readdir(dir, { withFileTypes: true })) {
    const full = join(dir, e.name);
    if (e.isDirectory()) out.push(...(await walk(full)));
    else out.push(full);
  }
  return out;
}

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

test('later-release pass: movies only, US, release types 2..6, last 90 days, 3-page cap, same genre and keyword sets as movie New', async () => {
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
  assert.equal(calls.length, 3 + 8); // base query 3 pages, 8 others one empty page each in the fake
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

test('build: tc-ontv lists festival titles by their US TV release; every other catalogue file is byte-identical', async () => {
  const off = await setup();
  await run(off, mockFetch(fakeTmdb()));
  const on = await setup();
  await run(on, mockFetch(fakeTmdb({ releases: true })));

  const rail = (await read(on, 'catalog/movie/tc-ontv.json')).metas;
  assert.equal(rail.length, 54); // 60 pass titles: 2 without an IMDb id, 3005 failed, 3006 premiere only, 3007 not US, 3008 future
  assert.deepEqual(rail.slice(0, 2).map(tmdbId).sort(), [3042, 3059]); // US TV release today: 1 + id % 17 = 17
  assert.equal(rail[0].releaseInfo, '2026'); // card year from the primary date
  const ids = rail.map(tmdbId);
  for (const id of [3005, 3006, 3007, 3008, 3025, 3050]) assert.ok(!ids.includes(id), `${id} left out`);
  assert.ok(ids.every((id) => id > 3000 && id <= 3060), 'only later-release pass titles');
  const skip = (n) => read(on, `catalog/movie/tc-ontv/skip=${n}.json`);
  assert.deepEqual((await skip(10)).metas, rail.slice(10));
  assert.deepEqual((await skip(100)).metas, []);

  const status = await read(on, 'status.json');
  assert.deepEqual(status.movieOnTv, { pool: 60, lookups: 58, lookupsFailed: 1, beforeCap: 54 });
  assert.equal(status.counts['movie/tc-ontv'], 54);
  assert.deepEqual(status.contributions['movie/tc-ontv'], { P: 0, New: 0, Release: 54, genreRule: 0 });
  const offStatus = await read(off, 'status.json');
  assert.deepEqual(status.newestNew, offStatus.newestNew);
  assert.deepEqual(status.contributions['movie/tc-new'], offStatus.contributions['movie/tc-new']);

  // Every catalogue file outside tc-ontv (movie New and its skip pages, both Trending rails,
  // series New episodes) is byte-identical with the pass on and off.
  const others = async (p) => (await walk(join(p.distDir, 'catalog'))).map((f) => relative(p.distDir, f)).filter((f) => !f.includes('tc-ontv')).sort();
  const names = await others(on);
  assert.deepEqual(names, await others(off));
  console.log(`# byte-identical catalogue files: ${names.length}`);
  assert.ok(names.length > 50);
  for (const rel of names) assert.equal(await readText(on, rel), await readText(off, rel), rel);
});
