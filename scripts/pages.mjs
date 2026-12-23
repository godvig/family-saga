#!/usr/bin/env node
/* Makes the pictures and the lists on the pages under /slakttrad/ from the built-in example.
   - The trees are the example's named views (DEMO_VIEWS in src/app/demo.js), drawn by the app itself in a
     browser: light theme, no editing marks, compact cards made just wide enough that no name is cut short.
   - The lists of people, sources and portraits come from the same view, so picture and text cannot drift apart.
     Where the portraits come from is in examples/portraits/portraits.json. The overview's list of regents is
     everyone in the example with a reign.
   - The pictures are WebP: the browser takes the screenshot and its own canvas encodes it, so nothing needs
     installing. Nothing over the weights in LIMITS is saved.
   - Everything lands between <!-- pages:name --> and <!-- /pages:name --> in the HTML files. The rest of those
     files is written by hand and never touched here.
   - data-example is a fingerprint of the example and the view. e2e/pages.e2e.mjs compares it with the example
     as it is now, and fails if someone changes the example without running this again.
   - A picture's address carries a hash of its content (?h=…), so a remade one is a new address for every cache.
   Usage: npm run pages            */
/* global app, document, Image */ // inside page.evaluate
import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { readFileSync, writeFileSync } from 'node:fs';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

/** One page per named view: its folder, its picture, what the picture shows, and the corner used as a preview. */
export const PAGES = {
  bernadotte: { dir: 'slakttrad/bernadotte', image: 'bernadotte-slakttrad.webp', preview: 'bernadotte-liten.webp',
    alt: (n) => `Släktträd över ätten Bernadotte med ${n} personer, från Karl XIV Johan till kronprinsessan Victoria.`,
    previewAlt: 'Början av Bernadottes släktträd: Karl XIV Johan och Desideria, Oscar I och Josefina av Leuchtenberg.' },
  vasa: { dir: 'slakttrad/vasa', image: 'gustav-vasa-slakttrad.webp', preview: 'vasa-liten.webp',
    alt: (n) => `Släktträd över Gustav Vasa med ${n} personer: hans föräldrar, tre hustrur och ättlingar i tre led.`,
    previewAlt: 'Början av Gustav Vasas släktträd: hans föräldrar, Gustav Vasa och de tre hustrurna.' },
};
const ZOOM = 1.1, DENSITY = 2, MARGIN = 24; // the picture's size on the page, its pixels per CSS pixel, the edge around the tree
const PREVIEW = { width: 690, height: 400 };
export const LIMITS = { tree: 300_000, preview: 100_000 }; // bytes; tests/pages.test.mjs holds the pages to them
const QUALITY = 0.82; // WebP, 0 to 1
const PORTRAITS = JSON.parse(readFileSync(new URL('../examples/portraits/portraits.json', import.meta.url), 'utf8'));

const hash = (data) => createHash('sha256').update(data).digest('hex');
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

/* ---------- blocks in the HTML files ---------- */
const markers = (name) => [`<!-- pages:${name} -->`, `<!-- /pages:${name} -->`];
/** What is between the markers, or null. */
export function block(html, name) {
  const [open, close] = markers(name), a = html.indexOf(open), b = html.indexOf(close);
  return a < 0 || b < a ? null : html.slice(a + open.length, b);
}
function setBlock(html, name, content) {
  const old = block(html, name), [open, close] = markers(name);
  if (old === null) throw new Error(`the markers for "${name}" are missing`);
  return html.replace(open + old + close, () => open + content + close);
}

