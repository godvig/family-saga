import { test, expect, wire } from './fixtures.mjs';
import { ROW, LISA, visitor, somebody, ready, broken, fill, room, put, job, remove, look, inDb, beside, sharing, hold, view, toast, row, button, says } from './archive.mjs';

/* The app open in two tabs of one browser. They share the database and the list of shared trees, and neither may undo what the other has done.
   Fictional people only. */

const ELSEWHERE = 'Släktsagan är öppen i en annan flik';

/** One more tab in somebody's browser. */
async function tab({ ctx, server }, url = '/') { const page = await ctx.newPage(); await wire(page, server); await page.goto(url); await ready(page); return page; }
/** Somebody goes back to a tab, and it has read what there is to read. */
const back = (page, event = 'focus') => page.evaluate(async (event) => { (event === 'focus' ? window : document).dispatchEvent(new Event(event)); await 0; await app.Store._saving; }, event);
const publish = (page) => page.evaluate(() => app.Share.publish());
const link = (page) => page.evaluate(() => app.Share.link());
/** Somebody else with a link to the tree, in a browser of their own. */
async function relative(browser, server, url) { const v = await visitor(browser, server); await v.page.goto(url); await ready(v.page); await v.page.evaluate(() => { app.Share.st.name = 'Anna'; app.Share.save(); }); return v; }
/**
 * A tab with an older version of the app. It has the archive as it is now, and what this gives makes it save that with a change, over whatever is there.
 * marks: the version that says which copy it saves. Those before it did not.
 */
async function olderTab(page, marks) {
  const had = await page.evaluate(() => app.IDB.aget(app.Share.lsKey())); let n = had.mark.n;
  return (occupation) => page.evaluate(async ({ had: { mark, ...o }, marks, n, occupation }) => {
    const sara = Object.values(o.persons).find((p) => p.given === 'Sara'); o.persons[sara.id] = { ...sara, occupation, updatedAt: new Date().toISOString() };
    if (marks) o.mark = { ...mark, at: new Date().toISOString(), page: 'oldertab', n, on: mark.page + ':' + mark.n };
    await app.IDB.tx('readwrite', (st) => st.put(o, app.Share.lsKey()), 'archive');
  }, { had, marks, n: ++n, occupation });
}

for (const share of [false, true]) test(`${share ? 'a shared tree' : 'an archive'} open in two tabs: neither undoes what the other has done`, async ({ browser }) => {
  const v = await somebody(browser, { share }), a = v.page, b = await tab(v), both = { people: 11, lisa: true, harald: true, sara: 'smed' }, after = { people: 10, lisa: true, harald: false, sara: 'timmerman' };
  await put(b, LISA); await job(a, 'smed'); expect(await inDb(a)).toEqual(both); expect(await look(a)).toEqual(both);
  await remove(a, 'Harald'); await job(b, 'timmerman'); expect(await inDb(b)).toEqual(after); expect(await look(b)).toEqual(after); // somebody who is removed stays removed, and the latest change of a person counts
  for (const page of [a, b]) {
    await page.reload(); await ready(page); expect(await look(page)).toEqual(after); await expect(row(page)).toBeHidden(); expect(await toast(page).count()).toBe(0);
    if (share) expect(await sharing(page)).toEqual({ version: 1, listed: 1, toPublish: 3 });
  }
  expect(await beside(a)).toEqual([]); await v.ctx.close();
});

for (const event of ['focus', 'visibilitychange']) test(`going back to a tab shows what has been done in another, and only then does undo start over: ${event}`, async ({ browser }) => {
  const v = await somebody(browser), a = v.page, b = await tab(v), undo = a.locator('#undoBtn'); await a.evaluate(() => { location.hash = 'personer'; });
  await job(a, 'smed'); await expect(undo).toBeEnabled(); await back(b, event); expect(await look(b)).toMatchObject({ sara: 'smed' });
  await b.evaluate(() => app.Store.saveNow()); await back(a, event); await expect(undo).toBeEnabled(); // saved again, with nothing new
  await put(b, LISA); await expect(view(a)).not.toContainText('Lisa Påhittad'); await back(a, event);
  expect(await look(a)).toEqual({ people: 11, lisa: true, harald: true, sara: 'smed' }); await expect(view(a)).toContainText('Lisa Påhittad'); await expect(undo).toBeDisabled();
  await v.ctx.close();
});

