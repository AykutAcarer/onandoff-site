// "showGooglePlay" in site.config.json: false hides every Google Play badge and link outside the legal
// and support texts; true (as committed since Android 1.1) gives the site as it was on main before the
// flag (commit REFERENCE), byte for byte but for the texts of the 1.1 release (RELEASE_1_1). That check builds with the repo's
// identity.json into a temporary folder (read and compared, never printed) and is skipped where
// identity.json, git or the reference commit is missing.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, posix, sep } from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

import { loadConfig, main, renderSite } from '../build.mjs';
import { chromePath, measureBadgeRow } from './badge-measure.mjs';
import { SNAPSHOT_PAGES, pageIds, pageText } from './content-snapshot.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const EXAMPLE = JSON.parse(readFileSync(join(ROOT, 'identity.example.json'), 'utf8'));
const snapshot = JSON.parse(readFileSync(join(ROOT, 'test', 'content.snapshot.json'), 'utf8'));
// main before the flag: its docs/ is the output the flag set to true must reproduce.
const REFERENCE = '2a6c312620ace23410100a4b78814422d34871b9';

const CONFIG = loadConfig().config;
const PLAY_ON = { ...CONFIG, showGooglePlay: true };
const PLAY_OFF = { ...CONFIG, showGooglePlay: false };
const text = (bytes) => (typeof bytes === 'string' ? bytes : bytes.toString('utf8'));
// The snapshots were taken with the example identity.
const hidden = renderSite(EXAMPLE, { config: PLAY_OFF });
const shown = renderSite(EXAMPLE, { config: PLAY_ON });
const htmlPaths = [...hidden.keys()].filter((path) => path.endsWith('.html')).sort();
const HOMES = ['index.html', 'tr/index.html'];
// The 1.1 release on the landing pages: [before, after, times]. Everything else is as in REFERENCE.
const RELEASE_1_1 = {
  'index.html': [
    ['<title>On &amp; Off</title>', '<title>On &amp; Off: Shift Work Calendar</title>', 1],
    ['<meta property="og:title" content="On &amp; Off">', '<meta property="og:title" content="On &amp; Off: Shift Work Calendar">', 1],
  ],
  'tr/index.html': [
    ['<title>On &amp; Off</title>', '<title>On &amp; Off: Vardiya Takvimi</title>', 1],
    ['<meta property="og:title" content="On &amp; Off">', '<meta property="og:title" content="On &amp; Off: Vardiya Takvimi">', 1],
    ['details?id=com.aykutacarer.onandoff"', 'details?id=com.aykutacarer.onandoff&amp;hl=tr"', 1],
    ['alt="Google Play&#39;den indirin"', 'alt="İndirin Google Play"', 1],
  ],
};
// The pages whose own text may name and link Google Play: their main content is left out below.
const TEXT_PAGES = [...SNAPSHOT_PAGES];
const PLAY_LINK = /<a class="play-badge" [^>]*><img [^>]+><\/a>/;

const mainOf = (page) => page.slice(page.indexOf('<main id="main">'), page.indexOf('</main>') + '</main>'.length);
const outsideText = (path, page) => (TEXT_PAGES.includes(path) ? page.replace(mainOf(page), '') : page);
const storeRow = (page) => page.match(/<div class="store-badges">([\s\S]*?)<\/div>/)?.[1];

