# Ambient promo video — edit handoff

**Deliverable:** `ambient-promo.mp4` — 1920×1080, 60 fps, 1:19.3 (79.3 s), H.264, with an ambient music bed.

Direction: **"A day in the pond"** — a pond-led vignette. The koi pond carries the story; the
interface appears only where it has to, and roughly 16 s of it is explicit Relate proof.

Built from the screen recordings in `~/Desktop/Promo-Video` plus the 60 fps Relate proof
clips in `.capture/proof60/`.

## Timeline (verified frame-by-frame against the delivered file)

| Time | Segment | Source | Caption on screen |
| --- | --- | --- | --- |
| 0:00.0–0:05.5 | Title card | `.capture/overlays/title.png` | "A meeting is more than a calendar event. / Ambient connects everything around it." |
| 0:05.5–0:13.5 | **Opening** — the problem told with Ambient's own cards | take `17.29.05` @ 2.3 s | "The meeting is booked." → "But is the context ready." → three cards → "Ambient connects the context." |
| 0:13.5–0:33.0 | **The drop** — paperclip → macOS picker → local agent → filed by project | take `19.37.45` @ 9.0 s, five slices | "Drop a file — the local agent reads it, links it, files it by project" |
| 0:33.0–0:40.2 | This Week — **Needs Attention · 4** | take `20.42.29` @ 5.2 s | "Open tasks surface — each linked to the meeting it blocks" |
| 0:40.2–0:43.9 | Marked done — the count drops to **3** | take `20.42.29` @ 12.4 s | "Mark it done — and the pond settles" |
| 0:43.9–0:50.6 | Beneath the Surface — 8 nodes · 10 edges, task status Done | take `20.42.29` @ 22.6 s | "Connected context, drawn on the water" |
| 0:50.6–0:57.6 | Relate proof — Cypher | `.capture/proof60/p1-cypher.mp4` @ 1.0 s | "Compares timestamps across linked nodes — temporal, multi-hop Cypher" |
| 0:57.6–1:05.6 | Relate proof — resolve | `.capture/proof60/p2-resolve.mp4` @ 1.0 s | "Resolve it — the graph writes back and the warning clears" |
| 1:05.6–1:08.8 | Bare pond — closer | take `17.29.05` @ 10.3 s | — |
| 1:08.8–1:19.3 | End card | `.capture/overlays/end.png` | — |

### The opening sequence (0:05.5–0:13.5)

Eight seconds over the bare pond, before any interface moves. The beats:

| Time | Beat |
| --- | --- |
| 0.45 s | "The meeting is booked." — in the app's own floating pill |
| 2.85 s | "But is the context ready." — crossfaded; the two pills drift apart as they swap |
| 4.25 s | three cards fade in staggered: Project update, Open task, Team member |
| 4.60–6.10 s | the cards drift out of a scattered triangle into one row |
| 6.05 s | a hairline thread with a node dot in each gap draws them together |
| 6.25 s | "Ambient connects the context." |
| 7.55 s | everything dissolves back into the bare pond, and the product starts |

