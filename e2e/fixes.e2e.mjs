import { test, expect, fresh } from './fixtures.mjs';

async function family(page) {
  await fresh(page);
  await page.evaluate(async () => {
    const P = (id, given, sex, extra = {}) => app.Store.put({ kind: 'person', id, given, callName: extra.call || '', surname: extra.s || 'Sjöberg', sex, birthDate: extra.b || '', spouseIds: extra.sp || [], fatherId: extra.f || '', motherId: extra.m || '', events: extra.ev || [] });
    await P('an', 'Lars Anders', 'M', { b: '1944', call: 'Anders', sp: ['el'], ev: [{ id: 'e1', type: 'Vigsel', date: '1965-06-12', withId: 'el' }] });
    await P('el', 'Elisabeth', 'K', { b: '1946', s: 'Lundborg', sp: ['an'] });
    await P('maria', 'Maria', 'K', { b: '1969', f: 'an', m: 'el' });
    await P('lena', 'Lena', 'K', { b: '1966', s: 'Rosengren', f: 'an', m: 'el' });
    await P('tommy', 'Tommy', 'M', { b: '1967', f: 'an', m: 'el' });
  });
}

test('initials use the name someone went by', async ({ page }) => {
  await family(page);
  expect(await page.evaluate(() => app.initials(app.P('an')))).toBe('AS');
});

test('an event with a second person shows for both, once', async ({ page }) => {
  await family(page);
  await page.evaluate(() => { location.hash = 'trad'; app.setFocus('el'); app.select('person', 'el'); });
  const ev = page.locator('#panel .ev', { hasText: 'Vigsel' });
  await expect(ev).toHaveCount(1);
  await expect(ev).toContainText('Lars Anders Sjöberg');
  // A copy entered on her side too doesn't make two.
  await page.evaluate(async () => { const p = app.P('el'); await app.Store.put({ ...p, events: [{ id: 'e2', type: 'Vigsel', date: '1965-06-12', withId: 'an' }] }); });
  await expect(page.locator('#panel .ev', { hasText: 'Vigsel' })).toHaveCount(1);
});

test('a date in words does not run into the event beside it', async ({ page }) => {
  await family(page);
  await page.evaluate(async () => { await app.Store.put({ ...app.P('el'), birthDate: 'mellan 1915-05-01 och 1925-06-02' }); location.hash = 'trad'; app.setFocus('el'); app.select('person', 'el'); });
  const width = (row) => page.locator('#panel .ev', { hasText: row }).locator('.d').evaluate((d) => [d.scrollWidth <= d.clientWidth, d.getClientRects()[0].height]);
  expect((await width('Född'))[0]).toBe(true);
  const [fits, height] = await width('Vigsel'); expect(fits).toBe(true); expect(height).toBeLessThan(25); // a plain date stays on one line
});

test('former names are kept, shown and searchable', async ({ page }) => {
  await family(page);
  await page.evaluate(() => { location.hash = 'trad'; app.setFocus('lena'); app.select('person', 'lena'); });
  await page.click('#panel [data-act="edit"]');
  await page.click('#mFNadd');
  await page.locator('.fn-row [data-fn="surname"]').fill('Sjöberg');
  await page.click('.modal [data-ok]');
  expect(await page.evaluate(() => app.P('lena').formerNames)).toEqual([{ given: '', surname: 'Sjöberg', type: 'birth' }]);
  await expect(page.locator('#panel .fname')).toHaveText('f. Sjöberg');
  await page.fill('#q', 'lena sjöberg');
  await expect(page.locator('#qres')).toContainText('Lena Rosengren');
});

/** How far a text stands out from what is behind it, counted as in WCAG: small text needs 4.5. */
const contrast = (text) => text.evaluate((el) => {
  const rgba = (c) => c.match(/[\d.]+/g).map(Number);
  const light = (c) => rgba(c).slice(0, 3).map((v) => v / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)).reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0);
  let behind = el; while (behind.parentElement && rgba(getComputedStyle(behind).backgroundColor)[3] === 0) behind = behind.parentElement;
  const [hi, lo] = [light(getComputedStyle(el).color), light(getComputedStyle(behind).backgroundColor)].sort((a, b) => b - a);
  return (hi + 0.05) / (lo + 0.05);
});

