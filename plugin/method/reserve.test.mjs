// Tests of the booking of a review round: plugin/method/reserve.mjs, and plugin/bin/method-reserve run as Claude runs
// it, a Node process in the project's folder. Every case happens in temporary folders: projects with the method, git
// repositories with worktrees made on the spot, and folders outside them that must stay untouched.

import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile, execFileSync, spawnSync } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { checkRequest } from './format.mjs';
import { AWAITING, Refusal, bookFrom, bookingRoot, nextNumber, reserve } from './reserve.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const BIN = path.join(HERE, '..', 'bin', 'method-reserve');
const CHECK = path.join(HERE, '..', 'bin', 'method-check');
const SKILL = path.join(HERE, '..', 'skills', 'review', 'SKILL.md');
// The fixture's reviews: folder `reviews`, from R-40.
const MANIFEST = JSON.parse(fs.readFileSync(path.join(HERE, 'fixtures', 'method.json'), 'utf8'));

// The environment of the commands: English, and no git variable that would point git at another repository.
const ENV = { ...process.env };
for (const name of ['ZORDON_CC_LANG', 'GIT_DIR', 'GIT_WORK_TREE', 'GIT_COMMON_DIR', 'GIT_INDEX_FILE']) delete ENV[name];

const tempDirs = [];
after(() => { for (const folder of tempDirs) fs.rmSync(folder, { recursive: true, force: true }); });
const tempDir = (prefix) => {
  const folder = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), prefix)));
  tempDirs.push(folder);
  return folder;
};

// A project of the method with its review folder; `manifest` replaces keys of the fixture's.
function project(root = tempDir('reserve-'), manifest = {}) {
  fs.mkdirSync(path.join(root, '.claude'), { recursive: true });
  fs.writeFileSync(path.join(root, '.claude', 'method.json'), JSON.stringify({ ...MANIFEST, ...manifest }, null, 2));
  fs.mkdirSync(path.join(root, 'reviews'), { recursive: true });
  return root;
}
// What a folder holds, sorted: a booking that must touch nothing leaves it as it was.
const names = (folder) => fs.readdirSync(folder).sort();

const git = (cwd, ...args) => execFileSync('git', ['-c', 'user.name=test', '-c', 'user.email=test@example.com',
  '-c', 'init.defaultBranch=main', ...args], { cwd, env: ENV, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });

// A repository whose main working folder holds a committed project of the method, at `inside`, and a sibling worktree
// next to it. `separate` keeps the git folder apart, in meta.git.
function repository({ separate = false, inside = '' } = {}) {
  const base = tempDir('reserve-git-');
  const main = path.join(base, 'main');
  fs.mkdirSync(main);
  if (separate) git(base, 'init', '-q', `--separate-git-dir=${path.join(base, 'meta.git')}`, main);
  else git(main, 'init', '-q');
  const home = project(path.join(main, inside));
  fs.writeFileSync(path.join(home, 'reviews', '.keep'), '');
  git(main, 'add', '-A');
  git(main, 'commit', '-q', '-m', 'the method');
  const sibling = path.join(base, 'sibling');
  git(main, 'worktree', 'add', '-q', sibling, '-b', 'side');
  return { base, main, home, sibling, there: path.join(sibling, inside) };
}

// method-reserve as Claude runs it, from `cwd`.
function run(cwd, args = [], env = {}) {
  return spawnSync(process.execPath, [BIN, ...args], { cwd, env: { ...ENV, ...env }, encoding: 'utf8' });
}
function booked(r) {
  assert.equal(r.stderr, '');
  assert.equal(r.status, 0);
  const [id, request, feedback, ...rest] = r.stdout.split('\n');
  assert.deepEqual(rest, ['']);
  return { id, request, feedback };
}
// A refusal: exit 1, one line on stderr, nothing on stdout.
function refused(r, pattern) {
  assert.equal(r.stdout, '');
  assert.equal(r.status, 1, r.stderr);
  assert.match(r.stderr, pattern);
  assert.equal(r.stderr.split('\n').length, 2, r.stderr);
}
const pair = (n) => [`feedback-R-${n}.md`, `request-R-${n}.md`];
// A path inside a regular expression, read as it is written.
const literal = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

