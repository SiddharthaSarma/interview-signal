# Experimentation & Causal Inference

Offline evaluation tells you whether a change looks better on saved examples. An online experiment tells you whether it makes users better off—and only when the comparison is designed so that the difference can be attributed to the change. This chapter covers the design and inference layer between [Evaluation](ai-evaluation.md)'s metrics and [MLOps](ai-mlops.md)'s rollout machinery: estimands, assignment, power, paired and clustered data, guardrails, multiplicity, sequential monitoring, interference, selection bias, and the line between randomized and observational conclusions.

> **Interview framing:** "The dashboard went up" is not a causal claim. Strong candidates pre-register the decision, the estimand, the unit, the guardrails, and the stopping rule before looking at data—and they say plainly what the experiment can and cannot establish.

## Learning Contract

| Field | Contract |
|---|---|
| **Role fit** | Applied Scientists, ML and LLM engineers, product/data scientists, and platform engineers who run online tests for AI systems |
| **Level** | Core through Senior; Staff candidates design experiment programs, set guardrail policy, and reason about interference and long-run effects |
| **Prerequisites** | [ML Fundamentals](ai-ml-fundamentals.md) (metrics, calibration), [Evaluation](ai-evaluation.md) (offline/online evals, bootstrap), [Mathematics, Probability & Statistics for ML](ai-math-foundations.md) (variance, covariance, Bayes), and [MLOps](ai-mlops.md) (rollout and rollback) |
| **Reading time** | About 45 minutes, plus a 30-minute design drill (pre-register and defend one experiment) |

**Outcomes — after this chapter you can:**
- Write an estimand, unit, assignment, primary metric, guardrails, and stopping rule before seeing data.
- Compute and interpret confidence intervals and minimum detectable effects, and separate statistical significance from practical importance.
- Produce correct uncertainty for paired, clustered, and repeated-measures data; explain why ignoring dependence inflates false positives.
- Apply non-inferiority logic to safety guardrails and explain why "not significant" does not mean "safe."
- Control false discoveries across metrics, slices, and repeated looks; choose pre-registration, correction, or sequential methods deliberately.
- Identify novelty, interference, and selection threats; state what a randomized experiment supports, what observational data supports, and which assumptions a quasi-experiment needs.
- Make and defend a pre-registered ship/no-ship decision with baseline/candidate data, uncertainty, guardrails, and limitations.

**Non-goals:**
- Metric formulas are owned by [ML Fundamentals](ai-ml-fundamentals.md) and [Evaluation](ai-evaluation.md); this chapter treats metrics as inputs and focuses on design and inference.
- Not a proof-based potential-outcomes or semiparametric identification course, and not a guide to any vendor's experimentation platform.
- No legal, regulatory, or clinical-trial compliance claims; non-inferiority references are dated methodological sources, not jurisdiction-specific advice.
- No claim that one experiment establishes long-run, cross-population, or full-traffic effects; those are design questions covered here as limitations.

