import { test, expect, wire, importExample, jpeg } from './fixtures.mjs';
import { ROW, LISA, visitor, somebody, ready, broken, fill, room, put, job, remove, look, inDb, beside, sharing, hold, view, toast, row, button, says, quiet } from './archive.mjs';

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
    await page.reload(); await ready(page); expect(await look(page)).toEqual(after); await quiet(page); expect(await toast(page).count()).toBe(0);
    if (share) expect(await sharing(page)).toEqual({ version: 1, listed: 1, toPublish: 3 });
  }
  expect(await beside(a)).toEqual([]); await v.ctx.close();
});

for (const event of ['focus', 'visibilitychange']) test(`going back to a tab shows what has been done in another, and only then does undo start over: ${event}`, async ({ browser }) => {
  const v = await somebody(browser), a = v.page, b = await tab(v), undo = a.locator('#undoBtn'), saved = () => a.evaluate(async () => (await app.IDB.aget('klansagan-v1')).mark); await a.evaluate(() => { location.hash = 'personer'; });
  await job(a, 'smed'); await expect(undo).toBeEnabled(); const was = await saved(); await back(b, event); expect(await look(b)).toMatchObject({ sara: 'smed' }); await b.evaluate(() => app.Store.settled()); expect(await saved()).toEqual(was); // looked at, and not saved again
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

test('a tab that is found to be behind an older version shares nothing, also from a dialog that was open', async ({ browser }) => {
  const v = await somebody(browser), page = v.page, save = await olderTab(page, true); await page.evaluate(() => { app.Share.st.name = 'Adam'; }); await put(page, LISA); await page.click('#shareBtn'); await save('smed');
  await page.click('#shCreate'); await expect(view(page).locator('h2')).toHaveText(ELSEWHERE); await expect(page.locator('.ov')).toHaveCount(0); expect(Object.keys(v.server.trees)).toEqual([]); expect(await toast(page).count()).toBe(0); await v.ctx.close();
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
  await back(a); expect(await look(a)).toEqual(after); await quiet(a); await job(a, 'piga'); expect(await inDb(a)).toEqual({ ...after, sara: 'piga' }); await a.reload(); await ready(a); await quiet(a); expect(await look(a)).toEqual({ ...after, sara: 'piga' });
  await v.ctx.close();
});

test('a tab that cannot read the archive keeps what is done there beside it, and another tab leaves that alone', async ({ browser }) => {
  const v = await somebody(browser), a = v.page, b = await tab(v); await broken(b, true); await b.reload(); await button(b, 'Börja med ett tomt arkiv').click(); await put(b, LISA); await says(b, ROW.unread);
  await job(a, 'smed'); await back(a); expect(await look(a)).toMatchObject({ people: 10, lisa: false, sara: 'smed' }); await expect(row(a)).toBeHidden(); expect(await beside(a)).toEqual(['klansagan-v1-reserve']);
  await broken(b, false); await row(b).getByRole('button', { name: 'Försök igen' }).click(); await expect.poll(() => look(b).catch(() => null)).toEqual({ people: 11, lisa: true, harald: true, sara: 'smed' }); await says(b, ROW.joined);
  await b.evaluate(() => app.Store.settled()); await back(a); expect(await look(a)).toMatchObject({ people: 11, lisa: true }); await says(a, ROW.joined);
  await row(a).getByRole('button', { name: 'Stäng' }).click(); await quiet(a); await back(b); await quiet(b); await b.reload(); await ready(b); await quiet(b); await v.ctx.close(); // read once, in one of them
});

test('a new edit link that is made in one tab is the one the other tab has, and publishes with', async ({ browser }) => {
  const v = await somebody(browser, { share: true }), a = v.page, b = await tab(v), old = await link(a);
  await a.evaluate(() => app.Share.rekey('edit')); await a.evaluate(() => app.Store.settled()); await put(b, LISA); await publish(b); await expect(toast(b).filter({ hasText: 'Publicerat! Version 3' })).toHaveCount(1); await back(a);
  for (const page of [a, b, a, b]) { expect(await link(page)).not.toBe(old); expect(await link(page)).toBe(await link(a)); expect(await sharing(page)).toMatchObject({ version: 3, toPublish: 0 }); await page.reload(); await ready(page); }
  await v.ctx.close();
});

test('somebody who is locked out in one tab is so in the other, and nothing that readers do not see comes back', async ({ browser }) => {
  const v = await somebody(browser, { share: true }), anna = await relative(browser, v.server, await link(v.page)), a = anna.page, b = await tab(anna), born = await a.evaluate(() => Object.values(app.ALL.persons).find((p) => p.given === 'Sara').birthDate); expect(born).toMatch(/^\d{4}-\d\d-\d\d$/); await expect(toast(a)).toHaveText(/^Du är med i ett delat släktträd/);
  await v.page.evaluate(() => app.Share.rekey('edit')); await a.evaluate(() => app.Share.pull(true)); await a.evaluate(() => app.Store.settled()); await job(b, 'smed'); await a.evaluate(() => app.Store.settled());
  for (const page of [a, b]) { await expect(toast(page)).toHaveText(/^Redigeringslänken till det här trädet har bytts ut\./); expect(await page.evaluate(() => [app.Share.readOnly(), app.Store.canEdit, app.Share.cur().lostEdit, app.Share.news()])).toEqual([true, false, true, null]); expect(await page.evaluate(async () => JSON.stringify([app.ALL, await app.IDB.aget(app.Share.lsKey()), Object.values(localStorage)]))).not.toContain(born); }
  // and with the new link in one of them, both can edit again
  await b.goto('about:blank'); await b.goto(await link(v.page)); await ready(b); await back(a);
  for (const page of [a, b]) { expect(await page.evaluate(() => [app.Share.readOnly(), app.Store.canEdit])).toEqual([false, true]); expect(await page.evaluate(() => JSON.stringify(app.ALL))).toContain(born); expect(await sharing(page)).toMatchObject({ version: 2, toPublish: 0 }); }
  await v.ctx.close(); await anna.ctx.close();
});

test('while the example is open in one tab, its archive follows what is done in the other', async ({ browser }) => {
  const v = await somebody(browser), a = v.page, b = await tab(v), people = () => a.evaluate(() => Object.keys(app.ALL.persons).length);
  await a.evaluate(() => { app.Store.put({ ...Object.values(app.ALL.persons).find((p) => p.given === 'Sara'), occupation: 'smed' }); app.loadDemo(); }); const kings = await people(); expect(kings).toBeGreaterThan(30);
  await put(b, LISA); await a.evaluate(() => app.Store.settled()); await back(a); expect(await people()).toBe(kings); expect(await inDb(b)).toEqual({ people: 11, lisa: true, harald: true, sara: 'smed' });
  await a.evaluate(() => app.exitDemo(true)); expect(await look(a)).toEqual({ people: 11, lisa: true, harald: true, sara: 'smed' });
  await a.evaluate(() => app.loadDemo()); await remove(b, 'Harald'); await a.evaluate(() => app.exitDemo(true)); await a.evaluate(() => app.Store.settled()); expect(await look(a)).toEqual({ people: 10, lisa: true, harald: false, sara: 'smed' }); await v.ctx.close(); // also when nobody has been away from the tab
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

test('somebody who is writing is left in peace by what another tab has saved, and sees it when they are done', async ({ browser }) => {
  const v = await somebody(browser), a = v.page, b = await tab(v), notes = a.locator('#notes'), sara = await a.evaluate(() => { location.hash = 'personer'; const id = Object.values(app.ALL.persons).find((p) => p.given === 'Sara').id; app.select('person', id); return id; });
  await notes.fill('Gifte om sig'); await job(b, 'smed'); await put(b, LISA); await back(a); await expect(notes).toBeFocused(); await expect(notes).toHaveValue('Gifte om sig'); await expect(view(a)).not.toContainText('Lisa Påhittad');
  await notes.press('End'); await notes.pressSequentially(' med Per'); await a.locator('#home').focus(); await expect(view(a)).toContainText('Lisa Påhittad'); await a.evaluate(() => app.Store.settled());
  for (const page of [a, b]) { await back(page); expect(await page.evaluate((id) => { const { notes, occupation } = app.ALL.persons[id]; return { notes, occupation }; }, sara)).toEqual({ notes: 'Gifte om sig med Per', occupation: 'smed' }); }
  await a.locator('#cmText').fill('Vem var Per?'); await a.locator('#home').focus(); await job(b, 'piga'); await back(a); await a.waitForTimeout(400); await expect(a.locator('#cmText')).toHaveValue('Vem var Per?'); // written, but not sent
  await notes.fill('Flyttade'); await remove(b, 'Sara'); await back(a); await expect(a.locator('#panel')).not.toHaveClass(/open/); await a.evaluate(() => app.Store.settled()); expect(await look(a)).toEqual({ people: 10, lisa: true, harald: true, sara: '' }); expect(await look(b)).toMatchObject({ people: 10 }); expect(v.errors).toEqual([]); // there is nobody left to write about
  await v.ctx.close();
});

test('a button in the panel, a photo and a voice memory that are open: what is done there is done with the person as another tab has left them', async ({ browser }) => {
  const v = await somebody(browser), a = v.page, b = await tab(v), photo = await jpeg(a), GONE = 'Filen är redan borttagen.', shown = a.locator('.lightbox');
  const id = await a.evaluate(async (photo) => {
    const sara = Object.values(app.ALL.persons).find((p) => p.given === 'Sara'), media = []; for (const caption of ['Ett', 'Två', 'Tre']) media.push({ url: 'kl:' + await app.storeBlob(photo), contentType: 'image/jpeg', name: 'bild.jpg', caption });
    for (const caption of ['Farmor', 'Farfar']) media.push({ url: 'kl:' + await app.storeBlob('data:audio/webm;base64,AAAA'), contentType: 'audio/webm', name: 'röst', caption });
    await app.Store.put({ kind: 'source', id: 's1', title: 'Påhittad bok', type: 'Övrigt' }); await app.Store.put({ ...sara, media, citations: [{ id: 'c1', sourceId: 's1' }, { id: 'c2', sourceId: 's1' }] }); await app.Store.saveNow(); location.hash = 'personer'; app.select('person', sara.id); return sara.id;
  }, photo);
  const sara = async () => { await a.evaluate(() => app.Store.settled()); return a.evaluate((id) => { const p = app.ALL.persons[id]; return [p.notes || '', p.occupation || '', p.citations.length, p.media.map((m) => m.caption + (m.profile ? '*' : ''))]; }, id); };
  const without = async (caption) => { await back(b); await b.evaluate(async ([id, caption]) => { const p = app.ALL.persons[id]; await app.Store.put({ ...p, media: p.media.filter((m) => m.caption !== caption) }); await app.Store.saveNow(); }, [id, caption]); await back(a); };
  await back(b); await a.fill('#notes', 'Gifte om sig'); await job(b, 'smed'); await back(a); await a.click('#panel [data-delcite]'); expect(await sara()).toEqual(['Gifte om sig', 'smed', 1, ['Ett', 'Två', 'Tre', 'Farmor', 'Farfar']]); // somebody is writing, so what the other tab has done is here but not drawn
  await a.locator('#panel [data-media]').nth(1).click(); await without('Ett'); await a.fill('#lbCap', 'Bröllopet'); await a.click('#lbSave'); expect((await sara())[3]).toEqual(['Bröllopet', 'Tre', 'Farmor', 'Farfar']);
  await a.click('#lbProf'); expect((await sara())[3]).toEqual(['Bröllopet*', 'Tre', 'Farmor', 'Farfar']); await a.locator('#panel [data-media]').nth(1).click(); await without('Bröllopet'); await a.click('#lbDel'); await a.click('.ov [data-ok]'); expect((await sara())[3]).toEqual(['Farmor', 'Farfar']);
  await a.locator('#panel [data-vedit]').nth(1).click(); await without('Farmor'); await a.fill('#veT', 'Farfar berättar'); await a.click('.ov [data-ok]'); expect((await sara())[3]).toEqual(['Farfar berättar']);
  await a.click('#panel [data-vedit]'); await without('Farfar berättar'); await a.click('.ov [data-ok]'); await expect(toast(a)).toHaveText(GONE); expect((await sara())[3]).toEqual([]);
  await a.evaluate(async ([id, photo]) => { await app.Store.put({ ...app.ALL.persons[id], media: [{ url: 'kl:' + await app.storeBlob(photo), contentType: 'image/jpeg', name: 'bild.jpg', caption: 'Fyra' }] }); await app.Store.saveNow(); }, [id, photo]);
  await a.click('#panel [data-media]'); await without('Fyra'); await a.click('#lbSave'); await expect(toast(a)).toHaveText(GONE); await expect(shown).toHaveCount(0); expect((await sara())[3]).toEqual([]); expect(v.errors).toEqual([]); await v.ctx.close();
});

test('a tab that nobody sees is not drawn until somebody goes back to it', async ({ browser }) => {
  const v = await somebody(browser), a = v.page, b = await tab(v), hide = (page, hidden) => page.evaluate((hidden) => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => hidden }); }, hidden); await a.evaluate(() => { location.hash = 'personer'; }); await expect(view(a)).toContainText('Harald'); await a.waitForTimeout(400); // what the import has started is over
  await hide(a, true); await put(b, LISA); await a.evaluate(() => app.Share.check(true)); await a.evaluate(() => app.Store.look()); expect(await look(a)).toMatchObject({ people: 11, lisa: true }); await expect(view(a)).not.toContainText('Lisa Påhittad');
  await hide(a, false); await back(a, 'visibilitychange'); expect(await view(a).textContent()).toContain('Lisa Påhittad'); await v.ctx.close();
});

test('the copy that a closed tab has left beside the database is gone when another tab has what it saved', async ({ browser }) => {
  const v = await somebody(browser), a = v.page, b = await tab(v); await put(b, LISA);
  // the page is gone just when the database is done, before it has tidied up
  await b.evaluate(async () => { app.Store.put({ ...Object.values(app.ALL.persons).find((p) => p.given === 'Sara'), occupation: 'smed' }); const done = app.Store.saveNow(true), left = localStorage.getItem('klansagan-v1-reserve'); await done; localStorage.setItem('klansagan-v1-reserve', left); }); await b.close();
  await a.evaluate(async () => { app.Store.del('person', Object.values(app.ALL.persons).find((p) => p.given === 'Harald').id); await app.Store.look(); await app.Store.settled(); }); // with a change of its own that is not saved yet
  const after = { people: 10, lisa: true, harald: false, sara: 'smed' }; expect(await inDb(a)).toEqual(after); expect(await beside(a)).toEqual([]);
  await a.reload(); await ready(a); expect(await look(a)).toEqual(after); await quiet(a); await v.ctx.close();
});

test('changes that are thrown away in one tab, or undone by an older version, do not come back from the other', async ({ browser }) => {
  const v = await somebody(browser, { share: true }), a = v.page, b = await tab(v); await job(a, 'smed'); await publish(a); await back(b);
  await put(b, LISA); await a.evaluate(() => app.Share.discard()); await a.evaluate(() => app.Store.settled()); expect(await look(a)).toEqual({ people: 10, lisa: false, harald: true, sara: 'smed' });
  await remove(b, 'Harald'); expect(await look(b)).toEqual({ people: 9, lisa: false, harald: false, sara: 'smed' }); await a.evaluate(() => app.Share.restore(1)); await a.evaluate(() => app.Store.settled()); await back(b);
  for (const page of [a, b]) { expect(await look(page)).toEqual({ people: 10, lisa: false, harald: true, sara: '' }); expect(await sharing(page)).toEqual({ version: 2, listed: 2, toPublish: 1 }); }
  await v.ctx.close();
});

test('a list of shared trees that an older version of the app writes over loses neither a tree nor a new link', async ({ browser }) => {
  const v = await somebody(browser, { share: true }), a = v.page, id = await a.evaluate(() => app.Share.st.active), had = await a.evaluate(() => localStorage.getItem('klansagan-shares')), b = await tab(v), old = await link(a);
  const older = () => a.evaluate((had) => { const l = JSON.parse(had); l.trees[Object.keys(l.trees)[0]].uploaded = { photo: 1 }; localStorage.setItem('klansagan-shares', JSON.stringify(l)); }, had), list = () => a.evaluate(() => { const l = JSON.parse(localStorage.getItem('klansagan-shares')); return Object.values(l.trees).map((t) => [t.e, t.uploaded]); });
  await a.evaluate(() => app.Share.rekey('edit')); await a.evaluate(() => app.Share.switchTo(null)); await put(a, LISA); await a.evaluate(() => app.Share.create()); await a.evaluate(() => app.Store.settled()); const all = await list(); expect(all.length).toBe(2);
  await older(); await back(a); expect((await list()).map(([e]) => e).sort()).toEqual(all.map(([e]) => e).sort()); await older(); await back(b); expect((await list()).length).toBe(1); // that tab never knew of the other tree
  await a.evaluate(() => app.Share.save()); expect((await list()).map(([e]) => e).sort()).toEqual(all.map(([e]) => e).sort()); expect((await list()).find(([e]) => e === all[0][0])).toEqual([all[0][0], { photo: 1 }]);
  await a.reload(); await ready(a); expect(await look(a)).toMatchObject({ people: 11, lisa: true }); await a.evaluate((id) => app.Share.switchTo(id), id); expect(await link(a)).not.toBe(old); expect(await sharing(a)).toMatchObject({ version: 2, toPublish: 0 }); await job(a, 'smed'); await publish(a); await a.evaluate(() => app.Store.settled()); expect(await sharing(a)).toEqual({ version: 3, listed: 3, toPublish: 0 });
  await v.ctx.close();
});

test('somebody who opens a new edit link keeps what they had not published, from any tab', async ({ browser }) => {
  const v = await somebody(browser, { share: true }), anna = await relative(browser, v.server, await link(v.page)), a = anna.page, b = await tab(anna);
  await put(a, LISA); await job(b, 'smed'); await v.page.evaluate(async () => { app.Share.st.name = 'Adam'; await app.Store.del('person', Object.values(app.ALL.persons).find((p) => p.given === 'Harald').id); await app.Share.rekey('edit'); });
  await publish(a); await expect(toast(a).last()).toContainText('Kunde inte publicera: länken saknar skrivrätt.'); const c = await tab(anna, await link(v.page)), all = { people: 10, lisa: true, harald: false, sara: 'smed' };
  expect(await look(c)).toEqual(all); expect(await sharing(c)).toEqual({ version: 2, listed: 2, toPublish: 2 }); await expect(row(c)).toBeHidden(); await back(b); await job(b, 'piga'); expect(await sharing(b)).toMatchObject({ version: 2, toPublish: 2 });
  await back(a); await publish(a); await a.evaluate(() => app.Store.settled()); await back(b); await back(c); for (const page of [a, b, c]) { expect(await look(page)).toEqual({ ...all, sara: 'piga' }); expect(await sharing(page)).toEqual({ version: 3, listed: 3, toPublish: 0 }); }
  await v.ctx.close(); await anna.ctx.close();
});

test('a reader without room in the database who gets the edit link has the whole tree, and is not told that two archives have been put together', async ({ browser }) => {
  const v = await somebody(browser, { share: true }), other = await visitor(browser, v.server), b = other.page, born = await v.page.evaluate(() => Object.values(app.ALL.persons).find((p) => p.given === 'Sara').birthDate), read = await v.page.evaluate(() => app.Share.readLink());
  await importExample(b); await b.evaluate(() => app.Store.settled()); await fill(b); await b.goto('about:blank'); await b.goto(read); await ready(b); expect(await b.evaluate(() => JSON.stringify(app.ALL))).not.toContain(born); expect(await beside(b)).toEqual(['klansagan-tree-reserve']); await remove(v.page, 'Harald'); await publish(v.page);
  for (const free of [false, true]) { if (free) await room(b); await b.goto('about:blank'); await b.goto(await link(v.page)); await ready(b); expect(await b.evaluate(() => [app.Share.readOnly(), JSON.stringify(app.ALL)])).toEqual([false, expect.stringContaining(born)]); expect(await sharing(b)).toMatchObject({ version: 2, toPublish: 0 }); expect(await look(b)).toMatchObject({ people: 9, harald: false }); await b.evaluate(() => app.Store.settled()); expect(await b.evaluate(() => [app.Store.here.place, app.Store.here.joined])).toEqual([free ? 'db' : 'reserve', false]); }
  await job(b, 'smed'); await b.reload(); await ready(b); expect(await look(b)).toMatchObject({ people: 9, sara: 'smed' }); await quiet(b); expect(await beside(b)).toEqual([]); await v.ctx.close(); await other.ctx.close();
});

test('a reader with two tabs has the latest version in both', async ({ browser }) => {
  const v = await somebody(browser, { share: true }), other = await visitor(browser, v.server), a = other.page; await a.goto(await v.page.evaluate(() => app.Share.readLink())); await ready(a); const b = await tab(other);
  await put(v.page, LISA); await remove(v.page, 'Harald'); await publish(v.page); await a.evaluate(() => app.Share.check(true)); await a.evaluate(() => app.Store.settled()); expect(await look(a)).toMatchObject({ people: 10, lisa: true, harald: false });
  await b.evaluate(() => app.Store.saveNow()); expect(await inDb(b)).toMatchObject({ people: 10, lisa: true, harald: false }); expect(await look(b)).toMatchObject({ people: 10, lisa: true, harald: false }); expect(await sharing(b)).toEqual({ version: 2, listed: 2, toPublish: 0 }); await expect(b.locator('#status span')).toHaveText('Läser');
  await v.ctx.close(); await other.ctx.close();
});

test('a version that another tab takes in while photos are on their way up is not written over', async ({ browser }) => {
  const v = await somebody(browser, { share: true }), a = v.page, b = await tab(v), anna = await relative(browser, v.server, await link(a)), photo = await jpeg(a);
  await a.evaluate(async (photo) => { const p = Object.values(app.ALL.persons).find((x) => x.given === 'Harald'); await app.Store.put({ ...p, media: [{ id: 'm1', url: 'kl:' + await app.storeBlob(photo), contentType: 'image/jpeg' }] }); await app.Store.saveNow(); }, photo);
  const arrive = hold(v.server, 'kl_put_blob'), done = publish(a); await arrive.asked; await job(anna.page, 'smed'); await publish(anna.page); await b.evaluate(() => app.Share.pull(true)); await b.evaluate(() => app.Store.settled()); await back(a); expect(await sharing(a)).toMatchObject({ version: 2, toPublish: 1 }); arrive(); expect(await done).toBe(true);
  await a.evaluate(() => app.Store.settled()); await back(b); await anna.page.evaluate(() => app.Share.pull(true)); for (const page of [a, b, anna.page]) { expect(await look(page)).toMatchObject({ people: 10, sara: 'smed' }); expect(await page.evaluate(() => Object.values(app.ALL.persons).find((x) => x.given === 'Harald').media.length)).toBe(1); expect(await sharing(page)).toMatchObject({ version: 3, toPublish: 0 }); }
  await v.ctx.close(); await anna.ctx.close();
});

for (const what of ['edit', 'read']) test(`new keys that one tab makes while another fetches the tree do not look like a link that is wrong: ${what}`, async ({ browser }) => {
  const v = await somebody(browser, { share: true }), a = v.page, b = await tab(v), arrive = hold(v.server), done = a.evaluate(() => app.Share.pull()); await arrive.asked;
  await b.evaluate((what) => app.Share.rekey(what), what); await b.evaluate(() => app.Store.settled()); arrive(); await done; await a.evaluate(() => app.Store.settled());
  for (const page of [a, b]) { expect(await sharing(page)).toEqual({ version: 2, listed: 2, toPublish: 0 }); expect(await page.evaluate(() => [app.Share.readOnly(), !!app.Share.cur().stale, !!app.Share.cur().lostEdit])).toEqual([false, false, false]); expect(await link(page)).toBe(await link(b)); }
  await expect(toast(a).filter({ hasText: /länken/i })).toHaveCount(0); await v.ctx.close();
});

test('a tree that is shared is in the list also when another archive is opened while it is on its way', async ({ browser }) => {
  const { server, ctx, page } = await somebody(browser, { share: true }), first = await page.evaluate(() => app.Share.st.active); await page.evaluate(() => app.Share.switchTo(null)); await put(page, LISA);
  const arrive = hold(server, 'kl_create_tree'), done = page.evaluate(() => app.Share.create()); await arrive.asked; await page.evaluate((id) => app.Share.switchTo(id), first); arrive(); expect(await done).toBe(null);
  expect(await page.evaluate(() => app.Share.st.active)).toBe(first); expect(await look(page)).toMatchObject({ people: 10, lisa: false }); await expect(toast(page).last()).toHaveText(/är delat\. Du hittar det under Dela\.$/);
  await page.reload(); await ready(page); await page.click('#shareBtn'); await page.click(`.ov [data-sw]:not([data-sw=""])`); await expect.poll(() => look(page)).toMatchObject({ people: 11, lisa: true }); expect(await sharing(page)).toEqual({ version: 1, listed: 1, toPublish: 0 }); await ctx.close();
});

test('an older version of the app that saves over the archive while the example is open does not close it, and says so afterwards', async ({ browser }) => {
  const v = await somebody(browser), page = v.page, save = await olderTab(page, true); await put(page, LISA); await page.evaluate(() => app.loadDemo()); const kings = await page.evaluate(() => Object.keys(app.ALL.persons).length);
  await save('smed'); await back(page); expect(await page.evaluate(() => Object.keys(app.ALL.persons).length)).toBe(kings); await expect(view(page).locator('h2').filter({ hasText: ELSEWHERE })).toHaveCount(0);
  await page.evaluate(() => app.exitDemo()); await expect(view(page).locator('h2')).toHaveText(ELSEWHERE); await button(page, 'Fortsätt här').click(); await expect(view(page).locator('h2').filter({ hasText: ELSEWHERE })).toHaveCount(0); await ready(page); expect(await look(page)).toMatchObject({ people: 11, lisa: true, sara: 'smed' });
  await v.ctx.close();
});

test('what a closed tab had to keep beside the database comes along when another tab saves', async ({ browser }) => {
  const v = await somebody(browser), a = v.page, b = await tab(v); await fill(b); await put(b, LISA); await says(b, ROW.reserve); await b.close(); await room(a);
  await job(a, 'smed'); const after = { people: 11, lisa: true, harald: true, sara: 'smed' }; expect(await inDb(a)).toEqual(after); expect(await beside(a)).toEqual([]);
  await a.reload(); await ready(a); expect(await look(a)).toEqual(after); await quiet(a); await v.ctx.close();
});

test('two tabs that both have to keep what is done there beside the database do not write over each other', async ({ browser }) => {
  const v = await somebody(browser), a = v.page, b = await tab(v), PER = { ...LISA, id: 'p_per', given: 'Per', sex: 'M' }, all = { people: 12, lisa: true, harald: true, sara: 'smed' };
  await broken(b, true); await b.reload(); await button(b, 'Börja med ett tomt arkiv').click(); await put(b, LISA); await says(b, ROW.unread); // it knows nothing of the others
  await fill(a); await job(a, 'smed'); await says(a, ROW.reserve); expect(await look(a)).toEqual({ ...all, people: 11 });
  await put(b, PER); expect(await look(b)).toEqual(all); await back(a); await job(a, 'piga'); expect(await look(a)).toEqual({ ...all, sara: 'piga' }); expect(await beside(a)).toEqual(['klansagan-v1-reserve']);
  await room(a); await job(a, 'smed'); expect(await inDb(a)).toEqual(all); expect(await beside(a)).toEqual([]); await says(a, ROW.joined); // somebody who was removed may have come back
  await v.ctx.close();
});

test('what is beside the database stays there until the database has it', async ({ browser }) => {
  const v = await somebody(browser), a = v.page, save = await olderTab(a, true), b = await tab(v); await fill(b); await put(b, LISA); await says(b, ROW.reserve); await b.close(); await room(a);
  await a.exposeFunction('meanwhile', () => save('smed')); // another tab saves when this one has read what there is, and not saved it yet
  expect(await a.evaluate(async () => {
    const { aget, aswap } = app.IDB, seen = [];
    app.IDB.aget = async (k) => { app.IDB.aget = aget; const c = await app.IDB.aget(k); await window.meanwhile(); return c; };
    app.IDB.aswap = async (...x) => { const there = !!localStorage.getItem('klansagan-v1-reserve'), other = await aswap.apply(app.IDB, x); seen.push([other ? 'refused' : 'saved', there]); return other; };
    await app.Store.loadLocal(); await app.Store.settled(); return seen;
  })).toEqual([['refused', true], ['saved', true]]);
  expect(await inDb(a)).toEqual({ people: 11, lisa: true, harald: true, sara: 'smed' }); expect(await beside(a)).toEqual([]); await v.ctx.close();
});

test('two tabs of a reader that fetch at the same time: the latest version counts', async ({ browser }) => {
  const v = await somebody(browser, { share: true }), other = await visitor(browser, v.server), a = other.page; await a.goto(await v.page.evaluate(() => app.Share.readLink())); await ready(a); const b = await tab(other);
  await put(v.page, LISA); await publish(v.page); const arrive = hold(v.server), done = a.evaluate(() => app.Share.check(true)); await arrive.asked;
  await b.evaluate(() => app.Share.check(true)); await b.evaluate(() => app.Store.settled()); expect(await inDb(b)).toMatchObject({ people: 11, lisa: true });
  await remove(v.page, 'Harald'); await publish(v.page); arrive(); await done; await a.evaluate(() => app.Store.settled()); await back(b); expect(await inDb(b)).toMatchObject({ people: 10, lisa: true, harald: false });
  for (const page of [a, b]) { expect(await look(page)).toMatchObject({ people: 10, lisa: true, harald: false }); expect(await sharing(page)).toEqual({ version: 3, listed: 3, toPublish: 0 }); }
  await v.ctx.close(); await other.ctx.close();
});

test('a version that arrives when another tab has fetched a later one is left alone', async ({ browser }) => {
  const v = await somebody(browser, { share: true }), a = v.page, b = await tab(v), anna = await relative(browser, v.server, await link(a)); await job(anna.page, 'smed'); await publish(anna.page);
  const arrive = hold(v.server, 'kl_get', { late: true }), done = a.evaluate(() => app.Share.pull()); await arrive.asked;
  await remove(anna.page, 'Harald'); await publish(anna.page); await b.evaluate(() => app.Share.check(true)); await b.evaluate(() => app.Store.settled()); await back(a); arrive(); await done; await a.evaluate(() => app.Store.settled());
  for (const page of [a, b]) { expect(await look(page)).toEqual({ people: 9, lisa: false, harald: false, sara: 'smed' }); expect(await sharing(page)).toEqual({ version: 3, listed: 3, toPublish: 0 }); }
  await v.ctx.close(); await anna.ctx.close();
});

test('a later version that another tab fetches before the answer to what this one has published is here stays', async ({ browser }) => {
  const v = await somebody(browser, { share: true }), a = v.page, b = await tab(v), anna = await relative(browser, v.server, await link(a)); await job(a, 'smed');
  const arrive = hold(v.server, 'kl_publish2', { late: true }), done = publish(a); await arrive.asked; await anna.page.evaluate(() => app.Share.pull(true)); await remove(anna.page, 'Harald'); await publish(anna.page);
  await b.evaluate(() => app.Share.pull(true)); await b.evaluate(() => app.Store.settled()); await back(a); arrive(); expect(await done).toBe(true); await a.evaluate(() => app.Store.settled());
  for (const page of [a, b]) { expect(await look(page)).toEqual({ people: 9, lisa: false, harald: false, sara: 'smed' }); expect(await sharing(page)).toEqual({ version: 3, listed: 3, toPublish: 0 }); }
  await v.ctx.close(); await anna.ctx.close();
});

test('somebody who opens the edit link has the whole tree, also when another tab saves what readers see at the same moment', async ({ browser }) => {
  const v = await somebody(browser, { share: true }), other = await visitor(browser, v.server), a = other.page, born = await v.page.evaluate(() => Object.values(app.ALL.persons).find((p) => p.given === 'Sara').birthDate), MAJA = { ...LISA, id: 'p_maja', given: 'Maja', birthDate: '2001-02-03' };
  await a.goto(await v.page.evaluate(() => app.Share.readLink())); await ready(a); const b = await tab(other);
  await b.exposeFunction('meanwhile', async () => { await put(v.page, MAJA); await publish(v.page); await a.evaluate(() => app.Share.check(true)); await a.evaluate(() => app.Store.settled()); });
  await b.evaluate(async (hash) => { const { aget } = app.IDB; app.IDB.aget = async (k) => { app.IDB.aget = aget; const c = await app.IDB.aget(k); await window.meanwhile(); return c; }; await app.Share.join({ ...KinCore.parseShareLink('', hash), hash }); }, new URL(await link(v.page)).hash);
  await b.reload(); await ready(b); await b.evaluate(() => app.Share.check(true)); await b.evaluate(() => app.Store.settled()); await back(a);
  for (const page of [a, b]) { expect(await page.evaluate(() => JSON.stringify(app.ALL))).toMatch(new RegExp(`${born}.*2001-02-03|2001-02-03.*${born}`)); expect(await sharing(page)).toEqual({ version: 2, listed: 2, toPublish: 0 }); }
  await v.ctx.close(); await other.ctx.close();
});

test('a tree that is published while another archive is opened leaves that one alone, and is as it was published when it is opened again', async ({ browser }) => {
  const { server, ctx, page } = await somebody(browser, { share: true }), id = await page.evaluate(() => app.Share.st.active), to = (id) => page.evaluate((id) => app.Share.switchTo(id), id), own = { people: 10, lisa: false, harald: true, sara: '' };
  await put(page, LISA); const arrive = hold(server, 'kl_publish2'), done = publish(page); await arrive.asked; await to(null); arrive(); expect(await done).toBe(true);
  await page.evaluate(() => app.Store.settled()); expect(await look(page)).toEqual(own); expect(await inDb(page)).toEqual(own);
  await to(id); await page.evaluate(() => app.Share.pull()); await page.evaluate(() => app.Store.settled()); expect(await look(page)).toEqual({ ...own, people: 11, lisa: true }); expect(await sharing(page)).toEqual({ version: 2, listed: 2, toPublish: 0 }); await ctx.close();
});
