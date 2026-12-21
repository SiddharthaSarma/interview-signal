# AI/ML Coding Interviews — Practical Guide

A hands-on guide to AI/ML coding rounds: Python fluency, from-scratch metrics and retrieval, NumPy, LLM API integration, debugging, testing, and a small RAG take-home. Examples are intentionally dependency-light and interview-sized.

> **Interview framing:** The model is rarely the hard part of the round. Interviewers watch whether you clarify constraints, handle shapes and edge cases, avoid data leakage, write testable code, and explain tradeoffs while you work.

---

## Table of Contents
1. [What AI/ML Coding Rounds Test](#what-aiml-coding-rounds-test)
2. [Python Fluency Patterns](#python-fluency-patterns)
3. [Data Manipulation](#data-manipulation)
4. [Core Implementations: Split and Metrics](#core-implementations-split-and-metrics)
5. [Cosine Similarity and Top-k Retrieval](#cosine-similarity-and-top-k-retrieval)
6. [Batching and Tokenizer Intuition](#batching-and-tokenizer-intuition)
7. [Numerically Stable Softmax and Tiny Attention](#numerically-stable-softmax-and-tiny-attention)
8. [NumPy Vectorization](#numpy-vectorization)
9. [API Integration: Retries, Timeouts, Rate Limits, Structured Output](#api-integration-retries-timeouts-rate-limits-structured-output)
10. [Debugging an LLM Feature from Logs and Traces](#debugging-an-llm-feature-from-logs-and-traces)
11. [Testing Non-Deterministic Systems](#testing-non-deterministic-systems)
12. [Small Take-Home: RAG Service](#small-take-home-rag-service)
13. [Common Live-Coding Pitfalls](#common-live-coding-pitfalls)
14. [Practice Problems with Expected Approach](#practice-problems-with-expected-approach)
15. [Common Interview Questions](#common-interview-questions)
16. [Interview-Day Checklist](#interview-day-checklist)

---

## What AI/ML Coding Rounds Test

AI/ML coding rounds test whether you can turn a loosely specified problem into correct, readable code while reasoning about data and production constraints. The interviewer usually cares as much about your assumptions, edge cases, and verification as about the final algorithm.

| Signal | What good looks like | Typical prompt |
|---|---|---|
| **Problem framing** | Clarify inputs, outputs, scale, latency, and metric before coding | "Implement top-k retrieval over 1M vectors" |
| **Coding fluency** | Clean functions, sensible names, no unnecessary framework magic | "Write it in plain Python/NumPy" |
| **ML fundamentals** | Correct metrics, split discipline, shape awareness, numerical stability | "Compute precision/recall without sklearn" |
| **Data reasoning** | Leakage, imbalance, missing values, duplicates, grouping, time order | "Prepare this dataset for training" |
| **Production judgment** | Timeouts, retries, validation, secrets, cost, observability | "Call an LLM API reliably" |

State assumptions and invariants out loud, start with a correct simple version, then optimize. A working brute-force baseline plus a clear optimization path beats an unfinished clever solution.

## Python Fluency Patterns

Python fluency means solving small problems with the language's built-in tools instead of fighting the syntax or reaching for a heavy framework. Interviewers care because ML code is mostly data plumbing, and idiomatic use of dicts, counters, heaps, and generators leaves more time for the actual modeling and edge cases.

- **Hash maps first:** frequency counts, dedupe, grouping, and index lookups are usually O(n) with `dict`/`set`.
- **`Counter` / `defaultdict`:** concise counting and grouping; know `most_common(k)` and its tie behavior.
- **Heaps and sort keys:** `heapq.nlargest(k, iterable, key=...)` avoids sorting everything; `sorted(rows, key=lambda r: (-r.score, r.id))` makes ranking and tie-breaks explicit.
- **Generators:** stream files and batches instead of materializing large datasets.
- **Dataclasses, type hints, copy discipline:** make contracts obvious and avoid mutating caller-owned objects; know shallow vs deep copy.

```python
from collections import Counter

def top_k_frequent(items: list[str], k: int) -> list[str]:
    if k <= 0:
        return []
    counts = Counter(items)
    # most_common preserves first-seen order among equal counts
    return [item for item, _ in counts.most_common(k)]
```

## Data Manipulation

Data manipulation is the unglamorous work of turning raw rows into a dataset you can trust. The central risk is leakage: letting information from the validation or test set influence training, which produces great offline scores and disappointing real-world results.

Before modeling, inspect schema, dtypes, missingness, duplicates, label balance, units, time zones, and outliers. Then protect evaluation integrity:

- **Split before fitting preprocessing.** Compute imputation values, vocabularies, and normalization statistics on training data only; persist the fitted artifact with the model.
- **Prevent group leakage:** the same user, patient, document, or near-duplicate must not appear in both train and validation.
- **Respect time:** for future prediction, train on the past and validate on later data; random splits can overstate quality.

```python
# Correct: statistics learned from train only, then applied to both splits
fill_value = train["age"].median()
train["age"] = train["age"].fillna(fill_value)
val["age"] = val["age"].fillna(fill_value)
```

## Core Implementations: Split and Metrics

This section writes two building blocks from scratch: a train/validation split and classification metrics. A split separates data used for learning from data used for honest evaluation; precision, recall, and F1 then summarize the kinds of mistakes a classifier makes. Interviewers ask for these without libraries to check that you understand the definitions, shapes, and edge cases rather than just an API call.

```python
import numpy as np

def train_val_split(n: int, val_ratio: float = 0.2, seed: int = 42):
    if n < 2:
        raise ValueError("need at least two examples")
    if not 0.0 < val_ratio < 1.0:
        raise ValueError("val_ratio must be in (0, 1)")
    rng = np.random.default_rng(seed)
    indices = rng.permutation(n)
    n_val = min(max(1, int(round(n * val_ratio))), n - 1)
    return indices[n_val:], indices[:n_val]  # train_idx, val_idx
```

For classification, define the confusion-matrix convention explicitly: **rows = actual, columns = predicted**. Use `np.divide(..., where=...)` to make zero-denominator behavior deliberate.

```python
import numpy as np

def confusion_matrix(y_true, y_pred, n_classes: int) -> np.ndarray:
    cm = np.zeros((n_classes, n_classes), dtype=int)
    for t, p in zip(y_true, y_pred):
        if not (0 <= t < n_classes and 0 <= p < n_classes):
            raise ValueError("label out of range")
        cm[t, p] += 1
    return cm

def precision_recall_f1(cm: np.ndarray):
    tp = np.diag(cm).astype(float)
    fp = cm.sum(axis=0) - tp
    fn = cm.sum(axis=1) - tp
    precision = np.divide(tp, tp + fp, out=np.zeros_like(tp), where=(tp + fp) > 0)
    recall = np.divide(tp, tp + fn, out=np.zeros_like(tp), where=(tp + fn) > 0)
    f1 = np.divide(2 * precision * recall, precision + recall,
                   out=np.zeros_like(tp), where=(precision + recall) > 0)
    return precision, recall, f1
```

**Averaging:** macro = unweighted mean across classes; weighted = support-weighted; micro = pool TP/FP/FN globally. For single-label multiclass, micro-F1 equals accuracy. Report per-class values when classes are imbalanced.

## Cosine Similarity and Top-k Retrieval

Cosine similarity compares two vectors by the angle between them, so it measures direction rather than magnitude; it is the standard way to ask “how similar is this query to that document?” Top-k retrieval scores every document and returns the k best matches, which is the core of semantic search and retrieval-augmented generation (RAG). The code below implements both with shape checks and deterministic tie-breaking.

```python
import numpy as np

def cosine_similarity(a, b) -> float:
    a = np.asarray(a, dtype=float)
    b = np.asarray(b, dtype=float)
    denom = np.linalg.norm(a) * np.linalg.norm(b)
    if denom == 0:
        raise ValueError("cosine similarity is undefined for zero vectors")
    return float((a @ b) / denom)

def top_k_retrieval(query, doc_vectors, k: int):
    q = np.asarray(query, dtype=float)
    X = np.asarray(doc_vectors, dtype=float)
    if q.ndim != 1 or X.ndim != 2 or X.shape[1] != q.size:
        raise ValueError("expected query (d,) and documents (n, d)")
    if not 1 <= k <= len(X):
        raise ValueError("k out of range")
    q_norm = np.linalg.norm(q)
    d_norms = np.linalg.norm(X, axis=1)
    if q_norm == 0 or np.any(d_norms == 0):
        raise ValueError("cosine similarity is undefined for zero vectors")
    scores = (X @ q) / (d_norms * q_norm)
    # score descending, then index ascending for deterministic ties
    order = np.lexsort((np.arange(len(X)), -scores))[:k]
    return [(int(i), float(scores[i])) for i in order]
```

Complexity: scoring is O(nd); a full sort is O(n log n). For large n, use `argpartition` to get top-k in average O(n), then sort only k items; for streaming data, maintain a size-k min-heap at O(n log k) time and O(k) extra space.

## Batching and Tokenizer Intuition

Batching groups items so they can be processed efficiently, while tokenization turns text into the units a model actually reads. LLMs generally do not consume whole words; they consume subword tokens, and token count drives context limits and cost. The examples below are intentionally minimal, but they show the edge cases — empty input, invalid sizes, and a final smaller batch — that interviewers look for.

```python
import re

def batches(items, batch_size: int):
    if batch_size <= 0:
        raise ValueError("batch_size must be positive")
    for start in range(0, len(items), batch_size):
        yield items[start:start + batch_size]  # last batch may be smaller

def simple_tokenize(text: str) -> list[str]:
    return re.findall(r"\w+|[^\w\s]", text.lower())
```

**Batching:** preserve order when required, handle empty input, avoid unnecessary padding, and consider token-based batches because equal item counts can have very different token counts. **Tokenization:** real LLMs generally use subword methods (for example BPE-style or related algorithms), not whitespace splitting; `simple_tokenize` is only a teaching example. Use the model's actual tokenizer, account for special tokens, and remember that token count drives context limits and cost.

## Numerically Stable Softmax and Tiny Attention

Softmax turns a row of scores into probabilities that sum to 1, and attention uses it to decide how much each token should listen to every other token. Both involve exponentials and dot products that can overflow or saturate in floating-point arithmetic, so the implementation details below are about staying numerically safe without changing the math.

Subtracting the row maximum leaves softmax unchanged mathematically but prevents `exp` overflow. Scale attention scores by `sqrt(d_k)` so dot products do not grow too large and saturate softmax.

```python
import numpy as np

def softmax(x, axis: int = -1) -> np.ndarray:
    x = np.asarray(x, dtype=float)
    shifted = x - np.max(x, axis=axis, keepdims=True)
    exp_x = np.exp(shifted)
    return exp_x / exp_x.sum(axis=axis, keepdims=True)

def attention(Q, K, V):
    Q, K, V = (np.asarray(a, dtype=float) for a in (Q, K, V))
    if Q.shape[-1] != K.shape[-1] or K.shape[-2] != V.shape[-2]:
        raise ValueError("incompatible Q, K, V shapes")
    scores = (Q @ np.swapaxes(K, -1, -2)) / np.sqrt(Q.shape[-1])
    weights = softmax(scores, axis=-1)
    return weights @ V, weights
```

Example: `Q` shape `(2, 3)`, `K` shape `(4, 3)`, `V` shape `(4, 2)` gives output `(2, 2)` and attention weights `(2, 4)`. Each weight row sums to 1. For padding masks, add `0` at valid positions and `-inf` at masked positions **before** softmax, and ensure each row has at least one valid position.

## NumPy Vectorization

Vectorization means expressing an operation over a whole array so NumPy runs it in optimized native code, instead of stepping through elements in a Python loop. It is usually faster and closer to the math, but it can allocate large temporary arrays and makes shape mistakes easier to hide — so verify against a small loop-based example.

- Prefer array operations over Python loops: they execute in optimized native code and express intent clearly.
- Use `axis` deliberately: `X.sum(axis=1)` is per-row; `axis=0` is per-column. Broadcasting aligns trailing dimensions, so verify shapes instead of relying on accidental `(n,)` vs `(n, 1)` behavior.
- Vectorization can trade memory for speed. Chunk large pairwise computations instead of creating a giant temporary.

```python
import numpy as np

def row_normalize(X, eps: float = 1e-12) -> np.ndarray:
    X = np.asarray(X, dtype=float)
    norms = np.linalg.norm(X, axis=1, keepdims=True)
    return X / np.maximum(norms, eps)
```

Verify a vectorized result against a tiny loop-based example, benchmark realistic sizes, and mention dtype (`float32` vs `float64`) and memory layout when performance matters.

## API Integration: Retries, Timeouts, Rate Limits, Structured Output

Calling an LLM API from a real application is different from a notebook demo: networks time out, providers rate-limit, and responses can be malformed. The wrapper below adds the production essentials — bounded retries with backoff and jitter, timeouts, and schema validation — so a transient failure does not become a user-facing outage or a corrupted write.

```python
import os, random, time
import requests
from pydantic import BaseModel, Field

class Answer(BaseModel):
    answer: str
    citations: list[str]
    confidence: float = Field(ge=0, le=1)

def generate(payload: dict, max_attempts: int = 5) -> Answer:
    headers = {"Authorization": f"Bearer {os.environ['LLM_API_KEY']}"}
    for attempt in range(max_attempts):
        try:
            r = requests.post("https://api.example.com/v1/generate",
                              json=payload, headers=headers, timeout=(5, 60))
            if r.status_code == 429 or 500 <= r.status_code < 600:
                if attempt == max_attempts - 1:
                    r.raise_for_status()
                retry_after = r.headers.get("Retry-After")
                delay = (float(retry_after) if retry_after else
                         min(20.0, 0.5 * 2 ** attempt) + random.random())
                time.sleep(delay)
                continue
            r.raise_for_status()  # other 4xx: fix the request, do not retry
            return Answer.model_validate(r.json()["output"])
        except (requests.Timeout, requests.ConnectionError):
            if attempt == max_attempts - 1:
                raise
            time.sleep(min(20.0, 0.5 * 2 ** attempt) + random.random())
    raise RuntimeError("unreachable")
```

Key points:

- **Timeouts and retries:** set connect/read timeouts and an overall deadline; retry 429, 5xx, and transient network failures with capped exponential backoff **plus jitter**. Honor `Retry-After`; do not blindly retry 400/401/403/404.
- **Side effects:** make writes idempotent or deduplicate them; a timeout does not prove the server did not process the request.
- **Rate limits:** bound concurrency with a worker pool/semaphore, smooth bursts client-side, and queue or shed load under pressure.
- **Structured output:** validate against a schema before use. On validation failure, do one bounded repair attempt with the error details, then fall back safely. Keep API keys in environment/secret managers, never source.

## Debugging an LLM Feature from Logs and Traces

An LLM feature is a pipeline — retrieval, prompt assembly, model call, validation, tools — so a bad answer is a symptom, not a diagnosis. Debugging means using traces to find which stage went wrong, and the usual surprise is that the model never saw what you assumed it saw.

Reproduce with a trace ID, then inspect the **exact model input**, not just the user's message: system/template version, history, retrieved chunks, tool outputs, and truncation.

| Symptom | Likely places to inspect |
|---|---|
| Fluent answer, wrong facts | Retrieval miss, stale index, unsupported generation, missing citation check |
| Answer ignores recent documents | Ingestion lag, cache key, index version, ACL filter |
| JSON/schema failures | Token limit, finish reason, prompt contract, validator/repair path |
| Cross-user or cross-tenant data | Cache scope, tenant filter, retrieval-before-authorization bug |
| High latency/cost | Long context, excessive top-k, retries, tool loops, large max tokens |

Workflow: compare a good trace and bad trace; classify the failing stage (auth → retrieval → prompt assembly → model → validation → tools → rendering); change one variable at a time; then convert the reproduction into a regression eval. Redact PII/secrets in shared traces.

## Testing Non-Deterministic Systems

Traditional tests assume the same input gives the same output, but LLM systems are stochastic and can change when a provider updates a model. Testing them means separating deterministic code from model behavior, asserting properties and facts rather than exact prose, and treating evals as repeated measurements with a pass rate instead of a single green run.

- **Unit-test deterministic code:** chunking, metrics, retrieval filters, batching, prompt assembly, and validators with a fake model.
- **Contract and invariant tests:** output must satisfy schema, labels, citation format, and budgets; softmax rows sum to 1, metrics stay in [0, 1], splits do not overlap.
- **Golden evals with repeated sampling:** version inputs with expected facts, source IDs, or rubrics; include unanswerable and adversarial cases. Run stochastic cases N times and report pass rate — one green run proves little.
- **Separate test layers:** fast mocked unit tests on every commit; a small live smoke suite; larger scheduled evals to catch vendor/model drift.
- **Avoid brittle assertions:** do not snapshot exact prose. Assert facts, structure, citations, and policy behavior. Calibrate any LLM-as-judge against human review.

## Small Take-Home: RAG Service

RAG, or retrieval-augmented generation, answers a question by first fetching relevant passages from your own documents and then asking the model to answer from that evidence, with citations. This take-home asks you to build a small version as a service, including the parts that make it trustworthy: tenant isolation, idempotent ingestion, token budgets, and a safe fallback when the context is insufficient.

```mermaid
flowchart LR
    D["Documents + source ACLs"] --> I["Ingest: validate, dedupe, chunk"]
    I --> V["Vector index + metadata"]
    Q["Query + authenticated tenant/user"] --> R["Retrieve with tenant/ACL filters"]
    V --> R
    R --> P["Build prompt: context is data, cite sources"]
    P --> L["LLM with timeout/retry"]
    L --> O["Validate schema, citations, policy"]
    O --> A["Answer + citations or safe fallback"]
```

**Design outline**

- `POST /documents`: validate type/size, compute content hash, make ingestion idempotent, store `doc_id`, `chunk_id`, text, source URI, tenant, ACL, and version. Return an ingestion status.
- `POST /query`: derive tenant/user from the session, retrieve only authorized chunks, fit context to a token budget, and return `answer`, `citations`, and `trace_id`.
- Retrieval: pre-filter tenant/ACL before top-k, deduplicate near-identical chunks, and cap chunks per source. Never rely on post-generation filtering for isolation.
- Generation: delimit retrieved text as data, require citations, and allow "insufficient context" rather than forcing an answer. Propagate deletion to the index, version embeddings/prompts, redact logs, and expose latency/error/retrieval metrics.

**Tests to include**

| Layer | Cases |
|---|---|
| Unit | Chunk boundaries, stable IDs/idempotency, ACL filter, token budget, citation validator |
| Integration | Fake embedder/LLM: ingest → query → cited answer; re-ingest unchanged doc; delete doc |
| Security | Tenant A cannot retrieve tenant B canary docs; injected instructions in retrieved text are treated as data |
| Eval | Golden questions with expected source IDs; unanswerable questions; adversarial retrieval cases |
| Reliability | Timeout/429 handling, malformed model output, empty corpus, oversized document |

## Common Live-Coding Pitfalls

Most weak rounds are lost on avoidable habits, not hard algorithms: coding before clarifying, leaking data across splits, or never running the code. The table pairs each pitfall with the correction so you can use it as a quick pre-round review.

| Pitfall | Correction |
|---|---|
| Coding before clarifying scale and metric | Spend two minutes on contract, examples, and constraints; write shapes in comments |
| Random split before dedupe/grouping | Split by group or time when the data has dependencies |
| Fitting preprocessing on all data | Fit on train only; keep transforms with the model |
| Sorting everything for top-k | Use a heap or `argpartition`; state complexity |
| Hardcoded keys, no timeout, retry every error | Env secrets, connect/read timeouts, retry only transient failures |
| Exact-match assertions on LLM prose | Assert schema, facts, citations, and invariants |
| Never running the code | Test a tiny example, an edge case, and a failure path |

## Practice Problems with Expected Approach

These are representative problems you can practice end to end, and the “expected approach” column is the shape of a strong answer rather than a full solution. Use them to rehearse narrating constraints, choosing data structures, and stating complexity before you code.

| Problem | Expected approach |
|---|---|
| Implement k-fold cross-validation | Shuffle indices once; make folds; rotate validation fold; fit preprocessing inside each fold; report mean and spread |
| Top-k over vectors too large for RAM | Memory-map blocks, normalize once, score blockwise, keep a size-k min-heap; O(nd) time, O(k) extra space |
| Deduplicate documents before indexing | Normalize text, exact content hash, optional near-duplicate detection, preserve provenance, idempotent upsert |
| Evaluate an imbalanced classifier | Stratified/group-aware split, per-class precision/recall/F1, confusion matrix, macro/weighted averages, inspect errors |
| Batch embedding job under rate limits | Token-aware queue, bounded concurrency, 429/`Retry-After` handling, checkpoints, idempotent writes, dead-letter failures |
| RAG cites the wrong document | Reproduce trace, inspect query/filters/scores, build a labeled retrieval case, verify citations against source spans, add regression test |

## Common Interview Questions

| Question | Answer points |
|---|---|
| Why use stratified splitting? | Preserves class proportions, important for rare classes and stable estimates. Use group-aware or time-based splits for dependent rows; stratification alone does not prevent group leakage. |
| Precision vs recall? | Precision = TP/(TP+FP); recall = TP/(TP+FN); F1 is their harmonic mean. Choose by the relative cost of FP vs FN and define zero-denominator behavior. |
| Why subtract the max in softmax? | Prevents overflow with no mathematical change. In attention, also scale by `sqrt(d_k)` and apply masks before softmax. |
| How do you test an LLM feature? | Deterministic tests around the model, schema/invariants, versioned golden evals, repeated runs for stochastic behavior, and scheduled live evals. Exact prose snapshots are brittle. |
| Which failures should you retry? | Timeouts, connection errors, 429, and most 5xx with capped backoff and jitter. Honor `Retry-After`, use idempotency for side effects, fail fast on other 4xx. |

---

## Interview-Day Checklist

- [ ] Clarify input/output contract, scale, metric, latency, and allowed libraries; state a simple baseline and its complexity before optimizing.
- [ ] Write shapes next to array code; handle empty input, zero vectors, invalid k, ties, zero denominators, and dtype choices.
- [ ] Keep train/validation separation clean; fit preprocessing on train only.
- [ ] Use deterministic seeds in examples, while remembering seeds do not guarantee identical hosted-LLM output.
- [ ] Test a tiny hand-computable example plus one edge case and one failure path.
- [ ] For APIs: environment secrets, connect/read timeouts, bounded jittered retries, `Retry-After`, schema validation, and idempotency.
- [ ] For LLM systems: trace retrieval IDs/scores, prompt version, token use, tool calls, and validation outcomes.
- [ ] Narrate tradeoffs, avoid framework magic, and leave time to run and review the code.