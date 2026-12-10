# Ambient — Meeting Readiness Radar

Ambient is a local-first **Meeting Readiness Radar** built on **Relate by Neo4j**. It connects local calendar invites, Markdown notes, slide decks, stakeholders, tasks, and projects in a single embedded graph file so it can catch what you are about to forget before your next important meeting.

## Use case

Before an important presentation, design review, or milestone sync, critical context is scattered across independent files: a calendar invite, a stakeholder feedback note, a slide deck, and an open blocking task. Each looks unremarkable alone, and flat full-text search only finds isolated snippets.

Ambient models those links directly in a local property graph (`./data/ambient.rl`) and runs **temporal and multi-hop Cypher queries** to surface concrete readiness risks with auditable provenance:

- **Stale deck after stakeholder feedback:** a stakeholder attending tomorrow's meeting authored feedback *after* the linked presentation was last saved (`feedback.modifiedAt > deck.modifiedAt`).
- **Multi-hop transitive blockers:** an open task blocks another task or project that prepares for an upcoming meeting (`[:BLOCKS*1..3]` → `[:PREPARES_FOR]`).
- **Incomplete meeting preparation:** an upcoming meeting's linked agenda is still an unfinished stub, or newly scanned notes introduce unreviewed action items.

Every risk card presents human-readable **Evidence** (source file, timestamp, and `explicit` / `extracted` / `inferred` provenance), an expandable **Relate Cypher Blueprint**, and a **closed-loop resolution action** (`Mark Updated`, `Mark Task Done`, `Mark Ready`) that writes back to Relate so resolved risks genuinely disappear on re-evaluation.

## How it uses Relate

- **Mode:** single embedded file, `./data/ambient.rl` (committed with the repository so judges can inspect the graph immediately, with zero external database server required).
- **Why this mode:** the graph ships inside the repository, so judges can clone, run `npm install && npm run dev`, and inspect the seeded `./data/ambient.rl` immediately with zero external database server required — and it matches the product itself, since Ambient is local-first and each personal week lives in its own single file (`./data/personal.rl`) that never leaves the machine.
- **What the graph models:** the `Event`, `Document`, `Person`, `Task`, and `Project` schema — nodes connected by `AUTHORED_BY`, `ATTENDS`, `PREPARES_FOR`, `BLOCKS`, `NEEDS_REVIEW`, and `MENTIONS` relationships, with ISO timestamps (`startsAt`, `modifiedAt`) and provenance (`sourceFile`, `provenance`).

```mermaid
flowchart LR
  DocFeedback["Document: Feedback Note"] -->|AUTHORED_BY| Person["Person: Stakeholder"]
  Person -->|ATTENDS| Event["Event: Upcoming Meeting"]
  DocFeedback -->|NEEDS_REVIEW| DocDeck["Document: Presentation Deck"]
  DocDeck -->|PREPARES_FOR| Event
  Task["Task: Open Blocker"] -->|BLOCKS| Project["Project: Milestone"]
  Project -->|PREPARES_FOR| Event
```

- **Real temporal & multi-hop Cypher reasoning:**
  - *Temporal feedback lag:*
    ```cypher
    MATCH (event:Event)<-[:ATTENDS]-(person:Person)<-[:AUTHORED_BY|MENTIONS]-(feedback:Document)-[:NEEDS_REVIEW]->(deck:Document)-[:PREPARES_FOR]->(event)
    WHERE event.scenarioId = $scenarioId
      AND feedback.modifiedAt > deck.modifiedAt
    RETURN event.title, person.title, feedback.title, deck.title
    ```
  - *Multi-hop transitive blockers:*
    ```cypher
    MATCH (task:Task)-[blockChain:BLOCKS*1..3]->(blocked)
    WHERE task.scenarioId = $scenarioId AND coalesce(task.status, 'Open') <> 'Done'
    OPTIONAL MATCH (blocked)-[:PREPARES_FOR]->(downstream)
    RETURN task.title, size(blockChain) AS hops, blocked.title, downstream.title
    ```
- **Closed-loop write-back:** `POST /api/ambient/resolve` updates node timestamps/statuses in `./data/ambient.rl` (`mark_deck_updated`, `mark_task_done`, `acknowledge`), and `file_modified` signals update the target `Document`'s `modifiedAt` in place—so Cypher re-evaluation naturally clears resolved warnings.
- **Local workspace scanner:** `POST /api/ambient/scan` parses `.ics` calendar events and `.md` notes from `./sample_workspace/` (or any custom local folder path entered in the UI), extracts explicit `Author:` headers (`AUTHORED_BY`), body mentions (`MENTIONS`), and `TODO:` / `Action:` tasks, and idempotently `MERGE`s them into Relate.
- **Local full-text + subgraph Q&A:** `POST /api/ambient/query` runs Relate `FULLTEXT INDEX` queries across clean text properties (`title`, `subtitle`, `content`, `keyExcerpt`) plus 1-hop subgraph traversal completely offline. An optional `GEMINI_API_KEY` upgrades answer prose (defaulting to `gemini-2.5-flash`, configurable via `GEMINI_MODEL`) while always returning the actual executed Relate Cypher.
- **Stack:** Express, Vite, React 19, TypeScript, Tailwind CSS v4, Motion, and the Relate v1.5.0 CLI.

