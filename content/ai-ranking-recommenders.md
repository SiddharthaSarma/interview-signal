# Ranking & Recommender Systems — Interview Guide

Ranking and recommendation interviews test whether you can design a system that chooses what a user sees next from a huge catalog, learns from implicit feedback that the system itself generates, and can tell whether a change is actually better without fooling itself. The models are familiar; the traps are in the data: the log records only what the current ranker chose to show, in the positions it chose, and the outcomes you care about may arrive days or weeks later.

[HLD Recommendation](hld-design-recommendation.md) covers the two-stage architecture, capacity arithmetic, feature-freshness targets, fallbacks, and rollout. This chapter focuses on the modeling, data, and evaluation decisions inside that architecture — candidate generation, negative sampling, rankers, bias, exploration, cold start, and offline versus online evidence — and reuses that chapter's shape assumptions instead of re-deriving capacity.

> **Role, level, and prerequisites.** Senior ML engineer, applied scientist, data scientist, or search/ads/recommendation engineer; Staff extends into system, platform, and experimentation trade-offs. Read after [ML Fundamentals](ai-ml-fundamentals.md) (ranking metrics, imbalance, calibration), [Evaluation](ai-evaluation.md) (offline/online evaluation, uncertainty), and [MLOps](ai-mlops.md) (rollout, drift, feedback); read [HLD Recommendation](hld-design-recommendation.md) section 8 first for the two-stage architecture and freshness model. Allow 45–55 minutes.

## Learning contract

| You should be able to | Evidence you can produce |
|---|---|
| Design a two-stage funnel and assign each stage the metric it owns | Candidate sources and quotas, recall@K for retrieval, ranking/calibration metrics for the ranker, policy metrics for the final page |
| Choose negative sampling and correct what it changes | Why exposure, catalog, in-batch, and hard negatives estimate different targets; sampled-probability correction and sampled-metric caveats |
| Diagnose position bias, popularity bias, and feedback loops | Logged position/propensity/model fields; randomized exploration or holdout; position-aware training assumptions; long-tail and cold-start slices |
| Build a two-stage design with feature freshness and delayed labels | Feature-freshness table, label maturity windows, training cutoffs, value ranking with calibrated probabilities, and exploration/cold-start arithmetic |
| Compare offline metrics, counterfactual estimators, interleaving, and A/B | What each can establish, its assumptions and failure modes, and which one is the ship gate |

**Non-goals:** capacity, storage, and latency budgeting (see [HLD Recommendation](hld-design-recommendation.md)); a survey of deep architectures; proofs of bandit or causal estimators (see [Experimentation & Causal Inference](ai-experimentation-causal-inference.md)); auction design and pricing; claiming one evaluation method is universally correct.

## Mental model: a funnel with a biased, delayed memory

Every request passes through a funnel that loses items, and the log records only what survived — then the next model trains on that log.

```mermaid
flowchart TB
    subgraph online["Online request"]
      A["Candidate generation<br/>1M catalog to about 800"] --> B["Ranker<br/>about 300 scored, 20 shown"]
      B --> C["Re-rank and policy<br/>safety, seen, diversity, exploration"]
    end
    C --> D["Logged impressions, clicks, purchases, returns"]
    D --> E["Label maturity and delayed labels"]
    E --> F["Training, offline evaluation, feature builds"]
    F -. "new model, quotas, features" .-> A
```

Three laws carry most of the interview:

1. **Retrieval sets the ceiling.** An item the ranker never sees cannot be clicked. If recall@800 is 90%, no ranker tweak can recover the missing 10% of relevant items; measure retrieval separately.
2. **The log is a selected sample.** The policy chose what was shown, to whom, and in which position. Clicks on those items are not an unbiased sample of what would happen under a different policy.
3. **Delay is part of the label.** Clicks may be known in minutes, carts in hours, and purchases, returns, or retention in days or weeks. Training and evaluation must respect a maturity window, or you will learn from censored recent data and declare wins too early.

Each stage owns a different metric: retrieval owns recall@K and coverage; the ranker owns ranking quality and calibration; the policy owns safety, diversity, and the exploration rate; the product owns the outcome that pays the bills. Mixing them into one score is how teams ship offline wins that do not move the business.

## Candidate generation and negative sampling

Candidate generation is the recall stage: cheap, high-coverage retrieval from multiple sources, merged under per-source quotas and timeouts. [HLD Recommendation](hld-design-recommendation.md) works the four-source design (popularity, co-visitation, embedding approximate nearest neighbor, fresh/exploration) and its capacity trade-offs; the modeling questions are what to build, how to evaluate each source, and how to train models when only positive interactions are observed.

**Designing the candidate mix.**

