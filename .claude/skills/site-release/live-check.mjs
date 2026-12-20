#!/usr/bin/env node
// Live checks after a release (the same file in both site repositories). Waits until GitHub Pages
// has built HEAD, then checks the live site and prints a Markdown table. Exit 0 when all pass.
//   node .claude/skills/site-release/live-check.mjs [--no-wait]
import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, sep } from 'node:path';

const ROOT = execFileSync('git', ['rev-parse', '--show-toplevel'], { encoding: 'utf8' }).trim();
const NAME = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')).name;
const SITES = {
  'aykutacarer.github.io': {
    repo: 'AykutAcarer/aykutacarer.github.io',
    base: 'https://quiettapstudio.com/',
    old: 'https://aykutacarer.github.io/',
    ids: 'anchors',
    extraIds: {},
    appAds: 'src/app-ads.txt',
    // The addresses the apps link to, and app-ads.txt.
    redirects: ['', 'breastfeed-button/', 'breastfeed-button/privacy/', 'breastfeed-button/support/', 'tr/breastfeed-button/',
      'tr/breastfeed-button/privacy/', 'tr/breastfeed-button/support/', 'impressum/', 'app-ads.txt'],
  },
  'onandoff-site': {
    repo: 'AykutAcarer/onandoff-site',
    base: 'https://quiettapstudio.com/onandoff-site/',
    old: 'https://aykutacarer.github.io/onandoff-site/',
    ids: 'ids',
    // The baseline predates ids on these pages; the footers link to #website.
    extraIds: { 'privacy/index.html': ['website'], 'tr/privacy/index.html': ['website'] },
    appAds: null,
    // The addresses the app links to.
    redirects: ['', 'privacy/', 'terms/', 'support/', 'tr/privacy/', 'tr/terms/', 'tr/support/', 'impressum/'],
  },
};
const site = SITES[NAME];
if (!site) throw new Error(`Unknown site ${NAME}`);

const head = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: ROOT, encoding: 'utf8' }).trim();
const rows = [];
const row = (check, ok, detail) => rows.push({ check, ok, detail });

/* 1. GitHub Pages has built HEAD. */
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
const latestBuild = () =>
  JSON.parse(execFileSync('gh', ['api', `repos/${site.repo}/pages/builds/latest`], { encoding: 'utf8' }));
let build = latestBuild();
const deadline = Date.now() + 10 * 60_000;
while (!process.argv.includes('--no-wait') && !(build.commit === head && ['built', 'errored'].includes(build.status)) && Date.now() < deadline) {
  await sleep(15_000);
  build = latestBuild();
}
row('Pages build', build.commit === head && build.status === 'built', `${build.status}, ${build.commit.slice(0, 7)} (HEAD ${head.slice(0, 7)})`);

/* Fetches with a cache-busting query, so the CDN serves this release. */
const bust = `?release=${head.slice(0, 7)}`;
const get = async (url, redirect = 'follow') => {
  for (let attempt = 1; ; attempt++) {
    try {
      const response = await fetch(url, { redirect });
      return { status: response.status, location: response.headers.get('location'), bytes: Buffer.from(await response.arrayBuffer()) };
    } catch (error) {
      if (attempt === 3) return { status: `error: ${error.cause?.code ?? error.message}`, bytes: Buffer.alloc(0) };
      await sleep(2000);
    }
  }
};
async function pool(items, worker, size = 8) {
  const results = [];
  let next = 0;
  await Promise.all(Array.from({ length: size }, async () => {
    while (next < items.length) {
      const i = next++;
      results[i] = await worker(items[i]);
    }
  }));
  return results;
}

