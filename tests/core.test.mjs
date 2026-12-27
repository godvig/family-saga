import { describe, it, expect } from 'vitest';
import core from '../src/core.js';

const { yearOf, dateKey, fmtDate, whenText, gedDate, genitive, slugify, parseDelimited, dupScore, computeHidden, blood, bloodTerm, components } = core;

/* A small synthetic family used across the relationship and view tests.
 *
 *            ff ─┬─ fm                 mf ─┬─ mm
 *        ┌───────┼────────┐        ┌───────┼──────┐
 *     father   uncleF   auntF    mother  auntM   (half: mf ─ mf2 → halfM)
 *        └──┬──┘    │      │        │      ├── cousinM ── cousinM's son
 *         me, sister cousinF1  cousinF2    │
 *              │                         auntM ─ auntMHusband
 *          sistersSon
 */
const P = (id, sex, fatherId = '', motherId = '', spouseIds = []) => ({ id, sex, fatherId, motherId, spouseIds, given: id });
const fam = Object.fromEntries([
  P('gff', 'M'), P('ff', 'M', 'gff'), P('fm', 'K'), P('mf', 'M'), P('mm', 'K'), P('mf2', 'K'),
  P('father', 'M', 'ff', 'fm', ['mother']), P('mother', 'K', 'mf', 'mm', ['father']),
  P('uncleF', 'M', 'ff', 'fm'), P('auntF', 'K', 'ff', 'fm'),
  P('auntM', 'K', 'mf', 'mm', ['auntMHusband']), P('auntMHusband', 'M', '', '', ['auntM']),
  P('halfM', 'M', 'mf', 'mf2'),
  P('me', 'M', 'father', 'mother'), P('sister', 'K', 'father', 'mother'),
  P('sistersSon', 'M', '', 'sister'), P('sistersDaughter', 'K', '', 'sister'),
  P('cousinF1', 'M', 'uncleF'), P('cousinF2', 'K', '', 'auntF'),
  P('cousinM', 'K', 'auntMHusband', 'auntM'), P('cousinMSon', 'M', '', 'cousinM'),
  P('cousinF1Son', 'M', 'cousinF1'), P('cousinM2', 'M', '', 'cousinMSon'),
].map((p) => [p.id, p]));
const get = (id) => fam[id];
/** "B is A's ___" */
const rel = (a, b) => { const r = blood(a, b, get); return r ? bloodTerm(r, b, get) : null; };

describe('dates', () => {
  it('extracts the year from free text', () => {
    expect(yearOf('ca 1820')).toBe(1820);
    expect(yearOf('1496-05-12')).toBe(1496);
    expect(yearOf('okänt')).toBeNull();
  });
  it('sorts partial dates sensibly', () => {
    expect(dateKey('1820-01-01')).toBeLessThan(dateKey('1820'));
    expect(dateKey('1820')).toBeLessThan(dateKey('1820-12-31'));
    expect(dateKey('')).toBeNull();
  });
  it('formats Swedish dates', () => {
    expect(fmtDate('1496-05-12')).toBe('12 maj 1496');
    expect(fmtDate('1882-04')).toBe('april 1882');
    expect(whenText('1496-05-12')).toBe('den 12 maj 1496');
    expect(whenText('1496')).toBe('år 1496');
  });
  it('shows a date without a real month or day as it was typed', () => {
    for (const s of ['1840-00-00', '1887-05-00', '1840-13-01', '1840-50', '1840–50', '1840-1850', 'ca 1820']) expect([fmtDate(s), whenText(s)], s).toEqual([s, s]);
  });
  it('converts to GEDCOM dates', () => {
    expect(gedDate('1823-04-12')).toBe('12 APR 1823');
    expect(gedDate('ca 1780')).toBe('ABT 1780');
    expect(gedDate('före 1700')).toBe('BEF 1700');
    expect(gedDate('1882-04')).toBe('APR 1882');
  });
  it('writes both ends of a range to GEDCOM', () => {
    expect(gedDate('mellan 1840 och 1850')).toBe('BET 1840 AND 1850');
    expect(gedDate('Mellan 1840-05-01 och 1850-06')).toBe('BET 1 MAY 1840 AND JUN 1850');
    expect(gedDate('mellan ca 1840 och ca 1850')).toBe('BET 1840 AND 1850'); // GEDCOM has no "about" inside a range
    expect(gedDate('troligen mellan åren 1840 och 1850')).toBe('BET 1840 AND 1850');
    expect(gedDate('mellan 0950 och 0960')).toBe('BET 950 AND 960');
  });
  it('reads a dash between two years as a range', () => {
    for (const s of ['1840–1850', '1840-1850', '1840 - 1850', 'mellan 1840–1850', 'ca 1840-1850', '1840–50', '1840-50', 'ca 1840-50']) expect(gedDate(s), s).toBe('BET 1840 AND 1850');
    expect(gedDate('1840-05-01–1850-06-15')).toBe('BET 1 MAY 1840 AND 15 JUN 1850');
    expect(gedDate('1840-05-1850-06')).toBe('BET MAY 1840 AND JUN 1850');
    expect(gedDate('1908-12')).toBe('DEC 1908'); // the app's own way to write a month, never 1908–1912
    expect(gedDate('1908-13')).toBe('BET 1908 AND 1913');
    expect(gedDate('1810 – 15 maj 1811')).toBe('1810'); // not 1815
    expect(gedDate('före 1240-1250')).toBe('BEF 1240');
    expect(gedDate('efter 1240-1250')).toBe('AFT 1240');
  });
  it('writes nothing to GEDCOM that is no year, month or day', () => {
    for (const [s, ged] of [['1840-00-00', '1840'], ['1840-13', '1840'], ['1840-40', '1840'], ['ca 1840-00', 'ABT 1840'], ['1887-12-31', '31 DEC 1887'], ['1887-05-00', 'MAY 1887'], ['1887-05-40', 'MAY 1887'], ['1887-05-??', 'MAY 1887'], ['mellan 1840-00-00 och 1850-00-00', 'BET 1840 AND 1850'], ['mellan 1840', '1840'], ['mellan jul och nyår 1840', '1840']]) expect(gedDate(s), s).toBe(ged);
  });
  it('reads back the dates that it writes to GEDCOM', () => {
    for (const s of ['1850', '1850-01', '1850-01-12', 'ca 1850', 'före 1850-03-03', 'efter 1850', 'mellan 1840 och 1850', 'mellan 1840-05-01 och 1850-06', 'okänt']) expect(core.fromGedDate(gedDate(s)), s).toBe(s);
  });
});

describe('text helpers', () => {
  it('builds Swedish genitives', () => {
    expect(genitive('Anna')).toBe('Annas');
    expect(genitive('Lars')).toBe('Lars');
    expect(genitive('Johan III')).toBe('Johan III:s');
  });
  it('slugifies view names', () => {
    expect(slugify('Pappas sida')).toBe('pappas-sida');
    expect(slugify('Mormors släkt – Öland')).toBe('mormors-slakt-oland');
    expect(slugify('')).toBe('vy');
  });
  it('parses pasted Excel (tabs) and Swedish CSV (semicolons, quotes)', () => {
    expect(parseDelimited('Förnamn\tEfternamn\nAnna\tLarsdotter')).toEqual([['Förnamn', 'Efternamn'], ['Anna', 'Larsdotter']]);
    expect(parseDelimited('﻿Namn;Anteckning\r\nErik;"bonde; Born ""by"""\r\n')).toEqual([['Namn', 'Anteckning'], ['Erik', 'bonde; Born "by"']]);
  });
});

describe('duplicate detection', () => {
  const a = { id: 'a', given: 'Gustav', surname: 'Vasa', sex: 'M', birthDate: '1496-05-12' };
  it('matches spelling variants', () => {
    expect(dupScore(a, { id: 'b', given: 'Gustaf', surname: 'Wasa', sex: 'M', birthDate: '1496' })).toBeGreaterThanOrEqual(60);
  });
  it('rejects different people', () => {
    expect(dupScore(a, { id: 'c', given: 'Gustav', surname: 'Vasa', birthDate: '1568' })).toBe(0);
    expect(dupScore(a, { id: 'd', given: 'Gustav', surname: 'Vasa', sex: 'K', birthDate: '1496' })).toBe(0);
    expect(dupScore(a, { id: 'e', given: 'Gustav', surname: 'Vasa', birthDate: '1496', notDup: ['a'] })).toBe(0);
  });
});

