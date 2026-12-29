// plugin/method/home.mjs: where the person's data are, and on which port their Zordon answers. The one place that says
// it: the server and the plugin's hooks both ask here, so they cannot look in two places.
//
// The folder is `.zordon` in the person's home, on every system, or the one ZORDON_HOME names, for a test or a trial.
// It is outside Zordon's own folder because an update of the plugin replaces that one whole, with all it finds inside.
// Nothing is created here: the server makes the folder, or the hook that turns it on (turn-on.mjs).
//
// What cannot be used is an error with a reason, never another value in its place: a trial that thinks it is on data
// of its own would be on the real ones, and a settings file taken as empty would be written over. Whoever asks decides
// what to do with it: the server says it and stops, a hook stays silent.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const DEFAULT_PORT = 4747;

/** What is wrong: `reason` is 'folder', 'config' or 'port', and `params` what a sentence about it can name. */
export class HomeError extends Error {
  constructor(reason, params) {
    super(`${reason}: ${JSON.stringify(params)}`);
    Object.assign(this, { reason, params });
  }
}

// Whether a path names the same place whatever folder a program runs from. On Windows one that starts from the root of
// the disk, `\trial`, counts as absolute and still takes its drive from that folder: it needs the drive, or the network
// share. `paths` are the rules of a system, those of this one unless a test says otherwise.
export const isWhole = (folder, paths = path) => paths.isAbsolute(folder)
  && (paths.sep === '/' || paths.parse(folder).root.length > 1);

/**
 * The person's folder and the settings file inside it, whether or not they are there. An empty ZORDON_HOME counts as
 * none. A path that is not whole is refused: it would name one place for the server and another for each hook, since
 * each runs from a folder of its own.
 * @returns {{ folder: string, configFile: string }}
 */
export function zordonHome() {
  const folder = process.env.ZORDON_HOME || path.join(os.homedir(), '.zordon');
  if (!isWhole(folder)) throw new HomeError('folder', { folder });
  return { folder: path.resolve(folder), configFile: path.join(folder, 'config.json') };
}

/** The settings as they were saved, or null when there is no file yet. */
export function readConfig(configFile) {
  let saved;
  try {
    // Looked at first: reading a pipe would wait for whoever writes in it, and no timer of a hook fires meanwhile.
    if (!fs.statSync(configFile).isFile()) throw new Error('it is not a file');
    saved = JSON.parse(fs.readFileSync(configFile, 'utf8'));
  } catch (e) {
    // A link whose file is gone fails as a missing file does, and is not one: the settings are somewhere, unread.
    if (e.code === 'ENOENT' && !fs.lstatSync(configFile, { throwIfNoEntry: false })) return null;
    throw new HomeError('config', { file: configFile, problem: e.message });
  }
  if (saved === null || typeof saved !== 'object' || Array.isArray(saved)) {
    throw new HomeError('config', { file: configFile, problem: 'it is not a JSON object' });
  }
  return saved;
}

/** Whether Zordon turns itself on when a conversation starts, by the settings as they were saved: yes, unless they say no. */
export const turnsItselfOn = (saved) => saved?.autoStart !== false;

/**
 * The port the settings name, as a number or in digits, or DEFAULT_PORT when there are none or they do not name it.
 * `saved` are the settings, for whoever has read them already.
 */
export function portOf(configFile, saved = readConfig(configFile)) {
  const port = saved && Object.hasOwn(saved, 'port') ? saved.port : DEFAULT_PORT;
  const digits = ['number', 'string'].includes(typeof port) && /^\d{1,5}$/.test(port); // [4747] would pass as text
  if (!digits || Number(port) < 1 || Number(port) > 65535) {
    throw new HomeError('port', { file: configFile, port: JSON.stringify(port) });
  }
  return Number(port);
}
