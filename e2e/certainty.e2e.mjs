import { readFileSync } from 'node:fs';
import { test, expect, example, fakeServer, fresh, importExample, wire } from './fixtures.mjs';

/* How sure a person is: Belagd (no field), Trolig, Overifierad. Synthetic people from the example
   CSV only (and the royal example, which marks Gustav IV Adolf as probable). Desktop and phone. */
const byGiven = (page, given) => page.evaluate((g) => Object.values(app.ALL.persons).find((p) => p.given === g).id, given);
const certOf = (page, id) => page.evaluate((id) => app.ALL.persons[id].certainty, id);
async function choose(page, value) {
  if (await page.locator('#tSize').isHidden()) await page.click('#tOpts'); // the phone folds the tree's options
  await page.selectOption('#tSize', value);
}
/** The tree around a person, with that person's card found by name. */
async function treeAround(page, id) {
  await page.evaluate((id) => { app.setFocus(id); app.ui.treeKey = null; location.hash = 'trad'; app.renderAll(true); }, id);
  await expect(page.locator('#treeSvg g.card').first()).toBeVisible();
}
/** The example CSV without its two marked people: an archive from before the field existed. */
async function importUnmarked(page) {
  await importExample(page);
  await page.evaluate(async () => {
    await app.Store.putMany(Object.values(app.ALL.persons).filter((p) => 'certainty' in p).map((p) => { const q = { ...p }; delete q.certainty; return q; }));
  });
  expect(await page.evaluate(() => Object.values(app.ALL.persons).some((p) => 'certainty' in p))).toBe(false);
}
const cardOf = (page, id) => page.locator(`#treeSvg g.card[data-k="${id}"]`).first();
const marks = (page) => page.evaluate(() => ({
  probable: document.querySelectorAll('#treeSvg g.card.cert-probable').length,
  unverified: document.querySelectorAll('#treeSvg g.card.cert-unverified').length,
  q: document.querySelectorAll('#treeSvg g.certq').length,
  dashed: [...document.querySelectorAll('#treeSvg g.card rect.bg')].filter((r) => getComputedStyle(r).strokeDasharray !== 'none').length,
}));

test('Overifierad from the edit dialog: marked in all three card formats, kept after reload, undoable', async ({ page }) => {
  await importUnmarked(page);
  const id = await byGiven(page, 'Harald');
  await treeAround(page, id);
  expect(await marks(page)).toEqual({ probable: 0, unverified: 0, q: 0, dashed: 0 });
  await page.evaluate((id) => app.select('person', id), id);
  await page.click('#panel [data-act=edit]');
  const pick = page.locator('.ov .certpick');
  await expect(pick).toContainText('Hur säker är personen?');
  await expect(pick).toContainText('Belagd: du har sett källan själv. Trolig: flera uppgifter pekar åt samma håll. Overifierad: hämtad från någon annans träd eller en gissning.');
  await expect(pick.locator('input:checked')).toHaveValue('');
  await pick.getByText('Overifierad', { exact: true }).click();
  await page.click('.ov [data-ok]');
  expect(await certOf(page, id)).toBe('unverified');

  const c = cardOf(page, id);
  for (const size of ['big', 'compact', 'auto']) {
    await choose(page, size);
    await expect(c).toHaveClass(/cert-unverified/);
    await expect(c.locator('g.certq')).toHaveCount(1);
    await expect(c.locator(':scope > title')).toHaveText('Overifierad');
    expect(await c.locator('rect.bg').evaluate((r) => getComputedStyle(r).strokeDasharray)).not.toBe('none');
    expect(await marks(page)).toEqual({ probable: 0, unverified: 1, q: 1, dashed: 1 });
  }
  await expect(page.locator('#panel .cert-tag')).toHaveText(/Overifierad/);

  await page.reload();
  await treeAround(page, id);
  expect(await certOf(page, id)).toBe('unverified');
  await expect(cardOf(page, id)).toHaveClass(/cert-unverified/);

  // undo and redo: a fresh change after the reload
  await page.evaluate((id) => app.select('person', id), id);
  await page.click('#panel [data-cert]');
  await page.locator('.ov .certpick').getByText('Trolig', { exact: true }).click();
  await page.click('.ov [data-ok]');
  await expect(cardOf(page, id)).toHaveClass(/cert-probable/);
  expect((await marks(page)).q).toBe(0);
  await page.click('#undoBtn');
  await expect.poll(() => certOf(page, id)).toBe('unverified');
  await page.click('#redoBtn');
  await expect.poll(() => certOf(page, id)).toBe('probable');
});

