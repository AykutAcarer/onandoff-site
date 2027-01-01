import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, posix } from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { deflateSync } from 'node:zlib';

import {
  LEAD,
  SHARE_IMAGE,
  SITE_URL,
  badgeWidth,
  escapeHtml,
  fill,
  isAppStoreUrl,
  isPlayStoreUrl,
  loadConfig,
  loadIdentity,
  main,
  playBadgeSize,
  pngVisibleRows,
  readImages,
  renderSite,
  validateConfig,
  validateIdentity,
} from '../build.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const EXAMPLE = JSON.parse(readFileSync(join(ROOT, 'identity.example.json'), 'utf8'));

// Made up. The tests never read identity.json of the repo.
const VALID = {
  name: 'Testa Beispiel',
  street: 'Musterweg 1',
  postalCode: '12345',
  city: 'Musterstadt',
  countryDe: 'Deutschland',
  countryEn: 'Germany',
  email: 'app.onandoff@gmail.com',
  phone: '',
  vatId: '',
};

const REQUIRED = ['name', 'street', 'postalCode', 'city', 'countryDe', 'countryEn', 'email'];

const PAGES = [
  'index.html',
  'tr/index.html',
  'privacy/index.html',
  'tr/privacy/index.html',
  'terms/index.html',
  'tr/terms/index.html',
  'support/index.html',
  'tr/support/index.html',
  'impressum/index.html',
];
// The footer's links in the studio's footer (qts-design): apps, then the studio's column.
const EN_LINKS = ['On &amp; Off', 'Breastfeed Button', 'Contact', 'Impressum', 'Website privacy'];
const TR_LINKS = ['On &amp; Off', 'Emzirme Butonu', 'İletişim', 'Künye (Impressum)', 'Web sitesi gizliliği'];

const IMAGES = [
  'img/app-icon.png',
  'img/brand/qts-mark.svg',
  'img/badges/app-store-en.svg',
  'img/badges/app-store-tr.svg',
  'img/badges/google-play-en.png',
  'img/badges/google-play-tr.png',
  'img/en/shot-1.png',
  'img/en/shot-2.png',
  'img/en/shot-3.png',
  'img/tr/shot-1.png',
  'img/tr/shot-2.png',
  'img/tr/shot-3.png',
  'img/og/onandoff-en.png',
  'img/og/onandoff-tr.png',
  ...['en', 'tr'].flatMap((lang) =>
    ['01-month', '02-hours', '03-changed-day', '04-widget', '05-templates'].map((name) => `img/onandoff/${lang}/${name}.png`),
  ),
];

const site = renderSite(VALID);
const page = (path, identity = VALID) => renderSite(identity).get(path);

const withTempRoot = (run) => {
  const root = mkdtempSync(join(tmpdir(), 'onandoff-site-'));
  try {
    return run(root);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
};

const silent = () => {
  const lines = [];
  return { lines, options: { log: (line) => lines.push(line), error: (line) => lines.push(line) } };
};

describe('validateIdentity', () => {
  it('accepts real data, including the country and the support address of the example', () => {
    assert.deepEqual(validateIdentity(VALID, EXAMPLE), []);
  });

  it('accepts umlauts, Turkish letters and lowercase words that are also marks', () => {
    const identity = {
      ...VALID,
      name: 'Gülşen Yıldız İnce',
      street: 'Große Straße 5, Main Street',
      city: 'Bad Füssing City',
    };
    assert.deepEqual(validateIdentity(identity, EXAMPLE), []);
  });

  it('rejects the whole example', () => {
    const problems = validateIdentity(EXAMPLE, EXAMPLE);
    for (const field of ['name', 'street', 'postalCode', 'city']) {
      assert.ok(
        problems.some((problem) => problem.includes(`"${field}"`)),
        field,
      );
    }
  });

  for (const field of REQUIRED) {
    it(`rejects an empty, blank or missing ${field}`, () => {
      for (const value of ['', '   ', null, undefined]) {
        const problems = validateIdentity({ ...VALID, [field]: value }, EXAMPLE);
        assert.ok(problems.some((problem) => problem.includes(`"${field}"`)));
      }
    });
  }

  for (const field of ['name', 'street', 'postalCode', 'city']) {
    it(`rejects the example value of ${field}`, () => {
      const problems = validateIdentity({ ...VALID, [field]: EXAMPLE[field] }, EXAMPLE);
      assert.ok(problems.some((problem) => problem.includes(`"${field}"`)));
    });
  }

  for (const mark of ['YOUR', 'STREET', 'CITY', '{{', '}}']) {
    it(`rejects a value containing ${mark}`, () => {
      for (const field of ['name', 'street', 'phone', 'vatId']) {
        const problems = validateIdentity({ ...VALID, [field]: `A ${mark} B` }, EXAMPLE);
        assert.ok(problems.some((problem) => problem.includes(`"${field}"`)), field);
      }
    });
  }

  for (const email of ['nope', 'a@b', '@b.de', 'a b@c.de', 'a@b.', 'a@.de', 'a@b..de']) {
    it(`rejects the address ${email}`, () => {
      const problems = validateIdentity({ ...VALID, email }, EXAMPLE);
      assert.ok(problems.some((problem) => problem.includes('plausible')));
    });
  }

  it('phone and vatId may be empty or left out', () => {
    const { phone, vatId, ...rest } = VALID;
    assert.deepEqual(validateIdentity(rest, EXAMPLE), []);
  });

  it('rejects a value that is not text, and a file that is no object', () => {
    assert.ok(validateIdentity({ ...VALID, postalCode: 12345 }, EXAMPLE).length > 0);
    assert.ok(validateIdentity([], EXAMPLE).length > 0);
    assert.ok(validateIdentity(null, EXAMPLE).length > 0);
  });

  it('does not repeat the values in its messages', () => {
    const problems = validateIdentity({ ...VALID, name: 'YOUR Testa', email: 'secret' }, EXAMPLE);
    assert.ok(problems.length > 0);
    assert.ok(!problems.join(' ').includes('Testa'));
    assert.ok(!problems.join(' ').includes('secret'));
  });
});

describe('loadIdentity', () => {
  it('says so when the file is missing', () => {
    withTempRoot((root) => {
      const { problems } = loadIdentity(join(root, 'identity.json'), EXAMPLE);
      assert.match(problems[0], /identity\.json not found/);
    });
  });

  it('says so when the file is not JSON', () => {
    withTempRoot((root) => {
      const path = join(root, 'identity.json');
      writeFileSync(path, '{ nope');
      const { problems } = loadIdentity(path, EXAMPLE);
      assert.match(problems[0], /not valid JSON/);
    });
  });
});

describe('main', () => {
  it('refuses without identity.json, exit code 1, and writes nothing', () => {
    withTempRoot((root) => {
      const { lines, options } = silent();
      assert.equal(main([], { root, ...options }), 1);
      assert.match(lines.join('\n'), /identity\.json not found/);
      assert.ok(!existsSync(join(root, 'docs')));
    });
  });

  it('refuses the example data, exit code 1, and leaves an earlier build alone', () => {
    withTempRoot((root) => {
      writeFileSync(join(root, 'identity.json'), JSON.stringify(VALID));
      assert.equal(main([], { root, ...silent().options }), 0);
      const before = readFileSync(join(root, 'docs', 'index.html'), 'utf8');

      writeFileSync(join(root, 'identity.json'), JSON.stringify(EXAMPLE));
      const { lines, options } = silent();
      assert.equal(main([], { root, ...options }), 1);

      assert.match(lines.join('\n'), /Build refused/);
      assert.equal(readFileSync(join(root, 'docs', 'index.html'), 'utf8'), before);
    });
  });

  it('builds docs/ with every file, and lists them', () => {
    withTempRoot((root) => {
      writeFileSync(join(root, 'identity.json'), JSON.stringify(VALID));
      const { lines, options } = silent();

      assert.equal(main([], { root, ...options }), 0);

      for (const path of [...PAGES, ...IMAGES, '404.html', 'styles.css', '.nojekyll']) {
        assert.ok(existsSync(join(root, 'docs', path)), path);
        assert.ok(lines.includes(`  ${path}`), path);
      }
      assert.ok(!existsSync(join(root, 'preview')));
    });
  });

  it('removes what an earlier build left behind', () => {
    withTempRoot((root) => {
      writeFileSync(join(root, 'identity.json'), JSON.stringify(VALID));
      main([], { root, ...silent().options });
      writeFileSync(join(root, 'docs', 'stale.html'), 'old');

      main([], { root, ...silent().options });

      assert.ok(!existsSync(join(root, 'docs', 'stale.html')));
    });
  });

  it('--preview uses the example values, writes preview/ and never docs/', () => {
    withTempRoot((root) => {
      assert.equal(main(['--preview'], { root, ...silent().options }), 0);

      assert.ok(!existsSync(join(root, 'docs')));
      const impressum = readFileSync(join(root, 'preview', 'impressum', 'index.html'), 'utf8');
      assert.ok(impressum.includes('YOUR FULL NAME'));
      assert.ok(impressum.includes('STREET AND NUMBER'));
    });
  });

  it('--preview does not read identity.json', () => {
    withTempRoot((root) => {
      writeFileSync(join(root, 'identity.json'), JSON.stringify(VALID));

      main(['--preview'], { root, ...silent().options });

      const home = readFileSync(join(root, 'preview', 'index.html'), 'utf8');
      assert.ok(!home.includes(VALID.name));
    });
  });

  it('trims the values', () => {
    withTempRoot((root) => {
      writeFileSync(
        join(root, 'identity.json'),
        JSON.stringify({ ...VALID, name: '  Testa Beispiel  ' }),
      );
      main([], { root, ...silent().options });
      const home = readFileSync(join(root, 'docs', 'index.html'), 'utf8');
      assert.ok(home.includes(`© ${CONFIG.copyrightYear} Testa Beispiel · Quiet Tap Studio</p>`));
    });
  });
});

describe('rendering', () => {
  it('escapes every kind of markup', () => {
    assert.equal(escapeHtml(`<a href="x">Tom & 'Co'</a>`), '&lt;a href=&quot;x&quot;&gt;Tom &amp; &#39;Co&#39;&lt;/a&gt;');
  });

  it('escapes the identity on every page', () => {
    const html = renderSite({ ...VALID, name: 'A <b>B</b> & C', street: 'Weg & Co "1"' });
    for (const path of PAGES) {
      const text = html.get(path);
      assert.ok(text.includes(`© ${CONFIG.copyrightYear} A &lt;b&gt;B&lt;/b&gt; &amp; C`), path);
      assert.ok(!text.includes('<b>B</b>'), path);
    }
    assert.ok(html.get('impressum/index.html').includes('Weg &amp; Co &quot;1&quot;'));
  });

  it('keeps umlauts and Turkish letters as they are', () => {
    const name = 'Jürgen Weiß Öztürk Ağaoğlu Şahin Işık İnan';
    const html = page('impressum/index.html', { ...VALID, name });
    assert.ok(html.includes(name));
    assert.ok(html.includes('<meta charset="utf-8">'));
  });

  it('the Turkish privacy page names the country in Turkish', () => {
    const html = page('tr/privacy/index.html');
    assert.ok(html.includes(`${VALID.city}, Almanya. E-posta:`));
    assert.ok(!html.includes(VALID.countryEn));
  });

  it('a value with a dollar sign stays as it is', () => {
    assert.equal(fill('{{name}}', { name: "$& $1 $'" }), '$&amp; $1 $&#39;');
  });

  it('a value is not filled again', () => {
    assert.equal(fill('{{name}}', { name: '{{email}}', email: 'x' }), '{{email}}');
  });

  it('refuses output with a placeholder left in it', () => {
    assert.throws(() => renderSite({ ...VALID, name: '{{name}}' }), /Unfilled placeholders/);
    assert.throws(() => renderSite({ ...VALID, city: undefined }), /Unfilled placeholders/);
  });

  it('leaves no placeholder in any output', () => {
    for (const [path, content] of site) {
      if (typeof content !== 'string') continue;
      assert.ok(!/\{\{|\}\}/.test(content), path);
    }
  });

  it('the Preview data has none left either', () => {
    for (const [path, content] of renderSite(EXAMPLE)) {
      if (typeof content !== 'string') continue;
      assert.ok(!/\{\{|\}\}/.test(content), path);
    }
  });
});

describe('optional lines', () => {
  const impressum = (values) => page('impressum/index.html', { ...VALID, ...values });

  // The page's body: the share tags in the head describe the app ("…for iPhone and Android").
  const bodyOf = (html) => html.slice(html.indexOf('<body'));

  it('without phone and VAT ID there is no line, no label and no empty line', () => {
    const html = bodyOf(impressum({}));
    for (const word of ['Telefon', 'Phone', 'Umsatzsteuer', 'VAT']) {
      assert.ok(!html.includes(word), word);
    }
    assert.ok(!html.includes('<br></p>'));
    assert.ok(!html.includes('<p></p>'));
  });

  it('the phone shows in both languages, and alone', () => {
    const html = impressum({ phone: '+49 000 000' });
    assert.ok(html.includes('Telefon: +49 000 000'));
    assert.ok(html.includes('Phone: +49 000 000'));
    assert.ok(!html.includes('VAT'));
    assert.ok(!html.includes('Umsatzsteuer'));
  });

  it('the VAT ID shows in both languages, and alone', () => {
    const html = bodyOf(impressum({ vatId: 'DE000000000' }));
    assert.ok(html.includes('<h2>Umsatzsteuer-ID</h2>'));
    assert.ok(html.includes('gemäß § 27a Umsatzsteuergesetz: DE000000000'));
    assert.ok(html.includes('VAT ID: DE000000000'));
    assert.ok(!html.includes('Telefon'));
    assert.ok(!html.includes('Phone'));
  });

  it('a value left out of the file counts as not set', () => {
    const { phone, vatId, ...rest } = VALID;
    assert.ok(!renderSite(rest).get('impressum/index.html').includes('Telefon'));
  });
});

describe('every page', () => {
  const langOf = (path) => (path.startsWith('tr/') ? 'tr' : path.startsWith('impressum') ? 'de' : 'en');

  for (const path of PAGES) {
    const html = site.get(path);

    it(`${path}: has its language, charset, viewport, title and description`, () => {
      assert.ok(html.startsWith('<!doctype html>'));
      assert.ok(html.includes(`<html lang="${langOf(path)}">`));
      assert.ok(html.includes('<meta charset="utf-8">'));
      assert.ok(html.includes('<meta name="viewport" content="width=device-width, initial-scale=1">'));
      const title = { 'index.html': 'On &amp; Off: Shift Work Calendar', 'tr/index.html': 'On &amp; Off: Vardiya Takvimi' }[path];
      assert.match(html, title ? new RegExp(`<title>${title}</title>`) : /<title>[^<]*On &amp; Off<\/title>/);
      assert.doesNotMatch(html, /Rotation Calendar|Nöbet Günüm/i);
      assert.match(html, /<meta name="description" content="[^"]+">/);
    });

    it(`${path}: has the footer links and the copyright`, () => {
      const footer = html.slice(html.indexOf('<footer'));
      for (const label of langOf(path) === 'tr' ? TR_LINKS : EN_LINKS) {
        assert.ok(footer.includes(`>${label}</a>`), label);
      }
      assert.ok(footer.includes(`© ${CONFIG.copyrightYear} ${VALID.name} · Quiet Tap Studio`));
    });

    it(`${path}: has the studio's home link and the language menu`, () => {
      const header = html.slice(html.indexOf('<header'), html.indexOf('</header>'));
      assert.ok(header.includes('>Quiet Tap Studio</a>'));
      assert.ok(header.includes('<button class="lang-button" type="button" popovertarget="lang-menu"'));
      assert.ok(header.includes('hreflang="en"' ) && header.includes('>English</a>'));
      assert.ok(header.includes('hreflang="tr"') && header.includes('>Türkçe</a>'));
    });

    it(`${path}: runs no script, sets no cookie and asks for nothing external`, () => {
      assert.ok(!/<script|<iframe|<object|<embed|<video|<audio|<form|<picture|<source/i.test(html));
      assert.ok(!/\son\w+\s*=/i.test(html));
      assert.ok(!/\ssrcset\s*=/i.test(html));
      // Images only, and only from the site itself.
      for (const [, tag, src] of html.matchAll(/<(\w+)[^>]*\ssrc="([^"]*)"/g)) {
        assert.equal(tag, 'img', src);
        assert.ok(!/^(\w+:|\/)/.test(src), src);
      }
      // The canonical link loads nothing.
      for (const [, href] of html.matchAll(/<link (?!rel="canonical")[^>]*href="([^"]+)"/g)) {
        assert.ok(!/^(https?:)?\/\//.test(href), href);
        assert.ok(!href.startsWith('/'), href);
      }
    });
  }

  it('the 404 page has both texts, and links to both home pages by absolute path', () => {
    const html = site.get('404.html');
    assert.ok(html.includes('Page not found.'));
    assert.ok(html.includes('Sayfa bulunamadı.'));
    assert.ok(html.includes('href="/onandoff-site/"'));
    assert.ok(html.includes('href="/onandoff-site/tr/"'));
    assert.ok(html.includes('href="/onandoff-site/styles.css"'));
    assert.ok(!/<script/i.test(html));
  });

  it('.nojekyll exists and is empty', () => {
    assert.equal(site.get('.nojekyll'), '');
  });
});