describe('Swedish kinship terms', () => {
  it.each([
    ['me', 'father', 'far'],
    ['me', 'ff', 'farfar'],
    ['me', 'mm', 'mormor'],
    ['me', 'gff', 'farfars far'],
    ['ff', 'me', 'sonson'],
    ['me', 'sister', 'syster'],
    ['me', 'uncleF', 'farbror'],
    ['me', 'auntF', 'faster'],
    ['me', 'auntM', 'moster'],
    ['me', 'halfM', 'halvmorbror'],
    ['me', 'sistersSon', 'systerson'],
    ['me', 'sistersDaughter', 'systerdotter'],
    ['uncleF', 'me', 'brorson'],
    ['auntF', 'me', 'brorson'],
    ['uncleF', 'sister', 'brorsdotter'],
    ['me', 'cousinF1', 'kusin'],
    ['me', 'cousinM', 'kusin'],
    ['me', 'cousinF1Son', 'kusins son'],
    ['cousinF1Son', 'me', 'fars kusin'],
    ['cousinF1Son', 'cousinM2', null],
  ])('%s → %s is "%s"', (a, b, term) => {
    expect(rel(a, b)).toBe(term);
  });
  it('detects half-cousins', () => {
    const half = { ...fam, hc: P('hc', 'K', 'halfM') };
    const r = blood('me', 'hc', (id) => half[id]);
    expect(bloodTerm(r, 'hc', (id) => half[id])).toBe('halvkusin');
  });
  it('names second cousins (tremänning)', () => {
    const f = { ...fam, sib: P('sib', 'M', 'gff'), c2: P('c2', 'K', 'sib'), t: P('t', 'M', 'c2') };
    const g = (id) => f[id];
    // father (child of ff, grandchild of gff) vs t (grandchild of sib, great-grandchild of gff)
    expect(bloodTerm(blood('me', 't', g), 't', g)).toBe('tremänning');
  });
});

describe('views (hide branches)', () => {
  it("hides mum's side but keeps mum, me and dad's side", () => {
    const H = computeHidden(fam, { hideUp: ['mother'] });
    for (const id of ['mf', 'mm', 'auntM', 'cousinM', 'halfM', 'mf2', 'auntMHusband', 'cousinMSon', 'cousinM2']) expect(H.has(id), id).toBe(true);
    for (const id of ['mother', 'me', 'sister', 'father', 'ff', 'uncleF', 'cousinF1']) expect(H.has(id), id).toBe(false);
  });
  it('hides descendants only', () => {
    const H = computeHidden(fam, { hideDown: ['sister'] });
    expect([...H].sort()).toEqual(['sistersDaughter', 'sistersSon']);
  });
  it('hides a single person', () => {
    expect([...computeHidden(fam, { hide: ['uncleF'] })]).toEqual(['uncleF']);
  });
});

describe('components (separate trees)', () => {
  it('finds one tree when everyone is linked', () => {
    expect(components(fam).length).toBe(1);
  });
  it('splits unlinked families and ignores dangling ids', () => {
    const ps = {
      a: { id: 'a', spouseIds: ['b'] }, b: { id: 'b' }, c: { id: 'c', fatherId: 'a' },
      x: { id: 'x', motherId: 'gone' }, y: { id: 'y', fatherId: 'x' },
      z: { id: 'z' },
    };
    const cs = components(ps).map(c => c.sort().join(''));
    expect(cs).toEqual(['abc', 'xy', 'z']);
  });
});

describe('sharing: merge and encryption', () => {
  const base = { persons: { a: { id: 'a', given: 'Anna', updatedAt: '1' }, b: { id: 'b', given: 'Bo', updatedAt: '1' }, c: { id: 'c', given: 'Cia', updatedAt: '1' } } };
  const bh = core.hashArchive(base);
  it('keeps changes made on either side and merges deletions', () => {
    const mine = { persons: { ...base.persons, a: { id: 'a', given: 'Anna Maria', updatedAt: '2' }, n: { id: 'n', given: 'Ny' } } };
    const theirs = { persons: { a: base.persons.a, b: { id: 'b', given: 'Bosse', updatedAt: '2' } } }; // c deleted
    const { data, conflicts } = core.merge3(bh, mine, theirs);
    expect(data.persons.a.given).toBe('Anna Maria');
    expect(data.persons.b.given).toBe('Bosse');
    expect(data.persons.c).toBeUndefined();
    expect(data.persons.n.given).toBe('Ny');
    expect(conflicts).toEqual([]);
  });
  it('lets the newer edit win when both changed the same person', () => {
    const mine = { persons: { ...base.persons, a: { id: 'a', given: 'Mitt', updatedAt: '3' } } };
    const theirs = { persons: { ...base.persons, a: { id: 'a', given: 'Deras', updatedAt: '2' } } };
    const r = core.merge3(bh, mine, theirs);
    expect(r.data.persons.a.given).toBe('Mitt');
    expect(r.conflicts).toEqual(['persons:a']);
  });
  it('keeps comments written at the same time by two people, and merges archives without comments', () => {
    const mine = { persons: base.persons, comments: { c1: { id: 'c1', kind: 'comment', personId: 'a', text: 'Vet någon när Anna föddes?' } } };
    const theirs = { persons: base.persons, comments: { c2: { id: 'c2', kind: 'comment', personId: 'a', text: 'Dopboken säger 1850.' } } };
    const r = core.merge3(bh, mine, theirs);
    expect(Object.keys(r.data.comments).sort()).toEqual(['c1', 'c2']);
    expect(r.conflicts).toEqual([]);
    expect(core.merge3(bh, { persons: base.persons }, { persons: base.persons }).data.comments).toEqual({});
  });
  it('tells whether anything came from the other side, and whether anything here is not there', () => {
    const { a, b, c } = base.persons, n = { id: 'n', given: 'Ny' }, came = (mine, theirs) => { const { took, left } = core.merge3(bh, { persons: mine }, { persons: theirs }); return { took, left }; };
    expect(came({ a, b, c }, { a, b, c })).toEqual({ took: false, left: false });
    expect(came({ a, b, c }, { a, b, c, n })).toEqual({ took: true, left: false });
    expect(came({ a, b, c }, { a, b })).toEqual({ took: true, left: false }); // removed there
    expect(came({ a, b }, { a, b, c })).toEqual({ took: false, left: true }); // removed here
    expect(came({ a, b, c, n }, { a, b, c, n: { ...n } })).toEqual({ took: false, left: false }); // the same change in both
    expect(came({ a: { ...a, updatedAt: '3' }, b, c }, { a: { ...a, updatedAt: '2' }, b })).toEqual({ took: true, left: true });
    // nothing to tell what they were made from: then everything that any of them has stays
    const none = core.hashArchive(null); expect(Object.keys(none)).toEqual(core.COLS); expect(Object.keys(core.merge3(none, { persons: { a } }, { persons: { b } }).data.persons).sort()).toEqual(['a', 'b']);
  });
  it('round-trips encrypted data and rejects the wrong key', async () => {
    const key = core.newKey();
    const payload = await core.encryptJSON(base, key);
    expect(payload.startsWith('k1.')).toBe(true);
    expect(payload).not.toContain('Anna');
    expect(await core.decryptJSON(payload, key)).toEqual(base);
    await expect(core.decryptJSON(payload, core.newKey())).rejects.toThrow();
    expect(await core.writeSecret(key)).toBe(await core.writeSecret(key));
  });
});