test('a tab where nothing is done does not undo what waits to be published in another, when somebody else publishes', async ({ browser }) => {
  const v = await somebody(browser, { share: true }), a = v.page, b = await tab(v), anna = await relative(browser, v.server, await link(a));
  await put(b, LISA); await job(anna.page, 'smed'); await publish(anna.page);
  await a.evaluate(() => app.Share.check(true)); await a.evaluate(() => app.Store.settled()); expect(await inDb(b)).toMatchObject({ people: 11, lisa: true });
  await b.evaluate(() => app.Share.pull(true)); await b.evaluate(() => app.Store.settled()); await back(a);
  for (const page of [a, b]) { expect(await look(page)).toEqual({ people: 11, lisa: true, harald: true, sara: 'smed' }); expect(await sharing(page)).toEqual({ version: 2, listed: 2, toPublish: 1 }); await expect(page.locator('#status span')).toHaveText('1 att publicera'); }
  await v.ctx.close(); await anna.ctx.close();
});

test('what is published in one tab is published in the other too, and what waits there goes along', async ({ browser }) => {
  const v = await somebody(browser, { share: true }), a = v.page, b = await tab(v);
  await job(a, 'smed'); await publish(a); await a.evaluate(() => app.Store.settled()); await back(b); expect(await look(b)).toMatchObject({ sara: 'smed' }); expect(await sharing(b)).toEqual({ version: 2, listed: 2, toPublish: 0 }); await expect(b.locator('#status span')).toHaveText('Delat');
  await put(a, LISA); await publish(b); await b.evaluate(() => app.Store.settled()); expect(await sharing(b)).toEqual({ version: 3, listed: 3, toPublish: 0 });
  await back(a); expect(await sharing(a)).toEqual({ version: 3, listed: 3, toPublish: 0 });
  const anna = await relative(browser, v.server, await link(a)); expect(await look(anna.page)).toEqual({ people: 11, lisa: true, harald: true, sara: 'smed' });
  await v.ctx.close(); await anna.ctx.close();
});

test('a tree that is shared in one tab is not forgotten by another', async ({ browser }) => {
  const v = await somebody(browser), a = v.page, b = await tab(v);
  const id = await b.evaluate(async () => { app.Share.st.name = 'Adam'; app.Share.save(); const id = await app.Share.create(); await app.Store.settled(); return id; });
  await a.evaluate(() => { app.Share.save(); }); await b.reload(); await ready(b);
  expect(await b.evaluate(() => app.Share.st.active)).toBe(id); expect(await sharing(b)).toEqual({ version: 1, listed: 1, toPublish: 0 });
  await a.click('#shareBtn'); await a.click(`.ov [data-sw="${id}"]`); await expect.poll(() => a.evaluate(() => app.Share.st.active)).toBe(id); expect(await link(a)).toBe(await link(b)); expect(await a.evaluate(() => app.Share.st.name)).toBe('Adam');
  await v.ctx.close();
});

test('each tab opens its own tree when it is loaded again', async ({ browser }) => {
  const v = await somebody(browser, { share: true }), a = v.page, id = await a.evaluate(() => app.Share.st.active), b = await tab(v), active = (page) => page.evaluate(() => app.Share.st.active);
  await b.evaluate(() => app.Share.switchTo(null)); await put(b, LISA);
  for (let i = 0; i < 2; i++) { await a.reload(); await ready(a); expect(await active(a)).toBe(id); expect(await look(a)).toMatchObject({ people: 10 }); await b.reload(); await ready(b); expect(await active(b)).toBe(null); expect(await look(b)).toMatchObject({ people: 11 }); }
  await v.ctx.close();
});

for (const marks of [false, true]) for (const share of [false, true]) test(`an older version of the app in another tab saves over ${share ? 'a shared tree' : 'an archive'}: this one stops and says so, and nothing is lost${marks ? ', also when that version marks what it saves' : ''}`, async ({ browser }) => {
  const v = await somebody(browser, { share }), page = v.page, save = await olderTab(page, marks), theirs = { people: 10, lisa: false, harald: true, sara: 'smed' };
  await put(page, LISA); await remove(page, 'Harald'); await save('smed'); await page.evaluate(() => app.select('person', 'p_lisa'));
  await back(page); await expect(view(page).locator('h2')).toHaveText(ELSEWHERE); await expect(page.locator('#panel')).not.toHaveClass(/open/); await expect(page.locator('#undoBtn')).toBeHidden();
  await put(page, { ...LISA, occupation: 'piga' }); expect(await inDb(page)).toEqual(theirs); await expect(view(page).locator('h2')).toHaveText(ELSEWHERE); // from a dialog that was open
  await page.click('#shareBtn'); await expect(toast(page)).toHaveText('Tryck på ”Fortsätt här” först.'); if (share) { await publish(page); await page.evaluate(() => app.Share.check(true)); expect(Object.keys(Object.values(v.server.ver)[0])).toEqual(['1']); }
  await button(page, 'Fortsätt här').click(); await expect(view(page).locator('h2').filter({ hasText: ELSEWHERE })).toHaveCount(0); await ready(page);
  expect(await look(page)).toEqual({ ...theirs, people: 11, lisa: true }); expect(await page.evaluate(() => app.ALL.persons.p_lisa.occupation)).toBe('piga'); await says(page, ROW.joined); await expect.poll(() => beside(page)).toEqual([]);
  if (share) expect(await sharing(page)).toMatchObject({ version: 1, toPublish: 2 });
  await save('timmerman'); await job(page, 'smed'); await expect(view(page).locator('h2')).toHaveText(ELSEWHERE); expect(await inDb(page)).toMatchObject({ lisa: false, sara: 'timmerman' }); // the other tab is still open
  await v.ctx.close();
});

