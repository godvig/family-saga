import { test, expect, example, fakeServer, importExample, printTree, wire } from './fixtures.mjs';
import { writeFileSync } from 'node:fs';

/* The tree's settings panel, its buttons in the corner, "Mer" in simple mode and the dialogs, on a desktop,
   a Pixel 7 held upright and a Pixel 7 lying down. The royal example and the synthetic import example. */
const portrait = (info) => info.project.name === 'phone';
const landscape = (info) => info.project.name === 'phone-landscape';
const box = (page, sel) => page.locator(sel).boundingBox();
/** Fully inside the visible area of the page. */
async function onScreen(page, sel) {
  const b = await box(page, sel), v = page.viewportSize();
  expect(b, sel).not.toBeNull();
  expect(b.x, sel).toBeGreaterThanOrEqual(0); expect(b.y, sel).toBeGreaterThanOrEqual(0);
  expect(b.x + b.width, sel).toBeLessThanOrEqual(v.width + 0.5); expect(b.y + b.height, sel).toBeLessThanOrEqual(v.height + 0.5);
  return b;
}
const clearToasts = (page) => page.evaluate(() => document.querySelectorAll('.toast').forEach((t) => t.remove()));
const tree = async (page) => { await example(page); await expect(page.locator('#treeSvg g.card').first()).toBeVisible(); await clearToasts(page); };