The cards are the app's own surfaces rather than slide graphics: the glass pane, the ink colours
(#141518 / #5B6E68) and the green accent (#1F6E5C) are lifted straight out of
`src/index.css` and `src/components/ApplePersonalShell.tsx`. Every string on them is verbatim
from the demo graph in `data/ambient.rl`:

| Card | Copy |
| --- | --- |
| Project update | Project Horizon Q4 — Initiative · Q4 Roadmap |
| Open task | Verify Q4 Latency Benchmarks — Task #408 · Due Today 18:00 |
| Team member | Sarah Chen — VP Product · Key Stakeholder |

Those three nodes are the same graph the Relate proof queries later in the film, so the cards
foreshadow the Cypher beat instead of decorating it.

Assets are rendered by `node .capture/scripts/render-opening.mjs` into `.capture/overlays3/`
(`b1`, `b2`, `c1`–`c3`, `thread`, `lock`, `stmt`, plus a `manifest.sh` holding the element
sizes). The motion is all ffmpeg: alpha fades for the crossfades and the staggered card
entrances, and `overlay` x/y expressions with a smoothstep easing for the drift into the row.

### The 20.42.29 take (panel, resolve, graph)

One continuous recording supplies the whole second act, so the counts and node titles in the film
match the app exactly — no stale test documents, no invented numbers:

| Source | Cut | What it shows |
| --- | --- | --- |
| @ 5.2 s | 0:29.5–0:36.7 | This Week panel, "Needs Attention · 4", the four live task titles, the cursor on a check circle |
| @ 12.4 s | 0:40.2–0:43.9 | the same panel after the click — "Needs Attention · 3", the resolved task gone, panel closing |
| @ 22.6 s | 0:43.9–0:50.6 | "Beneath the Surface · 8 nodes · 10 edges" with the inspector open on the resolved task: `status: Done`, `-[:BLOCKS]-> MA Thesis Meeting`, `-[:BLOCKS]-> MA Thesis` |

The count flips at ~12.2 s in the source, so the cut lands exactly on the click.

### The drop beat, in slices

The beat is five cuts out of the 19.37.45 take, concatenated and then captioned as one
segment (the caption fades once, not five times):

| Slice | Source | Length | What it shows |
| --- | --- | --- | --- |
| d1 | @ 9.0 s | 4.0 s | the Ask Ambient drawer opens over the pond, hover tooltip on the paperclip |
| d2 | @ 13.0 s | 4.4 s | the real macOS file picker — `AmbientPondDemo` with the three example files |
| d3 | @ 17.4 s | 2.9 s | the local agent working ("Reading & analyzing with qwen3.5:4b") — **4× speed ramp** |
| d4 | @ 29.0 s | 3.8 s | the agent's plan: title, vault folder, project, meeting, suggested follow-ups |
| d5 | @ 35.2 s | 4.4 s | the toast "Filed into ~/AmbientVault/Projects/MA Thesis" |

The speed ramp is a `setpts=PTS/4` on that slice only — the picture is untouched, the wait is
just compressed. The music bed is regenerated to the exact cut length on every build, so it
always matches the picture.

Take names are the QuickTime files in
`~/Desktop/Promo-Video/Screen Recording 2026-12-10 at 17.<time>.mov`.

## Re-cutting

Everything rebuilds from source with ffmpeg. From the repo root:

```bash
bash .capture/scripts/build-promo.sh
```

The script reads the takes from `~/Desktop/Promo-Video` (override with
`PROMO_VIDEOS=/path/to/recordings`), the pond captions from `.capture/overlays2/`, the title
and end cards from `.capture/overlays/`, the opening cards from `.capture/overlays3/`, and
the proof clips from `.capture/proof60/`. It
writes `ambient-promo.mp4` into the repo root. Change a trim point, a caption name, or the
segment order in that file and re-run — the whole cut is one `seg` call per beat.

Caption and card PNGs are re-rendered by:

```bash
node .capture/scripts/render-caps.mjs      # -> .capture/overlays2/
node .capture/scripts/render-overlays.mjs  # -> .capture/overlays/
node .capture/scripts/render-opening.mjs  # -> .capture/overlays3/
```

Both need Playwright. It is not a repo dependency, so they fall back to the capture rig at
`/tmp/ambient-capture/node_modules/playwright`; install it in the repo (`npm i -D playwright`)
or point `PLAYWRIGHT_MODULE` at another copy. The rendered PNGs reproduce byte-identically.

## Source notes

- Pond footage is 3420×2146 Retina at 60 fps. The top 60 px is the window frame and traffic
  lights, so every pond segment is cropped `3420:2086`, scaled to 1920×1171, then cropped to
  1920×1080 — true 16:9, no letterbox bars, the koi orb stays in frame.
- The pond canvas is WebGL and must be captured with a real GPU. The proof clips were captured
  through Chromium with `--use-angle=metal` (ANGLE Metal Renderer: Apple M4) and measured at
  exactly 60.0 fps; the earlier software-rendering path only reached 17.7 fps and does not
  match the pond footage's frame rate.
- The proof segment is the **demo mode** (`?mode=demo`); the pond only exists in My Week mode.
  The mode switch is deliberate, not a continuous screen share.
- The picture is muted (`-an`) through the whole cut; the audio track is muxed on at the very
  end with `-c:v copy`, so the video bitstream is byte-identical with and without music
  (verified: `MD5=613d55df6ffe2a238e2fb0dd57534630` for the picture stream in both).
- Caption fades are 0.4 s in and 0.4 s out, starting 0.4 s into each segment and ending 0.8 s
  before it — so captions never clip a beat edge.

## Music

The bed is a generative ambient track, not a stock loop:

- `.capture/music/ambient-pond-bed.mp3` — the generated track (42 s, mp3 256 kbps).
- `.capture/music/ambient-pond-bed-loop.wav` — the bed as it is used: looped once with a 1.5 s
  crossfade at the seam, trimmed to 79.3 s, faded in over 1.5 s and out over 1.9 s, and held at
  −3 dB (mean −19.3 dB, peak −2.7 dB, no clipping).
- `.capture/music/bed-waveform.png` and `bed-spectrogram.png` — level plots to check against.

It was produced with the Matrix music connector:

```bash
mcode-tools connector call connector__matrix__batch_text_to_music --args-file music-args.json
```

To change the bed, generate a new track, rebuild the loop with the ffmpeg line in
`build-promo.sh`'s sibling notes above, and re-run the build. To drop the music entirely, delete
`.capture/music/ambient-pond-bed-loop.wav` and re-run the build — it falls back to the silent cut.

## Re-shooting the pond footage

- The example drop files live in `~/AmbientPondDemo/`: `MA Thesis Plan.md`,
  `Supervisor Notes.txt`, `MA Thesis Review.ics`.
- Attach files with the **paperclip "Attach a file" button** in the pond's bottom capture bar.
  Drag-and-drop from Finder does not work across macOS Spaces.
- Dropping `MA Thesis Plan.md` creates the Document "MA Thesis Plan & Methodology Updates",
  three Task nodes, and three Needs Attention nudges. Mark one task done in This Week and the
  count goes 3 → 2 — that is the resolve beat.
- Record at the display's full Retina resolution and keep the window unzoomed.

## Open items

- The end card shows `github.com/jluukkonen/ambient-meeting-readiness-radar`, and the
  repo has been renamed to match (the old URL 301-redirects to the new one, so older links still
  resolve). The local remote points at the new name too.
- **Still open:** the repo description is literally `test` — that is the first thing a judge reads
  before they clone. Paste this into Settings → General → Description:
  > Ambient — Meeting Readiness Radar. A local-first Relate graph that connects your calendar,
  > notes, decks and tasks, so stale documents, transitive blockers and missing agendas surface
  > before a meeting, not after. Runs entirely on your machine: one embedded graph file, no
  > database server.
  Add the topics `relate`, `neo4j`, `graph-database`, `local-first`, `hackathon`,
  `ai-agents`, and set the homepage to the Devpost submission page once it exists.
- No voiceover. The captions carry the narrative and the music bed is quiet, so the video works
  muted; optional narration lines are listed per beat in `docs/promo-script.md`.
- The superseded `ambient-hackathon-demo.mp4` has been deleted from the repo root. Only the final
  cut is left there.

## Repo hygiene

- Nothing tracked was modified: `data/ambient.rl` is intact and local HEAD matches the remote, so
  a judge who clones gets the seeded Relate graph and can run `npm run seed:relate`.
- `data/personal.rl` is gitignored — the personal pond graph never leaves the machine.
- `.capture/` (21 MB: the proof clips, overlay PNGs, the music bed and the capture rig) is
  untracked. Add it to `.gitignore` or commit it deliberately — do not let `git add -A` sweep it
  in. The same applies to `ambient-promo.mp4` itself (31 MB): `*.mp4` is not ignored today.
