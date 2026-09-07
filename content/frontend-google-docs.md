# Collaborative Editor (Google Docs) — Frontend System Design

Follows the RADIO flow — Requirements exploration → Architecture → Data model → Interface → Optimizations and deep dive (see the [RADIO framework for Frontend](frontend-radio-framework.md)). Builds on the [rich text editor](frontend-rich-text-editor.md) model-first architecture.

## Table of Contents
1. [Question](#question)
2. [Requirements exploration](#requirements-exploration)
3. [Architecture](#architecture)
4. [Data model](#data-model)
5. [Interface definition (API)](#interface-definition-api)
6. [Optimizations and deep dive](#optimizations-and-deep-dive)
7. [Summary](#summary)
8. [Real-world comparison](#real-world-comparison)
9. [References](#references)

---

## Question

Design a real-time collaborative document editor — multiple users editing the same document simultaneously, seeing each other's changes and cursors live.

Real-life examples:

- **Google Docs** — the canonical multi-user document editor with presence and history.
- **Figma** — multiplayer design editing (same problem, different data domain).
- **HackMD / Notion** — collaborative markdown and block documents.

**Given**: the browser platform; a [model-first editor](frontend-rich-text-editor.md) already produces discrete transactions.

**Explicit requirements from the question**:

- Concurrent edits must **never lose text** — this is the defining constraint.
- Users see each other's presence (cursors/selections) live.

---

## Requirements exploration

### What does "concurrent edit" actually mean here?

Two users type at overlapping positions at the same time. Naive last-write-wins **silently drops characters** — data loss. So the core requirement is a **merge strategy** with mathematical guarantees (OT or CRDT), not just fast websockets.

### How realtime is "realtime"?

Sub-100ms edit-to-peer latency feels simultaneous. But ask about the trade: batching for efficiency (see [Optimizations](#optimizations-and-deep-dive)) can trade a few ms of latency for an order-of-magnitude fewer messages.

### Is offline editing required?

Ask explicitly — it's the biggest architectural fork. Offline-first means **local-first execution** (edits apply instantly, sync eventually) plus a durable local op log. Google Docs degrades gracefully; Notion-class apps and CRDT-based editors treat offline as first-class.

### What must merge besides text?

Formatting, comments, and (if block-based) structure. Text is the hard case; formatting ops merge with the same machinery.

### Presence fidelity?

Cursors/selections are **ephemeral and lossy** — fine to throttle or drop. They must never enter the durable op log.

### Non-functional requirements to pin down

| Concern | Target |
|---------|--------|
| Edit-to-peer latency | < 100ms p95 |
| Consistency | Eventual — all clients converge to the same document |
| Durability | No accepted edit is ever lost (persist before ack) |
| Offline | Durable local edits (IndexedDB), clean catch-up on reconnect |
| Scale | 100+ page docs, hundreds of concurrent viewers |

---

## Architecture

```mermaid
flowchart LR
    subgraph Client["Client A (B, C identical)"]
        E["Editor model"] -->|"apply locally"| O["Op outbox"]
        O --> IDB[("IndexedDB<br/>durable log")]
    end
    O <-.->|"ops (WS)"| S["Sync service<br/>sequencer/relay"]
    S --> P[("Op log +<br/>snapshots")]
    S <-.->|"fanout"| O2["Client B"]
    S <-.->|"presence (lossy)"| AW["Awareness channel"]
```

**Components and responsibilities**:

- **Editor model** — produces discrete transactions (from the [rich text editor](frontend-rich-text-editor.md) design). Local application is **optimistic**: zero input latency, the network never blocks typing.
- **Op outbox** — queues local ops; batches and flushes to the server; retries with backoff; survives reloads via IndexedDB.
- **Sync service** — with **OT**: sequences concurrent ops into a total order and transforms them; with **CRDT**: a (near-)stateless relay that fans ops out. Either way it persists the op log and acks only after durability.
- **Transport** — websocket for ops + presence; reconnect protocol based on **state vectors** (a client tells the server what it has, receives exactly what it's missing).
- **Awareness channel** — ephemeral peer state: cursors, selections, names/colors. Throttled, lossy, never persisted.
- **Snapshot store** — periodic compaction of the op log for fast loads.

**Data flow to narrate**: keystroke → transaction → apply locally (doc updates instantly) → op queued + persisted locally → WS send (batched) → server sequences/relays → peers integrate → convergence. Reconnect: send state vector → receive missing ops → flush outbox → converge.

---

## Data model

### Core state

```js
// Ops — the sync currency (position-based, unique IDs)
{ t: 'insert', pos: 42, chars: 'hello', id: 'uuid', seq: 17 }
{ t: 'delete', pos: 30, len: 2,         id: 'uuid', seq: 18 }
{ t: 'format', range: [10, 15], mark: 'strong', on: true, id: 'uuid', seq: 19 }

// CRDT variant: every character/element carries a unique, orderable ID
// (siteId, counter) — concurrent inserts are orderable WITHOUT a central server

// Client sync state
{ version: 128,           // server version last seen
  pending: [],            // unacked local ops (offline included)
  awareness: { self: {…}, peers: {…} } }   // ephemeral

// Persistence: append-only op log + periodic snapshots (compaction)
```

### The merge strategy: two candidates

**Option 1 — Operational Transformation (OT)**

Every concurrent op is **transformed** against the ops that happened "before" it, so all replicas apply ops in the same order and converge. Requires a **central sequencer** and subtle-but-correct transform functions (`transform(a, b) → a'`).

✅ Small payloads; mature theory (Google Docs shipped on it).
❌ Transform correctness is famously hard to get right (n-way composition); offline is awkward because history resolution wants the server.

**Option 2 — CRDT (Conflict-free Replicated Data Type)**

Each character/element carries a **unique, orderable ID**; integration rules (commutative, associative, idempotent) guarantee convergence regardless of arrival order — no central authority needed.

✅ Offline and peer-to-peer native (merge any time, any order); battle-tested libraries (Yjs).
❌ Metadata overhead per element (IDs/vectors) → larger payloads; garbage collection of deleted elements is subtle.

### Which to use?

- **Centralized product with a server you control, payload-sensitive**: OT is defensible.
- **Offline-first or decentralized**: CRDT is the modern default (Yjs).

State the deciding factor out loud: *who resolves concurrency* — a sequencer (OT) or mathematics (CRDT).

---

## Interface definition (API)

### Basic API

| Option | Purpose |
|--------|---------|
| `docId` | Document identity; join/leave lifecycle |
| `onPeers` / presence props | Render remote cursors/avatars |
| `status` | `'syncing' \| 'synced' \| 'offline'` — surfaces connection state |
| Events: `remoteChange`, `peersChange`, `statusChange` | UI reactions |

### Advanced API

| Option | Purpose |
|--------|---------|
| `batchInterval` | Op flush window (~50–100ms) |
| `offlineMode` | Force/observe offline; durably queue ops |
| `snapshotPolicy` | Compaction frequency/watermark |
| `awarenessThrottleMs` | Presence broadcast rate (~30–50ms) |
| `encoding` | JSON vs binary (Yjs `Uint8Array` updates) |

### Protocol (websocket)

```
→ { join: docId, stateVector }        ← server replies: snapshot + missing ops
→ { ops: [...] }                      ← client pushes (batched)
← { ops: [...], from: peerId }        ← fan-out of others' ops
→ { awareness: { cursor, selection } }← ephemeral, throttled
```

**The API's most important property is resumability**: a reconnecting client sends its state vector and receives *exactly* what it missed — deduplicated by op IDs, no full-document refetch.

---

## Optimizations and deep dive

### Conflict resolution

#### THE trace: two users type at the same position (walk it slowly)

The interview centerpiece. Document is `"hello world"`; **A and B both insert at position 5 simultaneously** — A types `" X"`, B types `" Y"`.

Local first (both apply instantly, before any sync):

- A's doc: `"hello X world"` (insert " X" @5)
- B's doc: `"hello Y world"` (insert " Y" @5)

**OT resolution** — the server sequences: A's op wins position 5; B's op is transformed against it:

| Replica | Receives | Transforms to | Final doc |
|---------|----------|---------------|-----------|
| A | B's insert " Y" @5 | `transform(B, A): insert " Y" @7` (shifted past A's 2 chars) | `"hello X Y world"` |
| B | A's insert " X" @5 | `transform(A, B): insert " X" @5` (A is first in order — unchanged) | `"hello X Y world"` |

Both converge to `"hello X Y world"` — **no character lost**. The transform function is the entire correctness argument: given ops applied in different orders on different replicas, `transform` produces ops that converge. (The follow-up trap: transformation must be defined for *every* op pair — insert vs insert, insert vs delete, delete vs delete — and delete-vs-delete is where naive implementations lose text.)

**CRDT resolution** — same scenario, no server order: every character carries a unique orderable ID (siteId, counter). A's " X" and B's " Y" get IDs that interleave deterministically, so both replicas integrate both inserts in the *same* total order — convergence is a property of the data structure, not a procedure.

Then the trade in one line each: *OT — small payloads, but transform correctness is your bug farm; CRDT — correctness by construction, but metadata per element*. Choose by whether a central sequencer is acceptable (see [Data model](#data-model)).

### Offline and durability

#### The catch-up trace (state vectors)

A edited offline for 30 minutes — 40 local ops; meanwhile the server moved from version 128 to 131:

| Step | Message | Effect |
|------|---------|--------|
| 1 | A reconnects → `{ join: docId, stateVector: {A: 90, B: 131} }` | "I have everything through A:90 and B:131" |
| 2 | Server → `{ ops: [A:91…A:95, B:132…] }` | **Only the missing ops** — not the whole document |
| 3 | A integrates them (CRDT: merge; OT: transform) | Local doc converges |
| 4 | A flushes its 40 pending ops → server acks each | Dedup by op id; no duplicates |

The state vector is just "highest sequence seen per client" — and it makes catch-up **O(missing)** instead of O(document). An hour offline syncs kilobytes, not megabytes.

#### Durability before ack

The op is written to **IndexedDB first**, then sent; the UI's "saved" indicator reflects the durable log, not the network. A crash mid-edit loses nothing — the next session replays the log. (Contrast with autocomplete, where offline costs nothing because there's nothing to write — here offline is a *write* problem.)

### Performance

- **Batch ops** (~50–100ms window): one message per keystroke floods the socket — batching trades ~50ms of peer-visible latency for ~10× fewer messages. Cursor updates ride the *presence* channel, never the op channel.
- **Binary encoding**: Yjs-style `Uint8Array` updates cut payload several-fold vs JSON — op metadata dominates, and binary + delta compression amortizes it.
- **Snapshot compaction**: a heavily-used doc accrues ~1M ops/year — nobody replays that. Compact behind a watermark: new clients load snapshot + ops-since-watermark; the log is garbage-collected behind it.
- **Fan-out at scale**: rooms per doc; read-only viewers receive snapshots + throttled deltas instead of the full op stream.
- **Workers**: encode/decode update batches off the main thread; integrate large remote ops without blocking typing.
- **Convergence testing**: property-based/fuzz tests — generate random concurrent op permutations across N replicas, assert all converge byte-identical (real-world: this is how Yjs's test suite is structured). Saying "merge correctness is enforced by a fuzzer" is a senior signal.

### User experience

- **Connection state is a feature**: `syncing → synced → offline` maps 1:1 to the durable-log state; users forgive offline, never silent loss.
- **Presence**: peer cursors with name flags, throttled to 30–50ms and coalesced (lossy is fine — they're ephemeral).
- **Comment anchoring**: comments anchor to (blockId, offset) — they must survive concurrent inserts shifting positions; this falls out of the same position system.
- **Conflict UX**: when merging produces a genuinely ambiguous result (rare with OT/CRDT), surface it — never silently drop.

### Accessibility

- Announce remote edits via polite `aria-live`, **rate-limited** ("Maria edited paragraph 4") — an unthrottled stream of announcements is worse than none.
- Peer cursors need non-visual presence: accessible labels ("Maria's cursor, paragraph 4, sentence 2").
- All [rich text editor](frontend-rich-text-editor.md) a11y requirements inherit (toolbar roles, heading structure, IME correctness).

---

## Driving the interview

### 45-minute plan

| Minutes | Stage | Goal |
|---------|-------|------|
| 0–4 | Requirements | Offline? Presence? Merge guarantees? Doc size / fan-out? |
| 4–10 | Architecture | Local-first pipeline; name the sequencer-vs-mathematics fork |
| 10–16 | Data model | Op shape; **OT vs CRDT table**; snapshots |
| 16–22 | Interface | Resumable protocol; state vector; awareness channel |
| 22–33 | Deep dive #1: the merge | The position-5 trace on both replicas, OT transform + CRDT alternative |
| 33–39 | Deep dive #2: offline | Catch-up trace; durability-before-ack |
| 39–42 | Flex | Compaction numbers, fan-out, a11y |
| 42–45 | Wrap | Edge cases + summary |

### Follow-up chains

**Chain A — merge strategy**: "Two users type at position 5?" → the trace → "how does OT guarantee convergence?" → transform functions defined for every op pair → "that's fragile — alternative?" → CRDT: unique orderable IDs → "cost?" → metadata per element → "which do you ship?" → central sequencer acceptable + payload-sensitive → OT; offline-first → CRDT.

**Chain B — offline**: "What does offline actually require?" → local-first apply + durable log + catch-up → "how does the client know what it's missing?" → state vectors → "30 minutes of edits?" → O(missing) catch-up trace → "two devices edited the same paragraph offline?" → the same merge machinery — offline is not a special case, that's the point.

**Chain C — scale**: "100 concurrent editors?" → fan-out rooms + op batching → "10k viewers?" → read-only peers get snapshots + throttled deltas → "op log at 1M ops?" → compaction watermark → "doc is 500 pages?" → virtualize + lazy-integrate presence for visible ranges only.

### Edge-case inventory

| Scenario | Naive behavior | Mitigation |
|----------|----------------|------------|
| Two users delete the same character | Double-delete corrupts | Delete-vs-delete transform; CRDT tombstones |
| Insert inside a range being deleted | Resurrected / lost text | Op-pair transforms; fuzz-tested |
| Remote insert shifts your selection | Cursor jumps | Anchor selections to ID-relative positions, not offsets |
| Malicious op (position ≫ doc length) | Crash / memory blowup | Server-side validation: positions bounded by doc state |
| Huge offline log (4 hours) | Multi-MB flush | Compact + batch; server applies in chunks |
| Doc deleted while editing offline | Orphaned ops | Server reject → surface "doc removed", offer local export |
| Clock skew in timestamps | Wrong op order | Order by (sequence, siteId) — never wall clocks |
| Undo after peer edit | Clobbers peer text | Selective undo: only your ops, transformed against theirs |

---

## Summary

Three decisions, in order:

1. **Local-first execution.** Edits apply to the local model instantly and persist locally before syncing — the network affects *propagation*, never *acceptance*. Zero input latency and offline come from this one choice.
2. **Sync ops with a mathematically-sound merge — OT with a sequencer, or CRDT by construction.** Last-write-wins is disqualifying; the choice between OT and CRDT hinges on who resolves concurrency and how offline you need to be.
3. **The protocol is resumable and batched.** State vectors make reconnects exact and minimal; op batching + binary encoding + snapshot compaction keep realtime cheap at scale.

Presence rides a separate, lossy channel — ephemeral state never pollutes the durable op log.

---

## Real-world comparison

| | Google Docs | Figma | Notion-class / Yjs apps |
|---|-------------|-------|--------------------------|
| Merge strategy | OT (central sequencer, legacy core) | Custom CRDT-inspired multiparty sync | CRDT (Yjs / Automerge) |
| Offline | Degraded editing, cloud-first | Optimistic local + server sync | First-class offline |
| Presence | Live cursors/chat | Live cursors + multiplayer cursors at 60fps | Peer avatars/cursors |
| Persistence | Op log + snapshots | Op log + snapshots | IndexedDB + op log + snapshots |

Figma is the instructive outlier: a **document of transforms** rather than text — same sync philosophy, different data domain (see the [design tool](frontend-design-tool.md)).

---

## References

**Case studies**

- [What's different about the new Google Docs?](https://workspace.google.com/blog/products/docs/new-google-docs) — Google on their canvas-based rendering + OT architecture.
- [How Figma's multiplayer technology works](https://www.figma.com/blog/how-figmas-multiplayer-technology-works/) — Figma engineering on their sync approach.
- [The Life of a Typeahead Query](https://engineering.fb.com/2010/05/17/web/the-life-of-a-typeahead-query/) — Facebook engineering (client store patterns).

**Libraries and specs**

- [Yjs docs](https://docs.yjs.dev/) — the reference CRDT implementation for editors.
- [Automerge](https://automerge.org/) — CRDT data structures with local-first focus.

**Related designs on this site**

- [Rich text editor](frontend-rich-text-editor.md) — the transaction-producing model this sync layer plugs into.
- [Design tool (Figma-style)](frontend-design-tool.md) — the same multiplayer problem over transforms and geometry.
- [RADIO framework](hld-radio-framework.md) — the structure this page follows.
