// plugin/method/edit.mjs: the small changes Zordon makes in a project's files when the person clicks: a field of a plan's
// header, the status of one of its batches, a choice of the manifest.
//
// Pure functions over text, as format.mjs, whose reader they use: no disk. Each changes only the lines of its field and
// leaves every other character as it was, comments, order and line endings included. None of them checks the result:
// whoever writes the file does, with checkPlan or readManifest, on the whole text. A text these cannot change gives null.

import { asValue, flowValue, readHeader } from './format.mjs';

// The lines with their own endings, so that joining them gives the text back.
const linesWithEnds = (text) => text.split(/(?<=\n)/);
const endOf = (line) => /\r?\n$/.exec(line)?.[0] ?? '';

/**
 * The plan's text with some fields of its header changed: by key, the new value, on one line, or null to take the line
 * away. A key that is not there goes before the phases and the batches. A date is written as it is, other values as text.
 */
export function withFields(text, fields) {
  const { header, errors } = readHeader(text);
  if (!header || errors.length) return null;
  const lines = linesWithEnds(text), end = endOf(lines[0]) || '\n';
  const added = [];
  for (const [key, value] of Object.entries(fields)) {
    const at = header.lines[key] - 1; // NaN without the key
    if (value === null) { if (at >= 0) lines[at] = ''; } else if (at >= 0) lines[at] = `${key}: ${asValue(value)}${end}`;
    else added.push(`${key}: ${asValue(value)}${end}`);
  }
  const before = Math.min(...['phases', 'batches'].map((key) => header.lines[key] ?? Infinity), header.end) - 1;
  lines[before] = added.join('') + lines[before];
  return lines.join('');
}

// The items of a batch's braces, { key, from, start, end }: where the key begins, and where its value begins and ends.
// The line has been read already, so its form holds.
function itemsOf(line) {
  const items = [];
  for (let i = line.indexOf('{') + 1; ;) {
    while (line[i] === ' ') i++;
    const [whole, key] = /^([\w-]+): +/.exec(line.slice(i)), start = i + whole.length;
    // `exempt` does not matter here, and with it a date is a value as any other.
    const { end } = flowValue(line, start, '}', true), from = i;
    items.push({ key, from, start, end: start + line.slice(start, end).trimEnd().length });
    for (i = end; line[i] === ' '; i++);
    if (line[i] !== ',') return items;
    i++;
  }
}

// The line of a batch with one item changed, added after the item `after`, or taken away with its comma (value null).
function withItem(line, key, value, after) {
  const items = itemsOf(line), i = items.findIndex((x) => x.key === key), x = items[i];
  if (value === null) {
    if (!x) return line;
    return i > 0 ? line.slice(0, items[i - 1].end) + line.slice(x.end) : line.slice(0, x.from) + line.slice(items[1].from);
  }
  if (x) return line.slice(0, x.start) + value + line.slice(x.end);
  const at = (items.find((y) => y.key === after) ?? items.at(-1)).end;
  return `${line.slice(0, at)}, ${key}: ${value}${line.slice(at)}`;
}

/**
 * The plan's text with the batch `code` changed. `answered`: what it waits for from the person goes, and nothing else.
 * `done`, with its date, or `dropped`, with its reason: its status, and what it waits for goes as well.
 */
export function withBatch(text, code, { status, date, reason }) {
  const { header, errors } = readHeader(text);
  const batch = errors.length ? null : header?.batches.find((b) => b.code === code);
  if (!batch) return null;
  const lines = linesWithEnds(text), at = batch.line - 1;
  let line = withItem(lines[at], 'waiting_for', null);
  if (status !== 'answered') line = withItem(line, 'status', status, 'title');
  if (status === 'done') line = withItem(withItem(line, 'reason', null), 'date', date, 'status');
  if (status === 'dropped') line = withItem(line, 'reason', asValue(reason, true), 'status');
  lines[at] = line;
  return lines.join('');
}

// ---------- the manifest, which is JSON ----------

const STRING = /"(?:[^"\\]|\\.)*"/y;
const SCALAR = /[^\s,\]}]+/y;
const SPACE = /\s*/y;
const after = (re, text, i) => { re.lastIndex = i; re.exec(text); return re.lastIndex; };
// Where the value that begins at i ends. The text has been read already as JSON, so its form holds.
function valueEnd(text, i) {
  if (text[i] === '"') return after(STRING, text, i);
  if (text[i] !== '{' && text[i] !== '[') return after(SCALAR, text, i);
  let depth = 0;
  for (; ; i++) {
    if (text[i] === '"') i = after(STRING, text, i) - 1;
    else if (text[i] === '{' || text[i] === '[') depth++;
    else if ((text[i] === '}' || text[i] === ']') && --depth === 0) return i + 1;
  }
}
// The members of the object that begins at i, { key, from, start, end }: where the key begins, its value begins and ends.
function membersOf(text, i) {
  const members = [];
  for (i = after(SPACE, text, i + 1); text[i] === '"';) {
    const from = i, colon = after(SPACE, text, after(STRING, text, i)), start = after(SPACE, text, colon + 1), end = valueEnd(text, start);
    members.push({ key: JSON.parse(text.slice(from, after(STRING, text, from))), from, start, end });
    i = after(SPACE, text, end);
    if (text[i] === ',') i = after(SPACE, text, i + 1);
  }
  return members;
}
// The text with `key` of the object that begins at `at` given a value, already written as JSON. A new one goes last, set
// apart from the member before as that one is. Of two with the same name the last is the one JSON reads.
function withMember(text, at, key, value) {
  const members = membersOf(text, at), x = members.findLast((m) => m.key === key), last = members.at(-1);
  if (x) return text.slice(0, x.start) + value + text.slice(x.end);
  if (!last) return `${text.slice(0, at)}{ ${JSON.stringify(key)}: ${value} }${text.slice(valueEnd(text, at))}`;
  let space = last.from;
  while (/\s/.test(text[space - 1])) space--;
  return `${text.slice(0, last.end)},${text.slice(space, last.from)}${JSON.stringify(key)}: ${value}${text.slice(last.end)}`;
}

/**
 * The manifest's text with one choice of the project changed: in `section`, `reviews` or `options`, `key` is `value`. The
 * section `options` is made when it is not there; `reviews` never is, as it also says where the reviews are.
 */
export function withChoice(text, section, key, value) {
  const top = after(SPACE, text, 0), found = text[top] === '{' && membersOf(text, top).findLast((m) => m.key === section);
  if (found) return text[found.start] === '{' ? withMember(text, found.start, key, JSON.stringify(value)) : null;
  return section === 'options' && text[top] === '{' ? withMember(text, top, section, `{ ${JSON.stringify(key)}: ${JSON.stringify(value)} }`) : null;
}
