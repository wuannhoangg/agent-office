# agent-office wire format (provider id `ao`)

Any process can put a character in the office by POSTing small JSON events to the
office server. The `ao-run` wrapper (`tools/ao-run/`) does this for CLI workers
(OpenCode, Gemini/`agy`, anything else). The server side is the `ao` HookProvider
(`server/src/providers/hook/ao/`), which turns these events into core `AgentEvent`s.

## Endpoint

`POST http://127.0.0.1:<port>/api/hooks/ao`

- `port` and the token come from `~/.pixel-agents/server.json`. The standalone server writes `{ port, pid, token, ... }`; `authToken` is accepted as an alias (older docs and embedded builds).
- Header: `Authorization: Bearer <token>`, `Content-Type: application/json`.
- Loopback only. A producer must refuse any host other than `127.0.0.1`, `localhost`, `::1`.
- Producers are fire-and-forget: timeout 1500 ms, any failure is ignored, never blocks or fails the worker.

## Event body

```json
{
  "v": 1,
  "event": "session_start",
  "session_id": "ses_abc123",
  "source": "opencode",
  "label": "game-coder",
  "cwd": "C:\\Users\\me\\project",
  "tool": { "id": "call_1", "name": "read", "input": { "filePath": "src/a.ts" } },
  "reason": "exit 0"
}
```

| field        | type   | required for             | meaning |
| ------------ | ------ | ------------------------ | ------- |
| `v`          | number | all                      | wire version, currently `1`. Anything else is ignored. |
| `event`      | string | all                      | one of the events below. Unknown values are ignored (return null). |
| `session_id` | string | all                      | stable id of this worker run. Non-empty, at most 200 chars. |
| `source`     | string | `session_start`          | which tool: `opencode`, `agy`, `haiku`, `claude`, or free text. Shown as the session source. |
| `label`      | string | optional                 | human name of the worker (e.g. the model combo), shown as the character's Nickname (sanitized, at most 40 chars). |
| `cwd`        | string | `session_start`          | working directory of the worker. |
| `tool`       | object | `tool_start`, `tool_end` | `{ id: string, name: string, input?: any }`. `id` is required for both; `name` required for `tool_start`. |
| `reason`     | string | optional on `session_end`| why it ended, e.g. `exit 0`, `exit 1`, `killed`. |

## Events and their mapping to core `AgentEvent`

| `event`              | `AgentEvent`                                              |
| -------------------- | --------------------------------------------------------- |
| `session_start`      | `{ kind: 'sessionStart', source, cwd, label? }`           |
| `tool_start`         | `{ kind: 'toolStart', toolId: tool.id, toolName: tool.name, input: tool.input }` |
| `tool_end`           | `{ kind: 'toolEnd', toolId: tool.id }`                    |
| `turn_end`           | `{ kind: 'turnEnd' }`                                     |
| `permission_request` | `{ kind: 'permissionRequest' }`                           |
| `session_end`        | `{ kind: 'sessionEnd', reason }`                          |

`normalizeHookEvent` returns `null` (ignore) for a body that is not an object, has `v !== 1`,
an unknown `event`, a missing/empty/over-long `session_id`, or a `tool_*` event without `tool.id`.
It never throws. On `session_start`, `label` is kept only when it is a string: control characters
are removed, whitespace is collapsed and trimmed, and the result is cut to 40 characters; empty
after sanitizing leaves it unset. The label is shown as the character's Nickname.

## What `ao-run` sends for an OpenCode worker (`opencode run --format json`)

OpenCode prints one JSON object per line: `{ "type": ..., "sessionID": ..., "part": {...} }`.

| OpenCode line                         | events sent |
| ------------------------------------- | ----------- |
| first line seen                       | `session_start` (`session_id` = the line's `sessionID`, `source` = `opencode`) |
| `step_start`                          | `tool_start` with `tool = { id: part.id, name: "Thinking" }` |
| `step_finish`                         | `tool_end` for that step id |
| `tool_use` (completed/error state)    | `tool_start` + `tool_end` with `tool = { id: part.callID, name: part.tool, input: part.state.input }` |
| `text`                                | nothing (text is passed through to the wrapper's stdout) |
| child process exit                    | `turn_end`, then `session_end` with `reason = "exit <code>"` |

Unknown line shapes are ignored. Non-JSON lines are passed through untouched.

## What `ao-run` sends for any other command (e.g. `agy`)

`session_start` (random `session_id`, `source` from `--source`), `tool_start` `{ id: "run", name: <label or "Working"> }`,
then on exit `tool_end`, `turn_end`, `session_end`. Stdout and stderr pass straight through.
