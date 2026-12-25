# LangChain & LangGraph — Interview Guide

A practical, interview-focused guide to **LangChain, LangGraph, and the surrounding ecosystem**: what the abstractions buy you, what they cost, and how to build RAG systems, tool-calling workflows, and stateful agents that survive production. Examples are conceptual; exact APIs evolve across versions, so focus on the mental models.

> **Interview framing:** LangChain is not "the AI." It is a composition and integration layer. Strong candidates explain *why* they would use it (or not), where the abstraction leaks, and how they would test, observe, and control a system built with it.

## Table of Contents
1. [What LangChain is (and is not)](#what-langchain-is-and-is-not)
2. [When to use LangChain vs plain SDK or custom code](#when-to-use-langchain-vs-plain-sdk-or-custom-code)
3. [The ecosystem: LangChain, LangGraph, LangSmith, LangServe](#the-ecosystem-langchain-langgraph-langsmith-langserve)
4. [Core building blocks: models, prompts, output parsers](#core-building-blocks-models-prompts-output-parsers)
5. [Data and retrieval: documents, loaders, splitters, embeddings, vector stores, retrievers](#data-and-retrieval-documents-loaders-splitters-embeddings-vector-stores-retrievers)
6. [Tools, Runnables, and LCEL](#tools-runnables-and-lcel)
7. [The RAG pipeline](#the-rag-pipeline)
8. [Tool calling](#tool-calling)
9. [Structured output](#structured-output)
10. [Streaming, async, and batching](#streaming-async-and-batching)
11. [Memory and state](#memory-and-state)
12. [Agents vs explicit graphs](#agents-vs-explicit-graphs)
13. [LangGraph: nodes, edges, state, checkpointing, human-in-the-loop, retries](#langgraph-nodes-edges-state-checkpointing-human-in-the-loop-retries)
14. [Observability, tracing, and evals with LangSmith](#observability-tracing-and-evals-with-langsmith)
15. [Testing strategy](#testing-strategy)
16. [Production concerns](#production-concerns)
17. [Common pitfalls and debugging](#common-pitfalls-and-debugging)
18. [Worked example: support RAG](#worked-example-support-rag)
19. [Worked example: graph agent](#worked-example-graph-agent)
20. [LangChain vs LlamaIndex vs custom orchestration](#langchain-vs-llamaindex-vs-custom-orchestration)
21. [Version-pinned implementation guide: December 2026 snapshot](#version-pinned-implementation-guide-december-2026-snapshot)
22. [Common interview questions](#common-interview-questions)
23. [Final checklist](#final-checklist)

## What LangChain is (and is not)
**LangChain** is an open-source framework that standardizes how LLM applications connect to models, data sources, and tools, and how those pieces are composed into workflows.

In plain terms, LangChain provides pre-built adapters and a common way to snap them together, so switching a model provider or vector database is closer to swapping a part than rewriting the app. Think of standard plumbing fittings: useful when connecting many systems, but the fittings are not the product—your prompts, data flow, and control logic are. The table separates what it provides from what it does not.

| LangChain is | LangChain is not |
|---|---|
| A set of standard interfaces (chat models, embeddings, retrievers, tools) | A model provider or an LLM itself |
| Integrations with many model, vector-store, and document vendors | A vector database, search engine, or data warehouse |
| A composition model (Runnables/LCEL) for pipelines | A guarantee of correctness, grounding, or safety |
| A way to swap providers with less rewrite | A substitute for understanding prompts, retrieval, and evaluation |
| A convention layer that makes tracing/testing easier | A free pass on latency, cost, and operational complexity |

**Mental model:** your application logic sits above a thin abstraction layer. The model, retriever, and tools are replaceable parts; your prompts, state, and control flow are the actual product.

## When to use LangChain vs plain SDK or custom code
The real question is not whether LangChain is good, but whether its abstractions earn their keep for your situation. A single model call may be clearer as a few lines against a provider SDK; a multi-provider RAG system may benefit from shared interfaces; a stateful agent may need LangGraph's explicit control. The table gives a starting point, and the trade-offs below explain the reasoning.

| Situation | Reasonable choice | Why |
|---|---|---|
| One model call, one prompt, simple feature | Plain provider SDK | Fewest moving parts; easiest to debug and review |
| Prototype across several model/vector providers | LangChain | Integrations and uniform interfaces reduce glue code |
| Standard RAG with loaders, chunking, retrieval, citations | LangChain or similar framework | The pipeline is well-trodden; abstractions fit |
| Complex, long-running, stateful agent workflow | LangGraph (often with LangChain components) | Explicit state, persistence, interrupts, retries |
| Strict latency/dependency/compliance constraints | Thin custom layer over SDKs | Full control of payloads, retries, and observability |
| Team already has strong internal orchestration | Custom or selective adoption | Avoid two competing frameworks |

**Trade-offs to say out loud:**
- **Benefits:** faster integration, provider portability, consistent streaming/batching/tracing hooks, reusable components.
- **Costs:** abstraction churn, stack traces through framework layers, implicit behavior (default prompts, retries), dependency and upgrade surface.
- **Rule of thumb:** adopt it for the parts that are commodity (loading, splitting, retrieval, provider adapters); keep differentiating logic (policies, state, evaluation) explicit and testable in your own code.

## The ecosystem: LangChain, LangGraph, LangSmith, LangServe
LangChain is a family of separate projects, not one monolith. Each solves a different layer—components, control flow, observability, and serving—and you can adopt them independently. Knowing which piece does what prevents the common mistake of treating the ecosystem as an all-or-nothing choice.

| Project | Conceptual role | Interview one-liner |
|---|---|---|
| **LangChain** | Components + composition for LLM apps | "Standard interfaces and integrations for models, retrieval, and tools." |
| **LangGraph** | Stateful graph runtime for workflows/agents | "Control flow as a graph with explicit state, persistence, and interrupts." |
| **LangSmith** | Observability, datasets, evaluation, experiments | "Traces what happened, then turns failures into regression datasets." |
| **LangServe** | Conceptual serving layer for exposing Runnables as APIs | "A deployment option; many teams instead serve through their existing API stack." |

These are separable: you can use LangGraph without heavy LangChain usage, trace custom code, or skip the ecosystem entirely. Interviewers like hearing that you choose the smallest sufficient piece.

## Core building blocks: models, prompts, output parsers
Most LLM features reduce to three steps: turn inputs into messages, send them to a model, and turn the model's text into something your code can use. LangChain wraps each step in a standard component, which makes the pieces swappable and easier to trace. A support bot, for example, might render a prompt template with the user's question, call a chat model, and parse the reply into a typed answer object.

| Block | Role | Decisions that matter |
|---|---|---|
| **Chat model / LLM** | Generates text or tool calls | Model choice, temperature, max tokens, timeout, retry policy, cost |
| **Prompt template** | Turns variables into messages | Role instructions, context layout, few-shot examples, output contract |
| **Output parser** | Converts model text into typed data | Schema, validation, repair/retry behavior on malformed output |

Key points:
- Treat the **rendered prompt** as a build artifact: log it (safely) and review it during debugging.
- A parser does not make output trustworthy. It extracts structure; **validation and authorization** still belong to your code.
- Prefer deterministic settings for extraction/evaluation paths; reserve higher variability for brainstorming-style features.

## Data and retrieval: documents, loaders, splitters, embeddings, vector stores, retrievers
Before a model can answer questions about your private data, that data has to be loaded, broken into useful pieces, and made searchable. Each component in this pipeline has one job—turning a PDF, ticket, or web page into the handful of passages that will fit in a prompt. Interviews probe this layer because many "the model is wrong" complaints are actually retrieval problems upstream.

| Component | What it does | Common interview probe |
|---|---|---|
| **Document** | Text plus metadata (source, permissions, timestamps) | "Why is metadata as important as the text?" |
| **Loader** | Ingests PDFs, HTML, tickets, DB rows, etc. | "How do you handle messy formats and incremental updates?" |
| **Splitter** | Chunks documents for retrieval | "How do you choose chunk size and overlap?" |
| **Embeddings** | Maps text to vectors for semantic similarity | "Why must indexing and query embeddings match?" |
| **Vector store** | Stores vectors; similarity search + metadata filters | "Vector store vs retriever?" |
| **Retriever** | Query in, relevant documents out | "How do you improve recall without flooding the prompt?" |

Practical guidance:
- **Chunking:** split on structure (headings, functions) before fixed token windows; keep enough context to be self-contained; carry metadata forward.
- **Embeddings:** use the same embedding model/version for corpus and queries; changing it usually means re-indexing.
- **Retriever > raw vector store:** the retriever is the policy layer (filters, hybrid search, query rewriting, reranking, parent-document expansion).
- **Permissions:** enforce tenant/ACL filters at retrieval time, not after generation.

## Tools, Runnables, and LCEL
**Tools** are typed functions the model may request: search, ticket creation, SQL lookup, calculator. A good tool has a narrow purpose, a clear schema, validation, timeouts, and safe error messages.

A **Runnable** is the common execution interface behind composed components. Conceptually it supports single invocation, streaming, batching, and async variants. **LCEL (LangChain Expression Language)** is the declarative pipe-style syntax for composing Runnables.

```python
# Conceptual LCEL-style composition
rag_chain = (
    {"context": retriever | format_docs, "question": passthrough()}
    | grounded_prompt
    | chat_model
    | answer_parser
)
```

Why interviewers care:
- Composition gives a consistent place to attach **tracing, retries, fallbacks, and streaming**.
- It also hides control flow. If a chain becomes hard to explain, move branching/loops into an explicit graph or plain code.

## The RAG pipeline
Retrieval-augmented generation (RAG) means giving the model relevant source material at question time instead of expecting it to memorize everything during training. Think of it as an open-book exam: retrieval finds the right pages, and the model writes the answer using them. The pipeline has an offline half that prepares the material and an online half that answers a question, and separating the two makes failures much easier to localize.

**Indexing (offline):** load → clean/normalize → split → embed → store with metadata.
**Query (online):** embed question → retrieve/filter → (rerank) → build prompt → generate → validate/cite.

```mermaid
flowchart LR
    subgraph Indexing
        A["Sources"] --> B["Load + clean"]
        B --> C["Split into chunks"]
        C --> D["Embed"]
        D --> E[("Vector store")]
    end
    Q["User question"] --> R["Retriever<br/>filters + search"]
    E --> R
    R --> P["Prompt with context"]
    P --> M["Chat model"]
    M --> O["Grounded answer<br/>+ citations"]
```

RAG failure decomposition (a favorite interview answer):
1. **Retrieval failure:** the right evidence was not fetched → fix chunking, metadata, hybrid search, query rewriting, K.
2. **Context failure:** evidence fetched but buried/duplicated → rerank, deduplicate, compress, reorder.
3. **Generation failure:** evidence present but ignored or distorted → prompt contract, citations, smaller context, stronger model, verification step.

## Tool calling
Tool calling is a **protocol**, not autonomy. The model emits a structured request; your application decides whether and how to execute it; the result is fed back.

```mermaid
sequenceDiagram
    participant U as User
    participant A as App / agent loop
    participant M as Model
    participant T as Tool
    U->>A: Request
    A->>M: Messages + tool schemas
    M-->>A: Tool call (name + arguments)
    A->>A: Validate, authorize, check idempotency
    A->>T: Execute with timeout
    T-->>A: Result or safe error
    A->>M: Tool result
    M-->>A: Final answer or next tool call
    A-->>U: Response
```

Production rules:
- **Never execute raw model output.** Validate arguments against a schema; authorize the user/action; constrain side effects.
- Make side-effecting tools **idempotent** (idempotency keys) and return structured errors the model can recover from.
- Cap iterations, wall-clock time, and spend; log every call for audit.

**Where MCP fits:** MCP can supply external tools/resources to the application, which can then be exposed to LangChain/LangGraph as governed tools. MCP standardizes the connection to external systems; LangChain/LangGraph still handles model orchestration, tool selection, state, and control flow. See the [MCP deep dive](ai-mcp.md).

## Structured output
Structured output means asking the model for data that conforms to a schema (JSON-schema/Pydantic-style), then validating it before use.

- Define the schema with descriptions and enums; keep it small.
- Prefer provider-native structured/tool-calling modes when available; fall back to parser + validation.
- On invalid output: bounded retry with the validation error, then a safe fallback (ask user, escalate, or return partial data).
- Validate **semantics** too: dates in range, IDs exist, amounts non-negative, citations point to retrieved documents.

```python
# Conceptual shape (not a version-specific API)
class SupportAnswer(BaseModel):
    answer: str
    citations: list[str]                   # must resolve to retrieved source IDs
    needs_escalation: bool                 # model may request escalation; false never cancels a gate
    self_reported_confidence: float | None # uncalibrated, log-only; see below
```

**Self-reported confidence is not a calibrated probability.** If the generator emits `0.95` (or says "high confidence"), that value is an uncalibrated self-assessment from the same model that may be wrong. It is not a probability estimated from labeled correctness outcomes, and it can stay high on unfamiliar or injected inputs. Treat it as weak evidence: log it if useful, and let a low self-report add caution, but never let a high self-report subtract from a check. A high self-confidence score must never bypass schema or citation validation, policy triggers, approval, or safety escalation. Model-requested escalation (`needs_escalation=true`) is honored as a request; `false` is not evidence that escalation is unnecessary.

A **calibrated escalation probability** is a different artifact: a separately trained and validated model (or calibrated verifier) estimates the probability of a defined outcome—for example, "this answer needs human review"—from features such as evidence coverage, retrieval signals, contradiction flags, topic, and model version. Fit and calibrate it on labeled, production-like examples (for example, temperature scaling or isotonic calibration on held-out data), and choose its threshold from the relative cost of a false reassurance (a wrong or ungrounded answer released without review) versus an unnecessary escalation. Track calibration error and precision/recall at the chosen threshold, and re-validate after model, prompt, judge, or traffic-mix changes. Because probabilities are estimated under a training distribution, treat out-of-distribution cases as uncertain rather than relying on a high score. Even when validated, the score is one input after deterministic gates; if no such model is validated, use deterministic rules plus human review for the uncertain slice. Validate the whole escalation policy—including the deterministic triggers—against labeled outcomes: measure escalation precision/recall and false-reassurance rate, and revise rules or thresholds that misfire. Keep the self-report in a separately named field or trace metadata so code review cannot confuse it with the calibrated score; see [Evaluation](ai-evaluation.md) for calibration and judge-validation practice.

```text
Conceptual gate order (application code, not model output):
1. Schema/parse validation -> bounded repair or safe fallback.
2. Citation resolution: every cited ID exists in the retrieved set.
3. Citation support: cited spans support the material claims (validated checker or human sample); conflicts flagged.
4. Policy/authorization: sensitive topics (e.g., billing, legal, security), missing required fields, entitlement mismatch -> mandatory escalation or approval.
5. Evidence completeness and ambiguity: required evidence covered, no unresolved conflict, request unambiguous.
6. Optional calibrated escalation score for residual cases, using a pre-validated threshold.
7. Model self-report is logged and may only add caution; it never overrides steps 1-6.
```

## Streaming, async, and batching
These techniques do not change what the model knows; they change how work moves through the system. Streaming improves what the user sees, async improves how many independent calls you can run at once, and batching improves throughput for offline jobs. The art is applying each where it helps without weakening validation or overloading a provider.

| Technique | What it improves | Watch out for |
|---|---|---|
| **Token streaming** | Perceived latency; early cancellation | Partial output is not validated output; UI must handle aborts |
| **Step/event streaming** | Visibility into retrieval/tool progress | Do not leak internal reasoning or sensitive tool payloads |
| **Async concurrency** | Throughput across independent calls | Connection pools, backpressure, provider rate limits |
| **Batching** | Offline throughput and cost efficiency | Head-of-line blocking; per-item failure handling |

Conceptual guidance: stream user-facing generation, parallelize independent retrieval/tool calls, and use bounded concurrency with timeouts and backoff. Batch evaluation and re-indexing jobs rather than latency-sensitive traffic.

## Memory and state
LLMs are stateless per call. "Memory" is whatever state you persist and re-inject.

| Memory type | Implementation idea | Risk |
|---|---|---|
| **Short-term conversation** | Recent messages in state; trim or summarize older turns | Context bloat, stale instructions, cost |
| **Working state** | Slots/artifacts: order ID, retrieved docs, plan, approvals | Schema drift; accidental prompt injection via stored text |
| **Long-term** | User profile/facts in a store, retrieved when relevant | Privacy, incorrect facts, deletion requirements |
| **Checkpointed state** | Graph state persisted per conversation/thread | Storage growth; replay/migration complexity |

Interview line: "I keep state explicit and minimal. The model sees a constructed view of state, not the whole database."

## Agents vs explicit graphs
An agent lets the model decide what to do next; an explicit graph decides the possible paths in code and uses the model only at chosen steps. That is the difference between giving someone a destination and a map versus letting them choose every turn. The trade-off is flexibility versus predictability, and most production systems land somewhere in between.

| Dimension | Agentic (model chooses next step) | Explicit graph/workflow |
|---|---|---|
| Flexibility | High; handles open-ended tasks | Lower; paths are designed |
| Predictability | Lower; trajectory varies | Higher; testable transitions |
| Cost/latency | Can spiral with loops | Bounded by construction |
| Debuggability | Needs traces + trajectory evals | Node-level tests + state inspection |
| Best fit | Research, coding, ambiguous support | Payments, compliance, known SOPs |

**Recommended answer:** default to explicit workflows; add agentic freedom only where the branch cannot be enumerated. A hybrid is common: deterministic outer graph, agentic inner node with tight tool and budget limits.

## LangGraph: nodes, edges, state, checkpointing, human-in-the-loop, retries
LangGraph models an application as a **stateful graph**:

- **State:** a typed shared object (messages, retrieved evidence, decisions, counters). Reducers define how updates merge.
- **Nodes:** units of work — call a model, run a tool, validate, retrieve, or wait for a human.
- **Edges:** fixed transitions or conditional routing based on state.
- **Checkpointing:** persist state at steps so runs can resume, be inspected, or be replayed per thread/conversation.
- **Human-in-the-loop:** interrupt before sensitive nodes; a human approves, edits state, or rejects; then execution resumes.
- **Retries/timeouts:** configure per node; retry transient model/tool failures with backoff, not validation failures.

```mermaid
flowchart TD
    S(["Start"]) --> C["Classify request"]
    C -->|"answerable"| R["Retrieve context"]
    C -->|"sensitive / unclear"| H["Human review interrupt"]
    R --> D["Draft answer"]
    D --> P{"Policy + schema check"}
    P -->|"pass"| O["Send response"]
    P -->|"fail"| H
    H -->|"approve / edit"| O
    O --> E(["End"])
```

Why this beats a free-form agent in interviews: you can point to exactly where state changes, where side effects occur, where a human gate sits, and how a crashed run resumes.

**Dated implementation walkthrough (optional appendix):** the sections above stay framework-neutral on purpose. For a complete, version-pinned refund graph that exercises these pieces—state channels/reducers, typed tools, a checkpointer, interrupt/resume, write authorization outside the model, idempotent side effects, and stream-versus-durable events—see [Version-pinned implementation guide: December 2026 snapshot](#version-pinned-implementation-guide-december-2026-snapshot) and the runnable lab at `labs/ai/langgraph-production/`. The appendix is a dated JavaScript-package example, not a required API tutorial.

## Observability, tracing, and evals with LangSmith
Conceptually, LangSmith provides **traces** (a tree of model/retriever/tool spans with inputs, outputs, latency, tokens), **datasets**, **evaluators**, and **experiments** to compare versions.

What to capture:
- Rendered prompts, model/version, retrieval query + document IDs/scores, tool calls/arguments/results, final output, latency, token/cost estimates, user feedback.
- Correlate traces with your own request/tenant IDs.

How it connects to evals:
1. Production failures become curated dataset examples.
2. Offline experiments run a candidate chain/graph against the dataset.
3. Evaluators score retrieval, groundedness, task success, and safety.
4. CI compares against the baseline; only then ship.

**Caution:** traces can contain PII/secrets. Redact, restrict retention/access, and never put secrets in prompts or tool outputs.

## Testing strategy
LLM systems still need ordinary tests, but exact-output assertions are brittle because the same input can produce different wording. The practical split is to test deterministic pieces—tools, retrievers, graph transitions—with normal unit and integration tests, then measure output quality separately with versioned eval datasets. That keeps CI fast and stable while still catching quality regressions.

| Layer | What to test | How |
|---|---|---|
| **Tools (unit)** | Schema validation, permissions, error paths, idempotency | Plain unit tests with fakes; no LLM required |
| **Retrievers (unit/integration)** | Filters, tenant isolation, Recall@K on a fixture corpus | Small labeled query→relevant-doc set; deterministic assertions |
| **Chains / graphs (integration)** | Prompt/parser contracts, transitions, interrupts, resume, fallback behavior | Fake or cheap model for control flow; scripted tool stubs; a few real-model contract tests |
| **Quality (evals)** | Groundedness, correctness, task success, safety | Versioned eval datasets + calibrated LLM judges + human spot checks |
| **Escalation gates** | High self-confidence with missing/unsupported citations or a policy trigger still escalates; a low self-report may add review but never removes a required gate | Fixture outputs across self-report values; assert the gate decision is identical; include a billing/legal/security trigger |

Non-determinism tactics: assert structure and invariants rather than exact prose; use score thresholds and repeated runs for flaky paths; keep a small deterministic smoke suite for CI and a larger nightly eval suite.

## Production concerns
A demo can ignore failure modes that a production service cannot: provider outages, rate limits, runaway cost, leaked secrets, and duplicate side effects. The controls below are the standard operational checklist, and interviewers expect you to name them before being asked. The common theme is bounding every external dependency and making every consequential action recoverable or auditable.

| Concern | Practical controls |
|---|---|
| **Versioning** | Pin framework/model/embedding versions; version prompts, schemas, chunking, and indexes; record all of them in traces |
| **Fallbacks** | Secondary model/provider, retrieval-only answer, cached response, graceful "I don't know" + escalation |
| **Rate limits** | Bounded concurrency, queues, exponential backoff + jitter, per-tenant quotas, deadline propagation |
| **Cost** | Token budgets, prompt trimming, caching, smaller models for routing/extraction, cap agent steps |
| **Secrets/privacy** | Secret manager/env only; redact logs/traces; PII handling; retention and deletion policies |
| **Side effects** | Idempotency keys, dry-run modes, human approval for irreversible actions, audit logs |

Also: indexes are production state. Re-embedding or re-chunking is a migration — build, validate, then swap.

## Common pitfalls and debugging
Most production failures in LLM apps come from a small set of recurring mistakes, and each has a recognizable symptom. The table pairs each pitfall with the first thing to inspect, so debugging starts from evidence rather than guesswork.

| Pitfall | Symptom | First move |
|---|---|---|
| Chunks too large/small or structure destroyed | Vague or fragmented answers | Inspect retrieved chunks, not just the final answer |
| Wrong/mismatched embeddings | Poor similarity despite good data | Verify same model/version at index and query time |
| Ambiguous tool schemas | Wrong tool/arguments | Tighten names, descriptions, enums; add examples |
| Unbounded agent loop | Latency/cost spike | Step/time/spend caps; explicit stop conditions |
| Parser failures swallowed | Silent bad data downstream | Validate loudly; bounded repair; dead-letter queue |

**Debugging loop:** reproduce with a trace → inspect retrieval → inspect the exact rendered prompt → call the tool in isolation → reduce variability (temperature/model) → form one hypothesis → add the failure to an eval dataset.

## Worked example: support RAG
**Scenario:** a SaaS support copilot answers from docs, changelog, and resolved tickets; it must cite sources, respect plan/region entitlements, and escalate when evidence is missing or conflicting, the request is ambiguous, or policy triggers apply (billing, legal, security)—not merely when the model says it is unsure.

**Indexing decisions:**
- Sources: docs (HTML), changelog (Markdown), resolved tickets (API). Normalize to text + metadata: `product`, `plan`, `region`, `updated_at`, `acl`, `source_url`.
- Split docs by headings, then token window with modest overlap; keep code blocks intact; prepend document title to each chunk.
- Embed with one pinned model; store in a vector index supporting metadata filters.

**Query path:**
1. Authenticate; derive tenant/plan/region filters.
2. Retrieve a broad set (e.g., K=8) with filters; deduplicate; optionally rerank to the best 3–4 chunks (illustrative retrieval parameters).
3. Build a prompt: role + answer policy + context blocks with source IDs + question. Require citations and "insufficient evidence" behavior.
4. Generate into the `SupportAnswer` schema. `citations` must be retrieved source IDs; `needs_escalation` is a model request (`true` is honored, `false` is not evidence); `self_reported_confidence` is optional and logged only.
5. Run the deterministic gates in order (see [Structured output](#structured-output)): schema; citation existence and support; policy triggers (billing/legal/security, plan/region mismatch, missing plan or order ID); evidence completeness (material claims have cited support, no unresolved source conflict) and ambiguity (multiple intents, missing identifier, or out-of-scope request). Any failure asks a clarifying question or escalates to a human, regardless of self-reported confidence.
6. Only if those gates pass, an optional calibrated escalation model may score residual risk using a pre-validated threshold and monitored version. Without a validated model, route residual uncertain cases to human review by rule.
7. Escalate with the trace attached (failed gate names, retrieval IDs, citations, model/prompt/judge versions) so the reviewer sees why, not just a score.

```text
# Conceptual prompt skeleton
You are a support copilot. Answer ONLY from CONTEXT. Cite source IDs.
If context is insufficient or conflicting, say so and set needs_escalation=true.
Return JSON matching the SupportAnswer schema; any self-reported confidence is for logging, not authorization.
CONTEXT:
[S1] ...chunk... (source_url, updated_at)
[S2] ...chunk...
QUESTION: ...
```

**Why this design:** retrieval is permission-aware; schema, citation, policy, completeness, and ambiguity gates make gate decisions explicit, auditable, and independent of self-reported confidence; high self-confidence cannot bypass a gate; every answer is reviewable; failures decompose into retrieval vs generation.

**Eval hooks:** retrieval Recall@K on labeled questions; citation existence and support precision/recall; faithfulness; escalation precision/recall at the configured policy; high-self-confidence error rate (share of answers in the high self-report band whose citations or grounding fail); calibration error and precision/recall at the chosen threshold for any separately trained escalation model; latency and cost per resolved ticket.

**Misleading high-confidence test case (fixture; illustrative values, not measured data):** a billing/refund question retrieves `S1` (a plan summary that never mentions the stated 90-day window) and `S2` (a changelog with a conflicting window). The stubbed generator returns `{answer: "Refunds are available for 90 days (see S1)", citations: ["S1"], self_reported_confidence: 0.97, needs_escalation: false}` (the number is a unitless 0–1 self-rating, not a probability). Expected outcome: the citation-support check fails because `S1` never states the window, the retrieved sources conflict, and the billing policy trigger applies; the gate escalates and blocks send no matter how high the self-report is. Run the same fixture with the self-report at `0.01` and `0.99` and assert the same gate decision; also assert that `needs_escalation: false` with a self-report of `1.0` cannot suppress a billing/legal/security policy trigger.

## Worked example: graph agent
**Scenario:** a refund agent may look up orders and policy, but issuing money requires deterministic checks and human approval above a threshold.

**State (conceptual):** `{messages, user_id, order_id, amount, evidence[], risk_flags[], approval, attempts, refund_id}`.

| Node | Responsibility | Failure handling |
|---|---|---|
| `classify` | Extract intent/order ID; route non-refund requests out | Ask clarifying question |
| `lookup_order` | Tool: fetch order, verify ownership | Retry transient errors; safe error on not-found |
| `check_policy` | Tool/rules: eligibility, amount, risk flags | Deterministic deny/escalate paths |
| `decide` | Model drafts recommendation + rationale | Schema validation; bounded retry |
| `human_approval` | Interrupt for high-risk/high-amount cases | Timeout → queue, never auto-approve |
| `issue_refund` | Side-effecting tool with idempotency key | No blind retries; reconcile by refund ID |
| `respond` | User-facing summary + next steps | Fallback template on generation failure |

**Graph properties:** conditional edges enforce policy; checkpointing restores run state, while avoiding duplicate refunds on resume additionally requires write-ahead intent, downstream idempotency/deduplication, and reconciliation of unknown outcomes; `attempts` and deadline counters bound the loop; the model never directly calls `issue_refund` — only the graph does after gates pass. The durable-side-effect protocol is canonical in [Agent Harness](ai-agent-harness.md); this graph shows where those steps sit in a framework.

**Why not a free agent:** money movement needs an auditable state machine, not a model's discretion. The model adds language understanding and drafting, not authority.

**Gate authority:** `check_policy` and `human_approval` are triggered by deterministic facts—amount, risk flags, policy version—not by the model's recommendation or self-reported confidence; a high confidence score never bypasses either gate.

## LangChain vs LlamaIndex vs custom orchestration
These options overlap, but each has a center of gravity: LangChain leans toward general composition and integrations, LangGraph toward explicit stateful control, LlamaIndex toward data and retrieval, and custom code toward minimal dependencies. The right answer is usually a boundary decision, not a brand decision—use a framework where the problem is commodity, and keep policy, state, and measurement in code you control.

| Option | Center of gravity | Choose when | Watch out for |
|---|---|---|---|
| **LangChain** | General composition + broad integrations | Mixed RAG/tool workflows, provider portability | Abstraction churn; too much implicit behavior |
| **LangGraph** | Explicit stateful control flow | Agents needing persistence, interrupts, retries | More design work up front; graph complexity |
| **LlamaIndex** | Data ingestion, indexing, retrieval | Retrieval-heavy apps, complex indexes/query engines | Same need to own evaluation and production controls |
| **Custom over SDKs** | Your code, minimal framework | Strict control, simple flows, platform teams | Rebuild integrations, tracing, and eval plumbing |

These are not mutually exclusive: a custom service can use LangChain retrievers, a LangGraph workflow, and a separate evaluation stack. In interviews, justify the boundary: "framework for commodity plumbing; explicit code for policy, state, and measurement."

## Version-pinned implementation guide: December 2026 snapshot

**Optional, dated appendix.** The chapters above are deliberately framework-neutral: adopt LangGraph only when explicit state, persistence, and human gates earn their cost, and keep policy, authorization, and measurement in code you control. This section is the one complete, version-pinned example for follow-up questions and hands-on verification. It targets the **JavaScript** packages because this repository's labs run on Node; Python LangGraph mirrors the state/checkpointer/interrupt/streaming concepts, but its package versions are not pinned here. Exact registry metadata, URLs, and accessed dates are in `labs/ai/langgraph-production/README.md` and `labs/ai/langgraph-production/fixtures/provider-differences.json`.

**Snapshot (npm registry `latest` checked 2026-12-24):** `@langchain/langgraph` 1.8.2, `@langchain/core` 1.5.7, `@langchain/langgraph-checkpoint` 1.2.3, and `langchain` 1.6.14. **These packages are not installed in this repository.** The lab at `labs/ai/langgraph-production/` therefore ships a small documented adapter that mirrors the pinned API surface (`Annotation`/`StateGraph`, `START`/`END`, `MemorySaver`, `interrupt`, `new Command({resume})`, and the `streamMode` payload shapes) plus a deterministic fake chat model and fake payment provider. The refund graph's policy, authorization, idempotency, crash, checkpoint, and event logic are real tested code; the framework runtime, model, payment provider, and persistence are adapted or simulated. Install the exact versions in a scratch project to run the verbatim provider path; the lab README maps adapter calls to the real packages and states the differences. Primary API reference: [LangGraph JS overview](https://docs.langchain.com/oss/javascript/langgraph/overview), [interrupts](https://docs.langchain.com/oss/javascript/langgraph/interrupts), [checkpointers](https://docs.langchain.com/oss/javascript/langgraph/checkpointers), and [streaming](https://docs.langchain.com/oss/javascript/langgraph/streaming) (accessed 2026-12-24; version-sensitive).

### State and reducers

- Declare typed channels with defaults and reducers: the refund example appends to `messages`, `audit`, and `toolErrors`, uses a numeric reducer (tested separately), and keeps last-value channels for `order`, `proposal`, `decision`, `approval`, `refund`, and the idempotency key. Reducers merge each node update into shared state; unknown keys or non-object updates should raise, not be silently dropped.
- Persist deterministic facts in state: the order entitlement, the policy decision, and the idempotency key are written before any side effect so a resumed or retried node reuses them instead of recomputing a new action.
- Route on state, not prose: conditional edges branch on `decision.outcome`, `decision.requiresHumanApproval`, and the validated `approval.decision`. This is what makes transitions testable without a model in the loop.

### Typed tools and the model boundary

- Define each tool with a name, description, argument schema, explicit model visibility, and side-effect flag. Read-only `lookup_order` and `get_refund_policy` are model-visible; `issue_refund` is graph-only (`modelVisible: false`) and side-effecting.
- A governed executor runs model-requested tool calls only if the tool is model-visible and read-only. A hallucinated call to `issue_refund` is refused (`E_TOOL_NOT_MODEL_VISIBLE`) and returned to the model as a structured error; it never reaches the provider. Argument validation rejects missing, extra, or wrong-typed fields before the tool body runs.
- Tool errors are typed and safe (`E_ORDER_NOT_FOUND`, `E_ORDER_NOT_OWNED`, `E_TOOL_ARGS`) so nodes can feed them back or route to a deterministic response without leaking internals.

### Checkpoints, interrupt, and resume

- In the lab, the graph checkpoints after each superstep (plus an initial checkpoint). `getState` exposes the values, the next node, checkpoint metadata/config, and interrupted task payloads (`tasks[].interrupts[]`). A pause inside `approval_gate` saves the **pre-node** values with `next: ["approval_gate"]` and the interrupt payload; it does not claim the node finished.
- `interrupt(payload)` throws out of the node. Resuming with `new Command({resume: approval})` loads the checkpoint, records `run_resumed`, and re-runs only the interrupted node; `interrupt()` then returns the resume value. Upstream model nodes are not re-invoked, and old token deltas are not replayed.
- Duplicate resume after completion is a no-op (no new events, checkpoints, provider calls, or refunds). Explicit errors cover resuming with no checkpoint, a `Command` with no pending interrupt, or `null` input while interrupted; unsupported `Command` fields fail loudly.
- **Checkpointing restores run state; it does not by itself prevent duplicate side effects.** Avoiding a second refund on resume additionally requires write-ahead intent, a deterministic idempotency key persisted before the write, provider-side dedupe/reconciliation, and idempotent replay (see below). The lab uses an in-memory checkpointer; production requires durable persistence.

### Write authorization outside the model

- The model only classifies the request and drafts a `RefundProposal`. `check_policy` is deterministic: it verifies ownership, delivered status, not-already-refunded, allowed reason, positive entitlement, and that the proposed amount **equals** the order's refundable entitlement. The authorized amount is the deterministic entitlement, never a model-chosen number.
- The proposal's `recommendation` can only add caution: `deny` vetoes the write; `escalate` forces human review even for a small refund; `approve` grants nothing and cannot remove a required gate. `selfReportedConfidence` is logged in audit and `modelAdvisory` only; tests show confidence `0.01` versus `0.99` yields identical decisions and approval requests.
- Approval triggers are deterministic facts plus an explicit model escalation request: in the example, entitlement over an illustrative $50.00 auto-approve limit, risk flags, or a billing-dispute reason. The reviewer's resume payload is validated against the interrupt request: `orderId`, `amountCents`, and `policyVersion` must match exactly; `decision` must be `approve` or `deny`; a wrong amount/order, malformed decision, or denial routes to a no-write response and never reaches `execute_refund`.
- Application code—not the model—creates the write grant in `execute_refund` from the deterministic decision and validated approval. The grant is frozen and carries a non-enumerable symbol; `issue_refund` refuses plain objects (anything a model could emit) and mismatched fields. The write tool is not bound to the model, so a model-proposed write is refused before any ledger or provider activity.

### Idempotent side effects and crash recovery

For one logical refund, the lab uses `idempotencyKey = refund:<orderId>:<requestId>:<policyVersion>`, generated deterministically and stored in state by `check_policy`. `execute_refund` builds the grant and calls the hidden write tool, which: verifies the grant/args; returns an existing committed refund from the ledger if present (idempotent replay, no provider call); records/verifies a write-ahead intent; looks up the key at the provider to reconcile an earlier unknown outcome; dispatches once with the key; then records the committed refund. The fake provider dedupes by key.

Three simulated failures pin the recovery behavior:

| Simulated failure | State immediately after the crash | Resume result | Provider dispatches |
|---|---|---|---|
| Provider committed, ledger record lost (unknown outcome) | Provider refund exists; ledger intent still pending | Reconciles by key (`reconciled_from_provider`); no new dispatch | **1** |
| Intent recorded, crash before dispatch | Intent pending; no provider refund | Reuses intent; one dispatch; commits | **1** |
| Side effect committed, checkpoint write failed | Ledger/provider committed; checkpoint still points at `execute_refund`; state has no `refund` | Node re-runs; ledger returns `idempotent_replay`; audit `refund_replayed` | **1** |

Only one node (`execute_refund`) can write, and only after policy and approval gates pass. The idempotency key is per request: preventing two different `requestId`s for the same order from both refunding also requires order-state or business-level uniqueness outside this lab.

### Fine-grained stream versus durable-run events

These are two different records with different guarantees—do not use one as the other:

| | Ephemeral client stream (`graph.stream`) | Durable run events (`RunEventLog`) |
|---|---|---|
| Examples | `messages` token deltas; `custom` progress/policy/approval/commit hints; `updates` keyed by node; `checkpoints` snapshots; `values` | `run_started`, `node_started`, `node_finished`, `checkpoint_saved`, `interrupt`, `run_resumed`, `run_completed`, `run_crashed`, `run_cancelled` |
| Persistence | Best-effort live delivery; not replayed on resume | Durable record (in memory in the lab; external store in production) with replay |
| Identity/order | Arrival order; `messages` metadata carries node/step/run/thread; payloads as emitted | Per-run monotonic `seq`, `eventId = runId:seq`, `threadId`, `step`, `node`, `durable: true`; `read(runId, afterSeq)` cursor |
| Content | Token text and custom hints present | Never contains token/custom/update payloads (asserted) |
| Resume/disconnect | Resume emits only new events; token deltas before a pause are not replayed. A client stream disconnect does **not** cancel the run; an explicit `AbortSignal` does (`run_cancelled`, no write after cancellation is observed) | `run_resumed` appended; earlier events remain and replay from a cursor; state/durable log are authoritative after reconnect |

Stream modes follow the pinned naming: `values`, `updates`, `custom`, `messages`, `checkpoints` (the lab implements these five; `debug`/`tasks`/`tools` and subgraphs are not implemented). A single mode yields the payload directly; multiple modes yield `[mode, payload]`; `messages` yields `[messageChunk, metadata]`; `updates` yields `{ [node]: update }`; `checkpoints` yields `{values, next, config, metadata, tasks}`. Token deltas occur during a node—before its `updates` event and checkpoint snapshot—and custom progress/decision hints arrive in node-execution order. A re-run `approval_gate` re-emits its ephemeral `approval_requested` hint on resume (clients should dedupe by `requestId`); the durable `interrupt` is emitted once. No side effect is triggered by a provisional token or hint; validation/authorization happens in application code first.

### Provider differences to state out loud

APIs and behavior below were checked in primary docs on 2026-12-24; details are version-sensitive. Full source URLs and accessed dates are in `labs/ai/langgraph-production/fixtures/provider-differences.json`.

| Dimension | Examples of what differs | What stays application-owned |
|---|---|---|
| **Tool calling** | OpenAI returns tool calls with JSON arguments (fragmented while streaming); Anthropic returns `tool_use` blocks with parsed `input` and expects `tool_result` blocks; Gemini returns function-call steps/parts; vLLM requires an auto-tool-choice flag plus a matching tool parser/chat template | Schema validation, authorization, timeouts, idempotent execution, audit |
| **Structured output** | OpenAI documents JSON-schema-constrained responses and strict tool schemas; Anthropic documents JSON outputs via `output_config.format` plus strict tool use; Gemini's current docs use a `response_format` schema (older surfaces used `responseMimeType`/`responseSchema`); vLLM uses `structured_outputs` with backends whose names/version behavior changed (e.g., old guided fields removed in v0.12.0, backend option removed in v0.35.0) | Validation outside the model, semantic/policy checks, bounded repair or fallback |
| **Streaming** | Server-sent deltas are fragmented differently: Anthropic streams `text_delta` plus partial JSON strings for tool input (final `input` is an object); OpenAI/Gemini/vLLM stream argument/text deltas; terminal reason (`stop_reason`/`finish_reason`/status) and truncation semantics vary | Accumulate bytes, parse only at boundaries, never treat partial output as final, no side effects from provisional output |
| **Cancellation** | Closing/aborting the client stream is common, but server-side work/billing and cancel APIs differ by provider/endpoint/engine version (vLLM engine abort behavior is version-specific) | Idempotency keys, reconciliation of unknown outcomes, never blind-retry a committed write, gate writes on validation/authorization |

**Interview framing:** the framework layer normalizes some shapes (chat messages, tool-call objects, stream events), but it does not erase these differences. A strong answer names the provider-specific delivery/termination behavior, states what the application validates and authorizes, and shows how a reconnecting client is prevented from re-executing a lost stream's tool call.

### What to verify in the lab

- `labs/ai/langgraph-production/`: run `node --test labs/ai/langgraph-production/tests/*.test.mjs` (34 tests: typed tools/governance, state/reducers, policy/grants, checkpoints/interrupts/crash matrix, stream vs durable events, version pins/provider matrix) and `node labs/ai/langgraph-production/demo.mjs` (deterministic six-scenario demo). The README covers the pinned versions, what is real versus adapted, expected output, rubric, and residual limitations.
- Related executable material: `labs/ai/durable-streaming/` for event-sourced run/stream resume, dedupe, and commit-versus-checkpoint recovery (see [Agent Harness](ai-agent-harness.md)); `labs/ai/structured-output/` for decoder-side masks, compile cache, streaming partial objects, and bounded repair/fallback (see [Structured Outputs and JSON Schema](ai-prompting-tools.md)). For agent workflow contracts and orchestration trade-offs, see [Agents & Workflows](ai-agents-workflows.md); for testing and eval gates, see [Testing strategy](#testing-strategy) and [Evaluation](ai-evaluation.md).

## Common interview questions
### Q1. What is LangChain, and when would you not use it?
- It standardizes model/data/tool interfaces and composition; it is not a model or a quality guarantee.
- Skip it for a single simple call or when you need minimal dependencies and total payload control.
- Adopt it when integrations and consistent streaming/tracing/evals outweigh abstraction cost.

### Q2. Vector store vs retriever?
- A vector store persists and searches vectors; a retriever is the query-time policy returning documents.
- Retrievers can add filters, hybrid search, rewriting, reranking, and parent expansion.

### Q3. How do you make tool calling safe?
- Schema validation, authorization, timeouts, idempotency, bounded iterations, audit logs.
- The model requests; the application executes. Side effects never come straight from raw model text.

### Q4. Agent or explicit workflow?
- Explicit when paths are knowable and stakes are high; agentic when the environment is open-ended.
- Hybrid: deterministic outer graph, bounded agentic node. Compare on success rate, cost, and debuggability.

### Q5. What does LangGraph add?
- Explicit state with reducers, conditional edges, checkpointed durable execution, interrupts for humans, per-node retries.
- It makes long-running, resumable, auditable workflows practical.
- Memory is explicit state: recent turns + working slots + retrieved facts, trimmed for privacy and budget.

### Q6. How do you test a non-deterministic chain?
- Unit test tools/retrievers deterministically; integration test contracts with stubs; eval quality on versioned datasets.
- Assert invariants/structure, use thresholds and repeats, and gate deploys on regression suites.

### Q7. RAG quality dropped after launch. How do you debug?
- Start from traces; check retrieval recall and permissions; inspect rendered prompts; separate retrieval vs generation failures.
- Add failing cases to the eval set before changing chunking/prompts/models.

### Q8. What belongs in production readiness?
- Versioned prompts/models/indexes, fallbacks, rate-limit handling, cost budgets, secret/PII hygiene, idempotent side effects, eval gates, and rollback.

## Final checklist
- [ ] I can explain what LangChain is and is not, without hand-waving.
- [ ] I can justify framework vs plain SDK for a given scenario.
- [ ] I can define models, prompts, parsers, documents, loaders, splitters, embeddings, vector stores, retrievers, tools, Runnables, and LCEL.
- [ ] I can draw indexing and query-time RAG, and decompose failures into retrieval/context/generation.
- [ ] I can explain the tool-calling protocol and its safety controls.
- [ ] I can describe structured output with validation and bounded repair.
- [ ] I can use streaming/async/batching appropriately and name their trade-offs.
- [ ] I can treat memory as explicit, minimal, privacy-aware state.
- [ ] I can argue agents vs explicit graphs and describe a hybrid.
- [ ] I can explain LangGraph state, nodes, edges, checkpointing, interrupts, and retries.
- [ ] I can distinguish durable run resume from client stream resume, and explain why checkpointing alone does not prevent duplicate side effects.
- [ ] I can walk through a version-pinned LangGraph refund graph and name what the model is not allowed to authorize.
- [ ] I can outline tracing and an eval loop with LangSmith conceptually.
- [ ] I can propose unit, integration, and eval-dataset testing for a chain/graph.
- [ ] I can list production controls: versioning, fallbacks, rate limits, cost, secrets, idempotency.
- [ ] I can walk through a support-RAG design and a graph-agent design end to end.
- [ ] I can compare LangChain, LangGraph, LlamaIndex, and custom orchestration without fanboyism.
