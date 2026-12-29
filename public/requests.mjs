// Asking the server, and the notice at the bottom that says what came of it.

import { shared } from './shared.mjs';
import { $, el } from './dom.mjs';
import { t } from './words.mjs';
import { state, onMac } from './data.mjs';

// With the server off there is no answer at all, and the browser only says "Failed to fetch": say it in words. The page
// hears of it too (`unanswered`), since a request can be of no one in particular, as the one for the limits.
export class ServerOff extends Error {}
export async function serverFetch(url, options) {
  try { if (shared.power !== 'off') return await fetch(url, options); } catch { document.dispatchEvent(new Event('unanswered')); }
  throw new ServerOff(t('page.serverOff', { how: state?.settings.autoStart ? (onMac() ? 'autoMac' : 'auto') : onMac() ? 'mac' : 'other' }));
}

export async function post(url, body) {
  const r = await serverFetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(data.error || t('page.failed'));
  return data;
}

// It goes by itself after `lasts`: a long text stays as long as it takes to read.
let noticeTimer;
export function notify(text, undo, lasts = Math.max(undo ? 7000 : 3000, text.length * 60)) {
  if (shared.power !== 'on') return; // what a page that turns Zordon off could still say is that it does not answer
  const box = $('#notice');
  box.replaceChildren(text, undo ? el('button', { onclick: () => { box.classList.remove('visible'); undo(); } }, t('action.undo')) : '');
  box.classList.add('visible');
  clearTimeout(noticeTimer);
  noticeTimer = setTimeout(() => box.classList.remove('visible'), lasts);
}
export const safely = (fn) => async (...a) => { try { await fn(...a); } catch (e) { notify(e.message); } };
export const copyText = (text, message) => safely(async () => { await navigator.clipboard.writeText(text); notify(message); });
