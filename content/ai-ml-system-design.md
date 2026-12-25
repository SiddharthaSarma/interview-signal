# Applied ML System Design — Interview Guide

Most AI system-design rounds now center on chat, RAG, and agents, yet many applied ML roles still design **decision systems**: a score feeds an action — approve or decline, alert or stay quiet, reorder or wait — and the hard parts are labels that arrive late or never, data that leaks across time, policies constrained by reviewer capacity, and behavior that changes once the model is deployed. A model that scores well but cannot be operated at the right threshold is not a system design.

> **Role, level, and prerequisites.** Senior ML engineer, applied scientist, or data scientist; Staff extends the same reasoning across teams, platforms, and risk tiers. Read after [ML Fundamentals](ai-ml-fundamentals.md) (baselines, leakage, classification metrics, thresholds, calibration), [MLOps](ai-mlops.md) (registries, feature pipelines, drift, human review, rollback), and [Evaluation](ai-evaluation.md) (uncertainty, slices, online experiments). Allow 45–55 minutes.
>
> **How it relates to other chapters.** [AI System Design](ai-system-design.md) covers the application-level method, cost estimation, fallbacks, and human review for LLM products. This chapter keeps those cross-cutting ideas and applies them to non-chat ML decisions; it links to MLOps and metrics material instead of re-deriving registries, drift taxonomies, staffing arithmetic, or metric definitions. [Experimentation & Causal Inference](ai-experimentation-causal-inference.md), [Data-Centric AI](ai-data-centric.md), and [Responsible AI](ai-responsible-ai.md) go deeper on experiments, labels, and fairness/oversight. Use the sibling [Ranking & Recommender Systems](ai-ranking-recommenders.md) chapter for that specialist track.

## Learning contract

| You should be able to | Evidence you can produce |
|---|---|
| Frame a decision problem before naming a model | Who acts, on what cadence and latency, the cost of each error type, must-not-fail constraints, and the review budget — in units |
| Design validation that respects time, entities, and delayed labels | A timeline with training cutoff, label maturity, embargo, rolling-origin backtests, and a sealed retrospective holdout; why random k-fold would lie |
| Turn calibrated scores and costs into an operating policy | Three-way allow/review/block thresholds, expected cost per day, review-capacity constraint, and a marginal-value ordering for review slots |
| Specify features that survive the trip from pipeline to serving | Batch/stream/request-time feature table, freshness targets, point-in-time joins, defaults, and parity checks |
| Diagnose failure after deployment and keep it bounded | Drift, label-delay, and feedback-loop mechanisms; fallback ladder; what the retrospective holdout must re-check |

**Non-goals:** a catalog of model families or a tuning guide; derivations of calibration, confidence intervals, or causal estimators (see the linked chapters); legal or regulatory advice; re-teaching how to run review staffing or rollback (see [MLOps](ai-mlops.md)).

## The unit is a decision loop, not a model

A recommender ranks; a fraud system **decides**. The score is one input to a policy that is constrained by money, reviewer time, latency, and what happens to the label when the action changes the outcome. Draw the loop before drawing the model:

```mermaid
flowchart LR
    A["Decision and cost<br/>who acts, FP/FN cost, must-not"] --> B["Labels and clock<br/>what, when, how noisy"]
    B --> C["Validation<br/>time splits, backtest, sealed holdout"]
    C --> D["Features<br/>batch + stream, as-of joins"]
    D --> E["Model and calibration<br/>baseline, p, uncertainty"]
    E --> F["Policy<br/>allow / review / block"]
    F --> G["Deploy and observe<br/>drift, feedback, fallback"]
    G -. "labels, audits, overrides" .-> B
```

Four mental models carry most of the interview:

- **The score is not the decision.** A calibrated probability becomes value only after you apply a cost matrix and a capacity constraint. Two teams with the same AUC can need opposite thresholds.
- **Time is part of the schema.** Each feature and label has an event time and an availability time. If you cannot say when a value became knowable relative to the decision, you have a leak waiting to happen.
- **Actions change labels.** Blocking a transaction prevents the chargeback you would have used as a label; an alert sends a technician who resolves an issue and writes the label. Logged data is a *selected* sample of what your policy allowed you to see.
- **Capacity is a budget with a shadow price.** Reviewers, planners, and on-call engineers are not free; the marginal review is worth doing only while the expected loss it avoids exceeds its cost. More data does not fix a bad decision policy.

## The repeatable design framework

Use this order under time pressure. The output column is what a strong candidate states out loud, even if only in bullet form.

| Step | Questions to answer | State this output | Common failure |
|---|---|---|---|
| 1. Decision and costs | Who takes which action, on what cadence? What does an FP versus an FN cost? What is forbidden (never auto-decline, never miss a critical alert)? What is the review budget? | Action table, cost/benefit units, latency, volume, constraints | "We will maximize AUC" with no action or cost model |
| 2. Labels and clock | What exactly is the positive? Is it confirmed or proxy? When is it known? Is it censored, revised, or biased by the action? Who labels it? | Label spec with `event_time`, `label_time`, maturity window, noise | Using a column that is only populated after the outcome |
| 3. Splits and backtest | What is the prediction time? Which cutoffs, embargo gaps, entity groups, and sealed holdout? What is scored — cost at capacity, not just AUC? | Timeline sketch and backtest protocol | Random k-fold on temporal or repeated-entity rows |
| 4. Features and pipeline | Which features are batch, streaming, or request-time? What freshness does the decision need? How do you join as-of the decision and handle missing/late data? | Feature table with freshness target and default behavior | "Same SQL offline and online" with no parity check |
| 5. Model and calibration | What is the trivial baseline? Is the output a calibrated probability? Where are the important slices? | Baseline scorecard, reliability check, uncertainty | Skipping the rules/naive baseline; treating ranking AUC as probability quality |
| 6. Policy and capacity | Which thresholds follow from costs? Does review capacity bind? Which cases should reviewers see first? What is the queue's SLA? | Policy table with expected cost/day and capacity arithmetic | 0.5 threshold; filling review capacity with low-value cases |
| 7. Operate and degrade | What do you monitor, who responds, what happens when a feature, model, or queue fails? How do you roll out and roll back? | Monitor list, fallback ladder, runbook, rollout plan | Silent fail-open; retraining without a frozen holdout |
| 8. Retrospective | What sealed holdout and post-deploy audit prove the policy still works after labels mature? | Holdout report, missed-case review, threshold review date | Tuning on the holdout; declaring success before labels mature |

