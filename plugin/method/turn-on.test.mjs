// Tests of the hooks that turn Zordon on and bring its brief, turn-on.mjs and brief.mjs, with zordon.mjs, which finds
// Zordon's folder. Each runs as Claude Code runs it, a Node process, from a copy of Zordon with real servers.
//
// Every copy has a person's folder of its own, whose config.json names a port of its own before anything starts: without
// it the hook would meet the real Zordon of whoever runs the tests and, being newer, turn it off.

import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { once } from 'node:events';
import { spawn, spawnSync } from 'node:child_process';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { translator } from './i18n.mjs';
import { dataPrint, runningPid, whoAnswers } from './running.mjs';
import { zordonFolder } from './zordon.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url)), ROOT = path.join(HERE, '..', '..');
const POSIX = process.platform !== 'win32';
const catalog = (l) => JSON.parse(fs.readFileSync(path.join(HERE, 'locales', `${l}.json`), 'utf8'));
const say = (code, params, l = 'en') => translator(l, catalog(l))(code, params);
const serverSays = (code, params, l = 'en') => translator(l, JSON.parse(fs.readFileSync(path.join(ROOT, 'locales', `${l}.json`), 'utf8')))(code, params);

const labs = [], programs = [];
// The servers that are on from a folder, or from the folders inside it, by their process.
const serversIn = (folder) => spawnSync('ps', ['-axww', '-o', 'pid=,command='], { encoding: 'utf8' }).stdout.split('\n')
  .filter((line) => line.includes(folder + path.sep) && line.includes('server.mjs')).map((line) => Number.parseInt(line, 10));
const serversOf = (l) => serversIn(l.app);
const isOn = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };
async function kill(pid) {
  try { process.kill(pid, 'SIGKILL'); } catch { return; }
  while (isOn(pid)) await sleep(20);
}
after(async () => {
  for (const p of programs) p.close();
  for (const l of labs) for (const pid of new Set([...(POSIX ? serversIn(l.base) : []), runningPid(l.folder)])) if (pid) await kill(pid);
  for (const l of labs) fs.rmSync(l.base, { recursive: true, force: true });
});

const freePort = async () => {
  const probe = net.createServer().listen(0, '127.0.0.1');
  await once(probe, 'listening');
  const { port } = probe.address();
  probe.close();
  await once(probe, 'close');
  return port;
};
const writeJson = (file, data) => fs.writeFileSync(file, JSON.stringify(data, null, 2));

// Zordon in a folder: what the server and the hooks need, at a version.
function copyTo(app, version) {
  for (const part of ['server.mjs', 'locales', 'public', 'plugin']) {
    fs.cpSync(path.join(ROOT, part), path.join(app, part), { recursive: true, filter: (f) => !/\.test\.mjs$|fixtures|fonts/.test(f) });
  }
  setVersion({ app }, version);
}
const setVersion = (l, version) => writeJson(path.join(l.app, 'plugin', '.claude-plugin', 'plugin.json'), { name: 'zordon-cc', version });
// A copy of Zordon and a person: `config` are their settings beside the port, `used` whether Zordon was on before.
async function lab({ version = '0.10.0', config = {}, used = true } = {}) {
  const base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'zordon-cc-turn-on-')));
  const l = { base, app: path.join(base, 'zordon app'), home: path.join(base, 'home'), folder: path.join(base, 'person'), port: await freePort() };
  labs.push(l);
  l.config = path.join(l.folder, 'config.json');
  l.log = path.join(l.folder, 'server.log');
  l.url = `http://localhost:${l.port}`;
  fs.mkdirSync(l.home);
  fs.mkdirSync(l.folder);
  settings(l, config);
  if (used) fs.mkdirSync(path.join(l.folder, 'data'));
  copyTo(l.app, version);
  return l;
}
const settings = (l, config) => writeJson(l.config, { port: l.port, language: 'en', ...config });

const environment = (l, env) => ({ ...process.env, ZORDON_HOME: l.folder, HOME: l.home, USERPROFILE: l.home, CODEX_HOME: undefined,
  CI: undefined, CLAUDE_CODE_REMOTE: undefined, ...env });
