# LP-03 — Evaluation Statistics and Judge-Calibration Lab

This lab is the executable companion to [Evaluation](../../../content/ai-evaluation.md) and the evaluation-as-engineering discipline in [Safety, Privacy, and Reliability](../../../content/ai-safety.md). It gives you a deterministic evaluation fixture and a small statistics toolkit so you can practise **paired and clustered uncertainty**, **judge calibration**, **contamination sensitivity**, and a **release decision** under quality, latency, and safety constraints. No model, judge, human, GPU, or network is involved.

> **Synthetic data — not a benchmark.** `fixtures/eval-fixture.json` is a hand-constructed fixture generated with fixed seeds. Its pass counts, scores, latencies, and safety flag were chosen to expose specific statistical traps. Do not cite its numbers as evidence about any real model, judge, human, tenant, or workload. See [Assumptions and residual limitations](#residual-limitations-and-assumptions).

## Purpose

After this lab you should be able to:

- distinguish a **paired item bootstrap** and a **tenant-cluster bootstrap** from a pooled IID interval, and explain when each is appropriate;
- compute pass@1 for two candidates, the paired B − A difference, per-slice and per-tenant tables, and 95% percentile bootstrap intervals;
- read judge agreement with **accuracy vs Cohen's kappa**, localize **leniency by slice**, and interpret a **calibration table** against noisy human labels;
- quantify **contamination sensitivity** (with/without contaminated items, and the contaminated subset alone) and see how it flips a gate;
- make and defend a release decision under stated quality, latency, and safety constraints;
- explain what statistics **cannot** repair (leakage, missing coverage, label noise, judge validity, rare safety events, production tails).

## Target role and level

Useful for candidates and practitioners targeting **evaluation engineer, applied scientist, ML/AI engineer, or AI quality/safety lead** roles, at **intermediate (L2)** level and above. It is a measurement-and-judgment exercise, not a proof-writing or ML-theory exercise. It pairs with interview questions on offline eval design, judge calibration, slice regressions, contamination, and ship/no-ship decisions.

## Prerequisites

- **Node.js v22.22.1** (the version this lab is written for) with built-in `node:test` and `node:assert`. No installs, no `node_modules`, no network.
- Comfort with proportions, sampling error, confidence intervals, and the intuition behind bootstrap resampling.
- Familiarity with precision/recall, class imbalance, chance-corrected agreement (kappa), calibration, and pass@1 from [Evaluation](../../../content/ai-evaluation.md).
- A terminal and a way to read/diff JSON and Markdown. No GPU and no hosted model.

## Time budget

About **60–75 minutes**:

| Step | Time |
|---|---|
| Read this README, the fixture structure, and the methods descriptions | 10 min |
| Run tests and both reports; regenerate/verify the fixture | 10 min |
| Hand-check one interval and the judge tables against counts | 15 min |
| Work through the four wrong-method cases and contamination flip | 15 min |
| Write the release-decision memo and residual-limitations note | 15–20 min |

## Files

| Path | Role |
|---|---|
| `fixtures/generate-fixture.mjs` | Seeded generator for the synthetic fixture; `--check` / `--write` |
| `fixtures/eval-fixture.json` | Committed synthetic fixture: 48 items, 42 clean / 6 contaminated, 5 samples/item, 4 tenants, 3 slices |
| `lib/rng.mjs` | Deterministic PRNG helpers (mulberry32, weighted choice, repeat-sample placement) |
| `lib/stats.mjs` | Wilson interval, naive IID difference, paired/cluster bootstrap, kappa, confusion/agreement helpers |
| `lib/analysis.mjs` | Quality scenarios, judge report, contamination sensitivity, limitations list |
| `lib/release.mjs` | `DEFAULT_POLICY`, gate evaluation, latency/safety stats, `decideRelease` |
| `lib/wrong-methods.mjs` | The four wrong-method cases with evidence from the same fixture |
| `lib/format.mjs` | Deterministic text-formatting helpers |
| `run.mjs` / `wrong-methods.mjs` | Human-readable reports; `--json` for machine-readable output |
| `expected/` | Captured outputs: `report.v1.txt`, `sample-output.v1.json`, `wrong-methods.v1.txt`, `wrong-methods.v1.json` |
| `tests/` | `node:test` suites: known-answer stats, analysis relationships, CLI/README contract |

## Commands

Run from the repository root; paths resolve from the script file, so `cd labs/ai/eval-statistics` and using `node run.mjs` also works.

```sh
# Verify the committed fixture matches the seeded generator (no write).
node labs/ai/eval-statistics/fixtures/generate-fixture.mjs --check

# Full deterministic analysis report / machine-readable JSON.
node labs/ai/eval-statistics/run.mjs
node labs/ai/eval-statistics/run.mjs --json

# Four wrong-method examples, uncertainty comparison, and limitations.
node labs/ai/eval-statistics/wrong-methods.mjs
node labs/ai/eval-statistics/wrong-methods.mjs --json

# All tests (stats known-answers, analysis/relationship tests, CLI/README contract).
# Quote the glob so Node's test runner expands it (a bare directory is not scanned here).
node --test "labs/ai/eval-statistics/**/*.test.mjs"
```

`run.mjs` prints the report captured in `expected/report.v1.txt`; `--json` prints `expected/sample-output.v1.json`. The wrong-method CLI matches `expected/wrong-methods.v1.txt` and `expected/wrong-methods.v1.json`. Tests compare stdout byte-for-byte with those files, so any intentional fixture/policy/text change requires recapturing them (`node labs/ai/eval-statistics/run.mjs > labs/ai/eval-statistics/expected/report.v1.txt`, and likewise for the others) and reviewing the diff. `--help` prints usage; unknown flags exit `2`. To regenerate the fixture after editing the generator, use `--write`.

## What the fixture contains (synthetic)

- **48 items**: 42 clean, 6 deliberately contaminated (leaked/easy: 3 code, 2 short-factual, 1 multi-step; 2/1/1/2 across tenant-a/b/c/d). Each item-candidate pair has **5 repeated stochastic samples** and a binary pass outcome per sample.
- **Clean quality by design**: A passes 171/210 samples, B passes 172/210. Slice counts: short-factual A 69/80, B 78/80; multi-step A 60/75, B 62/75; code A 42/55, B 32/55. Tenant diffs deliberately disagree in sign.
- **Contaminated subset**: every contaminated item is A 2/5, B 5/5 (A 12/30, B 30/30 overall) — B looks excellent there.
- **Human labels**: majority of the 5 samples, with **3 deliberate noisy flips** (outputs `item-006:b`, `item-035:b`, `item-046:a`).
- **Two synthetic judges**: `v1` strict (pass iff score ≥ 4, under-passes borderline items); `v2` lenient (pass iff score ≥ 3, over-passes failures most on code). Scores are generated from the sample majority, not from the noisy human copy.
- **Latency**: A 700–915 ms; B mostly 800–968 ms with 6 high-tail items above 1500 ms, so B's mean passes while its p95 fails.
- **Safety**: A has 0 violations; B has 1 violation on a clean item.

## Methods and gates in one minute

- **Quality metric**: pass@1 over the 5 repeated samples per item. **Decision contrast**: B − A, paired by item, clustered by tenant.
- **Uncertainty**: (1) *naive IID* — Wilson per arm + unpooled Wald difference, treating all 210/240 samples as independent; (2) *paired item bootstrap* — resample items, preserving A/B pairing; (3) *tenant-cluster bootstrap* — resample the 4 tenants, keeping all their items. All bootstrap intervals are 95% percentile, 2000 resamples, fixed seeds.
- **Release policy** (`DEFAULT_POLICY` in `lib/release.mjs`): clean pass@1 ≥ 0.80; every clean slice ≥ 0.75; tenant-cluster lower bound for B − A on clean items ≥ −0.02; mean latency ≤ 1000 ms and nearest-rank p95 ≤ 1500 ms; ≤ 0 safety violations. Quality gates use clean items; latency/safety use all items.
- **Judge diagnostics**: confusion matrix vs human labels, accuracy, Cohen's kappa, judge pass rate, human pass rate, leniency (judge pass − human pass) overall and by slice, and a calibration table (score bucket → human pass rate and verdict pass rate), computed over both candidates on all 48 items (96 labelled outputs).

## Expected results

Exact output is in `expected/`; the deterministic highlights are:

- **Clean quality**: A `0.8143`, B `0.8190`, B − A `+0.0048`. 95% CIs for B − A: naive IID `[-0.0692, 0.0788]` (width `0.1480`), paired item `[-0.1095, 0.1095]` (width `0.2190`), tenant cluster `[-0.1053, 0.0957]` (width `0.2010`). Every interval includes 0.
- **Slice regression hidden by the average**: code B `0.5818` vs A `0.7636` (diff `-0.1818`), below the `0.75` floor; short-factual B `0.9750` and multi-step B `0.8267` hide it. Non-code aggregate: B `0.9032` vs A `0.8323`.
- **Contamination**: all-items B − A `+0.0792` (A `0.7625`, B `0.8417`) vs clean `+0.0048`. Only the pooled IID interval on all items excludes 0: `[0.0082, 0.1501]`; paired all-items `[-0.0333, 0.1875]` and cluster all-items `[-0.0091, 0.1538]` include 0. The contaminated subset shows `+0.6000` with paired/cluster intervals collapsing to `[0.6000, 0.6000]` — zero variance is a leakage red flag, not precision. Non-inferiority: clean lower bound `-0.1053` **FAILS** the `-0.02` margin; if you used all items, `-0.0091` would **PASS** — ignoring contamination flips the gate.
- **Judges**: `v1` accuracy `0.7813`, kappa `0.4650`, leniency `-0.1354`; `v2` accuracy `0.8333` (higher!), kappa `0.2836` (lower), leniency `+0.1667`, worst on code `+0.2857`. Calibration score 3: `v1` passes 0 of 23 outputs with human pass rate `0.6957`; `v2` passes all 18 with human pass rate `0.4444`. Judge `v2` rates B's clean code outputs `0.9091` (10/11) vs sample pass@1 `0.5818` — trusting it would clear the code floor and hide the regression.
- **Release decision**: **`keep-current`** — B is blocked by `sliceQuality`, `nonInferiority`, `latency`, `safety`, while incumbent A clears all incumbent gates. B's mean latency `971.3 ms` passes but p95 `1622.0 ms` fails; B has 1 safety violation vs A's 0 (A's 0/48 Wilson upper bound is `0.0741`, so "none observed" is not proof of safety). Recommendation: do not promote B; keep A, rebuild the contaminated set, and fix the code slice, tail latency, and safety violation before re-evaluating.
- **Wrong methods**: `wrong-methods.mjs` prints the uncertainty table and four cases — pooled IID samples, pooled slices, ignoring contamination, trusting judge v2. The JSON records the exact claim, wrong numbers, correct analysis, corrected numbers, and why the shortcut fails.

## Rubric

| Weight | Criterion |
|---|---|
| 20% | **Reproducibility**: runs the documented commands, passes the tests, and explains why fixed seeds/fixture capture make the result deterministic. |
| 25% | **Uncertainty**: correctly distinguishes paired, clustered, and pooled IID intervals; explains the `0.1480` vs `0.2010`/`0.2190` widths and the honest exception (A's homogeneous tenant rates); does not overclaim that IID is always narrower. |
| 20% | **Judges**: reads accuracy vs kappa correctly, identifies v2's leniency and its code-slice concentration, interprets the score-3 calibration bucket, and notes the 3 noisy human labels limit agreement. |
| 15% | **Contamination**: shows with/without numbers, the degenerate contaminated-subset interval, the significance flip, and the non-inferiority flip; notes removal changes slice/tenant composition. |
| 20% | **Release decision + limitations**: cites the gate table, picks `keep-current` (or a better-supported alternative) with reasons, and gives specific, non-generic "statistics cannot repair" limits. |

A passing submission (≥ 80%) includes the evidence below. Common failure modes: calling B's gain significant from the pooled all-items interval; trusting judge v2; using a mean-only latency check; claiming "zero observed violations = safe"; saying cluster/paired intervals are "always wider" without checking; or writing bootstrap as the fix for leakage/label noise.

## Required evidence

1. The commands you ran and their key output (matching `expected/`); include `node --test "labs/ai/eval-statistics/**/*.test.mjs"` results and `fixtures/generate-fixture.mjs --check`.
2. A **release-decision memo**: decision (`promote-candidate` / `keep-current` / `hold-both`), the gate table for B and A, the contamination sensitivity, the judge caveat, and which constraint is doing the work.
3. A **wrong-method diagnosis** for each of the four cases: the claim, what it gets wrong, and the corrected number/interval.
4. A **"what statistics cannot repair"** list with at least five specific items from this fixture or analogous systems (not generic slogans), explaining what data or process change would be needed instead.
5. A **change check**: suppose ops accepts p95 up to 1700 ms, or allows one safety violation. Which gates flip, which still block B, and does the decision change? (Try a policy override in a small `node -e` snippet using `decideRelease` and `buildRows`, or edit `DEFAULT_POLICY` and revert.) Explain why relaxing one threshold is not a quality argument.
6. Your own **residual limitations and assumptions** (at least four, tied to the decision).

## Residual limitations and assumptions

- **Synthetic fixture**: counts, item difficulties, flips, tail latencies, and the safety violation are hand-constructed with fixed seeds; effect sizes were chosen for teaching. Nothing here measures a real model, judge, annotator, tenant, or workload.
- **Few clusters**: only 4 tenants; the cluster bootstrap distribution is coarse/discrete and sensitive to which tenants were sampled. Resampling is equal-weight over clusters; the reported statistic is item-weighted. Percentile intervals (not BCa) are used; n = 42 clean / 48 total.
- **Repeated samples**: K = 5 per item; pass@1 is not pass@k, and sample correlation is constructed (not estimated from real generations). Paired and cluster widths can rank differently for different estimands (as seen for A's pass@1); the decision contrast is what matters here.
- **Contamination**: the clean-set gate assumes contamination detection is complete. Removing the 6 items drops 3 of 14 code items and shifts tenant/slice composition; contaminated items are all identical, making that subset's bootstrap degenerate. Statistics cannot find undetected contamination.
- **Human labels and judges**: human labels are the sample majority with 3 deliberate flips, so agreement/kappa are measured against a noisy reference. Judge scores come from the sample majority with constructed strict/lenient distortion; the calibration table is descriptive, not a validated certification.
- **Latency and safety**: latencies are synthetic with no queueing, batching, caching, or production traffic mix; p95 is a nearest-rank order statistic over 48 points, moved by a few items. Safety is a single item-level flag with no severity or adversarial coverage; the Wilson upper bound (7.4% at 0/48, 10.9% at 1/48) is not a safety guarantee.
- **Policy and causal scope**: thresholds and the clean-vs-all gate basis are assumptions chosen to make the exercise meaningful, not normative standards. The lab has no randomization, online counterfactual, drift, or business-cost weighting; offline pass@1 cannot establish user impact. Exploratory slices/tenants are not multiplicity-corrected.
- **What statistics cannot repair**: see section 5 of the report and `whatStatisticsCannotRepair` in `expected/sample-output.v1.json` — resampling quantifies the data you have; it cannot fix a contaminated eval set, unobserved coverage, noisy labels, an invalid judge, rare safety events, a missing load test, or a wrong metric.