describe('saved copies of an archive', () => {
  const { copyId, pickCopy, joinCopies } = core;
  /** A copy saved by a page as its save number n, built on another one. */
  const saved = (page, n, on = '') => ({ persons: { a: { id: 'a' } }, mark: { page, n, on } });
  /** A copy from before copies were marked. */
  const plain = (...ids) => ({ persons: Object.fromEntries(ids.map((id) => [id, { id }])) });

  it('tells them apart by the page and its number, and by the content when there is no mark', () => {
    expect(copyId(undefined)).toBe('');
    expect(copyId(saved('k3', 7))).toBe('k3:7');
    expect(copyId(plain('a', 'b'))).toBe(copyId(plain('a', 'b')));
    expect(copyId(plain('a', 'b'))).not.toBe(copyId(plain('a')));
  });
  it('takes the one there is', () => {
    expect(pickCopy(saved('a', 1), null)).toBe('db');
    expect(pickCopy(undefined, saved('b', 2, 'a:1'))).toBe('other');
  });
  it('takes the reserve when it builds on what is in the database', () => {
    expect(pickCopy(saved('a', 4), saved('b', 5, 'a:4'))).toBe('other');
    const before = plain('a', 'b'); expect(pickCopy(before, saved('b', 1, copyId(before)))).toBe('other');
  });
  it('knows the order of two copies from the same page', () => {
    expect(pickCopy(saved('a', 5), saved('a', 6, 'z:1'))).toBe('other'); // the save in between was on its way
    expect(pickCopy(saved('a', 6), saved('a', 6, 'z:1'))).toBe('db');
    expect(pickCopy(saved('a', 7), saved('a', 6, 'z:1'))).toBe('db');
  });
  it('takes both when neither builds on the other', () => {
    expect(pickCopy(saved('c', 6), saved('b', 5, 'a:4'))).toBe('both');
    expect(pickCopy(plain('a'), saved('b', 5, copyId(plain('a', 'b'))))).toBe('both'); // an older version of the app has saved since
  });
  it('lets a copy without a mark replace another one without, as before, but never a marked one', () => {
    expect(pickCopy(plain('a'), plain('a', 'b'))).toBe('other');
    expect(pickCopy(saved('a', 1), plain('a', 'b'))).toBe('both');
  });
  it('puts two copies together: the latest change of each document, and nothing is removed', () => {
    const doc = (id, given, updatedAt) => ({ id, given, updatedAt });
    const a = { persons: { x: doc('x', 'Ny', '3'), y: doc('y', 'Gammal', '1'), z: doc('z', 'Lika', '1') } }, b = { persons: { x: doc('x', 'Gammal', '2'), y: doc('y', 'Ny', '2'), z: doc('z', 'Lika', '1'), n: doc('n', 'Till', '1') } };
    const r = joinCopies(a, b);
    expect(Object.values(r.data.persons).map((p) => p.id + ' ' + p.given)).toEqual(['x Ny', 'y Ny', 'z Lika', 'n Till']);
    expect(r.changed).toBe(true);
    expect(joinCopies(r.data, b)).toEqual({ data: r.data, changed: false }); // b has nothing that is not there
  });
  it('says so too when all that happens is that something comes back', () => {
    const doc = (id, updatedAt) => ({ id, updatedAt }), at = '2026-12-27T12:00', a = { persons: { x: doc('x', '2026-12-27T11:00'), y: doc('y', '2026-12-27T13:00') } };
    const left = (...ids) => ({ persons: Object.fromEntries(ids.map((id) => [id, a.persons[id]])), mark: { at } });
    expect(joinCopies(a, left('y'))).toEqual({ data: expect.objectContaining(a), changed: true }); // b was saved without x, that had not been touched since
    expect(joinCopies(a, left('x'))).toEqual({ data: expect.objectContaining(a), changed: false }); // y is from after that
    expect(joinCopies(a, { persons: { y: a.persons.y } }).changed).toBe(true); // without a mark nobody knows when
  });
});

describe('two tabs', () => {
  const { follows, joinLists } = core;
  it('knows whether a copy that another tab has saved is made from the one this tab has', () => {
    const mark = (page, n, on) => ({ page, n, on });
    expect(follows(mark('b', 6, 'a:5'), 'a:5')).toBe(true);
    expect(follows(mark('b', 9, 'c:7'), 'a:5')).toBe(true); // from one that was made from it
    expect(follows(mark('a', 6, 'x:1'), 'a:5')).toBe(true); // the page that saved it has saved again
    expect(follows(mark('b', 1, ''), '')).toBe(true); // the first copy there is
    const plain = core.copyId({ persons: {} }); expect(follows(mark('b', 1, plain), plain)).toBe(true); expect(follows(mark('b', 2, 'b:1'), plain)).toBe(true);
  });
  it('does not follow one that was made without looking', () => {
    const mark = (page, n, on) => ({ page, n, on });
    expect(follows(undefined, 'a:5')).toBe(false); expect(follows(undefined, core.copyId({ persons: {} }))).toBe(false); // no mark: an older version of the app
    expect(follows(mark('b', 9, 'x:1'), 'a:5')).toBe(false); // the first version with marks wrote what it had opened, however much it had saved since
    expect(follows(mark('b', 1, ''), 'a:5')).toBe(false); // a tab that could not read the archive
  });

  const tree = (o) => ({ v: 2, r: 'r1', e: 'e1', keys: [], created: '2026-01-01', version: 1, base: { persons: { a: '1' } }, uploaded: {}, ...o });
  const list = (trees, o = {}) => ({ active: null, trees, name: 'Adam', ...o });
  const join = (was, mine, now) => joinLists(list({ t: was }), list({ t: mine }), list({ t: now })).trees.t;
  it('keeps every tree that any of them has, and which one this tab has open', () => {
    const was = list({ t: tree() }), mine = list({ t: tree(), a: tree({ r: 'ra' }) }, { active: 'a' }), now = list({ t: tree(), b: tree({ r: 'rb' }) }, { active: 'b', name: 'Adam E' });
    expect(joinLists(was, mine, now)).toEqual({ active: 'a', name: 'Adam E', trees: { t: tree(), a: tree({ r: 'ra' }), b: tree({ r: 'rb' }) } });
    expect(joinLists(was, was, list({}))).toEqual(was); // an older version of the app that had not heard of it
  });
  it('takes each thing from the tab that changed it', () => {
    expect(join(tree(), tree({ me: 'p1' }), tree({ news: { since: '1' }, version: 2, base: { persons: { a: '2' } } }))).toEqual(tree({ me: 'p1', news: { since: '1' }, version: 2, base: { persons: { a: '2' } } }));
    expect(join(tree({ news: { since: '1' } }), tree({ news: { since: '1' } }), tree())).toEqual(tree()); // read there
    expect(join(tree({ news: { since: '1' } }), tree(), tree({ news: { since: '1' }, me: 'p1' }))).toEqual(tree({ me: 'p1' })); // read here
    expect(join(tree(), tree({ version: 3, base: { persons: { a: '3' } } }), tree({ version: 2, base: { persons: { a: '2' } } }))).toMatchObject({ version: 3, base: { persons: { a: '3' } } });
    expect(join(tree(), tree({ version: 3 }), tree({ version: 2, base: { persons: { a: '2' } } }))).toMatchObject({ version: 3, base: { persons: { a: '1' } } }); // never a version with the hashes of another
    expect(join(tree(), tree({ uploaded: { a: 1 } }), tree({ uploaded: { b: 1 } })).uploaded).toEqual({ a: 1, b: 1 });
  });
  it('never gives up a later key for an earlier one', () => {
    const rekeyed = tree({ e: 'e2', keys: ['r1', 'e1'] }), out = tree({ e: undefined, lostEdit: true }), again = { v: 2, r: 'r1', e: 'e3', keys: ['r1', 'e1'], joined: '2026-02-01', version: 3, base: {}, uploaded: {} };
    for (const [mine, now] of [[tree(), rekeyed], [rekeyed, tree()]]) for (const was of [tree(), mine, now]) expect(join(was, mine, now)).toMatchObject({ r: 'r1', e: 'e2', keys: ['r1', 'e1'] });
    expect(join(tree(), tree(), out)).toEqual(tree({ e: undefined, lostEdit: true })); expect(join(tree(), out, tree({ me: 'p1' }))).toEqual(tree({ e: undefined, lostEdit: true, me: 'p1' })); // locked out in one of them
    expect(join(tree(), out, rekeyed).e).toBe('e2'); // it was this browser that changed the link
    for (const [mine, now] of [[again, out], [out, again]]) { const t = join(out, mine, now); expect(t).toMatchObject({ e: 'e3', joined: '2026-02-01' }); expect(t).not.toHaveProperty('lostEdit'); } // a new link has been opened in one of them
    expect(join({ key: 'k', version: 1 }, { v: 2, r: 'r2', e: 'e2', keys: ['k'], version: 2 }, { key: 'k', version: 1 })).toEqual({ v: 2, r: 'r2', e: 'e2', keys: ['k'], version: 2 }); // a tree from before there were read-only links
    // what a key has replaced says more than when a link was opened, or how many older keys there are
    const late = tree({ joined: '2026-02-02' }), knows = tree({ keys: ['k0', 'k1', 'k2'] }), read = tree({ r: 'r2', keys: ['r1', 'e1'] }), after = tree({ r: 'r2', e: 'e2', keys: ['r1', 'e1', 'r2'] });
    for (const [old, next] of [[late, rekeyed], [knows, rekeyed], [late, read], [knows, read], [read, after], [rekeyed, tree({ e: 'e3', keys: ['r1', 'e1', 'e2'] })]]) for (const [mine, now] of [[old, next], [next, old]]) for (const was of [tree(), mine, now]) { const { r, e } = join(was, mine, now); expect({ r, e }).toEqual({ r: next.r, e: next.e }); }
  });
  it('is the same as what is there, down to the letter, when nothing here is newer', () => {
    const now = list({ t: { version: 2, base: null, ...tree({ version: 2, base: null }), me: 'p1' } }), was = list({ t: tree() });
    expect(JSON.stringify(joinLists(was, was, now))).toBe(JSON.stringify(now));
  });
});

