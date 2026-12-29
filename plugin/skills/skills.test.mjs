// The skills of the plugin teach only what the checker accepts, and keep the conditions of their use.
//
// A skill's examples are the forms Claude copies: a plan with its header and `## Next step`, a review request, the
// manifest, a commit message, a handoff card. Each goes through format.mjs, the code of the check hooks and of
// method-check, so a skill cannot teach a form a hook refuses; a commit message is also held to the one rule the
// checker leaves out, `Batch:` never as its last line. Examples are found by what they are, not by where they stand: a
// fenced block that opens with `---` is a plan and must have a method header; one that opens with `ID:` is a request; one
// that opens with `# Bugs` or `# Proposals` is a register, held to the check of registers.mjs; a json block is a manifest; one whose first line is `type(scope): …` is a commit message; a `handoff` block is a card.
// Any other block that holds a line of the method's forms (`format:`, `ID: R-`, `Batch:`, `Where we are:`, a step or
// review mark) is a form this test does not check, and fails: a new kind of example needs its check here, never a
// pass on nothing. Each skill must also hold the examples it teaches.
//
// The rest is text, because text is what Claude reads: the descriptions that are in Claude's context at every turn,
// measured together; adopt kept out of that context; plan, close and review only with the manifest, adopt also
// without one; a project's own closing and review skills first. Whether a skill names a person or a private project is
// checked with the rest of the product, outside the plugin.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as f from '../method/format.mjs';
import { checkRegister } from '../method/registers.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SKILLS = ['adopt', 'close', 'lessons', 'note', 'plan', 'review'];
const MANUAL = ['adopt']; // started only when the person asks: out of the context, out of the measure
const DESCRIPTIONS_MAX = 1500; // characters, for the descriptions of all the skills Claude may start by itself
const FORM_LINE = /^format:|^ID: R-|^Batch: |^Where we are:|\(zordon-cc, (?:step|review) /m;

// A skill: its frontmatter, one `key: value` per line, and its body.
function skill(name) {
  const text = fs.readFileSync(path.join(HERE, name, 'SKILL.md'), 'utf8');
  const top = /^---\n([\s\S]*?)\n---\n/.exec(text);
  assert.ok(top, `${name}: SKILL.md opens with no frontmatter`);
  const fields = {};
  for (const line of top[1].split('\n')) {
    const m = /^([a-z][a-z-]*): (.+)$/.exec(line);
    assert.ok(m, `${name}: a frontmatter line that is not "key: value": ${line}`);
    fields[m[1]] = m[2];
  }
  const body = text.slice(top[0].length);
  return { name, fields, body, prose: body.replace(/\s+/g, ' ') }; // prose: the body with its lines joined, for sentences
}

// The fenced blocks of a text, with their kind, indented ones included (an example inside a list). Markdown fences with
// backticks or with tildes, and its rules are followed so that no example goes unseen: the kind is the first word after
// the fence (an opening line of backticks has no other backtick, or it is code inside a line), and a block closes only
// on a line of its own character, at least as long as its opening. So a ````markdown block holds a ```text one, which is
// part of it and not a block of its own, and a ~~~ block is not closed by ```.
function blocks(text) {
  const found = [];
  const lines = text.split('\n');
  for (let i = 0; i < lines.length; i++) {
    const open = /^( *)(`{3,}(?!.*`)|~{3,})\s*(\S*)/.exec(lines[i]);
    if (!open) continue;
    const [, indent, fence, kind] = open;
    const closing = new RegExp(`^ *${fence[0]}{${fence.length},} *$`);
    const end = lines.findIndex((l, j) => j > i && closing.test(l));
    assert.ok(end > i, `a ${kind || 'plain'} block at line ${i + 1} does not close`);
    const body = lines.slice(i + 1, end).map((l) => (l.startsWith(indent) ? l.slice(indent.length) : l));
    found.push({ kind, line: i + 1, body: `${body.join('\n')}\n` });
    i = end;
  }
  return found;
}

// A value YAML reads as this same text without quotes: Claude Code reads a frontmatter that is not YAML only by
// quoting it again, and other readers (GitHub's page of the file) refuse it.
const plainYaml = (v) => !/: | #|:$/.test(v) && !/^[-?:,[\]{}#&*!|>'"%@`]/.test(v);

const all = SKILLS.map(skill);
const byName = Object.fromEntries(all.map((s) => [s.name, s]));
const manifests = all.flatMap((s) => blocks(s.body).filter((b) => b.kind === 'json').map((b) => ({ skill: s.name, ...b })));