// A hook of the copy, from start to end: its exit code, what it prints and what it says on stderr. It leads a group of
// processes of its own, as a program Claude Code can kill whole.
async function run(l, args, { env, plugin = path.join(l.app, 'plugin'), cwd = l.home, input = '{}' } = {}) {
  const child = spawn(process.execPath, [path.join(plugin, 'method', args[0]), ...args.slice(1)], { cwd, detached: true, env: environment(l, env) });
  let out = '', errors = '';
  child.stdout.on('data', (c) => { out += c; });
  child.stderr.on('data', (c) => { errors += c; });
  child.stdin.on('error', () => {});
  child.stdin.end(input);
  const [code] = await once(child, 'close');
  return { code, out, errors, group: child.pid };
}
// The hook that turns Zordon on: what it answers, or null when it says nothing.
async function turnOn(l, options) {
  const { code, out, errors } = await run(l, ['turn-on.mjs'], options);
  assert.deepEqual([code, errors], [0, '']);
  return out ? JSON.parse(out) : null;
}
// It said this sentence, to the person and to Claude, who alone is told how to stop it.
function said(answer, text) {
  assert.equal(answer?.systemMessage, text);
  assert.deepEqual(Object.keys(answer.hookSpecificOutput), ['hookEventName', 'additionalContext']);
  assert.equal(answer.hookSpecificOutput.hookEventName, 'SessionStart');
  const { additionalContext } = answer.hookSpecificOutput;
  assert.ok(additionalContext.endsWith(text) && additionalContext.includes('"autoStart": false') && !text.includes('autoStart'), additionalContext);
}
// The Zordon that is on at the port of a copy: its version and its process.
async function on(l, port = l.port) {
  const who = await whoAnswers(port);
  assert.equal(who.is, 'zordon');
  assert.equal(who.data, dataPrint(l.folder));
  if (POSIX) assert.deepEqual(serversOf(l), [runningPid(l.folder)], 'more than one server, or not the one running.json names');
  return { version: who.version, pid: runningPid(l.folder) };
}
const off = async (l) => assert.deepEqual([(await whoAnswers(l.port)).is, POSIX ? serversOf(l) : []], ['nobody', []]);

// A program on a port, in this process.
async function program(server, port = 0) {
  const sockets = new Set();
  server.on('connection', (s) => { sockets.add(s); s.on('error', () => {}).on('close', () => sockets.delete(s)); });
  server.listen(port, '127.0.0.1');
  await once(server, 'listening');
  const p = { port: server.address().port, close: () => { server.close(); for (const s of sockets) s.destroy(); } };
  programs.push(p);
  return p;
}
const hello = () => http.createServer((_, res) => res.end('Hello'));

// ---------- where Zordon is ----------

test('Zordon is the folder above a plugin read in place, and the marketplace of a plugin that is a copy; without server.mjs, or with another name, the plugin is alone', async () => {
  const l = await lab({ version: '1.2.3' }), plugins = path.join(l.base, 'plugins');
  assert.deepEqual(zordonFolder(path.join(l.app, 'plugin')), { folder: l.app, version: '1.2.3' });
  const copy = path.join(plugins, 'cache', 'shop', 'zordon-cc', '1.2.2'), whole = path.join(plugins, 'marketplaces', 'shop');
  fs.cpSync(path.join(l.app, 'plugin'), copy, { recursive: true });
  assert.equal(zordonFolder(copy), null);
  copyTo(whole, '1.2.4');
  assert.deepEqual(zordonFolder(copy), { folder: whole, version: '1.2.4' });
  // The same folders with no cache/ above are not a copy of Claude Code's.
  const elsewhere = path.join(plugins, 'mine', 'shop', 'zordon-cc', '1.2.2');
  fs.cpSync(copy, elsewhere, { recursive: true });
  assert.equal(zordonFolder(elsewhere), null);
  writeJson(path.join(whole, 'plugin', '.claude-plugin', 'plugin.json'), { name: 'another', version: '1.2.4' });
  assert.equal(zordonFolder(copy), null);
  setVersion({ app: whole }, '1.2.4');
  fs.rmSync(path.join(whole, 'server.mjs'));
  assert.equal(zordonFolder(copy), null);

  // The hooks of a plugin alone do nothing and say nothing.
  for (const hook of ['turn-on.mjs', 'brief.mjs']) {
    const { code, out, errors } = await run(l, [hook], { plugin: copy });
    assert.deepEqual([code, out, errors], [0, '', '']);
  }
  await off(l);
  // From the copy, the Zordon of the marketplace is turned on.
  copyTo(whole, '1.2.4');
  assert.equal(await turnOn(l, { plugin: copy }), null);
  assert.equal((await whoAnswers(l.port)).version, '1.2.4');
  await kill(runningPid(l.folder));
});

