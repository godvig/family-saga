import { readFileSync } from 'node:fs';
import { test, expect, fakeServer, wire, importExample, jpeg } from './fixtures.mjs';

/* When the browser's database refuses: nothing is lost, nothing looks undone, and the user is told.
   The browser itself does the refusing where it can be made to: a connection that is closed, a quota that is used up.
   Fictional people only. */

const ROW = {
  reserve: 'Webbläsaren kan inte spara i arkivet just nu. Dina ändringar ligger för sig i webbläsaren och läggs in när det går igen.',
  unread: 'Arkivet går inte att läsa just nu. Det du gör sparas för sig i webbläsaren och läggs ihop med arkivet när det går igen.',
  lost: 'Dina ändringar kunde inte sparas. Webbläsarens lagring kan vara full. De försvinner när du stänger sidan, så spara en säkerhetskopia.',
  joined: 'Ändringar som inte hade kunnat sparas har lagts ihop med arkivet. Något du tagit bort kan ha kommit tillbaka.',
};
const LISA = { kind: 'person', id: 'p_lisa', given: 'Lisa', surname: 'Påhittad', sex: 'K', birthDate: '1850' };
const ORIGIN = 'http://localhost:8123';

/** Somebody with a browser of their own, that has room for 6 MB and whose database can be made not to open (broken). */
async function visitor(browser, server = fakeServer()) {
  const ctx = await browser.newContext(), page = await ctx.newPage(); await wire(page, server);
  await ctx.addInitScript(() => {
    const open = IDBFactory.prototype.open;
    IDBFactory.prototype.open = function (...a) {
      if (!sessionStorage.getItem('broken')) return open.apply(this, a);
      const q = { error: new DOMException('Internal error opening backing store for indexedDB.open.', 'UnknownError') }; setTimeout(() => q.onerror(), 5); return q;
    };
  });
  await page.goto('/robots.txt'); // the quota counts at once if it is set before anything has been saved
  await (await ctx.newCDPSession(page)).send('Storage.overrideQuotaForOrigin', { origin: ORIGIN, quotaSize: 6_000_000 });
  return { server, ctx, page };
}
/** … and the ten people of the example, shared or not. */
async function somebody(browser, { share = false } = {}) {
  const v = await visitor(browser); await importExample(v.page);
  if (share) await v.page.evaluate(async () => { app.Share.st.name = 'Adam'; app.Share.save(); await app.Share.create(); });
  await v.page.evaluate(() => app.Store.saveNow()); return v;
}
const ready = (page) => page.waitForFunction(() => typeof app !== 'undefined' && app.Store.loaded);
const again = async (page) => { await page.goto('about:blank'); await page.goto('/'); await ready(page); };
const broken = (page, yes) => page.evaluate((yes) => (yes ? sessionStorage.setItem('broken', '1') : sessionStorage.removeItem('broken')), yes);
/** The connection to the database is closed under the app, as when the browser's storage process has been restarted. */
const lose = (page) => page.evaluate(async () => { (await app.IDB.open()).close(); });
/** What is left of the quota is filled with noise, down to the last bytes. */
const fill = (page) => page.evaluate(async () => {
  const noise = (n) => { const u = new Uint8Array(n); for (let i = 0; i < n; i += 65536) crypto.getRandomValues(u.subarray(i, i + 65536)); return u; };
  for (const size of [1_000_000, 100_000, 10_000, 1_000]) for (let i = 0; ; i++) { try { await app.IDB.put(`noise-${size}-${i}`, noise(size)); } catch { break; } }
});
const room = (page) => page.evaluate(() => app.IDB.tx('readwrite', (st) => st.delete(IDBKeyRange.bound('noise', 'noise~'))));
const fillBeside = (page) => page.evaluate(() => { let s = 'x'.repeat(1 << 20), i = 0; while (s) { try { localStorage.setItem('noise' + i++, s); } catch { s = s.slice(0, s.length >> 1); } } });
const roomBeside = (page) => page.evaluate(() => { for (const k of Object.keys(localStorage)) if (k.startsWith('noise')) localStorage.removeItem(k); });

