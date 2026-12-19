// On & Off on the Quiet Tap Studio design system (qts-design): the move keeps every path, id and
// legal text of the site before it, and the pages follow the studio's header, footer, landing page,
// showcase and accessibility rules. Chrome-based checks run where Chrome is installed (CHROME_PATH or
// the usual places) and are skipped otherwise. The studio repository is read, never written, and only
// where it sits next to this one (../aykutacarer.github.io); identity values are never printed.
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, posix } from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { BREASTFEED_BUTTON, SOCIAL, STUDIO, loadConfig, loadIdentity, renderSite } from '../build.mjs';
import { chromePath, measureBadgeRow } from './badge-measure.mjs';
import { SNAPSHOT_PAGES, pageIds, pageText } from './content-snapshot.mjs';
import { measureOverflow } from './overflow-measure.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const STUDIO_ROOT = join(ROOT, '..', 'aykutacarer.github.io');
const EXAMPLE = JSON.parse(readFileSync(join(ROOT, 'identity.example.json'), 'utf8'));
const baseline = JSON.parse(readFileSync(join(ROOT, 'test', 'baseline.json'), 'utf8'));
const snapshot = JSON.parse(readFileSync(join(ROOT, 'test', 'content.snapshot.json'), 'utf8'));

// The snapshots were taken with the example identity, so the site is rendered with it here.
const site = renderSite(EXAMPLE);
// The same site with the Google Play badge switched back on ("showGooglePlay": true).
const playSite = renderSite(EXAMPLE, { config: { ...loadConfig().config, showGooglePlay: true } });
const text = (bytes) => (typeof bytes === 'string' ? bytes : bytes.toString('utf8'));
const html = (path) => text(site.get(path));
const htmlPages = [...site.keys()].filter((path) => path.endsWith('.html')).sort();
const PAGES = htmlPages.filter((path) => path !== '404.html');
const langOf = (path) => (path.startsWith('tr/') ? 'tr' : 'en');
const HOMES = ['index.html', 'tr/index.html'];
const SUB_PAGES = ['privacy', 'terms', 'support'].flatMap((kind) => [`${kind}/index.html`, `tr/${kind}/index.html`]);

const decode = (value) =>
  value.replaceAll('&lt;', '<').replaceAll('&gt;', '>').replaceAll('&quot;', '"').replaceAll('&#39;', "'").replaceAll('&amp;', '&');
