import { readFileSync } from 'node:fs';
import { test, expect, fresh } from './fixtures.mjs';

/* "Leta": the question in the person panel and the list of sources. No archive is ever asked: every page a source opens
   is answered from here. All people are fictional. */
test.use({ proxy: { server: 'http://127.0.0.1:9', bypass: 'localhost,127.0.0.1' } }); // a dead end: whatever is not answered here gets nowhere
const AXE = readFileSync('node_modules/axe-core/axe.min.js', 'utf8');
const SIZES = { phone: { width: 390, height: 844 }, desktop: { width: 1440, height: 900 } };

/** An archive with Anna (dead, no parents), Bo (living) and Cilla (no year); the panel is open on who is named. */
async function start(page, size, { simple = false, who = 'anna' } = {}) {
  await page.context().route((u) => !/^(localhost|127\.0\.0\.1)$/.test(u.hostname), (r) => r.fulfill({ contentType: 'text/html', body: '<title>arkiv</title>' }));
  await page.setViewportSize(SIZES[size]);
  await fresh(page);
  await page.evaluate(async ({ simple, who }) => {
    app.applySimple(simple);
    await app.Store.put({ kind: 'place', id: 'pl', name: 'Påhittade socken' }, { silent: true });
    for (const p of [
      { id: 'anna', given: 'Anna', surname: 'Påhittad', sex: 'K', birthDate: '1870-03-04', birthPlace: 'pl', deathDate: '1940' },
      { id: 'bo', given: 'Bo', surname: 'Påhittad', sex: 'M', birthDate: '1985' },
      { id: 'cilla', given: 'Cilla', surname: 'Påhittad', sex: 'K' },
      { id: 'dag', given: 'Dag', surname: 'Påhittad', sex: 'M', birthDate: '1450', deathDate: '1500' },
    ]) await app.Store.put({ kind: 'person', spouseIds: [], events: [], citations: [], media: [], ...p }, { silent: true });
    location.hash = 'trad'; app.setFocus(who);
  }, { simple, who });
  await expect(page.locator('#treeSvg .card').first()).toBeVisible();
  await page.evaluate((id) => app.select('person', id), who);
  const sec = page.locator('#panel .leads'); await expect(sec).toBeVisible();
  if (size === 'phone') { await page.click('.sheet-handle'); await expect(page.locator('#panel')).toHaveClass(/expanded/); } // the panel is a low sheet there
  return sec;
}
const axe = async (page) => {
  await page.evaluate(AXE);
  const r = await page.evaluate(() => window.axe.run('#panel', { resultTypes: ['violations'] }));
  return r.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(' | ')}`);
};
const logs = (page) => page.evaluate(() => Object.values(app.ALL.logs).map((l) => ({ lead: l.lead, question: l.question, result: l.result, today: l.date === app.localDay(), goal: l.goal, where: l.where })));

for (const size of ['phone', 'desktop']) for (const simple of [false, true]) {
  test(`the question opens a list of sources, and what came of it is logged (${size}, ${simple ? 'simple' : 'usual'} mode)`, async ({ page }) => {
    const sec = await start(page, size, { simple });
    await expect(sec.locator('.ld-q')).toHaveText('Vilka var Annas föräldrar?');
    // Right after the family, so that nobody has to scroll past the events and the sources to find it.
    expect(await page.evaluate(() => document.querySelector('.leads').previousElementSibling.querySelector('h4').textContent)).toBe('Familj');
    await sec.locator('#ldGo').click();
    await expect(sec.locator('.ld')).toHaveCount(3);
    const census = sec.locator('[data-ld=ra-folkrakning]');
    await expect(census).toBeInViewport();
    await expect(census).toContainText('1860–1930'); await expect(census).toContainText('Gratis');
    await expect(sec).toContainText('När du öppnar en källa ser den namnet du söker på.');

    await sec.locator('#ldMore').click();
    expect(await sec.locator('.ld').count()).toBeGreaterThan(3);
    await expect(sec.locator('.ld').last()).toContainText('Kräver abonnemang');
    for (const a of await sec.locator('[data-ldopen]').all()) { await expect(a).toHaveAttribute('target', '_blank'); await expect(a).toHaveAttribute('rel', 'noopener noreferrer'); }
    // Nothing sticks out sideways.
    expect(await page.evaluate(() => { const p = document.querySelector('#panel'); return p.scrollWidth - p.clientWidth; })).toBeLessThanOrEqual(0);
    await sec.locator('#ldMore').click();

    const ask = census.locator('.ld-ask'); await expect(ask).toBeHidden();
    const [tab] = await Promise.all([page.context().waitForEvent('page'), census.locator('[data-ldopen]').click()]);
    expect(tab.url()).toBe('https://sok.riksarkivet.se/folkrakningar/?Fornamn=Anna&Efternamn=P%C3%A5hittad&DatumFran=1869&DatumTill=1871&Kon=K');
    await tab.close();
    await expect(ask).toBeVisible();
    await ask.getByRole('button', { name: 'Hittade inget' }).click();
    await expect(page.locator('#panel .research .lg.r-notfound')).toContainText('Vilka var Annas föräldrar?');
    await expect(sec.locator('.ld').first()).not.toHaveAttribute('data-ld', 'ra-folkrakning'); // it has moved down
    if (!await census.count()) await sec.locator('#ldMore').click();
    await expect(census).toContainText(/Letat här \d+ \p{L}+: inget/u);

    await sec.locator('#ldQ').selectOption('marriage');
    await expect(sec.locator('#ldQ option:checked')).toHaveText('Vem gifte sig Anna med?');
    await expect(census).not.toContainText('Letat här'); // another question, another search
    const [tab2] = await Promise.all([page.context().waitForEvent('page'), sec.locator('[data-ld=ra-kyrkbocker] [data-ldopen]').click()]);
    await tab2.close();
    await sec.locator('[data-ld=ra-kyrkbocker]').getByRole('button', { name: 'Jag hittade något' }).click();
    await expect.poll(() => logs(page).then((l) => l.length)).toBe(2);
    expect((await logs(page)).sort((a, b) => a.result.localeCompare(b.result))).toEqual([
      { lead: 'ra-kyrkbocker', question: 'marriage', result: 'found', today: true, goal: 'Vem gifte sig Anna med?', where: 'Kyrkböcker, Riksarkivet' },
      { lead: 'ra-folkrakning', question: 'parents', result: 'notfound', today: true, goal: 'Vilka var Annas föräldrar?', where: 'Folkräkningarna, Riksarkivet' },
    ]);
  });
}

for (const size of ['phone', 'desktop']) test(`the panel with the list open has no accessibility faults (${size})`, async ({ page }) => {
  const sec = await start(page, size);
  await sec.locator('#ldGo').click(); await sec.locator('#ldMore').click();
  await page.context().route('**', (r) => r.abort());
  await sec.locator('[data-ldopen]').first().click();
  await expect(sec.locator('.ld-ask').first()).toBeVisible();
  expect(await axe(page)).toEqual([]);
});

test('the keyboard alone goes all the way', async ({ page }) => {
  const sec = await start(page, 'desktop');
  const focused = () => page.evaluate(() => { const e = document.activeElement; return e.id || e.dataset.ldgot || (e.hasAttribute('data-ldopen') ? e.closest('.ld').dataset.ld : e.tagName); });
  const tabTo = async (what) => { for (let i = 0; i < 60; i++) { if (await focused() === what) return; await page.keyboard.press('Tab'); } throw new Error('never reached ' + what); };
  await page.locator('#panel [data-act=card]').focus();
  await tabTo('ldGo'); await page.keyboard.press('Enter');
  expect(await focused()).toBe('ldGo'); await expect(sec.locator('#ldGo')).toHaveAttribute('aria-expanded', 'true');
  await page.keyboard.press('Shift+Tab'); expect(await focused()).toBe('ldQ'); await page.keyboard.press('ArrowDown');
  await expect(sec.locator('#ldQ option:checked')).toHaveText('När och var föddes Anna?'); expect(await focused()).toBe('ldQ');
  await tabTo('ldMore'); await page.keyboard.press('Enter'); expect(await focused()).toBe('ldMore');
  await page.keyboard.press('Shift+Tab'); await page.keyboard.press('Shift+Tab'); await page.keyboard.press('Shift+Tab');
  expect(await focused()).toBe('ra-folkrakning');
  const [tab] = await Promise.all([page.context().waitForEvent('page'), page.keyboard.press('Enter')]); await tab.close();
  await page.keyboard.press('Tab'); expect(await focused()).toBe('found');
  await page.keyboard.press('Tab'); expect(await focused()).toBe('notfound');
  await page.keyboard.press('Enter');
  await expect.poll(() => logs(page).then((l) => l.length)).toBe(1);
  await expect.poll(focused).toBe('ra-folkrakning'); // still there, further down
});

test('when one parent is known, the question is about the other', async ({ page }) => {
  const sec = await start(page, 'desktop'), q = sec.locator('.ld-q');
  const parents = (x) => page.evaluate((x) => app.Store.put({ ...app.ALL.persons.anna, fatherId: '', motherId: '', ...x }), x);
  await parents({ fatherId: 'dag' }); await expect(q).toHaveText('Vem var Annas mor?');
  await parents({ motherId: 'cilla' }); await expect(q).toHaveText('Vem var Annas far?');
  await sec.locator('#ldGo').click(); await expect(sec.locator('#ldQ option:checked')).toHaveText('Vem var Annas far?'); await sec.locator('#ldGo').click();
  await parents({ fatherId: 'borttagen', motherId: '' }); await expect(q).toHaveText('Vilka var Annas föräldrar?');
});

test('somebody who counts as living gets no button and no link, and a missing year is asked for', async ({ page }) => {
  const sec = await start(page, 'desktop', { who: 'bo' });
  await expect(sec).toContainText('Bo räknas som levande. Arkiven visar inte levande personer');
  await expect(sec.locator('button, a')).toHaveCount(0);
  await page.evaluate(() => app.select('person', 'cilla'));
  await expect(sec).toContainText('Skriv in ungefär när Cilla föddes');
  await expect(sec.locator('button, a')).toHaveCount(0);
});

test('a time that no source covers is said in words', async ({ page }) => {
  const sec = await start(page, 'desktop', { who: 'dag' });
  await sec.locator('#ldGo').click();
  await expect(sec.locator('.ld-none')).toContainText('Ingen av källorna här täcker den tid då Dag levde.');
  await expect(sec.locator('.ld')).toHaveCount(1);
  await expect(sec.locator('.ld')).toContainText('Fråga andra forskare');
});