// ---------- turning it on ----------

test('the first time Zordon turns on and Claude is told what to say, in each language of the page; the next times nothing is said', async () => {
  const l = await lab({ used: false });
  fs.rmSync(l.folder, { recursive: true });
  // No folder, so no settings that name a port: in this copy the port of who has none is the test's own.
  const home = path.join(l.app, 'plugin', 'method', 'home.mjs'), text = fs.readFileSync(home, 'utf8');
  assert.equal(text.split('= 4747;').length, 2);
  fs.writeFileSync(home, text.replace('= 4747;', `= ${l.port};`));
  const answer = await turnOn(l);
  assert.deepEqual(Object.keys(answer), ['hookSpecificOutput']);
  const { hookEventName, additionalContext } = answer.hookSpecificOutput;
  assert.equal(hookEventName, 'SessionStart');
  for (const language of ['en', 'it']) assert.ok(additionalContext.includes(`- ${language}: ${say('power.firstTime', { url: l.url }, language)}`), additionalContext);
  const { version, pid } = await on(l);
  assert.equal(version, '0.10.0');
  if (POSIX) assert.equal(fs.statSync(l.folder).mode & 0o777, 0o700);
  assert.ok(fs.readFileSync(l.log, 'utf8').includes(`Zordon: ${l.url}`));
  assert.equal(await turnOn(l), null);
  assert.equal((await on(l)).pid, pid);
  await kill(pid);
  assert.equal(await turnOn(l), null);
  assert.notEqual((await on(l)).pid, pid);
});

test('settings alone, as a trial writes for its port, are not a Zordon already used: the first time is said', async () => {
  const l = await lab({ used: false });
  assert.ok((await turnOn(l)).hookSpecificOutput.additionalContext.includes(l.url));
});

test('Zordon stays on when the whole group of the hook that turned it on is killed', { skip: !POSIX }, async () => {
  const l = await lab(), { group } = await run(l, ['turn-on.mjs']);
  try { process.kill(-group, 'SIGKILL'); } catch (e) { assert.equal(e.code, 'ESRCH'); }
  await sleep(200);
  await on(l);
});

test('one as new as its folder or newer is left alone, an older one is replaced, number by number: 0.9.0 comes before 0.10.0', async () => {
  const l = await lab({ version: '0.9.0' });
  assert.equal(await turnOn(l), null);
  const before = await on(l);
  assert.equal(before.version, '0.9.0');
  setVersion(l, '0.10.0');
  assert.equal(await turnOn(l), null);
  const after = await on(l);
  assert.equal(after.version, '0.10.0');
  assert.notEqual(after.pid, before.pid);
  for (const version of ['0.10.0', '0.9.0', '0.9.11']) {
    setVersion(l, version);
    assert.equal(await turnOn(l), null);
    assert.deepEqual(await on(l), after);
  }
});

test('with the port changed while Zordon runs, one server is left, on the new port; a newer one stays where it is', async () => {
  const l = await lab(), before = l.port;
  await turnOn(l);
  const { pid } = await on(l);
  l.port = await freePort();
  settings(l, {});
  setVersion(l, '0.9.0');
  assert.equal(await turnOn(l), null);
  assert.equal((await on(l, before)).pid, pid);
  setVersion(l, '0.10.0');
  assert.equal(await turnOn(l), null);
  assert.notEqual((await on(l)).pid, pid);
  assert.equal((await whoAnswers(before)).is, 'nobody');
});

test('with the port changed to a taken one, the Zordon that is on stays where it is, and says so', { timeout: 60000 }, async () => {
  const l = await lab(), url = l.url;
  await turnOn(l);
  const running = await on(l), before = l.port;
  for (const [version, other] of [['0.10.0', hello()], ['0.11.0', hello()], ['0.11.0', net.createServer(() => {})]]) {
    l.port = (await program(other)).port;
    settings(l, {});
    setVersion(l, version);
    said(await turnOn(l), say('power.staysThere', { url, port: l.port, file: l.config }));
    assert.deepEqual(await on(l, before), running);
  }
});

