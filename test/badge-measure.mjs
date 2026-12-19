// Measures store badges as a browser draws them: renders a row of badges (the site's own markup and
// qts.css) in headless Chrome at a device pixel ratio, then finds the bounding box of each badge's
// visible artwork (pixels that differ from the white page) in the screenshot. No dependencies:
// Chrome is used where it is installed (CHROME_PATH, or the usual places), otherwise null.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

import { inflateSync } from 'node:zlib';

const CANDIDATES = [
  process.env.CHROME_PATH,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
];

export const chromePath = () => CANDIDATES.find((path) => path && existsSync(path)) ?? null;

/** A pixel belongs to a badge when it differs from the white page by more than this, per channel. */
const THRESHOLD = 24;

/**
 * Renders `row` (the markup of one .store-badges row, image paths relative to the site root) with
 * the site's qts.css on white, at `scale` device pixels per CSS pixel. `files` maps site paths to
 * their bytes (the built site). Returns each badge's visible box in device pixels, left to right.
 */
export function measureBadgeRow(row, files, scale, threshold = THRESHOLD) {
  const chrome = chromePath();
  if (chrome === null) return null;
  const dir = mkdtempSync(join(tmpdir(), 'badges-'));
  try {
    for (const path of ['qts.css', ...[...row.matchAll(/src="([^"]+)"/g)].map(([, src]) => src)]) {
      mkdirSync(join(dir, path, '..'), { recursive: true });
      writeFileSync(join(dir, path), files.get(path));
    }
    writeFileSync(
      join(dir, 'row.html'),
      `<!doctype html><html><head><meta charset="utf-8"><link rel="stylesheet" href="qts.css">` +
        `<style>:root{color-scheme:light}body{margin:0;background:#fff}.wrap{padding:40px}</style></head>` +
        `<body><div class="wrap"><div class="store-area">${row}</div></div></body></html>`,
    );
    const shot = join(dir, 'row.png');
    spawnSync(chrome, [
      '--headless=new', '--disable-gpu', '--hide-scrollbars', `--force-device-scale-factor=${scale}`,
      `--user-data-dir=${join(dir, 'profile')}`, '--window-size=640,200', `--screenshot=${shot}`,
      pathToFileURL(join(dir, 'row.html')).href,
    ], { timeout: 60000 });
    if (!existsSync(shot)) throw new Error('Chrome made no screenshot.');
    const image = decodePng(readFileSync(shot));
    const ink = (x, y) => {
      const [r, g, b] = image.pixel(x, y);
      return 255 - Math.min(r, g, b) > threshold;
    };
    // Columns with badge pixels, grouped into runs: one run per badge.
    const runs = [];
    for (let x = 0; x < image.width; x += 1) {
      let any = false;
      for (let y = 0; y < image.height && !any; y += 1) any = ink(x, y);
      if (any && runs.length > 0 && runs.at(-1).right === x - 1) runs.at(-1).right = x;
      else if (any) runs.push({ left: x, right: x });
    }
    return runs.map(({ left, right }) => {
      let [top, bottom] = [Infinity, -1];
      for (let y = 0; y < image.height; y += 1) {
        for (let x = left; x <= right; x += 1) {
          if (ink(x, y)) [top, bottom] = [Math.min(top, y), Math.max(bottom, y)];
        }
      }
      return { left, right, top, bottom, width: right - left + 1, height: bottom - top + 1 };
    });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}


/**
 * Decodes an 8-bit, non-interlaced PNG of any colour type (palette with tRNS included), as in the
 * studio's build.mjs. Returns its size and pixel(x, y) as [red, green, blue, alpha].
 */
export function decodePng(png) {
  let offset = 8;
  let header;
  let palette;
  let transparency;
  const data = [];
  while (offset < png.length) {
    const length = png.readUInt32BE(offset);
    const type = png.toString('latin1', offset + 4, offset + 8);
    const chunk = png.subarray(offset + 8, offset + 8 + length);
    if (type === 'IHDR') {
      header = { width: chunk.readUInt32BE(0), height: chunk.readUInt32BE(4), depth: chunk[8], colour: chunk[9], interlace: chunk[12] };
    }
    if (type === 'PLTE') palette = chunk;
    if (type === 'tRNS') transparency = chunk;
    if (type === 'IDAT') data.push(chunk);
    offset += 12 + length;
  }
  const { width, height, depth, colour, interlace } = header;
  const channels = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[colour];
  if (depth !== 8 || interlace !== 0 || channels === undefined) throw new Error('Unsupported PNG.');
  const raw = inflateSync(Buffer.concat(data));
  const stride = width * channels;
  const rows = [];
  let previous = Buffer.alloc(stride);
  for (let y = 0; y < height; y += 1) {
    const filter = raw[y * (stride + 1)];
    const line = Buffer.from(raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1)));
    for (let i = 0; i < stride; i += 1) {
      const a = i >= channels ? line[i - channels] : 0;
      const b = previous[i];
      const c = i >= channels ? previous[i - channels] : 0;
      const p = a + b - c;
      const paeth = Math.abs(p - a) <= Math.abs(p - b) && Math.abs(p - a) <= Math.abs(p - c) ? a : Math.abs(p - b) <= Math.abs(p - c) ? b : c;
      line[i] = (line[i] + [0, a, b, (a + b) >> 1, paeth][filter]) & 255;
    }
    rows.push(line);
    previous = line;
  }
  const pixel = (x, y) => {
    const line = rows[y];
    if (colour === 6) return [...line.subarray(x * 4, x * 4 + 4)];
    if (colour === 2) return [line[x * 3], line[x * 3 + 1], line[x * 3 + 2], 255];
    if (colour === 4) return [line[x * 2], line[x * 2], line[x * 2], line[x * 2 + 1]];
    if (colour === 0) return [line[x], line[x], line[x], 255];
    const index = line[x];
    return [palette[index * 3], palette[index * 3 + 1], palette[index * 3 + 2], transparency?.[index] ?? 255];
  };
  return { width, height, pixel };
}

