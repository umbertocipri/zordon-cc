// plugin/method/rules.mjs: the two blocks of common rules that the start hook (start.mjs) gives Claude, composed from
// the texts in ../rules. Kept apart from the hook so that the tests can compose every case, the longest level of every
// option included, without starting a process.
//
// person.md and work.md are the texts; the options of options.json take the place of their `{options}` line, one line
// each. An option has the level chosen, by the person (the caller gives it, see talk.mjs) or by the project (in its
// manifest, see projectChoices), else its default, which says that it gives way to any other choice ("unless chosen
// otherwise"). One the project made and that cannot be read says so, with the default in its place; only for who commits
// Claude asks instead: the default would let it commit against that choice.
// "Call me by name" takes the name from the caller too, and without one there is nothing to say: it has no line. The level
// "zordon" of the language takes the one of Zordon's page; until one is saved the option has its level `unset` instead.
//
// A part of a text between a line `<!-- when <name> -->` and a line `<!-- end -->` stays only when <name> holds: one of
// the four situations of the project (method, none, broken, unread), or `reviews`, `apps` and `unknown`, which hold only
// with a manifest that has reviews by somebody, an `"app": true` area, or a choice that cannot be read, or `registers`, where the
// project keeps its bugs or its proposals in other files than the usual ones. The parts of the method live only inside such
// parts, so a project without the method gets none of them. `rules` is of project.md alone, a third text, for a project whose
// CLAUDE.md is still to complete (see composeUnfinished).

import fs from 'node:fs';
import path from 'node:path';
import { hasUnknownChoices, projectChoices } from './format.mjs';
import { methodOf, namedRules, registersFrom, unfinishedIn } from './project.mjs';

const RULES = new URL('../rules/', import.meta.url);
export const BLOCKS = ['person', 'work'];
export const SITUATIONS = ['method', 'none', 'broken', 'unread'];
const PARTS = [...SITUATIONS, 'reviews', 'apps', 'unknown', 'registers', 'rules'];
// The options of each block, by their key in options.json.
const OPTIONS_OF = { person: 'person', work: 'project' };
const CHOSEN = { person: 'as chosen', work: 'chosen for this project' };

const read = (name) => fs.readFileSync(new URL(name, RULES), 'utf8');

// A value put into a sentence, in one line and short: the manifest checks its reviewer, but a sentence of the context
// must not be stretched or broken by any value.
const plain = (text) => [...String(text).replace(/[\p{Cc}\p{Cf}]/gu, '?')].slice(0, 100).join('');

// The person's name, for a sentence that gives it between double quotes; '' when there is none. It is data: on one line,
// with nothing invisible in it, no longer than the server takes one (80 characters), and with no double quote of its own,
// so that nothing it holds can end the quotes around it and read as a rule.
const nameIn = (name) => (typeof name !== 'string' ? ''
  : [...name.replace(/\s+/g, ' ').replace(/[\p{Cc}\p{Cf}]/gu, '').replaceAll('"', "'").trim()].slice(0, 80).join(''));

/** The line of one option: its name, where its value comes from (`chosen`, for a choice), and the sentence of its level. */
function optionLine(option, choice, chosen, name, language) {
  let level = option.default;
  let value;
  let source = 'unless chosen otherwise';
  if (choice) {
    ({ level = option.default, value } = choice);
    source = choice.unread ? 'until it can be read' : chosen;
  }
  if (level === 'zordon') {
    value = language;
    if (!language) { level = option.unset; source = 'unless chosen otherwise'; }
  }
  const sentence = option.levels[level];
  if (typeof sentence !== 'string') throw new Error(`option ${option.id} has no level ${level}`);
  if (option.id === 'name' && sentence.includes('{value}')) value = name;
  if (sentence.includes('{value}') !== (value !== undefined)) throw new Error(`option ${option.id}, level ${level}: a value is given only to a sentence that has {value}`);
  return `- ${option.name}, ${source}: ${sentence.replace('{value}', () => plain(value))}`;
}

// The text without the parts whose name does not hold, and without the marker lines.
function select(text, holding) {
  const kept = [];
  let part = null;
  for (const line of text.split('\n')) {
    const when = /^<!-- when (\S+) -->$/.exec(line);
    if (when) {
      if (part !== null) throw new Error(`part "${when[1]}" opens inside part "${part}"`);
      if (!PARTS.includes(when[1])) throw new Error(`unknown part "${when[1]}"`);
      part = when[1];
    } else if (line === '<!-- end -->') {
      if (part === null) throw new Error('an end with no part open');
      part = null;
    } else if (part === null || holding.has(part)) kept.push(line);
  }
  if (part !== null) throw new Error(`part "${part}" is not closed`);
  return kept.join('\n');
}

