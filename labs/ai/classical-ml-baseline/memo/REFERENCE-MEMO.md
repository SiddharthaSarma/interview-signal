# Reference ship / do-not-ship memo — escalation-review triage (synthetic lab)

> **Decision: DO NOT SHIP as an automated action or with a fixed score cutoff.**
> Conditionally approve a **human-in-the-loop, capacity-controlled pilot** of the
> logistic-regression ranking, in shadow mode first, with the gates below.
>
> **Evidence base:** the frozen-protocol report (`expected/report.v1.json` /
> `expected/summary.txt`), reproduced with
> `node labs/ai/classical-ml-baseline/src/run-baseline.mjs`. All rows, labels,
> costs, and metrics are **synthetic**; this memo is a worked exercise in
> decision-writing, not a real deployment review. Leaky diagnostics
> (`run-leaky.mjs`) are invalid evidence and are cited only in the negative-case
> section.

## 1. What is being decided

Escalation-review triage: should a human escalation specialist look at a
support ticket before the normal queue? The operating constraint is **reviewer
capacity: 10% of tickets per window** (36 of 364 test tickets); reviewing every
ticket (364) or leaving the queue unranked is not feasible. Costs are
hypothetical and fixed in the protocol: **$6 per review**, **$45 per missed
escalation**; actual cost = `6*(TP+FP) + 45*FN`. Decision policy: predict
positive iff score ≥ cutoff, with the cutoff selected from **scores, expected
cost, and capacity only** (expected-cost cutoff `p > 6/45 = 13.33%` plus the
10% capacity cap). The validation split gives the pre-registered reference
cutoff; the test operating point re-derives the cut from the unlabeled test
scores using the same frozen rule. No test labels are used for fitting,
preprocessing, model selection, or thresholding.

## 2. Frozen protocol and evidence

- **Data (synthetic, seed 20261259, 1,261 dirty rows):** group/time cohorts
  (train days 0–27, validation 28–34, test 35–41; disjoint accounts and
  near-duplicate clusters), missing cells and sentinel tokens, imbalance, and
  near-duplicate copies. Train prevalence 8.4% (57/678), validation 11.0%
  (24/219), test 15.1% (55/364). Feature `channel=partner` appears only in test
  (52 rows).
- **Preprocessing:** fit on the 678 train rows only — medians, means/std,
  vocabularies (`26` features; explicit `__missing__` and `__unseen__`
  columns). Provenance/label fields (`account_id`, `received_day`,
  `near_dup_cluster`, `record_id`, `escalation`) are excluded.
- **Baselines:** trivial-constant (no-skill, PR-AUC = prevalence), seeded
  trivial-random-ranking, L2 logistic regression (26 features, deterministic
  full-batch GD, converged), GBDT-lite (60 depth-2 trees, pre-registered
  hyperparameters).
- **Selection:** GBDT-lite vs logistic regression by **validation PR-AUC**;
  the test split is not consulted. Logistic regression won: validation PR-AUC
  **0.359** vs GBDT-lite **0.273**; on test, **0.556** vs **0.487**.

### Headline test results at the capacity-controlled operating point

| Model | Val PR-AUC | Test PR-AUC | Flagged / capacity | Recall | Precision | F1 | Actual cost | Savings vs never-review |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| trivial-constant | 0.110 | 0.151 | 0 / 36 | 0.000 | 0.000 | 0.000 | $2,475 | $0 |
| trivial-random-ranking | 0.111 | 0.163 | 36 / 36 | 0.109 | 0.167 | 0.132 | $2,421 | $54 |
| **logistic-regression (selected)** | **0.359** | **0.556** | **36 / 36** | **0.418** | **0.639** | **0.505** | **$1,656** | **$819** |
| gbdt-lite | 0.273 | 0.487 | 36 / 36 | 0.309 | 0.472 | 0.374 | $1,926 | $549 |

- **Confusion matrix at the operating point (LR, test):** TP = 23, FP = 13,
  FN = 32, TN = 296 (n = 364). Recall 0.418, precision 0.639, F1 0.505.
- **Uncertainty (account-clustered bootstrap, B = 500, 42 test accounts,
  seed 20261259; reuses the frozen threshold, no refitting):**
  PR-AUC **0.404–0.686**; recall **0.242–0.609**; precision **0.500–0.823**;
  F1 0.345–0.635; cost **$1,039–$2,415**. Wilson intervals are narrower
  (recall 0.297–0.550; precision 0.476–0.775) and understate uncertainty
  because rows are correlated within accounts. The PR-AUC and recall intervals
  are wide: the model is materially better than no-skill, but its true
  next-cohort recall could be anywhere from roughly 1 in 4 to 3 in 5
  escalations at the 10% capacity cap.
