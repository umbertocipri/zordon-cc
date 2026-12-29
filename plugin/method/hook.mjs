// plugin/method/hook.mjs: the check hook. Claude Code runs it after every Write and Edit (hooks/hooks.json), with the
// tool call as JSON on stdin, and reads its answer as JSON on stdout.
//
// It decides like method-check, through project.mjs: a file that no manifest names ends here, with nothing printed, unless
// it is one of the registers, of the bugs and of the proposals, which need no manifest (see registerAt). A
// plan or a review request with errors gets `decision: block`, with the lines of method-check as the reason. Claude
// reads it next to the result of its edit: the file is already written, and the block asks Claude to fix it. Warnings
// alone (a secret, for example) become context, without stopping anything. The lines state facts and copy at most a
// few words of the file, cleaned, as method-check does. A plan without a method header and a request numbered before
// `reviews.from` are not checked; the errors of the manifest, a manifest that cannot be opened included, are told only on
// an edit of the manifest itself. The start hook says at the next start that its method is off or that a choice cannot be
// read, and `method-check --manifest` says it at once.
//
// A register gets no block. It grows for years and holds what others wrote, and whether an error comes from this edit or
// was there before is more than a file of free text can tell for certain. Blamed for an old one, Claude makes something
// up to fill it: seen in a trial, where told the same thing without the blame it left the line and asked the person. So
// the context says what is wrong in what the edit touched, and Claude, who knows what it has just written, puts right its
// own. The rest is only counted. A list in a form of its own is left alone.
//
// Its own failure never blocks and is not silent: one line of context says that the check did not run, and why. When
// it cannot tell which file was edited (an input over INPUT_LIMIT, or not the JSON of a Write or an Edit), it says so
// only in a session whose project has a manifest: elsewhere the method is not in use, and the line would only puzzle.
//
// It always exits 0, starts no process and uses no network. The language is ZORDON_CC_LANG (it, en), English when it
// is unset or unknown, as for method-check.

import fs from 'node:fs';
import path from 'node:path';
import { translator } from './i18n.mjs';
import { checkedRegister, locate, manifestOf, problemLines, readStart, registerAt, rootOf } from './project.mjs';

// A Write carries the whole file and an Edit the file as it was, and a plan can weigh a megabyte.
const INPUT_LIMIT = 16 * 1024 * 1024;
const LANGUAGES = ['it', 'en'];
const MOST_LINES = 10; // problems of a register told at once: Claude Code cuts a hook's answer at 10,000 characters
const MOST_NAMES = 100; // bugs no longer in the file, named one by one

// The sentences, loaded the first time one is needed: most edits need none.
let t = null;
function say(code, params) {
  if (!t) {
    const load = (language) => JSON.parse(fs.readFileSync(new URL(`./locales/${language}.json`, import.meta.url), 'utf8'));
    const language = LANGUAGES.includes(process.env.ZORDON_CC_LANG) ? process.env.ZORDON_CC_LANG : 'en';
    const english = load('en');
    t = translator(language, language === 'en' ? english : load(language), english);
  }
  return t(code, params);
}

const context = (text) => ({ hookSpecificOutput: { hookEventName: 'PostToolUse', additionalContext: text } });
// Text for a message when format.mjs, whose shorten does this, may be what failed: no control or format characters.
const plain = (text) => [...String(text).replace(/[\p{Cc}\p{Cf}]/gu, '?')].slice(0, 300).join('');

// The input, or null when it is over the cap. Past the cap the rest is still read and dropped, so that Claude Code is
// never left writing into a closed pipe.
async function readInput() {
  const chunks = [];
  let size = 0;
  for await (const chunk of process.stdin) {
    size += chunk.length;
    if (size <= INPUT_LIMIT) chunks.push(chunk);
  }
  return size <= INPUT_LIMIT ? Buffer.concat(chunks).toString('utf8') : null;
}

// The edited file as an absolute path; throws when the input is not that of a Write or an Edit.
function fileOf(input) {
  const file = input?.tool_input?.file_path;
  if (typeof file !== 'string' || file === '') throw new Error('no tool_input.file_path');
  return path.resolve(typeof input.cwd === 'string' ? input.cwd : process.cwd(), file);
}