// A module Node loads before the hook and the server, in which the first port each asks for is refused with this error;
// with `always`, the later ones too.
function refusedPort(l, code, always) {
  const module = path.join(l.base, 'refused-port.mjs');
  fs.writeFileSync(module, `import net from 'node:net';
const { listen } = net.Server.prototype;
let refused = false;
net.Server.prototype.listen = function (...args) {
  if (refused && !${always}) return listen.apply(this, args);
  refused = true;
  process.nextTick(() => this.emit('error', Object.assign(new Error('listen ${code}'), { code: '${code}' })));
  return this;
};
`);
  return { NODE_OPTIONS: `--import=${pathToFileURL(module).href}` };
}
test('with the port changed to one the system refuses, the Zordon that is on stays where it is, and says so; one taken only for a moment is asked for again', async () => {
  const l = await lab(), { url, port: before } = l;
  await turnOn(l);
  const running = await on(l);
  l.port = await freePort();
  settings(l, {});
  said(await turnOn(l, { env: refusedPort(l, 'EACCES', true) }), say('power.portRefused', { url, port: l.port, file: l.config }));
  assert.deepEqual(await on(l, before), running);
  assert.equal(await turnOn(l, { env: refusedPort(l, 'EADDRINUSE', false) }), null);
  assert.notEqual((await on(l)).pid, running.pid);
  assert.equal((await whoAnswers(before)).is, 'nobody');
});

test('two conversations at once after the port was changed leave one server, on the new port, and say nothing', { timeout: 60000 }, async () => {
  for (let round = 0; round < 5; round += 1) {
    const l = await lab(), before = l.port;
    await turnOn(l);
    l.port = await freePort();
    settings(l, {});
    assert.deepEqual(await Promise.all([turnOn(l), turnOn(l)]), [null, null]);
    await gone(l, 1);
    const { pid } = await on(l);
    assert.equal((await whoAnswers(before)).is, 'nobody');
    await kill(pid);
  }
});

test('with settings that cannot be used, a Zordon that is on is left alone, also when it is older, and it says where it is and which file to put right', async () => {
  const l = await lab({ config: { language: 'it' } });
  await turnOn(l);
  const running = await on(l);
  setVersion(l, '0.11.0');
  const text = (language) => say('power.badSettings', { url: l.url, file: l.config }, language);
  fs.writeFileSync(l.config, `{ "port": ${l.port}, }`);
  said(await turnOn(l), text('en'));
  settings(l, { port: 70000, language: 'it' });
  said(await turnOn(l), text('it'));
  assert.deepEqual(await on(l), running);
});

test('a port taken by another program, by one that never answers or by a Zordon on other data is said, and nothing is stopped or started', { timeout: 60000 }, async () => {
  const other = await lab({ version: '0.1.0' });
  await turnOn(other);
  const running = await on(other);
  for (const { port } of [await program(hello()), await program(net.createServer(() => {})), other]) {
    const l = await lab({ config: { port, language: 'it' }, used: false });
    said(await turnOn(l), say('power.portTaken', { settings: 'saved', port, file: l.config }, 'it'));
    assert.deepEqual([fs.readdirSync(l.folder), POSIX ? serversOf(l) : []], [['config.json'], []]);
  }
  assert.deepEqual(await on(other), running);
});

test('a Zordon that is on and does not answer is not taken for another program, on the port of the settings or on another one: it says so, starts nothing and never says to change the port', { skip: !POSIX, timeout: 60000 }, async () => {
  const l = await lab(), { url, port: before } = l;
  await turnOn(l);
  const running = await on(l);
  process.kill(running.pid, 'SIGSTOP');
  try {
    said(await turnOn(l), say('power.silent', { url }));
    l.port = await freePort();
    settings(l, {});
    said(await turnOn(l), say('power.silent', { url }));
    assert.deepEqual(serversOf(l), [running.pid]);
  } finally { process.kill(running.pid, 'SIGCONT'); }
  assert.deepEqual(await on(l, before), running);
});

test('a port that never answers is another program\'s when running.json names it for a Zordon that is gone', async () => {
  const { port } = await program(net.createServer(() => {})), l = await lab({ config: { port } }), file = path.join(l.folder, 'running.json');
  writeJson(file, { port, pid: spawnSync(process.execPath, ['-e', '']).pid });
  said(await turnOn(l), say('power.portTaken', { settings: 'saved', port, file: l.config }));
  fs.rmSync(file); // that number can be another program's by the time the servers of the tests are ended
});