/* 2–3. Every file of docs/ answers 200 with the committed bytes. */
const dirty = execFileSync('git', ['status', '--porcelain', '--', 'docs'], { cwd: ROOT, encoding: 'utf8' }).trim();
const docs = join(ROOT, 'docs');
const paths = readdirSync(docs, { recursive: true, encoding: 'utf8' })
  .filter((name) => statSync(join(docs, name)).isFile())
  .map((name) => name.split(sep).join('/'))
  .filter((path) => !['CNAME', '.nojekyll'].includes(path));
const urlOf = (path) => site.base + path.replace(/(^|\/)index\.html$/, '$1');
const live = new Map();
await pool(paths, async (path) => live.set(path, await get(urlOf(path) + bust)));
const not200 = paths.filter((path) => live.get(path).status !== 200);
row('Pages answer 200', not200.length === 0, `${paths.length - not200.length}/${paths.length}${not200.length ? `; not 200: ${not200.slice(0, 5).map((p) => `${p} (${live.get(p).status})`).join(', ')}` : ''}`);
const differs = paths.filter((path) => live.get(path).status === 200 && !live.get(path).bytes.equals(readFileSync(join(docs, path))));
row('Live bytes = docs/', differs.length === 0 && dirty === '', `${paths.length - not200.length - differs.length}/${paths.length - not200.length} identical${dirty ? '; docs/ has uncommitted changes' : ''}${differs.length ? `; differ: ${differs.slice(0, 5).join(', ')}` : ''}`);

/* 4. Frozen anchors: every id of test/baseline.json (and extraIds) is still on its live page. */
const baseline = JSON.parse(readFileSync(join(ROOT, 'test', 'baseline.json'), 'utf8'));
const anchors = { ...baseline[site.ids] };
for (const [path, ids] of Object.entries(site.extraIds)) anchors[path] = [...new Set([...(anchors[path] ?? []), ...ids])];
const missingIds = [];
let idCount = 0;
await pool(Object.entries(anchors), async ([path, ids]) => {
  const page = live.get(path) ?? (await get(urlOf(path) + bust));
  const html = page.bytes.toString('utf8');
  for (const id of ids) {
    idCount++;
    if (page.status !== 200 || !new RegExp(`\\sid="${id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}"`).test(html)) missingIds.push(`${path}#${id}`);
  }
});
row('Frozen anchors', missingIds.length === 0, `${idCount - missingIds.length}/${idCount} ids on ${Object.keys(anchors).length} pages${missingIds.length ? `; missing: ${missingIds.slice(0, 5).join(', ')}` : ''}`);

/* 5. app-ads.txt byte-identical to the source (AdMob). */
if (site.appAds) {
  const served = await get(`${site.base}app-ads.txt`);
  const source = readFileSync(join(ROOT, site.appAds));
  row('app-ads.txt', served.status === 200 && served.bytes.equals(source), `${served.status}, ${served.bytes.length} bytes, ${served.bytes.equals(source) ? 'byte-identical' : 'DIFFERS'} to ${site.appAds}`);
}

/* 6. The old github.io addresses redirect to the same path in one hop. */
const hops = await pool(site.redirects, async (path) => {
  const first = await get(site.old + path, 'manual');
  const target = site.base + path;
  if (first.status !== 301 || first.location !== target) return `${path || '/'}: ${first.status} → ${first.location}`;
  const second = await get(target, 'manual');
  return second.status === 200 ? null : `${path || '/'}: target ${second.status}`;
});
const badHops = hops.filter(Boolean);
row('github.io redirects', badHops.length === 0, `${site.redirects.length - badHops.length}/${site.redirects.length} one 301 hop, then 200${badHops.length ? `; ${badHops.join('; ')}` : ''}`);

console.log(`Live checks: ${site.base} at ${head.slice(0, 7)}\n`);
console.log('| Check | Result | Detail |\n| --- | --- | --- |');
for (const { check, ok, detail } of rows) console.log(`| ${check} | ${ok ? 'pass' : 'FAIL'} | ${detail.replaceAll('|', '\\|')} |`);
process.exit(rows.every((r) => r.ok) ? 0 : 1);
