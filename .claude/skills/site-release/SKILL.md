---
name: site-release
description: Release this site to GitHub Pages - fast-forward main from the current branch, push, wait for the Pages build, run the live checks and report them as a table. Use when asked to release, ship, publish or deploy the site, or to run the live checks.
allowed-tools: Bash(node .claude/skills/site-release/live-check.mjs*) Bash(node scripts/check-docs.mjs) Bash(npm test) Bash(gh run *) Bash(gh api repos/*/pages/builds/latest)
---

# site-release

Releases the work branch to `main` (GitHub Pages serves `main` `/docs`) and proves the live site.
Same procedure in both site repositories (aykutacarer.github.io and onandoff-site). Stop and report
at the first step that fails; never work around it.

## 1. Before (on the work branch, never on main)

1. `git status --porcelain` is empty, and the branch is not `main`.
2. `npm test` passes. Note the counts (tests, pass, fail, skipped).
3. `npm run build`, then `git status --porcelain` is still empty (docs/ and, in the studio repo,
   design/export/ are current). If the build changed files, stop: they belong in a commit first.
4. `node scripts/check-docs.mjs` passes (the CI check).
5. `git fetch origin` and `git merge-base --is-ancestor origin/main HEAD`: main must fast-forward.
   If not, stop and ask: do not rebase or merge on your own.

## 2. CI on the branch

1. `git push -u origin <branch>`.
2. Wait for the CI run of that commit: `gh run list --branch <branch> --commit <sha> --limit 1`,
   then `gh run watch <id> --exit-status`. Red CI: stop.

## 3. Fast-forward main and push

```sh
git switch main
git merge --ff-only <branch>
git push origin main
```

Only `--ff-only`. Never force-push (the ruleset refuses it anyway).

## 4. Wait for Pages and check the live site

```sh
node .claude/skills/site-release/live-check.mjs
```

It polls `gh api repos/<owner>/<repo>/pages/builds/latest` every 15 s (up to 10 min) until the build
of HEAD is `built`, then checks with cache-busting requests:

- every file of `docs/` answers 200 and is byte-identical to the committed file;
- every frozen id of `test/baseline.json` (plus the footer's `#website` on On & Off) is on its page;
- studio only: `/app-ads.txt` is byte-identical to `src/app-ads.txt`;
- the old `https://aykutacarer.github.io/…` addresses the apps link to answer one 301 to the same
  path on quiettapstudio.com, which answers 200.

Exit 0 when every row passes. A just-finished build can serve old bytes for a minute: run it once
more before calling a failure.

## 5. Report

Short: the table the script prints, the commit released (`git rev-parse --short HEAD`), the test
counts from step 1, and anything that failed with what you did about it.
