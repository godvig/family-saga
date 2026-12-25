#!/usr/bin/env node
/* Times searches in the static files in a real browser: fetch the files, unpack them, pick the rows with the right name
   and years, score them with candidateScore in both spellings, and sort. The person sits in a tree with 500 made-up
   people. Each search is made five times, at full speed and as a phone on a poor connection: Chrome DevTools' "Slow 4G"
   (1.6 Mbit/s down and 750 kbit/s up, each times 0.9, and 562.5 ms before every answer) with the processor four times
   slower. The files are served from this computer, so finding and greeting a real server (about three round trips the
   first time) comes on top. Uses the Chromium that comes with the repository's own Playwright; PW_CHROME names another.
   Prints times and sizes only.
   Usage: node scripts/research/browser-time.mjs        (after split-files.mjs --keep) */
/* global window, KinCore */ // inside page.evaluate
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { chromium } from '@playwright/test';
import { BUCKETS, DATA, SIDES, bucketOf, columns, loadCore, nameKeys, periodsIn, random, rowKeys, saveResult, yearIn } from './registers.mjs';

const SPLIT = join(DATA, 'split'), RUNS = 5, FATHERS = 'name/births-father';
const SPEEDS = [
  { name: 'full speed', cpu: 1 },
  { name: 'Slow 4G, processor four times slower', cpu: 4, net: { offline: false, latency: 562.5, downloadThroughput: 0.9 * 1.6e6 / 8, uploadThroughput: 0.9 * 750e3 / 8 } },
];
const keys = nameKeys(loadCore().foldName), col = columns('births'), rnd = random(4);
const median = (/** @type {number[]} */ a) => [...a].sort((x, y) => x - y)[a.length >> 1];

/* Which people to search for: births picked out of the files. Never printed. */
const sizes = new Map(), size = (/** @type {string} */ f) => { let s = sizes.get(f); if (s === undefined) { s = statSync(join(SPLIT, `${f}.gz`), { throwIfNoEntry: false })?.size || 0; sizes.set(f, s); } return s; };
const inBucket = (/** @type {string} */ f) => gunzipSync(readFileSync(join(SPLIT, `${f}.gz`))).toString().split('\n').map((l) => l.split('\t'))
  .filter((r) => yearIn(r[0]) && r[col.parish] && ['child', 'fatherGiven', 'fatherSurname', 'motherGiven', 'motherSurname'].every((c) => r[col[c]]));
const nameFile = (/** @type {string[]} */ r, /** @type {'father'|'mother'} */ s) => `name/births-${s}/${bucketOf(rowKeys(keys, r, col, SIDES.births[s])[0], BUCKETS.births)}`;
const parishFiles = (/** @type {string[]} */ r) => { const y = yearIn(r[0]); return periodsIn(y - 3, y + 3).map((p) => `period/births/${r[col.parish]}-${p}`).filter(size); };
const birthFiles = (/** @type {string[]} */ r) => [nameFile(r, 'father'), nameFile(r, 'mother'), ...parishFiles(r)];
const weight = (/** @type {string[]} */ r) => birthFiles(r).reduce((a, f) => a + size(f), 0);
const buckets = readdirSync(join(SPLIT, FATHERS)).filter((f) => f.endsWith('.gz')).map((f) => `${FATHERS}/${f.slice(0, -3)}`).sort((a, b) => size(b) - size(a));
const heavy = inBucket(buckets[0]).filter((r) => nameFile(r, 'father') === buckets[0]).sort((a, b) => weight(b) - weight(a))[0];
/** A birth like most: the middle one by weight of 101 drawn at random. */
const typical = Array.from({ length: 101 }, () => {
  let at = rnd() * buckets.reduce((a, f) => a + size(f), 0); const f = buckets.find((b) => (at -= size(b)) < 0) || buckets[0], rows = inBucket(f);
  return rows[Math.floor(rnd() * rows.length)];
}).sort((a, b) => weight(a) - weight(b))[50];

