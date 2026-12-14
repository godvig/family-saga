import { test, expect, example, fresh, importExample, printTree } from './fixtures.mjs';
import { family, partnerFamily, wideFamily } from './family.mjs';
import { closeVerticals, crossings, jogs, layoutIn, longCouples, overlaps, underLines } from './lines.mjs';

/* The card choice (Auto, Stora, Kompakta) and the compact format: upright, narrow cards. Synthetic people and the royal example. Desktop and phone. */
const bg = (page) => page.locator('#treeSvg g.card rect.bg').first();
const size = async (page) => { const r = bg(page); return [+(await r.getAttribute('width')), +(await r.getAttribute('height'))]; };
async function choose(page, value) {
  if (await page.locator('#tSize').isHidden()) await page.click('#tOpts'); // the phone folds the tree's options
  await page.selectOption('#tSize', value);
}

test('the card choice has three formats, keeps the measures and is remembered', async ({ page }) => {
  await importExample(page);
  await page.evaluate(() => { location.hash = 'trad'; });
  await expect(page.locator('#treeSvg g.card').first()).toBeVisible();
  expect(await page.locator('#tSize option').evaluateAll((os) => os.map((o) => [o.value, o.textContent]))).toEqual([['auto', 'Auto'], ['big', 'Stora'], ['compact', 'Kompakta']]);
  const title = await page.locator('#tSize').locator('..').getAttribute('title');
  for (const w of ['Stora', 'Kompakta', 'Auto', 'fler än 40']) expect(title).toContain(w);
  expect(title).not.toContain('Små');
  // Auto: ten people are few, so big cards, as before
  expect(await size(page)).toEqual([224, 100]);
  await choose(page, 'compact');
  await expect.poll(() => size(page)).toEqual([104, 124]);
  await expect(page.locator('#treeSvg')).toHaveClass(/compact/);
  await choose(page, 'big'); await expect.poll(() => size(page)).toEqual([224, 100]);
  await choose(page, 'compact'); await expect.poll(() => size(page)).toEqual([104, 124]);
  // remembered in this browser
  await page.reload();
  await page.evaluate(() => { location.hash = 'trad'; });
  await expect(page.locator('#treeSvg g.card').first()).toBeVisible();
  await expect(page.locator('#tSize')).toHaveValue('compact');
  expect(await size(page)).toEqual([104, 124]);
  expect(await page.evaluate(() => localStorage.getItem('sa-cards'))).toBe('compact');
});

test('small cards saved by an older version become compact, in the list and in the tree', async ({ page }) => {
  await importExample(page);
  await page.evaluate(() => localStorage.setItem('sa-cards', 'small'));
  await page.reload();
  expect(await page.evaluate(() => [app.ui.cardSize, localStorage.getItem('sa-cards')])).toEqual(['compact', 'compact']);
  await page.evaluate(() => { location.hash = 'trad'; });
  await expect(page.locator('#treeSvg g.card').first()).toBeVisible();
  await expect(page.locator('#tSize')).toHaveValue('compact');
  expect(await size(page)).toEqual([104, 124]);
  await expect(page.locator('#treeSvg')).toHaveClass(/compact/);
  await expect(page.locator('#treeSvg')).not.toHaveClass(/small/);
});

/** Draw the tree around a person with Auto and return the format, the number of cards and the card size. */
const autoTree = (page, focus, o) => page.evaluate(async ([focus, o]) => {
  Object.assign(app.ui, { ...o, cardSize: 'auto', treeKey: null }); app.setFocus(focus); location.hash = 'trad'; app.renderAll(true);
  const svg = document.querySelector('#treeSvg'), bg = svg.querySelector('g.card rect.bg');
  return { format: app.cardFormat(), n: svg.querySelectorAll('g.card').length, size: [+bg.getAttribute('width'), +bg.getAttribute('height')], compact: svg.classList.contains('compact') };
}, [focus, o]);

test('Auto: big cards up to 40 people, compact cards above that (synthetic family and the royal example)', async ({ page }) => {
  await fresh(page);
  const f = family();
  await page.evaluate(async ([ps, me]) => { await app.Store.putMany(ps); app.setFocus(me); location.hash = 'trad'; }, [f.persons, f.me]);
  await expect(page.locator('#treeSvg g.card').first()).toBeVisible();
  let t = await autoTree(page, f.me, { ancGen: 2, kinDeg: 1, descGen: 1, showPartners: false });
  expect(t.n).toBeLessThanOrEqual(40); expect(t).toMatchObject({ format: 'big', size: [224, 100], compact: false });
  t = await autoTree(page, f.me, { ancGen: 3, kinDeg: 3, descGen: 1, showPartners: true });
  expect(t.n).toBeGreaterThan(40); expect(t).toMatchObject({ format: 'compact', size: [104, 124], compact: true });
  await example(page);
  await expect(page.locator('#treeSvg g.card').first()).toBeVisible();
  t = await autoTree(page, 'p_gustav1', { ancGen: 2, kinDeg: 2, descGen: 3, showPartners: false });
  expect(t.n).toBeLessThanOrEqual(40); expect(t).toMatchObject({ format: 'big', size: [224, 100] });
  t = await autoTree(page, 'p_gustav1', { ancGen: 10, kinDeg: 10, descGen: 10, showPartners: true });
  expect(t.n).toBeGreaterThan(40); expect(t).toMatchObject({ format: 'compact', size: [104, 124] });
});

