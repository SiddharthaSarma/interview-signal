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
21. [Common interview questions](#common-interview-questions)
22. [Final checklist](#final-checklist)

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
Most LLM features reduce to three steps: turn inputs into messages, send them to a model, and turn the model's text into something your code can use. LangChain wraps each step in a standard component, which makes the pieces swappable and easier to trace. A support bot, for example, might render a prompt template with the user's question, call a chat model, and parse the reply into a typed `Answer` object.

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
class Answer(BaseModel):
    answer: str
    citations: list[str]
    confidence: float
    needs_escalation: bool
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
**Scenario:** a SaaS support copilot answers from docs, changelog, and resolved tickets; it must cite sources, respect plan/region entitlements, and escalate low-confidence or sensitive cases.

**Indexing decisions:**
- Sources: docs (HTML), changelog (Markdown), resolved tickets (API). Normalize to text + metadata: `product`, `plan`, `region`, `updated_at`, `acl`, `source_url`.
- Split docs by headings, then token window with modest overlap; keep code blocks intact; prepend document title to each chunk.
- Embed with one pinned model; store in a vector index supporting metadata filters.

**Query path:**
1. Authenticate; derive tenant/plan/region filters.
2. Retrieve a broad set (e.g., K=8) with filters; deduplicate; optionally rerank to the best 3–4 chunks.
3. Build a prompt: role + answer policy + context blocks with source IDs + question. Require citations and "insufficient evidence" behavior.
4. Generate into a schema: `{answer, citations[], confidence, needs_escalation}`.
5. Validate citations exist in retrieved IDs; if confidence low, evidence conflicts, or topic is billing/legal/security → escalate with the trace attached.

```text
# Conceptual prompt skeleton
You are a support copilot. Answer ONLY from CONTEXT. Cite source IDs.
If context is insufficient or conflicting, say so and set needs_escalation=true.
CONTEXT:
[S1] ...chunk... (source_url, updated_at)
[S2] ...chunk...
QUESTION: ...
Return JSON matching the Answer schema.
```

**Why this design:** retrieval is permission-aware; the output contract makes UI and escalation deterministic; every answer is auditable; failures decompose into retrieval vs generation.

**Eval hooks:** retrieval Recall@K on labeled questions; citation precision/recall; faithfulness; escalation precision/recall; latency and cost per resolved ticket.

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

**Graph properties:** conditional edges enforce policy; checkpointing lets a crashed run resume without double-refunding; `attempts` and deadline counters bound the loop; the model never directly calls `issue_refund` — only the graph does after gates pass.

**Why not a free agent:** money movement needs an auditable state machine, not a model's discretion. The model adds language understanding and drafting, not authority.

## LangChain vs LlamaIndex vs custom orchestration
These options overlap, but each has a center of gravity: LangChain leans toward general composition and integrations, LangGraph toward explicit stateful control, LlamaIndex toward data and retrieval, and custom code toward minimal dependencies. The right answer is usually a boundary decision, not a brand decision—use a framework where the problem is commodity, and keep policy, state, and measurement in code you control.

| Option | Center of gravity | Choose when | Watch out for |
|---|---|---|---|
| **LangChain** | General composition + broad integrations | Mixed RAG/tool workflows, provider portability | Abstraction churn; too much implicit behavior |
| **LangGraph** | Explicit stateful control flow | Agents needing persistence, interrupts, retries | More design work up front; graph complexity |
| **LlamaIndex** | Data ingestion, indexing, retrieval | Retrieval-heavy apps, complex indexes/query engines | Same need to own evaluation and production controls |
| **Custom over SDKs** | Your code, minimal framework | Strict control, simple flows, platform teams | Rebuild integrations, tracing, and eval plumbing |

These are not mutually exclusive: a custom service can use LangChain retrievers, a LangGraph workflow, and a separate evaluation stack. In interviews, justify the boundary: "framework for commodity plumbing; explicit code for policy, state, and measurement."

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
- [ ] I can outline tracing and an eval loop with LangSmith conceptually.
- [ ] I can propose unit, integration, and eval-dataset testing for a chain/graph.
- [ ] I can list production controls: versioning, fallbacks, rate limits, cost, secrets, idempotency.
- [ ] I can walk through a support-RAG design and a graph-agent design end to end.
- [ ] I can compare LangChain, LangGraph, LlamaIndex, and custom orchestration without fanboyism.
