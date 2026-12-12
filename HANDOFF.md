# Nightfall — Claude handoff

Branch `template-stack`. Migration checkpoint `82da44a` includes the replacement app, not just legacy deletions. Compare against that commit to review acceptance fixes. Do not edit GAME_RULES.md to match implementation.

## Acceptance notes

- `f6aae4b`: setup limits, small tables, Demon bluffs, Lucky One and Debtor. Review the small-table interpretation in DECISIONS.md. [Load test](playtests/load.md): local p95 11 ms single room, 53 ms across five full rooms.
- `18ced04`: [browser QA](playtests/browser.md) and mobile regressions. Local `npm run check` and Wrangler dry-run passed. Verify the separate Cloudflare Workers Builds check, not just GitHub quality, on [PR #2](https://github.com/aronbodogai/nightfall/pull/2).
- [Completed MCP playtest and replay](playtests/2026-12-12-template-stack.md): LLSL, Good won. Pace the shared dev principal; FKJC and GXMX were incomplete. Display `data.rendered.character`, not raw ability strings.
- GitHub quality passed on `18ced04`; [Cloudflare build](https://dash.cloudflare.com/d846e8fcdb1aeb45d512a25ded154475/workers/services/view/nightfall/production/builds/91bddf3c-33a9-44d7-abeb-ccf97e189841) failed. Builds log API returned HTTP 403 (12004). Inspect the latest dashboard log before changing deployment configuration. Do not merge on a dry run alone.
- Physical-device checks still needed: actual offline Wi-Fi game, iOS Safari, phone latency, and TV readability. Browser emulation is not a substitute.

## Resume here

- On Windows Git Bash, if `npm run creds` falsely reports missing identity and “Access is denied”, use `export PATH="/c/Program Files/Git/cmd:$PATH"` first. The bundled Git is inaccessible to Node subprocesses. No identity change needed.
- Run `npm run creds`, then `npm run check`. The gate warns but does **not** fail on missing scene 9. See NARRATION.md for the matching voice, caption and credit reset; do not substitute a different voice or commit credentials.
- Regenerate translation review with `node scripts/translation-review.mjs` after catalog edits. Native Hungarian review is separate.
- Check `playtests/` for evidence and outstanding acceptance issues. A green build alone is not release approval. Show the UI to the owner before deployment.