test('method-reserve books from `from` on, the next number each time, and prints the ID and two absolute paths', () => {
  assert.ok(fs.statSync(BIN).mode & 0o111);
  const root = project();
  // Not in a git repository, as git itself says: the project books in its own folder.
  assert.equal(spawnSync('git', ['-C', root, 'rev-parse'], { env: ENV }).status, 128);
  const reviews = path.join(root, 'reviews');
  const first = booked(run(root, ['--type', 'code', '--plan', 'onboarding', '--batches', 'D3, D4']));
  assert.deepEqual(first, { id: 'R-40', request: path.join(reviews, 'request-R-40.md'), feedback: path.join(reviews, 'feedback-R-40.md') });
  assert.match(fs.readFileSync(first.request, 'utf8'),
    /^ID: R-40\nType: code\nPlan: onboarding\nBatches: D3, D4\n<!-- Booked on \d{4}-\d\d-\d\d \d\d:\d\d with method-reserve\. [^\n]+ -->\n$/);
  assert.equal(fs.readFileSync(first.feedback, 'utf8'), '<!-- awaiting review -->\n');
  // From a subfolder, with no options: only `ID:` and the comment.
  fs.mkdirSync(path.join(root, 'src'));
  const second = booked(run(path.join(root, 'src')));
  assert.equal(second.id, 'R-41');
  assert.match(fs.readFileSync(second.request, 'utf8'), /^ID: R-41\n<!-- [^\n]+ -->\n$/);
  // The highest number any name holds wins over `from`; the comment speaks the person's language.
  fs.writeFileSync(path.join(reviews, 'request-R-57.md'), 'ID: R-57\n');
  fs.writeFileSync(path.join(reviews, 'old-feedback-R-60-draft.md'), '');
  const third = booked(run(root, [], { ZORDON_CC_LANG: 'it' }));
  assert.equal(third.id, 'R-61');
  assert.match(fs.readFileSync(third.request, 'utf8'), /^ID: R-61\n<!-- Prenotata il [^\n]+ -->\n$/);
  // A `from` above every number found is respected.
  const high = project(undefined, { reviews: { folder: 'reviews', from: 'R-500' } });
  fs.writeFileSync(path.join(high, 'reviews', 'request-R-90.md'), '');
  assert.equal(booked(run(high)).id, 'R-500');
  // Who reviews is a choice, and a booking does not need it: one that cannot be read refuses none.
  assert.equal(booked(run(project(undefined, { reviews: { folder: 'reviews', from: 'R-40', reviewer: 'Codex' } }))).id, 'R-40');
});

test('two bookings together: the one that finds its number taken a moment after seeing it free takes the next, and replaces nothing', () => {
  const folder = path.join(project(), 'reviews');
  assert.equal(nextNumber(folder, 40), 40);
  // Another booking has just created its request and not yet its feedback: the window between its two steps.
  const theirs = 'ID: R-40\n<!-- the other booking -->\n';
  fs.writeFileSync(path.join(folder, 'request-R-40.md'), theirs);
  const ours = bookFrom(folder, 40, (n) => `ID: R-${n}\n<!-- ours -->\n`);
  assert.deepEqual(ours, { id: 'R-41', request: path.join(folder, 'request-R-41.md'), feedback: path.join(folder, 'feedback-R-41.md') });
  assert.equal(fs.readFileSync(path.join(folder, 'request-R-40.md'), 'utf8'), theirs);
  assert.equal(fs.readFileSync(ours.request, 'utf8'), 'ID: R-41\n<!-- ours -->\n');
  assert.equal(fs.readFileSync(ours.feedback, 'utf8'), AWAITING);
  assert.deepEqual(names(folder), [...pair(41), 'request-R-40.md'].sort());
});

