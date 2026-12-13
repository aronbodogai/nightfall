---
name: new-game
description: Turn GAME_RULES.md into game.profile.json, a tuned NON_FUNCTIONAL_REQUIREMENTS.md and dated DECISIONS.md entries. Use in a fresh copy of the party-game template, or whenever GAME_RULES.md changes.
---

# New game from rules

The game rules are the input and the highest authority below the owner. The baseline NFR (`nfr/BASELINE.md`) is a default that the rules may overrule. Your job is to translate, not to redesign the game.

## 0. Credentials

Run `npm run creds` (after `npm install`). Show the owner every MISSING or WARN line with its fix command and wait for them to log in; never enter credentials yourself. Rerun until nothing required is missing. Stage 1 needs Node, git, `.dev.vars` and TruffleHog; GitHub and Cloudflare logins become required at stage 2.

## 1. Read and question

- Read `GAME_RULES.md` fully, then `game.profile.json`, `nfr/BASELINE.md` and `DECISIONS.md`.
- Collect every `TBD`, missing number and contradiction. Ask the owner in one batch (AskUserQuestion when available). Do not invent rules. If the owner says "your call", decide and log it as yours.

## 2. Fill the profile

Map the rules to `game.profile.json`:

| Rules section | Profile keys |
| --- | --- |
| §1 Summary | `name`, `slug` (kebab-case), `domain` (`<slug>.aroncreates.com` unless the rules name another subdomain), `inspiration` |
| §2 Table | `players`, `spectators`, `tv`, `bots`, `mcp` |
| §3 Flow and timing | `rounds.count`, `rounds.hardCap`, `maxGameHours`, `timing`, `latencyP95Ms`, `settleBudgetMs` |
| §4.4 Randomness | `seededRandomness` |
| §5 Hidden information | `hiddenInformation` (false only if the table is empty / "none") |
| §6 Languages and presentation | `languages`, `gameLanguageLock`, `narration`, `rulesVideo`, `offlineLan` |

Tuning heuristics (each one that changes a baseline target becomes an override with a reason):

- `timing: realtime` where milliseconds decide outcomes → tighten NFR-PERF-1 or add an `NFR-GAME-*` that measures input on the server (Time Budget: holds measured by the Worker, results published on fixed boundaries so timing does not leak).
- `turn-based` → NFR-PERF-1 can relax (e.g. p95 ≤ 500 ms); add a turn-timeout requirement.
- Hidden information with timing side channels → add a requirement that public frames do not leak it (delay or batch publication).
- Small tables (max ≤ 6) → NFR-CAP-1/3 follow automatically from `players.max`; no override needed.
- Keep `narration` and `rulesVideo` enabled by default. Set either flag to false when the game rules opt out of English narration or the animated walkthrough, respectively. Conditions remove the corresponding rows. Apply the same approach to TV and MCP.
- Rules that cap length differently (e.g. 19 rounds, cap 24) → `rounds.count` / `rounds.hardCap`.

Rows the rules make meaningless are dropped with `{"drop": true, "reason": "..."}`. Rows the rules change get only the changed cells (`requirement`, `target`, `check`). New needs go in `nfrAdditions` with IDs `NFR-GAME-1`, `NFR-GAME-2`, … Every reason cites the rules section, e.g. `"GAME_RULES §3: bids are measured to the millisecond"`. Copy §7 of the rules into these verbatim; they win over your heuristics.

## 3. Render and verify

```sh
node scripts/render-nfr.mjs
node --test "test/*.test.mjs"
```

The renderer fails on unknown IDs, missing reasons, unresolved placeholders and overrides of rows a condition removed. Fix the profile, never the generated file.

## 4. Write it down

- `DECISIONS.md` → new dated section under "Game-specific": one line per override/addition (ID, what changed, why) and one per rule interpretation.
- Replace `{{GAME_NAME}}` in `AGENTS.md`, `README.md` and `DESIGN.md`; set `name` in `package.json` to the slug.
- Fill `DESIGN.md` tokens and screens from §6 visual mood and the rules' screens.
- With narration or the animated walkthrough enabled, plan the How to Play scenes in `NARRATION.md` from the rules and a worked example. Use the same scene keys for animations, captions and generated English clips.

## 5. Present

Show the owner: the profile values, the overrides table from the bottom of `NON_FUNCTIONAL_REQUIREMENTS.md`, and the open questions left. Wait for approval before scaffolding the app (`src/engine`, `src/shared`, `src/worker`, `src/client`), which is major work. Plan the scaffold so the engine and the `/mcp` tools land first: the first milestone is done when subagents finish a game through MCP (`playtest` skill), before any browser UI. In `wrangler.jsonc`, serve the production domain as a Workers custom domain: `"routes": [{ "pattern": "<domain>", "custom_domain": true }]`, `"workers_dev": false`, and `PUBLIC_ORIGIN` = `https://<domain>` in the Cloudflare build variables.
