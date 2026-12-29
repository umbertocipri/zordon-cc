// The languages of the product. The catalogs of each language agree with each other and with the code that names
// their sentences; the translator composes as it promises; and the files written in English hold no Italian outside
// their catalogs and a short list of exceptions, each with its reason.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { translator } from '../plugin/method/i18n.mjs';
import { PAGE } from '../public/files.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (file) => fs.readFileSync(path.join(ROOT, file), 'utf8');
const LANGUAGES = ['en', 'it'];

// Each folder of catalogs, with the files whose code names their sentences.
const CATALOGS = [
  {
    folder: 'plugin/method/locales',
    code: ['plugin/method/format.mjs', 'plugin/method/project.mjs', 'plugin/method/hook.mjs', 'plugin/method/card-hook.mjs',
      'plugin/method/registers.mjs', 'plugin/method/past.mjs',
      'plugin/bin/method-check', 'plugin/method/reserve.mjs', 'plugin/bin/method-reserve', 'plugin/method/turn-on.mjs'],
  },
  { folder: 'locales', code: ['server.mjs', ...PAGE.map((x) => x.file)] },
];

// The files whose text is English (a folder ends with /). A file still written in Italian joins the list once
// translated.
const ENGLISH = ['plugin/', 'test/', 'locales/', 'server.mjs', 'public/', 'start.command', 'README.md', 'GUIDE.md', 'CHANGELOG.md', '.claude-plugin/'];