/**
 * The text of one block, as Claude receives it.
 * @param {'person' | 'work'} block
 * @param {{ situation?: string, manifest?: object | null, registers?: boolean, choices?: object }} options  `manifest` as
 *   readManifest gives it, used only in the situation `method`: the project's choices are in it; `registers`, whether the project
 *   keeps its bugs or its proposals in files of its own choice; `choices`, the person's, maps an option id to
 *   `{ level, value }`; `name` is the person's and `language` that of Zordon's page, as their settings have them (see talkOf
 *   in talk.mjs)
 */
export function compose(block, { situation = 'none', manifest = null, registers = false, choices = {}, name, language } = {}) {
  if (!BLOCKS.includes(block)) throw new Error(`unknown block "${block}"`);
  if (!SITUATIONS.includes(situation)) throw new Error(`unknown situation "${situation}"`);
  const method = situation === 'method' ? manifest : null;
  const holding = new Set([situation]);
  const made = block === 'person' ? choices : situation === 'none' ? {} : projectChoices(method);
  if (method?.reviews && made.reviewer?.level !== 'nobody') holding.add('reviews');
  if (method?.areas.some((a) => a.app === true)) holding.add('apps');
  if (method && hasUnknownChoices(method)) holding.add('unknown');
  if (registers) holding.add('registers');
  const called = nameIn(name);
  const options = JSON.parse(read('options.json'))[OPTIONS_OF[block]].filter((o) => o.id !== 'name' || called);
  const lines = options.map((o) => optionLine(o, made[o.id], CHOSEN[block], called, language)).join('\n');
  return select(read(`${block}.md`), holding)
    .replace('{options}', () => lines)
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/**
 * The text that has Claude complete the project's CLAUDE.md, for as long as it has parts to write; '' when there is nothing to
 * complete. A block of its own, since the one about the work is almost as long as it can be.
 * @param {{ root: string, rules: string[] } | null} unfinished  as unfinishedIn in project.mjs gives it
 */
export function composeUnfinished(unfinished) {
  if (!unfinished) return '';
  const { root, rules } = unfinished, [named, more] = namedRules(rules), [folder] = namedRules([path.basename(root)]);
  return select(read('project.md'), new Set(rules.length ? ['rules'] : []))
    .replace('{folder}', () => folder)
    .replace('{rules}', () => named + (more ? ` and ${more} more` : ''))
    .trim();
}

// The folder a session is in, from the hook's input: `cwd`, else CLAUDE_PROJECT_DIR; undefined when neither says it, null when the
// input cannot be read.
function folderOf(input, projectDir) {
  let data;
  try {
    data = input === null ? null : JSON.parse(input);
  } catch { /* not JSON: as unread */ }
  if (data === null || typeof data !== 'object' || Array.isArray(data)) return null;
  return (typeof data.cwd === 'string' && data.cwd !== '' ? data.cwd : projectDir) || undefined;
}
/** The CLAUDE.md to complete in the project of a session, as unfinishedIn gives it, from the hook's input. */
export function unfinishedOf(input, projectDir = process.env.CLAUDE_PROJECT_DIR) {
  const folder = folderOf(input, projectDir);
  return folder ? unfinishedIn(path.resolve(folder)) : null;
}

/**
 * Where the session stands with the method, from the hook's input: `cwd`, else CLAUDE_PROJECT_DIR, and the nearest
 * manifest above it, read through project.mjs (a manifest that is a link leading out of the project is not opened).
 * @param {string | null} input  the hook's input, null when it could not be read
 * @returns {Promise<{ situation, manifest?: object, registers?: boolean }>}
 */
export async function situationOf(input, projectDir = process.env.CLAUDE_PROJECT_DIR) {
  const folder = folderOf(input, projectDir);
  if (folder === null) return { situation: 'unread' };
  if (!folder) return { situation: 'none' };
  const found = await methodOf(path.resolve(folder));
  let registers = false;
  try { const { named, own } = await registersFrom(fs.realpathSync(folder)); registers = named && !own; } catch { /* a folder that is gone keeps nothing */ }
  return { ...found, registers };
}
