#!/usr/bin/env node
// Renders the site from src/ and identity.json into docs/, with no dependencies.
//   node build.mjs             validates identity.json and writes docs/
//   node build.mjs --preview   uses identity.example.json and writes preview/ (git-ignored)
// site.config.json holds the App Store and Google Play links: until the App Store link is set, the
// home pages show a text line instead of its badge; without the Google Play link, its badge is hidden.
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { inflateSync } from 'node:zlib';

const HERE = dirname(fileURLToPath(import.meta.url));
const SRC = join(HERE, 'src');
const EXAMPLE_PATH = join(HERE, 'identity.example.json');
const CONFIG_PATH = join(HERE, 'site.config.json');
const IMG_DIR = join(SRC, 'img');

const REQUIRED = ['name', 'street', 'postalCode', 'city', 'countryDe', 'countryEn', 'email'];
const OPTIONAL = ['phone', 'vatId'];
// The other example values are real ones (the country, the support address), which are valid data.
const MUST_DIFFER_FROM_EXAMPLE = ['name', 'street', 'postalCode', 'city'];
const PLACEHOLDER_MARKS = ['YOUR', 'STREET', 'CITY', '{{', '}}'];
const PLAUSIBLE_EMAIL = /^[^\s@<>"']+@[^\s@<>"'.]+(\.[^\s@<>"'.]+)+$/;

// The path 404 pages are served under, from any depth.
const SITE_PATH = '/onandoff-site/';
// Only for Open Graph, which needs absolute URLs. Links stay relative.
export const SITE_URL = 'https://aykutacarer.github.io/onandoff-site/';

const LANGS = ['en', 'tr'];
const BADGE_HEIGHT = 48;
const BADGE_PATH = /^img\/badges\/[a-z0-9-]+\.svg$/;
const PLAY_BADGE_PATH = /^img\/badges\/[a-z0-9-]+\.png$/;
const PLAY_PACKAGE = /^[a-zA-Z][a-zA-Z0-9_]*(\.[a-zA-Z][a-zA-Z0-9_]*)+$/;
const PLAY_QUERY_KEYS = ['id', 'hl'];
const CONFIG_KEYS = ['appStoreUrl', 'badges', 'playStoreUrl', 'playBadges'];

/** Everything wrong with the identity, as messages. The values themselves are never repeated. */
export function validateIdentity(identity, example) {
  if (typeof identity !== 'object' || identity === null || Array.isArray(identity)) {
    return ['identity.json must be a JSON object.'];
  }
  const problems = [];
  for (const field of [...REQUIRED, ...OPTIONAL]) {
    const value = identity[field];
    const required = REQUIRED.includes(field);
    if (value === undefined || value === null) {
      if (required) problems.push(`"${field}" is missing.`);
      continue;
    }
    if (typeof value !== 'string') {
      problems.push(`"${field}" must be text.`);
      continue;
    }
    if (value.trim() === '') {
      if (required) problems.push(`"${field}" is empty.`);
      continue;
    }
    if (MUST_DIFFER_FROM_EXAMPLE.includes(field) && value.trim() === example[field]) {
      problems.push(`"${field}" still has the value of identity.example.json.`);
    } else if (PLACEHOLDER_MARKS.some((mark) => value.includes(mark))) {
      problems.push(`"${field}" still looks like a placeholder.`);
    }
  }
  const { email } = identity;
  if (typeof email === 'string' && email.trim() !== '' && !PLAUSIBLE_EMAIL.test(email.trim())) {
    problems.push('"email" is not a plausible address.');
  }
  return problems;
}

/** Reads the identity file. Returns the identity, or the problems that stop the build. */
export function loadIdentity(path, example) {
  if (!existsSync(path)) {
    return {
      problems: ['identity.json not found. Copy identity.example.json to it and fill it in.'],
    };
  }
  let identity;
  try {
    identity = JSON.parse(readFileSync(path, 'utf8'));
  } catch {
    return { problems: ['identity.json is not valid JSON.'] };
  }
  const problems = validateIdentity(identity, example);
  return problems.length > 0 ? { problems } : { identity };
}

