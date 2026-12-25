#!/usr/bin/env node
/* How often the right record comes first, for each way of reaching the registers. 300 births are drawn at random from
   the file; each becomes a person in a small family tree (given names, "ca" and a year, the parents' names, a parish),
   which is then searched for with the matching from feat/archive-search, or with that of the app when CORE_REF is
   main:src/core.js (see registers.mjs). The same people are searched for again with worse information. The API's answer
   is worked out from the files: the records where every word asked for is among the names, as written or normalised.
   With --live, 15 of the searches are also made for real, within the limit in api.mjs, to see how well that agrees.
   Prints shares only:
     fetched      the right record is among those the matching gets to choose from
     first, five  it comes first, or among the first five (records with the same score come in any order)
     likely       it scores high enough for the app to call it likely
     other        some other record does too
     absent       some other record does when the person's own parish is taken out of the register: how often the app
                  would point at somebody else for a person who is not there
   Usage: node --max-old-space-size=4500 scripts/research/accuracy.mjs [--live] */
import { pathToFileURL } from 'node:url';
import { ask, calls } from './api.mjs';
import { BUCKETS, apiWords as words, bucketOf, fromBranch, loadCore, nameKeys, nearKey, random, recordId, records, saveResult, yearIn } from './registers.mjs';

const SAMPLE = 300, LIVE = 15, WINDOW = 3;
const { candidateScore, foldName, lev } = loadCore(), keys = nameKeys(foldName);
// The questions to the API are those of the branch, whichever version scores the answers.
const { archiveQueriesFor } = loadCore('feat/archive-search:src/core.js', 'core-questions.cjs');
// Sequences of their own, so that a change in one part draws the same people and the same mistakes as before.
const rnd = random(1914), slip = random(1915), pages = random(1916), pagesWithout = random(1917);
/** A parish code to search without, as if that parish were not in the register. */ let leaveOut = null;
const add = (map, key, v) => { const a = map.get(key); if (a) a.push(v); else map.set(key, [v]); };
const tokens = (s) => s.split(/[\s-]+/).filter(Boolean).map(foldName).filter(Boolean);

/* The births, as columns, and what they can be found by. */
const same = new Map(), once = (s) => { const v = same.get(s); if (v !== undefined) return v; same.set(s, s); return s; };
const R = { id: [], date: [], year: [], code: [], parish: [], sex: [], child: [], fg: [], fs: [], mg: [], ms: [], mod: [] };
const by = { father: new Map(), mother: new Map(), fatherMod: new Map(), motherMod: new Map(), parish: new Map(), word: new Map(), child: new Map(), fatherGiven: new Map(), motherGiven: new Map() };
const otherKey = { father: 0, mother: 0 };
const F = ['Fornamn', 'Far_fornamn', 'Far_efternamn', 'Mor_fornamn', 'Mor_efternamn'];
for (const g of records('births')) {
  const i = R.id.length, v = F.map((f) => once(g(f))), m = F.map((f) => once(g(`${f}_mod`)));
  R.id.push(g('Postid')); R.date.push(once(g('Datum'))); R.year.push(yearIn(g('Datum'))); R.code.push(once(g('SCBKOD'))); R.parish.push(once(g('Forsamling'))); R.sex.push(once(g('Kon')));
  R.child.push(v[0]); R.fg.push(v[1]); R.fs.push(v[2]); R.mg.push(v[3]); R.ms.push(v[4]); R.mod.push(m);
  if (v[1] || v[2]) add(by.father, `${keys.given(v[1])}|${keys.surname(v[2])}`, i);
  if (v[3] || v[4]) add(by.mother, `${keys.given(v[3])}|${keys.surname(v[4])}`, i);
  // The normalised spelling, where it gives another key than the name as written.
  for (const [side, a, b] of [['father', 1, 2], ['mother', 3, 4]]) { const x = `${keys.given(v[a])}|${keys.surname(v[b])}`, y = `${keys.given(m[a] || v[a])}|${keys.surname(m[b] || v[b])}`; if (y !== x && y !== '|') { add(by[`${side}Mod`], y, i); otherKey[side]++; } }
  add(by.parish, R.code[i], i);
  for (const w of new Set([...v, ...m].flatMap(words))) add(by.word, w, i);
  for (const t of new Set([...tokens(v[0]), ...tokens(m[0])])) add(by.child, t, i);
  for (const t of new Set([...tokens(v[1]), ...tokens(m[1])])) add(by.fatherGiven, t, i);
  for (const t of new Set([...tokens(v[3]), ...tokens(m[3])])) add(by.motherGiven, t, i);
}
const n = R.id.length;
for (const side of ['father', 'mother']) console.log(`${side}: ${(100 * otherKey[side] / n).toFixed(1)} % of the births have another key with the normalised spelling`);
const name = (s, g) => (s || g ? `${s}, ${g}` : '');
const candidate = (i) => ({ source: 'riksarkivet', kind: 'birth', id: R.id[i], date: R.date[i], parish: R.parish[i], child: R.child[i], father: name(R.fs[i], R.fg[i]), mother: name(R.ms[i], R.mg[i]) });
const normalised = (i) => { const [c, fg, fs, mg, ms] = R.mod[i]; return { ...candidate(i), child: c || R.child[i], father: name(fs || R.fs[i], fg || R.fg[i]), mother: name(ms || R.ms[i], mg || R.mg[i]) }; };