test('what you search for and the names it finds can be read in every theme', async ({ page }) => {
  await family(page);
  await page.fill('#q', 'sjöberg');
  const names = page.locator('#qres .item b');
  await expect(names).toHaveCount(3);
  for (const theme of ['wood', 'light', 'dark']) {
    await page.evaluate((t) => { document.documentElement.dataset.theme = t; }, theme);
    expect.soft(await contrast(page.locator('#q')), `the typed text, ${theme}`).toBeGreaterThan(4.5);
    expect.soft(await contrast(names.first()), `the marked name, ${theme}`).toBeGreaterThan(4.5);
    expect.soft(await contrast(names.last()), `the other names, ${theme}`).toBeGreaterThan(4.5);
  }
});

test('notes typed in the panel survive opening Redigera', async ({ page }) => {
  await family(page);
  await page.evaluate(() => { location.hash = 'trad'; app.select('person', 'maria'); });
  await page.fill('#notes', 'Bodde på Lidingö');
  await page.click('#panel [data-act="edit"]');
  await page.click('.modal [data-ok]');
  expect(await page.evaluate(() => app.P('maria').notes)).toBe('Bodde på Lidingö');
});

test('notes typed in the panel survive the other buttons there', async ({ page }) => {
  await family(page);
  await page.evaluate(async () => {
    await app.Store.put({ kind: 'source', id: 's1', title: 'Påhittad bok', type: 'Övrigt' });
    await app.Store.put({ kind: 'person', id: 'per', given: 'Per', surname: 'Påhittad', sex: 'M', spouseIds: ['maria'] });
    await app.Store.put({ ...app.P('maria'), spouseIds: ['per'], citations: [{ id: 'c1', sourceId: 's1' }], media: [{ url: 'data:audio/webm;base64,AAAA', contentType: 'audio/webm', name: 'röst', caption: 'Röst' }] });
    location.hash = 'trad'; app.select('person', 'maria');
  });
  const maria = () => page.evaluate(() => { const p = app.P('maria'); return [p.notes, p.citations.length, p.spouseIds.length, p.fatherId, p.media.map((m) => m.caption)]; });
  await page.fill('#notes', 'Ett'); await page.click('#panel [data-delcite]'); expect(await maria()).toEqual(['Ett', 0, 1, 'an', ['Röst']]);
  await page.fill('#notes', 'Två'); await page.click('#panel [data-unspouse]'); expect(await maria()).toEqual(['Två', 0, 0, 'an', ['Röst']]);
  await page.fill('#notes', 'Tre'); await page.click('#panel [data-unlink=fatherId]'); expect(await maria()).toEqual(['Tre', 0, 0, '', ['Röst']]);
  await page.fill('#notes', 'Fyra'); await page.click('#panel [data-vedit]'); await page.fill('#veT', 'Maria berättar'); await page.click('.modal [data-ok]'); expect(await maria()).toEqual(['Fyra', 0, 0, '', ['Maria berättar']]);
  await page.fill('#notes', 'Fem'); await page.click('#panel [data-vedit]'); await page.click('#veDel'); await page.click('.modal [data-ok]'); expect(await maria()).toEqual(['Fem', 0, 0, '', []]);
});

test('brothers and sisters spread to both sides of the focus', async ({ page }) => {
  await family(page);
  const x = await page.evaluate(() => { const L = app.treeLayout(app.P('maria'), false); const at = (id) => L.nodes.find((n) => n.data.p && n.data.p.id === id).x; return [at('lena'), at('tommy')]; });
  expect(x[0]).toBeLessThan(0); expect(x[1]).toBeGreaterThan(0);
});
