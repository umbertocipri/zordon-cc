// plugin/method/running.mjs: who answers on a port of this computer, and whether it is a Zordon on the person's data.
//
// A server that starts asks it before it opens the data: two of them on the same data would each save the whole state
// over the other's. The port in use is in running.json, in the person's folder, since the one the settings name can have
// changed while Zordon runs. That file is a hint, never a proof: one left by a server that is gone names a port where
// nobody answers, or somebody else does.

import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { portOf, readConfig } from './home.mjs';

/** The name Zordon gives itself at /api/version. */
export const NAME = 'zordon-cc';
/** How long an answer is waited for, in milliseconds: a program can take the connection and never say anything. */
export const ASK_MAX = 3000;
// How long a Zordon that is turning off is waited for, in milliseconds: it takes 5 seconds at most. PAUSE is between one
// question and the next.
const STOP_WAIT = 7000, PAUSE = 50;
// The title of the page, by which a Zordon from before /api/version is known. It is near the start of the page: of any
// answer only this much is read.
const PAGE_TITLE = '<title>Zordon | Command Center</title>';
const READ_MAX = 64 * 1024;

/**
 * The fingerprint of a data folder: it tells one's own Zordon from a trial's, or from another account's on a shared
 * computer, without saying where the folder is. Taken from the real path, so that a link to a folder is that folder.
 */
export const dataPrint = (folder) => crypto.createHash('sha256').update(fs.realpathSync.native(folder)).digest('hex').slice(0, 32);

export const runningFile = (folder) => path.join(folder, 'running.json');
/** What a Zordon turned on with no window of its own says, and why it stopped. */
export const logFile = (folder) => path.join(folder, 'server.log');
/** The port running.json names, or null when it names none that can be used. */
export function runningPort(folder) {
  const file = runningFile(folder);
  try {
    const saved = readConfig(file);
    return saved && Object.hasOwn(saved, 'port') ? portOf(file, saved) : null;
  } catch { return null; }
}
/** The process running.json names, the last server that took these data, or null. */
export function runningPid(folder) {
  try { return readConfig(runningFile(folder))?.pid ?? null; } catch { return null; }
}
/**
 * The port of the Zordon that is on with the data of this folder, known without asking it: the one running.json names,
 * when the process it names is still there. null when there is none, or when the file is of 0.23, which names no process.
 */
export function portInUse(folder) {
  try {
    process.kill(runningPid(folder), 0); // no signal is sent: it only looks for the process
  } catch (e) {
    if (e.code !== 'EPERM') return null; // EPERM: it is there, and of another account
  }
  return runningPort(folder);
}

// The status and the start of what a port answers at an address, asked with a POST when there is a `body` to send.
async function ask(port, address, signal, body) {
  const res = await new Promise((resolve, reject) => {
    // An agent of its own: the shared one can be told by the environment to go through a proxy.
    http.request({ host: '127.0.0.1', port, path: address, agent: false, signal, ...(body !== undefined && { method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) } }) }, resolve)
      .on('error', reject).end(body);
  });
  let text = '';
  res.setEncoding('utf8');
  for await (const chunk of res) {
    text += chunk;
    if (text.length > READ_MAX) break;
  }
  return { status: res.statusCode, text };
}
function parsed(text) {
  try { return JSON.parse(text); } catch { return null; }
}

/**
 * Who answers on a port, asked for `wait` milliseconds at most: `is` is 'zordon', with its `version`, the fingerprint of
 * its `data`, its process (`pid`), whether it is turning off (`stopping`) and whether its files are still in their
 * folder (`whole`); 'oldZordon', one from before /api/version; 'nobody'; 'silent', whoever does not answer in time; or
 * 'other', another program.
 */
export async function whoAnswers(port, wait = ASK_MAX) {
  return answerOf(port, AbortSignal.timeout(wait));
}
async function answerOf(port, signal, again = true) {
  try {
    const { status, text } = await ask(port, '/api/version', signal);
    const said = status === 200 ? parsed(text) : null;
    if (said?.name === NAME && typeof said.version === 'string' && typeof said.data === 'string') {
      // One of 0.24.0 or before says neither its process nor the rest: it counts as whole, and as one that stays.
      return { is: 'zordon', version: said.version, data: said.data, pid: said.pid, stopping: said.stopping === true, whole: said.whole !== false };
    }
    return { is: (await ask(port, '/', signal)).text.includes(PAGE_TITLE) ? 'oldZordon' : 'other' };
  } catch (e) {
    if (e.code === 'ECONNREFUSED') return { is: 'nobody' };
    // A Zordon that ends while it is asked drops the connection, with one error or another: asked again, nobody is there,
    // or the next one is.
    if (signal.aborted) return { is: 'silent' };
    return again ? answerOf(port, signal, false) : { is: 'other' };
  }
}

// Who answers on a port once the Zordon that answered as `who` has left it: nobody, or the next one, which another
// conversation has turned on meanwhile. null when it is still there after STOP_WAIT.
async function whoComesAfter(port, { pid }) {
  const until = Date.now() + STOP_WAIT;
  while (Date.now() < until) {
    const now = await whoAnswers(port, Math.max(1, until - Date.now()));
    if (now.is === 'nobody' || (now.is === 'zordon' && now.pid !== pid)) return now;
    await sleep(PAUSE);
  }
  return null;
}
/** Who answers on a port, once a Zordon on the data of this folder that is turning off has left it. */
export async function whoStays(port, folder) {
  const who = await whoAnswers(port);
  return (isOnData(who, folder) && who.stopping && await whoComesAfter(port, who)) || who;
}
/** Asks the Zordon that answered as `who` to turn itself off, and waits until it has left its port: whether it has. */
export async function turnOff(port, who) {
  const { version, data, pid } = who;
  // Its answer is not waited for: one that ends without giving any is off all the same.
  ask(port, '/api/stop', AbortSignal.timeout(STOP_WAIT), JSON.stringify({ version, data, pid })).catch(() => {});
  return await whoComesAfter(port, who) !== null;
}

/** Whether who answers is a Zordon on the data of this folder. With no folder yet, there are no data to share. */
export function isOnData(who, folder) {
  try { return who.is === 'zordon' && who.data === dataPrint(folder); } catch { return false; }
}
/**
 * Whether who does not answer on a port is the Zordon on the data of this folder, on a computer too busy or in a window
 * that is paused. Taken for another program, it would get a second one beside it on the same data.
 */
export const isSilentOnData = (who, port, folder) => who.is === 'silent' && portInUse(folder) === port;
