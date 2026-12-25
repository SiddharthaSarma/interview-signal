# Machine Learning Fundamentals — Interview Guide

A practical, interview-focused review of core machine learning: framing problems, avoiding evaluation traps, choosing models, and explaining tradeoffs clearly.

> **Interview reality:** Strong candidates do not just name algorithms. They connect the problem type to a loss and metric, protect evaluation from leakage, and justify choices with data size, latency, and interpretability constraints.

> **Read alongside:** [Mathematics, Probability & Statistics for ML](ai-math-foundations.md) supplies the derivations behind MLE/MAP, cross-entropy, covariance, and PCA; [Experimentation & Causal Inference](ai-experimentation-causal-inference.md) turns offline scores and A/B tests into defensible online decisions. For applied design beyond chat, see [Applied ML System Design](ai-ml-system-design.md); for ranking and recommendation evaluation, see [Ranking & Recommender Systems](ai-ranking-recommenders.md).

---

## Table of Contents
1. [Learning Paradigms](#learning-paradigms)
2. [Problem Types](#problem-types)
3. [Data Splits and Cross-Validation](#data-splits-and-cross-validation)
4. [Bias Variance Underfitting and Overfitting](#bias-variance-underfitting-and-overfitting)
5. [Data Leakage](#data-leakage)
6. [Feature Engineering and Preprocessing](#feature-engineering-and-preprocessing)
7. [Linear and Logistic Regression](#linear-and-logistic-regression)
8. [Trees Random Forests and Gradient Boosting](#trees-random-forests-and-gradient-boosting)
9. [Distance-Based Models](#distance-based-models)
10. [Naive Bayes](#naive-bayes)
11. [SVM Intuition](#svm-intuition)
12. [Clustering and PCA](#clustering-and-pca)
13. [Imbalanced Data](#imbalanced-data)
14. [Metrics](#metrics)
15. [Threshold Selection](#threshold-selection)
16. [Calibration](#calibration)
17. [Regularization](#regularization)
18. [Hyperparameter Tuning](#hyperparameter-tuning)
19. [Error Analysis](#error-analysis)
20. [Common Interview Questions](#common-interview-questions)
21. [Quick Revision Checklist](#quick-revision-checklist)

---

## Learning Paradigms

Machine-learning systems are grouped by where their training signal comes from: the feedback available while learning. Sorting labeled spam emails is supervised learning; grouping unlabeled customer records is unsupervised learning.

| Paradigm | Training signal | Typical goal | Examples |
|---|---|---|---|
| **Supervised** | Labeled pairs `(x, y)` | Learn a mapping to predict labels | Spam detection, price prediction |
| **Unsupervised** | Unlabeled `x` only | Discover structure | Customer segments, compression |
| **Self-supervised** | Labels generated from the data itself | Learn reusable representations | Masked token prediction, contrastive pretraining |
| **Reinforcement learning** | Rewards from interaction | Learn a policy for sequential decisions | Games, robotics, RLHF |

- **Self-supervised vs unsupervised:** self-supervised learning creates a pretext task from raw data (hide a token, predict it); unsupervised learning searches for structure such as clusters. The boundary is fuzzy, but the interview answer is about where the training signal comes from.
- **RL vs supervised:** RL actions affect future states and rewards, so samples are not independent. Exploration, delayed reward, and credit assignment are the core difficulties.

## Problem Types

Before picking an algorithm, decide what the model should output and how its mistakes will be judged. The same product idea can be framed several ways, and the framing determines the loss, metrics, and data you need.

| Problem | Output | Common losses | Common metrics |
|---|---|---|---|
| **Regression** | Continuous value | MSE, MAE, Huber | MAE, RMSE, R² |
| **Classification** | Discrete label(s) | Cross-entropy, hinge | Accuracy, precision/recall, F1, ROC-AUC, PR-AUC |
| **Ranking** | Ordered list of items | Pointwise, pairwise, listwise losses | Precision@K, Recall@K, MAP, NDCG, MRR |
| **Clustering** | Group assignments, no labels | Inertia, likelihood (model-dependent) | Silhouette, downstream usefulness |

Ranking approaches:
- **Pointwise:** predict relevance per item independently; simple, but ignores relative order.
- **Pairwise:** learn that item A should rank above item B; matches ordering better.
- **Listwise:** optimize the whole list or a ranking metric directly; closest to the product goal, usually more complex.

**Framing tip:** the same product can be framed multiple ways. "Will this user churn?" is classification; "when will they churn?" is regression or survival analysis; "which users should retention call first?" is ranking.

## Data Splits and Cross-Validation

A model can score well by memorizing its training data, so held-out examples are needed to estimate performance on new data. Train/validation/test splits separate fitting, model selection, and the final unbiased grade—like practice problems, mock exams, and the real exam.

- **Train:** fit model parameters.
- **Validation:** choose features, hyperparameters, thresholds, and model families.
- **Test:** estimate final performance once. Repeated tuning on it silently turns it into validation data.

**Cross-validation:** split training data into `k` folds; train on `k-1`, validate on the remaining fold, rotate, and average. It gives a more reliable model-selection signal on small datasets at `k` times the training cost.

| Situation | Splitting strategy |
|---|---|
| Standard classification | Stratified folds to preserve class ratios |
| Multiple rows per user/patient/store | Group split so one entity never appears in both train and validation |
| Time-ordered data | Forward-chaining / time-series split; never train on the future to predict the past |
| Small data with heavy tuning | Nested CV: inner loop tunes, outer loop estimates performance |

**Practical notes:** split before fitting any preprocessing. Validation/test sets must be large enough that metric differences are meaningful, not just a fixed percentage. Keep a final untouched test set even when using CV.

## Bias Variance Underfitting and Overfitting

Underfitting means a model is too simple to capture the real pattern; overfitting means it memorizes training-specific noise and fails on new data. Think of a student who learns one rigid rule versus one who memorizes every practice question, typos included.

Expected error decomposes into **bias** (error from wrong/simple assumptions), **variance** (sensitivity to the training sample), and irreducible noise.

| Symptom | Diagnosis | Typical fixes |
|---|---|---|
| High train error and high validation error | **Underfitting / high bias** | Richer features, more expressive model, train longer, reduce excessive regularization |
| Very low train error, much higher validation error | **Overfitting / high variance** | More data, stronger regularization, simpler model, early stopping |
| Both improve, then validation worsens | **Overfitting during training** | Early stopping; checkpoint the best validation epoch |
| Validation metric jumps around | High variance in evaluation | Larger validation set, stratification, averaging across folds/seeds |

**Learning curves** are the diagnostic tool: plot train/validation score against training-set size or iterations. More data mainly helps high variance; it rarely fixes a model that cannot represent the pattern.

## Data Leakage

**Leakage** means training or evaluation uses information that will not be available at prediction time. It produces excellent offline metrics and disappointing production results.

| Leakage type | Example | Prevention |
|---|---|---|
| **Target leakage** | Using `account_closed_date` to predict churn | Ask "is this known at inference time?" for every feature |
| **Preprocessing leakage** | Fitting scaler/imputer/feature selection on all data before splitting | Fit transforms inside the training fold only (pipeline) |
| **Temporal leakage** | Random split of events; future behavior informs the past | Split by time with a realistic prediction cutoff |
| **Group leakage** | Same patient in train and validation with different visits | Group-aware splitting |
| **Duplicate leakage** | Same image or text appears in both splits | Deduplicate before splitting |
| **Target encoding leakage** | Encoding a category using its own row's label | Out-of-fold encoding computed from training data only |

**Interview heuristic:** if a feature or result looks too good to be true, investigate leakage before celebrating. Production-serving parity (same feature code and data snapshot for training and serving) is the strongest systemic defense.

## Feature Engineering and Preprocessing

Raw columns are rarely model-ready: timestamps, city names, and skewed dollar amounts must become useful numeric inputs. Feature engineering creates informative signals, and preprocessing formats and scales them for learning—often improving results more than switching algorithms.

| Feature type | Useful techniques | Notes |
|---|---|---|
| **Numeric** | Standardization/min-max scaling, log transform for skew, clipping, binning, missing indicators | Scaling matters for distance, linear, SVM, and neural models; trees usually do not need it |
| **Categorical (low cardinality)** | One-hot encoding, ordinal encoding only when order is real | Handle unseen categories at inference |
| **Categorical (high cardinality)** | Hashing, embeddings, out-of-fold target/count encoding | Target encoding must be computed without the row's own label |
| **Datetime** | Hour/day/month, day-of-week, recency, cyclical sin/cos encoding | Align features with what is known at prediction time |
| **Text** | Cleaning, TF-IDF, pretrained embeddings | Keep train/serve tokenization identical |

Missing values:
- **Mean/median imputation** is a baseline; median is more robust to outliers. Add a **missingness indicator** when absence is informative.
- Some tree ensembles handle missing values natively; linear models cannot.

**Golden rule:** all learned preprocessing (imputation values, vocabulary, scaling statistics, encodings) is part of the model. Fit it on training data only and apply the identical transformation at inference.

## Linear and Logistic Regression

Linear models are the simplest useful baseline: they combine input features using learned weights. **Linear regression** predicts a number; **logistic regression** turns a linear score into a probability for a category. They are fast, interpretable, and often surprisingly hard to beat on well-engineered features.

**Linear regression** predicts `y = wᵀx + b` by minimizing squared error. It is a strong baseline, fast to train, and interpretable when features are scaled and not heavily collinear.
- **R²** measures variance explained relative to predicting the mean; it can be negative on unseen data.
- The normal equation is convenient for small feature counts; gradient-based optimization scales better to large datasets.
- Assumptions worth remembering: linear relationship, roughly independent errors, and no extreme multicollinearity for stable coefficient interpretation.

**Logistic regression** models `P(y=1|x) = sigmoid(wᵀx + b)`. The log-odds are linear in the features; training minimizes log loss (cross-entropy). There is no general closed-form solution, so use iterative optimization.
- Output is a score between 0 and 1; classification requires a threshold. **Softmax regression** extends it to multiclass problems.
- Coefficients are log-odds ratios: easy to explain, but correlated features make individual coefficients unstable.

## Trees Random Forests and Gradient Boosting

A decision tree is a flowchart of learned yes/no questions, and it is intuitive until it grows deep enough to memorize noise. Ensembles fix this by combining many trees, which is why interviews focus on random forests and gradient boosting.

A **decision tree** recursively splits features to reduce impurity (Gini/entropy for classification, squared error for regression). Control overfitting with `max_depth`, `min_samples_leaf`, and pruning.

| Aspect | Random Forest | Gradient-Boosted Trees |
|---|---|---|
| **How it learns** | Many deep trees on bootstrap samples; random feature subset per split | Shallow trees added sequentially, each fitting residuals/gradients of the current ensemble |
| **Main effect** | Reduces variance via averaging | Reduces bias by correcting errors; can also overfit |
| **Key knobs** | Number of trees, depth, features per split | Learning rate, number of trees, depth, subsampling, regularization |
| **Training** | Easy to parallelize | Sequential; implementations are heavily optimized |
| **Typical behavior** | Robust, strong baseline, harder to overtune | Often best accuracy on tabular data, needs more careful tuning |

**Bagging vs boosting:** bagging trains independent models and averages them; boosting builds a dependent sequence where each model fixes the previous ensemble's mistakes.
- More trees in a random forest rarely cause overfitting by themselves; they mostly add compute.
- In boosting, **lower learning rate + more trees** often generalizes better but costs more training time. Use early stopping on validation.
- XGBoost, LightGBM, and CatBoost are standard choices; CatBoost also handles categorical features natively. Always compare against a simple linear baseline.

## Distance-Based Models

Distance-based models predict by comparing a new example with stored examples: "find similar past cases and use their outcomes." They are intuitive, but their quality depends on feature scaling and on whether the chosen distance actually captures similarity.

**K-nearest neighbors (KNN):** prediction is a vote (classification) or average (regression) of the `k` closest training points.
- **No real training cost**, but inference and memory cost grow with the dataset. Indexing helps in low dimensions; brute force is common in high dimensions.
- **Scale features** and choose a distance metric that matches the data; irrelevant or redundant features can dominate distance.
- **Curse of dimensionality:** in high dimensions, distances concentrate and nearest neighbors become less meaningful. Reduce dimensions or learn a representation first.
- Small `k` gives low bias/high variance; large `k` smooths predictions. Use CV, optionally weight votes by inverse distance.

## Naive Bayes

Naive Bayes scores each class by combining evidence from all features, like combining the spam signal of every word in an email. It is cheap to train and often surprisingly accurate, making it a standard first baseline for text.

Naive Bayes applies Bayes' rule with a strong assumption: **features are conditionally independent given the class**.

`P(y|x) ∝ P(y) × Π P(xᵢ|y)`

| Variant | Feature type | Typical use |
|---|---|---|
| **Gaussian NB** | Continuous, roughly class-conditional normal | Simple numeric baselines |
| **Multinomial NB** | Counts/frequencies | Text classification with bag-of-words or counts |
| **Bernoulli NB** | Binary indicators | Text with word presence/absence |

Why it works despite a false independence assumption: classification only needs the correct class to rank highest, and correlated features often still push in a consistent direction. It trains extremely fast and is a strong text baseline.

Watch-outs: use **Laplace/additive smoothing** so an unseen feature-category combination does not assign zero probability. Predicted probabilities are often poorly calibrated even when accuracy is good.

## SVM Intuition

A **support vector machine** finds the decision boundary with the **maximum margin** between classes. Only nearby points, the **support vectors**, determine the boundary.
- **Soft margin (`C`):** trades margin width against training violations. Large `C` fits training data harder; small `C` allows more violations for a wider margin.
- **Hinge loss** is the associated loss; logistic loss is a smooth alternative with a similar margin interpretation.
- **Kernel trick:** implicitly maps inputs to a higher-dimensional space so a linear separator becomes nonlinear in the original space. RBF/Gaussian kernels are common; `gamma` controls how local each point's influence is.
- **Scale features.** SVMs work well in high-dimensional spaces and with clear margins, but kernel SVMs become expensive on very large datasets. Probability outputs require extra calibration such as Platt scaling.

## Clustering and PCA

Clustering and PCA are unsupervised tools: they find structure in data with no target label. Clustering groups similar rows, such as customer segments; PCA compresses correlated features into fewer directions for visualization or simpler downstream models. K-means alternates between assigning points to the nearest center and recomputing centers as averages.

### K-Means
1. Initialize `k` centroids (prefer k-means++ over random).
2. Assign each point to the nearest centroid.
3. Recompute centroids as cluster means; repeat until stable.

- Minimizes within-cluster squared distance (**inertia**); it does not guarantee the global optimum. Run multiple initializations.
- Choose `k` with the **elbow method**, **silhouette score**, and, most importantly, whether clusters are useful.
- Assumes roughly convex, similarly scaled clusters. Scale features first; it struggles with varying densities, non-convex shapes, and outliers.
- **DBSCAN** finds density-based clusters and labels noise, with no need to preselect `k`. **Hierarchical clustering** produces a dendrogram for exploring multiple granularities.

### PCA
**Principal Component Analysis** finds orthogonal directions of maximum variance via eigendecomposition of the covariance matrix or SVD of centered data. The eigenvalue/SVD derivation and a hand-checkable covariance example are in [Mathematics, Probability & Statistics for ML](ai-math-foundations.md).
- Uses: compression, visualization, noise reduction, and decorrelation before another model.
- Center and usually scale features first, especially when units differ. Components are linear combinations, so interpretability can suffer.
- PCA is **unsupervised**: high-variance directions are not guaranteed to be the directions most predictive of the label. Do not assume "95% variance retained" means "95% of task performance retained."

## Imbalanced Data

With 0.1% fraud, a model that always predicts "legit" is 99.9% accurate and useless. Treat imbalance as a **metric, data, and decision-threshold** problem.

| Lever | How to use it | Caution |
|---|---|---|
| **Metrics** | PR-AUC, precision/recall at operating point, F1, recall at fixed review capacity | Accuracy and sometimes ROC-AUC can hide minority failure |
| **Class weights** | Penalize minority errors more in the loss | May need threshold retuning afterward |
| **Resampling** | Oversample minority, undersample majority, or use SMOTE-style synthesis | Apply inside training folds only; never resample validation/test |
| **Threshold moving** | Lower/raise the decision threshold to trade precision for recall | Choose on validation based on real costs |
| **Better data** | Collect more minority examples, improve labels, deduplicate | Usually the highest-leverage fix |

Stratify splits so every fold contains minority examples. For severe imbalance, report the **confusion matrix at the chosen threshold**, not just a single averaged score.

## Metrics

A metric turns model behavior into a number you can compare, but each metric encodes which mistakes matter. Accuracy may suffice for balanced classes with symmetric costs; fraud or medical screening needs metrics that expose minority-class errors. For classification, those metrics start from the confusion matrix: counts of actual versus predicted labels.

This section is the canonical definitions reference for classical classification, regression, and ranking metrics. [LLM Evaluation](ai-evaluation.md) keeps only the definitions it needs and adds LLM-specific metrics (judges, statistical comparisons, agents, safety, and online outcomes).

### Classification from the confusion matrix

|  | Predicted positive | Predicted negative |
|---|---|---|
| **Actual positive** | TP | FN |
| **Actual negative** | FP | TN |

| Metric | Formula | When to emphasize it |
|---|---|---|
| **Accuracy** | `(TP+TN) / all` | Balanced classes and similar error costs |
| **Precision** | `TP / (TP+FP)` | False positives are costly (spam, auto-actions) |
| **Recall / sensitivity** | `TP / (TP+FN)` | False negatives are costly (screening, fraud, safety) |
| **F1** | `2PR / (P+R)` | Need one number balancing precision and recall |

- **Macro average:** unweighted mean per class; treats rare classes equally. **Micro:** pool counts globally. **Weighted:** weight by class frequency.
- **ROC-AUC:** probability a random positive ranks above a random negative. Threshold-independent ranking quality, but can look optimistic under heavy imbalance because FP rate is diluted by many negatives.
- **PR-AUC:** summarizes precision-recall tradeoffs; more informative for rare positives. Compare against the positive-class base rate, not 0.5.
- **Log loss / Brier score:** evaluate probability quality, not just the final label.

### Regression

| Metric | Meaning | Behavior |
|---|---|---|
| **MAE** | Mean absolute error | Robust, in target units, median-like |
| **RMSE** | Root mean squared error | Penalizes large errors more; in target units |
| **R²** | Improvement over predicting the mean | Scale-free, can be negative on test data |
| **MAPE** | Mean absolute percentage error | Interpretable but unstable near zero targets |

### Ranking

| Metric | What it captures |
|---|---|
| **Precision@K / Recall@K** | Quality and coverage within the top K shown |
| **MRR** | How early the first relevant result appears |
| **MAP** | Precision at each relevant hit, averaged over queries |
| **NDCG** | Graded relevance with position discount; rewards putting the best items first |

Always choose metrics that mirror the product cost. An offline metric is a proxy; pair it with a guardrail metric and, when possible, an online experiment. Design the experiment—estimand, unit, power/MDE, guardrails, and stopping rule—in [Experimentation & Causal Inference](ai-experimentation-causal-inference.md); for delayed labels, backtesting, and non-chat system cases, see [Applied ML System Design](ai-ml-system-design.md).

## Threshold Selection

The default `0.5` threshold is a convention, not an optimum. Select the threshold on validation data after model selection:
- **Cost-based:** estimate FP and FN costs, then choose the threshold minimizing expected cost.
- **Capacity-based:** if reviewers can handle 200 cases/day, take the top 200 scores and measure precision/recall there.
- **Target-based:** maximize recall subject to `precision ≥ X`, or vice versa.
- **F1-max:** useful when you need a single balanced operating point, but only if F1 matches the real objective.

Lock the threshold before the final test evaluation. Recalibrate or retune it when the model, class prior, or business costs change; a threshold does not automatically transfer across datasets with different base rates.

## Calibration

A model is **calibrated** if, among predictions of 0.8, roughly 80% are positive. Ranking quality (AUC) and calibration are different properties: a model can rank perfectly and still output overconfident probabilities. Log loss, cross-entropy, and proper-scoring intuition are derived in [Mathematics, Probability & Statistics for ML](ai-math-foundations.md).
- **Diagnosis:** reliability diagram / calibration curve, expected calibration error, Brier score, log loss.
- **Platt scaling:** fit a sigmoid on validation scores; works well with limited calibration data.
- **Isotonic regression:** flexible nonparametric mapping; needs more data and can overfit.
- **Multiclass:** temperature scaling is a simple common approach for neural networks.

Fit calibrators on held-out data or out-of-fold predictions, never on the same predictions used to train the model. Calibrate before using probabilities for expected-value decisions, pricing, or risk communication.

## Regularization

A flexible model can reduce training loss by memorizing noise, so regularization restricts what it can learn to improve performance on unseen data. Think of it as a complexity budget: the model must pay for extra flexibility with a better fit.

Regularization constrains effective model complexity to improve generalization.

| Method | Effect | Typical use |
|---|---|---|
| **L2 / ridge / weight decay** | Penalizes `λΣw²`; shrinks weights smoothly | Default for linear/logistic models and neural nets |
| **L1 / lasso** | Penalizes `λΣ\|w\|`; can drive weights to exactly zero | Sparse models and embedded feature selection |
| **Elastic Net** | Combines L1 and L2 | Correlated features where pure lasso is unstable |
| **Tree constraints** | Limit depth, leaves, minimum samples; prune | Prevent trees from memorizing noise |
| **Subsampling / feature sampling** | Train on row/column subsets | Random forests and boosted trees |
| **Early stopping** | Stop when validation score stops improving | Iterative models, especially boosting and neural nets |

Larger `λ` means stronger regularization: too small overfits, too large underfits. Tune it on a log scale. With correlated features, L2 tends to spread weight while L1 may pick one arbitrarily. More high-quality data remains the most reliable regularizer.

## Hyperparameter Tuning

Hyperparameters are the settings you choose before training—tree depth, learning rate, regularization strength—rather than the weights the model learns. Tuning searches for the combination that validates best while keeping the test set untouched so the final estimate stays honest.

| Strategy | Best for | Notes |
|---|---|---|
| **Grid search** | Small, discrete search spaces | Exhaustive but scales poorly |
| **Random search** | Medium/large spaces, limited budget | Usually explores important dimensions better than a coarse grid |
| **Bayesian / model-based** | Expensive training runs | Uses past results to choose promising trials |
| **Successive halving / Hyperband** | Large spaces with early learning curves | Stops weak runs early and gives budget to strong ones |

Good practice:
- Tune on training/validation or CV folds; **never tune on the test set**.
- Search learning rates and regularization strengths on a **log scale**; tune a few high-impact knobs first.
- Use nested CV when the dataset is small and you also need a trustworthy performance estimate.
- Fix random seeds where practical, log data version and configuration, and compare against a simple baseline.
- Beware **validation overfitting**: hundreds of trials on one small validation set can overfit it. Confirm finalists on untouched data.

## Error Analysis

**Error analysis** is the process of inspecting mistakes by category to decide what to fix next. An aggregate metric tells you how often the model is wrong; slices and concrete examples tell you why, and whether the next investment should be data, features, labels, or a different model.

Do not stop at one aggregate metric. Build a habit:
1. **Slice the metric** by segment: class, geography, device, time period, input length, missingness, customer tenure.
2. **Inspect errors directly:** misclassified examples, largest regression residuals, and high-confidence mistakes. Check for label noise before inventing features.
3. **Diagnose residuals:** plot residual vs prediction and key features. Structure suggests missing features or wrong model form; a few huge residuals suggest outliers or data bugs.
4. **Use learning curves:** decide whether more data, more capacity, or better features is the likely next step.
5. **Prioritize by volume × cost:** fix the largest actionable error bucket first, not the most interesting one.

## Common Interview Questions

1. **Why is accuracy misleading on imbalanced data?**
   - A majority-class predictor can score very high while minority recall is zero. Use PR-AUC, precision/recall at the operating point, and a confusion matrix.
2. **Bagging vs boosting?**
   - Bagging trains independent models on samples and averages to reduce variance; boosting adds models sequentially to correct errors and reduce bias. Random forest vs GBDT is the standard example.
3. **L1 vs L2 regularization?**
   - L1 can zero out weights and produce sparsity; L2 shrinks smoothly and handles correlated features more stably. Elastic Net combines both.
4. **Which models require feature scaling?**
   - Distance-based models, SVM, regularized linear/logistic regression, PCA, and neural networks. Trees generally do not.
5. **ROC-AUC vs PR-AUC?**
   - ROC-AUC measures ranking across both classes and can hide poor minority precision under imbalance; PR-AUC focuses on positive-class retrieval and is usually more informative for rare events.
6. **How do you detect and prevent leakage?**
   - Split first with time/group awareness, fit all preprocessing inside training folds, verify feature availability at inference, deduplicate, and investigate implausibly strong metrics.
7. **Training accuracy is 99% but validation is 70%. What do you do?**
   - Treat it as high variance: verify split correctness, add data/augmentation, simplify or regularize, use early stopping, then inspect errors by slice.
8. **How do you choose `k` in k-means?**
   - Combine elbow/silhouette diagnostics with stability and business usefulness. Remember k-means assumes compact, similarly scaled clusters.
9. **Your model is great offline but bad in production. Why?**
   - Common causes: leakage, train/serve feature skew, temporal drift, different base rates, wrong metric/threshold, or delayed/noisy labels. Compare data and feature distributions first.
10. **Generative vs discriminative models?**
    - Generative models learn `P(x, y)` or `P(x|y)` and can model/sample inputs (Naive Bayes); discriminative models learn `P(y|x)` or a decision boundary directly (logistic regression, SVM) and often focus capacity on the prediction task.

## Quick Revision Checklist

- [ ] I can explain supervised, self-supervised, and RL without using the same example for each.
- [ ] I can map a product problem to regression, classification, ranking, or clustering and name a matching loss and metric.
- [ ] I split train/validation/test correctly and use stratified, group, or time-based splits when needed.
- [ ] I can diagnose underfitting vs overfitting from learning curves and propose fixes.
- [ ] I can define target, temporal, and preprocessing leakage and describe pipeline-based prevention.
- [ ] I know which preprocessing must be fit on training data only, and which models need scaling.
- [ ] I can explain logistic regression, random forest, gradient boosting, Naive Bayes, SVM margin, k-means, and PCA at a high level.
- [ ] I can compute precision, recall, and F1 from a confusion matrix, and construct ROC/PR curves and calculate AUC from model scores across thresholds.
- [ ] I choose thresholds from costs or capacity on validation data, not the default 0.5.
- [ ] I can distinguish calibration from ranking quality and name Platt/isotonic scaling.
- [ ] I tune hyperparameters without touching the test set and can explain nested CV.
- [ ] I can state an estimand and MDE for an online decision, and account for paired or clustered uncertainty ([Experimentation & Causal Inference](ai-experimentation-causal-inference.md)).
