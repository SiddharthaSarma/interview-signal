# AI/ML Coding Interviews — Practical Guide

A hands-on guide to AI/ML coding rounds: Python fluency, from-scratch metrics and retrieval, NumPy, LLM API integration, debugging, testing, and a small RAG take-home. Examples are intentionally dependency-light and interview-sized.

> **Interview framing:** The model is rarely the hard part of the round. Interviewers watch whether you clarify constraints, handle shapes and edge cases, avoid data leakage, write testable code, and explain tradeoffs while you work.

> **Executable reference:** the tested versions of the fragments in this chapter live in `labs/ai/coding-fragments/` (Node 22 built-ins only, deterministic fake transport/clock, no dependencies). The Python/NumPy excerpts below (Python 3.10+ syntax) are focused, interview-facing teaching code written to match those tested contracts — not a production-ready SDK. The lab README records prerequisites, time budget, exact run commands, expected results (`70` tests), rubric, and residual limitations; run `node --test labs/ai/coding-fragments/tests/*.test.mjs` from the repo root to verify the contracts.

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
    if not isinstance(n, (int, np.integer)) or isinstance(n, bool) or n < 2:
        raise ValueError("n must be an integer >= 2")
    if not 0.0 < val_ratio < 1.0:
        raise ValueError("val_ratio must be in (0, 1)")
    if not isinstance(seed, (int, np.integer)) or isinstance(seed, bool) or not 0 <= seed < 2**32:
        raise ValueError("seed must be an integer in [0, 2**32)")
    rng = np.random.default_rng(seed)
    indices = rng.permutation(n)
    n_val = min(max(1, int(round(n * val_ratio))), n - 1)  # Python round is half-to-even
    return indices[n_val:], indices[:n_val]  # train_idx, val_idx
```

Validation size is clamped to `[1, n-1]`, so `n=2` puts one example in each split, and invalid `n`, `val_ratio`, or `seed` fail before any sampling. The lab (`labs/ai/coding-fragments/tests/split.test.mjs`) pins the exact partition, disjointness, determinism, half-to-even rounding, and invalid inputs. Its fixtures use a 32-bit `mulberry32` PRNG, not NumPy's PCG64, so exact index order differs from `default_rng`; the split sizes and invariants match this formula.

For classification, define the confusion-matrix convention explicitly: **rows = actual, columns = predicted**. Validate before building it: `y_true` and `y_pred` must have equal length (a plain `zip` silently drops unmatched elements), `n_classes` must be a positive integer, and every label must be an integer in `[0, n_classes)`. Use `np.divide(..., where=...)` to make zero-denominator behavior deliberate. Empty input is allowed only when both lengths match — it yields a zero matrix and zero metrics; if an evaluation requires at least one example, reject it before calling.

```python
import numpy as np

def _is_int(value) -> bool:
    return isinstance(value, (int, np.integer)) and not isinstance(value, bool)

def confusion_matrix(y_true, y_pred, n_classes: int) -> np.ndarray:
    if not _is_int(n_classes) or n_classes <= 0:
        raise ValueError("n_classes must be a positive integer")
    if len(y_true) != len(y_pred):
        raise ValueError("y_true and y_pred must have equal length")
    cm = np.zeros((n_classes, n_classes), dtype=int)
    for t, p in zip(y_true, y_pred, strict=True):  # strict=True is defense in depth
        if not (_is_int(t) and _is_int(p)):
            raise ValueError("labels must be integers")
        if not (0 <= t < n_classes and 0 <= p < n_classes):
            raise ValueError("label out of range")
        cm[int(t), int(p)] += 1
    return cm

def precision_recall_f1(cm: np.ndarray):
    cm = np.asarray(cm)
    if cm.ndim != 2 or cm.shape[0] != cm.shape[1] or cm.shape[0] == 0:
        raise ValueError("cm must be a non-empty square matrix")
    if not np.issubdtype(cm.dtype, np.integer) or np.any(cm < 0):
        raise ValueError("cm counts must be non-negative integers")
    tp = np.diag(cm).astype(float)
    fp = cm.sum(axis=0) - tp
    fn = cm.sum(axis=1) - tp
    precision = np.divide(tp, tp + fp, out=np.zeros_like(tp), where=(tp + fp) > 0)
    recall = np.divide(tp, tp + fn, out=np.zeros_like(tp), where=(tp + fn) > 0)
    f1 = np.divide(2 * precision * recall, precision + recall,
                   out=np.zeros_like(tp), where=(precision + recall) > 0)
    return precision, recall, f1

