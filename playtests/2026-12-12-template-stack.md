# Template migration — local MCP acceptance, 2026-12-12

**LLSL: Good won on day 1.** Four independent agent seats used only the local MCP client: Iris (careful), River (newcomer), Finn (aggressive), Jade (rules lawyer). All used the same scripted yes-vote policy; this tested transport and outcomes, not strategy. No bots. Each client read the rules, joined, used `wait_for_change`, and cast a vote.

The Storyteller randomly selected and dealt Sentinel, Heir, Shade and Twin using the adapted four-seat setup. After a short night (no individual prompts), the host opened nominations and the vote from p1 against p3. All four agents voted yes. Execution killed the Shade; with fewer than five alive the Heir did not succeed. No manual victory declaration.

[Anonymized export](LLSL.json): seed 707358494, 16 actions. Replaying with `replay(initial.seed, initial.agentsAllowed, actions)` matched every host game field compared after normalizing names to the export's Player N labels and excluding the unprojected RNG. Host p95 104.48 ms over 15 non-wait calls, excluding intentional pacing.

## Findings

All four clients exited normally, saw Good win and reported no premature disclosure of other roles. Finn (Sentinel) and Jade (Twin) won; River (Heir) and Iris (Shade) lost. No blocking finding in this scripted run.

- **Minor wording:** the rules overview describes normal 5–20 player games; GAME_RULES §2 explicitly permits smaller test tables. Explain this exception when starting an agent test.
- **Minor harness friction:** the scratch client dumped keys and raw `view.me.role`, where built-in ability text is intentionally blank. Use `data.rendered.character` for the localized description (src/worker/mcp.ts), `view.vote.nominee` for the target and the rendered announcement for the ruling. Role definitions and ordering metadata are not private assignments. The host skipped the Twin information step; its delivery was not tested.

- **Harness interruption:** FKJC stopped at two seats before play. Not counted.
- **Harness rate limit:** GXMX reached four seats but `random_selection` returned `rate_limit`. Local clients share the same 20 requests/s principal. Spacing calls 350 ms per player and 450 ms for the host resolved it without changing server limits.
- **Scope:** this short game does not exercise every character or screen. See engine regressions, [browser QA](browser.md) and [load test](load.md) for complementary evidence.

## RFRE — earlier run with night prompts (2026-12-12)

Four free-playing agent seats (Ada careful, Bo aggressive, Cili newcomer in Hungarian, Dez rules lawyer) on Cartographer, Witness, Whisperer and Shade. **Evil won on day 2** (two players left). Night 1 prompted the Whisperer and the Cartographer; day 1 Dez nominated Bo, 3 yes of 2 needed, Bo executed; night 2 the Shade killed its own Minion. The anonymized export (47 actions) replays to the same final state: phase over, Evil, same characters and deaths.

| Finding | Severity | Outcome |
| --- | --- | --- |
| Storyteller and prompted player's `read_view`/`wait_for_change` returned JSON-RPC Internal error while a night prompt was open: the prompt stored raw role refs that failed the view schema | **Blocking** | Fixed: prompts carry `roleOnly`/`abilityOnly` messages; engine regression test "keep every projection valid while a player has a prompt". Room repaired and the game played to the end on the fix. |
| Rendered MCP prompt ended in English ("choose 1–1 (promptId N)") for Hungarian readers | Minor | Fixed: `ui.mcpChoose` in both catalogs. |
| View `version` went "backwards" and repeated earlier values | Minor (docs) | By design, a fingerprint of the seat's view. The `wait_for_change` description now says to compare for equality only. |
| `nominate`, `exile` on impossible targets return ok and the refusal arrives in the inbox | Minor | Unchanged: matches the old app, where the Storyteller-facing request flow refuses with a reason message. Agents must read the inbox. |
| A pending nominate request stays after someone else's nomination of the same player opens | Minor | Unchanged; the player can cancel it. Logged for the owner. |
| `duel` from a non-Duelist creates a request | Not a bug | Claiming is public; the Storyteller resolves or drops it (GAME_RULES Duelist). |
| Bo reported never seeing his Cartographer prompt | Not reproduced | The export shows prompt id 3 in Bo's projected view for 6.7 minutes before the Storyteller chose for him; his client missed it. |
| Cili's night 2 `answer` got `no_prompt` | Host error | The Storyteller moved to dawn right after prompting her. |
| Action tools reply "Done." in English | Minor | Action tools take no language; the codes are language-neutral. |
| 4-player table although the overview says 5–20 | Not a bug | GAME_RULES §2 allows test tables of 3+; same note as LLSL. |
| Shared scratch folder let agent clients read each other's token files | Harness | Give each player agent its own folder in future playtests. |

No hidden information appeared in any player view before the end-of-game reveal.