const put = (page, doc) => page.evaluate(async (d) => { await app.Store.put(d); await app.Store.saveNow(); }, doc);
const job = (page, occupation) => page.evaluate(async (occupation) => { await app.Store.put({ ...Object.values(app.ALL.persons).find((p) => p.given === 'Sara'), occupation }); await app.Store.saveNow(); }, occupation);
const remove = (page, given) => page.evaluate(async (given) => { await app.Store.del('person', Object.values(app.ALL.persons).find((p) => p.given === given).id); await app.Store.saveNow(); }, given);
/** The open archive in a few words: how many people, whether Lisa and Harald are there, and what Sara does. */
const look = (page) => page.evaluate(() => { const ps = Object.values(app.ALL.persons), one = (given) => ps.find((p) => p.given === given); return { people: ps.length, lisa: !!one('Lisa'), harald: !!one('Harald'), sara: (one('Sara') || {}).occupation || '' }; });
/** The same about what the database has. */
const inDb = (page) => page.evaluate(async () => { const o = await app.IDB.aget(app.Share.lsKey()), ps = Object.values(o.persons), one = (given) => ps.find((p) => p.given === given); return { people: ps.length, lisa: !!one('Lisa'), harald: !!one('Harald'), sara: (one('Sara') || {}).occupation || '' }; });
/** Which copies there are beside the database. */
const beside = (page) => page.evaluate(() => Object.keys(localStorage).filter((k) => /^klansagan-(v1|tree|unsaved)/.test(k)).map((k) => k.replace(/-[0-9a-f]{8}-[0-9a-f-]{27}/, '')).sort());
const sharing = (page) => page.evaluate(() => { const l = JSON.parse(localStorage.getItem('klansagan-shares')); return { version: app.Share.cur().version, listed: l.trees[l.active].version, toPublish: app.Share.recount() }; });
/** What a version of the app from before the marks does when it saves: the same record, without one. */
const olderSaves = (page, sara) => page.evaluate(async (sara) => { const k = app.Share.lsKey(), { mark, ...o } = await app.IDB.aget(k); void mark; const p = Object.values(o.persons).find((x) => x.given === 'Sara'); if (sara) o.persons[p.id] = { ...p, occupation: sara, updatedAt: new Date().toISOString() }; await app.IDB.aput(k, o); }, sara);
/** The next version that is asked for arrives when the function this gives is called, and not before. */
const hold = (server) => { let go; const wait = new Promise((r) => { go = r; }); server.down = (route, answer) => (route.request().url().endsWith('kl_get') ? wait.then(answer) : answer()); return () => { server.down = null; go(); }; };

const view = (page) => page.locator('#view'), toast = (page) => page.locator('.toast'), row = (page) => page.locator('#saveBar');
const button = (page, name) => view(page).getByRole('button', { name });
const says = (page, text) => expect(row(page).locator('span').first()).toHaveText(text);

test('a connection to the database that is lost is opened again, for the archive and for photos', async ({ browser }) => {
  const { ctx, page } = await somebody(browser), photo = await jpeg(page);
  await lose(page); await put(page, LISA); expect(await inDb(page)).toMatchObject({ lisa: true });
  await lose(page); expect(await page.evaluate((photo) => app.storeBlob(photo).then(() => 'saved', (e) => e.name), photo)).toBe('saved');
  expect(await beside(page)).toEqual([]); await expect(row(page)).toBeHidden();
  await page.reload(); await ready(page); expect(await look(page)).toMatchObject({ people: 11, lisa: true });
  await ctx.close();
});

test('without room in the database a change is kept beside it, and a row says so until there is room', async ({ browser }) => {
  const { ctx, page } = await somebody(browser);
  await fill(page); await put(page, LISA); await page.reload(); await ready(page);
  expect(await look(page)).toMatchObject({ people: 11, lisa: true }); await says(page, ROW.reserve);
  await remove(page, 'Harald'); await page.reload(); await ready(page); expect(await look(page)).toEqual({ people: 10, lisa: true, harald: false, sara: '' });
  await room(page); await job(page, 'timmerman'); await expect(row(page)).toBeHidden();
  expect(await inDb(page)).toEqual({ people: 10, lisa: true, harald: false, sara: 'timmerman' }); expect(await beside(page)).toEqual([]);
  await page.reload(); await ready(page); expect(await look(page)).toEqual({ people: 10, lisa: true, harald: false, sara: 'timmerman' }); await expect(row(page)).toBeHidden();
  await fill(page); await job(page, 'smed'); await says(page, ROW.reserve); await page.reload(); await ready(page); expect(await look(page)).toMatchObject({ sara: 'smed' });
  await ctx.close();
});

test('there is room again: what was kept beside the database goes into it at the next start, without a word', async ({ browser }) => {
  const { ctx, page } = await somebody(browser);
  await fill(page); await put(page, LISA); await remove(page, 'Harald'); await room(page); await again(page);
  expect(await look(page)).toMatchObject({ people: 10, lisa: true, harald: false }); await expect.poll(() => beside(page)).toEqual([]);
  expect(await inDb(page)).toMatchObject({ people: 10, lisa: true, harald: false }); await expect(row(page)).toBeHidden();
  await ctx.close();
});

test('a tree that is published while there is no room does not look undone afterwards', async ({ browser }) => {
  const { ctx, page } = await somebody(browser, { share: true });
  await fill(page); await job(page, 'timmerman'); await page.evaluate(() => app.Share.publish()); await expect(toast(page)).toContainText('Publicerat! Version 2');
  expect(await sharing(page)).toEqual({ version: 2, listed: 1, toPublish: 0 }); // the list goes with the archive in the database, which is still the first version
  await page.reload(); await ready(page); expect(await look(page)).toMatchObject({ sara: 'timmerman' }); expect(await sharing(page)).toEqual({ version: 2, listed: 1, toPublish: 0 });
  await page.evaluate(() => app.Share.check(true)); expect(await sharing(page)).toMatchObject({ version: 2, toPublish: 0 });
  await room(page); await job(page, 'smed'); expect(await sharing(page)).toEqual({ version: 2, listed: 2, toPublish: 1 });
  await page.evaluate(() => app.Share.publish()); await page.reload(); await ready(page); expect(await sharing(page)).toEqual({ version: 3, listed: 3, toPublish: 0 }); expect(await look(page)).toMatchObject({ sara: 'smed' });
  await ctx.close();
});

