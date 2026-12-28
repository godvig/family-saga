import { readFileSync, writeFileSync } from 'node:fs';
import { test, expect, fakeServer, wire, fresh, importExample, jpeg } from './fixtures.mjs';

/* A backup when the browser lacks photos or recordings, for a while or for good: what the file holds, what the user is told, and
   what happens when it is read in. Fictional people only. */

const ready = (page) => page.waitForFunction(() => typeof app !== 'undefined' && app.Store.loaded);
const toast = (page) => page.locator('.toast span'), line = (page) => page.locator('.bk-line');
const media = (page, given) => page.evaluate((given) => Object.values(app.ALL.persons).find((p) => p.given === given).media, given);

/** Harald has a photo and a recording about it, and so have those named here a photo. */
const files = async (page, ...others) => page.evaluate(async ({ photo, others }) => {
  const store = async (x) => 'kl:' + await app.storeBlob(x), one = (name) => Object.values({ ...app.ALL.persons, ...app.ALL.places }).find((x) => (x.given || x.name) === name);
  const jpg = async () => ({ url: await store(photo), thumb: await store(photo), tv: 2, contentType: 'image/jpeg', name: 'a.jpg' }), a = await jpg();
  await app.Store.put({ ...one('Harald'), media: [a, { url: await store('data:audio/webm;base64,AAAA'), contentType: 'audio/webm', name: 'b.webm', caption: 'Om verkstaden', forImg: a.url }] });
  for (const name of others) await app.Store.put({ ...one(name), media: [await jpg()] });
  await app.Store.saveNow();
}, { photo: await jpeg(page), others });
/** The browser loses the photos and recordings of those named. Gives what puts them back. */
async function lose(page, ...names) {
  const was = await page.evaluate(async (names) => {
    const o = {};
    for (const x of Object.values({ ...app.ALL.persons, ...app.ALL.places })) if (names.includes(x.given || x.name)) for (const id of app.blobRefs({ persons: { x } })) { o[id] = await app.IDB.get(id); await app.IDB.tx('readwrite', (st) => st.delete(id)); }
    return o;
  }, names);
  await page.reload(); await ready(page);
  return async () => { await page.evaluate(async (was) => { for (const id in was) await app.IDB.put(id, was[id]); }, was); await page.reload(); await ready(page); };
}
/** From now on the server lets questions for photos wait. Gives what lets it answer them. */
function hold(server) {
  let go; const wait = new Promise((r) => { go = r; });
  server.down = (route, answer) => (route.request().url().endsWith('kl_get_blobs') ? wait.then(answer) : answer()); return go;
}
/** The app reminds of a backup five seconds after the start. That would take the place of what these tests look for. */
const calm = (page) => page.evaluate(() => localStorage.setItem('klansagan-backup-nudged', String(Date.now())));
const share = (page) => page.evaluate(async () => { app.Share.st.name = 'Adam'; app.Share.save(); await app.Share.create(); });
const importPage = (page) => page.evaluate(() => { location.hash = 'import'; });
/** Save a backup with a button on the page. */
async function save(page, button = '#bkSave') {
  await importPage(page); const [dl] = await Promise.all([page.waitForEvent('download'), page.click(button)]), path = await dl.path();
  return { path, file: JSON.parse(readFileSync(path, 'utf8')) };
}
async function read(page, path) { await importPage(page); await page.setInputFiles('#restore', path); await page.click('.ov .btn.primary'); }
const of = (file, given) => Object.values(file.persons).find((p) => p.given === given).media;

test('a photo and a recording that the browser lacks keep their place in a backup, and the user is told', async ({ page }) => {
  await importExample(page); await files(page, 'Sara'); const harald = await media(page, 'Harald'), back = await lose(page, 'Harald');
  const { path, file } = await save(page);
  expect(of(file, 'Harald')).toEqual(harald); // no empty picture, that would take the place of the real one
  expect(of(file, 'Sara')).toEqual([{ url: expect.stringMatching(/^data:image\/jpeg/), tv: 2, contentType: 'image/jpeg', name: 'a.jpg' }]);
  await expect(toast(page)).toHaveText('Säkerhetskopian är sparad, men 2 bilder eller röstminnen gick inte att få med: Harald Nyström.');
  await expect(line(page)).toHaveText(/^Senaste kopian sparades \d+ \S+ \d{4}\. 2 bilder eller röstminnen gick inte att få med\. Inget har ändrats sedan dess\.$/);
  // when the browser has them again, reading the file in changes nothing about them, and the next backup is whole
  await back(); await read(page, path); await expect(toast(page)).toHaveText('Återställt ✓'); expect(await media(page, 'Harald')).toEqual(harald);
  const [photo, voice] = of((await save(page)).file, 'Harald');
  expect(photo.url).toMatch(/^data:image\/jpeg/); expect(voice).toMatchObject({ url: 'data:audio/webm;base64,AAAA', forImg: photo.url });
  await expect(line(page)).toHaveText(/^Senaste kopian sparades \d+ \S+ \d{4}\. Inget har ändrats sedan dess\.$/); await expect(toast(page)).toHaveCount(0);
});

