import { test, expect } from './fixtures.mjs';

/* What is there before, or without, the app: the text in index.html and the page for unknown addresses. */

test.describe('without JavaScript', () => {
  test.use({ javaScriptEnabled: false });
  test('the front page says what it is and links to the source and the author', async ({ page }) => {
    await page.goto('/');
    const intro = page.locator('.boot-intro');
    await expect(intro.locator('h1')).toContainText('släktträd');
    await expect(intro.locator('a[href="https://github.com/godvig/family-saga"]')).toBeVisible();
    await expect(intro.locator('a[href="https://adamenglund.eu/"]')).toBeVisible();
    const words = (await intro.innerText()).split(/\s+/).filter((w) => /\p{L}/u.test(w)).length;
    expect(words).toBeGreaterThanOrEqual(150);
    expect(words).toBeLessThanOrEqual(200);
  });
});

test('the text in index.html is gone once the app has started', async ({ page }) => {
  await page.goto('/');
  await expect.poll(() => page.evaluate(() => typeof app !== 'undefined' && app.Store.loaded)).toBe(true);
  await expect(page.locator('.boot-intro')).toHaveCount(0);
});

test('an unknown address, however deep, gets a page that leads home and does not load the app', async ({ page }) => {
  // GitHub Pages answers unknown addresses with 404.html; the test server does not.
  await page.route('**/kungar/finns/inte', (r) => r.fulfill({ status: 404, path: '404.html', contentType: 'text/html' }));
  const loaded = [], failed = [];
  page.on('response', (r) => { loaded.push(new URL(r.url()).pathname); if (r.status() >= 400) failed.push(new URL(r.url()).pathname); });
  await page.goto('/kungar/finns/inte');
  await page.evaluate(() => document.fonts.ready);
  await expect(page.locator('meta[name=robots]')).toHaveAttribute('content', 'noindex');
  await expect(page.locator('html')).toHaveAttribute('lang', 'sv');
  expect(loaded.filter((p) => /\.js$|^\/src\//.test(p))).toEqual([]);
  expect(failed).toEqual(['/kungar/finns/inte']); // its own files are found from any depth
  await page.getByRole('link', { name: 'Till startsidan' }).click();
  await expect(page).toHaveURL('/');
});
