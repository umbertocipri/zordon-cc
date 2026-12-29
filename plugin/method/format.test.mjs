// Tests of format.mjs and of plugin/bin/method-check. Run with: node --test plugin/method/format.test.mjs, or with
// node --test from the root of the repository, which runs every test.
//
// The fixtures are invented examples with the shape of real ones: a manifest, two plans with the method header (the
// onboarding one also has a `## Next step`) and a review request. Every failing case is one of them with one piece
// changed, and must fail with exactly one problem, its own: the test checks its code, and that the problem composes
// in every catalog. Where the words themselves matter (the message on a bad status, the cap on text copied from the
// file, a secret never copied) the test also checks the sentence, in English and in Italian.

import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import * as f from './format.mjs';
import { translator } from './i18n.mjs';
import { manifestOf, methodOf, REGISTER_FILES } from './project.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const BIN = path.join(HERE, '..', 'bin', 'method-check');
const fixture = (name) => fs.readFileSync(path.join(HERE, 'fixtures', name), 'utf8');
const MANIFEST = fixture('method.json');
const { manifest } = f.readManifest(MANIFEST);
const ONBOARDING = fixture('onboarding.md');
const EDITOR = fixture('editor-rewrite.md');
const REQUEST = fixture('request-R-42.md');

const LANGUAGES = ['en', 'it'];
const CATALOGS = Object.fromEntries(LANGUAGES.map((l) => [l, JSON.parse(fs.readFileSync(path.join(HERE, 'locales', `${l}.json`), 'utf8'))]));
const say = Object.fromEntries(LANGUAGES.map((l) => [l, translator(l, CATALOGS[l], CATALOGS.en)]));

// A fixture with one piece replaced. The piece must be there, or a change to the fixture would let a test pass on
// nothing.
function replaced(text, original, replacement) {
  assert.ok(text.includes(original), `the fixture does not contain ${JSON.stringify(original)}`);
  return text.replace(original, replacement);
}
const onboardingWith = (original, replacement) => replaced(ONBOARDING, original, replacement);
const lineWith = (text, piece) => text.split('\n').findIndex((r) => r.includes(piece)) + 1;

// Every code in a problem: its own and those of the pieces of sentence in its params.
function codesOf(problem) {
  const codes = [problem.code];
  for (const value of Object.values(problem.params ?? {})) {
    if (value !== null && typeof value === 'object' && typeof value.code === 'string') codes.push(...codesOf(value));
  }
  return codes;
}

// A problem composed in every language: each of its codes has a sentence in each catalog, and no placeholder is
// left empty.
function composed(problem) {
  const text = {};
  for (const language of LANGUAGES) {
    for (const code of codesOf(problem)) assert.ok(Object.hasOwn(CATALOGS[language], code), `${code} is missing from ${language}.json`);
    text[language] = say[language](problem.code, problem.params);
    assert.doesNotMatch(text[language], /\{\w+\}/, `${language}: ${text[language]}`);
  }
  return text;
}

// Exactly one problem, with code `code`; `pieces` are codes that must appear among the pieces of its sentence.
function oneProblem(problems, code, ...pieces) {
  assert.equal(problems.length, 1, `expected one problem, found: ${JSON.stringify(problems, null, 1)}`);
  const [problem] = problems;
  const codes = codesOf(problem);
  assert.equal(problem.code, code, `found ${codes.join(' > ')}`);
  for (const piece of pieces) assert.ok(codes.includes(piece), `${piece} is not among ${codes.join(', ')}`);
  return { ...problem, text: composed(problem) };
}
const planError = (text, ...codes) => oneProblem(f.checkPlan(text, manifest).errors, ...codes);
const commitError = (text, ...codes) => oneProblem(f.checkCommitMessage(text, manifest).errors, ...codes);
const requestError = (text, codes, number = 42) => oneProblem(f.checkRequest(text, number).errors, ...[codes].flat());
const manifestError = (text, ...codes) => oneProblem(f.readManifest(text).errors, ...codes);

// ---------- the fixtures pass ----------

test('the onboarding plan, with its ## Next step, passes', () => {
  const { header, step, errors, warnings } = f.checkPlan(ONBOARDING, manifest);
  assert.deepEqual(errors, []);
  assert.deepEqual(warnings, []);
  assert.equal(header.fields.format, 1);
  assert.equal(header.fields.id, 'onboarding');
  assert.equal(header.fields.area, 'prototypes');
  assert.equal(header.batches.length, 43);
  assert.deepEqual(header.phases.map((x) => x.code), ['T18', 'D']);
  // every key and every batch keeps its line, so that a writer can change one field in place
  assert.equal(header.lines.id, 3);
  const t18g = header.batches.find((b) => b.code === 'T18g');
  assert.equal(t18g.line, lineWith(ONBOARDING, 'code: T18g'));
  assert.equal(t18g.waiting_for, 'your look at the build in builds/onboarding/t18/draft.mp4');
  assert.deepEqual(header.batches.find((b) => b.code === 'D3').after, ['T18g']);
  assert.equal(header.batches.find((b) => b.code === 'L3b').title, 'Sign-up, Continue, links and D');
  assert.equal(header.batches.find((b) => b.code === 'L5a').reason, 'replaced by the new flow (4b)');
  assert.equal(step.plan, 'onboarding');
  assert.equal(step.batch, 'D3');
  assert.equal(step.review, null);
  assert.match(step.text, /^Resume the onboarding.*\n[^]*\(zordon-cc, step onboarding\/D3\)$/);
});

test('the editor rewrite plan passes', () => {
  const { header, step, errors } = f.checkPlan(EDITOR, manifest);
  assert.deepEqual(errors, []);
  assert.equal(step, null); // `## Next step` is optional
  assert.equal(header.fields.branch, 'editor-rewrite');
  assert.equal(header.phases.length, 11);
  assert.equal(header.batches.length, 23);
  assert.equal(header.batches.filter((b) => b.status === 'done').length, 17);
  assert.equal(header.batches.find((b) => b.code === 'B2').title, 'Panel: the container');
  assert.equal(header.batches.find((b) => b.code === 'A1').version, '0.10.0-r.1');
});

test('a plan without a header, or with a header of another tool, is not checked', () => {
  for (const text of [
    '# Old plan\n\n## Next step\n\nanything\n',
    '---\nphase: 01-setup\nplan: 02\nwave: 1\ndepends_on: []\n---\n# Another tool\'s plan\n',
    '\n---\nformat: 1\n---\n', // the block is not at the very top
  ]) {
    assert.deepEqual(f.checkPlan(text, manifest), { header: null, step: null, errors: [], warnings: [] });
  }
});

test('comments on lines of their own, blank lines, CRLF line ends and a quoted value pass', () => {
  const text = onboardingWith('---\nformat: 1\n', '---\n# the format of the method\n\nformat: 1\n  # an indented comment\n')
    .replace('title: The onboarding of the mobile app', 'title: "The onboarding #1 of the mobile app: the flow"')
    .replace(/\n/g, '\r\n');
  const { header, errors } = f.checkPlan(text, manifest);
  assert.deepEqual(errors, []);
  assert.equal(header.fields.title, 'The onboarding #1 of the mobile app: the flow');
});

// ---------- the main failures, each with its own problem ----------

test('an & anchor or a * alias fails', () => {
  planError(onboardingWith('title: The onboarding of the mobile app', 'title: &title The onboarding of the mobile app'), 'value.problem', 'owner.plan', 'plain.anchor');
  planError(onboardingWith('  - { code: L1,', '  - &first { code: L1,'), 'batch.problem', 'plain.anchor');
  planError(onboardingWith('title: The skeleton', 'title: *skeleton'), 'value.problem', 'plain.alias');
});

test('an unknown key fails, including one the method does not have yet', () => {
  const e = planError(onboardingWith('status: open\n', 'status: open\nowner: alex\n'), 'header.unknownKey');
  assert.equal(e.params.key, 'owner');
  planError(onboardingWith('status: open\n', 'status: open\norigin: [P7, B119]\n'), 'header.unknownKey');
  planError(onboardingWith('title: The skeleton,', 'title: The skeleton, owner: me,'), 'batch.unknownKey');
});

test('a duplicate code fails, on the line of the second batch', () => {
  const e = planError(onboardingWith('{ code: L2,', '{ code: L1,'), 'batch.duplicateCode');
  assert.equal(e.line, lineWith(ONBOARDING, 'code: L2'));
  assert.equal(e.params.other, lineWith(ONBOARDING, 'code: L1'));
});

test('after in a cycle fails, including a batch that waits for itself', () => {
  const e = planError(onboardingWith('title: The captions at 9:16, after: [T18g] }', 'title: The captions at 9:16, after: [D6] }'), 'batch.cycle');
  assert.equal(e.params.cycle, 'D3 → D6 → D5b → D5a → D4 → D3');
  assert.equal(planError(onboardingWith('after: [T18g] }', 'after: [D3] }'), 'batch.cycle').params.cycle, 'D3 → D3');
  planError(onboardingWith('after: [T18g] }', 'after: [T18z] }'), 'batch.unknownAfter');
});

test('an area the manifest does not have fails', () => {
  const e = planError(onboardingWith('area: prototypes', 'area: theatre'), 'value.unknownArea');
  assert.equal(e.params.areas, 'web, mobile, desktop, prototypes, research, infra, shared');
});

test('a 65 KB header fails', () => {
  const filler = Array.from({ length: 650 }, (_, i) => `# filler line ${i} `.padEnd(100, '.')).join('\n');
  const text = onboardingWith('phases:\n', `${filler}\nphases:\n`);
  assert.ok(Buffer.byteLength(text.slice(0, text.indexOf('\n---\n'))) > 65 * 1024);
  planError(text, 'header.tooLarge');
});

test('more than 400 batches fail', () => {
  const batches = Array.from({ length: 401 }, (_, i) => `  - { code: L${i + 1}, title: Batch ${i + 1} }`).join('\n');
  planError(`---\nformat: 1\nid: many\ntitle: Many batches\nstatus: open\nbatches:\n${batches}\n---\n`, 'header.tooManyBatches');
});

test('a bad status says what it is, whose, and the statuses, in every language', () => {
  const e = planError(onboardingWith('title: The whole build, status: done', 'title: The whole build, status: finished'), 'value.badStatus', 'owner.batch');
  assert.equal(e.line, lineWith(ONBOARDING, 'code: T18g'));
  assert.deepEqual(e.text, {
    en: '"finished" is not a status of batch T18g; the statuses are todo, doing, done, dropped.',
    it: '"finished" non è uno stato del lotto T18g; gli stati sono todo, doing, done, dropped.',
  });
  const plan = planError(onboardingWith('status: open', 'status: opened'), 'value.badStatus', 'owner.plan');
  assert.deepEqual(plan.text, {
    en: '"opened" is not a status of the plan; the statuses are open, done, dropped.',
    it: '"opened" non è uno stato del piano; gli stati sono open, done, dropped.',
  });
});

