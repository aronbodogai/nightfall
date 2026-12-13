# Nightfall design system

A candlelit night: deep violet-black surfaces, warm candle gold for everything you can press, blue for good and red for evil. Colour never stands alone: good, evil, dead, raised hands and connection always carry a word or an icon. System fonts only, so the game works on the LAN with no internet.

## Tokens

Defined on `:root` in `src/client/styles.css`. The theme starts from `prefers-color-scheme`; the top-bar button saves an override per device (`nightfall.theme`).

| Role | Dark | Light |
| --- | --- | --- |
| Canvas `--bg` | `#121016` | `#f6f1e7` |
| Surface `--panel` | `#1d1a23` | `#fffaf1` |
| Raised `--panel2` | `#27232f` | `#efe7d8` |
| Border `--line` | `#3a3443` | `#d7cbb5` |
| Primary text `--text` | `#ece6f2` | `#1f1a24` |
| Secondary text `--muted` | `#a59cb3` | `#5f566b` |
| Candle gold (interactive) `--accent` | `#c9a24a` | `#8a6514` |
| Good `--good` | `#4f8fe8` | `#1f5fbf` |
| Evil `--evil` | `#d6474b` | `#b3262b` |
| Connected / yes `--ok` | `#3fae6a` | `#1f7a45` |
| Warning `--warn` | `#e0a030` | `#8a5a00` |

Radii: 10–12 px controls, 14 px panels (`--radius`), 18–20 px role cards and sheets. Spacing on a 4 px grid. Touch targets 48 px (`--tap`).

## Rules

- Candle gold only for interactive elements and the current step (overrides the template's indigo, GAME_RULES §7).
- Team colour always comes with the team word or icon (🏠 Townsfolk, 🌀 Outsider, 🗡 Minion, 😈 Demon, 🧳 Traveller).
- Dead seats are greyed, struck through and marked 💀; raised hands show ✋ and the word "yes".
- Usable at 360 px; the TV board (`.board.tv`) scales text with the screen for 3 m reading.
- Under `prefers-reduced-motion` the walkthrough shows each scene without animation and the character card does not pop.
- Character art comes from the bundled official copy or the built-in emoji icon; imported custom scripts may link their own art.

## Screens

- **Home:** join with name and room code, watch as a spectator, create a room as Storyteller (agents on or off), resume saved rooms, How to Play, credits and licence notice.
- **Storyteller:** tabs Players/Grimoire (seating, QR and LAN links, per-player sheet with character, alignment, flags, reminders and private messages), Characters (script import, bag counts, random pick, deal, start, Fabled), Night (night order with prompts, suggested true answers and dawn deaths), Day (requests, open/count votes, exile, end the day), Log (broadcast), More (TV pairing, agents, ghost votes, phase jumps, declare winner, new game, export).
- **Player:** tabs Town (circle, live vote, nominate/exile/duel requests), Character (hidden role card, evil team, night prompt), Script, Inbox, Notes (device only).
- **How to Play:** opens once per room on each phone and stays in the top bar. Nine captioned scenes with play, pause, replay, volume, mute and scene buttons, then the written rules. See `NARRATION.md`.
- **Spectator and TV (`/tv`):** the public town square, the live vote, today's nominations and, at the end, every character.
