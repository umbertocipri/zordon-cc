// plugin/method/i18n.mjs: composes a sentence from a code, its params and a catalog of the person's language.
//
// A catalog is a flat JSON object from codes to sentences (`locales/<language>.json`): text, never code, so whoever
// translates touches no program. A sentence is
//   - a text with `{name}` placeholders, filled from the params;
//   - for a plural, an object with the categories of Intl.PluralRules, chosen on the param `count`
//     ({ "one": "…", "other": "…" });
//   - for a choice on a value, an object { "$select": "<param>", "<value>": "…", "other": "…" }.
// A param can itself be `{ code, params }`, a piece of sentence composed the same way, in the same language.
// Placeholders are filled in one pass: a param that holds `{x}`, as text from a file may, stays as written.
// A code missing from the catalog falls back to English, and to the code itself when English lacks it too: a missing
// translation shows, it never breaks the page or the hook. A placeholder without its param stays as written.
//
// No import: the same file runs in Node and in the browser.

/**
 * @param {string} language  the language of `catalog`, for its plural rules ('it', 'en')
 * @param {object} catalog   the sentences of that language
 * @param {object} english   the English sentences, for the codes the catalog lacks
 * @returns {(code: string, params?: object) => string}
 */
export function translator(language, catalog, english = catalog) {
  const plurals = { [language]: new Intl.PluralRules(language), en: new Intl.PluralRules('en') };
  const t = (code, params = {}) => {
    const from = Object.hasOwn(catalog, code) ? language : Object.hasOwn(english, code) ? 'en' : null;
    if (from === null) return code;
    let text = (from === language ? catalog : english)[code];
    if (text !== null && typeof text === 'object') {
      const choice = Object.hasOwn(text, '$select') ? String(params[text.$select]) : plurals[from].select(Number(params.count));
      text = choice !== '$select' && Object.hasOwn(text, choice) ? text[choice] : text.other;
    }
    if (typeof text !== 'string') return code;
    return text.replace(/\{(\w+)\}/g, (placeholder, name) => {
      if (!Object.hasOwn(params, name)) return placeholder;
      const value = params[name];
      return value !== null && typeof value === 'object' && typeof value.code === 'string' ? t(value.code, value.params) : String(value);
    });
  };
  return t;
}
