// The page's texts, in the language the server answers in, and how the page writes dates, times and figures. The catalogs
// are fetched in load.mjs.

// The locale each language writes its dates and numbers in, as on the server (en-GB: the day before the month, the
// hours from 0 to 23, as in Italian, so the columns of the page keep their shape).
export const LOCALES = { it: 'it-IT', en: 'en-GB' };
// The choice of language names each one in its own words, whatever language the page is in: whoever cannot read the
// page still finds their own.
export const LANGUAGE_NAMES = [['it', 'Italiano'], ['en', 'English']];

// The texts on screen: their language, its locale, its sentences (t) and the way it joins a list ("L2, L3 and L4").
// Until a catalog arrives a sentence shows its code.
export let words = { code: null, locale: LOCALES.en, t: (code) => code, list: (xs) => xs.join(', ') };
export const t = (code, params) => words.t(code, params);

export function speak(w) {
  words = w;
  document.documentElement.lang = w.code;
}

export const DAY = 86400000;
export const noFinalStop = (s) => String(s || '').replace(/[\s.]+$/, '');
export const capitalize = (s) => s.charAt(0).toUpperCase() + s.slice(1);

// How long ago a moment was: "today", "yesterday", "3 days ago"…
export function ago(iso) {
  const days = Math.max(0, Math.floor((new Date().setHours(0, 0, 0, 0) - new Date(iso).setHours(0, 0, 0, 0)) / DAY));
  if (days < 14) return t('time.ago', { days });
  if (days < 60) return t('time.weeksAgo', { count: Math.round(days / 7) });
  return t('time.monthsAgo', { count: Math.round(days / 30) });
}

// Dates arrive as YYYY-MM-DD and mean a day where the user is, never a UTC midnight.
export function localDay(iso) { const [year, month, day] = iso.split('-').map(Number); return new Date(year, month - 1, day); }
export const today = () => { const d = new Date(); d.setHours(0, 0, 0, 0); return d; };
// How many days from today to a date, negative once it has passed (rounded: a day with a change of hour is 23 or 25 hours).
const daysOff = (d) => Math.round((new Date(d).setHours(0, 0, 0, 0) - today()) / DAY);
export const daysTo = (iso) => daysOff(localDay(iso));
// A day says its year only when it is far away, ahead or behind: one near is understood without it, also past the end of the year.
const YEAR_SAID = 300;
const yearOption = (d) => (Math.abs(daysOff(d)) > YEAR_SAID ? 'numeric' : undefined);
export const longDate = (iso) => { const d = localDay(iso); return d.toLocaleDateString(words.locale, { weekday: 'long', day: 'numeric', month: 'long', year: yearOption(d) }); };
export const dayShort = (d) => d.toLocaleDateString(words.locale, { day: 'numeric', month: 'short', year: yearOption(d) });
export const shortDate = (iso) => dayShort(localDay(iso));
// "23 December", and the same in a sentence: "since 23 December", in Italian "dal 23 dicembre" but "dall’8 dicembre".
export const dayMonth = (d) => d.toLocaleDateString(words.locale, { day: 'numeric', month: 'long', year: yearOption(d) });
export const sinceDay = (iso) => { const d = new Date(iso); return t('time.since', { day: d.getDate(), date: dayMonth(d) }); };
// "today at 14:10", "yesterday at 09:00", "3 December": a moment that has passed, inside a sentence.
export const whenWritten = (iso) => { const d = new Date(iso); return t('time.past', { ...momentParams(d.getTime()), on: { code: 'time.on', params: { day: d.getDate(), date: dayMonth(d) } } }); };

// The params of a sentence that says a moment, a time in milliseconds, as "at 14:10", "tomorrow at 01:50", "Sunday 28 at
// 15:00" (time.at, the server's own): `day` counts the days from today; `short` is the day alone, "Sun 28".
export function momentParams(ms) {
  const d = new Date(ms), named = (weekday) => d.toLocaleDateString(words.locale, { weekday, day: 'numeric' });
  return { day: Math.round((new Date(ms).setHours(0, 0, 0, 0) - today()) / DAY), weekday: named('long'), short: named('short'),
    time: d.toLocaleTimeString(words.locale, { hour: '2-digit', minute: '2-digit' }) };
}

// 1234567890 -> "1.2 billion tokens"; 12400 -> "12 thousand tokens"
export function formatTokens(n) {
  // One digit after the point below 10. The number as written also picks the form: 1.04 million is "a million tokens".
  const scaled = (code, v) => {
    const digits = v < 10 ? 1 : 0;
    return t(code, { count: Number(v.toFixed(digits)), value: v.toLocaleString(words.locale, { maximumFractionDigits: digits }) });
  };
  if (n >= 999.5e6) return scaled('usage.billions', n / 1e9);
  if (n >= 999.5e3) return scaled('usage.millions', n / 1e6);
  if (n >= 1000) return scaled('usage.thousands', n / 1e3);
  return t('usage.tokens', { count: n });
}
export const formatDollars = (n) => (n < 1 ? t('usage.dollarsUnder')
  : t('usage.dollars', { amount: Math.round(n).toLocaleString(words.locale, { useGrouping: 'always' }) }));
