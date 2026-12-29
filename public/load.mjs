// Reading the data from the server, and the words it is told in, then drawing them; and the start of the page.

import { translator } from '/i18n.mjs';
import { shared } from './shared.mjs';
import { $, el } from './dom.mjs';
import { LOCALES, words, t, speak } from './words.mjs';
import { setState, readRoute } from './data.mjs';
import { serverFetch, ServerOff } from './requests.mjs';
import { page, drawWith, draw, shown } from './draw.mjs';

// Each catalog is fetched once, and again only after a failure. English comes along with any other: a sentence
// missing from a catalog is said in English, as on the server.
const catalogs = new Map(); // language → the promise of its sentences
function catalog(language) {
  if (!catalogs.has(language)) {
    const pending = serverFetch('/locales/' + language + '.json')
      .then((r) => { if (!r.ok) throw new Error(t('page.unreadable')); return r.json(); });
    pending.catch(() => catalogs.delete(language));
    catalogs.set(language, pending);
  }
  return catalogs.get(language);
}
// The words of a language, ready to use. Only the languages of LOCALES are fetched: any other gets English.
async function wordsOf(code) {
  const language = Object.hasOwn(LOCALES, code) ? code : 'en';
  const [own, english] = await Promise.all([catalog(language), catalog('en')]);
  const list = new Intl.ListFormat(LOCALES[language], { type: 'conjunction' });
  return { code: language, locale: LOCALES[language], t: translator(language, own, english), list: (xs) => list.format(xs) };
}

export let loadCount = 0, drawnLoad = 0; // drawnLoad: the load whose state the page shows (see decide)
let latestLoad = null; // the promise of the latest load (see loadShown)
export function load() { return (latestLoad = readAndDraw()); }
async function readAndDraw() {
  const thisLoad = ++loadCount;
  const r = await serverFetch('/api/state');
  if (!r.ok) throw new Error(t('page.unreadable'));
  const d = await r.json();
  // The server wrote its texts in this language: the page's own follow it, the catalog loaded before drawing, so a
  // change of language never shows the two mixed.
  const w = d.settings.language === words.code ? words : await wordsOf(d.settings.language);
  if (thisLoad !== loadCount) return; // a newer load is on its way and will draw
  if (w !== words) speak(w);
  setState(d);
  drawnLoad = thisLoad;
  draw();
  page.loaded();
}
// A load, over only once the page shows data at least as new as it: one that gave up for a newer one waits for that one,
// and fails only if that one fails.
export async function loadShown() {
  let running = load();
  const mine = loadCount;
  while (drawnLoad < mine) {
    try { await running; } catch (e) { if (running === latestLoad) throw e; }
    running = latestLoad;
  }
}

let discovering = false;

export async function loadDiscovered() {
  if (discovering) return;
  discovering = true;
  try {
    const list = await (await serverFetch('/api/discover')).json();
    shared.unreadableFolders = Array.isArray(list) ? null : list?.unreadable ?? { message: list?.error ?? t('page.unreadable') };
    shared.discovered = Array.isArray(list) ? list : [];
  } catch (e) { shared.unreadableFolders = { message: e.message }; shared.discovered = []; } finally { discovering = false; }
  draw();
}

// Starts the page with its parts (see drawWith): the words, the data, and the reading again on coming back.
export function start(parts) {
  drawWith(parts);
  // Always on: refresh when you come back to the tab, unless you are typing.
  document.addEventListener('visibilitychange', () => {
    const typing = ['INPUT', 'TEXTAREA'].includes(document.activeElement?.tagName);
    if (document.hidden || typing) return;
    load().catch(() => {});
    if (shared.discovered !== null && readRoute().view === 'settings') { shared.discovered = null; loadDiscovered(); }
  });
  // The page came in the language of its request, set by the server in <html lang>: its words are fetched along with the
  // data, and are there to say it when the data cannot be read.
  const firstWords = wordsOf(document.documentElement.lang).catch(() => null); // no catalog either: the codes show
  load().catch(async (e) => {
    const w = await firstWords;
    if (w && !words.code) speak(w);
    if (page.unread) return w && shown === null && page.unread(e instanceof ServerOff);
    $('#view').replaceChildren(el('p', { class: 'note' }, t('page.unreadableStart')));
  });
}