test('another tree opens in full while there is no room, and each has its own changes', async ({ browser }) => {
  const { ctx, page } = await somebody(browser, { share: true }), id = await page.evaluate(() => app.Share.st.active), to = (id) => page.evaluate((id) => app.Share.switchTo(id), id);
  await to(null); await fill(page); await put(page, LISA);
  await to(id); expect(await look(page)).toEqual({ people: 10, lisa: false, harald: true, sara: '' }); expect(await sharing(page)).toMatchObject({ toPublish: 0 });
  await job(page, 'smed'); await to(null); expect(await look(page)).toMatchObject({ people: 11, sara: '' }); expect(await beside(page)).toEqual(['klansagan-tree-reserve', 'klansagan-v1-reserve']);
  await room(page); await to(id); expect(await look(page)).toMatchObject({ people: 10, sara: 'smed' }); await expect.poll(() => beside(page)).toEqual(['klansagan-v1-reserve']);
  await to(null); expect(await look(page)).toMatchObject({ people: 11, lisa: true }); await expect.poll(() => beside(page)).toEqual([]);
  expect(await page.evaluate((lisa) => { app.Store.put(lisa); const settled = app.Store.settled(); app.Store.put({ ...lisa, occupation: 'piga' }); return settled; }, LISA)).toBe(true); // a change while it is being saved is saved too, and no reason to ask before leaving
  await ctx.close();
});

test('a tree that is shared while there is no room has no version in the list until the database has it', async ({ browser }) => {
  const { ctx, page } = await somebody(browser); await fill(page); await page.evaluate(async () => { app.Share.st.name = 'Adam'; await app.Share.create(); });
  expect(await sharing(page)).toEqual({ version: 1, listed: 0, toPublish: 0 }); await page.reload(); await ready(page); expect(await look(page)).toMatchObject({ people: 10 }); expect(await sharing(page)).toEqual({ version: 1, listed: 0, toPublish: 0 });
  await room(page); await job(page, 'smed'); expect(await sharing(page)).toEqual({ version: 1, listed: 1, toPublish: 1 });
  await ctx.close();
});

test('without room anywhere a row says so and offers a backup, and nobody leaves the archive without being asked', async ({ browser }) => {
  const { ctx, page } = await somebody(browser, { share: true }); await page.evaluate(() => app.Share.switchTo(null));
  await fill(page); await fillBeside(page); await put(page, LISA); await says(page, ROW.lost); await page.waitForTimeout(500); expect(await toast(page).count()).toBe(0);
  const [file] = await Promise.all([page.waitForEvent('download'), row(page).getByRole('button', { name: 'Spara säkerhetskopia' }).click()]);
  expect(Object.keys(JSON.parse(readFileSync(await file.path(), 'utf8')).persons)).toContain('p_lisa');
  await page.click('#shareBtn'); await page.click('.ov [data-sw]:not([data-sw=""])'); const box = page.locator('.ov'); await expect(box.locator('h3')).toHaveText('Byta arkiv utan att spara?'); await box.locator('[data-x]').first().click();
  expect(await look(page)).toMatchObject({ people: 11, lisa: true }); expect(await toast(page).count()).toBe(0);
  await roomBeside(page); await job(page, 'smed'); await says(page, ROW.reserve); await room(page); await job(page, 'timmerman'); await expect(row(page)).toBeHidden(); expect(await inDb(page)).toMatchObject({ people: 11, sara: 'timmerman' });
  await ctx.close();
});

for (const share of [false, true]) test(`${share ? 'a shared tree' : 'an archive'} that cannot be read is not shown as empty`, async ({ browser }) => {
  const { server, ctx, page } = await somebody(browser, { share }), heading = view(page).locator('h2'), text = share ? 'Trädet går inte att läsa just nu' : 'Arkivet går inte att läsa just nu';
  await broken(page, true); await page.reload(); await expect(heading).toHaveText(text);
  await page.evaluate(() => { location.hash = 'import'; }); await expect(heading).toHaveText(text); await expect(page.locator('#undoBtn')).toBeHidden();
  for (const b of ['#shareBtn', '#status']) { await page.click(b); await expect(toast(page)).toHaveText('Det går inte att dela eller byta arkiv förrän arkivet går att läsa.'); expect(await page.locator('.ov').count()).toBe(0); }
  await page.evaluate(() => Promise.all([app.Store.saveNow(), app.Share.publish(), app.Share.check(true)])); expect(await beside(page)).toEqual([]); if (share) expect(Object.keys(Object.values(server.ver)[0])).toEqual(['1']);
  await broken(page, false); await button(page, 'Försök igen').click(); await expect(heading).toHaveCount(0); await ready(page);
  expect(await look(page)).toMatchObject({ people: 10 }); if (share) expect(await sharing(page)).toEqual({ version: 1, listed: 1, toPublish: 0 });
  await ctx.close();
});

