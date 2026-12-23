import { test, expect, fresh, example } from './fixtures.mjs';

/* The royal example as one tree, and how separate trees are named (synthetic people only). */

test('the royal example is one tree: Victoria of Baden descends from Gustav IV Adolf', async ({ page }) => {
  await example(page);
  const r = await page.evaluate(() => ({
    trees: app.trees().length,
    anc: [...app.ancestorsOf('p_victoria_b')],
    rel: app.relation('p_ga4', 'p_victoria_b'),
    ring: Object.keys(app.ALL.persons).filter((id) => app.ancestorsOf(id).has(id)),
  }));
  expect(r.trees).toBe(1);
  expect(r.anc).toEqual(expect.arrayContaining(['p_fredrik1_bd', 'p_lovisa_pr', 'p_leopold_bd', 'p_sofia_vilh', 'p_ga4', 'p_gustav1']));
  expect(r.ring).toEqual([]); // nobody is their own ancestor
  expect(r.rel && r.rel.text).toBeTruthy();
  // one tree: no "Byt släktträd" choice in the tree's toolbar
  await expect(page.locator('#treeSvg')).toBeVisible();
  await expect(page.locator('#tTreeSel')).toHaveCount(0);
  // the kinship path from Gustav Vasa to the crown princess goes through Baden
  const path = await page.evaluate(() => app.relation('p_gustav1', 'p_victoria_kp'));
  expect(path && path.text).toBeTruthy();
});

const mk = (id, given, surname, sex, y, f = '', m = '', sp = []) => ({ id, kind: 'person', given, surname, sex, birthDate: String(y), fatherId: f, motherId: m, spouseIds: sp });

test('a tree is named after a surname only when at least two people bear it', async ({ page }) => {
  await fresh(page);
  // every surname once: named after the root person
  await page.evaluate(async (ps) => { await app.Store.putMany(ps); }, [
    mk('a1', 'Fiktiv', 'Ettson', 'M', 1900, '', '', ['a2']), mk('a2', 'Påhittad', 'Tvådotter', 'K', 1902, '', '', ['a1']),
    mk('a3', 'Exempel', 'Tresson', 'M', 1925, 'a1', 'a2'),
  ]);
  let ts = await page.evaluate(() => app.trees().map((t) => ({ name: t.name, root: app.fullName(t.root) })));
  expect(ts).toHaveLength(1);
  expect(ts[0].name).toBe('Släkten kring ' + ts[0].root);
  // a surname twice names the tree; a second surname that occurs once does not join it
  await page.evaluate(async (ps) => { await app.Store.putMany(ps); }, [
    mk('a4', 'Andra', 'Tresson', 'K', 1950, 'a3', ''),
  ]);
  ts = await page.evaluate(() => app.trees().map((t) => t.name));
  expect(ts).toEqual(['Släkten Tresson']);
  // with two bearers each (a tie), both names
  await page.evaluate(async (ps) => { await app.Store.putMany(ps); }, [
    mk('a5', 'Tredje', 'Ettson', 'M', 1952, 'a1', 'a2'),
  ]);
  ts = await page.evaluate(() => app.trees().map((t) => t.name));
  expect(ts).toHaveLength(1);
  expect(ts[0]).toMatch(/^Släkten (Tresson & Ettson|Ettson & Tresson)$/);
});

/* The example's named views (DEMO_VIEWS in src/app/demo.js), which the pages under /slakttrad/ show too. */
const shown = (page) => page.evaluate(() => ({ focus: app.ui.focus, people: app.ui.treeShown ? app.ui.treeShown.size : 0, partners: app.ui.showPartners }));
const VASA = { focus: 'p_gustav1', people: 42, partners: true }, BERNADOTTE = { focus: 'p_karl14', people: 19, partners: true };

for (const [hash, view] of [['exempel-bernadotte', BERNADOTTE], ['exempel-vasa', VASA], ['exempel', VASA], ['exempel-finns-inte', VASA], ['exempel-constructor', VASA]]) {
  test(`#${hash} opens the example on ${view.focus}`, async ({ page }) => {
    await page.goto('/#' + hash);
    await expect.poll(() => shown(page)).toEqual(view);
    await expect(page).toHaveURL('/#trad');
  });
}

test('a link to another view works while the example is open', async ({ page }) => {
  await page.goto('/#exempel');
  await expect.poll(() => shown(page)).toEqual(VASA);
  await page.evaluate(() => { location.hash = 'exempel-bernadotte'; });
  await expect.poll(() => shown(page)).toEqual(BERNADOTTE);
});

