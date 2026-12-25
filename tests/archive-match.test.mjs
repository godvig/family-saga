import { describe, it, expect } from 'vitest';
import core from '../src/core.js';

const { foldName, isPatronymic, patronymMatches, parseRegisterName, candidateScore, archiveQueriesFor, runArchiveQuery, ARCHIVE_SCORE } = core;

/* A made-up family. Olof Ekelöv (1855–1930) and Erika Strand (1860–1940) had Elin (1887) and Karl (1890);
 * Olof's father is Nils Ekelöv. Places are ids, as in the app. */
const places = { pl_sa: 'Sälgsjö', pl_tm: 'Tallmora' };
const placeName = (id) => places[id] || '';
const people = [
  { id: 'nils', given: 'Nils', surname: 'Ekelöv', sex: 'M', birthDate: '1820-04-04', deathDate: '1890-02-02' },
  { id: 'olof', given: 'Olof', surname: 'Ekelöv', sex: 'M', birthDate: '1855-03-01', deathDate: '1930-01-01', birthPlace: 'pl_tm', fatherId: 'nils', spouseIds: ['erika'],
    events: [{ type: 'Vigsel', date: '1884-02-28', withId: 'erika', placeId: 'pl_tm' }] },
  { id: 'erika', given: 'Erika', surname: 'Strand', sex: 'K', birthDate: '1860-06-06', deathDate: '1940-09-09', spouseIds: ['olof'],
    events: [{ type: 'Vigsel', date: '1884-02-28', withId: 'olof', placeId: 'pl_tm' }] },
  { id: 'elin', given: 'Elin', surname: 'Ekelöv', sex: 'K', birthDate: '1887-05-02', deathDate: '1960-08-01', birthPlace: 'pl_sa', fatherId: 'olof', motherId: 'erika' },
  { id: 'karl', given: 'Karl', surname: 'Ekelöv', sex: 'M', birthDate: '1890-09-09', deathDate: '1950-01-01', fatherId: 'olof', motherId: 'erika' },
  { id: 'maja', given: 'Maja', surname: 'Ekelöv', sex: 'K', birthDate: '1990-01-01', fatherId: 'karl' },
];
const persons = Object.fromEntries(people.map((p) => [p.id, p]));
const ctx = (role, extra = {}) => ({ persons, placeName, role, nowYear: 2026, ...extra });
const score = (id, cand, role) => candidateScore(persons[id], cand, ctx(role));
const codes = (r) => r.reasons.map((x) => x.code);

const birth = (child, date, father, mother, parish) => ({ source: 'riksarkivet', kind: 'birth', id: 'x', url: '', date, parish, child, father, mother });
const wedding = (groom, bride, date, parish) => ({ source: 'riksarkivet', kind: 'marriage', id: 'y', url: '', date, parish, groom, bride });

describe('register names', () => {
  it('reads "Surname, Given" with a patronymic before the family name', () => {
    expect(parseRegisterName('Olsson Lindmark, Olof')).toMatchObject({ given: ['Olof'], patronym: 'Olsson', family: 'Lindmark' });
    expect(parseRegisterName('Olofss Lindmark, Olof')).toMatchObject({ patronym: 'Olofss', family: 'Lindmark' });
    expect(parseRegisterName('Strand, Erika Maria')).toMatchObject({ given: ['Erika', 'Maria'], patronym: '', family: 'Strand' });
  });
  it('keeps a lone patronymic as the family name', () => {
    expect(parseRegisterName('Andersson, Anna')).toMatchObject({ given: ['Anna'], patronym: '', family: 'Andersson' });
  });
  it('reads a name without a comma as "Given Surname", and copes with nothing', () => {
    expect(parseRegisterName('Olof Ekelöv')).toMatchObject({ given: ['Olof'], family: 'Ekelöv' });
    expect(parseRegisterName('Olof')).toMatchObject({ given: ['Olof'], family: '' });
    expect(parseRegisterName('')).toMatchObject({ given: [], family: '' });
    expect(parseRegisterName(undefined).raw).toBe('');
  });
});

