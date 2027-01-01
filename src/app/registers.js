/* Släktsagan · registers.js — Riksarkivet's registers, as small files at register.släktsagan.se: which files a question
   needs, fetching and reading them, and searching in them here in the browser. No name is ever sent: the host sees that a
   file was fetched, and there are many people in each. How the files are made and laid out is described in
   https://github.com/godvig/family-saga-register-files.

   Nothing here touches the page. planSearch alone decides what may be fetched, and gives nothing for somebody who counts as
   living. What is worth looking for and how well a record fits is decided in core.js (archiveQueriesFor, candidateScore).
   A search has a role, as there: 'birth' is somebody's own birth, 'child' the births of their children. Only the register of
   births so far; openFile, rowsIn and coverage take any register. */
import { FORMAT, WAYS, fileOf, periodOf, personKey, yearIn } from './names.js?v=82';

const HOST = 'https://register.xn--slktsagan-w2a.se/';
/** What the app fetches by itself for one question about one person, in kB. The rest takes a press on a button. */
const AUTO_KB = 200;

/* ------------------------------------------------------------------ reading: no network, no page */

/** The register file, or an error when it is of another format than this code reads. @param {any} json */
function readInfo(json) {
  const need = ['date', 'kind', 'parish', 'child', 'sex', 'fatherGiven', 'fatherSurname', 'motherGiven', 'motherSurname', 'id', 'volume', 'page', 'image'];
  if (!json || json.format !== FORMAT || !need.every((c) => json.columns.births.includes(c))) throw new Error('unreadable');
  const parishes = json.parishes.map(([name, code, county, births, marriages, deaths]) => ({ name, code, county: json.counties[county] || '', years: { births, marriages, deaths } }));
  return { columns: json.columns, parishes, volumes: json.volumes, sizes: json.sizes };
}

/** The records in a file, each as {column: cell}. From a file by name only those under the key; from any file only the years asked for. @param {string} text @param {string[]} columns @param {{key?:string, from:number, to:number}} want */
function rowsIn(text, columns, { key, from, to }) {
  const out = []; let mine = key === undefined;
  for (const line of text.split('\n')) {
    if (!line.includes('\t')) { if (key !== undefined) mine = line === `#${key}`; continue; }
    const year = mine ? yearIn(line) : 0; if (!year || year < from || year > to) continue;
    const cells = line.split('\t'); out.push(Object.fromEntries(columns.map((c, i) => [c, cells[i] || ''])));
  }
  return out;
}

/** A birth as candidateScore and birthAddition take it. @param {Record<string,string>} r @param {any} info */
function birthRecord(r, info) {
  const parish = info.parishes[parseInt(r.parish, 36)] || { name: '', county: '' }, [ref, volume, start] = info.volumes.births[parseInt(r.volume, 36)] || ['', '', ''];
  const name = (surname, given) => (surname || given ? `${surname}, ${given}` : '');
  const mod = (who) => (r[`${who}GivenMod`] || r[`${who}SurnameMod`] ? name(r[`${who}SurnameMod`] || r[`${who}Surname`], r[`${who}GivenMod`] || r[`${who}Given`]) : '');
  const image = start && r.image ? `${start}_${r.image.padStart(5, '0')}` : '';
  return {
    kind: 'birth', id: `births/${r.id}`, date: r.date, dateOf: r.kind, parish: parish.name, county: parish.county, child: r.child, sex: /^[MK]/i.test(r.sex) ? r.sex[0].toUpperCase() : '',
    father: name(r.fatherSurname, r.fatherGiven), mother: name(r.motherSurname, r.motherGiven), normalised: { child: r.childMod, father: mod('father'), mother: mod('mother') },
    parents: { father: { given: r.fatherGiven, surname: r.fatherSurname }, mother: { given: r.motherGiven, surname: r.motherSurname } },
    // As Riksarkivet writes a reference, so that it is read like one that somebody pastes in.
    citation: ref ? `${parish.name} kyrkoarkiv, Födelse- och dopböcker, ${ref.split('/').slice(0, 3).join('/')}${volume || ref.split('/')[3] ? `/${volume || ref.split('/').slice(3).join('/')}` : ''}${image ? `, bildid: ${image}` : ''}${/^\d/.test(r.page) ? `, sid ${r.page}` : ''}` : '',
    url: image ? `https://sok.riksarkivet.se/bildvisning/${image}` : '',
  };
}

/**
 * The parishes of a register that a place in the tree can be, and those of them that it covers in some of the years.
 * @param {any} info @param {'births'|'marriages'|'deaths'} register @param {string[]} places @param {number} from @param {number} to
 */
function coverage(info, register, places, from, to) {
  const known = info.parishes.filter((x) => x.years[register].length && places.some((p) => KinCore.parishMatch(p, x.name)));
  return { known, covered: known.filter((x) => x.years[register].some(([a, b]) => a <= to && b >= from)) };
}