def summarize_metrics(cm: np.ndarray) -> dict:
    """Macro over observed classes, micro pooled, weighted by support."""
    precision, recall, f1 = precision_recall_f1(cm)
    support = cm.sum(axis=1)
    predicted = cm.sum(axis=0)
    observed = (support > 0) | (predicted > 0)  # class appears in y_true or y_pred
    def mean_observed(values):
        return float(values[observed].mean()) if observed.any() else 0.0
    def support_weighted(values):
        total = support.sum()
        return float((values * support).sum() / total) if total else 0.0
    tp, total = float(np.diag(cm).sum()), float(cm.sum())
    micro = tp / total if total else 0.0  # equals accuracy for single-label multiclass
    return {
        "precision": precision, "recall": recall, "f1": f1,
        "macro": {name: mean_observed(v) for name, v in
                  (("precision", precision), ("recall", recall), ("f1", f1))},
        "weighted": {name: support_weighted(v) for name, v in
                     (("precision", precision), ("recall", recall), ("f1", f1))},
        "micro": {"precision": micro, "recall": micro, "f1": micro},
        "accuracy": micro,
    }
```

**Averaging:** macro = unweighted mean across **observed** classes (classes present in `y_true` or `y_pred`; an absent class reports 0 per-class but is not averaged — this matches scikit-learn's default label set). Weighted = support-weighted mean; micro = pool TP/FP/FN globally. For single-label multiclass, micro precision, recall, and F1 all equal accuracy. Report per-class values when classes are imbalanced, and state the macro label-set convention explicitly so an absent class is neither silently averaged as 0 nor silently skipped.

**Edge cases and tests:** `n_classes=1` (single-class input) gives 1 for every metric; one observed class in a larger schema leaves absent classes at 0 per-class and excludes them from macro; a class that appears only in `y_pred` joins the macro label set with precision 0 and recall 0/0 → 0, while weighted gives it zero weight; empty input keeps the zero-denominator behavior (zero matrix, all metrics 0, no NaNs). The lab (`labs/ai/coding-fragments/src/metrics.mjs` + `tests/metrics.test.mjs`) pins these cases along with mismatched lengths in both directions, invalid labels/classes, matrix validation, and the asymmetric three-class macro/micro/weighted comparison.

## Cosine Similarity and Top-k Retrieval

Cosine similarity compares two vectors by the angle between them, so it measures direction rather than magnitude; it is the standard way to ask “how similar is this query to that document?” Top-k retrieval scores every document and returns the k best matches, which is the core of semantic search and retrieval-augmented generation (RAG). The code below implements both with shape checks, finite-value validation, and deterministic tie-breaking.

```python
import numpy as np

def cosine_similarity(a, b) -> float:
    a = np.asarray(a, dtype=float)
    b = np.asarray(b, dtype=float)
    if a.ndim != 1 or b.ndim != 1 or a.shape != b.shape or a.size == 0:
        raise ValueError("expected two non-empty 1-D vectors of the same length")
    if not (np.all(np.isfinite(a)) and np.all(np.isfinite(b))):
        raise ValueError("vectors must be finite")
    denom = np.linalg.norm(a) * np.linalg.norm(b)
    if denom == 0:
        raise ValueError("cosine similarity is undefined for zero vectors")
    return float((a @ b) / denom)

def top_k_retrieval(query, doc_vectors, k: int):
    q = np.asarray(query, dtype=float)
    X = np.asarray(doc_vectors, dtype=float)
    if q.ndim != 1 or q.size == 0 or X.ndim != 2 or X.shape[1] != q.size:
        raise ValueError("expected query (d,) and documents (n, d) with d >= 1")
    if not isinstance(k, (int, np.integer)) or isinstance(k, bool) or not 1 <= k <= len(X):
        raise ValueError("k must be an integer in [1, n]")
    if not (np.all(np.isfinite(q)) and np.all(np.isfinite(X))):
        raise ValueError("vectors must be finite")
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

The lab (`labs/ai/coding-fragments/src/retrieval.mjs` + `tests/retrieval.test.mjs`) pins hand-checkable scores, ties at and around the `k` cut-off, zero vectors, dimension mismatches, invalid `k`, and non-finite inputs; its `k` and non-empty rules match the excerpt. Scores are raw cosine values — floating-point rounding can make identical directions `0.9999999999999998`, so clamp only at the presentation layer if you need `[0, 1]` probabilities.