describe('name folding', () => {
  it('merges spellings of the same given name', () => {
    for (const set of [['Pehr', 'Per', 'Pär'], ['Carl', 'Karl'], ['Christina', 'Kristina'], ['Elisabeth', 'Elisabet'], ['Britta', 'Brita'], ['Gustaf', 'Gustav'], ['Eric', 'Erik', 'Erick'], ['Olof', 'Olov', 'Ola', 'Oluf', 'Olav'], ['Per', 'Pehr', 'Pähr', 'Påhr', 'Peer']])
      expect(new Set(set.map(foldName)).size, set.join('/')).toBe(1);
  });
  it('keeps different names apart', () => {
    expect(foldName('Per')).not.toBe(foldName('Pål'));
    expect(foldName('Anna')).not.toBe(foldName('Hanna'));
  });
  it('recognises patronymics and their abbreviations', () => {
    for (const s of ['Olofsson', 'Olsson', 'Olofss', 'Persdotter', 'Nilsdtr', 'Hansen']) expect(isPatronymic(s), s).toBe(true);
    for (const s of ['Ekelöv', 'Strand', 'Lindmark']) expect(isPatronymic(s), s).toBe(false);
  });
  it('matches a patronymic to the father\'s given name, whichever way it is written', () => {
    for (const [pat, father] of [['Olofsson', 'Olof'], ['Olsson', 'Olof'], ['Olofss', 'Olof'], ['Olsson', 'Ola'], ['Olofsson', 'Ola'], ['Persson', 'Pehr'], ['Andersson', 'Anders'], ['Karlsson', 'Carl'], ['Gustafsson', 'Gustav'], ['Nilsdotter', 'Nils'], ['Jonsson', 'Jonas']])
      expect(patronymMatches(pat, father), `${pat} / ${father}`).toBe(true);
    for (const [pat, father] of [['Nilsson', 'Olof'], ['Jonsson', 'Johan'], ['Andersson', 'Per'], ['Ekelöv', 'Olof']])
      expect(patronymMatches(pat, father), `${pat} / ${father}`).toBe(false);
  });
});

describe('a person\'s own birth', () => {
  const right = birth('Elin', '1887-05-02', 'Olofsson Ekelöv, Olof', 'Strand, Erika', 'Sälgsjö');
  const grandmother = birth('Elin', '1858-03-10', 'Nilsson Hagelin, Nils', 'Ek, Kajsa', 'Tallmora');
  const sister = birth('Karin', '1889-01-01', 'Olofsson Ekelöv, Olof', 'Strand, Erika', 'Sälgsjö');
  const earlierSameName = birth('Elin', '1884-07-07', 'Olofsson Ekelöv, Olof', 'Strand, Erika', 'Sälgsjö');

  it('puts the right record on top and says why', () => {
    const r = score('elin', right, 'birth');
    expect(r.score).toBe(100); expect(r.level).toBe('strong');
    expect(r.reasons.map((x) => x.text)).toEqual(expect.arrayContaining(['samma födelsedatum', 'samma församling (Sälgsjö)', 'faderns namn stämmer (Olofsson Ekelöv, Olof)', 'moderns namn stämmer (Strand, Erika)']));
  });
  it('ranks the right record above every near miss', () => {
    const ranked = [right, earlierSameName, sister, grandmother].map((c) => ({ c, r: score('elin', c, 'birth') })).sort((a, b) => b.r.score - a.r.score);
    expect(ranked[0].c).toBe(right);
    expect(ranked[1].c).toBe(earlierSameName);
  });
  it('gives a namesake in the wrong generation a low score, with the generation named', () => {
    const r = score('elin', grandmother, 'birth');
    expect(r.score).toBeLessThan(ARCHIVE_SCORE.weak); expect(r.level).toBe('weak');
    expect(codes(r)).toEqual(expect.arrayContaining(['date-far', 'generation', 'parent-differs']));
  });
  it('does not accept a sibling with the right parents', () => {
    const r = score('elin', sister, 'birth');
    expect(r.score).toBeLessThan(ARCHIVE_SCORE.weak); expect(codes(r)).toContain('name-differs');
  });
  it('puts a right name and parents but another year in the middle', () => {
    const r = score('elin', earlierSameName, 'birth');
    expect(r.level).toBe('maybe'); expect(codes(r)).toContain('date-far');
  });
  it('accepts another spelling of the name, with a lower weight', () => {
    const per = { id: 'per', given: 'Per', surname: 'Ekelöv', sex: 'M', birthDate: '1801-01-01' };
    const a = candidateScore(per, birth('Pehr', '1801-01-01'), { persons: { per }, role: 'birth' });
    const b = candidateScore(per, birth('Per', '1801-01-01'), { persons: { per }, role: 'birth' });
    expect(a.reasons[0].text).toContain('annan stavning'); expect(a.score).toBeLessThan(b.score);
  });
  it('uses the surname as a patronymic when the tree has no father', () => {
    const anders = { id: 'a', given: 'Anders', surname: 'Olofsson', sex: 'M', birthDate: '1820' };
    const fits = candidateScore(anders, birth('Anders', '1820-03-03', 'Larsson, Olof'), { persons: { a: anders }, role: 'birth' });
    const clashes = candidateScore(anders, birth('Anders', '1820-03-03', 'Larsson, Nils'), { persons: { a: anders }, role: 'birth' });
    expect(codes(fits)).toContain('parent-patronym'); expect(codes(clashes)).toContain('parent-patronym-differs');
    expect(fits.score).toBeGreaterThan(clashes.score);
  });
  it('counts what the tree does not know as nothing, not as a mismatch', () => {
    const bare = { id: 'b', given: 'Elin' };
    const r = candidateScore(bare, right, { persons: { b: bare }, role: 'birth' });
    expect(r.reasons.map((x) => x.code)).toEqual(['name-given']); expect(r.score).toBe(30);
  });
  it('treats an approximate date as weaker evidence than a full one', () => {
    const approx = { ...persons.elin, birthDate: 'ca 1887' };
    const r = candidateScore(approx, right, { persons, placeName, role: 'birth' });
    expect(r.reasons.find((x) => x.code === 'date-year').points).toBe(20);
  });
});