// Each example of a skill, read and checked: { kind, text, result }, where result is what format.mjs answered.
function examples(s) {
  const manifest = manifests.length === 1 ? f.readManifest(manifests[0].body).manifest : null;
  return blocks(s.body).map((b) => {
    const where = `${s.name}, the block at line ${b.line}`;
    if (b.kind === 'handoff') return { where, kind: 'card', text: b.body, result: f.checkCard(b.body) };
    if (b.body.startsWith('---\n')) return { where, kind: 'plan', text: b.body, result: f.checkPlan(b.body, manifest) };
    if (b.body.startsWith('ID: ')) {
      const number = Number(/^ID: R-(\d+)$/m.exec(b.body)?.[1]);
      return { where, kind: 'request', text: b.body, result: f.checkRequest(b.body, number) };
    }
    const register = /^# (Bugs|Proposals)\n/.exec(b.body)?.[1];
    if (register) return { where, kind: 'register', text: b.body, result: checkRegister(register === 'Bugs' ? 'bug' : 'proposal', b.body) };
    if (b.kind === 'json') return { where, kind: 'manifest', text: b.body, result: f.readManifest(b.body) };
    if (/^[a-z]+\([^)]*\): /.test(b.body)) return { where, kind: 'commit', text: b.body, result: f.checkCommitMessage(b.body, manifest) };
    // A commit message as the closing skill gives it to a command, between `<<'MESSAGE'` and `MESSAGE`: the message is checked.
    const sent = /^[^\n]* <<'MESSAGE'\n([a-z]+\([^)]*\): [\s\S]*\n)MESSAGE\n$/.exec(b.body)?.[1];
    if (sent) return { where, kind: 'commit', text: sent, result: f.checkCommitMessage(sent, manifest) };
    return { where, kind: FORM_LINE.test(b.body) ? 'unknown' : null, text: b.body };
  }).filter((e) => e.kind);
}

// What is wrong with one example, as a list of facts (empty when it is in order).
function problems(e) {
  if (e.kind === 'unknown') return ['a form of the method that this test does not check'];
  const { result } = e;
  const found = [...result.errors, ...(result.warnings ?? [])].map((p) => `line ${p.line}: ${p.code}`);
  if (e.kind === 'plan' && !result.header) found.push('a --- block that is not a method header');
  if (e.kind === 'plan' && e.text.includes('\n## Next step\n') && !result.step?.batch) found.push('its ## Next step is not read');
  if (e.kind === 'request' && result.request.prompt === null) found.push('not ready: no prompt to paste');
  // `Batch:` is never the last line (proposal 4.10, the rules about the work, close section 6), but the checker takes it
  // last too: the examples are held to it here. The checker already keeps Batch among the final trailers, so another
  // line after it is a trailer.
  const lines = e.text.trimEnd().split('\n');
  if (e.kind === 'commit' && /^Batch:/.test(lines.at(-1))) found.push(`line ${lines.length}: Batch is the last line, no trailer after it`);
  return found;
}

test('the skills are the six the plugin lists, each called by its folder', () => {
  const folders = fs.readdirSync(HERE, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name).sort();
  assert.deepEqual(folders, SKILLS);
  for (const s of all) {
    assert.equal(s.fields.name, s.name);
    assert.deepEqual(Object.keys(s.fields).filter((k) => !['name', 'description', 'disable-model-invocation'].includes(k)), [], s.name);
    for (const [key, value] of Object.entries(s.fields)) assert.ok(plainYaml(value), `${s.name}: ${key} is not plain YAML text`);
  }
});

test('every example of the skills passes the checker', () => {
  assert.equal(manifests.length, 1, 'the skills hold one manifest, the one the other examples are checked against');
  for (const s of all) {
    for (const e of examples(s)) assert.deepEqual(problems(e), [], `${e.where}, a ${e.kind}:\n${e.text}`);
  }
  // Each skill holds the forms it teaches, so the loop above has something to check.
  const count = (name, kind) => examples(byName[name]).filter((e) => e.kind === kind).length;
  assert.equal(count('adopt', 'manifest'), 1);
  assert.ok(count('plan', 'plan') >= 1, 'plan teaches a plan');
  assert.ok(count('close', 'plan') >= 1 && count('close', 'commit') >= 1, 'close teaches a closed plan and a commit');
  assert.ok(count('review', 'request') >= 1, 'review teaches a request');
  assert.equal(count('note', 'register'), 2, 'note teaches a file of bugs and one of proposals');
  // plan and close teach the card of a plan with a header, which leaves out what the header holds.
  for (const name of ['plan', 'close']) {
    const cards = examples(byName[name]).filter((e) => e.kind === 'card');
    assert.ok(cards.length >= 1, `${name} teaches the card`);
    for (const card of cards) {
      for (const key of ['title', 'doneWhen', 'finished']) assert.ok(!(key in card.result.fields), `${card.where}: ${key}`);
    }
  }
});

