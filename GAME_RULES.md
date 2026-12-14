# Game rules

<!--
  THIS FILE IS THE INPUT and the highest authority in the repository below the owner.
  Compiled on 2026-12-12 from the owner's existing Nightfall README.md and PLAN.md (the rules the app
  already implemented) and the owner's answers when the project moved onto the party-game template.
  Only the owner changes these rules; the code follows them.
-->

## 1. Summary

- **Name:** Nightfall
- **One-line pitch:** A phone companion for hidden-role social deduction games: the Storyteller runs the grimoire, night order, nominations and votes, and every player's phone shows only what that player may know.
- **Inspired by:** Blood on the Clocktower (The Pandemonium Institute). Nightfall ships an original character set; official characters, texts, icons and scripts are used only from The Pandemonium Institute's toolmaker release under their Community Created Content Policy, with credit (see §6 and §7).
- **Production domain:** nightfall.aroncreates.com

## 2. Table

- **Players:** min 5, max 20 (up to 15 dealt from the bag, plus up to 5 Travellers). The Storyteller may run smaller test tables of 3 or more; the setup counts then follow the 5-player row.
- **Storyteller:** exactly one per room. The Storyteller is not a seat: they see everything and decide every ruling.
- **Spectators:** allowed, max 8. They see only the public town square.
- **TV board:** yes; max 4 TVs per room. The TV shows the public town square.
- **Bots:** no. Nightfall is a talking game; seats are people or labelled AI agents.
- **AI agents (MCP):** allowed. Agent seats are labelled, and the Storyteller can turn agent seats off.

## 3. Flow and timing

- **Rounds:** alternating nights and days until a team wins or the Storyteller declares a winner. Safety cap: 30 days.
- **Timing model:** `turn-based`. The Storyteller paces every phase by hand; there are no deadlines or timers.
- **Maximum game length:** 6 hours.
- **Latency sensitivity:** low. Votes are counted when the Storyteller closes the vote, not by arrival time.

## 4. Rules (authoritative)

### 4.1 Setup

- Teams: Good (Townsfolk + Outsiders) against Evil (Minions + one Demon).
- The Storyteller creates a room; players join with a name and the room code (or the QR code). The Storyteller orders the seats to match the real circle, clockwise.
- Setup counts by player count (Travellers are outside the counts; players beyond 15 must be Travellers):

  | Players | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12 | 13 | 14 | 15 |
  |---|---|---|---|---|---|---|---|---|---|---|---|
  | Townsfolk | 3 | 3 | 5 | 5 | 5 | 7 | 7 | 7 | 9 | 9 | 9 |
  | Outsiders | 0 | 1 | 0 | 1 | 2 | 0 | 1 | 2 | 0 | 1 | 2 |
  | Minions | 1 | 1 | 1 | 1 | 1 | 2 | 2 | 2 | 3 | 3 | 3 |
  | Demon | 1 | 1 | 1 | 1 | 1 | 1 | 1 | 1 | 1 | 1 | 1 |

- The Storyteller picks exactly one character per non-Traveller player (by hand or at random to the recommended counts) and deals them at random. Players reveal their character on their own phone.
- The built-in character set is Nightfall's own (original). The Storyteller may instead import a script in the official Script Tool format, including the official editions and community scripts from the bundled copy of The Pandemonium Institute's release.
- Demon bluffs: 3 good characters not in play. The Sleepwalker believes it is a Townsfolk not in play, which is never offered as a bluff.

### 4.2 A round

- **First night:** with 7 or more non-Traveller players, Minions learn the Demon and each other, and the Demon learns its Minions and 3 bluffs. Then characters wake in night order.
- **Each later night:** characters wake in night order; the Demon kills.
- The Storyteller can put a choice on a player's phone ("Ask player to choose") or choose for them, reads a suggested true answer, edits it when the player is malfunctioning, and sends the information privately.
- **Dawn:** the app proposes deaths from the night (respecting protection, the Sentinel, the Lucky One and curses); the Storyteller can toggle them, then starts the day.
- **Day:** deaths are announced. The Storyteller opens nominations. A living player may nominate once per day; each player may be nominated once per day; dead players cannot nominate or be nominated. A player may nominate themselves. Players send nominations from their phone and the Storyteller opens each vote.
- **Voting:** voting is public: every phone sees the live hands. Living players vote freely. Each dead player has one ghost vote for the rest of the game (the Storyteller can switch this off as a house rule). A nominee goes on the block with votes ≥ half the living players (rounded up) and more than any earlier nominee that day. A tie with the block clears it, and later nominees must beat the tied count.
- **Execution:** at most one per day, at the end of the day, of whoever is on the block. An execution that does not kill (a ruling) still counts.
- **Travellers:** chosen in the lobby, or joining mid-game (the Storyteller seats them). Their character is public; their alignment is secret; an evil Traveller learns the Demon. **Exile:** any player, alive or dead, may call for a Traveller's exile; it needs support from half of all players (rounded up, dead included), spends no ghost vote, can happen any number of times per day (each Traveller once) and never uses up the day's execution.
- **Fabled and Loric:** when in play they are shown to everyone. Bootlegger rules and jinxes from an imported script are public; a script with jinxes brings in the Djinn.
- The Storyteller may override anything at any time: character, "thinks they are", alignment, alive, ghost vote, drunk, poisoned, cursed, protected, reminder tokens, private messages, phase jumps and declaring the winner.

