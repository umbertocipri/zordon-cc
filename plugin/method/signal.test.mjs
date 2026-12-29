// Tests of the signal to Zordon, plugin/method/signal.mjs, run as Claude Code runs it: a Node process with the input of
// the hook as JSON on stdin. A small server of the test stands in for Zordon and keeps what it is sent. The hook never
// prints and always exits 0, so every case looks at what arrived.

import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { performance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const servers = [], folders = [];
after(() => {
  for (const s of servers) { s.closeAllConnections?.(); s.close(); }
  for (const folder of folders) fs.rmSync(folder, { recursive: true, force: true });
});
const opened = (server) => new Promise((resolve) => {
  servers.push(server);
  server.listen(0, '127.0.0.1', () => resolve(server.address().port));
});

// A stand-in for Zordon: what it was sent, each { method, url, type, body }.
async function zordon(status = 200) {
  const got = [];
  const port = await opened(http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => {
      got.push({ method: req.method, url: req.url, type: req.headers['content-type'], body: JSON.parse(body) });
      res.writeHead(status, { 'Content-Type': 'application/json' }).end('{}');
    });
  }));
  return { got, port };
}

// The environment of a person whose settings are `config`, an object, or a text written as it is. Every hook here is given
// one: without it the hook would read the settings of whoever runs the tests, and signal to their Zordon.
function settings(config) {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'zordon-cc-signal-'));
  folders.push(folder);
  fs.writeFileSync(path.join(folder, 'config.json'), typeof config === 'string' ? config : JSON.stringify(config));
  return { ZORDON_HOME: folder };
}
const on = (port) => settings({ port });

// The hook as Claude Code starts it: `input` is the hook's input, or a text sent as it is, or null for a stdin that
// never ends. Checks that it printed nothing and exited 0; gives how long it ran.
function run(input, env, cwd = os.tmpdir()) {
  const start = performance.now();
  const child = spawn(process.execPath, [path.join(HERE, 'signal.mjs')], { cwd, env: { ...process.env, ...env } });
  let printed = '';
  for (const out of [child.stdout, child.stderr]) out.on('data', (c) => { printed += c; });
  child.stdin.on('error', () => {}); // a hook that ends without reading it all
  if (input !== null) child.stdin.end(typeof input === 'string' ? input : JSON.stringify(input));
  return new Promise((resolve) => child.on('close', (code) => {
    assert.deepEqual([code, printed], [0, '']);
    resolve(performance.now() - start);
  }));
}

const SESSION = '0977f5dc-a800-4a31-a1b8-d4c6feb77e67';
// Words that only the conversation holds: the signal never carries them.
const UNIQUE = 'the quiet orchard keeps its ledger';
const common = { session_id: SESSION, transcript_path: `/nowhere/${SESSION}.jsonl`, cwd: '/nowhere', permission_mode: 'default' };
const stop = (extra = {}) => ({ ...common, hook_event_name: 'Stop', stop_hook_active: false, last_assistant_message: UNIQUE,
  background_tasks: [], session_crons: [], ...extra });
const failure = { ...common, hook_event_name: 'StopFailure', error: 'rate_limit', error_details: UNIQUE, last_assistant_message: UNIQUE };
const permission = (extra = {}) => ({ ...common, hook_event_name: 'PermissionRequest', tool_name: 'Bash',
  tool_input: { description: UNIQUE, command: 'ls' }, permission_suggestions: [], ...extra });
const shaOf = (text) => crypto.createHash('sha256').update(text).digest('hex');

test('each event sends its own fields and none of the words of the conversation', async () => {
  const { got, port } = await zordon();
  const task = { id: 't1', type: 'shell', status: 'running', description: UNIQUE, command: UNIQUE };
  const call = shaOf(`{"command":"ls","description":"${UNIQUE}"}`);
  for (const [input, expected] of [
    [stop(), { event: 'stop', background: false }],
    [stop({ background_tasks: [task] }), { event: 'stop', background: true }],
    [stop({ session_crons: [{ id: 'c1', schedule: '0 9 * * *', recurring: true, prompt: UNIQUE }] }), { event: 'stop', background: true }],
    [stop({ background_tasks: undefined, session_crons: undefined }), { event: 'stop', background: null }],
    [stop({ session_crons: undefined }), { event: 'stop', background: null }],
    [failure, { event: 'error' }],
    [permission(), { event: 'permission', tool: 'Bash', agent: '', call }],
    [permission({ agent_id: 'a38a9817fe6a7809d', agent_type: 'Explore' }), { event: 'permission', tool: 'Bash', agent: 'a38a9817fe6a7809d', call }],
  ]) {
    const before = new Date().toISOString();
    await run(input, on(port));
    const [sent, ...more] = got.splice(0);
    assert.deepEqual(more, []);
    const { at, ...rest } = sent.body;
    assert.deepEqual([sent.method, sent.url, sent.type, rest], ['POST', '/api/signal', 'application/json', { session: SESSION, ...expected }]);
    assert.ok(at >= before && at <= new Date().toISOString(), at);
    assert.ok(!JSON.stringify(sent.body).includes(UNIQUE));
  }
});

