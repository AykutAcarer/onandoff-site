// qts-design 1.6.0 (the header's language menu), the studio's screenshots, the landscape share images
// and LF line endings. Chrome-based checks run where Chrome is installed (CHROME_PATH or the usual
// places) and are skipped otherwise; studio comparisons run where ../aykutacarer.github.io is next to
// this repository, which is read and never written.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { after, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

import { SHARE_IMAGE, SITE_URL, readImages, renderSite } from '../build.mjs';
import { pngSize } from '../scripts/render-og.mjs';
import { chromePath, decodePng } from './badge-measure.mjs';
import { openChrome, serveSite } from './chrome-cdp.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const STUDIO = join(ROOT, '..', 'aykutacarer.github.io');
const EXPORT = join(STUDIO, 'design', 'export');
const EXAMPLE = JSON.parse(readFileSync(join(ROOT, 'identity.example.json'), 'utf8'));

const site = renderSite(EXAMPLE);
const text = (bytes) => (typeof bytes === 'string' ? bytes : bytes.toString('utf8'));
const htmlPages = [...site.keys()].filter((path) => path.endsWith('.html')).sort();
const PAGES = htmlPages.filter((path) => path !== '404.html');
const FALLBACK = ['impressum/index.html', '404.html'];
// The interface language of a page: the Impressum (German and English) and the 404 page are English.
const uiLangOf = (path) => (path.startsWith('tr/') ? 'tr' : 'en');
const headerOf = (page) => page.slice(page.indexOf('<header'), page.indexOf('</header>') + '</header>'.length);
const decode = (value) =>
  value.replaceAll('&lt;', '<').replaceAll('&gt;', '>').replaceAll('&quot;', '"').replaceAll('&#39;', "'").replaceAll('&amp;', '&');

/* ---------- Line endings ---------- */

describe('line endings', () => {
  it('.gitattributes makes every text file LF, keeps images and fonts binary and the studio-compared files untouched', () => {
    const rules = readFileSync(join(ROOT, '.gitattributes'), 'utf8').split('\n').map((line) => line.trim());
    assert.equal(rules[0], '* text=auto eol=lf');
    for (const ext of ['png', 'jpg', 'jpeg', 'gif', 'webp', 'ico', 'woff', 'woff2', 'ttf', 'otf', 'pdf', 'zip']) {
      assert.ok(rules.includes(`*.${ext} binary`), ext);
    }
    for (const path of ['src/design/qts.css', 'src/design/social/*.svg', 'src/img/badges/app-store-*.svg', 'docs/img/badges/app-store-*.svg']) {
      assert.ok(rules.includes(`${path} -text`), path);
    }
    assert.doesNotMatch(readFileSync(join(ROOT, '.gitattributes'), 'latin1'), /\r/);
  });

  it('no tracked text file has CRLF in the index or the working tree (when git is here)', (t) => {
    const result = spawnSync('git', ['ls-files', '--eol'], { cwd: ROOT, encoding: 'utf8' });
    if (result.status !== 0) return t.skip('git not available');
    const crlf = result.stdout.split('\n').filter((line) => /\b[iw]\/(crlf|mixed)\b/.test(line));
    assert.deepEqual(crlf, []);
  });
});

/* ---------- qts-design 1.6.0 and the studio's screenshots ---------- */

