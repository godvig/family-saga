import { createServer } from 'node:http';
import { afterEach, describe, expect, it } from 'vitest';
import { differences, look, report } from '../scripts/check-registers.mjs';

const REGISTERS = ['births', 'marriages', 'deaths'];
const known = () => ({
  registers: Object.fromEntries(REGISTERS.map((r) => [r, { url: `http://example.invalid/${r}.zip`, bytes: 100, etag: '"a:0"', lastModified: 'Wed, 19 Jun 2024 11:24:53 GMT' }])),
  api: { births: 1379380, marriages: 312936, deaths: 0 },
});
/** The same, as it is when somebody looks. */
const now = (change = () => {}) => { const k = known(), n = Object.fromEntries(REGISTERS.map((r) => [r, { ...k.registers[r], status: 200, records: k.api[r] }])); change(n); return n; };

describe('what has changed at Riksarkivet', () => {
  it('is nothing when the files and the counts are the known ones', () => { expect(differences(known(), now())).toEqual([]); });
  it('is a file with another ETag or another size', () => {
    expect(differences(known(), now((n) => { n.births.etag = '"b:0"'; n.births.lastModified = 'Mon, 01 Mar 2027 08:00:00 GMT'; }))).toEqual(['births: another file, changed Mon, 01 Mar 2027 08:00:00 GMT, 100 bytes (the known one has 100)']);
    expect(differences(known(), now((n) => { n.deaths.bytes = 120; }))[0]).toMatch(/^deaths: another file.*120 bytes \(the known one has 100\)/);
  });
  it('is a file that is gone from its address', () => { expect(differences(known(), now((n) => { n.marriages.status = 404; }))).toEqual(['marriages: the file is gone from its address (404)']); });
  it('is another number of records in the search API', () => {
    expect(differences(known(), now((n) => { n.births.records = 1379400; n.deaths.records = 882905; }))).toEqual(['births: 1379400 records in the search API, there were 1379380', 'deaths: 882905 records in the search API, there were 0']);
  });
});

describe('looking at Riksarkivet', () => {
  let server;
  afterEach(() => { server?.closeAllConnections(); server?.close(); });
  /** A server that stands in for Riksarkivet's two. @returns {Promise<{asked:string[], known:any, opts:any}>} */
  async function archive(answer = () => 200) {
    const asked = [];
    server = createServer((req, res) => {
      const url = decodeURIComponent(req.url); asked.push(`${req.method} ${url}`);
      const status = answer(url, asked); if (status !== 200) { res.writeHead(status); res.end(); return; }
      if (req.method === 'HEAD') res.writeHead(200, { 'content-length': 100, etag: '"a:0"', 'last-modified': 'Wed, 19 Jun 2024 11:24:53 GMT' }).end();
      else res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ totalHits: { BirthRecord: 1379380, MarriageRecord: 312936, DeathRecord: 0 }[/Type:(\w+Record)/.exec(url)[1]] }));
    });
    await new Promise((ok) => { server.listen(0, '127.0.0.1', ok); });
    const base = `http://127.0.0.1:${server.address().port}`, k = known(); for (const r of REGISTERS) k.registers[r].url = `${base}/${r}.zip`;
    return { asked, known: k, opts: { api: `${base}/api/records`, pause: 1 } };
  }

  it('asks for the head of each file and for one count of each kind, and nobody by name', async () => {
    const a = await archive(), n = await look(a.known, a.opts);
    expect(differences(a.known, n)).toEqual([]);
    expect(a.asked).toEqual(['HEAD /births.zip', 'GET /api/records?text=*&facet=ObjectType:Register;Type:BirthRecord&limit=1', 'HEAD /marriages.zip', 'GET /api/records?text=*&facet=ObjectType:Register;Type:MarriageRecord&limit=1', 'HEAD /deaths.zip', 'GET /api/records?text=*&facet=ObjectType:Register;Type:DeathRecord&limit=1']);
  });
  it('sees that a file is gone', async () => { const a = await archive((url) => (url === '/deaths.zip' ? 404 : 200)); expect(differences(a.known, await look(a.known, a.opts))).toEqual(['deaths: the file is gone from its address (404)']); });
  it('tries again when a server is out of order', async () => {
    const a = await archive((url, asked) => (url === '/births.zip' && asked.length < 3 ? 503 : 200));
    expect(differences(a.known, await look(a.known, a.opts))).toEqual([]); expect(a.asked.filter((x) => x === 'HEAD /births.zip').length).toBe(3);
  });
  it('fails when it stays out of order, instead of saying that nothing has changed', async () => { const a = await archive((url) => (url.startsWith('/api') ? 500 : 200)); await expect(look(a.known, a.opts)).rejects.toThrow(/births.*500/); });
  it('fails when the API answers without a number', async () => {
    const a = await archive(); server.removeAllListeners('request'); server.on('request', (req, res) => res.writeHead(200, { 'content-length': req.method === 'HEAD' ? 100 : 2, etag: '"a:0"' }).end(req.method === 'HEAD' ? undefined : '{}'));
    await expect(look(a.known, a.opts)).rejects.toThrow(/births.*number/);
  });
});

it('the issue says what has changed and where to read what to do', () => {
  const text = report(['births: another file']);
  expect(text).toContain('- births: another file\n'); expect(text).toContain('https://github.com/godvig/family-saga-register-files');
});
