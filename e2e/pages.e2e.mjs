import { existsSync, readFileSync } from 'node:fs';
import { test, expect } from './fixtures.mjs';
import { PAGES, block, blocks, readTree, regentList } from '../scripts/pages.mjs';

/* What is there before, or without, the app: the text in index.html, the page for unknown addresses and the
   pages under /slakttrad/. */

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

/* ---------- /slakttrad/: the example's two trees as pages of their own ---------- */
const SITE = 'https://xn--slktsagan-w2a.se';
const TREES = [
  { path: '/slakttrad/bernadotte/', name: 'bernadotte', focus: 'p_karl14', people: 19, person: 'Karl XIV Johan', image: 'bernadotte-slakttrad.webp', portraits: 8, parents: ['Oscar II', 'son till Oscar I och Josefina av Leuchtenberg'] },
  { path: '/slakttrad/vasa/', name: 'vasa', focus: 'p_gustav1', people: 42, person: 'Gustav Vasa', image: 'gustav-vasa-slakttrad.webp', portraits: 14, parents: ['Anna Gustavsdotter Vasa', 'dotter till Gustav Vasa och Margareta Leijonhufvud'] },
];
const PATHS = ['/slakttrad/', ...TREES.map((t) => t.path)];
const fileOf = (path) => readFileSync(`.${path}index.html`, 'utf8');
const wordsIn = (text) => text.split(/\s+/).filter((w) => /[\p{L}\d]/u.test(w)).length;

