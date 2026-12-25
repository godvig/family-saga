#!/usr/bin/env node
/* How well somebody's children are told from other people's. 400 births are drawn at random, and the parents of each become
   a couple in a small family tree: their names, born about 30 years earlier, and that one child with its date and parish.
   Every other birth by a father of the same name, in the years he can have had children, is then scored for him (or for
   the mother, by a mother of the same name). The other parent on the record tells whether it is the same couple. Prints
   shares only:
     likely, possible   what the app would call them
     of the likely      how much of everything that is called likely this is
     too close          born 5 to 250 days from a child of the couple, so the mother cannot be the same. Of the children of
                        other couples about one in five is, by chance; so this tells how many in a row are other couples.
   Usage: node --max-old-space-size=3500 scripts/research/accuracy-children.mjs [mother] [no-place] [no-partner]
   with CORE_REF=main:src/core.js before it for the matching in the app, else for that of the study (see registers.mjs). */
import { loadCore, nameKeys, random, records, saveResult, yearIn } from './registers.mjs';

const SAMPLE = 400, { candidateScore, foldName, lev } = loadCore(), keys = nameKeys(foldName), rnd = random(2026);
const [forMother, noPlace, noPartner] = ['mother', 'no-place', 'no-partner'].map((a) => process.argv.includes(a));
const F = ['Fornamn', 'Far_fornamn', 'Far_efternamn', 'Mor_fornamn', 'Mor_efternamn'];
/** Where in F the names are of the parent whose children are looked for, and of the other one. */
const [[OG, OS], [PG, PS]] = forMother ? [[3, 4], [1, 2]] : [[1, 2], [3, 4]], other = forMother ? 'father' : 'mother';
const read = (/** @type {(c:string)=>string} */ g) => ({ id: g('Postid'), date: g('Datum'), year: yearIn(g('Datum')), parish: g('Forsamling'), code: g('SCBKOD'), v: F.map((f) => g(f)), m: F.map((f) => g(`${f}_mod`) || g(f)) });
/** @typedef {ReturnType<typeof read>} Birth */
const keyOf = (/** @type {string[]} */ names) => `${keys.given(names[OG])}|${keys.surname(names[OS])}`;
const isWhole = (/** @type {string} */ d) => /^\d{4}-(?!00)\d\d-(?!00)\d\d$/.test(d), dayOf = (/** @type {string} */ d) => Date.parse(`${d}T00:00:00Z`) / 864e5;

/* The couples, and all the births that the file with the parent's name would hold, in either spelling. */
/** @type {Birth[]} */ const sample = []; let seen = 0;
for (const g of records('births')) {
  if (F.slice(1).some((f) => !g(f)) || !g('SCBKOD') || !isWhole(g('Datum'))) continue;
  const at = seen++ < SAMPLE ? seen - 1 : Math.floor(rnd() * seen); if (at < SAMPLE) sample[at] = read(g);
}
const files = new Map(sample.map((t) => [keyOf(t.v), /** @type {Birth[]} */ ([])]));
for (const g of records('births')) { if (!g(F[OG]) && !g(F[OS])) continue; const r = read(g); for (const k of new Set([keyOf(r.v), keyOf(r.m)])) files.get(k)?.push(r); }

/* Whether it is the same name is judged by the keys of the files, in which Olsdotter is Olofsdotter, and not by the matching. */
const alike = (/** @type {string} */ a, /** @type {string} */ b) => { const x = foldName(a), y = foldName(b); return (x.length >= 5 && lev(x, y) <= 1) || (a.endsWith('.') && x.length > 1 && y.startsWith(x)); };
/** Is one of the words in this name the same in both records, as written or normalised? Of the given names, the first. @param {Birth} r @param {Birth} t @param {number} i */
const share = (r, t, i, first = false) => {
  const key = first ? keys.given : keys.surname, words = (/** @type {Birth} */ x) => [x.v[i], x.m[i]].flatMap((n) => n.split(/[\s-]+/).slice(0, first ? 1 : undefined)).filter((w) => key(w));
  return words(r).some((a) => words(t).some((b) => key(a) === key(b) || alike(a, b) || alike(b, a)));
};
/** How the other parent on the record compares with the one in the tree. @param {Birth} r @param {Birth} t */
const otherParent = (r, t) => (!r.v[PG] ? `no ${other}` : !share(r, t, PG, true) ? 'another given name' : !r.v[PS] ? 'the given name, no surname' : share(r, t, PS) ? 'both names' : 'the given name, another surname');