test('bookings started together, from the main folder and from a worktree, take distinct numbers in the main folder', async () => {
  const { main, sibling } = repository();
  const execute = promisify(execFile);
  const folders = [main, sibling, main, sibling, main, sibling, main, sibling];
  const runs = await Promise.all(folders.map((cwd) => execute(process.execPath, [BIN, '--type', 'code'], { cwd, env: ENV })));
  const ids = runs.map((r) => r.stdout.split('\n')[0]).sort((a, b) => a.slice(2) - b.slice(2));
  assert.deepEqual(ids, ['R-40', 'R-41', 'R-42', 'R-43', 'R-44', 'R-45', 'R-46', 'R-47']);
  const reviews = path.join(main, 'reviews');
  assert.deepEqual(names(reviews), ['.keep', ...[40, 41, 42, 43, 44, 45, 46, 47].flatMap(pair)].sort());
  for (let n = 40; n <= 47; n++) assert.match(fs.readFileSync(path.join(reviews, `request-R-${n}.md`), 'utf8'), new RegExp(`^ID: R-${n}\\nType: code\\n`));
  assert.deepEqual(names(path.join(sibling, 'reviews')), ['.keep']);
});

test('a booking from a sibling worktree lands in the verified main folder, also with a separate git directory', () => {
  const plain = repository();
  let b = booked(run(plain.sibling));
  assert.equal(b.request, path.join(plain.main, 'reviews', 'request-R-40.md'));
  // A git variable in the environment, which would point git at another repository, is not followed.
  const stray = repository();
  b = booked(run(plain.sibling, [], { GIT_DIR: path.join(stray.main, '.git'), GIT_WORK_TREE: stray.main }));
  assert.equal(b.request, path.join(plain.main, 'reviews', 'request-R-41.md'));
  assert.deepEqual(names(path.join(stray.main, 'reviews')), ['.keep']);
  assert.deepEqual(names(path.join(plain.sibling, 'reviews')), ['.keep']);
  // A project in a subfolder of the repository books in the same subfolder of the main folder.
  const nested = repository({ inside: path.join('apps', 'web') });
  b = booked(run(path.join(nested.there, 'reviews')));
  assert.equal(b.request, path.join(nested.home, 'reviews', 'request-R-40.md'));
  // A discovery ceiling at the sibling would stop git before its top, and the project would look outside git.
  b = booked(run(nested.there, [], { GIT_CEILING_DIRECTORIES: nested.sibling }));
  assert.equal(b.request, path.join(nested.home, 'reviews', 'request-R-41.md'));
  assert.deepEqual(names(path.join(nested.there, 'reviews')), ['.keep']);
  // A git folder kept apart: from the main folder itself, git names its own working folder.
  const apart = repository({ separate: true });
  b = booked(run(apart.main));
  assert.equal(b.request, path.join(apart.main, 'reviews', 'request-R-40.md'));
  // From the sibling, once the git folder names its working folder, as a submodule's does.
  git(apart.main, 'config', 'core.worktree', apart.main);
  b = booked(run(apart.sibling));
  assert.equal(b.request, path.join(apart.main, 'reviews', 'request-R-41.md'));
  assert.deepEqual(names(path.join(apart.sibling, 'reviews')), ['.keep']);
});