test('simple mode: "Mer" opens a short menu, and the settings can be reached from it', async ({ page }) => {
  await tree(page);
  await page.evaluate(() => { app.applySimple(true); app.renderAll(true); });
  await page.click('#moreBtn');
  const items = page.locator('#morePop > :visible');
  await expect(items).toHaveCount(3);
  await expect(items.locator('b')).toHaveText(['Inställningar', 'Säkerhetskopia', 'Om Släktsagan']);
  for (let i = 0; i < 3; i++) await onScreen(page, `#morePop > :visible >> nth=${i}`);
  await page.click('#moreSettings');
  await expect(page.locator('.ov .modal h3')).toHaveText('Inställningar');
  await expect(page.locator('#morePop')).not.toHaveClass(/open/);
  await page.click('.ov .foot [data-x]');
  // the example has no backup box of its own: Säkerhetskopia lands on the export box with the backup file
  await page.click('#moreBtn');
  await page.click('#moreBackup');
  await expect(page).toHaveURL(/#import$/);
  await expect(page.locator('[data-exp="json"]')).toBeFocused();
  await onScreen(page, '#view .box.jump h3');
});

test('simple mode: "Säkerhetskopia" goes straight to the backup box, also from the page itself', async ({ page }) => {
  await importExample(page);
  await page.evaluate(() => { app.applySimple(true); location.hash = 'trad'; app.renderAll(true); });
  await expect(page.locator('#treeSvg g.card').first()).toBeVisible();
  await clearToasts(page);
  for (let i = 0; i < 2; i++) {   // the second time from Läs in & spara itself, scrolled away
    if (i) await page.evaluate(() => { const v = document.querySelector('#view'); v.scrollTop = v.scrollHeight; });
    await page.click('#moreBtn');
    await page.click('#moreBackup');
    await expect(page).toHaveURL(/#import$/);
    await expect(page.locator('#bkSave')).toBeFocused();
    await expect(page.locator('#view .box.backup')).toHaveClass(/\bjump\b/);
    await onScreen(page, '#view .box.backup h3');
    await onScreen(page, '#bkSave');
  }
});

test('the panel holds only the settings, and the actions are elsewhere', async ({ page }) => {
  await tree(page);
  const panel = page.locator('#tOptsBox');
  await expect(panel.locator('select, input')).toHaveCount(5);   // Anor, Ättlingar, Sidogrenar, Partner, Kort
  for (const id of ['#tFit', '#tSel', '#tLock', '#tAdd', '#tPrint', '#tLink', '#tMe', '#tTreeSel']) await expect(panel.locator(id)).toHaveCount(0);
  await expect(page.locator('#tPrint')).toHaveCount(0);
  await expect(page.locator('.tree-tools')).not.toContainText('Skriv ut');
  await page.evaluate(() => { location.hash = 'import'; });
  await expect(page.locator('.print-box')).toContainText('Gustav Vasa');
  await expect(page.locator('#treePrint')).toHaveText(/Skriv ut \/ spara/);
});

test('"Skriv ut / spara" under Läs in & spara prints the tree being looked at', async ({ page }) => {
  await tree(page);
  await page.evaluate(() => { app.ui.ancGen = 1; app.ui.descGen = 1; app.ui.kinDeg = 0; app.setFocus('p_karl9'); app.ui.treeKey = null; app.renderAll(); });
  await printTree(page);
  await expect(page).toHaveURL(/#trad$/);
  expect(await page.evaluate(() => [app.ui.focus, app.ui.ancGen, app.ui.descGen, app.ui.kinDeg])).toEqual(['p_karl9', 1, 1, 0]);
  await expect(page.locator('#tfName')).toHaveText('Karl IX');
  await expect(page.locator('.ov .modal [data-book]')).toBeVisible();
  const [png] = await Promise.all([page.waitForEvent('download', { timeout: 60000 }), page.click('.ov [data-k="png"]')]);
  expect(png.suggestedFilename()).toMatch(/^slaktsagan-tree-.*\.png$/);
});

test('upright phone: the settings are a sheet of at most half the screen that closes four ways', async ({ page }, info) => {
  test.skip(!portrait(info), 'the sheet is for a narrow screen');
  await tree(page);
  const v = page.viewportSize(), sheet = page.locator('#tOptsBox'), open = async () => { await page.click('#tOpts'); await expect(sheet).toBeVisible(); await expect(page.locator('#tOpts')).toHaveAttribute('aria-expanded', 'true'); };
  await expect(sheet).toBeHidden();
  await open();
  await page.waitForTimeout(300);   // slides up
  const b = await box(page, '#tOptsBox');
  expect(b.height).toBeLessThanOrEqual(v.height / 2 + 1);
  expect(b.y + b.height).toBeLessThanOrEqual(v.height);
  await onScreen(page, '#tOptsClose');
  // the tree behind follows a change at once, and the sheet stays
  const n0 = await page.locator('#treeSvg g.card').count();
  await page.selectOption('#tDesc', '0');
  await expect.poll(() => page.locator('#treeSvg g.card').count()).toBeLessThan(n0);
  await expect(sheet).toBeVisible();
  await page.click('#tOptsClose');
  await expect(sheet).toBeHidden();
  await expect(page.locator('#tOpts')).toBeFocused();
  await open();
  await page.mouse.click(v.width / 2, 320);   // outside, on the tree
  await expect(sheet).toBeHidden();
  await open();
  await page.keyboard.press('Escape');
  await expect(sheet).toBeHidden();
  await open();
  await page.waitForTimeout(300);
  const h = await box(page, '.tt-head');
  await page.mouse.move(h.x + 60, h.y + 20); await page.mouse.down(); await page.mouse.move(h.x + 60, h.y + 140, { steps: 6 }); await page.mouse.up();
  await expect(sheet).toBeHidden();
});

test('lying phone: two thirds of the height is tree, and the settings are one row that scrolls', async ({ page }, info) => {
  test.skip(!landscape(info), 'for a low screen');
  await tree(page);
  const v = page.viewportSize(), svg = await box(page, '#treeSvg');
  expect(svg.height).toBeGreaterThanOrEqual(v.height * 2 / 3);
  // Start and search stay in reach without turning the phone
  await onScreen(page, '#nav a[data-v="start"]');
  await onScreen(page, '#q');
  const bar = await box(page, '.tt-tree');
  expect(bar.height).toBeLessThan(60);   // closed: a slim bar
  await page.click('#tOpts');
  await expect(page.locator('#tAnc')).toBeVisible();
  const row = await box(page, '.tt-tree');
  expect(row.height).toBeLessThan(64);   // still one row when open
  // the row scrolls sideways when it is longer than the screen; the last choice can be reached either way
  await page.evaluate(() => { const r = document.querySelector('.tt-tree'); r.scrollLeft = r.scrollWidth; });
  await onScreen(page, '.tt-tree');
  await onScreen(page, '#tSize');
  await page.selectOption('#tSize', 'compact');
  await expect(page.locator('#treeSvg')).toHaveClass(/compact/);
  await page.click('#tOpts');
  await expect(page.locator('#tAnc')).toBeHidden();
});

test('the corner buttons are in reach, big enough, apart, and do their job', async ({ page }, info) => {
  await tree(page);
  const ids = ['#tFit', '#tSel', '#tLock', '#tAdd'], bs = [];
  for (const id of ids) { const b = await onScreen(page, id); expect(b.width).toBeGreaterThanOrEqual(44); expect(b.height).toBeGreaterThanOrEqual(44); bs.push(b); }
  for (let i = 0; i < bs.length; i++) for (let j = i + 1; j < bs.length; j++) {
    const [a, b] = [bs[i], bs[j]]; expect(a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y, `${ids[i]} and ${ids[j]} overlap`).toBe(true);
  }
  for (const id of ['#tFit', '#tSel', '#tLock']) { await expect(page.locator(id)).toHaveAttribute('aria-label', /.+/); await expect(page.locator(id)).toHaveAttribute('title', /.+/); }
  // a fitted tree keeps its cards clear of the buttons
  await page.click('#tFit');
  await page.waitForTimeout(700);
  const left = Math.min(...bs.map((b) => b.x));
  const under = await page.evaluate((x0) => [...document.querySelectorAll('#treeSvg g.card rect.bg')].filter((e) => e.getBoundingClientRect().right > x0).length, left);
  expect(under).toBe(0);
  // Markerad: the camera goes to the selected person
  const camera = () => page.evaluate(() => document.querySelector('#treeSvg g.vp').getAttribute('transform'));
  const c0 = await camera();
  await page.evaluate(() => app.select('person', 'p_ga2'));
  await page.click('#tSel');
  await expect.poll(camera).not.toBe(c0);
  await clearToasts(page);
  await page.evaluate(() => app.select(null));
  // Lås: clearly on, and off again
  await page.click('#tLock');
  await expect(page.locator('#tLock')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#tLock')).toHaveClass(/\bon\b/);
  await expect(page.locator('#treeWrap')).toHaveClass(/locked/);
  expect(await page.evaluate(() => app.ui.treeLock)).toBe(true);
  await clearToasts(page);
  await page.click('#tLock');
  await expect(page.locator('#tLock')).toHaveAttribute('aria-pressed', 'false');
  await expect(page.locator('#treeWrap')).not.toHaveClass(/locked/);
  await clearToasts(page);
  // + Person
  await page.click('#tAdd');
  await expect(page.locator('.ov .modal h3')).toHaveText('Ny person');
  await page.keyboard.press('Escape');
  // with a person's sheet open on a phone the buttons move up above it
  if (!/desktop/.test(info.project.name)) {
    await page.evaluate(() => app.select('person', 'p_karl9'));
    await expect(page.locator('#panel')).toHaveClass(/open/);
    await page.waitForTimeout(300);
    const pn = await box(page, '#panel'), add = await onScreen(page, '#tAdd');
    if (portrait(info)) expect(add.y + add.height).toBeLessThanOrEqual(pn.y);   // the sheet is below
    else expect(add.x + add.width).toBeLessThanOrEqual(pn.x);                      // the panel is beside
    await page.click('#tFit');
  }
  // only for someone who may edit
  await page.evaluate(() => { app.Store.canEdit = false; app.renderAll(true); });
  await expect(page.locator('#tAdd')).toHaveCount(0);
});

test('"★ Jag" shows only when "me" is set and the tree is about someone else, and goes there', async ({ page }) => {
  await importExample(page);
  const id = (g) => page.evaluate((g) => Object.values(app.ALL.persons).find((x) => x.given === g).id, g);
  const [johan, harald] = [await id('Johan'), await id('Harald')];
  await page.evaluate((h) => { app.setFocus(h); location.hash = 'trad'; }, harald);
  await expect(page.locator('#treeSvg g.card').first()).toBeVisible();
  await expect(page.locator('#tMe')).toBeHidden();             // nobody is "me"
  await page.evaluate((j) => app.setHome(j), johan);
  await expect(page.locator('#tMe')).toBeVisible();            // "me" is Johan, the tree is Harald's
  await clearToasts(page);
  await page.click('#tMe');
  await expect.poll(() => page.evaluate(() => app.ui.focus)).toBe(johan);
  await expect(page.locator('#tfName')).toContainText('Johan');
  await expect(page.locator('#tMe')).toBeHidden();             // the tree is now about "me"
});

test('dialogs on a phone: heading, close button and buttons stay on the screen, with a margin', async ({ page }, info) => {
  test.skip(!portrait(info) && !landscape(info), 'for phones');
  await wire(page, fakeServer());
  await importExample(page);
  const v = page.viewportSize();
  async function check(name) {
    const m = await onScreen(page, '.ov .modal');
    expect(m.x, name).toBeGreaterThanOrEqual(8); expect(v.width - m.x - m.width, name).toBeGreaterThanOrEqual(8);
    expect(m.y, name).toBeGreaterThanOrEqual(8); expect(v.height - m.y - m.height, name).toBeGreaterThanOrEqual(8);
    await onScreen(page, '.ov .modal h3');
    await onScreen(page, '.ov .m-x');
    if (await page.locator('.ov .modal > .foot').count()) await onScreen(page, '.ov .modal > .foot');
    // the content scrolls inside the dialog, not the page
    expect(await page.evaluate(() => { const b = document.querySelector('.ov .m-body'); return getComputedStyle(b).overflowY; }), name).toBe('auto');
  }
  await page.evaluate(() => app.settingsModal());
  await check('Inställningar');
  await expect(page.locator('.ov .foot [data-x]')).toHaveText('Klar');
  await page.click('.ov .m-x');
  await expect(page.locator('.ov')).toHaveCount(0);
  const johan = await page.evaluate(() => Object.values(app.ALL.persons).find((x) => x.given === 'Johan').id);
  await page.evaluate((j) => app.openPersonModal(app.P(j)), johan);
  await check('Redigera');
  // with the keyboard up, the buttons are still above it
  await page.focus('#mG');
  await page.setViewportSize({ width: v.width, height: Math.round(v.height * 0.55) });
  await page.waitForTimeout(300);
  await onScreen(page, '.ov .modal > .foot');
  await onScreen(page, '.ov .m-x');
  await page.setViewportSize(v);
  await page.click('.ov .m-x');
  await page.evaluate(async () => { app.Share.st.name = 'Adam'; app.Share.save(); await app.Share.create(); });
  await page.evaluate((j) => app.openCard(j), johan);
  await page.locator('#view .pc .acts').getByRole('button', { name: /^🔗 Dela med / }).click();
  await expect(page.locator('.ov .modal h3')).toHaveText('Dela med Johan');
  await check('Dela');
  await page.keyboard.press('Escape');
  // Läs in: the preview of a GEDCOM file
  const ged = await page.evaluate(() => app.withAll(() => app.toGedcom()));
  const file = info.outputPath('syntetisk.ged'); writeFileSync(file, ged);
  await page.evaluate(() => { location.hash = 'import'; });
  await page.setInputFiles('#impFile', file);
  await expect(page.locator('.ov .ged-stats')).toBeVisible();
  await check('Läs in');
});
