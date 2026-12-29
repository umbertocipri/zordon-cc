// The bugs and the proposals of a project, as the page reads them from the server: their words, their order, the entry an
// address names, its text, and the quick notes still to register.

import { el } from './dom.mjs';
import { t } from './words.mjs';
import { projectOf, findTask } from './data.mjs';
import { serverFetch } from './requests.mjs';
import { draw } from './draw.mjs';
import { loadCount, drawnLoad, load } from './load.mjs';

// The bugs and the proposals of a project, each with its words. The registers' own statuses and severities are words of
// the file, in English; the page says them in its language.
export const REGISTERS = {
  bug: { column: 'column.bugs', empty: 'column.bugsEmpty', quick: 'quick.bug', tag: 'tag.bug', unregistered: 'tag.bugToRegister',
    start: 'entry.investigate', register: 'note.registerBug', letter: 'B' },
  proposal: { column: 'column.proposals', empty: 'column.proposalsEmpty', quick: 'quick.proposal', tag: 'tag.proposal',
    unregistered: 'tag.proposalToRegister', start: 'entry.discuss', register: 'note.registerProposal', letter: 'P' },
};
// The number of an entry, in the colour of its kind, wherever it is named; and that of the entry a task was started from, or
// null: a bug under way is still looked for by its number.
export const tag = (kind, x) => el('span', { class: ['tag', kind, x.severity === 'LOW' && 'low'].filter(Boolean).join(' ') }, REGISTERS[kind].letter + x.number);
export const tagOf = (p, { entry }) => entry && tag(entry.kind, p.registers?.[entry.kind]?.rows?.find((x) => x.number === entry.number) ?? entry);
// The same number as plain words, where a task is named inside a sentence or with the mouse; it never ends a line without its name.
export const numbered = ({ entry, label }) => (entry ? REGISTERS[entry.kind].letter + entry.number + '\u00a0' : '') + label;
export const BUG_STATUSES = { 'IN PROGRESS': 'bug.inProgress', OPEN: 'bug.open', 'TO INVESTIGATE': 'bug.toInvestigate' };
export const SEVERITIES = { HIGH: 'severity.high', MEDIUM: 'severity.medium', LOW: 'severity.low' };
// The open bugs in the order of what is nearer to work: in progress, open, to investigate; then the most severe; then by
// number. A row that cannot be read goes last.
const BUG_ORDER = ['IN PROGRESS', 'OPEN', 'TO INVESTIGATE'], SEVERITY_ORDER = ['HIGH', 'MEDIUM', 'LOW'];
const rank = (list, v) => (list.includes(v) ? list.indexOf(v) : list.length);
export const bugOrder = (a, b) => rank(BUG_ORDER, a.status) - rank(BUG_ORDER, b.status) || rank(SEVERITY_ORDER, a.severity) - rank(SEVERITY_ORDER, b.severity)
  || (a.number ?? Infinity) - (b.number ?? Infinity);
// Why Zordon cannot read a register, by its state, and why a register is malformed, by its problem.
const REGISTER_STATES = { missing: 'register.missing', outside: 'register.outside', unreadable: 'register.unreadable', tooBig: 'register.tooBig',
  malformed: 'register.malformed' };
const REGISTER_PROBLEMS = { noOpen: 'register.noOpen', noTable: 'register.noTable', noSections: 'register.noSections' };
export const registerProblem = (register) => t(REGISTER_STATES[register.state] || 'register.unreadable', { file: register.file,
  problem: REGISTER_PROBLEMS[register.problem] ? t(REGISTER_PROBLEMS[register.problem]) : '' });

// ---------- the rows and their addresses ----------

// A row's address is its kind and number. A number two rows share also says which of them it is, in the file's order as
// findRow counts them: `bug:7` the first, `bug:7#1` the second. Its panel is then that row's, and what marks it on the
// page is that row (R-55 E1). A row whose number cannot be read has none.
export function refsOf(kind, rows) {
  const refs = new Map(), seen = new Map();
  for (const x of rows) {
    if (x.number == null) continue;
    const n = seen.get(x.number) || 0;
    seen.set(x.number, n + 1);
    refs.set(x, kind + ':' + x.number + (n ? '#' + n : ''));
  }
  return refs;
}
// The address of a row's panel: the entry's kind and number, or a quick note's task.
export const rowRef = (p, id) => p.id + '|' + id;

