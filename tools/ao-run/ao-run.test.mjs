import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import {
  buildEvent,
  isLoopbackHost,
  mapOpenCodeLine,
  parseArgs,
  postEvent,
  readServerInfo,
} from './lib.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const cliPath = path.join(here, 'ao-run.mjs');

test('parseArgs: defaults', () => {
  const opts = parseArgs(['--', 'node', '-e', 'console.log(1)']);
  assert.equal(opts.source, 'custom');
  assert.equal(opts.label, null);
  assert.equal(opts.cwd, null);
  assert.equal(opts.dryRun, false);
  assert.equal(opts.command, 'node');
  assert.deepEqual(opts.args, ['-e', 'console.log(1)']);
  assert.match(opts.serverJson, /\.pixel-agents[\\/]server\.json$/);
});

test('parseArgs: all flags before --', () => {
  const opts = parseArgs([
    '--source',
    'opencode',
    '--label',
    'game-coder',
    '--cwd',
    'C:\\work',
    '--server-json',
    'C:\\tmp\\s.json',
    '--dry-run',
    '--',
    'opencode.exe',
    'run',
    '--model',
    'x',
  ]);
  assert.equal(opts.source, 'opencode');
  assert.equal(opts.label, 'game-coder');
  assert.equal(opts.cwd, 'C:\\work');
  assert.equal(opts.serverJson, 'C:\\tmp\\s.json');
  assert.equal(opts.dryRun, true);
  assert.equal(opts.command, 'opencode.exe');
  assert.deepEqual(opts.args, ['run', '--model', 'x']);
});

test('parseArgs: flags after -- belong to the command', () => {
  const opts = parseArgs(['--source', 'agy', '--', 'agy', '--print', '--dry-run']);
  assert.equal(opts.source, 'agy');
  assert.equal(opts.dryRun, false);
  assert.equal(opts.command, 'agy');
  assert.deepEqual(opts.args, ['--print', '--dry-run']);
});

test('parseArgs: unknown option throws', () => {
  assert.throws(() => parseArgs(['--nope', '--', 'ls']), /unknown option --nope/);
});

test('mapOpenCodeLine: step_start emits session_start then tool_start', () => {
  const state = { source: 'opencode', label: 'w', cwd: 'C:\\p' };
  const events = mapOpenCodeLine(
    { type: 'step_start', sessionID: 'ses_1', part: { id: 'prt_step1' } },
    state,
  );
  assert.equal(events.length, 2);
  assert.equal(events[0].v, 1);
  assert.equal(events[0].event, 'session_start');
  assert.equal(events[0].session_id, 'ses_1');
  assert.equal(events[0].source, 'opencode');
  assert.equal(events[0].cwd, 'C:\\p');
  assert.equal(events[1].event, 'tool_start');
  assert.deepEqual(events[1].tool, { id: 'prt_step1', name: 'Thinking' });
  assert.equal(state.sessionId, 'ses_1');
  assert.equal(state.sessionStarted, true);
  assert.equal(state.stepId, 'prt_step1');
});

test('mapOpenCodeLine: session_start only once', () => {
  const state = { source: 'opencode' };
  mapOpenCodeLine({ type: 'step_start', sessionID: 'ses_1', part: { id: 'a' } }, state);
  const again = mapOpenCodeLine({ type: 'step_start', sessionID: 'ses_1', part: { id: 'b' } }, state);
  assert.equal(again.length, 1);
  assert.equal(again[0].event, 'tool_start');
});

test('mapOpenCodeLine: step_finish emits tool_end', () => {
  const state = { source: 'opencode', sessionId: 'ses_1', sessionStarted: true, stepId: 'prt_step1' };
  const events = mapOpenCodeLine(
    { type: 'step_finish', sessionID: 'ses_1', part: { id: 'prt_step1' } },
    state,
  );
  assert.equal(events.length, 1);
  assert.equal(events[0].event, 'tool_end');
  assert.deepEqual(events[0].tool, { id: 'prt_step1' });
  assert.equal(state.stepId, null);
});

test('mapOpenCodeLine: completed tool_use emits tool_start + tool_end', () => {
  const state = { source: 'opencode', sessionId: 'ses_1', sessionStarted: true };
  const events = mapOpenCodeLine(
    {
      type: 'tool_use',
      sessionID: 'ses_1',
      part: {
        callID: 'call_1',
        tool: 'read',
        state: { status: 'completed', input: { filePath: 'src/a.ts' } },
      },
    },
    state,
  );
  assert.equal(events.length, 2);
  assert.equal(events[0].event, 'tool_start');
  assert.deepEqual(events[0].tool, {
    id: 'call_1',
    name: 'read',
    input: { filePath: 'src/a.ts' },
  });
  assert.equal(events[1].event, 'tool_end');
  assert.deepEqual(events[1].tool, { id: 'call_1' });
});

test('mapOpenCodeLine: running tool_use is ignored', () => {
  const state = { source: 'opencode', sessionId: 'ses_1', sessionStarted: true };
  const events = mapOpenCodeLine(
    { type: 'tool_use', sessionID: 'ses_1', part: { callID: 'c', tool: 'read', state: { status: 'running' } } },
    state,
  );
  assert.deepEqual(events, []);
});

