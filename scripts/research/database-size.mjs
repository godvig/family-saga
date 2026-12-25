#!/usr/bin/env node
/* How large the registers become as a database, with the indexes the five searches in split-files.mjs need: in
   PostgreSQL (what Supabase runs) and in SQLite (what Cloudflare D1 runs). The rows are the ones the static files have.
   PostgreSQL runs in a container that this script starts and removes; it needs podman or docker (CONTAINER=docker), and
   the image is fetched the first time. Without either, only SQLite is measured. Nothing leaves the computer.
   Usage: node --max-old-space-size=3000 scripts/research/database-size.mjs */
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { mkdirSync, rmSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { DATA, SIDES, SLIM, bornFrom, columns, loadCore, nameKeys, records, rowKeys, saveResult, volumeTable, yearIn } from './registers.mjs';

const TOOL = process.env.CONTAINER || 'podman', IMAGE = 'docker.io/library/postgres:17-alpine', NAME = 'register-prestudy-pg';
const { foldName } = loadCore(), keys = nameKeys(foldName), MB = (/** @type {number} */ n) => `${(n / 1e6).toFixed(0)} MB`;

/** Columns of a table: the slim row, with id, parish, volume and image as numbers, the year, and the keys to look up by. */
const NUMBERS = { id: 'integer', parish: 'integer', volume: 'smallint', image: 'integer', year: 'smallint', born: 'smallint' };
const table = (reg) => ['year', ...(reg === 'deaths' ? ['born'] : []), ...Object.keys(SIDES[reg]).flatMap((s) => [`${s}_key`, `${s}_key2`]), ...SLIM[reg].match, ...SLIM[reg].spell, ...SLIM[reg].cite];
function* rows(reg) {
  const vol = volumeTable(), col = columns(reg);
  for (const g of records(reg)) {
    const r = SLIM[reg].row(g, vol, foldName), y = yearIn(r[0]), k = Object.values(SIDES[reg]).flatMap((names) => { const [a, b] = rowKeys(keys, r, col, names); return [a || '', b || '']; });
    r[col.volume] = String(parseInt(r[col.volume], 36)); if (!/^\d+$/.test(r[col.parish])) r[col.parish] = '';
    yield [y || '', ...(reg === 'deaths' ? [bornFrom(r[0], r[col.age]) || ''] : []), ...k, ...r].map(String);
  }
}
const type = (/** @type {string} */ c) => NUMBERS[c] || 'text';
const create = (reg) => `CREATE TABLE ${reg} (${table(reg).map((c) => `"${c}" ${type(c)}`).join(', ')})`;
/** One index per way in: each person's key with the year, the normalised key where there is one, and parish with year. */
const indexes = (reg) => [`CREATE UNIQUE INDEX ${reg}_id ON ${reg} (id)`, `CREATE INDEX ${reg}_parish ON ${reg} (parish, year)`,
  ...Object.keys(SIDES[reg]).flatMap((s) => { const y = reg === 'deaths' && s === 'own' ? 'born' : 'year'; return [`CREATE INDEX ${reg}_${s} ON ${reg} (${s}_key, ${y}) WHERE ${s}_key IS NOT NULL`, `CREATE INDEX ${reg}_${s}2 ON ${reg} (${s}_key2, ${y}) WHERE ${s}_key2 IS NOT NULL`]; })];
/** For misspelt names in PostgreSQL: trigrams of each person's names. */
const FUZZY = { births: ['"fatherGiven" || \' \' || "fatherSurname"', '"motherGiven" || \' \' || "motherSurname"'], marriages: ['"groomGiven" || \' \' || "groomSurname"', '"brideGiven" || \' \' || "brideSurname"'], deaths: ['given || \' \' || surname'] };

const result = { sqlite: {}, postgres: null, rowsWritten: 0 };

/* SQLite */
{
  const dir = join(DATA, 'sqlite'), file = join(dir, 'registers.sqlite'); rmSync(dir, { recursive: true, force: true }); mkdirSync(dir, { recursive: true });
  const db = new DatabaseSync(file); db.exec('PRAGMA journal_mode=OFF; PRAGMA synchronous=OFF; PRAGMA cache_size=-200000');
  for (const reg of Object.keys(SLIM)) {
    db.exec(create(reg)); const ins = db.prepare(`INSERT INTO ${reg} VALUES (${table(reg).map(() => '?').join(',')})`), num = table(reg).map((c) => c in NUMBERS); let n = 0;
    db.exec('BEGIN'); for (const r of rows(reg)) { ins.run(...r.map((v, i) => (v === '' ? null : num[i] ? Number(v) : v))); n++; } db.exec('COMMIT');
    result.sqlite[reg] = { rows: n, table: statSync(file).size - Object.values(result.sqlite).reduce((a, x) => a + x.table + x.indexes, 0) };
    for (const sql of indexes(reg)) db.exec(sql);
    result.sqlite[reg].indexes = statSync(file).size - Object.entries(result.sqlite).reduce((a, [k, x]) => a + x.table + (k === reg ? 0 : x.indexes), 0);
    result.rowsWritten += n; for (const sql of indexes(reg)) { const m = sql.match(/WHERE (\w+)/); result.rowsWritten += m ? Number(Object.values(/** @type {any} */ (db.prepare(`SELECT count(${m[1]}) FROM ${reg}`).get()))[0]) : n; }
  }
  db.close(); result.sqlite.total = statSync(file).size;
  for (const [k, v] of Object.entries(result.sqlite)) console.log(`SQLite ${k}: ${typeof v === 'number' ? MB(v) : `${v.rows} rows, table ${MB(v.table)}, indexes ${MB(v.indexes)}`}`);
  console.log(`rows written, the way D1 counts them (a row, and one more for each index it is in): ${(result.rowsWritten / 1e6).toFixed(1)} million`);
}

/* PostgreSQL */
const run = (/** @type {string[]} */ args, input = '') => execFileSync(TOOL, args, { input, encoding: 'utf8', maxBuffer: 1 << 26 });
const sql = (/** @type {string} */ q) => run(['exec', '-i', NAME, 'psql', '-qtA', '-v', 'ON_ERROR_STOP=1', '-U', 'postgres'], q).trim();
if (spawnSync(TOOL, ['--version']).status === 0) {
  spawnSync(TOOL, ['rm', '-f', NAME]);
  run(['run', '-d', '--name', NAME, '--network', 'none', '-e', 'POSTGRES_HOST_AUTH_METHOD=trust', IMAGE, '-c', 'shared_buffers=128MB', '-c', 'maintenance_work_mem=256MB', '-c', 'max_wal_size=512MB', '-c', 'fsync=off', '-c', 'wal_level=minimal', '-c', 'max_wal_senders=0']);
  try {
    for (let i = 0; ; i++) { if (spawnSync(TOOL, ['exec', NAME, 'pg_isready', '-h', '127.0.0.1', '-U', 'postgres']).status === 0) break; if (i > 60) throw new Error('PostgreSQL did not start'); await new Promise((r) => { setTimeout(r, 1000); }); }
    result.postgres = { version: sql('SHOW server_version') }; sql('CREATE EXTENSION pg_trgm');
    for (const reg of Object.keys(SLIM)) {
      sql(create(reg));
      const copy = spawn(TOOL, ['exec', '-i', NAME, 'psql', '-q', '-v', 'ON_ERROR_STOP=1', '-U', 'postgres', '-c', `COPY ${reg} FROM STDIN WITH (NULL '')`], { stdio: ['pipe', 'inherit', 'inherit'] });
      const done = new Promise((ok, no) => { copy.on('exit', (c) => (c ? no(new Error(`COPY ended with ${c}`)) : ok(null))); });
      let chunk = '';
      for (const r of rows(reg)) { chunk += `${r.map((v) => v.replace(/\\/g, '\\\\').replace(/[\t\r\n]+/g, ' ')).join('\t')}\n`; if (chunk.length > 1 << 20) { if (!copy.stdin.write(chunk)) await new Promise((r2) => { copy.stdin.once('drain', r2); }); chunk = ''; } }
      copy.stdin.end(chunk); await done;
      for (const q of indexes(reg)) sql(q); sql(`VACUUM ANALYZE ${reg}`);
      const [t, i] = sql(`SELECT pg_table_size('${reg}'), pg_indexes_size('${reg}')`).split('|').map(Number);
      for (const e of FUZZY[reg]) sql(`CREATE INDEX ON ${reg} USING gin ((${e}) gin_trgm_ops)`);
      result.postgres[reg] = { rows: Number(sql(`SELECT count(*) FROM ${reg}`)), table: t, indexes: i, fuzzy: Number(sql(`SELECT pg_indexes_size('${reg}')`)) - i };
      const p = result.postgres[reg]; console.log(`PostgreSQL ${reg}: ${p.rows} rows, table ${MB(p.table)}, indexes ${MB(p.indexes)}, trigram indexes ${MB(p.fuzzy)}`);
    }
    const sum = (k) => ['births', 'marriages', 'deaths'].reduce((a, r) => a + result.postgres[r][k], 0);
    result.postgres.total = { table: sum('table'), indexes: sum('indexes'), fuzzy: sum('fuzzy'), database: Number(sql('SELECT pg_database_size(current_database())')) };
    const t = result.postgres.total; console.log(`PostgreSQL ${result.postgres.version} in all: ${MB(t.table + t.indexes)}; with trigram indexes ${MB(t.table + t.indexes + t.fuzzy)}; the database as Supabase counts it ${MB(t.database)}`);
  } finally { spawnSync(TOOL, ['rm', '-f', NAME]); }
} else console.log(`${TOOL} is not here: PostgreSQL not measured`);
saveResult('database', result);
