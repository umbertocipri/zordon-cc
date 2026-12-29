// Tests of the check hook, plugin/method/hook.mjs, run as Claude Code runs it: a Node process with the tool call as
// JSON on stdin, whose answer is the JSON on stdout. Every case happens in temporary folders made of the fixtures: a
// project with the method, a folder without it, a folder outside both.

import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { performance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const HOOK = path.join(HERE, 'hook.mjs');
const fixture = (name) => fs.readFileSync(path.join(HERE, 'fixtures', name), 'utf8');
const MANIFEST = fixture('method.json');
const ONBOARDING = fixture('onboarding.md');

// A fixture with one piece replaced; the piece must be there, or the test would pass on nothing.
function replaced(text, original, replacement) {
  assert.ok(text.includes(original), `the fixture does not contain ${JSON.stringify(original)}`);
  return text.replace(original, replacement);
}
// A plan whose header breaks on one line, with a sentence in its text that the answer must never copy.
const UNIQUE = 'The quiet orchard keeps its ledger';
const BROKEN = replaced(replaced(ONBOARDING, 'title: The whole build, status: done', 'title: The whole build, status: finished'),
  '\n## ', `\n${UNIQUE}.\n\n## `);
const lineOf = (text, piece) => text.split('\n').findIndex((l) => l.includes(piece)) + 1;
// A plan whose only problem is a secret key: a warning, not an error.
const SECRET = replaced(ONBOARDING, '\n## ', '\nThe key sk-abcdefghijklmnopqrstuvwxyz0123 was pasted here.\n\n## ');

const tempDirs = [];
after(() => { for (const folder of tempDirs) fs.rmSync(folder, { recursive: true, force: true }); });
const tempDir = (prefix) => {
  const folder = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), prefix)));
  tempDirs.push(folder);
  return folder;
};
const write = (root, files) => {
  for (const [name, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(root, name)), { recursive: true });
    fs.writeFileSync(path.join(root, name), text);
  }
  return root;
};
const project = (files = {}) => write(tempDir('hook-'), { '.claude/method.json': MANIFEST, 'plans/onboarding.md': ONBOARDING, ...files });