/* ---------- the tree as data ---------- */
/** Open a named view in the app and read who is in it, generation by generation. */
export async function readTree(page, name) {
  await page.goto('about:blank'); // from one view to another only the hash changes; start clean
  await page.goto('/#exempel-' + name);
  await page.waitForFunction(() => typeof app !== 'undefined' && app.Store.demo && app.ui.treePos && app.ui.treePos.size);
  const tree = await page.evaluate((name) => {
    const view = app.DEMO_VIEWS[name], pos = app.ui.treePos, focusY = pos.get(view.focus).y, P = app.P;
    // "ca" is in the dates; the app's lifespan, as on the cards, leaves it out
    const about = (date, year) => (year && /^ca\s/.test(date) ? 'ca ' + year : year);
    const years = (p) => { const [born, died] = app.lifespan(p).split(' – '); return [about(p.birthDate, born), about(p.deathDate, died)].join(' – '); };
    const parents = (p) => [p.fatherId, p.motherId].filter((id) => pos.has(id)).map((id) => app.fullName(P(id)));
    const person = (p) => ({ name: app.fullName(p), years: years(p), living: !!p.living, title: p.occupation || '', child: { M: 'son', K: 'dotter' }[p.sex] || 'barn', parents: parents(p) });
    const rows = [...new Set([...pos.values()].map((o) => o.y))].sort((a, b) => a - b);
    const generations = rows.map((y, i) => {
      const row = [...pos].filter(([, o]) => o.y === y).sort((a, b) => a[1].x - b[1].x).map(([id]) => P(id));
      const above = new Set(i ? [...pos].filter(([, o]) => o.y === rows[i - 1]).map(([id]) => id) : []);
      const named = new Set(), people = [], portraits = [];
      // below the focus person the children come first and the partners with them; above, each couple once
      const first = y < focusY ? row : y === focusY ? row.filter((p) => p.id === view.focus) : row.filter((p) => above.has(p.fatherId) || above.has(p.motherId));
      for (const p of first) {
        if (named.has(p.id)) continue;
        const partners = p.spouseIds.filter((id) => pos.has(id)).map(P);
        for (const q of [p, ...partners]) { named.add(q.id); if (q.media.length) portraits.push(q.id); }
        people.push({ ...person(p), partners: partners.map(person) });
      }
      if (named.size !== row.length) throw new Error('someone in the picture is missing from the list: ' + row.filter((p) => !named.has(p.id)).map((p) => p.id));
      return { step: i - rows.indexOf(focusY), people, portraits };
    });
    const cited = new Set([...pos.keys()].flatMap((id) => P(id).citations.map((c) => c.sourceId)));
    const data = app.demoData();
    const regents = data.persons.filter((p) => p.reign).map((p) => ({ name: app.fullName(p), title: p.occupation, ...p.reign })).sort((a, b) => a.from - b.from || a.to - b.to);
    return { view, data, count: pos.size, generations, regents, portraits: generations.flatMap((g) => g.portraits), sources: data.sources.filter((s) => cited.has(s.id)).map(({ title, archive, url }) => ({ title, archive, url })) };
  }, name);
  const { data, ...rest } = tree;
  // the example gets new timestamps and new ids for events and citations every time it is built
  const steady = JSON.stringify([rest.view, data], (k, v) => (k === 'createdAt' || (k === 'id' && /^[ec]_/.test(v)) ? undefined : v));
  return { ...rest, fingerprint: hash(steady).slice(0, 16) };
}

const ORDINALS = ['Första', 'Andra', 'Tredje', 'Fjärde', 'Femte', 'Sjätte', 'Sjunde', 'Åttonde', 'Nionde', 'Tionde'];
const CHILDREN = ['barn', 'barnbarn', 'barnbarnsbarn'];
function heading({ step, people }) {
  if (step < -1) throw new Error('no heading for generations above the parents');
  if (step < 0) return 'Föräldrar';
  if (step === 0) return people[0].name;
  return `${ORDINALS[step - 1]} ledet${CHILDREN[step - 1] ? ': ' + CHILDREN[step - 1] : ''}`;
}
const years = (p) => `<span class="years">(${p.living ? 'född ' + p.years.match(/\d+/)[0] : p.years.replace(' – ', '–')})</span>`;
const title = (p) => (p.title ? ', ' + esc(p.title[0].toLowerCase() + p.title.slice(1)) : '');
const child = (p) => (p.parents.length ? `, ${p.child} till ${p.parents.map(esc).join(' och ')}` : '');
const partner = (p) => `${esc(p.name)} ${years(p)}${title(p)}${child(p)}`;