// The row a panel's address names (see readRoute): { p, kind, entry, ref } for an entry of a register, by its number,
// { p, kind, note } for a quick note still to register. A row that has become a task since, an entry started or a note
// whose conversation began, opens as that task, { p, f }, so that the panel follows the work; and a note that its
// register now holds, as after Register all, opens as its entry, one entry holding several notes included (R-55 F2).
export function findRow(ref) {
  const i = ref.indexOf('|'), c = ref.indexOf(':', i);
  const p = i > 0 && c > i && projectOf(ref.slice(0, i));
  if (!p) return null;
  const type = ref.slice(i + 1, c), id = ref.slice(c + 1);
  if (type === 'note') {
    for (const kind of Object.keys(REGISTERS)) {
      const note = p.registers?.[kind]?.notes?.find((n) => n.key === id);
      if (note) return { p, kind, note };
    }
    const task = findTask(p.id + '|' + id);
    if (task) return task;
    for (const kind of Object.keys(REGISTERS)) {
      // A row that holds a note has a number no other row shares: only such a row ties one (see tieEntries).
      const entry = p.registers?.[kind]?.rows?.find((x) => x.notes?.some((n) => n.key === id));
      if (entry) return entry.task ? findTask(p.id + '|' + entry.task) : { p, kind, entry, ref: kind + ':' + entry.number };
    }
    return null;
  }
  const m = /^([1-9]\d{0,5})(?:#([1-9]\d{0,2}))?$/.exec(id);
  if (!Object.hasOwn(REGISTERS, type) || !m) return null;
  // Among the rows with that number, in the file's order, the one the address names (see registerColumn).
  const entry = (p.registers?.[type]?.rows || []).filter((x) => x.number === Number(m[1]))[Number(m[2] || 0)];
  if (entry?.task) return findTask(p.id + '|' + entry.task);
  return entry ? { p, kind: type, entry, ref: type + ':' + id } : null;
}

// An entry's text and its own prompt, asked for when its panel opens (GET /api/entry) and kept while it stays open,
// so that the page's refreshes do not read the file again: by project, kind and number, { data } once it came, { error }
// if it was refused, {} while it travels. Opened again, it is asked for again, as the file may have changed. `withLoad`
// is the load of the board asked for along with it (see readBoth), null for an entry asked for alone.
const entryTexts = new Map();
function entryText(p, kind, number, opening) {
  const k = [p.id, kind, number].join('|');
  if (opening || !entryTexts.has(k)) askEntry(p, kind, number, null);
  return entryTexts.get(k);
}
function askEntry(p, kind, number, withLoad) {
  const k = [p.id, kind, number].join('|'), asked = { withLoad };
  entryTexts.set(k, asked);
  const done = (value) => { if (entryTexts.get(k) === asked) { entryTexts.set(k, { ...value, withLoad }); draw(); } };
  serverFetch('/api/entry?' + new URLSearchParams({ project: p.id, kind, number: String(number) }))
    .then(async (r) => { const d = await r.json().catch(() => ({})); if (!r.ok) throw new Error(d.error || t('page.failed')); return d; })
    .then((data) => done({ data }), (err) => done({ error: err.message }));
  return asked;
}
// The entry and the board read again together, when the file has changed since one of them was read: the load that
// starts here is the next one (see load), which the entry remembers.
export function readBoth(p, kind, number) {
  const asked = askEntry(p, kind, number, loadCount + 1);
  load().catch(() => {});
  return asked;
}
// What the board's row and the panel's entry both say. They come from two readings of the file, and differ when it
// changed between them; an entry that did not come (gone, its number now shared, the file no longer readable) differs
// from any row.
const ENTRY_FACTS = ['title', 'status', 'severity', 'found', 'presumed', 'toAssess', 'section', 'problem', 'duplicate', 'ownPrompt', 'promptProblem'];
const disagree = (x, data) => !data.entry || (x.file && x.file !== data.file) || ENTRY_FACTS.some((k) => (x[k] ?? null) !== (data.entry[k] ?? null));
// The entry of a row, as its panel shows it. The row and the entry disagree when the file changed between their readings:
// both are read again, once for each load of the board, so that the panel never waits for a prompt that is gone, nor
// offers a start the server refuses.
export function readEntry(p, kind, x, opening) {
  const got = entryText(p, kind, x.number, opening);
  return got.data && (got.withLoad == null || drawnLoad > got.withLoad) && disagree(x, got.data) ? readBoth(p, kind, x.number) : got;
}

// ---------- a quick note ----------

// Saves what was typed in the field of a column with `save`, which gets the text, and gives what that gives, or null with
// nothing typed. The field goes on while the note travels: the next note can be typed in it, and a redraw draws it again with the text
// sent put back. So once saved, the note leaves only the field drawn now for the same column of the same project, and
// only if it still holds the text sent: anything else in it is a note not sent yet (R-55 H1).
export async function saveNote(p, input, save) {
  const sent = input.value, title = sent.trim();
  if (!title) return null;
  const made = await save(title);
  const field = document.getElementById(input.id);
  if (field?.dataset.draftOf === p.id && field.value === sent) field.value = '';
  await load();
  return made;
}

// Whether Zordon can write a note in its register, or in one of its files where the project has more, by itself (see writable in
// server.mjs): then a click does it, or says why not now. Without git it cannot, and a conversation does it, as before.
export const writesHere = (register) => ['ok', 'busy'].includes(register.write);
// The files of a register a note still to register has to choose among: only where there are more, and Zordon can write in one.
export const filesToChoose = (register) => (register.files?.some(writesHere) ? register.files : null);
// Why a new entry had to stay a note although its file looked ready, by the note's address: only the answer to that write says it
// (see writeEntry in server.mjs), so it is kept until the page is loaded again.
export const notWritten = new Map();