// ---------- what YAML would read differently, and the other limits of the strict form ----------

test('in a value without quotes, whatever YAML would read differently is refused', () => {
  const cases = [
    ['title: The onboarding of the mobile app', 'title: The onboarding #1 of the mobile app', 'plain.comment'],
    ['title: The onboarding of the mobile app', 'title: The onboarding: the flow', 'plain.colon'],
    ['title: The onboarding of the mobile app', "title: 'The onboarding'", 'plain.singleQuote'],
    ['title: The onboarding of the mobile app', 'title: !!str The onboarding', 'plain.tag'],
    ['title: The onboarding of the mobile app', 'title: @onboarding', 'plain.indicator'],
    ['title: The onboarding of the mobile app', 'title: 1.10', 'plain.notText'],
    ['title: The skeleton,', 'title: The skeleton [draft],', 'plain.brackets'],
    ['title: The skeleton,', 'title: no,', 'plain.notText'],
    ['title: The skeleton,', 'title: 9:16,', 'plain.notText'],
  ];
  for (const [original, replacement, piece] of cases) planError(onboardingWith(original, replacement), 'value.problem', piece);
  planError(onboardingWith('title: "Sign-up, Continue, links and D"', 'title: Sign-up, Continue, links and D'), 'batch.strayComma');
});

test('text on several lines, tabs, open quotes and batches on two lines are refused', () => {
  planError(onboardingWith('title: The onboarding of the mobile app\n', 'title: The onboarding\n  of the mobile app\n'), 'header.multiline');
  planError(onboardingWith('description: The first', 'description: |\n  The first'), 'value.problem', 'plain.multiline');
  planError(onboardingWith('id: onboarding', 'id:\tonboarding'), 'header.tab');
  planError(onboardingWith('draft.mp4" }', 'draft.mp4 }'), 'value.problem', 'owner.batch', 'quoted.unclosed');
  planError(onboardingWith('title: "Sign-up, Continue, links and D"', 'title: "Sign-up \\n Continue"'), 'value.problem', 'owner.batch', 'quoted.badEscape');
  planError(onboardingWith('status: done, date: 2026-11-17 }\n  - { code: L2', 'status: done,\n      date: 2026-11-17 }\n  - { code: L2'), 'batch.unclosed');
  planError(onboardingWith('  - { code: L1, title: The skeleton, status: done, date: 2026-11-17 }', '  - { code: L1, title: The skeleton } # done'), 'batch.textAfter');
  const indent = planError(onboardingWith('  T18: The notes', '    T18: The notes'), 'header.indent');
  assert.deepEqual(indent.params, { spaces: 2, block: 'phases', indent: 4 });
  planError(onboardingWith('---\n# Plan: the onboarding', '# Plan: the onboarding'), 'header.unclosed');
});

test('values out of form fail, each with its own problem', () => {
  const cases = [
    ['status: open\n', '', 'plan.missingKey'],
    ['format: 1', 'format: 2', 'plan.format'],
    ['format: 1', 'format: "1"', 'plan.format'],
    ['format: 1', 'format: ["1"]', 'plan.format'],
    ['title: The onboarding of the mobile app', `title: ${'t'.repeat(101)}`, 'value.tooLong'],
    ['created: 2026-11-16', 'created: 2026-02-30', 'value.badDate'],
    ['title: The skeleton,', 'title: The skeleton, title: Again,', 'batch.duplicateKey'],
    ['{ code: L2, title: The copy, status: done, date: 2026-11-17 }', '{ code: L2, status: done, date: 2026-11-17 }', 'batch.missingKey'],
    ['{ code: L1,', '{ code: l1,', 'value.badCode'],
    ['date: 2026-11-17 }\n  - { code: L2', 'date: 17/11/2026 }\n  - { code: L2', 'value.badDate'],
    ['phase: D, title: The first screen at 9:16', 'phase: W, title: The first screen at 9:16', 'batch.unknownPhase'],
    [', reason: replaced by the T batches }', ' }', 'batch.droppedNoReason'],
    ['after: [T18g] }', 'after: T18g }', 'value.notCodeList'],
    ['area: prototypes', 'area: [prototypes, shared]', 'value.list'],
  ];
  for (const [original, replacement, code] of cases) planError(onboardingWith(original, replacement), code);
  assert.deepEqual(planError(onboardingWith('status: open\n', 'status: open\nstatus: done\n'), 'header.duplicateKey').params, { key: 'status', first: 7 });
  const phase = planError(onboardingWith('  D: The phone layout and the 16:10', '  D: The phone layout and the 16:10\n  D: Again'), 'phase.duplicate');
  assert.equal(phase.params.other, 12);
  const done = planError(onboardingWith('status: open', 'status: done'), 'plan.doneWithOpen', 'list.more');
  assert.equal(done.params.count, 6);
  assert.deepEqual(done.params.batches, { code: 'list.more', params: { items: 'D3, D4, D5a, D5b, D6', count: 1 } });
  planError(replaced(EDITOR, 'version: 0.10.0-r.1 }', 'version: 1.10 }'), 'value.problem', 'plain.notText');
  planError(replaced(EDITOR, 'version: 0.10.0-r.1 }', 'version: "0.10.0 r.1" }'), 'value.badVersion');
  planError(replaced(EDITOR, 'id: editor-rewrite', 'id: Editor'), 'value.badId');
  planError(replaced(EDITOR, 'branch: editor-rewrite', 'branch: -x'), 'value.badBranch');
  planError(replaced(EDITOR, 'branch: editor-rewrite', 'branch: a..b'), 'value.badBranch');
});

test('problems do not copy the file: at most 40 characters, cleaned, in every language', () => {
  const e = planError(onboardingWith('status: open', `status: "${'x'.repeat(300)}"`), 'value.badStatus');
  for (const language of LANGUAGES) {
    assert.ok(e.text[language].length < 140, e.text[language]);
    assert.ok(e.text[language].includes(`"${'x'.repeat(40)}…"`), e.text[language]);
  }
  assert.equal(f.shorten('a\u001b[31mb‮c'), 'a?[31mb?c');
});

test('a secret key is a warning, not an error, and is not copied in any language', () => {
  const secret = `ghp_${'A1b2'.repeat(9)}`;
  const { errors, warnings } = f.checkPlan(onboardingWith('## Decisions', `## Decisions\n\nThe key is ${secret}.`), manifest);
  assert.deepEqual(errors, []);
  const w = oneProblem(warnings, 'secret');
  assert.equal(w.params.prefix, 'ghp_');
  for (const language of LANGUAGES) {
    assert.ok(w.text[language].includes('ghp_'), w.text[language]);
    assert.ok(!w.text[language].includes(secret), w.text[language]);
  }
  for (const s of ['sk-ant-api03-abcdefghijklmnopqrstuvwxyz', 'AKIAABCDEFGHIJKLMNOP', '-----BEGIN OPENSSH PRIVATE KEY-----']) {
    oneProblem(f.checkPlan(onboardingWith('## Decisions', `## Decisions\n\n${s}`), manifest).warnings, 'secret');
  }
  assert.deepEqual(f.checkPlan(onboardingWith('## Decisions', '## Decisions\n\nA task-list and a desk-top.'), manifest).warnings, []);
});

// ---------- ## Next step ----------

test('## Next step without Read:, with Where: before Read: or over 1000 characters fails', () => {
  const readLine = 'Read: the header, section 4b, the "#### D3" section. Do not read the whole plan (1.1 MB).\n';
  const where = 'Where: main, last commit 41573705, expected suite 219/219.\n';
  planError(onboardingWith(readLine, ''), 'step.missingRead');
  assert.deepEqual(planError(onboardingWith(readLine + where, where + readLine), 'step.order').params, { before: 'Where:', label: 'Read:' });
  planError(onboardingWith('First: if T18g', `First: ${'very '.repeat(150)}if T18g`), 'step.tooLong');
});

test('## Next step: the mark, the labels and the place of the section', () => {
  const cases = [
    ['(zordon-cc, step onboarding/D3)', '(zordon-cc, step onboarding/T18g)', 'step.closedBatch'],
    ['(zordon-cc, step onboarding/D3)', '(zordon-cc, step editor-rewrite/D3)', 'step.otherPlan'],
    ['(zordon-cc, step onboarding/D3)', '(zordon-cc, step onboarding/Z1)', 'step.unknownBatch'],
    ['(zordon-cc, step onboarding/D3)', '(zordon-cc, task a1b2c3d4)', 'step.noMark'],
    ['Resume the onboarding', 'Read: resume the onboarding', 'step.firstLabel'],
    ['First: if T18g', 'Then a second line of text.\nFirst: if T18g', 'step.noLabel'],
    ['Where: main', 'Read: again.\nWhere: main', 'step.duplicateLabel'],
    ['## Next step\n', '## Decisions first\n\n## Next step\n', 'step.notFirst'],
    ['## Next step\n\n```text', '## Next step\n\nThe prompt:\n\n```text', 'block.onlyText'],
    ['(zordon-cc, step onboarding/D3)\n```', '(zordon-cc, step onboarding/D3)', 'block.unclosed'],
  ];
  for (const [original, replacement, code] of cases) planError(onboardingWith(original, replacement), code);
  // First: is optional, and a `## ` inside the block is text, not a section
  assert.deepEqual(f.checkPlan(onboardingWith('First: if T18g still has waiting_for, ask the product owner for a verdict on the build and stop.\n', ''), manifest).errors, []);
  planError(onboardingWith('Read: t', 'Read: the section\n## Notes, then t'), 'step.noLabel');
});

test('## Next step: while the findings of a review are applied, the review\'s mark takes the place of the step mark', () => {
  // The prompt of the next finding ends with the review's mark, as the review's skill writes it.
  const { step, errors } = f.checkPlan(onboardingWith('(zordon-cc, step onboarding/D3)', '(zordon-cc, review R-25)'), manifest);
  assert.deepEqual(errors, []);
  assert.deepEqual([step.plan, step.batch, step.review], [null, null, 'R-25']);
  // A review's mark in another form is no mark: the one the eleven next steps of R-25 used, with a space, among them.
  for (const other of ['(zordon-cc, review 25)', '(zordon-cc, review R-25 A)', '(zordon-cc, step card/R-25 A)']) {
    planError(onboardingWith('(zordon-cc, step onboarding/D3)', other), 'step.noMark');
  }
});

