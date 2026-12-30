import { test, expect, fresh, importExample, jpeg } from './fixtures.mjs';

/* The picture on a tree card. In a tree of one's own an empty one asks for a picture. In the example it is part of
   the card like the rest, empty or a portrait: a click or a tap selects the person. Runs with a mouse and on a phone. */

const EMPTY = '.ph-slot', PORTRAIT = 'image';
/** A card with an empty picture (or a portrait) in plain view, not the one the tree is built around, and the middle of that picture. */
const slot = (page, what = EMPTY) => page.evaluate((what) => {
  for (const c of document.querySelectorAll('#treeSvg g.card:not(.focus)')) {
    const s = c.querySelector(what); if (!s) continue;
    const r = s.getBoundingClientRect(), x = r.x + r.width / 2, y = r.y + r.height / 2, hit = document.elementFromPoint(x, y);
    if (hit && hit.closest(what) && hit.closest('g.card') === c) return { id: c.dataset.k, x, y };
  }
  return null;
}, what);
/** The tree has stopped moving and there is a picture to press. */
async function steadySlot(page, what) {
  let last = '';
  await expect.poll(async () => { const s = JSON.stringify(await slot(page, what)), same = s !== 'null' && s === last; last = s; return same; }, { intervals: [300] }).toBe(true);
  return JSON.parse(last);
}
const press = (page, s, isMobile) => (isMobile ? page.touchscreen.tap(s.x, s.y) : page.mouse.click(s.x, s.y));
const setCards = (page, size) => page.evaluate((c) => { app.ui.cardSize = c; app.ui.treeKey = null; app.renderAll(true); }, size);
const invites = (page) => page.evaluate(() => ({
  can: document.querySelectorAll('#treeSvg .ph-slot.can').length,
  plus: document.querySelectorAll('#treeSvg .ph-slot .add').length,
  tips: [...document.querySelectorAll('#treeSvg title')].filter((t) => t.textContent === 'Lägg till en bild').length,
  slots: document.querySelectorAll('#treeSvg .ph-slot').length,
  initials: [...document.querySelectorAll('#treeSvg .ph-slot .ini')].filter((t) => t.textContent.trim()).length,
}));

for (const [hash, people, portraits] of [['exempel', 42, 14], ['exempel-bernadotte', 19, 8]]) for (const size of ['auto', 'compact', 'big']) {
  test(`#${hash}, ${size} cards: the picture, empty or not, selects the person and never asks for a file`, async ({ page, isMobile }) => {
    let asked = 0; page.on('filechooser', () => { asked++; });
    await page.goto('/#' + hash);
    await expect.poll(() => page.evaluate(() => typeof app !== 'undefined' && app.ui.treeShown ? app.ui.treeShown.size : 0)).toBe(people);
    if (size !== 'auto') await setCards(page, size);
    expect(await page.evaluate(() => document.querySelector('#treeSvg').classList.contains('compact'))).toBe(size === 'auto' ? people > 40 : size === 'compact');
    expect(await invites(page)).toEqual({ can: 0, plus: 0, tips: 0, slots: people - portraits, initials: people - portraits });
    for (const what of [EMPTY, PORTRAIT]) {
      const s = await steadySlot(page, what);
      await press(page, s, isMobile);
      await expect.poll(() => page.evaluate(() => [app.ui.sel && app.ui.sel.id, app.ui.focus])).toEqual([s.id, s.id]);
      await page.waitForTimeout(300);
      await page.evaluate((hash) => { app.select(null); location.hash = hash; }, hash); // back to the view, to press the other kind
      await expect.poll(() => page.evaluate(() => app.ui.treeShown.size)).toBe(people);
    }
    expect(asked).toBe(0);
  });
}

test('a picture can still be added from the person panel in the example', async ({ page }) => {
  await page.goto('/#exempel');
  await expect.poll(() => page.evaluate(() => typeof app !== 'undefined' && app.ui.treeShown ? app.ui.treeShown.size : 0)).toBe(42);
  await page.evaluate(() => app.select('person', 'p_sofia'));
  await page.locator('#uplAv').setInputFiles({ name: 'bild.jpg', mimeType: 'image/jpeg', buffer: Buffer.from((await jpeg(page)).split(',')[1], 'base64') });
  await expect.poll(() => page.evaluate(() => (app.P('p_sofia').media || []).length), { timeout: 15000 }).toBe(1);
  await expect(page.locator('#treeSvg g.card[data-k="p_sofia"] image')).toHaveCount(1);
});

for (const size of ['compact', 'big']) {
  test(`a tree of one's own, ${size} cards: the empty picture asks for a picture, also after a look at the example`, async ({ page, isMobile }) => {
    page.on('filechooser', () => {}); // from the start: turned on only just before the press, it can come too late, and the browser calls the picker off
    await fresh(page);
    await importExample(page);
    await page.evaluate(() => { location.hash = 'trad'; });
    await setCards(page, size);
    const asks = async () => {
      const seen = await invites(page);
      expect(seen.slots).toBeGreaterThan(1);
      expect([seen.can, seen.tips, seen.plus]).toEqual([seen.slots, seen.slots, size === 'big' ? seen.slots : 0]);
      const s = await steadySlot(page), focus = await page.evaluate(() => app.ui.focus), chooser = page.waitForEvent('filechooser');
      await press(page, s, isMobile);
      expect((await chooser).isMultiple()).toBe(true);
      expect(await page.evaluate(() => app.ui.focus)).toBe(focus);
    };
    await asks();
    await page.evaluate(() => { location.hash = 'exempel'; });
    await expect.poll(() => invites(page).then((i) => [i.slots, i.can])).toEqual([42 - 14, 0]);
    await page.click('#demoExitBtn');
    await page.evaluate(() => { location.hash = 'trad'; });
    await expect.poll(() => invites(page).then((i) => i.can)).toBeGreaterThan(1);
    await asks();
  });
}