- **Cost / capacity comparison:** operating cost **$1,656**; oracle
  perfect-ranking ceiling at the same 36-review budget **$1,071**; never-review
  $2,475; always-review $2,184 (**violates capacity** — 364 reviews). Savings
  vs never-review **$819**; vs always-review $528 (not capacity-feasible).
  The model captures 23 of the 36 positives an oracle could catch at this
  capacity; there is real room to improve ranking before scaling.
- **Calibration:** validation ECE **0.018** → test ECE **0.059**; test Brier
  0.100; test mean predicted 0.155 vs observed 15.1%. On test the mean
  prediction happens to land near prevalence, but the reliability table shows
  bin-level gaps (worst gaps up to ~0.14) and calibration is not stable across
  cohorts. Do not use the raw score as an expected-dollar value or a
  risk-acceptance probability without recalibration and monitoring.
- **Fixed validation cutoff is not deployable under drift:** the
  validation-selected cutoff **0.2143** flags **87 / 36** tickets on test
  (23.9% of the queue vs 9.9% capacity; over capacity by **51**). Its uncapped
  "cost" of $1,332 and recall 0.673 are attractive but infeasible — 87
  reviews were not staffed. The capacity-controlled top-36 cut (threshold
  0.3042) is the only capacity-feasible point.
- **Drift:** label prevalence **+6.7pp** (8.4% → 15.1%); score PSI(test vs
  validation) **0.646** (significant); feature PSI(test vs train) significant
  for channel (1.792; 52 unseen `partner` rows), prior tickets (1.323),
  latency (0.864), refund (0.695), links (0.691), account age (0.315);
  missing-rate drift up to +7.1pp (latency); calibration gap widened
  (ECE 0.018 → 0.059). Drift is strong and monotone by construction; real
  drift will be messier and may not move all features in one direction.
- **Error slices (n ≥ 25 and ≥ 5 positives; small slices flagged):**
  - rows with **missing `prior_tickets_30d`**: **0/5** positives caught
    (n = 38; 16% of all FNs);
  - rows with **two or more missing numeric fields**: **1/8** caught
    (n = 44; 22% of FNs); missing `refund_amount_usd`: 1/8;
  - **unseen `channel=partner`** (52 rows, 12 positives): **4/12** caught at
    high precision (0.80), 1 false positive; its calibration gap is +0.056;
  - **prior tickets 5+** (54 rows, 25 positives): recall 0.72 but calibration
    gap **+0.141** (under-predicted risk);
  - **account age < 100 days** (134 rows, 5 positives): recall 0.20;
  - FNs concentrate in `prior_tickets 3–4` (19 of 32 FNs) and account age
    100–400 (17 of 32); FPs concentrate in long-tenure accounts (13) and
    no-missing rows (13).
  The pattern is coherent: rows that are missing or carry an unseen category
  fall through the ranking, and the high-risk slice is under-scored. That is a
  data-capture and calibration problem before it is a model-architecture
  problem.

## 3. Negative results and what the numbers do not show

1. **GBDT-lite lost to logistic regression.** With pre-registered
   hyperparameters and 678 training rows, the depth-2 boosted trees did not beat
   the linear model on validation (0.273 vs 0.359) or test (0.487 vs 0.556), and
   cost more at the operating point ($1,926 vs $1,656). More model complexity
   was not the bottleneck here.
2. **The fixed validation cutoff over-ran capacity by 51 tickets** because test
   scores shifted upward. A fixed score cutoff is not a capacity policy under
   drift; the queue needs a per-window capacity cap and monitoring.
3. **Calibration degraded** (ECE 0.018 → 0.059) even though ranking remained
   useful (PR-AUC 0.556). Ranking and probability calibration are different
   properties; do not treat "the ranking works" as "the probabilities are
   right".
4. **Leakage inflates the wrong numbers.** On the same 184 group-holdout test
   rows (26 positives), a random row-level split raised test PR-AUC from 0.453
   to 0.493 for LR and from 0.401 to 0.561 for GBDT-lite (ROC-AUC 0.758→0.763
   / 0.749→0.803); 184/184 test rows shared an account with leaky training and
   140/184 shared a near-duplicate cluster. Adding a full-data account
   target-encoding feature pushed LR to 0.510 and GBDT to 0.627. These are
   invalid estimates, not improvements. A row-random split would have made the
   tree look much better than the linear model and hidden the drift that the
   frozen protocol exposes.
5. **All-row preprocessing was a protocol violation with a negligible measured
   effect here** (paired test PR-AUC moved by < 0.01 for either model, e.g.
   0.493 → 0.493 LR), and the test-tuned threshold improved reported test cost
   by only $12 ($1,656 → $1,644). Not everything invalid is dramatic; the
   reason to follow the protocol is that small, directionless effects can go
   the other way in the next dataset, and the defect is unmeasurable from the
   leaked numbers alone.
6. **Uncertainty is wide and the slice evidence is fragile.** 42 test accounts
   and 55 positives limit precision; several slices have 5–12 positives and
   should not drive hard product rules without a larger evaluation cohort.

