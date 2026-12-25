import { describe, it, expect } from 'vitest';
import core from '../src/core.js';

const { foldName, isPatronymic, patronymMatches, parseRegisterName, candidateScore, archiveQueriesFor, ARCHIVE_SCORE } = core;

/* A made-up family. Olof Ekelöv (1855–1930) and Erika Strand (1860–1940) had Elin (1887) and Karl (1890);
 * Olof's father is Nils Ekelöv. Places are as in the app: a person has the id of one. */
const places = { pl_sa: { id: 'pl_sa', name: 'Sälgsjö' }, pl_tm: { id: 'pl_tm', name: 'Tallmora' } };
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
/** The same tree without the date of the wedding. */
const unwed = { ...persons, olof: { ...persons.olof, events: [] }, erika: { ...persons.erika, events: [] } };
const ctx = (role, extra = {}) => ({ persons, places, role, nowYear: 2026, ...extra });
const score = (id, cand, role) => candidateScore(persons[id], cand, ctx(role));
const codes = (r) => r.reasons.map((x) => x.code);

const birth = (child, date, father, mother, parish) => ({ kind: 'birth', date, parish, child, father, mother });
const wedding = (groom, bride, date, parish) => ({ kind: 'marriage', date, parish, groom, bride });

describe('register names', () => {
  it('reads "Surname, Given" with a patronymic before the family name', () => {
    expect(parseRegisterName('Olsson Lindmark, Olof')).toMatchObject({ given: ['Olof'], patronym: 'Olsson', family: 'Lindmark' });
    expect(parseRegisterName('Olofss Lindmark, Olof')).toMatchObject({ patronym: 'Olofss', family: 'Lindmark' });
    expect(parseRegisterName('Strand, Erika Maria')).toMatchObject({ given: ['Erika', 'Maria'], patronym: '', family: 'Strand' });
  });
  it('keeps a lone patronymic as the family name', () => {
    expect(parseRegisterName('Andersson, Anna')).toMatchObject({ given: ['Anna'], patronym: '', family: 'Andersson' });
  });
  it('has a name without a surname by the comma in front of it', () => {
    expect(parseRegisterName(', Anna Maria')).toMatchObject({ given: ['Anna', 'Maria'], patronym: '', family: '' });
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
  it('reads a patronymic with the marks that shortened names have', () => {
    for (const s of ['Olofsd:r', 'Olofsdr.', 'Olofsd.', 'Olofsdot.', 'Olofsdått.', 'Olofss.', 'Olofssön']) { expect(isPatronymic(s), s).toBe(true); expect(patronymMatches(s, 'Olof'), s).toBe(true); expect(patronymMatches(s, 'Nils'), s).toBe(false); }
  });
  it('matches a patronymic to the father\'s given name, whichever way it is written', () => {
    for (const [pat, father] of [['Olofsson', 'Olof'], ['Olsson', 'Olof'], ['Olofss', 'Olof'], ['Olsson', 'Ola'], ['Olofsson', 'Ola'], ['Persson', 'Pehr'], ['Andersson', 'Anders'], ['Karlsson', 'Carl'], ['Gustafsson', 'Gustav'], ['Nilsdotter', 'Nils'], ['Jonsson', 'Jonas'], ['Jonasson', 'Jon'], ['Bosson', 'Bo']])
      expect(patronymMatches(pat, father), `${pat} / ${father}`).toBe(true);
    for (const [pat, father] of [['Nilsson', 'Olof'], ['Jonsson', 'Johan'], ['Andersson', 'Per'], ['Ekelöv', 'Olof'], ['Borgesson', 'Bo']])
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
    expect(r.reasons.map((x) => x.text)).toEqual(expect.arrayContaining(['samma födelsedatum', 'samma församling (Sälgsjö)', 'faderns förnamn stämmer (Olofsson Ekelöv, Olof)', 'faderns efternamn stämmer', 'moderns förnamn stämmer (Strand, Erika)', 'moderns efternamn stämmer']));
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
  it('bears with a letter that is wrong in a name of five letters or more', () => {
    const first = (tree, book) => candidateScore({ ...persons.elin, given: tree }, birth(book, '1887-05-02'), { persons, role: 'birth' }).reasons[0];
    for (const [tree, book] of [['Gustava', 'Gustafa'], ['Matilda', 'Matild'], ['Alfrida', 'Alfrid'], ['Signe', 'Signi']]) expect(first(tree, book), `${tree} / ${book}`).toMatchObject({ code: 'name-given', points: 26 });
    for (const [tree, book] of [['Elin', 'Elis'], ['Ida', 'Ada'], ['Alma', 'Elma'], ['Hilda', 'Hulta']]) expect(first(tree, book), `${tree} / ${book}`).toMatchObject({ code: 'name-differs', points: -40 });
  });
  it('knows somebody by the name they were called', () => {
    const says = (person, book) => candidateScore({ ...persons.elin, ...person }, birth(book, '1887-05-02'), { persons, role: 'birth' }).reasons[0].text;
    expect(says({ given: 'Karl Johan', callName: 'Edvard' }, 'Edvard')).toBe('ett av förnamnen stämmer (Edvard)');
    expect(says({ given: '', callName: 'Edvard' }, 'Edvard')).toBe('förnamnet stämmer (Edvard)');
    expect(says({ given: 'Karl Johan*' }, 'Johan')).toBe('ett av förnamnen stämmer (Johan)');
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
  it('counts a parent\'s surname when it fits, and only then', () => {
    const says = (father, surname = 'Ekelöv') => { const tree = { ...persons, olof: { ...persons.olof, surname, fatherId: '' } }; return codes(candidateScore(tree.elin, birth('Elin', '1887', father), { persons: tree, role: 'birth' })).includes('parent-surname'); };
    expect(says('Ekelöv, Olof')).toBe(true); expect(says('Berg, Olof')).toBe(false); expect(says(', Olof')).toBe(false); expect(says('Berg, Olof', '')).toBe(false);
  });
  it('knows a child by any of its given names, since the register has no surname for it', () => {
    const maria = { id: 'm', given: 'Maria', birthDate: '1850-03-05' };
    const by = (child, extra = {}) => candidateScore(maria, { ...birth(child, '1850-03-05'), ...extra }, { persons: { m: maria }, role: 'birth' }).reasons[0];
    for (const child of ['Anna Maria', 'Anna-Maria', 'Anna, Maria', 'Anna Stina Maria']) expect(by(child), child).toMatchObject({ code: 'name-given', text: `ett av förnamnen stämmer (${child})` });
    expect(by('Anna Marja', { normalised: { child: 'Anna Maria' } }).code).toBe('name-given');
    expect(by('Anna Stina').code).toBe('name-differs');
  });
  it('gives an approximate year five years either way, and a firm one two', () => {
    const date = (birthDate, year) => { const r = candidateScore({ ...persons.elin, birthDate }, birth('Elin', `${year}-05-02`), { persons, role: 'birth' }).reasons.find((x) => x.code.startsWith('date-')); return [r.code, r.points]; };
    for (const about of ['ca 1887', 'cirka 1887', 'omkr 1887', 'omkring 1887', '~1887', 'Ca. 1887']) {
      expect(date(about, 1887), about).toEqual(['date-year', 20]); expect(date(about, 1889), about).toEqual(['date-near', 6]);
      expect(date(about, 1882), about).toEqual(['date-near', 0]); expect(date(about, 1881), about).toEqual(['date-far', -35]);
    }
    for (const [year, want] of [[1887, ['date-year', 20]], [1885, ['date-near', 6]], [1890, ['date-far', -35]]]) expect(date('1887', year), String(year)).toEqual(want);
  });
  it('takes it for another generation from fifteen years on', () => {
    const says = (year) => codes(candidateScore({ ...persons.elin, birthDate: '1887' }, birth('Elin', `${year}`), { persons, role: 'birth' })).includes('generation');
    expect([1872, 1873, 1901, 1902].map(says)).toEqual([true, false, false, true]);
  });
});

describe('a brother or a sister', () => {
  // The same parents and the same parish. Only the name, the sex and the date tell them apart, and the tree often has the year alone.
  const own = (given, sex, birthDate, record) => { const p = { ...persons.elin, given, sex, birthDate }; return candidateScore(p, { ...birth('', '1887-05-02', 'Ekelöv, Olof', 'Strand, Erika', 'Sälgsjö'), ...record }, { persons, places, role: 'birth' }); };
  it('is another child when the record has the other sex', () => {
    const brother = own('Johanna', 'K', '1887', { child: 'Johan', sex: 'M' });
    expect(brother.level).toBe('maybe'); expect(brother.reasons.find((x) => x.code === 'sex-differs')).toEqual({ code: 'sex-differs', text: 'arkivet har en pojke', points: -40 });
    expect(own('Johan', 'M', '1887', { child: 'Johanna', sex: 'K' }).reasons.find((x) => x.code === 'sex-differs').text).toBe('arkivet har en flicka');
  });
  it('is not told by a sex that either side leaves out, or that is the same', () => {
    for (const [tree, book] of [['K', ''], ['K', undefined], ['', 'M'], ['K', 'K']]) expect(codes(own('Elin', tree, '1887', { child: 'Elin', sex: book })), `${tree} / ${book}`).not.toContain('sex-differs');
  });
  it('does not matter for the person as a parent: the sex on the record is the child\'s', () => {
    expect(codes(score('olof', { ...birth('Elin', '1887-05-02', 'Ekelöv, Olof', 'Strand, Erika', 'Sälgsjö'), sex: 'K' }, 'child'))).not.toContain('sex-differs');
  });
  it('is possible at most when each has a given name that the other lacks', () => {
    for (const [tree, book] of [['Karl Johan', 'Karl August'], ['Karl Johan', 'Johan August'], ['Karl Johan', 'Karl A.']]) {
      const r = own(tree, 'M', '1887', { child: book }); expect(r.level, `${tree} / ${book}`).toBe('maybe'); expect(r.reasons[0], `${tree} / ${book}`).toEqual({ code: 'name-part', text: `förnamnen stämmer bara delvis (${book})`, points: 18 });
    }
    expect(own('Karl Johan', 'M', '1887-05-02', { child: 'Karl August' }).level).toBe('strong'); // born that very day
  });
  it('is not suspected when one of them only has more names than the other', () => {
    for (const [tree, book] of [['Karl', 'Karl August'], ['Karl August', 'Karl'], ['Johan', 'Karl Johan'], ['Karl Johan', 'Karl J.'], ['Anna Maria', 'Anna Stina Maria'], ['Carl Johan', 'Karl Johann']]) expect(own(tree, '', '1887', { child: book }).level, `${tree} / ${book}`).toBe('strong');
    // What he was called is no name that the book lacks, wherever the tree has it.
    for (const kalle of [{ given: 'Karl', callName: 'Kalle' }, { given: 'Karl "Kalle"' }, { given: 'Karl (Kalle)' }, { given: 'Karl ?' }])
      expect(candidateScore({ ...persons.elin, sex: 'M', birthDate: '1887', ...kalle }, birth('Karl August', '1887-05-02', 'Ekelöv, Olof', 'Strand, Erika', 'Sälgsjö'), { persons, places, role: 'birth' }).level, JSON.stringify(kalle)).toBe('strong');
  });
});

describe('a given name in its short and its long form', () => {
  // Each pair is how one and the same mother or father was written at two births, far more often than chance has it.
  const mother = (tree, book) => { const m = { id: 'm', given: tree, surname: 'Strand', sex: 'K' }, c = { id: 'c', given: 'Elof', birthDate: '1857', motherId: 'm' }; return candidateScore(c, birth('Elof', '1857', undefined, `Strand, ${book}`), { persons: { c, m }, role: 'birth' }).reasons.find((x) => x.code.startsWith('parent-') && x.code !== 'parent-surname').code; };
  it('is the same name', () => {
    for (const [a, b] of [['Stina', 'Christina'], ['Kerstin', 'Kristina'], ['Karin', 'Catharina'], ['Cajsa', 'Katarina'], ['Greta', 'Margareta'], ['Greta', 'Margreta'], ['Lisa', 'Elisabeth'], ['Lisbeth', 'Elisabet'], ['Annika', 'Anna'], ['Elna', 'Elin'], ['Lena', 'Helena'],
      ['Malin', 'Magdalena'], ['Agnes', 'Agneta'], ['Ulla', 'Ulrika'], ['Lotta', 'Charlotta'], ['Inger', 'Ingrid'], ['Brita', 'Birgitta'], ['Pernilla', 'Petronella'], ['Petter', 'Per'], ['Peter', 'Pehr'], ['Johannes', 'Johan'], ['Andreas', 'Anders'], ['Mattias', 'Mats']]) {
      expect(mother(a, b), `${a} / ${b}`).toBe('parent-given'); expect(mother(b, a), `${b} / ${a}`).toBe('parent-given');
    }
  });
  it('is not when they are only alike', () => {
    for (const [a, b] of [['Hanna', 'Anna'], ['Hanna', 'Johanna'], ['Märta', 'Margareta'], ['Elin', 'Helena'], ['Stina', 'Karin'], ['Per', 'Pål'], ['Johan', 'Jöns']]) expect(mother(a, b), `${a} / ${b}`).toBe('parent-differs');
  });
  it('is what a patronymic can be made from', () => {
    for (const [pat, father] of [['Persson', 'Petter'], ['Pettersson', 'Per'], ['Andersson', 'Andreas'], ['Andreasson', 'Anders'], ['Johansson', 'Johannes'], ['Mattsson', 'Mattias']]) expect(patronymMatches(pat, father), `${pat} / ${father}`).toBe(true);
  });
});

describe('a date that the book does not have in full', () => {
  const dated = (tree, book) => candidateScore({ ...persons.elin, birthDate: tree }, birth('Elin', book), { persons, role: 'birth' }).reasons.find((x) => x.code.startsWith('date-'));
  it('is not held against a tree that has the day', () => {
    for (const book of ['1887', '1887-05', '1887-05-??', '1887-??-??', '1887-00-00']) expect(dated('1887-05-02', book), book).toMatchObject({ text: 'samma födelseår', points: 20 });
  });
  it('still tells two whole dates in the same year apart', () => {
    expect(dated('1887-05-02', '1887-05-03')).toMatchObject({ text: 'samma födelseår, men inte samma dag', points: 8 });
  });
  it('is another day when the months tell that much', () => {
    for (const [tree, book] of [['1887-05', '1887-09-03'], ['1887-05-02', '1887-09-??'], ['1887-05-02', '1887-09']]) expect(dated(tree, book), `${tree} / ${book}`).toMatchObject({ points: 8 });
    expect(dated('1887-05', '1887-05-03')).toMatchObject({ points: 20 });
  });
  it('is the same day when the tree has it without the zeros', () => {
    expect(dated('1887-5-2', '1887-05-02')).toMatchObject({ code: 'date-exact', points: 35 });
  });
});

describe('a date in the tree that leaves the year open', () => {
  // As GEDCOM files have it, and the import writes it: BEF 1850, AFT 1850, BET 1840 AND 1850.
  const dated = (tree, book) => { const r = candidateScore({ ...persons.elin, birthDate: tree }, birth('Elin', book), { persons, role: 'birth' }).reasons.find((x) => x.code.startsWith('date-')); return [r.code, r.points]; };
  it('fits every year between two', () => {
    for (const book of ['1840-01-01', '1845-01-01', '1850-01-01']) expect(dated('mellan 1840 och 1850', book), book).toEqual(['date-near', 6]);
    for (const book of ['1839-01-01', '1852-01-01']) expect(dated('mellan 1840-05-01 och 1850', book), book).toEqual(['date-near', 0]);
    for (const book of ['1836-01-01', '1853-01-01']) expect(dated('mellan 1840 och 1850', book), book).toEqual(['date-far', -35]);
    expect(dated('mellan 1840', '1840-01-01')).toEqual(['date-year', 20]); // half a date is that year
  });
  it('fits every year before or after one, without speaking for any of them', () => {
    for (const [tree, book] of [['före 1850', '1849-01-01'], ['före 1850', '1815-01-01'], ['efter 1850', '1851-01-01'], ['efter 1850', '1885-01-01']]) expect(dated(tree, book), `${tree} / ${book}`).toEqual(['date-near', 0]);
    for (const [tree, book] of [['före 1850', '1854-01-01'], ['efter 1850', '1846-01-01']]) expect(dated(tree, book), `${tree} / ${book}`).toEqual(['date-far', -35]);
  });
  it('is shown the way the tree has it', () => {
    const text = (tree, book) => candidateScore({ ...persons.elin, birthDate: tree }, birth('Elin', book), { persons, role: 'birth' }).reasons.find((x) => x.code.startsWith('date-')).text;
    expect(text('före 1850', '1835-02-03')).toBe('födelseåret går ihop med trädet (1835 i arkivet, före 1850 i trädet)');
    expect(text('mellan 1840 och 1850', '1862')).toBe('födelseåret stämmer inte (1862 i arkivet, mellan 1840 och 1850 i trädet)');
    expect(text('ca 1850', '1854')).toBe('födelseåret är ungefär detsamma (1854 i arkivet, ca 1850 i trädet)');
    expect(text('1850-02-03', '1852')).toBe('födelseåret skiljer 2 år (1852 i arkivet, 1850 i trädet)');
  });
  it('makes a parent too young or too old only when every year does', () => {
    const age = (birthDate, book) => { const r = candidateScore({ ...persons.olof, birthDate }, birth('X', book, 'Ekelöv, Olof'), { persons, role: 'child' }).reasons.find((x) => x.code === 'age'); return r && [r.points, r.text]; };
    expect(age('före 1850', '1856')).toBeUndefined(); expect(age('efter 1850', '1890')).toBeUndefined();
    expect(age('före 1850', '1925')).toEqual([-40, 'personen skulle ha varit minst 75 år vid barnets födelse']);
    expect(age('efter 1850', '1856')).toEqual([-45, 'personen var högst 6 år vid barnets födelse']);
    expect(age('mellan 1820 och 1830', '1856')).toEqual([8, 'rimlig ålder vid barnets födelse (26–36 år)']);
    expect(age('mellan 1800 och 1845', '1856')).toBeUndefined();
    expect(age('1820', '1856')).toEqual([8, 'rimlig ålder vid barnets födelse (36 år)']);
  });
  it('does the same for a spouse', () => {
    const age = (birthDate, date) => { const r = candidateScore({ ...unwed.olof, birthDate }, wedding('Ekelöv, Olof', 'Strand, Erika', date), { persons: unwed, role: 'marriage' }).reasons.find((x) => x.code === 'age'); return r && r.points; };
    expect(age('före 1850', '1856')).toBeUndefined(); expect(age('efter 1850', '1856')).toBe(-45); expect(age('mellan 1820 och 1830', '1856')).toBe(4);
  });
  it('says so when the person was not born yet', () => {
    expect(score('olof', birth('X', '1850-01-01', 'Ekelöv, Olof'), 'child').reasons.find((x) => x.code === 'age')).toEqual({ code: 'age', text: 'personen var inte född 1850', points: -45 });
  });
  it('puts a child or a wedding after the death only when it is after every year', () => {
    const late = (deathDate, year) => [candidateScore({ ...persons.olof, deathDate }, birth('X', year, 'Ekelöv, Olof'), { persons, role: 'child' }), candidateScore({ ...persons.olof, deathDate }, wedding('Ekelöv, Olof', 'Strand, Erika', year), { persons, role: 'marriage' })].map((r) => codes(r).includes('after-death'));
    expect(late('efter 1890', '1895')).toEqual([false, false]); expect(late('mellan 1890 och 1900', '1895')).toEqual([false, false]);
    expect(late('före 1890', '1895')).toEqual([true, true]); expect(late('mellan 1890 och 1900', '1905')).toEqual([true, true]);
  });
});

describe('a given name that nobody knows', () => {
  const son = { id: 's', given: 'Elof', surname: 'Ek', birthDate: '1887-05-02', fatherId: 'f' }, father = { id: 'f', surname: 'Ek', sex: 'M' };
  it('is not held against a parent whom the tree has by surname only', () => {
    for (const given of [undefined, '', '?', '…', 'N.N.', 'N. N.', 'NN', 'Okänd']) {
      const r = candidateScore(son, birth('Elof', '1887-05-02', 'Ek, Olof'), { persons: { s: son, f: { ...father, given } }, role: 'birth' });
      expect(codes(r), String(given)).toEqual(['name-given', 'date-exact', 'parent-surname']);
    }
  });
  it('is not held against a parent whom the record has by surname only', () => {
    const r = candidateScore(son, birth('Elof', '1887-05-02', 'Ek, '), { persons: { s: son, f: { ...father, given: 'Olof' } }, role: 'birth' });
    expect(codes(r)).toEqual(['name-given', 'date-exact', 'parent-surname']);
  });
  it('is no name in common, when both have it for the first of two', () => {
    const says = (tree, book) => candidateScore({ ...son, given: tree }, birth(book, '1887-05-02'), { persons: {}, role: 'birth' }).reasons[0].code;
    expect(says('? Maria', '? Anna')).toBe('name-differs'); expect(says('? Maria', '? Maria')).toBe('name-given'); expect(says('… Maria', 'Maria')).toBe('name-given');
  });
  it('is not held against the person, or against a partner', () => {
    const wife = { id: 'e', surname: 'Strand', sex: 'K' }, olof = { id: 'o', given: 'Olof', surname: 'Ek', sex: 'M', birthDate: '1855', spouseIds: ['e'] };
    const as = (o, e, mother) => codes(candidateScore(o, birth('Elof', '1887', 'Ek, Olof', mother), { persons: { o, e }, role: 'child' }));
    expect(as(olof, wife, 'Strand, Erika')).toEqual(['name-given', 'surname', 'age']);
    expect(as(olof, { ...wife, given: 'Erika' }, 'Strand, ')).toEqual(['name-given', 'surname', 'age']);
    expect(as({ ...olof, given: '' }, { ...wife, given: 'Erika' }, 'Strand, Erika')).toEqual(['surname', 'partner', 'age']);
  });
});

describe('a given name that is cut short', () => {
  // One father in fifty was written with initials alone in the middle of the 19th century.
  const son = { id: 's', given: 'Elof', surname: 'Ek', birthDate: '1857-05-02', fatherId: 'f' };
  const father = (given, onRecord) => { const f = { id: 'f', given, surname: 'Ek', sex: 'M' }, r = candidateScore(son, birth('Elof', '1857-05-02', `Ek, ${onRecord}`), { persons: { s: son, f }, role: 'birth' }).reasons.find((x) => x.code === 'parent-given' || x.code === 'parent-differs'); return r ? r.points : 0; };
  it('says nothing when it is an initial that fits, whichever side has it', () => {
    for (const [tree, book] of [['Johan Petter', 'J. P.'], ['Johan Petter', 'J.P.'], ['Johan', 'J'], ['Per Johan', 'J.'], ['J. P.', 'Johan Petter'], ['Carl', 'C.'], ['Karl', 'C.']]) expect(father(tree, book), `${tree} / ${book}`).toBe(0);
  });
  it('speaks against when it is another initial', () => {
    expect(father('Johan', 'Per J.')).toBe(0); // it can be the one he was called by
    for (const [tree, book] of [['Johan Petter', 'C. A.'], ['Olof', 'N.'], ['N.', 'Olof'], ['Karl Johan', 'Per J.']]) expect(father(tree, book), `${tree} / ${book}`).toBe(-14);
  });
  it('is known by what is left of it', () => {
    for (const [tree, book] of [['Johan', 'Joh.'], ['Johannes', 'Joh.'], ['Gustaf Adolf', 'Gust. Ad.'], ['Joh.', 'Johan']]) expect(father(tree, book), `${tree} / ${book}`).toBe(14);
    expect(father('Johan', 'Jo')).toBe(-14); // no full stop: a name of its own
  });
  it('goes by the name that is written out, when there is one', () => {
    expect(father('Johan Petter', 'J. Petter')).toBe(7); expect(father('Karl Johan', 'Karl J.')).toBe(14);
  });
  it('is the same name when both have it so', () => {
    expect(father('J. P.', 'J. P.')).toBe(14);
  });
  it('is not held against the person or the partner either', () => {
    const olof = { id: 'o', given: 'Olof Petter', surname: 'Ek', sex: 'M', birthDate: '1825', spouseIds: ['e'] }, erika = { id: 'e', given: 'Erika', surname: 'Strand', sex: 'K', birthDate: '1827', spouseIds: ['o'] };
    const rec = birth('Elof', '1857', 'Ek, O. P.', 'Strand, Erika');
    expect(codes(candidateScore(olof, rec, { persons: { o: olof, e: erika }, role: 'child' }))).toEqual(['surname', 'partner', 'age']);
    expect(codes(candidateScore(erika, rec, { persons: { o: olof, e: erika }, role: 'child' }))).toEqual(['name-given', 'surname', 'age']);
  });
  it('does not tell what a patronymic is made from', () => {
    const anna = { id: 'p', given: 'Anna', surname: 'Johansdotter', sex: 'K', birthDate: '1857' };
    expect(codes(candidateScore(anna, birth('Anna', '1857-01-01', 'Ek, J. P.'), { persons: { p: anna }, role: 'birth' }))).toEqual(['name-given', 'date-year']);
  });
});

describe('a surname that nobody knows', () => {
  const olof = { id: 'o', given: 'Olof', surname: 'Ek', sex: 'M', birthDate: '1855', spouseIds: ['e'] }, erika = { id: 'e', given: 'Erika', surname: 'Strand', sex: 'K' };
  const as = (o, e, father, mother) => codes(candidateScore(o, birth('Elof', '1887', father, mother), { persons: { o, e }, role: 'child' }));
  const UNKNOWN = ['?', '-', 'N.N.', 'N. N.', 'NN', 'Okänd', '(okänt)'];
  it('is not held against the person, or against a partner, whom the tree has by given name only', () => {
    for (const surname of UNKNOWN) {
      expect(as({ ...olof, surname }, erika, 'Ek, Olof', 'Strand, Erika'), surname).toEqual(['name-given', 'partner', 'age']);
      expect(as(olof, { ...erika, surname }, 'Ek, Olof', 'Strand, Erika'), surname).toEqual(['name-given', 'surname', 'partner', 'age']);
    }
  });
  it('is not held against somebody whom the record has by given name only', () => {
    for (const surname of UNKNOWN) expect(as(olof, erika, `${surname}, Olof`, `${surname}, Erika`), surname).toEqual(['name-given', 'partner', 'age']);
  });
  it('gives way to a surname that is known', () => {
    expect(as({ ...olof, surname: '?', formerNames: [{ surname: 'Ek' }] }, erika, 'Ek, Olof', 'Strand, Erika')).toContain('surname');
  });
});

describe('a wife who has only her husband\'s surname in the tree', () => {
  // The registers have her by the name she was born with, which the tree then does not know.
  const tree = (wife = {}, more = {}) => ({ ...persons, erika: { ...persons.erika, surname: 'Ekelöv', ...wife }, ...more });
  const rec = (mother, father = 'Ekelöv, Olof') => birth('Hilda', '1889-01-01', father, mother, 'Sälgsjö');
  const about = (id, persons, record, role) => candidateScore(persons[id], record, { persons, places, role });
  it('is not taken for another woman because of it', () => {
    const asPartner = about('olof', tree(), rec('Strand, Erika'), 'child'); expect(codes(asPartner)).toContain('partner'); expect(asPartner.level).toBe('strong');
    const herself = about('erika', tree(), rec('Strand, Erika'), 'child'); expect(codes(herself).filter((c) => c.startsWith('surname'))).toEqual([]); expect(herself.level).toBe('strong');
    expect(codes(about('erika', tree(), wedding('Ekelöv, Olof', 'Strand, Erika', '1884-02-28', 'Tallmora'), 'marriage'))).not.toContain('surname-differs');
  });
  it('is known by it all the same when the record has it too', () => {
    expect(codes(about('erika', tree(), rec('Ekelöv, Erika'), 'child'))).toContain('surname');
    expect(codes(about('elin', tree(), birth('Elin', '1887-05-02', 'Ekelöv, Olof', 'Ekelöv, Erika'), 'birth')).filter((c) => c === 'parent-surname').length).toBe(2);
  });
  it('is held to a surname that is her own', () => {
    for (const wife of [{ surname: 'Berg' }, { surname: 'Ekelöv', formerNames: [{ type: 'birth', surname: 'Berg' }] }]) expect(codes(about('erika', tree(wife), rec('Strand, Erika'), 'child')), JSON.stringify(wife)).toContain('surname-differs');
    expect(codes(about('erika', tree({ surname: 'Andersdotter' }, { olof: { ...persons.olof, surname: 'Andersson' } }), rec('Nilsdotter, Erika', 'Andersson, Olof'), 'child'))).toContain('surname-differs');
    expect(codes(about('olof', tree(), rec('Strand, Erika', 'Berg, Olof'), 'child'))).toContain('surname-differs'); // a husband was born with his
  });
  it('is known by the father\'s name when he is in the tree', () => {
    const more = { per: { id: 'per', given: 'Per', surname: 'Strand', sex: 'M' } };
    expect(codes(about('erika', tree({ fatherId: 'per' }, more), rec('Persdotter, Erika'), 'child'))).toContain('surname');
  });
  it('is her own as well when her father has it, or when it is made from his name', () => {
    for (const [surname, father] of [['Ekelöv', { given: 'Per', surname: 'Ekelöv' }], ['Persson', { given: 'Per', surname: 'Strand' }]]) {
      const family = tree({ surname, fatherId: 'per' }, { olof: { ...persons.olof, surname }, per: { id: 'per', sex: 'M', ...father } });
      expect(codes(about('erika', family, rec('Nilsdotter, Erika', `${surname}, Olof`), 'child')), surname).toContain('surname-differs');
      expect(archiveQueriesFor(family.erika, { persons: family, nowYear: 2026 }).queries.find((x) => x.role === 'child').names, surname).toEqual([{ as: 'mother', given: 'Erika', surname }]);
    }
  });
  it('goes by any of her given names, as anybody does whose surname nobody knows', () => {
    for (const surname of ['Ekelöv', '', '?']) {
      expect(codes(about('olof', tree({ given: 'Anna Erika', surname }), rec('Strand, Erika'), 'child')).filter((c) => c.startsWith('partner')), surname).toEqual([]);
      expect(codes(about('olof', tree({ given: 'Anna Erika', surname }), rec('Strand, Hilda'), 'child')), surname).toContain('partner-differs');
    }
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
  describe('and the other parent', () => {
    /** What the record's mother says when Olof has the wife `wife` in the tree, or its father when Erika is the one looked at. */
    const partner = (r) => r.reasons.find((x) => x.code.startsWith('partner'));
    const mother = (rec, wife = {}, more = {}) => { const tree = { ...persons, erika: { ...persons.erika, ...wife }, ...more }; return candidateScore(tree.olof, birth('Hilda', '1889-01-01', 'Nilsson Ekelöv, Olof', rec, 'Sälgsjö'), { persons: tree, places, role: 'child' }); };
    it('is another one when only the given name is the same', () => {
      const r = mother('Berg, Erika');
      expect(partner(r)).toEqual({ code: 'partner-given', text: 'partnerns förnamn stämmer, men inte efternamnet (Berg, Erika)', points: 0 });
      expect(r.level).toBe('maybe'); expect(mother('Strand, Erika').level).toBe('strong');
      expect(partner(score('erika', birth('Hilda', '1889-01-01', 'Larsson Berg, Olof', 'Strand, Erika', 'Sälgsjö'), 'child')).code).toBe('partner-given');
    });
    it('is known by any of the surnames the tree has, or by a patronymic made from the father\'s name', () => {
      expect(partner(mother('Berg, Erika', { formerNames: [{ type: 'birth', surname: 'Berg' }] })).code).toBe('partner');
      expect(partner(mother('Persdotter, Erika', { fatherId: 'per' }, { per: { id: 'per', given: 'Pehr', surname: 'Strand', sex: 'M' } })).code).toBe('partner');
      expect(partner(mother('Persdotter, Erika')).code).toBe('partner-given');
      expect(partner(score('erika', birth('Hilda', '1889-01-01', 'Nilsson, Olof', 'Strand, Erika', 'Sälgsjö'), 'child')).code).toBe('partner');
    });
    it('is not doubted for a surname that nobody has written', () => {
      expect(partner(mother('Erika')).code).toBe('partner'); expect(partner(mother('Berg, Erika', { surname: '' })).code).toBe('partner');
    });
    it('can go by the second of the given names, when the surname fits', () => {
      const r = mother('Strand, Stina', { given: 'Anna Stina' });
      expect(partner(r)).toEqual({ code: 'partner', text: 'partnerns efternamn och ett av förnamnen stämmer (Strand, Stina)', points: 12 }); expect(r.level).toBe('strong');
      expect(partner(mother('Berg, Stina', { given: 'Anna Stina' })).code).toBe('partner-differs');
      expect(partner(mother('Strand, Anna Maria', { given: 'Anna Stina' })).points).toBe(12); // one name of two, and she has another besides
      const second = { berta: { id: 'berta', given: 'Berta', surname: 'Holm', sex: 'K' }, hans: { id: 'hans', given: 'Hans', fatherId: 'olof', motherId: 'berta' } };
      expect(partner(mother('Strand, Stina', { given: 'Anna Stina' }, second)).points).toBe(12); expect(partner(mother('Strand, Stina', { given: 'Anna Stina', surname: '' }, second))).toBeUndefined();
    });
    // Erika was born in 1860 and died in 1940 in the tree, and the record is from 1889.
    it('is nobody who was dead that year: he can have married again', () => {
      for (const wife of [{ deathDate: '1888-12-30' }, { deathDate: 'före 1880' }]) for (const rec of ['Strand, Erika', 'Berg, Anna']) expect(partner(mother(rec, wife)), `${rec} ${JSON.stringify(wife)}`).toBeUndefined();
    });
    it('is nobody who was a child, or past having children, but another name still speaks against', () => {
      for (const wife of [{ birthDate: '1876' }, { birthDate: 'efter 1880' }, { birthDate: '1838' }]) {
        for (const rec of ['Strand, Erika', 'Berg, Erika', 'Erika']) expect(partner(mother(rec, wife)), `${rec} ${JSON.stringify(wife)}`).toBeUndefined();
        expect(partner(mother('Berg, Anna', wife)).code, JSON.stringify(wife)).toBe('partner-differs');
      }
    });
    it('is somebody who was there that year, as far as the tree knows', () => {
      for (const wife of [{ deathDate: '1889-01-01' }, { deathDate: 'efter 1880' }, { birthDate: '1875' }, { birthDate: 'före 1870' }, { birthDate: 'mellan 1870 och 1880' }, { birthDate: '1839' }, { birthDate: '', deathDate: '' }]) expect(partner(mother('Strand, Erika', wife)).code, JSON.stringify(wife)).toBe('partner');
    });
    it('can be a father who died before the child was born', () => {
      const father = (deathDate) => { const tree = { ...persons, olof: { ...persons.olof, deathDate } }; return partner(candidateScore(tree.erika, birth('Hilda', '1889-02-01', 'Ekelöv, Olof', 'Strand, Erika', 'Sälgsjö'), { persons: tree, places, role: 'child' })); };
      expect(father('1888-10-10').code).toBe('partner'); expect(father('1887-10-10')).toBeUndefined();
    });
    it('is the other one of two when the first was dead', () => {
      const second = { anna: { id: 'anna', given: 'Anna', surname: 'Berg', sex: 'K', birthDate: '1865' }, hans: { id: 'hans', given: 'Hans', fatherId: 'olof', motherId: 'anna' } };
      expect(partner(mother('Strand, Erika', { deathDate: '1886' }, second)).code).toBe('partner-differs'); expect(partner(mother('Berg, Anna', { deathDate: '1886' }, second)).code).toBe('partner');
    });
    it('was old enough, and alive, when the record is of a wedding', () => {
      const bride = (wife) => { const tree = { ...persons, erika: { ...persons.erika, ...wife } }; return partner(candidateScore(tree.olof, wedding('Ekelöv, Olof', 'Strand, Erika', '1889-02-28'), { persons: tree, places, role: 'marriage' })); };
      expect(bride({ birthDate: '1876' })).toBeUndefined(); expect(bride({ deathDate: '1888' })).toBeUndefined(); expect(bride({ birthDate: '1820' }).code).toBe('partner');
    });
    it('is the best of those the tree has', () => {
      const second = { anna: { id: 'anna', given: 'Erika', surname: 'Berg', sex: 'K' }, hans: { id: 'hans', given: 'Hans', surname: 'Ekelöv', fatherId: 'olof', motherId: 'anna' } };
      expect(partner(mother('Berg, Erika', {}, second)).code).toBe('partner');
    });
  });
  it('takes a patronymic for right when it fits the person\'s own father, with or without a family name after it', () => {
    const surname = (father) => score('olof', birth('Hilda', '1890-01-01', father, 'Strand, Erika', 'Sälgsjö'), 'child').reasons.find((x) => x.code.startsWith('surname'));
    expect(surname('Nilsson, Olof')).toEqual({ code: 'surname', text: 'patronymikonet Nilsson stämmer med personens far (Nils)', points: 10 });
    expect(surname('Nilsson Berg, Olof')).toEqual(surname('Nilsson, Olof'));
    expect(surname('Larsson, Olof').code).toBe('surname-differs');
    expect(surname('Nilsson Ekelöv, Olof').text).toBe('efternamnet stämmer');
  });
  it('knows the person by the other names that the tree has: one as a soldier, one from an earlier marriage', () => {
    const olof = { ...persons.olof, formerNames: [{ type: 'aka', surname: 'Modig' }, { type: 'aka', given: 'Olaus' }, { type: 'married', surname: 'Berg' }, { type: 'birth', surname: 'Hagelin' }] };
    const says = (father) => candidateScore(olof, birth('Hilda', '1890-01-01', father, 'Strand, Erika', 'Sälgsjö'), { persons: { ...persons, olof }, places, role: 'child' }).reasons.slice(0, 2).map((x) => x.text);
    for (const surname of ['Modig', 'Berg', 'Hagelin', 'Ekelöv']) expect(says(`${surname}, Olof`), surname).toEqual([`förnamnet stämmer (${surname}, Olof)`, 'efternamnet stämmer']);
    expect(says('Modig, Olaus')[0]).toBe('ett av förnamnen stämmer (Modig, Olaus)');
    expect(says('Lindmark, Olof')[1]).toBe('efternamnet stämmer inte (Lindmark)');
    // The question is asked by the name from birth first, then by the others.
    expect(archiveQueriesFor(olof, { persons: { ...persons, olof }, places, nowYear: 2026 }).queries.find((x) => x.role === 'child').names.map((n) => `${n.as} ${n.given} ${n.surname}`)).toEqual(['father Olof Hagelin', 'father Olof Ekelöv', 'father Olof Modig', 'father Olof Berg']);
  });
  it('knows either half of a surname that the tree has both the patronymic and the family name in', () => {
    const olof = { ...persons.olof, surname: 'Nilsson Ekelöv', fatherId: undefined }, tree = { ...persons, olof };
    const surname = (father) => candidateScore(olof, birth('Hilda', '1890-01-01', father, 'Strand, Erika', 'Sälgsjö'), { persons: tree, places, role: 'child' }).reasons.find((x) => x.code.startsWith('surname')).code;
    for (const father of ['Nilsson, Olof', 'Ekelöv, Olof', 'Nilsson Ekelöv, Olof', 'Nilss, Olof']) expect(surname(father), father).toBe('surname');
    expect(surname('Larsson, Olof')).toBe('surname-differs');
  });
  it('rejects a child born after the parent died', () => {
    const late = birth('Hilda', '1935-01-01', 'Nilsson Ekelöv, Olof', 'Strand, Erika', 'Sälgsjö');
    const r = score('olof', late, 'child'); expect(r.score).toBe(0); expect(codes(r)).toContain('after-death');
  });
  it('lets a father have a child the year after he died, but not a mother', () => {
    const tree = { ...persons, olof: { ...persons.olof, deathDate: '1890-12-01' }, erika: { ...persons.erika, deathDate: '1890-12-01' } };
    const then = (id, year) => codes(candidateScore(tree[id], birth('Hilda', `${year}-05-01`, 'Ekelöv, Olof', 'Strand, Erika'), { persons: tree, role: 'child' })).includes('after-death');
    expect([then('olof', 1891), then('olof', 1892)]).toEqual([false, true]); expect([then('erika', 1890), then('erika', 1891)]).toEqual([false, true]);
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
    for (const id of ['olof', 'erika']) expect(candidateScore({ ...persons[id], sex: '' }, child, ctx('child')), id).toMatchObject({ level: 'strong', score: score(id, child, 'child').score });
    for (const id of ['olof', 'erika']) expect(candidateScore({ ...persons[id], sex: '' }, wedding('Ekelöv, Olof', 'Strand, Erika', '1884-02-28', 'Tallmora'), ctx('marriage')), id).toMatchObject({ level: 'strong', score: 100 });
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
    const r = candidateScore(unwed.olof, real, ctx('marriage', { persons: unwed }));
    expect(codes(r)).toContain('age'); expect(r.level).toBe('strong');
  });
  it('goes by the wedding that fits best, when the tree has more than one', () => {
    const olof = { ...persons.olof, events: [{ type: 'Vigsel', date: '1884-02-28' }, { type: 'Vigsel', date: '1901-03-04' }, { type: 'Vigsel' }] };
    for (const date of ['1884-02-28', '1901-03-04']) expect(codes(candidateScore(olof, wedding('Ekelöv, Olof', 'Holm, Anna', date), ctx('marriage'))), date).toContain('date-exact');
  });
  it('takes nothing else that happened for a wedding', () => {
    const olof = { ...unwed.olof, events: [{ type: 'Flytt', date: '1901-03-04' }, { type: 'Vigsel' }] }, tree = { ...unwed, olof };
    expect(codes(candidateScore(olof, wedding('Ekelöv, Olof', 'Strand, Erika', '1884-02-28'), { persons: tree, role: 'marriage' }))).toEqual(['name-given', 'surname', 'partner', 'age']);
    expect(archiveQueriesFor(olof, { persons: tree, nowYear: 2026 }).queries.filter((x) => x.role === 'marriage').map((x) => x.label)).toEqual(['Vigsel (årtal okänt, söker 1875–1888)']);
  });
  it('can be in the year of the death', () => {
    expect(codes(score('olof', wedding('Ekelöv, Olof', 'Holm, Anna', '1930'), 'marriage'))).not.toContain('after-death');
  });
  it('rejects a wedding after the death', () => {
    const r = score('olof', wedding('Nilsson Ekelöv, Olof', 'Holm, Anna', '1935-01-01', 'Tallmora'), 'marriage');
    expect(codes(r)).toContain('after-death'); expect(r.score).toBeLessThan(ARCHIVE_SCORE.weak);
  });
  it('scores a record of the wrong kind for the role as nothing', () => {
    expect(score('olof', real, 'birth').score).toBe(0); expect(score('olof', birth('Elin', '1887'), 'marriage').score).toBe(0);
  });
});

describe('a wedding that the tree has on one of the spouses', () => {
  // The app saves it on the person whose card it was entered on, and shows it on both.
  const tree = { ...persons, olof: { ...persons.olof, events: [] } }, search = { persons: tree, places, role: 'marriage', nowYear: 2026 };
  it('gives the other one the date as well', () => {
    const says = (date, more = {}) => codes(candidateScore(tree.olof, wedding('Ekelöv, Olof', 'Strand, Erika', date, 'Tallmora'), { ...search, ...more }));
    expect(says('1884-02-28')).toContain('date-exact'); expect(says('1900-01-01')).toContain('date-far');
    const others = { ...tree, erika: { ...persons.erika, events: [{ type: 'Vigsel', date: '1910-01-01', withId: 'nils' }, { type: 'Vigsel', date: '1911-01-01' }] } }; // her weddings with somebody else, or nobody knows whom
    expect(says('1884-02-28', { persons: others })).toContain('age');
  });
  it('is looked for in its year from either card', () => {
    const marriages = (id) => archiveQueriesFor(tree[id], search).queries.filter((x) => x.role === 'marriage').map((x) => [x.label, x.yearMin, x.yearMax]);
    expect(marriages('olof')).toEqual([['Vigsel 1884', 1883, 1885]]); expect(marriages('erika')).toEqual(marriages('olof'));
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
  it('counts Ersson and Eriksson as the same too', () => {
    for (const [a, b] of [['Ersson', 'Eriksson'], ['Eriksson', 'Ersson'], ['Erichsson', 'Erss.'], ['Ersdotter', 'Eriksdotter']]) expect(surnameOf(a, b), `${a} / ${b}`).toBe('surname');
  });
  it('counts Jansson as either of Jonsson and Johansson, which are two names', () => {
    for (const a of ['Jansson', 'Johnsson']) for (const b of ['Jonsson', 'Johansson']) expect(surnameOf(a, b), `${a} / ${b}`).toBe('surname');
    expect(surnameOf('Jonsson', 'Johansson')).toBe('surname-differs');
  });
  it('knows a daughter by it in every way that it is shortened', () => {
    for (const a of ['Olofsd:r', 'Olofsdr.', 'Olsd.', 'Olofsdtr', 'Olofsdot.']) { expect(surnameOf(a, 'Olofsdotter'), a).toBe('surname'); expect(surnameOf('Olsdotter', a), a).toBe('surname'); }
  });
  it('keeps the sons of different fathers apart', () => {
    for (const [a, b] of [['Olsson', 'Persson'], ['Olofsson', 'Nilsson'], ['Olsson', 'Ohlin'], ['Ersson', 'Andersson'], ['Ersson', 'Olsson']]) expect(surnameOf(a, b), `${a} / ${b}`).toBe('surname-differs');
  });
  it('does so when their names are one letter apart, too', () => {
    for (const [a, b] of [['Hansson', 'Månsson'], ['Månsson', 'Mattsson'], ['Persson', 'Ersson'], ['Svensson', 'Stensson'], ['Hansdotter', 'Månsdotter']]) { expect(surnameOf(a, b), `${a} / ${b}`).toBe('surname-differs'); expect(surnameOf(b, a), `${b} / ${a}`).toBe('surname-differs'); }
  });
  it('bears with a letter that is wrong in a longer one, and in a family name', () => {
    for (const [a, b] of [['Andersson', 'Andesson'], ['Andersson', 'Anderssn'], ['Gustafsson', 'Gustasson'], ['Mårtensson', 'Martinsson'], ['Göransson', 'Jöransson'], ['Ekelöv', 'Ekelöw'], ['Lindmark', 'Lindmarck'], ['Strand', 'Stran']]) expect(surnameOf(a, b), `${a} / ${b}`).toBe('surname');
    expect(surnameOf('Ekelöv', 'Ekelund')).toBe('surname-differs'); expect(surnameOf('Berg', 'Borg')).toBe('surname-differs');
  });
});

describe('a surname in the tree that looks like a patronymic, when the father is not in the tree', () => {
  /** What the surname says of a father, for somebody without parents in the tree. */
  const says = (person, father, extra = {}) => { const p = { id: 'p', birthDate: '1885', ...person }; return codes(candidateScore(p, { ...birth(p.given, '1885-01-01', father), ...extra }, { persons: { p }, role: 'birth' })).find((c) => c.startsWith('parent-')); };
  const per = { given: 'Per', surname: 'Andersson', sex: 'M' };
  it('speaks for a father with the given name it is made from', () => {
    expect(says(per, 'Larsson, Anders')).toBe('parent-patronym');
  });
  it('does so for a name of two letters as well', () => {
    expect(says({ given: 'Per', surname: 'Bosson' }, 'Larsson, Bo')).toBe('parent-patronym');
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
  it('knows a name in -dotter when it is shortened as well', () => {
    for (const surname of ['Andersd:r', 'Andersdr.', 'Andersd.']) expect(says({ given: 'Anna', surname }, 'Andersson, Nils'), surname).toBe('parent-patronym-differs');
  });
  it('says nothing when the record lacks what it would take to know', () => {
    expect(says(per, 'Nils')).toBeUndefined();
    for (const father of ['Larsson,', 'Larsson, Okänd', 'Larsson, N.N.', 'Okänd']) expect(says(per, father), father).toBeUndefined();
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
    expect(texts).toContain('förnamnet stämmer (Kjersti)'); expect(texts).toContain('moderns förnamn stämmer (Berg, Sissa)');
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
  const elin = (home, cand) => candidateScore(persons.elin, cand, { persons, role: 'birth', places: { pl_sa: typeof home === 'string' ? { name: home } : home } });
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
    for (const home of ['Ångermanland', 'Skåne', 'Västernorrlands län', 'Sverige', 'Sweden', 'Medelpad, Västernorrlands län, Sverige', 'Västernorrland', 'Malmöhus', 'Skaraborg (R)', 'Y', '(AC)', 'Okänd', 'okänd ort', '?']) {
      const r = elin(home, right('Vinnarp'));
      expect(r.level, home).toBe('strong'); expect(codes(r).filter((c) => c.startsWith('parish')), home).toEqual([]);
    }
  });
  it('knows the parish by any of the ways it is written in the tree', () => {
    for (const home of ['Sälgsjö', 'Sälgsjö sn', 'Sälgsjö socken', 'Sälgsjös socken', 'Sälgsjö församling', 'Sälgsjö kyrkoarkiv', 'Sälgsjö (Y)', 'Byn, Sälgsjö sn, Ångermanland', 'Byn (Sälgsjö)', 'Byn i Sälgsjö socken', 'Sälgsjö i Ångermanland', 'Byn; Sälgsjö'])
      expect(codes(elin(home, right('Sälgsjö'))), home).toContain('parish');
    expect(codes(elin('Sälgsjö', right('Sälgsjö stadsförsamling')))).toContain('parish');
  });
  it('goes by the parish that the place has in the tree, not by the name of the village', () => {
    for (const parish of ['Sälgsjö', 'Sälgsjö socken']) expect(codes(elin({ name: 'Byn', parish, county: 'Västernorrlands län' }, right('Sälgsjö'))), parish).toContain('parish');
    expect(codes(elin({ name: 'Sälgsjö', parish: 'Tallmora' }, right('Sälgsjö')))).toContain('parish-differs');
    expect(codes(elin({ name: 'Sälgsjö', parish: 'Ångermanland' }, right('Sälgsjö')))).toContain('parish');
  });
  it('knows the forms that the registers have for some parishes', () => {
    for (const [home, parish] of [['Helsingborgs stadsförsamling', 'Helsingborg Stad'], ['Helsingborg', 'Helsingborg Land'], ['Karlskrona amiralitetsförsamling', 'Karlskrona Amiralitet'], ['Umeå lfs', 'Umeå'],
      ['Undersåker', 'Undersåkers lappförsamling'], ['Malmö Sankt Petri', 'Malmö S:t Petri'], ['Ystads Sankta Maria', 'Ystad S:ta Maria'], ['Visby domkyrkoförsamling', 'Visby'], ['Nicolai, Stockholm', 'Nicolai, Stockholm'],
      ['Ådalsliden', 'Ådals-Liden'], ['Bräkne Hoby', 'Bräkne-Hoby'], ['N. Mellby', 'Norra Mellby'], ['Ö:a Broby sn', 'Östra Broby'], ['Näs', 'Näs ?']])
      expect(codes(elin(home, right(parish))), `${home} / ${parish}`).toContain('parish');
  });
  it('does not take one parish for another that begins in the same way', () => {
    for (const [home, parish] of [['Tallmo', 'Tallmora'], ['Tallmora', 'Tallmo'], ['Sälgsjöås', 'Sälgsjö'], ['Östra Broby', 'Västra Broby'], ['Broby', 'Östra Broby'], ['Nora', 'Norra Mellby'], ['Malmö S:t Petri', 'Malmö Caroli'], ['Lands socken', 'Sälgsjö'], ['Byn (Tallmora)', 'Sälgsjö'], ['Byn i Tallmora socken', 'Sälgsjö']]) expect(codes(elin(home, right(parish))), `${home} / ${parish}`).toContain('parish-differs');
  });
  it('is held against everywhere the family is known from, when the person is a parent or a spouse', () => {
    const child = (parish) => score('olof', birth('Hilda', '1889-01-01', 'Nilsson Ekelöv, Olof', 'Strand, Erika', parish), 'child');
    expect(child('Tallmora').level).toBe('strong'); // where Olof was born
    expect(child('Sälgsjö').level).toBe('strong'); // where Elin was born
    expect(child('Vinnarp').level).toBe('maybe'); expect(codes(child('Vinnarp'))).toContain('parish-differs');
    const banns = (parish) => score('olof', wedding('Nilsson Ekelöv, Olof', 'Strand, Erika', '1884-02-28', parish), 'marriage');
    expect(banns('Tallmora').level).toBe('strong'); expect(banns('Vinnarp').level).toBe('maybe');
    const elsewhere = { ...places, pl_vi: { name: 'Vinnarp' } }; // where he died, or something else happened to one of them
    for (const [id, more] of [['olof', { deathPlace: 'pl_vi' }], ['erika', { deathPlace: 'pl_vi' }], ['olof', { events: [{ type: 'Flytt', placeId: 'pl_vi' }] }], ['erika', { events: [{ type: 'Bosatt', placeId: 'pl_vi' }] }]]) {
      const tree = { ...persons, [id]: { ...persons[id], ...more } }; expect(candidateScore(tree.olof, birth('Hilda', '1889-01-01', 'Nilsson Ekelöv, Olof', 'Strand, Erika', 'Vinnarp'), { persons: tree, role: 'child', places: elsewhere }).level, `${id} ${JSON.stringify(more)}`).toBe('strong');
    }
    // The mother's parish counts for the father too, or the same record would be likely on one card and possible on the other.
    const from = { ...persons, erika: { ...persons.erika, birthPlace: 'pl_vi' } };
    expect(candidateScore(from.olof, birth('Hilda', '1885-01-01', 'Nilsson Ekelöv, Olof', 'Strand, Erika', 'Vinnarp'), { persons: from, role: 'child', places: { ...places, pl_vi: { name: 'Vinnarp' } } }).level).toBe('strong');
  });
  it('is no hit when only the name of a parent or a spouse fits: such namesakes are everywhere', () => {
    const child = (mother, parish) => score('olof', birth('Hilda', '1889-01-01', 'Nilsson Ekelöv, Olof', mother, parish), 'child').level;
    for (const mother of ['Berg, Anna', 'Berg, Erika', '']) expect(child(mother, 'Vinnarp'), mother).toBe('weak');
    expect(child('Strand, Erika', 'Vinnarp')).toBe('maybe'); // the same couple can have moved
    for (const mother of ['Berg, Anna', 'Berg, Erika', '']) expect(child(mother, 'Sälgsjö'), mother).toBe('maybe'); // at home it can be a wife the tree lacks
    const banns = (bride, parish) => candidateScore(unwed.olof, wedding('Nilsson Ekelöv, Olof', bride, '1884-02-28', parish), ctx('marriage', { persons: unwed })).level;
    expect(banns('Berg, Anna', 'Vinnarp')).toBe('weak'); expect(banns('Strand, Erika', 'Vinnarp')).toBe('maybe'); expect(banns('Strand, Erika', 'Sälgsjö')).toBe('strong');
  });
  it('leaves the other parent to decide for a child when the tree has no place for the family', () => {
    const child = (mother) => candidateScore(persons.olof, birth('Hilda', '1889-01-01', 'Nilsson Ekelöv, Olof', mother, 'Vinnarp'), { persons, role: 'child', places: {} }).level;
    expect(child('Berg, Anna')).toBe('weak'); expect(child('Berg, Erika')).toBe('maybe'); expect(child('')).toBe('maybe');
  });
  it('is possible at most for a child when the tree has no place for the family, since many couples have the same names', () => {
    const child = birth('Hilda', '1889-01-01', 'Nilsson Ekelöv, Olof', 'Strand, Erika', 'Vinnarp'), r = candidateScore(persons.olof, child, { persons, role: 'child', places: {} });
    expect(r.level).toBe('maybe'); expect(codes(r).filter((c) => c.startsWith('parish'))).toEqual([]);
    // A birth or a wedding of their own has a date to go by as well.
    expect(candidateScore(persons.olof, wedding('Nilsson Ekelöv, Olof', 'Strand, Erika', '1884-02-28', 'Vinnarp'), { persons, role: 'marriage', places: {} }).level).toBe('strong');
  });
});

describe('what the evidence is worth', () => {
  // The figures in docs/research/archive-registers-prestudy.md were measured with these points. Measure again when one is changed.
  const worth = (r) => Object.fromEntries(r.reasons.map((x) => [x.code, x.points]));
  const of = (id, record, role, tree = persons) => candidateScore(tree[id], record, ctx(role, { persons: tree }));
  it('is 70 points for a likely hit and 40 for a possible one', () => {
    expect(ARCHIVE_SCORE).toEqual({ strong: 70, weak: 40 });
    const alone = { a: { id: 'a', given: 'Olof', surname: 'Ekelöv', sex: 'M' } }, father = (name) => of('a', birth('Elin', '1887', name), 'child', alone);
    expect(father('Ekelöv, Olof')).toMatchObject({ score: 40, level: 'maybe' }); expect(father('Ekelöv, Olov')).toMatchObject({ score: 36, level: 'weak' });
    const tree = { p: { id: 'p', given: 'Elin', surname: 'Larsson', birthDate: '1887', birthPlace: 'pl_sa', motherId: 'm' }, m: { id: 'm', given: 'Erika', sex: 'K' } };
    expect(of('p', birth('Elin', '1887-05-02', 'Persson, Nils', 'Strand, Erika', 'Sälgsjö'), 'birth', tree)).toMatchObject({ score: 70, level: 'strong' });
  });
  it('for somebody\'s own birth', () => {
    expect(worth(of('elin', birth('Elin', '1887-05-02', 'Ekelöv, Olof', 'Strand, Erika', 'Sälgsjö'), 'birth'))).toEqual({ 'name-given': 30, 'date-exact': 35, 'parent-given': 14, 'parent-surname': 4, parish: 14 });
    expect(worth(of('elin', { ...birth('Karl', '1860-05-02', 'Berg, Nils', 'Holm, Anna', 'Vinnarp'), sex: 'M' }, 'birth'))).toEqual({ 'name-differs': -40, 'sex-differs': -40, 'date-far': -35, generation: -15, 'parent-differs': -14, 'parish-differs': -6 });
    const tree = { p: { id: 'p', given: 'Elin', surname: 'Olofsdotter' } };
    expect(worth(of('p', birth('Elin', '1887', 'Berg, Olof'), 'birth', tree))['parent-patronym']).toBe(6); expect(worth(of('p', birth('Elin', '1887', 'Berg, Nils'), 'birth', tree))['parent-patronym-differs']).toBe(-8);
  });
  it('for somebody\'s child', () => {
    expect(worth(of('olof', birth('Hilda', '1889', 'Ekelöv, Olof', 'Strand, Erika', 'Sälgsjö'), 'child'))).toEqual({ 'name-given': 26, surname: 14, partner: 24, age: 8, parish: 12 });
    expect(worth(of('olof', birth('Hilda', '1935', 'Berg, Nils', 'Holm, Anna', 'Vinnarp'), 'child'))).toEqual({ 'name-differs': -40, 'surname-differs': -12, 'partner-differs': -15, age: -40, 'after-death': -50, 'parish-differs': -10 });
    expect(worth(of('olof', birth('Hilda', '1889', 'Ekelöv, Per Olof', 'Holm, Anna'), 'child'))).toEqual({ 'name-given': 14, surname: 14, 'partner-differs': -15, age: 8 });
  });
  it('for somebody\'s wedding', () => {
    expect(worth(of('olof', wedding('Ekelöv, Olof', 'Strand, Erika', '1884-02-28', 'Tallmora'), 'marriage'))).toEqual({ 'name-given': 26, surname: 14, partner: 24, 'date-exact': 35, parish: 12 });
    expect(worth(of('olof', wedding('Ekelöv, Olof', 'Strand, Erika', '1935'), 'marriage', unwed))).toEqual({ 'name-given': 26, surname: 14, partner: 24, 'after-death': -50 });
    expect(worth(of('olof', wedding('Ekelöv, Olof', 'Strand, Erika', '1884'), 'marriage', unwed)).age).toBe(4);
  });
  it('is that of a wedding when the record is of one and nobody says what was looked for, and else that of a birth', () => {
    for (const [id, record, role] of [['olof', wedding('Ekelöv, Olof', 'Strand, Erika', '1884-02-28'), 'marriage'], ['elin', birth('Elin', '1887-05-02', 'Ekelöv, Olof'), 'birth']]) expect(candidateScore(persons[id], record, { persons, places })).toEqual(score(id, record, role));
  });
});

describe('the ages that go for and against', () => {
  /** What the age of Olof or Erika says, when they were born in 1850 and the record is from `age` years later. */
  const says = (id, age, role) => { const p = { ...unwed[id], birthDate: '1850', deathDate: '' }, tree = { ...unwed, [id]: p }, names = ['Ekelöv, Olof', 'Strand, Erika']; const r = candidateScore(p, role === 'child' ? birth('Hilda', `${1850 + age}`, ...names) : wedding(...names, `${1850 + age}`), { persons: tree, role }).reasons.find((x) => x.code === 'age'); return r ? r.points : 0; };
  const row = (id, role, ages) => ages.map((age) => says(id, age, role));
  it('for a mother: likely from 15 to 46, impossible under 14 and after 50', () => {
    expect(row('erika', 'child', [13, 14, 15, 46, 47, 50, 51])).toEqual([-45, 0, 8, 8, 0, 0, -40]);
  });
  it('for a father: likely from 15 to 65, impossible under 14 and after 69', () => {
    expect(row('olof', 'child', [13, 14, 15, 65, 66, 69, 70])).toEqual([-45, 0, 8, 8, 0, 0, -40]);
  });
  it('for a parent whose sex is unknown: in between', () => {
    const at = (age) => { const p = { id: 'p', given: 'Olof', surname: 'Ekelöv', birthDate: '1850' }, r = candidateScore(p, birth('Hilda', `${1850 + age}`, 'Ekelöv, Olof'), { persons: { p }, role: 'child' }).reasons.find((x) => x.code === 'age'); return r ? r.points : 0; };
    expect([55, 56, 59, 60].map(at)).toEqual([8, 0, 0, -40]);
  });
  it('for a wedding: likely from 16 to 70, impossible under 14 and never too late', () => {
    expect(row('olof', 'marriage', [13, 14, 15, 16, 70, 71, 95])).toEqual([-45, 0, 0, 4, 4, 0, 0]);
  });
  it('says nothing when the tree has no year of birth, or the record no date', () => {
    for (const [birthDate, date] of [['', '1889'], ['1850', ''], ['1850', undefined]]) for (const role of ['child', 'marriage']) {
      const p = { ...unwed.olof, birthDate, deathDate: '' }, r = candidateScore(p, role === 'child' ? birth('Hilda', date, 'Ekelöv, Olof') : wedding('Ekelöv, Olof', 'Strand, Erika', date), { persons: { ...unwed, olof: p }, role }); expect(codes(r).filter((c) => c === 'age' || c.startsWith('date')), `${role} ${birthDate} ${date}`).toEqual([]);
    }
  });
});

describe('one search, many records', () => {
  /** The same tree, which notes every time somebody goes through all of it. */
  const watched = () => { const seen = { times: 0 }; return { seen, persons: new Proxy(persons, { ownKeys: (t) => { seen.times++; return Reflect.ownKeys(t); } }) }; };
  const children = Array.from({ length: 40 }, (_, i) => birth(['Elin', 'Hilda', 'Karl'][i % 3], `${1880 + (i % 12)}-01-01`, 'Nilsson Ekelöv, Olof', i % 2 ? 'Strand, Erika' : 'Berg, Anna', 'Sälgsjö'));
  it('goes through the tree once for all the records of a search', () => {
    const { seen, persons: tree } = watched(), search = { persons: tree, places, role: 'child' };
    for (const c of children) candidateScore(tree.olof, c, search);
    expect(seen.times).toBe(1);
  });
  it('does not go through it at all for a person\'s own birth, which needs the parents only', () => {
    const { seen, persons: tree } = watched(), search = { persons: tree, places, role: 'birth' };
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

describe('what to look for', () => {
  const q = (id, extra) => archiveQueriesFor(persons[id], { persons, places, nowYear: 2026, ...extra });
  const about = (r, role) => r.queries.find((x) => x.role === role);
  it('refuses a living person, even when called directly', () => {
    const r = q('maja'); expect(r.refused).toBe('living'); expect(r.queries).toEqual([]);
    const zack = { id: 'z', given: 'Zack', birthDate: '1990-01-01' };
    expect(archiveQueriesFor(zack, { persons: { z: zack }, nowYear: 2026 }).refused).toBe('living');
    const unknownAge = { id: 'u', given: 'Uno', surname: 'Ek' };
    expect(archiveQueriesFor(unknownAge, { persons: { u: unknownAge }, nowYear: 2026 }).refused).toBe('living');
    expect(archiveQueriesFor(null, { persons }).refused).toBe('unknown');
  });
  it('looks for a person\'s own birth by the parents, the father first, and where the tree has it', () => {
    expect(about(q('elin'), 'birth')).toMatchObject({ kind: 'birth', names: [{ as: 'father', given: 'Olof', surname: 'Ekelöv' }, { as: 'mother', given: 'Erika', surname: 'Strand' }], places: ['Sälgsjö'], yearMin: 1886, yearMax: 1888 });
    expect(about(q('olof'), 'birth')).toMatchObject({ names: [{ as: 'father', given: 'Nils', surname: 'Ekelöv' }], places: ['Tallmora'], yearMin: 1854, yearMax: 1856 });
  });
  it('names the parish of a place rather than the village', () => {
    expect(about(q('elin', { places: { pl_sa: { name: 'Byn', parish: 'Sälgsjö' } } }), 'birth').places).toEqual(['Sälgsjö']);
  });
  it('looks for a marriage by the person\'s own name in the wedding year, and for children over the years of having them', () => {
    const r = q('olof');
    expect(about(r, 'marriage')).toMatchObject({ kind: 'marriage', names: [{ as: 'groom', given: 'Olof', surname: 'Ekelöv' }], yearMin: 1883, yearMax: 1885 });
    expect(about(r, 'child')).toMatchObject({ kind: 'birth', names: [{ as: 'father', given: 'Olof', surname: 'Ekelöv' }], yearMin: 1871, yearMax: 1915 });
    expect(about(r, 'child').places.sort()).toEqual(['Sälgsjö', 'Tallmora']); // where the children were born, and he himself
    expect(about(q('erika'), 'marriage').names[0].as).toBe('bride'); expect(about(q('erika'), 'child').names[0].as).toBe('mother');
  });
  it('looks on both sides when the sex is unknown', () => {
    const r = archiveQueriesFor({ ...persons.olof, sex: '' }, { persons, nowYear: 2026 });
    expect(about(r, 'marriage').names.map((n) => n.as)).toEqual(['groom', 'bride']); expect(about(r, 'child').names.map((n) => n.as)).toEqual(['father', 'mother']);
  });
  it('searches a year alone or a full date one year either side, and a "ca" date three', () => {
    const at = (birthDate) => about(archiveQueriesFor({ ...persons.nils, birthDate }, { persons, nowYear: 2026 }), 'child');
    const own = (birthDate) => about(archiveQueriesFor({ ...persons.olof, birthDate }, { persons, nowYear: 2026 }), 'birth');
    expect(own('1820')).toMatchObject({ yearMin: 1819, yearMax: 1821 });
    expect(own('ca 1820')).toMatchObject({ yearMin: 1817, yearMax: 1823 });
    expect(own('1820-06-15')).toMatchObject({ yearMin: 1819, yearMax: 1821 });
    expect(at('1820')).toMatchObject({ yearMin: 1836, yearMax: 1880 });
  });
  it('searches all the years that an open date leaves, as far as the family allows', () => {
    const at = (birthDate, role = 'birth', more = {}) => { const r = about(archiveQueriesFor({ ...persons.olof, birthDate, ...more }, { persons, nowYear: 2026 }), role); return [r.yearMin, r.yearMax]; };
    expect(at('mellan 1850 och 1860')).toEqual([1849, 1861]);
    expect(at('mellan 1800 och 1900')).toEqual([1836, 1871]);
    expect(at('före 1850')).toEqual([1836, 1851]); // the father was born in 1820
    expect(at('efter 1850')).toEqual([1849, 1871]); // and the eldest child in 1887
    const alone = { id: 'a', given: 'Alma', surname: 'Ek', sex: 'K', birthPlace: 'pl_sa', deathDate: 'efter 1890' }, own = (birthDate, role) => { const r = about(archiveQueriesFor({ ...alone, birthDate }, { persons: { a: alone }, places, nowYear: 2026 }), role); return [r.yearMin, r.yearMax]; };
    expect(own('före 1850', 'birth')).toEqual([1811, 1851]); expect(own('efter 1850', 'birth')).toEqual([1849, 1889]);
    expect(own('1850', 'child')).toEqual([1866, 1896]); // she can have lived long after 1890
    expect(own('mellan 1850 och 1860', 'child')).toEqual([1871, 1901]); // from the middle, without children to go by
    expect(at('före 1830')).toEqual([1791, 1831]); // the father was ten then, so one of the dates is wrong: the person's own goes first
  });
  it('goes by all the years that the dates of the parents and the children leave', () => {
    const p = { id: 'p', given: 'Lars', surname: 'Ek', sex: 'M', fatherId: 'f', deathDate: '1900-01-01' }, own = (father, child) => { const r = about(archiveQueriesFor(p, { persons: { p, f: { id: 'f', given: 'Per', surname: 'Ek', sex: 'M', birthDate: father }, c: { id: 'c', given: 'Nils', surname: 'Ek', birthDate: child, fatherId: 'p' } }, nowYear: 2026 }), 'birth'); return r && [r.yearMin, r.yearMax]; };
    expect(own('före 1800', '1830')).toEqual([1775, 1814]); // the father can have been born long before 1800
    expect(own('1800', 'efter 1830')).toEqual([1816, 1855]);
    expect(own('mellan 1790 och 1800', '1840')).toEqual([1806, 1824]);
  });
  it('looks for a wedding in all the years that its date leaves', () => {
    const at = (date) => { const r = about(archiveQueriesFor({ ...unwed.olof, events: [{ type: 'Vigsel', date }] }, { persons: unwed, nowYear: 2026 }), 'marriage'); return [r.label, r.yearMin, r.yearMax]; };
    expect(at('mellan 1884 och 1888')).toEqual(['Vigsel mellan 1884 och 1888', 1883, 1889]);
    expect(at('före 1888')).toEqual(['Vigsel före 1888', 1871, 1889]); // sixteen years after his birth at the earliest
    expect(at('ca 1884')).toEqual(['Vigsel ca 1884', 1881, 1887]); expect(at('1884-02-28')).toEqual(['Vigsel 1884', 1883, 1885]);
  });
  it('keeps the neighbouring year when a firm date is next to New Year', () => {
    const at = (birthDate) => about(archiveQueriesFor({ ...persons.olof, birthDate }, { persons, nowYear: 2026 }), 'birth');
    expect(at('1820-12-30')).toMatchObject({ yearMin: 1819, yearMax: 1821 });
    expect(at('1820-01-02')).toMatchObject({ yearMin: 1819, yearMax: 1821 });
  });
  it('asks once for each year with a wedding, the earliest first', () => {
    const events = ['1900-05-05', '1884-02-28', '1910-01-01', '1893-07-07', '1884-09-09'].map((date) => ({ type: 'Vigsel', date }));
    const r = archiveQueriesFor({ ...persons.olof, events }, { persons, nowYear: 2026 });
    expect(r.queries.filter((x) => x.role === 'marriage').map((x) => x.label)).toEqual(['Vigsel 1884', 'Vigsel 1893', 'Vigsel 1900', 'Vigsel 1910']);
  });
  it('limits a woman\'s children to her childbearing years and her lifetime', () => {
    expect(about(q('erika'), 'child')).toMatchObject({ yearMin: 1876, yearMax: 1906 });
  });
  it('ends the children with the death: the same year for a mother, the year after for a father', () => {
    const last = (id, deathDate) => about(archiveQueriesFor({ ...persons[id], deathDate }, { persons, nowYear: 2026 }), 'child').yearMax;
    expect(last('erika', '1890-05-05')).toBe(1890); expect(last('olof', '1890-05-05')).toBe(1891);
  });
  it('looks for neither a wedding nor children of somebody who died as a child', () => {
    const at = (deathDate, birthDate = '1850-01-01') => { const p = { id: 'p', given: 'Lars', surname: 'Ek', sex: 'M', birthDate, deathDate, birthPlace: 'pl_sa' }, r = archiveQueriesFor(p, { persons: { p }, places, nowYear: 2026 }); return [r.queries.map((x) => x.role), r.skipped.map((x) => x.reason)]; };
    expect(at('1861-01-01')).toEqual([['birth'], ['dog före 16 års ålder', 'personen dog före barnafödande ålder']]);
    expect(at('1865-12-01')[1]).toContain('dog före 16 års ålder'); expect(at('1866-01-01')).toEqual([['birth', 'marriage', 'child'], []]);
    expect(at('1872-01-01', 'mellan 1850 och 1860')).toEqual([['birth', 'marriage', 'child'], []]); // he can have been twenty-two
  });
  it('searches an undated marriage over the years it can have happened, narrowed by the first child', () => {
    const m = about(archiveQueriesFor(unwed.olof, { persons: unwed, nowYear: 2026 }), 'marriage');
    expect(m).toMatchObject({ yearMin: 1875, yearMax: 1888 }); expect(m.label).toContain('årtal okänt');
    // A child from before the parent was grown up: one of the years is wrong, and the child's is the one that a wedding goes with.
    const born = (birthDate) => { const tree = { ...unwed, olof: { ...unwed.olof, birthDate } }, r = about(archiveQueriesFor(tree.olof, { persons: tree, nowYear: 2026 }), 'marriage'); return [r.yearMin, r.yearMax]; };
    expect(born('1880')).toEqual([1875, 1888]); expect(born('1873')).toEqual([1875, 1888]); expect(born('1872')).toEqual([1888, 1888]);
  });
  it('uses the birth surname for a married woman', () => {
    const stina = { id: 'stina', given: 'Stina', surname: 'Ekelöv', sex: 'K', birthDate: '1870', deathDate: '1950', formerNames: [{ type: 'birth', surname: 'Berg' }], events: [{ type: 'Vigsel', date: '1900-06-01' }] };
    expect(about(archiveQueriesFor(stina, { persons: { stina }, nowYear: 2026 }), 'marriage').names).toEqual([{ as: 'bride', given: 'Stina', surname: 'Berg' }]);
  });
  it('looks in the parish alone for somebody without parents in the tree, since the register has no surname for a child', () => {
    const lisa = { id: 'l', given: 'Lisa', surname: 'Ek', sex: 'K', birthDate: '1870-01-01', deathDate: '1930', birthPlace: 'pl_sa' };
    expect(about(archiveQueriesFor(lisa, { persons: { l: lisa }, places, nowYear: 2026 }), 'birth')).toMatchObject({ names: [], places: ['Sälgsjö'], near: false });
    const nowhere = archiveQueriesFor({ ...lisa, birthPlace: '' }, { persons: { l: lisa }, places, nowYear: 2026 });
    expect(about(nowhere, 'birth')).toBeUndefined(); expect(nowhere.skipped.find((x) => x.role === 'birth').reason).toBe('trädet har varken föräldrar eller födelseort');
  });
  it('never looks by a living parent\'s name', () => {
    const parent = { id: 'f', given: 'Fredrik', surname: 'Ek', sex: 'M', birthDate: '1960-01-01' };
    const kid = { id: 'k', given: 'Kim', surname: 'Ek', sex: 'M', birthDate: '1985-01-01', deathDate: '2005-01-01', fatherId: 'f' };
    const r = archiveQueriesFor(kid, { persons: { f: parent, k: kid }, places, nowYear: 2026 });
    expect(about(r, 'birth')).toBeUndefined(); expect(r.skipped.find((x) => x.role === 'birth').reason).toContain('levande');
    const known = { ...kid, birthPlace: 'pl_sa' }, placed = archiveQueriesFor(known, { persons: { f: parent, k: known }, places, nowYear: 2026 });
    expect(about(placed, 'birth')).toMatchObject({ names: [], places: ['Sälgsjö'] });
    expect(JSON.stringify([r, placed])).not.toContain('Fredrik');
  });
  it('does not look for somebody who has a surname only: the registers are looked up by both names', () => {
    const child = { id: 'c', given: 'Elof', surname: 'Ek', birthDate: '1887-05-02', deathDate: '1950', fatherId: 'f', motherId: 'm' };
    const father = { id: 'f', surname: 'Ek', sex: 'M', birthDate: '1850', deathDate: '1900' }, mother = { id: 'm', given: 'Erika', surname: 'Strand', sex: 'K', birthDate: '1855', deathDate: '1900' };
    for (const given of ['', '?', 'N.N.']) {
      const tree = { c: child, f: { ...father, given }, m: mother }, r = archiveQueriesFor(child, { persons: tree, nowYear: 2026 });
      expect(about(r, 'birth').names, given).toEqual([{ as: 'mother', given: 'Erika', surname: 'Strand' }]);
      expect(archiveQueriesFor(tree.f, { persons: tree, nowYear: 2026 }).skipped.filter((x) => x.reason === 'namn saknas').map((x) => x.role), given).toEqual(['marriage', 'child']);
    }
  });
  it('has no surname to look up when nobody knows it', () => {
    for (const surname of ['?', 'N.N.', 'Okänd', 'Ekelöv']) { const tree = { ...persons, erika: { ...persons.erika, surname } }; expect(about(archiveQueriesFor(tree.elin, { persons: tree, nowYear: 2026 }), 'birth').names[1], surname).toEqual({ as: 'mother', given: 'Erika', surname: '' }); }
  });
  it('has the other names to try after the first ones: a man\'s other surnames, the halves of a double one, and what somebody was called', () => {
    const tree = { ...persons, olof: { ...persons.olof, given: 'Lars Olof', callName: 'Olof', surname: 'Nilsson Ekelöv', formerNames: [{ type: 'aka', surname: 'Modig' }] }, erika: { ...persons.erika, given: 'Anna Erika', callName: 'Erika', surname: 'Ekelöv', formerNames: [{ type: 'birth', surname: 'Persdotter Strand' }] } };
    const names = (id, role) => about(archiveQueriesFor(tree[id], { persons: tree, nowYear: 2026 }), role).names.map((n) => `${n.as} ${n.given} ${n.surname}`);
    expect(names('elin', 'birth')).toEqual(['father Lars Ekelöv', 'mother Anna Strand', 'father Lars Nilsson', 'father Lars Modig', 'father Olof Ekelöv', 'father Olof Nilsson', 'father Olof Modig', 'mother Anna Persdotter', 'mother Erika Strand', 'mother Erika Persdotter']);
    expect(names('erika', 'child')).toEqual(['mother Anna Strand', 'mother Anna Persdotter', 'mother Erika Strand', 'mother Erika Persdotter']);
  });
  it('does not try the same name twice', () => {
    const tree = { ...persons, olof: { ...persons.olof, callName: 'Olof', formerNames: [{ type: 'aka', surname: 'Ekelöf' }, { type: 'birth', surname: 'Ekelöv' }] } };
    expect(about(archiveQueriesFor(tree.olof, { persons: tree, nowYear: 2026 }), 'child').names.map((n) => n.surname)).toEqual(['Ekelöv', 'Ekelöf']);
    const pelle = { ...persons.olof, given: 'Per', callName: 'Pehr' }; expect(about(archiveQueriesFor(pelle, { persons, nowYear: 2026 }), 'child').names).toEqual([{ as: 'father', given: 'Per', surname: 'Ekelöv' }]);
  });
  it('looks by a wife\'s surname when it can be her own, though her husband has the same', () => {
    const anders = { given: 'Anders', surname: 'Persson' }, tree = { ...persons, olof: { ...persons.olof, ...anders }, erika: { ...persons.erika, surname: 'Persson' } };
    expect(about(archiveQueriesFor(tree.erika, { persons: tree, nowYear: 2026 }), 'child').names).toEqual([{ as: 'mother', given: 'Erika', surname: 'Persson' }]);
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
    expect(about(archiveQueriesFor(p, { persons: { p, f, c }, nowYear: 2026 }), 'birth')).toMatchObject({ yearMin: 1816, yearMax: 1834, names: [{ as: 'father', given: 'Per', surname: 'Ek' }] });
  });
  it('looks for the brothers and sisters of the known children over thirty years each way, when the parent has no date', () => {
    const years = (births, extra = {}) => { const p = { id: 'p', given: 'Lars', surname: 'Ek', sex: 'M', ...extra }, tree = { p }; births.forEach((birthDate, i) => { tree[`c${i}`] = { id: `c${i}`, given: 'Nils', birthDate, deathDate: '1899', fatherId: 'p' }; }); const r = about(archiveQueriesFor(p, { persons: tree, nowYear: 2026 }), 'child'); return r && [r.yearMin, r.yearMax]; };
    expect(years(['1850-01-01'])).toEqual([1820, 1880]); expect(years(['1850', '1862'])).toEqual([1832, 1880]);
    expect(years(['1850'], { deathDate: '1866-01-01' })).toEqual([1820, 1867]); // and no longer than to the year after his death
    expect(years(['1850'], { deathDate: '1866-01-01', sex: 'K' })).toEqual([1820, 1866]);
    expect(years(['1850'], { birthDate: 'efter 1825' })).toEqual([1840, 1880]); // nor from before he was sixteen
    expect(years(['1850'], { birthDate: '1825' })).toEqual([1841, 1885]); // his own year goes first
    expect(years([], { deathDate: '1866' })).toBeUndefined();
  });
  it('goes by the year of the baptism when the tree has no birth', () => {
    const olof = { ...persons.olof, birthDate: '', events: [{ type: 'Dop', date: '1855-03-04' }] }, tree = { ...persons, olof }, r = archiveQueriesFor(olof, { persons: tree, places, nowYear: 2026 });
    expect(about(r, 'birth')).toMatchObject({ yearMin: 1854, yearMax: 1856 }); expect(about(r, 'child')).toMatchObject({ yearMin: 1871, yearMax: 1915 });
    const own = (date) => candidateScore(olof, birth('Olof', date, 'Ekelöv, Nils'), { persons: tree, places, role: 'birth' }).reasons.find((x) => x.code.startsWith('date-'));
    expect(own('1855-03-01')).toMatchObject({ code: 'date-year', text: 'samma födelseår', points: 20 }); expect(own('1855-03-04').points).toBe(20); expect(own('1815-03-04').code).toBe('date-far');
    expect(codes(candidateScore(olof, birth('Elin', '1887-05-02', 'Ekelöv, Olof', 'Strand, Erika'), { persons: tree, places, role: 'child' }))).toContain('age');
    // A birth date goes first, and a baptism without a year is none.
    expect(about(archiveQueriesFor({ ...olof, birthDate: 'ca 1850' }, { persons: tree, nowYear: 2026 }), 'birth')).toMatchObject({ yearMin: 1847, yearMax: 1853 });
    expect(candidateScore({ ...olof, events: [{ type: 'Dop', date: '' }, { type: 'Dop' }] }, birth('Olof', '1855'), { persons: tree, role: 'birth' }).reasons.map((x) => x.code)).toEqual(['name-given']);
  });
  it('never asks for more than 60 years or for a year in the future', () => {
    for (const id of ['nils', 'olof', 'erika', 'elin', 'karl']) for (const x of q(id).queries) { expect(x.yearMax - x.yearMin).toBeLessThanOrEqual(60); expect(x.yearMax).toBeLessThanOrEqual(2026); }
    const own = (birthDate, nowYear = 2026) => { const p = { ...persons.olof, fatherId: '', birthDate }, r = archiveQueriesFor(p, { persons: { p }, places, nowYear }), b = about(r, 'birth'); return b ? [b.yearMin, b.yearMax] : r.skipped[0].reason; };
    expect(own('mellan 1801 och 1859')).toEqual([1800, 1860]); expect(own('mellan 1801 och 1860')).toBe('trädet har inga årtal att utgå från');
    expect(own('1887', 1887)).toEqual([1886, 1887]); expect(own('1887', 1886)).toEqual([1886, 1886]); expect(own('1887', 1880)).toBe('trädet har inga årtal att utgå från');
  });
  it('gives a wedding without a date the years from sixteen to fifty-five, when the tree has no children', () => {
    const at = (extra = {}) => { const p = { id: 'p', given: 'Lars', surname: 'Ek', sex: 'M', birthDate: '1850', deathDate: '1920', ...extra }, m = about(archiveQueriesFor(p, { persons: { p }, nowYear: 2026 }), 'marriage'); return [m.yearMin, m.yearMax]; };
    expect(at()).toEqual([1866, 1905]); expect(at({ deathDate: '1890' })).toEqual([1866, 1890]);
  });
});

describe('names that are spelt nearly the same', () => {
  /** Registers with the births of Sälgsjö from 1860 to 1899 and nothing else. */
  const covers = (kind, place, yearMin, yearMax) => kind === 'birth' && place === 'Sälgsjö' && yearMax >= 1860 && yearMin <= 1899;
  const near = (id, extra) => Object.fromEntries(archiveQueriesFor(persons[id], { persons, places, nowYear: 2026, ...extra }).queries.map((x) => [x.role, x.near]));
  it('are not looked for by themselves when nothing says that the parish is covered', () => {
    expect(near('elin')).toMatchObject({ birth: false, marriage: false, child: false });
    expect(near('olof', { covers: () => false })).toEqual({ birth: false, marriage: false, child: false });
  });
  it('are looked for when the registers cover the parish in those years', () => {
    expect(near('elin', { covers })).toMatchObject({ birth: true, marriage: false }); // born there in 1887, but no marriages are covered
    expect(near('olof', { covers })).toEqual({ birth: false, marriage: false, child: true }); // born in Tallmora, with a child born in Sälgsjö
  });
  it('are not when the parish is covered in other years only', () => {
    const early = { ...persons, elin: { ...persons.elin, birthDate: '1840-01-01' } };
    expect(archiveQueriesFor(early.elin, { persons: early, places, covers, nowYear: 2026 }).queries.find((x) => x.role === 'birth').near).toBe(false);
  });
  it('are looked for anywhere when the user asks', () => {
    expect(near('olof', { near: true })).toEqual({ birth: true, marriage: true, child: true });
  });
  it('take a name to begin with', () => {
    const lisa = { id: 'l', given: 'Lisa', birthDate: '1870-01-01', deathDate: '1930', birthPlace: 'pl_sa' };
    expect(archiveQueriesFor(lisa, { persons: { l: lisa }, places, covers, near: true, nowYear: 2026 }).queries.find((x) => x.role === 'birth').near).toBe(false);
  });
});

describe('a record where the given name and the surname belong to different people', () => {
  // A child of some Olof Larsson and some Britta Ekelöv is no child of Olof Ekelöv, though both his names are on the record.
  const mixed = birth('Karl', '1888-04-02', 'Larsson, Olof', 'Ekelöv, Britta', 'Sälgsjö');
  const real = birth('Elin', '1887-05-02', 'Ekelöv, Olof', 'Strand, Erika', 'Sälgsjö');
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
