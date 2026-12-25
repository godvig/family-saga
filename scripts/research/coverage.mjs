#!/usr/bin/env node
/* How much of Sweden the registers cover: their records per decade beside all births, deaths and marriages in the
   country, from Statistics Sweden's open table of the population since 1749. One call to api.scb.se, which says nothing
   but which table is wanted. Stillborn children and events recorded twice are in the files but not in the statistics,
   so the shares are a little high.
   Usage: node scripts/research/coverage.mjs        (after measure-files.mjs) */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { DATA, saveResult } from './registers.mjs';

const TABLE = 'https://api.scb.se/OV0104/v1/doris/sv/ssd/BE/BE0101/BE0101G/BefUtvKon1749';
const COLUMNS = { births: '0000001H', deaths: '0000001F', marriages: '000000LW' };
const item = (code, values) => ({ code, selection: { filter: 'item', values } });
const res = await fetch(TABLE, { method: 'POST', headers: { 'Content-Type': 'application/json', 'User-Agent': 'register-prestudy/1.0' }, body: JSON.stringify({ query: [item('Kon', ['1+2']), item('ContentsCode', Object.values(COLUMNS))], response: { format: 'json' } }) });
if (!res.ok) throw new Error(`api.scb.se answered ${res.status}`);
const years = (await res.json()).data.map((r) => ({ year: Number(r.key.at(-1)), values: r.values.map(Number) })), result = {};
Object.keys(COLUMNS).forEach((reg, i) => {
  const inFiles = JSON.parse(readFileSync(join(DATA, 'results', `files-${reg}.json`), 'utf8')).decades, all = {};
  for (const { year, values } of years) { const d = year - (year % 10); if (d >= 1750 && d < 1960) all[d] = (all[d] || 0) + (values[i] || 0); }
  const share = (from, to) => { const d = Object.keys(all).map(Number).filter((x) => x >= from && x <= to), sum = (o) => d.reduce((a, x) => a + (o[x] || 0), 0); return 100 * sum(inFiles) / sum(all); };
  result[reg] = { decades: Object.fromEntries(Object.keys(all).map((d) => [d, share(Number(d), Number(d))])), to1899: share(1750, 1890) };
  console.log(`${reg}: ${result[reg].to1899.toFixed(1)} % of all in Sweden 1750–1899; per decade ${Object.entries(result[reg].decades).map(([d, s]) => `${d}s ${s.toFixed(1)}`).join(', ')}`);
});
saveResult('coverage', result);
