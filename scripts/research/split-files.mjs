#!/usr/bin/env node
/* Splits the registers into small static files in five ways, measures them, and counts what a browser would have to
   fetch for five searches. The rows carry all fields in SLIM (to match and to cite).
     parish  one file per register and parish
     period  one file per register, parish and 25 years
     name    one file per bucket of name keys, once per person a record can be looked up by (father, mother, groom …),
             under the name as written and under Riksarkivet's normalised spelling when that gives another key
     index   the parish files, plus small files that say in which parish and year a name occurs
     year    one file per year; deaths by estimated year of birth, with one file for those without an age
   On top of them a few small ones: register, the parishes with the years they cover, and the volumes; and per person a
   record can be looked up by, names, every given name with the surnames it occurs with, to find near spellings in.
   Each search is run for 300 records drawn at random. Prints counts and sizes only. Files go to private/registers/split/.
   Usage: node --max-old-space-size=4500 scripts/research/split-files.mjs [--keep]     (--keep saves the files, for browser-time.mjs) */
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { cpus } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { brotliCompress, constants, gzip } from 'node:zlib';
import { BUCKETS, DATA, SIDES, SLIM, bornFrom, bucketOf, columns, line, loadCore, nameKeys, periodsIn, random, records, rowKeys, saveResult, volumeTable, yearIn } from './registers.mjs';

process.env.UV_THREADPOOL_SIZE = String(Math.max(4, cpus().length - 2));
const KEEP = process.argv.includes('--keep'), SAMPLE = 300, OUT = join(DATA, 'split');
const gz = promisify(gzip), br = promisify(brotliCompress);
const { foldName } = loadCore(), keys = nameKeys(foldName);
const median = (/** @type {number[]} */ a, q = 0.5) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.min(s.length - 1, Math.floor(q * s.length))] : 0; };
const kB = (/** @type {number} */ n) => (n >= 1e6 ? `${(n / 1e6).toFixed(1)} MB` : `${(n / 1e3).toFixed(n < 1e4 ? 1 : 0)} kB`);

/** @type {Map<string, {raw:number, gzip:number, brotli:number, rows:number}>} */ const sizes = new Map();
/** Compresses the files of one group and notes their sizes. @param {string} group @param {Map<string|number, string[]>} files */
async function pack(group, files) {
  const list = [...files], dir = join(OUT, group);
  if (KEEP) { rmSync(dir, { recursive: true, force: true }); mkdirSync(dir, { recursive: true }); }
  let next = 0;
  await Promise.all(Array.from({ length: cpus().length }, async () => {
    while (next < list.length) {
      const [name, lines] = list[next++], text = Buffer.from(lines.join('\n'));
      const [g, b] = await Promise.all([gz(text, { level: 9 }), br(text, { params: { [constants.BROTLI_PARAM_QUALITY]: 11, [constants.BROTLI_PARAM_SIZE_HINT]: text.length } })]);
      sizes.set(`${group}/${name}`, { raw: text.length, gzip: g.length, brotli: b.length, rows: lines.length });
      if (KEEP) { writeFileSync(join(dir, `${name}.gz`), g); writeFileSync(join(dir, `${name}.br`), b); }
    }
  }));
}
/** Row numbers by key; a row may have one key, several or none. @param {number} n @param {(i:number)=>string|number|(string|number)[]} of @returns {Map<any, number[]>} */
const group = (n, of) => { const m = new Map(); for (let i = 0; i < n; i++) { const k = of(i); for (const one of Array.isArray(k) ? new Set(k) : [k]) { const a = m.get(one); if (a) a.push(i); else m.set(one, [i]); } } return m; };

const top = { parishes: {}, volumes: {}, names: new Map() };
const searches = [];
const rnd = random(20261225);