describe('hreflang', () => {
  const alternates = (html) =>
    Object.fromEntries(
      [...html.matchAll(/<link rel="alternate" hreflang="(\w+)" href="([^"]+)">/g)].map(
        ([, lang, href]) => [lang, href],
      ),
    );

  for (const [en, tr] of [
    ['index.html', 'tr/index.html'],
    ['privacy/index.html', 'tr/privacy/index.html'],
    ['terms/index.html', 'tr/terms/index.html'],
    ['support/index.html', 'tr/support/index.html'],
  ]) {
    it(`${en} and ${tr} point at each other`, () => {
      const resolve = (from, href) => posix.normalize(posix.join(posix.dirname(from), href, 'index.html'));
      for (const from of [en, tr]) {
        const links = alternates(site.get(from));
        assert.equal(resolve(from, links.en), en);
        assert.equal(resolve(from, links.tr), tr);
      }
    });
  }

  it('the Impressum has no language versions', () => {
    assert.deepEqual(alternates(site.get('impressum/index.html')), {});
  });
});

describe('internal links', () => {
  const targetOf = (from, href) => {
    if (href.startsWith('#')) return from;
    const clean = href.split('#')[0];
    const path = clean.startsWith('/onandoff-site/')
      ? clean.slice('/onandoff-site/'.length)
      : posix.normalize(posix.join(posix.dirname(from), clean));
    if (path === '.' || path === './' || path === '' || path.endsWith('/')) {
      return `${path === '.' || path === './' ? '' : path}index.html`;
    }
    return path;
  };

  for (const [path, content] of site) {
    if (!path.endsWith('.html')) continue;
    it(`${path}: all resolve to generated files`, () => {
      const hrefs = [...content.matchAll(/\shref="([^"]+)"/g)].map(([, href]) => href);
      assert.ok(hrefs.length > 0);
      for (const href of hrefs) {
        if (/^(https:|mailto:)/.test(href)) continue;
        const target = targetOf(path, href);
        assert.ok(site.has(target), `${href} -> ${target}`);
        // A link to a part of a page lands on an element with that id.
        const fragment = href.split('#')[1];
        if (fragment !== undefined) assert.ok(site.get(target).includes(` id="${fragment}"`), `${href} -> ${target}`);
      }
    });
  }

  it('only the 404 page uses absolute paths', () => {
    for (const [path, content] of site) {
      if (!path.endsWith('.html') || path === '404.html') continue;
      assert.ok(!content.includes('href="/'), path);
    }
  });

  it('the language switch keeps the page', () => {
    assert.ok(site.get('privacy/index.html').includes('<a href="../tr/privacy/" lang="tr"'));
    assert.ok(site.get('tr/privacy/index.html').includes('<a href="../../privacy/" lang="en"'));
    assert.ok(site.get('index.html').includes('<a href="./tr/" lang="tr"'));
    assert.ok(site.get('tr/index.html').includes('<a href="../" lang="en"'));
  });

  it('home links stay in the language of the page', () => {
    assert.ok(site.get('privacy/index.html').includes('<a class="pill" href="../">Overview</a>'));
    assert.ok(site.get('tr/privacy/index.html').includes('<a class="pill" href="../../tr/">Genel bakış</a>'));
    assert.ok(site.get('privacy/index.html').includes('<li><a href="../">On &amp; Off</a></li>'));
    assert.ok(site.get('tr/privacy/index.html').includes('<li><a href="../../tr/">On &amp; Off</a></li>'));
    assert.ok(site.get('impressum/index.html').includes('<li><a href="../">On &amp; Off</a></li>'));
  });
});