test('the person list filters on Säkerhet and counts each state', async ({ page }) => {
  await importExample(page);
  await page.evaluate(async () => {
    const ps = Object.values(app.ALL.persons), g = (n) => ps.find((p) => p.given === n);
    await app.Store.putMany([{ ...g('Per'), certainty: 'unverified' }, { ...g('Karin'), certainty: 'unverified' }, { ...g('Greta'), certainty: 'probable' }, { ...g('Elin'), certainty: 'from-a-newer-version' }]);
    location.hash = 'personer';
  });
  const opts = await page.locator('#plc option').allTextContents();
  expect(opts).toEqual(['Alla (10)', 'Belagda (7)', 'Troliga (1)', 'Overifierade (2)']);
  await page.selectOption('#plc', 'overifierad');
  await expect(page.locator('table.m-persons tbody tr')).toHaveCount(2);
  await expect(page.locator('table.m-persons tbody')).toContainText('Per Nyström');
  await expect(page.locator('table.m-persons tbody .cert-tag')).toHaveCount(2);
  await page.selectOption('#plc', 'trolig');
  await expect(page.locator('table.m-persons tbody tr')).toHaveCount(1);
  await expect(page.locator('table.m-persons tbody')).toContainText('Greta Ek');
  await page.selectOption('#plc', 'belagd');
  await expect(page.locator('table.m-persons tbody tr')).toHaveCount(7);
  await expect(page.locator('table.m-persons tbody')).toContainText('Elin'); // an unknown value counts as attested …
  const elin = await byGiven(page, 'Elin');
  await page.evaluate((id) => app.select('person', id), elin);
  await page.click('#panel [data-act=edit]');
  await page.click('.ov [data-ok]');
  expect(await certOf(page, elin)).toBe('from-a-newer-version'); // … and stays until someone changes it
});

test('JSON backup, GEDCOM and CSV keep the state when read into an empty archive', async ({ page }) => {
  await importExample(page);
  const set = () => page.evaluate(async () => {
    const ps = Object.values(app.ALL.persons), g = (n) => ps.find((p) => p.given === n);
    await app.Store.putMany([{ ...g('Per'), certainty: 'unverified' }, { ...g('Greta'), certainty: 'probable' }]);
  });
  await set();
  const states = () => page.evaluate(() => Object.fromEntries(Object.values(app.ALL.persons).map((p) => [p.given, p.certainty || ''])));
  const want = { Astrid: '', Bengt: '', Harald: '', Greta: 'probable', Johan: '', Sara: '', Karl: '', Elin: '', Per: 'unverified', Karin: '' };
  expect(await states()).toEqual(want);

  // JSON backup
  await page.evaluate(() => { location.hash = 'import'; });
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#bkSave')]);
  const json = await dl.path();
  // GEDCOM and CSV, the same way the export buttons write them
  const ged = await page.evaluate(() => app.withAll(() => app.toGedcom()));
  expect(ged).toMatch(/1 _CERT unverified/); expect(ged).toMatch(/1 _CERT probable/);
  expect(ged.match(/_CERT/g)).toHaveLength(2);
  const [cdl] = await Promise.all([page.waitForEvent('download'), page.click('[data-exp="csv"]')]);
  const csv = await cdl.path();

  await fresh(page);
  await page.evaluate(() => { location.hash = 'import'; });
  await page.setInputFiles('#restore', json);
  await page.click('.ov .btn.primary');
  await expect.poll(() => page.evaluate(() => Object.keys(app.ALL.persons).length)).toBe(10);
  expect(await states()).toEqual(want);

  await fresh(page);
  await page.evaluate(() => { location.hash = 'import'; });
  await page.setInputFiles('#impFile', { name: 'syntetisk.ged', mimeType: 'text/plain', buffer: Buffer.from(ged) });
  await expect(page.locator('.ov')).toContainText('1 trolig och 1 overifierad, övriga belagda');
  await page.click('.ov [data-ok]');
  await expect.poll(() => page.evaluate(() => Object.keys(app.ALL.persons).length)).toBe(10);
  expect(await states()).toEqual(want);

  await fresh(page);
  await page.evaluate(() => { location.hash = 'import'; });
  await page.setInputFiles('#impFile', { name: 'syntetisk.csv', mimeType: 'text/csv', buffer: readFileSync(csv) });
  await expect(page.locator('select[data-map="certainty"]')).not.toHaveValue('');
  await page.click('#impGo');
  await expect.poll(() => page.evaluate(() => Object.keys(app.ALL.persons).length)).toBe(10);
  expect(await states()).toEqual(want);
});