for (const reg of ['births', 'marriages', 'deaths']) {
  const slim = SLIM[reg], col = columns(reg), vol = volumeTable(), sides = SIDES[reg], P = col.parish;
  /** @type {string[]} */ const lines = [], noParish = [];
  const year = [], parish = [], born = [], pairs = Object.fromEntries(Object.keys(sides).map((s) => [s, /** @type {Map<string, Set<string>>} */ (new Map())])), key = Object.fromEntries(Object.keys(sides).map((s) => [s, /** @type {string[][]} */ ([])]));
  for (const g of records(reg)) {
    const r = slim.row(g, vol, foldName), y = yearIn(r[0]);
    lines.push(line(r)); noParish.push(line(r.filter((_, i) => i !== P))); year.push(y); parish.push(r[P]);
    for (const [s, names] of Object.entries(sides)) { const k = rowKeys(keys, r, col, names); key[s].push(k); for (const one of k) { const [x, z] = one.split('|'), m = pairs[s]; if (!m.has(x)) m.set(x, new Set()); m.get(x).add(z); } }
    if (reg === 'deaths') born.push(bornFrom(r[0], r[col.age]));
    if (r[P]) { const e = top.parishes[r[P]] ||= { name: g('Forsamling'), county: g('Lan') }, c = e[reg] ||= [9999, 0, 0]; if (y) { c[0] = Math.min(c[0], y); c[1] = Math.max(c[1], y); } c[2]++; }
  }
  top.volumes[reg] = [...vol.table.keys()];
  for (const [s, m] of Object.entries(pairs)) top.names.set(`names-${reg}-${s}`, [...m].sort().map(([x, z]) => `${x}\t${[...z].sort().join(' ')}`));
  const n = lines.length, byDate = (/** @type {number} */ a, /** @type {number} */ b) => (lines[a] < lines[b] ? -1 : 1);
  const texts = (m, from, cmp) => new Map([...m].map(([k, ids]) => [k, ids.sort(cmp).map((i) => from[i])]));

  await pack(`parish/${reg}`, texts(group(n, (i) => parish[i] || 'none'), noParish, byDate));
  await pack(`period/${reg}`, texts(group(n, (i) => `${parish[i] || 'none'}-${year[i] ? periodsIn(year[i], year[i])[0] : 'unknown'}`), noParish, byDate));
  for (const s of Object.keys(sides)) {
    const k = key[s];
    await pack(`name/${reg}-${s}`, texts(group(n, (i) => k[i].map((x) => bucketOf(x, BUCKETS[reg]))), lines, (a, b) => (k[a][0] === k[b][0] ? byDate(a, b) : k[a][0] < k[b][0] ? -1 : 1)));
    // The index: for each name key, the parish and year of every record that has it.
    const codes = new Map(), idx = new Map();
    for (const [name, ids] of group(n, (i) => k[i])) {
      const b = bucketOf(name, BUCKETS[reg] / 8), t = ids.map((i) => { let c = codes.get(parish[i]); if (c === undefined) { c = codes.size; codes.set(parish[i], c); } return `${c.toString(36)}.${year[i] ? (year[i] - 1500).toString(36) : ''}`; }).sort().join(' ');
      const a = idx.get(b); if (a) a.push(`${name}\t${t}`); else idx.set(b, [`${name}\t${t}`]);
    }
    await pack(`index/${reg}-${s}`, idx);
  }
  await pack(`year/${reg}`, texts(group(n, (i) => (reg === 'deaths' ? born[i] : year[i]) || 'unknown'), lines, byDate));

  /* The five searches. Each gives, per way of splitting, the files to fetch. `span` is the years to look in. */
  const pick = (/** @type {(i:number)=>boolean} */ ok) => { const out = []; while (out.length < SAMPLE) { const i = Math.floor(rnd() * n); if (ok(i)) out.push(i); } return out; };
  const full = (/** @type {string[]} */ k) => /^[^|]+\|[^|]+$/.test(k[0] || '');
  const parishRows = group(n, (i) => parish[i] || 'none'), everywhere = [...parishRows.keys()];
  const covers = (a, b) => [...parishRows.keys()].filter((p) => { const c = (top.parishes[p] || {})[reg]; return !c || (c[0] <= b && c[1] >= a); }).map((p) => `parish/${reg}/${p}`);
  const periods = (list, a, b) => list.flatMap((p) => periodsIn(a, b).map((y) => `period/${reg}/${p}-${y}`)).filter((f) => sizes.has(f));
  const years = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => `year/${reg}/${a + i}`).filter((f) => sizes.has(f));
  const bySide = Object.fromEntries(Object.keys(sides).map((s) => [s, group(n, (i) => key[s][i])]));
  const nameFile = (s, k) => `name/${reg}-${s}/${bucketOf(k, BUCKETS[reg])}`, indexFile = (s, k) => `index/${reg}-${s}/${bucketOf(k, BUCKETS[reg] / 8)}`;
  /** Parishes where the names occur in the span; with two names, where both occur in the same parish and year. */
  const parishesFor = (names, a, b) => {
    const sets = names.map(([s, k]) => new Set((bySide[s].get(k) || []).filter((i) => !year[i] || (year[i] >= a && year[i] <= b)).map((i) => `${parish[i] || 'none'}|${year[i]}`)));
    const both = [...sets[0]].filter((x) => sets.every((t) => t.has(x)));
    return [...names.map(([s, k]) => indexFile(s, k)), ...new Set(both.map((x) => `parish/${reg}/${x.split('|')[0]}`))];
  };
  const hits = (s, k, a, b, yearsOf = year) => (bySide[s].get(k) || []).filter((i) => yearsOf[i] >= a && yearsOf[i] <= b).length;
  const run = (title, ids, plan) => searches.push({ title, plans: ids.map(plan) });

  if (reg === 'births') {
    run('1 birth, parish and year known', pick((i) => !!parish[i] && !!year[i]), (i) => ({ parish: [`parish/births/${parish[i]}`], period: periods([parish[i]], year[i] - 1, year[i] + 1), name: null, index: [`parish/births/${parish[i]}`], year: years(year[i] - 1, year[i] + 1), hits: parishRows.get(parish[i]).filter((j) => Math.abs(year[j] - year[i]) <= 1).length }));
    run('2 birth, given name, about the year, father', pick((i) => !!year[i] && full(key.father[i]) && !!lines[i].split('\t')[col.child]), (i) => { const a = year[i] - 3, b = year[i] + 3, k = key.father[i][0]; return { parish: covers(a, b), period: periods(everywhere, a, b), name: [nameFile('father', k)], index: parishesFor([['father', k]], a, b), year: years(a, b), hits: hits('father', k, a, b) }; });
    run('3 children of a person', pick((i) => !!year[i] && full(key.father[i]) && full(key.mother[i])), (i) => {
      // The parent is the father or the mother at random, thirty when this child was born: the years the app would look in.
      const s = rnd() < 0.5 ? 'father' : 'mother', k = key[s][i][0], mid = year[i] - 30, a = mid + 16, b = mid + (s === 'father' ? 60 : 46);
      return { parish: covers(a, b), period: periods(everywhere, a, b), name: [nameFile(s, k)], index: parishesFor([[s, k]], a, b), year: years(a, b), hits: hits(s, k, a, b) };
    });
  } else if (reg === 'marriages') {
    run('4 marriage, both names, no place', pick((i) => !!year[i] && full(key.groom[i]) && full(key.bride[i])), (i) => {
      // The year is not known either, only that the groom was 16 to 55: he is taken to have been 28.
      const a = year[i] - 12, b = year[i] + 27, groom = key.groom[i][0], bride = key.bride[i][0], names = [['groom', groom], ['bride', bride]], both = new Set(bySide.bride.get(bride));
      return { parish: covers(a, b), period: periods(everywhere, a, b), name: [nameFile('groom', groom)], index: parishesFor(names, a, b), year: years(a, b), hits: bySide.groom.get(groom).filter((j) => both.has(j) && year[j] >= a && year[j] <= b).length };
    });
  } else {
    // Two deaths in five have no surname written: they are found under the relative named on the record instead.
    for (const [title, s] of [['5 death, name and about the year of birth', 'own'], ['5b death without a surname, through the relative named', 'relative']])
      run(title, pick((i) => !!born[i] && full(key[s][i]) && (s === 'own' || !full(key.own[i]))), (i) => { const a = born[i] - 3, b = born[i] + 3, k = key[s][i][0]; return { parish: covers(a, b + 105), period: periods(everywhere, a, b + 105), name: [nameFile(s, k)], index: parishesFor([[s, k]], a, b + 105), year: [...years(a, b), `year/deaths/unknown`], hits: hits(s, k, a, b, born) }; });
  }
  console.error(`${reg} split`);
}