test('Auto in a tree of more than 40: the first view is drawn once, compact, and does not jump', async ({ page }) => {
  await fresh(page);
  const f = family();
  await page.evaluate(async ([ps, me]) => { await app.Store.putMany(ps); localStorage.setItem('sa-focus', me); localStorage.setItem('sa-partners', '1'); await app.Store.saveNow(); }, [f.persons, f.me]);
  await page.evaluate(() => { location.hash = 'personer'; });
  await page.addInitScript(() => {
    const log = window.__cards = [], moves = window.__moves = [];
    new MutationObserver((ms) => { for (const m of ms) for (const n of m.addedNodes) if (n.nodeType === 1 && n.matches('g.card')) log.push(document.querySelector('#treeSvg').getAttribute('class') || ''); })
      .observe(document, { childList: true, subtree: true });
    const tick = () => { const v = document.querySelector('#treeSvg g.vp')?.getAttribute('transform'); if (v && moves.at(-1) !== v) moves.push(v); requestAnimationFrame(tick); }; requestAnimationFrame(tick);
  });
  await page.reload();
  await expect.poll(() => page.evaluate(() => app.Store.loaded)).toBe(true);
  await page.evaluate(() => { window.__cards.length = 0; Object.assign(app.ui, { ancGen: 3, kinDeg: 3, descGen: 1 }); location.hash = 'trad'; });
  await expect(page.locator('#treeSvg g.card').first()).toBeVisible();
  await page.waitForTimeout(1500);
  const r = await page.evaluate(() => ({ n: document.querySelectorAll('#treeSvg g.card').length, cards: window.__cards, moves: window.__moves }));
  expect(r.n).toBeGreaterThan(40);
  expect(r.cards.length).toBe(r.n); // every card drawn once
  for (const c of r.cards) expect(c).toContain('compact'); // and never as big cards first
  expect(r.moves.length).toBe(1); // the view is set once and stays
});

test('compact cards via Auto in the royal example: no overlaps, no card under a line, only the three known crossings', async ({ page }) => {
  await example(page);
  await expect(page.locator('#treeSvg g.card').first()).toBeVisible();
  const known = ['p_ga2', 'p_maria_elisabet', 'p_karl_filip'].map((c) => JSON.stringify(['p_katarina_k', c]));
  const ids = await page.evaluate(() => Object.keys(app.ALL.persons));
  let compact = 0;
  for (const id of ids) {
    const L = await layoutIn(page, null, id, { anc: 10, desc: 10, kin: 10, partners: true, cards: 'auto' });
    if (L.dims.format !== 'compact') continue;
    compact++;
    expect(overlaps(L), id).toEqual([]); expect(underLines(L), id).toEqual([]);
    for (const c of crossings(L)) expect(known, id).toContain(c);
  }
  expect(compact).toBeGreaterThan(10);
  // Gustav Vasa's tree: compact, and narrower than it was with small cards (3667 px)
  const L = await layoutIn(page, null, 'p_gustav1', { anc: 10, desc: 10, kin: 10, partners: true, cards: 'auto' });
  expect(L.dims.format).toBe('compact');
  const xs = L.nodes.map((n) => n.x);
  expect(Math.round(Math.max(...xs) - Math.min(...xs) + L.dims.CW)).toBeLessThan(3667);
});

test('Auto in a big tree: the tree prints as a PDF and becomes a family book', async ({ page, isMobile }) => {
  test.skip(isMobile, 'printing is the same code on a phone; the desktop run covers it');
  await example(page);
  await expect(page.locator('#treeSvg g.card').first()).toBeVisible();
  const t = await autoTree(page, 'p_gustav1', { ancGen: 10, kinDeg: 10, descGen: 10, showPartners: true });
  expect(t.format).toBe('compact');
  await printTree(page);
  expect(await page.evaluate(() => document.querySelector('#treeSvg').classList.contains('compact'))).toBe(true); // the same tree, Auto and all
  const [pdf] = await Promise.all([page.waitForEvent('download', { timeout: 60000 }), page.click('.ov [data-k="pdf4"]')]);
  expect((await import('node:fs')).readFileSync(await pdf.path(), 'latin1').startsWith('%PDF')).toBe(true);
  const n = await page.evaluate(() => app.bookPeople().length);
  expect(n).toBeGreaterThan(40);
  await printTree(page);
  await page.click('[data-book]');
  await expect(page.locator('.ov .modal')).toContainText(`${n} personer`);
  const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 60000 }), page.click('.ov [data-ok]')]);
  const book = (await import('node:fs')).readFileSync(await dl.path(), 'latin1');
  expect(book.startsWith('%PDF')).toBe(true);
  expect((book.match(/\/Type \/Page[^s]/g) || []).length).toBeGreaterThan(5);
});

test('compact cards: the test family\'s names are not cut, given names and surname on a line each', async ({ page }) => {
  await importExample(page);
  await page.evaluate(() => { app.ui.cardSize = 'compact'; app.ui.ancGen = 3; app.ui.descGen = 2; app.ui.kinDeg = 2; app.ui.treeKey = null; location.hash = 'trad'; app.renderAll(true); });
  await expect(page.locator('#treeSvg.compact g.card').first()).toBeVisible();
  const names = await page.locator('#treeSvg g.card text.nm').evaluateAll((ts) => ts.map((t) => ({
    lines: [...t.querySelectorAll('tspan')].map((s) => s.textContent),
    full: t.querySelector('title').textContent.replace(/ · (Trolig|Overifierad)$/, ''), // the title also says how sure the person is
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
  // the badges stay inside the card and clear of the name and the years (the unverified "?" sits on the corner on purpose)
  const inside = await page.locator('#treeSvg g.card').evaluateAll((cs) => cs.every((c) => {
    const box = c.querySelector('rect.bg').getBBox();
    return [...c.querySelectorAll('circle:not(g.certq circle), g.eye, g.qbadge')].every((b) => { const r = b.getBBox(), m = b.transform?.baseVal?.consolidate?.()?.matrix;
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
