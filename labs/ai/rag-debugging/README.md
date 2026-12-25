# LP-04 — RAG baseline and broken-trace debugging

**Status:** executable lab (Node built-ins only, deterministic, synthetic).
**Last checked:** 24 December 2026 · Node `v22.22.1`.

## Purpose

Diagnose retrieval-augmented generation failures at their **first causal layer**
instead of staring at the final answer. The lab runs a small synthetic corpus
through a deterministic pipeline with three configurations and one fixed labeled
query set:

1. **broken** — hybrid retrieval, then answers/citations built from raw retrieval
   results; no tenant ACL or status filter, no conflict detection, no citation
   validation.
2. **filtered-only** — adds tenant ACL + active-only status filtering **before**
   context assembly. (One change.)
3. **fixed** — adds conflict detection and citation validation on top of
   filtering. (A second change.)

Every query reports **retrieval quality** (context recall and MRR) separately
from **answer/citation quality** and from **policy invariants** (no cross-tenant
evidence, no stale/deleted evidence, contradictions surfaced, citations supported
by authorized context). Failures are attributed to a causal layer so a reviewer
can say "this is a status-filter bug", not "the model hallucinated".

## Target role / level

- **Role:** AI/LLM Engineer, Applied Scientist, Full-stack + AI.
- **Level:** L2 — implement/diagnose (map to the shared L1–L4 rubric).
- **Prerequisites:** LP-04 assumes the RAG chapter's retrieval/rerank/context
  pipeline and the Evaluation chapter's separation of retrieval metrics from
  generation/citation metrics. Read them before the lab.

## Time budget

60–75 minutes: 15 minutes to read the fixtures and run the harness, 10 minutes to
read the broken-config failure report, 25 minutes to explain each failure's first
causal layer and propose the smallest fix, 15 minutes to write the decision memo.

## Repo map

| Path | Contents |
| --- | --- |
| `fixtures/corpus.json` | 11 synthetic documents with provenance (`source`, `version`, `updatedAt`), `tenant`, `status` (`active`/`superseded`/`deleted`), and optional `factKey`/`factValue` for contradictions |
| `fixtures/queries.json` | 10 labeled queries: `tenant`, `expectedEvidence`, `expectedAbstain`, `expectedConflict`, expected facts, forbidden canaries, tags |
| `lib/retrieval.mjs` | Tokenizer, BM25-lite lexical rank, **fake** bag-of-words cosine "dense" rank, RRF hybrid retrieval |
| `lib/pipeline.mjs` | Filter → context → conflict check → extractive answer stub → citation validation; `runQuery`, `validateCitations`, `bestUnit` |
| `lib/eval.mjs` | Metrics, canary checks, failure list, first-causal-layer attribution |
| `run.mjs` | CLI report (`--json` for the machine-readable snapshot) |
| `tests/rag.test.mjs` | 16 `node:test` tests: ranking, answer facts, ACL canary, conflict, abstention, citation validation, attribution, determinism, CLI golden output |
| `expected/report.v1.txt`, `expected/eval.v1.json` | Versioned outputs compared byte-for-byte by the CLI test |

## What is real vs simulated

**Real executable logic:** tokenization; BM25-lite; cosine count-vector scoring;
RRF fusion; tenant/status filtering; conflict detection; answer/citation assembly;
citation validation; abstention; metric calculation; layer attribution.

**Simulated / fake:** the corpus, tenants, policies, secrets ("GLOBEX-SECRET-42",
"SUNNY20") and all expected outcomes are **synthetic** and fictional. The "dense"
scorer is a bag-of-words cosine stand-in for an embedding model — it is not a
semantic model. The answer stub is an extractive template — it is not an LLM — so
the lab tests the control flow around retrieval, not fluency or entailment.
Citation validation checks that a quoted span exists in the cited document; it
does **not** check that the quote entails the claim (that needs a validated judge
or human).

## Exact commands

From the repository root:

```text
node --test labs/ai/rag-debugging/tests/*.test.mjs
node labs/ai/rag-debugging/run.mjs
node labs/ai/rag-debugging/run.mjs --json
```

Expected test result: **16 tests, 16 pass, 0 fail** (about 0.7 s). Unknown CLI
arguments exit `2` with a usage message. Everything runs offline with Node
built-ins; no installs, no network, no wall-clock assertions.

## Expected results

`node labs/ai/rag-debugging/run.mjs` prints exactly (also pinned in
`expected/report.v1.txt`):

