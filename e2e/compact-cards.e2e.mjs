import { test, expect, fresh, importExample } from './fixtures.mjs';
import { partnerFamily, wideFamily } from './family.mjs';
import { closeVerticals, crossings, jogs, layoutIn, longCouples, overlaps, underLines } from './lines.mjs';

/* The fourth card format, Kompakta: upright, narrow cards (synthetic people only). Desktop and phone. */
const bg = (page) => page.locator('#treeSvg g.card rect.bg').first();
const size = async (page) => { const r = bg(page); return [+(await r.getAttribute('width')), +(await r.getAttribute('height'))]; };
async function choose(page, value) {
  if (await page.locator('#tSize').isHidden()) await page.click('#tOpts'); // the phone folds the tree's options
  await page.selectOption('#tSize', value);
}

test('the card choice has four formats, keeps the old measures and is remembered', async ({ page }) => {
  await importExample(page);
  await page.evaluate(() => { location.hash = 'trad'; });
  await expect(page.locator('#treeSvg g.card').first()).toBeVisible();
  expect(await page.locator('#tSize option').evaluateAll((os) => os.map((o) => o.textContent))).toEqual(['Auto', 'Stora', 'Små', 'Kompakta']);
  // Auto: ten people are few, so big cards, as before
  expect(await size(page)).toEqual([224, 100]);
  await choose(page, 'big'); expect(await size(page)).toEqual([224, 100]);
  await choose(page, 'small'); expect(await size(page)).toEqual([156, 74]);
  await choose(page, 'compact');
  await expect.poll(() => size(page)).toEqual([104, 124]);
  await expect(page.locator('#treeSvg')).toHaveClass(/compact/);
  // remembered in this browser
  await page.reload();
  await page.evaluate(() => { location.hash = 'trad'; });
  await expect(page.locator('#treeSvg g.card').first()).toBeVisible();
  await expect(page.locator('#tSize')).toHaveValue('compact');
  expect(await size(page)).toEqual([104, 124]);
  expect(await page.evaluate(() => localStorage.getItem('sa-cards'))).toBe('compact');
});

test('compact cards: the test family\'s names are not cut, given names and surname on a line each', async ({ page }) => {
  await importExample(page);
  await page.evaluate(() => { app.ui.cardSize = 'compact'; app.ui.ancGen = 3; app.ui.descGen = 2; app.ui.kinDeg = 2; app.ui.treeKey = null; location.hash = 'trad'; app.renderAll(true); });
  await expect(page.locator('#treeSvg.compact g.card').first()).toBeVisible();
  const names = await page.locator('#treeSvg g.card text.nm').evaluateAll((ts) => ts.map((t) => ({
    lines: [...t.querySelectorAll('tspan')].map((s) => s.textContent),
    full: t.querySelector('title').textContent,
    size: parseFloat(getComputedStyle(t).fontSize),
    wide: Math.max(...[...t.querySelectorAll('tspan')].map((s) => s.getComputedTextLength())),
  })));
  expect(names.length).toBeGreaterThan(5);
  for (const n of names) {
    expect(n.lines.join(' '), n.full).toBe(n.full);
    expect(n.lines.join(''), n.full).not.toContain('…');
    expect(n.lines.length).toBeLessThanOrEqual(2);
    expect(n.size).toBeGreaterThanOrEqual(11.5);
    expect(n.wide, n.full).toBeLessThanOrEqual(104 - 8);
  }
  for (const want of ['Persdotter', 'Lindqvist']) expect(names.some((n) => n.lines[1] === want), want).toBe(true);
  // a too long name is cut with an ellipsis, and the whole name is in the title
  await page.evaluate(async () => { const p = app.P(Object.keys(app.ALL.persons)[0]); await app.Store.put({ ...p, surname: 'Gustavsdotter-Stjernspetz af Långnamn' }); });
  const cut = await page.locator('#treeSvg g.card text.nm').evaluateAll((ts) => ts.map((t) => ({ text: [...t.querySelectorAll('tspan')].map((s) => s.textContent).join(' '), title: t.querySelector('title').textContent })).find((x) => x.title.includes('Långnamn')));
  expect(cut.text).toContain('…');
  // Gustavsdotter fits on its own
  expect(await page.evaluate(() => { const c = document.createElement('canvas').getContext('2d'); c.font = '600 11.5px "IBM Plex Sans", system-ui, sans-serif'; return c.measureText('Gustavsdotter').width; })).toBeLessThanOrEqual(96);
});

test('compact cards: the placeholders say "+ far" and "+ mor", the badges fit, the photo slot works', async ({ page }) => {
  await importExample(page);
  await page.evaluate(() => { app.ui.cardSize = 'compact'; app.ui.ancGen = 3; app.ui.treeKey = null; location.hash = 'trad'; app.renderAll(true); });
  await expect(page.locator('#treeSvg.compact g.card').first()).toBeVisible();
  const ghosts = await page.locator('#treeSvg g.ghost text').allTextContents();
  expect(ghosts.length).toBeGreaterThan(0);
  for (const t of ghosts) expect(['+ far', '+ mor']).toContain(t);
  // no "+ bild" text in this format, but a click on the empty photo still asks for a picture
  expect(await page.locator('#treeSvg g.card .ph-slot text.add').count()).toBe(0);
  await expect(page.locator('#treeSvg g.card .ph-slot.can').first()).toBeVisible();
  // the badges stay inside the card and clear of the name and the years
  const inside = await page.locator('#treeSvg g.card').evaluateAll((cs) => cs.every((c) => {
    const box = c.querySelector('rect.bg').getBBox();
    return [...c.querySelectorAll('circle, g.eye, g.qbadge')].every((b) => { const r = b.getBBox(), m = b.transform?.baseVal?.consolidate?.()?.matrix;
      const x = r.x + (m ? m.e : 0), y = r.y + (m ? m.f : 0); return x >= box.x && y >= box.y && x + r.width <= box.x + box.width && y + r.height <= box.y + box.height; });
  }));
  expect(inside).toBe(true);
});

test('compact cards in a wide family: no overlaps, crossings or cards under lines; partners one step apart', async ({ page }) => {
  await fresh(page);
  const step = 104 + 12;
  for (const [fam, focus, o] of [[wideFamily(), 'Stamfar', { desc: 2 }], [wideFamily(), 'Sonson1', { anc: 2, kin: 2 }], [partnerFamily(), 'Mannen', { kin: 1 }], [partnerFamily(), 'SenBarn', { anc: 1, kin: 1 }]]) {
    const L = await layoutIn(page, fam, focus, { ...o, cards: 'compact' });
    const what = focus + ' ' + JSON.stringify(o);
    expect(L.dims.CW, what).toBe(104);
    expect(overlaps(L), what).toEqual([]); expect(underLines(L), what).toEqual([]); expect(crossings(L), what).toEqual([]);
    expect(closeVerticals(L), what).toEqual([]); expect(jogs(L), what).toEqual([]); expect(longCouples(L), what).toEqual([]);
    const x = (id) => L.nodes.find((n) => n.id === id)?.x;
    if (focus === 'Stamfar') { expect(x('Stamfar') - x('Första')).toBe(step); expect(x('Andra') - x('Stamfar')).toBe(step); }
    if (focus === 'Mannen') for (const [a, b] of [['Tidig', 'Mannen'], ['Mannen', 'Sen'], ['Sen', 'Barnlös']]) expect(x(b) - x(a), a + ' → ' + b).toBe(step);
  }
});
