#!/usr/bin/env node
/* Riksarkivet's search API beside the files: how many records each has, for which years and parishes, how the API
   matches names, whether an id in the API can be worked out from the file's Postid, and what one record holds in the one
   and not in the other. The first run makes 19 calls, a later one none (see api.mjs). If accuracy.mjs --live has been
   run, its answers are checked too. Prints counts, shares and field names, never a name or a record.
   Usage: node --max-old-space-size=3000 scripts/research/probe-api.mjs */
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { ask, calls } from './api.mjs';
import { DATA, apiWords, random, recordId, records, saveResult, yearIn } from './registers.mjs';

const SITE = { Origin: 'https://xn--slktsagan-w2a.se' }; // the app's address, to see whether a browser there may read the answer
const type = (/** @type {string} */ t) => `ObjectType:Register;Type:${t}`, facet = (a, name) => (a.body.facets || []).find((f) => f.name === name)?.values || [];
const NAMES = ['Fornamn', 'Far_fornamn', 'Far_efternamn', 'Mor_fornamn', 'Mor_efternamn'];

/* What there is */
const bare = await ask('births-all', { facet: type('BirthRecord'), limit: 3 }, SITE);
const all = await ask('register-star', { text: '*', facet: 'ObjectType:Register', limit: 1 });
const births = await ask('births-star', { text: '*', facet: type('BirthRecord'), limit: 3 }, SITE);
const early = await ask('births-to-1914', { text: '*', facet: type('BirthRecord'), year_max: 1914, sort: 'timeDesc', limit: 5 });
const late = await ask('births-1915', { text: '*', facet: type('BirthRecord'), year_min: 1915, sort: 'timeDesc', limit: 5 });
const marriages = await ask('marriages-star', { text: '*', facet: type('MarriageRecord'), limit: 3 });
const lateMarriages = await ask('marriages-1930', { text: '*', facet: type('MarriageRecord'), year_min: 1930, sort: 'timeDesc', limit: 5 });
const deaths = await ask('deaths-star', { text: '*', facet: type('DeathRecord'), limit: 1 });
const n = (a) => a.body.totalHits;
console.log(`# What the API has
without a word to search for: status ${bare.status}; text=* works
records in registers ${n(all)}: births ${n(births)}, marriages ${n(marriages)}, deaths ${n(deaths)}
births to 1914 ${n(early)}, from 1915 ${n(late)} (the latest from ${Math.max(...late.body.items.map((i) => yearIn(i.metadata.date)))}), without a year ${n(births) - n(early) - n(late)}; marriages from 1930 ${n(lateMarriages)}`);
/** The places of an answer as a tree of places in places; the leaves are parishes. */
const leaves = (v, depth = 0) => { const s = (v.subFacets || []).flatMap((x) => x.values); return depth === 3 || !s.length ? [v] : s.flatMap((x) => leaves(x, depth + 1)); };
const inside = (v) => (v.subFacets || []).flatMap((s) => s.values);
console.log(`births from 1915 by province: ${facet(late, 'Place').flatMap(inside).map((v) => `${v.value} ${v.hits}`).join(', ')}, no place ${n(late) - facet(late, 'Place').reduce((a, v) => a + v.hits, 0)}`);

/* Parish by parish */
const plain = (/** @type {string} */ s) => s.toLowerCase().normalize('NFC').replace(/\b(\d{4}-?(\d{4})?)\b/g, '').replace(/(stads|lands)?(församling|förs|socken|sn)$/g, '').replace(/\s+/g, ' ').trim().replace(/s$/, '');
const wanted = new Map(), found = new Map(), api = join(DATA, 'api'), result = { totals: { births: n(births), birthsTo1914: n(early), birthsFrom1915: n(late), marriages: n(marriages), deaths: n(deaths) }, parishes: {}, names: [], ids: {} };
for (const f of readdirSync(api).filter((x) => x !== 'calls.json')) for (const i of JSON.parse(readFileSync(join(api, f), 'utf8')).body.items || []) wanted.set(i.id, i);
const QUERIES = [['name-karl', 'Karl Olsson', 1850, 1852], ['name-carl', 'Carl Olsson', 1850, 1852], ['name-marten', 'Martensson', 1850, 1850], ['name-maarten', 'Mårtensson', 1850, 1850]]
  .map(([label, name, from, to]) => ({ label, words: apiWords(String(name)), name, from, to, written: 0, either: 0 }));