// Italian allowed in those files. `allow` removes from each line what may stay; without it the whole file is exempt.
const EXCEPTIONS = [
  { file: 'test/language.test.mjs', reason: 'it lists the Italian it looks for, and tests the translator in Italian' },
  {
    file: 'plugin/method/format.test.mjs',
    allow: /\bit: '.*',$|, riga \$\{line\}: .*$|^ *assert\.match\(usage\.stderr, \/\^uso: .*$/,
    reason: 'the Italian sentences it expects, where the words themselves are tested',
  },
  {
    file: 'plugin/method/hook.test.mjs',
    allow: /^ {4}'La modifica .*',$|^ {4}`plans\/onboarding\.md, riga .*`,$/,
    reason: 'the Italian answer it expects, where the words themselves are tested',
  },
  {
    file: 'plugin/method/registers.test.mjs',
    allow: /^ {4}(?:\['it', `La modifica .*,|  `\$\{BUG_FILE\}, riga 11: .*\],)$/,
    reason: 'the Italian answer it expects, where the words themselves are tested',
  },
  {
    file: 'plugin/method/card-hook.test.mjs',
    allow: /^ {4}'(?:La scheda|scheda \d, riga) .*',$/,
    reason: 'the Italian reason it expects, where the words themselves are tested',
  },
  {
    file: 'test/server.test.mjs',
    allow: /^ {2}assert\.match\(italian, .*\);$|^ {4}'it-[a-z-]+': .*$|^ {2}const inItalian = .*;$/,
    reason: 'the Italian problem of a card it expects, and the plans and the answers written in Italian, where the words themselves are tested',
  },
  {
    file: 'plugin/method/reserve.test.mjs',
    allow: /<!-- Prenotata il |"review" non è un Type; i tipi sono /g,
    reason: 'the Italian comment and refusal it expects, where the words themselves are tested',
  },
  { file: 'plugin/skills/lessons/SKILL.md', allow: /[«»]/g, reason: 'English text that quotes with «», a typographic choice' },
  {
    file: 'server.mjs',
    // a regular expression after ( , = : [ ! & | ? { } ; or at the start of a line, and a "quote" in a comment
    allow: /(?<=[(,=:[!&|?{};]\s*|^\s*)\/(?![/*])(?:\\.|\[(?:\\.|[^\]\\\n])*\]|[^/\\\n[])+\/[dgimsuyv]*|(?<=\/\/.*)"[^"\n]*"/g,
    reason: 'the Italian that plans and conversations are written in, which the rules recognise: in their regular expressions, and quoted in the comments that explain them',
  },
];

// Italian, as a line of English never holds it: accented letters, «», and frequent words English does not have, in
// lower case or capitalised (in capitals they are often English: NEL is a character).
const ITALIAN_WORDS = [
  'il', 'gli', 'del', 'della', 'delle', 'dei', 'degli', 'nel', 'nella', 'alla', 'alle', 'che', 'sono', 'questo',
  'questa', 'anche', 'oppure', 'quando', 'senza', 'ogni', 'tutto', 'tutti', 'ancora', 'essere', 'riga', 'righe',
  'lotto', 'lotti', 'piano', 'piani', 'errore', 'errori', 'avviso', 'avvisi', 'chiave', 'cartella', 'progetto',
];
const ITALIAN_FORMS = ITALIAN_WORDS.flatMap((w) => [w, w[0].toUpperCase() + w.slice(1)]);
const ITALIAN = new RegExp(`[àèéìòùÀÈÉÌÒÙ«»]|(?<![\\p{L}\\d_])(?:${ITALIAN_FORMS.join('|')})(?![\\p{L}\\d_])`, 'u');

// A sentence of a catalog: a text, or an object of texts (a plural, or a choice with `$select`).
const forms = (value) => (typeof value === 'string' ? [value] : Object.entries(value).filter(([k]) => k !== '$select').map(([, v]) => v));
const placeholdersOf = (value) => [...new Set(forms(value).flatMap((s) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1])))].sort();
const load = (folder, language) => JSON.parse(read(path.join(folder, `${language}.json`)));

test('the catalogs of every language have the same sentences, with the same placeholders', () => {
  for (const { folder } of CATALOGS) {
    const catalogs = Object.fromEntries(LANGUAGES.map((l) => [l, load(folder, l)]));
    const files = fs.readdirSync(path.join(ROOT, folder)).filter((f) => f.endsWith('.json')).sort();
    assert.deepEqual(files, LANGUAGES.map((l) => `${l}.json`).sort(), folder);
    for (const language of LANGUAGES) {
      const catalog = catalogs[language];
      const categories = new Intl.PluralRules(language).resolvedOptions().pluralCategories;
      const where = `${folder}/${language}.json`;
      assert.deepEqual(Object.keys(catalog).sort(), Object.keys(catalogs.en).sort(), `${where} has other keys than en.json`);
      for (const [key, value] of Object.entries(catalog)) {
        if (typeof value !== 'string') {
          assert.ok(value !== null && typeof value === 'object' && !Array.isArray(value), `${where}: ${key} is neither a text nor an object`);
          assert.ok(forms(value).every((s) => typeof s === 'string'), `${where}: ${key} has a form that is not a text`);
          assert.ok(Object.hasOwn(value, 'other'), `${where}: ${key} has no "other" form`);
          const english = catalogs.en[key];
          if (Object.hasOwn(value, '$select')) {
            assert.equal(value.$select, english.$select, `${where}: ${key} chooses on another param than in English`);
          } else {
            for (const form of Object.keys(value)) assert.ok(categories.includes(form), `${where}: ${key} has "${form}", not a plural form of ${language}`);
            assert.ok(typeof english === 'object' && !Object.hasOwn(english, '$select'), `${where}: ${key} is a plural, in English it is not`);
          }
        }
        assert.deepEqual(placeholdersOf(value), placeholdersOf(catalogs.en[key]), `${where}: the placeholders of ${key}`);
      }
    }
  }
});

test('the code names exactly the sentences of its catalogs', () => {
  for (const { folder, code } of CATALOGS) {
    const keys = Object.keys(load(folder, 'en'));
    const prefixes = new Set(keys.map((k) => k.split('.')[0]));
    const literals = new Set(code.flatMap((file) => [...read(file).matchAll(/'([a-z]+(?:\.[A-Za-z]+)?)'/g)].map((m) => m[1])));
    const named = [...literals].filter((s) => prefixes.has(s.split('.')[0]) && (s.includes('.') || keys.includes(s)));
    assert.deepEqual(named.filter((s) => !keys.includes(s)), [], `named in the code, missing from ${folder}`);
    assert.deepEqual(keys.filter((k) => !literals.has(k)), [], `in ${folder}, never named in the code`);
  }
});

// The plugin tells who has just installed it how to turn it off, with the names of a switch and of a button of the page, whose
// words are in another catalog: a new name there would send people looking for something that is not on the page any more.
test('the first message of the plugin names the switch and the button as the page does', () => {
  for (const l of LANGUAGES) {
    const page = load('locales', l), said = load('plugin/method/locales', l)['power.firstTime'];
    for (const name of ['set.power', 'settings.turnOff']) assert.ok(page[name] && said.includes(page[name]), `${l}: ${name}`);
  }
});

test('the files written in English hold no Italian, but for the exceptions', () => {
  const files = ENGLISH.flatMap((entry) => (entry.endsWith('/')
    ? fs.readdirSync(path.join(ROOT, entry), { recursive: true }).map((f) => entry + f.split(path.sep).join('/'))
    : [entry]))
    .filter((file) => fs.statSync(path.join(ROOT, file)).isFile())
    .filter((file) => !/(?:^|\/)locales\/(?!en\.json$)[^/]+\.json$/.test(file)); // the catalogs of the other languages
  const found = [];
  for (const file of files) {
    const text = read(file);
    if (text.includes('\0')) continue; // not text
    const exception = EXCEPTIONS.find((e) => e.file === file);
    if (exception && !exception.allow) continue;
    text.split('\n').forEach((line, i) => {
      const rest = exception ? line.replace(exception.allow, '') : line;
      const m = rest.match(ITALIAN);
      if (m) found.push(`${file}:${i + 1}: "${m[0]}" in ${line.trim().slice(0, 100)}`);
    });
  }
  assert.deepEqual(found, []);
  for (const { file } of EXCEPTIONS) assert.ok(files.includes(file), `the exception for ${file} names no file`);
});

test('the translator fills the placeholders once, and leaves the missing ones as written', () => {
  const t = translator('en', { greeting: 'Hello {name}, {name}.', where: 'In {place}: {place}' });
  assert.equal(t('greeting', { name: 'Ada' }), 'Hello Ada, Ada.');
  assert.equal(t('greeting', { name: '{name}' }), 'Hello {name}, {name}.'); // a param that holds a placeholder stays
  assert.equal(t('greeting'), 'Hello {name}, {name}.');
  assert.equal(t('greeting', { name: undefined }), 'Hello undefined, undefined.');
  assert.equal(t('where', { place: 0 }), 'In 0: 0');
});

test('the translator composes the pieces of a sentence in the same language', () => {
  const en = { 'problem.value': '{subject} is empty.', 'subject.key': '{key} of {owner}', 'owner.batch': 'batch {batch}' };
  const it = { 'problem.value': '{subject} è vuoto.', 'subject.key': '{key} {owner}', 'owner.batch': 'del lotto {batch}' };
  const params = { subject: { code: 'subject.key', params: { key: 'title', owner: { code: 'owner.batch', params: { batch: 'D3' } } } } };
  assert.equal(translator('en', en)('problem.value', params), 'title of batch D3 is empty.');
  assert.equal(translator('it', it, en)('problem.value', params), 'title del lotto D3 è vuoto.');
});

test('a sentence missing from a catalog falls back to English, then to its code', () => {
  const en = { only: 'English only', both: 'In English' };
  const t = translator('it', { both: 'In italiano' }, en);
  assert.equal(t('both'), 'In italiano');
  assert.equal(t('only'), 'English only');
  assert.equal(t('nowhere.at.all', { x: 1 }), 'nowhere.at.all');
  // what an object inherits is not a sentence
  for (const code of ['toString', 'constructor', '__proto__', 'hasOwnProperty']) assert.equal(t(code), code);
});

test('plurals follow the rules of the language of the sentence, and choices their value', () => {
  const en = { items: { one: '{count} item', other: '{count} items' }, only: { one: 'one left', other: '{count} left' } };
  const it = { items: { one: '{count} voce', other: '{count} voci' } };
  const t = translator('it', it, en);
  assert.deepEqual([0, 1, 2].map((count) => t('items', { count })), ['0 voci', '1 voce', '2 voci']);
  assert.equal(t('items', { count: 1000000 }), '1000000 voci'); // Italian "many", missing here: "other"
  assert.equal(t('only', { count: 1 }), 'one left'); // English rules for the English sentence
  const choice = translator('en', { kind: { $select: 'kind', plan: 'a plan', other: 'something else' } });
  assert.equal(choice('kind', { kind: 'plan' }), 'a plan');
  assert.equal(choice('kind', { kind: 'bug' }), 'something else');
  assert.equal(choice('kind', { kind: '$select' }), 'something else');
  assert.equal(choice('kind', { kind: 'toString' }), 'something else');
});