test('a server that finds its port with a Zordon still starting, which does not answer yet, is not a start that failed', { skip: !POSIX, timeout: 60000 }, async () => {
  const l = await lab();
  // In place of the server: another process takes the port and says nothing, running.json names it, and this one ends.
  fs.writeFileSync(path.join(l.app, 'server.mjs'), `import { spawn } from 'node:child_process';
import fs from 'node:fs';
const other = spawn(process.execPath, ['-e', 'require("net").createServer(() => {}).listen(${l.port}, "127.0.0.1", () => console.log("on"))', 'server.mjs'], { detached: true, stdio: ['ignore', 'pipe', 'ignore'] });
fs.writeFileSync(${JSON.stringify(path.join(l.folder, 'running.json'))}, JSON.stringify({ port: ${l.port}, pid: other.pid }));
other.stdout.once('data', () => { console.error('Zordon does not answer.'); process.exit(1); });
`);
  said(await turnOn(l), say('power.silent', { url: l.url }));
});

test('a Zordon whose files are gone is replaced by the one of the folder, at the same version too; a newer one is left alone', async () => {
  const l = await lab();
  await turnOn(l);
  const { pid } = await on(l), moved = path.join(l.base, 'moved');
  fs.renameSync(l.app, moved);
  l.app = moved;
  setVersion(l, '0.9.0');
  assert.equal(await turnOn(l), null);
  assert.equal(runningPid(l.folder), pid);
  setVersion(l, '0.10.0');
  assert.equal(await turnOn(l), null);
  assert.notEqual((await on(l)).pid, pid);
  if (POSIX) assert.equal(serversIn(l.base).length, 1);
  assert.equal((await fetch(l.url)).status, 200);
});

test('a Zordon that is turning off is waited for, and not asked again: then Zordon is turned on, also where the settings name another port by now', { timeout: 60000 }, async () => {
  await Promise.all(['stays', 'moves', 'has nowhere to go'].map(async (port) => {
    const l = await lab(), before = l.port;
    await turnOn(l);
    const { pid } = await on(l), { version, data } = await whoAnswers(before);
    // A request whose body never ends keeps the stop waiting for as long as a stop can take.
    const held = net.connect(before, '127.0.0.1').on('error', () => {});
    held.write(`POST /api/settings HTTP/1.1\r\nHost: localhost:${before}\r\nContent-Type: application/json\r\nContent-Length: 9\r\n\r\n{`);
    await sleep(200);
    fetch(`http://127.0.0.1:${before}/api/stop`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ version, data }) }).catch(() => {});
    let stopping = false;
    for (let i = 0; !stopping && i < 100; i += 1) ({ stopping } = await whoAnswers(before));
    assert.equal(stopping, true, 'it does not say that it is turning off');
    if (port !== 'stays') l.port = port === 'moves' ? await freePort() : (await program(hello())).port;
    settings(l, {});
    const answer = await turnOn(l);
    held.destroy();
    if (port === 'has nowhere to go') {
      said(answer, say('power.portTaken', { settings: 'saved', port: l.port, file: l.config }));
      assert.equal((await whoAnswers(before)).is, 'nobody');
    } else {
      assert.equal(answer, null);
      assert.notEqual((await on(l)).pid, pid);
    }
  }));
});

test('with no settings yet, a taken port says which file to make', async () => {
  const l = await lab({ used: false }), { port } = await program(hello());
  fs.rmSync(l.folder, { recursive: true });
  const home = path.join(l.app, 'plugin', 'method', 'home.mjs'), text = fs.readFileSync(home, 'utf8');
  fs.writeFileSync(home, text.replace('= 4747;', `= ${port};`));
  said(await turnOn(l), say('power.portTaken', { settings: 'none', port, file: l.config }));
  assert.equal(fs.existsSync(l.folder), false);
});

test('a Zordon from before it could say its version is to be closed by hand: it says so, and never to change the port', async () => {
  const page = fs.readFileSync(path.join(ROOT, 'public', 'index.html'));
  const { port } = await program(http.createServer((req, res) => (req.url === '/' ? res.end(page) : res.writeHead(404).end('{}'))));
  const l = await lab({ config: { port } });
  said(await turnOn(l), say('power.oldZordon', { port }));
});

