import { readdirSync, readFileSync, statSync } from 'node:fs';
import { describe, it, expect } from 'vitest';

/* The pictures on the pages under /slakttrad/ (npm run pages). What the pages say is tested in e2e/pages.e2e.mjs. */
const pictures = (dir) => readdirSync(dir).filter((f) => /\.(png|jpe?g|webp)$/.test(f)).map((f) => dir + f);

describe('the pictures on the tree pages', () => {
  it('are light: a tree at most 300 kB, a preview at most 100 kB', () => {
    const trees = ['bernadotte', 'vasa'].flatMap((d) => pictures(`slakttrad/${d}/`)), previews = pictures('slakttrad/');
    expect([trees.length, previews.length]).toEqual([2, 2]);
    for (const f of trees) expect(statSync(f).size, f).toBeLessThanOrEqual(300_000);
    for (const f of previews) expect(statSync(f).size, f).toBeLessThanOrEqual(100_000);
  });
  it('are the ones the pages show, and no old ones are left behind', () => {
    for (const dir of ['slakttrad/', 'slakttrad/bernadotte/', 'slakttrad/vasa/']) {
      const shown = new Set([...readFileSync(dir + 'index.html', 'utf8').matchAll(/<img src="([^"?]+)/g)].map((m) => dir + m[1]));
      expect([...shown].sort()).toEqual(pictures(dir).sort());
    }
  });
});
