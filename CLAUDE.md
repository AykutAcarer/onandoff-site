# On & Off site (onandoff-site)

What the code does not show. README.md has the rest.

## Facts

- GitHub Pages serves `main` `/docs` at https://quiettapstudio.com/onandoff-site/ (the domain is set
  in the studio repository `../aykutacarer.github.io`). The old
  https://aykutacarer.github.io/onandoff-site/ addresses 301 there; the app links to them.
- One session maintains both site repositories. It is opened in `../aykutacarer.github.io`, whose
  Stop hook also runs the tests here. `cd` here for git (no `git -C`).
- `docs/` is build output: change `src/` or `site.config.json`, run `npm run build`, and commit
  `docs/` with the source.
- `qts.css`, the partials, social glyphs, studio mark and Figtree in `src/design/`, `src/img/brand/`
  and `src/fonts/` are copied byte for byte from the studio's `design/export/` (its `ADOPT.md`).
  Never edit them here; adopt a new studio version instead. The tests compare them with the studio's
  when `../aykutacarer.github.io` is next to this repository.
- `"showGooglePlay"` in `site.config.json` shows the Google Play badge (`true` since Android 1.1).
  Only the owner changes it.
- `test/baseline.json` and `test/content.snapshot.json` record main before qts-design. Never regenerate them.
- Node 22+, no dependencies (a test pins the npm scripts to build, preview, test). Windows, no OS
  sandbox: the deny rules in `.claude/settings.json` are the only guard and match command text
  only. Never route around a denied action; ask.

## Commands

- `npm test`: node --test (443 tests). Chrome checks run where Chrome is found (`CHROME_PATH`).
- `npm run build`: needs identity.json; writes `docs/`.
- `npm run preview`: uses identity.example.json, writes `preview/`.
- `node scripts/check-docs.mjs`: docs/ equals a fresh build, without identity.json (CI runs it).
- A Stop hook runs `npm test` when tracked files changed and sends you back when it fails.
- Releasing: the `site-release` skill. Work on a branch; main only moves by fast-forward.

## Rules

- Never read, print or commit `identity.json`: it is the owner's personal data, read only by the build and tests.
- Never rename or remove a URL or an id: the app and the store listings link to them and cannot be changed after release.
- Never edit a legal text (privacy, terms, Impressum in `src/pages/`): they are published legal statements; only the owner changes them, with a new version and date.
- Never force-push, `reset --hard`, `clean`, `checkout --`, `restore` or drop a stash: they destroy work that cannot be recovered.