for (const [trace, leave] of [
  ['a backup', () => localStorage.setItem('klansagan-backup-klansagan-v1', '{}')],
  ['a reminder to save one', () => localStorage.setItem('klansagan-backup-nudged', '1')],
  ['a tree shared from it', () => localStorage.setItem('klansagan-shares', JSON.stringify({ active: null, trees: { t: { created: '2026-11-01T12:00:00.000Z', version: 1, base: null } } }))],
]) test(`an archive that cannot be read at the first start after an update is known by ${trace}`, async ({ browser }) => {
  const { ctx, page } = await somebody(browser), heading = view(page).locator('h2');
  await page.evaluate(() => localStorage.clear()); await page.evaluate(leave); // an older version has not noted what the database has
  await broken(page, true); await page.reload(); await expect(heading).toHaveText('Arkivet går inte att läsa just nu'); await page.reload(); await expect(heading).toHaveText('Arkivet går inte att läsa just nu');
  await ctx.close();
});

test('somebody whose database never worked goes on with the archive that an older version kept outside it', async ({ browser }) => {
  const { ctx, page } = await visitor(browser); await broken(page, true);
  await page.evaluate((lisa) => { localStorage.setItem('klansagan-v1', JSON.stringify({ persons: { [lisa.id]: lisa } })); localStorage.setItem('klansagan-backup-nudged', '1'); }, LISA);
  await page.goto('/'); await ready(page); expect(await look(page)).toMatchObject({ people: 1, lisa: true }); await put(page, { ...LISA, occupation: 'piga' }); await says(page, ROW.reserve);
  await page.reload(); await ready(page); expect(await page.evaluate(() => app.ALL.persons.p_lisa.occupation)).toBe('piga'); await says(page, ROW.reserve);
  await ctx.close();
});

test('somebody can go on without an archive that cannot be read, and the two are put together afterwards', async ({ browser }) => {
  const { ctx, page } = await somebody(browser);
  await broken(page, true); await page.reload(); await button(page, 'Börja med ett tomt arkiv').click();
  expect(await look(page)).toMatchObject({ people: 0 }); await says(page, ROW.unread); await put(page, LISA); await says(page, ROW.unread);
  await page.reload(); await ready(page); expect(await look(page)).toMatchObject({ people: 1, lisa: true }); await says(page, ROW.unread); // what was kept beside it is better than nothing
  await broken(page, false); await lose(page).catch(() => {}); await put(page, { ...LISA, occupation: 'piga' }); expect(await inDb(page)).toMatchObject({ people: 10, lisa: false }); // the database answers again, but nothing is written over what has not been read
  await row(page).getByRole('button', { name: 'Försök igen' }).click(); await expect.poll(() => look(page).catch(() => null)).toMatchObject({ people: 11, lisa: true }); await says(page, ROW.joined);
  await expect.poll(() => beside(page)).toEqual([]); expect(await inDb(page)).toMatchObject({ people: 11, lisa: true });
  await ctx.close();
});

test('the published tree can be fetched again when the one in the browser cannot be read, and unpublished changes come back with it', async ({ browser }) => {
  const { server, ctx, page } = await somebody(browser, { share: true }), heading = view(page).locator('h2'); await job(page, 'smed'); expect(await sharing(page)).toMatchObject({ toPublish: 1 });
  await broken(page, true); await page.reload(); server.down = (route) => route.fulfill({ status: 503, contentType: 'application/json', body: '{}' });
  await button(page, 'Hämta det publicerade trädet').click(); await expect(toast(page)).toContainText('Delningen svarar inte just nu.'); await expect(heading).toHaveText('Trädet går inte att läsa just nu'); expect(await beside(page)).toEqual([]);
  const arrive = hold(server); await button(page, 'Hämta det publicerade trädet').click(); await page.click('#nav a[data-v=personer]'); await expect(view(page)).toHaveText('Laddar släktarkivet…'); arrive(); // nor is it empty while it is fetched
  await expect.poll(() => look(page)).toMatchObject({ people: 10, sara: '' }); expect(await sharing(page)).toMatchObject({ version: 1, toPublish: 0 }); await says(page, ROW.unread);
  await put(page, LISA); await broken(page, false); await again(page);
  expect(await look(page)).toMatchObject({ people: 11, lisa: true, sara: 'smed' }); expect(await sharing(page)).toMatchObject({ version: 1, toPublish: 2 }); await says(page, ROW.joined);
  await ctx.close();
});

