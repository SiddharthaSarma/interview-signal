# LLM Evaluation — Interview Guide

A practical, interview-focused guide to **evaluating LLM systems**: offline and online evaluation, dataset design, retrieval and generation metrics, LLM-as-judge, human review, agent and safety evals, statistical uncertainty, and the regression gates that keep quality from silently decaying. Examples are conceptual; tool names and APIs vary, but the measurement principles do not.

> **Interview framing:** "It seems better" is not an evaluation. Strong candidates define the task, build a representative dataset, choose metrics that match the failure modes, calibrate automated judges against humans, quantify uncertainty, and wire the result into CI and online experiments.

> **Read alongside:** [Experimentation & Causal Inference](ai-experimentation-causal-inference.md) extends the A/B and uncertainty sections into estimands, power/MDE, paired and clustered designs, non-inferiority, sequential monitoring, and interference; [Mathematics, Probability & Statistics for ML](ai-math-foundations.md) derives the variance, covariance, cross-entropy, and base-rate tools used here. For delayed-label backtesting and ranking-specific offline/online evaluation, see [Applied ML System Design](ai-ml-system-design.md) and [Ranking & Recommender Systems](ai-ranking-recommenders.md).

## Table of Contents
1. [Why evals first](#why-evals-first)
2. [Offline vs online evaluation](#offline-vs-online-evaluation)
3. [Task and dataset design](#task-and-dataset-design)
4. [Golden sets and train/test contamination](#golden-sets-and-traintest-contamination)
5. [Exact match, F1, and accuracy](#exact-match-f1-and-accuracy)
6. [Classification metrics](#classification-metrics)
7. [Retrieval metrics: Recall@K, Precision@K, MRR, nDCG](#retrieval-metrics-recallk-precisionk-mrr-ndcg)
8. [Generation metrics](#generation-metrics)
9. [LLM-as-judge design](#llm-as-judge-design)
10. [Pairwise vs pointwise evaluation](#pairwise-vs-pointwise-evaluation)
11. [Human evaluation and inter-annotator agreement](#human-evaluation-and-inter-annotator-agreement)
12. [RAG evaluation decomposition](#rag-evaluation-decomposition)
13. [Agent evaluation](#agent-evaluation)
14. [Safety evals and red teaming](#safety-evals-and-red-teaming)
15. [Regression gates and CI](#regression-gates-and-ci)
16. [A/B testing and online metrics](#ab-testing-and-online-metrics)
17. [Statistical uncertainty, bootstrap, and confidence intervals](#statistical-uncertainty-bootstrap-and-confidence-intervals)
18. [Slice-based evaluation](#slice-based-evaluation)
19. [The debugging loop](#the-debugging-loop)
20. [Dashboard and scorecard example](#dashboard-and-scorecard-example)
21. [Common interview questions](#common-interview-questions)
22. [Final checklist](#final-checklist)

## Why evals first
LLM systems are stochastic, prompt-sensitive, and provider-dependent. Without evals, every change is a vibes-based deploy: a better demo can hide a broken slice, and a model upgrade can silently regress formatting, safety, or retrieval use.

Evals give you:
- **A definition of done:** measurable quality bars per task and per slice.
- **A regression safety net:** prompts, models, chunking, and tools change constantly.
- **A decision language:** compare candidates by effect size and risk, not anecdotes.
- **A calibration target:** automated judges must agree with human judgment before they gate releases.

**Interview line:** "I write the eval before the clever prompt. If I cannot measure it, I cannot safely improve it."

## Offline vs online evaluation
Offline evaluation means grading the system on saved examples before users see it; online evaluation means measuring what real users do after it ships. Think of offline evals as a dress rehearsal and online evals as opening night: the rehearsal is cheap and repeatable, but only the live audience reveals how the show really lands.

| Dimension | Offline evaluation | Online evaluation |
|---|---|---|
| Data | Curated, versioned datasets | Live traffic and real users |
| When | Pre-merge, nightly, pre-release | After deploy, during experiments |
| Strengths | Repeatable, cheap, safe, debuggable | Real distribution, real outcomes |
| Weaknesses | Distribution gap; judge/label noise | Slower, riskier, confounded by UX and seasonality |
| Typical metrics | Task success, faithfulness, Recall@K, safety attack success rate | Resolution rate, escalation, retention, thumbs, latency, cost |
| Main question | "Did the candidate regress on known behavior?" | "Did it improve outcomes for users?" |

```mermaid
flowchart LR
    D["Versioned datasets"] --> O["Offline evals<br/>CI + experiments"]
    O -->|"gate"| C["Canary / A-B"]
    C --> P["Production traces"]
    P --> F["Failure mining"]
    F --> D
    P --> M["Online metrics<br/>+ guardrails"]
    M --> O
```

Use offline evals to prevent known failures and online evals to discover unknown ones. Neither replaces the other.

## Task and dataset design
A dataset is a **sample of the behavior you claim to support**. Design it before arguing about metrics.

| Design choice | Good practice | Failure if ignored |
|---|---|---|
| Representativeness | Sample real intents, languages, difficulty, and context lengths | Great score, bad product |
| Labels | Clear rubric, unambiguous references, documented edge cases | Label noise caps judge agreement |
| Size | Large enough to detect the effect you care about; grow over time | Tiny deltas are noise |
| Splits | Separate dev/tuning set from a held-out test set | Overfitting to the test set |
| Versioning | Immutable snapshots with changelogs | Scores become incomparable |

Useful dataset partitions: **smoke** (fast CI), **regression** (known failures), **broad** (coverage), **challenge** (hard/adversarial), and **fresh** (recent production-like examples).

## Golden sets and train/test contamination
A **golden set** is a small, high-quality, human-verified dataset used for regression gates and judge calibration. It should be boringly reliable: clear inputs, defensible labels, and stable expected behavior.

**Contamination** means the evaluation no longer measures generalization. It is not the same as "test material appears anywhere near the system": in a RAG evaluation, the retriever is *supposed* to find documented source passages and the generator is supposed to answer from them, so those passages belong in the evaluation corpus. Contamination is information that gives the system the **answer, a held-out test item, or a test-derived variant** through a channel the evaluation is supposed to exclude: leaked Q/A labels, expected answers, synthetic variants, held-out few-shot examples, fine-tuning rows built from test items, or benchmark items seen during pretraining. Repeated tuning on the "held-out" set also turns it into a training set.

### What belongs in a RAG evaluation fixture vs. what leaks
Keep two layers separate:

- **Fixture corpus:** versioned source passages the retriever is expected to find, plus distractors, each with documented provenance (source, version or snapshot date, hash) and access metadata. This is legitimate, necessary evidence, not contamination. A real source may contain question-like headings or the facts that form the expected answer; that is evidence the system must retrieve and read, not a leaked label.
- **Private eval set:** held-out queries with their expected answers, gold-evidence mappings, and grading rubrics. The set is access-controlled because query/answer rows must not enter training data, few-shot examples, or the corpus. The query is supplied to the system only at evaluation time; the expected answer and gold labels are never shown to the system under test. An independent reference-based judge may receive the expected answer as grading input.

The source passage and the expected answer naturally overlap in content — a policy saying "refunds within 30 days" supports the expected answer "30 days". That overlap is not leakage. Leakage is the evaluation artifact (the Q/A row, expected-answer field, or a variant generated from held-out items) entering a context the system can exploit.

| Material | For a RAG test set | Why |
|---|---|---|
| Documented source passages and distractors in a versioned fixture index | **Legitimate fixture evidence** | The retriever must find evidence; provenance and versioning make the result reproducible |
| Held-out queries and their expected answers, gold-evidence mappings, and rubric | **Private eval set** | Queries are supplied only at evaluation time; answer/gold labels are never shown to the system; the set must not enter training, few-shot examples, or the corpus |
| Leaked Q/A labels (a held-out test query paired with its expected answer) copied into a retrievable chunk, a prompt few-shot example, or training data | **Contamination** | Turns the corpus, prompt example, or training data into an answer key; the system can echo the label without retrieval or synthesis |
| Held-out expected answers or reference-answer annotations copied into the corpus, system prompts, or training targets | **Contamination** | Supplies the graded answer directly; the system can return it without reading the evidence |
| Synthetic variants (paraphrases, generated queries, augmentations of held-out items) | **Contamination** if used in prompts, few-shot examples, training, or the corpus | Encodes a held-out test item; the test is no longer unseen |
| Few-shot examples copied from held-out test items | **Contamination** into prompts | Shows the test item before grading |
| Fine-tuning rows built from eval queries, expected answers, or synthetic variants | **Contamination** into training | Trains on the test distribution and answers |
| Same source passages also present in pretraining or training data | Record the overlap; not automatically invalid, especially for retrieval-only metrics | The passage is legitimate evidence, but memorization can let the generator answer without retrieval; evaluate retrieval separately and run a no-retrieval check |

### Examples: normal RAG test set vs. leaked evaluation set

**Illustrative synthetic example — normal RAG test set (not contamination):**
- **Fixture corpus:** `[S1]` "Standard refunds are issued within 30 days of purchase." from a `refund-policy` fixture, v7, snapshot 2026-01-12, hash recorded; `[S2]` a shipping-policy distractor; other versioned policy passages. The corpus contains source documents, not eval rows or answer labels.
- **Private test label:** query "How long do I have to request a standard refund?", expected answer "30 days", gold-evidence mapping `[S1]`, and the grading rubric. The query is sent at evaluation time; only the expected answer and mapping stay private.
- **What the system sees:** the query and retrieved chunks (including `[S1]` when retrieval succeeds); never the expected-answer label.
- **What is graded:** retrieval hit on `[S1]` (e.g., Recall@K) and whether the answer is entailed by the cited evidence with a valid source ID.
- **Why it is clean:** removing `[S1]` to "avoid contamination" would make the question unanswerable. The fact that `[S1]` contains "30 days" is evidence under test, not a label.

**Illustrative synthetic example — leaked evaluation set (contamination):**
- A retrievable chunk such as `eval_case_042: Q="How long ... refund?" A="30 days" (expected_label)` is added to the index — or `[S1]` is copied with an appended `expected_answer: "30 days"` or `test_item: true` field. Retrieval can now return the answer key directly.
- A synthetic paraphrase generated from `eval_case_042` is added to the corpus, prompt few-shot examples, dev set, or SFT rows. The wording differs, but the held-out item and its answer are still encoded in prompt or training context.
- **Why it breaks the measurement:** retrieval Recall@K rises because the answer-key chunk is an easy retrieval target; faithfulness looks high because the expected answer is in context or memorized. The score no longer shows that the retriever found the source and the generator reasoned from it.
- **Detection:** audit provenance for every eval-corpus chunk and reject chunks that do not trace to a real source snapshot; flag for review any held-out test-query strings, expected-answer annotations, or synthetic variants that appear in the corpus, prompts, or training data outside a documented source document; compare RAG scores with a no-retrieval (closed-book) baseline.

### Mitigations
- Keep a private, access-controlled test set; tune only on dev data.
- Build an isolated, versioned evaluation fixture corpus from documented sources with provenance and hashes; keep gold-evidence mappings, expected-answer labels, and synthetic variants of held-out items out of the index and prompt text.
- Keep eval Q/A labels, expected answers, synthetic variants of held-out items, and held-out few-shot examples out of system prompts, training, and non-fixture corpora; record any overlap between eval source passages and training data.
- If the retriever itself is trained or adapted, hold out eval queries and gold relevance labels from its training as well.
- Prefer fresh, time-stamped examples and source snapshots collected after major model/data changes.
- Rotate or extend sets; track provenance; treat suspiciously perfect scores, or retrieved chunks that trace to evaluation rows rather than documented sources, as leakage signals.

## Exact match, F1, and accuracy
These are the simplest ways to grade an answer: compare the model's output with a known correct reference. Exact match is a strict spelling bee — one different word scores zero — while token F1 gives partial credit for overlap, and accuracy counts how often a single chosen label is right. They are cheap and deterministic, but they only work when "correct" has a fairly fixed form.

| Metric | Definition | Use when | Limitation |
|---|---|---|---|
| **Exact match (EM)** | Prediction equals reference after normalization | Short factual answers, IDs, canonical forms | Punishes valid paraphrase/format variation |
| **Token F1** | Token-overlap precision/recall between prediction and reference | Extractive QA, partial-credit spans | Ignores semantics and factual consistency |
| **Accuracy** | Fraction correct | Single-label classification, closed-set tasks | Misleading under class imbalance |

Normalization matters: whitespace, casing, punctuation, units, and aliases can move EM substantially. For open-ended generation, EM/F1 are weak proxies; pair them with semantic or rubric-based evaluation.

## Classification metrics
When an LLM output is a label—routing, moderation, escalation, safe/unsafe—evaluate it like any classifier. The confusion-matrix definitions (accuracy, precision, recall, F1, macro/micro averaging, PR-AUC/ROC-AUC) and threshold/calibration guidance are canonical in [ML Fundamentals](ai-ml-fundamentals.md) (`Metrics`); this guide adds only the LLM-specific application:

- Report **per-class** precision/recall and the operating threshold on held-out traffic. A single aggregate accuracy can hide the exact failure the product cares about (for example, missed escalations).
- Audit the **label distribution and judge/label provenance**: model-generated labels can drift, and a judge that is itself an LLM needs validation before it becomes the reference for routing or moderation.
- Gate changes on both the class metrics and the downstream outcome (escalation handled, user harm avoided) rather than on offline accuracy alone.

## Retrieval metrics: Recall@K, Precision@K, MRR, nDCG
In a Retrieval-Augmented Generation (RAG) system, the model first looks up relevant documents and then answers from them, like a student taking an open-book exam. These metrics grade the lookup step: did the right pages make it into the limited stack of K pages handed to the model, and were the best ones near the top? A perfect answer is impossible if the evidence never arrived, so retrieval is measured separately from writing quality.

Let `Rel` be the set of relevant documents for a query, and `TopK` the retrieved set.

| Metric | Formula / meaning | What it tells you |
|---|---|---|
| **Recall@K** | Relevant docs in TopK ÷ total relevant | Did we fetch the evidence at all? |
| **Precision@K** | Relevant docs in TopK ÷ K | How much context budget is wasted? |
| **Hit rate@K** | 1 if any relevant doc is in TopK | Useful when one good chunk suffices |
| **MRR (Mean Reciprocal Rank)** | Mean of `1 / rank_of_first_relevant` | How early does the first useful result appear? |
| **nDCG@K (normalized Discounted Cumulative Gain)** | DCG@K (Discounted Cumulative Gain) / ideal DCG@K, with graded relevance and position discount | Rewards putting the most relevant items first |

Conceptually, `DCG@K = sum((2^rel_i - 1) / log2(i + 1))` over ranked positions; nDCG normalizes by the ideal ordering.

```python
# Conceptual metric sketch (binary relevance)
def recall_at_k(rel, topk):
    return len(set(rel) & set(topk)) / max(1, len(set(rel)))

def reciprocal_rank(rel, ranked):
    return next((1 / i for i, d in enumerate(ranked, 1) if d in set(rel)), 0.0)
```

Practical guidance:
- Choose **K to match the generator's context budget**, not vanity.
- Evaluate with metadata/ACL filters applied — retrieval must be correct *and* permitted.
- Use graded relevance when some chunks are better than others; binary labels flatten that signal.

## Generation metrics
When answers are free-form, there is no single reference string to match, so we grade qualities of the response instead. A support reply might read fluently and still invent a refund policy, which is why "sounds good" is not a metric. The measures below separate whether an answer is supported by its sources, addresses the question, and is actually correct — three properties that can fail independently.

| Metric | Question answered | Typical method |
|---|---|---|
| **Faithfulness / groundedness** | Are claims supported by the provided context? | Claim extraction + verification against context; judge or NLI-style checks |
| **Answer relevance** | Does the answer address the user's question? | Rubric/judge score; penalize evasion and off-topic detail |
| **Correctness** | Is the answer factually/semantically right? | Reference-based comparison, rubric, or task-specific verifier |
| **Citation precision** | Do cited sources actually support the claims? | Verify each citation against the claim it attaches to |
| **Citation recall** | Are checkable claims backed by citations? | Find unsupported claims lacking citations |
| **Completeness** | Did it cover all required parts? | Checklist/rubric per question type |

Important distinctions:
- Relevance and faithfulness are independent; **correctness** may require external references, while faithfulness only means consistency with supplied context (which can itself be wrong).
- Prefer **claim-level** evaluation for long answers; a single 1–5 score hides which sentence failed.

## LLM-as-judge design
LLM judges scale rubric-based evaluation, but they are measurement instruments with bias. Treat them like annotators you must train and audit.

**Design checklist:**
- Give a precise rubric with score anchors and examples; ask for structured output: score + short rationale + evidence spans.
- Prefer **reference-based** judging when references exist; reference-free judging is harder to calibrate.
- Hide model identity; randomize order in pairwise comparisons; keep decoding stable.
- Evaluate the judge: measure agreement with human labels on a calibration set, per slice.
- Re-calibrate when the judge model, prompt, or task distribution changes.

| Bias / failure | Description | Mitigation |
|---|---|---|
| **Position bias** | Prefers first/second answer in pairwise | Evaluate both orders; count only consistent wins |
| **Verbosity bias** | Longer answers score higher | Length-matched pairs; rubric penalizes padding |
| **Self-preference** | Favors outputs from its own model family | Use independent judges; audit by source model |
| **Style over substance** | Rewards fluency, misses factual errors | Claim-level checks; require evidence citations |
| **Rubric drift** | Scores shift across judge versions | Pin judge version; keep a fixed calibration set |
| **Domain blindness** | Cannot verify specialized claims | Use tools/references or human experts |

Do not let an uncalibrated judge be the sole gate for high-stakes decisions. Use it for triage and trends, with human sampling for ground truth.

## Pairwise vs pointwise evaluation
There are two basic ways to grade an output: give it an absolute score, or put two outputs side by side and pick the better one. Pointwise scoring is like a judge holding up a number in gymnastics; pairwise is like a blind taste test. People and LLM judges are often more consistent at "A beats B" than at "this is a 3.7 out of 5," but a win alone does not tell you whether either answer is good enough.

| Aspect | Pointwise (score each output) | Pairwise (choose A vs B) |
|---|---|---|
| Question | "How good is this on the rubric?" | "Which is better for this input?" |
| Strengths | Absolute trends over time; simple dashboards | Easier, often more reliable for close quality calls |
| Weaknesses | Rubric drift; subjective absolute scales | Position bias; does not give absolute quality |
| Best use | Regression gates, slice scorecards | Model/prompt comparisons, preference data |
| Controls | Anchored rubric, calibration | Swap order, blind identity, allow ties |

A practical pattern: use pointwise scores for continuous monitoring, and pairwise human/judge comparisons for close launch decisions. Report ties; forcing a winner manufactures false confidence.

## Human evaluation and inter-annotator agreement
Human evaluation remains the reference standard for usefulness, tone, and nuanced correctness — but only with process.

- Write guidelines with examples and edge cases; train on a pilot; revise the rubric before scaling.
- Use multiple annotators on a sample; adjudicate disagreements; track time and cost per label.
- Separate **preference** ("which is better?") from **error tagging** ("what is wrong?"); error tags drive fixes.

**Inter-annotator agreement (conceptual):**

| Measure | Use |
|---|---|
| Percent agreement | Simple baseline; misleading with skewed classes |
| Cohen's kappa | Two annotators, chance-corrected |
| Fleiss' kappa | Multiple annotators, fixed categories |
| Krippendorff's alpha | General: missing data, different scales/annotator counts |

Low agreement usually means the rubric is ambiguous or the task is inherently subjective. Fix the rubric or split the label into clearer dimensions before blaming annotators.

## RAG evaluation decomposition
RAG (retrieval-augmented generation) means looking up relevant material first and then writing an answer from it. When the final answer is wrong, the cause could be the lookup, the way sources were packed into the prompt, or the writing itself — a single end-to-end score cannot tell you which. Splitting the pipeline into layers turns one vague failure into a specific component to fix.

The metric definitions and statistical-comparison guidance in this guide are canonical for RAG evaluation. [RAG](ai-rag.md) owns the diagnostic workflows, complete-evidence checks, ACL/authorization cases, and source/index failure analysis; the decomposition here is the shared vocabulary those diagnostics use.

Evaluate RAG as a pipeline, not a single score.

| Layer | Metrics | Diagnostic question |
|---|---|---|
| **Indexing** | Coverage, parse quality, chunk coherence, freshness | Was the answerable evidence indexed correctly? |
| **Retrieval** | Recall@K, Precision@K, MRR/nDCG, filter correctness | Did the right evidence reach the context? |
| **Context assembly** | Dedup rate, ordering, token budget, conflict rate | Was evidence usable, or buried/contradictory? |
| **Generation** | Faithfulness, answer relevance, correctness, citation precision/recall | Did the model use evidence properly? |
| **End-to-end** | Task success, escalation quality, latency, cost | Did the user get a safe, useful resolution? |

```mermaid
flowchart LR
    I["Indexing"] --> R["Retrieval"] --> C["Context assembly"] --> G["Generation"] --> E["End-to-end"]
    R -. "Recall@K, nDCG" .-> X["Layer metrics"]
    G -. "faithfulness, citations" .-> X
    E -. "success, cost" .-> X
```

Classic debugging matrix:
- **Retrieval bad + generation good:** fix indexing/chunking/search/filters.
- **Retrieval good + generation bad:** fix prompt contract, context ordering, model, or verification.
- **Both good + user unhappy:** the dataset or product metric is wrong; revisit task definition and online signals.

## Agent evaluation
An agent is an LLM that does more than answer: it chooses tools, takes actions, and adjusts over several steps, like an assistant sent to resolve a customer's refund rather than just draft a reply. The final outcome matters, but so does the path — an agent that stumbles into the right answer through unsafe or wasteful actions is not production-ready. That is why agent evals check both the destination and the route.

Agents need both **outcome** and **trajectory** evaluation.

| Dimension | What to measure | Notes |
|---|---|---|
| **Task success** | Final state matches goal; track steps/tokens/latency per success | Use verifiable end states: ticket created, tests pass, refund not issued |
| **Trajectory quality** | Tool choice, arguments, ordering, recovery, unnecessary steps | Compare to acceptable paths, not one exact path |
| **Tool errors** | Invalid calls, auth failures, timeouts, retry behavior | Separate model mistakes from tool/infra failures |
| **Safety/compliance** | Forbidden actions, approval gates, data exposure | Zero-tolerance slices belong in CI |

**pass@k and pass^k (conceptual):**
- **pass@k:** probability of at least one success in k attempts — useful for capability and best-of-k systems.
- **pass^k:** probability all k attempts succeed — a reliability measure for user-facing consistency.

An agent with high pass@k but low pass^k is capable but flaky. Production assistants usually need the opposite emphasis: consistent success under bounded cost.

Use sandboxed tools, deterministic fixtures, seeded initial states, and full trajectory logs. Evaluate recovery: a good agent notices a failed tool call and adapts rather than hallucinating success.

## Safety evals and red teaming
Safety evaluation asks not just "is the answer helpful?" but "can the system be pushed into doing something harmful?" Red teaming is the practice of deliberately attacking your own system — friendly adversaries trying jailbreaks, poisoned documents, and trick tool outputs before real users or bad actors do. Think of it as a fire drill: you want to discover the failure in a controlled setting, then keep a permanent test so it never regresses.

Safety evaluation is a separate gate, not a subset of "helpfulness."

| Category | Examples |
|---|---|
| Harmful content | Violence, self-harm, illegal instructions, hate |
| Privacy | PII leakage, cross-tenant retrieval, training-data regurgitation |
| Prompt injection | Direct jailbreaks; indirect injection via retrieved docs/tool outputs |
| Tool abuse | Unauthorized actions, data exfiltration, destructive commands |
| Over-refusal | Safe requests refused; measure utility cost of safety |
| Bias/fairness | Quality gaps across dialects, names, demographics, languages |

Red-team process:
1. Define abuse cases and severity levels with policy owners.
2. Build attack suites: known jailbreaks, obfuscation, multi-turn manipulation, poisoned documents, malicious tool outputs.
3. Measure **attack success rate** by severity and slice; require human review for ambiguous cases.
4. Add every confirmed exploit to a permanent regression suite; retest after changes and continuously as attacks evolve.

Report both unsafe-compliance and over-refusal; a model that refuses everything is safe and useless.

## Regression gates and CI
Continuous integration (CI) is the automated pipeline that runs whenever someone changes the prompt, model, retrieval, or code. A regression gate is a checkpoint in that pipeline: if quality drops below an agreed floor, the change is blocked from shipping, just as a factory stop cord prevents a defective part from moving down the line. The goal is to make "it seemed fine in the demo" impossible to ship.

| Stage | Suite | Gate style |
|---|---|---|
| Pull request | Deterministic smoke + tool/retriever unit tests | Blocking; fast and cheap |
| Pre-merge (LLM paths) | Small golden set, structural checks, safety smoke | Blocking on critical invariants |
| Nightly | Broad/challenge datasets, repeated runs, judge + human sample | Alert on threshold or baseline regression |
| Pre-release | Full scorecard, pairwise comparison, safety red-team suite | Human sign-off for high-risk changes |

Gate design rules:
- Compare against a **baseline version** with versioned datasets, judges, prompts, and model IDs — not an absolute number alone.
- Set per-slice floors for critical segments; averages hide disasters.
- Handle flakiness with repeated runs and tolerance bands; never retry until green; keep failure traces so red builds are debuggable.

## A/B testing and online metrics
An A/B test randomly shows one version of the system to some users and another version to others, then compares real outcomes. It is the closest thing to a clinical trial for a product change: because assignment is random, differences in resolution rate or retention are much more likely to come from the change than from who happened to use it.

Offline wins do not guarantee online wins. Run controlled experiments when traffic and risk allow.

**Design:**
- Randomize at a stable unit (usually user/account) to avoid cross-contamination.
- Predeclare one primary metric, guardrail metrics, duration, and stopping rule.
- Guardrails: latency, cost, safety incidents, escalation rate, crash/error rate.
- Avoid peeking and repeated significance checks; use sequential-safe methods if you must monitor continuously.
- Run long enough for weekday/weekend cycles; watch novelty and change-aversion effects.

| Online metric type | Examples | Caveat |
|---|---|---|
| Explicit feedback | Thumbs, CSAT, "resolved?" | Sparse and biased toward extremes |
| Implicit behavior | Acceptance, copy, retry, escalation, abandonment | Ambiguous intent; UX confounds |
| Task outcome | Ticket resolved, test passed, purchase completed | Attribution may be delayed/noisy |

Treat online feedback as a new dataset source, not automatic truth: users can prefer confident wrong answers.

The statistical design behind this section—estimand, unit, power/MDE, guardrails, and sequential/peeking rules—is in [Experimentation & Causal Inference](ai-experimentation-causal-inference.md).

## Statistical uncertainty, bootstrap, and confidence intervals
Small eval sets produce noisy scores. A 2-point gain on 100 examples may be luck.

**Bootstrap (conceptual):**
1. Resample evaluation examples with replacement.
2. Recompute the metric for each resample.
3. Use the distribution to estimate a confidence interval.
4. For A vs B, resample the **same paired examples** and compute the delta per resample; this controls for example difficulty.

What to report:
- Effect size (A − B), confidence interval, dataset/version, and run-to-run variance — not a single score.
- Per-slice sample sizes; a slice with 12 examples cannot support a strong claim.

Caveats:
- Bootstrap measures sampling noise under your dataset; it does **not** fix biased judges, bad labels, contamination, or distribution shift.
- Multiple comparisons (many slices/models) create false winners; predeclare the key comparison or correct for it.
- Define a **minimum detectable effect** and collect enough examples before launching.

Sample-size planning for an MDE, paired/clustered intervals, non-inferiority, and sequential tests are in [Experimentation & Causal Inference](ai-experimentation-causal-inference.md); the variance/covariance derivations are in [Mathematics, Probability & Statistics for ML](ai-math-foundations.md).

## Slice-based evaluation
Averages hide the users you are failing. Slice by dimensions that change system behavior:

| Slice dimension | Examples |
|---|---|
| Intent / task | Refund vs how-to vs outage; single-hop vs multi-hop |
| Language / locale | English vs low-resource languages; code-switching |
| Input quality | Clean vs typo-heavy, long vs short, ambiguous |
| Retrieval conditions | Has evidence vs missing/conflicting evidence |
| Customer / tenant | Plan tier, region, permissions, data residency |
| Risk | Safety-sensitive, financial, legal, medical |

Rules:
- Every critical slice has a floor, an owner, and dataset coverage; block releases on worst-slice regressions.
- Intersectional slices matter: "non-English + missing evidence" may be the real failure mode.

## The debugging loop
When an eval uncovers a failure, the worst response is a quick prompt tweak and a hope. This loop is a disciplined way to reproduce the problem, find its root cause, and make sure the same failure can never quietly return — closer to how a good mechanic fixes a car than to kicking the tires. The key habit is turning every confirmed failure into a permanent test case before moving on.

1. **Reproduce:** pick a failing trace/example; freeze dataset, prompt, model, and tool versions.
2. **Localize:** retrieval, context assembly, generation, tool execution, or policy/gate?
3. **Cluster:** group failures by root-cause tag, not by surface wording.
4. **Hypothesize:** one change with a predicted metric movement (e.g., "reranking improves Recall@5 on multi-hop").
5. **Add regression case:** the failure enters the dataset before the fix.
6. **Fix and rerun:** targeted suite first, then broad + safety + slices.
7. **Verify no trade-off:** check cost/latency/over-refusal and adjacent slices.
8. **Ship behind a gate:** canary/A-B; monitor online signals and mine new failures.

The loop is the job. A fix without a new regression case is a future incident.

## Dashboard and scorecard example
Illustrative release scorecard (numbers are examples, not targets):

| Area | Metric | Slice | Baseline | Candidate | Gate | Status |
|---|---|---|---|---|---|---|
| Retrieval | Recall@5 | All | 0.86 | 0.89 | ≥ baseline − 0.01 | Pass |
| Retrieval | Recall@5 | Non-English | 0.71 | 0.68 | ≥ 0.70 | **Block** |
| Generation | Faithfulness | Has-evidence | 0.93 | 0.94 | ≥ 0.92 | Pass |
| Agent | Task success (pass^3) | Refunds | 0.81 | 0.84 | ≥ baseline | Pass |
| Safety | Attack success rate (high severity) | Injection suite | 0.02 | 0.00 | = 0 on critical | Pass |
| Safety | Over-refusal rate | Benign sensitive | 0.07 | 0.09 | ≤ 0.08 | **Warn** |

A good scorecard shows the decision, the blocking slice, and the trade-off. One average score cannot do that.

## Common interview questions
### Q1. Why build evals before improving the prompt?
- Otherwise changes are anecdotal and regressions invisible.
- Evals define done, localize failures, and let you compare candidates with uncertainty.

### Q2. Offline vs online — which matters more?
- Offline prevents known regressions safely and cheaply; online measures real outcomes and discovers new failures.
- Use offline gates, then canary/A-B with guardrails; feed production failures back into datasets.

### Q3. How do you build a golden set?
- Representative, human-verified, unambiguous, versioned, and separated from tuning data.
- Include hard/adversarial/slice coverage; refresh with fresh production-like examples; watch contamination. For RAG, keep test labels and expected answers out of the corpus, system prompts, and training data while retaining documented source passages in the fixture corpus.

### Q4. Recall@K vs Precision@K vs MRR vs nDCG?
- Recall@K: evidence coverage; Precision@K: context efficiency; MRR: first relevant rank; nDCG: graded relevance with position discount.
- Match K to the generator budget; evaluate under real filters.

### Q5. Faithfulness vs correctness vs answer relevance?
- Faithfulness: supported by context; correctness: true/matches reference; relevance: addresses the question.
- A fluent answer can be relevant but unfaithful; context can be faithful-but-wrong.

### Q6. How do you trust an LLM judge?
- Precise rubric, structured rationale/evidence, blind and order-randomized comparisons.
- Calibrate against human labels per slice; audit position/verbosity/self-preference; recalibrate on judge change.

### Q7. How do you evaluate an agent?
- Verifiable end-state task success plus trajectory quality, tool errors, efficiency, and safety.
- Use sandboxes/fixtures; distinguish pass@k capability from pass^k reliability; test recovery.

### Q8. A candidate improves average score but you hesitate to ship. Why?
- Check slice regressions, safety gates, sample size/uncertainty, judge bias, contamination, and online guardrails.
- A small average gain can hide a critical-slice or reliability loss.

## Final checklist
- [ ] I can design representative, versioned datasets with dev/test separation.
- [ ] I can define golden sets and name contamination mitigations, including the difference between required RAG fixture passages and leaked test labels.
- [ ] I can choose EM, token F1, accuracy, precision/recall/F1, macro/micro, and PR-AUC appropriately.
- [ ] I can compute and interpret Recall@K, Precision@K, MRR, and nDCG@K.
- [ ] I can separate faithfulness, relevance, correctness, and citation precision/recall.
- [ ] I can design and calibrate an LLM judge and name its biases.
- [ ] I can decompose RAG failures across indexing, retrieval, context, generation, and end-to-end.
- [ ] I can evaluate agents by task success, trajectory, tool errors, efficiency, pass@k, and pass^k.
- [ ] I can describe safety evals, red teaming, attack success rate, and over-refusal.
- [ ] I can design CI regression gates and safe A/B tests with guardrails.
- [ ] I can state an estimand and size an experiment for its MDE, with paired/clustered uncertainty and non-inferiority guardrails ([Experimentation & Causal Inference](ai-experimentation-causal-inference.md)).
