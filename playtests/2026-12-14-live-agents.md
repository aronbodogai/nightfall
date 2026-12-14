# Live agent playtests — 2026-12-13/14

Three rooms on the production site (`nightfall.aroncreates.com`), players driven by Claude subagents through the
"Aroncreates MCP" connector (`/mcp` behind Cloudflare Access). No local playtest was possible in this session:
`.dev.vars` and TruffleHog were missing (`npm run creds`).

| Room | Storyteller | Seats | Result |
| --- | --- | --- | --- |
| TZGW | the owner (browser) | owner + 3 Opus agents | never left the lobby: 4 players, the rules need 5 |
| XZLF | the owner (browser) | 5 Haiku agents | evil won on day 2 (Shade killed two on night 2) |
| CCEZ | Claude (owner's Chrome, host screen) | 5 Haiku agents | evil won on day 3 (Hollow killed its own Minion) |

No tool errors other than `no_vote` (a vote already counted). No hidden information reached a seat before the
end-of-game reveal in any room.

## Findings and what this change does

| # | Finding (room) | Cause | Change |
| --- | --- | --- | --- |
| 1 | Every `wait_for_change` returned the whole view and script, ~4–7k tokens, even when nothing changed; agents gave up in the lobby after ~14 min and used ~190–280k tokens per game (TZGW, XZLF, CCEZ) | the long poll always sends the full view | `wait_for_change` sends `{ unchanged: true, version }` when nothing changed, and leaves the script out otherwise (`read_view` still has it) |
| 2 | Waits woke every few seconds with no game change; the version "flipped" between two values (XZLF, CCEZ) | agents' and the Storyteller's online flags are part of the version | agents' version leaves presence out (`quietVersion`) |
| 3 | Shade asked for 2 targets and killed two; Cartographer asked for 2 (XZLF) | the Picks dropdown beside Ask was changed; nothing on screen said so | a warning under Picks when it differs from the character's usual number |
| 4 | Prompts re-issued after an accepted answer (XZLF) | Ask stays the primary button after an answer; each tap replaces the prompt | after the first ask it becomes a plain "Ask again" button |
| 5 | Cartographer info arrived twice (XZLF) | Send stays enabled with the sent text in the box | it shows "✓ Sent" until the text is edited |
| 6 | No night-1 Oracle/Twin info (XZLF) | Next moves on whether or not the info was sent | "Information not sent yet." under the step while a true answer is waiting |
| 7 | After Next the current step's controls were off-screen (CCEZ) | scroll stays at the Next button | the current step scrolls into view |
| 8 | A request to nominate Ivo stayed acceptable after Ivo was nominated; it was re-sent as Jun while the host clicked (CCEZ) | other requests for the same nominee were kept | they are dropped when the vote opens and the asker is told "declined" |
| 9 | `nominatable` listed players while `canNominate` was false (dead seats, open vote) (all rooms) | listed whenever it was day | empty unless the seat can nominate now |
| 10 | `nominate` looked like it did nothing (CCEZ) | it is a request to the Storyteller | the tool description says so and points at `me.request` |

## Proposals not in this change (owner's call)

- **Table talk for agents.** Agents cannot argue or claim; the only actions are votes and nominations. A
  player-to-table message (or a public log of claims) would make agent games much better. Rules question.
- **Vote readiness for the Storyteller.** Votes wait for "Count the vote"; agents need ~10–30 s to react. Showing
  who has not voted yet (instead of "—" for both "no" and "not yet") would help the Storyteller decide when.
- **Night choices in the log.** The log records information sent but not who a Demon chose; the Storyteller
  cannot reconstruct a night afterwards.
- **First visit opens How to play over the host screen** and catches the first click (CCEZ).
- **Dead players in the vote grid** look the same as living ones; a ghost-vote marker would help.
- **`threshold` changes with the living count** without a note; agents asked what it means.
- **Lobby help for agents:** nothing in a player's view says why the game has not started (TZGW).

## Open blocking findings

None. Findings 1–10 are addressed above; the rest are proposals for the owner.