## Shared mechanics that apply to all three cases

The three cases later differ in labels, timeliness, and decision form, but they share the mechanics below. Get these right once and the cases become variations on a theme.

### Labels, clocks, and leakage-safe validation

**Point-in-time correctness.** For each row define the decision time `t_d`, the time each feature was knowable (`t_f ≤ t_d`, or more strictly the ingestion/availability time), and the label time `t_l`. Features must be joined as-of `t_d`; in training, reproduce the feature values that *would have been available then*, not the values a backfill produces today. Label leakage is anything derived from the outcome: a chargeback flag, a resolution status, a technician's repair note, a restated sales figure, or a feature computed over a window that ends after the decision.

**Why random splits fail.** Temporal leakage comes from aggregates that include the evaluation period; entity leakage comes from the same customer, device, or store appearing in train and test; duplicate/re-presented events blur the boundary; and horizon overlap means training labels are not known at the decision time. Prefer:

- **Walk-forward / rolling-origin backtests:** for cutoffs `t_0 < t_1 < …`, train only on data available at `t_i` and known at the label maturity, predict the next block, score it once labels mature. Report per-period results and the worst period, not just the mean.
- **Embargo gaps sized by the clock:** leave at least the label maturity (plus horizon or episode length where it matters) between the end of a training window and the start of an evaluation window. For a multi-month fraud dispute window, that gap is months, not hours; for a 14-day forecast with late restatements, it is the horizon plus settlement.
- **Grouping:** split by user, account, device, merchant, store, or machine where rows share an entity; split by incident episode for anomaly detection; never split consecutive rows of one series at random.
- **A sealed retrospective holdout:** freeze the most recent *matured* period — or a stratified random sample of matured decisions — and do not tune on it. Use it once to sign off the policy and again after deployment to check that labels, costs, and the action mix behaved as expected. "Retrospective" means you may look back at it after the fact; "holdout" means it was never part of model or threshold selection. With long-delayed labels, seal the holdout until maturity and state the lag.

