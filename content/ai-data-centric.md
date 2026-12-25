# Data-Centric AI: Labels, Feedback & Synthetic Data — Interview Guide

A practical, interview-focused guide to the data work behind reliable ML and LLM systems: annotation taxonomies, agreement and adjudication, active learning, weak supervision, hard negatives, provenance and rights, feedback selection bias, synthetic data validation, and train/eval decontamination. Numbers in worked examples are **illustrative** unless a cited source is named; they are not benchmark results.

> **Interview framing:** Models are the part you can swap. Data is where the product's definition of "correct," the population it serves, and the evidence that it works are encoded. Strong candidates trace a label to its source, show why an eval is not leaking answers, and say what a feedback signal does *not* represent.

> **Role, level, and prerequisites.** ML engineer or applied scientist, and an AI/LLM engineer who owns eval or feedback-data quality; mid-level (L2) for data and evaluation work, senior (L3) for taxonomy, adjudication, and feedback-system design. Read after [ML Fundamentals](ai-ml-fundamentals.md) (metrics, calibration, splits/leakage) and [Evaluation & Metrics](ai-evaluation.md) (golden sets, slices, judges, contamination); [Responsible AI](ai-responsible-ai.md) covers fairness and governance of the labels and decisions. Allow 40–50 minutes.

