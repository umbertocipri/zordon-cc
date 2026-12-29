// Tests of registers.mjs, the form of the files of the bugs and of the proposals, and of what stands on it: the check hook
// after an edit of one of them, and method-check on them, with `--next`. Run with: node --test plugin/method/registers.test.mjs
//
// The two texts below are in order. Every failing case is one of them with one piece changed, and must fail with exactly one
// problem, its own, on its line, whose sentence composes in every language. The hook runs as Claude Code runs it, and git is
// the real one, in temporary folders. That the files Zordon makes in a project are in order is tested with the server, which
// makes them.

import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { asTold, checkRegister, headingOf, proposalsIn, sinceEdit, markdownLines } from './registers.mjs';
import { REGISTER_FILES, REGISTER_MAX } from './project.mjs';
import { translator } from './i18n.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const HOOK = path.join(HERE, 'hook.mjs'), CHECK = path.join(HERE, '..', 'bin', 'method-check');
const { bug: BUG_FILE, proposal: PROPOSAL_FILE } = REGISTER_FILES;
const LANGUAGES = ['en', 'it'];
const CATALOGS = Object.fromEntries(LANGUAGES.map((l) => [l, JSON.parse(fs.readFileSync(path.join(HERE, 'locales', `${l}.json`), 'utf8'))]));

const HEADER = '| # | what | found | status |\n|---|---|---|---|';
const entry = (number, title, status, day = `2026-12-0${number}`) => `## B${number} — ${title} — ${status}

**Found on** ${day}

**What I saw.** Something.

**Where.** On the first page. **Pre-existing:** yes.
`;
const BUGS = `# Bugs

> A row is \`| B9 | A title | 2026-12-02 | **OPEN**, LOW |\`.

## Open

${HEADER}
| B2 | The menu \\| closes | 2026-12-02 | **TO INVESTIGATE** |
| B3 | The price is wrong | 2026-12-03 | ~~**TO INVESTIGATE**~~ **IN PROGRESS**, HIGH presumed |

## Closed

${HEADER}
| B1 | The page is white | 2026-12-01 | **DONE** (1.2.0), LOW |
| B4 | The font is thin | 2026-12-04 | **NOT A BUG** |

${entry(1, 'The page is white', '**DONE** (1.2.0), LOW')}
${entry(2, 'The menu | closes', '**TO INVESTIGATE**')}
${entry(3, 'The price is wrong', '**IN PROGRESS**, HIGH presumed')}
${entry(4, 'The font is thin', '**NOT A BUG**')}
\`\`\`
## B7, an example
\`\`\`
`;
const PROPOSALS = `# Proposals

### How this file is kept

## To build

### P2 — A page with the prices
**What:** a page.

**Why:** people ask.

**Next step:**

\`\`\`text
Write the page.
(zordon-cc, chain prices-20261205)
\`\`\`

### 5. An older form
**What:** a thing. **Why:** a reason.

#### A heading inside it

## To verify

### P7 — Does it print
**What:** the print. **Why:** nobody tried.
`;
const TEXTS = { bug: BUGS, proposal: PROPOSALS };

function replaced(text, original, replacement) {
  assert.ok(text.includes(original), `the text does not contain ${JSON.stringify(original)}`);
  return text.replace(original, () => replacement);
}
const lineWith = (text, piece) => text.split('\n').findIndex((l) => l.includes(piece)) + 1;
function inEveryLanguage({ code, params }) {
  for (const l of LANGUAGES) {
    assert.ok(Object.hasOwn(CATALOGS[l], code), `${code} is missing from ${l}.json`);
    assert.doesNotMatch(translator(l, CATALOGS[l], CATALOGS.en)(code, params), /\{\w+\}/, `${l}: ${code}`);
  }
}

test('the two registers in order pass, a bug nobody has judged yet included, and a file with no entry too', () => {
  for (const [kind, text] of Object.entries(TEXTS)) {
    const { inForm, errors, read } = checkRegister(kind, text);
    assert.deepEqual([inForm, errors], [true, []], kind);
    assert.deepEqual([...read.keys()].sort(), kind === 'bug' ? ['B1', 'B1 row', 'B2', 'B2 row', 'B3', 'B3 row', 'B4', 'B4 row'] : ['P2', 'P5', 'P7']);
    assert.deepEqual(checkRegister(kind, text.replaceAll('\n', '\r\n')).errors, [], `${kind}, with Windows line endings`);
  }
  assert.deepEqual(checkRegister('bug', `# Bugs\n\n## Open\n\n${HEADER}\n\n## Closed\n\n${HEADER}\n`).errors, []);
  assert.deepEqual(checkRegister('proposal', '# Proposals\n\n## To build\n\n## To verify\n').errors, []);
  // An example with the title of one that is in its place, and a status whose history is in the title too.
  assert.deepEqual(checkRegister('proposal', replaced(PROPOSALS, '### 5. An', '```\n### P2 — A page with the prices\n```\n\n### 5. An')).errors, []);
  assert.deepEqual(checkRegister('bug', replaced(BUGS, 'wrong — **IN PROGRESS**', 'wrong — ~~**TO INVESTIGATE**~~ **IN PROGRESS**')).errors, []);
});