describe('createHistory', () => {
  const doc = (id, given) => ({ kind: 'person', id, given });
  it('groups changes, undoes newest first and redoes in order', () => {
    const h = core.createHistory();
    h.record({ kind: 'person', id: 'a', before: null, after: doc('a', 'Ada') }, 'Ny person');
    h.record({ kind: 'person', id: 'b', before: doc('b', 'Bo'), after: doc('b', 'Bosse') });
    h.close();
    const u = h.undo();
    expect(u.group.label).toBe('Ny person');
    expect(u.apply.map(x => x.id)).toEqual(['b', 'a']);
    expect(u.apply[0].doc.given).toBe('Bo');
    expect(u.apply[1].doc).toBeNull();
    expect(h.canUndo()).toBe(false);
    const r = h.redo();
    expect(r.apply.map(x => [x.id, x.doc.given])).toEqual([['a', 'Ada'], ['b', 'Bosse']]);
  });
  it('keeps the first "before" when one document changes twice in an action', () => {
    const h = core.createHistory();
    h.record({ kind: 'person', id: 'a', before: doc('a', 'A1'), after: doc('a', 'A2') });
    h.record({ kind: 'person', id: 'a', before: doc('a', 'A2'), after: doc('a', 'A3') });
    const u = h.undo();
    expect(u.apply).toHaveLength(1);
    expect(u.apply[0].doc.given).toBe('A1');
    expect(h.redo().apply[0].doc.given).toBe('A3');
  });
  it('drops the redo stack on a new change and caps its length', () => {
    const h = core.createHistory({ limit: 3 });
    for (let i = 0; i < 5; i++) { h.record({ kind: 'person', id: 'p' + i, before: null, after: doc('p' + i, 'x') }); h.close(); }
    expect(h.size().undo).toBe(3);
    h.undo();
    expect(h.canRedo()).toBe(true);
    h.record({ kind: 'person', id: 'z', before: null, after: doc('z', 'z') });
    expect(h.canRedo()).toBe(false);
  });
});

describe('GEDCOM import', () => {
  const GED = [
    '0 HEAD', '1 SOUR DISGEN', '2 NAME Disgen', '1 GEDC', '2 VERS 5.5.1', '1 CHAR UTF-8',
    '0 @I1@ INDI', '1 NAME Gustav* Eriksson /Vasa/', '1 SEX M',
    '1 BIRT', '2 DATE 12 MAY 1496', '2 PLAC Rydboholm, Östra Ryd', '3 MAP', '4 LATI N59.4667', '4 LONG E18.2167', '2 SOUR @S1@', '3 PAGE s. 12',
    '1 DEAT', '2 DATE 29 SEP 1560', '2 PLAC Stockholm',
    '1 OCCU Kung av Sverige', '1 BURI', '2 DATE 21 DEC 1560', '2 PLAC Uppsala domkyrka',
    '1 NOTE Valdes till kung i Strängnäs', '2 CONC  1523.', '2 CONT Andra raden.',
    '1 OBJE', '2 FILE gustav.jpg', '1 FAMS @F1@',
    '0 @I2@ INDI', '1 NAME Margareta /Leijonhufvud/', '1 SEX F', '1 BIRT', '2 DATE ABT 1514', '1 FAMS @F1@',
    '0 @I3@ INDI', '1 NAME Johan /Vasa/', '1 SEX M', '1 BIRT', '2 DATE 20 DEC 1537', '2 PLAC Stegeborg', '1 _ODD x', '1 FAMC @F1@',
    '0 @F1@ FAM', '1 HUSB @I1@', '1 WIFE @I2@', '1 CHIL @I3@', '1 MARR', '2 DATE 1 OCT 1536', '2 PLAC Uppsala',
    '0 @S1@ SOUR', '1 TITL Östra Ryd (AB) C:1 födelsebok', '1 REPO @R1@',
    '0 @R1@ REPO', '1 NAME Riksarkivet',
    '0 TRLR'].join('\r\n');
  it('reads people, families, places, sources and notes', () => {
    const r = core.parseGedcom(GED, { now: '2026-01-01T00:00:00Z' });
    expect(r.stats).toMatchObject({ persons: 3, families: 1, sources: 1, places: 5 });
    expect(r.from).toBe('Disgen');
    const ps = Object.values(r.persons), by = n => ps.find(p => p.given === n);
    const g = by('Gustav Eriksson'), m = by('Margareta'), j = by('Johan');
    expect(g).toMatchObject({ surname: 'Vasa', callName: 'Gustav', sex: 'M', birthDate: '1496-05-12', deathDate: '1560-09-29', occupation: 'Kung av Sverige' });
    expect(g.notes).toBe('Valdes till kung i Strängnäs 1523.\nAndra raden.');
    expect(r.places[g.birthPlace]).toMatchObject({ name: 'Rydboholm, Östra Ryd', lat: 59.4667, lon: 18.2167 });
    expect(m).toMatchObject({ sex: 'K', birthDate: 'ca 1514' });
    expect(j.fatherId).toBe(g.id); expect(j.motherId).toBe(m.id);
    expect(g.spouseIds).toEqual([m.id]);
    const marr = g.events.find(e => e.type === 'Vigsel');
    expect(marr).toMatchObject({ withId: m.id, date: '1536-10-01' });
    expect(g.events.find(e => e.type === 'Begravning').date).toBe('1560-12-21');
    const src = Object.values(r.sources)[0];
    expect(src).toMatchObject({ type: 'Födelse- och dopbok', archive: 'Riksarkivet' });
    expect(g.citations).toEqual([{ sourceId: src.id, about: 'Födelse', detail: 's. 12' }]);
    expect(r.warnings.join(' ')).toMatch(/1 bildlänkar/);
    expect(r.warnings.join(' ')).toMatch(/_ODD/);
  });
  it('converts GEDCOM dates', () => {
    const f = core.fromGedDate;
    expect(f('12 JAN 1850')).toBe('1850-01-12');
    expect(f('JAN 1850')).toBe('1850-01');
    expect(f('1850')).toBe('1850');
    expect(f('ABT 1850')).toBe('ca 1850');
    expect(f('BEF 3 MAR 1700')).toBe('före 1700-03-03');
    expect(f('AFT 1700')).toBe('efter 1700');
    expect(f('BET 1850 AND 1860')).toBe('mellan 1850 och 1860');
    expect(f('@#DJULIAN@ 6 JUN 1523')).toBe('1523-06-06');
    expect(f('11 FEB 1700/01')).toBe('1700-02-11');
    expect(f('(på våren)')).toBe('på våren');
  });
  it('decodes ANSEL, IBM PC and Windows-1252 files', () => {
    const head = s => [...('0 HEAD\r\n1 CHAR ' + s + '\r\n0 @I1@ INDI\r\n1 NAME ')].map(c => c.charCodeAt(0));
    const tail = [...' /x/\r\n0 TRLR'].map(c => c.charCodeAt(0));
    const ansel = new Uint8Array([...head('ANSEL'), 0xEA, 0x41, 0x73, 0x61, 0x20, 0xE8, 0x6F, 0x6C, ...tail]); // "Åsa öl" with combining marks first
    expect(core.decodeGedcom(ansel).text).toContain('Åsa öl');
    const ibm = new Uint8Array([...head('IBMPC'), 0x8F, 0x73, 0x61, 0x20, 0x84, 0x94, ...tail]);
    expect(core.decodeGedcom(ibm).text).toContain('Åsa äö');
    const win = new Uint8Array([...head('ANSI'), 0xC5, 0x73, 0x61, ...tail]);
    expect(core.decodeGedcom(win).text).toContain('Åsa');
    const utf = new TextEncoder().encode('﻿0 HEAD\n1 CHAR UTF-8\n0 @I1@ INDI\n1 NAME Åsa /Öberg/\n0 TRLR');
    const p = Object.values(core.parseGedcom(core.decodeGedcom(utf).text).persons)[0];
    expect([p.given, p.surname]).toEqual(['Åsa', 'Öberg']);
  });
});