/* The sample: a named child, a year, a parish, and at least one parent with both names. */
const eligible = (i) => !!(R.child[i] && R.year[i] && R.code[i] && ((R.fg[i] && R.fs[i]) || (R.mg[i] && R.ms[i])));
let able = 0; for (let i = 0; i < n; i++) if (eligible(i)) able++;
const sample = []; while (sample.length < SAMPLE) { const i = Math.floor(rnd() * n); if (eligible(i) && !sample.includes(i)) sample.push(i); }

const one = (s) => s.split(/[\s-]+/)[0];
/** One letter wrong, not the first: changed, dropped or doubled. @param {string} s */
const misspell = (s) => { if (s.length < 3) return s; const p = 1 + Math.floor(slip() * (s.length - 1)), k = Math.floor(slip() * 3); return s.slice(0, p) + (k === 0 ? 'aeiourstnlkm'[Math.floor(slip() * 12)] : k === 1 ? '' : s[p] + s[p]) + s.slice(p + 1); };
const NAMES = ['child', 'fg', 'fs', 'mg', 'ms'];
const written = (i) => ({ child: R.child[i], fg: R.fg[i], fs: R.fs[i], mg: R.mg[i], ms: R.ms[i], year: R.year[i], parish: R.parish[i] });
const wrong = (t, which) => { const o = { ...t }; for (const k of which) o[k] = misspell(o[k]); return o; };
const off = () => (slip() < 0.5 ? -2 : 2);
/** Someone whose parents are not in the tree yet, with the surname the tree is assumed to have: a patronymic, or from 1870 on the father's surname. */
const edge = (i) => { const g = one(R.fg[i]), surname = R.year[i] >= 1870 ? R.fs[i] : g && `${g}${/s$/i.test(g) ? '' : 's'}${R.sex[i] === 'K' ? 'dotter' : 'son'}`; return { child: R.child[i], fg: '', fs: '', mg: '', ms: '', surname, year: R.year[i], parish: R.parish[i] }; };
const SCENARIOS = {
  'as written, year and parish right': written,
  'normalised spelling in the tree': (i) => { const t = written(i); NAMES.forEach((k, j) => { t[k] = R.mod[i][j] || t[k]; }); return t; },
  'one name misspelt': (i) => { const t = written(i), have = NAMES.filter((k) => t[k].length > 2); return wrong(t, [have[Math.floor(slip() * have.length)]]); },
  'child and both surnames misspelt': (i) => wrong(written(i), ['child', 'fs', 'ms']),
  'year two off': (i) => ({ ...written(i), year: R.year[i] + off() }),
  'parish unknown': (i) => ({ ...written(i), parish: '' }),
  'three misspelt, two years off, parish unknown': (i) => ({ ...wrong(written(i), ['child', 'fs', 'ms']), year: R.year[i] + off(), parish: '' }),
  'no parents in the tree, date and parish right': (i) => ({ ...edge(i), date: R.date[i] }),
  'no parents in the tree, year and parish right': edge,
};
/** The family tree the person sits in. @param {ReturnType<typeof written> & {surname?:string, date?:string}} t */
function tree(t) {
  const persons = { p: { id: 'p', given: t.child, surname: t.surname || '', birthDate: t.date || `ca ${t.year}`, birthPlace: t.parish ? 'home' : '' } };
  if (t.fg || t.fs) { persons.f = { id: 'f', given: t.fg, surname: t.fs, sex: 'M' }; persons.p.fatherId = 'f'; }
  if (t.mg || t.ms) { persons.m = { id: 'm', given: t.mg, surname: t.ms, sex: 'K' }; persons.p.motherId = 'm'; }
  return { persons, placeName: () => t.parish, places: { home: { name: t.parish } } };
}
/** What to sort the hits by: the level first, then the score. To the branch that is the score alone; since then a record from another parish is possible at most. */
const LEVELS = { strong: 2000, maybe: 1000, weak: 0 }, LIKELY = LEVELS.strong;
/** @param {ReturnType<typeof tree>} tr @param {any} c */
const rank = (tr, c) => { const r = candidateScore(tr.persons.p, c, { ...tr, role: 'birth' }); return LEVELS[r.level] + r.score; };

