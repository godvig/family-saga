import { writeFileSync } from 'node:fs';
import { test, expect, wire, importExample, jpeg } from './fixtures.mjs';
import { somebody, ready, job, look, toast } from './archive.mjs';

/* What is chosen in a file picker always arrives, also when the browser clears its memory or the page is redrawn while somebody is choosing.
   The picker is answered through the browser's own protocol: Playwright's filechooser holds on to the field, and would hide that it is gone. Fictional people only. */

/** Open the file picker with press, and let time pass: what happens meanwhile, and then the browser clears its memory. Gives a function that chooses the file. */
async function picker(page, press, { meanwhile = async () => {}, cancel = false } = {}) {
  const cdp = await page.context().newCDPSession(page); await cdp.send('Page.enable'); await cdp.send('DOM.enable');
  await cdp.send('Page.setInterceptFileChooserDialog', { enabled: true, cancel });
  const opened = new Promise((r) => { cdp.once('Page.fileChooserOpened', r); }); await press(); const { backendNodeId } = await opened;
  await meanwhile(); await cdp.send('HeapProfiler.collectGarbage');
  return (file) => cdp.send('DOM.setFileInputFiles', { files: [file], backendNodeId });
}
const GONE = /No node found/;
const file = (info, name, content) => { const f = info.outputPath(name); writeFileSync(f, content); return f; };
const picture = async (page, info) => file(info, 'ny.jpg', Buffer.from((await jpeg(page)).split(',')[1], 'base64'));
const media = (page, pid) => page.evaluate((pid) => (app.P(pid).media || []).map((m) => [m.name, !!m.profile]), pid);
/** Sara, selected in the tree, with one picture or none. */
const sara = async (page, had) => { const url = had && await jpeg(page); return page.evaluate(async (url) => {
  const p = Object.values(app.ALL.persons).find((x) => x.given === 'Sara'); if (url) await app.Store.put({ ...p, media: [{ url, contentType: 'image/jpeg', name: 'gammal.jpg', profile: true }] });
  app.ui.keepSel = true; location.hash = 'trad'; app.select('person', p.id); return p.id; }, url); };

/** The three places where the field is made for the occasion: how to get there, and what Sara has afterwards. */
const PLACES = {
  'an empty picture in the tree': { had: false, press: async (page, pid) => { await page.evaluate(() => { app.ui.cardSize = 'big'; app.ui.treeKey = null; app.renderAll(true); }); await page.locator(`#treeSvg g.card[data-k="${pid}"] .ph-slot.can`).first().dispatchEvent('click'); }, after: [['ny.jpg', true]] },
  'a new profile picture': { had: true, press: async (page) => { await page.click('#panel [data-act="photo"]'); await page.click('#cropNew'); }, after: [['gammal.jpg', false], ['ny.jpg', true]] },
  'another file for a picture': { had: true, press: async (page) => { await page.click('#panel [data-media="0"]'); await page.click('#lbSwap'); }, after: [['ny.jpg', true]] },
};
for (const [name, { had, press, after }] of Object.entries(PLACES)) {
  test(`${name}: the choice arrives`, async ({ page }, info) => {
    await importExample(page); const pid = await sara(page, had), f = await picture(page, info);
    await (await picker(page, () => press(page, pid)))(f);
    await expect.poll(() => media(page, pid)).toEqual(after);
  });
  test(`${name}: calling it off does nothing and leaves nothing`, async ({ page }, info) => {
    await importExample(page); const pid = await sara(page, had), f = await picture(page, info), was = await media(page, pid);
    const choose = await picker(page, () => press(page, pid), { cancel: true });
    await expect(choose(f)).rejects.toThrow(GONE);
    expect(await page.locator('body > input').count()).toBe(0); expect(await media(page, pid)).toEqual(was); await expect(toast(page)).toHaveCount(0);
  });
  test(`${name}: a picture that cannot be read is said to be so`, async ({ page }, info) => {
    await importExample(page); const pid = await sara(page, had), was = await media(page, pid);
    await (await picker(page, () => press(page, pid)))(file(info, 'trasig.jpg', 'not a picture'));
    await expect(toast(page).filter({ hasText: /Kunde inte (ladda upp|byta bilden)/ })).toBeVisible(); expect(await media(page, pid)).toEqual(was);
  });
}

test('a picture for the tree is chosen in one tab while another saves', async ({ browser }, info) => {
  const v = await somebody(browser), a = v.page, b = await v.ctx.newPage(); await wire(b, v.server); await b.goto('/'); await ready(b);
  const pid = await sara(a, false), f = await picture(a, info);
  const choose = await picker(a, () => PLACES['an empty picture in the tree'].press(a, pid), { meanwhile: async () => { await job(b, 'smed'); await a.evaluate(() => app.Store.look()); } });
  await choose(f); await expect.poll(() => media(a, pid)).toEqual([['ny.jpg', true]]); expect(await look(a)).toMatchObject({ sara: 'smed' });
  await v.ctx.close();
});

/* The fields that are part of the panel and of Läs in & spara. The tab takes in what another has saved while somebody is choosing, and is redrawn: the field they opened is no longer in the page. */
const wav = () => { const n = 800, b = Buffer.alloc(44 + n, 128); b.write('RIFF', 0); b.writeUInt32LE(36 + n, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(8000, 24); b.writeUInt32LE(8000, 28); b.writeUInt16LE(1, 32); b.writeUInt16LE(8, 34); b.write('data', 36); b.writeUInt32LE(n, 40); return b; };
const FIELDS = {
  '#uplAv': { give: picture, got: (page, pid) => expect.poll(() => media(page, pid)).toEqual([['ny.jpg', true]]) },
  '#upl': { give: picture, got: (page, pid) => expect.poll(() => media(page, pid)).toEqual([['ny.jpg', true]]) },
  '#uplAudio': { give: (page, info) => file(info, 'minne.wav', wav()), got: (page, pid) => expect.poll(() => page.evaluate((pid) => (app.P(pid).media || []).map((m) => m.caption), pid)).toEqual(['minne']) },
  '#impFile': { on: 'import', give: (page, info) => file(info, 'lista.csv', 'Id;Förnamn;Efternamn\n1;Nils;Påhittad\n'), got: (page) => expect(page.locator('#impGo')).toBeVisible() },
  '#restore': { on: 'import', give: (page, info) => file(info, 'kopia.json', JSON.stringify({ persons: { p_nils: { kind: 'person', id: 'p_nils', given: 'Nils', surname: 'Påhittad' } } })), got: (page) => expect(page.locator('.ov h3')).toHaveText('Återställ 1 poster?') },
};
for (const [field, { on, give, got }] of Object.entries(FIELDS)) test(`${field} is redrawn while somebody is choosing, as another tab has saved: the choice arrives`, async ({ browser }, info) => {
  const v = await somebody(browser), a = v.page, b = await v.ctx.newPage(); await wire(b, v.server); await b.goto('/'); await ready(b);
  const pid = await sara(a, false); if (on) await a.evaluate((on) => { location.hash = on; }, on);
  const f = await give(a, info), opened = a.locator(field), el = await opened.elementHandle(); await el.evaluate((x) => { x.dataset.opened = '1'; }); await el.dispose();
  const choose = await picker(a, () => a.locator(`label:has(${field}), .drop:has(${field})`).click(), { meanwhile: async () => {
    await job(b, 'smed'); await a.evaluate(() => app.Store.look()); await expect(opened).not.toHaveAttribute('data-opened'); // another field in its place
  } });
  await choose(f); await got(a, pid); expect(await look(a)).toMatchObject({ sara: 'smed' });
  await v.ctx.close();
});