test('an older one that does not turn off in time stays, and nothing is started', { timeout: 60000 }, async () => {
  const l = await lab(), asked = [];
  const answer = { name: 'zordon-cc', version: '0.9.0', data: dataPrint(l.folder), pid: 1234 };
  const { port } = await program(http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => { body += c; }).on('end', () => {
      if (req.method === 'POST') asked.push([req.url, req.headers['content-type'], JSON.parse(body)]);
      else res.end(JSON.stringify(answer));
    });
  }));
  settings(l, { port });
  said(await turnOn(l), say('power.notStopped', { version: '0.9.0' }));
  assert.deepEqual(asked, [['/api/stop', 'application/json', { version: '0.9.0', data: answer.data, pid: 1234 }]]);
  if (POSIX) assert.deepEqual(serversOf(l), []);
});

test('an older one whose place another conversation has already given to the new one is not waited for any more', async () => {
  const l = await lab(), answer = { name: 'zordon-cc', version: '0.10.0', data: dataPrint(l.folder), pid: 1234, whole: false };
  // Asked to stop, it answers at once as the next one, with no moment in which the port is free.
  const { port } = await program(http.createServer((req, res) => {
    if (req.method === 'POST') Object.assign(answer, { pid: 1235, whole: true });
    req.resume().on('end', () => res.end(JSON.stringify(answer)));
  }));
  settings(l, { port });
  assert.equal(await turnOn(l), null);
  assert.equal(answer.pid, 1235);
});

test('two conversations at once leave one server, from off and after an update, and the first time is said by one alone', { timeout: 120000 }, async () => {
  for (let round = 0; round < 5; round += 1) {
    const l = await lab({ version: '0.9.0', used: false });
    const first = await Promise.all([turnOn(l), turnOn(l)]);
    assert.deepEqual(first.filter(Boolean).map((a) => Object.keys(a)), [['hookSpecificOutput']]);
    await gone(l, 1);
    const before = await on(l);
    setVersion(l, '0.10.0');
    assert.deepEqual(await Promise.all([turnOn(l), turnOn(l)]), [null, null]);
    await gone(l, 1);
    const after = await on(l);
    assert.deepEqual([after.version, after.pid === before.pid], ['0.10.0', false]);
    await kill(after.pid);
  }
});
// Waits until no more than `left` servers of a copy are on: the one that finds the port taken takes a moment to end.
async function gone(l, left) {
  for (let i = 0; POSIX && serversOf(l).length > left && i < 100; i += 1) await sleep(50);
}

test('a Zordon that ends while it is asked is nobody, and not another program on the port', async () => {
  // Which error comes depends on the moment: under load a dropped connection gave EPIPE too, which no test can bring at
  // will. The broken answer stands for it, as another error than that of the first.
  for (const last of [(s) => s.resetAndDestroy(), (s) => s.end('bye\r\n\r\n')]) {
    const server = net.createServer((s) => { server.close(); last(s); });
    const { port } = await program(server);
    assert.deepEqual(await whoAnswers(port), { is: 'nobody' });
  }
});

// ---------- a start that fails ----------

test('a start that fails says why in the words of the server: settings that cannot be read, a port that cannot be used, data of another version', async () => {
  const l = await lab({ used: false });
  // What an earlier start wrote is not this one's reason.
  fs.writeFileSync(l.log, 'An old reason.\nNode.js v24.0.0\n');
  fs.writeFileSync(l.config, '{\n  "port": \n');
  let answer = await turnOn(l);
  const [before, after] = serverSays('log.configUnreadable', { file: l.config, problem: '|' }).split('|');
  assert.ok(answer.systemMessage.startsWith(`Zordon did not turn on. ${before}`) && answer.systemMessage.endsWith(after), answer.systemMessage);
  assert.ok(!answer.systemMessage.includes('\n'));
  said(answer, answer.systemMessage);

  settings(l, { port: 'zordon', language: 'it' });
  answer = await turnOn(l);
  said(answer, say('power.failed', { reason: serverSays('log.portWrong', { file: l.config, port: '"zordon"' }, 'it') }, 'it'));

  settings(l, {});
  fs.mkdirSync(path.join(l.folder, 'data'));
  const state = path.join(l.folder, 'data', 'state.json');
  writeJson(state, { version: 99 });
  said(await turnOn(l), say('power.failed', { reason: serverSays('log.foreignData', { file: state }) }));
  await off(l);
});