/* What each way of reaching the registers gives the matching to choose from. */
const inYears = (list, t) => (list || []).filter((i) => Math.abs(R.year[i] - t.year) <= WINDOW && R.code[i] !== leaveOut);
const PARENT = { father: ['fg', 'fs'], mother: ['mg', 'ms'] };
/** The file a parent's name is in: the rows with that name as written, and those with it as the normalised spelling. */
const nameFile = (side, spellings = [side, `${side}Mod`]) => (t) => { const [g, s] = PARENT[side].map((f) => t[f]); return g || s ? spellings.flatMap((m) => inYears(by[m].get(`${keys.given(g)}|${keys.surname(s)}`), t)) : null; };
const father = nameFile('father'), mother = nameFile('mother'), fatherWritten = nameFile('father', ['father']), motherWritten = nameFile('mother', ['mother']);
const all = (...steps) => (t) => steps.flatMap((step) => step(t) || []);
/* Near spellings: the lists of names that split-files.mjs makes say which other keys are one letter away. */
const pairsOf = {}; for (const side of ['father', 'mother']) { const m = pairsOf[side] = new Map(); for (const k of new Set([...by[side].keys(), ...by[`${side}Mod`].keys()])) { const [g, x] = k.split('|'); if (!m.has(g)) m.set(g, new Set()); m.get(g).add(x); } }
const surnames = new Set(['father', 'mother'].flatMap((s) => [...pairsOf[s].values()].flatMap((x) => [...x])));
const close = (list, w) => [...list].filter((k) => nearKey(w, k, lev));
let extraFiles = 0;
function nearSpellings(t) {
  if (!t.fg && !t.fs && !t.mg && !t.ms) return null;
  const out = new Set(), files = new Set();
  for (const [side, g, x] of [['father', t.fg, t.fs], ['mother', t.mg, t.ms]]) {
    if (!g && !x) continue; const sur = close(surnames, keys.surname(x));
    for (const a of close(pairsOf[side].keys(), keys.given(g))) for (const b of sur) if ((pairsOf[side].get(a) || new Set()).has(b)) { const k = `${a}|${b}`; files.add(`${side}${bucketOf(k, BUCKETS.births)}`); for (const i of [...inYears(by[side].get(k), t), ...inYears(by[`${side}Mod`].get(k), t)]) out.add(i); }
  }
  extraFiles = files.size; return [...out];
}
const codeOf = new Map(); for (let i = 0; i < n; i++) if (!codeOf.has(R.parish[i])) codeOf.set(R.parish[i], new Set()); for (let i = 0; i < n; i++) codeOf.get(R.parish[i]).add(R.code[i]);
const parish = (t) => (t.parish ? [...codeOf.get(t.parish)].flatMap((c) => inYears(by.parish.get(c), t)) : null);
const near = (map, want) => { const out = new Set(); for (const k of map.keys()) if (want.some((w) => w === k || (w.length >= 5 && lev(w, k) <= 1))) out.add(k); return out; };
/** Every birth in the years, less those that cannot come near the top: neither the child's name nor both parents' given names fit. */
function wholeYears(t) {
  const out = new Set(), pull = (map, s) => { const r = new Set(); for (const k of near(map, tokens(s))) for (const i of inYears(map.get(k), t)) r.add(i); return r; };
  for (const i of pull(by.child, t.child)) out.add(i);
  if (t.fg && t.mg) { const m = pull(by.motherGiven, t.mg); for (const i of pull(by.fatherGiven, t.fg)) if (m.has(i)) out.add(i); }
  return [...out];
}
const has = (list, i) => { let a = 0, b = list.length - 1; while (a <= b) { const m = (a + b) >> 1; if (list[m] === i) return true; if (list[m] < i) a = m + 1; else b = m - 1; } return false; };
/** What the API finds. @param {string} [name] what to ask for; else what archiveQueriesFor asks for, a parent's name */
function apiHits(t, name) {
  const { persons } = tree(t), q = archiveQueriesFor(persons.p, { persons }).queries.find((x) => x.role === 'birth');
  if (!q) return { hits: [], request: null };
  const [shortest, ...rest] = [...new Set(words(name || q.request.name))].map((w) => by.word.get(w) || []).sort((a, b) => a.length - b.length);
  return { hits: (shortest || []).filter((i) => R.year[i] >= q.request.yearMin && R.year[i] <= q.request.yearMax && R.code[i] !== leaveOut && rest.every((l) => has(l, i))), request: q.request };
}
/** The first `max` hits, in an order that knows nothing about the person (the API sorts by its own relevance). */
const page = (hits, max) => { if (hits.length <= max) return hits; const a = [...hits], order = leaveOut ? pagesWithout : pages; for (let i = 0; i < max; i++) { const j = i + Math.floor(order() * (a.length - i)); [a[i], a[j]] = [a[j], a[i]]; } return a.slice(0, max); };
/** One call for these names together, or null when the tree lacks one of them. */
const call = (names) => (t) => { const w = names(t); return w.every(Boolean) ? page(apiHits(t, w.join(' ')).hits, 50) : null; };