describe('styles', () => {
  // The look comes from qts.css (tested in brand.test.mjs); styles.css only adds a few rules on top.
  const css = site.get('styles.css');

  it('styles.css uses the tokens of qts.css and no colours of its own', () => {
    assert.ok(!/#[0-9A-Fa-f]{3,8}\b|rgba?\(|hsla?\(/.test(css));
    assert.ok(css.includes('var(--'));
    assert.ok(!/purple|violet|indigo|lavender/i.test(css));
  });

  it('asks for nothing external, and respects the font size of the user', () => {
    assert.ok(!/@import|url\(|@font-face/.test(css));
    assert.ok(!/font-size:\s*[\d.]+px/.test(css));
    assert.ok(!/\b\d+px\b/.test(css));
  });

  it('nothing in it can scroll sideways or set a fixed width', () => {
    assert.ok(!/overflow-x|overflow:\s*(auto|scroll)/.test(css));
    assert.ok(!/(^|[^-])width:\s*[\d.]+(px|rem|em|vw)/m.test(css));
  });

  it('every page loads qts.css first, then styles.css', () => {
    for (const path of [...PAGES, '404.html']) {
      const html = site.get(path);
      const sheets = [...html.matchAll(/<link rel="stylesheet" href="([^"]+)">/g)].map(([, href]) => href.split('/').at(-1));
      assert.deepEqual(sheets, ['qts.css', 'styles.css'], path);
    }
  });
});

describe('the repository', () => {
  it('ignores the identity and the preview', () => {
    const ignored = readFileSync(join(ROOT, '.gitignore'), 'utf8').split(/\r?\n/);
    for (const entry of ['identity.json', 'preview/', 'node_modules/']) {
      assert.ok(ignored.includes(entry), entry);
    }
  });

  it('has no dependencies', () => {
    const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));
    assert.equal(pkg.dependencies, undefined);
    assert.equal(pkg.devDependencies, undefined);
    assert.deepEqual(Object.keys(pkg.scripts).sort(), ['build', 'preview', 'test']);
  });

  it('the source has no identity written into it', () => {
    const texts = readdirSync(join(ROOT, 'src'), { recursive: true, encoding: 'utf8', withFileTypes: false })
      .filter((name) => /\.(html|css)$/.test(name))
      .map((name) => readFileSync(join(ROOT, 'src', name), 'utf8'));
    assert.equal(texts.length, 16);
    for (const text of texts) {
      assert.ok(!text.includes('app.onandoff@gmail.com'));
      assert.ok(!text.includes(VALID.name));
    }
  });
});

const decode = (text) =>
  text
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>')
    .replaceAll('&quot;', '"')
    .replaceAll('&#39;', "'")
    .replaceAll('&amp;', '&');

