// Measures horizontal overflow of built pages in headless Chrome, for the "no sideways scrolling"
// test. The built site (a Map of path → bytes) is served from 127.0.0.1 on a free port under
// /onandoff-site/, as GitHub Pages serves it, so the 404 page's absolute links load too (no external
// requests); one harness page loads every page in an iframe at each width and reports, per page and
// width, whether the document is wider than its viewport and which elements could scroll sideways
// (overflow-x: auto or scroll).
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { extname, join } from 'node:path';

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ttf': 'font/ttf',
  '.txt': 'text/plain; charset=utf-8',
  '.xml': 'application/xml',
  '.json': 'application/json',
};

const HARNESS = (pages, widths) => `<!doctype html><html><head><meta charset="utf-8"></head><body>
<pre id="result"></pre>
<script>
const pages = ${JSON.stringify(pages)};
const widths = ${JSON.stringify(widths)};
const results = [];
function measure(frame, page, width) {
  const doc = frame.contentDocument;
  const view = frame.contentWindow;
  const root = doc.documentElement;
  const scrollers = [...doc.querySelectorAll('*')]
    .filter((el) => ['auto', 'scroll'].includes(view.getComputedStyle(el).overflowX))
    .map((el) => el.tagName.toLowerCase() + (el.className ? '.' + String(el.className).trim().replace(/\\s+/g, '.') : ''));
  const box = (el) => { const r = el.getBoundingClientRect(); return [r.left, r.top, r.right, r.bottom].map((n) => Math.round(n * 100) / 100); };
  // Each showcase at rest: the boxes of its figures and of their screens (images).
  const showcases = [...doc.querySelectorAll('.showcase')].map((list) => ({
    figures: [...list.querySelectorAll(':scope > li > figure')].map(box),
    images: [...list.querySelectorAll(':scope > li > figure > img')].map(box),
  }));
  results.push({ page, width, scrollWidth: root.scrollWidth, clientWidth: root.clientWidth, scrollers, showcases });
}
function run(width) {
  return new Promise((done) => {
    const frame = document.createElement('iframe');
    frame.style.cssText = 'border:0;height:800px;width:' + width + 'px';
    document.body.append(frame);
    let index = 0;
    const next = () => {
      if (index === pages.length) { frame.remove(); done(); return; }
      const page = pages[index++];
      frame.onload = () => frame.contentDocument.fonts.ready.then(() => { measure(frame, page, width); next(); });
      frame.src = '/onandoff-site/' + page;
    };
    next();
  });
}
Promise.all(widths.map(run)).then(() => {
  document.getElementById('result').textContent = 'RESULT:' + encodeURIComponent(JSON.stringify(results)) + ':END';
});
</script></body></html>`;

/**
 * Resolves to [{ page, width, scrollWidth, clientWidth, scrollers, showcases }] for every page and
 * width; showcases lists, per .showcase, the [left, top, right, bottom] boxes of its figures and images.
 */
export async function measureOverflow(site, chrome, pages, widths) {
  const harness = HARNESS(pages, widths);
  const server = createServer((request, response) => {
    const pathname = decodeURIComponent(new URL(request.url, 'http://127.0.0.1').pathname);
    if (pathname === '/__harness.html') {
      response.writeHead(200, { 'content-type': TYPES['.html'] });
      response.end(harness);
      return;
    }
    let path = pathname.startsWith('/onandoff-site/') ? pathname.slice('/onandoff-site/'.length) : null;
    if (path !== null && (path === '' || path.endsWith('/'))) path += 'index.html';
    const body = path === null ? undefined : site.get(path);
    if (!body) {
      response.writeHead(404);
      response.end();
      return;
    }
    response.writeHead(200, { 'content-type': TYPES[extname(path)] ?? 'application/octet-stream' });
    response.end(body);
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const profile = mkdtempSync(join(tmpdir(), 'overflow-chrome-'));
  try {
    const { port } = server.address();
    const output = await new Promise((resolve, reject) => {
      const child = spawn(chrome, [
        '--headless=new', '--disable-gpu', '--hide-scrollbars', '--no-first-run', '--dump-dom',
        '--virtual-time-budget=120000', '--window-size=1400,900', `--user-data-dir=${profile}`,
        `http://127.0.0.1:${port}/__harness.html`,
      ]);
      let out = '';
      child.stdout.on('data', (chunk) => { out += chunk; });
      child.on('error', reject);
      child.on('close', () => resolve(out));
    });
    const match = output.match(/RESULT:([^:<]*):END/);
    if (!match) throw new Error('No result from Chrome');
    return JSON.parse(decodeURIComponent(match[1]));
  } finally {
    server.close();
    rmSync(profile, { recursive: true, force: true });
  }
}
