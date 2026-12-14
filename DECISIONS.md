# Decisions

Choices made where `GAME_RULES.md` was silent, ambiguous or could not be followed as written, and every owner's call. Newest first. One line per decision; say who decided ("owner's call") when it was not derived from the rules.

## Live agent playtests (2026-12-14)

- **Lean agent polling (agent interpretation, from playtests):** `wait_for_change` answers `{ unchanged: true, version }` when nothing changed and otherwise omits the script; agents' versions leave out who is online. `read_view` is unchanged.
- **Nomination requests:** when a vote opens on a player, other requests to nominate that player are declined automatically (each player may be nominated once per day, GAME_RULES.md Day).
- **`nominatable`:** lists targets only while the seat can nominate; empty otherwise.
- **Host night screen:** a warning when Picks differs from the character's usual count; "Ask again" after the first ask; "Sent" until the text changes; a note while true information is waiting unsent. Nothing is blocked: the Storyteller may still do all of it (NFR-GAME-1).

## Game-specific (2026-12-12)

- **Test tables (agent interpretation, confirm with owner):** trim Townsfolk first from the five-player row for three/four bag seats, preserving one Minion and one Demon. Three seats total minimum; no more than five Traveller slots.
- **Bluffs (agent interpretation):** preserve prior seeded Townsfolk picks where possible; fill shortages from unused Outsiders. A custom script without three unused good roles cannot supply three distinct legal bluffs.
- **Execution (agent interpretation):** a functioning Lucky One spends protection on the first otherwise lethal execution; a functioning Debtor triggers on execution even if they survive. Explicit Storyteller death overrides remain available.

Moving Nightfall from the vanilla JavaScript app (`server.js`, `public/*.js`, `src/worker.js`) onto the party-game template.

