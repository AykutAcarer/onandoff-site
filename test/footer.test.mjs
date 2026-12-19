// qts-design 1.6.1 (footer separation), measured in headless Chrome with the studio's
// test/footer-measure.mjs (copied unchanged): on every page (landing, privacy, terms, support in
// English and Turkish, the Impressum and the 404 page), at 375, 768 and 1280 px, light and dark, the
// footer's background differs from what is painted just above it (1.15:1 or more), the gap from the
// last content to the footer's first content is at least 96 px (64 px on phones), and its text,
// icons and focus ring keep AA on its background.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { before, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

import { renderSite } from '../build.mjs';
import { chromePath } from './badge-measure.mjs';
import { openChrome, serveSite } from './chrome-cdp.mjs';
import { footerProblems, measureFooters } from './footer-measure.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const STUDIO = join(ROOT, '..', 'aykutacarer.github.io');
const EXAMPLE = JSON.parse(readFileSync(join(ROOT, 'identity.example.json'), 'utf8'));
const WIDTHS = [375, 768, 1280];
const PATHS = [
  '', 'tr/', 'privacy/', 'tr/privacy/', 'terms/', 'tr/terms/', 'support/', 'tr/support/', 'impressum/',
  'no-such-page/',
];

describe('footer separation (qts 1.6.1)', () => {
  const chrome = chromePath();
  const skip = chrome === null && 'Chrome not found (set CHROME_PATH to measure)';
  let rows = [];

  before(async () => {
    if (skip) return;
    const server = await serveSite(renderSite(EXAMPLE));
    const { page, close } = await openChrome(chrome);
    try {
      rows = await measureFooters(page, PATHS.map((path) => server.url(path)), WIDTHS);
    } finally {
      await close();
      await server.close();
    }
  });

  it('serves qts-design 1.6.1 or later', () => {
    const css = readFileSync(join(ROOT, 'src', 'design', 'qts.css'), 'utf8');
    const [, major, minor, patch] = css.match(/^\/\*! qts-design (\d+)\.(\d+)\.(\d+)/).map(Number);
    assert.ok(major > 1 || (major === 1 && (minor > 6 || (minor === 6 && patch >= 1))), `${major}.${minor}.${patch}`);
  });

  it('uses the studio\'s measuring file unchanged', (t) => {
    const theirs = join(STUDIO, 'test', 'footer-measure.mjs');
    let studio;
    try {
      studio = readFileSync(theirs);
    } catch {
      return t.skip('../aykutacarer.github.io is not here');
    }
    assert.ok(studio.equals(readFileSync(join(ROOT, 'test', 'footer-measure.mjs'))));
  });

  it('measures every page at every width in both schemes', { skip }, () => {
    assert.equal(rows.length, PATHS.length * WIDTHS.length * 2);
    assert.ok(rows.every((row) => !row.error), JSON.stringify(rows.filter((row) => row.error)));
  });

  it('never gives the footer the background of what is above it, keeps the gap, and keeps AA', { skip }, () => {
    assert.deepEqual(footerProblems(rows), []);
  });

  it('draws the footer on its own surface: #101A29 in light mode, #02050A in dark mode', { skip }, () => {
    const hex = (rgb) => `#${rgb.slice(0, 3).map((value) => value.toString(16).padStart(2, '0')).join('').toUpperCase()}`;
    for (const row of rows) {
      assert.equal(hex(row.footer), row.scheme === 'light' ? '#101A29' : '#02050A', `${row.url} ${row.width} ${row.scheme}`);
    }
  });
});
