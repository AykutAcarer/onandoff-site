#!/usr/bin/env node
// Renders On & Off's share images from design/og/og.html with headless Chrome, one per language:
//   node scripts/render-og.mjs   →   src/img/og/onandoff-en.png, src/img/og/onandoff-tr.png
// No dependencies: Node's built-ins and the Chrome the tests use (CHROME_PATH, or the usual places).
// The design is light only: Chrome is asked for the light colour scheme (the machine's may be dark).
// Each language is first loaded with --dump-dom to check what a screenshot cannot show: Figtree
// loaded (never a fallback font), the headline on at most two lines, nothing clipped, at least 48 px
// between the text and the phone. Only then is the screenshot taken. og.html covers itself in red
// until its fonts are loaded and the scheme is light, so the screenshot's top-left pixel must be the
// shell colour #F7F3EC; its PNG header must say 1200 × 630 and the file must stay under 400 KB.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { chromePath, decodePng } from '../test/badge-measure.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const SOURCE = join(ROOT, 'design', 'og', 'og.html');
const OUT_DIR = join(ROOT, 'src', 'img', 'og');
export const OG_SIZE = { width: 1200, height: 630 };
export const OG_MAX_BYTES = 400 * 1024;
const LANGS = ['en', 'tr'];
const TIME_BUDGET = 3000;
const SHELL = [0xf7, 0xf3, 0xec];
const ATTEMPTS = 3;

/** Width and height from a PNG's IHDR chunk, or null for anything else. */
export function pngSize(bytes) {
  const signature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  if (bytes.length < 24 || !bytes.subarray(0, 8).equals(signature) || bytes.toString('latin1', 12, 16) !== 'IHDR') return null;
  return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) };
}

function chrome(binary, profile, args) {
  return spawnSync(binary, [
    '--headless', '--disable-gpu', '--hide-scrollbars', '--no-first-run', '--no-default-browser-check',
    // og.html loads its fonts and images from file:// paths next to it.
    '--allow-file-access-from-files', `--user-data-dir=${profile}`, '--blink-settings=preferredColorScheme=1',
    '--force-device-scale-factor=1', `--window-size=${OG_SIZE.width},${OG_SIZE.height}`,
    `--virtual-time-budget=${TIME_BUDGET}`, ...args,
  ], { encoding: 'utf8', timeout: 120000, maxBuffer: 16 * 1024 * 1024 });
}

/** The page's own check, read from <html data-fonts data-measure> of the rendered DOM. */
function check(binary, profile, url, lang) {
  let tag = '';
  // Under virtual time the page sometimes reports before its promises settle: ask again.
  for (let attempt = 0; attempt < ATTEMPTS && !/data-ready="(ok|failed)"/.test(tag); attempt++) {
    tag = chrome(binary, profile, ['--dump-dom', url]).stdout.match(/<html\b[^>]*>/)?.[0] ?? '';
  }
  const fonts = tag.match(/data-fonts="([^"]*)"/)?.[1];
  const scheme = tag.match(/data-scheme="([^"]*)"/)?.[1];
  const raw = tag.match(/data-measure="([^"]*)"/)?.[1];
  const problems = [];
  if (fonts !== 'ok') problems.push(`Figtree did not load (data-fonts="${fonts}")`);
  if (scheme !== 'light') problems.push(`colour scheme "${scheme}", not light`);
  if (raw === undefined) return [...problems, 'no measurements from the page'];
  const m = JSON.parse(raw.replaceAll('&quot;', '"').replaceAll('&amp;', '&'));
  if (m.lang !== lang) problems.push(`rendered ${m.lang}, expected ${lang}`);
  if (m.headlineLines > 2) problems.push(`headline on ${m.headlineLines} lines`);
  if (Math.abs(m.textLeft - 72) > 0.5) problems.push(`text starts at x ${m.textLeft}`);
  if (m.textTop < 0 || m.textBottom > OG_SIZE.height) problems.push('text clipped at the top or bottom');
  if (m.phone.left - m.textRight < 48) problems.push(`only ${m.phone.left - m.textRight} px between text and phone`);
  if (m.phone.width !== 300 || m.phone.top !== 64) problems.push(`phone at ${JSON.stringify(m.phone)}`);
  // (The card is a fixed 1200 × 630 box, so these hold whatever window --dump-dom gets; the
  // screenshot's own size is checked from its file.)
  return problems;
}

export function main({ log = console.log, error = console.error } = {}) {
  const binary = chromePath();
  if (binary === null) {
    error('Chrome not found: set CHROME_PATH to its executable.');
    return 1;
  }
  mkdirSync(OUT_DIR, { recursive: true });
  const profile = mkdtempSync(join(tmpdir(), 'og-chrome-'));
  try {
    for (const lang of LANGS) {
      const url = `${pathToFileURL(SOURCE).href}#${lang}`;
      const problems = check(binary, profile, url, lang);
      if (problems.length > 0) {
        error(`og.html#${lang}: ${problems.join('; ')}. Nothing written.`);
        return 1;
      }
      const target = join(OUT_DIR, `onandoff-${lang}.png`);
      let ready = false;
      for (let attempt = 0; attempt < ATTEMPTS && !ready; attempt++) {
        rmSync(target, { force: true });
        chrome(binary, profile, [`--screenshot=${target}`, url]);
        if (!existsSync(target)) continue;
        const corner = decodePng(readFileSync(target)).pixel(8, 8);
        ready = SHELL.every((value, i) => Math.abs(corner[i] - value) <= 1);
      }
      if (!ready) {
        rmSync(target, { force: true });
        error(`No ready screenshot for ${lang} (missing, or still covered: fonts or scheme).`);
        return 1;
      }
      const size = pngSize(readFileSync(target));
      const bytes = statSync(target).size;
      if (size?.width !== OG_SIZE.width || size?.height !== OG_SIZE.height) {
        error(`${relative(ROOT, target)} is ${size?.width}×${size?.height}, not 1200×630.`);
        return 1;
      }
      if (bytes >= OG_MAX_BYTES) {
        error(`${relative(ROOT, target)} is ${Math.round(bytes / 1024)} KB, over 400 KB.`);
        return 1;
      }
      log(`${relative(ROOT, target).split('\\').join('/')}: ${size.width}×${size.height}, ${(bytes / 1024).toFixed(1)} KB`);
    }
    return 0;
  } finally {
    rmSync(profile, { recursive: true, force: true });
  }
}

if (process.argv[1] !== undefined && pathToFileURL(process.argv[1]).href === import.meta.url) process.exit(main());
