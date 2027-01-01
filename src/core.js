// @ts-check
/**
 * Släktsagan core — pure, DOM-free logic shared by the app and the test suite.
 *
 * Everything here works on plain person objects of the shape used in the app:
 *   { id, given, surname, sex: 'M'|'K'|'', birthDate, deathDate, birthPlace,
 *     fatherId, motherId, spouseIds: string[], notDup?: string[] }
 * ('K' = kvinna/female, following the Swedish UI.)
 *
 * Loaded as a classic <script> in the browser (exposes `window.KinCore`) and
 * as a CommonJS module in Node (for Vitest).
 */
(function (root) {
  'use strict';

  /** @typedef {{id:string, given?:string, surname?:string, sex?:string, birthDate?:string, deathDate?:string, birthPlace?:string, fatherId?:string, motherId?:string, spouseIds?:string[], notDup?:string[]}} Person */
  /** @typedef {(id:string)=>Person|undefined|null} Getter */
  /** @typedef {{hide?:string[], hideUp?:string[], hideDown?:string[]}} View */

  /* ---------------------------------------------------------------- dates */

  /** First four-digit year in a free-text date ("ca 1820" → 1820). @param {unknown} s */
  const yearOf = (s) => { const m = String(s ?? '').match(/(\d{4})/); return m ? +m[1] : null; };

  /**
   * The latest year that a free-text date allows: 1925 for "mellan 1915 och 1925" and "1915–25", 1929 for
   * "1920-talet", 1915 for "före 1915" and "ca 1915". Null for "efter 1915", which allows any later year.
   * @param {unknown} s @returns {number|null}
   */
  function latestYear(s) {
    const text = String(s ?? ''); if (/^\s*efter|^\D*efter (år |ca )?\d{4}/i.test(text)) return null;
    const years = [...text.matchAll(/(\d{4})(?:\s*[-–—/]\s*(\d\d)(?!\d))?([-–\s]?tal)?/gi)].map(([, y, end, tal]) => {
      const last = +end > 12 && +end > +y % 100 ? +y - +y % 100 + +end : +y; // "1840-05" is a month, "1840–50" a range
      return tal && last % 10 === 0 ? last + (last % 100 ? 9 : 99) : last;
    });
    return years.length ? Math.max(...years) : null;
  }

  /**
   * Sortable number for a genealogical date. Missing month/day sort mid-year.
   * @param {string|null|undefined} s
   * @returns {number|null}
   */
  function dateKey(s) {
    if (!s) return null;
    const m = String(s).match(/(\d{4})(?:-(\d{1,2}))?(?:-(\d{1,2}))?/);
    if (!m) return null;
    return +m[1] + ((+(m[2] || 6)) - 1) / 12 + ((+(m[3] || 15)) - 1) / 372;
  }

  const MONTHS = ['januari', 'februari', 'mars', 'april', 'maj', 'juni', 'juli', 'augusti', 'september', 'oktober', 'november', 'december'];

  // The app's own dates. With a month or a day that does not exist ("1840-00-00", "1840-50") it is free text.
  const ISO_DAY = /^(\d{4})-(0?[1-9]|1[0-2])-(0?[1-9]|[12]\d|3[01])$/, ISO_MONTH = /^(\d{4})-(0?[1-9]|1[0-2])$/;

  /** "1496-05-12" → "12 maj 1496". Anything else is returned as-is. @param {string|null|undefined} s */
  function fmtDate(s) {
    if (!s) return '';
    const m = String(s).match(ISO_DAY); if (m) return `${+m[3]} ${MONTHS[+m[2] - 1]} ${m[1]}`;
    const m2 = String(s).match(ISO_MONTH); if (m2) return `${MONTHS[+m2[2] - 1]} ${m2[1]}`;
    return String(s);
  }

  /** Date phrase for running text: "den 12 maj 1496", "år 1496", "ca 1820". @param {string|null|undefined} s */
  function whenText(s) {
    if (!s) return '';
    if (ISO_DAY.test(s)) return 'den ' + fmtDate(s);
    if (ISO_MONTH.test(s)) return 'i ' + fmtDate(s);
    if (/^\d{4}$/.test(s)) return 'år ' + s;
    return s;
  }

  /**
   * Free-text date → GEDCOM 5.5.1 date ("ca 1780" → "ABT 1780", "mellan 1840 och 1850" or "1840–50" → "BET 1840 AND 1850").
   * A month or a day that does not exist ("1840-00-00") is left out.
   * @param {string|null|undefined} s
   */
  function gedDate(s) {
    if (!s) return '';
    s = String(s).trim();
    const M = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
    /** The date in a match whose group i is the year, followed by the month and the day. @param {RegExpMatchArray} m */
    const date = (m, i = 1) => {
      const mon = M[+m[i + 1] - 1], day = +m[i + 2];
      return mon ? (day > 0 && day < 32 ? day + ' ' : '') + mon + ' ' + m[i] : String(+m[i]);
    };
    let pre = '';
    if (/^(ca|cirka|omkr|omkring|~)/i.test(s)) pre = 'ABT ';
    else if (/^(före|fore|innan)/i.test(s)) pre = 'BEF ';
    else if (/^(efter)/i.test(s)) pre = 'AFT ';
    if (!pre || pre === 'ABT ') { // a range, which has no "about" in GEDCOM
      // "1840–50": two digits after the year that are too high for a month are the last year
      const c = s.match(/^\D*(\d\d)(\d\d)\s*[-–—]\s*(\d\d)$/);
      if (c && +c[3] > 12 && c[3] > c[2]) return `BET ${+(c[1] + c[2])} AND ${+(c[1] + c[3])}`;
      const D = '(\\d{4})(?:-(\\d{1,2})(?:-(\\d{1,2}))?)?';
      const r = s.match(new RegExp(`^\\D*${D}\\s*[-–—]\\s*${D}`)) || s.match(new RegExp(`mellan .*?${D}.*? och .*?${D}`, 'i'));
      if (r) return `BET ${date(r)} AND ${date(r, 4)}`;
    }
    const m = s.match(/(\d{4})-(\d{1,2})-(\d{1,2})/) || s.match(/(\d{4})-(\d{1,2})(?!\d)/); if (m) return pre + date(m);
    const y = yearOf(s); return y ? pre + y : s;
  }

  /* ---------------------------------------------------------------- text */

  /** Swedish genitive: "Anna" → "Annas", "Lars" → "Lars", "Johan III" → "Johan III:s". @param {string} n */
  const genitive = (n) => /\s[IVXLC]+$|[0-9A-ZÅÄÖ]$/.test(n) ? n + ':s' : /[sxz]$/i.test(n) ? n : n + 's';

  /** URL-safe slug for view links ("Pappas sida" → "pappas-sida"). @param {string} t */
  const slugify = (t) => String(t || 'vy').toLowerCase().replace(/[åä]/g, 'a').replace(/ö/g, 'o').replace(/é/g, 'e')
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'vy';

  /**
   * Parse text copied from Excel or a CSV file. Detects tab, semicolon or comma
   * from the first line and supports quoted fields with "" escapes.
   * @param {string} text
   * @returns {string[][]}
   */
  function parseDelimited(text) {
    text = text.replace(/^\ufeff/, '');
    const first = text.split(/\r?\n/)[0] || '';
    const D = ['\t', ';', ','].map((d) => /** @type {[string, number]} */([d, first.split(d).length])).sort((a, b) => b[1] - a[1])[0][0];
    /** @type {string[][]} */ const rows = []; /** @type {string[]} */ let row = []; let cur = '', q = false;
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (q) { if (c === '"') { if (text[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += c; }
      else if (c === '"' && cur === '') q = true;
      else if (c === D) { row.push(cur.trim()); cur = ''; }
      else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(cur.trim()); rows.push(row); row = []; cur = ''; }
      else cur += c;
    }
    if (cur || row.length) { row.push(cur.trim()); rows.push(row); }
    return rows;
  }

  /* ---------------------------------------------------------------- duplicates */

  /** Normalise a name for fuzzy matching (Gustaf/Gustav, Wasa/Vasa, Larsdtr/Larsdotter). @param {string|undefined} s */
  function nrm(s) {
    return String(s || '').toLowerCase().normalize('NFC').replace(/[éè]/g, 'e').replace(/w/g, 'v').replace(/ph/g, 'f')
      .replace(/th/g, 't').replace(/ck/g, 'k').replace(/c(?=[aou])/g, 'k').replace(/q/g, 'k').replace(/z/g, 's')
      .replace(/dtr$/, 'dotter').replace(/(.)\1+/g, '$1').trim();
  }

  /** Levenshtein distance. @param {string} a @param {string} b */
  function lev(a, b) {
    if (a === b) return 0;
    if (!a || !b) return Math.max(a.length, b.length);
    const d = Array.from({ length: b.length + 1 }, (_, i) => i);
    for (let i = 1; i <= a.length; i++) {
      let prev = d[0]; d[0] = i;
      for (let j = 1; j <= b.length; j++) { const t = d[j]; d[j] = Math.min(d[j] + 1, d[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1)); prev = t; }
    }
    return d[b.length];
  }

  /**
   * 0–100 likelihood that two records are the same person (≥ 60 is shown as a candidate).
   * @param {Person} a @param {Person} b
   */
  function dupScore(a, b) {
    if (a.sex && b.sex && a.sex !== b.sex) return 0;
    if (a.fatherId === b.id || a.motherId === b.id || b.fatherId === a.id || b.motherId === a.id) return 0;
    if ((a.notDup || []).includes(b.id) || (b.notDup || []).includes(a.id)) return 0;
    const ga = nrm((a.given || '').split(/\s+/)[0]), gb = nrm((b.given || '').split(/\s+/)[0]);
    if (!ga || !gb) return 0;
    let s = 0; const gd = lev(ga, gb);
    if (gd === 0) s += 30; else if (gd === 1 && ga.length > 3) s += 18; else return 0;
    const sa = nrm(a.surname), sb = nrm(b.surname);
    if (sa && sb) { const d = lev(sa, sb); if (d === 0) s += 25; else if (d <= 2) s += 15; else s -= 25; } else s += 5;
    const ya = yearOf(a.birthDate), yb = yearOf(b.birthDate);
    if (ya && yb) { const d = Math.abs(ya - yb); if (d === 0) s += 25; else if (d <= 2) s += 14; else if (d > 5) return 0; else s -= 10; } else s += 4;
    const da = yearOf(a.deathDate), db = yearOf(b.deathDate);
    if (da && db) { const d = Math.abs(da - db); if (d === 0) s += 10; else if (d > 3) s -= 30; }
    if (a.fatherId && a.fatherId === b.fatherId) s += 15;
    if (a.motherId && a.motherId === b.motherId) s += 15;
    if (a.birthPlace && a.birthPlace === b.birthPlace) s += 10;
    return Math.max(0, Math.min(100, s));
  }

  /* ---------------------------------------------------------------- views */

  /**
   * Ids hidden by a view.
   *  - hide:     the person only
   *  - hideUp:   the person's ancestors and the ancestors' other descendants
   *              (e.g. "mum's side"), the person and their own descendants stay
   *  - hideDown: the person's descendants
   * People whose only connections are hidden (an aunt's husband) are hidden too.
   * @param {Record<string, Person>} persons @param {View} v
   * @returns {Set<string>}
   */
  function computeHidden(persons, v) {
    /** @type {Set<string>} */ const H = new Set();
    const A = persons; /** @type {Record<string,string[]>} */ const ch = {}; /** @type {Record<string,Set<string>>} */ const spx = {};
    for (const p of Object.values(A)) {
      for (const k of /** @type {const} */(['fatherId', 'motherId'])) { const pid = p[k]; if (pid) (ch[pid] = ch[pid] || []).push(p.id); }
      for (const s of p.spouseIds || []) { (spx[p.id] = spx[p.id] || new Set()).add(s); (spx[s] = spx[s] || new Set()).add(p.id); }
    }
    /** @param {string} id */
    const anc = (id) => { const out = new Set(), st = [id]; while (st.length) { const x = A[/** @type {string} */(st.pop())]; if (!x) continue; for (const k of /** @type {const} */(['fatherId', 'motherId'])) { const y = x[k]; if (y && !out.has(y)) { out.add(y); st.push(y); } } } return out; };
    /** @param {string} id */
    const desc = (id) => { const out = new Set(), st = [id]; while (st.length) { for (const c of ch[/** @type {string} */(st.pop())] || []) if (!out.has(c)) { out.add(c); st.push(c); } } return out; };
    for (const id of v.hideUp || []) { const keep = desc(id); keep.add(id); for (const a of anc(id)) { H.add(a); for (const d of desc(a)) if (!keep.has(d)) H.add(d); } }
    for (const id of v.hideDown || []) for (const d of desc(id)) H.add(d);
    for (const id of v.hide || []) H.add(id);
    for (let pass = 0; pass < 2; pass++) for (const p of Object.values(A)) {
      if (H.has(p.id)) continue;
      const links = new Set([p.fatherId, p.motherId, ...(ch[p.id] || []), ...(spx[p.id] || [])].filter((x) => x && A[x]));
      for (const c of ch[p.id] || []) { const cc = A[c]; const o = cc && (cc.fatherId === p.id ? cc.motherId : cc.fatherId); if (o && A[o]) links.add(o); }
      if (links.size && [...links].every((x) => H.has(/** @type {string} */(x)))) H.add(p.id);
    }
    return H;
  }

  /* ---------------------------------------------------------------- relationships */

  /** Shortest ancestor paths from `id`: ancestorId → {d, path:[id … ancestorId]}. @param {string} id @param {Getter} get */
  function upMap(id, get) {
    /** @type {Map<string,{d:number,path:string[]}>} */ const m = new Map([[id, { d: 0, path: [id] }]]);
    const q = [id];
    while (q.length) {
      const x = /** @type {string} */(q.shift()); const p = get(x); if (!p) continue;
      for (const k of /** @type {const} */(['fatherId', 'motherId'])) {
        const y = p[k];
        if (y && get(y) && !m.has(y)) { const path = /** @type {{path:string[]}} */(m.get(x)).path.concat(y); m.set(y, { d: path.length - 1, path }); q.push(y); }
      }
    }
    return m;
  }

  /**
   * Closest blood relationship between a and b via a common ancestor.
   * a/b = generations from each person up to the common ancestor.
   * @param {string} a @param {string} b @param {Getter} get
   */
  function blood(a, b, get) {
    const A = upMap(a, get), B = upMap(b, get);
    /** @type {{id:string,a:number,b:number,pa:string[],pb:string[],t:number,commons?:string[],half?:boolean}|null} */ let best = null;
    for (const [id, ia] of A) {
      const ib = B.get(id);
      if (ib) { const t = ia.d + ib.d; if (!best || t < best.t || (t === best.t && Math.abs(ia.d - ib.d) < Math.abs(best.a - best.b))) best = { id, a: ia.d, b: ib.d, pa: ia.path, pb: ib.path, t }; }
    }
    if (!best) return null;
    const bb = best;
    bb.commons = [...A].filter(([id, ia]) => { const ib = B.get(id); return ib && ia.d === bb.a && ib.d === bb.b; }).map(([id]) => id);
    if (bb.a > 0 && bb.b > 0 && bb.commons.length === 1) {
      const ca = get(bb.pa[bb.a - 1]), cb = get(bb.pb[bb.b - 1]);
      const oa = ca && (ca.fatherId === bb.id ? ca.motherId : ca.fatherId), ob = cb && (cb.fatherId === bb.id ? cb.motherId : cb.fatherId);
      bb.half = !!(oa && ob && oa !== ob);
    }
    return bb;
  }

  /**
   * Swedish kinship term for "B is A's ___" given a result from blood().
   * @param {NonNullable<ReturnType<typeof blood>>} r @param {string} bId @param {Getter} get
   */
  function bloodTerm(r, bId, get) {
    /** @param {string} id @param {string} m @param {string} f @param {string|null} n */
    const sx = (id, m, f, n) => { const p = get(id); return p && p.sex === 'M' ? m : p && p.sex === 'K' ? f : n; };
    /** @param {string[]} ids @param {string} mw @param {string} fw */
    const chain = (ids, mw, fw) => {
      const w = ids.map((id) => sx(id, mw, fw, null)); if (w.some((x) => !x)) return null;
      const chunks = []; for (let i = 0; i < w.length; i += 2) chunks.push(w.slice(i, i + 2).join('')); return chunks.join('s ');
    };
    /** @param {string[]} path */
    const ancTerm = (path) => { const ids = path.slice(1); const c = chain(ids, 'far', 'mor'); if (c) return c; const k = ids.length; return k === 1 ? 'förälder' : k === 2 ? 'mor- eller farförälder' : `ana i ${k}:e led`; };
    /** @param {string[]} ids */
    const descTerm = (ids) => { const c = chain(ids, 'son', 'dotter'); if (c) return c; const k = ids.length; return k === 1 ? 'barn' : k === 2 ? 'barnbarn' : k === 3 ? 'barnbarnsbarn' : `ättling i ${k}:e led`; };
    /** @param {number} n */
    const cous = (n) => n === 2 ? 'kusin' : n === 3 ? 'tremänning' : n === 4 ? 'fyrmänning' : n === 5 ? 'femmänning' : n === 6 ? 'sexmänning' : `${n}-männing`;
    const { a, b, pa, pb } = r;
    if (a === 0 && b === 0) return 'samma person';
    if (a === 0) return descTerm(pb.slice(0, b).reverse());
    if (b === 0) return ancTerm(pa);
    const h = r.half ? 'halv' : '';
    if (a === 1 && b === 1) return h + sx(bId, 'bror', 'syster', 'syskon');
    if (a === 1) {
      const sib = sx(pb[b - 1], 'bror', 'syster', null), kid = sx(pb[b - 2], 'son', 'dotter', null);
      const base = sib && kid ? ({ bror: { son: 'brorson', dotter: 'brorsdotter' }, syster: { son: 'systerson', dotter: 'systerdotter' } })[sib][kid] : 'syskonbarn';
      const t = h + base;
      return b === 2 ? t : `${t}s ${descTerm(pb.slice(0, b - 2).reverse())}`;
    }
    if (b === 1) {
      const sib = sx(bId, 'bror', 'syster', 'syskon');
      if (a === 2) {
        const pw = sx(pa[1], 'far', 'mor', null);
        if (pw && sib !== 'syskon') return h + ({ far: { bror: 'farbror', syster: 'faster' }, mor: { bror: 'morbror', syster: 'moster' } })[pw][sib];
      }
      return `${ancTerm(pa.slice(0, a))}s ${h}${sib}`;
    }
    if (a === b) return h + cous(a);
    if (a > b) return `${ancTerm(pa.slice(0, a - b + 1))}s ${h}${cous(b)}`;
    return `${h}${cous(a)}s ${descTerm(pb.slice(0, b - a).reverse())}`;
  }

  /**
   * Split people into separate family trees: groups that are not connected
   * through any parent, child or partner link. Largest group first.
   * @param {Record<string, Person>} persons
   * @returns {string[][]}
   */
  function components(persons) {
    /** @type {Record<string, string>} */
    const parent = {};
    /** @param {string} x @returns {string} */
    const find = x => { while (parent[x] !== x) { parent[x] = parent[parent[x]]; x = parent[x]; } return x; };
    /** @param {string} a @param {string} b */
    const join = (a, b) => { if (!(b in parent)) return; const ra = find(a), rb = find(b); if (ra !== rb) parent[ra] = rb; };
    for (const id of Object.keys(persons)) parent[id] = id;
    for (const p of Object.values(persons)) {
      if (p.fatherId) join(p.id, p.fatherId);
      if (p.motherId) join(p.id, p.motherId);
      for (const s of p.spouseIds || []) join(p.id, s);
    }
    /** @type {Record<string, string[]>} */
    const groups = {};
    for (const id of Object.keys(persons)) (groups[find(id)] = groups[find(id)] || []).push(id);
    return Object.values(groups).sort((a, b) => b.length - a.length);
  }

  /* ---------- Sharing: hashing, three-way merge, end-to-end encryption ---------- */

  /**
   * Short, stable hash of a JSON-able value (cyrb53). Used to remember what a
   * document looked like at the last published version without storing it.
   * @param {unknown} v
   * @returns {string}
   */
  function docHash(v) {
    const str = JSON.stringify(v);
    let h1 = 0xdeadbeef, h2 = 0x41c6ce57;
    for (let i = 0; i < str.length; i++) {
      const ch = str.charCodeAt(i);
      h1 = Math.imul(h1 ^ ch, 2654435761); h2 = Math.imul(h2 ^ ch, 1597334677);
    }
    h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
    h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
    return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36);
  }

  /** The archive's collections. Comments are documents of their own so concurrent ones merge cleanly. */
  const COLS = ['persons', 'places', 'sources', 'views', 'comments', 'logs'];

  /**
   * Hashes of every document in an archive: { persons: { id: hash }, … }.
   * @param {Record<string, Record<string, unknown>> | null} data
   * @returns {Record<string, Record<string, string>>}
   */
  function hashArchive(data) {
    /** @type {Record<string, Record<string, string>>} */
    const out = {};
    for (const c of COLS) { out[c] = {}; for (const [id, d] of Object.entries((data && data[c]) || {})) out[c][id] = docHash(d); }
    return out;
  }

  /**
   * Three-way merge of two archives that both started from `base` (given as hashes).
   * A document changed on only one side keeps that change; changed on both sides,
   * the one with the later `updatedAt` wins and counts as a conflict. Deletions merge too.
   * took: does the result have anything from theirs that mine did not have? left: does it have anything that theirs lacks?
   * @param {Record<string, Record<string, string>>} baseHashes
   * @param {Record<string, Record<string, any>>} mine
   * @param {Record<string, Record<string, any>>} theirs
   * @returns {{ data: Record<string, Record<string, any>>, conflicts: string[], took: boolean, left: boolean }}
   */
  function merge3(baseHashes, mine, theirs) {
    /** @type {Record<string, Record<string, any>>} */
    const data = {};
    /** @type {string[]} */
    const conflicts = [];
    let took = false, left = false;
    for (const c of COLS) {
      const B = (baseHashes && baseHashes[c]) || {}, M = (mine && mine[c]) || {}, T = (theirs && theirs[c]) || {};
      data[c] = {};
      for (const id of new Set([...Object.keys(B), ...Object.keys(M), ...Object.keys(T)])) {
        const b = B[id], m = M[id], t = T[id];
        const hm = m === undefined ? undefined : docHash(m), ht = t === undefined ? undefined : docHash(t);
        let pick;
        if (hm === b) pick = t;
        else if (ht === b || hm === ht) pick = m;
        else {
          conflicts.push(c + ':' + id);
          if (m === undefined) pick = t; else if (t === undefined) pick = m;
          else pick = String(m.updatedAt || '') >= String(t.updatedAt || '') ? m : t;
        }
        if (pick !== undefined) data[c][id] = pick;
        if (hm !== ht) { if (pick === t) took = true; else left = true; }
      }
    }
    return { data, conflicts, took, left };
  }

  /* ---------- The copies of an archive that a browser saves ---------- */

  /**
   * An archive as it is saved in the browser: its collections, and a mark that says which copy it is. The mark is the
   * browser's own bookkeeping and never leaves it: what is shared or exported takes the collections and nothing else.
   * page: the page load that saved it. n: a running number, higher than any that page had seen. on: the copy in the database that it was made from, by copyId.
   * version, base: in a shared tree, the version it goes with and the hashes that unpublished changes are counted against.
   * joined: two copies have been put together, and the user has not yet closed the line that says so.
   * @typedef {{ at: string, page: string, n: number, on: string, version?: number, base?: Record<string, Record<string, string>>, joined?: boolean }} Mark
   * @typedef {{ mark?: Mark, [collection: string]: any }} Copy
   */

  /** A name for a copy: its page and number, or its content if an older version of the app saved it, without a mark. @param {Copy | null | undefined} c @returns {string} */
  const copyId = c => !c ? '' : c.mark ? c.mark.page + ':' + c.mark.n : '#' + docHash(COLS.map(k => c[k] || {}));

  /**
   * Which copy is the latest: the one in the database, or the other one, kept beside it when the database did not take it?
   * 'both' when neither builds on the other, as when an older version of the app has saved in the meantime.
   * @param {Copy | null | undefined} db @param {Copy | null | undefined} other
   * @returns {'db' | 'other' | 'both'}
   */
  function pickCopy(db, other) {
    if (!other) return 'db';
    if (!db) return 'other';
    const d = db.mark, o = other.mark;
    if (!o) return d ? 'both' : 'other'; // the emergency copy of a version without marks
    if (d && d.page === o.page) return d.n < o.n ? 'other' : 'db';
    return o.on === copyId(db) ? 'other' : 'both';
  }

  /**
   * Put two copies of an archive together when there is no telling what has been removed since they parted: the latest
   * change of each document counts, and a document that only one of them has is kept. changed: is it more than what a has,
   * or has something come back that b was saved without?
   * @param {Copy} a @param {Copy} b
   * @returns {{ data: Record<string, Record<string, any>>, changed: boolean }}
   */
  function joinCopies(a, b) {
    const { data } = merge3({}, a, b), at = b.mark ? b.mark.at : '';
    const back = COLS.some(k => Object.entries(a[k] || {}).some(([id, d]) => !(b[k] || {})[id] && (!at || String(d.updatedAt || '') <= at)));
    return { data, changed: back || copyId(data) !== copyId({ ...a, mark: undefined }) };
  }

  /* ---------- Two tabs with the app open ---------- */

  /**
   * Is a copy that another tab has saved made from the one this tab knows (on)? Then what it lacks has been removed there. An older version of the
   * app saves without looking at what is in the database: its copy has no mark, or one that still says what it had opened.
   * @param {Mark | undefined} mark @param {string} on @returns {boolean}
   */
  function follows(mark, on) {
    const at = (/** @type {string} */ id) => +id.split(':')[1] || 0;
    return !!mark && (mark.on === on || mark.page === on.split(':')[0] && mark.n > at(on) || at(mark.on) > at(on));
  }

  /** What belongs to the keys of a shared tree, and goes with them. */
  const KEYED = ['v', 'r', 'e', 'key', 'keys', 'created', 'joined', 'lostEdit', 'stale'];

  /**
   * The list of shared trees when another tab has written it (now) since this one last read or wrote it (was). mine: as this tab has it in memory.
   * Every tree stays. What has been changed here counts, and otherwise what is there. The keys go together, and the latest ones count wherever
   * they are, as a key that is lost is lost for good.
   * @param {any} was @param {any} mine @param {any} now @returns {any}
   */
  function joinLists(was, mine, now) {
    const same = (/** @type {any} */ a, /** @type {any} */ b) => JSON.stringify(a) === JSON.stringify(b);
    /** Does a have later keys than b: ones that have replaced those of b, that came with a link opened later, or that have more older ones behind them? */
    const later = (/** @type {any} */ a, /** @type {any} */ b) => {
      const of = (/** @type {any} */ t) => [t.r, t.e, t.key], replaced = (/** @type {any} */ x, /** @type {any} */ y) => of(y).some((k) => k && !of(x).includes(k) && (x.keys || []).includes(k)), opened = (/** @type {any} */ t) => t.joined || '';
      return replaced(a, b) || !replaced(b, a) && (opened(a) === opened(b) ? (a.keys || []).length > (b.keys || []).length : opened(a) > opened(b));
    };
    /** Every field that any of them has, those of now first. */
    const fields = (/** @type {any} */ n, /** @type {any} */ m, /** @type {(f: string) => any} */ value) =>
      Object.fromEntries([...new Set([...Object.keys(n), ...Object.keys(m)])].map((f) => [f, value(f)]).filter(([, v]) => v !== undefined));
    const tree = (/** @type {any} */ w, /** @type {any} */ m, /** @type {any} */ n) => {
      if (!m || !n) return m || n;
      const unchanged = (/** @type {string[]} */ fs) => same(fs.map((f) => m[f]), fs.map((f) => w[f]));
      const keys = later(m, n) ? m : later(n, m) || unchanged(KEYED) ? n : m, version = unchanged(['version', 'base']) ? n : m;
      return fields(n, m, (f) => KEYED.includes(f) ? keys[f] : f === 'version' || f === 'base' ? version[f] : f === 'uploaded' ? { ...n[f], ...m[f] } : unchanged([f]) ? n[f] : m[f]);
    };
    const trees = fields(now.trees, mine.trees, (id) => tree(was.trees[id] || {}, mine.trees[id], now.trees[id]));
    return fields(now, mine, (f) => f === 'active' ? mine.active : f === 'trees' ? trees : same(mine[f], was[f]) ? now[f] : mine[f]);
  }

  /** @param {Uint8Array} u @returns {string} */
  function b64u(u) {
    let s = ''; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, Array.from(u.subarray(i, i + 0x8000)));
    return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }
  /** @param {string} s @returns {Uint8Array} */
  function unb64u(s) {
    const b = atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4));
    const u = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return u;
  }

  /** @param {Uint8Array} data @param {'gzip'} fmt @param {boolean} inflate */
  async function zip(data, fmt, inflate) {
    const S = inflate ? DecompressionStream : CompressionStream;
    const stream = new Blob([/** @type {BlobPart} */ (data)]).stream().pipeThrough(new S(fmt));
    return new Uint8Array(await new Response(stream).arrayBuffer());
  }

  /** New random 256-bit key, base64url. @returns {string} */
  function newKey() { return b64u(crypto.getRandomValues(new Uint8Array(32))); }

  /** @param {string} key */
  function aesKey(key) { return crypto.subtle.importKey('raw', /** @type {BufferSource} */ (unb64u(key)), 'AES-GCM', false, ['encrypt', 'decrypt']); }

  /**
   * Encrypt any JSON value with AES-256-GCM (gzip first when the browser can).
   * Format: "k1.<iv>.<ciphertext>", base64url. The key never leaves the browser.
   * @param {unknown} obj @param {string} key @returns {Promise<string>}
   */
  async function encryptJSON(obj, key) {
    let body = new TextEncoder().encode(JSON.stringify(obj)), flag = 0;
    if (typeof CompressionStream === 'function') { body = await zip(body, 'gzip', false); flag = 1; }
    const plain = new Uint8Array(body.length + 1); plain[0] = flag; plain.set(body, 1);
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await aesKey(key), /** @type {BufferSource} */ (plain)));
    return 'k1.' + b64u(iv) + '.' + b64u(ct);
  }

  /** @param {string} payload @param {string} key @returns {Promise<any>} */
  async function decryptJSON(payload, key) {
    const [ver, iv, ct] = String(payload).split('.');
    if (ver !== 'k1' || !iv || !ct) throw new Error('Okänt format');
    const plain = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: /** @type {BufferSource} */ (unb64u(iv)) }, await aesKey(key), /** @type {BufferSource} */ (unb64u(ct))));
    let body = plain.subarray(1); if (plain[0] === 1) body = await zip(body, 'gzip', true);
    return JSON.parse(new TextDecoder().decode(body));
  }

  /**
   * Secret that proves to the server you may publish. Derived from the key, so
   * everyone with the link can publish, and the server only ever sees its hash.
   * @param {string} key @returns {Promise<string>}
   */
  async function writeSecret(key) {
    const k = await crypto.subtle.importKey('raw', /** @type {BufferSource} */ (unb64u(key)), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
    return b64u(new Uint8Array(await crypto.subtle.sign('HMAC', k, new TextEncoder().encode('klansagan-write'))));
  }

  /** Hex SHA-256, the form the server stores a write secret in. @param {string} s */
  async function sha256hex(s) {
    const h = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)));
    return Array.from(h, b => b.toString(16).padStart(2, '0')).join('');
  }

  /**
   * Short public tag for a key. Photos are stored under "<tag>_<id>", so a photo encrypted
   * with one key never collides with the same photo encrypted with another.
   * @param {string} key
   */
  async function keyTag(key) { return (await sha256hex('tag:' + key)).slice(0, 8); }

  /* ------------------------------------------------ Read-only links and living people */

  /** Children by parent id, built once for a whole archive. @param {Record<string,any>} persons */
  function kidsIndex(persons) {
    /** @type {Map<string, any[]>} */ const m = new Map();
    for (const c of Object.values(persons || {})) for (const k of [c.fatherId, c.motherId]) if (k) { const a = m.get(k) || []; if (!a.includes(c)) a.push(c); m.set(k, a); }
    return m;
  }

  /**
   * The latest year somebody can have been born in, so that this never makes anyone older than they are.
   * Nobody is born after their baptism, so that counts too. One from before the year in the birth date is
   * left out: when the two do not agree, the later year is the safe one.
   * @param {any} p @returns {number|null}
   */
  function bornBy(p) {
    const baptisms = (p.events || []).filter((/** @type {any} */ e) => e.type === 'Dop').map((/** @type {any} */ e) => e.date);
    const years = [p.birthDate, ...baptisms].map(latestYear).filter((y) => y && y >= yearOf(p.birthDate));
    return years.length ? Math.min(...years) : null;
  }

  /**
   * Is this person probably alive, and what is that based on? Decides what readers of a read-only
   * link may see. Errs on the side of "alive": no death date, no death place, not marked deceased,
   * and either born less than 105 years ago or with no birth year to go on. What counts is the latest
   * year that the birth date and the baptism allow. Without one a year is estimated from parents (+20),
   * partners (±0) and children (−15), though never one before the year in "efter 1915".
   * @param {any} p @param {Record<string,any>} persons @param {number} nowYear @param {Map<string,any[]>} [kids]
   * @returns {{living:boolean, year:number|null, estimated:boolean, baptised?:boolean}} baptised: the year is that of the baptism
   */
  function livingInfo(p, persons, nowYear, kids) {
    if (!p || p.deceased || p.deathDate || p.deathPlace || (p.events || []).some((/** @type {any} */ e) => e.type === 'Död' || e.type === 'Begravning'))
      return { living: false, year: p ? yearOf(p.birthDate) : null, estimated: false };
    const own = bornBy(p);
    if (own) return { living: nowYear - own < 105, year: own, estimated: false, ...(own === latestYear(p.birthDate) ? {} : { baptised: true }) };
    const ests = /** @type {number[]} */ ([]);
    for (const k of ['fatherId', 'motherId']) { const q = persons[p[k]]; const y = q && bornBy(q); if (y) ests.push(y + 20); }
    for (const id of p.spouseIds || []) { const q = persons[id]; const y = q && bornBy(q); if (y) ests.push(y); }
    for (const c of (kids || kidsIndex(persons)).get(p.id) || []) { const y = bornBy(c); if (y) ests.push(y - 15); }
    const by = ests.length ? Math.max(Math.min(...ests), yearOf(p.birthDate) || 0) : null;
    return { living: !by || nowYear - by < 105, year: by, estimated: !!by };
  }
  /** @param {any} p @param {Record<string,any>} persons @param {number} nowYear @param {Map<string,any[]>} [kids] */
  function isLiving(p, persons, nowYear, kids) { return livingInfo(p, persons, nowYear, kids).living; }

  /**
   * Someone counted as living who almost certainly isn't: no year of birth or baptism of their
   * own ("efter 1850" gives none, but "efter 1930" is too late for this), and a child, grandchild
   * or later descendant born more than 80 years ago.
   * @param {any} p @param {Record<string,any>} persons @param {number} nowYear @param {Map<string,any[]>} [kids]
   */
  function likelyDeceased(p, persons, nowYear, kids) {
    const k = kids || kidsIndex(persons);
    if (bornBy(p) || nowYear - yearOf(p.birthDate) < 105 || !livingInfo(p, persons, nowYear, k).living) return false;
    const seen = new Set([p.id]); let gen = [p.id];
    for (let d = 0; d < 6 && gen.length; d++) {
      const next = [];
      for (const id of gen) for (const c of k.get(id) || []) { if (seen.has(c.id)) continue; seen.add(c.id); const y = bornBy(c); if (y && nowYear - y > 80) return true; next.push(c.id); }
      gen = next;
    }
    return false;
  }

  /** A birth date as its years alone: "1985", "före 1930", "efter 1915" or "mellan 1915 och 1925". @param {any} date */
  function onlyYears(date) {
    const y = yearOf(date), last = latestYear(date); if (!y) return '';
    if (!last) return `efter ${y}`;
    return last > y ? `mellan ${y} och ${last}` : /^\s*(före|fore|innan)/i.test(date) ? `före ${y}` : String(y);
  }

  /** The few fields a reader may see about a living person: name, birth year, family links. */
  function redactLiving(/** @type {any} */ p) {
    /** @type {any} */ const r = { kind: 'person', id: p.id, given: p.given || '', surname: p.surname || '', sex: p.sex || '',
      birthDate: onlyYears(p.birthDate), fatherId: p.fatherId || '', motherId: p.motherId || '', spouseIds: (p.spouseIds || []).slice(), living: true };
    if (p.callName) r.callName = p.callName;
    if (p.home) r.home = true;
    if (p.createdAt) r.createdAt = p.createdAt;
    return r;
  }

  /**
   * Split an archive into what readers may see and what only editors may see.
   * pub: everyone; living people reduced to name and birth year, no comments, and only
   * places and sources that someone not living refers to. priv: the full documents for
   * living people, the places and sources only they refer to, and all comments.
   * @param {any} data @param {number} nowYear
   */
  function splitForReaders(data, nowYear) {
    const persons = data.persons || {};
    /** @type {any} */ const pub = { persons: {}, places: {}, sources: {}, views: { ...(data.views || {}) } };
    /** @type {any} */ const priv = { persons: {}, places: {}, sources: {}, comments: { ...(data.comments || {}) }, logs: { ...(data.logs || {}) } };
    const usedPl = new Set(), usedSrc = new Set();
    const kids = kidsIndex(persons);
    for (const p of Object.values(persons)) {
      if (isLiving(p, persons, nowYear, kids)) { priv.persons[p.id] = p; pub.persons[p.id] = redactLiving(p); continue; }
      pub.persons[p.id] = p;
      for (const id of [p.birthPlace, p.deathPlace, ...(p.events || []).map((/** @type {any} */ e) => e.placeId)]) if (id) usedPl.add(id);
      for (const c of p.citations || []) if (c.sourceId) usedSrc.add(c.sourceId);
    }
    for (const [col, used] of /** @type {[string, Set<string>][]} */ ([['places', usedPl], ['sources', usedSrc]]))
      for (const [id, o] of Object.entries(data[col] || {})) (used.has(id) ? pub : priv)[col][id] = o;
    return { pub, priv };
  }

  /* ------------------------------------------------ Certainty */

  /*
   * How sure the researcher is about a person as a whole: that they existed and belong where
   * they stand in the tree. Stored as an optional `certainty` on the person: 'probable' or
   * 'unverified'. No field means attested ("belagd"), the default. Any other value reads as
   * attested but is left in the document until the user changes it, so a newer app version's
   * values survive this one. Certainty per fact (a date, one parent link) would be a separate
   * field on that fact and is not part of this.
   */
  /** @type {Record<string,number>} */
  const CERTAINTY_RANK = { '': 0, probable: 1, unverified: 2 };
  /** Swedish words for the three states, as shown in the app and written in CSV. */
  const CERTAINTY_SV = /** @type {Record<string,string>} */ ({ '': 'Belagd', probable: 'Trolig', unverified: 'Overifierad' });

  /** The certainty to act on: 'probable', 'unverified' or '' (attested, also for unknown values). @param {any} p @returns {''|'probable'|'unverified'} */
  function certaintyOf(p) {
    const c = p && p.certainty;
    return c === 'probable' || c === 'unverified' ? c : '';
  }

  /**
   * The certainty of two records merged into one: the surer of the two wins (attested before
   * probable before unverified). Returns the value for the kept record's field; '' means
   * remove it. When the kept record is at least as sure, its own value stays untouched.
   * @param {any} keep @param {any} drop @returns {string}
   */
  function mergedCertainty(keep, drop) {
    const a = certaintyOf(keep), b = certaintyOf(drop);
    if (CERTAINTY_RANK[b] < CERTAINTY_RANK[a]) return b;
    return keep && typeof keep.certainty === 'string' ? keep.certainty : '';
  }

  /**
   * Certainty from a word in a spreadsheet cell or a GEDCOM _CERT value: Swedish (Belagd,
   * Trolig, Overifierad), common synonyms, or the stored English values. null when the text
   * means nothing here; importers then read it as unverified, never as attested.
   * @param {unknown} s @returns {''|'probable'|'unverified'|null}
   */
  function certaintyFromText(s) {
    const t = String(s == null ? '' : s).trim().toLowerCase().replace(/[.!]+$/, '');
    if (!t) return '';
    if (CERT_WORDS.attested.includes(t)) return '';
    if (CERT_WORDS.probable.includes(t)) return 'probable';
    if (t === '?' || CERT_WORDS.unverified.includes(t)) return 'unverified';
    return null;
  }
  /** Words people write for each state, in Swedish and English. */
  const CERT_WORDS = {
    attested: ['belagd', 'belagt', 'säker', 'säkert', 'bekräftad', 'bekräftat', 'verifierad', 'verifierat', 'attested', 'verified', 'confirmed', 'certain'],
    probable: ['trolig', 'troligt', 'troligen', 'sannolik', 'sannolikt', 'probable', 'probably', 'likely'],
    unverified: ['overifierad', 'overifierat', 'osäker', 'osäkert', 'obekräftad', 'obekräftat', 'okänd', 'okänt', 'unverified', 'uncertain', 'unknown'],
  };

  /**
   * The GEDCOM lines for a person's certainty: `1 _CERT probable` or `1 _CERT unverified`,
   * nothing for an attested person (and nothing for a value this version doesn't know).
   * @param {any} p @returns {string[]}
   */
  function gedcomCertainty(p) {
    const c = certaintyOf(p);
    return c ? ['1 _CERT ' + c] : [];
  }

  /**
   * A note that starts with the word OVERIFIERAD or OVERIFIERAT (any case) marks the person
   * as unverified, one that starts with TROLIG or TROLIGT as probable. The way researchers flagged this
   * before the app had a field for it. @param {unknown} note @returns {''|'probable'|'unverified'}
   */
  function certaintyFromNote(note) {
    const t = String(note == null ? '' : note).trimStart();
    if (/^overifiera[dt](?![\p{L}\p{N}])/iu.test(t)) return 'unverified';
    if (/^trolig[t]?(?![\p{L}\p{N}])/iu.test(t)) return 'probable';
    return '';
  }

  /* ------------------------------------------------ Share links */

  /**
   * The keys live in the #fragment, which never reaches a server:
   *   #dela-<tree>.<key>          old single-key tree (reads and edits)
   *   #dela-<tree>.<read>.<edit>  edit link
   *   #visa-<tree>.<read>         read-only link
   * A link that opens the tree from one person adds ?p=<person id> in front of the
   * fragment. The fragment is left exactly as it was, so the keys are read the same way,
   * and app versions from before this only look at location.hash: they open the tree as
   * usual and never see the person. The person id is only a starting point, not a key.
   */
  const LINK_RE = /^#(dela|visa)-([0-9a-f-]{36})\.([A-Za-z0-9_-]{40,})(?:\.([A-Za-z0-9_-]{40,}))?$/;
  const PERSON_RE = /^[A-Za-z0-9_-]{1,80}$/;

  /**
   * @param {string} base  origin + path, e.g. https://släktsagan.se/
   * @param {{kind:'edit'|'read', id:string, r:string, e?:string, person?:string}} l
   */
  function buildShareLink(base, l) {
    const keys = l.kind === 'read' ? l.r : l.e ? `${l.r}.${l.e}` : l.r;
    const p = l.person && PERSON_RE.test(l.person) ? `?p=${l.person}` : '';
    return `${base}${p}#${l.kind === 'read' ? 'visa' : 'dela'}-${l.id}.${keys}`;
  }

  /**
   * Read a share link from a URL's search and hash. A missing or malformed person part is
   * dropped; the rest of the link still opens.
   * @param {string} search  location.search ('' or '?…') @param {string} hash  location.hash
   * @returns {{kind:'edit'|'read', id:string, r:string, e:string, person:string}|null}
   */
  function parseShareLink(search, hash) {
    const m = String(hash || '').match(LINK_RE); if (!m) return null;
    let person = '';
    try { person = new URLSearchParams(search || '').get('p') || ''; } catch (e) { person = ''; }
    if (!PERSON_RE.test(person)) person = '';
    return { kind: m[1] === 'visa' ? 'read' : 'edit', id: m[2], r: m[3], e: m[4] || '', person };
  }

  /* ------------------------------------------------ What's new since your last visit */

  /** Swedish names for person fields, for "Karl: födelsedatum, bilder". */
  const FIELD_SV = /** @type {Record<string,string>} */ ({ given: 'namn', surname: 'namn', callName: 'namn', birthDate: 'födelse', birthPlace: 'födelse',
    deathDate: 'död', deathPlace: 'död', deceased: 'död', occupation: 'yrke', notes: 'anteckningar', story: 'berättelse', media: 'bilder och ljud',
    events: 'händelser', citations: 'källor', certainty: 'säkerhet', fatherId: 'föräldrar', motherId: 'föräldrar', spouseIds: 'partner', sex: 'kön', home: '' });
  const IGNORE = new Set(['updatedAt', 'updatedBy', 'createdAt', 'kind', 'id']);

  /**
   * What someone else changed between the version you last had (as hashes) and the one
   * you just fetched. Only people and comments are reported; places and sources follow people.
   * @param {Record<string, Record<string,string>>} baseHashes  hashArchive of the version you had
   * @param {any} before  your copy before fetching (for the names of removed people and old field values)
   * @param {any} after   the fetched version
   * @param {string} me   your name, so your own comments aren't news
   */
  function diffNews(baseHashes, before, after, me) {
    const bp = (baseHashes && baseHashes.persons) || {}, ap = (after && after.persons) || {}, old = (before && before.persons) || {};
    /** @type {{added:string[], changed:Record<string,string[]>, removed:string[], comments:string[]}} */
    const d = { added: [], changed: {}, removed: [], comments: [] };
    for (const [id, p] of Object.entries(ap)) {
      if (!(id in bp)) { d.added.push(id); continue; }
      if (bp[id] === docHash(p)) continue;
      const o = old[id] || {}, f = new Set();
      for (const k of new Set([...Object.keys(o), ...Object.keys(p)])) {
        if (IGNORE.has(k) || JSON.stringify(o[k] ?? null) === JSON.stringify(p[k] ?? null)) continue;
        const l = k in FIELD_SV ? FIELD_SV[k] : 'övrigt'; if (l) f.add(l);
      }
      d.changed[id] = [...f];
    }
    for (const id of Object.keys(bp)) if (!(id in ap)) { const o = old[id]; d.removed.push(o ? [o.given, o.surname].filter(Boolean).join(' ') || 'Namnlös' : 'Någon'); }
    const bc = (baseHashes && baseHashes.comments) || {};
    for (const [id, c] of Object.entries((after && after.comments) || {})) if (!(id in bc) && c.by !== me) d.comments.push(id);
    return d;
  }

  /**
   * Add one fetch's changes to what's waiting to be seen. Someone added and then changed
   * stays "added"; someone added and then removed disappears from the list.
   * @param {any} news  {since, by[], added{}, changed{}, removed[], comments[]} or null
   * @param {ReturnType<typeof diffNews>} d @param {string[]} by @param {string} at
   */
  function addNews(news, d, by, at) {
    const n = news ? JSON.parse(JSON.stringify(news)) : { since: at, by: [], added: {}, changed: {}, removed: [], comments: [] };
    const empty = !d.added.length && !Object.keys(d.changed).length && !d.removed.length && !d.comments.length;
    if (empty) return news || null;
    for (const b of by) if (b && !n.by.includes(b)) n.by.push(b);
    for (const id of d.added) { n.added[id] = 1; delete n.changed[id]; }
    for (const [id, f] of Object.entries(d.changed)) { if (n.added[id]) continue; n.changed[id] = [...new Set([...(n.changed[id] || []), ...f])]; }
    for (const name of d.removed) n.removed.push(name);
    n.removed = n.removed.slice(-50);
    for (const id of d.comments) if (!n.comments.includes(id)) n.comments.push(id);
    n.at = at;
    return n;
  }

  /** Drop people from the news who no longer exist. @param {any} news @param {any} data */
  function pruneNews(news, data) {
    if (!news) return null;
    const ps = (data && data.persons) || {}, cs = (data && data.comments) || {};
    for (const k of ['added', 'changed']) for (const id of Object.keys(news[k])) if (!ps[id]) delete news[k][id];
    news.comments = news.comments.filter((/** @type {string} */ id) => cs[id]);
    return news;
  }

  /** Put the editors' part back on top of the readers' part. @param {any} pub @param {any} priv */
  function joinPrivate(pub, priv) {
    /** @type {any} */ const out = {};
    for (const c of COLS) out[c] = { ...((pub && pub[c]) || {}), ...((priv && priv[c]) || {}) };
    return out;
  }

  /* --------------------------------------------------------------- On this day */

  /**
   * Birthdays, death days and wedding days falling today or within the next `days` days.
   * Only exact dates count ("1850-03-14", not "ca 1850" or "1850-03"). Someone with no death
   * date born less than 105 years ago is treated as living ("fyller 34"). 29 February is
   * remembered on the 28th in other years. Weddings are listed once per couple.
   * @param {Record<string,any>} persons @param {Date} today @param {{days?:number}} [opts]
   * @returns {{kind:'birth'|'death'|'wedding', personId:string, withId?:string, year:number, years:number, inDays:number, living:boolean}[]}
   */
  function onThisDay(persons, today, { days = 13 } = {}) {
    const t0 = Date.UTC(today.getFullYear(), today.getMonth(), today.getDate());
    const exact = (/** @type {any} */ d) => { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(d || '').trim()); return m ? { y: +m[1], m: +m[2], d: +m[3] } : null; };
    const leap = (/** @type {number} */ y) => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
    /** days from today to the next occurrence of month/day, and the year it falls in */
    const next = (/** @type {{m:number,d:number}} */ x) => {
      for (const y of [today.getFullYear(), today.getFullYear() + 1]) {
        const d = x.m === 2 && x.d === 29 && !leap(y) ? 28 : x.d;
        const n = Math.round((Date.UTC(y, x.m - 1, d) - t0) / 864e5);
        if (n >= 0) return { n, y };
      }
      return { n: 999, y: today.getFullYear() };
    };
    const out = /** @type {any[]} */ ([]); const seen = new Set();
    for (const p of Object.values(persons)) {
      const b = exact(p.birthDate), dd = exact(p.deathDate);
      const living = !p.deathDate && !p.deceased && !!b && today.getFullYear() - b.y < 105;
      const add = (/** @type {any} */ x, /** @type {string} */ kind, /** @type {any} */ extra = {}) => { if (!x) return; const { n, y } = next(x); if (n <= days && y > x.y) out.push({ kind, personId: p.id, year: x.y, years: y - x.y, inDays: n, living, ...extra }); };
      add(b, 'birth'); add(dd, 'death');
      for (const e of p.events || []) if (e.type === 'Vigsel') {
        const key = [p.id, e.withId || ''].sort().join('|') + '|' + e.date; if (seen.has(key)) continue; seen.add(key);
        const w = e.withId && persons[e.withId]; const both = !p.deathDate && (!w || !w.deathDate);
        add(exact(e.date), 'wedding', { withId: e.withId, living: both && !!exact(e.date) && today.getFullYear() - exact(e.date).y < 80 });
      }
    }
    return out.sort((a, b) => a.inDays - b.inDays || (b.living ? 1 : 0) - (a.living ? 1 : 0) || a.year - b.year);
  }

  /* ------------------------------------------------- Swedish source citations */

  /** County letters used in Swedish church-record references, e.g. "Röke (L)". */
  const COUNTY = { AB: 'Stockholms län', A: 'Stockholms stad', B: 'Stockholms län', C: 'Uppsala län', D: 'Södermanlands län', E: 'Östergötlands län', F: 'Jönköpings län', G: 'Kronobergs län', H: 'Kalmar län', I: 'Gotlands län', K: 'Blekinge län', L: 'Kristianstads län', M: 'Malmöhus län', N: 'Hallands län', O: 'Göteborgs och Bohus län', P: 'Älvsborgs län', R: 'Skaraborgs län', S: 'Värmlands län', T: 'Örebro län', U: 'Västmanlands län', W: 'Kopparbergs län', X: 'Gävleborgs län', Y: 'Västernorrlands län', Z: 'Jämtlands län', AC: 'Västerbottens län', BD: 'Norrbottens län' };
  /** Church-archive series → source type: AI husförhör, AII församlingsbok, B flytt, C födde, E vigda, F döda. @param {string} vol */
  function seriesType(vol) {
    const v = String(vol || '').toUpperCase().replace(/[\s:./]/g, '');
    if (/^AII/.test(v)) return 'Församlingsbok';
    if (/^AI/.test(v)) return 'Husförhörslängd';
    if (/^A\d/.test(v)) return 'Husförhörslängd';
    if (/^B/.test(v)) return 'Flyttlängd';
    if (/^C/.test(v)) return 'Födelse- och dopbok';
    if (/^E/.test(v)) return 'Lysnings- och vigselbok';
    if (/^F/.test(v)) return 'Död- och begravningsbok';
    return 'Övrigt';
  }
  /** "A II/3", "AII:3", "C:3" → "AII:3" / "C:3" (same volume written by Riksarkivet and ArkivDigital). @param {string} v */
  const volKey = (v) => String(v || '').toUpperCase().replace(/\s+/g, '').replace(/[/.]/g, ':');

  /**
   * Read a citation copied from ArkivDigital or Riksarkivet (SVAR), or a link to an image there.
   *  - ArkivDigital: "Röke (L) AII:3 (1918-1933) Bild 70 / sid 3 (AID: v350192.b70.s3, NAD: SE/LLA/13324)"
   *  - Riksarkivet:  "Röke kyrkoarkiv, Församlingsböcker, SE/LLA/13324/A II/3 (1918-1933), bildid: 00127782_00010"
   * Returns the volume as a source (title, type, NAD reference) and the place in it as a citation
   * (image, page, AID / image id, link), or null when the text is neither.
   * @param {string} text
   */
  function parseSwedishCitation(text) {
    const t = String(text || '').replace(/\s+/g, ' ').trim(); if (!t) return null;
    const bild = t.match(/(?:bildid|bild-id|image id)[:\s]*([A-Z0-9]{8}_\d{5})\b/i) || t.match(/riksarkivet\.se\/bildvisning\/(?:Kalla\/)?([A-Z0-9]{8}_\d{5})/i) || t.match(/\b([A-Z]\d{7}_\d{5}|\d{8}_\d{5})\b/);
    const aid = t.match(/\bAID[:\s]*(v\d+[a-z]?\.b\d+(?:\.s\d+)?)/i) || t.match(/\b(v\d+[a-z]?\.b\d+\.s\d+)\b/i);
    const nadM = t.match(/\bNAD[:\s]*(SE\/[A-Za-zÅÄÖåäö]+\/[\w.-]+)/i);
    const years = (t.match(/\((\d{4})\s*[-–]\s*(\d{4})\)/) || t.match(/\((\d{4})\)/));
    const yr = years ? (years[2] ? `${years[1]}–${years[2]}` : years[1]) : '';
    /** @type {any} */ let r = null;
    // ArkivDigital: "<Parish> (<county>) <volume> (<years>) Bild <n> / sid <n>"
    const ad = t.match(/^(.+?)\s*\(([A-ZÅÄÖ]{1,2})\)\s+([A-ZÅÄÖ]{1,4}\s?[IVX]*\s?[a-z]?[:/]?\s?\d+[a-zA-Z]?(?:[:/]\d+)?)\s*(?:\((\d{4}(?:\s*[-–]\s*\d{4})?)\))?/);
    if (ad && !/kyrkoarkiv/i.test(ad[1])) {
      const vol = ad[3].replace(/\s+/g, ''), cty = ad[2].toUpperCase();
      r = { from: 'ad', parish: ad[1].trim(), county: COUNTY[cty] || '', countyCode: cty, volume: vol, years: yr, nad: nadM ? nadM[1] : '', type: seriesType(vol) };
      r.title = `${r.parish} (${cty}) ${vol}${yr ? ` (${yr})` : ''}`;
    }
    // Riksarkivet: "<Archive>, <series>, SE/<arkiv>/<nr>/<volume> (<years>), bildid: …"
    const ra = t.match(/^(.+?),\s*([^,]+?),\s*(SE\/[A-Za-zÅÄÖåäö]+\/[\w.-]+)\/([^,(]+?)\s*(?:\(([^)]*)\))?\s*(?:,|$)/);
    if (!r && ra) {
      const vol = ra[4].trim(), arch = ra[1].trim();
      const parish = arch.replace(/\s+(kyrkoarkiv|församlings? kyrkoarkiv|domkyrkoförsamlings kyrkoarkiv)$/i, '').replace(/s$/, (m) => /kyrkoarkiv/i.test(arch) && !/(ss|us)$/.test(arch.replace(/\s.*$/, '')) ? '' : m);
      const st = /födelse|dop/i.test(ra[2]) ? 'Födelse- och dopbok' : /husförhör/i.test(ra[2]) ? 'Husförhörslängd' : /församlingsb/i.test(ra[2]) ? 'Församlingsbok' : /vigsel|lysning/i.test(ra[2]) ? 'Lysnings- och vigselbok' : /död|begrav/i.test(ra[2]) ? 'Död- och begravningsbok' : /flytt/i.test(ra[2]) ? 'Flyttlängd' : /bouppteck/i.test(ra[2]) ? 'Bouppteckning' : /mönsterrull/i.test(ra[2]) ? 'Generalmönsterrulla' : seriesType(vol);
      r = { from: 'ra', archive: arch, parish, series: ra[2].trim(), nad: ra[3], volume: vol, years: yr || (ra[5] || ''), type: st };
      r.title = `${arch}, ${r.series}, ${ra[3]}/${vol}${r.years ? ` (${r.years})` : ''}`;
    }
    if (!r && (bild || aid)) r = { from: bild ? 'ra' : 'ad', title: '', type: 'Övrigt' };
    if (!r) return null;
    const img = t.match(/\b(?:bild|image)\s*(\d+)/i) || (aid && aid[1].match(/\.b(\d+)/));
    const page = t.match(/\b(?:sid(?:a|an)?|s\.|page|pag\.?)\s*(\d+[a-z]?)/i) || (aid && aid[1].match(/\.s(\d+)/));
    r.image = img ? img[1] : ''; r.page = page ? page[1] : '';
    if (aid) r.aid = aid[1]; if (bild) r.bildid = bild[1].toUpperCase();
    if (r.bildid) r.url = 'https://sok.riksarkivet.se/bildvisning/' + r.bildid;
    r.detail = [r.image && 'Bild ' + r.image, r.page && 'sid ' + r.page].filter(Boolean).join(' / ');
    if (r.aid) r.detail += (r.detail ? ' ' : '') + `(AID: ${r.aid})`;
    if (r.bildid) r.detail += (r.detail ? ', ' : '') + `bildid: ${r.bildid}`;
    r.key = r.nad && r.volume ? r.nad.split('/').slice(0, 3).join('/') + '|' + volKey(r.volume) : '';
    return r;
  }

  /** The source in the tree that a citation belongs to, as parseSwedishCitation reads it: the same volume, or else the same title. @param {any} r @param {Record<string,any>} sources */
  function sourceOfCitation(r, sources) {
    const all = Object.values(sources), same = (/** @type {any} */ t) => String(t || '').toLowerCase().normalize('NFC').replace(/\s+/g, ' ').trim();
    return (r.key && all.find((s) => s.volKey === r.key)) || (r.title && all.find((s) => same(s.title) === same(r.title))) || null;
  }
  /** What a new source for such a citation knows beside its title and type. @param {any} r */
  function sourceDetails(r) {
    /** @type {any} */ const s = { archive: r.from === 'ad' ? 'ArkivDigital' : 'Riksarkivet' };
    if (r.key) s.volKey = r.key;
    if (r.nad) { s.ref = r.nad + (r.from === 'ad' ? '' : '/' + r.volume); s.url = 'https://sok.riksarkivet.se/?postid=ArkisRef%20' + r.nad.split('/').slice(0, 3).join('/'); }
    if (r.county) s.county = r.county;
    if (r.parish) s.parish = r.parish;
    return s;
  }

  /* --------------------------------------------------------------- GEDCOM import */

  const ANSEL_COMB = { 0xE1: '̀', 0xE2: '́', 0xE3: '̂', 0xE4: '̃', 0xE5: '̄', 0xE6: '̆', 0xE7: '̇', 0xE8: '̈', 0xE9: '̌', 0xEA: '̊', 0xEB: '͡', 0xED: '̕', 0xEE: '̋', 0xF0: '̧', 0xF1: '̨', 0xF2: '̣', 0xF3: '̤', 0xF4: '̥', 0xF5: '̳', 0xF6: '̲', 0xF7: '̦', 0xF8: '̜', 0xF9: '̮', 0xFE: '̓' };
  const ANSEL_CHR = { 0xA1: 'Ł', 0xA2: 'Ø', 0xA3: 'Đ', 0xA4: 'Þ', 0xA5: 'Æ', 0xA6: 'Œ', 0xA7: 'ʹ', 0xA8: '·', 0xA9: '♭', 0xAA: '®', 0xAB: '±', 0xAC: 'Ơ', 0xAD: 'Ư', 0xAE: 'ʼ', 0xB0: 'ʻ', 0xB1: 'ł', 0xB2: 'ø', 0xB3: 'đ', 0xB4: 'þ', 0xB5: 'æ', 0xB6: 'œ', 0xB7: 'ʺ', 0xB8: 'ı', 0xB9: '£', 0xBA: 'ð', 0xBC: 'ơ', 0xBD: 'ư', 0xC0: '°', 0xC1: 'ℓ', 0xC2: '℗', 0xC3: '©', 0xC4: '♯', 0xC5: '¿', 0xC6: '¡', 0xC7: 'ß', 0xC8: '€', 0xCF: 'ß' };
  /* IBM PC code page 437/850, the characters Swedish files actually use. */
  const CP850 = { 0x80: 'Ç', 0x81: 'ü', 0x82: 'é', 0x83: 'â', 0x84: 'ä', 0x85: 'à', 0x86: 'å', 0x87: 'ç', 0x88: 'ê', 0x89: 'ë', 0x8A: 'è', 0x8B: 'ï', 0x8C: 'î', 0x8D: 'ì', 0x8E: 'Ä', 0x8F: 'Å', 0x90: 'É', 0x91: 'æ', 0x92: 'Æ', 0x93: 'ô', 0x94: 'ö', 0x95: 'ò', 0x96: 'û', 0x97: 'ù', 0x98: 'ÿ', 0x99: 'Ö', 0x9A: 'Ü', 0x9B: 'ø', 0x9C: '£', 0x9D: 'Ø', 0xA0: 'á', 0xA1: 'í', 0xA2: 'ó', 0xA3: 'ú', 0xA4: 'ñ', 0xA5: 'Ñ', 0xE1: 'ß' };

  /**
   * Turn the bytes of a .ged file into text. Honours a byte-order mark, then the file's own
   * "1 CHAR" line: UTF-8/UNICODE, ANSI (Windows-1252), ANSEL (old Disgen and FamilySearch
   * files, where accents come before the letter) and IBM PC (code page 850).
   * @param {Uint8Array} b @returns {{text:string, charset:string}}
   */
  function decodeGedcom(b) {
    if (b[0] === 0xEF && b[1] === 0xBB && b[2] === 0xBF) return { text: new TextDecoder('utf-8').decode(b.subarray(3)), charset: 'UTF-8' };
    if (b[0] === 0xFF && b[1] === 0xFE) return { text: new TextDecoder('utf-16le').decode(b.subarray(2)), charset: 'UTF-16' };
    if (b[0] === 0xFE && b[1] === 0xFF) return { text: new TextDecoder('utf-16be').decode(b.subarray(2)), charset: 'UTF-16' };
    if (b[0] === 0x30 && b[1] === 0x00) return { text: new TextDecoder('utf-16le').decode(b), charset: 'UTF-16' };
    let head = ''; for (let i = 0; i < Math.min(b.length, 4000); i++) head += String.fromCharCode(b[i] < 128 ? b[i] : 63);
    const m = head.match(/\n\s*1\s+CHAR\s+([^\r\n]+)/i); const cs = (m ? m[1] : 'UTF-8').trim().toUpperCase();
    if (/ANSEL/.test(cs)) {
      let out = '', comb = '';
      for (const c of b) {
        if (ANSEL_COMB[c]) { comb += ANSEL_COMB[c]; continue; }
        const ch = c < 128 ? String.fromCharCode(c) : (ANSEL_CHR[c] || '�');
        out += ch + comb; comb = '';
      }
      return { text: out.normalize('NFC'), charset: 'ANSEL' };
    }
    if (/IBM|PC|850|437|DOS/.test(cs)) { let out = ''; for (const c of b) out += c < 128 ? String.fromCharCode(c) : (CP850[c] || '�'); return { text: out, charset: 'IBM PC' }; }
    if (/ANSI|WINDOWS|1252|LATIN|8859/.test(cs) && !/UTF/.test(cs)) return { text: new TextDecoder('windows-1252').decode(b), charset: 'ANSI' };
    try { return { text: new TextDecoder('utf-8', { fatal: true }).decode(b), charset: 'UTF-8' }; }
    catch (e) { return { text: new TextDecoder('windows-1252').decode(b), charset: 'ANSI (gissad)' }; }
  }

  const GMON = { JAN: 1, FEB: 2, MAR: 3, APR: 4, MAY: 5, JUN: 6, JUL: 7, AUG: 8, SEP: 9, OCT: 10, NOV: 11, DEC: 12 };
  /**
   * GEDCOM date → the app's dates ("1850-01-12", "1850-01", "ca 1850", "före 1850", "mellan 1850 och 1860").
   * @param {string} s @returns {string}
   */
  function fromGedDate(s) {
    s = String(s || '').replace(/@#D[A-Z ]+@\s*/gi, '').replace(/\s+/g, ' ').trim();
    if (!s) return '';
    const one = (/** @type {string} */ x) => {
      x = x.trim().replace(/^\((.*)\)$/, '$1');
      const m = x.match(/^(?:(\d{1,2}) )?(?:([A-Z]{3}) )?(\d{3,4})(?:\/\d{1,2})?( B\.?C\.?)?$/i);
      if (!m) return x;
      const y = m[3].padStart(4, '0'), mo = m[2] && GMON[m[2].toUpperCase()];
      if (m[2] && !mo) return x;
      return mo ? (m[1] ? `${y}-${String(mo).padStart(2, '0')}-${m[1].padStart(2, '0')}` : `${y}-${String(mo).padStart(2, '0')}`) : y;
    };
    let m;
    if ((m = s.match(/^(?:BET|FROM)\s+(.+?)\s+(?:AND|TO)\s+(.+)$/i))) return `mellan ${one(m[1])} och ${one(m[2])}`;
    if ((m = s.match(/^(?:ABT|CAL|EST|ABOUT|CA\.?)\s+(.+)$/i))) return 'ca ' + one(m[1]);
    if ((m = s.match(/^(?:BEF|TO)\s+(.+)$/i))) return 'före ' + one(m[1]);
    if ((m = s.match(/^(?:AFT|FROM)\s+(.+)$/i))) return 'efter ' + one(m[1]);
    if ((m = s.match(/^INT\s+(.+?)(?:\s*\((.*)\))?$/i))) return one(m[1]);
    return one(s);
  }

  const GED_EVENTS = { BAPM: 'Dop', CHR: 'Dop', CONF: 'Konfirmation', BURI: 'Begravning', CREM: 'Begravning', EMIG: 'Utvandring', IMMI: 'Invandring', RESI: 'Bosatt', PROB: 'Bouppteckning', _MILT: 'Militärtjänst', MILI: 'Militärtjänst', _MILI: 'Militärtjänst' };
  const OTHER_EVENTS = { CENS: 'Folkräkning', EDUC: 'Utbildning', GRAD: 'Examen', RETI: 'Pension', ADOP: 'Adoption', NATU: 'Medborgarskap', ORDN: 'Prästvigning', WILL: 'Testamente', TITL: 'Titel', RELI: 'Religion', NATI: 'Nationalitet', DSCR: 'Beskrivning', PROP: 'Egendom' };
  const SWE_TYPES = ['Dop', 'Konfirmation', 'Vigsel', 'Kröning', 'Skilsmässa', 'Flytt', 'Bosatt', 'Yrke', 'Militärtjänst', 'Utvandring', 'Invandring', 'Begravning', 'Bouppteckning', 'Fotografi'];
  /** Guess a Swedish source type from a title. @param {string} t */
  function sourceType(t) {
    const s = String(t || '').toLowerCase();
    const R = /** @type {[RegExp,string][]} */ ([[/husförhör|\bhfl\b|\(ai[: ]/, 'Husförhörslängd'], [/födde|födelse|dop|\(c[: ]/, 'Födelse- och dopbok'], [/vigsel|lysning|\(e[: ]/, 'Lysnings- och vigselbok'], [/död|begrav|\(f[: ]/, 'Död- och begravningsbok'], [/flytt|\(b[: ]/, 'Flyttlängd'], [/bouppteck/, 'Bouppteckning'], [/folkräkning|census/, 'Folkräkning'], [/mantal/, 'Mantalslängd'], [/generalmönster|rulla/, 'Generalmönsterrulla'], [/emigrant/, 'Emigrantregister'], [/passager/, 'Passagerarlista'], [/dom(stol|bok)|ting/, 'Domstolsprotokoll'], [/http|www\./, 'Webbplats'], [/församling|kyrkbok/, 'Församlingsbok']]);
    for (const [re, ty] of R) if (re.test(s)) return ty;
    return 'Övrigt';
  }

  /**
   * Parse a GEDCOM 5.5 / 5.5.1 / 7 file into the app's documents. Pure: ids come from `uid`.
   * People get names, sex, birth/death, occupation, events, notes and source citations;
   * families become parent links, partners and marriage/divorce events. Unknown tags are counted.
   * @param {string} text @param {{uid?:(p:string)=>string, now?:string}} [opts]
   */
  function parseGedcom(text, { uid, now } = {}) {
    let seq = 0; const id = uid || ((/** @type {string} */ p) => p + '_g' + (++seq).toString(36));
    const at = now || new Date().toISOString();
    /** @typedef {{lvl:number, xref:string, tag:string, val:string, kids:any[]}} GNode */
    /** @type {GNode[]} */ const roots = []; /** @type {GNode[]} */ const stack = [];
    for (const raw of String(text).replace(/^\uFEFF/, '').split(/\r\n|\r|\n/)) {
      const line = raw.replace(/^\s+/, ''); if (!line) continue;
      const m = line.match(/^(\d+)\s+(?:(@[^@]+@)\s+)?(\S+)(?:\s(.*))?$/); if (!m) continue;
      const n = { lvl: +m[1], xref: m[2] || '', tag: m[3].toUpperCase(), val: m[4] || '', kids: [] };
      if (n.tag === 'CONC' || n.tag === 'CONT') { const p = stack[n.lvl - 1]; if (p) p.val += (n.tag === 'CONT' ? '\n' : '') + n.val; continue; }
      stack.length = n.lvl; const parent = stack[n.lvl - 1];
      if (n.lvl === 0 || !parent) roots.push(n); else parent.kids.push(n);
      stack[n.lvl] = n;
    }
    const kid = (/** @type {GNode} */ n, /** @type {string} */ t) => n.kids.find(k => k.tag === t);
    const kidv = (/** @type {GNode} */ n, /** @type {string} */ t) => { const k = kid(n, t); return k ? k.val.trim() : ''; };
    const byX = {}; for (const r of roots) if (r.xref) byX[r.xref] = r;
    const stats = { persons: 0, families: 0, sources: 0, places: 0, citations: 0, media: 0, probable: 0, unverified: 0, skipped: /** @type {Record<string,number>} */ ({}) };
    const warnings = /** @type {string[]} */ ([]);
    const skip = (/** @type {string} */ t) => { stats.skipped[t] = (stats.skipped[t] || 0) + 1; };
    /** _CERT values this version doesn't know: read as unverified, never as attested. @type {Set<string>} */
    const certOdd = new Set();
    const noteText = (/** @type {GNode} */ n) => { const v = n.val.trim(); if (/^@[^@]+@$/.test(v)) { const r = byX[v]; return r ? r.val.trim() : ''; } return v; };

    /* places, deduplicated by their full name */
    const places = /** @type {Record<string,any>} */ ({}), placeByName = /** @type {Record<string,string>} */ ({});
    const coord = (/** @type {string} */ v) => { const m = String(v || '').trim().match(/^([NSEW])?\s*(-?[\d.,]+)/i); if (!m) return NaN; const x = parseFloat(m[2].replace(',', '.')); return /[SW]/i.test(m[1] || '') ? -x : x; };
    const place = (/** @type {GNode|undefined} */ n) => {
      if (!n) return ''; const name = n.val.trim().replace(/\s*,\s*/g, ', ').replace(/(, )+$/, ''); if (!name) return '';
      let pid = placeByName[name];
      if (!pid) { pid = id('pl'); placeByName[name] = pid; places[pid] = { kind: 'place', id: pid, name, createdAt: at }; stats.places++; }
      const map = kid(n, 'MAP'); if (map && places[pid].lat == null) { const la = coord(kidv(map, 'LATI')), lo = coord(kidv(map, 'LONG')); if (isFinite(la) && isFinite(lo)) { places[pid].lat = la; places[pid].lon = lo; } }
      return pid;
    };

    /* sources */
    const sources = /** @type {Record<string,any>} */ ({}), srcByX = /** @type {Record<string,string>} */ ({}), srcByTitle = /** @type {Record<string,string>} */ ({});
    for (const r of roots) if (r.tag === 'SOUR' && r.xref) {
      const title = kidv(r, 'TITL') || kidv(r, 'ABBR') || r.val.trim() || 'Källa utan titel';
      const s = /** @type {any} */ ({ kind: 'source', id: id('s'), title, type: sourceType(title), createdAt: at });
      const auth = kidv(r, 'AUTH'), publ = kidv(r, 'PUBL'), repo = kid(r, 'REPO'), www = kidv(r, 'WWW');
      if (publ || auth) s.ref = [auth, publ].filter(Boolean).join(', ');
      if (repo) { const rr = byX[repo.val.trim()]; s.archive = (rr && kidv(rr, 'NAME')) || (repo.val.startsWith('@') ? '' : repo.val.trim()); if (!s.archive) delete s.archive; }
      if (www) s.url = www;
      const notes = r.kids.filter(k => k.tag === 'NOTE' || k.tag === 'TEXT').map(noteText).filter(Boolean); if (notes.length) s.notes = notes.join('\n\n');
      sources[s.id] = s; srcByX[r.xref] = s.id; srcByTitle[title] = s.id; stats.sources++;
    }
    /** Citations under a node → [{sourceId, detail, about}] */
    const cites = (/** @type {GNode} */ n, /** @type {string} */ about) => n.kids.filter(k => k.tag === 'SOUR').map(k => {
      let sid = srcByX[k.val.trim()];
      if (!sid) { const t = k.val.trim(); if (!t || t.startsWith('@')) return null; sid = srcByTitle[t]; if (!sid) { sid = id('s'); sources[sid] = { kind: 'source', id: sid, title: t, type: sourceType(t), createdAt: at }; srcByTitle[t] = sid; stats.sources++; } }
      stats.citations++; const c = /** @type {any} */ ({ sourceId: sid, about }); const pg = kidv(k, 'PAGE'); if (pg) c.detail = pg;
      const aid = pg.match(/\b(v\d+[a-z]?\.b\d+(?:\.s\d+)?)\b/i), bid = pg.match(/\b([A-Z]\d{7}_\d{5}|\d{8}_\d{5})\b/);
      if (aid) c.aid = aid[1]; if (bid) { c.bildid = bid[1]; c.url = 'https://sok.riksarkivet.se/bildvisning/' + bid[1]; }
      return c;
    }).filter(Boolean);

    /* people */
    const persons = /** @type {Record<string,any>} */ ({}), perByX = /** @type {Record<string,string>} */ ({});
    for (const r of roots) if (r.tag === 'INDI' && r.xref) {
      const p = /** @type {any} */ ({ kind: 'person', id: id('p'), createdAt: at, events: [], citations: [] });
      const nm = kid(r, 'NAME');
      if (nm) {
        const v = nm.val.trim(); const sm = v.match(/\/([^/]*)\//);
        let given = (sm ? v.replace(sm[0], ' ') : v).replace(/\s+/g, ' ').trim(); let sur = sm ? sm[1].trim() : '';
        if (!given) given = kidv(nm, 'GIVN'); if (!sur) sur = kidv(nm, 'SURN');
        const star = given.split(' ').find(w => /\*$/.test(w)); // Swedish convention: "Anna* Maria" marks the call name
        if (star) { p.callName = star.replace(/\*$/, ''); given = given.replace(/\*/g, ''); }
        const call = kidv(nm, '_CALL') || kidv(nm, '_RUFNAME'); if (call && !p.callName) p.callName = call;
        if (given) p.given = given; if (sur) p.surname = sur;
        const nick = kidv(nm, 'NICK'); if (nick) p.nick = nick;
      }
      const sx = kidv(r, 'SEX').toUpperCase(); if (sx === 'M') p.sex = 'M'; else if (sx === 'F') p.sex = 'K';
      const notes = []; let birthDone = false, deathDone = false;
      /** @type {''|'probable'|'unverified'|null} */ let cert = null; let noteCert = /** @type {''|'probable'|'unverified'} */ ('');
      for (const k of r.kids) {
        const t = k.tag;
        if (t === 'BIRT' && !birthDone) { birthDone = true; const d = fromGedDate(kidv(k, 'DATE')); if (d) p.birthDate = d; const pl = place(kid(k, 'PLAC')); if (pl) p.birthPlace = pl; p.citations.push(...cites(k, 'Födelse')); const nt = kid(k, 'NOTE'); if (nt) notes.push('Födelse: ' + noteText(nt)); }
        else if (t === 'DEAT' && !deathDone) { deathDone = true; const d = fromGedDate(kidv(k, 'DATE')); if (d) p.deathDate = d; const pl = place(kid(k, 'PLAC')); if (pl) p.deathPlace = pl; const ca = kidv(k, 'CAUS'); if (ca) notes.push('Dödsorsak: ' + ca); p.citations.push(...cites(k, 'Död')); const nt = kid(k, 'NOTE'); if (nt) notes.push('Död: ' + noteText(nt)); }
        else if (t === 'OCCU') { const v = k.val.trim(); if (v && !p.occupation) p.occupation = v; const d = fromGedDate(kidv(k, 'DATE')); if (v && (d || p.occupation !== v)) p.events.push({ id: id('e'), type: 'Yrke', desc: v, date: d, placeId: place(kid(k, 'PLAC')) }); p.citations.push(...cites(k, 'Yrke')); }
        else if (t === 'NAME') {
          p.citations.push(...cites(k, 'Namn'));
          if (k !== nm) { // a second NAME is a former name: birth (maiden), married or also-known-as
            const v = k.val.trim(), sm = v.match(/\/([^/]*)\//);
            const g = (sm ? v.replace(sm[0], ' ') : v).replace(/[*\s]+/g, (x) => x.includes(' ') ? ' ' : '').trim() || kidv(k, 'GIVN'), su = (sm ? sm[1].trim() : '') || kidv(k, 'SURN');
            const ty = kidv(k, 'TYPE').toLowerCase(), type = /birth|maiden/.test(ty) ? 'birth' : /married/.test(ty) ? 'married' : 'aka';
            const fn = { given: g === p.given ? '' : g, surname: su === p.surname ? '' : su, type };
            if (fn.given || fn.surname) (p.formerNames = p.formerNames || []).push(fn);
          }
        }
        else if (GED_EVENTS[t] || OTHER_EVENTS[t] || t === 'EVEN' || t === 'FACT') {
          let type = GED_EVENTS[t] || 'Övrigt', desc = k.val.trim(); const ty = kidv(k, 'TYPE');
          if (t === 'EVEN' || t === 'FACT') { const sw = SWE_TYPES.find(x => x.toLowerCase() === ty.toLowerCase()); if (sw) type = sw; else desc = [ty, desc].filter(Boolean).join(': '); }
          else if (OTHER_EVENTS[t]) desc = [OTHER_EVENTS[t], desc].filter(Boolean).join(': ');
          else if (t === 'CREM') desc = desc || 'Kremering';
          if (desc === 'Y') desc = '';
          const e = /** @type {any} */ ({ id: id('e'), type, date: fromGedDate(kidv(k, 'DATE')), placeId: place(kid(k, 'PLAC')) });
          const nt = kid(k, 'NOTE'); const nts = nt ? noteText(nt) : ''; const d2 = [desc, nts].filter(Boolean).join(' – '); if (d2) e.desc = d2;
          p.events.push(e); p.citations.push(...cites(k, 'event:' + e.id));
        }
        else if (t === 'NOTE') { const v = noteText(k); if (v) notes.push(v); const c = certaintyFromNote(v); if (CERTAINTY_RANK[c] > CERTAINTY_RANK[noteCert]) noteCert = c; }
        else if (t === '_CERT') { let c = certaintyFromText(k.val); if (c === null) { c = 'unverified'; certOdd.add(String(k.val).trim()); } if (cert === null) cert = c; }
        else if (t === 'SOUR') p.citations.push(...cites({ ...r, kids: [k] }, ''));
        else if (t === 'OBJE') stats.media++;
        else if (!['SEX', 'FAMC', 'FAMS', 'CHAN', 'RIN', 'REFN', '_UID', 'UID', 'RFN', 'AFN', 'SUBM', 'ANCI', 'DESI', 'RESN', 'ALIA', 'ASSO', 'CREA', '_UPD', 'EXID'].includes(t)) skip(t);
      }
      for (const e of p.events) { if (!e.date) delete e.date; if (!e.placeId) delete e.placeId; }
      if (!p.events.length) delete p.events; if (!p.citations.length) delete p.citations;
      if (notes.length) p.notes = notes.join('\n\n');
      // _CERT says it outright; otherwise a note that starts with OVERIFIERAD or TROLIG (the note stays as it is)
      const certainty = cert !== null ? cert : noteCert; if (certainty) { p.certainty = certainty; stats[certainty]++; }
      persons[p.id] = p; perByX[r.xref] = p.id; stats.persons++;
    }

    /* families */
    for (const r of roots) if (r.tag === 'FAM') {
      stats.families++;
      const h = persons[perByX[kidv(r, 'HUSB')]], w = persons[perByX[kidv(r, 'WIFE')]];
      if (h && w) { h.spouseIds = [...new Set([...(h.spouseIds || []), w.id])]; w.spouseIds = [...new Set([...(w.spouseIds || []), h.id])]; }
      for (const c of r.kids.filter(k => k.tag === 'CHIL')) {
        const ch = persons[perByX[c.val.trim()]]; if (!ch) continue;
        if (h && !ch.fatherId) ch.fatherId = h.id; if (w && !ch.motherId) ch.motherId = w.id;
      }
      for (const [tag, type] of [['MARR', 'Vigsel'], ['DIV', 'Skilsmässa'], ['ENGA', 'Övrigt']]) for (const ev of r.kids.filter(k => k.tag === tag)) {
        const date = fromGedDate(kidv(ev, 'DATE')), pl = place(kid(ev, 'PLAC'));
        for (const [a, b] of [[h, w], [w, h]]) { if (!a) continue;
          const e = /** @type {any} */ ({ id: id('e'), type }); if (b) e.withId = b.id; if (date) e.date = date; if (pl) e.placeId = pl; if (tag === 'ENGA') e.desc = 'Förlovning';
          (a.events = a.events || []).push(e); const cs = cites(ev, 'event:' + e.id); if (cs.length) (a.citations = a.citations || []).push(...cs); }
      }
      if (!h && !w && r.kids.some(k => k.tag === 'CHIL')) warnings.push('En familj saknar föräldrar; barnen lästes in utan koppling.');
    }
    if (certOdd.size) warnings.push(`Okänd säkerhet (${[...certOdd].slice(0, 4).join(', ')}${certOdd.size > 4 ? ' …' : ''}) lästes in som overifierad.`);
    if (stats.media) warnings.push(`${stats.media} bildlänkar hoppades över – själva bilderna följer inte med i en GEDCOM-fil.`);
    const sk = Object.entries(stats.skipped).sort((a, b) => b[1] - a[1]);
    if (sk.length) warnings.push('Okända uppgifter som inte lästes in: ' + sk.slice(0, 6).map(([t, n]) => `${t} (${n})`).join(', ') + (sk.length > 6 ? ' …' : '') + '.');
    const head = roots.find(r => r.tag === 'HEAD'); const srcApp = head ? (kidv(kid(head, 'SOUR') || /** @type {any} */ ({ kids: [] }), 'NAME') || kidv(head, 'SOUR')) : '';
    return { persons, places, sources, stats, warnings, from: srcApp };
  }

  /**
   * @typedef {{kind:string,id:string,before:any,after:any}} DocChange
   * @typedef {{label:(string|null),changes:DocChange[]}} HistGroup
   */
  /**
   * Undo/redo history of document changes. Changes recorded close together form one
   * user action (a group); undo returns what to write back, newest change first.
   * Several changes to the same document within a group keep the first "before".
   * @param {{limit?:number}} [opts]
   */
  function createHistory({ limit = 60 } = {}) {
    /** @type {HistGroup[]} */ const undo = [];
    /** @type {HistGroup[]} */ const redo = [];
    /** @type {HistGroup|null} */ let open = null;
    return {
      /** @param {DocChange} ch @param {string} [label] */
      record(ch, label) {
        if (!open) { open = { label: label || null, changes: [] }; undo.push(open); if (undo.length > limit) undo.shift(); redo.length = 0; }
        const ex = open.changes.find(c => c.kind === ch.kind && c.id === ch.id);
        if (ex) ex.after = ch.after; else open.changes.push({ ...ch });
        if (label && !open.label) open.label = label;
      },
      /** Name the action being recorded (or the next one). @param {string} l */
      label(l) { if (open) open.label = l; },
      close() { if (open && !open.changes.length) undo.pop(); open = null; },
      isOpen: () => !!open,
      canUndo: () => undo.length > 0,
      canRedo: () => redo.length > 0,
      peekUndo: () => undo[undo.length - 1] || null,
      peekRedo: () => redo[redo.length - 1] || null,
      /** @returns {{group:HistGroup, apply:{kind:string,id:string,doc:any}[]}|null} */
      undo() {
        this.close(); const g = undo.pop(); if (!g) return null; redo.push(g);
        return { group: g, apply: g.changes.slice().reverse().map(c => ({ kind: c.kind, id: c.id, doc: c.before })) };
      },
      /** @returns {{group:HistGroup, apply:{kind:string,id:string,doc:any}[]}|null} */
      redo() {
        this.close(); const g = redo.pop(); if (!g) return null; undo.push(g);
        return { group: g, apply: g.changes.map(c => ({ kind: c.kind, id: c.id, doc: c.after })) };
      },
      clear() { undo.length = 0; redo.length = 0; open = null; },
      size: () => ({ undo: undo.length, redo: redo.length }),
    };
  }

  /* ------------------------------------------------------------ Archive search: matching */

  /** From this score a hit is shown as a likely match; below `weak` it is folded away. */
  const ARCHIVE_SCORE = { strong: 70, weak: 40 };

  /** Spellings that fold to one given name once the general rules in foldName have run. */
  const NAME_SPELLINGS = /** @type {Record<string,string>} */ ({ pehr: 'per', par: 'per', pahr: 'per', olov: 'olof', olaf: 'olof', oluf: 'olof', olav: 'olof', ola: 'olof', gustaf: 'gustav', niels: 'nils' });

  /** Names already folded. A search meets the same names thousands of times. @type {Map<any, string>} */
  const folded = new Map();

  /**
   * Fold a name for comparison: lower case, no diacritics, old and new spellings merged
   * (Pehr/Per/Pär, Ola/Oluf/Olof, Carl/Karl, Christina/Kristina, Elisabeth/Elisabet, Britta/Brita).
   * @param {string|undefined|null} s
   */
  function foldName(s) {
    const known = folded.get(s); if (known !== undefined) return known;
    const t = String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z\s-]/g, '')
      .replace(/w/g, 'v').replace(/ph/g, 'f').replace(/th/g, 't').replace(/ck/g, 'k').replace(/ch/g, 'k')
      .replace(/c(?=[aou]|$)/g, 'k').replace(/q/g, 'k').replace(/z/g, 's').replace(/(.)\1+/g, '$1').trim();
    const f = NAME_SPELLINGS[t] || t;
    if (folded.size > 20000) folded.clear();
    folded.set(s, f); return f;
  }

  /** The ends that a patronymic can have: Olofsson, Olofssön, Olofss; Olofsdotter, Olofsdtr, Olofsd. */
  const SON_END = /(ss?[oö]n|ss?en|ss)$/, DAUGHTER_END = /(d[oå]tt?er|dtr|dr|sdott?|sdått?|sdt|sd)$/;
  /** The last word of a surname, without the marks that a shortened one has: Olofsd:r, Olofss. @param {string|undefined|null} s */
  const lastWord = (s) => String(s || '').toLowerCase().replace(/[.:,()?"'*]/g, '').trim().split(/\s+/).pop() || '';
  /** Does this look like a patronymic (Olofsson, Persdotter, or the register's abbreviation Olofss)? @param {string} s */
  const isPatronymic = (s) => { const w = lastWord(s); return SON_END.test(w) || DAUGHTER_END.test(w); };
  /** What a short form of a patronymic stands for as well: Olsson is Olofsson, Ersson is Eriksson, and Jansson is Jonsson or Johansson. */
  const SHORT_FOR = /** @type {Record<string,string[]>} */ ({ ol: ['olof'], ohl: ['olof'], er: ['erik'], jan: ['jon', 'johan'], john: ['jon', 'johan'] });

  /**
   * The father's given name a patronymic stands for, in the spellings it may have: Olofsson → olof,
   * Andersson → ander/anders, Ersson → er/ers/erik.
   * @param {string} patronym @returns {string[]}
   */
  function patronymStems(patronym) {
    const w = lastWord(patronym), m = w.match(DAUGHTER_END) || w.match(SON_END); if (!m) return [];
    const stem = w.slice(0, w.length - m[0].length);
    const stems = [...new Set([stem, stem.replace(/s$/, ''), stem + (/^s[sd]/.test(m[0]) ? 's' : '')])].filter((x) => x.length >= 2).map(foldName);
    return stems.flatMap((x) => [x, ...(SHORT_FOR[x] || [])]);
  }

  /**
   * Given names in a short form and in a long one, as foldName leaves them. In the births that follow each other in a family,
   * the same mother or father has now the one and now the other, far more often than two people would by chance.
   */
  const LONG_GIVEN = /** @type {Record<string,string>} */ ({ stina: 'kristina', kerstin: 'kristina', karin: 'katarina', kajsa: 'katarina', greta: 'margareta', lisa: 'elisabet', lisbet: 'elisabet', anika: 'ana', elna: 'elin', lena: 'helena',
    malin: 'magdalena', malena: 'magdalena', agnes: 'agneta', ula: 'ulrika', lota: 'karlota', inger: 'ingrid', brita: 'birgita', pernila: 'petronela', peter: 'per', johanes: 'johan', john: 'johan', andreas: 'anders', matias: 'mats' });
  /** @param {string} f a name from foldName */
  const longGiven = (f) => LONG_GIVEN[f] || f;

  /** Is this patronymic (Olofsson, Olsson, Olofss) formed from this father's given name? @param {string} patronym @param {string|undefined} fatherGiven */
  function patronymMatches(patronym, fatherGiven) {
    const fg = foldName(String(fatherGiven || '').split(/[\s-]+/)[0]);
    return !!fg && patronymStems(patronym).some((st) => st === fg || fg.startsWith(st) || (fg.length >= 3 && st.startsWith(fg)) || longGiven(st) === longGiven(fg));
  }

  /** The given names in a name, one by one. A shortened one can stand right before the next: J.P. is J. and P. @param {string} s */
  const givenWords = (s) => s.replace(/\*/g, '').replace(/\./g, '. ').split(/[\s,-]+/).filter(Boolean);

  /**
   * Read a name as the registers write it: "Olsson Lindmark, Olof" (surname part, then given names).
   * Without a comma it is read as "Given Surname", so a record without a surname has to keep the comma: ", Anna Maria".
   * A leading patronymic before the family name is split off.
   * @param {string|undefined|null} s
   * @returns {{raw:string, given:string[], patronym:string, family:string}}
   */
  function parseRegisterName(s) {
    const raw = String(s || '').replace(/\s+/g, ' ').trim();
    let last = '', first = '';
    const i = raw.indexOf(',');
    if (i >= 0) { last = raw.slice(0, i).trim(); first = raw.slice(i + 1).trim(); }
    else { const t = raw.split(' '); if (t.length > 1) { last = t.pop() || ''; first = t.join(' '); } else first = raw; }
    const lt = last.split(' ').filter(Boolean);
    const patronym = lt.length >= 2 && isPatronymic(lt[0]) ? lt[0] : '';
    return { raw, given: givenWords(first), patronym, family: patronym ? lt.slice(1).join(' ') : last };
  }
  /** Read the name of a child in a birth record, where the registers have given names only: the last of them is no surname. @param {string} s */
  const parseChildName = (s) => ({ raw: s, given: givenWords(s), patronym: '', family: '' });

  /** Given names to compare: the given names, then the call name and any former ones. @param {any} p @returns {string[]} */
  const givenTokens = (p) => {
    const g = givenWords(String(p.given || ''));
    for (const c of [p.callName, ...(p.formerNames || []).map((/** @type {any} */ n) => n.given)]) for (const x of givenWords(String(c || ''))) if (!g.some((y) => foldName(y) === foldName(x))) g.push(x);
    return g;
  };
  /** Does anybody know this name? Nothing, a question mark, "N.N." and "Okänd" are no names. @param {string|undefined|null} name */
  const isName = (name) => !/^\P{L}*(n\P{L}*n|okän[dt])?\P{L}*$/iu.test(name || '');
  /** Surnames a person is known by, birth name first. @param {any} p @returns {string[]} */
  const surnamesOf = (p) => { const former = p.formerNames || []; return [...new Set([...former.filter((/** @type {any} */ n) => n.type === 'birth'), p, ...former].map((n) => n.surname).filter(isName))]; };
  /**
   * Is a husband's surname all that the tree has for this woman? The registers have her by the one she was born with, and so
   * nobody knows hers. It is her own as well when her father has it, or when it is made from his given name.
   * @param {any} p @param {any[]} partners @param {any} father
   */
  function hasHusbandsName(p, partners, father) {
    const last = (/** @type {string} */ n) => foldName(lastWord(n)), own = surnamesOf(p), theirs = partners.flatMap(surnamesOf).map(last);
    const fromFather = (/** @type {string} */ n) => !!father && (patronymMatches(n, father.given) || surnamesOf(father).map(last).includes(last(n)));
    return p.sex === 'K' && own.length > 0 && own.every((n) => theirs.includes(last(n)) && !fromFather(n));
  }

  /** The surnames in a name as parseRegisterName reads it: Nilsson Ekelöv is both Ekelöv and Nilsson. @param {{family:string, patronym:string}} n */
  const surnamesIn = (n) => [n.family, n.patronym].filter(isName);

  /**
   * How the given names of somebody in the tree compare with those on a record: the first ones are the same, or another
   * spelling or form of it; some other one is the same; one is, while each side has a name that the other lacks ('part');
   * or none is. "Joh." is Johan. An initial that fits says too little to count: 'unknown'.
   * @param {any} p @param {string[]} got @returns {'same'|'variant'|'other'|'part'|'unknown'|'none'}
   */
  function givenMatch(p, got) {
    const have = givenTokens(p), near = (/** @type {string} */ a, /** @type {string} */ b) => a === b || (a.length >= 5 && lev(a, b) <= 1);
    const close = (/** @type {string} */ x, /** @type {string} */ y) => {
      const fx = foldName(x), fy = foldName(y), lx = longGiven(fx), ly = longGiven(fy); if (!fx || !fy) return '';
      if (fx === fy) return x.toLowerCase() === y.toLowerCase() ? 'same' : 'variant';
      if (near(fx, fy) || ((lx !== fx || ly !== fy) && near(lx, ly))) return 'variant';
      const [short, long, written] = fx.length < fy.length ? [fx, fy, x] : [fy, fx, y];
      return !long.startsWith(short) ? '' : short.length === 1 ? 'initial' : written.endsWith('.') ? 'variant' : '';
    };
    /** Is one of these names nowhere among the others? What somebody was called, "Kalle" or (Kalle), is not asked for. */
    const lacking = (/** @type {string[]} */ names, /** @type {string[]} */ others) => names.some((x) => isName(x) && !/^["'”“(]/.test(x) && !others.some((y) => close(x, y)));
    const apart = () => lacking(got, have) && lacking(givenWords(String(p.given || '')), got);
    const first = close(have[0], got[0]); if (first && first !== 'initial') return apart() ? 'part' : first;
    let initial = false;
    for (const x of have) for (const y of got) { const m = close(x, y); if (m && m !== 'initial') return apart() ? 'part' : 'other'; if (m && (x === have[0] || y === got[0])) initial = true; }
    return initial ? 'unknown' : 'none';
  }

  /** The best that any spelling of a name on a record gives. It is 'unknown' as well when the tree or the record has no given name. @param {any} p @param {{given:string[]}[]} spelt */
  function bestGiven(p, spelt) {
    const known = spelt.filter((n) => isName(n.given.join(' '))); if (!known.length || !isName(givenTokens(p).join(' '))) return 'unknown';
    const got = known.map((n) => givenMatch(p, n.given));
    return /** @type {const} */ (['same', 'variant', 'other', 'part', 'unknown']).find((m) => got.includes(m)) || 'none';
  }

  /**
   * Is this the same surname? One letter may be wrong in a name of five or more. For two patronymics that goes for the
   * fathers' names, so that Hansson is not Månsson.
   * @param {string} a @param {string} b
   */
  function sameSurname(a, b) {
    const near = (/** @type {string} */ x, /** @type {string} */ y) => !!x && !!y && (x === y || (Math.max(x.length, y.length) >= 5 && lev(x, y) <= 1));
    const sx = patronymStems(a), sy = patronymStems(b), bare = (/** @type {string} */ x) => x.replace(/s$/, '');
    return sx.length && sy.length ? sx.some((x) => sy.some((y) => near(bare(x), bare(y)))) : near(foldName(lastWord(a)), foldName(lastWord(b)));
  }

  /** What a place in the tree can be that is no parish: the provinces, the country, and the counties that are not named after a town. */
  const LARGER_PLACES = new Set(['Blekinge', 'Bohuslän', 'Dalarna', 'Dalsland', 'Gotland', 'Gästrikland', 'Halland', 'Hälsingland', 'Härjedalen', 'Jämtland', 'Lappland', 'Medelpad', 'Norrbotten',
    'Närke', 'Skåne', 'Småland', 'Södermanland', 'Uppland', 'Värmland', 'Västerbotten', 'Västergötland', 'Västmanland', 'Ångermanland', 'Öland', 'Östergötland', 'Sverige', 'Sweden',
    'Gävleborg', 'Kronoberg', 'Malmöhus', 'Skaraborg', 'Västernorrland', 'Västra Götaland', 'Älvsborg'].map(foldName));
  /** Words that say what kind of parish it is and not which, as foldName leaves them: in the registers Helsingborgs stadsförsamling is Helsingborg Stad. */
  const PARISH_KIND = /^((stad|land|domkyrko|lap|garnison|slot|hospital|amiralitet)s?)?(forsamling|[ls]?fs|soken|sn|kyrkoarkiv)?$/;
  /** The first word of a name that goes together with the next, in the ways it is written: N. Mellby and N:a Mellby are Norra Mellby. */
  const PARISH_FIRST = /** @type {[RegExp, string][]} */ ([[/^(n|na|nora) /, 'nora'], [/^(s|sa|sodra) /, 'sodra'], [/^(o|oa|ostra) /, 'ostra'], [/^(v|va|vastra) /, 'vastra'], [/(^| )(st|sta|sankta?) /, '$1st']]);
  /** The words that tell a parish from the others: Helsingborgs stadsförsamling → helsingborgs, Malmö S:t Petri → malmo, stpetri. @param {string} s */
  function parishWords(s) {
    const all = foldName(s).split(/[\s-]+/).filter(Boolean), telling = all.filter((w) => !PARISH_KIND.test(w));
    return PARISH_FIRST.reduce((name, [re, first]) => name.replace(re, first), (telling.length ? telling : all).join(' ')).split(' ');
  }
  /** The parts of a place in the tree that can be a parish: "Byn, Gudmundrå sn, Ångermanland" → Byn, Gudmundrå sn. "Byn i Gudmundrå" and "Gudmundrå (Y)" have two parts as well. @param {any} place @returns {string[]} */
  const parishesIn = (place) => String(place || '').split(/[,;()]|\si\s/).filter((x) => { const f = foldName(x); return f && !LARGER_PLACES.has(f) && !/\blan$|^okan[dt]\b/.test(f) && !(x.trim().toUpperCase() in COUNTY); });

  /** Can a place in the tree ("Gudmundrå sn", "Gudmundrås socken", "Byn, Gudmundrå") be this parish of the registers? One name can go on where the other ends, but Torp is not Torpa. @param {string} place @param {string} parish */
  function parishMatch(place, parish) {
    const there = parishWords(parish), same = (/** @type {string} */ x, /** @type {string} */ y) => x === y || x === `${y}s` || y === `${x}s`;
    return there.length > 0 && parishesIn(place).map(parishWords).some((here) => {
      const [short, long] = here.length < there.length ? [here, there] : [there, here];
      return short.every((w, i) => same(w, long[i])) || here.join('') === there.join('');
    });
  }

  /** The age at which few still have children, for each parent. A few years more can happen. */
  const OLDEST = /** @type {Record<string,number>} */ ({ mother: 46, father: 65 });

  /** Who is whose child in the whole tree: worked out the first time that a search needs it, and kept in the `ctx` of that search. @param {{persons:Record<string,any>, kids?:Map<string,any[]>}} ctx */
  const kidsIn = (ctx) => ctx.kids || (ctx.kids = kidsIndex(ctx.persons));
  /** The partners the tree knows of: the spouses, and the other parent of each child. @param {any} person @param {{persons:Record<string,any>, kids?:Map<string,any[]>}} ctx @returns {any[]} */
  const partnersIn = (person, ctx) => [...new Set([...(person.spouseIds || []), ...(kidsIn(ctx).get(person.id) || []).map((c) => (c.fatherId === person.id ? c.motherId : c.fatherId))])].map((id) => ctx.persons[id]).filter(Boolean);
  /** The weddings of somebody that have a year. One can be saved with the partner: the app has it where it was entered, and shows it on both. @param {any} person @param {{persons:Record<string,any>, kids?:Map<string,any[]>}} ctx @returns {any[]} */
  const weddingsOf = (person, ctx) => [...(person.events || []), ...partnersIn(person, ctx).flatMap((p) => (p.events || []).filter((/** @type {any} */ e) => e.withId === person.id))].filter((e) => e.type === 'Vigsel' && yearOf(e.date));

  /**
   * Where the tree has it that something took place: the birthplace for somebody's own birth; for a marriage or a child,
   * everywhere that the person, the partners and the children are known from. Each by its parish when the tree has that,
   * else by its name, which can be one. A place that is no parish is left out.
   * @param {any} person @param {'birth'|'child'|'marriage'} role @param {{persons:Record<string,any>, places?:Record<string,any>, kids?:Map<string,any[]>}} ctx @returns {string[]}
   */
  function placesOf(person, role, ctx) {
    const ids = role === 'birth' ? [person.birthPlace] : [...[person, ...partnersIn(person, ctx)].flatMap((p) => [p.birthPlace, p.deathPlace, ...(p.events || []).map((/** @type {any} */ e) => e.placeId)]), ...(kidsIn(ctx).get(person.id) || []).map((c) => c.birthPlace)];
    return [...new Set(ids.map((id) => { const place = (ctx.places || {})[id] || {}; return [place.parish, place.name].find((x) => parishesIn(x).length > 0); }).filter(Boolean))];
  }

  /**
   * The years that a date in the tree allows: one, or any between two ("mellan 1840 och 1850"), or all before or after one
   * ("före 1850", "efter 1850"). "ca 1850" is 1850. Null when it has no year.
   * @param {string|undefined} date @returns {[number, number]|null}
   */
  function yearsIn(date) {
    const s = String(date || '').trim(), [a, b] = (s.match(/\d{4}/g) || []).map(Number); if (!a) return null;
    if (/^(före|fore|innan)/i.test(s)) return [-Infinity, a];
    if (/^efter/i.test(s)) return [a, Infinity];
    return /^mellan/i.test(s) && b ? [Math.min(a, b), Math.max(a, b)] : [a, a];
  }
  /** Is this date about a year and no more? @param {string|undefined} date */
  const isApprox = (date) => /^(ca|cirka|omkr|~)/i.test(String(date || '').trim());
  /** A date in the tree as the reasons show it: the year, or the words when there are any. @param {string|undefined} date */
  const yearText = (date) => (/^\d/.test(String(date).trim()) ? String(yearOf(date)) : String(date).trim());
  /** When somebody was born, as the tree has it. Without a birth the year of the baptism will do. @param {any} p @returns {string|undefined} */
  const birthOf = (p) => { const baptism = yearOf(p.birthDate) ? null : (p.events || []).find((/** @type {any} */ e) => e.type === 'Dop' && yearOf(e.date)); return baptism ? yearText(baptism.date) : p.birthDate; };
  /** Month and day of a date, and nothing for what cannot be read: the registers have 1887-05-?? and 1887-00-00. @param {string|undefined} date */
  const dayIn = (date) => (String(date).trim().match(/^\d{4}-(\d{1,2})(?:-(\d{1,2}))?/) || []).slice(1).map(Number);

  /**
   * How a tree date and a register date compare: the same day, the same year, a couple of years off, or far off. `years` is
   * the gap in years, from the nearest one that the tree allows. Null when either side has no year.
   * @param {string|undefined} have @param {string|undefined} got @param {{date:string, year:string}} noun
   * @returns {{code:string, text:string, points:number, years:number}|null}
   */
  function dateEvidence(have, got, noun) {
    const span = yearsIn(have), gy = yearOf(got); if (!span || !gy) return null;
    const [lo, hi] = span, open = hi > lo, years = Math.max(lo - gy, gy - hi, 0), both = `(${gy} i arkivet, ${yearText(have)} i trädet)`;
    if (!years && open) return { code: 'date-near', text: `${noun.year}et går ihop med trädet ${both}`, points: isFinite(hi - lo) ? 6 : 0, years };
    if (!years) {
      const [hm, hd] = dayIn(have), [gm, gd] = dayIn(got);
      if (hm && hd && hm === gm && hd === gd) return { code: 'date-exact', text: `samma ${noun.date}`, points: 35, years };
      return (hm && gm && hm !== gm) || (hd && gd && hd !== gd) ? { code: 'date-year', text: `samma ${noun.year}, men inte samma dag`, points: 8, years } : { code: 'date-year', text: `samma ${noun.year}`, points: 20, years };
    }
    if (years <= 2) return { code: 'date-near', text: `${noun.year}et skiljer ${years} år ${both}`, points: open ? 0 : 6, years };
    if (years <= 5 && isApprox(have)) return { code: 'date-near', text: `${noun.year}et är ungefär detsamma ${both}`, points: 0, years };
    return { code: 'date-far', text: `${noun.year}et stämmer inte ${both}`, points: -35, years };
  }

  /** The years that somebody was born in by what a record says of their age: 24, "24 år", or a year or date of birth. @param {any} text @param {number|null} year of the record @returns {[number, number]|null} */
  function bornByAge(text, year) {
    const s = String(text || '').trim(), born = (/^\d{4}(?=-|$)/.exec(s) || [])[0], age = (/^(\d{2})(?=\s*(år|$))/i.exec(s) || [])[1];
    if (born) return !year || (year - Number(born) >= 14 && year - Number(born) < 100) ? [Number(born), Number(born)] : null;
    return age && year && Number(age) >= 14 ? [year - Number(age) - 1, year - Number(age)] : null;
  }

  /**
   * Score how well one register hit fits a person, and say why. `ctx.role` tells what the hit was
   * searched for: 'birth' (the person's own birth record), 'child' (the person is a parent in a
   * birth record) or 'marriage' (the person is the bride or groom). Starts at 0: evidence for adds,
   * evidence against subtracts, and what the tree does not know counts for nothing either way.
   *
   * A record is `{kind:'birth', date, parish, child, sex, father, mother}` or `{kind:'marriage', date, parish, groom, bride}`,
   * with names as "Surname, Given", and the child by its given names alone. `sex` is the child's, 'M' or 'K', when the
   * register has it. `normalised` can hold Riksarkivet's normalised spelling of any of the names. The better of the two
   * spellings counts, name by name: a tree can have one name as in the book and the next in its modern form.
   *
   * A record from another parish than the tree has is 'maybe' at most, however well the rest fits, and it keeps its score.
   * A marriage can have `ages: {groom, bride}` as the register writes them; the age tells namesakes apart when the partner is unknown.
   * So sort by level first, then by score. The same goes for a child when the tree has no place for the family: then the
   * names of two parents are all there is, and many couples share those. And it goes for somebody's own birth when each side
   * has a given name that the other lacks, unless the day is the same: Karl Johan had a brother Karl August.
   *
   * Use the same `ctx` for all the records of a search, and a new one for the next search: it remembers who is whose child.
   * @param {any} person @param {any} cand the record
   * @param {{persons:Record<string,any>, places?:Record<string,any>, role?:'birth'|'child'|'marriage', kids?:Map<string,any[]>}} ctx
   * @returns {{score:number, level:'strong'|'maybe'|'weak', reasons:{code:string, text:string, points:number}[]}}
   */
  function candidateScore(person, cand, ctx) {
    const persons = ctx.persons || {};
    const role = ctx.role || (cand.kind === 'marriage' ? 'marriage' : 'birth');
    /** @typedef {{code:string, text:string, points:number}} Reason */
    const none = { score: 0, level: /** @type {'weak'} */ ('weak'), reasons: /** @type {Reason[]} */ ([]) };
    if ((role === 'marriage') !== (cand.kind === 'marriage')) return none;

    /** The name of one person on the record: as shown, the ways it is spelt, and the surnames in them. @param {string} side */
    const named = (side) => {
      const both = [cand[side], (cand.normalised || {})[side]].filter(Boolean), spelt = both.map(side === 'child' ? parseChildName : parseRegisterName);
      return { rec: both[0] || '', spelt, surnames: spelt.flatMap(surnamesIn) };
    };

    /** Evidence from the person's given names, worth `points` when they are spelt the same. @returns {Reason[]} */
    const givenReasons = (/** @type {string} */ side, /** @type {number} */ points) => {
      const { rec, spelt } = named(side), m = bestGiven(person, spelt);
      if (m === 'unknown') return [];
      if (m === 'none') return [{ code: 'name-differs', text: `förnamnet stämmer inte (${rec})`, points: -40 }];
      if (m === 'other') return [{ code: 'name-given', text: `ett av förnamnen stämmer (${rec})`, points: points - 12 }];
      if (m === 'part') return [{ code: 'name-part', text: `förnamnen stämmer bara delvis (${rec})`, points: points - 12 }];
      return [{ code: 'name-given', text: `förnamnet stämmer${m === 'variant' ? ', med annan stavning' : ''} (${rec})`, points: m === 'variant' ? points - 4 : points }];
    };

    /** The partners of somebody. For a parent of the person, the other parent and the spouses will do: it saves going through the whole tree. @param {any} p @returns {any[]} */
    const partnersOf = (p) => (role === 'birth' ? [person.fatherId, ...(p.spouseIds || [])].map((id) => persons[id]).filter(Boolean) : partnersIn(p, ctx));

    /** Is one of the surnames on the record that of somebody in the tree, or else a patronymic made from their father's given name? Null when the tree or the record has none to go by. @param {any} p @param {string[]} theirs */
    const surnameFit = (p, theirs) => {
      const mine = surnamesOf(p).flatMap((s) => surnamesIn(parseRegisterName(`${s},`))), father = persons[p.fatherId]; if (!mine.length || !theirs.length) return null;
      const own = mine.some((a) => theirs.some((b) => sameSurname(a, b))), patronym = (father && theirs.find((b) => patronymMatches(b, father.given))) || '';
      return own || patronym || !hasHusbandsName(p, partnersOf(p), father) ? { own, patronym } : null;
    };

    /** Evidence from the person's name: the given names and the surname. @returns {Reason[]} */
    const nameReasons = (/** @type {string} */ side) => {
      const theirs = named(side).surnames, out = givenReasons(side, 26), fit = surnameFit(person, theirs);
      if (fit && fit.own) out.push({ code: 'surname', text: 'efternamnet stämmer', points: 14 });
      else if (fit && fit.patronym) out.push({ code: 'surname', text: `patronymikonet ${fit.patronym} stämmer med personens far (${givenTokens(persons[person.fatherId])[0]})`, points: 10 });
      else if (fit) out.push({ code: 'surname-differs', text: `efternamnet stämmer inte (${theirs[0]})`, points: -12 });
      return out;
    };

    const born = yearsIn(birthOf(person)), died = yearsIn(person.deathDate), cy = yearOf(cand.date);
    /** Was somebody alive in the year of the record? A father can have died before the child was born. @param {any} p @param {string} side */
    const alive = (p, side) => { const d = yearsIn(p.deathDate); return !cy || !d || cy <= d[1] + (side === 'father' ? 1 : 0); };
    /** Was somebody grown up that year, and not too old to have a child when the record is of one? @param {any} p @param {string} side */
    const ofAge = (p, side) => { const b = yearsIn(birthOf(p)); return !cy || !b || (cy - b[0] >= 14 && !(cy - b[1] > OLDEST[side] + 4)); };

    /**
     * Evidence from the other person on the record: a parent of the child, or the other spouse. The same given name with
     * another surname says nothing: one namesake in twenty has such a wife, and the right one is written so about as often.
     * Nor does a partner who was dead by then. One of the wrong age is somebody else, but another name still speaks against.
     * @returns {Reason[]}
     */
    const partnerReasons = (/** @type {string} */ side) => {
      const { rec, spelt, surnames } = named(side), known = partnersIn(person, ctx).filter((p) => alive(p, side)).map((p) => {
        const fit = surnameFit(p, surnames); return { given: bestGiven(p, spelt), surname: !fit ? 'unknown' : fit.own || fit.patronym ? 'fits' : 'differs', ofAge: ofAge(p, side) };
      }).filter((p) => p.given !== 'unknown' && (p.ofAge || p.given === 'none'));
      if (!known.length) return [];
      const alike = known.filter((p) => p.given === 'same' || p.given === 'variant');
      if (alike.some((p) => p.surname !== 'differs')) return [{ code: 'partner', text: `partnerns namn stämmer (${rec})`, points: 24 }];
      if (known.some((p) => (p.given === 'other' || p.given === 'part') && p.surname === 'fits')) return [{ code: 'partner', text: `partnerns efternamn och ett av förnamnen stämmer (${rec})`, points: 12 }];
      if (alike.length) return [{ code: 'partner-given', text: `partnerns förnamn stämmer, men inte efternamnet (${rec})`, points: 0 }];
      if (known.some((p) => p.given !== 'none' && p.surname === 'unknown')) return [];
      return [{ code: 'partner-differs', text: `ingen partner i trädet heter så (${rec})`, points: -15 }];
    };

    /** Evidence from the person's age then: too young, too old or as one would think, each when it goes for all the years that the tree allows. @returns {Reason[]} */
    const ageReasons = (/** @type {string} */ then, /** @type {number} */ low, /** @type {number} */ high, /** @type {number} */ tooOld, /** @type {number} */ points) => {
      if (!born || !cy) return [];
      const least = cy - born[1], most = cy - born[0], open = most > least;
      if (most < 14) return [{ code: 'age', text: most < 0 ? `personen var inte född ${cy}` : `personen var ${open ? 'högst' : 'bara'} ${most} år ${then}`, points: -45 }];
      if (least > tooOld) return [{ code: 'age', text: `personen skulle ha varit ${open ? 'minst ' : ''}${least} år ${then}`, points: -40 }];
      return least >= low && most <= high ? [{ code: 'age', text: `rimlig ålder ${then} (${open ? `${least}–${most}` : least} år)`, points }] : [];
    };
    const places = cand.parish ? placesOf(person, role, ctx) : [], here = places.find((name) => parishMatch(name, cand.parish));
    /** @type {Reason[]} */ let reasons = [];

    if (role === 'birth') {
      const noun = { date: 'födelsedatum', year: 'födelseår' };
      reasons.push(...givenReasons('child', 30));
      if (/^[MK]{2}$/.test(`${person.sex}${cand.sex}`) && person.sex !== cand.sex) reasons.push({ code: 'sex-differs', text: `arkivet har en ${cand.sex === 'M' ? 'pojke' : 'flicka'}`, points: -40 });
      const d = dateEvidence(birthOf(person), cand.date, noun);
      if (d) {
        reasons.push(d);
        if (d.code === 'date-far' && d.years >= 15) reasons.push({ code: 'generation', text: 'troligen en annan generation', points: -15 });
      }
      const atBirth = surnamesOf(person)[0] || '';
      for (const [key, side, who] of [['fatherId', 'father', 'faderns'], ['motherId', 'mother', 'moderns']]) {
        const { rec, spelt, surnames } = named(side); if (!rec) continue;
        const tp = persons[person[key]];
        if (tp) {
          const m = bestGiven(tp, spelt);
          if (m === 'same' || m === 'variant') reasons.push({ code: 'parent-given', text: `${who} förnamn stämmer (${rec})`, points: 14 });
          else if (m === 'other' || m === 'part') reasons.push({ code: 'parent-given', text: `ett av ${who} förnamn stämmer (${rec})`, points: 7 });
          else if (m === 'none') reasons.push({ code: 'parent-differs', text: `${who} förnamn stämmer inte (${rec})`, points: -14 });
          const fit = surnameFit(tp, surnames);
          if (fit && fit.own) reasons.push({ code: 'parent-surname', text: `${who} efternamn stämmer`, points: 4 });
        } else if (key === 'fatherId' && isPatronymic(atBirth)) {
          // A name in -son can have been handed down, as it was to a quarter of those born from 1850 on. Then the father has it
          // himself, and his given name says nothing. If the record leaves out his surname, nobody knows. A name in -dotter
          // was always made from his given name.
          const given = spelt.map((n) => n.given[0]).filter((g) => isName(g) && foldName(g).length > 1), handedDown = !DAUGHTER_END.test(lastWord(atBirth)) && (!surnames.length || surnames.some((b) => sameSurname(atBirth, b)));
          if (given.some((g) => patronymMatches(atBirth, g))) reasons.push({ code: 'parent-patronym', text: `efternamnet ${atBirth} passar faderns förnamn (${rec})`, points: 6 });
          else if (given.length && !handedDown) reasons.push({ code: 'parent-patronym-differs', text: `efternamnet ${atBirth} passar inte faderns namn (${rec})`, points: -8 });
        }
      }
      if (places.length) reasons.push(here ? { code: 'parish', text: `samma församling (${cand.parish})`, points: 14 } : { code: 'parish-differs', text: `annan församling (${cand.parish}, trädet har ${places[0]})`, points: -6 });
    } else {
      // The person is one of two named on the record: try each side that fits their sex and keep the better.
      const sides = role === 'child' ? (person.sex === 'M' ? ['father'] : person.sex === 'K' ? ['mother'] : ['father', 'mother']) : (person.sex === 'M' ? ['groom'] : person.sex === 'K' ? ['bride'] : ['groom', 'bride']);
      const other = { father: 'mother', mother: 'father', groom: 'bride', bride: 'groom' };
      let best = /** @type {Reason[]|null} */ (null), bestSum = -Infinity;
      for (const side of sides) {
        if (!named(side).rec) continue;
        const rs = [...nameReasons(side), ...partnerReasons(other[/** @type {'father'} */ (side)])];
        const says = role === 'marriage' && born ? bornByAge((cand.ages || {})[side], cy) : null, off = says && born && isFinite(born[1] - born[0]) ? Math.max(says[0] - born[1], born[0] - says[1], 0) : null;
        if (off !== null) {
          const slack = isApprox(birthOf(person)) ? 3 : 0, written = String(cand.ages[side]).replace(/^(\d{2})$/, '$1 år');
          if (off <= slack) rs.push({ code: 'age-fits', text: `åldern i vigselnotisen stämmer (${written})`, points: 12 });
          else if (off > 5 + slack) rs.push({ code: 'age-differs', text: `åldern i vigselnotisen stämmer inte (${written}, född ${yearText(birthOf(person))} i trädet)`, points: -20 });
        }
        const sum = rs.reduce((a, r) => a + r.points, 0);
        if (sum > bestSum) { best = rs; bestSum = sum; }
      }
      reasons = best || [];
      const parentSide = person.sex === 'M' ? 'father' : person.sex === 'K' ? 'mother' : '';

      if (role === 'child') {
        const oldest = OLDEST[parentSide] || 55;
        reasons.push(...ageReasons('vid barnets födelse', 15, oldest, oldest + 4, 8));
        if (died && cy && cy > died[1] + (parentSide === 'mother' ? 0 : 1)) reasons.push({ code: 'after-death', text: `barnet föddes ${cy}, efter personens död (${yearText(person.deathDate)})`, points: -50 });
      } else {
        const ds = weddingsOf(person, ctx).map((e) => dateEvidence(e.date, cand.date, { date: 'vigseldatum', year: 'vigselår' })).filter(Boolean).sort((a, b) => /** @type {any} */ (b).points - /** @type {any} */ (a).points);
        reasons.push(...(ds.length ? [/** @type {Reason} */ (ds[0])] : ageReasons('vid vigseln', 16, 70, Infinity, 4)));
        if (died && cy && cy > died[1]) reasons.push({ code: 'after-death', text: `vigseln ${cy} är efter personens död (${yearText(person.deathDate)})`, points: -50 });
      }
      // These records are found by the name, so a name and a reasonable age are what all the namesakes have, and one in a hundred
      // of them lived in the same parish. Elsewhere it takes more than that to be possible.
      if (places.length) reasons.push(here ? { code: 'parish', text: `församlingen finns bland familjens platser i trädet (${here})`, points: 12 } : { code: 'parish-differs', text: `annan församling än de platser trädet har för familjen (${cand.parish})`, points: -10 });
    }
    const score = Math.max(0, Math.min(100, Math.round(reasons.reduce((a, r) => a + r.points, 0)))), placed = places.length ? !!here : role !== 'child';
    const says = (/** @type {string} */ code) => reasons.some((r) => r.code === code), sibling = role === 'birth' && says('name-part') && !says('date-exact');
    return { score, level: score >= ARCHIVE_SCORE.strong && placed && !sibling ? 'strong' : score >= ARCHIVE_SCORE.weak ? 'maybe' : 'weak', reasons };
  }

  /** @typedef {{role:'birth'|'marriage'|'child', kind:'birth'|'marriage', label:string, names:{as:'father'|'mother'|'groom'|'bride', given:string, surname:string}[], places:string[], yearMin:number, yearMax:number, near:boolean}} ArchiveQuery */

  /**
   * What is worth looking for in the registers about a person: their own birth, their marriages and the children they had.
   * Each question says who to look up and as what (`names`, in the order to try them), where the tree has it that it took
   * place, and between which years. A surname that nobody knows is empty. Its `role` goes to candidateScore with the records
   * that turn up.
   *
   * `near`: may names that are spelt nearly the same be looked for as well, when these lead nowhere? That takes many files,
   * and for somebody who is not in the registers it mostly turns up somebody else. So only when the user asks for it
   * (`ctx.near`), or when the registers cover one of the places in those years (`ctx.covers`) and the record ought to be there.
   *
   * Nobody counted as living is looked for (`refused: 'living'`), nor anybody by the name of a living parent.
   * What the tree has too little for is listed in `skipped` with the reason.
   * @param {any} person
   * @param {{persons:Record<string,any>, places?:Record<string,any>, nowYear?:number, near?:boolean, covers?:(kind:'birth'|'marriage', place:string, yearMin:number, yearMax:number)=>boolean, kids?:Map<string,any[]>}} ctx
   * @returns {{queries:ArchiveQuery[], skipped:{role:string, label:string, reason:string}[], refused?:'living'|'unknown'}}
   */
  function archiveQueriesFor(person, ctx) {
    const persons = ctx.persons || {}, nowYear = ctx.nowYear || new Date().getFullYear(), covers = ctx.covers || (() => false);
    /** @type {any[]} */ const queries = [], skipped = [];
    if (!person || !person.id) return { queries, skipped, refused: 'unknown' };
    const kids = kidsIn(ctx), living = (/** @type {any} */ p) => p.living === true || isLiving(p, persons, nowYear, kids);
    if (living(person)) return { queries, skipped, refused: 'living' };

    /**
     * The names to look somebody up by, the likeliest first: the first given name with the surname from birth, then the other
     * surnames, since a soldier had one of his own, and then the name that they were called. For a woman the surnames after the
     * first are from marriages. When all she has is a husband's it is no use, unless it is a patronymic: that can be hers as well.
     * @param {string} as @param {any} p
     */
    const named = (as, p) => {
      const known = surnamesOf(p).slice(0, p.sex === 'K' ? 1 : undefined).flatMap((s) => surnamesIn(parseRegisterName(`${s},`)));
      const surnames = known.length && (isPatronymic(known[0]) || !hasHusbandsName(p, partnersIn(p, ctx), persons[p.fatherId])) ? known : [''], seen = new Set();
      return [givenTokens(p)[0] || '', ...givenWords(p.callName || '').slice(0, 1)].flatMap((given) => surnames.map((surname) => ({ as, given, surname })))
        .filter((n) => { const key = `${foldName(n.given)} ${foldName(n.surname)}`; return !seen.has(key) && seen.add(key); });
    };
    /** The names of two people, or of one, in the order to try them: the likeliest of each before the others. @param {any[][]} lists */
    const inTurn = (lists) => [...lists.flatMap((l) => l.slice(0, 1)), ...lists.flatMap((l) => l.slice(1))];
    const usable = (/** @type {any} */ p) => isName(givenTokens(p).join(' ')) && !living(p);
    /** The person, as the one of the two that fits their sex, or as both when it is unknown. */
    const self = (/** @type {string} */ man, /** @type {string} */ woman) => inTurn((person.sex === 'M' ? [man] : person.sex === 'K' ? [woman] : [man, woman]).map((as) => named(as, person)));
    const window = (/** @type {number} */ a, /** @type {number} */ b) => { const lo = Math.max(1500, Math.round(a)), hi = Math.min(nowYear, Math.round(b)); return lo <= hi && hi - lo <= 60 ? { yearMin: lo, yearMax: hi } : null; };
    const add = (/** @type {'birth'|'marriage'|'child'} */ role, /** @type {string} */ label, /** @type {any[]} */ names, /** @type {{yearMin:number, yearMax:number}} */ w) => {
      const kind = role === 'marriage' ? 'marriage' : 'birth', places = placesOf(person, role, ctx);
      queries.push({ role, kind, label, names, places, ...w, near: names.length > 0 && (!!ctx.near || places.some((place) => covers(kind, place, w.yearMin, w.yearMax))) });
    };
    const skip = (/** @type {string} */ role, /** @type {string} */ label, /** @type {string} */ reason) => skipped.push({ role, label, reason });

    /** Years either side of a date to search: 3 for "ca", else 1, even for a full date, since the tree's year can be one off
     *  and an exact year would lose the record without a word. One year either side also covers a date next to New Year,
     *  where the record may be written in the other year. */
    const radius = (/** @type {string|undefined} */ date) => (isApprox(date) ? 3 : 1);
    /** The years to search for a date. When it is missing, or leaves the year open ("före 1850"), they end at `lo` and `hi`, what the family allows; "före" and "efter" go 40 years when that says nothing. @param {string|undefined} date @param {number} lo @param {number} hi @returns {[number, number]|null} */
    const reach = (date, lo, hi) => {
      const span = yearsIn(date), [a, b] = span || [-Infinity, Infinity], r = radius(date); if (a === b) return [a - r, b + r];
      const within = (/** @type {number} */ min, /** @type {number} */ max) => {
        let from = Math.max(a - r, min), to = Math.min(b + r, max);
        if (span && from === -Infinity) from = to - 40;
        if (span && to === Infinity) to = from + 40;
        return isFinite(to - from) && from <= to ? /** @type {[number, number]} */ ([from, to]) : null;
      };
      return within(lo, hi) || within(-Infinity, Infinity);
    };
    const parents = [['father', persons[person.fatherId]], ['mother', persons[person.motherId]]].filter(([, p]) => p);
    const spans = (/** @type {any[]} */ people) => /** @type {[number, number][]} */ (people.map((p) => yearsIn(birthOf(p))).filter(Boolean));
    const parentSpans = spans(parents.map(([, p]) => p)), kidSpans = spans(kids.get(person.id) || []);
    const kidYears = /** @type {number[]} */ ((kids.get(person.id) || []).map((c) => yearOf(birthOf(c))).filter(Boolean));
    const birthDate = birthOf(person), lifetime = yearsIn(birthDate), died = (yearsIn(person.deathDate) || [0, Infinity])[1];

    /** Years the person can have been born in: their own date, as far as the parents and the children allow when it leaves that open. */
    const born = reach(birthDate, Math.max(...parentSpans.map(([a]) => a + 16), ...kidSpans.map(([a]) => a - 55)), Math.min(...parentSpans.map(([, b]) => b + 55), ...kidSpans.map(([, b]) => b - 16), died));
    const mid = born ? (born[0] + born[1]) / 2 : null;
    const noYears = 'trädet har inga årtal att utgå från';

    // Own birth. The register has the child's given names only, so it is found by the parents, or in the parish.
    {
      const label = 'Födelse', w = born && window(born[0], born[1]), names = inTurn(parents.filter(([, p]) => usable(p)).map(([as, p]) => named(as, p)));
      if (!w) skip('birth', label, noYears);
      else if (names.length || placesOf(person, 'birth', ctx).length) add('birth', label, names, w);
      else skip('birth', label, parents.some(([, p]) => living(p)) ? 'föräldern räknas som levande, så appen söker inte på namnet' : 'trädet har varken föräldrar eller födelseort');
    }

    // Marriages, by the person's own name (the birth surname for someone with a former name).
    {
      const label = 'Vigsel', names = self('groom', 'bride');
      const dated = weddingsOf(person, ctx);
      if (!usable(person)) skip('marriage', label, 'namn saknas');
      else if (dated.length) {
        // One question for each year with a wedding.
        const seen = new Set();
        for (const e of [...dated].sort((a, b) => /** @type {number} */ (dateKey(a.date)) - /** @type {number} */ (dateKey(b.date)))) {
          const y = yearOf(e.date), years = reach(e.date, mid ? mid + 16 : -Infinity, died), w = years && window(years[0], years[1]);
          if (w && !seen.has(y)) add('marriage', `Vigsel ${yearText(e.date)}`, names, w);
          seen.add(y);
        }
      } else {
        const first = kidYears.length ? Math.min(...kidYears) : null, fromBirth = mid ? [mid + 16, Math.min(mid + 55, died)] : null;
        let range = fromBirth;
        if (first) range = fromBirth && fromBirth[0] <= first + 1 ? [Math.max(fromBirth[0], first - 12), Math.min(fromBirth[1], first + 1)] : [first - 12, first + 1];
        const w = range && window(range[0], range[1]);
        if (lifetime && died - lifetime[0] < 16) skip('marriage', label, 'dog före 16 års ålder');
        else if (w) add('marriage', `Vigsel (årtal okänt, söker ${w.yearMin}–${w.yearMax})`, names, w);
        else skip('marriage', label, noYears);
      }
    }

    // Children: the person is searched as a parent. Mothers bear children to about 46, fathers to about 60. When the tree leaves
    // the parent's year open, the children it has say more: the others were born within thirty years of each of them.
    {
      const label = 'Barn', span = person.sex === 'K' ? 46 : 60, dead = died + (person.sex === 'K' ? 0 : 1);
      const byKids = born && kidYears.length > 0 && !(lifetime && lifetime[0] === lifetime[1]);
      const w = byKids ? window(Math.max(born[0] + 16, Math.max(...kidYears) - 30), Math.min(born[1] + span, Math.min(...kidYears) + 30, dead)) : mid && window(mid + 16, Math.min(mid + span, dead));
      if (!usable(person)) skip('child', label, 'namn saknas');
      else if (!w) skip('child', label, mid ? 'personen dog före barnafödande ålder' : noYears);
      else add('child', label, self('father', 'mother'), w);
    }
    return { queries, skipped };
  }

  /** A date in the registers as far as it is known: 1850-03-?? is 1850-03. @param {any} rec */
  const knownDate = (rec) => (String(rec.date || '').match(/^\d{4}(-(?!00)\d\d(-(?!00)\d\d)?)?/) || [''])[0];
  /** Somebody's name in one line. @param {any} x */
  const nameInFull = (x) => [x.given, x.surname].filter(isName).join(' ');
  /** The ways that somebody on a record is written. @param {any} rec @param {string} side @returns {ReturnType<typeof parseRegisterName>[]} */
  const spellingsOn = (rec, side) => [rec[side], (rec.normalised || {})[side]].filter(Boolean).map(parseRegisterName);
  /** Is a surname that somebody in the tree has one of these, as far as both are known? @param {any} q @param {string[]} theirs */
  const surnameAgrees = (q, theirs) => { const own = surnamesOf(q).flatMap((s) => surnamesIn(parseRegisterName(`${s},`))); return !own.length || !theirs.length || own.some((a) => theirs.some((b) => sameSurname(a, b))); };

  /** The parish of a record as a place: one in the tree, or a new one, which is made when somebody asks for its id. @param {any} rec @param {{places:Record<string,any>, newId:(prefix:string)=>string}} ctx */
  function recordPlace(rec, ctx) {
    const known = () => Object.values(ctx.places).find((x) => [x.name, x.parish].some((n) => n && parishesIn(n).length === 1 && parishWords(n).join(' ') === parishWords(rec.parish).join(' ')));
    let place = /** @type {any} */ (null), made = /** @type {any[]} */ ([]);
    return {
      id: () => { if (!place) { place = known(); if (!place) { place = { kind: 'place', id: ctx.newId('pl'), name: rec.parish, parish: rec.parish, ...(rec.county ? { county: rec.county } : {}) }; made = [place]; } } return place.id; },
      made: () => made,
    };
  }

  /**
   * The volume that a record is from as a source: one in the tree, or a new one. Null when the record has no reference. A
   * reference without a volume is not one that can be read: the church's archive is the source then.
   * @param {any} rec @param {string} type @param {{sources:Record<string,any>, newId:(prefix:string)=>string, now:string}} ctx
   */
  function recordSource(rec, type, ctx) {
    const text = rec.citation || '', bare = text.replace(/, (bildid: |sid ).*$/, ''), read = parseSwedishCitation(text); if (!text) return null;
    const cited = { from: 'ra', type, ...read, title: (read && read.title) || bare, detail: (read && read.detail) || text.slice(bare.length + 2) };
    const old = sourceOfCitation(cited, ctx.sources), source = old || { kind: 'source', id: ctx.newId('s'), title: cited.title, type, ...sourceDetails({ ...cited, parish: rec.parish || cited.parish }), createdAt: ctx.now };
    return { bildid: cited.bildid, source, isNew: !old, cite: (/** @type {string} */ about) => ({ id: ctx.newId('c'), sourceId: source.id, about, detail: cited.detail, record: rec.id, ...(cited.bildid ? { bildid: cited.bildid, url: cited.url } : {}) }) };
  }

  /**
   * The partners in the tree who can be the other person on a record: `fits` by the whole name, `known` by the given name
   * (the surname can be another), and `partly` by the surname and some of the given names.
   * @param {any} person @param {any} rec @param {string} side @param {{persons:Record<string,any>, kids?:Map<string,any[]>}} ctx
   */
  function partnersOn(person, rec, side, ctx) {
    const spelt = spellingsOn(rec, side), theirs = spelt.flatMap(surnamesIn), year = yearOf(rec.date);
    const alive = partnersIn(person, ctx).filter((p) => { const d = yearsIn(p.deathDate); return !d || !year || year <= d[1] + (side === 'father' ? 1 : 0); });
    const known = alive.filter((p) => ['same', 'variant'].includes(bestGiven(p, spelt)));
    return {
      known, fits: known.filter((p) => surnameAgrees(p, theirs) || hasHusbandsName(p, [person], ctx.persons[p.fatherId])),
      partly: alive.filter((p) => ['other', 'part'].includes(bestGiven(p, spelt)) && surnamesOf(p).length > 0 && theirs.length > 0 && surnameAgrees(p, theirs)),
      unnamed: alive.filter((p) => bestGiven(p, spelt) === 'unknown' && surnameAgrees(p, theirs)),
    };
  }

  /**
   * What adding a birth record to a person would change. Only what is missing is filled in; what the tree has already and
   * the record says otherwise is listed in `differs` and left alone.
   *
   * The record is one for candidateScore, with the parents' names in parts as well: `parents: {father: {given, surname}, mother: …}`.
   * `dateOf` says what the date is of ('' birth, 'd' baptism, '?' not said), `citation` is a text that parseSwedishCitation
   * reads, and `level` is what candidateScore said. Parents that are made are 'probable' for a strong hit, else 'unverified'.
   * @param {any} person @param {any} rec
   * @param {{persons:Record<string,any>, places:Record<string,any>, sources:Record<string,any>, newId:(prefix:string)=>string, now:string}} ctx
   * @returns {{adds:{what:string, text:string, alike?:any[]}[], differs:{what:string, have:string, got:string}[], docs:any[]}} docs: what to save, nothing when the tree has it all
   */
  function birthAddition(person, rec, ctx) {
    const p = JSON.parse(JSON.stringify(person)), adds = /** @type {any[]} */ ([]), differs = /** @type {any[]} */ ([]), docs = /** @type {any[]} */ ([]), made = /** @type {any[]} */ ([]);
    const full = nameInFull, year = yearOf(rec.date), place = recordPlace(rec, ctx);

    for (const [key, side, sex] of [['fatherId', 'father', 'M'], ['motherId', 'mother', 'K']]) {
      const got = rec.parents[side], name = full(got); if (!name) continue;
      const spelt = spellingsOn(rec, side), theirs = spelt.flatMap(surnamesIn), fits = (/** @type {any} */ q) => surnameAgrees(q, theirs);
      const have = ctx.persons[p[key]];
      if (have) { if (['none', 'other', 'part'].includes(bestGiven(have, spelt)) || !fits(have)) differs.push({ what: side, have: full(have) || '–', got: name }); continue; }
      const alike = Object.values(ctx.persons).filter((q) => {
        const born = yearsIn(birthOf(q)), died = yearsIn(q.deathDate);
        return q.id !== p.id && (!q.sex || q.sex === sex) && surnamesOf(q).length > 0 && ['same', 'variant'].includes(bestGiven(q, spelt)) && theirs.length > 0 && fits(q)
          && (!year || ((!born || (year - born[0] >= 14 && year - born[1] <= OLDEST[side] + 4)) && (!died || year <= died[1] + 1)));
      });
      const parent = { kind: 'person', id: ctx.newId('p'), given: isName(got.given) ? got.given : '', surname: isName(got.surname) ? got.surname : '', sex, certainty: rec.level === 'strong' ? 'probable' : 'unverified', events: [], citations: [], media: [], spouseIds: [], createdAt: ctx.now };
      p[key] = parent.id; made.push(parent); adds.push({ what: side, text: name, alike });
    }

    // A baptism is no date of birth: it becomes an event of its own.
    const date = knownDate(rec);
    if (date && rec.dateOf === 'd') {
      const dop = (p.events || []).find((/** @type {any} */ e) => e.type === 'Dop');
      if (!dop) { p.events = [...(p.events || []), { id: ctx.newId('e'), type: 'Dop', date, placeId: rec.parish ? place.id() : '', desc: '', withId: '' }]; adds.push({ what: 'baptism', text: date }); }
      else if (dop.date && dop.date !== date) differs.push({ what: 'baptism', have: dop.date, got: date });
    } else if (date && (!rec.dateOf || rec.dateOf === '?')) {
      if (!p.birthDate) { p.birthDate = date; adds.push({ what: rec.dateOf ? 'maybeBirth' : 'birth', text: date }); }
      else if (p.birthDate !== date) differs.push({ what: 'birth', have: p.birthDate, got: date });
    }
    const born = ctx.places[p.birthPlace];
    if (rec.parish && !born) { p.birthPlace = place.id(); adds.push({ what: 'birthPlace', text: rec.parish }); }
    else if (rec.parish && ![born.parish, born.name].some((n) => n && parishMatch(n, rec.parish))) differs.push({ what: 'birthPlace', have: born.name, got: rec.parish });

    const from = recordSource(rec, 'Födelse- och dopbok', ctx);
    if (from && !(p.citations || []).some((/** @type {any} */ c) => c.record === rec.id || (from.bildid && c.bildid === from.bildid && c.about === 'Födelse'))) {
      p.citations = [...(p.citations || []), from.cite('Födelse')];
      for (const m of made) m.citations.push(from.cite('Namn'));
      if (from.isNew) docs.push(from.source);
      adds.push({ what: from.isNew ? 'source' : 'oldSource', text: from.source.title });
    }
    if (!adds.length) return { adds, differs, docs: [] };
    return { adds, differs, docs: [...docs, ...place.made(), ...made, p] };
  }

  /**
   * The child of somebody that a birth record is about, when the tree has it already: the same name, and a year of birth that
   * does not speak against it. A dead child's name was often given to the next one, so another year is another child. Where
   * only some of the given names agree it takes the same day.
   * @param {any} person @param {any} rec @param {{persons:Record<string,any>, kids?:Map<string,any[]>}} ctx @returns {any|null}
   */
  function childInTree(person, rec, ctx) {
    const kids = kidsIn(ctx).get(person.id) || [], cited = kids.find((k) => (k.citations || []).some((/** @type {any} */ c) => c.record === rec.id)); if (cited) return cited;
    const spelt = [rec.child, (rec.normalised || {}).child].filter(Boolean).map(parseChildName), year = yearOf(rec.date);
    const fits = kids.map((k) => {
      const given = bestGiven(k, spelt), years = yearsIn(birthOf(k)), day = !!k.birthDate && k.birthDate === rec.date && /-\d\d-\d\d$/.test(rec.date);
      const alike = given === 'same' || given === 'variant', near = !years || !year || (year >= years[0] - (isApprox(birthOf(k)) ? 3 : 1) && year <= years[1] + (isApprox(birthOf(k)) ? 3 : 1));
      const other = /^[MK]{2}$/.test(`${k.sex}${rec.sex}`) && k.sex !== rec.sex;
      return { k, rank: other ? 0 : day && !['none', 'unknown'].includes(given) ? 3 : alike && near ? (years ? 2 : 1) : 0 };
    }).filter((x) => x.rank);
    return fits.sort((a, b) => b.rank - a.rank).map((x) => x.k)[0] || null;
  }

  /**
   * What adding a birth record to one of its parents would change. A child that the tree has already gets what it lacks, as in
   * birthAddition. Otherwise the child is made, with the surname that is given, since the register has none. The other parent is
   * the partner in the tree who has that name. When a partner has the given name but another surname it may be the same
   * person, so nobody is made: it is listed in `differs`.
   * @param {any} person @param {any} rec @param {Parameters<typeof birthAddition>[2] & {surname?:string}} ctx
   * @returns {ReturnType<typeof birthAddition> & {child:any, isNew:boolean, side:'father'|'mother'}}
   */
  function childAddition(person, rec, ctx) {
    const agrees = (/** @type {any} */ p, /** @type {string} */ side) => ['same', 'variant', 'other', 'part'].includes(bestGiven(p, spellingsOn(rec, side)));
    const side = person.sex === 'K' || (person.sex !== 'M' && !agrees(person, 'father') && agrees(person, 'mother')) ? 'mother' : 'father', other = side === 'father' ? 'mother' : 'father';
    const old = childInTree(person, rec, ctx), sure = rec.level === 'strong' ? 'probable' : 'unverified', full = nameInFull;
    const child = old ? JSON.parse(JSON.stringify(old)) : { kind: 'person', id: ctx.newId('p'), given: isName(rec.child) ? rec.child : '', surname: ctx.surname || '', sex: rec.sex || '', certainty: sure, events: [], citations: [], media: [], spouseIds: [], createdAt: ctx.now };
    if (!old) child[`${side}Id`] = person.id;

    const adds = /** @type {any[]} */ ([]), differs = /** @type {any[]} */ ([]); let parents = rec.parents;
    if (!old) {
      const spelt = [rec.child, (rec.normalised || {}).child].filter(Boolean).map(parseChildName), year = yearOf(rec.date), mine = kidsIn(ctx).get(person.id) || [];
      const alike = Object.values(ctx.persons).filter((q) => {
        const years = yearsIn(birthOf(q));
        return q.id !== person.id && !mine.includes(q) && !q[`${side}Id`] && !(q.sex && rec.sex && q.sex !== rec.sex) && ['same', 'variant'].includes(bestGiven(q, spelt)) && !!years && !!year && years[0] <= year + 1 && years[1] >= year - 1
          && surnamesOf(q).some((s) => patronymMatches(s, rec.parents.father.given) || [person, ctx.persons[child.fatherId]].filter(Boolean).flatMap(surnamesOf).some((x) => sameSurname(x, s)));
      });
      adds.push({ what: 'child', text: full(child), alike });
    }
    if (!ctx.persons[child[`${other}Id`]] && full(rec.parents[other])) {
      const { known, fits } = partnersOn(person, rec, other, ctx);
      if (fits.length === 1) { child[`${other}Id`] = fits[0].id; adds.push({ what: other, text: full(fits[0]), known: true }); }
      else if (known.length) { differs.push({ what: other, have: known.map(full).join(', '), got: full(rec.parents[other]) }); parents = { ...parents, [other]: { given: '', surname: '' } }; }
    }
    const r = birthAddition(child, { ...rec, parents }, ctx), more = r.adds.length > 0 || adds.length > 0;
    // What birthAddition gives back is a copy of the child with all of it in, or nothing when only the parent was missing.
    return { adds: [...adds, ...r.adds], differs: [...differs, ...r.differs], docs: r.docs.length ? r.docs : more ? [child] : [], child, isNew: !old, side };
  }

  /**
   * What adding a marriage record to the bride or the groom would change: the partner, the wedding and the source. The partner
   * in the tree is used when the name agrees. When it may be somebody in the tree but is not sure, nobody is made: it is listed
   * in `differs`. A wedding that the tree has already, with either of the two, gets what it lacks. Banns and a betrothal are no
   * wedding and become events of their own.
   *
   * The record is one for candidateScore, with the names in parts as well: `people: {groom: {given, surname}, bride: …}`.
   * `dateOf` is '' for the wedding, '?' not said, 'l' banns, 't' betrothal and 'o' something else.
   * @param {any} person @param {any} rec @param {Parameters<typeof birthAddition>[2]} ctx
   * @returns {ReturnType<typeof birthAddition>}
   */
  function marriageAddition(person, rec, ctx) {
    const agrees = (/** @type {string} */ side) => ['same', 'variant', 'other', 'part'].includes(bestGiven(person, spellingsOn(rec, side)));
    const side = person.sex === 'K' || (person.sex !== 'M' && !agrees('groom') && agrees('bride')) ? 'bride' : 'groom', other = side === 'groom' ? 'bride' : 'groom';
    const copy = (/** @type {any} */ x) => JSON.parse(JSON.stringify(x)), p = copy(person), got = rec.people[other], name = nameInFull(got), year = yearOf(rec.date), place = recordPlace(rec, ctx), from = recordSource(rec, 'Lysnings- och vigselbok', ctx);
    const adds = /** @type {any[]} */ ([]), differs = /** @type {any[]} */ ([]), changed = /** @type {Set<any>} */ (new Set());

    // Who the partner is: one in the tree, perhaps one in the tree (`unsure`), or somebody new.
    let partner = /** @type {any} */ (null), unsure = /** @type {any[]} */ ([]), made = false;
    if (name) {
      const { known, fits, partly, unnamed } = partnersOn(person, rec, other, ctx), sure = fits.length ? fits : known.length ? [] : partly;
      if (sure.length === 1) {
        partner = copy(sure[0]); if (!fits.length) differs.push({ what: 'partner', have: nameInFull(partner), got: name });
      } else if (sure.length || known.length || unnamed.length) {
        unsure = (sure.length ? sure : known.length ? known : unnamed).map(copy); differs.push({ what: 'partner', have: unsure.map((q) => nameInFull(q) || '–').join(', '), got: name });
      } else {
        const sex = other === 'groom' ? 'M' : 'K', spelt = spellingsOn(rec, other), theirs = spelt.flatMap(surnamesIn), mine = partnersIn(person, ctx), says = bornByAge((rec.ages || {})[other], year);
        const alike = Object.values(ctx.persons).filter((q) => {
          const born = yearsIn(birthOf(q)), died = yearsIn(q.deathDate);
          return q.id !== p.id && !mine.includes(q) && (!q.sex || q.sex === sex) && surnamesOf(q).length > 0 && theirs.length > 0 && ['same', 'variant'].includes(bestGiven(q, spelt)) && surnameAgrees(q, theirs)
            && (!year || ((!born || (says ? born[0] <= says[1] + 3 && born[1] >= says[0] - 3 : year - born[0] >= 14 && year - born[1] <= 80)) && (!died || year <= died[1])));
        });
        partner = { kind: 'person', id: ctx.newId('p'), given: isName(got.given) ? got.given : '', surname: isName(got.surname) ? got.surname : '', sex, birthDate: says ? (says[0] === says[1] ? String(says[0]) : `ca ${says[1]}`) : '', certainty: rec.level === 'strong' ? 'probable' : 'unverified', events: [], citations: [], media: [], spouseIds: [], createdAt: ctx.now };
        made = true; adds.push({ what: 'partner', text: name, alike }); if (partner.birthDate) adds.push({ what: 'partnerBorn', text: partner.birthDate });
      }
    }
    if (partner && !((p.spouseIds || []).includes(partner.id) && (partner.spouseIds || []).includes(p.id))) {
      for (const [a, b] of [[p, partner], [partner, p]]) { a.spouseIds = [...new Set([...(a.spouseIds || []), b.id])]; changed.add(a); }
      if (!made) adds.push({ what: 'partner', text: nameInFull(partner), known: true });
    }

    // The wedding. It can be saved with either of the two, and without saying who the other one is: then the year tells.
    const date = knownDate(rec), type = ['', '?'].includes(rec.dateOf || '') ? 'Vigsel' : 'Övrigt', desc = /** @type {Record<string,string>} */ ({ l: 'Lysning', t: 'Trolovning' })[rec.dateOf] || '';
    const pair = partner ? [partner] : unsure, gap = (/** @type {any} */ e) => { const y = yearsIn(e.date); return y && year ? Math.max(y[0] - year, year - y[1], 0) : 0; };
    const had = [p, ...pair].flatMap((who) => (who.events || []).filter((/** @type {any} */ e) => e.type === type && (type === 'Vigsel' || e.desc === desc)).map((/** @type {any} */ e) => ({ who, e, named: who === p ? pair.some((q) => q.id === e.withId) : e.withId === p.id })))
      .filter(({ e, named }) => (named ? partner || gap(e) <= 2 : !e.withId && gap(e) <= 2)).sort((a, b) => Number(b.named) - Number(a.named) || gap(a.e) - gap(b.e))[0];
    let who = had ? had.who : p, event = had ? had.e : null; const what = type === 'Vigsel' ? (rec.dateOf ? 'maybeWedding' : 'wedding') : desc === 'Lysning' ? 'banns' : 'betrothal';
    if (!event && date && (type === 'Vigsel' || desc)) {
      event = { id: ctx.newId('e'), type, date, placeId: rec.parish ? place.id() : '', desc, withId: partner ? partner.id : '' };
      p.events = [...(p.events || []), event]; changed.add(p); adds.push({ what, text: date }); if (rec.parish) adds.push({ what: 'weddingPlace', text: rec.parish });
    } else if (event) {
      const there = ctx.places[event.placeId];
      if (!event.date && date) { event.date = date; changed.add(who); adds.push({ what, text: date }); } else if (date && event.date !== date) differs.push({ what, have: event.date, got: date });
      if (!there && rec.parish) { event.placeId = place.id(); changed.add(who); adds.push({ what: 'weddingPlace', text: rec.parish }); }
      else if (there && rec.parish && ![there.parish, there.name].some((n) => n && parishMatch(n, rec.parish))) differs.push({ what: 'weddingPlace', have: there.name, got: rec.parish });
      if (!event.withId && partner) { event.withId = who === p ? partner.id : p.id; changed.add(who); }
    }

    const about = event ? `event:${event.id}` : '';
    if (from && ![p, ...pair].some((q) => (q.citations || []).some((/** @type {any} */ c) => c.record === rec.id || (about && from.bildid && c.bildid === from.bildid && c.about === about)))) {
      who.citations = [...(who.citations || []), from.cite(about)]; changed.add(who);
      if (made) partner.citations.push(from.cite('Namn'));
      adds.push({ what: from.isNew ? 'source' : 'oldSource', text: from.source.title });
    }
    if (!adds.length) return { adds, differs, docs: [] };
    return { adds, differs, docs: [...(from && from.isNew ? [from.source] : []), ...place.made(), ...changed] };
  }

  /* ---------------------------------------------------------------- "Leta": where an answer may be found */

  /** The questions in the order they are asked. The app starts with the first of these three that has no answer. */
  const LEAD_QUESTIONS = ['parents', 'birth', 'death', 'marriage', 'children'];

  /** Large towns: they are recognised in a place's text, together with the county and the landscape around them. */
  const TOWNS = /** @type {[RegExp, string, string, string][]} */ ([
    ['Stockholm', 'Stockholms', 'Uppland'], ['Göteborg', 'Göteborgs och Bohus', 'Västergötland'], ['Malmö', 'Malmöhus', 'Skåne'],
    ['Uppsala|Upsala', 'Uppsala', 'Uppland'], ['Norrköping', 'Östergötlands', 'Östergötland'], ['Linköping', 'Östergötlands', 'Östergötland'],
    ['Västerås', 'Västmanlands', 'Västmanland'], ['Örebro', 'Örebro', 'Närke'], ['Helsingborg|Hälsingborg', 'Malmöhus', 'Skåne'],
    ['Jönköping', 'Jönköpings', 'Småland'], ['Gävle|Gefle', 'Gävleborgs', 'Gästrikland'], ['Borås', 'Älvsborgs', 'Västergötland'],
    ['Karlstad', 'Värmlands', 'Värmland'], ['Karlskrona', 'Blekinge', 'Blekinge'], ['Eskilstuna', 'Södermanlands', 'Södermanland'],
    ['Halmstad', 'Hallands', 'Halland'], ['Sundsvall', 'Västernorrlands', 'Medelpad'], ['Umeå', 'Västerbottens', 'Västerbotten'], ['Luleå', 'Norrbottens', 'Norrbotten'],
  ].map(([names, county, landscape]) => [wholeWord(`(?:${names})s?`), names.split('|')[0], county, landscape]));
  const LANDSCAPES = ['Skåne', 'Blekinge', 'Halland', 'Småland', 'Öland', 'Gotland', 'Östergötland', 'Västergötland', 'Bohuslän', 'Dalsland', 'Närke', 'Södermanland', 'Sörmland', 'Västmanland', 'Uppland', 'Värmland', 'Dalarna',
    'Gästrikland', 'Hälsingland', 'Medelpad', 'Ångermanland', 'Härjedalen', 'Jämtland', 'Västerbotten', 'Norrbotten', 'Lappland'].map((n) => /** @type {[RegExp, string]} */ ([wholeWord(n), n === 'Sörmland' ? 'Södermanland' : n]));
  const COUNTIES = [...new Set(Object.values(COUNTY).filter((n) => / län$/.test(n))), 'Skåne län', 'Västra Götalands län', 'Dalarnas län'].map((n) => n.replace(/ län$/, ''))
    .map((n) => /** @type {[RegExp, string]} */ ([wholeWord(`${n} län`), n]));
  /** A word on its own: "Stockholm" but neither "Stockholmsby" nor "Stockholms-Näs". @param {string} word */
  function wholeWord(word) { return new RegExp(`(?<![\\p{L}-])${word}(?![\\p{L}-])`, 'iu'); }

  /**
   * The counties, landscapes and large towns named in a place's text, as "län:Uppsala", "landskap:Uppland" and "stad:Uppsala".
   * Nothing is looked up, so a parish on its own gives nothing, and a county does not say which town. A place abroad gives nothing.
   * @param {string|undefined|null} text @returns {Set<string>}
   */
  function placeAreas(text) {
    const found = /** @type {Set<string>} */ (new Set()); let t = String(text || '').normalize('NFC');
    if (/(?<!\p{L})(usa|u\.s\.a|amerika|kanada|canada|finland|norge|danmark|tyskland|england|minnesota|wisconsin|illinois)(?!\p{L})/iu.test(t)) return found;
    t = t.replace(/\(([A-ZÅÄÖ]{1,2})\)/g, (_, code) => ` ${COUNTY[/** @type {keyof typeof COUNTY} */ (code)] || ''} `);
    for (const [re, name] of COUNTIES) if (re.test(t)) { found.add(`län:${name}`); t = t.replace(re, ' '); } // "Örebro län" is not the town
    for (const [re, name, county, landscape] of TOWNS) if (re.test(t)) [`stad:${name}`, `län:${county}`, `landskap:${landscape}`].forEach((a) => found.add(a));
    for (const [re, name] of LANDSCAPES) if (re.test(t)) found.add(`landskap:${name}`);
    return found;
  }

  /** Does "Leta" stay silent about this person? A reader's copy says so itself (living), otherwise the app's own rule decides. @param {any} p @param {any} ctx */
  const leadLiving = (p, ctx) => !p || p.living === true || isLiving(p, ctx.persons || {}, ctx.nowYear || new Date().getFullYear(), ctx.kids);

  /**
   * The years somebody can have been born in, for choosing sources: their own date, their baptism, or a guess from the family.
   * @param {any} p @param {any} ctx @returns {{from:number, to:number, sure:boolean}|null} sure: good enough to search with
   */
  function leadBorn(p, ctx) {
    const text = String(p.birthDate || ''), y = yearOf(text);
    if (y) {
      if (/före/i.test(text)) return { from: y - 30, to: y, sure: false };
      if (/efter/i.test(text)) return { from: y, to: y + 30, sure: false };
      const pad = /\bca\b|cirka|omkring|\?/i.test(text) ? 5 : 0; return { from: y - pad, to: (latestYear(text) || y) + pad, sure: true };
    }
    // Somebody who has died gets no estimate from livingInfo, so it is asked about the family alone.
    const { year, estimated } = livingInfo({ id: p.id, events: (p.events || []).filter((/** @type {any} */ e) => e.type === 'Dop'), fatherId: p.fatherId, motherId: p.motherId, spouseIds: p.spouseIds }, ctx.persons || {}, ctx.nowYear, ctx.kids);
    return year ? { from: year - (estimated ? 15 : 0), to: year + (estimated ? 15 : 0), sure: !estimated } : null;
  }
  /** When the person died, from the death date or the events. @param {any} p */
  const leadDied = (p) => yearOf(p.deathDate) || Math.max(0, ...(p.events || []).filter((/** @type {any} */ e) => e.type === 'Död' || e.type === 'Begravning').map((/** @type {any} */ e) => yearOf(e.date) || 0)) || null;

  /** The years of a part of life, or null when nothing is known. @param {string} part @param {{from:number,to:number}|null} born @param {number|null} died @returns {[number, number]|null} */
  function leadYears(part, born, died) {
    if (!born) return died ? (part === 'death' ? [died, died] : [died - 100, died]) : null;
    if (part === 'death' && died) return [died, died];
    const [a, b] = { birth: [0, 0], childhood: [0, 20], adult: [16, 60], parent: [15, 60] }[part] || [0, 105];
    return [born.from + a, Math.min(born.to + b, died || Infinity)];
  }

  /** What a form field can be filled with (fill in the catalogue). @type {Record<string, (p:any, born:{from:number,to:number,sure:boolean}|null) => any>} */
  const LEAD_FILL = {
    given: (p) => (isName(givenTokens(p).join(' ')) ? givenTokens(p)[0] : ''),
    surname: (p) => surnamesOf(p)[0] || '',
    bornFrom: (p, born) => (born && born.sure ? born.from - 1 : ''), // a year off is common in the registers
    bornTo: (p, born) => (born && born.sure ? born.to + 1 : ''),
    sex: (p) => (p.sex === 'M' || p.sex === 'K' ? p.sex : ''),
  };

  /**
   * The address that opens a source for a person: its page, or its form with the person filled in. The only place where such
   * an address is made. It is '' for somebody who counts as living, whatever the source, so no caller can get one by mistake.
   * @param {any} source an entry of the catalogue @param {any} p
   * @param {{persons?:Record<string,any>, nowYear?:number, kids?:Map<string,any[]>}} [ctx] @returns {string}
   */
  function sourceLink(source, p, ctx = {}) {
    const c = { persons: ctx.persons || {}, nowYear: ctx.nowYear || new Date().getFullYear(), kids: ctx.kids };
    if (leadLiving(p, c) || !/^https:\/\//.test(source.url)) return '';
    if (!source.fill || !LEAD_FILL.given(p, null)) return source.url;
    const born = leadBorn(p, c), q = new URLSearchParams();
    for (const [field, what] of Object.entries(source.fill)) { const v = LEAD_FILL[/** @type {string} */ (what)](p, born); if (v !== '') q.set(field, String(v)); }
    return `${source.url}?${q}`;
  }

  /** The first question without an answer: parents, birth, death; then the partner, then more children. @param {any} p @param {any} ctx */
  function firstQuestion(p, ctx) {
    const known = (/** @type {string} */ id) => !!(id && ctx.persons[id]);
    if (!known(p.fatherId) || !known(p.motherId)) return 'parents';
    if (!p.birthDate || !p.birthPlace) return 'birth';
    if (!p.deathDate && !leadDied(p) && !leadLiving(p, ctx)) return 'death';
    return partnersIn(p, ctx).length ? 'children' : 'marriage';
  }

  /**
   * Where to look for the answer to a question about a person: the sources of the catalogue that cover the question, the years
   * and the place, best first. Free before paid; one already searched for this question goes after those that are not.
   * Rows have a kind, so that other kinds can join the same list.
   * @param {any} p @param {string} question one of LEAD_QUESTIONS; '' picks the first without an answer
   * @param {any[]} sources the catalogue
   * @param {{persons:Record<string,any>, places?:Record<string,any>, nowYear?:number, kids?:Map<string,any[]>, logs?:any[]}} ctx logs: the person's research log
   * @returns {{status:'living'|'noyear'|'ok', question:string, top:any[], more:any[], none:boolean}} none: no source covers the time (what is left is asking others)
   */
  function leadsFor(p, question, sources, ctx) {
    const c = { ...ctx, nowYear: ctx.nowYear || new Date().getFullYear(), kids: ctx.kids || kidsIndex(ctx.persons) };
    const q = LEAD_QUESTIONS.includes(question) ? question : firstQuestion(p, c);
    if (leadLiving(p, c)) return { status: p.living !== true && !livingInfo(p, c.persons, c.nowYear, c.kids).year ? 'noyear' : 'living', question: q, top: [], more: [], none: false };
    const born = leadBorn(p, c), died = leadDied(p), name = (/** @type {string} */ id) => (id && c.places && c.places[id] ? c.places[id].name : '');
    const all = [p.birthPlace, p.deathPlace, ...(p.events || []).map((/** @type {any} */ e) => e.placeId)].map(name);
    const early = q === 'parents' || q === 'birth', areas = new Set((early && name(p.birthPlace) ? [name(p.birthPlace)] : all).flatMap((t) => [...placeAreas(t)]));
    const covers = (/** @type {any} */ s) => {
      const span = leadYears(s.answers[q][0], born, died);
      return (!s.area || areas.has(`${s.area.type}:${s.area.name}`)) && (!s.sex || !p.sex || s.sex === p.sex) && (!span || (span[1] >= (s.from ?? -Infinity) && span[0] <= (s.to ?? Infinity)));
    };
    const searched = (/** @type {any} */ s) => (c.logs || []).filter((/** @type {any} */ l) => l.personId === p.id && l.lead === s.id && l.question === q && l.result !== 'todo')
      .sort((/** @type {any} */ a, /** @type {any} */ b) => String(b.date || '').localeCompare(String(a.date || '')) || String(b.at || '').localeCompare(String(a.at || '')))[0] || null;
    const order = (/** @type {any} */ r) => [r.source.paid ? 1 : 0, r.searched ? 1 : 0, r.source.last ? 1 : 0, r.source.answers[q][1] - (r.source.area ? 1 : 0), r.source.area ? 0 : 1];
    const rows = sources.filter((s) => s.answers[q] && covers(s)).map((source) => ({ kind: 'source', source, href: sourceLink(source, p, c), searched: searched(source) }))
      .sort((a, b) => { const x = order(a), y = order(b), i = x.findIndex((v, k) => v !== y[k]); return i < 0 ? 0 : x[i] - y[i]; });
    return { status: 'ok', question: q, top: rows.slice(0, 3), more: rows.slice(3), none: rows.every((r) => r.source.last) };
  }

  const api = { lev, parishMatch, sourceOfCitation, sourceDetails, birthAddition, childInTree, childAddition, marriageAddition, LEAD_QUESTIONS, LEAD_FILL, placeAreas, sourceLink, firstQuestion, leadsFor, ARCHIVE_SCORE, foldName, isPatronymic, patronymMatches, parseRegisterName, candidateScore, archiveQueriesFor, onThisDay, COLS, parseSwedishCitation, seriesType, COUNTY, parseGedcom, decodeGedcom, fromGedDate, sourceType, createHistory, yearOf, dateKey, MONTHS, fmtDate, whenText, gedDate, genitive, slugify, parseDelimited, nrm, dupScore, computeHidden, upMap, blood, bloodTerm, components, docHash, hashArchive, merge3, copyId, pickCopy, joinCopies, follows, joinLists, b64u, unb64u, newKey, encryptJSON, decryptJSON, writeSecret, sha256hex, keyTag, kidsIndex, isLiving, livingInfo, likelyDeceased, onlyYears, redactLiving, splitForReaders, joinPrivate, buildShareLink, parseShareLink, diffNews, addNews, pruneNews, CERTAINTY_SV, certaintyOf, mergedCertainty, certaintyFromText, certaintyFromNote, gedcomCertainty };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  // @ts-ignore — browser global
  root.KinCore = api;
})(typeof window !== 'undefined' ? window : globalThis);