/** The text of some HTML: no tags, entities decoded, spaces collapsed. */
const textOf = (html) => decode(html.replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();

const elements = (html, tag) =>
  [...html.matchAll(new RegExp(`<${tag}\\b[^>]*>([\\s\\S]*?)</${tag}>`, 'g'))].map(([, inner]) =>
    textOf(inner),
  );

const attributes = (tag) =>
  Object.fromEntries(
    [...tag.matchAll(/\s([\w:-]+)="([^"]*)"/g)].map(([, name, value]) => [name, decode(value)]),
  );

const images = (html) => [...html.matchAll(/<img\b[^>]*>/g)].map(([tag]) => attributes(tag));

const mainOf = (html) => html.slice(html.indexOf('<main id="main">'), html.indexOf('</main>'));

const HOME = {
  en: {
    path: 'index.html',
    name: 'On & Off',
    h1: 'Your shifts, with the hours.',
    lead: 'On & Off is a shift work calendar. Set your rotation once and see every shift, its hours and your days off for years ahead.',
    availability: 'Coming soon to the App Store',
    featuresHeading: 'What it does',
    features: [
      ['15 ready-made rotations', '24/48, 12/24–12/48, 2-2-3, 4/4, early/late, 3-shift, Continental 2-2-2 — or your own pattern.'],
      ['Shift times and hour totals', 'Start and end times, night shifts included. Hours added up for every week and month.'],
      ['Today at a glance', "Today's shift, its hours and your next day off, right at the top."],
      ['Change days your way', 'One day, a few painted days or a whole date range. Your rotation stays intact.'],
      ['Week numbers and year view', 'Plan holidays and long weekends ahead.'],
      ['Private by design', 'No account, no ads. Works offline; your data stays on your phone.'],
    ],
    screensHeading: 'A look inside the app',
    screens: [
      ['01-month', 'Every shift, with its hours', 'Month view of December 2026: early, late and overnight shifts and days off, today’s shift at the top and 176 hours this month.'],
      ['02-hours', 'Hours added up for you', 'Hours in December: 176 hours in 22 shifts, by shift type and by week.'],
      ['05-templates', '15 ready-made rotations', 'Choosing a rotation: ready-made patterns such as 24/48, 24/72, 12/24 – 12/48 and 2-2-3.'],
    ],
    pro: "One-time purchase, no subscription. Home Screen widget with today's shift and hours, and up to 4 calendars to follow a partner's or a second job's rotation.",
    more: 'More about On & Off',
    pills: [['Privacy', 'privacy/'], ['Terms', 'terms/'], ['Support', 'support/']],
    badgeAlt: 'Download on the App Store',
    playBadgeAlt: 'Get it on Google Play',
    playUrl: 'https://play.google.com/store/apps/details?id=com.aykutacarer.onandoff',
    storeName: 'On & Off: Shift Work Calendar',
    playBadgeSize: ['186', '72'],
    playCssHeight: '71.43',
    locale: 'en_US',
  },
  tr: {
    path: 'tr/index.html',
    name: 'On & Off',
    h1: 'Vardiyan, saatleriyle.',
    lead: 'On & Off bir vardiya ve nöbet takvimi. Döngünü bir kez gir; her vardiyayı, saatlerini ve izin günlerini yıllarca önceden gör.',
    availability: "Yakında App Store'da",
    featuresHeading: 'Neler yapar',
    features: [
      ['15 hazır düzen', "24/48, 12/24–12/48, 2-2-3, 4/4, sabah/akşam, 3'lü vardiya, Kontinental 2-2-2 — ya da kendi düzenin."],
      ['Vardiya saatleri ve saat toplamı', 'Başlangıç ve bitiş saatleri, gece vardiyaları dahil. Her hafta ve ay için saat toplamı.'],
      ['Bugün bir bakışta', 'Bugünkü vardiyan, saatleri ve sonraki iznin en üstte.'],
      ['Günleri istediğin gibi değiştir', 'Tek bir gün, boyanan birkaç gün ya da bir tarih aralığı. Döngün bozulmaz.'],
      ['Hafta numaraları ve yıl görünümü', 'Tatilleri ve uzun hafta sonlarını önceden planla.'],
      ['Gizlilik önce gelir', 'Hesap yok, reklam yok. İnternetsiz çalışır; verilerin telefonunda kalır.'],
    ],
    screensHeading: 'Uygulamaya bir bakış',
    screens: [
      ['01-month', 'Her vardiya, saatleriyle', 'Aralık 2026 ay görünümü: sabah, akşam ve gece vardiyaları ile izin günleri; üstte bugünün vardiyası, bu ay 176 saat.'],
      ['02-hours', 'Saatlerin hazır toplanmış', 'Aralık ayındaki saatler: 22 vardiyada 176 saat, vardiya türüne ve haftaya göre.'],
      ['05-templates', '15 hazır düzen', 'Döngü seçimi: 24/48, 24/72, 12/24 – 12/48 ve 2-2-3 gibi hazır düzenler.'],
    ],
    pro: "Tek seferlik satın alma, abonelik yok. Bugünkü vardiyanı ve saatlerini gösteren ana ekran widget'ı ve eşinin ya da ikinci işinin vardiyasını takip etmek için 4 takvime kadar.",
    more: 'On & Off hakkında',
    pills: [['Gizlilik', 'tr/privacy/'], ['Şartlar', 'tr/terms/'], ['Destek', 'tr/support/']],
    badgeAlt: "App Store'dan indirin",
    playBadgeAlt: 'İndirin Google Play',
    playUrl: 'https://play.google.com/store/apps/details?id=com.aykutacarer.onandoff&hl=tr',
    storeName: 'On & Off: Vardiya Takvimi',
    playBadgeSize: ['163', '63'],
    playCssHeight: '62.5',
    locale: 'tr_TR',
  },
};

const APP_STORE_URL = 'https://apps.apple.com/app/on-off/id1234567890';
// The shape of Apple's badge files: a width, a height and a viewBox.
const BADGE_SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" width="119.66407" height="40" viewBox="0 0 119.66407 40"><rect width="119.66407" height="40"/></svg>';
const CONFIG = JSON.parse(readFileSync(join(ROOT, 'site.config.json'), 'utf8'));
// The live links of the committed config.
const LIVE_URL = 'https://apps.apple.com/app/id6829474719';
const LIVE_PLAY_URL = 'https://play.google.com/store/apps/details?id=com.aykutacarer.onandoff';
// Before either launch: no store link at all.
const prelaunch = { ...CONFIG, appStoreUrl: null, playStoreUrl: null };
// The App Store alone, for the tests of its badge.
const launched = { ...CONFIG, appStoreUrl: APP_STORE_URL, playStoreUrl: null };
// The site before launch: the committed config without the link.
const prelaunchSite = renderSite(VALID, { config: prelaunch });
// As committed, "showGooglePlay" is true; the same config with the Google Play badge hidden.
const PLAY_ON = CONFIG;
const playSite = site;
const hiddenSite = renderSite(VALID, { config: { ...CONFIG, showGooglePlay: false } });
// The source images with the given badges only, as test files.
const withBadges = (...langs) => {
  const all = readImages();
  for (const lang of LANGS) all.delete(CONFIG.badges[lang]);
  for (const lang of langs) all.set(CONFIG.badges[lang], Buffer.from(BADGE_SVG));
  return all;
};
const LANGS = ['en', 'tr'];
const collect = () => {
  const warnings = [];
  return { warnings, warn: (warning) => warnings.push(warning) };
};
// The hero stage of a home page's main.
const heroOf = (main) => main.slice(main.indexOf('<section class="stage stage-hero"'), main.indexOf('</section>'));
const resolveImg = (path, src) => posix.normalize(posix.join(posix.dirname(path), src));

describe('the home pages', () => {
  for (const [lang, text] of Object.entries(HOME)) {
    const html = site.get(text.path);
    const main = mainOf(html);

    it(`${lang}: before launch, the hero has the name, h1, intro and the availability line`, () => {
      const before = prelaunchSite.get(text.path);
      const hero = heroOf(mainOf(before));
      assert.deepEqual(elements(hero, 'h1'), [text.h1]);
      assert.deepEqual(elements(hero, 'p'), [text.name, text.lead, text.availability]);
      assert.ok(hero.includes('<p class="availability">'));
      assert.ok(!before.includes('apps.apple.com'));
      assert.ok(!before.includes('play.google.com'));
      assert.ok(!before.includes('img/badges/'));
    });

    it(`${lang}: with showGooglePlay false, the hero has the name, h1, intro and the App Store badge alone`, () => {
      const hiddenPage = hiddenSite.get(text.path);
      const hiddenMain = mainOf(hiddenPage);
      const hero = heroOf(hiddenMain);
      assert.deepEqual(elements(hiddenMain, 'h1'), [text.h1]);
      assert.deepEqual(elements(hero, 'p'), [text.name, text.lead]);
      assert.ok(!hero.includes('class="availability"'));
      const link = hero.match(
        /<div class="store-area"><div class="store-badges"><a class="app-store-badge" style="padding:12px;margin-left:-12px" href="([^"]+)">(<img [^>]+>)<\/a><\/div><\/div>/,
      );
      assert.ok(link, lang);
      assert.equal(link[1], LIVE_URL);
      const badge = attributes(link[2]);
      assert.equal(badge.alt, text.badgeAlt);
      assert.equal(resolveImg(text.path, badge.src), `img/badges/app-store-${lang}.svg`);
      assert.ok(!hiddenPage.includes('play.google.com'));
      assert.ok(!hiddenPage.includes('google-play-'));
      assert.ok(!hiddenPage.includes('play-badge'));
    });

    it(`${lang}: as committed (showGooglePlay true), the hero has the name, h1, intro and both linked official badges`, () => {
      const playMain = mainOf(playSite.get(text.path));
      const hero = heroOf(playMain);
      assert.deepEqual(elements(playMain, 'h1'), [text.h1]);
      assert.deepEqual(elements(hero, 'p'), [text.name, text.lead]);
      assert.ok(hero.includes('<p class="stage-tagline stage-name">On &amp; Off</p>'));
      assert.ok(hero.includes(`<h1 class="stage-title" id="hero-heading">${escapeHtml(text.h1)}</h1>`));
      assert.ok(!hero.includes('class="availability"'));
      const link = hero.match(
        /<div class="store-area"><div class="store-badges"><a class="app-store-badge" style="padding:12px;margin-left:-12px" href="([^"]+)">(<img [^>]+>)<\/a><a class="play-badge" style="[^"]+" href="([^"]+)">(<img [^>]+>)<\/a><\/div><\/div>/,
      );
      assert.ok(link, lang);
      assert.equal(link[1], LIVE_URL);
      const badge = attributes(link[2]);
      assert.equal(badge.alt, text.badgeAlt);
      assert.equal(badge.height, '48');
      assert.equal(badge.style, 'height:48px');
      const target = resolveImg(text.path, badge.src);
      assert.equal(target, `img/badges/app-store-${lang}.svg`);
      const svg = readFileSync(join(ROOT, 'src', target), 'utf8');
      assert.equal(badge.width, String(badgeWidth(svg)));

      assert.equal(decode(link[3]), text.playUrl);
      const play = attributes(link[4]);
      assert.equal(play.alt, text.playBadgeAlt);
      assert.deepEqual([play.width, play.height], text.playBadgeSize);
      assert.equal(play.style, `height:${text.playCssHeight}px`);
      const playTarget = resolveImg(text.path, play.src);
      assert.equal(playTarget, `img/badges/google-play-${lang}.png`);
      // The visible Google Play badge is as high as the App Store badge, to 1/100 px.
      const area = pngVisibleRows(readFileSync(join(ROOT, 'src', playTarget)));
      const visible = (Number(text.playCssHeight) * (area.bottom - area.top)) / area.height;
      assert.ok(Math.abs(visible - 48) < 0.01, String(visible));
    });

    it(`${lang}: the icon is the app's, decorative next to its name, and the hero screen is 01-month`, () => {
      const [icon, ...rest] = images(heroOf(main));
      const screen = rest.find(({ src }) => src.includes('/onandoff/'));
      assert.deepEqual(
        { src: resolveImg(text.path, icon.src), width: icon.width, height: icon.height, alt: icon.alt, class: icon.class },
        { src: 'img/app-icon.png', width: '88', height: '88', alt: '', class: 'app-icon stage-icon' },
      );
      assert.equal(resolveImg(text.path, screen.src), `img/onandoff/${lang}/01-month.png`);
      assert.equal(screen.alt, '');
      assert.equal(screen.loading, undefined);
      assert.ok(heroOf(main).includes('<div class="stage-screen" aria-hidden="true">'));
    });

    it(`${lang}: "${text.featuresHeading}": six features, each a heading and one line`, () => {
      const section = main.slice(main.indexOf('<section class="section features"'));
      assert.equal(elements(section, 'h2')[0], text.featuresHeading);
      const list = section.slice(section.indexOf('<ul class="feature-list">'), section.indexOf('</ul>'));
      const features = [...list.matchAll(/<li>([\s\S]*?)<\/li>/g)].map(([, inner]) => [...elements(inner, 'h3'), ...elements(inner, 'p')]);
      assert.deepEqual(features, text.features);
    });

    it(`${lang}: the showcase: three screens in order, with captions and alt texts, lazy`, () => {
      const section = main.slice(main.indexOf('<section class="section screens"'));
      assert.ok(section.includes(`<h2 id="screens-heading" class="section-title">${text.screensHeading}</h2>`));
      assert.ok(section.includes('<ul class="showcase" role="list" aria-labelledby="screens-heading">'));
      const list = section.slice(section.indexOf('<ul class="showcase"'), section.indexOf('</ul>'));
      const figures = [...list.matchAll(/<li><figure>(<img [^>]+>)<figcaption>([^<]+)<\/figcaption><\/figure><\/li>/g)];
      assert.equal(figures.length, 3);
      figures.forEach(([, img, caption], index) => {
        const [file, expectedCaption, alt] = text.screens[index];
        const image = attributes(img);
        assert.equal(resolveImg(text.path, image.src), `img/onandoff/${lang}/${file}.png`);
        assert.equal(decode(caption), expectedCaption);
        assert.equal(image.alt, alt);
        assert.deepEqual([image.width, image.height, image.loading, image.decoding], ['540', '1102', 'lazy', 'async']);
      });
      // The figures are not links and take no focus.
      assert.ok(!/<a\b|tabindex/.test(list));
    });

    it(`${lang}: the Pro section, then the pill row, and nothing after it`, () => {
      const pro = main.slice(main.indexOf('<section class="section pro"'));
      assert.deepEqual(elements(pro, 'h2').slice(0, 1), ['On & Off Pro']);
      assert.equal(elements(pro, 'p')[0], text.pro);
      const nav = main.slice(main.indexOf('<nav class="app-more"'));
      assert.ok(nav.startsWith(`<nav class="app-more" aria-label="${escapeHtml(text.more)}">`));
      const pills = [...nav.matchAll(/<li><a class="pill" href="([^"]+)">([^<]+)<\/a><\/li>/g)].map(([, href, label]) => [
        decode(label),
        resolveImg(text.path, href),
      ]);
      assert.deepEqual(pills, text.pills);
      assert.ok(main.indexOf('<section class="section pro"') < main.indexOf('<nav class="app-more"'));
      assert.match(nav, /^<nav class="app-more"[\s\S]*?<\/nav>\s*<\/div>\s*$/);
    });

    it(`${lang}: has Open Graph and Twitter tags, with the intro and the share image of its language`, () => {
      const meta = Object.fromEntries(
        [...html.matchAll(/<meta (?:property|name)="((?:og|twitter):[\w:]+)" content="([^"]*)">/g)].map(
          ([, key, value]) => [key, decode(value)],
        ),
      );
      assert.deepEqual(meta, {
        'og:type': 'website',
        'og:title': text.storeName,
        'og:description': text.lead,
        'og:url': `https://quiettapstudio.com/onandoff-site/${lang === 'tr' ? 'tr/' : ''}`,
        'og:image': `https://quiettapstudio.com/onandoff-site/img/og/onandoff-${lang}.png`,
        'og:image:width': '1200',
        'og:image:height': '630',
        'og:image:type': 'image/png',
        'og:image:alt': SHARE_IMAGE.alt[lang],
        'og:locale': text.locale,
        'twitter:card': 'summary_large_image',
        'twitter:image': `https://quiettapstudio.com/onandoff-site/img/og/onandoff-${lang}.png`,
      });
      assert.equal(LEAD[lang], text.lead);
      assert.ok(site.has(`img/og/onandoff-${lang}.png`));
    });

    it(`${lang}: the description is the intro`, () => {
      const description = decode(html.match(/<meta name="description" content="([^"]+)">/)[1]);
      assert.equal(description, text.lead);
    });
  }

  it('the old list of links is gone; the footer keeps them', () => {
    for (const path of ['index.html', 'tr/index.html']) {
      const main = mainOf(site.get(path));
      assert.ok(!main.includes('impressum/'), path);
      assert.ok(!main.includes('privacy-note'), path);
    }
  });

  it('every page but the 404 page has Open Graph and Twitter tags (qts16-og.test.mjs checks them)', () => {
    for (const path of PAGES) {
      assert.ok(site.get(path).includes('<meta property="og:image" content="'), path);
      assert.ok(site.get(path).includes('<meta name="twitter:image" content="'), path);
    }
    assert.ok(!site.get('404.html').includes('og:'));
    assert.ok(!site.get('404.html').includes('twitter:'));
  });

  it('SITE_URL is the published address', () => {
    assert.equal(SITE_URL, 'https://quiettapstudio.com/onandoff-site/');
  });
});