// The hook as Claude Code starts it after an edit: `input` is the tool call, or a text sent as it is.
function hook(input, { session, language } = {}) {
  const env = { ...process.env };
  delete env.ZORDON_CC_LANG;
  if (language) env.ZORDON_CC_LANG = language;
  env.CLAUDE_PROJECT_DIR = session ?? os.tmpdir();
  env.ZORDON_HOME = path.join(os.tmpdir(), 'no-zordon-here'); // never the settings of who runs the tests
  const text = typeof input === 'string' || Buffer.isBuffer(input) ? input : JSON.stringify(input);
  const r = spawnSync(process.execPath, [HOOK], { input: text, env, cwd: env.CLAUDE_PROJECT_DIR, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stderr, '');
  return r.stdout === '' ? null : JSON.parse(r.stdout);
}
const edit = (file, extra = {}) => ({ hook_event_name: 'PostToolUse', tool_name: 'Edit', tool_input: { file_path: file }, ...extra });
const contextOf = (answer) => {
  assert.deepEqual(Object.keys(answer), ['hookSpecificOutput']);
  assert.equal(answer.hookSpecificOutput.hookEventName, 'PostToolUse');
  return answer.hookSpecificOutput.additionalContext;
};

test('a file outside the method gets no answer, in under 100 ms', () => {
  // A plan with a broken header, in a folder without the method: the hook would block it if it looked.
  const outside = write(tempDir('no-method-'), { 'plans/onboarding.md': BROKEN });
  const file = path.join(outside, 'plans', 'onboarding.md');
  const input = JSON.stringify(edit(file));
  const env = { ...process.env, CLAUDE_PROJECT_DIR: outside, ZORDON_HOME: path.join(os.tmpdir(), 'no-zordon-here') };
  const times = [];
  for (let i = 0; i < 5; i++) {
    const start = performance.now();
    const r = spawnSync(process.execPath, [HOOK], { input, env, cwd: outside, encoding: 'utf8' });
    times.push(performance.now() - start);
    assert.deepEqual([r.status, r.stdout, r.stderr], [0, '', '']);
  }
  assert.ok(Math.min(...times) < 100, `the fastest of five runs took ${Math.round(Math.min(...times))} ms`);
});

test('in a project with the method, a file the manifest does not name gets no answer', () => {
  const root = project({ 'notes/onboarding.md': BROKEN, 'README.md': '---\nformat: 1\nnot a plan\n' });
  assert.equal(hook(edit(path.join(root, 'notes', 'onboarding.md')), { session: root }), null);
  assert.equal(hook(edit(path.join(root, 'README.md')), { session: root }), null);
});

test('a broken plan is blocked, with the line and the fact, and without the text of the file', () => {
  const root = project({ 'plans/onboarding.md': BROKEN });
  const answer = hook(edit(path.join(root, 'plans', 'onboarding.md')), { session: root });
  assert.deepEqual(Object.keys(answer), ['decision', 'reason']);
  assert.equal(answer.decision, 'block');
  assert.equal(answer.reason, [
    "The edit is saved, but the method's check finds errors in plans/onboarding.md: fix them in the file.",
    `plans/onboarding.md, line ${lineOf(BROKEN, 'code: T18g')}: "finished" is not a status of batch T18g; the statuses are todo, doing, done, dropped.`,
  ].join('\n'));
  assert.ok(!answer.reason.includes(UNIQUE));
});

test('the answer speaks Italian with ZORDON_CC_LANG=it', () => {
  const root = project({ 'plans/onboarding.md': BROKEN });
  const answer = hook(edit(path.join(root, 'plans', 'onboarding.md')), { session: root, language: 'it' });
  assert.equal(answer.reason, [
    'La modifica è salvata, ma il controllo del metodo trova errori in plans/onboarding.md: correggili nel file.',
    `plans/onboarding.md, riga ${lineOf(BROKEN, 'code: T18g')}: "finished" non è uno stato del lotto T18g; gli stati sono todo, doing, done, dropped.`,
  ].join('\n'));
});

test('a plan with only a warning gets context and no block, and the secret is not copied', () => {
  const root = project({ 'plans/onboarding.md': SECRET });
  const context = contextOf(hook(edit(path.join(root, 'plans', 'onboarding.md')), { session: root }));
  assert.equal(context, [
    "The method's check has warnings on plans/onboarding.md:",
    `plans/onboarding.md, line ${lineOf(SECRET, 'sk-')} (warning): this looks like a secret key (it starts with sk-): plans and prompts end up in commits, remove it.`,
  ].join('\n'));
  assert.ok(!context.includes('abcdefghij'));
});

test('a plan in order, a plan without a method header and a request numbered before `from` get no answer', () => {
  const root = project({
    'plans/old.md': '# A plan from before the adoption\n',
    'plans/other-tool.md': '---\nphase: 01\nplan: 02\n---\n# Another tool\n',
    'reviews/request-R-39.md': 'ID: R-39\nKind: code\n',
  });
  for (const file of ['plans/onboarding.md', 'plans/old.md', 'plans/other-tool.md', 'reviews/request-R-39.md']) {
    assert.equal(hook(edit(path.join(root, file)), { session: root }), null, file);
  }
});

test('a review request from `from` on is checked like a plan', () => {
  const root = project({ 'reviews/request-R-44.md': 'ID: R-45\n' });
  const answer = hook(edit(path.join(root, 'reviews', 'request-R-44.md')), { session: root });
  assert.equal(answer.decision, 'block');
  assert.match(answer.reason, /\nreviews\/request-R-44\.md, line 1: ID says "R-45", but this file is request R-44\.$/);
});

test('a relative path is the file of the session folder the input names', () => {
  const root = project({ 'plans/onboarding.md': BROKEN });
  const answer = hook(edit('plans/onboarding.md', { cwd: root }), { session: root });
  assert.equal(answer.decision, 'block');
});

test('a file reached through a link that leads out of the project gets no answer', () => {
  const outside = write(tempDir('outside-'), { 'onboarding.md': BROKEN });
  const root = project();
  fs.symlinkSync(path.join(outside, 'onboarding.md'), path.join(root, 'plans', 'linked.md'));
  assert.equal(hook(edit(path.join(root, 'plans', 'linked.md')), { session: root }), null);
});

test('a broken manifest is blocked when it is the file edited, and names no other file', () => {
  const root = project({ '.claude/method.json': replaced(MANIFEST, '"method": 1', '"method": 2'), 'plans/broken.md': BROKEN });
  const answer = hook(edit(path.join(root, '.claude', 'method.json')), { session: root });
  assert.equal(answer.decision, 'block');
  assert.match(answer.reason, /\n\.claude\/method\.json, line 2: method is 1\.$/);
  assert.equal(hook(edit(path.join(root, 'plans', 'broken.md')), { session: root }), null);
});

test('the manifest is known by its name when it is the file edited: a link that leads out is told, one inside is checked', () => {
  const BAD = replaced(MANIFEST, '"method": 1', '"method": 2'), outside = write(tempDir('outside-'), { 'method.json': MANIFEST });
  for (const [target, told] of [
    [() => path.join(outside, 'method.json'), /\n\.claude\/method\.json: is a link that leads out of the project[^\n]*$/],
    [(root) => path.join(root, 'config', 'method.json'), /\n\.claude\/method\.json, line 2: method is 1\.$/],
  ]) {
    const root = project({ 'config/method.json': BAD }), manifest = path.join(root, '.claude', 'method.json');
    fs.rmSync(manifest);
    fs.symlinkSync(target(root), manifest);
    const answer = hook(edit(manifest), { session: root });
    assert.equal(answer?.decision, 'block');
    assert.match(answer.reason, told);
  }
});

for (const [what, change, told] of [
  ['a choice', (m) => ({ ...m, options: { scale: 'huge' } }), /\n\.claude\/method\.json, line \d+: "huge" is not a value of scale;[^\n]*$/],
  ['who reviews', (m) => ({ ...m, reviews: { ...m.reviews, reviewer: 'Codex' } }), /\n\.claude\/method\.json, line \d+: reviews\.reviewer is a name[^\n]*$/],
]) test(`${what} that is not one is blocked when the manifest is the file edited, and the plans are still checked`, () => {
  const root = project({ '.claude/method.json': JSON.stringify(change(JSON.parse(MANIFEST)), null, 2), 'plans/broken.md': BROKEN });
  const answer = hook(edit(path.join(root, '.claude', 'method.json')), { session: root });
  assert.equal(answer.decision, 'block');
  assert.match(answer.reason, told);
  const plan = hook(edit(path.join(root, 'plans', 'broken.md')), { session: root });
  assert.equal(plan.decision, 'block');
  assert.doesNotMatch(plan.reason, /method\.json/);
  assert.equal(hook(edit(path.join(root, 'plans', 'onboarding.md')), { session: root }), null);
});

test('an input that cannot be read, or over the cap, says that the check did not run, where the method is in use', () => {
  const root = project();
  const unread = "The method's check did not run on this edit (the input of the hook is not the JSON of a Write or an Edit): if it touched a plan, a review request, or the file of the bugs or of the proposals, run method-check on that file.";
  for (const input of ['', 'not json', '{"tool_input": {}}', '{"tool_input": {"file_path": 7}}', 'null']) {
    assert.equal(contextOf(hook(input, { session: root })), unread, input);
  }
  const big = Buffer.alloc(16 * 1024 * 1024 + 1, ' ');
  assert.equal(contextOf(hook(big, { session: root })),
    "The method's check did not run on this edit (the input of the hook is over 16 MB): if it touched a plan, a review request, or the file of the bugs or of the proposals, run method-check on that file.");
  // In a session without the method nobody needs to know.
  const elsewhere = tempDir('no-method-');
  assert.equal(hook('not json', { session: elsewhere }), null);
  assert.equal(hook(big, { session: elsewhere }), null);
});

test('when the check fails on a file of the method, it says so and does not block', () => {
  const root = project();
  const file = path.join(root, 'plans', 'onboarding.md');
  fs.chmodSync(file, 0o000);
  try {
    const context = contextOf(hook(edit(file), { session: root }));
    assert.match(context, /^The method's check did not run on plans\/onboarding\.md \(EACCES: [^)]*\): if it is a plan, a review request, or the file of the bugs or of the proposals, run method-check on it\.$/);
  } finally {
    fs.chmodSync(file, 0o644);
  }
});

// Opening a pipe with its name waits for as long as nobody writes into it: Claude Code would stop each program at its cap,
// and the person would wait at every edit and at every start (B136).
test('a manifest that is not a normal file holds none of the programs that read it', { skip: process.platform === 'win32' && 'no named pipes' }, () => {
  const root = project(), manifest = path.join(root, '.claude', 'method.json'), file = path.join(root, 'plans', 'onboarding.md');
  fs.rmSync(manifest);
  assert.equal(spawnSync('mkfifo', [manifest]).status, 0);
  const env = { ...process.env, CLAUDE_PROJECT_DIR: root, ZORDON_HOME: tempDir('home-') };
  for (const [program, args, input, status, said] of [
    ['method/start.mjs', ['work'], { hook_event_name: 'SessionStart', source: 'startup', cwd: root }, 0, /cannot be used: `method-check --manifest` says why/],
    ['method/hook.mjs', [], edit(file), 0, /^$/], // no plan of a manifest that cannot be used: the start has said so
    ['method/hook.mjs', [], edit(manifest), 0, /method\.json: is not a normal file/],
    ['bin/method-check', [file], '', 1, /^\.claude\/method\.json: is not a normal file/],
    ['bin/method-reserve', ['--type', 'code'], '', 1, /cannot be used, and method-check --manifest says why: nothing booked/],
  ]) {
    const r = spawnSync(process.execPath, [path.join(HERE, '..', program), ...args], { input: JSON.stringify(input), env, cwd: root, encoding: 'utf8', timeout: 5000 });
    assert.equal(r.error, undefined, `${program} is still waiting`);
    assert.equal(r.status, status, program);
    assert.match(r.stdout + r.stderr, said, program);
  }
});

test('the plugin declares the hook after Write and Edit, in exec form, with a 5-second cap', () => {
  // The start hook, the other event of hooks.json, is checked in start.test.mjs.
  const hooks = JSON.parse(fs.readFileSync(path.join(HERE, '..', 'hooks', 'hooks.json'), 'utf8')).hooks;
  assert.deepEqual(hooks.PostToolUse, [{
    matcher: 'Write|Edit',
    hooks: [{ type: 'command', command: 'node', args: ['${CLAUDE_PLUGIN_ROOT}/method/hook.mjs'], timeout: 5 }],
  }]);
});