- No single source dominates. Popularity is a cold-start and fallback prior; co-visitation captures behavioral affinity; embedding ANN covers semantic and long-tail items; the fresh lane keeps new items reachable. Quotas and merge rules decide how much each source contributes, and a source that misses its timeout returns nothing while the others proceed ([HLD Recommendation](hld-design-recommendation.md)).
- Pre-filter before spending ranker capacity: ineligible, out-of-stock, unsafe, and blocked items should be removed before scoring, not after. Seen suppression, creator/category caps, and freshness checks run before the response, using the short-lived seen/block state from [HLD Recommendation](hld-design-recommendation.md). This is cheaper and keeps policy violations out of the ranker's decision.
- **Measure retrieval on its own terms:** recall@K on a labeled relevance set, per-source contribution and unique contribution, coverage of the active catalog, and freshness of the new-item lane. A click-derived recall@K is biased by the current policy; a human-labeled relevance sample, held-out interactions from randomized traffic, or a fixed evaluation request set are better proxies. State which proxy you used.
- The candidate budget is a recall-versus-cost choice: shrinking `K` saves serving compute and feature reads, and the loss shows up as the recall ceiling. Do not "improve the ranker" when the missed item was never retrieved.

**Negative sampling: what is a negative?**

Implicit feedback gives you positives (click, purchase) and no explicit negatives. Items that were not clicked may be irrelevant, unseen, or simply displayed at position 15. Your sampling scheme defines what the model is trained to estimate:

| Negative source | What it approximates | Strength | Failure mode |
|---|---|---|---|
| Exposure negatives (impression, no click; or click, no purchase) | Probability of action *at the position where it was shown* | Matches the ranking decision; cheap from logs | Inherits position and policy bias; false negatives (would have clicked elsewhere) |
| Uniform catalog or in-batch negatives | Relative preference among sampled catalog items (retrieval/two-tower objective) | Covers long tail; standard for contrastive retrieval | Popularity and easy-negative bias; target is not pCTR-if-shown |
| Popularity-weighted negatives | Harder, more realistic competition from popular items | Improves discrimination among likely candidates | Amplifies popularity; can make the model learn "popular" rather than "relevant" |
| Hard negatives (same category, near-duplicate, shown-but-skipped, clicked-then-abandoned) | Boundary cases the model gets wrong | Strong gains on confusable items | Exposure artifacts and false negatives; can overfit to one policy's mistakes |

A practical design: use **exposure negatives** for the ranker's probability model, **catalog/in-batch plus content hard negatives** for retrieval, and **logged negative feedback** (hide, skip, report, dislike) as strong negatives for both. Keep the evaluation protocol fixed across the models you compare, and report the scheme with the metric; if training downsamples negatives, calibrate and evaluate on an un-downsampled or corrected holdout.

**Sampling changes the probability, not only the training set.** Suppose a ranker trains on impressions labeled click/no-click and the true CTR is 2%. Keep all clicks and sample one in four non-clicked impressions (`r = 0.25` negative sampling rate). Out of 1,000 impressions there are 20 clicks and 980 non-clicks; the sampled set has 20 clicks and 245 non-clicks, so the sampled positive rate is `20 ÷ 265 = 7.55%`. In general `p_s = p ÷ (p + (1 − p)·r)`, and to recover the probability:

`p = p_s·r ÷ (1 − p_s·(1 − r)) = 0.0755 × 0.25 ÷ (1 − 0.0755 × 0.75) ≈ 0.02`

