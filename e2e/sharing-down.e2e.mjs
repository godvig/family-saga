import { createServer } from 'node:http';
import { test, expect, fakeServer, wire, importExample, jpeg } from './fixtures.mjs';

/* What people see when sharing does not answer: a message that stays for a link, and calm words for the rest.
   Every call to Supabase is caught here. Fictional people only. */

const DOWN = {
  503: (route) => route.fulfill({ status: 503, contentType: 'application/json', body: '{"message":"upstream connect error"}' }),
  HTML: (route) => route.fulfill({ status: 200, contentType: 'text/html', body: '<!DOCTYPE html><title>Project paused</title>' }),
  nothing: () => {},
};
const HEADING = 'Trädet går inte att hämta just nu', DOWN_SV = 'Delningen svarar inte just nu.', OFFLINE_SV = 'Du är inte ansluten till internet.';
/** Words that only a browser, a server or a programmer would use. */
const RAW = /fetch|network|load failed|abort|signal|unexpected|json|[<{]|html|paused|upstream|error|restricted|\b[45]\d\d\b/i;

let made;
/** A shared tree with the ten people of the example: the pretend server that has it, and links to it. Made once. */
const shared = (browser) => made ??= (async () => {
  const server = fakeServer(), ctx = await browser.newContext(), page = await ctx.newPage(); await wire(page, server); await importExample(page);
  const links = await page.evaluate(async () => {
    app.Share.st.name = 'Adam'; app.Share.save(); await app.Share.create();
    const sara = Object.values(app.ALL.persons).find((p) => p.given === 'Sara').id;
    return { read: app.Share.readLink(), edit: app.Share.link(), sara: app.Share.readLink(undefined, sara), editSara: app.Share.link(undefined, sara) };
  });
  await ctx.close(); return { server, links };
})();
/** Somebody with a browser of their own, on a computer or a phone. */
async function visitor(browser, server, width = 1440) {
  const ctx = await browser.newContext(width < 700 ? { viewport: { width, height: 844 }, isMobile: true, hasTouch: true } : { viewport: { width, height: 900 } });
  const page = await ctx.newPage(); await wire(page, server); return page;
}
/** Somebody who shares a tree of their own, on a pretend server of its own. */
async function sharer(browser) {
  const server = fakeServer(), page = await visitor(browser, server); await importExample(page);
  await page.evaluate(async () => { app.Share.st.name = 'Adam'; app.Share.save(); await app.Share.create(); });
  return { server, page };
}
const people = (page) => page.evaluate(() => (typeof app !== 'undefined' && app.Store.loaded ? Object.keys(app.ALL.persons).length : 0));
const view = (page) => page.locator('#view'), toast = (page) => page.locator('.toast');
const button = (page, name) => page.locator('#view').getByRole('button', { name });
const asks = (route) => route.request().url().split('/').pop();
/** Open an address as a new page, not as a step inside the one that is open. */
const open = async (page, url) => { await page.goto('about:blank'); await page.goto(url); };
const change = (page, occupation) => page.evaluate((occupation) => app.Store.put({ ...Object.values(app.ALL.persons).find((p) => p.given === 'Sara'), occupation }), occupation);

for (const width of [1440, 390]) for (const kind of ['read', 'edit']) for (const how of Object.keys(DOWN)) {
  test(`${kind} link at ${width} px when sharing gives ${how}: a message that stays, and another try opens the tree`, async ({ browser }) => {
    const { server, links } = await shared(browser), sharing = { ...server, down: DOWN[how] }, page = await visitor(browser, sharing, width);
    await page.clock.install();
    await page.goto(links[kind]);
    if (how === 'nothing') { await expect(view(page)).toHaveText('Laddar släktarkivet…'); await page.clock.fastForward(20_500); }
    await expect(view(page).locator('h2')).toHaveText(HEADING);
    await expect(view(page)).toContainText('Felet ligger hos Släktsagan, inte i länken.');
    await page.clock.fastForward(60_000);
    await expect(view(page).locator('h2')).toBeInViewport(); await expect(button(page, 'Försök igen')).toBeInViewport({ ratio: 1 });
    expect(await page.evaluate(() => document.body.innerText)).not.toMatch(RAW);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    expect(page.url()).toBe(links[kind]); // the key is not lost in the meantime
    sharing.down = null; await button(page, 'Försök igen').click();
    await expect(page).toHaveURL(/:8123\/#start$/); // and does not stay once the tree is open
    expect(await people(page)).toBe(10); await expect(view(page)).not.toContainText(HEADING);
    expect(await page.evaluate(() => [app.Share.readOnly(), app.Store.canEdit])).toEqual(kind === 'read' ? [true, false] : [false, true]);
    await page.context().close();
  });
}

test('a link to a person opens at that person when sharing answers again', async ({ browser }) => {
  const { server, links } = await shared(browser), sharing = { ...server, down: DOWN[503] }, page = await visitor(browser, sharing);
  await page.goto(links.sara); await expect(view(page).locator('h2')).toHaveText(HEADING); expect(page.url()).toBe(links.sara);
  sharing.down = null; await button(page, 'Försök igen').click();
  await expect(page).toHaveURL(/:8123\/#trad$/);
  await expect(page.locator('#meBar')).toContainText('Är du Sara Lindqvist?');
  await page.context().close();
});

test('the link is still there after a reload, also in the middle of waiting for an answer', async ({ browser }) => {
  const { server, links } = await shared(browser), sharing = { ...server, down: DOWN.nothing }, page = await visitor(browser, sharing);
  await page.goto(links.read); await expect(view(page)).toHaveText('Laddar släktarkivet…'); expect(page.url()).toBe(links.read);
  sharing.down = DOWN[503]; await page.reload(); await expect(view(page).locator('h2')).toHaveText(HEADING); expect(page.url()).toBe(links.read);
  sharing.down = null; await page.reload(); await expect(page).toHaveURL(/:8123\/#start$/); expect(await people(page)).toBe(10);
  await page.context().close();
});

test('going to another page while the link is waited for does not hide the message, nor the tree', async ({ browser }) => {
  const { server, links } = await shared(browser), sharing = { ...server }, page = await visitor(browser, sharing); let settle;
  const slowly = (then) => { const settled = new Promise((ok) => { settle = ok; }); return async (route, answer) => { await settled; return then(route, answer); }; };
  sharing.down = slowly(DOWN[503]); await page.goto(links.sara); await page.click('#nav a[data-v=personer]'); await expect(page).toHaveURL(/#personer$/); settle();
  await expect(view(page).locator('h2')).toHaveText(HEADING); await expect(page.locator('#nav a.on')).toHaveText('Start'); expect(page.url()).toBe(links.sara);
  sharing.down = slowly((route, answer) => answer()); await open(page, links.read); await page.click('#nav a[data-v=personer]'); await expect(page).toHaveURL(/#personer$/); settle();
  await expect(view(page)).toContainText('Sara Lindqvist'); await expect(page).toHaveURL(/:8123\/#personer$/);
  await page.context().close();
});

test('somebody who can only read and opens the edit link to a person gets the message, and keeps what they had', async ({ browser }) => {
  const { server, links } = await shared(browser), sharing = { ...server }, page = await visitor(browser, sharing);
  await page.goto(links.read); await expect.poll(() => people(page)).toBe(10);
  sharing.down = DOWN[503]; await open(page, links.editSara);
  await expect(view(page).locator('h2')).toHaveText(HEADING); expect(page.url()).toBe(links.editSara);
  await button(page, 'Till startsidan').click(); await expect(view(page).locator('h1')).toContainText('Släkten kring');
  expect(await page.evaluate(() => [app.Share.readOnly(), Object.keys(app.ALL.persons).length])).toEqual([true, 10]);
  // The message is about the link, so it goes away for somebody who changes to another archive.
  await open(page, links.editSara); await expect(view(page).locator('h2')).toHaveText(HEADING);
  await page.click('#shareBtn'); await page.click('.ov [data-sw=""]');
  await expect(view(page)).toContainText('Välj hur du vill börja'); await expect(page).toHaveURL(/:8123\/#start$/);
  await page.context().close();
});

test('a browser that cannot save the tree says so, and goes on with what it has', async ({ browser }) => {
  const { server, links } = await shared(browser), page = await visitor(browser, { ...server });
  await importExample(page); await page.evaluate(() => app.Store.put({ kind: 'person', id: 'p_own', given: 'Egon', surname: 'Påhittad' })); await page.waitForTimeout(500);
  await page.addInitScript(() => {
    const full = (key) => { if (/^klansagan-tree-/.test(key)) throw new DOMException('The quota has been exceeded.', 'QuotaExceededError'); };
    const put = IDBObjectStore.prototype.put, set = Storage.prototype.setItem;
    IDBObjectStore.prototype.put = function (value, key) { full(key); return put.call(this, value, key); };
    Storage.prototype.setItem = function (key, value) { full(key); set.call(this, key, value); };
  });
  await open(page, links.edit);
  await expect(toast(page)).toHaveText('Kunde inte öppna det delade trädet: webbläsaren kunde inte spara det. Lagringen kan vara full.');
  await expect(view(page)).not.toContainText(HEADING); expect(page.url()).toMatch(/:8123\/#start$/);
  expect(await page.evaluate(() => [app.Share.cur(), Object.keys(app.ALL.persons).length, app.Share.recount()])).toEqual([null, 11, 0]); // nothing that looks like everybody removed
  await page.context().close();
});

test('without a connection the message says that instead', async ({ browser }) => {
  const { server, links } = await shared(browser), sharing = { ...server }, page = await visitor(browser, sharing), ctx = page.context();
  // The app opens without a connection thanks to the service worker, which it only registers itself on https.
  await page.goto('/'); await page.evaluate(() => navigator.serviceWorker.register('sw.js').then(() => navigator.serviceWorker.ready)); await page.reload();
  await expect.poll(() => page.evaluate(async () => { const c = await caches.open((await caches.keys())[0]); return !!navigator.serviceWorker.controller && (await c.keys()).filter((r) => /src\/app\/\w+\.js\?v=/.test(r.url)).length > 25; })).toBe(true);
  await ctx.setOffline(true); sharing.down = (route) => route.abort('internetdisconnected');
  await open(page, links.read);
  await expect(view(page).locator('h2')).toHaveText(HEADING);
  await expect(view(page)).toContainText(OFFLINE_SV); await expect(view(page)).not.toContainText('Felet ligger hos');
  await button(page, 'Försök igen').click(); // still no connection
  await expect(toast(page)).toHaveText(OFFLINE_SV); await expect(view(page).locator('h2')).toHaveText(HEADING); expect(page.url()).toBe(links.read);
  await ctx.setOffline(false); sharing.down = null; await button(page, 'Försök igen').click();
  await expect(page).toHaveURL(/:8123\/#start$/); expect(await people(page)).toBe(10);
  await ctx.close();
});

test('somebody with an archive of their own can go on with it, and come back to the link', async ({ browser }) => {
  const { server, links } = await shared(browser), sharing = { ...server }, page = await visitor(browser, sharing);
  await importExample(page); await page.evaluate(() => app.Store.put({ kind: 'person', id: 'p_own', given: 'Egon', surname: 'Påhittad' }));
  sharing.down = DOWN[503]; await open(page, links.read);
  await expect(view(page).locator('h2')).toHaveText(HEADING);
  await page.click('#nav a[data-v=personer]'); await expect(view(page)).toContainText('Egon');
  await page.click('#nav a[data-v=start]'); await expect(view(page).locator('h2')).toHaveText(HEADING);
  await button(page, 'Till startsidan').click();
  await expect(view(page).locator('h1')).toContainText('Släkten kring'); expect(page.url()).toMatch(/:8123\/#start$/);
  // One step back is the link, and sharing answers again. The archive that was here is where it was.
  sharing.down = null; await page.goBack();
  await expect.poll(() => page.evaluate(() => typeof app !== 'undefined' && app.Store.loaded && app.Share.readOnly()).catch(() => false)).toBe(true);
  expect(await people(page)).toBe(10);
  await page.evaluate(() => app.Share.switchTo(null)); expect(await people(page)).toBe(11);
  await page.context().close();
});

test('"Försök igen" uses the link also from another page of the app, and never asks whether to leave', async ({ browser }) => {
  const { server, page } = await sharer(browser), { server: other, links } = await shared(browser), asked = [];
  page.on('dialog', (d) => { asked.push(d.type()); return d.accept(); });
  await change(page, 'Bagare'); // not published
  server.down = DOWN[503]; await page.goto('about:blank').catch(() => {}); await page.goto(links.sara); asked.length = 0;
  await expect(view(page).locator('h2')).toHaveText(HEADING);
  await page.click('#nav a[data-v=trad]'); await page.click('#nav a[data-v=start]'); await expect(view(page).locator('h2')).toHaveText(HEADING);
  server.down = null; server.rpc = other.rpc; await button(page, 'Försök igen').click();
  await expect(page).toHaveURL(/:8123\/#trad$/); await expect(page.locator('#meBar')).toContainText('Är du Sara Lindqvist?');
  expect(asked).toEqual([]);
  await page.context().close();
});

test('a link pasted into a tab where the app is open opens the tree', async ({ browser }) => {
  const { server, links } = await shared(browser), page = await visitor(browser, { ...server });
  await page.goto('/'); await expect(view(page).locator('h1')).toBeVisible();
  await page.evaluate((url) => { location.href = url; }, links.read);
  await expect.poll(() => people(page).catch(() => 0)).toBe(10); expect(page.url()).toMatch(/:8123\/#start$/);
  await page.context().close();
});

test('somebody who has the tree goes on working, and the check in the background says nothing', async ({ browser }) => {
  const { server, page } = await sharer(browser), link = await page.evaluate(() => app.Share.link());
  server.down = DOWN[503]; await open(page, link);
  await expect.poll(() => people(page)).toBe(10); await expect(view(page)).not.toContainText(HEADING); expect(page.url()).toMatch(/:8123\/#start$/);
  // There is a new version, but it cannot be fetched.
  const [versions] = Object.values(server.ver); versions[2] = versions[1]; const calls = [];
  server.down = (route, answer) => { calls.push(asks(route)); return asks(route) === 'kl_get' ? DOWN[503](route) : answer(); };
  await page.evaluate(() => app.Share.check(true)); expect(calls).toEqual(['kl_head', 'kl_get']); expect(await toast(page).count()).toBe(0);
  server.down = DOWN[503]; await change(page, 'Bagare');
  await page.evaluate(() => app.Share.check(true)); await page.waitForTimeout(900);
  expect(await toast(page).count()).toBe(0); await expect(page.locator('#status')).toContainText('1 att publicera');
  await page.context().close();
});

test('publishing says that sharing does not answer and that the changes are still here', async ({ browser }) => {
  const { server, page } = await sharer(browser), kept = 'Dina ändringar ligger kvar i webbläsaren och kan publiceras senare.';
  await change(page, 'Bagare'); await page.clock.install();
  for (const how of Object.keys(DOWN)) {
    server.down = DOWN[how]; await page.evaluate(() => document.querySelectorAll('.toast').forEach((t) => t.remove()));
    const asked = page.waitForRequest(/rpc\/kl_publish2/), done = page.evaluate(() => app.Share.publish()); await asked;
    if (how === 'nothing') await page.clock.fastForward(60_000);
    expect(await done).toBeFalsy(); await expect(toast(page)).toHaveText(`${DOWN_SV} ${kept}`);
    expect(await page.evaluate(() => [app.Share.recount(), app.Share.busy])).toEqual([1, false]);
  }
  await page.context().setOffline(true); server.down = (route) => route.abort('internetdisconnected');
  await page.evaluate(() => app.Share.publish()); await expect(toast(page)).toHaveText(`${OFFLINE_SV} ${kept}`);
  await page.context().setOffline(false); server.down = null;
  await page.evaluate(() => app.Share.publish()); await expect(toast(page)).toContainText('Publicerat! Version 2');
  await page.context().close();
});

test('sharing a tree for the first time says so too, and works from the same dialog later', async ({ browser }) => {
  const server = fakeServer(), page = await visitor(browser, server); await importExample(page);
  await page.evaluate(() => { app.Share.st.name = 'Adam'; app.Share.save(); });
  server.down = DOWN.HTML; await page.click('#shareBtn'); await page.click('#shCreate');
  await expect(toast(page)).toHaveText(`${DOWN_SV} Allt ligger kvar i webbläsaren och kan delas senare.`);
  await expect(page.locator('#shCreate')).toHaveText('Skapa delningslänk'); await expect(page.locator('#shCreate')).toBeEnabled();
  expect(await page.evaluate(() => [Object.keys(app.ALL.persons).length, app.Share.cur()])).toEqual([10, null]);
  server.down = null; await page.click('#shCreate'); await expect(page.locator('#shLink')).toHaveValue(/#dela-/);
  await page.context().close();
});

test('the rest of sharing is as calm, and leaves the tree as it was', async ({ browser }) => {
  const { server, page } = await sharer(browser), ok = page.locator('.ov [data-ok]');
  await change(page, 'Bagare'); await page.evaluate(() => app.Share.publish()); await change(page, 'Smed');
  const smith = () => page.evaluate(() => [app.Share.recount(), Object.values(app.ALL.persons).find((p) => p.given === 'Sara').occupation]);
  const shut = () => page.evaluate(() => document.querySelectorAll('.ov,.toast').forEach((o) => o.remove()));

  await shut(); await page.evaluate(() => { app.historyModal(); }); await page.click('.ov [data-rv="1"]');
  server.down = DOWN[503]; await ok.click(); await expect(toast(page)).toHaveText(`${DOWN_SV} Trädet är oförändrat.`); expect(await smith()).toEqual([1, 'Smed']);

  await shut(); await page.evaluate(() => { app.historyModal(); }); await expect(page.locator('#hList')).toHaveText(`${DOWN_SV} Historiken går att läsa senare.`);

  await shut(); await page.click('#shareBtn'); await page.click('#shDiscard'); await ok.click();
  await expect(toast(page)).toHaveText(`${DOWN_SV} Dina ändringar ligger kvar.`); expect(await smith()).toEqual([1, 'Smed']);

  await shut(); await page.click('#shareBtn'); await page.click('.ov details summary'); const before = await page.locator('#shRead').inputValue();
  await page.click('#shNewRead'); await ok.click(); await expect(toast(page)).toHaveText(`${DOWN_SV} Länken går att byta senare.`);
  expect(await page.evaluate(() => [app.Share.readLink(), app.Share.busy])).toEqual([before, false]);

  await shut(); await page.evaluate(() => { app.Share.newer = true; app.Share.updateStatus(); }); await page.click('#status');
  await expect(toast(page)).toHaveText(`${DOWN_SV} Den nya versionen går att hämta senare.`);
  await shut(); await page.click('#shareBtn'); await page.click('#shPull'); await expect(toast(page)).toHaveText(`${DOWN_SV} Den nya versionen går att hämta senare.`);
  await expect(page.locator('#shPull')).toBeEnabled(); expect(await smith()).toEqual([1, 'Smed']);
  await page.context().close();
});

test('a recording that cannot be fetched says so, and a backup is not saved without its photos unless the user wants it', async ({ browser }) => {
  const { server, page: sender } = await sharer(browser), photo = await jpeg(sender);
  const link = await sender.evaluate(async (photo) => {
    const p = Object.values(app.ALL.persons).find((x) => x.given === 'Harald');
    await app.Store.put({ ...p, media: [{ url: 'kl:' + await app.storeBlob(photo), contentType: 'image/jpeg', name: 'a.jpg' }, { url: 'kl:' + await app.storeBlob('data:audio/webm;base64,AAAA'), contentType: 'audio/webm', name: 'b.webm', caption: 'Om verkstaden' }] });
    await app.Share.publish(); return app.Share.link(undefined, p.id);
  }, photo);
  const page = await visitor(browser, server); await page.route('**/rest/v1/rpc/kl_get_blobs', (route) => route.abort()); await page.goto(link);
  await expect(page).toHaveURL(/#trad$/); await page.evaluate(() => { app.hideMeBar(); app.select('person', app.ui.focus); });
  await page.locator('#panel [data-play]').first().click();
  await expect(toast(page)).toHaveText('Inspelningen kunde inte hämtas just nu.'); await expect(page.locator('#panel [data-play]').first()).toHaveText('▶');
  const files = []; page.on('download', (d) => files.push(d.suggestedFilename()));
  await page.evaluate(() => app.doExport('json'));
  await expect(toast(page).locator('span')).toHaveText(`Säkerhetskopian är inte sparad, för alla bilder finns inte i den här webbläsaren. ${DOWN_SV}`); expect(files).toEqual([]);
  const asked = []; page.on('request', (r) => asked.push(r.url())); await toast(page).getByRole('button', { name: 'Spara ändå' }).click();
  await expect(toast(page)).toHaveText('Säkerhetskopian är sparad, men 2 bilder eller röstminnen gick inte att få med: Harald Nyström.');
  expect(files).toEqual([expect.stringMatching(/^slaktsagan-.*\.json$/)]); expect(asked.filter((u) => u.includes('/rpc/'))).toEqual([]);
  await sender.context().close(); await page.context().close();
});

test('what the database itself answers is said as before', async ({ browser }) => {
  const { server, links } = await shared(browser), page = await visitor(browser, { ...server });
  const wrong = { 'Trädet finns inte (länken kan vara fel eller trädet borttaget).': links.read.replace(/#visa-[^.]+/, '#visa-11111111-1111-4111-8111-111111111111'), 'länken verkar vara fel, ofullständig eller utbytt. Kopiera hela länken igen, eller be om en ny.': links.read.replace(/[^.]+$/, 'A'.repeat(43)) };
  for (const [said, link] of Object.entries(wrong)) {
    await open(page, link); await expect(toast(page)).toHaveText('Kunde inte öppna det delade trädet: ' + said);
    await expect(view(page)).not.toContainText(HEADING); expect(page.url()).toMatch(/:8123\/#start$/);
  }
  // An id that cannot be one: the database would call it a fault of its own, so it is never asked.
  const calls = []; page.on('request', (r) => { if (r.url().includes('/rpc/')) calls.push(r.url()); });
  await open(page, links.read.replace(/#visa-[^.]+/, '#visa-' + '1'.repeat(36)));
  await expect(toast(page)).toHaveText('Kunde inte öppna det delade trädet: ' + Object.keys(wrong)[1]); expect(calls).toEqual([]);
  const { server: own, page: sender } = await sharer(browser); await change(sender, 'Bagare');
  for (const [message, said] of Object.entries({ forbidden: 'länken saknar skrivrätt.', 'not found': 'det delade trädet finns inte längre.', 'payload too large': 'en bild eller ett röstminne är för stort att dela.', 'duplicate key value': 'något gick fel. Dina ändringar ligger kvar i webbläsaren och kan publiceras senare.' })) {
    own.down = (route) => route.fulfill({ status: 400, contentType: 'application/json', body: JSON.stringify({ code: 'P0001', message }) });
    await sender.evaluate(() => app.Share.publish()); await expect(toast(sender)).toHaveText('Kunde inte publicera: ' + said);
  }
  // Nor is anything shown that was not written for the user, wherever it comes from.
  own.down = null; await sender.evaluate(() => { app.Share.encode = () => { throw new TypeError('Failed to execute encrypt'); }; document.querySelectorAll('.toast').forEach((t) => t.remove()); return app.Share.publish(); });
  await expect(toast(sender)).toHaveText('Kunde inte publicera: något gick fel. Dina ändringar ligger kvar i webbläsaren och kan publiceras senare.');
  await page.context().close(); await sender.context().close();
});

test('somebody whose link has been replaced is told so when they ask, and keeps the tree', async ({ browser }) => {
  const { server, page } = await sharer(browser), reader = await visitor(browser, server);
  await reader.goto(await page.evaluate(() => app.Share.readLink())); await expect(toast(reader)).toContainText('Du tittar på ett delat släktträd'); await reader.evaluate(() => document.querySelector('.toast').remove());
  await page.evaluate(() => app.Share.rekey('read'));
  await reader.evaluate(() => app.Share.check(true)); expect(await toast(reader).count()).toBe(0);
  await reader.evaluate(() => app.Share.pull()); await expect(toast(reader)).toHaveText('Länken öppnar inte längre trädet. Den kan ha bytts ut – be den som delade om en ny länk.');
  expect(await reader.evaluate(() => [app.Share.cur().stale, Object.keys(app.ALL.persons).length])).toEqual([true, 10]);
  await page.context().close(); await reader.context().close();
});

test('a database that lacks a function is told apart from one that does not answer', async ({ browser }) => {
  const { server, page } = await sharer(browser); let calls = [];
  const lacks = (name) => (route, answer) => { calls.push(asks(route)); return asks(route) === name ? route.fulfill({ status: 404, contentType: 'application/json', body: JSON.stringify({ code: 'PGRST202', message: `Could not find the function public.${name}(tree) in the schema cache` }) }) : answer(); };
  await change(page, 'Bagare');
  server.down = lacks('kl_publish2'); await page.evaluate(() => app.Share.publish()); await expect(toast(page)).toContainText('Publicerat! Version 2'); expect(calls).toEqual(['kl_publish2', 'kl_publish']);
  server.down = lacks('kl_history'); await page.evaluate(() => { app.historyModal(); }); await expect(page.locator('#hList')).toHaveText('Kunde inte hämta historiken – kör filen 0003_history.sql i Supabase först.');
  server.down = lacks('kl_rekey'); await page.evaluate(() => app.Share.rekey('edit')); await expect(toast(page)).toHaveText('Kunde inte byta länk: kör filen 0004_rekey.sql i Supabase först.');
  // The older way to publish leaves out the history, so it is not for when sharing is down.
  await change(page, 'Smed'); calls = []; server.down = (route) => { calls.push(asks(route)); return DOWN[503](route); };
  await page.evaluate(() => app.Share.publish()); await expect(toast(page)).toContainText(DOWN_SV); expect(calls).toEqual(['kl_publish2']);
  await page.context().close();
});

test('a project that turns everybody away is not a fault in the link either', async ({ browser }) => {
  const { server, links } = await shared(browser), page = await visitor(browser, { ...server, down: (route) => route.fulfill({ status: 402, contentType: 'application/json', body: '{"message":"Service for this project is restricted"}' }) });
  await page.goto(links.read); await expect(view(page).locator('h2')).toHaveText(HEADING); expect(page.url()).toBe(links.read);
  expect(await page.evaluate(() => document.body.innerText)).not.toMatch(RAW);
  await page.context().close();
});

test.describe('one call', () => {
  const call = (page, fn, args, ...rest) => page.evaluate(([fn, args, rest]) => app.Share.rpc(fn, args, ...rest).then((body) => ({ body }), (e) => ({ code: e.code, message: e.message })), [fn, args, rest]);

  test('has a code of its own for no answer, and keeps the ones of the database', async ({ browser }) => {
    const server = fakeServer(), page = await visitor(browser, server); await page.goto('/'); await expect(view(page).locator('h1')).toBeVisible();
    const answer = (status, body, contentType = 'application/json') => (route) => route.fulfill({ status, contentType, body });
    const down = { code: 'down', message: DOWN_SV };
    for (const [how, answering, expected] of [
      ['503', DOWN[503], down], ['540 and JSON', answer(540, '{"message":"conflict"}'), down], ['HTML', DOWN.HTML, down], ['404 and HTML', answer(404, '<h1>not found</h1>', 'text/html'), down],
      ['an empty answer', answer(200, ''), down], ['no connection', (route) => route.abort('connectionrefused'), down],
      ['conflict', answer(400, '{"message":"conflict"}'), { code: 'conflict' }], ['forbidden', answer(400, '{"message":"forbidden"}'), { code: 'forbidden' }], ['bad payload', answer(400, '{"message":"bad payload"}'), { code: 'server' }],
      ['null', answer(200, 'null'), { body: null }], ['a number', answer(200, '7'), { body: 7 }],
    ]) { server.down = answering; expect(await call(page, 'kl_head', { tree: 'x' }), how).toMatchObject(expected); }
    // kl_put_blob gives nothing back, and that is not a fault.
    server.down = (route) => route.fulfill({ status: 204 }); expect(await call(page, 'kl_put_blob', {})).toEqual({ body: null });
    server.down = answer(200, ''); expect(await call(page, 'kl_put_blob', {})).toEqual({ body: null });
    await page.context().close();
  });

  test('gives something large the time it takes to send', async ({ browser }) => {
    const server = fakeServer(), page = await visitor(browser, server); await page.clock.install(); await page.goto('/'); await expect(view(page).locator('h1')).toBeVisible();
    server.down = DOWN.nothing; let settled = false;
    const asked = page.waitForRequest(/rpc\/kl_publish2/), done = page.evaluate(() => app.Share.rpc('kl_publish2', { payload: 'x'.repeat(2_000_000) }).catch((e) => e.code)).then((code) => { settled = true; return code; });
    await asked; await page.clock.fastForward(100_000); await page.waitForTimeout(300); expect(settled).toBe(false);
    await page.clock.fastForward(25_000); expect(await done).toBe('down');
    await page.context().close();
  });

  test('is waited for longer when the link is changed, because the new keys are nowhere else until it is answered', async ({ browser }) => {
    const { server, page } = await sharer(browser), link = await page.evaluate(() => app.Share.link()); await page.clock.install(); server.down = DOWN.nothing;
    const asked = page.waitForRequest(/rpc\/kl_rekey/), done = page.evaluate(() => app.Share.rekey('edit')); await asked;
    await page.clock.fastForward(110_000); await page.waitForTimeout(300); expect(await page.evaluate(() => app.Share.busy)).toBe(true);
    await page.clock.fastForward(30_000); expect(await done).toBe(false); await expect(toast(page)).toHaveText(`${DOWN_SV} Länken går att byta senare.`);
    expect(await page.evaluate(() => app.Share.link())).toBe(link);
    await page.context().close();
  });

  test('waits for an answer that is slow to arrive, and not for one that has stopped', async ({ browser }) => {
    const server = createServer((req, res) => {
      const head = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'content-type': 'application/json' };
      if (req.method === 'OPTIONS') { res.writeHead(204, head).end(); return; }
      res.writeHead(200, head); let n = 0; res.write('[0');
      const more = setInterval(() => { n++; if (n < 8) res.write(`,${n}`); else if (req.url.endsWith('kl_get')) res.end(']'); if (n >= 8) clearInterval(more); }, 200);
    });
    await new Promise((ok) => { server.listen(0, '127.0.0.1', ok); });
    try {
      const ctx = await browser.newContext(), page = await ctx.newPage(); await ctx.route('**/*.supabase.co/**', (route) => route.abort()); await page.goto('/'); await expect(view(page).locator('h1')).toBeVisible();
      await page.evaluate((url) => { app.Share.cfg.supabaseUrl = url; }, `http://127.0.0.1:${server.address().port}`);
      expect(await call(page, 'kl_get', {}, 700)).toEqual({ body: [0, 1, 2, 3, 4, 5, 6, 7] }); // 1.6 seconds in all, never 0.7 without a word
      expect(await call(page, 'kl_history', {}, 700)).toEqual({ code: 'down', message: DOWN_SV });
      await ctx.close();
    } finally { server.closeAllConnections(); server.close(); }
  });
});
