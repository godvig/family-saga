import { expect, fakeServer, wire, importExample } from './fixtures.mjs';

/* Somebody with an archive in a browser of their own: what they do with it, and what the browser has saved of it.
   Fictional people only. */

export const ROW = {
  reserve: 'Webbläsaren kan inte spara i arkivet just nu. Dina ändringar ligger för sig i webbläsaren och läggs in när det går igen.',
  unread: 'Arkivet går inte att läsa just nu. Det du gör sparas för sig i webbläsaren och läggs ihop med arkivet när det går igen.',
  lost: 'Dina ändringar kunde inte sparas. Webbläsarens lagring kan vara full. De försvinner när du stänger sidan, så spara en säkerhetskopia.',
  joined: 'Ändringar som inte hade kunnat sparas har lagts ihop med arkivet. Något du tagit bort kan ha kommit tillbaka.',
};
export const LISA = { kind: 'person', id: 'p_lisa', given: 'Lisa', surname: 'Påhittad', sex: 'K', birthDate: '1850' };
const ORIGIN = 'http://localhost:8123';

/** Somebody with a browser of their own, that has room for 6 MB and whose database can be made not to open (broken). errors: what nobody has caught, in any tab. */
export async function visitor(browser, server = fakeServer()) {
  const ctx = await browser.newContext(), page = await ctx.newPage(), errors = []; await wire(page, server); ctx.on('weberror', (e) => errors.push(String(e.error())));
  await ctx.addInitScript(() => {
    const open = IDBFactory.prototype.open;
    IDBFactory.prototype.open = function (...a) {
      if (!sessionStorage.getItem('broken')) return open.apply(this, a);
      const q = { error: new DOMException('Internal error opening backing store for indexedDB.open.', 'UnknownError') }; setTimeout(() => q.onerror(), 5); return q;
    };
  });
  await page.goto('/robots.txt'); // the quota counts at once if it is set before anything has been saved
  await (await ctx.newCDPSession(page)).send('Storage.overrideQuotaForOrigin', { origin: ORIGIN, quotaSize: 6_000_000 });
  return { server, ctx, page, errors };
}
/** … and the ten people of the example, shared or not. */
export async function somebody(browser, { share = false } = {}) {
  const v = await visitor(browser); await importExample(v.page);
  if (share) await v.page.evaluate(async () => { app.Share.st.name = 'Adam'; app.Share.save(); await app.Share.create(); });
  await v.page.evaluate(() => app.Store.saveNow()); return v;
}
export const ready = (page) => page.waitForFunction(() => typeof app !== 'undefined' && app.Store.loaded);
export const again = async (page) => { await page.goto('about:blank'); await page.goto('/'); await ready(page); };
export const broken = (page, yes) => page.evaluate((yes) => (yes ? sessionStorage.setItem('broken', '1') : sessionStorage.removeItem('broken')), yes);
/** The connection to the database is closed under the app, as when the browser's storage process has been restarted. */
export const lose = (page) => page.evaluate(async () => { (await app.IDB.open()).close(); });
/** What is left of the quota is filled with noise, down to the last bytes. */
export const fill = (page) => page.evaluate(async () => {
  const noise = (n) => { const u = new Uint8Array(n); for (let i = 0; i < n; i += 65536) crypto.getRandomValues(u.subarray(i, i + 65536)); return u; };
  for (const size of [1_000_000, 100_000, 10_000, 1_000]) for (let i = 0; ; i++) { try { await app.IDB.put(`noise-${size}-${i}`, noise(size)); } catch { break; } }
});
export const room = (page) => page.evaluate(() => app.IDB.tx('readwrite', (st) => st.delete(IDBKeyRange.bound('noise', 'noise~'))));
export const fillBeside = (page) => page.evaluate(() => { let s = 'x'.repeat(1 << 20), i = 0; while (s) { try { localStorage.setItem('noise' + i++, s); } catch { s = s.slice(0, s.length >> 1); } } });
export const roomBeside = (page) => page.evaluate(() => { for (const k of Object.keys(localStorage)) if (k.startsWith('noise')) localStorage.removeItem(k); });

export const put = (page, doc) => page.evaluate(async (d) => { await app.Store.put(d); await app.Store.saveNow(); }, doc);
export const job = (page, occupation) => page.evaluate(async (occupation) => { await app.Store.put({ ...Object.values(app.ALL.persons).find((p) => p.given === 'Sara'), occupation }); await app.Store.saveNow(); }, occupation);
export const remove = (page, given) => page.evaluate(async (given) => { await app.Store.del('person', Object.values(app.ALL.persons).find((p) => p.given === given).id); await app.Store.saveNow(); }, given);
/** The open archive in a few words: how many people, whether Lisa and Harald are there, and what Sara does. */
export const look = (page) => page.evaluate(() => { const ps = Object.values(app.ALL.persons), one = (given) => ps.find((p) => p.given === given); return { people: ps.length, lisa: !!one('Lisa'), harald: !!one('Harald'), sara: (one('Sara') || {}).occupation || '' }; });
/** The same about what the database has. */
export const inDb = (page) => page.evaluate(async () => { const o = await app.IDB.aget(app.Share.lsKey()), ps = Object.values(o.persons), one = (given) => ps.find((p) => p.given === given); return { people: ps.length, lisa: !!one('Lisa'), harald: !!one('Harald'), sara: (one('Sara') || {}).occupation || '' }; });
/** Which copies there are beside the database. */
export const beside = (page) => page.evaluate(() => Object.keys(localStorage).filter((k) => /^klansagan-(v1|tree|unsaved)/.test(k)).map((k) => k.replace(/-[0-9a-f]{8}-[0-9a-f-]{27}/, '')).sort());
export const sharing = (page) => page.evaluate(() => { const l = JSON.parse(localStorage.getItem('klansagan-shares')); return { version: app.Share.cur().version, listed: l.trees[app.Share.st.active].version, toPublish: app.Share.recount() }; });
/** What a version of the app from before the marks does when it saves: the same record, without one. */
export const olderSaves = (page, sara) => page.evaluate(async (sara) => { const k = app.Share.lsKey(), { mark, ...o } = await app.IDB.aget(k); void mark; const p = Object.values(o.persons).find((x) => x.given === 'Sara'); if (sara) o.persons[p.id] = { ...p, occupation: sara, updatedAt: new Date().toISOString() }; await app.IDB.tx('readwrite', (st) => st.put(o, k), 'archive'); }, sara);
/**
 * The answer to one of the server's functions, usually the version that is asked for, waits until what this gives is called. asked: when it has been asked.
 * It is what the server has by then, or with late what it had when it was asked. Only the first question waits.
 */
export const hold = (server, fn = 'kl_get', { late = false } = {}) => {
  let go, ask; const wait = new Promise((r) => { go = r; }), asked = new Promise((r) => { ask = r; });
  server.down = (route, answer, now) => { if (!route.request().url().endsWith(fn)) return answer(); server.down = null; const was = late ? now() : undefined; ask(); return wait.then(() => answer(was)); };
  return Object.assign(go, { asked });
};

export const view = (page) => page.locator('#view'), toast = (page) => page.locator('.toast'), row = (page) => page.locator('#saveBar');
export const button = (page, name) => view(page).getByRole('button', { name });
export const says = (page, text) => expect(row(page).locator('span').first()).toHaveText(text);
/** There is no line under the header, and none on its way. */
export const quiet = async (page) => { await page.evaluate(() => app.Store.settled()); await expect(row(page)).toBeHidden(); };
