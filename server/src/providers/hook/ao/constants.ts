/**
 * `ao` provider constants (the generic Agent Office wire format, docs/ao/wire-format.md).
 * Kept in the provider's own folder like Claude's constants, so nothing shared
 * has to know this provider's field names or limits.
 */

/** The provider's id in `POST /api/hooks/<providerId>` and in config maps. */
export const AO_PROVIDER_ID = 'ao';

/** Shown in provider capability lists. */
export const AO_DISPLAY_NAME = 'Agent Office (generic)';

/** Protocol version this provider speaks (core/src/provider.ts). */
export const AO_PROTOCOL_VERSION = 1;

/** The only wire version `normalizeHookEvent` accepts (`v` in the body). */
export const AO_WIRE_VERSION = 1;

/** Longest `session_id` accepted; a longer one is ignored. */
export const AO_SESSION_ID_MAX_LENGTH = 200;

/** Longest `label` kept, after sanitizing; a longer one is cut. */
export const AO_LABEL_MAX_LENGTH = 40;

/** The wire `event` names (docs/ao/wire-format.md). */
export const AO_EVENT_SESSION_START = 'session_start';
export const AO_EVENT_TOOL_START = 'tool_start';
export const AO_EVENT_TOOL_END = 'tool_end';
export const AO_EVENT_TURN_END = 'turn_end';
export const AO_EVENT_PERMISSION_REQUEST = 'permission_request';
export const AO_EVENT_SESSION_END = 'session_end';

/** Every wire event this provider understands. */
export const AO_WIRE_EVENTS: ReadonlySet<string> = new Set([
  AO_EVENT_SESSION_START,
  AO_EVENT_TOOL_START,
  AO_EVENT_TOOL_END,
  AO_EVENT_TURN_END,
  AO_EVENT_PERMISSION_REQUEST,
  AO_EVENT_SESSION_END,
]);

// ── Status text ─────────────────────────────────────────────

/** The synthetic tool ao-run names an OpenCode step with. */
export const AO_THINKING_TOOL = 'Thinking';

/** Status shown while a worker is thinking (the one non-`Using` status). */
export const AO_THINKING_STATUS = 'Thinking...';

/** Input fields whose string value is appended to the `Using <tool>` status,
 *  in this order when more than one is present. */
export const AO_TOOL_DETAIL_FIELDS = ['filePath', 'path', 'command'] as const;

/** Longest detail appended to a tool's status before it is cut with an ellipsis. */
export const AO_TOOL_DETAIL_MAX_LENGTH = 40;

/** How a shortened detail ends. */
export const AO_TOOL_DETAIL_ELLIPSIS = '\u2026';

// ── Tool sets ───────────────────────────────────────────────

/** Every tool the office is known to see from ao workers, exempted from the
 *  heuristic permission timer. The exemption set answers `has` true for ANY
 *  name (see ao.ts), so a tool this list has never heard of is exempt too. */
export const AO_PERMISSION_EXEMPT_TOOL_NAMES = [
  AO_THINKING_TOOL,
  'read',
  'write',
  'edit',
  'bash',
  'glob',
  'grep',
  'list',
  'webfetch',
  'task',
  'todowrite',
] as const;

/** Tools that show the reading animation (OpenCode's read-like tools). */
export const AO_READING_TOOL_NAMES = [
  'read',
  'glob',
  'grep',
  'list',
  'webfetch',
  AO_THINKING_TOOL,
] as const;

/** ao workers spawn no sub-agent characters through this provider. */
export const AO_SUBAGENT_TOOL_NAMES = [] as const;

// ── Consent copy ────────────────────────────────────────────

/** This provider installs nothing; the gate never asks (consentDisclosure is
 *  still required by the interface, so it says so honestly). */
export const AO_CONSENT_HEADLINE = 'Agent Office (generic) installs nothing';

/** One line beside the (never shown) Intro checkbox. */
export const AO_CONSENT_SUMMARY =
  'ao workers report to the office over HTTP; no CLI settings are touched.';

/** Full terms: what is written (nothing), what moves (the worker events), undo (stop sending). */
export const AO_CONSENT_DISCLOSURE =
  'This provider installs no hook scripts and writes no CLI settings files. ' +
  'Workers started by ao-run POST small JSON events to the local office server ' +
  'at POST /api/hooks/ao: which session started, which tools started and ended, ' +
  'whether a permission was requested, and when the turn or session ended. ' +
  'Nothing is written outside the office\'s own data; to stop the events, stop ' +
  'running workers with ao-run.';
