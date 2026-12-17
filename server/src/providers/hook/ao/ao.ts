/**
 * `ao` HookProvider: the generic Agent Office wire format (docs/ao/wire-format.md).
 *
 * Any process running a CLI worker (ao-run for OpenCode, agy, …) POSTs small JSON
 * events to `POST /api/hooks/ao`; this provider turns them into the common
 * AgentEvent union. Nothing is installed and no CLI settings are read or written:
 * the workers send the events themselves, so the consent gate never asks about
 * this provider and workers are shown from any folder they run in.
 */

import { isRecord } from '../../../../../core/src/isRecord.js';
import type {
  AgentEvent,
  HookProvider,
  SessionWhereabouts,
} from '../../../../../core/src/provider.js';
import {
  AO_CONSENT_DISCLOSURE,
  AO_CONSENT_HEADLINE,
  AO_CONSENT_SUMMARY,
  AO_DISPLAY_NAME,
  AO_EVENT_PERMISSION_REQUEST,
  AO_EVENT_SESSION_END,
  AO_EVENT_SESSION_START,
  AO_EVENT_TOOL_END,
  AO_EVENT_TOOL_START,
  AO_EVENT_TURN_END,
  AO_LABEL_MAX_LENGTH,
  AO_PERMISSION_EXEMPT_TOOL_NAMES,
  AO_PROTOCOL_VERSION,
  AO_PROVIDER_ID,
  AO_READING_TOOL_NAMES,
  AO_SESSION_ID_MAX_LENGTH,
  AO_SUBAGENT_TOOL_NAMES,
  AO_THINKING_STATUS,
  AO_THINKING_TOOL,
  AO_TOOL_DETAIL_ELLIPSIS,
  AO_TOOL_DETAIL_FIELDS,
  AO_TOOL_DETAIL_MAX_LENGTH,
  AO_WIRE_EVENTS,
  AO_WIRE_VERSION,
} from './constants.js';

/** A non-empty string, else undefined. */
function nonEmptyString(value: unknown): string | undefined {
  return typeof value === 'string' && value.length > 0 ? value : undefined;
}

/** A worker's label, sanitized: control characters removed, whitespace
 *  collapsed and trimmed, cut to AO_LABEL_MAX_LENGTH; empty = undefined. */
function sanitizedLabel(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const label = value
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, AO_LABEL_MAX_LENGTH);
  return label.length > 0 ? label : undefined;
}

/** What an event's `tool` object says, or null when it cannot name the call. */
function toolOf(raw: Record<string, unknown>): Record<string, unknown> | null {
  return isRecord(raw.tool) ? raw.tool : null;
}

/**
 * Normalize one ao wire event into `{ sessionId, event, where? }`, or null for
 * anything this provider ignores: a non-object body, `v !== 1`, an unknown
 * `event`, a missing/empty/over-long `session_id`, or a `tool_start` /
 * `tool_end` without a usable `tool.id` (and a `tool_start` without `tool.name`).
 * `where` names the folder (`cwd`) when the body carries a non-empty one.
 * Never throws.
 */
export function normalizeHookEvent(
  raw: Record<string, unknown>,
): { sessionId: string; event: AgentEvent; where?: SessionWhereabouts } | null {
  try {
    if (!isRecord(raw)) return null;
    if (raw.v !== AO_WIRE_VERSION) return null;

    const eventName = raw.event;
    if (typeof eventName !== 'string' || !AO_WIRE_EVENTS.has(eventName)) return null;

    const sessionId = raw.session_id;
    if (
      typeof sessionId !== 'string' ||
      sessionId.length === 0 ||
      sessionId.length > AO_SESSION_ID_MAX_LENGTH
    ) {
      return null;
    }

    const event = normalizeEventOf(eventName, raw);
    if (!event) return null;

    const cwd = nonEmptyString(raw.cwd);
    return cwd ? { sessionId, event, where: { cwd } } : { sessionId, event };
  } catch {
    return null;
  }
}

