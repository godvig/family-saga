import { readFileSync } from 'node:fs';
import { describe, it, expect, vi } from 'vitest';
import core from '../src/core.js';
import { FORMAT, fileOf, personKey } from '../src/app/names.js';
import { COLUMNS, birth, others, registerFiles, wedding } from './register-files.mjs';

vi.stubGlobal('KinCore', core);
const { AUTO_KB, NEAR_KB, HOST, nearNames, birthRecord, marriageRecord, makeClient, makeSearch, planSearch, readInfo, rowsIn } = await import('../src/app/registers.js');
const { gunzipSync } = await import('node:zlib');

const nowYear = 2026;
const places = { by: { id: 'by', name: 'Exempelby sn' }, rode: { id: 'rode', name: 'Röke' }, skane: { id: 'skane', name: 'Skåne' } };
const anna = (x = {}) => ({ kind: 'person', id: 'anna', given: 'Anna', surname: 'Nilsdotter', sex: 'K', birthDate: '1870', birthPlace: 'by', deathDate: '1940', spouseIds: [], events: [], citations: [], ...x });
const nils = (x = {}) => ({ kind: 'person', id: 'nils', given: 'Nils', surname: 'Olsson', sex: 'M', birthDate: '1840', deathDate: '1900', ...x });
const kerstin = (x = {}) => ({ kind: 'person', id: 'kerstin', given: 'Kerstin', surname: 'Persdotter', sex: 'K', birthDate: '1842', deathDate: '1910', ...x });
const ctxOf = (...people) => ({ persons: Object.fromEntries(people.map((p) => [p.id, p])), places, nowYear });
const infoOf = (files) => readInfo(JSON.parse(String(gunzipSync(Object.entries(files).find(([k]) => k.endsWith('register.json.gz'))[1]))));

