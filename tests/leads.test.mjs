import { afterAll, beforeAll, describe, it, expect, vi } from 'vitest';
import core from '../src/core.js';
import { LEAD_SOURCES, LEAD_TEXT } from '../src/app/leads-data.js';

const { LEAD_QUESTIONS, LEAD_FILL, placeAreas, sourceLink, firstQuestion, leadsFor } = core;
const nowYear = 2026;
const places = { sthlm: { name: 'Maria Magdalena, Stockholm' }, malmo: { name: 'Malmö Sankt Petri' }, gbg: { name: 'Göteborg (O)' }, by: { name: 'Påhittade socken' } };

/** Fictional people only. */
const anna = (x = {}) => ({ id: 'anna', given: 'Anna', surname: 'Påhittad', sex: 'K', birthDate: '1870-03-04', birthPlace: 'by', deathDate: '1940', ...x });
const run = (p, q = '', { persons = {}, logs = [], sources = LEAD_SOURCES } = {}) => leadsFor(p, q, sources, { persons: { [p.id]: p, ...persons }, places, nowYear, logs });
const ids = (rows) => rows.map((r) => r.source.id);
const all = (l) => [...l.top, ...l.more];

describe('leads: the catalogue', () => {
  it('has complete entries with https addresses, and only the census is filled in', () => {
    expect(new Set(LEAD_SOURCES.map((s) => s.id)).size).toBe(LEAD_SOURCES.length);
    for (const s of LEAD_SOURCES) {
      expect(s.url, s.id).toMatch(/^https:\/\/[^\s?#]+$/);
      expect(s.name && s.keeper && s.what && Object.keys(s.answers).length, s.id).toBeTruthy();
      expect(s.checked, s.id).toMatch(/^\d{4}-\d\d-\d\d$/);
      expect(['form', 'index'], s.id).toContain(s.how);
      expect(s.years || s.from, s.id).toBeTruthy();
      for (const [q, [part, rank]] of Object.entries(s.answers)) { expect(LEAD_QUESTIONS).toContain(q); expect(['birth', 'childhood', 'adult', 'parent', 'death', 'life']).toContain(part); expect(rank).toBeGreaterThan(0); }
      if (s.fill) { expect(s.how, s.id).toBe('form'); for (const what of Object.values(s.fill)) expect(Object.keys(LEAD_FILL)).toContain(what); }
    }
    expect(LEAD_SOURCES.filter((s) => s.fill).map((s) => s.id)).toEqual(['ra-folkrakning']);
    expect(Object.keys(LEAD_TEXT.questions)).toEqual(LEAD_QUESTIONS);
  });
});

describe('leads: living people', () => {
  const living = {
    'born less than 105 years ago': anna({ birthDate: '1985', deathDate: '' }),
    'born 104 years ago': anna({ birthDate: '1922', deathDate: '' }),
    'no year at all': anna({ birthDate: '', deathDate: '' }),
    'only "efter 1870"': anna({ birthDate: 'efter 1870', deathDate: '' }),
    'baptised lately': anna({ birthDate: '', deathDate: '', events: [{ id: 'e', type: 'Dop', date: '1990' }] }),
    'year guessed from a parent': anna({ birthDate: '', deathDate: '', fatherId: 'far' }),
    'said to be living in a reader’s copy': anna({ living: true }),
  };
  const persons = { far: { id: 'far', given: 'Nils', surname: 'Påhittad', birthDate: '1950' } };
  // Without a context it goes by the clock, and the ages here are as of nowYear.
  beforeAll(() => { vi.useFakeTimers({ toFake: ['Date'], now: new Date(nowYear, 5, 1) }); }); afterAll(() => { vi.useRealTimers(); });
  it.each(Object.entries(living))('gives no address from any source: %s', (_, p) => {
    for (const s of LEAD_SOURCES) {
      expect(sourceLink(s, p, { persons, nowYear }), s.id).toBe('');
      expect(sourceLink(s, p), s.id + ', without context').toBe('');
    }
    for (const q of LEAD_QUESTIONS) { const l = run(p, q, { persons }); expect(l.status).not.toBe('ok'); expect(all(l)).toEqual([]); }
  });
  it('gives an address from every source for somebody who has died', () => {
    for (const s of LEAD_SOURCES) expect(sourceLink(s, anna(), { nowYear }), s.id).toMatch(/^https:/);
  });
  it('tells a missing year from a living person, and nobody from somebody', () => {
    expect(run(living['no year at all']).status).toBe('noyear');
    expect(run(living['only "efter 1870"']).status).toBe('noyear');
    expect(run(living['born 104 years ago']).status).toBe('living');
    expect(run(living['said to be living in a reader’s copy']).status).toBe('living');
    expect(sourceLink(LEAD_SOURCES[0], null)).toBe('');
  });
  it('never makes an address that is not https', () => {
    expect(sourceLink({ url: 'javascript:alert(1)' }, anna(), { nowYear })).toBe('');
  });
});

describe('leads: the filled-in search', () => {
  const census = LEAD_SOURCES.find((s) => s.id === 'ra-folkrakning');
  const link = (p) => new URL(sourceLink(census, p, { nowYear }));
  it('encodes å, ä, ö and spaces', () => {
    const p = anna({ given: 'Åsa Märta', surname: 'Öman af Ek' }), u = link(p);
    expect(u.href).toBe('https://sok.riksarkivet.se/folkrakningar/?Fornamn=%C3%85sa&Efternamn=%C3%96man+af+Ek&DatumFran=1869&DatumTill=1871&Kon=K');
    expect(u.searchParams.get('Efternamn')).toBe('Öman af Ek');
  });
  it('leaves out what is not known, and never fills in the boxes for each census', () => {
    expect([...link(anna({ surname: '', sex: '', birthDate: '' })).searchParams.keys()]).toEqual(['Fornamn']);
    expect([...link(anna({ birthDate: 'före 1870' })).searchParams.keys()]).toEqual(['Fornamn', 'Efternamn', 'Kon']);
    expect(link(anna({ birthDate: 'ca 1870' })).search).toContain('DatumFran=1864&DatumTill=1876');
    expect(link(anna()).search).not.toContain('Folk1');
  });
  it('uses the birth name, and is a plain link when the name is unknown', () => {
    expect(link(anna({ surname: 'Gift', formerNames: [{ type: 'birth', surname: 'Född' }] })).searchParams.get('Efternamn')).toBe('Född');
    expect(link(anna({ given: 'N.N.' })).href).toBe(census.url);
  });
});

describe('leads: the first question', () => {
  const persons = { far: { id: 'far' }, mor: { id: 'mor' }, make: { id: 'make' } };
  const first = (x) => { const p = anna(x); return firstQuestion(p, { persons: { ...persons, anna: p }, nowYear }); };
  const kin = { fatherId: 'far', motherId: 'mor' };
  it('goes through parents, birth and death, then partner and children', () => {
    expect(first({})).toBe('parents');
    expect(first({ fatherId: 'far' })).toBe('parents');
    expect(first({ ...kin, motherId: 'borttagen' })).toBe('parents');
    expect(first({ ...kin, birthDate: '' })).toBe('birth');
    expect(first({ ...kin, birthPlace: '' })).toBe('birth');
    expect(first({ ...kin, deathDate: '' })).toBe('death');
    expect(first({ ...kin, deathDate: '', deceased: true })).toBe('death');
    expect(first(kin)).toBe('marriage');
    expect(first({ ...kin, spouseIds: ['make'] })).toBe('children');
  });
});

describe('leads: places', () => {
  it('reads counties, landscapes and large towns', () => {
    expect([...placeAreas('Maria Magdalena, Stockholm')]).toContain('stad:Stockholm');
    expect([...placeAreas('Nicolai, Stockholms stad')]).toContain('stad:Stockholm');
    expect([...placeAreas('Nicolai (A)')]).toContain('stad:Stockholm');
    expect([...placeAreas('Röke (L)')]).toEqual(['län:Kristianstads']);
    expect([...placeAreas('Påhittade, Skåne')]).toEqual(['landskap:Skåne']);
  });
  it('does not take a county, a parish or a place abroad for the town', () => {
    expect([...placeAreas('Solna, Stockholms län')]).toEqual(['län:Stockholms']);
    expect([...placeAreas('Askersund, Örebro län')]).toEqual(['län:Örebro']);
    for (const t of ['Stockholms-Näs', 'Stockholm, Wisconsin, USA', 'Påhittade socken', '', null]) expect([...placeAreas(t)], String(t)).toEqual([]);
  });
});

describe('leads: choosing sources', () => {
  it('puts the best three first and never more', () => {
    expect(ids(run(anna(), 'parents').top)).toEqual(['ra-folkrakning', 'ra-kyrkbocker', 'ra-scb']);
    expect(ids(run(anna(), 'death').top)).toEqual(['svenskagravar', 'gravar', 'ra-kyrkbocker'].slice(0, 2).concat('ra-scb')); // 1940: the scanned church books have ended
    for (const birthDate of ['1500', '1650', '1750', '1850', '1870', '1910']) for (const birthPlace of ['', 'by', 'sthlm', 'malmo', 'gbg']) for (const q of LEAD_QUESTIONS)
      expect(run(anna({ birthDate, birthPlace, deathDate: '', deceased: true }), q).top.length).toBeLessThanOrEqual(3);
  });
  it('follows the years of the question, not only of the person', () => {
    const old = anna({ birthDate: '1750', deathDate: '1800' });
    expect(ids(all(run(old, 'parents')))).not.toContain('ra-folkrakning');
    expect(ids(run(old, 'parents').top)[0]).toBe('ra-kyrkbocker');
    // Born before the census but alive in it: it has the birth parish, though not the parents.
    const p = anna({ birthDate: '1820', deathDate: '1890' });
    expect(ids(all(run(p, 'birth')))).toContain('ra-folkrakning');
    expect(ids(all(run(p, 'parents')))).not.toContain('ra-folkrakning');
  });
  it('shows a town’s own sources only for that town', () => {
    const local = ['rotemansarkivet', 'hittagraven', 'malmo-stadsarkiv', 'regionarkivet-goteborg'];
    const seen = (birthPlace) => local.filter((id) => LEAD_QUESTIONS.some((q) => ids(all(run(anna({ birthPlace, birthDate: '1870' }), q))).includes(id)));
    expect(seen('by')).toEqual([]); expect(seen('')).toEqual([]);
    expect(seen('sthlm')).toEqual(['rotemansarkivet', 'hittagraven']);
    expect(seen('malmo')).toEqual(['malmo-stadsarkiv']);
    expect(seen('gbg')).toEqual(['regionarkivet-goteborg']);
    expect(ids(run(anna({ birthPlace: 'sthlm', birthDate: '1880' }), 'parents').top)).toContain('rotemansarkivet');
  });
  it('has the soldiers for men only', () => {
    const p = { birthDate: '1820', deathDate: '1880' };
    expect(ids(all(run(anna(p), 'death')))).not.toContain('soldatregistret');
    expect(ids(all(run(anna({ ...p, sex: 'M' }), 'death')))).toContain('soldatregistret');
  });
  it('puts free before paid, for every question', () => {
    for (const q of LEAD_QUESTIONS) { const paid = all(run(anna(), q)).map((r) => !!r.source.paid); expect(paid).toEqual([...paid].sort()); expect(paid).toContain(true); }
  });
  it('says so when no source covers the time, and leaves asking others', () => {
    const l = run(anna({ birthDate: '1450', deathDate: '1500' }), 'parents');
    expect(l.none).toBe(true); expect(ids(all(l))).toEqual(['anbytarforum']);
    expect(run(anna(), 'parents').none).toBe(false);
  });
  it('still helps when somebody has died but no year is known', () => {
    const l = run(anna({ birthDate: '', deathDate: '', deceased: true }), 'parents');
    expect(l.status).toBe('ok'); expect(l.top.length).toBe(3);
  });
  it('moves a source down once it has been searched for the same question', () => {
    const log = { kind: 'log', id: 'l', personId: 'anna', lead: 'ra-folkrakning', question: 'parents', result: 'notfound', date: '2026-12-30' };
    const l = run(anna(), 'parents', { logs: [log] }), order = ids(all(l)), row = all(l).find((r) => r.source.id === 'ra-folkrakning');
    expect(ids(l.top)).toEqual(['ra-kyrkbocker', 'ra-scb', 'anbytarforum']);
    expect(row.searched).toEqual(log);
    expect(order.indexOf('ra-folkrakning')).toBeLessThan(order.indexOf('arkivdigital')); // still before the paid ones
    expect(ids(run(anna(), 'marriage', { logs: [log] }).top)[0]).toBe('ra-folkrakning');
    expect(ids(run(anna(), 'parents', { logs: [{ ...log, personId: 'annan' }, { ...log, result: 'todo' }] }).top)[0]).toBe('ra-folkrakning');
  });
  it('takes a new source as one more entry', () => {
    const mine = { id: 'ny', name: 'Ny', url: 'https://example.org/', from: 1800, to: 1900, area: { type: 'landskap', name: 'Skåne' }, answers: { parents: ['childhood', 1] } };
    expect(ids(run(anna({ birthPlace: 'malmo' }), 'parents', { sources: [...LEAD_SOURCES, mine] }).top)[0]).toBe('ny');
  });
});