describe('the person as a parent', () => {
  const child = birth('Elin', '1887-05-02', 'Nilsson Ekelöv, Olof', 'Strand, Erika', 'Sälgsjö');
  it('finds the child of the right couple', () => {
    const r = score('olof', child, 'child');
    expect(r.level).toBe('strong'); expect(codes(r)).toEqual(expect.arrayContaining(['name-given', 'surname', 'partner', 'age']));
  });
  it('lowers a namesake whose wife has another name', () => {
    const other = birth('Hilda', '1890-01-01', 'Nilsson Ekelöv, Olof', 'Berg, Anna', 'Vinnarp');
    expect(score('olof', other, 'child').score).toBeLessThan(score('olof', child, 'child').score);
    expect(codes(score('olof', other, 'child'))).toContain('partner-differs');
  });
  it('rejects a child born after the parent died', () => {
    const late = birth('Hilda', '1935-01-01', 'Nilsson Ekelöv, Olof', 'Strand, Erika', 'Sälgsjö');
    const r = score('olof', late, 'child'); expect(r.score).toBe(0); expect(codes(r)).toContain('after-death');
  });
  it('rejects a child born when the parent was a child, or the mother past childbearing', () => {
    expect(codes(score('olof', birth('X', '1866-01-01', 'Nilsson Ekelöv, Olof'), 'child'))).toContain('age');
    expect(score('olof', birth('X', '1866-01-01', 'Nilsson Ekelöv, Olof'), 'child').score).toBeLessThan(ARCHIVE_SCORE.weak);
    expect(score('erika', birth('X', '1915-01-01', 'Nilsson Ekelöv, Olof', 'Strand, Erika'), 'child').score).toBeLessThan(ARCHIVE_SCORE.weak);
  });
  it('looks on the mother\'s side for a woman', () => {
    const r = score('erika', child, 'child');
    expect(r.level).toBe('strong'); expect(r.reasons.find((x) => x.code === 'name-given').text).toContain('Strand, Erika');
  });
  it('tries both sides when the sex is unknown, and takes the better', () => {
    const unknown = { ...persons.olof, sex: '' };
    expect(candidateScore(unknown, child, ctx('child')).level).toBe('strong');
  });
});

describe('the person as bride or groom', () => {
  const real = wedding('Nilsson Ekelöv, Olof', 'Strand, Erika', '1884-02-28', 'Tallmora');
  const namesake = wedding('Larsson Berg, Olof', 'Holm, Anna', '1910-05-05', 'Vinnarp');
  it('finds the wedding for both spouses', () => {
    for (const id of ['olof', 'erika']) { const r = score(id, real, 'marriage'); expect(r.score, id).toBe(100); expect(r.reasons.map((x) => x.text)).toContain('samma vigseldatum'); }
  });
  it('gives a namesake with another bride and another year nothing', () => {
    const r = score('olof', namesake, 'marriage'); expect(r.score).toBe(0); expect(codes(r)).toEqual(expect.arrayContaining(['partner-differs', 'date-far']));
  });
  it('falls back on age when the tree has no wedding date', () => {
    const noWedding = { ...persons.olof, events: [] };
    const r = candidateScore(noWedding, real, ctx('marriage'));
    expect(codes(r)).toContain('age'); expect(r.level).toBe('strong');
  });
  it('rejects a wedding after the death', () => {
    const r = score('olof', wedding('Nilsson Ekelöv, Olof', 'Holm, Anna', '1935-01-01', 'Tallmora'), 'marriage');
    expect(codes(r)).toContain('after-death'); expect(r.score).toBeLessThan(ARCHIVE_SCORE.weak);
  });
  it('scores a record of the wrong kind for the role as nothing', () => {
    expect(score('olof', real, 'birth').score).toBe(0); expect(score('olof', birth('Elin', '1887'), 'marriage').score).toBe(0);
  });
});

describe('a patronymic in its short and its long form', () => {
  // The surname in the tree against the one on the record, for a man as the father of a child.
  const surnameOf = (inTree, onRecord) => {
    const p = { id: 'p', given: 'Olof', surname: inTree, sex: 'M', birthDate: '1820' };
    return codes(candidateScore(p, birth('Elin', '1850-01-01', `${onRecord}, Olof`), { persons: { p }, role: 'child' }))[1];
  };
  it('counts Olsson and Olofsson as the same, in every way they are written', () => {
    for (const a of ['Olsson', 'Olofsson', 'Olofsdotter', 'Olss', 'Olufsson', 'Olovsson', 'Ohlsson']) for (const b of ['Olsson', 'Olofsson', 'Olsdotter'])
      expect(surnameOf(a, b), `${a} / ${b}`).toBe('surname');
  });
  it('keeps the sons of different fathers apart', () => {
    for (const [a, b] of [['Olsson', 'Persson'], ['Olofsson', 'Nilsson'], ['Olsson', 'Ohlin']]) expect(surnameOf(a, b), `${a} / ${b}`).toBe('surname-differs');
  });
});