## Batching and Tokenizer Intuition

Batching groups items so they can be processed efficiently, while tokenization turns text into the units a model actually reads. LLMs generally do not consume whole words; they consume subword tokens, and token count drives context limits and cost. The examples below are intentionally minimal, but they show the edge cases — empty input, invalid sizes, and a final smaller batch — that interviewers look for.

```python
import re

def batches(items, batch_size: int):
    if not isinstance(batch_size, int) or isinstance(batch_size, bool) or batch_size <= 0:
        raise ValueError("batch_size must be a positive integer")
    for start in range(0, len(items), batch_size):
        yield items[start:start + batch_size]  # last batch may be smaller

def simple_tokenize(text: str) -> list[str]:
    return re.findall(r"\w+|[^\w\s]", text.lower())

def token_batches(items, tokenize=simple_tokenize, max_tokens: int = 4096):
    """Pack items in order under a token budget; never split an item."""
    if not isinstance(max_tokens, int) or isinstance(max_tokens, bool) or max_tokens <= 0:
        raise ValueError("max_tokens must be a positive integer")
    batch, used = [], 0
    for item in items:
        tokens = tokenize(item)
        if not isinstance(tokens, list):
            raise TypeError("tokenize must return a list of tokens")
        n_tokens = len(tokens)
        if n_tokens > max_tokens:
            raise ValueError("item exceeds max_tokens; split or reject it first")
        if batch and used + n_tokens > max_tokens:
            yield batch
            batch, used = [], 0
        batch.append(item)
        used += n_tokens
    if batch:
        yield batch
```

**Batching:** preserve order when required, handle empty input, avoid unnecessary padding, and consider token-based batches because equal item counts can have very different token counts. `token_batches` packs items in order under a `max_tokens` budget without splitting an item; an item that alone exceeds the budget is rejected (split or truncate it explicitly first), and empty-string items cost zero tokens. **Tokenization:** real LLMs generally use subword methods (for example BPE-style or related algorithms), not whitespace splitting; `simple_tokenize` is only a teaching example and its regex treats punctuation (including apostrophes and emoji) as separate tokens. Use the model's actual tokenizer, account for special tokens, and remember that token count drives context limits and cost.

The lab (`labs/ai/coding-fragments/src/batching.mjs` + `tests/batching.test.mjs`) pins item batches (final smaller batch, empty input, order), tokenizer fixtures (ASCII, accents, apostrophes, emoji), token-budget packing, oversized-item rejection, and invalid sizes. The lab's `simpleTokenize` is a Unicode-aware approximation of Python's `\w`, and its token counts come from that teaching tokenizer — not a model tokenizer.

## Numerically Stable Softmax and Tiny Attention

Softmax turns a row of scores into probabilities that sum to 1, and attention uses it to decide how much each token should listen to every other token. Both involve exponentials and dot products that can overflow or saturate in floating-point arithmetic, so the implementation details below are about staying numerically safe without changing the math.

Subtracting the row maximum leaves softmax unchanged mathematically but prevents `exp` overflow. Stability also needs explicit preconditions: scores are real numbers computed in `float64` (integers are accepted and cast); `-inf` is allowed only as a mask sentinel, while `NaN` and `+inf` are rejected; every softmax slice must be non-empty and contain at least one finite score. A fully masked row has no valid probability distribution — raising is deliberate, because turning it into NaNs (or silently replacing NaNs with 0) would let downstream code treat invalid attention as valid probabilities. The excerpt handles arbitrary NumPy `axis`; the lab pins 1-D and 2-D (`axis=-1`/`0`) behavior against an independent naive reference.