/** The lists for a page, as they stand between the markers. */
export function blocks(tree) {
  const person = (p) => `<li><b>${esc(p.name)}</b> ${years(p)}${title(p)}${child(p)}.${p.partners.length ? ` Gift med ${p.partners.map(partner).join('; ')}.` : ''}</li>`;
  return {
    people: '\n' + tree.generations.map((g) => `<h3>${esc(heading(g))}</h3>\n<ul>\n${g.people.map(person).join('\n')}\n</ul>\n`).join(''),
    portraits: `\n<ul>\n${tree.portraits.map((id) => PORTRAITS[id]).map((p) => `<li>${esc(p.caption)} <a href="${esc(p.source)}">Källa på Wikimedia Commons</a></li>`).join('\n')}\n</ul>\n`,
    sources: `\n<ul>\n${tree.sources.map((s) => `<li><a href="${esc(s.url)}">${esc(s.title)}</a>, ${esc(s.archive)}</li>`).join('\n')}\n</ul>\n`,
  };
}

/** The list of regents on the overview. Whoever did not reign in Sweden has the title too. */
export function regentList(regents) {
  const abroad = (r) => (/Sverige/.test(r.title) ? '' : ', ' + esc(r.title[0].toLowerCase() + r.title.slice(1).replace(/\s[\d–]+$/, '')));
  return `\n<ul class="regents">\n${regents.map((r) => `<li><b>${esc(r.name)}</b>${abroad(r)} <span class="years">${r.from}–${r.to || ''}</span></li>`).join('\n')}\n</ul>\n`;
}

/* ---------- the tree as a picture ---------- */
/** Turn the page into nothing but the tree in the open view, and return its size in CSS pixels. */
async function drawAlone(page) {
  return page.evaluate(async ({ ZOOM, MARGIN }) => {
    await document.fonts.ready;
    app.applyTheme('light'); app.Store.canEdit = false; app.ui.cardSize = 'compact';
    const card = app.CARD_FORMATS.compact;
    const draw = async () => { document.querySelector('#view').innerHTML = ''; app.ui.treeKey = null; app.renderAll(true); await document.fonts.ready; await new Promise((r) => setTimeout(r, 900)); };
    // the names as drawn, without the whole name in the tooltip
    const cut = () => [...document.querySelectorAll('#treeSvg g.card text')].some((t) => [...t.childNodes].some((n) => n.nodeName !== 'title' && n.textContent.includes('…')));
    await draw();
    while (cut()) { if (card.CW > 240) throw new Error('a name does not fit on any card'); card.CW += 4; card.PX += 2; await draw(); }
    const svg = document.querySelector('#treeSvg'), tree = svg.querySelector('g.vp');
    // every portrait has arrived, and none has given way to initials
    const portraits = [...svg.querySelectorAll('g.card image')], due = [...app.ui.treePos.keys()].filter((id) => app.P(id).media.length).length;
    await Promise.all(portraits.map((i) => i.decode()));
    if (portraits.length !== due || portraits.some((i) => !i.isConnected)) throw new Error(`${portraits.length} portraits of ${due}`);
    svg.querySelectorAll('.hit').forEach((e) => e.remove()); // invisible click areas would count as part of the drawing
    svg.querySelectorAll('g.card circle').forEach((e) => { if (e.textContent === 'Ingen källa ännu') e.remove(); }); // a reminder to whoever edits the tree
    if (svg.querySelector('.ghost, .eye, .can')) throw new Error('editing marks in the picture');
    const box = tree.getBBox(), width = Math.ceil((box.width + 2 * MARGIN) * ZOOM), height = Math.ceil((box.height + 2 * MARGIN) * ZOOM);
    document.documentElement.style.cssText = 'height:auto;overflow:visible';
    document.body.style.cssText = 'display:block;height:auto;overflow:visible';
    document.body.replaceChildren(svg);
    svg.style.cssText = `width:${width}px;height:${height}px;background:var(--paper)`;
    tree.setAttribute('transform', `scale(${ZOOM}) translate(${MARGIN - box.x},${MARGIN - box.y})`);
    const mark = document.createElementNS('http://www.w3.org/2000/svg', 'text');
    mark.textContent = 'släktsagan.se';
    mark.setAttribute('x', MARGIN * ZOOM); mark.setAttribute('y', height - MARGIN * ZOOM / 2);
    mark.style.cssText = 'font:400 13px "IBM Plex Sans";fill:var(--ink3)';
    svg.append(mark);
    return { width, height };
  }, { ZOOM, MARGIN });
}