test('the call is the same whatever the order of the fields of its input, at every depth, and another for another input', async () => {
  const { got, port } = await zordon();
  const question = (options, extra = {}) => ({ questions: [{ question: 'Which?', options, ...extra }] });
  for (const tool_input of [question([{ label: 'A', description: 'a' }, { label: 'B', description: 'b' }], { header: 'H' }),
    { questions: [{ header: 'H', options: [{ description: 'a', label: 'A' }, { description: 'b', label: 'B' }], question: 'Which?' }] },
    question([{ label: 'B', description: 'b' }, { label: 'A', description: 'a' }], { header: 'H' })]) {
    await run(permission({ tool_name: 'AskUserQuestion', tool_input }), on(port));
  }
  const [first, reordered, other] = got.map((x) => x.body.call);
  assert.equal(first, reordered);
  assert.notEqual(first, other); // the order of a list is part of the input
});

test('an event of another kind and the end of a subagent send nothing', async () => {
  const { got, port } = await zordon();
  for (const input of [{ ...stop(), hook_event_name: 'SubagentStop' }, { ...stop(), hook_event_name: undefined }, stop({ agent_id: 'a1' }), { ...failure, agent_id: 'a1' }]) {
    await run(input, on(port));
  }
  assert.deepEqual(got, []);
});

test('the signal goes to the port the settings name, as a number or in digits', async () => {
  const [a, b] = [await zordon(), await zordon()];
  await run(stop(), on(a.port));
  assert.deepEqual([a.got.length, b.got.length], [1, 0]);
  await run(stop(), on(String(b.port)));
  assert.deepEqual([a.got.length, b.got.length], [1, 1]);
});

test('the signal goes where Zordon is on, when it stays at a port the settings no longer name or cannot be read; one that is gone counts for nothing', async () => {
  const there = await zordon(), named = await zordon();
  const gone = spawn(process.execPath, ['-e', '']);
  await new Promise((resolve) => gone.on('exit', resolve));
  const running = (env, saved) => { fs.writeFileSync(path.join(env.ZORDON_HOME, 'running.json'), JSON.stringify(saved)); return env; };
  await run(stop(), running(on(named.port), { port: there.port, pid: process.pid }));
  assert.deepEqual([there.got.length, named.got.length], [1, 0]);
  await run(stop(), running(settings('{'), { port: there.port, pid: process.pid }));
  assert.deepEqual([there.got.length, named.got.length], [2, 0]);
  // With no process, as a Zordon of 0.23 writes it, nothing says that it is still on.
  for (const saved of [{ port: there.port, pid: gone.pid }, { port: there.port }, { pid: process.pid }]) await run(stop(), running(on(named.port), saved));
  assert.deepEqual([there.got.length, named.got.length], [2, 3]);
});

test('Zordon closed or older, settings that cannot be used and an input that cannot be read end in silence', async () => {
  const closed = http.createServer(), port = await opened(closed);
  await new Promise((resolve) => closed.close(resolve));
  await run(stop(), on(port));
  const older = await zordon(404);
  await run(stop(), on(older.port));
  assert.equal(older.got.length, 1);
  const { got, port: open } = await zordon();
  for (const port of [0, 65536, -1, open + 0.5, true, null, [open], '', 'zordon', `${open}/x`, `127.0.0.1:${open}`, `${open}.0`]) await run(stop(), on(port));
  for (const text of ['', `{ "port": ${open}`, `[{ "port": ${open} }]`, 'null', String(open)]) await run(stop(), settings(text));
  const good = on(open);
  // A path that is not whole, from the folder where it would find settings that are right.
  await run(stop(), { ZORDON_HOME: path.basename(good.ZORDON_HOME) }, path.dirname(good.ZORDON_HOME));
  for (const input of ['', 'not json', '[]', 'null', '{"hook_event_name":']) await run(input, good);
  assert.deepEqual(got, []);
});

test('it ends by itself after two seconds when Zordon never answers, or its own input never ends', async () => {
  const silent = await opened(net.createServer(() => {}));
  const times = await Promise.all([run(stop(), on(silent)), run(null, on(silent))]);
  for (const time of times) assert.ok(time >= 1900 && time < 4500, `${Math.round(time)} ms`);
});

test('the plugin runs the signal at the end of an answer, at an error and at a permission request, in the background', () => {
  const { hooks } = JSON.parse(fs.readFileSync(path.join(HERE, '..', 'hooks', 'hooks.json'), 'utf8'));
  const signal = { type: 'command', command: 'node', args: ['${CLAUDE_PLUGIN_ROOT}/method/signal.mjs'], async: true };
  assert.deepEqual(hooks.Stop[0].hooks.slice(1), [signal]);
  // No matcher: every error and every tool.
  assert.deepEqual([hooks.StopFailure, hooks.PermissionRequest], [[{ hooks: [signal] }], [{ hooks: [signal] }]]);
});