// [kind, the piece changed, what it becomes, the problem, a piece of the line it is told on (null for none), and what more is told with it]
const ROW3 = '| B3 | The price is wrong | 2026-12-03 | ~~**TO INVESTIGATE**~~ **IN PROGRESS**, HIGH presumed |', TITLE3 = '## B3 — The price is wrong — **IN PROGRESS**, HIGH presumed';
const both = (from, to) => (text) => replaced(replaced(text, ROW3, ROW3.replace(from, to)), TITLE3, TITLE3.replace(from, to));
const CASES = [
  ['bug', 'no section of the open ones', ['## Open', '## Aperti'], 'register.noSection', null],
  ['bug', 'no section of the closed ones', ['## Closed', '## Chiusi'], 'register.noSection', null],
  ['bug', 'the words of the table translated', [HEADER, '| # | cosa | trovato | stato |\n|---|---|---|---|'], 'bugs.noTable', null],
  ['bug', 'a | that splits a cell', ['The menu \\| closes', 'The menu | closes'], 'bugs.cells', '| B2 |'],
  ['bug', 'a number without its letter', ['| B4 | The font', '| B04 | The font'], 'bugs.number', '| B04 |', 'and its entry'],
  ['bug', 'a day in another form', ['2026-12-03 | ~~', '03/12/2026 | ~~'], 'bugs.found', '| B3 |'],
  ['bug', 'a status translated', both('**IN PROGRESS**', '**IN CORSO**'), 'bugs.status', '| B3 |'],
  ['bug', 'a severity translated', both('HIGH presumed', 'ALTA'), 'bugs.severity', '| B3 |'],
  ['bug', 'no severity once somebody has investigated it', both(', HIGH presumed', ''), 'bugs.severity', '| B3 |'],
  ['bug', 'a closed bug among the open ones', both('**IN PROGRESS**, HIGH presumed', '**DONE** (1.3.0), HIGH'), 'bugs.closed', '| B3 |'],
  ['bug', 'an open bug among the closed ones', (t) => replaced(t, '**NOT A BUG** |', '**OPEN**, LOW |').replace('thin — **NOT A BUG**', 'thin — **OPEN**, LOW'), 'bugs.open', '| B4 |'],
  ['bug', 'done, without since when', (t) => t.replaceAll('**DONE** (1.2.0), LOW', '**DONE**, LOW'), 'bugs.when', '| B1 |'],
  ['bug', 'a row after an empty line', [`${HEADER}\n| B2`, `${HEADER}\n\n| B2`], 'bugs.rowOutside', '| B2 |', 'and the one below'],
  ['bug', 'a number in two rows', ['| B4 | The font', '| B1 | The page is white | 2026-12-01 | **DONE** (1.2.0), LOW |\n| B4 | The font'], 'register.twice', null],
  ['bug', 'an entry with short dashes', [TITLE3, TITLE3.replaceAll('—', '-')], 'bugs.entryForm', '## B3 -'],
  ['bug', 'a label translated', [`${TITLE3}\n\n**Found on**`, `${TITLE3}\n\n**Visto**`], 'bugs.noLabel', '## B3 —'],
  ['bug', 'a row with no entry yet', [entry(4, 'The font is thin', '**NOT A BUG**'), ''], 'bugs.noEntry', '| B4 |'],
  ['bug', 'an entry with no row yet', ['| B4 | The font is thin | 2026-12-04 | **NOT A BUG** |\n', ''], 'bugs.noRow', '## B4 —'],
  ['bug', 'a row being moved, in both tables', ['| B4 | The font', `${ROW3.replace('~~**TO INVESTIGATE**~~ **IN PROGRESS**, HIGH presumed', '**DONE** (1.3.0), HIGH')}\n| B4 | The font`], 'bugs.moving', null],
  ['bug', 'a status changed only in the row', [ROW3, ROW3.replace('HIGH presumed', 'HIGH')], 'bugs.statusDiffers', '## B3 —'],
  ['bug', 'a title changed only in the entry', [TITLE3, TITLE3.replace('wrong', 'too high')], 'bugs.titleDiffers', '## B3 —'],
  ['bug', 'done, since a word that is neither a version nor a day', (t) => t.replaceAll('**DONE** (1.2.0), LOW', '**DONE** x7, LOW'), 'bugs.when', '| B1 |'],
  ['bug', 'done, since a day that does not exist', (t) => t.replaceAll('**DONE** (1.2.0), LOW', '**DONE** (2026-13-45), LOW'), 'bugs.when', '| B1 |'],
  ['bug', 'done, since a day with letters after it', (t) => t.replaceAll('**DONE** (1.2.0), LOW', '**DONE** (2026-12-01xyz), LOW'), 'bugs.when', '| B1 |'],
  ['bug', 'done, since a name that may be a version', (t) => t.replaceAll('**DONE** (1.2.0), LOW', '**DONE** (x7), LOW'), 'bugs.maybeWhen', '| B1 |'],
  ['bug', 'found on a day with letters after it', ['**Found on** 2026-12-03', '**Found on** 2026-12-03xyz'], 'bugs.entryDay', '## B3 —'],
  ['bug', 'found on a day with an accented letter after it', ['**Found on** 2026-12-03', '**Found on** 2026-12-03\u00e9'], 'bugs.entryDay', '## B3 —'],
  ['bug', 'a label with nothing after it', [`${TITLE3}\n\n**Found on** 2026-12-03\n\n**What I saw.** Something.`, `${TITLE3}\n\n**Found on** 2026-12-03\n\n**What I saw.**`], 'bugs.noLabel', '## B3 —'],
  ['bug', 'found on no day', ['**Found on** 2026-12-03', '**Found on** xyz'], 'bugs.entryDay', '## B3 —'],
  ['bug', 'found on another day than its row', ['**Found on** 2026-12-03', '**Found on** 2026-12-04'], 'bugs.foundDiffers', '## B3 —'],
  ['bug', 'a word that begins as a label', (t) => t.replace(TITLE3, '@').replace(/(@[^#]*)\*\*Where\.\*\*/, '$1**Wherever**').replace('@', () => TITLE3), 'bugs.noLabel', '## B3 —'],
  ['bug', 'a second section of the open ones, with a bug', ['\n## Closed', `\n## Open\n\n${HEADER}\n| B5 | It is slow | 2026-12-05 | **OPEN**, LOW |\n\n## Closed`], 'register.sectionTwice', null],
  ['bug', 'an entry one # below', ['## B3 — The', '### B3 — The'], 'bugs.level', '### B3 —'],
  ['bug', 'an entry one # below, and with no row', (t) => replaced(replaced(t, `${ROW3}\n`, ''), '## B3 — The', '### B3 — The'), 'register.maybeATitle', '### B3 —'],
  ['bug', 'a row at the end of the file', ['## B1 — The page', '| B5 | It is slow | 2026-12-05 | **OPEN**, LOW |\n\n## B1 — The page'], 'bugs.rowOutside', '| B5 |'],
  ['bug', 'a row in an entry, of a bug with no other', [TITLE3, `${TITLE3}\n\n| B5 | It is slow | 2026-12-05 | **OPEN**, LOW |`], 'bugs.rowElsewhere', '| B5 |'],
  ['bug', 'an example of a title in a block of code', ['## B7, an example', '## B7 — An example — **OPEN**, LOW'], 'register.maybeATitle', '## B7 —'],
  ['bug', 'an entry on the move, twice', ['```\n## B7', `${entry(4, 'The font is thin', '**NOT A BUG**')}\n\`\`\`\n## B7`], 'register.copied', null],
  ['bug', 'a block of code that never closes', ['## B7, an example\n```\n', '## B7, an example\n'], 'register.fence', '```'],
  ['proposal', 'a word that begins as a label', ['**Why:** people', '**Whynot** people'], 'proposals.noLabel', '### P2 —'],
  ['proposal', 'a label only quoted', ['**Why:** people ask.', 'There is no `**Why:**` here.'], 'proposals.noLabel', '### P2 —'],
  ['proposal', 'an entry one # above', ['### P2 — A page', '## P2 — A page'], 'proposals.endsSection', '## P2 —'],
  ['proposal', 'a title with one # too few, out of the two sections', ['### How this', '## P9 — A thing to build\n\n### How this'], 'proposals.level', '## P9 —'],
  ['proposal', 'a label in the middle of a sentence', ['**What:** the print. **Why:** nobody tried.', '**What:** the print, and the word **Why:** as an example.'], 'proposals.noLabel', '### P7 —'],
  ['proposal', 'a label after a dash', ['**What:** the print. **Why:** nobody tried.', '**What:** the print — **Why:** is an example.'], 'proposals.noLabel', '### P7 —'],
  ['proposal', 'a label with nothing after it', ['**Why:** people ask.', '**Why:**'], 'proposals.noLabel', '### P2 —'],
  ['proposal', 'a prompt on the line of its label', ['**Why:** nobody tried.', '**Why:** nobody tried.\n\n**Next step:** Start now'], 'proposals.noBlock', '### P7 —'],
  ['proposal', 'a label that says no more than no', ['**What:** the print. **Why:** nobody', '**What:** the print. **Why, no.** Nobody'], 'proposals.noLabel', '### P7 —'],
  ['proposal', 'an entry one # below', ['### P7 — Does', '#### P7 — Does'], 'register.maybeATitle', '#### P7 —'],
  ['proposal', 'a title with something before its #', ['### P7 — Does', '- ### P7 — Does'], 'register.maybeATitle', '- ### P7 —'],
  ['proposal', 'a title with signs around its #, and a step with its number', (t) => replaced(replaced(t, '### P7 — Does', '—###| P7 — Does'), '#### A heading', '#### 7. A heading'), 'register.maybeATitle', '—###|'],
  ['proposal', 'an older form one # above', (t) => replaced(t, '### P7 — Does', '## 7. Does'), 'register.maybeATitle', '## 7.'],
  ['proposal', 'a title in a block of code opened by mistake, that the next one closes', ['### 5. An older form', '```\n### 5. An older form\n```'], 'register.maybeATitle', '### 5.'],
  ['proposal', 'an entry on the move, in both sections', ['## To verify\n', '## To verify\n\n### 2. A page with the prices\n**What:** x. **Why:** y\n'], 'register.copied', '### 2.'],
  ['proposal', 'an older form out of the two sections', ['### How this', '### 9. A thing to build\n\n### How this'], 'proposals.maybeOutside', '### 9.'],
  ['proposal', 'a section translated', ['## To verify', '## Da verificare'], 'register.noSection', null],
  ['proposal', 'a title with a short dash', ['### P2 — A page', '### P2 - A page'], 'proposals.heading', '### P2 -'],
  ['proposal', 'a number twice', ['### 5. An older', '### 2. An older'], 'register.twice', '### 2.'],
  ['proposal', 'the labels translated', ['**What:** a page.', '**Cosa:** a page.'], 'proposals.noLabel', '### P2 —'],
  ['proposal', 'a heading that cuts an entry', ['#### A heading inside it', '#### A heading inside it\n\n## Notes\n\n### P6 — Another\n**What:** x **Why:** y'], 'proposals.outside', '### P6 —'],
  ['proposal', 'a prompt in no text block', ['```text', '```'], 'proposals.noBlock', '### P2 —'],
  ['proposal', 'a prompt too long', ['Write the page.', 'Write the page. '.repeat(70)], 'proposals.tooLong', '### P2 —'],
  ['proposal', 'a prompt with no mark', ['\n(zordon-cc, chain prices-20261205)', ''], 'proposals.noMark', '### P2 —'],
  ['proposal', 'a chain that ends with no day', ['prices-20261205', 'prices-20261305'], 'proposals.noMark', '### P2 —'],
  ['proposal', 'the mark of a batch', ['chain prices-20261205', 'step onboarding/L1'], 'proposals.notChain', '### P2 —'],
];
for (const [kind, what, change, code, line, more = false] of CASES) {
  test(`out of form, a ${kind}: ${what}`, () => {
    const text = typeof change === 'function' ? change(TEXTS[kind]) : replaced(TEXTS[kind], ...change);
    const errors = asTold(checkRegister(kind, text).errors);
    errors.forEach(inEveryLanguage);
    // A row that cannot be tied to its entry leaves the entry without one: that is said too.
    const own = more ? errors.filter((e) => e.code === code) : errors;
    assert.deepEqual([...new Set(own.map((e) => e.code))], [code], JSON.stringify(errors));
    if (!more) assert.equal(own.length, 1, JSON.stringify(errors));
    if (line !== null) assert.equal(own[0].line, lineWith(text, line));
  });
}

test('the ways a version or a day is written after DONE, and those that are asked about', () => {
  const codes = (when) => asTold(checkRegister('bug', BUGS.replaceAll('**DONE** (1.2.0), LOW', () => `**DONE** ${when}, LOW`)).errors).map((e) => e.code);
  for (const when of ['(1.2.0)', '1.2.0', 'v1.2', '(v2)', '(12)', '(1.2.0-beta.1)', '(2026-12-01)', '2026-12-01', '(2026-12-01, no version)', '(version 1.2)']) assert.deepEqual(codes(when), [], when);
  for (const when of ['(x7)', '(build 12)', '(Tiger)']) assert.deepEqual(codes(when), ['bugs.maybeWhen'], when);
  for (const when of ['()', '12', 'soon', '(2026-02-30)', '(2026-12-01xyz)']) assert.deepEqual(codes(when), ['bugs.when'], when);
});

test('the proposals in their place are the ones the page reads', () => {
  const text = replaced(replaced(PROPOSALS, '### 5. An older form', '## P5 — An older form\n\n### P6 — Below it'), '### P7 — Does', '```\n### P8 — An example\n```\n\n### P7 — Does');
  const read = proposalsIn(markdownLines(text)).entries.map((e) => `P${e.number}`);
  assert.deepEqual([read, [...checkRegister('proposal', text).read.keys()]], [['P2', 'P7'], ['P2', 'P7']]);
});

// Two things wrong at once, one of them there before: every pair of the cases above. The one an edit brings is told, or something that
// explains it is; it is never only counted.
test('whatever is wrong in the file already, what an edit brings is told', () => {
  const made = (change, text) => { try { return typeof change === 'function' ? change(text) : replaced(text, ...change); } catch { return null; } };
  const wrong = [], names = (errors) => errors.map((e) => `${e.code} ${e.params.entry ?? e.params.section ?? ''}`);
  let pairs = 0;
  for (const [kind, first, one] of CASES) for (const [other, second, two] of CASES) {
    if (other !== kind || first === second) continue;
    const [clean, a, b] = [TEXTS[kind], made(one, TEXTS[kind]), made(two, TEXTS[kind])], both = made(two, a);
    if (!both || both === a || both === b || !made(one, b)) continue; // the two are on the same words
    pairs++;
    const check = (text) => checkRegister(kind, text), told = (from, to) => names(asTold(sinceEdit(check(from), check(to)).fresh));
    const brought = told(clean, b), already = names(check(a).errors), now = names(check(both).errors);
    // Not one that `first` had made too, nor one that cannot be there with it.
    const due = brought.filter((name) => now.includes(name) && !already.includes(name));
    const said = told(a, both);
    if (due.length && !due.every((name) => said.includes(name))) wrong.push(`with "${first}", brought "${second}": told ${said}, not ${due}`);
  }
  assert.ok(pairs > 1000, `${pairs} pairs`);
  assert.deepEqual(wrong, []);
});

// ---------- after an edit, as Claude Code asks ----------

const tempDirs = [];
after(() => { for (const folder of tempDirs) fs.rmSync(folder, { recursive: true, force: true }); });
function folderWith(files, { manifest = true } = {}) {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'registers-')));
  tempDirs.push(root);
  if (manifest) files = { ...files, '.claude/method.json': fs.readFileSync(path.join(HERE, 'fixtures', 'method.json'), 'utf8') };
  for (const [name, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(root, name)), { recursive: true });
    fs.writeFileSync(path.join(root, name), text);
  }
  return root;
}
const env = (more) => { const { ZORDON_CC_LANG, ...rest } = process.env; return { ...rest, ZORDON_HOME: path.join(os.tmpdir(), 'no-zordon-here'), ...more }; };
// An edit made on the disk, then told to the hook: what it answers, or null.
function edited(root, name, from, to, { language, tool_response = { filePath: name }, all } = {}) {
  const file = path.join(root, name), before = fs.readFileSync(file, 'utf8');
  assert.ok(before.includes(from), `${name} does not contain ${JSON.stringify(from)}`);
  fs.writeFileSync(file, before[all ? 'replaceAll' : 'replace'](from, () => to));
  return asked(root, { tool_name: 'Edit', tool_input: { file_path: file, old_string: from, new_string: to, ...(all && { replace_all: true }) }, tool_response }, language);
}
// What the hook answers is a text for Claude and never a block.
function asked(root, input, language) {
  const r = spawnSync(process.execPath, [HOOK], { input: JSON.stringify(input), cwd: root, encoding: 'utf8', env: env({ CLAUDE_PROJECT_DIR: root, ...(language && { ZORDON_CC_LANG: language }) }) });
  assert.deepEqual([r.status, r.stderr], [0, '']);
  return r.stdout === '' ? null : JSON.parse(r.stdout);
}
const contextOf = (answer) => { assert.deepEqual(Object.keys(answer), ['hookSpecificOutput']); return answer.hookSpecificOutput.additionalContext; };