test('the own archive can be opened while the published tree is on its way, and nothing that arrives then is put in it', async ({ browser }) => {
  const { server, ctx, page } = await somebody(browser, { share: true }), id = await page.evaluate(() => app.Share.st.active), to = (id) => page.evaluate((id) => app.Share.switchTo(id), id), heading = view(page).locator('h2');
  await to(null); await put(page, LISA); await to(id); await olderSaves(page); await broken(page, true); await page.reload(); await expect(heading).toHaveText('Trädet går inte att läsa just nu');
  let arrive = hold(server); const on = page.evaluate(() => app.Store.goOn()); await broken(page, false); await to(null);
  expect(await look(page)).toMatchObject({ people: 11, lisa: true }); await expect(view(page)).not.toHaveText('Laddar släktarkivet…'); arrive(); await on;
  expect(await look(page)).toMatchObject({ people: 11, lisa: true }); await expect(heading.filter({ hasText: 'går inte att läsa' })).toHaveCount(0); expect(await page.evaluate(() => app.Store.canEdit)).toBe(true);
  // a new version of it, that whoever had the old edit link can only read
  const other = await visitor(browser, server); await other.page.goto(await page.evaluate((id) => app.Share.link(id), id)); await ready(other.page); await other.page.evaluate(async () => { app.Share.st.name = 'Anna'; await app.Share.rekey('edit'); });
  await fill(page); await put(page, { ...LISA, occupation: 'piga' }); expect(await beside(page)).toEqual(['klansagan-v1-reserve']);
  arrive = hold(server); await to(id); const fetched = page.evaluate(() => app.Share.pull(true)); await to(null); arrive(); await fetched;
  expect(await look(page)).toMatchObject({ people: 11, lisa: true }); expect(await inDb(page)).toMatchObject({ people: 11, lisa: true }); expect(await beside(page)).toEqual(['klansagan-v1-reserve']);
  await to(id); await expect.poll(() => sharing(page)).toMatchObject({ version: 2 }); expect(await page.evaluate(() => app.Share.readOnly())).toBe(true); await again(page); await to(null); expect(await page.evaluate(() => app.ALL.persons.p_lisa.occupation)).toBe('piga');
  await ctx.close(); await other.ctx.close();
});

for (const who of ['reader', 'editor']) test(`a new version waits while the example is open: ${who}`, async ({ browser }) => {
  const { server, ctx, page } = await somebody(browser, { share: true }), other = await visitor(browser, server), b = other.page, edits = who === 'editor', people = () => b.evaluate(() => Object.keys(app.ALL.persons).length);
  await b.goto(await page.evaluate((edits) => (edits ? app.Share.link() : app.Share.readLink()), edits)); await ready(b); if (edits) await put(b, LISA);
  const before = { people: edits ? 11 : 10, lisa: edits, harald: true, sara: '' }, after = { ...before, people: before.people - 1, harald: false }, toPublish = edits ? 1 : 0;
  await remove(page, 'Harald'); await page.evaluate(() => app.Share.publish());
  const arrive = hold(server), fetched = b.evaluate(() => app.Share.pull(true)); await b.evaluate(() => app.loadDemo()); const kings = await people(); expect(kings).toBeGreaterThan(30); arrive(); await fetched; expect(await people()).toBe(kings); // it was on its way when the example was opened
  await b.evaluate(() => app.Share.check(true)); expect(await people()).toBe(kings); await b.evaluate(() => { app.Share.newer = true; }); await b.click('#status'); await expect(toast(b).last()).toHaveText('Stäng exemplet först.'); expect(await people()).toBe(kings);
  await b.evaluate(() => app.exitDemo(true)); expect(await look(b)).toEqual(before); expect(await sharing(b)).toEqual({ version: 1, listed: 1, toPublish });
  await b.evaluate(() => app.Share.pull(true)); expect(await look(b)).toEqual(after); expect(await sharing(b)).toMatchObject({ version: 2, toPublish }); await b.evaluate(() => app.Store.settled()); await b.reload(); await ready(b); expect(await look(b)).toEqual(after); expect(await sharing(b)).toEqual({ version: 2, listed: 2, toPublish });
  await ctx.close(); await other.ctx.close();
});

test('a tree in the list that the database no longer has is fetched again, and not taken for one where everybody is removed', async ({ browser }) => {
  const { ctx, page } = await somebody(browser, { share: true });
  await page.evaluate(() => app.IDB.tx('readwrite', (st) => st.delete(app.Share.lsKey()), 'archive')); await again(page);
  expect(await page.evaluate(() => app.Share.recount())).toBe(0); await expect.poll(() => look(page)).toMatchObject({ people: 10 }); expect(await sharing(page)).toMatchObject({ version: 1, toPublish: 0 });
  await expect.poll(() => inDb(page).catch(() => null)).toMatchObject({ people: 10 }); expect(await page.evaluate(() => app.Share.news())).toBe(null); // it is not news
  await ctx.close();
});

