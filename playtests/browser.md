# Browser QA — 2026-12-12

**All reported findings cleared on retest.** Local lobby smoke test, not a full game or compliance audit.

## Regression and retest

- `test/e2e/mobile.spec.ts` failed before the fix: undersized targets, nav overflow of 66/26 px at 320/360, both contrast checks below 4.5:1 and role text `Chefi`. After the CSS and role markup changes: **1 passed (1.9 s)**; `tsc --noEmit` passed. Used Vite CLI `--host localhost --port 5188 --strictPort --bypass-lock` with `CLOUDFLARE_ENV=e2e` and a scratch Playwright config pointing only there.
- Compact controls and links now meet the 44×44 minimum in the tested flows (checkbox measured by clickable label). More is fully visible at both widths; at 360 its right edge is 360 and tapping opens TV controls. Removing author opacity passed 4.5:1 in both themes. The decorative `i` is now CSS-generated inside an aria-hidden span; “About Chef” remains the accessible name.
- Repeated the checks below. Chromium axe reported **zero violations** on all five sampled screens in both themes. Keyboard, local import and narrow layouts passed in all three engines; Chromium host and player reconnected. Only expected socket errors during simulated outage; no external attempts. Ran dark room checks separately to avoid the local creation limit.

## Original findings (resolved)

- **Blocking AA — contrast (UX-2).** Characters → Import a script: axe flagged 16 community author labels (`.scriptbtn > span`) per theme. First 12 px sample: 2.76:1 light, 3.33:1 dark; need 4.5:1.
- **Blocking target sizes (UX-2/6).** Home `/tv` link measured 176×18 CSS px with insufficient spacing (axe `target-size`, both themes). Against the stricter 44×44 phone requirement, Chromium also measured theme, Close and scene buttons at 36×36, Play 78×36 and Chef 98×40 (`getBoundingClientRect`).
- **Minor layout (UX-1).** At 360 px in Chromium, host → Characters → Trouble Brewing: bottom More button spans x=326.5–385.5; its label is partially clipped despite zero document overflow. A tap still opened TV pairing controls. Check the nav separately from page width.
- **Needs manual review.** axe `label-content-name-mismatch` on 27 imported role buttons per theme. Example: visible Chef + decorative `i` (`aria-hidden`), accessible name “About Chef”. Possible false positive; not counted as confirmed failure.

## Method and evidence

- Vite `createServer` at `http://localhost:5188` only (`CLOUDFLARE_ENV=e2e`, strict port, HMR off, separate cache). Headless Playwright 1.65.1: Chromium 159.0.8154.6, Firefox 159.0, WebKit 27.2. Touch, English, 320/360×740 CSS px; `isMobile` except Firefox. Service workers blocked; context routes aborted non-origin HTTP(S) and closed nonlocal WebSockets. Zero external attempts observed. Fourth parallel room creation returned 429; repeated dark checks on a fresh isolated server.
- All engines: home, rules, lobby, import and imported Characters had zero excess document/dialog width (`scrollWidth − clientWidth` for dialogs; document vs `innerWidth`). Chromium axe-core 4.14.1 at 360 px, light/reduced and dark/default, tags `wcag2a`, `wcag2aa`, `wcag21a`, `wcag21aa`, `wcag22aa`: findings above; none on rules or lobby.
- Tab/Enter opened How to play paused; Space played local audio (>0.53 s after 600 ms) and paused; Enter muted and selected Scene 9. Escape stopped audio and restored opener focus. Create a room → Escape left gate open → Tab/Enter on I’m ready continued. Chromium Replay returned to scene 1; `document.getAnimations()` after scene selection showed four `scene-in` animations normally, none with reduced motion.
- Touch: Characters → Import a script → Trouble Brewing applied on all engines. Local `/official/manifest.json`, `wc25/data.json` and `resources/data/{roles,nightsheet,jinxes}.json` under `/official/` returned 200; 181 roles cached, no observed official HTTP errors. Chromium loaded 49/49 images; lazy images not exhaustively checked elsewhere.
- Chromium: separate player joined by room link. `setOffline(true)` plus explicit room WebSocket close, wait 1 s → Reconnecting; restore network, wait 3 s → Connected with same server-view `me.pid=p1`, `seated=true`. Host separately recovered with Trouble Brewing retained. Hungarian player rules had translated caption and no audio. Simulated disconnect, not cold offline launch, physical Wi-Fi loss, real phones, screen reader or full keyboard-only match.
