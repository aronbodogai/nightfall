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
