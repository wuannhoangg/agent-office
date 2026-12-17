// Pure helpers for the ao-run wrapper (see docs/ao/wire-format.md).
// Zero dependencies: node: built-ins and the global fetch only.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const WIRE_VERSION = 1;
export const AO_HOST = '127.0.0.1';
export const AO_PATH = '/api/hooks/ao';
export const POST_TIMEOUT_MS = 1500;
export const MAX_SESSION_ID = 200;

export const EVENT_NAMES = new Set([
  'session_start',
  'tool_start',
  'tool_end',
  'turn_end',
  'permission_request',
  'session_end',
]);

const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '::1', '0:0:0:0:0:0:0:1']);

export function defaultServerJsonPath() {
  return path.join(os.homedir(), '.pixel-agents', 'server.json');
}

/**
 * Parse the wrapper's argv (without node and script name).
 * Returns { source, label, cwd, serverJson, dryRun, help, command, args }.
 */
export function parseArgs(argv = []) {
  const out = {
    source: 'custom',
    label: null,
    cwd: null,
    serverJson: defaultServerJsonPath(),
    dryRun: false,
    help: false,
    command: null,
    args: [],
  };

  let i = 0;
  for (; i < argv.length; i++) {
    const arg = String(argv[i]);
    if (arg === '--') {
      i++;
      break;
    }
    if (!arg.startsWith('--')) break;

    const eq = arg.indexOf('=');
    const name = eq === -1 ? arg : arg.slice(0, eq);
    const inline = eq === -1 ? null : arg.slice(eq + 1);
    const value = () => {
      if (inline !== null) return inline;
      i++;
      if (i >= argv.length) throw new Error(`missing value for ${name}`);
      return String(argv[i]);
    };

    switch (name) {
      case '--source':
        out.source = value();
        break;
      case '--label':
        out.label = value();
        break;
      case '--cwd':
        out.cwd = value();
        break;
      case '--server-json':
        out.serverJson = value();
        break;
      case '--dry-run':
        out.dryRun = true;
        break;
      case '--help':
      case '-h':
        out.help = true;
        break;
      default:
        throw new Error(`unknown option ${name}`);
    }
  }

  const rest = argv.slice(i);
  if (rest.length > 0) {
    out.command = String(rest[0]);
    out.args = rest.slice(1).map(String);
  }
  return out;
}

/** Read ~/.pixel-agents/server.json. Returns { port, authToken } or null. Never throws. */
export function readServerInfo(file) {
  try {
    const target = file || defaultServerJsonPath();
    const data = JSON.parse(fs.readFileSync(target, 'utf8'));
    if (!data || typeof data !== 'object' || Array.isArray(data)) return null;
    const port = typeof data.port === 'string' ? Number(data.port) : data.port;
    if (!Number.isInteger(port) || port < 1 || port > 65535) return null;
    // The standalone server writes the secret as `token`; embedded (VS Code)
    // builds and older docs call it `authToken`. Accept either.
    const secret = typeof data.token === 'string' && data.token ? data.token : data.authToken;
    const authToken = typeof secret === 'string' ? secret : '';
    return { port, authToken };
  } catch {
    return null;
  }
}

/** True for 127.0.0.0/8, localhost and ::1 (brackets tolerated). */
export function isLoopbackHost(host) {
  if (typeof host !== 'string') return false;
  let h = host.trim().toLowerCase();
  if (h.startsWith('[') && h.endsWith(']')) h = h.slice(1, -1);
  if (!h) return false;
  if (LOOPBACK_HOSTS.has(h)) return true;
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(h);
  if (!m) return false;
  const parts = m.slice(1).map(Number);
  if (parts.some((n) => n > 255)) return false;
  return parts[0] === 127;
}

/**
 * Build one wire event body. Returns null when the body would be ignored by the
 * server (unknown event, bad session id, tool_* without tool.id).
 */