```python
import numpy as np

def softmax(x, axis: int = -1) -> np.ndarray:
    """Stable softmax over real scores; -inf marks a masked entry.

    Computes in float64; rejects empty input, NaN/+inf, and all--inf slices.
    """
    x = np.asarray(x)
    if x.size == 0:
        raise ValueError("softmax needs a non-empty array")
    if not (np.issubdtype(x.dtype, np.floating) or np.issubdtype(x.dtype, np.integer)):
        raise TypeError("softmax expects real numeric scores")
    if not isinstance(axis, (int, np.integer)) or isinstance(axis, bool):
        raise TypeError("axis must be an integer")
    if not -x.ndim <= axis < x.ndim:
        raise ValueError("axis out of range")
    x = x.astype(float, copy=False)
    if np.any(np.isnan(x) | np.isposinf(x)):
        raise ValueError("scores must be finite or -inf for masked entries")
    if np.any(np.all(np.isneginf(x), axis=axis)):
        raise ValueError("every softmax slice needs at least one finite score")
    shifted = x - np.max(x, axis=axis, keepdims=True)  # max becomes 0; -inf stays -inf
    exp_x = np.exp(shifted)                            # exp(-inf) = 0, never NaN here
    return exp_x / exp_x.sum(axis=axis, keepdims=True)

def _as_finite_matrix(name: str, a) -> np.ndarray:
    a = np.asarray(a)
    if a.ndim != 2 or a.shape[0] == 0 or a.shape[1] == 0:
        raise ValueError(f"{name} must be a non-empty 2-D array")
    if not (np.issubdtype(a.dtype, np.floating) or np.issubdtype(a.dtype, np.integer)):
        raise TypeError(f"{name} must be real numeric")
    a = a.astype(float, copy=False)
    if not np.all(np.isfinite(a)):
        raise ValueError(f"{name} must contain only finite values")
    return a

def attention(Q, K, V, mask=None):
    """Single-head scaled dot-product attention with an optional additive mask.

    Q: (m, d_k), K: (n, d_k), V: (n, d_v); mask: (m, n) with 0 at valid
    positions and -inf at masked ones. Every query row needs at least one
    valid key; a fully masked row raises instead of returning NaN weights.
    """
    Q, K, V = (_as_finite_matrix(name, a) for name, a in (("Q", Q), ("K", K), ("V", V)))
    if Q.shape[1] != K.shape[1] or K.shape[0] != V.shape[0]:
        raise ValueError("incompatible Q, K, V shapes")
    scores = (Q @ K.T) / np.sqrt(Q.shape[1])
    if not np.all(np.isfinite(scores)):
        raise ValueError("attention scores must be finite; check Q/K magnitudes")
    if mask is not None:
        mask = np.asarray(mask)
        if mask.shape != scores.shape:
            raise ValueError("mask must have shape (m, n) matching attention scores")
        if not (np.issubdtype(mask.dtype, np.floating) or np.issubdtype(mask.dtype, np.integer)):
            raise TypeError("mask must be real numeric")
        mask = mask.astype(float, copy=False)
        if not np.all((mask == 0) | np.isneginf(mask)):
            raise ValueError("mask entries must be 0 or -inf")
        if np.any(np.all(np.isneginf(mask), axis=-1)):
            raise ValueError("every query row needs at least one valid key")
        scores = scores + mask
    weights = softmax(scores, axis=-1)  # rejects all-masked rows and non-finite scores
    return weights @ V, weights
```

Example: `Q` shape `(2, 3)`, `K` shape `(4, 3)`, `V` shape `(4, 2)` gives weights `(2, 4)` and output `(2, 2)`. Each weights row sums to 1 over its valid keys, and masked keys get weight exactly 0. For a hand check, `softmax([1, 2, 3])` is approximately `[0.090, 0.244, 0.665]`, and `softmax([1000, 1001, 1002])` gives the same probabilities after the max shift. With the middle key masked, `Q=[[1,0]]`, `K=[[1,0],[0,1],[1,1]]`, `V=[[1,0],[0,2],[3,3]]`, `mask=[[0,-inf,0]]` gives weights `[0.5, 0, 0.5]` and output `[2.0, 1.5]`.

**Masking and edge cases:** build the additive mask with `0` at valid positions and `-inf` at masked positions **before** softmax; validate its shape and value set, and check that every row has at least one valid position. Do not let a fully masked row fall through: `softmax` and `attention` both raise rather than emit NaNs, and `attention` rejects finite-but-overflowing score matrices that would otherwise become `±inf` or be mistaken for masks. If a query truly has no valid keys, handle it explicitly outside the attention kernel (drop/replace the row, mark it invalid, or use a separate path) — never present NaNs or all-zero rows as normalized probabilities. The lab (`labs/ai/coding-fragments/src/softmax.mjs` + `tests/softmax.test.mjs`) tests empty input, non-finite/fully masked rows, dtype/axis expectations, masked rows, overflowed scores, and comparison against a small naive reference.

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