test('a visitor whose browser has no database that works starts as before', async ({ browser }) => {
  const { ctx, page } = await visitor(browser); await broken(page, true); await page.goto('/'); await expect(view(page).locator('h1')).toHaveText('Släktens saga, samlad på ett ställe'); await expect(row(page)).toBeHidden();
  await put(page, LISA); await says(page, ROW.reserve); await page.evaluate(() => localStorage.setItem('klansagan-backup-nudged', '1')); await page.reload(); await ready(page); expect(await look(page)).toMatchObject({ people: 1, lisa: true }); await says(page, ROW.reserve); // a reminder to save a backup does not make it an archive that cannot be read
  await page.addInitScript(() => { Object.defineProperty(window, 'indexedDB', { value: undefined }); }); await page.evaluate(() => localStorage.clear()); // and one that has none at all
  await page.reload(); await ready(page); await put(page, LISA); await expect(row(page)).toBeHidden(); expect(await beside(page)).toEqual(['klansagan-v1']); await page.reload(); await ready(page); expect(await look(page)).toMatchObject({ people: 1, lisa: true });
  await page.addInitScript(() => { Object.defineProperty(window, 'localStorage', { get() { throw new DOMException('Access is denied for this document.', 'SecurityError'); } }); }); // and one that keeps nothing at all
  await page.reload(); await ready(page); await put(page, LISA); await says(page, ROW.lost);
  await ctx.close();
});

test('changes that an older version of the app saved in the meantime are put together with the ones beside the database, and a row says so until it is closed', async ({ browser }) => {
  const { ctx, page } = await somebody(browser); expect(await page.evaluate(async () => (await app.IDB.open()).version)).toBe(2); // raised, it could not be opened by that older version, which would show an empty archive
  await fill(page); await put(page, LISA); await remove(page, 'Harald'); await room(page); await olderSaves(page, 'smed'); await again(page);
  expect(await look(page)).toEqual({ people: 11, lisa: true, harald: true, sara: 'smed' }); await says(page, ROW.joined); // Harald came back: nobody can tell who removed what
  await expect.poll(() => beside(page)).toEqual([]); await again(page); await says(page, ROW.joined); await job(page, 'timmerman'); await says(page, ROW.joined);
  await row(page).getByRole('button', { name: 'Stäng' }).click(); await expect(row(page)).toBeHidden(); await page.evaluate(() => app.Store.saveNow()); await again(page); await expect(row(page)).toBeHidden(); expect(await look(page)).toMatchObject({ people: 11, sara: 'timmerman' });
  await ctx.close();
});

test('somebody who only removed something is told as well that it may have come back', async ({ browser }) => {
  const { ctx, page } = await somebody(browser);
  await fill(page); await remove(page, 'Harald'); await room(page); await olderSaves(page, 'smed'); await again(page);
  expect(await look(page)).toMatchObject({ people: 10, harald: true, sara: 'smed' }); await says(page, ROW.joined); await expect.poll(() => beside(page)).toEqual([]);
  await ctx.close();
});

test('the first save after an update of the app can fail without anything coming back', async ({ browser }) => {
  const { ctx, page } = await somebody(browser);
  await olderSaves(page); await again(page); await fill(page); await remove(page, 'Harald'); await again(page);
  expect(await look(page)).toMatchObject({ people: 9, harald: false }); await says(page, ROW.reserve);
  await room(page); await again(page); expect(await look(page)).toMatchObject({ people: 9, harald: false }); await expect(row(page)).toBeHidden();
  await ctx.close();
});

test('a change on its way when the page closes is there at the next start, also after another tree has been open', async ({ browser }) => {
  const { ctx, page } = await somebody(browser, { share: true }), id = await page.evaluate(() => app.Share.st.active); await page.evaluate(() => app.Share.switchTo(null));
  /** The page is closed before the database is done. */
  const cut = (doc) => page.evaluate((doc) => { app.IDB.open = () => new Promise(() => {}); app.Store.put(doc); }, doc);
  await cut(LISA); await again(page); expect(await look(page)).toMatchObject({ people: 11, lisa: true }); await expect.poll(() => beside(page)).toEqual([]); await expect(row(page)).toBeHidden();
  await cut({ ...LISA, occupation: 'piga' }); await page.goto('about:blank'); await page.goto('/robots.txt'); expect(await beside(page)).toEqual(['klansagan-v1-reserve']);
  await page.evaluate((id) => { const l = JSON.parse(localStorage.getItem('klansagan-shares')); l.active = id; localStorage.setItem('klansagan-shares', JSON.stringify(l)); }, id);
  await page.goto('/'); await ready(page); await job(page, 'smed'); await page.evaluate(() => app.Share.switchTo(null)); expect(await page.evaluate(() => app.ALL.persons.p_lisa.occupation)).toBe('piga'); await expect(row(page)).toBeHidden();
  await ctx.close();
});

test('a save that fails late does not take the place of a later one', async ({ browser }) => {
  const { ctx, page } = await somebody(browser);
  await page.evaluate(async (lisa) => {
    const moment = () => new Promise((r) => setTimeout(r, 50)); let refuse;
    app.IDB.aput = () => new Promise((_, no) => { refuse = no; }); app.Store.put(lisa); app.Store.saveNow(); await moment();
    app.Store.put({ ...lisa, occupation: 'piga' }); dispatchEvent(new Event('pagehide')); // the page closes with one save on its way and a later one waiting
    app.IDB.aput = () => new Promise(() => {}); refuse(new DOMException('No room', 'QuotaExceededError')); await moment();
  }, LISA);
  await again(page); expect(await page.evaluate(() => app.ALL.persons.p_lisa.occupation)).toBe('piga');
  await ctx.close();
});

