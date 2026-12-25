#!/usr/bin/env node
/* Downloads Riksarkivet's register files (CC0) into private/registers/, which git ignores, and unpacks them.
   Asks first with HEAD: a file whose size and ETag are the ones already here is not fetched again, so this is
   also the check for whether Riksarkivet has published new files. Needs the `unzip` program.
   Usage: node scripts/research/fetch.mjs [births marriages deaths seamen]      (default: the first three) */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createReadStream, createWriteStream, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { DATA, REGISTERS, ROOT } from './registers.mjs';

const wanted = process.argv.slice(2).length ? process.argv.slice(2) : ['births', 'marriages', 'deaths'];

// The files hold real people: refuse to run if git would pick them up.
try { execFileSync('git', ['check-ignore', '-q', DATA], { cwd: ROOT }); } catch { throw new Error('private/ is not ignored by git, nothing fetched'); }

for (const name of wanted) {
  const reg = REGISTERS[name]; if (!reg) throw new Error(`unknown register: ${name}`);
  const dir = join(DATA, name), zip = join(dir, 'zip', 'data.zip'), metaFile = join(dir, 'meta.json');
  const head = await fetch(reg.url, { method: 'HEAD' });
  if (!head.ok) throw new Error(`${name}: ${head.status} from ${reg.url}`);
  const meta = { url: reg.url, bytes: Number(head.headers.get('content-length')), etag: head.headers.get('etag'), lastModified: head.headers.get('last-modified') };
  const had = existsSync(metaFile) ? JSON.parse(readFileSync(metaFile, 'utf8')) : null;
  const same = existsSync(zip) && statSync(zip).size === meta.bytes && (!had || had.etag === meta.etag);
  if (!same) {
    mkdirSync(join(dir, 'zip'), { recursive: true });
    const res = await fetch(reg.url); if (!res.ok || !res.body) throw new Error(`${name}: ${res.status}`);
    await pipeline(Readable.fromWeb(/** @type {any} */ (res.body)), createWriteStream(zip));
  }
  const sha = createHash('sha256'); await pipeline(createReadStream(zip), sha);
  meta.sha256 = sha.digest('hex');
  const csv = join(dir, 'csv');
  if (!same || !existsSync(csv) || !readdirSync(csv).length) {
    rmSync(csv, { recursive: true, force: true }); mkdirSync(csv, { recursive: true });
    execFileSync('unzip', ['-q', '-o', zip, '-d', csv]);
  }
  writeFileSync(metaFile, JSON.stringify(meta, null, 1));
  console.log(`${name}: ${same ? 'unchanged' : 'fetched'}, ${meta.bytes} bytes, ${meta.lastModified}, ETag ${meta.etag}, sha256 ${meta.sha256}`);
}
