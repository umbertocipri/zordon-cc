// plugin/method/registers.mjs: the files where a project keeps its bugs and its proposals (see registerPlaces in
// project.mjs), read and checked. Zordon's server reads them for its page with the functions of the first part, and the
// check hook and method-check judge them with checkRegister, which rests on the same functions: a row the check lets
// through is one the page can read.
//
// The rules are those a file of either kind gives at its top when Zordon makes it. A bug has a row in the table under `## Open`,
// or under `## Closed` once it is closed, and an entry `## B<n> — <title> — <status>`, which say the same. A proposal is an
// entry `### P<n> — <title>`, or `### <n>. <title>`, under `## To build` or `## To verify`, with what and why. The fixed
// words are the same in every language; everything else is the project's.
//
// Pure functions over text, as format.mjs, whose form of a problem they use: { line, code, params }, and never a sentence.

import { MARK_NAMES, MAX_STEP, isDay, shorten } from './format.mjs';

// ---------- reading ----------

export const ENTRY_TITLE_MAX = 200; // characters of a title as shown
export const shownTitle = (text) => shorten(text, ENTRY_TITLE_MAX);
export const ENTRY_NUMBER = /^[1-9]\d{0,5}$/;
export const ENTRY_MAX = 999_999; // the highest it lets through
const OPEN_STATUSES = ['TO INVESTIGATE', 'OPEN', 'IN PROGRESS'];
const CLOSED_STATUSES = ['DONE', 'NOT A BUG'];

