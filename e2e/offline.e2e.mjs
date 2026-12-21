import { test, expect } from './fixtures.mjs';

/* What the service worker stores when someone opens a page, and what opens without a connection.
   The app only registers it on https, so the tests register it themselves. */

/** Open the app with the service worker in place and everything the app needs in its cache. */
async function installed(page) {
  await page.goto('/');
  await page.evaluate(() => navigator.serviceWorker.register('sw.js').then(() => navigator.serviceWorker.ready));
  await page.reload();
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
  await started(page);
  await expect.poll(() => page.evaluate(async () => {
    const loaded = performance.getEntriesByType('resource').map((r) => r.name), missing = [];
    for (const url of loaded) if (!await caches.match(url)) missing.push(url);
    return loaded.length > 25 ? missing : ['the app has not loaded yet'];
  })).toEqual([]);
}
const started = (page) => expect.poll(() => page.evaluate(() => typeof app !== 'undefined' && app.Store.loaded)).toBe(true);
/** Wait until a page with this text is stored, under whatever address. */
const stored = (page, text) => expect.poll(() => page.evaluate(async (t) => {
  for (const name of await caches.keys()) { const c = await caches.open(name);
    for (const req of await c.keys()) if ((await (await c.match(req)).text()).includes(t)) return true; }
  return false;
}, text)).toBe(true);

const MOVE = 'Flyttar ditt släktarkiv'; // the heading of flytt.html

test('the app starts offline after another page was the last one opened', async ({ page, context }) => {
  await installed(page);
  await page.goto('/flytt.html');
  await stored(page, MOVE);
  await context.setOffline(true);
  for (const address of ['/', '/index.html', '/?enkelt']) {
    await page.goto(address);
    await started(page);
    await expect(page.locator('#view h1')).toBeVisible();
  }
});

test('offline, a page opened before shows itself and one never opened does not show the app', async ({ page, context }) => {
  await installed(page);
  await page.goto('/flytt.html?from=mail');
  await stored(page, MOVE);
  await context.setOffline(true);
  await page.goto('/flytt.html');
  await expect(page.locator('h1')).toHaveText(MOVE + '…');
  await expect(page.goto('/move/old-address/')).rejects.toThrow(/net::ERR_/);
});

test('an error from the server is not stored as the app', async ({ page, context }) => {
  await installed(page);
  await context.route((url) => url.pathname === '/', (r) => r.fulfill({ status: 503, contentType: 'text/html', body: '<h1>Try again later</h1>' }));
  await page.goto('/');
  await expect(page.locator('h1')).toHaveText('Try again later');
  await context.setOffline(true);
  await context.unrouteAll();
  await page.goto('/');
  await started(page);
});
