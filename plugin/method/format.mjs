// plugin/method/format.mjs: the fixed forms of the method, read and checked: a plan's header and its `## Next step`,
// the manifest `.claude/method.json`, a review request, a commit message, and the handoff card that ends a job.
//
// Pure functions over text: no disk, no process, no network. `plugin/bin/method-check` reads the files and prints;
// whatever else checks the same files imports this module, so a file is judged the same way everywhere. The header
// keeps the line of every key and every batch, so that a writer can later change one field in place. Every check
// returns what it read plus `errors` and `warnings`, lists of `{ line, code, params }`: `line` is the line in the
// file, from 1 (null when the fact has no line); `code` names the problem, and is the key of its sentence in the
// catalogs of `locales/`; `params` fill the sentence, and a param can itself be a `{ code, params }`, a piece of
// sentence composed the same way. The checker writes no sentence: whoever shows a problem composes it with
// `i18n.mjs`, in the language of the person who reads it, and the tests check the code, not the words.
//
// Why a reader of its own and not a YAML library: plans are data written by models and people, and the checker runs
// in a hook with all of the user's permissions, so it takes no dependency. The strict form is small enough to read
// here in full, and a line it does not know is an error, never skipped: a reader that skips in silence says green on
// nothing. The form must stay YAML that GitHub and VS Code read the same way, so a plain value that YAML would read as
// something else (a comment, a number, a nested map, an anchor…) is refused, with the advice to put it in double
// quotes.
//
// Params never copy the file: at most a short value, cleaned of control characters (shorten), so a plan can send
// neither escape sequences to a terminal nor long text into Claude's context.

export const READ_LIMIT = 128 * 1024; // bytes of a plan or a request read at all: callers pass at most these
export const HEADER_LIMIT = 64 * 1024;
export const MAX_BATCHES = 400;
export const MAX_STEP = 1000; // characters of the block of `## Next step`, mark included: it says where to read
export const PLAN_STATUSES = ['open', 'done', 'dropped'];
export const BATCH_STATUSES = ['todo', 'doing', 'done', 'dropped']; // a batch without `status` is todo
export const COMMIT_TYPES = ['feat', 'fix', 'docs', 'refactor', 'perf', 'test', 'tools', 'chore', 'merge', 'revert'];
export const REVIEW_TYPES = ['code', 'plan', 'consult'];
// The names a mark can carry, the product's own first: `(zordon-cc, step onboarding/D3)`. The second is the name the
// product had before 0.13.0. The conversations and their summary keep their marks as they were written, so the server
// reads both, forever, and a task keeps its old conversations; what the method checks, the mark of `## Next step` and
// of a review's prompt, takes only the first.
export const MARK_NAMES = ['zordon-cc', 'the-manager'];
// A review number, the <n> of R-<n>, as the booking writes it: digits without a leading zero, at most REVIEW_DIGITS of
// them. The server links a conversation to its review by the mark its first message ends with and by the feedback
// file its prompt names (LINK_MARK and REVIEW_FILE in server.mjs), reading at most REVIEW_DIGITS digits: past them the
// conversation stays loose. It also reads a number with leading zeros, as a key of its own (R-035 is not R-35), so
// that the marks already saved keep their key; what the method books and checks takes only this form, which the server
// links to the review that was booked.
export const REVIEW_DIGITS = 9;
const REVIEW_NUMBER = new RegExp(String.raw`^[1-9]\d{0,${REVIEW_DIGITS - 1}}$`);
export const isReviewNumber = (n) => REVIEW_NUMBER.test(String(n));

const CODE = /^[A-Z][A-Za-z0-9-]{0,11}$/;
const ID = /^[a-z][a-z0-9-]{0,39}$/; // plan ids, area ids, reviewers
const BRANCH = /^(?!-)(?!.*\.\.)[A-Za-z0-9._/-]{1,100}$/;
const STEP_LABELS = ['First:', 'Read:', 'Where:', "Don't touch:"];
const STEP_MARK = new RegExp(String.raw`^\(${MARK_NAMES[0]}, step ([^/\s)]+)\/([^\s)]+)\)$`);
const REVIEW_MARK = new RegExp(String.raw`^\(${MARK_NAMES[0]}, review R-(\d+)\)$`);
const REQUEST_LINES = ['ID', 'Type', 'Plan', 'Batches', 'Reviewer', 'Date', 'Version', 'Branch'];
// What a secret looks like: a warning, since the plan and its prompts end up in commits.
const SECRET = /\b(sk-)[A-Za-z0-9_-]{20,}|\b(ghp_)[A-Za-z0-9]{20,}|\b(AKIA)[0-9A-Z]{16}\b|(-----BEGIN)/;
// Characters YAML does not allow unescaped, or (NEL, LS, PS) reads as a line break.
const CONTROL = /[\u0000-\u0008\u000B-\u001F\u007F\u0085\u2028\u2029]/;

// Plain values that YAML 1.1 (still followed by many readers) or 1.2 takes for something other than text: null,
// yes/no, numbers, dates. `1.10` would become 1.1, `no` false, `9:16` the number 556.
const NOT_TEXT = new RegExp(`^(?:${[
  '~|null|Null|NULL',
  '[yYnN]|yes|Yes|YES|no|No|NO|true|True|TRUE|false|False|FALSE|on|On|ON|off|Off|OFF',
  '[-+]?(?:\\d[\\d_]*(?:\\.[\\d_]*)?|\\.\\d[\\d_]*)(?:[eE][-+]?\\d+)?',
  '[-+]?0[bxo][\\da-fA-F_]+',
  '[-+]?\\d[\\d_]*(?::[0-5]?\\d)+(?:\\.[\\d_]*)?',
  '[-+]?\\.(?:inf|Inf|INF)|\\.(?:nan|NaN|NAN)',
  '\\d{4}-\\d\\d?-\\d\\d?(?:[Tt ].*)?',
  '<<|=',
].join('|')})$`);

// The keys of a header and of a batch, in the order the messages list them. `max` is a text of at most that many
// characters; `exempt` marks the keys whose form YAML reads as a number or a date.
const PLAN_KEYS = {
  format: { required: true, exempt: true },
  id: { required: true, form: 'id' },
  title: { required: true, max: 100 },
  status: { required: true, statuses: PLAN_STATUSES },
  description: { max: 200 },
  area: { form: 'area' },
  created: { form: 'date', exempt: true },
  done_when: { max: 300 },
  branch: { form: 'branch' },
  phases: { form: 'block' },
  batches: { form: 'block' },
};
const BATCH_KEYS = {
  code: { required: true, form: 'code' },
  title: { required: true, max: 100 },
  phase: { form: 'code' },
  status: { statuses: BATCH_STATUSES },
  date: { form: 'date', exempt: true },
  version: { form: 'version' },
  after: { form: 'codes' },
  waiting_for: { max: 200 },
  reason: { max: 200 },
};

// ---------- small helpers ----------

/** A piece of file text safe to print: no control or format characters, at most `cap` characters. The two that join or
    keep apart the letters beside them (U+200D, U+200C) stay: an emoji made of several, or a Persian word, is broken without. */
export function shorten(text, cap = 40) {
  const chars = [...String(text).replace(/(?![\u200c\u200d])[\p{Cc}\p{Cf}]/gu, '?')];
  return chars.length > cap ? `${chars.slice(0, cap).join('')}…` : chars.join('');
}

// A problem, or a piece of one: the sentence `code` of the catalogs, filled with `params`.
const say = (code, params = {}) => ({ code, params });
const charLength = (s) => [...s].length;
const blankOrComment = (line) => /^\s*(#|$)/.test(line);
const closed = (batch) => batch.status === 'done' || batch.status === 'dropped';
// A list of batch codes in a message: the first five, then how many more.
const list = (items) => (items.length > 5 ? say('list.more', { items: items.slice(0, 5).join(', '), count: items.length - 5 }) : items.join(', '));
// Who a key belongs to, in the messages: "title of the plan", "status of batch L1".
const OF_PLAN = say('owner.plan');
const subject = (key, owner) => say('subject.key', { key, owner });

function linesOf(text) {
  return String(text).slice(0, READ_LIMIT).replace(/^\uFEFF/, '').split('\n').map((r) => r.replace(/\r$/, ''));
}

function validDate(s) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (!m) return false;
  const d = new Date(Date.UTC(+m[1], m[2] - 1, +m[3]));
  return d.getUTCFullYear() === +m[1] && d.getUTCMonth() === m[2] - 1 && d.getUTCDate() === +m[3];
}
/** Whether a value is a real day written as YYYY-MM-DD, in the years 2000 to 2100. */
export const isDay = (v) => typeof v === 'string' && validDate(v) && v >= '2000' && v < '2101';