describe('a surname in the tree that looks like a patronymic, when the father is not in the tree', () => {
  /** What the surname says of a father, for somebody without parents in the tree. */
  const says = (person, father, extra = {}) => { const p = { id: 'p', birthDate: '1885', ...person }; return codes(candidateScore(p, { ...birth(p.given, '1885-01-01', father), ...extra }, { persons: { p }, role: 'birth' })).find((c) => c.startsWith('parent-')); };
  const per = { given: 'Per', surname: 'Andersson', sex: 'M' };
  it('speaks for a father with the given name it is made from', () => {
    expect(says(per, 'Larsson, Anders')).toBe('parent-patronym');
  });
  it('says nothing of a father who has the surname himself: then it is a fixed one', () => {
    expect(says(per, 'Andersson, Nils')).toBeUndefined();
    expect(says(per, 'Andersson Berg, Nils')).toBeUndefined();
    expect(says(per, 'Anderss, Nils')).toBeUndefined();
    expect(says(per, 'Anders:, Nils', { normalised: { father: 'Andersson, Nils' } })).toBeUndefined();
  });
  it('speaks against a father with neither', () => {
    expect(says(per, 'Larsson, Nils')).toBe('parent-patronym-differs');
  });
  it('holds a name in -dotter to the father\'s given name alone, since it was not handed down', () => {
    const anna = { given: 'Anna', surname: 'Andersdotter', sex: 'K' };
    expect(says(anna, 'Larsson, Anders')).toBe('parent-patronym');
    expect(says(anna, 'Andersson, Nils')).toBe('parent-patronym-differs');
  });
  it('says nothing when the record lacks what it would take to know', () => {
    expect(says(per, 'Nils')).toBeUndefined();
    expect(says(per, 'Larsson,')).toBeUndefined();
    expect(says({ given: 'Anna', surname: 'Andersdotter' }, 'Nils')).toBe('parent-patronym-differs');
  });
  it('goes by the surname at birth, not by the one from a marriage', () => {
    const anna = { given: 'Anna', surname: 'Andersson', sex: 'K', formerNames: [{ type: 'birth', surname: 'Nilsdotter' }] };
    expect(says(anna, 'Larsson, Nils')).toBe('parent-patronym');
    expect(says(anna, 'Larsson, Anders')).toBe('parent-patronym-differs');
  });
});

describe('a name that is spelt in two ways', () => {
  // The register has a name as it is written in the book, and Riksarkivet's normalised spelling where that is another one.
  const kerstin = { id: 'k', given: 'Kerstin', surname: 'Ekelöv', sex: 'K', birthDate: '1850-02-03', fatherId: 'o', motherId: 's' };
  const olof = { id: 'o', given: 'Olof', surname: 'Persson', sex: 'M' }, sissa = { id: 's', given: 'Cecilia', surname: 'Berg', sex: 'K' };
  const tree = (over = {}) => ({ k: { ...kerstin, ...over }, o: olof, s: sissa });
  const written = { ...birth('Kjersti', '1850-02-03', 'Pehrs., Oluf', 'Berg, Sissa'), normalised: { child: 'Kerstin', father: 'Persson, Olof', mother: 'Berg, Cecilia' } };
  const own = (persons, cand) => candidateScore(persons.k, cand, { persons, role: 'birth' });
  const points = (r) => r.reasons.map((x) => [x.code, x.points]);

  it('counts the normalised spelling when the tree has that one', () => {
    const plain = birth('Kerstin', '1850-02-03', 'Persson, Olof', 'Berg, Cecilia');
    expect(points(own(tree(), written))).toEqual(points(own(tree(), plain)));
    expect(own(tree(), written).score).toBe(100);
  });
  it('counts the name as it is written when the tree has that one', () => {
    expect(points(own(tree({ given: 'Kjersti' }), written))[0]).toEqual(['name-given', 30]);
  });
  it('takes the better spelling for each name, not for the record as a whole', () => {
    // The child as in the book, the parents as normalised: neither spelling fits all three.
    expect(points(own(tree({ given: 'Kjersti' }), written))).toEqual(points(own(tree(), written)));
  });
  it('shows the name as the book has it', () => {
    const texts = own(tree(), written).reasons.map((x) => x.text).join(' | ');
    expect(texts).toContain('förnamnet stämmer (Kjersti)'); expect(texts).toContain('moderns namn stämmer (Berg, Sissa)');
    expect(texts).not.toContain('Cecilia');
  });
  it('does the same for the person as a parent and as a spouse', () => {
    const persons = { o: { ...olof, birthDate: '1820', deathDate: '1880', spouseIds: ['s'] }, s: { ...sissa, birthDate: '1822', spouseIds: ['o'] } };
    const asFather = candidateScore(persons.o, written, { persons, role: 'child' });
    expect(codes(asFather)).toEqual(expect.arrayContaining(['name-given', 'surname', 'partner']));
    const banns = { ...wedding('Pehrs., Oluf', 'Berg, Sissa', '1848-01-01'), normalised: { groom: 'Persson, Olof', bride: 'Berg, Cecilia' } };
    expect(codes(candidateScore(persons.s, banns, { persons, role: 'marriage' }))).toEqual(expect.arrayContaining(['name-given', 'surname', 'partner']));
  });
  it('keeps to the name as written when the record has no other spelling', () => {
    expect(codes(own(tree(), { ...written, normalised: undefined }))).toContain('name-differs');
  });
});

