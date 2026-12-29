// plugin/method/talk.mjs: how Claude talks with the person and in which language it writes, as they chose it in Zordon's
// Settings. The start hook gives it to Claude (start.mjs, with Zordon off too) and the server shows it and saves it, so
// what one takes for a choice the other does too.
//
// The choices are in the person's config.json, under `talk`: a level for each option they chose, by the ids of
// ../rules/options.json, and `languageName`, the language of the level `fixed`. An option that is not there keeps its default.
// So does one whose value is not known, written by hand or by a newer Zordon.

import fs from 'node:fs';

const optionsOf = (block) => JSON.parse(fs.readFileSync(new URL('../rules/options.json', import.meta.url), 'utf8'))[block];
/** The options about the person, each with its levels, as options.json has them. */
export const talkOptions = () => optionsOf('person');
/** The same about a project: what each one chose is in its manifest (see projectChoices in format.mjs). */
export const projectOptions = () => optionsOf('project');

// The languages of Zordon's page, by their code in config.json, with the name they have in the rules, which are in English.
export const PAGE_LANGUAGES = { it: 'Italian', en: 'English' };

/**
 * The name of a language as the person wrote it, on one line, or null when it cannot be one. It goes into a sentence of the
 * rules: only letters, and what joins them in a name such as "Portuguese (Brazil)", so that it cannot end that sentence.
 * Beside ( ) and ' or ’ (U+2019): the wide brackets of a Chinese or Japanese keyboard (U+FF08, U+FF09), as in 中文（简体）, and
 * the opening apostrophe (U+2018), as in O‘zbekcha; written as escapes, to tell them from the others.
 */
export function languageName(text) {
  const name = typeof text === 'string' ? text.normalize('NFC').replace(/\s+/g, ' ').trim() : '';
  return name.length <= 40 && /^\p{L}[\p{L}\p{M}'’\u2018()\uFF08\uFF09 -]*$/u.test(name) ? name : null;
}

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

/** The levels the person chose, by option, from their settings as saved; `languageName` beside them when one is saved. */
export function chosenTalk(saved, options = talkOptions()) {
  const talk = isObject(saved?.talk) ? saved.talk : {}, named = languageName(talk.languageName), chosen = {};
  for (const { id, levels } of options) {
    if (typeof talk[id] === 'string' && Object.hasOwn(levels, talk[id]) && (talk[id] !== 'fixed' || named)) chosen[id] = talk[id];
  }
  return { ...chosen, ...(named && { languageName: named }) };
}

/** What the rules about the person take from their settings (see compose in rules.mjs); nothing, from settings there are not. */
export function talkOf(saved) {
  const { languageName: named, ...chosen } = chosenTalk(saved), page = saved?.language;
  return {
    name: saved?.user?.name,
    language: typeof page === 'string' && Object.hasOwn(PAGE_LANGUAGES, page) ? PAGE_LANGUAGES[page] : undefined,
    choices: Object.fromEntries(Object.entries(chosen).map(([id, level]) => [id, { level, ...(level === 'fixed' && { value: named }) }])),
  };
}
