# On & Off — website

Landing page, privacy policy, terms of use, support and legal notice for the On & Off app for iPhone and Android.

## Live pages

| Page | URL |
| --- | --- |
| Landing page (English) | https://aykutacarer.github.io/onandoff-site/ |
| Landing page (Turkish) | https://aykutacarer.github.io/onandoff-site/tr/ |
| Privacy policy (English) | https://aykutacarer.github.io/onandoff-site/privacy/ |
| Privacy policy (Turkish) | https://aykutacarer.github.io/onandoff-site/tr/privacy/ |
| Terms of use (English) | https://aykutacarer.github.io/onandoff-site/terms/ |
| Terms of use (Turkish) | https://aykutacarer.github.io/onandoff-site/tr/terms/ |
| Support (English) | https://aykutacarer.github.io/onandoff-site/support/ |
| Support (Turkish) | https://aykutacarer.github.io/onandoff-site/tr/support/ |
| Impressum (German and English, one page) | https://aykutacarer.github.io/onandoff-site/impressum/ |

## How it works

- `src/` is the source: `layout.html`, `design/` (the Quiet Tap Studio design system, see below), `pages/` (one template per page and language), `styles.css` (On & Off's few additions), `fonts/` and `img/`.
- `build.mjs` validates the configuration, renders every page and writes the result to `docs/`. It has no dependencies.
- GitHub Pages serves `docs/` from the `main` branch.
- Do not edit `docs/` by hand: the next build deletes and rewrites it.

## Design system

The site uses **qts-design 1.5.0**, the design system of Quiet Tap Studio, adopted from the studio repository aykutacarer.github.io (branch `brand/home`, commit ca9a4fcd02a6d2cc36990c67647f5a74fe93524a, folder `design/export/`, as its `ADOPT.md` describes).

- Copied unchanged: `qts.css` → `src/design/qts.css` (served as `/qts.css`), the header, footer and sub-navigation partials → `src/design/partials/`, the social glyphs and their `README.md` (Simple Icons, CC0) → `src/design/social/` (inlined into the footer, not served), the studio mark → `src/img/brand/qts-mark.svg`, Figtree → `src/fonts/figtree/`.
- Every page sets `<body data-app="onandoff">`, which turns on On & Off's accent set in `qts.css` (graphite #2F3A48 light, #C9D3DE dark).
- Do not edit these files here. When the studio publishes a new version, copy `design/export/` again and update the version and commit above; the tests compare the files with the studio's when its repository sits next to this one.
- The header links to the studio home; the footer lists On & Off and Breastfeed Button, Contact (the site's address as the `mailto:` target), this site's Impressum and the website section of this site's privacy policy (`privacy/#website`), and the studio's profiles. The trademark lines of Apple and Google are on the Impressum only.
- The v1.1 screenshots in `src/img/onandoff/{en,tr}/` are the studio's files (540 × 1102). The old `img/{en,tr}/shot-*.png` stay served so their addresses keep working.

## Build

Requires Node 22 or newer. There are no dependencies to install.

```sh
npm run build     # node build.mjs: writes docs/
npm run preview   # node build.mjs --preview: uses identity.example.json, writes preview/ (git-ignored)
npm test          # node --test (Chrome checks run where Chrome is installed; set CHROME_PATH if needed)
```

`test/baseline.json` and `test/content.snapshot.json` record every output path and id, and the visible text of the legal and support pages, as they were on `main` before the move to qts-design. They are not regenerated: the tests prove that no address, anchor or legal text changed.

## Configuration

**`site.config.json`** holds `appStoreUrl` and `badges` (the App Store badge file of each language), and `playStoreUrl` and `playBadges` (the Google Play badge file of each language).

- `"appStoreUrl": null` (before launch): the landing pages show "Coming soon to the App Store".
- An `https://apps.apple.com/…` link: the landing pages show the App Store badge from `src/img/badges/` (path set in `badges`), linked to the app, 48 px high with clear space of a quarter of its height. If a badge file is missing, that page keeps the "Coming soon" line and the build prints a warning.
- `"playStoreUrl": null`: no Google Play badge.
- An `https://play.google.com/store/apps/details?id=…` link (only `id` and `hl` allowed): the landing pages show Google's badge next to the App Store badge, linked to the app. The PNG files are Google's own badges from https://play.google.com/intl/en_us/badges/, unmodified; they include transparent clear space, so the build measures the visible pixels and sizes the image so that the visible badge is exactly as high as the 48 px App Store badge (Google: the same size as other store badges or larger), with the same padding as the studio's pages. If a badge file is missing or cannot be measured, that page leaves it out and the build prints a warning.
- Any other value stops the build.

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