test('mapOpenCodeLine: unknown line is ignored', () => {
  const state = { source: 'opencode', sessionId: 'ses_1', sessionStarted: true };
  assert.deepEqual(mapOpenCodeLine({ type: 'mystery', sessionID: 'ses_1' }, state), []);
  assert.deepEqual(mapOpenCodeLine(null, state), []);
  assert.deepEqual(mapOpenCodeLine('text', state), []);
  assert.deepEqual(mapOpenCodeLine({ type: 'text', sessionID: 'ses_1', part: { text: 'hi' } }, state), []);
});

test('buildEvent: rejects invalid bodies', () => {
  assert.equal(buildEvent({ event: 'nope', session_id: 's' }), null);
  assert.equal(buildEvent({ event: 'turn_end', session_id: '' }), null);
  assert.equal(buildEvent({ event: 'turn_end', session_id: 'x'.repeat(201) }), null);
  assert.equal(buildEvent({ event: 'tool_start', session_id: 's', tool: { name: 'x' } }), null);
  assert.deepEqual(buildEvent({ event: 'session_end', session_id: 's', reason: 'exit 0' }), {
    v: 1,
    event: 'session_end',
    session_id: 's',
    reason: 'exit 0',
  });
});

test('isLoopbackHost', () => {
  assert.equal(isLoopbackHost('127.0.0.1'), true);
  assert.equal(isLoopbackHost('localhost'), true);
  assert.equal(isLoopbackHost('LOCALHOST'), true);
  assert.equal(isLoopbackHost('::1'), true);
  assert.equal(isLoopbackHost('[::1]'), true);
  assert.equal(isLoopbackHost('127.1.2.3'), true);
  assert.equal(isLoopbackHost('example.com'), false);
  assert.equal(isLoopbackHost('10.0.0.1'), false);
  assert.equal(isLoopbackHost('0.0.0.0'), false);
  assert.equal(isLoopbackHost(''), false);
  assert.equal(isLoopbackHost(null), false);
});

test('readServerInfo: missing file returns null', () => {
  assert.equal(readServerInfo(path.join(here, 'does-not-exist.json')), null);
});

test('postEvent: swallows a throwing fetch', async () => {
  const throwing = async () => {
    throw new Error('boom');
  };
  const result = await postEvent({ port: 1234, authToken: 'secret' }, { v: 1, event: 'turn_end' }, throwing);
  assert.equal(result, false);

  const syncThrow = () => {
    throw new Error('sync boom');
  };
  assert.equal(await postEvent({ port: 1234 }, { v: 1, event: 'turn_end' }, syncThrow), false);
});

test('postEvent: only posts to loopback with a valid port', async () => {
  const calls = [];
  const fake = async (url) => {
    calls.push(url);
    return { ok: true };
  };
  assert.equal(await postEvent({ port: 4321, authToken: 't' }, { v: 1, event: 'turn_end' }, fake), true);
  assert.deepEqual(calls, ['http://127.0.0.1:4321/api/hooks/ao']);

  assert.equal(await postEvent({ port: 4321, host: 'evil.example' }, { v: 1 }, fake), false);
  assert.equal(await postEvent({ port: 0 }, { v: 1 }, fake), false);
  assert.equal(await postEvent(null, { v: 1 }, fake), false);
  assert.equal(calls.length, 1);
});

test('end-to-end: --dry-run wraps a command', () => {
  const res = spawnSync(
    process.execPath,
    [cliPath, '--dry-run', '--', process.execPath, '-e', 'console.log(1)'],
    { encoding: 'utf8', timeout: 30000 },
  );

  assert.equal(res.status, 0);
  assert.match(res.stdout, /1/);

  const events = res.stderr
    .split(/\r?\n/)
    .filter((line) => line.trim().startsWith('{'))
    .map((line) => JSON.parse(line));

  const names = events.map((e) => e.event);
  assert.ok(names.includes('session_start'), `stderr: ${res.stderr}`);
  assert.ok(names.includes('session_end'), `stderr: ${res.stderr}`);
  assert.equal(events[0].event, 'session_start');
  assert.equal(events.at(-1).event, 'session_end');
  assert.equal(events.at(-1).reason, 'exit 0');
  assert.equal(events.at(-1).v, 1);
});

test('readServerInfo: reads `token` (what the standalone server writes) and falls back to `authToken`', async () => {
  const fs = await import('node:fs');
  const os = await import('node:os');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ao-run-si-'));
  try {
    const a = path.join(dir, 'a.json');
    fs.writeFileSync(a, JSON.stringify({ port: 7411, pid: 1, token: 'tok-a' }));
    assert.deepEqual(readServerInfo(a), { port: 7411, authToken: 'tok-a' });
    const b = path.join(dir, 'b.json');
    fs.writeFileSync(b, JSON.stringify({ port: 7411, authToken: 'tok-b' }));
    assert.deepEqual(readServerInfo(b), { port: 7411, authToken: 'tok-b' });
    const c = path.join(dir, 'c.json');
    fs.writeFileSync(c, JSON.stringify({ port: 7411 }));
    assert.deepEqual(readServerInfo(c), { port: 7411, authToken: '' });
  } finally {
    fs.rmSync(path.join(dir, 'a.json'), { force: true });
    fs.rmSync(path.join(dir, 'b.json'), { force: true });
    fs.rmSync(path.join(dir, 'c.json'), { force: true });
    fs.rmdirSync(dir);
  }
});