## 4. Recommendation and gates

**Do not ship** automated action (auto-escalation, customer-visible handling,
or a fixed score cutoff) on this evidence. Approve a **conditional,
human-in-the-loop pilot** with the following gates:

1. **Capacity-controlled queue:** review the top ~10% of tickets per window
   using the frozen expected-cost rule; re-derive the cutoff from unlabeled
   window scores each day/period. Do not deploy the fixed 0.2143 cutoff.
   Alert if flagged volume exceeds the capacity cap or expected cost rises.
2. **Shadow mode first (2 weeks):** score in shadow, compare against the
   current manual triage on the same windows; measure recall/precision at the
   cap, reviewer override rate, and time-per-review before any queue change.
3. **Pilot success bar (pre-register):** at the 10% cap, recall ≥ 0.40 with
   precision ≥ 0.55 on at least two later cohorts, cost per window below the
   unaided baseline, and missed-escalation volume not worse than current
   triage; reviewer override rate and escalations handled are tracked.
4. **Monitoring:** weekly label prevalence, score PSI, feature PSI (channel,
   missingness, refund, latency), ECE and reliability table, and the slice
   table above. Trigger review when score PSI ≥ 0.25 or ECE ≥ 0.05 or a
   slice's recall falls below half the overall recall; recalibrate and
   re-evaluate before expanding. Track unseen categories and missing-rate
   spikes separately.
5. **Fix the data before scaling the model:** add explicit missingness
   handling and a fallback path for rows with missing prior-ticket/refund
   fields; decide how `partner` tickets should be routed (unseen channel is
   currently encoded as an all-zero/unseen indicator and under-ranked).
   Revisit whether the high-prior-tickets slice needs recalibration or
   different features.
6. **No automated adverse action; human review remains advisory**, with a
   reviewer override path. Add fairness/legal/privacy review for the ticket
   population before production use; this synthetic lab does not test it.
7. **Re-evaluation required:** a larger later-cohort holdout (≥ 2 cohorts,
   ≥ 100 positives) before widening beyond the pilot; retrain model selection
   and recalibrate on rolling windows; re-run the frozen protocol and leaky
   diagnostics on the new data.

**What would move this to ship:** stable calibration (ECE ≤ 0.03) and
capacity-feasible fixed or capacity-controlled operation across at least two
later cohorts; recall ≥ 0.50 at the 10% cap with precision ≥ 0.60; slice recall
gaps narrowed (especially missingness/unseen channel); costs and reviewer
time verified in the pilot; monitoring and rollback proven.

## 5. Residual limitations and assumptions

- **Synthetic data only.** The generator encodes strong monotone drift, 14%
  near-duplicate copies, 8–15% prevalence, and hypothetical costs. Absolute
  numbers (PR-AUC, costs, shrinkages) describe this generator and must not be
  quoted as real-world triage performance.
- **One frozen split**, not repeated time folds or cross-validation. The
  cluster bootstrap captures test-account sampling variation only; it does not
  include model-selection, threshold-selection, or drift-estimation variance.
- **Costs are hypothetical** ($6 review, $45 missed escalation) and the cost
  model omits false-positive harm beyond review time, reviewer heterogeneity,
  queue delay, and downstream customer impact. Changing costs or capacity moves
  the expected-cost cutoff and the entire recommendation.
- **Capacity is modeled as a per-window top-k count**; real scheduling,
  reviewer availability, and intra-day bursts are out of scope. The test
  operating point re-derives the cap from unlabeled test scores; in production
  that must be implemented and audited as a queue rule, not as a hidden
  test-time fit.
- **Two simple baselines with fixed hyperparameters**, no recalibration, no
  feature engineering, no cost-sensitive learning, no model refitting across
  time. GBDT-lite losing may reflect small n and untuned hyperparameters rather
  than a general claim about trees.
- **Slice sizes are small** (5–25 positives for several slices); no subgroup
  significance tests or multiple-comparison correction; missingness bands and
  fixed cutoffs are analyst choices. Slices with n < 25 or < 5 positives are
  flagged and excluded from rankings.
- **Drift is measured, not predicted.** PSI is a heuristic; no causal
  attribution, no forecast of future drift, and no guarantee that 10% capacity
  or $6/$45 costs remain valid.
- **No fairness, privacy, security, or legal analysis.** Ticket text, account
  identity, and protected attributes are not modeled; near-duplicate
  provenance is synthetic metadata, not a real duplicate detector.
- **No operational integration**: no queueing UI, reviewer workflow, feedback
  loop, rollback, or monitoring implementation is exercised; those are pilot
  gates, not lab evidence.

---

*Companion files:* `expected/report.v1.json` (full frozen evidence),
`expected/summary.txt`, `memo/MEMO-TEMPLATE.md` (blank exercise),
`expected/leaky-summary.txt` (invalid-evidence diagnostics), and the README's
rubric and required-evidence checklist.