// The `#` and `##` headings from line index `from`, outside fenced code blocks, as CommonMark sees them: a `## `
// inside a prompt is text, not a section.
function headingsOf(lines, from) {
  const headings = [];
  let fence = null;
  for (let i = from; i < lines.length; i++) {
    const f = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(lines[i]);
    if (fence) {
      if (f && f[1][0] === fence[0] && f[1].length >= fence.length && f[2].trim() === '') fence = null;
    } else if (f) {
      fence = f[1];
    } else {
      const t = /^(#{1,2}) +(.*?)\s*$/.exec(lines[i]);
      if (t) headings.push({ index: i, level: t[1].length, text: t[2] });
    }
  }
  return headings;
}

// The single ```text block of a section (line indexes from..to-1): the section holds that block and blank lines only.
function textBlock(lines, from, to, section) {
  for (let i = from; i < to; i++) {
    if (lines[i].trim() === '') continue;
    if (!/^```text\s*$/.test(lines[i])) return { error: { line: i + 1, ...say('block.onlyText', { section }) } };
    let j = i + 1;
    while (j < to && !/^```\s*$/.test(lines[j])) j++;
    if (j >= to) return { error: { line: i + 1, ...say('block.unclosed', { section }) } };
    for (let k = j + 1; k < to; k++) {
      if (lines[k].trim() !== '') return { error: { line: k + 1, ...say('block.textAfter', { section }) } };
    }
    return { block: { opening: i, closing: j, lines: lines.slice(i + 1, j) } };
  }
  return { error: { line: from, ...say('block.missing', { section }) } };
}

function secrets(lines) {
  const warnings = [];
  lines.forEach((line, i) => {
    const m = SECRET.exec(line);
    if (m) warnings.push({ line: i + 1, ...say('secret', { prefix: m.slice(1).find(Boolean) }) });
  });
  return warnings;
}

// ---------- values on one line ----------

// Why YAML would not read this plain (unquoted) value as this same text, or null when it would. Inside a batch's
// braces (`inFlow`) brackets and braces are refused too; `exempt` allows a number or a date where that is the form.
// The problems of the kind "contains…" are the ones a line without `key:` may well have as text.
const CONTAINS = ['plain.comment', 'plain.colon', 'plain.brackets'];
function plainProblem(s, inFlow, exempt) {
  if (s === '') return say('plain.empty');
  const c = s[0];
  if (c === '&') return say('plain.anchor');
  if (c === '*') return say('plain.alias');
  if (c === '!') return say('plain.tag');
  if (c === '|' || c === '>') return say('plain.multiline', { char: c });
  if (c === "'") return say('plain.singleQuote');
  if ('@%`#[]{},'.includes(c) || /^[-?:]( |$)/.test(s)) return say('plain.indicator', { char: c });
  if (s.includes(' #')) return say('plain.comment');
  if (/:( |$)/.test(s)) return say('plain.colon');
  if (inFlow && /[[\]{}]/.test(s)) return say('plain.brackets');
  if (!exempt && NOT_TEXT.test(s)) return say('plain.notText');
  return null;
}

// A double-quoted value at s[i]. Only \" and \\ are escapes: YAML's others (\n, \t, \x…) would make text that does
// not look like what is written.
function quoted(s, i) {
  let text = '';
  for (let j = i + 1; j < s.length; j++) {
    if (s[j] === '"') return { value: text, end: j + 1 };
    if (s[j] === '\\') {
      if (s[j + 1] !== '"' && s[j + 1] !== '\\') return { error: say('quoted.badEscape') };
      j++;
    }
    text += s[j];
  }
  return { error: say('quoted.unclosed') };
}

/** A text as a value of a header is written: plain where that reads back as this same text, or in double quotes. `inFlow`:
    inside a batch's braces, where a comma ends a plain value. The text is on one line, with no control characters. */
export function asValue(text, inFlow = false) {
  const plain = !plainProblem(text, inFlow, false) && text[0] !== '"' && !(inFlow && text.includes(','));
  return plain ? text : `"${text.replace(/[\\"]/g, '\\$&')}"`;
}

/** One value inside `{ }` or `[ ]`, from s[i]; it ends at the next comma or at `closing`. */
export function flowValue(s, i, closing, exempt) {
  if (s[i] === '"') return quoted(s, i);
  if (s[i] === '[') return closing === '}' ? flowList(s, i) : { error: say('flow.nestedList') };
  if (s[i] === '{') return { error: say('flow.nestedMap') };
  let j = i;
  while (j < s.length && s[j] !== ',' && s[j] !== closing) j++;
  const text = s.slice(i, j).trim();
  const problem = plainProblem(text, true, exempt);
  return problem ? { error: problem } : { value: text, end: j };
}

// A `[a, b]` list at s[i].
function flowList(s, i) {
  const items = [];
  for (i++; s[i] === ' '; i++);
  if (s[i] === ']') return { value: items, end: i + 1 };
  for (;;) {
    while (s[i] === ' ') i++;
    const v = flowValue(s, i, ']', false);
    if (v.error) return { error: say('flow.item', { problem: v.error }) };
    items.push(v.value);
    for (i = v.end; s[i] === ' '; i++);
    if (s[i] === ',') i++;
    else if (s[i] === ']') return { value: items, end: i + 1 };
    else return { error: say('flow.listUnclosed') };
  }
}

// The value of a top-level key or of a phase: the rest of its line.
function lineValue(rest, exempt) {
  if (rest[0] === '"' || rest[0] === '[') {
    const v = rest[0] === '"' ? quoted(rest, 0) : flowList(rest, 0);
    if (v.error || rest.slice(v.end).trim() === '') return v;
    return { error: say('value.textAfter') };
  }
  if (rest[0] === '{') return { error: say('value.map') };
  const text = rest.trim();
  const problem = plainProblem(text, false, exempt);
  return problem ? { error: problem } : { value: text };
}

// A batch: `{ key: value, … }`, all on its line. `code` is the batch's code as found on the line, or null: then the
// messages speak of "the batch on this line". Returns `{ fields }`, or `{ problem }`.
function batchMap(s, code) {
  const batch = code ? say('name.batch', { batch: code }) : say('name.batchOnThisLine');
  const owner = code ? say('owner.batch', { batch: code }) : say('owner.batchOnThisLine');
  const fail = (problem) => ({ problem });
  const fields = {};
  let i = 1;
  let key = null;
  for (;;) {
    while (s[i] === ' ') i++;
    if (i >= s.length) return fail(say('batch.unclosed', { batch }));
    const m = /^([A-Za-z_][\w-]*): +/.exec(s.slice(i));
    if (!m) return fail(key === null ? say('batch.noKey', { batch }) : say('batch.strayComma', { batch, key }));
    key = m[1];
    i += m[0].length;
    if (key in fields) return fail(say('batch.duplicateKey', { key, batch }));
    if (!(key in BATCH_KEYS)) return fail(say('batch.unknownKey', { key: shorten(key), batch, keys: Object.keys(BATCH_KEYS).join(', ') }));
    const v = flowValue(s, i, '}', BATCH_KEYS[key].exempt);
    if (v.error) return fail(say('value.problem', { subject: subject(key, owner), problem: v.error }));
    fields[key] = v.value;
    for (i = v.end; s[i] === ' '; i++);
    if (s[i] === ',') { i++; continue; }
    if (s[i] === '}') return s.slice(i + 1).trim() === '' ? { fields } : fail(say('batch.textAfter', { batch }));
    if (i >= s.length) return fail(say('batch.unclosed', { batch }));
    return fail(say('value.problem', { subject: subject(key, owner), problem: say('value.textAfter') }));
  }
}

// ---------- the header ----------

/**
 * Reads a plan's header: a `---` block at the very top whose first key is `format:`. Any other top block (GSD's
 * `phase:`, `plan:`…) or none at all is "no method header": `header` is null and the plan is not checked, since it
 * was written before the project adopted the method. Only the form is checked here; the values are checked by
 * checkPlan.
 * @returns {{ header: null | { start, end, fields, lines, phases, batches }, errors }}
 *   fields: the keys' values (strings, lists of strings, `format` a number); lines: the line of each key;
 *   phases: [{ code, title, line }]; batches: [{ line, code, title, … }] with the keys as written (no status = todo);
 *   start and end: the lines of the two `---` (end null when the block does not close).
 */
export function readHeader(text) {
  return readFromLines(linesOf(text));
}

function readFromLines(lines) {
  if (!/^---\s*$/.test(lines[0])) return { header: null, errors: [] };
  let k = 1;
  while (k < lines.length && blankOrComment(lines[k])) k++;
  if (!/^format:( |$)/.test(lines[k] ?? '')) return { header: null, errors: [] };

  const header = { start: 1, end: null, fields: {}, lines: {}, phases: [], batches: [] };
  const errors = [];
  const error = (i, problem) => errors.push({ line: i + 1, ...problem });
  let bytes = 0;
  let block = null; // the key whose indented lines follow: phases, batches, or '' when they continue a line in error
  let indent = null; // YAML wants every line of a block at the same indentation
  let broken = false; // the block's last item was in error: lines indented deeper are its continuation, not news
  for (let i = 1; i < lines.length; i++) {
    const line = lines[i];
    if (/^---\s*$/.test(line)) { header.end = i + 1; break; }
    bytes += Buffer.byteLength(line) + 1;
    if (bytes > HEADER_LIMIT) {
      error(0, say('header.tooLarge', { bytes: HEADER_LIMIT }));
      return { header, errors };
    }
    if (line.includes('\t')) { error(i, say('header.tab')); continue; }
    if (CONTROL.test(line)) { error(i, say('header.control')); continue; }
    if (blankOrComment(line)) continue;

    if (line[0] === ' ' || (block === 'batches' && line[0] === '-')) {
      if (block === '') continue;
      if (block === null) {
        error(i, say('header.multiline'));
        block = '';
        continue;
      }
      const spaces = line.length - line.trimStart().length;
      if (indent === null) indent = spaces;
      if (spaces > indent && broken) continue;
      const before = errors.length;
      if (spaces !== indent) error(i, say('header.indent', { spaces, block, indent }));
      else if (block === 'phases') readPhase(line, i);
      else readBatch(line, i);
      broken = errors.length > before;
      continue;
    }

    // Until this key proves fine, the indented lines under it continue a line already reported.
    block = '';
    indent = null;
    broken = false;
    const m = /^([A-Za-z_][\w-]*):(?: +(.*))?$/.exec(line);
    if (!m) {
      const problem = plainProblem(line, false, true);
      error(i, problem && !CONTAINS.includes(problem.code) ? say('header.lineProblem', { problem }) : say('header.notKeyValue'));
      continue;
    }
    const [, key, rest = ''] = m;
    if (!(key in PLAN_KEYS)) { error(i, say('header.unknownKey', { key: shorten(key), keys: Object.keys(PLAN_KEYS).join(', ') })); continue; }
    if (key in header.lines) { error(i, say('header.duplicateKey', { key, first: header.lines[key] })); continue; }
    header.lines[key] = i + 1;
    if (PLAN_KEYS[key].form === 'block') {
      if (rest.trim() !== '') error(i, say(key === 'phases' ? 'header.phasesInline' : 'header.batchesInline'));
      else block = key;
      continue;
    }
    if (rest.trim() === '') { error(i, say('header.noValue', { key })); continue; }
    const v = lineValue(rest, PLAN_KEYS[key].exempt);
    if (v.error) { error(i, say('value.problem', { subject: subject(key, OF_PLAN), problem: v.error })); continue; }
    // Only a plain scalar becomes a number: a list `["1"]` would pass the test as the text "1", but YAML reads a list.
    const numeric = key === 'format' && typeof v.value === 'string' && rest[0] !== '"' && /^\d+$/.test(v.value);
    header.fields[key] = numeric ? Number(v.value) : v.value;
    block = null;
  }
  // Without its closing line the header swallows the plan's body: what it says about those lines is noise.
  if (header.end === null) return { header, errors: [{ line: 1, ...say('header.unclosed') }] };
  return { header, errors };

  function readPhase(line, i) {
    const m = /^ +([^\s:]+):(?: +(.*))?$/.exec(line);
    if (!m) { error(i, say(line.trimStart()[0] === '-' ? 'phase.dash' : 'phase.form')); return; }
    const [, code, rest = ''] = m;
    if (!CODE.test(code)) { error(i, say('phase.badCode', { value: shorten(code) })); return; }
    if (NOT_TEXT.test(code)) { error(i, say('phase.notText', { phase: code })); return; }
    if (rest.trim() === '') { error(i, say('phase.noTitle', { phase: code })); return; }
    const v = lineValue(rest, false);
    if (v.error) error(i, say('value.problem', { subject: say('subject.phaseTitle', { phase: code }), problem: v.error }));
    else header.phases.push({ code, title: v.value, line: i + 1 });
  }

  function readBatch(line, i) {
    const code = /\bcode: *"?([A-Z][\w-]*)/.exec(line)?.[1] ?? null;
    const m = /^ *-(?: +(.*))?$/.exec(line);
    const rest = m?.[1] ?? '';
    if (rest[0] !== '{') {
      // `- &a { … }` and the like: say what YAML would make of it, not only that the form is wrong
      const indicator = /^[&*!|>]/.test(rest) && plainProblem(rest, false, true);
      const batch = code ? say('name.batch', { batch: code }) : say('name.batchOnThisLine');
      error(i, indicator ? say('batch.problem', { batch, problem: indicator }) : say('batch.form'));
      return;
    }
    if (header.batches.length === MAX_BATCHES) {
      if (!errors.some((e) => e.code === 'header.tooManyBatches')) error(i, say('header.tooManyBatches', { max: MAX_BATCHES }));
      return;
    }
    const { fields, problem } = batchMap(rest, code);
    if (problem) error(i, problem);
    else header.batches.push({ line: i + 1, ...fields });
  }
}

// ---------- the plan ----------

// The problem of one value that is not in its form, or null. `owner` says whose key it is (for the statuses), and
// `about` names the value in the other messages.
function valueProblem(rule, v, about, owner, areas) {
  if (rule.form === 'codes') {
    if (!Array.isArray(v)) return say('value.notCodeList', { subject: about });
    const wrong = v.find((c) => !CODE.test(c));
    return wrong === undefined ? null : say('value.badCodeInList', { subject: about, value: shorten(wrong) });
  }
  if (Array.isArray(v)) return say('value.list', { subject: about });
  if (rule.max) {
    const n = charLength(v);
    if (n === 0) return say('value.empty', { subject: about });
    return n > rule.max ? say('value.tooLong', { subject: about, count: n, max: rule.max }) : null;
  }
  if (rule.statuses) return rule.statuses.includes(v) ? null : say('value.badStatus', { value: shorten(v), owner, statuses: rule.statuses.join(', ') });
  switch (rule.form) {
    case 'id': return ID.test(v) ? null : say('value.badId', { subject: about, value: shorten(v) });
    case 'code': return CODE.test(v) ? null : say('value.badCode', { subject: about, value: shorten(v) });
    case 'date': return validDate(v) ? null : say('value.badDate', { subject: about, value: shorten(v) });
    case 'version': return /^\S{1,40}$/u.test(v) ? null : say('value.badVersion', { subject: about });
    case 'branch': return BRANCH.test(v) ? null : say('value.badBranch', { subject: about, value: shorten(v) });
    case 'area':
      if (!areas) return ID.test(v) ? null : say('value.badAreaId', { subject: about, value: shorten(v) });
      return areas.includes(v) ? null : say('value.unknownArea', { value: shorten(v), areas: areas.join(', ') });
    default: return null;
  }
}

// The cycles of `after`, each found once by a depth-first walk: [[V3, V6, V3], …].
function cycles(byCode) {
  const state = new Map(); // 1 while on the current trail, 2 when done
  const found = [];
  const visit = (code, trail) => {
    state.set(code, 1);
    trail.push(code);
    for (const next of byCode.get(code).after ?? []) {
      if (!byCode.has(next)) continue;
      if (state.get(next) === 1) found.push([...trail.slice(trail.indexOf(next)), next]);
      else if (!state.has(next)) visit(next, trail);
    }
    trail.pop();
    state.set(code, 2);
  };
  for (const code of byCode.keys()) if (!state.has(code)) visit(code, []);
  return found;
}

/**
 * Checks a plan: its header (keys, values, lengths, unique codes, phases and `after` that exist, without cycles,
 * `reason` for dropped batches, an area of the manifest, `done` only with every batch closed) and its `## Next step`.
 * A plan without a method header is not checked: everything comes back empty.
 * @param {string} text      the first 128 KB of the plan
 * @param {object} manifest  the manifest read by readManifest, or null (then any well-formed area id is accepted)
 * @returns {{ header, step: null | { line, text, plan, batch, review }, errors, warnings }}
 */
export function checkPlan(text, manifest = null) {
  const lines = linesOf(text);
  const { header, errors } = readFromLines(lines);
  if (!header) return { header: null, step: null, errors: [], warnings: [] };
  const warnings = secrets(lines);
  // A header that does not read is fixed first: checking what was half read would only add wrong messages.
  if (errors.length) return { header, step: null, errors, warnings };
  const error = (line, problem) => errors.push({ line, ...problem });
  const { fields, batches } = header;
  const areas = manifest ? manifest.areas.map((a) => a.id) : null;

  for (const [key, rule] of Object.entries(PLAN_KEYS)) {
    if (rule.form === 'block') continue;
    if (!(key in fields)) {
      if (rule.required) error(1, say('plan.missingKey', { key }));
      continue;
    }
    const problem = key === 'format' ? (fields.format === 1 ? null : say('plan.format'))
      : valueProblem(rule, fields[key], subject(key, OF_PLAN), OF_PLAN, areas);
    if (problem) error(header.lines[key], problem);
  }

  const phases = new Map();
  for (const p of header.phases) {
    if (phases.has(p.code)) error(p.line, say('phase.duplicate', { phase: p.code, other: phases.get(p.code) }));
    else phases.set(p.code, p.line);
    const problem = valueProblem({ max: 100 }, p.title, say('subject.phaseTitle', { phase: p.code }));
    if (problem) error(p.line, problem);
  }

  const byCode = new Map();
  for (const b of batches) {
    const owner = CODE.test(b.code ?? '') ? say('owner.batch', { batch: String(b.code) }) : say('owner.batchUnnamed');
    for (const [key, rule] of Object.entries(BATCH_KEYS)) {
      if (!(key in b)) {
        if (rule.required) error(b.line, say('batch.missingKey', { key }));
        continue;
      }
      const problem = valueProblem(rule, b[key], subject(key, owner), owner);
      if (problem) error(b.line, problem);
    }
    if (b.code === undefined) continue;
    if (byCode.has(b.code)) error(b.line, say('batch.duplicateCode', { batch: String(b.code), other: byCode.get(b.code).line }));
    else byCode.set(b.code, b);
    if (b.phase !== undefined && !phases.has(b.phase)) error(b.line, say('batch.unknownPhase', { phase: shorten(b.phase), batch: String(b.code) }));
    if (b.status === 'dropped' && b.reason === undefined) error(b.line, say('batch.droppedNoReason', { batch: String(b.code) }));
  }
  for (const b of batches) {
    if (!Array.isArray(b.after)) continue;
    for (const c of b.after) {
      if (CODE.test(c) && !byCode.has(c)) error(b.line, say('batch.unknownAfter', { batch: String(b.code), after: c }));
    }
  }
  for (const cycle of cycles(byCode)) {
    error(byCode.get(cycle[0]).line, say('batch.cycle', { cycle: cycle.join(' → ') }));
  }
  if (fields.status === 'done') {
    const open = batches.filter((b) => !closed(b)).map((b) => b.code);
    if (open.length) error(header.lines.status, say('plan.doneWithOpen', { count: open.length, batches: list(open) }));
  }

  const step = header.end === null ? null : readStep(lines, header, error);
  errors.sort((a, b) => a.line - b.line);
  return { header, step, errors, warnings };
}

// `## Next step`: the first `##` section after the header and the `#` title, holding one ```text block: a line on
// what to do, then First: (optional), Read:, Where:, Don't touch:, and the mark `(zordon-cc, step <plan>/<batch>)`
// of a batch of this plan still open; at most 1000 characters, mark included. After a review's verdict, while its
// findings are applied, the mark is `(zordon-cc, review R-<n>)`, as the review's skill writes the prompt of the next
// finding: the conversation started with it joins the one that asked for the review (see marksOf in the server), so
// it reaches the plan's task all the same. Its number is one the server links (isReviewNumber), and a batch of the
// plan is still open: the findings are applied before their batch closes, and once every batch is closed the section
// is removed, so a review's prompt left there would start a conversation on work already finished.
function readStep(lines, header, error) {
  const headings = headingsOf(lines, header.end);
  const first = headings.find((t) => t.level === 2);
  for (const t of headings) {
    if (t !== first && t.level === 2 && t.text === 'Next step') error(t.index + 1, say('step.notFirst'));
  }
  if (!first || first.text !== 'Next step') return null;
  const end = headings.find((t) => t.index > first.index)?.index ?? lines.length;
  const { block, error: e } = textBlock(lines, first.index + 1, end, '## Next step');
  if (e) { error(e.line, say(e.code, e.params)); return null; }

  const text = block.lines.join('\n');
  const chars = charLength(text);
  if (chars > MAX_STEP) error(block.opening + 1, say('step.tooLong', { count: chars, max: MAX_STEP }));
  const nonEmpty = block.lines.map((r, k) => ({ text: r.trimEnd(), line: block.opening + 2 + k })).filter((r) => r.text !== '');
  const step = { line: first.index + 1, text, plan: null, batch: null, review: null };
  if (nonEmpty.length < 2) {
    error(block.opening + 1, say('step.tooShort'));
    return step;
  }

  const mark = nonEmpty.at(-1);
  const m = STEP_MARK.exec(mark.text), review = REVIEW_MARK.exec(mark.text);
  if (review) {
    step.review = `R-${review[1]}`;
    if (!isReviewNumber(review[1])) error(mark.line, say('step.reviewNumber', { named: shorten(review[1]), digits: REVIEW_DIGITS }));
    else if (header.batches.every(closed)) error(mark.line, say('step.reviewClosed', { review: step.review }));
  } else if (!m) {
    error(mark.line, say('step.noMark', { plan: header.fields.id }));
  } else if (m[1] !== header.fields.id) {
    error(mark.line, say('step.otherPlan', { named: shorten(m[1]), plan: header.fields.id }));
  } else {
    const batch = header.batches.find((b) => b.code === m[2]);
    if (!batch) error(mark.line, say('step.unknownBatch', { batch: shorten(m[2]) }));
    else if (closed(batch)) error(mark.line, say('step.closedBatch', { batch: batch.code, status: batch.status }));
    step.plan = m[1];
    step.batch = m[2];
  }

  const label = (r) => STEP_LABELS.findIndex((x) => r.text === x || r.text.startsWith(`${x} `));
  if (label(nonEmpty[0]) !== -1) error(nonEmpty[0].line, say('step.firstLabel'));
  const seen = new Set();
  let last = -1;
  for (const r of nonEmpty.slice(1, -1)) {
    const e = label(r);
    if (e === -1) { error(r.line, say('step.noLabel')); continue; }
    if (seen.has(e)) { error(r.line, say('step.duplicateLabel', { label: STEP_LABELS[e] })); continue; }
    if (r.text.slice(STEP_LABELS[e].length).trim() === '') error(r.line, say('step.emptyLabel', { label: STEP_LABELS[e] }));
    if (e < last) error(r.line, say('step.order', { before: STEP_LABELS[last], label: STEP_LABELS[e] }));
    seen.add(e);
    last = Math.max(last, e);
  }
  const missing = { 1: 'step.missingRead', 2: 'step.missingWhere', 3: 'step.missingDontTouch' };
  for (const e of [1, 2, 3]) if (!seen.has(e)) error(first.index + 1, say(missing[e]));
  return step;
}

/**
 * The closing check of `method-check --close`: the plan checked whole, the batch `done` with its `date`, and, unless
 * every batch is closed, a `## Next step` that points elsewhere (checkPlan already refuses a step mark on a closed
 * batch, and a review's mark once every batch is closed).
 * @returns {{ errors, warnings, trailer: string | null }}  trailer: the `Batch:` line for the commit, when all is in
 *   order
 */
export function checkClose(text, manifest, code) {
  const { header, step, errors, warnings } = checkPlan(text, manifest);
  if (!header) return { errors: [{ line: null, ...say('close.noHeader') }], warnings, trailer: null };
  // With other errors `step` may be missing only because it was not read: its absence is told on a clean plan.
  const clean = errors.length === 0;
  const qualified = /^([^/]+)\/(.+)$/.exec(code);
  if (qualified && qualified[1] !== header.fields.id) {
    errors.push({ line: null, ...say('close.otherPlan', { batch: shorten(code), plan: header.fields.id }) });
    return { errors, warnings, trailer: null };
  }
  if (qualified) code = qualified[2];
  const batch = header.batches.find((b) => b.code === code);
  if (!batch) {
    errors.push({ line: null, ...say('close.unknownBatch', { batch: shorten(code) }) });
  } else {
    if (batch.status !== 'done') errors.push({ line: batch.line, ...say('close.notDone', { batch: code, status: batch.status ?? 'todo' }) });
    if (batch.date === undefined) errors.push({ line: batch.line, ...say('close.noDate', { batch: code }) });
    const open = header.batches.filter((b) => b !== batch && !closed(b));
    if (open.length && !step && clean) {
      errors.push({ line: null, ...say('close.noStep', { batches: list(open.map((b) => b.code)) }) });
    }
  }
  return { errors, warnings, trailer: errors.length ? null : `Batch: ${header.fields.id}/${code}` };
}

// ---------- the manifest ----------

// The choices a project may write under `options`, each with its levels: those of ../rules/options.json, which holds their
// sentences and which this file does not read (a test keeps the two equal). Who reviews is not here: it is in `reviews`.
export const PROJECT_OPTIONS = {
  commits: ['asked', 'alone'],
  'commit-language': ['english', 'project'],
  comments: ['explained', 'essential'],
  'old-data': ['real', 'test'],
  scale: ['personal', 'large'],
};
const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

const MOST_ERRORS = 100; // of a manifest, told at once: each one looks for its line in the text, and a file can hold thousands
// The line where a piece of text first appears, from the character `from` on: the manifest is JSON, which keeps no lines,
// so the messages point at the line that holds the value at fault.
function lineOf(text, needle, from = 0) {
  const i = text.indexOf(needle, from);
  return i === -1 ? null : text.slice(0, i).split('\n').length;
}

// The problem of a path of the manifest, or null: relative to the project, inside it, with `/`, and in a plan pattern
// `*` only (a piece of a name, never `/`). Judged as fileKind compares it: one `./` at the start, and for the review
// folder one `/` at the end, are taken away there; any other `.` or empty piece would stay and never match a file, so
// the check would be skipped in silence. Such a path is refused, not cleaned up: the manifest says what is meant.
function pathProblem(p, isPattern) {
  if (typeof p !== 'string' || p.trim() === '') return say('path.empty');
  if (p.includes('\\')) return say('path.backslash');
  if (/^(\/|~|[A-Za-z]:)/.test(p)) return say('path.absolute');
  if (p.split('/').includes('..')) return say('path.outside');
  if (CONTROL.test(p) || /[?[\]{}!]/.test(p) || p.includes('**') || (!isPattern && p.includes('*'))) {
    return say(isPattern ? 'path.wildcards' : 'path.notFolder');
  }
  const rest = isPattern ? p.replace(/^\.\//, '') : p.replace(/^\.\//, '').replace(/\/$/, '');
  const names = rest.split('/');
  if (names.every((n) => n === '' || n === '.')) return say(isPattern ? 'path.noFile' : 'path.root');
  const fixed = JSON.stringify(shorten(names.filter((n) => n !== '' && n !== '.').join('/')));
  if (names.includes('.')) return say('path.extraDot', { fixed });
  if (names.includes('')) return say('path.extraSlash', { fixed });
  return null;
}

/**
 * What is wrong in the path of a file of bugs or of proposals, or null: one Markdown file, inside the project as a plan is. The
 * manifest and the project's settings on Zordon's page both ask here.
 */
export function registerProblem(p) {
  // Claude reads those as rules, and what the person types of a bug would become one.
  if (typeof p === 'string' && /(?:^|\/)(?:\.claude\/.*|(?:CLAUDE|CLAUDE\.local|AGENTS))\.md$/i.test(p)) return say('path.rules');
  // Its name goes in the prompts of the conversations, where a line of its own could be read as a mark; and git's own folder is
  // never a place of the project, though Zordon could make a file there.
  const one = typeof p !== 'string' || p.trim() === '' || (/\.md$/i.test(p) && !/[*?[\]{}!]/.test(p) && !CARD_CONTROL.test(p) && !/(?:^|\/)\.git\//i.test(p));
  return one ? pathProblem(p, true) : say('path.oneFile');
}

// A value of the manifest as a message can quote it. Where a text is expected the file can hold any JSON, and of some no text
// can be made: a list too deep, an object with a `toString` of its own. So only a text is copied, and of the rest the kind is said.
const inWords = (v) => (typeof v === 'string' ? shorten(v) : Array.isArray(v) ? '[…]' : isObject(v) ? '{…}' : String(v));

// What is wrong in the six choices of a project, who reviews in `reviews` and the others in `options`: the one place that
// judges them. Each problem says the `choice` it is about, null when it may be any of them: a name that is not known, which a
// newer Zordon may have given to one, or `options` that is not a set of choices. Who reviews written in `options` puts who
// reviews in doubt also with one in its place: which of the two holds is not known. `section` and `needle` lead to the line.
function choiceProblems({ reviews, options }) {
  const problems = [], reviewer = reviews?.reviewer;
  if (reviewer !== undefined && (typeof reviewer !== 'string' || !ID.test(reviewer))) problems.push({ choice: 'reviewer', section: 'reviews', needle: '"reviewer"', ...say('manifest.reviewer') });
  if (options === undefined) return problems;
  if (!isObject(options)) return [...problems, { choice: null, section: 'options', needle: '"options"', ...say('manifest.options') }];
  for (const [id, level] of Object.entries(options)) {
    const at = { section: 'options', needle: JSON.stringify(id) };
    if (id === 'reviewer') problems.push({ choice: id, ...at, ...say('manifest.optionReviewer') });
    else if (!Object.hasOwn(PROJECT_OPTIONS, id)) problems.push({ choice: null, ...at, ...say('manifest.optionUnknown', { key: shorten(id), keys: Object.keys(PROJECT_OPTIONS).join(', ') }) });
    else if (!PROJECT_OPTIONS[id].includes(level)) problems.push({ choice: id, ...at, ...say('manifest.optionLevel', { value: inWords(level), option: id, levels: PROJECT_OPTIONS[id].join(', ') }) });
  }
  return problems;
}

const COMMITS_UNREAD = { level: 'asked', unread: true };

/**
 * What a project chose, from its manifest as readManifest gives it: by option, its level, and the name of who reviews.
 * What it did not choose is not there. A choice that cannot be read, written wrong by hand or by a newer Zordon, is
 * `unread` and has no level: what is written there goes no further, and whoever shows it uses the starting one. Only who
 * commits has one, `asked`, since the starting one lets Claude go ahead; and it is unread also when a problem may be about
 * any choice, unless it is there and known. With null, a manifest that is there and cannot be read, that is all there is to say.
 * The start hook gives these to Claude and the server to the page, so that the two cannot disagree.
 */
export function projectChoices(manifest) {
  if (!manifest) return { commits: { ...COMMITS_UNREAD } };
  const choices = {}, reviewer = manifest.reviews?.reviewer, options = isObject(manifest.options) ? manifest.options : {};
  if (reviewer === 'claude') choices.reviewer = { level: 'agent' };
  else if (reviewer === 'nobody') choices.reviewer = { level: 'nobody' };
  else if (reviewer !== undefined) choices.reviewer = { level: 'named', value: reviewer };
  for (const id of Object.keys(PROJECT_OPTIONS)) if (Object.hasOwn(options, id)) choices[id] = { level: options[id] };
  const wrong = new Set(choiceProblems(manifest).map((p) => p.choice)), anyOfThem = wrong.delete(null);
  for (const id of wrong) choices[id] = { unread: true };
  if (choices.commits ? choices.commits.unread : anyOfThem) choices.commits = { ...COMMITS_UNREAD };
  return choices;
}
/** Whether something in the choices of a manifest cannot be read, also when no choice is `unread` for it. */
export const hasUnknownChoices = (manifest) => choiceProblems(manifest).length > 0;

/**
 * Reads and checks `.claude/method.json`. Only the keys of this version are known: any other key, including ones a
 * later version may add, is an error. One in a choice, who reviews or those of `options`, costs only that choice (see
 * projectChoices): the rest of the manifest holds, or a choice added by a later version would turn the method off for
 * whoever has not updated yet. So a new key that an older version can do without goes inside `options`: anywhere else it
 * turns the method off there.
 * @returns {{ manifest: object | null, errors }}  manifest: the JSON as written, null when it has errors outside its choices
 */
export function readManifest(text) {
  text = String(text);
  let data;
  try {
    data = JSON.parse(text);
  } catch (e) {
    const position = /position (\d+)/.exec(e.message);
    return { manifest: null, errors: [{ line: position ? text.slice(0, +position[1]).split('\n').length : null, ...say('manifest.json') }] };
  }
  const errors = [];
  const error = (needle, problem, section = '') => { if (errors.length < MOST_ERRORS) errors.push({ line: lineOf(text, needle, text.indexOf(section)), ...problem }); };
  if (!isObject(data)) return { manifest: null, errors: [{ line: 1, ...say('manifest.notObject') }] };
  const unknownKeys = (v, allowed, where) => {
    for (const k of Object.keys(v)) if (!allowed.includes(k)) error(`"${k}"`, say('manifest.unknownKey', { key: shorten(k), where, keys: allowed.join(', ') }));
  };

  unknownKeys(data, ['method', 'plans', 'areas_from_paths', 'bugs', 'proposals', 'reviews', 'areas', 'options'], say('where.manifest'));
  if (data.method !== 1) error('"method"', say('manifest.method'));
  if (!Array.isArray(data.plans) || data.plans.length === 0) error('"plans"', say('manifest.plans'));
  else {
    for (const p of data.plans) {
      const problem = pathProblem(p, true);
      if (problem) error(typeof p === 'string' ? JSON.stringify(p) : '"plans"', say('manifest.badPattern', { pattern: JSON.stringify(inWords(p)), problem }));
    }
  }
  if ('areas_from_paths' in data && typeof data.areas_from_paths !== 'boolean') error('"areas_from_paths"', say('manifest.areasFromPaths'));

  if ('reviews' in data) {
    const r = data.reviews;
    if (!isObject(r)) error('"reviews"', say('manifest.reviews'));
    else {
      unknownKeys(r, ['folder', 'from', 'reviewer'], say('where.reviews'));
      const problem = pathProblem(r.folder, false);
      if (problem) error('"folder"', say('manifest.badFolder', { problem }));
      if (typeof r.from !== 'string' || !/^R-\d+$/.test(r.from)) error('"from"', say('manifest.from'));
    }
  }

  const seen = new Set(); // the ids of the areas
  if (!Array.isArray(data.areas) || data.areas.length === 0) error('"areas"', say('manifest.areas'));
  else {
    for (const a of data.areas) {
      if (!isObject(a)) { error('"areas"', say('manifest.areaNotObject')); continue; }
      const where = typeof a.id === 'string' ? JSON.stringify(a.id) : '"areas"';
      const named = typeof a.id === 'string' ? shorten(a.id).trimEnd() : '';
      unknownKeys(a, ['id', 'name', 'app'], named ? say('where.area', { area: named }) : say('where.areaUnnamed'));
      if (typeof a.id !== 'string' || !ID.test(a.id)) error(where, typeof a.id === 'string' ? say('manifest.areaIdValue', { value: shorten(a.id) }) : say('manifest.areaId'));
      else if (seen.has(a.id)) error(where, say('manifest.duplicateArea', { area: a.id }));
      else seen.add(a.id);
      if (typeof a.name !== 'string' || a.name.trim() === '' || charLength(a.name) > 100) error(where, say('manifest.areaName', { area: inWords(a.id ?? '') }));
      if ('app' in a && typeof a.app !== 'boolean') error(where, say('manifest.areaApp', { area: inWords(a.id ?? '') }));
    }
  }

  // Where the bugs and the proposals are. A file is of one thing: named twice, or for both, each of its entries would count
  // twice. The kind nobody names has its usual file. Two names that differ only in capitals are one file on most computers.
  const files = new Set(), usual = { bugs: 'BUGS.md', proposals: 'PROPOSALS.md' };
  for (const key of Object.keys(usual)) if (!Object.hasOwn(data, key)) files.add(usual[key].toLowerCase());
  for (const key of Object.keys(usual)) {
    if (!Object.hasOwn(data, key)) continue;
    const section = `"${key}"`;
    if (!Array.isArray(data[key]) || data[key].length === 0) { error(section, say('manifest.registers', { key })); continue; }
    for (const r of data[key]) {
      if (!isObject(r)) { error(section, say('manifest.registers', { key })); continue; }
      const needle = typeof r.file === 'string' ? JSON.stringify(r.file) : section, problem = registerProblem(r.file);
      const file = problem ? null : r.file.replace(/^\.\//, '').normalize().toLowerCase();
      unknownKeys(r, ['file', 'area'], say('where.register', { key }));
      if (problem) error(needle, say('manifest.badRegister', { key, file: JSON.stringify(inWords(r.file)), problem }), section);
      else if (files.has(file)) error(needle, say('manifest.duplicateRegister', { file: shorten(r.file) }), section);
      else files.add(file);
      if (Object.hasOwn(r, 'area') && !seen.has(r.area)) error('"area"', say('manifest.registerArea', { key, area: inWords(r.area), areas: list([...seen]) }), section);
    }
  }
  const manifest = errors.length ? null : data;
  for (const { choice, section, needle, ...problem } of choiceProblems(data)) error(needle, problem, `"${section}"`);
  return { manifest, errors };
}

// Whether a path matches a plan pattern, where `*` is any piece of a name, none of it too, and never crosses `/`: the one
// reading of a pattern there is, for the checks and for Zordon's server. Since nothing else matches `/`, pattern and path
// are compared name by name between the `/`. Written by hand, not as a RegExp: there a pattern with many `*` that does not
// match tries every way of splitting the name, and can take minutes.
export function matches(pattern, filePath) {
  const pieces = pattern.replace(/^\.\//, '').split('/');
  const names = filePath.split('/');
  return pieces.length === names.length && pieces.every((piece, i) => nameMatches(piece, names[i]));
}

// One name against one piece of the pattern. On a mismatch only the last `*` met takes one more character: what the
// earlier ones could take, it can take too. At most (piece length × name length) steps, match or not.
function nameMatches(piece, name) {
  let i = 0;
  let j = 0;
  let star = -1; // the last `*` met in the piece, and where in the name its match ends
  let end = 0;
  while (j < name.length) {
    if (piece[i] === '*') { star = i++; end = j; }
    else if (piece[i] === name[j]) { i++; j++; }
    else if (star !== -1) { i = star + 1; j = ++end; }
    else return false;
  }
  while (piece[i] === '*') i++;
  return i === piece.length;
}

/**
 * What a file is for the method, from its path relative to the project root (with `/`): the manifest, a plan named
 * by `plans`, a review request numbered from `reviews.from` on, or null for every other file, which is not checked.
 * @returns {null | { kind: 'manifest' | 'plan' } | { kind: 'request', number }}
 */
export function fileKind(relative, manifest) {
  const p = relative.replace(/^\.\//, '');
  if (p === '.claude/method.json') return { kind: 'manifest' };
  // A file named for the bugs or the proposals is no plan, whatever a pattern says: the page says so too.
  if ([manifest.bugs, manifest.proposals].flat().some((x) => x?.file.replace(/^\.\//, '') === p)) return null;
  if (manifest.plans.some((m) => matches(m, p))) return { kind: 'plan' };
  const r = manifest.reviews;
  if (!r) return null;
  const folder = r.folder.replace(/^\.\//, '').replace(/\/+$/, '');
  const m = /^request-R-([1-9]\d*)\.md$/.exec(p.slice(folder.length + 1));
  if (!p.startsWith(`${folder}/`) || !m || Number(m[1]) < Number(r.from.slice(2))) return null;
  return { kind: 'request', number: Number(m[1]) };
}

// ---------- the review request ----------

/**
 * Checks a review request `request-R-<n>.md`. Its header is the lines at the top in the form `Label: value`; a
 * just-booked request (`ID:`, a comment, maybe `Type:`, `Plan:`, `Batches:`) is valid, "being written". Once
 * `## Prompt to paste` holds its block, the request is ready and needs ID, Type, Reviewer and Date, and Plan when
 * Type is plan. `Version` and `Branch` may share a line.
 * @returns {{ request: { number, fields, lines, prompt: string | null }, errors, warnings }}
 */
export function checkRequest(text, number) {
  const lines = linesOf(text);
  const errors = [];
  const error = (line, problem) => errors.push({ line, ...problem });
  const fields = {};
  const fieldLines = {};
  const put = (label, value, line) => {
    if (label in fields) error(line, say('request.duplicateLine', { label, first: fieldLines[label] }));
    else { fields[label] = value; fieldLines[label] = line; }
  };
  for (let i = 0; i < lines.length; i++) {
    const m = /^([A-Z][A-Za-z]*(?: [a-z]+)*):(?: +(.*))?$/.exec(lines[i]);
    if (!m) break;
    const [, label, value = ''] = m;
    if (!REQUEST_LINES.includes(label)) { error(i + 1, say('request.unknownLine', { label: shorten(label), labels: REQUEST_LINES.join(', ') })); continue; }
    const joined = label === 'Version' && /^(.*?)\s+Branch:\s*(.*)$/.exec(value);
    if (joined) { put('Version', joined[1].trim(), i + 1); put('Branch', joined[2].trim(), i + 1); }
    else put(label, value.trim(), i + 1);
  }

  if (fieldLines.ID !== 1) error(1, say('request.firstLine', { number }));
  const rules = {
    ID: (v) => (v === `R-${number}` ? null : say('request.id', { value: shorten(v), number })),
    Type: (v) => (REVIEW_TYPES.includes(v) ? null : say('request.type', { value: shorten(v), types: REVIEW_TYPES.join(', ') })),
    Plan: (v) => (ID.test(v) ? null : say('request.plan', { value: shorten(v) })),
    Batches: (v) => {
      const wrong = v.split(',').map((c) => c.trim()).find((c) => !CODE.test(c));
      return wrong === undefined ? null : say('request.batches', { value: shorten(wrong) });
    },
    Reviewer: (v) => (ID.test(v) ? null : say('request.reviewer', { value: shorten(v) })),
    Date: (v) => {
      const m = /^(\d{4}-\d{2}-\d{2}) (\d{2}):(\d{2})$/.exec(v);
      return m && validDate(m[1]) && +m[2] < 24 && +m[3] < 60 ? null : say('request.date', { value: shorten(v) });
    },
    Version: (v) => (charLength(v) <= 100 ? null : say('request.version')),
    Branch: (v) => (v === '—' || v === '-' || BRANCH.test(v) ? null : say('request.branch', { value: shorten(v) })),
  };
  for (const [label, value] of Object.entries(fields)) {
    const problem = value === '' ? say('request.emptyLine', { label }) : rules[label](value);
    if (problem) error(fieldLines[label], problem);
  }
  if ('Batches' in fields && !('Plan' in fields)) error(fieldLines.Batches, say('request.batchesWithoutPlan'));

  let prompt = null;
  const sections = headingsOf(lines, 0);
  const prompts = sections.filter((t) => t.level === 2 && t.text === 'Prompt to paste');
  if (prompts.length > 1) error(prompts[1].index + 1, say('request.promptTwice'));
  if (prompts.length) {
    const t = prompts[0];
    const end = sections.find((s) => s.index > t.index)?.index ?? lines.length;
    const { block, error: e } = textBlock(lines, t.index + 1, end, '## Prompt to paste');
    if (e) error(e.line, say(e.code, e.params));
    else {
      const nonEmpty = block.lines.map((r, k) => ({ text: r.trimEnd(), line: block.opening + 2 + k })).filter((r) => r.text !== '');
      const last = nonEmpty.at(-1);
      const m = last && REVIEW_MARK.exec(last.text);
      if (!m) error(last?.line ?? block.opening + 1, say('request.noMark', { number }));
      else if (!isReviewNumber(m[1])) error(last.line, say('request.markNumber', { named: shorten(m[1]), digits: REVIEW_DIGITS }));
      else if (m[1] !== String(number)) error(last.line, say('request.otherMark', { named: m[1], number }));
      else if (nonEmpty.length < 2) error(last.line, say('request.noPrompt'));
      else prompt = block.lines.join('\n');
    }
  }
  if (prompt !== null) {
    const needed = ['ID', 'Type', 'Reviewer', 'Date', ...(fields.Type === 'plan' ? ['Plan'] : [])];
    for (const label of needed) {
      if (!(label in fields)) error(1, say('request.missingLine', { label, needed: needed.join(', ') }));
    }
  }
  errors.sort((a, b) => a.line - b.line);
  return { request: { number, fields, lines: fieldLines, prompt }, errors, warnings: secrets(lines) };
}

// ---------- the commit message ----------

/**
 * Checks a commit message: the first line `type(scope): text` with a type of the fixed list; the scope lists areas
 * of the manifest, separated by commas and matched whole and without regard to case (`feat(WEB)` names web), never
 * two `"app": true` areas; a `Batch: <plan>/<batch>` line only among the final trailer lines, after a blank line, not
 * necessarily the last. The message is taken as git commits it with -m or -F: lines that start with `#` are not
 * comments here.
 * @returns {{ type, areas: string[], batches: string[], errors }}
 */
export function checkCommitMessage(text, manifest) {
  const lines = String(text).split('\n').map((r) => r.replace(/\r$/, ''));
  const errors = [];
  const error = (line, problem) => errors.push({ line, ...problem });
  const first = lines.findIndex((r) => r.trim() !== '');
  if (first === -1) return { type: null, areas: [], batches: [], errors: [{ line: null, ...say('commit.empty') }] };

  const m = /^([a-z]+)\(([^()]*)\): \S/.exec(lines[first]);
  const areas = [];
  if (!m) error(first + 1, say('commit.firstLine', { area: manifest.areas[0].id }));
  else {
    if (!COMMIT_TYPES.includes(m[1])) error(first + 1, say('commit.type', { value: shorten(m[1]), types: COMMIT_TYPES.join(', ') }));
    const ids = manifest.areas.map((a) => a.id);
    for (const item of m[2].split(',').map((v) => v.trim())) {
      const area = manifest.areas.find((a) => a.id === item.toLowerCase());
      if (item === '') error(first + 1, say('commit.emptyScope'));
      else if (!area) error(first + 1, say('commit.unknownArea', { value: shorten(item), areas: ids.join(', ') }));
      else if (!areas.includes(area.id)) areas.push(area.id);
    }
    const apps = areas.filter((id) => manifest.areas.find((a) => a.id === id).app);
    if (apps.length > 1) error(first + 1, say('commit.twoApps', { apps: apps.slice(0, -1).join(', '), last: apps.at(-1) }));
  }

  // The trailers are the last paragraph, after a blank line, every line `Key: value`: that is where git and Zordon
  // (`git log --grep='^Batch: '`) look for them.
  let end = lines.length;
  while (end > first && lines[end - 1].trim() === '') end--;
  let tail = end;
  while (tail > first && lines[tail - 1].trim() !== '') tail--;
  const tailValid = tail > first + 1 && lines.slice(tail, end).every((r) => /^[A-Za-z0-9][A-Za-z0-9-]*: \S/.test(r));
  const batches = [];
  lines.forEach((r, i) => {
    if (!/^batch\s*:/i.test(r) || i === first) return;
    if (!/^Batch: [a-z][a-z0-9-]{0,39}\/[A-Z][A-Za-z0-9-]{0,11}$/.test(r)) error(i + 1, say('commit.batchForm'));
    else if (!tailValid || i < tail || i >= end) error(i + 1, say('commit.batchPlace'));
    else batches.push(r.slice('Batch: '.length));
  });
  return { type: m ? m[1] : null, areas, batches, errors };
}

// ---------- the handoff card ----------

// At the end of a job Claude leaves a card with the facts of the task, in a fenced block with the info string
// `handoff`: one line per field, `Label: value`, in this order, each at most once. The labels are fixed English words;
// the values are in the language of Claude's replies. Its words are a model's: every field is checked here, and a field
// that does not pass is left out with its problem, never guessed or cut. The check at the end of an answer and the
// server use this same code, so a card is judged the same way everywhere.
export const CARD_MAX = 1500; // characters of a card, between its fences
export const CARD_FIELDS = [
  { label: 'Title', key: 'title', max: 100 },
  { label: 'Where we are', key: 'where', max: 400 },
  { label: 'Waiting for', key: 'waitingFor', max: 200 },
  { label: 'By', key: 'by', form: 'date' },
  { label: 'Due', key: 'due', form: 'date' },
  // The title of one of the person's goals, at most 300 characters in Zordon, and its id.
  { label: 'Goal', key: 'goal', max: 320, form: 'goal' },
  { label: 'Done when', key: 'doneWhen', max: 300 },
  { label: 'Finished', key: 'finished', form: 'yes' },
];
const CARD_LABELS = CARD_FIELDS.map((f) => f.label).join(', ');
// Problems listed for one card: past these, one more says how many were left out, so that what is shown or kept on
// disk stays bounded whatever the card holds.
const CARD_PROBLEMS = 10;
// Characters a value never holds: control characters, the line breaks YAML and editors see, and the bidirectional
// controls that make text read in another order than it is written. The server reads the cards it keeps with them, and
// its brief takes them out of the goal titles it lists, so that a title copied into `Goal:` passes.
export const CARD_CONTROL = /[\p{Cc}\u2028\u2029\u202A-\u202E\u2066-\u2069]/u;
const GOAL_WITH_ID = /^(.+?) \[([0-9a-f]{8})\]$/; // `<title> [<id>]`, as the brief lists the goals

// The value of one field, or its problem: dates and goals are read into what they mean, and `none` (an explicit
// choice) becomes null, so that a field written as `none` and a field not written stay apart.
function cardValue(field, value) {
  const { label } = field;
  if (value === '') return { problem: say('card.empty', { label }) };
  if (CARD_CONTROL.test(value)) return { problem: say('card.control', { label }) };
  const n = charLength(value);
  if (field.max && n > field.max) return { problem: say('card.tooLong', { label, count: n, max: field.max }) };
  if (field.form === 'date') {
    if (value === 'none') return { value: null };
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return { problem: say('card.dateForm', { label, value: shorten(value) }) };
    const year = Number(value.slice(0, 4));
    if (year < 2000 || year > 2100) return { problem: say('card.dateYear', { label, value }) };
    return validDate(value) ? { value } : { problem: say('card.dateDay', { label, value }) };
  }
  if (field.form === 'goal') {
    if (value === 'none') return { value: null };
    const m = GOAL_WITH_ID.exec(value);
    return { value: m ? { title: m[1], id: m[2] } : { title: value, id: null } };
  }
  if (field.form === 'yes') return value === 'yes' ? { value: true } : { problem: say('card.finished', { value: shorten(value) }) };
  return { value };
}

/**
 * Checks the text of one card, the lines between its fences. Blank lines are skipped. A line with a problem leaves its
 * field out: a field written twice is left out whole (which of the two is meant cannot be told), a field out of order
 * too, and `By:` with no `Waiting for:` that passes, since its date belongs to the wait (reported whatever the value of
 * `By:`). `Finished:` beside a `Waiting for:` line is left out too, whatever the two values: while something waits for
 * the person the work is not finished, so the card keeps the wait. `Where we are:` is the only field every card has.
 * @returns {{ fields: object, errors }}  fields: by key (CARD_FIELDS), only those that pass: text as written; `by` and
 *   `due` a date `YYYY-MM-DD` or null for `none`; `goal` `{ title, id }` (id null when not written) or null for `none`;
 *   `finished` true. errors: `{ line, code, params }`, the line counted from the first line of the card, null for a
 *   fact without a line; at most 10, then one that says how many more.
 */
export function checkCard(text) {
  const lines = String(text).split('\n').map((r) => r.replace(/\r$/, ''));
  const count = charLength(lines.join('\n'));
  if (count > CARD_MAX) return { fields: {}, errors: [{ line: null, ...say('card.tooLarge', { count, max: CARD_MAX }) }] };
  const fields = {};
  const errors = [];
  const error = (line, problem) => errors.push({ line, ...problem });
  const first = new Map(); // the line of each field's first occurrence, by its index in CARD_FIELDS
  let last = -1; // the index of the last field met in order
  lines.forEach((raw, i) => {
    const line = raw.trim();
    if (line === '') return;
    const m = /^([^:]*):(.*)$/.exec(line);
    if (!m) { error(i + 1, say('card.notField')); return; }
    const index = CARD_FIELDS.findIndex((f) => f.label === m[1]);
    if (index === -1) { error(i + 1, say('card.unknownLabel', { label: shorten(m[1]), labels: CARD_LABELS })); return; }
    const field = CARD_FIELDS[index];
    if (first.has(index)) {
      delete fields[field.key];
      error(i + 1, say('card.duplicate', { label: field.label, first: first.get(index) }));
      return;
    }
    first.set(index, i + 1);
    if (index < last) { error(i + 1, say('card.order', { label: field.label, before: CARD_FIELDS[last].label, labels: CARD_LABELS })); return; }
    last = index;
    const v = cardValue(field, m[2].trim());
    if (v.problem) error(i + 1, v.problem);
    else fields[field.key] = v.value;
  });
  // A `By:` line without a wait that passes is reported even when its own value failed: the check at the end of an
  // answer sends Claude back only once, so every problem of the card must reach that one correction.
  const byLine = first.get(CARD_FIELDS.findIndex((f) => f.key === 'by'));
  if (byLine !== undefined && !('waitingFor' in fields)) {
    delete fields.by;
    error(byLine, say('card.byWithoutWait'));
  }
  // The same for Finished beside a wait, which a later card says once the person has answered.
  const finishedLine = first.get(CARD_FIELDS.findIndex((f) => f.key === 'finished'));
  if (finishedLine !== undefined && first.has(CARD_FIELDS.findIndex((f) => f.key === 'waitingFor'))) {
    delete fields.finished;
    error(finishedLine, say('card.finishedWhileWaiting'));
  }
  if (!first.has(CARD_FIELDS.findIndex((f) => f.key === 'where'))) error(null, say('card.missingWhere'));
  errors.sort((a, b) => (a.line ?? Infinity) - (b.line ?? Infinity));
  if (errors.length > CARD_PROBLEMS) {
    const more = errors.length - CARD_PROBLEMS;
    errors.length = CARD_PROBLEMS;
    error(null, say('card.moreProblems', { count: more }));
  }
  return { fields, errors };
}

const WAIT_LABEL = CARD_FIELDS.find((f) => f.key === 'waitingFor').label;
const WAIT_UNREAD = ['card.tooLarge', 'card.unclosed', 'card.moreProblems']; // after these, a wait cannot be told
/**
 * Whether a card checked by checkCard says nothing of the wait: its `Waiting for:` line did not pass, or whether it had
 * one cannot be told, the card being left out whole or its problems cut short. The wait before such a card goes on as it
 * was. A line that is no field, or has another label, is no `Waiting for:`: a card without one does not wait, and ends
 * the wait before it.
 * @param {{ fields: object, errors: Array<{ code, params }> }} card  as checkCard returns it
 */
export function waitUnread({ fields, errors }) {
  return !('waitingFor' in fields) && errors.some((e) => e.params?.label === WAIT_LABEL || WAIT_UNREAD.includes(e.code));
}

// The line that opens a fenced block: its fence after at most three spaces, or after the markers of list items (`- `,
// `1. `, nested ones too). A block opened after a marker belongs to the item, so its lines start at the column of the
// item's text: the lines of an example in a list are indented by that much, and would look like the top of the
// message if the block around them were missed. A closing fence, like an opening one, has at most three spaces before
// it: the block of an item whose text starts further right ends with the item instead, since the lines in between are
// indented by four spaces or more, and such a line never opens a block nor is a card.
const FENCE_OPEN = /^( {0,3}|(?: {0,3}(?:[-*+]|\d{1,9}[.)]) {1,4})+)(`{3,}|~{3,})(.*?)\r?$/;
const FENCE_CLOSE = /^ {0,3}(`{3,}|~{3,})\s*$/;

/**
 * The cards of a message: its fenced blocks with the info string `handoff`, each checked by checkCard. Only blocks at
 * the top of the message count, as Markdown sees them: an example of a card inside another fenced block is text of
 * that block, never a card, and so is a `handoff` block inside a list item. A card's fence starts its line: one
 * indented by one to three spaces could be the top of the message or the text of a list item, and only the second
 * could be an example. A card whose block does not close is left out whole, with its problem: where it ends cannot be
 * told.
 * @param {string} text  the text of one message of Claude
 * @returns {Array<{ line, fields, errors }>}  line: the line of the card's opening fence in the message, from 1
 */
export function readCards(text) {
  const lines = String(text).split('\n');
  const cards = [];
  let fence = null; // the block the scan is in: its fence, and the column its lines start at (past a list marker, or 0)
  let card = null; // the open card: the index of its first line, which is also the line of its fence counted from 1
  for (let i = 0; i < lines.length; i++) {
    // A line that starts before the text of the block's list item ends the item, and the block with it.
    const start = lines[i].search(/\S/);
    if (fence && start !== -1 && start < fence.column) fence = null;
    if (fence) {
      const c = FENCE_CLOSE.exec(lines[i]);
      if (c && c[1][0] === fence.mark[0] && c[1].length >= fence.mark.length) {
        if (card !== null) cards.push({ line: card, ...checkCard(lines.slice(card, i).join('\n')) });
        fence = null;
        card = null;
      }
      continue;
    }
    const f = FENCE_OPEN.exec(lines[i]);
    if (!f || (f[2][0] === '`' && f[3].includes('`'))) continue; // a ``` followed by another ` is code inside a line
    fence = { mark: f[2], column: f[1].trim() === '' ? 0 : f[1].length };
    if (f[1] === '' && f[3].trim().split(/\s/)[0] === 'handoff') card = i + 1;
  }
  if (card !== null) cards.push({ line: card, fields: {}, errors: [{ line: null, ...say('card.unclosed') }] });
  return cards;
}
