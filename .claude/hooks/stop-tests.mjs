#!/usr/bin/env node
// Claude Code Stop hook: runs npm test when tracked files changed, and sends Claude back (exit 2,
// the reason on stderr) when the tests fail. Gives up after 3 failures in a row in a session.
//
// "Changed" means: tracked files differ from HEAD, or HEAD moved since the last green run. The last
// green state and the failure count live in the system temp folder, never in the repository.
import { createHash } from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const MAX_FAILURES = 3;
const TEST_TIMEOUT_MS = 240_000; // the hook's own timeout in settings.json is 300 s

let input = {};
try {
  input = JSON.parse(readFileSync(0, 'utf8') || '{}');
} catch {
  // No or bad input: treat as a fresh session.
}
const root = resolve(process.env.CLAUDE_PROJECT_DIR ?? input.cwd ?? process.cwd());
const git = (...args) => spawnSync('git', args, { cwd: root, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });

const head = git('rev-parse', 'HEAD');
if (head.status !== 0) process.exit(0); // not a git repository: nothing to do
const diff = git('diff', 'HEAD', '--binary');
const dirty = diff.stdout.length > 0;
const fingerprint = createHash('sha256').update(head.stdout).update(diff.stdout).digest('hex');

const stateDir = join(tmpdir(), 'claude-stop-tests');
const stateFile = join(stateDir, `${createHash('sha256').update(root.toLowerCase()).digest('hex').slice(0, 16)}.json`);
let state = {};
try {
  state = JSON.parse(readFileSync(stateFile, 'utf8'));
} catch {
  // First run for this repository.
}
const save = () => {
  mkdirSync(stateDir, { recursive: true });
  writeFileSync(stateFile, JSON.stringify(state));
};

if (fingerprint === state.green) process.exit(0);
if (state.green === undefined && !dirty) {
  // First run and nothing uncommitted: take this commit as the starting point.
  state.green = fingerprint;
  save();
  process.exit(0);
}

const session = input.session_id ?? 'none';
if (state.session !== session) Object.assign(state, { session, failures: 0 });
if (state.failures >= MAX_FAILURES) {
  // Gave up for this session: let Claude stop, and tell the user.
  process.stdout.write(JSON.stringify({ systemMessage: `Stop hook: npm test failed ${MAX_FAILURES} times in a row this session; no longer blocking.` }));
  process.exit(0);
}

/** npm test with a time limit; on timeout the whole process tree is killed (also on Windows). */
function npmTest() {
  return new Promise((done) => {
    const child = spawn('npm test', { cwd: root, shell: true, windowsHide: true });
    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (chunk) => (stdout += chunk));
    child.stderr.on('data', (chunk) => (stderr += chunk));
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      if (process.platform === 'win32') spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
      else child.kill('SIGKILL');
    }, TEST_TIMEOUT_MS);
    child.on('close', (status) => {
      clearTimeout(timer);
      done({ status, stdout, stderr, timedOut });
    });
  });
}

const run = await npmTest();
if (run.status === 0 && !run.timedOut) {
  Object.assign(state, { green: fingerprint, failures: 0 });
  save();
  process.exit(0);
}

state.failures += 1;
save();
const output = `${run.stdout}\n${run.stderr}`;
const failing = output
  .split('\n')
  .filter((line) => /^\s*not ok \d+/.test(line) || /^# (tests|pass|fail|skipped) /.test(line))
  .slice(0, 40);
const reason = [
  run.timedOut
    ? `npm test did not finish within ${TEST_TIMEOUT_MS / 1000} s.`
    : `npm test failed (exit ${run.status}) after tracked files changed.`,
  ...failing,
  failing.length === 0 ? output.trim().split('\n').slice(-30).join('\n') : '',
  state.failures >= MAX_FAILURES
    ? `Failure ${state.failures} of ${MAX_FAILURES}: the hook will not block again this session. If you cannot fix it, tell the user the tests fail.`
    : `Fix the cause and finish again (failure ${state.failures} of ${MAX_FAILURES}).`,
]
  .filter(Boolean)
  .join('\n');
process.stderr.write(`${reason.slice(0, 6000)}\n`);
process.exit(2);
