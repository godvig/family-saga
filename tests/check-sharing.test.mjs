import { execFile } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { afterEach, describe, expect, it } from 'vitest';
import { check, report, settings } from '../scripts/check-sharing.mjs';

/* Everything here talks to a server on this computer that stands in for Supabase, never to the live project. */

const SECRET = 'words-from-the-answer';
const ANSWERS = {
  good: (res) => res.writeHead(200, { 'content-type': 'application/json' }).end('null'),
  broken: (res) => res.writeHead(503, { 'content-type': 'application/json' }).end(JSON.stringify({ message: SECRET })),
  html: (res) => res.writeHead(200, { 'content-type': 'text/html' }).end(`<!DOCTYPE html><title>${SECRET}</title>`),
  empty: (res) => res.writeHead(200).end(),
  moved: (res) => res.writeHead(302, { location: '/elsewhere' }).end(),
  refused: (res) => res.writeHead(401, { 'content-type': 'application/json' }).end(JSON.stringify({ message: SECRET })),
  silent: () => {},
  halfway: (res) => { res.writeHead(200, { 'content-type': 'application/json' }); res.write('nu'); },
};

let server, folder;
afterEach(() => { server?.closeAllConnections(); server?.close(); server = undefined; if (folder) rmSync(folder, { recursive: true }); folder = undefined; });

/** A server that gives these answers in turn, the last one for ever. @returns {Promise<{asked:any[], config:{supabaseUrl:string, supabaseKey:string}}>} */
async function supabase(...answers) {
  const asked = [];
  server = createServer(async (req, res) => {
    let body = ''; for await (const part of req) body += part;
    asked.push({ call: `${req.method} ${req.url}`, key: req.headers.apikey, authorization: req.headers.authorization, type: req.headers['content-type'], body });
    ANSWERS[answers[Math.min(asked.length, answers.length) - 1]](res);
  });
  await new Promise((ok) => { server.listen(0, '127.0.0.1', ok); });
  return { asked, config: { supabaseUrl: `http://127.0.0.1:${server.address().port}`, supabaseKey: 'sb_publishable_made_up' } };
}
/** Run the check with short waits. @returns {Promise<{issue:string, log:string[]}>} */
async function run(config, opts = {}) {
  const log = [], issue = await check(config, { limit: 200, pause: 1, log: (line) => log.push(line), ...opts });
  return { issue, log };
}

describe('asking whether sharing answers', () => {
  it('reads the newest version of a tree that does not exist, as the app would, and is content with 200 and JSON', async () => {
    const s = await supabase('good'), { issue, log } = await run(s.config);
    expect(issue).toBe('');
    expect(s.asked).toEqual([{ call: 'POST /rest/v1/rpc/kl_head', key: 'sb_publishable_made_up', authorization: 'Bearer sb_publishable_made_up', type: 'application/json', body: '{"tree":"00000000-0000-0000-0000-000000000000"}' }]);
    expect(log).toEqual([expect.stringMatching(/^200 after \d+ ms$/)]);
  });

  for (const [answer, said] of Object.entries({
    broken: /^503 after \d+ ms$/, refused: /^401 after \d+ ms$/, moved: /^302 after \d+ ms$/,
    html: /^200 after \d+ ms, but not JSON$/, empty: /^200 after \d+ ms, but not JSON$/,
    silent: /^no answer within 0\.2 seconds$/, halfway: /^no answer within 0\.2 seconds$/,
  })) {
    it(`asks twice and then writes an issue: ${answer}`, async () => {
      const s = await supabase(answer), { issue, log } = await run(s.config);
      expect(s.asked.length).toBe(2);
      expect(log).toEqual([expect.stringMatching(said), expect.stringMatching(said)]);
      for (const line of log) expect(issue).toContain(`- ${line}\n`);
      expect(issue + log.join()).not.toContain(SECRET); // the logs are public
    });
  }

  it('writes an issue when there is nothing at the address, without saying which address', async () => {
    const s = await supabase('good'); server.closeAllConnections(); await new Promise((ok) => { server.close(ok); });
    const { issue, log } = await run(s.config);
    expect(log).toEqual([expect.stringMatching(/^no connection, after \d+ ms$/), expect.stringMatching(/^no connection, after \d+ ms$/)]);
    expect(issue + log.join()).not.toContain('127.0.0.1');
  });

  it('writes no issue when the second try is answered, after a pause', async () => {
    const s = await supabase('broken', 'good'), began = Date.now(), { issue, log } = await run(s.config, { pause: 150 });
    expect(issue).toBe(''); expect(log[0]).toMatch(/^503/); expect(log[1]).toMatch(/^200/);
    expect(Date.now() - began).toBeGreaterThanOrEqual(149);
  });

  it('waits 20 seconds for an answer, and a minute before the second try, unless told otherwise', async () => {
    const s = await supabase('broken', 'good'), waits = [], { timeout } = AbortSignal, { setTimeout: later } = globalThis;
    AbortSignal.timeout = (ms) => { waits.push(ms); return timeout.call(AbortSignal, ms); };
    globalThis.setTimeout = (then, ms, ...rest) => { if (ms !== 60_000) return later(then, ms, ...rest); waits.push(ms); return later(then, 0); };
    try { await check(s.config, { log: () => {} }); } finally { AbortSignal.timeout = timeout; globalThis.setTimeout = later; }
    expect(waits).toEqual([20_000, 60_000, 20_000]);
  });

  it('says and asks nothing where sharing is turned off', async () => {
    const s = await supabase('good');
    expect(await run({ ...s.config, supabaseUrl: '' })).toEqual({ issue: '', log: [] }); expect(s.asked).toEqual([]);
  });
});