Calling an LLM API from a real application is different from a notebook demo: networks time out, providers rate-limit, and responses can be malformed. The wrapper below makes the retry policy explicit — one monotonic overall deadline, per-attempt timeout budgets derived from remaining time, bounded attempts, capped exponential backoff with jitter, safe `Retry-After` handling, cancellation checks, and a POST operation contract — so a transient failure does not become a user-facing outage or a corrupted write. The Python excerpt mirrors the tested Node reference in `labs/ai/coding-fragments/src/retry.mjs`; it is interview-sized teaching code, not a hardened production client. One caveat: `requests` timeouts are connect/read timeouts, not a wall-clock cap on the whole call. The deadline bounds when attempts start and when we sleep, and each socket wait is budgeted from the remaining time; for a hard total cap, use an async client/task cancellation or a client that enforces a total deadline. For the durable-intent side of side effects, see [Agent Harness](ai-agent-harness.md).

HTTP method idempotency, HTTP-date formats, and `Retry-After` syntax follow RFC 9110 (HTTP Semantics, June 2022); `Idempotency-Key` is a contract you must verify in the provider's documentation, not a general HTTP guarantee. The excerpt uses `requests` plus Pydantic v2 (`model_validate`); pin and re-verify those client/library APIs for your stack.

```python
import math, os, random, re, threading, time, uuid
from datetime import timezone
from email.utils import format_datetime, parsedate_to_datetime

import requests
from pydantic import BaseModel, Field

class Answer(BaseModel):
    answer: str
    citations: list[str]
    confidence: float = Field(ge=0, le=1)

class DeadlineExceeded(RuntimeError):
    """Overall budget ran out before an attempt or retry could start."""

class RetryCancelled(RuntimeError):
    """The caller cancelled the operation."""

RETRYABLE_STATUS = {408, 429, 500, 502, 503, 504}  # 501/505 are not transient
MAX_DELAY = 20.0  # seconds: cap for both jittered backoff and Retry-After
IMF_FIXDATE = re.compile(
    r"^(Mon|Tue|Wed|Thu|Fri|Sat|Sun), \d{2} "
    r"(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) \d{4} "
    r"\d{2}:\d{2}:\d{2} GMT$"
)

def backoff_delay(attempt: int, rng=random) -> float:
    """Capped exponential backoff plus additive jitter; total <= MAX_DELAY."""
    exp = min(MAX_DELAY, 0.5 * 2 ** attempt)
    return exp + rng.uniform(0.0, min(1.0, MAX_DELAY - exp))

def retry_after_delay(value: str | None, *, now: float, cap: float = MAX_DELAY) -> float | None:
    """Parse Retry-After safely: delta-seconds or strict IMF-fixdate GMT.

    Returns None for an absent, malformed, or unsupported value so the caller
    falls back to capped backoff. Valid values are capped; past dates give 0.
    """
    if not isinstance(value, str):
        return None
    text = value.strip()
    if not text:
        return None
    try:
        if text.isascii() and text.isdigit():
            if len(text) > 18:  # far beyond any sane cap; avoid int/float overflow
                return cap
            seconds = float(int(text))
        else:
            if not IMF_FIXDATE.match(text):
                return None
            when = parsedate_to_datetime(text)
            if when is None:
                return None
            if when.tzinfo is None:
                when = when.replace(tzinfo=timezone.utc)
            when = when.astimezone(timezone.utc)
            if format_datetime(when, usegmt=True) != text:
                return None  # impossible date or wrong weekday: conservative fallback
            seconds = max(0.0, when.timestamp() - now)
    except (TypeError, ValueError, OverflowError):
        return None
    if not math.isfinite(seconds):
        return None
    return min(seconds, cap)

def generate(payload: dict, *, operation_contract: str = "non-idempotent",
             idempotency_key: str | None = None, max_attempts: int = 5,
             deadline_seconds: float = 65.0, connect_timeout: float = 5.0,
             attempt_timeout: float = 30.0, cancel_event: threading.Event | None = None,
             session: requests.Session | None = None, rng=random) -> Answer:
    """POST /v1/generate under a monotonic overall deadline.

    Retries happen only when the operation contract allows them:
      "idempotency-key"  one stable key per operation, reused on every attempt;
                         the server must atomically dedupe on it
      "read-only"        endpoint contract documents no durable side effects
      "non-idempotent"   default: at most one attempt; timeout/5xx is unknown
    """
    if not isinstance(max_attempts, int) or isinstance(max_attempts, bool) or max_attempts <= 0:
        raise ValueError("max_attempts must be a positive integer")
    if (not isinstance(deadline_seconds, (int, float)) or isinstance(deadline_seconds, bool)
            or not math.isfinite(deadline_seconds) or deadline_seconds <= 0):
        raise ValueError("deadline_seconds must be a positive finite number")
    if not all(isinstance(v, (int, float)) and not isinstance(v, bool) and math.isfinite(v) and v > 0
               for v in (attempt_timeout, connect_timeout)):
        raise ValueError("attempt and connect timeouts must be positive finite numbers")
    operation_contract = "non-idempotent" if operation_contract is None else operation_contract
    if operation_contract not in {"idempotency-key", "read-only", "non-idempotent"}:
        raise ValueError(f"unknown operation_contract: {operation_contract!r}")

    headers = {"Authorization": f"Bearer {os.environ['LLM_API_KEY']}"}
    if idempotency_key is not None and not isinstance(idempotency_key, str):
        raise ValueError("idempotency_key must be a string when provided")
    if operation_contract == "idempotency-key":
        if not idempotency_key or not idempotency_key.strip():
            raise ValueError("idempotency-key contract requires a non-empty idempotency_key")
        headers["Idempotency-Key"] = idempotency_key
    elif operation_contract == "read-only" and idempotency_key and idempotency_key.strip():
        headers["Idempotency-Key"] = idempotency_key

    cancel = cancel_event or threading.Event()
    client = session or requests
    deadline = time.monotonic() + deadline_seconds
    last_error: Exception | None = None

    for attempt in range(max_attempts):
        if cancel.is_set():
            raise RetryCancelled("cancelled before attempt")
        remaining = deadline - time.monotonic()
        if remaining <= 0:
            raise DeadlineExceeded("deadline exhausted before the next attempt") from last_error
        budget = min(attempt_timeout, remaining)  # this attempt gets at most what is left
        timeout = (min(connect_timeout, budget), budget)
        last_error = None
        retry_after = None
        try:
            r = client.post("https://api.example.com/v1/generate", json=payload,
                            headers=headers, timeout=timeout)
        except (requests.Timeout, requests.ConnectionError) as exc:
            last_error = exc
        else:
            if r.status_code in RETRYABLE_STATUS:
                try:
                    r.raise_for_status()
                except requests.HTTPError as exc:
                    last_error = exc
                retry_after = retry_after_delay(r.headers.get("Retry-After"),
                                                now=time.time(), cap=MAX_DELAY)
            elif 200 <= r.status_code < 300:
                if time.monotonic() > deadline:
                    raise DeadlineExceeded("successful response arrived after the overall deadline")
                return Answer.model_validate(r.json()["output"])
            else:
                r.raise_for_status()  # other 4xx: fix the request, do not retry
                raise requests.HTTPError(f"unexpected status {r.status_code}", response=r)

        if last_error is None:  # defensive: a retryable status should have raised above
            raise RuntimeError("unreachable")
        if operation_contract == "non-idempotent" or attempt == max_attempts - 1:
            raise last_error  # no retry for non-idempotent POSTs; otherwise propagate the last failure
        delay = min(MAX_DELAY, max(backoff_delay(attempt, rng=rng), retry_after or 0.0))
        remaining = deadline - time.monotonic()
        if delay >= remaining:
            raise DeadlineExceeded("backoff does not fit in the remaining deadline") from last_error
        if cancel.wait(delay):  # cancellation-aware sleep; never sleeps past the deadline
            raise RetryCancelled("cancelled during backoff")

    raise DeadlineExceeded("retry loop exited without a result")
```