describe('showGooglePlay', () => {
  it('is true as committed, with the Google Play link in the config', () => {
    assert.equal(CONFIG.showGooglePlay, true);
    assert.equal(CONFIG.playStoreUrl, 'https://play.google.com/store/apps/details?id=com.aykutacarer.onandoff');
  });

  it('false: no element links to play.google.com outside the legal, support and Impressum texts', () => {
    assert.deepEqual(TEXT_PAGES.sort(), [
      'impressum/index.html',
      'privacy/index.html',
      'support/index.html',
      'terms/index.html',
      'tr/privacy/index.html',
      'tr/support/index.html',
      'tr/terms/index.html',
    ]);
    for (const path of htmlPaths) {
      // Head (meta, structured data), header, landing content and footer: not even the address.
      assert.ok(!/play\.google\.com/i.test(outsideText(path, text(hidden.get(path)))), path);
    }
  });

  it('false: no page references a Google Play badge image or has a Google Play badge', () => {
    for (const path of htmlPaths) {
      const page = text(hidden.get(path));
      assert.ok(!page.includes('google-play-'), path);
      assert.ok(!page.includes('play-badge'), path);
    }
  });

  it('false: the App Store badge on both landing pages, alone in its row', () => {
    for (const path of HOMES) {
      const row = storeRow(text(hidden.get(path)));
      assert.match(row, /^<a class="app-store-badge" style="padding:12px;margin-left:-12px" href="https:\/\/apps\.apple\.com\/app\/id6829474719"><img src="[^"]+" width="\d+" height="48" style="height:48px" alt="[^"]+"><\/a>$/, path);
      const src = row.match(/src="([^"]+)"/)[1];
      const lang = path.startsWith('tr/') ? 'tr' : 'en';
      assert.equal(posix.normalize(posix.join(posix.dirname(path), src)), `img/badges/app-store-${lang}.svg`);
    }
  });

  it('true: the Google Play badge after the App Store badge on both landing pages', () => {
    for (const path of HOMES) {
      const row = storeRow(text(shown.get(path)));
      assert.ok(row.startsWith('<a class="app-store-badge" '), path);
      assert.match(row, new RegExp(`${PLAY_LINK.source}$`), path);
    }
  });

  it('only the Google Play badge differs: every other file, every id and every text stays', () => {
    assert.deepEqual([...hidden.keys()], [...shown.keys()]);
    for (const [path, content] of shown) {
      const expected = HOMES.includes(path) ? text(content).replace(PLAY_LINK, '') : content;
      if (Buffer.isBuffer(content)) assert.ok(hidden.get(path).equals(expected), path);
      else assert.equal(text(hidden.get(path)), expected, path);
    }
    for (const path of htmlPaths) {
      assert.deepEqual(pageIds(text(hidden.get(path))), pageIds(text(shown.get(path))), path);
    }
    for (const path of SNAPSHOT_PAGES) assert.equal(pageText(text(hidden.get(path))), snapshot.pages[path], path);
  });

  it('true: the build equals the output of main before the flag, byte for byte but for the 1.1 texts', (t) => {
    const identityPath = join(ROOT, 'identity.json');
    if (!existsSync(identityPath)) return t.skip('identity.json not found');
    let paths;
    try {
      execFileSync('git', ['cat-file', '-e', `${REFERENCE}^{commit}`], { cwd: ROOT, stdio: 'ignore' });
      paths = execFileSync('git', ['ls-tree', '-r', '-z', '--name-only', REFERENCE, '--', 'docs'], { cwd: ROOT })
        .toString('utf8')
        .split('\0')
        .filter(Boolean);
    } catch {
      return t.skip(`git or commit ${REFERENCE.slice(0, 7)} not available`);
    }
    // Every file of the reference in one git process: "<sha> blob <size>\n<bytes>\n" each.
    const batch = execFileSync('git', ['cat-file', '--batch'], {
      cwd: ROOT,
      input: paths.map((path) => `${REFERENCE}:${path}\n`).join(''),
      maxBuffer: 256 * 1024 * 1024,
    });
    const reference = new Map();
    let offset = 0;
    for (const path of paths) {
      const end = batch.indexOf(0x0a, offset);
      const size = Number(batch.toString('latin1', offset, end).split(' ')[2]);
      reference.set(path.slice('docs/'.length), batch.subarray(end + 1, end + 1 + size));
      offset = end + 1 + size + 1;
    }
    // qts-design 1.6.1 (footer separation) changes only qts.css: the reference's 1.6.0 file is
    // replaced by the adopted one; every other file must still match byte for byte.
    assert.match(reference.get('qts.css').toString('utf8'), /^\/\*! qts-design 1\.6\.0 /);
    reference.set('qts.css', readFileSync(join(ROOT, 'src', 'design', 'qts.css')));
    // The custom domain quiettapstudio.com moves every absolute URL; nothing else may change.
    for (const [path, bytes] of reference) {
      if (!path.endsWith('.html')) continue;
      const source = bytes.toString('utf8');
      assert.ok(source.includes('https://aykutacarer.github.io/') || path === '404.html', path);
      reference.set(path, Buffer.from(source.replaceAll('https://aykutacarer.github.io/', 'https://quiettapstudio.com/')));
    }
    // Every page but the 404 page has gained its address: og:url before og:image, and the canonical
    // link after twitter:image.
    for (const [path, bytes] of reference) {
      if (!path.endsWith('.html') || path === '404.html') continue;
      const url = `https://quiettapstudio.com/onandoff-site/${path.replace(/index\.html$/, '')}`;
      const source = bytes.toString('utf8');
      const added = source
        .replace('<meta property="og:image" ', `<meta property="og:url" content="${url}">\n$&`)
        .replace(/<meta name="twitter:image" [^>]*>\n/, `$&<link rel="canonical" href="${url}">\n`);
      assert.equal(added.split(url + '">').length - 1, 2, path);
      reference.set(path, Buffer.from(added));
    }
    for (const [path, changes] of Object.entries(RELEASE_1_1)) {
      let source = reference.get(path).toString('utf8');
      for (const [before, after, times] of changes) {
        assert.equal(source.split(before).length - 1, times, `${path}: ${before}`);
        source = source.replaceAll(before, after);
      }
      reference.set(path, Buffer.from(source));
    }

    const root = mkdtempSync(join(tmpdir(), 'onandoff-play-flag-'));
    try {
      writeFileSync(join(root, 'identity.json'), readFileSync(identityPath));
      const configPath = join(root, 'site.config.json');
      // The reference was built with the 2026 copyright line.
      writeFileSync(configPath, JSON.stringify({ ...PLAY_ON, copyrightYear: '2026' }));
      assert.equal(main([], { root, configPath, log: () => {}, error: () => {} }), 0);
      const out = join(root, 'docs');
      const built = readdirSync(out, { recursive: true, encoding: 'utf8' })
        .filter((name) => statSync(join(out, name)).isFile())
        .map((name) => name.split(sep).join('/'))
        .sort();
      assert.deepEqual(built, [...reference.keys()].sort());
      // Compared as bytes; a mismatch names the file only, never its content.
      const differ = built.filter((path) => !readFileSync(join(out, path)).equals(reference.get(path)));
      assert.deepEqual(differ, []);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('false, in Chrome: one badge, its visible edge on the text edge, no empty gap (2x)', { timeout: 120000 }, (t) => {
    if (chromePath() === null) return t.skip('Chrome not found (set CHROME_PATH to measure)');
    for (const path of HOMES) {
      const row = `<div class="store-badges">${storeRow(text(hidden.get(path)))}</div>`
        .replaceAll('src="./', 'src="')
        .replaceAll('src="../', 'src="');
      const badges = measureBadgeRow(row, hidden, 2);
      assert.equal(badges.length, 1, path);
      // The harness pads the row by 40 px: the clear space's negative margin puts the badge there.
      assert.ok(Math.abs(badges[0].left - 80) <= 1, `${path}: left ${badges[0].left}`);
      assert.ok(Math.abs(badges[0].height - 96) <= 2, `${path}: height ${badges[0].height}`);
    }
  });
});
