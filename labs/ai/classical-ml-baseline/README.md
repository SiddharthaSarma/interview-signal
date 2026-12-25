# Classical ML Baseline and Decision Lab (LP-01)

A reproducible, dependency-free classical-ML lab that takes a **dirty synthetic
tabular dataset** (group/time cohorts, missing values, imbalance, near-duplicate
copies, drift, unseen categories) from raw rows to a **ship / do-not-ship
recommendation**: frozen eval protocol → leakage-safe preprocessing → trivial
and learned baselines → confusion/PR/calibration metrics → capacity-and-cost
threshold policy → slices and drift → ship/no-ship memo, plus deliberately
leaky/broken variants to diagnose.

- **Lab ID:** `classical-ml-baseline` (registered lab for LP-01)
- **Runtime:** Node.js v22.22.1 (tested here), ESM `.mjs`, built-ins only (`node:test`, `node:assert/strict`, `node:fs`, `node:child_process`)
- **Dependencies:** none — no `npm install`, no pandas/scikit-learn, no Python, no network, no GPU, no model calls. Python 3.14 exists in the environment but is **not used**; the repeatable baseline is pure Node.
- **Status:** deterministic teaching reference, **not** a production model or a
  production benchmark. **All rows, labels, costs, and metrics are synthetic.**
  See [Residual limitations and assumptions](#residual-limitations-and-assumptions).

---

## Purpose

Interview candidates often say "we trained logistic regression / XGBoost and got
0.85 AUC". This lab makes the judgment behind such a sentence inspectable:

1. **Dirty data, honest split.** A generated-but-committed synthetic ticket
   dataset with account-level repeat tickets, time cohorts, missing cells and
   sentinel tokens, 8–15% positives, near-duplicate copies, and a category that
   appears only in the latest cohort. A frozen protocol holds accounts,
   near-duplicate clusters, and time cohorts out of training.
2. **Leakage-safe preprocessing.** Medians, scalers, and category vocabularies
   fit on the 678 training rows only; `account_id`, `received_day`,
   `near_dup_cluster`, `record_id`, and `escalation` never become features.
3. **Trivial vs learned baselines.** No-skill constant and seeded random
   ranking, L2 logistic regression (deterministic full-batch gradient descent),
   and a small gradient-boosted tree ensemble (`gbdt-lite`) implemented from
   scratch in dependency-free JavaScript.
4. **Metrics that fit imbalance.** Confusion matrix, precision/recall/F1,
   step-wise PR-AUC, ROC-AUC, Brier, ECE, and a reliability table; test
   uncertainty via account-clustered bootstrap (and Wilson intervals for
   comparison).
5. **A decision policy you can defend.** A $6-review / $45-missed-escalation
   cost model plus a 10% reviewer-capacity cap; a capacity-controlled top-k
   operating point; an oracle ceiling; and a drift diagnostic showing what
   happens if you instead deploy a fixed validation cutoff.
6. **Slices and drift.** Fixed-band error slices at the operating point, an
   error-slice summary, and PSI/missing-rate/label/score/calibration drift.
7. **A negative artifact and negative results.** A deliberately leaky/broken
   variant (`src/broken.mjs`, `run-leaky.mjs`) that reproduces account and
   near-duplicate overlap, all-row preprocessing leakage, full-data target
   encoding, and test-tuned thresholds — and evidence that some of these defects
   are subtle, not always dramatic.
8. **A ship/no-ship memo exercise** with a reference memo, template, rubric,
   required evidence, and time budget.

The goal is not to memorize the numbers. It is to be able to defend a decision
end-to-end: what the held-out estimate means, where it is uncertain, what the
capacity/cost tradeoff actually buys, which slices are weak, how drift breaks
fixed cutoffs, and which numbers would be invalid if the split or preprocessing
were wrong.

---

## Target role and level

| Dimension | Fit |
|---|---|
| **Roles** | ML engineer, applied scientist, data scientist, AI product engineer, or backend/full-stack + AI candidate preparing for an applied-ML or ML-system-design round |
| **Level** | Mid-level (2–5 years) for the end-to-end lab; senior/staff stretch for the ship/no-ship memo and monitoring gates. The from-scratch models are deliberately simple so the modeling is not the barrier. |
| **Prerequisites** | Basic probability and classification metrics (confusion matrix, precision/recall, PR-AUC intuition); logistic regression and decision trees at a conceptual level; comfort reading JavaScript/Node ESM; basic statistics (bootstrap, calibration, PSI). No Node test-runner experience needed; no ML library required. |
| **Not required** | NumPy/pandas/scikit-learn/XGBoost, deep learning, GPU, hosted models, internet access, or advanced calculus. |

If you cannot yet explain why a random row split leaks repeat accounts and
near-duplicates, why a fixed cutoff can violate reviewer capacity under drift,
or why PR-AUC and calibration answer different questions, start with the
protocol and metrics sections below, run the baseline, and return to the memo.

---

## Time budget

| Activity | Guided estimate |
|---|---|
| Read this README, protocol fixture, and `memo/REFERENCE-MEMO.md` | 20–25 min |
| Run the suite and the baseline/leaky CLI; inspect summaries and JSON | 10–15 min |
| Trace preprocessing, baselines, threshold selection, and metrics in `src/` | 30–40 min |
| Diagnose the leaky variants with `tests/broken.test.mjs` and `run-leaky.mjs` | 25–35 min |
| Work the slices + drift evidence and write the error-slice memo | 25–35 min |
| Write the ship/do-not-ship memo (template provided) and self-grade | 25–40 min |
| Add one new test or slice/drift extension of your own | 15–25 min |
| **Total (self-study)** | **2.5–4 hours** |

The test suite takes roughly **15–25 seconds** on a laptop (mostly the
full-pipeline runs and the CLI subprocess checks); the baseline CLI takes about
**1–2 seconds**, and the leaky CLI about **2–3 seconds** (it trains additional
models on leaky splits). A timed interview drill should use the protocol/memo
concepts and the summary table, not the full suite.

---

## Exact run commands and expected results

Run from the repository root (Node v22.22.1 was used; Node 20+ likely works but
is not what this lab was validated on):

```bash
node --version
# v22.22.1

node --test labs/ai/classical-ml-baseline/tests/*.test.mjs
```

Or from inside the lab directory:

```bash
cd labs/ai/classical-ml-baseline
node --test
# equivalent explicit glob: node --test tests/*.test.mjs
```

**Expected result:** all **92** tests pass, no skipped/todo tests, in roughly
15–25 seconds. The TAP summary includes:

```text
1..92
# tests 92
# suites 0
# pass 92
# fail 0
# cancelled 0
# skipped 0
# todo 0
```

Suite breakdown:

| Suite | Tests | What it proves |
|---|---:|---|
| `tests/data.test.mjs` | 12 | generator determinism and fixture equality; synthetic labels; cohort/account/near-dup structure; dirty tokens; cleaning rules and rejections |
| `tests/split.test.mjs` | 11 | frozen windows; account/cluster integrity; leakage detection and exact overlap counts; protocol pins; stale-text guard |
| `tests/preprocess.test.mjs` | 10 | hand-computed medians/scalers/vocabularies; missing/unseen encoding; train-only fit invariance; forbidden-feature audit |
| `tests/metrics.test.mjs` | 8 | confusion matrix, P/R/F1 zero denominators, AP/ROC hand cases and ties, Brier/ECE bins, Wilson, quantiles |
| `tests/threshold.test.mjs` | 8 | expected-cost cutoff, capacity floors, tie/boundary behavior, reference policies, oracle, actual vs expected cost |
| `tests/models.test.mjs` | 8 | stable numerics; LR recovery/L2/determinism/divergence; GBDT nonlinear AND, stumps, structure, validation |
| `tests/evaluate.test.mjs` | 4 | hand-computed operating point, calibration, cluster bootstrap determinism, Wilson, degenerate resamples |
| `tests/drift-slices.test.mjs` | 9 | PSI hand values, quantile bins, label/feature/score drift, slice confusion and ranking rules |
| `tests/run.test.mjs` | 13 | pinned expected report/summary, CLI commands, invariants, no-test-label-leak perturbation, bootstrap, drift, slices |
| `tests/broken.test.mjs` | 9 | invalid-evidence labelling, overlap counts, paired leakage inflation, preprocessing leak, target encoding, test-tuned optimism |
| **Total** | **92** | |

Any failing test is a real failure of the stated contract; do not weaken a test
to make it pass. If you intentionally change a contract or model, regenerate the
expected files (below) and update the suite counts and README numbers.

### Baseline run (frozen protocol only — valid evidence)

```bash
node labs/ai/classical-ml-baseline/src/run-baseline.mjs
```

Expected output (pinned in `expected/summary.txt`; `--json` prints the full
report pinned in `expected/report.v1.json`):

```text
classical-ml-baseline | frozen-eval-v1 | SYNTHETIC DATA — not a production benchmark

rows: 1261 | train=678 validation=219 test=364
prevalence: train=8.4% validation=11.0% test=15.1%
accounts: train=80 validation=26 test=42 | near-dup clusters kept whole: yes
missing cells: 304 null numeric, 26 -1 sentinels, 249 numeric token cells, 152 numeric-as-string, 155 categorical case/space variants
features: 26 (train fit only; test channel=partner unseen rows: 52)

baselines (validation-selected cutoff reference; test operating point = capacity-controlled top-k from unlabeled test scores):
model                     val_pr_auc  test_pr_auc  flagged/cap  test_thr  recall  precision  f1     cost_usd  savings_vs_never
trivial-constant          0.110       0.151        0/36         1.0841    0.000   0.000      0.000  2475.00   0.00
trivial-random-ranking    0.111       0.163        36/36        0.9161    0.109   0.167      0.132  2421.00   54.00
logistic-regression       0.359       0.556        36/36        0.3042    0.418   0.639      0.505  1656.00   819.00
gbdt-lite                 0.273       0.487        36/36        0.3134    0.309   0.472      0.374  1926.00   549.00

selected model: logistic-regression (highest validation PR-AUC; test PR-AUC=0.556)
operating point (capacity-controlled; no test labels): threshold=0.3042; flagged=36/36 capacity; expected-cost cutoff p>0.1333
validation reference: threshold=0.2143 flags=21/21; expected cost $846.27 vs never-review $982.02; unconstrained expected-cost optimum would flag 63 (capacity binds: true)
test confusion @ operating point: TP=23 FP=13 FN=32 TN=296 | precision=0.639 recall=0.418 f1=0.505
test uncertainty (account-cluster bootstrap, B=500, groups=42): PR-AUC 0.404..0.686; recall 0.242..0.609; precision 0.500..0.823; cost $1039.28..$2415.15
cost: operating $1656.00 | oracle@capacity $1071.00 | never-review $2475.00 | always-review $2184.00 (flags all 364 rows; violates capacity)
  savings vs never-review $819.00; vs always-review $528.00 (not capacity-feasible)
fixed validation cutoff drift check: threshold=0.2143 flags 87/36 on test (OVER capacity by 51: 23.9% of test rows vs 9.9% capacity; uncapped cost $1332.00, recall=0.673, precision=0.425; not deployable as-is)
calibration: validation ECE=0.018 vs test ECE=0.059 | test Brier=0.100 | test mean predicted=0.155 vs observed=0.151

drift: label +6.7pp (train->test); score PSI(test vs validation)=0.646 (significant); max feature PSI=1.792 on channel (significant)
  - label prevalence shifted +6.7pp from train to test (8.4% -> 15.1%)
  - feature channel PSI(test vs train)=1.792 (significant); unseen category rows in test: 52
  - feature prior_tickets_30d PSI(test vs train)=1.323 (significant)
  - feature avg_response_latency_min PSI(test vs train)=0.864 (significant)
  - feature refund_amount_usd PSI(test vs train)=0.695 (significant)
  - feature links_in_message PSI(test vs train)=0.691 (significant)
  - feature account_age_days PSI(test vs train)=0.315 (significant)
  - feature sentiment_score PSI(test vs train)=0.229 (moderate)
  - feature message_length_chars PSI(test vs train)=0.137 (moderate)
  - missing rate avg_response_latency_min shifted +7.1pp (test vs train)
  - missing rate channel shifted +3.6pp (test vs train)
  - missing rate refund_amount_usd shifted +3.3pp (test vs train)
  - score PSI(test vs validation)=0.646 (significant)
  - calibration gap widened: ECE 0.018 on validation -> 0.059 on test; mean predicted 0.155 vs observed 0.151

slices (n>=25; small slices excluded): lowest recall prior_tickets_band=missing (5/5 missed, recall=0.000, n=38)
  largest calibration gap: prior_tickets_band=high (5+) (+0.141, n=54)
  unseen channel=partner: n=52, positives=12, tp=4, fn=8, fp=1, recall=0.333, precision=0.800
  false negatives: 32 of 55 positives missed; false positives: 13

Reminder: leaky/broken diagnostics live in run-leaky.mjs and are NOT valid evidence.
Reference memo (do-not-ship-automation / pilot recommendation): memo/REFERENCE-MEMO.md
```

### Leaky / broken diagnostics (INVALID evidence — diagnosis exercise only)

```bash
node labs/ai/classical-ml-baseline/src/run-leaky.mjs
```

Expected output (pinned in `expected/leaky-summary.txt`; `--json` prints
`expected/leaky-report.v1.json`):

```text
classical-ml-baseline | leaky/broken diagnostics | INVALID EVIDENCE — do NOT cite as model performance
SYNTHETIC DATA. These variants reproduce common evaluation mistakes; the frozen-protocol report is the only valid evidence for the next-cohort decision.

split integrity (accounts / near-duplicate clusters crossing splits; test rows sharing a train account / train cluster):
  frozen:              accounts=0 clusters=0  testRows(account/cluster)=0/0  [678/219/364]
  group-random honest: accounts=0 clusters=0  testRows(account/cluster)=0/0  [885/192/184]  whole accounts; time cohorts mixed
  leaky own split:     accounts=141 clusters=85  testRows(account/cluster)=190/41  [882/189/190]  row-random split; its own test rows
  leaky train vs common test: testRows(account/cluster)=184/140 of 184  (train=882, val=189, same group-holdout test)

preprocessing fit: frozen on 678 train rows vs leaky on 1261 all rows; channel vocab frozen=[chat, email, phone, web] vs leaky all-row=[chat, email, partner, phone, web]
median shift from all-row fitting: 6 numeric field(s) differ; refund_amount_usd 16.26 -> 19.09
full-data account target encoding: feature=account_target_rate__leaky_full_data; rows whose own label enters feature=1261/1261; smoothing=1

paired comparison on the SAME 184 group-holdout test rows (26 positives, prevalence 14.1%, 21 accounts; training sets ~equal size):
variant                     LR_pr_auc  LR_roc_auc  GBDT_pr_auc  GBDT_roc_auc   evidence
group-random-split          0.453      0.758       0.401        0.749         honest random-population comparator (accounts whole)
leaky-row-split-trainprep   0.493      0.763       0.561        0.803         INVALID: split leak only (row-random train)
leaky-random-split          0.493      0.763       0.563        0.805         INVALID: split leak + all-row preprocess
leaky-target-encoding       0.510      0.770       0.627        0.894         INVALID: + full-data label leak
  deltas vs group-random honest (PR-AUC LR / GBDT):
    leaky-row-split-trainprep   +0.040 / +0.160
    leaky-random-split          +0.041 / +0.162
    leaky-target-encoding       +0.057 / +0.226

non-paired reference point (different, later-cohort test set; NOT comparable to the paired rows):
  frozen-protocol (next-cohort; valid): test rows=364, positives=55, prevalence=15.1%; LR PR-AUC=0.556, ROC=0.846; GBDT PR-AUC=0.487, ROC=0.805

test-tuned threshold (frozen model=logistic-regression): capacity-controlled operating threshold=0.3042 flags=36/36 cost=$1656.00; test-label-tuned threshold=0.3096 flags=34/36 cost=$1644.00 (test optimism $12.00); validation cutoff=0.2143

diagnoses:
  - Row-random split: 141 of 148 accounts span multiple splits and 85 near-duplicate clusters cross splits; in its own test set, 41 of 190 rows share a near-duplicate cluster with a training row and 190 share an account. When the leaky training set is scored on the common group-holdout test rows, 184/184 test rows have another row from the same account in the leaky training set and 140/184 share a near-duplicate cluster. Frozen: 0/0; group-random honest: 0/0 (accounts/clusters crossing: frozen 0/0, group-random 0/0).
  - Paired leakage inflation on the SAME 184 test rows (26 positives, prevalence 14.1%; training sets 885 honest vs 882 leaky): LR PR-AUC honest=0.453; row split train-only preprocess=0.493 (+0.040); row split + all-row preprocess=0.493 (+0.041); target encoding=0.510 (+0.057). GBDT PR-AUC honest=0.401; row split train-only preprocess=0.561 (+0.160); row split + all-row preprocess=0.563 (+0.162); target encoding=0.627 (+0.226). ROC-AUC (honest -> row-split-only -> target-encoding): LR 0.758 -> 0.763 -> 0.770; GBDT 0.749 -> 0.803 -> 0.894.
  - All-row preprocessing: imputers/scalers/vocabularies fit on 1261 rows instead of 678 training rows; 6 numeric median(s) changed (e.g. refund_amount_usd 16.26 -> 19.09); channel vocabularies: frozen [chat, email, phone, web], group-random train [chat, email, partner, phone, web], row-split train-only [chat, email, partner, phone, web], all-row [chat, email, partner, phone, web]. Effect on paired test PR-AUC: LR 0.493 -> 0.493, GBDT 0.561 -> 0.563. Negative result: fitting on all rows changed medians/vocabularies but did not visibly inflate test PR-AUC here; evaluation-statistic leakage is a protocol violation even when its effect is small, and a lack of visible harm is not permission to fit on test.
  - Full-data account target encoding: every row's own label enters its account feature (1261 rows; 148 accounts; smoothing=1); accounts are shared across splits, so the feature memorises outcomes. Paired test PR-AUC: LR 0.493 -> 0.510 (+0.016), GBDT 0.563 -> 0.627 (+0.064); ROC-AUC LR 0.763 -> 0.770, GBDT 0.805 -> 0.894. A leaking feature can inflate metrics for the wrong reason, and the estimate is invalid regardless of the direction of the change.
  - Test-tuned threshold: choosing the cut on the labelled test split moves it from 0.3042 (capacity-controlled) to 0.3096 (flags 34/36) and lowers reported test cost from $1656.00 to $1644.00 (optimism $12.00); the frozen rule never uses test labels.
  - Group-random-split caveat: it keeps accounts and near-duplicate clusters whole, but train and test both mix all time cohorts (days 0-41); its result (LR PR-AUC=0.453, GBDT=0.401; prevalence 14.1%) estimates a random-population split only. It is NOT comparable to the frozen next-cohort test (LR=0.556, GBDT=0.487; prevalence 15.1%, a harder later cohort) and is not a valid substitute for the time-based protocol.
  - Near-duplicate copies and account-level latent risk are by construction; the frozen protocol keeps each near-duplicate cluster and account in exactly one split. A learner who only runs a random row split gets an inflated random-population estimate (especially for the tree: GBDT PR-AUC +0.162) and never confronts the next-cohort drift that the frozen protocol exposes.

Use this output for the negative-case diagnosis exercise only. The memo must cite the frozen-protocol report.
```

**Do not cite the leaky variants as model performance.** They exist to make
leakage and threshold-selection defects reproducible. The baseline CLI's
summary explicitly marks the frozen report as the only valid evidence.

### Maintenance commands (not needed for normal study)

```bash
# Regenerate the committed synthetic fixture from src/dataset.mjs (intentional generator change only)
node labs/ai/classical-ml-baseline/src/build-dataset-fixture.mjs

# Regenerate pinned expected outputs after an intentional protocol/model change
node labs/ai/classical-ml-baseline/src/run-baseline.mjs --write-expected
node labs/ai/classical-ml-baseline/src/run-leaky.mjs --write-expected
```

`--write-expected` rewrites the checked-in expected files; the test suite then
compares the live run against them. Never use it to make a failing test pass
without understanding the contract change; update README and memo numbers too.
`data.test.mjs` checks that the generator still reproduces
`fixtures/dataset.synthetic.v1.json` exactly.

---

## Files map

| Path | Role |
|---|---|
| `src/rng.mjs` | 32-bit `mulberry32`, Box-Muller normals, Fisher-Yates shuffle (not cryptographic; determinism only) |
| `src/dataset.mjs` | deterministic synthetic dirty-data generator + cohort/field constants (seed 20261259) |
| `fixtures/dataset.synthetic.v1.json` | committed 1,261-row dirty fixture (`meta.synthetic: true`; provenance metadata) |
| `src/build-dataset-fixture.mjs` | maintenance script regenerating the fixture |
| `fixtures/eval-protocol.v1.json` | frozen protocol: split windows, excluded fields, cost/capacity/threshold rules, model selection, bootstrap, calibration, drift, leaky config |
| `src/clean.mjs` | fixed domain cleaning rules for dirty numeric/categorical cells; rejections |
| `src/split.mjs` | frozen day-window split + account/cluster integrity checks, stats, overlap report |
| `src/preprocess.mjs` | train-only imputers/scalers/vocabularies; missing/unseen encoding; audit |
| `src/models/logistic.mjs` | dependency-free L2 logistic regression (full-batch GD, convergence diagnostics) |
| `src/models/gbdt.mjs` | dependency-free gradient-boosted regression trees (XGBoost-style leaf values, depth ≤ 2) |
| `src/numeric.mjs` | stable sigmoid, logit, log loss, clamp |
| `src/metrics.mjs` | confusion matrix, P/R/F1, AP, ROC-AUC, Brier, ECE/calibration table, Wilson, quantile |
| `src/threshold.mjs` | expected-cost cutoff, capacity, expected/actual cost, threshold selection, oracle ceiling |
| `src/evaluate.mjs` | fixed operating-point evaluation + account-clustered bootstrap + Wilson |
| `src/slices.mjs` | fixed-band slices, error-slice summary, unseen-channel slice, small-sample rules |
| `src/drift.mjs` | PSI, label/feature/score/calibration drift, flags |
| `src/pipeline.mjs` | `runFrozenProtocol` (single source of truth) + `formatSummary` |
| `src/run-baseline.mjs` | CLI for the frozen protocol (`--json`, `--write-expected`) |
| `src/broken.mjs` | deliberately leaky/broken variants + paired honest comparison + `formatLeakySummary` |
| `src/run-leaky.mjs` | CLI for leaky diagnostics (`--json`, `--write-expected`) |
| `expected/report.v1.json` | pinned full frozen report (106 KB) |
| `expected/summary.txt` | pinned human summary printed by `run-baseline.mjs` |
| `expected/leaky-report.v1.json` | pinned full leaky diagnostics (invalid evidence) |
| `expected/leaky-summary.txt` | pinned leaky summary |
| `memo/MEMO-TEMPLATE.md` | blank ship/no-ship memo template for learners |
| `memo/ERROR-SLICE-MEMO.md` | reference error-slice memo (10–15 line exercise; slice table + data-fix priorities) |
| `memo/REFERENCE-MEMO.md` | completed reference memo with recommendation, gates, and limitations |
| `tests/helpers.mjs` | shared fixture loading and tiny row factories (not a test file) |
| `tests/*.test.mjs` | 92 `node:test` assertions (see table above) |

---

## The dataset: what is dirty and why

`fixtures/dataset.synthetic.v1.json` is generated by `src/dataset.mjs` and
committed so learners can inspect actual rows. **Synthetic metadata** at the top
states it is synthetic; the `near_dup_cluster` column is synthetic provenance
used for duplicate-integrity audits and is never a feature. The generator's
hidden "true" values are not stored; labels were sampled from latent features and
then dirtiness was applied. Regenerating with the same seed reproduces the
fixture byte-for-byte at the row level (`tests/data.test.mjs`).

| Cohort | Accounts | Days | Rows | Positives (escalation) | Prevalence | Purpose |
|---|---:|---|---:|---:|---:|---|
| train | 80 (`A-001..A-080`) | 0–27 | 678 | 57 | 8.4% | fit preprocessing + models |
| validation | 26 (`A-081..A-106`) | 28–34 | 219 | 24 | 11.0% | model selection + reference cutoff |
| test | 42 (`A-107..A-148`) | 35–41 | 364 | 55 | 15.1% | held-out evaluation (untouched by selection) |

Dirty properties, by construction and counted in the report:

- **Group dependency:** 148 accounts submit 6–9+ tickets each; an account-level
  latent risk/activity factor affects features and label. Rows within an account
  are correlated, which is why the split is account-level and uncertainty is
  clustered by `account_id`.
- **Time dependency / drift:** later cohorts are newer accounts with more prior
  tickets, slower responses, larger refunds, more negative sentiment, more
  `partner` channel traffic, and higher escalation prevalence. The test cohort
  contains the `partner` channel (52 rows), unseen in train and validation.
- **Missing values and dirty encodings:** 304 null numeric cells, 26 `-1`
  refund sentinels, 249 numeric missing-token cells (`"NA"`, `"unknown"`, `""`),
  152 numeric values encoded as strings (e.g. `"26.37"`), 155 categorical
  case/whitespace variants (`"Email"`, `" chat "`, `"PRO"`), plus null/`unknown`
  categoricals and 63 null categorical cells. Cleaning rules are fixed in
  `src/clean.mjs`; unknown categories and invalid numerics are errors, not
  silently dropped rows.
- **Imbalance:** 8–15% positives; accuracy is misleading (always-negative scores
  ~85–92% accuracy with zero recall). The report includes accuracy for
  completeness, but the decision uses precision/recall/F1/PR-AUC and cost.
- **Near-duplicates:** 162 duplicate clusters (324 rows) across the splits, each
  a base row plus a copy in the same account/cohort with perturbed latency,
  refund, and sentiment and the same label; 12.8% of rows are copies. The
  frozen split keeps every cluster whole; a random row split scatters them.
- **Dirty numeric sentinel rules:** `-1` is a missing sentinel only for
  non-negative fields; `sentiment_score` may legitimately be `-1`. (See
  `tests/data.test.mjs` and `tests/preprocess.test.mjs`.)

Columns: `record_id`, `account_id`, `received_day`, `channel`, `plan_tier`,
`prior_tickets_30d`, `account_age_days`, `avg_response_latency_min`,
`refund_amount_usd`, `links_in_message`, `sentiment_score`,
`message_length_chars`, `escalation` (label), `near_dup_cluster` (provenance).
**Excluded from features:** `record_id`, `account_id`, `received_day`,
`near_dup_cluster`, `escalation` (reasons in the protocol fixture).

---

## The frozen evaluation protocol (`fixtures/eval-protocol.v1.json`)

Pre-registered before looking at test results. Do not tune thresholds, model
selection, or preprocessing on the test split.

1. **Split by day window only** — train 0–27, validation 28–34, test 35–41.
   `freezeSplit` additionally **throws** if any account or any near-duplicate
   cluster occurs in more than one split; it never silently drops rows. Frozen
   report integrity: 0 accounts crossing, 0 clusters crossing, 0 test rows
   sharing a train account/cluster.
2. **Leakage-safe preprocessing** — fit on train only: median imputation,
   train mean/population-std standardization, train category vocabularies with
   explicit `__missing__` and `__unseen__` one-hot columns, plus a missing
   indicator per numeric field. `partner` in test maps to
   `channel=__unseen__`; no per-category column is invented for it. 26 features
   (7 numeric + 7 missing indicators + 6 channel + 6 plan columns).
3. **Models (fit on train only):**
   - `trivial-constant`: every row gets train prevalence as score; expected-cost
     rule chooses the no-review threshold (flags 0); PR-AUC = prevalence.
   - `trivial-random-ranking`: seeded deterministic uniform priorities in
     `[0,1)` (seed 20261260); because random priorities are not calibrated
     probabilities the expected-cost rule wants to flag everything, so capacity
     selects the top-36 slice — a no-skill ranker at capacity.
   - `logistic-regression`: L2 (`0.05`), full-batch GD (lr `0.5`, 5000 max
     iterations, tolerance `1e-7`, zero init); converged; 26 weights + bias.
   - `gbdt-lite`: 60 rounds, lr `0.08`, max depth 2, min child 8 rows, L2 leaf
     `2.0`, exhaustive split search; pre-registered, not tuned on validation or
     test. 60 trees, 180 nodes, 120 leaves.
   - Hyperparameters are pinned in the protocol fixture and read by the pipeline.
4. **Metrics:** binary confusion matrix at the operating point; precision,
   recall, F1, specificity, accuracy; **step-wise average precision** (sklearn
   `average_precision_score`-style with grouped score ties; constant score →
   prevalence; zero positives → 0); rank-based ROC-AUC with average ranks (null
   if one class absent); Brier; 10-bin equal-width calibration table and ECE;
   Wilson 95% intervals for precision/recall (sanity check only).
5. **Uncertainty:** account-clustered bootstrap, B = 500, seed 20261259:
   resample the 42 test accounts with replacement (all rows of an account travel
   together), reuse the frozen threshold and costs, refit nothing; 95% percentile
   intervals for PR-AUC, precision, recall, F1, Brier, ECE, cost. Degenerate
   resamples (no positives or no negatives) are counted and handled with the
   zero-denominator rules. Wilson intervals are reported alongside and are
   narrower; prefer the cluster intervals for the decision.
6. **Decision policy (cost + capacity):**
   - predict positive iff score ≥ threshold;
   - cost = `$6 * (TP + FP) + $45 * FN`;
   - **expected cost** under the model's own scores =
     `6 * flagged + 45 * Σ(score of unflagged rows)`; flagging a row is
     expected-cost reducing iff `p > 6/45 = 13.33%`;
   - **capacity** = `max(1, floor(0.10 * n))` → 21 on validation, 36 on test;
   - **threshold selection from scores only (no labels):** minimize expected
     cost subject to flagged ≤ capacity; ties prefer the higher threshold.
     Candidate cutoffs are unique scores plus one above the maximum; scores
     exactly equal to the cutoff are flagged together (a tie group larger than
     remaining capacity is skipped rather than split arbitrarily).
   - **Model selection:** highest validation PR-AUC among learned models; ties
     prefer logistic-regression. The test split is not consulted.
7. **Validation reference vs capacity-controlled test operating point:** the
   validation split yields the reference cutoff (0.2143 for LR; flags 21/21,
   expected cost $846.27 vs never-review $982.02, unconstrained expected-cost
   optimum would flag 63 → capacity binds). Because the frozen rule is
   score-only, the **test operating point** applies the same expected-cost +
   capacity rule to the **unlabeled test scores**: cutoff 0.3042, flags 36/36.
   Separately, the **fixed validation cutoff applied unchanged to test** is
   reported as a drift diagnostic — it flags 87/36 (over capacity by 51) and is
   **not** the deployable point. No test labels are used to pick either cutoff;
   the no-test-leak test flips every test label and confirms preprocessing,
   training, model selection, both threshold selections, and flagged counts are
   unchanged while test metrics/slices/drift move.
8. **Drift:** label prevalence shift; missing-rate shifts; numeric PSI using
   train equal-frequency (quintile) bins with deduplicated edges and explicit
   below/above tail handling; categorical PSI over train categories plus
   `__missing__`/`__unseen__`; score PSI using validation-quantile bins
   (validation is the out-of-sample threshold-selection reference; train scores
   are in-sample and not used); validation vs test ECE/mean predicted/observed.
   PSI heuristic labels: ≥ 0.10 moderate, ≥ 0.25 significant — not a hypothesis
   test.
9. **Slices:** fixed bands (channel, plan tier, refund <15/15–30/≥30, account
   age <100/100–400/>400, prior tickets 0–2/3–4/5+, count of missing numeric
   fields none/one/two_plus), all with explicit `missing` bands. Slices with
   n < 25 are flagged `smallSample`; slices with fewer than 5 positives are
   excluded from recall/calibration/FN/FP rankings. Zero-denominator rates are
   0 and are not used to rank tiny slices.
10. **Rounding:** report numbers are rounded to 6 decimals for display; decisions,
    costs, and metrics are computed on full-precision values. Unrounded
    thresholds/scores are not in the report.

### Metric and policy caveats worth saying out loud

- **PR-AUC vs calibration:** PR-AUC measures ranking; ECE/Brier measure whether
  the probabilities are trustworthy. Under drift the ranking can stay useful
  while calibration degrades (ECE 0.018 → 0.059 here).
- **Expected-cost cutoff:** with review cost per flagged row and missed cost per
  missed positive, flag iff `p > reviewCost/missedCost = 13.33%`; this is
  different from `reviewCost/(reviewCost+missedCost)` (which would apply if the
  false-positive cost were in addition to the review). The cost formula and the
  expected-cost formula are both in the protocol fixture and tests.
- **Capacity-controlled vs fixed cutoff:** a fixed cutoff is a score rule; a
  capacity cap is a staffing rule. Applying a validation cutoff unchanged under
  drift is not guaranteed to respect capacity (here it over-ran 2.4×).
- **Tie handling at the cutoff:** scores equal to the threshold are all flagged;
  if a tie group would exceed capacity, the candidate is skipped. Constant
  scores can therefore under-use capacity (documented/tested; continuous model
  scores rarely tie).
- **Costs are not harm.** False positives are charged only reviewer time; missed
  escalations are a flat $45; real false-positive harm, queue delay, and
  reviewer heterogeneity would change the cutoff and the recommendation.

---

## Reading the baseline results

The pinned summary above is the quick read; the full report contains per-baseline
training details, validation evaluation, threshold-selection candidate tables
(not in the report; available from `selectThreshold` for diagnostics),
calibration rows, coefficients, slices, and drift features.

- **No-skill baselines are real baselines.** `trivial-constant` saves nothing and
  has recall 0 at capacity; `trivial-random-ranking` spends the full 36-review
  capacity for recall 0.109 and precision 0.167 (cost $2,421 vs $2,475
  never-review), i.e. almost no benefit over not reviewing. Any learned model
  must beat these on cost/recall and PR-AUC at the same capacity.
- **Logistic regression wins this round.** Validation PR-AUC 0.359 vs 0.273 for
  GBDT-lite; test PR-AUC 0.556 (CI 0.404–0.686) vs 0.487. At the operating point
  LR flags 36/36 with TP 23, FP 13, FN 32, TN 296: recall 0.418, precision
  0.639, F1 0.505, cost $1,656 (saves $819 vs never-review; $528 vs
  always-review, which violates capacity). The oracle ceiling at the same 36
  reviews is $1,071 / recall 0.655 — ranking quality, not capacity alone, is the
  gap.
- **GBDT-lite underperforms (negative result).** Fixed hyperparameters, 678
  training rows, and only 24 validation positives are not a friendly regime for
  60 depth-2 trees; it flags 36/36 at lower recall (0.309) and precision (0.472),
  cost $1,926. Do not conclude "trees are bad"; conclude "the simpler model
  generalized better here and was selected by the pre-registered rule".
- **The operating point is capacity-controlled.** Applying the validation cutoff
  (0.2143) unchanged to test would flag 87 of 364 tickets (23.9%) — 51 above the
  36-review capacity; its uncapped cost ($1,332) and recall (0.673) are not
  deployable. The test point re-derives the cut from unlabeled scores
  (`0.3042`, 36/36), which is the only capacity-feasible policy. Neither uses
  test labels.
- **Uncertainty is wide.** Account-cluster 95% CIs: PR-AUC 0.404–0.686; recall
  0.242–0.609; precision 0.500–0.823; cost $1,039–$2,415. Only 42 test accounts
  and 55 positives; the cluster intervals are wider than Wilson intervals
  because rows within an account are correlated. The honest statement is
  "clearly better than no-skill; the true recall at a 10% cap could be roughly
  25–60%".
- **Calibration drifts.** Validation ECE 0.018 → test ECE 0.059; test Brier
  0.100; mean predicted 0.155 vs observed 15.1%. Bin-level gaps reach ~0.14;
  raw scores should not be read as dollar risk or used for auto-approval.
- **Error slices tell a coherent story.** Rows with missing
  `prior_tickets_30d` are 0/5 caught; rows with two or more missing numeric
  fields are 1/8 caught; unseen `channel=partner` is 4/12 caught at 0.80
  precision; the high-prior-ticket slice has the largest calibration gap
  (+0.141, under-predicted risk); FNs concentrate in prior tickets 3–4 and
  account age 100–400. Fixing data capture/missingness and routing for the
  unseen category is at least as valuable as a bigger model.
- **Drift is the dominant risk.** Label prevalence +6.7pp; score PSI 0.646
  (significant); channel PSI 1.792 (52 unseen partner rows); prior-ticket PSI
  1.323; latency PSI 0.864; refund PSI 0.695; missing-rate shifts up to +7.1pp;
  calibration gap widened. A fixed cutoff and a static calibration table are
  not safe; a capacity-controlled queue with monitoring is the minimum viable
  policy.

### Negative results and limitations (explicit)

The lab includes and reports several negative/inconvenient findings rather than
only a happy path:

1. GBDT-lite does not beat logistic regression here (validation and test), and
   costs more at capacity.
2. The fixed validation cutoff over-runs test capacity by 51 tickets under drift.
3. Calibration worsens on test while ranking stays useful.
4. Leakage inflation is model-dependent and not uniformly dramatic: on the same
   group-holdout test rows, random-row-split training inflated LR PR-AUC by
   +0.041 and GBDT by +0.162; all-row preprocessing changed medians/vocabularies
   but moved paired test PR-AUC by < 0.01; full-data target encoding added
   +0.016 LR / +0.064 GBDT over the row split; test-tuned threshold optimism was
   only $12. The structural red flags (184/184 test rows sharing an account,
   140/184 sharing a near-duplicate cluster, 1261/1261 rows' own labels in the
   target-encoding feature) are decisive even where the metric movement is
   small.
5. Several slices have 5–12 positives and wide uncertainty; slice conclusions
   are directional, not precise.
6. Single frozen split, hypothetical costs/capacity, one model-selection
   comparison, no recalibration, no fairness/legal analysis — see the reference
   memo and the limitations section.

---

## Deliberately leaky / broken diagnostics (`src/broken.mjs`, `run-leaky.mjs`)

**Nothing in this section is valid evidence for the ship decision.** All leaky
outputs are labelled `evidenceValid: false` (except the frozen protocol and the
narrow group-random comparator) and the CLI prints `INVALID EVIDENCE`.

| Variant | What is wrong | What to observe |
|---|---|---|
| `frozen-protocol` (reference) | none | valid next-cohort evidence: 364 test rows, 55 positives, prevalence 15.1%; LR PR-AUC 0.556 / ROC 0.846; GBDT 0.487 / 0.805 |
| `group-random-split` (comparator) | random split at the **account** level with train-only preprocessing; accounts/clusters whole, but **time cohorts mixed** across splits | honest only for a random-population estimate: test 184 rows, 26 positives, 14.1%; LR PR-AUC 0.453 / ROC 0.758; GBDT 0.401 / 0.749. **Not** a substitute for the frozen time-based protocol |
| `leaky-row-split-trainprep` | random row-level 70/15/15 split, train-only preprocessing | 141 of 148 accounts span splits; 85 duplicate clusters cross; when scored on the same 184 group-holdout test rows, **184/184** share an account with leaky training and **140/184** share a near-duplicate cluster; paired test PR-AUC LR 0.493 (+0.040 vs honest), GBDT 0.561 (+0.160); ROC 0.763 / 0.803 |
| `leaky-random-split` | row-random split **plus** imputers/scalers/vocabularies fit on all 1,261 rows | 6 numeric medians shift (refund $16.26 → $19.09); channel vocabulary gains `partner`; paired PR-AUC LR 0.493 (+0.041), GBDT 0.563 (+0.162) — the split leak dominates; all-row fit moved metrics < 0.01 here |
| `leaky-target-encoding` | row-random split + all-row preprocessing + an account-level smoothed escalation rate (`smoothing=1`) computed on all rows before splitting | every row's own label enters its feature (1,261/1,261; 148 accounts); paired PR-AUC LR 0.510 (+0.057 vs honest), GBDT 0.627 (+0.226); ROC 0.770 / 0.894 |
| `test-tuned-threshold` | frozen model/preprocessing, but the cutoff is chosen on the **test** split by minimizing actual labelled test cost under test capacity | cut moves 0.3042 → 0.3096, flags 34/36, reported cost $1,656 → $1,644 (optimism $12); the frozen rule never uses test labels; the gain is guaranteed by construction and invalid as an estimate |

The paired comparison is deliberate: the honest group-random comparator, the
row-split variants, and the target-encoding variant are all trained on ~882–885
rows and scored on the **same 184 group-holdout test rows** (26 positives), so
differences isolate leakage rather than data volume or test-set sampling noise.
The leaky training set contains other rows from the test accounts and
near-duplicate copies — exactly what a row-level random split produces. The
frozen-protocol test set is a different, later cohort (15.1% prevalence), so its
absolute PR-AUC is not directly comparable to the random-population rows; do not
claim "leakage made 0.556 larger"; the honest comparison is the paired block.

**How to use it as an exercise (15–25 min):**

1. Run `run-leaky.mjs`; write down the four integrity counts for frozen vs
   group-random vs row-random vs the common test set.
2. Predict what a random row split would do to (a) account overlap, (b)
   near-duplicate overlap, (c) GBDT vs LR PR-AUC, and (d) the drift finding;
   then compare with the pinned output.
3. Explain why the group-random comparator is honest for a random-population
   split yet **not** valid for the next-cohort decision (time cohorts mixed;
   random-population prevalence 14.1% vs next-cohort 15.1%; GBDT/LR behavior
   differs).
4. Explain each of the four defects in one sentence and name the check/test that
   catches it (`evidenceValid`, `overlapReport`, `pairedComparison`,
   `preprocessingLeak`, `accountTargetEncoding`, `costOptimismUsd`).
5. State one thing the diagnostics do **not** prove: leakage inflation is
   model-dependent and can be small; the decisive evidence is the overlap and
   protocol violation, not a fixed minimum metric lift. Also note the
   all-row-preprocessing negative result and the test-tuned threshold's $12
   optimism.
6. Never copy leaky numbers into the ship memo as model performance.

`tests/broken.test.mjs` asserts the overlap counts, the honest/leaky ordering
on the same test rows, the preprocessing shifts, the target-encoding leak, and
the threshold optimism, so the negative case is reproducible evidence rather
than a comment.

---

## Ship / do-not-ship memo exercise

Use `memo/MEMO-TEMPLATE.md`; compare with `memo/REFERENCE-MEMO.md` after
drafting. The reference recommendation is **DO NOT SHIP as an automated action
or with a fixed score cutoff; conditional approval for a human-in-the-loop,
capacity-controlled pilot** — the reasoning, gates, monitoring triggers, and
what would change the decision are in the memo. Your memo must stand on the
frozen report, not the leaky diagnostics.

A strong memo:

- states the decision in the first two lines and names exactly what is not
  shipping (auto-action? fixed cutoff? which model?);
- cites held-out numbers **with uncertainty** (confusion at the operating point,
  PR-AUC and recall/cost CIs, cluster-bootstrap groups/resamples);
- compares operating cost to never-review, always-review (noting capacity
  violation), and the oracle ceiling at the same capacity;
- explains why the fixed validation cutoff is not deployable (87/36, 23.9% vs
  9.9% capacity) and why the capacity-controlled top-k cut is the operating
  point;
- reports calibration drift (ECE 0.018 → 0.059), score PSI 0.646, label shift
  +6.7pp, unseen `partner` 52 rows, and the weakest slices (missing prior
  tickets 0/5; two_plus missing 1/8; partner 4/12; high-prior gap +0.141);
- includes at least one negative result (GBDT-lite loses; fixed cutoff
  infeasible; leakage inflation model-dependent; all-row preprocessing
  negligible; slices small) and explicit residual limitations;
- gives concrete, testable pilot gates/monitoring/rollback rather than "monitor
  closely";
- diagnoses the leaky/broken variants separately and never uses them as
  evidence.

---

## Rubric (100 points)

Use this for self-assessment or as an assignment rubric. "Strong" answers cite
the test, report field, or command; "hand-wavy" answers name a concept without
the mechanism, number, or failure mode.

| Dimension | Points | Looks like |
|---|---:|---|
| **A. Reproduce and read the evidence** | 10 | Runs the exact commands; all 92 tests pass; can point to a specific assertion/report field for each claim; explains why the run is deterministic (fixed seed, injected RNG, no wall clock, pinned outputs). |
| **B. Protocol, data, and leakage safety** | 20 | Explains the group/time split, why accounts and near-duplicate clusters must stay whole, the dirty-token cleaning rules, train-only medians/scalers/vocabularies, `__missing__`/`__unseen__` encoding, excluded fields, and why a random row split or all-row preprocessing or full-data target encoding invalidates the estimate. Identifies the no-test-label-leak perturbation result. |
| **C. Metrics and uncertainty** | 20 | Hand-explains confusion at the operating point, precision/recall/F1, PR-AUC tie handling and why accuracy is misleading; explains PR-AUC vs calibration (ECE/Brier bins), cluster bootstrap vs Wilson, the wide intervals (42 accounts), and degenerate-resample handling. |
| **D. Threshold, cost, and capacity judgment** | 15 | Derives the 13.33% expected-cost cutoff, computes actual vs expected cost, explains capacity binding on validation (21) and test (36), compares never/always/oracle, explains why the fixed 0.2143 cutoff over-runs test capacity (87/36) and why the capacity-controlled point is not test-label tuning. |
| **E. Error slices and drift memo** | 15 | Reads the slice table: missing-prior 0/5, two_plus missing 1/8, partner 4/12, high-prior gap +0.141, FN/FP concentration; flags small samples; interprets PSI values and missing/label/score/calibration drift and connects them to the fixed-cutoff failure. |
| **F. Ship / do-not-ship recommendation** | 10 | Clear decision, per memo template; ties every claim to frozen evidence + uncertainty + limitations; pre-registers pilot gates/monitoring/rollback; states what would change the decision; rejects automation and fixed cutoff. |
| **G. Negative case and extension** | 10 | Diagnoses each leaky/broken variant (overlap, preprocessing, target encoding, test-tuned threshold) and the model-dependent/negligible-effect caveats; adds one new deterministic test/slice/drift case or experiment with a stated expected outcome; names one thing the lab does not prove for a target stack. |
| **Total** | **100** | Suggested self-check bar: **≥ 80**, with at least 15/20 on B, 15/20 on C, and 12/15 on D. |

A candidate who can explain the concepts but has not run the lab should not claim
dimension A. A candidate who writes "ship the model, AUC is 0.85" or cites the
leaky random-split numbers fails F (and likely B). A candidate who says "always
review" or "the fixed cutoff is fine" fails D.

---

## Required evidence (for a graded exercise or portfolio)

Collect all of the following in your notes or submission:

1. **Command transcript:** `node --version`, `node --test labs/ai/classical-ml-baseline/tests/*.test.mjs` with the summary lines showing `# tests 92`, `# pass 92`, `# fail 0`; `node labs/ai/classical-ml-baseline/src/run-baseline.mjs`; `node labs/ai/classical-ml-baseline/src/run-leaky.mjs`. Note date/Node version.
2. **Completed rubric:** each dimension with 1–3 sentences of evidence and one concrete test name, command, or report field reference.
3. **Frozen protocol summary:** the split/account/cluster integrity counts, preprocessing fit provenance (train-only, 26 features, unseen partner), and one sentence on what would break if the split or preprocessing were leaky.
4. **Held-out operating point with uncertainty:** confusion matrix, precision/recall/F1, PR-AUC, validation PR-AUC, model-selection rule/result, and the account-cluster bootstrap 95% intervals (plus why Wilson alone is insufficient).
5. **Cost and capacity table:** operating cost, never-review, always-review (capacity note), oracle ceiling, savings; the unconstrained expected-cost cutoff and why capacity binds; the fixed validation-cutoff test over-run (87/36).
6. **Calibration and drift summary:** validation vs test ECE/Brier, mean predicted vs observed, reliability gaps; label shift, score PSI, top feature PSI/unseen category/missing-rate shifts, calibration gap.
7. **Error-slice memo (10–15 lines):** worst-recall eligible slice, missingness-heavy slices, unseen `partner`, largest calibration gap, FN/FP concentration, small-sample flags, and what you would fix first.
8. **Ship / do-not-ship memo:** one page using `memo/MEMO-TEMPLATE.md`; include decision, evidence with CIs, cost/capacity, drift/slices, negative results/limitations, and pre-registered pilot gates/monitoring/rollback.
9. **Negative-case diagnosis:** one sentence per leaky/broken variant naming the defect and the observable that catches it, plus why the leaky numbers must not appear in the memo and one thing the diagnostics do not prove.
10. **One added test, slice, drift check, or experiment:** deterministic, with the contract/expected outcome and a short rationale; note whether expected outputs/README counts need updating.
11. **Residual limitations:** at least three things the lab does not establish for a target stack (synthetic drift/costs, sample size/account clustering, unmodeled harm, fairness/legal, production queue/monitoring, etc.).

---

## Reference memo and companion files

- `memo/ERROR-SLICE-MEMO.md` — compact reference error-slice memo derived from
  the `slices` block (worst eligible slices, FN/FP concentration, fixes).
- `memo/REFERENCE-MEMO.md` — completed reference memo: **DO NOT SHIP**
  automated action/fixed cutoff; conditional human-in-the-loop, capacity-
  controlled pilot with gates. Cites only frozen evidence; lists negative
  results, leaky diagnostics, and residual limitations.
- `memo/MEMO-TEMPLATE.md` — blank one-page template.
- `expected/report.v1.json` — the full frozen report; every number in the memo
  is traceable to a field here.
- `expected/leaky-report.v1.json` — full invalid-evidence diagnostics.
- `fixtures/eval-protocol.v1.json` — the frozen contract.

---

## Residual limitations and assumptions

**Synthetic data and generator.** All rows, labels, costs, and metrics describe
the generator in `src/dataset.mjs` (seed 20261259, 148 accounts, 1,261 rows).
The generator encodes strong monotone drift (prevalence 8.4% → 11.0% → 15.1%,
feature shifts, missing-rate increases, a test-only `partner` channel, 12.8%
near-duplicate copies, account-level latent risk). Real ticket populations will
differ in effect sizes, drift shape, missingness mechanisms (MNAR is not
simulated), duplicate rates, label noise, and label quality. Do not quote the
lab's PR-AUC, recall, cost, or PSI values as real-world measurements; they are
not benchmarks of any product, model family, or vendor.

**Eval protocol scope.** One frozen split with three consecutive cohorts; no
cross-validation, rolling-origin evaluation, or repeated time folds. Accounts
and near-duplicate clusters are synthetic provenance; real duplicate detection
is approximate and would need its own audit. The group-random comparator covers
only random-population estimates and is not a substitute for the time-based
protocol. The protocol assumes the synthetic cohort assignment (accounts active
in one cohort) and assumes drift is captured by three windows; real deployments
need ongoing monitoring and re-evaluation.

**Models.** Two learned baselines only: L2 logistic regression (fixed
hyperparameters, full-batch GD) and a small depth-2 GBDT (60 rounds, fixed
hyperparameters, exhaustive splits, no row/column subsampling, no early
stopping). No hyperparameter search, feature engineering, class weighting,
cost-sensitive learning, recalibration (Platt/isotonic), or gradient-boosted
all-rounds tuning is attempted. The GBDT-losing result is specific to this data
size/configuration and is not a general claim about trees or boosting. GD can
diverge for unstable learning-rate/L2 pairs; the implementation raises on
non-finite gradients and tests the cap/convergence behavior. GBDT thresholds are
midpoints between distinct training values; ties and small leaves are handled
by `minChildSamples`; `minGain` and the tie-break make it deterministic.

**Costs/capacity.** $6 per review and $45 per missed escalation are
hypothetical; capacity is a flat 10% top-k per window. The cost model charges
false positives only reviewer time and misses queue delay, reviewer
heterogeneity, customer harm, and the cost of over-escalation; a real decision
would include those. Changing costs or capacity moves the 13.33% expected-cost
cutoff and the operating point. Expected-cost thresholding assumes the model's
scores are probabilities; with drift/miscalibration the expected-cost ranking is
a heuristic, which is why the memo does not use probabilities as dollar risk.

**Threshold/operating point.** The validation-selected cutoff is reported as a
reference and is not capacity-feasible on test; the test operating point
re-derives the cut from unlabeled test scores under the frozen rule. A real
deployment must implement the capacity-controlled queue rule explicitly (and
audit it); the lab does not model reviewer scheduling, intra-day bursts, or
queue carry-over. Scores equal to a cutoff are flagged together, so a tie group
larger than remaining capacity is skipped (tests cover this; constant-score
baselines can under-use capacity). Candidate cutoffs are unique validation/test
scores plus one above the maximum; no interpolation.

**Metrics/uncertainty.** AP is step-wise average precision with grouped ties;
zero positives gives 0; ROC-AUC is null with one class absent. Calibration uses
10 equal-width bins (last bin includes 1.0); ECE is count-weighted over
non-empty bins; empty bins appear with null rates in the table. The
account-cluster bootstrap (42 test accounts, B = 500) resamples accounts with
replacement, reuses the frozen threshold/costs, and refits nothing; it captures
test-account sampling variation only, not model-selection, threshold-selection,
or drift-forecast variance. 500 resamples give approximate percentile
intervals; degenerate resamples (no positives/negatives) are counted and handled
with zero-denominator rules, which can slightly bias lower bounds. Wilson
intervals assume independent rows and are narrower; they are not the primary
uncertainty statement. Slice rankings require n ≥ 25 and ≥ 5 positives; several
slices remain small (5–12 positives), so slice conclusions are directional; no
subgroup significance testing or multiple-comparison adjustment is done. PSI is
a heuristic with 1e-6 smoothing and train/validation quantile bins; it is not a
hypothesis test, and unseen categories/missing shifts can produce large values
from few rows.

**Leaky/broken diagnostics.** These are intentionally invalid; they are not
production code or valid evidence. The paired comparison uses the group-random
test rows as a common holdout and scores leaky-trained models on them; the
leaky training set still contains other rows from those test accounts and
near-duplicate copies, which is what a row-level split produces. It is a
diagnostic, not a causal estimate or a replacement for the frozen protocol.
`group-random-split` keeps accounts/clusters whole but mixes time cohorts, so it
only estimates random-population performance. The target-encoding feature is a
deliberate label leak; its smoothing=1 and account-level rate are synthetic
choices. The test-tuned threshold uses actual test labels and is guaranteed to
be at least as cheap on test as the frozen capacity-controlled point; optimism
is small here ($12) because the frozen rule already flags near capacity, but
using test labels is invalid regardless. Leakage effects are model-dependent and
not uniformly dramatic; the structural overlap/provenance evidence is decisive.

**Out of scope.** No fairness, privacy, security, legal, or regulatory analysis;
no ticket text/NLP or protected attributes; no reviewer UI/workflow/feedback
loop; no serving/queue implementation, monitoring system, rollback, or
experimentation. No production-readiness claim is made.

**Runtime assumptions.** Node v22.22.1 ESM (`node:test`, `node:assert/strict`,
`node:fs`, `node:child_process`); no dependencies installed; deterministic PRNG
(`mulberry32`), no wall clock, network, or GPU; outputs pinned to 6 decimals;
tests spawn the two CLIs via `process.execPath` and compare exact stdout with
the pinned summaries (line endings/encoding UTF-8). Floating-point results can
differ in the last ulps across engines, but the pinned expected values were
generated and verified on Node v22.22.1; the README and expected files must be
regenerated together if a platform produces different rounded values.

---

## Maintenance checklist

If you intentionally change the protocol, data generator, preprocessing, model,
threshold rule, or report shape:

1. Regenerate the fixture if the generator changed:
   `node src/build-dataset-fixture.mjs`.
2. Regenerate pinned outputs: `node src/run-baseline.mjs --write-expected` and
   `node src/run-leaky.mjs --write-expected`.
3. Run `node --test labs/ai/classical-ml-baseline/tests/*.test.mjs`; update
   tests and the suite-count table only for intentional contract changes.
4. Update this README's expected outputs (paste the exact `summary.txt` and
   `leaky-summary.txt` contents), the reference memo's numbers and gates, and
   the fixture/protocol text if a rule changed.
5. Keep `src/broken.mjs` intentionally invalid and clearly labelled; never use
   its outputs in the memo or `expected/report.v1.json`.
6. Keep the generator seeded and deterministic; no wall-clock timestamps,
   network calls, unseeded RNG, or new dependencies. If a new dependency is
   truly unavoidable in a future version, pin it and update the runtime section.
7. Re-run `git diff --check`; the lab is not scanned by `npm run validate`.