/**
 * What to fetch for a search. The only place where that is decided. Files come in steps, to be taken one at a time. For
 * somebody's own birth it is first the parish and the years, then the father's name, then the mother's, until the record is
 * found. A living parent's name is never among them. For the children it is the person's own name as a parent, which has them
 * all in one file, wherever they were born; the partner's name is not looked up.
 *
 * `status` is 'living' (nothing may be fetched), 'little' (the tree has too little to go by; `reason` says what),
 * 'unread' (the register file has to be read first: that is worth it), 'outside' (the registers do not have the place in
 * those years), 'anywhere' (the tree has no parish, so only the names can be tried) or 'covered'.
 * @param {any} p @param {any} ctx as for archiveQueriesFor @param {any} info from readInfo, or null before it is fetched @param {'birth'|'child'} [role]
 * @returns {{status:string, reason?:string, from?:number, to?:number, place?:string, places?:string[], known?:any[], steps:{path:string, kB:number, key?:string}[][]}}
 */
function planSearch(p, ctx, info, role = 'birth') {
  const { queries, skipped, refused } = KinCore.archiveQueriesFor(p, ctx); if (refused) return { status: 'living', steps: [] };
  const q = queries.find((x) => x.role === role);
  if (!q) return { status: 'little', reason: (skipped.find((x) => x.role === role) || {}).reason || '', steps: [] };
  const names = q.names.filter((n) => n.given && n.surname), base = { from: q.yearMin, to: q.yearMax, place: q.places[0] || '', places: q.places };
  if (!names.length && (role === 'child' || !q.places.length)) return { status: 'little', reason: '', steps: [] };
  if (!info) return { ...base, status: 'unread', steps: [] };
  const { known, covered } = coverage(info, 'births', q.places, q.yearMin, q.yearMax);
  if (q.places.length && !covered.length) return { ...base, status: 'outside', known, steps: [] };

  const steps = [], parish = new Map();
  if (role === 'birth') for (const { code } of covered) for (let y = periodOf(q.yearMin); code && y <= q.yearMax; y += 25) {
    const kB = (info.sizes.parish.births[code] || {})[y]; if (kB) parish.set(`parish/births/${code}-${y}.gz`, kB);
  }
  if (parish.size) steps.push([...parish].map(([path, kB]) => ({ path, kB })));
  for (const n of names) {
    const way = `births-${n.as}`, key = personKey(n.given, n.surname), at = fileOf(key, WAYS[way]), kB = info.sizes.name[way][at];
    if (kB && !steps.some((s) => s[0].key === key && s[0].path.includes(way))) steps.push([{ path: `name/${way}/${at}.gz`, kB, key }]);
  }
  return { ...base, status: q.places.length ? 'covered' : 'anywhere', steps };
}

/**
 * The records that may be this person's birth, or their children's, best first. Weak ones are left out. A child that the tree
 * has already is `inTree`, and comes after those that it lacks. @param {any} p @param {any[]} records @param {any} ctx @param {'birth'|'child'} [role]
 */
function hitsFor(p, records, ctx, role = 'birth') {
  const once = [...new Map(records.map((r) => [r.id, r])).values()], c = { ...ctx, role };
  if (role === 'child') {
    return once.map((r) => ({ ...r, ...KinCore.candidateScore(p, r, c), inTree: KinCore.childInTree(p, r, c) })).filter((h) => h.level !== 'weak')
      .sort((a, b) => !!a.inTree - !!b.inTree || (b.level === 'strong') - (a.level === 'strong') || a.date.localeCompare(b.date));
  }
  return once.map((r) => ({ ...r, ...KinCore.candidateScore(p, r, c) })).filter((h) => h.level !== 'weak')
    .sort((a, b) => (b.level === 'strong') - (a.level === 'strong') || b.score - a.score);
}

/* ------------------------------------------------------------------ fetching */

const unpack = async (/** @type {ArrayBuffer} */ data) => new Response(new Blob([data]).stream().pipeThrough(new DecompressionStream('gzip'))).text();

/**
 * Fetches files and keeps them, packed, for as long as the page is open. Asks nobody but `host`, and tells it nothing about
 * the page. @param {{fetch?:typeof fetch, host?:string}} [opts]
 */
function makeClient({ fetch: ask = (...a) => fetch(...a), host = HOST } = {}) {
  /** @type {Map<string, Promise<ArrayBuffer>>} */ const files = new Map();
  let folder = '', opening = null;
  const get = async (path, fresh) => {
    const res = await ask(host + path, { credentials: 'omit', referrerPolicy: 'no-referrer', ...(fresh ? { cache: 'no-cache' } : {}) });
    if (!res.ok) throw new Error(`${path}: ${res.status}`);
    return res;
  };
  const file = (path) => {
    const at = `${folder}/${path}`; let data = files.get(at);
    if (!data) { data = get(`${FORMAT}/${at}`).then((r) => r.arrayBuffer()); files.set(at, data); data.catch(() => files.delete(at)); }
    return data;
  };
  const client = {
    /** What the register file says, once it has been read. */ info: null,
    has: (path) => files.has(`${folder}/${path}`),
    /** Reads current.json and the register file, the first time or again after forget(). */
    open() {
      if (!opening) {
        opening = (async () => {
          const now = await (await get(`${FORMAT}/current.json`, true)).json();
          if (now.format !== FORMAT || !/^[\w-]+$/.test(now.folder)) throw new Error('unreadable');
          if (now.folder !== folder) {
            const data = await (await get(`${FORMAT}/${now.folder}/register.json.gz`)).arrayBuffer();
            client.info = readInfo(JSON.parse(await unpack(data))); folder = now.folder; files.clear();
          }
          return client.info;
        })();
        opening.catch(() => { opening = null; });
      }
      return opening;
    },
    /** Ask current.json again next time: the files may have moved to another folder. */
    forget() { opening = null; },
    openFile: async (path) => unpack(await file(path)),
  };
  return client;
}

