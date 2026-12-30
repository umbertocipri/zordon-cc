// Zordon: a local page, the Command Center, that reads the conversations Claude Code saves on disk and shows, per
// project, the tasks, where each one stopped and the prompt to resume it, in the order the user's goals give them.
// No model is called: everything comes from the saved transcripts, the plan files, git and what the user decided.
// Run with: node server.mjs   (no dependencies)

import http from 'node:http';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { once } from 'node:events';
import { execFile, spawn } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { DEFAULT_PORT, HomeError, portOf, readConfig, turnsItselfOn, zordonHome } from './plugin/method/home.mjs';
import { NAME, dataPrint, isOnData, isSilentOnData, logFile, portInUse, runningFile, runningPort, whoStays } from './plugin/method/running.mjs';
import { translator } from './plugin/method/i18n.mjs';
import { callDigest } from './plugin/method/call.mjs';
import { chosenTalk, languageName, projectOptions, talkOptions } from './plugin/method/talk.mjs';
import { isFree, methodOf, namedRules, nearestFolder, registerPlaces, unfinishedIn, wayDown, REGISTER_FILES, REGISTER_KEYS, REGISTER_MAX } from './plugin/method/project.mjs';
import { bugRow, headingOf, highestInPast, highestNumber, markdownLines, ownPrompt, proposalsIn, sectionEnd, shownTitle, tableUnder, ENTRY_HEADING, ENTRY_NUMBER, ENTRY_TITLE_MAX, PAST, PROPOSAL_SECTIONS } from './plugin/method/registers.mjs';
import { withBatch, withChoice, withFields } from './plugin/method/edit.mjs';
import { FONTS, PAGE } from './public/files.mjs';
import { checkCommitMessage, checkPlan, checkRequest, hasUnknownChoices, isDay, matches, projectChoices, readCards, readHeader, readManifest, registerProblem, waitUnread, shorten, CARD_FIELDS, CARD_CONTROL, MARK_NAMES, MAX_BATCHES, REVIEW_DIGITS, READ_LIMIT } from './plugin/method/format.mjs';

const run = promisify(execFile);
const ROOT = path.dirname(fileURLToPath(import.meta.url));
// Bump when parseSession changes what it extracts, or the names it gives it (9: the marks of every user message and
// of the prompts a conversation ends with, with their times; 10: the time of every user message, and of every restart
// prompt, marked or not; 11: the latest mark and review of the whole conversation apart from the prompt shown, the
// mark of a message from its last line, short next-step prompts; 12: what the handoff cards say, see noteCard; 13: the
// times a card gave its title again, and when the title before it was given; 14: the steps of the cards, what each
// said of the wait; 15: the cards read in the answer as written, and a card on a line whose time is no time at the last
// one before it; 16: the problems of every card of a conversation, each with its time, and the goals decided before the
// latest; 17: the marks read with the product's new name and its old one, see MARK_NAMES; 18: whether the conversation
// went past the prompt it shows, promptOvertaken; 19: a manual task's mark only on a line of its own, see TASK_MARK; 20:
// only a valid time for the first and last activity, the messages and the prompts, see parseSession; 21: neither a card
// left out whole nor the summary of a compacted conversation goes past the prompt, see leftOutWhole; 22: whether no
// valid time came before the first message, startUnknown; 23: a conversation with no valid time takes its file's, see
// parseSession; 24: a mark on a line of its own after any line break, and a manual task's mark with any space around
// it, see LINE_BREAKS; 25: a plan only read or named by a conversation started with a chain mark of its own is not its
// plan, see parseSession; 26: whether a conversation edited its plan, planEdited, and a plan it only read or named is let
// go when its piece of work is a chain's, see buildProject; 27: the prompt of a conversation with a handoff card offered
// before its latest six answers, and the cards read before any valid time, see parseSession; 28: the place of an answer
// with no valid time that offered the prompt shown, untimedOffer, see parseSession; 29: every offer of a restart prompt
// with its id, its time or the bounds of it and what the conversation did after it, the fingerprints of the lines of
// the person's messages that can hold a prompt, and which of them are copies, see parseSession; 30: why the latest offer
// is not the prompt shown when none is, notShownBy, see parseSession; 31: the anchors of the long lines of those
// messages, see anchorsOf; 32: the handoff cards of the conversation in their order, cards, see parseSession; 33: a
// request for Codex also from a `codex exec` command, and the answer file it names, reviewFile, see parseSession; 34:
// that command only when the shell would run it, see codexReviewRef; 35: the answer file the request asks for, kept
// whole or not at all, and a launch's in the folder Codex works in, see verdictOf; 36: a mark with the person's words
// below it, see markOf; 37: no mark from an indented block of code, nor among userMarks from a compaction's summary;
// 38: the plans whose header the conversation changed, planHeaders, see headerChanged; 39: a plan's name with a dot, a
// space or an accent in it, see plansIn; 40: every change to a plan's header in its order, with its time, a line of the
// plan's text apart, see headerChanged, and those of the subagents, see parseSubagent).
const CACHE_VERSION = 40;
// Bump when analyzePlan, or the rules it uses (statusZone, batchesBySign…), find something else, or keep
// it under other names (2: the count of batches done, no longer a sentence in one language; 3: the method's header,
// its status and its batches, see headerStatus; 4: of a header plan, only the batches still to do feed the check, and
// whether it has a header; 5: the title of a header plan only below its header, on one line, see PLAN_TITLE; 6: the
// plan's id, from a header that reads, see analyzePlan; 8: why a plan counts no batch, noBatches, see headerStatus; 9: the
// title and the day a header gives, title and created, see analyzePlan; 10: the prompt of its next step, step, see
// stepOf; 11: the batches by name, batches, see headerStatus; 12: no title from a comment of a top block that is not the
// method's, nor from a block of code, see analyzePlan; 13: the characters that join two others kept in titles, see
// shorten; 14: the title of a header with an error elsewhere, see analyzePlan; 15: the id too, and what each batch
// waits for from the person, waitingFor, see headerStatus; 16: what must be true for the plan to be done, doneWhen, see
// analyzePlan; 17: the batches of a plan without the header by their signs alone, see batchesBySign, and of a header
// plan the batches doing among the open ones, see headerStatus; 18: the words a plan without the header closed itself with,
// closedInWords, see there; 19: the signs of a plan without the header in all of its top, and in no block of code nor in the
// block of another tool, see statusZone; 20: a batch done only when all the signs of its row say so, and the rows of the
// table of the status whose code is not recognised, see batchesBySign and isBatchToo; 21: the phases, the one of each batch, and the
// branch a header names, see headerStatus and analyzePlan).
const PLANS_VERSION = 21;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DAY = 86400000;
const BRIEF = process.argv.includes('--brief'); // the session-start brief only reads: it never writes the state

// ---------- writing files ----------

// Each write goes to a side file renamed over the old one, so the page and the brief never read half a file.
// Writes to the same file run one after the other, each with the data as it is by then: an older one never lands last.
const pendingWrites = new Map();
function writeJson(file, data, indent = 2) {
  const done = (pendingWrites.get(file) || Promise.resolve()).catch(() => {}).then(async () => {
    const tmp = `${file}.${process.pid}.${crypto.randomBytes(3).toString('hex')}.tmp`;
    try {
      await fsp.writeFile(tmp, JSON.stringify(data, null, indent));
      await fsp.rename(tmp, file);
    } catch (e) {
      await fsp.rm(tmp, { force: true }).catch(() => {}); // a side file left half written would only pile up
      throw e;
    }
  });
  pendingWrites.set(file, done);
  return done;
}

// ---------- dates ----------

const localDate = (d) => d.toLocaleDateString('sv-SE'); // the local date, as 2026-12-01
// Whether a value is a time that can be read, as the transcripts and the server write them: the times kept in the
// summary of the conversations, and those of the person's choices in state.json (see repairTimes).
const isTime = (v) => typeof v === 'string' && v.length <= 40 && !isNaN(Date.parse(v));
// Days from today to a YYYY-MM-DD date, both taken as local days: negative when past, null when there is no date.
function daysTo(date) {
  if (!date) return null;
  const [a, m, g] = date.split('-').map(Number);
  return Math.round((new Date(a, m - 1, g) - new Date().setHours(0, 0, 0, 0)) / DAY);
}
// The moment a day begins here, as a time.
const startOfDay = (date) => { const [y, m, d] = date.split('-').map(Number); return new Date(y, m - 1, d).toISOString(); };
// Titles end up inside sentences ("towards “…”."): a final full stop there would be doubled.
const noFinalStop = (s) => String(s).replace(/[\s.]+$/, '');

// ---------- words: what the server says, in the language chosen ----------

// The languages Zordon speaks, each with the locale its dates are written in (en-GB: the day before the month, the
// hours from 0 to 23, as in Italian). Their sentences are in locales/<language>.json, composed by the translator the
// checker uses too; a sentence missing from a catalog is said in English.
const LOCALES = { it: 'it-IT', en: 'en-GB' };
const catalogOf = (language) => JSON.parse(fs.readFileSync(path.join(ROOT, 'locales', `${language}.json`), 'utf8'));
const CATALOGS = Object.fromEntries(Object.keys(LOCALES).map((language) => [language, catalogOf(language)]));
// One per language, made once: its code, its locale, its sentences (t) and the way it joins a list ("L2, L3 and L4").
const LANGUAGES = Object.fromEntries(Object.entries(LOCALES).map(([code, locale]) => {
  const list = new Intl.ListFormat(locale, { type: 'conjunction' });
  return [code, { code, locale, t: translator(code, CATALOGS[code], CATALOGS.en), list: (xs) => list.format(xs) }];
}));

// The params of a day inside a sentence: the date as the language writes it ("6 December", with the year only when it
// is not this one) and the day of the month, on which a catalog can choose its words (an article, in Italian).
function dayParams(lang, date) {
  const [y, m, d] = date.split('-').map(Number);
  return { day: d, date: new Date(y, m - 1, d).toLocaleDateString(lang.locale,
    { day: 'numeric', month: 'long', ...(y !== new Date().getFullYear() && { year: 'numeric' }) }) };
}
// A moment said the way one would say it: "at 01:50", "tomorrow at 01:50", "Sunday 6 at 13:00".
function dayAndTime(lang, t) {
  const day = Math.round((new Date(t).setHours(0, 0, 0, 0) - new Date().setHours(0, 0, 0, 0)) / DAY);
  return lang.t('time.at', { day, time: t.toLocaleTimeString(lang.locale, { hour: '2-digit', minute: '2-digit' }),
    weekday: t.toLocaleDateString(lang.locale, { weekday: 'long', day: 'numeric' }) });
}

// ---------- the person's folder (see plugin/method/home.mjs) ----------

// Why the server cannot go on, in one line, which its window shows last: an error can quote a file with line breaks of
// its own. Output to a pipe is written in the background: the exit waits for it.
async function stopFor(message) {
  await new Promise((done) => process.stderr.write(message.replace(/\s*\n\s*/g, ' ') + '\n', done));
  process.exit(1);
}
const HOME_PROBLEMS = { folder: 'log.homeNotWhole', config: 'log.configUnreadable', port: 'log.portWrong' };
// What `read` finds in the person's folder. When it cannot be used, the server says why, in the language of `lang`, and
// stops: with another folder, other settings or another port in its place it would work on the wrong data, or write over
// the projects the person follows.
async function fromHome(read, lang) {
  try {
    return read();
  } catch (e) {
    if (!(e instanceof HomeError)) throw e;
    return stopFor(lang().t(HOME_PROBLEMS[e.reason], e.params));
  }
}
// Said in English until the settings are read: the language is one of them.
const inEnglish = () => LANGUAGES.en;

const { folder: HOME, configFile: CONFIG_FILE } = await fromHome(zordonHome, inEnglish);
const DATA = path.join(HOME, 'data');
const STATE_FILE = path.join(DATA, 'state.json');
const CACHE_FILE = path.join(DATA, 'cache.json');
const PLANS_FILE = path.join(DATA, 'plans-cache.json');

// ---------- settings (config.json, also written by the page) ----------

// Without config.json the page still opens, with nothing followed yet: everything can be set up from the page.
// "removed" keeps the projects no longer followed, whole, so that adding the same folder again brings back its id,
// and with it the state of its tasks (state.json keys them by id). A key Zordon no longer knows, left by an older version,
// stays in the file and is never read.
// A project's goals: the ids of those it leads to (see goalsOf), none when it is missing.
// taskNotifications: whether the signals of the plugin are looked at (see tellDue), for the page to notify them.
// autoStart: whether the plugin turns Zordon on when a conversation starts (see plugin/method/turn-on.mjs).
// look: the colours of the window, one of LOOKS (see fillPage).
// Three settings have no default here, since a missing one says something: language (see savedLanguage), guide, and talk,
// how the person chose that Claude talks (see plugin/method/talk.mjs). The plugin reads language and talk from the file by
// itself (see BY_HAND).
const DEFAULTS = { port: DEFAULT_PORT, autoStart: true, claudeLimits: true, taskNotifications: false, activeDays: 10, look: 'auto',
  user: { name: '' }, projects: [], removed: [] };
function loadConfig() {
  const saved = readConfig(CONFIG_FILE);
  if (!saved) return structuredClone(DEFAULTS);
  return { ...structuredClone(DEFAULTS), ...saved, user: { name: String(saved.user?.name ?? '') },
    projects: Array.isArray(saved.projects) ? saved.projects : [], removed: Array.isArray(saved.removed) ? saved.removed : [] };
}
// Replaced as a whole by each change the page confirms (see change), never edited in place.
let config = await fromHome(loadConfig, inEnglish);

// The settings taken from the file as it is now: before each page, whose language is one of them (see respond), and before
// each change, which writes the whole file. What Zordon read at its start would undo what was written since. The guide has
// the person write port and autoStart by hand, or Claude for them; language and talk reach Claude from the file, at each
// conversation (see plugin/method/start.mjs), so the page must show the same ones. One taken away from the file is back to
// its default, or not chosen when it has none. A file that is gone, or that cannot be read, changes nothing.
const BY_HAND = ['port', 'autoStart', 'language', 'talk'];
function takeByHand() {
  let saved = null;
  try { saved = readConfig(CONFIG_FILE); } catch { /* said when Zordon turns on, see plugin/method/turn-on.mjs */ }
  if (saved) config = { ...config, ...Object.fromEntries(BY_HAND.map((k) => [k, { ...DEFAULTS, ...saved }[k]])) };
}

// Light, dark, or as the computer; a look written by hand that is none of these counts as none chosen.
const LOOKS = ['light', 'dark', 'auto'];
const lookOf = ({ look }) => (LOOKS.includes(look) ? look : DEFAULTS.look);

// The language the user chose, null until one is saved (a first start, a config.json written by hand). Until then the
// page's texts follow the browser (see requestLanguage), and everything else is said in English.
const savedLanguage = ({ language } = config) => (Object.hasOwn(LANGUAGES, language) ? language : null);

// Whether the guide of the first start is open: as its field says, true from its first answer and false from either of its
// last two buttons (see editSettings). Without the field, it is open for who has never followed a project, and done for
// whoever used Zordon before there was a guide.
const guideOpen = ({ guide, projects, removed }) => (typeof guide === 'boolean' ? guide : !projects.length && !removed.length);
// How Claude talks with the person: each option with its levels and the one that holds, for the page to show and choose.
const TALK = talkOptions();
function talkShown() {
  const { languageName: named = '', ...chosen } = chosenTalk(config, TALK);
  return { options: TALK.map(({ id, levels, default: usual }) => ({ id, levels: Object.keys(levels), level: chosen[id] ?? usual })), languageName: named };
}
// Where a project stands with the method, asked once at every build for all the page says of it (see workShown and lacksOf), so
// that no two sentences disagree: what the plugin answers (see methodOf in project.mjs); `real`, the folder it was asked of,
// missing when that is gone; and `own`, why Zordon would not prepare it today (see ownWay), asked only where no manifest is
// found: one put there by hand holds all the same.
async function methodStanding({ path: folder }) {
  const real = await fsp.realpath(folder).catch(() => null);
  if (!real) return { situation: 'none' };
  const found = await methodOf(real);
  return { real, ...found, own: found.root ? null : await ownWay(real) };
}
// How Claude works in a project, as its manifest says: every option with the level that holds there, and whether the
// project chose it (`unread`, when what it chose cannot be read: the level is the starting one, unless projectChoices gives
// another), and `free`, whether the page can write it (see editWork). Who reviews also says `named` when the choice of a
// reviewer of one's own writes a name (see reviewerName) that is not the one the option already says. The manifest is the one
// a conversation started in that folder gets (see methodStanding); when it is in a folder above, that is in `from`. The state
// is none, ok, unknown (something among its choices cannot be read) or broken. Null where there is nothing to say: a folder
// that is gone, or one that holds other projects and has no manifest.
const WORK = projectOptions();
const METHOD_FILE = '.claude/method.json';
// The name the manifest's reader takes for a reviewer of one's own, or null: it judges the manifest's name and the one Zordon
// remembers alike.
const namedReviewer = (reviewer) => { const { level, value } = projectChoices({ reviews: { reviewer } }).reviewer ?? {}; return level === 'named' ? value : null; };
// Who reviews when the person chooses a reviewer of one's own, as the page shows it and editWork writes it: the one the manifest
// names now, else the last one Zordon wrote another over in this manifest, at `real`, else Codex.
const reviewerName = (manifest, real) => namedReviewer(manifest?.reviews?.reviewer) ?? namedReviewer(writes.reviewers[real]) ?? 'codex';
// The real path of a project's manifest, by which writes.json knows it, or the path as it is when there is none to follow.
function manifestAt(root) {
  const file = path.join(root, METHOD_FILE);
  try { return fs.realpathSync.native(file); } catch { return file; }
}
function workShown({ real, own, situation, root, manifest = null }) {
  if (!real || own?.[0] === 'files.holdsOthers') return null;
  const state = situation !== 'method' ? situation : hasUnknownChoices(manifest) ? 'unknown' : 'ok', chosen = root ? projectChoices(manifest) : {};
  const options = WORK.map(({ id, default: usual }) => ({ id, level: usual, ...chosen[id], ...(chosen[id] && !chosen[id].unread && { chosen: true }) }));
  // Who reviews is chosen only where the manifest says where the reviews are, which is not the page's to decide.
  const here = situation === 'method' && root === real;
  const named = root && reviewerName(manifest, manifestAt(root)), other = (o) => o.id === 'reviewer' && named && named !== (o.value ?? 'codex') && { named };
  return { state, options: options.map((o) => ({ ...o, ...other(o), ...(here && (o.id !== 'reviewer' || manifest.reviews) && { free: true }) })), ...(root && root !== real && { from: root }) };
}
// The language of what the server says outside a request: the brief, its log.
const ownLanguage = () => LANGUAGES[savedLanguage() ?? 'en'];

const PORT = await fromHome(() => portOf(CONFIG_FILE, config), ownLanguage);

// ---------- the port: one Zordon for each data folder, whatever the port ----------

// The version that runs: read once, since an update changes the files under a server that goes on running.
const { version: VERSION } = JSON.parse(fs.readFileSync(path.join(ROOT, 'plugin', '.claude-plugin', 'plugin.json'), 'utf8'));
// The server takes its port before it opens any file of data/ or writes anything, so that a second one on the same data
// finds it taken and leaves them alone. Requests can arrive from then on: each waits until the data are read (see
// answer), as a page opened together with the server does.
const server = BRIEF ? null : http.createServer(answer);
const ready = Promise.withResolvers();

// Nothing is wrong when Zordon is already on with these data: the server says where, and leaves. It leaves also when that
// one does not answer: as long as it is there, it can save them.
async function leaveTo(who, port) {
  const url = `http://localhost:${port}`;
  if (isSilentOnData(who, port, HOME)) await stopFor(ownLanguage().t('log.silent', { url }));
  if (!isOnData(who, HOME)) return;
  const message = ownLanguage().t('log.alreadyOn', { url });
  await new Promise((done) => process.stdout.write(message + '\n', done));
  process.exit(0);
}
async function takePort(again = true) {
  try {
    server.listen(PORT, '127.0.0.1');
    await once(server, 'listening');
  } catch (e) {
    const say = ownLanguage().t;
    if (e.code !== 'EADDRINUSE') await stopFor(say('log.portNotTaken', { port: PORT, problem: e.message, file: CONFIG_FILE }));
    const who = await whoStays(PORT, HOME);
    if (who.is === 'nobody' && again) return takePort(false); // whoever had it has just ended
    await leaveTo(who, PORT);
    await stopFor(say(who.is === 'oldZordon' ? 'log.portOldZordon' : 'log.portTaken', { port: PORT, file: CONFIG_FILE }));
  }
}
if (!BRIEF) {
  await takePort();
  // Zordon can be on with these data at another port, when the one in the settings was changed while it ran.
  const other = runningPort(HOME);
  if (other !== null && other !== PORT) await leaveTo(await whoStays(other, HOME), other);
  // Read again: a server that was ending may have saved a setting since.
  config = await fromHome(loadConfig, ownLanguage);
}

// Made on the first start, for the person alone: on a computer with several accounts the others cannot read the files.
// A folder already there is left as it is. The brief makes none: it runs in every conversation, also where Zordon has
// never been turned on.
if (!BRIEF) {
  try {
    fs.mkdirSync(DATA, { recursive: true, mode: 0o700 });
  } catch (e) {
    await stopFor(ownLanguage().t('log.dataNotMade', { folder: DATA, problem: e.message }));
  }
  await writeJson(runningFile(HOME), { port: PORT, pid: process.pid })
    .catch((e) => console.error(ownLanguage().t('log.runningNotSaved', { file: runningFile(HOME), problem: e.message })));
}
const DATA_PRINT = BRIEF ? null : dataPrint(HOME);

// ---------- state (what the user decided: goals, task fields, manual tasks, discarded prompts) ----------

// The shape of state.json has a number. A file without one, or with a number newer than this server knows, comes from
// another version of Zordon: it is not read, and nothing is written, until it is put right (refuseForeignData).
const STATE_VERSION = 8;
// Step n turns a state of version n - 1 into one of version n, keeping every key and field. A state read in an older
// shape is written in the new one as the page's server starts, before it answers anything (see the end of this file).
const STATE_MIGRATIONS = {
  // A task can hold `conflicts`: for a field its former keys saved differently, every value once with the keys that
  // saved it (see absorb).
  // Nothing in the file changes; the number keeps an older server, which would not show them, from using these data.
  2: (saved) => saved,
  // A task holds `decidedAt`: when the page chose each of its goal, due, title, readyWhen, status and by, since a handoff
  // card can decide them too and the latest decision counts (see pageDecision). A choice saved before has no time of
  // its own: it counts as made at the moment of this step, legacyUntil, so that only a card written after the upgrade
  // can replace it. Written once, never moved: a later moment would let an old choice beat cards written after it.
  3: (saved) => ({ ...saved, legacyUntil: new Date().toISOString() }),
  // Nothing in the file changes: the number goes with version 4 of the summary (see SUMMARY_MIGRATIONS), so that an
  // older server stops at this file before it can set that summary aside.
  4: (saved) => saved,
  // Nothing in the file changes here either: the number goes with version 5 of the summary, which keeps the plan a
  // conversation only read, with a mark that says so (planRead). An older server stops at this file before it can set
  // that summary aside as unreadable.
  5: (saved) => saved,
  // Nothing in the file changes here either: the number goes with version 6 of the summary, which keeps the answer file
  // of a request for Codex (reviewFile). An older server stops at this file before it sets the summary aside.
  6: (saved) => saved,
  // Nothing in the file changes here either: the number goes with version 7 of the summary, which keeps the id of a
  // conversation's plan. From this version the choices of a plan with an id are saved under it (`plan:<id>`), where
  // the first build moves those saved under the name of its file (see moveFormerKeys), and a task can hold
  // `batchWaits` (see factsOf): an older server would show the task without them. And `planPlaces` says where each
  // plan was seen last, by project and by id, { file, title }, as placeIds reads it: it is here, beside the choices, so
  // that both change in one write or not at all. Without it nothing is lost, and the next reading makes it again.
  7: (saved) => saved,
  // `wordsUntil`: from this version the words of a plan close nothing. Those that had closed one before go on closing its
  // task while all its conversations began before this moment (see closedInWords and buildProject): work finished then
  // does not come back, and a conversation begun later opens it. Written once, never moved, as legacyUntil.
  8: (saved) => ({ ...saved, wordsUntil: new Date().toISOString() }),
};
const emptyState = () => ({ version: STATE_VERSION, goals: [], tasks: {}, discarded: {} });
const newId = (used) => { let id; do id = crypto.randomBytes(4).toString('hex'); while (used.has(id)); return id; };

// The fields of a task the page decides with the time of its choice (decidedAt, see editTask), as a card decides them
// too: the goal, the deadline (due), the title, "done when" (readyWhen), the status and the date of a wait (by).
const DECISIONS = ['goal', 'due', 'title', 'readyWhen', 'status', 'by'];

// The times of the person's choices in a state just read, set right in place. A time that cannot be read would count
// as the first moment of all (see timeOf), and any card, however old, would replace the choice. So it takes the moment
// from which the cards count (legacyUntil), as a choice saved before the cards does (see pageDecision); a time without
// a value, a field cleared or a status set back to automatic, keeps saying so. A decidedAt that is not a set of times
// goes, and its task's choices count from that moment too; a time kept for a field the page does not decide goes. Every
// value chosen stays. When a choice needs that moment and the state has none that can be read, it is now: the state
// is then written before the server answers anything (see loadState), so that it stays the same at every start.
// Returns what was set right, each as "task field", for the log.
function repairTimes(s) {
  const fixed = [];
  if (s.legacyUntil !== undefined && !isTime(s.legacyUntil)) {
    fixed.push('legacyUntil');
    delete s.legacyUntil;
  }
  const cutoff = () => (s.legacyUntil ??= new Date().toISOString());
  for (const [key, f] of Object.entries(s.tasks || {})) {
    if (f === null || typeof f !== 'object') continue;
    const d = f.decidedAt;
    if (d !== undefined && (d === null || typeof d !== 'object' || Array.isArray(d))) {
      fixed.push(`${key} decidedAt`);
      delete f.decidedAt;
    }
    for (const [field, at] of Object.entries(f.decidedAt || {})) {
      if (DECISIONS.includes(field) && isTime(at)) continue;
      fixed.push(`${key} decidedAt.${field}`);
      if (DECISIONS.includes(field)) f.decidedAt[field] = cutoff();
      else delete f.decidedAt[field];
    }
    for (const [field, kept] of Object.entries(f.conflicts || {})) {
      for (const c of Array.isArray(kept) ? kept : []) {
        if (c === null || typeof c !== 'object' || !Object.hasOwn(c, 'at') || isTime(c.at)) continue;
        fixed.push(`${key} conflicts.${field}`);
        c.at = cutoff();
      }
    }
    if (DECISIONS.some((field) => Object.hasOwn(f, field) && !f.decidedAt?.[field])) cutoff();
  }
  if (fixed.length) cutoff(); // the log says from when the choices set right count
  return fixed;
}

// { state, current }, or { foreign: true } for the data of another version. A missing file is an empty state, marked
// missing, and so is one that cannot be read, marked unreadable: the brief must not take it for a person with no goals
// (see brief). current: whether the file on disk already has this server's number and needs nothing set right (see
// repairTimes); false when it is to be written as the server starts (see the end of this file).
function loadState() {
  let saved, problem = null;
  try {
    saved = JSON.parse(fs.readFileSync(STATE_FILE, 'utf8'));
    if (saved === null || typeof saved !== 'object' || Array.isArray(saved)) problem = ownLanguage().t('log.notAnObject');
  } catch (e) {
    // Whoever never chose anything on the page has no file, and can have plans that closed in words all the same.
    if (e.code === 'ENOENT') return { state: STATE_MIGRATIONS[8](emptyState()), current: false, missing: true };
    problem = e.message;
  }
  if (problem) {
    // A file that cannot be read is copied aside rather than overwritten at the next save (the brief only reads).
    if (!BRIEF) {
      const aside = `${STATE_FILE}.unreadable-${Date.now()}`;
      fs.copyFileSync(STATE_FILE, aside);
      console.error(ownLanguage().t('log.stateUnreadable', { problem, aside }));
    }
    return { state: emptyState(), unreadable: true };
  }
  const v = saved.version;
  if (!Number.isInteger(v) || v < 1 || v > STATE_VERSION) return { foreign: true };
  for (let n = v + 1; n <= STATE_VERSION; n++) saved = STATE_MIGRATIONS[n](saved);
  const state = { ...emptyState(), ...saved, version: STATE_VERSION };
  const cutoff = state.legacyUntil, fixed = repairTimes(state);
  if (fixed.length && !BRIEF) {
    console.error(ownLanguage().t('log.stateTimesRepaired', { fields: fixed.join(', '), cutoff: state.legacyUntil }));
  }
  return { state, current: v === STATE_VERSION && !fixed.length && state.legacyUntil === cutoff };
}

// The data of another version: before any other file of data/ is opened, the server says so and stops, and the brief
// says it in its one line, in a followed project only, and on stdout, because the hook throws stderr away. Neither
// writes anything.
async function refuseForeignData() {
  const message = ownLanguage().t('log.foreignData', { file: STATE_FILE });
  if (BRIEF) {
    const project = await briefProject();
    if (project) await new Promise((done) => process.stdout.write(JSON.stringify({ systemMessage: message }), done));
    process.exit(0);
  }
  await stopFor(message);
}

// Like config, replaced as a whole by each confirmed change (see change).
const loaded = loadState();
if (loaded.foreign) await refuseForeignData();
let { state } = loaded;
// Whether state.json on disk has this server's number, which an older server checks before it opens any other file of
// data/. False while the file is unreadable, and at the start for one missing, older or with times set right (see
// repairTimes), which the start writes before anything else: then the next change writes it even if nothing in it
// changed (see change), and saveSummary asks for that change before it writes the summary in a newer shape.
let stateFileCurrent = loaded.current === true;

// ---------- reading one saved conversation ----------

// Blocks the harness adds around what the user typed: removed before comparing texts.
const NOISE = /<(ide_opened_file|ide_selection|system-reminder|task-notification|local-command-stdout|local-command-caveat|command-name|command-message|command-args|command-stdout)>[\s\S]*?<\/\1>/g;
const cleanUser = (s) => s.replace(NOISE, '').replace(/<\/?pasted_content[^>]*>/g, '').trim();
// A text on one line: each run of spaces and line breaks made one space.
const oneLine = (s) => s.replace(/\s+/g, ' ').trim();
// The first 120 characters on one line: enough to recognise a pasted restart prompt.
const head = (s) => oneLine(s).slice(0, 120);
// A mark is read with either name of the product, its own and the one it had before (see MARK_NAMES): the conversations
// keep the marks as they were written. The names are a group that captures nothing, so the readers count the groups of
// these expressions as they did with one name.
const MARK_NAME = `(?:${MARK_NAMES.join('|')})`;
// A line of a message ends where the flag m of a regular expression ends it: at LF, at CR, and at U+2028 and U+2029,
// which a pasted text can bring; CRLF counts as one, since nothing stands between its two. A space on a line is any
// character trim removes except those: a non-breaking space copied with the text too. TASK_MARK and markOf read a line
// the same way, so the mark the summary keeps of a conversation is the one it counted while its file was there.
const LINE_BREAKS = ['\n', '\r', '\u2028', '\u2029'];
const SPACE = String.raw`[^\S\n\r\u2028\u2029]`;
// The last line of the prompt a manual task is started with. A conversation that opens with it belongs to the task.
// It counts on a line of its own, wherever that line is: the server writes it at the very end, after the user's own
// notes, and the person may still type below it before sending. Quoted inside a sentence, as in a question about it, it
// is not the message's own. The last one in the message counts.
const TASK_MARK = new RegExp(String.raw`^${SPACE}*\(${MARK_NAME}, task ([a-f0-9]{8})\)${SPACE}*$`, 'gm');
// The id of the manual task a text names with its mark (see TASK_MARK), or null.
const taskIn = (text) => [...(text || '').matchAll(TASK_MARK)].pop()?.[1] || null;
// The mark a prompt ends with, of any kind: (zordon-cc, task a1b2c3d4), (zordon-cc, step onboarding/L3)… It tells what
// the conversation started with that prompt will work on. It is 120 characters at most, whatever the name it carries,
// so what follows the name is shorter after a longer one: a longer mark is not a mark, and cut short it would say
// something else.
const MARK_MAX = 120;
const ENDING_MARK = new RegExp(String.raw`\((?:${MARK_NAMES
  .map((name) => String.raw`${name}, [^()\n]{1,${MARK_MAX - name.length - '(, )'.length}}`).join('|')})\)$`);
const endingMark = (text) => text?.match(ENDING_MARK)?.[0] || null;
const MARK_LINE = new RegExp('^' + ENDING_MARK.source); // a line that is a mark and nothing else
const OWN_LINE_MARK = new RegExp(`^${SPACE}*${ENDING_MARK.source.slice(0, -1)}${SPACE}*$`, 'm');
// The mark a message carries: its last line, when that whole line is a mark, as a prompt ends. The person may type below
// the prompt before sending it: without a mark there, the last line of its own that is a mark that links (see linkOf)
// counts, outside fenced blocks, where a prompt is quoted, as in the summary of a compacted conversation (B104). A mark
// inside a sentence, as an example or in a question, is not the message's own. A manual task's mark counts on any line
// of its own, in a fenced block too (see TASK_MARK), when no other does. The summary of the conversations keeps the mark
// of the first message, so that the steps of a plan can be told from the conversations that worked on them even once
// those are gone; a task's mark kept there keeps a gone one in its task, and so does the task kept apart when a mark of
// another kind ends the message (taskRef, see updateSummary).
function markOf(message) {
  const last = message.slice(Math.max(...LINE_BREAKS.map((br) => message.lastIndexOf(br))) + 1).trim();
  if (MARK_LINE.test(last)) return last;
  if (!OWN_LINE_MARK.test(message)) return null; // most messages: their lines are not gone over
  const above = markdownLines(message.replace(/\r\n?|[\u2028\u2029]/g, '\n'))
    .findLast(({ line, fenced }) => !fenced && /^ {0,3}\S/.test(line) && MARK_LINE.test(line.trim()) && linkOf(line.trim()));
  return above?.line.trim() || [...message.matchAll(TASK_MARK)].pop()?.[0].trim() || null;
}
// The review a request for Codex is about, { ref, file }: the review's number, R-7, and the answer file the request asks
// Codex to write, with the path written before its name, as in reviews/feedback-R-7.md (R-56 C1 to C4). The path tells
// the board where the verdict is (see roundOf); file is null when where the path starts cannot be told, and the
// round then shows no bar rather than one read from a guessed file. A request can name other verdicts too, to compare or
// to read: the one it asks for is the one of the request file it names (request-R-8.md), or the only review whose
// verdict it names. Null when that cannot be told: two requests, or two verdicts and no request; and the file is null
// when that review's verdict is written at two paths that are not the same file's (see below).
// Where the path starts: inside quotes or backticks closed right after the name, at the opening one, so the path keeps
// its spaces ('team notes/reviews/feedback-R-7.md'); otherwise at the space or punctuation before it, as the shell
// reads a word. Two unquoted paths have no file, since where they start cannot be told: one whose space follows a word
// with a slash, which may be the path's first part (/Users/me/My Projects/feedback-R-7.md), and one after any other
// character (~/x/feedback-R-7.md). An unquoted relative path with a space after a word without one, as in "write team
// notes/reviews/feedback-R-7.md", reads from "notes": no reading of the text can tell that "team" belongs to it.
// Read in one pass: each name is found by its fixed start, and the walk back to where its path starts stops at the
// end of the previous name, so a long text costs its length, whatever runs of path characters it holds.
const VERDICT_NAME = new RegExp(String.raw`feedback-(R-\d{1,${REVIEW_DIGITS}})\.md`, 'g');
const REQUEST_NAME = new RegExp(String.raw`request-(R-\d{1,${REVIEW_DIGITS}})\.md`, 'g');
const PATH_CHAR = /[\w./-]/, QUOTES = '"\'`', PATH_BEFORE = ' \t\r\n([{<>:,;=*|';
function verdictOf(text) {
  const names = [];
  let from = 0; // the end of the previous name: no walk back goes before it
  for (const m of text.matchAll(VERDICT_NAME)) {
    const end = m.index + m[0].length;
    let start = m.index, file = null;
    while (start > from && PATH_CHAR.test(text[start - 1])) start--;
    const quote = QUOTES.includes(text[end]) ? text[end] : null;
    let open = start - 1;
    if (quote) while (open >= from && text[open] !== quote && text[open] !== '\n') open--;
    if (quote && open >= from && text[open] === quote) file = text.slice(open + 1, end);
    else if (start === 0 || (start > from && PATH_BEFORE.includes(text[start - 1]))) {
      // After a space, the word before it: one with a slash that ends as a path does may be the path's start.
      let word = start - 1;
      while (word > from && (text[word - 1] === ' ' || text[word - 1] === '\t')) word--;
      const wordEnd = word;
      while (word > from && !/\s/.test(text[word - 1])) word--;
      const before = text.slice(word, wordEnd);
      const goesOn = (text[start - 1] === ' ' || text[start - 1] === '\t') && before.includes('/') && PATH_CHAR.test(before.at(-1));
      if (!goesOn) file = text.slice(start, end);
    }
    names.push({ ref: m[1], file });
    from = end;
  }
  if (!names.length) return null;
  const requests = new Set([...text.matchAll(REQUEST_NAME)].map((m) => m[1]));
  const reviews = new Set(names.map((n) => n.ref));
  const ref = requests.size === 1 ? [...requests][0] : requests.size === 0 && reviews.size === 1 ? [...reviews][0] : null;
  const files = [...new Set(names.filter((n) => n.ref === ref).map((n) => n.file))];
  if (!ref || !files.length) return null;
  // One full path and relative ones that are its end name one file, as in "reviews/feedback-R-7.md of the main
  // folder (/work/shop/reviews/feedback-R-7.md)", as a request booked from a worktree reads: the full path says
  // which folder.
  const full = files.filter((f) => f && path.isAbsolute(f));
  const same = full.length === 1 && files.every((f) => f && (f === full[0] || full[0].endsWith('/' + f.replace(/^\.\//, ''))));
  return { ref, file: files.length === 1 ? files[0] : same ? full[0] : null };
}

// The simple commands a shell text runs, each as its words with the quotes taken away, read as the shell reads them:
// quotes and backslashes keep their text inside one word, a # that starts a word comments out the rest of its line,
// ; & | ( ) and the end of a line end a command, and the body of a here-document (<<EOF up to the line EOF) is skipped
// whole. Redirections are left as words: what matters here is which program a command runs and what it is given.
// A quote never closed runs to the end, as data. Read once from start to end, so a long text costs its length.
function shellCommands(source) {
  const commands = [], heredocs = []; // heredocs: the [delimiter, tabs stripped] whose bodies start at the next line
  const lineEnd = (from) => (source.indexOf('\n', from) === -1 ? source.length : source.indexOf('\n', from));
  let words = [], word = null, heredocNext = null, i = 0;
  const endWord = () => {
    if (word === null) return;
    if (heredocNext) heredocs.push([word, heredocNext.tabs]);
    else words.push(word);
    [word, heredocNext] = [null, null];
  };
  const endCommand = () => { endWord(); if (words.length) commands.push(words); words = []; };
  while (i < source.length) {
    const c = source[i];
    if (c === '\\') { // a backslash keeps the next character in the word, and joins two lines when it ends one
      if (source[i + 1] !== '\n') word = (word ?? '') + (source[i + 1] ?? '');
      i += 2;
    } else if (c === "'") {
      const end = source.indexOf("'", i + 1) === -1 ? source.length : source.indexOf("'", i + 1); // a quote never closed
      word = (word ?? '') + source.slice(i + 1, end);
      i = end + 1;
    } else if (c === '"') {
      let text = '';
      for (i++; i < source.length && source[i] !== '"'; i++) {
        if (source[i] === '\\' && '"\\$`\n'.includes(source[i + 1])) { if (source[++i] !== '\n') text += source[i]; } else text += source[i];
      }
      word = (word ?? '') + text;
      i++;
    } else if (c === '#' && word === null) {
      i = lineEnd(i);
    } else if (c === '\n') {
      endCommand();
      i++;
      for (const [delimiter, tabs] of heredocs.splice(0)) { // each body ends at the line that is its delimiter alone
        while (i < source.length) {
          const end = lineEnd(i);
          const line = source.slice(i, end);
          i = end + 1;
          if ((tabs ? line.replace(/^\t+/, '') : line) === delimiter) break;
        }
      }
    } else if (c === ' ' || c === '\t') {
      endWord();
      i++;
    } else if (c === '<' && source[i + 1] === '<' && source[i + 2] !== '<') { // <<< is a here-string, a word of data
      endWord();
      heredocNext = { tabs: source[i + 2] === '-' };
      i += heredocNext.tabs ? 3 : 2;
    } else if (c === '<' || c === '>' || (c === '&' && source[i + 1] === '>')) { // 2>&1, &>log: a redirection
      endWord();
      i += '>&|'.includes(source[i + 1]) ? 2 : 1;
    } else if (';&|()'.includes(c)) {
      endCommand();
      i++;
    } else {
      word = (word ?? '') + c;
      i++;
    }
  }
  endCommand();
  return commands;
}

// The review a shell command launches, as Claude launches one (B80): a command that runs Codex on its own, `codex exec`,
// by that name or by a path that ends in it, whose words name the answer file (see verdictOf). Its prompt names that file,
// so the command is a request for that review as much as one offered in an answer for the person to paste. Only a
// command the shell would run counts, with only its own words: the same text quoted to be printed, in a comment, in the
// body of a here-document, as a commit message, or another command that names a verdict, is data (R-56 B1).
// Codex works in the folder -C (or --cd) names, or else in the shell's, which is the conversation's (cwd, from its line)
// as moved by each cd before the launch: a relative answer file is that folder's, which can be a worktree with its own
// copy of the file, and is kept as a full path; the board then reads it only inside the project (R-56 C3). A folder
// the reading cannot follow (cd -, cd ~, a variable) leaves the file unknown, and the round with no bar.
function codexReviewRef(command, cwd) {
  if (!command.includes('codex') || !command.includes('exec') || !command.includes('feedback-')) return null; // most
  let shell = cwd && path.isAbsolute(cwd) ? cwd : null;
  const folder = (dir) => (!dir || /^[-~$`]/.test(dir) || dir.includes('$') ? null
    : path.isAbsolute(dir) ? dir : shell && path.resolve(shell, dir));
  for (const [program, sub, ...args] of shellCommands(command)) {
    if (program === 'cd') shell = folder(sub);
    if ((program !== 'codex' && !program.endsWith('/codex')) || sub !== 'exec') continue;
    let dir, words = [];
    for (let i = 0; i < args.length; i++) {
      const a = args[i];
      if (a === '-C' || a === '--cd') dir = args[++i];
      else if (a.startsWith('--cd=')) dir = a.slice('--cd='.length);
      else if (a.startsWith('-C') && a.length > 2) dir = a.slice(2);
      else words.push(a);
    }
    const verdict = verdictOf(words.join(' '));
    if (!verdict) continue;
    const there = dir === undefined ? shell : folder(dir);
    const file = verdict.file && (path.isAbsolute(verdict.file) ? verdict.file : there && path.resolve(there, verdict.file));
    return { ref: verdict.ref, file: file || null };
  }
  return null;
}

// A plan's id is written in a step mark as the method writes it in the plan's header (see analyzePlan).
const PLAN_ID = '[a-z][a-z0-9-]{0,39}';
const PLAN_ID_ALONE = new RegExp(`^${PLAN_ID}$`); // a value that is a plan id and nothing else

// The marks that join the conversations of a piece of work, each read as the key of what it is about:
// - task <id>: a manual task (task:<id>);
// - chain <name>: a chain of conversations without a plan (chain:<name>). The name ends with the day the chain was
//   born, as in bugfix-20261201, and only such a name counts: without its date, a name used again for new work
//   would join the old one, which may be closed;
// - step <plan id>/<batch>: a batch of a plan (step:<plan id>). The batch is left out: the batches of a plan are
//   one piece of work;
// - review R-<n>: the findings of a review (review:R-<n>). The number has at most REVIEW_DIGITS digits, and is read as
//   written, leading zeros too, so that a saved mark keeps its key; the method books and checks it only without them
//   (isReviewNumber in plugin/method/format.mjs), so every number it writes links here.
// Any other mark, or one written otherwise, links nothing: null.
const LINK_MARK = new RegExp(String.raw`^\(${MARK_NAME}, (?:task ([a-f0-9]{8})|chain ([a-z0-9][a-z0-9-]{0,30}-(\d{4})(\d{2})(\d{2}))|step (${PLAN_ID})\/([A-Z][A-Za-z0-9-]{0,11})|review (R-\d{1,${REVIEW_DIGITS}}))\)$`);
function linkOf(mark) {
  const m = mark ? LINK_MARK.exec(mark) : null;
  if (!m) return null;
  if (m[1]) return 'task:' + m[1];
  if (m[2]) return isDay(`${m[3]}-${m[4]}-${m[5]}`) ? 'chain:' + m[2] : null;
  return m[6] ? 'step:' + m[6] : 'review:' + m[8];
}
// The hand-over a mark names: its key, with the batch for a step (step:<plan id>/<batch>). The key says which piece of
// work a conversation is part of; the hand-over says which restart prompt it was started with, so that a batch done
// again does not use the prompt left for the next one.
const handoverOf = (mark) => {
  const key = linkOf(mark);
  return key?.startsWith('step:') ? `${key}/${LINK_MARK.exec(mark)[7]}` : key;
};

function textOf(message) {
  const c = message?.content;
  if (typeof c === 'string') return c;
  if (!Array.isArray(c)) return '';
  return c.filter((b) => b?.type === 'text').map((b) => b.text || '').join('\n');
}

// The labels of a next-step prompt, in their order: the method's checker reads the next step of a plan the same way
// (readStep in plugin/method/format.mjs).
const STEP_LABELS = ['First:', 'Read:', 'Where:', "Don't touch:"];
// Whether a block is a next-step prompt in its fixed form: a line on what to do; then Read:, Where: and Don't touch:,
// after First: when there is one, each once and in this order, each with something after it; and last, on a line of
// its own, a mark that links (see linkOf). The method allows it shorter than the 300 characters prose needs to count
// as a prompt, and that form tells it from a short block that only shows a mark.
function nextStepForm(block) {
  const lines = block.split('\n').map((l) => l.trim()).filter(Boolean);
  // The place in STEP_LABELS of the label a line starts with, or -1: the lines are trimmed, so one is followed by text.
  const labelOf = (l) => STEP_LABELS.findIndex((x) => l.startsWith(x + ' '));
  return /^(?:0,)?1,2,3$/.test(lines.slice(1, -1).map(labelOf).join()) && Boolean(linkOf(lines.at(-1)));
}

// The prompts one answer offers, or null when it offers none: its fenced blocks of prose of 300 characters or more, or
// shorter in the form of a next-step prompt. A block for Codex is a review request, not a way to resume: it is
// introduced by a line ending in "pannello Codex:" or "Codex panel:", or opens with "Sei il revisore" or "You are the
// reviewer". The last other one is the answer's restart prompt.
// offers: the restart prompts the answer offers, each with its block, its place among all the fenced blocks of the
// answer, counted before any is set aside, so that a change of the rule of which blocks count leaves the place of the
// others as it was (see parseSession, where the place is part of the offer's identity). The last is the restart prompt;
// an earlier one counts only when it ends with a mark that links (see linkOf): such a mark hands over a piece of work
// by name, as when an answer offers the next batch and then the start of other work. An earlier block without one can
// be an example or a study, a long fenced block that is no restart prompt.
function promptsIn(answer) {
  if (!answer.includes('```')) return null;
  const blocks = [...answer.matchAll(/```([^\n]*)\n([\s\S]*?)```/g)].map((m, block) => ({ m, block }))
    .filter(({ m }) => ['', 'text', 'txt', 'md', 'markdown', 'prompt'].includes(m[1].trim())
      && (m[2].trim().length >= 300 || nextStepForm(m[2])));
  if (!blocks.length) return null;
  let prompt = null, review = null;
  const restarts = [];
  for (const { m, block } of blocks) {
    const text = m[2].trim();
    const intro = answer.slice(Math.max(0, m.index - 160), m.index).trimEnd();
    // Not just "…Codex:": "il prompt per la conversazione nuova, se saltiamo Codex:" is a restart prompt.
    if (/^(?:Sei il revisore|You are the reviewer)/i.test(text) || /(?:pannello Codex|Codex panel)\s*:?$/i.test(intro)) review = text;
    else { prompt = text; restarts.push({ text, block }); }
  }
  const offers = restarts.filter((r, i) => i === restarts.length - 1 || linkOf(endingMark(r.text)));
  return { prompt, review, offers };
}

// The lines of a file, split on "\n" only. (node:readline also splits on U+2028 and U+2029, which appear
// as they are inside the text of some answers: those lines came out broken in two and were lost.)
async function* linesOf(file) {
  let rest = '';
  for await (const chunk of fs.createReadStream(file, { encoding: 'utf8', highWaterMark: 1 << 20 })) {
    let start = 0;
    for (let i; (i = chunk.indexOf('\n', start)) !== -1; start = i + 1) {
      yield rest + chunk.slice(start, i);
      rest = '';
    }
    rest += chunk.slice(start);
  }
  if (rest) yield rest;
}

// ---------- usage: tokens per conversation and a dollar estimate ----------

// One answer of the model is saved on several lines (one per block of content), all with the same
// message.id. Summing line by line would count it twice or more, so answers are kept by id.
// The last line wins: in older transcripts only that one carries the final output count.
function noteUsage(answers, d) {
  const m = d.message, u = m?.usage;
  if (!u || !m.model || m.model === '<synthetic>') return;
  const input = u.input_tokens || 0, read = u.cache_read_input_tokens || 0, written = u.cache_creation_input_tokens || 0;
  // Cache writes with no stated duration are counted as 5-minute ones, the cheaper kind.
  const written1h = Math.min(written, u.cache_creation?.ephemeral_1h_input_tokens || 0);
  // Two cases have their own price, so they are kept apart: Haiku 5.5 with a prompt over 100k tokens, and fast mode.
  let key = m.model;
  if (key.startsWith('claude-haiku-5-5') && input + read + written > 100_000) key += ':long';
  if (u.speed === 'fast') key += ':fast';
  answers.set(m.id || d.uuid, [key, input, u.output_tokens || 0, read, written - written1h, written1h]);
}

// Usage is kept as { model: [answers, input, output, cache read, cache write 5 min, cache write 1 h] }.
function addUsage(target, usage) {
  for (const [key, n] of Object.entries(usage || {})) {
    const t = (target[key] ||= [0, 0, 0, 0, 0, 0]);
    n.forEach((x, i) => { t[i] += x; });
  }
  return target;
}
const usageOf = (answers) => {
  const usage = {};
  for (const [key, ...n] of answers.values()) addUsage(usage, { [key]: [1, ...n] });
  return usage;
};

// List prices of the API, dollars per million tokens: [input, output, cache read].
// Writing to the cache costs 1.25 times the input price (kept 5 minutes) or 2 times (kept 1 hour).
// Source: https://platform.claude.com/docs/en/about-claude/pricing, read on 2026-12-25. Change them here when they change.
const PRICES = {
  'claude-fable-5-2': [8, 40, 0.2], 'claude-mythos-5-2': [8, 40, 0.2],
  'claude-fable-5-1': [10, 50, 0.25], 'claude-fable-5': [10, 50, 1],
  'claude-opus-5-6': [4, 20, 0.2], 'claude-opus-5-5': [4, 20, 0.2], 'claude-opus-5': [5, 25, 0.5],
  'claude-opus-4-8': [5, 25, 0.5], 'claude-opus-4-7': [5, 25, 0.5], 'claude-opus-4-6': [5, 25, 0.5], 'claude-opus-4-5': [5, 25, 0.5],
  'claude-sonnet-5-6': [2, 10, 0.1], 'claude-sonnet-5-5': [2, 10, 0.1], 'claude-sonnet-5': [2, 10, 0.2], 'claude-sonnet-4-6': [3, 15, 0.3], 'claude-sonnet-4-5': [3, 15, 0.3],
  'claude-haiku-5-5': [0.1, 0.5, 0.01], 'claude-haiku-5-5:long': [0.5, 2.5, 0.05], 'claude-haiku-4-5': [1, 5, 0.1],
};
// A model is recognised by its exact name, with or without a release date at the end. Fast mode costs double.
function priceOf(key) {
  const p = PRICES[key.replace(/:fast$/, '').replace(/-\d{8}(?=$|:)/, '')];
  return p && (key.endsWith(':fast') ? p.map((x) => x * 2) : p);
}

// What the page shows: tokens by kind, and what they would cost at list prices. An estimate, not a bill.
function usageReport(usage) {
  const c = { token: 0, input: 0, output: 0, cacheRead: 0, cacheWritten: 0, dollars: 0, unpriced: [] };
  for (const [key, [, input, output, read, w5m, w1h]] of Object.entries(usage)) {
    c.input += input; c.output += output; c.cacheRead += read; c.cacheWritten += w5m + w1h;
    const p = priceOf(key);
    if (p) c.dollars += (input * p[0] + output * p[1] + read * p[2] + w5m * p[0] * 1.25 + w1h * p[0] * 2) / 1e6;
    else c.unpriced.push(key);
  }
  c.token = c.input + c.output + c.cacheRead + c.cacheWritten;
  c.dollars = Math.round(c.dollars * 100) / 100;
  return c;
}

// ---------- the handoff cards of a conversation ----------

// At the end of a job Claude leaves a card (see readCards in plugin/method/format.mjs): the facts of the task, which the
// page then shows without anyone typing them. Of the cards of one conversation, read in order, what a task needs is
// kept in one object, c, whose times are those of the messages that hold the cards:
// - at: the time of the latest card;
// - title, titleAt, titleWhole: the latest title, since when it is that title, and whether it was so from the first
//   card of the conversation that had one; titleRepeats: the times of the later cards that gave it again, the latest
//   TITLE_REPEATS; titleBefore: when the title before it was given last, only when titleWhole is false. For the task, a
//   card that gives the title the card before it gave decides nothing, so a rename on the page made since still
//   counts; but that card before can be of another conversation, and these times put the titles of every conversation
//   of the task in one order (see factsOf);
// - where: the latest card's "Where we are";
// - problems: what the checker found in the cards of the conversation, each with its line, its reason and the time of
//   its card, as long as no later card of the conversation settled it (see settles), the latest PROBLEMS_KEPT;
// - wait: the wait of the latest card that said anything of it, { what, since, by }: since is the card of this
//   conversation that started it, and by the latest date of that wait, { value, at }, null when the card said none. A
//   card that waits again, with no message of the person in between, as after the check at the end of an answer sent
//   it back, goes on with the same wait and keeps its date; after a message of the person it is a new wait, which needs
//   its own. A card whose "Waiting for" did not pass, or whose lines cannot be told (see waitUnread), says nothing of
//   the wait: the wait goes on as it was, and a message of the person before that card still counts for the next one;
// - steps: the latest CARD_STEPS cards of the conversation, oldest first, each { at, wait }: wait is 'new' for a card
//   that starts a wait, 'same' for one that goes on with the wait of the card before it, 'unread' for one that says
//   nothing of the wait, and absent for a card that does not wait. A wait belongs to the task, not to one conversation:
//   the task puts the steps of all its conversations in one order, where another conversation can end a wait or come
//   between two cards of this one, with a card or with lines written after its latest card (see factsOf). Past the
//   latest CARD_STEPS, the oldest go: what they said of the wait was settled by the cards after them. since stays in
//   wait for a server before 0.10.4, which reads no steps and leaves out a wait without it;
// - goal, due, doneWhen, each { value, at }, and finished, { at }: the latest the conversation decided, since a card
//   writes them only when they were decided after the card before it. none is a value, null: a choice too;
// - goalsBefore: the goals the conversation decided before its latest, newest first (see noteGoal). Whether a goal is
//   one of the person's is known only when the task is read, against their goals of that moment (see factsOf): a goal
//   that is not lets the one decided before it count, so these are kept too.
// Every field comes from checkCard: what is here passed it, and a card whose field did not pass decides nothing with it.
// Problems keep their parameters without the list of labels, which the sentences for the person do not use: what the
// summary keeps stays small.
// A time given again matters only when another conversation of the task gave another title just before it. Past the
// latest TITLE_REPEATS, the oldest go: when such a title fell among them, the title of this conversation counts from the
// oldest time kept, later than it was given, never earlier, so it can win over a rename on the page made in between.
const TITLE_REPEATS = 20;
const CARD_STEPS = 20;
const GOALS_BEFORE = 3;
const PROBLEMS_KEPT = 11; // as many as one card can have (see checkCard): such a card leaves no room for older ones

// A problem the checker finds (see checkCard) is named here by its code without the "card." every one starts with.
const problemName = (code) => code.slice('card.'.length);
// Whether the reader left a card out whole, without reading its lines: its block did not close, or it was too large
// (see readCards and checkCard). The page says so, and such a card says nothing of where the work is, so it does not
// take its conversation past the restart prompt offered before it (see parseSession).
const LEFT_OUT = ['unclosed', 'tooLarge'];
const leftOutWhole = (card) => card.errors.some((e) => LEFT_OUT.includes(problemName(e.code)));
// The field of the card a problem left out, by its key in CARD_FIELDS, or null for a problem of the card as a whole: a
// line that is no field, a label the card does not have, a card left out whole or with more problems than it lists.
const FIELD_OF_LABEL = new Map(CARD_FIELDS.map((f) => [f.label, f.key]));
const ON_LABEL = ['empty', 'control', 'tooLong', 'dateForm', 'dateYear', 'dateDay', 'duplicate', 'order'];
const ON_FIELD = { byWithoutWait: 'by', finished: 'finished', finishedWhileWaiting: 'finished', missingWhere: 'where' };
function problemField({ code, params }) {
  const name = problemName(code);
  if (ON_LABEL.includes(name)) return FIELD_OF_LABEL.get(params.label) ?? null;
  return Object.hasOwn(ON_FIELD, name) ? ON_FIELD[name] : null;
}

// Whether a later card of the same conversation, with the fields that passed and its step (see noteCard), settles a
// problem of an earlier one, which then no longer bears on the task: the later card decides the same field; for the
// wait and Finished, which make the status, it says anything of the wait; for the date of a wait, it gives one, or
// that wait ended. "Where we are" and the card as a whole count only while their card is the latest. factsOf settles
// the problems in the same way with the cards of the other conversations of the task and with the page.
function settles(problem, fields, step) {
  const field = problemField(problem);
  if (field === null || field === 'where') return true;
  if (field === 'waitingFor' || field === 'finished') return step.wait !== 'unread';
  if (field === 'by') return 'by' in fields || (step.wait !== 'same' && step.wait !== 'unread');
  return field in fields;
}

// What tells one goal from another: its id; for a goal named by its title alone, the fingerprint of that title as
// goalOfCard compares it; '' for none.
const goalIdentity = (v) => (v === null ? '' : v.id ?? v.key ?? fingerprint(looseTitle(v.title)));
// The goal decisions of a conversation once a card decides one, newest first: the latest whole, as the card wrote it,
// and up to GOALS_BEFORE before it, each goal once, kept small: its id, or the fingerprint of its title, with the start
// of the title for the sentence that says it is not one of the person's goals. A none ends the list: the search for the
// goal stops at it (see factsOf), so what was decided before it never counts again.
function noteGoal(c, value, at) {
  const kept = [];
  for (const d of [{ value, at }, ...(c?.goal ? [c.goal] : []), ...(c?.goalsBefore || [])]) {
    if (kept.some((k) => goalIdentity(k.value) === goalIdentity(d.value))) continue;
    kept.push(d);
    if (d.value === null) break;
  }
  const [goal, ...before] = kept;
  const small = (v) => v && { title: shorten(v.title), id: v.id, ...(v.id === null && { key: goalIdentity(v) }) };
  return { goal, goalsBefore: before.slice(0, GOALS_BEFORE).map((d) => ({ value: small(d.value), at: d.at })) };
}

function noteCard(c, card, at, interrupted) {
  const { fields, errors } = card;
  const next = { ...c, at };
  if ('title' in fields) {
    if (fields.title !== c?.title) {
      Object.assign(next, { title: fields.title, titleAt: at, titleWhole: c?.title === undefined });
      delete next.titleRepeats;
      if (c?.title !== undefined) next.titleBefore = c.titleRepeats?.at(-1) ?? c.titleAt; // when it was last given
    } else next.titleRepeats = [...(c.titleRepeats || []), at].slice(-TITLE_REPEATS);
  }
  if ('where' in fields) next.where = fields.where; else delete next.where;
  let step = { at };
  if ('waitingFor' in fields) {
    const same = c?.wait && !interrupted;
    const by = 'by' in fields ? { value: fields.by, at } : same && c.wait.by;
    next.wait = { what: fields.waitingFor, since: same ? c.wait.since : at, ...(by && { by }) };
    step = { at, wait: same ? 'same' : 'new' };
  } else if (waitUnread(card)) step = { at, wait: 'unread' };
  else delete next.wait;
  next.steps = [...(c?.steps || []), step].slice(-CARD_STEPS);
  for (const key of ['due', 'doneWhen']) if (key in fields) next[key] = { value: fields[key], at };
  if ('goal' in fields) {
    const { goal, goalsBefore } = noteGoal(c, fields.goal, at);
    next.goal = goal;
    if (goalsBefore.length) next.goalsBefore = goalsBefore; else delete next.goalsBefore;
  }
  if (fields.finished) next.finished = { at };
  const added = errors.map(({ line, code, params }) => ({ line, code,
    params: Object.fromEntries(Object.entries(params).filter(([k]) => k !== 'labels')), at }));
  const problems = [...(c?.problems || []).filter((p) => !settles(p, fields, step)), ...added].slice(-PROBLEMS_KEPT);
  if (problems.length) next.problems = problems; else delete next.problems;
  return next;
}

// ---------- the identity of an offer ----------

// How Claude Code 2.1.348 writes a conversation taken up again, from short sessions recorded for the purpose
// (test/fixtures/claude-code-2.1.348): resumed, it goes on in the same file under the same id, every earlier line left
// as it was; forked, it is a new file under an id of its own that starts with a copy of every message and answer before
// the fork, each with the uuid and the time of the original and the new id as its sessionId; the copied answers, and
// only they, also carry the original conversation's id (requestSessionId), while a copied message of the person carries
// no sign of its own. Compacted, it goes on in the same file too, below the summary Claude Code writes.
// So an offer is known by the uuid of the answer that offered it and the place of its block in that answer, under the
// conversation it was first offered in: a copy in a fork is the same offer, by the same id, and its text, whose digest
// the record keeps, says whether it is still the same words. An answer with no uuid, as in a damaged file, is known
// instead by every line the conversation wrote up to it, each by its uuid or, with none, by what it says (see
// parseSession): the same words at the same place after a rewrite of anything before them are another offer, and pass
// it nothing.
const isUuid = (v) => typeof v === 'string' && UUID.test(v);
const offerIdOf = (conversation, occurrence, block) => `${conversation}:${occurrence}:${block}`;
const digestOf = (text) => crypto.createHash('sha256').update(text).digest('hex').slice(0, 32);
// The shortest message that can hold a whole restart prompt: 300 characters, or the five lines of a next-step prompt
// (see nextStepForm). Shorter ones hold none, so their lines need no fingerprint.
const holdsPrompt = (text, lines) => text.length >= 300 || lines.filter((l) => l.trim()).length >= 5;
// The anchors of a long line of a message, by which a prompt with no line inside it to look for, one of a line or of
// two (see wholeIn), is found in that line with words of the person around it (R-50 F2): of every WINDOW pieces of
// PIECE characters one after the other along the line, the hash of the least of them by their hash, the last of equal
// ones (winnowing, as Schleimer, Wilkerson and Aiken named it in 2003). A line of a message that holds a whole line of a
// prompt LONG_LINE characters long or longer holds each run of WINDOW pieces of it, and in each the same least: every
// anchor of that line of the prompt is one of the message's. A prompt of 300 characters with no line inside has a
// line of some 150 or more, so a message keeps the anchors of its lines that long only: about one every fifty
// characters.
const PIECE = 24, WINDOW = 105, LONG_LINE = PIECE + WINDOW - 1;
const ROLL = 0x01000193;
// The hash of each run of `size` characters of line, by where it starts: a polynomial hash rolled along the line, so
// that each run costs one step, whatever its size.
function rolled(line, size) {
  const n = line.length - size + 1, out = new Int32Array(Math.max(n, 0));
  if (n <= 0 || size <= 0) return out;
  let h = 0, top = 1;
  for (let i = 0; i < size; i++) h = (Math.imul(h, ROLL) + line.charCodeAt(i)) | 0;
  for (let i = 1; i < size; i++) top = Math.imul(top, ROLL);
  for (let i = 0; ; i++) {
    out[i] = h;
    if (i + 1 === n) return out;
    h = (Math.imul((h - Math.imul(line.charCodeAt(i), top)) | 0, ROLL) + line.charCodeAt(i + size)) | 0;
  }
}
// The bits of a hash mixed, so that which of many is the least does not follow their last characters alone.
const mixed = (h) => {
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return (h ^ (h >>> 16)) >>> 0;
};
function anchorsOf(line) {
  const out = new Set();
  if (line.length < LONG_LINE) return out;
  const hashes = Uint32Array.from(rolled(line, PIECE), mixed), queue = [];
  let head = 0; // queue, from head on: the places of the window whose hashes go up, the least first
  for (let i = 0; i < hashes.length; i++) {
    while (queue.length > head && hashes[queue.at(-1)] >= hashes[i]) queue.pop();
    queue.push(i);
    if (queue[head] <= i - WINDOW) head++;
    if (i >= WINDOW - 1) out.add(hashes[queue[head]]);
  }
  return out;
}

async function parseSession(file, named, fileTime) {
  // userMarks: [index in userHeads, the mark of that message (see markOf)], for the messages that carry one; userTimes:
  // the time of each message of userHeads, so that a prompt counts as pasted only into a message sent after it was
  // written. prompt and review: the restart prompt and the request for Codex of the latest answer that offers either,
  // as the board shows them, from as far back as said below; promptAt: the time of that answer, promptMark: the mark
  // that prompt ends with, untimedOffer: the place of that answer among those with text when its line had no valid
  // time, null when it had one (see below). restartMark:
  // the latest mark a restart prompt ended with, and reviewRef: the latest review a request for Codex named, each from
  // whatever answer offered it, with its own time (restartAt, reviewAt), a request being also a `codex exec` command
  // the conversation ran (B80), and reviewFile the answer file as it named it: a request for a review does not hide
  // the prompt that came before it, nor a prompt without a mark the one with a mark. Of each kind only the latest is kept. card:
  // what its handoff cards say (see noteCard), null without one. promptOvertaken: whether the conversation went past
  // the prompt shown: after the answer that offered it, the person wrote, and a later answer holds a handoff card that
  // was not left out whole (see leftOutWhole). The card says where the work is now, so the prompt no longer waits (see
  // buildProject); an aside answered without a card keeps it waiting, for the person may still paste it into a new
  // conversation. The prompt stays in `prompt` all the same: a later conversation that pastes it is still linked by its
  // text (see textLinks). fileTime: when the file last changed, written as a transcript writes a time, for a conversation
  // with no valid time of its own (see below).
  // offers: every offer of a restart prompt in the conversation, in its order (see promptsIn), each a record the board
  // does not use yet: its id (see offerIdOf), the conversation it was offered in when this answer is a copy of one of
  // another conversation (copiedFrom), its block, the digest of its text, the text, its mark, its place among the lines
  // of the conversation, its time or the bounds of it (see timed), and what the conversation did after it: the first
  // later offer that replaces it, for the same piece of work or with no mark that links (replacedBy; blocks of one
  // answer never replace each other), the first later answer with a handoff card not left out whole after the person
  // wrote (cardAfter, as promptOvertaken reads it), and how many answers with text followed (answersAfter). promptId:
  // the id of the offer the board shows, `prompt`. notShownBy: when the conversation offered prompts and the board shows
  // none of them, why: 'review' when the latest answer that offered anything offered only a request for Codex, 'quiet'
  // when that answer is no longer among the latest six with text in a conversation with no card (see below); the
  // register keeps it as the outgoing decision about those offers (see recordOffers). carded: whether any answer holds a
  // handoff card not left out whole. cards: the answers holding one, in their order, each by its id (see occurrence),
  // so that a card that comes after those whose effect the person took back with Put Back can settle a prompt again.
  // messages: the person's messages long enough to hold a whole restart prompt, with their id, place, time or bounds,
  // the fingerprint of each of their lines, the anchors of each long line, [line, ...anchors] (see anchorsOf), and
  // whether they are a copy of another conversation's (copied). startId and
  // startCopied: the same of the first message, which starts the conversation with its mark.
  const s = { id: path.basename(file, '.jsonl'), title: null, ts0: null, ts1: null, startUnknown: false, firstUser: '',
    taskRef: null, mark: null, userHeads: [], userTimes: [], userMarks: [], prompt: null, promptMark: null, promptAt: null,
    untimedOffer: null, review: null, promptOvertaken: false, restartMark: null, restartAt: null, reviewRef: null,
    reviewAt: null, reviewFile: null, plan: null, planEdited: false, planPath: null, planHeaders: [], usage: {}, card: null,
    offers: [], promptId: null, notShownBy: null, carded: false, cards: [], messages: [], startId: null, startCopied: false };
  const edits = {}, reads = {}, mentions = {};
  const editedAt = {}, readAt = {}; // plan -> the absolute path it was last edited or read at
  const writing = new Map(); // the id of a call that edits a plan -> the call, until its result comes (see headerEdit)
  const bump = (o, k) => { o[k] = (o[k] || 0) + 1; };
  const top = (o) => Object.entries(o).sort((a, b) => b[1] - a[1])[0]?.[0] || null;
  // How many answers with text there were in all. offer: the latest answer that offered a prompt or
  // a request for Codex, anywhere in the conversation, { prompt, review, time, n }: time is null when its line has none
  // that is one, n is how many answers with text came before it.
  let answered = 0, offer = null;
  const answers = new Map();
  let spoke = false; // whether the person wrote since the latest card
  // The cards read before any valid time, in their order, each with whether the person wrote since the card before it,
  // as it was when the card was read (see noteCard): they are noted at the first valid time after them, or at the time
  // the file last changed when none comes (see below). Later, never earlier, as the messages and prompts of such lines.
  const held = [];
  const noteHeld = (at) => { for (const [card, interrupted] of held.splice(0)) s.card = noteCard(s.card, card, at, interrupted); };
  let carded = false; // whether an answer holds a handoff card not left out whole (see leftOutWhole)
  // Whether the person wrote since the latest answer that offered a prompt or a request for Codex, and whether a card
  // came after that: read by the order of the lines, not by their times.
  let spokeSinceOffer = false, overtaken = false;
  let conversed = false; // whether a line of the conversation itself was read, as a message or an answer
  // For the offers and messages (see offers above). history: every line of the conversation read so far, which knows a
  // line with no uuid by what came before it; place: how many lines of the conversation came before the one read, the
  // order of the conversation as it was written, which no time can contradict; spokeAt: the place of the person's
  // latest message, a compaction's summary apart; passed: how many offers a card went past, the first of s.offers: they
  // are in the order of their places, so the person wrote after an offer when spokeAt is past it, and a card goes past
  // those up to the first the person did not write after; unreplaced: the offers no later one replaced yet, by the link
  // of their mark, '' for none (see linkOf), the only ones an answer can replace; undated: the offers and messages with
  // no valid time of their own, whose upper bound is the next valid time; copiedUpTo: the place of the latest answer
  // copied from another conversation, after which the conversation is its own. With these, a long conversation goes
  // over each offer a fixed number of times, not once for each answer or message after it.
  const history = crypto.createHash('sha256');
  let place = -1, copiedUpTo = -1, startPlace = -1, spokeAt = -1, passed = 0;
  const unreplaced = new Map(), undated = [];

  for await (const line of linesOf(file)) {
    // These record types are the bulk of the file and carry nothing we need.
    if (line.startsWith('{"type":"api-request') || line.startsWith('{"type":"attachment"')) continue;
    let d;
    try { d = JSON.parse(line); } catch { continue; }
    if (d.type === 'ai-title' && d.aiTitle) { s.title = d.aiTitle; continue; }
    if (d.type !== 'user' && d.type !== 'assistant') continue;
    if (d.type === 'assistant') noteUsage(answers, d); // a subagent's answers are consumption too
    if (d.isSidechain) continue;
    conversed = true;
    place++;
    // A line is known by its uuid, as Claude Code never writes another line under one; one with none, by what it says.
    // Hashing only the uuid of the others keeps the reading as fast as before: the lines of tool results are long.
    history.update(isUuid(d.uuid) ? d.uuid : line + '\n');
    const prior = s.ts1, own = isTime(d.timestamp) ? d.timestamp : null;
    if (own) for (const x of undated.splice(0)) x.before = own;
    // When an offer or a message was written: the time on its own line; with none, between the valid times of the lines
    // around it, as far as they go (after and before stay null on a side with none). The time the file last changed is
    // no bound: a copy can keep it or set it anew whatever the lines say. Bounds that contradict each other, as a later
    // time on a line before, say nothing, and the order stays unknown (see below).
    const timed = (x) => {
      if (own) return Object.assign(x, { at: own });
      undated.push(Object.assign(x, { after: prior, before: null }));
      return x;
    };
    // The answer or message this line is: by its uuid, else by the lines the conversation wrote up to it (see history
    // and offerIdOf).
    const uuid = isUuid(d.uuid) ? d.uuid : null;
    const occurrence = () => uuid || 'h' + history.copy().digest('hex').slice(0, 16);
    if (isUuid(d.requestSessionId) && d.requestSessionId !== s.id) copiedUpTo = place;
    // Only a time that is one counts. A line with none, or with one that is no time, as in a damaged file, leaves ts1 at
    // the latest valid time before it: a card or a message of the person on that line takes it (see isTime). Read as a
    // time, the damaged value would count as moment zero, before every other conversation.
    if (own) { s.ts0 ||= own; s.ts1 = own; }
    if (s.ts1 && held.length) noteHeld(s.ts1); // the first valid time, on whatever line of the conversation it is

    if (d.type === 'user') {
      const change = writing.size ? headerEdit(d, writing) : null;
      if (change) s.planHeaders.push({ ...change, at: s.ts1 });
      if (d.isMeta || d.toolUseResult != null) continue;
      const tx = cleanUser(textOf(d.message));
      if (!tx) continue;
      spoke = true;
      // When Claude Code compacts a conversation, it saves its summary as a message of the person, with this flag. Nobody
      // wrote it, so it does not take the conversation past the prompt offered before it. Only the flag counts: a
      // person could type the same words.
      if (!d.isCompactSummary) {
        spokeSinceOffer = true;
        spokeAt = place;
        // Line endings made one, as a paste can bring them otherwise; every line kept as it is, spaces included.
        const lines = tx.replace(/\r\n?/g, '\n').split('\n');
        if (holdsPrompt(tx, lines)) {
          const anchors = lines.flatMap((l, j) => (l.length >= LONG_LINE ? [[j, ...anchorsOf(l)]] : []));
          s.messages.push(timed({ id: occurrence(), place, lines: lines.map((l) => (l ? fingerprint(l) : '')), ...(anchors.length && { anchors }) }));
        }
      }
      if (!s.firstUser) {
        [s.startId, startPlace] = [occurrence(), place];
        // With no valid time on its line or before it, when the first message was sent is not known: only that it was
        // before the first valid time (ts0), which comes after it. So ts0 cannot tell that a prompt was written before
        // the message, nor its mark use that prompt or contradict a saved link (see buildProject).
        s.startUnknown = !s.ts1;
        s.firstUser = tx.slice(0, 300);
        s.taskRef = taskIn(tx);
        s.mark = markOf(tx);
        for (const plan of plansIn(tx, named)) bump(mentions, plan);
      }
      if (s.userHeads.length < 300) {
        // The summary Claude Code writes as it compacts a conversation quotes prompts: nobody pasted one there.
        const mark = !d.isCompactSummary && markOf(tx);
        if (mark) s.userMarks.push([s.userHeads.length, mark]);
        s.userHeads.push(head(tx));
        s.userTimes.push(s.ts1); // its own time, or the last valid one before it on a line that has none
      }
    } else {
      // The cards are read in the text as written: trimmed, an example of a card indented at the very start of the answer
      // would start its line, and count as a card (see readCards).
      const written = textOf(d.message), tx = written.trim();
      if (tx) {
        const time = isTime(d.timestamp) ? d.timestamp : null, offered = promptsIn(tx);
        const mark = endingMark(offered?.prompt), ref = offered?.review && verdictOf(offered.review);
        if (mark) [s.restartMark, s.restartAt] = [mark, time];
        if (ref) [s.reviewRef, s.reviewAt, s.reviewFile] = [ref.ref, time, ref.file];
        const cards = written.includes('handoff') ? readCards(written) : [];
        const read = cards.some((card) => !leftOutWhole(card));
        carded ||= read;
        if (read) s.cards.push(occurrence());
        // A card after a message of the person goes past the prompt offered before that message, unless it was left out
        // whole. A prompt offered in this answer is new, and waits whatever card comes with it.
        if (spokeSinceOffer && read) overtaken = true;
        while (read && s.offers[passed]?.place < spokeAt) s.offers[passed++].cardAfter = occurrence(); // see passed
        let promptId = null;
        if (offered?.offers.length) {
          const source = isUuid(d.requestSessionId) && d.requestSessionId !== s.id ? d.requestSessionId : null;
          const added = offered.offers.map(({ text, block }) => timed({
            id: offerIdOf(uuid ? source || s.id : s.id, occurrence(), block), ...(uuid && source && { copiedFrom: source }),
            block, digest: digestOf(text), text, mark: endingMark(text), place, replacedBy: null, cardAfter: null, n: answered }));
          // A later offer replaces an earlier one of the conversation unless both end with a mark that links and the
          // two marks name different pieces of work: a prompt revised for the same work, or one with no such mark, is
          // the one to paste now; one for other work leaves the earlier where it was. Each earlier offer takes the
          // first of this answer's that replaces it, the same for those of one link, and only the links this answer's
          // offers replace are gone over: all of them when one has no mark that links.
          const links = added.map((a) => linkOf(a.mark) || '');
          for (const link of links.includes('') ? [...unreplaced.keys()] : new Set(['', ...links])) {
            const by = added[links.findIndex((x) => !link || !x || x === link)];
            for (const o of unreplaced.get(link) || []) o.replacedBy = by.id;
            unreplaced.delete(link);
          }
          // Blocks of one answer never replace each other: its offers wait for the next answer's.
          added.forEach((a, i) => unreplaced.set(links[i], [...(unreplaced.get(links[i]) || []), a]));
          s.offers.push(...added);
          promptId = added.at(-1).id; // the last is the answer's restart prompt (see promptsIn)
        }
        if (offered) [spokeSinceOffer, overtaken, offer] = [false, false, { ...offered, time, n: answered, promptId }];
        // A card that took the time of a line before it still comes after the cards before it: of equal times, the order
        // of the messages counts (see factsOf). One with no valid time before it waits for the first that comes (see
        // held), with whether the person wrote before it, which it takes now.
        for (const card of cards) {
          held.push([card, spoke]);
          if (!waitUnread(card)) spoke = false; // a card that says nothing of the wait leaves the message to the next
        }
        if (s.ts1) noteHeld(s.ts1);
        answered++;
      }
      const c = d.message?.content;
      if (Array.isArray(c)) for (const b of c) {
        if (b?.type !== 'tool_use') continue;
        // A review Claude launches itself, as a request offered in an answer: the latest of either counts (B80).
        if (b.name === 'Bash') {
          const command = typeof b.input?.command === 'string' ? b.input.command : '';
          const ref = codexReviewRef(command, d.cwd);
          if (ref) [s.reviewRef, s.reviewAt, s.reviewFile] = [ref.ref, own, ref.file];
          continue;
        }
        const fp = String(b.input?.file_path || ''), [plan] = plansIn(fp, named, true);
        if (!plan) continue;
        const edit = b.name === 'Edit' || b.name === 'Write';
        bump(edit ? edits : reads, plan);
        (edit ? editedAt : readAt)[plan] = fp;
        if (edit && typeof b.id === 'string') writing.set(b.id, { plan, path: fp, input: b.input });
      }
    }
  }
  // A conversation none of whose lines has a valid time, as a file damaged throughout, takes the time its file last
  // changed as its first and last activity: it stays on the board with what its file says, and an older entry of the
  // summary does not stand in for it (see buildProject). That time comes after its lines, often by hours, since Claude
  // Code writes lines of its own at the end: the conversation can look later, never earlier, and so can its prompts,
  // which take it below, and so can its cards, which take it here. Its messages keep no time, and startUnknown stays
  // set: its mark uses no prompt. A file with no line of the conversation is none (see loadSessions).
  if (!s.ts1 && conversed) s.ts0 = s.ts1 = fileTime;
  noteHeld(s.ts1);
  // What the latest answer that offered a prompt or a request for Codex offers: the answer overtaken speaks of. Its
  // request waits to be pasted only while that answer is among the latest six with text, as the batches said done count
  // only there: further back, the work went on. Its prompt too, in a conversation with no handoff card, where those six
  // answers are the only sign the work went on. In one with a card, one written for earlier work included, the prompt
  // waits wherever it was offered, until a card goes past it (see promptOvertaken): a card says where the work is.
  const recent = offer && answered - offer.n <= 6;
  if (recent || (offer && carded)) [s.prompt, s.review] = [offer.prompt, recent ? offer.review : null];
  s.promptOvertaken = Boolean(s.prompt) && overtaken;
  s.promptMark = endingMark(s.prompt);
  // A line with no time, or one that is no time, takes the conversation's last valid one, which comes after it: the
  // prompt can look later, never earlier, so it is never taken for pasted into a message sent before it (see
  // promptMatch). Only an answer after the last valid time takes one a little before it, there being none after. The
  // prompt shown, when it ends with a mark, is the latest that did, from the same answer: its two times are one. A time
  // taken so moves with every later line of the conversation, so such an offer is also known by its place among the
  // answers with text, which no later line changes (untimedOffer, see buildProject).
  if (s.prompt) [s.promptAt, s.untimedOffer, s.promptId] = [offer.time || s.ts1, offer.time ? null : offer.n, offer.promptId];
  else if (s.offers.length) s.notShownBy = offer.prompt ? 'quiet' : 'review';
  s.carded = carded;
  // The person's messages and the start before the latest answer copied from another conversation are copies too:
  // Claude Code copies the whole conversation up to the fork, and marks only the answers (see offerIdOf). A copy is no
  // new paste nor a new start: its id, the uuid of the original, finds the original's.
  for (const m of s.messages) if (m.place < copiedUpTo) m.copied = true;
  s.startCopied = startPlace !== -1 && startPlace < copiedUpTo;
  for (const x of [...s.offers, ...s.messages]) {
    if (x.after && x.before && Date.parse(x.after) > Date.parse(x.before)) [x.after, x.before] = [null, null];
  }
  for (const o of s.offers) {
    o.answersAfter = answered - o.n - 1;
    delete o.n;
  }
  if (s.restartMark) s.restartAt ||= s.ts1;
  if (s.reviewRef) s.reviewAt ||= s.ts1;
  // Which plan this conversation worked on: the one it edited most, else read most, else named first; and whether it
  // edited it. A plan only read or named stops being its plan once its piece of work turns out to be a chain's (see
  // buildProject), which only the links tell.
  const edited = top(edits);
  s.plan = edited || top(reads) || top(mentions);
  s.planEdited = Boolean(edited);
  // Where that plan really is: a conversation working in a git worktree edits the copy there, not the main one.
  s.planPath = editedAt[s.plan] || readAt[s.plan] || null;
  s.usage = usageOf(answers);
  return s;
}

// The change an edit made to the header of a plan, { plan, path }, from the line d with its result, or null. writing: the
// edits still without a result, by the id of their call, { plan, path, input }.
function headerEdit(d, writing) {
  const c = Array.isArray(d.message?.content) && d.message.content.find((x) => writing.has(x?.tool_use_id));
  if (!c) return null;
  const { plan, path, input } = writing.get(c.tool_use_id);
  writing.delete(c.tool_use_id);
  return !c.is_error && headerChanged(d.toolUseResult ?? askedChange(input)) ? { plan, path } : null;
}

// Whether an edit changed the header of a plan with the method's header, the lines between the two `---` at its top, from
// the result Claude Code writes of it: not when the header stayed as it was, or the edit failed. Read from the lines that
// really changed, in the result: the call holds also the unchanged lines around them, and a body edit next to the header
// would count. A file made from nothing has no such lines, so its text is looked at. Only a key of the header at the start
// of its line counts, and a batch's, `- { code: …`. The same words can be an example in the plan's text: below the line
// where the header closes nothing counts. The result has the file as it was only when it is short (10,000 characters, as
// seen in Claude Code 2.1); of a longer one the lines around the change tell, when one of those above it is the closing
// `---`, or none a header can have. Which id the header has now is read from the plan's file alone (see placeIds).
const HEADER_LINE = /^(?:\s*-\s+\{\s*code:|(?:format|id|title|status|description|area|created|done_when|branch|origin|phases|batches):)/;
const IN_HEADER = /^(?:\s|$|#|-\s|[A-Za-z_][\w-]*:(?:\s|$))/;
function headerChanged(result) {
  if (!isObject(result)) return false; // the words of an error
  if (result.type === 'create' && typeof result.content === 'string') return Boolean(readHeader(result.content).header);
  const end = typeof result.originalFile === 'string' ? readHeader(result.originalFile).header?.end ?? Infinity : Infinity;
  return Array.isArray(result.structuredPatch) && result.structuredPatch.some((h) => {
    let before = h?.oldStart, after = h?.newStart; // the number of the line in the file as it was, and as it is
    for (const l of Array.isArray(h?.lines) ? h.lines.map(String) : []) {
      const text = l.slice(1), opens = (l[0] === '+' ? after : before) === 1 && /^---\s*$/.test(text);
      if (before > end || !(opens || IN_HEADER.test(text))) return false;
      if ('+-'.includes(l[0]) && HEADER_LINE.test(text)) return true;
      if (l[0] !== '+') before++;
      if (l[0] !== '-') after++;
    }
    return false;
  });
}
// The result of an edit as its call asked for it, for a subagent's, which Claude Code saves without one: which lines
// changed, but not where in the file they are. The first can be a piece of its line: one with a field of a batch inside,
// as `…, status: doing }`, counts as the batch's line.
const BATCH_PIECE = /,\s*(?:title|phase|after|status|date|version|waiting_for):\s/;
function askedChange(input) {
  if (typeof input?.content === 'string') return { type: 'create', content: input.content };
  const [old, now] = [input?.old_string, input?.new_string].map((x) => {
    const [first, ...more] = String(x ?? '').split('\n');
    return [BATCH_PIECE.test(first) && !HEADER_LINE.test(first) ? '- { code: ' + first : first, ...more];
  });
  let same = 0, tail = 0;
  while (same < old.length && old[same] === now[same]) same++;
  while (tail < Math.min(old.length, now.length) - same && old.at(-1 - tail) === now.at(-1 - tail)) tail++;
  const signed = (sign, lines) => lines.map((l) => sign + l);
  return { structuredPatch: [{ oldStart: 1, newStart: 1, lines: [...signed(' ', old.slice(0, same)),
    ...signed('-', old.slice(same, old.length - tail)), ...signed('+', now.slice(same, now.length - tail))] }] };
}

// The work a conversation hands to subagents is saved beside it, in <conversation id>/subagents/. Roughly half of all the
// tokens are spent there. Only their usage is read from these files, and the changes they made to the plans' headers,
// which count as the conversation's own (R-77 F1): it is the one that gave them the work.
async function subagentFiles(file) {
  const dir = path.join(file.slice(0, -'.jsonl'.length), 'subagents');
  try {
    return (await fsp.readdir(dir, { recursive: true })).filter((f) => f.endsWith('.jsonl')).map((f) => path.join(dir, f));
  } catch { return []; }
}

async function parseSubagent(file, named) {
  const answers = new Map(), writing = new Map(), planHeaders = [];
  for await (const line of linesOf(file)) {
    if (!line.includes('"usage":{') && !(writing.size && line.includes('"tool_result"'))) continue;
    let d;
    try { d = JSON.parse(line); } catch { continue; }
    if (d.type === 'assistant') noteUsage(answers, d);
    const change = writing.size ? headerEdit(d, writing) : null;
    if (change) planHeaders.push({ ...change, at: isTime(d.timestamp) ? d.timestamp : null });
    for (const b of d.type === 'assistant' && Array.isArray(d.message?.content) ? d.message.content : []) {
      if (b?.type !== 'tool_use' || (b.name !== 'Edit' && b.name !== 'Write') || typeof b.id !== 'string') continue;
      const at = String(b.input?.file_path || ''), [plan] = plansIn(at, named, true);
      if (plan) writing.set(b.id, { plan, path: at, input: b.input });
    }
  }
  return { usage: usageOf(answers), planHeaders };
}

// ---------- cache: a conversation file is re-read only when it changes ----------

let cache = {};
try {
  const saved = JSON.parse(fs.readFileSync(CACHE_FILE, 'utf8'));
  if (saved.version === CACHE_VERSION) cache = saved.files;
} catch { /* first run */ }

const projectSlug = (p) => p.replace(/[^a-zA-Z0-9]/g, '-');
const CLAUDE_PROJECTS = path.join(os.homedir(), '.claude', 'projects');
// The person's own rules, which Claude Code reads when a conversation starts, in whatever project: the plugin adds to them and never
// takes their place. The page shows them, and Zordon never writes there: it is the person's file, or Claude's with their yes.
const RULES_FILE = path.join(os.homedir(), '.claude', 'CLAUDE.md'), RULES_MAX = 256 * 1024;
// What the file says, '' when there is none; null when it cannot be read, or is too big to be one a person wrote.
async function personRules() {
  try {
    const { size } = await fsp.stat(RULES_FILE).then((x) => (x.isFile() ? x : Promise.reject(x)));
    return size > RULES_MAX ? null : await fsp.readFile(RULES_FILE, 'utf8');
  } catch (e) { return e?.code === 'ENOENT' ? '' : null; }
}

// Claude Code deletes a conversation 30 days after its last change, at any moment, with its subagents' files, and a
// folder of ~/.claude/projects can be removed too: a file or folder listed a moment ago can be gone by the time it is
// read. It then counts as not there, as the next build will find it: missing (ENOENT), or behind a folder that is no
// longer one (ENOTDIR). Any other error, as a file that cannot be read, still stops the build, so that it is seen; a
// folder that cannot be listed is told to the page instead (see sessionFiles).
const gone = (e) => e.code === 'ENOENT' || e.code === 'ENOTDIR';
// An error of the system as the page is told it, which says how to put it right.
const asTold = (e) => ({ code: e.code ?? null, message: e.message });

async function sessionFiles(project) {
  const slug = projectSlug(project.path);
  // A listing that failed is marked `unconfirmed`: what is missing may be there, and nothing is concluded from its
  // absence (see legacyInventory, recordOffers, resume). The error goes with it, as the page tells the person how to
  // fix it.
  const unconfirmed = (e) => ({ unconfirmed: true, error: asTold(e) });
  let dirs;
  // Not there: Claude Code never used on this machine, which is known for sure. Any other error shows the board as with
  // no conversations, unconfirmed: a folder that cannot be read, or a file in the place of ~/.claude/projects or of
  // ~/.claude (ENOTDIR), which says nothing of where the conversations are.
  try { dirs = await fsp.readdir(CLAUDE_PROJECTS); } catch (e) {
    return Object.assign([], e.code === 'ENOENT' ? { unconfirmed: false } : unconfirmed(e));
  }
  const files = [];
  let failed = null;
  for (const d of dirs.filter((x) => x === slug || x.startsWith(slug + '--claude-worktrees-'))) {
    // A folder gone since the list was read holds no conversation (see gone). One that cannot be read, as the main
    // folder's or a worktree's denied to Zordon, leaves the whole listing unconfirmed with its error. The other folders'
    // files are still given: whatever reads the listing as a whole asks `unconfirmed` first, and those files keep the
    // board and the summary up to date with the conversations that can be read, which Claude Code may delete meanwhile.
    const names = await fsp.readdir(path.join(CLAUDE_PROJECTS, d)).catch((e) => {
      if (!gone(e)) failed ??= e;
      return [];
    });
    for (const f of names) if (f.endsWith('.jsonl')) files.push(path.join(CLAUDE_PROJECTS, d, f));
  }
  return failed ? Object.assign(files, unconfirmed(failed)) : files;
}

// Where a project's plans are: patterns relative to its folder, "plans/plan-*.md", where the star stands for any piece of
// a name (see matches in format.mjs, the only reading of a pattern). A project with the method says it in its manifest,
// which its checks and Claude go by, so that wins over the project's settings on the page, one pattern. Configs written
// before the patterns keep a regex of their own in planPattern, which only the person's own file can hold.
const settingPatterns = (project) => (typeof project.plans === 'string' ? [project.plans.replace(/^(?:\.\/)+/, '')].filter(Boolean) : null);
// What the latest manifest of each project that could be used said, by the project's folder: only for a reading that
// finds one that cannot be used for now, as one being written, which says nothing new.
const declaredPlans = new Map();
// How a project names its plans, as its manifest and its settings say now. Every build, and every check of a task's key,
// reads it once and hands it on, so two readings at once never mix. patterns: the manifest's, or without them the settings'
// one, none when they name no plan, or null when they have a regex; regex: that one; kept: the files of the plans the
// manifest leaves out that count all the same (see plansKept); looked: the patterns a text is read with (see plansIn), each
// with what is around its stars, the settings' too when it kept some; fromManifest: whether the manifest says them;
// reviews: where its review requests are, { root, folder }, the manifest's folder and the one it names from there, or null;
// registers: the files it names for its bugs and its proposals, which are no plans, whatever a pattern says.
// The manifest's start from its own folder, which can be above the project's: those that lead into the project's folder
// are kept, from there. With none of them, or no manifest, the project's settings hold. used as in planFiles.
async function planNames(project, used) {
  const { situation, root, manifest } = await methodOf(project.path);
  const registers = new Set(Object.values(await registerFilesOf(project)).flat().map((x) => x.file).filter((f) => !Object.values(REGISTER_FILES).includes(f)));
  if (situation !== 'broken') {
    const real = root && await fsp.realpath(project.path).catch(() => null), above = real ? wayDown(root, real) : '';
    const patterns = real ? manifest.plans.map((p) => p.replace(/^(?:\.\/)+/, '')).filter((p) => p.startsWith(above)).map((p) => p.slice(above.length)) : [];
    if (patterns.length) declaredPlans.set(project.path, { patterns, real, reviews: manifest.reviews ? { root, folder: manifest.reviews.folder } : null });
    else declaredPlans.delete(project.path);
  }
  const said = declaredPlans.get(project.path), settings = { patterns: settingPatterns(project), kept: new Set(), regex: project.planPattern || '(?!)', registers };
  const looked = (patterns) => patterns.map((p) => [p, p.split('*')]);
  if (!said) return { ...settings, looked: looked(settings.patterns ?? []), fromManifest: false, reviews: null };
  const { patterns, real, reviews } = said, kept = new Set(await plansKept(project, real, said, settings, used));
  return { patterns, kept, looked: looked([...patterns, ...(kept.size ? settings.patterns ?? kept : [])]), fromManifest: true, reviews, registers };
}

// The latest manifest of each project that could be used, for the files of its bugs and its proposals, as in declaredPlans: { manifest,
// root, above }, with its folder and the way down from there to the project's.
const declaredPlaces = new Map();
// Whether nobody can know where they are: the manifest cannot be used, and has not been since Zordon started. Nothing is then
// written there: the project may keep them elsewhere, and a number would be given twice.
const placesUnread = async (project) => (await methodOf(project.path)).situation === 'broken' && !declaredPlaces.has(project.path);
// The files where a project keeps its bugs and its proposals now, by kind, in the order it gives them: each { file, area, name },
// its path from the project's folder, the id of its area or null, and what the page calls it, its area's name where no other
// file of the kind has the same, or its path. Its manifest says them, or its settings, or they are the usual two (see
// registerPlaces). Two names that lead to one file count once: read twice, each of its entries would look like two.
const registerFilesOf = async (project) => (await seriesOf(project)).places;
// Those, and `others`, by kind: the files a manifest above the project's folder names in other parts of it, { root, file }. The page
// does not show them, and their numbers are of the same series.
async function seriesOf(project) {
  const { situation, root, manifest } = await methodOf(project.path), real = await fsp.realpath(project.path).catch(() => null);
  if (situation !== 'broken') {
    if (manifest && real) declaredPlaces.set(project.path, { manifest, root, above: wayDown(root, real) });
    else declaredPlaces.delete(project.path);
  }
  const { manifest: said = null, root: from, above = '' } = declaredPlaces.get(project.path) ?? {}, areas = said?.areas ?? [], places = await registerPlaces(said, project, above), others = {};
  for (const [kind, named] of Object.entries(places)) {
    const all = named.filter((x) => x.file.startsWith(above)).map((x) => ({ ...x, file: x.file.slice(above.length) }));
    others[kind] = named.filter((x) => !x.file.startsWith(above)).map(({ file }) => ({ root: from, file }));
    const at = await Promise.all(all.map((x) => real && fsp.realpath(path.join(real, x.file)).catch(() => null)));
    const own = all.filter((x, i) => !at[i] || at.indexOf(at[i]) === i).map((x) => ({ ...x, name: areas.find((a) => a.id === x.area)?.name ?? x.file }));
    places[kind] = own.map((x) => (own.some((y) => y !== x && y.name === x.name) ? { ...x, name: x.file } : x));
  }
  return { places, others };
}
// Whether the manifest is where the page sends to change the files of a kind: it names them, or it names the project's plans and
// nobody has said these in the settings. What the person wrote there is changed there, also once a manifest has come.
const placeSaidByManifest = (project, kind, fromManifest) => {
  const key = REGISTER_KEYS[kind], { manifest, above } = declaredPlaces.get(project.path) ?? {};
  return Boolean(manifest?.[key]?.some((x) => x.file.replace(/^\.\//, '').startsWith(above))) || (fromManifest && !project[key]);
};
// The areas of a project's tasks, each { id, name, keywords }: those its manifest declares, with `declared`, their id there, then
// the ones the person made on the page. One of these with the same id or name as one of the manifest is that one, and keeps
// its own id, which the choices saved name, and its words. Not from a manifest with one area alone, which divides nothing, nor from one of a
// folder above, whose areas are of the whole repository.
function areasOf(project) {
  const { manifest, above } = declaredPlaces.get(project.path) ?? {}, own = project.areas || [], same = (x, y) => x.trim().toLowerCase() === y.trim().toLowerCase();
  // Each of the person's is one area alone: by its id first, for all of them, then by its name.
  const said = above === '' && manifest?.areas.length > 1 ? manifest.areas : [], left = new Set(own.filter((a) => !said.some((d) => d.id === a.id)));
  const declared = said.map(({ id, name }) => {
    const mine = own.find((a) => a.id === id) ?? [...left].find((a) => same(a.name, name));
    left.delete(mine);
    return { id: mine?.id ?? id, name, keywords: mine?.keywords ?? [], declared: id };
  });
  return [...declared, ...left];
}
// The area a choice saved is of now, by its id or by the one the manifest gives it, which it had before the person's of that name joined it.
const areaNow = (areas, id) => id && (areas.find((a) => a.id === id) ?? areas.find((a) => a.declared === id));
// Whether a file, by its path from the project's folder, is one of its plans.
const isPlan = ({ patterns, kept, regex, registers }, file) => !registers?.has(file) && (kept?.has(file) || (patterns ? patterns.some((p) => matches(p, file)) : new RegExp(`^(?:${regex})$`).test(file)));
// The plans a text names, in their order: the path a tool was given (isPath), read whole, or a message, read word by word,
// where a name comes among quotes, brackets and full stops. A word is made of letters of any language, digits, `_`, `-`,
// `/` and the dots inside it: so `plan-*.md` and `plan-<name>.md`, which stand for a name, are none, nor is `plan-.md`,
// what is left of them with nothing in the star's place. A pattern with a space or a bracket in it is compared with as
// many words, and with what it has around them.
// A plan is looked for among the names between the `/`, since a path can start anywhere above the project or in a
// worktree, also with something written against it, as in `_plans/plan-a.md_` or in a language without spaces, which is
// then taken away. Of two patterns that find a name at one place, as of two names one inside the other, the first counts.
const WORD = /[\p{L}\p{N}\p{M}_/-]+(?:\.[\p{L}\p{N}\p{M}_/-]+)*/gu;
function plansIn(source, named, isPath = false) {
  if (!named.patterns) return source.match(new RegExp(named.regex, 'g')) ?? [];
  if (!isPath && source.includes('\n')) return source.split('\n').flatMap((line) => plansIn(line, named));
  const text = source.normalize(); // an accent written in one way (see filesNamed)
  // Most lines name no plan, and most words of one that does: they do not hold what is around the star.
  const holds = (t, fixed) => fixed.every((x) => t.includes(x));
  const likely = named.looked.filter(([, fixed]) => holds(text, fixed));
  if (!likely.length) return [];
  const wordsOf = (t) => (isPath ? [[0, t.length]] : [...t.matchAll(WORD)].map((m) => [m.index, m.index + m[0].length]));
  const words = wordsOf(text), found = [];
  for (const [p, fixed] of likely) {
    const bare = p.replaceAll('*', ''), like = p.replaceAll('*', 'x'), long = p.split('/').length, own = wordsOf(like);
    for (let w = 0; own.length && w + own.length <= words.length; w++) {
      let at = Math.max(0, words[w][0] - own[0][0]);
      const all = text.slice(at, words[w + own.length - 1][1] + like.length - own.at(-1)[1]);
      if (!holds(all, fixed)) continue;
      const names = all.split('/');
      for (let i = 0; i + long <= names.length; at += names[i++].length + 1) {
        const near = names.slice(i, i + long).join('/');
        if (near.length > 1000 || !holds(near, fixed) || !matches(`*${p}*`, near)) continue; // no file's name is so long, and trimming one takes its time
        let from = 0, to = near.length;
        while (!matches(`${p}*`, near.slice(from))) from++;
        while (!matches(p, near.slice(from, to))) to--;
        const name = near.slice(from, to);
        if ((isPath || name !== bare || p === bare) && isPlan(named, name)) found.push({ at: at + from, name });
      }
    }
  }
  let end = 0;
  return found.sort((a, b) => a.at - b.at).filter(({ at, name }) => at >= end && (end = at + name.length)).map((x) => x.name);
}
// The plans the settings name and the manifest does not that were tasks before it had its say (R-77 C1): their file is
// in the project's folder, and what the person chose, or a conversation of the summary, is of them, by their name or by
// their id (see placeIds). Every other plan is the manifest's to name. used as in planFiles.
async function plansKept(project, root, said, settings, used) {
  const prefix = project.id + '|', before = placesIn(state, project.id);
  const keys = Object.keys(state.tasks).filter((k) => k.startsWith(prefix)).map((k) => k.slice(prefix.length));
  const entries = Object.values(summary.entries).filter((e) => e.project === project.id && e.plan);
  const names = settings.patterns ? (await Promise.all(settings.patterns.map((p) => filesNamed(root, p)))).flat()
    : [...keys, ...entries.map((e) => e.plan), ...[...before.values()].map((x) => x.file)]; // a regex lists nothing
  const left = new Set(names.filter((f) => isPlan(settings, f) && !isPlan(said, f)));
  if (!left.size) return [];
  const listed = await planFiles(root, [...said.patterns, ...left], used), { places, idNow } = placeIds(listed, before);
  const fileOf = (id) => places.get(idNow(id))?.file;
  const held = new Set([...keys.map((k) => (k.startsWith('plan:') ? fileOf(k.slice(5)) : k)), ...entries.map((e) => fileOf(e.planId) ?? e.plan)]);
  return listed.map((p) => p.file).filter((f) => left.has(f) && held.has(f));
}
// What a project's tasks are made from in its settings: its folder, where its conversations are, and the names of its
// plans and of the files of its bugs and proposals. A change to either can put its conversations in other tasks (see moveFormerKeys).
const groupingOf = (project) => JSON.stringify([project.path, project.plans, project.planPattern, project.bugs, project.proposals]);

async function loadSessions(project, named) {
  const names = JSON.stringify([named.patterns, [...named.kept], named.regex, ...(named.registers.size ? [[...named.registers]] : [])]);
  const files = await sessionFiles(project);
  const copies = []; // each file's conversation, with the time its file last changed
  let changed = false;
  const queue = [...files];
  // What a conversation says about plans depends on their names: an entry read with others is read again. It gives
  // what the file says with the time the file last changed, the one its entry is checked against; or null when the file
  // is gone by the time its size is read or it is opened (see gone), and then its entry leaves the cache with it.
  const cached = async (f, parse) => {
    try {
      const st = await fsp.stat(f);
      const hit = cache[f];
      if (hit && hit.size === st.size && hit.mtimeMs === st.mtimeMs && hit.names === names) {
        return { data: hit.data, mtimeMs: st.mtimeMs };
      }
      const data = await parse(f, st);
      cache[f] = { size: st.size, mtimeMs: st.mtimeMs, names, data };
      changed = true;
      return { data, mtimeMs: st.mtimeMs };
    } catch (e) {
      if (!gone(e)) throw e;
      if (cache[f]) { delete cache[f]; changed = true; }
      return null;
    }
  };
  const worker = async () => {
    for (let f; (f = queue.pop()); ) {
      // The time the file last changed is part of the key of its entry in the cache, so what it gave stays right.
      const parse = (x, st) => parseSession(x, named, st.mtime.toISOString());
      const read = await cached(f, parse);
      // A file gone since its folder was listed is left out, as the next build will leave it out: its conversation is
      // then the summary's, as any other Claude Code has deleted (see buildProject).
      if (!read) continue;
      const { data, mtimeMs } = read;
      // A conversation's usage is its own plus that of its subagents whose files are still there, and so are the headers it
      // changed, in the order of their times, its own first when they are the same.
      const usage = addUsage({}, data.usage), planHeaders = [...data.planHeaders];
      for (const sub of await subagentFiles(f)) {
        const given = (await cached(sub, (x) => parseSubagent(x, named)))?.data;
        addUsage(usage, given?.usage);
        planHeaders.push(...given?.planHeaders ?? []);
      }
      planHeaders.sort((a, b) => timeOf(a.at) - timeOf(b.at));
      // The folder of ~/.claude/projects it is in tells the project's main folder from a worktree, for the summary.
      // The file too, where a paste is confirmed against the words of a message (see messageLinesIn).
      copies.push({ s: { ...data, usage, planHeaders, folder: path.basename(path.dirname(f)), file: f }, mtimeMs });
    }
  };
  await Promise.all(Array.from({ length: 8 }, worker));
  // The cache only saves time: one the disk refuses stays in memory and is tried again next time, the page still opens.
  if (changed) await writeJson(CACHE_FILE, { version: CACHE_VERSION, files: cache }, 0).catch(() => {});
  // A conversation is known by the name of its file, and two folders of the project can hold a file of one name, as a
  // conversation of the main folder copied to a worktree's: it is one conversation, the one in the file that changed
  // last, and the other file adds nothing, nor its subagents' usage. A file with no line of the conversation has no
  // time (see parseSession) and is none, so it takes the place of no other. Of two files that changed at the same
  // moment, as a copy that kept the time of its original, the one whose folder's name sorts first: the main folder,
  // whose name starts those of its worktrees (see sessionFiles), then the worktrees by name, never the order the files
  // were read in.
  const kept = new Map();
  for (const copy of copies) {
    if (!copy.s.ts1) continue;
    const other = kept.get(copy.s.id);
    if (!other || copy.mtimeMs > other.mtimeMs || (copy.mtimeMs === other.mtimeMs && copy.s.folder < other.s.folder)) {
      kept.set(copy.s.id, copy);
    }
  }
  // unread: the conversations whose files were listed and none of them read, as one gone before it was opened. What a
  // build knows of them is not all there is: the discard an older version saved for one waits to be imported until its
  // file is read, or listed no more (see legacyInventory). unconfirmed: the conversations could not be listed at all
  // (see sessionFiles): one that seems gone may be there.
  const sessions = [...kept.values()].map((copy) => copy.s);
  sessions.unread = new Set(files.map((f) => path.basename(f, '.jsonl')).filter((id) => !kept.has(id)));
  sessions.unconfirmed = files.unconfirmed === true;
  if (files.error) sessions.error = files.error;
  return sessions;
}

// ---------- the summary of the conversations: what stays of one once Claude Code deletes its file ----------

// Claude Code deletes a conversation 30 days after its last change. What a task needs of it
// stays here for good, by conversation id: project and folder, title, first and last time, whether no valid time came
// before its first message (startUnknown, see parseSession), usage with its subagents', plan with its path and whether
// the conversation only read or named it (planRead, see updateSummary), the conversation it
// continues (worked out while both were on disk), whether it ended with a restart prompt,
// the fingerprint of that prompt once another conversation used it, or once the start of its batch did when the answer
// that offered it had no time of its own (restartUsedByBatch, see updateSummary), written until its project switched to
// the reasons of section 3.3 of the prompts plan, the mark of its first message (see
// markOf) and, when a mark of another kind ends that message, the manual task its mark above names (taskRef), and the
// marks that let a later conversation join it: the latest one its restart prompts ended with and the latest review its
// requests for Codex named, each with its time, and what its handoff cards decided (see noteCard and keepCard). No text
// of the conversation but two: the latest restart prompt still waiting in each task, with the time it was offered, until
// it is used, discarded or overtaken in its own conversation (see parseSession), so a task can be resumed after a month
// too; and the facts of the latest card of each task.
// Unlike the cache it cannot be rebuilt: it is the only copy of what Claude Code has deleted. So only the server writes
// it, one that cannot be read is set aside and never written over, an entry of another shape loses only what it cannot
// keep (see repairEntry), and a new shape of the entries reaches the old ones through a migration, never by dropping them.
const SUMMARY_FILE = path.join(DATA, 'conversations.json');
// Its own number, apart from CACHE_VERSION: bump it with a step in SUMMARY_MIGRATIONS, and STATE_VERSION with it. An
// older server checks only the number of state.json before it opens this file, and sets aside, as unreadable, a summary
// whose number is newer than its own (see saveSummary).
const SUMMARY_VERSION = 7;
// Step n turns a summary of version n - 1 into one of version n, keeping every entry. Those of conversations still on
// disk are written anew at the next build anyway; the step is for the others, whose files are gone for good.
const SUMMARY_MIGRATIONS = {
  // 2: restartMark, restartAt, reviewRef and reviewAt, read from the conversation's file. One already gone gets none:
  // the time of the restart prompt it may keep is not known, and a guessed one could put it before a real hand-over.
  // That prompt still links a conversation it was pasted into unchanged, by its text.
  2: (saved) => saved,
  // 3: card, what the handoff cards of the conversation said. None was read before, so no entry has one.
  3: (saved) => saved,
  // 4: taskRef, the manual task named on a line of the first message above a mark of another kind. One already gone
  // gets none: its first message is gone, and its mark keeps it where it was.
  4: (saved) => saved,
  // 5: planRead, which marks a plan the conversation only read or named, never edited. One already gone gets none: how
  // it worked on its plan went with its file, and without the mark its plan counts as edited, the plan of its task as
  // it was until now (see fromSummary).
  5: (saved) => saved,
  // 6: reviewFile, the answer file of the request for Codex, beside reviewRef, where the board reads the round's
  // verdict (see roundOf). One already gone gets none: its round shows no bar rather than one read from a guessed path.
  6: (saved) => saved,
  // 7: planId, the id of the conversation's plan, by which it follows the plan when its file changes name, and
  // planAside, a plan it only consulted; and planUnsure, which marks a plan it is shown in while nothing says whether
  // that plan has the method's header. An entry written before has none of them: it keeps its plan, in whose task it
  // already was, and takes the id of the file with that name at the first build (see plansOf).
  7: (saved) => saved,
};
const RESTART_MAX = 16 * 1024; // the longest restart prompt kept, in bytes: the longest seen so far is 11.7 KB
const SUMMARY_EVERY = 10 * 60000; // written at most this often: files stay 30 days, so a round missed is made up

const validUsage = (u) => u !== null && typeof u === 'object' && !Array.isArray(u)
  && Object.values(u).every((n) => Array.isArray(n) && n.length === 6 && n.every(Number.isFinite));
// An entry is read field by field (see repairEntry): only what no repair can give is checked here, an object that
// names its project.
const validEntry = (e) => e !== null && typeof e === 'object' && typeof e.project === 'string';
const TEXT_FIELDS = ['folder', 'title', 'plan', 'planPath', 'planId', 'planAside', 'parent', 'mark', 'restartPrompt', 'restartUsed',
  'restartUsedByBatch', 'restartMark', 'restartAt', 'reviewRef', 'reviewAt', 'reviewFile'];
// Of those, the times of the latest marked restart prompt and request for Codex: text that is no time is let go too.
// Read as a time, it would count as moment zero, before every other conversation (see handedOver and marksOf).
const TIME_FIELDS = new Set(['restartAt', 'reviewAt']);
const validField = (k, v) => v === undefined || (TIME_FIELDS.has(k) ? isTime(v) : typeof v === 'string' && (k !== 'planId' || PLAN_ID_ALONE.test(v)));
// The id of a manual task, as newId makes it and TASK_MARK reads it, the only taskRef the server writes. Checked by its
// type first, as a card is (see cardText): a number or a list would pass as text, and some objects would throw.
const isTaskId = (v) => typeof v === 'string' && /^[a-f0-9]{8}$/.test(v);
// The card kept with an entry (see noteCard), checked field by field as it was when it was written: a card in another
// shape, as from a damaged file, is left out of its entry alone, which keeps its usage, its links and its dates. Each
// check looks at the type before anything else, because a regular expression turns any value into text: a number would
// pass as one, and an object that cannot become text would throw, and readSummary would set the whole summary aside.
const cardText = (v, max) => typeof v === 'string' && v !== '' && [...v].length <= max && !CARD_CONTROL.test(v);
const dateOrNone = (v) => v === null || isDay(v);
const decisionOf = (d, valid) => d === undefined || (d !== null && typeof d === 'object' && isTime(d.at) && valid(d.value));
const validParams = (p) => p !== null && typeof p === 'object' && !Array.isArray(p)
  && Object.values(p).every((v) => Number.isFinite(v) || (typeof v === 'string' && v.length <= 120));
const STEP_WAITS = ['new', 'same', 'unread'];
const validStep = (s) => s !== null && typeof s === 'object' && isTime(s.at) && (s.wait === undefined || STEP_WAITS.includes(s.wait));
const validProblem = (p) => p !== null && typeof p === 'object' && (p.line === null || Number.isInteger(p.line))
  && typeof p.code === 'string' && /^card\.[A-Za-z]{1,40}$/.test(p.code) && validParams(p.params)
  && (p.at === undefined || isTime(p.at));
const validGoal = (v) => v !== null && typeof v === 'object' && cardText(v.title, 320)
  && (v.id === null || (typeof v.id === 'string' && /^[0-9a-f]{8}$/.test(v.id)));
// A goal decided before the latest (see noteGoal): one named by its title alone has the fingerprint of the whole title,
// never compared by the start of it.
const validGoalBefore = (v) => v === null || (validGoal(v) && (v.id !== null ? v.key === undefined
  : typeof v.key === 'string' && /^[0-9a-f]{16}$/.test(v.key)));
function validCard(c) {
  const { title, where, wait, goal, problems } = c ?? {};
  return c !== null && typeof c === 'object' && !Array.isArray(c) && isTime(c.at)
    && (title === undefined || (cardText(title, 100) && isTime(c.titleAt) && typeof c.titleWhole === 'boolean'))
    && (c.titleRepeats === undefined
      || (Array.isArray(c.titleRepeats) && c.titleRepeats.length <= TITLE_REPEATS && c.titleRepeats.every(isTime)))
    && (c.titleBefore === undefined || isTime(c.titleBefore))
    && (where === undefined || cardText(where, 400))
    && (wait === undefined || (wait !== null && typeof wait === 'object' && isTime(wait.since)
      && (wait.what === undefined || cardText(wait.what, 200)) && decisionOf(wait.by, dateOrNone)))
    && (c.waitEnded === undefined || isTime(c.waitEnded))
    && (c.steps === undefined || (Array.isArray(c.steps) && c.steps.length <= CARD_STEPS && c.steps.every(validStep)))
    && decisionOf(goal, (v) => v === null || validGoal(v))
    && (c.goalsBefore === undefined || (Array.isArray(c.goalsBefore) && c.goalsBefore.length <= GOALS_BEFORE
      && c.goalsBefore.every((d) => decisionOf(d, validGoalBefore))))
    && decisionOf(c.due, dateOrNone) && decisionOf(c.doneWhen, (v) => cardText(v, 300))
    && (c.finished === undefined || (c.finished !== null && typeof c.finished === 'object' && isTime(c.finished.at)))
    && (problems === undefined || (Array.isArray(problems) && problems.length <= PROBLEMS_KEPT && problems.every(validProblem)));
}
// Tells the restart prompt another conversation used from a newer one of the same conversation, with none of its text.
const fingerprint = (prompt) => crypto.createHash('sha256').update(prompt).digest('hex').slice(0, 16);
// Tells an offer of a restart prompt whose answer had no time of its own (see parseSession) from the same text offered
// again in a later answer, by its text and its place, with none of its text either.
const offerPrint = (s) => fingerprint(`${s.untimedOffer}\n${s.prompt}`);

// The steps of a card kept by a server before 0.10.4, which kept no steps (see noteCard), made from what it kept: the
// latest end of a wait, waitEnded, after a card that waited at a time not kept, put at that same moment; then the
// latest card, and before it, when it waits, the card of the conversation that started its wait. Every fact it kept
// of the wait stays, and the status it gave is the same.
function stepsBefore(c) {
  const steps = c.waitEnded ? [{ at: c.waitEnded, wait: 'new' }, { at: c.waitEnded }] : [];
  if (!c.wait) return c.at === c.waitEnded ? steps : [...steps, { at: c.at }];
  if (c.wait.since !== c.at) steps.push({ at: c.wait.since, wait: 'new' });
  return [...steps, { at: c.at, wait: c.wait.since === c.at ? 'new' : 'same' }];
}

// An entry of the summary set right field by field, as a damaged file may leave it: how many of its fields and of its
// times it set right, or null for an entry it leaves as it is, which no build reads. A text field of another shape, or
// a restart or request time that is no time (validField), is let go, and a usage of another shape emptied. The mark of
// a plan only read (planRead) is let go unless it is true, the one value written: without it the plan counts as edited,
// as in an entry written before the mark (see fromSummary); so is that of a plan it may not be in (planUnsure). A last
// activity time that is not one takes the latest valid time the entry keeps of its own: its first activity, its restart
// prompts, its request for Codex, its card (one it keeps, see validCard). Later, never earlier, so a prompt it offered
// never looks written before it was. Never the summary's write time, which moves at every save whatever the
// conversation. A first activity time that is not one takes the last when that one is valid, else the same as the last.
// With no time at all, or no project (validEntry), the entry stays in the file as it is and is shown nowhere. A first
// time taken from elsewhere is not when the first message was sent: startUnknown, so its mark neither uses a prompt nor
// contradicts a saved link (see buildProject).
function repairEntry(e) {
  if (!validEntry(e)) return null;
  const [ts0, ts1] = [isTime(e.ts0), isTime(e.ts1)];
  const own = ts1 ? null : [e.ts0, e.restartAt, e.restartPromptAt, e.reviewAt, validCard(e.card) && e.card.at]
    .filter(isTime).sort((a, b) => Date.parse(a) - Date.parse(b)).at(-1);
  if (!ts1 && !own) return null;
  let fields = 0, times = 0;
  for (const k of TEXT_FIELDS) if (!validField(k, e[k])) { delete e[k]; fields++; }
  for (const k of ['planRead', 'planUnsure']) if (Object.hasOwn(e, k) && e[k] !== true) { delete e[k]; fields++; }
  if (!validUsage(e.usage)) { e.usage = {}; fields++; }
  if (!ts0) { e.ts0 = ts1 ? e.ts1 : own; e.startUnknown = true; times++; }
  if (!ts1) { e.ts1 = own; times++; }
  return { fields, times };
}

// What places a conversation in its task once its file is gone (see buildProject and fromSummary): its project, when it
// started, the conversation it continues, its mark, the manual task it names and its plan, by file and by id. placed
// keeps it of each entry as the summary on disk has it, and an entry whose place changed makes the next save urgent
// (see saveSummary).
const placeOf = (e) => JSON.stringify([e.project, e.ts0, e.startUnknown, e.parent, e.mark, e.taskRef, e.plan, e.planPath, e.planRead, e.planId, e.planAside, e.planUnsure]);
const placesOf = (entries) => new Map(entries.map(([id, e]) => [id, placeOf(e)]));
// The start of the summary's entry of a conversation read from its file, v, linked as s (where its parent and its own
// plan are known, see plansOf): what places it, with its title, its times and its usage. The register keeps the same
// of each conversation that offered a prompt (see recordOffers), so that its prompts can still be placed in their
// task once the file is gone, if the summary never saved it (see savedPlace). startCopied, written beside a mark,
// says whether the first message that carries it is a fork's copy of another conversation's (see parseSession): once
// the file is gone, only that tells a batch's genuine start from a copy (see settleOffers).
const PLACE_FIELDS = ['project', 'folder', 'title', 'ts0', 'ts1', 'usage', 'aiTitle', 'startUnknown', 'plan', 'planPath',
  'planRead', 'planId', 'planAside', 'planUnsure', 'parent', 'mark', 'taskRef', 'startCopied'];
const placedEntry = (project, v, s) => ({ project: project.id, folder: v.folder, title: titleOf(v), ts0: v.ts0, ts1: v.ts1,
  usage: v.usage, ...(v.title && { aiTitle: true }), ...(v.startUnknown && { startUnknown: true }),
  ...(s.own.plan && { plan: s.own.plan, ...(s.own.planPath && { planPath: s.own.planPath }), ...(!s.own.planEdited && { planRead: true }),
    ...(s.own.planId && { planId: s.own.planId }), ...(s.own.unsure && { planUnsure: true }) }),
  ...(s.planAside && { planAside: s.planAside }),
  ...(s.parent && { parent: s.parent }),
  ...(v.mark && { mark: v.mark, startCopied: v.startCopied }),
  ...(v.taskRef && v.taskRef !== taskIn(v.mark) && { taskRef: v.taskRef }) });
// The restart prompt each entry of the summary on disk keeps, or the notice of one too long, by conversation: what a
// save carries forward while the register has not saved it (see saveSummary).
const keptPromptsOf = (entries) => new Map(entries.filter(([, e]) => e.restartPrompt !== undefined || e.restartTooLong)
  .map(([id, e]) => [id, e.restartTooLong ? { restartTooLong: true, restartPromptAt: e.restartPromptAt }
    : { restartPrompt: e.restartPrompt, restartPromptAt: e.restartPromptAt }]));

// A file that does not parse, has another shape, or comes from a newer Zordon counts as unreadable: the server
// renames it aside, date and time in the name, and starts an empty summary; the brief leaves it where it is. An entry
// of another shape costs only its own fields, or itself (see repairEntry): skipped keeps, by id, those no build reads,
// to write them back as they were.
function readSummary() {
  const r = { entries: {}, skipped: new Map(), updated: null, readable: false, changed: false, writable: !BRIEF, writtenAt: 0,
    placed: new Map(), urgent: false, onDisk: new Map(), carried: false };
  try {
    let saved = JSON.parse(fs.readFileSync(SUMMARY_FILE, 'utf8'));
    const from = saved?.version;
    if (!Number.isInteger(from) || from < 1 || from > SUMMARY_VERSION) throw new Error(ownLanguage().t('log.summaryVersion', { version: from }));
    for (let v = from + 1; v <= SUMMARY_VERSION; v++) saved = SUMMARY_MIGRATIONS[v](saved);
    const { conversations: entries, updated } = saved;
    if (!entries || typeof entries !== 'object' || Array.isArray(entries)
      || (updated !== null && (typeof updated !== 'string' || isNaN(Date.parse(updated))))) throw new Error(ownLanguage().t('log.summaryShape'));
    // An entry no repair can read leaves entries before anything below reads or changes it, and goes back to the file
    // as it was (see saveSummary).
    let fields = 0, times = 0, repaired = 0;
    for (const [id, e] of Object.entries(entries)) {
      const fixed = repairEntry(e);
      if (!fixed) { r.skipped.set(id, e); delete entries[id]; continue; }
      fields += fixed.fields;
      times += fixed.times;
      if (fixed.fields || fixed.times) repaired++;
    }
    // Said in counts only, never with what the conversations said; the entries skipped at every start, as long as they
    // are in the file.
    if ((repaired || r.skipped.size) && !BRIEF) {
      console.error(ownLanguage().t('log.summaryEntriesRepaired', { count: repaired + r.skipped.size, fields, times, skipped: r.skipped.size }));
    }
    // A card, or a manual task's reference (taskRef), that does not pass leaves its entry; the rest of the summary is
    // read, and said so. Without its reference, a conversation goes back to the manual task its mark names, if any (see
    // fromSummary).
    let cardsDropped = 0, refsDropped = 0, cardsUpgraded = 0;
    for (const e of Object.values(entries)) if (Object.hasOwn(e, 'card') && !validCard(e.card)) { delete e.card; cardsDropped++; }
    for (const e of Object.values(entries)) if (Object.hasOwn(e, 'taskRef') && !isTaskId(e.taskRef)) { delete e.taskRef; refsDropped++; }
    if (cardsDropped && !BRIEF) console.error(ownLanguage().t('log.summaryCardsDropped', { count: cardsDropped }));
    if (refsDropped && !BRIEF) console.error(ownLanguage().t('log.summaryTaskRefsDropped', { count: refsDropped }));
    // A card kept by a server before 0.10.4 has no steps; before 0.10.7 its problems were all of its latest card, and
    // had no time of their own.
    for (const e of Object.values(entries)) {
      if (e.card && !e.card.steps) { e.card.steps = stepsBefore(e.card); cardsUpgraded++; }
      for (const p of e.card?.problems || []) if (p.at === undefined) { p.at = e.card.at; cardsUpgraded++; }
    }
    // A migrated summary, or one that set right a field or a time, let go of a card or a reference or gave a card what
    // it lacked, is written in the new shape at the first build, even when no conversation it concerns is on disk.
    return { ...r, entries, updated, readable: true, placed: placesOf(Object.entries(entries)),
      onDisk: keptPromptsOf(Object.entries(entries)),
      changed: from < SUMMARY_VERSION || repaired > 0 || cardsDropped > 0 || refsDropped > 0 || cardsUpgraded > 0 };
  } catch (e) {
    if (e.code === 'ENOENT' || BRIEF) return r;
    const d = new Date();
    const aside = `${SUMMARY_FILE}.unreadable-${localDate(d)}-${d.toTimeString().slice(0, 8).replaceAll(':', '')}`;
    try {
      fs.renameSync(SUMMARY_FILE, aside);
    } catch (e2) {
      // Left where it is, it would be written over at the first save: this run keeps its summary in memory only.
      console.error(ownLanguage().t('log.summaryStuck', { file: SUMMARY_FILE, problem: e.message, moveProblem: e2.message }));
      return { ...r, writable: false };
    }
    console.error(ownLanguage().t('log.summaryAside', { problem: e.message, aside }));
    return r;
  }
}
const summary = readSummary();

// The title a conversation shows: its ai-title, else the start of its first message on one line, so that it does not
// break the line of the page or of the brief that shows it.
const titleOf = (s, n = 80) => s.title || oneLine(s.firstUser).slice(0, n);
// The name the page and the brief give a conversation: the title of its latest handoff card, which says what its work became,
// in the language Claude writes in, where Claude Code's says how it started, in that of its first message. Not what is saved,
// nor the words an area is guessed from, which stay titleOf.
const conversationName = (s) => s.card?.title || titleOf(s);

// A conversation whose file is gone, rebuilt from its entry as buildProject needs it. What needs the text is not there:
// no first messages to link a chain by (the link is in the entry), no review request, no lots said done. A title that
// was Claude's own (aiTitle) goes back to being a title, shown whole; any other stands in for the first message it
// was cut from, so titleOf cuts it again as before. Either way a task named after this conversation keeps its name.
// Entries written before aiTitle do not know where their title came from and keep the cut. The restart prompt kept, or
// the one too long to keep, comes with the time it was offered (restartPromptAt), which puts it in order with the
// prompts of the other conversations of its task. An entry written before 0.10.5 has none: its time is that of the
// latest prompt that ended with a mark, which it is when it ends with that mark (see parseSession); otherwise it is not
// known, and promptAt stays null. A saved time that is not one counts as none, checked by its type first (see isTime):
// any other value could throw when read as a time, and the whole board with it. Its plan was edited unless the entry
// says it was only read or named (planRead), so that the rule about such a plan in a chain's piece is the one it met
// while its file was there (see buildProject). An entry without that mark counts as edited, as every entry did before
// the mark was written: one that only read its plan and was gone by then keeps that plan, as nothing tells how it
// worked on it, and one whose plan the summary had let go has none to give back.
function fromSummary(id, e) {
  const promptMark = endingMark(e.restartPrompt);
  return { id, gone: true, title: e.aiTitle ? e.title : null, firstUser: e.title || '', ts0: e.ts0, ts1: e.ts1,
    startUnknown: Boolean(e.startUnknown), usage: e.usage, plan: e.plan || null, planEdited: !e.planRead,
    planPath: e.planPath || null, planId: e.planId || null, planHeaders: [], mark: e.mark || null, taskRef: e.taskRef || taskIn(e.mark),
    userHeads: [], userTimes: [], userMarks: [], prompt: e.restartPrompt || null, promptMark,
    promptAt: isTime(e.restartPromptAt) ? e.restartPromptAt
      : promptMark && promptMark === e.restartMark ? e.restartAt || null : null, hasRestart: Boolean(e.hasRestart),
    restartTooLong: Boolean(e.restartTooLong), restartMark: e.restartMark || null, restartAt: e.restartAt || null,
    reviewRef: e.reviewRef || null, reviewAt: e.reviewAt || null, reviewFile: e.reviewFile || null, review: null,
    card: e.card || null,
    // What followed the prompt is gone with the file, and the summary keeps only a prompt that still waited. Nothing
    // moves the time it keeps either, so its offer needs no place (see parseSession).
    promptOvertaken: false, untimedOffer: null,
    // The summary keeps one prompt of a conversation, or the notice of one too long, and no id of its offer: it is
    // known by its conversation's, which no later offer can share once the file is gone.
    promptId: e.restartPrompt || e.restartTooLong ? `${id}:legacy` : null, notShownBy: null, offers: [], messages: [],
    // Its first message starts a batch only when the entry says it was the person's own, not a fork's copy (R-50 E1):
    // an entry saved before the summary kept that does not say, and its start settles no prompt now, as a copy's would;
    // a prompt it settled while its file was there stays settled by the reason the register keeps (see settleOffers).
    carded: false, startId: null, startCopied: e.startCopied !== false };
}

// What the summary keeps of a conversation's card (see noteCard). The facts of a task's latest card stay whole, on the
// entry of the conversation that holds it (keep 'whole'); on the others what only that latest card shows is let go,
// once a newer card of the task overtakes theirs: "Where we are", the wait's words and date. But the wait the task
// waits for can be of another conversation than its latest card, as after a card whose wait did not pass: that one
// keeps its wait whole (keep 'wait'), also once work after a card ended it, while a card can still bring it back. What
// is left is small and still needed: the time of the card, which makes a conversation alone a task; its title, with the
// times that put it in order with the titles of the other conversations, which a later rename is measured against; the
// decisions with their times; whether it finished; its steps, which put its waits in order with those of the other
// conversations; and its problems, each said for as long as it bears on the task, which a newer card of another
// conversation does not end by itself (see factsOf).
function keepCard(c, keep) {
  if (keep === 'whole') return c;
  const { where, wait, ...rest } = c;
  return keep === 'wait' && wait ? { ...rest, wait } : rest;
}

// After a build, what the summary keeps of a project's conversations. One on disk is written anew from what was read
// (the file wins): its own plan (see plansOf), without the one spread from its piece, with its path, its id and, when
// it only read or named that plan, a mark that says so (planRead). Such a plan is kept also when its piece turns out
// to be a chain's, which lets go of it at every build (see buildProject): the joins of its piece rest on it, and
// without it, once the file is gone, the same links could join other pieces. The prompt it offers leaves a
// fingerprint once another conversation used it (restartUsed), not when only the start of its batch did
// (usedByBatch), as every build finds that use again by the times (see buildProject); but when the answer that
// offered it had no time of its own, which a later line moves, the summary keeps that use too, by the offer's text
// and place (restartUsedByBatch), written again at every build that finds it and so ended once the conversation
// offers another prompt, or the same one in another answer. Of a gone one only these can change: the id of its plan,
// once its file is found to have one, and whether it is in that plan, when it was not known (planUnsure); its restart
// prompt, let go of once it is used, discarded or overtaken by a newer one; its link, let go of once the marks
// contradict it (rejectedParent, see buildProject); and the facts of its card, once that is no longer the latest of its
// task (see keepCard). kept: by conversation, { prompt, at }, the prompt its task offers first, or the one its task
// holds while its plan's id is not known that the summary already saved, with the time it was offered (see
// buildProject), prompt undefined for one known only as too long to keep; cardKept: by conversation, what of its card
// stays, 'whole' for those that hold the latest card of their task, 'wait' for those whose wait their task waits for;
// latest: the conversations no newer build has read (see latestReadOf), the only ones written. The uses, restartUsed
// and restartUsedByBatch, are the outgoing view's, which only a project that has not switched yet works out (switching,
// see buildProject): once it has, they are no longer written, and what an earlier build wrote there stays as it was,
// read by no one, unless the register is lost and the project switches again (R-50 decision 3).
function updateSummary(project, alive, byId, kept, cardKept, latest, switching) {
  const entries = summary.entries;
  const put = (id, entry) => {
    if (!latest.has(id)) return;
    if (JSON.stringify(entry) === JSON.stringify(entries[id])) return;
    entries[id] = entry;
    summary.changed = true;
    if (placeOf(entry) !== summary.placed.get(id)) summary.urgent = true;
  };
  for (const v of alive) {
    const s = byId.get(v.id); // the same conversation after linking, where its parent is known
    const keep = kept.get(v.id), tooLong = keep !== undefined && Buffer.byteLength(keep.prompt, 'utf8') > RESTART_MAX;
    const before = entries[v.id] ?? {};
    const uses = switching ? {
      ...(s.usedBy && !s.usedByBatch && { restartUsed: fingerprint(v.prompt) }),
      ...(s.usedByBatch && v.untimedOffer !== null && { restartUsedByBatch: offerPrint(v) }),
    } : Object.fromEntries(['restartUsed', 'restartUsedByBatch'].filter((k) => Object.hasOwn(before, k)).map((k) => [k, before[k]]));
    put(v.id, { ...placedEntry(project, v, s),
      ...(v.prompt && { hasRestart: true }),
      ...(v.restartMark && { restartMark: v.restartMark, restartAt: v.restartAt }),
      ...(v.reviewRef && { reviewRef: v.reviewRef, reviewAt: v.reviewAt, ...(v.reviewFile && { reviewFile: v.reviewFile }) }),
      ...uses,
      ...(keep && { ...(tooLong ? { restartTooLong: true } : { restartPrompt: keep.prompt }), restartPromptAt: keep.at }),
      ...(v.card && { card: keepCard(v.card, cardKept.get(v.id)) }) });
  }
  for (const s of byId.values()) {
    if (!s.gone) continue;
    // One the summary has never saved starts from what the register keeps of it (see savedPlace).
    const entry = { ...(entries[s.id] ?? s.registerEntry) }, keep = kept.get(s.id);
    if (!keep) { delete entry.restartPrompt; delete entry.restartTooLong; delete entry.restartPromptAt; }
    else if (keep.prompt !== entry.restartPrompt && !(keep.prompt === undefined && entry.restartTooLong)) {
      // Another offer of the conversation, which the register keeps, comes first in its task now.
      delete entry.restartPrompt;
      delete entry.restartTooLong;
      if (keep.prompt === undefined || Buffer.byteLength(keep.prompt, 'utf8') > RESTART_MAX) entry.restartTooLong = true;
      else entry.restartPrompt = keep.prompt;
      entry.restartPromptAt = keep.at;
    }
    if (s.rejectedParent) delete entry.parent;
    // A plan it was shown in while nothing said whether it has a header: its file is back, and says it (see plansOf).
    if (entry.planUnsure && s.planAside) {
      entry.planAside = entry.plan;
      for (const k of ['plan', 'planPath', 'planRead', 'planUnsure']) delete entry[k];
    } else if (entry.plan && entry.plan === s.own.plan) {
      if (s.own.planId) entry.planId = s.own.planId;
      if (!s.own.unsure) delete entry.planUnsure;
    }
    if (entry.card) entry.card = keepCard(entry.card, cardKept.get(s.id));
    put(s.id, entry);
  }
}

// Only the page's server saves it, never the brief: when an entry changed, at most every 10 minutes (the first build
// after a start at once), all or nothing through writeJson; at once, though, when what places a conversation in its task
// changed (see placeOf), as for a conversation just started: the register may hold its prompt, which a cold page or
// brief could place nowhere if Claude Code deleted the file before the next round. A save that fails is tried again at
// the next round.
// state.json gets this server's number first, even when it is missing or nothing in it changed: an older server would
// pass its check of state.json, then take this summary for unreadable and start an empty one. If state.json cannot be
// written, the summary on disk stays as it is, readable by both.
async function saveSummary({ mayChangeState = true } = {}) {
  if (!summary.changed || !summary.writable || (!summary.urgent && Date.now() - summary.writtenAt < SUMMARY_EVERY)) return;
  // From inside a change (see publish), state.json is not written: that would wait for the change under way.
  if (!stateFileCurrent && !mayChangeState) return;
  summary.changed = false;
  summary.writtenAt = Date.now();
  if (!stateFileCurrent) {
    try {
      await change(() => {})(); // nothing to change: change writes the state while the file is not current
    } catch (e) {
      summary.changed = true;
      console.error(ownLanguage().t('log.summaryWaitsForState', { problem: e.message }));
      return;
    }
  }
  const updated = new Date().toISOString();
  // The summary lets go of the prompts its tasks no longer offer, and of those the register keeps the text. While the
  // register has changes it has not saved, or cannot save at all (a newer one, one that cannot be set aside), the
  // only copy of a prompt whose conversation is gone could go with them: so the summary goes on being saved, but each
  // prompt the file on disk keeps and these entries let go stays in it, until a save made once the register holds
  // everything (see saveOffers). Asked here, after the wait above, of the entries as they are written: meanwhile
  // another build may have let go of a prompt whose register save is still under way or has failed. The memory lets go
  // of it all the same, and the board does not show it.
  const entries = { ...summary.entries };
  summary.carried = false;
  if (!offers.writable || offers.saved !== offers.changes) {
    for (const [id, kept] of summary.onDisk) {
      const e = entries[id];
      if (!e || e.restartPrompt !== undefined || e.restartTooLong) continue;
      entries[id] = { ...e, ...kept };
      summary.carried = true;
    }
  }
  // The entries no build reads go back as they were read (see readSummary), unless a conversation on disk wrote its
  // own since.
  const conversations = Object.fromEntries([...summary.skipped, ...Object.entries(entries)]);
  // A place that changes while the file is written makes the next save urgent again (see updateSummary).
  const placed = placesOf(Object.entries(summary.entries)), urgent = summary.urgent;
  summary.urgent = false;
  try {
    await writeJson(SUMMARY_FILE, { version: SUMMARY_VERSION, updated, conversations }, 0);
    summary.updated = updated;
    summary.placed = placed;
    summary.onDisk = keptPromptsOf(Object.entries(entries));
  } catch (e) {
    summary.changed = true;
    summary.urgent ||= urgent;
    console.error(ownLanguage().t('log.summaryNotWritten', { problem: e.message }));
  }
}

// ---------- the register of offers: every restart prompt offered, and what Zordon made of it ----------

// The summary keeps one prompt per task, the latest still waiting, and lets go of the others: when two conversations of
// a task each leave a prompt and Claude Code deletes both, only one comes back. The register keeps every offer instead,
// by its id (see offerIdOf), in a file of its own: the project and the conversation it was offered in, its mark, the
// digest of its text, its time or the bounds of it (see parseSession), its place and block, when a build first recorded
// it (seen, the other upper bound of its time) and first showed it waiting in a task (shown), its text or, for one
// longer than RESTART_MAX, only that it was too long (tooLong), and the outgoing decision about it (old): by each
// conversation it was read in (its own, a fork that copied it, or its own once only the summary is left of it), what
// the board made of it at the latest build that read it there, with the cause and the moment that decision was first
// recorded, until its project switched to the reasons of section 3.3; since, a conversation that reads it is noted as
// having read it (READ), and a decision already recorded stays as it was (R-50 decision 3). A fork whose copy has other
// words than the offer's (conflict) keeps its digest in its own decision.
// Each record also keeps the reasons that settled it (reasons, see settleOffers), the evidence about that offer found
// while it was there to find, and since when it is held while its plan's id is not known (held). The page, the brief and
// Resume take back from it what Claude Code has deleted: every offer of a conversation, each waiting until a reason of
// its own settles it. Unlike the cache it cannot be rebuilt once the conversations are gone, so it follows the
// summary's rules: only the page's server writes it, all or nothing, one it cannot read is set aside and never written
// over, one from a newer Zordon is left as it is and not written, and what it does not know of a record or of the file
// is kept as it was. The brief reads it and writes nothing, and leaves one it cannot read where it is.
const OFFERS_FILE = path.join(DATA, 'offers.json');
const OFFERS_VERSION = 1;
const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
// A record this server can add to: one of another shape stays in the file as it is, and a new reading of the same offer
// replaces it.
const usableRecord = (r) => isObject(r) && typeof r.project === 'string' && typeof r.conversation === 'string'
  && (typeof r.digest === 'string' || r.digest === null) && (r.old === undefined || isObject(r.old));
// A decision of a record this server can read. One of another shape, as null in a damaged file, says nothing of what
// the board made of the offer: what is judged by the decisions passes it over, and the file keeps it until a new reading
// of its conversation decides again (see recordOffers).
const readable = (view) => isObject(view) && typeof view.as === 'string';
// records: by offer id; rest: the other fields of the file, written back as they were; writable: whether this run
// records and saves (never the brief, nor a run that found a newer register or one it could not move aside); readable:
// whether the records are the register's, read or rightly empty, and not a stand-in for one that could not be used;
// newer; failed: whether the latest save failed; changes and saved: how many changes were made, and how many of them the
// latest save that worked holds; migrated: by project, when the switch to the rules of section 3.3 was made there (see
// legacyReasons), saved with the records it changed; conversations: by conversation, where each one that offered a
// prompt belongs, as the latest reading of its file found it (see placedEntry), saved with its offers in the same write.
// A register written before 0.14.40 has none: the summary places those conversations, as it did then.
function readOffers() {
  const r = { records: {}, rest: {}, byConversation: new Map(), writable: !BRIEF, readable: true, newer: false,
    failed: false, changes: 0, saved: 0, migrated: {}, conversations: {} };
  // The brief says nothing in the log: its output is the session's.
  const say = (key, params) => { if (!BRIEF) console.error(ownLanguage().t(key, params)); };
  try {
    const saved = JSON.parse(fs.readFileSync(OFFERS_FILE, 'utf8'));
    const version = isObject(saved) ? saved.version : undefined;
    // A newer Zordon wrote it: it is no damage, and it holds what only that version knows, as the texts of
    // conversations deleted since. Left where it is and never written, rather than rebuilt here without them.
    if (Number.isInteger(version) && version > OFFERS_VERSION) {
      say('log.offersNewer', { version });
      return { ...r, writable: false, readable: false, newer: true };
    }
    if (version !== OFFERS_VERSION || !isObject(saved.offers) || (saved.updated != null && !isTime(saved.updated))) {
      throw new Error(ownLanguage().t('log.offersShape'));
    }
    const { offers: records, conversations, ...rest } = saved;
    for (const [id, record] of Object.entries(records)) if (usableRecord(record)) indexOffer(r.byConversation, id, record);
    // An older version writes `migrated` back as it read it: null, or the projects this version switched.
    return { ...r, records, rest, migrated: isObject(rest.migrated) ? { ...rest.migrated } : {},
      conversations: isObject(conversations) ? conversations : {} };
  } catch (e) {
    if (e.code === 'ENOENT') return r;
    if (BRIEF) return { ...r, readable: false };
    // Set aside with the date and time in its name, so that its bytes can still be recovered; the register starts
    // empty and fills again from the conversations still on disk.
    const d = new Date();
    const aside = `${OFFERS_FILE}.unreadable-${localDate(d)}-${d.toTimeString().slice(0, 8).replaceAll(':', '')}`;
    try {
      fs.renameSync(OFFERS_FILE, aside);
    } catch (e2) {
      say('log.offersStuck', { file: OFFERS_FILE, problem: e.message, moveProblem: e2.message });
      return { ...r, writable: false, readable: false };
    }
    say('log.offersAside', { problem: e.message, aside });
    return r;
  }
}
// Each record is indexed under every conversation it was read in: its own, and each its decisions name, as a fork that
// copied it (see recordOffers), so that the prompt the summary keeps of a fork finds the record of its copy.
function indexOffer(byConversation, id, record) {
  for (const conversation of [record.conversation, ...Object.keys(isObject(record.old) ? record.old : {})]) {
    if (!byConversation.has(conversation)) byConversation.set(conversation, new Set());
    byConversation.get(conversation).add(id);
  }
}
const offers = readOffers();

// Where the register says conversation `id` belongs (see placedEntry), as an entry of the summary, read as one is (see
// repairEntry): a new object, or null when it keeps nothing a build can read. Which one wins: the summary, whenever it
// has an entry for the conversation, also one no build can read, as it keeps more (its card, its prompt, a link it let
// go since) and the page's server writes it after every build that changed it. The register's counts only for a
// conversation the summary never saved, as when its write failed or the server stopped between the two writes (R-50
// A1); the next save of the summary takes the conversation back from it (see updateSummary).
function savedPlace(id) {
  const kept = Object.hasOwn(offers.conversations, id) ? offers.conversations[id] : null;
  if (Object.hasOwn(summary.entries, id) || summary.skipped.has(id) || !isObject(kept)) return null;
  const e = Object.fromEntries(PLACE_FIELDS.filter((k) => Object.hasOwn(kept, k)).map((k) => [k, structuredClone(kept[k])]));
  if (!repairEntry(e)) return null;
  if (Object.hasOwn(e, 'taskRef') && !isTaskId(e.taskRef)) delete e.taskRef;
  return e;
}
// The id of the project conversation `id` belongs to, as a build places it: the summary's entry, whenever it has one,
// else the register's (see savedPlace); undefined when neither places it. Discard, Undo and Open build nothing: sent
// first to a new server by a page drawn before the restart, they find a conversation whose summary write failed only
// in the register (B67).
const placeOfConversation = (id) => (Object.hasOwn(summary.entries, id) ? summary.entries[id].project : savedPlace(id)?.project);

// What the register says to the page: 'newer' while it comes from a newer Zordon; 'stuck' while it can be neither read
// nor set aside, which only a restart tries again (see readOffers); 'failed' while its latest save failed, which the
// next build tries again (see saveOffers); null otherwise. The page shows a line until it is null again, so that nobody
// counts on a prompt it has not saved.
const offersProblem = () => (offers.newer ? 'newer' : BRIEF ? null : !offers.writable ? 'stuck' : offers.failed ? 'failed' : null);

// The outgoing decisions that end an offer, and so keep its text (see recordOffers); a prompt the board never selected
// keeps it only when its own conversation replaced it or went on without it.
const ENDED = new Set(['used', 'overtaken']), ENDED_UNSELECTED = new Set(['replaced', 'review', 'quiet']);
// What a conversation's view of a record says once its project has switched (see recordOffers): only that it read it.
const READ = { as: 'read' };

// When an offer was made, as a reading of its conversation gives it (see parseSession): its own time, or its bounds.
const offeredWhen = (o) => (o.at ? { at: o.at } : { after: o.after, before: o.before });
// Whether a record can be of the offer the summary keeps with the time `at` (see fromSummary): its own time is that one;
// with none, the summary took a time of its conversation after it (see parseSession), never one before its lower bound.
// A time not known says nothing against it.
const sameTime = (r, at) => !at || (r.at ? r.at === at : !r.after || Date.parse(at) >= Date.parse(r.after));
// The later and the earlier of two times, either of which may be missing.
const laterOf = (a, b) => (!a ? b : !b || Date.parse(a) >= Date.parse(b) ? a : b);
const earlierOf = (a, b) => (!a ? b : !b || Date.parse(a) <= Date.parse(b) ? a : b);

// The record of the prompt the summary keeps of a conversation Claude Code has deleted, s, which the board shows by its
// legacy id (see fromSummary): { id, digest }. It is the one record read there with the same words as that conversation
// read them (see wordsIn), at the same time (see sameTime): a fork's copy, whose record is its original's, included; of
// several, the one the outgoing view selected there at the latest build that read its file, as the summary kept that
// one's text before this version kept the first offer waiting in a task, which can be another. Otherwise a record of its own, by
// that legacy id. The summary can have held another prompt of the conversation before, which a record keeps under that
// id, its text or that it was let go: as an older version that found the file back on disk for a while can have saved a
// later prompt. That record stays as it is, and this prompt takes an id of its own, by its words and time. The page's
// Resume and Discard, which send the legacy id, reach the record by this same rule while the summary still holds those
// words (see shownRecord).
function summaryRecord(s) {
  const { records, byConversation } = offers;
  const digest = s.prompt == null ? null : digestOf(s.prompt);
  const same = (r) => usableRecord(r) && (digest ? wordsIn(r, s.id) === digest : Boolean(r.tooLong)) && sameTime(r, s.promptAt);
  const found = [...byConversation.get(s.id) || []].filter((id) => {
    const r = records[id];
    return same(r) && !r.legacy && readable(r.old?.[s.id]);
  });
  // Of several, not one its file no longer had (absent, see recordOffers), as an offer whose answer has no uuid and took
  // a new id once a line before it was edited: the summary holds the words of the one still there (R-50 C2). One alone,
  // even absent, is the prompt the summary holds, which its file no longer had (see offerEntries).
  const present = found.filter((id) => records[id].conversation !== s.id || records[id].absent === undefined);
  const read = found.length > 1 && present.length ? present : found;
  // Of several, the latest offered there, by its place and block: an earlier offer of the same words was replaced by it
  // in that conversation (see parseSession), so only the latest can be the prompt its task offered first, the one the
  // summary keeps, as it was the one the outgoing view selected. That view's decisions told them apart until a project
  // switched; since, a record's view says only that it was read there (see recordOffers, R-50 decision 3).
  const placed = read.every((id) => Number.isInteger(records[id].place) && Number.isInteger(records[id].block));
  const selected = read.length > 1 && placed ? [read.reduce((a, b) => {
    const [x, y] = [records[a], records[b]];
    return y.place > x.place || (y.place === x.place && y.block > x.block) ? b : a;
  })] : read;
  const legacy = records[s.promptId];
  const id = selected.length === 1 ? selected[0] : !usableRecord(legacy) || same(legacy) ? s.promptId
    : `${s.promptId}:${digestOf(`${digest}\n${s.promptAt}`).slice(0, 16)}`;
  return { id, digest };
}
// The digest of the words of a record as the conversation `conversation` read them: a copy with other words keeps its
// own in its decision (see recordOffers); null for a prompt known only as too long.
const wordsIn = (record, conversation) => {
  const view = isObject(record.old) ? record.old[conversation] : undefined;
  return isObject(view) && typeof view.digest === 'string' ? view.digest : record.digest;
};
// What keeps the words conversation `conversation` read of the record (see wordsIn): the record, or the view of a fork's
// copy with words of its own, which keeps them as a record keeps its own (B71).
const wordsHolder = (record, conversation) => (wordsIn(record, conversation) === record.digest ? record : record.old[conversation]);

// Each build has a number, taken as it starts. What it read of a conversation, from its file or from the summary, is
// put in the register and in the summary only when no newer build has put there what it read of the same conversation:
// a build that read the conversations before a later one finished cannot put back what the later one saw, its offers'
// decisions, the start and prompt of a conversation written again, or a conversation gone that the later one found back
// on disk, whose discarded prompt would lose its text (see recordOffers and updateSummary).
let buildEpoch = 0;
const readIn = new Map(); // conversation id -> the newest build that put in the register and the summary what it read
// conversation id -> the ids of the offers the newest build that read its file found there (see recordOffers)
const foundIn = new Map();
// The conversations of a build whose reading it may put there, now marked as its own: those no newer build has put.
function latestReadOf(ids, epoch) {
  const latest = new Set();
  for (const id of ids) {
    if ((readIn.get(id) ?? 0) > epoch) continue;
    readIn.set(id, epoch);
    latest.add(id);
  }
  return latest;
}

// What a build of a project saw of its offers, put in the register; the file is written by publish. alive: the
// conversations read from their files; byId: every conversation of the project after linking, those only the summary
// keeps included; decisions: by conversation, the outgoing decision about the prompt the board selects for it, { as, by },
// none once the project has switched (see buildProject);
// shownKeys: the records of the prompts the tasks show waiting, the notice of one too long included; latest: the
// conversations no newer build has read (see latestReadOf), the only ones whose decisions and facts are recorded and
// whose discarded prompts let go of their text; otherWork(conversation, mark): whether the board would hide a prompt
// with that mark in that conversation's task as other work, or hold it (see buildProject). evidence: the reasons the
// build found (see settleOffers), each added to its record once; heldIds: the records of the offers a task holds while
// its plan's id is not known (held, since when); switching: whether the project had not switched to those reasons when
// this build began, which then found the outgoing view's ends to carry forward (see legacyReasons), kept with the switch
// only from a reading of the whole project (see below).
// Which texts are kept: an offer shown waiting at least once, or one the outgoing view ended (used, gone past by a card,
// replaced or left behind by its own conversation), or held while its plan's id is not known after the summary had
// saved it; and, read while its conversation is on disk, one a card went past after the person wrote, as the selected
// prompt the board calls overtaken, and an earlier block of an answer, which the board never shows (B51), so that a
// later build can judge them by their own evidence once Claude Code has deleted the file; and one a reason settled,
// read while its conversation is on disk, so that it can be put back with its words. Never one for other work nor one
// held without having been saved, which only its file has. Nothing is let go but the text of a prompt the
// person discarded, once its conversation is gone, as the summary does, and while no fork that copied it can still
// show it (see copyShows).
// What its own conversation did after it is kept with it, as the latest reading found it: the answer whose card went
// past it (cardAfter) and how many answers with text followed (answersAfter); and the bounds of the time of one with
// none of its own come closer as later lines give them, while they agree (see parseSession).
function recordOffers(project, alive, byId, decisions, shownKeys, latest, otherWork, { evidence, heldIds, waitingWords, switching }) {
  if (!offers.writable) return;
  const now = new Date().toISOString(), { records, byConversation } = offers;
  let changed = false;
  const recordOf = (id, make) => {
    if (!usableRecord(records[id])) {
      records[id] = make();
      indexOffer(byConversation, id, records[id]);
      changed = true;
    }
    return records[id];
  };
  // Once the project has switched there is no outgoing decision any more (see buildProject): a conversation's view of a
  // record says only that it read it there (READ), with the digest of a copy's own words, and one already recorded stays
  // as it was while those words are the same, as the decision of the switch's day that savedFacts reads.
  const decide = (record, id, conversation, view) => {
    if (!latest.has(conversation)) return;
    const before = record.old?.[conversation];
    if (!switching && isObject(before) && before.digest === view.digest) return;
    if (before?.as === view.as && before.by === view.by && before.digest === view.digest) return;
    // What else the decision holds, as the words of a copy (see below), stays while its digest does.
    const { as, by, at, digest, ...rest } = isObject(before) && before.digest === view.digest ? before : {};
    record.old = { ...record.old, [conversation]: { as: view.as, ...(view.by && { by: view.by }), at: now,
      ...(view.digest && { digest: view.digest }), ...rest } };
    indexOffer(byConversation, id, record);
    changed = true;
  };
  // The words of `holder`: a record, or the view of a fork's copy with words of its own, which keeps them as a record
  // keeps its own (B71). past: what this reading of its conversation shows of the offer keeps its text (see above), or
  // that a task holds it while the summary has saved it. An outgoing decision that ended it, recorded until its project
  // switched, keeps it too: any of a record's (decisions), the copy's own for a view. waiting: whether a task shows it
  // waiting now, as a record once shown says (shown). A text let go once the offer was settled long enough (textGoneBy,
  // see letTextsGo) comes back from its file when the offer waits again, as after a Put Back: a waiting prompt never
  // loses its words. One the person's Discard let go does not.
  const keepText = (holder, text, past = false, waiting = false, decisions = Object.values(holder.old || {})) => {
    if (holder.textGoneBy && waiting && text != null && holder.text === undefined && !holder.tooLong) {
      delete holder.textGone;
      delete holder.textGoneBy;
    }
    if (holder.text !== undefined || holder.tooLong || holder.textGone || text == null) return;
    if (!(past || waiting || holder.shown || decisions.some((v) => readable(v) && (ENDED.has(v.as)
      || (v.as === 'unselected' && ENDED_UNSELECTED.has(v.by)))))) return;
    if (Buffer.byteLength(text, 'utf8') > RESTART_MAX) holder.tooLong = true; else holder.text = text;
    changed = true;
  };
  const markShown = (record, id) => {
    if (record.shown || !shownKeys.has(id)) return;
    record.shown = now;
    changed = true;
  };
  // A fork's copy held by its task while its plan's id is not known says so in its own view of the record, since when:
  // the record's `held` follows its original's conversation alone, which can be in another project and not held there,
  // and the words the copy holds must stay all the same (see textsToLetGo, R-51 B1).
  // Held since now, or no longer: then since when it is not (unheld), from which the 180 days of its words count again,
  // so that a prompt shown once its plan is back can still be put back with them (see textsToLetGo).
  const hold = (holder, held) => {
    if (held === Boolean(holder.held)) return;
    if (held) holder.held = now;
    else {
      delete holder.held;
      holder.unheld = now;
    }
    changed = true;
  };
  const holdCopy = (record, id, conversation) => {
    const view = isObject(record.old) ? record.old[conversation] : undefined;
    if (isObject(view)) hold(view, heldIds.has(id));
  };
  // Whether a fork that copied the words of record `rid` word for word can still show them: one that no discard hides
  // them in, neither the person's in the project that fork is placed in nor the import of the fork's own old discard
  // (R-49 decision 8). Once the fork's file is gone too, the record's text is the only copy of its words (R-50 B1).
  let choices = null;
  const copyShows = (r, rid) => Object.entries(isObject(r.old) ? r.old : {}).some(([c, view]) => {
    if (c === r.conversation || !isObject(view) || wordsIn(r, c) !== r.digest) return false;
    const where = byId.has(c) ? project.id : placeOfConversation(c);
    choices ??= choicesIn(state);
    return !discardedOffer(state, choices, { id: where }, c, { id: rid, rid, digest: r.digest });
  });
  // Whether the person discarded record r, offered in conversation c of this project, on the words it was offered with:
  // by a choice made in this version, or by an old discard of that conversation, while it still holds, on the prompt the
  // outgoing view showed there and recorded as discarded until the project switched. Not by an old discard's import
  // alone, which also covers earlier blocks that view never showed: their words go only by the person's own choice of
  // them (R-49, the L5 and L6 decision). Taken back, the choice lets the words stay.
  const discardedHere = (r, rid, c) => {
    choices ??= choicesIn(state);
    const offer = { id: OFFER_ID.test(rid) ? rid : `${c}:legacy`, rid, digest: wordsIn(r, c) };
    return chosenOffer(choices, project, offer) || (r.old?.[c]?.as === 'discarded' && discardedOffer(state, choices, project, c, offer));
  };
  // The facts of the offer its own conversation gives at this reading (see above).
  const learn = (record, o) => {
    const set = (field, value) => {
      if (record[field] === value) return;
      if (value === undefined) delete record[field]; else record[field] = value;
      changed = true;
    };
    set('cardAfter', o.cardAfter || undefined);
    set('answersAfter', o.answersAfter);
    if (record.at || o.at) return;
    const after = laterOf(record.after, o.after) ?? null, before = earlierOf(record.before, o.before) ?? null;
    if (after && before && Date.parse(after) > Date.parse(before)) return;
    set('after', after);
    set('before', before);
  };
  for (const v of alive) {
    const saved = summary.entries[v.id]?.restartPrompt;
    // Where it belongs, saved with its offers in the same write: the summary, written after the register, can fail or
    // be cut short by a stop, and a prompt the register keeps would then be placed nowhere once the file is gone (R-50 A1).
    if (v.offers.length && latest.has(v.id)) {
      const place = placedEntry(project, v, byId.get(v.id));
      if (JSON.stringify(place) !== JSON.stringify(offers.conversations[v.id])) {
        offers.conversations[v.id] = place;
        changed = true;
      }
    }
    v.offers.forEach((o, i) => {
      const record = recordOf(o.id, () => ({ project: project.id, conversation: o.copiedFrom || v.id, mark: o.mark,
        digest: o.digest, ...offeredWhen(o), place: o.place, block: o.block, seen: now }));
      let conflicting = record.digest !== o.digest;
      if (conflicting && !record.conflict) [record.conflict, changed] = [true, true];
      // A copy with other words read before the conversation it was offered in gave the record its words: that
      // conversation gives it its own, and the copies that read the others keep them, with their digest, in their
      // decisions, where a later reading finds them as its own (see decide). Not when that conversation itself read
      // the record's words before, as in a file edited by hand: those stay, as for a copy.
      const own = record.old?.[v.id];
      if (conflicting && !o.copiedFrom && !(isObject(own) && own.digest === undefined)) {
        const words = { digest: record.digest, ...(record.text !== undefined && { text: record.text }),
          ...(record.tooLong && { tooLong: true }), ...(record.textGone && { textGone: record.textGone }),
          ...(record.textGoneBy && { textGoneBy: record.textGoneBy }), ...(record.wordsKey && { wordsKey: record.wordsKey }) };
        for (const [c, view] of Object.entries(record.old || {})) {
          if (c !== v.id && isObject(view) && view.digest === undefined) record.old[c] = { ...view, ...words };
        }
        // A reason with no digest of its own is about the record's words: those were the copy's, so it keeps their
        // digest, and a paste of the copy's words does not settle the conversation's other words (R-50 D2).
        if (Array.isArray(record.reasons) && typeof record.digest === 'string') {
          record.reasons = record.reasons.map((x) => (isObject(x) && x.digest === undefined ? { ...x, digest: record.digest } : x));
        }
        for (const field of ['text', 'tooLong', 'textGone', 'textGoneBy', 'wordsKey', 'at', 'after', 'before']) delete record[field];
        Object.assign(record, { mark: o.mark, digest: o.digest, ...offeredWhen(o), place: o.place });
        [conflicting, changed] = [false, true];
      }
      // A record is of the project of the conversation it was offered in. One a fork in another project made, read
      // before its original, took the fork's: the original's own reading gives it its own, and the fork keeps its
      // project by its own conversation (see shownRecord), so that each project discards and recovers its prompt (R-50 B2).
      if (!o.copiedFrom && latest.has(v.id) && record.project !== project.id) [record.project, changed] = [project.id, true];
      const view = switching ? outgoingView(v, o, decisions) : READ;
      if (view) decide(record, o.id, v.id, { ...view, ...(conflicting && { digest: o.digest }) });
      if (o.copiedFrom && latest.has(v.id)) holdCopy(record, o.id, v.id);
      // Gone past by a card, or an earlier block of its answer, whose next one sits at the same place; or settled by a
      // reason, so that it can be put back with its words once its file is gone (section 3.7 of the prompts plan). Not
      // one for other work, which would wait nowhere if put back.
      const settledBy = Boolean(evidence.get(`${o.id}\n${o.digest}`)?.reasons.length) || reasonsOf(o.id, o.digest).length > 0;
      const past = Boolean(o.cardAfter || v.offers[i + 1]?.place === o.place || settledBy) && !otherWork(v.id, o.mark);
      const held = saved === o.text && heldIds.has(o.id);
      // A fork's copy with words of its own keeps them in its view, read from its file, whichever of the fork and its
      // original was read first: the takeover above moves into it only the words the record had, which a view damaged
      // in the file cannot take (B62), and nothing else gave it the fork's own (B71). Not the original's own other words,
      // as in a file edited by hand: the record keeps those it read there first.
      if (conflicting) {
        if (o.copiedFrom && wordsIn(record, v.id) === o.digest) {
          const own = record.old[v.id];
          keepText(own, o.text, past || held, waitingWords.has(`${o.id}\n${o.digest}`), [own]);
        }
        return;
      }
      if (!o.copiedFrom && latest.has(v.id)) {
        learn(record, o);
        hold(record, heldIds.has(o.id));
      }
      markShown(record, o.id);
      // Words 0.14.39 and 0.14.40 let go once the original's conversation was gone, discarded there, while a fork that
      // copied them and that no discard hides still showed them: that fork's file gives them back (R-50 B1).
      if (o.copiedFrom && record.textGone && !record.textGoneBy && copyShows(record, o.id)) {
        delete record.textGone;
        changed = true;
      }
      keepText(record, o.text, past || held, shownKeys.has(o.id));
    });
  }
  // An offer its own conversation's file no longer has, as one edited by hand, is absent from it, since then: it does not
  // come back on its own once Claude Code deletes the file (see offerEntries), unless a later reading finds it again.
  // As the newest reading of the file found them: a build that read it before a newer one recorded what it found may
  // have made a record of an offer the file no longer has, which that reading's list marks absent.
  // An absent offer is held by no task, as no task shows it (see offerEntries): the hold its last reading gave it goes,
  // and its 180 days count from now (B70). Also on a record already absent, which an older version left held.
  for (const v of alive) {
    const read = latest.has(v.id) ? new Set(v.offers.map((o) => o.id)) : foundIn.get(v.id);
    if (latest.has(v.id)) foundIn.set(v.id, read);
    if (!read) continue;
    for (const id of byConversation.get(v.id) || []) {
      const r = records[id];
      if (!usableRecord(r) || r.conversation !== v.id || r.legacy) continue;
      if (!read.has(id)) hold(r, false);
      if (read.has(id) === (r.absent === undefined)) continue;
      if (read.has(id)) delete r.absent; else r.absent = now;
      changed = true;
    }
  }
  for (const s of byId.values()) {
    if (!s.gone) continue;
    // Of a conversation Claude Code has deleted, the summary keeps the prompt the board selected last, or the notice of
    // one too long: its record (see summaryRecord) keeps it before the summary lets go of it.
    if (s.promptId) {
      const { id, digest } = summaryRecord(s);
      const record = recordOf(id, () => ({ project: project.id, conversation: s.id, mark: s.promptMark, digest,
        ...(s.promptAt ? { at: s.promptAt } : { after: null, before: s.ts1 }), place: null, block: null, seen: now,
        legacy: true, ...(s.restartTooLong && { tooLong: true }) }));
      // The record of a fork's copy with other words than the record's: its decision keeps its own digest, by which
      // the next lookup finds the record again, and its words never become the record's text, as when read from its file.
      const conflicting = digest !== null && digest !== record.digest;
      const view = switching ? decisions.get(s.id) : READ;
      if (view) decide(record, id, s.id, { ...view, ...(conflicting && { digest }) });
      markShown(record, id);
      if (!conflicting) keepText(record, s.prompt, heldIds.has(id), shownKeys.has(id));
    }
    // A prompt the person discarded (see discardedHere) loses its text once its conversation is gone, as in the summary;
    // not when a newer build has read the conversation since, which may have found it back on disk. Only a prompt
    // offered there: the record of a fork's copy keeps the words of the conversation it was offered in, which may still
    // show them. Nor while a fork that copied them word for word can still show them (see copyShows), as an old discard
    // of the original hides them there only, and a Discard in its project not in another one.
    // Its records are of the project the summary places it in, as one a fork read first may say another (see above).
    if (!latest.has(s.id)) continue;
    foundIn.delete(s.id);
    // Gone for sure: its file is neither listed but not read nor in a listing that failed (see loadSessions), either of
    // which may still hold it.
    const knownGone = !alive.unconfirmed && !alive.unread.has(s.id);
    for (const id of byConversation.get(s.id) || []) {
      const r = records[id];
      if (!usableRecord(r)) continue;
      // The copy of a fork Claude Code has deleted: held as its task holds it now, as below. One with words of its own,
      // kept in its view, loses them as a record does once the person discarded it in the fork's project (B61): only
      // that fork shows the words of its view (see offerEntries), as each fork with the same words keeps its own.
      if (r.conversation !== s.id) {
        if (!knownGone) continue;
        holdCopy(r, id, s.id);
        const view = isObject(r.old) ? r.old[s.id] : undefined;
        if (isObject(view) && view.text !== undefined && discardedHere(r, id, s.id)) {
          letGo(view, now);
          changed = true;
        }
        continue;
      }
      if (r.project !== project.id) [r.project, changed] = [project.id, true];
      // Held as its task holds it now, as one read from its file (see above): once the file is gone the board still
      // holds or shows it by its plan's id, which can go missing or come back meanwhile (R-50 K1). One with nothing left
      // to show, as one held without having been saved, is held by no task. Only once the file is known to be gone: one
      // listed but not read, or in a listing that failed (see loadSessions), may still be there, holding what the
      // register does not show.
      if (knownGone) hold(r, heldIds.has(id));
      // Nor are a discarded prompt's words let go while its file only seems gone: they could not come back (B64).
      if (knownGone && r.text !== undefined && discardedHere(r, id, s.id) && !copyShows(r, id)) {
        letGo(r, now);
        changed = true;
      }
    }
  }
  // A project switches once, and its switch is kept with the outgoing view's ends it carries forward (legacy, see
  // legacyReasons), in the same write, from a reading of the whole project as it is now: every conversation listed (not
  // unconfirmed, see sessionFiles) and every file listed read (none unread, see loadSessions: one found empty may be
  // written again), each conversation read by this build and by no newer one (latest), and no other build switched it
  // meanwhile. A build that sees less applies those ends without keeping them: one of them may be a guess that the whole
  // reading would not make, and a prompt that file holds would be judged by the new rules alone (R-50 G1).
  const switches = switching && !Object.hasOwn(offers.migrated, project.id) && !alive.unconfirmed && !alive.unread.size
    && latest.size === byId.size;
  // The reasons found, each kept once by its kind and evidence, with the words it is about when they are a copy's.
  for (const { rid, digest, reasons } of evidence.values()) {
    const r = Object.hasOwn(records, rid) ? records[rid] : null;
    if (!usableRecord(r) || (r.reasons !== undefined && !Array.isArray(r.reasons))) continue;
    const kept = reasonsOf(rid, digest);
    for (const { kind, key, in: where, by } of reasons) {
      if ((kind === 'legacy' && !switches) || kept.some((x) => x.kind === kind && x.key === key)) continue;
      r.reasons = [...(r.reasons || []), { kind, key, in: where, ...(by && { by }), at: now, ...(digest !== r.digest && { digest }) }];
      changed = true;
    }
  }
  if (switches) [offers.migrated[project.id], changed] = [now, true];
  if (changed) offers.changes++;
}

// Writes the register when a build changed it, all or nothing through writeJson. One that fails leaves the last good
// file as it was, is said in the log and on the page (see offersProblem), and is tried again after the next build;
// meanwhile the summary keeps the prompts it would let go (see saveSummary). Two builds that end together can each ask
// to write the same changes: a write that fails once another has saved them leaves nothing unsaved, and says nothing
// on the page, which would otherwise keep its line, as no later build has anything left to write.
async function saveOffers() {
  if (!offers.writable || offers.saved === offers.changes) return;
  const changes = offers.changes;
  const { version, updated, migrated, ...rest } = offers.rest;
  try {
    await writeJson(OFFERS_FILE, { version: OFFERS_VERSION, updated: new Date().toISOString(),
      migrated: hasKey(offers.migrated) ? offers.migrated : null, ...rest, conversations: offers.conversations,
      offers: offers.records }, 0);
    offers.saved = Math.max(offers.saved, changes);
    offers.failed = false;
    // The summary saved meanwhile kept prompts it would have let go: now it can, without waiting ten minutes.
    if (summary.carried && offers.saved === offers.changes) [summary.changed, summary.urgent] = [true, true];
  } catch (e) {
    if (offers.saved < changes) offers.failed = true;
    console.error(ownLanguage().t('log.offersNotWritten', { problem: e.message }));
  }
}

// The words of the prompts Zordon settled by itself are kept so that the person can put one back with its words once
// Claude Code has deleted its conversation (section 3.7 of the prompts plan): for TEXT_DAYS after it was settled, the
// earliest time a reason that still settles it was found, or after a task stopped holding it while its plan's id was not
// known, if that came later (unheld, see recordOffers); then they go, the record stays, and the page no longer offers
// to put it back but while its file still holds them. Should those words pass SETTLED_TEXTS_MAX bytes in all, the
// oldest settled go first. Only those: a prompt that waits has no such reason, and a held one (held, on the record or
// on the view of a fork's copy) keeps those words whatever its reasons, as both are what the board shows or will show
// again. A copy whose words are its own keeps them
// in its conversation's view, and goes by the same rule, by the reasons about those words.
const TEXT_DAYS = 180, SETTLED_TEXTS_MAX = 32 * 1024 * 1024;
// Lets go of the words of `holder`, a record or a copy's view, at time `at`, for the reason `by` ('age', 'size', or
// none for a Discard), keeping the digest of those words with their line endings made one (wordsKey): the offer was
// made all the same, and a paste of the same words after it cannot be told from a paste of another offer of them
// (see settleOffers, R-51 C1).
function letGo(holder, at, by) {
  if (typeof holder.text === 'string') holder.wordsKey = digestOf(holder.text.replace(/\r\n?/g, '\n'));
  delete holder.text;
  Object.assign(holder, { textGone: at, ...(by && { textGoneBy: by }) });
}
// The words to let go as the state st and the time now say, each { holder, by }: the record or view that keeps them,
// and why, 'age' or 'size'.
function textsToLetGo(st, now) {
  const kept = [], out = [];
  for (const [rid, r] of Object.entries(offers.records)) {
    if (!usableRecord(r) || !Array.isArray(r.reasons)) continue;
    // The words a task holds, by their digest: the record's while its own conversation's task holds it, and those of
    // each copy a fork's task holds (R-51 B1); and, of those no task holds now, the latest time one stopped holding them.
    const held = new Set(), unheld = new Map();
    for (const [x, digest] of [[r, r.digest], ...Object.values(isObject(r.old) ? r.old : {})
      .filter(isObject).map((v) => [v, typeof v.digest === 'string' ? v.digest : r.digest])]) {
      if (x.held) held.add(digest);
      if (isTime(x.unheld)) unheld.set(digest, Math.max(unheld.get(digest) ?? -Infinity, Date.parse(x.unheld)));
    }
    const holders = [[r, r.digest]], projects = new Set([r.project]), backs = putBacksOf(st, rid);
    for (const x of Array.isArray(backs) ? backs : []) if (isObject(x) && typeof x.project === 'string') projects.add(x.project);
    for (const v of Object.values(isObject(r.old) ? r.old : {})) {
      if (isObject(v) && typeof v.digest === 'string' && v.digest !== r.digest) holders.push([v, v.digest]);
    }
    for (const [holder, digest] of holders) {
      if (typeof holder.text !== 'string' || typeof digest !== 'string' || held.has(digest)) continue;
      // A Put Back holds in its project only (see rejectedOf): the words stay while one of the projects that can show
      // them, the record's and each one they were put back in, has no reason left that settles them.
      const settledIn = [...projects].map((p) => activeReasons(null, rid, digest, p, st));
      if (settledIn.some((reasons) => !reasons.length)) continue;
      // Since when it is settled everywhere, or no longer held if that came later; a reason with no time it was found at
      // counts as found now.
      const since = Math.max(unheld.get(digest) ?? -Infinity,
        ...settledIn.map((reasons) => Math.min(...reasons.map((x) => (isTime(x.at) ? Date.parse(x.at) : now)))));
      if (now - since > TEXT_DAYS * DAY) out.push({ holder, by: 'age' });
      else kept.push({ holder, since, bytes: Buffer.byteLength(holder.text, 'utf8') });
    }
  }
  let total = kept.reduce((n, x) => n + x.bytes, 0);
  if (total > SETTLED_TEXTS_MAX) {
    for (const x of kept.sort((a, b) => a.since - b.since)) {
      if (total <= SETTLED_TEXTS_MAX) break;
      out.push({ holder: x.holder, by: 'size' });
      total -= x.bytes;
    }
  }
  return out;
}
// Lets those words go, in the line of the page's changes: a Put Back made meanwhile either comes first, and its prompt,
// no longer settled, keeps its words, or comes after, and finds them gone, and refuses (see putBack). The register is
// saved after (see buildAll). The records and views whose words went: two forks can each keep the same words in their
// own view, and the cap may let go of one of them only (R-52 D1).
function letTextsGo(_, { state: st }) {
  const now = Date.now(), at = new Date(now).toISOString(), gone = textsToLetGo(st, now);
  for (const { holder, by } of gone) letGo(holder, at, by);
  if (gone.length) offers.changes++;
  return new Set(gone.map((x) => x.holder));
}

// What a build saw is saved as soon as it is seen: the register, then the summary, when what places a conversation in
// its task changed (see saveSummary). The page's builds do it in buildAll; Resume and the edits that read a project
// again do it here. An edit does it from inside its change, which must not wait for another one (inChange): so before
// state.json is first written the summary is saved only once the change is over (see edit).
async function publish({ inChange = false } = {}) {
  if (BRIEF) return;
  await saveOffers();
  await saveSummary({ mayChangeState: !inChange });
}

// ---------- the person's choices about restart prompts ----------

// The person discards a restart prompt by the id of its offer (see offerIdOf), the one the page shows: a newer prompt of
// the same conversation still waits, and a Discard sent from a page drawn before it hides only the prompt that page
// showed. state.json keeps the choices made here under `offers`, by the id of the offer's record: a list of variants,
// { project, digest, discarded: <time> }, one for each project the prompt was discarded in and each set of words, the
// digest of the words discarded as the conversation the page showed them in read them. A variant hides the prompt in
// every conversation of its project that shows that offer with those words, a fork's identical copy included, never in
// another project nor with other words, as a fork edited by hand. A prompt the summary keeps of a conversation Claude
// Code has deleted is shown, and so discarded, by its legacy id (see fromSummary).
// Versions before 0.14.34 discarded by conversation, under `discarded`, which hid every prompt that conversation ever
// offered. Each such discard is imported once, against the offers known of its conversation then, and `legacyDiscards`
// keeps its import, { <conversation>: { at, offers: { <offer id>: <digest, null when not known> } } }, the offers it
// covered with the words that conversation read them with, and, beside them, `unresolved`, the offers of an import of
// 0.14.34 whose words in that conversation no file tells (see choicesIn). It hides those prompts in that conversation
// only, while its old discard is there: an older version discarded only the conversation it was told about. Until the
// import, the conversation's prompts stay hidden as before. `discarded` stays as it is, for an older version run on
// the same data, which ignores the two new keys and keeps them; this version writes there only the discards of reviews.
// What an older version changes there meanwhile is reconciled at the next build (see importDiscards).
// 0.14.34 and 0.14.35 kept one choice by id, { discarded, digest }, with the conversation it was `imported` from for an
// import, and the import's offers as a list of ids. choicesIn reads either shape as this one, for the page and for the
// brief alike, and the page's server writes it in this one at its first page build once the register can be used,
// whether or not that build has a discard to import or reconcile, or at a Discard made before (see buildAll,
// importDiscards and discard). Not while the register is a newer Zordon's or one this run could not use: what it would
// write would be derived from the empty register standing in for it (R-50 H1).
const legacyImports = (st) => (isObject(st.legacyDiscards) ? st.legacyDiscards : {});
// Whether `offers` and `legacyDiscards` have a shape this version reads: of another one, they are left as they are, and
// nothing is imported, reconciled nor discarded.
const choicesReadable = (st) => (st.offers === undefined || isObject(st.offers))
  && (st.legacyDiscards === undefined || isObject(st.legacyDiscards));
// Whether the state still keeps a choice or an import in the shape of 0.14.34, which this version can write in its own,
// or offers of an import kept unresolved whose words the register now tells (see choicesIn).
const choicesOld = (st) => choicesReadable(st) && (Object.values(st.offers ?? {}).some(isObject)
  || Object.entries(st.legacyDiscards ?? {}).some(([c, v]) => isObject(v) && (Array.isArray(v.offers)
    || (isObject(v.offers) && isObject(v.unresolved)
      && Object.keys(v.unresolved).some((id) => coveredWords(offers.records, c, id) !== undefined)))));
// The words conversation c read the offer of record id with when an import of 0.14.34 covered it there, as far as the
// files tell: those of the register's view of c (see wordsIn), the very source that import was made from (see
// legacyInventory). Never the words of the one choice 0.14.34 kept by id for every import that named it: those were
// one conversation's, the first imported or the one an import was handed over to once the other's old discard was taken
// back, and an original and its fork edited by hand read different ones (R-50 H2). Undefined when the register does not
// tell, as for a record it lost once set aside.
function coveredWords(records, c, id) {
  const r = Object.hasOwn(records, id) ? records[id] : null;
  return usableRecord(r) && readable(r.old?.[c]) ? wordsIn(r, c) : undefined;
}
// The choices of the state st in this version's shape, { offers, legacyDiscards }, new objects; what is already in it,
// and a value of another shape, as it is. A choice of 0.14.34 made here becomes a variant of the project of its record,
// as only its project's page could discard it, or of every project (null), as 0.14.34 read it, where the register does
// not know the record. An imported one leaves `offers`: each import that named its offer covers it with the words its
// own conversation read (see coveredWords), and one no import names any more is dropped, as no import says where it
// hid anything (R-50, decision on an imported choice with no import). An offer whose words in that conversation the
// files do not tell stays in the import, under `unresolved` with the choice 0.14.34 kept (null for none), until a
// reading of that conversation tells them; meanwhile it hides that offer there whatever its words, as the old discard
// it comes from hid every prompt of the conversation (see discardedOffer).
function choicesIn(st, records = offers.records) {
  const old = isObject(st.offers) ? st.offers : {}, out = { offers: {}, legacyDiscards: {} };
  // The choice 0.14.34 kept for an offer an import named, when it was an imported one.
  const keptFor = (id) => (Object.hasOwn(old, id) && isObject(old[id]) && old[id].imported !== undefined
    ? old[id] : null);
  for (const [id, choice] of Object.entries(old)) {
    if (!isObject(choice)) out.offers[id] = choice;
    else if (choice.imported === undefined) {
      const record = Object.hasOwn(records, id) && usableRecord(records[id]) ? records[id] : null;
      out.offers[id] = [{ project: record ? record.project : null, digest: typeof choice.digest === 'string' ? choice.digest : null,
        discarded: choice.discarded }];
    }
  }
  for (const [c, imported] of Object.entries(legacyImports(st))) {
    // The offers still to cover, each with the choice 0.14.34 kept: a list of 0.14.34, or those kept unresolved.
    const listed = !isObject(imported) ? null
      : Array.isArray(imported.offers) ? imported.offers.map((id) => [id, keptFor(id)])
        : isObject(imported.offers) && isObject(imported.unresolved) ? Object.entries(imported.unresolved) : null;
    if (!listed) {
      out.legacyDiscards[c] = imported;
      continue;
    }
    const { unresolved: _, ...rest } = imported, unresolved = {};
    const covered = Array.isArray(imported.offers) ? {} : { ...imported.offers };
    for (const [id, kept] of listed) {
      const words = coveredWords(records, c, id);
      if (words === undefined) unresolved[id] = kept; else covered[id] = words;
    }
    out.legacyDiscards[c] = { ...rest, offers: covered, ...(hasKey(unresolved) && { unresolved }) };
  }
  return out;
}
// The digest of the words of the prompt the board shows for conversation s, null for one known only as too long.
const wordsOf = (s) => (s.gone ? (s.prompt == null ? null : digestOf(s.prompt)) : s.offers.find((o) => o.id === s.promptId)?.digest ?? null);
// Whether an object has any key of its own, without listing them.
const hasKey = (o) => { for (const k in o) if (Object.hasOwn(o, k)) return true; return false; };
// Whether the person discarded a prompt the board shows in conversation `conversation` of the project, as the state st
// says, with its choices as choicesIn reads them, once for a whole build: by a variant of its offer made in that project,
// or in every project, with the same words, or with any (null); by the import of the conversation's own old discard
// while that discard is still there, covering its offer with the same words, with words not known, or unresolved; and
// every prompt of a conversation whose old discard is not imported yet, as before. The brief, which imports nothing,
// reads the same: what the next build of the page's server will have imported. The offer is { id, rid, digest }: the id
// the page shows, the id of its record (see shownRecord) and the digest of its words as that conversation reads them.
// A prompt only the summary keeps is shown by its legacy id and discarded by its record's, so one discarded on a page
// drawn while its file was there stays discarded once Claude Code deletes it: both ids are asked.
function discardedOffer(st, choices, project, conversation, offer) {
  if (chosenOffer(choices, project, offer)) return true;
  const { id, rid, digest: words } = offer, ids = rid && rid !== id ? [id, rid] : [id];
  const fits = (digest) => digest === null || digest === words;
  if (!st.discarded[conversation]) return false;
  if (!Object.hasOwn(choices.legacyDiscards, conversation)) return true;
  const { offers: covered, unresolved } = choices.legacyDiscards[conversation] ?? {};
  return isObject(covered) && ids.some((id) => (Object.hasOwn(covered, id) && fits(covered[id]))
    || (isObject(unresolved) && Object.hasOwn(unresolved, id)));
}
// Whether the person discarded that offer by a choice made in this version, a variant of its record or of the id the page
// showed it by, made in that project or in every one, on its words or on any (see discardedOffer).
function chosenOffer(choices, project, { id, rid, digest: words }) {
  return (rid && rid !== id ? [id, rid] : [id]).some((x) => Object.hasOwn(choices.offers, x) && Array.isArray(choices.offers[x])
    && choices.offers[x].some((v) => isObject(v) && isTime(v.discarded) && (v.project === null || v.project === project.id)
      && (v.digest === null || v.digest === words)));
}
// The id of the register's record a prompt a build shows in conversation `conversation` of the project is about: its
// offer id, or for a prompt only the summary keeps, shown by its legacy id, the record that keeps it (see summaryRecord).
function recordIdOf(project, conversation, id) {
  const entry = summary.entries[conversation];
  return id === `${conversation}:legacy` && entry?.project === project.id ? summaryRecord(fromSummary(conversation, entry)).id : id;
}
// The id of the register's record of the prompt a page shows in conversation `conversation` of the project, by the offer
// id and the digest of the words it shows (see wordsOf), as Resume and Discard send them; null when the register knows
// none there. An offer id is its record, read in that conversation, when that conversation is the project's: the
// record's own, of the record's project, or one that copied it, of the project the summary or the register places it in
// (see placeOfConversation), as a fork in another project; whether its words are still the page's is for the caller to
// ask. A legacy id leads to whatever prompt the summary holds now, which may be newer than the one a page drawn earlier
// shows: it is the record of that prompt if its words are the page's (see summaryRecord), else the one record read
// there with those words, as when the file came back with a newer prompt. None or more than one is null: the prompt a
// page showed is never guessed.
function shownRecord(project, conversation, id, digest) {
  const { records, byConversation } = offers;
  const entry = summary.entries[conversation];
  // The project of the conversation, as a record read there gives it.
  const where = placeOfConversation(conversation);
  const placed = (r) => (r.conversation === conversation ? r.project : where);
  if (id !== `${conversation}:legacy`) {
    const r = records[id];
    return usableRecord(r) && placed(r) === project.id
      && (r.conversation === conversation || (isObject(r.old) && Object.hasOwn(r.old, conversation))) ? id : null;
  }
  if (entry?.project === project.id && typeof entry.restartPrompt === 'string') {
    const kept = summaryRecord(fromSummary(conversation, entry));
    if (kept.digest === digest) return kept.id;
  }
  const found = [...byConversation.get(conversation) || []].filter((rid) => {
    const r = records[rid];
    if (!usableRecord(r) || placed(r) !== project.id) return false;
    return r.legacy ? r.conversation === conversation && r.digest === digest
      : readable(r.old?.[conversation]) && wordsIn(r, conversation) === digest;
  });
  return found.length === 1 ? found[0] : null;
}

// The old discards a build can import (see importDiscards): of each conversation of the build with one not imported
// yet, the offers known of it, each with the digest of its words as it read them: every record of the register it was
// read in, which this build has just recorded from its file (see recordOffers), and the prompt the summary keeps once
// it is gone. Only with a confirmed inventory: from the newest build of that conversation (latest, see latestReadOf),
// with its file read or listed no more (unread, see loadSessions), from a listing of the conversations that was not
// refused (unconfirmed, see sessionFiles), and with a register this run reads and records, which holds the offers whose
// files are gone. A build of one project imports only that project's. alive: the conversations read from their files,
// as loadSessions gives them; epoch: the build's number. Each import carries that number and the register's changes
// once the build recorded what it read, for importDiscards to check that both still hold.
function legacyInventory(byId, latest, alive, epoch) {
  const imported = legacyImports(state), out = [];
  if (!offers.writable || alive.unconfirmed) return out;
  const { records, byConversation } = offers;
  for (const s of byId.values()) {
    if (!state.discarded[s.id] || Object.hasOwn(imported, s.id) || !latest.has(s.id) || alive.unread.has(s.id)) continue;
    // The summary's prompt by the legacy id the brief knows it by (see discardedOffer); its record is among the others.
    const covered = new Map(s.gone && s.promptId ? [[s.promptId, wordsOf(s)]] : []);
    // Every record a build read there has a decision of that conversation's (see recordOffers): its own offers, and the
    // copies of a fork, which are records of the conversation they were first offered in. Taken from the register's
    // index of that conversation, not by going over every record for each one: with thousands of records and as many old
    // discards, that scan grows with their product.
    for (const id of byConversation.get(s.id) || []) {
      const r = records[id];
      if (!covered.has(id) && usableRecord(r) && isObject(r.old) && Object.hasOwn(r.old, s.id)) covered.set(id, wordsIn(r, s.id));
    }
    out.push({ conversation: s.id, offers: [...covered].sort(([a], [b]) => a.localeCompare(b)), epoch, changes: offers.changes });
  }
  return out;
}

// Imports the old discards a build found (see legacyInventory), each with the record of its import in the same change,
// the offers it covers with their words, and reconciles what an older version did since: a discard it added is
// imported the same way, at the next build; one it took back takes back its import alone, as each import covers its own
// conversation only. The choices the person made in this version stay, and one on an offer that import covered, or
// offered in that conversation, is said in the log, by its offer, as the two disagree. Returns those conflicts. The
// choices are written in this version's shape (see choicesIn), but not while the register is one this run stands in for
// (a newer Zordon's, or one it could not use): the conversion would take what it derives from that empty stand-in, as a
// choice of every project, and so everything waits, the choices left as they are (R-50 H1). A value of `offers` or
// `legacyDiscards` of another shape is left as it is, and nothing is imported nor reconciled.
// An import is made final only on what is sure: not when a newer build has read its conversation since the one that
// made the inventory (see latestReadOf), which may have found offers this one did not, as a prompt written meanwhile
// that the old discard hid when it was read; nor before the register on disk holds every record the inventory names
// (see saveOffers), which a restart would otherwise lose. Meanwhile the old discard hides every prompt of its
// conversation, as before its import, and a later build, as the newer one, imports it with what it read.
function importDiscards(imports, { state }) {
  if (!choicesReadable(state) || (!offers.readable && choicesOld(state))) return [];
  const { offers: choices, legacyDiscards: imported } = choicesIn(state), now = new Date().toISOString(), conflicts = [];
  for (const { conversation, offers: covered, epoch, changes } of imports) {
    if (!state.discarded[conversation] || Object.hasOwn(imported, conversation)) continue;
    if ((readIn.get(conversation) ?? 0) > epoch || offers.saved < changes) continue;
    imported[conversation] = { at: now, offers: Object.fromEntries(covered) };
  }
  for (const [conversation, taken] of Object.entries(imported)) {
    if (state.discarded[conversation]) continue;
    const covered = { ...(isObject(taken?.unresolved) && taken.unresolved),
      ...(isObject(taken?.offers) && taken.offers) };
    for (const [id, choice] of Object.entries(choices)) {
      if (Array.isArray(choice) && (Object.hasOwn(covered, id) || id.startsWith(conversation + ':'))) conflicts.push({ conversation, offer: id });
    }
    delete imported[conversation];
  }
  if (state.offers !== undefined || Object.keys(choices).length) state.offers = choices;
  if (state.legacyDiscards !== undefined || Object.keys(imported).length) state.legacyDiscards = imported;
  return conflicts;
}
// Whether an older version took back a discard imported here, which the next build reconciles.
const takenBack = (st) => Object.keys(legacyImports(st)).some((c) => !st.discarded[c]);

// ---------- what settles an offer ----------

// An offer is settled only by evidence about it (decision 2 of consult R-46): pasted whole into a later message of the
// person (paste, see settleOffers); its batch started later, by a conversation whose first message carries its exact step
// mark, typed by hand too (batch); after it the person wrote and a later answer of its own conversation holds a handoff
// card (card, B12); a later answer of its own conversation offers a prompt for the same work, or one with no mark that
// links (replaced); in its own conversation with no card, more than six answers with text came after it (quiet, R-47
// decision 1; the outgoing view let go at six); and, once, the outgoing view of the version before, where that view had
// ended it (legacy, see legacyReasons). The person's Discard is no reason: it stays the person's choice, kept apart
// (see discardedOffer). Each reason has a key, the evidence it rests on (the message, the start, the card, the later
// offer, the conversation), and the conversation it is in, and the register keeps it once found (see recordOffers): it
// holds from then on, whatever later readings say, while its file is there, edited by hand, held while its plan's id is
// not known, or gone (section 3.3 of the prompts plan, R-50 decision 7); undoing one is the person's, with Put Back
// (see putBack). A shared mark, an opening alone or a link between conversations settles nothing; an edited paste, or
// an order of times that cannot be proved, leaves the prompt waiting.
// The reasons the register keeps of an offer, by its record and the words they are about: those of the record, or a
// copy's own (digest).
const reasonsOf = (rid, digest) => {
  const r = Object.hasOwn(offers.records, rid) ? offers.records[rid] : null;
  if (!usableRecord(r) || !Array.isArray(r.reasons)) return [];
  return r.reasons.filter((x) => isObject(x) && typeof x.kind === 'string'
    && (typeof x.digest === 'string' ? x.digest : r.digest) === digest);
};
// evidence: by key (see offerEntries), the reasons a build found, { rid, digest, reasons: [{ kind, key, in, by? }] }.
const addReason = (evidence, rid, digest, reason) => {
  const key = `${rid}\n${digest}`;
  if (!evidence.has(key)) evidence.set(key, { rid, digest, reasons: [] });
  const { reasons } = evidence.get(key);
  if (!reasons.some((x) => x.kind === reason.kind && x.key === reason.key)) reasons.push(reason);
};
// A reason as the person's Put Back names it: its kind and its evidence, one line each.
const reasonKey = (x) => `${x.kind}\n${x.key}`;
// What the person put back, as the state st keeps it under `putBack`: by the id of the offer's record, a list of
// { project, digest, at, keys }, one for each Put Back, made in that project on the words of that digest, with the
// reasons it took back (see reasonKey). The register keeps those reasons, as evidence seen; they no longer settle the
// offer in that project, nor does that same evidence found again, also once its transcript is gone. Other evidence does:
// another paste, a card or a start of the batch after those taken back (see settleOffers). A Put Back holds in the
// project it was made in only, as a Discard does (R-51, the decision on its scope): the reasons it takes back are those that
// project's build found, and a fork's copy in another project stays closed there. One 0.15.0 saved has no project and
// holds in every project, as it did then. Undo removes one Put Back by its time. A value of another shape, for the whole
// key or for one offer, is left as it is, and puts nothing back: the person cannot put back or undo there (see putBack).
const putBackReadable = (st) => st.putBack === undefined || isObject(st.putBack);
const putBacksOf = (st, rid) => (isObject(st.putBack) && Object.hasOwn(st.putBack, rid) ? st.putBack[rid] : undefined);
// Whether a Put Back x holds in project `project`.
const putBackIn = (x, project) => x.project === undefined || x.project === project;
const NOTHING = new Set();
function rejectedOf(st, rid, digest, project) {
  const list = putBacksOf(st, rid);
  if (!Array.isArray(list)) return NOTHING;
  const out = new Set();
  for (const x of list) {
    if (isObject(x) && x.digest === digest && putBackIn(x, project) && Array.isArray(x.keys)) {
      for (const k of x.keys) if (typeof k === 'string') out.add(k);
    }
  }
  return out;
}
// The reasons that settle an offer in project `project`, by its record rid and the digest of its words: those the
// register keeps (see reasonsOf) and those a build just found (evidence, may be null), each once, but those the person
// took back there (see rejectedOf), as the state st says.
function activeReasons(evidence, rid, digest, project, st = state) {
  const rejected = rejectedOf(st, rid, digest, project), out = new Map();
  for (const x of [...reasonsOf(rid, digest), ...(evidence?.get(`${rid}\n${digest}`)?.reasons || [])]) {
    const k = reasonKey(x);
    if (!rejected.has(k) && !out.has(k)) out.set(k, x);
  }
  return [...out.values()];
}
// Whether an offer (see offerEntries) has a reason that settles it in project `project`.
const settled = (evidence, e, project) => activeReasons(evidence, e.rid, e.digest, project).length > 0;
// Of evidence of one kind in its order, the place of the first from place `from` on that comes after every one the
// person took back (rejected), by the place of each in the list (places, by key); `from` when none was. So a card or a
// start of the batch that comes after a Put Back settles the offer again, never one the Put Back took back nor one
// before it. Looked up by the keys taken back, which are few, not by going through the list.
function firstAfter(list, from, kind, rejected, places) {
  for (const x of rejected) {
    const i = x.startsWith(`${kind}\n`) ? places.get(x.slice(kind.length + 1)) : undefined;
    if (i !== undefined && i >= from) from = i + 1;
  }
  return from;
}

// The prompt the outgoing view selected for conversation s, as the person's choices know it (see discardedOffer).
const selectedOffer = (s) => ({ id: s.promptId, rid: s.gone && offers.readable ? summaryRecord(s).id : s.promptId,
  digest: wordsOf(s) });
// The outgoing view of offer o of conversation v read from its file: the decision about the prompt it selected
// (decisions, by conversation), or why it is not that one: replaced by a later offer of its conversation, an earlier
// block of its answer or of an answer whose next offers were for other work (later), or, for the one it would have
// selected, the conversation's last offer, the latest answer offered only a request for Codex, or six quiet answers came
// after (see parseSession's notShownBy). An earlier block that view never selected is not taken out by those (R-50 G2).
const outgoingView = (v, o, decisions) => (o.id === v.promptId ? decisions.get(v.id)
  : { as: 'unselected', by: o.replacedBy ? 'replaced' : v.promptId || o.id !== v.offers.at(-1)?.id ? 'later' : v.notShownBy });

// The offers of conversation s of the project, as a build judges them, each { s, conversation, id, rid, source, text,
// digest, mark, at, after, before, seen, place, facts, key, upper, display }: the id the page shows and the record's (rid),
// the conversation it was offered in (source: another one for a fork's copy), its words (text, undefined for one known
// only as too long to keep) with their digest as this conversation reads them, its mark, its time or bounds and when a
// build first recorded it (seen, another upper bound), its place in its own conversation, and what that conversation did
// after it (facts, see parseSession) while its file is there. key: its record and words, the offer whatever conversation
// shows it; upper: the latest it can have been offered, in milliseconds, Infinity when not known; display: the time the
// page shows, its own or that upper bound, else the conversation's last activity.
// From its file: every offer parseSession read. Once Claude Code has deleted it: every record the register read there,
// with words to show, but one its file had no longer (absent, see recordOffers), and the prompt the summary keeps when no
// such record is its own (see summaryRecord), as before the register, by its legacy id; not when that record is one its
// file no longer had: the summary, saved at most every ten minutes, can still hold its words (R-50 C2). A record has no
// id for the page when it was made from a summary alone: it shows by that legacy id too. A record of the conversation's
// own, with its words, keeps as facts what the register saved of what that conversation did after it (see savedFacts).
function offerEntries(project, s) {
  const { records, byConversation } = offers;
  const recordOf = (rid) => (Object.hasOwn(records, rid) && usableRecord(records[rid]) ? records[rid] : null);
  const entry = (e) => {
    const upper = upperOf(e);
    return Object.assign(e, { s, conversation: s.id, key: `${e.rid}\n${e.digest}`,
      upper: upper ? Date.parse(upper) : Infinity, display: upper || s.ts1 });
  };
  if (!s.gone) {
    return s.offers.map((o) => entry({ id: o.id, rid: o.id, source: o.copiedFrom || s.id, text: o.text, digest: o.digest,
      mark: o.mark, at: o.at, after: o.after, before: o.before, seen: recordOf(o.id)?.seen,
      place: o.copiedFrom ? null : o.place, facts: o.copiedFrom ? null : o }));
  }
  const out = [], listed = new Set();
  if (offers.readable) {
    for (const rid of byConversation.get(s.id) || []) {
      const r = recordOf(rid);
      if (!r) continue;
      // Its own offers are of the project the summary places it in, whatever project a record says: one a fork in
      // another project made before its original was read said the fork's until 0.14.41, which the build mends (see
      // recordOffers), and the first page after it shows the same as the next (R-50 B2).
      const copy = r.conversation !== s.id, view = isObject(r.old) ? r.old[s.id] : undefined;
      if (copy ? !isObject(view) : r.absent !== undefined) continue;
      const digest = wordsIn(r, s.id), same = digest === r.digest;
      const text = same ? r.text : view.text, tooLong = (same ? r.tooLong : view.tooLong) === true;
      if (typeof text !== 'string' && !tooLong) continue;
      listed.add(rid);
      out.push(entry({ id: OFFER_ID.test(rid) ? rid : `${s.id}:legacy`, rid, source: r.conversation,
        text: typeof text === 'string' ? text : undefined, digest, mark: r.mark ?? null, at: r.at, after: r.after,
        before: r.before, seen: r.seen, place: null, facts: !copy && same ? savedFacts(r, s.id) : null }));
    }
  }
  if (s.promptId) {
    const { id: rid, digest } = offers.readable ? summaryRecord(s) : { id: s.promptId, digest: wordsOf(s) };
    if (!listed.has(rid) && !(recordOf(rid)?.conversation === s.id && recordOf(rid).absent !== undefined)) {
      out.push(entry({ id: s.promptId, rid, source: s.id, text: s.prompt ?? undefined, digest, mark: s.promptMark,
        at: s.promptAt, after: null, before: s.promptAt ? null : s.ts1, seen: recordOf(rid)?.seen, place: null, facts: null }));
    }
  }
  return out;
}
// The latest an offer can have been made: its own time, else the earlier of its upper bound and when a build first
// recorded it (seen); null when not known.
const upperOf = (e) => {
  const bounds = [e.before, e.seen].filter(isTime);
  return isTime(e.at) ? e.at : bounds.length ? bounds.reduce(earlierOf) : null;
};
// The offers conversation s, which Claude Code has deleted, made with words that were let go since (see letGo), each
// { key, source, conversation, digest, wordsKey, upper }: none of them can wait or be shown any more, but each was made,
// and a later paste of the same words cannot be told from a paste of another offer of them (see settleOffers, R-51
// C1). As offerEntries reads them: its own offers but those its file no longer had (absent), and the copies it made
// as a fork, with the words it read them with.
function wordsLetGo(s) {
  if (!s.gone || !offers.readable) return [];
  const out = [];
  for (const rid of offers.byConversation.get(s.id) || []) {
    const r = Object.hasOwn(offers.records, rid) ? offers.records[rid] : null;
    if (!usableRecord(r)) continue;
    const copy = r.conversation !== s.id, view = isObject(r.old) ? r.old[s.id] : undefined;
    if (copy ? !isObject(view) : r.absent !== undefined) continue;
    const digest = wordsIn(r, s.id), holder = wordsHolder(r, s.id);
    if (holder.text !== undefined || holder.tooLong || !holder.textGone || typeof digest !== 'string') continue;
    const upper = upperOf(r);
    out.push({ key: `${rid}\n${digest}`, source: r.conversation, conversation: s.id, digest,
      wordsKey: typeof holder.wordsKey === 'string' ? holder.wordsKey : null, upper: upper ? Date.parse(upper) : Infinity });
  }
  return out;
}
// What its own conversation did after the offer of record r, read there before Claude Code deleted it, as the register
// saved it from the latest reading of the file, for settleOffers to judge it as while the file was there (R-50 C1): the
// answer whose card went past it (cardAfter), and the later offer that replaced it. A version before 0.14.39 kept no
// reasons, only why the outgoing view no longer selected the offer: replaced, whose replacing offer is found again among
// the conversation's records by parseSession's rule, the first block, in the first later answer, for the same work or
// with no mark that links, or the conversation itself when the register lacks it. Not the answers after it: the
// register does not say whether that conversation held a handoff card, without which they settle nothing (quiet); one
// a reading of the file found is kept as a reason already (see recordOffers), and one never read since waits.
function savedFacts(r, conversation) {
  const view = r.old?.[conversation];
  let replacedBy = null;
  if (readable(view) && view.as === 'unselected' && view.by === 'replaced') {
    const link = linkOf(r.mark), { records, byConversation } = offers;
    let first = null, firstId = conversation;
    for (const id of Number.isInteger(r.place) ? byConversation.get(conversation) || [] : []) {
      const x = records[id];
      if (!usableRecord(x) || x.conversation !== conversation || x.legacy || !Number.isInteger(x.place) || x.place <= r.place
        || (link && linkOf(x.mark) && linkOf(x.mark) !== link)) continue;
      if (!first || x.place < first.place || (x.place === first.place && x.block < first.block)) [first, firstId] = [x, id];
    }
    replacedBy = firstId;
  }
  return { replacedBy, cardAfter: typeof r.cardAfter === 'string' ? r.cardAfter : null };
}

// The outgoing view's decisions that ended an offer, carried forward as reasons on the day a project switches to these
// rules (R-47 decision 5), each with its cause: a use, whatever evidence found it, a card that went past it, and, for a
// prompt the old board no longer selected, a later request for Codex alone or six quiet answers. A discard stays the
// person's (see discardedOffer); a hold, other work, a prompt waiting, and one replaced or left earlier in its answer
// (later) carry nothing: the new rules judge them. Taken from this build's own reading of each conversation read from
// its file, which replaces whatever the register recorded there, as the file says what is true now; and, for a
// conversation Claude Code has deleted, from the decision the register recorded there and this build's of the prompt the
// summary keeps. A request for Codex or six quiet answers took out only the offer the outgoing view would have selected,
// the latest of its conversation: versions up to 0.14.45 recorded them on its earlier blocks too, which that view never
// selected and the new rules judge (R-50 G2).
const carried = (v) => readable(v) && (ENDED.has(v.as) || (v.as === 'unselected' && (v.by === 'review' || v.by === 'quiet')));
function legacyReasons(byId, decisions) {
  const { records, byConversation } = offers, views = new Map(); // record id -> conversation -> { view, digest }
  const note = (rid, conversation, view, digest) => {
    if (!views.has(rid)) views.set(rid, new Map());
    views.get(rid).set(conversation, { view, digest });
  };
  for (const s of byId.values()) {
    if (!s.gone) {
      for (const o of s.offers) note(o.id, s.id, outgoingView(s, o, decisions), o.digest);
      continue;
    }
    const read = [...byConversation.get(s.id) || []].filter((rid) => {
      const r = records[rid];
      return usableRecord(r) && isObject(r.old) && Object.hasOwn(r.old, s.id);
    });
    // The latest offer read there, by its place and block, not one its own file no longer had (absent).
    let latest = null;
    for (const r of read.map((rid) => records[rid])) {
      if (!Number.isInteger(r.place) || !Number.isInteger(r.block) || (r.conversation === s.id && r.absent !== undefined)) continue;
      if (!latest || r.place > latest.place || (r.place === latest.place && r.block > latest.block)) latest = r;
    }
    for (const rid of read) {
      const r = records[rid], view = r.old[s.id];
      if (!(readable(view) && view.as === 'unselected' && r !== latest)) note(rid, s.id, view, wordsIn(r, s.id));
    }
    if (s.promptId && decisions.has(s.id)) {
      const { rid, digest } = selectedOffer(s);
      note(rid, s.id, decisions.get(s.id), digest);
    }
  }
  const evidence = new Map();
  for (const [rid, byView] of views) {
    for (const [conversation, { view, digest }] of byView) {
      if (carried(view)) {
        addReason(evidence, rid, digest, { kind: 'legacy', key: conversation, in: conversation, by: view.by ? `${view.as}:${view.by}` : view.as });
      }
    }
  }
  return evidence;
}

// The words of message m of the person (see settleOffers), read again from its file line by line as parseSession reads
// them (see holdsPrompt), or null: found by its uuid, or with none by its place among the lines of the conversation,
// and taken only when the fingerprint of every line is the one m.lines holds, from the reading the build stands on: so
// they are the words of that same message, never those of one written since under the same uuid (R-50 F1). Only to
// confirm a paste the fingerprints cannot (see wholeIn): kept for the run with the fingerprints they were checked
// against, up to some eight million characters, then read again.
const messageWords = new Map();
let messageChars = 0;
async function messageLinesIn(m) {
  const key = `${m.file}\n${m.id}`, kept = messageWords.get(key);
  if (kept?.prints === m.lines) return kept.words;
  const byUuid = isUuid(m.id);
  let words = null, place = -1;
  if (m.file) {
    try {
      for await (const line of linesOf(m.file)) {
        if (byUuid ? !line.includes(m.id) : line.startsWith('{"type":"api-request') || line.startsWith('{"type":"attachment"')) continue;
        let d;
        try { d = JSON.parse(line); } catch { continue; }
        if (byUuid ? d.uuid !== m.id : (d.type !== 'user' && d.type !== 'assistant') || d.isSidechain || ++place < m.place) continue;
        if (d.type === 'user') words = cleanUser(textOf(d.message)).replace(/\r\n?/g, '\n').split('\n');
        break;
      }
    } catch (e) {
      if (!gone(e)) throw e;
    }
  }
  if (words && (words.length !== m.lines.length || words.some((w, i) => (w ? fingerprint(w) : '') !== m.lines[i]))) words = null;
  const chars = words ? words.reduce((n, w) => n + w.length, 0) : 0;
  if (messageChars + chars > 8e6) [messageChars] = [0, messageWords.clear()];
  messageChars += chars;
  messageWords.set(key, { prints: m.lines, words });
  return words;
}

// The words of a prompt as the paste search takes them (see wholeIn), the line endings already made one: its lines,
// then as asked the fingerprint of each (see parseSession), the anchors of each (see anchorsOf), and its key when it
// stands whole on lines of a message (wholeKey). Kept for the run by the words, which come back at every build, up to
// some eight million characters.
const shapes = new Map();
let shapeChars = 0;
function shapeOf(text) {
  let x = shapes.get(text);
  if (x) return x;
  if (shapeChars + text.length > 8e6) [shapeChars] = [0, shapes.clear()];
  shapeChars += text.length;
  shapes.set(text, x = { text, lines: text.split('\n') });
  return x;
}
const linePrint = (l) => (l ? fingerprint(l) : '');
const printsOf = (x) => (x.prints ??= x.lines.map(linePrint));
const anchorsIn = (x) => (x.anchors ??= x.lines.map(anchorsOf));
// Lines of a message that hold a prompt whole, each line whole: by the number of the prompt's lines and those inside
// it, then the fingerprints of its first line and of its last.
const insideOf = (lines) => `${lines.length}\n${fingerprint(lines.slice(1, -1).join('\n'))}`;
const wholeKey = (x) => (x.whole ??= `${insideOf(x.lines)}\n${linePrint(x.lines[0])}\n${linePrint(x.lines.at(-1))}`);

// Where each prompt of `wanted` (see shapeOf) stands whole in the messages of `pool`, their places in `messages` (see
// settleOffers): its lines one after the other, with words of the person's own allowed before it on its first line and
// after it on its last (R-47 decision 7), around it for a prompt of one line. Each place found is { shape, mi, s, c0,
// e, c1 }: the message, the line and character the prompt starts at, the line it ends on and the character after it.
// Each message keeps a fingerprint of every line (see parseSession). Prompts with the same lines inside, as those
// written from one template, are looked for together: the rarest of those lines finds where such a prompt can start,
// and each place is checked once for all of them, so that a thousand prompts alike and a thousand messages cost a
// thousand checks, not a million. One with no line inside to look for, of one line or two, is found by its first or
// last line whole, or by the rarest anchor of a long line of it (see anchorsOf). A first and last line, or the one, that
// are not whole there are confirmed on the message's words read again from its file (see messageLinesIn), unless a
// prompt known to the build stands whole on those very lines (known: their wholeKey): any other found there would stand
// inside that one, and wait (see settleOffers).
async function wholeIn(wanted, messages, pool, known) {
  const alike = new Map();
  for (const x of wanted) {
    const prints = printsOf(x), key = `${prints.length}\n${prints.slice(1, -1).join()}`;
    if (!alike.has(key)) alike.set(key, []);
    alike.get(key).push(x);
  }
  const groups = [...alike.values()].map((group) => {
    const { prints } = group[0], n = prints.length;
    return { group, n, inside: prints.map((p, i) => i).filter((i) => i > 0 && i < n - 1 && prints[i]) };
  });
  // Where the fingerprints and anchors of those prompts are found among the lines of those messages: [message, line].
  const lookedFor = new Set(), anchors = new Set();
  for (const { group, inside } of groups) {
    for (const x of group) {
      for (const p of x.prints) if (p) lookedFor.add(p);
      if (!inside.length) for (const list of anchorsIn(x)) for (const a of list) anchors.add(a);
    }
  }
  const lineIndex = new Map(), anchorIndex = new Map();
  const note = (map, key, place) => { if (!map.has(key)) map.set(key, []); map.get(key).push(place); };
  for (const mi of pool) {
    const m = messages[mi];
    m.lines.forEach((p, j) => { if (lookedFor.has(p)) note(lineIndex, p, [mi, j]); });
    if (anchors.size) for (const [j, ...list] of m.anchors || []) for (const a of list) if (anchors.has(a)) note(anchorIndex, a, [mi, j]);
  }
  const hits = (p) => (p && lineIndex.get(p)) || [];
  const found = [];
  for (const { group, n, inside } of groups) {
    const { prints, lines } = group[0];
    const starts = new Map(); // message -> the lines the prompt can start at
    const at = (mi, start) => { if (!starts.has(mi)) starts.set(mi, new Set()); starts.get(mi).add(start); };
    if (inside.length) {
      const a = inside.reduce((x, y) => (hits(prints[y]).length < hits(prints[x]).length ? y : x));
      for (const [mi, j] of hits(prints[a])) at(mi, j - a);
    } else {
      for (const p of new Set(group.map((x) => x.prints[0]))) for (const [mi, j] of hits(p)) at(mi, j);
      for (const p of new Set(group.map((x) => x.prints[n - 1]))) for (const [mi, j] of hits(p)) at(mi, j - n + 1);
      // The rarest anchor of each, each anchor gone over once for all the prompts it is the rarest of.
      const rarest = new Map();
      for (const x of group) {
        let best = null;
        x.anchors.forEach((list, i) => {
          for (const a of list) {
            const count = anchorIndex.get(a)?.length || 0;
            if (!best || count < best.count) best = { a, i, count };
          }
        });
        if (best) rarest.set(`${best.a}\n${best.i}`, best);
      }
      for (const { a, i } of rarest.values()) for (const [mi, j] of anchorIndex.get(a) || []) at(mi, j - i);
    }
    // By their first and last lines: whole, by fingerprints; or by words, the first line's at the end of the message's
    // line and the last's at its start, by their lengths; a prompt of one line by the hash of each run of characters as
    // long as it (see rolled).
    const both = new Map(), firsts = new Map(), lasts = new Map(), runs = new Map();
    const put = (map, key, x) => { if (!map.has(key)) map.set(key, new Set()); map.get(key).add(x); };
    for (const x of group) {
      put(both, `${x.prints[0]}\n${x.prints[n - 1]}`, x);
      if (n > 1) [put(firsts, x.lines[0], x), put(lasts, x.lines[n - 1], x)];
      else {
        if (!runs.has(x.text.length)) runs.set(x.text.length, new Map());
        put(runs.get(x.text.length), rolled(x.text, x.text.length)[0], x);
      }
    }
    const lengths = (map) => [...new Set([...map.keys()].map((k) => k.length))];
    const [firstLengths, lastLengths, shape] = [lengths(firsts), lengths(lasts), insideOf(lines)];
    for (const [mi, places] of starts) {
      const m = messages[mi];
      for (const s of places) {
        const e = s + n - 1;
        if (s < 0 || e >= m.lines.length) continue;
        let same = true;
        for (let i = 1; i < n - 1 && same; i++) same = m.lines[s + i] === prints[i];
        if (!same) continue;
        const exact = both.get(`${m.lines[s]}\n${m.lines[e]}`);
        for (const x of exact || []) found.push({ shape: x, mi, s, c0: 0, e, c1: x.lines[n - 1].length });
        if (exact || known.has(`${shape}\n${m.lines[s]}\n${m.lines[e]}`)) continue;
        const words = await messageLinesIn(m);
        if (!words) continue;
        const [first, last] = [words[s], words[e]];
        if (n === 1) {
          for (const [length, byHash] of runs) {
            rolled(first, length).forEach((h, c0) => {
              for (const x of byHash.get(h) || []) if (first.startsWith(x.text, c0)) found.push({ shape: x, mi, s, c0, e, c1: c0 + length });
            });
          }
          continue;
        }
        const ends = (list, map, line, cut) => list.filter((k) => k <= line.length).map((k) => map.get(cut(k))).filter(Boolean);
        const byFirst = ends(firstLengths, firsts, first, (k) => first.slice(first.length - k));
        const byLast = ends(lastLengths, lasts, last, (k) => last.slice(0, k));
        // Those both ends find, going over the side that finds fewer.
        const size = (sets) => sets.reduce((sum, x) => sum + x.size, 0);
        const [few, many] = size(byFirst) <= size(byLast) ? [byFirst, byLast] : [byLast, byFirst];
        for (const set of few) {
          for (const x of set) {
            if (many.some((other) => other.has(x))) found.push({ shape: x, mi, s, c0: first.length - x.lines[0].length, e, c1: x.lines[n - 1].length });
          }
        }
      }
    }
  }
  return found;
}

// Finds the reasons that settle the offers of a project's build (see offerEntries) and adds them to evidence, beside
// what legacyReasons put there. Each offer is judged once, by its record and words: a fork's copy is the same offer, and
// its facts are those of the conversation it was offered in, while its file is there. Order: in its own conversation by
// the place of the lines, which no time can contradict; in a fork that copied it, every message of the fork's own comes
// after; elsewhere the latest the offer can have been made must come before the earliest the evidence can have been,
// strictly, or it settles nothing (B56: the first time a build recorded the offer is such an upper bound). A prompt held
// while its plan's id is not known enters no paste (R-45's first question); the other evidence settles it as any other.
// A paste is looked for only of words an offer nothing settled yet waits with (see wholeIn). Of two conversations that
// offered the same words before a message, it settles neither, settled or not (R-47 decision 7, R-50 F3): which one it
// pasted cannot be told; nor a prompt that stands whole inside another known one pasted there whole.
async function settleOffers(project, sessions, entries, evidence, lettings = []) {
  // By offer key, the cards and the starts of its batch known now from the one that settles it on, which a Put Back of
  // the card or the batch it shows takes back with it, every one by its key (see putBack, R-51's decision on what it
  // dismisses): without them, one already there would settle the offer again at once, and one taken back that later
  // went missing from its file would no longer mark where the new ones begin (R-51 D1). Each { kind, list, from, skip }:
  // those of `list` from place `from` on, but the one at place `skip`; keys() lists them, count says how many and last
  // is the latest one's key. The list is the conversation's cards or the batch's starts as they are, copied only for the
  // offer the person puts back, never for every offer (R-51 D3).
  const covered = new Map();
  const cover = (k, kind, list, from, skip = -1, keyOf = (x) => x) => {
    if (!covered.has(k.key)) covered.set(k.key, []);
    const last = list.length - 1 === skip ? list.length - 2 : list.length - 1;
    covered.get(k.key).push({ kind, count: list.length - from - (skip >= from ? 1 : 0), last: `${kind}\n${keyOf(list[last])}`,
      keys: () => list.slice(from).filter((_, i) => i + from !== skip).map((x) => `${kind}\n${keyOf(x)}`) });
  };
  // Each card's place in its conversation's list, made once a build for each list.
  const placesOf = new WeakMap();
  const placeIn = (list) => {
    if (!placesOf.has(list)) placesOf.set(list, new Map(list.map((x, i) => [x, i])));
    return placesOf.get(list);
  };
  const byKey = new Map();
  for (const e of entries) {
    let k = byKey.get(e.key);
    if (!k) {
      byKey.set(e.key, k = { key: e.key, rid: e.rid, digest: e.digest, source: e.source, mark: e.mark, text: undefined,
        upper: Infinity, place: null, facts: null, factsIn: null, copies: new Set(), held: true });
    }
    k.text ??= e.text;
    k.upper = Math.min(k.upper, e.upper);
    if (e.conversation === e.source) k.place = e.place; else k.copies.add(e.conversation);
    if (e.facts) [k.facts, k.factsIn] = [e.facts, e.s];
    if (e.hidden !== 'held') k.held = false;
  }
  const add = (k, reason) => addReason(evidence, k.rid, k.digest, reason);
  for (const k of byKey.values()) {
    const o = k.facts;
    if (!o) continue;
    const own = k.factsIn.id;
    if (o.replacedBy) add(k, { kind: 'replaced', key: o.replacedBy, in: own });
    // The first card after the person wrote, or, once the person took back the cards known then, the next one. Every
    // card of the conversation from the first one on came after the person wrote (see parseSession). Of a conversation
    // Claude Code has deleted, the register knows only the first.
    if (o.cardAfter) {
      const known = Array.isArray(k.factsIn.cards) && placeIn(k.factsIn.cards).has(o.cardAfter);
      const cards = known ? k.factsIn.cards : [o.cardAfter], from = firstAfter(cards, placeIn(cards).get(o.cardAfter), 'card',
        rejectedOf(state, k.rid, k.digest, project.id), placeIn(cards));
      if (from < cards.length) {
        add(k, { kind: 'card', key: cards[from], in: own });
        cover(k, 'card', cards, from);
      }
    }
    // More than six (R-47 decision 1): answersAfter counts the answers after the one that offered it.
    if (!k.factsIn.carded && o.answersAfter > 6) add(k, { kind: 'quiet', key: own, in: own });
  }
  // The genuine starts of a batch, by the step's hand-over: not a fork's copy of the first message, nor one sent at a
  // moment not known (see parseSession). Each list is put in the order they started, the id breaking ties, once: a step
  // mark reused by thousands of conversations would otherwise have every offer go through every start (R-50 E2).
  const starts = new Map();
  for (const s of sessions) {
    const handover = handoverOf(s.mark);
    if (!handover?.startsWith('step:') || s.startUnknown || s.startCopied) continue;
    if (!starts.has(handover)) starts.set(handover, []);
    starts.get(handover).push({ id: s.id, t: timeOf(s.ts0) });
  }
  for (const list of starts.values()) list.sort((a, b) => a.t - b.t || idOrder(a, b));
  for (const k of byKey.values()) {
    const list = starts.get(handoverOf(k.mark)); // only a step's hand-over has starts
    if (!list) continue;
    // The earliest start strictly after the latest the offer can have been made, found by halving the list; the
    // conversation that offered it, which has one start only, is no start of the batch it hands over. Once the person
    // took back starts of it (see rejectedOf), the earliest after the latest of those, found by its place in the list.
    let lo = 0, hi = list.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (k.upper < list[mid].t) hi = mid; else lo = mid + 1;
    }
    const rejected = rejectedOf(state, k.rid, k.digest, project.id);
    list.places ??= new Map(list.map((x, i) => [x.id, i]));
    if (rejected.size) lo = firstAfter(list, lo, 'batch', rejected, list.places);
    const own = list.places.get(k.source) ?? -1, from = lo === own ? lo + 1 : lo;
    if (from < list.length) {
      add(k, { kind: 'batch', key: list[from].id, in: list[from].id });
      cover(k, 'batch', list, from, own, (x) => x.id);
    }
  }
  // Every offer known with its words, by those words, the line endings made one: settled, held and gone ones too, as
  // each was offered all the same. A paste is looked for only of words an offer still waits with, held ones apart.
  const byWords = new Map();
  for (const k of byKey.values()) {
    if (k.text === undefined) continue;
    const text = k.text.replace(/\r\n?/g, '\n');
    if (!byWords.has(text)) byWords.set(text, { shape: shapeOf(text), offers: [] });
    byWords.get(text).offers.push(k);
    k.open = !k.held && !settled(evidence, k, project.id);
  }
  // The offers whose words were let go (lettings, see wordsLetGo) stand among the offers of the same words, none of
  // them waiting, found by the digest of those words with their line endings made one, or, let go before it was kept, by
  // their own digest. One the build knows with its words, as a fork's copy still on disk, is there already.
  if (lettings.length) {
    const byPrint = new Map();
    for (const [text, w] of byWords) {
      byPrint.set(digestOf(text), w);
      for (const k of w.offers) byPrint.set(k.digest, w);
    }
    const gone = new Map();
    for (const g of lettings) {
      const w = byPrint.get(g.wordsKey) ?? byPrint.get(g.digest);
      if (!w || byKey.has(g.key)) continue;
      if (!gone.has(g.key)) {
        gone.set(g.key, { key: g.key, source: g.source, upper: Infinity, place: null, copies: new Set(), open: false });
        w.offers.push(gone.get(g.key));
      }
      const k = gone.get(g.key);
      k.upper = Math.min(k.upper, g.upper);
      if (g.conversation !== g.source) k.copies.add(g.conversation);
    }
  }
  const looked = new Set([...byWords.values()].filter((w) => w.offers.some((k) => k.open)));
  if (!looked.size) return covered;
  // The person's messages that can hold a prompt (see parseSession), copies of another conversation's left out.
  const messages = [];
  for (const s of sessions) {
    if (s.gone) continue;
    for (const m of s.messages) {
      if (m.copied) continue;
      messages.push({ id: m.id, place: m.place, at: m.at, after: m.after, lines: m.lines, anchors: m.anchors, conversation: s.id, file: s.file });
    }
  }
  const known = new Set([...byWords.values()].map((w) => wholeKey(w.shape)));
  const found = await wholeIn([...looked].map((w) => w.shape), messages, messages.keys(), known);
  // Which offer of words w message m pasted, when that can be told: the offers of those words made before it (see
  // before) count by the conversation that offered them, a fork's copy being its original's offer (see offerEntries),
  // and those of one conversation as one, the earlier replaced by the later or blocks of one answer. With one such
  // conversation, its one offer made before m that still waits; one offered again after m waits (B54). With two, which
  // one m pasted cannot be told, and neither is settled, also when one of them is already for another reason (R-47
  // decision 7, R-50 F3). The conversations are put in the order of the earliest each can have offered them, so that a
  // thousand offers of the same words and a thousand messages pasting them cost a few steps a message (R-50 F4).
  const lowerOf = (m) => (isTime(m.at) ? Date.parse(m.at) : isTime(m.after) ? Date.parse(m.after) : -Infinity);
  const sourcesOf = (w) => {
    const by = new Map(), copiedIn = new Map(); // conversation -> the conversations whose offers of w it copied
    for (const k of w.offers) {
      if (!by.has(k.source)) by.set(k.source, { source: k.source, upper: Infinity, place: Infinity, open: [] });
      const x = by.get(k.source);
      x.upper = Math.min(x.upper, k.upper);
      if (k.place !== null) x.place = Math.min(x.place, k.place);
      if (k.open) x.open.push(k);
      for (const c of k.copies) {
        if (!copiedIn.has(c)) copiedIn.set(c, new Set());
        copiedIn.get(c).add(k.source);
      }
    }
    return { by, copiedIn, order: [...by.values()].sort((a, b) => (a.upper > b.upper) - (a.upper < b.upper)) };
  };
  const pastedOffer = (w, m) => {
    const { by, copiedIn, order } = (w.sources ??= sourcesOf(w)), own = m.conversation, lower = lowerOf(m);
    const before = (k) => (k.source === own ? k.place !== null && k.place < m.place : k.copies.has(own) || k.upper < lower);
    const from = new Set(copiedIn.get(own));
    if (by.get(own)?.place < m.place) from.add(own);
    for (const x of order) {
      if (from.size > 1 || !(x.upper < lower)) break;
      if (x.source !== own) from.add(x.source);
    }
    if (from.size !== 1) return null;
    const ready = by.get([...from][0]).open.filter(before);
    return ready.length === 1 ? ready[0] : null;
  };
  const pastes = [];
  for (const f of found) {
    const k = pastedOffer(byWords.get(f.shape.text), messages[f.mi]);
    if (k) pastes.push({ ...f, k });
  }
  if (!pastes.length) return covered;
  // Not a prompt that stands inside another the build knows, pasted whole around it in that message: the longer is the
  // one pasted, and the one inside waits until it is pasted apart (R-50, the decision on a prompt within a prompt). The
  // other prompts are looked for only in those messages, and only those longer than the shortest pasted.
  const pool = new Set(pastes.map((p) => p.mi)), shortest = pastes.reduce((n, p) => Math.min(n, p.shape.text.length), Infinity);
  const others = [...byWords.values()].filter((w) => !looked.has(w) && w.shape.text.length > shortest).map((w) => w.shape);
  const around = new Map();
  for (const f of [...found, ...(others.length ? await wholeIn(others, messages, pool, known) : [])]) {
    if (!pool.has(f.mi)) continue;
    if (!around.has(f.mi)) around.set(f.mi, []);
    around.get(f.mi).push(f);
  }
  const holds = (x, f) => x.shape.text !== f.shape.text && (x.s < f.s || (x.s === f.s && x.c0 <= f.c0))
    && (x.e > f.e || (x.e === f.e && x.c1 >= f.c1));
  for (const p of pastes) {
    if (around.get(p.mi).some((x) => holds(x, p))) continue;
    const m = messages[p.mi];
    add(p.k, { kind: 'paste', key: `${m.conversation}:${m.id}`, in: m.conversation });
  }
  return covered;
}

// ---------- from conversations to tasks ----------

const capitalized = (name) => name.charAt(0).toUpperCase() + name.slice(1);
const humanize = (file) => capitalized(path.basename(file, path.extname(file)).replace(/^(piano|plan)[-_]/i, '').replace(/[-_]+/g, ' '));
// The name the title written in a plan gives its task: without "Plan:" or "Piano:" in front, or almost every task would
// begin with the same word, and no longer than a header's title (see analyzePlan); '' when nothing is left, as of a title
// that is that word alone.
const nameFromTitle = (title) => capitalized(shorten(title.replace(/^(piano|plan)\s*(:\s*|$)/i, ''), ENTRY_TITLE_MAX));

// Whether a path given from a folder (see path.relative) leads out of it.
const leadsOut = (rel) => rel.split(path.sep)[0] === '..' || path.isAbsolute(rel);
// Where a plan path really leads, once symbolic links are followed, if that is inside the project's folder (given
// already resolved); null otherwise, or if the file is gone. Plan paths come from what conversations wrote, so they
// are not trusted: a link anywhere along the way (the file, "tasks", a folder above) could lead out of the project,
// and checking the written path alone would not see it.
async function planInside(root, p) {
  const real = await fsp.realpath(p).catch(() => null);
  const rel = real && path.relative(root, real);
  return rel && !leadsOut(rel) ? real : null;
}
// The plan at a path, { real, analysis }: where it really is and what it says (see planAnalysis), each null when it cannot be told.
const planRead = (root, p) => undisturbed(async () => {
  const real = await planInside(root, p);
  return { real, analysis: real && await planAnalysis(real) };
});

// A plan can have a copy in the project's folder, one in each worktree and one on each branch, and this is the one place that says which
// counts for a task (list, its conversations):
// 1. the copy on the branch a header names (see plansElsewhere);
// 2. the one the latest conversation of the task worked on, if it is still there and lies inside the project, as Claude Code's own
//    worktrees do: it is ahead of the folder's, which may still say every batch is to do. Not one the folder's has gone past since;
// 3. the one on another branch, for a plan the folder does not have; and
// 4. the one of the project's own folder.
// The project's folder may itself be a link: root is where it really is (null if it is gone), and both sides are
// compared there. id is the one the plan is known by, when it has one (see plansOf): a copy whose header gives
// another, or that has no header, is another plan, in a name this one had. What comes back is what the plan says
// about itself (see analyzePlan), with the path of the copy read, from root (at), null for one read from a commit; or null.
async function planOfTask(root, file, id, list, used, { copies, trees, behind }) {
  if (!root) return null;
  const on = copies.get(id), fromConversations = [...new Set([...list].reverse()
    .filter((s) => s.plan === file && s.planPath && path.isAbsolute(s.planPath)).map((s) => s.planPath))]
    .filter((p) => !behind.has(treeOf(trees, p)?.folder + '\0' + id));
  for (const p of [...(on?.named ? [on] : []), ...fromConversations, ...(on ? [on] : []), path.join(root, file)]) {
    const { real = null, analysis } = p !== on ? await planRead(root, p) : on.analysis ? on : await planRead(on.folder, path.join(on.folder, on.file));
    if (!analysis || (id && !(analysis.id ? analysis.id === id : analysis.plan?.header))) continue;
    if (real) used?.add(real);
    return { ...analysis, at: real && path.relative(root, real) };
  }
  return null;
}
// The worktree of another branch a path is in, of those plansElsewhere found.
const treeOf = (trees, p) => trees.find((x) => !leadsOut(path.relative(x.folder, p)));

// The project's plans, each { file, header, id, title, branch, analysis }: every file of the project's own folder with the name its plans
// have (see planNames), whether or not a conversation worked on it, in order of name, with whether it has the
// method's header and the id, the title and the branch that header gives, or null. A plan that is only in a worktree or on a
// branch is not here (see plansElsewhere). A project whose plans are named by a regex of its own (planPattern) has no list to read. used, when
// given, collects the plans read, so that they are not read again at every build (see savePlans).
async function planFiles(root, patterns, used) {
  if (!root) return [];
  const files = new Set();
  for (const pattern of patterns) for (const file of await filesNamed(root, pattern)) files.add(file);
  const plans = [];
  for (const file of [...files].sort()) {
    const { real, analysis } = await planRead(root, path.join(root, file));
    if (!analysis) continue;
    used?.add(real);
    // A link to another plan of the list is that plan, not a second one with its id.
    if (real !== path.join(root, file) && [...files].some((f) => path.join(root, f) === real)) continue;
    plans.push({ file, header: analysis.plan ? Boolean(analysis.plan.header) : null, id: analysis.id, title: analysis.title, branch: analysis.branch, analysis });
  }
  return plans;
}

// The plans with the method's header on the other branches of the project's repository, and which of their copies count. A plan written
// on a branch leaves the folder when the person goes back to the main one, and its work is still to do. Of a branch open in
// a worktree they are read there, as they are now; of any other, as its last commit has them, and then they are only read.
// A plan is its id, whatever file it is in: a file with the name of one can hold another. listed are the plans of the project's
// folder.
// - A plan the folder does not have counts, unless it was taken away from the folder's branch since the other one left it, in a
//   commit or not yet: a branch nobody deletes keeps the plans of its day for ever.
// - Of one the folder has, the folder's copy counts, unless a header names the branch (`branch`), which says that the work is there. When
//   only the branch's own does, that holds while the folder's says what it said when the two parted: once it has gone on, as
//   after the branch came back, it counts. And a copy that says only what it said then adds nothing to a folder that has gone on.
// - Of two branches that have a plan, the one a header names counts, then one open in a worktree, then the one with the latest commit.
// Gives found, those to list, each { file, header, id, title, branch }, one for each file; copies, by id, where the copy that counts
// is, { branch, folder, file, analysis, named }: folder is where the project is in that worktree, by its real path, or null, and then
// analysis is what the plan says there (see analyzePlan); named, whether a header names that branch; trees, the worktrees of
// other branches, { branch, folder }; behind, the copies there that the folder's has gone past, each `<folder>\0<id>`.
// git is asked once for the branches; what a commit has never changes, so it is kept while a branch is there.
const plansOnBranches = new Map(); // the project's folder -> { asked: by question, what git answered of commits; blobs: by id, what a plan says }
async function plansElsewhere(root, patterns, listed, used) {
  const nothing = { found: [], copies: new Map(), trees: [], behind: new Set() }, top = root && patterns.length ? await repositoryStart(root) : null;
  const said = top && await gitIn(root, ['for-each-ref', '--sort=-committerdate', '--format=%(refname)%00%(objectname)%00%(worktreepath)', 'refs/heads']).catch(() => null);
  if (!said) return nothing;
  const branches = await Promise.all(said.split('\n').filter(Boolean).map(async (line) => {
    const [ref, commit, tree] = line.split('\0'), at = tree ? await fsp.realpath(tree).catch(() => null) : null;
    return { branch: ref.slice('refs/heads/'.length), commit, at, folder: at && at !== top ? await fsp.realpath(path.join(at, path.relative(top, root))).catch(() => null) : null };
  }));
  const others = branches.filter((b) => b.at !== top), here = others.length && (branches.find((b) => b.at === top)?.commit ?? (await askGit(root, ['rev-parse', '--verify', 'HEAD']))?.trim());
  if (!here) return nothing; // one branch alone, or no commit yet to leave another from
  const before = plansOnBranches.get(root), asked = new Map(), blobs = new Map();
  const again = async (key, ask) => { const x = asked.has(key) ? asked.get(key) : await askedOnce(before?.asked ?? new Map(), key, ask); if (x !== undefined) asked.set(key, x); return x; };
  const readBlobs = async (ids) => {
    const wanted = [...new Set(ids)].filter((x) => !blobs.has(x) && !(before?.blobs.has(x) && blobs.set(x, before.blobs.get(x))));
    for (const [x, analysis] of (wanted.length && await plansInBlobs(root, wanted)) || []) blobs.set(x, analysis);
  };
  const withId = (p) => p.header && p.id;
  const filesAt = async (commit) => await again(commit + '\n' + patterns.join('\n'), () => plansInTree(root, commit, patterns)) ?? [];
  const plansAt = async (commit) => {
    const files = await filesAt(commit);
    await readBlobs(files.map((x) => x.blob));
    return files.map(({ file, blob }) => ({ file, analysis: blobs.get(blob) })).filter((x) => x.analysis)
      .map(({ file, analysis }) => ({ file, header: Boolean(analysis.plan?.header), id: analysis.id, title: analysis.title, branch: analysis.branch, analysis })).filter(withId);
  };
  // What a plan said when a branch and the folder's parted, null when it was not there or git does not say.
  const atParting = async (commit, id) => {
    const parted = (await again(`${commit} ${here}`, async () => (await askGit(root, ['merge-base', commit, here])) ?? undefined))?.trim();
    return (parted && (await plansAt(parted)).find((p) => p.id === id)?.analysis) || null;
  };
  // Which of a branch's plans were taken away from the folder's since the two parted, as a question on one of them. A file taken away
  // while it held another plan says nothing of this one. Null when git does not answer.
  const takenAway = async (commit, files) => {
    const out = await again(`${commit}..${here}\n${files.join('\n')}`, () => gitIn(root, ['log', '--no-show-signature', '--no-renames', '--diff-filter=D', '--raw', '--no-abbrev', '--relative', '--format=', '-z', `${commit}..${here}`, '--', ...files.map(gitName)]).catch(() => undefined));
    if (out === undefined) return null;
    const gone = [...out.matchAll(/:\d{6} 0{6} ([0-9a-f]+) 0+ D\0([^\0]+)/g)].map(([, blob, file]) => ({ blob, file: file.normalize() }));
    await readBlobs(gone.map((x) => x.blob));
    return ({ file, id }) => gone.some((x) => x.file === file.normalize() && (blobs.get(x.blob)?.id ?? id) === id);
  };
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  const inFolder = new Map([...listed].filter(withId).map((p) => [p.id, p])), byFile = new Map(listed.map((p) => [p.file, p]));
  const missing = new Set((await plansAt(here)).map((p) => p.id).filter((id) => !inFolder.has(id))), behind = new Set(), candidates = [];
  // Where branches are hundreds, asking git of them one by one is seconds: their files are asked eight branches at a time, and what the
  // plans say, once for all.
  const closed = others.filter((b) => !b.folder), everywhere = [];
  for (let i = 0; i < closed.length; i += 8) everywhere.push(...(await Promise.all(closed.slice(i, i + 8).map((b) => filesAt(b.commit)))).flat());
  await readBlobs(everywhere.map((x) => x.blob));
  for (const { branch, commit, folder } of others) {
    const its = folder ? (await planFiles(folder, patterns, used)).filter(withId) : await plansAt(commit), only = its.filter((p) => !inFolder.has(p.id) && !missing.has(p.id));
    const away = only.length ? await takenAway(commit, only.map((p) => p.file)) : null;
    for (const { analysis, ...p } of its) {
      const there = inFolder.get(p.id), named = there?.branch === branch ? 2 : p.branch === branch ? 1 : 0, differs = Boolean(there) && !same(analysis, there.analysis);
      if (there && (named || folder)) {
        const start = differs && await atParting(commit, p.id), past = differs && same(analysis, start);
        if (past && folder) behind.add(folder + '\0' + p.id);
        if (past || !(named === 2 ? differs || folder : named && same(there.analysis, start))) continue;
      } else if (there || missing.has(p.id) || !away || away(p)) continue;
      candidates.push({ p, on: { branch, folder, file: p.file, analysis: folder ? null : analysis, named: named > 0 }, rank: named ? 2 - named : folder ? 2 : 3 });
    }
  }
  plansOnBranches.set(root, { asked, blobs });
  const copies = new Map(), found = new Map();
  for (const { p, on } of candidates.map((x, i) => ({ ...x, i })).sort((a, b) => a.rank - b.rank || a.i - b.i)) {
    if (copies.has(p.id)) continue;
    copies.set(p.id, on);
    if (!found.has(p.file) && (!byFile.get(p.file)?.header || byFile.get(p.file).id === p.id)) found.set(p.file, p);
  }
  return { found: [...found.values()], copies, trees: others.filter((b) => b.folder).map(({ branch, folder }) => ({ branch, folder })), behind };
}
// The files a commit has with the names of plans, { file, blob }, by their path from the project's folder; undefined when git does not
// answer. Each pattern is looked for only below the folder it begins with, so that a big repository is not listed whole.
async function plansInTree(root, commit, patterns) {
  const all = new Map();
  for (const pattern of patterns) {
    const parts = pattern.split('/'), star = parts.findIndex((x) => x.includes('*')), fixed = parts.slice(0, star === -1 ? parts.length : star).join('/');
    const deep = star !== -1 && star < parts.length - 1, from = star === -1 ? fixed : fixed && fixed + '/';
    const said = await gitIn(root, ['ls-tree', '-z', ...(deep ? ['-r'] : []), commit, ...(from ? ['--', gitName(from)] : [])]).catch(() => undefined);
    if (said === undefined) return undefined;
    for (const line of said.split('\0')) {
      const [, blob, file] = /^100\d{3} blob ([0-9a-f]+)\t([^]+)$/.exec(line) ?? [];
      if (file && matches(pattern, file.normalize())) all.set(file.normalize(), blob);
    }
  }
  return [...all].map(([file, blob]) => ({ file, blob })).sort((a, b) => (a.file < b.file ? -1 : 1));
}
// What the plans in those blobs say, by blob; null when git does not answer. One a partial clone never downloaded is left out (see
// planInCommit).
async function plansInBlobs(root, blobs) {
  const said = await gitIn(root, ['cat-file', '--batch'], { input: blobs.join('\n') + '\n', env: { GIT_NO_LAZY_FETCH: '1' }, encoding: 'buffer' }).catch(() => null);
  if (!said) return null;
  const found = new Map();
  for (let at = 0; at < said.length;) {
    const end = said.indexOf(10, at), [blob, type, size] = said.toString('utf8', at, end).split(' ');
    at = end + 1;
    if (type !== 'blob') continue;
    found.set(blob, analyzePlan(said.toString('utf8', at, at + Number(size))));
    at += Number(size) + 1;
  }
  return found;
}
async function filesNamed(root, pattern) {
  const parts = pattern.split('/'), last = parts.pop();
  // An accent can be saved in two ways that look the same, and macOS opens the file by either. Its programs save one, and
  // people and Claude write the other: that one is the name, wherever it opens the file, here as in what they wrote.
  const written = (dir, name) => (name !== name.normalize() && fs.existsSync(path.join(root, dir, name.normalize())) ? name.normalize() : name);
  const listing = async (dir) => (await undisturbed(() => fsp.readdir(path.join(root, dir), { withFileTypes: true }).catch(() => [])))
    .map((x) => ({ name: written(dir, x.name), isFile: x.isFile() }));
  let dirs = [''];
  for (const part of parts) {
    if (!part.includes('*')) { dirs = dirs.map((d) => d + part + '/'); continue; }
    const inside = [];
    for (const d of dirs) for (const x of await listing(d)) if (!x.isFile && matches(part, x.name)) inside.push(d + x.name + '/');
    dirs = inside;
  }
  const files = [];
  for (const d of dirs) {
    if (!last.includes('*')) files.push(d + last);
    else for (const x of await listing(d)) if (matches(last, x.name)) files.push(d + x.name);
  }
  return files;
}

// What the readings before left of each plan id they saw in a file of a project, id -> { file, title }: the file it was
// in and the title its header gave (planPlaces in state.json). An entry of another shape counts as none.
const placesIn = ({ planPlaces }, project) => new Map(Object.entries(isObject(planPlaces) && isObject(planPlaces[project]) ? planPlaces[project] : {})
  .filter(([id, x]) => PLAN_ID_ALONE.test(id) && isObject(x) && typeof x.file === 'string'));
// Which file each plan id is of, from the plans just listed and from those places, before. A plan is known by its id,
// and an id never changes (see the skill plan), so most readings need only the files. The memory is for the others: a
// file missing on another branch, two files with one id, an id changed by mistake. There the files alone do not say
// whose the person's choices are, and a guess would give them to another plan for good.
// 1. An id that one file has is of that file.
// 2. An id that two files have is of the one it was in; when it was in neither, it is of none of them.
// 3. An id of no file any more is the same plan as another found in the file it was in, with the same title: now, or
//    when both were last seen, so that it holds also once that plan is renamed, or gets its first id back.
// 4. Any other id of no file is a plan missing for now, which stays itself; and a file without a header has no id.
// An id its header gives in a way that cannot be read, as one being corrected, is the one last seen in that file with
// that title, which only a header gives. Gives files, id -> { file, title }; places, the same with the ids no file has,
// for the memory; and idNow(id), the id a plan has now.
function placeIds(listed, before) {
  const same = (a, b) => a?.title && a.file === b?.file && a.title === b.title;
  const read = listed.map((p) => [p.id ?? [...before].findLast(([, x]) => same(x, p))?.[0], p]).filter(([id]) => id);
  const found = new Set(), twice = new Set();
  for (const [id] of read) (found.has(id) ? twice : found).add(id);
  const files = new Map(read.filter(([id, p]) => !twice.has(id) || before.get(id)?.file === p.file).map(([id, { file, title }]) => [id, { file, title }]));
  const idNow = (id) => (!id || files.has(id) ? id
    : [...files].find(([other, x]) => same(before.get(id), before.get(other)) || same(before.get(id), x))?.[0] ?? id);
  // Those no file has come first, so that of two ids seen in one file the latest is last.
  const missing = [...before].filter(([id]) => !files.has(id)).map(([id, x]) => [id, files.get(idNow(id)) ?? x]);
  return { files, places: new Map([...missing, ...files]), idNow };
}

// Which plan each conversation works on, and what each plan is known by. A plan whose header gives an id is known by
// it, `plan:<id>`, which stays when its file changes name or folder: so do its task, the person's choices and its
// conversations. Any other plan is known by its file's name, as are two files whose id is of neither (see placeIds).
// The id of a conversation's plan is kept in the summary once known: it finds a plan renamed since, also when another
// took the name. With no id there, the conversation is of the file it worked on, by its name while that is missing: only
// one the summary does not know yet takes the id seen in that file, as when Claude edits a plan and then renames it.
// One conversation is in one plan, the first of these there is (R-77 D1, decided on 2026-12-27):
// 1. the plan with the method's header the summary says it worked on: whoever is in stays, also from before this rule;
// 2. the plan of the prompt it started from, by the id its mark names, or by the one the request of the review its mark
//    names is about (R-77 F2, see planReviewed), whatever its tools did there: Claude can change the file with commands,
//    which do not say so (B105);
// 3. the first plan whose header, where the statuses are, it changed, itself or with a subagent (B110);
// 4. a plan without a header, where nothing tells work from reading: the one it edited most, else read, else named. One
//    only read does not take it from a plan with a header it is in;
// 5. the plan the summary says it is in, though it only read it;
// 6. a plan whose file is missing or empty, and nobody remembers whether it had a header: it is shown there, and the
//    summary says that this is not known (planUnsure), so that it is asked again and never taken for having entered.
// So a plan with a header it only read, or whose text alone it changed, is about something else (planAside), and a
// second plan it works on later does not move it. A plan the project does not name for now, as with its manifest missing,
// is not shown, but the summary keeps a conversation in it: it is not of another plan meanwhile. Of two files whose id
// is of neither the mark names the one it worked on, which stays its own once the ids are put right.
// Sets on each conversation plan (the file as it is called now), planKey (what the plan is known by), planPath and
// planEdited, null and false without a plan; own, what the summary keeps of it, with the name the file had then; and
// planAside. Gives keys, by file, what each plan with a header is known by; former, by a plan's former key, its key now;
// names, the same by the names its conversations knew its file by; places, for the memory (see placeIds); elsewhere, which copies on
// other branches count (see plansElsewhere); and
// fileOf(key, list), the file of a key, its last known name when it is gone.
async function plansOf(project, root, named, sessions, used, registersUsed) {
  const listed = new Map((await planFiles(root, [...named.patterns ?? [], ...named.kept], used)).filter((p) => !named.registers.has(p.file)).map((p) => [p.file, p]));
  const elsewhere = await plansElsewhere(root, [...named.patterns ?? []], [...listed.values()], used);
  for (const p of elsewhere.found.filter((p) => !named.registers.has(p.file))) {
    for (const [file, x] of listed) if (x.id === p.id) listed.delete(file);
    listed.set(p.file, p);
  }
  const before = placesIn(state, project.id), { files, places, idNow } = placeIds([...listed.values()], before);
  const idOfFile = new Map([...files].map(([id, { file }]) => [file, id])), idBefore = new Map([...before].map(([id, { file }]) => [file, id]));
  // Whether a plan has the method's header: as its file says, else the copy the conversation worked on, in a worktree,
  // else what is remembered of a file that is gone, by the project or by the conversation; null when nothing tells.
  const copies = new Map(); // by path, each looked at once: many conversations can have worked on one
  const headerOf = async (plan, copyAt, aside) => {
    const said = listed.get(plan)?.header ?? null;
    if (said !== null) return said;
    if (!copies.has(copyAt)) {
      const { real, analysis: copy } = root && copyAt && path.isAbsolute(copyAt) ? await planRead(root, copyAt) : {};
      if (copy) used?.add(real);
      copies.set(copyAt, copy);
    }
    const copy = copies.get(copyAt);
    return copy?.plan ? Boolean(copy.plan.header) : idBefore.has(plan) || aside === plan || null;
  };
  const names = new Map(), reviewed = new Map(); // reviewed: by a review's number, the id of the plan it is about
  for (const s of sessions) {
    const e = summary.entries[s.id] ?? s.registerEntry;
    const saved = e?.plan && !e.planUnsure ? { plan: e.plan, planPath: e.planPath || null, planEdited: !e.planRead, planId: e.planId || null } : null;
    // A plan as this conversation knows it, from its file and from the summary.
    const known = (plan, more) => {
      const [read, kept] = [s.plan === plan ? s : null, saved?.plan === plan ? saved : null];
      return { plan, planPath: read?.planPath || s.planHeaders.findLast((h) => h.plan === plan)?.path || kept?.planPath || null, planId: kept?.planId ?? null,
        planEdited: Boolean(read?.planEdited || kept?.planEdited), ...more };
    };
    const shown = (p) => listed.has(p.plan) || isPlan(named, p.plan) || files.has(idNow(p.planId));
    const header = s.plan && await headerOf(s.plan, s.planPath, e?.planAside);
    const lasting = Boolean(saved && (saved.planId || (saved.plan === s.plan ? header : await headerOf(saved.plan, saved.planPath))));
    const [about, ref] = linkOf(s.mark)?.split(':') ?? [];
    if (about === 'review' && !reviewed.has(ref)) reviewed.set(ref, await planReviewed(named.reviews, ref, registersUsed));
    const started = about === 'step' ? ref : about === 'review' ? reviewed.get(ref) : null, file = started && places.get(idNow(started))?.file;
    const either = started && !file && [s.plan, saved?.plan].find((plan) => listed.get(plan)?.id === started);
    let changed = null;
    for (const h of s.planHeaders) if (!changed && await headerOf(h.plan, h.path) !== false) changed = h.plan;
    const own = [
      lasting && saved.planEdited && known(saved.plan),
      file ? known(file, { planEdited: true, planId: started }) : either && known(either, { planEdited: true }),
      changed && known(changed, { planEdited: true }),
      header === false && (s.planEdited || !lasting) && known(s.plan),
      saved && known(saved.plan),
      s.plan && header === null && known(s.plan, { unsure: true }),
    ].find((p) => p && shown(p)) || null;
    s.planAside = header && s.plan !== own?.plan ? s.plan : null;
    s.own = (lasting && !shown(saved) ? saved : own ?? saved) ?? { plan: null, planPath: null, planEdited: false, planId: null };
    const inFile = own && (listed.has(own.plan) ? idOfFile.get(own.plan) : saved?.plan !== own.plan && idNow(idBefore.get(own.plan)));
    const id = own && (idNow(own.planId) || inFile) || null;
    // An id followed to another is replaced in the summary only once the memory that joins the two is on disk.
    if (own && (!own.planId || before.has(id))) own.planId = id;
    const plan = places.get(id)?.file ?? own?.plan ?? null;
    Object.assign(s, { plan, planPath: own?.plan === plan ? own?.planPath ?? null : null, planEdited: Boolean(own?.planEdited), planKey: id ? 'plan:' + id : plan });
    if (id) names.set(own.plan, s.planKey);
  }
  const keys = new Map([...listed.values()].filter((p) => p.header).map(({ file }) => [file, idOfFile.has(file) ? 'plan:' + idOfFile.get(file) : file]));
  const former = new Map([...[...keys].filter(([file, key]) => key !== file), ...[...places.keys()].filter((id) => idNow(id) !== id).map((id) => ['plan:' + id, 'plan:' + idNow(id)])]);
  return { keys, former, names, places: Object.fromEntries(places), elsewhere,
    fileOf: (key, list) => (key?.startsWith('plan:') ? places.get(key.slice(5))?.file ?? list.findLast((s) => s.planKey === key)?.plan ?? null : key) };
}

// ---------- what a plan says about itself ----------

// Where a plan without the method's header states its status, of the lines analyzePlan reads: those before its first
// second-level heading, in any language, or all of them when it has none, and its sections whose name begins with "Stato"
// or "Status", as "Status of the batches", with a number in front or not. Not the other sections: a table of decisions, or
// of what was checked, has signs of its own, and would close a plan still to do. A heading on the very first line is the
// plan's title, whatever its level.
function statusZone(lines) {
  const heads = lines.flatMap((l, i) => (i > 0 && headingOf(l)?.level === 2 ? [i] : []));
  const named = heads.filter((h) => /^(?:\d+\.\s*)?(?:stato|status)\b/i.test(headingOf(lines[h]).text));
  return [...lines.slice(0, heads[0]), ...named.flatMap((h) => lines.slice(h, sectionEnd(lines, h, 2)))];
}
// Its batches there, { code, done, dropped }, by the signs that say the same in every language, never by its words
// (B111, B140): "finished" written in a sentence can be about tomorrow, and the same plan in another language was never
// finished. They are the rows of the table of the status, and the boxes "- [x]" that begin with a code or a numbered
// name, as "Batch 2": the other boxes are no batches. What is in a block of code is an example, and ends the table above
// it as any other line does.
// The table of the status has rows that begin with a code, L1 or 3a or two of them as L1 / L2, and signs that open cells
// of those rows: the last column where one does is the status. A table with no sign, as one of prices, or with no code
// counts no batch; in one that has both, a row whose code is not recognised can be a batch too (see isBatchToo).
// A cell can tell its story in time order, "🔶 begun …, ✅ done", so its last sign counts; ⛔ anywhere in it says dropped.
// Nothing tells the status from another column of signs, as one of the tests, whichever comes last. So a batch is done
// only when its status and every other cell of its row that opens with a sign say done, and dropped only when they all
// say dropped: it is then kept with `dropped`, and does not count. When they disagree it is to do, since a batch left
// out for the ⛔ of its tests, or done for their ✅, would close a task with work still to do.
const DONE_SIGN = /^[✅✔☑]$/u, OPEN_SIGNS = '⬜☐🔲🔶🟡🟠⏳⌛🚧🔄❌';
const SIGN = new RegExp(`[✅✔☑${OPEN_SIGNS}]`, 'gu'), OPENS_WITH_SIGN = new RegExp(`^[✅✔☑⛔${OPEN_SIGNS}]`, 'u');
const ROW_CODE = /^(?:[A-Z][\w-]*|\d+[a-z]?)$/, OTHER_CODE = /^(?=\D*\d)[\p{L}\d][\p{L}\d._-]*$/u;
const BOX = /^[-*] \[([ xX])\][^\p{L}\p{N}]+([A-Z]{1,3}\d+[a-z]?|\p{L}+ \d+[a-z]?)(?![\p{L}\p{N}])/u;
const opensWithSign = (cell) => OPENS_WITH_SIGN.test(cell), lastSign = (cell) => cell.match(SIGN)?.at(-1) ?? '';
const signSays = (cell) => (cell.includes('⛔') ? 'dropped' : DONE_SIGN.test(lastSign(cell)) ? 'done' : 'open');
// Whether a row of the table of the status whose code is not recognised, given by its cells, is a batch all the same. It
// is, unless it shows it is not: a batch missed closes the task with work still to do, while a row too many, as one of
// totals, only keeps open a task the person can close. So one with a sign is a batch, and so is one that says more than
// its name, "the last fixes" with what they are, its status in words or left empty being to do, as for a code.
// It is none when it says only its name, as a subtitle, or has no name, as a line that goes on from the one above, or one
// struck out. Nor when its status ends its story with ❌, which in a sentence says as often what nobody will do, as a
// check that was skipped: at the start of a cell, or beside a code, it is to do.
const WORDS = /[\p{L}\p{N}]/u;
const isBatchToo = (cells, status) => cells.some(opensWithSign)
  || (WORDS.test(cells[0].replace(/~~.*?~~/g, '')) && cells.some((cell, i) => i > 0 && WORDS.test(cell)) && lastSign(status) !== '❌');
function batchesBySign(lines) {
  const batches = [], boxes = [];
  let table = null; // the rows of the table being read, null outside one
  const tableEnds = () => {
    const rows = table ?? [];
    table = null;
    // One row at a time: all the cells of a long table are more arguments than one call can take.
    const column = rows.reduce((last, { cells, known }) => (known ? Math.max(last, cells.findLastIndex(opensWithSign)) : last), 0);
    for (const { cells, codes } of column ? rows : []) {
      const status = cells[column] ?? '';
      if (!codes && !isBatchToo(cells, status)) continue;
      const said = [status, ...cells.filter(opensWithSign)].map(signSays), all = (what) => said.every((x) => x === what);
      for (const code of codes ?? [cells.find(Boolean)]) batches.push({ code, done: all('done'), ...(all('dropped') && { dropped: true }) });
    }
  };
  for (const { line: raw, fenced } of lines) {
    const line = fenced ? '' : raw.replace(/^>\s?/, '').trim();
    if (line.startsWith('|')) { // also inside a quote and in bold; a bar written \| is part of its cell
      const cells = line.replace(/^\||(?<!\\)\|$/g, '').split(/(?<!\\)\|/).map((cell) => cell.replace(/\*/g, '').trim());
      const names = cells[0].split('/').map((name) => name.trim()), known = names.every((name) => ROW_CODE.test(name));
      const row = { cells, known, codes: names.every((name) => ROW_CODE.test(name) || OTHER_CODE.test(name)) ? names : null };
      if (cells.every((cell) => /^:?-+:?$/.test(cell))) table = []; // the rows above this line are the table's headings
      else if (table) table.push(row);
      else table = row.codes || cells.some(opensWithSign) ? [row] : []; // and so is a first line with neither a code nor a sign
      continue;
    }
    tableEnds();
    const box = BOX.exec(line);
    if (box) boxes.push({ code: box[2], done: box[1] !== ' ' });
  }
  tableEnds();
  return [...batches, ...boxes];
}
// How a plan without the header closed itself in words until 0.39.10, which also read the Italian ones: what that version
// said of it, in the fields of planStatus, or null when it did not close it, or closed it by the signs it read, which
// would have been enough. `sentence` is the words, which are data and stay as written; null when they are in the rows of
// its table, whose count is then the reason (see buildProject). It is here only so that work finished before the
// upgrade does not come back because a rule changed (see wordsUntil in STATE_MIGRATIONS); nothing else may ask it, and it
// goes once no version before 0.40.0 is in use.
function closedInWords(txt) {
  const lines = txt.split('\n'), first = lines.findIndex((r, i) => i > 0 && r.startsWith('## '));
  const zone = lines.slice(0, first === -1 ? 40 : first).join('\n') + '\n' + (txt.match(/^## 0\. Stato\n([\s\S]*?)(?=^## |(?![\s\S]))/m)?.[1] || '');
  const [sentence] = zone.match(/Stato[^\n:]{0,30}:[\s*✅]*(?:PIANO\s+)?(?:FINITO|CONCLUSO|IMPLEMENTATO|chiuso il)\b/i)
    ?? zone.match(/\bpiano\s+(?:chiuso|concluso|finito)\b/i) ?? [null];
  const rows = [...zone.matchAll(/^>?\s*\|\s*\**([A-Z][\w-]*(?:\s*\/\s*[A-Z][\w-]*)*)\**\s*\|[^|\n]*\|\s*([^|\n]*?)\s*\|?\s*$/gm)]
    .filter(([, codes, status]) => !/^lotto$/i.test(codes) && !status.includes('⛔'))
    .flatMap(([, codes, status]) => codes.split('/').map(() => status.replace(/\*/g, '').trim()));
  const boxes = [...zone.matchAll(/^>?\s*- \[( |x)\] .*?\bLotto \d+[a-z]?\b/gm)].map(([, tick]) => tick === 'x');
  const signed = (status) => status.startsWith('✅') || (!/\b(?:in corso|pianificat\w*|da fare|non fatto)\b/i.test(status) && status.includes('✅'));
  const bySigns = [...rows.map(signed), ...boxes], done = [...rows.map((status) => signed(status) || /^(?:\w+\s+)?fatto\b/i.test(status)), ...boxes];
  const closed = (batches) => batches.length > 0 && batches.every(Boolean);
  if (closed(bySigns) || !(sentence || closed(done))) return null;
  return { finished: true, sentence: sentence && sentence.replace(/[*✅]/g, '').replace(/\s+/g, ' ').trim(),
    done: done.filter(Boolean).length, total: done.length, next: null, noBatches: null };
}
// A plan with the method's header (a `---` block at the very top whose first key is `format:`) says there whether it
// is finished. It is read by readHeader, the checker's own reader, which checks the form of the header and not its
// values: a header whose form is wrong does not read, and is not finished and counts no batches, since its list of
// batches leaves out every line in error and a count would be wrong. A header that reads is judged by its values as
// written, even one the plan check refuses for a value (a status the method does not know is no closing status, and
// such a batch is not done), so that the board never waits for the rest of the plan to pass the check. The plan is
// finished when its status is done or dropped (closedAs), whatever its batches say; its batches count by their own
// statuses, the dropped ones left out as the ⛔ rows of a table are.
// `open` feeds the check for batches a commit closed and the plan still leaves open (see lateBatches): the codes of the
// batches neither done nor dropped of a plan with a header, still open itself. A finished plan has nothing left to close,
// and a plan without the header has no id a commit can name.
// `next` is the batch the board's large card names after the plan's bar, { code, title }, or null: of a plan still open,
// the first batch doing, else the first to do, in the header's order; of a plan without the header, the first its signs
// leave open, with no title, since a table's middle column says what a batch does in words of any length.
// `noBatches` says why a plan counts no batch, for the large card, which would otherwise say the same of all three
// (R-55 K1): 'unread' when its batches could not be read (a header in error, or no signs found), 'dropped' when
// every batch it lists was dropped, 'none' when its header reads and lists none yet; null when it counts some.
// `batches` are all of them by name, for the panel of the window: { code, title, status, waitingFor }, in the
// header's order, a dropped one too, a batch without a status being to do; waitingFor is what the batch awaits from
// the person, as its header says (`waiting_for`), or null: a dropped batch and a finished plan await nothing. batches
// is null for a plan whose batches have no name here, one without the header or with a header in error. `phases` are the parts its
// header divides them in, { code, title }, in its order, and a batch's `phase` is the code of its own, or null.
const WAITING_MAX = 200; // characters of what a batch waits for, as the plan's checker allows
const CLOSED_AS = { done: 'plan.headerDone', dropped: 'plan.headerDropped' }; // the reason shown for each (buildProject)
function headerStatus({ fields, batches, phases }, errors) {
  if (errors.length) return { finished: false, closedAs: null, header: true, done: 0, total: 0, open: [], next: null, noBatches: 'unread', batches: null, phases: [] };
  const closedAs = ['done', 'dropped'].includes(fields.status) ? fields.status : null;
  const counted = batches.filter((b) => b.status !== 'dropped');
  const toDo = closedAs ? [] : counted.filter((b) => b.status === undefined || b.status === 'todo');
  const named = (b) => typeof b.code === 'string';
  const nameOf = (b) => (typeof b.title === 'string' ? shorten(b.title, ENTRY_TITLE_MAX) : null);
  const next = closedAs ? null : counted.find((b) => b.status === 'doing' && named(b)) || toDo.find(named);
  return { finished: Boolean(closedAs), closedAs, header: true,
    done: counted.filter((b) => b.status === 'done').length, total: counted.length,
    open: closedAs ? [] : counted.filter((b) => b.status !== 'done' && named(b)).map((b) => b.code),
    next: next ? { code: next.code, title: nameOf(next) } : null,
    noBatches: counted.length ? null : batches.length ? 'dropped' : 'none',
    phases: phases.map(({ code, title }) => ({ code, title: shorten(String(title), ENTRY_TITLE_MAX) })),
    batches: batches.map((b) => ({ code: named(b) ? b.code : null, title: nameOf(b), status: b.status ?? 'todo', phase: phases.some((x) => x.code === b.phase) ? b.phase : null,
      waitingFor: !closedAs && b.status !== 'dropped' && typeof b.waiting_for === 'string' && shorten(b.waiting_for.trim(), WAITING_MAX) || null })) };
}
// Whether a plan still open has only to be said done: its batches are all closed. One with none yet has nothing closed.
const allClosed = ({ finished, batches }) => !finished && batches?.length > 0 && batches.every((b) => ['done', 'dropped'].includes(b.status));
// The digest of a batch as the page shows it, its name, its status and what it waits for, which a click on it sends back.
const batchPrint = ({ code, title, status, waitingFor }) => digestOf(JSON.stringify([code, title, status, waitingFor]));
function planStatus(txt, lines, { header, errors }) {
  if (header) return headerStatus(header, errors);
  const rows = batchesBySign(statusZone(lines)), batches = rows.filter((b) => !b.dropped);
  const done = batches.filter((b) => b.done).length, next = batches.find((b) => !b.done), finished = batches.length > 0 && !next;
  return {
    finished, closedAs: null, header: false, closedInWords: finished ? null : closedInWords(txt),
    done, total: batches.length, open: [],
    next: next ? { code: shorten(next.code, ENTRY_TITLE_MAX), title: null } : null, // a name of any length, see isBatchToo
    // Without the header nothing tells a plan with no batches yet from one that says them without signs.
    noBatches: batches.length ? null : rows.length ? 'dropped' : 'unread',
    batches: null,
  };
}

// ---------- plans already read: a plan file is read again only when it changes ----------

// A task needs only a few fields from its plan, while plans grow to a megabyte and more: reading them all whole at
// each refresh of the page, and at each brief, would cost more every month. So those fields are kept, by the plan's
// real path (the one planInside let through), with the size and times of the file they came from; of its text, only the
// prompt of its next step.
// They are saved on disk too, because the brief is a new process at each session and would start from nothing.
let planCache = {};
try {
  const saved = JSON.parse(fs.readFileSync(PLANS_FILE, 'utf8'));
  if (saved.version === PLANS_VERSION && saved.plans && typeof saved.plans === 'object') planCache = saved.plans;
} catch { /* first run */ }
let plansChanged = false;

// The text of a plan below the block between two `---` at its top. The method's header closes where readHeader finds it,
// and one that does not close has nothing below it. Another tool's block, as GSD's `phase: …`, is known as readHeader
// knows the method's, by a key on its first line that is neither blank nor a comment: two `---` around words are two
// rules, and the title can stand between them. One that does not close is no block.
function belowTop(txt, header) {
  const lines = txt.split('\n'), isRule = (line) => /^---\s*$/.test(line);
  if (header) return header.end ? lines.slice(header.end).join('\n') : '';
  const first = lines.findIndex((line, i) => i > 0 && !/^\s*(#|$)/.test(line));
  if (!isRule(lines[0]) || !/^[\w-]+:(\s|$)/.test(lines[first] ?? '')) return txt;
  return lines.slice(lines.findIndex((line, i) => i > first && isRule(line)) + 1).join('\n'); // not found, -1: all of it
}

// What a plan says about itself: its status (none for an empty file) and its title, the first "# " heading with text on
// its line (see SPACE: a bare "#" does not take the line below). A "# …" line can also be a comment, which is no title:
// so it is looked for below the block at the top (see belowTop) and outside the blocks of code (see markdownLines), and
// so are the signs of a plan without the header, which in an example say nothing of its batches (see statusZone). And
// its id, the one the step marks name it by (see linkOf), which is the plan's identity whatever its file is called
// (see plansOf): only one a mark can carry, else null, as for a plan without the header. The id and the title, which
// names its task, count also when another line of the header is in error: at a slip there the task would lose the
// person's choices and change name (B132); so do its area and the branch it is carried out on. From a header that reads also the
// day it was written and the prompt of its next step (see stepOf).
const PLAN_TITLE = new RegExp(String.raw`^#${SPACE}+(\S.*)$`, 'm');
function analyzePlan(txt) {
  const read = readHeader(txt);
  const lines = markdownLines(belowTop(txt, read.header));
  const prose = lines.filter((l) => !l.fenced).map((l) => l.line).join('\n');
  const { id, title, created, area, branch, done_when: doneWhen } = read.header?.fields ?? {}; // a value can be a list, which is none of these
  return { plan: txt ? planStatus(txt, lines, read) : null, subtitle: prose.match(PLAN_TITLE)?.[1].trim() || null,
    id: typeof id === 'string' && PLAN_ID_ALONE.test(id) ? id : null,
    title: typeof title === 'string' && title.trim() ? shorten(title.trim(), ENTRY_TITLE_MAX) : null,
    area: typeof area === 'string' ? area : null, branch: typeof branch === 'string' ? branch : null,
    created: !read.errors.length && isDay(created) ? created : null, doneWhen: !read.errors.length && typeof doneWhen === 'string' ? doneWhen : null, step: read.errors.length || !read.header ? null : stepOf(lines, read.header) };
}

// The next step of a plan with the method's header, { prompt, code, title }, or null: the one ```text block of its only
// section `## Next step`, wherever that is in the file, whose last line is the mark of a batch of this plan still open
// (see linkOf), with that batch's title. The other lines are free: the method's checker says which ones a prompt should
// have (readStep in plugin/method/format.mjs), and a prompt written otherwise still starts the batch. One longer than a
// restart prompt can be is none (RESTART_MAX), nor is one of a plan its header has closed.
function stepOf(lines, { fields, batches }) {
  if (['done', 'dropped'].includes(fields.status)) return null;
  const headings = lines.flatMap((l, i) => (headingOf(l)?.level === 2 ? [[i, headingOf(l).text]] : []));
  const sections = headings.filter(([, text]) => text === 'Next step');
  if (sections.length !== 1) return null;
  const from = sections[0][0], section = lines.slice(from, sectionEnd(lines, from, 2));
  const opens = section.flatMap((l, i) => (l.opens === 'text' ? [i] : []));
  const close = opens.length === 1 ? section.findIndex((l, i) => i > opens[0] && l.closes) : -1;
  if (close === -1) return null;
  const prompt = section.slice(opens[0] + 1, close).map((l) => l.line).join('\n').trim();
  const mark = prompt.slice(prompt.lastIndexOf('\n') + 1), code = LINK_MARK.exec(mark)?.[7];
  const batch = linkOf(mark) === 'step:' + fields.id && batches.find((x) => x.code === code);
  if (!batch || batch.status === 'done' || batch.status === 'dropped' || Buffer.byteLength(prompt, 'utf8') > RESTART_MAX) return null;
  return { prompt, code, title: typeof batch.title === 'string' ? shorten(batch.title, ENTRY_TITLE_MAX) : null };
}

// The analysis of the plan at a real path already checked, or null if it is not a file that can be read.
// The file is looked at before it is read: if it changes in between, the times kept are older than the text and the
// next look reads it again, never the other way round. ctime moves at any write or rename, even one that puts the
// old mtime back, and at a change of permissions.
async function planAnalysis(real) {
  const st = await fsp.stat(real).catch(() => null);
  if (!st?.isFile()) return null;
  const hit = planCache[real];
  if (hit?.analysis && hit.size === st.size && hit.mtimeMs === st.mtimeMs && hit.ctimeMs === st.ctimeMs) return hit.analysis;
  const text = await fsp.readFile(real, 'utf8').catch(() => null);
  if (text == null) return null;
  planCache[real] = { size: st.size, mtimeMs: st.mtimeMs, ctimeMs: st.ctimeMs, analysis: analyzePlan(text) };
  plansChanged = true;
  return planCache[real].analysis;
}

// Written once per build, only when something changed. The page's build sees every followed project, so it also lets
// go of the plans it no longer chose: deleted, in a worktree that is gone, of a project no longer followed. The brief
// sees one project and lets go of nothing. Like the conversations' cache it only saves time: one the disk refuses
// stays in memory and is tried again at the next build.
async function savePlans(used = null) {
  if (used) for (const k of Object.keys(planCache)) if (!used.has(k)) { delete planCache[k]; plansChanged = true; }
  if (!plansChanged) return;
  plansChanged = false;
  await writeJson(PLANS_FILE, { version: PLANS_VERSION, plans: planCache }, 0).catch(() => { plansChanged = true; });
}

// ---------- the bug register and the proposals file at a project's root ----------

// A project keeps its bugs in BUGS.md and its proposals in PROPOSALS.md, at its root, or in the files it names, even more than
// one of each (see registerFilesOf), in the forms the method gives them:
// the bugs with the index `## Open` at the top, a table of one row per open bug; the proposals as `### <n>. <title>`
// (or `### P<n> — <title>`) entries under `## To build` and `## To verify`. The page gets the rows of these indexes, by
// project, and never the texts of the entries, which a panel asks for when it opens (see entryOf). The files are
// written in the repository by people and models: what they say is data, shown and never run. How a line of them is read, and
// what is wrong in it, is in plugin/method/registers.mjs, which the plugin's check after every edit uses too.
const ENTRY_TEXT_MAX = 32 * 1024; // characters of an entry's text sent to its panel
const isCut = (text) => [...text].length > ENTRY_TEXT_MAX;
// The hidden line a quick note leaves in the entry it became, `<!-- zordon-cc: note a1b2c3d4 -->`, with the id of the
// note's manual task: the conversation that registers the note writes it, as its start prompt asks (see noteLabel), and
// the page's server ties that task to the entry the first time it reads it (see tieEntries). Only a line that is the
// label and nothing else, outside fenced blocks, where it would be an example.
const NOTE_LABEL = new RegExp(String.raw`^${SPACE}*<!--${SPACE}*${MARK_NAME}:${SPACE}*note${SPACE}+([a-f0-9]{8})${SPACE}*-->${SPACE}*$`);
const noteLabel = (id) => `<!-- ${MARK_NAMES[0]}: note ${id} -->`;
// The ids the labels of an entry's lines name, each once.
const labelsIn = (lines) => [...new Set(lines.flatMap((l) => (l.fenced ? [] : [NOTE_LABEL.exec(l.line)?.[1]]).filter(Boolean)))];

const REGISTER_TRIES = 3; // readings of a register that changes while it is read, before it counts as unreadable

// The text of a register, or why there is none: { state: 'ok', real, st, text } or { state }, where the state is
// missing (no such file, or a link to nothing), outside (a link that leads out of the project, see planInside),
// unreadable (not a regular file, one that cannot be read, or one that kept changing while it was read) or tooBig
// (above REGISTER_MAX). `known(real, st)` gives what was kept of a file with those times, which spares the reading:
// { state: 'ok', real, st, known }. A register that changed during one reading is read again from the start, up to
// REGISTER_TRIES times: the second reading finds the new state of the files, and says why when it is not readable. The same
// reading serves any file of the project, as a review's verdict (see roundOf).
async function stableText(root, file, known = () => null) {
  for (let tries = 0; tries < REGISTER_TRIES; tries++) {
    const got = await undisturbed(() => registerReading(root, file, known));
    if (got.state !== 'changed') return got;
  }
  return { state: 'unreadable' };
}
// How many times Zordon has taken a file away from its name to put another there (see swap), and what `look()` finds with none in
// the meantime: one that met that instant would say that the file is not there. Nothing is waited for here, since the instant
// is over before anything else runs.
let timesTaken = 0;
async function undisturbed(look) {
  for (;;) {
    const before = timesTaken, found = await look();
    if (timesTaken === before) return found;
  }
}

// What `read()` gives once the server's own folder is `dir`, when that folder, as the system itself sees it, lies inside
// `root` (a real path); null when it lies outside. Each step that looks a path up starts again from its first folder,
// so a folder swapped for a link out of root and back between two steps would let each answer describe a different
// place (R-56 A1). Here the folder is entered once: the system then says where the folder entered really is
// (process.cwd(), which on macOS and Linux asks the system, not the path given), and read() looks names up inside that
// folder. read() must not wait: no other request runs while the server's own folder is changed, and the folder is put
// back before anything else runs. Windows gives back the path it was given, so there the answer is only by the path's
// name. The errors of entering and of read() reach the caller.
function insideFolder(root, dir, read) {
  let back;
  try { back = process.cwd(); } catch { back = ROOT; } // a folder the server started in, since removed
  try {
    process.chdir(dir);
    const rel = path.relative(root, process.cwd());
    return leadsOut(rel) ? null : read();
  } finally {
    try { process.chdir(back); } catch { process.chdir(ROOT); }
  }
}

// Whether the file opened, with the device and inode `st`, lies inside `root` now (a project, or Codex's sessions
// folder): whether the folder of its path is inside root as the system itself sees it (see insideFolder), and holds,
// under the file's name, that same file and not a link. Windows gives back the path it was given, so there the old check stays: the path, looked up
// again, leads inside to that same file.
async function openedInside(root, real, st) {
  if (process.platform === 'win32') {
    const there = await planInside(root, real) === real && await fsp.stat(real).catch(() => null);
    return Boolean(there) && there.dev === st.dev && there.ino === st.ino;
  }
  try {
    return insideFolder(root, path.dirname(real), () => {
      const named = fs.lstatSync(path.basename(real));
      return named.dev === st.dev && named.ino === st.ino;
    }) === true;
  } catch {
    return false;
  }
}

// One reading of a register, which gives { state: 'changed' } when the files moved under it. The file is opened
// without waiting, so that a pipe given its name cannot hold the server. Only what was opened counts: once it is open,
// the file opened must lie inside the project (see openedInside), since a link put in place of the file, or of a
// folder on its way, between the first check and the opening would make the bytes come from elsewhere. The bytes are
// kept only if the file has the same size and times after the reading as before: a register written while it is read
// is never taken as its first part, which would drop the entries after the cut, nor as a mix of two versions.
async function registerReading(root, file, known) {
  const real = await planInside(root, file);
  if (!real) return { state: await isFree(root, file) ? 'missing' : await fsp.stat(file).then(() => 'outside', () => 'unreadable') };
  const fh = await fsp.open(real, fs.constants.O_RDONLY | (fs.constants.O_NONBLOCK ?? 0)).catch(() => null);
  if (!fh) return { state: 'unreadable' };
  try {
    const st = await fh.stat();
    if (!await openedInside(root, real, st)) return { state: 'changed' };
    if (!st.isFile()) return { state: 'unreadable' };
    if (st.size > REGISTER_MAX) return { state: 'tooBig' };
    const kept = known(real, st);
    if (kept) return { state: 'ok', real, st, known: kept };
    const buffer = Buffer.alloc(st.size);
    let length = 0;
    for (let n; length < buffer.length && (n = (await fh.read(buffer, length, buffer.length - length, length)).bytesRead); length += n);
    if (!sameFile(st, await fh.stat())) return { state: 'changed' };
    return { state: 'ok', real, st, bytes: buffer.subarray(0, length), text: buffer.subarray(0, length).toString('utf8').replace(/^﻿/, '') };
  } catch {
    return { state: 'unreadable' };
  } finally { await fh.close().catch(() => {}); }
}

// The list a map holds at a key, made the first time. A claim is added to it in place: copying the list at each claim
// would cost the square of their number when many entries claim the same number, label or chain (R-55 G1).
const listAt = (map, key) => map.get(key) ?? map.set(key, []).get(key);
// Rows that share a number are all marked, those of two files of one kind too, whose numbers are one series: which is the entry
// cannot be told until a file is fixed.
function markDuplicates(rows) {
  const count = new Map();
  for (const r of rows) if (r.number !== null) count.set(r.number, (count.get(r.number) || 0) + 1);
  for (const r of rows) if (count.get(r.number) > 1) r.duplicate = true;
  return rows;
}

// The open bugs of a register: the table under `## Open`, its header `| # | what | found | status |` and its rows up to
// the first line that is no row, each with `labels` when its entry `## B<n> — …` holds those of quick notes (see
// NOTE_LABEL). `## Closed` is not read. A register without `## Open`, or whose `## Open` has no such table, is
// malformed; one whose table has no rows is a register with no open bug.
function readBugs(text) {
  const lines = markdownLines(text), { problem, rows: found } = openTable(lines);
  if (problem) return { state: 'malformed', problem };
  const rows = found.map(bugRow);
  // The labels of quick notes are in the entries, each under its `## B<n> — …`, which a table row cannot hold.
  const labels = new Map(); // number -> the ids its entry's labels name
  lines.forEach((l, at) => {
    const n = headingOf(l)?.level === 2 && ENTRY_HEADING.bug.exec(headingOf(l).text);
    if (n) { const ids = listAt(labels, Number(n[1])); for (const id of labelsIn(lines.slice(at + 1, sectionEnd(lines, at, 2)))) ids.push(id); }
  });
  for (const r of rows) {
    const ids = [...new Set(labels.get(r.number) || [])];
    if (ids.length) r.labels = ids;
  }
  return { state: 'ok', rows: markDuplicates(rows) };
}
// The table of the open bugs (see tableUnder), or { problem } with the name the page has for it.
function openTable(lines) {
  const table = tableUnder(lines, 'Open');
  return table.problem === 'noSection' ? { problem: 'noOpen' } : table;
}

// The proposals of a file: the `###` entries under `## To build` and `## To verify`, in the file's order, as { number,
// title, section (build or verify), ownPrompt, promptProblem }, with `chain`, the key of the chain its own prompt ends
// with, when it has one (see tieEntries), `labels`, the ids of the quick notes it was registered from (see NOTE_LABEL),
// when it has any, `toAssess` while it is still as the page wrote it, and with `withText`, the entry's text and its own prompt too. Both heading forms are read,
// `### 29. Title` and `### P29 — Title`; any other heading there is a row that cannot be read (problem: heading). A file
// with neither section is malformed.
// So is one with a single section and no proposal in it: a list of the person's own can have that title too.
function readProposals(text, withText = false) {
  const lines = markdownLines(text), { entries, sections } = proposalsIn(lines);
  const rows = entries.map(({ at: i, end, number, title, section }) => {
    const step = ownPrompt(lines.slice(i + 1, end), linkOf), labels = labelsIn(lines.slice(i + 1, end));
    return { number, title: shownTitle(title), section, ...(withText && { at: i }), ownPrompt: Boolean(step.prompt),
      promptProblem: step.problem, ...(step.chain && { chain: step.chain }), ...(labels.length && { labels }), ...(number === null ? { problem: 'heading' } : section === 'build' && asWritten(lines, i, end, title) && { toAssess: true }),
      ...(withText && { text: lines.slice(i, end).map((l) => l.line).join('\n').trim(), prompt: step.prompt }) };
  });
  return sections.size === PROPOSAL_SECTIONS.size || rows.length ? { state: 'ok', rows: markDuplicates(rows) } : { state: 'malformed', problem: 'noSections' };
}
// ---------- the entries Zordon writes in a register ----------

// A bug the person has only written down has no severity: nobody has judged it, and one put here would say the contrary (see bugRow).
const NEW_BUG = '**TO INVESTIGATE**';
// What the page writes under the heading of a proposal: its title again, as what it is, and that the rest is still to say.
const proposalBody = (lang, title, label) => ['', ...(label ? [label, ''] : []), `**What:** ${title}`, '', `**Why:** ${lang.t('files.newProposalWhy')}`];
// Whether the proposal whose heading is at line `at`, and whose section ends at `end`, is still as the page wrote it, in any language.
function asWritten(lines, at, end, title) {
  const said = lines.slice(at + 1, lastLine(lines, at, end) + 1).map((l) => l.line), label = said.find((line) => NOTE_LABEL.test(line));
  return Object.values(LANGUAGES).some((lang) => proposalBody(lang, title, label).join('\n') === said.join('\n'));
}
// The register's text with new entries, each { number, title, date, label }, in the form its own header gives: a bug with a
// row in the table of the open ones and an entry at the end of the file, a proposal at the end of `## To build`, its
// heading as those already there. What the person wrote is said whole and nothing is guessed: what is not known yet is
// said so, for whoever takes the entry on. label, when given, ties it to the note it was (see NOTE_LABEL). Null when the
// file has no place for them. Every other line stays as it is, with its own ending.
function withEntries(lang, text, kind, entries) {
  const lines = markdownLines(text), raw = text.split('\n'), end = text.includes('\r\n') ? '\r' : '';
  const put = (at, added) => { raw.splice(at, 0, ...added.map((line) => line + end)); };
  if (kind === 'bug') {
    const table = openTable(lines);
    if (table.problem) return null;
    while (raw.length && !raw.at(-1).trim()) raw.pop();
    put(raw.length, entries.flatMap(({ number, title, date, label }) => ['', `## B${number} — ${title} — ${NEW_BUG}`, '', ...(label ? [label, ''] : []),
      `**Found on** ${date}`, '', `**What I saw.** ${title}`, '', `**Where.** ${lang.t('files.newBugWhere')}`, '', `**Pre-existing:** ${lang.t('files.newBugBefore')}`]));
    put(table.end, entries.map(({ number, title, date }) => `| B${number} | ${title.replaceAll('|', '\\|')} | ${date} | ${NEW_BUG} |`));
    return raw.join('\n') + '\n';
  }
  const from = lines.findIndex((l) => { const h = headingOf(l); return h?.level === 2 && PROPOSAL_SECTIONS.get(h.text) === 'build'; });
  if (from === -1) return null;
  const at = lastLine(lines, from, sectionEnd(lines, from, 2)) + 1;
  const dotted = /^\d/.test(lines.findLast((l) => headingOf(l)?.level === 3 && ENTRY_HEADING.proposal.test(headingOf(l).text))?.line.replace(/^[ \t#]+/, '') ?? '');
  put(at, entries.flatMap(({ number, title, label }) => ['', `### ${dotted ? `${number}.` : `P${number} —`} ${title}`, ...proposalBody(lang, title, label)]));
  return raw.join('\n');
}
// The last line of a section that says something, from its heading to the line before `end`: the empty lines at its end, and
// a rule drawn there, set it apart from the next one.
function lastLine(lines, from, end) {
  let at = end - 1;
  while (at > from && !lines[at].line.trim()) at--;
  if (at > from && !lines[at].fenced && /^ {0,3}(-[ \t]*){3,}$/.test(lines[at].line)) for (at--; at > from && !lines[at].line.trim();) at--;
  return at;
}
// The proposals' text with one of them named otherwise, or taken away whole (title null). at: the line of its heading.
function withProposal(text, at, title) {
  const raw = text.split('\n'), lines = markdownLines(text);
  let to = lastLine(lines, at, sectionEnd(lines, at, 3)) + 1;
  if (title === null) {
    while (to < raw.length && !raw[to].trim()) to++; // the empty lines before it stay, for what comes next
    raw.splice(at, to - at);
  } else {
    const [, name, before, end] = /^( {0,3}###[ \t]+(?:\d+\.|P\d+[ \t]+—)[ \t]+)(.*?)(\r?)$/.exec(raw[at]), old = before.trimEnd();
    raw[at] = name + title + end;
    // One still as the page wrote it, in any language, says its title again: that is put right with it. In any other, a line with
    // those same words is its author's, or an example.
    if (asWritten(lines, at, sectionEnd(lines, at, 3), old)) raw[lines.findIndex((l, i) => i > at && l.line === `**What:** ${old}`)] = `**What:** ${title}${end}`;
  }
  return raw.join('\n');
}

// What was kept of each register read, by kind and real path, with the identity and times of the file it came from,
// as the plans are (see planAnalysis): its rows or its problem, never its text. Only in memory: the brief shows no
// register, and reading one again costs one parse. A review's verdict is kept here too, as the kind `verdict` (see
// roundOf), and let go with the registers no build read.
const registerCache = new Map();
const sameFile = (kept, st) => kept.size === st.size && kept.mtimeMs === st.mtimeMs && kept.ctimeMs === st.ctimeMs
  && kept.ino === st.ino && kept.dev === st.dev;

// One file of the registers of a project, as the page shows it: { file, state, rows } when it reads, an empty list for
// a valid register with no entry; { file, state, problem } for a malformed one; { file, state } otherwise. fresh: nothing was ever
// noted there, as far as the file and Zordon know, so the person may be keeping theirs elsewhere. `used`
// collects what the cache keeps. The rows are copies, which a build tells about their tasks (see tieEntries) without
// touching what the cache keeps.
async function readRegister(root, file, kind, used) {
  if (!root) return { file, state: 'missing' };
  const parse = kind === 'bug' ? readBugs : readProposals;
  const got = await stableText(root, path.join(root, file), (real, st) => {
    const kept = registerCache.get(`${kind}\n${real}`);
    return kept && sameFile(kept, st) ? kept.register : null;
  });
  if (got.state !== 'ok') return { file, state: got.state, ...(got.state === 'missing' && { fresh: true }) };
  const key = `${kind}\n${got.real}`;
  used?.add(key);
  const register = got.known ?? parse(got.text);
  if (!got.known && register.state === 'ok' && !register.rows.length && !highestNumber(got.text, kind)) register.fresh = true;
  if (!got.known) {
    const { size, mtimeMs, ctimeMs, ino, dev } = got.st;
    registerCache.set(key, { size, mtimeMs, ctimeMs, ino, dev, register });
  }
  const { fresh, ...read } = register;
  return { file, ...read, ...(fresh && !writes.numbers[got.real] && { fresh }), ...(register.rows && { rows: register.rows.map((r) => ({ ...r })) }) };
}
// The files of one kind as the one column the page shows. A single file is as readRegister gives it. Of more, the entries are
// together, each with `file`, the one it is in, and `in`, what the page calls it; `files` are the files, { file, name, state, problem };
// and the column reads as long as one of them does: `file` and `state` are then of one that does not, only where none does.
function oneColumn(files) {
  if (files.length === 1) { const [{ area, name, ...register }] = files; return register; }
  const bad = files.find((f) => f.state === 'malformed') ?? files.find((f) => f.state !== 'missing'), reads = files.some((f) => f.state === 'ok');
  return { ...(reads ? { file: files.map((f) => f.file).join(', '), state: 'ok' } : { file: (bad ?? files[0]).file, state: (bad ?? files[0]).state, ...(bad?.problem && { problem: bad.problem }) }),
    ...(reads && { rows: markDuplicates(files.flatMap((f) => (f.rows ?? []).map((r) => ({ ...r, file: f.file, in: f.name })))) }),
    ...(files.every((f) => f.fresh) && { fresh: true }), files: files.map(({ file, name, state, problem }) => ({ file, name, state, ...(problem && { problem }) })) };
}
// The registers of a project, where they are (places, see registerFilesOf), and the reading they come from: { root, stamps }, with each
// file's stamp (see fileStamp) taken before it is read. A file whose stamp is the same later has not been written since, so it
// still says what this reading found: a tie found here is saved only then (see writeTies).
async function registersOf(project, used) {
  const root = await fsp.realpath(project.path).catch(() => null), places = await registerFilesOf(project);
  const registers = {}, stamps = new Map();
  for (const [kind, all] of Object.entries(places)) {
    const files = [];
    for (const place of all) {
      if (root) stamps.set(path.join(root, place.file), await fileStamp(path.join(root, place.file)));
      files.push({ ...place, ...await readRegister(root, place.file, kind, used) });
    }
    registers[kind] = oneColumn(files);
  }
  return { registers, places, reading: { root, stamps } };
}
// Where the entry with a number is, read now and never from the cache: the file that has it, { root, file, name, got, state,
// rows, problem }, with `got` as stableText gives it and the rest as its reader does, their texts too; or, where none has it, one that
// cannot be read and might, else the first that reads. shared: the files that have it, when they are more than one: which entry
// the number names cannot be told. more: whether the project has more than one file of the kind.
async function entryPlace(project, kind, number) {
  const root = await fsp.realpath(project.path).catch(() => null), places = (await registerFilesOf(project))[kind], all = [];
  for (const place of places) {
    const got = root ? await stableText(root, path.join(root, place.file)) : { state: 'missing' };
    all.push({ root, ...place, got, ...(got.state !== 'ok' ? { state: got.state } : kind === 'bug' ? readBugs(got.text) : readProposals(got.text, true)) });
  }
  const having = all.filter((f) => f.rows?.some((r) => r.number === number)), unread = (f) => !['ok', 'missing'].includes(f.state);
  return { ...(having[0] ?? all.find(unread) ?? all.find((f) => f.state === 'ok') ?? all[0]), shared: having.length > 1 ? having.map((f) => f.file) : null, more: all.length > 1 };
}
// What a file is at a moment, its identity and times as sameFile compares them, or null when there is none to read:
// every write changes its size or its times, the change time included, which no program can set back.
const fileStamp = (file) => fsp.stat(file).then(({ size, mtimeMs, ctimeMs, ino, dev }) => ({ size, mtimeMs, ctimeMs, ino, dev }), () => null);
const sameStamp = (a, b) => (a && b ? sameFile(a, b) : a === b);
// The page's build sees every followed project, so it lets go of the registers it did not read.
function keepRegisters(used) {
  for (const key of registerCache.keys()) if (!used.has(key)) registerCache.delete(key);
}

// ---------- the review round of a task ----------

// A review's verdict, in the form the skill `review` gives it: the line `Reply to:`, the review it answers; the line
// `Outcome:`; the batches, `## BATCH <letter> —
// <title>` in any case; their findings, `### <letter><n> — [HIGH|MEDIUM|LOW] <title>`; and the mark that settles a
// finding, a line `> ✅` or `> ❌` under it before the next heading of any level. Headings and marks inside fenced
// blocks are examples. A batch is applied when every finding in it is marked; a finding outside any batch, before the
// first, counts as a batch of one, and a batch with no finding counts for nothing.
// { reply, outcome, batches: [{ code, title, applied }] }, reply and outcome null when no line says them.
const VERDICT_BATCH = /^batch[ \t]+([A-Z]{1,3})[ \t]+[—–-][ \t]+(.+)$/i;
const VERDICT_FINDING = /^([A-Z]{1,3}\d{1,3})[ \t]+[—–-][ \t]+\[(?:HIGH|MEDIUM|LOW)\][ \t]*(.*)$/;
function readVerdict(text) {
  let reply = null, outcome = null, batch = null, finding = null;
  const batches = [];
  for (const l of markdownLines(text)) {
    const h = headingOf(l);
    if (!h) {
      if (l.fenced) continue;
      reply ??= /^Reply to:[ \t]*(R-\d+)\b/.exec(l.line)?.[1] ?? null;
      outcome ??= /^Outcome:[ \t]*(APPROVED|FINDINGS|CANCELLED)\b/.exec(l.line)?.[1] ?? null;
      if (finding && /^ {0,3}>[ \t]*[✅❌]/.test(l.line)) finding.marked = true;
      continue;
    }
    finding = null;
    if (h.level <= 2) {
      const b = h.level === 2 && VERDICT_BATCH.exec(h.text);
      batch = b ? { code: b[1], title: shownTitle(b[2]), findings: [] } : null;
      if (batch) batches.push(batch);
    } else if (h.level === 3) {
      const m = VERDICT_FINDING.exec(h.text);
      if (!m) continue;
      finding = { marked: false };
      if (batch) batch.findings.push(finding);
      else batches.push({ code: m[1], title: shownTitle(m[2]), findings: [finding] });
    }
  }
  return { reply, outcome, batches: batches.filter((b) => b.findings.length)
    .map(({ code, title, findings }) => ({ code, title, applied: findings.every((x) => x.marked) })) };
}

// What `read` finds in a file of a review, kept with the registers until the file changes; null when it cannot be read.
async function reviewText(kind, root, file, read, used) {
  const got = await stableText(root, file, (real, st) => {
    const kept = registerCache.get(`${kind}\n${real}`);
    return kept && sameFile(kept, st) ? kept.register : null;
  });
  if (got.state !== 'ok') return null;
  const key = `${kind}\n${got.real}`;
  used?.add(key);
  if (got.known) return got.known;
  const { size, mtimeMs, ctimeMs, ino, dev } = got.st, register = read(got.text);
  registerCache.set(key, { size, mtimeMs, ctimeMs, ino, dev, register });
  return register;
}
// The plan a review is about, as the line `Plan:` of its request says, in the folder the manifest names for the reviews:
// its id, or words that are none, as `none (two bugs)`; null without that line, or when the request cannot be read. ref:
// the review's number, R-7. used as in roundOf.
async function planReviewed(reviews, ref, used) {
  return (reviews && await reviewText('request', reviews.root, path.join(reviews.root, reviews.folder, `request-${ref}.md`), requestRead(Number(ref.slice(2))), used))?.Plan ?? null;
}
// What a request of review R-<n> says in its first lines, and whether its prompt to paste is written: one reading for
// everyone who asks, since the cache keeps one for each file (see reviewText).
const requestRead = (n) => (text) => { const { fields, prompt } = checkRequest(text, n).request; return { ...fields, prompt: prompt !== null }; };
// The batches of its plan a review is about, as the line `Batches:` of its request says: their codes, none without that
// line. The page shows the review under each of them.
const batchesAsked = (request) => (typeof request?.Batches === 'string' ? request.Batches.split(',').map((c) => c.trim()).filter(Boolean) : []);
// The same of the review `ref` whose answer file is `feedback`, a path from root: the request stands beside it, which is
// how the booking leaves the two. None when the request cannot be read.
// Only for the plan the request names, among `plans`, the ids the task's plan goes by and went by: a conversation of one
// plan can ask for the review of another, whose L1 is not this plan's L1 (R-88 B2). The review of another plan, or of
// none, stays with the task and names no batch of it.
async function reviewBatches(root, feedback, ref, used, plans) {
  if (!root || typeof feedback !== 'string' || !/^R-\d+$/.test(ref ?? '')) return [];
  const request = await reviewText('request', root, path.join(path.dirname(path.resolve(root, feedback)), `request-${ref}.md`), requestRead(Number(ref.slice(2))), used);
  return plans.includes(request?.Plan) ? batchesAsked(request) : [];
}

// The reviews booked and not written yet, by the id of the plan their request names, plan id -> [{ ref: R-7, batches }]: a request without the prompt to
// paste, whose answer file says nothing. That is how the booking leaves the two (see plugin/bin/method-reserve). Only from the
// number the manifest says on. A request that names no plan is of no task here. used as in roundOf.
async function reviewsInWriting(root, manifest, used) {
  const { folder, from } = manifest?.reviews ?? {}, writing = new Map();
  const names = folder ? await fsp.readdir(path.join(root, folder)).catch(() => []) : [];
  const numbers = names.flatMap((name) => { const n = Number(/^request-R-(\d+)\.md$/.exec(name)?.[1]); return n >= Number(String(from ?? 'R-0').slice(2)) ? [n] : []; }).sort((a, b) => a - b);
  for (const n of numbers) {
    const request = await reviewText('request', root, path.join(root, folder, `request-R-${n}.md`), requestRead(n), used);
    if (!request?.Plan || request.prompt || await answered(path.join(root, folder, `feedback-R-${n}.md`))) continue;
    writing.set(request.Plan, [...writing.get(request.Plan) ?? [], { ref: 'R-' + n, batches: batchesAsked(request) }]);
  }
  return writing;
}
// The review round of a task, for its bar under the plan's (B79): the one of its latest request for Codex among its
// conversations (reviewRef, reviewAt), read from the answer file that request named (reviewFile), inside the project
// as a plan is (see planInside), and by the same reading as a register, which is never the part of a file being
// written. { ref, done, total, next: { code, title }, batches: the plan's it is about (see reviewBatches) } while the verdict has findings and not every batch is applied;
// null otherwise: an approved or cancelled round, one whose findings are all marked, one still awaited, a request that
// named no answer file or none whose path can be told (see verdictOf), a conversation the summary kept without it (see SUMMARY_MIGRATIONS), an answer file of another
// review, by its name or by the review its `Reply to:` line names, or one that cannot be read. An older round never
// stands in for the latest. A request the summary kept without its time counts at the conversation's last activity, as
// a live request does (see parseSession) and marksOf reads it, so it is not taken for the oldest. `used` collects what
// the cache keeps.
async function roundOf(root, list, used, plans) {
  let latest = null;
  const at = (s) => timeOf(s.reviewAt || s.ts1);
  for (const s of list) if (s.reviewRef && (!latest || at(s) >= at(latest))) latest = s;
  const file = latest?.reviewFile;
  if (!root || typeof file !== 'string' || path.basename(file) !== `feedback-${latest.reviewRef}.md`) return null;
  const verdict = await reviewText('verdict', root, path.resolve(root, file), readVerdict, used);
  // The name alone is not enough: a verdict copied from another round keeps its own `Reply to:` line, and its findings
  // are not this round's. One that names no review cannot be told to be this round's either (R-56 D1).
  if (verdict?.reply !== latest.reviewRef) return null;
  const done = verdict.batches.filter((b) => b.applied).length, total = verdict.batches.length;
  if (verdict.outcome !== 'FINDINGS' || done === total) return null;
  const { code, title } = verdict.batches.find((b) => !b.applied);
  return { ref: latest.reviewRef, done, total, next: { code, title }, batches: await reviewBatches(root, file, latest.reviewRef, used, plans) };
}

// One entry with its text, for its panel: GET /api/entry?project=<id>&kind=bug|proposal&number=<n>. The register is
// read again, not taken from the cache, so the panel shows what the file says now. A bug is one of the open ones, with
// the text of its `## B<n> — …` section if it has one; a proposal comes with its text and its own prompt. `entry` is null
// when the number is not among them, and when two rows share it, with `duplicate`: which of them the number names cannot
// be told, so neither row's text, prompt or digest is given, which a panel would show and offer as the other's (R-55 E1).
// A field the request does not know is refused, as in the page's changes (see ACTIONS), and so is one sent twice: which
// of the two counts could not be told.
const ENTRY_QUERY = ['project', 'kind', 'number'];
async function entryOf(_, query) {
  const unknown = [...query.keys()].find((k) => !ENTRY_QUERY.includes(k) || query.getAll(k).length > 1);
  if (unknown !== undefined) refuse('refusal.unknownField', { field: unknown.slice(0, 60) });
  const project = projectOf({ config }, query.get('project'));
  const kind = readChoice(query.get('kind'), Object.keys(REGISTER_FILES), 'kind');
  const number = ENTRY_NUMBER.test(query.get('number') ?? '') ? Number(query.get('number')) : refuse('refusal.badEntry');
  const { file, got, state, rows, problem, shared } = await entryPlace(project, kind, number);
  if (state !== 'ok') return { project: project.id, kind, number, file, state, ...(problem && { problem }), entry: null };
  const row = rows.find((r) => r.number === number);
  if (row?.duplicate || shared) return { project: project.id, kind, number, file: shared?.join(', ') ?? file, state: 'ok', duplicate: true, entry: null };
  const cut = (t) => (isCut(t) ? { text: [...t].slice(0, ENTRY_TEXT_MAX).join(''), cut: true } : { text: t });
  let entry = null;
  // The digest of an own prompt's words, which the panel sends back to start it (see startEntry).
  // `print`, that of its whole text, goes back with a change of it (see editProposal).
  if (row && kind === 'proposal') entry = { ...row, ...cut(row.text), print: digestOf(row.text), ...(row.prompt && { digest: digestOf(row.prompt) }) };
  if (row && kind === 'bug') {
    const lines = markdownLines(got.text);
    const at = lines.findIndex((l) => { const h = headingOf(l); return h?.level === 2 && new RegExp(`^B${number}[ \\t]+—`).test(h.text); });
    entry = { ...row, ...(at === -1 ? { text: null } : cut(lines.slice(at, sectionEnd(lines, at, 2)).map((l) => l.line).join('\n').trim())) };
  }
  return { project: project.id, kind, number, file, state: 'ok', entry };
}

// ---------- an entry tied to its task ----------

// A bug or a proposal is started as a task, and the task's record in the state says which entry it is about with one
// field, `entry: { kind, number }`. It is written only at a start from the board (see startEntry) and when the page's
// server first sees the conversation a proposal's own prompt starts (see tieEntries): never guessed from words. It moves
// with its task when the task's key changes, as the choices do (see absorb). The entry a record names, or null for none
// and for one that does not pass, which counts as none: the task stays as it is.
function taskEntry(f) {
  const e = f?.entry;
  return isObject(e) && Object.hasOwn(REGISTER_FILES, e.kind) && Number.isInteger(e.number) && ENTRY_NUMBER.test(String(e.number))
    ? { kind: e.kind, number: e.number } : null;
}
const entryKey = (e) => `${e.kind} ${e.number}`;
// Which chain each proposal's own prompt starts: by the entry's key, that chain's key. Only where the tie is sure, as in
// tieEntries: a number no other row has, and a chain no other row claims.
function chainsOfEntries(registers) {
  const claims = new Map(); // a chain's key -> the row whose prompt ends with it, null once two do
  for (const r of registers.proposal.rows || []) if (r.chain) claims.set(r.chain, claims.has(r.chain) ? null : r);
  return new Map([...claims].filter(([, r]) => r && r.number !== null && !r.duplicate)
    .map(([chain, r]) => [entryKey({ kind: 'proposal', number: r.number }), chain]));
}
// The kind of a quick note, bug or proposal, from a manual task's record, or null for a note of Appunti and for a kind
// that does not pass, which counts as none: the task stays as it is.
const noteKind = (f) => (f?.manual && Object.hasOwn(REGISTER_FILES, f.kind) ? f.kind : null);
// Whether a manual task's record holds nothing of the person's but its title, and so can go with the proposal it is about (see
// editProposal). What may go is listed, never what must stay: a field added one day keeps the task until it is put here.
const MAY_GO = ['manual', 'created', 'kind', 'entry', 'title', 'decidedAt'];
const isTitleAlone = (f) => Object.keys(f).every((k) => MAY_GO.includes(k)) && Object.keys(f.decidedAt ?? {}).every((k) => k === 'title');

// The rows of a project's registers and its tasks, each told about the other, in place. tasks are the project's, each
// with the entry its record names (see taskEntry); chainTask gives, by a chain's key, the task of the earliest
// conversation whose first message carries that mark; ties, given by the page's server only, collects what to write.
// - A proposal's own prompt opens as it is, with no task made for it (see startEntry): the conversation it starts is the
//   first of its chain, and the task of that chain is the entry's from the first build that sees it, whether it was
//   started from the board or pasted by hand. That build shows it and hands it to ties, written once (see writeTies),
//   with its chain, so that the tie stays when the entry's prompt is rewritten later. A chain whose prompt two entries carry ties
//   nothing (the row says chainShared), nor does one whose task is already another entry's (taskTaken); an entry whose
//   number two rows share ties nothing either, as its start is refused (see startEntry).
// - Two tasks can name the same entry: it is the one with the latest conversation, and one without conversations only
//   when none has any. Only that one shows the entry (its tag); the others stay tasks of their own, without it.
// - A row whose entry's task has conversations leaves its column: `task` says which task it is now. Once that task is
//   done, the row is back, with `doneTask`, from where the person opens the finished task, or starts a new one that
//   checks first whether the entry is done (`again` in what this gives, see startPrompt and startEntry).
// - A manual task with an entry and no conversation yet is that entry's row, not a card (`row`, which the board and the
//   brief leave out, see shownTasks), as long as the row is in its file: opening VS Code and closing it without sending
//   starts nothing, and the next start uses the same task. One whose entry has left the file is a task like any other,
//   so that it stays in view. A plan left with no conversation is no row: its file is there, and so is its card.
// - A quick note is a manual task of a kind, bug or proposal (see noteKind). Its conversation registers it in the file
//   with a label that names the task (see NOTE_LABEL), and the first build that reads the label gives the task that
//   entry, handed to ties as for a chain. From then on it is the entry's task as any other: its row while no
//   conversation has touched it, as after Register all, and the entry's task once one has. A label that names no quick
//   note of the project ties nothing (the row says noteUnknown), nor does one two entries carry (noteShared), nor one
//   whose task is already another entry's (taskTaken). An entry that holds the labels of several notes, as when one
//   conversation joins two notes into one entry, ties each of them, as two tasks can name one entry. A note no entry
//   names yet, with no conversation, is a row of its column (registers[kind].notes), not a task.
// Gives, by a task's key, the entry it is tied to, saved or seen now, before the tag goes to one of the tasks that name
// it: what a task starts with (see startPrompt), since a task without the tag is still about its entry. The entry has
// `again` when one of its tasks is done and it is still in its file.
// Why a row ties nothing is in the field of what does not tie, its own prompt (promptTie) or the label of a note
// (noteTie), as both can happen to one entry (B102); `tie` keeps the last of them alone, for the page that reads one.
function tieEntries(project, registers, tasks, chainTask, ties) {
  const noPromptTie = (row, why) => { row.promptTie = row.tie = why; };
  const noNoteTie = (row, why) => { row.noteTie = row.tie = why; };
  const byKey = new Map(tasks.map((t) => [t.key, t]));
  const rowOf = new Map();
  for (const kind of Object.keys(REGISTER_FILES)) {
    for (const r of registers[kind].rows || []) if (r.number !== null && !r.duplicate) rowOf.set(entryKey({ kind, number: r.number }), r);
  }
  // Every row that claims a chain or a label is counted, those whose number cannot be read or is shared included, before
  // one claim alone can tie: a claim left out would let the other tie as if it were alone (R-55 C1, C2). Such a row ties
  // nothing itself, as its start is refused, and its row already says why.
  const alone = (r) => r.number !== null && !r.duplicate;
  const claims = new Map(); // a chain's key -> the proposals whose own prompt ends with it
  for (const r of registers.proposal.rows || []) if (r.chain) listAt(claims, r.chain).push(r);
  for (const [chain, rows] of claims) {
    // Said before any conversation exists, so that the panel explains it before the person starts one.
    if (rows.length > 1) { for (const r of rows) noPromptTie(r, 'chainShared'); continue; }
    const t = byKey.get(chainTask.get(chain));
    if (!t || !alone(rows[0])) continue;
    const wanted = { kind: 'proposal', number: rows[0].number };
    if (!t.entry) {
      t.entry = wanted;
      ties?.push({ project: project.id, grouping: groupingOf(project), key: t.key, entry: { ...wanted, chain } });
    } else if (entryKey(t.entry) !== entryKey(wanted)) noPromptTie(rows[0], 'taskTaken');
  }
  const noted = new Map(); // a manual task's key -> the entries whose labels name it, each { kind, row }
  for (const kind of Object.keys(REGISTER_FILES)) {
    for (const row of registers[kind].rows || []) for (const id of row.labels || []) listAt(noted, 'task:' + id).push({ kind, row });
  }
  for (const [key, list] of noted) {
    if (list.length > 1) { for (const { row } of list) noNoteTie(row, 'noteShared'); continue; }
    const [{ kind, row }] = list, t = byKey.get(key);
    if (!alone(row)) continue;
    const wanted = { kind, number: row.number };
    if (t?.entry) { if (entryKey(t.entry) !== entryKey(wanted)) noNoteTie(row, 'taskTaken'); continue; }
    // Only a quick note of a kind is registered with a label: one copied onto a note of Appunti, or naming a task gone,
    // ties nothing, and the note stays in Appunti. A task already tied to this entry, from a start, has nothing to say.
    if (!t?.kind) { noNoteTie(row, 'noteUnknown'); continue; }
    t.entry = wanted;
    ties?.push({ project: project.id, grouping: groupingOf(project), key: t.key, entry: wanted });
  }
  const named = new Set(tasks.filter((t) => t.entry)); // before the tag goes from the tasks that are not the entry's
  const tied = new Map([...named].map((t) => [t.key, t.entry]));
  const holders = new Map(); // an entry -> the tasks that name it
  for (const t of named) holders.set(entryKey(t.entry), [...(holders.get(entryKey(t.entry)) || []), t]);
  for (const [key, list] of holders) {
    const row = rowOf.get(key);
    const started = list.filter((t) => t.conversations > 0);
    const chosen = started.length ? started.reduce((a, b) => ((b.last || '') > (a.last || '') ? b : a)) : list[0];
    for (const t of list) {
      if (t.manual && t.conversations === 0 && row) t.row = true;
      else if (t !== chosen) t.entry = null;
    }
    if (row && chosen.conversations > 0) row[chosen.status === 'done' ? 'doneTask' : 'task'] = chosen.key;
    // A task of the entry is done and the entry is still in the file: each task of it starts by checking whether the
    // entry is done (see startPrompt), the one a start from the row makes or reuses included (R-55 I1).
    if (row && started.some((t) => t.status === 'done')) for (const t of list) tied.set(t.key, { ...tied.get(t.key), again: true });
    // Every quick note the entry holds, by its task, in the order they were written, with the person's own words from
    // the note's record: shown in the entry's panel under "Il tuo appunto". Not the task's label, which a card of Claude
    // can replace once a conversation has touched the task (R-55 L1). The page also finds through this list the panel a
    // note's address names: once Register all has made them the entry's row, a note is neither in its column nor a task
    // (R-55 F2).
    const notes = list.filter((t) => t.kind).sort((a, b) => (a.created || '').localeCompare(b.created || '') || (a.key < b.key ? -1 : 1));
    if (row && notes.length) row.notes = notes.map((t) => ({ key: t.key, title: t.noteWords }));
    // One of them would go with the entry, were it taken away (see editProposal): the page says so before it asks.
    if (row && notes.some((t) => t.row && t.titleAlone)) row.noteGoes = true;
  }
  // The notes still to register: manual tasks of a kind that no entry names and no conversation has touched, rows of
  // their column, newest first, and no tasks of the board, Today or the brief.
  for (const kind of Object.keys(REGISTER_FILES)) registers[kind].notes = [];
  for (const t of tasks) {
    if (!t.kind || named.has(t) || t.conversations > 0) continue;
    t.row = true;
    registers[t.kind].notes.push({ key: t.key, title: t.label, created: t.created });
  }
  for (const kind of Object.keys(REGISTER_FILES)) {
    registers[kind].notes.sort((a, b) => (b.created || '').localeCompare(a.created || '') || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
  }
  return tied;
}
// The tasks the board, Today and the brief show: all but those that are still their entry's row, and the notes still
// to register (see tieEntries).
const shownTasks = (tasks) => tasks.filter((t) => !t.row);

// Writes the ties the page's build found (see tieEntries), in the line of changes, as the former keys are moved (see
// moveFormerKeys): only where the project's settings are those of the build, the task's record names no entry yet, a
// manual task still exists, and all the registers are still the files the build read (see registersOf). A build is slow
// enough for another to read a register written meanwhile, where the label or the chain may now be shared, and decline
// the tie: the older build would otherwise save it after all (R-55 D1). A tie left out is found again by the next build
// if it still holds. A key that changed since keeps the tie all the same, as its record moves to the new key.
async function writeTies(ties, { config, state }) {
  const holds = new Map(); // a reading -> whether its registers are still the files it read
  const unchanged = async ({ root, stamps }) => {
    if (!root) return false;
    for (const [file, stamp] of stamps) if (!sameStamp(stamp, await fileStamp(file))) return false;
    return true;
  };
  for (const { project, grouping, reading, key, entry } of ties) {
    const p = config.projects.find((x) => x.id === project);
    const id = `${project}|${key}`, f = state.tasks[id];
    if (!p || groupingOf(p) !== grouping || (key.startsWith('task:') && !f?.manual) || taskEntry(f)) continue;
    if (!holds.has(reading)) holds.set(reading, await unchanged(reading));
    if (!holds.get(reading)) continue;
    state.tasks[id] = { ...f, entry };
  }
}

// How many files of a project are in no commit, and how many commits are not pushed. By itself `git status` also writes in the index
// what it has seen of the files, and holds it for a moment: it does not here, or a page being read could make a `git add` or a
// commit of Claude's fail. A folder with nothing saved in it yet is one line for git, however many files it holds: git is
// asked for them one by one, or a new project would count a whole folder of plans as one file (B149). Fifty thousand
// new files take git a sixth of a second and two megabytes; when the list is longer than STATUS_BYTES, the count is the
// one of the lines git gives by itself, which is lower and never higher.
const STATUS_BYTES = 16 * 1024 * 1024;
// The lines of git for a folder, each its two letters, a space and the name, and the commits to push; null in no repository.
async function healthOf(folder) {
  const git = async (...args) => (await run('git', ['--no-optional-locks', '-C', folder, ...args], { maxBuffer: STATUS_BYTES })).stdout;
  const changed = async (...how) => {
    const files = [], said = (await git('status', '--porcelain', '-z', ...how)).split('\0').filter(Boolean);
    // One that was renamed is followed by the name it had.
    for (let i = 0; i < said.length; i++) { files.push(said[i]); if (/^(?:[RC]|.[RC])/.test(said[i])) i++; }
    return files;
  };
  try {
    const files = await changed('--untracked-files=all').catch(() => changed());
    let unpushed = null;
    try { unpushed = Number(await git('rev-list', '--count', '@{u}..HEAD')); } catch { /* no upstream */ }
    return { files, unpushed };
  } catch { return null; }
}
// Of a project made of several repositories, as the person said (`one`), what is to save and to push is in each of them. They are
// looked for in the folder and not among the lines of the outer one, which can ignore them; there each is one line, whatever is in
// it, which counts only when nothing is to save inside: the commit the outer one has of it is then behind. A worktree has a file in
// the place of the folder .git, and is no repository of its own.
async function gitHealth(project) {
  const outer = await healthOf(project.path);
  if (!outer) return null;
  const names = project.one ? await repositoriesInside(project.path, (at) => fsp.lstat(at).then((x) => x.isDirectory(), () => false)) : [];
  const inside = new Map(await Promise.all(names.map(async (name) => [name, await healthOf(path.join(project.path, name))])));
  const own = outer.files.filter((line) => { const part = inside.get(line.slice(3).replace(/\/$/, '')); return !part || (!line.startsWith('??') && !part.files.length); });
  const all = [{ files: own, unpushed: outer.unpushed }, ...inside.values()].filter(Boolean), pushes = all.map((x) => x.unpushed).filter((n) => n !== null);
  return { uncommitted: all.reduce((sum, x) => sum + x.files.length, 0), unpushed: pushes.length ? pushes.reduce((a, b) => a + b) : null };
}

// The batches of the project's plans that a commit closed and the plan still leaves open, by the copy each plan is read from:
// at -> [{ code, title, ts }], the commit's first line and its time. The commit that closes a batch says so in its line
// `Batch: <plan id>/<batch>` (see checkCommitMessage, which reads it here too), a fact, in every language: what the
// conversations say of a batch, that it is done, or that it is not, counts for nothing (B111, B140). The latest commit
// for a batch counts, among those of the branch the project's folder is on: the one no other comes after, and of two such,
// made on lines of work joined since, the one with the later date. Git says which comes after which, as dates alone would
// not: a rebase gives many commits the same second, and another computer's clock can be behind. When that commit's own copy
// of the plan had the batch closed, someone opened it again since, or took the commit back, and the plan is not behind; a
// copy that is not there, as of a file renamed since, leaves the doubt to Claude, who checks.
// plans: [{ at, ids, open }], those with batches open: at is where the copy read really is (see planOfTask), ids the id the
// plan goes by in the project and the ones it had before, since a commit and its copy name the one of their day.
async function lateBatches(root, plans) {
  const late = new Map(), known = root && plans.length ? await closingCommits(root) : null;
  if (!known) return late;
  for (const { at, ids, open } of plans) {
    for (const code of open) {
      const commits = ids.flatMap((id) => known.closing.get(`${id}/${code}`) ?? []).sort((a, b) => b.at - a.at || (a.hash < b.hash ? 1 : -1));
      if (!commits.length) continue;
      const unfollowed = commits.length === 1 ? null : await askedOnce(known.unfollowed, `${ids}/${code}`,
        () => gitIn(root, ['merge-base', '--independent', ...commits.map((c) => c.hash)]).catch(() => undefined));
      const commit = commits.find((c) => !unfollowed || unfollowed.includes(c.hash));
      const place = await askedOnce(known.places, at, () => placeInCommits(root, at));
      const copy = place && await askedOnce(known.copies, `${commit.hash}:${place}`, () => planInCommit(root, commit.hash, place));
      if (ids.includes(copy?.id) && copy.closed.includes(code)) continue;
      if (!late.has(at)) late.set(at, []);
      late.get(at).push({ code, title: shorten(commit.title, ENTRY_TITLE_MAX), ts: new Date(commit.at * 1000).toISOString() });
    }
  }
  return late;
}
// What git answers to a question, kept in a map under its key. undefined says that git did not answer, as it can while the
// computer goes to sleep or has too many files open: that is not kept, and the next reading asks again.
async function askedOnce(kept, key, ask) {
  if (kept.has(key)) return kept.get(key);
  const said = await ask();
  if (said !== undefined) kept.set(key, said);
  return said;
}
// The commits of the project's branch that say they closed a batch: closing, `<plan id>/<batch>` -> [{ hash, at, title }], at in
// seconds, up to the commit `head`; with what git said since (see askedOnce) of which of them no other comes after
// (unfollowed), of where the plans are in the commits (places) and of the plans there (copies), which alone hold for good, as
// a commit never changes. Null without a repository, or a commit. Every reading of the page asks this, so it is kept until the
// branch moves on. The history is then read only from the last commit read, and whole when that one is no longer in it, as on
// another branch or after a rebase or an amend. All the commits that name a batch are kept, not the latest alone: a merge brings
// in commits older than those read before, so the order they were read in says nothing.
// One reading takes the last COMMITS_MAX commits with the line: a batch closed before those gives no warning. Messages longer
// than COMMITS_BYTES together make the reading fail, as when git does not answer: what was known stays, and is shown where the
// branch only moved on. A reading makes a list of its own and leaves the one before as it was, so of two at the same moment
// either can stay: each is whole, and the next reading goes on from it.
const COMMITS_MAX = 1000, COMMITS_BYTES = 32 * 1024 * 1024;
const commitsRead = new Map(); // the project's folder -> what closingCommits gives
async function closingCommits(root) {
  const head = (await askGit(root, ['rev-parse', '--verify', 'HEAD']))?.trim();
  if (!head) return null;
  const known = commitsRead.get(root);
  if (known?.head === head) return known;
  const movedOn = known && await gitIn(root, ['merge-base', '--is-ancestor', known.head, head]).then(() => true, () => false);
  // However the person has set git to search, and for as long as it takes: a history of a million commits takes seconds, once.
  const said = await gitIn(root, ['log', '--no-show-signature', '--basic-regexp', '--grep=^Batch: ', `--max-count=${COMMITS_MAX}`, '--format=%H%x00%ct%x00%B%x00%x00',
    movedOn ? `${known.head}..${head}` : head], { maxBuffer: COMMITS_BYTES, timeout: 0 }).catch(() => null);
  if (said === null) return movedOn ? known : null;
  const closing = new Map(movedOn ? known.closing : []);
  for (const entry of said.split('\0\0')) {
    const [hash, at, message = ''] = entry.trimStart().split('\0');
    if (!message) continue;
    const commit = { hash, at: Number(at), title: message.trim().split('\n')[0] };
    for (const batch of checkCommitMessage(message, { areas: [{ id: '' }] }).batches) closing.set(batch, [...(closing.get(batch) ?? []), commit]);
  }
  const now = { head, closing, unfollowed: new Map(), places: new Map(), copies: known?.copies ?? new Map() };
  commitsRead.set(root, now);
  return now;
}
// Where the commits of the project's branch have the plan read at `at`, by its path from the project's folder. It comes from
// where the file really is, never from the task's name: that one is a piece of what a conversation wrote, `../plan-a.md` too,
// and git would follow it out of the project. A worktree holds the whole repository again, so a plan read there is where the
// worktree has it, from the top of the project's own. Null for a place outside the project's folder, which a worktree inside
// it has too, and for a plan of another repository; undefined when git does not answer, as it can while the computer goes to
// sleep, which says nothing of the plan and is asked again at the next reading.
async function placeInCommits(root, at) {
  const real = path.join(root, at), [own, its] = await Promise.all([root, path.dirname(real)].map(repositoryOf));
  if (!own || !its) return undefined;
  if (its.common !== own.common) return null;
  const place = path.relative(root, path.join(own.folder, path.relative(its.folder, real)));
  return leadsOut(place) ? null : place.split(path.sep).join('/');
}
// The plan a commit has at a place (see placeInCommits), { id, closed }: the id its header gives there, whichever it is, and the
// codes of the batches it has closed. Null when that commit has no plan with the header there; undefined when git does not
// answer. With --batch git says in its answer that a file is not there, and any failure is a silence: asked for the file
// alone, it would end in the same way for both. In a partial clone a copy never downloaded counts as not there: git would
// fetch it, from the network and into the project's repository, for a page that only reads. A git too old for the variable
// still does.
async function planInCommit(root, hash, place) {
  const said = await gitIn(root, ['cat-file', '--batch'], { input: `${hash}:./${gitName(place)}\n`, env: { GIT_NO_LAZY_FETCH: '1' } }).catch(() => undefined);
  if (said === undefined) return undefined;
  const { header } = readHeader(said.match(/^[0-9a-f]+ blob \d+\n([^]*)/)?.[1] ?? '');
  return header && { id: header.fields.id, closed: header.batches.filter((b) => ['done', 'dropped'].includes(b.status)).map((b) => b.code) };
}

// ---------- goals ----------

// Every goal and milestone with what follows from it: whether it still counts (it and its parent are active),
// the date it has to arrive by (its own, else its parent's) and how many days are left.
function goalOverview() {
  const byId = new Map(state.goals.map((o) => [o.id, o]));
  const overview = new Map();
  for (const o of state.goals) {
    const parent = o.parent ? byId.get(o.parent) : null;
    const effectiveDue = o.due || parent?.due || null;
    overview.set(o.id, { ...o, live: o.status === 'active' && (!parent || parent.status === 'active'),
      effectiveDue, days: daysTo(effectiveDue) });
  }
  return overview;
}

// The goal a task counts for. A reached or dropped one (or a milestone of one) gives neither a date nor points:
// the link is kept and shown, but the task weighs as one with no goal.
const liveGoal = (overview, id) => { const o = id && overview.get(id); return o?.live ? o : null; };

// The goals a project leads to, by id: of those saved with it, the ones that are goals now, each once. One can be gone, and with a
// state.json that cannot be read all of them seem to be: nobody is told of them, and they stay in the settings.
const goalsOf = ({ goals }, overview) => [...new Set(Array.isArray(goals) ? goals : [])].filter((id) => overview.has(id) && !overview.get(id).parent);

// What to look at first: the active goal or milestone due soonest, even if already late (a milestone wins a tie);
// with no dates at all, the first active goal.
function focusOf(overview) {
  const live = [...overview.values()].filter((o) => o.live);
  const dated = live.filter((o) => o.due)
    .sort((a, b) => a.due.localeCompare(b.due) || Boolean(b.parent) - Boolean(a.parent));
  return (dated[0] || live.find((o) => !o.parent))?.id || null;
}

// The prompt a manual task is started with in VS Code: what to do, when it is done, what it is for, and the mark. task
// is what the task is now, { title, notes, readyWhen, goal, entry, kind } (see buildProject). A task started for a bug
// or a proposal (entry, see taskEntry) says first which entry of which file it is and what to do with it: investigate a
// bug, discuss a proposal with the person. A quick note no entry names yet (kind, see noteKind) asks first to register
// it in its file, with the label that will tie the entry to this task (see NOTE_LABEL), then to investigate or discuss
// it. Its title, which comes from the file or is the note, stays inside that line, between quotes for the note: on a
// line of its own it could be taken for a mark, the task's of another note included. files: those the entry, or the note, is of,
// one for an entry and all those of its kind for a note, which goes in the one of the part it is about.
// An entry whose task is done and which is still in its file (entry.again, see tieEntries) was built and left there,
// built in part, or only discussed: its prompt asks first to check which, then to close the bug or remove the proposal
// as the file's header says, or else to investigate or discuss what is left (R-55 I1).
const ENTRY_START = { bug: 'start.bug', proposal: 'start.proposal' }; // named whole, as the catalogs' check reads them
const ENTRY_AGAIN = { bug: 'start.bugAgain', proposal: 'start.proposalAgain' };
const NOTE_START = { bug: 'start.noteBug', proposal: 'start.noteProposal' };
function startPrompt(lang, id, task, overview, files) {
  const file = files?.length > 1 ? { code: 'start.oneOf', params: { files: files.join(', ') } } : files?.[0];
  const o = liveGoal(overview, task.goal);
  const parent = o?.parent && overview.get(o.parent);
  const purpose = o && lang.t('start.purpose', { goal: noFinalStop(o.title),
    due: o.effectiveDue ? { code: 'start.due', params: { date: { code: 'time.on', params: dayParams(lang, o.effectiveDue) } } } : '',
    towards: parent ? { code: 'start.towards', params: { goal: noFinalStop(parent.title) } } : '' });
  const opening = task.entry
    ? lang.t((task.entry.again ? ENTRY_AGAIN : ENTRY_START)[task.entry.kind], { number: task.entry.number, file, title: oneLine(task.title) })
    : task.kind ? lang.t(NOTE_START[task.kind], { file, text: oneLine(task.title), label: noteLabel(id) })
      : task.title;
  return [opening, task.notes, task.readyWhen && lang.t('start.readyWhen', { text: task.readyWhen }), purpose,
    `(${MARK_NAMES[0]}, task ${id})`].filter(Boolean).join('\n\n');
}

// Register all: one conversation that writes the notes of a column in their file, each with its label, without
// investigating or discussing them. Only with one file: with more, each note has its own to choose. notes are the column's, { key, title, created }, in any order; the prompt takes the
// oldest first, as many as fit in RESTART_MAX bytes, the longest prompt Zordon keeps, and says how many: { prompt,
// count }. It carries no mark, so its conversation is loose and joins no task (see buildProject); each note stays a row
// until its label is read. Each note is quoted on the line of its label, never on a line of its own, where it could be
// taken for a mark. It asks to end without a handoff card, since starting it already says what will be finished.
const REGISTER_ALL = { bug: 'register.bug', proposal: 'register.proposal' }; // named whole, as the catalogs' check reads them
function registerAllPrompt(lang, kind, notes, file) {
  const oldest = [...notes].sort((a, b) => (a.created || '').localeCompare(b.created || '') || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
  const lines = oldest.map((n) => lang.t('register.note', { label: noteLabel(n.key.slice(5)), text: oneLine(n.title) }));
  const compose = (count) => [lang.t(REGISTER_ALL[kind], { file, count }), lines.slice(0, count).join('\n'), lang.t('register.end')].join('\n\n');
  // The most lines whose bytes fit beside the rest as it is with none, each with its line break; then the whole is
  // measured, as the count changes the opening by a few bytes, and corrected by a line either way.
  const fits = (count) => Buffer.byteLength(compose(count)) <= RESTART_MAX;
  let count = 0;
  for (let used = Buffer.byteLength(compose(0)) - 1; count < lines.length && (used += Buffer.byteLength(lines[count]) + 1) <= RESTART_MAX;) count++;
  while (count > 1 && !fits(count)) count--;
  while (count < lines.length && fits(count + 1)) count++;
  return { prompt: compose(count), count };
}

// The conversation that looks for the bugs and the proposals the person already keeps in a project, and brings them where Zordon
// reads them: it only reads until they say yes. The two kinds together, since one search finds both. places: where Zordon reads
// them now (see registerFilesOf); manifest: whether the project has one, the place where Claude writes which files they are, while in any
// other the person does, in the Settings. The form is in the skill `note`, named by its file too, for a conversation
// without the plugin. A chain of its own, by the day it starts.
function bringPrompt(lang, places, manifest) {
  const files = (kind) => places[kind].map((x) => x.file).join(', ');
  return [lang.t('bring.prompt', { bugs: files('bug'), proposals: files('proposal'), form: path.join(ROOT, 'plugin', 'skills', 'note', 'SKILL.md'), where: { code: manifest ? 'bring.inManifest' : 'bring.inSettings' } }),
    `(${MARK_NAMES[0]}, chain bring-lists-${localDate(new Date()).replaceAll('-', '')})`].join('\n\n');
}

// The conversation that completes the CLAUDE.md Zordon made in a project, and its prompt; null where there is nothing to complete. The plugin
// has every other conversation do it too (see unfinishedIn in project.mjs): this one starts for it alone, and works without the
// plugin. Not for a project inside the one the file is of, which has none of its own. A chain of its own, by the day it starts.
function completePrompt(lang, { real, root }) {
  const unfinished = real && root === real ? unfinishedIn(real) : null;
  if (!unfinished) return null;
  const [named, more] = namedRules(unfinished.rules);
  return [lang.t('complete.prompt'), named && lang.t('complete.rules', { rules: more ? `${named}, ${lang.t('parts.more', { count: more })}` : named }), lang.t('complete.asks'),
    `(${MARK_NAMES[0]}, chain complete-claude-md-${localDate(new Date()).replaceAll('-', '')})`].filter(Boolean).join('\n\n');
}

// ---------- the tasks of a project ----------

// The area a task falls in by itself: the one whose words appear most often in its names; none when no word appears.
function guessArea(areas, text) {
  const t = text.toLowerCase();
  let best = null, max = 0;
  for (const a of areas) {
    let n = 0;
    for (const p of a.keywords?.length ? a.keywords : [a.name]) {
      const word = String(p).toLowerCase().trim();
      if (word) n += t.split(word).length - 1;
    }
    if (n > max) { max = n; best = a.id; }
  }
  return best;
}

// The order of the board and the weight in Today. Goals do most of the work: a task due soon, or tied to a goal,
// climbs above one that is only marked important; a paused task sinks, a done one goes to the bottom.
const PRIORITY_POINTS = { high: 30, normal: 10, low: 0 };
const STATUS_POINTS = { waiting: 25, doing: 15, todo: 6, stalled: 4, paused: -40 }; // waiting: the person is needed
function score(f, withGoal) {
  if (f.status === 'done') return -100;
  let p = PRIORITY_POINTS[f.priority] ?? 10;
  // A date passed weighs the most. A date ahead counts in its last month; one that a live goal stands behind, however
  // far it is, counts more than a goal with no date and more as it comes closer.
  if (f.days != null) p += f.days < 0 ? 60 : Math.max(0, 45 - 1.5 * f.days, withGoal ? 8 + 240 / (f.days + 10) : 0);
  else if (withGoal) p += 8;
  p += STATUS_POINTS[f.status] || 0;
  if (f.reviews) p += 20;
  if (f.check.length) p += 12;
  if (f.ready) p += 10;
  return Math.round(p);
}

const mostCommon = (values) => {
  const n = {};
  for (const v of values) if (v) n[v] = (n[v] || 0) + 1;
  return Object.entries(n).sort((a, b) => b[1] - a[1])[0]?.[0] || null;
};

// The milliseconds of a time as transcripts write it; 0 when there is none.
const timeOf = (t) => Date.parse(t) || 0;
// The two restart prompts of a conversation the links compare, each { mark, at }: the mark it ends with, or null, and
// when it was written, in milliseconds. A time not saved (see SUMMARY_MIGRATIONS and fromSummary) counts the
// conversation's last activity, which comes after the prompt: it can only make the prompt look later, never earlier.
// - handedOver: the latest prompt that ended with a mark, whatever the conversation offered after it (see
//   parseSession). The marks look it up (see marksOf), and a saved link is checked against it, also once it is let go.
// - shown: the prompt the board offers. The text lookup recognises its opening, and a conversation started with it
//   uses it. When it ends with a mark it is the handed-over one; when it does not, it has its own time, and a message
//   compared with the mark or the time of the earlier prompt could take it for pasted before it was written.
const handedOver = (s) => ({ mark: s.restartMark, at: timeOf(s.restartAt || s.ts1) });
const offeredAt = (s) => s.promptAt || s.ts1; // when the prompt shown was offered, as transcripts write a time
const shown = (s) => ({ mark: s.promptMark, at: timeOf(offeredAt(s)) });

// What a restart prompt (see handedOver and shown) says of a message carrying `mark` (see markOf), sent at time t in
// milliseconds: null when the prompt was not written before it, so it cannot have been pasted there; otherwise 'same'
// when both name the same thing, 'other' when they name different things, 'unmarked' when one of them names nothing.
// keyOf compares them as linkOf, the piece of work, or as handoverOf, the prompt itself. The saved link and the use of
// a prompt ask it (see buildProject); the marks find with their index the latest prompt it says 'same' of (see
// marksOf), and the text with theirs the prompts it says 'same' or 'unmarked' of (see textLinks): the ways of finding
// the conversation another continues cannot disagree on which prompt was there to paste.
function promptMatch(prompt, mark, t, keyOf) {
  if (!(prompt.at < t)) return null;
  const mine = keyOf(mark), theirs = keyOf(prompt.mark);
  return !mine || !theirs ? 'unmarked' : mine === theirs ? 'same' : 'other';
}

// What the marks say of each conversation whose first message carries a chain, step or review mark, by id:
// { handover, guess, sameMark }. handover: the conversation whose restart prompt, ending with the same hand-over (for a
// step, the same batch: see handoverOf), was written last before it started, since it pasted that prompt, perhaps
// changed first. guess, for when there is no handover: the conversation whose prompt ends with the same mark, for a
// step another batch of the plan, written last before it started; else the latest conversation started before it
// whose first message carries the same mark; for a review, else the conversation that asked Codex for that review
// last before it started. sameMark: that latest conversation with the same mark in its first message, which belongs to
// the same piece of work even when the parent is another one. A prompt counts only if written before the start, never
// at the same moment, so a link always goes to an earlier conversation. order: the conversations in the order they
// started. One pass over the starts and the prompts in time order, however many conversations.
function marksOf(order) {
  const events = [];
  order.forEach((s, rank) => {
    events.push({ t: timeOf(s.ts0), rank, s, start: true });
    if (s.restartMark) {
      events.push({ t: handedOver(s).at, rank, s, kind: 'restart', key: linkOf(s.restartMark), handover: handoverOf(s.restartMark) });
    }
    // A request whose time is not known, as one the summary let go of (see validField), counts at the last activity,
    // after it, as a prompt's does (see handedOver): later, never earlier.
    if (s.reviewRef) events.push({ t: timeOf(s.reviewAt || s.ts1), rank, s, kind: 'request', key: 'review:' + s.reviewRef });
  });
  // At the same moment the starts come first, in the order of the conversations.
  events.sort((a, b) => a.t - b.t || Boolean(b.start) - Boolean(a.start) || a.rank - b.rank);
  // mark -> its latest event so far; handover: by the hand-over the prompt ends with
  const latest = { restart: new Map(), handover: new Map(), first: new Map(), request: new Map() };
  const parents = new Map();
  for (const e of events) {
    if (!e.start) {
      if (e.key) latest[e.kind].set(e.key, e);
      if (e.handover) latest.handover.set(e.handover, e);
      continue;
    }
    const key = linkOf(e.s.mark);
    if (!key || key.startsWith('task:')) continue;
    // A time missing or out of order in a damaged file must not make a conversation continue itself or a later one.
    const earlier = (x) => (x && x.rank < e.rank ? x : null);
    const handover = earlier(latest.handover.get(handoverOf(e.s.mark))), same = earlier(latest.first.get(key));
    const guess = earlier(latest.restart.get(key)) || same || earlier(latest.request.get(key));
    if (handover || guess) {
      parents.set(e.s.id, { handover: handover?.s || null, guess: guess?.s || null, sameMark: same?.s || null });
    }
    latest.first.set(key, e);
  }
  return parents;
}

// Restart prompts the text lookup asks together (see textLinks), each { at, pos }: when it was written, and the place of
// its conversation in the order they were read. Once all are in prompts, ready() orders them by time. add(p) makes one
// there to paste for the messages asked after it; first(t) is the least place among those added that were written
// before t, in the time of a logarithm of their number (a Fenwick tree keeps the least place of each range of times).
// ask(t, id) notes a message of conversation id sent at t; askedAfter(p, id) is a conversation other than id that sent
// one after p was written, or null: only the latest message is kept, and the latest of another conversation than its.
function promptGroup() {
  const prompts = [], least = [Infinity];
  let latest = { t: -Infinity, id: null }, other = latest;
  return {
    prompts,
    ready() { prompts.sort((a, b) => a.at - b.at).forEach((p, i) => { p.i = i + 1; least.push(Infinity); }); },
    add(p) { for (let j = p.i; j < least.length; j += j & -j) least[j] = Math.min(least[j], p.pos); },
    first(t) {
      let lo = 0, hi = prompts.length, place = Infinity;
      while (lo < hi) { const mid = (lo + hi) >> 1; if (prompts[mid].at < t) lo = mid + 1; else hi = mid; }
      for (let j = lo; j > 0; j -= j & -j) place = Math.min(place, least[j]);
      return place;
    },
    ask(t, id) {
      if (id === latest.id) latest = { t: Math.max(t, latest.t), id };
      else if (t > latest.t) [other, latest] = [latest, { t, id }];
      else if (t > other.t) other = { t, id };
    },
    askedAfter(p, id) {
      const by = latest.id === id ? other : latest;
      return p.at < by.t ? by.id : null;
    },
  };
}

// What the text says of the conversations of a project, in sessions, the order they were read, and order, the order
// they started (see buildProject): by id, the conversation each continues by the text; and usedBy, on each whose prompt
// was pasted. A message recognises the prompt it pasted (see shown) by the first 120 characters (see head), written
// before it was sent and naming the same hand-over, or one of the two naming none (see promptMatch). The parent comes
// from the first message that recognises the prompt of a conversation started earlier, and of several, the first in
// sessions, as when the lookup went over them one by one; a prompt recognised by any message of another conversation
// is used, whenever that one started.
// Many prompts can open alike, as when they are written from a template, and comparing each message with all of them
// cost the square of their number. So a message asks only the groups of prompts it can have pasted, by opening and
// hand-over ('' for none, * for all of the opening), and the conversations are gone through in the order they started,
// the prompt of each added once its own messages have asked: a message finds only those of conversations started
// earlier. One pass over the conversations and their messages, each costing a logarithm of the prompts that open alike.
function textLinks(sessions, order) {
  const groups = new Map(); // opening, a line break, hand-over -> its promptGroup
  const groupOf = (id) => groups.get(id) || groups.set(id, promptGroup()).get(id);
  const promptsOf = new Map(); // conversation -> [group, its prompt in that group], for the two groups it is in
  sessions.forEach((s, pos) => {
    if (!s.prompt) return;
    const h = head(s.prompt), at = shown(s).at;
    promptsOf.set(s, [`${h}\n*`, `${h}\n${handoverOf(s.promptMark) || ''}`].map((id) => {
      const g = groupOf(id), p = { at, pos };
      g.prompts.push(p);
      return [g, p];
    }));
  });
  for (const g of groups.values()) g.ready();
  const byText = new Map();
  for (const s of order) {
    const marks = new Map(s.userMarks);
    s.userHeads.forEach((h, i) => {
      const t = timeOf(s.userTimes[i]), key = handoverOf(marks.get(i));
      let place = Infinity;
      for (const id of key ? [`${h}\n${key}`, `${h}\n`] : [`${h}\n*`]) {
        const g = groups.get(id);
        if (!g) continue;
        g.ask(t, s.id);
        place = Math.min(place, g.first(t));
      }
      if (place < Infinity && !byText.has(s.id)) byText.set(s.id, sessions[place].id);
    });
    for (const [g, p] of promptsOf.get(s) || []) g.add(p);
  }
  for (const [s, prompts] of promptsOf) {
    for (const [g, p] of prompts) {
      const by = g.askedAfter(p, s.id);
      if (by) [s.usedBy, s.usedHow] = [by, 'text'];
    }
  }
  return byText;
}

const sameValue = (a, b) => JSON.stringify(a) === JSON.stringify(b);
// What a task's choices f show for a field: its value; '' when only its time is there, a field cleared or a status set
// back to automatic (see choose); undefined when the field was never chosen.
const choiceOf = (f, field) => (Object.hasOwn(f, field) ? f[field] : f.decidedAt?.[field] ? '' : undefined);
// Whether the values kept for a field (see absorb) still leave the person a choice beside shown, the value the task
// shows for it: more than one, or one it does not show, as when the value it showed was a goal or an area since deleted
// (see unlink).
const inConflict = (values, shown) => values.length > 1 || (values.length === 1 && !sameValue(values[0].value, shown));
// The values a task offers for a field its joined tasks chose differently, of those kept. A wait's date ends with its
// wait (see factsOf), so a date counts only for the wait it was chosen during: only those chosen since the wait now on
// began are offered, as factsOf takes the page's date only from then (one with no time of its own was chosen before the
// cards, see pageDecision), and none when the task does not wait. With no choice left among them beside the date the
// wait shows, none is. That date is the wait's, not the page's: a later card of the same wait can give another, and the
// page's is then one to offer. A "no date" chosen shows as '' and still differs from a date never asked (undefined, as
// in choiceOf). The others stay saved, and are never offered for a later wait nor kept for this one (see
// resolveConflict).
function offeredValues(field, values, wait) {
  if (field !== 'by') return values;
  if (!wait?.since) return []; // one only the plan says keeps its dates apart (see factsOf)
  const current = values.filter((c) => timeOf(c.at ?? state.legacyUntil) >= timeOf(wait.since));
  return inConflict(current, wait.dateNeverAsked ? undefined : wait.by) ? current : [];
}

// The choices of a task once its former keys join it (see buildProject), as a new object: own is what is saved under
// key, formers each [former key, what is saved under it], in the order their conversations started. A field only some
// of them chose, or all alike, is the task's. Different choices overwrite nothing and are joined to nothing, notes
// included: the task shows its own, else the first, and its conflicts keep every value once with the keys that chose
// it, the shown one included, until the person chooses. Without those keys, which value came from which former task
// would be lost once the former keys are deleted (see moveFormerKeys). Conflicts already kept come along the same way,
// so an equal value adds its key and never a second copy, and reading the same choices again changes nothing.
// A field cleared, or a status set back to automatic, is a choice like the others, the value '' (see choiceOf): beside
// a value another key saved, it is kept in the conflict, never dropped. The time of a choice (decidedAt, see editTask)
// is the latest of the keys that chose it alike, for the shown value in decidedAt, for every value in the conflict:
// read in any order, a card counts against the person's latest decision (see factsOf).
// What the person decided about the batches that wait (batchWaits, see factsOf) names each wait, so it all stays.
// The entry a task is about (see taskEntry) is no choice of the person's, and no conflict is kept of it: the task keeps
// its own, else the first, and an entry another joined task named shows its row again, from where it can start anew.
// One that does not pass counts as none, as everywhere: it is dropped, and the first that passes is kept, so that a
// malformed field never takes the place of a tie another key holds (R-55 D2).
function absorb(key, own, formers) {
  const target = {}, values = {}, shown = {};
  const add = (field, value, keys, at) => {
    let known = (values[field] ||= []).find((c) => sameValue(c.value, value));
    if (!known) values[field].push(known = { value, keys: [] });
    for (const k of keys) if (!known.keys.includes(k)) known.keys.push(k);
    if (at && !(known.at && timeOf(known.at) >= timeOf(at))) known.at = at;
  };
  for (const [k, choices = {}] of [[key, own], ...formers]) {
    const conflicts = choices.conflicts || {};
    for (const [field, kept] of Object.entries(conflicts)) for (const c of kept) add(field, c.value, c.keys, c.at);
    for (const field of new Set([...Object.keys(choices), ...Object.keys(choices.decidedAt || {})])) {
      if (field === 'conflicts' || field === 'decidedAt' || field === 'batchWaits' || (field === 'entry' && !taskEntry(choices))) continue;
      const value = choiceOf(choices, field);
      if (!Object.hasOwn(shown, field)) {
        shown[field] = value;
        if (Object.hasOwn(choices, field)) target[field] = value;
      }
      // A value shown beside its conflicts is among them already, with the keys that chose it: only its time is new.
      add(field, value, conflicts[field]?.some((c) => sameValue(c.value, value)) ? [] : [k], choices.decidedAt?.[field]);
    }
  }
  const waits = Object.assign({}, ...[...formers.map(([, choices]) => choices), own].map((choices) => choices?.batchWaits));
  if (Object.keys(waits).length) target.batchWaits = waits;
  const times = {};
  for (const [field, value] of Object.entries(shown)) {
    const at = values[field].find((c) => sameValue(c.value, value)).at;
    if (at) times[field] = at;
  }
  if (Object.keys(times).length) target.decidedAt = times;
  for (const [field, kept] of Object.entries(values)) {
    if (field !== 'entry' && inConflict(kept, choiceOf(target, field))) (target.conflicts ||= {})[field] = kept;
  }
  return target;
}

// ---------- the facts of a task: what its handoff cards and the page decided ----------

// The order of conversation ids, which breaks a tie of times the same way at every reading.
const idOrder = (a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

// What the page decided for a field of a task, { value, at, page } with at in milliseconds, or null if it never did. A
// time with no value is a decision too, its value '': a field cleared, or the status set back to automatic. A choice
// saved before the cards has no time of its own: it counts as made at the upgrade (see STATE_MIGRATIONS), or at the
// moment the brief reads a state not yet upgraded, so that no older card replaces it.
function pageDecision(saved, field) {
  const at = saved.decidedAt?.[field];
  if (at) return { value: saved[field] ?? '', at: timeOf(at), page: true };
  return Object.hasOwn(saved, field) ? { value: saved[field], at: timeOf(state.legacyUntil), page: true } : null;
}

// The goal a card names, among the person's: by its id, which the brief lists beside each title, or by its title alone,
// which must be that of one goal exactly, letter case and spaces aside. The titles are compared by their fingerprints,
// which is all a goal decided before the latest keeps of its title (see noteGoal). { id }, or { problem } with the
// reason.
const looseTitle = (t) => t.toLowerCase().replace(/\s+/g, ' ').trim();
function goalOfCard(value, overview) {
  if (value.id) return overview.has(value.id) ? { id: value.id } : { problem: 'task.goalNotYours' };
  const key = goalIdentity(value);
  const found = [...overview.values()].filter((o) => fingerprint(looseTitle(o.title)) === key);
  return found.length === 1 ? { id: found[0].id } : { problem: found.length ? 'task.goalAmbiguous' : 'task.goalNotYours' };
}

// The sentence for the person of each problem the checker finds (see checkCard): what the card could not record, and
// why, in the words of the page rather than those the checker gives Claude. A problem this version does not know, kept
// by a newer one, has a sentence that says so.
const PROBLEM_SENTENCES = {
  empty: 'problem.empty', control: 'problem.control', tooLong: 'problem.tooLong', dateForm: 'problem.dateForm',
  dateYear: 'problem.dateYear', dateDay: 'problem.dateDay', duplicate: 'problem.duplicate', order: 'problem.order',
  byWithoutWait: 'problem.byWithoutWait', finished: 'problem.finished', finishedWhileWaiting: 'problem.finishedWhileWaiting',
  missingWhere: 'problem.missingWhere', notField: 'problem.notField', unknownLabel: 'problem.unknownLabel',
  tooLarge: 'problem.tooLarge', unclosed: 'problem.unclosed', moreProblems: 'problem.moreProblems',
};
// The fields of a card as these sentences name them (see problemField).
const FACT_NAMES = { title: 'fact.title', where: 'fact.where', waitingFor: 'fact.waitingFor', by: 'fact.by', due: 'fact.due',
  goal: 'fact.goal', doneWhen: 'fact.doneWhen', finished: 'fact.finished' };
// The field of the task a problem is about, by the page's name for it: there the window's panel says it. Not here, the
// words of a card, which the page shows and never changes: a problem of them is about no field, as one of the whole card.
const FIELD_ON_PAGE = { by: 'by', due: 'due', goal: 'goal', doneWhen: 'readyWhen', finished: 'status' };

// The batches a card's wait names instead of saying what it waits for, as the method has it in a plan with a header:
// `<plan id>/<batch>`, one or more, each { plan, code, text }, text as the card has it; null when it is said in words.
const BATCH_NAME = `\`?(${PLAN_ID})/([A-Z][A-Za-z0-9-]{0,11})\`?`;
const BATCH_NAMES = new RegExp(`^${BATCH_NAME}(?:\\s*(?:,|;|&|\\be\\b|\\band\\b)\\s*${BATCH_NAME})*\\.?$`);
function batchesNamed(what) {
  if (!BATCH_NAMES.test(what ?? '')) return null;
  return [...what.matchAll(new RegExp(BATCH_NAME, 'g'))].map(([text, plan, code]) => ({ plan, code, text }));
}

// The facts of a task, each the latest decision of its cards (see noteCard) and of the page (saved): its conversations
// are list, its plan file (null without one), planName the title in the header of its plan ('' without one), batches
// its batches (see headerStatus), null in a manual task, which its plan's waits are not about, batchNamed the batch a
// card names by a plan's id and its code, with whether it is of this plan (own, see buildProject), automatic the status
// it has by itself and closedByPlan whether its plan closed it (see buildProject). A field of a card that cannot count
// is left out, and problems says why, with the time of its card, for as long as it bears on the task. Returns { title
// ('' when neither a card nor the page named it), goal, due, readyWhen, status, statusChosen, where, wait,
// goalNeverAsked, problems, latestCard (the conversation that holds the task's latest card, or null), waitCards (those
// whose wait is still on, or that a card can bring back after work ended it) }.
function factsOf(saved, list, file, planName, batches, batchNamed, overview, lang, automatic, closedByPlan) {
  // The cards in time order, a conversation's at the time of its latest; the id breaks ties, so that every reading of
  // the same conversations sees the same order.
  const cards = list.filter((s) => s.card).sort((a, b) => timeOf(a.card.at) - timeOf(b.card.at) || idOrder(a, b));
  const latest = cards.at(-1)?.card || null;
  const problems = [];
  // A problem is said from the moment of its card, which tells it from those of the other cards: "Yesterday at 10:01,
  // the card could not record…".
  // `field`: the field of the task it is about (see FIELD_ON_PAGE), or null.
  const problem = (at, code, params, field = null) => {
    const when = dayAndTime(lang, new Date(at));
    problems.push({ at, field, text: lang.t(code, { ...params, when: when.charAt(0).toLocaleUpperCase(lang.locale) + when.slice(1) }) });
  };
  // The decisions of a field, newest first: the cards' (cardField) and the page's (pageField). At the same moment the
  // page's comes first: the person chose it after seeing the card. Of two cards, the one whose conversation id sorts
  // last, as for the latest card: a tie is broken by the decisions themselves, never by the other cards of their
  // conversations, so that a later card that decides nothing cannot change it. Of the goal, a conversation gives the
  // goals it decided before its latest too (see noteCard), listed after it, an order the sort keeps at the same moment.
  const decisions = (cardField, pageField) => [
    ...cards.flatMap((s) => (cardField === 'goal' ? [s.card.goal, ...(s.card.goalsBefore || [])] : [s.card[cardField]])
      .filter(Boolean).map((d) => ({ ...d, id: s.id, when: d.at, at: timeOf(d.at) }))),
    ...[pageDecision(saved, pageField)].filter(Boolean),
  ].sort((a, b) => b.at - a.at || Boolean(b.page) - Boolean(a.page) || idOrder(b, a));
  // Whether a decision, or anything else that happened to the task, came after the card of a problem, { at, id }: at
  // the same moment the page comes after, and of two cards the one whose conversation id sorts last, as for the
  // decisions.
  const after = (d, p) => Boolean(d) && (d.at > p.at || (d.at === p.at && (Boolean(d.page) || idOrder(d, p) > 0)));

  // The goal: the latest that is one of the person's. A card's goal that is not is left out, with its reason, and the
  // decision before it counts: of the same conversation, of an earlier one, or of the page. none, on a card or cleared
  // on the page, is a decision: no goal. goalDecided is the decision that counts.
  let goal = null, goalDecided = null;
  const goals = decisions('goal', 'goal');
  for (const d of goals) {
    if (d.page) { goal = d.value && overview.has(d.value) ? d.value : null; goalDecided = d; break; }
    if (d.value === null) { goalDecided = d; break; }
    const found = goalOfCard(d.value, overview);
    if (found.id) { goal = found.id; goalDecided = d; break; }
    problem(d.when, found.problem, { goal: shorten(d.value.title) }, 'goal');
  }
  const dues = decisions('due', 'due'), readyWhens = decisions('doneWhen', 'readyWhen');

  // The title: of a card, the latest that differs from the card before it, of any conversation of the task, so that a
  // card repeating it undoes no rename. The cards that gave a title are put in one order. Of each conversation (see
  // noteCard): the card that gave its title before, whose title is not kept but is another one (null); then the card
  // that gave its title and those that gave it again. That card before is never put after the change, even in a file
  // whose times go back, and one kept without its time is put at the change. At the same moment the conversation id
  // decides, as for the decisions, and within a conversation the order they are listed in, that of its messages, which
  // the sort keeps.
  const given = [];
  for (const { id, card: c } of cards) {
    if (c.title === undefined) continue;
    if (!c.titleWhole) given.push({ at: Math.min(timeOf(c.titleBefore ?? c.titleAt), timeOf(c.titleAt)), id, value: null });
    for (const t of [c.titleAt, ...(c.titleRepeats || [])]) given.push({ at: timeOf(t), id, value: c.title });
  }
  let cardTitle = null, titleGiven = null; // titleGiven: the latest card that gave a title, new or not
  for (const g of given.sort((a, b) => a.at - b.at || idOrder(a, b))) {
    if (g.value !== cardTitle?.value) cardTitle = { value: g.value, at: g.at };
    if (g.value !== null) titleGiven = g;
  }
  const pageTitle = pageDecision(saved, 'title');
  // The task of a plan whose header gives a title has that name, or the page's, whatever its cards say: a card names its
  // conversation's work, one batch or another job, and the plan would change name at each (B132).
  const title = planName ? pageTitle?.value || planName
    : pageTitle && !(cardTitle?.at > pageTitle.at) ? pageTitle.value : cardTitle?.value || '';

  // The status and the wait, from what happened to the task in time order: its conversations started, the steps of
  // their cards (see noteCard), and the page chose. At the same moment a conversation starts before the cards, the
  // cards follow the order of their conversation ids, as for the decisions, then of their messages, and the page comes
  // last. A card that waits makes the task wait, even after a pause chosen on the page. The latest card that finished
  // the work closes a task without a plan; a plan closes by itself. Two things take the task back to its automatic
  // status, whatever the page or a card chose before but a pause chosen on the page, which only the person takes back:
  // a new conversation, and a card of any conversation that does not wait after one that waited, which ends the wait.
  // A card that says nothing of the wait lets it go on. A wait goes on only through a card of the conversation that
  // waited, with nothing in between: no other card, no new conversation (see noteCard for the person's messages);
  // otherwise it is a new wait, which needs a date of its own. When the plan closed the task (closedByPlan), the cards'
  // waits are left out, the latest with its reason: a finished plan waits for no confirmation.
  // The work also goes on between cards: a conversation whose last line comes after its latest card, or that has none,
  // worked on the task after what its cards say, the person's lines or Claude's, as an orchestration that writes its
  // card only at the end (B86). That activity, at its last line and ordered like a card of its conversation, ends a
  // wait begun before it, in the conversation that waits too, when the person answers it. It counts only while the task
  // shows as waiting: a line is only a sign that work went on, so it takes back neither what the page chose nor a card
  // that finished the work, and leaves the wait under them to the next card, Claude's word on the task (R-60 B1).
  // Before the conversation's latest card, that card speaks for the lines, and one that says nothing of the wait lets
  // it go on: so the wait the lines ended comes back when their conversation then writes such a card. held is the wait
  // as the cards and the starts alone leave it, whose words the summary keeps for that (see waitCards, R-60 A1). One
  // event at the last line is enough: if any line came after a wait, so did the last.
  const events = list.map((s) => ({ at: timeOf(s.ts0), rank: 0, start: true }));
  for (const { id, card: c } of cards) c.steps.forEach((step, n) => events.push({ at: timeOf(step.at), rank: 1, id, n, wait: step.wait, when: step.at }));
  for (const s of list) {
    if (!s.card || timeOf(s.ts1) > timeOf(s.card.at)) events.push({ at: timeOf(s.ts1), rank: 1, id: s.id, n: CARD_STEPS, active: true });
  }
  const finished = cards.filter((s) => s.card.finished).map((s) => ({ id: s.id, when: s.card.finished.at, at: timeOf(s.card.finished.at) }))
    .sort((a, b) => a.at - b.at || idOrder(a, b)).at(-1);
  if (finished && file) problem(finished.when, 'task.finishedWithPlan', {}, 'status');
  else if (finished) {
    // The step of the card that finished; one gone past the latest CARD_STEPS finishes at its own time all the same.
    const own = events.filter((e) => e.id === finished.id && e.at === finished.at).at(-1);
    if (own) own.finished = true;
    else events.push({ at: finished.at, rank: 1, id: finished.id, n: -1, wait: 'unread', finished: true });
  }
  const chosen = pageDecision(saved, 'status');
  if (chosen) events.push({ at: chosen.at, rank: 2, page: chosen.value || 'auto' });
  // waiting: the wait still on, { id, since }; held: the same, but for the activity.
  let decided = { value: 'auto' }, waiting = null, held = null, leftOut = null;
  for (const e of events.sort((a, b) => a.at - b.at || a.rank - b.rank || idOrder(a, b) || a.n - b.n)) {
    if (e.page) { decided = { value: e.page, page: true }; leftOut = null; continue; }
    if (e.active) {
      if (decided.value === 'waiting') [decided, waiting] = [{ value: 'auto' }, null];
      continue;
    }
    const waits = e.wait === 'new' || e.wait === 'same';
    if (e.start || (!waits && e.wait !== 'unread')) held = null;
    if (e.start || (waiting && !waits && e.wait !== 'unread')) {
      waiting = null;
      if (decided.value !== 'paused') decided = { value: 'auto' };
    }
    if (e.start) { leftOut = null; continue; }
    if (e.finished) decided = { value: 'done' };
    if (!waits) { if (e.wait !== 'unread') leftOut = null; }
    else if (closedByPlan) leftOut = e;
    else {
      waiting = held = { id: e.id, since: e.wait === 'same' && waiting?.id === e.id ? waiting.since : e.when };
      decided = { value: 'waiting' };
    }
  }
  if (leftOut) problem(leftOut.when, 'task.waitWithFinishedPlan', {}, 'status');

  // The batches of the plan that wait for the person, each { code, what, id }, as its header says (`waiting_for`):
  // the plan waits as long as one of them does, whatever happened since in its conversations, because Claude takes
  // the words away once the person answered. When Claude forgets, the person chooses another status on the page: the
  // waits it showed then are kept in batchWaits, by their id, with the time of that choice (passed, see chooseStatus),
  // and no longer count, while a choice of the page stands. The id holds the words, so that a batch that waits for something else
  // waits again, and not the plan's id, under which the choices are already; and it waits again for the same words
  // once a card that names it says so after that choice. batchWaits keeps too the date the person gave a wait there
  // (by), since the page's own date is only for a wait a card began (see below).
  const decidedOn = isObject(saved.batchWaits) ? saved.batchWaits : {};
  const named = new Map(cards.map((s) => [s.id, batchesNamed(s.card.wait?.what)?.map((n) => ({ ...n, batch: batchNamed(n.plan, n.code) })) ?? []]));
  const naming = (code) => cards.filter((s) => named.get(s.id).some((n) => n.batch?.own && n.code === code));
  // When a card last said its wait: a later one that says nothing of it, as one that could not be read, does not.
  const saidAt = ({ steps, wait }) => timeOf(steps.findLast((x) => x.wait === 'new' || x.wait === 'same')?.at ?? wait.since);
  const batchWaits = (batches ?? []).filter((b) => b.waitingFor).map((b) => ({ code: b.code, what: b.waitingFor, id: `${b.code}@${fingerprint(b.waitingFor)}` }))
    .filter((w) => !saved.status || !decidedOn[w.id]?.passed || naming(w.code).some((s) => saidAt(s.card) > timeOf(decidedOn[w.id].passed)));
  const status = batchWaits.length ? 'waiting' : decided.value === 'auto' ? automatic : decided.value;
  // The latest of what decides the status: a conversation started, a card that says something of the wait, or finished
  // the work, and the page. Not the activity between cards: what a card could not record is said until a card or the
  // page decides again.
  const statusDecided = events.filter((e) => !e.active && (e.start || e.page || e.finished || e.wait !== 'unread')).at(-1);

  // The wait, while the task waits: its words are those of the conversation that waits, and its date the latest
  // decision about this wait, of that conversation's cards or of the page; one taken before the wait began belongs to an
  // earlier one, even of the same conversation. The summary lets go of the words of a wait another conversation ended
  // (see keepCard): should its tasks be split again, that wait shows without them. Its id is the card that began it, its
  // conversation and its moment, which no other wait of the task shares, even one begun at the same moment in another
  // conversation: the page sends it back with a date, so that the date goes to the wait it was chosen for (see
  // checkWait).
  // A batch that waits in the plan goes on with the wait of the latest card that named it, its beginning and its date
  // included, also once work after that card would have ended it; with no such card, its beginning is not known, and
  // its id is that of its first batch. Its words are always the plan's, never the code a card names it by: `batches`
  // has them, after those of a card that waits for something else. A batch named by the card alone, of this plan or of
  // another, shows the words its plan has for it, or its title. One that no plan has shows as the card names it.
  const said = batchWaits.flatMap((w) => naming(w.code)).sort((a, b) => timeOf(a.card.at) - timeOf(b.card.at) || idOrder(a, b)).at(-1);
  const on = decided.value === 'waiting' ? waiting : said ? { id: said.id, since: said.card.wait.since } : null;
  let wait = null, byDecided = null;
  if (status === 'waiting') {
    const own = on && cards.find((s) => s.id === on.id).card.wait || {}, since = timeOf(on?.since), byPage = on && pageDecision(saved, 'by');
    const byCard = own.by && timeOf(own.by.at) >= since && { value: own.by.value, at: timeOf(own.by.at), id: on.id };
    const byBatch = batchWaits.map((w) => decidedOn[w.id]?.by).filter((d) => d && isTime(d.at)).map((d) => ({ value: d.value, at: timeOf(d.at), page: true }));
    byDecided = [byCard, byPage?.at >= since && byPage, ...byBatch].filter(Boolean).sort((a, b) => b.at - a.at || Boolean(b.page) - Boolean(a.page))[0];
    const names = named.get(on?.id) ?? [], isSaid = (what) => batchWaits.some((w) => looseTitle(noFinalStop(w.what)) === looseTitle(noFinalStop(what)));
    const words = decided.value !== 'waiting' ? [] : !names.some((n) => n.batch) ? [own.what]
      : names.filter((n) => !(n.batch?.own && batchWaits.some((w) => w.code === n.code))).map((n) => n.batch?.waitingFor || n.batch?.title || n.text);
    const all = [...[...new Set(words)].filter((what) => what && !isSaid(what)).map((what) => ({ what })), ...batchWaits];
    wait = { id: on ? `${on.id}@${on.since}` : batchWaits[0].id, what: all.map((w) => (all.length > 1 ? noFinalStop(w.what) : w.what)).join('; '),
      since: on?.since ?? null, by: byDecided?.value || '', dateNeverAsked: !byDecided, ...(batchWaits.length && { batches: all }) };
  }

  // What the checker found in the cards (see noteCard), each problem said while it still bears on the task: until a
  // later decision of its field, of a card of any conversation or of the page. The goal yields to the decision that
  // counts; the date of a wait counts only while that wait goes on, and yields to a date for it; the wait and Finished
  // yield to anything later that decides the status. "Where we are", and the card as a whole, count only while their
  // card is the latest of the task: a later card says where we are again, and the end of an answer sends back a card
  // that could not be read.
  const fieldDecided = { goal: goalDecided, due: dues[0], doneWhen: readyWhens[0] };
  const bears = (field, p) => {
    if (field === null || field === 'where') return p.id === cards.at(-1).id;
    if (field === 'title') return !planName && !after(titleGiven, p) && !after(pageTitle, p);
    if (field === 'by') return Boolean(wait && on) && p.id === on.id && p.at >= timeOf(on.since) && !after(byDecided, p);
    if (field === 'waitingFor' || field === 'finished') return !after(statusDecided, p);
    return !after(fieldDecided[field], p);
  };
  for (const { id, card } of cards) {
    for (const p of card.problems || []) {
      const field = problemField(p);
      if (!bears(field, { at: timeOf(p.at), id })) continue;
      const name = problemName(p.code);
      problem(p.at, Object.hasOwn(PROBLEM_SENTENCES, name) ? PROBLEM_SENTENCES[name] : 'problem.other',
        { ...p.params, ...(field && { field: { code: FACT_NAMES[field] } }) }, FIELD_ON_PAGE[field]);
    }
  }
  problems.sort((a, b) => timeOf(a.at) - timeOf(b.at));
  return { title, goal, due: dues[0]?.value || '', readyWhen: readyWhens[0]?.value || '', status,
    statusChosen: Boolean(decided.page) && decided.value !== 'auto' && !batchWaits.length, where: latest?.where ? { text: latest.where, at: latest.at } : null,
    wait, goalNeverAsked: cards.length > 0 && !goals.length, problems, latestCard: cards.at(-1)?.id || null,
    waitCards: [held?.id, said?.id].filter(Boolean) };
}

// lang is the language of the texts composed here; used, when given, collects the real paths of the plans read (see
// savePlans), moves the former keys whose choices are to be moved (see moveFormerKeys), and keys the key of the task
// each conversation is in, by its id (see keyNow).
// found, when given, collects for the page's server the old discards the build can import (imports, see
// legacyInventory), the error of a listing of the conversations that failed (unreadable, see sessionFiles), the
// registers read (registers, see keepRegisters), the ties of entries to write (ties, see tieEntries) and, by its id,
// where each conversation with a file is (conversations: its project, its task's key, null in no task, its title and its
// file), all of them, while a task's history shows its latest 40 only. Besides what the page shows, it gives tied, by a
// task's key, the entry it is tied to (see tieEntries).
async function buildProject(project, overview, lang, used = null, moves = null, keys = null, found = null) {
  const epoch = ++buildEpoch; // before anything is read (see recordOffers)
  // Whether the project has not switched yet to the reasons of section 3.3 of the prompts plan: only then the outgoing
  // view, the board of the versions before, is worked out, to carry forward what it ended on the switch (see
  // legacyReasons). Once the switch is saved, it is neither worked out nor kept up to date, as no version before is served
  // on the same data (R-50 decision 3).
  const switching = !Object.hasOwn(offers.migrated, project.id);
  const named = await planNames(project, used);
  const alive = await loadSessions(project, named);
  // The page's build learns that the conversations could not be listed, and why (see buildAll).
  if (found && alive.error) found.unreadable ??= alive.error;
  const sessions = alive.map((s) => ({ ...s }));
  // A conversation is read from its file while there is one, then from the summary, whose entries are all readable
  // here: one that is not is kept apart, as it was (see readSummary).
  const onDisk = new Set(alive.map((s) => s.id));
  for (const [id, e] of Object.entries(summary.entries)) {
    if (e.project !== project.id || onDisk.has(id)) continue;
    sessions.push(fromSummary(id, e));
  }
  // One the summary never saved, whose file is gone, is placed where the register says it belongs (see savedPlace), with
  // that entry as the one its summary starts from (registerEntry, see updateSummary).
  for (const [id, kept] of Object.entries(offers.conversations)) {
    if (kept?.project !== project.id || onDisk.has(id)) continue;
    const e = savedPlace(id);
    if (!e) continue;
    sessions.push(Object.assign(fromSummary(id, e), { registerEntry: e }));
  }
  const byId = new Map(sessions.map((s) => [s.id, s]));
  // The order the conversations started in, the id breaking ties.
  const order = [...sessions].sort((a, b) => timeOf(a.ts0) - timeOf(b.ts0) || idOrder(a, b));

  // Link the chains: the parent of a conversation is the one it continues.
  // - First the link an earlier build found, which outlives what it was found by: a prompt let go of, a conversation
  //   gone, a newer prompt the parent wrote since. Not when the marked prompt the parent had handed over before this
  //   conversation started ends with the mark of other work than this one's first message: that link is rejected, and
  //   the summary lets it go, unless the marks or the text find it again.
  // - Else, for a conversation whose first message carries a chain, step or review mark, the one the marks give (see
  //   marksOf).
  // - Else, as before the marks, the one whose restart prompt it pasted, recognised by the first 120 characters in a
  //   message sent after the prompt was written, unless the two name different hand-overs (prompts can start alike;
  //   see textLinks).
  // A new parent is always an earlier conversation; a prompt pasted into a conversation already under way counts as
  // used all the same, and several conversations can end with the same prompt: using it once settles all of them. By
  // the marks, the prompt the parent shows is used when it ends with the hand-over this conversation started with and
  // was written before it started: a batch done again does not use the prompt left for the next one. When no valid
  // time came before its first message (startUnknown), the start is not known, only that it came before the first
  // valid time: the marks still find the parent, but the first message could have been sent before the prompt, so it
  // neither uses it nor contradicts a saved link (moment zero, as for a message with no valid time, see textLinks).
  // Otherwise a prompt kept only in the summary would be let go for good.
  const byText = textLinks(sessions, order);
  const byMarks = marksOf(order);
  for (const s of sessions) {
    const t0 = s.startUnknown ? 0 : timeOf(s.ts0), marked = byMarks.get(s.id);
    const saved = (summary.entries[s.id] ?? s.registerEntry)?.parent;
    const keep = saved && !(byId.has(saved) && promptMatch(handedOver(byId.get(saved)), s.mark, t0, linkOf) === 'other');
    const byMark = marked?.handover?.id || marked?.guess?.id;
    s.parent = (keep ? saved : byMark || byText.get(s.id)) || null;
    // A link found by the text alone waits while the prompt it rests on is held (see arrange).
    s.parentByText = Boolean(!keep && !byMark && s.parent);
    if (saved && s.parent !== saved) s.rejectedParent = saved; // let go in the summary too (see updateSummary)
    const parent = byId.get(s.parent);
    if (switching && parent && promptMatch(shown(parent), s.mark, t0, handoverOf) === 'same') [parent.usedBy, parent.usedHow] = [s.id, 'mark'];
  }
  // A batch started with its step mark uses every prompt for that batch written before it, not only the one it was
  // started with: two conversations can each leave a prompt for the same batch, and once it has started neither hands
  // over anything still to do. Only a step names one job: a chain or a review can have several prompts waiting under
  // the same mark, each for a job of its own. A start whose time is not known (startUnknown) uses none, as above.
  // Every build finds such a use again, from the time the prompt was offered and the mark and time of the start, which
  // the summary keeps once its file is gone (usedByBatch): the summary keeps no fingerprint of its text (see
  // updateSummary), which knows no time, and the same text offered again after the start, for a second pass, would stay
  // used. But an answer with no time of its own gives its prompt the conversation's last activity, which a later
  // message moves past the start (see parseSession): such a use, once found, is found again by what the summary keeps
  // of that offer, its text and its place among the answers (restartUsedByBatch), which the same text offered again in
  // a later answer does not have. A prompt offered with a time has no place, so nothing kept stands in for its time.
  // These uses, and those by the mark above and by the fingerprint below, are the outgoing view's: found only until the
  // project switches (see switching).
  const batchStarts = new Map(); // a step's hand-over -> the latest conversation started with it
  for (const s of switching ? sessions : []) {
    const handover = handoverOf(s.mark), latest = batchStarts.get(handover);
    if (!handover?.startsWith('step:') || s.startUnknown) continue;
    if (!latest || timeOf(s.ts0) > timeOf(latest.ts0)) batchStarts.set(handover, s);
  }
  for (const s of sessions) {
    const start = s.prompt && !s.usedBy && batchStarts.get(handoverOf(s.promptMark));
    if (start && (shown(s).at < timeOf(start.ts0) || summary.entries[s.id]?.restartUsedByBatch === offerPrint(s))) {
      [s.usedBy, s.usedByBatch, s.usedHow] = [start.id, true, 'batch'];
    }
  }
  // A prompt used stays used once the conversation that used it is gone with its first messages: then usedBy is just
  // true. The summary keeps which prompt was used, not only that one was, as a newer prompt of the same conversation
  // waits. This comes after the uses by a batch's start, which need no such fingerprint (see above): servers of 0.14.20
  // and 0.14.21 wrote one for those too, and as the batch finds such a use first, that fingerprint is let go at the
  // first build, while the prompt it was written for is still the one offered, before the same text can be offered
  // again after the start.
  for (const s of switching ? sessions : []) {
    const usedFingerprint = summary.entries[s.id]?.restartUsed;
    if (usedFingerprint && s.prompt && !s.usedBy && usedFingerprint === fingerprint(s.prompt)) [s.usedBy, s.usedHow] = [true, 'fingerprint'];
  }

  // The manual tasks of the project that still exist, by id.
  const prefix = project.id + '|task:';
  const manualTasks = new Map(Object.entries(state.tasks)
    .filter(([k, v]) => v?.manual && k.startsWith(prefix)).map(([k, v]) => [k.slice(prefix.length), v]));

  // A piece of work known by no mark.
  const unmarked = { chain: null, step: null, plan: false, task: false };
  // The chain and the step a mark names, each by its key (see linkOf), or null.
  const chainAndStep = (mark) => {
    const key = linkOf(mark);
    return { chain: key?.startsWith('chain:') ? key : null, step: key?.startsWith('step:') ? key : null };
  };
  // Whether a piece of work marked a, started from or continuing one marked b (as pieceMarks has them; for the restart
  // prompts of a plan's task, b's step is that plan's, see below), is other work: two chains or two plans by different
  // marks, or a chain that b, a plan's piece outside that chain, hands over to. A plan written in a chain is the
  // chain's work, so the other way round it is not.
  const apart = ({ chain: ca, step: sa }, { chain: cb, step: sb, plan: pb, task: tb }) =>
    Boolean((ca && cb && ca !== cb) || (sa && sb && sa !== sb) || (ca && cb !== ca && (sb || (pb && !tb))));
  const root = await fsp.realpath(project.path).catch(() => null); // where the project really is, for its plans
  // The bugs and the proposals, read once for the whole build, with the chain each proposal's own prompt starts.
  const { registers, places, reading } = await registersOf(project, found?.registers);
  const entryChains = chainsOfEntries(registers);
  const plans = await plansOf(project, root, named, sessions, used, found?.registers);
  // The person's choices about restart prompts, read once for the whole build (see choicesIn).
  const choices = choicesIn(state);
  // What the conversations read from their files said of their plans, before the pieces change them (see arrange).
  const plansRead = new Map(sessions.map((s) => [s, [s.plan, s.planPath, s.planKey]]));
  // The pieces of work, their tasks and plans, and the outgoing view of each task's prompts (see below): once, and again
  // when a link found by the text alone rests on a prompt held while its plan's id is not known (R-47 decision 8), or
  // when a conversation alone has an offer that waits (alone, R-50 I1).
  const arrange = async (alone = new Set()) => {
    for (const [s, [plan, planPath, planKey]] of plansRead) [s.plan, s.planPath, s.planKey] = [plan, planPath, planKey];
    // The pieces of work. Chain and step marks name them: a chain of conversations without a plan, a plan. Links join
    // conversations into pieces, and so do first messages that carry the same mark, even when each continues another
    // conversation (one started by hand in the middle of a plan carries no mark, and the next batch continues it). A
    // plan written in a chain belongs to the chain's piece. Otherwise a link never joins pieces named by different
    // marks: when a plan hands over to another plan or to a new chain, the work changes there. A piece is a plan's by a
    // step mark, or by the plan file one of its conversations worked on (see parseSession), as a plan is known in one
    // started by hand, without a mark; not by a file when the piece is a manual task's, whose conversations are in that
    // task whatever plan they work on. A review, a manual task and a conversation without a mark belong to the piece
    // they are linked to; where a conversation without a mark sits between two, the link that comes first in time wins.
    // The marks that join come first, then the links, each in the order the conversations started. Each piece is named
    // after its earliest conversation that continues none of its piece: the first of its chain, as before the marks,
    // also when links close a loop (each conversation continuing the other).
    const above = new Map(sessions.map((s) => [s.id, s.id])); // id -> another conversation of its piece, up to its head
    const headOf = (id) => {
      let h = id;
      while (above.get(h) !== h) h = above.get(h);
      for (let x = id; x !== h;) { const next = above.get(x); above.set(x, h); x = next; }
      return h;
    };
    // head -> what its piece is known by, { chain, step, plan, task }: the keys of its chain and step marks, whether a
    // conversation of it worked on a plan file of its own (as read from the files, or kept by the summary once they are
    // gone, before a chain lets go of a plan only read and the plan spreads, below), and whether one was started for a
    // manual task.
    const pieceMarks = new Map();
    for (const s of sessions) {
      const { chain, step } = chainAndStep(s.mark), plan = Boolean(s.plan), task = manualTasks.has(s.taskRef);
      if (chain || step || plan || task) pieceMarks.set(s.id, { chain, step, plan, task });
    }
    const neighbours = new Map(sessions.map((s) => [s.id, []]));
    // Joins the piece of s, which continues other or carries its mark, to the piece of other. Says whether that made
    // them one piece: not when they already were, nor when their marks say they are other work (see apart).
    const join = (s, other) => {
      const a = headOf(s.id), b = headOf(other.id);
      if (a === b) return false;
      const ma = pieceMarks.get(a) || unmarked, mb = pieceMarks.get(b) || unmarked;
      if (apart(ma, mb)) return false;
      above.set(a, b);
      if (pieceMarks.has(a)) {
        pieceMarks.set(b, { chain: ma.chain || mb.chain, step: ma.step || mb.step, plan: ma.plan || mb.plan, task: ma.task || mb.task });
      }
      neighbours.get(s.id).push(other);
      neighbours.get(other.id).push(s);
      return true;
    };
    for (const s of order) {
      const same = byMarks.get(s.id)?.sameMark;
      if (same) join(s, same);
    }
    const continuing = new Set(); // the conversations whose link to the one they continue made their piece
    for (const s of order) {
      const parent = s.parent && byId.get(s.parent);
      if (parent && join(s, parent)) continuing.add(s.id);
    }
    const pieceRoot = new Map(), pieceSize = new Map(); // head -> the conversation it is named after, and its size
    for (const s of order) {
      const h = headOf(s.id);
      pieceSize.set(h, (pieceSize.get(h) || 0) + 1);
      if (!continuing.has(s.id) && !pieceRoot.has(h)) pieceRoot.set(h, s.id);
    }
    const chainOf = (s) => pieceRoot.get(headOf(s.id));

    // A chain's mark says what its piece of work is: a plan one of its conversations only read or named, for context, is
    // not that conversation's plan, whatever mark its own first message carries (the chain's, a review's, a batch's, or
    // none for one that pasted a prompt). Otherwise it would carry the whole chain into the plan's task, closed when the
    // plan is, and its path could choose the copy of the plan that task is read from (see planOfTask). A plan written in a
    // chain still takes the chain, its batches and reviews with it, as it spreads below. The plan is let go here, after
    // the pieces are joined, and only from what this build does with it: the joins above saw it (pieceMarks). The same
    // holds once the file is gone: the summary keeps that plan, its path and a mark that says it was only read (see
    // updateSummary), so the pieces join as they did and the task stays the same. An entry without the mark counts as
    // edited and keeps its plan (see fromSummary).
    for (const s of sessions) {
      if (s.plan && !s.planEdited && pieceMarks.get(headOf(s.id))?.chain) [s.plan, s.planPath, s.planKey] = [null, null, null];
    }

    // A conversation with no plan of its own takes the plan of the nearest conversation of its piece that has one,
    // however long the chains: one breadth-first spread, from all the conversations with a plan of their own along the
    // links both ways, which never passes over another plan.
    const spread = order.filter((s) => s.plan);
    for (let i = 0; i < spread.length; i++) {
      for (const n of neighbours.get(spread[i].id)) if (!n.plan) { [n.plan, n.planKey] = [spread[i].plan, spread[i].planKey]; spread.push(n); }
    }

    // Manual tasks: a conversation belongs to one only through the mark in its first message, or in that of the first
    // conversation of its piece, as long as the task still exists. Working on the same plan is not enough: the
    // conversations of that plan with no mark stay in the plan's own task, so the same plan can show in both (the user
    // chose to keep them apart).
    for (const s of sessions) {
      s.task = [s.taskRef, byId.get(chainOf(s)).taskRef].find((id) => manualTasks.has(id)) || null;
    }

    // A conversation with no manual task or plan is in a chain's task when it is linked to another, offers a restart
    // prompt the outgoing view selects or one that waits (alone, see below), holds a handoff card, or its first message
    // carries a mark that links (see linkOf): one alone with its own chain, step or review mark is the first of its piece
    // of work, as new work starts with a mark of its own (an undated chain mark is no mark), and one alone with a card did
    // a job, finished or waiting, that the board must show. A manual task's mark counts only while its task exists
    // (above): once the person deletes the task, its conversations are no longer gathered. Otherwise it is loose.
    const groups = new Map();
    for (const s of sessions) {
      const own = linkOf(s.mark);
      const linked = s.parent || s.prompt || s.hasRestart || alone.has(s.id) || s.card || pieceSize.get(headOf(s.id)) > 1
        || (own && !own.startsWith('task:'));
      const key = s.task ? 'task:' + s.task : s.planKey || (linked ? 'chain:' + chainOf(s) : 'loose');
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(s);
    }
    // A manual task with no conversation yet is there all the same.
    for (const id of manualTasks.keys()) if (!groups.has('task:' + id)) groups.set('task:' + id, []);
    // So is a plan with the method's header, from the moment its file is there (entry 58). Its card can still give way to
    // a manual task that works on it, once the tasks are built (see plansOnce).
    for (const key of plans.keys.values()) if (!groups.has(key)) groups.set(key, []);

    // Choices saved under a former key of a task. A chain's key is its first conversation: once a mark, or a link found
    // later, joins that chain to an earlier one, to a plan or to a manual task, its first conversation starts no task of
    // its own, and its choices belong to the task it is in now. They are read there, in the order the conversations
    // started (see absorb), and moves collects them for the page's server, which moves them there for good
    // (moveFormerKeys); the brief only reads them. A plan known by its id had other keys before: the name of its file
    // and the ids it no longer has (former, see plansOf). They come first, as they were the plan's own. keyOf gives the
    // key now also of those, for a page drawn before (see keyNow), and of the name its conversations knew the file by,
    // when nothing else is known by it: what is saved there, if anything, is of another plan, missing for now.
    const keyOf = new Map(), formerKeys = new Map(); // task key -> its former keys that hold choices
    for (const [key, list] of groups) if (key !== 'loose') for (const s of list) keyOf.set(s.id, key);
    const formerly = (former, now) => {
      if (!state.tasks[`${project.id}|${former}`]) return;
      if (!formerKeys.has(now)) formerKeys.set(now, []);
      formerKeys.get(now).push(former);
    };
    for (const [old, key] of plans.former) { keyOf.set(old, key); formerly(old, key); }
    for (const [name, key] of plans.names) if (!groups.has(name) && !keyOf.has(name) && !state.tasks[`${project.id}|${name}`]) keyOf.set(name, key);
    for (const s of order) {
      const former = 'chain:' + s.id, now = keyOf.get(s.id);
      if (now && now !== former) formerly(former, now);
    }
    // A chain is known by the task of its earliest conversation whose first message carries its mark.
    const chainTask = new Map();
    for (const s of order) {
      const chain = linkOf(s.mark);
      if (chain?.startsWith('chain:') && !chainTask.has(chain) && keyOf.has(s.id)) chainTask.set(chain, keyOf.get(s.id));
    }
    // What is saved under a key, for the task `now`, without a proposal that is another task's. Only the proposal's own
    // prompt ties a task that is not manual (see tieEntries): once the conversations of the chain that made the tie are in
    // another task, as when a mark read since tells them apart (B104), the tie saved here is that task's. A tie saved
    // before 0.26.2 does not say its chain: it is the one the prompt starts now. The tie stays where it is when that task
    // keeps another entry of its own: let go, it would be nobody's, and the proposal would look never started. untied
    // collects it for the page's server, which lets it go for good before the choices are moved (see moveFormerKeys):
    // kept, it would win over the right one of a former key (see absorb), and be back once the proposal leaves its file.
    const untied = new Map(); // key -> the entry its record names, to let go of
    const recordOf = (key) => state.tasks[`${project.id}|${key}`];
    const holderOf = (key) => { // the task the entry saved under a key belongs to; undefined when nothing says another
      const entry = !key.startsWith('task:') && taskEntry(recordOf(key));
      return entry ? chainTask.get(recordOf(key).entry.chain ?? entryChains.get(entryKey(entry))) : undefined;
    };
    const entryKeptBy = (task) => { // the entry a task keeps, of those saved under its key and its former ones
      const kept = [task, ...(formerKeys.get(task) || [])].find((k) => taskEntry(recordOf(k)) && [undefined, task].includes(holderOf(k)));
      return kept ? taskEntry(recordOf(kept)) : null;
    };
    const savedUnder = (key, now) => {
      const own = recordOf(key) || {}, holder = holderOf(key);
      if (!holder || holder === now) return own;
      const entry = taskEntry(own), other = entryKeptBy(holder);
      if (other && entryKey(other) !== entryKey(entry)) return own;
      untied.set(key, entry);
      const { entry: _, ...rest } = own;
      return rest;
    };
    // For the register (see recordOffers) and the summary: by conversation, the outgoing view's decision about the prompt
    // it selects (see below), until the project switches, the piece of work each prompt is compared with (see pieceOf),
    // and whether its task holds the step prompts its plan's missing id cannot place (holding).
    const infos = [], decisions = new Map(), pieces = new Map(), holdingOf = new Map();
    let loose = 0;
    for (const [key, list] of groups) {
      if (key === 'loose') { loose = list.length; continue; }
      list.sort((a, b) => a.ts1.localeCompare(b.ts1));
      const manual = key.startsWith('task:');
      const own = savedUnder(key, key);
      const saved = formerKeys.has(key) ? absorb(key, own, formerKeys.get(key).map((k) => [k, savedUnder(k, key)])) : own;
      // The plan of a manual task is the one most of its conversations worked on. knownId is the id it is known by,
      // also while its file is missing or gives none for now (see plansOf); planId the one its file gives, which
      // holding rests on: with the file missing, nothing tells whether the batch of a prompt is still to do.
      const planKey = manual ? mostCommon(list.map((s) => s.planKey)) : key.startsWith('chain:') ? null : key;
      const file = plans.fileOf(planKey, list), knownId = planKey?.startsWith('plan:') ? planKey.slice(5) : null;
      const { plan = null, subtitle = null, id: planId = null, title: planTitle = null, created: planCreated = null, step: itsStep = null, doneWhen: planDoneWhen = null, at: planAt = null, area: planArea = null }
        = file ? await planOfTask(root, file, knownId, list, used, plans.elsewhere) ?? {} : {};
      const planOn = plan && planPlace(root, planAt, planId, plans.elsewhere), step = itsStep && planOn ? { ...itsStep, prompt: withPlace(lang, itsStep.prompt, planOn) } : itsStep;
      const planStep = planId && !manual ? 'step:' + planId : null;
      const pieceOf = (s) => {
        const marks = pieceMarks.get(headOf(s.id)) || unmarked;
        return planStep ? { ...marks, step: planStep } : marks;
      };
      const holding = Boolean(file && !manual && !planId);
      // The outgoing view: the prompt the board selected for each conversation, settled by the rules of the version
      // before (see textLinks, the marks, the batch and fingerprint passes): used, and how; gone past by a card of its
      // own conversation; discarded by the person; hidden as other work, or held while its plan's id is not known, which
      // are no settlement; else waiting. It decides nothing on the board any more: the register keeps it, and on the
      // day a project switches to the new rules its uses and cards carry forward (see legacyReasons). Only until then.
      const outgoing = switching ? list : [];
      const discarded = new Set(outgoing.filter((s) => s.promptId && discardedOffer(state, choices, project, s.id, selectedOffer(s))));
      const pending = outgoing
        .filter((s) => (s.prompt || s.restartTooLong) && !s.usedBy && !s.promptOvertaken && !discarded.has(s));
      const hidden = new Set(pending.filter((s) => apart(chainAndStep(s.promptMark), pieceOf(s))));
      for (const s of list) {
        pieces.set(s.id, pieceOf(s));
        holdingOf.set(s.id, holding);
        if (!switching || !s.promptId) continue;
        decisions.set(s.id, s.usedBy ? { as: 'used', by: s.usedHow } : s.promptOvertaken ? { as: 'overtaken', by: 'card' }
          : discarded.has(s) ? { as: 'discarded' }
            : hidden.has(s) ? { as: holding && chainAndStep(s.promptMark).step ? 'held' : 'otherWork' } : { as: 'waiting' });
      }
      infos.push({ key, list, manual, saved, planKey, knownId, file, plan, subtitle, planId, planTitle, planCreated, step, planDoneWhen, planAt, planOn, planArea, holding });
    }
    return { groups, keyOf, formerKeys, chainTask, untied, infos, decisions, pieces, holdingOf, loose };
  };
  let arranged = await arrange();
  // A link the text alone found to a conversation whose prompt its task holds (see holding), and a use of that prompt
  // the text found, wait for a build that knows the plan (R-45 A1, R-47 decision 8): that prompt is kept only to be
  // recovered, and a conversation that opens with the same words may be other work. The pieces are made again without
  // them; what that second arrangement changes is not looked at again in this build.
  const heldPrompt = (s) => Boolean(s?.prompt && arranged.holdingOf.get(s.id) && chainAndStep(s.promptMark).step
    && apart(chainAndStep(s.promptMark), arranged.pieces.get(s.id)));
  const through = sessions.filter((s) => s.parentByText && heldPrompt(byId.get(s.parent)));
  const usedThrough = switching ? sessions.filter((s) => s.usedHow === 'text' && heldPrompt(s)) : [];
  if (through.length || usedThrough.length) {
    for (const s of through) [s.parent, s.parentByText] = [null, false];
    for (const s of usedThrough) [s.usedBy, s.usedHow] = [null, null];
    arranged = await arrange();
  }

  const activeMs = (config.activeDays || 10) * DAY;
  const areas = areasOf(project);
  // The batches a conversation was started with, or went on to with a prompt pasted later (userMarks, see parseSession):
  // these last only while the conversation's file is there, since the summary keeps the first message's mark alone.
  const startedSteps = new Set(sessions.flatMap((s) => [s.mark, ...s.userMarks.map(([, mark]) => mark)]).map(handoverOf)
    .filter((h) => h?.startsWith('step:')));
  let tasks = [];
  const waitingSteps = new Set(); // the batches that a restart prompt waiting in a task not done would start
  const worksOnPlan = []; // { task, planKey, held }: the manual tasks, a conversation of which changed the plan they show; one done only with its plan
  const starts = new Map(); // a manual task's key -> what its start prompt says, but the entry and "done when" (see startPrompt)
  const taskOfConversation = new Map(); // conversation id -> its task, for the review list
  // What the summary keeps (see updateSummary): by conversation, the prompt its task offers first, { prompt, at }, and
  // what of its cards stays.
  const kept = new Map(), cardKept = new Map();
  // The offers of every conversation of the project (see offerEntries), each placed as its task places it: hidden as
  // other work, held while its plan's id is not known, or not hidden (null). One in no task waits nowhere, as other work.
  const entriesOf = new Map();
  for (const s of sessions) {
    const list = offerEntries(project, s);
    if (list.length) entriesOf.set(s.id, list);
  }
  const place = ({ pieces, holdingOf }) => {
    for (const [id, list] of entriesOf) {
      const piece = pieces.get(id);
      for (const e of list) {
        const mark = chainAndStep(e.mark);
        e.hidden = !piece ? 'otherWork' : !apart(mark, piece) ? null : holdingOf.get(id) && mark.step ? 'held' : 'otherWork';
      }
    }
  };
  place(arranged);
  // What settles them: the reasons the register keeps and those found now (see settleOffers), with, on the day the
  // project switches to these rules, the outgoing view's (see legacyReasons).
  const evidence = switching ? legacyReasons(byId, arranged.decisions) : new Map();
  // covered: by offer, the cards and starts of its batch known now that a Put Back takes back (see settleOffers).
  const covered = await settleOffers(project, sessions, [...entriesOf.values()].flat(), evidence, sessions.flatMap(wordsLetGo));
  // Whether an offer waits by its own facts: no reason settles it, and the person has not discarded it.
  const unsettled = (e) => !settled(evidence, e, project.id) && !discardedOffer(state, choices, project, e.conversation, e);
  // A conversation alone, with no plan, manual task, link, mark that links or card, is loose unless the outgoing view
  // selects a prompt of it, and so its offers wait nowhere. But one of them can wait by the rules of 3.3 where that view
  // selects none: after an answer with only a request for Codex, or six answers with no card after it (R-50 I1). Such a
  // conversation is the task of its own chain, as one whose prompt that view selects, when an offer of it waits by its
  // own facts; its piece has no mark, so none of its offers is other work there (see apart). The pieces are made again
  // with them, once. Each is alone in its piece, so no other conversation moves; and no plan can hold their offers,
  // the only placing settleOffers judges apart, so what it found stands. It stays so once a reason settles an offer a
  // task of it showed waiting, with words the server can give back, not discarded: the person can put it back there,
  // as in any task (R-51 E1). One whose offers all have a reason or were discarded, none of them shown that way, or
  // that has none, stays loose.
  const recoverable = (e) => e.text !== undefined && Object.hasOwn(offers.records, e.rid) && Boolean(offers.records[e.rid]?.shown) && settled(evidence, e, project.id)
    && !discardedOffer(state, choices, project, e.conversation, e);
  const alone = new Set([...entriesOf].filter(([id, list]) => !arranged.keyOf.has(id)
    && list.some((e) => unsettled(e) || recoverable(e))).map(([id]) => id));
  if (alone.size) {
    arranged = await arrange(alone);
    place(arranged);
  }
  const { formerKeys, chainTask, untied, infos, decisions, pieces, loose } = arranged;
  const keyOf = keys || new Map();
  for (const [id, key] of arranged.keyOf) keyOf.set(id, key);
  if (moves) {
    const grouping = groupingOf(project);
    for (const [key, entry] of untied) moves.push({ project: project.id, grouping, untie: key, entry });
    for (const [to, from] of formerKeys) moves.push({ project: project.id, grouping, to, from });
    if (!sameValue(plans.places, Object.fromEntries(placesIn(state, project.id)))) moves.push({ project: project.id, places: plans.places });
  }
  // For the register (see recordOffers): the offers the tasks show waiting, the notice of one too long included, and
  // those a task holds, by their records; and the words shown waiting, by record and digest (waitingWords), which tell
  // a fork's copy with other words from the offer it copied.
  const shownKeys = new Set(), heldIds = new Set(), waitingWords = new Set();
  // The name each plan gives its task, and how many plans of the project give it: one that two of them give would not tell
  // their tasks apart, and leaves both the names of their files.
  const nameByPlan = ({ manual, planTitle, subtitle }) => (manual ? '' : planTitle || nameFromTitle(subtitle || '')), givenBy = new Map();
  for (const x of infos) { const name = nameByPlan(x).toLowerCase(); givenBy.set(name, (givenBy.get(name) || 0) + 1); }
  // The id each plan goes by where something names it by its id, a card of another task or a commit: the one it is known by.
  // A plan known by its file's name, as one only in a worktree, goes by the id that file gives, unless another plan has it
  // too: nothing says then which of the two is meant. A commit can also name an id the plan had before (idsOf).
  const having = new Map(); // id -> the keys of the plans that have it
  for (const { plan, planKey, knownId, planId } of infos) {
    const id = plan && (knownId ?? planId);
    if (id) having.set(id, (having.get(id) ?? new Set()).add(planKey));
  }
  const idOf = ({ knownId, planId }) => knownId ?? (having.get(planId)?.size === 1 ? planId : null);
  const batchesOf = new Map(infos.filter((x) => !x.manual && x.plan?.batches && idOf(x)).map((x) => [idOf(x), x.plan.batches]));
  const idsOf = (id) => [id, ...[...plans.former].flatMap(([old, now]) => (now === 'plan:' + id && old.startsWith('plan:') ? [old.slice('plan:'.length)] : []))];
  // Not for the brief, which shows no such warning and, being a new process each time, would read the whole history.
  const late = BRIEF ? new Map() : await lateBatches(root, [...new Map(infos.filter((x) => x.planAt && x.plan?.open.length && idOf(x))
    .map((x) => [x.planAt, { at: x.planAt, ids: idsOf(idOf(x)), open: x.plan.open }])).values()]);
  // Only for the page, as the round of a review.
  const method = found?.registers ? await methodOf(root ?? project.path) : null, writing = method?.manifest ? await reviewsInWriting(method.root, method.manifest, found.registers) : new Map();
  for (const info of infos) {
    const { key, list, manual, saved, planKey, knownId, file, subtitle, planId, planTitle, planCreated, step, planDoneWhen, planAt, planOn, planArea } = info;
    // A plan its words had closed (see closedInWords) is read as the version before the upgrade read it, reason and count
    // included, until a conversation of the task begins after it (see wordsUntil in STATE_MIGRATIONS): from then on it
    // is as open as its signs say. Worked out at every reading and saved nowhere, so that a plan or a conversation that
    // cannot be read for a while, and a choice of the person, count as for any other plan.
    const inWords = info.plan?.closedInWords, plan = inWords && list.every((s) => timeOf(s.ts0) < timeOf(state.wordsUntil)) ? { ...info.plan, ...inWords } : info.plan;
    const latest = list[list.length - 1]; // none for a manual task not started yet, nor for a plan nobody works on
    // The restart prompts still waiting, the latest offered first: by the time each was offered (see offerEntries), not
    // by the last activity of its conversation, which a later answer moves on, as a card that waits with no prompt; at
    // one moment, the one whose conversation id sorts last, as for the cards. Every offer of the task's conversations is
    // judged by itself: two blocks of one answer, two conversations that each left one, one whose conversation Claude
    // Code has deleted, which the register keeps. One waits until a reason of its own settles it (see settleOffers) or
    // the person discards it, and while its task can place it: one whose mark starts other work than its
    // conversation's piece (see apart), as a prompt for new work offered at the end of a plan's batch, waits nowhere, as
    // that work is no task yet; one for a batch of a plan whose id is not known waits nowhere either, held until it is.
    // In a plan's task the piece's step is that plan, by the id its header gives (see analyzePlan), whatever batch the
    // piece started with, or none; in a manual task, and where the plan's id is not known, the piece is compared by its
    // own marks. Resume takes the first, and the summary keeps its text, the same one. One too long to keep is not lost
    // in silence: once its conversation is gone, the task says so until a newer prompt takes its place.
    const entries = list.flatMap((s) => entriesOf.get(s.id) || []);
    const waits = (e) => !e.hidden && unsettled(e);
    // A fork's copy of an offer is that offer, by the same id and words (see offerIdOf): it shows once, in the
    // conversation it was offered in while that one shows it, else in a fork that does (B59). An old discard of one of
    // them hides it there only (R-49 decision 8), so the other still shows it.
    const once = new Map();
    for (const e of entries) {
      if (e.hidden === 'held') heldIds.add(e.rid);
      if (!waits(e)) continue;
      const other = once.get(e.key);
      if (!other || (e.conversation === e.source && other.conversation !== other.source)) once.set(e.key, e);
    }
    const newestFirst = (a, b) => Date.parse(b.display) - Date.parse(a.display) || idOrder(b.s, a.s)
      || (a.rid < b.rid ? 1 : a.rid > b.rid ? -1 : 0);
    const offered = [...once.values()].sort(newestFirst);
    const leading = offered[0];
    if (leading) kept.set(leading.conversation, { prompt: leading.text, at: leading.at || leading.display });
    // A plan's file can be missing for a while, as on a branch without it, and its id is then not known: a step prompt
    // held meanwhile may be that plan's next batch, which the id shows again once the file is back. The register keeps
    // what it kept of it; the summary keeps the text it already holds of it too, for a version before this one.
    for (const e of entries) {
      if (e.hidden === 'held' && !kept.has(e.conversation) && summary.entries[e.conversation]?.restartPrompt === e.text) {
        kept.set(e.conversation, { prompt: e.text, at: e.at || e.display });
      }
    }
    const restarts = offered.filter((e) => e.text !== undefined)
      // `gone`: the conversation is deleted, and a discarded prompt loses the text kept of it, so discarding it cannot
      // be undone (the page says so).
      .map((e) => ({ sessionId: e.conversation, offerId: e.id, digest: e.digest, title: conversationName(e.s), ts: e.display,
        prompt: e.text, ...(e.s.gone && { gone: true }) }));
    // The prompts Zordon settled by itself, which the person can put back (see putBack): each with a reason of its own
    // that the person has not taken back, in the task its mark belongs to, not discarded, and with words the server can
    // still give back, from its file or from the register (section 3.7 of the prompts plan). Once, as the prompts
    // waiting, newest first. Each says why, by the kind of each reason and the conversation a paste or a start is in,
    // with how many cards or starts of its batch it takes back (count, R-51's decision on what it dismisses), and
    // `check`, the fingerprint of the reasons a Put Back takes back, so that one sent from a page drawn before Zordon
    // found another reason, or another card or start, is refused rather than take back what the person has not seen. The
    // cards and starts go into it by how many and the latest, which tell them apart as they only grow at the end, so that
    // no list is copied for a prompt nobody puts back (R-51 D3); the Put Back lists them all (see keys).
    const closedOnce = new Map();
    for (const e of entries) {
      if (e.hidden || e.text === undefined || !settled(evidence, e, project.id) || discardedOffer(state, choices, project, e.conversation, e)) continue;
      const other = closedOnce.get(e.key);
      if (!other || (e.conversation === e.source && other.conversation !== other.source)) closedOnce.set(e.key, e);
    }
    const closedRestarts = [...closedOnce.values()].sort(newestFirst).map((e) => {
      const reasons = activeReasons(evidence, e.rid, e.digest, project.id), kinds = new Set(reasons.map((x) => x.kind));
      const covers = (covered.get(e.key) || []).filter((c) => kinds.has(c.kind));
      const check = fingerprint([...reasons.map(reasonKey), ...covers.map((c) => `${c.last}\n${c.count}`)].sort().join('\n'));
      const keys = () => [...new Set([...reasons.map(reasonKey), ...covers.flatMap((c) => c.keys())])].sort();
      if (found?.closed) found.closed.set(`${e.conversation}\n${e.id}\n${e.digest}`, { rid: e.rid, keys, check, text: e.text });
      const why = new Map();
      for (const x of reasons) {
        const where = x.kind === 'paste' || x.kind === 'batch' ? byId.get(x.in) : null;
        const title = where ? conversationName(where) : null, count = covers.find((c) => c.kind === x.kind)?.count;
        why.set(`${x.kind}\n${title}`, { kind: x.kind, ...(title && { title }), ...(count && { count }) });
      }
      return { sessionId: e.conversation, offerId: e.id, digest: e.digest, title: conversationName(e.s), ts: e.display,
        head: (e.text.split('\n').find((l) => l.trim()) || '').trim().slice(0, 160), why: [...why.values()], check,
        ...(e.s.gone && { gone: true }) };
    });
    for (const e of offered) {
      if (e.text !== undefined || e === leading) shownKeys.add(e.rid);
      if (e.text !== undefined) waitingWords.add(e.key);
    }
    // A finished plan closes its task by itself. One whose method header says done closes it even with a restart prompt
    // still waiting: that status is written on purpose, and a prompt left over, which nobody may ever paste, must not
    // keep finished work in progress. The prompt stays in the task, for its panel and Resume. Any other finished plan
    // stays where it is while a prompt waits: one closed by the signs in its text, or by its words, is finished only as
    // far as its text can be read so, and one its header dropped is no finished work.
    const closedByPlan = Boolean(plan?.finished && (!restarts.length || plan.closedAs === 'done'));
    const automatic = closedByPlan ? 'done' : !latest ? 'todo' : Date.now() - Date.parse(latest.ts1) < activeMs ? 'doing' : 'stalled';
    const byPlan = nameByPlan({ manual, planTitle, subtitle }), byPlanAlone = givenBy.get(byPlan.toLowerCase()) === 1;
    // The batch a card names (see batchesNamed): of this task's plan as read here, else of the other plans, by the id the
    // card gives or the one that plan has now.
    const batchNamed = (id, code) => {
      const now = plans.former.get('plan:' + id)?.slice('plan:'.length) ?? id, ofPlan = [id, now].includes(planId ?? knownId);
      const batch = (ofPlan ? plan?.batches : batchesOf.get(now))?.find((b) => b.code === code);
      return batch && { ...batch, own: ofPlan };
    };
    const facts = factsOf(saved, list, file, !manual && byPlanAlone && planTitle || '', manual ? null : plan?.batches, batchNamed, overview, lang, automatic, closedByPlan);
    for (const id of facts.waitCards) cardKept.set(id, 'wait');
    if (facts.latestCard) cardKept.set(facts.latestCard, 'whole');
    // Its name: the one the page gave it, or the title in its plan's header, or a card's (see factsOf); else, as before
    // the cards, "untitled" for a manual task, the title written in the plan (see nameByPlan), or the plan's file, or
    // the title Claude Code gave its latest conversation that has one, this last only for a task none of whose
    // conversations left a card. A card is where Claude names the work: a task that had one and still has no name is
    // untitled rather than named after one of its conversations. A conversation with no title of Claude's, as one that
    // starts by pasting a prompt, would name the task after the words of that prompt: its first message names the task
    // only when none of its conversations has a title (a summary entry written before aiTitle counts as having none).
    const namedByPlan = byPlanAlone && (!facts.title || facts.title === planTitle) && byPlan;
    const label = facts.title || (manual ? lang.t('task.untitled') : file ? namedByPlan || humanize(file)
      : facts.latestCard ? lang.t('task.untitled') : titleOf(list.findLast((s) => s.title) || latest, 60));
    // The check: the batches the plan still leaves open that a commit closed (see lateBatches).
    const check = late.get(planAt) || [];
    // The ids of its plan, for the batches a review is shown under (see reviewBatches).
    const itsPlans = idOf(info) ? idsOf(idOf(info)) : [];
    for (const s of list) taskOfConversation.set(s.id, { key, label, plans: itsPlans });
    const { status, goal } = facts;
    const stepMark = step && `step:${planId}/${step.code}`;
    const waitingHere = offered.filter((e) => e.text !== undefined).map((e) => handoverOf(e.mark));
    if (status !== 'done') for (const mark of waitingHere) waitingSteps.add(mark);
    // Prompts left more than three days before the task's latest activity have probably been overtaken.
    const ready = status === 'doing' ? restarts.filter((r) => Date.parse(latest.ts1) - Date.parse(r.ts) < 3 * DAY).length : 0;
    // The title written in the plan is here already, as the subtitle: the task it names counts by its file's name, as when
    // that was its name, or the same words would count twice and a task whose area nobody chose could change area.
    const counted = namedByPlan && !planTitle ? humanize(file) : label;
    // A plan's own header says its area, before the words of the titles do.
    const autoArea = (planArea && areas.find((a) => a.declared === planArea)?.id) || guessArea(areas, [counted, subtitle, file, ...list.map((s) => titleOf(s))].filter(Boolean).join('\n'));
    // An area the user chose wins, '' included ("no area"); one that no longer exists counts as no choice.
    const areaChosen = saved.area === '' || Boolean(areaNow(areas, saved.area));
    const effectiveDue = facts.due || liveGoal(overview, goal)?.effectiveDue || null;
    // The fields that change with who reads the plan. ofPlan: its own card, and the manual task that stands for it, which is
    // known once they are all built (see plansOnce); any other manual task has its own words, and writes nothing there.
    // readyWhen: what a plan with the method's header says is what counts: a card leaves it out, and what the page saved stays
    // in the state, for a plan that says nothing. planAt: the copy of the plan this is read from, with the id it gives, when
    // its header can be written from the page (see writePlan), which is not in a commit nor outside the project's folder. conflicts: the fields whose joined tasks chose differently:
    // every value, the shown one included, each once with the keys that saved it (see absorb), kept until the person chooses;
    // of a wait's date, only those of the wait now on.
    const held = (ofPlan) => {
      const said = ofPlan ? planDoneWhen : null;
      return { readyWhen: said ?? facts.readyWhen, readyFromPlan: said !== null,
        planAt: ofPlan && plan?.header && plan.noBatches !== 'unread' && planAt && !leadsOut(planAt) ? planAt : null, planId: ofPlan ? planId : null,
        // The reviews of its plan booked and not written yet, each with its name and its batches (see reviewsInWriting).
        writing: (ofPlan && writing.get(planId)) || [],
        conflicts: Object.entries(saved.conflicts || {}).map(([field, values]) => ({ field, values: offeredValues(field, values, facts.wait) }))
          .filter((c) => c.values.length && !(c.field === 'readyWhen' && said !== null)) };
    };
    if (manual) starts.set(key, { title: facts.title, notes: saved.notes, goal, kind: noteKind(saved) });
    tasks.push({
      key,
      label,
      subtitle: namedByPlan ? null : subtitle, // the plan's heading, which would say its title again
      file,
      manual,
      // Why the plan is finished: the words it closed itself with, or the status its header closed it with, since a count
      // of batches would tell a dropped plan, "2 of 5 batches done", as work finished; else the count.
      plan: plan && { finished: plan.finished,
        why: plan.sentence || (plan.closedAs ? lang.t(CLOSED_AS[plan.closedAs])
          : plan.finished ? lang.t('plan.batchesDone', { done: plan.done, total: plan.total }) : null),
        done: plan.done, total: plan.total, header: Boolean(plan.header),
        // A plan its header closed as dropped is not finished work: the task panel says so in a sentence of its own.
        dropped: plan.closedAs === 'dropped',
        // The batch to work on now, { code, title }, for the board's large card, and why a plan counts no batch
        // (see headerStatus).
        next: plan.next ?? null, noBatches: plan.noBatches ?? null, phases: plan.phases ?? [],
        // Where the plan is, when it is not in the project's folder (see planPlace).
        on: planOn,
        // All of them by name, for the panel of the window, with whether each waits for the person (see factsOf), and
        // which one the plan's next step names, that Claude alone can close, and the print a click sends back (see editBatch).
        batches: plan.batches?.map(({ waitingFor, ...b }) => ({ ...b, print: batchPrint({ waitingFor, ...b }), ...(step && step.code === b.code && { next: true }), ...((manual ? waitingFor : facts.wait?.batches?.some((w) => w.code === b.code && w.id)) && { waits: true }) })) ?? null },
      closedByPlan,
      check,
      // The next step its plan leaves, { prompt, code, title, digest }, for the panel's button, which sends back the
      // digest of the words shown: until a conversation has the mark it ends with, or a restart prompt that waits ends
      // with it, or the same work would be offered twice.
      // Which task offers it, and with which words, is settled once they are all built (see plansOnce).
      nextStep: step && !startedSteps.has(stepMark) && !waitingHere.includes(stepMark) ? { ...step, mark: stepMark } : null,
      // What the task panel gives to copy for Claude about that check, in the words of Today's entry (see planRequest).
      checkRequest: check.length ? planRequest(lang, file, check.map((c) => c.code)) : null,
      conversations: list.length,
      first: list[0]?.ts0 || null,
      last: latest?.ts1 || null,
      // A conversation Claude Code has deleted cannot be opened: the page offers no button for it.
      lastConversation: latest ? { sessionId: latest.id, title: conversationName(latest), ...(latest.gone && { gone: true }) } : null,
      status,
      statusChosen: facts.statusChosen,
      // The facts of the cards: "Where we are" of the latest, { text, at }; the wait while the task waits, { id, what,
      // since, by, dateNeverAsked }, with every thing waited for in `batches` when batches of its plan wait (see
      // factsOf); whether a card was left without a goal ever decided; the fields left out, { at, field, text }.
      where: facts.where,
      wait: facts.wait,
      goalNeverAsked: facts.goalNeverAsked,
      cardProblems: facts.problems,
      ...held(!manual),
      notes: saved.notes || '',
      priority: saved.priority || 'normal',
      due: facts.due,
      effectiveDue,
      days: daysTo(effectiveDue),
      goal,
      area: areaChosen ? areaNow(areas, saved.area)?.id ?? null : autoArea,
      areaChosen,
      autoArea,
      usage: usageReport(list.reduce((t, s) => addUsage(t, s.usage), {})),
      restarts,
      closedRestarts,
      lostRestart: leading && leading.text === undefined
        ? { offerId: leading.id, title: conversationName(leading.s), ts: leading.display } : null,
      ready,
      reviews: 0, // counted below, once the reviews are known
      // The review round still to apply, { ref, done, total, next, batches }, or null (see roundOf). Only for the page, which
      // alone draws it, and only for a task not done: a finished task's old rounds would cost a reading of their files
      // at every build, for a bar nobody sees.
      round: found?.registers && status !== 'done' ? await roundOf(root, list, found.registers, itsPlans) : null,
      history: list.slice(-40).reverse().map((s) => ({ sessionId: s.id, title: conversationName(s), ts: s.ts1, ...(s.gone && { gone: true }) })),
      // Its facts as they are now, what its cards decided included, and the person's notes, which only the page writes:
      // a prompt from the page's choices alone would start the work again from instructions a card has replaced. Composed
      // once the entries are read, below.
      startPrompt: null,
      // The bug or proposal it is about, { kind, number }, or null (see tieEntries).
      entry: taskEntry(saved),
      // The kind of the quick note it started as, bug or proposal, or null (see noteKind).
      kind: noteKind(saved),
      // A quick note's words as the person saved them, in its record: its label can be a card's title (see tieEntries).
      // titleAlone: it holds nothing else of theirs (see isTitleAlone).
      ...(noteKind(saved) && { noteWords: typeof saved.title === 'string' ? saved.title : '', titleAlone: isTitleAlone(saved) }),
      // When a manual task was made; and, of a plan nobody works on yet, the day its header gives, as it began here.
      created: manual ? saved.created || null : !latest && planCreated ? startOfDay(planCreated) : null,
      score: 0,
    });
    if (manual && file && (status !== 'done' || plan?.finished) && list.some((s) => s.planKey === planKey && s.planEdited)) worksOnPlan.push({ task: tasks.at(-1), planKey, held: held(true) });
  }
  tasks = plansOnce(tasks, worksOnPlan, waitingSteps, (key) => Boolean(state.tasks[`${project.id}|${key}`]) || formerKeys.has(key));
  // aside: its offers that wait and that no task shows, for what the signals become (see outcomeOf).
  for (const s of found?.conversations ? alive : []) {
    const aside = (entriesOf.get(s.id) || []).filter((e) => e.hidden && unsettled(e)).map(({ id, hidden }) => ({ id, hidden }));
    found.conversations.set(s.id, { project: project.id, key: taskOfConversation.get(s.id)?.key ?? null, title: titleOf(s), file: s.file, aside });
  }
  // Before the summary is updated, which can let go of the text a held prompt keeps (see recordOffers).
  const latest = latestReadOf(byId.keys(), epoch);
  // A prompt of a conversation in no task waits nowhere, as one for other work.
  const otherWork = (id, mark) => !pieces.has(id) || apart(chainAndStep(mark), pieces.get(id));
  recordOffers(project, alive, byId, decisions, shownKeys, latest, otherWork, { evidence, heldIds, waitingWords, switching });
  if (found) found.imports.push(...legacyInventory(byId, latest, alive, epoch));
  updateSummary(project, alive, byId, kept, cardKept, latest, switching);
  const reviews = await pendingReviews(project, sessions, taskOfConversation, found?.registers);
  // Counted in one pass over the reviews: a task that went over all of them would cost, with thousands of tasks each
  // with a review, millions of comparisons at every reading.
  const reviewsOf = new Map(); // task key -> how many reviews it waits for
  for (const r of reviews) reviewsOf.set(r.key, (reviewsOf.get(r.key) || 0) + 1);
  for (const f of tasks) {
    f.reviews = reviewsOf.get(f.key) || 0;
    f.score = score(f, Boolean(liveGoal(overview, f.goal)));
  }
  // Latest activity first; a manual task not started yet sits where its creation date puts it. Two tasks that end at
  // the same moment, as a fork and its original, whose answer the fork copies with its time, go in the order of their
  // keys: the order a build makes them in follows the order the files were read in, and the brief and the page could
  // list them differently.
  tasks.sort((a, b) => (b.last || b.created || '').localeCompare(a.last || a.created || '')
    || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
  // The bugs and the proposals, with the tasks they are now (see tieEntries).
  const seen = found && [];
  const tied = tieEntries(project, registers, tasks, chainTask, seen);
  // Each tie goes with the reading of the registers it rests on, which must still hold when it is written (see writeTies).
  for (const t of seen || []) found.ties.push({ ...t, reading });
  // A manual task starts with the entry it is tied to as this reading of the registers shows it, the tie seen now
  // included: a note whose label is in its file is registered, and starts as its entry, also before the tie is saved. And
  // it is done when its panel says, which can be the plan's words (see plansOnce).
  const all = (kind) => places[kind].map((x) => x.file), fileWith = new Map(); // an entry -> the file it is in
  for (const kind of Object.keys(places)) for (const r of registers[kind].rows ?? []) if (r.number !== null && r.file) fileWith.set(entryKey({ kind, number: r.number }), r.file);
  for (const t of tasks) {
    if (!t.manual) continue;
    const entry = tied.get(t.key) ?? null, start = starts.get(t.key), kind = entry?.kind ?? start?.kind, held = entry && fileWith.get(entryKey(entry));
    t.startPrompt = startPrompt(lang, t.key.slice(5), { ...start, readyWhen: t.readyWhen, entry }, overview, held ? [held] : kind && all(kind));
  }
  // How many notes Register all takes now: as many of the oldest as fit in its prompt (see registerAllPrompt), none
  // while the register cannot be read, as its labels could not be either, nor with more than one file, where each note is asked its own.
  for (const [kind, register] of Object.entries(registers)) {
    register.registerAll = register.state === 'ok' && !register.files && register.notes.length ? registerAllPrompt(lang, kind, register.notes, register.file).count : 0;
  }
  const total = usageReport(sessions.reduce((t, s) => addUsage(t, s.usage), {}));
  return { id: project.id, name: project.name, path: project.path,
    // Where its plans are, and whether its manifest says it (plansFrom), which the page shows and does not change.
    plans: named.fromManifest ? named.patterns.join(', ') : project.plans ?? '', plansFrom: named.fromManifest, areas, goals: goalsOf(project, overview),
    // And those of its bugs and proposals, with the names the page has for them.
    // Of its bugs and its proposals too, by kind (placesFrom): see placeSaidByManifest.
    bugs: places.bug.map(({ file, name }) => ({ file, name })), proposals: places.proposal.map(({ file, name }) => ({ file, name })),
    placesFrom: Object.fromEntries(Object.keys(places).map((kind) => [kind, placeSaidByManifest(project, kind, named.fromManifest)])),
    git: await gitHealth(project), conversations: sessions.length, loose, usage: total, reviews, tasks, registers, tied };
}

// Where the copy of a plan that was read is, for the page and for who starts its next step: { branch, folder }, null for one in
// the project's folder. at is its path from there, null for one read from a commit, which has no folder; folder is the worktree's own, by
// its path from the project's folder, with outside when it leads out of it.
function planPlace(root, at, id, { copies, trees }) {
  if (at === null) return { branch: copies.get(id).branch, folder: null };
  const tree = treeOf(trees, path.join(root, at)), folder = tree && path.relative(root, tree.folder);
  return tree ? { branch: tree.branch, folder: folder.split(path.sep).join('/'), ...(leadsOut(folder) && { outside: true }) } : null;
}
// The prompt of a plan's next step with where the plan is, before its mark: started in the project's folder, the conversation would
// not find it.
function withPlace(lang, prompt, { branch, folder }) {
  const last = prompt.lastIndexOf('\n') + 1;
  return `${prompt.slice(0, last)}${lang.t(folder ? 'step.inWorktree' : 'step.onBranch', { branch, folder })}\n${prompt.slice(last)}`;
}

// The tasks with each plan nobody works on in sight once, and each next step offered once. A manual task that changed the
// plan stands for it, and the plan's own card, which has no conversation, is left out: not once that task is done and the
// plan is not, or its batches still to do would be in sight nowhere, nor when the plan waits for the person or they
// have written on its card (hasChoices), as no other card would show it. A task that only read the plan is about
// other work. Of two that changed it, the one worked on last stands for it. The one that stands for a plan reads it and
// writes in it as the plan's own card does: it takes what the plan holds (held, see buildProject), and no other manual task
// does. The next step is offered by the plan's card or by the task that stands for it, there with the task's mark too, so
// that the conversation it starts is in that task; by none while a restart prompt that starts the same batch waits in a
// task not done (waitingSteps).
function plansOnce(tasks, worksOnPlan, waitingSteps, hasChoices) {
  const cards = new Map(tasks.filter((t) => !t.manual).map((t) => [t.key, t]));
  const standsFor = new Map(); // what a plan is known by -> the manual task that stands for it, { task, held }
  for (const { task, planKey, held } of worksOnPlan) {
    const card = cards.get(planKey), other = standsFor.get(planKey);
    if (card && (card.conversations > 0 || card.wait || hasChoices(card.key))) continue;
    if (!other || (task.last || '') > (other.task.last || '')) standsFor.set(planKey, { task, held });
  }
  const standing = new Set([...standsFor.values()].map(({ task, held }) => Object.assign(task, held)));
  for (const t of tasks) {
    if (!t.nextStep) continue;
    const { mark, prompt, ...step } = t.nextStep;
    if (waitingSteps.has(mark) || (t.manual && !standing.has(t))) { t.nextStep = null; continue; }
    const last = prompt.lastIndexOf('\n') + 1;
    const words = t.manual ? `${prompt.slice(0, last)}(${MARK_NAMES[0]}, ${t.key.replace(':', ' ')})\n${prompt.slice(last)}` : prompt;
    t.nextStep = { ...step, prompt: words, digest: digestOf(words) };
  }
  return tasks.filter((t) => t.manual || t.conversations > 0 || !standsFor.has(t.key));
}

// Whether Codex has answered: the answer file exists and says something. Booking a review creates the file at once
// with only "<!-- in attesa di revisione -->", so comments and blank space are no answer; any text is one, a
// cancelled review ("Esito: ANNULLATA") included. The start of the file is enough to tell.
async function answered(file) {
  const fh = await fsp.open(file).catch(() => null);
  if (!fh) return false;
  try {
    const { buffer, bytesRead } = await fh.read({ buffer: Buffer.alloc(4096), position: 0 });
    return buffer.subarray(0, bytesRead).toString('utf8').replace(/<!--[\s\S]*?(?:-->|$)/g, '').trim() !== '';
  } catch { return false; } finally { await fh.close(); }
}

// Review requests for Codex still to be pasted: the answer file they ask for (…/feedback-R-123.md) has no answer yet.
// A request that names no answer file, or none that can be told, stays until it is discarded.
async function pendingReviews(project, sessions, taskOfConversation, used) {
  const out = [];
  for (const s of sessions) {
    if (!s.review || state.discarded[s.id + ':review']) continue;
    const verdict = verdictOf(s.review); // the answer file the request asks for, not another it names (R-56 C1)
    if (verdict?.file && await answered(path.join(project.path, verdict.file))) continue;
    const task = taskOfConversation.get(s.id);
    out.push({ sessionId: s.id, title: conversationName(s), ts: s.ts1, prompt: s.review,
      id: verdict?.ref || null, key: task?.key || null, taskLabel: task?.label || null,
      // The batches its request names, for the page alone, which shows it under them (see reviewBatches).
      batches: used && verdict?.file && task ? await reviewBatches(project.path, verdict.file, verdict.ref, used, task.plans) : [] });
  }
  return out.sort((a, b) => b.ts.localeCompare(a.ts));
}

// ---------- plan limits: Codex's from its own conversation files, Claude's from Anthropic ----------

const duration = (lang, minutes) => (minutes % 1440 === 0 ? lang.t('limits.days', { count: minutes / 1440 })
  : lang.t('limits.hours', { count: minutes / 60 }));
// The windows a plan has: five hours and seven days, in minutes.
const PLAN_WINDOWS = new Set([5 * 60, 7 * 1440]);
// A reading older than this is named with its time in the brief and the notification (decision 10 of the limits plan):
// a figure read an hour ago may no longer hold.
const READING_FRESH = 15 * 60000;

// A plan as the page and the brief show it, from a reading { at, windows: [{ minutes, pct, resetsAt }] } (times in
// milliseconds): its windows, the time of the reading and whether that is older than READING_FRESH (stale), or, with no
// reading or none of its windows usable, no windows and why: `reason`, 'unavailable' unless the caller knows better.
// What is worked out from the clock holds as this is written: `at`, the time of the reading, and `resets`, the restart
// of each window, are the times themselves, for a page that stays open and works it out again as the minutes pass.
function planOf(lang, name, reading, reason = 'unavailable') {
  const limits = (reading?.windows || []).map(({ minutes, pct, resetsAt }) => {
    const raw = new Date(resetsAt);
    if (!Number.isFinite(pct) || !resetsAt || isNaN(raw)) return null;
    // Past its restart time, the reading is about a window that is over: say so instead of showing an old number. The
    // time itself decides, not the minute shown: a window due in ten seconds is not over yet (R-58 E1).
    const isReset = raw <= new Date();
    const shown = new Date(Math.round(raw / 60000) * 60000); // to the minute: 00:49:59 reads as 00:50
    return { window: duration(lang, minutes), pct: Math.round(pct), isReset, resetsAt: isReset ? null : dayAndTime(lang, shown), resets: raw.getTime() };
  }).filter(Boolean);
  const at = new Date(reading?.at);
  return limits.length && !isNaN(at) ? { name, at: at.getTime(), polledAt: dayAndTime(lang, at), stale: Date.now() - at > READING_FRESH, limits, reason: null }
    : { name, at: null, polledAt: null, stale: false, limits: [], reason };
}

// Claude Code keeps its limits nowhere on disk: Anthropic gives them at this address to the login Claude Code saved on
// the computer (measured on 2026-12-21). The address is fixed here, never taken from the page nor the environment, and
// the login goes nowhere else. It is an internal address, which can change: an answer not understood is 'unavailable'.
const CLAUDE_USAGE = 'https://api.anthropic.com/api/oauth/usage';
// At most one attempt every five minutes, failed ones included (proposal 1): an attempt reads the login and asks.
const CLAUDE_EVERY = 5 * 60000;
// Where macOS keeps the login: the Keychain, read by its own command at a fixed path, never one found in PATH.
const KEYCHAIN = ['/usr/bin/security', ['find-generic-password', '-s', 'Claude Code-credentials', '-w']];
// The answers of that command that mean the Mac did not let it read (decision 9): the person refused the permission
// window (51, errSecAuthFailed; 128, errSecUserCanceled), or the Mac cannot show one (36, errSecInteractionNotAllowed).
// 44, errSecItemNotFound, is the only one that sends to the file instead. Codes of macOS's own errors, as the command
// returns them; only 44 was seen on a real Mac.
const KEYCHAIN_REFUSED = new Set([36, 51, 128]);
const LOGIN_MAX = 256 * 1024; // a login saved with those of other services is a few KB
const USAGE_MAX = 1024 * 1024;
const LIMITS_FILE = path.join(DATA, 'claude-limits.json');
const LIMITS_VERSION = 1;
const CLAUDE_REASONS = ['noPlan', 'noLogin', 'notYet', 'unavailable', 'blocked'];
// Read each time: the page can turn it off while the server runs. Anything but false, as a config.json written by
// hand, leaves it on, as it is from the start (decision 5).
const claudeOn = () => config.claudeLimits !== false;
// Whether Claude's limits are asked for and shown now: not before the guide of the first start is done, since it is
// there that the person is told of them and can turn them off.
const claudeWanted = () => claudeOn() && !guideOpen(config);

// A saved time is usable when it is a finite number that JavaScript turns into a date (1e20 is finite and is none).
const validTime = (t) => Number.isFinite(t) && !isNaN(new Date(t));
const validWindow = (w) => PLAN_WINDOWS.has(w?.minutes) && Number.isFinite(w.pct) && w.pct >= 0 && w.pct <= 100
  && validTime(w.resetsAt) && w.resetsAt > 0;

// What is known of Claude's limits, { attemptAt, reading, reason }, kept in data/claude-limits.json so that a restart neither
// asks again before five minutes nor forgets a reading (decision 11), and so that the brief, a process of its own,
// shows the last reading without asking. attemptAt: when the last attempt started, however it ended; reading: the last
// one Anthropic gave, { at, windows }, kept when a later attempt fails; reason: why the last attempt gave no reading,
// null after one that did. 'noPlan' drops the reading, the account having no such limits; 'blocked' stops the attempts
// until the person asks again, after a restart too (see checkClaude). Nothing of the login is ever kept. A file that
// cannot be read, of another version or with any field out of shape counts as absent.
function loadClaude() {
  const none = { attemptAt: null, reading: null, reason: null };
  let saved;
  try { saved = JSON.parse(fs.readFileSync(LIMITS_FILE, 'utf8')); } catch { return none; }
  const { attemptAt = null, reading = null, reason = null } = saved ?? {};
  const windows = reading?.windows;
  const valid = saved?.version === LIMITS_VERSION && (attemptAt === null || validTime(attemptAt))
    && (reason === null || CLAUDE_REASONS.includes(reason)) && !(reason === 'noPlan' && reading)
    && (reading === null || (validTime(reading?.at) && Array.isArray(windows) && windows.length >= 1
      && windows.every(validWindow) && new Set(windows.map((w) => w.minutes)).size === windows.length));
  if (!valid) return none;
  return { attemptAt, reason, reading: reading && { at: reading.at,
    windows: windows.map(({ minutes, pct, resetsAt }) => ({ minutes, pct, resetsAt })) } };
}
let claude = loadClaude();
// When the last attempt started by a clock that only moves forward, performance.now(), null when none counts: within a
// run the five minutes are counted by it, never by the computer's clock, which can be set back or forward (R-59 C1).
// attemptAt, the computer's time, is kept on disk for a restart only: then the time gone since it counts, and a start
// ahead of the clock, which tells nothing of the time gone, counts as made at startup, so the next attempt waits five
// minutes from there and never comes at once.
let claudeStarted = claude.attemptAt === null ? null : performance.now() - Math.max(0, Date.now() - claude.attemptAt);
// The attempt under way, which every request arriving meanwhile shares, whatever its language; and the count of the
// times the reading was turned off, by which an attempt started before knows that what it got is no longer wanted.
let claudeAttempt = null, claudeEpoch = 0;

// Saved as it is now; settled once on disk or refused. Should the disk refuse, the file keeps what it had, the memory
// keeps the new reading and its clock, and the attempts go on as if it had been written (decision 11).
function saveClaude() {
  return writeJson(LIMITS_FILE, { version: LIMITS_VERSION, ...claude })
    .catch((e) => console.error(ownLanguage().t('log.limitsNotSaved', { file: LIMITS_FILE, problem: e.message })));
}

// The file where Claude Code keeps the login when there is no Keychain, or the Keychain refused it: its text, { text },
// or why there is none, { reason }. Opened without waiting, so that a pipe in its place cannot hold the attempt.
async function credentialsFile() {
  let handle;
  try { handle = await fsp.open(path.join(os.homedir(), '.claude', '.credentials.json'), fs.constants.O_RDONLY | (fs.constants.O_NONBLOCK || 0)); }
  catch (e) { return { reason: e.code === 'ENOENT' ? 'noLogin' : 'unavailable' }; }
  try {
    const st = await handle.stat();
    return st.isFile() && st.size <= LOGIN_MAX ? { text: await handle.readFile('utf8') } : { reason: 'unavailable' };
  } catch { return { reason: 'unavailable' }; } finally { await handle.close().catch(() => {}); }
}

// The access key of a saved login, { token }, or why there is none to use, { reason }. Claude Code writes the login as
// { claudeAiOauth: { accessToken, refreshToken, expiresAt (milliseconds), … } }, beside those of other services. Only
// the access key is taken, never the one that renews it: Zordon never renews the login (decision 6), which would log
// Claude Code out. A key goes into a header, so one with characters a header does not allow is no key.
function loginIn(text) {
  let saved;
  try { saved = JSON.parse(text); } catch { return { reason: 'unavailable' }; }
  if (!saved || typeof saved !== 'object' || Array.isArray(saved)) return { reason: 'unavailable' };
  const login = saved.claudeAiOauth;
  if (login === undefined || login === null) return { reason: 'noLogin' };
  if (typeof login.accessToken !== 'string' || !/^[\x21-\x7e]{1,4096}$/.test(login.accessToken) || !Number.isFinite(login.expiresAt)) {
    return { reason: 'unavailable' };
  }
  return login.expiresAt <= Date.now() ? { reason: 'notYet' } : { token: login.accessToken };
}

// The login Claude Code saved: on macOS in the Keychain, and in ~/.claude/.credentials.json only when the Keychain
// refused it; elsewhere always in that file (https://code.claude.com/docs/en/authentication#credential-management). A
// permission window left unanswered past five seconds stops the attempts, as a refusal does (decision 9).
async function claudeLogin() {
  if (process.platform === 'darwin') {
    try {
      return loginIn((await run(...KEYCHAIN, { timeout: 5000, maxBuffer: LOGIN_MAX })).stdout);
    } catch (e) {
      const timedOut = e.killed && e.signal === 'SIGTERM' && e.code === null;
      if (timedOut || KEYCHAIN_REFUSED.has(e.code)) return { reason: 'blocked' };
      if (e.code !== 44) return { reason: 'unavailable' };
    }
  }
  const file = await credentialsFile();
  return file.reason ? file : loginIn(file.text);
}

// The body of a response as text, or null when it passes USAGE_MAX bytes: the bytes are counted as they arrive, and the
// body is cancelled at once past the limit, so that a large answer is never held whole. A Content-Length already past
// it is refused before reading. The request's timeout covers the reading, as it aborts the body too.
async function boundedText(r) {
  const declared = Number(r.headers.get('content-length'));
  if (declared > USAGE_MAX) { r.body?.cancel().catch(() => {}); return null; }
  if (!r.body) return '';
  const reader = r.body.getReader(), chunks = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > USAGE_MAX) { reader.cancel().catch(() => {}); return null; }
    chunks.push(value);
  }
  return Buffer.concat(chunks).toString('utf8');
}

// Anthropic's answer for a key: { reading } with the windows it gives that make sense, or { reason }. 404: the account
// has no such limits (read in a proxy's code, not seen; proposal 1); 401: the key expired or was taken back. No
// redirect is followed, and the timeout runs until the whole answer is read.
async function claudeUsage(token) {
  try {
    const r = await fetch(CLAUDE_USAGE, { headers: { authorization: `Bearer ${token}`, 'anthropic-beta': 'oauth-2025-04-20' },
      redirect: 'error', signal: AbortSignal.timeout(3000) });
    if (r.status !== 200) {
      r.body?.cancel().catch(() => {});
      return { reason: r.status === 404 ? 'noPlan' : r.status === 401 ? 'notYet' : 'unavailable' };
    }
    const text = await boundedText(r);
    const answer = text === null ? null : JSON.parse(text);
    const windows = [[5 * 60, answer?.five_hour], [7 * 1440, answer?.seven_day]].map(([minutes, w]) => ({ minutes,
      pct: w?.utilization, resetsAt: typeof w?.resets_at === 'string' ? Date.parse(w.resets_at) : NaN })).filter(validWindow);
    return windows.length ? { reading: { at: Date.now(), windows } } : { reason: 'unavailable' };
  } catch { return { reason: 'unavailable' }; }
}

// One attempt: the login read, then Anthropic asked, unless the reading was turned off meanwhile. Its start is noted
// first, and on disk before the login is read, so that whatever happens next it counts for the five minutes, after a
// restart too; its outcome, a stop included, is on disk before the attempt ends and the check answers (R-59 C2). Whatever
// fails is told by its reason only: no error, output, header nor answer of it is ever kept, logged or sent on, as any
// could hold the key.
async function attemptClaude() {
  const epoch = claudeEpoch;
  claude = { ...claude, attemptAt: Date.now() };
  claudeStarted = performance.now();
  const wanted = () => claudeOn() && epoch === claudeEpoch;
  await saveClaude();
  if (!wanted()) return; // turned off while the start was written: nothing is read
  const login = await claudeLogin().catch(() => ({ reason: 'unavailable' }));
  const outcome = login.token && wanted() ? await claudeUsage(login.token) : login;
  if (!wanted()) return; // turned off meanwhile: what came back is neither shown nor kept
  claude = outcome.reading ? { ...claude, reading: outcome.reading, reason: null }
    : { ...claude, reading: outcome.reason === 'noPlan' ? null : claude.reading, reason: outcome.reason };
  await saveClaude();
}

// Whether an attempt may start: none in the last five minutes, by the clock that only moves forward (see claudeStarted).
function claudeDue() {
  return claudeStarted === null || performance.now() - claudeStarted >= CLAUDE_EVERY;
}

// The stop lifted, by Riprova or by turning the reading off; settled once on disk, so that what answers after it is not
// undone by a restart. The attempt that stopped sent nothing to Anthropic, and the one before it started at least five
// minutes earlier, so the next may start at once without asking more often.
function liftClaudeBlock() {
  claude = { ...claude, attemptAt: null, reason: null };
  claudeStarted = null;
  return saveClaude();
}

// Called once the reading is turned off: an attempt under way keeps nothing of what it gets, and a stop is lifted;
// settled once the lifted stop is on disk.
function claudeTurnedOff() {
  claudeEpoch++;
  if (claude.reason === 'blocked') return liftClaudeBlock();
}

// Claude's plan as Today shows it: the stop, over any reading, since nothing would refresh it on its own; else the
// last reading, with its time, whatever the last attempt gave; else why there is none, 'pending' while nothing is known.
function claudePlan(lang) {
  if (claude.reason === 'blocked') return planOf(lang, 'Claude', null, 'blocked');
  const unknown = claudeAttempt || claude.attemptAt === null ? 'pending' : 'unavailable';
  return planOf(lang, 'Claude', claude.reading, claude.reason ?? unknown);
}

// POST /api/claude-limits, which the page sends once it is drawn (decision 8), and each minute while it is in sight: an
// attempt starts if one is due, and the answer comes once it ended; an attempt under way is shared. The answer, `plans`,
// is all of them as the page shows them, with Codex's files read again; `plan`, Claude's alone, is for a tab still open on the
// page before 0.29, which without it would take Claude's limits away. With `retry`, the button of a plan the Mac did not
// let read, the stop is lifted and an attempt starts at once.
async function checkClaude(b, lang) {
  const retry = given(b, 'retry') && readBoolean(b.retry, 'field.retry');
  if (claudeWanted()) {
    if (retry && claude.reason === 'blocked') await liftClaudeBlock();
    // Read again after that wait, which the reading turned off or another attempt may have come through.
    if (claudeOn() && !claudeAttempt && claude.reason !== 'blocked' && claudeDue()) {
      claudeAttempt = attemptClaude().catch(() => {}).finally(() => { claudeAttempt = null; });
    }
    await claudeAttempt;
  }
  const plans = (await readLimits(lang))?.plans ?? [];
  return { plan: plans.find((p) => p.name === 'Claude') ?? null, plans };
}

// Codex writes its limits in its own conversation files, sessions/<yyyy>/<mm>/<dd>/rollout-….jsonl under ~/.codex, or
// under CODEX_HOME when it is set. At each turn it adds a line { timestamp, type: 'event_msg', payload: { type:
// 'token_count', rate_limits: { limit_id, primary, secondary } } }, each window { used_percent, window_minutes,
// resets_at } with resets_at in seconds. The account's own limits are those with limit_id 'codex': a model can have
// limits of its own under another id, which say nothing about the account's (measured on 2026-12-21).
const CODEX_SESSIONS = path.join(process.env.CODEX_HOME || path.join(os.homedir(), '.codex'), 'sessions');
const CODEX_CHUNK = 64 * 1024;
// The longest line of a Codex file read for a reading. A reading's line measured at most 913 bytes on 2026-12-21, and
// the longest line of any kind 67 KB: a longer line, such as a tool's whole output, holds no reading and is skipped
// unread, so that one line costs at most this much memory, whatever its length (R-58 C1).
const CODEX_RECORD_MAX = 1024 * 1024;
// What the server read of each file, { size, mtimeMs, reading }: a file is read again only once its size or its time
// changed, so a refresh of the page reads nothing unchanged. The brief starts empty each time.
const codexRead = new Map();

// The reading a line of a Codex file holds, { at, windows }, or null when it holds none that can be trusted: not the
// account's limits, no valid time, or no window of a known length with a percentage and a restart time that make sense.
function codexReading(line) {
  if (!line.includes('"token_count"')) return null; // most lines: never parsed
  let d;
  try { d = JSON.parse(line); } catch { return null; } // a line cut, or still being written
  const limits = d?.type === 'event_msg' && d.payload?.type === 'token_count' ? d.payload.rate_limits : null;
  const at = typeof d?.timestamp === 'string' ? Date.parse(d.timestamp) : NaN;
  if (limits?.limit_id !== 'codex' || !Number.isFinite(at)) return null;
  const windows = [limits.primary, limits.secondary]
    .filter((w) => PLAN_WINDOWS.has(w?.window_minutes) && Number.isFinite(w.used_percent) && w.used_percent >= 0
      && w.used_percent <= 100 && Number.isFinite(w.resets_at) && w.resets_at > 0 && !isNaN(new Date(w.resets_at * 1000)))
    .map((w) => ({ minutes: w.window_minutes, pct: w.used_percent, resetsAt: w.resets_at * 1000 }));
  return windows.length ? { at, windows } : null;
}

// The newest reading of a Codex file under `root`, the sessions folder's real path, by the time each line records, not
// by its place: after the clock moves back, a later line can hold an older time (R-58 B2), so the whole file is read,
// from its end backwards a chunk at a time (a rollout measured at most 1.9 MB on 2026-12-21, and the server reads it
// again only once it changes). { size, mtimeMs, reading } with the size and time of what was read; null when it is
// gone, is no longer a plain file, or the file opened does not lie inside root. The file is opened without waiting, so
// that a pipe put in its place after the listing cannot hold Today or the brief, and is read only once it is known to
// be a plain file inside root (see openedInside): a folder on its way swapped for a link out of root would give bytes
// from elsewhere.
// Before the first line break of a chunk lies the end of a line that began in an earlier chunk: it is kept and read
// whole with that chunk, and only the chunk that starts the file starts with a whole line. The last line may still be
// being written: it does not parse. A line longer than CODEX_RECORD_MAX is let go once its pieces pass that length:
// the chunks back to its start are read without being kept, and the lines before it are read as usual, so a line too
// long for the memory, or for one string, no longer costs the readings around it.
async function lastCodexReading(root, file) {
  let handle;
  const flags = fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW || 0) | (fs.constants.O_NONBLOCK || 0);
  try { handle = await fsp.open(file, flags); } catch { return null; }
  try {
    const st = await handle.stat();
    if (!st.isFile() || !await openedInside(root, file, st)) return null;
    const seen = (reading) => ({ size: st.size, mtimeMs: st.mtimeMs, reading });
    // tail: the pieces, after this chunk, of a line that began in an earlier one, `kept` bytes long, or null while the
    // line being passed is too long to keep; newest: the newest reading so far.
    let end = st.size, tail = [], kept = 0, newest = null;
    while (end > 0) {
      const start = Math.max(0, end - CODEX_CHUNK);
      let chunk = Buffer.alloc(end - start);
      // Shorter than when it was measured: read again at the next look, since its size has changed.
      if ((await handle.read(chunk, 0, chunk.length, start)).bytesRead < chunk.length) return seen(null);
      end = start;
      if (!tail) { // inside a line too long to keep: what follows its start, the line break before it, is left out
        const lineStart = chunk.lastIndexOf(10);
        if (lineStart === -1) continue;
        [chunk, tail, kept] = [chunk.subarray(0, lineStart), [], 0];
      }
      const cut = start === 0 ? -1 : chunk.indexOf(10);
      if (cut === -1 && start > 0) { // all of it inside one long line
        kept += chunk.length;
        tail = kept > CODEX_RECORD_MAX ? null : [chunk, ...tail];
        continue;
      }
      const lines = Buffer.concat([chunk.subarray(cut + 1), ...tail]).toString('utf8').split('\n');
      for (let i = lines.length - 1; i >= 0; i--) { // from the end: of two with the same time, the later line counts
        const reading = codexReading(lines[i]);
        if (reading && (!newest || reading.at > newest.at)) newest = reading;
      }
      tail = [chunk.subarray(0, cut)];
      kept = cut;
    }
    return seen(newest);
  } catch { return null; } finally { await handle.close(); }
}

// Every plain rollout file of the tree whose real path is `root`, with its size and time. Each folder is listed, and its
// files' sizes and times taken, from inside it, once the system says the folder entered lies inside root (see
// insideFolder): a folder turned into a link out of root after its parent was listed is left out, and links among the
// entries are never followed. One folder at a time, with a turn of the server between two, since all of a folder's
// work is done without waiting: 5,000 files in 365 folders never held the server more than about a millisecond at a
// time (measured on 2026-12-21). Only root's own errors reach the caller: a folder or a file that goes or closes
// meanwhile leaves the others to count.
async function codexFiles(root) {
  const files = [], folders = [root];
  while (folders.length) {
    const dir = folders.pop();
    if (dir !== root) await new Promise((resolve) => setImmediate(resolve));
    try {
      files.push(...insideFolder(root, dir, () => fs.readdirSync('.', { withFileTypes: true }).flatMap((entry) => {
        if (entry.isDirectory()) folders.push(path.join(dir, entry.name));
        if (!entry.isFile() || !/^rollout-.*\.jsonl$/.test(entry.name)) return [];
        let st;
        try { st = fs.lstatSync(entry.name); } catch { return []; }
        return st.isFile() ? [{ file: path.join(dir, entry.name), size: st.size, mtimeMs: st.mtimeMs }] : [];
      })) ?? []);
    } catch (e) { if (dir === root) throw e; }
  }
  return files;
}

// Codex's newest reading, { reading }, with reading null when no file holds one or the folder cannot be read; null when
// Codex has no sessions folder (not installed, or never used), and Zordon then says nothing of Codex. A conversation
// started days ago can still be written today, and a file copied or touched has a new time over old readings: so the
// readings are compared by their own time, never by their file's or folder's date. The server compares every file,
// each read again only once it changed (codexRead), since a file restored with an older time than its readings can
// hold the newest one (R-58 B1). The brief keeps nothing between runs, so it stops early: it takes the files from the
// last written, and once its best reading is newer than the next file's last write it stops, as a file written as
// Codex writes holds no reading newer than its last write. Its price, accepted on 2026-12-21: after such a restore the
// brief can name an older reading than Today does. With no reading found it reads every file, as the server does.
// The sessions folder may itself be a link, as a project's folder may (see planOfTask): the tree read is the one it
// leads to when the reading starts, looked up once, and nothing outside that tree is read even if the link changes
// meanwhile. Called only through readCodex, which shares one reading among the requests that overlap.
async function scanCodex() {
  let root, files;
  try {
    root = await fsp.realpath(CODEX_SESSIONS);
    files = await codexFiles(root);
  } catch (e) { return e.code === 'ENOENT' ? null : { reading: null }; }
  files.sort((a, b) => b.mtimeMs - a.mtimeMs);
  let best = null;
  for (const f of files) {
    if (BRIEF && best && best.at >= f.mtimeMs) break;
    let seen = codexRead.get(f.file);
    if (!seen || seen.size !== f.size || seen.mtimeMs !== f.mtimeMs) {
      seen = await lastCodexReading(root, f.file);
      if (!seen) { codexRead.delete(f.file); continue; }
      codexRead.set(f.file, seen);
    }
    if (seen.reading && (!best || seen.reading.at > best.at)) best = seen.reading;
  }
  const listed = new Set(files.map((f) => f.file));
  for (const file of codexRead.keys()) if (!listed.has(file)) codexRead.delete(file);
  return { reading: best };
}

// The reading of Codex under way, which a request arriving meanwhile shares instead of opening the same files again:
// Today's builds in two languages, or one started after a change from the page, overlap (R-58 D1). It is forgotten as
// soon as it ends, or fails, so the next request reads again and sees what changed since.
let codexScan = null;
function readCodex() {
  codexScan ??= scanCodex().finally(() => { codexScan = null; });
  return codexScan;
}

// The plans to show, { plans }, each read on its own so that one failing never hides the other: Claude while its
// reading is wanted (see claudeWanted), Codex when it has a sessions folder. null when there is neither: the page and
// the brief then say nothing of limits. Nothing here reads the login nor asks Anthropic: only the page's own request
// does (checkClaude), so neither a page refresh nor the brief ever does. The brief shows Claude only with a saved
// reading (decision 10).
async function readLimits(lang) {
  const codex = await readCodex();
  const claudeShown = !claudeWanted() ? null : BRIEF ? claude.reading && planOf(lang, 'Claude', claude.reading) : claudePlan(lang);
  const plans = [claudeShown, codex && planOf(lang, 'Codex', codex.reading)].filter(Boolean);
  return plans.length ? { plans } : null;
}

// ---------- Today: what asks for the user, most pressing first ----------

const halfWeight = (points) => Math.max(0, points) / 2;

// The request for Claude when a plan lags behind the commits, in Today and in the task panel (checkRequest). A batch is
// closed only once its review is over, and the request says so: Claude checks it, and does not take the commit's word.
const planRequest = (lang, file, codes) => lang.t('agenda.planRequest', { file, codes: lang.list(codes), count: codes.length });

function buildAgenda(projects, overview, lang) {
  const entries = [];
  const waits = []; // { entry, weight }: the entries of waiting tasks, placed in their order after every project
  const leading = new Map(); // goal id -> how many open tasks lead to it, directly or through one of its milestones
  for (const p of projects) {
    const byKey = new Map(p.tasks.map((f) => [f.key, f]));
    // The reviews of a waiting task go in its one entry, below, in their order: gathered here, in the one pass over the
    // reviews, so that no waiting task has to go over all the reviews of its project again.
    const folded = new Map(); // task key -> its reviews
    for (const r of p.reviews) {
      if (byKey.get(r.key)?.wait) {
        if (!folded.has(r.key)) folded.set(r.key, []);
        folded.get(r.key).push({ id: r.id, title: r.title, sessionId: r.sessionId, text: r.prompt });
        continue;
      }
      entries.push({ id: 'review:' + r.sessionId, kind: 'review',
        title: r.id ? lang.t('agenda.review', { id: r.id }) : lang.t('agenda.reviewAskedIn', { title: noFinalStop(r.title) }),
        where: [p.name, r.taskLabel].filter(Boolean).join(' · '), score: 50 + halfWeight(byKey.get(r.key)?.score || 0),
        text: r.prompt, sessionId: r.sessionId, project: p.id, key: r.key });
    }
    let stalled = 0;
    const plansBehind = new Map(); // plan file -> the open tasks that find it behind the commits
    for (const f of p.tasks) {
      if (f.status === 'stalled') stalled++;
      if (f.status === 'done' || f.status === 'paused') continue;
      for (const id of [f.goal, overview.get(f.goal)?.parent]) if (id) leading.set(id, (leading.get(id) || 0) + 1);
      const ref = { project: p.id, key: f.key };
      if (f.check.length) plansBehind.set(f.file, [...(plansBehind.get(f.file) || []), f]);
      // A task waiting for the person is one entry: what it waits for, with the wait's date and the deadline (the
      // sooner of the two orders it, see below); the latest restart prompt, to resume once done; and the reviews it
      // asked for, to paste. It takes the place of that task's other entries. A passed date only raises it: the wait
      // goes on.
      if (f.wait) {
        const days = [daysTo(f.wait.by || null), f.days].filter((d) => d != null);
        const soonest = days.length ? Math.min(...days) : null;
        const reviews = folded.get(f.key) || [];
        waits.push({ weight: f.score, entry: { id: `waiting:${p.id}|${f.key}`, kind: 'waiting', title: lang.t('agenda.waiting', { what: noFinalStop(f.wait.what || f.label) }),
          where: `${p.name} · ${f.label}`, by: f.wait.by || null, due: f.effectiveDue, days: soonest, dateNeverAsked: f.wait.dateNeverAsked,
          ...(f.restarts[0] && { sessionId: f.restarts[0].sessionId, offerId: f.restarts[0].offerId, digest: f.restarts[0].digest }), reviews,
          score: (soonest == null ? 50 : Math.max(50, 75 - 5 * soonest)) + halfWeight(f.score) / 2, ...ref } });
        continue;
      }
      if (f.status === 'doing' && f.ready) {
        const r = f.restarts[0]; // the latest offered, and ready since at least one is
        entries.push({ id: `restart:${p.id}|${f.key}`, kind: 'restart', title: lang.t('agenda.restart', { task: f.label }),
          where: `${p.name} · ${r.title}`, score: 25 + halfWeight(f.score), sessionId: r.sessionId, offerId: r.offerId,
          digest: r.digest, ...ref });
      }
      if (f.days != null && f.days <= 2) {
        const o = liveGoal(overview, f.goal);
        entries.push({ id: `due:${p.id}|${f.key}`, kind: 'due',
          title: f.days < 0 ? lang.t('agenda.dueLate', { task: f.label, count: -f.days }) : lang.t('agenda.due', { task: f.label, days: f.days }),
          where: o ? lang.t('agenda.towards', { project: p.name, goal: noFinalStop(o.title) }) : p.name,
          score: 70 - 5 * f.days, days: f.days, ...ref });
      }
    }
    // The request is about a file, so one entry per plan even when more tasks work on it (a manual task beside the
    // plan's own): it lists the lots of all of them, weighs as the heaviest, and opens the plan's own task if it is
    // among them, else the heaviest. With a single task it is that task's entry, as before.
    for (const [file, tasks] of plansBehind) {
      const f = tasks.find((t) => !t.manual) || tasks.reduce((a, b) => (b.score > a.score ? b : a));
      const codes = [...new Set(tasks.flatMap((t) => t.check.map((c) => c.code)))];
      if (tasks.length > 1) codes.sort((a, b) => a.localeCompare(b, 'it', { numeric: true })); // L2 before L10
      entries.push({ id: `plan:${p.id}|${f.key}`, kind: 'plan',
        title: lang.t('agenda.planBehind', { task: f.label, codes: lang.list(codes), count: codes.length }),
        where: `${p.name} · ${file}`, score: 30 + halfWeight(Math.max(...tasks.map((t) => t.score))),
        text: planRequest(lang, file, codes), codes, project: p.id, key: f.key });
    }
    if (stalled) {
      entries.push({ id: 'decide:' + p.id, kind: 'decide', title: lang.t('agenda.decide', { count: stalled, project: p.name }),
        where: p.name, score: 5, project: p.id });
    }
  }
  // The waits follow their dates, passed and near first and those with no date last, and on the same date the heavier
  // task first. Its weight still lifts a wait among the other entries, but never above an earlier wait: each weighs at
  // least as much as every wait after it, and they enter in their order, which the stable sort keeps when they weigh
  // the same (also once rounded).
  waits.sort((a, b) => (a.entry.days == null) - (b.entry.days == null) || (a.entry.days ?? 0) - (b.entry.days ?? 0)
    || b.weight - a.weight);
  for (let i = waits.length - 2; i >= 0; i--) waits[i].entry.score = Math.max(waits[i].entry.score, waits[i + 1].entry.score);
  entries.push(...waits.map((w) => w.entry));
  for (const o of overview.values()) {
    if (!o.live) continue;
    const g = daysTo(o.due), goal = noFinalStop(o.title);
    const entry = (kind, title, score) => entries.push({ id: `${kind}:${o.id}`, kind, title, score, goal: o.id,
      where: o.parent ? lang.t('agenda.goalsTowards', { goal: noFinalStop(overview.get(o.parent)?.title || '') }) : lang.t('agenda.goals') });
    if (g != null && g < 0) entry('goal-overdue', lang.t('agenda.goalOverdue', { goal, count: -g }), 65);
    if (!o.parent && !o.due) entry('goal-undated', lang.t('agenda.goalUndated', { goal }), 40);
    if (g != null && g >= 0 && g <= 14 && !leading.get(o.id)) entry('goal-uncovered', lang.t('agenda.goalUncovered', { goal }), 35);
  }
  for (const v of entries) v.score = Math.round(v.score);
  return entries.sort((a, b) => b.score - a.score);
}

// ---------- Today: when the person works, and what they finished ----------

// The last eight weeks, the one of today included, of all the projects together and by the clock of this computer:
// { hours, how many conversations started in each hour of the day; weeks, how many tasks were finished in each week, the
// oldest first, { from: its Monday, done } }. Everything is in memory already: the tasks as just built, and the starts
// the summary keeps, of the conversations Claude Code has deleted too, since it deletes them after a month.
// - Two conversations with the same start count once: a fork copies its original's lines with their times. One whose
//   start is not known (startUnknown, see parseSession) counts in no hour.
// - A finished task counts in the week of its last conversation, even when it was marked done later. One with no
//   conversation counts when the person marked it done, and in no week when that time was never kept. A plan its
//   header dropped closes its task, and is no finished work (see buildProject).
// The weeks go by the calendar and not by hours: the one in which the clocks change has an hour more, or one less.
const RHYTHM_WEEKS = 8;
function buildRhythm(projects) {
  const now = new Date(), monday = now.getDate() - (now.getDay() + 6) % 7;
  const weeks = Array.from({ length: RHYTHM_WEEKS }, (_, i) => {
    const start = new Date(now.getFullYear(), now.getMonth(), monday - 7 * (RHYTHM_WEEKS - 1 - i));
    return { start: start.getTime(), from: localDate(start), done: 0 };
  });
  const followed = new Set(projects.map((p) => p.id)), starts = new Set();
  for (const e of Object.values(summary.entries)) {
    if (followed.has(e.project) && !e.startUnknown && timeOf(e.ts0) >= weeks[0].start) starts.add(timeOf(e.ts0));
  }
  const hours = Array(24).fill(0);
  for (const t of starts) hours[new Date(t).getHours()]++;
  for (const p of projects) {
    for (const f of p.tasks) {
      if (f.status !== 'done' || (f.closedByPlan && f.plan.dropped)) continue;
      const choice = state.tasks[`${p.id}|${f.key}`];
      const finished = timeOf(f.last || (choice?.status === 'done' && choice.decidedAt?.status));
      const week = weeks.findLast((w) => finished >= w.start);
      if (week) week.done++;
    }
  }
  return { hours, weeks: weeks.map(({ from, done }) => ({ from, done })) };
}

// Gives { page, conversations }: the page's data, and where each conversation is (see buildProject), for the server alone.
async function buildAll(lang) {
  const limits = readLimits(lang); // started now, awaited at the end: it is read while the projects are built
  const overview = goalOverview();
  const projects = [];
  const used = new Set(), moves = [], found = { imports: [], closed: new Map(), registers: new Set(), ties: [], conversations: new Map() };
  for (const p of config.projects) {
    const { tied, ...built } = await buildProject(p, overview, lang, used, moves, null, found); // tied is the server's own
    const standing = await methodStanding(p);
    // Whether the notes still to register could be written now, asked only where there are some.
    for (const register of Object.values(built.registers)) {
      for (const x of register.notes.length ? register.files ?? [register] : []) if (['ok', 'missing'].includes(x.state)) x.write = await writable(p, x.file);
    }
    projects.push({ ...built, tasks: shownTasks(built.tasks), lacks: lacksOf(p, standing, lang), parts: partsToAsk(p, standing), apart: partsApart(p, standing), complete: completePrompt(lang, standing), work: workShown(standing), written: writtenShown(await writtenIn(p, standing)) });
  }
  keepRegisters(found.registers);
  await savePlans(used);
  await saveOffers();
  await saveSummary();
  // The words of prompts settled long enough, or too many, go (see letTextsGo); looked for first outside the line of
  // changes, which most builds then do not enter.
  if (offers.writable && textsToLetGo(state, Date.now()).length) {
    const gone = await change(letTextsGo)().catch((e) => console.error(ownLanguage().t('log.textsNotLetGo', { problem: e.message })));
    await saveOffers();
    // A prompt Zordon closed whose conversation is gone, its words just let go, can no longer be put back: this page does
    // not offer it, as the next would not (R-51 G1). One whose file is there still gives them. Only one whose own words
    // went, those of the record or of the view it reads them from (see wordsHolder): another fork's copy of the same
    // words, kept in its own view, still gives them (R-52 D1).
    if (gone?.size) {
      const { records } = offers;
      for (const t of projects.flatMap((p) => p.tasks)) {
        t.closedRestarts = t.closedRestarts.filter((r) => {
          const rid = found.closed.get(`${r.sessionId}\n${r.offerId}\n${r.digest}`)?.rid;
          const record = Object.hasOwn(records, rid) && usableRecord(records[rid]) ? records[rid] : null;
          return !r.gone || !record || wordsIn(record, r.sessionId) !== r.digest || !gone.has(wordsHolder(record, r.sessionId));
        });
      }
    }
  }
  // The choices under former keys move to their task's key once, in the line of the page's changes; what this build
  // shows already counts them. One that cannot be written stays where it is, still read, and is tried again next time.
  if (moves.length) {
    await change(moveFormerKeys)(moves).catch((e) => console.error(ownLanguage().t('log.formerKeysNotMoved', { problem: e.message })));
  }
  // The entries tied by the conversation a proposal's own prompt started, written once, after the moves; what this build
  // shows already counts them. One that cannot be written is found again by the next build.
  if (found.ties.length) {
    await change(writeTies)(found.ties).catch((e) => console.error(ownLanguage().t('log.tiesNotWritten', { problem: e.message })));
  }
  // The discards an older version saved, imported once against the offers this build knows, and what it changed since,
  // reconciled, in the line of the page's changes too, with the choices still in the shape of 0.14.34 written in this
  // version's: the first page build writes them, also with nothing to import nor reconcile, once the register can be
  // used (see importDiscards). What this build shows reads them as they will be (see discardedOffer). One that cannot
  // be written, or whose inventory a newer build has gone past or the register has not saved (see importDiscards), is
  // tried again next time.
  if (found.imports.length || takenBack(state) || choicesOld(state)) {
    const say = ownLanguage().t;
    await change(importDiscards)(found.imports)
      .then((conflicts) => { for (const c of conflicts) console.error(say('log.discardConflict', c)); })
      .catch((e) => console.error(say('log.discardsNotImported', { problem: e.message })));
  }
  const goals = [...overview.values()].map((o) => ({ ...o, tasks: projects.flatMap((p) => p.tasks
    .filter((f) => f.goal === o.id).map((f) => ({ project: p.id, key: f.key, label: f.label, status: f.status }))) }));
  const page = {
    user: { name: config.user?.name || '' },
    // language: the one these texts are in; languageSaved: whether the user chose it (until then, the browser's).
    settings: { claudeLimits: claudeOn(), activeDays: config.activeDays || 10,
      taskNotifications: Boolean(config.taskNotifications), look: lookOf(config), platform: process.platform,
      vscode: await opensVSCode(), // whether the page offers to open VS Code, or a prompt to copy
      // Where the person finds start.command: added from an address, Zordon is in a folder of Claude Code's, out of sight.
      autoStart: turnsItselfOn(config), folder: ROOT,
      language: lang.code, languageSaved: savedLanguage() !== null, guide: guideOpen(config), talk: talkShown(),
      rules: await personRules(), // the person's own, for every project
      version: VERSION }, // a page left open sees that a newer one has taken its place
    goals,
    focus: focusOf(overview),
    agenda: buildAgenda(projects, overview, lang),
    rhythm: buildRhythm(projects),
    limits: await limits,
    projects,
    // Whether the register of offers cannot be saved, and why (see offersProblem): the page says so until it can.
    offersUnsaved: offersProblem(),
    offersFile: OFFERS_FILE, // whole, for the sentences that ask to put that file right
    logFile: logFile(HOME), // and that say where the reason is
    // The error that kept this build from listing Claude Code's conversations, { code, message }, null when it could:
    // the page shows a screen that says how to fix it in place of a board that is not up to date.
    conversationsUnreadable: found.unreadable ?? null,
    generatedAt: new Date().toISOString(),
  };
  return { page, conversations: found.conversations };
}

// A request for the page's data that arrives while one is being built from the same settings and state, in the same
// language, joins it: conversations, plans and git are read once for both. After a change from the page (which
// replaces config and state, see change) the next request builds anew, so it never gets data from before the change.
// The build under way is kept per language: two tabs whose browsers speak two languages, with none saved yet, never
// get each other's texts, and their requests taking turns join the build of their own language instead of starting
// one each time: on the same data there are never more than two at once. A build that ends forgets itself only if no
// newer one has taken its place.
const building = new Map(); // language code → { config, state, done }
function boardData(lang) {
  const running = building.get(lang.code);
  if (running?.config === config && running.state === state) return running.done;
  const current = { config, state, done: buildAll(lang) };
  building.set(lang.code, current);
  current.done.catch(() => {}).finally(() => { if (building.get(lang.code) === current) building.delete(lang.code); });
  buildIn(BUILD_EVERY);
  return current.done;
}

// Claude Code deletes its conversations after a time, and only a build saves what Zordon keeps of them and of their
// prompts. So with no page open the server builds the same data by itself: once a while after the start, which leaves
// the first moments to the page that is opening, then whenever an hour has gone by since the last build, whoever asked for
// it. It is the page's own build, so it decides nothing a page would not. One that fails is said, and tried again an
// hour later: nobody waits for its answer, and an error left there would end the server.
const FIRST_BUILD = 60000, BUILD_EVERY = 3600000;
let nextBuild = null;
function buildIn(ms) {
  clearTimeout(nextBuild);
  nextBuild = setTimeout(() => underway(boardData(ownLanguage())
    .catch((e) => console.error(ownLanguage().t('log.buildFailed', { problem: e.message })))), ms);
}
const pageData = async (lang) => (await boardData(lang)).page;

// ---------- folders where Claude Code was used, to follow them with one click ----------

const isDir = (p) => fsp.stat(p).then((s) => s.isDirectory(), () => false);

// The folder a conversation ran in, read from the start of its file: every line carries it.
async function cwdOf(file) {
  const fh = await fsp.open(file);
  try {
    const { buffer, bytesRead } = await fh.read({ buffer: Buffer.alloc(256 * 1024), position: 0 });
    for (const line of buffer.subarray(0, bytesRead).toString('utf8').split('\n')) {
      if (!line.includes('"cwd"')) continue;
      try { const d = JSON.parse(line); if (typeof d.cwd === 'string') return d.cwd; } catch { /* a line cut at 256 KB */ }
    }
    return null;
  } finally { await fh.close(); }
}

// Claude Code also runs in throwaway folders inside the system's temporary folders, its own and those of tests and
// measurements: they are not offered. Each temporary folder counts also by its real path, the one a conversation
// saves: on macOS /tmp leads to /private/tmp, and os.tmpdir() to a folder under /private/var.
const TEMPORARY = [...new Set(['/tmp', '/var/tmp', os.tmpdir()].flatMap((folder) => {
  try { return [folder, fs.realpathSync(folder)]; } catch { return [folder]; }
}))];
const isTemporary = (folder) => TEMPORARY.some((t) => folder === t || folder.startsWith(t + path.sep));

// Claude Code keeps each folder's conversations in ~/.claude/projects/<folder with / turned into ->. The name alone
// cannot be turned back into a path (a - may have been a / or a -): the folder comes from inside the latest file,
// and is kept only if it gives back that same name, is not a temporary one, still exists, and is not already followed.
// Following a folder by the path typed in Settings takes it wherever it is, temporary folders included.
// A folder that cannot be read, or has just gone, is left out by itself, and so is a file. When ~/.claude/projects cannot
// be read, or there is nothing to offer and something in it could not be read, the answer is no list but the error,
// { unreadable: { code, message } }, as the page's data have it (conversationsUnreadable): an empty list would tell who
// has used Claude Code for months that they never did. Where Claude Code was never used that folder is not there, and the
// list is empty.
async function discover() {
  let dirs;
  try { dirs = await fsp.readdir(CLAUDE_PROJECTS, { withFileTypes: true }); } catch (e) {
    return e.code === 'ENOENT' ? [] : { unreadable: asTold(e) };
  }
  const followed = new Set(config.projects.map((p) => p.path));
  const out = [];
  let denied = null; // the first error of a folder or a file that is there and could not be read
  const note = (e) => { if (!gone(e)) denied ??= e; };
  for (const d of dirs) {
    if (!d.isDirectory() || d.name.includes('--claude-worktrees-')) continue;
    const dir = path.join(CLAUDE_PROJECTS, d.name);
    const names = await fsp.readdir(dir).catch(note);
    if (!names) continue;
    const files = [];
    for (const f of names.filter((x) => x.endsWith('.jsonl'))) {
      const st = await fsp.stat(path.join(dir, f)).catch(note);
      if (st) files.push({ file: path.join(dir, f), mtimeMs: st.mtimeMs });
    }
    files.sort((a, b) => b.mtimeMs - a.mtimeMs);
    let cwd; // undefined while no file could be opened, null when the latest that could names no folder
    while (cwd === undefined && files.length) cwd = await cwdOf(files[0].file).catch((e) => { note(e); files.shift(); });
    if (!cwd || projectSlug(cwd) !== d.name || isTemporary(cwd) || followed.has(cwd) || !(await isDir(cwd))) continue;
    out.push({ path: cwd, name: path.basename(cwd), conversations: files.length, latest: new Date(files[0].mtimeMs).toISOString() });
  }
  if (denied && !out.length) return { unreadable: asTold(denied) };
  return out.sort((a, b) => b.latest.localeCompare(a.latest));
}

// ---------- what the page can change: every field is checked before anything is touched ----------

// A refusal the page shows as it is: a request that cannot be done (400) or about something that does not exist (404).
// It carries the code of its sentence, which is composed in the language of the request that gets it.
class Refusal extends Error {
  constructor(key, params = {}, status = 400) { super(key); this.key = key; this.params = params; this.status = status; }
}
const refuse = (key, params, status) => { throw new Refusal(key, params, status); };
const given = (b, k) => b[k] !== undefined;

// Every change from the page is made on a draft: a copy of the settings and of the state. The draft takes
// their place only once the files it changed are written, so until then, and for good if the disk refuses, the page
// and every other request see the data as they were. Changes run one at a time, each on a draft of what the previous
// one confirmed: two quick edits to the same task both land, and a failed one neither drags in nor undoes another.
// The actions and the lookups they use take the draft and call its parts config and state, like the data they
// replace: inside them the confirmed data cannot be reached, so they cannot be changed by mistake.
// committed, when given, runs with the request once the draft has taken their place, before the next change starts;
// what it returns has settled before the change ends and answers.
let changeQueue = Promise.resolve();
const change = (apply, committed) => (request) => {
  const done = changeQueue.then(async () => {
    takeByHand();
    const before = { config: JSON.stringify(config), state: JSON.stringify(state) };
    const draft = { config: JSON.parse(before.config), state: JSON.parse(before.state) };
    const result = await apply(request, draft);
    await save(draft, { config: JSON.stringify(draft.config) !== before.config,
      state: !stateFileCurrent || JSON.stringify(draft.state) !== before.state });
    ({ config, state } = draft);
    await committed?.(request);
    return result;
  });
  changeQueue = done.catch(() => {});
  return done;
};

// Only the files that changed are written, and state.json while it is not current (see stateFileCurrent). Deleting an
// area changes both: the state goes first, because its tasks back
// on the automatic choice beside an area still listed are a harmless pair, while the other order could leave tasks
// pointing at an area that is gone. So does deleting a goal a project leads to, in the same order: a project that names a
// goal that is gone leads nowhere (see goalsOf), while the other could untie it from one still there. If config.json then
// fails, state.json is written back as it was; should even that fail, the memory takes the state that is on disk, so that
// memory and files keep telling the same story.
async function save(draft, changed) {
  if (changed.state) {
    await writeJson(STATE_FILE, draft.state);
    stateFileCurrent = true;
  }
  if (!changed.config) return;
  try {
    await writeJson(CONFIG_FILE, draft.config);
  } catch (e) {
    if (changed.state) await writeJson(STATE_FILE, state).catch(() => { state = draft.state; });
    throw e;
  }
}

// field: the code of the field's name, said in the refusal.
function readText(v, max, field, required = false) {
  if (typeof v !== 'string') refuse('refusal.notText', { field: { code: field } });
  const t = v.trim();
  if (required && !t) refuse('refusal.empty', { field: { code: field } });
  if (t.length > max) refuse('refusal.tooLong', { field: { code: field }, max });
  return t;
}
// '' (or null) clears the date; otherwise a real day written as YYYY-MM-DD.
function readDate(v) {
  if (v === '' || v === null) return '';
  if (!isDay(v)) refuse('refusal.badDate');
  return v;
}
const readChoice = (v, values, field) => (values.includes(v) ? v
  : refuse('refusal.notOneOf', { field: { code: field }, values: values.join(', ') }));
const readBoolean = (v, field) => (typeof v === 'boolean' ? v : refuse('refusal.notBoolean', { field: { code: field } }));

const projectOf = ({ config }, id) => config.projects.find((p) => p.id === id) || refuse('refusal.noProject', {}, 404);
const goalOf = ({ state }, id, status = 404) => state.goals.find((o) => o.id === id)
  || refuse('refusal.noGoal', {}, status);
// A link to a goal from a task: '' (or null) unlinks, otherwise the goal must exist.
const readGoalLink = (data, v) => (v === '' || v === null ? '' : goalOf(data, v, 400).id);
// A chosen area: '' is "no area", otherwise one of the project's areas.
const readArea = (project, v) => (v === '' || areasOf(project).some((a) => a.id === v) ? v
  : refuse('refusal.areaElsewhere'));

function manualTaskOf({ state }, project, key) {
  const id = typeof key === 'string' && key.match(/^task:([a-f0-9]{8})$/)?.[1];
  const task = id && state.tasks[`${project.id}|${key}`];
  if (!task?.manual) refuse('refusal.noTask', {}, 404);
  return { id, task };
}
// A task's key is a plan of the project, by its id (plan:<id>) or its file (see plansOf), a chain (chain:<first
// conversation>) or a manual task.
async function readTaskKey(data, project, key) {
  if (typeof key !== 'string' || !key || key.length > 500) refuse('refusal.badTask');
  if (key.startsWith('task:')) manualTaskOf(data, project, key);
  else if (!(key.startsWith('chain:') && UUID.test(key.slice(6))) && !(key.startsWith('plan:') && PLAN_ID_ALONE.test(key.slice(5))) && !isPlan(await planNames(project), key)) {
    refuse('refusal.noTask', {}, 404);
  }
  return key;
}
// What a task keeps in the state is only what the user decided: an entry left with nothing in it goes away.
function dropIfEmpty({ state }, id) {
  if (state.tasks[id] && !Object.keys(state.tasks[id]).length) delete state.tasks[id];
}
// Takes away from a task what links it to a goal or an area being deleted (gone tells which values), its conflicts
// (see absorb) included: a choice of something that no longer exists is no choice left. Says whether it changed it.
function unlink(f, field, gone) {
  let changed = false;
  if (gone(f?.[field])) { delete f[field]; changed = true; }
  const values = f?.conflicts?.[field];
  if (values?.some((c) => gone(c.value))) {
    f.conflicts[field] = values.filter((c) => !gone(c.value));
    if (!inConflict(f.conflicts[field], choiceOf(f, field))) delete f.conflicts[field];
    if (!Object.keys(f.conflicts).length) delete f.conflicts;
    changed = true;
  }
  return changed;
}

const slug = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
  .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);
function uniqueId(base, used) {
  let id = base, n = 2;
  while (used.has(id)) id = `${base}-${n++}`;
  return id;
}

// How Claude talks: the levels chosen, by option, and with them the name of the language of the level `fixed`: what is not sent stays.
function readTalk(v, { talk: saved }) {
  if (!isObject(v)) refuse('refusal.notOneOf', { field: { code: 'field.talk' }, values: TALK.map((o) => o.id).join(', ') });
  const next = isObject(saved) ? { ...saved } : {};
  for (const [k, level] of Object.entries(v)) {
    const option = TALK.find((o) => o.id === k);
    if (option) next[k] = readChoice(level, Object.keys(option.levels), 'field.talk');
    else if (k === 'languageName') next.languageName = languageName(level) ?? refuse('refusal.languageName');
    else refuse('refusal.unknownField', { field: k.slice(0, 60) });
  }
  if (v.language === 'fixed' && !languageName(next.languageName)) refuse('refusal.languageName');
  return next;
}

// guide: whether the guide of the first start is open. Its first answer comes with true, which keeps it open although a
// project is then followed, and each of its last two buttons sends false; once it is done it stays done, whatever a page
// left open on its first question sends. The language that comes with it is the one the guide shows, not one the person
// has chosen over another: it is saved only when none is, or that same page would put its own back (B103).
function editSettings(b, { config }) {
  const updates = {};
  if (given(b, 'name')) updates.name = readText(b.name, 80, 'field.name');
  if (given(b, 'activeDays')) {
    if (!Number.isInteger(b.activeDays) || b.activeDays < 1 || b.activeDays > 365) refuse('refusal.activeDays');
    updates.activeDays = b.activeDays;
  }
  if (given(b, 'claudeLimits')) updates.claudeLimits = readBoolean(b.claudeLimits, 'field.claudeLimits');
  if (given(b, 'taskNotifications')) updates.taskNotifications = readBoolean(b.taskNotifications, 'field.taskNotifications');
  if (given(b, 'autoStart')) updates.autoStart = readBoolean(b.autoStart, 'field.autoStart');
  if (given(b, 'language')) updates.language = readChoice(b.language, Object.keys(LANGUAGES), 'field.language');
  if (given(b, 'guide')) {
    updates.guide = readBoolean(b.guide, 'field.guide') && guideOpen(config);
    if (savedLanguage(config)) delete updates.language;
  }
  if (given(b, 'look')) updates.look = readChoice(b.look, LOOKS, 'field.look');
  if (given(b, 'talk')) updates.talk = readTalk(b.talk, config);
  if ('name' in updates) config.user = { ...config.user, name: updates.name };
  for (const k of ['activeDays', 'claudeLimits', 'taskNotifications', 'autoStart', 'language', 'look', 'guide', 'talk']) if (k in updates) config[k] = updates[k];
}

// A goal's parent must be a goal with no parent of its own: milestones are one level deep, never more.
function readParent(data, v, o) {
  if (v === '' || v === null) return null;
  const parent = goalOf(data, v, 400);
  if (parent.parent) refuse('refusal.milestoneOfMilestone');
  if (o && parent.id === o.id) refuse('refusal.milestoneOfItself');
  if (o && data.state.goals.some((x) => x.parent === o.id)) refuse('refusal.hasMilestones');
  return parent.id;
}

// The longest goal or milestone title.
const GOAL_TITLE_MAX = 300;

function editGoal(b, draft) {
  const { config, state } = draft;
  const o = given(b, 'id') || b.delete === true ? goalOf(draft, b.id) : null;
  if (b.delete === true) {
    // Its milestones go with it, and tasks that led to any of them are unlinked (they stay, with no goal), as are the
    // projects, those no longer followed too.
    const removing = new Set([o.id, ...state.goals.filter((x) => x.parent === o.id).map((x) => x.id)]);
    state.goals = state.goals.filter((x) => !removing.has(x.id));
    for (const [k, f] of Object.entries(state.tasks)) if (unlink(f, 'goal', (v) => removing.has(v))) dropIfEmpty(draft, k);
    for (const p of [...config.projects, ...config.removed]) if (Array.isArray(p.goals)) p.goals = p.goals.filter((id) => !removing.has(id));
    return {};
  }
  const fields = {};
  if (!o || given(b, 'title')) fields.title = readText(b.title, GOAL_TITLE_MAX, 'field.title', true);
  if (given(b, 'why')) fields.why = readText(b.why, 2000, 'field.why');
  if (given(b, 'doneWhen')) fields.doneWhen = readText(b.doneWhen, 2000, 'field.doneWhen');
  if (given(b, 'due')) fields.due = readDate(b.due);
  if (given(b, 'status')) fields.status = readChoice(b.status, ['active', 'reached', 'dropped'], 'field.status');
  if (given(b, 'parent')) fields.parent = readParent(draft, b.parent, o);
  if (o) {
    Object.assign(o, fields);
    return {};
  }
  const id = newId(new Set(state.goals.map((x) => x.id)));
  state.goals.push({ id, title: '', why: '', doneWhen: '', due: '', parent: null, status: 'active',
    created: localDate(new Date()), ...fields });
  return { id };
}

const TASK_STATUSES = ['todo', 'doing', 'paused', 'done'];

// Writes fields into a task's choices f, each with the time it was chosen when it is one of the decisions a card can
// take too (see DECISIONS), so that the latest decision counts (see factsOf). undefined, and an empty text or date,
// remove the field: its time stays, and says it was cleared, so that an older card does not bring it back (see
// pageDecision). For the area, '' is a choice ("no area") and stays.
// The time is the clock's, but always after the one this server gave last. The clock counts milliseconds, and it can be
// set back: two status clicks within one millisecond would share a time, and a click after the clock was set back would
// be earlier than the choice it replaces. Undo tells a click from the one after it by its time, and puts back only an
// earlier time (see undoStatus): it would take away the second click with the first one's Undo, or refuse a click's
// own Undo. The last time given is kept when an Undo puts an earlier one back, so the next click never takes the time
// of the click undone. Only the times this server gave count, never one read from disk: a time saved in the future, by
// a clock that was ahead or by hand, would carry every later choice there, where no card could replace them (see
// pageDecision). So after a restart with the clock set back behind the latest choice, a click's own Undo can still be
// refused, and the choice stays as the click made it.
let lastChoiceAt = 0;
function choose(f, fields) {
  lastChoiceAt = Math.max(Date.now(), lastChoiceAt + 1);
  const now = new Date(lastChoiceAt).toISOString();
  for (const [k, v] of Object.entries(fields)) {
    if (DECISIONS.includes(k)) (f.decidedAt ||= {})[k] = now;
    if (v === undefined || (v === '' && k !== 'area')) delete f[k];
    else f[k] = v;
  }
}

// The date of a wait chosen on the page counts for the wait the task has when it is saved (see factsOf), so a page left
// open on a wait that has ended since, or been followed by another, would give the new wait a date chosen for the old
// one. The page sends back the id of the wait it showed, and the task is read again as it is now, from the
// conversations on disk: a date for any other wait is refused, and the wait now on keeps what it had. Gives the task as
// read, for what else the date must match (see resolveConflict).
const checkWait = async (project, key, id) => sameWait(await taskNow(project, key), id);
async function taskNow(project, key) {
  const { tasks } = await buildProject(project, goalOverview(), ownLanguage());
  await publish({ inChange: true });
  return tasks.find((t) => t.key === key);
}
const sameWait = (task, id) => (task?.wait?.id === id ? task : refuse('refusal.waitChanged', {}, 409));

// The key under which a task's choices are saved now, with the project read again from the conversations on disk, as
// for the date of a wait (see checkWait), and the choices saved under former keys of its tasks moved in the draft; and
// the task as that same reading shows it, for the wait a date is sent for. The choices of a chain that joined another
// task move there only after the build has chosen the tasks, in a write of their own that can fail and leave them where
// they were (see buildAll): a field written under the task's key would then sit beside the choice the page showed,
// which the next move would bring back and offer against it in a conflict, and a status click's Undo would put back the
// wrong choice. And the page names a task by the key it had when the page was drawn: that of a chain is its first
// conversation's, which by the time of the edit or of an Undo may be in a plan's task, a manual task or an earlier
// chain; that of a plan can be the name its file had, or an id Claude changed since. Moved in the draft, the choices
// are written with the change or not at all, and the key of a chain gives way to that of the task its first
// conversation is in now, a plan's to the one it is known by now.
async function keyNow(draft, project, key) {
  const moves = [], keys = new Map();
  const { tasks } = await buildProject(project, goalOverview(), ownLanguage(), null, moves, keys);
  await publish({ inChange: true });
  moveFormerKeys(moves, draft);
  const now = keys.get(key.startsWith('chain:') ? key.slice(6) : key) || key;
  return { key: now, task: tasks.find((t) => t.key === now) };
}

// Every task can be renamed. A manual task always has a title; another one cleared takes back the name it has by
// itself (see buildProject).
const readTitle = (v, key) => readText(v, 200, 'field.title', key.startsWith('task:'));

// The waits of the plan's batches the page was showing when the person chose a status, by their ids (see factsOf). A
// page open since before it sent them gives none: which it showed is not known, and none is passed over.
function readWaits(b, withStatus) {
  if (!given(b, 'waits')) return [];
  if (!withStatus || !Array.isArray(b.waits) || b.waits.length > MAX_BATCHES || b.waits.some((id) => typeof id !== 'string' || id.length > 500)) refuse('refusal.offerFields');
  return b.waits;
}
const batchesWaiting = (task) => (task?.wait?.batches ?? []).filter((w) => w.id);
const noteWait = (f, { id }, what) => { f.batchWaits = { ...f.batchWaits, [id]: { ...f.batchWaits?.[id], ...what } }; };
// Saves in f, a task's choices, the status the person chose, and says that the batches of its plan that wait no longer
// do (see factsOf): of those waiting now, in the task as just read, the ones the page showed (seen). One that began to
// wait since then still does, so the person sees it before it goes. "Automatic" leaves them all to the plan.
function chooseStatus(f, status, task, seen) {
  choose(f, { status });
  if (f.status) for (const w of batchesWaiting(task)) if (seen.includes(w.id)) noteWait(f, w, { passed: f.decidedAt.status });
}

async function editTask(b, draft, lang) {
  const { state } = draft;
  const project = projectOf(draft, b.project);
  const sent = await readTaskKey(draft, project, b.key);
  const fields = {}; // undefined = remove the field
  if (given(b, 'status')) fields.status = b.status === 'auto' ? undefined : readChoice(b.status, [...TASK_STATUSES, 'auto'], 'field.status');
  if (given(b, 'readyWhen')) fields.readyWhen = readText(b.readyWhen, 300, 'field.readyWhen');
  if (given(b, 'notes')) fields.notes = readText(b.notes, 4000, 'field.notes');
  if (given(b, 'priority')) fields.priority = readChoice(b.priority, ['high', 'normal', 'low'], 'field.priority');
  if (given(b, 'due')) fields.due = readDate(b.due);
  if (given(b, 'by')) fields.by = readDate(b.by);
  if (given(b, 'wait') !== given(b, 'by')) refuse('refusal.waitWithDate');
  // The page sends the id of the wait it shows (see factsOf), never empty: any other value names no wait.
  if (given(b, 'wait') && (typeof b.wait !== 'string' || !b.wait)) refuse('refusal.waitWithDate');
  if (given(b, 'goal')) fields.goal = readGoalLink(draft, b.goal);
  if (b.area !== undefined) fields.area = b.area === null ? undefined : readArea(project, b.area);
  if (given(b, 'title')) fields.title = readTitle(b.title, sent);
  const seen = readWaits(b, given(b, 'status'));
  // Every field is written where the task's choices are now, together with them (see keyNow): what a status click
  // replaces is the choice the page showed, which Undo puts back, and any other field lands as the value, not in a
  // conflict with the one it replaced. The values are read first, so one refused costs no reading of the project; the
  // one reading gives the key and the wait now on, which a date must be for (see checkWait).
  const { key, task } = await keyNow(draft, project, sent);
  // A chain's key can give way to a manual task's: its title is read again for that task.
  if (given(b, 'title') && key !== sent) readTitle(b.title, key);
  if (given(b, 'by')) sameWait(task, b.wait);
  const id = `${project.id}|${key}`;
  // What a plan with the method's header holds is written there, and nowhere else, by its own card or by the task that
  // stands for it (planAt, see buildProject): when it is done, whose saved choice has no use any more; and that it is, once
  // every batch is closed, after which the task is done by its plan and needs no choice. The page sends the copy of the plan
  // it showed (b.planAt, none or null where it showed none) and the words it showed (b.was): of another copy, or over other
  // words, the click says nothing, and is refused. A plan that cannot be written now is done here all the same, as one with
  // batches open is, and the answer says why its file does not say it.
  if (given(b, 'readyWhen') && task?.readyFromPlan && !task.planAt) refuse('refusal.planElsewhere', {}, 409);
  const answer = {}, closes = fields.status === 'done' && Boolean(task?.planAt) && allClosed(task.plan), notShown = (e) => e.key === 'refusal.planChanged';
  if ((given(b, 'readyWhen') || closes) && (b.planAt ?? null) !== (task?.planAt ?? null)) refuse('refusal.planChanged', {}, 409);
  // No words, for a plan that has none, is a choice about those a card gave, and is kept here.
  if (task?.planAt && (fields.readyWhen || (given(b, 'readyWhen') && task.readyFromPlan))) {
    const words = oneLine(fields.readyWhen) || null, saved = state.tasks[id], shown = typeof b.was === 'string' ? oneLine(b.was) : null;
    const same = ({ doneWhen }) => shown === oneLine(doneWhen ?? (task.readyFromPlan ? '' : task.readyWhen));
    try {
      Object.assign(answer, await writePlan(project, task, lang, same, (text) => withFields(text, { done_when: words }), { do: 'doneWhen' }));
      delete fields.readyWhen;
      // A manual task's own words, which the plan's were hiding, stay: they show again once it no longer stands for the plan.
      if (!task.manual || !task.readyFromPlan) {
        for (const kept of [saved, saved?.decidedAt, saved?.conflicts]) if (kept) delete kept.readyWhen;
        for (const k of ['decidedAt', 'conflicts']) if (saved?.[k] && !Object.keys(saved[k]).length) delete saved[k];
      }
    } catch (e) {
      // A plan that says nothing of it keeps the person's words here, as it always has.
      if (!(e instanceof Refusal) || notShown(e) || task.readyFromPlan) throw e;
    }
  }
  if (closes) {
    try {
      Object.assign(answer, await writePlan(project, task, lang, ({ plan }) => allClosed(plan), (text) => withFields(text, { status: 'done' }), { do: 'planDone' }));
      fields.status = undefined;
    } catch (e) {
      if (!(e instanceof Refusal) || notShown(e)) throw e;
      answer.notInPlan = lang.t(e.key, e.params);
    }
  }
  const f = (state.tasks[id] ||= {});
  const replaced = statusChoice(f);
  // A date for a wait only the plan says is kept with that wait (batchWaits, see factsOf), and one for a wait a card
  // began also with the batches it is about, which can go on waiting without the card.
  const { by, status, ...rest } = fields;
  if (given(b, 'status')) chooseStatus(f, status, task, seen);
  choose(f, given(b, 'by') && task.wait.since ? { ...rest, by } : rest);
  if (given(b, 'by')) for (const w of batchesWaiting(task)) noteWait(f, w, { by: { value: by, at: new Date().toISOString() } });
  dropIfEmpty(draft, id);
  // The answer to a status click says what "Undo" sends back (see undoStatus): the choice the click made, with the time
  // recorded for it, and the one it replaced.
  // `write` is the change in the plan, when the click made one, which goes back with it.
  const { undo: write, ...said } = answer;
  if (given(b, 'status')) return { ...said, undo: { ...statusChoice(f), replaced: replaced.status, replacedAt: replaced.at, ...(write && { write }) } };
  return answer;
}

// The status chosen on the page as the state keeps it: its value, null when it is automatic, and the time of the
// choice, null when the page never chose it or chose it before the cards (see pageDecision).
const statusChoice = (f) => ({ status: f.status ?? null, at: f.decidedAt?.status ?? null });

// "Undo" after a status click puts back the choice the click replaced, its value and its time, as the answer to the
// click gave them (see editTask), or no choice at all when there was none. Sent as a new choice, it would be the
// person's latest decision: it would end the wait of a card written before the click, and a pause chosen before the
// click would be lost (see factsOf). Only while the click's choice is still the one saved: a choice made since is not
// undone. The times are checked as times, the one put back earlier than the click's, and the values as statuses. The
// page sends the key the task had at the click: where the click's choice is now, the choice is checked and put back
// (see keyNow), never in a task found by its status and time, which another task can share.
async function undoStatus(b, draft) {
  const project = projectOf(draft, b.project);
  const key = await readTaskKey(draft, project, b.key);
  const status = (v) => (v === null ? null : readChoice(v, TASK_STATUSES, 'field.status'));
  const click = { status: status(b.status), at: isTime(b.at) ? b.at : refuse('refusal.badUndo') };
  const back = { status: status(b.replaced), at: b.replacedAt === null ? null
    : isTime(b.replacedAt) && timeOf(b.replacedAt) < timeOf(click.at) ? b.replacedAt : refuse('refusal.badUndo') };
  const id = `${project.id}|${(await keyNow(draft, project, key)).key}`; // last: it reads the project again
  const f = draft.state.tasks[id];
  if (!f || !sameValue(statusChoice(f), click)) refuse('refusal.statusChanged', {}, 409);
  if (given(b, 'write')) await undoWrite(b.write, draft); // what the click wrote in the plan (see editTask)
  if (back.status === null) delete f.status;
  else f.status = back.status;
  if (back.at === null) delete f.decidedAt.status;
  else f.decidedAt.status = back.at;
  if (!Object.keys(f.decidedAt).length) delete f.decidedAt;
  // The batches that choice said no longer wait do again (see chooseStatus).
  for (const w of Object.values(f.batchWaits ?? {})) if (w.passed === click.at) delete w.passed;
  for (const [k, w] of Object.entries(f.batchWaits ?? {})) if (!Object.keys(w).length) delete f.batchWaits[k];
  if (f.batchWaits && !Object.keys(f.batchWaits).length) delete f.batchWaits;
  dropIfEmpty(draft, id);
}

// The person's choice among the values joined tasks saved for a field (see absorb): one of those kept, sent as it is,
// never a new one, which the field's own action would validate. The other values go; the chosen one counts from now.
// A wait's date is sent with the wait the page showed, and refused for any other, as from the task panel (see
// checkWait); and it is one the panel offers for that wait (see offeredValues), never one kept from an earlier wait nor
// the only one left, which the wait shows already: kept, it would clear the dates offered for the wait, or settle a
// conflict with a date the panel never offered. A status is saved as one chosen in its own field, with the waits it passes
// over (see chooseStatus).
async function resolveConflict(b, draft) {
  const project = projectOf(draft, b.project);
  const key = await readTaskKey(draft, project, b.key);
  const f = draft.state.tasks[`${project.id}|${key}`];
  const kept = typeof b.field === 'string' && f?.conflicts && Object.hasOwn(f.conflicts, b.field) ? f.conflicts[b.field]
    : refuse('refusal.noConflict', {}, 404);
  if (given(b, 'wait') !== (b.field === 'by')) refuse('refusal.waitWithDate');
  const picked = kept.find((c) => sameValue(c.value, b.value)) || refuse('refusal.notAConflictValue');
  const seen = readWaits(b, b.field === 'status');
  // A manual task always has a title (see editTask): the one a joined task cleared cannot be picked for it.
  if (b.field === 'title' && key.startsWith('task:')) readText(picked.value, 200, 'field.title', true);
  if (b.field === 'by') { // last: it reads the project again
    const offered = (await checkWait(project, key, b.wait)).conflicts.find((c) => c.field === 'by')?.values || [];
    if (!offered.some((c) => sameValue(c.value, picked.value))) refuse('refusal.notAConflictValue');
  }
  if (b.field === 'status') chooseStatus(f, picked.value, await taskNow(project, key), seen);
  else choose(f, { [b.field]: picked.value });
  delete f.conflicts[b.field];
  if (!Object.keys(f.conflicts).length) delete f.conflicts;
}

function editManualTask(b, draft) {
  const { state } = draft;
  const project = projectOf(draft, b.project);
  if (b.delete === true) {
    manualTaskOf(draft, project, b.key);
    delete state.tasks[`${project.id}|${b.key}`];
    return {};
  }
  const t = { manual: true, created: new Date().toISOString() };
  // A quick note of the column of the bugs or of the proposals is a manual task of that kind (see noteKind), set once.
  if (given(b, 'kind')) t.kind = readChoice(b.kind, Object.keys(REGISTER_FILES), 'field.kind');
  // Its title and goal are choices with their time, as on any task (see choose). A goal sent empty or null is the choice
  // of no goal, which keeps its time like a goal cleared on the page, so the task is not flagged as never asked (see
  // factsOf); a goal not sent at all is not decided yet.
  choose(t, { title: readText(b.title, 200, 'field.title', true) });
  if (b.area != null) t.area = readArea(project, b.area);
  if (given(b, 'goal')) choose(t, { goal: readGoalLink(draft, b.goal) });
  const key = newTaskKey(state);
  state.tasks[`${project.id}|${key}`] = t;
  return { key };
}
// The key of a new manual task. Its id goes into the mark of the starting prompt: unique across all projects.
const newTaskKey = (state) => 'task:' + newId(new Set(Object.keys(state.tasks).map((k) => k.split('|task:')[1]).filter(Boolean)));

// A bug or a proposal started from the board: POST /api/resume with mode entry, the project, the kind and the number,
// and, for a proposal whose own prompt the panel showed, the digest of its words. The register is read again, never
// taken from the cache: an entry gone from it, one whose number two rows share, and one whose own prompt is not the one
// the panel showed (another, or none where it showed one, or one where it showed none) are refused, as is an entry
// already started, which is a task now (see tieEntries), and a bug its row marks as closed (see bugRow), also with its
// task done: there is nothing to check, only the file to put right. A proposal with its own prompt opens that prompt as it
// is, and no task is made: its chain ties it (see tieEntries); but only at its first start, never from a row back with its
// task done, which checks first whether the entry is done (R-55 I1). Any other entry is started as a manual task that names it
// (entry, see taskEntry), whose start prompt the server composes (see startPrompt): the one the entry already has and no
// conversation has used yet, else a new one, titled as the entry. In the line of changes, so that two clicks make one.
// Everything is decided on one version of the register: the entry checked, the task it already has and that task's
// prompt, which the project's build gives from its own reading. A register written after the first reading, before or
// during the build, by a conversation or by hand, is read again from the start, and everything decided again,
// REGISTER_TRIES times at most: an entry removed, numbered twice or changed meanwhile is then refused, and a change
// elsewhere in the file starts it all the same.
// Gives { key, prompt }, the task and its start prompt, in lang, or { prompt }, the own prompt.
async function startEntry(b, draft, lang) {
  const { state } = draft;
  const project = projectOf(draft, b.project);
  const kind = readChoice(b.kind, Object.keys(REGISTER_FILES), 'field.kind');
  const number = Number.isInteger(b.number) && ENTRY_NUMBER.test(String(b.number)) ? b.number : refuse('refusal.badEntry');
  const digest = given(b, 'digest') ? readDigest(b.digest) : null;
  let file;
  for (let tries = 0; tries < REGISTER_TRIES; tries++) {
    const at = await entryPlace(project, kind, number), { root, got } = at;
    ({ file } = at);
    if (at.state !== 'ok') refuse('refusal.registerUnreadable', { file }, 409);
    if (at.shared) refuse('refusal.entryInTwo', { files: at.shared.join(', ') }, 409);
    const rows = at.rows.filter((r) => r.number === number);
    if (!rows.length) refuse('refusal.entryGone', { file }, 404);
    if (rows.length > 1) refuse('refusal.entryTwice', { file }, 409);
    if (rows[0].problem === 'closed') refuse('refusal.bugClosed', { file }, 409);
    // The project as it is now, read again from the conversations on disk, as for the date of a wait (see checkWait).
    const overview = goalOverview();
    const { tasks, registers } = await buildProject(project, overview, lang);
    await publish({ inChange: true });
    // The file as the first reading found it, or the build may have read another version: every write changes its
    // size or its times, the change time included, which no program can set back.
    const now = await fsp.stat(path.join(root, file)).catch(() => null);
    if (!now || !sameFile(got.st, now)) continue;
    const row = registers[kind].rows?.find((r) => r.number === number && !r.duplicate);
    if (row?.task) refuse('refusal.entryStarted', { file }, 409);
    // A row back with its task done starts with the prompt that checks it first, its own prompt included, which opens
    // as it is only at the first start (R-55 I1): the panel shows the words that open, and sends their digest.
    const again = Boolean(row?.doneTask);
    const own = again ? null : rows[0].prompt ?? null;
    if ((own === null) !== (digest === null) || (own !== null && digestOf(own) !== digest)) refuse('refusal.entryChanged', {}, 409);
    if (own !== null) return { prompt: own };
    const unused = tasks.find((t) => t.row && t.entry && entryKey(t.entry) === entryKey({ kind, number }));
    if (unused) return { key: unused.key, prompt: unused.startPrompt };
    const key = newTaskKey(state);
    const t = { manual: true, created: new Date().toISOString(), entry: { kind, number } };
    choose(t, { title: rows[0].title ? shorten(rows[0].title, ENTRY_TITLE_MAX - 1) : `${kind === 'bug' ? 'B' : 'P'}${number}` });
    state.tasks[`${project.id}|${key}`] = t;
    // What the build will compose for it (see buildProject): a new task has no notes, no goal and no condition yet.
    return { key, prompt: startPrompt(lang, key.slice(5), { title: t.title, entry: { ...t.entry, again } }, overview, [file]) };
  }
  refuse('refusal.registerUnreadable', { file }, 409);
}

// The folder of a project: a real one, given in full (~ is understood).
async function readFolder(v) {
  let p = readText(v, 1000, 'field.path', true);
  if (p === '~' || p.startsWith('~/')) p = path.join(os.homedir(), p.slice(1));
  if (!path.isAbsolute(p)) refuse('refusal.folderNotAbsolute');
  p = path.resolve(p);
  if (!(await isDir(p))) refuse('refusal.noFolder');
  return p;
}
// Where the plans are: a path inside the project, with * for the part that changes.
function readPlans(v) {
  const t = readText(v, 200, 'field.plans');
  if (t && (path.isAbsolute(t) || t.split('/').includes('..') || !/^[\w\-./*]+$/.test(t))) refuse('refusal.badPlans');
  return t;
}
// The files of a project's bugs or proposals, one after the other with a comma between, kept in the settings as a manifest
// has them (see registerPlaces). None, or the usual one alone, says nothing: the project has the usual one.
function readRegisterFiles(v, kind, field) {
  const files = readText(v, 2000, field).split(',').map((x) => x.trim().replace(/^(?:\.\/)+/, '')).filter(Boolean);
  for (const file of files) if (registerProblem(file)) refuse('refusal.badRegisterFile', { file: shorten(file) });
  return files.length && !(files.length === 1 && files[0] === REGISTER_FILES[kind]) ? files.map((file) => ({ file })) : undefined;
}
// Refused when one file would be of two things, or twice of one, as in a manifest (see readManifest).
async function checkRegisterFiles(project) {
  const all = Object.entries(REGISTER_KEYS).flatMap(([kind, key]) => (Array.isArray(project[key]) ? project[key].map((x) => String(x?.file)) : REGISTER_FILES[kind])), like = all.map((f) => f.normalize().toLowerCase());
  const twice = all.find((f, i) => like.indexOf(like[i]) !== i);
  if (twice) refuse('refusal.registerFileTwice', { file: twice });
}

// The ids a new folder must not get: those of followed and removed projects, and any with tasks saved in the state
// (projects removed before "removed" existed left their tasks there with no folder to go back to).
function reservedIds({ config, state }) {
  const used = new Set([...config.projects, ...config.removed].map((p) => p.id));
  for (const k of Object.keys(state.tasks)) used.add(k.slice(0, k.indexOf('|')));
  return used;
}

// The goals of a project once the person has ticked or unticked some, { <id>: true | false }, on those `saved` with it. Only
// what changed is sent: a whole list, from a page left open, would undo what another has saved since. What is ticked must
// be a goal, and no milestone; what is unticked can be gone. Any other id saved stays, though nobody sees it (see goalsOf).
function readTies(data, saved, v) {
  if (v === null || typeof v !== 'object' || Array.isArray(v) || Object.values(v).some((on) => typeof on !== 'boolean')) refuse('refusal.badTies');
  const ticked = Object.keys(v).filter((id) => v[id]);
  for (const id of ticked) if (goalOf(data, id, 400).parent) refuse('refusal.tieToMilestone');
  if (!Array.isArray(saved)) return ticked.length ? ticked : saved;
  return [...saved.filter((id) => !Object.hasOwn(v, id) || v[id]), ...ticked.filter((id) => !saved.includes(id))];
}

async function editProject(b, draft) {
  const { config } = draft;
  if (given(b, 'id')) {
    const p = projectOf(draft, b.id);
    if (b.remove === true) {
      // Its tasks stay in the state, and the project in "removed": adding the folder again brings both back.
      config.projects = config.projects.filter((x) => x !== p);
      config.removed = [...config.removed.filter((x) => x.id !== p.id && path.resolve(x.path) !== path.resolve(p.path)), p];
      return {};
    }
    const fields = {};
    if (given(b, 'name')) fields.name = readText(b.name, 100, 'field.projectName', true);
    if (given(b, 'plans')) fields.plans = readPlans(b.plans);
    if (given(b, 'goals')) fields.goals = readTies(draft, p.goals, b.goals);
    if (given(b, 'bugs')) fields.bugs = readRegisterFiles(b.bugs, 'bug', 'field.bugs');
    if (given(b, 'proposals')) fields.proposals = readRegisterFiles(b.proposals, 'proposal', 'field.proposals');
    if ('bugs' in fields || 'proposals' in fields) await checkRegisterFiles({ ...p, ...fields });
    Object.assign(p, fields);
    if ('plans' in fields) delete p.planPattern; // the old regex would only confuse whoever reads the file
    if (given(b, 'one')) {
      const one = readBoolean(b.one, 'field.one');
      const parts = await sameQuestion(p, one, b.parts);
      p.one = one;
      if (parts) p.apart = one ? undefined : parts;
    }
    return {};
  }
  const folder = await readFolder(b.path);
  if (config.projects.some((p) => path.resolve(p.path) === folder)) refuse('refusal.folderFollowed');
  const chosen = given(b, 'name') ? readText(b.name, 100, 'field.projectName') : '';
  // The plans of a project that Zordon prepares are where its rule says (see prepare).
  const plans = await ownWay(await fsp.realpath(folder)) ? '' : PLANS;
  // A folder followed before comes back as it was: same id (so its tasks), name, plans, areas and goals.
  const returning = config.removed.find((p) => path.resolve(p.path) === folder);
  if (returning) {
    config.removed = config.removed.filter((p) => p !== returning);
    config.projects.push({ ...returning, one: undefined, apart: undefined, name: chosen || returning.name || path.basename(folder), plans: returning.plans || plans });
    return { id: returning.id };
  }
  const name = chosen || path.basename(folder) || folder;
  const id = uniqueId(slug(name) || 'project', reservedIds(draft));
  config.projects.push({ id, name, path: folder, plans, areas: [] });
  return { id };
}

// ---------- the system's window to choose a folder ----------

// A browser never tells a page where a folder is, so the window is opened from here. The person's words and paths reach
// each program as data, as an argument or in its environment, never inside its code. On macOS the window stands over the
// browser, and can make a new folder too.
const MAC_WINDOW = `function run([message, choose]) {
  ObjC.import('AppKit');
  const app = $.NSApplication.sharedApplication, panel = $.NSOpenPanel.openPanel;
  app.setActivationPolicy($.NSApplicationActivationPolicyAccessory);
  panel.canChooseFiles = false; panel.canChooseDirectories = true; panel.canCreateDirectories = true;
  panel.message = message; panel.prompt = choose; panel.level = $.NSModalPanelWindowLevel;
  app.activateIgnoringOtherApps(true);
  return Number(panel.runModal) === 1 ? panel.URL.path.js : ''; // osascript gives a whole number of the system as a text
}`;
const WINDOWS_WINDOW = ["$ErrorActionPreference = 'Stop'", '[Console]::OutputEncoding = New-Object Text.UTF8Encoding $false', 'Add-Type -AssemblyName System.Windows.Forms',
  '$over = New-Object Windows.Forms.Form -Property @{ TopMost = $true }', '$window = New-Object Windows.Forms.FolderBrowserDialog', '$window.Description = $env:ZORDON_MESSAGE',
  "if ($window.ShowDialog($over) -eq 'OK') { [Console]::Write($window.SelectedPath) }"].join('; ');
const hasScreen = () => Boolean(process.env.DISPLAY || process.env.WAYLAND_DISPLAY); // of a Linux computer: none over ssh
// The programs that open it, the first there is: [program, arguments, environment].
function folderWindows(lang) {
  const message = lang.t('folder.message');
  if (process.platform === 'darwin') return [['osascript', ['-l', 'JavaScript', '-e', MAC_WINDOW, message, lang.t('folder.take')]]];
  if (process.platform === 'win32') return [['powershell.exe', ['-NoProfile', '-STA', '-Command', WINDOWS_WINDOW], { ZORDON_MESSAGE: message }]];
  if (!hasScreen()) return [];
  return [['zenity', ['--file-selection', '--directory', `--title=${message}`]], ['kdialog', ['--title', message, '--getexistingdirectory', os.homedir()]]];
}

// Opens it and gives the path chosen, null when it was closed with none. One at a time: a second would hide the first. It
// goes with whoever asked, a page closed meanwhile, and with Zordon: nobody would hear what is chosen there.
let folderWindow = null;
const closeFolderWindow = () => folderWindow?.kill?.();
async function chooseFolder(_, lang, res) {
  if (folderWindow) refuse('refusal.folderWindowOpen', {}, 409);
  folderWindow = {};
  res.on('close', closeFolderWindow);
  try {
    for (const [program, args, env] of folderWindows(lang)) {
      const asked = run(program, args, { env: { ...process.env, ...env } });
      folderWindow = asked.child;
      try {
        return { path: (await asked).stdout.replace(/\r?\n$/, '') || null };
      } catch (e) {
        if (e.code === 'ENOENT') continue;
        // zenity and kdialog say this way that it was closed with none.
        if (e.code === 1 && process.platform !== 'darwin' && process.platform !== 'win32') return { path: null };
        break;
      }
    }
  } finally { folderWindow = null; }
  refuse('refusal.noFolderWindow', {}, 501);
}

// The files a project keeps its bugs and proposals in, as they are born: the form readBugs and readProposals look for, with
// no entry yet, under the words that say how one is written. Those are in the language of the page; what Zordon looks
// for is the same in every language, so it is here and not in the catalogs.
const BUG_TABLE = '| # | what | found | status |\n|---|---|---|---|';
const newRegister = (lang, kind) => (kind === 'bug' ? [lang.t('files.bugs'), '## Open', BUG_TABLE, '## Closed', BUG_TABLE]
  : [lang.t('files.proposals'), '## To build', '## To verify']).join('\n\n') + '\n';

// Where a project that Zordon prepares keeps its plans and its reviews.
const PLANS = 'docs/plan-*.md';
const REVIEWS = 'tasks/review';
// The rule that says how such a project is kept: where it is, Zordon prepared the project.
const RULE = '.claude/rules/zordon.md';
// What says that a project has its own way already: instructions for Claude or for other agents, the method, the folder of
// another system of plans (GSD). There the method comes with the skill `adopt`, which shows every conflict to the person.
const OWN_WAY = ['CLAUDE.md', 'CLAUDE.local.md', '.claude/CLAUDE.md', '.claude/rules', '.claude/method.json', 'AGENTS.md', '.planning'];
const isThere = (p) => fsp.lstat(p).then(() => true, () => false);
const MODELS = path.join(ROOT, 'plugin', 'skills', 'adopt');
const model = (name) => fsp.readFile(path.join(MODELS, name), 'utf8');
const IGNORED = `# What never goes in a commit: the system's files, installed packages, keys, and what belongs to one computer alone.
.DS_Store
Thumbs.db
node_modules/
.env
.env.*
!.env.example
CLAUDE.local.md
.claude/settings.local.json
.claude/worktrees/
`;

const realHome = () => fsp.realpath(os.homedir()).catch(() => os.homedir());
// Whether a folder, by its real path, is the home folder or one above it: rules put there would hold for every project.
const holdsHome = async (real) => `${await realHome()}${path.sep}`.startsWith(real.endsWith(path.sep) ? real : `${real}${path.sep}`);
// The names of the repositories directly inside a folder, by its real path, that is none itself. They can be the parts of one
// project, as an app with its site and its server, or projects of their own: the two look the same, so the person is asked (see
// partsToAsk). A repository with others inside, as with a submodule, is one project: it has none here.
const repositoriesIn = async (real) => (await isThere(path.join(real, '.git')) ? [] : repositoriesInside(real));
async function repositoriesInside(folder, isOne = isThere) {
  const inside = await fsp.readdir(folder, { withFileTypes: true }).catch(() => []);
  const names = await Promise.all(inside.map(async (d) => d.isDirectory() && await isOne(path.join(folder, d.name, '.git')) && d.name));
  return names.filter(Boolean).sort();
}
// Why a folder, by its real path, gets its registers alone, as the sentence for the person and its values; null when Zordon prepares the whole project. The
// folders above count too, up to the home folder: Claude Code and the plugin read their instructions from there as well.
// The home folder is never prepared; one with repositories inside, given as `parts`, only once the person says that they are one
// project (see projectSaved).
async function ownWay(real) {
  const home = await realHome();
  if (await isThere(path.join(real, RULE))) return null;
  if (await holdsHome(real)) return ['files.holdsOthers'];
  const parts = await repositoriesIn(real);
  if (parts.length) return ['files.holdsOthers', { parts }];
  for (let d = real; d !== home && d !== path.dirname(d); d = path.dirname(d)) {
    for (const name of OWN_WAY) if (await isThere(path.join(d, name))) return ['files.ownWay', { file: d === real ? name : path.join(d, name) }];
  }
  return null;
}

// Makes the folders a file needs, from `folder` down, each of them a folder and no link.
async function makeFolders(folder, name) {
  const steps = name.split('/');
  for (let i = 1; i < steps.length; i++) {
    const at = path.join(folder, ...steps.slice(0, i));
    await fsp.mkdir(at).catch((e) => { if (e.code !== 'EEXIST') throw e; });
    if (!(await fsp.lstat(at)).isDirectory()) throw Object.assign(new Error(at), { code: 'ENOTDIR' });
  }
}
// Makes a file that is not there, with the folders it needs, and never touches one that is: `wx` refuses a name already
// taken, a link included, and follows none. Gives its real path, or null when the name was taken. A folder on the way that is a link is refused, or the file would land outside
// the project. One left half written is taken away, or it would count as there and never be made again.
async function makeFile(folder, name, text) {
  await makeFolders(folder, name);
  const file = path.join(folder, ...name.split('/'));
  let made;
  try { made = await fsp.open(file, 'wx'); } catch (e) { if (e.code === 'EEXIST') return null; throw e; }
  try { await made.writeFile(text); } catch (e) { await fsp.unlink(file).catch(() => {}); throw e; } finally { await made.close(); }
  return fsp.realpath(file);
}

// What a project with no way of its own gets besides its registers: [name, its text].
function wholeProject(p, lang, parts) {
  const area = { id: /^[a-z][a-z0-9-]{0,39}$/.test(p.id) ? p.id : 'project', name: [...p.name].slice(0, 100).join(''), app: true };
  const manifest = { method: 1, plans: [PLANS], reviews: { folder: REVIEWS, from: 'R-1' }, areas: [area] };
  return [
    [RULE, async () => await model('zordon.md') + (parts.length ? partsRule(parts) : '')],
    ['.claude/rules/plans.md', async () => (await model('plans.md')).replace('"plans/*.md"', JSON.stringify(PLANS))],
    ['.claude/method.json', () => JSON.stringify(manifest, null, 2) + '\n'],
    ['CLAUDE.md', () => lang.t('files.claude', { name: p.name }) + '\n'],
    ['AGENTS.md', () => model('reviewer.md')],
    ['CHANGELOG.md', () => lang.t('files.changelog') + '\n'],
    ['docs/glossary.md', () => lang.t('files.glossary') + '\n'],
    [`${REVIEWS}/.gitkeep`, () => ''],
    ['.gitignore', () => IGNORED],
  ];
}

// Gives a project what it lacks to be kept as Zordon's own is, when the person starts to follow it: its registers always,
// and the rest where it has no way of its own (see ownWay). It commits nothing, and the page says so before the click. The rule comes first of the rest: with it there, whatever was left out by an error is
// made the next time the project is added. Returns why it has less than this, as sentences for the person and their values: the
// project is followed all the same. `parts`: the repositories inside it, when the person said that they are one project (see
// makeOne): its rule then says where each thing is committed.
async function prepare(p, lang, parts = []) {
  const own = await ownWay(await fsp.realpath(p.path)), failed = [], lacks = own ? [own] : [];
  // Where a manifest already there says; none while it cannot be used, and each is made with its first entry once it can.
  const places = await placesUnread(p) ? {} : await registerFilesOf(p);
  const files = [...Object.entries(places).flatMap(([kind, all]) => all.map((x) => [x.file, () => newRegister(lang, kind)])), ...(own ? [] : wholeProject(p, lang, parts))];
  await inFiles(async () => {
    for (const [name, text] of files) {
      try {
        const words = await text(), real = await makeFile(p.path, name, words);
        // Written by Zordon and in no commit yet: without this, the first bug noted in a new project would find its file
        // taken for somebody's work in progress.
        if (real) writes.files[real] = { project: p.id, hash: hashOf(Buffer.from(words)), at: new Date().toISOString(), base: null, changes: [{ do: 'prepared' }] };
      } catch (e) { failed.push({ name, error: e.code ?? e.message }); }
    }
    await saveWritesOrSay();
  });
  if (failed.length) lacks.push(['files.notMade', { files: failed.map((f) => f.name).join(', '), error: failed[0].error }]);
  if (!own && !(await makeRepository(p.path))) lacks.push(['files.noGit']);
  return lacks;
}
// The same for the page, null when it lacks nothing. A project added with its registers alone is told why, by what is true now
// and not that day (see methodStanding): its rules can be gone, other projects can come inside it or leave, and with a manifest
// there or above it, as after /zordon-cc:adopt, there is nothing left to say. Of the repositories inside it the person is asked
// instead, and once they answered there is nothing to explain.
function lacksOf(p, { own }, lang) {
  const why = (x) => (['files.ownWay', 'files.holdsOthers'].includes(x[0]) ? !own?.[1]?.parts && own : x);
  return (p.lacks ?? []).map(why).filter(Boolean).map((x) => lang.t(...x)).join(' ') || null;
}
// The repositories inside a project that the page asks about, null for none: whether they are one project. The answer is `one`, and
// a no stays until the person changes it, in the project's settings, or stops following the folder.
const partsToAsk = (p, { own }) => (p.one !== false && own?.[1]?.parts) || null;
// After a no, what the settings say of it: the repositories the person said it of (`apart` in config.json), and those there now, which the
// question is about once asked again: one can have come inside since, and the person never said a word of it. A no from before
// 0.47.0 kept no names. Null when there is no such answer, or nothing left to ask.
const partsApart = (p, { own }) => (p.one === false && own?.[1]?.parts ? { said: p.apart ?? own[1].parts, parts: own[1].parts } : null);
// An answer is to the question the person saw, `parts`: the page can have been open since before a repository came inside or left.
// The same answer given again once there is no question left is the second of two. Gives the repositories answered about, none for that one.
async function sameQuestion(p, one, parts) {
  const { real, own } = await methodStanding(p), now = own?.[1]?.parts;
  if (!real) refuse('refusal.noFolder');
  if (!now && p.one === one) return;
  if (!now || JSON.stringify(now) !== JSON.stringify(parts)) refuse('refusal.partsChanged', {}, 409);
  return now;
}
// What the rule of a project made of several repositories says besides: without it the files of this folder would be looked for
// in the parts, or the parts added here as if they were its files.
const partsRule = (parts) => `- **The code is in repositories of its own**, inside this folder: ${parts.map((name) => `\`${name}/\``).join(', ')}. A change to the code is
  committed in the one it is in, by that one's rules; plans, reviews, bugs, proposals and the other files of this folder are
  committed here. The commit that closes a batch is the one made here, with the plan.
- Files are added here by their names, never with \`git add -A\` or \`git add .\`: git would take those repositories in.
`;
// The person said that the repositories inside a folder are one project: the folder becomes a repository too, and from then on it
// is one with others inside, as any other (see repositoriesIn). Not makeRepository: a folder above it can be a repository, as a
// home folder kept in git, and this one is to be its own. Its parts are left out of no list: Claude's search skips what git
// ignores, and would find nothing of the code. A part with the name of a place Zordon writes in would get those files: then
// nothing is made, and the person chooses another place with Claude. Gives the parts, or none when there is nothing to do, as for the
// second of two answers given together: one at a time, or git would refuse one of them.
const makeOne = (p, lang) => inFiles(async () => {
  const { real, own } = await methodStanding(p), parts = own?.[1]?.parts;
  if (!parts) return [];
  for (const top of new Set(wholeProject(p, lang, parts).map(([name]) => name.split('/')[0]))) {
    if (await isThere(path.join(real, top, '.git'))) refuse('refusal.partInTheWay', { part: top }, 409);
  }
  await gitIn(p.path, ['init', '--quiet']).catch(() => refuse('refusal.oneNoGit', {}, 500));
  return parts;
});

// A folder in no git repository, nor inside one, becomes one, with nothing committed: without it plans and versions have no
// history. Any other answer of git (missing, a repository it does not trust) changes nothing. Whether it is in one now.
async function makeRepository(folder) {
  const git = (...args) => run('git', ['-C', folder, ...args], { timeout: 10_000, env: { ...process.env, LC_ALL: 'C' } });
  try { await git('rev-parse', '--git-dir'); return true; } catch (e) {
    if (!/^fatal: not a git repository \(or any/m.test(e.stderr ?? '')) return false;
  }
  return git('init', '--quiet').then(() => true, () => false);
}

// ---------- what Zordon writes in the files of a project ----------

// Zordon writes in a project only when the person clicks on that very thing: an entry of its registers, a field of a
// plan's header, a choice of its manifest. Every write goes through writeIn, which keeps six rules; if one does not hold,
// nothing is written and the page says why.
// 1. The file is in a git repository that does not ignore it: only git tells whether someone is working on it.
// 2. It has no work in progress: the last commit, git's index and the disk have the same version of it, or it is, byte for
//    byte, as Zordon left it, and the first two still have the version Zordon started from (see whoseNow).
// 3. Only the lines of that field or that entry change, the whole file is checked again by whoever asks, and it stays within the
//    size its reader takes: one more entry must not make a file nobody reads any more.
// 4. What somebody writes in the meantime is never lost: the old file is moved aside before it is read for the last time, and the
//    new one takes the name only while it is free (see swap). Changed in the meantime, the file is left alone.
// 5. All or nothing: the new file is made whole in git's own folder, so that no stray one can end in a commit, and the old
//    one waits there until the end.
// 6. The file is inside the project, a worktree of it included, where Zordon reads it, and in the project's own repository. A
//    path remembered is asked again each time: what is there now can lead elsewhere.
//
// writes.json keeps, by real path, each file Zordon wrote that is in no commit yet: { project, hash, at, base, changes }, with
// the fingerprint of its whole content and the version the last commit had of it when Zordon began to change it (see FILE_VERSION),
// which rule 2 and the commit rest on, and what was changed since, for the page and for the message of the commit. `pending`, by
// real path: a file being replaced, saved before it is, for a start after a stop halfway (see replaceFile). `numbers`, by real
// path: the highest number a proposal of the file is known to have had, never used again even when git no longer tells it (see
// addEntries). `commits`, by the folder it is made in: a commit under way, { branch, commit } from right before it takes git's
// index (see makeCommit). `reviewers`, by the real path of a manifest: the last name of a reviewer of one's own that Zordon
// wrote another over, so that the person can choose it again (see reviewerName).
const WRITES_FILE = path.join(DATA, 'writes.json');
const WRITES_VERSION = 2;
const WRITE_NAME = /^zordon-write-[0-9a-f]{12}$/;
let writes = { files: {}, pending: {}, numbers: {}, commits: {}, reviewers: {} };
const saveWrites = () => writeJson(WRITES_FILE, { version: WRITES_VERSION, ...writes });
const saveWritesOrSay = () => saveWrites().catch((e) => console.error(ownLanguage().t('log.writesNotSaved', { file: WRITES_FILE, problem: e.message })));
const hashOf = (bytes) => crypto.createHash('sha256').update(bytes).digest('hex');

// One write or commit at a time, whatever asked for it. Always inside the line of changes, never the other way round.
let fileQueue = Promise.resolve();
function inFiles(work) {
  const done = fileQueue.then(work);
  fileQueue = done.catch(() => {});
  return done;
}

// git on the files of a project: their names as they are, never as patterns, and no question to a terminal nobody sees. A
// folder of git named in the server's own environment would be another repository's.
const { GIT_DIR, GIT_WORK_TREE, GIT_INDEX_FILE, ...GIT_ENV } = process.env;
const gitIn = async (folder, args, { env, input, ...options } = {}) => {
  const asked = run('git', ['--literal-pathspecs', '-C', folder, ...args],
    { timeout: 10_000, maxBuffer: 64 * 1024 * 1024, env: { ...GIT_ENV, GIT_TERMINAL_PROMPT: '0', ...env }, ...options });
  if (input !== undefined) asked.child.stdin.on('error', () => {}).end(input); // git can stop before the end of it, and says why itself
  return (await asked).stdout;
};
// The same for a question git answers with 1 when the answer is no: '' then, and null when git does not answer.
const askGit = (folder, args, more) => gitIn(folder, args, more).catch((e) => (e.code === 1 ? '' : null));
// The repository a folder is in, { folder, gitDir, common, branch, commit }: its top, a worktree's own; where git keeps that
// one's data, and those it shares with the repository's other worktrees; the branch it is on, null on a commit no branch
// holds; and its last commit, null before the first. Null when it is in none, or git is missing or does not answer. A branch
// with no commit yet and one git cannot read look the same to rev-parse: symbolic-ref gives an error for the second.
async function repositoryOf(folder) {
  const [said, branch] = await Promise.all([askGit(folder, ['rev-parse', '--show-toplevel', '--absolute-git-dir', '--git-common-dir', '--revs-only', 'HEAD']), askGit(folder, ['symbolic-ref', '-q', 'HEAD'])]);
  const [top, gitDir, shared, commit] = (said ?? '').split(/\r?\n/), common = shared && await fsp.realpath(path.resolve(folder, shared)).catch(() => null);
  return common && branch !== null && (branch || commit) ? { folder: path.normalize(top), gitDir: path.normalize(gitDir), common, branch: branch.trim() || null, commit: commit || null } : null;
}
// Where the repository of a folder begins: the first folder with a `.git`, from that one up, or null. git is then asked
// there once for all the folders below it.
async function repositoryStart(folder) {
  for (let at = folder; ; at = path.dirname(at)) {
    if (await fsp.lstat(path.join(at, '.git')).then(() => true, () => false)) return at;
    if (path.dirname(at) === at) return null;
  }
}

// A version of a file as git tells it: its mode and the id of its content.
const FILE_VERSION = /^\d{6} [0-9a-f]{40,64}$/;
// The id git gives to these bytes as they are, by the kind of ids the repository has.
const blobId = (bytes, { length }) => crypto.createHash(length === 40 ? 'sha1' : 'sha256').update(`blob ${bytes.length}\0`).update(bytes).digest('hex');
// A name as git writes it: on a Mac an accented letter is one character for git, and can be two on the disk.
const gitName = (name) => (process.platform === 'darwin' ? name.normalize('NFC') : name);

// Whose each file of a project is now, the one answer for the page, a write, its Undo and a commit. root: the project's folder, by
// its real path. `files`: [{ real, bytes, w }], with the bytes just read, null for a name that is not there, and Zordon's
// record, null for none. Three versions of the file are compared: the last commit's, the index's and the disk's. `git status`
// would not do: it says nothing of a file marked assume-unchanged or skip-worktree, whatever is in it, nor which version a
// change starts from. Each comes back with `place`, its repository, `commit` and `index`, its version in each (null for
// none, undefined when git does not say), and `state`:
// - free: the three are the same, or none of them has the file and the project's rules do not ignore it;
// - ours: it is as Zordon left it, and the commit and the index still have the version Zordon started from;
// - ignored: it is not in the index, and the project's rules keep it out of git;
// - busy: anything else, which is somebody's work, a file deleted from the disk alone included;
// - null: git does not answer, or the repository is not the project's own nor a worktree of it, as where a folder was replaced by
//   another one: `place` is null too.
// The questions are for all the files of a repository together: git takes longer to start than to answer, and a project just
// added has about ten files, looked at with every page.
async function whoseNow(root, files) {
  const top = files.length && await repositoryStart(root), asked = new Map();
  const placeAt = (start) => asked.get(start) ?? asked.set(start, repositoryOf(start)).get(start);
  const all = await Promise.all(files.map(async (f) => ({ ...f, start: await repositoryStart(path.dirname(f.real)), place: null, state: null })));
  await Promise.all([...Map.groupBy(all.filter((f) => f.start), (f) => f.start)].map(async ([start, its]) => {
    const [place, own] = await Promise.all([start, top].map((at) => at && placeAt(at)));
    if (!place || place.common !== own?.common) return;
    for (const f of its) { f.place = place; f.name = path.relative(place.folder, f.real).split(path.sep).join('/'); }
    const ask = (args, more) => askGit(place.folder, args, more), names = its.map((f) => f.name), known = new Set(names.map(gitName));
    const [tree, index, ignored] = await Promise.all([
      place.commit ? ask(['ls-tree', '-z', place.commit, '--', ...names]) : '',
      ask(['ls-files', '-s', '-z', '--', ...names]),
      // The one command here that does not take names as they are: `./` keeps one that begins with `:` from being a pattern.
      ask(['--no-literal-pathspecs', 'check-ignore', '-z', '--stdin'], { input: [...known].map((name) => `./${name}\0`).join('') }),
    ]);
    if (tree === null || index === null) return;
    // A name that is of none of these files may be one of them, written in a way that is not known here: the silence of git
    // on the others then does not say that it has none.
    const versionsIn = (said, version) => {
      const found = new Map(said.split('\0').filter(Boolean).map((x) => [gitName(x.slice(x.indexOf('\t') + 1)), version(...x.slice(0, x.indexOf('\t')).split(' '))]));
      const none = [...found.keys()].every((name) => known.has(name)) ? null : undefined;
      return (f) => found.get(gitName(f.name)) ?? none;
    };
    const inCommit = versionsIn(tree, (mode, type, id) => `${mode} ${id}`), inIndex = versionsIn(index, (mode, id, stage) => (stage === '0' ? `${mode} ${id}` : 'conflict'));
    for (const f of its) { f.commit = inCommit(f); f.index = inIndex(f); }
    // The disk's version matters only where the other two are one, and are of a file and not of a link. Its bytes as they are
    // come first, and ask nothing of git; where they differ, git says what they would be in a commit, with the project's rules
    // on line endings and filters. Its answer alone would not do: a file committed with Windows line endings is clean for
    // git also where those rules would change them. That its mode alone is another on the disk counts for nothing.
    const idOf = (f) => f.commit.slice(7), still = its.filter((f) => f.bytes && f.commit && f.commit === f.index && f.commit.startsWith('100'));
    for (const f of still) f.disk = blobId(f.bytes, idOf(f));
    const unlike = still.filter((f) => f.disk !== idOf(f)), ids = unlike.length ? (await ask(['hash-object', '--stdin-paths'], { input: unlike.map((f) => JSON.stringify(gitName(f.name)) + '\n').join('') }) ?? '').split('\n') : [];
    for (const [i, f] of unlike.entries()) f.disk = ids[i] || null;
    const keptOut = new Set(ignored?.split('\0'));
    for (const f of its) {
      if (f.commit === undefined || f.index === undefined || f.disk === null || (f.index === null && ignored === null)) continue;
      f.state = f.index === null && keptOut.has(`./${gitName(f.name)}`) ? 'ignored'
        : (f.bytes ? f.disk && f.disk === idOf(f) : f.commit === null && f.index === null) ? 'free'
        : f.bytes && f.w?.hash === hashOf(f.bytes) && f.w.base === f.commit && f.w.base === f.index ? 'ours' : 'busy';
    }
  }));
  return all;
}
// What a write does with a file in that state: ok, busy, or noGit.
const mayWrite = (state) => ({ free: 'ok', ours: 'ok', busy: 'busy' })[state] ?? 'noGit';

// The same for the files Zordon wrote in a project, each [real path, record], read as every other file of it (see stableText):
// a path is remembered, and there can be a link that leads out there now, or a pipe. One somebody has changed, `changed`, has no
// bytes, and nothing is asked of it. One that cannot be read now has neither: that does not say it is another.
async function writtenStates(root, records) {
  const files = await Promise.all(records.map(async ([real, w]) => {
    const got = await stableText(root, real), same = got.state === 'ok' && got.real === real && hashOf(got.bytes) === w.hash;
    return { real, w, bytes: same ? got.bytes : null, changed: got.state === 'ok' && !same, gone: got.state === 'missing', state: null };
  }));
  const { ask = [], rest = [] } = Object.groupBy(files, (f) => (f.bytes || f.gone ? 'ask' : 'rest'));
  return [...await whoseNow(root, ask), ...rest];
}
// Whether what Zordon wrote in a file is no more a thing of its own: somebody has changed it or taken it away, it is in a commit, it is
// kept out of git, or the last commit has another version than the one Zordon started from, as on another branch. Not while git
// does not answer or the file cannot be read, nor for what somebody has put in the index, which they may take out again.
const isSettled = ({ w, bytes, changed, state, commit }) => changed || (state !== null && (!bytes || state === 'free' || state === 'ignored' || commit !== w.base));

// Whether an entry could be written now in a register of a project that has notes to write: ok, busy, or noGit. A register
// that is not there yet is made with its first entry. Null for one that can no longer be read: the page then offers no click
// that Zordon would refuse.
async function writable(project, file) {
  const root = await fsp.realpath(project.path).catch(() => null);
  if (!root) return 'noGit';
  const got = await stableText(root, path.join(root, file)), real = got.real ?? path.join(root, file);
  if (!['ok', 'missing'].includes(got.state)) return null;
  const [{ state }] = await whoseNow(root, [{ real, bytes: got.bytes ?? null, w: writes.files[real] ?? null }]);
  return mayWrite(state);
}

const temporaryIn = (gitDir) => path.join(gitDir, `zordon-write-${crypto.randomBytes(6).toString('hex')}`);
const remember = (real, record) => { if (record) writes.files[real] = record; else delete writes.files[real]; };

// The print of some bytes: how many they are, and their fingerprint.
const printOf = (bytes) => bytes && `${bytes.length}:${hashOf(bytes)}`;
// What has a name now, against a print: `same`, `other`, or null when nothing has it. Only a file as long as the print says is
// opened: a link, a pipe or a folder somebody has put there is other.
function standing(at, print) {
  const st = fs.lstatSync(at, { throwIfNoEntry: false }), { O_RDONLY, O_NOFOLLOW = 0, O_NONBLOCK = 0 } = fs.constants;
  if (!st) return null;
  if (!print || !st.isFile() || st.size !== Number(print.split(':')[0])) return 'other';
  const fd = fs.openSync(at, O_RDONLY | O_NOFOLLOW | O_NONBLOCK);
  try { return printOf(fs.readFileSync(fd)) === print ? 'same' : 'other'; } finally { fs.closeSync(fd); }
}
const isDone = (name, will) => standing(name, will) === (will ? 'same' : null);
const takeAway = (name, to) => { timesTaken++; fs.renameSync(name, to); };
// Gives a file its name back, unless somebody has taken it, and says whether it did. link refuses a name that is taken, where
// rename would put this file over theirs. What is no file, as a link somebody has put there, moves when the name is free.
function giveBack(from, name) {
  if (!fs.lstatSync(from).isFile()) {
    if (fs.lstatSync(name, { throwIfNoEntry: false })) return false;
    fs.renameSync(from, name);
    return true;
  }
  try { fs.linkSync(from, name); } catch (e) { if (e.code === 'EEXIST') return false; throw e; }
  fs.rmSync(from);
  return true;
}

// Puts a new file, `temporary`, in the place of the one that has a name, or takes that one away when there is no new one. A
// rename over it would lose what somebody saves between the last reading and the rename. So:
// 1. the old file is moved `aside`, and from then on nobody can write in it by its name;
// 2. it is read there: with other bytes than those checked, somebody has written in the meantime, and it goes back;
// 3. the new file takes the name with link, which refuses one somebody has taken since.
// Between 1 and 3 the name is nobody's. All of it is done without letting anything else run: a page being built meanwhile, which
// can take seconds, would keep the file away for as long. The first link is asked for before anything moves: a disk that has
// none, as an ExFAT one, refuses it, each system with an error of its own, and the person reads why by the name `file`. Gives
// whether the new file is in place; when it is not, the old one is back (see endSwap).
function swap(name, p, file) {
  const { temporary, aside, was, will } = p, taken = (e) => ['EEXIST', 'ENOENT'].includes(e.code); // somebody has taken the name, or the file away
  const firstLink = (from, to) => { try { fs.linkSync(from, to); } catch (e) { if (taken(e)) throw e; refuse('refusal.noLinks', { file }, 409); } };
  let placed = false;
  try {
    if (was) {
      if (standing(name, was) !== 'same') return false;
      firstLink(name, aside);
      fs.unlinkSync(aside);
      takeAway(name, aside);
      if (standing(aside, was) !== 'same') return false;
    }
    if (will) {
      (was ? fs.linkSync : firstLink)(temporary, name);
      fs.unlinkSync(temporary);
    }
    return placed = true;
  } catch (e) {
    if (!taken(e)) throw e;
    return false;
  } finally { if (!placed) endSwap(name, p, []); }
}
// Ends a swap from what is on the disk, whatever step it was at, and says whether the new version has the name: right after it, or at
// the start after a stop halfway. The old file goes only when the new one has its place. When it was written all the same, by a
// program that had it open already, it goes back, and the new one leaves the name first, with the same care. A version
// whose name somebody has taken since stays where it is, and is added to `kept`, unless the last commit has it (`saved`).
function endSwap(name, { temporary, aside, was, will, saved }, kept) {
  const place = (x) => fs.lstatSync(x, { bigint: true, throwIfNoEntry: false }), gone = (x) => fs.rmSync(x, { force: true });
  const ours = () => isDone(name, will), named = place(name);
  // A second name of the file that has this one, left between two steps.
  for (const x of [temporary, aside]) if (named && place(x)?.ino === named.ino && place(x).dev === named.dev) gone(x);
  const old = standing(aside, was);
  if (old === null || (old === 'same' && ours())) { gone(aside); gone(temporary); return ours(); }
  if (will && ours()) takeAway(name, temporary);
  for (const x of standing(temporary, will) === 'other' ? [temporary, aside] : [aside]) {
    if (giveBack(x, name)) continue;
    if (x === aside && old === 'same' && saved) gone(x); else kept.push(x);
  }
  if (!kept.includes(temporary)) gone(temporary);
  return false;
}

// Replaces a file of a project, or makes it (`before` null), or takes it away (`next` null), and says whether it did: not when
// somebody has written in it, or taken its name, in the meantime. `record`: what is remembered of it then, null for nothing.
// saved: whether the last commit has it as it was. writes.pending keeps, until it has ended, { project, temporary, aside,
// was, will, saved, record }, with the prints of the file before and after.
// All is looked at once more after a moment. A program that had the old file open can write in it a little later than the swap.
// One that had read it before saves its own text over the new one: the change is then in place only if that text has it, as
// when somebody goes on from there.
const LAST_LOOK = 50;
async function replaceFile({ project, root, file, real, gitDir, before, next, mode, record, saved }) {
  const [temporary, aside] = [1, 2].map(() => temporaryIn(gitDir)), known = writes.files[real];
  const p = writes.pending[real] = { project, temporary, aside, was: printOf(before), will: printOf(next), saved, record };
  let built = false, problem = null;
  try {
    await saveWrites();
    if (next) {
      const fh = await fsp.open(temporary, 'wx', mode);
      try { await fh.writeFile(next); if (before) await fh.chmod(mode); await fh.sync(); } finally { await fh.close(); }
    }
    if (insideFolder(root, path.dirname(real), () => swap(path.basename(real), p, file))) {
      remember(real, record);
      await new Promise((then) => setTimeout(then, LAST_LOOK));
      const now = await stableText(root, real);
      built = now.state === 'ok' && !(next && now.bytes.equals(next)) && holds(now.text, before, next);
      p.saved ||= built; // the words of the old file are in theirs, but for those the change took out
    }
  } catch (e) { problem = e; }
  // One that cannot be ended for now, as when the old file cannot be deleted, is all the same in place.
  if (await endWrite(root, real, known) || built || (writes.pending[real] && isDone(real, p.will))) return true;
  if (problem) throw problem;
  return false;
}
// Whether a change is in the text a file has now, when somebody has saved it since: the lines it put in are there, and those it
// took out are not.
function holds(text, before, next) {
  const [now, was, will] = [text, before, next].map((x) => new Set(String(x ?? '').split(/\r?\n/).filter((line) => line.trim())));
  return will.difference(was).isSubsetOf(now) && was.difference(will).isDisjointFrom(now);
}
// Ends the replacement of a file (see endSwap), and says whether the new version has its place. known: the record the file goes
// back to otherwise. One that cannot be ended now stays in writes.pending for the next time, and the log says where the file
// is; so it does of a version that stays aside.
async function endWrite(root, real, known = writes.files[real]) {
  const p = writes.pending[real], kept = [];
  let done = false;
  try {
    try {
      done = insideFolder(root, path.dirname(real), () => endSwap(path.basename(real), p, kept));
      if (done === null) throw new Error(real);
    } catch (e) {
      // Its folder is gone, or leads out of the project now: with no file aside there is nothing to give back.
      if (fs.existsSync(p.aside)) throw e;
      fs.rmSync(p.temporary, { force: true });
      done = false;
    }
    for (const x of kept) console.error(ownLanguage().t('log.versionKept', { file: real, kept: x }));
    delete writes.pending[real];
  } catch { done = false; sayLeft(real); }
  remember(real, done ? p.record : known);
  // The file has changed, so an error here is no reason to say it has not: the next save writes it, or the next start sees it.
  await saveWritesOrSay();
  return done;
}
const saidLeft = new Set();
function sayLeft(real) {
  const { aside } = writes.pending[real];
  if (!saidLeft.has(aside)) console.error(ownLanguage().t('log.writeLeft', { file: real, kept: aside }));
  saidLeft.add(aside);
}
// Ends what a stop, or a disk that refused to go on, left halfway in a project whose folder is there: at the start, with a page
// and before each write. Only where the file is still in the repository whose folder has the one aside: a folder put there since
// is somebody else's.
const leftIn = (id) => Object.keys(writes.pending).filter((real) => writes.pending[real].project === id);
async function endLeft(id, root) {
  for (const real of leftIn(id)) {
    const [{ place }] = await whoseNow(root, [{ real, bytes: null, w: null }]);
    if (place?.gitDir === path.dirname(writes.pending[real].aside)) await endWrite(root, real); else sayLeft(real);
  }
}

// The latest writes that can be taken back, the oldest first, by an id the answer gives: { project, root, file, real, hash, before,
// known, base, head, back }, with the bytes and the record there were (null for none), the version the last commit had, that commit
// (null before the first), and what goes back in the draft. Only in memory: a restart lets them go.
const undos = new Map();
const UNDOS_MAX = 30;

// Writes in `file` of a project, a path from `root`, what `edit(text, real, place)` makes of its text, place being its repository
// (see whoseNow): { text, changes }, with anything else for the answer. made: the text a file that is not there is born with. max: the
// bytes its reader takes, when they are fewer than Zordon reads of any file it writes. back: what an Undo puts back in the draft
// besides the file. Gives what edit gave, and `undo`, the id of the write; none when nothing changed.
async function writeIn({ project, root, file, edit, made = null, max = REGISTER_MAX, back = null }) {
  return inFiles(async () => {
    await endLeft(project, root);
    const target = path.join(root, file), got = await stableText(root, target);
    const born = got.state === 'missing' && made !== null;
    if ((got.state !== 'ok' && !born) || writes.pending[got.real ?? target]) refuse('refusal.fileUnreadable', { file }, 409);
    const folder = path.dirname(target), away = born && !(await isDir(folder)); // its folder, not there yet either
    const real = born ? path.join(away ? folder : await fsp.realpath(folder), path.basename(target)) : got.real, before = born ? null : got.bytes, text = born ? made : got.text;
    const mark = !born && before.length !== Buffer.byteLength(text) ? '\ufeff' : '';
    // Bytes that are not text would come back as others.
    if (!born && !Buffer.from(mark + text).equals(before)) refuse('refusal.fileUnreadable', { file }, 409);
    const [{ w: known, place, state, commit }] = await whoseNow(root, [{ real, bytes: before, w: writes.files[real] ?? null }]), may = mayWrite(state), ours = state === 'ours';
    if (may !== 'ok') refuse(may === 'busy' ? 'refusal.fileBusy' : 'refusal.noGit', { file }, 409);
    const { text: next, changes, ...answer } = await edit(text, real, place);
    if (next === text) return answer;
    const after = Buffer.from(mark + next), hash = hashOf(after);
    if (after.length > max) refuse('refusal.fileFull', { file }, 409);
    if (away) await makeFolders(root, file).catch(() => refuse('refusal.fileUnreadable', { file }, 409));
    // From a file that is free the story begins again: what was changed before is in a commit, or was taken back.
    const record = { project, hash, at: new Date().toISOString(), base: commit, changes: changes.reduce(withChange, ours ? known.changes : []) };
    const written = await replaceFile({ project, root, file, real, gitDir: place.gitDir, before, next: after, mode: born ? 0o666 : got.st.mode & 0o777, record, saved: state === 'free' });
    if (!written) refuse('refusal.fileMoved', { file }, 409);
    const id = crypto.randomBytes(8).toString('hex');
    undos.set(id, { project, root, file, real, hash, before, known: ours ? known : null, base: commit, head: place.commit, back });
    if (undos.size > UNDOS_MAX) undos.delete(undos.keys().next().value);
    return { ...answer, undo: id };
  });
}

// Undo: the file goes back to what it was, as long as nobody has changed it since. That its text is the one the write left is not
// enough to say so: later writes and commits can have brought that text back, and what they did would be lost. So three things more
// must hold. It is the last write still standing on that file: once it is undone, the one before is. The last commit and the index
// still have the version it started from. And no commit since has touched the file, not even one that another commit took back.
// In the line of changes, for what the write changed there.
async function undoWrite(id, draft) {
  const u = undos.get(typeof id === 'string' ? id : '') ?? refuse('refusal.undoGone', {}, 409);
  await inFiles(async () => {
    const gone = () => refuse('refusal.undoLate', { file: u.file }, 409);
    await endLeft(u.project, u.root);
    const got = await stableText(u.root, path.join(u.root, u.file));
    if (got.state !== 'ok' || got.real !== u.real || hashOf(got.bytes) !== u.hash || [...undos.values()].findLast((x) => x.real === u.real) !== u) gone();
    const [{ place, name, commit, index }] = await whoseNow(u.root, [{ real: u.real, bytes: got.bytes, w: null }]);
    if (commit !== u.base || index !== u.base) gone();
    if (place.commit !== u.head && await askGit(place.folder, ['rev-list', '-1', u.head ? `${u.head}..${place.commit}` : place.commit, '--', name]) !== '') gone();
    if (!(await replaceFile({ project: u.project, root: u.root, file: u.file, real: u.real, gitDir: place.gitDir, before: got.bytes, next: u.before, mode: got.st.mode & 0o777, record: u.known, saved: false }))) gone();
    undos.delete(id);
  });
  u.back?.(draft);
}

// What a file's record says was changed, with one more change, each { do, … }: an entry noted and then taken away was
// neither, and of two answers to one question the last counts.
const changeOf = ({ do: what, ref, plan, batch, option }) => [what, ref, plan, batch, option].join('\n');
function withChange(changes, change) {
  if (change.do === 'removed') {
    const left = changes.filter((c) => c.ref !== change.ref);
    return changes.some((c) => c.do === 'noted' && c.ref === change.ref) ? left : [...left, change];
  }
  return [...changes.filter((c) => changeOf(c) !== changeOf(change)), change];
}

// At the start: what a stop halfway left. A file being replaced is as it was, or as it was to be (see endSwap); a commit is
// ended (see endCommit). In a project no longer followed, or whose folder is not there now, all stays for when it is.
async function tidyWrites() {
  try {
    const saved = JSON.parse(fs.readFileSync(WRITES_FILE, 'utf8')), all = (map, fits) => Object.fromEntries(Object.entries(isObject(map) ? map : {}).filter(([at, x]) => isObject(x) && fits(x, at)));
    // A record that does not say which version its file started from, as those of version 1, is not kept: that file counts as
    // somebody's work until it is in a commit.
    const isRecord = (w) => typeof w.hash === 'string' && Array.isArray(w.changes) && (w.base === null || FILE_VERSION.test(w.base)), isOurs = (x) => typeof x === 'string' && path.isAbsolute(x) && WRITE_NAME.test(path.basename(x));
    if (saved.version <= WRITES_VERSION && isObject(saved.files)) {
      writes = { files: all(saved.files, isRecord),
        pending: all(saved.pending, (p) => isOurs(p.temporary) && isOurs(p.aside) && [p.was, p.will].every((x) => x === null || typeof x === 'string') && (p.record === null || (isObject(p.record) && isRecord(p.record)))),
        numbers: isObject(saved.numbers) ? saved.numbers : {},
        commits: all(saved.commits, (c, work) => isOurs(work)),
        reviewers: isObject(saved.reviewers) ? saved.reviewers : {} };
    }
  } catch (e) {
    // Lost, it costs only this: what Zordon wrote and nobody has put in a commit counts as somebody's work until they do, of
    // the numbers of the proposals only those that git tells are known, and the names of the reviewers it replaced are forgotten.
    if (e.code !== 'ENOENT') console.error(ownLanguage().t('log.writesUnread', { file: WRITES_FILE, problem: e.message }));
    return;
  }
  for (const { id, path: folder } of config.projects) {
    const root = leftIn(id).length && await fsp.realpath(folder).catch(() => null);
    if (root) await endLeft(id, root);
  }
  for (const work of Object.keys(writes.commits)) await endCommit(work);
}

// ---------- what Zordon wrote, put in a commit ----------

// The files of a project Zordon wrote that are in no commit yet, in the groups a commit can take: those of one folder, the
// project's or a worktree's, and of one area, as a commit names the areas it touches and never two apps. None when the
// project's folder is not there now, and nothing is read. Each group: { id, root, place, areas, declared,
// files: [{ real, name, file, bytes, base, changes }], message }. areas: the ones the page proposes, one
// alone when it is known: a plan's own, that of a file of bugs or proposals, or for a file of no area the project's only one, or the only one that is no app. With
// more than one the page asks. declared: a file of the group says its area itself. A project without the method has no areas,
// and its message names none.
// The id has two halves: of these files as they are now, with the version each one started from, and of the branch. So the
// person puts in a commit what they have seen, where they have seen it.
async function writtenIn(project, { manifest, real: root }) {
  if (!root) return [];
  const mine = Object.entries(writes.files).filter(([, w]) => w.project === project.id), groups = new Map(), areaAt = new Map(); // areaAt: of its files of bugs and proposals
  for (const x of mine.length && manifest ? Object.values(await registerFilesOf(project)).flat() : []) if (x.area) areaAt.set(await fsp.realpath(path.join(root, x.file)).catch(() => null), x.area);
  let settled = false;
  for (const f of await writtenStates(root, mine)) {
    const { real, w, bytes, place, state } = f;
    if (isSettled(f)) { settled = true; continue; }
    if (state !== 'ours') continue;
    const area = areaAt.get(real) ?? readHeader(bytes.toString('utf8')).header?.fields?.area, all = manifest?.areas ?? [], plain = all.filter((a) => !a.app), declared = all.some((a) => a.id === area);
    const areas = (declared ? [area] : all.length > 1 && plain.length === 1 ? [plain[0].id] : all.map((a) => a.id));
    const key = [place.folder, ...areas].join('\n'), group = groups.get(key) ?? { root, place, areas, declared: false, files: [] };
    groups.set(key, group);
    group.declared ||= declared;
    group.files.push({ real, name: f.name, bytes, hash: w.hash, base: w.base, file: path.relative(root, real).split(path.sep).join('/'), changes: w.changes });
  }
  // Looked at again in the line of the writes, or one just begun would lose its record.
  if (settled || leftIn(project.id).length) inFiles(async () => { await endLeft(project.id, root); await letSettledGo(project.id, root); }).catch(() => {});
  return [...groups.values()].map((g) => ({ ...g, id: [[g.place.folder, ...g.areas, ...g.files.map((f) => f.real + f.hash + f.base).sort()].join('\n'), String(g.place.branch)].map(digestOf).join('-'), message: messageOf(g) }));
}
async function letSettledGo(id, root) {
  for (const f of await writtenStates(root, Object.entries(writes.files).filter(([, w]) => w.project === id))) if (isSettled(f)) delete writes.files[f.real];
  await saveWrites();
}
// The same for the page, which needs neither the paths on this computer nor what git says.
const writtenShown = (groups) => groups.map(({ id, areas, files, message }) => ({ id, areas, message, files: files.map(({ file, changes }) => ({ file, changes })) }));

// The message of a commit, composed in English as the messages of the method are, and shown to the person before. `{area}`
// stands for the area where the page asks which one.
const CHOICE_WORDS = { reviewer: 'who reviews', commits: 'who commits', 'commit-language': 'the language of the commits', comments: 'how the comments are',
  'old-data': 'what the saved data are', scale: 'who the project is for' };
const CHANGE_WORDS = {
  noted: ['note', (c) => c.ref], renamed: ['rename', (c) => c.ref], removed: ['remove', (c) => c.ref],
  answered: ['answer batch', (c) => `${c.plan}/${c.batch}`], done: ['close batch', (c) => `${c.plan}/${c.batch}`], dropped: ['drop batch', (c) => `${c.plan}/${c.batch}`],
  doneWhen: ['say when it is done:', (c) => c.plan], planDone: ['close plan', (c) => c.plan],
  chosen: ['choose', (c) => CHOICE_WORDS[c.option]], prepared: ['add the files of Zordon\'s method', () => ''],
};
const MESSAGE_LINE = 100;
function messageOf({ areas, files }) {
  const said = new Map(); // a verb -> what it is of
  for (const c of files.flatMap((f) => f.changes)) if (Object.hasOwn(CHANGE_WORDS, c.do)) said.set(c.do, [...said.get(c.do) ?? [], CHANGE_WORDS[c.do][1](c)]);
  const words = [...said].map(([what, of]) => [CHANGE_WORDS[what][0], [...new Set(of)].filter(Boolean).join(', ')].filter(Boolean).join(' '));
  const start = areas.length ? `docs(${areas.length === 1 ? areas[0] : '{area}'}): ` : 'docs: ', whole = start + words.join(', ');
  return whole.length <= MESSAGE_LINE ? whole : [`${start}${files.reduce((n, f) => n + f.changes.length, 0)} changes from Zordon's page`, '', ...words.map((x) => `- ${x}`)].join('\n');
}

// Puts one group in a commit, with the message the person has seen and may have changed. A message names the area of the
// group: exactly that one where a file declares it, otherwise any the method accepts, since the page only proposes one.
// Not on a commit that no branch holds, as halfway through a rebase: the next change of branch would lose it.
async function commitWritten(b, lang) {
  const project = projectOf({ config }, b.project), message = readText(b.message, MESSAGE_MAX, 'field.message', true);
  return inFiles(async () => {
    const { manifest, ...standing } = await methodStanding(project), half = (id) => String(id).split('-')[0];
    const group = (await writtenIn(project, { manifest, ...standing })).find((g) => half(g.id) === half(b.group));
    if (group && !group.place.branch) refuse('refusal.noBranch', {}, 409);
    if (group?.id !== b.group) refuse('refusal.writtenChanged', {}, 409);
    const checked = (text) => {
      const { areas, errors: [wrong] } = manifest ? checkCommitMessage(text, manifest) : { errors: text.trim() ? [] : [{ line: null, code: 'commit.empty' }] }, [area] = group.areas;
      if (wrong) refuse('refusal.message', { problem: checkerSays(lang, wrong) });
      if (group.declared && areas.join() !== area) refuse('refusal.message', { problem: lang.t('refusal.messageArea', { area }) });
    };
    checked(message);
    await makeCommit(group, message, checked, lang);
    await letSettledGo(project.id, group.root).catch(() => {});
    return {};
  });
}

// Makes the commit of a group from the bytes the person has confirmed: `git commit` would read the files again, with what
// somebody has saved in them since. It is prepared in a folder of its own, in git's, with an index of its own: the last
// commit, and in it these files. The project's checks run there, as git runs them, and Zordon passes none: what one of them
// says is shown as it is. What they add to the commit nobody has seen, so it is not made. The index everybody shares is taken
// only at the end and for an instant, the way git takes it: a new one, ready beside it, gets the name `index.lock`, which the
// system refuses while another git has it. With that name held the branch moves, if it is still where it was, and the new
// index takes the place of the old one: the same, with these files as they are in the commit, so what others have ready for
// theirs stays ready. Until the branch moves nothing has changed for anybody.
const COMMIT_TIME = 60_000, MESSAGE_MAX = 8192, HOOKS = ['pre-commit', 'prepare-commit-msg', 'commit-msg', 'post-commit'];
async function makeCommit({ root, place: { folder, gitDir, branch, commit }, files }, message, checked, lang) {
  const until = Date.now() + COMMIT_TIME, git = (args, more) => gitIn(folder, args, { timeout: Math.max(1, until - Date.now()), ...more });
  const work = temporaryIn(gitDir), [index, next, said] = ['index', 'next', 'message'].map((name) => path.join(work, name)), shared = path.join(gitDir, 'index'), lock = shared + '.lock';
  const inIt = { env: { GIT_INDEX_FILE: index } }, why = (key, params) => refuse('refusal.commitFailed', { problem: lang.t(key, params) }, 409);
  const sharedNow = () => fsp.readFile(shared).catch((e) => { if (e.code === 'ENOENT') return null; throw e; }); // there is none before the first `git add`
  // The copy keeps the time of the index it comes from, to the second: git reads again the files saved since then, and with a later
  // time it would take for unchanged, from now on, what somebody saved in the very second that index was written.
  const copyShared = async (to) => {
    const written = await fsp.stat(shared).catch(() => null), bytes = written && await sharedNow();
    if (!bytes) return null;
    await fsp.writeFile(to, bytes);
    await fsp.utimes(to, written.atime, Math.floor(written.mtimeMs / 1000));
    return bytes;
  };
  for (const left of Object.keys(writes.commits)) if (path.dirname(left) === gitDir) await endCommit(left);
  // Another git at work, which can be a commit with checks of its own: said now, and not after a minute of these.
  if (await fsp.lstat(lock).then(() => true, () => false)) why('refusal.commitLocked');
  let hooks, problem = null;
  // Names are patterns again for the project's checks, or one that looks for `*.js` would find nothing and let all go by.
  const hook = async (name, args = [], env = inIt.env) => hooks && git(['--no-literal-pathspecs', 'hook', 'run', '--ignore-missing', name, '--', ...args], { env: { GIT_EDITOR: ':', ...env } });
  writes.commits[work] = {};
  try {
    await saveWrites();
    await fsp.mkdir(work);
    await copyShared(index);
    // git is asked whether it would make a commit of single files now: it would not halfway through a merge, and says why. That
    // it finds nothing to put in one (1) does not count: it does not know a new file, nor sees one it was told not to look at.
    await git(['commit', '--dry-run', '--only', '-uno', '--', ...files.map((f) => f.name)], inIt).catch((e) => { if (e.code !== 1) throw e; });
    // Before 2.36 git has no command that runs a check. Without any to run there is nothing to pass over.
    hooks = !!(await askGit(folder, ['--list-cmds=builtins']))?.split('\n').includes('hook');
    if (!hooks) {
      const at = path.resolve(folder, (await git(['rev-parse', '--git-path', 'hooks'])).trim());
      if ((await Promise.all(HOOKS.map((name) => fsp.access(path.join(at, name), fs.constants.X_OK).then(() => true, () => false)))).includes(true)) why('refusal.commitOldGit');
    }
    await git(['read-tree', ...(commit ? ['--reset', commit] : ['--empty'])], inIt);
    const versions = [];
    for (const f of files) versions.push({ name: f.name, version: `${f.base?.slice(0, 6) ?? '100644'} ${await objectOf(git, f)}` });
    await putInIndex(git, index, versions);
    const tree = (await git(['write-tree'], inIt)).trim();
    await fsp.writeFile(said, await git(['stripspace'], { input: message }));
    await hook('pre-commit');
    await hook('prepare-commit-msg', [said, 'message']);
    await hook('commit-msg', [said]);
    const left = (await git(['write-tree'], inIt)).trim();
    if (left !== tree) why('refusal.commitAltered', { files: shorten((await git(['diff-tree', '-r', '-z', '--no-renames', '--name-only', tree, left])).split('\0').filter(Boolean).join(', '), 300) });
    const text = await git(['stripspace'], { input: await fsp.readFile(said) });
    checked(text);
    const signed = (await askGit(folder, ['config', '--type=bool', '--get', 'commit.gpgsign']))?.trim() === 'true'; // commit-tree does not look
    const made = (await git(['commit-tree', tree, ...(commit ? ['-p', commit] : []), ...(signed ? ['-S'] : []), '-F', '-'], { input: text })).trim();
    const before = await copyShared(next);
    await putInIndex(git, next, versions);
    writes.commits[work] = { branch, commit: made };
    await saveWrites();
    await fsp.link(next, lock).catch((e) => (e.code === 'EEXIST' ? why('refusal.commitLocked') : refuse('refusal.noLinks', { file: files[0].file }, 409))); // as in swap
    const now = await whoseNow(root, files.map(({ real, bytes }) => ({ real, bytes, w: writes.files[real] }))), standing = await sharedNow();
    if (now.some(({ state, place }) => state !== 'ours' || place.branch !== branch || place.commit !== commit) || !(before && standing ? standing.equals(before) : before === standing)) refuse('refusal.writtenChanged', {}, 409);
    // The version the branch must still be at: none, before the first commit.
    await gitIn(folder, ['update-ref', '-m', `commit${commit ? '' : ' (initial)'}: ${text.split('\n')[0]}`, branch, made, commit ?? '']);
  } catch (e) { problem = e; }
  if (!(await endCommit(work)) && problem) {
    if (problem instanceof Refusal) throw problem;
    refuse('refusal.commitFailed', { problem: noFinalStop(problem.killed ? lang.t('refusal.commitSlow') : shorten((problem.stderr || problem.stdout || problem.message).trim().replace(/\s*\n\s*/g, ' — '), 600)) }, 409);
  }
  await hook('post-commit', [], {}).catch(() => {}); // the commit is made, whatever this one says
}
// The id of a file's bytes, kept in git by the project's rules on line endings and filters, as `git add` does. One case is told
// apart: a file the last commit has with Windows line endings keeps them, where those rules would change every line of it.
// `git add` sees it in the index, and hash-object does not look there. A filter is never left out.
async function objectOf(git, { name, bytes, base }) {
  const windows = (text) => text.includes('\r\n');
  const asItIs = base && windows(bytes) && windows(await git(['cat-file', 'blob', base.slice(7)])) && /\0(unspecified|unset)\0$/.test(await git(['check-attr', '-z', 'filter', '--', name]));
  return (await git(['hash-object', '-w', '--stdin', asItIs ? '--no-filters' : `--path=${name}`], { input: bytes })).trim();
}
// Puts these versions of files, each { name, version }, in an index that is nobody else's: each under the name git has it by,
// which can be written in another way than on the disk (see gitName), and with the marks it has there, which a new version loses.
async function putInIndex(git, index, versions) {
  const inIt = { env: { GIT_INDEX_FILE: index } }, names = versions.map((f) => f.name), lines = (list) => list.map((x) => x + '\0').join('');
  const there = (await git(['ls-files', '-v', '-z', '--', ...names], inIt)).split('\0').filter(Boolean).map((x) => ({ mark: x[0], name: x.slice(2) }));
  const known = new Map(there.map((x) => [gitName(x.name), x.name]));
  await git(['update-index', '-z', '--index-info'], { ...inIt, input: lines(versions.map(({ name, version }) => `${version}\t${known.get(gitName(name)) ?? gitName(name)}`)) });
  // git then knows which file on the disk is that version, and a program that asks for the differences alone finds none.
  await git(['add', '--refresh', '--', ...names], inIt).catch(() => {});
  for (const [flag, marks] of [['--skip-worktree', 'Ss'], ['--assume-unchanged', 'sh']]) {
    const marked = there.filter((x) => marks.includes(x.mark)).map((x) => x.name);
    if (marked.length) await git(['update-index', flag, '-z', '--stdin'], { ...inIt, input: lines(marked) });
  }
}
// Ends a commit, made or not, also one a stop left halfway: gives back the index everybody shares and takes away the folder
// the commit was prepared in. The index is Zordon's to give back only while `index.lock` is the very file it put there. If the
// branch has the commit, the new index takes its place, or git would show those files as put back to how they were; otherwise
// the name is let go. Where that cannot be told or done, all stays for the next time, and the log says which file it is.
// Gives whether the branch has the commit.
async function endCommit(work) {
  const { branch, commit } = writes.commits[work], gitDir = path.dirname(work), lock = path.join(gitDir, 'index.lock');
  let made = false, file = work;
  try {
    const [ours, held] = await Promise.all([path.join(work, 'next'), lock].map((x) => fsp.lstat(x, { bigint: true }).catch((e) => { if (e.code === 'ENOENT') return null; throw e; })));
    if (commit && ours && held && ours.dev === held.dev && ours.ino === held.ino) {
      file = lock;
      made = (await gitIn(gitDir, ['for-each-ref', `--contains=${commit}`, '--format=%(refname)', branch], { env: { GIT_DIR: gitDir } })).trim() !== '';
      // Windows refuses it for as long as another program is reading the index: git tries again for a moment, and so does this.
      for (let tries = 5; made; tries--) try { await fsp.rename(lock, path.join(gitDir, 'index')); break; } catch (e) { if (!tries) throw e; await new Promise((next) => setTimeout(next, 50)); }
      if (!made) await fsp.unlink(lock);
      file = work;
    }
    await fsp.rm(work, { recursive: true, force: true });
    delete writes.commits[work];
  } catch (e) { console.error(ownLanguage().t('log.commitLeft', { file, problem: e.message.trim() })); }
  await saveWritesOrSay();
  return made;
}

// A sentence of the checker's, which has its own catalogs (see plugin/method/format.mjs).
const CHECKER = Object.fromEntries(Object.keys(LOCALES).map((code) => {
  const of = (language) => JSON.parse(fs.readFileSync(path.join(ROOT, 'plugin', 'method', 'locales', `${language}.json`), 'utf8'));
  return [code, translator(code, of(code), of('en'))];
}));
const checkerSays = (lang, { line, code, params }) => (line ? lang.t('refusal.atLine', { line, problem: CHECKER[lang.code](code, params) }) : CHECKER[lang.code](code, params));

// ---------- the clicks that write ----------

const rootNow = (project) => fsp.realpath(project.path).catch(() => refuse('refusal.noFolder', {}, 409));

// The highest number a proposal of the file ever had in a commit, also under the names the file had before: 0 where no commit has
// the file, and null when git does not tell all of its past (see highestInPast), as when it fails or takes too long.
async function highestInHistory(real, { commit, common }) {
  if (!commit) return 0;
  const { folder, name } = await nearestFolder(real), [said, cut] = await Promise.all([
    gitIn(folder, [...PAST, name], { env: { LC_ALL: 'C' } }).catch(() => null),
    fsp.readFile(path.join(common, 'shallow'), 'utf8').catch((e) => (e.code === 'ENOENT' ? '' : null)),
  ]);
  return said === null || cut === null ? null : highestInPast(said, cut);
}
// The highest number of another file of the kind, `other`, from the folder `root`, for an entry that goes in `file`: the numbers are
// one series for all of them. One that is not there has none, but for those of its past. When it cannot be told, nothing is written.
async function highestIn({ root, file: other }, kind, file) {
  const at = path.join(root, other), got = await stableText(root, at), { folder, name } = await nearestFolder(at), real = got.real ?? path.join(folder, name);
  if (got.state !== 'missing' && (got.state !== 'ok' || (kind === 'bug' ? readBugs : readProposals)(got.text).state !== 'ok')) refuse('refusal.seriesUnread', { file, other }, 409);
  const now = got.state === 'ok' ? highestNumber(got.text, kind) : 0;
  if (kind === 'bug') return now;
  const start = await repositoryStart(path.dirname(real)), place = start && await repositoryOf(start);
  const past = !start ? 0 : place && await highestInHistory(real, place);
  return Math.max(now, writes.numbers[real] || 0, past ?? refuse('refusal.historyUnread', { file: other }, 409));
}
// Writes entries in `file`, one of the project's registers, each { title, date, label }, with the numbers that follow the highest of
// all the files of that kind. The answer has them, `numbers`. Those of
// proposals are remembered as used: one started and built at once leaves the file before any commit has it. They are free again when
// nothing was written after all, or Undo takes them back.
async function addEntries(project, kind, file, entries, lang, back = null) {
  const read = kind === 'bug' ? readBugs : readProposals, root = await rootNow(project);
  if (await placesUnread(project)) refuse('refusal.placesUnread', {}, 409);
  let free = () => {};
  const made = writeIn({ project: project.id, root, file, made: newRegister(lang, kind), back: (draft) => { free(); back?.(draft); }, edit: async (text, real, place) => {
    const before = read(text);
    if (before.state !== 'ok') refuse('refusal.registerUnreadable', { file }, 409);
    const past = kind === 'proposal' ? Math.max(writes.numbers[real] || 0, await highestInHistory(real, place) ?? refuse('refusal.historyUnread', { file }, 409)) : 0;
    // Its files as they are said now, in the line of the writes: the one the person saw can have gone out of them since.
    const { places, others } = await seriesOf(project);
    if (!places[kind].some((x) => x.file === file)) refuse('refusal.registerFileGone', {}, 409);
    let used = Math.max(highestNumber(text, kind), past);
    for (const other of [...places[kind].filter((x) => x.file !== file).map((x) => ({ root, file: x.file })), ...others[kind]]) used = Math.max(used, await highestIn(other, kind, file));
    const first = used + 1;
    const numbers = entries.map((_, i) => first + i), next = withEntries(lang, text, kind, entries.map((e, i) => ({ ...e, number: numbers[i] })));
    // What the page would read then: every entry of before, and each new one with its own number and nothing wrong in it.
    const after = next === null ? null : read(next), clean = new Set(after?.rows?.filter((r) => !r.problem && !r.duplicate).map((r) => r.number));
    if (after?.rows?.length !== before.rows.length + numbers.length || !numbers.every((n) => clean.has(n)) || highestNumber(next, kind) < numbers.at(-1)) {
      refuse('refusal.registerUnreadable', { file }, 409);
    }
    if (kind === 'proposal') { writes.numbers[real] = numbers.at(-1); free = () => { writes.numbers[real] = used; }; }
    return { text: next, changes: numbers.map((n) => ({ do: 'noted', ref: (kind === 'bug' ? 'B' : 'P') + n })), numbers, file };
  } });
  return made.catch((e) => { free(); throw e; });
}

// A bug or a proposal written from the page: a new one, with its title; or a note still to register, by its task's key, or
// all those of its column. A new one that cannot be written now is kept as such a note, and none of the person's words are
// lost: the answer has its key, and the page says why it waits. That is in `why` when the file looks ready for a write all the
// same, and the page would offer one (see writable). In a project with more than one file of the kind, `file` is the one the person
// chose, one of those and never another path: without it a new entry is kept as a note, since only they know which part it is
// about, and the page asks. A note registered here keeps its task, with what the person gave it, tied by its
// label (see NOTE_LABEL); a new entry needs none until it is started.
async function writeEntry(b, draft, lang) {
  const project = projectOf(draft, b.project), kind = readChoice(b.kind, Object.keys(REGISTER_FILES), 'field.kind');
  if (['title', 'key', 'all'].filter((k) => given(b, k)).length !== 1 || (given(b, 'all') && b.all !== true)) refuse('refusal.entryFields');
  const places = (await registerFilesOf(project))[kind], chosen = given(b, 'file') ? places.find((x) => x.file === b.file) : places.length === 1 ? places[0] : null, gone = given(b, 'file') && !chosen;
  if (given(b, 'title')) {
    const title = oneLine(readText(b.title, 200, 'field.title', true)), kept = () => editManualTask({ project: project.id, title, kind }, draft);
    if (gone) return { ...kept(), why: lang.t('refusal.registerFileGone') };
    if (!chosen) return kept();
    try { return await addEntries(project, kind, chosen.file, [{ title, date: localDate(new Date()) }], lang); } catch (e) {
      if (!(e instanceof Refusal)) console.error(ownLanguage().t('log.entryNotWritten', { problem: e.message }));
      const why = e instanceof Refusal && await writable(project, chosen.file) === 'ok' && lang.t(e.key, e.params);
      return { ...kept(), ...(why && { why }) };
    }
  }
  if (!chosen) refuse('refusal.registerFileGone', {}, 409);
  const { registers } = await buildProject(project, goalOverview(), lang);
  await publish({ inChange: true });
  const notes = registers[kind].notes.filter((n) => b.all || n.key === b.key).reverse(); // the oldest first
  if (!notes.length) refuse('refusal.noNote', {}, 404);
  const back = ({ state }) => { for (const { key } of notes) { const id = `${project.id}|${key}`; if (state.tasks[id]) { delete state.tasks[id].entry; dropIfEmpty({ state }, id); } } };
  return addEntries(project, kind, chosen.file, notes.map((n) => ({ title: oneLine(n.title), date: localDate(new Date(isTime(n.created) ? n.created : Date.now())), label: noteLabel(n.key.slice(5)) })), lang, back);
}

// A proposal given another name, or taken away. `print` is the digest of its text as the panel showed it (see entryOf): one
// changed since is not touched, and one the panel showed only the beginning of is not taken away, whoever asks. With it goes
// what was only about it: the note it was registered from, as the page says before, and the task of a start nobody carried out. One
// that holds more than its title stays, and loses only the tie; one with conversations is not touched. Undo puts all of it back.
async function editProposal(b, draft, lang) {
  const project = projectOf(draft, b.project), number = Number.isInteger(b.number) && ENTRY_NUMBER.test(String(b.number)) ? b.number : refuse('refusal.badEntry');
  if (given(b, 'title') === (b.remove === true)) refuse('refusal.entryFields');
  const { file, shared } = await entryPlace(project, 'proposal', number);
  if (shared) refuse('refusal.entryInTwo', { files: shared.join(', ') }, 409);
  if (given(b, 'file') && b.file !== file) refuse('refusal.entryChanged', {}, 409); // moved since the panel showed it there
  const title = b.remove ? null : oneLine(readText(b.title, 200, 'field.title', true)), about = []; // [id, record] of those tasks
  if (b.remove) {
    const { tasks } = await buildProject(project, goalOverview(), lang);
    await publish({ inChange: true });
    for (const t of tasks) {
      const id = `${project.id}|${t.key}`, f = draft.state.tasks[id];
      if (f && t.row && t.entry && entryKey(t.entry) === entryKey({ kind: 'proposal', number })) about.push([id, f]);
    }
  }
  const back = ({ state }) => {
    for (const [id, f] of about) {
      if (isTitleAlone(f)) state.tasks[id] ??= f;
      else if (state.tasks[id] && f.entry) state.tasks[id].entry ??= f.entry;
    }
  };
  const answer = await writeIn({ project: project.id, root: await rootNow(project), file, back, edit: (text, real) => {
    const register = readProposals(text, true), rows = register.state === 'ok' ? register.rows.filter((r) => r.number === number) : refuse('refusal.registerUnreadable', { file }, 409);
    if (!rows.length) refuse('refusal.entryGone', { file }, 404);
    if (rows.length > 1) refuse('refusal.entryTwice', { file }, 409);
    if (digestOf(rows[0].text) !== b.print) refuse('refusal.entryChanged', {}, 409);
    if (b.remove && isCut(rows[0].text)) refuse('refusal.entryCut', {}, 409);
    if (b.remove) writes.numbers[real] = Math.max(writes.numbers[real] || 0, highestNumber(text, 'proposal'));
    return { text: withProposal(text, rows[0].at, title), changes: [{ do: b.remove ? 'removed' : 'renamed', ref: 'P' + number }] };
  } });
  for (const [id, f] of about) {
    const { entry, ...rest } = f;
    if (isTitleAlone(f)) delete draft.state.tasks[id]; else draft.state.tasks[id] = rest;
  }
  return answer;
}

// Writes in the header of a task's plan, in the copy the task is read from (planAt, see buildProject), what `edit(text)` makes
// of it. The page names the copy it showed too, and whoever calls compares the two first, since a plan can have a copy in each
// worktree and which one is read changes with the conversations; the page's is never a path to open. `same(now)` says whether
// what the click changes is still as the page showed it, `now` being that very text read as the task's plan was (see
// analyzePlan): its id must be the task's too. The whole plan is checked as the method checks it: a plan that would not be in
// order is not written, nor one that is not already.
async function writePlan(project, task, lang, same, edit, change) {
  // By the manifest of the copy it writes: a worktree has its own, whose areas can be others.
  const root = await rootNow(project), file = task.planAt, { manifest = null } = await methodOf(path.dirname(path.join(root, file)));
  return writeIn({ project: project.id, root, file, edit: (text) => {
    const now = analyzePlan(text);
    if (now.id !== task.planId || !same(now)) refuse(change.batch ? 'refusal.batchChanged' : 'refusal.planChanged', {}, 409);
    const next = edit(text), [wrong] = checkPlan(next ?? text, manifest).errors;
    if (wrong || next === null) refuse('refusal.planProblem', { file, problem: wrong ? checkerSays(lang, wrong) : '' }, 409);
    return { text: next, changes: [{ ...change, plan: now.id }] };
  } });
}

// The status of a batch chosen in a plan's panel: `answered`, the person has answered what it waited for; `done`; `dropped`,
// with its reason. was: the print of the batch the page showed (see batchPrint), or the plan has moved on since. The batch the
// plan's next step names stays Claude's to close, as it writes the next one with it: the check refuses it (see checkPlan).
async function editBatch(b, draft, lang) {
  const project = projectOf(draft, b.project), key = await readTaskKey(draft, project, b.key), status = readChoice(b.status, ['answered', 'done', 'dropped'], 'field.status');
  if (given(b, 'reason') !== (status === 'dropped')) refuse('refusal.entryFields');
  const reason = status === 'dropped' ? oneLine(readText(b.reason, 200, 'field.reason', true)) : undefined;
  const { task } = await keyNow(draft, project, key);
  if (!task?.planAt || b.planAt !== task.planAt) refuse('refusal.batchChanged', {}, 409);
  const same = ({ plan }) => {
    const batch = plan.batches?.find((x) => x.code !== null && x.code === b.code);
    return Boolean(batch) && batchPrint(batch) === b.was && (status !== 'answered' || batch.waitingFor !== null);
  };
  return writePlan(project, task, lang, same, (text) => withBatch(text, b.code, { status, date: localDate(new Date()), reason }), { do: status, batch: b.code });
}

// How Claude works in a project, chosen in the settings: the level of one option (see workShown), in the project's own
// manifest. Never in one of a folder above, which holds for other projects too, nor in one that cannot be read; and who
// reviews only where the manifest already says where the reviews are.
const REVIEWERS = { agent: 'claude', nobody: 'nobody' };
async function editWork(b, lang) {
  const project = projectOf({ config }, b.project), option = WORK.find((o) => o.id === b.option) ?? refuse('refusal.notOneOf', { field: { code: 'field.option' }, values: WORK.map((o) => o.id).join(', ') });
  const level = readChoice(b.level, Object.keys(option.levels), 'field.level'), standing = await methodStanding(project), file = METHOD_FILE;
  if (standing.situation !== 'method' || standing.root !== standing.real) refuse('refusal.workNotHere', {}, 409);
  if (option.id === 'reviewer' && !standing.manifest.reviews) refuse('refusal.workNotHere', {}, 409);
  let over = null; // the reviewer of one's own this click writes another over
  const done = await writeIn({ project: project.id, root: standing.real, file, max: READ_LIMIT, edit: (text, real) => {
    // The name comes from the very text that is written, and can have changed since the project was looked at.
    const before = readManifest(text).manifest, value = level === 'named' ? reviewerName(before, real) : null;
    const place = option.id === 'reviewer' ? ['reviews', 'reviewer', REVIEWERS[level] ?? value] : ['options', option.id, level];
    const replaced = option.id === 'reviewer' && level !== 'named' && namedReviewer(before?.reviews?.reviewer);
    over = replaced ? { real, name: replaced } : null;
    const next = withChoice(text, ...place), { manifest, errors } = next === null ? {} : readManifest(next), now = manifest && projectChoices(manifest)[option.id];
    if (now?.level !== level) refuse('refusal.planProblem', { file, problem: errors?.length ? checkerSays(lang, errors[0]) : '' }, 409);
    return { text: next, changes: [{ do: 'chosen', option: option.id, level, ...(level === 'named' && { value }) }] };
  } });
  // Only now that the manifest is written: a write refused replaces no name.
  if (over) { writes.reviewers[over.real] = over.name; await saveWritesOrSay(); }
  return done;
}

function readKeywords(v) {
  if (!Array.isArray(v) || v.length > 30) refuse('refusal.tooManyKeywords');
  return [...new Set(v.map((p) => readText(p, 60, 'field.keyword').toLowerCase()).filter(Boolean))];
}

function editArea(b, draft) {
  const { state } = draft;
  const project = projectOf(draft, b.project);
  const areas = (project.areas ||= []);
  // The words of an area the manifest declares are the person's, and its name is the manifest's: an entry with its id keeps them.
  const declared = given(b, 'id') && areasOf(project).find((x) => x.declared && x.id === b.id);
  if (declared && (given(b, 'name') || b.delete === true)) refuse('refusal.areaDeclared', { area: declared.name });
  if (declared && !areas.some((x) => x.id === b.id)) areas.push({ id: declared.id, name: declared.name, keywords: [] });
  const a = given(b, 'id') || b.delete === true ? areas.find((x) => x.id === b.id) || refuse('refusal.noArea', {}, 404) : null;
  if (b.delete === true) {
    // Both files are written: save says in which order, and what happens if the second fails.
    project.areas = areas.filter((x) => x !== a);
    // Tasks that had chosen it go back to the automatic choice.
    for (const [k, f] of Object.entries(state.tasks)) {
      if (k.startsWith(project.id + '|') && unlink(f, 'area', (v) => v === a.id)) dropIfEmpty(draft, k);
    }
    return {};
  }
  const fields = {};
  if (!a || given(b, 'name')) fields.name = readText(b.name, 60, 'field.areaName', true);
  if (given(b, 'keywords')) fields.keywords = readKeywords(b.keywords);
  if (a) {
    Object.assign(a, fields);
    return {};
  }
  const id = uniqueId(slug(fields.name) || 'area', new Set(areasOf(project).map((x) => x.id)));
  areas.push({ id, name: fields.name, keywords: fields.keywords || [] });
  return { id };
}

// Moves the choices saved under former keys of tasks to the key of the task they belong to now, as buildProject reads
// them: moves, one per task, each with its former keys in their order. A key already moved has nothing left to move.
// The build chose each task before the move reached the line of changes: if the project's settings changed meanwhile,
// or a manual task was deleted, its conversations may be in other tasks now, and the choices stay where they are, still
// read, for the next build to choose again. Moved, they would land in a task that no longer has those conversations.
// Before the moves of its project come the ties to let go of, { untie, entry }: the record under that key loses the
// entry, if it still names that one, and is moved without it (see savedUnder in buildProject). After them, where the
// build saw its plans, { places } (see placeIds), in the same write: added to what is there, so that of two builds at
// once neither forgets an id the other saw.
function moveFormerKeys(moves, { config, state }) {
  for (const { project, grouping, to, from, untie, entry, places } of moves) {
    if (places) {
      const kept = [...placesIn(state, project)].filter(([id]) => !Object.hasOwn(places, id));
      state.planPlaces = { ...(isObject(state.planPlaces) && state.planPlaces), [project]: { ...Object.fromEntries(kept), ...places } };
      continue;
    }
    const p = config.projects.find((x) => x.id === project);
    if (untie) {
      const id = `${project}|${untie}`, saved = taskEntry(state.tasks[id]);
      if (!p || groupingOf(p) !== grouping || !saved || entryKey(saved) !== entryKey(entry)) continue;
      state.tasks[id] = { ...state.tasks[id] };
      delete state.tasks[id].entry;
      dropIfEmpty({ state }, id);
      continue;
    }
    const target = state.tasks[`${project}|${to}`];
    if (!p || groupingOf(p) !== grouping || (to.startsWith('task:') && !target?.manual)) continue;
    const sources = from.filter((k) => state.tasks[`${project}|${k}`]);
    if (!sources.length) continue;
    state.tasks[`${project}|${to}`] = absorb(to, target, sources.map((k) => [k, state.tasks[`${project}|${k}`]]));
    for (const k of sources) delete state.tasks[`${project}|${k}`];
  }
}

// The id of an offer as the page sends it: <conversation>:<answer's uuid, or h and 16 hexadecimal digits>:<block>, or
// <conversation>:legacy for a prompt only the summary keeps (see offerIdOf and fromSummary). Nothing else, and never long.
const OFFER_ID = new RegExp(`^${UUID.source.slice(1, -1)}:(?:(?:${UUID.source.slice(1, -1)}|h[0-9a-f]{16}):\\d{1,6}|legacy)$`, 'i');
const readOfferId = (v) => (typeof v === 'string' && v.length <= 100 && OFFER_ID.test(v) ? v : refuse('refusal.badOffer'));

// The digest of the words of a prompt as the page sends it back (see wordsOf): 32 hexadecimal digits, nothing else.
const readDigest = (v) => (typeof v === 'string' && /^[0-9a-f]{32}$/.test(v) ? v : refuse('refusal.badOffer'));

// A restart prompt is discarded by the offer the page shows, with the conversation it shows it in, its project and the
// digest of the words it shows, saved as the variant of that project and those words beside the others (see
// discardedOffer); taking it back (discarded: false) removes that variant only. A review, by its conversation, as before.
// Fields of the other kind are refused: a page left open from an older version sends a restart prompt's conversation
// alone, which would hide every prompt of it (see discardedOffer), or no digest. While this run cannot save the register
// (one from a newer Zordon, one that cannot be set aside), the offer cannot be told for sure: the choice waits, and the
// prompt stays shown. A Discard is saved only on the words that conversation offers now (see wordsIn), the ones it is
// saved with: a page drawn before they changed under the same id hides nothing. Taking it back needs no such check, but
// removes only a choice made on those words.
function discard(b, draft) {
  const { state } = draft;
  if (given(b, 'kind')) readChoice(b.kind, ['restart', 'review'], 'field.kind');
  if (given(b, 'discarded')) readBoolean(b.discarded, 'field.discarded');
  if (b.kind === 'review' ? ['project', 'offerId', 'digest'].some((k) => given(b, k))
    : !['project', 'offerId', 'digest'].every((k) => given(b, k))) refuse('refusal.offerFields');
  if (!isUuid(b.sessionId)) refuse('refusal.badConversation');
  if (b.kind === 'review') {
    const key = b.sessionId + ':review';
    if (b.discarded === false) delete state.discarded[key]; else state.discarded[key] = true;
    return;
  }
  const project = projectOf(draft, b.project);
  const id = readOfferId(b.offerId), digest = readDigest(b.digest);
  if (!choicesReadable(state)) refuse('refusal.choicesUnreadable');
  if (!offers.writable) refuse('refusal.choiceNotSaved', {}, 503);
  const recordId = shownRecord(project, b.sessionId, id, digest) ?? refuse('refusal.noOffer', {}, 404);
  // The choices in this version's shape, imports included, written with this one (see choicesIn).
  const { offers: choices, legacyDiscards } = choicesIn(state);
  const variants = Array.isArray(choices[recordId]) ? choices[recordId] : [];
  const exact = (v) => isObject(v) && v.project === project.id && v.digest === digest;
  if (b.discarded === false) {
    // The variant of this project and these words; without one, the variant migrated from 0.14.34 that hid the prompt,
    // which knows no project, and on these words or on any (see choicesIn).
    const migrated = (v) => isObject(v) && v.project === null && (v.digest === digest || v.digest === null);
    const taken = variants.some(exact) ? exact : migrated, left = variants.filter((v) => !taken(v));
    if (left.length) choices[recordId] = left; else if (Array.isArray(choices[recordId])) delete choices[recordId];
  } else {
    const record = offers.records[recordId];
    if (!usableRecord(record)) refuse('refusal.noOffer', {}, 404);
    if (wordsIn(record, b.sessionId) !== digest) refuse('refusal.noRestart', {}, 404);
    choices[recordId] = [...variants.filter((v) => !exact(v)), { project: project.id, digest, discarded: new Date().toISOString() }];
  }
  state.offers = choices;
  if (state.legacyDiscards !== undefined) state.legacyDiscards = legacyDiscards;
}

// A restart prompt Zordon settled by itself is put back in wait by the offer the page shows in the group of the prompts
// Zordon closed, with the conversation it shows it in, its project, the digest of its words and `check`, the fingerprint
// of the reasons it shows (see buildProject): the project is read again from the conversations on disk, as for Resume,
// and the prompt must still be there, settled by the same reasons, with words Zordon can give back; else the page was
// drawn before something changed, and the person is asked to reload. Those reasons are taken back, with every card and
// start of its batch known now from the one that settles it on (see settleOffers), on those words, saved in state.json
// under `putBack` (see
// rejectedOf), in that project only. The answer gives the Put Back's time, by which Undo (putBack: false, at) removes it,
// and it alone. As for Discard, not while this run cannot save the register, nor with `putBack`, or that offer's list in
// it, of another shape.
async function putBack(b, draft) {
  const { state: st } = draft;
  if (given(b, 'putBack')) readBoolean(b.putBack, 'field.putBack');
  const undo = b.putBack === false;
  if (!['project', 'sessionId', 'offerId', 'digest'].every((k) => given(b, k)) || (undo ? !given(b, 'at') || given(b, 'check')
    : !given(b, 'check') || given(b, 'at'))) refuse('refusal.offerFields');
  const project = projectOf(draft, b.project);
  if (!isUuid(b.sessionId)) refuse('refusal.badConversation');
  const id = readOfferId(b.offerId), digest = readDigest(b.digest);
  if (!putBackReadable(st)) refuse('refusal.putBackUnreadable');
  if (!offers.writable) refuse('refusal.putBackNotSaved', {}, 503);
  const kept = isObject(st.putBack) ? st.putBack : {};
  // The Put Backs of one offer kept in another shape stay as they are: neither added to nor undone (R-51 F1).
  const readableFor = (rid) => (!Object.hasOwn(kept, rid) || Array.isArray(kept[rid]) ? rid : refuse('refusal.putBackUnreadable'));
  if (undo) {
    if (!isTime(b.at)) refuse('refusal.offerFields');
    const rid = readableFor(shownRecord(project, b.sessionId, id, digest) ?? refuse('refusal.noOffer', {}, 404));
    const list = kept[rid] || [];
    const left = list.filter((x) => !(isObject(x) && x.digest === digest && x.at === b.at && putBackIn(x, project.id)));
    if (left.length) kept[rid] = left; else if (Object.hasOwn(kept, rid)) delete kept[rid];
    if (st.putBack !== undefined || hasKey(kept)) st.putBack = kept;
    return {};
  }
  if (typeof b.check !== 'string' || !/^[0-9a-f]{16}$/.test(b.check)) refuse('refusal.offerFields');
  const found = { imports: [], closed: new Map() };
  await buildProject(project, goalOverview(), ownLanguage(), null, null, null, found);
  await publish({ inChange: true });
  const shown = found.closed.get(`${b.sessionId}\n${id}\n${digest}`) ?? refuse('refusal.notClosed', {}, 404);
  if (shown.check !== b.check) refuse('refusal.closedChanged', {}, 409);
  readableFor(shown.rid);
  // Its words, which the build gave from its file or the register, are saved with its record, or with the copy that has
  // them as its own, before the choice: put back, it waits, and a waiting prompt never loses its words. A next build
  // would take them back from its file, but Claude Code can delete it first (R-51 A1). If they cannot be saved, the
  // choice is not made either.
  const record = usableRecord(offers.records[shown.rid]) ? offers.records[shown.rid] : refuse('refusal.notClosed', {}, 404);
  const holder = wordsIn(record, b.sessionId) === record.digest ? record : record.old[b.sessionId];
  if (holder.text === undefined && !holder.tooLong) {
    if (Buffer.byteLength(shown.text, 'utf8') > RESTART_MAX) holder.tooLong = true; else holder.text = shown.text;
    delete holder.textGone;
    delete holder.textGoneBy;
    offers.changes++;
  }
  // Also when an earlier Put Back restored them and its save failed: they are in memory only.
  if (offers.saved < offers.changes) {
    const mine = offers.changes;
    await saveOffers();
    if (offers.saved < mine) refuse('refusal.putBackNotSaved', {}, 503);
  }
  const at = new Date().toISOString();
  kept[shown.rid] = [...(kept[shown.rid] || []), { project: project.id, digest, at, keys: shown.keys() }];
  st.putBack = kept;
  return { at };
}

// ---------- VS Code on Windows and Linux ----------

// There VS Code is started with its own program, first with the project's folder and then with the link, as VS Code itself
// registers it for its links: a link that names a folder would have VS Code ask the person each time. Its own program, not
// the `code` of the PATH: on Windows that one starts only through a shell, and on Linux it ends before VS Code has the
// folder, so that the link could get there first and start the conversation in the window of another project.

const isProgram = async (file) => {
  try {
    await fsp.access(file, fs.constants.X_OK);
    return (await fsp.stat(file)).isFile(); // a folder passes the first line
  } catch { return false; }
};

// Where VS Code is, { program, script }, or null: beside the `bin` folder where the `code` of the PATH is, links followed,
// and on Windows also in the two folders its installer uses. With no program there, as in a snap or in WSL, Linux has that
// `code` alone (script), by the name it has in the PATH, which tells a snap what to start. The `code` of a remote-cli folder
// belongs to a VS Code connected from another computer, and opens nothing from here.
async function findVSCode() {
  const onWindows = process.platform === 'win32', { PATH = '', LOCALAPPDATA, ProgramFiles } = process.env;
  if (!onWindows && !hasScreen()) return null;
  for (const folder of PATH.split(path.delimiter).filter((x) => path.isAbsolute(x))) {
    const code = path.join(folder, onWindows ? 'code.cmd' : 'code');
    const real = await isProgram(code) && await fsp.realpath(code).catch(() => null);
    if (!real || [code, real].some((x) => path.basename(path.dirname(x)) === 'remote-cli')) continue;
    const program = path.join(path.dirname(real), '..', onWindows ? 'Code.exe' : 'code');
    if (await isProgram(program)) return { program, script: false };
    if (!onWindows) return { program: code, script: true };
  }
  if (!onWindows) return null;
  for (const folder of [LOCALAPPDATA && path.join(LOCALAPPDATA, 'Programs'), ProgramFiles].filter(Boolean)) {
    const program = path.join(folder, 'Microsoft VS Code', 'Code.exe');
    if (await isProgram(program)) return { program, script: false };
  }
  return null;
}
// The one found last. The page asks at each reading, so while it is still there nothing else is looked for; once it is
// gone, or as long as there is none, it is looked for again: one installed while Zordon is on is found.
let vscode = null;
async function vscodeHere() {
  if (!vscode || !await isProgram(vscode.program)) vscode = await findVSCode();
  return vscode;
}
const opensVSCode = async () => process.platform === 'darwin' || Boolean(await vscodeHere());

// The variables VS Code gets, on every system. Zordon has those of the conversation, and of the VS Code, that turned it on,
// with what Claude Code and that project put there, and with ELECTRON_RUN_AS_NODE among them VS Code would not open as
// itself: so they are chosen by name. EVERY_PROGRAM are those of any program on macOS and Linux, where VS Code reads the
// rest from the person's shell by itself. The shell gives back only what its own files set, so on Linux it also gets what
// the desktop sets when the person signs in: the screen, the VS Code already open (XDG_RUNTIME_DIR), the ssh keys, which
// desktop it is, the way to type, language and formats (every LC_ name too); and, in WSL, the way to the programs of Windows.
const EVERY_PROGRAM = ['HOME', 'USER', 'LOGNAME', 'SHELL', 'PATH', 'TMPDIR', 'LANG'];
const ON_LINUX = [...EVERY_PROGRAM, 'DISPLAY', 'WAYLAND_DISPLAY', 'XAUTHORITY', 'DBUS_SESSION_BUS_ADDRESS', 'WSL_DISTRO_NAME', 'WSL_INTEROP',
  'SSH_AUTH_SOCK', 'KDE_SESSION_VERSION', 'KDE_FULL_SESSION', 'DESKTOP_SESSION', 'GTK_IM_MODULE', 'QT_IM_MODULE', 'XMODIFIERS', 'LANGUAGE'];
const ON_WINDOWS = ['ALLUSERSPROFILE', 'APPDATA', 'CommonProgramFiles', 'CommonProgramFiles(x86)', 'CommonProgramW6432', 'COMPUTERNAME', 'ComSpec', 'DriverData',
  'HOMEDRIVE', 'HOMEPATH', 'LOCALAPPDATA', 'LOGONSERVER', 'NUMBER_OF_PROCESSORS', 'OS', 'Path', 'PATHEXT', 'PROCESSOR_ARCHITECTURE', 'PROCESSOR_IDENTIFIER',
  'PROCESSOR_LEVEL', 'PROCESSOR_REVISION', 'ProgramData', 'ProgramFiles', 'ProgramFiles(x86)', 'ProgramW6432', 'PUBLIC', 'SESSIONNAME', 'SystemDrive', 'SystemRoot',
  'TEMP', 'TMP', 'USERDOMAIN', 'USERDOMAIN_ROAMINGPROFILE', 'USERNAME', 'USERPROFILE', 'windir'];
const variablesOf = (wanted) => Object.fromEntries(Object.entries(process.env).filter(([name]) => wanted(name)));

// On Windows VS Code does not read the person's own variables again, so their names are read from the two keys where Windows
// keeps them; the values are the ones Zordon has. A key that cannot be read adds none.
const VARIABLE_KEYS = ['HKCU\\Environment', 'HKLM\\SYSTEM\\CurrentControlSet\\Control\\Session Manager\\Environment'];
async function namesIn(key) {
  const program = path.join(process.env.SystemRoot, 'System32', 'reg.exe');
  const { stdout } = await run(program, ['query', key], { encoding: 'latin1', timeout: 5000, windowsHide: true });
  return [...stdout.matchAll(/^ {4}(.+?) {4}REG_(?:EXPAND_)?SZ(?: |\r?$)/gm)].map((m) => m[1]);
}
// Windows does not tell capital letters apart in a name, and reg.exe writes in the code page of its console, which nothing
// here says: a letter outside ASCII is any such letter.
const sameName = (name) => name.replace(/[^\x20-\x7e]+/g, '?').toUpperCase();
async function variablesForVSCode() {
  if (process.platform !== 'win32') return variablesOf((name) => ON_LINUX.includes(name) || name.startsWith('XDG_') || name.startsWith('LC_'));
  const own = await Promise.all(VARIABLE_KEYS.map((key) => namesIn(key).catch(() => [])));
  const wanted = new Set([...ON_WINDOWS, ...own.flat()].map(sameName));
  wanted.delete('ELECTRON_RUN_AS_NODE');
  return variablesOf((name) => wanted.has(sameName(name)));
}

// Starts a program on its own; it throws when it did not start. It did when it ended well, or is still going after
// VSCODE_WAIT. What is started can be VS Code itself, on until the person closes it: `detached`, or on Windows turning Zordon
// off would close it too, with nothing read of what it writes, and not waited for past that time.
const VSCODE_WAIT = 5000;
const startApart = (program, args, env) => new Promise((resolve, reject) => {
  const child = spawn(program, args, { env, detached: true, stdio: 'ignore' });
  const wait = setTimeout(resolve, VSCODE_WAIT);
  const over = (problem) => { clearTimeout(wait); if (problem) reject(problem); else resolve(); };
  child.on('error', over).on('exit', (code, signal) => over(code !== 0 && new Error(`${program}: ${signal ?? `exit code ${code}`}`))).unref();
});

// The longest command of Windows, in characters, with the two quotes each part can take and the space, or the end, after it.
const WINDOWS_COMMAND_MAX = 32767;
const fits = (command) => process.platform !== 'win32' || command.reduce((sum, part) => sum + part.length + 3, 0) <= WINDOWS_COMMAND_MAX;

// Opens the folder in VS Code, then the link, once VS Code has the folder: whether both started, and when not, the log says
// why. A link too long for Windows is not tried, nor is the folder opened for it; nor is a folder that is gone, for which VS Code
// would open an empty window. The `code` alone ends before VS Code has the folder: the link then waits as
// on macOS. And VS Code started by it does not read the person's shell again, unless told to.
async function startInVSCode(folder, linkOf) {
  const { program, script } = await vscodeHere() ?? {};
  if (!program) return false;
  try {
    const more = script ? ['--force-user-env'] : [], toLink = [...more, '--open-url', '--', linkOf()]; // half an emoji fits in no link
    if (!fits([program, ...toLink])) throw new Error('the prompt is too long for a command of Windows');
    if (!await isDir(folder)) throw new Error(`no folder ${folder}`);
    const env = await variablesForVSCode();
    await startApart(program, [...more, folder], env);
    if (script) await new Promise((r) => setTimeout(r, 1500));
    await startApart(program, toLink, env);
    return true;
  } catch (e) {
    console.error(ownLanguage().t('log.vscodeNotStarted', { problem: e.message }));
    return false;
  }
}

// ---------- resuming in VS Code ----------

// It opens VS Code. On macOS it gives nothing back. Elsewhere it gives { prompt, started }: whether VS Code was started, and
// the prompt, for the person to copy and paste when it was not, or when the conversation does not appear. A conversation
// already there has no prompt: when VS Code did not start, it is refused.
// It reads the confirmed data and stays out of the line of changes (it waits for VS Code), but for the start of an entry,
// which can make its task there first (see startEntry).
// lang: the language of the request, which a manual task's starting prompt is written in, as the page shows it.
async function resume(b, lang) {
  const data = { config, state };
  const project = projectOf(data, b.project);
  const mode = b.mode ?? 'new';
  readChoice(mode, ['new', 'open', 'start', 'step', 'entry', 'register', 'bring', 'complete'], 'field.mode');
  // The kind and the number of an entry go only with mode entry, the kind alone with mode register (Register all), and
  // neither takes a conversation, an offer nor a task; register takes no digest either. Modes bring and complete take the project alone.
  const registering = mode === 'entry' || mode === 'register', alone = mode === 'bring' || mode === 'complete';
  if (registering !== given(b, 'kind') || (mode === 'entry') !== given(b, 'number')
    || ((registering || alone) && ['sessionId', 'offerId', 'key'].some((k) => given(b, k))) || ((mode === 'register' || alone) && given(b, 'digest'))) {
    refuse('refusal.offerFields');
  }
  let prompt; // none with mode open
  if (mode === 'bring') {
    prompt = bringPrompt(lang, await registerFilesOf(project), (await methodOf(project.path)).situation !== 'none');
  } else if (mode === 'complete') {
    prompt = completePrompt(lang, await methodStanding(project));
    if (!prompt) refuse('refusal.completeDone', {}, 409); // completed since the page was drawn
  } else if (mode === 'register') {
    // The notes of a column that Register all takes now, read again with the register, never sent by the browser: only
    // where the register reads, since the labels its conversation writes could not be read otherwise (see tieEntries).
    const kind = readChoice(b.kind, Object.keys(REGISTER_FILES), 'field.kind');
    const register = (await buildProject(project, goalOverview(), lang)).registers[kind];
    await publish();
    if (register.state !== 'ok') refuse('refusal.noRegister', { file: register.file }, 409);
    if (register.files) refuse('refusal.registerFileGone', {}, 409); // each note has a file to choose
    if (!register.notes.length) refuse('refusal.noNotes', {}, 409);
    prompt = registerAllPrompt(lang, kind, register.notes, register.file).prompt;
  } else if (mode === 'entry') {
    // A task made or reused for it starts with the prompt composed with the same reading of the register (see startEntry).
    prompt = (await edit((request, draft) => startEntry(request, draft, lang))(b)).prompt;
  } else if (mode === 'step') {
    // The next step of the task's plan, read again from its file, never from the browser, and only the words the page
    // showed: not once they changed, or a conversation started with them (see nextStep in buildProject).
    if (['sessionId', 'offerId'].some((k) => given(b, k))) refuse('refusal.offerFields');
    const key = await readTaskKey(data, project, b.key), digest = readDigest(b.digest);
    const { tasks } = await buildProject(project, goalOverview(), lang);
    await publish();
    const step = tasks.find((t) => t.key === key)?.nextStep;
    if (step?.digest !== digest) refuse('refusal.stepChanged', {}, 409);
    prompt = step.prompt;
  } else if (mode === 'start') {
    if (given(b, 'offerId') || given(b, 'digest')) refuse('refusal.offerFields');
    // A manual task starts with the prompt composed here, never one sent by the browser: the one the page shows, from
    // the task as it is now, read again from the conversations on disk as for the date of a wait (see checkWait).
    manualTaskOf(data, project, b.key);
    const { tasks, registers, tied } = await buildProject(project, goalOverview(), lang);
    await publish();
    const task = tasks.find((t) => t.key === b.key);
    if (!task?.startPrompt) refuse('refusal.noTask', {}, 404); // deleted while it was read
    // A note no entry is tied to yet, its tag or not, is registered first (see startPrompt): only where the register
    // reads, as for Register all.
    if (task.kind && !tied.has(task.key) && registers[task.kind].state !== 'ok') refuse('refusal.noRegister', { file: registers[task.kind].file }, 409);
    prompt = task.startPrompt;
  } else {
    // Mode new opens a restart prompt, by its offer, the conversation the page shows it in and the digest of the words it
    // shows; mode open, a conversation.
    if (mode === 'new' ? !['sessionId', 'offerId', 'digest'].every((k) => given(b, k)) : given(b, 'offerId') || given(b, 'digest')) {
      refuse('refusal.offerFields');
    }
    if (typeof b.sessionId !== 'string' || !UUID.test(b.sessionId)) refuse('refusal.badConversation');
    if (mode === 'open') {
      const files = await sessionFiles(project);
      // A listing that failed concludes nothing: the conversation may well be there, so it is not said deleted (B65).
      if (files.unconfirmed) refuse('refusal.conversationsUnreadable', {}, 503);
      const onDisk = files.some((f) => path.basename(f, '.jsonl') === b.sessionId);
      // Only a conversation still on disk opens: of one Claude Code has deleted, the summary or the register is all that
      // is left, and says it was this project's. Asked after the listing, as a build may have placed it meanwhile.
      if (!onDisk) {
        refuse(placeOfConversation(b.sessionId) === project.id ? 'refusal.conversationGone' : 'refusal.noConversation', {}, 404);
      }
    } else {
      // The prompt is the one the page shows, by its offer, if the tasks still offer it, read again from the
      // conversations on disk, and from the summary once a file is gone; never from the browser. A page drawn earlier
      // still shows a prompt that has stopped waiting since, pasted into another conversation, discarded in another tab
      // or gone past by its own conversation: the tasks no longer offer it (see buildProject), so Resume refuses it, as a
      // page drawn now would not show it. Nor does it open other words than the page shows, as a copy edited in place
      // under the same id, nor the newer prompt its conversation offers in its place, whose words the person has not
      // seen: of that one it says so, when the register tells that it came after the page's.
      const id = readOfferId(b.offerId), digest = readDigest(b.digest);
      const { tasks } = await buildProject(project, goalOverview(), lang);
      await publish();
      // The same offer can be shown by another id since the page was drawn: by its legacy id once Claude Code deleted its
      // conversation, and by its own once the file is back (see recordIdOf). Only the register tells, so while this run
      // cannot use it the page's id has to be the one shown now.
      const shownThere = tasks.flatMap((t) => t.restarts).filter((r) => r.sessionId === b.sessionId);
      const meant = offers.writable ? shownRecord(project, b.sessionId, id, digest) : null;
      const recordOfShown = (r) => recordIdOf(project, r.sessionId, r.offerId);
      prompt = shownThere.find((r) => r.digest === digest
        && (r.offerId === id || (meant !== null && recordOfShown(r) === meant)))?.prompt;
      if (!prompt) {
        // Newer: another record, offered after the page's as the times the register keeps of the two tell, its own or
        // its bounds (see offeredWhen).
        const record = (rid) => (usableRecord(offers.records[rid]) ? offers.records[rid] : {});
        const latestOf = record(meant).at ?? record(meant).before;
        const replaced = meant !== null && isTime(latestOf) && shownThere.some((r) => {
          const other = recordOfShown(r), earliest = record(other).at ?? record(other).after;
          return other !== meant && isTime(earliest) && Date.parse(latestOf) < Date.parse(earliest);
        });
        refuse(...(replaced ? ['refusal.restartReplaced', {}, 409] : ['refusal.noRestart', {}, 404]));
      }
    }
  }
  const link = () => 'vscode://anthropic.claude-code/open?' + (mode === 'open' ? 'session=' + b.sessionId : 'prompt=' + encodeURIComponent(prompt));
  if (process.platform !== 'darwin') {
    const started = await startInVSCode(project.path, link);
    return mode === 'open' && !started ? refuse('refusal.notOpened', {}, 501) : { prompt, started };
  }
  // macOS gives the environment of `open` to the app it starts: only what every program has (see EVERY_PROGRAM).
  const env = variablesOf((name) => EVERY_PROGRAM.includes(name));
  // Bring the project's own window forward first, so the new conversation starts in the right folder.
  await run('open', ['-a', 'Visual Studio Code', project.path], { env });
  await new Promise((r) => setTimeout(r, 1500));
  await run('open', [link()], { env });
}

// ---------- the signals of the plugin: a conversation stopped, and nobody answers ----------

// The plugin says that a conversation stopped (plugin/method/signal.mjs): an answer ended (stop), an error ended it
// (error), or a permission is asked (permission). SIGNAL_WAIT later Zordon looks: if the person has neither answered nor
// resumed by then, whoever listens (see listen) is told what the conversation waits for. The signal carries no words:
// they are read in the conversation's file, and what a handoff card or a restart prompt means is what the board says,
// never a second reading. The signals stay in memory: a server restarted meanwhile loses them, and the board still
// shows the task.
const SIGNAL_WAIT = 2 * 60000;
const SIGNALS_MAX = 200; // waiting at once: past them the oldest goes
const LISTENERS_MAX = 20; // pages listening at once: past them the oldest is let go
const TOLD_MAX = 160; // characters of each text of a notification

const isShortId = (v) => typeof v === 'string' && /^[\w-]{1,128}$/.test(v);
// What each event says besides its conversation and its time. background: whether Claude has work of its own under way,
// null when Claude Code does not say; agent: the subagent that asks, '' for the conversation itself; call: the digest
// of the tool's input (see callDigest).
const SIGNAL_FIELDS = new Map([
  ['stop', { background: (v) => v === null || typeof v === 'boolean' }],
  ['error', {}],
  ['permission', { tool: isShortId, agent: (v) => v === '' || isShortId(v), call: (v) => typeof v === 'string' && /^[0-9a-f]{64}$/.test(v) }],
]);

// The signals waiting to be looked at, { session, event, at in milliseconds, due, and the event's own fields }: of each
// conversation its latest end, and beside it every permission asked, each known by its subagent, tool and input. due is
// when to look at it by performance.now(), which only moves forward: the wait is the time that really goes by, whatever
// the person does to the computer's clock meanwhile.
const signals = new Map();
function noteSignal({ session, event, at, ...rest }) {
  const fields = SIGNAL_FIELDS.get(event);
  if (!fields || !isUuid(session) || !isTime(at) || Object.keys(rest).some((k) => !Object.hasOwn(fields, k))
    || Object.entries(fields).some(([k, valid]) => !valid(rest[k]))) refuse('refusal.badSignal');
  const time = Math.min(Date.parse(at), Date.now()); // one from the future counts as now
  const key = event === 'permission' ? [session, rest.agent, rest.tool, rest.call].join() : session;
  if (signals.get(key)?.at > time) return; // an older one that arrives late
  signals.set(key, { session, event, at: time, due: performance.now() + Math.max(0, time + SIGNAL_WAIT - Date.now()), ...rest });
  if (signals.size > SIGNALS_MAX) signals.delete([...signals].reduce((a, b) => (b[1].at < a[1].at ? b : a))[0]);
  scheduleLook();
}

// One look at a time, at the moment the first signal is due, for all those due by then: they share one build.
let looking = false, nextLook = null;
function scheduleLook() {
  clearTimeout(nextLook);
  if (looking || stopping || !signals.size) return;
  const first = Math.min(...[...signals.values()].map((s) => s.due));
  nextLook = setTimeout(() => underway(look()), Math.max(0, first - performance.now()));
}
async function look() {
  looking = true;
  const due = [...signals].filter(([, s]) => s.due <= performance.now());
  for (const [key] of due) signals.delete(key);
  await tellDue(due.map(([, s]) => s)).catch((e) => console.error(ownLanguage().t('log.lookFailed', { problem: e.message })));
  looking = false;
  scheduleLook();
}

const toldWaits = new Map(); // conversation -> the wait last told of it, its words, and when the person last wrote
async function tellDue(due) {
  if (!due.length || !config.taskNotifications || !listeners.size) return;
  const { page, conversations } = await boardData(ownLanguage());
  for (const signal of due) {
    const place = conversations.get(signal.session);
    if (!place) continue; // of no project followed, or its file is gone
    const { result, wait, spokeAt } = await outcomeOf(signal, place, page) ?? {};
    // During the look the setting can be turned off, or the last page leave: a wait nobody heard is still to be told.
    if (!config.taskNotifications || !listeners.size) return;
    if (!result) continue;
    // A wait that goes on is told once, and again only when its words change; or when the person answered and the card
    // written after that cannot be read, which leaves the wait before it on the board.
    if (wait) {
      const told = JSON.stringify([wait.id, wait.what, spokeAt]);
      if (toldWaits.get(signal.session) === told) continue;
      toldWaits.set(signal.session, told);
    }
    for (const res of listeners) res.write(`data: ${JSON.stringify(result)}\n\n`);
  }
}

// What a signal due becomes, { result } for whoever listens, with the board's wait when that is what is told, and
// spokeAt, when the person last wrote; or null for nothing. result: { kind, project, key (null in no task), session,
// title, what, tool }.
// The conversation's file is read here, after the board was built, so that an answer given during the build counts.
async function outcomeOf(signal, { project, key, title, file, aside }, page) {
  const { session, event, at } = signal;
  // A subagent's file is picked by its name among those of the conversation: no path comes from the signal.
  const source = signal.agent ? (await subagentFiles(file)).find((f) => path.basename(f) === `agent-${signal.agent}.jsonl`) : file;
  const now = source && await standingOf(source, signal).catch(() => null);
  if (!now) return null; // a file that cannot be read says nothing
  const task = page.projects.find((p) => p.id === project)?.tasks.find((t) => t.key === key);
  const told = (kind, what = '', tool = '') => ({ result: { kind, project, key, session, title: inPlainWords(task?.label ?? title),
    what: inPlainWords(what), tool } });

  if (event === 'permission') {
    // Its call is the latest with that input asked by then; Claude Code can change an input before asking, so with none
    // the latest of that tool counts. The rest does not matter, not even the status of the task: Claude is blocked there.
    const asked = now.calls.filter((c) => c.at <= at);
    const call = asked.findLast((c) => callDigest(c.input) === signal.call) ?? asked.at(-1);
    if (!call || now.answered.has(call.id)) return null;
    const question = signal.tool === 'AskUserQuestion' && call.input?.questions?.[0]?.question;
    return told('permission', typeof question === 'string' ? question : '', signal.tool);
  }

  // The person answered, or Claude went on: as for the board, any line of the conversation says so (see parseSession).
  if (now.last > at) return null;
  const { uuid = null, text = '', failed = false } = now.answer ?? {};
  // The restart prompts of this very answer: the id of an offer holds the uuid of the answer it is in (see offerIdOf).
  const ofAnswer = (id) => uuid !== null && id.split(':')[1] === uuid;
  const hidden = aside.filter((e) => ofAnswer(e.id)).map((e) => e.hidden);
  // A task done tells one thing only: a prompt for other work left as it closed, which nothing else shows (R-62).
  if (task?.status === 'done') return event === 'stop' && hidden.includes('otherWork') ? told('otherWork') : null;
  if (task?.status === 'paused') return null;
  if (event === 'error') return told('error', failed ? text : '');
  if (task?.wait?.id.startsWith(`${session}@`)) return { ...told('waiting', noFinalStop(task.wait.what || task.label)), wait: task.wait, spokeAt: now.spokeAt };
  if (task?.status === 'doing') {
    if (task.restarts.some((r) => ofAnswer(r.offerId))) return told('restart');
    // One that no task shows still waits for the person (R-62 A1): held, it goes on with this work; the others start
    // other work, no task yet, and the words say to look for them in the conversation.
    if (hidden.length) return told(hidden.includes('held') ? 'restart' : 'otherWork');
  }
  // A card that waits or a prompt that waits no more: the wait ended, the prompt was used in another conversation, or
  // the person decided on the page.
  if (readCards(text).some((card) => 'waitingFor' in card.fields) || promptsIn(text.trim())?.offers.length) return null;
  if (signal.background !== false) return null; // Claude goes on by itself, or Claude Code did not say
  return told('stopped', markdownLines(text).findLast((l) => !l.fenced && inPlainWords(l.line))?.line);
}

// How the conversation of a file, or the subagent's, stands: last, the time of its last line, as parseSession finds it;
// answer, the latest text of Claude since the person's last message, { uuid, text, failed: whether it is the text of an
// error }, null without one; spokeAt, the time of the person's last words, 0 without any; calls, those of the signal's
// tool, { id, input, at }; answered, the ids of the calls the person or a rule answered: Claude Code writes a
// call-started line when Edit, Write, Skill or a command that can change something starts, which can come before the line
// of its call, and a result when any call ends or is refused. Read, WebFetch, WebSearch, Agent and a command that only
// reads have no call-started line, nor has any call in a subagent's file: one of those given and not ended cannot be
// told from one that waits (R-62 C1).
async function standingOf(file, { tool, agent }) {
  const now = { last: 0, answer: null, spokeAt: 0, calls: [], answered: new Set() };
  for await (const line of linesOf(file)) {
    if (line.startsWith('{"type":"api-request') || line.startsWith('{"type":"attachment"')) continue; // as in parseSession
    let d;
    try { d = JSON.parse(line); } catch { continue; }
    if (d.type === 'call-started') now.answered.add(d.toolUseId);
    if ((d.type !== 'user' && d.type !== 'assistant') || (d.isSidechain && !agent)) continue;
    if (isTime(d.timestamp)) now.last = Date.parse(d.timestamp);
    const blocks = Array.isArray(d.message?.content) ? d.message.content : [];
    if (d.type === 'user') {
      for (const b of blocks) if (b?.type === 'tool_result') now.answered.add(b.tool_use_id);
      if (d.isMeta || d.toolUseResult != null) continue;
      now.answer = null;
      if (!d.isCompactSummary && cleanUser(textOf(d.message))) now.spokeAt = now.last;
      continue;
    }
    const text = textOf(d.message);
    if (text.trim()) now.answer = { uuid: isUuid(d.uuid) ? d.uuid : null, text, failed: d.isApiErrorMessage === true };
    for (const b of blocks) if (tool && b?.type === 'tool_use' && b.name === tool) now.calls.push({ id: b.id, input: b.input, at: timeOf(d.timestamp) });
  }
  return now;
}

// A text as a notification can show it: on one line, short, without the marks of Markdown, which would show as they are;
// '' when nothing is left to read, as of a rule between two parts.
function inPlainWords(text) {
  const words = oneLine(text.slice(0, 2000)
    .replace(/^\s*(?:#{1,6}\s+|>\s?|[-*+]\s+)+/, '')
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/(?<![\w*])([*_]{1,3})(?=\S)(.+?)(?<=\S)\1(?![\w*])/g, '$2')
    .replace(/`+|~~/g, ''));
  return /[\p{L}\p{N}]/u.test(words) ? shorten(words, TOLD_MAX - 1) : ''; // shorten adds its … past the cap
}

// Whoever listens to what the signals become: the page, over an event stream. Only this server's own page: a browser
// says where a request comes from, and a page of another site must not hear what the person's conversations wait for.
const listeners = new Set();
function listen(req, res) {
  if (!ownOrigin(req) || !['same-origin', undefined].includes(req.headers['sec-fetch-site'])) refuse('refusal.notAllowed', {}, 403);
  if (listeners.size >= LISTENERS_MAX) {
    const [oldest] = listeners;
    listeners.delete(oldest);
    oldest.end();
  }
  listeners.add(res);
  res.on('close', () => listeners.delete(res));
  res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store' });
  res.write(': listening\n\n'); // the browser counts the stream as open from its first bytes
}

// ---------- turning Zordon off ----------

// What is under way and may still write: the requests, the looks at the conversations that stopped and the builds nobody
// asked for. Every change, build, reading of Claude's limits and write starts inside one of these, which ends after it,
// so once none is left nothing more can be written.
const work = new Set();
function underway(job) {
  const over = () => work.delete(job);
  work.add(job);
  job.then(over, over);
  return job;
}

const STOP_MAX = 5000; // a stop never takes longer, whatever is still under way
// What a server that is stopping still answers. Any other request finds nobody, as with Zordon off.
const WHILE_STOPPING = new Set(['/api/version', '/api/stop']);
let stopping = null; // settled once nothing is under way; null as long as Zordon stays on

async function lastWork() {
  setTimeout(() => process.exit(0), STOP_MAX);
  clearTimeout(nextLook);
  clearTimeout(nextBuild);
  for (const res of listeners) res.end(); // each page tries again by itself, and finds the next Zordon
  closeFolderWindow(); // left open, it would be waited for
  while (work.size) await Promise.allSettled(work);
}

// POST /api/stop, with the version and the data of the Zordon it means, and its process when who asks knows it: a request
// that arrives late never turns off the one that has just taken its place. It is answered once everything is written, and
// the port stays taken until the process ends: given back before, the next server would read the data while this one
// still writes them.
async function turnOff({ version, data, pid = process.pid }, lang, res) {
  if (version !== VERSION || data !== DATA_PRINT || pid !== process.pid) refuse('refusal.anotherZordon', {}, 409);
  await (stopping ??= lastWork());
  const leave = () => process.exit(0);
  if (res.closed) setImmediate(leave); // whoever asked has left: whoever else asked is answered first
  else res.on('close', leave);
}

// ---------- http ----------

// A body is sent as it is when it is text or bytes (a file), as JSON otherwise.
const send = (res, code, body, type = 'application/json; charset=utf-8') => {
  res.writeHead(code, { 'Content-Type': type, 'Cache-Control': 'no-store' });
  res.end(typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body));
};

function readJson(req) {
  return new Promise((resolve, reject) => {
    let raw = '';
    req.on('data', (c) => { raw += c; if (raw.length > 1e6) { reject(new Refusal('refusal.tooLarge', {}, 413)); req.destroy(); } });
    req.on('end', () => {
      let body;
      try { body = JSON.parse(raw || '{}'); } catch { return reject(new Refusal('refusal.notJson')); }
      if (!body || typeof body !== 'object' || Array.isArray(body)) return reject(new Refusal('refusal.notObject'));
      resolve(body);
    });
    req.on('error', reject);
  });
}

const LOCAL = new Set([`localhost:${PORT}`, `127.0.0.1:${PORT}`]);
// Whether the page a request comes from, when it names one, is this server's.
const ownOrigin = ({ headers: { origin } }) => !origin || LOCAL.has(origin.replace(/^http:\/\//, ''));

// The language of a request: the one the user saved; else the browser's first choice, if Zordon speaks it; else
// English. Until one is saved, the page's welcome offers this one, which /api/state names.
function requestLanguage(req) {
  const browser = String(req.headers['accept-language'] || '').split(/[,;-]/)[0].trim().toLowerCase();
  return LANGUAGES[savedLanguage() ?? (Object.hasOwn(LANGUAGES, browser) ? browser : 'en')];
}

// The page comes in the language of its request, so that nothing shows in the wrong one before its catalog arrives:
// its <html lang>, which tells the page which catalog to fetch first, and the note shown while the data loads. It comes in
// its look too, which its stylesheet follows (public/window.css), or a dark one would open with a flash of white.
const FIRST_WORDS = { reading: 'reading.title', readingHelp: 'reading.help' };
const fillPage = (html, lang) => html.replace('{{language}}', lang.code)
  .replace(/\{\{(reading|readingHelp)\}\}/g, (_, name) => lang.t(FIRST_WORDS[name]).replace(/[&<>]/g, (c) => `&#${c.charCodeAt(0)};`))
  .replace('{{look}}', lookOf(config));

// What the page asks for by address: its own files (public/files.mjs), the translator, which is the checker's own and
// comes with the plugin, and the catalogs. A fixed list: no path is ever built from what the browser asks. They are
// read once, here: an update changes the files on disk under a Zordon that is on, and its page must stay the one it
// can answer for, with the addresses it knows. One that cannot be read does not stop the start: its own address alone
// fails, with that error. The brief, which gives no page, reads none.
const readAtStart = (file) => { try { return { bytes: fs.readFileSync(path.join(ROOT, file)) }; } catch (error) { return { error }; } };
const FILES = new Map(BRIEF ? [] : [...PAGE, ...FONTS,
  { address: '/i18n.mjs', file: 'plugin/method/i18n.mjs', type: 'text/javascript; charset=utf-8' },
  ...Object.keys(LOCALES).map((l) => ({ address: `/locales/${l}.json`, file: `locales/${l}.json`, type: 'application/json; charset=utf-8' })),
].map(({ address, file, type }) => [address, { type, ...readAtStart(file) }]));
// whole: whether Zordon's files are still in its folder, and the page's were all read at the start. Moved or removed while
// it runs, its page still opens, from what it read; one it could not read, as in an update still being written, never
// opens it, also once the file is back. The next conversation puts another in its place (see plugin/method/turn-on.mjs).
const WHOLE = ['server.mjs', ...PAGE.map((x) => x.file)];
const version = () => ({ name: NAME, version: VERSION, data: DATA_PRINT, pid: process.pid, stopping: stopping !== null,
  whole: PAGE.every((x) => !FILES.get(x.address).error) && WHOLE.every((file) => fs.existsSync(path.join(ROOT, file))) });
const READS = new Map([['/api/version', version], ['/api/state', pageData], ['/api/discover', discover], ['/api/entry', entryOf]]);
// Claude's reading turned off once that is saved (see claudeTurnedOff), at once, inside the line of changes: a later
// change that turns it on again comes after, so a check started before the off can no longer send nor keep anything
// (R-59 A1). An off the disk refuses is no off, and stops nothing. The off answers once a stop it lifted is on disk.
const settingsSaved = (b) => { if (b.claudeLimits === false) return claudeTurnedOff(); };
// A change from the page, which answers once what it read of a project is saved: from inside the change the summary
// cannot first write state.json (see publish), so on a first start, before any page was built, it is saved here, the
// change over, whether it was made or refused.
const edit = (apply, committed) => {
  const run = change(apply, committed);
  return (request) => run(request).finally(publish);
};
// The same for an action that says something in the language of its request.
const editIn = (apply) => (b, lang) => edit((x, draft) => apply(x, draft, lang))(b);
// A project followed, new or back after it was left, gets the files it lacks once it is saved: one the disk refuses to save
// leaves nothing in its folder. What it could not get stays with it, for the page to say as long as it is so (see prepare).
const saveProject = edit(editProject);
const saveLacks = edit(({ id, lacks, plans }, draft) => {
  const p = draft.config.projects.find((x) => x.id === id);
  if (p) Object.assign(p, { lacks: lacks.length ? lacks : undefined, plans: p.plans || plans });
});
// The same for one whose repositories inside the person says are one project (see makeOne): `ready` tells the page whether the
// method is in use there. Where the folder could not be made one the question stays, and the answer too: the person can get there
// with Claude, and what is to save inside is then counted.
async function projectSaved(b, lang) {
  const saved = await saveProject(b), projectAt = (id) => config.projects.find((p) => p.id === id);
  const one = b.one === true && projectAt(b.id);
  if (one) {
    const parts = await makeOne(one, lang);
    if (parts.length) await saveLacks({ id: one.id, plans: await ownWay(await fsp.realpath(one.path)) ? '' : PLANS, lacks: await prepare(one, lang, parts) });
    return { ...saved, ready: (await methodStanding(one)).situation === 'method' };
  }
  const added = given(saved, 'id') && projectAt(saved.id);
  if (added) await saveLacks({ id: added.id, plans: '', lacks: await prepare(added, lang) });
  return saved;
}
// Each action with the fields it knows. A field it does not know is refused before anything is done: a page left open
// from an older Zordon, sending fields by names no longer read, gets an error, never an "ok" that did nothing.
const ACTIONS = new Map([
  ['/api/settings', [edit(editSettings, settingsSaved), ['name', 'activeDays', 'claudeLimits', 'taskNotifications', 'autoStart', 'language', 'look', 'guide', 'talk']]],
  // Not a change: the limits of the plans asked for by the page, Claude's read again from Anthropic only when that is due.
  ['/api/claude-limits', [checkClaude, ['retry']]],
  // Not a change either, and not from the page: the plugin's signal that a conversation stopped (see noteSignal).
  ['/api/signal', [noteSignal, ['session', 'event', 'at', 'background', 'tool', 'agent', 'call']]],
  ['/api/goal', [edit(editGoal), ['id', 'title', 'why', 'doneWhen', 'due', 'status', 'parent', 'delete']]],
  ['/api/task', [editIn(editTask), ['project', 'key', 'planAt', 'status', 'readyWhen', 'was', 'notes', 'priority', 'due', 'by', 'wait', 'waits', 'goal', 'area', 'title']]],
  ['/api/undo-status', [edit(undoStatus), ['project', 'key', 'status', 'at', 'replaced', 'replacedAt', 'write']]],
  ['/api/conflict', [edit(resolveConflict), ['project', 'key', 'field', 'value', 'wait', 'waits']]],
  ['/api/manual-task', [edit(editManualTask), ['project', 'key', 'title', 'area', 'goal', 'kind', 'delete']]],
  // What Zordon writes in a project's files, with a click (see writeIn), and puts in a commit with another.
  ['/api/entry', [editIn(writeEntry), ['project', 'kind', 'title', 'key', 'all', 'file']]],
  ['/api/proposal', [editIn(editProposal), ['project', 'number', 'file', 'print', 'title', 'remove']]],
  ['/api/batch', [editIn(editBatch), ['project', 'key', 'planAt', 'code', 'status', 'was', 'reason']]],
  ['/api/work', [editWork, ['project', 'option', 'level']]],
  ['/api/undo-write', [edit((b, draft) => undoWrite(b.id, draft)), ['id']]],
  ['/api/commit', [commitWritten, ['project', 'group', 'message']]],
  ['/api/project', [projectSaved, ['id', 'path', 'name', 'plans', 'bugs', 'proposals', 'goals', 'one', 'parts', 'remove']]],
  // Not a change: the folder comes back to the page, which asks to follow it as one written by hand.
  ['/api/choose-folder', [chooseFolder, []]],
  ['/api/area', [edit(editArea), ['project', 'id', 'name', 'keywords', 'delete']]],
  ['/api/discard', [edit(discard), ['project', 'sessionId', 'offerId', 'digest', 'kind', 'discarded']]],
  ['/api/put-back', [edit(putBack), ['project', 'sessionId', 'offerId', 'digest', 'check', 'putBack', 'at']]],
  ['/api/resume', [resume, ['project', 'mode', 'sessionId', 'offerId', 'digest', 'key', 'kind', 'number']]],
  ['/api/stop', [turnOff, ['version', 'data', 'pid']]],
]);

async function answer(req, res) {
  await ready.promise;
  const whileStopping = WHILE_STOPPING.has(req.url.split('?')[0]);
  if (stopping && !whileStopping) return req.destroy();
  // A stop waits for the requests taken before it, never for itself.
  return whileStopping ? respond(req, res) : underway(respond(req, res));
}
async function respond(req, res) {
  if (req.method === 'GET') takeByHand(); // first of all: the language below can have been written by hand
  const lang = requestLanguage(req); // for everything this request gets back, refusals included
  try {
    // Only this machine's own page may talk to the server, and the plugin with its signal (no other site, no rebinding).
    if (!LOCAL.has(req.headers.host || '')) refuse('refusal.notAllowed', {}, 403);
    const url = new URL(req.url, `http://${req.headers.host}`);

    if (req.method === 'GET' && FILES.has(url.pathname)) {
      // Kept as bytes, which a font is: only a page, which is filled in, becomes text.
      const { bytes, type, error } = FILES.get(url.pathname);
      if (error) throw error;
      return send(res, 200, url.pathname === '/' ? fillPage(bytes.toString('utf8'), lang) : bytes, type);
    }
    if (req.method === 'GET' && READS.has(url.pathname)) return send(res, 200, await READS.get(url.pathname)(lang, url.searchParams));

    if (req.method === 'GET' && url.pathname === '/api/events') return listen(req, res);

    if (req.method === 'POST' && ACTIONS.has(url.pathname)) {
      if (!ownOrigin(req)) refuse('refusal.notAllowed', {}, 403);
      if (!(req.headers['content-type'] || '').startsWith('application/json')) refuse('refusal.jsonOnly', {}, 415);
      const body = await readJson(req);
      const [action, fields] = ACTIONS.get(url.pathname);
      const unknown = Object.keys(body).find((k) => !fields.includes(k));
      if (unknown !== undefined) refuse('refusal.unknownField', { field: unknown.slice(0, 60) });
      return send(res, 200, { ok: true, ...(await action(body, lang, res)) });
    }
    refuse('refusal.unknownAddress', {}, 404);
  } catch (e) {
    send(res, e instanceof Refusal ? e.status : 500, { error: e instanceof Refusal ? lang.t(e.key, e.params) : e.message });
  }
}

// ---------- the brief shown when a Claude Code session starts ----------

// The focus in a few words, "Publish the guide, in 5 days".
function nextMilestone(overview, lang) {
  const o = overview.get(focusOf(overview));
  if (!o) return null;
  const goal = noFinalStop(o.title), g = o.days;
  if (g == null) return goal;
  return g < 0 ? lang.t('milestone.late', { goal, count: -g }) : lang.t('milestone.due', { goal, days: g });
}

// The goals Claude reads at the start of a session, so that a handoff card names the person's goal by its id (see
// goalOfCard) and Claude can offer the likeliest when it asks which one a piece of work is for. Only the live ones, each
// goal with its milestones under it. They are ordered by the date they have to arrive by, a milestone's own or else its
// goal's, the undated last, in the order they were saved among equal dates; a goal comes first by the soonest date
// among its own and its milestones'. A milestone shows only its own date: its goal's is on the line above, and the page
// too says a milestone without one has no date. So that a title copied into `Goal:` passes, its line breaks and other
// spaces become one space and the other characters a card refuses, which are invisible, go; only its first
// GOAL_TITLE_SHOWN characters are kept, since the id says which goal it is. A title left empty by this is listed as
// untitled: a card reads `[<id>]` with nothing before it as a title alone, which could name another goal titled so (see
// GOAL_WITH_ID in plugin/method/format.mjs). The text stays within GOAL_LIST_MAX characters, and says how many goals and
// milestones it left out.
// `tied` are the goals the project of the session leads to (see goalsOf): the last line names the live ones that are listed, by
// id, the soonest first, so that Claude offers their milestones before the others. With none the text has no such line.
const GOAL_LIST_MAX = 3000, GOAL_TITLE_SHOWN = 120;
const INVISIBLE_IN_CARD = new RegExp(`(?![\\s\\u0085])${CARD_CONTROL.source}`, 'gu');
function goalList(overview, lang, tied) {
  const live = [...overview.values()].filter((o) => o.live);
  if (!live.length) return lang.t('session.noGoals');
  const sooner = (a, b) => !a - !b || a.localeCompare(b); // dates as YYYY-MM-DD, '' for none, last
  const due = (o) => o.effectiveDue || '';
  const bySooner = (a, b) => sooner(due(a), due(b)); // sorts are stable: equal dates keep the order they come in
  // The milestones of each goal, gathered in one pass over the list: one pass per goal took a second with ten thousand.
  const milestonesOf = new Map(live.filter((o) => !overview.get(o.parent)?.live).map((o) => [o.id, []]));
  for (const o of live) milestonesOf.get(o.parent)?.push(o);
  const isGoal = (o) => milestonesOf.has(o.id);
  const groups = [...milestonesOf].map(([id, list]) => [overview.get(id), ...list.sort(bySooner)]);
  // A group comes by the sooner of its goal's date and its first milestone's, the milestones being sorted.
  const first = ([o, milestone = o]) => due(bySooner(milestone, o) < 0 ? milestone : o);
  const shown = groups.sort((a, b) => sooner(first(a), first(b))).flat();
  const title = (o) => {
    const chars = [...String(o.title).replace(INVISIBLE_IN_CARD, '').replace(/[\s\u0085]+/g, ' ').trim()];
    if (!chars.length) return lang.t('session.goalUntitled');
    return chars.length > GOAL_TITLE_SHOWN ? `${chars.slice(0, GOAL_TITLE_SHOWN - 1).join('').trimEnd()}…` : chars.join('');
  };
  const lineOf = new Map(shown.map((o) => [o.id, `${isGoal(o) ? '' : '  '}- ${title(o)} [${o.id}]${
    o.due ? `, ${lang.t('session.goalDue', { date: o.due })}` : ''}`]));
  // When they do not all fit, this project's goals and their milestones are kept before the others, and of each the ones due
  // soonest, so that nothing left out is due before something kept of its own kind: one at a time, as long as the rest
  // still leaves room for the sentence that counts what is left out, and for the project's line. A
  // milestone kept brings the line of its goal, which it is shown under, and that line counts too.
  const own = new Set(tied), isOwn = (o) => own.has(isGoal(o) ? o.id : o.parent);
  const more = (count) => count > 0 && lang.t('session.goalsMore', { count });
  const leads = (ids) => ids.length > 0 && lang.t('session.goalsOfProject', { count: ids.length, goals: ids.map((id) => `[${id}]`).join(', ') });
  const room = (line) => (line ? 1 + line.length : 0);
  const kept = new Set();
  let length = lang.t('session.goals').length, named = [];
  for (const o of shown.toSorted((a, b) => isOwn(b) - isOwn(a) || bySooner(a, b))) {
    const adding = [isGoal(o) ? null : o.parent, o.id].filter((id) => id && !kept.has(id));
    const cost = adding.reduce((sum, id) => sum + room(lineOf.get(id)), 0), naming = [...named, ...adding.filter((id) => own.has(id))];
    if (length + cost + room(more(lineOf.size - kept.size - adding.length)) + room(leads(naming)) > GOAL_LIST_MAX) break;
    length += cost;
    named = naming;
    for (const id of adding) kept.add(id);
  }
  return [lang.t('session.goals'), ...[...lineOf].filter(([id]) => kept.has(id)).map(([, line]) => line),
    more(lineOf.size - kept.size), leads(named)].filter(Boolean).join('\n');
}

// A plan's name in the brief, with the time of its reading when that is older than READING_FRESH
// (decision 10): "Claude (read yesterday at 18:02)".
const planName = (lang, plan) => (plan.stale ? `${plan.name} (${lang.t('limits.polled', { when: plan.polledAt })})` : plan.name);

// The followed project the brief is for, if any: the one that holds the session's folder, which the hook gives on stdin,
// or the current folder when run by hand.
async function briefProject() {
  let cwd = process.cwd();
  if (!process.stdin.isTTY) {
    let raw = '';
    for await (const chunk of process.stdin) raw += chunk;
    try { cwd = JSON.parse(raw).cwd || cwd; } catch { /* no payload: keep the current folder */ }
  }
  return config.projects.find((p) => cwd === p.path || cwd.startsWith(p.path + path.sep));
}

// Called by a SessionStart hook: `node server.mjs --brief`, with the hook's JSON on stdin. It prints a message for the
// person (systemMessage) and, for Claude, the person's live goals (additionalContext, see goalList) when state.json
// could be read.
// Said in the language the user chose, in English until one is saved: the brief has no browser to ask.
async function brief() {
  const project = await briefProject();
  if (!project) return; // a project Zordon does not follow: say nothing
  const lang = ownLanguage();
  const overview = goalOverview();
  const [p, limits] = await Promise.all([buildProject(project, overview, lang), readLimits(lang)]);
  await savePlans(); // the next brief finds this project's plans already read
  // A plan with no reading says so, beside the other: Codex missing never hides Claude's figures. Claude shows only
  // with a reading (see readLimits).
  const limitLines = (limits?.plans || []).map((x) => `${planName(lang, x)}: ` + (x.limits.length ? x.limits
    .map((l) => (l.isReset ? lang.t('session.limitReset', { window: l.window })
      : lang.t('session.limit', { window: l.window, pct: l.pct, when: l.resetsAt }))).join('; ') : lang.t('session.limitMissing')));
  const tasks = shownTasks(p.tasks);
  const waiting = tasks.filter((f) => f.status === 'waiting').map((f) => f.label);
  const doing = tasks.filter((f) => f.status === 'doing')
    .map((f) => (f.ready ? lang.t('session.taskReady', { task: f.label, count: f.ready }) : f.label));
  const stalled = tasks.filter((f) => f.status === 'stalled').length;
  const milestone = nextMilestone(overview, lang);
  // Only the page's server updates the summary of the conversations: someone who sees nothing but this brief would
  // lose, in silence, what Claude Code deletes after 30 days.
  const summaryStale = summary.readable && summary.updated && Date.now() - Date.parse(summary.updated) > 20 * DAY;
  // Sentences of a line are joined by a space; the lines by a line break.
  const line = (...sentences) => sentences.filter(Boolean).join(' ');
  const lines = [
    line(lang.t('session.project', { project: p.name }), milestone && lang.t('session.milestone', { milestone })),
    // Read as empty (see loadState), it would leave out the goals and the page's choices with no reason given.
    loaded.unreadable && lang.t('session.stateUnreadable', { file: STATE_FILE }),
    // A semicolon between the names of the tasks: a plan's title, which can be one, can hold a comma.
    waiting.length ? lang.t('session.waiting', { tasks: waiting.join('; ') }) : null,
    line(doing.join('; ') ? lang.t('session.doing', { tasks: doing.join('; ') }) : lang.t('session.doingNothing'),
      stalled && lang.t('session.stalled', { count: stalled })),
    p.reviews.length ? lang.t('session.reviews', { reviews: p.reviews.map((r) => r.id || r.title).join(', ') }) : null,
    limits && lang.t('session.limits', { limits: limitLines.join('. ') }),
    summaryStale && lang.t('session.summaryStale',
      { since: { code: 'time.since', params: dayParams(lang, localDate(new Date(summary.updated))) } }),
    // Zordon can be on at another port, with that of the settings taken: the hook that turns it on says where it is.
    [null, PORT].includes(portInUse(HOME)) && lang.t('session.page', { url: `http://localhost:${PORT}` }),
  ].filter(Boolean);
  // A state.json that cannot be read was replaced by an empty one, whose list would tell Claude that the person has no
  // goal and that the only one to offer is none. So Claude gets no list, as with data of another version, and writes
  // the goal as the person names it.
  const forClaude = loaded.unreadable ? {}
    : { hookSpecificOutput: { hookEventName: 'SessionStart', additionalContext: goalList(overview, lang, p.goals) } };
  process.stdout.write(JSON.stringify({ systemMessage: lines.join('\n'), ...forClaude }));
}

if (BRIEF) await brief();
else {
  // A state that is missing, read in an older shape, or with times set right (see repairTimes), is written before the
  // server answers anything, so that the moments from which the cards count (legacyUntil) and the words of a plan do not
  // (wordsUntil) are the same at every start. Should the disk refuse, the server says so and stops: serving anyway, a card
  // written after this start would replace a choice saved before the cards, and the next start, with a later moment, would
  // give the choice back. A missing one holds no choice to lose: the server goes on, and the file is written with the
  // first change or summary that can be (see saveSummary); until then a new start moves wordsUntil on.
  if (loaded.current === false) {
    await change(() => {})().catch((e) => (loaded.missing ? console.error(ownLanguage().t('log.summaryWaitsForState', { problem: e.message }))
      : stopFor(ownLanguage().t('log.stateNotUpgraded', { file: STATE_FILE, problem: e.message }))));
  }
  await tidyWrites();
  ready.resolve();
  buildIn(FIRST_BUILD);
  console.log(`Zordon: http://localhost:${PORT}`);
}
