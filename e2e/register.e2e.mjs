import { readFileSync } from 'node:fs';
import { test, expect, fresh, REGISTER } from './fixtures.mjs';
import { birth, others, registerFiles, wedding } from '../tests/register-files.mjs';

/* Hits from Riksarkivet's registers of births and marriages in "Leta". The register's host is answered from here, with made-up files about
   made-up people (tests/register-files.mjs); everything else foreign gets nowhere. */
test.use({ proxy: { server: 'http://127.0.0.1:9', bypass: 'localhost,127.0.0.1' } });
const AXE = readFileSync('node_modules/axe-core/axe.min.js', 'utf8');
const SIZES = { phone: { width: 390, height: 844 }, desktop: { width: 1440, height: 900 } };
const HIT = () => [birth({ id: 'x' }), ...others()];

/** Loads the page again, and waits for the tree. */
const again = async (page) => { await page.reload(); await page.waitForFunction(() => window.app && app.ALL.persons.anna); };
/** The panel is a low sheet on a phone. */
const unfold = async (page, size) => { if (size === 'phone' && !await page.locator('#panel.expanded').count()) { await page.click('.sheet-handle'); await expect(page.locator('#panel')).toHaveClass(/expanded/); } };

/** Opens the panel on Anna, or somebody else, with these register files. `asked` is what the register's host was asked for. */
async function start(page, { size = 'desktop', simple = false, who = 'anna', files = registerFiles(HIT()), anna = {}, off = false } = {}) {
  const reg = { files, asked: [] };
  await page.setViewportSize(SIZES[size]);
  await fresh(page);
  await page.route(`${REGISTER}**`, (r) => {
    const path = r.request().url().slice(REGISTER.length); reg.asked.push(path); const body = reg.files[path];
    return r.fulfill(body ? { body, contentType: 'application/octet-stream', headers: { 'access-control-allow-origin': '*' } } : { status: 404, headers: { 'access-control-allow-origin': '*' } });
  });
  await page.evaluate(async ({ simple, who, anna, off }) => {
    if (off) localStorage.setItem('sa-register', '0');
    app.applySimple(simple);
    for (const [id, name] of [['by', 'Exempelby sn'], ['far', 'Röke']]) await app.Store.put({ kind: 'place', id, name }, { silent: true });
    for (const p of [
      { id: 'anna', given: 'Anna', surname: 'Nilsdotter', sex: 'K', birthDate: '1870', birthPlace: 'by', deathDate: '1940', ...anna },
      { id: 'bo', given: 'Bo', surname: 'Påhittad', sex: 'M', birthDate: '1985', birthPlace: 'by' },
      { id: 'nils', given: 'Nils', surname: 'Olsson', sex: 'M', birthDate: '1840', deathDate: '1900' },
    ]) await app.Store.put({ kind: 'person', spouseIds: [], events: [], citations: [], media: [], ...p }, { silent: true });
    location.hash = 'trad'; app.setFocus(who);
  }, { simple, who, anna, off });
  await expect(page.locator('#treeSvg .card').first()).toBeVisible();
  await page.evaluate((id) => app.select('person', id), who);
  const sec = page.locator('#panel .leads'); await expect(sec).toBeVisible();
  await unfold(page, size);
  return { sec, reg };
}
const axe = async (page, where = '#panel') => {
  await page.evaluate(AXE);
  const r = await page.evaluate((w) => window.axe.run(w, { resultTypes: ['violations'] }), where);
  return r.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(' | ')}`);
};
const anna = (page) => page.evaluate(() => { const p = { ...app.ALL.persons.anna }; delete p.updatedAt; return p; });
const count = (page) => page.evaluate(() => [Object.keys(app.ALL.persons).length, Object.keys(app.ALL.sources).length]);
const sideways = (page) => page.evaluate(() => { const p = document.querySelector('#panel'); return p.scrollWidth - p.clientWidth; });

for (const size of ['phone', 'desktop']) for (const simple of [false, true]) {
  const name = `(${size}, ${simple ? 'simple' : 'usual'} mode)`;
  test(`a birth record is found, added and undone ${name}`, async ({ page }) => {
    const { sec, reg } = await start(page, { size, simple }), before = await anna(page), n = await count(page);
    // Found by itself, with the list still closed; the line opens it.
    const hint = sec.locator('#rgHint'); await expect(hint).toHaveText('Släktsagan hittade en födelsenotis som kan vara Annas'); await hint.click();
    const hit = sec.locator('.rg-strong'); await expect(hit).toHaveCount(1);
    for (const t of ['Anna', 'Stämmer bra', '4 mars 1870 · Exempelby', 'Far: Nils Olsson · Mor: Kerstin Persdotter', 'Varför:']) await expect(hit).toContainText(t);
    await expect(hit.locator('[data-rgact=image]')).toHaveAttribute('href', 'https://sok.riksarkivet.se/bildvisning/00012345_00017'); await expect(hit.locator('[data-rgact=image]')).toHaveAttribute('target', '_blank');
    expect(await page.evaluate(() => !!(document.querySelector('.leads .rg').compareDocumentPosition(document.querySelector('.leads .ld')) & Node.DOCUMENT_POSITION_FOLLOWING))).toBe(true);
    await expect(sec.getByText('Registret är en avskrift och kan ha fel.')).toHaveCount(1);
    expect(reg.asked.map((p) => p.split('/').pop())).toEqual(['current.json', 'register.json.gz', '990101-1850.gz']);
    expect(await sideways(page)).toBeLessThanOrEqual(0); expect(await axe(page)).toEqual([]);

    await hit.getByRole('button', { name: 'Lägg till…' }).click();
    const box = page.locator('.ov .modal'); for (const t of ['Far: Nils Olsson (märks Trolig)', 'Finns redan i trädet: Nils Olsson', 'Mor: Kerstin Persdotter', 'Ny källa: Exempelby kyrkoarkiv', 'Skiljer sig, men ändras inte', '1870 i trädet']) await expect(box).toContainText(t);
    expect(await axe(page, '.ov')).toEqual([]); expect(await anna(page)).toEqual(before); // nothing yet
    await box.getByRole('button', { name: 'Lägg till', exact: true }).click(); await expect(box).toHaveCount(0);
    const after = await anna(page); expect(after.birthDate).toBe('1870'); expect(after.birthPlace).toBe('by'); expect(after.citations).toHaveLength(1);
    expect(await page.evaluate((p) => [p.fatherId, p.motherId].map((id) => { const q = app.ALL.persons[id]; return [q.given, q.surname, q.certainty]; }), after)).toEqual([['Nils', 'Olsson', 'probable'], ['Kerstin', 'Persdotter', 'probable']]);
    expect(await count(page)).toEqual([n[0] + 2, n[1] + 1]);

    await page.locator('#toast, .toast').getByRole('button', { name: 'Ångra' }).click();
    await expect.poll(() => count(page)).toEqual(n); expect(await anna(page)).toEqual(before);
  });

  test(`the wrong person stays away, until the note is taken out of the log ${name}`, async ({ page }) => {
    const { sec } = await start(page, { size, simple }); await sec.locator('#rgHint').click();
    await sec.getByRole('button', { name: 'Inte rätt person' }).click();
    await expect(sec.locator('.rg-strong')).toHaveCount(0);
    const log = await page.evaluate(() => Object.values(app.ALL.logs)); expect(log).toMatchObject([{ personId: 'anna', result: 'notfound', record: 'births/x' }]);
    await again(page); await page.evaluate(() => app.select('person', 'anna'));
    await expect(sec).toBeVisible(); await unfold(page, size); await sec.locator('#ldGo').click(); await expect(sec.locator('#rgList')).toContainText('Ingen födelse i registren passar Anna.'); await expect(sec.locator('.rg-strong')).toHaveCount(0);
    await page.evaluate((id) => app.Store.del('log', id), log[0].id); await expect(sec.locator('.rg-strong')).toHaveCount(1);
  });

  test(`where the registers do not reach, and when they cannot be fetched, it says so ${name}`, async ({ page }) => {
    const { sec, reg } = await start(page, { size, simple, anna: { birthPlace: 'far', birthDate: '1855' } }); await sec.locator('#ldGo').click();
    await expect(sec.locator('.rg-note')).toContainText('Registren har inte Röke församling för 1850-talet.'); await expect(sec.locator('#rgGo')).toHaveCount(0); expect(reg.asked).toHaveLength(2);
    expect(await sideways(page)).toBeLessThanOrEqual(0); expect(await axe(page)).toEqual([]);

    await again(page); reg.files = {}; await page.evaluate(async () => { await app.Store.put({ ...app.ALL.persons.anna, birthPlace: 'by', birthDate: '1870' }, { silent: true }); app.select('person', 'anna'); });
    await unfold(page, size); await sec.locator('#ldGo').click(); await expect(sec.locator('.rg-note')).toContainText('Registren gick inte att hämta just nu'); await expect(sec.locator('.ld').first()).toBeVisible();
    reg.files = registerFiles(HIT()); await sec.getByRole('button', { name: 'Försök igen' }).click(); await expect(sec.locator('.rg-strong')).toHaveCount(1);
  });
}

for (const size of ['phone', 'desktop']) for (const simple of [false, true]) test(`the children are found, added one by one and undone (${size}, ${simple ? 'simple' : 'usual'} mode)`, async ({ page }) => {
  const kid = (id, child, date, more) => birth({ id, child, date, fatherGiven: 'Karl', fatherSurname: 'Ekman', motherGiven: 'Anna', motherSurname: 'Nilsdotter', ...more });
  const { sec, reg } = await start(page, { size, simple, files: registerFiles([kid('k1', 'Elna', '1895-02-03'), kid('k2', 'Per', '1893-05-06', { sex: 'M' }), kid('k3', 'Hilda', '1894-01-02'), ...others()].map((r) => ({ ...r, date: r.date.replace(/^189\d/, (y) => String(y - 3)) }))) });
  await page.evaluate(async () => { const p = (x) => app.Store.put({ kind: 'person', events: [], citations: [], media: [], spouseIds: [], ...x }, { silent: true }); await p({ id: 'karl', given: 'Karl', surname: 'Ekman', sex: 'M', birthDate: '1865', deathDate: '1930', birthPlace: 'by' }); await p({ id: 'hilda', given: 'Hilda', surname: 'Ekman', sex: 'K', birthDate: '1891', deathDate: '1950', fatherId: 'karl', motherId: 'anna' }); app.select('person', 'anna'); });
  await unfold(page, size); await sec.locator('#ldGo').click(); await sec.locator('#ldQ').selectOption('children');
  await expect(sec.locator('[data-rg]')).toHaveCount(3); await expect(sec.locator('.rg-h b')).toHaveText(['Per', 'Elna', 'Hilda']); await expect(sec.locator('[data-rg]').last()).toContainText('Kan vara Hilda Ekman (1891–1950), som redan finns i trädet.');
  await expect(sec.getByRole('button', { name: 'Inte Annas barn' })).toHaveCount(3); expect(reg.asked.filter((p) => p.includes('/name/births-mother/'))).toHaveLength(1); expect(reg.asked.some((p) => p.includes('births-father'))).toBe(false);
  expect(await sideways(page)).toBeLessThanOrEqual(0); expect(await axe(page)).toEqual([]);

  const n = await count(page), box = page.locator('.ov .modal'); await sec.locator('[data-rgact=add]').first().click();
  for (const t of ['Lägg till barn till Anna', 'Nytt barn: Per (märks Trolig)', 'Far: Karl Ekman (finns redan i trädet, kopplas ihop)']) await expect(box).toContainText(t);
  await expect(box.locator('#rgSur')).toHaveValue('Ekman'); expect(await axe(page, '.ov')).toEqual([]);
  await box.locator('#rgSur').press('Enter'); await expect(box).toHaveCount(0); await expect(sec.locator('.rg-h b')).toHaveText(['Elna', 'Per', 'Hilda']); await expect(sec.locator('[data-rgact=add]').first()).toBeFocused();
  expect(await page.evaluate(() => { const { given, surname, fatherId, motherId, birthDate, sex } = Object.values(app.ALL.persons).find((p) => p.given === 'Per'); return { given, surname, fatherId, motherId, birthDate, sex }; })).toEqual({ given: 'Per', surname: 'Ekman', fatherId: 'karl', motherId: 'anna', birthDate: '1890-05-06', sex: 'M' });
  expect(await count(page)).toEqual([n[0] + 1, n[1] + 1]);
  await page.locator('.toast').getByRole('button', { name: 'Ångra' }).click(); await expect.poll(() => count(page)).toEqual(n);
  await sec.getByRole('button', { name: 'Inte Annas barn' }).first().click(); await expect(sec.locator('.rg-h b')).toHaveText(['Elna', 'Hilda']);
});

for (const size of ['phone', 'desktop']) for (const simple of [false, true]) test(`names spelt nearly the same are searched when somebody asks (${size}, ${simple ? 'simple' : 'usual'} mode)`, async ({ page }) => {
  const files = registerFiles([birth({ child: 'Elna', motherGiven: 'Kjerstin', date: '1872-02-03' }), ...others()], { kB: { 'names/': 300, 'name/births-mother': 1800 } });
  const { sec, reg } = await start(page, { size, simple, files, anna: { given: 'Kerstin', surname: 'Persdotter', birthDate: '1845' } });
  await sec.locator('#ldGo').click(); await sec.locator('#ldQ').selectOption('children');
  const go = sec.locator('#rgGo'); await expect(go).toHaveText('Sök också på liknande stavningar (hämtar högst 2 MB)'); await expect(sec.locator('.rg-note')).toContainText('Inget barn i registren passar Kerstin.');
  await page.waitForTimeout(500); expect(reg.asked.some((p) => p.includes('names/'))).toBe(false); expect(await sideways(page)).toBeLessThanOrEqual(0); expect(await axe(page)).toEqual([]);
  await go.focus(); await page.keyboard.press('Enter'); // the list and the file weigh more than one press may fetch
  await expect(go).toHaveText('Sök på fler liknande stavningar (hämtar cirka 1,8 MB)'); expect(reg.asked.filter((p) => p.includes('/names/'))).toHaveLength(1);
  const kept = reg.files; reg.files = {}; await go.click(); await expect(sec.locator('.rg-note')).toContainText('De liknande stavningarna gick inte att hämta just nu'); reg.files = kept;
  await sec.getByRole('button', { name: 'Försök igen' }).click();
  await expect(sec.locator('.rg-h b')).toHaveText(['Elna']); await expect(sec.locator('[data-rg]')).toContainText('med annan stavning'); await expect(go).toHaveCount(0);
});

for (const size of ['phone', 'desktop']) for (const simple of [false, true]) test(`a wedding is found, added and undone (${size}, ${simple ? 'simple' : 'usual'} mode)`, async ({ page }) => {
  const files = registerFiles([wedding({ id: 'w' }), ...others()]), { sec, reg } = await start(page, { size, simple, files, anna: { given: 'Kerstin', surname: 'Persdotter', birthDate: '1842' } }), before = await anna(page), n = await count(page);
  await sec.locator('#ldGo').click(); await sec.locator('#ldQ').selectOption('marriage');
  await expect(sec.locator('.rg-t')).toHaveText('Ur Riksarkivets vigselregister'); const hit = sec.locator('[data-rg]'); await expect(hit).toHaveCount(1);
  for (const t of ['Nils Olsson och Kerstin Persdotter', '2 november 1866 · Exempelby', 'Brudgum: 26 år, dräng, från Norrtorp · Brud: 24 år', 'åldern i vigselnotisen stämmer (24 år)']) await expect(hit).toContainText(t);
  await expect(hit.locator('[data-rgact=image]')).toHaveAttribute('href', 'https://sok.riksarkivet.se/bildvisning/00012346_00009'); expect(reg.asked.filter((p) => p.includes('/marriages-'))).toHaveLength(1);
  expect(await sideways(page)).toBeLessThanOrEqual(0); expect(await axe(page)).toEqual([]);
  await hit.getByRole('button', { name: 'Lägg till…' }).click();
  const box = page.locator('.ov .modal'); for (const t of ['Partner: Nils Olsson (märks Overifierad)', 'Finns redan i trädet: Nils Olsson', 'Partnern född: ca 1840', 'Vigsel: 2 november 1866', 'Plats: Exempelby', 'Ny källa: Exempelby kyrkoarkiv, Lysnings- och vigselböcker']) await expect(box).toContainText(t);
  expect(await axe(page, '.ov')).toEqual([]); await box.getByRole('button', { name: 'Lägg till', exact: true }).click(); await expect(box).toHaveCount(0);
  const after = await anna(page); expect(after.spouseIds).toHaveLength(1); expect(after.events).toMatchObject([{ type: 'Vigsel', date: '1866-11-02', placeId: 'by', withId: after.spouseIds[0] }]); expect(await count(page)).toEqual([n[0] + 1, n[1] + 1]);
  await sec.locator('#ldGo').click(); await sec.locator('#ldQ').selectOption('marriage'); await expect(hit).toContainText('Finns i trädet');
  await page.locator('#toast, .toast').getByRole('button', { name: 'Ångra' }).click(); await expect.poll(() => count(page)).toEqual(n); expect(await anna(page)).toEqual(before);
  await sec.getByRole('button', { name: 'Inte rätt person' }).click(); await expect(hit).toHaveCount(0); await expect(sec.locator('.rg-note')).toContainText('Ingen vigsel i registren passar Kerstin.');
});

test('turned off in the settings, nothing is fetched until the button is pressed', async ({ page }) => {
  const { sec, reg } = await start(page, { off: true }); await sec.locator('#ldGo').click();
  const go = sec.locator('#rgGo'); await expect(go).toHaveText('Sök i Riksarkivets register'); await page.waitForTimeout(700); expect(reg.asked).toEqual([]);
  await go.click(); await expect(sec.locator('.rg-strong')).toHaveCount(1);
  await page.evaluate(() => document.querySelector('#settingsBtn').click());
  const box = page.locator('#setReg'); await expect(box).not.toBeChecked(); await box.check(); expect(await page.evaluate(() => localStorage.getItem('sa-register'))).toBe('1');
});

test('more than 200 kB waits for a button that says how much', async ({ page }) => {
  const { sec, reg } = await start(page, { files: registerFiles(HIT(), { kB: { 'parish/': 340 } }) }); await sec.locator('#ldGo').click();
  const go = sec.getByRole('button', { name: 'Sök i Riksarkivets register (hämtar cirka 340 kB)' }); await expect(go).toBeVisible(); expect(reg.asked).toHaveLength(2);
  await go.click(); await expect(sec.locator('.rg-strong')).toHaveCount(1); expect(reg.asked).toHaveLength(3);
});

test('at most three hits, and the rest behind a button', async ({ page }) => {
  const { sec } = await start(page, { files: registerFiles([...Array(5)].map((_, i) => birth({ id: `y${i}`, date: `1870-0${i + 1}-04` }))) }); await sec.locator('#ldGo').click();
  await expect(sec.locator('[data-rg]')).toHaveCount(3); await sec.getByRole('button', { name: 'Fler träffar (2)' }).click(); await expect(sec.locator('[data-rg]')).toHaveCount(5);
});

test('the keyboard alone goes all the way', async ({ page }) => {
  const { sec } = await start(page); await sec.locator('#rgHint').focus(); await page.keyboard.press('Enter'); await expect(sec.locator('#ldGo')).toBeFocused();
  for (let i = 0; i < 12 && !await page.evaluate(() => document.activeElement.matches('[data-rgact=add]')); i++) await page.keyboard.press('Tab');
  await expect(sec.locator('[data-rgact=add]')).toBeFocused(); await page.keyboard.press('Enter');
  await expect(page.locator('.ov [data-ok]')).toBeFocused(); await page.keyboard.press('Enter');
  await expect.poll(async () => (await anna(page)).citations.length).toBe(1); await expect(sec.locator('#ldGo')).toBeFocused();
  await page.keyboard.press('Control+z'); await expect.poll(async () => (await anna(page)).citations.length).toBe(0);
});

test('nothing is fetched for somebody living, in the example, or before a person is opened', async ({ page }) => {
  const { sec, reg } = await start(page, { who: 'bo' }); await expect(sec).toBeVisible(); await page.waitForTimeout(700); expect(reg.asked).toEqual([]);
  await page.evaluate(() => { app.Store.demo = true; app.select('person', 'anna'); }); await sec.locator('#ldGo').click(); await page.waitForTimeout(700);
  await expect(sec.locator('.ld').first()).toBeVisible(); await expect(sec.locator('#rgList')).toHaveCount(0); expect(reg.asked).toEqual([]);
});