const crowd = Object.fromEntries(Array.from({ length: 500 }, (_, i) => [`x${i}`, { id: `x${i}`, given: 'Fictional', surname: 'Example', birthDate: 'ca 1800', fatherId: i > 1 ? `x${i >> 1}` : '' }]));
/** The person searched for, in a tree. A child is found by both parents and the years around the birth; a parent's children by the parent's name and the years a father can have children. @param {string[]} r */
function query(/** @type {string} */ title, r, /** @type {'birth'|'child'} */ role, files = role === 'birth' ? birthFiles(r) : [nameFile(r, 'father')], { near = false, others = crowd } = {}) {
  const y = yearIn(r[0]), born = role === 'child' ? `ca ${y - 30}` : '', wrong = (/** @type {string} */ v) => (near ? `${v.slice(0, 2)}${v.slice(3)}` : v); // a letter dropped, where near spellings are to be found
  const persons = { ...others, f: { id: 'f', given: r[col.fatherGiven], surname: wrong(r[col.fatherSurname]), sex: 'M', birthDate: born, spouseIds: ['m'] }, m: { id: 'm', given: r[col.motherGiven], surname: wrong(r[col.motherSurname]), sex: 'K', spouseIds: ['f'] } };
  if (role === 'birth') persons.p = { id: 'p', given: r[col.child], birthDate: `ca ${y}`, birthPlace: 'home', fatherId: 'f', motherId: 'm' };
  return { title, role, files, near, persons, who: role === 'birth' ? 'p' : 'f', from: role === 'birth' ? y - 3 : y - 14, to: role === 'birth' ? y + 3 : y + 30 };
}
const fullest = readdirSync(join(SPLIT, 'year/births')).filter((f) => /^\d+\.gz$/.test(f)).map((f) => Number(f.slice(0, -3))).sort((a, b) => size(`year/births/${b}`) - size(`year/births/${a}`))[0];
const QUERIES = [
  query('children of a father with the commonest name', heavy, 'child'),
  query('the same, with nobody else in the tree', heavy, 'child', undefined, { others: {} }),
  query('birth: father, mother and parish, the heaviest', heavy, 'birth'),
  query('children of a father, a typical case', typical, 'child'),
  query('birth: father, mother and parish, a typical case', typical, 'birth'),
  query('birth: near spellings of both parents, a typical case', typical, 'birth', [], { near: true }),
  query('birth: seven whole years, the fullest', [`${fullest}`, ...heavy.slice(1)], 'birth', Array.from({ length: 7 }, (_, i) => `year/births/${fullest - 3 + i}`)),
];

/** Runs in the page, as the app would do it. @param {{q:any, col:Record<string, number>, sides:any, run:number}} arg */
async function search({ q, col: c, sides, run }) {
  const { names } = /** @type {any} */ (window), nk = names.nameKeys(KinCore.foldName), lev = KinCore.lev, spent = { fetch: 0, unpack: 0 }, began = performance.now(); let bytes = 0;
  const get = async (/** @type {string[]} */ files) => {
    const t = performance.now(), packed = await Promise.all(files.map(async (f) => (await fetch(`/${f}.gz?${run}`)).arrayBuffer())), u = performance.now();
    const texts = await Promise.all(packed.map((b) => new Response(new Blob([b]).stream().pipeThrough(new DecompressionStream('gzip'))).text()));
    spent.fetch += u - t; spent.unpack += performance.now() - u; bytes += packed.reduce((a, b) => a + b.byteLength, 0); return texts;
  };
  const me = q.persons[q.who], ctx = { persons: q.persons, role: q.role, placeName: () => 'Example', places: { home: { name: 'Example' } } }, seen = new Set(), hits = [], wanted = {}; let files = q.files;
  for (const [side, p] of [['father', q.persons.f], ['mother', q.persons.m]]) wanted[side] = new Set([`${nk.given(p.given)}|${nk.surname(p.surname)}`]);
  if (q.near) { // the lists of names say which names one letter away there are, and so which files to fetch
    const found = new Set(), lists = await get(['top/names-births-father', 'top/names-births-mother']);
    ['father', 'mother'].forEach((side, i) => {
      const [given, surname] = [...wanted[side]][0].split('|');
      for (const l of lists[i].split('\n')) { const [g, rest] = l.split('\t'); if (names.nearKey(given, g, lev)) for (const s of rest.split(' ')) if (names.nearKey(surname, s, lev)) wanted[side].add(`${g}|${s}`); }
      for (const k of wanted[side]) found.add(`name/births-${side}/${names.bucketOf(k, names.BUCKETS.births)}`);
    });
    files = [...found];
  }
  // Whole years have everybody in them: score only those where the child's or both parents' given names are near.
  const words = (v) => v.split(/[\s-]+/).filter(Boolean).map(KinCore.foldName);
  const like = (/** @type {string} */ v) => { const want = words(v), known = new Map(); return (/** @type {string} */ x) => { let k = known.get(x); if (k === undefined) { k = words(x).some((a) => want.some((b) => a === b || (b.length >= 5 && lev(a, b) <= 1))); known.set(x, k); } return k; }; };
  const child = like(me.given), father = like(q.persons.f.given), mother = like(q.persons.m.given), either = (r, f, is) => is(r[c[f]]) || (r[c[`${f}Mod`]] && is(r[c[`${f}Mod`]]));
  const texts = await get(files), name = (s, g) => (s || g ? `${s}, ${g}` : ''); let rows = 0;
  texts.forEach((text, i) => {
    const side = files[i].match(/^name\/births-(\w+)/)?.[1], inParish = files[i].startsWith('period/'), inYear = files[i].startsWith('year/');
    for (const l of text.split('\n')) {
      rows++; const y = Number(l.slice(0, 4)); if (!(y >= q.from && y <= q.to)) continue;
      const r = l.split('\t'); if (inParish) r.splice(c.parish, 0, ''); // the file is the parish, so its rows do not say it
      if (seen.has(r[c.id]) || (side && !names.rowKeys(nk, r, c, sides[side]).some((k) => wanted[side].has(k)))) continue;
      if (inYear && !either(r, 'child', child) && !(either(r, 'fatherGiven', father) && either(r, 'motherGiven', mother))) continue;
      seen.add(r[c.id]);
      const as = (m) => { const v = (f) => (m && r[c[`${f}Mod`]]) || r[c[f]]; return { kind: 'birth', date: r[c.date], parish: r[c.parish], child: v('child'), father: name(v('fatherSurname'), v('fatherGiven')), mother: name(v('motherSurname'), v('motherGiven')) }; };
      const other = r[c.childMod] || r[c.fatherGivenMod] || r[c.fatherSurnameMod] || r[c.motherGivenMod] || r[c.motherSurnameMod];
      hits.push({ id: r[c.id], score: Math.max(KinCore.candidateScore(me, as(false), ctx).score, other ? KinCore.candidateScore(me, as(true), ctx).score : 0) });
    }
  });
  hits.sort((a, b) => b.score - a.score);
  const total = performance.now() - began;
  return { total, ...spent, search: total - spent.fetch - spent.unpack, rows, scored: hits.length, files: files.length + (q.near ? 2 : 0), bytes, unpacked: texts.reduce((a, s) => a + s.length, 0) };
}