describe('a record from another parish than the tree has', () => {
  const right = (parish, date = '1887-05-02') => birth('Elin', date, 'Olofsson Ekelöv, Olof', 'Strand, Erika', parish);
  /** Elin's own birth, when the tree has `home` for her birthplace. */
  const elin = (home, cand) => candidateScore(persons.elin, cand, { persons, role: 'birth', placeName: () => home });
  it('is possible at most, however well the rest fits, and says why', () => {
    const r = score('elin', right('Vinnarp'), 'birth');
    expect(r.level).toBe('maybe');
    expect(r.reasons.map((x) => x.text)).toContain('annan församling (Vinnarp, trädet har Sälgsjö)');
    expect(score('elin', right('Sälgsjö'), 'birth').level).toBe('strong');
  });
  it('keeps its score, so that the best of them still comes first', () => {
    const [sameDay, sameYear] = ['1887-05-02', '1887-11-30'].map((d) => score('elin', right('Vinnarp', d), 'birth'));
    expect(sameDay.score).toBeGreaterThan(sameYear.score); expect(sameYear.score).toBeGreaterThanOrEqual(ARCHIVE_SCORE.weak);
  });
  it('can be likely when nobody knows that it is another one', () => {
    expect(elin('', right('Vinnarp')).level).toBe('strong');
    expect(elin('Sälgsjö', right('')).level).toBe('strong');
  });
  it('does not take a province, a county or a country for a parish', () => {
    for (const home of ['Ångermanland', 'Skåne', 'Västernorrlands län', 'Sverige', 'Sweden', 'Medelpad, Västernorrlands län, Sverige']) {
      const r = elin(home, right('Vinnarp'));
      expect(r.level, home).toBe('strong'); expect(codes(r).filter((c) => c.startsWith('parish')), home).toEqual([]);
    }
  });
  it('knows the parish by any of the ways it is written in the tree', () => {
    for (const home of ['Sälgsjö', 'Sälgsjö sn', 'Sälgsjö socken', 'Sälgsjös socken', 'Sälgsjö församling', 'Sälgsjö kyrkoarkiv', 'Sälgsjö (Y)', 'Byn, Sälgsjö sn, Ångermanland'])
      expect(codes(elin(home, right('Sälgsjö'))), home).toContain('parish');
    expect(codes(elin('Sälgsjö', right('Sälgsjö stadsförsamling')))).toContain('parish');
  });
  it('does not take one parish for another that begins in the same way', () => {
    for (const [home, parish] of [['Tallmo', 'Tallmora'], ['Tallmora', 'Tallmo'], ['Sälgsjöås', 'Sälgsjö']]) expect(codes(elin(home, right(parish))), `${home} / ${parish}`).toContain('parish-differs');
  });
  it('is held against everywhere the family is known from, when the person is a parent or a spouse', () => {
    const child = (parish) => score('olof', birth('Hilda', '1889-01-01', 'Nilsson Ekelöv, Olof', 'Strand, Erika', parish), 'child');
    expect(child('Tallmora').level).toBe('strong'); // where Olof was born
    expect(child('Sälgsjö').level).toBe('strong'); // where Elin was born
    expect(child('Vinnarp').level).toBe('maybe'); expect(codes(child('Vinnarp'))).toContain('parish-differs');
    const banns = (parish) => score('olof', wedding('Nilsson Ekelöv, Olof', 'Strand, Erika', '1884-02-28', parish), 'marriage');
    expect(banns('Tallmora').level).toBe('strong'); expect(banns('Vinnarp').level).toBe('maybe');
    // The mother's parish counts for the father too, or the same record would be likely on one card and possible on the other.
    const from = { ...persons, erika: { ...persons.erika, birthPlace: 'pl_vi' } };
    expect(candidateScore(from.olof, birth('Hilda', '1885-01-01', 'Nilsson Ekelöv, Olof', 'Strand, Erika', 'Vinnarp'), { persons: from, role: 'child', placeName: (id) => ({ ...places, pl_vi: 'Vinnarp' })[id] || '' }).level).toBe('strong');
  });
  it('can be likely for a child when the tree has no place for the family', () => {
    const r = candidateScore(persons.olof, birth('Hilda', '1889-01-01', 'Nilsson Ekelöv, Olof', 'Strand, Erika', 'Vinnarp'), { persons, role: 'child', placeName: () => '' });
    expect(r.level).toBe('strong'); expect(codes(r).filter((c) => c.startsWith('parish'))).toEqual([]);
  });
});