test('when git cannot confirm the main working folder, nothing is booked anywhere', () => {
  const untouched = (...repositories) => {
    for (const r of repositories) {
      for (const folder of [path.join(r.sibling, 'reviews'), path.join(r.main, 'reviews')]) {
        if (fs.existsSync(folder)) assert.deepEqual(names(folder), ['.keep'], folder);
      }
    }
  };
  // A git folder kept apart that does not name its working folder: git lists the git folder as the main one.
  const apart = repository({ separate: true });
  refused(run(apart.sibling), new RegExp(`^method-reserve: git does not lead from ${literal(path.join(apart.base, 'meta.git'))} to the main working folder of the repository \\(fatal: this operation must be run in a work tree\\): nothing booked\\.\n$`));
  // …or names a working folder of another repository.
  const other = repository();
  git(apart.main, 'config', 'core.worktree', other.main);
  refused(run(apart.sibling), new RegExp(`^method-reserve: ${literal(other.main)}, which git gives as the main working folder, is not the main working folder of the same repository: nothing booked\\.\n$`));
  // The main folder is gone: the sibling's git file leads nowhere, and that is not "no repository".
  const gone = repository();
  fs.rmSync(gone.main, { recursive: true });
  refused(run(gone.sibling), /^method-reserve: git cannot say which repository holds this project \(fatal: not a git repository: .*\): nothing booked\.\n$/);
  // A bare repository has no main working folder.
  const source = repository();
  const bare = path.join(source.base, 'bare.git');
  git(source.base, 'clone', '-q', '--bare', source.main, bare);
  const linked = path.join(source.base, 'linked');
  git(bare, 'worktree', 'add', '-q', linked, 'main');
  refused(run(linked), /^method-reserve: the repository is bare, so it has no main working folder to book in: nothing booked\.\n$/);
  assert.deepEqual(names(path.join(linked, 'reviews')), ['.keep']);
  // Without git, nothing can be confirmed, not even a folder outside git.
  const root = project();
  refused(run(root, [], { PATH: '' }), /^method-reserve: git cannot say which repository holds this project \(git is not installed, or not in the PATH\): nothing booked\.\n$/);
  assert.deepEqual(names(path.join(root, 'reviews')), []);
  untouched(apart, other, gone, source);
});

test('a git repository of its own on the way to the review folder, in the project path or in reviews.folder, is refused', () => {
  const own = (folder) => new RegExp(`^method-reserve: ${literal(folder)} is a git repository of its own, on the path to the review folder: reviews are booked only in the repository that holds the project, or outside git when the project is outside it\\. Nothing booked\\.\n$`);
  // The project at app, committed; then app becomes a repository of its own in the main folder. From the sibling, the
  // main folder is confirmed, but its app/reviews is no longer in that repository.
  const inner = repository({ inside: 'app' });
  git(inner.home, 'init', '-q');
  refused(run(inner.there), own(inner.home));
  assert.deepEqual(names(path.join(inner.home, 'reviews')), ['.keep']);
  assert.deepEqual(names(path.join(inner.there, 'reviews')), ['.keep']);
  // reviews.folder is meta/reviews, and meta is a repository of its own: refused from the main folder itself, and from a
  // project outside git, where git finds no repository above the project but one below it. Also when meta's .git is a
  // file that leads to the root's own git folder (the same repository, with meta the top of another working folder),
  // and when meta's repository gives the root as its working folder: git then names the root, and meta/.git tells it.
  for (const kind of ['inside git', 'outside git', 'same git folder', 'core.worktree']) {
    const root = project(undefined, { reviews: { folder: 'meta/reviews', from: 'R-1' } });
    const meta = path.join(root, 'meta');
    fs.mkdirSync(path.join(meta, 'reviews'), { recursive: true });
    if (kind !== 'outside git') git(root, 'init', '-q');
    if (kind === 'same git folder') fs.writeFileSync(path.join(meta, '.git'), `gitdir: ${path.join(root, '.git')}\n`);
    else git(meta, 'init', '-q');
    if (kind === 'core.worktree') git(meta, 'config', 'core.worktree', root);
    refused(run(root), own(kind === 'core.worktree' ? path.join(meta, '.git') : meta));
    assert.deepEqual(names(path.join(meta, 'reviews')), [], kind);
  }
});