/** The child's given name within the parish: the API can be asked for that with `place` (see probe-api.mjs), which the branch never does. */
const inParish = (t) => (t.parish ? page(apiHits(t, one(t.child)).hits.filter((i) => R.parish[i] === t.parish), 50) : null);

/** Each way is one or more steps. The next step is only taken when nothing likely has turned up. */
const WAYS = {
  'A  API as the branch asks, one page (50)': [(t, api) => page(api, 50)],
  'A  API as the branch asks, four pages (200)': [(t, api) => page(api, 200)],
  'A  API in steps, up to six calls': [call((t) => [one(t.child), one(t.fg), t.fs]), call((t) => [one(t.child), one(t.mg), t.ms]), call((t) => [one(t.fg), t.fs]), call((t) => [one(t.mg), t.ms]), call((t) => [one(t.child), one(t.fg), one(t.mg)]), inParish],
  'B  parish file': [parish],
  'B  father\'s file, as written': [(t) => fatherWritten(t) || motherWritten(t)],
  'B  father\'s and mother\'s files, as written': [all(fatherWritten, motherWritten)],
  'B  the same, both spellings': [all(father, mother)],
  'B  both spellings, and the parish file': [all(father, mother, parish)],
  'B  in steps: father, mother, parish, near': [father, mother, parish, nearSpellings],
  'B  whole years (or a fuzzy database)': [wholeYears],
};
/** Ways where a record carries both spellings, so that the better score of the two counts. */
const BOTH = new Set(Object.keys(WAYS).filter((w) => /both|in steps: father|whole/.test(w)));

/** Takes the steps of a way until something likely has turned up. */
function take(steps, t, api, score) {
  const c = new Set(); let used = 0, nearFiles = -1;
  for (const step of steps) {
    const more = step(t, api); if (!more) continue;
    used++; for (const j of more) c.add(j);
    if (step === nearSpellings) nearFiles = extraFiles;
    if ([...c].some((j) => score(j) >= LIKELY)) break;
  }
  return { c, used, nearFiles };
}