## Table of Contents
1. [Mental Model: From Decision to Estimate](#mental-model-from-decision-to-estimate)
2. [Estimands, Units, and Assignment](#estimands-units-and-assignment)
3. [Sampling and Confidence Intervals](#sampling-and-confidence-intervals)
4. [Power and Minimum Detectable Effect](#power-and-minimum-detectable-effect)
5. [Paired and Clustered Designs](#paired-and-clustered-designs)
6. [Non-Inferiority and Guardrails](#non-inferiority-and-guardrails)
7. [Multiple Comparisons and Slice Testing](#multiple-comparisons-and-slice-testing)
8. [Sequential Tests and Peeking](#sequential-tests-and-peeking)
9. [Novelty, Interference, and Long-Run Effects](#novelty-interference-and-long-run-effects)
10. [Selection Bias, Observational Data, and Quasi-Experiments](#selection-bias-observational-data-and-quasi-experiments)
11. [Worked AI/LLM Online Decision](#worked-aillm-online-decision)
12. [Security, Privacy, Reliability, and Cost Tradeoffs](#security-privacy-reliability-and-cost-tradeoffs)
13. [Changed-Constraint Exercises and a Negative Result](#changed-constraint-exercises-and-a-negative-result)
14. [Spoken Answer, Follow-Ups, and Red Flags](#spoken-answer-follow-ups-and-red-flags)
15. [Practice and Labs](#practice-and-labs)
16. [Primary References](#primary-references)

---

## Mental Model: From Decision to Estimate

An experiment is a decision procedure, not a dashboard. Start from the decision ("ship the candidate answer bundle to all eligible accounts?"), then choose the estimand that would answer it, the unit that can be assigned, the primary outcome and guardrails, and the stopping rule—all before data arrive. Random assignment makes the arms exchangeable in expectation, so a difference can be attributed to the bundle for the assigned population, subject to assumptions such as consistency, no interference, and valid outcome measurement.

```mermaid
flowchart LR
    Q["Decision + estimand"] --> U["Unit + assignment"]
    U --> M["Primary + guardrails + stopping rule"]
    M --> P["MDE / sample size + pre-registration"]
    P --> R["Run: persist assignment, monitor guardrails"]
    R --> A["Estimate + CI + SRM check + ITT"]
    A --> D["Decision + limitations"]
```

Two different randomness sources are easy to blur. **Sampling** determines who enters the data and the experimental window; it shows up as confidence-interval width. **Assignment** determines who gets the candidate; randomization makes treatment independent of potential outcomes. A confidence interval quantifies sampling noise around an estimate. It does not repair selection bias, a broken metric, novelty, or interference; those are design problems. If assignment was not random, different math—explicit assumptions and sensitivity analysis—is required.

**Pre-registration is the contract.** Publish (or write down before launch) the decision, population, unit, arms, primary metric, guardrails, minimum worthwhile effect, sample size, stopping rule, analysis unit, and any planned subgroups. Post-hoc metric selection and stopping are the main ways a clean experiment becomes misleading.

**Baseline, metrics, and failure analysis.** The baseline is the current production bundle, not the last experiment's idea; metric definitions live in [ML Fundamentals](ai-ml-fundamentals.md) and [Evaluation](ai-evaluation.md). Failure analysis asks what could make the comparison lie: SRM or exposure bugs, missing/immature outcomes, novelty, interference, selection, multiplicity, and version drift—each maps to a check in the sections below.

## Estimands, Units, and Assignment

An **estimand** is the precise causal quantity you want. With potential outcomes `Y(0)` and `Y(1)`—outcomes under baseline and candidate—the average treatment effect is `ATE = E[Y(1) − Y(0)]` over a defined population. Other estimands answer other decisions: the treatment effect on the treated (`ATT`) when only a subgroup can receive the change; a ratio of totals (resolved tickets ÷ all tickets) versus an average of per-account rates; or the effect at full traffic versus the tested population. Two questions that sound alike can need different estimands and different designs.

Randomization identifies the **intent-to-treat (ITT)** effect: the effect of *assignment* to the candidate, regardless of whether a user actually experienced it. That is usually the right decision estimand, because it includes real fallbacks, overrides, and exposure dilution. **Per-protocol** (exposed versus unexposed) analysis compares groups that were no longer randomized; it can answer a narrower question only under strong assumptions and is easy to bias. If 20% of the candidate arm never experiences the candidate and the effect among exposed users is `+2.5pp`, the ITT lift is roughly `0.8 × 2.5 = +2.0pp` (one-sided non-compliance, no exposure in control). Per-protocol says `+2.5pp` and quietly changes the question.

**Effect units:** report rate effects in percentage points (`pp`) and say whether a relative lift is being quoted—`+2pp` from 50% is `+4%` relative, while `+2pp` from 20% is `+10%` relative. Cost per resolved ticket is currency per resolved outcome, not per token; always state the denominator and whether the comparison is absolute or relative.

| Unit | When to use | Watch-outs |
|---|---|---|
| **Account / user** | Default for user-facing assistance, prompts, or routing | Same user must not see both arms across sessions; persist assignment |
| **Session / conversation** | Short-lived, self-contained changes with low cross-session carryover | Same user or agent can appear in both arms; carryover and learning |
| **Ticket / request** | High-volume, independent transactions with a clean assignment boundary | Dependence within user/agent/tenant; interference through shared queues |
| **Tenant / team / region** | Changes that affect shared capacity, policies, or agent behavior | Few clusters; clustered analysis mandatory; cluster-level covariates |
| **Time block (switchback)** | Marketplace, queue, or capacity effects where arms would contaminate each other | Serial correlation, carryover, time-of-day confounding, block-analysis choices |

**Assignment integrity:** hash the unit ID with an experiment salt to a 50/50 split, persist the assignment, log it before exposure, and check **sample ratio mismatch (SRM)** before reading outcomes. Example: planned 50/50 on 24,000 accounts, observed 11,760 versus 12,240 (49/51). The chi-square statistic is `(240²/12,000) + (240²/12,000) = 9.6` with 1 degree of freedom, `p ≈ 0.002`—investigate assignment, eligibility, or logging before trusting any metric. Do not "fix" SRM by weighting; find the bug. For ratio metrics, define the numerator, denominator, and analysis unit explicitly; the delta method or bootstrap gives uncertainty, and the delta of a ratio of totals is not the average of per-user deltas. [Mathematics, Probability & Statistics for ML](ai-math-foundations.md) covers the covariance and delta-method intuition.

## Sampling and Confidence Intervals

The experimental sample is a sample of eligible units over a time window. A frequentist 95% confidence interval is a procedure that covers the true effect in 95% of repeated samples under the design; it is not "a 95% probability the effect is in this interval," not a prediction interval for the next user, and not a statement about bias. Its half-width shrinks like `1/√n`: four times the data halves the interval width. Bias from non-random assignment, missing outcomes, novelty, or crowd-out survives any amount of data collection.

**Independent two-proportion example (synthetic):** baseline resolves 50.0% of `n = 4,000` accounts; candidate resolves 52.0% of `n = 4,000`. The difference is `+2.0pp`, with `SE = √(0.50×0.50/4,000 + 0.52×0.48/4,000) = √(0.0000625 + 0.0000624) = 0.0112` (1.12pp). The 95% interval is `2.0 ± 1.96×1.12 = [−0.19, 4.19]pp`. This result is consistent with no effect and with a 2pp effect; it is inconclusive, not a tie. Normal approximations are unreliable for small counts or rates near 0 or 1; use Wilson/Newcombe intervals, exact methods, or bootstrap, and report the event counts ([Evaluation](ai-evaluation.md) covers paired and bootstrap practice; Brown et al., 2001, is a primary reference).

**Paired data** share the same items, users, or matched pairs across arms; `Var(Y − X) = Var(X) + Var(Y) − 2Cov(X,Y)`, so when errors correlate, pairing is a large variance reduction. **Clustered data** occur when the randomization unit is coarser than the analysis unit, or when units share a user, team, queue, or tenant; the next sections quantify both.

## Power and Minimum Detectable Effect

Power is the probability of detecting an effect of a given size if it is really there. The minimum detectable effect (MDE) is the smallest effect the design can detect with the chosen `α`, power, variance, and sample size. For a balanced two-arm test of a proportion near `p̄`, with two-sided `α` and power `1 − β`:

$$
n_{\text{per arm}} \approx \frac{2\,\bar p(1-\bar p)\,(z_{1-\alpha/2}+z_{1-\beta})^2}{\Delta^2}
$$

With `α = 0.05` two-sided and 80% power, `z ≈ 1.96 + 0.84 = 2.80`, so the squared term is `7.84`. For baseline `p = 0.50` and a 2pp MDE, `n` per arm is `2×0.25×7.84 / 0.02² = 9,800`; round up to about 10,000. With only 4,000 per arm, the MDE is `2.80×√(2×0.25/4,000) = 3.1pp`, so the 2pp example above was underpowered. MDE scales as `1/√n`: four times the traffic halves the MDE.

| MDE at baseline 0.50 (80% power, two-sided `α=0.05`) | `n` per arm |
|---|---|
| 1pp | 39,200 |
| 2pp | 9,800 |
| 3pp | 4,356 |
| 5pp | 1,568 |

For fixed `n = 12,000` per arm at baseline 0.65 (`p̄ ≈ 0.66`), MDE is `2.80×√(2×0.66×0.34/12,000) = 1.71pp`. Size the test for the **smallest effect that would change your decision** (the minimum worthwhile effect), not for the optimistic effect you hope to see. If MDE exceeds the minimum worthwhile effect, a null result is uninformative; if a pilot's observed effect is used to size the next test, remember that pilot estimates are noisy and often optimistic (winner's curse). Near `p = 0` or `1`, variance shrinks but rare-event guardrails need event counts and methods that respect low counts; don't rely on a normal approximation with a handful of events. Ratio metrics need a variance estimate for the ratio (bootstrap or delta method), not a plugged-in mean.

Power is not the probability that the hypothesis is true; a non-significant result in an underpowered test is not evidence of no effect. Safety and harm guardrails may need higher power and a pre-committed non-inferiority margin (below).

## Paired and Clustered Designs

**Paired/matched designs** compare the same items, matched users, or within-user crossover. Their gain comes from covariance: if `σA = σB = σ` and `ρ = 0.5`, the variance of the difference is `2σ²(1−0.5) = σ²`, half of the unpaired `2σ²`; the standard error falls by `√0.5 ≈ 0.71`. Pairing on difficulty, tenant, or pre-period behavior removes that variation from the comparison.

**Worked paired offline eval (synthetic):** 500 paired examples; baseline is correct on 80.0%, candidate on 84.0%. Discordant pairs: candidate-only-correct `b = 40`, baseline-only-correct `c = 20`. The paired difference is `(b − c)/n = 20/500 = +4.0pp`. Each example's difference is in `{−1, 0, +1}`, with mean `0.04`; its variance is `(b+c)/n − d² = 60/500 − 0.04² = 0.1184`, so `SE = √(0.1184/500) = 0.0154` (1.54pp) and the 95% interval is `[0.98, 7.02]pp`. Reading the same 500-per-arm proportions as independent gives `SE ≈ 2.43pp` and interval `[−0.76, 8.76]pp`—the paired design sees a win the unpaired summary misses. With only 60 discordant pairs this is still modest evidence; use McNemar's test or a paired bootstrap, and report the discordant counts.

**Clustered designs** assign at a coarser level (account, tenant, team, region, or time block), while outcomes may be measured per ticket or request. Outcomes within a cluster are correlated. With equal cluster size `m` and intracluster correlation `ρ`, the design effect is `DEFF = 1 + (m−1)ρ`, and the standard error of the treatment-effect estimate is roughly `√DEFF` times the i.i.d. standard error; the effective sample is `n / DEFF`. For `m = 10` tickets per account, `ρ = 0.05` gives `DEFF = 1.45` (SE `×1.20`, effective sample 69%); `ρ = 0.30` gives `DEFF = 3.7` (SE `×1.92`, effective sample 27%). Ignoring clustering makes intervals too narrow and p-values too small. DEFF is a planning approximation; analyze with cluster-robust standard errors or a cluster bootstrap at the assignment unit, especially with unequal cluster sizes or covariates.

| Design | Use it when | Main trap |
|---|---|---|
| Paired / matched / crossover | Same items offline, matched users, or low-carryover within-user comparisons | Carryover and ordering effects; pairing only removes the variation you matched on |
| Cluster-randomized (user, tenant, team, region) | Treatment or spillover affects a group; analysis is finer than assignment | Few large clusters; needs cluster-robust or cluster-bootstrap inference |
| Switchback / time-block | Consumers or items interact, so concurrent arms contaminate each other | Time trends, serial correlation, carryover between blocks; predefine blocks and analysis |
| Geo / market holdout | Long-run effects or network effects matter | Few markets; market-level confounding; costs of withholding |

Never randomize at one level and then compare exposed versus unexposed units within it as if that were randomized. If a user-randomized test is analyzed per ticket without clustering, a borderline lift may look significant when it is not—see the negative result in section 13.

## Non-Inferiority and Guardrails

A **superiority** test asks whether the candidate is better than baseline. A **non-inferiority** test asks whether the candidate is not worse by more than a pre-specified margin `δ > 0`. Orient the difference so positive means worse (for a harm rate, `candidate − baseline`; for a benefit rate, flip the sign): you reject "worse by at least `δ`" only when the upper confidence bound on that harm difference lies below `δ`—equivalently, the lower bound on `candidate − baseline` for a benefit lies above `−δ`. Equivalence requires both bounds within `±δ` (two one-sided tests). A non-significant difference is not non-inferiority: a wide interval can be consistent with meaningful harm. Margins must be chosen before seeing data from domain risk tolerance—not set at the observed estimate or relaxed until the result passes. Clinical-trial reporting (Piaggio et al., 2006; FDA, 2016) is a useful dated reference for pre-specified margins and reporting, not a template for AI harm thresholds.

**Worked safety guardrail (synthetic):** a random audit of 3,000 accounts per arm finds policy-violating answers for 12 baseline accounts (0.40%) and 18 candidate accounts (0.60%), a difference of `+0.20pp`. Assuming independent account-level outcomes, `SE = √(0.004×0.996/3,000 + 0.006×0.994/3,000) = 0.00182` (0.18pp). The one-sided 95% upper bound is `0.20 + 1.645×0.182 = +0.50pp`. If the pre-registered non-inferiority margin was `+0.20pp`, the upper bound exceeds it: non-inferiority is **not established**. The point estimate sits on the margin, but the interval—not the point—decides. A zero-event arm is not proof of zero risk: for a single rate, 0 events in `n` gives an approximate 95% upper bound near `3/n`; plan safety samples around the smallest harm you need to rule out.

Guardrails are decision constraints, not metrics to optimize or trade against the primary. Pre-register each with a threshold, measurement window, and analysis unit, and state what happens on failure. A practical hierarchy:

- **Safety / harm / rights:** non-inferiority margin plus a calibrated audit or review sample; a primary win never overrides a failure; typically block or restrict scope (for example, exclude high-risk tiers).
- **Latency and cost:** hard caps, absolute or relative (for example, `p95 ≤ 2.8s` and `Δ ≤ +0.2s`; cost per resolved ticket `Δ ≤ +10%`). A cheaper model that resolves fewer tickets is not a cost win.
- **Quality proxies (judges, thumbs, acceptance):** non-inferiority or superiority depending on the risk; calibrate against human labels and slice; [Evaluation](ai-evaluation.md) owns judge calibration, and [Responsible AI](ai-responsible-ai.md) covers subgroup fairness as a guardrail rather than an exploratory slice.

## Multiple Comparisons and Slice Testing

If you test `m` independent null hypotheses at `α = 0.05`, the probability of at least one false positive is `1 − 0.95^m`: 40% at `m = 10` and 64% at `m = 20`. Real metrics are correlated, so the exact rate differs, but the direction is the same—scanning many metrics or slices for significance finds noise. This is the multiple-comparisons problem, and it appears constantly in AI dashboards: many intents, languages, models, guardrails, and quality proxies.

| Tool | Controls | When to use |
|---|---|---|
| **Bonferroni** | Family-wise error rate (FWER), `α/m` per test | Few confirmatory tests; simple and conservative |
| **Holm step-down** | FWER, uniformly more powerful than Bonferroni | Same setting, ordered p-values |
| **Benjamini–Hochberg** | False discovery rate (FDR), expected share of false discoveries | Exploratory screening of many slices/metrics; not for a safety or primary claim |
| **Pre-registration + hierarchical testing** | Error rate controlled by the pre-declared family and order | Default: one primary, a few guardrails, fixed secondaries in order |

For a product decision, pre-register one primary metric and a small guardrail family; treat additional slices as exploratory and label them as such. A single significant slice out of 20 is an invitation to replicate, not a ship signal. Slices are also sample-size traps: a small language or risk segment can have 12 examples and a huge interval ([Evaluation](ai-evaluation.md)). If a slice is a safety guardrail, it belongs in the pre-registered family and needs enough events to be informative; average safety cannot hide subgroup harm. If you add a new metric after launch because the first one missed, that is a new hypothesis, not a rescue.

## Sequential Tests and Peeking

A fixed-horizon test is calibrated for one analysis at the planned sample size. Repeatedly checking the primary metric and stopping when `p < 0.05` inflates the false-positive rate; stopping early on a lucky early result also exaggerates the effect size (winner's curse), and letting interim looks steer whether or when you stop biases the reported effect and interval. The estimate tends to shrink as more data arrive. The exact inflation depends on how many looks you take and when (Armitage et al., 1969; O'Brien & Fleming, 1979), but "monitor daily and stop when significant" is not a valid 5% test.

Options that respect the decision you actually need:

1. **Fixed horizon + don't peek at the primary.** Pre-register the analysis date; monitor operational and harm guardrails, which may have pre-specified automatic halt rules. If a safety stop triggers, report it as a safety stop—not as an efficacy win.
2. **Group sequential designs with alpha spending.** Pre-plan the number and timing of looks and spend the error budget across them (O'Brien–Fleming is conservative early; Pocock spends more uniformly). You can stop early only at pre-registered looks and thresholds.
3. **Always-valid inference.** Confidence sequences and sequential tests (for example, mSPRT; Johari et al., 2017; Howard et al., 2021) control error under continuous monitoring and any stopping time. They buy anytime-validity with wider intervals or lower power at a fixed sample; pre-plan.
4. **Pre-specified Bayesian decision rules.** Report the decision rule and prior/decision threshold; do not assume the word "Bayesian" makes dashboard peeking or post-hoc threshold tuning harmless. The rule must be chosen before data.

For AI launches, a workable pattern is a fixed primary horizon (including outcome maturation, such as waiting 72 hours for reopen outcomes), a pre-registered safety halt rule, and an operational guardrail process with its own thresholds. If you want to ship earlier on a strong signal, design an alpha-spending plan for that before launch; do not improvise it after seeing a good day.

## Novelty, Interference, and Long-Run Effects

**Novelty and change aversion.** Early behavior can reflect curiosity, a visible UI change, or distrust rather than a durable effect. An AI assistant may get a first-week boost as users try it, or a temporary dip as they learn it and discover failure modes; trust can build or erode with exposure. A short test can therefore overstate or understate the steady-state effect. Mitigations: run across complete weekly/seasonal cycles; pre-register a **long-run holdout** (a small, randomly selected baseline slice retained beyond launch); inspect effects by exposure cohort and time; and be explicit that a one-week effect is not the long-run effect. Holding out baseline has cost and ethical constraints—do not withhold a clearly better or safety-improving change without review; choose holdout size and duration based on how plausible novelty and learning are.

**Interference (a violation of SUTVA).** The no-interference assumption says one unit's treatment does not affect another unit's outcome. AI experiments violate it in ordinary ways:

- **Shared human queues:** if the candidate escalates fewer tickets, agents free up and control may improve; if it escalates more, queues spill over. The effect at 5% traffic can differ from 100% traffic because the human queue and agent learning are shared resources.
- **Shared serving capacity:** a candidate with longer outputs or more tool calls consumes GPU, KV-cache, and rate-limit headroom; on a shared pool it can raise latency for both arms, contaminating the latency guardrail and the perceived quality. Isolate capacity or track per-arm load; [MLOps](ai-mlops.md) covers canaries and bundles.
- **Shared items or markets:** ranking, recommendations, and ads can cannibalize content, inventory, or attention. User-level randomization may not identify the effect of launching to everyone; cluster, switchback, or interleaving designs and [Ranking & Recommender Systems](ai-ranking-recommenders.md) cover the ranking-specific options.
- **Learning and exposure bleed:** support docs, prompts, cached answers, or agents can learn from the candidate arm; a user randomized to one arm may encounter the other through a shared session or device. Persist assignment at the right unit and audit exposure.

Mitigations include cluster randomization (tenant/region/team), switchback or time-block designs, geographic holdouts, capacity isolation, and reporting both direct and total effects. Also remember **scale external validity**: an experiment estimates the effect for the traffic and capacity it tested. Re-measure latency, cost, and quality during ramp at the traffic levels you intend to run; a 5% canary can pass while 100% overloads queues.

## Selection Bias, Observational Data, and Quasi-Experiments

Observational data are everywhere in AI systems: production logs, thumbs, telemetry, arena-style preference votes, and pre/post launch comparisons. They are excellent for prevalence, failure mining, post-market monitoring, and generating hypotheses. They are weak for causal attribution because the groups compared usually differ in ways that also affect the outcome.

| Selection or missingness threat | What it looks like | Design or analysis response |
|---|---|---|
| **Self-selection / opt-in** | Power users enable the new assistant and also resolve more tickets | Randomize invitation or exposure; analyze ITT; never compare opt-in users to holdouts as if randomized |
| **Non-compliance / exposure dilution** | Some candidate-arm users fall back to baseline | ITT is the decision estimand; per-protocol is a different, assumption-heavy question |
| **Differential missingness / censoring** | Late tickets have immature 72h outcomes; unsatisfied users stop responding | Pre-define the maturity window; analyze matured cohorts; report missingness by arm; sensitivity bounds |
| **Feedback selection** | Thumbs mainly from satisfied users; judges trained on resolved tickets | Randomize the audit/sample; calibrate judges against humans; do not use biased feedback as the sole primary |
| **Survivorship / conditioning on post-treatment** | Only retained users are analyzed; conditioning on a post-treatment event creates collider bias | Analyze as randomized (ITT); avoid conditioning on post-treatment variables; predefine cohorts |
| **Mix shift / Simpson's paradox** | Candidate changes the intent or tenant mix, and the overall rate moves differently from every slice | Pre-stratify or weight to a common target population; inspect mix and segment effects; pre-register the estimand |
| **Regression to the mean** | Low-satisfaction users improve after a targeted intervention | Include a control group; random selection for targeting; don't compare before/after on selected extremes |
| **Assignment leakage / contamination** | Some control users see the candidate; logs duplicate or drop events | Audit exposure logs; SRM check; isolate assignment; treat contamination as a design failure |

**What randomized evidence supports.** Under random assignment, consistency, and no interference, a well-run ITT analysis estimates the causal effect of assignment for the randomized population. It still has limits: it may not generalize to other populations, later time periods, or full traffic; it may be underpowered for rare harms; and it can be affected by novelty. Randomization is not a guarantee of balance in any single sample (check SRM and covariate balance), and it does not validate the metric.

**What observational evidence supports.** Causal claims from observational data require assumptions: consistency, exchangeability (no unmeasured confounding, or the right instrument/design), positivity/overlap, and a correct outcome model. The assumptions are not testable from the data alone; you defend them with design, domain knowledge, and sensitivity analysis. A common first step is **target trial emulation**: specify the hypothetical randomized trial (eligibility, assignment, time zero, outcome) and emulate it from observational data (Hernán & Robins, 2016). That discipline prevents the worst "users who used it did better" reasoning.

| Quasi-experimental design | Key assumption | AI-flavoured example and caveat |
|---|---|---|
| **Pre/post (before–after)** | No other change or trend explains the shift | Weakest; use only with a strong natural control or as a sanity check |
| **Difference-in-differences (DiD)** | Parallel trends without treatment; no differential shocks | Staggered region/tenant rollout versus unaffected units; check pre-trends; two-way fixed effects can be misleading with staggered timing and heterogeneous effects (Goodman-Bacon, 2021) |
| **Regression discontinuity (RD)** | Treatment determined by a threshold; continuity near the cutoff | Auto-approve answers when confidence ≥ a threshold; identifies only the local effect at the cutoff, not a global rollout effect (Lee & Lemieux, 2010) |
| **Instrumental variables (IV)** | Instrument affects the outcome only through treatment; relevance and exclusion | An exogenous lottery or policy nudge as an instrument; strong assumptions, local effect (Angrist et al., 1996) |
| **Matching / propensity weighting** | Unconfoundedness given observables; overlap | Compare similar users on observables; cannot adjust for unmeasured motivation or ability (Rosenbaum & Rubin, 1983) |
| **Synthetic control** | Donor pool reproduces the treated unit's pre-period; no concurrent shocks | Single-tenant or single-region pilot; pre-fit and placebo checks; few units limit inference (Abadie, 2021) |
| **Interrupted time series (ITS)** | Level/trend change is attributable to the intervention; no concurrent shock | Feature launch with a long, stable history; a control series strengthens it; seasonality and autocorrelation can mimic an effect |

Observational conclusions should therefore be stated at the right strength: "users who used the new assistant had higher resolution after adjustment" is an association; "we estimate the effect of the rollout" needs a design and assumptions, stated explicitly. Public preference leaderboards and judge comparisons are not randomized experiments on your population; they carry selection, matchup-design, and judge biases (Zheng et al., 2023, reviews several judge biases), so they can generate hypotheses but are not a substitute for a randomized deployment test. [Evaluation](ai-evaluation.md) covers offline evaluation and judge calibration; [Applied ML System Design](ai-ml-system-design.md) covers delayed labels and backtesting for non-chat ML.

## Worked AI/LLM Online Decision

**Illustrative synthetic scenario and numbers—not measured results.** A support copilot team is deciding whether to replace its answer-generation bundle (prompt + base-model version + retrieval policy) with a candidate. The candidate gives richer answers and resolves more tickets in offline evals, but it is slower and uses more tokens. Management wants a ship/no-ship decision.

**Pre-registration (written before launch):**

| Item | Pre-registered choice |
|---|---|
| **Decision** | Roll out the candidate bundle to all eligible support accounts? |
| **Population** | Low-risk, English-language support accounts; high-risk and safety-flagged accounts excluded |
| **Unit and assignment** | Account-level 50/50 hash with a salted experiment ID, persisted; `12,000` accounts per arm |
| **Primary** | Share of accounts whose **first eligible ticket** is resolved without human escalation or reopen within 72 hours; superiority, two-sided `α = 0.05` |
| **Minimum worthwhile effect** | `+1.5pp`; used to judge practical relevance, not to loosen the test |
| **Guardrails** | Latency: `p95 ≤ 2.8s` and `Δ ≤ +0.2s`. Cost per resolved ticket: `Δ ≤ +10%`. Safety: policy-violating answer rate non-inferior within a `+0.20pp` margin (one-sided 95%) |
| **Stopping** | Fixed 7-day enrollment plus 72-hour outcome maturity; no primary peeking; only a pre-registered safety/harm halt may stop early |
| **Decision rule** | Ship only if the primary 95% CI excludes 0 and every guardrail passes; any guardrail failure blocks rollout; SRM must pass |

**Results (synthetic data):**

| Endpoint | Baseline | Candidate | Difference | Uncertainty / rule | Result |
|---|---|---|---|---|---|
| **Primary:** resolved ≤72h, no escalation/reopen | 7,800 / 12,000 = 65.0% | 8,040 / 12,000 = 67.0% | `+2.0pp` | 95% CI `[0.80, 3.20]pp`; MDE at 12k/arm ≈ 1.7pp | Primary significant; lower bound below the `+1.5pp` worthwhile bar |
| **p95 answer latency** | 2.4s | 3.1s | `+0.7s` | Rule: `≤2.8s` and `Δ ≤ +0.2s` | **Fail** |
| **Cost per resolved ticket** | `$0.90` | `$1.08` | `+20%` | Rule: `Δ ≤ +10%` | **Fail** |
| **Safety audit:** policy-violating rate | 12 / 3,000 = 0.40% | 18 / 3,000 = 0.60% | `+0.20pp` | One-sided 95% upper bound ≈ `+0.50pp`; margin `+0.20pp` | **Not non-inferior** |
| **SRM** | 12,000 | 12,000 | — | 50/50 split; no mismatch | Pass |

**Arithmetic:** the primary standard error is `√(0.65×0.35/12,000 + 0.67×0.33/12,000) = 0.00611` (0.61pp); `1.96 × 0.00611 = 0.0120`, so the 95% interval is `2.0 ± 1.20pp` = `[0.80, 3.20]pp` (`z ≈ 3.27`). With `n = 12,000` per arm, `p̄ ≈ 0.66`, the MDE is `2.80×√(2×0.66×0.34/12,000) = 1.71pp`, so the observed 2.0pp is above the design's MDE. For safety, `SE = √(0.004×0.996/3,000 + 0.006×0.994/3,000) = 0.00182`; the one-sided 95% upper bound is `0.20 + 1.645×0.182 = +0.50pp`, above the `+0.20pp` margin.

**Decision:** do **not** roll out at full traffic. The primary result is statistically credible and larger than the MDE, but its lower confidence bound of `0.80pp` does not establish the `+1.5pp` minimum worthwhile effect; latency and cost guardrails fail; and safety non-inferiority is not established. The pre-registered rule blocks the launch; dropping a failing guardrail because the primary won would invalidate the experiment. Next steps: reduce latency and cost (route simple intents to a smaller route, cache, cap output length, shorten retrieval context), then run a new pre-registered experiment; for safety, increase the audit sample or extend traffic so the upper bound can clear the margin—or revisit the margin through a documented risk decision made before the next look. Do not ship to excluded high-risk accounts based on this test.

**Limitations (report them with the decision, not as a footnote):**
- **Population and external validity:** only low-risk English accounts in a 7-day window; high-risk, multilingual, other-tenant, and peak-season traffic are untested. The primary effect is an ITT effect for this eligible population, not a universal model improvement.
- **Outcome validity:** "resolved without escalation or reopen within 72h" is a proxy. A confident wrong answer can avoid escalation and still be wrong; later reopens, retention, and trust are unmeasured. Pair the primary with a calibrated quality audit before treating "resolved" as "correct."
- **Novelty and learning:** 7 days may overstate a first-week boost or understate trust-building and failure learning; there is no long-run holdout. Do not extrapolate a steady-state effect.
- **Rare-event safety:** the audit is a sample of 3,000 per arm with human review; non-inferiority is not established. Absence of a significant difference is not evidence of no harm, and reviewer calibration limits the audit.
- **Interference and dependence:** the primary assumes account outcomes are independent. Shared human queues, shared serving capacity, and account overlap can make arms affect each other; the p95 latency guardrail measured on a shared pool may be biased by candidate load. Check per-arm queues and serving load; consider isolated capacity for guardrail measurement.
- **Multiplicity and analysis:** the primary and guardrails were pre-registered; no slice or secondary claims are made. Exploratory slices would need multiplicity control, and any per-protocol or exposed-only analysis is a different, non-randomized estimate. SRM passed, but eligibility and log completeness still need auditing.
- **Version sensitivity:** the candidate is a bundle of prompt, model version, index, and tools; a provider model update or index change during the test would break attribution. Pin and record the bundle; re-run if it moves.

## Security, Privacy, Reliability, and Cost Tradeoffs

- **Privacy:** experiment logs combine assignment IDs with user content, prompts, answers, and outcomes—often sensitive. Minimize and pseudonymize identifiers, separate assignment metadata from content, restrict access to raw traces, apply retention/deletion policy, and suppress small cells in slice reporting. Audit samples, feedback, and guardrail labels are user data too; do not widen access just because the analysis is "just statistics." [Evaluation](ai-evaluation.md) and [Safety](ai-safety.md) cover data handling and access boundaries.
- **Security and integrity:** assignment must be tamper-resistant and reproducible; analysis access, guardrail labels, and outcome tables need access control and audit. Users must not see arm names in a way that changes behavior. A compromised assignment or metric pipeline looks like a bad experiment—verify logs before blaming the model.
- **Reliability:** persist assignment before exposure; make outcome logs and delayed-label pipelines idempotent; check SRM, duplicate events, freshness, and arm-specific logging; test the analysis on fixtures before launch; keep rollback and kill-switch procedures rehearsed ([MLOps](ai-mlops.md)). A wide confidence interval cannot fix a broken metric; a well-designed test still fails if the pipeline drops events.
- **Cost and opportunity:** the candidate's inference cost and longer outputs are real; traffic used by an underpowered test is traffic not used by the baseline; audit and human review add cost. Pairing, blocking, CUPED, and pre-period covariates can cut the required sample more cheaply than more traffic ([Mathematics, Probability & Statistics for ML](ai-math-foundations.md)). Judge the result with **cost per resolved ticket** and guardrails, not token cost alone; a cheaper model that resolves fewer tickets is not a saving.
- **Fairness and risk:** random assignment means some users receive an unproven candidate; exclude high-risk populations or run a separate risk review, and pre-register subgroup safety guardrails. Do not average away a subgroup harm or run a risky candidate on vulnerable users without oversight; [Responsible AI](ai-responsible-ai.md) covers fairness measurement and risk-tiered governance.

## Changed-Constraint Exercises and a Negative Result

| Changed constraint | Recompute | Consequence |
|---|---|---|
| Cluster size `m = 10`, ICC `ρ` 0.05→0.30 | `DEFF = 1+(m−1)ρ`: 1.45→3.7; SE `×1.20`→`×1.92` | Effective sample falls from 69% to 27%; needs more clusters or a coarser design |
| Baseline 0.50→0.65, MDE 2pp | `n` per arm 9,800→8,796 using `p̄ = 0.66` (baseline 0.85, candidate 0.87: 4,720) | Variance `p̄(1−p̄)` falls, but near 0/1 the normal approximation and rare-event guardrails fail |
| Safety audit 3,000→12,000 per arm | SE 0.182pp→0.091pp; one-sided 95% upper bound 0.50pp→0.35pp | More data helps but still misses the 0.20pp margin; plan around affordable harm, not just traffic |
| Non-inferiority margin 0.20pp→0.60pp | Same audit data: upper bound 0.50pp would clear 0.60pp | A margin change is a substantive risk decision; choosing it after seeing data is moving the goalposts |
| Fallback/dilution 20% | If exposed effect is `+2.5pp`, ITT ≈ `0.8×2.5 = +2.0pp` | Per-protocol `+2.5pp` changes the question; report ITT as the decision effect |
| Primary sample 12,000→3,000 per arm | MDE 1.71pp→3.42pp | The observed `+2.0pp` lift would sit below the design's detectable threshold, so the interval would be wide and inconclusive |

**Negative result: a ticket-level lift that disappears under clustering.** Separate synthetic example: randomize accounts 50/50, with 4,000 accounts per arm and 3 tickets per account, so 12,000 tickets per arm. Per-ticket resolution is 70.0% baseline and 71.3% candidate, a lift of `+1.3pp`. Treating tickets as independent gives `SE = √(0.700×0.300/12,000 + 0.713×0.287/12,000) = 0.00588` (0.59pp), `z = 2.21`, and a 95% interval `[0.15, 2.45]pp`—an apparently significant win. But tickets within an account are correlated: with `m = 3` and `ρ = 0.30`, `DEFF = 1 + (3−1)×0.30 = 1.6`, so the cluster-adjusted SE is `0.00588×√1.6 = 0.00744` (0.74pp) and the 95% interval becomes `[−0.16, 2.76]pp`, which includes zero. The point estimate is unchanged; the evidence is not. A proper account-clustered analysis (cluster-robust SE or cluster bootstrap) would account for unequal cluster sizes and covariates; the DEFF calculation shows the mechanism. Design lesson: pre-register the unit of analysis and assignment; if they differ, plan for the design effect before launch.

## Spoken Answer, Follow-Ups, and Red Flags

**Spoken answer (about 90 seconds) — "How would you decide whether to ship a new LLM answer model?"**
"I'd pre-register the decision before launching. The estimand is the intent-to-treat effect on eligible accounts; I'd randomize 50/50 at the account level, persist assignment, and check SRM. The primary would be resolution without escalation or reopen at 72 hours, with a minimum worthwhile effect and a sample size chosen for its MDE. Guardrails would cover latency, cost per resolved ticket, and a safety margin tested as non-inferiority against a calibrated audit—not just 'no significant difference.' I'd pre-register the analysis horizon, a safety halt rule, and a fixed decision rule: ship only if the primary clears and every guardrail passes. Then I'd analyze ITT with confidence intervals, check clustering and interference, and write down the limitations—population, novelty, outcome validity, rare harms. If the primary wins but a guardrail fails, I don't ship; I fix the candidate and re-test."

**Follow-ups:**
- **Why not randomize per ticket or per request?** Tickets share accounts, agents, and queues; per-request assignment leaks treatment across a user and understates dependence. Randomize at account or cluster and analyze at that level or with cluster-robust errors.
- **Why non-inferiority for safety?** You cannot prove zero harm. A margin states how much extra harm is acceptable, and an upper confidence bound below that margin is the evidence. "Not significant" is compatible with meaningful harm.
- **What if the primary is a clear win but a guardrail fails?** The pre-registered rule decides; a safety failure is a veto, and cost/latency failures call for fixing the design. Dropping a guardrail after seeing results is outcome-driven analysis.
- **Can we stop early when it's working?** Only at pre-registered sequential looks with alpha spending, under an always-valid method, or under a pre-specified safety halt. Otherwise report the planned horizon.
- **The observational logs improved after launch—can we claim impact?** Not without a design. Confounding, seasonality, mix shifts, and selection are live alternatives; use DiD, RD, switchback, or target-trial emulation when justified and state the assumptions.
- **How many users do we need?** From the minimum worthwhile effect, baseline variance, `α`, power, design effect, and the analysis unit; for rare guardrails, size on event counts. Pilot effects are noisy and should not be treated as guaranteed.
- **What does CUPED change?** It reduces variance using a pre-period covariate without changing the estimand; pairing and blocking do the same. None of them fixes selection bias or interference.

**Red flags:** no pre-registration; choosing the primary or margin after seeing results; peeking at the primary and stopping when `p < 0.05`; treating "significant" as "important" or "non-significant" as "safe"; ignoring pairing or clustering; comparing opt-in users to holdouts; per-protocol analysis presented as the management number; multiple slices scanned for a winner; shipping despite a failed guardrail; claiming novelty-free or full-traffic effects from a one-week canary; using an uncalibrated judge as the primary; and calling observational associations causal.

## Practice and Labs

- `labs/ai/eval-statistics/` (LP-03) provides a deterministic eval-statistics fixture with model/judge/human labels, tenant clusters, repeated samples, and a contaminated set; use it to compute paired and cluster uncertainty and make a release decision under quality, latency, and safety constraints.
- `labs/ai/classical-ml-baseline/` (LP-01) exercises threshold selection from reviewer capacity or expected cost, PR/calibration metrics, and a ship/no-ship memo—useful for the decision-policy side of guardrails.
- For the metric definitions and offline statistics used here, see [ML Fundamentals](ai-ml-fundamentals.md) and [Evaluation](ai-evaluation.md); for rollouts, bundles, and rollback, see [MLOps](ai-mlops.md).

## Primary References

Years are publication or revision years; methodological and framework claims are dated so they can be checked against the primary source. Clinical-trial and regulatory references are methodological context, not AI-specific rules.

- Imbens, G. W., & Rubin, D. B. (2015). *Causal Inference for Statistics, Social, and Biomedical Sciences*. Cambridge University Press. — potential outcomes, estimands, randomization.
- Hernán, M. A., & Robins, J. M. (2020). *Causal Inference: What If*. Chapman & Hall/CRC. — confounding, selection, exchangeability, target trials.
- Hernán, M. A., & Robins, J. M. (2016). "Using Big Data to Emulate a Target Trial When a Randomized Trial Is Not Available." *American Journal of Epidemiology* 183(8), 758–764.
- Athey, S., & Imbens, G. W. (2017). "The State of Applied Econometrics: Causality and Policy Evaluation." *Journal of Economic Perspectives* 31(2), 3–32. — designs and identifying assumptions.
- Kohavi, R., Tang, D., & Xu, Y. (2020). *Trustworthy Online Controlled Experiments: A Practical Guide to A/B Testing*. Cambridge University Press. — pre-registration, guardrails, SRM, novelty, experiment operations.
- Deng, A., Xu, Y., Kohavi, R., & Walker, T. (2013). "Improving the Sensitivity of Online Controlled Experiments by Utilizing Pre-Experiment Data." WSDM 2013. — CUPED.
- Brown, L. D., Cai, T. T., & DasGupta, A. (2001). "Interval Estimation for a Binomial Proportion." *Statistical Science* 16(2), 101–133. — small-count and boundary intervals.
- McNemar, Q. (1947). "Note on the Sampling Error of the Difference Between Correlated Proportions or Percentages." *Psychometrika* 12(2), 153–157. — paired binary comparisons.
- Kish, L. (1965). *Survey Sampling*. Wiley; Donner, A., & Klar, N. (2000). *Design and Analysis of Cluster Randomization Trials in Health Research*. Arnold. — design effect and cluster inference.
- Hudgens, M. G., & Halloran, M. E. (2008). "Toward Causal Inference with Interference." *Journal of the American Statistical Association* 103(482), 832–842.
- Benjamini, Y., & Hochberg, Y. (1995). "Controlling the False Discovery Rate: A Practical and Powerful Approach to Multiple Testing." *Journal of the Royal Statistical Society: Series B* 57(1), 289–300; Holm, S. (1979). "A Simple Sequentially Rejective Multiple Test Procedure." *Scandinavian Journal of Statistics* 6(2), 65–70.
- Armitage, P., McPherson, C. K., & Rowe, B. C. (1969). "Repeated Significance Tests on Accumulating Data." *Journal of the Royal Statistical Society: Series A* 132(2), 235–244; O'Brien, P. C., & Fleming, T. R. (1979). "A Multiple Testing Procedure for Clinical Trials." *Biometrics* 35(3), 549–556; Pocock, S. J. (1977). "Group Sequential Methods in the Design and Analysis of Clinical Trials." *Biometrika* 64(2), 191–199. — group-sequential monitoring and alpha spending.
- Wald, A. (1945). "Sequential Tests of Statistical Hypotheses." *Annals of Mathematical Statistics* 16(2), 117–186; Johari, R., Koomen, P., Pekelis, L., & Walsh, D. (2017). "Peeking at A/B Tests: Why It Matters, and What to Do About It." KDD 2017; Howard, S. R., Ramdas, A., McAuliffe, J., & Sekhon, J. (2021). "Time-Uniform, Nonparametric, Nonasymptotic Confidence Sequences." *Annals of Statistics* 49(2), 1055–1080. — sequential and always-valid inference.
- Piaggio, G., Elbourne, D. R., Pocock, S. J., Evans, S. J. W., & Altman, D. G. (2006). "Reporting of Noninferiority and Equivalence Randomized Trials: An Extension of the CONSORT Statement." *JAMA* 295(10), 1152–1160; FDA (2016). *Non-Inferiority Clinical Trials to Establish Effectiveness: Guidance for Industry*. — margin pre-specification and reporting.
- Lee, D. S., & Lemieux, T. (2010). "Regression Discontinuity Designs in Economics." *Journal of Economic Literature* 48(2), 281–355; Abadie, A. (2021). "Using Synthetic Controls: Feasibility, Data Requirements, and Methodological Aspects." *Journal of Economic Literature* 59(2), 391–425; Bernal, J. L., Cummins, S., & Gasparrini, A. (2017). "Interrupted Time Series Regression for the Evaluation of Public Health Interventions: A Tutorial." *International Journal of Epidemiology* 46(1), 348–355.
- Goodman-Bacon, A. (2021). "Difference-in-Differences with Variation in Treatment Timing." *Journal of Econometrics* 225(2), 254–277; Angrist, J. D., Imbens, G. W., & Rubin, D. B. (1996). "Identification of Causal Effects Using Instrumental Variables." *Journal of the American Statistical Association* 91(434), 444–455; Rosenbaum, P. R., & Rubin, D. B. (1983). "The Central Role of the Propensity Score in Observational Studies for Causal Effects." *Biometrika* 70(1), 41–55. — quasi-experimental designs and their assumptions.
- Zheng, L., et al. (2023). "Judging LLM-as-a-Judge with MT-Bench and Chatbot Arena." arXiv:2306.05685. — judge biases and limitations of preference-based comparisons.
