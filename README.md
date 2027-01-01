# On & Off — website

Landing page, privacy policy, terms of use, support and legal notice for the On & Off app for iPhone and Android.

## Live pages

| Page | URL |
| --- | --- |
| Landing page (English) | https://quiettapstudio.com/onandoff-site/ |
| Landing page (Turkish) | https://quiettapstudio.com/onandoff-site/tr/ |
| Privacy policy (English) | https://quiettapstudio.com/onandoff-site/privacy/ |
| Privacy policy (Turkish) | https://quiettapstudio.com/onandoff-site/tr/privacy/ |
| Terms of use (English) | https://quiettapstudio.com/onandoff-site/terms/ |
| Terms of use (Turkish) | https://quiettapstudio.com/onandoff-site/tr/terms/ |
| Support (English) | https://quiettapstudio.com/onandoff-site/support/ |
| Support (Turkish) | https://quiettapstudio.com/onandoff-site/tr/support/ |
| Impressum (German and English, one page) | https://quiettapstudio.com/onandoff-site/impressum/ |

## How it works

- `src/` is the source: `layout.html`, `design/` (the Quiet Tap Studio design system, see below), `pages/` (one template per page and language), `styles.css` (On & Off's few additions), `fonts/` and `img/`.
- `build.mjs` validates the configuration, renders every page and writes the result to `docs/`. It has no dependencies.
- GitHub Pages serves `docs/` from the `main` branch.
- Do not edit `docs/` by hand: the next build deletes and rewrites it.

## Design system

The site uses **qts-design 1.6.1**, the design system of Quiet Tap Studio, adopted from the studio repository aykutacarer.github.io (commit c6c5eee1d1ab16c05dd9609ff025fcbef6b3f735, branch `fix/footer-separation`, fast-forwarded into `main`; folder `design/export/`, as its `ADOPT.md` describes). 1.6.1 changes only `qts.css`: the footer on its own surface (#101A29 light, #02050A dark), always 96 px below the last section; `test/footer.test.mjs` measures it in Chrome with the studio's `test/footer-measure.mjs`, copied unchanged.

- Copied unchanged: `qts.css` → `src/design/qts.css` (served as `/qts.css`), the header, footer and sub-navigation partials → `src/design/partials/`, the social glyphs and their `README.md` (Simple Icons, CC0) → `src/design/social/` (inlined into the footer, not served), the studio mark → `src/img/brand/qts-mark.svg`, Figtree → `src/fonts/figtree/`.
- Every page sets `<body data-app="onandoff">`, which turns on On & Off's accent set in `qts.css` (graphite #2F3A48 light, #C9D3DE dark).
- Do not edit these files here. When the studio publishes a new version, copy `design/export/` again and update the version and commit above; the tests compare the files with the studio's when its repository sits next to this one.
- The header links to the studio home and ends, at the right of the same row, with the language menu of qts-design 1.6.0: a button showing the page's code (EN or TR; accessible name "EN – Language: English" / "TR – Dil: Türkçe") that opens a popover listing English and Türkçe. No script: the browser's popover API opens and closes it. Each language leads to the same page in that language; the Impressum and the 404 page lead to the two home pages and mark English with `aria-current="true"`.
- The footer lists On & Off and Breastfeed Button, Contact (the site's address as the `mailto:` target), this site's Impressum and the website section of this site's privacy policy (`privacy/#website`), and the studio's profiles. The trademark lines of Apple and Google are on the Impressum only.
- The v1.1 screenshots in `src/img/onandoff/{en,tr}/` are the studio's files (540 × 1102), byte for byte; `02-hours.png` is the studio's fixed version without the grey sheet band at the top. The old `img/{en,tr}/shot-*.png` stay served so their addresses keep working.

## Share images

Every page but the 404 page has a canonical link and `og:url` with its own address on `https://quiettapstudio.com/onandoff-site/` (from `SITE_URL` in `build.mjs`), and Open Graph and Twitter tags, with a landscape share image in its language (the Impressum uses English): `src/img/og/onandoff-en.png` and `src/img/og/onandoff-tr.png`, 1200 × 630, served at `https://quiettapstudio.com/onandoff-site/img/og/onandoff-{en,tr}.png`.

The design source is `design/og/og.html` (not published: the build only reads `src/`). It picks the language from the URL hash (`#en`, `#tr`) and loads qts.css, Figtree, the app icon, the month screenshot and the studio mark by relative path. To render both images again after a change to it or to the screenshots:

```sh
node scripts/render-og.mjs
```

The script uses the Chrome the tests use (`CHROME_PATH`, or the usual places) and no dependencies. It asks Chrome for the light colour scheme, checks that Figtree loaded and that the layout holds (headline on at most two lines, 48 px between text and phone), then takes each screenshot with `--headless --hide-scrollbars --force-device-scale-factor=1 --window-size=1200,630 --virtual-time-budget=3000 --screenshot`. It refuses to write an image that is not 1200 × 630, is 400 KB or more, or was taken before the fonts loaded (the page covers itself in red until then).

## Build

Requires Node 22 or newer. There are no dependencies to install.

```sh
npm run build     # node build.mjs: writes docs/
npm run preview   # node build.mjs --preview: uses identity.example.json, writes preview/ (git-ignored)
npm test          # node --test (Chrome checks run where Chrome is installed; set CHROME_PATH if needed)
```

`.gitattributes` keeps every text file LF on any checkout (also with `core.autocrlf=true`), and the files compared byte for byte with the studio's are never converted.

`test/baseline.json` and `test/content.snapshot.json` record every output path and id, and the visible text of the legal and support pages, as they were on `main` before the move to qts-design. They are not regenerated: the tests prove that no address, anchor or legal text changed.

## Configuration

**`site.config.json`** holds `appStoreUrl` and `badges` (the App Store badge file of each language), and `playStoreUrl` and `playBadges` (the Google Play badge file of each language).

- `"appStoreUrl": null` (before launch): the landing pages show "Coming soon to the App Store".
- An `https://apps.apple.com/…` link: the landing pages show the App Store badge from `src/img/badges/` (path set in `badges`), linked to the app, 48 px high with clear space of a quarter of its height. If a badge file is missing, that page keeps the "Coming soon" line and the build prints a warning.
- `"playStoreUrl": null`: no Google Play badge.
- `"showGooglePlay"` (`true` since Android 1.1): `false` hides the Google Play badge while keeping `playStoreUrl`. The Turkish page links to the listing with `&hl=tr`.
- An `https://play.google.com/store/apps/details?id=…` link (only `id` and `hl` allowed): the landing pages show Google's badge next to the App Store badge, linked to the app. The PNG files are Google's own badges from https://play.google.com/intl/en_us/badges/, unmodified; they include transparent clear space, so the build measures the visible pixels and sizes the image so that the visible badge is exactly as high as the 48 px App Store badge (Google: the same size as other store badges or larger), with the same padding as the studio's pages. If a badge file is missing or cannot be measured, that page leaves it out and the build prints a warning.
- Any other value stops the build.

`copyrightYear` in `site.config.json` (a year in quotes, now `"2027"`) is the year of the copyright line in every footer. The build never reads the clock, so the same source always builds the same `docs/` (tested with a faked clock). Change it once a year, if wanted, then run `npm run build` and commit `docs/`.

**`identity.json`** holds the publisher details for the legal pages. The build requires it and refuses to run with missing or placeholder values. It is git-ignored and must never be committed. Copy `identity.example.json` and fill in:

```json
{
  "name": "YOUR NAME",
  "street": "YOUR STREET AND NUMBER",
  "postalCode": "YOUR POSTAL CODE",
  "city": "YOUR CITY",
  "countryDe": "YOUR COUNTRY IN GERMAN",
  "countryEn": "YOUR COUNTRY IN ENGLISH",
  "email": "YOUR CONTACT EMAIL",
  "phone": "",
  "vatId": ""
}
```

`phone` and `vatId` are optional; all other keys are required.

## Contact

app.onandoff@gmail.com

## License

Content and code: all rights reserved.