## Table of Contents
1. [What Data-Centric AI Interviews Test](#what-data-centric-ai-interviews-test)
2. [Learning Contract and Non-Goals](#learning-contract-and-non-goals)
3. [Mental Model: Data as a Versioned Product](#mental-model-data-as-a-versioned-product)
4. [Annotation Taxonomies](#annotation-taxonomies)
5. [Agreement, Adjudication, and Label Quality](#agreement-adjudication-and-label-quality)
6. [A Dataset With Documented Lineage](#a-dataset-with-documented-lineage)
7. [Active Learning](#active-learning)
8. [Weak Supervision](#weak-supervision)
9. [Hard-Negative Mining](#hard-negative-mining)
10. [Provenance and Rights](#provenance-and-rights)
11. [Feedback Loops and Selection Bias](#feedback-loops-and-selection-bias)
12. [Synthetic Data: Generation and Validation](#synthetic-data-generation-and-validation)
13. [Train/Eval Decontamination](#traineval-decontamination)
14. [Data-Quality Audit Checklist](#data-quality-audit-checklist)
15. [Tradeoffs: Privacy, Security, Reliability, and Cost](#tradeoffs-privacy-security-reliability-and-cost)
16. [Changed-Constraint Exercises and a Negative Result](#changed-constraint-exercises-and-a-negative-result)
17. [Spoken Answer, Follow-Ups, and Red Flags](#spoken-answer-follow-ups-and-red-flags)
18. [Sources and Further Reading](#sources-and-further-reading)

---

## What Data-Centric AI Interviews Test

A data-centric interview is rarely "which labeling tool do you use?" It asks whether you can make a dataset, a feedback stream, or a synthetic corpus trustworthy enough to support a decision.

| Signal | What good looks like |
|---|---|
| Label and quality thinking | Defines labels by the decision they support; chance-corrected agreement, adjudication, gold items, and label noise stated as a limitation |
| Sampling honesty | Names the sampling frame and selection mechanism; knows who is missing and what the sample can estimate |
| Leakage discipline | Separates legitimate retrieval evidence from answer keys; audits training, prompts, and corpora against eval items |
| Feedback literacy | Treats thumbs, edits, and escalations as biased observations with known denominators, not free labels |
| Synthetic rigor | Validates synthetic data on real data, per slice, for utility, privacy, rights, and contamination |

## Learning Contract and Non-Goals

**By the end of this chapter you should be able to:** design and version a taxonomy for a defined decision; compute chance-corrected agreement and run adjudication and gold-item QC; present a dataset's lineage and count reconciliation from raw export to frozen splits; explain when active learning, weak supervision, hard negatives, and synthetic data help and what each biases; diagnose feedback-selection bias; and execute a data-quality audit and decontamination checklist. **Non-goals:** this is not legal advice on copyright or privacy (see the dated legal snapshots in [Responsible AI](ai-responsible-ai.md)); not a labeling-tool or vendor comparison; not a replacement for [evaluation](ai-evaluation.md), [experimentation and causal inference](ai-experimentation-causal-inference.md), or [ML system design](ai-ml-system-design.md). Quality is always relative to a task, population, and decision.

## Mental Model: Data as a Versioned Product

A dataset is not a folder. It is a **versioned product with a contract**: it serves a defined task for a defined population under a label definition, a sampling rule, and a rights basis, and it can be rebuilt from its parts. Every artifact should answer five questions; each one changes what the data can prove. The contract is also what lets a reviewer compare two results — if runs used a different taxonomy version, split, or feedback sampling rule, their metrics are not comparable (see registries and frozen evals in [MLOps](ai-mlops.md)).

| Question | Why it matters | Evidence you should have |
|---|---|---|
| **Who is in the data?** | Representation and selection determine who the model fails | Sampling frame, inclusion counts, gaps by segment |
| **What does the label mean?** | A label is an operational definition, not ground truth | Taxonomy version, examples, annotated boundary cases |
| **How was a row selected?** | Selection bias survives into training, eval, and feedback | Sampling mechanism, response rates, audit sample |
| **Where did it come from and under what right?** | Provenance and permission constrain use and deletion | Source register, license or consent, transformation log |
| **What does it leak?** | Eval stops measuring generalization once the answer key enters a channel | Overlap audit, provenance quarantine, no-retrieval baseline |

```mermaid
flowchart LR
    S["Source + rights"] --> C["Collect + sample"]
    C --> T["Taxonomy + guidelines"]
    T --> A["Annotate + adjudicate"]
    A --> D["Dedupe, split, version"]
    D --> M["Train / index / prompt"]
    M --> E["Eval + random audit"]
    E --> F["Feedback + appeals"]
    F -. "relabel" .-> T
    E -. "quarantine leaks" .-> D
```

## Annotation Taxonomies

A **label taxonomy** is the set of labels, definitions, and rules for choosing among them. It operationalizes a construct — "this ticket needs a refund," "this candidate will succeed" — so a person can apply it consistently.

- **Define by the decision.** If a label does not change a queue, threshold, or human action, ask whether it belongs on the form. Labels with no downstream use cost time and add noise.
- **Make labels mutually exclusive or explicitly multi-label**, state the unit of annotation (ticket, message, session), and include an **"other" bucket with a review rule**. Forcing every item into four labels hides taxonomy gaps; review `other` on a schedule and promote or explain it.
- **Give boundary examples and tie-breaks.** "Where is my refund?" is a policy question about an issued refund, not a new refund request; adjudication updates the tie-break. Separate dimensions — intent, urgency, sentiment, harm — because one mega-label makes disagreement uninterpretable.
- **Version the taxonomy.** A definition change requires re-labeling or at least recording the version on every row; mixing v2 and v3 labels silently changes the target.

Illustrative refund-triage taxonomy (synthetic, for a fictional support product):

| Label | Decision it drives | Include | Exclude or boundary |
|---|---|---|---|
| `refund_request` | Route to refunds queue | "Please cancel and refund my order"; "I want my money back" | Policy questions before purchase; status of an issued refund → `other` until a dedicated status label exists |
| `billing_dispute` | Route to billing specialist | Double charge, unrecognized charge, invoice error | Refund request with no dispute → `refund_request` |
| `how_to` | Self-serve answer or docs link | Account, shipping, or returns instructions | Broken feature or outage → `outage` |
| `outage` | Incident channel and status page | Service down, errors for many users, data missing | One user's login problem with no broader signal → `how_to` |
| `other` | Manual tagging review | Anything the four labels do not cover | Reviewed regularly; never silently merged |

The taxonomy is not the construct. `refund_request` measures a customer ask; if the goal is "resolve without an agent," the better label may be "can be resolved self-serve versus needs an agent." Accuracy on a biased construct measures the wrong thing precisely — see measurement bias in [Responsible AI](ai-responsible-ai.md); label design and golden sets are covered in [LLM Evaluation](ai-evaluation.md).

## Agreement, Adjudication, and Label Quality

**Agreement** is evidence that annotators can apply the rubric consistently, not proof that the rubric measures the right thing: two annotators can agree perfectly on the wrong label. Treat it as a process metric that triggers rubric fixes.

1. **Pilot** the guideline on 50–150 items with 2–3 annotators; rewrite ambiguous rules before scaling.
2. **Double-annotate** a random subset (typically 10–20%) and embed blind gold items with known labels.
3. **Adjudicate** every disagreement with a named senior reviewer; record the final label, reason, and any rubric change.
4. **Track** per-class agreement, disagreement rate, adjudication overturns, gold-item error, and time per item; watch annotator drift and re-check after a taxonomy change or annotator turnover.

**Worked example (binary slice, n = 200; synthetic).** Two annotators label refund request versus not:

| | B: refund | B: not refund |
|---|---|---|
| **A: refund** | 80 | 10 |
| **A: not refund** | 10 | 100 |

- Observed agreement: `p_o = (80 + 100) / 200 = 0.90`.
- Chance agreement: each annotator says refund 90/200 = 0.45, so `p_e = 0.45² + 0.55² = 0.2025 + 0.3025 = 0.505`.
- Cohen's kappa: `κ = (0.90 − 0.505) / (1 − 0.505) = 0.395 / 0.495 ≈ 0.80`.

Now the same 200 items with a rare positive class: 10 both refund, 5 A-only, 5 B-only, 180 both not refund. Then `p_o = (10 + 180) / 200 = 0.95`, `p_e = 0.075² + 0.925² = 0.005625 + 0.855625 = 0.86125`, and `κ = (0.95 − 0.86125) / (1 − 0.86125) ≈ 0.64`. **95% agreement is weaker evidence when the positive class is rare**; report the class marginals and per-class agreement alongside kappa. For multi-class or multi-annotator designs use per-class agreement or Krippendorff's alpha (formulas in [LLM Evaluation](ai-evaluation.md)); low agreement usually means an ambiguous rubric, not careless annotators.

**Adjudication** turns disagreement into a better label or a better guideline. In the illustrative process, 500 items were double-annotated; 85 disagreed (17%); a senior reviewer resolved each and 6 resolutions changed the guideline. Store the adjudicated label with the pre-adjudication votes retained as provenance — do not silently overwrite disagreement, which is the signal for where the taxonomy leaks. Blind gold items estimate error: illustrative pilot gold-item error of 9% fell to about 4% after guideline revisions; track time per item so quality is not bought by cutting corners.

## A Dataset With Documented Lineage

**Lineage** is the ability to trace every row back through transformations to a source and a rights basis. Below is an **illustrative synthetic dataset**, `support-refund-intent-v3`, for a fictional support product; none of these counts are measured benchmarks.

| Stage | Rows | Rule or transform | Evidence recorded |
|---|---|---|---|
| Raw export | 12,400 | Jan 1–Jun 30, 2026 tickets from email and chat queues; single snapshot | Export query, snapshot hash, source systems |
| Remove duplicates | −600 | Normalized text hash plus near-duplicate review | Dedup script version, removed IDs |
| Remove no-permission / opt-out | −250 | No training permission or opted out; mapped through account ID | Rights register, removal list |
| Remove non-tickets | −450 | Empty, spam, test, or internal-only threads | Filter rules, sampled audit |
| **Final dataset** | **11,100** | Check: `12,400 − 600 − 250 − 450 = 11,100`; PII masked, text normalized | Version manifest, owner, change log |
| Train split | 7,770 | Jan–Mar tickets; accounts grouped; 70% of 11,100 | Split rule and seed |
| Dev split | 1,665 | Apr tickets; no account in train; 15% | Split rule and seed |
| Test split | 1,665 | May–Jun tickets; frozen; 15% | Locked manifest, access list |
| Double-annotated subset | 500 | 300 train, 200 dev; includes the binary slice above | Annotation IDs, adjudication log |
| Blind gold items | 100 | Inserted blind into the labeling queue, including within the double-annotated set; never training rows | Gold labels, error report |

**Rights and privacy record (illustrative):** fictional support terms permit service quality and model improvement; privacy reviewed that basis and recorded the permitted purpose; customer opt-outs are honored; PII is masked before annotation; raw tickets are retained 18 months and the derived dataset is deleted through the account mapping. Real programs need counsel and privacy owners to review this, not a reading of the support page — see [Provenance and Rights](#provenance-and-rights) and the snapshots in [Responsible AI](ai-responsible-ai.md).

**The lineage record** for every dataset version should give source systems and snapshot hash, collection window, sampling frame, exclusion counts, rights basis and approver, taxonomy version, annotation and adjudication artifacts, split rule, transformations, known gaps, owner, and review date. An auditor's first check is the count reconciliation: if `raw − exclusions ≠ final`, a record is wrong. **Splits are a data decision:** use time and group boundaries that match deployment; no account may cross train/test; duplicates are removed before splitting; the test split is frozen and not used to tune prompts or thresholds. Leakage-safe splitting is covered in [ML Fundamentals](ai-ml-fundamentals.md); here the requirement is that the split is reproducible and recorded, and that a fresh monthly sample (not the frozen test) carries drift monitoring once the test has been seen.

## Active Learning

**Active learning** chooses which unlabeled examples to label next so a fixed annotation budget buys more information than random sampling. It is a loop: train on labeled data, score the unlabeled pool, pick a batch, label it with the same rubric and QC, retrain, repeat.

| Acquisition rule | What it scores | Note |
|---|---|---|
| Least confidence | `1 − max p(y)`; select highest | Quick baseline; ignores all but the top class |
| Margin | `p(first) − p(second)`; select lowest | Focuses on cases near a decision boundary |
| Entropy | `−Σ p(y) log₂ p(y)`; select highest | Weighs uncertainty across all classes |
| Ensemble or disagreement | Variance or mutual information across models | Surfaces cases a model family disagrees on |
| Diversity-aware batch | Uncertainty plus coverage (for example BatchBALD) | Avoids a batch of 200 near-duplicates |

**Worked example (3-class model probabilities; synthetic):**

| Candidate | `p(yes)`, `p(maybe)`, `p(no)` | Entropy `H` | Margin | Max prob |
|---|---|---|---|---|
| A | 0.90, 0.05, 0.05 | 0.569 bits | 0.85 | 0.90 |
| B | 0.40, 0.35, 0.25 | 1.559 bits | 0.15 | 0.40 |

`H(A) = −(0.90 log₂ 0.90 + 2 × 0.05 log₂ 0.05) ≈ 0.137 + 0.432 = 0.569`; `H(B) ≈ 0.529 + 0.530 + 0.500 = 1.559`. All three rules prefer B here (least confidence is `1 − max prob`); they diverge when the model is confidently wrong, never predicts a class, or is poorly calibrated. Uncertainty is a **ranking heuristic**, not a truth signal.

**Budget arithmetic (illustrative):** a pool of 20,000 unlabeled tickets with 1,000 labels (5%) in five rounds of 200; at 3 minutes each that is `1,000 × 3 = 3,000 minutes = 50 reviewer-hours` before double-annotation and adjudication. The largest failure modes: (1) **the selected pool is not an evaluation set** — active sampling changes the training distribution, so evaluating on the sampled pool flatters the model; keep a random frozen holdout and a fresh drift sample. (2) **Uncertainty is not rare-class coverage** — a model can be confidently wrong on a small slice; mix in diversity and a small random batch each round. (3) **Calibration and noise** — entropy on overconfident logits selects outliers; validate on a random sample that the batch is informative and check agreement on selected rows.

## Weak Supervision

**Weak supervision** builds training labels from noisy, imperfect sources — keyword and regex labeling functions (LFs), heuristics, distant supervision from a knowledge base, or another model's predictions — trading label noise for coverage. It does not create information. LFs vote or abstain; coverage (how often they vote), overlap, conflict, and accuracy determine value. A label model estimates relative reliability and emits probabilistic labels; majority vote is the simplest baseline and ignores reliability.

**Worked example (three independent LFs; synthetic).** LF1 votes refund with accuracy 0.8 → likelihood ratio `0.8 / 0.2 = 4`; LF2 votes refund with accuracy 0.7 → `0.7 / 0.3 = 7/3`; LF3 votes not-refund with accuracy 0.6 → `(1 − 0.6) / 0.6 = 2/3`. With a 50/50 prior, posterior odds `= 4 × 7/3 × 2/3 = 56/9`, so `P(refund) = (56/9) / (56/9 + 1) = 56/65 ≈ 0.86`. That 0.86 assumes **conditional independence given the true label and known accuracies**; LFs that all look for "refund" fail together, making the posterior overconfident. Estimate dependencies or validate on a hand-labeled gold set: a 0.86 probabilistic label is not an 0.86-accurate label. Majority vote on the same votes is "refund" and agrees here; the label model matters on the conflict cases.

- **Use weak labels for coverage, not evaluation.** Keep hand-labeled gold rows and a real holdout; report agreement with gold per slice and per LF, and track coverage, conflict, and abstention.
- **An LLM is a labeling function, not an oracle.** Version its prompt and model, measure agreement on gold, watch cost, drift, and correlated errors, and never optimize on the same prompt/model that generated the labels without an independent check.
- **Keep hard negatives and rare slices human.** Weak supervision is strongest for volume and weakest exactly where labels are subtle or consequential.

Foundations: [Data Programming](https://arxiv.org/abs/1605.07723), [Snorkel](https://arxiv.org/abs/1711.10160), and the [programmatic weak supervision survey](https://arxiv.org/abs/2202.05433).

## Hard-Negative Mining

A **hard negative** is a negative example close to the positive class in representation or decision space: a near-miss. Random negatives are easy and stop teaching the boundary; hard negatives teach the distinction that matters — in retrieval, reranking, classifiers, safety moderation, and RAG.

Illustrative retrieval case: query "cancel my subscription and get a refund." Candidates in the fixture corpus:

| Candidate | Label | Why |
|---|---|---|
| P1: "Standard refunds are issued within 30 days; cancel in account settings." | Positive | Directly answers the policy question |
| P2: "How to cancel your subscription." | **Hard negative** | Same intent, no refund information |
| P3: "Shipping times for backordered items." | Easy negative | Topically unrelated |
| P4: "Enterprise refund terms apply under a separate contract." | **Hard negative** | Contains "refund" but is not evidence for this user |

Mining options: top-k of the current retriever (hard, but shares its blind spots); an independent retriever such as BM25; cross-encoder or stronger teacher scores over candidates; and boundary examples from moderators or classifiers, including euphemisms and obfuscated variants, without over-blocking benign requests. Deduplicate and re-mine after model, corpus, or index changes; repeated hard negatives overfit. Two guardrails: **false negatives become poison** — if P2 actually contains refund guidance, labeling it negative teaches the model to suppress a correct answer, so adjudicate mined sets and keep at least one verified positive per query. **The miner must not be the test** — never mine or tune hard negatives from the frozen eval set, and report per-slice retrieval metrics so a hard-negative win is not memorization of the miner's quirks. Pair this with the evidence/leakage rules in [LLM Evaluation](ai-evaluation.md) and retrieval mechanics in [RAG](ai-rag.md).

## Provenance and Rights

**Provenance** is the chain of custody: where a row or document came from, when, under what license or contract, who transformed it, and where it went. **Rights** determine whether you may collect, process, train on, retain, or redistribute it. "Publicly available" is not "free to use," and a dataset's stated license may not match its upstream source.

| Question | Evidence to record | Owner |
|---|---|---|
| Where did this row or document come from? | Source system or URL, snapshot and version, hash, collection date | Data owner |
| What permits collection and this use? | Contract, license, consent, terms; text-and-data-mining opt-outs checked; approval | Privacy and legal |
| What purpose is permitted? | Recorded purpose, allowed and prohibited uses; vendor terms on retention and training | Privacy and legal |
| How long may we keep it? | Retention period and scheduled deletion; raw versus derived data | Privacy |
| Who approved it? | Named approver, date, review ticket | Governance owner |
| How is deletion done? | Account/key mapping; propagate to datasets, indexes, caches, backups; models cannot "unlearn" a row | Data platform |

For text and web data, check upstream licenses, terms, text-and-data-mining opt-outs (for example the opt-out mechanism in EU Directive 2019/790 Art. 4 for commercial mining, where applicable), and whether the source permits redistribution or only internal use. For customer data, the basis is contractual and privacy-driven: the same ticket corpus may be fine for service delivery and not for training. Synthetic rows inherit the rights of their seeds and generation inputs; regenerating a row does not launder its source. This is engineering context, not legal advice — see the dated snapshots in [Responsible AI](ai-responsible-ai.md) and the PII, retention, and access controls in [AI Safety](ai-safety.md).

Maintain a **where-used index**: dataset version → training runs, prompts and few-shot examples, index snapshots, eval sets, synthetic generators. Without it, a deletion request, opt-out, or poisoned source cannot be traced to its descendants. [Datasheets for Datasets](https://arxiv.org/abs/1803.09010), [Data Statements](https://aclanthology.org/Q18-1041/), [Data Cards](https://arxiv.org/abs/2204.01075), and the [Data Provenance Initiative](https://arxiv.org/abs/2310.16787) give documentation templates and an audit of licensing practice.

## Feedback Loops and Selection Bias

**Feedback** — thumbs, accepted or edited suggestions, retries, escalations, appeals, clicks — is how production tells you what offline evals missed. It is also a **non-random sample**: responders are not users, and the system exposes only what it chose to show.

| Feedback source | What it can tell you | What it biases toward |
|---|---|---|
| Thumbs down or ratings | Perceived problems, tone, some correctness failures | Unhappy and power users; correctness mixed with UX and policy disagreement |
| Accepted or edited suggestions | Where a proposal was wrong or incomplete | Workflows with an edit affordance; reviewer anchoring |
| Retries, escalations, abandonment | Friction and failure to resolve | Only when an alternative path exists; silent users missing |
| Appeals and complaints | High-severity harm and process failures | Only people who find the appeal channel; severe undercount |
| Random QA audit sample | Unbiased quality estimate for a defined population | Reviewer time; small n; must be truly random |

**Likely failure chain:** feedback is the only label source → the eval set is built from thumbs-down → it overrepresents the loud and articulate → the model is tuned for those cases while silent failures persist → the next release looks better on the feedback eval and worse for the quiet majority. Selection bias enters at sampling, so a better metric cannot fix it; logged exposure and click data have the same problem, because the system only shows what the ranker surfaced (see [Ranking & Recommenders](ai-ranking-recommenders.md) and [Experimentation & Causal Inference](ai-experimentation-causal-inference.md)).

**LLM eval/feedback example (illustrative, synthetic):** a refund assistant handles 120,000 sessions in 30 days and collects 2,400 ratings (2.0% response rate): 480 thumbs-down (20.0% of ratings) and 1,920 thumbs-up. A random QA review of 500 of the 117,600 unrated sessions finds 25 unsatisfactory outcomes (5.0%). Feedback-only failure estimate: `480 / 2,400 = 20.0%`. Population estimate, treating every thumbs-down as a true failure (an upper bound, since some are about tone or policy and some true failures get thumbs-up): `(480 + 0.05 × 117,600) / 120,000 = 6,360 / 120,000 = 5.3%`. Even under that generous assumption, feedback overstates failures by about `20.0 / 5.3 ≈ 3.8×`; the two samples are not measuring the same event.

**Building an eval or feedback set honestly:** document the sampling frame and response rate; draw a random silent-user audit plus a random sample of rated sessions; stratify by intent, feedback type, and severity; adjudicate with a rubric (wrong, or just disliked?); weight back to the production mix; freeze a holdout before tuning. Report rates with denominators ("480 thumbs-down among 2,400 ratings," not "20% bad answers"), and treat a low response rate as a reason for more audit.

### Legitimate RAG Evidence Versus Leaked Answers

This is the most commonly failed data question in RAG interviews. The retriever is *supposed* to find the source passage; if the source contains the fact that answers the question, that is evidence, not leakage. Leakage is the **eval artifact** — the query/answer row, expected-answer field, or a variant generated from a held-out item — entering a channel the system can exploit.

| Material | Verdict | Why |
|---|---|---|
| Real refund policy passage in the versioned fixture corpus, with snapshot date and hash; it says "30 days" | **Legitimate evidence** | The retriever must find it; removing it makes the question unanswerable |
| Held-out query, expected answer "30 days," gold-evidence mapping, and rubric in the private eval set | **Private eval material** | Supplied to the system only at eval time; never in corpus, prompt, or training rows |
| A chunk named `eval_case_042` or an expected-answer label copied into the index or prompt | **Leak** | The system can echo the answer key without retrieving or reasoning |
| A synthetic paraphrase or variant generated from a held-out item, added to training, few-shot examples, or corpus | **Leak** | The held-out item is encoded even though the wording differs |
| A real source passage also seen during pretraining or model training | **Record the overlap** | Evidence stays legitimate, but memorization can let the model answer without retrieval; run a no-retrieval baseline |
| A resolved agent reply used as a training target *and* as the expected answer in eval | **Contamination** | The same row sits on both sides of the test |

Controls: build the fixture corpus from documented sources; reject chunks that do not trace to a real snapshot; scan for eval query strings and expected-answer annotations; keep the eval set access-controlled; compare with a closed-book (no-retrieval) run. A suspiciously high Recall@K or faithfulness score is a leakage signal until provenance proves otherwise. Full treatment: golden sets and train/test contamination in [LLM Evaluation](ai-evaluation.md).

## Synthetic Data: Generation and Validation

**Synthetic data** is generated data — templates, LLM self-instruction, paraphrases, teacher relabeling, simulation, tabular generators — used to augment coverage, protect privacy, or distill a teacher. It is a data-mix decision, not free data. Good uses: rare intents, hard slices, seeds for weak supervision or active learning, teacher-to-student distillation with a real holdout, format and language coverage. Dangerous uses: synthetic rows in the locked eval set, data generated from eval items, recursive training on a model's own outputs, and tabular records that reproduce real people.

| Check | Question | Evidence |
|---|---|---|
| Schema and validity | Is each row well-formed and in-domain? | Rule checks, rejection counts, sampled review |
| Label consistency | Does the label match the content? | Generator/verifier agreement, gold subset, adjudication |
| Diversity and coverage | Which intents, lengths, languages, and edge cases are represented? | Coverage matrix against real data; duplicate rate |
| Fidelity | Does it match the real distribution on slices that matter? | Slice distributions and embedding/feature summaries, not only averages |
| Utility | Does training on it improve the real holdout? | Frozen real test, per-slice metrics, same tuning budget |
| Privacy and rights | Does it reproduce real people or inherit unusable sources? | Canary and near-duplicate search, membership-inference probes, PII scan, source register |
| Cost and risk | Does the gain justify generation and review? | Reviewer-hours, API/compute cost, synthetic share tracked |

**Worked validation (illustrative, synthetic):** generate 2,000 support tickets from four intent templates and 60 seed examples. Of these, 120 (6.0%) fail schema/length checks, 85 (4.25%) have labels inconsistent with a verifier, and 60 (3.0%) are near-duplicates that are dropped; assuming the three rejection sets are disjoint leaves `2,000 − 120 − 85 − 60 = 1,735` retained. A human spot-check of 200 retained rows finds 178 acceptable (89.0%). Training mix: 7,770 real + 1,735 synthetic. Evaluate on the 1,665 real test — never on synthetic rows — with per-slice floors. Two hard constraints belong in the same answer: **synthetic data is not automatically private** (text generators can copy rare sentences and tabular generators can memorize rare combinations; run canary and near-duplicate checks, consider differential privacy where the claim requires it, and keep the rights basis), and **recursive synthetic training degrades models** (training on recursively generated data can cause model collapse, Shumailov et al., *Nature*, 2024; preserve human/real data, track synthetic share per version, and regenerate from real seeds rather than feeding the model its own outputs).

## Train/Eval Decontamination

**Contamination** means evaluation no longer measures generalization because information about test items or answers reached a channel it should be excluded from: pretraining, fine-tuning, few-shot examples, prompt tuning, the RAG corpus, synthetic data, or repeated model selection on the test set. Decontamination is a pipeline, not a one-time grep.

1. **Inventory** eval items, expected answers, gold-evidence mappings, and derived variants; restrict access; keep answer fields out of shared indexes and repositories.
2. **Exact-match** training, prompt, and corpus data against eval rows and answers (hashes and normalized strings); remove or quarantine matches and record the overlap.
3. **Near-duplicate search** with n-gram overlap, MinHash/LSH, or embeddings; review flags and watch boilerplate false positives. A 50-token eval item has `50 − 13 + 1 = 38` 13-grams; if 5 appear in training, overlap is `5 / 38 = 13.2%`. That is a review flag, not proof — inspect the source and compare false positives on clean same-domain documents.
4. **Dedup math:** with MinHash bands of `r = 5` rows and `b = 20` bands, a pair with Jaccard similarity `s` becomes a candidate with probability `1 − (1 − s^r)^b`. At `s = 0.8`: `s^5 = 0.328`, `(1 − 0.328)^20 ≈ 0.00035`, so `≈ 99.96%`; at `s = 0.5`: `(1 − 0.03125)^20 ≈ 0.53`, so `≈ 47%`. Tune `r`/`b` for recall versus review cost.
5. **Audit provenance** for every corpus chunk: it must trace to a real source snapshot, not an eval row or synthetic variant; run a no-retrieval baseline to catch memorized answers.
6. **Rotate and fix process:** add time-stamped items collected after model/data changes, prefer live or refreshed benchmarks for capability claims, and if test items were used to tune prompts or thresholds, treat the test as a dev set, rotate it, re-baseline, and record the incident. A canary string in the eval set makes accidental copying detectable.

The leakage taxonomy and RAG fixture rules are owned by [LLM Evaluation](ai-evaluation.md); the data-engineering contribution is the manifest, the overlap scan, the provenance quarantine, and the record of what was removed and why. [Kapoor & Narayanan](https://arxiv.org/abs/2207.07048), [Lee et al.](https://arxiv.org/abs/2107.06499), [Yang et al.](https://arxiv.org/abs/2311.04850), and [Sainz et al.](https://arxiv.org/abs/2310.18018) document how leakage and contamination distort results.

## Data-Quality Audit Checklist

Use before training, indexing, or shipping anything that depends on the data. Every box needs an evidence link and a named owner; "checked" without an artifact is not evidence.

- [ ] **Lineage reconciles:** every row traces to a source snapshot; `raw − exclusions = final`; dataset version, owner, and change log exist.
- [ ] **Rights and PII recorded:** per-source permission, consent or license, permitted purpose, approver, retention, and deletion path; opt-outs and TDM opt-outs checked; minimization before annotation and logging; masking tested on samples; access restricted.
- [ ] **Taxonomy current:** definitions, boundary examples, tie-breaks, `other` rule, and version stamped on rows; version change triggers re-check.
- [ ] **Agreement measured:** random double-annotated subset; chance-corrected and per-class agreement; blind gold error; adjudication log; drift check.
- [ ] **Sampling documented:** frame, size, selection mechanism, coverage gaps by intent, language, and segment; no claim from a convenience sample.
- [ ] **Splits safe:** time and group boundaries; duplicates removed before split; test frozen; no account crossing splits; overlap with training recorded.
- [ ] **Contamination scanned:** eval items, answers, and variants searched across training, prompts, corpus, feedback, and synthetic data; RAG chunks traced to real sources; no-retrieval check run.
- [ ] **Feedback framed:** response rate and denominators reported; random silent audit exists; feedback adjudicated before use; weights or strata documented; holdout frozen.
- [ ] **Synthetic validated:** generator, version, seed, source recorded; schema, label, diversity, fidelity, privacy, leakage, and real-holdout utility checked; synthetic share tracked.
- [ ] **Hard negatives adjudicated:** mined negatives reviewed for false negatives; at least one verified positive per query; miner independent of eval; refreshed after changes.
- [ ] **Monitoring defined:** label drift, taxonomy drift, feedback distribution, and eval-slice health reviewed on a schedule; re-audit triggers and a named owner.

**Red flags in your own answer:** "we just need more data"; quoting accuracy before auditing labels; thumbs-down as ground truth; claiming 95% agreement without chance correction; calling synthetic data privacy-safe; training on the test set "because it is all data"; no adjudication; no provenance for a RAG chunk.

## Tradeoffs: Privacy, Security, Reliability, and Cost

| Dimension | Tradeoff | Practical control |
|---|---|---|
| **Privacy** | More annotation and audit exposes more customer data to more people; stored lineage is another sensitive asset | Mask before annotation, least-privilege review environments, short retention, purpose limitation, aggregated audit reporting |
| **Rights** | Bigger corpora raise license, opt-out, and deletion risk; synthetic data inherits seed rights | Source register, legal review, provenance quarantine, where-used index, deletion propagation to derived data and indexes |
| **Security** | Feedback and labeling channels are attacker-reachable; poisoning and reviewer manipulation can steer training and evals | Restrict who can submit labels, quarantine new sources, audit label provenance, dedupe and anomaly-check, protect eval sets (see [AI Safety](ai-safety.md)) |
| **Reliability** | Label noise, taxonomy drift, feedback loops, recursive synthetic training, and contamination silently degrade quality | Gold items, frozen holdouts, silent audits, synthetic share tracking, scheduled decontamination, versioned datasets |
| **Cost** | Annotation and review are people-hours; synthetic generation, verification, and privacy testing are not free | Budget reviewer-hours, not "items": 1,000 labels at 3 min = 50 h; 20% double annotation adds 10 h; 200 pairs with 20% disagreement adds about 4 h of adjudication (`40 × 6 min`), so roughly 64 h before gold/QA overhead. At an illustrative $35/hour loaded rate, about $2,240 |

The cheapest quality improvement is usually **better labels on fewer, more representative rows**, not more rows with the same noise. Automate hashes, overlap scans, and schema validation; reserve human time for adjudication, rare slices, and rights review.

## Changed-Constraint Exercises and a Negative Result

**Exercise 1 — the label budget drops from 1,000 to 250.** Do not simply label fewer random rows. Use weak supervision and active learning for coverage, keep a random batch each round, preserve a random holdout, and quantify the reduced statistical power before promising a quality bar. If the holdout is too small, say what you cannot detect. **Exercise 2 — legal says customer tickets cannot be used for training.** Redact and renegotiate if possible; otherwise use synthetic or licensed data plus a permitted real holdout. With no real holdout you cannot claim production validity; increase human evaluation and treat the synthetic share as a risk, and watch recursive generation if the only seed is model output.

**Exercise 3 — the only label source is in-product feedback.** Add a small random silent-user audit to estimate response bias; reweight; adjudicate before training; freeze a holdout; report rates with denominators and confidence intervals. A feedback-only eval is a biased instrument, not a cheap one. **Exercise 4 — an engineer accidentally fine-tuned on the test split.** Quarantine the run, rotate or rebuild the eval set, re-baseline, record the incident, add provenance and overlap checks to CI, and consider a canary manifest so copies are detectable. Never "fix" a contaminated test set by tuning around it.

**Negative result (hypothetical, illustrative numbers — not a measured benchmark):** add 1,735 validated synthetic tickets to 7,770 real training tickets. On the 1,665 real test, aggregate accuracy rises from 0.78 to 0.80, but recall on a 2%-prevalence rare-intent slice falls from 0.71 to 0.66. Diagnosis: the generator covered the four common templates well and produced almost no rare-intent or hard-negative examples, so the mixture shifted toward majority classes and displaced rare real patterns. Fix: target synthetic generation at the rare slice with real seeds and human verification, adjust the mixture or sample weights, and evaluate per slice. The lesson: synthetic data is a **mixture** decision; an aggregate gain can hide a rare-slice loss, and only a real holdout reveals it.

## Spoken Answer, Follow-Ups, and Red Flags

**Q: "Your support classifier is at 78% accuracy. What do you do next?"**

"I'd start by asking what decision this accuracy supports and which errors are expensive. Then I'd audit the data before the model: how labels were defined and produced, what agreement looks like per class, and whether there are blind gold items. I'd reconcile lineage from raw export to frozen splits, check duplicates, customer overlap, and contamination, and inspect error clusters by intent and language. If label noise or a taxonomy gap explains the errors, fix the rubric and re-label; if coverage is thin, use active learning with a randomized holdout and weak supervision. I'd report per-slice metrics with confidence intervals on a frozen test set, and use a random audit of silent users to check that the eval distribution matches production. Only then would I consider more data or model changes."

**Follow-ups:** How do you know the labels are right? Your feedback set says 20% failure but the audit says 5% — reconcile. An LLM can label 100,000 rows cheaply; why not just do that? How does a hard negative become label noise? What breaks if the test split was used for prompt tuning? When is synthetic data the wrong tool? How do you prove a RAG eval is not contaminated? **Red flags:** more data as the only remedy; feedback treated as ground truth; no adjudication; no per-class agreement; test-set tuning; synthetic data assumed private; provenance reduced to "we found it online"; Recall@K reported without a no-retrieval baseline; lineage that cannot reconcile row counts.

## Sources and Further Reading

Links and versions checked 24 December 2026. Research citations support the mechanism described; they are not benchmark guarantees.

- **Datasets, documentation, and rights:** [Datasheets for Datasets](https://arxiv.org/abs/1803.09010) (Gebru et al., 2018); [Data Statements for NLP](https://aclanthology.org/Q18-1041/) (Bender & Friedman, *TACL* 2018, DOI [10.1162/tacl_a_00041](https://doi.org/10.1162/tacl_a_00041)); [Data Cards](https://arxiv.org/abs/2204.01075) (Pushkarna et al., 2022); [Data Provenance Initiative](https://arxiv.org/abs/2310.16787) (Longpre et al., 2023); [Directive (EU) 2019/790, Art. 4](https://eur-lex.europa.eu/eli/dir/2019/790/oj) — text-and-data-mining exception and opt-out, where applicable.
- **Annotation and agreement:** [Cohen 1960](https://doi.org/10.1177/001316446002000104); [Dawid & Skene 1979](https://doi.org/10.2307/2346806) — latent annotator quality.
- **Active learning and weak supervision:** [A Survey of Deep Active Learning](https://arxiv.org/abs/2009.00236) (Ren et al.); [BatchBALD](https://arxiv.org/abs/1906.03671) (Kirsch et al., 2019); [Data Programming](https://arxiv.org/abs/1605.07723) (Ratner et al., 2016); [Snorkel](https://arxiv.org/abs/1711.10160) (Ratner et al., 2017); [Programmatic Weak Supervision survey](https://arxiv.org/abs/2202.05433) (Zhang et al., 2022).
- **Retrieval and hard negatives:** [Dense Passage Retrieval](https://arxiv.org/abs/2004.04906) (Karpukhin et al., 2020); [ANCE](https://arxiv.org/abs/2007.00808) (Xiong et al., 2021); [RocketQA](https://arxiv.org/abs/2010.08191) (Qu et al., 2021).
- **Contamination and leakage:** [Leakage and the Reproducibility Crisis in ML-based Science](https://arxiv.org/abs/2207.07048) (Kapoor & Narayanan, 2023); [Deduplicating Training Data Makes Language Models Better](https://arxiv.org/abs/2107.06499) (Lee et al., 2022); [GPT-3](https://arxiv.org/abs/2005.14165) (Brown et al., 2020) — n-gram overlap analysis; [Rethinking Benchmark and Contamination with Rephrased Samples](https://arxiv.org/abs/2311.04850) (Yang et al., 2023); [NLP Evaluation in trouble](https://arxiv.org/abs/2310.18018) (Sainz et al., 2023); [LiveBench](https://arxiv.org/abs/2406.19314) (White et al., 2024).
- **Synthetic data:** [Self-Instruct](https://arxiv.org/abs/2212.10560) (Wang et al., 2023); [Distilling Step-by-Step](https://arxiv.org/abs/2305.02301) (Hsieh et al., 2023); [WizardLM](https://arxiv.org/abs/2304.12244) (Xu et al., 2023); [AI models collapse when trained on recursively generated data](https://doi.org/10.1038/s41586-024-07566-y) (Shumailov et al., *Nature* 631, 2024).