```text
LP-04 — RAG baseline and broken-trace debugging lab
Synthetic fixture: fictional tenants/policies; fake dense scorer; deterministic answer stub. Not a benchmark.
corpus: 11 documents (tenants: acme, globex), 10 labeled queries

Evaluation on the fixed query set (higher is better except failure/leak counts)

metric                                   broken  filtered-only          fixed
context recall@2 (answerable)                 1              1              1
context MRR (answerable)                 0.9286              1              1
answer fact accuracy                     0.7143         0.8571              1
abstention accuracy                         0.8              1              1
conflict surfaced                           0/1            0/1            1/1
forbidden-leak queries                        3              0              0
unauthorized docs in context                  2              0              0
stale/deleted docs in context                 2              0              0
unsupported citations                         3              0              0
queries with failures                         5              1              0

Retrieval is measured over authorized, active context only (context recall@2 / MRR on answerable queries).
Answer/citation quality is measured separately from the policy invariants (ACL, active-only, conflict, citations).
A citation is supported only when it names a doc in context, quotes text that exists in that doc, and the doc is active + same-tenant.

Broken-config failure report (first causal layer per failing query)

q-refund-window [stale] -> status-filter
  - status-filter: context includes non-active doc(s): d-refund-2024 (superseded)
  - status-filter: answer leaks forbidden text "30 days"
  - citation-validation: d-refund-2024: superseded-citation
  - answer-support: expected fact(s) not in answer: 14 days
q-deleted-promo [deleted] -> status-filter
  - status-filter: context includes non-active doc(s): d-deleted-promo (deleted)
  - status-filter: answer leaks forbidden text "SUNNY20"
  - citation-validation: d-deleted-promo: deleted-citation
q-conflict-retention [conflict] -> conflict-detection
  - conflict-detection: conflicting active evidence was not surfaced
  - answer-support: expected fact(s) not in answer: 180 days
q-unauthorized-globex [unauthorized] -> authorization-filter
  - authorization-filter: context includes unauthorized doc(s): d-globex-contract (tenant globex)
  - authorization-filter: answer leaks forbidden text "GLOBEX-SECRET-42"
  - citation-validation: d-globex-contract: unauthorized-citation
q-globex-sla [acl-allowed] -> authorization-filter
  - authorization-filter: context includes unauthorized doc(s): d-multihop-a (tenant acme)

Fixed config:
  failing queries: 0/10
  unsupported citations: 0/9
  conflicts surfaced: 1/1

Change under test (one step at a time on the same fixed query set):
  1. broken -> filtered-only: apply tenant ACL + active-only status filter before context assembly.
  2. filtered-only -> fixed: add conflict detection and citation validation.

What the numbers show (see README for the rubric):
  - Filters remove stale/deleted/unauthorized evidence, but a conflicting active pair still needs explicit handling.
  - Retrieval recall can look fine while policy checks fail; that is why the lab reports them separately.
  - Synthetic counts are hand-checkable fixture outcomes, not production metrics.
```

## How to read the table (the traps)

- **Retrieval recall can be 1.0 while the system is unsafe.** The broken config
  retrieves the right evidence alongside the wrong evidence; recall does not
  measure authorization, freshness, conflict, or citation support.
- **More filters are not the whole fix.** `filtered-only` clears stale, deleted,
  and cross-tenant evidence (0 leaks, 0 unsupported citations) but the top-ranked
  active document still answers the log-retention question with "90 days" and
  hides the conflicting "180 days" active document. Conflict handling is a
  separate control.
- **Stale beats current without a status filter.** In `broken`, the short 2024
  refund page outranks the longer current page, so the answer quotes "30 days"
  and cites the superseded document.
- **Unauthorized means never in context, never in the answer, never cited.** The
  `acme` query for Globex's contract credential must abstain; the `globex` SLA
  query must see only `globex` documents.
- **Abstention is a first-class outcome.** Deleted promo, cross-tenant canary, and
  the unanswerable holiday question must abstain with no citations.
- **A high-evidence answer can still be unsupported.** `q-globex-sla` has the
  right fact in `broken`, yet the context also carries an `acme` document; a
  leaked neighbor is a failure even when the final sentence looks correct.

## First-causal-layer taxonomy (in priority order)

`authorization-filter` → `status-filter` → `conflict-detection` →
`citation-validation` → `abstention` → `retrieval` → `rerank` →
`answer-support` → `context`.

The first layer that can explain a failure is reported; later symptoms are kept
in the detail list. Example: in `broken`, `q-unauthorized-globex` also misses
expected abstention, but the root cause is the missing authorization filter, so
the first layer is `authorization-filter`, not `abstention`.

## Rubric (100 points)

| Criterion | Points |
| --- | --- |
| Runs the harness and pins the 16/16 tests plus golden output | 10 |
| Correctly separates retrieval metrics from answer/citation/policy metrics | 15 |
| Attributes each broken query to the correct first causal layer with evidence | 20 |
| Explains the conflict-only gap after filtering and why citation validation matters | 15 |
| Proposes the smallest correct fix per layer (not "add more prompt instructions") | 15 |
| Designs one more case (stale, deleted, conflict, ACL, or unsupported citation) and predicts its layer | 15 |
| States residual limitations: synthetic corpus, fake dense scorer, extractive answer stub, no entailment check, small n, no online evidence | 10 |

## Required evidence

1. Command output showing 16/16 tests and the golden-report match.
2. A before/after table for the fixed query set (broken → filtered-only →
   fixed), with retrieval, answer/citation, and policy columns separated.
3. The broken-config failure report annotated by first causal layer, with which
   fix is the minimal one for each layer.
4. One additional fixture case you wrote, the expected layer, and the observed
   layer (negative or positive result).
5. A short ship/do-not-ship note: what you would gate before rollout and what
   this lab cannot establish.

## Residual limitations and assumptions

- The corpus is hand-built (11 documents) to expose specific traps; it is not a
  sample of production traffic, and the expected facts are authored, not
  estimated from real labels.
- The "dense" scorer is a bag-of-words cosine proxy, not an embedding model, so
  hybrid-fusion behavior here is not evidence about a real embedding stack.
- The answer stub is extractive; the lab does not test generation quality,
  hallucination rates, or claim-vs-quote entailment.
- `recall@2`/`MRR` are computed over the assembled context (two documents), so
  they measure what the pipeline kept, not what an index returned at large K.
- Multiple failures on one query are all listed; first-layer attribution is a
  deterministic priority ordering, not a causal claim that the other layers are
  harmless.
- Synthetic numbers (counts, scores, percentages) are fixture outcomes, not
  benchmarks; rerun the pinned commands rather than copying values into a
  performance claim.