test('a GEDCOM note that starts with OVERIFIERAD or TROLIG marks the person and stays', async ({ page }) => {
  await fresh(page);
  await page.evaluate(() => { location.hash = 'import'; });
  const ged = ['0 HEAD', '1 CHAR UTF-8', '0 @I1@ INDI', '1 NAME Fiktiv /Exempel/', '1 NOTE OVERIFIERAD, från ett träd på nätet', '0 @I2@ INDI', '1 NAME Påhittad /Exempel/', '1 NOTE Trolig enligt husförhören', '0 @I3@ INDI', '1 NAME Belagd /Exempel/', '0 TRLR'].join('\n');
  await page.setInputFiles('#impFile', { name: 'anteckningar.ged', mimeType: 'text/plain', buffer: Buffer.from(ged) });
  await page.click('.ov [data-ok]');
  await expect.poll(() => page.evaluate(() => Object.keys(app.ALL.persons).length)).toBe(3);
  const got = await page.evaluate(() => Object.values(app.ALL.persons).map((p) => [p.given, p.certainty || '', p.notes || '']).sort());
  expect(got).toEqual([['Belagd', '', ''], ['Fiktiv', 'unverified', 'OVERIFIERAD, från ett träd på nätet'], ['Påhittad', 'probable', 'Trolig enligt husförhören']]);
});

