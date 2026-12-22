import { readFileSync } from 'node:fs';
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

test('after a visit to a tree page both the app and that page open offline', async ({ page, context }) => {
  const shell = await (await page.request.get('/sw.js')).text();
  expect(shell).not.toContain('slakttrad'); // nobody who only uses the app downloads the pages
  await installed(page);
  await page.goto('/slakttrad/vasa/');
  await stored(page, 'Gustav Vasas släktträd');
  await expect.poll(() => page.evaluate(async () => !!await caches.match(document.querySelector('.tree img').src))).toBe(true);
  await context.setOffline(true);
  await page.goto('/');
  await started(page);
  await page.goto('/slakttrad/vasa/');
  await expect(page.locator('h1')).toHaveText('Gustav Vasas släktträd');
  await expect.poll(() => page.locator('.tree img').evaluate((i) => i.naturalWidth)).toBeGreaterThan(0);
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

test('a new version of the app page replaces the stored one', async ({ page, context }) => {
  await installed(page);
  const next = readFileSync('index.html', 'utf8').replace('</head>', '<meta name="test-release" content="next"></head>');
  await context.route((url) => url.pathname === '/', (r) => r.fulfill({ contentType: 'text/html', body: next }));
  await page.goto('/?enkelt');
  await stored(page, 'test-release');
  await context.setOffline(true);
  await context.unrouteAll();
  await page.goto('/');
  await started(page);
  await expect(page.locator('meta[name=test-release]')).toHaveCount(1);
});

test('a picture or film opened by its address is not stored as a page', async ({ page }) => {
  await installed(page);
  await page.goto('/docs/media/og.png');
  await page.goto('/flytt.html');
  await stored(page, MOVE);
  expect(await page.evaluate(async () => !!await caches.match('/docs/media/og.png'))).toBe(false);
});