test('a slow, failing or unknown answer of git is refused, never taken for a folder outside git', async () => {
  const root = project();
  const fake = (body) => {
    const file = path.join(tempDir('fake-git-'), 'git');
    fs.writeFileSync(file, `#!${process.execPath}\n${body}\n`, { mode: 0o755 });
    return file;
  };
  const refusal = (git, timeout) => {
    try {
      bookingRoot(root, { git, timeout });
    } catch (e) {
      assert.ok(e instanceof Refusal, e.stack);
      return [e.code, e.params.why];
    }
    assert.fail('no refusal');
  };
  assert.deepEqual(refusal(fake('setTimeout(() => {}, 5000);'), 200), ['reserve.git', { code: 'reserve.gitTimeout', params: { seconds: 0.2 } }]);
  assert.deepEqual(refusal(fake("process.stderr.write('fatal: bad config line 1\\n'); process.exit(128);")), ['reserve.git', 'fatal: bad config line 1']);
  assert.deepEqual(refusal(fake("process.stderr.write('fatal: not a git repository: /gone/.git/worktrees/x\\n'); process.exit(128);")),
    ['reserve.git', 'fatal: not a git repository: /gone/.git/worktrees/x']);
  // An older git prints an option it does not know as it is.
  assert.deepEqual(refusal(fake("console.log('--path-format=absolute\\n/a\\n/b\\n/c');")), ['reserve.git', { code: 'reserve.gitAnswer' }]);
  assert.deepEqual(refusal(path.join(tempDir('no-git-'), 'git')), ['reserve.git', { code: 'reserve.gitMissing' }]);
  // git stopped at a filesystem boundary has not looked above it.
  assert.deepEqual(refusal(fake("process.stderr.write('fatal: not a git repository (or any parent up to mount point /Volumes/x)\\n'); process.exit(128);")),
    ['reserve.git', 'fatal: not a git repository (or any parent up to mount point /Volumes/x)']);
  // Only git's own "none here nor above" is a folder outside git.
  const none = fake("process.stderr.write('fatal: not a git repository (or any of the parent directories): .git\\n'); process.exit(128);");
  assert.deepEqual(bookingRoot(root, { git: none }), { root, sub: '', common: null });
  // git gets none of the person's GIT_ variables, which can stop its search early or point it elsewhere, and crosses
  // filesystems on its way up. This git tells the ones it got, as its error.
  const told = fake("const got = Object.keys(process.env).filter((k) => k.startsWith('GIT_')).sort().map((k) => `${k}=${process.env[k]}`);\n" +
    "process.stderr.write(`fatal: ${got.join(' ')}\\n`); process.exit(128);");
  refused(run(root, [], { PATH: path.dirname(told), GIT_CEILING_DIRECTORIES: root, GIT_DISCOVERY_ACROSS_FILESYSTEM: '0', GIT_CONFIG_PARAMETERS: "'core.bare'='true'" }),
    /^method-reserve: git cannot say which repository holds this project \(fatal: GIT_DISCOVERY_ACROSS_FILESYSTEM=1\): nothing booked\.\n$/);
  // The project is the main folder of a repository, as this git says, and then git fails inside its review folder, or
  // says that folder is in none: refused, never booked there.
  const repo = project();
  fs.mkdirSync(path.join(repo, '.git'));
  const top = JSON.stringify([path.join(repo, '.git'), path.join(repo, '.git'), repo].join('\n'));
  const inReviews = (body) => fake(`if (!process.argv[3].endsWith('reviews')) { console.log(${top}); process.exit(0); }\n${body}`);
  for (const [body, why] of [
    ["process.stderr.write('fatal: bad object HEAD\\n'); process.exit(128);", 'fatal: bad object HEAD'],
    ["process.stderr.write('fatal: not a git repository (or any of the parent directories): .git\\n'); process.exit(128);", { code: 'reserve.gitAnswer' }],
  ]) {
    await assert.rejects(reserve(repo, {}, { git: inReviews(body) }), (e) => {
      assert.deepEqual([e.code, e.params], ['reserve.git', { why }]);
      return true;
    });
  }
  assert.deepEqual(names(path.join(repo, 'reviews')), []);
});

