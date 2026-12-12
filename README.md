# Nightfall

A phone companion for hidden-role social deduction games in the style of Blood on the Clocktower. One Storyteller runs the grimoire, the night order, nominations and votes from their own device; every player's phone shows only what that player may know. Spectators and up to four TVs show the public town square. AI agents can take labelled seats through MCP.

The rules are in [GAME_RULES.md](GAME_RULES.md); the owner's calls and interpretations in [DECISIONS.md](DECISIONS.md); the quality targets in [NON_FUNCTIONAL_REQUIREMENTS.md](NON_FUNCTIONAL_REQUIREMENTS.md) (generated, do not edit); the look in [DESIGN.md](DESIGN.md).

## Play

Production: <https://nightfall.aroncreates.com>.

On a local network:

```sh
npm ci
npm run dev -- --host
```

Use Node 24.16.0 (`.nvmrc`). Open the printed LAN address on the Storyteller's device and choose **Create a room**. Players scan the QR code or enter the 4-letter room code with their name. Allow port 5173 on the private network while playing, and stop the dev server afterwards. Everything, including the bundled official release and the QR code, works without internet.

- **Storyteller:** seat the players (↑ ↓, 🧳 for Travellers), pick characters (**Random pick** or tap them), **Deal**, **Start the game**, then walk the **Night** order, run the **Day** (accept nomination requests, open and count votes, end the day) and declare the winner from **More**.
- **Players:** tap **Character** to see your role in secret, answer night prompts, ask to nominate, raise your hand during votes, and read the Storyteller's messages in **Inbox**.
- **TV:** on the Storyteller's device choose **More → Get a TV pairing code**, open `/tv` on the TV and enter the room code and the pairing code.
- **How to Play:** opens once per room on every phone and stays in the top bar: nine captioned scenes with English narration, and the written rules. Each device picks its own language (English or Hungarian).

## Characters and scripts

Nightfall ships an original built-in set of characters. **Characters → Import a script** also loads:

- **Official editions** (Trouble Brewing, Bad Moon Rising, Sects & Violets) and the **community scripts** of The Pandemonium Institute's toolmaker release, from the copy bundled in `public/official/`. Refresh it with `node scripts/sync-official.mjs`, which records the release commit in `public/official/manifest.json`.
- **Your own script** in the official Script Tool format, from a URL, a file or pasted JSON. Scripts that list only character ids use the **character library** (load the official one, or import your own character list, night sheet or jinx list). A script with jinxes brings in the Djinn.

Blood on the Clocktower is a trademark of The Pandemonium Institute. Nightfall is unofficial community content made under their Community Created Content Policy. The files in `public/official/` are © The Pandemonium Institute and the script authors and are not covered by the MIT license; see `public/official/NOTICE.md`.

## Quality gate

See the [migration handoff for Claude and maintainers](HANDOFF.md) for acceptance results, environment notes and remaining release checks.

```sh
npx playwright install chromium
npm run check
```

`npm run check` runs the NFR render check, the type check, engine tests (Vitest, Node), Durable Object and MCP tests (workerd), the production build, the narration check, a Playwright game with five phones, a spectator and a TV (with WebSocket frame scanning for leaks), the third-party list, the translation review and a TruffleHog scan. Install TruffleHog 3.100.1 from its [official release](https://github.com/trufflesecurity/trufflehog/releases/tag/v3.100.1), put it on `PATH` or set `TRUFFLEHOG_PATH`. With Chrome installed, `PLAYWRIGHT_CHANNEL=chrome` uses it for the browser tests.

Every session starts with `npm run creds`. A feature is done only after a playtest through the local MCP server (`game-local` in `.mcp.json`) written up in `playtests/`; see [AGENTS.md](AGENTS.md).

## Release

Cloudflare Workers Builds deploys `nightfall.aroncreates.com` from `main` (`npm run build`, then `npm run deploy`). GitHub Actions runs the required `quality` check on every pull request. `/mcp` is guarded by a Cloudflare Access application with Managed OAuth; the build passes `CF_ACCESS_TEAM_URL` and `CF_ACCESS_AUD` to the Worker. Browser play stays open to guests.

## License

MIT for the code. Official Blood on the Clocktower material in `public/official/` is excluded (see above). Rules narration · elevenlabs.io (see [NARRATION.md](NARRATION.md)).