export function buildEvent(fields = {}) {
  const { event, session_id: sessionId, source, label, cwd, tool, reason } = fields || {};
  if (!EVENT_NAMES.has(event)) return null;

  const sid = typeof sessionId === 'string' ? sessionId.trim() : '';
  if (!sid || sid.length > MAX_SESSION_ID) return null;

  const body = { v: WIRE_VERSION, event, session_id: sid };
  if (typeof source === 'string' && source) body.source = source;
  if (typeof label === 'string' && label) body.label = label;
  if (typeof cwd === 'string' && cwd) body.cwd = cwd;

  if (tool && typeof tool === 'object' && !Array.isArray(tool)) {
    if (typeof tool.id === 'string' && tool.id) {
      const t = { id: tool.id };
      if (typeof tool.name === 'string' && tool.name) t.name = tool.name;
      if (tool.input !== undefined) t.input = tool.input;
      body.tool = t;
    }
  }
  if (typeof reason === 'string' && reason) body.reason = reason;

  if (event === 'tool_start' || event === 'tool_end') {
    if (!body.tool) return null;
    if (event === 'tool_start' && typeof body.tool.name !== 'string') return null;
  }
  return body;
}

/**
 * Map one OpenCode `--format json` line to zero or more event bodies.
 * Mutates `state` ({ sessionId, sessionStarted, stepId, source, label, cwd }).
 */
export function mapOpenCodeLine(obj, state = {}) {
  const s = state && typeof state === 'object' ? state : {};
  const events = [];

  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return events;

  if (!s.sessionStarted) {
    const sid =
      (typeof obj.sessionID === 'string' && obj.sessionID.trim()) ||
      (typeof obj.sessionId === 'string' && obj.sessionId.trim()) ||
      '';
    if (sid) {
      s.sessionId = sid;
      s.sessionStarted = true;
      const start = buildEvent({
        event: 'session_start',
        session_id: sid,
        source: s.source || 'opencode',
        label: s.label,
        cwd: s.cwd,
      });
      if (start) events.push(start);
    }
  }

  if (!s.sessionStarted || !s.sessionId) return events;

  const push = (fields) => {
    const body = buildEvent({ ...fields, session_id: s.sessionId });
    if (body) events.push(body);
  };

  const type = typeof obj.type === 'string' ? obj.type : '';
  const part = obj.part && typeof obj.part === 'object' && !Array.isArray(obj.part) ? obj.part : {};

  switch (type) {
    case 'step_start': {
      const id = typeof part.id === 'string' && part.id ? part.id : '';
      if (!id) break;
      s.stepId = id;
      push({ event: 'tool_start', tool: { id, name: 'Thinking' } });
      break;
    }
    case 'step_finish': {
      const id = (typeof part.id === 'string' && part.id) || s.stepId || '';
      if (!id) break;
      push({ event: 'tool_end', tool: { id } });
      if (s.stepId === id) s.stepId = null;
      break;
    }
    case 'tool_use': {
      const callId =
        (typeof part.callID === 'string' && part.callID) ||
        (typeof part.callId === 'string' && part.callId) ||
        '';
      if (!callId) break;
      const toolState = part.state && typeof part.state === 'object' && !Array.isArray(part.state) ? part.state : {};
      const status = typeof toolState.status === 'string' ? toolState.status : 'completed';
      if (status !== 'completed' && status !== 'error') break;
      const name = typeof part.tool === 'string' && part.tool ? part.tool : 'Tool';
      push({ event: 'tool_start', tool: { id: callId, name, input: toolState.input } });
      push({ event: 'tool_end', tool: { id: callId } });
      break;
    }
    case 'text':
    default:
      break;
  }

  return events;
}

/**
 * POST one event body. Loopback host is fixed in code; never user input.
 * Swallows every error and resolves to a boolean.
 */
export async function postEvent(info, body, fetchImpl) {
  try {
    if (!info || typeof info !== 'object') return false;
    if (info.host !== undefined && !isLoopbackHost(info.host)) return false;

    const port = Number(info.port);
    if (!Number.isInteger(port) || port < 1 || port > 65535) return false;
    if (!body || typeof body !== 'object') return false;

    const doFetch = typeof fetchImpl === 'function' ? fetchImpl : globalThis.fetch;
    if (typeof doFetch !== 'function') return false;

    const headers = { 'Content-Type': 'application/json' };
    if (typeof info.authToken === 'string' && info.authToken) {
      headers.Authorization = `Bearer ${info.authToken}`;
    }

    const res = await doFetch(`http://${AO_HOST}:${port}${AO_PATH}`, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(POST_TIMEOUT_MS),
    });
    return !!(res && res.ok !== false);
  } catch {
    return false;
  }
}