test('numbers held by a feedback alone, or by a link, are not used again, and no link is followed', () => {
  const root = project();
  const folder = path.join(root, 'reviews');
  const outside = tempDir('outside-');
  const answer = 'Reply to: R-50\nOutcome: APPROVED\n';
  fs.writeFileSync(path.join(folder, 'feedback-R-50.md'), answer);
  assert.equal(nextNumber(folder, 40), 51);
  fs.symlinkSync(path.join(outside, 'nowhere.md'), path.join(folder, 'request-R-60.md'));
  assert.equal(nextNumber(folder, 40), 61);
  // At the number being booked, a link that leads nowhere, in place of the request or of the feedback, holds it.
  fs.symlinkSync(path.join(outside, 'request.md'), path.join(folder, 'request-R-61.md'));
  fs.symlinkSync(path.join(outside, 'feedback.md'), path.join(folder, 'feedback-R-62.md'));
  assert.equal(bookFrom(folder, 61, (n) => `ID: R-${n}\n`).id, 'R-63');
  assert.deepEqual(names(outside), []);
  assert.equal(fs.readFileSync(path.join(folder, 'feedback-R-50.md'), 'utf8'), answer);
  // The command, from the scan: the same.
  assert.equal(booked(run(root)).id, 'R-64');
  assert.deepEqual(names(outside), []);
});

test('a number the server could not link is never booked, and a name past nine digits holds nothing', () => {
  const root = project();
  const folder = path.join(root, 'reviews');
  // Ten digits are not a number the method books: the name holds nothing, and the bookings go on from `from`.
  fs.writeFileSync(path.join(folder, 'notes-R-1234567890.md'), '');
  assert.equal(nextNumber(folder, 40), 40);
  // A leading zero still holds its number: reading more names as holding one only wastes it.
  fs.writeFileSync(path.join(folder, 'old-request-R-045.md'), '');
  assert.equal(nextNumber(folder, 40), 46);
  // The largest number the server links is booked; the next one is refused, and nothing is created.
  fs.writeFileSync(path.join(folder, 'feedback-R-999999998.md'), '');
  assert.equal(booked(run(root)).id, 'R-999999999');
  const before = names(folder);
  refused(run(root), /^method-reserve: R-1000000000 is not a number Zordon can link to its review \(digits without a leading zero, at most 9\): nothing booked\.\n$/);
  // Also when the number tried first turns out taken, as when another booking takes it in between: the next one, past
  // the limit, is refused too.
  assert.throws(() => bookFrom(folder, 999999999, (n) => `ID: R-${n}\n`),
    (e) => e instanceof Refusal && e.code === 'reserve.number' && e.params.number === 1000000000);
  assert.deepEqual(names(folder), before);
});

test('a review folder that is a link, or under one, is refused, and nothing is created outside', () => {
  const outside = tempDir('outside-');
  const linked = project();
  fs.rmSync(path.join(linked, 'reviews'), { recursive: true });
  fs.symlinkSync(outside, path.join(linked, 'reviews'));
  refused(run(linked), new RegExp(`^method-reserve: ${literal(path.join(linked, 'reviews'))} is a link: reviews are booked only in real folders, never through a link\\. Nothing booked\\.\n$`));
  assert.deepEqual(names(outside), []);
  // The manifest's folder is meta/reviews, and meta leads outside, where a reviews folder waits.
  const under = project(undefined, { reviews: { folder: 'meta/reviews', from: 'R-1' } });
  fs.mkdirSync(path.join(outside, 'reviews'));
  fs.symlinkSync(outside, path.join(under, 'meta'));
  refused(run(under), new RegExp(`^method-reserve: ${literal(path.join(under, 'meta'))} is a link`));
  assert.deepEqual(names(path.join(outside, 'reviews')), []);
});