// The lines of a Markdown text, each with whether it belongs to a fenced block, where headings and tables are examples
// and not the register's own. A fence opens after at most three spaces, with three or more ` or ~, and closes with the
// same character, at least as many, alone on its line; a ``` followed by another ` is code inside a line. A block that
// never closes runs to the end of the text, as Markdown reads it.
export function markdownLines(text) {
  let fence = null;
  return text.split(/\r?\n/).map((line) => {
    const f = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line);
    if (fence) {
      if (f && f[1][0] === fence[0] && f[1].length >= fence.length && f[2].trim() === '') { fence = null; return { line, fenced: true, closes: true }; }
      return { line, fenced: true };
    }
    if (f && !(f[1][0] === '`' && f[2].includes('`'))) { fence = f[1]; return { line, fenced: true, opens: f[2].trim() }; }
    return { line, fenced: false };
  });
}
// The heading a line is, outside fenced blocks: { level, text }, or null. Its text goes to the last character that is no space, found
// from the end of the line: looked for from its start, a line with many spaces inside would take the square of their number.
export const headingOf = ({ line, fenced }) => {
  const h = !fenced && /^ {0,3}(#{1,6})[ \t]+(.*[^ \t])?[ \t]*$/.exec(line);
  return h ? { level: h[1].length, text: h[2] ?? '' } : null;
};
// The cells of a table row, a `\|` inside a cell read as `|`; null for a line that is no row.
export function cellsOf({ line, fenced }) {
  const t = line.trim();
  if (fenced || !t.startsWith('|')) return null;
  return t.slice(1).replace(/(?<!\\)\|$/, '').split(/(?<!\\)\|/).map((c) => c.trim().replaceAll('\\|', '|'));
}
// Where the section opened at line `from` ends: at the next heading of its level or above, outside fenced blocks. The
// search starts below the heading, not at the top of the file: reading every section of a register then goes over its
// lines once, and not over all those above each section again (R-55 G1).
export const sectionEnd = (lines, from, level) => {
  for (let i = from + 1; i < lines.length; i++) if ((headingOf(lines[i])?.level ?? 7) <= level) return i;
  return lines.length;
};

// A status as a row and the title of an entry write it, with what follows it. Former statuses struck through
// (~~**TO INVESTIGATE**~~) are history and skipped.
const withoutHistory = (text) => text.replace(/~~.*?~~/g, '').replace(/\s+/g, ' ').trim();
const statusOf = (text) => /^\*\*([A-Z][A-Z ]*[A-Z])\*\*(.*)$/.exec(withoutHistory(text));

// One row of the index of the open bugs, `| B14 | title | 2026-12-10 | **OPEN**, LOW |`, as { number, title, found,
// status, severity, presumed }. A row that cannot be read keeps what can be and says why in `problem`: cells (not four),
// number, title, found (not a day), status (not one of the method's), closed (a closed status in the index of the open
// ones), severity. One to investigate with no severity at all has nothing wrong: nobody has judged it yet, as one just
// written from the page, and `toAssess` says so.
export function bugRow(cells) {
  const [number, title = '', found = '', status = ''] = cells;
  const n = /^B([1-9]\d{0,5})$/.exec(number);
  const s = statusOf(status);
  const sev = s && /^,\s*(HIGH|MEDIUM|LOW)(\s+presumed)?$/.exec(s[2].trim());
  const unjudged = s?.[1] === 'TO INVESTIGATE' && !s[2].trim();
  const row = { number: n ? Number(n[1]) : null, title: shownTitle(title), found: isDay(found) ? found : null,
    status: s ? s[1] : null, severity: sev ? sev[1] : null, presumed: Boolean(sev?.[2]) };
  const problem = cells.length !== 4 ? 'cells' : !n ? 'number' : !title ? 'title' : !row.found ? 'found'
    : CLOSED_STATUSES.includes(row.status) ? 'closed' : !OPEN_STATUSES.includes(row.status) ? 'status' : !sev && !unjudged ? 'severity' : null;
  return problem ? { ...row, problem } : unjudged ? { ...row, toAssess: true } : row;
}

// Whether a table of bugs begins at a line: its header, and below it the line of dashes.
const isHeader = (lines, at) => cellsOf(lines[at])?.join('|').toLowerCase() === '#|what|found|status' && Boolean(cellsOf(lines[at + 1] ?? { line: '', fenced: true })?.every((c) => /^:?-+:?$/.test(c)));

// The table of bugs under `## <section>`: { rows, first, end }, the cells of each row, the line of the first one and the
// line after the last; or { problem }: noSection, or noTable when it does not begin with the header
// `| # | what | found | status |`. Its rows go up to the first line that is no row.
export function tableUnder(lines, section) {
  const from = lines.findIndex((l) => { const h = headingOf(l); return h?.level === 2 && h.text === section; });
  if (from === -1) return { problem: 'noSection' };
  const end = sectionEnd(lines, from, 2);
  const at = lines.findIndex((l, i) => i > from && i < end && cellsOf(l));
  if (at === -1 || !isHeader(lines, at)) return { problem: 'noTable' };
  const rows = [];
  let i = at + 2;
  for (let cells; i < end && (cells = cellsOf(lines[i])); i++) rows.push(cells);
  return { rows, first: at + 2, end: i };
}

// The two sections of the proposals file, by heading. A Map, which answers only for these two names: an object would
// answer for `constructor` too, and for every name it inherits (R-55 G2).
export const PROPOSAL_SECTIONS = new Map([['To build', 'build'], ['To verify', 'verify']]);
// The number and the title in the heading of a proposal, in either form, `P29 — Title` or `29. Title`; number null for any
// other heading, whose title is then the heading itself.
export function proposalNamed(text) {
  const m = /^(\d{1,6})\.[ \t]+(\S.*)$/.exec(text) || /^P(\d{1,6})[ \t]+—[ \t]+(\S.*)$/.exec(text);
  return { number: m && ENTRY_NUMBER.test(m[1]) ? Number(m[1]) : null, title: m ? m[2] : text };
}

// The proposals as the page reads them: the `###` headings under one of the two sections, in the file's order, each { at, end, text, number,
// title, section }, `end` being the line after its last; with the sections the file has. A heading of level one or two ends a section.
export function proposalsIn(lines) {
  const entries = [], sections = new Set();
  let section;
  lines.forEach((l, at) => {
    const h = headingOf(l);
    if (h?.level <= 2) {
      section = h.level === 2 ? PROPOSAL_SECTIONS.get(h.text) : undefined;
      if (section) sections.add(h.text);
    } else if (h?.level === 3 && section) entries.push({ at, end: sectionEnd(lines, at, 3), text: h.text, ...proposalNamed(h.text), section });
  });
  return { entries, sections };
}

// A proposal's own prompt: the ```text block right below its `**Next step:**` line, at most MAX_STEP characters as the
// method writes it, whose last line is a chain mark. `keyOf` reads a mark: the key of what it names, which begins with
// `chain:` for a chain, or null. { prompt, chain } when it is one, chain being that mark's key; { problem } when the entry
// has a next step that is not (noBlock, tooLong, noMark, notChain: a step or review mark, which names other work); neither
// when the entry has no next step.
export function ownPrompt(lines, keyOf) {
  const at = lines.findIndex((l) => !l.fenced && l.line.trim() === '**Next step:**');
  if (at === -1) return { prompt: null, problem: lines.some((l) => !l.fenced && l.line.trim().startsWith('**Next step:**')) ? 'noBlock' : null };
  const open = lines.findIndex((l, i) => i > at && l.line.trim() !== '');
  const close = open === -1 ? -1 : lines.findIndex((l, i) => i > open && l.closes);
  if (open === -1 || lines[open].opens !== 'text' || close === -1) return { prompt: null, problem: 'noBlock' };
  const text = lines.slice(open + 1, close).map((l) => l.line).join('\n').trim();
  if ([...text].length > MAX_STEP) return { prompt: null, problem: 'tooLong' };
  const key = keyOf(text.split('\n').at(-1).trim());
  return key?.startsWith('chain:') ? { prompt: text, chain: key, problem: null } : { prompt: null, problem: key ? 'notChain' : 'noMark' };
}

// ---------- the numbers ----------

// The highest number an entry has among some lines, closed ones included, in the headings and in the tables of the bugs: 0 for none.
export const ENTRY_HEADING = { bug: /^B([1-9]\d{0,5})[ \t]+—/, proposal: /^(?:P(\d{1,6})[ \t]+—|(\d{1,6})\.[ \t])/ };
const highestOn = (lines, kind) => lines.reduce((highest, l) => {
  const h = headingOf(l), found = h ? ENTRY_HEADING[kind].exec(h.text) : kind === 'bug' ? /^B([1-9]\d{0,5})$/.exec(cellsOf(l)?.[0] ?? '') : null;
  return found ? Math.max(highest, Number(found[1] ?? found[2])) : highest;
}, 0);
export const highestNumber = (text, kind) => highestOn(markdownLines(text), kind);
/** The numbers of the entries the page shows of a file: the open bugs, or the proposals. In two files of a project one of them would
    name two things. A closed bug is not among them: two lists that each began from B1 would be all wrong for good. */
export function openNumbers(kind, text) {
  const lines = markdownLines(text), numbers = kind === 'bug' ? (tableUnder(lines, 'Open').rows ?? []).map((cells) => bugRow(cells).number) : proposalsIn(lines).entries.map((e) => e.number);
  return new Set(numbers.filter((n) => n !== null));
}

// A proposal leaves its file once it is built, so its number is only in the file's past. What to ask git for it, the file's
// name to follow, and the highest number in the answer: null when that is not the whole past. `cut` is what git keeps in
// `shallow`, the commits where a copy made without its past, as with `git clone --depth`, is cut: when one of them has the
// file, what it was before is not here. Taken for 0, a silence would give again a number already used.
// Every line a commit put in or took out is read as the file's own lines are, but for the blocks of code, which cannot be told
// from a piece of a file: an example there leaves some numbers unused, and no more. Those put in count too, since git does not
// tell what a merge took out. The options are against the person's own settings of git, which can colour the lines, or hide those of
// a file they say is not text.
export const PAST = ['log', '--follow', '--format=%H', '--unified=0', '-p', '--no-color', '--text', '--no-textconv', '--'];
export function highestInPast(said, cut) {
  const lines = said.split(/\r?\n/), cuts = new Set(cut.split('\n').filter(Boolean));
  return lines.some((line) => cuts.has(line)) ? null : highestOn(lines.map((line) => ({ line: line.slice(1), fenced: false })), 'proposal');
}

// ---------- the check ----------
//
// The page passes over what it does not recognise, and there an entry disappears with nobody told. So the check tells what is out of form in
// the entries the page reads, and the lines with the look of an entry that it does not read. Whose fault a problem is it never says, and it
// stops no edit: in a file of free text an entry can change number, title and place at once, and nothing tells for certain which one it was
// before. Claude knows what it has just written. A problem marked `doubt` is a line that may be an entry in the wrong place, or something
// else: it is said as a question.

const SECTIONS = ['Open', 'Closed'];
const HAS_NUMBER = /^B([1-9]\d{0,5})$/;
// What a bug's entry says at least, as its file asks, and a proposal's.
const BUG_LABELS = ['**Found on**', '**What I saw.**', '**Where.**', '**Pre-existing:**'];
const PROPOSAL_LABELS = ['**What:**', '**Why:**'];
// What follows a label in an entry, or null when it is not there. A label is in bold and begins a line, or comes after the end of a
// sentence, since two can share a line; one of a bug can say more after a comma: `**Where.**`, `**Where, deduced.**`. One quoted as
// `code`, or in the middle of a sentence, also after a dash, is not one; and one with nothing after it, on its line or below, is still to be written.
const FIELDS = new Map([...BUG_LABELS, ...PROPOSAL_LABELS].map((label) => [label,
  new RegExp(String.raw`(?:^\s*|[^\p{L}\p{N}\s,(—–-]\s+)\*\*${label.replace(/^\*\*|[.:]?\*\*$/g, '')}(?:[.:]${BUG_LABELS.includes(label) ? '|,[^*]*' : ''})?\*\*(.*)$`, 'u')]));
const LABEL = /^\s*\*\*(?:Found on|What I saw|Where|Pre-existing|What|Why|Next step)(?:[.:]|,[^*]*)?\*\*/;
function fieldIn(label, lines) {
  for (const [i, { line, fenced }] of lines.entries()) {
    const m = !fenced && line.includes('**') && FIELDS.get(label).exec(line.replace(/`[^`]*`/g, '``'));
    if (!m) continue;
    const said = m[1].trim() ? m[1] : lines.slice(i + 1).find((l) => l.line.trim())?.line;
    if (said && !LABEL.test(said)) return m[1];
  }
  return null;
}
// The sentence of each problem the first part names, in the catalogs: written whole, so that a search for one finds it.
const ROW_CODES = { cells: 'bugs.cells', number: 'bugs.number', title: 'bugs.title', found: 'bugs.found', status: 'bugs.status',
  closed: 'bugs.closed', open: 'bugs.open', severity: 'bugs.severity', when: 'bugs.when', maybeWhen: 'bugs.maybeWhen' };
const PROMPT_CODES = { noBlock: 'proposals.noBlock', tooLong: 'proposals.tooLong', noMark: 'proposals.noMark', notChain: 'proposals.notChain' };
// A mark as the method writes it today, with the product's own name: a chain's key, `other` for a mark that names other work, or
// null. The name of a chain ends with a day, or it ties the conversation to nothing.
const CHAIN = new RegExp(String.raw`^\(${MARK_NAMES[0]}, chain [a-z0-9][a-z0-9-]{0,30}-(\d{4})(\d{2})(\d{2})\)$`);
const OTHER_MARK = new RegExp(String.raw`^\(${MARK_NAMES[0]}, (?:step|review|task) [^()]+\)$`);
function markKey(line) {
  const m = CHAIN.exec(line);
  return m && isDay(m.slice(1).join('-')) ? 'chain:' : OTHER_MARK.test(line) ? 'other' : null;
}

// What the title of an entry looks like in a line where it is not one: behind other signs, in a block of code, with a few signs between its
// # and its number. One # inside a sentence names something else, as an issue. Without any #, only the very words of a title the page read
// until now say what the line was (see `isBare`).
const TITLE_LIKE = { bug: /(?:^[^\p{L}\p{N}#]*#|##)[^\p{L}\p{N}]{0,8}(B([1-9]\d{0,5})[ \t]*[—–-].*)/u,
  proposal: /(?:^[^\p{L}\p{N}#]*#|##)[^\p{L}\p{N}]{0,8}(P([1-9]\d{0,5})[ \t]*[—–:-].*)|(?<!#)###[^\p{L}\p{N}#]{1,8}(([1-9]\d{0,5})\.[ \t]+\S.*)/u };
const BARE_TITLE = { bug: /(?<![\p{L}\p{N}])(B([1-9]\d{0,5})[ \t]+—.*)/u, proposal: /(?<![\p{L}\p{N}])(P([1-9]\d{0,5})[ \t]+—.*)|(?<![\p{L}\p{N}.])(([1-9]\d{0,5})\.[ \t]+\S.*)/u };
const LONGEST_TITLE = 2000; // characters of a line where one is looked for
const numberIn = (name) => Number(/\d+/.exec(name)[0]);

/**
 * Checks the text of a register, `bug` or `proposal`.
 * @returns {{ inForm, readable, errors, read: Map<string, string>, unread, lines, kind }}
 *   inForm: whether the text has the signs of a register of Zordon's, without which it is a list of somebody else's; readable: whether
 *   the page can read it; read: what is in its place, by name, `B2` or `P2` for an entry, with its title, and `B2 row` for a row; unread:
 *   the lines with the look of one that are not in their place, each { name, words, isBare, isStep, isQuoted, error }, the error being what to
 *   say of it: isBare, without any #; isStep, `#### 2. Something`; isQuoted, in a block of code. The last three are something else, as a rule.
 *   Each of `errors` is { line, code, params, id, to?, doubt?, because? }. For sinceEdit: `id` tells the same problem in two texts, and holds
 *   the words it was found in, those of the whole entry down to line `to` when it is the entry that makes it wrong: an entry somebody touched
 *   is told again; `because`, the id of another problem that explains this one, and is enough to say.
 */
export function checkRegister(kind, text, elsewhere = new Map()) {
  const lines = markdownLines(text), errors = [], read = new Map(), unread = [], placed = new Set(), told = new Set();
  // A block of code that never closes hides the rest of the file: what seems to be missing may be in there, and the block says it.
  const opened = lines.findLastIndex((l) => l.opens !== undefined), isOpen = opened !== -1 && !lines.slice(opened).some((l) => l.closes);
  let fence;
  const wordsOf = (at, to = at + 1) => // spaces at the end of a line and empty lines are not words
     lines.slice(at, to).map((l) => l.line.trimEnd()).filter(Boolean).join('\n');
  const say = (at, code, params, key, more) => {
    const id = JSON.stringify([code, ...key, ...(at === null ? [] : [wordsOf(at, more?.to)])]);
    errors.push({ line: at === null ? null : at + 1, code, params, id, ...(fence && more?.to > opened && { because: fence }), ...more });
    return id;
  };
  const see = (at, name, words) => { placed.add(at); if (!read.has(name)) read.set(name, words); };
  // A line that is not in its place. One not told here is kept for the edit that takes an entry out of its place (see sinceEdit).
  const miss = (at, name, words, code, params, { isTold = true, isBare = false, isStep = false, ...more } = {}) => {
    const error = { line: at + 1, code, params, id: JSON.stringify(['unread', name, lines[at].line.trim()]), ...more };
    unread.push({ name, words, isBare, isStep, isQuoted: lines[at].fenced && !more.because, error });
    placed.add(at);
    if (isTold) { errors.push(error); told.add(name); }
    return error.id;
  };
  if (isOpen) fence = say(opened, 'register.fence', {}, []);
  // `elsewhere`: the numbers open in the other files of its kind, each with its file: they are one series.
  const sayElsewhere = (at, entry, number) => { if (elsewhere.has(number)) say(at, 'register.inTwo', { entry, other: elsewhere.get(number) }, [entry, elsewhere.get(number)]); };
  const form = (kind === 'bug' ? checkBugs : checkProposals)(lines, { say, see, miss, read, unread, fence, sayElsewhere });
  const [letter, marks] = kind === 'bug' ? ['B', '##'] : ['P', '###'];
  lines.forEach(({ line }, at) => {
    if (placed.has(at) || line.length > LONGEST_TITLE) return;
    const plain = line.replace(/`[^`]*`/g, '``'), like = TITLE_LIKE[kind].exec(plain), m = like ?? BARE_TITLE[kind].exec(plain);
    if (!m) return;
    const entry = letter + (m[2] ?? m[4]), because = isOpen && at > opened ? fence : undefined;
    miss(at, entry, (m[1] ?? m[3]).trim(), 'register.maybeATitle', { entry, marks }, { doubt: true, because, isBare: !like, isTold: Boolean(like) && !read.has(entry) && !told.has(entry) });
  });
  errors.sort((a, b) => a.line - b.line);
  return { ...form, errors, read, unread, lines, kind };
}

// A number two entries have. With the same title they are one entry on the move, copied to its new place and not yet taken away from the old.
const sayTwice = (say, at, other, entry, isCopy) => say(at, isCopy ? 'register.copied' : 'register.twice', { entry, other: other + 1 }, [entry]);

function checkBugs(lines, { say, see, miss, read, unread, fence, sayElsewhere }) {
  const tables = new Map(SECTIONS.map((section) => [section, tableUnder(lines, section)])), rows = new Map(), entries = new Map(), ofTables = new Set();
  const placeOf = (status, section) => (CLOSED_STATUSES.includes(status) ? 'Closed' : OPEN_STATUSES.includes(status) ? 'Open' : section);
  const inTable = (section) => new Set(tables.get(section).rows?.map((cells) => cells[0])), [inOpen, inClosed] = SECTIONS.map(inTable);
  const broken = new Map(); // the sections whose table cannot be read, each with the id of the problem that says so
  for (const [section, { problem }] of tables) {
    if (problem) broken.set(section, say(null, problem === 'noSection' ? 'register.noSection' : 'bugs.noTable', { section }, [section], { because: fence }));
  }
  for (const [section, { rows: found = [], first }] of tables) {
    found.forEach((cells, i) => {
      const at = first + i, { number, status, found: day } = bugRow(cells), name = shorten(cells[0]);
      ofTables.add(at);
      const isTwice = inOpen.has(cells[0]) && inClosed.has(cells[0]); // which of the two stays is said once, by the second
      for (const why of rowProblems(section, cells)) if (!isTwice || (why !== 'open' && why !== 'closed')) sayOfRow(say, at, section, cells, why, status);
      if (number === null) return;
      const other = rows.get(number);
      if (other) { say(at, other.section === section ? 'register.twice' : 'bugs.moving', { entry: name, other: other.at + 1 }, [name]); return; }
      rows.set(number, { at, section, isWhole: cells.length === 4, title: withoutHistory(cells[1] ?? ''), status: withoutHistory(cells[3] ?? ''), found: day });
      see(at, `${name} row`, lines[at].line.trim());
      if (section === 'Open') sayElsewhere(at, name, number);
    });
  }

  // The entries, and what is out of its place: a table ends at its first line that is no row, for the page as for Markdown.
  const sections = new Map(), apart = [];
  let section = null, because;
  lines.forEach((l, at) => {
    const h = headingOf(l);
    if (h?.level <= 2) {
      section = h.level === 2 && SECTIONS.includes(h.text) ? h.text : null;
      because = broken.get(section);
      if (sections.has(section)) because = say(at, 'register.sectionTwice', { section, other: sections.get(section) + 1, last: tables.get(section).end ?? sections.get(section) + 1 }, [section]);
      else if (section) sections.set(section, at);
    }
    const title = h && /^B([1-9]\d{0,5})(?!\w)/.exec(h.text), row = !h && !ofTables.has(at) && HAS_NUMBER.exec(cellsOf(l)?.[0] ?? '');
    if (title && h.level === 2) checkBugEntry(lines, at, h.text, title[0], entries, { say, see, miss });
    else if (title && /^B\d+[ \t]*[—–-]/.test(h.text)) apart.push(() => {
      // Certain only of a bug that has its row and no entry: of any other the heading may only speak.
      const number = Number(title[1]), isKnown = entries.has(number), isEntry = rows.has(number) && !isKnown;
      miss(at, title[0], h.text, isEntry ? 'bugs.level' : 'register.maybeATitle', isEntry ? { entry: title[0], count: h.level } : { entry: title[0], marks: '##' }, { isTold: !isKnown, doubt: !isEntry });
    });
    if (!row) return;
    const name = `${row[0]} row`, words = l.line.trim();
    const place = section && placeOf(bugRow(cellsOf(l)).status, section);
    if (section && (because || broken.has(place))) miss(at, name, words, 'bugs.rowUnread', { entry: row[0] }, { because: because ?? broken.get(place), isTold: !read.has(name) });
    else if (section) miss(at, name, words, 'bugs.rowOutside', { entry: row[0], section: place, last: tables.get(place).end });
    else apart.push((hasRow) => miss(at, name, words, 'bugs.rowElsewhere', { entry: row[0] }, { doubt: true, because: [...broken.values()][0], isTold: cellsOf(l).length === 4 && !hasRow.has(name) }));
  });
  // A heading or a table elsewhere that speaks of a bug is told only when that bug is not in its place.
  const hasRow = new Set([...read.keys(), ...unread.map((u) => u.name)]);
  for (const look of apart) look(hasRow);
  const missed = new Set(unread.map((u) => u.name));

  for (const [number, entry] of entries) {
    const row = rows.get(number), name = `B${number}`;
    if (!row) {
      if (!missed.has(`${name} row`)) say(entry.at, 'bugs.noRow', { entry: name }, [name], { because: fence ?? broken.get(placeOf(statusOf(entry.status)?.[1], 'Open')) });
      continue;
    }
    if (entry.found && row.found && entry.found !== row.found) say(entry.at, 'bugs.foundDiffers', { entry: name, here: entry.found, there: row.found, other: row.at + 1 }, [name, entry.found, row.found]);
    if (!row.isWhole || !entry.isWritten) continue;
    for (const [what, code] of [['title', 'bugs.titleDiffers'], ['status', 'bugs.statusDiffers']]) {
      if (row[what] !== entry[what]) say(entry.at, code, { entry: name, here: shorten(entry[what], 80), there: shorten(row[what], 80), other: row.at + 1 }, [name, entry[what], row[what]]);
    }
  }
  for (const [number, { at }] of rows) if (!entries.has(number) && !missed.has(`B${number}`)) say(at, 'bugs.noEntry', { entry: `B${number}` }, [`B${number}`], { because: fence });
  return { inForm: lines.some((l, at) => isHeader(lines, at)), readable: !broken.has('Open') };
}

function checkBugEntry(lines, at, heading, name, entries, { say, see, miss }) {
  const text = withoutHistory(heading), dash = text.lastIndexOf(' — **'), start = `${name} — `, isWritten = text.startsWith(start) && dash > start.length;
  if (ENTRY_HEADING.bug.test(heading)) see(at, name, heading);
  else miss(at, name, heading, 'bugs.entryForm', { entry: name });
  if (!isWritten && ENTRY_HEADING.bug.test(heading)) say(at, 'bugs.entryForm', { entry: name }, [heading]);
  const to = sectionEnd(lines, at, 2), said = lines.slice(at + 1, to);
  for (const label of BUG_LABELS) if (fieldIn(label, said) === null) say(at, 'bugs.noLabel', { entry: name, labels: label }, [heading, label], { to });
  const day = fieldIn('**Found on**', said), found = /^[ \t]*(\d{4}-\d{2}-\d{2})(?![\p{L}\p{M}\p{N}_-])/u.exec(day ?? '')?.[1];
  if (day !== null && !isDay(found)) say(at, 'bugs.entryDay', { entry: name, value: shorten(day.trim(), 40) }, [heading, day], { to });
  const number = numberIn(name), other = entries.get(number), title = text.slice(start.length, dash);
  if (other) sayTwice(say, at, other.at, name, isWritten && other.isWritten && other.title === title);
  else entries.set(number, { at, isWritten, title, status: text.slice(dash + 3), found: isDay(found) ? found : null });
}

// All that is wrong in a row, where bugRow says the first thing. Of a row that is not in four cells nothing else can be told. A status still
// open belongs in the table of the open ones, and the other way round; a bug that is done says since when.
function rowProblems(section, cells) {
  if (cells.length !== 4) return ['cells'];
  const [number, title, found, status] = cells, { problem, status: name } = bugRow(['B1', 'A title', '2026-01-01', status]), isOpen = section === 'Open';
  const ofStatus = problem === 'closed' ? [isOpen && 'closed', name === 'DONE' && whenProblem(statusOf(status)[2])]
    : problem === 'status' ? ['status'] : [!isOpen && 'open', problem];
  return [!HAS_NUMBER.test(number) && 'number', !title && 'title', !isDay(found) && 'found', ...ofStatus].filter(Boolean);
}
// What follows DONE: a day, or a version in numbers, `(1.4.0)`. Other words in brackets may be the name a project gives its versions.
function whenProblem(text) {
  const [, within, bare = ''] = /^\s*(?:\(([^)]*)\)|([^\s,]+))/.exec(text) ?? [], words = (within ?? bare).split(/[\s,;]+/).filter(Boolean);
  if (words.some((word) => isDay(word) || /^v?\d+(?:\.\d+)+(?:[-+.]?[a-z][\w.+-]*)?$/i.test(word)) || (within && /^v?\d+$/i.test(words[0] ?? ''))) return null;
  return within?.trim() && !/\d{4}-\d/.test(within) ? 'maybeWhen' : 'when';
}
function sayOfRow(say, at, section, cells, why, status) {
  const isOpen = section === 'Open', value = { found: 2, status: 3, severity: 3, when: 3, maybeWhen: 3 }[why];
  const params = {
    cells: () => ({ count: cells.length }),
    found: () => ({ value: shorten(cells[2]) }),
    status: () => ({ value: shorten(cells[3]), statuses: (isOpen ? OPEN_STATUSES : CLOSED_STATUSES).map((s) => `**${s}**`).join(', '), example: isOpen ? '**OPEN**, LOW' : '**DONE** (1.4.0), LOW' }),
    maybeWhen: () => ({ value: shorten(withoutHistory(cells[3])) }),
  }[why]?.() ?? { status };
  say(at, ROW_CODES[why], { entry: shorten(cells[0]), ...params }, [cells[0], cells[value]], why === 'maybeWhen' ? { doubt: true } : {});
}

// The number in a heading with the look of a proposal's. One with the P is a proposal wherever it is; `2. Something` can be a step.
function proposalLike(text) {
  const p = /^P([1-9]\d{0,5})[ \t]*[—–:-]/.exec(text), m = p ?? /^([1-9]\d{0,5})\.[ \t]+\S/.exec(text);
  return m && { entry: `P${m[1]}`, isSure: Boolean(p) };
}
function checkProposals(lines, { say, see, miss, read, fence, sayElsewhere }) {
  const { entries, sections } = proposalsIn(lines), firsts = new Map(), headings = new Set(entries.map((e) => e.at));
  let hasWhole = false;
  for (const { at, end: to, text, number, title } of entries) {
    if (number === null) {
      const like = proposalLike(text), params = { value: shorten(text) };
      if (like) miss(at, like.entry, text, 'proposals.heading', params); else say(at, 'proposals.heading', params, [text]);
      continue;
    }
    const entry = `P${number}`, first = firsts.get(number), said = lines.slice(at + 1, to), { problem: why } = ownPrompt(said, markKey);
    see(at, entry, text);
    if (first) sayTwice(say, at, first.at, entry, first.title === title); else firsts.set(number, { at, title });
    if (!first) sayElsewhere(at, entry, number);
    const missing = PROPOSAL_LABELS.filter((label) => fieldIn(label, said) === null);
    hasWhole ||= !missing.length;
    for (const label of missing) say(at, 'proposals.noLabel', { entry, labels: label }, [text, label], { to });
    if (why) say(at, PROMPT_CODES[why], { entry, ...(why === 'tooLong' && { max: MAX_STEP }) }, [text], { to });
  }
  const missing = [...PROPOSAL_SECTIONS.keys()].filter((name) => !sections.has(name)).map((name) => say(null, 'register.noSection', { section: name }, [name], { because: fence }));
  let isIn = false, because; // a proposal with too few # ends the section: it says so for those below, which come back with it
  lines.forEach((l, at) => {
    const h = headings.has(at) ? null : headingOf(l), like = h && proposalLike(h.text);
    if (h?.level <= 2) {
      const ends = like?.isSure && (isIn || because); // the second of two in a row says it for those below it
      isIn = h.level === 2 && PROPOSAL_SECTIONS.has(h.text);
      because = undefined;
      if (ends) because = miss(at, like.entry, h.text, 'proposals.endsSection', { entry: like.entry, count: h.level });
    }
    if (!like || because && h.level <= 2) return;
    const { entry, isSure } = like, isKnown = read.has(entry), isDoubt = !isSure || isKnown;
    if (h.level === 3) miss(at, entry, h.text, isDoubt ? 'proposals.maybeOutside' : 'proposals.outside', { entry }, { doubt: isDoubt, because: because ?? missing[0], isTold: !isKnown });
    else if (h.level < 3 && !isDoubt) miss(at, entry, h.text, 'proposals.level', { entry, count: h.level });
    else miss(at, entry, h.text, 'register.maybeATitle', { entry, marks: '###' }, { doubt: true, because, isStep: !isSure && h.level > 3, isTold: !isKnown && (isSure || h.level < 3) }); // `#### 2. Something` is a step of an entry, as a rule
  });
  return { inForm: sections.size === PROPOSAL_SECTIONS.size || hasWhole, readable: sections.size > 0 };
}

/**
 * The text of a file before the edit, from what it is now, or null when it cannot be told for certain. Claude Code can give it, but
 * does not promise it and for a long file leaves it out; an Edit always says which piece it took away and which it put there. That is
 * enough only when the piece put there is in the file once: with two, one was there before, and nothing says which. The second is
 * looked for from the next character, since the two can overlap. What comes first is what Claude Code tells a hook of a Write or an Edit.
 */
export function textBefore({ tool_input: { old_string: old, new_string: put }, tool_response: response }, text) {
  if (typeof response?.originalFile === 'string') return response.originalFile;
  if (response?.type === 'create') return '';
  if (typeof old !== 'string' || typeof put !== 'string' || !put) return null;
  const lines = (s) => s.replaceAll('\r\n', '\n'), now = lines(text), piece = lines(put), at = now.indexOf(piece);
  return at === -1 || now.indexOf(piece, at + 1) !== -1 ? null : now.slice(0, at) + lines(old) + now.slice(at + piece.length);
}

/**
 * What to say after an edit, from the checks of the text before it and now: `fresh`, the problems the text of before did not have, those of an
 * entry whose words are not the same, and the lines where an entry that was in its place, and is not any more, may have gone (`isLoss`); `old`,
 * the others, which are only counted; `gone`, the bugs that are nowhere in the file any more, by name: a proposal goes away once it is built.
 *
 * A copy of an entry that is in its place is not spoken of: it takes nothing from anybody. When the entry itself goes, every line that looks
 * like it is told, whoever wrote it and when: a move in two steps ends there, and nothing tells that copy from an example that was there before.
 * Only what is something else as a rule needs more: a step, to be new or to have the words of the title; words without any #, both.
 */
export function sinceEdit(was, now) {
  const core = (words) => /^.*[\p{L}\p{N}]/su.exec(words)?.[0], isSame = ({ name, words }) => core(words) === core(was.read.get(name)); // `P2 — Two**` has the words of `P2 — Two`
  const byId = (errors) => Map.groupBy(errors, (e) => e.id), known = byId(was.errors), there = byId(was.unread.map((u) => u.error));
  const isNew = new Set(now.unread.filter((u) => !there.get(u.error.id)?.pop())), bugOf = (name) => name.split(' ')[0];
  // The bugs that were in the file, in their place or not, and have nothing left in it, but for a line the page did not read before either.
  const inPlace = (check) => new Set([...check.read.keys()].map(bugOf)), had = inPlace(was), has = inPlace(now), isEntry = (u) => !u.isBare && !u.isQuoted;
  const left = new Set([...has, ...now.unread.filter((u) => isEntry(u) && (isNew.has(u) || !had.has(bugOf(u.name)))).map((u) => bugOf(u.name))]);
  const gone = now.kind === 'bug' ? [...new Set([...had, ...was.unread.filter(isEntry).map((u) => bugOf(u.name))])].filter((name) => !left.has(name)) : [];
  const lost = new Set(now.unread.filter((u) => was.read.has(u.name) && !now.read.has(u.name)
    && (u.isBare ? isNew.has(u) && isSame(u) : !u.isStep || isNew.has(u) || isSame(u))).map((u) => u.error));
  const fresh = [], old = [];
  for (const e of new Set([...now.errors, ...lost])) {
    const before = known.get(e.id)?.pop(), isNews = !before || lost.has(e) || (before.because && !e.because) || (before.doubt && !e.doubt);
    if (isNews) fresh.push(lost.has(e) ? { ...e, isLoss: true } : e); else if (!e.doubt) old.push(e);
  }
  return { fresh, old, gone };
}

/**
 * The problems as they are told: not those another of them explains, and the labels an entry lacks in one sentence. The entries lost come first,
 * since after ten the others are left to method-check, which does not know what was there before; then what is certain, then the questions.
 */
export function asTold(errors) {
  const told = [], places = new Map(), ids = new Set(errors.map((e) => e.id));
  for (const e of errors) {
    if (e.because && ids.has(e.because)) continue;
    const key = e.params.labels && `${e.code} ${e.line}`, first = key && places.get(key);
    if (first) { first.params = { ...first.params, labels: `${first.params.labels}, ${e.params.labels}` }; continue; }
    const copy = { ...e };
    if (key) places.set(key, copy);
    told.push(copy);
  }
  const rank = (e) => (e.isLoss ? 0 : 2) + (e.doubt ? 1 : 0);
  return told.sort((a, b) => rank(a) - rank(b) || a.line - b.line);
}
