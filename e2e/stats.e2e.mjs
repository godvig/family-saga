import { test, expect, importExample } from './fixtures.mjs';

/* The visit count (src/app/stats.js): only the presentation page and the example link, only a fixed
   path, never for share links, ?p=, an existing archive or a host that isn't listed. */
const ENDPOINT = 'https://slaktsagan.goatcounter.com/count';

/** Serve config.js with localhost as a counted host, and record every hit instead of sending it. */
async function counted(page, { hosts = ['localhost'], block = false } = {}) {
  const hits = [];
  await page.route('**/src/config.js*', (route) => route.fulfill({
    contentType: 'application/javascript',
    body: `window.KLANSAGAN_CONFIG={supabaseUrl:'',supabaseKey:'',statsEndpoint:${JSON.stringify(ENDPOINT)},statsHosts:${JSON.stringify(hosts)}};`,
  }));
  await page.route('**/slaktsagan.goatcounter.com/**', (route) => {
    hits.push(new URL(route.request().url()));
    return block ? route.abort() : route.fulfill({ status: 204, body: '' });
  });
  return hits;
}
const settle = (page) => page.waitForTimeout(800);

test('a first visit to the presentation page counts once, with only the fixed path', async ({ page }) => {
  const hits = await counted(page);
  await page.goto('/?enkelt');
  await expect(page.locator('#view')).toContainText('Välj hur du vill börja');
  await page.evaluate(() => { location.hash = 'personer'; });
  await page.evaluate(() => { location.hash = 'start'; });
  await settle(page);
  expect(hits).toHaveLength(1);
  const q = Object.fromEntries(hits[0].searchParams);
  expect(q.p).toBe('/');
  expect(Object.keys(q).sort()).toEqual(expect.arrayContaining(['p', 'rnd']));
  for (const k of Object.keys(q)) expect(['p', 'r', 'b', 'rnd']).toContain(k);
  expect(hits[0].search).not.toContain('enkelt');
});

for (const hash of ['exempel', 'exempel-bernadotte']) {
  test(`the example from a link counts as /exempel: #${hash}`, async ({ page }) => {
    const hits = await counted(page);
    await page.goto('/#' + hash);
    await expect.poll(() => page.evaluate(() => Object.keys(app.ALL.persons).length)).toBeGreaterThan(30);
    await settle(page);
    expect(hits.map((h) => h.searchParams.get('p'))).toEqual(['/exempel']);
  });
}

for (const address of ['/#visa-00000000-0000-0000-0000-000000000000.abc', '/#dela-00000000-0000-0000-0000-000000000000.abc', '/?p=fictional-person#visa-x', '/?utm_source=x']) {
  test(`nothing is counted for ${address.slice(0, 12)}…`, async ({ page }) => {
    const hits = await counted(page);
    await page.goto(address);
    await expect(page.locator('#view')).not.toContainText('Laddar');
    await settle(page);
    expect(hits).toHaveLength(0);
  });
}

test('nothing is counted for a share link that shows the presentation page because it could not be opened', async ({ page }) => {
  const hits = await counted(page); // sharing is off in that config.js
  await page.goto('/#visa-11111111-1111-4111-8111-111111111111.' + 'A'.repeat(43));
  await expect(page.locator('.toast')).toHaveText('Kunde inte öppna det delade trädet: delning är inte påslagen på den här sidan.');
  await expect(page.locator('#view')).toContainText('Välj hur du vill börja');
  await settle(page);
  expect(hits).toHaveLength(0);
});

test('nothing is counted when the browser already has an archive', async ({ page }) => {
  const hits = await counted(page);
  await importExample(page);
  hits.length = 0;
  await page.goto('/');
  await expect(page.locator('#view')).not.toContainText('Laddar');
  await page.goto('/#exempel');
  await expect.poll(() => page.evaluate(() => Object.keys(app.ALL.persons).length)).toBeGreaterThan(30);
  await settle(page);
  expect(hits).toHaveLength(0);
});

test('nothing is counted on a host that is not listed', async ({ page }) => {
  const hits = await counted(page, { hosts: ['xn--slktsagan-w2a.se'] });
  await page.goto('/');
  await expect(page.locator('#view')).toContainText('Välj hur du vill börja');
  await settle(page);
  expect(hits).toHaveLength(0);
});

test('a blocked endpoint leaves no error and the app starts as usual', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !/goatcounter|ERR_FAILED|Failed to load resource/i.test(m.text())) errors.push(m.text()); });
  const hits = await counted(page, { block: true });
  await page.goto('/');
  await expect(page.locator('#view')).toContainText('Välj hur du vill börja');
  await settle(page);
  expect(hits).toHaveLength(1);
  expect(errors).toEqual([]);
});
