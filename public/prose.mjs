// The text of an entry of the bugs or of the proposals, written in Markdown by people and by models, drawn as the page
// draws a text: its parts, each under its name, with their paragraphs, lists and blocks. It is data: what it holds
// becomes text, never page, and a link opens only what is on the web.

import { el } from './dom.mjs';
import { t, capitalize } from './words.mjs';

// The names the method gives the parts of an entry, in the words of the page; any other name stays as it is written.
const PARTS = { 'What I saw': 'part.saw', Where: 'part.where', 'Pre-existing': 'part.before', Cause: 'part.cause', Fix: 'part.fix', Measure: 'part.measure',
  'Seen again': 'part.again', Decided: 'part.decided', What: 'part.what', Why: 'part.why', Notes: 'part.notes', 'To clarify': 'part.unclear',
  'Known limits': 'part.limits', 'Next step': 'part.next' };
export const partName = (label) => (Object.hasOwn(PARTS, label) ? t(PARTS[label]) : label);

// A text without its comments. One quoted in code is text as the rest: what comes first of the two is what it is.
export const uncommented = (text) => text.replace(/(^```[^]*?^```|`[^`\n]+`)|<!--[^]*?-->/gm, (_, code) => code ?? '');

// The parts of an entry, [{ label, text }], in their order: a part begins with its name in bold at the start of a line. The
// heading, the comments and the day it was found leave, since the panel says them above; and so does its own prompt,
// `prompt`, which has a place of its own.
export function partsOf(text, prompt) {
  const rest = uncommented(text.replace(/^#{1,6} .*\n?/, ''));
  const names = [...rest.matchAll(/^\*\*([^*\n]{2,60})\*\*|(?:\s)\*\*(Pre-existing:)\*\*/gm)];
  const parts = [{ label: '', text: rest.slice(0, names[0]?.index ?? rest.length) }];
  names.forEach((m, i) => parts.push({ label: (m[1] ?? m[2]).replace(/[.:]$/, ''), text: rest.slice(m.index + m[0].length, names[i + 1]?.index ?? rest.length) }));
  return parts.map(({ label, text: said }) => ({ label, text: capitalize(said.replace(/^[\s:.,]+/, '').trimEnd()) }))
    .filter(({ label, text: said }) => said && label !== 'Found on' && !(label === 'Next step' && prompt && said.includes(prompt)));
}

// A line with `code`, **bold** and [links](address).
const INLINE = /(`[^`]+`|\*\*[^*]+\*\*|\[[^\]]+\]\([^)\s]+\))/;
function inline(line) {
  return line.split(INLINE).map((piece) => {
    if (piece.length > 2 && piece.startsWith('`') && piece.endsWith('`')) return el('code', {}, piece.slice(1, -1));
    if (piece.length > 4 && piece.startsWith('**') && piece.endsWith('**')) return el('b', {}, piece.slice(2, -2));
    const link = /^\[([^\]]+)\]\(([^)\s]+)\)$/.exec(piece);
    if (!link) return piece;
    return /^https?:\/\//.test(link[2]) ? el('a', { href: link[2], target: '_blank', rel: 'noopener noreferrer' }, link[1]) : link[1];
  });
}

export function prose(text) {
  const out = [];
  let block = null, fence = false; // the paragraph, the entry of a list or the block of code being read
  const open = (kind) => { block = { kind, lines: [] }; out.push(block); };
  for (const raw of text.split('\n')) {
    const line = raw.trim();
    if (line.startsWith('```')) { fence = !fence; block = null; if (fence) open('pre'); continue; }
    if (fence) { block.lines.push(raw); continue; }
    if (!line) { block = null; continue; }
    // An entry of a list keeps its number, which the text may name further on; and a number that is not the first opens none
    // in the middle of a paragraph, where it is only the word a line begins with.
    const item = /^(?:[-*]|(\d{1,4})\.) (.*)/.exec(line);
    if (item && !(item[1] && item[1] !== '1' && block?.kind === 'p')) { open('li'); block.number = item[1]; block.lines.push(item[2]); continue; }
    if (line.startsWith('|')) { if (block?.kind !== 'pre') open('pre'); block.lines.push(line); continue; } // a table stays as it is written
    // A title is one line: what follows it, also with no empty line between, is not part of it.
    if (/^#{1,6} /.test(line)) { open('b'); block.lines.push(line.replace(/^#{1,6} /, '')); block = null; continue; }
    if (!block || block.kind === 'pre') open('p');
    block.lines.push(line);
  }
  const nodes = [];
  for (const { kind, lines, number } of out) {
    const node = kind === 'pre' ? el('pre', {}, lines.join('\n')) : kind === 'b' ? el('p', {}, el('b', {}, inline(lines.join(' ')))) : el(kind, number ? { value: number } : {}, inline(lines.join(' ')));
    if (kind !== 'li') { nodes.push(node); continue; }
    const list = number ? 'ol' : 'ul';
    if (nodes.at(-1)?.localName !== list) nodes.push(el(list, {}));
    nodes.at(-1).append(node);
  }
  return nodes;
}