describe('one search, many records', () => {
  /** The same tree, which notes every time somebody goes through all of it. */
  const watched = () => { const seen = { times: 0 }; return { seen, persons: new Proxy(persons, { ownKeys: (t) => { seen.times++; return Reflect.ownKeys(t); } }) }; };
  const children = Array.from({ length: 40 }, (_, i) => birth(['Elin', 'Hilda', 'Karl'][i % 3], `${1880 + (i % 12)}-01-01`, 'Nilsson Ekelöv, Olof', i % 2 ? 'Strand, Erika' : 'Berg, Anna', 'Sälgsjö'));
  it('goes through the tree once for all the records of a search', () => {
    const { seen, persons: tree } = watched(), search = { persons: tree, placeName, role: 'child' };
    for (const c of children) candidateScore(tree.olof, c, search);
    expect(seen.times).toBe(1);
  });
  it('does not go through it at all for a person\'s own birth, which needs the parents only', () => {
    const { seen, persons: tree } = watched(), search = { persons: tree, placeName, role: 'birth' };
    for (const c of children) candidateScore(tree.elin, c, search);
    expect(seen.times).toBe(0);
  });
  it('comes to the same as one search for each record', () => {
    const search = ctx('child');
    for (const c of children) expect(candidateScore(persons.olof, c, search)).toEqual(score('olof', c, 'child'));
  });
  it('sees a child that was added before the next search', () => {
    const late = { ...persons, ida: { id: 'ida', given: 'Ida', fatherId: 'nils', motherId: 'brita' }, brita: { id: 'brita', given: 'Brita' } };
    const c = birth('Ida', '1850-01-01', 'Ekelöv, Nils', 'Persdotter, Brita');
    expect(codes(candidateScore(persons.nils, c, { persons, role: 'child' }))).not.toContain('partner');
    expect(codes(candidateScore(late.nils, c, { persons: late, role: 'child' }))).toContain('partner');
  });
});

