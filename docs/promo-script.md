# Ambient — hackathon promo video

**Delivered file:** `ambient-promo.mp4` — 1920×1080, 60 fps, H.264, 1:19.3 (79.3 s), with an ambient music bed.

**Direction:** "A day in the pond." The koi pond is the product. The interface appears only where
the story needs it — and about sixteen seconds of it is explicit Relate proof, because a pond
alone scores on creativity and nothing else.

The Relate by Neo4j Hackathon asks for a 1–2 minute video and says a screen share is fine. This cut
is a pond-led vignette with a caption on every beat and a quiet ambient music bed underneath.
**There is no voiceover** — the captions carry the narrative, so the video also works muted. Optional narration lines are listed at the bottom if you want to record one over it.

Audience: hackathon judges (Neo4j product and developer-relations panel).

## The story

Nothing in a week looks wrong on its own — the invite is fine, the deck is fine, the notes are
fine. The risk is in how they connect. The opening names that before a single control moves: the
meeting is booked, but the context for it is scattered across a project, a task and a person.
Ambient connects them — and then it renders your graph as a pond: drop a file in, watch it land
and link itself, see the tasks it surfaces, mark one done, and the water settles.

## Timeline

| Time | Beat | Caption on screen |
| --- | --- | --- |
| 0:00.0–0:05.5 | Title card | "A meeting is more than a calendar event. Ambient connects everything around it." |
| 0:05.5–0:13.5 | **Opening** — "The meeting is booked." → "But is the context ready." → three scattered cards (project update, open task, team member) drift together → "Ambient connects the context." |
| 0:13.5–0:33.0 | **The drop** — paperclip, macOS file picker, the local agent reading it, the file filed into the project | "Drop a file — the local agent reads it, links it, files it by project" |
| 0:33.0–0:40.2 | This Week — Needs Attention · 4 | "Open tasks surface — each linked to the meeting it blocks" |
| 0:40.2–0:43.9 | Mark it done — the count drops to 3 | "Mark it done — and the pond settles" |
| 0:43.9–0:50.6 | Beneath the Surface — the graph on the water, the task now Done | "Connected context, drawn on the water" |
| 0:50.6–0:57.6 | **Relate proof** — Inspect Cypher, executed | "Compares timestamps across linked nodes — temporal, multi-hop Cypher" |
| 0:57.6–1:05.6 | **Relate proof** — Mark pitch_v2.pptx Updated | "Resolve it — the graph writes back and the warning clears" |
| 1:05.6–1:08.8 | Bare pond — closer | — |
| 1:08.8–1:19.3 | End card — commands, repo URL, and the pond URL | — |

The proof beats are the demo-mode interface, captured at 60 fps on the same GPU as the pond
footage. The Cypher beat shows the actual temporal, multi-hop query that finds the risk; the
resolve beat shows the write-back and the warning clearing in both the list and the graph.

## Why this cut

The Devpost page weights the criteria Relate & connected context 30, Functionality &
completeness 25, Usefulness 20, Documentation & reproducibility 15, Creativity 10. The official
rules describe the same criteria as weighted equally — this cut is built to score under either
reading.

| Criterion | Where this cut earns it |
| --- | --- |
| Relate and connected context | 0:44–0:51 the graph drawn on the water; 0:51–0:58 the executed temporal, multi-hop Cypher; 0:58–1:06 the write-back |
| Functionality and completeness | 0:14–0:51 the full loop: drop → link → task → nudge → resolve, on a real local graph |
| Usefulness | 0:06–0:14 the problem in plain language, before any interface appears |
| Documentation and reproducibility | 1:09–1:19 end card with `npm install`, `npm run dev`, `npm run seed:relate` and `github.com/jluukkonen/ambient-meeting-readiness-radar` |
| Creativity | The whole conceit — a graph as a koi pond, with the relation edges as the water |

## Optional narration

Not on screen; these are the lines the cut was built around. Keep them short and unhurried.

- **0:00** "This is Ambient. A meeting readiness radar, and a pond."
- **0:06** "The meeting is booked. But is the context ready?"
- **0:09** "A project, a task, a person — all of it connected, or none of it."
- **0:14** "Drop a file in. Ambient reads it, links it to the project it belongs to, and files it."
- **0:30** "Three tasks surface. Each one is tied to the meeting it was blocking."
- **0:37** "Pull back, and the whole graph is there, drawn on the water. Document, person, event, task, project."
- **0:47** "Mark one done, and the pond settles. The warning clears."
- **0:51** "Under the surface it is one embedded Relate graph. This is the query that finds it — temporal, multi-hop Cypher, running locally."
- **0:58** "And resolving it writes back to the graph, so the warning clears everywhere it appears."
- **1:06** "One file. One graph. One query."
- **1:09** "Clone the repo and run the scenario locally."

## Re-shooting

The pond lives in **My Week mode** — the demo mode shows the brief and the graph, not the pond.
The proof beats therefore come from `?mode=demo` and are a deliberate mode switch.

Pond footage: record the My Week window at the display's full Retina resolution (3420×2146,
60 fps), unzoomed, and attach files with the paperclip button in the pond's bottom capture bar —
dragging from Finder does not work across macOS Spaces. The example drop files live in
`~/AmbientPondDemo/`.

A re-record must start from a fresh state: the resolve beat changes the Needs Attention count
from 3 to 2, and the drop creates the document, tasks, and nudges. Editing instructions are in
`docs/edit-handoff.md`.