/** A host with these files. `asked` is what it was asked for, and `files` can be changed. */
function host(files) {
  const h = { files, asked: [], opts: [] };
  h.fetch = async (url, opts) => { expect(url.startsWith(HOST)).toBe(true); const path = url.slice(HOST.length); h.asked.push(path); h.opts.push(opts); return h.files[path] ? new Response(h.files[path]) : new Response('', { status: 404 }); };
  return h;
}
const searching = (files, clock) => { const h = host(files), client = makeClient({ fetch: h.fetch }); return { h, client, ...makeSearch(client, clock) }; };
const short = (h) => h.asked.map((p) => p.replace(/^1\/\w+\//, ''));

describe('registers: from a name to a file', () => {
  it('agrees with the repository that makes the files', () => {
    const list = JSON.parse(readFileSync(new URL('names.json', import.meta.url), 'utf8')); expect(list.length).toBeGreaterThanOrEqual(20); expect(FORMAT).toBe(1);
    for (const { given, surname, key, of1024, of512 } of list) expect([personKey(given, surname), fileOf(key, 1024), fileOf(key, 512)], `${given} ${surname}`).toEqual([key, of1024, of512]);
  });
});

describe('registers: reading', () => {
  const info = infoOf(registerFiles([birth()]));
  it('takes the rows of one key and of the years asked for', () => {
    const row = (x) => COLUMNS.map((c) => birth(x)[c] || '').join('\t');
    const text = ['#nils|ol+', row({ id: 'a' }), row({ id: 'b', date: '1890-01-01' }), row({ id: 'c', date: '1870-??-??' }), '#per|ol+', row({ id: 'd' })].join('\n');
    expect(rowsIn(text, COLUMNS, { key: 'nils|ol+', from: 1869, to: 1871 }).map((r) => r.id)).toEqual(['a', 'c']);
    expect(rowsIn(text, COLUMNS, { from: 1800, to: 1900 }).map((r) => r.id)).toEqual(['a', 'b', 'c', 'd']);
    expect(rowsIn('', COLUMNS, { from: 1800, to: 1900 })).toEqual([]);
  });
  it('makes a record that the matching reads, with the reference and the image', () => {
    expect(birthRecord(birth({ id: '7', kind: 'd', fatherGivenMod: 'Nicolaus' }), info)).toMatchObject({ id: 'births/7', dateOf: 'd', parish: 'Exempelby', county: 'Exempels län', father: 'Olsson, Nils', mother: 'Persdotter, Kerstin', normalised: { child: undefined, father: 'Olsson, Nicolaus', mother: '' },
      citation: 'Exempelby kyrkoarkiv, Födelse- och dopböcker, SE/XX/12345/C:3, bildid: 00012345_00017, sid 12', url: 'https://sok.riksarkivet.se/bildvisning/00012345_00017' });
    expect(birthRecord(birth({ volume: '1' }), info).url).toBe('');
    expect(birthRecord(birth({ image: '' }), info).url).toBe('');
    expect(birthRecord(birth({ volume: '2', page: '' }), info).citation).toBe('Exempelby kyrkoarkiv, Födelse- och dopböcker, SE/XX/67890');
  });
  it('refuses another format', () => { expect(() => infoOf(registerFiles([], { format: 2 }))).toThrow('unreadable'); });
});

describe('registers: what may be fetched', () => {
  const files = registerFiles([birth(), ...others()]), info = infoOf(files);
  const plan = (p, ...more) => planSearch(p, ctxOf(p, ...more), info);
  it('the parish first, then the father and the mother', () => {
    const p = plan(anna({ fatherId: 'nils', motherId: 'kerstin' }), nils(), kerstin());
    expect(p.status).toBe('covered');
    expect(p.steps.map((s) => s.map((f) => f.path))).toEqual([['parish/births/990101-1850.gz'], [`name/births-father/${fileOf(personKey('Nils', 'Olsson'), 1024)}.gz`], [`name/births-mother/${fileOf(personKey('Kerstin', 'Persdotter'), 1024)}.gz`]]);
    expect(plan(anna({ birthDate: '1875' })).steps[0].map((f) => f.path)).toEqual(['parish/births/990101-1850.gz', 'parish/births/990101-1875.gz']);
  });
  it('nothing at all for somebody who counts as living, with or without the register file', () => {
    for (const p of [anna({ birthDate: '1990', deathDate: '' }), anna({ birthDate: '', deathDate: '' }), anna({ living: true })]) for (const i of [info, null]) expect(planSearch(p, ctxOf(p, nils()), i)).toEqual({ status: 'living', steps: [] });
  });
  it('never the name of a living parent', () => {
    for (const x of [{ living: true }, { birthDate: '1930', deathDate: '' }]) {
      const p = plan(anna({ fatherId: 'nils', motherId: 'kerstin' }), nils(x), kerstin());
      expect(p.steps.flat().some((f) => f.path.includes('births-father'))).toBe(false); expect(p.steps.flat().some((f) => f.path.includes('births-mother'))).toBe(true);
    }
    const alone = plan(anna({ fatherId: 'nils', birthPlace: '' }), nils({ living: true })); expect(alone).toMatchObject({ status: 'little', reason: expect.stringContaining('levande'), steps: [] });
  });
  it('says when the registers do not have the place or the years', () => {
    expect(plan(anna({ birthPlace: 'rode' }))).toMatchObject({ status: 'outside', place: 'Röke', known: [], steps: [] });
    expect(plan(anna({ birthDate: '1910' }))).toMatchObject({ status: 'outside', known: [{ name: 'Exempelby' }], steps: [] });
    expect(plan(anna({ birthPlace: 'skane' }))).toMatchObject({ status: 'little', steps: [] });
    expect(plan(anna({ birthPlace: '', fatherId: 'nils' }), nils())).toMatchObject({ status: 'anywhere' });
  });
});

describe('registers: the service worker', () => {
  it('leaves the register host alone, so nothing from there is saved', () => {
    const on = {}, self = { addEventListener: (type, fn) => { on[type] = fn; } }, taken = (url) => { let n = 0; on.fetch({ request: { method: 'GET', mode: 'cors', url }, respondWith: () => { n++; }, waitUntil: () => {} }); return n; };
    new Function('self', 'location', 'caches', 'fetch', readFileSync(new URL('../sw.js', import.meta.url), 'utf8'))(self, new URL('https://slaktsagan.example/sw.js'), { open: async () => ({ match: async () => null, put: () => {} }) }, async () => new Response(''));
    expect(taken(`${HOST}1/current.json`)).toBe(0); expect(taken('https://slaktsagan.example/src/core.js')).toBe(1);
  });
});

describe('registers: searching', () => {
  const at = (p, ...more) => () => ({ p, ctx: ctxOf(p, ...more) });
  const look = (s, about, hidden) => s.look(about().p, about().ctx, hidden);

  it('finds the record, and fetches no more than it takes', async () => {
    const s = searching(registerFiles([birth({ id: 'x' }), ...others()])), me = at(anna({ fatherId: 'nils', motherId: 'kerstin' }), nils(), kerstin());
    expect(look(s, me)).toMatchObject({ status: 'unread', auto: true, hits: [] });
    await s.run(me);
    expect(short(s.h)).toEqual(['1/current.json', 'register.json.gz', 'parish/births/990101-1850.gz']);
    expect(look(s, me)).toMatchObject({ auto: false, busy: '', left: 0, hits: [{ id: 'births/x', level: 'strong' }] });
    expect(s.h.opts.every((o) => o.credentials === 'omit' && o.referrerPolicy === 'no-referrer')).toBe(true);
    await s.run(at(anna({ id: 'other', given: 'Karna' }))); expect(s.h.asked.length).toBe(3); // the same file, from memory
    // Somebody has said that it is the wrong one: what remains can be searched.
    expect(look(s, me, () => true)).toMatchObject({ hits: [], auto: true, rest: { length: 2 } });
  });

  it(`takes at most ${AUTO_KB} kB by itself, and the rest when asked`, async () => {
    const files = registerFiles([birth({ child: 'Brita' }), ...others()], { kB: { 'parish/': 150, 'name/births-father': 90, 'name/births-mother': 50 } });
    const s = searching(files), me = at(anna({ fatherId: 'nils', motherId: 'kerstin' }), nils(), kerstin());
    await s.run(me);
    expect(short(s.h).slice(2).map((p) => p.replace(/\d+\.gz/, ''))).toEqual(['parish/births/990101-', 'name/births-mother/']); // 150 + 50; the father's would make it 290
    expect(look(s, me)).toMatchObject({ auto: false, left: 90, searched: true });
    await s.run(me, { asked: true, limit: Infinity }); expect(s.h.asked.length).toBe(5); expect(look(s, me)).toMatchObject({ left: 0, rest: [] });

    const big = searching(registerFiles([birth()], { kB: { 'parish/': 201 } })); await big.run(at(anna()));
    expect(short(big.h)).toEqual(['1/current.json', 'register.json.gz']); expect(look(big, at(anna()))).toMatchObject({ auto: false, left: 201, searched: false });
    const just = searching(registerFiles([birth()], { kB: { 'parish/': 200 } })); await just.run(at(anna())); expect(just.h.asked.length).toBe(3);
  });

  it('asks nobody about somebody living, nor by itself where the registers do not reach', async () => {
    const s = searching(registerFiles([birth()]));
    for (const p of [anna({ birthDate: '1990', deathDate: '' }), anna({ living: true }), {}]) await s.run(at(p), { asked: true, limit: Infinity });
    expect(s.h.asked).toEqual([]);
    await s.run(at(anna({ birthPlace: 'rode', fatherId: 'nils' }), nils()), { asked: true, limit: Infinity }); expect(short(s.h)).toEqual(['1/current.json', 'register.json.gz']);
    const no = at(anna({ birthPlace: '', fatherId: 'nils' }), nils()); expect(look(s, no)).toMatchObject({ status: 'anywhere', auto: false });
    await s.run(no); expect(s.h.asked.length).toBe(2);
    await s.run(no, { asked: true }); expect(look(s, no).hits).toHaveLength(1);
    expect(look(searching({}), no)).toMatchObject({ status: 'unread', auto: false }); // not even the register file
  });

  it('reads current.json again when a file is gone, and finds it in the new folder', async () => {
    const old = registerFiles([birth({ id: 'x' })]), s = searching(old), me = at(anna()); await s.client.open();
    s.h.files = registerFiles([birth({ id: 'x' })], { folder: 'new456' }); await s.run(me);
    expect(s.h.asked.slice(2)).toEqual(['1/abc123/parish/births/990101-1850.gz', '1/current.json', '1/new456/register.json.gz', '1/new456/parish/births/990101-1850.gz']);
    expect(look(s, me).hits).toHaveLength(1);
  });

  it('says that it could not search, and leaves it for a while', async () => {
    let now = 0; const files = registerFiles([birth()]), s = searching({}, () => now), me = at(anna()); await s.run(me);
    expect(s.h.asked).toEqual(['1/current.json', '1/current.json']); expect(look(s, me)).toMatchObject({ failed: 'unreachable', searched: false, auto: false });
    expect(look(s, at(anna({ id: 'two' })))).toMatchObject({ failed: '', auto: false }); now = 61_000; expect(look(s, at(anna({ id: 'two' }))).auto).toBe(true);
    s.h.files = files; await s.run(me, { asked: true }); expect(look(s, me)).toMatchObject({ failed: '', hits: { length: 1 } });
    const other = searching(registerFiles([birth()], { format: 2 })); await other.run(me); expect(other.h.asked).toEqual(['1/current.json']); expect(look(other, me).failed).toBe('unreadable');
  });
});

describe('registers: adding a record', () => {
  const info = infoOf(registerFiles([birth()]));
  const add = (p, x = {}, { people = [], level = 'strong', sources = {} } = {}) => { let n = 0; const before = JSON.stringify([p, people, sources, places]);
    const r = core.birthAddition(p, { ...birthRecord(birth({ id: 'x', ...x }), info), level }, { persons: ctxOf(p, ...people).persons, places, sources, newId: (k) => `${k}${++n}`, now: 'now' });
    expect(JSON.stringify([p, people, sources, places])).toBe(before); return { ...r, by: (kind) => r.docs.filter((d) => d.kind === kind), me: r.docs.find((d) => d.id === p.id), what: r.adds.map((a) => a.what) }; };

  it('makes the parents that are missing and fills in the date, the place and the source', () => {
    const r = add(anna({ birthDate: '', birthPlace: '' })); expect(r.what).toEqual(['father', 'mother', 'birth', 'birthPlace', 'source']); expect(r.differs).toEqual([]);
    const [f, m] = r.by('person'); expect(f).toMatchObject({ given: 'Nils', surname: 'Olsson', sex: 'M', certainty: 'probable', citations: [{ about: 'Namn' }] }); expect(m).toMatchObject({ given: 'Kerstin', sex: 'K', certainty: 'probable' });
    expect(r.me).toMatchObject({ fatherId: f.id, motherId: m.id, birthDate: '1870-03-04', birthPlace: 'by', citations: [{ about: 'Födelse', record: 'births/x', bildid: '00012345_00017', detail: 'sid 12, bildid: 00012345_00017' }] });
    expect(r.by('place')).toEqual([]); // Exempelby sn is there already
    expect(r.by('source')).toMatchObject([{ title: 'Exempelby kyrkoarkiv, Födelse- och dopböcker, SE/XX/12345/C:3', volKey: 'SE/XX/12345|C:3', type: 'Födelse- och dopbok', archive: 'Riksarkivet', ref: 'SE/XX/12345/C:3' }]);
    expect(r.me.certainty).toBeUndefined(); expect(add(anna(), {}, { level: 'maybe' }).by('person')[0].certainty).toBe('unverified');
    expect(add(anna({ birthPlace: '' }), { parish: '1' }).by('place')).toMatchObject([{ name: 'Påhittade', county: 'Exempels län' }]);
  });
  it('writes nothing over, and shows what differs', () => {
    const me = anna({ birthDate: 'ca 1871', birthPlace: 'rode', fatherId: 'nils', motherId: 'kerstin' }), r = add(me, {}, { people: [nils({ given: 'Måns' }), kerstin()] });
    expect(r.what).toEqual(['source']); expect(r.differs).toEqual([{ what: 'father', have: 'Måns Olsson', got: 'Nils Olsson' }, { what: 'birth', have: 'ca 1871', got: '1870-03-04' }, { what: 'birthPlace', have: 'Röke', got: 'Exempelby' }]);
    const { citations, ...rest } = r.me; expect(citations).toHaveLength(1); expect({ ...rest, citations: [] }).toEqual(me); expect(r.docs).toHaveLength(2);
    expect(add(me, { fatherGiven: 'N.N.', fatherSurname: '' }, { people: [nils(), kerstin()] }).differs.map((d) => d.what)).toEqual(['birth', 'birthPlace']);
  });
  it('puts one volume under one source, also one that was pasted in from ArkivDigital', () => {
    const sources = { s: { id: 's', title: 'Exempelby (L) C:3', volKey: 'SE/XX/12345|C:3' } }, r = add(anna(), {}, { sources });
    expect(r.what).toContain('oldSource'); expect(r.by('source')).toEqual([]); expect(r.me.citations[0].sourceId).toBe('s');
    const bare = add(anna(), { volume: '2' }); expect(bare.by('source')).toMatchObject([{ title: 'Exempelby kyrkoarkiv, Födelse- och dopböcker, SE/XX/67890' }]); expect(bare.me.citations[0].detail).toBe('sid 12');
  });
  it('has nothing to add a second time', () => { const once = add(anna()), [f, m] = once.by('person'); expect(add(once.me, {}, { people: [f, m] })).toMatchObject({ adds: [], docs: [] }); });
  it('keeps a baptism apart from the birth, and a date as far as it is known', () => {
    const r = add(anna({ birthDate: '' }), { kind: 'd' }); expect(r.me.birthDate).toBe(''); expect(r.me.events).toMatchObject([{ type: 'Dop', date: '1870-03-04', placeId: 'by' }]);
    expect(add(anna({ birthDate: '' }), { kind: '?', date: '1870-03-??' })).toMatchObject({ me: { birthDate: '1870-03' }, what: expect.arrayContaining(['maybeBirth']) });
    expect(add(anna({ birthDate: '' }), { kind: 'b' }).me.birthDate).toBe('');
  });
  it('points out somebody in the tree who may be the parent, but not one who is too young', () => {
    expect(add(anna(), {}, { people: [nils()] }).adds[0].alike.map((p) => p.id)).toEqual(['nils']);
    expect(add(anna(), {}, { people: [nils({ birthDate: '1865' })] }).adds[0].alike).toEqual([]);
  });
  it('can be undone in one step', () => {
    const h = core.createHistory({ limit: 5 }), r = add(anna({ birthDate: '' }));
    for (const d of r.docs) h.record({ kind: d.kind, id: d.id, before: d.id === 'anna' ? anna({ birthDate: '' }) : null, after: d }); h.close();
    expect(h.undo().apply.map((a) => (a.doc ? a.doc.birthDate : null)).sort()).toEqual(['', ...r.docs.slice(1).map(() => null)]); expect(h.undo()).toBeNull();
  });
});

describe('registers: the children of a person', () => {
  const files = registerFiles([birth({ id: 'a', child: 'Anna' }), birth({ id: 'e', child: 'Elna', date: '1872-06-01' }), birth({ id: 'p', child: 'Per', sex: 'M', date: '1875-02-01', motherSurname: 'Månsdotter' }), birth({ id: 'late', child: 'Ola', sex: 'M', date: '1890-01-01', fatherGiven: 'Ola' }), ...others()]), info = infoOf(files);
  const father = nils({ spouseIds: ['kerstin'], birthPlace: 'by', events: [], citations: [] }), wife = kerstin({ events: [], citations: [] });

  it('are looked for by the own name alone, and never for somebody living', () => {
    const plan = (p, ...more) => planSearch(p, ctxOf(p, ...more), info, 'child');
    expect(plan(father, wife)).toMatchObject({ status: 'covered', from: 1856, to: 1900 }); expect(plan(father, wife).steps.map((s) => s.map((f) => f.path))).toEqual([[`name/births-father/${fileOf(personKey('Nils', 'Olsson'), 1024)}.gz`]]);
    expect(plan(kerstin({ birthPlace: 'by' })).steps[0][0].path).toContain('births-mother');
    for (const x of [{ living: true }, { birthDate: '1990', deathDate: '' }]) for (const i of [info, null]) expect(planSearch(nils(x), ctxOf(nils(x)), i, 'child')).toEqual({ status: 'living', steps: [] });
    expect(plan(nils({ surname: '', birthPlace: 'by' })).status).toBe('little'); expect(plan(nils({ deathDate: '1850', birthPlace: 'by' }))).toMatchObject({ status: 'little', reason: expect.stringContaining('dog före') });
    expect(plan(nils({ birthPlace: 'rode' }))).toMatchObject({ status: 'outside', steps: [] });
  });
  it('are all found, and the ones that the tree lacks come first', async () => {
    const h = host(files), s = makeSearch(makeClient({ fetch: h.fetch }), Date.now, 'child'), child = anna({ fatherId: 'nils', motherId: 'kerstin' }), about = () => ({ p: father, ctx: ctxOf(father, wife, child) });
    await s.run(about); expect(h.asked).toHaveLength(3); const v = s.look(father, about().ctx);
    expect(v.hits.map((x) => [x.id, x.level, x.inTree && x.inTree.id])).toEqual([['births/e', 'strong', null], ['births/p', 'maybe', null], ['births/a', 'strong', 'anna']]); expect(v.rest).toEqual([]);
  });

  const add = (p, x, people, more = {}) => { let n = 0; const persons = ctxOf(p, ...people).persons, before = JSON.stringify(persons);
    const r = core.childAddition(p, { ...birthRecord(birth({ id: 'x', ...x }), info), level: 'strong', ...more }, { persons, places, sources: {}, surname: more.surname, newId: (k) => `${k}${++n}`, now: 'now' });
    expect(JSON.stringify(persons)).toBe(before); return { ...r, what: r.adds.map((a) => a.what), people: r.docs.filter((d) => d.kind === 'person') }; };
  it('a new child gets both parents, and the partner in the tree is used', () => {
    const r = add(father, { child: 'Elna' }, [wife], { surname: 'Nilsdotter' }); expect(r.what).toEqual(['child', 'mother', 'birth', 'birthPlace', 'source']); expect(r).toMatchObject({ isNew: true, side: 'father', differs: [] }); expect(r.adds[1].known).toBe(true);
    expect(r.people).toMatchObject([{ given: 'Elna', surname: 'Nilsdotter', sex: 'K', fatherId: 'nils', motherId: 'kerstin', birthDate: '1870-03-04', birthPlace: 'by', certainty: 'probable', citations: [{ about: 'Födelse', record: 'births/x' }] }]);
    expect(add(wife, { child: 'Elna' }, [], { level: 'maybe' }).people).toMatchObject([{ given: 'Nils', certainty: 'unverified' }, { given: 'Elna', motherId: 'kerstin', certainty: 'unverified' }]);
  });
  it('makes no second wife of one whose surname is another in the record', () => {
    const r = add(father, { child: 'Elna', motherSurname: 'Månsdotter' }, [wife]); expect(r.differs).toEqual([{ what: 'mother', have: 'Kerstin Persdotter', got: 'Kerstin Månsdotter' }]); expect(r.people).toHaveLength(1); expect(r.people[0].motherId).toBeUndefined();
    expect(add(father, { child: 'Elna', motherGiven: 'Bengta' }, [wife]).people.map((p) => p.given)).toEqual(['Bengta', 'Elna']);
  });
  it('a child in the tree gets what it lacks and nothing is written over', () => {
    const r = add(father, {}, [wife, anna({ fatherId: 'nils' })]); expect(r).toMatchObject({ isNew: false, what: ['mother', 'source'], differs: [{ what: 'birth' }] }); expect(r.people).toMatchObject([{ id: 'anna', surname: 'Nilsdotter', birthDate: '1870', fatherId: 'nils', motherId: 'kerstin' }]);
    expect(add(father, {}, [wife, r.people[0]])).toMatchObject({ adds: [], docs: [] });
  });
  it('a name given again some years later is another child', () => {
    const rec = (x) => birthRecord(birth(x), info), inTree = (kid, x) => (core.childInTree(father, rec(x), ctxOf(father, anna({ fatherId: 'nils', ...kid }))) || {}).id;
    expect(inTree({}, {})).toBe('anna'); expect(inTree({ birthDate: '' }, {})).toBe('anna'); expect(inTree({ birthDate: '1866' }, {})).toBeUndefined(); expect(inTree({ sex: 'M' }, {})).toBeUndefined(); expect(inTree({}, { child: 'Elna' })).toBeUndefined();
  });
  it('points out somebody without parents in the tree who may be the child', () => {
    expect(add(father, {}, [wife, anna()]).adds[0]).toMatchObject({ what: 'child', alike: [{ id: 'anna' }] }); expect(add(father, {}, [wife, anna({ surname: 'Persdotter' })]).adds[0].alike).toEqual([]);
  });
});

describe('registers: names spelt nearly the same', () => {
  const wife = kerstin({ spouseIds: ['nils'], birthPlace: 'by', events: [], citations: [] }), man = nils({ events: [], citations: [] });
  const mother = (motherGiven, x = {}) => birth({ motherGiven, ...x });
  const child = (files, about = () => ({ p: wife, ctx: ctxOf(wife, man) })) => { const h = host(files), s = makeSearch(makeClient({ fetch: h.fetch }), Date.now, 'child'); return { h, s, about, look: () => s.look(about().p, about().ctx) }; };
  const near = { asked: true, near: true };

  it('are one letter apart in each name, and short names not at all', () => {
    const find = nearNames(['kerstin\tper+ persson', 'kjerstin\tnil+ per+', 'kirstin\tpehr+', 'karin\tper+', 'nils\tol+', 'nil\tol+', '\tper+', 'kerstina\t'].join('\n'));
    expect(find('kerstin|per+')).toEqual([{ key: 'kjerstin|per+', off: 1 }, { key: 'kirstin|pehr+', off: 2 }]);
    expect(find('nils|ol+')).toEqual([{ key: 'nil|ol+', off: 1 }]); expect(find('ola|ol+')).toEqual([]);
  });
  it('wait until somebody asks, and then find what the name as it is does not', async () => {
    const { h, s, about, look } = child(registerFiles([mother('Kjerstin', { id: 'k' }), ...others()])); await s.run(about); await s.run(about, { asked: true, limit: Infinity });
    expect(h.asked).toHaveLength(2); expect(look()).toMatchObject({ hits: [], auto: false, near: { first: true } });
    await s.run(about, near); expect(short(h).slice(2)).toEqual(['names/births-mother.gz', `name/births-mother/${fileOf(personKey('Kjerstin', 'Persdotter'), 1024)}.gz`]);
    expect(look()).toMatchObject({ hits: [{ id: 'births/k', level: 'strong' }], near: { first: false, rest: [] } });
  });
  it('take no more for one press than the button says, the likeliest first', async () => {
    const names = ['Kjerstin', 'Kerstina', 'Kirstin', 'Kersten'], { h, s, about, look } = child(registerFiles([...names.map((n) => mother(n)), mother('Kjerstin', { motherSurname: 'Pettdotter' })], { kB: { 'names/': 300, 'name/births-mother': 800 } }));
    await s.run(about); await s.run(about, near); expect(h.asked.length).toBe(2 + 1 + 2); expect(300 + 2 * 800).toBeLessThanOrEqual(NEAR_KB);
    expect(look().near).toMatchObject({ first: false, left: 2400 }); await s.run(about, { ...near, limit: Infinity }); expect(look().near.rest).toEqual([]); expect(look().hits).toHaveLength(5);
  });
  it('are never those of somebody living, nor of a living parent', async () => {
    const files = registerFiles([mother('Kjerstin'), mother('Kjerstin', { fatherGiven: 'Nilss' }), ...others()]), gone = child(files, () => ({ p: kerstin({ living: true }), ctx: ctxOf(kerstin({ living: true })) })); await gone.s.run(gone.about, near); expect(gone.h.asked).toEqual([]);
    const me = anna({ birthPlace: '', fatherId: 'nils', motherId: 'kerstin' }), h = host(files), s = makeSearch(makeClient({ fetch: h.fetch })), about = () => ({ p: me, ctx: ctxOf(me, nils({ living: true }), wife) });
    await s.run(about, { asked: true }); await s.run(about, near); expect(short(h)).toContain('names/births-mother.gz'); expect(h.asked.some((p) => p.includes('births-father'))).toBe(false);
  });
  it('are not needed when the birth is found, and a failure is told apart', async () => {
    const me = anna(), h = host(registerFiles([birth(), ...others()])), s = makeSearch(makeClient({ fetch: h.fetch })), at = () => ({ p: me, ctx: ctxOf(me) }); await s.run(at); expect(s.look(me, at().ctx).near).toBeNull();
    const c = child(registerFiles([mother('Kjerstin')])); await c.s.run(c.about); const all = c.h.files; c.h.files = {}; await c.s.run(c.about, near); expect(c.look()).toMatchObject({ failed: 'unreachable', failedNear: true });
    c.h.files = all; await c.s.run(c.about, near); expect(c.look()).toMatchObject({ failed: '', hits: [{ level: 'strong' }] });
  });
});

describe('registers: weddings', () => {
  const files = registerFiles([wedding({ id: 'w' }), wedding({ id: 'old', groomAge: '51', brideGiven: 'Bengta', brideSurname: 'Trulsdotter' }), wedding({ id: 'late', date: '1899-01-01' }), birth({ id: 'b' }), ...others()]), info = infoOf(files);
  const groom = (x = {}) => nils({ birthPlace: 'by', events: [], citations: [], spouseIds: [], ...x }), bride = (x = {}) => kerstin({ events: [], citations: [], spouseIds: [], ...x });
  const event = (x = {}) => ({ id: 'v', type: 'Vigsel', date: '', placeId: '', desc: '', withId: '', ...x });

  it('are looked for by the own name alone, and never for somebody living', () => {
    const plan = (p, ...more) => planSearch(p, ctxOf(p, ...more), info, 'marriage');
    expect(plan(groom(), bride())).toMatchObject({ status: 'covered', from: 1856, to: 1895 }); expect(plan(groom({ spouseIds: ['kerstin'] }), bride()).steps.map((s) => s.map((f) => f.path))).toEqual([[`name/marriages-groom/${fileOf(personKey('Nils', 'Olsson'), 512)}.gz`]]);
    expect(plan(bride({ birthPlace: 'by' })).steps[0][0].path).toContain('marriages-bride');
    for (const x of [{ living: true }, { birthDate: '1990', deathDate: '' }]) for (const i of [info, null]) expect(planSearch(groom(x), ctxOf(groom(x)), i, 'marriage')).toEqual({ status: 'living', steps: [] });
    expect(plan(groom({ surname: '' })).status).toBe('little'); expect(plan(groom({ deathDate: '1850' }))).toMatchObject({ status: 'little', reason: expect.stringContaining('dog före') }); expect(plan(groom({ birthPlace: 'rode' })).status).toBe('outside');
    // Two weddings in the tree are one search, over the years of both.
    expect(plan(groom({ events: [event({ date: '1866' }), event({ id: 'v2', date: '1880' })] }))).toMatchObject({ from: 1865, to: 1881 });
  });
  it('are found in one file, and the age tells namesakes apart', async () => {
    const h = host(files), s = makeSearch(makeClient({ fetch: h.fetch }), Date.now, 'marriage'), alone = groom(), about = () => ({ p: alone, ctx: ctxOf(alone) }); await s.run(about);
    expect(h.asked).toHaveLength(3); expect(s.look(alone, about().ctx).hits.map((x) => [x.id, x.level])).toEqual([['marriages/w', 'maybe']]);
    const known = groom({ spouseIds: ['kerstin'] }), ctx = ctxOf(known, bride()), v = s.look(known, ctx); expect(v.hits[0]).toMatchObject({ id: 'marriages/w', level: 'strong' }); expect(v.near).toBeNull();
    expect(v.hits[0].reasons.map((r) => r.code)).toEqual(expect.arrayContaining(['partner', 'age-fits', 'parish']));
  });
  it('the age is read as it is written, and nothing is made of what cannot be', () => {
    const says = (age, birthDate = '1840') => { const p = groom({ birthDate }), r = core.candidateScore(p, marriageRecord(wedding({ groomAge: age }), info), { ...ctxOf(p), role: 'marriage' }); return (r.reasons.find((x) => /^age-/.test(x.code)) || {}).code; };
    for (const a of ['26', '26 år', '1840', '1840-02-03', '25']) expect(says(a), a).toBe('age-fits'); for (const a of ['51', '1815']) expect(says(a), a).toBe('age-differs');
    for (const a of ['', '23', 'myndig', '0', '3', '1866-11-02']) expect(says(a), a).toBeUndefined(); expect(says('26', '')).toBeUndefined(); expect(says('29', 'ca 1840')).toBe('age-fits'); expect(says('51', 'före 1850')).toBeUndefined();
  });

  const add = (p, x = {}, people = [], more = {}) => { let n = 0; const { persons } = ctxOf(p, ...people), before = JSON.stringify(persons);
    const r = core.marriageAddition(p, { ...marriageRecord(wedding({ id: 'w', ...x }), info), level: 'strong', ...more }, { persons, places, sources: {}, newId: (k) => `${k}${++n}`, now: 'now' });
    expect(JSON.stringify(persons)).toBe(before); const people2 = r.docs.filter((d) => d.kind === 'person'); return { ...r, what: r.adds.map((a) => a.what), of: (id) => people2.find((d) => d.id === id), made: people2.filter((d) => d.createdAt), sources: r.docs.filter((d) => d.kind === 'source') }; };
  it('a partner that the tree lacks is made, with both linked, the wedding and the source', () => {
    const r = add(groom()), [wife] = r.made; expect(r.what).toEqual(['partner', 'partnerBorn', 'wedding', 'weddingPlace', 'source']); expect(r.differs).toEqual([]);
    expect(wife).toMatchObject({ given: 'Kerstin', surname: 'Persdotter', sex: 'K', birthDate: 'ca 1842', certainty: 'probable', spouseIds: ['nils'], citations: [{ about: 'Namn' }] });
    const me = r.of('nils'); expect(me).toMatchObject({ spouseIds: [wife.id], events: [{ type: 'Vigsel', date: '1866-11-02', placeId: 'by', withId: wife.id }] }); expect(me.citations).toMatchObject([{ about: `event:${me.events[0].id}`, record: 'marriages/w', bildid: '00012346_00009' }]);
    expect(r.sources).toMatchObject([{ type: 'Lysnings- och vigselbok', title: 'Exempelby kyrkoarkiv, Lysnings- och vigselböcker, SE/XX/12345/E:1' }]);
    expect(add(me, {}, [wife])).toMatchObject({ adds: [], docs: [] }); expect(add(wife, {}, [me])).toMatchObject({ adds: [], docs: [] });
    expect(add(bride(), {}, [], { level: 'maybe' }).made).toMatchObject([{ given: 'Nils', sex: 'M', birthDate: 'ca 1840', certainty: 'unverified' }]); expect(add(groom(), { brideAge: '' }).made[0].birthDate).toBe('');
  });
  it('the partner in the tree is used, also one known by a child only', () => {
    const r = add(groom({ spouseIds: ['kerstin'] }), {}, [bride({ spouseIds: ['nils'] })]); expect(r.what).toEqual(['wedding', 'weddingPlace', 'source']); expect(r.made).toEqual([]); expect(r.of('kerstin')).toBeUndefined(); expect(r.of('nils').events[0].withId).toBe('kerstin');
    const c = add(groom(), {}, [bride(), anna({ fatherId: 'nils', motherId: 'kerstin' })]); expect(c.adds[0]).toMatchObject({ what: 'partner', known: true }); expect([c.of('nils').spouseIds, c.of('kerstin').spouseIds]).toEqual([['kerstin'], ['nils']]);
  });
  it('makes nobody when it may be a partner in the tree', () => {
    const r = add(groom({ spouseIds: ['kerstin'] }), { brideSurname: 'Månsdotter' }, [bride({ spouseIds: ['nils'] })]); expect(r.differs).toEqual([{ what: 'partner', have: 'Kerstin Persdotter', got: 'Kerstin Månsdotter' }]); expect(r.made).toEqual([]); expect(r.of('nils').events[0].withId).toBe('');
    expect(add(groom({ spouseIds: ['kerstin'] }), {}, [bride({ given: '', spouseIds: ['nils'] })]).made).toEqual([]);
    expect(add(groom({ spouseIds: ['kerstin'] }), { brideGiven: 'Bengta', brideSurname: 'Trulsdotter' }, [bride({ spouseIds: ['nils'] })]).made.map((p) => p.given)).toEqual(['Bengta']); // a second wife
    expect(add(groom(), {}, [bride()]).adds[0]).toMatchObject({ what: 'partner', alike: [{ id: 'kerstin' }] }); expect(add(groom(), {}, [bride({ birthDate: '1820' })]).adds[0].alike).toEqual([]);
  });
  it('a wedding in the tree gets what it lacks, with whomever it is saved, and nothing is written over', () => {
    const both = (e, who) => [groom({ spouseIds: ['kerstin'], events: who === 'nils' ? [event({ withId: 'kerstin', ...e })] : [] }), [bride({ spouseIds: ['nils'], events: who === 'kerstin' ? [event({ withId: 'nils', ...e })] : [] })]];
    for (const who of ['nils', 'kerstin']) {
      const [p, people] = both({}, who), r = add(p, {}, people); expect(r.what).toEqual(['wedding', 'weddingPlace', 'source']); expect(r.docs.filter((d) => d.kind === 'person').map((d) => d.id)).toEqual([who]); expect(r.of(who).events).toMatchObject([{ id: 'v', date: '1866-11-02', placeId: 'by' }]); expect(r.of(who).citations[0].about).toBe('event:v');
    }
    const [p, people] = both({ date: '1866', placeId: 'rode' }, 'nils'), r = add(p, {}, people); expect(r).toMatchObject({ what: ['source'], differs: [{ what: 'wedding', have: '1866', got: '1866-11-02' }, { what: 'weddingPlace', have: 'Röke' }] }); expect(r.of('nils').events).toEqual(p.events);
    // One without a partner is the same only if it is about the same year; one with somebody else never is.
    expect(add(groom({ events: [event({ date: '1866' })] })).of('nils').events).toHaveLength(1); expect(add(groom({ events: [event({ date: '1880' })] })).of('nils').events).toHaveLength(2); expect(add(groom({ events: [event({ date: '1866', withId: 'x' })] })).of('nils').events).toHaveLength(2);
  });
  it('banns are no wedding', () => {
    const r = add(groom(), { kind: 'l', date: '1866-10-??' }); expect(r.what).toContain('banns'); expect(r.of('nils').events).toMatchObject([{ type: 'Övrigt', desc: 'Lysning', date: '1866-10' }]);
    expect(add(groom(), { kind: '?' }).what).toContain('maybeWedding'); const o = add(groom(), { kind: 'o' }); expect(o.of('nils').events).toEqual([]); expect(o.of('nils').citations[0].about).toBe('');
  });
});
