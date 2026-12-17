# ao-run

Runs a CLI worker and mirrors it into the agent-office server (`POST http://127.0.0.1:<port>/api/hooks/ao`).
Zero dependencies, Node >= 20. Server info comes from `~/.pixel-agents/server.json`; if it is missing or a POST fails, the command still runs.
```
node tools/ao-run/ao-run.mjs [--source opencode|agy|custom] [--label NAME] [--cwd DIR] [--server-json PATH] [--dry-run] -- <command> [args...]
```
```sh
# OpenCode: --format json is added automatically; text parts are reprinted on stdout
node tools/ao-run/ao-run.mjs --source opencode --label game-coder -- opencode.exe run --model anthropic/claude-sonnet-4 "fix the failing test"

# Any other CLI (agy, ...): stdout/stderr pass straight through
node tools/ao-run/ao-run.mjs --source agy --label reviewer --cwd ../repo -- agy --print "review src/"

# Debug: print events as JSON lines on stderr instead of POSTing
node tools/ao-run/ao-run.mjs --dry-run -- node -e "console.log(1)"
```
Tests: `node --test "tools/ao-run/*.test.mjs"` (a bare directory argument fails on Node 24).