describe('which searches to make', () => {
  const q = (id, extra) => archiveQueriesFor(persons[id], { persons, nowYear: 2026, ...extra });
  it('refuses a living person, even when called directly', () => {
    const r = q('maja'); expect(r.refused).toBe('living'); expect(r.queries).toEqual([]);
    const zack = { id: 'z', given: 'Zack', birthDate: '1990-01-01' };
    expect(archiveQueriesFor(zack, { persons: { z: zack }, nowYear: 2026 }).refused).toBe('living');
    const unknownAge = { id: 'u', given: 'Uno', surname: 'Ek' };
    expect(archiveQueriesFor(unknownAge, { persons: { u: unknownAge }, nowYear: 2026 }).refused).toBe('living');
    expect(archiveQueriesFor(null, { persons }).refused).toBe('unknown');
  });
  it('searches Olof\'s birth on his father\'s name, with a tight window', () => {
    const b = q('olof').queries.find((x) => x.role === 'birth');
    expect(b.request).toMatchObject({ source: 'riksarkivet', kind: 'birth', name: 'Nils Ekelöv', yearMin: 1854, yearMax: 1856 });
    expect(b.label).toContain('faderns namn');
  });
  it('searches the marriage on the wedding year, and the children over his fathering years', () => {
    const { queries } = q('olof');
    expect(queries.find((x) => x.role === 'marriage').request).toMatchObject({ kind: 'marriage', name: 'Olof Ekelöv', yearMin: 1883, yearMax: 1885 });
    expect(queries.find((x) => x.role === 'child').request).toMatchObject({ kind: 'birth', name: 'Olof Ekelöv Erika', yearMin: 1871, yearMax: 1915 });
  });
  it('searches a year alone or a full date one year either side, and a "ca" date three', () => {
    const at = (birthDate) => archiveQueriesFor({ ...persons.nils, birthDate }, { persons, nowYear: 2026 }).queries.find((x) => x.role === 'birth');
    expect(at('1820').request).toMatchObject({ yearMin: 1819, yearMax: 1821 });
    expect(at('ca 1820').request).toMatchObject({ yearMin: 1817, yearMax: 1823 });
    expect(at('1820-06-15').request).toMatchObject({ yearMin: 1819, yearMax: 1821 });
  });
  it('keeps the neighbouring year when a firm date is next to New Year', () => {
    const at = (birthDate) => archiveQueriesFor({ ...persons.nils, birthDate }, { persons, nowYear: 2026 }).queries.find((x) => x.role === 'birth');
    expect(at('1820-12-30').request).toMatchObject({ yearMin: 1819, yearMax: 1821 });
    expect(at('1820-01-02').request).toMatchObject({ yearMin: 1819, yearMax: 1821 });
  });
  it('searches at most three weddings, the earliest, and says which it left out', () => {
    const ev = ['1900-05-05', '1884-02-28', '1910-01-01', '1893-07-07', '1884-09-09', '1925-03-03'].map((date) => ({ type: 'Vigsel', date }));
    const many = { ...persons.olof, spouseIds: [], events: ev };
    const r = archiveQueriesFor(many, { persons: { ...persons, olof: many }, nowYear: 2026 });
    const m = r.queries.filter((x) => x.role === 'marriage');
    expect(m.map((x) => x.request.yearMin)).toEqual([1883, 1892, 1899]);
    const note = r.skipped.find((x) => x.role === 'marriage');
    expect(note.reason).toContain('1910'); expect(note.reason).toContain('1925'); expect(note.reason).toContain('3');
  });
  it('does not mention a skipped wedding when there are three or fewer', () => {
    expect(q('olof').skipped.filter((x) => x.role === 'marriage')).toEqual([]);
  });
  it('adds the partner\'s given name to the children search only for one known, dead partner', () => {
    const child = (r) => r.queries.find((x) => x.role === 'child').request.name;
    expect(child(q('olof'))).toBe('Olof Ekelöv Erika');
    expect(child(q('erika'))).toBe('Erika Strand Olof');
    // a second partner: the name would hide that partner's children
    const two = { ...persons, olof: { ...persons.olof, spouseIds: ['erika', 'anna'] }, anna: { id: 'anna', given: 'Anna', surname: 'Holm', sex: 'K', birthDate: '1865', deathDate: '1900' } };
    expect(child(archiveQueriesFor(two.olof, { persons: two, nowYear: 2026 }))).toBe('Olof Ekelöv');
    // a living partner is never sent
    const alive = { ...persons, erika: { ...persons.erika, deathDate: '', birthDate: '1990-01-01' } };
    expect(child(archiveQueriesFor(alive.olof, { persons: alive, nowYear: 2026 }))).toBe('Olof Ekelöv');
  });
  it('takes the partner from the children when no spouse link is recorded', () => {
    const bare = { ...persons, olof: { ...persons.olof, spouseIds: [] } };
    expect(archiveQueriesFor(bare.olof, { persons: bare, nowYear: 2026 }).queries.find((x) => x.role === 'child').request.name).toBe('Olof Ekelöv Erika');
  });
  it('limits a woman\'s children to her childbearing years and her lifetime', () => {
    const c = q('erika').queries.find((x) => x.role === 'child').request;
    expect(c).toMatchObject({ yearMin: 1876, yearMax: 1906 });
  });
  it('searches an undated marriage over the years it can have happened, narrowed by the first child', () => {
    const undated = { ...persons, olof: { ...persons.olof, events: [] } };
    const m = archiveQueriesFor(undated.olof, { persons: undated, nowYear: 2026 }).queries.find((x) => x.role === 'marriage');
    expect(m.request).toMatchObject({ yearMin: 1875, yearMax: 1888 }); expect(m.label).toContain('årtal okänt');
  });
  it('uses the birth surname for a married woman', () => {
    const stina = { id: 'stina', given: 'Stina', surname: 'Ekelöv', sex: 'K', birthDate: '1870', deathDate: '1950', formerNames: [{ type: 'birth', surname: 'Berg' }], events: [{ type: 'Vigsel', date: '1900-06-01' }] };
    const r = archiveQueriesFor(stina, { persons: { stina }, nowYear: 2026 });
    expect(r.queries.find((x) => x.role === 'marriage').request.name).toBe('Stina Berg');
  });
  it('sends a person\'s own name only as a last resort, and never a living parent\'s', () => {
    const lone = { id: 'l', given: 'Lisa', surname: 'Ek', sex: 'K', birthDate: '1870-01-01', deathDate: '1930' };
    expect(archiveQueriesFor(lone, { persons: { l: lone }, nowYear: 2026 }).queries.find((x) => x.role === 'birth').label).toContain('eget namn');
    const parent = { id: 'f', given: 'Fredrik', surname: 'Ek', sex: 'M', birthDate: '1960-01-01' };
    const kid = { id: 'k', given: 'Kim', surname: 'Ek', sex: 'M', birthDate: '1985-01-01', deathDate: '2005-01-01', fatherId: 'f' };
    const r = archiveQueriesFor(kid, { persons: { f: parent, k: kid }, nowYear: 2026 });
    expect(r.queries.find((x) => x.role === 'birth')).toBeUndefined();
    expect(JSON.stringify(r)).not.toContain('Fredrik');
    expect(r.skipped.find((x) => x.role === 'birth').reason).toContain('levande');
  });
  it('says what it could not search when the tree has no years', () => {
    const brita = { id: 'br', given: 'Brita', surname: 'Ek', deathDate: '1902-01-01' };
    const r = archiveQueriesFor(brita, { persons: { br: brita }, nowYear: 2026 });
    expect(r.queries).toEqual([]); expect(r.skipped.map((x) => x.role).sort()).toEqual(['birth', 'child', 'marriage']);
  });
  it('works out a birth window from the parents and children when the person has no date', () => {
    const p = { id: 'p', given: 'Lars', surname: 'Ek', sex: 'M', fatherId: 'f', deathDate: '1900-01-01' };
    const f = { id: 'f', given: 'Per', surname: 'Ek', sex: 'M', birthDate: '1800-01-01' };
    const c = { id: 'c', given: 'Nils', surname: 'Ek', birthDate: '1850-01-01', fatherId: 'p' };
    const r = archiveQueriesFor(p, { persons: { p, f, c }, nowYear: 2026 }).queries.find((x) => x.role === 'birth');
    expect(r.request).toMatchObject({ yearMin: 1816, yearMax: 1834, name: 'Per Ek' });
  });
  it('never asks for more than 60 years or for a year in the future', () => {
    for (const id of ['nils', 'olof', 'erika', 'elin', 'karl']) for (const x of q(id).queries) {
      expect(x.request.yearMax - x.request.yearMin).toBeLessThanOrEqual(60); expect(x.request.yearMax).toBeLessThanOrEqual(2026); expect(x.request.limit).toBe(50);
    }
  });
});