const textOf = (markup) => decode(markup.replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
const footerOf = (page) => page.slice(page.indexOf('<footer'), page.indexOf('</footer>') + '</footer>'.length);
const headerOf = (page) => page.slice(page.indexOf('<header'), page.indexOf('</header>'));
const mainOf = (page) => page.slice(page.indexOf('<main id="main">'), page.indexOf('</main>'));

const TRADEMARKS =
  'Apple and the Apple logo are trademarks of Apple Inc., registered in the U.S. and other countries and regions. App Store is a service mark of Apple Inc. Google Play and the Google Play logo are trademarks of Google LLC.';

describe('the baseline of main before the move', () => {
  it('every output path is still there', () => {
    const missing = baseline.paths.filter((path) => !site.has(path));
    assert.deepEqual(missing, []);
    assert.equal(baseline.paths.length, 23);
  });

  it('every id of every page is still on that page', () => {
    const missing = [];
    for (const [path, ids] of Object.entries(baseline.ids)) {
      const found = new Set(pageIds(html(path)));
      for (const id of ids) if (!found.has(id)) missing.push(`${path}#${id}`);
    }
    assert.deepEqual(missing, []);
  });

  for (const path of SNAPSHOT_PAGES) {
    it(`${path}: the visible text is identical (sub-navigation, contents and Trademarks aside)`, () => {
      assert.equal(pageText(html(path)), snapshot.pages[path]);
    });
  }

  it('the snapshot covers privacy, terms and support in both languages and the Impressum', () => {
    assert.deepEqual(Object.keys(snapshot.pages).sort(), [...SNAPSHOT_PAGES].sort());
  });
});

describe('the Impressum', () => {
  const impressum = html('impressum/index.html');
  const german = impressum.slice(impressum.indexOf('<h1>'), impressum.indexOf('<section class="legal-notice"'));
  const english = impressum.slice(impressum.indexOf('<section class="legal-notice"'), impressum.indexOf('</section>'));

  it('ends its German part with "Marken" and the trademark lines, exactly', () => {
    const block = german.match(/<div class="trademarks-block">\n<h2 id="marken">Marken<\/h2>\n<p class="trademarks" lang="en">([^<]+)<\/p>\n<\/div>\s*$/);
    assert.ok(block);
    assert.equal(decode(block[1]), TRADEMARKS);
  });

  it('ends its English part with "Trademarks" and the same lines, exactly', () => {
    const block = english.match(/<div class="trademarks-block">\n<h3 id="trademarks">Trademarks<\/h3>\n<p class="trademarks">([^<]+)<\/p>\n<\/div>\s*$/);
    assert.ok(block);
    assert.equal(decode(block[1]), TRADEMARKS);
  });

  it('has the trademark lines twice, and no other page has them', () => {
    assert.equal(impressum.split(TRADEMARKS).length - 1, 2);
    for (const path of htmlPages.filter((page) => page !== 'impressum/index.html')) {
      assert.ok(!/are trademarks of|service mark/.test(html(path)), path);
    }
  });

  // The identity block: the address under "Angaben gemäß § 5 DDG" and the English address line.
  const identityBlock = (page) => [
    page.match(/<h2>Angaben gemäß § 5 DDG<\/h2>\n(<p>[\s\S]*?<\/p>)/)?.[1],
    page.match(/<p>Information according to § 5 DDG \(German Digital Services Act\):<\/p>\n(<p>[\s\S]*?<\/p>)/)?.[1],
  ];

  it("identity.json has the studio's values, field by field (compared, never printed)", (t) => {
    const ours = join(ROOT, 'identity.json');
    const theirs = join(STUDIO_ROOT, 'identity.json');
    if (!existsSync(ours) || !existsSync(theirs)) return t.skip('identity.json is not in both repositories');
    const [a, b] = [ours, theirs].map((path) => JSON.parse(readFileSync(path, 'utf8')));
    const differing = [...new Set([...Object.keys(a), ...Object.keys(b)])].filter((field) => a[field] !== b[field]);
    assert.deepEqual(differing, [], 'fields that differ');
  });

  it("renders the same identity block as the studio's Impressum (compared, never printed)", async (t) => {
    const ours = join(ROOT, 'identity.json');
    if (!existsSync(ours) || !existsSync(join(STUDIO_ROOT, 'identity.json'))) {
      return t.skip('identity.json is not in both repositories');
    }
    const identity = loadIdentity(ours, EXAMPLE).identity;
    assert.ok(identity, 'identity.json is valid');
    const mine = identityBlock(renderSite(identity).get('impressum/index.html'));

    const studio = await import(pathToFileURL(join(STUDIO_ROOT, 'build.mjs')).href);
    const studioExample = JSON.parse(readFileSync(join(STUDIO_ROOT, 'identity.example.json'), 'utf8'));
    const { config } = studio.loadConfig(join(STUDIO_ROOT, 'site.config.json'));
    const studioIdentity = studio.loadIdentity(join(STUDIO_ROOT, 'identity.json'), studioExample).identity;
    const theirs = identityBlock(text(studio.renderSite(config, studioIdentity, { year: 2026 }).get('impressum/index.html')));

    assert.ok(mine.every(Boolean) && theirs.every(Boolean), 'both pages have the block');
    assert.ok(mine[0] === theirs[0], 'the German identity block differs');
    assert.ok(mine[1] === theirs[1], 'the English identity block differs');
  });
});

describe('the header', () => {
  for (const path of [...PAGES, '404.html']) {
    it(`${path}: the studio mark and name link to the studio home in the page language; EN · TR only`, () => {
      const header = headerOf(html(path));
      const lang = langOf(path);
      assert.ok(header.startsWith(`<header class="site-header" id="top" lang="${lang}">`));
      const name = header.match(/<a class="site-name" href="([^"]+)"><img class="site-mark" src="([^"]+)" width="32" height="32" alt="">Quiet Tap Studio<\/a>/);
      assert.ok(name);
      assert.equal(name[1], lang === 'tr' ? 'https://aykutacarer.github.io/tr/' : 'https://aykutacarer.github.io/');
      assert.ok(name[2].endsWith('img/brand/qts-mark.svg'));
      const langs = [...header.matchAll(/<li><a href="[^"]+" lang="(\w+)"/g)].map(([, code]) => code);
      assert.deepEqual(langs, ['en', 'tr']);
      assert.ok(header.includes(`<nav aria-label="${lang === 'tr' ? 'Dil seçin' : 'Choose language'}">`));
      assert.ok(!/lang="de"|>DE</.test(header));
    });
  }

  it('marks the current language on the page itself (page), and English on the Impressum and the 404 page (true)', () => {
    for (const path of PAGES.filter((page) => page !== 'impressum/index.html')) {
      const current = [...headerOf(html(path)).matchAll(/lang="(\w+)" hreflang="\w+" aria-current="(\w+)"/g)];
      assert.deepEqual(current.map(([, code, state]) => [code, state]), [[langOf(path), 'page']], path);
    }
    for (const path of ['impressum/index.html', '404.html']) {
      const current = [...headerOf(html(path)).matchAll(/lang="(\w+)" hreflang="\w+" aria-current="(\w+)"/g)];
      assert.deepEqual(current.map(([, code, state]) => [code, state]), [['en', 'true']], path);
    }
  });
});

describe('the app sub-navigation', () => {
  for (const path of SUB_PAGES) {
    it(`${path}: four pill links, the current page marked, no app name or icon`, () => {
      const page = html(path);
      const nav = page.match(/<nav class="app-subnav" aria-label="On &amp; Off" lang="(\w+)">([\s\S]*?)<\/nav>/);
      assert.ok(nav);
      assert.equal(nav[1], langOf(path));
      const links = [...nav[2].matchAll(/<li><a class="pill" href="([^"]+)"( aria-current="page")?>([^<]+)<\/a><\/li>/g)];
      const labels = links.map(([, , , label]) => label);
      assert.deepEqual(labels, langOf(path) === 'tr' ? ['Genel bakış', 'Gizlilik', 'Şartlar', 'Destek'] : ['Overview', 'Privacy', 'Terms', 'Support']);
      const current = links.findIndex(([, , mark]) => mark);
      assert.equal(['privacy', 'terms', 'support'][current - 1], path.replace(/^tr\//, '').split('/')[0]);
      assert.equal(links.filter(([, , mark]) => mark).length, 1);
      assert.ok(!/<img|On &amp; Off</.test(nav[2]));
      assert.ok(page.indexOf('</header>') < page.indexOf('<nav class="app-subnav"'));
      assert.ok(page.indexOf('<nav class="app-subnav"') < page.indexOf('<main'));
    });
  }

  it('is on no other page', () => {
    for (const path of [...HOMES, 'impressum/index.html', '404.html']) assert.ok(!html(path).includes('app-subnav'), path);
  });
});

describe('the landing pages', () => {
  for (const path of HOMES) {
    const main = mainOf(html(path));

    it(`${path}: hero stage, features, showcase, Pro, then the pill row; nothing else`, () => {
      const order = [
        '<section class="stage stage-hero"',
        '<section class="section features"',
        '<section class="section screens"',
        '<section class="section pro"',
        '<nav class="app-more"',
      ].map((marker) => main.indexOf(marker));
      assert.ok(order.every((index) => index > 0));
      assert.deepEqual([...order].sort((a, b) => a - b), order);
      assert.equal((main.match(/<section\b/g) ?? []).length, 4);
      assert.equal((main.match(/<nav\b/g) ?? []).length, 1);
    });

    it(`${path}: no sub-navigation, privacy callout or bottom list of links`, () => {
      const page = html(path);
      for (const marker of ['app-subnav', 'privacy-note', 'class="callout', 'class="app-links', 'class="crumbs', '<ul class="shots"']) {
        assert.ok(!page.includes(marker), marker);
      }
    });

    it(`${path}: the showcase is three figures with captions, under its heading`, () => {
      const list = main.match(/<ul class="showcase" role="list" aria-labelledby="screens-heading">([\s\S]*?)<\/ul>/)?.[1];
      assert.ok(list);
      assert.equal((list.match(/<li><figure><img [^>]+><figcaption>[^<]+<\/figcaption><\/figure><\/li>/g) ?? []).length, 3);
      assert.equal((list.match(/<li\b/g) ?? []).length, 3);
      assert.ok(main.includes('<h2 id="screens-heading" class="section-title">'));
    });

    it(`${path}: the store badges are the official files, App Store first, both 48 px visible`, () => {
      // As committed the App Store badge stands alone; the pair is checked with the flag on.
      const committed = main.match(/<div class="store-badges">([\s\S]*?)<\/div>/)?.[1];
      assert.match(committed, /^<a class="app-store-badge" [^>]+><img src="[^"]*img\/badges\/app-store-(en|tr)\.svg" width="\d+" height="48" style="height:48px" alt="[^"]+"><\/a>$/);
      const row = mainOf(text(playSite.get(path))).match(/<div class="store-badges">([\s\S]*?)<\/div>/)?.[1];
      assert.ok(row);
      assert.ok(row.indexOf('app-store-badge') < row.indexOf('play-badge'));
      assert.match(row, /<img src="[^"]*img\/badges\/app-store-(en|tr)\.svg" width="\d+" height="48" style="height:48px"/);
      assert.match(row, /<img src="[^"]*img\/badges\/google-play-(en|tr)\.png" width="\d+" height="\d+" style="height:(71\.43|62\.5)px"/);
      for (const file of ['app-store-en.svg', 'app-store-tr.svg', 'google-play-en.png', 'google-play-tr.png']) {
        assert.ok(site.get(`img/badges/${file}`).equals(readFileSync(join(ROOT, 'src', 'img', 'badges', file))), file);
      }
    });
  }
});

describe('the footer and Back to top', () => {
  for (const path of [...PAGES, '404.html']) {
    const page = html(path);
    const footer = footerOf(page);
    const lang = langOf(path);

    it(`${path}: brand, apps, studio and follow columns, and the © line`, () => {
      const columns = [...footer.matchAll(/<(?:div|nav) class="footer-col (footer-\w+)"/g)].map(([, name]) => name);
      assert.deepEqual(columns, ['footer-brand', 'footer-apps', 'footer-studio', 'footer-follow']);
      assert.ok(footer.includes(`<p class="footer-tagline">${lang === 'tr' ? 'Küçük, sakin uygulamalar.' : 'Small, calm apps.'}</p>`));
      const runBy = lang === 'tr' ? `Quiet Tap Studio, ${EXAMPLE.name} tarafından yürütülür.` : `Quiet Tap Studio is run by ${EXAMPLE.name}.`;
      assert.ok(footer.includes(`<p class="run-by">${runBy}</p>`));
      assert.ok(footer.includes(`<p class="copyright">© 2026 ${EXAMPLE.name} · Quiet Tap Studio</p>`));
      const apps = footer.match(/<nav class="footer-col footer-apps"[\s\S]*?<\/nav>/)[0];
      const appLinks = [...apps.matchAll(/<a href="([^"]+)">([^<]+)<\/a>/g)].map(([, href, label]) => [href, decode(label)]);
      assert.equal(appLinks[0][1], 'On & Off');
      const resolved = posix.normalize(posix.join(posix.dirname(path), appLinks[0][0]));
      if (path !== '404.html') assert.equal(resolved.replace(/\/$/, ''), lang === 'tr' ? 'tr' : '.');
      assert.deepEqual(appLinks[1], [BREASTFEED_BUTTON.href[lang], BREASTFEED_BUTTON.name[lang]]);
    });

    it(`${path}: Contact as a word to the site's address, the site's Impressum and its website privacy section`, () => {
      const studio = footer.match(/<nav class="footer-col footer-studio"[\s\S]*?<\/nav>/)[0];
      const links = [...studio.matchAll(/<a href="([^"]+)">([^<]+)<\/a>/g)].map(([, href, label]) => [href, decode(label)]);
      assert.deepEqual(links.map(([, label]) => label), lang === 'tr' ? ['İletişim', 'Künye (Impressum)', 'Web sitesi gizliliği'] : ['Contact', 'Impressum', 'Website privacy']);
      assert.equal(links[0][0], `mailto:${EXAMPLE.email}`);
      const root = path === '404.html' ? '/onandoff-site/' : '../'.repeat(path.split('/').length - 1) || './';
      assert.equal(links[1][0], `${root}impressum/`);
      assert.equal(links[2][0], `${root}${lang === 'tr' ? 'tr/' : ''}privacy/#website`);
    });

    it(`${path}: four icon-only social links with accessible names, rel="me noopener"`, () => {
      const items = [...footer.matchAll(/<li><a class="social-link" href="([^"]+)" rel="([^"]+)" aria-label="([^"]+)"><svg [^>]*aria-hidden="true" focusable="false">(?:<path d="[^"]+"\/>)+<\/svg><\/a><\/li>/g)];
      assert.equal(items.length, 4);
      assert.equal((footer.match(/class="social-link"/g) ?? []).length, 4);
      items.forEach(([, href, rel, label], index) => {
        assert.equal(decode(href), SOCIAL[index].url);
        assert.equal(rel, 'me noopener');
        assert.equal(decode(label), SOCIAL[index].label[lang]);
      });
    });

    it(`${path}: no visible e-mail address, trademark line or language list in the footer`, () => {
      const visible = textOf(footer);
      assert.ok(!visible.includes('@'));
      assert.ok(!/trademark|Marken|Apple|Google/i.test(visible));
      assert.ok(!footer.includes('lang-switch'));
    });

    it(`${path}: the Back to top button follows the footer`, () => {
      const label = lang === 'tr' ? 'Başa dön' : 'Back to top';
      const after = page.slice(page.indexOf('</footer>'));
      assert.match(after, new RegExp(`^</footer>\\n\\n<a class="to-top" href="#top" lang="${lang}" aria-label="${label}"><svg [^>]+><path d="M12 19V5"/><path d="m5 12 7-7 7 7"/></svg></a>\\n</body>`));
      assert.ok(page.includes('id="top"'));
    });
  }

  it('the studio values are the ones of ADOPT.md', () => {
    assert.deepEqual(STUDIO.home, { en: 'https://aykutacarer.github.io/', tr: 'https://aykutacarer.github.io/tr/' });
    assert.equal(STUDIO.name, 'Quiet Tap Studio');
  });
});

describe('the 404 page', () => {
  const page = html('404.html');

  it('has the studio look and its two texts, with links from the site path', () => {
    assert.ok(page.includes('<body data-app="onandoff">'));
    assert.ok(page.includes('<div class="wrap prose not-found">'));
    assert.ok(page.includes('<p><a href="/onandoff-site/">On &amp; Off (English)</a></p>'));
    assert.ok(page.includes('<p lang="tr"><a href="/onandoff-site/tr/">On &amp; Off (Türkçe)</a></p>'));
    for (const [, href] of page.matchAll(/\s(?:href|src)="([^"]+)"/g)) {
      assert.ok(/^(\/onandoff-site\/|https:\/\/|mailto:|#)/.test(href), href);
    }
  });
});

describe('qts-design', () => {
  const css = text(site.get('qts.css'));
  const uncommented = css.replace(/\/\*[\s\S]*?\*\//g, '');

  it('is version 1.6.0 or later, served at the site root next to Figtree', () => {
    const [, major, minor] = css.match(/^\/\*! qts-design (\d+)\.(\d+)\.\d+/).map(Number);
    assert.ok(major > 1 || (major === 1 && minor >= 6));
    for (const font of ['Figtree_400Regular.ttf', 'Figtree_600SemiBold.ttf', 'Figtree_700Bold.ttf', 'OFL.txt']) {
      assert.ok(site.has(`fonts/figtree/${font}`), font);
    }
    for (const [, url] of uncommented.matchAll(/url\("?([^")]+)"?\)/g)) assert.match(url, /^fonts\/figtree\/Figtree_\d+\w+\.ttf$/);
    assert.ok(!/@import/.test(uncommented));
  });

  it("is the studio's file, byte for byte, with the partials and glyphs (when the studio repository is here)", (t) => {
    const exported = join(STUDIO_ROOT, 'design', 'export');
    if (!existsSync(exported)) return t.skip('../aykutacarer.github.io is not here');
    assert.ok(readFileSync(join(exported, 'qts.css')).equals(readFileSync(join(ROOT, 'src', 'design', 'qts.css'))));
    for (const name of ['header.html', 'footer.html', 'app-nav.html']) {
      assert.equal(readFileSync(join(ROOT, 'src', 'design', 'partials', name), 'utf8'), readFileSync(join(exported, 'partials', name), 'utf8'), name);
    }
    for (const name of ['instagram.svg', 'tiktok.svg', 'x.svg', 'facebook.svg']) {
      assert.ok(readFileSync(join(ROOT, 'src', 'design', 'social', name)).equals(readFileSync(join(exported, 'img', 'social', name))), name);
    }
    assert.ok(site.get('img/brand/qts-mark.svg').equals(readFileSync(join(exported, 'img', 'brand', 'qts-mark.svg'))));
  });

  it('the README names the adopted version and the studio commit', () => {
    const readme = readFileSync(join(ROOT, 'README.md'), 'utf8');
    const version = css.match(/^\/\*! qts-design (\d+\.\d+\.\d+)/)[1];
    assert.ok(readme.includes(`qts-design ${version}`));
    assert.match(readme, /aykutacarer\.github\.io[^\n]*\b[0-9a-f]{40}\b/);
  });

  it('every page turns on On & Off’s accent set', () => {
    for (const path of htmlPages) assert.ok(html(path).includes('<body data-app="onandoff">'), path);
  });

  it('showcase hover lift only for a fine pointer that can hover, and instant with reduced motion', () => {
    const blockOf = (opening) => {
      const start = uncommented.indexOf(opening);
      assert.ok(start >= 0, opening);
      let depth = 0;
      for (let i = uncommented.indexOf('{', start); i < uncommented.length; i++) {
        if (uncommented[i] === '{') depth++;
        if (uncommented[i] === '}' && --depth === 0) return uncommented.slice(start, i + 1);
      }
      throw new Error(opening);
    };
    const hover = blockOf('@media (hover: hover) and (pointer: fine)');
    assert.match(hover, /\.showcase figure:hover \{\s*z-index: 1;\s*transform: scale\(1\.1\);/);
    assert.match(hover, /\.showcase:has\(figure:hover\) figure:not\(:hover\) \{\s*transform: scale\(0\.96\);\s*opacity: 0\.6;/);
    const reduced = uncommented.match(/@media \(prefers-reduced-motion: reduce\) \{\s*\.showcase figure \{\s*transition: none;\s*\}\s*\}/)?.[0];
    assert.ok(reduced, 'reduced-motion rule');
    const rest = uncommented.replace(hover, '').replace(reduced, '');
    const rules = [...rest.matchAll(/([^{}]*\.showcase[^{}]*)\{([^}]*)\}/g)];
    assert.ok(rules.length >= 8);
    for (const [selector, , body] of rules.map(([, s, b]) => [s, s, b])) {
      assert.doesNotMatch(selector, /:hover|:has\(/, selector);
      assert.doesNotMatch(body, /transition|transform/, selector);
    }
    // styles.css adds nothing to the showcase.
    assert.ok(!text(site.get('styles.css')).includes('showcase'));
  });

  // WCAG 2.x contrast of On & Off's set, light and dark, from the built stylesheet.
  const luminance = (hex) => {
    const [r, g, b] = [1, 3, 5]
      .map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
      .map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const contrast = (a, b) => {
    const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
    return (hi + 0.05) / (lo + 0.05);
  };
  const tokens = (block) => Object.fromEntries([...block.matchAll(/--([\w-]+):\s*(#[0-9A-Fa-f]{6})\s*;/g)].map(([, name, value]) => [name, value.toUpperCase()]));
  const darkStart = uncommented.indexOf('@media (prefers-color-scheme: dark)');
  const rootLight = tokens(uncommented.match(/:root \{[\s\S]*?\n\}/)[0]);
  const rootDark = tokens(uncommented.slice(darkStart).match(/:root \{[\s\S]*?\n {2}\}/)[0]);
  // The light block, then the dark one (inside the second dark-mode query of the file).
  const [appLight, appDark] = [...uncommented.matchAll(/\[data-app="onandoff"\] \{[^}]*\}/g)].map(([block]) => tokens(block));
  const schemes = { light: { ...rootLight, ...appLight }, dark: { ...rootDark, ...appDark } };

  it('the graphite accent is #2F3A48 in light mode and #C9D3DE in dark mode', () => {
    assert.equal(schemes.light['app-accent'], '#2F3A48');
    assert.equal(schemes.dark['app-accent'], '#C9D3DE');
  });

  for (const [scheme, set] of Object.entries(schemes)) {
    it(`${scheme}: the accent and every text colour meet WCAG AA on their backgrounds`, () => {
      const pairs = [
        ['app-accent', 'bg', 4.5],
        ['app-accent', 'surface', 4.5],
        ['app-accent-ink', 'app-accent', 4.5],
        ['text', 'bg', 4.5],
        ['muted', 'bg', 4.5],
        ['link', 'bg', 4.5],
        ['text', 'app-tint', 4.5],
        ['muted', 'app-tint', 4.5],
        ['link', 'app-tint', 4.5],
        ['focus', 'bg', 3],
        ['band-text', 'band', 4.5],
        ['band-muted', 'band', 4.5],
        ['band-accent', 'band', 3],
      ];
      for (const [fore, back, minimum] of pairs) {
        const ratio = contrast(set[fore], set[back]);
        assert.ok(ratio >= minimum, `${fore} on ${back}: ${ratio.toFixed(2)}`);
      }
    });
  }

  it('no purple: every colour of qts.css keeps its hue outside 260–310°', () => {
    for (const [hex] of uncommented.matchAll(/#[0-9A-Fa-f]{6}\b/g)) {
      const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
      const max = Math.max(r, g, b);
      const min = Math.min(r, g, b);
      if (max - min < 0.04) continue;
      let hue = max === r ? ((g - b) / (max - min)) % 6 : max === g ? (b - r) / (max - min) + 2 : (r - g) / (max - min) + 4;
      hue = (hue * 60 + 360) % 360;
      assert.ok(hue < 260 || hue > 310, hex);
    }
  });
});

describe('no external requests', () => {
  for (const path of htmlPages) {
    it(`${path}: images, styles and icons come from the site; no script, no iframe`, () => {
      const page = html(path);
      assert.ok(!/<script|<iframe|<object|<embed|<video|<audio|<form|@import/i.test(page));
      for (const [, src] of page.matchAll(/\ssrc="([^"]+)"/g)) assert.ok(!/^(https?:)?\/\//.test(src), src);
      for (const [, href] of page.matchAll(/<link [^>]*href="([^"]+)"/g)) assert.ok(!/^(https?:)?\/\//.test(href), href);
      assert.ok(!/\sstyle="[^"]*url\(/.test(page));
    });
  }
});

describe('in Chrome', () => {
  const widths = [320, 375, 768, 1280];
  let run = null;
  const layout = () => (run ??= measureOverflow(site, chromePath(), htmlPages, widths));

  it('no page scrolls sideways at 320, 375, 768 or 1280 px, and nothing scrolls on the x axis', { timeout: 300000 }, async (t) => {
    if (chromePath() === null) return t.skip('Chrome not found (set CHROME_PATH to measure)');
    const results = await layout();
    assert.equal(results.length, htmlPages.length * widths.length);
    const wide = results.filter(({ scrollWidth, clientWidth }) => scrollWidth > clientWidth).map(({ page, width, scrollWidth }) => `${page} @${width}: ${scrollWidth}px`);
    const scrollers = results.filter(({ scrollers: list }) => list.length).map(({ page, width, scrollers: list }) => `${page} @${width}: ${list.join(', ')}`);
    assert.deepEqual(wide, []);
    assert.deepEqual(scrollers, []);
    for (const { clientWidth, width } of results) assert.equal(clientWidth, width);
  });

  it('the showcase: equal screens that never touch, at all four widths', { timeout: 300000 }, async (t) => {
    if (chromePath() === null) return t.skip('Chrome not found (set CHROME_PATH to measure)');
    const results = (await layout()).filter(({ showcases }) => showcases.length);
    assert.deepEqual(results.map(({ page }) => page).sort(), [...HOMES, ...HOMES].flatMap((page) => [page, page]).sort());
    const problems = [];
    for (const { page, width, showcases } of results) {
      assert.equal(showcases.length, 1);
      const [{ figures, images }] = showcases;
      const where = `${page} @${width}`;
      if (figures.length !== 3 || images.length !== 3) problems.push(`${where}: ${figures.length} figures`);
      for (let i = 0; i < figures.length; i++) {
        for (let j = i + 1; j < figures.length; j++) {
          const [a, b] = [figures[i], figures[j]];
          const apart = Math.max(b[0] - a[2], a[0] - b[2], b[1] - a[3], a[1] - b[3]);
          if (apart < 16 - 0.5) problems.push(`${where}: figures ${i + 1} and ${j + 1} are ${apart.toFixed(1)} px apart`);
        }
      }
      const sizes = images.map(([left, top, right, bottom]) => [right - left, bottom - top]);
      if (width >= 480) {
        const [w0, h0] = sizes[0];
        if (!sizes.every(([w, h]) => Math.abs(w - w0) <= 0.5 && Math.abs(h - h0) <= 0.5)) problems.push(`${where}: sizes ${JSON.stringify(sizes)}`);
        if (!images.every(([, top]) => Math.abs(top - images[0][1]) <= 0.5)) problems.push(`${where}: tops differ`);
        if (!(images[1][2] < images[0][0] && images[0][2] < images[2][0])) problems.push(`${where}: the main screen is not in the middle`);
        if (sizes[0][0] > 240 + 0.5) problems.push(`${where}: ${sizes[0][0]} px wide`);
      } else {
        if (!(images[0][3] < images[1][1] && Math.abs(images[1][1] - images[2][1]) <= 0.5)) problems.push(`${where}: stacking`);
        if (Math.abs(sizes[1][0] - sizes[2][0]) > 0.5 || Math.abs(sizes[1][1] - sizes[2][1]) > 0.5) problems.push(`${where}: side sizes`);
      }
      // Nothing reaches past the viewport.
      for (const [left, , right] of figures) if (left < 0 || right > width) problems.push(`${where}: outside the page`);
    }
    assert.deepEqual(problems, []);
  });

  it('both store badges are drawn at the same visible height, App Store first (2x)', { timeout: 120000 }, (t) => {
    if (chromePath() === null) {
      // Without Chrome: the static sizes of the markup (tested in build.test.mjs) stand in.
      return t.skip('Chrome not found (set CHROME_PATH to measure)');
    }
    // Only rows with both badges: as committed ("showGooglePlay": false) the App Store badge stands
    // alone, so the pair is measured on the site with the flag on.
    const rows = [site, playSite].flatMap((files) =>
      HOMES.map((path) => [path, text(files.get(path)).match(/<div class="store-badges">[\s\S]*?<\/div>/)[0]]),
    ).filter(([, row]) => row.includes('app-store-badge') && row.includes('play-badge'));
    assert.equal(rows.length >= HOMES.length, true);
    for (const [path, markup] of rows) {
      const row = markup.replaceAll('src="./', 'src="').replaceAll('src="../', 'src="');
      const [apple, play] = measureBadgeRow(row, site, 2);
      assert.ok(apple.right < play.left, path);
      assert.ok(Math.abs(apple.height - play.height) <= 1, `${path}: App Store ${apple.height}, Google Play ${play.height} device px`);
      assert.ok(Math.abs(apple.top - play.top) <= 1 && Math.abs(apple.bottom - play.bottom) <= 1, `${path}: same top and bottom lines`);
      assert.ok(apple.height >= 2 * 40, path);
    }
  });
});
