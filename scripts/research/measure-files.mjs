#!/usr/bin/env node
/* What the register files hold: size, shape, coverage, empty fields, how the normalised names (_mod) differ from the
   names as written, and events recorded more than once. Prints counts, sizes and shares, never a value from a record
   (parishes are counted, not listed; counties and the registers' own titles are named).
   Usage: node --max-old-space-size=3500 scripts/research/measure-files.mjs        (after fetch.mjs) */
import { readFileSync, statSync } from 'node:fs';
import { basename, join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { DATA, SLIM, csvFiles, line, loadCore, nameKeys, readCsv, records, repair, saveResult, volumeTable, yearIn } from './registers.mjs';

const { foldName } = loadCore(), { given: first, surname } = nameKeys(foldName);
const TITLES = /register|visby dödbok/i; // a row with its columns shifted has something else in Databasnamn
const pct = (n, of) => (of ? `${(100 * n / of).toFixed(1)} %` : '–');
const add = (map, key, by = 1) => map.set(key, (map.get(key) || 0) + by);

/** Fields that searching, matching and citing need, and the pairs of names that exist both as written and normalised. */
const NEEDED = {
  births: ['Datum', 'Datum_avser', 'Forsamling', 'Fornamn', 'Kon', 'Far_fornamn', 'Far_efternamn', 'Mor_fornamn', 'Mor_efternamn', 'Mor_fodelsear_alder', 'Far_ort', 'Far_yrke', 'Dodfodd', 'Referenskod', 'Volym', 'Sida', 'BildID'],
  marriages: ['Datum', 'Datum_avser', 'Forsamling', 'Brudgum_fornamn', 'Brudgum_efternamn', 'Brud_fornamn', 'Brud_efternamn', 'Brudgum_alder', 'Brud_Alder', 'Brudgum_hemort', 'Brud_hemort', 'Brudgum_yrke', 'Referenskod', 'Volym', 'Sida', 'BildID'],
  deaths: ['Datum', 'Datum_avser', 'Forsamling', 'Fornamn', 'Efternamn', 'Kon', 'Ar', 'Alder', 'Civilstand', 'Hemort', 'Yrke', 'Dodsorsak', 'Anhorig_fornamn', 'Anhorig_efternamn', 'Anhorig_relation', 'Referenskod', 'Volym', 'Sida', 'BildID'],
};
const PAIRS = {
  births: ['Fornamn', 'Far_fornamn', 'Far_efternamn', 'Mor_fornamn', 'Mor_efternamn'],
  marriages: ['Brudgum_fornamn', 'Brudgum_efternamn', 'Brud_fornamn', 'Brud_efternamn'],
  deaths: ['Fornamn', 'Efternamn', 'Anhorig_fornamn', 'Anhorig_efternamn'],
};
/** The last year Riksarkivet gives for each register; a later one is taken to be mistyped and left out of the spans of years. */
const LAST = { births: 1914, marriages: 1929, deaths: 1951 };
/** The people an event is about, as [given, surname]: with the date they say whether two records are the same event. */
const WHO = {
  births: (g) => [[g('Fornamn'), ''], [g('Far_fornamn'), g('Far_efternamn')], [g('Mor_fornamn'), g('Mor_efternamn')]],
  marriages: (g) => [[g('Brudgum_fornamn'), g('Brudgum_efternamn')], [g('Brud_fornamn'), g('Brud_efternamn')]],
  deaths: (g) => [[g('Fornamn'), g('Efternamn')]],
};

for (const reg of Object.keys(NEEDED)) {
  const meta = JSON.parse(readFileSync(join(DATA, reg, 'meta.json'), 'utf8'));
  const files = csvFiles(reg).map((f) => {
    let rows = -1, columns = 0, brokenLines = 0;
    const widths = new Map();
    for (const r of readCsv(f)) { if (rows < 0) columns = r.filter((c) => c.trim()).length; else { if (!/^\d+$/.test(r[0])) brokenLines++; add(widths, r.length); } rows++; }
    return { file: basename(f), bytes: statSync(f).size, rows, columns, brokenLines, widths: Object.fromEntries(widths) };
  });

  let n = 0, noYear = 0, partDate = 0, nullWords = 0, brokenRows = 0, tooLate = 0, kinFrom1922 = 0;
  const parishes = new Set(), codes = new Set(), counties = new Map(), decades = new Map(), titles = new Map(), kinds = new Map(), filled = new Map(), ids = new Set(), names = new Map();
  const image = { image: 0, volumeOnly: 0, other: 0, none: 0 };
  const pairs = Object.fromEntries(PAIRS[reg].map((f) => [f, { both: 0, same: 0, letterCase: 0, folds: 0, stem: 0, other: 0, onlyWritten: 0, onlyMod: 0, neither: 0, written: new Set(), mod: new Set() }]));
  const events = new Map();
  let usable = 0;
  for (const raw of records(reg, { raw: true })) {
    const g = (/** @type {string} */ c) => { const v = raw(c); return v === 'NULL' ? '' : repair(v); };
    n++;
    ids.add(raw('Postid') || raw('PostID'));
    const date = g('Datum'), y = yearIn(date), county = g('Lan'), title = g('Databasnamn');
    if (!y) noYear++; else { add(decades, Math.floor(y / 10) * 10); if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) partDate++; }
    const c = counties.get(county) || { rows: 0, from: 9999, to: 0, parishes: new Set() };
    c.rows++; c.parishes.add(g('Forsamling')); if (y > LAST[reg]) tooLate++; else if (y) { c.from = Math.min(c.from, y); c.to = Math.max(c.to, y); } counties.set(county, c);
    parishes.add(`${county}|${g('Forsamling')}`); codes.add(g('SCBKOD'));
    add(titles, TITLES.test(title) ? title : '(shifted columns)'); add(kinds, g('Datum_avser').toLowerCase() || '(empty)');
    let broken = false;
    for (const f of NEEDED[reg]) { if (g(f)) add(filled, f); if (raw(f) === 'NULL') nullWords++; }
    for (const f of PAIRS[reg]) {
      if (raw(f) !== 'NULL' && repair(raw(f)) !== raw(f)) broken = true;
      const a = g(f), b = g(`${f}_mod`), p = pairs[f];
      if (a) p.written.add(a); if (b) p.mod.add(b);
      if (!a && !b) p.neither++; else if (!b) p.onlyWritten++; else if (!a) p.onlyMod++;
      else {
        p.both++;
        if (a === b) p.same++; else if (a.toLowerCase() === b.toLowerCase()) p.letterCase++;
        else if (a.split(/\s+/).map(foldName).join(' ') === b.split(/\s+/).map(foldName).join(' ')) p.folds++;
        else if (/efternamn/i.test(f) && surname(a) === surname(b)) p.stem++; else p.other++;
      }
    }
    if (broken) brokenRows++;
    if (reg === 'deaths') { // which names a death can be found by; and relatives named so late that some may be alive
      const kin = !!(g('Anhorig_fornamn') || g('Anhorig_efternamn')); if (kin && y >= 1922 && y <= LAST.deaths) kinFrom1922++;
      add(names, [g('Fornamn') && 'given name', g('Efternamn') && 'surname', kin && 'relative'].filter(Boolean).join(' + ') || 'none');
    }
    const b = g('BildID');
    if (/^(\d{8}|[A-Z]\d{7})_\d{5}$/.test(b)) image.image++; else if (/^(\d{8}|[A-Z]\d{7})$/.test(b)) image.volumeOnly++; else if (b) image.other++; else image.none++;

    // The same event more than once: same full date and the same people, by first given name and surname.
    const who = WHO[reg](g);
    if (/^\d{4}-\d{2}-\d{2}$/.test(date) && who.every(([x]) => x) && who.some(([, x]) => x)) {
      usable++;
      const key = `${date}|${who.map(([x, s]) => `${first(x)} ${surname(s)}`).join('|')}`;
      const place = `${county}|${g('Forsamling')}`, book = `${g('Referenskod')}|${g('Volym')}`, e = events.get(key);
      if (!e) events.set(key, { n: 1, place, title, book, places: 1, titles: 1, books: 1 });
      else { e.n++; if (e.place !== place) e.places = 2; if (e.title !== title) e.titles = 2; if (e.book !== book) e.books = 2; }
    }
  }
  const dup = { usable, extra: 0, acrossRegisters: 0, acrossParishes: 0, acrossBooks: 0, sameBook: 0 };
  for (const e of events.values()) if (e.n > 1) {
    const extra = e.n - 1; dup.extra += extra;
    if (e.titles > 1) dup.acrossRegisters += extra; else if (e.places > 1) dup.acrossParishes += extra; else if (e.books > 1) dup.acrossBooks += extra; else dup.sameBook += extra;
  }
  events.clear();

  // Riksarkivet says that a parish may be in more than one register. In parishes and years that two registers both
  // cover: how many rows have a twin in the other one (same parish, day and first given name)? And the size of a row
  // with only the fields the app needs, as UTF-8 lines in the files' own order.
  const cells = new Map(), twins = new Map(), size = { match: 0, spell: 0, all: 0 }, vol = volumeTable(), slim = SLIM[reg], gz = { match: 0, spell: 0, all: 0 };
  /** @type {Record<string, string[]>} */ const pack = { match: [], spell: [], all: [] };
  const flush = () => { for (const k of Object.keys(pack)) { if (pack[k].length) gz[k] += gzipSync(pack[k].join('\n'), { level: 9 }).length; pack[k] = []; } };
  for (const g of records(reg)) {
    const row = slim.row(g, vol, foldName), m = slim.match.length, cut = { match: line(row.slice(0, m)), spell: line(row.slice(0, m + slim.spell.length)), all: line(row) };
    for (const [k, text] of Object.entries(cut)) { size[k] += Buffer.byteLength(text) + 1; pack[k].push(text); }
    if (pack.all.length === 20_000) flush();
    const title = g('Databasnamn'), y = yearIn(g('Datum')); if (!y || !TITLES.test(title) || !g('SCBKOD')) continue;
    const cell = `${g('SCBKOD')}|${y}`, t = cells.get(cell) || {}; t[title] = (t[title] || 0) + 1; cells.set(cell, t);
  }
  flush();
  const shared = new Set([...cells].filter(([, t]) => Object.keys(t).length > 1).map(([c]) => c));
  let inShared = 0, twinned = 0;
  for (const g of records(reg)) {
    const cell = `${g('SCBKOD')}|${yearIn(g('Datum'))}`; if (!shared.has(cell)) continue;
    inShared++; const key = `${cell}|${g('Datum')}|${first(WHO[reg](g)[0][0])}`, t = twins.get(key) || {}; t[g('Databasnamn')] = (t[g('Databasnamn')] || 0) + 1; twins.set(key, t);
  }
  for (const t of twins.values()) { const c = Object.values(t).sort((a, b) => b - a); if (c.length > 1) twinned += c.slice(1).reduce((a, b) => a + b, 0); }
  const overlap = { parishYears: shared.size, parishes: new Set([...shared].map((c) => c.split('|')[0])).size, rows: inShared, twinned };
  const slimRow = { rows: n, total: size, gzip: gz, volumes: vol.table.size, original: files.reduce((a, f) => a + f.bytes, 0) };

  const sorted = (m) => [...m].sort((a, b) => (a[0] < b[0] ? -1 : 1));
  const result = {
    ...meta, unpacked: files.reduce((a, f) => a + f.bytes, 0), rows: n, uniqueIds: ids.size, files, parishes: parishes.size, parishCodes: codes.size, noYear, tooLate, partDate, nullWords, brokenRows, names: Object.fromEntries(sorted(names)), kinFrom1922,
    counties: Object.fromEntries(sorted(counties).map(([k, v]) => [k, { ...v, parishes: v.parishes.size }])), decades: Object.fromEntries(sorted(decades)), titles: Object.fromEntries(titles), kinds: Object.fromEntries(kinds),
    empty: Object.fromEntries(NEEDED[reg].map((f) => [f, n - (filled.get(f) || 0)])), image,
    pairs: Object.fromEntries(Object.entries(pairs).map(([f, p]) => [f, { ...p, written: p.written.size, mod: p.mod.size }])), dup, overlap, slimRow,
  };
  saveResult(`files-${reg}`, result);

  console.log(`\n# ${reg}\nzip ${meta.bytes}, unpacked ${result.unpacked}, rows ${n}, unique ids ${ids.size}, columns ${[...new Set(files.map((f) => f.columns))].join('/')}, parishes ${parishes.size} (codes ${codes.size}), lines without id ${files.reduce((a, f) => a + f.brokenLines, 0)}`);
  console.log(`no year ${noYear}, a year after ${LAST[reg]} ${tooLate}, incomplete date ${partDate}, rows with broken characters in a name ${brokenRows} (${pct(brokenRows, n)})`);
  if (names.size) console.log('  names on the record', result.names, `\n  a relative named from 1922 to ${LAST[reg]}: ${kinFrom1922}`);
  for (const [k, v] of Object.entries(result.counties)) console.log(`  ${k}: ${v.rows} rows, ${v.parishes} parishes, ${v.from}–${v.to}`);
  console.log('  decades', Object.entries(result.decades).map(([d, c]) => `${d}:${c}`).join(' '));
  console.log('  registers', result.titles, '\n  date means', result.kinds);
  console.log('  empty', NEEDED[reg].map((f) => `${f} ${pct(result.empty[f], n)}`).join(', '), '\n  image', Object.entries(image).map(([k, v]) => `${k} ${pct(v, n)}`).join(', '));
  for (const [f, p] of Object.entries(result.pairs)) console.log(`  ${f}: both ${pct(p.both, n)}; of those same ${pct(p.same, p.both)}, case ${pct(p.letterCase, p.both)}, folds ${pct(p.folds, p.both)}, same patronymic ${pct(p.stem, p.both)}, other ${pct(p.other, p.both)}; only written ${pct(p.onlyWritten, n)}, only _mod ${pct(p.onlyMod, n)}; distinct ${p.written} → ${p.mod}`);
  console.log(`  recorded more than once: ${dup.extra} of ${usable} (${pct(dup.extra, usable)}): across registers ${dup.acrossRegisters}, across parishes ${dup.acrossParishes}, across books ${dup.acrossBooks}, same book ${dup.sameBook}`);
  console.log(`  two registers cover the same parish and year: ${overlap.parishes} parishes, ${overlap.parishYears} parish-years, ${overlap.rows} rows, ${overlap.twinned} with a twin in the other`);
  const per = (k) => `${(size[k] / n).toFixed(0)} (gzip ${(gz[k] / n).toFixed(1)}), in all ${(size[k] / 1e6).toFixed(0)} MB (${(gz[k] / 1e6).toFixed(1)})`;
  console.log(`  bytes per row: original ${(slimRow.original / n).toFixed(0)}; to match ${per('match')}; with normalised names ${per('spell')}; with citation ${per('all')}; ${vol.table.size} volumes`);
}
