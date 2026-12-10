# Ambient demo script

Target length: 75–90 seconds.

## Before recording

1. Start Ambient with `npm run dev`.
2. Open `http://localhost:3000/?mode=demo`.
3. Use the **Presentation Prep** scenario and reset the demo graph if you changed it during rehearsal.
4. Keep the top readiness risk and its **Evidence** section in view.

## Walkthrough

### 0:00–0:12 — The problem

**Say:** “Meeting context is scattered. A calendar invite, feedback note, slide deck, and open task can each look fine on their own. The risk appears in how they connect.”

### 0:12–0:35 — Show the graph finding

Point to the Q4 Executive Pitch risk and the stale `pitch_v2.pptx` deck.

**Say:** “Ambient found that Sarah’s feedback note was updated after this deck was last saved. The note asks for changes to Slide 14 and verified latency numbers before the pitch.”

Expand **Evidence** and point out the source documents and timestamps. Open **Inspect Cypher** to show the relationship path that connects the feedback, deck, and meeting.

### 0:35–0:55 — Show why the task matters

Point to **Verify Q4 Latency Benchmarks** and its blocker relationship to the pitch.

**Say:** “There’s also an open benchmark task blocking the pitch. Ambient is surfacing linked context, not just a keyword match.”

### 0:55–1:15 — Close the loop

Click **Mark `pitch_v2.pptx` Updated** and wait for the risk to disappear.

**Say:** “Resolving the risk writes the new timestamp back to the Relate graph. When Ambient evaluates the relationships again, the stale-feedback warning clears.”

Be precise: this demo action updates the graph’s document timestamp; it does not edit a real PowerPoint file.

### Optional 1:15–1:30 — Prove it is inspectable

Show the updated graph or the executed Cypher once more.

**Say:** “The graph is a persistent Relate store, and the query and evidence are inspectable. You can clone the project and run this scenario locally.”

## Rehearsal notes

- Keep the story on one meeting and one risk. Avoid touring every screen.
- Pause long enough for the evidence timestamps and relationship path to be read.
- If a prior rehearsal resolved the risk, run `npm run seed:relate` before recording.