const name = (/** @type {string[]} */ n, /** @type {number} */ g) => (n[g] || n[g + 1] ? `${n[g + 1]}, ${n[g]}` : '');
const record = (/** @type {Birth} */ r) => ({ kind: 'birth', date: r.date, parish: r.parish, child: r.v[0], father: name(r.v, 1), mother: name(r.v, 3), normalised: { child: r.m[0], father: name(r.m, 1), mother: name(r.m, 3) } });

/** @type {Record<string, {n:number, likely:number, possible:number, dated:number, close:number}>} */ const rows = {};
let likely = 0, found = 0, wrong = 0; const possible = [];
for (const t of sample) {
  const parent = (/** @type {string} */ id, /** @type {number} */ g, /** @type {string} */ sex) => ({ id, given: t.v[g], surname: t.v[g + 1], sex, birthDate: `ca ${t.year - 30}`, spouseIds: noPartner ? [] : [id === 'f' ? 'm' : 'f'] });
  const persons = { f: parent('f', 1, 'M'), m: parent('m', 3, 'K'), c: { id: 'c', given: t.v[0], birthDate: t.date, birthPlace: 'home', fatherId: noPartner && forMother ? '' : 'f', motherId: noPartner && !forMother ? '' : 'm' } };
  const home = noPlace ? '' : t.parish, ctx = { persons, role: 'child', placeName: () => home, places: { home: { name: home } } };
  const file = (files.get(keyOf(t.v)) || []).filter((r) => r.id !== t.id && r.year >= t.year - 14 && r.year <= t.year + (forMother ? 16 : 30));
  const theirs = [t, ...file.filter((r) => r.code === t.code && otherParent(r, t) === 'both names')].filter((r) => isWhole(r.date)).map((r) => dayOf(r.date));
  let maybes = 0, sure = 0, off = 0;
  for (const r of file) {
    const here = r.code === t.code, who = otherParent(r, t), row = rows[`${here ? 'the same parish' : 'another parish '} · ${who}`] ||= { n: 0, likely: 0, possible: 0, dated: 0, close: 0 };
    const { level } = candidateScore(forMother ? persons.m : persons.f, record(r), ctx);
    row.n++; if (level === 'strong') { row.likely++; sure++; if (who !== 'both names') off++; } else if (level === 'maybe') { row.possible++; maybes++; }
    if (here && isWhole(r.date)) { row.dated++; if (theirs.some((d) => Math.abs(d - dayOf(r.date)) > 5 && Math.abs(d - dayOf(r.date)) < 250)) row.close++; }
  }
  likely += sure; if (sure) found++; if (off) wrong++; possible.push(maybes);
}
const pct = (/** @type {number} */ a, /** @type {number} */ b) => (b ? `${(100 * a / b).toFixed(1)} %` : '–').padStart(7);
for (const [k, r] of Object.entries(rows).sort(([a], [b]) => b.localeCompare(a))) console.log(`${k.padEnd(50)} ${String(r.n).padStart(6)} births   likely ${pct(r.likely, r.n)}   possible ${pct(r.possible, r.n)}   of the likely ${pct(r.likely, likely)}   too close ${pct(r.close, r.dated)}`);
possible.sort((a, b) => a - b);
console.log(`\nOf ${SAMPLE} searches ${pct(found, SAMPLE).trim()} find something likely, and ${pct(wrong, SAMPLE).trim()} something likely with another ${other}. Possible ones in a search: median ${possible[SAMPLE >> 1]}, 90th percentile ${possible[Math.floor(SAMPLE * 0.9)]}, most ${possible.at(-1)}`);
saveResult(`accuracy-children${[forMother && '-mother', noPlace && '-no-place', noPartner && '-no-partner'].filter(Boolean).join('')}`, { rows, likely, found: found / SAMPLE, wrong: wrong / SAMPLE, possible: { median: possible[SAMPLE >> 1], p90: possible[Math.floor(SAMPLE * 0.9)], most: possible.at(-1) } });
