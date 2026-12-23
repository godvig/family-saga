import { test, expect, fresh } from './fixtures.mjs';

/* The crown and the plate with the years on the cards of those who have reigned (reign, only in the example). */

async function open(page, hash = 'exempel') {
  await page.goto('/#' + hash);
  await expect.poll(() => page.evaluate(() => typeof app !== 'undefined' && app.ui.treeShown ? app.ui.treeShown.size : 0)).toBeGreaterThan(0);
}
const cards = (page, size) => page.evaluate((c) => { app.ui.cardSize = c; app.ui.treeKey = null; app.renderAll(true); }, size);

for (const size of ['compact', 'big']) {
  test(`25 people in the example have a crown and their years, ${size} cards`, async ({ page }) => {
    await open(page);
    await cards(page, size);
    const seen = await page.evaluate(() => {
      const box = (e) => { const m = /translate\(([-\d.]+),([-\d.]+)\)/.exec(e.getAttribute('transform')); return [+m[1], +m[2]]; }, out = {};
      for (const p of Object.values(app.ALL.persons)) { // no view shows everyone, so build the tree around each in turn
        app.setFocus(p.id); app.ui.treeKey = null; app.renderAll(true);
        const c = document.querySelector(`#treeSvg g.card[data-k="${p.id}"]`), crowns = c.querySelectorAll('.crown'), plates = c.querySelectorAll('.reign');
        if (!crowns.length && !plates.length) continue;
        const r = plates[0].querySelector('rect'), t = plates[0].querySelector('text');
        out[p.id] = { n: [crowns.length, plates.length], years: t.textContent, tips: [crowns[0], plates[0]].map((g) => g.querySelector('title').textContent === p.occupation), crown: box(crowns[0]), plate: [...box(plates[0]), +r.getAttribute('width'), +r.getAttribute('height')],
          card: [+c.querySelector('.bg').getAttribute('width'), +c.querySelector('.bg').getAttribute('height')], fits: t.getComputedTextLength() < +r.getAttribute('width') - 6, text: [getComputedStyle(t).fontSize, getComputedStyle(t).fontWeight], line: getComputedStyle(c.querySelector('.yr')).fontSize };
      }
      return out;
    });
    expect(Object.keys(seen)).toHaveLength(25);
    for (const s of Object.values(seen)) {
      expect(s).toMatchObject({ n: [1, 1], tips: [true, true], fits: true, ...(size === 'big'
        ? { crown: [30, -2], card: [224, 100] } : { crown: [42, 4], card: [104, 124] }) });
      // the plate: text as large as the line of years, centred over the picture's bottom edge, inside the card
      expect(s.text).toEqual([s.line, '600']);
      const [x, y, w, h] = s.plate, [mid, edge] = size === 'big' ? [42, 90] : [52, 66];
      expect(x + w / 2).toBe(mid);
      expect(y).toBeLessThan(edge); expect(y + h).toBeGreaterThan(edge);
      expect(x).toBeGreaterThan(0); expect(x + w).toBeLessThan(s.card[0]); expect(y + h).toBeLessThan(s.card[1]);
    }
    expect([seen.p_gustav1.years, seen.p_sigismund.years, seen.p_wladyslaw.years, seen.p_carl16.years]).toEqual(['1523–1560', '1592–1599', '1632–1648', '1973–']);
  });

  test(`the crown and the plate keep clear of the marks on the card, ${size} cards`, async ({ page }) => {
    await open(page);
    // every mark at once: open question, unverified, news, more descendants (as a brother of the grandfather), no source
    for (const news of ['added', 'changed']) {
      const hits = await page.evaluate(([size, news]) => {
        app.Share.news = () => ({ added: {}, changed: {}, [news]: { p_johan3: ['x'] } });
        app.ALL.comments.c1 = { id: 'c1', kind: 'comment', personId: 'p_johan3', text: 'Fiktiv fråga', createdAt: new Date().toISOString() };
        Object.assign(app.ALL.persons.p_johan3, { certainty: 'unverified', citations: [] });
        app.setFocus('p_karl10'); app.ui.ancGen = 4; app.ui.kinDeg = 4; app.ui.cardSize = size; app.ui.treeKey = null; app.renderAll(true);
        const c = document.querySelector('#treeSvg g.card[data-k="p_johan3"]'), mine = [...c.querySelectorAll('.crown, .reign')].map((e) => e.getBoundingClientRect());
        const others = [...c.querySelectorAll('.newbadge, .certq, .qbadge, .morebadge')].concat([...c.children].filter((e) => e.nodeName === 'circle'), [...c.querySelectorAll('text.nm, text.yr')]);
        const cross = (a, b) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
        return { marks: others.filter((e) => e.nodeName !== 'text').length, crossed: others.filter((e) => mine.some((m) => cross(m, e.getBoundingClientRect()))).map((e) => e.getAttribute('class') || e.nodeName) };
      }, [size, news]);
      expect(hits).toEqual({ marks: 5, crossed: [] });
    }
  });
}