/** A PNG as WebP, encoded by the browser. A browser that cannot would hand back a PNG without a word. */
async function webp(browser, png) {
  const page = await browser.newPage();
  try {
    return Buffer.from(await page.evaluate(async ({ png, QUALITY }) => {
      const img = new Image(), canvas = document.createElement('canvas');
      img.src = 'data:image/png;base64,' + png;
      await img.decode();
      canvas.width = img.naturalWidth; canvas.height = img.naturalHeight;
      canvas.getContext('2d').drawImage(img, 0, 0);
      const url = canvas.toDataURL('image/webp', QUALITY);
      if (!url.startsWith('data:image/webp')) throw new Error('this browser cannot make WebP');
      return url.split(',')[1];
    }, { png: png.toString('base64'), QUALITY }), 'base64');
  } finally { await page.close(); }
}

/* ---------- a local server for the files as they are ---------- */
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json' };
const ROOT = fileURLToPath(new URL('..', import.meta.url));
async function serve() {
  const server = createServer(async (req, res) => {
    const path = normalize(decodeURIComponent(new URL(req.url, 'http://localhost').pathname));
    try {
      const file = join(ROOT, path.endsWith('/') ? path + 'index.html' : path), body = await readFile(file);
      res.writeHead(200, { 'Content-Type': TYPES[extname(file)] || 'application/octet-stream' }).end(body);
    } catch { res.writeHead(404).end(); }
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  return server;
}

async function main() {
  const server = await serve(), browser = await chromium.launch({ executablePath: process.env.PW_CHROME || undefined });
  try {
    const edit = (file, changes) => { let html = readFileSync(file, 'utf8'); for (const [name, content] of Object.entries(changes)) html = setBlock(html, name, content); writeFileSync(file, html); };
    const previews = {};
    for (const [name, p] of Object.entries(PAGES)) {
      const page = await browser.newPage({ baseURL: `http://127.0.0.1:${server.address().port}`, viewport: { width: 1440, height: 900 }, deviceScaleFactor: DENSITY, reducedMotion: 'reduce' });
      const tree = await readTree(page, name), size = await drawAlone(page);
      await page.setViewportSize(size);
      const shoot = async (name, limit, clip) => {
        const data = await webp(browser, await page.screenshot({ scale: 'device', ...(clip ? { clip } : {}) }));
        if (data.length > limit) throw new Error(`${name} would weigh ${data.length} bytes, more than ${limit}`);
        return data;
      };
      const picture = await shoot(p.image, LIMITS.tree), small = await shoot(p.preview, LIMITS.preview, { x: 0, y: 0, ...PREVIEW });
      writeFileSync(join(ROOT, p.dir, p.image), picture);
      writeFileSync(join(ROOT, 'slakttrad', p.preview), small);
      const src = `${p.image}?h=${hash(picture).slice(0, 8)}`;
      edit(join(ROOT, p.dir, 'index.html'), { ...blocks(tree), tree: `
<figure class="tree" data-example="${tree.fingerprint}">
<div class="frame" role="region" aria-label="Trädet som bild, går att rulla i sidled" tabindex="0"><img src="${src}" width="${size.width}" height="${size.height}" alt="${esc(p.alt(tree.count))}"></div>
<figcaption><a href="${src}">Öppna bilden i full storlek</a></figcaption>
</figure>
` });
      previews.regents = regentList(tree.regents);
      previews['preview-' + name] = `<img src="${p.preview}?h=${hash(small).slice(0, 8)}" width="${PREVIEW.width}" height="${PREVIEW.height}" alt="${esc(p.previewAlt)}" data-example="${tree.fingerprint}">`;
      console.log(`${p.dir}: ${tree.count} people, ${size.width} × ${size.height} at ${DENSITY}x, ${Math.round(picture.length / 1000)} kB, preview ${Math.round(small.length / 1000)} kB`);
      await page.close();
    }
    edit(join(ROOT, 'slakttrad/index.html'), previews);
  } finally { await browser.close(); server.close(); }
}
if (process.argv[1] === fileURLToPath(import.meta.url)) await main();