describe('Swedish source citations', () => {
  const p = core.parseSwedishCitation;
  it('reads an ArkivDigital citation', () => {
    expect(p('Röke (L) AII:3 (1918-1933) Bild 70 / sid 3 (AID: v350192.b70.s3, NAD: SE/LLA/13324)')).toMatchObject({
      from: 'ad', parish: 'Röke', county: 'Kristianstads län', volume: 'AII:3', years: '1918–1933', type: 'Församlingsbok',
      title: 'Röke (L) AII:3 (1918–1933)', image: '70', page: '3', aid: 'v350192.b70.s3', detail: 'Bild 70 / sid 3 (AID: v350192.b70.s3)', key: 'SE/LLA/13324|AII:3' });
    expect(p('Hardemo (T) C:3 (1689-1750) Bild 56')).toMatchObject({ type: 'Födelse- och dopbok', county: 'Örebro län', detail: 'Bild 56' });
    expect(p('Rättvik (W) AI:15 (1850-1855) Image 12 / Page 3')).toMatchObject({ type: 'Husförhörslängd', image: '12', page: '3' });
  });
  it('reads a Riksarkivet citation and links the image', () => {
    const r = p('Röke kyrkoarkiv, Församlingsböcker, SE/LLA/13324/A II/3 (1918-1933), bildid: 00127782_00010');
    expect(r).toMatchObject({ from: 'ra', parish: 'Röke', type: 'Församlingsbok', bildid: '00127782_00010',
      url: 'https://sok.riksarkivet.se/bildvisning/00127782_00010', detail: 'bildid: 00127782_00010' });
    // the same volume from both services gets the same key, so it becomes one source
    expect(r.key).toBe(p('Röke (L) AII:3 (1918-1933) Bild 70 (AID: v350192.b70.s3, NAD: SE/LLA/13324)').key);
    expect(p('Linköpings domkyrkoförsamlings kyrkoarkiv, Födelse- och dopböcker, SE/VaLA/00222/C I/1 (1664-1694), bildid: C0016904_00105'))
      .toMatchObject({ parish: 'Linköping', type: 'Födelse- och dopbok', years: '1664–1694' });
    expect(p('https://sok.riksarkivet.se/bildvisning/C0016904_00105')).toMatchObject({ bildid: 'C0016904_00105', title: '' });
  });
  it('keeps AID and image ids from GEDCOM page references', () => {
    const g = ['0 HEAD', '1 CHAR UTF-8', '0 @S1@ SOUR', '1 TITL Röke (L) AII:3', '0 @I1@ INDI', '1 NAME A /B/', '1 BIRT', '2 SOUR @S1@', '3 PAGE Bild 70 / sid 3 (AID: v350192.b70.s3)', '1 DEAT', '2 SOUR @S1@', '3 PAGE bildid: C0016904_00105', '0 TRLR'].join('\n');
    const c = Object.values(core.parseGedcom(g).persons)[0].citations;
    expect(c[0].aid).toBe('v350192.b70.s3');
    expect(c[1].url).toBe('https://sok.riksarkivet.se/bildvisning/C0016904_00105');
  });
  it('ignores other text', () => { expect(p('Muntligt från moster Lena')).toBeNull(); expect(p('')).toBeNull(); });
});

describe('onThisDay', () => {
  const ps = {
    a: { id: 'a', birthDate: '1990-11-14' },                            // living, birthday today
    b: { id: 'b', birthDate: '1594-12-09', deathDate: '1632-11-16' },  // died 16 Nov
    c: { id: 'c', birthDate: 'ca 1850-11-14' },                        // not exact
    d: { id: 'd', birthDate: '1888-02-29', deathDate: '1950-01-01' },
    e: { id: 'e', events: [{ type: 'Vigsel', date: '1960-11-20', withId: 'f' }] },
    f: { id: 'f', events: [{ type: 'Vigsel', date: '1960-11-20', withId: 'e' }] },
  };
  it('lists today first, then the coming days, once per wedding', () => {
    const r = core.onThisDay(ps, new Date(2026, 10, 14));
    expect(r.map((x) => [x.kind, x.personId, x.inDays, x.years, x.living])).toEqual([
      ['birth', 'a', 0, 36, true], ['death', 'b', 2, 394, false], ['wedding', 'e', 6, 66, true]]);
  });
  it('remembers 29 February on the 28th in other years', () => {
    expect(core.onThisDay(ps, new Date(2027, 1, 28), { days: 0 }).map((x) => x.personId)).toEqual(['d']);
  });
});

describe('read-only links: living people', () => {
  const persons = {
    old: { id: 'old', given: 'Anna', birthDate: '1890-02-01' },
    dead: { id: 'dead', given: 'Per', birthDate: '1950-01-01', deathDate: '2010-05-05', deathPlace: 'pl_d', citations: [{ id: 'c1', sourceId: 's_pub' }] },
    kid: { id: 'kid', given: 'Lisa', surname: 'Ek', birthDate: '1985-11-19', birthPlace: 'pl_home', notes: 'Bor på Storgatan', fatherId: 'dead',
      media: [{ url: 'kl:photo123' }], citations: [{ id: 'c2', sourceId: 's_priv' }] },
    nodate: { id: 'nodate', given: 'Okänd' },
    gran: { id: 'gran', given: 'Gamla' },
    gkid: { id: 'gkid', motherId: 'gran', birthDate: '1880' },
    marked: { id: 'marked', given: 'Olle', birthDate: '1960', deceased: true },
  };
  const data = { persons, places: { pl_d: { id: 'pl_d', name: 'Dödsort' }, pl_home: { id: 'pl_home', name: 'Hemort' } },
    sources: { s_pub: { id: 's_pub' }, s_priv: { id: 's_priv' } }, views: {}, comments: { cm: { id: 'cm', personId: 'dead', text: 'Moster vet' } } };

  it('decides who is living', () => {
    expect(core.isLiving(persons.old, persons, 2026)).toBe(false);
    expect(core.isLiving(persons.dead, persons, 2026)).toBe(false);
    expect(core.isLiving(persons.kid, persons, 2026)).toBe(true);
    expect(core.isLiving(persons.nodate, persons, 2026)).toBe(true);
    expect(core.isLiving(persons.gran, persons, 2026)).toBe(false); // child born 1880
    expect(core.isLiving(persons.marked, persons, 2026)).toBe(false);
  });

  it('gives readers only name and birth year of the living, and no comments', () => {
    const { pub, priv } = core.splitForReaders(data, 2026);
    expect(pub.persons.kid).toEqual({ kind: 'person', id: 'kid', given: 'Lisa', surname: 'Ek', sex: '', birthDate: '1985', fatherId: 'dead', motherId: '', spouseIds: [], living: true });
    expect(JSON.stringify(pub)).not.toMatch(/Storgatan|1985-11-19|photo123|Hemort|s_priv|Moster/);
    expect(pub.persons.dead).toEqual(persons.dead);
    expect(Object.keys(pub.places)).toEqual(['pl_d']);
    expect(Object.keys(pub.sources)).toEqual(['s_pub']);
    expect(pub.comments).toBeUndefined();
    expect(priv.persons.kid).toEqual(persons.kid);
    expect(priv.comments.cm.text).toBe('Moster vet');
    expect(core.joinPrivate(pub, priv)).toEqual({ ...data, views: {}, logs: {} });
  });

  it('tags keys so photos under different keys never collide', async () => {
    const a = await core.keyTag(core.newKey()), b = await core.keyTag(core.newKey());
    expect(a).toMatch(/^[0-9a-f]{8}$/); expect(a).not.toBe(b);
    expect(await core.sha256hex('x')).toBe('2d711642b726b04401627ca9fbac32f5c8530fb1903cc4db02258717921a4881');
  });
});

