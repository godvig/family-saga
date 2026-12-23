import { test, expect, fresh } from './fixtures.mjs';
import { family } from './family.mjs';

/* A tree too wide for the screen opens at the smallest readable scale. The person it is built around is then in sight,
   the whole card, clear of the toolbar on top and the buttons in the lower right corner. */
const at = (page) => page.evaluate(() => {
  const tree = document.querySelector('#treeSvg').getBoundingClientRect(), box = (sel) => { const r = document.querySelector(sel).getBoundingClientRect(); return { left: r.left - tree.left, top: r.top - tree.top, right: r.right - tree.left, bottom: r.bottom - tree.top }; };
  return { width: tree.width, height: tree.height, card: box('#treeSvg g.card.focus .bg'), tools: box('.tree-tools'), acts: box('.tree-acts') };
});
async function inSight(page, scale) {
  await expect.poll(() => page.evaluate(() => { const c = document.querySelector('#treeSvg g.card'); return c && +c.getScreenCTM().a.toFixed(3); })).toBe(scale); // drawn, and the first view set
  const v = await at(page), near = 15.5; // 16 px, less what the frame's rounding may take
  expect(v.card.left).toBeGreaterThanOrEqual(near);
  expect(v.card.right).toBeLessThanOrEqual(v.width - near);
  expect(v.card.top).toBeGreaterThanOrEqual(v.tools.bottom + near);
  expect(v.card.bottom).toBeLessThanOrEqual(v.height - near);
  expect(v.card.right <= v.acts.left || v.card.bottom <= v.acts.top).toBe(true);
  return v;
}
async function own(page) {
  await fresh(page);
  await page.evaluate(async (f) => { await app.Store.putMany(f.persons); app.setFocus(f.me); Object.assign(app.ui, { ancGen: 3, descGen: 2, kinDeg: 3, cardSize: 'big' }); }, (({ persons, me }) => ({ persons, me }))(family()));
}

for (const viewport of [{ width: 390, height: 844 }, { width: 1440, height: 900 }]) {
  test.describe(`${viewport.width} px wide`, () => {
    test.use({ viewport });
    for (const view of ['vasa', 'bernadotte']) {
      test(`the example's view ${view} opens with its focus person in sight`, async ({ page }) => {
        await page.goto('/#exempel-' + view);
        await inSight(page, 0.6);
      });
    }
    test('a wide tree of one\'s own opens with its focus person in sight, in simple mode too', async ({ page }) => {
      await own(page);
      await page.evaluate(() => { location.hash = 'trad'; });
      await inSight(page, 0.6);
      await page.evaluate(() => { app.applySimple(true); app.ui.treeKey = null; app.renderAll(true); });
      await inSight(page, 0.85);
    });
    test('"Visa hela" and a link to a person place the tree as before', async ({ page }) => {
      await own(page);
      await page.evaluate(() => { location.hash = 'trad'; });
      await inSight(page, 0.6);
      await page.evaluate(() => { app.ui.treeKey = null; app.ui.treeFitAll = true; app.renderAll(true); });
      const all = () => page.evaluate(() => { const t = document.querySelector('#treeSvg').getBoundingClientRect(); return [...document.querySelectorAll('#treeSvg g.card .bg')].every((c) => { const r = c.getBoundingClientRect(); return r.left >= t.left && r.right <= t.right && r.bottom <= t.bottom; }); });
      await expect.poll(all).toBe(true);
      // the person in the link is in the middle, whoever the tree is built around
      const id = await page.evaluate(() => {
        const id = [...app.ui.treePos.keys()].find((k) => k !== app.ui.focus && !app.P(k).fatherId);
        app.ui.treeKey = null; app.ui.treeCenter = id; app.renderAll(true);
        return id;
      });
      const off = () => page.evaluate((id) => {
        const svg = document.querySelector('#treeSvg').getBoundingClientRect(), r = document.querySelector(`#treeSvg g.card[data-k="${id}"] .bg`).getBoundingClientRect(), acts = document.querySelector('.tree-acts').offsetWidth + 14;
        return [(r.left + r.right) / 2 - svg.left - (svg.width - acts) / 2, (r.top + r.bottom) / 2 - svg.top - (svg.height + 50) / 2].map((x) => Math.round(x) || 0);
      }, id);
      await expect.poll(off).toEqual([0, 0]);
    });
  });
}