test('a card example out of form, or the lines of a card in another block, are refused', () => {
  const card = examples(byName.plan).find((e) => e.kind === 'card');
  const wrong = card.text.replace(/^By: .*$/m, 'By: 2026-02-30');
  assert.notEqual(wrong, card.text, 'the card example has no By line');
  const [found] = examples({ name: 'wrong', body: `\`\`\`handoff\n${wrong}\`\`\`\n` });
  assert.deepEqual(problems(found), [`line ${wrong.split('\n').findIndex((l) => l.startsWith('By:')) + 1}: card.dateDay`]);
  const loose = examples({ name: 'loose', body: `\`\`\`text\n${card.text}\`\`\`\n` });
  assert.deepEqual(loose.map(problems), [['a form of the method that this test does not check']]);
});

test('the closing example agrees with itself: the closing check of its plan prints the Batch line of its commit', () => {
  const close = examples(byName.close);
  const commit = close.find((e) => e.kind === 'commit');
  assert.equal(commit.result.batches.length, 1);
  const [plan, batch] = commit.result.batches[0].split('/');
  const closed = close.find((e) => e.kind === 'plan' && e.result.header.fields.id === plan);
  assert.ok(closed, `close has no plan with id ${plan}`);
  const { manifest } = f.readManifest(manifests[0].body);
  const result = f.checkClose(closed.text, manifest, batch);
  assert.deepEqual(result.errors, []);
  assert.equal(result.trailer, `Batch: ${plan}/${batch}`);
  // Without the trailer after it, Batch is the last line: the checker lets the message through, the test refuses it.
  const last = commit.text.replace(/^Co-Authored-By: .*\n/m, '');
  assert.notEqual(last, commit.text, 'the commit example has no Co-Authored-By line');
  const lastResult = f.checkCommitMessage(last, manifest);
  assert.deepEqual(lastResult.errors, []);
  const at = last.trimEnd().split('\n').length;
  assert.deepEqual(problems({ ...commit, text: last, result: lastResult }), [`line ${at}: Batch is the last line, no trailer after it`]);
});