test('a copy beside the database that has nothing new is gone at the next start', async ({ browser }) => {
  const { ctx, page } = await somebody(browser);
  await page.evaluate(async () => { localStorage.setItem('klansagan-v1-reserve', JSON.stringify(await app.IDB.aget('klansagan-v1'))); }); // the page closed just when the database was done
  await again(page); expect(await beside(page)).toEqual([]); await olderSaves(page, 'smed'); await again(page); expect(await look(page)).toMatchObject({ people: 10, sara: 'smed' }); await expect(row(page)).toBeHidden();
  await ctx.close();
});

test('what an older version left behind is read as that version read it', async ({ browser }) => {
  const { ctx, page } = await somebody(browser);
  const leave = (key, { mark = false, people = null } = {}) => page.evaluate(async ([key, mark, people, lisa]) => {
    const { mark: m, ...o } = await app.IDB.aget('klansagan-v1'); if (!mark && m) await app.IDB.aput('klansagan-v1', o);
    const data = JSON.parse(JSON.stringify(people ? { ...o, persons: {} } : o)); data.persons[lisa.id] = lisa; localStorage.setItem(key, JSON.stringify(key === 'klansagan-unsaved' ? { k: 'klansagan-v1', data } : data));
  }, [key, mark, people, { ...LISA, updatedAt: new Date().toISOString() }]);
  await leave('klansagan-unsaved'); await again(page); expect(await look(page)).toMatchObject({ people: 11, lisa: true }); await expect.poll(() => beside(page)).toEqual([]); await expect(row(page)).toBeHidden(); // edits made just before it closed
  await remove(page, 'Lisa'); await leave('klansagan-v1', { people: 1 }); await again(page); expect(await look(page)).toMatchObject({ people: 10, lisa: false }); expect(await beside(page)).toEqual(['klansagan-v1']); // a reserve of its own: not used, for the database has the archive
  await page.evaluate(() => app.IDB.tx('readwrite', (st) => st.delete('klansagan-v1'), 'archive')); await again(page); expect(await look(page)).toMatchObject({ people: 1, lisa: true }); await expect.poll(() => beside(page)).toEqual([]); // the only copy there is
  await ctx.close();
});

test('a reserve from an older version goes only when a new one needs its room', async ({ browser }) => {
  const { ctx, page } = await somebody(browser);
  await page.evaluate(() => localStorage.setItem('klansagan-v1', JSON.stringify({ persons: { a: { id: 'a', kind: 'person', given: 'Gammal', notes: 'x'.repeat(1_000_000) } } })));
  await fill(page); await job(page, 'smed'); expect(await beside(page)).toEqual(['klansagan-v1', 'klansagan-v1-reserve']);
  await page.evaluate(() => localStorage.removeItem('klansagan-v1-reserve')); await fillBeside(page); await job(page, 'timmerman'); expect(await beside(page)).toEqual(['klansagan-v1-reserve']); await says(page, ROW.reserve);
  await again(page); expect(await look(page)).toMatchObject({ people: 10, sara: 'timmerman' });
  await ctx.close();
});

test('the mark stays in the browser: not in what is shared, not in any file, and not in the checksums', async ({ browser }) => {
  const { server, ctx, page } = await somebody(browser, { share: true }), COLS = ['persons', 'places', 'sources', 'views', 'comments', 'logs'];
  await job(page, 'smed'); await page.evaluate(() => app.Share.publish()); await page.evaluate(() => app.Share.rekey('edit')); await page.evaluate(() => app.Share.rekey('read')); await again(page);
  const { mark } = await page.evaluate(() => app.IDB.aget(app.Share.lsKey())), secret = new RegExp(`"mark"|${mark.page}`);
  expect(mark).toEqual({ at: expect.stringMatching(/^\d{4}-\d\d-\d\dT/), page: expect.stringMatching(/^[\w-]{8}$/), n: expect.any(Number), on: '', version: 4, base: expect.any(Object) });
  /** Everything in a version that was sent, opened with the keys: what readers get, and what only editors can open. */
  const sent = (ver) => page.evaluate(async (payload) => { const t = app.Share.cur(), d = await app.Share.tryKeys(payload, [t.r, ...t.keys]); return { fields: Object.keys(d), text: JSON.stringify(d) + JSON.stringify(await app.Share.tryKeys(d.priv, [t.e, ...t.keys])) }; }, Object.values(server.ver)[0][ver]);
  for (const [i, what] of ['the first share', 'a version that is published', 'a new edit link', 'a new read link'].entries()) await test.step(what, async () => {
    const v = await sent(i + 1); expect(v.fields.filter((f) => !['v', 'meta', 'priv', ...COLS].includes(f))).toEqual([]); expect(v.text).toContain('Sara'); expect(v.text).not.toMatch(secret);
  });
  for (const [kind, what] of [['json', 'the backup'], ['ged', 'GEDCOM'], ['csv', 'CSV']]) await test.step(what, async () => {
    const [file] = await Promise.all([page.waitForEvent('download'), page.evaluate((kind) => { app.doExport(kind); }, kind)]), text = readFileSync(await file.path(), 'utf8');
    expect(text).toContain('Sara'); expect(text).not.toMatch(secret); if (kind === 'json') expect(Object.keys(JSON.parse(text))).toEqual(['app', 'version', 'exported', ...COLS]);
  });
  await test.step('the checksums', async () => {
    expect(await page.evaluate(() => ({ kinds: Object.keys(app.Share.cur().base), same: JSON.stringify(app.Share.cur().base) === JSON.stringify(KinCore.hashArchive(app.archiveData())), toPublish: app.Share.recount(), inMemory: Object.keys(app.ALL) }))).toEqual({ kinds: COLS, same: true, toPublish: 0, inMemory: COLS });
  });
  await ctx.close();
});

