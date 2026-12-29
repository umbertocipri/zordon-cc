// plugin/method/turn-on.mjs: turns Zordon on, and keeps it at the version of its folder. Claude Code runs it when a
// conversation starts, but not at a compaction (hooks/hooks.json, SessionStart), and start.command runs it with --open,
// for the person who double-clicks: then it turns Zordon on whatever the settings say, and opens the page.
//
// A Zordon already on with the person's data is left alone when it is as new as the folder, and replaced when it is
// older or its files are gone. Anything else on the port is never touched: this says that the port is taken, or that
// Zordon does not answer, and starts nothing. What Zordon says while it runs is in server.log, in the person's folder,
// since it has no window.
//
// As a hook it says nothing when all is well, but for the first time of all, and it always exits 0. What it has to say
// goes to the person and to Claude, because the panel of VS Code does not show the first.

import { execFile, spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { DEFAULT_PORT, HomeError, portOf, readConfig, turnsItselfOn, zordonHome } from './home.mjs';
import { translator } from './i18n.mjs';
import { isOnData, isSilentOnData, logFile, runningPid, runningPort, turnOff, whoAnswers, whoStays } from './running.mjs';
import { zordonFolder } from './zordon.mjs';

const OPEN = process.argv.includes('--open');
// How long a start is waited for, in milliseconds. With the 3 seconds a port is asked for and the 7 a stop is waited for
// (running.mjs), it stays under the 20 that Claude Code gives this hook.
const START_WAIT = 5000, PAUSE = 50;
const LOG_MAX = 1024 * 1024;
const NODE_MIN = 24;
const NODE_IS_OLD = Number(process.versions.node.split('.')[0]) < NODE_MIN;

const LANGUAGES = ['en', 'it'];
let language = 'en'; // the one the person chose, once the settings are read
function say(code, params, inLanguage = language) {
  const load = (l) => JSON.parse(fs.readFileSync(new URL(`./locales/${l}.json`, import.meta.url), 'utf8'));
  return translator(inLanguage, load(inLanguage), load('en'))(code, params);
}
// Text for a message that comes from outside: one line, no control or format characters, not too long.
const plain = (text) => [...String(text).replace(/[\p{Cc}\p{Cf}]/gu, ' ')].slice(0, 600).join('').trim();

/** Why Zordon is not on: the sentence that says it, with its params. */
class Problem extends Error {
  constructor(code, params) {
    super(code);
    Object.assign(this, { code, params });
  }
}
const oldNode = () => new Problem('power.oldNode', { min: NODE_MIN, version: process.versions.node });
const portTaken = (port, configFile, stays) => new Problem(stays ? 'power.staysThere' : 'power.portTaken',
  { port, url: stays, file: configFile, settings: fs.existsSync(configFile) ? 'saved' : 'none' });

const address = (port) => `http://localhost:${port}`;
const silent = (port) => new Problem('power.silent', { url: address(port) });

// Whether version a comes after version b, number by number: as text, 0.9.0 would come after 0.10.0.
function isNewer(a, b) {
  const [x, y] = [a, b].map((v) => v.split('.').map(Number));
  const i = x.findIndex((n, k) => n !== y[k]);
  return i >= 0 && x[i] > y[i];
}

// Whether the system lets Zordon have a port: it can refuse one where nobody answers. One taken in this very moment is not
// refused: it can be another conversation doing this too, or the Zordon it has turned on.
const canHave = (port) => new Promise((resolve) => {
  // Who connects meanwhile is sent away at once: a connection left open would keep the port.
  const probe = net.createServer((socket) => socket.destroy()).on('error', (e) => resolve(e.code === 'EADDRINUSE'));
  probe.listen(port, '127.0.0.1', () => probe.close(() => resolve(true)));
});

// Why a server that has just ended did not start, from what it wrote in the log after `from`. The server says each reason
// it stops for in one line of its own, the last. An error of Node's ends with the line of its version: there the line
// that names the error is the one to read.
function whyItEnded(log, from, ended) {
  const lines = fs.readFileSync(log).subarray(from).toString('utf8').split('\n').filter((l) => l.trim());
  if (lines.length && !/^Node\.js v\d/.test(lines.at(-1))) return new Problem('power.failed', { reason: plain(lines.at(-1)) });
  return new Problem('power.nodeError', { line: plain(lines.findLast((l) => /^\w*Error\b/.test(l)) ?? lines[0] ?? ended), log });
}

// Starts the server, with no window and tied to nothing of this conversation, and waits until it answers. `port` is null
// when the settings cannot be used: the server is started all the same, since it is the one that says what is wrong.
async function start(zordon, folder, port) {
  const first = !fs.existsSync(path.join(folder, 'data')), log = logFile(folder);
  // Made as the server would make it: no program starts from a folder that is not there.
  fs.mkdirSync(folder, { recursive: true, mode: 0o700 });
  let from = fs.statSync(log, { throwIfNoEntry: false })?.size ?? 0;
  if (from > LOG_MAX) {
    fs.truncateSync(log);
    from = 0;
  }
  const out = fs.openSync(log, 'a');
  let ended = null;
  const child = spawn(process.execPath, [path.join(zordon.folder, 'server.mjs')],
    { cwd: folder, detached: true, windowsHide: true, stdio: ['ignore', out, out] })
    .on('exit', (code, signal) => { ended = `exit ${code ?? signal}`; })
    .on('error', (e) => { ended = e.message; });
  child.unref();
  fs.closeSync(out);
  const until = Date.now() + START_WAIT;
  for (;;) {
    // Read before asking: of two started at once, one ends because the other has the port, and that one answers.
    const why = ended, left = until - Date.now();
    const who = port === null ? null : await whoAnswers(port, Math.max(1, left));
    // The first time is said once, by the conversation whose server is the one that stayed on.
    if (who && isOnData(who, folder)) return { url: address(port), first: first && runningPid(folder) === child.pid };
    // It ended because that of another conversation has the port, and is still starting.
    if (who && why !== null && isSilentOnData(who, port, folder)) throw silent(port);
    if (why !== null) throw whyItEnded(log, from, why);
    if (left <= 0) {
      // Slow, and on all the same: this is the first time, and the next conversation finds data/ made. With no process
      // named yet, two started together may both say it: better than neither.
      throw Object.assign(new Problem('power.slow', { url: address(port ?? DEFAULT_PORT), log }),
        { first: first && [null, child.pid].includes(runningPid(folder)) });
    }
    await sleep(PAUSE);
  }
}

// Zordon on, at the version of its folder or a newer one: its address, and whether this is the first time of all. null
// when there is nothing to turn on: no Zordon beside the plugin, or settings that say no.
async function turnOn() {
  const zordon = zordonFolder();
  if (!zordon) return null;
  const { folder, configFile } = zordonHome();
  let saved = null, port = null;
  try {
    saved = readConfig(configFile);
    if (LANGUAGES.includes(saved?.language)) language = saved.language;
    port = portOf(configFile, saved);
  } catch (e) {
    if (!(e instanceof HomeError)) throw e;
  }
  if (!OPEN && !turnsItselfOn(saved)) return null;
  // The person's Zordon can be on at another port, when the one in the settings was changed, or damaged, while it ran.
  const ports = [...new Set([port, runningPort(folder)])].filter((p) => p !== null);
  const found = await Promise.all(ports.map(async (p) => ({ port: p, ...await whoStays(p, folder) })));
  const mute = found.find((who) => isSilentOnData(who, who.port, folder)), mine = found.find((who) => isOnData(who, folder));
  if (mute) throw silent(mute.port);
  if (mine && port === null) throw new Problem('power.badSettings', { url: address(mine.port), file: configFile });
  // One whose files are gone, moved or removed with it on, goes on with what it read at its start: it is replaced as an
  // older one is.
  if (mine && (isNewer(mine.version, zordon.version) || (mine.whole && mine.port === port && !isNewer(zordon.version, mine.version)))) {
    return { url: address(mine.port) };
  }
  // Known before the one that is on is turned off: with nowhere to go, it stays where it is.
  if (port !== null && mine?.port !== port) {
    const here = found[0].is, url = mine && address(mine.port);
    if (here !== 'nobody') throw here === 'oldZordon' ? new Problem('power.oldZordon', { port }) : portTaken(port, configFile, url);
    if (mine && !await canHave(port)) throw new Problem('power.portRefused', { url, port, file: configFile });
  }
  if (NODE_IS_OLD) throw oldNode();
  if (mine && !await turnOff(mine.port, mine)) throw new Problem('power.notStopped', { version: mine.version });
  return start(zordon, folder, port);
}

// The sentence for whatever stopped it.
function sentenceOf(e) {
  if (e instanceof HomeError) return say('power.homeNotWhole', e.params);
  const { code, params } = e instanceof Problem ? e : NODE_IS_OLD ? oldNode() : new Problem('power.failed', { reason: plain(e.message) });
  return say(code, params);
}

const forClaude = (text) => ({ hookSpecificOutput: { hookEventName: 'SessionStart', additionalContext: text } });
// Nobody has chosen a language yet: Claude gets the words in each one, with the names the page gives its own parts.
const firstTime = (url) => ['Zordon, the page of this plugin, has just been turned on for the first time on this '
  + 'computer. In your first answer tell the person so, briefly and in their language, with all that this says:',
  ...LANGUAGES.map((l) => `- ${l}: ${say('power.firstTime', { url }, l)}`)].join('\n');
// How to stop it is said to Claude alone, which can do it for the person: their sentence stays short.
const problem = (text, before = '') => ({ systemMessage: text, ...forClaude(before + 'Zordon, the page of this plugin, could not be turned on as it should. '
  + 'Tell the person in your first answer, briefly and in their language, since they may not have seen it. Add that, if they do not '
  + 'want Zordon to turn itself on, you can see to it: only if they ask you, write "autoStart": false in config.json, in the folder of '
  + `their data (~/.zordon, or the one ZORDON_HOME names), making the file if it is not there. What to tell them: ${text}`) });

async function asHook() {
  const isSet = (name) => !['', '0', 'false'].includes(process.env[name] ?? '');
  if (isSet('CLAUDE_CODE_REMOTE') || isSet('CI')) return; // a cloud session, a build machine: nobody opens a page there
  let answer = null;
  try {
    const on = await turnOn();
    if (on?.first) answer = forClaude(firstTime(on.url));
  } catch (e) { answer = problem(sentenceOf(e), e.first ? firstTime(e.params.url) + '\n' : ''); }
  if (answer) await new Promise((done) => process.stdout.write(JSON.stringify(answer), done));
}

async function byHand() {
  try {
    const on = await turnOn();
    if (!on) return;
    console.log(say('power.isOn', { url: on.url }));
    if (process.platform === 'darwin') await new Promise((done) => execFile('open', [on.url], done));
  } catch (e) {
    console.error(sentenceOf(e));
    process.exitCode = 1;
  }
}

await (OPEN ? byHand() : asHook());
