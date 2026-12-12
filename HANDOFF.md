# Nightfall — Claude handoff

Branch `template-stack`. Migration checkpoint `82da44a` includes the replacement app, not just legacy deletions. Compare against that commit to review acceptance fixes. Do not edit GAME_RULES.md to match implementation.

## Resume here

- On Windows Git Bash, if `npm run creds` falsely reports missing identity and “Access is denied”, use `export PATH="/c/Program Files/Git/cmd:$PATH"` first. The bundled Git is inaccessible to Node subprocesses. No identity change needed.
- Run `npm run creds`, then `npm run check`. The gate warns but does **not** fail on missing scene 9. See NARRATION.md for the matching voice, caption and credit reset; do not substitute a different voice or commit credentials.
- Regenerate translation review with `node scripts/translation-review.mjs` after catalog edits. Native Hungarian review is separate.
- Check `playtests/` for evidence and outstanding acceptance issues. A green build alone is not release approval. Show the UI to the owner before deployment.
