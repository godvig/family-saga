import { test, expect } from './fixtures.mjs';

/* The portraits in the example: ordinary pictures with an ordinary address (examples/portraits/). */

const PORTRAITS = '**/examples/portraits/**';
async function open(page, hash = 'exempel', size) {
  await page.goto('/#' + hash);
  await expect.poll(() => page.evaluate(() => typeof app !== 'undefined' && app.ui.treeShown ? app.ui.treeShown.size : 0)).toBeGreaterThan(0);
  if (size) await cards(page, size);
}
const cards = (page, size) => page.evaluate((c) => { app.ui.cardSize = c; app.ui.treeKey = null; app.renderAll(true); }, size);
const card = (page, id) => page.locator(`#treeSvg g.card[data-k="${id}"]`);
const loadedIn = (picture) => picture.evaluate(async (i) => { const im = new Image(); im.src = i.getAttribute('href'); await im.decode(); return [im.naturalWidth, im.naturalHeight]; });

for (const [hash, id] of [['exempel-vasa', 'p_gustav1'], ['exempel-bernadotte', 'p_karl14']]) {
  test(`#${hash} shows a portrait on the card of ${id}`, async ({ page }) => {
    const got = page.waitForResponse((r) => r.url().endsWith(`/examples/portraits/${id}.jpg`));
    await open(page, hash);
    expect((await got).status()).toBe(200);
    const picture = card(page, id).locator('image');
    await expect(picture).toHaveCount(1);
    expect(await loadedIn(picture)).toEqual([300, 400]);
    await expect(card(page, id).locator('.ph-slot')).toHaveCount(0);
  });
}

test('the caption is shown where the app shows captions', async ({ page }) => {
  await open(page);
  await page.evaluate(() => app.select('person', 'p_gustav1'));
  await expect(page.locator('#panel .media .m')).toHaveAttribute('title', /^Gustav Vasa\. .*Public domain\.$/);
  await page.locator('#panel .media .m').click();
  await expect(page.locator('.lightbox #lbCap')).toHaveValue(/^Gustav Vasa\. .*Public domain\.$/);
});

test('without the files every card looks as it does without a portrait, and nothing goes wrong', async ({ page }) => {
  const errors = [], asked = new Set();
  page.on('pageerror', (e) => errors.push(String(e)));
  // the browser itself notes every request that fails; the app must not add anything
  page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(m.text()); });
  await page.route(PORTRAITS, (r) => { asked.add(new URL(r.request().url()).pathname); return r.abort(); });
  await open(page);
  // the same card, once with a portrait that can't be fetched and once without any
  const drawn = (id) => card(page, id).evaluate((c) => c.innerHTML);
  for (const size of ['compact', 'big']) {
    await cards(page, size);
    await expect(page.locator('#treeSvg g.card .ph-slot')).toHaveCount(42);
    await expect(page.locator('#treeSvg image')).toHaveCount(0);
    const failed = await drawn('p_gustav1');
    const kept = await page.evaluate(() => { const p = app.ALL.persons.p_gustav1, m = p.media; p.media = []; app.ui.treeKey = null; app.renderAll(true); return m; });
    expect(await drawn('p_gustav1')).toBe(failed);
    await page.evaluate((m) => { app.ALL.persons.p_gustav1.media = m; }, kept);
  }
  expect(asked.size).toBe(14);
  // the round pictures in the panel and on the person page fall back to the initials too
  await page.evaluate(() => app.select('person', 'p_gustav1'));
  await expect(page.locator('#panel .top .avatar')).toHaveText('GV');
  await page.evaluate(() => app.openCard('p_gustav1'));
  await expect(page.locator('.pc-photo')).toHaveText('GV');
  expect(errors).toEqual([]);
});

test('opening the example stores nothing in the browser: no portrait, no archive', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(() => navigator.serviceWorker.register('sw.js').then(() => navigator.serviceWorker.ready));
  await page.reload();
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller && typeof app !== 'undefined' && app.Store.loaded)).toBe(true);
  const kept = () => page.evaluate(async () => {
    const urls = []; for (const n of await caches.keys()) for (const r of await (await caches.open(n)).keys()) urls.push(new URL(r.url).pathname);
    const db = await new Promise((ok) => { const q = indexedDB.open('klansagan'); q.onsuccess = () => ok(q.result); q.onerror = () => ok(null); });
    const idb = {}; for (const s of db ? [...db.objectStoreNames] : []) idb[s] = await new Promise((ok) => { const q = db.transaction(s).objectStore(s).getAllKeys(); q.onsuccess = () => ok(q.result.map(String)); });
    if (db) db.close();
    return { portraits: urls.filter((u) => u.includes('/examples/portraits/')), local: { ...localStorage }, idb };
  });
  const before = await kept();
  await page.evaluate(() => { location.hash = 'exempel'; });
  await expect(card(page, 'p_gustav1').locator('image')).toHaveCount(1);
  await page.waitForTimeout(1500); // the app saves after a moment, when it saves
  expect(await kept()).toEqual(before);
  expect(before.portraits).toEqual([]);
});
