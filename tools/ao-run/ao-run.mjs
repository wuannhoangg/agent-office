#!/usr/bin/env node
// ao-run: run a CLI worker and mirror its progress into the agent-office server.
// Spec: docs/ao/wire-format.md. Zero dependencies.

import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import process from 'node:process';
import readline from 'node:readline';

import {
  buildEvent,
  defaultServerJsonPath,
  mapOpenCodeLine,
  parseArgs,
  postEvent,
  readServerInfo,
} from './lib.mjs';

const USAGE = `usage: node tools/ao-run/ao-run.mjs [options] -- <command> [args...]

options:
  --source opencode|agy|custom   event source (default: custom)
  --label NAME                   human name shown in the office
  --cwd DIR                      working directory of the child
  --server-json PATH             server info (default: ~/.pixel-agents/server.json)
  --dry-run                      print events as JSON lines on stderr, do not POST
`;

const DRAIN_LIMIT_MS = 2000;

function newSessionId() {
  return `ses_${randomUUID().replace(/-/g, '').slice(0, 24)}`;
}

function createSender({ dryRun }, info) {
  let chain = Promise.resolve();
  const pending = new Set();
  const abort = new AbortController();
  let sealed = false;

  // fetch wrapper that also honours the drain deadline abort.
  const timedFetch = (url, init = {}) => {
    const signal = init.signal ? AbortSignal.any([init.signal, abort.signal]) : abort.signal;
    return fetch(url, { ...init, signal });
  };

  return {
    send(body) {
      if (!body || sealed) return;
      if (dryRun) {
        try {
          process.stderr.write(`${JSON.stringify(body)}\n`);
        } catch {
          /* ignore */
        }
        return;
      }
      if (!info) return;
      const job = chain.then(() => (sealed ? false : postEvent(info, body, timedFetch))).catch(() => false);
      chain = job;
      pending.add(job);
      job.then(() => pending.delete(job), () => pending.delete(job));
    },
    async drain() {
      if (pending.size === 0) return;
      let timer;
      const all = Promise.all([...pending]).catch(() => {});
      const timeout = new Promise((resolve) => {
        timer = setTimeout(resolve, DRAIN_LIMIT_MS);
      });
      try {
        const finished = await Promise.race([all.then(() => true), timeout.then(() => false)]);
        if (!finished) {
          // Deadline hit: drop queued events and abort the one in flight.
          sealed = true;
          abort.abort();
          await Promise.race([all, new Promise((resolve) => setTimeout(resolve, 100))]);
        }
      } finally {
        clearTimeout(timer);
        sealed = true;
      }
    },
  };
}

function withFormatJson(command, args) {
  const combined = [command, ...args];
  const runIndex = combined.indexOf('run');
  if (runIndex === -1) return args;
  const hasFormat = combined.some((a) => a === '--format' || a.startsWith('--format='));
  if (hasFormat) return args;
  const next = args.slice();
  next.splice(runIndex, 0, '--format', 'json');
  return next;
}

async function run() {
  let opts;
  try {
    opts = parseArgs(process.argv.slice(2));
  } catch (err) {
    process.stderr.write(`ao-run: ${err.message}\n${USAGE}`);
    return 2;
  }

  if (opts.help) {
    process.stdout.write(USAGE);
    return 0;
  }
  if (!opts.command) {
    process.stderr.write(`ao-run: missing command\n${USAGE}`);
    return 2;
  }

  const info = opts.dryRun ? null : readServerInfo(opts.serverJson || defaultServerJsonPath());
  const sender = createSender(opts, info);
  const cwd = opts.cwd ? path.resolve(opts.cwd) : process.cwd();
  const isOpenCode = opts.source === 'opencode';

  const state = {
    sessionId: '',
    sessionStarted: false,
    stepId: null,
    source: opts.source,
    label: opts.label,
    cwd,
  };

  const command = opts.command;
  let args = opts.args.slice();
  if (isOpenCode) {
    args = withFormatJson(command, args);
  } else {
    state.sessionId = newSessionId();
    state.sessionStarted = true;
    sender.send(
      buildEvent({
        event: 'session_start',
        session_id: state.sessionId,
        source: opts.source,
        label: opts.label,
        cwd,
      }),
    );
    sender.send(
      buildEvent({
        event: 'tool_start',
        session_id: state.sessionId,
        tool: { id: 'run', name: opts.label || 'Working' },
      }),
    );
  }

  const child = spawn(command, args, {
    shell: false,
    windowsHide: true,
    env: process.env,
    cwd,
    stdio: isOpenCode ? ['inherit', 'pipe', 'inherit'] : 'inherit',
  });

  if (isOpenCode && child.stdout) {
    const rl = readline.createInterface({ input: child.stdout, crlfDelay: Infinity });
    rl.on('line', (line) => {
      let parsed;
      let isJson = false;
      try {
        parsed = JSON.parse(line);
        isJson = true;
      } catch {
        isJson = false;
      }

      if (!isJson || !parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        process.stdout.write(`${line}\n`);
        return;
      }

      for (const body of mapOpenCodeLine(parsed, state)) sender.send(body);

      if (parsed.type === 'text' && parsed.part && typeof parsed.part.text === 'string') {
        process.stdout.write(`${parsed.part.text}\n`);
      }
    });
  }

  const result = await new Promise((resolve) => {
    let settled = false;
    child.on('error', (err) => {
      if (settled) return;
      settled = true;
      resolve({ code: 127, signal: null, error: err });
    });
    child.on('close', (code, signal) => {
      if (settled) return;
      settled = true;
      resolve({ code, signal, error: null });
    });
  });

  const exitCode = typeof result.code === 'number' ? result.code : result.error ? 127 : 1;
  const reason = result.signal ? 'killed' : `exit ${exitCode}`;

  if (result.error) {
    process.stderr.write(`ao-run: failed to start ${command}: ${result.error.message}\n`);
  }

  if (isOpenCode) {
    if (!state.sessionStarted || !state.sessionId) {
      state.sessionId = state.sessionId || newSessionId();
      state.sessionStarted = true;
      sender.send(
        buildEvent({
          event: 'session_start',
          session_id: state.sessionId,
          source: 'opencode',
          label: opts.label,
          cwd,
        }),
      );
    }
  } else {
    sender.send(buildEvent({ event: 'tool_end', session_id: state.sessionId, tool: { id: 'run' } }));
  }

  sender.send(buildEvent({ event: 'turn_end', session_id: state.sessionId }));
  sender.send(buildEvent({ event: 'session_end', session_id: state.sessionId, reason }));

  await sender.drain();
  return exitCode;
}

const code = await run();
process.exitCode = code;

await new Promise((resolve) => {
  try {
    if (process.stdout.writableLength === 0) resolve();
    else process.stdout.write('', resolve);
  } catch {
    resolve();
  }
});

// Exit naturally so in-flight sockets close cleanly (an abrupt process.exit()
// right after fetch() trips a libuv assertion on Windows). The timer is only
// a safety net and is unref'd so it never delays a clean exit.
const guard = setTimeout(() => process.exit(code), 3000);
guard.unref();
