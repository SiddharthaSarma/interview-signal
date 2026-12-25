# Mathematics, Probability & Statistics for ML

Applied-scientist and ML interviews use mathematics as a reasoning tool, not a recitation. You will be asked why a formula is the right one, what it assumes, what its units are, and how it fails. This chapter builds the working foundation behind [ML Fundamentals](ai-ml-fundamentals.md), [Deep Learning](ai-deep-learning.md), [Evaluation](ai-evaluation.md), and [MLOps](ai-mlops.md): linear algebra, calculus, probability, statistics, and numerical judgment, each tied to a small example you can check by hand.

> **Interview framing:** "I can write the formula" is table stakes. "I can tell you its shape, units, assumptions, baseline, and failure mode" is the signal.

## Learning Contract

| Field | Contract |
|---|---|
| **Role fit** | Applied scientists and researchers, ML engineers, LLM engineers, inference/platform engineers, and experimentation-focused analytics engineers |
| **Level** | Core through Senior; Staff candidates are expected to derive, state assumptions, and choose the right estimator |
| **Prerequisites** | Algebra and introductory probability; read alongside [ML Fundamentals](ai-ml-fundamentals.md) and [Deep Learning](ai-deep-learning.md) rather than after them |
| **Reading time** | About 45 minutes, plus a 20-minute hand-derivation drill |

**Outcomes — after this chapter you can:**
- Translate a model or metric into shapes, units, and assumptions, and name what would falsify the derivation.
- Derive MLE/MAP for Bernoulli and Gaussian examples, the logistic and softmax gradients, and the bias–variance trade of smoothing.
- Compute and interpret standard errors, covariance-based variance reduction (including CUPED), and eigenvalue/PCA shares on small numbers.
- Explain attention scaling, log-sum-exp, and precision loss with a checkable example.
- Choose a trivial baseline and the right uncertainty statement instead of over-claiming from a single score.

**Non-goals:**
- Not a proof-based linear algebra or analysis sequence, and not matrix calculus for every layer; [Deep Learning](ai-deep-learning.md) owns architecture mechanics.
- Not a distribution catalogue or a replacement for [ML Fundamentals](ai-ml-fundamentals.md), which owns algorithms, metrics, and calibration practice.
- Not experiment design or causal identification; [Experimentation & Causal Inference](ai-experimentation-causal-inference.md) owns those.
- No claims about current hardware or framework defaults; floating-point and runtime behavior are format- and implementation-dependent (dated references below).

