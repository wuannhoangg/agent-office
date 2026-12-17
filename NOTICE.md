# Notice

agent-office is built on top of open-source work. The upstream licence texts are kept
unchanged (see `LICENSE`); this file records where the code came from.

## Base

- **pixel-agents** by Pablo De Lucca, MIT licence.
  https://github.com/pablodelucca/pixel-agents
  Imported at commit `746663cbc0a35ac7a9ed27b2e5f26f1ad5fe38bc`.
  Everything in this repository outside the files listed under "Added or changed" started as this code.

## Ideas and code we may borrow later (MIT, each credited where used)

- **roundtable** by Kostakurta8: session replay, per-agent cost, GIF export.
  https://github.com/Kostakurta8/roundtable
- **claude-office** by Paul Robello: OpenCode plugin and event mapping.
  https://github.com/paulrobello/claude-office

## Artwork

- Upstream states its character art is based on the free Metro City character pack by
  JIK-A-4 (https://jik-a-4.itch.io/metrocity-free-topdown-character-pack).
- TODO before any public release: confirm the licence terms of that pack and of every
  bundled furniture asset, and add the credits they require.

## Added or changed in agent-office

- Removed upstream's release, funding, badge, dependabot and CI workflow files (they publish under the upstream author's name or cost CI time). CI will be re-added for this repo.
- README: added a fork banner at the top.
- `ao` HookProvider (`server/src/providers/hook/ao/`): generic HTTP event provider (docs/ao/wire-format.md), registered in `server/src/providers/index.ts`; adds `installsHooks` / `adoptsSessionsAnywhere` flags to `HookProvider`, and makes the hook route + handler resolve the provider by id.
- `ao` `label`: sanitized on `session_start` (control chars removed, whitespace collapsed, max 40 chars) and shown as the character's Nickname through adoption.
- Default office layout: `scripts/gen-agent-office-layout.mjs` generates `webview-ui/public/assets/default-layout-2.json` (Brain, Free Pool, Gemini Lab, Haiku Desk, Lounge; revision 2), checked by `server/__tests__/agentOfficeLayout.test.ts`.
- User-visible name changed to Agent Office
- Tier-zone seating by Nickname (`webview-ui/src/office/engine/tierZones.ts`): Brain / Free Pool / Gemini Lab / Haiku Desk areas, with non-Brain spillover before the Brain desk

(Updated as work lands.)