/** The AgentEvent one wire `event` maps to, or null when a required field is missing. */
function normalizeEventOf(eventName: string, raw: Record<string, unknown>): AgentEvent | null {
  switch (eventName) {
    case AO_EVENT_SESSION_START: {
      const label = sanitizedLabel(raw.label);
      return {
        kind: 'sessionStart',
        source: nonEmptyString(raw.source),
        cwd: nonEmptyString(raw.cwd),
        ...(label ? { label } : {}),
      };
    }

    case AO_EVENT_TOOL_START: {
      const tool = toolOf(raw);
      const toolId = nonEmptyString(tool?.id);
      const toolName = nonEmptyString(tool?.name);
      if (!toolId || !toolName) return null;
      return { kind: 'toolStart', toolId, toolName, input: tool?.input };
    }

    case AO_EVENT_TOOL_END: {
      const toolId = nonEmptyString(toolOf(raw)?.id);
      if (!toolId) return null;
      return { kind: 'toolEnd', toolId };
    }

    case AO_EVENT_TURN_END:
      return { kind: 'turnEnd' };

    case AO_EVENT_PERMISSION_REQUEST:
      return { kind: 'permissionRequest' };

    case AO_EVENT_SESSION_END:
      return { kind: 'sessionEnd', reason: nonEmptyString(raw.reason) };

    default:
      return null;
  }
}

// ── Installer: nothing to install ───────────────────────────

/** Nothing is installed for this provider: workers POST to the server themselves. */
async function installHooks(_serverUrl: string, _authToken: string): Promise<void> {
  // No-op by design.
}

async function uninstallHooks(): Promise<void> {
  // No-op by design: nothing was ever written.
}

/** Nothing of ours exists on disk to be missing, so there is nothing to install. */
async function areHooksInstalled(): Promise<boolean> {
  return true;
}

/** Required by the interface; honest about installing nothing. The gate skips
 *  this provider entirely (`installsHooks: false`), so this copy is never asked. */
function consentDisclosure(): { headline: string; summary: string; disclosure: string } {
  return {
    headline: AO_CONSENT_HEADLINE,
    summary: AO_CONSENT_SUMMARY,
    disclosure: AO_CONSENT_DISCLOSURE,
  };
}

// ── formatToolStatus ────────────────────────────────────────

/** The shortened input detail appended to a tool's status, if the input has one. */
function toolDetailOf(input: unknown): string | undefined {
  if (!isRecord(input)) return undefined;
  for (const field of AO_TOOL_DETAIL_FIELDS) {
    const value = nonEmptyString(input[field]);
    if (!value) continue;
    // Paths show their last segment (the file); commands stay whole and are cut.
    const base =
      field === 'command'
        ? value
        : (value.split(/[\\/]/).filter((segment) => segment.length > 0).pop() ?? value);
    return base.length > AO_TOOL_DETAIL_MAX_LENGTH
      ? base.slice(0, AO_TOOL_DETAIL_MAX_LENGTH) + AO_TOOL_DETAIL_ELLIPSIS
      : base;
  }
  return undefined;
}

/** Short status text: `Thinking...`, else `Using <name>` with a shortened
 *  `filePath` / `path` / `command` detail when the input names one. */
export function formatToolStatus(toolName: string, input?: unknown): string {
  if (toolName === AO_THINKING_TOOL) return AO_THINKING_STATUS;
  const detail = toolDetailOf(input);
  return detail ? `Using ${toolName} (${detail})` : `Using ${toolName}`;
}

// ── Tool sets ───────────────────────────────────────────────

/**
 * Every tool name is exempt from the heuristic permission timer. A plain Set
 * cannot list "all", so membership answers true for any name while the known
 * OpenCode tools are still enumerated.
 */
class EveryToolPermissionExemptSet extends Set<string> {
  override has(_toolName: string): boolean {
    return true;
  }
}

const AO_PERMISSION_EXEMPT_TOOLS: ReadonlySet<string> = new EveryToolPermissionExemptSet(
  AO_PERMISSION_EXEMPT_TOOL_NAMES,
);

// ── The provider ────────────────────────────────────────────

export const aoProvider: HookProvider = {
  kind: 'hook',
  id: AO_PROVIDER_ID,
  displayName: AO_DISPLAY_NAME,
  protocolVersion: AO_PROTOCOL_VERSION,

  normalizeHookEvent,

  installHooks,
  uninstallHooks,
  areHooksInstalled,
  consentDisclosure,
  // Installs nothing: no consent prompt (Intro or its replay), no settings file.
  installsHooks: false,
  // ao-run workers run in any folder, configured Directory or not.
  adoptsSessionsAnywhere: true,

  formatToolStatus,
  permissionExemptTools: AO_PERMISSION_EXEMPT_TOOLS,
  subagentToolNames: new Set(AO_SUBAGENT_TOOL_NAMES),
  readingTools: new Set(AO_READING_TOOL_NAMES),
};
