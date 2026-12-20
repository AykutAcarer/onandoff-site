// The build must not depend on the date: the footer year comes from "copyrightYear" in
// site.config.json, so a build on 1 January writes the same docs/ as one on 31 December.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { describe, it, mock } from 'node:test';
import { fileURLToPath } from 'node:url';

import { loadConfig, renderSite, validateConfig } from '../build.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const EXAMPLE = JSON.parse(readFileSync(join(ROOT, 'identity.example.json'), 'utf8'));
const { config } = loadConfig();

/** Renders the site as the build does, with the clock set to `iso`. */
function renderAt(iso, siteConfig = config) {
  mock.timers.enable({ apis: ['Date'], now: Date.parse(iso) });
  try {
    assert.equal(new Date().toISOString(), new Date(iso).toISOString(), 'the clock is faked');
    return renderSite(EXAMPLE, { config: siteConfig });
  } finally {
    mock.timers.reset();
  }
}

const bytes = (content) => (typeof content === 'string' ? Buffer.from(content, 'utf8') : Buffer.from(content));
const html = (site) => [...site].filter(([path]) => path.endsWith('.html'));

describe('copyright year', () => {
  it('builds the same files, byte for byte, whatever the date', () => {
    const reference = renderAt('2026-12-31T23:59:59Z');
    for (const iso of ['2027-01-01T00:00:01Z', '2031-06-15T12:00:00Z', '1999-01-01T00:00:00Z']) {
      const other = renderAt(iso);
      assert.deepEqual([...other.keys()], [...reference.keys()], iso);
      const differing = [...reference].filter(([path, content]) => !bytes(content).equals(bytes(other.get(path)))).map(([path]) => path);
      assert.deepEqual(differing, [], `files that change with the date (${iso})`);
    }
  });

  it('puts copyrightYear of site.config.json in every footer', () => {
    assert.equal(config.copyrightYear, '2026');
    const site = renderAt('2031-06-15T12:00:00Z', { ...config, copyrightYear: '2042' });
    for (const [path, page] of html(site)) {
      assert.match(page, /<p class="copyright">© 2042 /, path);
      assert.ok(!page.includes('© 2031'), path);
    }
  });

  it('accepts only a four-digit year in quotes', () => {
    assert.deepEqual(validateConfig(config), []);
    for (const value of ['2026', '2030']) assert.deepEqual(validateConfig({ ...config, copyrightYear: value }), [], value);
    for (const value of [2026, '26', '2026 ', 'MMXXVI', null, undefined]) {
      assert.deepEqual(validateConfig({ ...config, copyrightYear: value }), ['"copyrightYear" must be a year in quotes, like "2026".'], String(value));
    }
  });
});