test('publishing asks first when more than half of the people are gone, and so does a new link', async ({ browser }) => {
  const { server, ctx, page } = await somebody(browser, { share: true }), versions = () => Object.keys(Object.values(server.ver)[0]).length, box = page.locator('.ov').last();
  const drop = (n) => page.evaluate(async (n) => { for (const id of Object.keys(app.ALL.persons).slice(0, n)) await app.Store.del('person', id); await app.Store.saveNow(); }, n);
  await drop(6); await page.click('#shareBtn'); await page.click('#shPub'); await expect(box.locator('h3')).toHaveText('Publicera utan 6 av 10 personer?'); await expect(box).toContainText('Släng mina ändringar');
  await box.locator('[data-x]').first().click(); await expect(page.locator('#shPub')).toBeEnabled(); expect(versions()).toBe(1);
  await page.click('#shPub'); await box.locator('[data-ok]').click(); await expect(toast(page)).toContainText('Publicerat! Version 2'); expect(versions()).toBe(2);
  await page.evaluate(() => document.querySelectorAll('.ov,.toast').forEach((o) => o.remove())); await drop(2); await page.evaluate(() => app.Share.publish()); expect(versions()).toBe(3); // two of four
  await drop(2); const link = await page.evaluate(() => app.Share.link()), done = page.evaluate(() => app.Share.rekey('edit')); await expect(box.locator('h3')).toHaveText('Publicera utan 2 av 2 personer?');
  await page.keyboard.press('Escape'); expect(await done).toBe(false); expect(versions()).toBe(3); expect(await page.evaluate(() => app.Share.link())).toBe(link);
  await ctx.close();
});

test('somebody who is locked out has nothing left beside the database, except the one who shared the tree', async ({ browser }) => {
  const { server, ctx, page } = await somebody(browser, { share: true }), other = await visitor(browser, server), b = other.page, link = (p) => p.evaluate(() => app.Share.link());
  await b.goto(await link(page)); await ready(b); await b.evaluate(() => { app.Share.st.name = 'Anna'; app.Share.save(); localStorage.setItem(app.Share.lsKey(), JSON.stringify(app.archiveData())); }); // and a reserve from an older version
  await fill(b); await job(b, 'smed'); expect(await beside(b)).toEqual(['klansagan-tree', 'klansagan-tree-reserve']);
  await page.evaluate(() => app.Share.rekey('edit')); await b.evaluate(() => app.Share.pull()); await b.evaluate(() => app.Store.saveNow());
  expect(await b.evaluate(() => [app.Share.readOnly(), JSON.stringify(localStorage).includes('smed')])).toEqual([true, false]); await expect(row(b)).toBeHidden(); // a reader has nothing of their own to lose
  await room(b); await b.goto('about:blank'); await b.goto(await link(page)); await ready(b); await fill(page); await job(page, 'timmerman');
  await b.evaluate(() => app.Share.rekey('edit')); await page.evaluate(() => app.Share.pull()); await room(page); await page.evaluate(() => app.Store.saveNow()); await again(page);
  expect(await page.evaluate(() => app.Share.readOnly())).toBe(true); expect(await look(page)).toMatchObject({ people: 10, sara: '' }); expect(await beside(page)).toEqual(['klansagan-tree-reserve']);
  await page.goto('about:blank'); await page.goto(await link(b)); await ready(page); expect(await look(page)).toMatchObject({ people: 10, sara: 'timmerman' }); expect(await page.evaluate(() => app.Share.readOnly())).toBe(false);
  await ctx.close(); await other.ctx.close();
});

test('a reader without room in the database still has the tree at the next start, and is not told about changes they cannot make', async ({ browser }) => {
  const { server, ctx, page } = await somebody(browser, { share: true }), other = await visitor(browser, server), b = other.page;
  await importExample(b); await fill(b); await b.goto('about:blank'); await b.goto(await page.evaluate(() => app.Share.readLink())); await ready(b);
  expect(await look(b)).toMatchObject({ people: 10 }); await b.reload(); await ready(b); expect(await look(b)).toMatchObject({ people: 10 }); await expect(row(b)).toBeHidden();
  await ctx.close(); await other.ctx.close();
});
