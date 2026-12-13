# Nightfall — Claude handoff

Branch `template-stack`. Migration checkpoint `82da44a` includes the replacement app, not just legacy deletions. Compare against that commit to review acceptance fixes. Do not edit GAME_RULES.md to match implementation.

## Acceptance notes

- `f6aae4b`: setup limits, small tables, Demon bluffs, Lucky One and Debtor. Review the small-table interpretation in DECISIONS.md. [Load test](playtests/load.md): local p95 11 ms single room, 53 ms across five full rooms.
- `18ced04`: [browser QA](playtests/browser.md) and mobile regressions. Local `npm run check` and Wrangler dry-run passed. Verify the separate Cloudflare Workers Builds check, not just GitHub quality, on [PR #2](https://github.com/aronbodogai/nightfall/pull/2).
- [Completed MCP playtest and replay](playtests/2026-12-12-template-stack.md): LLSL, Good won. Pace the shared dev principal; FKJC and GXMX were incomplete. Display `data.rendered.character`, not raw ability strings.
- **Cloudflare build diagnosed (2026-12-13):** the failing `Workers Builds: nightfall` check is a branch Preview build. Previews are enabled for this Worker and run `npx wrangler preview`, which stops with "Your Wrangler configuration needs a `previews` block" (Durable Objects also need preview isolation). The production trigger (main) is still the legacy one: empty build command and `npx wrangler deploy`, so merging would deploy without the Vite build. Applied with the owner's OK on 2026-12-13, matching Time Budget: production build `npm run build`, deploy `npm run deploy`, `NODE_VERSION=24.16.0`, build cache on, previews off. `npm run deploy -- --dry-run` passes locally. The first real Workers build runs on merge to `main`; verify the live site afterwards. Cloudflare Access app **Nightfall MCP** guards `nightfall.aroncreates.com/mcp` with Managed OAuth (dynamic client registration for claude.ai/claude.com callbacks and localhost), allow policy "Nightfall MCP - Allowed players" (owner only; add players there). The production deploy passes `CF_ACCESS_TEAM_URL` and `CF_ACCESS_AUD` from the build variables. `main` is protected: PR required, `quality` must pass, admins included.
- Physical-device checks still needed: actual offline Wi-Fi game, iOS Safari, phone latency, and TV readability. Browser emulation is not a substitute.

## Resume here

- On Windows Git Bash, if `npm run creds` falsely reports missing identity and “Access is denied”, use `export PATH="/c/Program Files/Git/cmd:$PATH"` first. The bundled Git is inaccessible to Node subprocesses. No identity change needed.
- Run `npm run creds`, then `npm run check`. The gate warns but does **not** fail on missing scene 9. See NARRATION.md for the matching voice, caption and credit reset; do not substitute a different voice or commit credentials.
- Regenerate translation review with `node scripts/translation-review.mjs` after catalog edits. Native Hungarian review is separate.
- Check `playtests/` for evidence and outstanding acceptance issues. A green build alone is not release approval. Show the UI to the owner before deployment.