test('## Next step: a review\'s mark names its number as booked, which the server links: no leading zero, nine digits at most', () => {
  const withReview = (n) => onboardingWith('(zordon-cc, step onboarding/D3)', `(zordon-cc, review R-${n})`);
  for (const n of ['1', '999999999']) assert.deepEqual(f.checkPlan(withReview(n), manifest).errors, [], n);
  // R-035 is its own key on the server, not R-35; past nine digits the server links nothing, and the conversation
  // started with the prompt would stay loose.
  for (const n of ['035', '0', '1000000000', '12345678901234567890']) {
    const e = planError(withReview(n), 'step.reviewNumber');
    assert.deepEqual([e.line, e.params], [lineWith(ONBOARDING, '(zordon-cc, step onboarding/D3)'), { named: n, digits: 9 }]);
  }
});

test('## Next step: a review\'s mark needs a batch still open, and the last close passes once the section is removed', () => {
  // The findings are applied while their batch is open; once every batch is closed, the review's prompt is left over.
  const step = 'Apply batch A of verdict R-25.\nRead: the verdict.\nWhere: main.\nDon\'t touch: the rest.\n(zordon-cc, review R-25)';
  const plan = (status, batch) => `---\nformat: 1\nid: small\ntitle: A small plan\nstatus: ${status}\nbatches:\n`
    + `  - { code: L1, title: Everything${batch} }\n---\n# A small plan\n\n## Next step\n\n\`\`\`text\n${step}\n\`\`\`\n`;
  assert.deepEqual(f.checkPlan(plan('open', ', status: doing'), manifest).errors, []);
  for (const [status, batch] of [['open', ', status: done, date: 2026-12-02'], ['done', ', status: done, date: 2026-12-02'],
    ['open', ', status: dropped, reason: not needed']]) {
    const text = plan(status, batch);
    const e = planError(text, 'step.reviewClosed');
    assert.deepEqual([e.line, e.params], [lineWith(text, '(zordon-cc, review R-25)'), { review: 'R-25' }]);
    if (!batch.includes('done')) continue;
    const close = f.checkClose(text, manifest, 'L1');
    assert.equal(close.trailer, null);
    oneProblem(close.errors, 'step.reviewClosed');
    assert.deepEqual(f.checkClose(text.replace(/## Next step\n[^]*$/, ''), manifest, 'L1'), { errors: [], warnings: [], trailer: 'Batch: small/L1' });
  }
});

// ---------- --close ----------

test('--close: a done batch with its date gives the Batch: line, also with the qualified code', () => {
  assert.deepEqual(f.checkClose(ONBOARDING, manifest, 'T18g'), { errors: [], warnings: [], trailer: 'Batch: onboarding/T18g' });
  assert.equal(f.checkClose(ONBOARDING, manifest, 'onboarding/T18g').trailer, 'Batch: onboarding/T18g');
});

test('--close on a batch without a date, not done, missing or of another plan fails', () => {
  const e = oneProblem(f.checkClose(ONBOARDING, manifest, 'T4').errors, 'close.noDate');
  assert.equal(e.line, lineWith(ONBOARDING, 'code: T4,'));
  const todo = f.checkClose(ONBOARDING, manifest, 'D4');
  assert.deepEqual(todo.errors.map((x) => x.code), ['close.notDone', 'close.noDate']);
  assert.equal(todo.trailer, null);
  oneProblem(f.checkClose(ONBOARDING, manifest, 'Z9').errors, 'close.unknownBatch');
  oneProblem(f.checkClose(ONBOARDING, manifest, 'editor-rewrite/B7').errors, 'close.otherPlan');
  oneProblem(f.checkClose('# Old plan\n', manifest, 'L1').errors, 'close.noHeader');
});

test('--close: a next step still pointing to the closed batch, or missing with batches open, fails', () => {
  const closed = onboardingWith('title: The captions at 9:16, after: [T18g] }', 'title: The captions at 9:16, after: [T18g], status: done, date: 2026-12-02 }');
  oneProblem(f.checkClose(closed, manifest, 'D3').errors, 'step.closedBatch');
  const withoutStep = ONBOARDING.replace(/## Next step\n\n```text\n[^]*?\n```\n/, '');
  assert.ok(!withoutStep.includes('## Next step'));
  oneProblem(f.checkClose(withoutStep, manifest, 'T18g').errors, 'close.noStep', 'list.more');
  // with every batch closed, no next step is due
  const finished = '---\nformat: 1\nid: small\ntitle: A small plan\nstatus: open\nbatches:\n  - { code: L1, title: Everything, status: done, date: 2026-12-02 }\n---\n# A small plan\n';
  assert.equal(f.checkClose(finished, manifest, 'L1').trailer, 'Batch: small/L1');
});

// ---------- the manifest ----------

test('the manifest passes', () => {
  const { manifest: m, errors } = f.readManifest(MANIFEST);
  assert.deepEqual(errors, []);
  assert.equal(m.areas.filter((a) => a.app).length, 3);
});

test('a manifest with .., absolute paths, unknown keys and the rest out of form fails', () => {
  const e = manifestError(replaced(MANIFEST, '"plans/*.md"', '"../outside/*.md"'), 'manifest.badPattern', 'path.outside');
  assert.equal(e.line, 3);
  const cases = [
    ['"plans/*.md"', '"/etc/*.md"', 'manifest.badPattern', 'path.absolute'],
    ['"plans/*.md"', '"plans/**/*.md"', 'manifest.badPattern', 'path.wildcards'],
    ['"folder": "reviews"', '"folder": "../reviews"', 'manifest.badFolder', 'path.outside'],
    ['"R-40"', '"40"', 'manifest.from'],
    ['"method": 1,', '"method": 1,\n  "colours": [],', 'manifest.unknownKey', 'where.manifest'],
    ['"method": 1', '"method": 2', 'manifest.method'],
    ['"areas_from_paths": true', '"areas_from_paths": "yes"', 'manifest.areasFromPaths'],
    ['"id": "mobile"', '"id": "web"', 'manifest.duplicateArea'],
    ['"id": "mobile"', '"id": "Mobile"', 'manifest.areaIdValue'],
    ['"name": "Shared" }', '"name": "Shared", "app": "no" }', 'manifest.areaApp'],
    ['"name": "Shared" }', '"name": "Shared", "colour": "blue" }', 'manifest.unknownKey', 'where.area'],
  ];
  for (const [original, replacement, ...codes] of cases) manifestError(replaced(MANIFEST, original, replacement), ...codes);
  const broken = f.readManifest('{\n  "method": 1,\n  "plans": [\n}');
  assert.equal(broken.manifest, null);
  assert.equal(broken.errors[0].code, 'manifest.json');
});

test('a manifest says where the bugs and the proposals are, each file with its area or none; what cannot be such a file is told', () => {
  const withFiles = (more) => JSON.stringify({ ...manifest, ...more }, null, 2);
  const good = { bugs: [{ file: 'apps/web/BUGS.md', area: 'web' }, { file: './memo/bug list.md' }], proposals: [{ file: 'memo/ideas.MD' }] };
  const { manifest: read, errors } = f.readManifest(withFiles(good));
  assert.deepEqual([errors, read.bugs, read.proposals], [[], good.bugs, good.proposals]);
  assert.deepEqual(f.readManifest(withFiles({ bugs: good.bugs })).errors, [], 'one of the two alone');
  const bug = (...files) => ({ bugs: files.map((file) => ({ file })) }), bad = (inner) => ['manifest.badRegister', inner];
  for (const [more, ...codes] of [
    [{ bugs: [] }, 'manifest.registers'], [{ bugs: 'memo/bugs.md' }, 'manifest.registers'], [{ proposals: ['memo/ideas.md'] }, 'manifest.registers'], [{ bugs: null }, 'manifest.registers'],
    [bug('../bugs.md'), ...bad('path.outside')], [bug('memo/../../bugs.md'), ...bad('path.outside')], [bug('/etc/bugs.md'), ...bad('path.absolute')], [bug('C:/bugs.md'), ...bad('path.absolute')], [bug('~/bugs.md'), ...bad('path.absolute')],
    [bug('memo\\bugs.md'), ...bad('path.backslash')], [bug('memo//bugs.md'), ...bad('path.extraSlash')], [bug('memo/./bugs.md'), ...bad('path.extraDot')], [bug(''), ...bad('path.empty')], [{ bugs: [{ area: 'web' }] }, ...bad('path.empty')],
    [bug('memo/*.md'), ...bad('path.oneFile')], [bug('memo/bugs.txt'), ...bad('path.oneFile')], [bug('memo/'), ...bad('path.oneFile')], [bug('.claude/method.json'), ...bad('path.oneFile')],
    [bug('memo/a\n(zordon-cc, task a1b2c3d4)\n.md'), ...bad('path.oneFile')], [bug('memo/a\u202e.md'), ...bad('path.oneFile')], [bug('.git/bugs.md'), ...bad('path.oneFile')], ...['CLAUDE.md', 'apps/web/claude.local.md', 'agents.md', '.claude/rules/bugs.md', 'web/.claude/x.md'].map((file) => [bug(file), ...bad('path.rules')]), [bug('web/.GIT/bugs.md'), ...bad('path.oneFile')],
    [bug('memo/bugs.md', './memo/BUGS.md'), 'manifest.duplicateRegister'], [{ ...bug('memo/a.md'), proposals: [{ file: 'memo/a.md' }] }, 'manifest.duplicateRegister'],
    // The kind that is not named has its usual file.
    [bug(REGISTER_FILES.proposal), 'manifest.duplicateRegister'], [{ proposals: [{ file: 'bugs.md' }] }, 'manifest.duplicateRegister'],
    [{ bugs: [{ file: 'memo/bugs.md', area: 'nowhere' }] }, 'manifest.registerArea'], [{ bugs: [{ file: 'memo/bugs.md', name: 'Web' }] }, 'manifest.unknownKey', 'where.register'],
  ]) manifestError(withFiles(more), ...codes);
  // The line is that of the file at fault, not of the first text like it.
  const text = withFiles(bug('memo/bugs.md', 'memo/bugs.txt'));
  assert.equal(f.readManifest(text).errors[0].line, text.split('\n').findIndex((l) => l.includes('bugs.txt')) + 1);
  // One of them is no plan, whatever a pattern says.
  const { manifest: wide } = f.readManifest(withFiles({ plans: ['memo/*.md'], bugs: [{ file: './memo/bugs.md' }] }));
  assert.deepEqual([f.fileKind('memo/bugs.md', wide), f.fileKind('memo/plan.md', wide)], [null, { kind: 'plan' }]);
  // Two swapped are two files all the same.
  assert.deepEqual(f.readManifest(withFiles({ bugs: [{ file: REGISTER_FILES.proposal }], proposals: [{ file: REGISTER_FILES.bug }] })).errors, []);
});

test('of a manifest with thousands of errors the first hundred are told, wherever they are', () => {
  // Each one looks for its line in the text: all of them would hold Zordon's page for more than a second.
  const many = Object.fromEntries(Array.from({ length: 5000 }, (_, i) => [`k${i}`, 1]));
  for (const [where, m] of [['manifest', { ...manifest, ...many }], ['options', { ...manifest, options: many }]]) {
    const { errors } = f.readManifest(JSON.stringify(m, null, 1));
    assert.deepEqual([errors.length, errors[99].params.key], [100, 'k99'], where);
  }
});

test('a manifest with any JSON value where a text goes has errors, and never throws', () => {
  // A deep list makes JSON.stringify throw, and an object with these two keys makes String throw.
  const deep = JSON.parse('['.repeat(20000) + ']'.repeat(20000)), noText = { toString: null, valueOf: null };
  const put = {
    plans: (v) => ({ ...manifest, plans: [v] }), 'area id': (v) => ({ ...manifest, areas: [{ id: v, name: '' }] }),
    'area name': (v) => ({ ...manifest, areas: [{ id: 'web', name: v }] }), folder: (v) => ({ ...manifest, reviews: { folder: v, from: 'R-1' } }),
    reviewer: (v) => ({ ...manifest, reviews: { folder: 'reviews', from: 'R-1', reviewer: v } }), level: (v) => ({ ...manifest, options: { commits: v } }),
    file: (v) => ({ ...manifest, bugs: [{ file: v }] }), 'file area': (v) => ({ ...manifest, bugs: [{ file: 'memo/bugs.md', area: v }] }), bugs: (v) => ({ ...manifest, bugs: v }), proposals: (v) => ({ ...manifest, proposals: [v] }),
    options: (v) => ({ ...manifest, options: v }), method: (v) => ({ ...manifest, method: v }), areas: (v) => ({ ...manifest, areas: [v] }),
  };
  // Written by hand: JSON.stringify cannot write the deep one either.
  const written = (make, text) => JSON.stringify(make('@')).replace('"@"', text);
  assert.throws(() => JSON.stringify(deep));
  for (const [where, make] of Object.entries(put)) {
    for (const text of ['['.repeat(20000) + ']'.repeat(20000), JSON.stringify(noText), 'null', '7', 'true', '[]', '{}']) {
      const { errors } = f.readManifest(written(make, text));
      if (where === 'options' && text === '{}') continue; // no choice, and no error
      assert.ok(errors.length, `${where}: ${text.slice(0, 40)}`);
      for (const language of LANGUAGES) for (const e of errors) assert.ok(say[language](e.code, e.params).length < 400, `${where}: ${text.slice(0, 40)}`);
    }
  }
});

// The choices of a project: `options`, and who reviews, which is in `reviews`.
const OPTIONS = JSON.parse(fs.readFileSync(new URL('../rules/options.json', import.meta.url), 'utf8')).project;
const withOptions = (options, reviewer) => {
  const m = JSON.parse(MANIFEST);
  return JSON.stringify({ ...m, reviews: { ...m.reviews, reviewer }, options }, null, 2);
};

test('the choices the manifest may hold are those of options.json, but for who reviews', () => {
  assert.deepEqual(f.PROJECT_OPTIONS, Object.fromEntries(OPTIONS.filter((o) => o.id !== 'reviewer').map((o) => [o.id, Object.keys(o.levels)])));
});

test('every choice of a project passes, and is read as the level it names; one not made is not there', () => {
  for (const { id, levels } of OPTIONS.filter((o) => o.id !== 'reviewer')) {
    for (const level of Object.keys(levels)) {
      const { manifest: m, errors } = f.readManifest(withOptions({ [id]: level }));
      assert.deepEqual([errors, f.projectChoices(m)], [[], { [id]: { level } }], `${id} ${level}`);
    }
  }
  for (const [reviewer, choice] of [['claude', { level: 'agent' }], ['nobody', { level: 'nobody' }], ['codex', { level: 'named', value: 'codex' }], ['constructor', { level: 'named', value: 'constructor' }]]) {
    const { manifest: m, errors } = f.readManifest(withOptions({}, reviewer));
    assert.deepEqual([errors, f.projectChoices(m)], [[], { reviewer: choice }], reviewer);
  }
  const bare = f.readManifest('{ "method": 1, "plans": ["plans/*.md"], "areas": [{ "id": "web", "name": "Web" }] }');
  assert.deepEqual([bare.errors, f.projectChoices(bare.manifest)], [[], {}]);
});

test('a choice that is not one is an error with its line, and costs only itself: the rest of the manifest holds', () => {
  const read = (options, reviewer = 'codex') => { const { manifest: m, errors } = f.readManifest(withOptions(options, reviewer)); return { m, choices: m && f.projectChoices(m), error: oneProblem(errors, errors[0]?.code) }; };
  const reviewer = { level: 'named', value: 'codex' }, scale = { level: 'large' }, unread = { level: 'asked', unread: true }, starting = { unread: true };
  // The one that cannot be read is marked, with no level: whoever shows it uses the starting one. Who commits is in doubt when it
  // is the one not read, or perhaps written under a name not known: Claude asks, since the starting choice would let it go ahead.
  for (const [options, code, choices] of [
    [{ scale: 'large', comments: 'never' }, 'manifest.optionLevel', { reviewer, scale, comments: starting }],
    [{ scale: 'large', later: 'new' }, 'manifest.optionUnknown', { reviewer, scale, commits: unread }],
    [{ scale: 'large', commits: 'ask' }, 'manifest.optionLevel', { reviewer, scale, commits: unread }],
    [{ commits: 'alone', later: 'new' }, 'manifest.optionUnknown', { reviewer, commits: { level: 'alone' } }],
    [{ commits: 'asked', scale: ['large'] }, 'manifest.optionLevel', { reviewer, commits: { level: 'asked' }, scale: starting }],
    [{ scale: 'toString' }, 'manifest.optionLevel', { reviewer, scale: starting }],
    [{ toString: 'large' }, 'manifest.optionUnknown', { reviewer, commits: unread }],
    [{ reviewer: 'nobody' }, 'manifest.optionReviewer', { reviewer: starting }],
    [null, 'manifest.options', { reviewer, commits: unread }],
    [['large'], 'manifest.options', { reviewer, commits: unread }],
    ['large', 'manifest.options', { reviewer, commits: unread }],
  ]) {
    const { m, choices: got, error } = read(options);
    assert.ok(m, `${JSON.stringify(options)}: the manifest is lost`);
    assert.deepEqual([error.code, got], [code, choices], JSON.stringify(options));
    assert.equal(f.fileKind('plans/onboarding.md', m).kind, 'plan');
    assert.ok(f.hasUnknownChoices(m));
  }
  // The same for who reviews, which is in `reviews`: what is written there is in no choice.
  for (const wrong of ['Codex', 'Mario Rossi', '', `r${'x'.repeat(40)}`, ['codex', 'claude'], { id: 'codex' }, null, 7]) {
    const { m, choices: got, error } = read({ commits: 'alone' }, wrong);
    assert.ok(m, `${JSON.stringify(wrong)}: the manifest is lost`);
    assert.deepEqual([error.code, got], ['manifest.reviewer', { reviewer: starting, commits: { level: 'alone' } }], JSON.stringify(wrong));
    assert.equal(f.fileKind('reviews/request-R-42.md', m).number, 42);
    assert.ok(f.hasUnknownChoices(m));
  }
  // Several at once, each marked.
  const all = f.readManifest(withOptions({ commits: 'ask', 'commit-language': 'french', comments: 'never', 'old-data': 'lost', scale: 'huge' }, 'Codex'));
  assert.deepEqual([all.errors.length, f.projectChoices(all.manifest)],
    [6, { reviewer: starting, commits: unread, 'commit-language': starting, comments: starting, 'old-data': starting, scale: starting }]);
  // The line of each: who reviews in its own place, also where `options` comes before and holds one too.
  const { reviews, ...rest } = JSON.parse(withOptions({ reviewer: 'nobody' }, 'Codex')), both = JSON.stringify({ ...rest, reviews }, null, 2);
  assert.deepEqual(f.readManifest(both).errors.map((e) => [e.code, e.line]), [['manifest.reviewer', '"reviewer": "Codex"'], ['manifest.optionReviewer', '"reviewer": "nobody"']]
    .map(([code, written]) => [code, both.split('\n').findIndex((l) => l.includes(written)) + 1]));
  // The line of the choice, not of an area that has the same word.
  const area = withOptions({ scale: 'huge' }, 'codex').replace('"id": "shared"', '"id": "scale"');
  assert.equal(oneProblem(f.readManifest(area).errors, 'manifest.optionLevel').line, area.split('\n').findIndex((l) => l.includes('"scale": "huge"')) + 1);
  // Any other error of the manifest is one of the whole, the rest of `reviews` included: a review could not be booked.
  for (const wrong of [{ folder: '../reviews' }, { from: '40' }]) {
    const m = JSON.parse(withOptions({ scale: 'large' }, 'codex'));
    assert.equal(f.readManifest(JSON.stringify({ ...m, reviews: { ...m.reviews, ...wrong } })).manifest, null, JSON.stringify(wrong));
  }
});

test('one "." or "/" too many in a manifest path fails; a leading "./" and a trailing "/" on the folder do not', () => {
  // fileKind compares the paths as written with relative paths that never hold such pieces: accepted, they would
  // never match, and every file would be skipped in silence.
  const cases = [
    ['"plans/*.md"', '"plans/./*.md"', 'manifest.badPattern', 'path.extraDot', '"plans/*.md"'],
    ['"plans/*.md"', '"plans//*.md"', 'manifest.badPattern', 'path.extraSlash', '"plans/*.md"'],
    ['"folder": "reviews"', '"folder": "work/./reviews"', 'manifest.badFolder', 'path.extraDot', '"work/reviews"'],
    ['"folder": "reviews"', '"folder": "work//reviews"', 'manifest.badFolder', 'path.extraSlash', '"work/reviews"'],
  ];
  for (const [original, replacement, code, piece, fixed] of cases) {
    const e = manifestError(replaced(MANIFEST, original, replacement), code, piece);
    assert.equal(e.params.problem.params.fixed, fixed);
  }
  for (const folder of ['"."', '"./"']) manifestError(replaced(MANIFEST, '"folder": "reviews"', `"folder": ${folder}`), 'manifest.badFolder', 'path.root');

  const good = [
    ['"plans/*.md"', '"./plans/*.md"', 'plans/onboarding.md', { kind: 'plan' }],
    ['"folder": "reviews"', '"folder": "./reviews"', 'reviews/request-R-42.md', { kind: 'request', number: 42 }],
    ['"folder": "reviews"', '"folder": "reviews/"', 'reviews/request-R-42.md', { kind: 'request', number: 42 }],
  ];
  for (const [original, replacement, file, expected] of good) {
    const { manifest: m, errors } = f.readManifest(replaced(MANIFEST, original, replacement));
    assert.deepEqual(errors, [], replacement);
    assert.deepEqual(f.fileKind(file, m), expected, replacement);
  }
});

test('which files the manifest names', () => {
  assert.deepEqual(f.fileKind('plans/onboarding.md', manifest), { kind: 'plan' });
  assert.deepEqual(f.fileKind('./plans/onboarding.md', manifest), { kind: 'plan' });
  assert.deepEqual(f.fileKind('reviews/request-R-42.md', manifest), { kind: 'request', number: 42 });
  assert.deepEqual(f.fileKind('.claude/method.json', manifest), { kind: 'manifest' });
  for (const other of ['reviews/request-R-39.md', 'reviews/feedback-R-42.md', 'plans/old/x.md', 'plans/x.txt', 'server.mjs', 'xplans/x.md']) {
    assert.equal(f.fileKind(other, manifest), null, other);
  }
});

test('a pattern with many * recognises files quickly, also when they do not match', () => {
  const { manifest: m, errors } = f.readManifest(replaced(MANIFEST, '"plans/*.md"', JSON.stringify(`plans/${'*a'.repeat(8)}b.md`)));
  assert.deepEqual(errors, []);
  for (const [filePath, expected] of [[`plans/${'a'.repeat(50)}.md`, null], [`plans/${'a'.repeat(50)}b.md`, { kind: 'plan' }]]) {
    const start = performance.now();
    assert.deepEqual(f.fileKind(filePath, m), expected, filePath);
    const ms = performance.now() - start;
    assert.ok(ms < 20, `${ms.toFixed(1)} ms for ${filePath}: the hook has 100 in all`);
  }
});

// ---------- the review requests ----------

test('a complete request passes, with Version and Branch on the same line', () => {
  const { request, errors } = f.checkRequest(REQUEST, 42);
  assert.deepEqual(errors, []);
  assert.deepEqual(request.fields, { ID: 'R-42', Type: 'code', Plan: 'onboarding', Batches: 'D3', Reviewer: 'codex', Date: '2026-12-02 10:40', Version: '—', Branch: 'main' });
  assert.match(request.prompt, /^You are the reviewer[^]*\(zordon-cc, review R-42\)$/);
});

test('a request just booked is valid: it is being written', () => {
  for (const text of [
    'ID: R-43\n<!-- Booked on 2026-12-02 10:40. The conversation that asked for it reads this file and rewrites it\n     with the whole request, header included. -->\n',
    'ID: R-43\nType: plan\nPlan: onboarding\nBatches: D3, D4\n<!-- Booked on 2026-12-02 10:40 -->\n',
  ]) {
    const { request, errors } = f.checkRequest(text, 43);
    assert.deepEqual(errors, []);
    assert.equal(request.prompt, null);
  }
});

test('a request out of form fails, each with its own problem', () => {
  requestError('ID: R-43\nKind: code\n', 'request.unknownLine', 43);
  requestError('ID: R-42\n<!-- booked -->\n', 'request.id', 44);
  requestError(replaced(REQUEST, 'Type: code', 'Type: coding'), 'request.type');
  requestError(replaced(REQUEST, 'Date: 2026-12-02 10:40', 'Date: 2 December'), 'request.date');
  requestError(replaced(REQUEST, 'Batches: D3', 'Batches: D3, d4'), 'request.batches');
  requestError(replaced(REQUEST, 'Plan: onboarding\n', ''), 'request.batchesWithoutPlan');
  requestError(replaced(REQUEST, 'Branch: main', 'Branch: -main'), 'request.branch');
  requestError(replaced(REQUEST, 'Reviewer: codex\n', 'Reviewer: codex\nReviewer: claude\n'), 'request.duplicateLine');
  requestError('<!-- note -->\nID: R-42\n', 'request.firstLine');
});

test('with the prompt ready, ID, Type, Reviewer and Date are needed, and the mark of the request', () => {
  const e = requestError(replaced(REQUEST, 'Type: code\n', ''), 'request.missingLine');
  assert.equal(e.line, 1);
  assert.equal(e.params.label, 'Type');
  assert.equal(requestError(replaced(REQUEST, 'Reviewer: codex\n', ''), 'request.missingLine').params.label, 'Reviewer');
  assert.equal(requestError(replaced(REQUEST, 'Type: code\nPlan: onboarding\nBatches: D3\n', 'Type: plan\n'), 'request.missingLine').params.label, 'Plan');
  requestError(replaced(REQUEST, '(zordon-cc, review R-42)', '(zordon-cc, review R-41)'), 'request.otherMark');
  requestError(replaced(REQUEST, '(zordon-cc, review R-42)', 'end'), 'request.noMark');
  requestError(replaced(REQUEST, '```text\n', 'Paste this:\n```text\n'), 'block.onlyText');
  requestError(REQUEST + '\n## Prompt to paste\n\n```text\n(zordon-cc, review R-42)\n```\n', 'request.promptTwice');
  // without the prompt the same request is still being written, and Type may be missing
  assert.deepEqual(f.checkRequest(replaced(REQUEST, 'Type: code\n', '').replace(/## Prompt to paste[^]*$/, ''), 42).errors, []);
});

test('the mark of a request\'s prompt names its number as booked: no leading zero, nine digits at most', () => {
  // R-042 has the value of 42, but the server reads it as a review of its own.
  const e = requestError(replaced(REQUEST, '(zordon-cc, review R-42)', '(zordon-cc, review R-042)'), 'request.markNumber');
  assert.deepEqual([e.line, e.params], [lineWith(REQUEST, '(zordon-cc, review R-42)'), { named: '042', digits: 9 }]);
  // A request whose own number the server cannot link, mark included, fails at its mark; one at the limit passes.
  const numbered = (n) => replaced(replaced(REQUEST, 'ID: R-42', `ID: R-${n}`), '(zordon-cc, review R-42)', `(zordon-cc, review R-${n})`);
  assert.deepEqual(f.checkRequest(numbered(999999999), 999999999).errors, []);
  assert.equal(requestError(numbered(1000000000), 'request.markNumber', 1000000000).params.named, '1000000000');
});

test('the mark of ## Next step and of a review\'s prompt carries the product\'s name, not the one it had before', () => {
  // The server reads both names, since the conversations keep their marks as they were written; what the method checks
  // is written from now on, and takes the product's name alone.
  planError(onboardingWith('(zordon-cc, step onboarding/D3)', '(the-manager, step onboarding/D3)'), 'step.noMark');
  planError(onboardingWith('(zordon-cc, step onboarding/D3)', '(the-manager, review R-42)'), 'step.noMark');
  requestError(replaced(REQUEST, '(zordon-cc, review R-42)', '(the-manager, review R-42)'), 'request.noMark');
});

// ---------- the commit message ----------

test('well-formed commit messages pass', () => {
  assert.deepEqual(f.checkCommitMessage('feat(MOBILE): …\n', manifest), { type: 'feat', areas: ['mobile'], batches: [], errors: [] });
  assert.deepEqual(f.checkCommitMessage('docs(Web, shared): …', manifest).areas, ['web', 'shared']);
  const closing = 'docs(prototypes): onboarding, T18g done\n\nThe whole build.\n\nBatch: onboarding/T18g\nCo-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>\n';
  assert.deepEqual(f.checkCommitMessage(closing, manifest), { type: 'docs', areas: ['prototypes'], batches: ['onboarding/T18g'], errors: [] });
  assert.deepEqual(f.checkCommitMessage('merge(web, research): merge\n\nBatch: onboarding/T18g\n', manifest).errors, []);
});

test('an unknown type, two apps, an unknown area or a Batch: line out of place fails', () => {
  commitError('wip(mobile): test', 'commit.type');
  const apps = commitError('feat(mobile, Web): test', 'commit.twoApps');
  assert.deepEqual(apps.params, { apps: 'mobile', last: 'web' });
  commitError('fix(Web, ecology): test', 'commit.unknownArea');
  commitError('fix(mobile-ui): test', 'commit.unknownArea');
  commitError('fix(mobile,): test', 'commit.emptyScope');
  commitError('update the plan', 'commit.firstLine');
  commitError('feat: no scope', 'commit.firstLine');
  commitError('docs(prototypes): x\n\nBatch: onboarding/T18g\nA line that is not Key: value.\n', 'commit.batchPlace');
  commitError('docs(prototypes): x\nBatch: onboarding/T18g\n', 'commit.batchPlace');
  commitError('docs(prototypes): x\n\nBatch: onboarding/T18g\n\nMore text.\n', 'commit.batchPlace');
  commitError('docs(prototypes): x\n\nBatch: onboarding T18g\n', 'commit.batchForm');
  commitError('docs(prototypes): x\n\nbatch: onboarding/T18g\n', 'commit.batchForm');
  assert.deepEqual(f.checkCommitMessage('docs(prototypes): x\n\nBatch processing is faster.\n', manifest).errors, []);
});

// ---------- the handoff card ----------

// A card with every field but Finished, as Claude writes it at the end of a job that waits for the person. Each failing
// case changes one piece of it. Finished never goes with a wait: FINISHED is the card of a job the person said is done.
const CARD = [
  'Title: The welcome email',
  'Where we are: the email is written in both languages; its look in a real inbox is missing.',
  'Waiting for: your look at the email in your own inbox',
  'By: 2026-12-09',
  'Due: 2026-12-20',
  'Goal: More people finish signing up [a1b2c3d4]',
  'Done when: a new user gets the email in their language within a minute',
].join('\n');
const FINISHED = [
  'Title: The welcome email',
  'Where we are: the email is sent, and the person saw it in a real inbox.',
  'Due: 2026-12-20',
  'Goal: More people finish signing up [a1b2c3d4]',
  'Done when: a new user gets the email in their language within a minute',
  'Finished: yes',
].join('\n');
const MINIMAL = 'Title: The welcome email\nWhere we are: the email is written; its look is missing.';
const cardWith = (original, replacement) => replaced(CARD, original, replacement);
const cardError = (text, ...codes) => oneProblem(f.checkCard(text).errors, ...codes);
const fenced = (body, fence = '```') => `${fence}handoff\n${body}\n${fence}`;

test('a card with every field it can hold passes, each field read into what it means', () => {
  assert.deepEqual(f.checkCard(CARD), {
    fields: {
      title: 'The welcome email',
      where: 'the email is written in both languages; its look in a real inbox is missing.',
      waitingFor: 'your look at the email in your own inbox',
      by: '2026-12-09',
      due: '2026-12-20',
      goal: { title: 'More people finish signing up', id: 'a1b2c3d4' },
      doneWhen: 'a new user gets the email in their language within a minute',
    },
    errors: [],
  });
  assert.deepEqual(f.checkCard(FINISHED), {
    fields: {
      title: 'The welcome email',
      where: 'the email is sent, and the person saw it in a real inbox.',
      due: '2026-12-20',
      goal: { title: 'More people finish signing up', id: 'a1b2c3d4' },
      doneWhen: 'a new user gets the email in their language within a minute',
      finished: true,
    },
    errors: [],
  });
});

test('the cards with fewer fields, none, a goal by its title and a wait for a batch pass', () => {
  assert.deepEqual(f.checkCard(MINIMAL), { fields: { title: 'The welcome email', where: 'the email is written; its look is missing.' }, errors: [] });
  // `none` is a choice the person made: it is kept, as null, apart from a field not written.
  const none = f.checkCard('Where we are: the email is written.\nWaiting for: your choice of the sender\nBy: none\nDue: none\nGoal: none');
  assert.deepEqual(none, { fields: { where: 'the email is written.', waitingFor: 'your choice of the sender', by: null, due: null, goal: null }, errors: [] });
  assert.deepEqual(f.checkCard(cardWith('[a1b2c3d4]', '')).fields.goal, { title: 'More people finish signing up', id: null });
  // A title that ends in brackets without an id of eight hexadecimal characters is a title.
  assert.deepEqual(f.checkCard(cardWith('[a1b2c3d4]', '[beta]')).fields.goal, { title: 'More people finish signing up [beta]', id: null });
  assert.deepEqual(f.checkCard('Where we are: the export is built.\nWaiting for: onboarding/D3').fields, { where: 'the export is built.', waitingFor: 'onboarding/D3' });
  // Blank lines, CRLF line ends and the spaces around a value do not count.
  assert.deepEqual(f.checkCard(`\n${CARD.replace('By: ', 'By:   ').replace(/\n/g, '\r\n\r\n')}\n`), f.checkCard(CARD));
});

test('a card with every field at its longest, in letters of several bytes, stays within 1,500 characters and passes but for Finished', () => {
  const longest = f.CARD_FIELDS.map((field) => {
    if (field.form === 'date') return `${field.label}: 2026-12-31`;
    if (field.form === 'yes') return `${field.label}: yes`;
    if (field.form === 'goal') return `${field.label}: ${'\u00e8'.repeat(field.max - 11)} [a1b2c3d4]`;
    return `${field.label}: ${'\u{1F44D}'.repeat(field.max)}`;
  }).join('\n');
  // Every field fits, and each passes; Finished alone is left out, since the card also waits for the person.
  const { fields, errors } = f.checkCard(longest);
  assert.equal(oneProblem(errors, 'card.finishedWhileWaiting').line, f.CARD_FIELDS.length);
  assert.deepEqual(Object.keys(fields), f.CARD_FIELDS.map((field) => field.key).filter((key) => key !== 'finished'));
  assert.ok([...longest].length <= f.CARD_MAX, `${[...longest].length} characters`);
});

test('Finished beside a Waiting for line is left out with its problem, whatever the two values, and the wait stays', () => {
  // If something waits for the person, the work is not finished: the card keeps the wait, and a later card says Finished.
  const both = f.checkCard(`${CARD}\nFinished: yes`);
  assert.deepEqual(both.fields, f.checkCard(CARD).fields);
  assert.equal(oneProblem(both.errors, 'card.finishedWhileWaiting').line, 8);
  // Reported beside the problems of either value: the check at the end of an answer sends Claude back once, and that
  // one correction must make the card right. Without its Finished line the card with an empty wait has one problem.
  const wrong = cardWith('Waiting for: your look at the email in your own inbox\nBy: 2026-12-09', 'Waiting for:');
  const bad = f.checkCard(`${wrong}\nFinished: no`);
  assert.deepEqual(bad.errors.map((e) => [e.line, e.code]), [[3, 'card.empty'], [7, 'card.finished'], [7, 'card.finishedWhileWaiting']]);
  assert.ok(!('finished' in bad.fields));
  assert.equal(oneProblem(f.checkCard(wrong).errors, 'card.empty').line, 3);
});

test('a card out of form fails, each case with its own problem on its line', () => {
  const cases = [
    ['Done when:', 'Notes:', 'card.unknownLabel', 7],
    ['within a minute', 'within a minute\nthe end', 'card.notField', 8],
    ['Due: 2026-12-20\nGoal: More people finish signing up [a1b2c3d4]', 'Goal: More people finish signing up [a1b2c3d4]\nDue: 2026-12-20', 'card.order', 6],
    ['By: 2026-12-09', 'By: 2026-02-30', 'card.dateDay', 4],
    ['By: 2026-12-09', 'By: gioved\u00ec', 'card.dateForm', 4],
    ['Due: 2026-12-20', 'Due: 20/12/2026', 'card.dateForm', 5],
    ['Due: 2026-12-20', 'Due: 2150-01-01', 'card.dateYear', 5],
    ['By: 2026-12-09', 'By: 1999-12-31', 'card.dateYear', 4],
    ['Title: The welcome email', `Title: ${'t'.repeat(101)}`, 'card.tooLong', 1],
    ['Due: 2026-12-20', 'Due:', 'card.empty', 5],
    ['in a real inbox', 'in a real\u0007 inbox', 'card.control', 2],
    ['in a real inbox', 'in a real \u202Einbox', 'card.control', 2],
  ];
  for (const [original, replacement, code, line] of cases) {
    const e = cardError(cardWith(original, replacement), code);
    assert.equal(e.line, line, `${code}: line ${e.line}`);
  }
  assert.equal(cardError(replaced(FINISHED, 'Finished: yes', 'Finished: no'), 'card.finished').line, 6);
  // `By:` without its wait is left out: its date belongs to the wait.
  const by = f.checkCard('Where we are: the email is written.\nBy: 2026-12-09');
  assert.deepEqual(by.fields, { where: 'the email is written.' });
  assert.equal(oneProblem(by.errors, 'card.byWithoutWait').line, 2);
  // A `By:` that is not a date and has no wait gets both problems at once: told only of the date, a correction leaves
  // the card wrong. Without that line the card passes, with no wait and no date filled in.
  const both = f.checkCard('Where we are: the draft is ready.\nBy: thursday');
  assert.deepEqual(both.fields, { where: 'the draft is ready.' });
  assert.deepEqual(both.errors.map((e) => [e.line, e.code]), [[2, 'card.dateForm'], [2, 'card.byWithoutWait']]);
  assert.deepEqual(f.checkCard('Where we are: the draft is ready.'), { fields: { where: 'the draft is ready.' }, errors: [] });
  const where =cardError(cardWith('Where we are: the email is written in both languages; its look in a real inbox is missing.\n', ''), 'card.missingWhere');
  assert.equal(where.line, null);
});

test('a field written twice is left out whole, and only that field', () => {
  const { fields, errors } = f.checkCard(cardWith('Title: The welcome email', 'Title: The welcome email\nTitle: The email'));
  const e = oneProblem(errors, 'card.duplicate');
  assert.deepEqual([e.line, e.params.first], [2, 1]);
  assert.ok(!('title' in fields));
  assert.deepEqual(Object.keys(fields), ['where', 'waitingFor', 'by', 'due', 'goal', 'doneWhen']);
});

test('a card over 1,500 characters is left out whole', () => {
  const { fields, errors } = f.checkCard(cardWith('within a minute', `within a minute\n${'x'.repeat(f.CARD_MAX)}`));
  assert.deepEqual(fields, {});
  assert.ok(oneProblem(errors, 'card.tooLarge').params.count > f.CARD_MAX);
});

test('the problems of a card are bounded: ten at most, then how many more, none longer than a sentence', () => {
  const garbage = Array.from({ length: 25 }, (_, i) => `\u001b[31m${String(i).padStart(2, '0')}${'L'.repeat(40)}: v`).join('\n');
  const { errors } = f.checkCard(garbage);
  assert.equal(errors.length, 11);
  assert.equal(errors.at(-1).code, 'card.moreProblems');
  assert.equal(errors.at(-1).params.count, 16); // 25 unknown labels and the missing Where we are, less the ten shown
  for (const e of errors) {
    const { text } = { text: composed(e) };
    for (const language of LANGUAGES) {
      assert.ok(text[language].length < 200, text[language]);
      assert.doesNotMatch(text[language], /\u001b/);
    }
  }
});

test('the cards of a message: only top-level handoff blocks, with backticks or tildes alike', () => {
  const message = `Done.\n\n${fenced(MINIMAL)}\n\nThe prompt:\n\n\`\`\`text\nGo on.\n\`\`\`\n`;
  assert.deepEqual(f.readCards(message), [{ line: 3, ...f.checkCard(MINIMAL) }]);
  assert.deepEqual(f.readCards(message.replace(/```/g, '~~~')), f.readCards(message));
  assert.deepEqual(f.readCards(message.replace(/\n/g, '\r\n')), f.readCards(message));
  assert.deepEqual(f.readCards('No card here.\n```text\nTitle: x\n```\n'), []);
  // An example of a card inside another block is that block's text, never a card.
  for (const [outer, inner] of [['````', '```'], ['~~~', '```'], ['```', '~~~']]) {
    const example = `${outer}markdown\n${fenced(cardWith('By: 2026-12-09', 'By: 2026-02-30'), inner)}\n${outer}\n`;
    assert.deepEqual(f.readCards(`${example}\n${fenced(MINIMAL)}\n`), [{ line: 13, ...f.checkCard(MINIMAL) }], `${outer} around ${inner}`);
  }
  // A ~~~ card closes only on tildes: a line of backticks inside it is a line of the card.
  const tildes = f.readCards(`~~~handoff\n${MINIMAL}\n\`\`\`\n~~~\n`);
  assert.equal(oneProblem(tildes[0].errors, 'card.notField').line, 3);
  // The problems count the lines of the card, the card the line of its fence; two cards are two.
  const two = f.readCards(`${fenced(MINIMAL)}\n\nAgain:\n\n${fenced(replaced(FINISHED, 'Finished: yes', 'Finished: no'))}\n`);
  assert.deepEqual(two.map((c) => c.line), [1, 8]);
  assert.equal(oneProblem(two[1].errors, 'card.finished').line, 6);
});

test('a card inside a list item is an example, never a card, and the card after the list is read', () => {
  // A block opened on the line of a list marker belongs to the item, and its lines start where the item's text does.
  const indented = (text, pad) => text.split('\n').map((l) => pad + l).join('\n');
  const inItem = (marker, outer, inner) => {
    const pad = ' '.repeat(marker.length);
    return `${marker}${outer}markdown\n${indented(fenced(cardWith('Due: 2026-12-20', 'Due: none'), inner), pad)}\n${pad}${outer}\n`;
  };
  const cases = [['- ', '````', '```'], ['- ', '~~~', '```'], ['1. ', '````', '```'], ['10. ', '````', '```'], ['  - ', '~~~~', '~~~']];
  for (const [marker, outer, inner] of cases) {
    const message = `${inItem(marker, outer, inner)}\n${fenced(MINIMAL)}\n`;
    const line = message.split('\n').indexOf('```handoff') + 1;
    assert.deepEqual(f.readCards(message), [{ line, ...f.checkCard(MINIMAL) }], `${marker}${outer} around ${inner}`);
  }
  // A handoff block of its own inside a list item is an example too: a card starts its line.
  assert.deepEqual(f.readCards(`- For example:\n\n${indented(fenced(MINIMAL), '  ')}\n`), []);
  // A line that starts before the item's text ends the item, and the block inside it, as Markdown reads them.
  const unclosed = `- \`\`\`\`markdown\n${indented(fenced(MINIMAL), '  ')}\n\nThe example ends here.\n\n${fenced(MINIMAL)}\n`;
  assert.deepEqual(f.readCards(unclosed), [{ line: 9, ...f.checkCard(MINIMAL) }]);
});

test('a card whose block does not close is left out whole', () => {
  const [card] = f.readCards(`Done.\n\n${fenced(MINIMAL).replace(/```$/, '')}\nThe prompt follows.`);
  assert.deepEqual(card.fields, {});
  assert.equal(oneProblem(card.errors, 'card.unclosed').line, null);
});

// ---------- the command ----------

// A project in a temporary folder, with the fixtures where the manifest expects them. The folders go at the end.
const tempDirs = [];
after(() => { for (const folder of tempDirs) fs.rmSync(folder, { recursive: true, force: true }); });
const tempDir = (prefix) => {
  const folder = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), prefix)));
  tempDirs.push(folder);
  return folder;
};
function project(file = {}) {
  const root = tempDir('method-check-');
  const all = {
    '.claude/method.json': MANIFEST,
    'plans/onboarding.md': ONBOARDING,
    'plans/editor-rewrite.md': EDITOR,
    'reviews/request-R-42.md': REQUEST,
    ...file,
  };
  for (const [name, text] of Object.entries(all)) {
    fs.mkdirSync(path.dirname(path.join(root, name)), { recursive: true });
    fs.writeFileSync(path.join(root, name), text);
  }
  return root;
}
// The command as a hook runs it: in English unless ZORDON_CC_LANG says otherwise. One still waiting after 10 seconds, as on a
// pipe it opened, is stopped, and has no status.
function runIn(language, cwd, ...args) {
  return spawnSync(process.execPath, [BIN, ...args], { cwd, env: envIn(language), encoding: 'utf8', timeout: 10_000 });
}
function envIn(language) {
  const env = { ...process.env, ZORDON_HOME: path.join(os.tmpdir(), 'no-zordon-here') }; // never the settings of who runs the tests
  if (language === undefined) delete env.ZORDON_CC_LANG;
  else env.ZORDON_CC_LANG = language;
  return env;
}
// A commit message given on the standard input, as the closing skill gives it.
const sent = (cwd, input, language) => spawnSync(process.execPath, [BIN, '--commit', '-'], { cwd, env: envIn(language), input, encoding: 'utf8', timeout: 10_000 });
const run = (cwd, ...args) => runIn(undefined, cwd, ...args);
const CHOICES = say.en('cli.choices', { options: Object.entries(f.PROJECT_OPTIONS).map(([id, levels]) => `${id} (${levels.join(', ')})`).join(', ') }) + '\n';
const badStatus = () => onboardingWith('title: The whole build, status: done', 'title: The whole build, status: finished');

test('method-check is executable and checks only the files the manifest names', () => {
  assert.ok(fs.statSync(BIN).mode & 0o111);
  const root = project({
    'plans/other-tool.md': '---\nphase: 01\nplan: 02\n---\n# Another tool\n',
    'reviews/request-R-39.md': 'ID: R-39\nKind: code\nDate: 2026-11-30 14:58\n',
    'reviews/request-R-43.md': 'ID: R-43\n<!-- booked -->\n',
    'README.md': '---\nformat: 1\nthis is not a plan\n',
  });
  const r = run(root, 'plans/onboarding.md', 'plans/editor-rewrite.md', 'reviews/request-R-42.md',
    'reviews/request-R-43.md', 'reviews/request-R-39.md', 'README.md', 'plans/other-tool.md', '.claude/method.json');
  assert.equal(r.stderr, '');
  assert.equal(r.status, 0);
  assert.equal(r.stdout, [
    'plans/onboarding.md: in order.', 'plans/editor-rewrite.md: in order.', 'reviews/request-R-42.md: in order.',
    'reviews/request-R-43.md: in order.', 'plans/other-tool.md: no method header, not checked.',
    '.claude/method.json: in order.', CHOICES,
  ].join('\n'));
  // from another folder, with an absolute path: the project is found from the file
  assert.equal(run(os.tmpdir(), path.join(root, 'plans/onboarding.md')).status, 0);
});

test('method-check on a broken plan exits 1, with file, line and the fact', () => {
  const root = project({ 'plans/onboarding.md': badStatus() });
  const r = run(root, 'plans/onboarding.md');
  assert.equal(r.status, 1);
  assert.equal(r.stdout, '');
  assert.equal(r.stderr, `plans/onboarding.md, line ${lineWith(ONBOARDING, 'code: T18g')}: "finished" is not a status of batch T18g; the statuses are todo, doing, done, dropped.\n`);
});

test('method-check speaks Italian with ZORDON_CC_LANG=it, and English otherwise', () => {
  const root = project({ 'plans/onboarding.md': badStatus() });
  const line = lineWith(ONBOARDING, 'code: T18g');
  const italian = runIn('it', root, 'plans/onboarding.md', 'plans/editor-rewrite.md');
  assert.deepEqual([italian.status, italian.stdout, italian.stderr], [1, 'plans/editor-rewrite.md: in ordine.\n',
    `plans/onboarding.md, riga ${line}: "finished" non è uno stato del lotto T18g; gli stati sono todo, doing, done, dropped.\n`]);
  for (const language of ['en', 'fr', '', 'IT']) {
    const r = runIn(language, root, 'plans/onboarding.md', 'plans/editor-rewrite.md');
    assert.deepEqual([r.status, r.stdout], [1, 'plans/editor-rewrite.md: in order.\n'], language);
    assert.match(r.stderr, new RegExp(`^plans/onboarding\\.md, line ${line}: "finished" is not a status`), language);
  }
  const usage = runIn('it', root, '--what', 'x');
  assert.equal(usage.status, 2);
  assert.match(usage.stderr, /^uso: method-check/);
});

test('method-check outside a project with the method, or through a link that leads out, stays silent', () => {
  const outside = tempDir('no-method-');
  fs.writeFileSync(path.join(outside, 'plan-x.md'), '---\nformat: 1\nbroken\n');
  const r = run(outside, 'plan-x.md');
  assert.deepEqual([r.status, r.stdout, r.stderr], [0, '', '']);
  const root = project();
  fs.symlinkSync(path.join(outside, 'plan-x.md'), path.join(root, 'plans', 'outside.md'));
  const l = run(root, 'plans/outside.md');
  assert.deepEqual([l.status, l.stdout, l.stderr], [0, '', '']);
});

test('method-check with a broken manifest says so once and exits 1', () => {
  const root = project({ '.claude/method.json': replaced(MANIFEST, '"plans/*.md"', '"../*.md"') });
  const r = run(root, 'plans/onboarding.md', 'plans/editor-rewrite.md');
  assert.equal(r.status, 1);
  assert.match(r.stderr, /^\.claude\/method\.json, line 3: the pattern "\.\.\/\*\.md" leaves the project with \.\.:[^\n]*\n$/);
});

test('method-check on the manifest lists the choices it can hold, by the names and the values that are written there', () => {
  const r = run(project(), '.claude/method.json');
  assert.deepEqual([r.status, r.stderr], [0, '']);
  const [order, choices, ...rest] = r.stdout.trimEnd().split('\n');
  assert.deepEqual([order, rest], ['.claude/method.json: in order.', []]);
  // Each one as listed, written in `options`, is a choice.
  const listed = [...choices.matchAll(/([a-z-]+) \(([a-z, ]+)\)/g)].map(([, id, levels]) => [id, levels.split(', ')]);
  assert.deepEqual(Object.fromEntries(listed), f.PROJECT_OPTIONS);
  assert.match(choices, /reviews\.reviewer: claude, nobody /);
});

for (const [what, options, reviewer, code, params] of [
  ['a choice', { scale: 'huge' }, 'codex', 'manifest.optionLevel', { value: 'huge', option: 'scale', levels: 'personal, large' }],
  ['who reviews', { scale: 'large' }, 'Codex', 'manifest.reviewer', {}],
]) test(`method-check tells ${what} that is not one on the manifest alone: the other files, a closing and a commit are checked as before`, () => {
  const written = withOptions(options, reviewer), key = code === 'manifest.reviewer' ? '"reviewer"' : '"scale"';
  const root = project({ '.claude/method.json': written, 'message.txt': 'docs(prototypes): onboarding\n' });
  const told = `.claude/method.json, line ${written.split('\n').findIndex((l) => l.includes(key)) + 1}: ${say.en(code, params)}\n`;
  // The choices are listed there too, for whoever corrects the wrong one or adds another; not where the manifest is not in force.
  for (const [args, status, stdout, stderr] of [
    [['.claude/method.json'], 1, CHOICES, told],
    [['--manifest'], 1, CHOICES, path.join(root, told)],
    [['plans/onboarding.md', '.claude/method.json'], 1, 'plans/onboarding.md: in order.\n' + CHOICES, told],
    [['plans/onboarding.md'], 0, 'plans/onboarding.md: in order.\n', ''],
    [['--close', 'plans/onboarding.md', 'T18g'], 0, 'Batch: onboarding/T18g\n', ''],
    [['--commit', 'message.txt'], 0, 'message.txt: in order.\n', ''],
  ]) {
    const r = run(root, ...args);
    assert.deepEqual([r.status, r.stdout, r.stderr], [status, stdout, stderr], args.join(' '));
  }
});

test('method-check does not open a manifest that leads out of the project through a link, on the file or on .claude', () => {
  // Outside, a manifest that would make the plan pass: reading it would print `in order.` and exit 0.
  const outside = tempDir('manifest-outside-');
  fs.mkdirSync(path.join(outside, '.claude'));
  fs.writeFileSync(path.join(outside, '.claude', 'method.json'), MANIFEST);
  const message = '.claude/method.json: is a link that leads out of the project, so it is not read; without a manifest no file of the project is checked.\n';
  const onFile = project();
  fs.rmSync(path.join(onFile, '.claude', 'method.json'));
  fs.symlinkSync(path.join(outside, '.claude', 'method.json'), path.join(onFile, '.claude', 'method.json'));
  const onFolder = project();
  fs.rmSync(path.join(onFolder, '.claude'), { recursive: true });
  fs.symlinkSync(path.join(outside, '.claude'), path.join(onFolder, '.claude'));
  for (const root of [onFile, onFolder]) {
    let r = run(root, 'plans/onboarding.md', 'plans/editor-rewrite.md');
    assert.deepEqual([r.status, r.stdout, r.stderr], [1, '', message], root);
    r = run(root, '--close', 'plans/onboarding.md', 'T18g');
    assert.deepEqual([r.status, r.stdout, r.stderr], [1, '', message], root);
  }
  // A link that stays inside the project is the project's manifest, and works.
  const inner = project({ 'config/method.json': MANIFEST });
  fs.rmSync(path.join(inner, '.claude', 'method.json'));
  fs.symlinkSync(path.join('..', 'config', 'method.json'), path.join(inner, '.claude', 'method.json'));
  const r = run(inner, 'plans/onboarding.md');
  assert.deepEqual([r.status, r.stdout, r.stderr], [0, 'plans/onboarding.md: in order.\n', '']);
});

test('method-check --manifest finds the manifest that holds in the current folder, says where it is and lists its choices or its errors', () => {
  const root = project({ 'apps/site/index.html': '', 'apps/own/.claude/method.json': replaced(MANIFEST, '"plans/*.md"', '"../*.md"') });
  const site = path.join(root, 'apps', 'site'), own = path.join(root, 'apps', 'own'), at = (folder) => path.join(folder, '.claude', 'method.json');
  for (const folder of [root, site]) {
    const r = run(folder, '--manifest');
    assert.deepEqual([r.status, r.stdout, r.stderr], [0, `${at(root)}: in order.\n${CHOICES}`, ''], folder);
  }
  // The nearest one, as at the start of a conversation: here it has an error outside its choices, so it is not in force.
  const r = run(own, '--manifest');
  assert.deepEqual([r.status, r.stdout], [1, '']);
  assert.ok(r.stderr.startsWith(`${at(own)}, line 3: the pattern "../*.md" leaves the project with ..:`), r.stderr);
  // By its path through a link to the project's folder, it is still inside its project.
  const link = path.join(tempDir('link-'), 'project');
  fs.symlinkSync(root, link, 'junction');
  const linked = run(os.tmpdir(), at(link));
  assert.deepEqual([linked.status, linked.stdout, linked.stderr], [0, `.claude/method.json: in order.\n${CHOICES}`, '']);
  // The path is whole however long it is: Claude opens the file from there.
  const deep = project(), far = path.join(deep, ...Array(3).fill('a-folder-with-a-long-name-'.repeat(6)));
  fs.mkdirSync(far, { recursive: true });
  fs.renameSync(path.join(deep, '.claude'), path.join(far, '.claude'));
  assert.equal(run(far, '--manifest').stdout, `${at(far)}: in order.\n${CHOICES}`);
  // None, here or above, is not one in order, and by its path it is a file that is not there.
  const nowhere = tempDir('no-method-'), none = run(nowhere, '--manifest'), missing = run(nowhere, '.claude/method.json');
  assert.deepEqual([missing.status, missing.stdout, missing.stderr], [2, '', `.claude/method.json: ${say.en('cli.noFile')}\n`]);
  assert.deepEqual([none.status, none.stdout, none.stderr],
    [2, '', 'method-check --manifest: the current folder is not in a project with the method (no .claude/method.json in the folders above).\n']);
});

// What can be in the manifest's place and not be opened, each with the reason told. The link leads to the manifest of another
// project, in order: whoever followed it would say that all is well.
for (const [what, code, put, skip = false] of [
  ['a link that leads out of the project', 'manifest.outside', (at, other) => fs.symlinkSync(path.join(other, '.claude', 'method.json'), at)],
  ['a pipe', 'manifest.notAFile', (at) => assert.equal(spawnSync('mkfifo', [at]).status, 0), process.platform === 'win32' && 'no named pipes'],
  ['a folder', 'manifest.notAFile', (at) => fs.mkdirSync(at)],
  ['a file there is no permission to read', 'manifest.noPermission', (at) => fs.writeFileSync(at, MANIFEST, { mode: 0 }),
    (process.platform === 'win32' || process.getuid() === 0) && 'every file can be read here'],
]) test(`${what} in the manifest's place is told as what it is, by its path, from a folder below and to whoever asks`, { skip }, async () => {
  const root = project({ 'apps/site/index.html': '' }), site = path.join(root, 'apps', 'site'), at = path.join(root, '.claude', 'method.json');
  fs.rmSync(at);
  put(at, project());
  for (const [cwd, args, where] of [
    [root, ['.claude/method.json'], '.claude/method.json'], [os.tmpdir(), [at], '.claude/method.json'], [root, ['plans/onboarding.md'], '.claude/method.json'],
    [root, ['--manifest'], at], [site, ['--manifest'], at],
  ]) {
    const r = run(cwd, ...args);
    assert.deepEqual([r.status, r.stdout, r.stderr], [1, '', `${where}: ${say.en(code)}\n`], `${args} in ${cwd}`);
  }
  // What the start of a conversation and the page get.
  assert.deepEqual(await methodOf(site), { situation: 'broken', root, manifest: null, errors: [{ line: null, code, params: {} }] });
});

test('a manifest that cannot be read for any other reason says which, and stops nobody who asks', async () => {
  const root = project();
  fs.rmSync(path.join(root, '.claude', 'method.json')); // gone between finding it and reading it
  const { manifest: none, errors } = await manifestOf(root);
  assert.deepEqual([none, errors], [null, [{ line: null, code: 'manifest.unreadable', params: { why: 'ENOENT' } }]]);
  composed(errors[0]);
});

test('method-check --close and --commit', () => {
  const root = project({
    'message.txt': 'docs(prototypes): onboarding, T18g done\n\nBatch: onboarding/T18g\nCo-Authored-By: Claude <noreply@anthropic.com>\n',
    'wrong.txt': 'feat(mobile, web): two apps\n',
  });
  let r = run(root, '--close', 'plans/onboarding.md', 'T18g');
  assert.deepEqual([r.status, r.stdout, r.stderr], [0, 'Batch: onboarding/T18g\n', '']);
  r = run(root, '--close', 'plans/onboarding.md', 'T4');
  assert.equal(r.status, 1);
  assert.match(r.stderr, /^plans\/onboarding\.md, line \d+: batch T4 has no date/);
  assert.equal(r.stdout, '');
  r = run(root, '--close', 'reviews/request-R-42.md', 'D3');
  assert.equal(r.status, 2);
  r = run(root, '--commit', 'message.txt');
  assert.deepEqual([r.status, r.stdout, r.stderr], [0, 'message.txt: in order.\n', '']);
  r = run(root, '--commit', 'wrong.txt');
  assert.equal(r.status, 1);
  assert.match(r.stderr, /^wrong\.txt, line 1: mobile and web are apps/);
});

test('method-check --commit - checks the message on its standard input, with no file', () => {
  const root = project();
  const good = 'docs(prototypes): onboarding, T18g done\n\nBatch: onboarding/T18g\nCo-Authored-By: Claude <noreply@anthropic.com>\n';
  let r = sent(root, good);
  const mark = /^the message: in order\. Fingerprint: ([0-9a-f]{8})\.\n$/.exec(r.stdout)?.[1];
  assert.deepEqual([r.status, typeof mark, r.stderr], [0, 'string', '']);
  r = sent(root, good, 'it');
  assert.deepEqual([r.status, r.stdout, r.stderr], [0, `${say.it('cli.theMessage')}: ${say.it('cli.okSent', { mark })}\n`, '']);
  // The fingerprint is the same for the texts git saves as one message, and another for any other text: one in order
  // with the line of another batch too (R-88 A2).
  const markOf = (text) => /Fingerprint: ([0-9a-f]{8})\./.exec(sent(root, text).stdout)?.[1];
  assert.equal(markOf('\n\n' + good.replace('\n\n', '  \n\n\n\n') + '\n\n'), mark);
  assert.equal(markOf(good.replaceAll('\n', '\r\n')), mark);
  const other = markOf(good.replace('onboarding/T18g', 'onboarding/T4'));
  assert.ok(other && other !== mark, 'another batch, the same fingerprint');
  assert.notEqual(markOf(good.replace('T18g done', 'T18g  done')), mark);
  r = sent(root, 'feat(mobile, web): two apps\n');
  assert.equal(r.status, 1);
  assert.match(r.stderr, /^the message, line 1: mobile and web are apps/);
  assert.equal(r.stdout, '');
  // Nothing sent is a message with nothing in it, not one in order.
  r = sent(root, '');
  assert.equal(r.status, 1);
  assert.equal(r.stdout, '');
  // Outside a project with the method, as with a file.
  assert.equal(sent(os.tmpdir(), good).status, 2);
  // A file called "-" is not what is read: the name means the input.
  fs.writeFileSync(path.join(root, '-'), 'feat(mobile, web): two apps\n');
  assert.equal(sent(root, good).status, 0);
});

test('method-check used wrongly exits 2', () => {
  const root = project();
  for (const args of [[], ['--close', 'plans/onboarding.md'], ['--commit'], ['--what', 'x'], ['--manifest', 'x'], ['missing.md']]) {
    assert.equal(run(root, ...args).status, 2, args.join(' '));
  }
  assert.equal(run(os.tmpdir(), '--commit', 'x.txt').status, 2);
});
