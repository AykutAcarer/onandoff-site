#!/usr/bin/env node
// Renders the site from src/ and identity.json into docs/, with no dependencies.
//   node build.mjs             validates identity.json and writes docs/
//   node build.mjs --preview   uses identity.example.json and writes preview/ (git-ignored)
// site.config.json holds the App Store and Google Play links: until the App Store link is set, the
// home pages show a text line instead of its badge; without the Google Play link, its badge is hidden.
// "showGooglePlay": false hides the Google Play badge too, keeping the link in the config.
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
export const SITE_URL = 'https://quiettapstudio.com/onandoff-site/';

const LANGS = ['en', 'tr'];
const BADGE_HEIGHT = 48;
const BADGE_PATH = /^img\/badges\/[a-z0-9-]+\.svg$/;
const PLAY_BADGE_PATH = /^img\/badges\/[a-z0-9-]+\.png$/;
const PLAY_PACKAGE = /^[a-zA-Z][a-zA-Z0-9_]*(\.[a-zA-Z][a-zA-Z0-9_]*)+$/;
const PLAY_QUERY_KEYS = ['id', 'hl'];
const CONFIG_KEYS = ['appStoreUrl', 'badges', 'playStoreUrl', 'playBadges', 'showGooglePlay', 'copyrightYear'];
/** The copyright year of the footers: set by hand, never taken from the clock, so builds are repeatable. */
const YEAR = /^\d{4}$/;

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
  const { appStoreUrl, badges, playStoreUrl, playBadges, showGooglePlay, copyrightYear } = config;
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
  // Optional: left out, the Google Play badge shows whenever its link is set.
  if (showGooglePlay !== undefined && typeof showGooglePlay !== 'boolean') {
    problems.push('"showGooglePlay" must be true or false.');
  }
  if (typeof copyrightYear !== 'string' || !YEAR.test(copyrightYear)) {
    problems.push('"copyrightYear" must be a year in quotes, like "2026".');
  }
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
 * The size of a PNG and the box its visible pixels span (bottom and right exclusive), or null for a
 * file this reader does not handle or one without a visible pixel.
 */
export function pngVisibleBox(bytes) {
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
  let left = width;
  let right = -1;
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
        left = Math.min(left, x);
        right = Math.max(right, x + 1);
      }
    }
    previous = row;
  }
  return top === -1 ? null : { width, height, top, bottom, left, right };
}

/**
 * The size of a PNG and the rows its visible pixels span (bottom exclusive), or null for a file
 * this reader does not handle or one without a visible pixel. Google's badge files carry clear
 * space as transparent pixels, which the badge height on the page must leave out.
 */