test('somebody who reads in a backup is told that photos are missing in it', async ({ page }) => {
  await importExample(page); await files(page, 'Sara', 'Hanebo'); await lose(page, 'Sara', 'Hanebo'); const { path } = await save(page);
  await expect(toast(page)).toHaveText('Säkerhetskopian är sparad, men 2 bilder eller röstminnen gick inte att få med: Sara Lindqvist, Hanebo.');
  await fresh(page); await calm(page); await read(page, path); // as on a new computer
  await expect(toast(page)).toHaveText('Återställt, men 2 bilder eller röstminnen fattas i filen: Sara Lindqvist, Hanebo.');
  expect((await media(page, 'Harald')).map((m) => m.url.slice(0, 11))).toEqual(['data:image/', 'data:audio/']);
});

test('an empty picture in a file from an earlier version is no photo: the user is told, then and at the next backup', async ({ page }) => {
  await importExample(page); await files(page, 'Sara'); const { path, file } = await save(page), harald = await media(page, 'Harald'); await page.reload(); await ready(page);
  of(file, 'Harald')[0].url = 'data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw=='; writeFileSync(path, JSON.stringify(file));
  await read(page, path); await expect(toast(page)).toHaveText('Återställt, men 1 bild eller röstminne fattas i filen: Harald Nyström.');
  await page.click('#undoBtn'); expect(await media(page, 'Harald')).toEqual(harald); // so that it can be taken back
  await read(page, path); await page.reload(); await ready(page); await expect.poll(async () => (await media(page, 'Harald'))[0].url).toMatch(/^kl:/); await save(page); // it has a place of its own in the archive by now
  await expect(toast(page)).toHaveText('Säkerhetskopian är sparad, men 1 bild eller röstminne gick inte att få med: Harald Nyström.');
});

test('many photos that are missing: the first three are named', async ({ page }) => {
  await importExample(page); await files(page, 'Sara', 'Hanebo', 'Karl', 'Elin'); await lose(page, 'Harald', 'Sara', 'Hanebo', 'Karl', 'Elin'); await save(page);
  await expect(toast(page)).toHaveText('Säkerhetskopian är sparad, men 6 bilder eller röstminnen gick inte att få med: Harald Nyström, Sara Lindqvist, Karl Nyström och 2 till.');
});

test('the day of the latest backup is the day it was here, also just after midnight', async ({ browser }) => {
  const page = await (await browser.newContext({ timezoneId: 'Europe/Stockholm' })).newPage(); await wire(page); await page.clock.setFixedTime(new Date('2031-02-03T23:30:00Z'));
  await importExample(page); await save(page); await expect(line(page)).toHaveText('Senaste kopian sparades 4 februari 2031. Inget har ändrats sedan dess.'); await page.context().close();
});

test('a backup of the example does not count as one of the own archive', async ({ page }) => {
  await importExample(page); await page.evaluate(() => app.loadDemo());
  expect((await save(page, '[data-exp=json]')).file.persons).toHaveProperty('p_gustav3');
  await page.evaluate(() => app.exitDemo()); await importPage(page); await expect(line(page)).toHaveText('Du har inte sparat någon säkerhetskopia än.');
});

test('a backup holds the archive that was open when it was asked for, and counts for no other', async ({ browser }) => {
  const server = fakeServer(), page = await (await browser.newContext()).newPage(); await wire(page, server); await importExample(page); await files(page);
  await page.evaluate(async () => { await app.Store.put({ kind: 'view', id: 'v_own', name: 'Bara i det egna', hideUp: [] }); await app.Store.saveNow(); }); await share(page);
  await page.evaluate(async () => { await app.Store.del('view', 'v_own'); await app.Store.saveNow(); }); const go = hold(server); await lose(page, 'Harald');
  await importPage(page); const download = page.waitForEvent('download'), asked = page.waitForRequest('**/kl_get_blobs'); await page.click('#bkSave'); await asked;
  await page.evaluate(() => app.Share.switchTo(null)); expect(await page.evaluate(() => Object.keys(app.ALL.views))).toEqual(['v_own']); go();
  const file = JSON.parse(readFileSync(await (await download).path(), 'utf8'));
  expect(of(file, 'Harald')[0].url).toMatch(/^data:image\/jpeg/); expect(file.views).toEqual({});
  await importPage(page); await expect(line(page)).toHaveText('Du har inte sparat någon säkerhetskopia än.');
  await page.context().close();
});

