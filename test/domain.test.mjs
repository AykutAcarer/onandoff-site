// The custom domain quiettapstudio.com: the studio's user site carries it (its CNAME), and this
// project site is served under it at /onandoff-site/. Every absolute URL uses the new domain.
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

import { BREASTFEED_BUTTON, SITE_URL, SOCIAL, STUDIO, renderSite } from '../build.mjs';
import { SNAPSHOT_PAGES } from './content-snapshot.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const EXAMPLE = JSON.parse(readFileSync(join(ROOT, 'identity.example.json'), 'utf8'));
const STUDIO_ORIGIN = 'https://quiettapstudio.com';
const SITE = `${STUDIO_ORIGIN}/onandoff-site/`;

const site = renderSite(EXAMPLE);
const text = (bytes) => (typeof bytes === 'string' ? bytes : bytes.toString('utf8'));
const pages = [...site].filter(([path]) => path.endsWith('.html')).map(([path, bytes]) => [path, text(bytes)]);
// The legal and support texts: their main content is left out of the URL check (their own links).
const mainOf = (page) => page.slice(page.indexOf('<main id="main">'), page.indexOf('</main>') + '</main>'.length);
const outsideText = (path, page) => (SNAPSHOT_PAGES.includes(path) ? page.replace(mainOf(page), '') : page);
const urlsIn = (source) => [...source.matchAll(/(?:https?:)?\/\/[^\s"'<>()]+/g)].map(([url]) => url);
const STORE = /^https:\/\/(apps\.apple\.com|play\.google\.com)\//;
const SOCIAL_URLS = new Set(SOCIAL.map(({ url }) => url.replaceAll('&', '&amp;')));

describe('custom domain', () => {
  it('serves the site at https://quiettapstudio.com/onandoff-site/', () => {
    assert.equal(SITE_URL, SITE);
  });

  it('links the studio and Breastfeed Button on the studio root', () => {
    assert.deepEqual(STUDIO.home, { en: `${STUDIO_ORIGIN}/`, tr: `${STUDIO_ORIGIN}/tr/` });
    assert.deepEqual(BREASTFEED_BUTTON.href, { en: `${STUDIO_ORIGIN}/breastfeed-button/`, tr: `${STUDIO_ORIGIN}/tr/breastfeed-button/` });
  });

  it('starts every absolute URL with the site or the studio root, except stores, social profiles and legal texts', () => {
    let count = 0;
    for (const [path, source] of pages) {
      for (const url of urlsIn(outsideText(path, source))) {
        if (STORE.test(url) || SOCIAL_URLS.has(url)) continue;
        assert.ok(url.startsWith(`${STUDIO_ORIGIN}/`), `${path}: ${url}`);
        count += 1;
      }
    }
    assert.ok(count > 40, `only ${count} URLs checked`);
  });

  it('gives the share images absolute URLs on the site that point to files it serves', () => {
    for (const [path, source] of pages) {
      if (path === '404.html') continue;
      for (const property of ['property="og:image"', 'name="twitter:image"']) {
        const url = source.match(new RegExp(`<meta ${property} content="([^"]*)">`))?.[1];
        assert.ok(url?.startsWith(SITE), `${path} ${property}: ${url}`);
        assert.ok(site.has(url.slice(SITE.length)), `${path}: ${url} is not built`);
      }
    }
  });

  it('gives every page but the 404 page its own address as canonical and og:url, once each', () => {
    const canonicals = (source) => [...source.matchAll(/<link rel="canonical" href="([^"]*)">/g)].map(([, url]) => url);
    const ogUrls = (source) => [...source.matchAll(/<meta property="og:url" content="([^"]*)">/g)].map(([, url]) => url);
    for (const [path, source] of pages) {
      const expected = path === '404.html' ? [] : [`${SITE}${path.replace(/index\.html$/, '')}`];
      assert.deepEqual(canonicals(source), expected, path);
      assert.deepEqual(ogUrls(source), expected, path);
    }
    assert.equal(pages.length, 10);
  });

  it('never names the old domain anywhere, legal texts included', () => {
    for (const [path, source] of pages) assert.ok(!source.includes('aykutacarer.github.io'), path);
  });

  it('has no CNAME: the domain belongs to the studio user site', () => {
    assert.ok(!site.has('CNAME'));
    assert.ok(!existsSync(join(ROOT, 'docs', 'CNAME')));
    assert.ok(!existsSync(join(ROOT, 'src', 'CNAME')));
  });

  it('docs/ is built with the new domain', () => {
    for (const path of ['index.html', 'tr/index.html']) {
      const built = readFileSync(join(ROOT, 'docs', path), 'utf8');
      assert.ok(built.includes(`${SITE}img/og/onandoff-`), path);
      assert.ok(!built.includes('aykutacarer.github.io'), path);
    }
  });
});
