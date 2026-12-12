# Rules narration · elevenlabs.io

The How to Play walkthrough shows nine scenes. Each scene's caption is the `ex.s1` … `ex.s9` string in
`src/shared/i18n/<lang>.json`; the English captions are also the narration script. Other languages show their
own captions and have no recording (NFR-L10N-7). `scripts/narration-check.mjs` (part of `npm run check`)
fails when a caption has no clip, a clip has no caption, a clip is over 250 KB or a clip is missing here.

| Scene | Caption key | Asset | What the scene shows |
| --- | --- | --- | --- |
| 1 | `ex.s1` | `src/client/narration/en/s1.mp3` | Phones joining with the room code |
| 2 | `ex.s2` | `src/client/narration/en/s2.mp3` | Characters dealt face down: good and evil |
| 3 | `ex.s3` | `src/client/narration/en/s3.mp3` | Night: a phone asks for a choice |
| 4 | `ex.s4` | `src/client/narration/en/s4.mp3` | Private information from the Storyteller |
| 5 | `ex.s5` | `src/client/narration/en/s5.mp3` | Dawn: deaths announced, the town talks |
| 6 | `ex.s6` | `src/client/narration/en/s6.mp3` | A nomination and raised hands |
| 7 | `ex.s7` | `src/client/narration/en/s7.mp3` | The block and the execution |
| 8 | `ex.s8` | `src/client/narration/en/s8.mp3` | Ghost votes |
| 9 | `ex.s9` | `src/client/narration/en/s9.mp3` **pending** | Who wins, and the reveal |

**Voice and generator:** ElevenLabs Creative Studio, voice "Mira – Gentle British Audiobook Narrator"
(`DVxf8tkOIac2UAoDXYVS`), model Eleven v4, one take per caption. Generated 2026-12-12 from the captions
above, word for word. Clip sizes are 125–190 KB.

**Scene 9 is pending:** three generation attempts failed on 2026-12-12 and the account then had no credits left on its free plan (they reset on 2026-12-24). Until the clip exists, scene 9 shows its caption for a reading time and `narration-check` warns. To finish it, generate `ex.s9` with the voice and model above, save it as `src/client/narration/en/s9.mp3` and remove the **pending** mark.

When an English caption changes, regenerate that clip from the new caption and update this file. Generation
happens before CI and playback, so neither needs a generator key.

The narration is used under the ElevenLabs terms of the owner's plan; the footer credit and this file carry the
`elevenlabs.io` attribution. [ElevenLabs publication terms](https://elevenlabs.io/docs/help-center/legal/can-i-publish-the-content-i-generate-on-the-platform)