test('an older version of the app in another tab that only goes on from what is here is followed', async ({ browser }) => {
  const v = await somebody(browser), page = v.page, save = await olderTab(page, true);
  await save('smed'); await back(page); expect(await look(page)).toMatchObject({ sara: 'smed' }); await save('piga'); await save('timmerman'); await back(page); expect(await look(page)).toMatchObject({ people: 10, sara: 'timmerman' });
  await expect(view(page).locator('h2').filter({ hasText: ELSEWHERE })).toHaveCount(0); await v.ctx.close();
});

test('what one tab keeps beside the database, for lack of room, is not lost to the other', async ({ browser }) => {
  const v = await somebody(browser), a = v.page, b = await tab(v); await fill(a);
  await put(b, LISA); await says(b, ROW.reserve); await job(a, 'smed'); await says(a, ROW.reserve); expect(await look(a)).toEqual({ people: 11, lisa: true, harald: true, sara: 'smed' });
  await remove(a, 'Harald'); await back(b); expect(await look(b)).toEqual({ people: 10, lisa: true, harald: false, sara: 'smed' }); expect(await beside(b)).toEqual(['klansagan-v1-reserve']);
  await room(b); await job(b, 'timmerman'); await expect(row(b)).toBeHidden(); expect(await beside(b)).toEqual([]); const after = { people: 10, lisa: true, harald: false, sara: 'timmerman' }; expect(await inDb(b)).toEqual(after);
  await back(a); expect(await look(a)).toEqual(after); await expect(row(a)).toBeHidden(); await job(a, 'piga'); expect(await inDb(a)).toEqual({ ...after, sara: 'piga' }); await a.reload(); await ready(a); await expect(row(a)).toBeHidden(); expect(await look(a)).toEqual({ ...after, sara: 'piga' });
  await v.ctx.close();
});

test('a tab that cannot read the archive keeps what is done there beside it, and another tab leaves that alone', async ({ browser }) => {
  const v = await somebody(browser), a = v.page, b = await tab(v); await broken(b, true); await b.reload(); await button(b, 'Börja med ett tomt arkiv').click(); await put(b, LISA); await says(b, ROW.unread);
  await job(a, 'smed'); await back(a); expect(await look(a)).toMatchObject({ people: 10, lisa: false, sara: 'smed' }); await expect(row(a)).toBeHidden(); expect(await beside(a)).toEqual(['klansagan-v1-reserve']);
  await broken(b, false); await row(b).getByRole('button', { name: 'Försök igen' }).click(); await expect.poll(() => look(b).catch(() => null)).toEqual({ people: 11, lisa: true, harald: true, sara: 'smed' }); await says(b, ROW.joined);
  await b.evaluate(() => app.Store.settled()); await back(a); expect(await look(a)).toMatchObject({ people: 11, lisa: true }); await v.ctx.close();
});

test('a new edit link that is made in one tab is the one the other tab has, and publishes with', async ({ browser }) => {
  const v = await somebody(browser, { share: true }), a = v.page, b = await tab(v), old = await link(a);
  await a.evaluate(() => app.Share.rekey('edit')); await a.evaluate(() => app.Store.settled()); await put(b, LISA); await publish(b); await expect(toast(b).filter({ hasText: 'Publicerat! Version 3' })).toHaveCount(1); await back(a);
  for (const page of [a, b, a, b]) { expect(await link(page)).not.toBe(old); expect(await link(page)).toBe(await link(a)); expect(await sharing(page)).toMatchObject({ version: 3, toPublish: 0 }); await page.reload(); await ready(page); }
  await v.ctx.close();
});

