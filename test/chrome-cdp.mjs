// Drives headless Chrome through the DevTools Protocol, for layout tests that need real input
// (a click, the Esc key), touch emulation or a screenshot. No dependencies: Node's own WebSocket and
// fetch, both only to 127.0.0.1. Adapted from the studio's test/chrome-cdp.mjs: serveSite() serves a
// built site (a Map of path → bytes) under /onandoff-site/ on a free local port, as GitHub Pages
// does (missing paths get 404.html, whose links start at that path); openChrome() starts Chrome and
// returns a page to drive.
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { extname, join } from 'node:path';

export const BASE = '/onandoff-site/';

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.ttf': 'font/ttf',
  '.txt': 'text/plain; charset=utf-8',
  '.xml': 'application/xml',
  '.json': 'application/json',
};

/** Serves the site under BASE from 127.0.0.1; resolves to { origin, url(path), close }. */
export async function serveSite(site) {
  const server = createServer((request, response) => {
    const pathname = decodeURIComponent(new URL(request.url, 'http://127.0.0.1').pathname);
    let path = pathname.startsWith(BASE) ? pathname.slice(BASE.length) : null;
    if (path !== null && (path === '' || path.endsWith('/'))) path += 'index.html';
    const body = path === null ? undefined : site.get(path);
    response.writeHead(body ? 200 : 404, { 'content-type': TYPES[extname(body ? path : '404.html')] ?? 'application/octet-stream' });
    response.end(body ?? site.get('404.html'));
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const origin = `http://127.0.0.1:${server.address().port}`;
  return { origin, url: (path) => `${origin}${BASE}${path}`, close: () => new Promise((resolve) => server.close(resolve)) };
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** Starts headless Chrome; resolves to a page with helpers, and close(). */
export async function openChrome(chrome) {
  const profile = mkdtempSync(join(tmpdir(), 'cdp-chrome-'));
  const child = spawn(chrome, [
    '--headless=new', '--disable-gpu', '--hide-scrollbars', '--no-first-run', '--no-default-browser-check',
    '--remote-debugging-port=0', `--user-data-dir=${profile}`, 'about:blank',
  ]);
  const portFile = join(profile, 'DevToolsActivePort');
  for (let i = 0; !(existsSync(portFile) && readFileSync(portFile, 'utf8').includes('\n')); i++) {
    if (i > 300) throw new Error('Chrome did not start');
    await sleep(50);
  }
  const port = readFileSync(portFile, 'utf8').split('\n')[0];
  const targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
  const socket = new WebSocket(targets.find((target) => target.type === 'page').webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    socket.addEventListener('open', resolve);
    socket.addEventListener('error', reject);
  });
  let id = 0;
  const pending = new Map();
  const waiting = [];
  socket.addEventListener('message', ({ data }) => {
    const message = JSON.parse(data);
    if (message.id && pending.has(message.id)) {
      const { resolve, reject } = pending.get(message.id);
      pending.delete(message.id);
      if (message.error) reject(new Error(`${message.error.message}`));
      else resolve(message.result);
    } else if (message.method) {
      for (const wait of waiting.filter((entry) => entry.method === message.method)) {
        waiting.splice(waiting.indexOf(wait), 1);
        wait.resolve(message.params);
      }
    }
  });
  const send = (method, params = {}) =>
    new Promise((resolve, reject) => {
      pending.set(++id, { resolve, reject });
      socket.send(JSON.stringify({ id, method, params }));
    });
  const once = (method) => new Promise((resolve) => waiting.push({ method, resolve }));
  await send('Page.enable');

  const page = {
    send,
    /** Viewport width and height; touch emulates a phone: no hover, a coarse pointer. */
    async viewport(width, height, { touch = false, dark = false, reducedMotion = false } = {}) {
      await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: touch });
      await send('Emulation.setTouchEmulationEnabled', { enabled: touch, maxTouchPoints: touch ? 5 : 1 });
      await send('Emulation.setEmulatedMedia', {
        features: [
          { name: 'prefers-color-scheme', value: dark ? 'dark' : 'light' },
          { name: 'prefers-reduced-motion', value: reducedMotion ? 'reduce' : 'no-preference' },
        ],
      });
    },
    /** Loads a URL and waits for its fonts. */
    async open(url) {
      const loaded = once('Page.loadEventFired');
      await send('Page.navigate', { url });
      await loaded;
      await page.evaluate('document.fonts.ready.then(() => true)');
    },
    /** Evaluates an expression in the page; promises are awaited; the value comes back as JSON. */
    async evaluate(expression) {
      const { result, exceptionDetails } = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
      if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text);
      return result.value;
    },
    /** A real (trusted) click at a point of the viewport. */
    async click(x, y) {
      await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });
      await send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 });
      await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 });
    },
    /** A real key press, e.g. Escape. */
    async key(key) {
      const code = { Escape: 27, Tab: 9, Enter: 13 }[key];
      await send('Input.dispatchKeyEvent', { type: 'rawKeyDown', key, code: key, windowsVirtualKeyCode: code });
      await send('Input.dispatchKeyEvent', { type: 'keyUp', key, code: key, windowsVirtualKeyCode: code });
    },
    /** A PNG of the viewport, or of a clip { x, y, width, height } in page coordinates. */
    async screenshot(clip, { full = false } = {}) {
      const { data } = await send('Page.captureScreenshot', {
        format: 'png',
        ...(clip ? { clip: { ...clip, scale: 1 }, captureBeyondViewport: true } : {}),
        ...(full && !clip ? { captureBeyondViewport: true } : {}),
      });
      return Buffer.from(data, 'base64');
    },
    sleep,
  };
  return {
    page,
    async close() {
      socket.close();
      child.kill();
      await new Promise((resolve) => (child.exitCode === null ? child.on('exit', resolve) : resolve()));
      for (let i = 0; i < 20; i++) {
        try {
          rmSync(profile, { recursive: true, force: true });
          break;
        } catch {
          await sleep(100);
        }
      }
    },
  };
}