const register = JSON.stringify({ parishes: Object.entries(top.parishes).map(([c, p]) => [c, p.name, p.county, p.births || 0, p.marriages || 0, p.deaths || 0]), volumes: top.volumes });
await pack('top', new Map([['register', [register]], ...top.names]));

const layouts = { parish: ['parish/'], period: ['period/'], name: ['name/'], index: ['index/', 'parish/'], year: ['year/'], top: ['top/'], 'name + period + top': ['name/', 'period/', 'top/'] };
const result = { layouts: {}, groups: {}, searches: [] };
const stat = (match) => { const s = [...sizes].filter(([f]) => match(f)).map(([, v]) => v), of = (k) => s.map((v) => v[k]); return { files: s.length, ...Object.fromEntries(['raw', 'gzip', 'brotli'].map((k) => [k, { total: of(k).reduce((a, b) => a + b, 0), median: median(of(k)), max: Math.max(...of(k)) }])), maxRows: Math.max(...of('rows')) }; };
for (const [name, parts] of Object.entries(layouts)) result.layouts[name] = stat((f) => parts.some((p) => f.startsWith(p)));
for (const g of new Set([...sizes.keys()].map((f) => f.slice(0, f.lastIndexOf('/'))))) result.groups[g] = stat((f) => f.startsWith(`${g}/`));
const show = (name, s) => console.log(`${name}: ${s.files} files; total ${kB(s.raw.total)}, gzip ${kB(s.gzip.total)}, brotli ${kB(s.brotli.total)}; median ${kB(s.raw.median)} / ${kB(s.gzip.median)} / ${kB(s.brotli.median)}; largest ${kB(s.raw.max)} / ${kB(s.gzip.max)} / ${kB(s.brotli.max)}`);
console.log('# Ways to split (raw / gzip / brotli)'); for (const [n, s] of Object.entries(result.layouts)) show(n, s);
console.log('\n# Per group'); for (const [n, s] of Object.entries(result.groups)) show(n, s);
for (const [f, v] of sizes) if (f.startsWith('top/')) { result.groups[f] = v; console.log(`${f}: ${kB(v.raw)}, gzip ${kB(v.gzip)}, brotli ${kB(v.brotli)}`); }
console.log(`\n# Five searches, ${SAMPLE} each: files, then bytes with gzip (brotli), as median / 95th percentile / largest, and the mean with gzip`);
for (const { title, plans } of searches) {
  const out = { title, hits: { median: median(plans.map((p) => p.hits)), p95: median(plans.map((p) => p.hits), 0.95), max: Math.max(...plans.map((p) => p.hits)) } };
  console.log(`${title} (records that fit: ${out.hits.median} / ${out.hits.p95} / ${out.hits.max})`);
  for (const l of ['parish', 'period', 'name', 'index', 'year']) {
    if (!plans[0][l]) { out[l] = null; console.log(`   ${l}: not possible`); continue; }
    const f = plans.map((p) => p[l].length), b = (k) => plans.map((p) => p[l].reduce((a, x) => a + (sizes.get(x)?.[k] || 0), 0)), t = (a) => ({ median: median(a), p95: median(a, 0.95), max: Math.max(...a), mean: a.reduce((x, y) => x + y, 0) / a.length });
    const s = out[l] = { files: t(f), gzip: t(b('gzip')), brotli: t(b('brotli')), raw: t(b('raw')) }, j = (x, fmt = String) => [x.median, x.p95, x.max].map(fmt).join(' / ');
    console.log(`   ${l}: files ${j(s.files)}; ${j(s.gzip, kB)} (${j(s.brotli, kB)}); mean ${kB(s.gzip.mean)}`);
  }
  result.searches.push(out);
}
saveResult('split', result);
