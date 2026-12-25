#!/usr/bin/env node
/* The same questions as measure-files.mjs for the register of seamen's houses. It is built differently: one table with
   a row per voyage (Liggare) and one with a row per enrolled seaman (Matrikel), no county and no normalised names. Its
   county is read out of the parish code. Prints counts, sizes and shares, never a value from a record.
   Usage: node scripts/research/measure-seamen.mjs        (after fetch.mjs seamen) */
import { readFileSync, statSync } from 'node:fs';
import { basename, join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { DATA, csvFiles, line, loadCore, nameKeys, readCsv, repair, saveResult, yearIn } from './registers.mjs';

const { given, surname } = nameKeys(loadCore().foldName), meta = JSON.parse(readFileSync(join(DATA, 'seamen', 'meta.json'), 'utf8'));
const pct = (n, of) => (of ? `${(100 * n / of).toFixed(1)} %` : '–'), add = (map, key) => map.set(key, (map.get(key) || 0) + 1);
const show = (map) => [...map].sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([k, v]) => `${k}:${v}`).join(' ');
/** The date a row is about, and the fields the app would need: to match, then to cite. */
const TABLES = {
  'Liggare.csv': { date: 'Paamoenstdat', match: ['Foernamn', 'Efternamn1', 'Foedelsedat', 'Foedelsefoers', 'Hemfoers'], cite: ['Paamoenstdat', 'Avmoenstdat', 'Befattning_Yrke', 'Fartyg', 'Sjoemanshus', 'Volym', 'Sida', 'Arkisnr'] },
  'Matrikel.csv': { date: 'Inskrivdat', match: ['Foernamn', 'Efternamn1', 'Foedelsedat', 'Foedelsefoers', 'Hemfoers', 'Far', 'Mor'], cite: ['Inskrivdat', 'Avfoerddat', 'Orsak', 'Sjoemanshus', 'Volym', 'Sida', 'Arkisnr'] },
};
const result = { ...meta, unpacked: csvFiles('seamen').reduce((a, f) => a + statSync(f).size, 0), tables: {} };
console.log(`# seamen\nzip ${meta.bytes}, unpacked ${result.unpacked}, ${meta.lastModified}, ETag ${meta.etag}, sha256 ${meta.sha256}`);
for (const file of csvFiles('seamen')) {
  const name = basename(file), t = TABLES[name], fields = [...t.match, ...t.cite], col = {}, empty = Object.fromEntries(fields.map((f) => [f, 0]));
  const ids = new Set(), houses = new Map(), parishes = new Set(), people = new Set(), same = new Set(), counties = new Map(), decades = new Map(), born = new Map();
  let rows = 0, columns = 0, repeated = 0, late = 0, latest = 0, slim = [], raw = 0, gz = 0;
  const flush = () => { const text = slim.join('\n'); raw += Buffer.byteLength(text) + 1; gz += gzipSync(text, { level: 9 }).length; slim = []; };
  for (const r of readCsv(file)) {
    if (!columns) { columns = r.length; r.forEach((c, i) => { col[c.trim()] = i; }); continue; }
    const g = (/** @type {string} */ c) => repair((r[col[c]] || '').trim());
    rows++; ids.add(g('ID')); if (g('Sjoemanshus')) add(houses, g('Sjoemanshus'));
    for (const f of fields) if (!g(f)) empty[f]++;
    const y = yearIn(g(t.date)), b = yearIn(g('Foedelsedat')), code = g('FSCBkod');
    if (y) add(decades, Math.floor(y / 10) * 10);
    if (b) { add(born, Math.floor(b / 10) * 10); latest = Math.max(latest, b); if (b >= 1915) late++; }
    if (/^\d{5,6}$/.test(code)) { parishes.add(code); add(counties, code.padStart(6, '0').slice(0, 2)); } else add(counties, code ? 'other' : 'none');
    const who = `${given(g('Foernamn'))}|${surname(g('Efternamn1'))}|${g('Foedelsedat').slice(0, 4)}|${code}`, event = `${who}|${g(t.date)}|${g('Fartyg')}|${g('Sjoemanshus')}`;
    people.add(who); if (y && b) { if (same.has(event)) repeated++; same.add(event); }
    slim.push(line(fields.map(g))); if (slim.length === 20_000) flush();
  }
  flush();
  const large = [...houses.values()].filter((c) => c >= 100), inLarge = large.reduce((a, c) => a + c, 0), named = rows - empty.Sjoemanshus;
  result.tables[name] = { rows, columns, ids: ids.size, houses: houses.size, largeHouses: large.length, inLargeHouses: inLarge, parishes: parishes.size, people: people.size, repeated, bornFrom1915: late, latestBirth: latest, empty, decades: Object.fromEntries(decades), born: Object.fromEntries(born), counties: Object.fromEntries(counties), slim: { raw, gzip: gz } };
  console.log(`\n${name}: ${rows} rows, ${columns} columns, unique ids ${ids.size}, ${houses.size} names of seamen's houses (${large.length} of them with a hundred rows or more, ${pct(inLarge, named)} of the rows that name one), ${parishes.size} parishes of birth, about ${people.size} people (name, year and parish of birth); the same entry again ${repeated}`);
  console.log(`  decades ${show(decades)}\n  born ${show(born)}; from 1915 ${late}, latest ${latest}\n  born in county (by parish code) ${show(counties)}`);
  console.log(`  empty ${fields.map((f) => `${f} ${pct(empty[f], rows)}`).join(', ')}\n  bytes per row: original ${(statSync(file).size / rows).toFixed(0)}, needed ${(raw / rows).toFixed(0)} (gzip ${(gz / rows).toFixed(1)}), in all ${(raw / 1e6).toFixed(0)} MB (${(gz / 1e6).toFixed(1)})`);
}
saveResult('files-seamen', result);
