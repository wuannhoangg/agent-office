# ao provider — findings and changes

Notes from adding the `ao` HookProvider (`server/src/providers/hook/ao/ao.ts`) so
`POST /api/hooks/ao` shows each worker as a character without runtime/UI/Claude-provider
changes beyond the small fixes below.

## What was hard-coded and what changed

1. **Hook route gate** (`server/src/httpServer.ts`, `registerHookRoute`)
   - Was: `if (event.session_id && event.hook_event_name)` — Claude's field names only,
     so an `ao` body (`v` + `event`) was silently dropped at the route.
   - Now: the route asks the registered provider's `normalizeHookEvent(event)` whether the
     body is one of its events (`hookProviderById(providerId)`), falling back to the old
     Claude-shaped check for an unregistered id. `POST /api/hooks/ao` reaches `onHookEvent`.

2. **Provider selection in the handler** (`server/src/hookEventHandler.ts`)
   - Was: `handleEvent(_providerId, event)` ignored the provider id and always called
     `this.provider.normalizeHookEvent` / `this.provider.formatToolStatus` (the single
     Claude provider the runtime was built with).
   - Now: `handleEvent(providerId, event)` resolves `hookProviderById(providerId) ?? this.provider`
     and uses it for normalization, the protocol check, `formatToolStatus`,
     `isTeammateSpawnCall`, the team branches, `getSubagentToolSet` and `markAgentWaiting`.
     Claude resolves to the same object as before.

3. **External-session adoption** (`server/src/agentRuntime.ts`, `onExternalSessionDetected`;
   `server/src/hookEventHandler.ts` callback now also passes `providerId`)
   - Was: an unknown session is held pending on `session_start`, then adopted only when
     `isTrackedProjectDir(projectDir)` is true (the folder is a configured Directory) or
     "Watch All Sessions" is on. An `ao-run` worker can start in any folder, so it was
     dropped with "project untracked, Watch All Sessions off".
   - Now: `HookProvider.adoptsSessionsAnywhere` (optional, `true` on `ao`, absent/false for
     Claude) lets that provider's sessions through the same gate. Hooks-only adoption
     (`adoptExternalSessionFromHook`, no transcript) already exists and is what `ao` uses:
     the agent is created with `projectDir = cwd`, `hookDelivered: true`, `hooksOnly: true`.
   - `session_start` alone stays pending; the first confirmation event (`tool_start`,
     `turn_end`, `permission_request`, `tool_end`, …) adopts the agent; `session_end`
     removes it (external agent cleanup).

## Consent

The Intro asks once per registered provider whose hooks are not installed, and
`replayIntroAsks` (Settings → Replay the Intro) re-sends an ask to every provider.
`ao` installs nothing and must never prompt or write settings.

- `aoProvider.areHooksInstalled()` resolves `true`, and `installHooks` / `uninstallHooks`
  are no-ops (no settings file path exists for it at all).
- `HookProvider.installsHooks?: boolean` (absent = `true`; `ao` sets `false`) is checked in
  `consentGate.ts`: `hooksConsentRequest` returns `null` for it and `replayIntroAsks` skips
  it. Claude's provider leaves it unset, so its ask/replay behaviour is unchanged
  (`server/__tests__/consentGate.test.ts` pins both).
- `consentDisclosure()` is still implemented (interface requirement) with honest copy that
  nothing is installed and no CLI settings are written; it is never shown.

## Files

- `server/src/providers/hook/ao/ao.ts`, `constants.ts` — the provider.
- `server/src/providers/index.ts` — registered (`aoProvider` exported, added to `hookProviders`).
- `core/src/provider.ts` — optional `installsHooks`, `adoptsSessionsAnywhere`.
- `server/src/providers/hook/consentGate.ts` — skip providers that install nothing.
- `server/src/httpServer.ts` — route gate uses the provider's normalizer.
- `server/src/hookEventHandler.ts` — provider by id; passes `providerId` to adoption callback.
- `server/src/agentRuntime.ts` — `adoptsSessionsAnywhere` bypass of the Directory/Watch-All gate.
- `server/__tests__/ao.test.ts` — unit + HTTP integration tests; `server/__tests__/consentGate.test.ts` — Claude-unchanged/ao-never-asked tests.
