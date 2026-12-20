#!/usr/bin/env node
// Checks that the committed docs/ equals a fresh build, without identity.json,
// so it runs in CI. Writes nothing.
//
// The build renders with a stand-in identity whose every value is a unique token. Every file is
// then compared byte for byte, except that in the HTML files each token may stand for any one-line
// text, the same text wherever that field appears. Only the identity values themselves go unchecked
// (the owner's name and address on the legal pages, the contact address in every footer). The
// optional fields (empty in identity.example.json) are tried both filled and empty.
//
//   node scripts/check-docs.mjs     exit 0 when docs/ is current, 1 with the differing files
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadConfig, renderSite } from '../build.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const example = JSON.parse(readFileSync(join(ROOT, 'identity.example.json'), 'utf8'));

const { config, problems } = loadConfig(join(ROOT, 'site.config.json'));
if (problems !== undefined) {
  console.error(`site.config.json: ${problems.join(' ')}`);
  process.exit(1);
}
const render = (identity) => renderSite(identity, { config });
const outputs = [['docs', null]];

/* ---------- The same in both site repositories from here on ---------- */

const fields = Object.keys(example);
const optional = fields.filter((field) => example[field] === '');
const token = (field) => `qtsstub${field.toLowerCase()}x`;
const TOKEN = /qtsstub([a-z]+)x/g;

// Every combination of the optional fields filled or empty.
const variants = [];
for (let mask = 0; mask < 2 ** optional.length; mask++) {
  const identity = Object.fromEntries(fields.map((field) => [field, token(field)]));
  optional.forEach((field, i) => { if (!(mask & (2 ** i))) identity[field] = ''; });
  variants.push(render(identity));
}

const escape = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** The fresh page as a pattern: each token matches one line of text, the same text every time. */
function pagePattern(fresh) {
  const seen = new Set();
  let pattern = '';
  let last = 0;
  for (const match of fresh.matchAll(TOKEN)) {
    pattern += escape(fresh.slice(last, match.index));
    const name = `f_${match[1]}`;
    pattern += seen.has(name) ? `\\k<${name}>` : `(?<${name}>[^\\n<>]*?)`;
    seen.add(name);
    last = match.index + match[0].length;
  }
  return { pattern: new RegExp(`^${pattern}${escape(fresh.slice(last))}$`), tokens: seen.size > 0 };
}

function listFiles(dir) {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { recursive: true, encoding: 'utf8' })
    .filter((name) => statSync(join(dir, name)).isFile())
    .map((name) => name.split(sep).join('/'));
}

const failures = [];
const withIdentity = new Map();
for (const [folder, fixed] of outputs) {
  const dir = join(ROOT, folder);
  const freshFiles = fixed === null ? variants : [fixed];
  const expected = new Set(freshFiles[0].keys());
  const committed = listFiles(dir);
  for (const path of expected) if (!committed.includes(path)) failures.push(`missing  ${folder}/${path}`);
  // design/export/ also holds files written by hand (ADOPT.md); docs/ holds only built files.
  if (fixed === null) for (const path of committed) if (!expected.has(path)) failures.push(`extra    ${folder}/${path}`);
  for (const path of expected) {
    if (!committed.includes(path)) continue;
    const bytes = readFileSync(join(dir, path));
    const same = freshFiles.some((files) => {
      const fresh = files.get(path);
      const freshBytes = Buffer.isBuffer(fresh) ? fresh : Buffer.from(fresh, 'utf8');
      if (freshBytes.equals(bytes)) return true;
      if (typeof fresh !== 'string' || !fresh.includes('qtsstub')) return false;
      const { pattern } = pagePattern(fresh);
      const ok = pattern.test(bytes.toString('utf8'));
      if (ok) withIdentity.set(`${folder}/${path}`, [...new Set([...fresh.matchAll(TOKEN)].map(([, field]) => field))]);
      return ok;
    });
    if (!same) failures.push(`differs  ${folder}/${path}`);
  }
}

if (failures.length > 0) {
  console.error('docs/ is not what a fresh build writes. Run npm run build and commit docs/.');
  for (const failure of failures) console.error(`  ${failure}`);
  process.exit(1);
}
console.log(`docs/ matches a fresh build (${outputs.map(([folder]) => folder).join(', ')}).`);
console.log('Not checked, as identity.json is not used: the values of these identity fields.');
for (const [path, names] of [...withIdentity].sort()) console.log(`  ${path}: ${names.join(', ')}`);