describe('people with a baptism but no birth date', () => {
  const dop = (date, more) => ({ id: 'x', given: 'Påhittad', events: [{ id: 'e1', type: 'Dop', date }], ...more });
  const info = (p, others = {}) => core.livingInfo(p, { ...others, [p.id]: p }, 2026);

  it('counts the year of the baptism as the year of birth', () => {
    expect(info(dop('1850-03-04'))).toEqual({ living: false, year: 1850, estimated: false, baptised: true });
    expect(info(dop('1950-03-04'))).toEqual({ living: true, year: 1950, estimated: false, baptised: true });
  });
  it('has the same limit as a birth', () => {
    for (const [y, living] of [['1921', false], ['1922', true]]) expect([info(dop(y)).living, info({ id: 'x', birthDate: y }).living], y).toEqual([living, living]);
  });
  it('goes by the birth when there is one', () => {
    expect(info(dop('1850', { birthDate: '1950' }))).toEqual({ living: true, year: 1950, estimated: false });
    expect(info(dop('1950', { birthDate: 'ca 1850' }))).toEqual({ living: false, year: 1850, estimated: false });
    expect(info(dop('1850', { birthDate: 'okänt' }))).toMatchObject({ living: false, year: 1850 });
  });
  it('takes the last year that the baptism allows, and the first of several', () => {
    for (const [date, year, living] of [['ca 1850', 1850, false], ['före 1900', 1900, false], ['mellan 1840 och 1850', 1850, false], ['mellan 1915 och 1925', 1925, true], ['1915–1925', 1925, true]]) expect(info(dop(date)), date).toMatchObject({ year, living });
    expect(info({ id: 'x', events: [{ type: 'Dop', date: '1950' }, { type: 'Dop' }, { type: 'Dop', date: '1850' }] })).toMatchObject({ year: 1850, living: false });
  });
  it('still counts people as living when nothing says when they were born', () => {
    for (const p of [dop(''), dop(undefined), dop('okänt'), dop('efter 1915'), dop(' Efter 1850'), { id: 'x', events: [{ type: 'Konfirmation', date: '1865' }] }]) expect(info(p)).toEqual({ living: true, year: null, estimated: false });
  });
  it('goes by the baptism of parents, partners and children too', () => {
    const q = (date) => ({ q: { ...dop(date), id: 'q' } }), child = (date) => ({ q: { ...dop(date), id: 'q', motherId: 'x' } });
    expect(info({ id: 'x', fatherId: 'q' }, q('1850'))).toEqual({ living: false, year: 1870, estimated: true });
    expect(info({ id: 'x', motherId: 'q' }, q('1950'))).toEqual({ living: true, year: 1970, estimated: true });
    expect(info({ id: 'x', spouseIds: ['q'] }, q('1850'))).toEqual({ living: false, year: 1850, estimated: true });
    expect(info({ id: 'x' }, child('1850'))).toEqual({ living: false, year: 1835, estimated: true });
    // their own baptism says more than the family
    expect(info(dop('1950', { fatherId: 'q' }), q('1850'))).toMatchObject({ living: true, year: 1950, estimated: false });
  });
  it('gives readers all of somebody baptised in 1850, and only the name of somebody baptised in 1950', () => {
    const old = { id: 'old', kind: 'person', given: 'Gammal', events: [{ id: 'e1', type: 'Dop', date: '1850-03-04', placeId: 'pl_old' }], citations: [{ id: 'c1', sourceId: 's_old' }], notes: 'Torpare' };
    const young = { id: 'young', kind: 'person', given: 'Ung', surname: 'Ek', events: [{ id: 'e2', type: 'Dop', date: '1950-03-04', placeId: 'pl_young' }], citations: [{ id: 'c2', sourceId: 's_young' }], notes: 'Bor kvar', media: [{ url: 'kl:photo9' }] };
    const { pub, priv } = core.splitForReaders({ persons: { old, young }, places: { pl_old: { id: 'pl_old' }, pl_young: { id: 'pl_young' } }, sources: { s_old: { id: 's_old' }, s_young: { id: 's_young' } } }, 2026);
    expect(pub.persons.old).toEqual(old);
    expect(pub.persons.young).toEqual({ kind: 'person', id: 'young', given: 'Ung', surname: 'Ek', sex: '', birthDate: '', fatherId: '', motherId: '', spouseIds: [], living: true });
    expect([Object.keys(pub.places), Object.keys(pub.sources)]).toEqual([['pl_old'], ['s_old']]);
    expect(priv.persons).toEqual({ young });
  });
  it('suggests the parents of somebody baptised more than 80 years ago as deceased', () => {
    const kid = (date) => ({ kid: { ...dop(date), id: 'kid', fatherId: 'x' } }), likely = (p, others) => core.likelyDeceased(p, { ...others, x: p }, 2026);
    expect(likely({ id: 'x' }, kid('1944'))).toBe(true);
    expect(likely({ id: 'x' }, kid('1950'))).toBe(false);
    expect(likely(dop('1925'), kid('1944'))).toBe(false); // has a year of their own, as with a birth
  });
});

describe('birth dates that leave the year open', () => {
  const born = (birthDate, more) => ({ id: 'x', given: 'Påhittad', birthDate, ...more });
  const info = (p, others = {}) => core.livingInfo(p, { ...others, [p.id]: p }, 2026);
  const kin = (birthDate, more) => ({ q: { id: 'q', given: 'Släkting', birthDate, ...more } });

  it('counts a range by its last year', () => {
    for (const [date, year, living] of [['mellan 1915 och 1925', 1925, true], ['1915–1925', 1925, true], ['1915-25', 1925, true], ['1915 eller 1925', 1925, true],
      ['1920-talet', 1929, true], ['1910–20-talet', 1929, true], ['1900-talet', 1999, true],
      ['mellan 1840-05-01 och 1850-06', 1850, false], ['1840–50', 1850, false], ['1840-talet', 1849, false], ['1800-talet', 1899, false]]) expect(info(born(date)), date).toEqual({ living, year, estimated: false });
  });
  it('counts "före 1915" as 1915', () => {
    for (const [date, year, living] of [['före 1915', 1915, false], ['innan 1915', 1915, false], ['före 1950', 1950, true]]) expect(info(born(date)), date).toEqual({ living, year, estimated: false });
  });
  it('gets no year from "efter 1915": then the family decides, and without one the person counts as living', () => {
    for (const date of ['efter 1915', 'Efter 1915-05-01', 'efter den 5 maj 1915', 'troligen efter 1915', 'någon gång efter år 1915', 'efter 1850']) expect(info(born(date)), date).toEqual({ living: true, year: null, estimated: false });
    expect(info(born('efter 1915', { motherId: 'q' }), kin('1930'))).toEqual({ living: true, year: 1950, estimated: true });
    expect(info(born('efter 1915', { spouseIds: ['q'] }), kin('1918'))).toEqual({ living: false, year: 1918, estimated: true });
    expect(info(born('efter 1915'), kin('1950', { fatherId: 'x' }))).toEqual({ living: true, year: 1935, estimated: true });
  });
  it('knows that nobody is born after their baptism', () => {
    const baptised = (birthDate, date, more) => info(born(birthDate, { events: [{ type: 'Dop', date }], ...more }), kin('1930'));
    expect(baptised('efter 1915', '1918', { motherId: 'q' })).toEqual({ living: false, year: 1918, estimated: false, baptised: true }); // before what the family says
    expect(baptised('mellan 1915 och 1925', '1918')).toEqual({ living: false, year: 1918, estimated: false, baptised: true });
    expect(baptised('mellan 1915 och 1925', '1930')).toEqual({ living: true, year: 1925, estimated: false });
    expect(baptised('1950', '1950-06-01')).toEqual({ living: true, year: 1950, estimated: false });
    // baptised before the birth: one of the two is wrong, and the baptism does not make anyone older
    expect(baptised('1950', '1850')).toEqual({ living: true, year: 1950, estimated: false });
    expect(baptised('efter 1930', '1920')).toEqual({ living: true, year: null, estimated: false });
    expect(info(born('', { fatherId: 'q' }), kin('efter 1902', { events: [{ type: 'Dop', date: '1900' }] }))).toEqual({ living: true, year: null, estimated: false });
  });
  it('has the same limit as a plain year', () => {
    for (const [y, living] of [['1921', false], ['1922', true]]) for (const date of [y, `mellan 1910 och ${y}`, `före ${y}`]) {
      expect(info(born(date)).living, date).toBe(living);
      expect(info(born('efter 1850', { spouseIds: ['q'] }), kin(date)).living, `partner ${date}`).toBe(living);
    }
  });
  it('counts all other dates as before', () => {
    for (const date of ['1915', '1915-05', '1915-12-24', '19150512', 'ca 1915', '1915?', '1915/14', '1915, efter 1914 års bok', 'andra söndagen efter påsk 1915']) expect(info(born(date)), date).toEqual({ living: false, year: 1915, estimated: false });
    expect(info(born('1908-12')).year).toBe(1908); // December, not 1908–1912
  });
  it('reads the dates of parents, partners and children the same way', () => {
    expect(info(born('', { fatherId: 'q' }), kin('mellan 1890 och 1910'))).toEqual({ living: true, year: 1930, estimated: true });
    expect(info(born('', { spouseIds: ['q'] }), kin('före 1915'))).toEqual({ living: false, year: 1915, estimated: true });
    expect(info(born(''), kin('1930-talet', { motherId: 'x' }))).toEqual({ living: true, year: 1924, estimated: true });
    expect(info(born('', { fatherId: 'q' }), kin('efter 1850'))).toEqual({ living: true, year: null, estimated: false });
  });
  it('never takes somebody born "efter 1930" for older than that', () => {
    for (const [more, others] of [[{ spouseIds: ['q'] }, kin('1915')], [{ fatherId: 'q' }, kin('1880')]]) expect(info(born('efter 1930', more), others)).toEqual({ living: true, year: 1930, estimated: true });
  });
  it('hides more people than the first year of the date would, and shows nobody new', () => {
    const forms = [(y) => `mellan ${y} och ${y + 9}`, (y) => `${y}–${y + 9}`, (y) => `före ${y}`, (y) => `efter ${y}`, (y) => `${y}-talet`, (y) => `efter ${y}, döpt ${y - 40}`, (y) => `ca ${y}`];
    const homes = [() => [{}, {}], (d) => [{ fatherId: 'q' }, kin(d)], (d) => [{ spouseIds: ['q'] }, kin(d)], (d) => [{}, kin(d, { motherId: 'x' })], (d) => [{ spouseIds: ['q'], events: [{ type: 'Dop', date: d }] }, kin(d)]];
    let hidden = 0;
    for (let y = 1870; y <= 2000; y += 10) for (let z = 1870; z <= 2000; z += 10) for (const own of forms) for (const theirs of forms) for (const home of homes) {
      const living = (a, b) => { const [more, others] = home(b); return info(born(a, more), others).living; };
      const before = living(String(y), String(z)), now = living(own(y), theirs(z));
      expect(now || !before, `${own(y)} / ${theirs(z)}`).toBe(true); if (now && !before) hidden++;
    }
    expect(hidden).toBeGreaterThan(100);
  });
  it('gives readers the years that the date leaves open, and nothing else that it says', () => {
    const seen = (birthDate) => core.splitForReaders({ persons: { x: born(birthDate, { notes: 'hemligt' }) } }, 2026).pub.persons.x;
    for (const [date, text] of [['1985-11-19', '1985'], ['ca 1985', '1985'], ['före 1985-11-19', 'före 1985'], ['efter 1915-05-01', 'efter 1915'], ['mellan 1915-05-01 och 1925-06-02', 'mellan 1915 och 1925'], ['1915–25', 'mellan 1915 och 1925'],
      ['1920-talet', 'mellan 1920 och 1929'], ['1985 på Storgatan 1', '1985'], ['efter 1915 på Storgatan 1', 'efter 1915'], ['mellan 1915 och 1925 på Storgatan 1', 'mellan 1915 och 1925'], ['okänt', '']]) {
      expect(seen(date).birthDate, date).toBe(text); expect(seen(date).notes, date).toBeUndefined();
    }
    expect(seen('före 1915')).toEqual(born('före 1915', { notes: 'hemligt' })); // not living, so in full
  });
  it('suggests somebody born "efter 1850" as deceased when the family is old, but not somebody born "efter 1930"', () => {
    const likely = (date, year) => { const ps = { x: born(date), kid: { id: 'kid', fatherId: 'x' }, gk: { id: 'gk', fatherId: 'kid', birthDate: year } }; return core.likelyDeceased(ps.x, ps, 2026); };
    expect(likely('efter 1850', '1930')).toBe(true);
    expect(likely('efter 1850', '1950')).toBe(false);
    expect(likely('efter 1930', '1945')).toBe(false);
  });
});