for (const path of PATHS) {
  test(`${path} is a light page of its own, readable without the app`, async ({ page }) => {
    const asked = [], failed = [], errors = [];
    page.on('request', (r) => asked.push(new URL(r.url())));
    page.on('response', (r) => { if (r.status() >= 400) failed.push(r.url()); });
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    page.on('pageerror', (e) => errors.push(String(e)));
    expect((await page.goto(path)).status()).toBe(200);
    await page.evaluate(() => document.fonts.ready);
    await expect(page.locator('h1')).toHaveCount(1);
    await expect(page.locator('h1')).toContainText(/släktträd/i);
    await expect(page.locator('html')).toHaveAttribute('lang', 'sv');
    await expect(page.locator('link[rel=canonical]')).toHaveAttribute('href', SITE + path);
    await expect(page.locator('meta[property="og:url"]')).toHaveAttribute('content', SITE + path);
    await expect(page.locator('meta[property="og:image"]')).toHaveAttribute('content', SITE + '/docs/media/og.png');
    expect((await page.title()).length).toBeLessThanOrEqual(60);
    const description = await page.locator('meta[name=description]').getAttribute('content');
    expect(description.length).toBeGreaterThan(70);
    expect(description.length).toBeLessThanOrEqual(155);
    for (const img of await page.locator('img').all()) {
      const m = await img.evaluate((i) => ({ width: i.naturalWidth, density: i.naturalWidth / +i.getAttribute('width'), ratio: (i.naturalWidth / i.naturalHeight) / (i.getAttribute('width') / i.getAttribute('height')), alt: i.alt }));
      expect(m.width).toBeGreaterThan(0);
      expect(m.density).toBe(2);
      expect(m.ratio).toBeCloseTo(1, 2);
      expect(m.alt.length).toBeGreaterThan(20);
    }
    expect(errors).toEqual([]);
    expect(failed).toEqual([]);
    expect(asked.filter((u) => u.origin !== new URL(page.url()).origin).map(String)).toEqual([]);
    expect(asked.map((u) => u.pathname).filter((p) => /\.m?js$|^\/src\//.test(p))).toEqual([]);
    // on a phone the tree scrolls in its own frame, the page does not
    await page.setViewportSize({ width: 360, height: 740 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(360);
  });
}

for (const t of TREES) {
  test(`${t.path} shows its tree as a picture and as text`, async ({ page }) => {
    await page.goto(t.path);
    const img = page.locator('.tree img');
    expect(new URL(await img.evaluate((i) => i.src)).pathname).toBe(t.path + t.image);
    await expect(page.getByRole('link', { name: 'Öppna bilden i full storlek' })).toHaveAttribute('href', await img.getAttribute('src'));
    await expect(page.locator('.people li b', { hasText: new RegExp(`^${t.person}$`) })).toHaveCount(1);
    await expect(page.locator('.people h3')).not.toHaveCount(0);
    await expect(page.getByRole('heading', { name: 'Källor', exact: true })).toBeVisible();
    await expect(page.locator('.sources a')).not.toHaveCount(0);
    await expect(page.getByRole('heading', { name: 'Bildkällor' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Bildkällor' })).toHaveId('bildkallor'); // the example bar in the app links here
    await expect(page.locator('.pictures li')).toHaveCount(t.portraits);
    await expect(page.locator('.pictures li', { hasText: 'Public domain.' }).locator('a[href^="https://commons.wikimedia.org/wiki/File:"]')).toHaveCount(t.portraits);
    const [child, of] = t.parents;
    await expect(page.locator('.people li', { has: page.locator('b', { hasText: new RegExp(`^${child}$`) }) })).toContainText(of);
    const words = wordsIn(await page.locator('.intro').allInnerTexts().then((a) => a.join(' ')));
    expect(words).toBeGreaterThanOrEqual(200);
    expect(words).toBeLessThanOrEqual(350);
    expect([3, 4]).toContain(await page.locator('.faq h3').count());
    const data = await page.locator('script').evaluateAll((s) => s.map((x) => [x.type, JSON.parse(x.textContent)]));
    expect(data.map(([type, d]) => [type, d['@type']])).toEqual([['application/ld+json', 'BreadcrumbList']]);
    expect(data[0][1].itemListElement.map((i) => i.item)).toEqual([SITE + '/', SITE + '/slakttrad/', SITE + t.path]);
    await expect(page.locator('nav.crumbs a')).toHaveCount(2);
    for (const other of TREES) if (other !== t) await expect(page.locator(`main a[href="${other.path}"]`)).not.toHaveCount(0);
  });

  test(`${t.path} does not jump when the picture arrives`, async ({ page }) => {
    let send; const wait = new Promise((r) => { send = r; });
    await page.route('**/slakttrad/**/*.webp*', async (r) => { await wait; await r.continue(); });
    await page.goto(t.path, { waitUntil: 'domcontentloaded' });
    await page.evaluate(() => document.fonts.ready);
    const top = () => page.locator('.faq').evaluate((e) => e.getBoundingClientRect().top + scrollY);
    const before = await top();
    send();
    await expect.poll(() => page.locator('.tree img').evaluate((i) => i.naturalWidth)).toBeGreaterThan(0);
    expect(await top()).toBe(before);
  });

  test(`${t.path} hardly moves on a phone when the fonts arrive`, async ({ page }) => {
    await page.route('**/*.woff2', async (r) => { await new Promise((ok) => setTimeout(ok, 400)); await r.continue(); });
    for (const width of [320, 360, 375, 412]) {
      await page.setViewportSize({ width, height: 740 });
      await page.goto(t.path);
      await page.evaluate(() => document.fonts.ready);
      const moved = await page.evaluate(() => new Promise((done) => { let sum = 0; const o = new PerformanceObserver((l) => { for (const e of l.getEntries()) sum += e.value; });
        o.observe({ type: 'layout-shift', buffered: true }); setTimeout(() => done(sum), 200); }));
      expect(moved, `at ${width} px`).toBeLessThan(0.1);
      await expect(page.locator('nav.crumbs li')).toHaveCount(3);
      await page.goto('about:blank');
    }
  });

  test(`${t.path} prints the whole tree`, async ({ page }) => {
    await page.setViewportSize({ width: 718, height: 1000 }); // A4 with 1 cm margins
    await page.goto(t.path);
    await page.emulateMedia({ media: 'print' });
    const m = await page.locator('.tree img').evaluate((i) => { const r = i.getBoundingClientRect(), f = i.parentNode.getBoundingClientRect(); return { inside: r.left >= f.left - 1 && r.right <= f.right + 1, height: r.height, ratio: r.width / r.height - i.naturalWidth / i.naturalHeight }; });
    expect(m.inside).toBe(true);
    expect(m.height).toBeLessThan(1000);
    expect(Math.abs(m.ratio)).toBeLessThan(0.02);
  });

  test(`${t.path} leads into the same tree in the app, and to a tree of one's own`, async ({ page }) => {
    await page.goto(t.path);
    await page.getByRole('link', { name: 'Öppna trädet i Släktsagan' }).click();
    await expect.poll(() => page.evaluate(() => typeof app !== 'undefined' && app.ui.treeShown ? [app.ui.focus, app.ui.treeShown.size] : null)).toEqual([t.focus, t.people]);
    await page.goto(t.path);
    await expect(page.getByRole('link', { name: 'Gör ditt eget släktträd' })).toHaveAttribute('href', '/');
  });

  test(`${t.path} is made from the example as it is now (if not: npm run pages)`, async ({ page }) => {
    const tree = await readTree(page, t.name), html = fileOf(t.path), made = blocks(tree);
    expect(tree.count).toBe(t.people);
    expect(html).toContain(`data-example="${tree.fingerprint}"`);
    for (const name of ['people', 'sources', 'portraits']) expect(block(html, name)).toBe(made[name]);
    expect(fileOf('/slakttrad/')).toContain(`data-example="${tree.fingerprint}"`);
    expect(block(fileOf('/slakttrad/'), 'regents')).toBe(regentList(tree.regents));
  });
}

test('the fingerprint notices a change in the example, but not a new day', async ({ page }) => {
  const now = (await readTree(page, 'vasa')).fingerprint;
  await page.clock.setFixedTime(new Date('2031-02-03T04:05:06Z'));
  expect((await readTree(page, 'vasa')).fingerprint).toBe(now);
  expect((await readTree(page, 'bernadotte')).fingerprint).not.toBe(now);
  await page.route('**/src/app/demo.js*', (r) => r.fulfill({ contentType: 'text/javascript', body: readFileSync('src/app/demo.js', 'utf8').replace("'1496-05-12'", "'1495-05-12'") }));
  expect((await readTree(page, 'vasa')).fingerprint).not.toBe(now);
});

test('the overview tells how the houses hang together and leads to both trees', async ({ page }) => {
  await page.goto('/slakttrad/');
  const words = wordsIn(await page.locator('.intro').allInnerTexts().then((a) => a.join(' ')));
  expect(words).toBeGreaterThanOrEqual(150);
  expect(words).toBeLessThanOrEqual(250);
  for (const t of TREES) {
    const card = page.locator(`a[href="${t.path}"]`, { has: page.locator('img') });
    await expect(card).toBeVisible();
    const src = await card.locator('img').evaluate((i) => new URL(i.src).pathname);
    expect(src).not.toContain(t.image); // a small file of its own
  }
  const regents = (await page.locator('.regents li').allInnerTexts()).map((t) => /^(.*) (\d{4})–(\d{4})?$/.exec(t).slice(1));
  expect(regents).toHaveLength(25);
  expect(regents.map((r) => +r[1])).toEqual(regents.map((r) => +r[1]).sort((a, b) => a - b));
  expect([regents[0], regents[24]]).toEqual([['Gustav Vasa', '1523', '1560'], ['Carl XVI Gustaf', '1973', undefined]]);
  expect(regents.filter((r) => /, kung av Polen$/.test(r[0]))).toHaveLength(2);
});

test('every year in the hand-written text is in the example', async ({ page }) => {
  await page.goto('/');
  await expect.poll(() => page.evaluate(() => typeof app !== 'undefined' && app.Store.loaded)).toBe(true);
  const data = await page.evaluate(() => JSON.stringify(app.demoData(), (k, v) => (k === 'createdAt' ? undefined : v)));
  const known = new Set(data.match(/\d{4}/g));
  for (const path of PATHS) {
    let html = fileOf(path);
    for (const name of Object.keys(PAGES).flatMap((n) => ['preview-' + n]).concat('tree', 'people', 'sources', 'portraits', 'regents')) html = html.replace(block(html, name) || '\0', '');
    const text = html.replace(/<(style|script)[\s\S]*?<\/\1>/g, '').replace(/https?:[^"\s]+/g, '').replace(/\?v=\d+/g, '');
    const years = text.match(/(?<!\d)1\d{3}(?!\d)|(?<!\d)20\d{2}(?!\d)/g).filter((y) => y !== '1200'); // 1200: the width of og:image
    expect(years.length).toBeGreaterThan(4);
    expect(years.filter((y) => !known.has(y))).toEqual([]);
  }
});

test('the pages are in the sitemap and linked from the front page, the start page and Om', async ({ page, browser }) => {
  const map = readFileSync('sitemap.xml', 'utf8');
  for (const path of ['/', ...PATHS]) expect(map).toMatch(new RegExp(`<loc>${SITE}${path}</loc><lastmod>20\\d\\d-\\d\\d-\\d\\d</lastmod>`));
  for (const path of PATHS) expect(existsSync(`.${path}index.html`)).toBe(true);
  const plain = await (await browser.newContext({ javaScriptEnabled: false })).newPage();
  await plain.goto(new URL('/', test.info().project.use.baseURL).href);
  await plain.locator('.boot-intro a[href="slakttrad/"]').click();
  await expect(plain).toHaveURL('/slakttrad/');
  await plain.context().close();
  for (const hash of ['start', 'om']) {
    await page.goto('/#' + hash);
    await page.locator('#view a[href="slakttrad/"]').click();
    await expect(page).toHaveURL('/slakttrad/');
  }
});