test('somebody who goes on working while a backup is made is left alone, and what they do counts as done since', async ({ browser }) => {
  const server = fakeServer(), page = await (await browser.newContext()).newPage(); await wire(page, server); await importExample(page); await files(page); await share(page);
  const go = hold(server); await lose(page, 'Harald'); await importPage(page);
  const download = page.waitForEvent('download'), asked = page.waitForRequest('**/kl_get_blobs'); await page.click('#bkSave'); await asked; await expect(page.locator('#bkSave')).toHaveText('Sparar…');
  await page.evaluate(async () => { await app.Store.put({ ...Object.values(app.ALL.persons).find((p) => p.given === 'Sara'), occupation: 'Smed' }); location.hash = 'personer'; });
  await expect(page.locator('#view h2')).toHaveText(/Personer/); go(); const file = JSON.parse(readFileSync(await (await download).path(), 'utf8'));
  await page.waitForTimeout(300); await expect(page.locator('#view h2')).toHaveText(/Personer/);
  expect(Object.values(file.persons).find((p) => p.given === 'Sara').occupation).not.toBe('Smed');
  await importPage(page); await expect(line(page)).toHaveText(/^Senaste kopian sparades \d+ \S+ \d{4}\. 1 sak har ändrats sedan dess\.$/); await page.context().close();
});

test('reading in a backup when sharing does not answer: it is asked once, and the user is told what the file lacks', async ({ browser }) => {
  const server = fakeServer(), page = await (await browser.newContext()).newPage(); await wire(page, server); await importExample(page); await files(page, 'Sara'); await share(page);
  server.down = (route) => route.fulfill({ status: 503, body: '' }); await lose(page, 'Harald', 'Sara'); await importPage(page); await page.click('#bkSave');
  const [dl] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Spara ändå' }).click()]), path = await dl.path();
  const asked = []; page.on('request', (r) => { if (r.url().endsWith('kl_get_blobs')) asked.push(r.url()); }); await read(page, path);
  await expect(toast(page)).toHaveText('Återställt, men 3 bilder eller röstminnen fattas i filen: Harald Nyström, Sara Lindqvist.'); expect(asked).toHaveLength(1);
  server.down = null; await read(page, path); await expect(toast(page)).toHaveText('Återställt ✓'); // the server has them, so nothing is missing
  await page.context().close();
});

test('a backup that is too large with all photos can be saved without them, and one that is not saved does not count', async ({ page }) => {
  await importExample(page); await calm(page); await files(page);
  await page.evaluate(() => { const text = window.text = JSON.stringify; JSON.stringify = (x, ...a) => { const s = text(x, ...a); if (x && x.app && s.includes('data:image')) throw new Error('too long'); return s; }; }); // as Chrome does at about 500 MB; what it is called differs
  await importPage(page); await page.click('.box summary'); await page.fill('#impPaste', 'Lisa'); await page.click('#bkSave'); await expect(toast(page)).toHaveText('Säkerhetskopian är inte sparad, för med alla bilder blir filen för stor.');
  await expect(line(page)).toHaveText('Du har inte sparat någon säkerhetskopia än.'); await expect(page.locator('#bkSave')).toBeEnabled();
  const [dl] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Spara ändå' }).click()]);
  expect(of(JSON.parse(readFileSync(await dl.path(), 'utf8')), 'Harald')).toEqual(await media(page, 'Harald'));
  await expect(toast(page)).toHaveText('Säkerhetskopian är sparad, men 2 bilder eller röstminnen gick inte att få med: Harald Nyström.'); await expect(line(page)).toContainText('2 bilder eller röstminnen gick inte att få med.');
  await page.evaluate(() => { JSON.stringify = window.text; localStorage.removeItem(app.Backup.key()); URL.createObjectURL = () => { throw new Error('no memory'); }; });
  await page.click('#bkSave'); await expect(toast(page)).toHaveText('Kunde inte spara filen: no memory'); await expect(line(page)).toHaveText('Du har inte sparat någon säkerhetskopia än.');
  await expect(page.locator('#impPaste')).toHaveValue('Lisa'); // the rest of the page is left alone
});