describe("what's new since your last visit", () => {
  const before = { persons: { a: { id: 'a', given: 'Karl', birthDate: '1900' }, b: { id: 'b', given: 'Berit' } }, comments: {} };
  const base = core.hashArchive(before);
  const after = { persons: { a: { id: 'a', given: 'Karl', birthDate: '1901', media: [{ url: 'kl:x' }], updatedAt: 'z' }, c: { id: 'c', given: 'Cecilia' } },
    comments: { c1: { id: 'c1', by: 'Lisa', text: 'Hej' }, c2: { id: 'c2', by: 'Adam', text: 'Mitt' } } };

  it('lists who was added, changed (and how) and removed, and others\' comments', () => {
    const d = core.diffNews(base, before, after, 'Adam');
    expect(d).toEqual({ added: ['c'], changed: { a: ['födelse', 'bilder och ljud'] }, removed: ['Berit'], comments: ['c1'] });
  });

  it('accumulates over several fetches', () => {
    let n = core.addNews(null, core.diffNews(base, before, after, 'Adam'), ['Lisa'], '2026-11-14');
    n = core.addNews(n, { added: [], changed: { c: ['yrke'], a: ['död'] }, removed: [], comments: [] }, ['Per'], '2026-11-15');
    expect(n.by).toEqual(['Lisa', 'Per']);
    expect(n.added).toEqual({ c: 1 });
    expect(n.changed.a).toEqual(['födelse', 'bilder och ljud', 'död']);
    expect(n.since).toBe('2026-11-14');
    expect(core.addNews(n, { added: [], changed: {}, removed: [], comments: [] }, ['X'], 'y')).toBe(n);
    expect(core.pruneNews(n, { persons: { a: {} }, comments: {} }).added).toEqual({});
  });
});

describe('reviewing who counts as living', () => {
  const persons = {
    ana: { id: 'ana', given: 'Ana' },                          // no dates, grandchild born 1930
    son: { id: 'son', given: 'Son', fatherId: 'ana' },          // no dates
    gk: { id: 'gk', given: 'Barnbarn', fatherId: 'son', birthDate: '1930' },
    wife: { id: 'wife', given: 'Hustru', spouseIds: ['old'] },  // husband born 1880
    old: { id: 'old', given: 'Make', birthDate: '1880', spouseIds: ['wife'] },
    kid: { id: 'kid', given: 'Ung', birthDate: '1990' },
    lone: { id: 'lone', given: 'Ensam' },
  };
  it('estimates from partners too', () => {
    expect(core.livingInfo(persons.wife, persons, 2026)).toEqual({ living: false, year: 1880, estimated: true });
    expect(core.livingInfo(persons.kid, persons, 2026)).toEqual({ living: true, year: 1990, estimated: false });
    expect(core.livingInfo(persons.lone, persons, 2026)).toEqual({ living: true, year: null, estimated: false });
  });
  it('suggests undated people with old descendants', () => {
    expect(core.likelyDeceased(persons.ana, persons, 2026)).toBe(true);
    expect(core.isLiving(persons.son, persons, 2026)).toBe(false); // already estimated from his child
    expect(core.likelyDeceased(persons.lone, persons, 2026)).toBe(false);
    expect(core.likelyDeceased(persons.kid, persons, 2026)).toBe(false);
  });
});

describe('former names in GEDCOM', () => {
  it('reads a second NAME as a former name of the right kind', () => {
    const ged = `0 HEAD\n1 CHAR UTF-8\n0 @I1@ INDI\n1 NAME Lena /Rosengren/\n1 NAME Lena /Sjöberg/\n2 TYPE birth\n1 SEX F\n0 @I2@ INDI\n1 NAME Elisabeth /Ek/\n1 NAME Lisbeth /Ek/\n2 TYPE aka\n0 TRLR\n`;
    const r = core.parseGedcom(ged);
    const ps = Object.values(r.persons);
    expect(ps.find((p) => p.surname === 'Rosengren').formerNames).toEqual([{ given: '', surname: 'Sjöberg', type: 'birth' }]);
    expect(ps.find((p) => p.given === 'Elisabeth').formerNames).toEqual([{ given: 'Lisbeth', surname: '', type: 'aka' }]);
  });
});

describe('share links with a person', () => {
  const { buildShareLink, parseShareLink } = core;
  const base = 'https://släktsagan.se/';
  const id = '0f8fad5b-d9cb-469f-a165-70867728950e';
  const R = 'r'.repeat(20) + '_-' + 'R'.repeat(21), E = 'e'.repeat(43), K = 'k'.repeat(43);
  const split = (url) => { const u = new URL(url); return [u.search, u.hash]; };
  /** The parser in app versions from before person links, copied verbatim from main.js. */
  const OLD_RE = /^#(dela|visa)-([0-9a-f-]{36})\.([A-Za-z0-9_-]{40,})(?:\.([A-Za-z0-9_-]{40,}))?$/;
  const oldParse = (hash) => { const m = hash.match(OLD_RE); return m ? { id: m[2], r: m[3], e: m[4] || '', kind: m[1] === 'visa' ? 'read' : 'edit' } : null; };
  const formats = [
    ['old single key', { kind: 'edit', id, r: K }, `#dela-${id}.${K}`],
    ['edit link', { kind: 'edit', id, r: R, e: E }, `#dela-${id}.${R}.${E}`],
    ['read link', { kind: 'read', id, r: R }, `#visa-${id}.${R}`],
  ];

  for (const [name, l, hash] of formats) {
    it(`${name}: without a person the link is exactly what it was`, () => {
      expect(buildShareLink(base, l)).toBe(base + hash);
      expect(parseShareLink('', hash)).toEqual({ kind: l.kind, id, r: l.r, e: l.e || '', person: '' });
    });
    it(`${name}: with a person, the fragment and its keys are unchanged`, () => {
      const url = buildShareLink(base, { ...l, person: 'p_w6hu29nhikx' });
      expect(url).toBe(`${base}?p=p_w6hu29nhikx${hash}`);
      const [s, h] = split(url);
      expect(parseShareLink(s, h)).toEqual({ kind: l.kind, id, r: l.r, e: l.e || '', person: 'p_w6hu29nhikx' });
    });
    it(`${name}: an older app version opens the same tree and never sees the person`, () => {
      const [, h] = split(buildShareLink(base, { ...l, person: 'p_w6hu29nhikx' }));
      expect(oldParse(h)).toEqual(oldParse(hash));
      expect(oldParse(h)).toEqual({ id, r: l.r, e: l.e || '', kind: l.kind });
    });
  }

  it('a malformed person part is dropped and the link still opens', () => {
    const hash = `#visa-${id}.${R}`;
    for (const s of ['?p=', '?p=a%20b', '?p=' + 'x'.repeat(81), '?p=<script>', '?p=a.b', '?q=p_1', '?p=%E0%A4%A']) {
      expect(parseShareLink(s, hash)).toEqual({ kind: 'read', id, r: R, e: '', person: '' });
    }
    expect(parseShareLink('?x=1&p=p_ok', hash).person).toBe('p_ok');
    expect(buildShareLink(base, { kind: 'read', id, r: R, person: 'bad id' })).toBe(base + hash);
  });

  it('a person part never makes a broken fragment parse', () => {
    expect(parseShareLink('?p=p_1', `#visa-${id}.short`)).toBeNull();
    expect(parseShareLink('?p=p_1', '#start')).toBeNull();
    expect(parseShareLink('?p=p_1', `#visa-${id}.${R}?p=p_1`)).toBeNull();
  });
});