describe('qts-design 1.6.0 from the studio', () => {
  it('qts.css is 1.6.0 or later and has no .lang-switch; the site adds no language styles of its own', () => {
    const css = text(site.get('qts.css'));
    const [, major, minor] = css.match(/^\/\*! qts-design (\d+)\.(\d+)\.\d+/).map(Number);
    assert.ok(major > 1 || (major === 1 && minor >= 6));
    assert.doesNotMatch(css.replace(/\/\*[\s\S]*?\*\//g, ''), /lang-switch/);
    assert.doesNotMatch(text(site.get('styles.css')), /lang-(switch|picker|button|menu)|popover/);
  });

  it("qts.css, the partials, the mark, the glyphs and Figtree are the studio's 1.6.0 export, byte for byte", (t) => {
    if (!existsSync(EXPORT)) return t.skip('../aykutacarer.github.io is not here');
    const exported = readFileSync(join(EXPORT, 'qts.css'));
    assert.match(exported.toString('utf8'), /^\/\*! qts-design 1\.6\.\d+ /);
    const pairs = [
      ['qts.css', 'src/design/qts.css'],
      ['partials/header.html', 'src/design/partials/header.html'],
      ['partials/footer.html', 'src/design/partials/footer.html'],
      ['partials/app-nav.html', 'src/design/partials/app-nav.html'],
      ['img/brand/qts-mark.svg', 'src/img/brand/qts-mark.svg'],
      ...['instagram.svg', 'tiktok.svg', 'x.svg', 'facebook.svg', 'README.md'].map((name) => [`img/social/${name}`, `src/design/social/${name}`]),
      ...['Figtree_400Regular.ttf', 'Figtree_600SemiBold.ttf', 'Figtree_700Bold.ttf', 'OFL.txt'].map((name) => [`fonts/figtree/${name}`, `src/fonts/figtree/${name}`]),
    ];
    for (const [theirs, mine] of pairs) assert.ok(readFileSync(join(EXPORT, theirs)).equals(readFileSync(join(ROOT, mine))), mine);
    assert.ok(text(site.get('qts.css')) === exported.toString('utf8'));
    assert.match(readFileSync(join(EXPORT, 'partials', 'header.html'), 'utf8'), /\{\{languageMenu\}\}/);
  });

  it("every screenshot in src/img/onandoff/{en,tr}/ is the studio's file, byte for byte, and no file is missing on either side", (t) => {
    const theirs = join(STUDIO, 'src', 'img', 'onandoff');
    if (!existsSync(theirs)) return t.skip('../aykutacarer.github.io is not here');
    for (const lang of ['en', 'tr']) {
      const mine = readdirSync(join(ROOT, 'src', 'img', 'onandoff', lang)).filter((name) => name.endsWith('.png')).sort();
      const studio = readdirSync(join(theirs, lang)).filter((name) => name.endsWith('.png')).sort();
      assert.deepEqual(mine, studio, lang);
      for (const name of mine) {
        assert.ok(readFileSync(join(theirs, lang, name)).equals(readFileSync(join(ROOT, 'src', 'img', 'onandoff', lang, name))), `${lang}/${name}`);
      }
    }
  });

  it('02-hours.png has no grey band at the top: its first rows are the sheet colour', () => {
    // The old files' top 11 rows were the iOS sheet backdrop (mean brightness 194); the sheet is 244.
    for (const lang of ['en', 'tr']) {
      const bytes = site.get(`img/onandoff/${lang}/02-hours.png`);
      assert.deepEqual(pngSize(bytes), { width: 540, height: 1102 }, lang);
      const png = decodePng(bytes);
      for (let y = 0; y < 16; y++) {
        let sum = 0;
        for (let x = 0; x < png.width; x++) sum += png.pixel(x, y).slice(0, 3).reduce((a, b) => a + b) / 3;
        assert.ok(sum / png.width > 235, `${lang} row ${y}: ${(sum / png.width).toFixed(0)}`);
      }
    }
  });
});

/* ---------- The language menu in the markup ---------- */

const LANGUAGE_BUTTON = { en: 'EN – Language: English', tr: 'TR – Dil: Türkçe' };
const CHOOSE_LANGUAGE = { en: 'Choose language', tr: 'Dil seçin' };
const NATIVE = { en: 'English', tr: 'Türkçe' };

describe('the language menu on every page', () => {
  for (const path of htmlPages) {
    it(`${path}: one button opening the one popover; code, name, two links, one current; no script`, () => {
      const source = text(site.get(path));
      const header = headerOf(source);
      const lang = uiLangOf(path);
      // The last item of the logo row.
      assert.match(header, /<div class="frame header-row">\n<a class="site-name"[^>]*>[\s\S]*?<\/a>\n<div class="lang-picker">[\s\S]*<\/div>\n<\/div>\n<\/header>$/);
      // No inline language links any more.
      assert.doesNotMatch(header, /lang-switch|sr-only|>EN<\/a>|>TR<\/a>/);
      const buttons = source.match(/<button\b[^>]*>[\s\S]*?<\/button>/g);
      assert.equal(buttons?.length, 1);
      const [button] = buttons;
      assert.ok(button.startsWith(`<button class="lang-button" type="button" popovertarget="lang-menu" aria-label="${LANGUAGE_BUTTON[lang]}">`), button.slice(0, 120));
      // The visible code, and the accessible name starting with it (label in name, WCAG 2.5.3).
      assert.equal(button.replace(/<[^>]+>/g, ''), lang.toUpperCase());
      assert.ok(LANGUAGE_BUTTON[lang].startsWith(`${lang.toUpperCase()} – `));
      assert.match(button, /<svg class="lang-globe"[^>]* aria-hidden="true" focusable="false">/);
      assert.match(button, /<svg class="lang-chevron"[^>]* aria-hidden="true" focusable="false">/);
      // popovertarget points at an existing [popover], once.
      assert.equal(source.match(/ id="lang-menu"/g)?.length, 1);
      assert.equal(source.match(/\spopover[\s>]/g)?.length, 1);
      const menu = header.match(/<div class="lang-menu" id="lang-menu" popover>\n<nav aria-label="([^"]+)">\n<ul role="list">\n([\s\S]*?)\n<\/ul>\n<\/nav>\n<\/div>/);
      assert.ok(menu);
      assert.equal(menu[1], CHOOSE_LANGUAGE[lang]);
      const links = [...menu[2].matchAll(/<li><a href="([^"]*)" lang="([a-z]+)" hreflang="([a-z]+)"( aria-current="(page|true)")?>(<svg class="lang-check"[^>]*aria-hidden="true"[^>]*>[\s\S]*?<\/svg>)?([^<]+)<\/a><\/li>/g)];
      assert.equal(links.length, 2);
      assert.equal(menu[2].split('<li>').length - 1, 2);
      assert.deepEqual(links.map(([, , code]) => code), ['en', 'tr']);
      assert.deepEqual(links.map(([, , , hreflang]) => hreflang), ['en', 'tr']);
      assert.deepEqual(links.map(([, , code, , , , , name]) => [code, name]), ['en', 'tr'].map((code) => [code, NATIVE[code]]));
      // One current language, with the check mark: "page", or "true" where the links lead to the homes.
      const current = links.filter(([, , , , mark]) => mark);
      assert.equal(current.length, 1);
      assert.equal(current[0][2], lang);
      assert.equal(current[0][5], FALLBACK.includes(path) ? 'true' : 'page');
      assert.ok(current[0][6]);
      assert.equal(links.filter(([, , , , , , check]) => check).length, 1);
      assert.equal(header.match(/aria-current=/g).length, 1);
      // Targets: the same page in each language; the Impressum and the 404 page lead to the homes.
      const root = path === '404.html' ? '/onandoff-site/' : '../'.repeat(path.split('/').length - 1) || './';
      const route = FALLBACK.includes(path) ? '' : path.replace(/^tr\//, '').replace(/index\.html$/, '');
      assert.deepEqual(links.map(([, href]) => href), [`${root}${route}`, `${root}tr/${route}`]);
      // Not in the footer; no script anywhere.
      assert.doesNotMatch(source.slice(source.indexOf('<footer')), /lang-picker|lang-menu|hreflang/);
      assert.doesNotMatch(source, /<script\b/i);
    });
  }
});

/* ---------- Share images and tags ---------- */

describe('share images', () => {
  for (const lang of ['en', 'tr']) {
    it(`${lang}: src/img/og/onandoff-${lang}.png is a PNG of exactly 1200 × 630, under 400 KB, and served`, () => {
      const file = join(ROOT, 'src', 'img', 'og', `onandoff-${lang}.png`);
      assert.ok(existsSync(file));
      const bytes = readFileSync(file);
      assert.deepEqual(pngSize(bytes), { width: 1200, height: 630 });
      assert.ok(statSync(file).size < 400 * 1024, `${statSync(file).size} bytes`);
      assert.ok(readImages().get(`img/og/onandoff-${lang}.png`).equals(bytes));
      assert.ok(site.get(`img/og/onandoff-${lang}.png`).equals(bytes));
    });
  }

  for (const path of PAGES) {
    it(`${path}: Open Graph and Twitter tags with the share image of its language, by absolute URL under SITE_URL`, () => {
      const source = text(site.get(path));
      const lang = uiLangOf(path);
      const meta = Object.fromEntries(
        [...source.matchAll(/<meta (?:property|name)="((?:og|twitter):[\w:]+)" content="([^"]*)">/g)].map(([, key, value]) => [key, decode(value)]),
      );
      const image = `${SITE_URL}img/og/onandoff-${lang}.png`;
      assert.equal(image, `https://aykutacarer.github.io/onandoff-site/img/og/onandoff-${lang}.png`);
      assert.equal(meta['og:image'], image);
      assert.equal(meta['twitter:image'], image);
      assert.ok(meta['og:image'].startsWith(SITE_URL) && SITE_URL.startsWith('https://'));
      assert.equal(meta['og:image:width'], '1200');
      assert.equal(meta['og:image:height'], '630');
      assert.equal(meta['og:image:type'], 'image/png');
      assert.equal(meta['og:image:alt'], SHARE_IMAGE.alt[lang]);
      assert.equal(meta['twitter:card'], 'summary_large_image');
      assert.equal(meta['og:type'], 'website');
      assert.equal(meta['og:locale'], lang === 'tr' ? 'tr_TR' : 'en_US');
      assert.equal(meta['og:title'], decode(source.match(/<title>([^<]*)<\/title>/)[1]));
      assert.equal(meta['og:description'], decode(source.match(/<meta name="description" content="([^"]*)">/)[1]));
      // The image is part of the site.
      assert.ok(site.has(image.slice(SITE_URL.length)));
      // The other meta tags stay.
      for (const tag of ['<meta charset="utf-8">', '<meta name="viewport"', '<meta name="description"', '<meta name="color-scheme" content="light dark">', '<meta name="theme-color" media="(prefers-color-scheme: light)"']) {
        assert.ok(source.includes(tag), tag);
      }
    });
  }

  it('the alternative texts are the agreed ones', () => {
    assert.equal(SHARE_IMAGE.alt.en, 'On & Off: Your shifts, with the hours. Shift work calendar for iPhone and Android.');
    assert.equal(SHARE_IMAGE.alt.tr, 'On & Off: Vardiyan, saatleriyle. iPhone ve Android için vardiya ve nöbet takvimi.');
  });

  it('the 404 page has none', () => {
    assert.doesNotMatch(text(site.get('404.html')), /og:|twitter:/);
  });

  it('design/og/og.html, their source, is not published and asks for nothing external', () => {
    const source = readFileSync(join(ROOT, 'design', 'og', 'og.html'), 'utf8');
    assert.ok([...site.keys()].every((path) => !path.startsWith('design/') && !path.endsWith('og.html')));
    if (existsSync(join(ROOT, 'docs'))) {
      assert.ok(!existsSync(join(ROOT, 'docs', 'design')));
      assert.ok(readdirSync(join(ROOT, 'docs'), { recursive: true }).every((name) => !String(name).endsWith('og.html')));
    }
    for (const [, url] of source.matchAll(/(?:src|href)="([^"]+)"|url\("([^"]+)"\)/g)) {
      if (url) assert.match(url, /^\.\.\/\.\.\/src\//, url);
    }
    assert.doesNotMatch(source, /https?:\/\//);
    for (const copy of ['Your shifts, with the hours.', 'Vardiyan, saatleriyle.', 'Shift work calendar for iPhone and Android', 'iPhone ve Android için vardiya ve nöbet takvimi', 'Quiet Tap Studio']) {
      assert.ok(source.includes(copy), copy);
    }
    // No store badges, prices or platform logos.
    assert.doesNotMatch(source, /badge|free|ücretsiz|€|\$\d|apple-logo|google-logo/i);
  });

  it('scripts/render-og.mjs needs nothing but Node and the Chrome the tests use', () => {
    const source = readFileSync(join(ROOT, 'scripts', 'render-og.mjs'), 'utf8');
    for (const [, from] of source.matchAll(/^import [^;]+ from '([^']+)';/gm)) {
      assert.ok(from.startsWith('node:') || from === '../test/badge-measure.mjs', from);
    }
    for (const flag of ['--headless', '--hide-scrollbars', '--force-device-scale-factor=1', '--window-size=', '--virtual-time-budget=', '--screenshot=']) {
      assert.ok(source.includes(flag), flag);
    }
    const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));
    assert.equal(pkg.dependencies, undefined);
    assert.equal(pkg.devDependencies, undefined);
  });
});

/* ---------- In Chrome: the header row and the menu, the showcase on phones ---------- */

describe('in Chrome (DevTools Protocol)', () => {
  const chrome = chromePath();
  let session = null;
  let server = null;
  const start = async () => {
    server ??= await serveSite(site);
    session ??= await openChrome(chrome);
    return session.page;
  };
  after(async () => {
    if (session) await session.close();
    if (server) await server.close();
  });

  const measureHeader = `(() => {
    const box = (el) => { const b = el.getBoundingClientRect(); return { left: b.left, right: b.right, top: b.top, bottom: b.bottom }; };
    const row = document.querySelector('.header-row'), name = document.querySelector('.site-name'), mark = document.querySelector('.site-mark'), button = document.querySelector('.lang-button');
    return { row: box(row), name: box(name), mark: box(mark), button: box(button), gutter: parseFloat(getComputedStyle(row).paddingRight),
      nameClipped: name.scrollWidth > name.clientWidth + 0.5, styled: getComputedStyle(button).borderRadius !== '0px',
      overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth, client: document.documentElement.clientWidth };
  })()`;
  const centre = (b) => (b.top + b.bottom) / 2;
  const headerProblems = (m, where) => {
    const problems = [];
    if (!m.styled) problems.push(`${where}: qts.css not applied`);
    if (Math.abs(m.button.right - (m.row.right - m.gutter)) > 1) problems.push(`${where}: button right ${m.button.right}, gutter edge ${m.row.right - m.gutter}`);
    if (Math.abs(centre(m.button) - centre(m.mark)) > 2) problems.push(`${where}: button centre ${centre(m.button)}, logo centre ${centre(m.mark)}`);
    if (Math.abs(centre(m.button) - centre(m.name)) > 2) problems.push(`${where}: button centre ${centre(m.button)}, name centre ${centre(m.name)}`);
    if (!(m.button.top < m.name.bottom && m.name.top < m.button.bottom)) problems.push(`${where}: not on the logo's row`);
    if (m.name.right > m.button.left) problems.push(`${where}: name runs under the button`);
    if (m.nameClipped) problems.push(`${where}: name clipped`);
    if (m.button.bottom - m.button.top < 44 || m.button.right - m.button.left < 44) problems.push(`${where}: target under 44 px`);
    if (m.overflow > 0) problems.push(`${where}: ${m.overflow} px horizontal overflow`);
    return problems;
  };

  it('the language button sits on the logo row at the right gutter; a click opens the menu inside the viewport, Esc closes it', { timeout: 300000 }, async (t) => {
    if (chrome === null) return t.skip('Chrome not found (set CHROME_PATH to measure)');
    const page = await start();
    const problems = [];
    for (const path of ['', 'tr/', 'privacy/', 'tr/terms/', 'support/', 'tr/support/', 'impressum/', 'missing-page/']) {
      for (const width of [320, 375, 768, 1280]) {
        const where = `/onandoff-site/${path} @${width}`;
        await page.viewport(width, 800, { touch: width < 768 });
        await page.open(server.url(path));
        const m = await page.evaluate(measureHeader);
        problems.push(...headerProblems(m, where));
        await page.click((m.button.left + m.button.right) / 2, centre(m.button));
        await page.sleep(200);
        const menu = await page.evaluate(`(() => { const el = document.getElementById('lang-menu'); const b = el.getBoundingClientRect();
          return { open: el.matches(':popover-open'), left: b.left, right: b.right, top: b.top, bottom: b.bottom }; })()`);
        if (!menu.open) problems.push(`${where}: the menu did not open`);
        if (menu.left < 0 || menu.right > m.client || menu.top < 0 || menu.bottom > 800) problems.push(`${where}: the menu is outside the viewport`);
        if (Math.abs(menu.right - m.button.right) > 1) problems.push(`${where}: menu right ${menu.right}, button right ${m.button.right}`);
        await page.key('Escape');
        await page.sleep(100);
        if (await page.evaluate(`document.getElementById('lang-menu').matches(':popover-open')`)) problems.push(`${where}: Esc did not close the menu`);
      }
    }
    assert.deepEqual(problems, []);
  });

  it('the header row holds at every width from 320 to 1440 px (every 40 px, both homes)', { timeout: 300000 }, async (t) => {
    if (chrome === null) return t.skip('Chrome not found (set CHROME_PATH to measure)');
    const page = await start();
    const problems = [];
    for (const path of ['', 'tr/']) {
      for (let width = 320; width <= 1440; width += 40) {
        await page.viewport(width, 800, { touch: width < 768 });
        await page.open(server.url(path));
        problems.push(...headerProblems(await page.evaluate(measureHeader), `/onandoff-site/${path} @${width}`));
      }
    }
    assert.deepEqual(problems, []);
  });

  it('the showcase on phones (no hover), light and dark: one shadow and one radius on all three screens, none clipped', { timeout: 300000 }, async (t) => {
    if (chrome === null) return t.skip('Chrome not found (set CHROME_PATH to measure)');
    const page = await start();
    const problems = [];
    for (const path of ['', 'tr/']) {
      for (const dark of [false, true]) {
        for (const width of [320, 360, 375, 390, 414, 430, 480, 600, 768]) {
          const where = `/onandoff-site/${path} ${dark ? 'dark' : 'light'} @${width}`;
          await page.viewport(width, 900, { touch: true, dark });
          await page.open(server.url(path));
          const m = await page.evaluate(`(async () => {
            const images = [...document.querySelectorAll('.showcase img')];
            await Promise.all(images.map((img) => { img.loading = 'eager'; return img.decode().catch(() => null); }));
            return { hover: matchMedia('(hover: hover)').matches, images: images.map((img) => {
              const style = getComputedStyle(img);
              const clippers = [];
              for (let node = img.parentElement; node && node !== document.documentElement; node = node.parentElement) {
                const s = getComputedStyle(node);
                if (s.overflow !== 'visible' || s.clipPath !== 'none' || /paint|strict|content/.test(s.contain)) clippers.push(node.tagName + '.' + node.className);
              }
              const b = img.getBoundingClientRect();
              return { shadow: style.boxShadow, radius: style.borderRadius, clippers, left: b.left, right: b.right, complete: img.complete && img.naturalWidth > 0 };
            }) };
          })()`);
          if (m.hover) problems.push(`${where}: touch emulation reports hover`);
          if (m.images.length !== 3) problems.push(`${where}: ${m.images.length} screens`);
          if (new Set(m.images.map((i) => i.shadow)).size !== 1 || m.images[0].shadow === 'none') problems.push(`${where}: shadows differ or are missing`);
          if (new Set(m.images.map((i) => i.radius)).size !== 1 || m.images[0].radius === '0px') problems.push(`${where}: radii differ or are missing`);
          for (const image of m.images) {
            if (image.clippers.length) problems.push(`${where}: clipped by ${image.clippers.join(', ')}`);
            if (image.left < 0 || image.right > width) problems.push(`${where}: outside the viewport`);
            if (!image.complete) problems.push(`${where}: an image did not load`);
          }
        }
      }
    }
    assert.deepEqual(problems, []);
  });
});