const PAGE = '<!doctype html><title>t</title><script src="/core.js"></script><script type="module">import * as names from "/names.mjs"; window.names = names;</script>';
const server = createServer((req, res) => {
  const path = (req.url || '/').split('?')[0], send = (type, body) => { res.writeHead(200, { 'Content-Type': `${type}; charset=utf-8`, 'Cache-Control': 'no-store' }); res.end(body); };
  if (path === '/') send('text/html', PAGE);
  else if (path === '/core.js') send('text/javascript', readFileSync(join(DATA, 'core-archive-search.cjs')));
  else if (path === '/names.mjs') send('text/javascript', readFileSync(new URL('names.mjs', import.meta.url)));
  else if (/^\/(name|period|year)\/[a-z-]+\/[\w-]+\.gz$|^\/top\/[\w-]+\.gz$/.test(path)) send('application/gzip', readFileSync(join(SPLIT, path)));
  else { res.writeHead(404); res.end(); }
});
await new Promise((r) => { server.listen(0, '127.0.0.1', () => r(null)); });
const { port } = /** @type {import('node:net').AddressInfo} */ (server.address());
const browser = await chromium.launch({ executablePath: process.env.PW_CHROME || undefined }), result = { browser: browser.version(), searches: [] };
const s = (/** @type {number} */ ms) => `${(ms / 1000).toFixed(2)} s`;
try {
  for (const { name, cpu, net } of SPEEDS) {
    console.log(`\n${name}  (Chromium ${browser.version()})`);
    for (const q of QUERIES) {
      const page = await browser.newPage(); await page.goto(`http://127.0.0.1:${port}/`); await page.waitForFunction('window.names && window.KinCore');
      const cdp = await page.context().newCDPSession(page); await cdp.send('Network.enable');
      if (net) await cdp.send('Network.emulateNetworkConditions', net);
      await cdp.send('Emulation.setCPUThrottlingRate', { rate: cpu });
      const runs = []; for (let run = 0; run < RUNS; run++) runs.push(await page.evaluate(search, { q, col, sides: SIDES.births, run }));
      const mid = Object.fromEntries(Object.keys(runs[0]).map((k) => [k, median(runs.map((r) => r[k]))]));
      result.searches.push({ speed: name, title: q.title, first: runs[0].total, ...mid });
      console.log(`  ${q.title}: ${mid.files} files, ${(mid.bytes / 1e3).toFixed(0)} kB (${(mid.unpacked / 1e6).toFixed(1)} MB unpacked), ${mid.rows} rows, ${mid.scored} scored: ${s(mid.total)}, the first time ${s(runs[0].total)}  (fetch ${s(mid.fetch)}, unpack ${s(mid.unpack)}, search ${s(mid.search)})`);
      await page.close();
    }
  }
} finally { await browser.close(); server.close(); }
saveResult('browser', result);