## Table of Contents
1. [Mental Model and Role Map](#mental-model-and-role-map)
2. [Vectors and Matrices](#vectors-and-matrices)
3. [Eigenvalues, SVD, and PCA](#eigenvalues-svd-and-pca)
4. [Gradients and Jacobians](#gradients-and-jacobians)
5. [Conditional Probability and Bayes](#conditional-probability-and-bayes)
6. [Expectation, Variance, and Covariance](#expectation-variance-and-covariance)
7. [Common Distributions](#common-distributions)
8. [MLE and MAP](#mle-and-map)
9. [Entropy, Cross-Entropy, and KL](#entropy-cross-entropy-and-kl)
10. [Numerical Intuition](#numerical-intuition)
11. [Units, Assumptions, Metrics, and Failure Analysis](#units-assumptions-metrics-and-failure-analysis)
12. [Security, Privacy, Reliability, and Cost Tradeoffs](#security-privacy-reliability-and-cost-tradeoffs)
13. [Changed-Constraint Exercises and a Negative Result](#changed-constraint-exercises-and-a-negative-result)
14. [Spoken Answer, Follow-Ups, and Red Flags](#spoken-answer-follow-ups-and-red-flags)
15. [Practice and Labs](#practice-and-labs)
16. [Primary References](#primary-references)

---

## Mental Model and Role Map

In an interview, math is a contract between a model and the world: these are the objects, this is what they mean, these are the assumptions, and this is how we estimate what we do not know. If you can state the contract, you can debug the model and challenge an inflated claim.

Ask four questions of every formula: **shape** (what multiplies what?), **units** (probability, nats, squared target units?), **assumption** (i.i.d. samples, correct likelihood, linearity, independence?), and **sanity check** (does a trivial baseline or one numeric example agree?). The chain is: `question → objects (shape, units) → assumptions → estimator → uncertainty → decision`.

| Role | Prioritize | Typical interview use |
|---|---|---|
| **Applied Scientist / Research** | Eigen/SVD, MLE/MAP, entropy/KL, covariance/CUPED | Derive an estimator or loss, defend assumptions, design an ablation or experiment |
| **ML Engineer** | Shapes, gradients, conditioning, calibration, failure analysis | Debug training, choose a baseline, explain why an offline score is uncertain |
| **LLM Engineer** | Conditional probability, cross-entropy, softmax, KL, attention scaling | Explain next-token loss, perplexity, overconfidence, and context scoring |
| **Inference / Platform** | Matrix shapes, low-rank structure, precision, log-sum-exp | Reason about FLOPs, quantized formats, and numerical stability; see [Napkin Math for AI Inference](ai-inference-napkin-math.md) |
| **Experimentation / Analytics** | Base rates, sampling error, covariance, paired variance | Interpret lifts, confidence intervals, and guardrails; see [Experimentation & Causal Inference](ai-experimentation-causal-inference.md) |

---

## Vectors and Matrices

A vector is an ordered list of numbers: an embedding, a feature row, or a distribution over classes. A matrix is a linear map: it sends one vector space to another, and its columns are the images of the basis vectors. The dot product `a·b = Σ aᵢbᵢ` measures alignment; `cos(a,b) = a·b / (‖a‖‖b‖)` is scale-free. For `a = (3,4)` and `b = (1,2)`, `a·b = 11`, `‖a‖ = 5`, `‖b‖ = √5 ≈ 2.236`, so `cos ≈ 0.984`—the vectors point in nearly the same direction, which is not the same as being the same length.

Useful vocabulary: **rank** = number of independent directions; **determinant** = volume scaling and whether the map is invertible; **inverse** = undoing the map when it exists; **symmetric positive semidefinite (PSD)** = `vᵀΣv ≥ 0` for all `v`, the defining property of a covariance matrix. Always track shapes: a shape error is the cheapest bug to catch and the most embarrassing to miss.

| Object | Shape | What the shape means |
|---|---|---|
| `X`, design/feature matrix | `(n, d)` | `n` examples, `d` features; `Xw` is `(n,)` |
| `w`, weight vector | `(d,)` | One score per feature; `XᵀX` is `(d, d)` |
| `Q`, `K`, `V` for one head | `(T, d_k)`, `(T, d_k)`, `(T, d_v)` | `T` tokens; `QKᵀ` is `(T, T)` attention scores |
| Embedding table | `(V, d)` | A token or item ID selects one row |
| Covariance `Σ` | `(d, d)` | Symmetric PSD; `d` is feature count, not `n` |
| Batch logits | `(B, T, V)` | `B` sequences, `T` positions, `V` vocabulary entries |

A `(m×n)` by `(n×k)` matrix multiply costs about `2mnk` FLOPs (multiply–add counted as two); this is why `QKᵀ` and the feed-forward layers dominate inference arithmetic. [Napkin Math for AI Inference](ai-inference-napkin-math.md) turns those counts into time and cost.

## Eigenvalues, SVD, and PCA

Eigenvectors are directions a linear map stretches without rotating; eigenvalues are the stretch factors. For a symmetric covariance matrix `Σ`, eigenvectors are orthogonal and eigenvalues are the variances along them. The covariance is PSD because `vᵀΣv = Var(vᵀX) ≥ 0`, and its trace equals total variance.

**Worked example (synthetic two-feature covariance, units squared):** `Σ = [[4, 2], [2, 4]]`. Solve `det(Σ − λI) = (4−λ)² − 4 = 0`, giving `λ = 6` or `λ = 2`. For `λ = 6`, `(4−6)x + 2y = 0` gives `x = y`, so the first direction is `v₁ = (1,1)/√2`; for `λ = 2`, `x = −y`, so `v₂ = (1,−1)/√2`. Total variance is `trace(Σ) = 8`; the first component explains `6/8 = 75%`. Project the point `(2,0)` onto PC1: `(2+0)/√2 = 1.414`. Reconstructing from PC1 alone gives `(1,1)`, leaving residual `(1,−1)` with squared norm `2`—exactly the dropped eigenvalue. That is PCA in one line: keep the directions with the largest variance and accept the residual variance as your error.

**SVD** generalizes this to any matrix: `A = UΣVᵀ`, where `U` and `V` are orthogonal and `Σ` holds non-negative singular values `σᵢ` in descending order. For a centered data matrix `X_c`, the covariance eigenvalues are `λᵢ = σᵢ²/(n−1)`, and the best rank-`r` approximation (Eckart–Young) leaves squared Frobenius error `Σᵢ₊₁ σᵢ²`, i.e. the dropped variance `(n−1) Σᵢ₊₁ λᵢ`. Low-rank structure is why embeddings compress, why low-rank adapters can be effective, and why an attention score matrix `QKᵀ` has rank at most `min(T, d_k)`—though the resulting attention output need not be low-rank.

**PCA** is the unsupervised application: center (and usually standardize) the features, then project onto the top eigenvectors. Cautions: variance is not task relevance, so a high-variance nuisance direction can dominate; scaling changes the answer because eigenvalues carry units; and nonlinear structure may need features or kernels. The condition number `κ = σ_max/σ_min` measures collinearity: large `κ` amplifies noise in `A⁻¹` and slows gradient descent, which is why standardization and ridge regularization are conditioning fixes. [ML Fundamentals](ai-ml-fundamentals.md) covers the applied PCA and clustering guidance.

## Gradients and Jacobians

A derivative answers "if I nudge this input, how does the output move?" For `f: Rⁿ → R`, the gradient `∇f` is an `n`-vector of partials with the same shape as the input (or parameter). For `f: Rⁿ → Rᵐ`, the Jacobian `J` is `m×n` with `Jᵢⱼ = ∂fᵢ/∂xⱼ`, and the chain rule is matrix multiplication along shapes: `J_{f∘g} = J_f(g(x)) J_g(x)`. Reverse-mode backpropagation applies vector–Jacobian products from the scalar loss backward and costs roughly a constant multiple of a forward pass for a scalar loss; it does not materialize an `m×p` parameter Jacobian. Forward-mode products are attractive when inputs are few relative to outputs; reverse mode wins when one scalar loss depends on many parameters.

**Worked logistic step (synthetic single example):** `x = (2,−1)`, `y = 1`, `θ = (w₁,w₂,b) = (0.5,0.5,0)`, so `z = 2(0.5) − 1(0.5) + 0 = 0.5`, `p = σ(z) = 0.6225`, and `L = −ln p = 0.4741`. For binary cross-entropy, `dL/dp = −y/p + (1−y)/(1−p)` and `dp/dz = p(1−p)`, so the product simplifies to `dL/dz = p − y = −0.3775`. Therefore `∂L/∂θ = (p−y)(2,−1,1) = (−0.7551, 0.3775, −0.3775)`. With step `η = 0.1`: `θ' = (0.5755, 0.4622, 0.0378)`, giving `z' = 0.7265`, `p' = 0.6740`, and `L' = 0.3945`. Loss fell; that is one update, not convergence.

**Softmax + cross-entropy:** for logits `z` and one-hot target `y`, `L = −z_y + ln Σₖ e^{z_k}`, and `∂L/∂zⱼ = pⱼ − yⱼ`. On `z = (2,1,0)` with the target at index 0, `p = (0.665, 0.245, 0.090)`, `L = 0.408`, and the gradient is `(−0.335, 0.245, 0.090)`. The gradient is bounded in `(−1,1)` and sums to zero; a wrong class gets positive gradient (pushed down), while the correct class still has negative gradient whenever `p < 1`. This bounded, well-behaved gradient is a major reason classifiers train on logits with cross-entropy rather than MSE on probabilities. [Deep Learning](ai-deep-learning.md) develops the full backprop and optimizer picture.

**Finite-difference check:** `(L(θ + εeᵢ) − L(θ − εeᵢ))/(2ε)` approximates a partial derivative with truncation error `O(ε²)` and roundoff error `O(ulp/ε)`. Use float64, a tiny model, and an `ε` between those regimes (commonly around `1e-5`–`1e-6`); compare relative error, and never run the check on a full training step.

## Conditional Probability and Bayes

Conditional probability is how evidence updates belief: `P(A|B) = P(A∩B)/P(B) = P(B|A)P(A)/P(B)`. The denominator is total probability, `P(B) = P(B|A)P(A) + P(B|¬A)P(¬A)`. In odds form, `posterior odds = prior odds × likelihood ratio`; conditionally independent evidence multiplies its likelihood ratios, which is why log-odds add.

**Worked example (synthetic ticket refund classifier):** 8% of tickets are genuinely refund-eligible; the classifier catches 90% of eligible tickets (TPR) and wrongly flags 5% of ineligible tickets (FPR). Then `P(refund | flagged) = (0.08×0.90) / (0.08×0.90 + 0.92×0.05) = 0.072 / 0.118 = 0.610`. In odds form: prior odds `0.08/0.92 = 0.087`, likelihood ratio `0.90/0.05 = 18`, posterior odds `1.565`, so probability `1.565/2.565 = 0.610`. Change the base rate to 1% while keeping the classifier: `P(refund | flagged) = 0.009 / (0.009 + 0.99×0.05) = 0.154`. Same test, very different meaning.

| Base rate of refund | P(refund if flagged) |
|---|---|
| 8% | 0.61 |
| 1% | 0.15 |

This is base-rate neglect, and it is the most common probability mistake in product and evaluation interviews. It also separates **independence** (`P(A∩B) = P(A)P(B)`) from **conditional independence** (`P(A∩B|C) = P(A|C)P(B|C)`): Naive Bayes assumes the latter and still often ranks classes well; see [ML Fundamentals](ai-ml-fundamentals.md). A calibrated model maps scores to probabilities at its training prevalence; shifting prevalence or the label mix changes that mapping, so recalibrate or adjust priors explicitly. In language models, next-token probabilities are conditional draws: `P(y₁…y_T | x) = Πₜ P(yₜ | y_<ₜ, x)`, with each factor produced by a softmax over logits; tokens are not independent, and the product is why sequence log-probabilities are sums of log-probabilities.

## Expectation, Variance, and Covariance

Expectation is linear: `E[aX + bY] = aE[X] + bE[Y]`. Variance is not: `Var(X+Y) = Var(X) + Var(Y) + 2Cov(X,Y)`, where `Cov(X,Y) = E[XY] − E[X]E[Y]`. Covariance has units of `X·Y`, while correlation `ρ = Cov(X,Y)/(σ_X σ_Y)` is dimensionless in `[−1,1]`; correlation is invariant to affine rescaling up to sign. Sample covariance uses `n−1` for an unbiased estimate; the covariance matrix is PSD because `vᵀΣv = Var(vᵀX)`.

**Evaluation uncertainty (synthetic):** accuracy on `n` examples is a mean of Bernoulli outcomes, so `SE = √(p(1−p)/n)`. At `p = 0.86`: `n = 400` gives `SE = √(0.1204/400) = 0.0173`, a 95% interval of about `0.86 ± 0.034` = `[0.826, 0.894]`; `n = 100` gives `SE = 0.0347`, or `[0.792, 0.928]`. Four times the data halves the interval; 100 examples cannot support a 2-point claim. This normal approximation is shaky for small `n` or rates near 0/1, and paired or clustered data need different variance formulas—[Experimentation & Causal Inference](ai-experimentation-causal-inference.md) covers paired, clustered, and exact/bootstrap intervals, and [Evaluation](ai-evaluation.md) covers the bootstrap workflow.

**Paired data:** for the same examples or users measured twice, `Var(Y−X) = Var(X) + Var(Y) − 2Cov(X,Y)`. If both have variance `σ²` and correlation `ρ = 0.6`, the paired difference has variance `0.4 × 2σ² = 0.8σ²` instead of `2σ²`: a 60% variance reduction, standard error `×0.63`, and roughly 2.5× the effective sample size. This is why paired comparisons are the default for offline eval on the same items.

**CUPED, the covariance identity behind it:** let `X` be a pre-experiment covariate and `Y` the outcome. With `θ = Cov(Y,X)/Var(X)`, the adjusted estimator `Y' = Y − θ(X − E[X])` has the same expectation as `Y` and variance `Var(Y)(1−ρ²)`. For `Var(X)=4`, `Var(Y)=9`, `ρ=0.6`, we get `Cov=3.6`, `θ=0.9`, and `Var(Y') = 9 − 3.6²/4 = 5.76 = 0.64 × 9`: 36% variance reduction, or about 1.56× effective sample. The design and decision rules live in [Experimentation & Causal Inference](ai-experimentation-causal-inference.md). Correlation is not causation: confounders, reverse causality, and selection can produce any correlation; see that chapter before making a causal claim.

## Common Distributions

Pick a distribution by asking what is random and what is fixed: one yes/no outcome, a count in a fixed window, a category, a waiting time, or a rate.

| Distribution | Mean / variance | Where it appears in ML |
|---|---|---|
| **Bernoulli(p)** | `p` / `p(1−p)` | One resolved ticket, one click, one flagged answer |
| **Binomial(n,p)** | `np` / `np(1−p)` | Number correct or resolved out of `n` fixed trials |
| **Categorical(p)** | mean vector `p`; indicator variance `pⱼ(1−pⱼ)` | Next token, class label, one draw from `K` classes |
| **Multinomial(n,p)** | means `npⱼ`; covariances `−npⱼpₖ` | Token or class counts per document/window |
| **Poisson(λ)** | `λ` / `λ` (mean = variance) | Events per interval: arrivals, escalations; `P(0) = e^{−λ}` |
| **Geometric(p)** | `1/p` / `(1−p)/p²` | Trials until first success; retries under a memoryless model |
| **Exponential(λ)** | `1/λ` / `1/λ²` | Waiting time between Poisson events; not a default latency model |
| **Normal(μ,σ²)** | `μ` / `σ²` | Noise and sums/means via CLT; ~95% within `μ ± 1.96σ` |
| **Uniform(a,b)** | `(a+b)/2` / `(b−a)²/12` | Hash buckets, seeded randomness, simple random assignment |
| **Beta(α,β)** | `α/(α+β)` / `αβ/((α+β)²(α+β+1))` | Unknown probability or rate; conjugate prior for Bernoulli |
| **Dirichlet(α)** | mean vector `α/α₀`, where `α₀ = Σαᵢ` | Distribution over `K` categories; topic proportions |

Useful updates: Beta is conjugate to Bernoulli—prior `Beta(α,β)` plus `k` successes in `n` trials gives posterior `Beta(α+k, β+n−k)`. If escalations arrive at `λ = 3` per hour, `P(0) = e^{−3} ≈ 0.050`, so the chance of at least one is about 95%; that is also why rare safety counts are hard to bound. Poisson assumes independent events at a constant rate; bursty or correlated traffic violates it (overdispersion), and raw latency is usually right-skewed rather than exponential or normal. Check the empirical distribution before assuming a parametric family.

## MLE and MAP

The likelihood of parameters `θ` given data is `L(θ) = Π p(xᵢ | θ)`. Maximizing it is the same as maximizing the log-likelihood `ℓ(θ) = Σ ln p(xᵢ | θ)`, because `ln` is monotone. **MLE** maximizes `ℓ(θ)`; **MAP** maximizes `ℓ(θ) + ln p(θ)`, adding a prior; the **posterior mean** is `E[θ | data]`, which is a different point estimate and, unlike a single MAP value, comes with a distribution. For squared-error loss the posterior mean is Bayes-optimal; for a uniform prior, MAP coincides with MLE.

**Bernoulli worked example:** observe `k = 7` successes in `n = 10` trials. The log-likelihood is `ℓ(p) = 7 ln p + 3 ln(1−p)`. Setting the score to zero: `7/p − 3/(1−p) = 0` gives `7(1−p) = 3p`, so `p̂_MLE = 0.7`. The second derivative is `−7/p² − 3/(1−p)² = −47.6 < 0` at `p = 0.7`, so this is a maximum. Add a `Beta(2,2)` prior, whose log density is `ln θ + ln(1−θ)` for success probability `θ`: the MAP score is `8/θ − 4/(1−θ) = 0`, giving `θ̂_MAP = 8/12 = 0.667`. The posterior is `Beta(9,5)`, with mean `9/14 = 0.643`. Notice that add-one smoothing, `(7+1)/(10+2) = 0.667`, is exactly the MAP estimate under `Beta(2,2)`—a pseudo-count choice, not a neutral default.

**Gaussian and ridge:** with `yᵢ = wᵀxᵢ + εᵢ`, `εᵢ ~ N(0, σ²)`, `−ln L = (n/2)ln(2πσ²) + (1/(2σ²))Σ(yᵢ − wᵀxᵢ)²`, so MLE is least squares. Putting a Gaussian prior `w ~ N(0, τ²I)` adds `(1/(2τ²))‖w‖²`; multiplying by `2σ²` gives the ridge objective `Σ residuals² + (σ²/τ²)‖w‖²`, i.e. penalty `λ = σ²/τ²`. Large prior variance (weak belief in small weights) means small `λ`; a strong prior with small `τ²` shrinks harder. Logistic regression has no closed form; its negative log-likelihood is binary cross-entropy, whose gradient `(p−y)x` was derived above. MLE is parameter fitting, not model selection: choose features, regularization, and model family on held-out data or cross-validation ([ML Fundamentals](ai-ml-fundamentals.md)).

## Entropy, Cross-Entropy, and KL

Entropy measures the average surprise or uncertainty of a distribution. Use natural logs for **nats** or base 2 for **bits**; `1 nat = 1/ln 2 ≈ 1.443 bits`. For distribution `p`, `H(p) = −Σ pᵢ ln pᵢ`, with `0 ln 0 = 0`. Cross-entropy scores a model `q` against the true `p`, and decomposes into entropy plus KL divergence:

$$
H(p,q) = -\sum_i p_i \ln q_i = H(p) + D_{\mathrm{KL}}(p \| q), \qquad D_{\mathrm{KL}}(p \| q) = \sum_i p_i \ln \frac{p_i}{q_i}
$$

**Worked numbers (synthetic):** let `p = (0.75, 0.25)` and `q = (0.5, 0.5)`. Then `H(p) = 0.5623 nats` (`0.811 bits`), `H(p,q) = ln 2 = 0.6931 nats`, and `KL(p‖q) = 0.1308 nats` (`0.189 bits`). Reverse the direction: `KL(q‖p) = 0.5 ln(0.5/0.75) + 0.5 ln(0.5/0.25) = 0.1438 nats`. The decomposition is algebraic (`−Σ p ln q = −Σ p ln p + Σ p ln(p/q)`), and non-negativity is Gibbs' inequality. KL is not symmetric and is not a metric: it is non-negative, zero only when the distributions agree, infinite when `pᵢ > 0` but `qᵢ = 0`, and it fails the triangle inequality. Direction matters because the expectation is taken under the first argument.

For a one-hot target `p = y`, cross-entropy is `−ln q_y`: negative log-likelihood. Averaging over examples gives the training loss; **perplexity** is `exp(mean NLL in nats)` (or `2^(mean NLL in bits)`), the effective number of equally likely choices. A mean NLL of `0.693` nats per token gives perplexity `2.0`; `3.0` nats gives about `20.1`. A uniform predictor over `K` classes has NLL `ln K` and perplexity `K`, which is your baseline. Perplexity is tokenizer-dependent: compare models on the same tokenizer, or report bits per byte. Low perplexity does not imply correctness or calibration—entropy and cross-entropy measure probability quality, while accuracy measures decisions.

The softmax-plus-cross-entropy gradient `pⱼ − yⱼ` follows from the same identity: `L = −z_y + ln Σₖ e^{z_k}`, so `∂L/∂zⱼ = pⱼ − yⱼ`. KL also appears in two common ML objectives: knowledge distillation matches a student to a teacher's soft distribution (Hinton et al., 2015), and KL-regularized RLHF penalizes drift from a reference policy (Ouyang et al., 2022). Always check which direction and scale (nats, bits, per token) the objective uses. Cross-entropy is a proper scoring rule that punishes confident wrong predictions without bound; Brier score is bounded, and both differ from accuracy ([ML Fundamentals](ai-ml-fundamentals.md) covers calibration and Brier). For the gradient derivation practice, see [Deep Learning](ai-deep-learning.md).

## Numerical Intuition

Real arithmetic happens in finite precision. The important practical facts are unit roundoff, dynamic range, and cancellation.

| Format | Storage bits | Precision bits (incl. implicit 1) | Approx. decimal digits | Typical max finite | Unit roundoff |
|---|---|---|---|---|---|
| **FP32** | 32 | 24 | ~7.2 | ~3.4e38 | `2⁻²⁴ ≈ 6.0e-8` |
| **FP16** | 16 | 11 | ~3.3 | 65,504 | `2⁻¹¹ ≈ 4.9e-4` |
| **BF16** | 16 | 8 | ~2.4 | ~3.4e38 | `2⁻⁸ ≈ 3.9e-3` |

These are format-level facts (IEEE 754-2019); supported ops, speedups, and overflow behavior depend on kernels and hardware, so verify the stack you run ([Kernel Engineering & Quantization](ai-inference-kernels-quantization.md)). In FP32, adding `1e-8` to `1` rounds back to `1` because the half-ulp at `1` is about `5.96e-8`; in BF16, `1 + 0.001` also rounds to `1` because the half-ulp is `3.9e-3`. A small gradient or loss increment added to a large accumulated value can vanish, and FP16 overflows above 65,504. Accumulate sums and reductions in FP32 when inputs are lower precision.

**Softmax and log-sum-exp:** never compute `ln(Σ e^{zᵢ})` directly when logits can be large. For `z = (1000, 1001, 1002)`, `e^{1002}` overflows FP32. Subtract the maximum: `m = 1002`, shifted logits `(−2,−1,0)`, `Σ e^{z−m} = 1.5032`, so `logsumexp = 1002 + ln(1.5032) = 1002.4076` and `p = (0.0900, 0.2447, 0.6652)`. The probabilities match those for `(2,1,0)`. In general, `log_softmax(z)ᵢ = zᵢ − logsumexp(z)` avoids forming tiny probabilities before taking logs. The same `max`-shift trick applies to `log σ(z)` and any stable softplus.

**Cancellation and conditioning:** for values around `1e8`, `E[X²] − E[X]²` subtracts two numbers near `1e16`; the FP32 ulp there is about `1.2e9`, and even FP64 loses small variances, so the variance can be catastrophically wrong. Center the data first or use a two-pass/Welford algorithm. Conditioning (`κ = σ_max/σ_min`) governs how much input error is amplified: ill-conditioned least squares and slow gradient descent are often the same disease, treated with scaling, ridge, normalization, or better features. A zero probability is worse than a small one: `−ln 0 = +∞`; clipping at `1e-12` caps one example at about `27.6 nats` but distorts calibration, whereas smoothing or a prior is a modeling fix. When writing your own sigmoid, branch on the sign before exponentiating, or use a library's stable implementation.

## Units, Assumptions, Metrics, and Failure Analysis

Most interview "gotchas" are unit or assumption errors. Write the units down before computing.

| Quantity | Unit | Note |
|---|---|---|
| Probability | dimensionless `[0,1]` | A calibrated score is relative to its prevalence |
| Logit | dimensionless | Log-odds; input to softmax/sigmoid |
| Cross-entropy / NLL | nats or bits per example/token | `ln` gives nats; `log2` gives bits; `1 nat ≈ 1.443 bits` |
| Perplexity | dimensionless | `exp(mean NLL in nats)`; tokenizer-dependent |
| Accuracy / resolution rate | proportion `[0,1]` | Always report `n` and an interval |
| Variance / covariance | `X²` / `X·Y` | Scale-dependent; covariance changes if units change |
| Correlation | dimensionless `[−1,1]` | Affine invariant up to sign |
| Gradient | loss units per parameter unit | Depends on loss reduction (sum vs mean) and batch size |

**Baselines and metrics:** before a clever model, compute the trivial one—mean predictor for regression, class prior for classification, uniform next-token distribution (cross-entropy `ln K`) for language modeling, zero-variance reconstruction for PCA, and uniform attention (entropy `ln T`) for attention. Report the metric that matches the decision: NLL/cross-entropy in nats per example or token, Brier score and calibration for probability quality, accuracy/resolution with `n` and a confidence interval, reconstruction variance and condition number for linear algebra. Pair every metric with uncertainty: Bernoulli standard errors for rates, paired resampling for the same examples, and covariance/block methods for dependent data. A single score without `n`, dataset version, and interval is an anecdote ([Evaluation](ai-evaluation.md), [Experimentation & Causal Inference](ai-experimentation-causal-inference.md)).

| Symptom | Mathematical cause | Check or fix |
|---|---|---|
| Confident wrong answer blows up loss | `q_y` near 0 → huge NLL | Inspect log-loss outliers; smooth/prior; calibrate; don't just clip |
| Surprising flag at low base rate | Prior dominates likelihood | Bayes; check prevalence shift; recalibrate |
| Attention nearly one-hot or nearly uniform | Logit spread too large or too small | Check `1/√d_k` scaling and variance; inspect entropy |
| Softmax NaN/Inf or saturated | Raw `e^z` overflow or fp16 range | Subtract max; log-sum-exp; FP32 accumulators |
| Unstable coefficients, huge weights | Collinear features, large `κ` | Ridge, drop/reduce features, standardize, inspect `κ` |
| PCA keeps 95% variance, task worsens | Variance is not label relevance | Validate on the task; consider supervised projection |
| Too-narrow CI on correlated examples | i.i.d. assumption violated | Paired/cluster/bootstrap intervals; see experimentation |
| Zero probability or overfit small `n` | MLE on sparse data, no prior | MAP/smoothing, held-out evaluation, sensitivity check |
| "Significant" but tiny or contradictory | No MDE, many looks, multiple slices | Pre-register primary, MDE, and multiplicity control |

Assumptions worth naming out loud: i.i.d. sampling and stationarity; correct likelihood/link; conditional independence in Naive Bayes; Gaussian noise for least squares; linearity or the chosen basis; unbiased labels; and that the evaluation sample represents the deployment population. If the data are paired, clustered, or drifting, the formula's standard error is wrong even when the point estimate looks fine.

## Security, Privacy, Reliability, and Cost Tradeoffs

- **Privacy:** embeddings, probabilities, likelihoods, and gradients are derived from user data. Embeddings can leak information through inversion attacks, membership inference can exploit loss/perplexity signals, and language models have been shown to reproduce training data (Morris et al., 2023; Shokri et al., 2017; Carlini et al., 2021); differential privacy with clipping and calibrated noise is a mitigation for shared aggregates (Abadi et al., 2016). Avoid logging raw prompts, logits, or per-example probabilities to broad dashboards; restrict access, minimize retention, suppress small cells, and use clipping plus calibrated noise when sharing aggregates.
- **Security:** checkpoints and gradients are sensitive artifacts; gradient inversion can reconstruct training inputs (Zhu et al., 2019). Clipping is also a privacy mechanism in DP-SGD, but it changes the optimization objective—do not claim privacy or security from clipping alone. Access control, provenance, and authorization remain system controls; probability math does not replace them.
- **Reliability:** numerical instability produces NaNs, overflows, and silently wrong variances; wrong priors or prevalence shifts produce calibrated-looking but wrong probabilities; ill-conditioning makes retraining unstable. Keep a trivial baseline, check finite-difference gradients on tiny models, track loss on a fixed holdout, and make precision/format assumptions explicit.
- **Cost:** matrix multiplies cost `2mnk` FLOPs, attention scores cost `O(T² d_k)` per head, and covariance/SVD cost grows with `n d²` (plus iterations for randomized/truncated methods). Lower precision or low-rank approximations can cut memory and compute, but bytes are not automatically latency—[MLOps](ai-mlops.md) and [Kernel Engineering & Quantization](ai-inference-kernels-quantization.md) cover measuring the end-to-end effect. Statistically, underpowered evaluations waste data and repeated peeking inflates false positives; pairing, blocking, or a good covariate (CUPED) can buy effective sample size more cheaply than more traffic ([Experimentation & Causal Inference](ai-experimentation-causal-inference.md)). Calibration also has an operational cost: miscalibrated scores waste scarce human review capacity.

## Changed-Constraint Exercises and a Negative Result

| Changed constraint | Recompute | Consequence |
|---|---|---|
| Attention `d_k` doubles 64→256, same i.i.d. `q,k` | Raw dot-product std `√d_k`: 8→16; with `1/√d_k`: std 1; with `1/d_k`: 0.125→0.0625 | Unscaled logits have std 16 (tens of units of spread) and softmax saturates; `1/d_k` over-shrinks; keep `1/√d_k` and check empirical variance |
| Refund base rate 8%→1% | `P(refund if flagged)` falls 0.61→0.154 | Same test, far lower precision; recalibrate/raise threshold and revisit review capacity |
| Eval `n` 400→100 at `p = 0.86` | 95% half-width 3.4pp→6.8pp | A 2pp difference is unsupported; add data or use a paired design (experimentation chapter) |
| CUPED correlation `ρ` 0.6→0.3 | Variance reduction 36%→9%; effective sample `1.56×`→`1.10×` | A weak covariate buys little; more traffic or a better covariate is needed |
| Prior `Beta(2,2)`→`Beta(20,20)` with 7/10 | MAP 0.667→0.542 | Stronger prior shrinks harder; wrong strong prior biases; justify prior strength and test sensitivity |
| FP32→BF16 | Half-ulp at 1: `5.96e-8`→`3.9e-3` | `1 + 0.001` rounds to 1; small gradient/loss increments vanish; use FP32 accumulators and loss scaling |

**Negative result (illustrative): zero-count MLE produces infinite log loss.** Suppose a new failure mode is observed `0` times in `20` trials. The MLE is `p̂ = 0`; if the failure then appears in a held-out example, cross-entropy is `−ln 0 = +∞`, so one surprise can dominate the average and make the comparison meaningless. Add-one smoothing gives `q = (0+1)/(20+2) = 1/22 = 0.0455`. A single surprise then costs `−ln(1/22) = 3.09 nats`; 20 held-out no-failure examples cost `20 × −ln(21/22) = 0.930 nats` in total. If the true failure rate is 5%, the smoothed model's expected cross-entropy is `−[0.05 ln(0.0455) + 0.95 ln(0.9545)] = 0.199 nats/trial`, while the MLE has infinite expected loss; if the event is truly impossible, the MLE is right and smoothing pays the 0.930-nat premium. The lesson is not "always smooth" but "a prior is an explicit bet about possible events; add-one is `Beta(2,2)` MAP, not a neutral correction." Clipping at `1e-12` caps one surprise at `27.6 nats` but hides the modeling problem; smoothing or a prior changes the estimate, so test it on held-out data and report the sensitivity.

## Spoken Answer, Follow-Ups, and Red Flags

**Spoken answer (60–90 seconds) — "What math do you actually use in an applied-scientist or ML role?"**
"I use math to check whether a model and a claim are well-posed. For next-token prediction the target is one-hot, so loss is `−ln q_y`, which is cross-entropy = entropy + KL. With logits, `L = −z_y + ln Σ e^{z_j}` and the gradient is `p_j − y_j`: bounded, zero-sum, and well-behaved—for `z=(2,1,0)` with the true class at index 0 it's `(−0.335, 0.245, 0.090)`. I implement log-softmax with the max shift, compare against a uniform baseline `ln K`, and evaluate on a fixed holdout. For an experiment, I start from Bernoulli standard errors and covariate adjustment: pairing or a pre-period covariate can remove variance when errors correlate, which the experimentation chapter turns into a design. I always ask for shapes, units, assumptions, and a trivial baseline before trusting a number."

**Follow-ups:**
- **Why scale attention by `1/√d_k`?** If `q,k` entries are independent with mean 0 and variance 1, `q·k = Σ qᵢkᵢ` has mean 0 and variance `d_k`, so unscaled scores have std `√d_k`; `1/√d_k` restores unit variance and keeps softmax out of saturation. `1/d_k` over-shrinks toward uniform attention.
- **Which KL direction, and why is it not a metric?** `D(p‖q)` weights errors by `p`; it is asymmetric, lacks the triangle inequality, and is infinite when `p` has mass where `q` does not. The objective determines the direction—distillation and reference-policy penalties are not interchangeable.
- **MLE vs MAP vs posterior mean?** MLE uses only the likelihood; MAP adds a prior and returns a mode; posterior mean returns the Bayes estimate under squared error and comes with a distribution. More regularization/prior can reduce variance but introduce bias.
- **Why `n−1` in sample covariance, and why isn't that enough?** It makes the sample covariance unbiased for i.i.d. data; it does not fix clustering, pairing, nonstationarity, or the bias of nonlinear functions like ratios—use the matching design or bootstrap.
- **Why is cross-entropy harsher than accuracy or Brier?** It is a proper scoring rule that rewards honest probabilities and penalizes overconfidence without bound; accuracy ignores confidence, and Brier is bounded. Low loss implies good probabilities, not necessarily a good decision threshold.
- **When does PCA mislead?** When variance is not the task signal, features are unscaled, outliers dominate, or the structure is nonlinear. "95% variance" is a statement about `X`, not about `y`.

**Red flags:** reciting formulas without shapes, units, or assumptions; comparing perplexity across tokenizers; claiming low perplexity or low entropy means correctness; treating "95% variance retained" as "95% performance"; interpreting KL as symmetric or a distance; ignoring base rates when reading a classifier flag; quoting a point estimate with no `n` or interval; treating correlation as causation; using `p=0`/`p=1` estimates or clipping to hide a modeling failure; and blaming the learning rate for what is actually a scaling or conditioning problem.

## Practice and Labs

- `labs/ai/classical-ml-baseline/` (LP-01) exercises leakage-safe preprocessing, confusion-matrix and PR/calibration metrics, and threshold selection on a synthetic dirty dataset; use it to connect these derivations to a baseline.
- `labs/ai/dl-llm-mechanics/` (LP-02) implements numerical gradient checks, one optimizer update, causal attention, and stable softmax; run its known-answer fixtures after working through sections 4, 9, and 10.
- `labs/ai/eval-statistics/` (LP-03) implements paired, clustered/bootstrap, and judge-agreement uncertainty; take it after the covariance section and before [Experimentation & Causal Inference](ai-experimentation-causal-inference.md).

## Primary References

Years are publication or revision years so that volatile details can be checked against the primary source. Verify library, kernel, and hardware behavior against the version you actually run rather than against this chapter.

- Casella, G., & Berger, R. L. (2002). *Statistical Inference* (2nd ed.). Duxbury. — MLE, sampling distributions, confidence intervals, tests.
- Boyd, S., & Vandenberghe, L. (2004). *Convex Optimization*. Cambridge University Press. — gradients, Jacobians, conditioning, convexity.
- Strang, G. (2023). *Introduction to Linear Algebra* (6th ed.). Wellesley-Cambridge Press; Golub, G. H., & Van Loan, C. F. (2013). *Matrix Computations* (4th ed.). Johns Hopkins University Press. — eigen/SVD, rank, conditioning.
- Goodfellow, I., Bengio, Y., & Courville, A. (2016). *Deep Learning*. MIT Press. — matrix calculus, backpropagation, attention, numerical concerns.
- Murphy, K. P. (2022). *Probabilistic Machine Learning: An Introduction*. MIT Press. — MLE/MAP, exponential families, PCA, regression.
- Cover, T. M., & Thomas, J. A. (2006). *Elements of Information Theory* (2nd ed.). Wiley. — entropy, cross-entropy, KL, data processing.
- Gneiting, T., & Raftery, A. E. (2007). "Strictly Proper Scoring Rules, Prediction, and Estimation." *Journal of the American Statistical Association* 102(477), 359–378. — log loss, Brier, calibration.
- Hinton, G., Vinyals, O., & Dean, J. (2015). "Distilling the Knowledge in a Neural Network." arXiv:1503.02531. — soft-target cross-entropy/KL.
- Ouyang, L., et al. (2022). "Training language models to follow instructions with human feedback." arXiv:2203.02155. — KL-to-reference penalty in RLHF.
- Vaswani, A., et al. (2017). "Attention Is All You Need." NeurIPS 2017; arXiv:1706.03762. — scaled dot-product attention.
- Kingma, D. P., & Ba, J. (2015). "Adam: A Method for Stochastic Optimization." ICLR 2015; arXiv:1412.6980; Loshchilov, I., & Hutter, F. (2019). "Decoupled Weight Decay Regularization." ICLR 2019; arXiv:1711.05101. — optimizer/gradient context.
- Deng, A., Xu, Y., Kohavi, R., & Walker, T. (2013). "Improving the Sensitivity of Online Controlled Experiments by Utilizing Pre-Experiment Data." WSDM 2013. — CUPED covariance reduction.
- Higham, N. J. (2002). *Accuracy and Stability of Numerical Algorithms* (2nd ed.). SIAM. — conditioning, cancellation, stability.
- IEEE (2019). *IEEE Standard for Floating-Point Arithmetic* (IEEE 754-2019). — formats, rounding, special values.
- Micikevicius, P., et al. (2018). "Mixed Precision Training." ICLR 2018; arXiv:1710.03740; Kalamkar, D., et al. (2019). "A Study of BFLOAT16 for Deep Learning Training." arXiv:1905.12322. — FP16/BF16 practice.
- Abadi, M., et al. (2016). "Deep Learning with Differential Privacy." ACM CCS 2016. — clipping and noise; privacy cost.
- Carlini, N., et al. (2021). "Extracting Training Data from Large Language Models." USENIX Security 2021; Zhu, L., Liu, Z., & Han, S. (2019). "Deep Leakage from Gradients." NeurIPS 2019. — data leakage from models and gradients.
- Morris, J. X., Kuleshov, V., Shmatikov, V., & Rush, A. M. (2023). "Text Embeddings Reveal (Almost) As Much As Text." EMNLP 2023; arXiv:2310.06816; Shokri, R., Stronati, M., Song, C., & Shmatikov, V. (2017). "Membership Inference Attacks Against Machine Learning Models." IEEE Symposium on Security and Privacy (S&P) 2017. — embedding inversion and membership inference.