describe('the App Store badge', () => {
  it('without an App Store link: the availability line, and no warning', () => {
    const { warnings, warn } = collect();
    const html = renderSite(VALID, { config: prelaunch, images: withBadges('en', 'tr'), warn });
    assert.ok(html.get('index.html').includes('<p class="availability">Coming soon to the App Store</p>'));
    assert.ok(html.get('tr/index.html').includes('<p class="availability">Yakında App Store&#39;da</p>'));
    for (const path of ['index.html', 'tr/index.html']) {
      assert.ok(!html.get(path).includes('app-store-badge'), path);
    }
    assert.deepEqual(warnings, []);
  });

  it('with the link and both badges: the linked badge, 48 high, on both home pages', () => {
    const { warnings, warn } = collect();
    const html = renderSite(VALID, { config: launched, images: withBadges('en', 'tr'), warn });
    for (const [lang, text] of Object.entries(HOME)) {
      const page = html.get(text.path);
      const link = page.match(
        /<div class="store-badges"><a class="app-store-badge" style="padding:12px;margin-left:-12px" href="([^"]+)">(<img [^>]+>)<\/a><\/div>/,
      );
      assert.ok(link, lang);
      assert.equal(link[1], APP_STORE_URL);
      const badge = attributes(link[2]);
      assert.equal(badge.alt, text.badgeAlt);
      assert.equal(badge.height, '48');
      assert.equal(badge.width, '144');
      const target = posix.normalize(posix.join(posix.dirname(text.path), badge.src));
      assert.equal(target, CONFIG.badges[lang]);
      assert.ok(html.has(target));
      assert.ok(!page.includes('class="availability"'), lang);
    }
    assert.deepEqual(warnings, []);
  });

  it('copies the badge unmodified', () => {
    const html = renderSite(VALID, { config: launched, images: withBadges('en', 'tr') });
    assert.equal(html.get('img/badges/app-store-en.svg').toString('utf8'), BADGE_SVG);
  });

  it('a missing badge: the availability line for that language only, and a warning', () => {
    const { warnings, warn } = collect();
    const html = renderSite(VALID, { config: launched, images: withBadges('en'), warn });
    assert.ok(html.get('index.html').includes('class="app-store-badge"'));
    assert.ok(html.get('tr/index.html').includes('<p class="availability">'));
    assert.ok(!html.get('tr/index.html').includes('apps.apple.com'));
    assert.equal(warnings.length, 1);
    assert.match(warnings[0], /app-store-tr\.svg/);
  });

  it('a badge without a size: the availability line, and a warning', () => {
    const { warnings, warn } = collect();
    const all = withBadges('tr');
    all.set(CONFIG.badges.en, Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>'));
    const html = renderSite(VALID, { config: launched, images: all, warn });
    assert.ok(html.get('index.html').includes('<p class="availability">'));
    assert.ok(html.get('tr/index.html').includes('class="app-store-badge"'));
    assert.match(warnings.join(' '), /app-store-en\.svg has no size/);
  });

  it('main prints the warning and still builds', () => {
    withTempRoot((root) => {
      writeFileSync(join(root, 'identity.json'), JSON.stringify(VALID));
      const configPath = join(root, 'site.config.json');
      writeFileSync(
        configPath,
        JSON.stringify({
          appStoreUrl: APP_STORE_URL,
          badges: { en: 'img/badges/none-en.svg', tr: 'img/badges/none-tr.svg' },
          playStoreUrl: null,
          playBadges: CONFIG.playBadges,
          copyrightYear: '2026',
        }),
      );
      const { lines, options } = silent();
      assert.equal(main([], { root, configPath, ...options }), 0);
      assert.equal(lines.filter((line) => line.startsWith('Warning: No App Store badge')).length, 2);
      assert.ok(readFileSync(join(root, 'docs', 'index.html'), 'utf8').includes('class="availability"'));
    });
  });

  it('the width follows the badge, from width and height or from the viewBox', () => {
    assert.equal(badgeWidth(BADGE_SVG), 144);
    assert.equal(badgeWidth('<svg viewBox="0 0 108.85 40" xmlns="http://www.w3.org/2000/svg">'), 131);
    assert.equal(badgeWidth('<svg width="120px" height="40px">'), 144);
    assert.equal(badgeWidth('<svg stroke-width="2">'), null);
    assert.equal(badgeWidth('not an svg'), null);
  });
});

describe('site.config.json', () => {
  it('as committed: the live App Store and Google Play links, the badge paths, and the Google Play badge shown', () => {
    assert.deepEqual(CONFIG, {
      appStoreUrl: LIVE_URL,
      badges: { en: 'img/badges/app-store-en.svg', tr: 'img/badges/app-store-tr.svg' },
      playStoreUrl: LIVE_PLAY_URL,
      playBadges: { en: 'img/badges/google-play-en.png', tr: 'img/badges/google-play-tr.png' },
      showGooglePlay: true,
      copyrightYear: CONFIG.copyrightYear, // the year itself: year.test.mjs
    });
    assert.deepEqual(loadConfig(join(ROOT, 'site.config.json')), { config: CONFIG });
  });

  it('accepts both states of each link: none yet (null) and a live link', () => {
    assert.deepEqual(validateConfig(prelaunch), []);
    assert.deepEqual(validateConfig({ ...CONFIG, appStoreUrl: LIVE_URL }), []);
    assert.deepEqual(validateConfig({ ...CONFIG, playStoreUrl: null }), []);
    assert.deepEqual(validateConfig({ ...CONFIG, appStoreUrl: null }), []);
  });

  it('"showGooglePlay": true, false or left out', () => {
    const { showGooglePlay, ...without } = CONFIG;
    assert.equal(showGooglePlay, true);
    for (const config of [CONFIG, { ...CONFIG, showGooglePlay: false }, without]) assert.deepEqual(validateConfig(config), []);
  });

  for (const value of ['false', 'true', 0, 1, null, {}]) {
    it(`refuses "showGooglePlay": ${JSON.stringify(value)}`, () => {
      assert.deepEqual(validateConfig({ ...CONFIG, showGooglePlay: value }), ['"showGooglePlay" must be true or false.']);
      assert.throws(() => renderSite(VALID, { config: { ...CONFIG, showGooglePlay: value } }), /showGooglePlay/);
    });
  }

  for (const url of [
    LIVE_PLAY_URL,
    'https://play.google.com/store/apps/details?id=com.example.app&hl=tr',
    'https://play.google.com/store/apps/details?hl=en&id=com.example.app',
  ]) {
    it(`accepts the Google Play link ${url}`, () => {
      assert.ok(isPlayStoreUrl(url));
      assert.deepEqual(validateConfig({ ...CONFIG, playStoreUrl: url }), []);
    });
  }

  for (const url of [
    '',
    'http://play.google.com/store/apps/details?id=com.example.app',
    'https://play.google.com/store/apps/details?',
    'https://play.google.com/store/apps/details?id=',
    'https://play.google.com/store/apps/details?id=noDot',
    'https://play.google.com/store/apps/details?id=com.example.app&id=com.other.app',
    'https://play.google.com/store/apps/details?id=com.example.app&referrer=x',
    'https://play.google.com/store/apps/details?id=com.example.app#top',
    'https://play.google.com/store/apps/details/x?id=com.example.app',
    'https://play.google.com/store/apps/dev?id=123',
    'https://play.google.com.evil.example/store/apps/details?id=com.example.app',
    'https://user@play.google.com/store/apps/details?id=com.example.app',
    'https://play.google.com:8443/store/apps/details?id=com.example.app',
    'https://play.google.com/store/apps/details?id=com.example.app" onclick="x',
    "https://play.google.com/store/apps/details?id=com.example.app'><script>",
    'https://play.google.com/store/apps/details?id=com.example%2Eapp%3Cx',
    'javascript:alert(1)',
    LIVE_URL,
    42,
    {},
  ]) {
    it(`refuses the Google Play link ${JSON.stringify(url)}`, () => {
      assert.equal(isPlayStoreUrl(url), false);
      const problems = validateConfig({ ...CONFIG, playStoreUrl: url });
      assert.ok(problems.some((problem) => problem.includes('playStoreUrl')));
      assert.throws(() => renderSite(VALID, { config: { ...CONFIG, playStoreUrl: url } }), /playStoreUrl/);
    });
  }

  for (const url of [
    APP_STORE_URL,
    'https://apps.apple.com/tr/app/on-off/id1234567890',
    'https://apps.apple.com/app/id1234567890?l=en',
  ]) {
    it(`accepts ${url}`, () => {
      assert.ok(isAppStoreUrl(url));
      assert.deepEqual(validateConfig({ ...CONFIG, appStoreUrl: url }), []);
    });
  }

  for (const url of [
    '',
    ' ',
    'http://apps.apple.com/app/id1',
    'https://apps.apple.com/',
    'https://apps.apple.com.evil.example/app/id1',
    'https://evil.example/https://apps.apple.com/app/id1',
    'https://user@apps.apple.com/app/id1',
    'https://apps.apple.com:8443/app/id1',
    'https://apps.apple.com/app/id1" onclick="x',
    "https://apps.apple.com/app/id1'><script>",
    'https://apps.apple.com/app/id 1',
    'javascript:alert(1)',
    'apps.apple.com/app/id1',
    42,
    false,
    {},
  ]) {
    it(`refuses the App Store link ${JSON.stringify(url)}`, () => {
      assert.equal(isAppStoreUrl(url), false);
      const problems = validateConfig({ ...CONFIG, appStoreUrl: url });
      assert.ok(problems.some((problem) => problem.includes('appStoreUrl')));
      assert.throws(() => renderSite(VALID, { config: { ...CONFIG, appStoreUrl: url } }), /appStoreUrl/);
    });
  }

  it('refuses a missing link, bad badge paths, unknown settings and a file that is no object', () => {
    const { appStoreUrl, ...noUrl } = CONFIG;
    const has = (config, word) => validateConfig(config).some((problem) => problem.includes(word));
    assert.ok(has(noUrl, 'appStoreUrl'));
    assert.ok(has({ ...CONFIG, badges: { en: '../secret.svg', tr: CONFIG.badges.tr } }, 'badges.en'));
    assert.ok(has({ ...CONFIG, badges: { en: CONFIG.badges.en } }, 'badges.tr'));
    assert.ok(has({ ...CONFIG, badges: null }, 'badges'));
    assert.ok(has({ ...CONFIG, appstoreUrl: APP_STORE_URL }, 'appstoreUrl'));
    const { playStoreUrl, ...noPlayUrl } = CONFIG;
    assert.ok(has(noPlayUrl, 'playStoreUrl'));
    const { playBadges, ...noPlayBadges } = CONFIG;
    assert.ok(has(noPlayBadges, 'playBadges'));
    assert.ok(has({ ...CONFIG, playBadges: { en: 'img/badges/google-play-en.svg', tr: CONFIG.playBadges.tr } }, 'playBadges.en'));
    assert.ok(has({ ...CONFIG, playBadges: { en: CONFIG.playBadges.en, tr: '../google-play-tr.png' } }, 'playBadges.tr'));
    assert.ok(has({ ...CONFIG, playBadges: [] }, 'playBadges'));
    assert.deepEqual(validateConfig([]), ['site.config.json must be a JSON object.']);
  });

  it('main refuses a bad config, exit code 1, and writes nothing', () => {
    withTempRoot((root) => {
      writeFileSync(join(root, 'identity.json'), JSON.stringify(VALID));
      const configPath = join(root, 'site.config.json');
      for (const content of [
        '{ nope',
        JSON.stringify({ ...CONFIG, appStoreUrl: 'https://example.com/app' }),
      ]) {
        writeFileSync(configPath, content);
        const { lines, options } = silent();
        assert.equal(main([], { root, configPath, ...options }), 1);
        assert.match(lines.join('\n'), /Build refused/);
        assert.ok(!existsSync(join(root, 'docs')));
      }
    });
  });

  it('main refuses a missing config', () => {
    withTempRoot((root) => {
      writeFileSync(join(root, 'identity.json'), JSON.stringify(VALID));
      const { lines, options } = silent();
      assert.equal(main([], { root, configPath: join(root, 'none.json'), ...options }), 1);
      assert.match(lines.join('\n'), /site\.config\.json not found/);
    });
  });
});