/* ------------------------------------------------------------------ searching */

/**
 * Searches for people's births, or their children's, and remembers how far each search has come.
 * @param {ReturnType<typeof makeClient>} client @param {() => number} [clock] @param {'birth'|'child'} [role]
 */
function makeSearch(client, clock = Date.now, role = 'birth') {
  /** @type {Map<string, {records:any[], done:Set<string>, spent:number}>} */ const kept = new Map();
  const busy = new Set(), failed = new Map(); let trouble = -Infinity, seen = null;
  const idOf = (step) => step.map((f) => f.path + (f.key || '')).join();
  const cost = (step) => step.reduce((n, f) => n + (client.has(f.path) ? 0 : f.kB), 0);
  /** One search for each person and all that decides what to look for: with another year of birth it is another search. */
  const entry = (p, plan) => { const key = JSON.stringify([p.id, plan.from, plan.to, plan.steps.map(idOf)]); let e = kept.get(key); if (!e) kept.set(key, e = { records: [], done: new Set(), spent: 0 }); return e; };

  /**
   * How it stands, without fetching anything: the plan, the hits so far, the steps that remain (for a birth
   * none once a record fits well) and what they weigh. `auto`: may the app go on by itself?
   * @param {any} p @param {any} ctx @param {(id:string)=>boolean} [hidden] records that somebody has said are not this person
   */
  function look(p, ctx, hidden = () => false) {
    const plan = planSearch(p, ctx, client.info, role), e = entry(p, plan), hits = hitsFor(p, e.records.filter((r) => !hidden(r.id)), ctx, role);
    const rest = role === 'birth' && hits.some((h) => h.level === 'strong') ? [] : plan.steps.filter((s) => !e.done.has(idOf(s))), why = failed.get(p.id) || '';
    const worth = plan.status === 'unread' ? !!plan.place : plan.status === 'covered' && rest.some((s) => e.spent + cost(s) <= AUTO_KB);
    return { ...plan, hits, rest, left: rest.reduce((n, s) => n + cost(s), 0), searched: e.done.size > 0, busy: busy.has(p.id), failed: why, auto: worth && !why && !busy.has(p.id) && clock() - trouble > 60_000 };
  }

  /**
   * Searches on, one step at a time, until a birth is found or nothing remains that is within `limit` kB. When a file cannot be
   * fetched, current.json is read again and it is tried once more. By itself (not `asked`) it only goes on where the registers
   * cover the place. @param {() => {p:any, ctx:any, hidden?:(id:string)=>boolean}} about whom; asked again before each step, as
   * the tree may have changed @param {{asked?:boolean, limit?:number}} [opts]
   */
  async function run(about, { asked = false, limit = AUTO_KB } = {}) {
    const id = about().p.id; if (busy.has(id)) return;
    busy.add(id); failed.delete(id);
    const mayFetch = () => { const { p, ctx } = about(); return !['living', 'little'].includes(planSearch(p, ctx, client.info, role).status); };
    try {
      for (let again = false; mayFetch();) {
        try {
          const info = await client.open(); if (info !== seen) { kept.clear(); seen = info; }
          if (!mayFetch()) return;
          const { p, ctx, hidden } = about(), now = look(p, ctx, hidden), e = entry(p, now), step = now.rest.find((s) => e.spent + cost(s) <= limit);
          if (!step || (!asked && now.status !== 'covered')) return;
          const kB = cost(step), texts = await Promise.all(step.map((f) => client.openFile(f.path)));
          texts.forEach((text, i) => e.records.push(...rowsIn(text, info.columns.births, { key: step[i].key, from: now.from, to: now.to }).map((r) => birthRecord(r, info))));
          e.done.add(idOf(step)); e.spent += kB;
        } catch (err) {
          client.forget();
          const unreadable = err instanceof Error && err.message === 'unreadable';
          if (!unreadable && !again) { again = true; continue; }
          trouble = clock(); failed.set(id, unreadable ? 'unreadable' : 'unreachable'); return;
        }
      }
    } finally { busy.delete(id); }
  }
  return { look, run };
}

export { AUTO_KB, HOST, readInfo, rowsIn, birthRecord, coverage, planSearch, hitsFor, makeClient, makeSearch };
