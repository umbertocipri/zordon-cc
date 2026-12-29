// Tests of the check of the handoff card, plugin/method/card-hook.mjs, run as Claude Code runs it at the end of an
// answer: a Node process with the input of Stop as JSON on stdin, whose answer is the JSON on stdout. Its own failures
// are a line on stderr, nothing on stdout and the exit code 1, so every case looks at all three.

import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { performance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const HOOK = path.join(HERE, 'card-hook.mjs');

const tempDirs = [];
after(() => { for (const folder of tempDirs) fs.rmSync(folder, { recursive: true, force: true }); });

// A sentence of the cards that the answer of the hook must never copy.
const UNIQUE = 'the quiet orchard keeps its ledger';
const card = (...lines) => ['```handoff', ...lines, '```'].join('\n');
const GOOD = card('Title: The welcome email', `Where we are: ${UNIQUE}; its look is missing.`,
  'Waiting for: your choice of the sender', 'By: 2026-12-09');
// Two wrong lines, the 4th and the 5th of the card; the 5th, Finished beside a wait, has two problems.
const WRONG = card('Title: The welcome email', `Where we are: ${UNIQUE}.`, 'Waiting for: your choice of the sender',
  'By: thursday', 'Finished: no');
const WRONG_LINES = [
  'card 1, line 4: By: "thursday" is not a date: write YYYY-MM-DD, or none.',
  'card 1, line 5: Finished takes only yes, once the person has said the work is finished; here it is "no".',
  'card 1, line 5: Finished does not go with Waiting for: while something waits for the person, the work is not finished. Keep the wait; a later card says Finished, once the person has answered.',
];
const ONE_WRONG = 'The handoff card in this answer has errors, and Zordon would leave those fields out. Write the card again, whole and corrected, in a short answer: the rest of this answer need not be repeated. Correct only the form: a goal or a date the person did not decide stays out, never filled in.';
const answerWith = (...blocks) => ['The email is written and tested.', ...blocks, 'The next step is in the prompt below.'].join('\n\n');

// The input of Stop as Claude Code gives it; `extra` replaces or adds fields.
const stop = (message, extra = {}) => ({
  session_id: 'test', transcript_path: '/nowhere/test.jsonl', cwd: os.tmpdir(), permission_mode: 'default',
  hook_event_name: 'Stop', stop_hook_active: false, last_assistant_message: message, background_tasks: [], session_crons: [],
  ...extra,
});

// The hook as Claude Code starts it: `input` is the input of Stop, or a text sent as it is.
function run(input, { language, hook = HOOK } = {}) {
  const env = { ...process.env };
  delete env.ZORDON_CC_LANG;
  if (language) env.ZORDON_CC_LANG = language;
  const text = typeof input === 'string' || Buffer.isBuffer(input) ? input : JSON.stringify(input);
  const r = spawnSync(process.execPath, [hook], { input: text, env, encoding: 'utf8' });
  return { status: r.status, stdout: r.stdout, stderr: r.stderr };
}
const NOTHING = { status: 0, stdout: '', stderr: '' };
const blocked = (r) => {
  assert.equal(r.status, 0);
  assert.equal(r.stderr, '');
  const answer = JSON.parse(r.stdout);
  assert.deepEqual(Object.keys(answer), ['decision', 'reason']);
  assert.equal(answer.decision, 'block');
  return answer.reason;
};
// Exit code 1 is a non-blocking error for Claude Code: it shows the person a notice, and Claude does not go on.
const notRun = (why) => ({ status: 1, stdout: '', stderr: `Zordon: the check of the handoff card did not run on this answer (${why}).\n` });

test('an answer without a card gets nothing, in under 100 ms', () => {
  const input = JSON.stringify(stop(answerWith('No card here, only a ```text block would be a prompt.')));
  const times = [];
  for (let i = 0; i < 5; i++) {
    const start = performance.now();
    const r = spawnSync(process.execPath, [HOOK], { input, encoding: 'utf8' });
    times.push(performance.now() - start);
    assert.deepEqual([r.status, r.stdout, r.stderr], [0, '', '']);
  }
  assert.ok(Math.min(...times) < 100, `the fastest of five runs took ${Math.round(Math.min(...times))} ms`);
});

test('a card in order gets nothing, and so does a card shown as an example or the word handoff in a sentence', () => {
  assert.deepEqual(run(stop(answerWith(GOOD))), NOTHING);
  // An example of a wrong card inside another block, as the rules show one: it is text of that block, never a card.
  assert.deepEqual(run(stop(answerWith(`\`\`\`\`markdown\n${WRONG}\n\`\`\`\``))), NOTHING);
  assert.deepEqual(run(stop(answerWith('The handoff card comes with the next batch.'))), NOTHING);
});

test('a wrong card is blocked once, with its lines and facts, and without the text of the card', () => {
  const reason = blocked(run(stop(answerWith(WRONG))));
  assert.equal(reason, [ONE_WRONG, ...WRONG_LINES].join('\n'));
  for (const piece of [UNIQUE, 'The welcome email', 'your choice of the sender']) assert.ok(!reason.includes(piece), piece);
});

test('when Claude is already continuing because of a stop hook, a wrong card gets nothing', () => {
  // The answer that follows a block: the check never sends Claude back twice in a row.
  assert.deepEqual(run(stop(answerWith(WRONG), { stop_hook_active: true })), NOTHING);
  // Only the value true counts.
  assert.equal(blocked(run(stop(answerWith(WRONG), { stop_hook_active: 'true' }))), [ONE_WRONG, ...WRONG_LINES].join('\n'));
});

test('a By that is not a date and has no wait gets both problems in its one correction', () => {
  // The check never runs twice in a row: told only of the date, Claude would correct it and leave the card wrong.
  const reason = blocked(run(stop(answerWith(card(`Where we are: ${UNIQUE}.`, 'By: thursday')))));
  assert.equal(reason, [
    ONE_WRONG,
    'card 1, line 2: By: "thursday" is not a date: write YYYY-MM-DD, or none.',
    'card 1, line 2: By is the date of a wait: it comes only after a valid Waiting for line.',
  ].join('\n'));
  // Without its By line the card is in order: neither a wait nor a date has to be invented.
  assert.deepEqual(run(stop(answerWith(card(`Where we are: ${UNIQUE}.`)))), NOTHING);
});

test('in an answer with two cards, the second wrong, the block names the second', () => {
  const reason = blocked(run(stop(answerWith(GOOD, WRONG))));
  assert.equal(reason, [ONE_WRONG, ...WRONG_LINES.map((l) => l.replace('card 1', 'card 2'))].join('\n'));
});

test('the reason holds at most twenty problems, then says how many more', () => {
  const missing = card('Title: The welcome email'); // its only problem, without a line: Where we are is missing
  const reason = blocked(run(stop(answerWith(...Array(25).fill(missing)))));
  const expected = Array.from({ length: 20 }, (_, i) => `card ${i + 1}: Where we are is missing: every card says what is done and what is missing.`);
  assert.equal(reason, [
    '25 handoff cards in this answer have errors, and Zordon would leave those fields out. Write each of them again, whole and corrected, in a short answer: the rest of this answer need not be repeated. Correct only the form: a goal or a date the person did not decide stays out, never filled in.',
    ...expected,
    'and 5 more problems.',
  ].join('\n'));
});

test('the reason speaks Italian with ZORDON_CC_LANG=it', () => {
  assert.equal(blocked(run(stop(answerWith(WRONG)), { language: 'it' })), [
    'La scheda handoff di questa risposta ha errori, e Zordon lascerebbe fuori quei campi. Riscrivi la scheda intera, corretta, in una risposta breve: il resto di questa risposta non va ripetuto. Correggi solo la forma: un obiettivo o una data che la persona non ha deciso restano fuori, mai inventati.',
    'scheda 1, riga 4: By: "thursday" non è una data: scrivi AAAA-MM-GG, oppure none.',
    'scheda 1, riga 5: Finished accetta solo yes, dopo che la persona ha detto che il lavoro è finito; qui è "no".',
    'scheda 1, riga 5: Finished non va con Waiting for: finché qualcosa aspetta la persona, il lavoro non è finito. Tieni l\'attesa; una scheda successiva dirà Finished, quando la persona avrà risposto.',
  ].join('\n'));
});

test('an input it cannot read, or over 1 MB, prints nothing, exits 1 and leaves one line on stderr without the answer', () => {
  // A cut input still holds the text of the answer, which JSON.parse would quote in its error.
  const whole = JSON.stringify(stop(answerWith(WRONG)));
  const cut = whole.slice(0, whole.indexOf(UNIQUE) + UNIQUE.length + 5);
  assert.ok(cut.includes(UNIQUE));
  for (const input of ['', 'not json', cut]) assert.deepEqual(run(input), notRun('its input is not JSON'), input);
  for (const input of ['{}', 'null', '[]', JSON.stringify(stop(7)), JSON.stringify({ ...stop(''), last_assistant_message: undefined })]) {
    assert.deepEqual(run(input), notRun('its input has no last_assistant_message, the text of the answer'), input);
  }
  // Over the cap even when the answer holds a wrong card.
  const big = JSON.stringify(stop(answerWith(WRONG, 'x'.repeat(1024 * 1024))));
  assert.deepEqual(run(big), notRun('its input is over 1 MB'));
});

// A copy of the hook whose format.mjs fails as it loads; `locales` false leaves the catalogs out too.
function brokenCopy({ locales = true } = {}) {
  const folder = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'card-hook-')));
  tempDirs.push(folder);
  fs.copyFileSync(HOOK, path.join(folder, 'card-hook.mjs'));
  fs.copyFileSync(path.join(HERE, 'i18n.mjs'), path.join(folder, 'i18n.mjs'));
  if (locales) fs.cpSync(path.join(HERE, 'locales'), path.join(folder, 'locales'), { recursive: true });
  fs.writeFileSync(path.join(folder, 'format.mjs'), "throw new Error('format.mjs is broken on purpose');\n");
  return path.join(folder, 'card-hook.mjs');
}

test('without a card format.mjs is never loaded, and when it fails to load the hook says so on stderr and exits 1', () => {
  const hook = brokenCopy();
  assert.deepEqual(run(stop(answerWith('No card here.')), { hook }), NOTHING);
  assert.deepEqual(run(stop(answerWith(GOOD)), { hook }), notRun('Error: format.mjs is broken on purpose'));
  // Without its catalogs too, the line is in English and still says why.
  assert.deepEqual(run(stop(answerWith(GOOD)), { hook: brokenCopy({ locales: false }) }), notRun('Error: format.mjs is broken on purpose'));
});

test('the plugin declares the hook at Stop, for every answer, in exec form with a 5-second cap', () => {
  const hooks = JSON.parse(fs.readFileSync(path.join(HERE, '..', 'hooks', 'hooks.json'), 'utf8')).hooks;
  // No matcher; the signal to Zordon comes beside it (see signal.test.mjs).
  assert.deepEqual([hooks.Stop.length, Object.keys(hooks.Stop[0])], [1, ['hooks']]);
  assert.deepEqual(hooks.Stop[0].hooks[0], { type: 'command', command: 'node', args: ['${CLAUDE_PLUGIN_ROOT}/method/card-hook.mjs'], timeout: 5 });
});