test('the example files mark two people, and a word the app does not know is read as Overifierad', async ({ page }) => {
  await importExample(page);
  const states = () => page.evaluate(() => Object.fromEntries(Object.values(app.ALL.persons).filter((p) => p.certainty).map((p) => [p.given, p.certainty])));
  expect(await states()).toEqual({ Greta: 'unverified', Per: 'probable' });

  // the Excel version of the example says the same
  await fresh(page);
  await page.evaluate(() => { location.hash = 'import'; });
  await page.setInputFiles('#impFile', 'examples/slaktsagan-import-example.xlsx');
  await expect(page.locator('select[data-map="certainty"]')).not.toHaveValue('');
  await page.click('#impGo');
  await expect.poll(() => page.evaluate(() => Object.keys(app.ALL.persons).length)).toBe(10);
  expect(await states()).toEqual({ Greta: 'unverified', Per: 'probable' });

  await fresh(page);
  await page.evaluate(() => { location.hash = 'import'; });
  const csv = '\ufeffFörnamn;Efternamn;Säkerhet\r\nFiktiv;Ett;Troligt\r\nFiktiv;Två;kanske\r\nFiktiv;Tre;\r\nFiktiv;Fyra;Osäker\r\n';
  await page.setInputFiles('#impFile', { name: 'ord.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) });
  await page.click('#impGo');
  await expect(page.locator('.ov')).toContainText('Okänd säkerhet (kanske) lästes in som overifierad');
  const got = await page.evaluate(() => Object.fromEntries(Object.values(app.ALL.persons).map((p) => [p.surname, p.certainty || ''])));
  expect(got).toEqual({ Ett: 'probable', Två: 'unverified', Tre: '', Fyra: 'unverified' });
});

test('the royal example marks Gustav IV Adolf as probable', async ({ page }) => {
  await example(page);
  const marked = await page.evaluate(() => Object.values(app.ALL.persons).filter((p) => p.certainty).map((p) => [p.id, p.certainty]));
  expect(marked).toEqual([['p_ga4', 'probable']]);
});

test('a shared read-only link shows the mark, but never for a living person', async ({ browser }) => {
  const server = fakeServer();
  const ctxA = await browser.newContext(), ctxB = await browser.newContext();
  const A = await ctxA.newPage(), B = await ctxB.newPage();
  await wire(A, server); await wire(B, server);
  await importExample(A);
  const { dead, alive, read } = await A.evaluate(async () => {
    const ps = Object.values(app.ALL.persons), g = (n) => ps.find((p) => p.given === n);
    await app.Store.putMany([{ ...g('Harald'), certainty: 'unverified' }, { ...g('Karl'), certainty: 'unverified' }]);
    app.Share.st.name = 'Adam'; app.Share.save(); await app.Share.create();
    return { dead: g('Harald').id, alive: g('Karl').id, read: app.Share.readLink() };
  });
  await B.goto('/#' + read.split('#')[1]);
  await expect.poll(() => B.evaluate(() => typeof app !== 'undefined' ? Object.keys(app.ALL.persons).length : 0), { timeout: 15000 }).toBe(10);
  expect(await B.evaluate(([d, a]) => [app.ALL.persons[d].certainty, 'certainty' in app.ALL.persons[a]], [dead, alive])).toEqual(['unverified', false]);
  await treeAround(B, dead);
  await expect(cardOf(B, dead)).toHaveClass(/cert-unverified/);
  await expect(cardOf(B, alive)).not.toHaveClass(/cert-/);
  await B.evaluate((id) => app.select('person', id), dead);
  await expect(B.locator('#panel span.cert-tag')).toHaveText(/Overifierad/);
  await expect(B.locator('#panel [data-cert]')).toHaveCount(0); // a reader can't change it
  const raw = await B.evaluate(async () => { const t = app.Share.cur(); const r = (await app.Share.rpc('kl_get', { tree: app.Share.st.active }))[0]; return KinCore.decryptJSON(r.payload, t.r); });
  expect(raw.persons[alive].living).toBe(true);
  expect('certainty' in raw.persons[alive]).toBe(false);
  expect(raw.persons[dead].certainty).toBe('unverified');
  await ctxA.close(); await ctxB.close();
});

test('an archive without the field looks as before: no marks anywhere', async ({ page }) => {
  await importUnmarked(page);
  const id = await byGiven(page, 'Harald');
  for (const size of ['big', 'compact', 'auto']) {
    await treeAround(page, id);
    await choose(page, size);
    expect(await marks(page)).toEqual({ probable: 0, unverified: 0, q: 0, dashed: 0 });
    expect(await page.locator('#treeSvg g.card > title').count()).toBe(0);
  }
  await page.evaluate((id) => app.select('person', id), id);
  await expect(page.locator('#panel .ph h3')).toBeVisible();
  await expect(page.locator('#panel .cert-tag')).toHaveCount(0);
  await page.evaluate(() => { location.hash = 'personer'; });
  await expect(page.locator('table.m-persons tbody tr')).toHaveCount(10);
  await expect(page.locator('#view .cert-tag')).toHaveCount(0);
  await page.evaluate((id) => { app.ui.cardId = id; location.hash = 'personkort'; }, id);
  await expect(page.locator('.pc-head h1')).toBeVisible();
  await expect(page.locator('#view .cert-tag')).toHaveCount(0);
});

test('merging duplicates keeps the surer state; simple mode shows the mark without the choice', async ({ page }) => {
  await importExample(page);
  const r = await page.evaluate(async () => {
    const g = (n) => Object.values(app.ALL.persons).find((p) => p.given === n);
    const per = g('Per'), now = new Date().toISOString();
    // a probable copy of Per without parents of his own, merged into an unverified Per: the probable state wins
    await app.Store.putMany([{ ...per, certainty: 'unverified' }, { kind: 'person', id: 'p_dup1', given: 'Per', surname: 'Nyström', sex: 'M', certainty: 'probable', createdAt: now }]);
    await app.mergePersons(per.id, 'p_dup1');
    const a = app.ALL.persons[per.id].certainty;
    // an attested copy merged into the probable one: attested
    await app.Store.put({ kind: 'person', id: 'p_dup2', given: 'Per', surname: 'Nyström', sex: 'M', createdAt: now });
    await app.mergePersons(per.id, 'p_dup2');
    return [a, 'certainty' in app.ALL.persons[per.id], !!app.ALL.persons.p_dup1, !!app.ALL.persons.p_dup2];
  });
  expect(r).toEqual(['probable', false, false, false]);

  const id = await byGiven(page, 'Harald');
  await page.evaluate(async (id) => { await app.Store.put({ ...app.P(id), certainty: 'unverified' }); }, id);
  await page.goto('/?enkelt#trad');
  await expect.poll(() => page.evaluate(() => document.body.classList.contains('simple'))).toBe(true);
  await treeAround(page, id);
  await expect(cardOf(page, id)).toHaveClass(/cert-unverified/);
  await page.evaluate((id) => app.select('person', id), id);
  await expect(page.locator('#panel span.cert-tag')).toHaveText(/Overifierad/);
  await expect(page.locator('#panel [data-cert]')).toHaveCount(0);
  await page.click('#panel [data-act=edit]');
  await expect(page.locator('.ov .certpick input:checked')).toHaveValue('unverified');
});