## Setup and run

### Prerequisites

- Node.js 22 or newer and npm.
- The Relate CLI. Install it with:

  ~~~sh
  curl -sSfL https://relatedb.ai/install.sh | bash
  export PATH="$HOME/.local/bin:$PATH"
  ~~~

- `GEMINI_API_KEY` is optional. To enable Gemini prose synthesis on top of Relate subgraph retrieval, add `GEMINI_API_KEY` (and optionally `GEMINI_MODEL`) to a local `.env` file. Do not commit the key.

### Start Ambient

~~~sh
npm install
npm run dev
~~~

Open `http://localhost:3000/?mode=demo` to start in the seeded Meeting Readiness demo. Fresh installs default to this demo; choose **My Week** to switch to the private personal workspace. The committed graph at `./data/ambient.rl` is ready to use, and `npm run seed:relate` restores it to the clean demo state at any time.

#### My Week — the pond

`http://localhost:3000/?mode=personal` opens **My Week**: your own calendar, notes and tasks in a local Relate graph at `./data/personal.rl` (gitignored — your week never leaves the machine), rendered as the koi pond. Attach a file with the paperclip in the bottom bar, or ask Ambient a question with **⌘K**; the local agent reads the file, links it to the meeting and project it mentions, files it into `~/AmbientVault/Projects/<project>/`, and surfaces the follow-up tasks.

The agent runs **locally** through [Ollama](https://ollama.com) — it is optional, and the app works without it (only the agent-written task extraction is skipped):

~~~sh
brew install ollama
ollama pull qwen3.5:4b
ollama serve
~~~

Point it elsewhere with `OLLAMA_URL` and `OLLAMA_MODEL` (defaults: `http://127.0.0.1:11434`, `qwen3.5:4b`).

### Try the closed-loop workflow

For a concise recording, follow the [75–90 second demo script](docs/demo-script.md).

1. Open Ambient and inspect the top readiness risk for **Q4 Executive Pitch**—review the **Evidence** timestamps/provenance and toggle **Inspect Cypher**.
2. Click **Mark `pitch_v2.pptx` Updated** to write the updated `modifiedAt` timestamp into Relate and watch the risk disappear.
3. Click **Scan Folder** (default `./sample_workspace`, or click the chevron to enter another local folder path) to ingest real `.ics` and `.md` files into Relate.
4. Press `⌘K` (or click **Ask Ambient**) and query `"budget review"` to run Relate full-text + subgraph search and inspect the executed Cypher.
5. Open **Demo Tools** in the top right to switch scenarios, **Simulate Signal**, or **Reset Demo Graph**.

You can also invoke the scanner or end-to-end smoke test from the terminal:

~~~sh
npm run test:smoke

curl -X POST http://localhost:3000/api/ambient/scan \
  -H 'Content-Type: application/json' \
  -d '{"scenarioId":"presentation_prep"}'
~~~

### Inspect the Relate graph directly

Run these from the repository root:

~~~sh
relate -d ./data/ambient.rl --read-only --json \
  'MATCH (n) RETURN n.label AS label, count(*) AS nodes ORDER BY label'

relate -d ./data/ambient.rl --read-only --json \
  'MATCH ()-[r]->() RETURN r.type AS relationship, count(*) AS edges ORDER BY relationship'

relate -d ./data/ambient.rl --read-only --json \
  'MATCH (t:Task)-[r:BLOCKS*1..3]->(blocked) OPTIONAL MATCH (blocked)-[:PREPARES_FOR]->(downstream) RETURN t.title AS task, size(r) AS hops, blocked.title AS blocked, downstream.title AS downstream'
~~~

For MCP, Bolt, and HTTP inspection, stop the Ambient dev server first, then run:

~~~sh
npm run relate:serve
~~~

This serves `./data/ambient.rl` on Bolt `7687`, HTTP Query API `7474`, and MCP `7475`. Relate prints its generated local auth token at startup; stop `relate:serve` before using Ambient again so the single-file database lock is released.

## Where the data lives

- `./data/ambient.rl` — the persistent Relate single-file graph committed with this repository.
- `./sample_workspace/calendar.ics` — two sample calendar events (`Q4 Executive Pitch Rehearsal` and `Q4 Budget & Architecture Sign-off`).
- `./sample_workspace/notes/budget_review_note.md` — stakeholder budget review note with explicit `Author:` metadata and action items.
- `./sample_workspace/notes/q4_latency_notes.md` — engineering latency and capacity notes with action items.

`POST /api/ambient/reset` and `npm run seed:relate` both restore the clean seeded graph (`15` nodes, `16` relationships across `presentation_prep` and `normal_workday`).

## Development note

Built with AI-assisted coding and design iteration (architecture, Cypher query verification, frontend redesign, and automated smoke testing) for the [Relate by Neo4j Hackathon](https://relate.devpost.com/).