The sampled log-odds are inflated by `ln(1/r) = ln 4 ≈ 1.39`. Ranking order is unchanged by that monotone shift, so AUC or nDCG may look fine — but expected-value ranking, multi-objective blending, and any use of the probability itself need calibration on an un-downsampled holdout or the prior correction. And if negatives come from the catalog rather than exposures, the model learns "which catalog item is preferred among sampled items," not "what fraction of impressions get clicked"; do not compare those probabilities across schemes. For large-corpus retrieval, sampling-bias-corrected softmax is the standard fix ([Yi et al., 2019](https://doi.org/10.1145/3298689.3346996)); for evaluation, sampled metrics can rank models differently from full-catalog metrics, so fix the candidate/negative protocol and avoid comparing numbers across protocols ([Krichene and Rendle, 2020](https://doi.org/10.1145/3394486.3403226)).

## Ranker features, bias, calibration, diversity, cold start, and exploration

The ranker scores the shortlist with rich features. [ML Fundamentals](ai-ml-fundamentals.md) defines precision/recall@K, MRR, MAP, nDCG, AUC, log loss, and calibration; the recommendations-specific decisions are below.

### Labels, objectives, and features

- **Labels follow the product goal.** Clicks are plentiful but noisy and position-dependent; watch time, completion, likes, purchases, and returns are closer to value but sparser and delayed; hides, skips, reports, and "not interested" are strong negative signals. Optimize the outcome you care about (for example calibrated expected value or expected engagement), and use clicks as one input, not the only target — otherwise clickbait wins and long-term satisfaction loses.
- **Training objectives shape what the ranker optimizes.** Pointwise models predict a probability or value per item and are the easiest to calibrate; pairwise models learn from preferred/unpreferred pairs; listwise models optimize a whole ranking or list utility. Pairwise and listwise objectives can align better with top-of-list metrics, but they need careful sampling and debiasing and do not automatically produce calibrated probabilities.
- **Features by freshness class:** request-time context (surface, slot, device, locale, time bucket), streaming user events (last-clicked items, session intent, hides, cart adds; target p95 ≤ 5 s in [HLD Recommendation](hld-design-recommendation.md)), near-line item aggregates (CTR, purchase rate, report rate; ≤ 5 min), daily user embeddings and preferences, and content embeddings for new items (≤ 1 h). Freshness must match how fast the decision context changes; a stale item statistic or stock flag produces confident wrong rankings.
- **Context and sequence features** carry most of the personalization: the last N interacted items with time decay, session intent, repeated-exposure penalties, surface and time-of-day, device, and cross features such as user-affinity × item-category. Log the exact feature snapshot at serving (or a sampled version) and replay it in training so the model sees the values it will see online — the same training-serving consistency discipline as [MLOps](ai-mlops.md) and [Applied ML System Design](ai-ml-system-design.md).
- **Leakage in recommenders is subtle:** a feature computed over a window that includes the current impression, item statistics that include the click being predicted, user embeddings trained on future interactions, or label-derived "has purchased" flags for a purchase model. Split and aggregate as-of the request time.

### Position bias and popularity bias

**Position bias.** Users click top results more even when the item is identical. Position is chosen by the serving policy, so raw click labels mix item quality with exposure. Removing position from the feature set does not remove the bias from the labels. Useful approaches, each with assumptions:

- **Log position, model it for calibration, and serve at a target position.** Train a position-aware click model that estimates click probability for an item at a given slot; at serving, score items for the slot(s) you might show them in. This assumes position effects are separable enough to extrapolate; if you train with the ranker's own output positions, high positions and good items are confounded. Ranking by a score that already includes the predicted position can become circular if the position depends on the rank.
- **Randomize positions on a small traffic slice** and use randomized logs to estimate position effects or propensities; this makes the effect identifiable at the price of short-term relevance. Randomizing positions within a fixed list separates position effects from item quality; randomizing *which* items are included is what gives unexposed items a chance.
- **Inverse propensity weighting (IPS)** reweights observed clicks by the probability that the item was shown at that position under the logging policy, so position-driven exposure is not mistaken for item quality ([Joachims, Swaminathan, and Schnabel, 2017](https://doi.org/10.1145/3018661.3018699); [Wang et al., 2018](https://doi.org/10.1145/3159652.3159732)). It requires logged propensities, overlap, and enough randomized data; variance can be large. [Experimentation & Causal Inference](ai-experimentation-causal-inference.md) covers the assumptions.
- At serving, do **not** use the position the previous model assigned as a ranking feature for the new page unless it is legitimate context; a "position-1 item" is a consequence of the last ranker, not a property of the item.

**Popularity bias and feedback loops.** A model trained on its own top-ranked items gives popular items more impressions, more clicks, and therefore more training evidence; the next model promotes them further. Popularity is a useful prior for cold start and quality, not something to remove entirely — the goal is to stop it from crowding out better long-tail and new items. Mitigations: content-based candidates and embeddings, a fresh/exploration quota, per-item exposure caps, diversity constraints, position-bias-aware training and evaluation, long-tail and new-item slices, and evaluating on randomized traffic or a held-out exploration cohort. [Chaney, Stewart, and Engelhardt (2018)](https://doi.org/10.1145/3240323.3240370) show how algorithmic confounding in recommender feedback can increase homogeneity and reduce utility.

### Calibration and diversity

**Probability calibration** answers "among items scored 0.10, do about 10% get clicked?" Ranking metrics like AUC or nDCG do not require it; expected-value ranking, blending click and purchase objectives, auction or pricing, and policy thresholds do. Check reliability by score bin, surface, position, and cold-start slice; fit isotonic or Platt scaling on held-out or out-of-fold predictions from an un-downsampled set, and re-check after model, label, or distribution changes ([ML Fundamentals](ai-ml-fundamentals.md)). If you rank by `pCTR × value`, an uncalibrated pCTR can invert the ordering. Do not confuse this with **calibrated recommendations** in the diversity sense — matching the list's attribute mix (genre, creator, price band) to a user's historical preferences or a target distribution ([Steck, 2018](https://doi.org/10.1145/3240323.3240372)); that is a list-composition objective, not probability calibration.

**Diversity** is a constraint and a long-term objective, not a post-hoc nicety. Relevant-but-identical lists reduce discovery and can create filter bubbles; [HLD Recommendation](hld-design-recommendation.md) places per-creator/category caps and seen suppression around the ranker. Useful levers: candidate-source diversity, intra-list similarity penalties (MMR-style or submodular selection), category/creator caps, and calibrated attribute mixes. Be honest about the trade-off: diversity often costs short-term CTR while improving satisfaction, discovery, and retention, so evaluate both and decide with guardrails. Rank-then-cap is simple and explainable; listwise re-ranking can do better but needs a calibrated utility and a latency budget.

### Cold start and exploration

**Cold-start users** get context-based candidates (locale, surface, onboarding choices, popularity) plus a small exploration budget; after a few interactions, streaming behavioral features take over. **Cold items** rely on content embeddings, category priors, and the fresh lane plus exposure caps; without exposure they can never earn the data that would prove them. Evaluate cold-start users and items as separate slices; overall CTR hides how badly you serve them.

**Exploration is how the system learns what it is not showing.** Without it, unexposed items have no data, and the log only contains the current policy's choices. Mechanically, exploration can be random item insertion (epsilon-greedy), a quota for new or uncertain items, Thompson sampling or upper-confidence-band ranking, randomized position swaps, or randomized candidate inclusion; run it first on lower-risk surfaces, behind guardrails and safety filters, and log the propensity so the data is usable for debiased evaluation. Exploration costs short-term relevance and is not free; it is also what makes counterfactual evaluation and position-bias correction possible ([Li et al., 2010](https://doi.org/10.1145/1772690.1772758)).

**Slot and sample-size arithmetic (illustrative).** Each page shows 20 items. A 1% item-level exploration quota therefore means an expected 0.2 exploration slots per page — one exploration item every five pages on average; guaranteeing an exploration slot on every page takes `1 ÷ 20 = 5%` of slots. To estimate a new item's CTR near 2% with a 95% confidence half-width of ±1 percentage point, you need roughly `n ≈ 1.96² × 0.02 × 0.98 ÷ 0.01² ≈ 750` independent impressions; ±0.5 points needs about `3,000` (the half-width is squared in the denominator). At a 1,000-impressions/day per-item cap, that is under a day versus three days. Use this to size the fresh quota and per-item caps: a quota too small gives noisy decisions; a cap too high wastes exposure on a few items; and both must fit inside the 20 slots real users see.

## Worked design: a two-stage "For You" home feed with fresh features and delayed labels

Use the shape assumptions from [HLD Recommendation](hld-design-recommendation.md) rather than inventing a second capacity model: about 1M active items, 100M DAU and 1B recommendation requests/day, four candidate sources, about 800 merged candidates, 300 scored, 20 items per page, API p50/p95/p99 targets of 50/150/300 ms, and freshness targets of ≤ 5 s for user events, ≤ 5 min for item statistics, ≤ 24 h for embeddings (new items ≤ 1 h). The design below is the modeling and evaluation slice of that system; the architecture, storage, fallback ladder, and rollout mechanics stay in that chapter.

**1. Candidate generation.** Keep four sources with explicit quotas: popularity, co-visitation, embedding ANN, and fresh/exploration, merged to about 800 unique eligible items. Set a retrieval SLO (for example `recall@800 ≥ 95%` on a labeled request set), and monitor per-source recall, unique contribution, coverage, and timeout rate. Pre-filter ineligible, out-of-stock, unsafe, and blocked items; apply seen suppression, safety, and diversity caps before the response. The ranker is not allowed to be the reason a relevant item vanished; if recall falls, fix retrieval first.

**2. Ranker and features.** Score the 300 shortlist with a multi-task ranker: a calibrated click head, a calibrated purchase-given-click head, and content-derived value or margin, subject to eligibility and stock. Rank by calibrated expected value — for example `p(click) × p(purchase | click) × margin`, under the model's conditional assumptions — or the agreed engagement objective, not by a raw logit. Position is logged for evaluation and debiasing but is not a ranking feature at serving. Feature freshness and label maturity are specified per class:

| Signal | Serving freshness | Label arrival / maturity (illustrative) | Design consequence |
|---|---|---|---|
| Clicks, hides, cart adds, session events | Stream; p95 ≤ 5 s | Click known in minutes; use a short maturity for training joins | Update serving features immediately; validate stream and batch parity |
| Session and request context | Request-time | Same value must be logged with the impression | Shared derivation for training logs and serving |
| User embedding / long-term affinity | Batch, ≤ 24 h | Derived from past events only | Versioned; fallback for new users |
| Item aggregates (CTR, purchase rate, report rate) | Stream, ≤ 5 min | Clicks mature quickly; purchases are delayed | Exclude immature conversion labels; point-in-time snapshots |
| Stock and price eligibility | Request-time / ≤ 1 min | Not a label | Hard pre-rank filter; stale stock is a bad recommendation |
| New-item content embedding | ≤ 1 h | No behavioral labels yet | Default/fallback until ready; fresh exploration quota |
| Purchase labels | Not a serving feature | Settle over days; use a maturity window (e.g., 7 days) | Train and evaluate only on matured labels |
| Return-adjusted value | Not a serving feature | Returns settle over weeks (e.g., 30 days) | Do not declare a value win before the returns window closes |

State the maturity windows from your own label-delay measurements; they are assumptions, not constants. At day `D`, use clicks through `D − 1` day, purchases whose label time is at least the maturity window old, and returns at least the return window old. Recent days are censored for purchase/conversion heads; clicks can still train the click head. Delayed-feedback modeling ([Chapelle, 2014](https://doi.org/10.1145/2623330.2623634); [Ktena et al., 2019](https://doi.org/10.1145/3298689.3347002)) is an option if waiting for maturity costs too much adaptation, but the maturity rule still applies to evaluation.

**3. Logging and parity.** Every impression logs `request_id`, user/session, item, displayed `position`, candidate sources, `model_version`, `experiment_id`, policy config, a sampled feature snapshot, and the propensity for randomized assignments. Clicks and purchases join by `event_id`; duplicate client retries are deduplicated for at least the window in [HLD Recommendation](hld-design-recommendation.md). Replay sampled days through the offline feature path and compare distributions; reject a model whose required feature signature is unavailable instead of silently substituting defaults.

**4. Training and serving consistency.** Use the shared feature definitions and transformation code; train on exposure-negative ranker data with the sampling rate recorded, calibrate on an un-downsampled held-out slice, and evaluate with a fixed sampling protocol. [Applied ML System Design](ai-ml-system-design.md) covers point-in-time joins, parity tests, and label leakage in depth; the recommender-specific twist is that the features also drive *which* impressions happen, so the training distribution is a product of the last policy.

**5. Policy around the ranker.** Apply seen/blocked suppression, safety filters, creator/category caps, and exploration after scoring, with the guards and freshness bounds from [HLD Recommendation](hld-design-recommendation.md). New users get context plus popularity plus exploration; new items get content retrieval and a fresh quota. Use the cold-start arithmetic above to size exposure: 1% of 20 slots is 0.2 slots/page, and roughly 750–3,000 impressions are needed to estimate a new item's CTR to ±1 or ±0.5 points.

**6. Evaluation plan.** Offline, score retrieval (recall@800, coverage), ranking (nDCG@k on a fixed relevance set, calibration by bin), and policy (diversity, safety, exploration rate); use future mature periods and randomized logs where available, and bootstrap over users/sessions. Online, run a sticky-user A/B with one primary outcome (for example purchases per session) and guardrails (latency, hide/report rate, returns, satisfaction), waiting for the purchase and return maturity windows before declaring a win; use interleaving for quick ranker-only comparisons and a matured A/B for the ship decision. Details and limitations follow.

## Offline metrics, counterfactual estimators, interleaving, and online experiments

These methods answer different questions. The interviewer's trap is treating one as a substitute for another, especially treating an offline or counterfactual estimate as causal proof.

| Method | Question it can answer | Key assumptions / limits | Role |
|---|---|---|---|
| Offline metrics (nDCG@k, MAP, recall@K, calibration) | How well does the model rank a fixed labeled/relevance set, or reproduce logged clicks? | Logged clicks reflect the logging policy's positions and exposure; sampled metrics can reverse rankings; feedback loops contaminate the holdout | Triage and regression gate, not a ship proof |
| Offline policy-value estimators (IPS/SNIPS, doubly robust) | What would the new policy have scored on logged feedback, reweighted by propensities? | Propensities logged; positivity/overlap; enough randomized or exploratory traffic; variance can be large; support mismatch for rarely shown items | Triage and guardrail estimate; not sole ship gate |
| Interleaving (team-draft or balanced) | Which of two rankers do users prefer when both appear in the same result list? | Pairwise only; clicks reflect preference; position effects must be balanced/randomized; not revenue, long-term satisfaction, or candidate-generation/cold-start changes; can alter behavior | Fast ranker-only comparison |
| Online A/B | Does the change improve the product outcome in real traffic? | Requires enough traffic and time for the primary metric, including delay; guardrails; no peeking; novelty effects | Ship gate for product outcomes |

### Baselines, metrics, and uncertainty

- **Baselines:** popularity, chronological, co-visitation, content-only retrieval, a simple linear/logistic ranker on a handful of features, and the current production policy. A complex ranker has to beat these on the same fixed candidate set, time split, and label protocol; cold-start fallbacks are the baseline for new users and items. Do not compare against a random ranker or an older sampling protocol.
- **Metrics by stage:** retrieval (recall@K, coverage, source contribution), ranking (nDCG@k, MAP, AUC, log loss, calibration), policy (diversity, safety, exploration rate), and product outcomes (CTR, purchases per session, watch time, retention, returns) with guardrails (hide/report rate, latency). The primary outcome is one predeclared metric; the rest are diagnostics and guardrails.
- **Uncertainty:** bootstrap paired differences over users or sessions, not over rows, when one user contributes many impressions; report intervals, not point estimates, and remember that small cold-start slices and low-traffic surfaces need wider intervals. Sample-size arithmetic above shows why 750 impressions and 3,000 impressions buy very different confidence. A/B tests need a power or minimum-detectable-effect calculation and enough time for the outcome's maturity window; multiple slices or metric variants create false winners unless predeclared or corrected ([Evaluation](ai-evaluation.md)).
- **Failure analysis by stage:** for a missed outcome, ask whether the item was absent from candidates (retrieval), present but ranked too low (ranker), filtered by diversity/safety/seen rules (policy), shown but unattractive at that position (relevance/presentation), or simply not yet labeled (delay). A low-click-through surface with high returns points to an objective problem, not a ranking bug; an item that performs well in exploration but not in production points to position or policy.

### Offline evaluation

Score the stages separately: retrieval with recall@K and coverage; the ranker with a ranking metric and calibration on a held-out future period, grouped by user, with a fixed candidate and negative protocol; the final page with diversity, safety, and policy metrics. Report metric uncertainty by bootstrapping users/sessions (not individual rows, which understates variance when one user contributes many rows); [Evaluation](ai-evaluation.md) covers bootstrap and slices, and [ML Fundamentals](ai-ml-fundamentals.md) defines the metrics. Slices that matter: new users, new items, each surface, long-tail exposure share, and position.

The biggest offline trap is that the evaluation data was generated by the policy you are trying to beat. If the holdout is a week of logged clicks from the current ranker, a model that better reproduces current top-position clicks can look better without being better under a different policy. Prefer a future randomized/exploration cohort, or at minimum state the selection bias and pair offline results with online evidence. Also keep the sampled-metric protocol fixed: a 100-negative sampled nDCG is not comparable to a 1,000-negative one ([Krichene and Rendle, 2020](https://doi.org/10.1145/3394486.3403226)).

### Counterfactual and off-policy evaluation: useful, not magic

Logged feedback is bandit feedback: you observe a click or purchase only for the item shown, at the position chosen, for the user you chose. Off-policy estimators such as inverse propensity scoring (IPS), self-normalized IPS, and doubly robust methods reweight observed outcomes by the probability that the logging policy would have taken the same action, estimating what the new policy would have achieved ([Li et al., 2011](https://doi.org/10.1145/1935826.1935878); [Joachims, Swaminathan, and Schnabel, 2017](https://doi.org/10.1145/3018661.3018699); [Schnabel et al., 2016](https://arxiv.org/abs/1602.05352)).

They are valuable when the assumptions hold: propensities are logged (or accurately modeled), the new policy puts reasonable mass on actions the logging policy actually showed (overlap), and there is enough randomized or exploratory traffic. They are not a causal correction for everything:

- **Sparse support and overlap.** A new item or a policy that puts most mass on items never shown has no data to reweight; the estimate relies on extrapolation, or for doubly robust methods on the reward model.
- **Variance.** Weights like `1/π` explode when propensities are small; a handful of logged impressions can dominate the estimate. Report effective sample size and intervals, not just a point estimate.
- **Unmeasured feedback effects.** If the change alters user behavior, long-term satisfaction, or what future data exists, a reweighted estimate from the old log cannot capture it. A new surface, a new objective, or a big exploration change needs an online experiment.
- **Propensity is not a free gift.** If exploration is tiny or non-uniform, propensities are poorly known; a position model used as a propensity inherits its assumptions.

Use IPS/DR to triage candidates, estimate position-bias-corrected ranking metrics when randomized traffic exists, and catch large regressions before spending experiment traffic. Do not call an IPS estimate "unbiased" without the assumptions, and do not make it the only evidence for a launch. [Experimentation & Causal Inference](ai-experimentation-causal-inference.md) covers the estimator assumptions and online experiment design in more depth.

### Interleaving

Interleaving mixes results from two rankers in the same page — for example team-draft interleaving picks items from each ranker in turn, respecting each ranker's own order, then credits the ranker whose item was clicked ([Radlinski, Kurup, and Joachims, 2008](https://doi.org/10.1145/1458082.1458092); [Chapelle et al., 2012](https://doi.org/10.1145/2094072.2094078)). Because each user sees both rankers' items, paired comparisons can be more sensitive than splitting users across A/B arms for click-preference questions, and the experiment is often faster.

Limits: it compares **two rankers**, not candidate generation, cold-start traffic, layout, or pricing; it assumes clicks reflect preference and that position effects are balanced across the two rankers' contributions (randomize or alternate positions); it cannot measure revenue, retention, or returns; and it can change user behavior or novelty. Interleaving is a good pre-screen before a long A/B, not a replacement for the primary-outcome test.

### Online experiments with delayed outcomes

The ship gate is a randomized A/B with sticky assignment by user, one predeclared primary metric, guardrails (latency, hide/report rate, returns, satisfaction), and a duration that covers the outcome's maturity window. A click lift at day 2 is not a purchase or retention win; for example, if purchases settle over 7 days and returns over 30, wait for the relevant window or label the result as a short-horizon proxy with uncertainty. Do not peek and stop on the first significant day; use sequential monitoring or a fixed horizon, and watch novelty effects. Hold back a long-term cohort when retention or satisfaction is the claim ([Evaluation](ai-evaluation.md); [Experimentation & Causal Inference](ai-experimentation-causal-inference.md)).

## Security, privacy, reliability, and cost trade-offs

- **Privacy and consent.** Personalization runs on behavioral and contextual data; personalization consent and opt-out must be enforced on every request, with a non-personalized fallback rather than an error ([HLD Recommendation](hld-design-recommendation.md)). Keep PII out of feature keys and logs, restrict sensitive attributes and proxies, apply retention and deletion to features, embeddings, caches, and logs, and give users a reason and a control (hide, report, reset recommendations) for what they see. [Responsible AI](ai-responsible-ai.md) covers fairness, filter-bubble risk, and appeals; [AI System Design](ai-system-design.md) covers multi-tenant and review concerns.
- **Feedback is an attack surface.** Shill clicks, bot traffic, review-bombing, and coordinated hides can poison co-visitation, popularity, and label sets. Authenticate events, rate-limit, dedupe, detect bots, downweight suspicious cohorts, and keep trusted audit labels; treat logged feedback as untrusted input to training.
- **Reliability.** Safety, consent, and seen filters must run even when the ranker or a source times out. Keep the fallback ladder from [HLD Recommendation](hld-design-recommendation.md) (previous pinned model, then popularity/chronological, then a fresh cached page) and report `fallback=true`; monitor fallback rate and segment quality metrics. Index rebuilds and embedding-model changes are releases: alias-swap the new index and keep rollback warm; a model with a mismatched feature signature must be rejected and served through the fallback rather than silently score defaults. Roll out models and policy changes through shadow/canary with guardrails ([MLOps](ai-mlops.md)).
- **Cost.** The ranker dominates variable serving cost, so candidate budget, ranker size, and feature reads are the main levers ([HLD Recommendation](hld-design-recommendation.md)). Exploration has an opportunity cost in relevance; feature freshness has a pipeline cost; model complexity buys quality only if it fits the latency budget. Track cost per successful outcome (purchase, session success), not just cost per request, and tie spend to experiment outcomes.

## Changed-constraint exercises and one negative result

Answer each as a diff to the worked design, naming the metric that would move first:

1. **New marketplace with almost no interactions.** Co-visitation and behavioral embeddings vanish; candidate generation shifts to content embeddings, context, popularity-within-segment, and editorial/exploration; cold-start slices become primary; be honest that personalization takes time.
2. **No exploration budget and no randomized traffic.** Position/popularity bias cannot be cleanly identified; train position-aware or propensity-weighted models only with stated assumptions, keep a small random position experiment if at all possible, and treat offline gains as hypotheses for a careful A/B. This is the scenario where overclaiming causal correction is easiest.
3. **High-consideration purchases with a 30-day conversion delay.** The primary metric matures slowly; use mature cohorts, delayed-feedback models or validated leading proxies, and longer experiments; do not ship on clicks or on immature conversions.
4. **Latency budget halved.** Shrink the ranker shortlist and model, move eligibility/diversity filtering earlier, and check the recall/precision loss; a cheaper ranker with the same candidate recall may beat a heavy ranker that misses the deadline.
5. **Tighter creator/category caps.** Post-filtering can cost relevance; consider listwise diversity re-ranking with calibrated utility, and judge by both short-term engagement and satisfaction/discovery guardrails.
6. **2,000 new items per week, 1,000-impression-per-item cap.** Weekly learning need is roughly `2,000 × 750 ≈ 1.5M` impressions (for ±1 point) — check it fits the fresh quota and per-user slot budget, or widen the confidence target and accept slower decisions.
7. **Click fraud or coordinated hide-bombing.** Add trust scoring and bot detection before labels reach training; downweight or exclude suspicious events; audit popularity and co-visitation inputs; do not let one attack rewrite the candidate mix.

**Negative result (illustrative composite, not a measured benchmark).** A new ranker improved offline nDCG@10 by about 4% on a held-out week of logged impressions. The A/B ran four weeks with purchases per session as the primary metric and showed no credible change; returns rose slightly on the treatment. The offline gain was largely position and popularity bias: the model learned which items occupy top slots and the held-out week was generated by the old policy, so the log rewarded reproducing the status quo. IPS reweighting on a small randomized slice gave a wide interval that could not separate the models; interleaving showed a slight preference for the incumbent; only the matured A/B settled the decision. The lesson is not "offline metrics are useless" — they are fast triage — but that an offline gain on policy-selected feedback is a hypothesis about the current logs, not evidence about a counterfactual policy. Fix the data generation (exploration, logged propensities), fix the metric protocol, and make the ship gate an outcome with a maturity window.

## Spoken answer, follow-ups, and red flags

**60–90 second spoken answer.** "Recommendation design is a funnel plus a biased, delayed log. I'd start from the product objective and label — click, purchase, satisfaction, retention — with its maturity window. Candidate generation is the recall stage: multiple sources with quotas, fresh items kept reachable, and recall@K measured separately from ranker quality. The ranker trains on exposure labels, so I'd choose negatives deliberately, correct sampled-probability bias for calibration, log position, model version, and propensities, and handle position and popularity bias with exploration or position-aware evaluation. I'd rank by calibrated expected value, apply safety, eligibility, diversity, and cold-start policy after ranking, and size exploration from the impressions needed to learn. For evaluation, offline metrics are triage; interleaving is a quick pairwise ranker check; IPS or doubly robust estimators are useful within their overlap and propensity assumptions; the ship gate is a matured randomized A/B on the primary outcome with guardrails. And I'd plan fallbacks and feedback-loop monitoring before launch, because the next model trains on the data this one produced."

**Likely follow-ups.**

- *How do you evaluate candidate generation separately?* Recall@K on a labeled or randomized relevance set, per-source contribution, coverage, and the ceiling it imposes on the ranker; clicks alone are a biased proxy.
- *Why not train directly on raw clicks?* Position and popularity bias, delayed outcomes, missing negative feedback, and feedback loops; a click model can be useful but needs debiasing and calibration.
- *How do you handle position bias?* Log position; model it for calibration and serve at target positions with stated assumptions, or randomize positions/propensities and use IPS; remove the previous rank's position from serving features.
- *How do you pick negative sampling?* Match the target: exposure negatives for pCTR, catalog/in-batch plus hard negatives for retrieval; correct sampled probability for value ranking; keep evaluation protocol fixed; watch false negatives and exposure artifacts.
- *What do you use calibration for?* Expected-value ranking, blending objectives, auctions/pricing, and policy thresholds; ranking metrics alone do not need it. It is distinct from calibrated-diversity lists.
- *Would you ship on IPS/offline gain?* No; it is triage. Report assumptions, support, effective sample size, and intervals; use interleaving for ranker pairs; use a matured A/B for product outcomes.
- *How do you detect popularity bias and feedback loops?* Track exposure/click share against catalog share, long-tail and new-item slices, position-adjusted metrics, randomized holdouts, and content-only versus behavioral candidate contributions.
- *How long should the A/B run?* At least through the maturity window of the primary outcome and typical weekly cycles, with sequential monitoring and no early peeking; parallel guardrails for returns, hides, latency.
- *Cold start for a new user or item?* Context/popularity/exploration for users; content embeddings, fresh quota, and exposure caps for items; evaluate cold-start slices; size exposure from the confidence arithmetic.
- *When is interleaving appropriate?* Fast pairwise comparison of two rankers on click preference with balanced positions; not for revenue, retention, candidate-generation changes, or cold-start policy.

**Red flags:** treating raw clicks as unbiased pCTR; using the previous rank's position as a serving feature; shipping on a logged offline gain; comparing sampled metrics across protocols; ignoring position/popularity bias and the feedback loop; claiming IPS "causally corrects" everything; optimizing clicks while hiding returns and satisfaction; declaring a win before delayed labels mature; measuring only aggregate CTR; skipping candidate recall; removing popularity entirely instead of managing it; untested fallbacks; no logging of model version, position, and propensity.

## Primary references

All numeric examples are illustrative and labeled; the chapter was last revised in December 2026, and production behavior and label delays vary by product and must be measured. The papers below are primary sources for the durable mechanisms.

- [Covington, Adams, and Sargin, "Deep Neural Networks for YouTube Recommendations," RecSys 2016](https://doi.org/10.1145/2959100.2959190) — two-stage candidate generation and ranking at scale.
- [Davidson et al., "The YouTube Video Recommendation System," RecSys 2010](https://doi.org/10.1145/1864708.1864770) — candidate generation and ranking in a real recommender.
- [Yi et al., "Sampling-Bias-Corrected Neural Modeling for Large Corpus Item Recommendations," RecSys 2019](https://doi.org/10.1145/3298689.3346996) — correcting sampling bias in large-corpus retrieval.
- [Krichene and Rendle, "On Sampled Metrics for Item Recommendation," KDD 2020](https://doi.org/10.1145/3394486.3403226) — sampled metrics can disagree with full-catalog evaluation.
- [Joachims, Swaminathan, and Schnabel, "Unbiased Learning-to-Rank with Biased Feedback," WSDM 2017](https://doi.org/10.1145/3018661.3018699) — propensity-based debiasing with position bias.
- [Wang, Golbandi, Bendersky, and Metzler, "Position Bias Estimation for Unbiased Learning to Rank in Personal Search," WSDM 2018](https://doi.org/10.1145/3159652.3159732) — estimating position effects from randomized data.
- [Schnabel, Swaminathan, Singh, Chandak, and Joachims, "Recommendations as Treatments: Debiasing Learning and Evaluation," ICML 2016](https://arxiv.org/abs/1602.05352) — propensity-based evaluation of recommenders.
- [Li, Chu, Langford, and Wang, "Unbiased Offline Evaluation of Contextual-Bandit-Based News Article Recommendation Algorithms," WSDM 2011](https://doi.org/10.1145/1935826.1935878) — replay/IPS evaluation from logged bandit feedback.
- [Radlinski, Kurup, and Joachims, "How Does Clickthrough Data Reflect Retrieval Quality?" CIKM 2008](https://doi.org/10.1145/1458082.1458092) and [Chapelle, Joachims, Radlinski, and Yue, "Large-Scale Validation and Analysis of Interleaved Search Evaluation," ACM TOIS 2012](https://doi.org/10.1145/2094072.2094078) — interleaving design and validation.
- [Chapelle, "Modeling Delayed Feedback in Display Advertising," KDD 2014](https://doi.org/10.1145/2623330.2623634) and [Ktena et al., "Addressing Delayed Feedback for Continuous Training with Neural Networks in CTR Prediction," RecSys 2019](https://doi.org/10.1145/3298689.3347002) — delayed-label bias and correction.
- [Chaney, Stewart, and Engelhardt, "How Algorithmic Confounding in Recommendation Systems Increases Homogeneity and Decreases Utility," RecSys 2018](https://doi.org/10.1145/3240323.3240370) — feedback loops, homogenization, and utility.
- [Steck, "Calibrated Recommendations," RecSys 2018](https://doi.org/10.1145/3240323.3240372) — list calibration for diversity and representation.
- [Schein, Popescul, Ungar, and Pennock, "Methods and Metrics for Cold-Start Recommendations," SIGIR 2002](https://doi.org/10.1145/564376.564421) — cold-start methods and evaluation.
- [Li, Chu, Langford, and Schapire, "A Contextual-Bandit Approach to Personalized News Article Recommendation," WWW 2010](https://doi.org/10.1145/1772690.1772758) — exploration via contextual bandits.
- [Gomez-Uribe and Hunt, "The Netflix Recommender System: Algorithms, Business Value, and Innovation," ACM TMIS 2015](https://doi.org/10.1145/2843948) — recommender metrics, offline/online experimentation, and business value in a deployed system.