**Safe and unsafe POST calls**

```python
operation_id = "op-" + uuid.uuid4().hex  # generated once per business intent, persisted with it

# Safe to retry: every attempt carries the SAME key; the server atomically dedupes on it.
answer = generate(payload, operation_contract="idempotency-key", idempotency_key=operation_id)

# A POST whose endpoint contract is explicitly side-effect-free / read-only.
answer = generate(payload, operation_contract="read-only")

# Must not retry: no dedupe contract for this side-effecting POST. A timeout or 5xx
# means the outcome is unknown. Persist the operation id, reconcile or query by it,
# and only then decide whether a new operation is needed — do not create a second
# charge, email, or record.
generate(payload, operation_contract="non-idempotent")
```

**When may a POST be retried?**

| Operation | Retry on timeout/408/429/retryable 5xx? | Why |
|---|---|---|
| `GET`/`HEAD` (read-only), or `PUT`/`DELETE`/`OPTIONS` (idempotent by HTTP semantics) | Yes, unless declared `non-idempotent` | Repeating has the same durable effect; a replayed `DELETE` may report 404 — treat that as success if the contract says so |
| `POST` with `operation_contract="read-only"` | Yes | The endpoint contract documents no durable side effects; only use this when that is true |
| `POST`/`PATCH` with `operation_contract="idempotency-key"`, one stable key per operation, reused on every attempt, and server-enforced atomic dedupe | Yes | A retry returns the original result instead of duplicating the effect |
| `POST`/`PATCH` with no contract, a bare key, or dedupe the server does not enforce | **No** | A timeout or 5xx leaves the outcome unknown; retrying may double-charge or duplicate a write/send |
| Any 4xx other than 408/429 (e.g., 400/401/403/404/409/422) | **No** | Fix the request, authorization, or state; retrying cannot help |