describe('images', () => {
  const htmlFiles = [...site].filter(([path]) => path.endsWith('.html'));
  const resolveFrom = (from, href) =>
    href.startsWith('/onandoff-site/')
      ? href.slice('/onandoff-site/'.length)
      : posix.normalize(posix.join(posix.dirname(from), href));

  it('the source images are in the output, unchanged', () => {
    const source = readImages();
    assert.deepEqual([...source.keys()].sort(), [...IMAGES].sort());
    for (const [path, bytes] of source) {
      assert.ok(Buffer.isBuffer(site.get(path)), path);
      assert.ok(site.get(path).equals(bytes), path);
    }
  });

  it('the icon is 1024 by 1024, the screenshots 520 by 1127 (2x the shown width), all PNG', () => {
    const size = (path) => {
      const bytes = site.get(path);
      assert.equal(bytes.toString('latin1', 1, 4), 'PNG', path);
      return [bytes.readUInt32BE(16), bytes.readUInt32BE(20)];
    };
    assert.deepEqual(size('img/app-icon.png'), [1024, 1024]);
    for (const path of IMAGES.filter((image) => image.includes('shot-'))) {
      assert.deepEqual(size(path), [520, 1127], path);
    }
  });

  it('the width and height of each screen are those of its file (540 wide, 2x the 240 px it is shown at)', () => {
    let count = 0;
    for (const path of ['index.html', 'tr/index.html']) {
      for (const shot of images(site.get(path)).filter(({ src }) => src.includes('/onandoff/'))) {
        const bytes = site.get(posix.normalize(posix.join(posix.dirname(path), shot.src)));
        assert.deepEqual([Number(shot.width), Number(shot.height)], [bytes.readUInt32BE(16), bytes.readUInt32BE(20)], shot.src);
        assert.ok(bytes.readUInt32BE(16) >= 2 * 240, shot.src);
        count += 1;
      }
    }
    assert.equal(count, 8);
  });

  it('the v1.1 screens are the studio files, byte for byte (when the studio repository is next to this one)', (t) => {
    const studio = join(ROOT, '..', 'aykutacarer.github.io', 'src', 'img', 'onandoff');
    if (!existsSync(studio)) return t.skip('../aykutacarer.github.io is not here');
    for (const path of IMAGES.filter((image) => image.startsWith('img/onandoff/'))) {
      const file = path.slice('img/onandoff/'.length);
      assert.ok(readFileSync(join(studio, file)).equals(site.get(path)), path);
    }
  });

  for (const [path, html] of htmlFiles) {
    it(`${path}: every referenced image exists in the output`, () => {
      const refs = [
        ...[...html.matchAll(/<img [^>]*src="([^"]+)"/g)].map(([, src]) => src),
        ...[...html.matchAll(/<link rel="(?:icon|apple-touch-icon)"[^>]* href="([^"]+)"/g)].map(
          ([, href]) => href,
        ),
      ];
      assert.ok(refs.length >= 2, path);
      for (const ref of refs) {
        assert.ok(site.has(resolveFrom(path, ref)), `${ref} -> ${resolveFrom(path, ref)}`);
      }
    });

    it(`${path}: every image has alt text, width and height; only decoration has an empty one`, () => {
      const decorative = ['site-mark', 'footer-mark', 'app-icon stage-icon'];
      for (const image of images(html)) {
        assert.ok(image.alt !== undefined, image.src);
        if (image.alt === '') {
          // The studio's mark next to its name, the app icon next to its name, the hero's screen
          // (repeated with its alt text in the showcase).
          const heroScreen = html.includes(`<div class="stage-screen" aria-hidden="true"><img src="${image.src}"`);
          assert.ok(decorative.includes(image.class) || heroScreen, image.src);
        } else {
          assert.ok(image.alt.trim() !== '', image.src);
        }
        assert.match(image.width ?? '', /^\d+$/, image.src);
        assert.match(image.height ?? '', /^\d+$/, image.src);
      }
    });

    it(`${path}: favicon, touch icon and theme colors`, () => {
      assert.match(html, /<link rel="icon" type="image\/png" href="[^"]*img\/app-icon\.png">/);
      assert.match(html, /<link rel="apple-touch-icon" href="[^"]*img\/app-icon\.png">/);
      assert.ok(
        html.includes('<meta name="theme-color" media="(prefers-color-scheme: light)" content="#FBF8F3">'),
      );
      assert.ok(
        html.includes('<meta name="theme-color" media="(prefers-color-scheme: dark)" content="#101A29">'),
      );
    });
  }

  it('the launched badge exists in the output too', () => {
    const launchedSite = renderSite(VALID, { config: launched, images: withBadges('en', 'tr') });
    for (const path of ['index.html', 'tr/index.html']) {
      const html = launchedSite.get(path);
      for (const [, src] of html.matchAll(/<img [^>]*src="([^"]+)"/g)) {
        assert.ok(launchedSite.has(resolveFrom(path, src)), src);
      }
    }
  });
});