test('an existing feedback is never touched: when it appears before the booking creates it, the booking is told incomplete', async (t) => {
  const root = project();
  const folder = path.join(root, 'reviews');
  // Another writer creates feedback-R-40.md after the lookup, just before the booking opens it.
  const theirs = 'Reply to: R-40\nOutcome: APPROVED\n';
  const open = fs.openSync;
  t.mock.method(fs, 'openSync', (file, ...rest) => {
    if (String(file) === path.join(folder, 'feedback-R-40.md') && !fs.existsSync(file)) {
      const fd = open(file, 'wx');
      fs.writeSync(fd, theirs);
      fs.closeSync(fd);
    }
    return open(file, ...rest);
  });
  await assert.rejects(reserve(root), (e) => {
    assert.ok(e instanceof Refusal, e.stack);
    assert.deepEqual([e.code, e.params], ['reserve.incomplete', {
      number: 40, request: path.join(folder, 'request-R-40.md'), feedback: path.join(folder, 'feedback-R-40.md'),
      why: { code: 'reserve.exists', params: {} },
    }]);
    return true;
  });
  t.mock.restoreAll();
  assert.equal(fs.readFileSync(path.join(folder, 'feedback-R-40.md'), 'utf8'), theirs);
  assert.match(fs.readFileSync(path.join(folder, 'request-R-40.md'), 'utf8'), /^ID: R-40\n/);
  // A feedback already there before the booking looks holds its number: it is skipped, not touched.
  assert.equal(booked(run(root)).id, 'R-41');
  assert.equal(fs.readFileSync(path.join(folder, 'feedback-R-40.md'), 'utf8'), theirs);
});

test('refused, with nothing created: no manifest, a broken one, one that leads out, no reviews, a missing folder', () => {
  const outside = tempDir('no-method-');
  refused(run(outside), /^method-reserve: the current folder is not in a project with the method \(no \.claude\/method\.json in the folders above\): nothing booked\.\n$/);
  assert.deepEqual(names(outside), []);

  // Why it cannot be used is said by the command named here, which finds it from any folder of the project.
  const unusable = /^method-reserve: \.claude\/method\.json cannot be used, and method-check --manifest says why: nothing booked\.\n$/;
  const broken = project();
  fs.writeFileSync(path.join(broken, '.claude', 'method.json'), '{');
  refused(run(broken), unusable);

  // A manifest that is a link to a valid one outside the project is not read.
  const elsewhere = project();
  const leading = project();
  fs.rmSync(path.join(leading, '.claude', 'method.json'));
  fs.symlinkSync(path.join(elsewhere, '.claude', 'method.json'), path.join(leading, '.claude', 'method.json'));
  refused(run(leading), unusable);

  const { reviews, ...withoutReviews } = MANIFEST;
  assert.ok(reviews);
  const none = tempDir('no-reviews-');
  fs.mkdirSync(path.join(none, '.claude'));
  fs.mkdirSync(path.join(none, 'reviews'));
  fs.writeFileSync(path.join(none, '.claude', 'method.json'), JSON.stringify(withoutReviews));
  refused(run(none), /^method-reserve: \.claude\/method\.json has no "reviews", so this project books no reviews: nothing booked\.\n$/);

  const missing = project();
  fs.rmSync(path.join(missing, 'reviews'), { recursive: true });
  refused(run(missing), new RegExp(`^method-reserve: the review folder ${literal(path.join(missing, 'reviews'))} is not there: create it, or correct "reviews\\.folder" in \\.claude/method\\.json\\. Nothing booked\\.\n$`));
  assert.equal(fs.existsSync(path.join(missing, 'reviews')), false);

  for (const root of [broken, leading, none, elsewhere]) assert.deepEqual(names(path.join(root, 'reviews')), [], root);
});