describe('a record whose search words belong to different people', () => {
  // Riksarkivet needs every word somewhere in the record, so "Olof Ekelöv" also finds a child of
  // some Olof Nilsson and some Britta Ekelöv. The score has to see that these are two people.
  const mixed = { source: 'riksarkivet', kind: 'birth', id: 'm', url: '', date: '1888-04-02', parish: 'Sälgsjö', child: 'Karl', father: 'Nilsson, Olof', mother: 'Ekelöv, Britta' };
  const real = { source: 'riksarkivet', kind: 'birth', id: 'r', url: '', date: '1887-05-02', parish: 'Sälgsjö', child: 'Elin', father: 'Ekelöv, Olof', mother: 'Strand, Erika' };
  it('scores low and is not a strong match', () => {
    const r = score('olof', mixed, 'child');
    expect(r.level).not.toBe('strong'); expect(r.score).toBeLessThan(ARCHIVE_SCORE.weak);
  });
  it('still gives the real child a strong match', () => {
    expect(score('olof', real, 'child').level).toBe('strong');
  });
  it('ranks the real record above the mixed one', () => {
    expect(score('olof', real, 'child').score).toBeGreaterThan(score('olof', mixed, 'child').score);
  });
});

describe('dropping the partner\'s name when it finds nothing', () => {
  const reply = (total, ids = []) => ({ source: 'riksarkivet', kind: 'birth', total, offset: 0, more: total > ids.length, candidates: ids.map((id) => ({ id })) });
  const childQuery = () => archiveQueriesFor(persons.olof, { persons, nowYear: 2026 }).queries.find((x) => x.role === 'child');
  it('offers a fallback without the partner\'s name, and none when no name was added', () => {
    const c = childQuery();
    expect(c.fallback).toMatchObject({ reason: 'partner_name_dropped', request: { ...c.request, name: 'Olof Ekelöv' } });
    const two = { ...persons, olof: { ...persons.olof, spouseIds: ['erika', 'anna'] }, anna: { id: 'anna', given: 'Anna', surname: 'Holm', sex: 'K', birthDate: '1865', deathDate: '1900' } };
    expect(archiveQueriesFor(two.olof, { persons: two, nowYear: 2026 }).queries.find((x) => x.role === 'child').fallback).toBeUndefined();
  });
  it('searches again without the name when the first search finds nothing, and says so', async () => {
    const asked = [];
    const search = async (req) => { asked.push(req.name); return req.name === 'Olof Ekelöv Erika' ? reply(0) : reply(2, ['AbCd1234', 'EfGh5678']); };
    const r = await runArchiveQuery(childQuery(), search);
    expect(asked).toEqual(['Olof Ekelöv Erika', 'Olof Ekelöv']);
    expect(r).toMatchObject({ fallback: 'partner_name_dropped', total: 2, request: { name: 'Olof Ekelöv' } });
  });
  it('keeps the first answer when it found anything, however little', async () => {
    const asked = [];
    const search = async (req) => { asked.push(req.name); return reply(1, ['AbCd1234']); };
    const r = await runArchiveQuery(childQuery(), search);
    expect(asked).toEqual(['Olof Ekelöv Erika']);
    expect(r).toMatchObject({ fallback: null, total: 1, request: { name: 'Olof Ekelöv Erika' } });
  });
  it('never searches twice for a query without a fallback', async () => {
    const birthQuery = archiveQueriesFor(persons.olof, { persons, nowYear: 2026 }).queries.find((x) => x.role === 'birth');
    let calls = 0;
    const r = await runArchiveQuery(birthQuery, async () => { calls++; return reply(0); });
    expect(calls).toBe(1); expect(r.fallback).toBeNull();
  });
});
