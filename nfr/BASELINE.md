# {{name}} non-functional requirements

<!--
  Baseline for small real-time party games (phones as controllers, optional TV board),
  distilled from Mystery Stock Market and Time Budget.

  DO NOT edit NON_FUNCTIONAL_REQUIREMENTS.md by hand. It is generated:
    node scripts/render-nfr.mjs
  from this file + game.profile.json. To change a target for one game, add an entry to
  `nfrOverrides` (or `nfrAdditions`) in game.profile.json with a reason that cites GAME_RULES.md.
  To change the baseline for every future game, edit this file in the template repository.

  Syntax: double-brace placeholders with a dotted profile path (e.g. players.max), and
  HTML-comment conditionals "if key", "if !key", "if key=value" closed by "endif".
  Conditionals work inline or on their own line, and may nest.
-->

Precedence: **GAME_RULES.md** overrules the overrides in `game.profile.json`, which overrule this baseline. Every override is listed with its reason in [Overrides from the game rules](#overrides-from-the-game-rules).

## Scope and assumptions

- **Stack:** Cloudflare Worker + SQLite-backed Durable Objects (WebSocket Hibernation API, alarms), run locally through Vite + `@cloudflare/vite-plugin` (workerd); React SPA; a pure TypeScript game engine shared by client and server; zod for the wire protocol.
- **Table size (from the rules):** {{players.min}}–{{players.max}} seats, up to {{spectators.max}} spectators<!-- if tv.enabled --> and {{tv.max}} TV displays<!-- endif --> per room. Timing model: `{{timing}}`.
- **Production domain:** `https://{{domain}}`, a subdomain of `aroncreates.com` (stage 2). Current stage: {{stage}}.
- **Out of scope:** payments, analytics, accounts for browser play.
- Each requirement has an ID (`NFR-<area>-<n>`), a measurable target and how it is checked.

## Performance and latency

| ID | Requirement | Target | Check |
| --- | --- | --- | --- |
| NFR-PERF-1 | Action round trip from phone to every connected screen | p95 ≤ {{latencyP95Ms}} ms on local Wi-Fi with {{players.max}} seats | Timestamped log over a full-room bot game |
| NFR-PERF-2 | Round resolution (bots act + engine settle + broadcast) | ≤ {{settleBudgetMs}} ms server time with {{players.max}} seats | Timer around the settle path in a Vitest run |
| NFR-PERF-3 | First load of the SPA on a phone over LAN | Interactive in ≤ 3 s; JS ≤ 300 KB gzip | `vite build` size report; phone stopwatch |
| NFR-PERF-4 | Animations and timers | 60 fps on a mid-range phone; honour `prefers-reduced-motion` | Browser performance panel with both motion settings |
<!-- if narration -->
| NFR-PERF-5 | English narration starts after pressing Play | First clip starts in ≤ 500 ms on local Wi-Fi. Each clip is ≤ 250 KB. | Check file sizes and time a cold start on a phone. |
<!-- endif -->
| NFR-PERF-6 | Client messages per socket | ≤ 20 per second; excess dropped with an error code | Durable Object test that floods one socket |

## Capacity and scalability

| ID | Requirement | Target | Check |
| --- | --- | --- | --- |
| NFR-CAP-1 | Performance at the largest room | All NFR-PERF targets met with {{players.max}} seats, {{spectators.max}} spectators<!-- if tv.enabled --> and {{tv.max}} TVs<!-- endif --> connected | Full-room bot game with spectator<!-- if tv.enabled --> and TV<!-- endif --> tabs |
| NFR-CAP-2 | Concurrent rooms on one dev machine | ≥ 5 rooms playing at once without NFR-PERF-1 slipping | Bot-only load script opening 5 rooms |
| NFR-CAP-3 | Seat counts | {{players.min}}–{{players.max}} seats work on phone, PC<!-- if tv.enabled --> and TV<!-- endif --> layouts | Roster and standings at min, mid and max seats |
| NFR-CAP-4 | Stored state per room | ≤ 1 MB (snapshot + action log) for a full game at max seats | Durable Object storage size after a bot game |
| NFR-CAP-5 | Game length cap | A game ends after {{rounds.count}} rounds (hard cap {{rounds.hardCap}}) or {{maxGameHours}} hours, whichever is first; idle lobbies close after {{lobbyIdleMinutes}} minutes | Engine and Durable Object alarm tests |

## Reliability, recovery and determinism

| ID | Requirement | Target | Check |
| --- | --- | --- | --- |
| NFR-REL-1 | Deterministic engine | Same seed + same ordered actions = byte-identical state, on client and server | Replay test comparing serialized states |
| NFR-REL-2 | Existing rule sets never change behaviour | Fixed-seed games keep the same fingerprint after unrelated changes | Fingerprint test (hash of 3 seeded games) |
| NFR-REL-3 | Reconnect after a dropped socket | Same seat, same view in ≤ 3 s; retried actions apply once | Kill the socket; sequence numbers checked server-side |
| NFR-REL-4 | State persistence | Every accepted action is in Durable Object storage before it is acknowledged | Restart/evict the object mid-round; state intact |
| NFR-REL-5 | Dev-server restart | A room in progress resumes after `npm run dev` restarts | Manual: restart mid-game, rejoin |
| NFR-REL-6 | Timers | Deadlines run from Durable Object alarms, not client clocks; client shows server time with an offset | Alarm tests; clock-skewed browser check |
| NFR-REL-7 | Bad input | Every client message is validated with zod; invalid ones get an error code and change nothing | Protocol fuzz test |

## Security, fair play and privacy

| ID | Requirement | Target | Check |
| --- | --- | --- | --- |
<!-- if hiddenInformation -->
| NFR-SEC-1 | Information hiding | Anything the rules hide from a viewer never leaves the server for that viewer | One projection function per viewer role; leak test scanning every WebSocket frame |
<!-- endif -->
<!-- if !hiddenInformation -->
| NFR-SEC-1 | Projection | Every viewer gets state through one projection function; credentials and other seats' tokens never leave the server | Frame scan for tokens |
<!-- endif -->
| NFR-SEC-2 | Authority | The server decides every outcome; the client sends intents only | Code review of the protocol schemas |
| NFR-SEC-3 | Tokens | Player, host<!-- if tv.enabled -->, TV<!-- endif --> and spectator tokens are 128-bit random; the Worker stores hashes | Token generation and storage inspection |
| NFR-SEC-4 | LAN exposure | Dev server binds to the LAN only while a party runs; nothing on a public interface | `--host` flag documented; firewall check |
| NFR-SEC-5 | Secrets | API keys only in ignored `.dev.vars`, the OS keychain or GitHub/Cloudflare secrets | TruffleHog in the local gate and CI |
| NFR-SEC-6 | Personal data | Only a display name is collected; no analytics or third-party trackers | Network tab shows no outside requests during a game |
| NFR-SEC-7 | Spam limits | Per IP (or agent account): ≤ 10 rooms per hour, ≤ 10 joins per minute, ≤ 3 open rooms; empty lobbies close after {{lobbyIdleMinutes}} minutes | Script that loops creates and joins is refused past each limit |

## Usability, accessibility and devices

| ID | Requirement | Target | Check |
| --- | --- | --- | --- |
| NFR-UX-1 | Screen sizes | Phone from 360 px, PC up to 1920 px<!-- if tv.enabled -->, TV at 1920×1080 read from 3 m<!-- endif -->; no horizontal scroll | Device emulation at 360, 1440 and 1920 px |
| NFR-UX-2 | Accessibility | WCAG 2.2 AA contrast; keyboard reachable; labelled icon buttons; state never shown by colour alone | axe scan; keyboard-only playthrough |
| NFR-UX-3 | Design system | `DESIGN.md` is the visual source of truth: tokens on `:root`, dark and light mode, indigo only for interactive elements | Visual review in both schemes |
| NFR-UX-4 | Onboarding | A new player understands the rules in ≤ 2 minutes. How to Play opens on entering a room and remains available from the lobby and during play. It includes written rules<!-- if rulesVideo --> and an animated walkthrough<!-- endif -->. | Hallway test with one new player. Open How to Play again during a game. |
| NFR-UX-5 | Dialogs | Every pop-up closes with Close, Escape and a click outside, except the one-time rules gate | Manual check per dialog |
| NFR-UX-6 | Touch targets | ≥ 44×44 px on phones | Device emulation measurement |
| NFR-UX-7 | Favicon | Transparent background, legible on light and dark tabs; 16, 32 and 48 px | Inspect the served icon on both surfaces |
<!-- if rulesVideo -->
| NFR-UX-8 | Animated How to Play walkthrough | Use short, captioned, in-app scenes to demonstrate the first action, a worked round, and how the game ends and scores. Show what changes on screen as the player acts. | Review the scenes against `GAME_RULES.md` and watch a complete walkthrough at phone width. |
| NFR-UX-9 | Walkthrough playback | Start paused. Provide keyboard-accessible play, pause, replay and scene selection.<!-- if narration --> Let players mute narration.<!-- endif --> Stop playback on close. Under `prefers-reduced-motion`, use static scene states with the same captions and controls. | Exercise playback, scene changes and close by keyboard. Repeat with reduced motion enabled. |
<!-- endif -->

## Localization

| ID | Requirement | Target | Check |
| --- | --- | --- | --- |
| NFR-L10N-1 | No hard-coded text | Every UI string lives in the type-checked catalogs; required: {{languages.required}}; optional: {{languages.optional}} | Typecheck fails on a missing key |
| NFR-L10N-2 | Server sends codes, not sentences | Events, errors and rules travel as code + params, rendered on each device | Protocol review |
| NFR-L10N-3 | Rule text parity | Each rule text conveys the same information in every required language | Test over every rule template |
<!-- if gameLanguageLock -->
| NFR-L10N-4 | Game language lock | Once a game starts, every screen uses the host's game language | Room test with mixed device languages |
<!-- endif -->
| NFR-L10N-5 | Formatting | Numbers, money, times and percentages use `Intl` per locale | Formatter unit tests |
| NFR-L10N-6 | Review of machine-written text | Every new non-English string is listed for native-speaker review before a party | Generated review file checked by the gate |
<!-- if narration -->
| NFR-L10N-7 | Captioned English narration | Use the English `ex.s1`, `ex.s2`, … captions as the narration script. Keep the matching caption visible throughout each clip. Advance after the clip or, when audio is unavailable, after enough time to read the caption. Languages without recordings use their own captions.<!-- if !rulesVideo --> Provide play, pause and replay controls in How to Play and stop audio on close.<!-- endif --> | Play the English clips with captions, including after a scene jump if available. Check a missing clip and a language without recordings. |
<!-- endif -->

## Maintainability and code quality

| ID | Requirement | Target | Check |
| --- | --- | --- | --- |
| NFR-MNT-1 | Type safety | TypeScript `strict` with `noUncheckedIndexedAccess`; zero type errors | `npm run typecheck` |
| NFR-MNT-2 | Pure engine | No I/O, timers or `Math.random` in the engine; time is an explicit input<!-- if seededRandomness -->; all randomness from the seeded RNG<!-- endif --> | Lint/grep check in the gate |
| NFR-MNT-3 | Data-driven content | Rules, boards and timing are typed data checked when the module loads | Content-check tests |
<!-- if seededRandomness -->
| NFR-MNT-4 | Stable randomness | RNG call order for existing rule sets is frozen | Fingerprint test (NFR-REL-2) |
<!-- endif -->
| NFR-MNT-5 | Decisions written down | Every trade-off gets a dated line in `DECISIONS.md` | Review before each release |
| NFR-MNT-6 | Dependencies | Exact versions in the lockfile; no package newer than 14 days added on a party day | `npm ci` from the lockfile |

## Local environment and portability

| ID | Requirement | Target | Check |
| --- | --- | --- | --- |
| NFR-ENV-1 | Toolchain | Clean Windows/macOS/Linux setup in ≤ 15 minutes; Node pinned in `.nvmrc` and `engines`; Wrangler and Vite project-local | `npm ci` on a clean machine |
| NFR-ENV-2 | One-command start | `npm run dev` serves app + Worker + Durable Objects on port 5173; an explicit LAN bind enables phones | Join from a phone by QR |
| NFR-ENV-3 | Same runtime as production | Worker code runs in workerd in dev, tests and deploy; no Node-only APIs in Worker code | Worker tests run in workerd |
| NFR-ENV-4 | Origin handling | Empty `PUBLIC_ORIGIN` uses the request origin, so QR codes point at the LAN IP | QR scan from a phone |
| NFR-ENV-5 | Browsers | Latest two Chrome, Safari (iOS) and Firefox on phone and PC | Cross-browser smoke test |
<!-- if offlineLan -->
| NFR-ENV-6 | Offline LAN play | A party works with no internet: fonts, audio and scripts served locally | Disconnect the uplink and play a round |
<!-- endif -->
| NFR-ENV-7 | Hosting | From stage 2 the Worker serves `https://{{domain}}` as a Workers custom domain on the `aroncreates.com` zone; `workers_dev` is off and `PUBLIC_ORIGIN` is `https://{{domain}}` | After the first deploy, `https://{{domain}}` loads with a valid certificate and join links and QR codes use it |

## Headless mode and AI-agent access (MCP)

An AI agent can play a whole game with no browser, under the same rules and information limits as a human. The MCP server is built in stage 1, alongside the engine, because every change is play-tested through it (NFR-DONE-2). Locally `/mcp` runs with `MCP_DEV_LOGIN="1"`.<!-- if mcp --> From stage 2 it is public behind a login, and agents may take seats in real games.<!-- endif --><!-- if !mcp --> The rules do not allow agents in real games: in production `/mcp` refuses every call.<!-- endif -->

| ID | Requirement | Target | Check |
| --- | --- | --- | --- |
| NFR-MCP-1 | MCP server | Streamable HTTP at `/mcp` on the same Worker | MCP Inspector lists the tools |
| NFR-MCP-2 | Full game, headless | Every player and host action has a tool, including reading the rules | Scripted MCP client plays a full game with bots |
| NFR-MCP-3 | Same rules, same limits | Same engine and per-viewer projection as the WebSocket | Leak test over MCP responses |
| NFR-MCP-4 | Waiting without a socket | `wait_for_change` returns on a visible change or within 30 s | Agent completes a round with only waits and actions |
| NFR-MCP-5 | One schema | Tool inputs/outputs derive from the zod protocol; codes + params plus localized text; errors say how to recover | Schema snapshot test |
| NFR-MCP-6 | Latency | Tool call p95 ≤ 300 ms (excluding waits) | Timed MCP client run |
<!-- if mcp -->
| NFR-MCP-7 | Fair play | Agents labelled in the roster; host can turn agent seats off; 20 messages/s limit | Room test with an agent seat |
| NFR-MCP-8 | Login (stage 2) | Cloudflare Access Managed OAuth on `/mcp` only; browser play stays open to guests; limits tied to the account | Unauthenticated call gets 401 |
<!-- endif -->
<!-- if !mcp -->
| NFR-MCP-7 | Local only | Production `/mcp` refuses every call; `MCP_DEV_LOGIN` is never set in production | Production call gets 401/503 |
<!-- endif -->

## Observability and diagnostics

| ID | Requirement | Target | Check |
| --- | --- | --- | --- |
| NFR-OBS-1 | Structured logs | One JSON line per room event with room code and round; no tokens or names | Read the dev log after a game |
| NFR-OBS-2 | Replayable bugs | Host can export a finished game as seed + action log that replays exactly | Export + replay test |
| NFR-OBS-3 | Client errors | Uncaught errors show a toast with a code and log the room code | Throw a test error in dev |
| NFR-OBS-4 | Health view | Local-only `/api/health`; 404 in production | Hit it locally and in production |

## Assets, licensing and third-party services

| ID | Requirement | Target | Check |
| --- | --- | --- | --- |
<!-- if narration -->
| NFR-LIC-1 | Generate and bundle English narration | Generate one MP3 per approved English caption with ElevenLabs. Serve the clips as local app assets and record the caption keys, paths, voice, model and generation date in `NARRATION.md`. Regenerate affected clips when captions change. | Verify that every English scene has a clip and manifest entry. Play the walkthrough on an offline LAN. |
| NFR-LIC-2 | Generator terms | The generator's plan and attribution rules cover the intended distribution | Terms checked when the plan changes |
<!-- endif -->
| NFR-LIC-3 | Original content | Credit the inspiration ({{inspiration}}); no copied names, art or music | Review names and assets before release |
| NFR-LIC-4 | Fonts and libraries | Every bundled font and package licence allows redistribution; listed in `THIRD_PARTY.md` | `node scripts/third-party.mjs --check` |
| NFR-LIC-5 | No runtime dependencies | No external requests while playing | Same as NFR-SEC-6 |

## Quality gate

`npm run check` runs, stopping at the first failure (target ≤ 3 minutes): typecheck, engine tests (Vitest, Node), Durable Object tests (workerd), `vite build`, Playwright end-to-end game, NFR render check, third-party list check, translation review check and a TruffleHog scan. CI runs the same command on every pull request.<!-- if narration --> The narration check verifies the shipped English clips against the scene keys and size limit. Generation happens before CI and playback, so neither needs a generator key.<!-- endif -->

- Coverage floors: engine ≥ 90% lines<!-- if hiddenInformation -->; viewer projection 100% branches<!-- endif -->.
- End-to-end: one scripted game with a host, two players<!-- if tv.enabled --> and a TV<!-- endif -->; every WebSocket frame scanned.
<!-- if bots -->
- Balance: 3 seeded bot games per rule set at full capacity complete without a degenerate outcome.
<!-- endif -->

## Definition of done

| ID | Requirement | Target | Check |
| --- | --- | --- | --- |
| NFR-DONE-1 | Credentials checked | `npm run creds` reports no MISSING item at the start of each work session | Script output |
| NFR-DONE-2 | Played by agents | Every game feature, rule change or UI flow is played to the end through `/mcp` by 2–4 subagents in separate seats (`playtest` skill) | `playtests/YYYY-MM-DD-<topic>.md` exists for the change |
| NFR-DONE-3 | Findings closed | No open blocking finding in the change's playtest; rules questions answered by the owner | Playtest file review |
| NFR-DONE-4 | Gate green | `npm run check` passes locally and in CI | CI status on the pull request |

## Versioning and backup, by stage

| Stage | When | Git | Versioning | Backup |
| --- | --- | --- | --- | --- |
| 1. Local development | Built and played on one machine and its LAN | Recommended | Not required | Not required |
| 2. Shared or hosted | Code shared, or deployed to `{{domain}}` | Public repo, protected `main`, CI runs the gate | `package.json` version + GitHub link in the footer, tagged releases | The remote repository; a clean clone passes the gate |

## Phone smoke test

1. Open the LAN address on a phone and create a room.
2. Scan the QR code on a second phone and join.
<!-- if tv.enabled -->
3. Pair a TV and check it is readable from 3 m.
<!-- endif -->
4. Dismiss the rules gate; written rules stay reachable.
5. Play three rounds with at least {{players.min}} seats.
6. Lock a phone or drop Wi-Fi, reconnect, resume the same seat.
7. Finish the game; check results on every screen and export the replay.
8. Check both themes<!-- if offlineLan --> and play one round with no internet uplink<!-- endif -->.