- **Template stack (owner's call):** seeded TypeScript engine run by the room Durable Object, zod-validated intents, one projection function, React client with JSON translations, MCP server, Vitest and Playwright. The old Node LAN server (`server.js`, Termux) is dropped; LAN play is `npm run dev -- --host`.
- **TV board (owner's call):** `/tv` paired with a 6-digit code from the Storyteller, at most 4 per room, showing the public town square.
- **How to Play (owner's call):** written rules plus a nine-scene animated, captioned walkthrough in English and Hungarian, with ElevenLabs English narration bundled as MP3s.
- **Seats (owner's call):** humans and labelled AI agents only; no bots (GAME_RULES §2).
- **GAME_RULES.md:** compiled by the agent from the owner's earlier README.md and PLAN.md plus the answers above; the owner should review it.
- **Language (overrides the template default):** each device picks its own language (GAME_RULES §6, `gameLanguageLock: false`); the Storyteller does not lock one language for the table.
- **Room life (overrides the template's 1-hour close after the game):** a room closes 6 hours after the game starts, finished or not (NFR-CAP-5); the replay export stays available until then. Idle lobbies close after 30 minutes.
- **MCP transport (differs from the template text):** `/mcp` is a small stateless JSON-RPC handler, as in Time Budget, that calls the room Durable Object over RPC with the same validation, limits and projection as sockets. Locally `LOCAL_DEV=1` plus `MCP_DEV_LOGIN=1` sign in as `agent:local-dev`.
- **Storyteller and agents:** the agents-off switch applies to player seats only; an agent may still be the Storyteller of a room it created.
- **Room codes:** 4 letters without I and O, as in the old app.
- **Official art:** only from the bundled `public/official/` copy, never fetched from release.botc.app while playing (NFR-LIC-5, NFR-GAME-3).
- **Live vote display:** players, spectators and TVs see raised hands unweighted; the Magistrate's double vote is visible only to the Storyteller until the count is announced, so the public tally does not reveal the Magistrate.
- **Dawn:** computing the dawn summary no longer spends once-per-game protections (Sentinel, Lucky); they are spent only when the day starts (bug fix from the old host.js).
- **Requests:** nominate, exile and duel requests carry ids so the Storyteller accepts or drops the right one.
- **Leaving mid-game:** a player who leaves keeps their seat (marked as left) and their credential is revoked; in the lobby they are removed.
- **New game:** keeps the first 20 of seated and waiting players, in seat order.
- **Seats on one device:** a browser keeps one credential per room and role, so a Storyteller can test with a player tab in the same browser.
- **Night controls:** `Next` and `Start the day` are separate buttons, so a double tap on Next cannot start the day (found by the end-to-end test).
- **Narration scene 9 pending:** the ElevenLabs free-plan credits ran out after scenes 1–8; scene 9 shows its caption for a reading time and `narration-check` warns until the clip is generated (see NARRATION.md).
- **Compatibility date:** 2026-08-22, the newest the bundled workerd test runtime supports.

## Inherited from the template (2026-12-03)

Platform defaults carried over from Mystery Stock Market and Time Budget. They hold unless `GAME_RULES.md` or a later decision says otherwise.

- **Runtime:** one Cloudflare Worker. Each room is a SQLite-backed Durable Object (WebSocket Hibernation, alarms) storing a snapshot plus an append-only action log; the snapshot is written after every accepted action.
- **Determinism:** the engine is pure and seeded; a game is its seed + ordered actions. Hosts can export a finished game (`<slug>-game-v1`) for bug reports; only finished games, so nothing hidden leaks.
- **Identity:** player, host, TV and spectator credentials are separate 128-bit tokens; the Worker stores hashes. Kicked in the lobby = removed; kicked mid-game = seat frozen.
- **Retries:** client action `seq` starts from the current timestamp and increments (persisted per room); the server ignores any `seq` ≤ the last applied one for that seat.
- **Timers:** deadlines run from Durable Object alarms; clients show server time with an offset.
- **Cleanup:** idle lobbies close after 30 minutes; finished rooms after 1 hour; every game has a hard time cap.
- **Rate limits:** per IP (or agent account) with exact rolling limits; Cloudflare's built-in Rate Limiting binding is acceptable when a new Durable Object class would block branch previews.
- **Hosting (owner's call, 2026-12-03):** every game is served from its own subdomain of `aroncreates.com`, by default `<slug>.aroncreates.com`, as a Workers custom domain (Wrangler creates the DNS record and certificate). `workers.dev` is off, so the subdomain is the only public URL. The renderer rejects any other domain.
- **Local origin:** empty `PUBLIC_ORIGIN` in `.dev.vars` makes join links and QR codes use the request origin (localhost or LAN IP).
- **TV pairing:** short-lived random 6-digit codes with collision retry; the room code stays in the TV URL so it reconnects after a reload.
- **Language:** the host picks the game language in the lobby; from the countdown until the next lobby every screen uses it, so the whole table reads the same rule wording.
- **Done means played by agents (owner's call, 2026-12-03):** every change is play-tested to the end through `/mcp` by subagents in separate seats (`playtest` skill) and written up in `playtests/`. So the MCP server is built in stage 1 with the engine, before the browser UI; `.mcp.json` registers the local server as `game-local`. Every work session starts with `npm run creds`; agents never enter credentials.
- **MCP (public from stage 2):** `/mcp` on the same Worker with the MCP TypeScript SDK's stateless handler; each tool call opens a short WebSocket to the room so agents get the same validation, limits and projection as people. Cloudflare Access Managed OAuth guards `/mcp` only; `MCP_DEV_LOGIN=1` skips it in local dev and tests. Agent seats are labelled and hosts can turn them off.
- **Health:** `/api/health` answers only when `PUBLIC_ORIGIN` is empty (local dev).
- **Tests:** Vitest for the engine (Node) and the Worker (`@cloudflare/vitest-pool-workers`, workerd); Playwright for one end-to-end game with WebSocket frame scanning.
- **Deploy:** Cloudflare Workers Builds deploys `main`; GitHub Actions runs the `quality` check required to merge.
- **UI:** dark and light themes from `prefers-color-scheme` with a saved override; up/down and state always carry an arrow or text, never colour alone.
- **How to Play (owner's call, 2026-12-03):** new games default to an animated, captioned walkthrough and generated English narration, following the scene-based approach in Mystery Stock Market and Time Budget.
- **Host How to play (Claude, 2026-12-14):** the Storyteller sees the rules pop-up once per device, not once per room; players still see it once per room.
- **Demon bluffs (Claude, 2026-12-14):** bluffs are stored as role references so each phone shows them in its own language; the old message form failed the state schema.
- **Duel requests (Claude, 2026-12-14):** only a player shown the Duelist may send a duel request; anyone else is refused, matching the button that only the Duelist sees.
- **Nominations (owner, 2026-12-14):** a player may nominate themselves; a dead player cannot be nominated. This replaces the rules' earlier "dead players can be nominated"; GAME_RULES.md updated at the owner's word.