const pick = {}, in1850 = new Map(); let chance = random(11);
console.log('\n# Parish by parish');
for (const [reg, answer, last] of /** @type {[string, any, number][]} */ ([['births', early, 1914], ['marriages', marriages, 9999]])) {
  const file = new Map(), there = new Map(); let rows = 0, best = 0;
  for (const g of records(reg)) {
    const y = yearIn(g('Datum')), id = recordId(/** @type {'births'} */ (reg), g('Postid')), hit = wanted.get(id);
    if (hit) found.set(id, hit.metadata.date === g('Datum'));
    if (y <= last) { rows++; const p = plain(g('Forsamling')); file.set(p, (file.get(p) || 0) + 1); }
    if (y && /_\d{5}$/.test(g('BildID'))) { const x = chance(); if (x > best) { best = x; pick[reg] = { id, image: g('BildID'), volume: g('Volym'), ref: g('Referenskod') }; } }
    if (reg === 'births' && y === 1850 && /^\p{L}+$/u.test(g('Forsamling'))) { const p = in1850.get(g('Forsamling')) || { births: 0, anna: 0 }; p.births++; if (NAMES.some((f) => [...apiWords(g(f)), ...apiWords(g(`${f}_mod`))].includes('anna'))) p.anna++; in1850.set(g('Forsamling'), p); }
    if (reg === 'births') for (const q of QUERIES) if (y >= q.from && y <= q.to) {
      const a = NAMES.flatMap((f) => apiWords(g(f))), b = [...a, ...NAMES.flatMap((f) => apiWords(g(`${f}_mod`)))];
      if (q.words.every((w) => a.includes(w))) q.written++; if (q.words.every((w) => b.includes(w))) q.either++;
    }
  }
  chance = random(12);
  for (const v of facet(answer, 'Place').flatMap((x) => leaves(x))) { const p = plain(v.value); there.set(p, (there.get(p) || 0) + v.hits); }
  const both = [...file.keys()].filter((p) => there.has(p)), same = both.filter((p) => file.get(p) === there.get(p)), more = both.filter((p) => there.get(p) > file.get(p));
  result.parishes[reg] = { rows, api: n(answer), both: both.length, same: same.length, more: more.length, moreRecords: more.reduce((a, p) => a + there.get(p) - file.get(p), 0) };
  console.log(`${reg}: file ${rows}, API ${n(answer)}; ${both.length} parishes have the same name in both, ${same.length} of them the same number of records; the API has more in ${more.length} (${result.parishes[reg].moreRecords} records)`);
}

/* Names */
console.log('\n# How names are matched: hits in the API, and records in the file where every word is among the names');
for (const q of QUERIES) { const a = await ask(q.label, { name: q.name, facet: type('BirthRecord'), year_min: q.from, year_max: q.to, limit: 50 }); result.names.push({ query: q.name, api: n(a), written: q.written, either: q.either }); console.log(`${q.name} ${q.from}–${q.to}: API ${n(a)}; as written ${q.written}, as written or normalised ${q.either}`); }
{ // within a parish: the one with the most births in 1850, among those with a name of one word
  const [parish, there] = [...in1850].sort((a, b) => b[1].births - a[1].births)[0], a = await ask('name-in-parish', { name: 'Anna', place: parish, facet: type('BirthRecord'), year_min: 1850, year_max: 1850, limit: 1 });
  result.inParish = { api: n(a), file: there.anna, births: there.births }; console.log(`Anna 1850 with place=<the parish with the most births that year>: API ${n(a)}; in the file ${there.anna} of the parish's ${there.births}`);
}

/* Ids */
const items = [...wanted.values()], old = items.filter((i) => yearIn(i.metadata.date) < 1915), hits = old.filter((i) => found.has(i.id));
result.ids = { before1915: old.length, inFile: hits.length, sameDate: hits.filter((i) => found.get(i.id)).length, from1915: items.length - old.length, from1915InFile: items.filter((i) => !old.includes(i) && found.has(i.id)).length };
console.log(`\n# Ids: of ${old.length} records before 1915 in the saved answers, the id worked out from Postid is in the file for ${hits.length}, with the same date for ${result.ids.sameDate}; of ${result.ids.from1915} from 1915 on, for ${result.ids.from1915InFile}`);

/* One record */
const at = (/** @type {string} */ id) => `https://data.riksarkivet.se/register/${id}`, first = births.body.items[0].id;
const html = await ask('link-html', at(first), { Accept: 'text/html' }), ld = await ask('link-ld', at(first), { Accept: 'application/ld+json' }), ext = await ask('link-jsonld', `${at(first)}.jsonld`, { Accept: 'application/ld+json' });
console.log(`\n# A record's own address: ${html.status} ${html.headers['content-type']} for a browser, ${ld.status} ${ld.headers['content-type']} for linked data, ${ext.status} with .jsonld`);
for (const reg of ['births', 'marriages']) {
  const a = await ask(`record-${reg}`, at(pick[reg].id)), text = JSON.stringify(a.body), p = pick[reg];
  console.log(`${reg}, one with an image, by the id worked out from the file: ${a.status}; fields ${Object.keys(a.body).join(', ')}; the volume of the image ${text.includes(p.image.slice(0, 8)) ? 'is' : 'is not'} there, the image of the page ${text.includes(p.image) ? 'is' : 'is not'}`);
}
const recent = await ask('record-late', late.body.items[0]._links.self); console.log(`a birth from 1915 on: ${recent.status}; fields ${Object.keys(recent.body).join(', ')}`);

const log = calls(), ms = log.filter((c) => c.status === 200).map((c) => c.ms).sort((a, b) => a - b), head = births.headers;
console.log(`\n# Answers: ${log.length} calls in all; ${ms[0]} to ${ms[ms.length - 1]} ms, median ${ms[ms.length >> 1]}; access-control-allow-origin: ${head['access-control-allow-origin'] || 'missing'}; headers about a limit: ${Object.keys(head).filter((h) => /rate|limit|retry/i.test(h)).join(', ') || 'none'}`);
result.calls = { made: log.length, medianMs: ms[ms.length >> 1] };
saveResult('api', result);
