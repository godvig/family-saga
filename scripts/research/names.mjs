/* An older variant, kept because the figures in docs/research/archive-registers-prestudy.md were measured with it. The files
   at register.släktsagan.se and the app use src/app/names.js, which gives other keys and other files.

   The part of the lookup that runs both when the files are made and in the browser: the key a name has, the file that
   key is in, and the years a record is about. Nothing from Node here, so browser-time.mjs can load it in a page. */

/** How many files the names are spread over, for each person a record can be looked up by. */
export const BUCKETS = { births: 1024, marriages: 512, deaths: 1024 };
/** A parish's records are in files of 25 years each. The first years of the files that cover from … to: */
export const periodsIn = (/** @type {number} */ from, /** @type {number} */ to) => { const out = []; for (let y = from - (from % 25); y <= to; y += 25) out.push(y); return out; };

/** The year a register date starts with ("1850-03-??" → 1850), or 0. @param {string} date */
export const yearIn = (date) => { const y = /^\d{4}/.test(date) ? Number(date.slice(0, 4)) : 0; return y >= 1500 && y <= 2030 ? y : 0; };

const GIVEN = { ola: 'olof', oluf: 'olof', olav: 'olof', pahr: 'per', peer: 'per', nilss: 'nils' };
const STEM = { olof: 'ol', olov: 'ol', olaf: 'ol', oluf: 'ol', olav: 'ol', ola: 'ol', pehr: 'per', par: 'per', pahr: 'per', niel: 'nil', suen: 'sven' };

/**
 * The keys names are looked up by, built on the app's foldName. A given name is its first one. A surname is its last
 * word; for a patronymic only the father's name counts, so Olsson, Olofsson, Olofss and Olofsdotter share a key.
 * @param {(s:string)=>string} foldName
 */
export function nameKeys(foldName) {
  const once = (/** @type {(s:string)=>string} */ f) => { const seen = new Map(); return (/** @type {string} */ s) => { let k = seen.get(s); if (k === undefined) { k = f(s); if (seen.size < 2e6) seen.set(s, k); } return k; }; };
  const given = once((s) => { const f = foldName(s.replace(/[*.:,()?"]/g, ' ').trim().split(/[\s-]+/)[0]); return GIVEN[f] || f; });
  const surname = once((s) => {
    const w = foldName((s.replace(/\bd:?(otter|ott|tr|ter|r)\b\.?/gi, 'dotter').replace(/[*.:,()?"]/g, ' ').trim().split(/\s+/).pop() || ''));
    const m = w.match(/^(.{2,}?)s?(son|sen|sn|dot+er|dot|dtr|dr)$/) || w.match(/^(.{2,})s(s|d)$/);
    if (!m) return w;
    const stem = m[1].length > 2 ? m[1].replace(/s$/, '') : m[1];
    return `${STEM[stem] || stem}+`;
  });
  return { given, surname };
}

/** The keys a row is filed under for one of its people: the name as written, and the normalised one when it differs. */
export const rowKeys = (/** @type {{given:(s:string)=>string, surname:(s:string)=>string}} */ keys, /** @type {string[]} */ row, /** @type {Record<string, number>} */ col, /** @type {string[]} */ [a, b]) => {
  const of = (/** @type {string} */ g, /** @type {string} */ s) => { const x = keys.given(g), y = keys.surname(s); return x || y ? `${x}|${y}` : ''; };
  const written = of(row[col[a]], row[col[b]]), mod = of(row[col[`${a}Mod`]] || row[col[a]], row[col[`${b}Mod`]] || row[col[b]]);
  return [...new Set([written, mod])].filter(Boolean);
};

/** One letter apart at most; short names have to be the same. For the names nearest to one that is not found. @param {string} want @param {string} key @param {(a:string, b:string)=>number} lev */
export const nearKey = (want, key, lev) => key === want || (want.length >= 4 && key.length >= 3 && Math.abs(key.length - want.length) <= 1 && lev(key, want) <= 1);

/** Names are spread over a fixed number of files by a hash of their key (FNV-1a), so files are of even size and their names say nothing. @param {string} key @param {number} buckets */
export function bucketOf(key, buckets) {
  let h = 0x811c9dc5;
  for (let i = 0; i < key.length; i++) { h ^= key.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return (h >>> 0) % buckets;
}

/** Year of birth of someone in the death register, from the age or date of birth written there; 0 when there is none. @param {string} date @param {string} age */
export function bornFrom(date, age) {
  const y = yearIn(date); if (/^\d{4}/.test(age)) return yearIn(age);
  if (!y || !age) return 0;
  return /^\d+$/.test(age) ? y - Number(age) : /^\d+[md]$/.test(age) ? y : 0;
}