test('somebody who is locked out in one tab is so in the other, and nothing that readers do not see comes back', async ({ browser }) => {
  const v = await somebody(browser, { share: true }), anna = await relative(browser, v.server, await link(v.page)), a = anna.page, b = await tab(anna), born = await a.evaluate(() => Object.values(app.ALL.persons).find((p) => p.given === 'Sara').birthDate); expect(born).toMatch(/^\d{4}-\d\d-\d\d$/);
  await v.page.evaluate(() => app.Share.rekey('edit')); await a.evaluate(() => app.Share.pull(true)); await a.evaluate(() => app.Store.settled()); await job(b, 'smed'); await a.evaluate(() => app.Store.settled());
  for (const page of [a, b]) { expect(await page.evaluate(() => [app.Share.readOnly(), app.Store.canEdit, app.Share.cur().lostEdit])).toEqual([true, false, true]); expect(await page.evaluate(async () => JSON.stringify([app.ALL, await app.IDB.aget(app.Share.lsKey()), Object.values(localStorage)]))).not.toContain(born); }
  // and with the new link in one of them, both can edit again
  await b.goto('about:blank'); await b.goto(await link(v.page)); await ready(b); await back(a);
  for (const page of [a, b]) { expect(await page.evaluate(() => [app.Share.readOnly(), app.Store.canEdit])).toEqual([false, true]); expect(await page.evaluate(() => JSON.stringify(app.ALL))).toContain(born); expect(await sharing(page)).toMatchObject({ version: 2, toPublish: 0 }); }
  await v.ctx.close(); await anna.ctx.close();
});

test('while the example is open in one tab, its archive follows what is done in the other', async ({ browser }) => {
  const v = await somebody(browser), a = v.page, b = await tab(v), people = () => a.evaluate(() => Object.keys(app.ALL.persons).length);
  await a.evaluate(() => { app.Store.put({ ...Object.values(app.ALL.persons).find((p) => p.given === 'Sara'), occupation: 'smed' }); app.loadDemo(); }); const kings = await people(); expect(kings).toBeGreaterThan(30);
  await put(b, LISA); await a.evaluate(() => app.Store.settled()); await back(a); expect(await people()).toBe(kings); expect(await inDb(b)).toEqual({ people: 11, lisa: true, harald: true, sara: 'smed' });
  await a.evaluate(() => app.exitDemo(true)); expect(await look(a)).toEqual({ people: 11, lisa: true, harald: true, sara: 'smed' }); await v.ctx.close();
});

for (const [what, run] of [['when changes are thrown away', () => app.Share.discard()], ['when an older version is brought back', () => app.Share.restore(1)]]) for (const meanwhile of ['another archive', 'the example']) test(`the published version stays out of ${meanwhile} that is opened while it is on its way: ${what}`, async ({ browser }) => {
  const { server, ctx, page } = await somebody(browser, { share: true }), id = await page.evaluate(() => app.Share.st.active), to = (id) => page.evaluate((id) => app.Share.switchTo(id), id), people = () => page.evaluate(() => Object.keys(app.ALL.persons).length);
  await to(null); await put(page, LISA); await to(id); await job(page, 'smed'); await publish(page); await remove(page, 'Harald');
  const arrive = hold(server), done = page.evaluate(run); await arrive.asked; await page.evaluate((example) => (example ? app.loadDemo() : app.Share.switchTo(null)), meanwhile === 'the example'); const open = await people(); arrive(); await done; expect(await people()).toBe(open);
  if (meanwhile === 'the example') await page.evaluate(() => app.exitDemo(true)); else { expect(await look(page)).toEqual({ people: 11, lisa: true, harald: true, sara: '' }); expect(await inDb(page)).toMatchObject({ people: 11, lisa: true }); await to(id); }
  expect(await look(page)).toEqual({ people: 9, lisa: false, harald: false, sara: 'smed' }); expect(await sharing(page)).toMatchObject({ version: 2, toPublish: 1 });
  await page.evaluate(run); expect(await look(page)).toEqual({ people: 10, lisa: false, harald: true, sara: what.includes('older') ? '' : 'smed' }); // and it is there when nothing comes in between
  await ctx.close();
});

for (const [what, fn, run, version] of [['published', 'kl_publish2', () => app.Share.publish(), 2], ['shared', 'kl_create_tree', () => app.Share.create(), 1], ['given a new link', 'kl_rekey', () => app.Share.rekey('edit'), 2]]) test(`a change while a tree is being ${what} waits to be published`, async ({ browser }) => {
  const { server, ctx, page } = await somebody(browser, { share: what !== 'shared' }); await page.evaluate(() => { app.Share.st.name = 'Adam'; }); await job(page, 'smed');
  const arrive = hold(server, fn), done = page.evaluate(run); await arrive.asked; await put(page, LISA); arrive(); await done; expect(await sharing(page)).toMatchObject({ version, toPublish: 1 });
  let anna = await relative(browser, server, await link(page)); expect(await look(anna.page)).toEqual({ people: 10, lisa: false, harald: true, sara: 'smed' }); await anna.ctx.close();
  await publish(page); expect(await sharing(page)).toMatchObject({ version: version + 1, toPublish: 0 }); anna = await relative(browser, server, await link(page)); expect(await look(anna.page)).toMatchObject({ people: 11, lisa: true });
  await ctx.close(); await anna.ctx.close();
});
