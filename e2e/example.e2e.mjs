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