/** Chance that the right one is among the first k, when those with the same score come in any order. */
const chance = (above, level, k) => (above >= k ? 0 : Math.min(1, (k - above) / (level + 1)));
const result = { eligible: able / n, scenarios: {} }, seen = new Map();
console.log(`${(100 * able / n).toFixed(1)} % of the births can be made into such a person. ${SAMPLE} drawn.`);
for (const [title, make] of Object.entries(SCENARIOS)) {
  const sum = Object.fromEntries(Object.keys(WAYS).map((w) => [w, { fetched: 0, first: 0, five: 0, likely: 0, other: 0, absent: 0, choice: [], steps: [], nearFiles: [] }])), apiSizes = [];
  for (const i of sample) {
    const t = make(i), tr = tree(t), api = apiHits(t).hits, scores = new Map(); apiSizes.push(api.length);
    leaveOut = R.code[i]; const apiWithout = apiHits(t).hits; leaveOut = null;
    const raw = (j) => { let s = scores.get(j); if (s === undefined) { s = rank(tr, candidate(j)); scores.set(j, s); } return s; };
    const best = new Map(), either = (j) => { let s = best.get(j); if (s === undefined) { s = Math.max(raw(j), rank(tr, normalised(j)), rank(tr, { ...candidate(j), normalised: normalised(j) })); best.set(j, s); } return s; };
    for (const [w, steps] of Object.entries(WAYS)) {
      const s = sum[w], score = BOTH.has(w) ? either : raw, mine = score(i), { c, used, nearFiles } = take(steps, t, api, score);
      s.choice.push(c.size); s.steps.push(used); if (nearFiles >= 0) s.nearFiles.push(nearFiles);
      leaveOut = R.code[i]; const without = steps[0] === wholeYears ? [...c].filter((j) => R.code[j] !== leaveOut) : [...take(steps, t, apiWithout, score).c]; leaveOut = null;
      if (without.some((j) => score(j) >= LIKELY)) s.absent++;
      let above = 0, level = 0, other = false; for (const j of c) if (j !== i) { const x = score(j); if (x > mine) above++; else if (x === mine) level++; if (x >= LIKELY) other = true; }
      if (other) s.other++;
      // Whole years: the record is in the files, even when wholeYears leaves it out as hopeless.
      if (steps[0] === wholeYears || c.has(i)) s.fetched++;
      if (c.has(i)) { s.first += chance(above, level, 1); s.five += chance(above, level, 5); if (mine >= LIKELY) s.likely++; }
    }
    if (title === Object.keys(SCENARIOS)[0]) seen.set(i, { t, api });
  }
  const share = (x) => x / SAMPLE, pct = (x) => `${(100 * share(x)).toFixed(0).padStart(3)} %`, mid = (a) => [...a].sort((x, y) => x - y)[a.length >> 1], over = (k) => apiSizes.filter((x) => x > k).length;
  console.log(`\n${title}      (hits for the branch's question: median ${mid(apiSizes)}, over 50 in ${pct(over(50))}, over 200 in ${pct(over(200))}, none in ${pct(SAMPLE - over(0))})`);
  result.scenarios[title] = { over50: share(over(50)), over200: share(over(200)), none: share(SAMPLE - over(0)), ways: {} };
  for (const [w, s] of Object.entries(sum)) {
    const steps = WAYS[w].map((_, k) => s.steps.filter((x) => x === k + 1).length), near = s.nearFiles;
    console.log(`  ${w.padEnd(44)} fetched ${pct(s.fetched)}  first ${pct(s.first)}  five ${pct(s.five)}  likely ${pct(s.likely)}  other ${pct(s.other)}  absent ${pct(s.absent)}  to choose from ${mid(s.choice)}${steps.length > 1 ? `  (steps ${steps.map(pct).join(', ')}${near.length ? `; near spellings: ${mid(near)} files, at most ${Math.max(...near)}` : ''})` : ''}`);
    result.scenarios[title].ways[w] = { ...Object.fromEntries(['fetched', 'first', 'five', 'likely', 'other', 'absent'].map((k) => [k, share(s[k])])), choice: mid(s.choice), steps: steps.map(share), nearFiles: near.length ? { median: mid(near), max: Math.max(...near) } : null };
  }
}