**Backtest the decision, not just the score.** Score the policy the way production will run it: at each cutoff, pick the threshold from the training window, apply it to the next period, enforce the review-capacity constraint, and compute expected cost, recall at the review budget, calibration, and queue fill. Backtest overfitting is real when many models and thresholds are tried on the same history; pre-register the threshold and metric, count trials, and keep the sealed holdout ([Bailey et al., 2016](https://doi.org/10.21314/jcf.2016.322)). [ML Fundamentals](ai-ml-fundamentals.md) covers cross-validation and leakage mechanics; [Evaluation](ai-evaluation.md) covers contamination, slices, and uncertainty; [Experimentation & Causal Inference](ai-experimentation-causal-inference.md) covers why offline comparisons and randomized evidence answer different questions.

**Delayed labels need an explicit strategy.** Choose one and say why: (1) **wait for maturity** — stable and simple, but retraining and evaluation lag; (2) **model the delay** — delayed-feedback models on conversion/click labels condition on "not yet converted" and correct for it ([Chapelle, 2014](https://doi.org/10.1145/2623330.2623634); [Ktena et al., 2019](https://doi.org/10.1145/3298689.3347002)); (3) **proxy labels** — reviewer dispositions or interim reports for fast iteration only, validated against matured labels and never silently mixed in. Whichever you pick, exclude immature labels from evaluation, or you will grade yourself on the easiest cases.

### Features, pipelines, and training-serving consistency

A feature pipeline is a contract: the same definition must produce compatible values offline and online. [MLOps](ai-mlops.md) covers registries, versioning, and parity mechanisms; the design decisions below are what an interview expects you to choose.

| Mode | Typical use | Freshness | Failure to handle |
|---|---|---|---|
| **Request-time** | Amount, merchant, locale, device, stock/price, calendar, promo plan | Millisecond budget | Missing value must not silently become zero; validate schema |
| **Streaming window** | 1 h velocity, failed attempts, rolling sensor stats, session events, early sales signal | Seconds to minutes | Late/out-of-order events, duplicates, watermark lag, default when stale |
| **Batch snapshot** | 30/90 day account history, device graph, seasonal baseline, user embedding, promo calendar | Hours to days | Point-in-time snapshot, restatements, cutoff/timezone mismatch |

- **Batch features** are point-in-time snapshots: recompute from the immutable event log for each decision timestamp, not with today's partition cutoffs. If a late event arrives, it changes the snapshot only for decisions after it became available.
- **Stream features** need event-time windows, watermarks, deduplication, and known lateness bounds. A streaming job that computes "last 24 h" with processing time will disagree with the batch job that computes it with event time; the mismatch becomes a feature shift under load.
- **Training-serving parity** requires one definition (or a tested reimplementation) compiled to both paths, a model-to-feature signature so a model cannot serve with missing feature versions, and a sampled log of the exact feature values used at serving. Replay a day of traffic through the offline path and compare; alert on distribution divergence. Do not silently default a missing aggregate to `0`: "no history" (new account, new device) and "feature unavailable" (pipeline lag) have different risk meanings. Add an explicit missingness indicator or a separate fallback.
- **Unit and key discipline:** currency, timezone, day boundaries, unit of measure, primary key, deduplication of retried events, and label-derived columns kept out of the feature set. These are boring until they cause a 10× feature shift.

### Policy, thresholds, and review capacity

Convert the problem into expected cost per case. For a calibrated fraud probability `p` (see [ML Fundamentals](ai-ml-fundamentals.md) for calibration, and remember that thresholds are not portable across base rates):

| Action | Expected cost per case (illustrative units) | When it is best |
|---|---|---|
| Allow | `p × C_FN` | When `p` is low |
| Auto-block / auto-act | `(1 − p) × C_FP` (plus any non-linear fallout) | When `p` is high enough |
| Human review | `C_R + (1 − s) × p × C_FN + f × (1 − p) × C_FP` | When the case is ambiguous and capacity allows |

Here `s` is reviewer sensitivity to the positive class and `f` is the reviewer's false-block rate. With perfect review (`s = 1`, `f = 0`), the review cost is just `C_R`. The unconstrained thresholds follow from comparing the actions:

- Review beats allow when `p × C_FN > C_R`, i.e. `p > C_R / C_FN`.
- Review beats auto-block when `(1 − p) × C_FP > C_R`, i.e. `p < 1 − C_R / C_FP`.
- If review capacity is unavailable, compare allow and auto-block directly: auto-block wins when `p > C_FP / (C_FN + C_FP)`.

**Capacity turns a cost rule into a constrained allocation.** With `K` reviews per day, rank candidate cases by the expected loss saved relative to the *best automated alternative*:

`value of review = min(p × C_FN, (1 − p) × C_FP) − C_R` (with perfect review; substitute the reviewer-error terms from the table when they are non-zero)

Review is worth doing while that value is positive. It peaks where the two automated actions are equally bad — with the costs below, at `p = 6.25%` — not at the top of the score range: very high scores are cheap to auto-block, and very low scores are cheap to allow. When capacity binds, review the cases with the largest loss avoided per review slot; when no remaining candidate has positive value, leave capacity unused. The 1,500-review-slot negative result below is this rule in action. Review queue staffing, utilization, shrinkage, and SLA coverage are arithmetic on reviewer-hours-to-headcount covered in [MLOps](ai-mlops.md) — link it, do not re-derive it here.

#### Worked example: setting a three-way fraud policy

Assumptions are **illustrative, not measured**: 1,000,000 card-not-present transactions/day; base fraud rate 0.2% (2,000 frauds/day); a 100,000-transaction validation sample from one representative day (10% sample, same base rate) scaled ×10 to daily volume; `C_FN = $180` average net loss per missed fraud (chargeback and fees net of recovery); `C_FP = $12` expected friction and margin loss per declined legitimate transaction; `C_R = $4` per reviewed case; review capacity `K = 4,000` reviews/day; scores are calibrated probabilities; reviewers are assumed perfect in the base case. Peak bursts are a separate queueing check.

| Score band | Sample count (100k) | Sample frauds | Daily volume (×10) | Daily frauds | Precision |
|---|---|---|---|---|---|
| ≥ 0.95 | 200 | 150 | 2,000 | 1,500 | 75% |
| 0.90–0.95 | 250 | 40 | 2,500 | 400 | 16% |
| 0.70–0.90 | 1,500 | 8 | 15,000 | 80 | 0.53% |
| < 0.70 | 98,050 | 2 | 980,500 | 20 | 0.002% |
| **Total** | **100,000** | **200** | **1,000,000** | **2,000** | **0.2%** |

Per-case expected costs (USD) from the formulas above: top band auto-block `0.25 × $12 = $3.00` vs review `$4.00` vs allow `0.75 × $180 = $135`; middle band review `$4.00` vs auto-block `0.84 × $12 = $10.08` vs allow `0.16 × $180 = $28.80`; low band allow `$0.96` vs review `$4.00`; bottom band allow `≈$0.004`. The cost-derived review range is `2.22% < p < 66.7%`, and auto-block beats allow for `p > 6.25%`.

| Policy | What runs | Arithmetic (USD/day) | Total |
|---|---|---|---|
| P1: review all ≥ 0.90 | 4,500 candidates/day | Exceeds `K = 4,000` | Infeasible |
| P2: auto-block all ≥ 0.90 | Flagged 4,500; caught 1,900; missed 100 | FP `2,600 × $12 = $31,200`; FN `100 × $180 = $18,000` | **$49,200** |
| P3: auto-block ≥ 0.95, review 0.90–0.95, allow < 0.90 | Auto-block 2,000 (1,500 frauds, 500 legit); review 2,500 (400 frauds, 2,100 legit); missed 100 | FP `500 × $12 = $6,000`; review `2,500 × $4 = $10,000`; FN `100 × $180 = $18,000` | **$34,000** |
| P4: P3 plus fill 1,500 spare review slots from 0.70–0.90 | Next band averages 0.53% fraud | Adds `1,500 × ($4.00 − $0.96) = $4,560` | **$38,560** |

P3 beats P2 by $15,200/day because it stops declining 2,100 legitimate transactions in the middle band while still catching the same 400 frauds; it uses 2,500 of the 4,000 review slots. P4 shows why **review capacity is a ceiling, not a target**: the next band's expected fraud loss per allowed case is $0.96, below the $4 review cost, so spending the spare slots raises expected cost by $4,560/day. Check finer sub-bands before acting: the band average hides cases near 0.90 that may exceed the 2.22% review threshold. Also remember the 75% top-band precision rests on 200 sampled rows; its binomial 95% interval is roughly ±6 percentage points (SE ≈ 3.1%), so do not retune thresholds on smaller differences.

**Reviewer quality changes the answer.** If the 2,500 reviewed middle-band cases contain 400 frauds and 2,100 legitimate cases, a reviewer who misses 25% of frauds and wrongly blocks 2% of legitimate cases adds `100 × $180 = $18,000` in missed fraud and `42 × $12 = $504` in false blocks, for $52,504/day — worse than P2's $49,200. With the 2% false-block rate held fixed, the break-even fraud-miss rate is about 20% (`(49,200 − 34,504) ÷ (400 × $180) ≈ 0.204`). Measure reviewer sensitivity and false-block rate with seeded gold cases and audits ([MLOps](ai-mlops.md)); "human in the loop" is not automatically the cheapest action.

### Baselines, metrics, and uncertainty

- **Start from the simplest defensible baseline.** Rules, the current production policy, a mean or seasonal-naive forecast, or a shallow model on a few features. A complex model must beat that baseline on the same time-based splits and at the same capacity; a "lift" against a random baseline or against nothing is not evidence. Baselines also show whether the gain is real skill or just better calibration.
- **Choose metrics per stage and per action.** Classification metrics for the score (precision, recall, PR-AUC, calibration), cost and capacity metrics for the policy (cost/day, recall at review capacity, false-decline rate), and operational metrics for the queue and fallback. [ML Fundamentals](ai-ml-fundamentals.md) defines the metrics; [Evaluation](ai-evaluation.md) defines the evaluation discipline.
- **Put uncertainty on every claim.** The 75% top-band precision above comes from 200 sampled rows, whose binomial 95% interval is about ±6 percentage points; cost differences smaller than that are not decision-relevant. Bootstrap over accounts, devices, or incident episodes rather than rows when entity effects are correlated; report intervals and worst periods, and test sensitivity to `C_FN`, `C_FP`, `C_R`, and the selected threshold. Cost, delay, and reviewer-error inputs are estimates, not constants.
- **Localize failures before changing the model.** For a bad decision, ask in order: was the label wrong or censored; was a feature leaked or stale; did retrieval/feature assembly miss; was the score uncalibrated; was the policy or review capacity wrong; did reviewer error or a feedback loop distort the labels; was a fallback involved? Fix the earliest causal layer; a new model cannot repair a broken label clock.

### Evaluation, drift, feedback loops, and degraded behavior

- **Evaluate the whole decision:** cost/day, FN loss, false-decline rate, precision at the review capacity, calibration, review queue time, reviewer accuracy, and appeal/overturn rate. Slice by channel, amount, geography, new-versus-returning entities, and any protected or high-impact group (see [Responsible AI](ai-responsible-ai.md)). Use [ML Fundamentals](ai-ml-fundamentals.md) for the metrics and [Evaluation](ai-evaluation.md) for uncertainty and slice discipline; a single AUC cannot tell you whether the policy is affordable.
- **Monitor drift as a diagnosis, not a page:** `P(x)` changes (data drift), `P(label | x)` changes (concept drift), label delay or revision rate changes, and action mix shifts. Watch score and action distributions by slice, the chargeback/incident/error rate among *allowed* cases, override and fallback rates, and compare realized cost with the backtest. [MLOps](ai-mlops.md) owns drift taxonomy and response; here the point is that a green pipeline can hide a red policy.
- **Feedback loops are first-class failure modes:** actions change who gets labeled and when (blocked fraud can lose its chargeback label; investigated anomalies become labels; stocked-out sales vanish from demand). Mitigations include reviewer and third-party labels, randomized audits or exploration, logging the action and propensity, and evaluating on a sealed holdout or a deliberately randomized decision slice. Counterfactual or off-policy estimates require assumptions about overlap and unconfoundedness; treat them as evidence, not proof ([Experimentation & Causal Inference](ai-experimentation-causal-inference.md)).
- **Decide degraded behavior in advance:** if a feature or score is unavailable, what happens? Prefer a conservative fallback (rule-based policy, route to review, step-up verification, cap exposure) to silent fail-open, and never silently turn "feature unavailable" into "no history". Flag fallback decisions in logs and exclude or segment them in evaluation and reporting. If the review queue backs up, prioritize by expected loss avoided, communicate the SLA breach, and widen auto-block only within a pre-approved risk limit. Roll out model, feature, and policy changes as a versioned bundle through shadow/canary, with rollback triggers ([MLOps](ai-mlops.md) and [AI System Design](ai-system-design.md)). Every fallback needs its own eval and its own owner.

## Case 1 — Fraud and risk decisions

**Scenario (illustrative):** a payments risk team decides allow / review / decline for card-not-present transactions; the worked example above is this case. The framework fills in as follows.

| Element | Design for this case |
|---|---|
| **Requirements** | Three actions with different latency: auto-allow/decline inside the authorization path (illustrative target p95 ≤ 200 ms); review asynchronous with a 4-hour queue SLA; 1,000,000 transactions/day with a peak factor of about 3×; 4,000 reviews/day; appeal and adverse-action process; no auto-decline when scoring is unavailable; cost assumptions as above |
| **Labels** | Confirmed fraud from settled dispute/chargeback outcomes (not a customer complaint alone); `label_time` at dispute close, often weeks to months later; unresolved disputes are censored; friendly-fraud noise; reviewer verdicts arrive in hours but only for flagged cases. Treat the maturity window as a measured assumption and re-check current network and jurisdiction rules rather than hard-coding a number |
| **Leakage-safe splits** | Split by decision time; group by account, device, and merchant where correlated; embargo at least the dispute-maturity window before an evaluation period, or evaluate only matured cases; no post-decision columns (dispute status, issuer reason codes, chargeback flags); rolling-origin backtests across at least 6–12 months, including a seasonal peak |
| **Batch/stream features** | Batch: account tenure, 30/90-day spend and dispute history, merchant-category risk, device–account graph, as-of snapshots. Stream: 1 h/24 h velocity, failed authorisations, new device or IP, amount deviation from the user's baseline. Request-time: amount, currency, channel, merchant, BIN country. Target freshness: velocity ≤ 5 s, profiles ≤ 15 min, dispute aggregates daily and point-in-time |
| **Training/serving consistency** | Shared definitions for velocity and aggregates; event-time windows; dedupe retried authorisations; explicit "no history" indicator; feature signature; log served feature values and policy version; replay parity on sampled days. Never feed a dispute flag that exists only for older rows |
| **Backtesting** | Replay cutoffs; fit on data available at `t_i`; evaluate at `t_i + maturity`; score P3-style policies with the capacity constraint; report cost/day, recall at capacity, calibration, and queue fill per period; pre-register thresholds and count trials |
| **Thresholds and decision policy** | Worked example: auto-block ≥ 0.95, review 0.90–0.95, allow < 0.90; `p` from a calibrated model; re-derive thresholds when costs or base rate move; order review candidates by `min(p·C_FN, (1−p)·C_FP) − C_R`, not by raw score |
| **Reviewer capacity** | 4,000/day ceiling, 2,500/day used; peak coverage, shrinkage, and SLA staffing via [MLOps](ai-mlops.md); do not fill spare slots at negative expected value; QA reviewers with seeded gold cases; track miss rate, false-block rate, agreement, and overturn rate |
| **Evaluation** | Cost/day, fraud loss, false-decline rate, precision at review capacity, calibration, review SLA, reviewer accuracy, appeal/overturn rate; slices by channel, amount, region, new vs returning; uncertainty from the 200-row band (±6 pp) and from the few hundred daily reviews; label-maturity lag in every quality report |
| **Drift** | Attack and base-rate drift, new merchant categories, feature pipelines changing, dispute rules or delay changing; monitor allowed-transaction chargeback rate by band, score distribution, override and fallback rates; calibrate/re-tune vs retrain; adversary adapts to declines — review rules for overfitting to one attack |
| **Feedback loops** | Declined fraud never becomes a chargeback (labels disappear); auto-blocked cases are not reviewed; thresholds reshape which cases reviewers ever see. Use issuer/network reports, reviewer verdicts, randomized audit samples, and a sealed holdout; do not claim "fraud prevented" from a model score alone — that is a counterfactual claim needing a randomized or otherwise identified comparison |
| **Degraded behavior** | Score or feature outage: rule fallback (velocity plus merchant risk), or route to review/step-up verification; never treat missing history as zero risk; review backlog: prioritize by expected loss avoided and communicate SLA; cap exposure per merchant/channel and consider step-up instead of decline; roll back the policy bundle; flag fallback decisions and exclude them from model-quality slices until stable |
| **Retrospective holdout** | Seal a matured period — audits need wait for the dispute window — and score the chosen policy offline against deployed actions. Re-check label corrections, reviewer decisions, and action mix; revisit at each threshold review. Where production auto-blocked, realized labels are censored, so use a pre-agreed audited sample or issuer reports to fill the gap |

## Case 2 — Anomaly detection

**Scenario (illustrative):** 5,000 industrial machines send 60-second sensor telemetry; the operations center can triage 80 alerts/day at about 8 minutes each; there are roughly 6 confirmed actionable incidents/day; the team wants to surface incidents within 15 minutes and suppress noise. Precision at the alert budget matters more than a global precision average.

| Element | Design for this case |
|---|---|
| **Requirements** | Define "actionable incident" (failure precursor, leak, safety event) and the detection window; alert within ≤ 15 min of onset; NOC budget 80 alerts/day and paging cap; high recall for critical incidents, bounded false alarms; auto-mitigation only for pre-approved low-risk actions with a kill switch and audit, never unreviewed shutdowns; explainable evidence (which sensor, window, baseline) for triage; 5,000 devices × 60 s telemetry |
| **Labels** | Confirmed incident tickets/postmortems (delayed by investigation, hours to days), operator dispositions (true, false, known issue), maintenance windows as known negatives. Most telemetry is unlabeled; "no alert" does not mean "normal". Episodes have start/end and severity; label time is closure; a data gap can be a sensor outage or an incident. Treat this as weak, delayed, selected labeling |
| **Leakage-safe splits** | Split by time and by device; hold out future weeks and entire device models/sites; block contiguous episodes and add an embargo of the detection window; never split consecutive minutes at random; exclude post-incident evidence (repair logs, technician notes, replacement parts) from features; warm-up periods for baselines |
| **Batch/stream features** | Stream: rolling 1 m/5 m/1 h mean, variance, EWMA, residual vs expected, change-point score, cross-sensor disagreement, peer/site percentile, missingness. Batch: per-device baseline by hour-of-week, duty cycle and season, maintenance history, firmware, age. Freshness: windows seconds, baselines daily, maintenance plan as-of. Handle late and out-of-order telemetry with watermarks; backfill corrections |
| **Training/serving consistency** | Shared window definitions and timestamp/timezone handling; missing telemetry is a feature, not an imputed value; sensor calibration and unit changes; log the window state and baseline version used at scoring; replay parity; fall back to static bounds when a baseline is missing rather than silently declaring normal |
| **Backtesting** | Replay the event-time stream, generate alerts, apply dedupe/cooldown and NOC capacity, and evaluate episode recall within the detection window, alerts/day, time-to-detect, lead time, and missed incidents. Use seasonal periods and a sealed future period; compare against a static or seasonal-threshold baseline; count configurations tried |
| **Thresholds and decision policy** | Actions are suppress, ticket, page, or (low-risk) auto-mitigate. Set the threshold from alert budget and episode recall, not from a default score cutoff. With 6 incidents/day, catching 90% means 5.4/day; at 80 alerts/day that requires alert precision ≥ `5.4 ÷ 80 = 6.75%` at the budget. Rank alerts by expected impact × confidence, dedupe episodes, cap per device/site, and keep an auto-suppression cooldown |
| **Reviewer capacity** | 80 alerts/day × 8 min ≈ 10.7 reviewer-hours/day; shift coverage and queueing are separate from the daily average — use [MLOps](ai-mlops.md) for interval peaks and shrink; NOC triage is also your label source, so record dispositions and known-issue tags; sample unalerted cases for audit |
| **Evaluation** | Episode-level recall (one alert inside the window counts once), false alerts per device/day, precision at the alert budget, time-to-detect, lead time, missed-incident review, and alert-to-action conversion; calibrate the score to "actionable" not just "unusual"; slices by device type, site, season; intervals on a handful of incidents — 6/day is about 180/month, still small for rare critical events |
| **Drift** | Duty-cycle and seasonal change, new device models/firmware, sensor recalibration, environment, and workload shifts; adaptive baselines can absorb a slow real anomaly; monitor alert rate per slice, data-gap rate, feature distributions, and missed-incident reports; retrain with confirmed episodes, not with "no alert = no incident" |
| **Feedback loops** | Investigation creates labels only for alerted cases; unalerted anomalies remain unlabeled; alarm fatigue changes operator dispositions; suppression and auto-mitigation alter what is observable; train on adjudicated episodes, maintain a random audit sample and a shadow detector, and re-check the suppression policy after any threshold change |
| **Degraded behavior** | Missing telemetry: raise a "data gap" item per device/site rather than silence; distinguish sensor outage from real anomaly. Detector outage: static threshold/peer-baseline fallback, flagged. Stream backlog: alert on watermark lag and fall back to batch. NOC overload: queue and prioritize, page only critical, suppress low-impact items. Auto-mitigation: kill switch and a rollback path. Never fail silent |
| **Retrospective holdout** | Seal a future period plus held-out devices with adjudicated episodes; evaluate episode recall, alert budget, and lead time; after deployment, review misses from a random audit and replay known incidents ("if live, would it have alerted, and when?"). Re-run after label corrections or baseline changes |

## Case 3 — Forecasting and delayed labels

**Scenario (illustrative):** 2,000 store–SKU series; daily demand forecasts at 1–14 day horizons drive replenishment orders; sales are recorded with a lag, returns and corrections revise history, and stockouts censor sales; planners can review about 300 exceptions/day. The forecast is judged by the orders it produces, not by WMAPE alone.

| Element | Design for this case |
|---|---|
| **Requirements** | Forecast net demand per store–SKU per day for horizons 1–14; daily refresh; support replenishment decisions; explicit underage vs overage costs and service-level target; stable forecasts (no whipsaw), usable intervals, explainable promotions; planner review capacity; new SKUs, promos, closures, stockouts as first-class cases |
| **Labels** | Target is demand, not recorded sales: `sales = min(demand, available)`, so stockouts censor demand and must be flagged or corrected. Actuals arrive with a posting lag and are revised (returns, cancellations, restatements); label time is period close plus settlement; promotion lifts and store closures affect meaning. Preserve data vintages so features and labels reflect what was known then |
| **Leakage-safe splits** | Rolling-origin backtests aligned to the forecast origin; gap of at least horizon + label settlement before scoring; future *known* covariates (calendar, planned promotions, committed prices) are allowed, future actuals and realized promo lifts are not; group by series; split by store for new-store tests; hold out the latest matured restated period |
| **Batch/stream features** | Batch: lags, rolling seasonal profiles, store/SKU attributes, promo calendar, price, holidays, prior forecast errors. Near-real-time: early sales reads for short horizons and stock alerts, only where they change a decision. Freshness: daily forecast refresh; point-in-time vintages; late sales and revisions joined as-of; unit-of-measure, timezone, and day-boundary alignment; store closures and zero-demand days are different from missing data |
| **Training/serving consistency** | Features and promotion/price feeds computed as-of the forecast origin; label alignment to the same day boundary; revision vintages versioned; log the forecast version and feature vintage; parity replay; stockout indicator and missingness flags; new SKU without history falls back to hierarchy/attribute priors, not to zero |
| **Backtesting** | Expanding or sliding rolling origin with multiple origins; evaluate each horizon separately; compare with naive and seasonal-naive baselines; use cost-aligned metrics (WMAPE/MAE/bias, pinball loss and interval coverage) and simulate the replenishment policy on historical actuals with censoring flags; report worst periods and slices; never select on the sealed holdout |
| **Thresholds and decision policy** | Forecasts become orders and reviews. For a single-period newsvendor with underage cost `C_u = $8/unit` and overage cost `C_o = $2/unit`, the cost-minimizing quantile is `C_u ÷ (C_u + C_o) = 8 ÷ 10 = 0.8`, so order at the 80th percentile of predictive demand, not the mean (state independence/lead-time simplifications). Route exceptions to planners by value at stake × uncertainty (new, promo, high-value, large deviation), sized to the 300/day capacity; show ranges rather than a false point estimate |
| **Reviewer capacity** | Demand planners at about 300 exceptions/day; exception rules must fit the queue; overrides are logged as labels and future evidence, and override accuracy is measured, not assumed; auto-orders need an audit sample; staffing/queueing via [MLOps](ai-mlops.md) |
| **Evaluation** | By horizon and slice: WMAPE/MAE, bias, pinball loss, interval coverage, forecast stability, and decision outcomes (fill rate, stockouts, inventory, markdowns/waste, planner override rate); intervals via rolling backtests and bootstrap; beware small samples for new SKUs; a lower WMAPE with worse bias or coverage can raise cost |
| **Drift** | Trend/seasonality shifts, new stores/SKUs, promotions, holiday timing, price and supply shocks, changes in posting lag or revision behavior; monitor bias/error by horizon and slice, interval coverage, forecast churn; retrain on a cadence with champion/challenger and a frozen holdout; widen intervals after structural breaks |
| **Feedback loops** | Forecasts drive orders, availability drives sales, and sales become labels: stockouts censor demand and make a low forecast look accurate; planner overrides change future data; promo decisions respond to forecasts. Flag censored periods, model demand rather than sales, log interventions, and use randomized policy holdouts or natural experiments for causal claims about interventions ([Experimentation & Causal Inference](ai-experimentation-causal-inference.md)) |
| **Degraded behavior** | Missing feed: fall back to seasonal-naive with wider intervals and flag it. Stale actuals: last-known values with uncertainty inflation and planner escalation. Partial outage: per-series fallback, not global zero-fill. Forecast service down: cached forecast within its validity window, safety buffer, auto-orders capped; no silent zero demand on a closed or disconnected store. Roll back bad models and log every fallback |
| **Retrospective holdout** | Seal the latest matured, restated period; score forecasts and the simulated order policy; compare with deployed decisions; wait for settlement and revision; audit label revisions and stockout flags. Re-run after each model, threshold, or data-vintage change; never tune promotions or thresholds on it |

## Security, privacy, reliability, and cost trade-offs

- **Minimize and govern sensitive data.** Fraud disputes, incident tickets, and sales data carry personal or commercially sensitive information. Collect only the features the decision needs, keep PII out of feature keys and logs, enforce role-based access on raw data, features, labels, and reviewer tools, and apply retention and deletion across feature stores, label tables, caches, and backups. [MLOps](ai-mlops.md) covers data protection and access control; [Responsible AI](ai-responsible-ai.md) covers fairness, adverse-action and appeal, and oversight obligations. Specific legal duties depend on jurisdiction and change; do not treat this chapter as compliance advice.
- **Assume inputs can be adversarial or wrong.** Fraudsters adapt to thresholds; sensor data can be spoofed or drift; sales can be manipulated; labels can be poisoned by a compromised reviewer or upstream feed. Validate and log inputs, rate-limit and authenticate events, monitor anomalies in feature and label pipelines, and keep an audit trail of overrides — accuracy on last year's attacks is not a security control.
- **Make reliability choices explicit.** Use idempotent event ingestion and deduplication, replayable feature snapshots, and a fallback that fails safe for the risk tier: a missing score may mean route-to-review or step-up verification rather than allow or decline. Every fallback is evaluated, flagged in logs, and reflected in quality metrics; rollback covers the whole policy bundle, not just the weights.
- **Cost is part of the objective, and cost estimates are uncertain.** `C_FN`, `C_FP`, `C_R`, and the review budget drive the threshold, so mispricing friction or review time buys the wrong policy. Track cost per outcome (loss avoided per review-hour, or loss prevented per dollar spent) and re-estimate costs with the business; an over-optimized score that costs more in reviewer time or false declines than it saves is a regression. Simpler baselines are often cheaper to operate, and feature freshness, streaming, and shadow evaluation each carry a price.

## Changed-constraint exercises and one negative result

Answer each as a diff to your design, naming the first metric that would move:

1. **Fraud labels arrive in 24 hours instead of months.** Shorter embargo and weekly backtests; the bottleneck shifts from delay to label noise and attack adaptation; still keep a matured audit holdout and re-check costs.
2. **Review capacity halves to 2,000/day.** P3 no longer fits; review the middle-band cases with the largest loss avoided versus the best automated action (those nearest the allow/auto-block cost crossover), auto-block or allow the remainder depending on which automated action is cheaper at their `p`, and expect higher cost and false-decline rate; pre-approve the risk limit with the business.
3. **An attack season doubles the base rate.** Recalibrate or re-tune for the new prior; `p` moves, so more cases enter the review/block bands; pre-agreed surge playbooks and temporary capacity beats reusing an old score cutoff.
4. **Anomaly detection must run in 5 minutes instead of 15.** Shorter windows and peer baselines replace slower batch features; expect more false alerts; check alert budget and watermark lag before saving minutes.
5. **A new product line has no history.** Hierarchy priors and attributes, wider intervals, planner review for the first weeks, and a dedicated cold-start slice; do not let early forecast noise feed back into orders.
6. **False declines become much more expensive (say `C_FP` triples).** Recompute thresholds; review becomes worth it across a wider band; capacity and reviewer quality become binding, and you may prefer step-up verification to decline.
7. **The feature store is unavailable for 30 minutes during peak.** Rule fallback, review-route high-risk, cap exposure, flag decisions; compare realized loss and false-decline rate on the fallback slice afterwards.

**Negative result (illustrative, from the worked example):** filling the spare 1,500 review slots with the next-highest-scoring band, at that band's average precision, raises expected cost by $4,560/day rather than reducing it, because expected fraud loss per allowed case ($0.96) is below the review cost ($4.00). The rule is per-case: the band average hides cases near 0.90 whose `p` may exceed the 2.22% break-even (`C_R ÷ C_FN`), and those should be reviewed. The generalization is not "review is bad"; it is that review is an intervention with a price and a diminishing marginal return. The same arithmetic shows a limit on reviewer quality: at a 2% false-block rate, a mid-band reviewer who misses more than roughly 20% of frauds makes auto-blocking the band cheaper than reviewing it.

## Spoken answer, follow-ups, and red flags

**60–90 second spoken answer.** Start from the decision: "For [fraud/anomaly/forecast], I would first name the actions, their costs, the latency and volume, and the review budget. Then I would define the label and its clock — confirmed chargeback at dispute close, adjudicated incident at closure, or net demand after settlement — and build a point-in-time dataset where features are as-of the decision and labels are used only after maturity. I would validate with rolling-origin backtests, entity grouping, and an embargo that covers the label delay, keeping a sealed matured holdout. Features would be batch for stable aggregates and streaming for recent behavior, with one shared definition and a parity check. I would start from a simple baseline, calibrate the probability, and turn it into a three-way allow/review/block policy using expected costs and reviewer capacity; review slots go to cases with the largest loss avoided versus the best automated action, and I would leave capacity unused if the marginal case is not worth it. Operationally I would monitor calibration, cost, label delay, drift, and — crucially — feedback loops where our own actions create or hide labels, and define what happens when features or reviewers fail before launch." Then stop and offer the arithmetic.

**Likely follow-ups.**

- *Why not just optimize AUC?* AUC compares ranking without a threshold or capacity; it can improve while expected cost rises, and it ignores calibration needed for expected-value decisions.
- *How do you validate when labels take 120 days?* Wait for maturity or model the delay; use matured periods, embargo gaps, rolling-origin backtests, and reviewer/third-party signals as proxies validated against matured labels. Do not train or grade on immature labels.
- *Why not use a random train/test split?* Temporal and entity leakage; repeated entities, future aggregates, and overlapping label windows make the test period easier than production.
- *How do you pick the review threshold?* From costs and capacity: compare expected loss under allow, auto-block, and review; sort by loss avoided relative to the best automated action; leave slots unused when value is negative; audit reviewer error rates.
- *What breaks first after launch?* Usually the feature/label pipeline or a base-rate/behavior shift, not the model code; watch allowed-case outcomes, override and fallback rates, and label delay, and have a seeded holdout.
- *How do you know a fallback is safe?* It is an explicit, evaluated degraded mode with flagged decisions, capped exposure, and owner; not silent defaulting or fail-open.
- *Would you use a bandit or an A/B test?* For policy/threshold changes with costs, prefer randomized evidence with guardrails; bandits can explore safely only on low-risk surfaces with approved limits ([Experimentation & Causal Inference](ai-experimentation-causal-inference.md)).

**Red flags:** Random k-fold on temporal data; optimizing AUC without a threshold or capacity model; default 0.5 cutoff; ignoring label maturity; using post-decision features; treating missing history as zero; filling review capacity with low-value cases; assuming reviewers are perfect; no degraded-mode behavior; claiming "fraud prevented" or "incidents avoided" without a randomized or identified comparison; monitoring only uptime and feature means; retraining without a sealed holdout.

## Primary references

All figures here are illustrative, and the chapter was last revised in December 2026. The references below are primary sources for the durable mechanisms (production debt, leakage and delayed feedback, backtesting, anomaly evaluation, forecast evaluation); dispute windows, review cost assumptions, alert budgets, and applicable legal duties are local measurements or snapshots to verify, not universal constants.

- [Sculley et al., "Hidden Technical Debt in Machine Learning Systems," NeurIPS 2015](https://proceedings.neurips.cc/paper_files/paper/2015/hash/86df7dcfd896fcaf2674f757a2463eba-Abstract.html) — glue code, pipeline jungles, and training-serving skew.
- [Breck et al., "The ML Test Score: A Rubric for ML Production Readiness and Technical Debt Reduction," IEEE BigData 2017](https://doi.org/10.1109/bigdata.2017.8258038) — production-readiness checks for data, features, and monitoring.
- [Baylor et al., "TFX: A TensorFlow-Based Production-Scale Machine Learning Platform," KDD 2017](https://doi.org/10.1145/3097983.3098021) — training-serving consistency and transform pipelines.
- [Chapelle, "Modeling Delayed Feedback in Display Advertising," KDD 2014](https://doi.org/10.1145/2623330.2623634) — delayed-label bias and correction.
- [Ktena et al., "Addressing Delayed Feedback for Continuous Training with Neural Networks in CTR Prediction," RecSys 2019](https://doi.org/10.1145/3298689.3347002) — practical delayed-feedback training.
- [Bailey, Borwein, López de Prado, Zhu, "The Probability of Backtest Overfitting," Journal of Computational Finance, 2016](https://doi.org/10.21314/jcf.2016.322) — why trying many backtests on one history overfits.
- [Gama et al., "A Survey on Concept Drift Adaptation," ACM Computing Surveys, 2014](https://doi.org/10.1145/2523813) — drift taxonomy and adaptation.
- [Paleyes, Urma, Lawrence, "Challenges in Deploying Machine Learning: A Survey of Case Studies," ACM Computing Surveys, 2022](https://doi.org/10.1145/3533378) — deployment and maintenance failure modes in practice.
- [Dal Pozzolo et al., "Learned Lessons in Credit Card Fraud Detection from a Practitioner Perspective," Expert Systems with Applications, 2014](https://doi.org/10.1016/j.eswa.2014.02.026) — imbalance, labeling delay, and verification in fraud.
- [Chandola, Banerjee, Kumar, "Anomaly Detection: A Survey," ACM Computing Surveys, 2009](https://doi.org/10.1145/1541880.1541882) — anomaly problem classes and evaluation challenges.
- [Lavin and Ahmad, "Evaluating Real-Time Anomaly Detection Algorithms — The Numenta Anomaly Benchmark," ICMLA 2015](https://doi.org/10.1109/icmla.2015.141) — event/episode-level detection evaluation.
- [Tashman, "Out-of-sample Tests of Forecasting Accuracy: An Analysis and Review," International Journal of Forecasting, 2000](https://doi.org/10.1016/S0169-2070%2800%2900065-0) and [Hyndman and Koehler, "Another Look at Measures of Forecast Accuracy," International Journal of Forecasting, 2006](https://doi.org/10.1016/j.ijforecast.2006.03.001) — rolling-origin evaluation and accuracy measures.
- [Bergmeir and Benítez, "On the Use of Cross-Validation for Time Series Predictor Evaluation," Information Sciences, 2012](https://doi.org/10.1016/j.ins.2011.12.028) — when standard CV is and is not valid for time series.
- [Mozannar and Sontag, "Consistent Estimators for Learning to Defer to an Expert," ICML 2020](https://doi.org/10.48550/arxiv.2006.01862) — learning when to hand a case to a human decision-maker.
