import { readFileSync, readdirSync } from 'node:fs';
import { beforeAll, describe, it, expect, vi } from 'vitest';
import core from '../src/core.js';

/* The built-in example (demoData in src/app/demo.js) as data. The module belongs to the app, so it is loaded with
   just enough of a browser around it for the imports to run. */
const idle = (has = {}) => new Proxy(function () {}, { get: (t, k) => has[k] || (k === Symbol.toPrimitive ? () => '' : idle()), set: () => true, apply: () => idle() });
let data, person;
beforeAll(async () => {
  vi.stubGlobal('window', idle({ KinCore: core }));
  vi.stubGlobal('KinCore', core);
  vi.stubGlobal('document', idle());
  vi.stubGlobal('location', { hash: '' });
  vi.stubGlobal('localStorage', { getItem: () => null, setItem() {} });
  data = (await import('../src/app/demo.js')).demoData();
  person = Object.fromEntries(data.persons.map((p) => [p.id, p]));
});

describe('the example: places', () => {
  it('has nothing after the fire of 7 May 1697 at Tre Kronor', () => {
    const at = data.persons.flatMap((p) => [[p.birthDate, p.birthPlace], [p.deathDate, p.deathPlace], ...p.events.map((e) => [e.date, e.placeId])]);
    expect(at.filter(([date, place]) => place === 'pl_sthlm' && date > '1697-05-07')).toEqual([]);
    expect(at.filter(([date, place]) => place === 'pl_stockholm' && date <= '1697-05-07')).toEqual([]);
    const [castle, city] = ['pl_sthlm', 'pl_stockholm'].map((id) => data.places.find((p) => p.id === id));
    expect(city).toEqual({ ...castle, id: 'pl_stockholm', name: 'Stockholm' });
  });
  it('refers only to places that exist', () => {
    const known = new Set(data.places.map((p) => p.id));
    const used = data.persons.flatMap((p) => [p.birthPlace, p.deathPlace, ...p.events.map((e) => e.placeId)]).filter(Boolean);
    expect(used.filter((id) => !known.has(id))).toEqual([]);
  });
});

describe('the example: years', () => {
  it("says that the birth years of Gustav Vasa's parents are approximate", () => {
    expect([person.p_erik_joh.birthDate, person.p_cecilia_m.birthDate]).toEqual(['ca 1470', 'ca 1476']);
  });
  it('gives 25 regents their reign, with the years of their occupation', () => {
    const regents = data.persons.filter((p) => p.reign);
    expect(regents).toHaveLength(25);
    expect(regents.filter((p) => /av Sverige/.test(p.occupation))).toHaveLength(23);
    for (const p of regents) expect(p.occupation).toContain(p.reign.to ? `${p.reign.from}–${p.reign.to}` : `sedan ${p.reign.from}`);
    expect(regents.filter((p) => !p.reign.to).map((p) => p.id)).toEqual(['p_carl16']);
    expect(person.p_sigismund.reign).toEqual({ from: 1592, to: 1599 });
  });
});

describe('the example: portraits', () => {
  const DIR = 'examples/portraits/', listed = JSON.parse(readFileSync(DIR + 'portraits.json', 'utf8'));
  it('has a file and a person for every entry, and an entry for every file', () => {
    expect(Object.keys(listed)).toHaveLength(22);
    expect(Object.keys(listed).filter((id) => !person[id])).toEqual([]);
    expect(Object.values(listed).map((e) => e.file).sort()).toEqual(readdirSync(DIR).filter((f) => /\.jpe?g$/i.test(f)).sort());
    for (const [id, e] of Object.entries(listed)) expect(e.file).toBe(id + '.jpg');
  });
  it('keeps the files light, and says where they come from and that they are free', () => {
    for (const e of Object.values(listed)) {
      expect(readFileSync(DIR + e.file).length, e.file).toBeLessThanOrEqual(30_000);
      expect(e.source.startsWith('https://commons.wikimedia.org/wiki/File:'), e.source).toBe(true);
      expect(e.caption.endsWith('Public domain.'), e.caption).toBe(true);
    }
  });
  it('gives the people in the list their portrait as profile picture, with its caption, and nobody else', () => {
    const media = Object.fromEntries(data.persons.filter((p) => p.media.length).map((p) => [p.id, p.media]));
    expect(media).toEqual(Object.fromEntries(Object.entries(listed).map(([id, e]) => [id, [{ url: DIR + e.file, contentType: 'image/jpeg', name: e.file, caption: e.caption, profile: true }]])));
  });
  it('has no picture of anyone alive', () => {
    const alive = data.persons.filter((p) => p.living || !p.deathDate).map((p) => p.id);
    expect(alive.sort()).toEqual(['p_carl16', 'p_silvia', 'p_victoria_kp']);
    for (const id of alive) { expect(listed[id]).toBeUndefined(); expect(person[id].media).toEqual([]); }
  });
});