export function pngVisibleRows(bytes) {
  const box = pngVisibleBox(bytes);
  return box === null ? null : { width: box.width, height: box.height, top: box.top, bottom: box.bottom };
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

/** The lead of each home page: the hero's intro, which the description and Open Graph repeat. */
export const LEAD = {
  en: 'On & Off is a shift work calendar. Set your rotation once and see every shift, its hours and your days off for years ahead.',
  tr: 'On & Off bir vardiya ve nöbet takvimi. Döngünü bir kez gir; her vardiyayı, saatlerini ve izin günlerini yıllarca önceden gör.',
};

/** The app's name on the App Store and Google Play: the title of each home page. Elsewhere the brand is "On & Off". */
export const STORE_NAME = {
  en: 'On & Off: Shift Work Calendar',
  tr: 'On & Off: Vardiya Takvimi',
};

const META = {
  home: {
    en: { title: STORE_NAME.en, description: LEAD.en },
    tr: { title: STORE_NAME.tr, description: LEAD.tr },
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

// The badge alt texts are the words printed on the badges (WCAG 1.1.1, 2.5.3).
const STORE = {
  en: {
    availability: 'Coming soon to the App Store',
    badgeAlt: 'Download on the App Store',
    playBadgeAlt: 'Get it on Google Play',
  },
  tr: {
    availability: "Yakında App Store'da",
    badgeAlt: "App Store'dan indirin",
    playBadgeAlt: 'İndirin Google Play',
  },
};

const OG_LOCALE = { en: 'en_US', tr: 'tr_TR' };

const IMPRESSUM_ROUTE = 'impressum/';

/* ---------- Quiet Tap Studio (qts-design: src/design/, copied from the studio; see the README) ---------- */

export const STUDIO = {
  name: 'Quiet Tap Studio',
  home: { en: 'https://quiettapstudio.com/', tr: 'https://quiettapstudio.com/tr/' },
};

/** The studio's other app, in the footer's list of apps. */
export const BREASTFEED_BUTTON = {
  name: { en: 'Breastfeed Button', tr: 'Emzirme Butonu' },
  href: {
    en: 'https://quiettapstudio.com/breastfeed-button/',
    tr: 'https://quiettapstudio.com/tr/breastfeed-button/',
  },
};

/** The studio's profiles, in this order; the glyphs are Simple Icons' files in src/design/social/. */
export const SOCIAL = [
  {
    icon: 'instagram',
    url: 'https://www.instagram.com/quiettapstudio/',
    label: { en: 'Quiet Tap Studio on Instagram', tr: "Instagram'da Quiet Tap Studio" },
  },
  {
    icon: 'tiktok',
    url: 'https://www.tiktok.com/@quiet.tap.studio',
    label: { en: 'Quiet Tap Studio on TikTok', tr: "TikTok'ta Quiet Tap Studio" },
  },
  {
    icon: 'x',
    url: 'https://x.com/quiettapstudio',
    label: { en: 'Quiet Tap Studio on X', tr: "X'te Quiet Tap Studio" },
  },
  {
    icon: 'facebook',
    url: 'https://www.facebook.com/profile.php?id=61597666083852',
    label: { en: 'Quiet Tap Studio on Facebook', tr: "Facebook'ta Quiet Tap Studio" },
  },
];

/** Words of the shared parts, per page language. */
const UI = {
  en: {
    skip: 'Skip to content',
    languageButton: 'EN – Language: English',
    chooseLanguage: 'Choose language',
    contents: 'Contents',
    backToTop: 'Back to top',
    tagline: 'Small, calm apps.',
    runBy: (owner) => `Quiet Tap Studio is run by ${owner}.`,
    apps: 'Apps',
    studio: 'Studio',
    contact: 'Contact',
    impressum: 'Impressum',
    websitePrivacy: 'Website privacy',
    follow: 'Follow',
    appNav: { home: 'Overview', privacy: 'Privacy', terms: 'Terms', support: 'Support' },
  },
  tr: {
    skip: 'İçeriğe geç',
    languageButton: 'TR – Dil: Türkçe',
    chooseLanguage: 'Dil seçin',
    contents: 'İçindekiler',
    backToTop: 'Başa dön',
    tagline: 'Küçük, sakin uygulamalar.',
    runBy: (owner) => `Quiet Tap Studio, ${owner} tarafından yürütülür.`,
    apps: 'Uygulamalar',
    studio: 'Stüdyo',
    contact: 'İletişim',
    impressum: 'Künye (Impressum)',
    websitePrivacy: 'Web sitesi gizliliği',
    follow: 'Takip et',
    appNav: { home: 'Genel bakış', privacy: 'Gizlilik', terms: 'Şartlar', support: 'Destek' },
  },
};

const LANG_NAMES = { en: 'English', tr: 'Türkçe' };

/** From a route to the site root, so that the site works under any sub-path. */
const rootFor = (route) => {
  const depth = route.split('/').filter(Boolean).length;
  return depth === 0 ? './' : '../'.repeat(depth);
};

const routeFor = (lang, route) => (lang === 'tr' ? `tr/${route}` : route);

const ICON = (size, paths) =>
  `<svg viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="2" ` +
  `stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${paths}</svg>`;

/**
 * The language menu at the right end of the header's logo row (qts-design 1.6.0, ADOPT.md): a button
 * (globe, code, chevron) that opens a popover with EN and TR by their own names. No script: the
 * popover API opens it and closes it on Esc and outside clicks. Each language leads to the same page
 * in that language; a page without a counterpart (the Impressum, the 404 page) leads to each
 * language's home page and marks its interface language aria-current="true" instead of "page".
 */
function languageMenu(root, switchTo, uiLang, ui) {
  const fallback = switchTo.current === null;
  const current = fallback ? uiLang : switchTo.current;
  const items = LANGS.map((lang) => {
    const mark = lang === current ? ` aria-current="${fallback ? 'true' : 'page'}"` : '';
    const check = lang === current ? ICON(16, '<path d="m5 12.5 4.5 4.5L19 7.5"/>').replace('<svg ', '<svg class="lang-check" ') : '';
    return `<li><a href="${root}${switchTo[lang]}" lang="${lang}" hreflang="${lang}"${mark}>${check}${LANG_NAMES[lang]}</a></li>`;
  });
  return (
    `<div class="lang-picker">\n` +
    `<button class="lang-button" type="button" popovertarget="lang-menu" aria-label="${escapeHtml(ui.languageButton)}">` +
    ICON(16, '<circle cx="12" cy="12" r="9"/><path d="M3 12h18"/><path d="M12 3c2.5 2.6 3.75 5.6 3.75 9S14.5 18.4 12 21c-2.5-2.6-3.75-5.6-3.75-9S9.5 5.6 12 3z"/>').replace('<svg ', '<svg class="lang-globe" ') +
    `<span class="lang-code">${current.toUpperCase()}</span>` +
    ICON(12, '<path d="m6 9 6 6 6-6"/>').replace('<svg ', '<svg class="lang-chevron" ') +
    `</button>\n` +
    `<div class="lang-menu" id="lang-menu" popover>\n<nav aria-label="${escapeHtml(ui.chooseLanguage)}">\n<ul role="list">\n${items.join('\n')}\n</ul>\n</nav>\n</div>\n` +
    `</div>`
  );
}

/**
 * A platform's glyph from src/design/social/<icon>.svg (Simple Icons, unmodified files), inlined so
 * it takes the text colour. Decorative: the link carries the name.
 */
export function socialIcon(icon) {
  const svg = readSrc(`design/social/${icon}.svg`);
  const viewBox = svg.match(/viewBox="([^"]+)"/)?.[1];
  const paths = [...svg.matchAll(/<path d="([^"]+)"\/>/g)].map(([, d]) => `<path d="${d}"/>`);
  if (!viewBox || paths.length === 0) throw new Error(`Not a Simple Icons glyph: src/design/social/${icon}.svg`);
  return `<svg viewBox="${viewBox}" width="24" height="24" fill="currentColor" aria-hidden="true" focusable="false">${paths.join('')}</svg>`;
}

const socialItems = (lang) =>
  SOCIAL.map(
    ({ url, icon, label }) =>
      `<li><a class="social-link" href="${escapeHtml(url)}" rel="me noopener" aria-label="${escapeHtml(label[lang])}">${socialIcon(icon)}</a></li>`,
  ).join('\n');

/** On & Off (this site, in the page language) and the studio's other app. */
const footerApps = (root, lang) =>
  `<li><a href="${root}${routeFor(lang, '')}">On &amp; Off</a></li>\n` +
  `<li><a href="${BREASTFEED_BUTTON.href[lang]}">${escapeHtml(BREASTFEED_BUTTON.name[lang])}</a></li>`;

/** Overview · Privacy · Terms · Support as pills, the current page marked: on the sub-pages only. */
function appNav(page, root, ui) {
  if (page.kind === undefined || page.kind === 'home') return '';
  const items = Object.entries(ROUTES)
    .map(([kind, route]) => {
      const current = kind === page.kind ? ' aria-current="page"' : '';
      return `<li><a class="pill" href="${root}${routeFor(page.lang, route)}"${current}>${escapeHtml(ui.appNav[kind])}</a></li>`;
    })
    .join('\n');
  return fill(readSrc('design/partials/app-nav.html'), {}, {
    appName: 'On &amp; Off',
    appNavItems: items,
    lang: page.lang,
  });
}

/** Contents list from the <h2 id="…" data-toc> headings of a page. */
export function tableOfContents(html) {
  return [...html.matchAll(/<h2 id="([a-z0-9-]+)" data-toc>([\s\S]*?)<\/h2>/g)]
    .map(([, id, text]) => `<li><a href="#${id}">${text}</a></li>`)
    .join('\n');
}

const TO_TOP_ICON =
  '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" ' +
  'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M12 19V5"/><path d="m5 12 7-7 7 7"/></svg>';

/* ---------- Store badges (the studio's layout: qts.css, appStoreBadgeLayout, playBadgeLayout) ---------- */

const round2 = (value) => Math.round(value * 100) / 100;
// Clear space around a badge: a quarter of its height (Apple and Google).
const CLEAR_SPACE = BADGE_HEIGHT / 4;

/**
 * Size and padding of a Google Play badge PNG: its visible artwork exactly as high as the App Store
 * badge, with clear space of a quarter of that height on every side, the file's own transparent
 * margin counting towards it. CSS sizes are exact to 1/100 px; width and height attributes (rounded
 * up) only reserve the space. Null for a file the build cannot measure.
 */
export function playBadgeLayout(png) {
  const box = pngVisibleBox(png);
  const size = playBadgeSize(png);
  if (box === null || size === null) return null;
  const scale = BADGE_HEIGHT / (box.bottom - box.top);
  const pad = (margin) => round2(Math.max(0, CLEAR_SPACE - margin * scale));
  return {
    ...size,
    cssHeight: round2(box.height * scale),
    visibleHeight: round2((box.bottom - box.top) * scale),
    padTop: pad(box.top),
    padRight: pad(box.width - box.right),
    padBottom: pad(box.height - box.bottom),
    padLeft: pad(box.left),
    insetX: round2(box.left * scale),
  };
}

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
  // The height is also set inline: the base rule img { height: auto } would draw the SVG at its own 40 px.
  return (
    `<a class="app-store-badge" style="padding:${CLEAR_SPACE}px;margin-left:-${CLEAR_SPACE}px" href="${escapeHtml(config.appStoreUrl)}">` +
    `<img src="${root}${path}" width="${width}" height="${BADGE_HEIGHT}" style="height:${BADGE_HEIGHT}px" alt="${escapeHtml(STORE[lang].badgeAlt)}"></a>`
  );
}

/** The Play listing for a page language: the configured link in English, with hl=tr in Turkish. */
export function playListingUrl(url, lang) {
  if (lang === 'en') return url;
  const listing = new URL(url);
  listing.searchParams.set('hl', lang);
  return listing.href;
}

/**
 * The Google Play badge, linked, or null while the link or a usable badge file is missing, or while
 * "showGooglePlay" is false (the only place the build reads it).
 */
function playStoreBadge(lang, root, config, images, warn) {
  if (config.playStoreUrl === null || config.showGooglePlay === false) return null;
  const path = config.playBadges[lang];
  const png = images.get(path);
  if (png === undefined) {
    warn(`No Google Play badge at src/${path}: the ${lang} home page leaves it out.`);
    return null;
  }
  const layout = playBadgeLayout(png);
  if (layout === null) {
    warn(`src/${path} is no PNG the build can measure: the ${lang} home page leaves it out.`);
    return null;
  }
  const { width, height, cssHeight, padTop, padRight, padBottom, padLeft, insetX } = layout;
  const style = `padding:${padTop}px ${padRight}px ${padBottom}px ${padLeft}px;margin-left:-${round2(padLeft + insetX)}px`;
  return (
    `<a class="play-badge" style="${style}" href="${escapeHtml(playListingUrl(config.playStoreUrl, lang))}">` +
    `<img src="${root}${path}" width="${width}" height="${height}" style="height:${cssHeight}px" alt="${escapeHtml(STORE[lang].playBadgeAlt)}"></a>`
  );
}

/**
 * The official badges, linked, side by side, App Store first; without the App Store badge, its
 * availability line. The badge files themselves are copied unmodified.
 */
function storeBlock(lang, root, config, images, warn) {
  const apple = appStoreBadge(lang, root, config, images, warn);
  const play = playStoreBadge(lang, root, config, images, warn);
  const badges = [apple, play].filter((badge) => badge !== null);
  return (
    '<div class="store-area">' +
    (badges.length > 0 ? `<div class="store-badges">${badges.join('')}</div>` : '') +
    (apple === null ? `<p class="availability">${escapeHtml(STORE[lang].availability)}</p>` : '') +
    '</div>'
  );
}

/**
 * The landscape share image of each language (1200 × 630, rendered from design/og/og.html by
 * scripts/render-og.mjs into src/img/og/), and its text alternative.
 */
export const SHARE_IMAGE = {
  path: (lang) => `img/og/onandoff-${lang}.png`,
  width: 1200,
  height: 630,
  type: 'image/png',
  alt: {
    en: 'On & Off: Your shifts, with the hours. Shift work calendar for iPhone and Android.',
    tr: 'On & Off: Vardiyan, saatleriyle. iPhone ve Android için vardiya ve nöbet takvimi.',
  },
};

/**
 * Open Graph and Twitter tags of every page but the 404 page: the page's title, description and
 * address (`url`, the same as its canonical link), and
 * the share image of its language by absolute URL (the Impressum, in German and English, uses English).
 */
function socialMeta(lang, meta, url) {
  const image = `${SITE_URL}${SHARE_IMAGE.path(lang)}`;
  return [
    ['property', 'og:type', 'website'],
    ['property', 'og:title', meta.title],
    ['property', 'og:description', meta.description],
    ['property', 'og:url', url],
    ['property', 'og:image', image],
    ['property', 'og:image:width', String(SHARE_IMAGE.width)],
    ['property', 'og:image:height', String(SHARE_IMAGE.height)],
    ['property', 'og:image:type', SHARE_IMAGE.type],
    ['property', 'og:image:alt', SHARE_IMAGE.alt[lang]],
    ['property', 'og:locale', OG_LOCALE[lang]],
    ['name', 'twitter:card', 'summary_large_image'],
    ['name', 'twitter:image', image],
  ]
    .map(([kind, key, value]) => `<meta ${kind}="${key}" content="${escapeHtml(value)}">\n`)
    .join('');
}

function renderPage(page, identity, { config, images, warn }) {
  const { template, lang, uiLang, meta, switchTo, alternates, kind } = page;
  const root = page.root ?? rootFor(page.route);
  const ui = UI[uiLang];
  const content = readSrc(`pages/${template}`);
  const isPage = page.output !== '404.html';
  const url = `${SITE_URL}${page.route}`;
  const canonical = isPage ? `<link rel="canonical" href="${url}">\n` : '';
  const alternateLinks = (alternates ?? [])
    .map(([hreflang, target]) => `<link rel="alternate" hreflang="${hreflang}" href="${root}${target}">\n`)
    .join('');
  const layout = readSrc('layout.html')
    .replace('{{header}}', () => readSrc('design/partials/header.html'))
    .replace('{{footer}}', () => readSrc('design/partials/footer.html'))
    .replace('{{content}}', () => content);
  return fill(layout, identity, {
    root,
    lang,
    uiLang,
    title: escapeHtml(meta.title),
    description: escapeHtml(meta.description),
    canonical,
    alternates: alternateLinks,
    social: isPage ? socialMeta(uiLang, meta, url) : '',
    appStore: kind === 'home' ? storeBlock(lang, root, config, images, warn) : '',
    skipLabel: ui.skip,
    home: STUDIO.home[uiLang],
    siteName: STUDIO.name,
    languageMenu: languageMenu(root, switchTo, uiLang, ui),
    appNav: appNav(page, root, ui),
    tocLabel: ui.contents,
    toc: tableOfContents(content),
    footerTagline: escapeHtml(ui.tagline),
    runBy: escapeHtml(ui.runBy(identity.name)),
    appsLabel: escapeHtml(ui.apps),
    footerApps: footerApps(root, uiLang),
    studioLabel: escapeHtml(ui.studio),
    contact: escapeHtml(identity.email),
    contactLabel: escapeHtml(ui.contact),
    impressumHref: `${root}${IMPRESSUM_ROUTE}`,
    impressumLabel: escapeHtml(ui.impressum),
    // This site's privacy policy covers the website too, in its section "This website".
    websitePrivacyHref: `${root}${routeFor(uiLang, 'privacy/')}#website`,
    websitePrivacyLabel: escapeHtml(ui.websitePrivacy),
    followLabel: escapeHtml(ui.follow),
    footerSocial: socialItems(uiLang),
    year: config.copyrightYear,
    owner: escapeHtml(identity.name),
    toTop: `<a class="to-top" href="#top" lang="${uiLang}" aria-label="${escapeHtml(ui.backToTop)}">${TO_TOP_ICON}</a>`,
  });
}

/** Every page with its template, route, languages and meta, the 404 page last. */
export function sitePages() {
  const pages = [];
  for (const [kind, route] of Object.entries(ROUTES)) {
    const name = kind === 'home' ? 'index' : kind;
    const alternates = [
      ['en', route],
      ['tr', routeFor('tr', route)],
    ];
    for (const lang of LANGS) {
      pages.push({
        kind,
        template: `${name}.${lang}.html`,
        route: routeFor(lang, route),
        lang,
        uiLang: lang,
        meta: META[kind][lang],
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
    meta: {
      title: 'Impressum — On & Off',
      description: 'Impressum und Legal Notice von On & Off, Angaben gemäß § 5 DDG.',
    },
    switchTo: { current: null, en: '', tr: 'tr/' },
  });
  // Served for any missing path under the site, at any depth: its links start at the site's path.
  pages.push({
    template: '404.html',
    output: '404.html',
    root: SITE_PATH,
    lang: 'en',
    uiLang: 'en',
    meta: { title: 'Page not found — On & Off', description: 'Page not found. / Sayfa bulunamadı.' },
    switchTo: { current: null, en: '', tr: 'tr/' },
  });
  return pages;
}

/** Every file under src/<folder>, by its path from the output folder, as bytes. */
function readFolder(folder) {
  const files = new Map();
  const dir = join(SRC, folder);
  for (const name of readdirSync(dir, { recursive: true, encoding: 'utf8' }).sort()) {
    const path = join(dir, name);
    if (statSync(path).isFile()) files.set(`${folder}/${name.split(sep).join('/')}`, readFileSync(path));
  }
  return files;
}

/** The design system's stylesheet, served at the site root next to fonts/figtree/. */
export const DESIGN_CSS = 'qts.css';

/**
 * Every generated file, by its path from the output folder: text, and the images and fonts as
 * bytes. Throws on an invalid config or a leftover placeholder.
 */
export function renderSite(
  identity,
  { config = loadConfigOrThrow(), images = siteImages(), warn = () => {} } = {},
) {
  const problems = validateConfig(config);
  if (problems.length > 0) throw new Error(`site.config.json: ${problems.join(' ')}`);

  const files = new Map();
  for (const page of sitePages()) {
    files.set(page.output ?? `${page.route}index.html`, renderPage(page, identity, { config, images, warn }));
  }

  const leftovers = [...files].filter(([, html]) => /\{\{|\}\}/.test(html)).map(([path]) => path);
  if (leftovers.length > 0) {
    throw new Error(`Unfilled placeholders in: ${leftovers.join(', ')}`);
  }

  files.set(DESIGN_CSS, readSrc(`design/${DESIGN_CSS}`));
  files.set('styles.css', readSrc('styles.css'));
  files.set('.nojekyll', '');
  for (const [path, bytes] of images) files.set(path, bytes);
  for (const [path, bytes] of readFolder('fonts')) files.set(path, bytes);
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