// The line for an edit whose file is not known, only where the session's project uses the method.
function unknownEdit(why) {
  let used = false;
  try {
    used = rootOf(fs.realpathSync(process.env.CLAUDE_PROJECT_DIR || process.cwd())) !== null;
  } catch { /* a session folder that is gone uses no method */ }
  return used ? context(say('hook.notCheckedEdit', { why })) : null;
}

// What to answer for a file inside a project of the method: null when there is nothing to say.
async function check({ real, root, relative }) {
  const f = await import('./format.mjs');
  const name = f.shorten(relative, 300);
  const { manifest, errors } = await manifestOf(root);
  let result;
  if (!manifest) {
    if (relative !== '.claude/method.json') return null;
    result = { errors };
  } else {
    const kind = f.fileKind(relative, manifest);
    if (!kind) return null;
    if (kind.kind === 'manifest') result = { errors };
    else {
      const text = await readStart(real);
      result = kind.kind === 'plan' ? f.checkPlan(text, manifest) : f.checkRequest(text, kind.number);
      if (kind.kind === 'plan' && !result.header) return null;
    }
  }
  const lines = problemLines(name, result, say);
  if (result.errors.length) return { decision: 'block', reason: [say('hook.errors', { file: name }), ...lines].join('\n') };
  return lines.length ? context([say('hook.warnings', { file: name }), ...lines].join('\n')) : null;
}

// What to answer for a register: null when there is nothing to say.
async function checkOfRegister(register, input) {
  const now = await checkedRegister(register), { asTold, checkRegister, sinceEdit, textBefore } = await import('./registers.mjs'), { shorten } = await import('./format.mjs');
  const file = shorten(register.name, 300), before = now.text === null ? null : textBefore(input, now.text);
  const was = before === null ? null : checkRegister(register.kind, before, now.elsewhere);
  if (!now.inForm && !was?.inForm && !(register.method && now.text === null)) {
    // A list in a form of its own is left alone. Beside a manifest, one just made, or one whose text of before is not known, may be a
    // register gone wrong. Of one too big only the start was read, and its form may be further down.
    return register.method && (before === null || !before.trim()) ? context(say('hook.notInForm', { file })) : null;
  }
  // A list that becomes a register with this edit was not one before: nothing in it was a problem yet.
  const { fresh, old, gone } = was?.inForm ? sinceEdit(was, now) : { fresh: now.errors, old: [], gone: [] };
  const problems = asTold(fresh), already = asTold(old).length, lines = problemLines(file, { errors: problems.slice(0, MOST_LINES) }, say);
  if (problems.length > MOST_LINES) lines.push(say('hook.more', { count: problems.length - MOST_LINES, file }));
  if (gone.length) lines.push(`${file}: ${say('bugs.gone', { entries: gone.slice(0, MOST_NAMES).join(', ') + (gone.length > MOST_NAMES ? ` (+${gone.length - MOST_NAMES})` : '') })}`);
  if (lines.length) lines.unshift(say('hook.found', { file }));
  if (already) lines.push(say('hook.before', { count: already, file }));
  return lines.length ? context(lines.join('\n')) : null;
}

async function answer() {
  const text = await readInput();
  if (text === null) return unknownEdit(say('hook.inputTooLarge', { mb: INPUT_LIMIT / 2 ** 20 }));
  let input, file;
  try {
    input = JSON.parse(text);
    file = fileOf(input);
  } catch {
    return unknownEdit(say('hook.inputUnreadable')); // not the error's message: JSON.parse quotes the input
  }
  let register, where;
  try {
    register = await registerAt(file);
    where = register ?? locate(file);
  } catch (e) {
    return unknownEdit(plain(e.message));
  }
  if (!where) return null;
  try {
    return await (register ? checkOfRegister(register, input) : check(where));
  } catch (e) {
    return context(say('hook.notChecked', { file: plain(where.name ?? where.relative), why: plain(e?.message) }));
  }
}

answer().catch((e) => {
  try {
    return context(say('hook.notCheckedEdit', { why: plain(e?.message) }));
  } catch {
    return context(`The method's check did not run on this edit (${plain(e?.message)}).`); // the catalogs did not load
  }
}).then((out) => {
  if (out) process.stdout.write(JSON.stringify(out));
});
