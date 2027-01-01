/* Register files in the format of https://github.com/godvig/family-saga-register-files, with made-up people in made-up
   parishes. The unit tests and the browser tests read the same ones. */
import { gzipSync } from 'node:zlib';
import { WAYS, fileOf, periodOf, personKey, yearIn } from '../src/app/names.js';

const NAMES = ['child', 'fatherGiven', 'fatherSurname', 'motherGiven', 'motherSurname'];
export const COLUMNS = ['date', 'kind', 'parish', ...['child', 'sex'], ...NAMES.slice(1), ...NAMES.map((n) => `${n}Mod`), 'id', 'place', 'fatherJob', 'motherAge', 'stillborn', 'volume', 'page', 'image'];
export const PARISHES = [['Exempelby', '990101', 0, [[1800, 1894]], [], []], ['Påhittade', '990102', 0, [[1860, 1880]], [], []], ['Hittepå Norra', '990103', 0, [], [[1800, 1850]], []]];
export const VOLUMES = [['SE/XX/12345', 'C:3', '00012345'], ['SE/XX/12345', 'C:4', ''], ['SE/XX/67890', '', '']];

let next = 0;
/** One record; Anna, the child of Nils Olsson and Kerstin Persdotter, unless something else is said. */
export const birth = (x = {}) => ({ id: String(++next), date: '1870-03-04', parish: '0', child: 'Anna', sex: 'K', fatherGiven: 'Nils', fatherSurname: 'Olsson', motherGiven: 'Kerstin', motherSurname: 'Persdotter', volume: '0', page: '12', image: '17', ...x });
/** Others in the same files: enough to choose among, and none that fits Anna. */
export const others = () => Array.from({ length: 40 }, (_, i) => birth({ id: `o${i}`, date: `18${60 + (i % 20)}-0${1 + (i % 9)}-1${i % 9}`, child: ['Per', 'Karna', 'Truls', 'Elna'][i % 4], sex: i % 2 ? 'K' : 'M', fatherGiven: ['Måns', 'Jöns'][i % 2], motherGiven: 'Bengta', motherSurname: 'Trulsdotter', image: String(30 + i) }));

/**
 * The files, by path. `kB` says other sizes than the real ones, by the start of the path.
 * @param {any[]} records @param {{folder?:string, format?:number, kB?:Record<string, number>}} [opts] @returns {Record<string, Buffer>}
 */
export function registerFiles(records, { folder = 'abc123', format = 1, kB = {} } = {}) {
  const row = (r) => COLUMNS.map((c) => r[c] || '').join('\t'), text = {}, add = (path, line) => (text[path] ||= []).push(line);
  for (const r of records) add(`parish/births/${PARISHES[parseInt(r.parish, 36)][1]}-${periodOf(yearIn(r.date))}.gz`, row(r));
  for (const who of ['father', 'mother']) {
    const way = `births-${who}`, byKey = {};
    for (const r of records) for (const key of new Set([personKey(r[`${who}Given`], r[`${who}Surname`]), personKey(r[`${who}GivenMod`] || r[`${who}Given`], r[`${who}SurnameMod`] || r[`${who}Surname`])])) if (key) (byKey[key] ||= []).push(row(r));
    for (const [key, rows] of Object.entries(byKey)) add(`name/${way}/${fileOf(key, WAYS[way])}.gz`, [`#${key}`, ...rows].join('\n'));
    const names = {}; for (const key of Object.keys(byKey)) { const [given, surname] = key.split('|'); (names[given] ||= []).push(surname); }
    add(`names/${way}.gz`, Object.entries(names).sort(([a], [b]) => (a < b ? -1 : 1)).map(([given, all]) => `${given}\t${all.sort().join(' ')}`).join('\n'));
  }
  const files = Object.fromEntries(Object.entries(text).map(([path, lines]) => [path, gzipSync(lines.join('\n'))]));
  const size = (path) => { const said = Object.keys(kB).find((k) => path.startsWith(k)); return !files[path] ? 0 : said ? kB[said] : Math.ceil(files[path].length / 1000); };
  const sizes = { name: Object.fromEntries(['births-father', 'births-mother'].map((way) => [way, Array.from({ length: WAYS[way] }, (_, n) => size(`name/${way}/${n}.gz`))])), names: Object.fromEntries(['births-father', 'births-mother'].map((way) => [way, size(`names/${way}.gz`)])), parish: { births: {} } };
  for (const path of Object.keys(files)) { const m = /^parish\/births\/(\w+)-(\d+)\.gz$/.exec(path); if (m) (sizes.parish.births[m[1]] ||= {})[m[2]] = size(path); }
  files['register.json.gz'] = gzipSync(JSON.stringify({ format, columns: { births: COLUMNS }, counties: ['Exempels län'], parishes: PARISHES, volumes: { births: VOLUMES }, sizes }));
  return { '1/current.json': Buffer.from(JSON.stringify({ format, folder })), ...Object.fromEntries(Object.entries(files).map(([path, data]) => [`1/${folder}/${path}`, data])) };
}