test('a start that ends with an error of Node says the line that names it and where the rest is; one that writes nothing, how it ended', async () => {
  const l = await lab(), server = path.join(l.app, 'server.mjs');
  for (const [code, line] of [['throw new Error("the disk is gone\\nand more");', 'Error: the disk is gone'], ['const a = ;', "SyntaxError: Unexpected token ';'"],
    ['process.exit(3);', 'exit 3']]) {
    fs.writeFileSync(server, code);
    said(await turnOn(l), say('power.nodeError', { line, log: l.log }));
  }
});

test('a start that does not answer in time says where to look; the first time of all, Claude gets the words of the first time too, from one conversation alone', { timeout: 60000 }, async () => {
  const slow = 'setInterval(() => {}, 1000);';
  // Zordon used before, never used, and never used with another conversation's server already named in running.json.
  const another = (l) => `import fs from 'node:fs';
fs.writeFileSync(${JSON.stringify(path.join(l.folder, 'running.json'))}, '{"port":${l.port},"pid":${2 ** 30}}');
`;
  await Promise.all([[true, false], [false, true], [false, false, another]].map(async ([used, first, before]) => {
    const l = await lab({ used });
    fs.writeFileSync(path.join(l.app, 'server.mjs'), (before?.(l) ?? '') + slow);
    const answer = await turnOn(l), { additionalContext } = answer.hookSpecificOutput;
    said(answer, say('power.slow', { url: l.url, log: l.log }));
    for (const language of ['en', 'it']) assert.equal(additionalContext.includes(say('power.firstTime', { url: l.url }, language)), first, additionalContext);
  }));
});

test('a folder that is not whole, or that cannot be made, is said', async () => {
  const l = await lab(), file = path.join(l.base, 'a file');
  fs.writeFileSync(file, '');
  said(await turnOn(l, { env: { ZORDON_HOME: 'person' } }), say('power.homeNotWhole', { folder: 'person' }));
  assert.equal(fs.existsSync(path.join(l.home, 'person')), false);
  // A person's folder that would be inside a file has no settings to name a port: the copy names the test's own.
  const home = path.join(l.app, 'plugin', 'method', 'home.mjs'), text = fs.readFileSync(home, 'utf8');
  fs.writeFileSync(home, text.replace('= 4747;', `= ${l.port};`));
  const { systemMessage } = await turnOn(l, { env: { ZORDON_HOME: path.join(file, 'person') } });
  assert.match(systemMessage, /^Zordon did not turn on\. .*(ENOTDIR|ENOENT|EEXIST)/);
  await off(l);
});

test('the log goes on from one start to the next, and begins again once past 1 MB', async () => {
  const l = await lab();
  fs.writeFileSync(l.log, 'before\n');
  await turnOn(l);
  assert.equal(fs.readFileSync(l.log, 'utf8'), `before\nZordon: ${l.url}\n`);
  await kill((await on(l)).pid);
  fs.writeFileSync(l.log, 'x'.repeat(1024 * 1024 + 1));
  await turnOn(l);
  assert.equal(fs.readFileSync(l.log, 'utf8'), `Zordon: ${l.url}\n`);
});

// ---------- when it does nothing ----------

test('with autoStart off, in a cloud session and on a build machine nothing is turned on, replaced or said', async () => {
  const l = await lab({ config: { autoStart: false } });
  assert.equal(await turnOn(l), null);
  await off(l);
  settings(l, {});
  for (const env of [{ CLAUDE_CODE_REMOTE: 'true' }, { CI: 'true' }, { CI: '1' }]) {
    assert.equal(await turnOn(l, { env }), null);
    await off(l);
  }
  assert.equal(await turnOn(l, { env: { CI: 'false' } }), null);
  const running = await on(l);
  settings(l, { autoStart: false });
  setVersion(l, '0.11.0');
  assert.equal(await turnOn(l), null);
  assert.deepEqual(await on(l), running);
});