test('used wrongly, method-reserve exits 2 with its usage and books nothing', () => {
  const root = project();
  const wrong = [['code'], ['--what', 'x'], ['--type'], ['--type', 'code', '--type', 'plan'], ['--type', 'review'],
    ['--plan', 'Onboarding'], ['--batches', 'D3'], ['--plan', 'x\nReviewer: y'], ['--plan', '']];
  for (const args of wrong) {
    const r = run(root, args);
    assert.equal(r.status, 2, JSON.stringify(args));
    assert.equal(r.stdout, '');
    assert.match(r.stderr, /^usage: method-reserve \[--type code\|plan\|consult\] \[--plan <plan id>\] \[--batches <codes>\]\n$/m);
  }
  assert.match(run(root, ['--plan', 'x\nReviewer: y']).stderr, /^method-reserve: --plan holds a line break or another control character/);
  const italian = run(root, ['--type', 'review'], { ZORDON_CC_LANG: 'it' });
  assert.equal(italian.status, 2);
  assert.match(italian.stderr, /^method-reserve: "review" non è un Type; i tipi sono code, plan, consult\.\nuso: method-reserve /);
  assert.deepEqual(names(path.join(root, 'reviews')), []);
});

test('the request just booked passes method-check, and so does it once completed as the skill teaches', () => {
  const root = project();
  const check = (file) => spawnSync(process.execPath, [CHECK, file], { cwd: root, env: ENV, encoding: 'utf8' });
  const b = booked(run(root, ['--type', 'code', '--plan', 'onboarding', '--batches', 'D3']));
  let r = check(b.request);
  assert.deepEqual([r.status, r.stdout, r.stderr], [0, 'reviews/request-R-40.md: in order.\n', '']);
  // The skill's complete request, with the booked number in place of its example's.
  const example = /````markdown\n(ID: R-42\n[\s\S]*?)\n````/.exec(fs.readFileSync(SKILL, 'utf8'))?.[1];
  assert.ok(example, 'the skill holds no complete request');
  const completed = `${example.replaceAll('R-42', b.id)}\n`;
  fs.writeFileSync(b.request, completed);
  r = check(b.request);
  assert.deepEqual([r.status, r.stdout, r.stderr], [0, 'reviews/request-R-40.md: in order.\n', '']);
  // Ready, not "being written": it has its prompt, and the lines a ready request needs.
  const { request, errors } = checkRequest(completed, 40);
  assert.deepEqual(errors, []);
  assert.ok(request.prompt?.includes('reviews/feedback-R-40.md'));
  assert.deepEqual(Object.keys(request.fields), ['ID', 'Type', 'Plan', 'Batches', 'Reviewer', 'Date', 'Version', 'Branch']);
});

// The reviewer gets none of the person's rules: the prompt to paste and the instructions Zordon puts in a project are
// all that can tell them which language to write the verdict in.
test('the reviewer is told to write in the language of the request, by the example prompt and by reviewer.md', () => {
  const flat = (text) => text.replace(/\s+/g, ' ');
  const prompt = /\n## Prompt to paste\n\n```text\n([\s\S]*?)\n```\n/.exec(fs.readFileSync(SKILL, 'utf8'))?.[1];
  assert.ok(prompt, 'the skill holds no example prompt');
  assert.ok(flat(prompt).includes('Then write, in the language of the request, only reviews/feedback-R-42.md, no other file'),
    'the example prompt names no language');
  assert.ok(prompt.length < 1000, `the example prompt has ${prompt.length} characters`);
  const reviewer = fs.readFileSync(path.join(HERE, '..', 'skills', 'adopt', 'reviewer.md'), 'utf8');
  assert.ok(flat(reviewer).includes('Write the outcome, in the language of the request, in `'),
    'reviewer.md names no language');
});
