/* Has Riksarkivet changed its registers of births, marriages and deaths? Compares the three files and the number of
   records in its search API with the ones that our own files are made from, which source.json in the repository
   family-saga-register-files describes. Prints what differs, as the text of an issue, or nothing. Asks for no record
   and no name. .github/workflows/registers.yml runs it once a month.
   Usage: node scripts/check-registers.mjs */
import { fileURLToPath } from 'node:url';

const HOME = 'https://github.com/godvig/family-saga-register-files';
const KNOWN = 'https://raw.githubusercontent.com/godvig/family-saga-register-files/main/source.json';
const API = 'https://data.riksarkivet.se/api/records';
const TYPES = { births: 'BirthRecord', marriages: 'MarriageRecord', deaths: 'DeathRecord' };

/** @typedef {{status:number, bytes:number, etag:string, lastModified:string, records:number}} Seen */

/** An answer that can be used, or an error after a few tries: a server that is out of order must not look like no change. */
async function ask(what, url, method, { pause, tries = 4 }) {
  for (let i = 1; ; i++) {
    const answer = await fetch(url, { method, headers: { Accept: '*/*' }, signal: AbortSignal.timeout(60_000) }).catch((e) => ({ ok: false, status: 0, error: e }));
    if (answer.ok || answer.status === 404) return answer;
    if (i === tries) throw new Error(`${what}: no answer to use, ${answer.status || answer.error?.message}`);
    await new Promise((ok) => { setTimeout(ok, pause * 10 * i); });
  }
}

/** @param {{registers:Record<string, {url:string}>}} known @returns {Promise<Record<string, Seen>>} */
export async function look(known, { api = API, pause = 2000 } = {}) {
  const out = {};
  for (const [name, type] of Object.entries(TYPES)) {
    const file = await ask(name, known.registers[name].url, 'HEAD', { pause }), h = file.headers;
    const count = await ask(`${name} in the search API`, `${api}?text=*&facet=ObjectType:Register;Type:${type}&limit=1`, 'GET', { pause });
    const records = count.ok ? (await count.json()).totalHits : undefined;
    if (typeof records !== 'number') throw new Error(`${name}: the search API gave no number of records`);
    out[name] = { status: file.status, bytes: Number(h.get('content-length')), etag: h.get('etag') || '', lastModified: h.get('last-modified') || '', records };
    await new Promise((ok) => { setTimeout(ok, pause); });
  }
  return out;
}

/** @param {{registers:Record<string, {bytes:number, etag:string}>, api:Record<string, number>}} known @param {Record<string, Seen>} now @returns {string[]} */
export function differences(known, now) {
  return Object.entries(now).flatMap(([name, n]) => {
    const was = known.registers[name], out = [];
    if (n.status !== 200) out.push(`${name}: the file is gone from its address (${n.status})`);
    else if (n.etag !== was.etag || n.bytes !== was.bytes) out.push(`${name}: another file, changed ${n.lastModified}, ${n.bytes} bytes (the known one has ${was.bytes})`);
    if (n.records !== known.api[name]) out.push(`${name}: ${n.records} records in the search API, there were ${known.api[name]}`);
    return out;
  });
}

/** The text of the issue. @param {string[]} changes */
export const report = (changes) => `Riksarkivet's registers are not the ones that the app's register files are made from:

${changes.map((c) => `- ${c}\n`).join('')}
The app goes on working with the files it has. How to take in a new version is in [the README of family-saga-register-files](${HOME}#working-with-it).
If only the number of records in the search API has changed, there is nothing new to fetch yet: write the new number under \`api\` in \`source.json\` there.
`;

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const known = await (await ask('source.json', KNOWN, 'GET', { pause: 2000 })).json(), changes = differences(known, await look(known));
  if (changes.length) console.log(report(changes)); else console.error('Nothing has changed.');
}