Key points:

- **Timeouts and retries:** run under one monotonic overall deadline; derive each attempt's connect/read budget from remaining time; validate `max_attempts > 0`; retry 408, 429, and retryable 5xx plus transient network failures with capped exponential backoff **plus jitter**. Honor a valid `Retry-After` (delta-seconds or HTTP-date), capped to `MAX_DELAY`; malformed or obsolete values must never throw and should fall back to backoff. Fail fast on 400/401/403/404/409/422 and other non-retryable statuses. If a wait would not fit in the remaining deadline, fail immediately instead of sleeping past it. Remember that `requests` timeouts are per-socket connect/read, not a total wall-clock bound.
- **POST idempotency, side effects, and cancellation:** state the operation contract explicitly (table above). For `idempotency-key`, generate one key per business operation and reuse it on every attempt; the server must atomically deduplicate and return the original result, otherwise the key is decoration. For non-idempotent operations, persist intent and the operation ID before the side effect, surface the unknown outcome, and reconcile/compensate rather than blindly retrying (see [Agent Harness](ai-agent-harness.md)). Cancellation is checked before each attempt and during backoff (`RetryCancelled`); interrupting an in-flight socket needs an async/abortable client, not this synchronous loop.
- **Rate limits:** bound concurrency with a worker pool/semaphore, smooth bursts client-side, honor `Retry-After`, and queue or shed load under pressure. Rate limiting does not replace the overall deadline or attempt bounds.
- **Structured output:** validate against the schema before use (`Answer.model_validate`). On validation failure, do one bounded repair attempt with the error details, then fall back safely; schema errors are not transient transport failures, so do not spend transport retries on them. Keep API keys in environment/secret managers, never source.

The lab (`labs/ai/coding-fragments/src/retry.mjs` + `tests/retry.test.mjs`) is the executable reference for the retry/deadline contract: it uses a deterministic fake transport, monotonic clock, wall clock, sleep, and RNG to pin overall-deadline behavior, remaining-time timeout budgets, max-attempt bounds, capped backoff+jitter, Retry-After delta-seconds/HTTP-date/malformed fallback/caps, cancellation, and the POST contract matrix. Its README records residual limitations (no live HTTP; transport must enforce the timeout budget it is given; the server-dedupe behavior is an assumed contract).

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

- **Unit-test deterministic code:** chunking, metrics, retrieval filters, batching, prompt assembly, and validators with a fake model. The `labs/ai/coding-fragments/` lab is a worked, runnable example (Node built-ins only): deterministic fake transport/clock/RNG, fixtures, a negative legacy case, and `node:test` assertions for split, metrics, retrieval, batching, softmax/attention, and retry contracts.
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
| Hardcoded keys, no deadline, retry every error | Env secrets, one monotonic overall deadline with remaining-time connect/read budgets, retry only transient failures within bounded attempts |
| Retrying a POST after a timeout because it "probably" failed | Require an idempotency-key/operation contract or a documented read-only contract; otherwise treat the outcome as unknown and reconcile by operation ID |
| Exact-match assertions on LLM prose | Assert schema, facts, citations, and invariants |
| Never running the code | Test a tiny example, an edge case, and a failure path; run/adapt the `labs/ai/coding-fragments/` self-tests |

## Practice Problems with Expected Approach

These are representative problems you can practice end to end, and the “expected approach” column is the shape of a strong answer rather than a full solution. Use them to rehearse narrating constraints, choosing data structures, and stating complexity before you code.

