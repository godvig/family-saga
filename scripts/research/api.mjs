/* Asks Riksarkivet's search API for probe-api.mjs and accuracy.mjs, within the limits set for this study: 40 calls in
   all, however many times the scripts are run, and at least a second between them. Every answer is saved in
   private/registers/api/ and read from there the next time, so running a script again costs no calls. */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { DATA } from './registers.mjs';

export const MAX_CALLS = 40;
const PAUSE = 1500, DIR = join(DATA, 'api'), LOG = join(DIR, 'calls.json');
const BASE = 'https://data.riksarkivet.se/api/records';

/** Calls made so far: label, time, status, milliseconds and bytes. Never what was asked for. */
export const calls = () => (existsSync(LOG) ? JSON.parse(readFileSync(LOG, 'utf8')) : []);

/**
 * One call, or its saved answer. @param {string} label names the call and its file
 * @param {Record<string,string|number>|string} query parameters for /api/records, or a whole address at data.riksarkivet.se
 * @returns {Promise<{status:number, headers:Record<string,string>, body:any}>}
 */
export async function ask(label, query, headers = {}) {
  mkdirSync(DIR, { recursive: true });
  const file = join(DIR, `${label}.json`);
  if (existsSync(file)) return JSON.parse(readFileSync(file, 'utf8'));
  const log = calls();
  if (log.length >= MAX_CALLS) throw new Error(`the budget of ${MAX_CALLS} calls is spent`);
  const url = new URL(typeof query === 'string' ? query : `${BASE}?${Object.entries(query).map(([k, v]) => `${k}=${encodeURIComponent(String(v))}`).join('&')}`);
  if (url.hostname !== 'data.riksarkivet.se') throw new Error('only data.riksarkivet.se');
  const last = log.length ? log[log.length - 1].at + log[log.length - 1].ms : 0;
  await new Promise((r) => { setTimeout(r, Math.max(0, last + PAUSE - Date.now())); });
  const entry = { label, at: Date.now(), status: 0, ms: 0, bytes: 0 };
  try {
    // Redirects are not followed: they lead to sok.riksarkivet.se, which this study leaves alone.
    const res = await fetch(url, { headers: { Accept: 'application/json', 'User-Agent': 'register-prestudy/1.0', ...headers }, redirect: 'manual', signal: AbortSignal.timeout(30_000) });
    const text = await res.text();
    Object.assign(entry, { status: res.status, bytes: text.length });
    let body = text; try { body = JSON.parse(text); } catch { /* kept as text */ }
    const answer = { status: res.status, headers: Object.fromEntries(res.headers), body };
    writeFileSync(file, JSON.stringify(answer));
    return answer;
  } finally { entry.ms = Date.now() - entry.at; writeFileSync(LOG, JSON.stringify([...log, entry], null, 1)); }
}
