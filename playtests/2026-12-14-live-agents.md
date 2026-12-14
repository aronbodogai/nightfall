# Live agent playtests — 2026-12-13/14

Three rooms on the production site (`nightfall.aroncreates.com`), players driven by Claude subagents through the
"Aroncreates MCP" connector (`/mcp` behind Cloudflare Access), then one local game on this branch.

| Room | Storyteller | Seats | Result |
| --- | --- | --- | --- |
| TZGW | the owner (browser) | owner + 3 Opus agents | never left the lobby: 4 players, the rules need 5 |
| XZLF | the owner (browser) | 5 Haiku agents | evil won on day 2 (Shade killed two on night 2) |
| CCEZ | Claude (owner's Chrome, host screen) | 5 Haiku agents | evil won on day 3 (Hollow killed its own Minion) |
| QAGN (local, this branch) | Claude (in-app browser, host screen) | 5 Haiku agents via `game-local` | evil won on night 4 (Shade killed three, no executions) |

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

## Local verification run (QAGN)

Bag: Twin, Cartographer, Oracle, Mimic, Shade. Seats: Ben (aggressive) Shade, Eli (careful) Oracle, Cleo (newcomer)
Twin, Ana (careful) Cartographer, Dov (rules lawyer) Mimic. Every seat played to the end and got the reveal. Only error
code: `no_vote` (Dov voting with no vote open, on purpose). No hidden information before the reveal, no stuck rounds.

Checked on the host screen: the current step scrolled into view after Next; Picks 2 showed "Changed from the usual 1"
and cleared at 1; Ask turned into a plain "Ask again" after an answer; Send turned into "✓ Sent"; "Information not
sent yet." showed until sent. On day 1 Ben and Dov both asked to nominate Eli; accepting Ben's removed Dov's.

Agents: `wait_for_change` with no change returned `{ unchanged, version, serverNow, lastSeq }` (~100–150 bytes);
changes ~2.5–6 KB. Each agent used ~175–195k tokens over ~17 minutes, most of it the rules and the first full views.

New findings (not blocking, for the owner):
- A request row can be replaced under the cursor: Ben swapped his request (Dov to Cleo) as the host clicked Accept.
  A short lock after a row changes, or naming the request in the button, would prevent a wrong accept.
- Refusals are asynchronous: `nominate` while closed, on an already-nominated player, or `exile` on a non-Traveller
  return `ok` and the refusal arrives later in the inbox. A second `nominate` silently replaces the pending one.
- After the game ends the host stays on the Night tab with "It is not night."; it should show the result.
- The Picks select has no accessible label (read as "1").
- `me.canVote` is false for a dead player with a ghost vote while their seat shows `canVote: true` (Eli).
- `raised: false` cannot be told apart from "has not voted"; same as the host grid.
- Agents cannot talk, so the Twin could not share "Ana is good"; every game so far ended with no execution or a
  random one.
- `setup` counts and the whole script go to every seat; the rules do not say the bag is secret (owner's call).
- Rules questions: can a dead nominee be executed (Dov nominated dead Eli); can a player nominate themselves.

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
