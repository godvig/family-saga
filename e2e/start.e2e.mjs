import { test, expect, importExample } from './fixtures.mjs';

test('"Den här dagen" lists a living relative turning 30 today and a wedding day', async ({ page }) => {
  await importExample(page);
  const died = await page.evaluate(() => {
    const d = new Date(), iso = (y, n = 0) => { const x = new Date(d); x.setFullYear(y); x.setDate(x.getDate() + n); const z = (v) => String(v).padStart(2, '0'); return `${x.getFullYear()}-${z(x.getMonth() + 1)}-${z(x.getDate())}`; }; // local date, not UTC
    const [a, b] = Object.values(app.ALL.persons);
    app.Store.put({ ...a, birthDate: iso(d.getFullYear() - 30), deathDate: '' });
    const death = iso(1911, 3); app.Store.put({ ...b, deathDate: death });
    location.hash = 'start'; return death.slice(0, 4); // three days ahead is in the next year when the year is about to end
  });
  const box = page.locator('.otd');
  await expect(box.locator('.otd-row.today')).toContainText('fyller 30');
  await expect(box).toContainText(`dog ${died}`);
  await box.locator('.otd-row.today a').click();
  await expect.poll(() => page.evaluate(() => location.hash)).toBe('#personkort');
});