test('with an older Node it says which one it needs, and stops and starts nothing; a Zordon that is on and new enough is left in peace', async () => {
  const l = await lab(), module = path.join(l.base, 'older-node.mjs');
  fs.writeFileSync(module, "Object.defineProperty(process, 'versions', { value: { ...process.versions, node: '20.11.1' } });");
  const env = { NODE_OPTIONS: `--import=${pathToFileURL(module).href}` }, text = say('power.oldNode', { min: 24, version: '20.11.1' });
  said(await turnOn(l, { env }), text);
  await off(l);
  await turnOn(l);
  const running = await on(l);
  assert.equal(await turnOn(l, { env }), null);
  setVersion(l, '0.11.0');
  said(await turnOn(l, { env }), text);
  assert.deepEqual(await on(l), running);
});

test('Zordon is turned on at every start of a conversation but a compaction, and the brief comes at every one', () => {
  const { SessionStart } = JSON.parse(fs.readFileSync(path.join(HERE, '..', 'hooks', 'hooks.json'), 'utf8')).hooks;
  const matchers = (file) => SessionStart.filter((g) => g.hooks.some((h) => h.args[0].endsWith(`/${file}`))).map((g) => g.matcher);
  assert.deepEqual([matchers('turn-on.mjs'), matchers('brief.mjs')], [['startup|resume|clear|fork'], [undefined]]);
});

// ---------- by hand ----------

test('start.command turns Zordon on whatever autoStart says, opens the page where it is and says that its window can be closed', { skip: process.platform !== 'darwin' }, async () => {
  const l = await lab({ config: { autoStart: false, language: 'it' } }), bin = path.join(l.base, 'bin'), opened = path.join(l.base, 'opened');
  fs.mkdirSync(bin);
  // In place of the `open` of macOS, one that only writes down what it is given.
  fs.writeFileSync(path.join(bin, 'open'), `#!/bin/sh\necho "$@" >> '${opened}'\n`, { mode: 0o755 });
  fs.copyFileSync(path.join(ROOT, 'start.command'), path.join(l.app, 'start.command'));
  const env = environment(l, { PATH: [bin, path.dirname(process.execPath), process.env.PATH].join(path.delimiter), CI: 'true' });
  const click = () => spawnSync('/bin/zsh', [path.join(l.app, 'start.command')], { cwd: l.home, env, encoding: 'utf8' });
  const before = l.url;
  for (let i = 0; i < 2; i += 1) {
    const r = click();
    assert.deepEqual([r.status, r.stdout, r.stderr], [0, say('power.isOn', { url: before }, 'it') + '\n', '']);
  }
  const { pid } = await on(l);
  assert.equal(fs.readFileSync(opened, 'utf8'), `${before}\n${before}\n`);
  // On at another port and newer than this folder: the page opens there.
  settings(l, { port: await freePort() });
  setVersion(l, '0.9.0');
  assert.equal(click().stdout, say('power.isOn', { url: before }) + '\n');
  await kill(pid);
  fs.writeFileSync(path.join(l.app, 'server.mjs'), 'process.exit(3);');
  const failed = click();
  assert.deepEqual([failed.status, failed.stdout, failed.stderr], [1, '', say('power.nodeError', { line: 'exit 3', log: l.log }) + '\n']);
  assert.equal(fs.readFileSync(opened, 'utf8').split('\n').length, 4);
});

// ---------- the brief ----------

test('the brief comes with Zordon off, in a followed project alone; with settings that cannot be read, or no person\'s folder, it says nothing and makes nothing', async () => {
  const l = await lab(), project = path.join(l.base, 'shop');
  fs.mkdirSync(project);
  settings(l, { projects: [{ id: 'shop', name: 'Shop', path: project, plans: 'plans/plan-*.md', areas: [] }] });
  const brief = async (cwd) => {
    const { code, out, errors } = await run(l, ['brief.mjs'], { cwd: l.home, input: JSON.stringify({ hook_event_name: 'SessionStart', source: 'compact', cwd }) });
    assert.deepEqual([code, errors], [0, '']);
    return out;
  };
  const answer = JSON.parse(await brief(project));
  assert.match(answer.systemMessage, /^Zordon, Shop\./);
  assert.equal(answer.hookSpecificOutput.hookEventName, 'SessionStart');
  assert.equal(await brief(l.home), '');
  await off(l);
  fs.writeFileSync(l.config, '{');
  assert.equal(await brief(project), '');
  fs.rmSync(l.folder, { recursive: true });
  assert.equal(await brief(project), '');
  assert.equal(fs.existsSync(l.folder), false);
});
