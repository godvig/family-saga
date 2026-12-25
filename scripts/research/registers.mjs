/* Shared by the measuring scripts in this folder: where the register files are, how to read them, and
   which fields the app would need. Nothing here prints a value from a record. */
import { execFileSync } from 'node:child_process';
import { closeSync, mkdirSync, openSync, readdirSync, readSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export * from './names.mjs';

export const ROOT = fileURLToPath(new URL('../../', import.meta.url));
/** Everything downloaded or built from the registers. private/ is ignored by git. */
export const DATA = resolve(ROOT, 'private/registers');

const BASE = 'https://filer.riksarkivet.se/registerdata/';
export const REGISTERS = {
  births: { url: `${BASE}DDS/Fodda/Fodelse_csv.zip`, id: 'Postid' },
  marriages: { url: `${BASE}DDS/Vigslar/Vigsel_csv.zip`, id: 'Postid' },
  deaths: { url: `${BASE}DDS/Doda/Doda_csv.zip`, id: 'PostID' },
  seamen: { url: `${BASE}${encodeURIComponent('Sjömanshus')}/csv/csv.zip`, id: '' },
};

// Bytes 0x80–0x9f as Windows-1252 has them; the rest of the encoding is the same as ISO-8859-1.
const C1 = '€\u0081‚ƒ„…†‡ˆ‰Š‹Œ\u008dŽ\u008f\u0090‘’“”•–—˜™š›œ\u009džŸ';
const C1_RE = /[\u0080-\u009f]/g;

/** One line as fields. Values with ; or " are quoted, with "" for a quote inside. @param {string} line */
function fields(line) {
  if (!line.includes('"')) return line.split(';');
  const out = [];
  let i = 0;
  while (i <= line.length) {
    if (line[i] === '"') {
      let v = '';
      for (i++; i < line.length; i++) {
        if (line[i] !== '"') v += line[i];
        else if (line[i + 1] === '"') { v += '"'; i++; } else break;
      }
      const end = line.indexOf(';', i);
      out.push(v);
      if (end < 0) break;
      i = end + 1;
    } else {
      const end = line.indexOf(';', i);
      out.push(line.slice(i, end < 0 ? undefined : end));
      if (end < 0) break;
      i = end + 1;
    }
  }
  return out;
}

/** The unpacked files of a register, in name order. @param {string} register */
export const csvFiles = (register) => readdirSync(join(DATA, register, 'csv'), { recursive: true }).map(String).filter((f) => /\.csv$/i.test(f)).sort().map((f) => join(DATA, register, 'csv', f));

/**
 * Reads a file line by line without holding it in memory. No record in these files has a line break
 * inside a field (measure-files.mjs checks that), so a line is a record. The first one is the header.
 * @param {string} file @returns {Generator<string[]>}
 */
export function* readCsv(file) {
  const fd = openSync(file, 'r'), buf = Buffer.allocUnsafe(1 << 24);
  let rest = '';
  try {
    for (let n; (n = readSync(fd, buf, 0, buf.length, null)) > 0;) {
      let text = buf.latin1Slice(0, n);
      if (C1_RE.test(text)) text = text.replace(C1_RE, (c) => C1[c.charCodeAt(0) - 0x80]);
      const lines = (rest + text).split('\n');
      rest = lines.pop() || '';
      for (const l of lines) yield fields(l.endsWith('\r') ? l.slice(0, -1) : l);
    }
    if (rest) yield fields(rest);
  } finally { closeSync(fd); }
}

/** Characters broken before the files were published: UTF-8 read as Windows-1252 (Ã© for é) and a code for a control character. */
const MOJIBAKE = /[ÂÃ][\u0080-\u00bf€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ]/g;
/** @param {string} v */
export function repair(v) {
  let s = v;
  if (s.includes('&#x')) s = s.replace(/&#x[0-9A-F]+;/gi, ' ');
  if (/[ÂÃ]/.test(s)) s = s.replace(MOJIBAKE, (m) => { const i = C1.indexOf(m[1]); return Buffer.from([m.charCodeAt(0), i >= 0 ? 0x80 + i : m.charCodeAt(1)]).toString('utf8'); });
  return s === v ? v : s.replace(/\s+/g, ' ').trim();
}

/**
 * Every record of a register, as a function from column name to value. The files write the word NULL for
 * "nothing here"; it is read as an empty value. `raw: true` leaves both that and broken characters alone.
 * @param {string} register @param {{raw?:boolean}} [opts]
 */
export function* records(register, opts = {}) {
  for (const file of csvFiles(register)) {
    /** @type {Record<string, number>} */ let col = {};
    let row = [];
    const get = (/** @type {string} */ name) => {
      const v = (row[col[name]] || '').trim();
      return opts.raw ? v : v === 'NULL' ? '' : repair(v);
    };
    let first = true;
    for (row of readCsv(file)) {
      if (first) { col = Object.fromEntries(row.map((c, i) => [c.trim(), i]).filter(([c]) => c)); first = false; continue; }
      yield get;
    }
  }
}

/**
 * Copies a file from feat/archive-search, which is not merged, to the data folder, where it can be loaded.
 * @param {string} path @param {string} name what to call the copy @param {string} [ref] another version of the file, as git show takes it
 * @returns {string} where the copy is
 */
export function fromBranch(path, name, ref = `feat/archive-search:${path}`) {
  let text; const file = join(DATA, name);
  try { text = execFileSync('git', ['show', ref], { cwd: ROOT, encoding: 'utf8', maxBuffer: 1 << 26, stdio: ['ignore', 'pipe', 'ignore'] }); } catch { throw new Error(`git has no ${ref} here: fetch the branch feat/archive-search first, or name another version (see registers.mjs)`); }
  // The copy is no code of this folder's: `npm run lint`, which also looks in private/, has to leave it alone.
  mkdirSync(DATA, { recursive: true }); writeFileSync(file, `/* eslint-disable */ ${text}`);
  return file;
}
/**
 * The app's own logic with the matching (candidateScore, archiveQueriesFor) as it was when the registers were studied: on
 * feat/archive-search, so it is read out of git. CORE_REF names another version, such as main:src/core.js for the one in
 * the app. @param {string} [ref] @param {string} [name] what to call the copy @returns {any}
 */
export function loadCore(ref = process.env.CORE_REF, name = 'core-archive-search.cjs') {
  return createRequire(import.meta.url)(fromBranch('src/core.js', name, ref));
}

/** Numbers the volumes: archive reference, volume and the image service's volume id are repeated on every row, so a row carries a number instead. */
export function volumeTable() {
  /** @type {Map<string, number>} */ const table = new Map();
  return { table, of: (/** @type {(c:string)=>string} */ g) => {
    const v = `${g('Referenskod')}\t${g('Volym')}\t${(g('BildID').match(/^(\d{8}|[A-Z]\d{7})(?=_|$)/) || [''])[0]}`;
    let i = table.get(v); if (i === undefined) { i = table.size; table.set(v, i); } return i.toString(36);
  } };
}
const KIND = { födelse: '', vigsel: '', död: '', dop: 'd', begravning: 'b', lysning: 'l', trolovning: 't' };
const kind = (/** @type {string} */ v) => { const k = v.toLowerCase(); return k in KIND ? KIND[/** @type {'dop'} */ (k)] : '?'; };
const imageNo = (/** @type {string} */ b) => { const m = b.match(/_(\d{5})$/); return m ? String(Number(m[1])) : ''; };
/** Age at death, short: years as a number, else months ("3m") or days ("12d"), else a date of birth. @param {(c:string)=>string} g */
const ageAtDeath = (g) => {
  if (/^\d{1,3}$/.test(g('Ar')) && g('Ar') !== '0') return g('Ar');
  const a = g('Alder'), y = a.match(/^(\d{1,3})\s*å/);
  if (/^\d{4}(-|$)/.test(a)) return a;
  if (y && y[1] !== '0') return y[1];
  return /^\d+$/.test(g('Manad')) && g('Manad') !== '0' ? `${g('Manad')}m` : /^\d+$/.test(g('Dag')) ? `${g('Dag')}d` : g('Ar') || a;
};

/**
 * The fields the app would need, per register. `match`: to search and to score a hit. `spell`: Riksarkivet's normalised
 * spelling of the names, only where it folds to something else than the name as written. `cite`: to show the record and
 * make a citation of it (volume, page, image). `row` gives all of them in that order. Left out on purpose: godparents,
 * notes, legitimacy, and the cause of death, which is a decision of its own.
 */
const spelled = (/** @type {(c:string)=>string} */ g, /** @type {(s:string)=>string} */ fold, /** @type {string[]} */ names) => names.map((c) => {
  const m = g(`${c}_mod`), f = (/** @type {string} */ v) => v.split(/\s+/).map(fold).join(' ');
  return m && f(m) !== f(g(c)) ? m : '';
});
export const SLIM = {
  births: {
    match: ['date', 'kind', 'parish', 'child', 'sex', 'fatherGiven', 'fatherSurname', 'motherGiven', 'motherSurname'],
    spell: ['childMod', 'fatherGivenMod', 'fatherSurnameMod', 'motherGivenMod', 'motherSurnameMod'],
    cite: ['id', 'place', 'fatherJob', 'motherAge', 'stillborn', 'volume', 'page', 'image'],
    row: (g, vol, fold) => [g('Datum'), kind(g('Datum_avser')), g('SCBKOD'), g('Fornamn'), g('Kon'), g('Far_fornamn'), g('Far_efternamn'), g('Mor_fornamn'), g('Mor_efternamn'),
      ...spelled(g, fold, ['Fornamn', 'Far_fornamn', 'Far_efternamn', 'Mor_fornamn', 'Mor_efternamn']),
      g('Postid'), g('Far_ort') || g('Mor_ort') || g('Fodelseort'), g('Far_yrke'), g('Mor_fodelsear_alder'), g('Dodfodd') ? 'x' : '', vol.of(g), g('Sida'), imageNo(g('BildID'))],
  },
  marriages: {
    match: ['date', 'kind', 'parish', 'groomGiven', 'groomSurname', 'brideGiven', 'brideSurname', 'groomAge', 'brideAge'],
    spell: ['groomGivenMod', 'groomSurnameMod', 'brideGivenMod', 'brideSurnameMod'],
    cite: ['id', 'groomPlace', 'bridePlace', 'groomJob', 'volume', 'page', 'image'],
    row: (g, vol, fold) => [g('Datum'), kind(g('Datum_avser')), g('SCBKOD'), g('Brudgum_fornamn'), g('Brudgum_efternamn'), g('Brud_fornamn'), g('Brud_efternamn'), g('Brudgum_alder'), g('Brud_Alder'),
      ...spelled(g, fold, ['Brudgum_fornamn', 'Brudgum_efternamn', 'Brud_fornamn', 'Brud_efternamn']),
      g('Postid'), g('Brudgum_hemort'), g('Brud_hemort'), g('Brudgum_yrke'), vol.of(g), g('Sida'), imageNo(g('BildID'))],
  },
  deaths: {
    match: ['date', 'kind', 'parish', 'given', 'surname', 'sex', 'age', 'relativeGiven', 'relativeSurname', 'relation'],
    spell: ['givenMod', 'surnameMod', 'relativeGivenMod', 'relativeSurnameMod'],
    cite: ['id', 'civil', 'place', 'job', 'volume', 'page', 'image'],
    row: (g, vol, fold) => [g('Datum'), kind(g('Datum_avser')), g('SCBKOD'), g('Fornamn'), g('Efternamn'), g('Kon'), ageAtDeath(g), g('Anhorig_fornamn'), g('Anhorig_efternamn'), g('Anhorig_relation'),
      ...spelled(g, fold, ['Fornamn', 'Efternamn', 'Anhorig_fornamn', 'Anhorig_efternamn']),
      g('PostID'), g('Civilstand'), g('Hemort'), g('Yrke'), vol.of(g), g('Sida'), imageNo(g('BildID'))],
  },
};
const B62 = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';
/**
 * The id a record has in Riksarkivet's API, worked out from the file's Postid: the text "Fodelse_<Postid>" or
 * "Vigsel_<Postid>" in base 62, six bits to a character (11111 and 11110 make a character of five bits). Found by
 * comparing answers from the API with the files; probe-api.mjs checks it. The record's address is then
 * https://data.riksarkivet.se/register/<id>. @param {'births'|'marriages'} register @param {string} postid
 */
export function recordId(register, postid) {
  const bits = [...Buffer.from(`${register === 'births' ? 'Fodelse' : 'Vigsel'}_${postid}`, 'latin1')].map((b) => b.toString(2).padStart(8, '0')).join('');
  let out = '';
  for (let i = 0; i < bits.length;) {
    const six = bits.slice(i, i + 6);
    if (six.length < 6) { out += B62[parseInt(six, 2)]; break; }
    const five = six.startsWith('11111') ? 61 : six.startsWith('11110') ? 60 : -1;
    out += B62[five >= 0 ? five : parseInt(six, 2)]; i += five >= 0 ? 5 : 6;
  }
  return out;
}

/** The words of a name as Riksarkivet's API compares them: whole words, no matter the case, å and a apart. @param {string} s */
export const apiWords = (s) => s.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);

/** Which people a record can be looked up by: the file group's name, and the columns with given name and surname. */
export const SIDES = {
  births: { father: ['fatherGiven', 'fatherSurname'], mother: ['motherGiven', 'motherSurname'] },
  marriages: { groom: ['groomGiven', 'groomSurname'], bride: ['brideGiven', 'brideSurname'] },
  deaths: { own: ['given', 'surname'], relative: ['relativeGiven', 'relativeSurname'] },
};
/** Column number by name, for the rows SLIM makes. @param {string} register @returns {Record<string, number>} */
export const columns = (register) => Object.fromEntries([...SLIM[register].match, ...SLIM[register].spell, ...SLIM[register].cite].map((c, i) => [c, i]));

/** A row as one line of a tab-separated file. @param {string[]} row */
export const line = (row) => row.map((v) => v.replace(/[\t\r\n]+/g, ' ')).join('\t');

/** A small seeded random number generator, so that a sample can be drawn again. @param {number} seed */
export function random(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

/** Saves a result with counts and sizes only, beside the data. @param {string} name @param {any} value */
export function saveResult(name, value) {
  mkdirSync(join(DATA, 'results'), { recursive: true });
  writeFileSync(join(DATA, 'results', `${name}.json`), JSON.stringify(value, null, 1));
}