/* What a file asked for gives away to the one who serves it: how many names are in it, and, when the father's and the
   mother's files are fetched together, how many couples in the register have their names in both. */
{
  const B = BUCKETS.births, at = {}, names = {};
  for (const side of ['father', 'mother']) { at[side] = new Map([...by[side].keys(), ...by[`${side}Mod`].keys()].map((k) => [k, bucketOf(k, B)])); names[side] = Array(B).fill(0); for (const b of at[side].values()) names[side][b]++; }
  const keyOf = (side, i) => (side === 'father' ? `${keys.given(R.fg[i])}|${keys.surname(R.fs[i])}` : `${keys.given(R.mg[i])}|${keys.surname(R.ms[i])}`), pairOf = (i) => (at.father.get(keyOf('father', i)) ?? -1) * B + (at.mother.get(keyOf('mother', i)) ?? -1);
  const named = sample.filter((i) => R.fg[i] && R.fs[i] && R.mg[i] && R.ms[i]), couples = new Map(named.map((i) => [pairOf(i), new Set()]));
  for (let i = 0; i < n; i++) if (R.fs[i] && R.ms[i]) couples.get(pairOf(i))?.add(`${keyOf('father', i)}+${keyOf('mother', i)}`);
  const mid = (a, q = 0.5) => [...a].sort((x, y) => x - y)[Math.floor(q * a.length)], both = named.map((i) => couples.get(pairOf(i)).size);
  result.privacy = { namesPerFile: { father: mid(names.father), mother: mid(names.mother), least: Math.min(...names.father, ...names.mother) }, couplesPerPair: { median: mid(both), p95: mid(both, 0.95), most: Math.max(...both) } };
  console.log(`\nNames in a file: father ${mid(names.father)}, mother ${mid(names.mother)}, at least ${result.privacy.namesPerFile.least}. Couples with their names in the same two files: median ${mid(both)}, 95th percentile ${mid(both, 0.95)}, most ${Math.max(...both)}`);
}

if (process.argv.includes('--live')) {
  const file = fromBranch('supabase/functions/archive-search/adapters/riksarkivet.mjs', 'adapter.mjs', process.env.ADAPTER_REF);
  const { riksarkivet } = await import(pathToFileURL(file).href), live = { asked: 0, sameTotal: 0, moreInApi: 0, fewerInApi: 0, widest: [0, 0], onPage: 0, expected: 0, first: 0, five: 0, over50: 0, idsMatch: 0, items: 0 };
  for (const i of sample.slice(0, LIVE)) {
    const { t, api } = seen.get(i), tr = tree(t), { request } = apiHits(t);
    const res = await ask(`live-${live.asked}`, riksarkivet.buildRequest({ ...request, offset: 0 }).url), got = riksarkivet.parse(res.body, { kind: 'birth' }), want = recordId('births', R.id[i]);
    const ids = new Set(api.map((j) => recordId('births', R.id[j]))), scored = got.candidates.map((c) => ({ id: c.id, s: rank(tr, c) })), me = scored.find((c) => c.id === want);
    live.asked++; live.items += got.candidates.length; live.idsMatch += got.candidates.filter((c) => ids.has(c.id)).length; if (got.total === api.length) live.sameTotal++; else if (got.total > api.length) live.moreInApi++; else live.fewerInApi++; if (got.total > 50) live.over50++;
    if (Math.abs(got.total - api.length) > Math.abs(live.widest[0] - live.widest[1])) live.widest = [got.total, api.length]; live.expected += Math.min(1, 50 / got.total);
    if (me) { const above = scored.filter((c) => c.s > me.s).length, level = scored.filter((c) => c.s === me.s).length - 1; live.onPage++; live.first += chance(above, level, 1); live.five += chance(above, level, 5); }
  }
  console.log('\nThe same searches made for real:', live, `calls so far ${calls().length}`);
  result.live = live;
}
saveResult('accuracy', result);