describe('external addresses', () => {
  // Links the user may follow from the legal pages. Nothing is loaded from anywhere but the site.
  const LEGAL_LINK_HOSTS = [
    'www.apple.com',
    'reportaproblem.apple.com',
    'docs.github.com',
    'datenschutz.hessen.de',
    'policies.google.com',
    'support.google.com',
  ];

  const externalUrls = (html) =>
    [...html.matchAll(/(?:https?:)?\/\/[^\s"'<>)]+/g)].map(([url]) => url);

  const STORE_HOSTS = ['apps.apple.com', 'play.google.com'];
  // The studio's header and footer: its home, the other app, its profiles. Links only, on every page.
  const CHROME_URLS = [
    'https://quiettapstudio.com/',
    'https://quiettapstudio.com/tr/',
    'https://quiettapstudio.com/breastfeed-button/',
    'https://quiettapstudio.com/tr/breastfeed-button/',
    'https://www.instagram.com/quiettapstudio/',
    'https://www.tiktok.com/@quiet.tap.studio',
    'https://x.com/quiettapstudio',
    'https://www.facebook.com/profile.php?id=61597666083852',
  ];

  const check = (files, allowStores) => {
    let count = 0;
    for (const [path, html] of files) {
      if (!path.endsWith('.html')) continue;
      const isHome = path === 'index.html' || path === 'tr/index.html';
      for (const url of externalUrls(html)) {
        count += 1;
        // The page's own address and the site's own share image, by absolute URL, on every page.
        if (url === `${SITE_URL}${path.replace(/index\.html$/, '')}`) {
          assert.ok(html.includes(`<link rel="canonical" href="${url}">`), `${path}: ${url}`);
          assert.ok(html.includes(`<meta property="og:url" content="${url}">`), `${path}: ${url}`);
          continue;
        }
        if (url.startsWith(SITE_URL)) {
          assert.ok(html.includes(`<meta property="og:image" content="${url}">`), `${path}: ${url}`);
          assert.ok(html.includes(`<meta name="twitter:image" content="${url}">`), `${path}: ${url}`);
          continue;
        }
        if (CHROME_URLS.includes(decode(url))) {
          assert.ok(html.includes(`href="${url}"`), `${path}: ${url}`);
          continue;
        }
        const { protocol, hostname } = new URL(url.startsWith('//') ? `https:${url}` : url);
        assert.equal(protocol, 'https:', `${path}: ${url}`);
        // Only as a link to follow.
        assert.ok(html.includes(`href="${url}"`), `${path}: ${url}`);
        if (STORE_HOSTS.includes(hostname)) {
          assert.ok(allowStores && isHome, `${path}: ${url}`);
          continue;
        }
        assert.ok(!isHome, `${path}: ${url}`);
        assert.ok(LEGAL_LINK_HOSTS.includes(hostname), `${path}: ${url}`);
      }
    }
    return count;
  };

  it('before launch, none on the home pages but the share image; only the known links on legal pages', () => {
    assert.ok(check(prelaunchSite, false) > 0);
  });

  it('with showGooglePlay false, the live App Store link on the home pages only, and no Google Play link', () => {
    assert.ok(check(hiddenSite, true) > 0);
    for (const path of ['index.html', 'tr/index.html']) {
      assert.ok(hiddenSite.get(path).includes(`href="${LIVE_URL}"`), path);
    }
    for (const [path, html] of hiddenSite) {
      if (path.endsWith('.html')) assert.ok(!html.includes('play.google.com'), path);
    }
  });

  it('as committed, the live App Store and Google Play links on the home pages only', () => {
    assert.ok(check(playSite, true) > 0);
    for (const { path, playUrl } of Object.values(HOME)) {
      assert.ok(playSite.get(path).includes(`href="${LIVE_URL}"`), path);
      assert.ok(playSite.get(path).includes(`href="${escapeHtml(playUrl)}"`), path);
    }
  });

  it('once launched, the App Store link appears on the home pages only', () => {
    check(renderSite(VALID, { config: launched, images: withBadges('en', 'tr') }), true);
  });

  it('mailto is the only other scheme', () => {
    for (const [path, html] of site) {
      if (!path.endsWith('.html')) continue;
      for (const [, href] of html.matchAll(/\shref="([^"]+)"/g)) {
        const scheme = href.match(/^([a-z][\w+.-]*):/i)?.[1];
        assert.ok(scheme === undefined || scheme === 'https' || scheme === 'mailto', `${path}: ${href}`);
      }
    }
  });
});

describe('Android on the legal and support pages', () => {
  const APPLE_PRIVACY = 'https://www.apple.com/legal/privacy/';
  const GOOGLE_PRIVACY = 'https://policies.google.com/privacy';
  const APPLE_REFUND = 'https://reportaproblem.apple.com';
  const GOOGLE_REFUND = 'https://support.google.com/googleplay/answer/2479637';
  const DATE = {
    en: 'Effective date: 9 November 2026 · Version 1.1',
    tr: 'Yürürlük tarihi: 9 Kasım 2026 · Sürüm 1.1',
  };
  const langOf = (path) => (path.startsWith('tr/') ? 'tr' : 'en');

  /** The markup under an h2, up to the next h2; the heading may carry a number such as "3.". */
  const sectionHtml = (html, heading) => {
    const parts = mainOf(html).split(/(?=<h2\b)/);
    const part = parts.find((candidate) => {
      const match = candidate.match(/^<h2\b[^>]*>([\s\S]*?)<\/h2>/);
      return match && textOf(match[1]).replace(/^\d+\.\s*/, '') === heading;
    });
    assert.ok(part, `h2 "${heading}"`);
    return part.replace(/^<h2\b[^>]*>[\s\S]*?<\/h2>/, '');
  };

  /** The text of sectionHtml. Links are inline: drop their tags without the space textOf puts in. */
  const section = (html, heading) => textOf(sectionHtml(html, heading).replace(/<\/?a\b[^>]*>/g, ''));

  const hasLink = (html, url, text = url) =>
    [...mainOf(html).matchAll(/<a href="([^"]+)">([\s\S]*?)<\/a>/g)].some(
      ([, href, inner]) => href === url && textOf(inner) === text,
    );

  const PRIVACY = {
    'privacy/index.html': [
      ['Platforms', 'On & Off is available for iPhone (App Store) and Android (Google Play). This policy applies to both.'],
      [
        'Where your data is stored',
        "Your calendars, shifts and notes are stored only on your device. On iPhone they are included in your iCloud or computer backup if you use one. On Android they are included in your device's Google backup if backup is turned on. We have no server and cannot access your data.",
      ],
      [
        'Purchases',
        "On & Off Pro is sold through the App Store (Apple) or Google Play (Google). The store processes your payment and tells the app whether you own Pro. We never receive your payment details, your name or your e-mail address. Apple's or Google's privacy policy applies to the purchase.",
      ],
      [
        'Permissions on Android',
        'The Android app asks for no permissions. It uses internet access only to communicate with Google Play for purchases and to open links you tap.',
      ],
      [
        'Statistics and crash reports from Apple and Google',
        'If you have chosen to share usage and diagnostic data with Apple or Google, they may give us aggregated, anonymous statistics such as crash rates. We cannot identify you from them.',
      ],
      [
        'Deleting your data',
        'Use Settings › Delete all data in the app, or uninstall the app. Copies in your device backup (iCloud or Google) are managed by Apple or Google according to your backup settings.',
      ],
    ],
    'tr/privacy/index.html': [
      ['Platformlar', 'On & Off, iPhone (App Store) ve Android (Google Play) için kullanılabilir. Bu politika ikisi için de geçerlidir.'],
      [
        'Verilerin nerede saklanır',
        "Takvimlerin, vardiyaların ve notların yalnızca cihazında saklanır. iPhone'da, kullanıyorsan iCloud ya da bilgisayar yedeğine dahildir. Android'de, yedekleme açıksa cihazının Google yedeğine dahildir. Sunucumuz yoktur ve verilerine erişemeyiz.",
      ],
      [
        'Satın almalar',
        "On & Off Pro, App Store (Apple) ya da Google Play (Google) üzerinden satılır. Ödemeni mağaza işler ve uygulamaya Pro'ya sahip olup olmadığını bildirir. Ödeme bilgilerini, adını ya da e-posta adresini hiçbir zaman almayız. Satın alma için Apple'ın ya da Google'ın gizlilik politikası geçerlidir.",
      ],
      [
        "Android'de izinler",
        'Android uygulaması hiçbir izin istemez. İnternet erişimini yalnızca satın almalar için Google Play ile iletişim kurmak ve dokunduğun bağlantıları açmak için kullanır.',
      ],
      [
        "Apple ve Google'dan gelen istatistikler ve çökme raporları",
        'Kullanım ve tanılama verilerini Apple ya da Google ile paylaşmayı seçtiysen, bize çökme oranları gibi toplu ve anonim istatistikler sunabilirler. Bunlardan seni tanımlayamayız.',
      ],
      [
        'Verilerini silme',
        "Uygulamada Ayarlar › Tüm verileri sil'i kullan ya da uygulamayı kaldır. Cihaz yedeğindeki kopyalar (iCloud ya da Google), yedekleme ayarlarına göre Apple ya da Google tarafından yönetilir.",
      ],
    ],
  };

  const TERMS = {
    'terms/index.html': [
      [
        'Purchases',
        "Pro is a one-time in-app purchase through the App Store or Google Play. The store's terms apply to payment and refunds. Family Sharing is available only on the App Store. A purchase on one store does not carry over to the other.",
      ],
      [
        'Refunds',
        "Request refunds from Apple (reportaproblem.apple.com) or Google Play (see Google Play's refund help: https://support.google.com/googleplay/answer/2479637).",
      ],
      ['Refunds', 'Your statutory consumer rights remain unaffected.'],
    ],
    'tr/terms/index.html': [
      [
        'Satın almalar',
        "Pro, App Store ya da Google Play üzerinden yapılan tek seferlik bir uygulama içi satın almadır. Ödeme ve iadeler için mağazanın şartları geçerlidir. Aile Paylaşımı yalnızca App Store'da kullanılabilir. Bir mağazadaki satın alma diğerine aktarılmaz.",
      ],
      [
        'İadeler',
        "İade taleplerini Apple'a (reportaproblem.apple.com) ya da Google Play'e ilet (Google Play iade yardımı: https://support.google.com/googleplay/answer/2479637).",
      ],
      ['İadeler', 'Yasal tüketici hakların saklıdır.'],
    ],
  };

  const SUPPORT = {
    'support/index.html': {
      iphone: 'Quick answers: iPhone',
      android: 'Quick answers: Android',
      iphoneQuestion: 'How do I move to a new iPhone?',
      answers: [
        [
          'Where is my data stored?',
          "Only on this device. There is no account and no server. If backup is turned on, your data is included in your device's Google backup.",
        ],
        [
          'How do I move to a new device?',
          'Set up your new device with the same Google account and restore its backup; your calendars come with it. To get Pro back, tap Restore Purchase in Settings.',
        ],
        [
          'How do I add the widget?',
          'The widget is part of Pro. Touch and hold an empty spot on your home screen, tap Widgets, find On & Off and add it. If it shows old data, open the app once; the widget then updates by itself.',
        ],
        [
          'Is Pro a subscription?',
          'No. Pro is a one-time purchase. After reinstalling the app, tap Restore Purchase.',
        ],
        [
          'Does Pro bought on iPhone work on Android?',
          'No. App Store and Google Play purchases are separate, and the app has no account to link them.',
        ],
      ],
    },
    'tr/support/index.html': {
      iphone: 'Kısa cevaplar: iPhone',
      android: 'Kısa cevaplar: Android',
      iphoneQuestion: "Yeni bir iPhone'a nasıl geçerim?",
      answers: [
        [
          'Verilerim nerede saklanıyor?',
          'Yalnızca bu cihazda. Hesap ve sunucu yok. Yedekleme açıksa verilerin cihazının Google yedeğine dahildir.',
        ],
        [
          'Yeni bir cihaza nasıl geçerim?',
          "Yeni cihazını aynı Google hesabıyla kur ve yedeğini geri yükle; takvimlerin de gelir. Pro'yu geri almak için Ayarlar'da Satın Alımı Geri Yükle'ye dokun.",
        ],
        [
          "Widget'ı nasıl eklerim?",
          "Widget Pro'ya dahildir. Ana ekranında boş bir yere basılı tut, Widget'lar'a dokun, On & Off'u bul ve ekle. Eski bilgi gösterirse uygulamayı bir kez aç; widget sonra kendiliğinden güncellenir.",
        ],
        [
          'Pro bir abonelik mi?',
          "Hayır. Pro tek seferlik bir satın almadır. Uygulamayı yeniden yükledikten sonra Satın Alımı Geri Yükle'ye dokun.",
        ],
        [
          "iPhone'da aldığım Pro Android'de geçerli mi?",
          'Hayır. App Store ve Google Play satın alımları ayrıdır; uygulamada bunları bağlayacak bir hesap yok.',
        ],
      ],
    },
  };

  for (const [path, sections] of Object.entries(PRIVACY)) {
    it(`${path}: has the Android sections with their exact texts`, () => {
      for (const [heading, text] of sections) {
        assert.ok(section(site.get(path), heading).includes(text), heading);
      }
    });

    it(`${path}: links the privacy policies of Apple and Google`, () => {
      assert.ok(hasLink(site.get(path), APPLE_PRIVACY));
      assert.ok(hasLink(site.get(path), GOOGLE_PRIVACY));
    });
  }

  for (const [path, sections] of Object.entries(TERMS)) {
    it(`${path}: has the purchase and refund texts for both stores`, () => {
      for (const [heading, text] of sections) {
        assert.ok(section(site.get(path), heading).includes(text), heading);
      }
    });

    it(`${path}: links the refund pages of Apple and Google Play`, () => {
      assert.ok(hasLink(site.get(path), APPLE_REFUND, 'reportaproblem.apple.com'));
      assert.ok(hasLink(site.get(path), GOOGLE_REFUND));
    });
  }

  for (const path of [...Object.keys(PRIVACY), ...Object.keys(TERMS)]) {
    it(`${path}: has the new effective date`, () => {
      assert.ok(site.get(path).includes(`<p class="meta">${DATE[langOf(path)]}</p>`));
    });
  }

  for (const [path, { iphone, android, iphoneQuestion, answers }] of Object.entries(SUPPORT)) {
    it(`${path}: has an Android part with its answers, after the iPhone part it keeps`, () => {
      const html = site.get(path);
      const androidPart = section(html, android);
      for (const [question, answer] of answers) {
        assert.ok(androidPart.includes(`${question} ${answer}`), question);
      }
      // The questions come in this order, each once, and nothing else is asked there.
      assert.deepEqual(elements(sectionHtml(html, android), 'h3'), answers.map(([q]) => q));
      assert.ok(section(html, iphone).includes(iphoneQuestion));
      assert.ok(mainOf(html).indexOf(`>${iphone}<`) < mainOf(html).indexOf(`>${android}<`));
    });
  }

  it('the home pages name Google only in the Play badge and its link', () => {
    for (const path of ['index.html', 'tr/index.html']) {
      const html = site.get(path).replace(/<a class="play-badge" [^>]*href="https:\/\/play\.google\.com[^>]*><img [^>]+><\/a>/, '');
      assert.ok(!/google/i.test(html), path);
    }
  });
});

// A PNG made for the tests: width × height, colour type, bit depth, the rows already filtered.
const chunk = (type, body) => {
  const head = Buffer.alloc(8);
  head.writeUInt32BE(body.length, 0);
  head.write(type, 4, 'latin1');
  // The reader does not check the CRC, so it stays zero.
  return Buffer.concat([head, body, Buffer.alloc(4)]);
};
const makePng = ({ width, height, color, depth = 8, rows, extra = [], interlace = 0 }) => {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = depth;
  header[9] = color;
  header[12] = interlace;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    ...extra,
    chunk('IDAT', deflateSync(Buffer.concat(rows.map((row) => Buffer.from(row))))),
    chunk('IEND', Buffer.alloc(0)),
  ]);
};
// RGBA rows of a 2 px wide image: the alpha of each row, unfiltered.
const rgbaRows = (alphas) => alphas.map((alpha) => [0, 9, 9, 9, alpha, 9, 9, 9, 0]);