/** True for an https://apps.apple.com/… link with a path, and nothing that could leave the attribute. */
export function isAppStoreUrl(value) {
  if (typeof value !== 'string' || !value.startsWith('https://apps.apple.com/')) return false;
  if (/[\s"'<>\\`]/.test(value)) return false;
  let url;
  try {
    url = new URL(value);
  } catch {
    return false;
  }
  return (
    url.protocol === 'https:' &&
    url.hostname === 'apps.apple.com' &&
    url.port === '' &&
    url.username === '' &&
    url.password === '' &&
    url.pathname.length > 1
  );
}

/** True for an https://play.google.com/store/apps/details?id=… link, with only id and hl. */
export function isPlayStoreUrl(value) {
  if (typeof value !== 'string' || !value.startsWith('https://play.google.com/store/apps/details?')) {
    return false;
  }
  if (/[\s"'<>\\`]/.test(value)) return false;
  let url;
  try {
    url = new URL(value);
  } catch {
    return false;
  }
  const keys = [...url.searchParams.keys()];
  return (
    url.protocol === 'https:' &&
    url.hostname === 'play.google.com' &&
    url.port === '' &&
    url.username === '' &&
    url.password === '' &&
    url.pathname === '/store/apps/details' &&
    url.hash === '' &&
    keys.every((key) => PLAY_QUERY_KEYS.includes(key)) &&
    new Set(keys).size === keys.length &&
    PLAY_PACKAGE.test(url.searchParams.get('id') ?? '')
  );
}

function badgePathProblems(badges, key, pattern, example) {
  if (typeof badges !== 'object' || badges === null || Array.isArray(badges)) {
    return [`"${key}" must be an object with "en" and "tr".`];
  }
  return LANGS.filter((lang) => typeof badges[lang] !== 'string' || !pattern.test(badges[lang])).map(
    (lang) => `"${key}.${lang}" must be a path like img/badges/${example(lang)}.`,
  );
}

/** Everything wrong with site.config.json, as messages. */
export function validateConfig(config) {
  if (typeof config !== 'object' || config === null || Array.isArray(config)) {
    return ['site.config.json must be a JSON object.'];
  }
  const problems = [];
  for (const key of Object.keys(config)) {
    if (!CONFIG_KEYS.includes(key)) problems.push(`"${key}" is not a known setting.`);
  }
  const { appStoreUrl, badges, playStoreUrl, playBadges } = config;
  if (appStoreUrl !== null && !isAppStoreUrl(appStoreUrl)) {
    problems.push('"appStoreUrl" must be null or an https://apps.apple.com/… link.');
  }
  problems.push(...badgePathProblems(badges, 'badges', BADGE_PATH, (lang) => `app-store-${lang}.svg`));
  if (playStoreUrl !== null && !isPlayStoreUrl(playStoreUrl)) {
    problems.push(
      '"playStoreUrl" must be null or an https://play.google.com/store/apps/details?id=… link.',
    );
  }
  problems.push(
    ...badgePathProblems(playBadges, 'playBadges', PLAY_BADGE_PATH, (lang) => `google-play-${lang}.png`),
  );
  return problems;
}

/** Reads site.config.json. Returns the config, or the problems that stop the build. */
export function loadConfig(path = CONFIG_PATH) {
  if (!existsSync(path)) return { problems: ['site.config.json not found.'] };
  let config;
  try {
    config = JSON.parse(readFileSync(path, 'utf8'));
  } catch {
    return { problems: ['site.config.json is not valid JSON.'] };
  }
  const problems = validateConfig(config);
  return problems.length > 0 ? { problems } : { config };
}

/** Every file under a folder, by its path from the output folder ("img/…"), as bytes. */
export function readImages(dir = IMG_DIR) {
  const images = new Map();
  if (!existsSync(dir)) return images;
  for (const name of readdirSync(dir, { recursive: true, encoding: 'utf8' }).sort()) {
    const path = join(dir, name);
    if (statSync(path).isFile()) images.set(`img/${name.split(sep).join('/')}`, readFileSync(path));
  }
  return images;
}

let cachedImages;
const siteImages = () => (cachedImages ??= readImages());

const svgNumber = (tag, name) => {
  const match = tag.match(new RegExp(`\\s${name}="\\s*([\\d.]+)(?:px)?\\s*"`));
  return match === null ? Number.NaN : Number(match[1]);
};

/** The badge width at the badge height, from the size of the SVG, or null when it has none. */
export function badgeWidth(svg) {
  const tag = svg.match(/<svg\b[^>]*>/i)?.[0];
  if (tag === undefined) return null;
  let [width, height] = [svgNumber(tag, 'width'), svgNumber(tag, 'height')];
  if (!(width > 0 && height > 0)) {
    const viewBox = tag.match(/\sviewBox="\s*[-\d.]+[\s,]+[-\d.]+[\s,]+([\d.]+)[\s,]+([\d.]+)\s*"/);
    [width, height] = [Number(viewBox?.[1]), Number(viewBox?.[2])];
  }
  return width > 0 && height > 0 ? Math.round((BADGE_HEIGHT * width) / height) : null;
}

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
// Samples per pixel of the colour types this reader knows: grey, RGB, palette, grey + alpha, RGBA.
const PNG_CHANNELS = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 };

const paeth = (left, up, upLeft) => {
  const estimate = left + up - upLeft;
  const [toLeft, toUp, toUpLeft] = [left, up, upLeft].map((value) => Math.abs(estimate - value));
  if (toLeft <= toUp && toLeft <= toUpLeft) return left;
  return toUp <= toUpLeft ? up : upLeft;
};

/**
 * The size of a PNG and the rows its visible pixels span (bottom exclusive), or null for a file
 * this reader does not handle or one without a visible pixel. Google's badge files carry clear
 * space as transparent pixels, which the badge height on the page must leave out.
 */
export function pngVisibleRows(bytes) {
  if (!Buffer.isBuffer(bytes) || bytes.length < 8 || !bytes.subarray(0, 8).equals(PNG_SIGNATURE)) {
    return null;
  }
  let header;
  let transparency;
  const data = [];
  for (let offset = 8; offset + 12 <= bytes.length; ) {
    const length = bytes.readUInt32BE(offset);
    const type = bytes.toString('latin1', offset + 4, offset + 8);
    const body = bytes.subarray(offset + 8, offset + 8 + length);
    if (body.length !== length) return null;
    if (type === 'IHDR' && length === 13) {
      header = {
        width: body.readUInt32BE(0),
        height: body.readUInt32BE(4),
        depth: body[8],
        color: body[9],
        interlace: body[12],
      };
    } else if (type === 'tRNS') transparency = body;
    else if (type === 'IDAT') data.push(body);
    else if (type === 'IEND') break;
    offset += 12 + length;
  }
  if (header === undefined || data.length === 0) return null;
  const { width, height, depth, color, interlace } = header;
  const channels = PNG_CHANNELS[color];
  const depthOk = color === 3 ? [1, 2, 4, 8].includes(depth) : depth === 8;
  if (channels === undefined || !depthOk || interlace !== 0 || width === 0 || height === 0) return null;
  // Grey or RGB with a transparent colour: the badges do not use it, so it is not read.
  if ((color === 0 || color === 2) && transparency !== undefined) return null;

  let raw;
  try {
    raw = inflateSync(Buffer.concat(data));
  } catch {
    return null;
  }
  const stride = Math.ceil((width * channels * depth) / 8);
  const step = Math.max(1, (channels * depth) / 8);
  if (raw.length < height * (stride + 1)) return null;

  const alphaAt = (row, x) => {
    if (color === 6) return row[x * 4 + 3];
    if (color === 4) return row[x * 2 + 1];
    if (color !== 3) return 255;
    const bit = x * depth;
    const index = (row[bit >> 3] >> (8 - depth - (bit & 7))) & ((1 << depth) - 1);
    return transparency !== undefined && index < transparency.length ? transparency[index] : 255;
  };

  let previous = Buffer.alloc(stride);
  let top = -1;
  let bottom = -1;
  for (let y = 0; y < height; y += 1) {
    const start = y * (stride + 1);
    const filter = raw[start];
    const row = Buffer.from(raw.subarray(start + 1, start + 1 + stride));
    for (let i = 0; i < stride; i += 1) {
      const left = i >= step ? row[i - step] : 0;
      const up = previous[i];
      const upLeft = i >= step ? previous[i - step] : 0;
      if (filter === 1) row[i] = (row[i] + left) & 0xff;
      else if (filter === 2) row[i] = (row[i] + up) & 0xff;
      else if (filter === 3) row[i] = (row[i] + ((left + up) >> 1)) & 0xff;
      else if (filter === 4) row[i] = (row[i] + paeth(left, up, upLeft)) & 0xff;
      else if (filter !== 0) return null;
    }
    for (let x = 0; x < width; x += 1) {
      if (alphaAt(row, x) > 0) {
        if (top === -1) top = y;
        bottom = y + 1;
        break;
      }
    }
    previous = row;
  }
  return top === -1 ? null : { width, height, top, bottom };
}

/**
 * The size at which the visible part of a Google Play badge PNG is at least the App Store badge
 * height. Google wants its badge the same size as other store badges or larger, so this rounds up.
 */
export function playBadgeSize(png) {
  const area = pngVisibleRows(png);
  if (area === null) return null;
  const height = Math.ceil((BADGE_HEIGHT * area.height) / (area.bottom - area.top));
  return { width: Math.round((area.width * height) / area.height), height };
}

export function escapeHtml(value) {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

const readSrc = (path) => readFileSync(join(SRC, path), 'utf8');

/**
 * Keeps a {{#field}}…{{/field}} block only when the field has a value, then fills the placeholders
 * in one pass: identity values are escaped, `trusted` values are the build's own HTML. Whatever is
 * unknown stays, for the check at the end to find.
 */
export function fill(template, identity, trusted = {}) {
  return template
    .replace(/\{\{#(\w+)\}\}([\s\S]*?)\{\{\/\1\}\}/g, (_, field, block) =>
      identity[field] ? block : '',
    )
    .replace(/\{\{(\w+)\}\}/g, (placeholder, name) => {
      if (Object.hasOwn(trusted, name)) return trusted[name];
      if (typeof identity[name] === 'string') return escapeHtml(identity[name]);
      return placeholder;
    });
}

const ROUTES = {
  home: '',
  privacy: 'privacy/',
  terms: 'terms/',
  support: 'support/',
};

const META = {
  home: {
    en: {
      title: 'On & Off',
      description:
        'Rotation calendar for iPhone and Android. Set your rotation once and see every work day and day off for years ahead.',
    },
    tr: {
      title: 'On & Off',
      description:
        'iPhone ve Android için vardiya takvimi. Vardiya düzenini bir kez gir, çalışma ve izin günlerini yıllarca gör.',
    },
  },
  privacy: {
    en: {
      title: 'Privacy Policy — On & Off',
      description: 'On & Off collects no personal data. The privacy policy of the app for iPhone and Android.',
    },
    tr: {
      title: 'Gizlilik Politikası — On & Off',
      description: 'On & Off hiçbir kişisel veri toplamaz. iPhone ve Android uygulamasının gizlilik politikası.',
    },
  },
  terms: {
    en: {
      title: 'Terms of Use — On & Off',
      description: 'The terms of use of the On & Off app for iPhone and Android.',
    },
    tr: {
      title: 'Kullanım Şartları — On & Off',
      description: 'On & Off iPhone ve Android uygulamasının kullanım şartları.',
    },
  },
  support: {
    en: {
      title: 'Support — On & Off',
      description: 'Contact and quick answers for the On & Off app for iPhone and Android.',
    },
    tr: {
      title: 'Destek — On & Off',
      description: 'On & Off iPhone ve Android uygulaması için iletişim ve kısa cevaplar.',
    },
  },
};

/** The lead of each home page, which Open Graph repeats. */
export const LEAD = {
  en: 'Set your rotation once and see every work day and day off for years ahead.',
  tr: 'Vardiya düzenini bir kez gir, çalışma ve izin günlerini yıllarca gör.',
};

const STORE = {
  en: {
    availability: 'Coming soon to the App Store',
    badgeAlt: 'Download on the App Store',
    playBadgeAlt: 'Get it on Google Play',
  },
  tr: {
    availability: "Yakında App Store'da",
    badgeAlt: "App Store'dan indirin",
    playBadgeAlt: "Google Play'den indirin",
  },
};

const OG_LOCALE = { en: 'en_US', tr: 'tr_TR' };

const IMPRESSUM_ROUTE = 'impressum/';

/** From a route to the site root, so that the site works under any sub-path. */
const rootFor = (route) => {
  const depth = route.split('/').filter(Boolean).length;
  return depth === 0 ? './' : '../'.repeat(depth);
};

const routeFor = (lang, route) => (lang === 'tr' ? `tr/${route}` : route);

function languageSwitch(root, current, enRoute, trRoute) {
  const entry = (lang, label, route) =>
    lang === current
      ? `<span lang="${lang}" aria-current="page">${label}</span>`
      : `<a href="${root}${route}" lang="${lang}" hreflang="${lang}">${label}</a>`;
  return `${entry('en', 'English', enRoute)} / ${entry('tr', 'Türkçe', trRoute)}`;
}

const badgeLink = (href, src, width, height, alt) =>
  `<a class="store-badge" href="${escapeHtml(href)}">` +
  `<img src="${src}" width="${width}" height="${height}" alt="${escapeHtml(alt)}"></a>`;

/** The App Store badge, linked, or null while the link or a usable badge file is missing. */
function appStoreBadge(lang, root, config, images, warn) {
  if (config.appStoreUrl === null) return null;
  const path = config.badges[lang];
  const svg = images.get(path);
  if (svg === undefined) {
    warn(`No App Store badge at src/${path}: the ${lang} home page shows the availability line.`);
    return null;
  }
  const width = badgeWidth(svg.toString('utf8'));
  if (width === null) {
    warn(`src/${path} has no size: the ${lang} home page shows the availability line.`);
    return null;
  }
  return badgeLink(config.appStoreUrl, `${root}${path}`, width, BADGE_HEIGHT, STORE[lang].badgeAlt);
}

/** The Google Play badge, linked, or null while the link or a usable badge file is missing. */
function playStoreBadge(lang, root, config, images, warn) {
  if (config.playStoreUrl === null) return null;
  const path = config.playBadges[lang];
  const png = images.get(path);
  if (png === undefined) {
    warn(`No Google Play badge at src/${path}: the ${lang} home page leaves it out.`);
    return null;
  }
  const size = playBadgeSize(png);
  if (size === null) {
    warn(`src/${path} is no PNG the build can measure: the ${lang} home page leaves it out.`);
    return null;
  }
  const alt = STORE[lang].playBadgeAlt;
  return badgeLink(config.playStoreUrl, `${root}${path}`, size.width, size.height, alt);
}

/**
 * The official badges, linked, side by side. Without the App Store badge, the availability line
 * comes first. The badge files themselves are copied unmodified.
 */
function storeBlock(lang, root, config, images, warn) {
  const apple = appStoreBadge(lang, root, config, images, warn);
  const play = playStoreBadge(lang, root, config, images, warn);
  const badges = [apple, play].filter((badge) => badge !== null);
  return (
    (apple === null ? `<p class="availability">${escapeHtml(STORE[lang].availability)}</p>` : '') +
    (badges.length > 0 ? `<p class="store">${badges.join('')}</p>` : '')
  );
}

/** Open Graph and Twitter tags of a home page. */
function socialMeta(lang) {
  return [
    ['property', 'og:type', 'website'],
    ['property', 'og:title', 'On & Off'],
    ['property', 'og:description', LEAD[lang]],
    ['property', 'og:image', `${SITE_URL}img/${lang}/shot-1.png`],
    ['property', 'og:locale', OG_LOCALE[lang]],
    ['name', 'twitter:card', 'summary_large_image'],
  ]
    .map(([kind, key, value]) => `<meta ${kind}="${key}" content="${escapeHtml(value)}">\n`)
    .join('');
}

function renderPage(
  { template, route, lang, uiLang, home, meta, switchTo, alternates, isHome },
  identity,
  { config, images, warn },
) {
  const root = rootFor(route);
  const alternateLinks = (alternates ?? [])
    .map(([hreflang, target]) => `<link rel="alternate" hreflang="${hreflang}" href="${root}${target}">\n`)
    .join('');
  const layout = readSrc('layout.html')
    .replace('{{header}}', () => readSrc('partials/header.html'))
    .replace('{{footer}}', () => readSrc(`partials/footer.${uiLang}.html`))
    .replace('{{content}}', () => readSrc(`pages/${template}`));
  return fill(layout, identity, {
    root,
    lang,
    uiLang,
    title: escapeHtml(meta.title),
    description: escapeHtml(meta.description),
    alternates: alternateLinks,
    social: isHome ? socialMeta(lang) : '',
    appStore: isHome ? storeBlock(lang, root, config, images, warn) : '',
    homeHref: `${root}${home}`,
    languageSwitch: languageSwitch(root, switchTo.current, switchTo.en, switchTo.tr),
    switchLabel: uiLang === 'tr' ? 'Dil' : 'Language',
    footerLabel: uiLang === 'tr' ? 'Yasal bilgiler ve destek' : 'Legal and support',
  });
}

/**
 * Every generated file, by its path from the output folder: text, and the images as bytes. Throws on
 * an invalid config or a leftover placeholder.
 */
export function renderSite(
  identity,
  { config = loadConfigOrThrow(), images = siteImages(), warn = () => {} } = {},
) {
  const problems = validateConfig(config);
  if (problems.length > 0) throw new Error(`site.config.json: ${problems.join(' ')}`);
  const pages = [];
  for (const [page, route] of Object.entries(ROUTES)) {
    const name = page === 'home' ? 'index' : page;
    const alternates = [
      ['en', route],
      ['tr', routeFor('tr', route)],
    ];
    for (const lang of LANGS) {
      pages.push({
        isHome: page === 'home',
        template: `${name}.${lang}.html`,
        route: routeFor(lang, route),
        lang,
        uiLang: lang,
        home: routeFor(lang, ''),
        meta: META[page][lang],
        switchTo: { current: lang, en: route, tr: routeFor('tr', route) },
        alternates,
      });
    }
  }
  // German first and then English, so the header and footer are the English ones.
  pages.push({
    template: 'impressum.html',
    route: IMPRESSUM_ROUTE,
    lang: 'de',
    uiLang: 'en',
    home: '',
    meta: {
      title: 'Impressum — On & Off',
      description: 'Impressum und Legal Notice von On & Off, Angaben gemäß § 5 DDG.',
    },
    switchTo: { current: null, en: '', tr: 'tr/' },
  });

  const files = new Map();
  for (const page of pages) {
    files.set(`${page.route}index.html`, renderPage(page, identity, { config, images, warn }));
  }
  files.set(
    '404.html',
    fill(readSrc('pages/404.html'), identity, {
      sitePath: SITE_PATH,
      title: escapeHtml('Page not found — On & Off'),
    }),
  );

  const leftovers = [...files].filter(([, html]) => /\{\{|\}\}/.test(html)).map(([path]) => path);
  if (leftovers.length > 0) {
    throw new Error(`Unfilled placeholders in: ${leftovers.join(', ')}`);
  }

  files.set('styles.css', readSrc('styles.css'));
  files.set('.nojekyll', '');
  for (const [path, bytes] of images) files.set(path, bytes);
  return files;
}

function loadConfigOrThrow() {
  const { config, problems } = loadConfig();
  if (problems !== undefined) throw new Error(problems.join(' '));
  return config;
}

function writeSite(files, outDir) {
  rmSync(outDir, { recursive: true, force: true });
  for (const [path, content] of files) {
    const target = join(outDir, path);
    mkdirSync(dirname(target), { recursive: true });
    // Text is written as UTF-8, images as their bytes.
    writeFileSync(target, content);
  }
}

/** Returns the exit code. Nothing is written or deleted unless all pages rendered. */
export function main(
  argv,
  { root = HERE, configPath = CONFIG_PATH, log = console.log, error = console.error } = {},
) {
  const preview = argv.includes('--preview');
  const example = JSON.parse(readFileSync(EXAMPLE_PATH, 'utf8'));

  let identity = example;
  if (!preview) {
    const loaded = loadIdentity(join(root, 'identity.json'), example);
    if (loaded.problems !== undefined) {
      error('Build refused:');
      for (const problem of loaded.problems) error(`  - ${problem}`);
      return 1;
    }
    identity = Object.fromEntries(
      Object.entries(loaded.identity).map(([field, value]) => [
        field,
        typeof value === 'string' ? value.trim() : value,
      ]),
    );
  }

  const loadedConfig = loadConfig(configPath);
  if (loadedConfig.problems !== undefined) {
    error('Build refused:');
    for (const problem of loadedConfig.problems) error(`  - ${problem}`);
    return 1;
  }

  let files;
  try {
    files = renderSite(identity, {
      config: loadedConfig.config,
      warn: (message) => log(`Warning: ${message}`),
    });
  } catch (caught) {
    error(`Build failed: ${caught.message}`);
    return 1;
  }

  const folder = preview ? 'preview' : 'docs';
  writeSite(files, join(root, folder));
  log(`Generated in ${folder}/:`);
  for (const path of [...files.keys()].sort()) log(`  ${path}`);
  return 0;
}

const isCli =
  process.argv[1] !== undefined &&
  pathToFileURL(resolve(process.argv[1])).href === import.meta.url;
if (isCli) process.exit(main(process.argv.slice(2)));