/* Certainty: how sure the researcher is about a person as a whole. Synthetic people only. */
describe('person certainty', () => {
  const { certaintyOf, mergedCertainty, certaintyFromText, certaintyFromNote, gedcomCertainty, parseGedcom, redactLiving, splitForReaders, diffNews, hashArchive, CERTAINTY_SV } = core;
  const ged = (indis) => ['0 HEAD', '1 CHAR UTF-8', ...indis.flatMap((lines, i) => [`0 @I${i + 1}@ INDI`, `1 NAME Fictional${i + 1} /Example/`, ...lines]), '0 TRLR'].join('\n');
  const people = (text) => Object.values(parseGedcom(text, { now: '2026-01-01T00:00:00Z' }).persons);

  it('reads a missing or unknown value as attested, and only the two known values as uncertain', () => {
    expect(certaintyOf({})).toBe('');
    expect(certaintyOf(null)).toBe('');
    expect(certaintyOf({ certainty: 'probable' })).toBe('probable');
    expect(certaintyOf({ certainty: 'unverified' })).toBe('unverified');
    expect(certaintyOf({ certainty: 'disputed' })).toBe('');
    expect(certaintyOf({ certainty: 'Unverified' })).toBe('');
    expect(CERTAINTY_SV).toEqual({ '': 'Belagd', probable: 'Trolig', unverified: 'Overifierad' });
  });

  it('writes GEDCOM _CERT only for probable and unverified people', () => {
    expect(gedcomCertainty({})).toEqual([]);
    expect(gedcomCertainty({ certainty: 'probable' })).toEqual(['1 _CERT probable']);
    expect(gedcomCertainty({ certainty: 'unverified' })).toEqual(['1 _CERT unverified']);
    expect(gedcomCertainty({ certainty: 'disputed' })).toEqual([]);
  });

  it('round-trips the three states through GEDCOM', () => {
    const src = [{}, { certainty: 'probable' }, { certainty: 'unverified' }];
    const back = people(ged(src.map((p) => gedcomCertainty(p))));
    expect(back.map((p) => p.certainty)).toEqual([undefined, 'probable', 'unverified']);
    expect(back.every((p) => !p.notes)).toBe(true);
  });

  it('reads a note that starts with OVERIFIERAD, OVERIFIERAT, TROLIG or TROLIGT, and leaves the note as it is', () => {
    const r = parseGedcom(ged([
      ['1 NOTE OVERIFIERAD – från ett träd på nätet'],
      ['1 NOTE overifierat, kolla husförhören'],
      ['1 NOTE Trolig: samma gård och årtal'],
      ['1 NOTE   TROLIG'],
      ['1 NOTE Troligt samma person som i Hanebo'],
      ['1 NOTE Troligen född på gården'],
      ['1 NOTE Uppgiften är OVERIFIERAD'],
      ['1 NOTE Ok', '1 NOTE TROLIG enligt mantalslängd', '1 NOTE OVERIFIERAD också'],
      ['1 BIRT', '2 NOTE OVERIFIERAD datum'],
    ]));
    const ps = Object.values(r.persons);
    expect(ps.map((p) => p.certainty)).toEqual(['unverified', 'unverified', 'probable', 'probable', 'probable', undefined, undefined, 'unverified', undefined]);
    expect(ps[0].notes).toBe('OVERIFIERAD – från ett träd på nätet');
    expect(ps[7].notes).toBe('Ok\n\nTROLIG enligt mantalslängd\n\nOVERIFIERAD också');
    expect(r.stats.probable).toBe(3);
    expect(r.stats.unverified).toBe(3);
  });

  it('lets _CERT win over a note, and reads an unknown _CERT value as unverified with a warning', () => {
    const ps = people(ged([['1 _CERT probable', '1 NOTE OVERIFIERAD'], ['1 _CERT maybe', '1 NOTE TROLIG']]));
    expect(ps[0].certainty).toBe('probable');
    expect(ps[1].certainty).toBe('unverified'); // never attested just because the word is new
    const r = parseGedcom(ged([['1 _CERT maybe'], ['1 _CERT maybe']]));
    expect(r.warnings.join(' ')).toContain('Okänd säkerhet (maybe) lästes in som overifierad');
    expect(r.warnings.join(' ')).not.toContain('_CERT (');
    expect(r.stats.unverified).toBe(2);
    expect(certaintyFromNote('OVERIFIERADE')).toBe('');
  });

  it('reads the Swedish words from a spreadsheet', () => {
    expect(certaintyFromText('Belagd')).toBe('');
    expect(certaintyFromText('')).toBe('');
    expect(certaintyFromText(' trolig ')).toBe('probable');
    expect(certaintyFromText('OVERIFIERAD')).toBe('unverified');
    expect(certaintyFromText('unverified')).toBe('unverified');
    expect(certaintyFromText('kanske')).toBeNull();
    expect(certaintyFromText('Troligt.')).toBe('probable');
    expect(certaintyFromText('Sannolikt')).toBe('probable');
    expect(certaintyFromText('Säker')).toBe('');
    expect(certaintyFromText('Bekräftad')).toBe('');
    expect(certaintyFromText('Osäker')).toBe('unverified');
    expect(certaintyFromText('?')).toBe('unverified');
  });

  it('keeps the surer record when two are merged', () => {
    const A = {}, T = { certainty: 'probable' }, O = { certainty: 'unverified' }, X = { certainty: 'disputed' };
    expect(mergedCertainty(O, A)).toBe('');           // one attested: the result is attested
    expect(mergedCertainty(A, O)).toBe('');
    expect(mergedCertainty(O, T)).toBe('probable');   // both uncertain: probable before unverified
    expect(mergedCertainty(T, O)).toBe('probable');
    expect(mergedCertainty(O, O)).toBe('unverified');
    expect(mergedCertainty(X, O)).toBe('disputed');   // an unknown value reads as attested and stays
    expect(mergedCertainty(O, X)).toBe('');
  });

  it('never shows a living person\'s certainty to a reader, but keeps it for editors', () => {
    const data = { persons: {
      alive: { kind: 'person', id: 'alive', given: 'Fictional', birthDate: '1990', certainty: 'unverified' },
      dead: { kind: 'person', id: 'dead', given: 'Fictional', birthDate: '1820', deathDate: '1890', certainty: 'probable' },
    } };
    expect(redactLiving(data.persons.alive).certainty).toBeUndefined();
    const { pub, priv } = splitForReaders(data, 2026);
    expect('certainty' in pub.persons.alive).toBe(false);
    expect(pub.persons.dead.certainty).toBe('probable');
    expect(priv.persons.alive.certainty).toBe('unverified');
  });

  it('names a changed certainty in what is new', () => {
    const before = { persons: { a: { kind: 'person', id: 'a', given: 'Fictional' } } };
    const after = { persons: { a: { kind: 'person', id: 'a', given: 'Fictional', certainty: 'unverified' } } };
    expect(diffNews(hashArchive(before), before, after, 'me').changed.a).toEqual(['säkerhet']);
  });
});