// The answers, written before the code: what the page reads, which line is named and what Claude is told. Each is an edit as Claude makes
// it, with the text of before given, since what is judged here is the answer. [what, file, the text of before, the edit, what is told: a
// piece of the line and words of the sentence, in order, how many are only counted]
const TWO = (one, two) => `# Proposals\n\n## To build\n\n### P1 — One\n**What:** a\n${one}\n\n### P2 — Two\n**What:** b\n${two}\n\n## To verify\n`;
const given = (text) => ({ tool_response: { originalFile: text } });
const OK = TWO('**Why:** x', '**Why:** y'), NO_WHY = TWO('**Why:** x', ''), FENCED = (title) => `\n\`\`\`\n${title}\n\`\`\`\n`;
const B3_ROW = `${ROW3}\n`, NOTE = 'A word on how these are kept.', B5_ROW = '| B5 | It is slow | 2026-12-05 | **OPEN**, LOW |';
const ANSWERS = [
  // An entry that changes its number, its title or its place.
  ['an old lack in an entry that takes a new number and new words', PROPOSAL_FILE, NO_WHY, ['### P2 — Two\n**What:** b', '### P3 — Two\n**What:** c'], [['### P3', 'P3 lacks **Why:**']], 0],
  ['the why goes from one entry to another with the same number', PROPOSAL_FILE, TWO('', '**Why:** y').replace('P2 — Two', 'P1 — Two'), ['\n\n\n### P1 — Two\n**What:** b\n**Why:** y', '\n**Why:** y\n\n### P1 — Two\n**What:** b'], [['### P1 — Two', 'P1 lacks **Why:**']], 1],
  ['a built proposal goes away, and an example with its title stays', PROPOSAL_FILE, OK + FENCED('### P2 — Two'), ['### P2 — Two\n**What:** b\n**Why:** y\n\n## To verify', '## To verify'], [['### P2 — Two', 'if this is the title of P2']], 0],
  ['a title goes in a block of code, beside an example with the same words', PROPOSAL_FILE, OK + FENCED('### P2 — Two'), ['### P2 — Two\n**What:** b', '```\n### P2 — Two\n```\n**What:** b'], [['### P2 — Two\n```\n**What', 'if this is the title of P2'], ['### P2', 'if this is the title of P2']], 0],
  ['an older title changes its words and its # at once', PROPOSAL_FILE, OK.replace('### P2 — Two', '### 2. Two'), ['### 2. Two', '#### 2. Another'], [['#### 2.', 'if this is the title of P2']], 0],
  ['a step with the number of a proposal, which is in its place', PROPOSAL_FILE, PROPOSALS, ['#### A heading inside it', '#### 2. A second step'], [], 0],
  ['a built proposal goes away, and a step takes its number', PROPOSAL_FILE, PROPOSALS, ['### P7 — Does it print\n**What:** the print. **Why:** nobody tried.\n', '#### 7. Another step\n'], [['#### 7.', 'if this is the title of P7']], 0],
  ['a title loses its #', PROPOSAL_FILE, OK, ['### P2 — Two', 'P2 — Two'], [['P2 — Two', 'if this is the title of P2']], 0],
  ['an older title loses its #', PROPOSAL_FILE, OK.replace('### P2 — Two', '### 2. Two'), ['### 2. Two', '2. Two'], [['2. Two', 'if this is the title of P2']], 0],
  ['words about a proposal that goes away in the same edit', PROPOSAL_FILE, OK, ['### P2 — Two\n**What:** b\n**Why:** y\n', 'What P2 asked for is in P1 now.\n'], [], 0],
  // Where a section and a table end.
  ['the end of an entry the page does not see, below a title with too few #', PROPOSAL_FILE, OK.replace('### P1', '## P1'), ['**Why:** y', ''], [], 1],
  ['a title with too few # hides those below it', PROPOSAL_FILE, OK, ['### P1 — One', '## P1 — One'], [['## P1', 'neither it nor the proposals below it']], 0],
  ['the same with the older form, which can be something else', PROPOSAL_FILE, OK.replace('### P1 — One', '### 1. One'), ['### 1. One', '## 1. One'], [['### P2', 'P2 is under neither'], ['## 1.', 'if this is the title of P1']], 0],
  ['a row after words that stay', BUG_FILE, BUGS, [B3_ROW, `\n${NOTE}\n\n${B3_ROW}`], [[ROW3, 'it goes in the table under `## Open`, right below line 9. The other lines stay where they are.']], 0],
  ['a second table in a section', BUG_FILE, BUGS, ['\n## Closed', `\n${HEADER}\n${B5_ROW}\n\n## Closed`], [[B5_ROW, 'it goes in the table under `## Open`, right below line 10.']], 0],
  ['a closed bug below the table of the open ones', BUG_FILE, BUGS, [B3_ROW, `${B3_ROW}\n| B5 | It is slow | 2026-12-05 | **DONE** (1.4.0), LOW |\n`], [['| B5 |', 'it goes in the table under `## Closed`, right below line 19']], 0],
  ['the row of an open bug is copied among the closed ones', BUG_FILE, BUGS, ['| B4 | The font', `${ROW3}\n| B4 | The font`], [[`${ROW3}\n| B4`, 'B3 has a row here and one at line 10, in the other table. One stays, under `## Open` while the bug is open']], 0],
  ['an open bug loses its row, and the table of the closed ones its header', BUG_FILE, BUGS, [`${B3_ROW}\n## Closed\n\n${HEADER}\n`, '\n## Closed\n\n'], [[null, 'under `## Closed` there is no table'], ['## B3', 'B3 has its entry and no row']], 0],
  ['a section with its proposals loses its title', PROPOSAL_FILE, OK, ['## To build', '## Da costruire'], [[null, 'the section `## To build` is missing']], 0],
  ['a proposal out of its place, in a file with one section since before', PROPOSAL_FILE, OK.replace('\n## To verify\n', ''), ['## To build', '### P9 — Nine\n**What:** c\n**Why:** z\n\n## To build'], [['### P9', 'P9 is under neither']], 1],
  ['a second section with the same title', BUG_FILE, BUGS, ['\n## Closed', `\n## Open\n\n${HEADER}\n${B5_ROW}\n\n## Closed`], [['## Open\n\n| # | what | found | status |\n|---|---|---|---|\n| B5', '`## Open` is at line 5 too, and Zordon reads only that one. The rows of bugs under this one go there, right below line 10, without the two lines that open the table']], 0],
  ['a row goes where the table is broken', BUG_FILE, BUGS.replace(`## Closed\n\n${HEADER}\n`, '## Closed\n\n'), [`${B3_ROW}\n## Closed\n\n`, `\n## Closed\n\n${B3_ROW}`], [[ROW3, 'the row of B3 is here, and Zordon does not see it']], 1],
  ['the same, and its entry goes away', BUG_FILE, BUGS.replace(`## Closed\n\n${HEADER}\n`, '## Closed\n\n'), [new RegExp(`${ROW3.replace(/[|*~]/g, '\\$&')}\n\n## Closed\n\n[^]*?(?=## B4)`).exec(BUGS.replace(`## Closed\n\n${HEADER}\n`, '## Closed\n\n'))[0], `\n## Closed\n\n${B3_ROW}| B1 | The page is white | 2026-12-01 | **DONE** (1.2.0), LOW |\n| B4 | The font is thin | 2026-12-04 | **NOT A BUG** |\n\n${entry(1, 'The page is white', '**DONE** (1.2.0), LOW')}\n${entry(2, 'The menu | closes', '**TO INVESTIGATE**')}\n`], [[ROW3, 'the row of B3 is here, and Zordon does not see it']], 1],
  ['a row goes away where the other table is broken, and its entry stays', BUG_FILE, BUGS.replace(`## Closed\n\n${HEADER}\n`, '## Closed\n\n'), [B3_ROW, ''], [['## B3', 'B3 has its entry and no row']], 1],
  ['a new row under a table broken since before', BUG_FILE, BUGS.replace(`## Closed\n\n${HEADER}\n`, '## Closed\n\n'), ['## Closed\n\n', '## Closed\n\n| B5 | It is slow | 2026-12-05 | **DONE** (1.4.0), LOW |\n'], [['| B5 |', 'the row of B5 is here, and Zordon does not see it']], 1],
  ['a closed bug below the open ones, and the table of the closed ones is broken since before', BUG_FILE, BUGS.replace(`## Closed\n\n${HEADER}\n`, '## Closed\n\n'), [B3_ROW, `${B3_ROW}\n| B5 | It is slow | 2026-12-05 | **DONE** (1.4.0), LOW |\n`], [['| B5 |', 'the row of B5 is here, and Zordon does not see it']], 1],
  ['a new entry after a block of code that never closes since before', PROPOSAL_FILE, `${OK}\n\`\`\`text\nAn example.\n`, ['An example.\n', 'An example.\n\n### P9 — Nine\n**What:** c\n**Why:** z\n'], [['### P9', 'if this is the title of P9']], 1],
  ['the table is put right, and a bug had lost its row', BUG_FILE, BUGS.replace(`## Closed\n\n${HEADER}\n`, '## Closed\n\n').replace('| B4 | The font is thin | 2026-12-04 | **NOT A BUG** |\n', ''), ['## Closed\n\n', `## Closed\n\n${HEADER}\n`], [['## B4', 'B4 has its entry and no row']], 0],
  ['a section loses its title', BUG_FILE, BUGS, ['## Closed', '## Chiusi'], [[null, 'the section `## Closed` is missing']], 0],
  ['a table becomes a list', BUG_FILE, BUGS, [`${HEADER}\n| B2 | The menu \\| closes | 2026-12-02 | **TO INVESTIGATE** |\n${B3_ROW}`, '- the menu closes\n- the price is wrong\n'], [[null, 'under `## Open` there is no table that begins with']], 0],
  // Two things in one edit.
  ['an entry is brought under a section, and loses its why', PROPOSAL_FILE, OK.replace('## To build', '## Notes') + '\n## To build\n', ['## Notes\n\n### P1 — One\n**What:** a\n**Why:** x', '## To build\n\n### P1 — One\n**What:** a'], [['### P1', 'P1 lacks **Why:**']], 0],
  ['a row goes back in the table with a wrong status', BUG_FILE, BUGS.replace(B3_ROW, `\n${B3_ROW}`), [`\n${ROW3}`, ROW3.replace('**IN PROGRESS**, HIGH presumed', '**OK**')], [[ROW3.slice(0, 30), '"~~**TO INVESTIGATE**~~ **OK**" is not a status of B3'], [TITLE3, '"**IN PROGRESS**, HIGH presumed" here and "**OK**" in its row']], 0],
  ['one label put, where two were missing', PROPOSAL_FILE, TWO('**Why:** x', '').replace('**What:** b', 'Words.'), ['Words.', '**What:** words.'], [['### P2', 'P2 lacks **Why:**']], 0],
  ['a heading becomes a proposal', PROPOSAL_FILE, OK.replace('### P2 — Two\n**What:** b\n**Why:** y', '### Two\nWords.'), ['### Two', '### P2 — Two'], [['### P2', 'P2 lacks **What:**, **Why:**']], 0],
  // What was there before, and what another edit touches.
  ['a letter elsewhere, with a problem in the file', PROPOSAL_FILE, NO_WHY, ['# Proposals', '# The proposals'], [], 1],
  ['the end of an entry goes away', PROPOSAL_FILE, OK, ['\n**Why:** y', ''], [['### P2', 'P2 lacks **Why:**']], 0],
  ['a block of code never closes', PROPOSAL_FILE, OK, ['**Why:** x', '**Why:** x\n\n```text\nAn example.'], [['```text', 'a block of code opens here and never closes']], 0],
  ['an edit in order', PROPOSAL_FILE, OK, ['**Why:** y', '**Why:** z'], [], 0],
  ['a proposal is copied to its new place with a title that is none, before it is taken from the old', PROPOSAL_FILE, OK, ['## To verify\n', '## To verify\n\n**### P2 — Two**\n**What:** b\n**Why:** y\n'], [], 0],
  ['an entry names another by its title', PROPOSAL_FILE, OK, ['**Why:** x', '**Why:** x\n\nIt comes after P2 — Two'], [], 0],
  ['a letter elsewhere, with the title and the row of a bug quoted in the file', BUG_FILE, `${BUGS}\n${ROW3}\n${FENCED(TITLE3)}`, ['# Bugs', '# The bugs'], [], 0],
  ['a bug is copied inside another, one # below', BUG_FILE, BUGS, [entry(4, 'The font is thin', '**NOT A BUG**'), `${entry(4, 'The font is thin', '**NOT A BUG**')}\n#${TITLE3}\n`], [], 0],
  ['a proposal is copied above the sections, one # above', PROPOSAL_FILE, OK, ['# Proposals\n', '# Proposals\n\n## P2 — Two\n'], [], 0],
  ['a title loses its # and gets asterisks', PROPOSAL_FILE, OK.replace('### P2 — Two', '### 2. Two'), ['### 2. Two', '**2. Two**'], [['**2. Two', 'if this is the title of P2']], 0],
  ['the same, with the words of its title', PROPOSAL_FILE, OK, ['## To verify\n', '## To verify\n\n#### P2 — Two\n**What:** b\n**Why:** y\n'], [], 0],
  // Copies: an example, or a quoted row, that was out of its place before too.
  ['a row goes away, and a copy of it is in an entry', BUG_FILE, `${BUGS}\n${ROW3}\n`, [`${B3_ROW}\n## Closed`, '\n## Closed'], [[ROW3, 'if this is the row of B3']], 0],
  ['a section goes away with its proposal, and a copy of it is above', PROPOSAL_FILE, `### P2 — Two\n\n${OK}`.replace('### P2 — Two\n**What:** b', '## To verify\n\n### P2 — Two\n**What:** b').replace(/\n\n## To verify\n$/, '\n'), ['## To verify\n\n### P2 — Two\n**What:** b\n**Why:** y\n', ''], [[null, 'the section `## To verify` is missing']], 0],
  ['two rows with the same words, both out of the table', BUG_FILE, `${BUGS}\n${B5_ROW}\n`, ['\n## Closed', `\n${NOTE}\n\n${B5_ROW}\n\n## Closed`], [[`${B5_ROW}\n\n## Closed`, 'it goes in the table under `## Open`, right below line 10.']], 0],
  ['a space at the end of a line, in an entry with an old lack', PROPOSAL_FILE, NO_WHY, ['**What:** b', '**What:** b  '], [], 1],
  ['an empty line more, in an entry with an old lack', PROPOSAL_FILE, NO_WHY, ['**What:** b', '\n**What:** b'], [], 1],
  ['a line goes away from an entry with an old lack', PROPOSAL_FILE, TWO('**Why:** x', 'A note.'), ['A note.', ''], [['### P2', 'P2 lacks **Why:**']], 0],
  ['a line goes from an entry to one with an old lack', PROPOSAL_FILE, TWO('**Why:** x\nA note.', ''), ['\nA note.\n\n### P2 — Two\n**What:** b', '\n\n### P2 — Two\n**What:** b\nA note.'], [['### P2', 'P2 lacks **Why:**']], 0],
  ['a built proposal goes away, and a line says where', PROPOSAL_FILE, OK, ['### P2 — Two\n**What:** b\n**Why:** y\n', 'P2 — built, in 1.2.0.\n'], [], 0],
  ['a built proposal goes away, and an entry that names it by its title stays', PROPOSAL_FILE, OK.replace('**Why:** x', '**Why:** x\n\nIt comes after P2 — Two'), ['### P2 — Two\n**What:** b\n**Why:** y\n', ''], [], 0],
  ['a built proposal goes away, and a step with its number stays', PROPOSAL_FILE, OK.replace('**Why:** x', '**Why:** x\n\n#### 2. Another step'), ['### P2 — Two\n**What:** b\n**Why:** y\n', ''], [], 0],
  ['an entry goes away, and a title gone wrong with its number stays', PROPOSAL_FILE, OK.replace('## To verify\n', '## To verify\n\n### P2 —\n'), ['### P2 — Two\n**What:** b\n**Why:** y\n', ''], [['### P2 —', '"P2 —" is not the title of a proposal']], 0],
  ['a letter elsewhere, with a row out of the tables', BUG_FILE, `${BUGS}\n${B5_ROW}\n`, ['# Bugs', '# The bugs'], [], 0],
  ['a row out of the tables goes away', BUG_FILE, `${BUGS}\n${B5_ROW}\n`, [`\n${B5_ROW}\n`, ''], [[null, 'Zordon no longer finds B5 here']], 0],
  ['a letter elsewhere, with a question open in the file', PROPOSAL_FILE, OK.replace('## To build', '### 9. Something\n\n## To build'), ['# Proposals', '# The proposals'], [], 0],
  ['two titles with too few # hide the third', PROPOSAL_FILE, OK.replace('## To verify', '### P3 — Three\n**What:** c\n**Why:** z\n\n## To verify'), ['### P1 — One\n**What:** a\n**Why:** x\n\n### P2', '## P1 — One\n**What:** a\n**Why:** x\n\n## P2'], [['## P1', 'neither it nor the proposals below it'], ['## P2', 'neither it nor the proposals below it']], 0],
  ['a block of code that never closes takes a section along', BUG_FILE, BUGS.split('```')[0], ['\n## Closed', '\n```text\nAn example.\n\n## Closed'], [['```text', 'a block of code opens here and never closes']], 0],
  // What a bigger problem covered, once that is put right.
  ['the title that hid the others becomes a section of notes', PROPOSAL_FILE, OK.replace('### P1 — One', '## P1 — One'), ['## P1 — One', '## Notes'], [['### P2', 'P2 is under neither']], 0],
  ['the block of code that hid a wrong title is closed', PROPOSAL_FILE, `${OK}\n## Notes\n\n\`\`\`text\nAn example.\n\n### P9 — Nine\n`, ['An example.\n', 'An example.\n```\n'], [['### P9', 'P9 is under neither']], 0],
  ['a block of code that never closes takes the why along', PROPOSAL_FILE, OK, ['**What:** b\n', '**What:** b\n\n```text\nAn example.\n'], [['```text', 'a block of code opens here and never closes']], 0],
  ['it is closed, and the why had gone too', PROPOSAL_FILE, OK.replace('**What:** b\n**Why:** y', '**What:** b\n\n```text\nAn example.'), ['An example.', 'An example.\n```'], [['### P2', 'P2 lacks **Why:**']], 0],
];
test('a bug with neither a row nor an entry Zordon reads is told as gone, and one with an old problem is not', () => {
  const start = replaced(BUGS, '## B3 — The', '### B3 — The'), row = '| B4 | The font is thin | 2026-12-04 | **NOT A BUG** |';
  const told = (before, from, to) => contextOf(edited(folderWith({ [BUG_FILE]: before }), BUG_FILE, from, to, given(before)));
  assert.match(told(start, ROW3, ROW3.slice(1)), /: Zordon no longer finds B3 here\./);
  assert.doesNotMatch(told(start, row, row.replace('2026-12-04', 'a day')), /no longer finds/);
});
// A move in two steps, the copy first: nothing is said of it while the entry is in its place, and when that goes the copy is told, whatever its
// words. [what, file, the text of before, the first edit, the second, a piece of the line told and words of the sentence]
const B3_ENTRY = entry(3, 'The price is wrong', '**IN PROGRESS**, HIGH presumed'), CLOSED_BROKEN = BUGS.replace(`## Closed\n\n${HEADER}\n`, '## Closed\n\n'), P2_ENTRY = '### P2 — Two\n**What:** b\n**Why:** y\n';
for (const [what, name, before, first, second, piece, words] of [
  ['with another title, under a section of notes', PROPOSAL_FILE, `${OK}\n## Notes\n`, ['## Notes\n', `## Notes\n\n${P2_ENTRY.replace('Two', 'Two, again')}`], [`${P2_ENTRY}\n## To verify`, '## To verify'], '### P2', 'P2 is under neither'],
  ['with a title that is none', PROPOSAL_FILE, OK, ['## To verify\n', `## To verify\n\n**### P2 — Two**\n**What:** b\n`], [`${P2_ENTRY}\n## To verify`, '## To verify'], '**### P2', 'if this is the title of P2'],
  ['with one # more', PROPOSAL_FILE, OK, ['## To verify\n', `## To verify\n\n#${P2_ENTRY}`], [`${P2_ENTRY}\n## To verify`, '## To verify'], '#### P2', 'if this is the title of P2'],
  ['in the older form, with one # more', PROPOSAL_FILE, OK.replace('P2 — Two', '2. Two'), ['## To verify\n', '## To verify\n\n#### 2. Two\n**What:** b\n'], [`${P2_ENTRY.replace('P2 — Two', '2. Two')}\n## To verify`, '## To verify'], '#### 2.', 'if this is the title of P2'],
  ['an entry of a bug, with one # more', BUG_FILE, BUGS, ['\n```\n## B7', `\n#${B3_ENTRY}\n\`\`\`\n## B7`], [`\n${B3_ENTRY}`, '\n'], `#${TITLE3}`, 'B3 has 3 # in its title'],
  ['a row, where the table is broken', BUG_FILE, CLOSED_BROKEN, ['## Closed\n\n', `## Closed\n\n${B3_ROW}`], [`${B3_ROW}\n## Closed`, '\n## Closed'], ROW3, 'the row of B3 is here, and Zordon does not see it'],
]) {
  test(`a move in two steps, ${what}`, () => {
    const root = folderWith({ [name]: before }), file = path.join(root, name), one = edited(root, name, ...first, given(before)), middle = fs.readFileSync(file, 'utf8');
    assert.ok(one === null || /^Before this edit [^\n]+$/.test(contextOf(one)), one && contextOf(one));
    const lines = contextOf(edited(root, name, ...second, given(middle))).split('\n'), at = lineWith(fs.readFileSync(file, 'utf8'), piece);
    assert.ok(lines.some((l) => l.startsWith(`${name}, line ${at}: `) && l.includes(words)), lines.join('\n'));
  });
}
for (const [what, name, before, [from, to], told, counted] of ANSWERS) {
  test(`what Claude is told: ${what}`, () => {
    const root = folderWith({ [name]: before }), answer = edited(root, name, from, to, given(before)), text = fs.readFileSync(path.join(root, name), 'utf8');
    const lines = answer === null ? [] : contextOf(answer).split('\n'), last = counted ? lines.pop() : undefined;
    if (counted) assert.match(last, new RegExp(`^Before this edit ${name} already had ${counted} problem`));
    if (!told.length) { assert.deepEqual(lines, []); return; }
    assert.match(lines.shift(), /^The edit is saved\. This is what the method's check finds in [^\n]+ Put right what comes from this edit\./);
    assert.equal(lines.length, told.length, lines.join('\n'));
    told.forEach(([piece, words], i) => {
      const at = piece && text.slice(0, text.lastIndexOf(piece)).split('\n').length;
      assert.ok(lines[i].startsWith(piece ? `${name}, line ${at}: ` : `${name}: `), `${lines[i]}, not at ${at}`);
      assert.ok(lines[i].includes(words), lines[i]);
    });
  });
}

test('a wrong row comes back to Claude with its line and what to change, in both languages, and with no block', () => {
  for (const [language, first, second] of [
    ['en', `The edit is saved. This is what the method's check finds in ${BUG_FILE}. Put right what comes from this edit. What was there before stays as it is: tell the person, and make nothing up to fill it.`,
      `${BUG_FILE}, line 11: "**DA INDAGARE**" is not a status of B5: in this table they are **TO INVESTIGATE**, **OPEN**, **IN PROGRESS**, and after it goes the severity, as in \`**OPEN**, LOW\`.`],
    ['it', `La modifica è salvata. Ecco che cosa trova il controllo del metodo in ${BUG_FILE}. Correggi quello che viene da questa modifica. Quello che c'era già resta com'è: dillo alla persona, e non inventare niente per riempirlo.`,
      `${BUG_FILE}, riga 11: "**DA INDAGARE**" non è uno stato di B5: in questa tabella sono **TO INVESTIGATE**, **OPEN**, **IN PROGRESS**, e dopo va la gravità, come in \`**OPEN**, LOW\`.`],
  ]) {
    const answer = edited(folderWith({ [BUG_FILE]: BUGS }), BUG_FILE, '\n## Closed', '| B5 | It is slow | 2026-12-05 | **DA INDAGARE** |\n\n## Closed', { language });
    assert.deepEqual(contextOf(answer).split('\n').slice(0, 2), [first, second]);
  }
});

test('an entry in order gets no answer, and one written in two steps says in the middle what is left to write', () => {
  const root = folderWith({ [BUG_FILE]: BUGS, [PROPOSAL_FILE]: PROPOSALS });
  assert.equal(edited(root, PROPOSAL_FILE, '## To verify', '### P8 — A new one\n**What:** x\n\n**Why:** y\n\n## To verify'), null);
  assert.match(contextOf(edited(root, BUG_FILE, '\n```\n## B7', `\n${entry(5, 'It is slow', '**TO INVESTIGATE**, LOW presumed')}\n\`\`\`\n## B7`)), /\n[^\n]+: B5 has its entry and no row: the row goes in the table under `## Open`[^\n]+$/);
  assert.equal(edited(root, BUG_FILE, '\n## Closed', '| B5 | It is slow | 2026-12-05 | **TO INVESTIGATE**, LOW presumed |\n\n## Closed'), null);
});

test('when the text of before cannot be known, all that is wrong is told and nothing is said to be there since before', () => {
  const root = folderWith({ [BUG_FILE]: replaced(BUGS, '2026-12-03 | ~~', 'yesterday | ~~') }), file = path.join(root, BUG_FILE);
  const answer = contextOf(edited(root, BUG_FILE, 'Something.', ''));
  assert.match(answer, /"yesterday" is not the day B3 was found/);
  assert.doesNotMatch(answer, /Before this edit/);
  // A whole file written again: Claude Code may give the old text or not.
  const content = fs.readFileSync(file, 'utf8').replace('**What I saw.** \n', '**What I saw.** Something.\n'), write = (tool_response) => { fs.writeFileSync(file, content); return contextOf(asked(root, { tool_name: 'Write', tool_input: { file_path: file, content }, tool_response })); };
  assert.match(write({ type: 'update', originalFile: null }), /"yesterday"/);
  assert.match(write({ type: 'update', originalFile: content }), /^Before this edit [^\n]+ already had 1 problem of form[^\n]+$/);
  assert.match(write({ type: 'create' }), /"yesterday"/);
  // A piece that is in the file twice: nobody knows which one the edit put there.
  for (const [one, two, from, to] of [['X', '**Why:** Y', '**Why:** Y', 'X'], ['**Why:** X', '**Why:** Y', '**Why:** Y', 'X'], ['ababa', '**Why:** Y', '**Why:** Y', 'aba']]) {
    assert.match(contextOf(edited(folderWith({ [PROPOSAL_FILE]: TWO(one, two) }), PROPOSAL_FILE, from, to)), /P2 lacks \*\*Why:\*\*/);
  }
});

test('an edit in every place, and one in a file with Windows line endings', () => {
  const root = folderWith({ [BUG_FILE]: BUGS });
  assert.equal(edited(root, BUG_FILE, 'Something.', 'A blank page.', { all: true }), null);
  assert.match(contextOf(edited(root, BUG_FILE, 'HIGH', 'ALTA', { all: true })), /after the status of B3 goes its severity/);
  const windows = folderWith({ [BUG_FILE]: replaced(BUGS, '| B3 | The price is wrong | 2026-12-03', '| B3 | The price is wrong | yesterday').replaceAll('\n', '\r\n') }), file = path.join(windows, BUG_FILE), text = fs.readFileSync(file, 'utf8');
  fs.writeFileSync(file, replaced(text, '| B4 | The font is thin | 2026-12-04 |', '| B4 | The font is thin | today |'));
  const answer = contextOf(asked(windows, { tool_name: 'Edit', tool_input: { file_path: file, old_string: '(1.2.0), LOW |\n| B4 | The font is thin | 2026-12-04 |', new_string: '(1.2.0), LOW |\n| B4 | The font is thin | today |' }, tool_response: {} }));
  assert.match(answer, /^[^\n]+\n[^\n]+"today" is not the day B4 was found[^\n]+\nBefore this edit [^\n]+ already had 1 problem[^\n]+$/);
});

test('a bug taken away from the file is told, and a proposal built is not', () => {
  const root = folderWith({ [BUG_FILE]: BUGS, [PROPOSAL_FILE]: PROPOSALS });
  const file = path.join(root, BUG_FILE), text = replaced(BUGS, '| B4 | The font is thin | 2026-12-04 | **NOT A BUG** |\n', '').replace(entry(4, 'The font is thin', '**NOT A BUG**'), '');
  fs.writeFileSync(file, text);
  const answer = asked(root, { tool_name: 'Write', tool_input: { file_path: file, content: text }, tool_response: { type: 'update', originalFile: BUGS } });
  assert.match(contextOf(answer), /: Zordon no longer finds B4 here\. If that was not meant, put it back\. A bug is not deleted/);
  assert.equal(edited(root, PROPOSAL_FILE, '### P7 — Does it print\n**What:** the print. **Why:** nobody tried.\n', ''), null);
});

test('without a manifest the two files are known by their form: another file with the same name is not looked at', () => {
  const root = folderWith({ [BUG_FILE]: BUGS, [PROPOSAL_FILE]: '# Proposals\n\n- an idea\n', 'other.md': BUGS }, { manifest: false });
  assert.match(contextOf(edited(root, BUG_FILE, '2026-12-03 | ~~', 'yesterday | ~~')), /"yesterday"/);
  assert.equal(edited(root, PROPOSAL_FILE, '- an idea', '- two ideas'), null);
  assert.equal(edited(root, 'other.md', '2026-12-03 | ~~', 'yesterday | ~~'), null);
  // One that loses the form with this very edit was a register until now, and the page no longer reads it.
  assert.match(contextOf(edited(folderWith({ [BUG_FILE]: BUGS }, { manifest: false }), BUG_FILE, '## Open', '## Aperti')), /^[^\n]+\n[^\n]+: the section `## Open` is missing/);
  // A manifest that cannot be used stops the plans, not these two, which do not need it.
  const broken = folderWith({ [BUG_FILE]: BUGS });
  fs.writeFileSync(path.join(broken, '.claude', 'method.json'), '{');
  assert.match(contextOf(edited(broken, BUG_FILE, '2026-12-03 | ~~', 'yesterday | ~~')), /"yesterday"/);
});

test('one section alone makes a register only with a proposal written whole, in either form', () => {
  const list = '# Ideas\n\n## To build\n\n- a map\n', write = (added) => edited(folderWith({ [PROPOSAL_FILE]: list }, { manifest: false }), PROPOSAL_FILE, '- a map\n', `- a map\n\n${added}\n`);
  assert.equal(write('### P1 — The client\n**What:** a'), null);
  for (const title of ['### P1 — The client', '### 1. The client']) assert.match(contextOf(write(`${title}\n**What:** a\n\n**Why:** b`)), /: the section `## To verify` is missing/, title);
});

test('a register reached through a link that leads out of its folder is not looked at', () => {
  const outside = folderWith({ [BUG_FILE]: BUGS }), root = folderWith({});
  fs.symlinkSync(path.join(outside, BUG_FILE), path.join(root, BUG_FILE));
  assert.equal(edited(root, BUG_FILE, '2026-12-03 | ~~', 'yesterday | ~~'), null);
});

test('many problems are told ten at a time, and a file too big says so', () => {
  const root = folderWith({ [BUG_FILE]: BUGS }), rows = Array.from({ length: 14 }, (_, i) => `| B${i + 10} | One | someday | **OPEN**, LOW |`).join('\n');
  const answer = contextOf(edited(root, BUG_FILE, '\n## Closed', `${rows}\n\n## Closed`)), lines = answer.split('\n');
  assert.equal(lines.length, 12);
  assert.equal(lines.at(-1), `and 18 more: \`method-check ${BUG_FILE}\` lists them all.`); // 14 days and 14 entries to write
  assert.ok(answer.length < 10_000);
  assert.match(contextOf(edited(root, BUG_FILE, '# Bugs', `# Bugs\n${' '.repeat(REGISTER_MAX)}`)), /: is over 2 MB: neither Zordon nor this check reads it/);
});

test('an entry lost is told before what method-check can list, and the bugs gone are all named, or counted', () => {
  const numbers = (n, from = 1) => Array.from({ length: n }, (_, i) => i + from), titles = numbers(11, 3).map((n) => `### P${n} — A title alone\n`).join('');
  const lines = contextOf(edited(folderWith({ [PROPOSAL_FILE]: OK }), PROPOSAL_FILE, '### P2 — Two', `${titles}P2 — Two`, given(OK))).split('\n');
  assert.match(lines[1], /if this is the title of P2/);
  assert.match(lines.at(-1), /^and 1 more/); // P3 to P12 lack both labels, and P13 has the words of P2
  const status = '**OPEN**, LOW', text = (list) => `# Bugs\n\n## Open\n\n${HEADER}\n${list.map((n) => `| B${n} | One | 2026-12-01 | ${status} |\n`).join('')}\n## Closed\n\n${HEADER}\n\n${list.map((n) => entry(n, 'One', status, '2026-12-01')).join('\n')}`;
  for (const [count, last] of [[11, 'B10, B11 here'], [120, 'B99, B100 (+20) here']]) {
    const root = folderWith({ [BUG_FILE]: text([]) }), file = path.join(root, BUG_FILE);
    const said = contextOf(asked(root, { tool_name: 'Write', tool_input: { file_path: file, content: text([]) }, tool_response: { type: 'update', originalFile: text(numbers(count)) } }));
    assert.ok(said.includes(`Zordon no longer finds B1, B2, B3`) && said.includes(last), said);
  }
});

test('three long registers are checked, before and after, well within the time of the hook', () => {
  const numbers = Array.from({ length: 1000 }, (_, i) => i + 10), title = (n) => `Number ${n} is wrong`, status = '**OPEN**, LOW presumed';
  const long = replaced(BUGS, '\n## Closed', `${numbers.map((n) => `| B${n} | ${title(n)} | 2026-12-05 | ${status} |`).join('\n')}\n\n## Closed`)
    + numbers.map((n) => `\n${entry(n, title(n), status)}${'What was measured.\n'.repeat(60)}`).join('');
  // As many titles out of their place as in it, all of them before.
  const many = Array.from({ length: 20_000 }, (_, i) => i + 1), hidden = `# P\n\n## To build\n\n${many.map((n) => `#### P${n + 20_000} — A\n`).join('')}\n${many.map((n) => `### P${n} — A\n**What:** a\n\n**Why:** b\n\n`).join('')}## To verify\n`;
  assert.ok(long.length > 1024 * 1024 && hidden.length > 1024 * 1024);
  const same = `# Bugs\n\n## Open\n\n${HEADER}\n${'|B1|\n'.repeat(80_000)}\n## Closed\n\n${HEADER}\n`; // the same problem, as many times
  for (const [name, text, from, to] of [[BUG_FILE, long, '2026-12-03 | ~~', 'yesterday | ~~'], [PROPOSAL_FILE, hidden, '### P1 — A\n**What:** a', '### P1 — B\n**What :** a'], [BUG_FILE, same, '# Bugs', '# The bugs']]) {
    const root = folderWith({ [name]: text }), start = performance.now();
    assert.match(contextOf(edited(root, name, from, to)), /"yesterday"|P1 lacks \*\*What:\*\*|already had 160000 problems/);
    assert.ok(performance.now() - start < 2500, `${name}: ${Math.round(performance.now() - start)} ms, of the 5 seconds the hook has`);
  }
});

test('a list in a form of its own is left alone, with a manifest beside it too; one that may be a register gone wrong is asked about', () => {
  const ideas = '# Ideas\n\n## To build\n\n- a map\n', known = '# Known problems\n\n## Open\n\n- the menu\n\n## Closed\n\n- the price\n';
  for (const manifest of [false, true]) {
    const root = folderWith({ [PROPOSAL_FILE]: ideas, [BUG_FILE]: known }, { manifest });
    assert.equal(edited(root, PROPOSAL_FILE, '- a map\n', '- a map\n\n### Dark mode\n'), null);
    assert.equal(edited(root, BUG_FILE, '- the menu', '- the menu\n- the font'), null);
    const write = (tool_response) => asked(root, { tool_name: 'Write', tool_input: { file_path: path.join(root, BUG_FILE), content: known }, tool_response });
    for (const response of [{ type: 'create' }, { type: 'update', originalFile: null }]) {
      if (manifest) assert.match(contextOf(write(response)), /^BUGS\.md is not in the form Zordon reads[^\n]+leave it as it is\.$/); else assert.equal(write(response), null);
    }
    // A register that loses one of its sections was one until now.
    assert.match(contextOf(edited(folderWith({ [PROPOSAL_FILE]: PROPOSALS }, { manifest }), PROPOSAL_FILE, '## To build', '## Da costruire')), /: the section `## To build` is missing/);
  }
});

test('the registers are those in the folder of the project: further down they are left alone under a manifest', () => {
  const wrong = ['### P2 — Two', '### Two'], name = `old/${PROPOSAL_FILE}`, said = /"Two" is not the title of a proposal/;
  assert.equal(edited(folderWith({ [name]: OK }), name, ...wrong), null);
  const repository = folderWith({ [name]: OK, [PROPOSAL_FILE]: OK, '.git/HEAD': '' }, { manifest: false });
  assert.match(contextOf(edited(repository, name, ...wrong)), said);
  assert.match(contextOf(edited(repository, PROPOSAL_FILE, ...wrong)), said);
  assert.match(contextOf(edited(folderWith({ [name]: OK, 'old/.git': 'gitdir: elsewhere' }), name, ...wrong)), said); // a repository of its own, inside
  assert.deepEqual(check(folderWith({ [name]: OK.replace(...wrong) }), [name]), { status: 0, stdout: '', stderr: '' });
});

test('several things wrong at once: each is told once, the questions last', () => {
  const start = replaced(BUGS, '**Found on** 2026-12-02', '**Found on** a day'), root = folderWith({ [BUG_FILE]: start });
  const added = `| B5 | It is slow | tomorrow | **LENTO** |\n${B5_ROW}\n\n## Closed\n\n${HEADER}\n| B3 | The price is wrong | 2026-12-03 | **DONE** (x7), HIGH |\n`;
  const lines = contextOf(edited(root, BUG_FILE, `\n## Closed\n\n${HEADER}\n`, added, given(start))).split('\n').slice(1);
  assert.deepEqual(lines.map((l) => /"tomorrow"|LENTO|B5 is at line|B3 has a row here and one at line|B5 has its row and no entry|If "\*\*DONE\*\* \(x7\), HIGH"|already had 1/.exec(l)?.[0]),
    ['"tomorrow"', 'LENTO', 'B5 has its row and no entry', 'B5 is at line', 'B3 has a row here and one at line', 'If "**DONE** (x7), HIGH"', 'already had 1'], lines.join('\n'));
});

// ---------- where a project keeps them ----------

const WRONG = ['### P2 — Two', '### Two'], SAID = /"Two" is not the title of a proposal/;
// A project whose manifest, or whose entry in the settings of the page, names the files.
const saying = (said, files) => {
  const root = folderWith(files), file = path.join(root, '.claude', 'method.json');
  fs.writeFileSync(file, JSON.stringify({ ...JSON.parse(fs.readFileSync(file, 'utf8')), ...said }));
  return root;
};
const homeWith = (...projects) => folderWith({ 'config.json': JSON.stringify({ projects }) }, { manifest: false });
const at = (...files) => files.map((file) => ({ file }));
const editedAt = (ZORDON_HOME, root, name) => {
  const file = path.join(root, name), before = fs.readFileSync(file, 'utf8'), [from, to] = WRONG;
  fs.writeFileSync(file, before.replace(from, () => to));
  const r = spawnSync(process.execPath, [HOOK], { input: JSON.stringify({ tool_name: 'Edit', tool_input: { file_path: file, old_string: from, new_string: to } }), cwd: root, encoding: 'utf8', env: env({ ZORDON_HOME, CLAUDE_PROJECT_DIR: root }) });
  fs.writeFileSync(file, before);
  assert.deepEqual([r.status, r.stderr], [0, '']);
  return r.stdout === '' ? null : contextOf(JSON.parse(r.stdout));
};

test('the files a manifest names for the bugs and the proposals are the ones checked, by their path; the usual names are then somebody else\'s, and a kind it does not name keeps its own', () => {
  const root = saying({ proposals: [{ file: 'apps/web/ideas.md', area: 'web' }, { file: './memo/proposals.md' }] },
    { 'apps/web/ideas.md': OK, 'memo/proposals.md': OK, [PROPOSAL_FILE]: OK, 'memo/ideas.md': OK, [BUG_FILE]: BUGS });
  const lines = (name) => { const said = edited(root, name, ...WRONG); fs.writeFileSync(path.join(root, name), OK); return said && contextOf(said); };
  for (const name of ['apps/web/ideas.md', 'memo/proposals.md']) assert.match(lines(name), new RegExp(`${name}, line \\d+: "Two"`), name);
  for (const name of [PROPOSAL_FILE, 'memo/ideas.md']) assert.equal(lines(name), null, name);
  assert.match(contextOf(edited(root, BUG_FILE, '| B4 | The font', '| B04 | The font')), /^BUGS\.md/m);
  assert.deepEqual(check(root, ['--places']), { status: 0, stdout: `bugs: ${BUG_FILE}\nproposals: apps/web/ideas.md (web), memo/proposals.md\n`, stderr: '' });
  assert.equal(check(path.join(root, 'apps', 'web'), ['--places']).stdout, check(root, ['--places']).stdout, 'from a folder inside');
  // The same numbers in two files of a kind: each says where the other is, for the command and after an edit that writes one.
  const twins = check(root, ['apps/web/ideas.md', 'memo/proposals.md']);
  assert.deepEqual([twins.status, twins.stdout, [...twins.stderr.matchAll(/^(\S+), line \d+: (P\d) is in (\S+) too/gm)].map((m) => m.slice(1))],
    [1, '', [['apps/web/ideas.md', 'P1', 'memo/proposals.md'], ['apps/web/ideas.md', 'P2', 'memo/proposals.md'], ['memo/proposals.md', 'P1', 'apps/web/ideas.md'], ['memo/proposals.md', 'P2', 'apps/web/ideas.md']]]);
  fs.writeFileSync(path.join(root, 'memo', 'proposals.md'), OK.replace('P1 — One', 'P7 — One').replace('P2 — Two', 'P8 — Two'));
  assert.equal(check(root, ['apps/web/ideas.md', 'memo/ideas.md']).stdout, 'apps/web/ideas.md: in order.\n');
  assert.match(contextOf(edited(root, 'memo/proposals.md', 'P8 — Two', 'P2 — Two')), /^memo\/proposals\.md, line \d+: P2 is in apps\/web\/ideas\.md too/m);
  fs.writeFileSync(path.join(root, 'memo', 'proposals.md'), OK);
  // A manifest that cannot be used names nothing.
  fs.writeFileSync(path.join(root, '.claude', 'method.json'), '{');
  assert.deepEqual([lines('memo/proposals.md'), SAID.test(lines(PROPOSAL_FILE))], [null, true]);
  // And where they are is then not known: the command says what is wrong with it, and no file.
  assert.deepEqual(check(root, ['--places']), { status: 1, stdout: '', stderr: '.claude/method.json, line 1: the manifest is not valid JSON.\n' });
});

test('a project with no manifest has the files its settings on the page name, in a worktree of it too; other projects, and one where nobody names them, are as they were', () => {
  const root = folderWith({ 'memo/ideas.md': OK, [PROPOSAL_FILE]: OK, 'inner/PROPOSALS.md': OK }, { manifest: false }), other = folderWith({ 'memo/ideas.md': OK, [PROPOSAL_FILE]: OK, '.git/HEAD': '' }, { manifest: false });
  const home = homeWith({ id: 'other', path: other }, { id: 'a', path: root, proposals: at('memo/ideas.md') }, { id: 'gone', path: path.join(root, 'gone'), bugs: at('x.md') }, null);
  git(root, 'init', '--quiet');
  git(root, 'add', '.');
  git(root, 'commit', '--quiet', '-m', 'one');
  git(root, 'worktree', 'add', '--quiet', path.join(root, '.claude', 'worktrees', 'one'));
  const away = path.join(folderWith({}, { manifest: false }), 'two');
  git(root, 'worktree', 'add', '--quiet', away);
  for (const folder of [root, path.join(root, '.claude', 'worktrees', 'one'), away]) {
    assert.match(editedAt(home, folder, 'memo/ideas.md'), /^memo\/ideas\.md, line \d+: "Two"/m, folder);
    assert.deepEqual([editedAt(home, folder, PROPOSAL_FILE), editedAt(home, folder, 'inner/PROPOSALS.md')], [null, null], folder);
    assert.equal(check(folder, ['--places'], { ZORDON_HOME: home }).stdout, `bugs: ${BUG_FILE}\nproposals: memo/ideas.md\n`, folder);
  }
  assert.deepEqual([editedAt(home, other, 'memo/ideas.md'), SAID.test(editedAt(home, other, PROPOSAL_FILE))], [null, true]);
  // A repository of its own inside the project, which its settings are not about.
  git(path.join(root, 'inner'), 'init', '--quiet');
  assert.match(editedAt(home, root, 'inner/PROPOSALS.md'), SAID);
  // Settings that cannot be read, or hold something else there, name nothing, and stop nothing.
  for (const text of ['{', '[]', '{ "projects": 7 }', JSON.stringify({ projects: [{ path: root, proposals: 'memo/ideas.md' }] }), JSON.stringify({ projects: [{ path: root, proposals: at('../ideas.md', 'memo') }] })]) {
    const broken = folderWith({ 'config.json': text }, { manifest: false });
    assert.deepEqual([editedAt(broken, root, 'memo/ideas.md'), SAID.test(editedAt(broken, root, PROPOSAL_FILE))], [null, true], text);
  }
});

test('a project that adopts the method keeps the files of its settings for what its manifest does not name', () => {
  const root = saying({ bugs: at('memo/bugs.md') }, { 'memo/ideas.md': OK, 'memo/bugs.md': BUGS }), home = homeWith({ id: 'a', path: root, bugs: at('old/bugs.md'), proposals: at('memo/ideas.md') });
  assert.equal(check(root, ['--places'], { ZORDON_HOME: home }).stdout, 'bugs: memo/bugs.md\nproposals: memo/ideas.md\n');
  assert.match(editedAt(home, root, 'memo/ideas.md'), SAID);
  // The page shows a folder of a bigger project: what its settings name starts from there.
  const wide = saying({}, { 'apps/web/memo/ideas.md': OK }), inside = homeWith({ id: 'web', path: path.join(wide, 'apps', 'web'), proposals: at('memo/ideas.md') });
  assert.equal(check(path.join(wide, 'apps', 'web'), ['--places'], { ZORDON_HOME: inside }).stdout, 'bugs: apps/web/BUGS.md\nproposals: apps/web/memo/ideas.md\n');
  assert.equal(check(wide, ['--places'], { ZORDON_HOME: inside }).stdout, `bugs: ${BUG_FILE}\nproposals: ${PROPOSAL_FILE}\n`);
});

test('a file named in the manifest that is a link out of the project is not read', () => {
  const outside = folderWith({ 'ideas.md': OK }, { manifest: false }), root = saying({ proposals: at('memo/ideas.md', 'memo/inside.md') }, { 'notes/ideas.md': OK, 'memo/x': '' });
  fs.symlinkSync(path.join(outside, 'ideas.md'), path.join(root, 'memo', 'ideas.md'));
  fs.symlinkSync(path.join(root, 'notes', 'ideas.md'), path.join(root, 'memo', 'inside.md'));
  assert.equal(edited(root, 'memo/ideas.md', ...WRONG), null);
  assert.match(contextOf(edited(root, 'notes/ideas.md', ...WRONG)), /memo\/inside\.md, line/); // by any of its names
});

// ---------- method-check ----------

const check = (cwd, args, more) => { const { status, stdout, stderr } = spawnSync(process.execPath, [CHECK, ...args], { cwd, encoding: 'utf8', env: env(more) }); return { status, stdout, stderr }; };

test('method-check on the two files: in order, or every problem with its line', () => {
  const root = folderWith({ [BUG_FILE]: BUGS, [PROPOSAL_FILE]: PROPOSALS });
  assert.deepEqual(check(root, [BUG_FILE, PROPOSAL_FILE]), { status: 0, stdout: `${BUG_FILE}: in order.\n${PROPOSAL_FILE}: in order.\n`, stderr: '' });
  const text = replaced(BUGS, '| B4 | The font is thin | 2026-12-04 | **NOT A BUG** |\n', '');
  fs.writeFileSync(path.join(root, BUG_FILE), text);
  assert.deepEqual(check(root, [BUG_FILE]), { status: 1, stdout: '',
    stderr: `${BUG_FILE}, line ${lineWith(text, '## B4 —')}: B4 has its entry and no row: the row goes in the table under \`## Open\`, or under \`## Closed\` once the bug is closed.\n` });
  // A block of code that hides the rest is said, and not each thing it hides.
  fs.writeFileSync(path.join(root, BUG_FILE), replaced(BUGS, '## Closed', '```text\n## Closed').split('\n```\n## B7')[0]);
  assert.match(check(root, [BUG_FILE]).stderr, /^[^\n]+: a block of code opens here and never closes[^\n]+\n$/);
  // With no manifest, a file with another form is somebody else's.
  assert.deepEqual(check(folderWith({ [BUG_FILE]: '# Bugs\n' }, { manifest: false }), [BUG_FILE]), { status: 0, stdout: '', stderr: '' });
});

const GIT = { GIT_CONFIG_GLOBAL: os.devNull, GIT_CONFIG_SYSTEM: os.devNull, GIT_AUTHOR_NAME: 'A', GIT_AUTHOR_EMAIL: 'a@example.com', GIT_COMMITTER_NAME: 'A', GIT_COMMITTER_EMAIL: 'a@example.com' };
function git(root, ...args) {
  const r = spawnSync('git', ['-C', root, ...args], { encoding: 'utf8', env: env(GIT) });
  assert.equal(r.status, 0, r.stderr);
}

test('--next gives the number of a new bug, and of a proposal also after those built and taken away', () => {
  const root = folderWith({ [BUG_FILE]: BUGS, [PROPOSAL_FILE]: replaced(PROPOSALS, '### P7 —', '### P12 —') });
  const next = (file, more) => check(root, ['--next', file], more);
  assert.deepEqual(next(BUG_FILE), { status: 0, stdout: 'B5\n', stderr: '' }); // the examples at its top and in a block do not count
  assert.deepEqual(next(PROPOSAL_FILE), { status: 0, stdout: 'P13\n', stderr: '' });
  git(root, 'init', '--quiet');
  assert.equal(next(PROPOSAL_FILE).stdout, 'P13\n'); // no commit yet
  git(root, 'add', '.');
  git(root, 'commit', '--quiet', '-m', 'one');
  fs.writeFileSync(path.join(root, PROPOSAL_FILE), replaced(PROPOSALS, '### P7 — Does it print\n**What:** the print. **Why:** nobody tried.\n', ''));
  assert.equal(next(PROPOSAL_FILE).stdout, 'P13\n', 'taken away, and in the last commit');
  git(root, 'commit', '--quiet', '-am', 'two');
  assert.equal(next(PROPOSAL_FILE).stdout, 'P13\n', 'taken away by a commit');
  // A branch git cannot read is not one with no commit.
  const head = path.join(root, '.git', fs.readFileSync(path.join(root, '.git', 'HEAD'), 'utf8').trim().slice('ref: '.length)), commit = fs.readFileSync(head);
  fs.writeFileSync(head, 'nonsense\n');
  assert.deepEqual([next(PROPOSAL_FILE).status, next(PROPOSAL_FILE).stdout], [1, '']);
  fs.writeFileSync(head, commit);

  // Zordon gave one more, to a proposal that no commit has seen.
  const home = folderWith({ 'data/writes.json': JSON.stringify({ version: 2, numbers: { [path.join(root, PROPOSAL_FILE)]: 20 } }) }, { manifest: false });
  assert.equal(next(PROPOSAL_FILE, { ZORDON_HOME: home }).stdout, 'P21\n');

  // A copy made without its past does not know, and says so.
  const copy = path.join(folderWith({}, { manifest: false }), 'copy');
  git(root, 'clone', '--quiet', '--depth', '1', `file://${root}`, copy);
  assert.deepEqual([check(copy, ['--next', BUG_FILE]).stdout, check(copy, ['--next', PROPOSAL_FILE]).status], ['B5\n', 1]);
  assert.match(check(copy, ['--next', PROPOSAL_FILE]).stderr, /git does not tell the whole past of this file[^\n]+`git fetch --unshallow`/);
});

test('a folder the page shows by itself has its own files, in the series of the manifest above it; the project nearest to a file is the one that counts, also when it names nothing', () => {
  const next = (root, file, ZORDON_HOME) => { const { status, stdout, stderr } = check(root, ['--next', file], { ZORDON_HOME }); return status === 0 ? stdout.trim() : [status, stderr]; };
  const placesIn = (root, ZORDON_HOME) => check(root, ['--places'], { ZORDON_HOME }).stdout, b = (n) => BUGS.replaceAll('B4 ', `B${n} `);
  const wide = saying({}, { 'web/BUGS.md': b(20), 'phone/BUGS.md': b(30) }), web = path.join(wide, 'web'), home = homeWith({ id: 'web', path: web });
  assert.deepEqual([placesIn(web, home), next(web, BUG_FILE, home)], ['bugs: web/BUGS.md\nproposals: web/PROPOSALS.md\n', 'B21']);
  const named = saying({ bugs: at('phone/BUGS.md') }, { 'web/BUGS.md': b(20), 'phone/BUGS.md': b(30) }), part = path.join(named, 'web'), its = homeWith({ id: 'web', path: part });
  assert.deepEqual([placesIn(part, its).split('\n')[0], next(part, BUG_FILE, its)], ['bugs: phone/BUGS.md, web/BUGS.md', 'B31']);
  // One project inside another, with no manifest: the one inside names nothing, and has its usual files.
  const outer = folderWith({ 'web/BUGS.md': b(20), 'memo/bugs.md': b(30) }, { manifest: false }), inner = path.join(outer, 'web'), both = homeWith({ id: 'outer', path: outer, bugs: at('memo/bugs.md') }, { id: 'inner', path: inner });
  git(outer, 'init', '--quiet');
  assert.deepEqual([placesIn(inner, both).split('\n')[0], next(inner, BUG_FILE, both), next(outer, 'memo/bugs.md', both)], [`bugs: ${BUG_FILE}`, 'B21', 'B31']);
});

test('no number is given while where the files are, or what is in one of them, is not known: a manifest that cannot be used, a link that leads nowhere or out of the project', { skip: process.platform === 'win32' }, () => {
  const root = saying({ bugs: at(BUG_FILE, 'disk/bugs.md'), proposals: at('ideas.md', 'outside/extra.md') }, { [BUG_FILE]: BUGS, 'ideas.md': OK }), other = folderWith({}, { manifest: false });
  fs.symlinkSync(path.join(root, 'not-connected'), path.join(root, 'disk'));
  fs.symlinkSync(other, path.join(root, 'outside'));
  for (const [file, away] of [[BUG_FILE, 'disk/bugs.md'], ['ideas.md', 'outside/extra.md']]) {
    const { status, stdout, stderr } = check(root, ['--next', file]);
    assert.deepEqual([status, stdout, stderr.includes(`with those in ${away}, which Zordon cannot read`)], [1, '', true], file);
  }
  fs.writeFileSync(path.join(root, '.claude', 'method.json'), '{');
  assert.deepEqual(check(root, ['--next', BUG_FILE]), { status: 1, stdout: '', stderr: '.claude/method.json, line 1: the manifest is not valid JSON.\n' });
});

test('a pipe with the name of the folder of git holds nobody', { skip: process.platform === 'win32', timeout: 20_000 }, () => {
  const root = folderWith({ [BUG_FILE]: BUGS }, { manifest: false });
  assert.equal(spawnSync('mkfifo', [path.join(root, '.git')]).status, 0);
  const r = spawnSync(process.execPath, [CHECK, '--places'], { cwd: root, encoding: 'utf8', timeout: 5000, env: env({ ZORDON_HOME: homeWith({ id: 'a', path: root }) }) });
  assert.deepEqual([r.status, r.stdout], [0, `bugs: ${BUG_FILE}\nproposals: ${PROPOSAL_FILE}\n`]);
});

test('--next goes on from the highest number of all the files of its kind, past ones included, and gives none when one of them cannot be read', () => {
  const web = replaced(PROPOSALS, '### P7 —', '### P12 —'), api = replaced(PROPOSALS, '### P7 —', '### P30 —');
  const root = saying({ bugs: at('web/BUGS.md', 'api/BUGS.md', 'later/BUGS.md'), proposals: at('web/ideas.md', 'api/ideas.md', 'later/ideas.md') },
    { 'web/BUGS.md': BUGS, 'api/BUGS.md': BUGS.replaceAll('B4 ', 'B40 '), 'web/ideas.md': web, 'api/ideas.md': api });
  const next = (file, more) => { const { status, stdout, stderr } = check(root, ['--next', file], more); return status === 0 ? stdout.trim() : [status, stdout, stderr]; };
  assert.deepEqual([next('web/BUGS.md'), next('api/BUGS.md'), next('web/ideas.md'), next('api/ideas.md')], ['B41', 'B41', 'P31', 'P31']);
  git(root, 'init', '--quiet');
  git(root, 'add', '.');
  git(root, 'commit', '--quiet', '-m', 'one');
  fs.writeFileSync(path.join(root, 'api', 'ideas.md'), OK); // P30 is built and taken away
  assert.equal(next('web/ideas.md'), 'P31');
  // One Zordon gave in the other file.
  const home = folderWith({ 'data/writes.json': JSON.stringify({ version: 2, numbers: { [path.join(root, 'api', 'ideas.md')]: 50 } }) }, { manifest: false });
  assert.equal(next('web/ideas.md', { ZORDON_HOME: home }), 'P51');
  fs.writeFileSync(path.join(root, 'api', 'ideas.md'), '# Ideas\n\n- one\n');
  const [status, stdout, stderr] = next('web/ideas.md');
  assert.deepEqual([status, stdout], [1, '']);
  assert.match(stderr, /^web\/ideas\.md: the numbers are one series with those in api\/ideas\.md, which Zordon cannot read/);
  // Gone, with its folder: git still tells its numbers.
  fs.rmSync(path.join(root, 'api'), { recursive: true });
  assert.deepEqual([next('web/ideas.md'), next('web/ideas.md', { ZORDON_HOME: home })], ['P31', 'P51']);
  assert.equal(next(BUG_FILE)[0], 2, 'the usual file, which is not there');
  fs.writeFileSync(path.join(root, BUG_FILE), BUGS);
  assert.match(next(BUG_FILE)[2], /is not a file of the bugs or of the proposals[^\n]+\(web\/BUGS\.md, api\/BUGS\.md, later\/BUGS\.md, web\/ideas\.md/);
});

test('--next gives no number when what Zordon remembers is there and cannot be read, nor one the page could not read', () => {
  const root = folderWith({ [PROPOSAL_FILE]: PROPOSALS, [BUG_FILE]: BUGS.replaceAll('B4 ', 'B999999 ') }), home = folderWith({ 'data/other': '' }, { manifest: false }), file = path.join(home, 'data', 'writes.json');
  const next = (name, ZORDON_HOME = home) => { const { status, stdout, stderr } = check(root, ['--next', name], { ZORDON_HOME }); return status === 0 ? stdout.trim() : [status, stdout, /cannot be read|the highest number, 999999, is taken/.exec(stderr)?.[0]]; };
  assert.equal(next(PROPOSAL_FILE), 'P8'); // no page has written here yet
  const real = path.join(root, PROPOSAL_FILE), unread = [1, '', 'cannot be read'];
  for (const [text, said] of [[{ version: 2 }, 'P8'], [{ numbers: { other: 90 } }, 'P8'], [{ numbers: { [real]: 90 } }, 'P91'], ['{', unread], ['null', unread], ['[]', unread], [{ numbers: null }, unread], [{ numbers: [] }, unread], [{ numbers: { [real]: '90' } }, unread], [{ numbers: { [real]: -1 } }, unread]]) {
    fs.writeFileSync(file, typeof text === 'string' ? text : JSON.stringify(text));
    assert.deepEqual(next(PROPOSAL_FILE), said, JSON.stringify(text));
  }
  fs.rmSync(file);
  fs.mkdirSync(file);
  assert.deepEqual([next(PROPOSAL_FILE), next(PROPOSAL_FILE, 'relative/home')], [unread, unread]);
  // The folder of the data kept on a disk that is not there now.
  const away = path.join(folderWith({}, { manifest: false }), 'home');
  fs.symlinkSync(path.join(home, 'gone'), away);
  assert.deepEqual(next(PROPOSAL_FILE, away), unread);
  assert.deepEqual(next(BUG_FILE), [1, '', 'the highest number, 999999, is taken']);
});

test('--next on a file that is not a register, or out of form, gives no number', () => {
  const root = folderWith({ [BUG_FILE]: replaced(BUGS, '## Open', '## Aperti'), 'notes.md': '# Notes\n' });
  assert.deepEqual([check(root, ['--next', 'notes.md']).status, check(root, ['--next', PROPOSAL_FILE]).status, check(root, ['--next']).status], [2, 2, 2]);
  const { status, stdout, stderr } = check(root, ['--next', BUG_FILE]);
  assert.deepEqual([status, stdout], [1, '']);
  assert.match(stderr, /the section `## Open` is missing/);
  // A list in a form of its own, beside a manifest: no number to write in it, and nothing to put right.
  const list = check(folderWith({ [PROPOSAL_FILE]: '# Ideas\n\n## To build\n\n### Dark mode\n' }), ['--next', PROPOSAL_FILE]);
  assert.deepEqual([list.status, list.stdout], [1, '']);
  assert.match(list.stderr, /^PROPOSALS\.md is not in the form Zordon reads[^\n]+leave it as it is\.\n$/);
});

// A line can be as long as the file. Measured against a line as long with no spaces, since a busy computer slows down both.
test('a heading full of spaces is read in the time of any other line as long', () => {
  const fastest = (text) => Math.min(...Array.from({ length: 3 }, () => { const start = performance.now(); checkRegister('bug', text); return performance.now() - start; }));
  const spaces = fastest(`# a${' '.repeat(40_000)}b`), letters = fastest(`# a${'c'.repeat(40_000)}b`);
  assert.ok(spaces < 100 * letters, `${spaces.toFixed(2)} ms against ${letters.toFixed(2)}`);
  assert.deepEqual(['## Open', '  ##\tOpen \t ', '## Open  now', '##  ', '##', '#### x'].map((line) => headingOf({ line, fenced: false })),
    [{ level: 2, text: 'Open' }, { level: 2, text: 'Open' }, { level: 2, text: 'Open  now' }, { level: 2, text: '' }, null, { level: 4, text: 'x' }]);
});