| Problem | Expected approach |
|---|---|
| Implement k-fold cross-validation | Shuffle indices once; make folds; rotate validation fold; fit preprocessing inside each fold; report mean and spread |
| Top-k over vectors too large for RAM | Memory-map blocks, normalize once, score blockwise, keep a size-k min-heap; O(nd) time, O(k) extra space |
| Deduplicate documents before indexing | Normalize text, exact content hash, optional near-duplicate detection, preserve provenance, idempotent upsert |
| Evaluate an imbalanced classifier | Stratified/group-aware split, per-class precision/recall/F1, confusion matrix, macro/weighted averages, inspect errors |
| Batch embedding job under rate limits | Token-aware queue, bounded concurrency, 429/`Retry-After` handling, checkpoints, idempotent writes, dead-letter failures |
| Safe retries for an LLM POST | Overall monotonic deadline; per-attempt remaining-time timeout budgets; bounded attempts; capped backoff+jitter; valid `Retry-After` or conservative fallback; cancellation; idempotency-key/read-only operation contract (otherwise do not retry); schema validation/repair kept separate |
| Softmax and masked-attention edge cases | Define non-empty/finite/`-inf` preconditions; reject all-masked rows rather than returning NaN; validate mask shape and value set before softmax; verify against a small naive reference and a hand-checkable row |
| RAG cites the wrong document | Reproduce trace, inspect query/filters/scores, build a labeled retrieval case, verify citations against source spans, add regression test |

## Common Interview Questions

| Question | Answer points |
|---|---|
| Why use stratified splitting? | Preserves class proportions, important for rare classes and stable estimates. Use group-aware or time-based splits for dependent rows; stratification alone does not prevent group leakage. |
| Precision vs recall? | Precision = TP/(TP+FP); recall = TP/(TP+FN); F1 is their harmonic mean. Choose by the relative cost of FP vs FN and define zero-denominator behavior. |
| How do you validate a confusion matrix? | Require equal-length `y_true`/`y_pred` (no silent `zip` truncation), a positive integer `n_classes`, and integer labels in range; state rows=actual/columns=predicted; keep zero denominators deliberate; define whether macro averages over observed classes or all label slots. |
| Why subtract the max in softmax? | Prevents overflow with no mathematical change. Also state preconditions: reject empty, NaN/`+inf`, and all-`-inf` (fully masked) rows instead of emitting NaN; in attention, scale by `sqrt(d_k)` and apply the mask before softmax. |
| When may a POST be retried? | Only with a server-enforced idempotency key (one stable key per operation, reused on every attempt) or a documented read-only contract. Otherwise a timeout/5xx is an unknown outcome: fail fast, persist/reconcile by operation ID, and do not duplicate the effect. |
| How do you test an LLM feature? | Deterministic tests around the model, schema/invariants, versioned golden evals, repeated runs for stochastic behavior, and scheduled live evals. Exact prose snapshots are brittle. |
| Which failures should you retry? | Timeouts, connection errors, 408/429, and retryable 5xx within an overall deadline and bounded attempts, using capped backoff+jitter. Honor a valid `Retry-After` (fall back on malformed values), use an idempotency/operation contract for POST side effects, fail fast on other 4xx, and never sleep past the deadline. |

---

## Interview-Day Checklist

- [ ] Clarify input/output contract, scale, metric, latency, and allowed libraries; state a simple baseline and its complexity before optimizing.
- [ ] Write shapes next to array code; handle empty input, zero vectors, invalid k, ties, zero denominators, mismatched metric lengths, all-masked softmax/attention rows, and dtype choices.
- [ ] Keep train/validation separation clean; fit preprocessing on train only.
- [ ] Use deterministic seeds in examples, while remembering seeds do not guarantee identical hosted-LLM output.
- [ ] Test a tiny hand-computable example plus one edge case and one failure path; the `labs/ai/coding-fragments/` self-tests are a runnable reference for the core contracts.
- [ ] For APIs: environment secrets, one monotonic overall deadline with remaining-time connect/read budgets, bounded jittered retries, safe `Retry-After`, schema validation, cancellation, and an idempotency-key/operation contract for POST.
- [ ] For LLM systems: trace retrieval IDs/scores, prompt version, token use, tool calls, and validation outcomes.
- [ ] Narrate tradeoffs, avoid framework magic, and leave time to run and review the code.