it('the address and the key are the ones the app has in src/config.js', () => {
  const c = settings();
  expect(c.supabaseUrl).toMatch(/^https:\/\/\w+\.supabase\.co$/); expect(c.supabaseKey).toMatch(/^sb_publishable_/);
});

it('the issue says that the project may be paused and where to start it', () => {
  const text = report(['503 after 90 ms', 'no answer within 20 seconds']);
  expect(text).toContain('- 503 after 90 ms\n- no answer within 20 seconds\n');
  expect(text).toMatch(/may be paused/); expect(text).toContain('https://supabase.com/dashboard');
});

describe('the command that the workflow runs', () => {
  /** Run a copy of the script beside a config.js of its own, without the minute between the tries. */
  async function command(config) {
    folder = mkdtempSync(join(tmpdir(), 'check-sharing-'));
    for (const d of ['scripts', 'src']) mkdirSync(join(folder, d));
    copyFileSync(new URL('../scripts/check-sharing.mjs', import.meta.url), join(folder, 'scripts/check-sharing.mjs'));
    writeFileSync(join(folder, 'src/config.js'), `window.KLANSAGAN_CONFIG = ${JSON.stringify(config)};`);
    const hurry = 'const later = globalThis.setTimeout; globalThis.setTimeout = (then, ms, ...rest) => later(then, ms === 60000 ? 0 : ms, ...rest);';
    return promisify(execFile)(process.execPath, ['--import', `data:text/javascript,${encodeURIComponent(hurry)}`, join(folder, 'scripts/check-sharing.mjs')]);
  }

  it('prints nothing for an issue when sharing answers, and only status and time in the log', async () => {
    const s = await supabase('good'), { stdout, stderr } = await command(s.config);
    expect(s.asked.length).toBe(1); expect(stdout).toBe(''); expect(stderr).toMatch(/^200 after \d+ ms\n$/);
  });
  it('prints the text of the issue when sharing does not answer', async () => {
    const s = await supabase('broken'), { stdout, stderr } = await command(s.config);
    expect(stderr).toMatch(/^503 after \d+ ms\n503 after \d+ ms\n$/); expect(stdout.trim()).toBe(report(stderr.trim().split('\n')).trim());
  });
  it('ends without a word where sharing is turned off', async () => { expect(await command({ supabaseUrl: '', supabaseKey: '' })).toEqual({ stdout: '', stderr: '' }); });
});
