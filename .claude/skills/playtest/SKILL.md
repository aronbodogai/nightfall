---
name: playtest
description: Play-test the game through its own MCP server with subagents as players. Required before any game feature, rule change or UI flow counts as done. Use after the quality gate passes.
---

# Playtest with MCP and subagents

Development is done only when the game has been played through the new MCP server by subagents and the findings are fixed or logged. Passing tests is not enough: agents reading the rules and playing catch confusing rules, missing tools, leaks and stuck rounds that tests miss.

## 0. Preconditions

- `npm run creds` has no MISSING items (`.dev.vars` with `MCP_DEV_LOGIN="1"`).
- `npm run check` passes.
- Dev server running: `npm run dev` (port 5173). The project's `.mcp.json` points the `game-local` MCP server at `http://localhost:5173/mcp`; restart the Claude session or reconnect via `/mcp` if its tools are not listed.
- If the change touched `/mcp` tools, confirm the tool list first (MCP Inspector or one `list tools` call).

## 1. Set up the table

You are the host. With the `game-local` tools: create a room, pick settings that exercise the change (round count can be short, but cover any round or phase the change affects), add bots to reach a realistic table size, and keep the room code.

## 2. Spawn the players

Spawn 2–4 subagents in parallel (Agent tool, `general-purpose`), one per seat, at least one more than the rules' minimum. Each prompt contains only:

- The room code, its seat name and a play style (careful, aggressive, confused newcomer, rules lawyer).
- "Use only the `game-local` MCP tools. Read the rules through the tools, join the room, play every round until the game ends using `wait_for_change` between actions. Do not read the source code."
- "Report: final rank; every error code you got; anything in the rules you found ambiguous; any information you saw that the rules say should be hidden; any moment you were stuck or the game did not advance; tool friction (missing tool, unclear input, unhelpful error)."

Players must not see the code, other seats' tokens or each other's prompts: they are testing what a real player sees.

Start the game once every seat has joined, then drive the host with `wait_for_change` until the game ends. Export the finished game (seed + actions).

## 3. Check

- The game reached the end and every seat got a result.
- No report shows hidden information (`NFR-SEC-1` / `NFR-MCP-3`); cross-check any suspicious claim against the rules.
- Replaying the export gives the same final state (`NFR-REL-1`).
- Tool calls stayed within the latency target where measured (`NFR-MCP-6`).

## 4. Record

Write `playtests/YYYY-MM-DD-<topic>.md`: what changed, room settings, seats and styles, outcome, each finding with a severity, and what was done about it (fixed in this branch / issue link / owner's call in `DECISIONS.md`). Fix blocking findings and play again. Rules ambiguities go to the owner: never change `GAME_RULES.md` yourself.

Done = gate green + a playtest file for this change with no open blocking finding.