test('a plan example with a wrong status, fenced either way, or a form the test does not know, is refused', () => {
  const plan = examples(byName.plan).find((e) => e.kind === 'plan');
  const wrong = plan.text.replace('status: doing', 'status: started');
  assert.notEqual(wrong, plan.text, 'the plan example has no batch doing');
  const result = f.checkPlan(wrong, f.readManifest(manifests[0].body).manifest);
  const refused = [`line ${wrong.split('\n').findIndex((l) => l.includes('status: started')) + 1}: value.badStatus`];
  assert.deepEqual(problems({ ...plan, text: wrong, result }), refused);
  // The same example added to the skill with tildes, which Markdown fences with as well: it is found whole, its inner
  // block part of it, and refused for its status (with ~~~text inside, also because the next step's prompt goes in a
  // ```text block). A ~~~ block closes only on tildes, at least as many as it opened with.
  for (const [outer, inner] of [['~~~~', '~~~'], ['~~~', '```']]) {
    const added = `${byName.plan.body}\n${outer}markdown\n${wrong.replace(/^```/gm, inner)}${outer}\n`;
    const found = examples({ ...byName.plan, body: added });
    const how = `${outer} outside, ${inner} inside`;
    assert.equal(found.length, examples(byName.plan).length + 1, how);
    assert.ok(problems(found.at(-1)).includes(refused[0]), how);
  }
  const loose = examples({ name: 'loose', body: '```yaml\nformat: 1\nid: x\n```\n' });
  assert.deepEqual(loose.map(problems), [['a form of the method that this test does not check']]);
});

test('the descriptions Claude always sees stay within their measure, and adopt is not among them', () => {
  const automatic = all.filter((s) => !MANUAL.includes(s.name));
  const total = automatic.reduce((sum, s) => sum + [...s.fields.description].length, 0);
  assert.ok(total <= DESCRIPTIONS_MAX, `the descriptions weigh ${total} characters, more than ${DESCRIPTIONS_MAX}`);
  for (const s of all) {
    assert.equal(s.fields['disable-model-invocation'], MANUAL.includes(s.name) ? 'true' : undefined, s.name);
  }
});

test('plan, close and review require the manifest, in the description and in the body', () => {
  for (const name of ['plan', 'close', 'review']) {
    const { fields, prose } = byName[name];
    assert.match(fields.description, /\.claude\/method\.json/, name);
    assert.match(fields.description, /Not for projects without that manifest\.$/, name);
    assert.match(prose, /\*\*Only with the method\.\*\* This skill applies in a project whose `\.claude\/method\.json` is valid/, name);
  }
  assert.doesNotMatch(byName.lessons.fields.description, /method\.json/, 'lessons is general');
});

test('adopt names every choice a project can make, each with all its values, the starting one first', () => {
  const OPTIONS = JSON.parse(fs.readFileSync(path.join(HERE, '..', 'rules', 'options.json'), 'utf8')).project;
  const named = [...byName.adopt.body.matchAll(/^- `([a-z-]+)`.*?: `([a-z]+)`[^`]*?; `([a-z]+)`[^`]*?\.$/gms)].map(([, id, ...levels]) => [id, levels]);
  const usualFirst = ({ default: usual, levels }) => [usual, ...Object.keys(levels).filter((l) => l !== usual)];
  assert.deepEqual(named, OPTIONS.filter((o) => o.id !== 'reviewer').map((o) => [o.id, usualFirst(o)]));
  assert.match(byName.adopt.prose, /`claude` for a Claude agent; `nobody` when the work is not reviewed/);
  // What the skill gives as an example of `options` is one.
  const example = /`"options": (\{.+?\})`/.exec(byName.adopt.prose)[1];
  assert.deepEqual(f.readManifest(JSON.stringify({ ...JSON.parse(manifests[0].body), options: JSON.parse(example) })).errors, []);
});

test('adopt and note say where the bugs and the proposals are: the keys a manifest takes, and the command that reads them', () => {
  const { prose } = byName.adopt, example = /`"bugs": (\[.+?\])`/.exec(prose)[1];
  const { manifest, errors } = f.readManifest(JSON.stringify({ ...JSON.parse(manifests[0].body), bugs: JSON.parse(example) }));
  assert.deepEqual([errors, manifest.bugs.length], [[], 2]);
  assert.match(prose, /a Zordon older than 0\.42\.0 takes a manifest with it for a broken one/);
  const checker = fs.readFileSync(path.join(HERE, '..', 'bin', 'method-check'), 'utf8');
  for (const name of ['adopt', 'note']) assert.match(byName[name].prose, /`method-check --places`/, name);
  assert.ok(checker.includes(`args[0] === '--places'`), 'the command the skills name is one');
});

test("a project's own closing and review skills come first", () => {
  assert.match(byName.close.prose, /When the project has a closing skill of its own, that one comes first/);
  assert.match(byName.close.fields.description, /A closing skill of the project's own comes first\./);
  assert.match(byName.review.prose, /When the project has a review skill of its own, that one comes first/);
  assert.match(byName.adopt.prose, /the project's own closing and review skills, which keep coming first/);
});

test('adopt runs when asked, also without a manifest, and keeps what the project has chosen', () => {
  const { fields, prose } = byName.adopt;
  assert.match(fields.description, /only when the person asks/);
  assert.match(prose, /It is the one skill of the method that works in a project without `\.claude\/method\.json`: creating it is its purpose\./);
  // Where the method cannot come in, who only wanted to choose how Claude works still has a road.
  assert.match(prose, /\*\*Another plan system stays out\.\*\* .+? propose to write those choices in the project's `CLAUDE\.md` instead/);
  // The same rule as the server's (see ownWay in server.mjs), or the page would send here who is then stopped.
  assert.match(prose, /\*\*A folder that holds other projects stays out too\.\*\* A manifest in the person's home folder would hold for every project: stop, .+? ask the person which\. When they are projects of their own, stop .+? When they are one, run `git init` here, .+? Any other repository with others inside, as with a submodule, is one project: go on\./);
  assert.match(prose, /\*\*Conflicts are shown, never settled alone\.\*\*/);
  assert.match(prose, /The project's choices stay/);
  assert.match(prose, /nothing is replaced in silence/);
  // The model of the rule sits next to the skill, and names the plans of the skill's manifest.
  const model = fs.readFileSync(path.join(HERE, 'adopt', 'plans.md'), 'utf8');
  const paths = /^---\npaths:\n((?: {2}- ".+"\n)+)---\n/.exec(model)?.[1];
  assert.ok(paths, 'the model of .claude/rules/plans.md opens with its paths');
  const { manifest } = f.readManifest(manifests[0].body);
  assert.deepEqual(paths.trim().split('\n').map((l) => /"(.+)"/.exec(l)[1]), manifest.plans);
  assert.match(prose, /`\$\{CLAUDE_SKILL_DIR\}\/plans\.md`/);
  assert.match(model, /`\/zordon-cc:plan`/);
});
