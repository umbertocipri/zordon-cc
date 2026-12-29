// Tests of plugin/method/home.mjs: where the person's data are and on which port their Zordon answers. It only reads:
// no server is started and no signal is sent, so the port of a missing file, the real Zordon's, can be asked here.

import { test, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { DEFAULT_PORT, HomeError, isWhole, portOf, readConfig, zordonHome } from './home.mjs';

const base = fs.mkdtempSync(path.join(os.tmpdir(), 'zordon-cc-home-')), file = path.join(base, 'config.json');
after(() => fs.rmSync(base, { recursive: true, force: true }));
// A home of the test's own, on Windows too, where Node finds it in USERPROFILE.
beforeEach(() => { Object.assign(process.env, { HOME: base, USERPROFILE: base }); delete process.env.ZORDON_HOME; });

const wrong = (reason, params) => (e) => {
  assert.ok(e instanceof HomeError, e);
  assert.deepEqual([e.reason, { ...e.params, problem: undefined }], [reason, { ...params, problem: undefined }]);
  return true;
};

test('the folder is .zordon in the home, or the one ZORDON_HOME names; empty counts as unset, and a path that is not whole is an error', () => {
  const own = { folder: path.join(base, '.zordon'), configFile: path.join(base, '.zordon', 'config.json') };
  assert.deepEqual(zordonHome(), own);
  process.env.ZORDON_HOME = '';
  assert.deepEqual(zordonHome(), own);
  process.env.ZORDON_HOME = path.join(base, 'trial') + path.sep;
  assert.deepEqual(zordonHome(), { folder: path.join(base, 'trial'), configFile: path.join(base, 'trial', 'config.json') });
  for (const folder of ['trial', './trial', '../trial', '~/trial', ' ']) {
    process.env.ZORDON_HOME = folder;
    assert.throws(zordonHome, wrong('folder', { folder }));
  }
  assert.deepEqual(fs.readdirSync(base), []); // asking makes nothing
});

test('on Windows a path is whole with its drive or its network share, and not from the root of whatever disk a program runs on', () => {
  const on = (paths, list) => list.map((folder) => isWhole(folder, paths));
  assert.deepEqual(on(path.win32, ['C:\\trial\\zordon', 'c:/trial', '\\\\server\\share\\zordon', '//server/share/zordon']), [true, true, true, true]);
  assert.deepEqual(on(path.win32, ['\\trial\\zordon', '/trial/zordon', '\\', 'C:trial', 'C:', 'trial', '~\\trial']), Array(7).fill(false));
  assert.deepEqual(on(path.posix, ['/trial/zordon', '/', 'trial', '\\trial']), [true, true, false, false]);
});

test('the port is the one the settings name, as a number or in digits, and 4747 when there are none or they name none', () => {
  assert.equal(DEFAULT_PORT, 4747);
  assert.deepEqual([readConfig(file), portOf(file)], [null, 4747]);
  for (const [config, port] of [[{}, 4747], [{ language: 'it' }, 4747], [{ port: 4800 }, 4800], [{ port: '4800' }, 4800], [{ port: 1 }, 1], [{ port: 65535 }, 65535]]) {
    fs.writeFileSync(file, JSON.stringify(config));
    assert.deepEqual([readConfig(file), portOf(file)], [config, port]);
  }
});

test('a port that is none, and settings that cannot be read, are errors that name the file, never 4747 in their place', () => {
  for (const port of [0, 65536, -1, 4800.5, true, null, [4800], {}, '', ' 4800', '4800.0', '+4800', '0x12c0', 'zordon']) {
    fs.writeFileSync(file, JSON.stringify({ port }));
    assert.throws(() => portOf(file), wrong('port', { file, port: JSON.stringify(port) }));
  }
  for (const text of ['', '{ "port": 4800', '[]', 'null', '4800', '"4800"']) {
    fs.writeFileSync(file, text);
    assert.throws(() => portOf(file), wrong('config', { file }));
  }
});

test('settings that are there and are no file, or a link whose file is gone, are errors and not missing settings', { skip: process.platform === 'win32' && 'links and pipes are made otherwise on Windows' }, () => {
  const gone = path.join(base, 'moved.json');
  fs.rmSync(file, { force: true });
  assert.equal(readConfig(file), null);
  fs.mkdirSync(file);
  assert.throws(() => portOf(file), wrong('config', { file }));
  fs.rmdirSync(file);
  fs.symlinkSync(gone, file);
  assert.throws(() => portOf(file), wrong('config', { file }));
  fs.writeFileSync(gone, '{ "port": 4800 }'); // and once the file is back the link is good
  assert.equal(portOf(file), 4800);
  fs.rmSync(file);
  // A pipe with nobody writing in it, asked by a program of its own, which the test stops if it waits.
  assert.equal(spawnSync('mkfifo', [file]).status, 0);
  const asks = `import { portOf } from ${JSON.stringify(new URL('./home.mjs', import.meta.url).href)};
    try { portOf(${JSON.stringify(file)}); } catch (e) { console.log(e.reason); }`;
  const r = spawnSync(process.execPath, ['--input-type=module', '-e', asks], { encoding: 'utf8', timeout: 5000 });
  assert.deepEqual([r.status, r.stdout], [0, 'config\n'], r.stderr);
});
