// plugin/method/card-hook.mjs: the check of the handoff card. Claude Code runs it each time Claude has finished an
// answer (hooks/hooks.json, Stop), with the text of that answer in `last_assistant_message` of the JSON on stdin.
//
// Almost every answer holds no card: then it ends at once, before loading format.mjs, and costs one Node start. An
// answer with cards is read by readCards, the same code the server uses, so a card is judged the same way in both
// places. All in order: nothing printed. Errors: `decision: block`, which sends Claude back to work with the reason,
// the problems line by line and the request to write the card again, whole. The reason states facts and copies at
// most a few words of a wrong value, cleaned and shortened as checkCard gives them, never the card.
//
// It never sends Claude back twice in a row: when Claude is already continuing because of a stop hook
// (`stop_hook_active`) it ends with nothing, so a card still wrong after one correction reaches the server, which
// leaves its wrong fields out and says so. It checks the form only: the person's goals live in Zordon's data,
// which a plugin does not read.
//
// Its own failure (an input it cannot read or that is over INPUT_LIMIT, a module that does not load, a bug) is never
// silent and never sends Claude back: on Stop, anything on stdout can make Claude go on working. So stdout stays empty,
// one short line goes on stderr and the exit code is 1, a non-blocking error. Tried on Claude Code 2.1.337: Claude
// does not go on, the person gets the notice "stop hook problem · ctrl+o to see", the line is under ctrl+o and in the
// conversation's file. With exit code 0 the same line would reach only that file and the debug log, without a notice.
// The line never holds text of the answer: the error of JSON.parse, which quotes its input, is replaced by a sentence
// of its own.
//
// It exits 0 but for its own failure, starts no process, uses no network and reads no file but its own modules. The
// language is ZORDON_CC_LANG (it, en), English when it is unset or unknown, as for the check hook.

import fs from 'node:fs';

// The input of Stop is a few kilobytes and the answer in it: an answer of a megabyte is far beyond what Claude writes.
const INPUT_LIMIT = 1024 * 1024;
// Lines of problems in the reason, past which one more says how many were left out: a card has at most ten, but an
// answer can hold many cards.
const REASON_LINES = 20;
const LANGUAGES = ['it', 'en'];

// The sentences, loaded only for an answer with a wrong card or for a failure.
let t = null;
async function translate() {
  if (!t) {
    const { translator } = await import('./i18n.mjs');
    const load = (language) => JSON.parse(fs.readFileSync(new URL(`./locales/${language}.json`, import.meta.url), 'utf8'));
    const language = LANGUAGES.includes(process.env.ZORDON_CC_LANG) ? process.env.ZORDON_CC_LANG : 'en';
    const english = load('en');
    t = translator(language, language === 'en' ? english : load(language), english);
  }
  return t;
}

// Text for the line on stderr when what failed may be format.mjs: no control or format characters, short.
const plain = (text) => [...String(text).replace(/[\p{Cc}\p{Cf}]/gu, '?')].slice(0, 300).join('');
const failure = (why) => ({ failure: why });

// The input, or null when it is over the cap. Past the cap the rest is still read and dropped, so that Claude Code is
// never left writing into a closed pipe.
async function readInput() {
  const chunks = [];
  let size = 0;
  for await (const chunk of process.stdin) {
    size += chunk.length;
    if (size <= INPUT_LIMIT) chunks.push(chunk);
  }
  return size <= INPUT_LIMIT ? Buffer.concat(chunks).toString('utf8') : null;
}

// The reason of the block: what to do, then each problem with its card, counted from 1 in the answer, and its line,
// counted from the first line inside the card.
function reason(cards, say) {
  const wrong = cards.map((card, i) => ({ number: i + 1, errors: card.errors })).filter((card) => card.errors.length);
  const lines = wrong.flatMap(({ number, errors }) => errors.map((e) => `${e.line
    ? say('stop.place', { card: number, line: e.line })
    : say('stop.card', { card: number })}: ${say(e.code, e.params)}`));
  const more = lines.length - REASON_LINES;
  if (more > 0) lines.splice(REASON_LINES, more, say('card.moreProblems', { count: more }));
  return [say('stop.errors', { count: wrong.length }), ...lines].join('\n');
}

async function answer() {
  const text = await readInput();
  if (text === null) return failure({ code: 'stop.inputTooLarge', params: { mb: INPUT_LIMIT / 2 ** 20 } });
  let input;
  try {
    input = JSON.parse(text);
  } catch {
    return failure({ code: 'stop.inputUnreadable' }); // not the error's message: JSON.parse quotes the input
  }
  if (input?.stop_hook_active === true) return null;
  const message = input?.last_assistant_message;
  if (typeof message !== 'string') return failure({ code: 'stop.noMessage' });
  if (!message.includes('handoff')) return null;
  const { readCards } = await import('./format.mjs');
  const cards = readCards(message);
  if (cards.every((card) => card.errors.length === 0)) return null;
  return { out: { decision: 'block', reason: reason(cards, await translate()) } };
}

// The line on stderr: in the person's language, or in English when the catalogs are what failed.
async function diagnostic(why) {
  try {
    const say = await translate();
    return say('stop.notChecked', { why: typeof why === 'string' ? plain(why) : say(why.code, why.params) });
  } catch {
    return `Zordon: the check of the handoff card did not run on this answer (${plain(typeof why === 'string' ? why : why.code)}).`;
  }
}

answer().catch((e) => failure(`${e?.name ?? 'Error'}: ${e?.message}`)).then(async (result) => {
  if (result?.out) process.stdout.write(JSON.stringify(result.out));
  if (result?.failure) {
    process.stderr.write(`${await diagnostic(result.failure)}\n`);
    process.exitCode = 1;
  }
});