### 4.3 Scoring, end and ranking (including ties)

- Good wins when the Demon dies (and no Heir takes over).
- Evil wins when only 2 non-Traveller players are alive.
- The Storyteller may declare either team the winner.
- If the safety cap of 30 days is reached, the game ends with no winner.
- At the end every phone reveals every character (and what each player thought they were).

### 4.4 Randomness

Random picks (dealing, the random selection, bluffs, the Sleepwalker's character, suggested answers and the Witness's information) come from a per-room seed so a game replays exactly.

### 4.5 Built-in characters

| Character | Team | Ability (summary of the in-app text) |
|---|---|---|
| Archivist | Townsfolk | First night: learns one character in play and one not in play. |
| Twin | Townsfolk | First night: learns one other good player. |
| Census Taker | Townsfolk | First night: learns how many evil players sit among the 3 to their left. |
| Cartographer | Townsfolk | Each night: chooses a player, learns how many of their living neighbours are evil. |
| Oracle | Townsfolk | Each night: chooses 2 players, learns whether either is a Minion. |
| Herbalist | Townsfolk | Each night except the first: chooses another player; the Demon cannot kill them tonight. |
| Tracker | Townsfolk | Each night except the first: chooses a player, learns whom they chose tonight. |
| Gravedigger | Townsfolk | Each night except the first: learns the alignment of today's executed player. |
| Witness | Townsfolk | When they die, they learn one evil player. |
| Sentinel | Townsfolk | The first time the Demon chooses them, nobody dies that night. |
| Duelist | Townsfolk | Once per game, by day: publicly challenges a player; a Minion dies. |
| Magistrate | Townsfolk | Their vote counts as two. |
| Sleepwalker | Outsider | Believes they are a Townsfolk; their ability does not work and their information may be false. |
| Hothead | Outsider | If they nominate a good player, they die immediately. |
| Lucky One | Outsider | The first time they would die, they do not. |
| Debtor | Outsider | If executed, the Demon may kill twice tonight. |
| Hexer | Minion | Each night: chooses a player whose ability malfunctions tonight and tomorrow. |
| Whisperer | Minion | Each night: chooses a player, learns their character. |
| Mimic | Minion | May register as good and as a Townsfolk. |
| Heir | Minion | If the Demon dies while 5 or more players are alive, becomes the Demon. |
| Shade | Demon | Each night except the first: chooses a player who dies. |
| Hollow | Demon | Each night except the first: chooses a player who dies; once per game may choose 2. |
| Wanderer | Traveller | Once per game, at night: learns a player's alignment. |
| Peddler | Traveller | Each night except the first: protects another player from the Demon. |

## 5. Hidden information

| State | Owner sees | Others see | Spectators / TV see | Revealed when |
| --- | --- | --- | --- | --- |
| A player's character and alignment | Their own (or the character they think they are) | No | No | Game over (Storyteller always) |
| Traveller character | Yes | Yes | Yes | Immediately |
| Traveller alignment | Yes | No | No | Game over |
| Evil team info and bluffs | Minions / Demon / evil Travellers, their own | No | No | Game over |
| Night choices and the information sent | The chooser and the recipient | No | No | Never (Storyteller only) |
| Private messages | Recipient | No | No | Never |
| Drunk, poisoned, cursed, protected, reminders, "thinks they are" | No | No | No | "Thinks they are" at game over |
| Requests sent to the Storyteller | The requester (pending or not) | No | No | When the Storyteller opens the vote |
| Votes (hands) | Yes | Yes | Yes | Live, as hands are raised |
| Seating, alive/dead, ghost votes, nominations, the block | Yes | Yes | Yes | Live |
| Script, Fabled/Loric in play, jinxes, bootlegger rules | Yes | Yes | Yes | Live |

## 6. Languages and presentation

- **Required languages:** en, hu
- **Optional languages:** none
- **Same language for the whole table once a game starts?** no: each device picks its own language from the top bar (defaults to the browser language). System messages and built-in characters are shown in each phone's own language; text the Storyteller types and characters from imported scripts appear as written.
- **Generated English narration:** yes.
- **Animated How to Play walkthrough:** yes. Show joining and revealing a character, a night (a choice on the phone and private information), a day (nomination, the live vote, the block and the execution) and how each team wins.
- **Must work with no internet on the LAN:** yes, including the bundled official release copy and the join QR code.
- **Visual mood:** candlelit night: deep violet-black, warm candle gold for actions, blue for good and red for evil, always with a word or icon next to the colour.

## 7. Overrides of the baseline NFR

| NFR ID (or NEW) | Change | Reason |
| --- | --- | --- |
| NFR-LIC-3 | Official Blood on the Clocktower material is bundled and shown, with credit | The owner's call: the app mirrors The Pandemonium Institute's toolmaker release under their Community Created Content Policy (§1). Nightfall's own built-in set stays original. |
| NFR-UX-3 | Candle gold, not indigo, marks interactive elements | §6 visual mood. |

## 8. Open questions

- none