describe('the Google Play badge', () => {
  const playOnly = { ...PLAY_ON, appStoreUrl: null };
  const withoutPlay = (...langs) => {
    const all = readImages();
    for (const lang of LANGS) if (!langs.includes(lang)) all.delete(CONFIG.playBadges[lang]);
    return all;
  };

  it('without a Google Play link: no Google Play badge, and no warning', () => {
    const { warnings, warn } = collect();
    const html = renderSite(VALID, { config: { ...CONFIG, playStoreUrl: null }, warn });
    for (const path of ['index.html', 'tr/index.html']) {
      assert.ok(!html.get(path).includes('play.google.com'), path);
      assert.ok(!html.get(path).includes('google-play-'), path);
      assert.equal(html.get(path).match(/class="(app-store|play)-badge"/g).length, 1, path);
    }
    assert.deepEqual(warnings, []);
  });

  it('reads the Turkish badge as printed on it ("İNDİRİN Google Play") on every page that shows it', () => {
    const shown = [];
    for (const [path, html] of site) {
      if (!path.endsWith('.html')) continue;
      for (const [img] of html.matchAll(/<img [^>]*google-play-tr\.png[^>]*>/g)) {
        shown.push(path);
        assert.equal(attributes(img).alt, 'İndirin Google Play', path);
      }
    }
    assert.deepEqual(shown, ['tr/index.html']);
  });

  it('as committed: the App Store badge first, then the Google Play badge, in one row', () => {
    for (const { path, playUrl } of Object.values(HOME)) {
      const store = playSite.get(path).match(/<div class="store-badges">([\s\S]*?)<\/div>/)[1];
      const hrefs = [...store.matchAll(/href="([^"]+)"/g)].map(([, href]) => decode(href));
      assert.deepEqual(hrefs, [LIVE_URL, playUrl], path);
    }
  });

  it('with only the Google Play link: the App Store availability line, then the Google Play badge', () => {
    const { warnings, warn } = collect();
    const html = renderSite(VALID, { config: playOnly, warn });
    for (const [lang, text] of Object.entries(HOME)) {
      const hero = mainOf(html.get(text.path)).split('</section>')[0];
      const area = hero.match(/<div class="store-area"><div class="store-badges">(<a class="play-badge" [^>]*>)<img [^>]+><\/a><\/div>(<p [^>]*>[^<]*<\/p>)<\/div>/);
      assert.ok(area, lang);
      assert.ok(area[1].includes(`href="${escapeHtml(text.playUrl)}"`), lang);
      assert.equal(area[2], `<p class="availability">${escapeHtml(text.availability)}</p>`);
      assert.equal(hero.match(/class="(app-store|play)-badge"/g).length, 1, lang);
    }
    assert.deepEqual(warnings, []);
  });

  it('a missing badge file: that language leaves the badge out, with a warning', () => {
    const { warnings, warn } = collect();
    const html = renderSite(VALID, { config: PLAY_ON, images: withoutPlay('en'), warn });
    assert.ok(html.get('index.html').includes('google-play-en.png'));
    assert.ok(!html.get('tr/index.html').includes('play.google.com'));
    assert.ok(html.get('tr/index.html').includes('app-store-tr.svg'));
    assert.equal(warnings.length, 1);
    assert.match(warnings[0], /No Google Play badge at src\/img\/badges\/google-play-tr\.png/);
  });

  it('a file the build cannot measure: the badge is left out, with a warning', () => {
    const { warnings, warn } = collect();
    const all = readImages();
    all.set(CONFIG.playBadges.en, Buffer.from('not a png'));
    const html = renderSite(VALID, { config: PLAY_ON, images: all, warn });
    assert.ok(!html.get('index.html').includes('play.google.com'));
    assert.ok(html.get('tr/index.html').includes('play.google.com'));
    assert.match(warnings.join(' '), /google-play-en\.png is no PNG the build can measure/);
  });

  it('main prints the warnings and still builds', () => {
    withTempRoot((root) => {
      writeFileSync(join(root, 'identity.json'), JSON.stringify(VALID));
      const configPath = join(root, 'site.config.json');
      writeFileSync(
        configPath,
        JSON.stringify({
          ...PLAY_ON,
          playBadges: { en: 'img/badges/none-en.png', tr: 'img/badges/none-tr.png' },
        }),
      );
      const { lines, options } = silent();
      assert.equal(main([], { root, configPath, ...options }), 0);
      assert.equal(lines.filter((line) => line.startsWith('Warning: No Google Play badge')).length, 2);
      assert.ok(!readFileSync(join(root, 'docs', 'index.html'), 'utf8').includes('play.google.com'));
    });
  });

  it("the committed files are Google's 646 × 250 badges, copied unmodified", () => {
    for (const lang of LANGS) {
      const path = CONFIG.playBadges[lang];
      const source = readFileSync(join(ROOT, 'src', path));
      assert.deepEqual([source.readUInt32BE(16), source.readUInt32BE(20)], [646, 250], path);
      assert.ok(site.get(path).equals(source), path);
    }
  });

  it("the committed files: Google's clear space is transparent rows, measured per language", () => {
    const area = (lang) => pngVisibleRows(readFileSync(join(ROOT, 'src', CONFIG.playBadges[lang])));
    assert.deepEqual(area('en'), { width: 646, height: 250, top: 41, bottom: 209 });
    assert.deepEqual(area('tr'), { width: 646, height: 250, top: 29, bottom: 221 });
  });

  it("keeps the file's proportions, stays above Google's 28 px minimum and rounds up to at least 48 visible", () => {
    for (const lang of LANGS) {
      const png = readFileSync(join(ROOT, 'src', CONFIG.playBadges[lang]));
      const { width, height } = playBadgeSize(png);
      assert.ok(Math.abs(width / height - 646 / 250) < 0.02, lang);
      assert.ok(height >= 28, lang);
    }
    // 60 of 100 rows visible: 48 × 100 / 60 = 80 exactly.
    const exact = makePng({ width: 2, height: 100, color: 6, rows: rgbaRows([...Array(20).fill(0), ...Array(60).fill(255), ...Array(20).fill(0)]) });
    assert.deepEqual(playBadgeSize(exact), { width: 2, height: 80 });
    // 7 of 10 rows: 68.57 rounds up to 69.
    const roundsUp = makePng({ width: 2, height: 10, color: 6, rows: rgbaRows([0, 1, 1, 1, 1, 1, 1, 1, 0, 0]) });
    assert.equal(playBadgeSize(roundsUp).height, 69);
    assert.equal(playBadgeSize(Buffer.from('nope')), null);
  });
});

describe('pngVisibleRows', () => {
  it('RGBA: the first and last row with a pixel that is not fully transparent', () => {
    const png = makePng({ width: 2, height: 5, color: 6, rows: rgbaRows([0, 0, 1, 200, 0]) });
    assert.deepEqual(pngVisibleRows(png), { width: 2, height: 5, top: 2, bottom: 4 });
  });

  it('undoes the five row filters', () => {
    // Every row stores alpha 0 in pixel 1 and 255 in pixel 2 through a different filter, except
    // row 0 which is all transparent: a wrong filter leaves a visible pixel or loses one.
    const rows = [
      [0, 0, 0, 0, 0, 0, 0, 0, 0], // none
      [1, 0, 0, 0, 0, 0, 0, 0, 255], // sub: pixel 2 = pixel 1 + 255
      [2, 0, 0, 0, 0, 0, 0, 0, 0], // up: same as the row above
      [3, 0, 0, 0, 0, 0, 0, 0, 128], // average: 128 + floor((0 + 255) / 2) = 255
      [4, 0, 0, 0, 0, 0, 0, 0, 0], // paeth: 255 from above
    ];
    assert.deepEqual(pngVisibleRows(makePng({ width: 2, height: 5, color: 6, rows })), {
      width: 2,
      height: 5,
      top: 1,
      bottom: 5,
    });
    const transparentAfterFilters = [
      [0, 0, 0, 0, 0, 0, 0, 0, 0],
      [3, 0, 0, 0, 0, 0, 0, 0, 0],
      [4, 0, 0, 0, 0, 0, 0, 0, 0],
    ];
    assert.equal(pngVisibleRows(makePng({ width: 2, height: 3, color: 6, rows: transparentAfterFilters })), null);
  });

  it('palette: the alpha of each index from tRNS, opaque past its end, at 1 and 8 bits', () => {
    const tRNS = chunk('tRNS', Buffer.from([0]));
    const PLTE = chunk('PLTE', Buffer.alloc(6));
    // 8 bits: index 0 is transparent, index 1 has no tRNS entry, so it is opaque.
    const eight = makePng({ width: 2, height: 4, color: 3, extra: [PLTE, tRNS], rows: [[0, 0, 0], [0, 0, 1], [0, 1, 0], [0, 0, 0]] });
    assert.deepEqual(pngVisibleRows(eight), { width: 2, height: 4, top: 1, bottom: 3 });
    // 1 bit: 9 pixels in two bytes; only the 9th pixel of row 1 is index 1.
    const one = makePng({ width: 9, height: 3, color: 3, depth: 1, extra: [PLTE, tRNS], rows: [[0, 0, 0], [0, 0, 0x80], [0, 0, 0]] });
    assert.deepEqual(pngVisibleRows(one), { width: 9, height: 3, top: 1, bottom: 2 });
  });

  it('grey with alpha, and opaque grey or RGB without tRNS', () => {
    const greyAlpha = makePng({ width: 1, height: 3, color: 4, rows: [[0, 9, 0], [0, 9, 0], [0, 9, 7]] });
    assert.deepEqual(pngVisibleRows(greyAlpha), { width: 1, height: 3, top: 2, bottom: 3 });
    const rgb = makePng({ width: 1, height: 2, color: 2, rows: [[0, 1, 2, 3], [0, 1, 2, 3]] });
    assert.deepEqual(pngVisibleRows(rgb), { width: 1, height: 2, top: 0, bottom: 2 });
  });

  it('null for what it does not read', () => {
    const rows = rgbaRows([255]);
    for (const png of [
      Buffer.from('not a png'),
      'a string',
      makePng({ width: 2, height: 1, color: 6, rows, interlace: 1 }),
      makePng({ width: 2, height: 1, color: 6, depth: 16, rows }),
      makePng({ width: 2, height: 1, color: 5, rows }),
      makePng({ width: 1, height: 1, color: 2, rows: [[0, 1, 2, 3]], extra: [chunk('tRNS', Buffer.alloc(6))] }),
      makePng({ width: 2, height: 1, color: 6, rows: [[5, 0, 0, 0, 255, 0, 0, 0, 255]] }),
      makePng({ width: 2, height: 2, color: 6, rows }),
      makePng({ width: 0, height: 1, color: 6, rows: [[0]] }),
      Buffer.concat([makePng({ width: 2, height: 1, color: 6, rows }).subarray(0, 8), chunk('IEND', Buffer.alloc(0))]),
    ]) {
      assert.equal(pngVisibleRows(png), null);
    }
    const truncated = makePng({ width: 2, height: 1, color: 6, rows });
    assert.equal(pngVisibleRows(truncated.subarray(0, 40)), null);
    const brokenData = makePng({ width: 2, height: 1, color: 6, rows });
    const idat = brokenData.indexOf('IDAT');
    brokenData.fill(0xff, idat + 4, idat + 8);
    assert.equal(pngVisibleRows(brokenData), null);
  });
});