for (const [name, viewport] of [['a desktop', { width: 1440, height: 900 }], ['a phone', { width: 412, height: 839 }], ['a phone lying down', { width: 863, height: 360 }]]) {
  test(`the example bar switches between the trees on ${name}`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await page.goto('/#exempel');
    const bar = page.locator('#demoBar'), vasa = bar.getByRole('button', { name: 'Vasa' }), bernadotte = bar.getByRole('button', { name: 'Bernadotte' });
    await expect(vasa).toHaveAttribute('aria-pressed', 'true');
    await bernadotte.click();
    await expect.poll(() => shown(page)).toEqual(BERNADOTTE);
    await expect(bernadotte).toHaveAttribute('aria-pressed', 'true');
    await expect(vasa).toHaveAttribute('aria-pressed', 'false');
    await page.evaluate(() => { location.hash = 'personer'; }); // from another page the switch leads back to the tree
    await vasa.click();
    await expect(page).toHaveURL('/#trad');
    await expect.poll(() => shown(page)).toEqual(VASA);
    for (const b of [vasa, bernadotte, page.locator('#demoExitBtn')]) await expect(b).toBeInViewport({ ratio: 1 });
  });
}

test('closing the example gives the own tree back its generations and partner choice', async ({ page }) => {
  await fresh(page);
  await page.evaluate(async (ps) => { await app.Store.putMany(ps); app.ui.ancGen = 4; app.ui.descGen = 1; app.ui.showPartners = false; }, [mk('b1', 'Fiktiv', 'Ettson', 'M', 1900)]);
  await page.evaluate(() => { location.hash = 'exempel-bernadotte'; });
  await expect.poll(() => shown(page)).toEqual(BERNADOTTE);
  await page.click('#demoExitBtn');
  expect(await page.evaluate(() => [app.ui.ancGen, app.ui.descGen, app.ui.showPartners])).toEqual([4, 1, false]);
});

test('the partner choice made inside the example is not saved for the own tree', async ({ page }) => {
  await fresh(page);
  await page.evaluate(() => { localStorage.setItem('sa-partners', '1'); location.hash = 'exempel'; });
  await expect.poll(() => shown(page)).toEqual(VASA);
  await page.locator('#tSp').uncheck();
  expect(await page.evaluate(() => [app.ui.showPartners, localStorage.getItem('sa-partners')])).toEqual([false, '1']);
});

test('the example opens in a browser from before Object.hasOwn', async ({ page }) => {
  await page.addInitScript(() => { delete Object.hasOwn; });
  await page.goto('/#exempel-bernadotte');
  await expect.poll(() => shown(page)).toEqual(BERNADOTTE);
});

test('the example bar links to the picture sources of the view that is open', async ({ page, context }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/#exempel');
  await expect.poll(() => shown(page)).toEqual(VASA);
  const bar = page.locator('#demoBar'), link = page.locator('#demoSources');
  await expect(bar.getByRole('link', { name: 'Bildkällor' })).toHaveId('demoSources');
  await expect(link).toHaveAttribute('href', 'slakttrad/vasa/#bildkallor');
  await expect(link).toHaveAttribute('target', '_blank');
  await expect(link).toHaveAttribute('rel', 'noopener');
  await bar.getByRole('button', { name: 'Bernadotte' }).click();
  await expect(link).toHaveAttribute('href', 'slakttrad/bernadotte/#bildkallor');
  // around someone who is in neither view's middle it stays with the view they came from
  await page.evaluate(() => { app.setFocus('p_oscar1'); app.ui.treeKey = null; app.renderAll(true); });
  await expect(link).toHaveAttribute('href', 'slakttrad/bernadotte/#bildkallor');
  // the bar is no higher for it, also on a phone lying down, where the sentence is cut short and the link is not
  const height = () => bar.evaluate((b) => b.getBoundingClientRect().height);
  for (const size of [{ width: 390, height: 844 }, { width: 863, height: 360 }, { width: 1440, height: 900 }]) {
    await page.setViewportSize(size);
    const withLink = await height();
    await link.evaluate((a) => { a.style.display = 'none'; });
    expect(await height()).toBe(withLink);
    await link.evaluate((a) => { a.style.display = ''; });
    await expect(link).toBeInViewport({ ratio: 1 });
  }
  // by keyboard: the stop before the switch between the trees, with a ring
  await bar.getByRole('button', { name: 'Vasa' }).focus();
  await page.keyboard.press('Shift+Tab');
  await expect(link).toBeFocused();
  expect(await link.evaluate((a) => [getComputedStyle(a).outlineStyle, parseFloat(getComputedStyle(a).outlineWidth)])).toEqual(['solid', 2]);
  const [tab] = await Promise.all([context.waitForEvent('page'), page.keyboard.press('Enter')]);
  await expect(tab).toHaveURL('/slakttrad/bernadotte/#bildkallor');
  await expect(tab.locator('#bildkallor')).toBeInViewport();
  expect(await page.evaluate(() => !!app.Store.demo)).toBe(true);
});