for (const view of ['vasa', 'bernadotte']) { // compact and big cards
  test(`the years stay on the plate when the font arrives after the tree is drawn, ${view}`, async ({ page }) => {
    let release; const later = new Promise((r) => { release = r; });
    await page.route('**/*.woff2', async (r) => { await later; await r.continue(); });
    await page.goto('/#exempel-' + view, { waitUntil: 'commit' });
    const room = () => page.locator('#treeSvg .reign').evaluateAll((all) => all.map((g) => +g.querySelector('rect').getAttribute('width') - g.querySelector('text').getComputedTextLength()));
    await expect.poll(async () => (await room()).length).toBeGreaterThan(5);
    const widths = () => page.locator('#treeSvg .reign rect').evaluateAll((all) => all.map((r) => r.getAttribute('width')));
    const before = await widths();
    release();
    await page.evaluate(() => document.fonts.ready);
    await expect.poll(() => page.evaluate(() => document.fonts.check('600 10px "IBM Plex Sans"'))).toBe(true);
    expect(Math.min(...await room())).toBeGreaterThan(2);
    expect(await widths()).toEqual(before);
  });
}

test('a card without a reign is drawn exactly as before', async ({ page }) => {
  await fresh(page);
  await page.evaluate(async () => {
    await app.Store.putMany([{ id: 'f1', kind: 'person', given: 'Fiktiv', surname: 'Exempelsson', sex: 'M', birthDate: '1850', deathDate: '1910', occupation: 'Kung av Ingenstans 1870–1900', spouseIds: [], citations: [], events: [], media: [], notes: '' }]);
    location.hash = 'trad';
  });
  await expect(page.locator('#treeSvg g.card')).toHaveCount(1);
  const drawn = async (size) => { await cards(page, size); return page.locator('#treeSvg g.card').evaluate((c) => c.innerHTML); };
  const eye = (at) => `<g class="eye" transform="translate(${at})"><rect width="22" height="20" rx="5"></rect><path d="M4 10s2.5-5 7-5 7 5 7 5-2.5 5-7 5-7-5-7-5zM4 4l14 12" transform="translate(0,0)"></path><title>Dölj i vyn…</title></g>`;
  const dot = (x, y) => `<circle cx="${x}" cy="${y}" r="3.5" style="fill: var(--warn);"><title>Ingen källa ännu</title></circle>`;
  expect(await drawn('compact')).toBe('<rect class="bg" width="104" height="124" rx="9"></rect><rect x="8" y="0" width="88" height="5" rx="2" style="fill: var(--male);"></rect>'
    + '<g class="ph-slot can"><rect x="30" y="12" width="44" height="54" rx="6"></rect><text class="ini" x="52" y="44" text-anchor="middle">FE</text><title>Lägg till en bild</title></g>'
    + '<text class="nm" x="52" y="82" text-anchor="middle" style="font-size: 12px;"><tspan x="52" dy="0">Fiktiv</tspan><tspan x="52" dy="14">Exempelsson</tspan><title>Fiktiv Exempelsson</title></text>'
    + '<text class="yr" x="52" y="112" text-anchor="middle">1850 – 1910</text>' + dot(93, 14) + eye('78,22'));
  expect(await drawn('big')).toBe('<rect class="bg" width="224" height="100" rx="9"></rect><rect width="5" height="84" x="0" y="8" rx="2" style="fill: var(--male);"></rect>'
    + '<g class="ph-slot can"><rect x="12" y="10" width="60" height="80" rx="6"></rect><text class="ini" x="42" y="52" text-anchor="middle">FE</text><text class="add" x="42" y="81" text-anchor="middle">+ bild</text><title>Lägg till en bild</title></g>'
    + '<text class="nm" x="84" y="28"><tspan x="84" dy="0">Fiktiv</tspan><tspan x="84" dy="16">Exempelsson</tspan><title>Fiktiv Exempelsson</title></text>'
    + '<text class="yr" x="84" y="64">1850 – 1910</text><text class="pl" x="84" y="81">Kung av Ingenstans …</text>' + dot(213, 11) + eye('194,74'));
});

test('the exported picture has the portraits, the crowns and the plates, in the light colours', async ({ page }) => {
  await open(page);
  await page.evaluate(() => app.applyTheme('dark'));
  const r = await page.evaluate(async () => {
    const make = URL.createObjectURL; let svg = '';
    URL.createObjectURL = (b) => { b.text().then((t) => { svg = t; }); return make.call(URL, b); };
    const { canvas } = await app.svgSnapshot(document.querySelector('#treeSvg'), 'Exempel');
    URL.createObjectURL = make;
    const doc = new DOMParser().parseFromString(svg, 'image/svg+xml'), crowns = [...doc.querySelectorAll('path')].filter((p) => p.getAttribute('d').startsWith('M3.2 12.6'));
    const plate = [...doc.querySelectorAll('text')].find((t) => t.textContent === '1523–1560');
    return { size: canvas.width, crowns: crowns.length, crown: crowns[0].getAttribute('style'), plate: plate.previousElementSibling.getAttribute('style'), text: plate.getAttribute('style'),
      pictures: [...doc.querySelectorAll('image')].map((i) => i.getAttribute('href').slice(0, 22)) };
  });
  expect(r.size).toBeGreaterThan(1000);
  expect(r.crowns).toBe(await page.locator('#treeSvg .crown').count());
  expect(r.crowns).toBe(10);
  expect(r.crown).toContain('fill:rgb(224, 181, 58)');
  expect(r.crown).toContain('stroke:rgb(107, 74, 14)');
  expect(r.plate).toContain('fill:rgb(239, 213, 138)');
  expect(r.text).toContain('fill:rgb(63, 45, 6)');
  expect(r.pictures).toHaveLength(14);
  expect(new Set(r.pictures)).toEqual(new Set(['data:image/jpeg;base64']));
});
