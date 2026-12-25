# Fine-Tuning LLMs (Large Language Models) — Interview Guide

Fine-tuning changes model weights to improve a defined behavior: task performance, output format, terminology, style, or alignment. It is not automatically the best way to add changing knowledge, and it should be justified against strong prompting and retrieval baselines.

> **Interview framing:** Start with the failure you are solving. Prompting supplies instructions and examples, Retrieval-Augmented Generation (RAG) supplies request-time evidence, and fine-tuning changes learned behavior. The best production systems often combine them, but each adds a different cost and failure surface.

> **Abbreviations used below:** SFT = Supervised Fine-Tuning; RLHF = Reinforcement Learning from Human Feedback; DPO = Direct Preference Optimization; PPO = Proximal Policy Optimization; IPO = Identity Preference Optimization; KTO = Kahneman-Tversky Optimization; ORPO = Odds Ratio Preference Optimization; SimPO = Simple Preference Optimization; CPO = Contrastive Preference Optimization; GRPO = Group Relative Policy Optimization; RLVR = Reinforcement Learning with Verifiable Rewards; RM = Reward Model; PEFT = Parameter-Efficient Fine-Tuning; LoRA = Low-Rank Adaptation; QLoRA = Quantized Low-Rank Adaptation; PII = Personally Identifiable Information.

---

## Table of Contents
1. [Prompting vs RAG vs fine-tuning](#prompting-vs-rag-vs-fine-tuning)
2. [Continued pretraining, SFT, and instruction tuning](#continued-pretraining-sft-and-instruction-tuning)
3. [Preference optimization: RLHF and DPO](#preference-optimization-rlhf-and-dpo)
4. [Advanced optional: preference-optimization method selection](#advanced-optional-preference-optimization-method-selection)
5. [Full fine-tuning vs parameter-efficient methods](#full-fine-tuning-vs-parameter-efficient-methods)
6. [Dataset design, quality, and formatting](#dataset-design-quality-and-formatting)
7. [Leakage-safe train, validation, and test splits](#leakage-safe-train-validation-and-test-splits)
8. [Forgetting, overfitting, and hyperparameters](#forgetting-overfitting-and-hyperparameters)
9. [Evaluation before, during, and after training](#evaluation-before-during-and-after-training)
10. [Model merging, distillation, and quantization](#model-merging-distillation-and-quantization)
11. [Deployment, versioning, and rollback](#deployment-versioning-and-rollback)
12. [Cost, latency, and privacy tradeoffs](#cost-latency-and-privacy-tradeoffs)
13. [When not to fine-tune](#when-not-to-fine-tune)
14. [Worked examples](#worked-examples)
15. [Common interview questions](#common-interview-questions)
16. [Final checklist](#final-checklist)

---

## Prompting vs RAG vs fine-tuning

Prompting, RAG, and fine-tuning are three different levers: prompting gives instructions, RAG supplies reference material at request time, and fine-tuning changes the model's learned behavior. Choosing well starts with diagnosing the failure, which is what the decision tree below does.

```mermaid
flowchart TD
    A[Define the failure and evaluation] --> B{Is required knowledge missing or changing?}
    B -->|Yes| C[Retrieve trusted evidence]
    B -->|No| D{Is behavior, format, or style inconsistent?}
    D -->|No| E[Improve prompt and output validation first]
    D -->|Yes| F{Do good examples show the desired behavior?}
    F -->|No| G[Collect data and clarify the task]
    F -->|Yes| H[Try supervised fine-tuning]
    C --> I{Does behavior still miss the target?}
    I -->|Yes| H
    I -->|No| J[Ship and monitor]
    H --> K{Did held-out evaluation improve?}
    K -->|Yes| J
    K -->|No| L[Revisit data, base model, and task design]
```

| Approach | Best used for | Main limitation | Recurring cost |
|---|---|---|---|
| Prompting | Instructions, few-shot examples, schemas, tool policy | Long prompts can be brittle; behavior is not guaranteed | Prompt tokens and validation |
| RAG | Private, current, or citation-worthy knowledge | Retrieval and evidence-quality failures | Retrieval infrastructure and context tokens |
| Fine-tuning | Stable task behavior, terminology, style, format, classification | Data and evaluation burden; knowledge updates are not automatic | Training, artifact management, serving |
| Combined | Grounded answers with specialized behavior | More moving parts and harder attribution | Sum of relevant costs |

**Decision rule:** do not fine-tune merely because a prompt is long or a demo failed. First determine whether the failure is missing knowledge, ambiguous instructions, insufficient reasoning/capability, poor retrieval, or inconsistent behavior.

---

## Continued pretraining, SFT, and instruction tuning

A base model learns general language patterns from a huge amount of text, but that alone does not make it good at your task or at following instructions. These methods are successive stages of additional training: continued pretraining exposes the model to more raw domain text, supervised fine-tuning (SFT) shows it examples of desired inputs and outputs, and instruction tuning applies that same idea across many tasks. Think of it as education: pretraining is reading widely, while SFT is an apprenticeship with worked examples.

This guide is canonical for SFT and preference-optimization implementation, data design, and evaluation. [LLM Fundamentals](ai-llm-fundamentals.md) keeps the lifecycle mental model and the limitations of these stages; [Reasoning, Verifiers & Modern Post-Training](ai-reasoning-post-training.md) covers verifier-guided and reasoning-oriented post-training beyond them.

| Method | Training signal | What it can teach | What it does not guarantee |
|---|---|---|---|
| Continued pretraining | Next-token prediction on additional raw domain text | Vocabulary, language patterns, domain regularities | Instruction following, factual QA, current knowledge |
| Supervised fine-tuning (SFT) | Demonstrations of input and desired output | Task mapping, format, style, domain-specific response patterns | Truthfulness outside demonstrated/supported behavior |
| Instruction tuning | SFT across tasks expressed as instructions | General instruction following and task generalization | A specific proprietary workflow without examples |
| Preference optimization | Preferred vs dispreferred responses | Relative qualities such as helpfulness or tone | Objective correctness or calibrated truth |

These are stages or data regimes, not interchangeable product names. **Instruction tuning is generally a form of SFT**; continued pretraining can precede it. A typical sequence is base model, optional domain continued pretraining, SFT, then optional preference optimization.

Continued pretraining on raw documents can expose the model to domain language, but it does not create a reliable database with citations. Documents may be memorized, outdated, or contradictory. If users need exact, fresh facts, retain a retrieval path.

---

## Preference optimization: RLHF and DPO

Preference optimization uses comparisons such as "response A is better than response B" to shape behavior after or alongside supervised training.

The RLHF and DPO material here is the canonical implementation/evaluation treatment; [LLM Fundamentals](ai-llm-fundamentals.md) keeps only the lifecycle position and limitations, and the optional [method-selection appendix](#advanced-optional-preference-optimization-method-selection) below is for roles that choose or review post-training objectives.

SFT shows the model one good answer; preference optimization shows it two answers and says which a human would rather receive. That is useful for qualities like helpfulness and tone that are hard to demonstrate with a single correct example, but "preferred" is not the same as "true."

### Reinforcement learning from human feedback (RLHF)

1. Collect prompts and multiple candidate responses.
2. Have qualified reviewers rank responses using a written rubric.
3. Train a reward model to predict those preferences.
4. Optimize the language model against the reward, usually with a constraint that limits drift from a reference model.
5. Evaluate with humans and task tests; the reward model is only a proxy.

The reinforcement-learning loop adds infrastructure and tuning complexity. Reward hacking, annotator disagreement, verbosity bias, and over-optimization are real risks.

### DPO at a high level

Direct Preference Optimization uses chosen/rejected pairs directly in a classification-style training objective, without training an explicit reward model or running the usual RL loop. It is often simpler operationally, but it is not automatically better: pair quality, coverage, reference-model choice, and regularization still matter.

| Preference-data issue | Consequence |
|---|---|
| Rubric rewards fluency more than correctness | Confident but wrong answers may win |
| Pairs differ in length, tone, and factuality simultaneously | The learned distinction is ambiguous |
| Reviewers lack domain expertise | Labels encode plausible-looking errors |
| Prompts do not cover production slices | Behavior improves only on familiar cases |

**Interview point:** preference optimization shapes what reviewers prefer; it does not establish factual grounding. Keep correctness tests and retrieval evidence separate.

The optional [method-selection section](#advanced-optional-preference-optimization-method-selection) below compares established variants and when to consider each; the RLHF and DPO material above remains the core interview content.

---

## Advanced optional: preference-optimization method selection

**When this section is worth reading.** This optional section extends [Preference optimization: RLHF and DPO](#preference-optimization-rlhf-and-dpo) for roles that choose, debug, or review a post-training objective. Most application engineers need the concepts and the tradeoff table, not a method catalog. The variants below are established options with different data and infrastructure assumptions, not a ladder where the newest acronym becomes the default. The primary papers report their own experiments on their own base models, data, and evaluation suites; treat reported wins as hypotheses to test on your evaluation, not as production guarantees. Method years and links were checked 24 December 2026; newer variants continue to appear, while the selection axes stay stable.

### Where these methods sit relative to SFT

SFT teaches by demonstration: inputs paired with desired outputs. Preference optimization learns from comparisons (or from desirability labels) and mostly **reweights behaviors the policy can already produce**; it is poor at adding new facts or new capability. That is why SFT (or a strong prompted baseline) comes first in most recipes, and why preference optimization cannot replace retrieval for current facts or citations.

- **Reference policy, SFT checkpoint, and data are linked.** DPO-family methods penalize drift from a reference policy, typically the SFT checkpoint; the pairs must therefore be representative of what that policy generates and what reviewers actually prefer. Changing the SFT base changes the preference problem.
- **Folding SFT into the objective changes the stage, not the data burden.** ORPO folds SFT and preference into one objective, and SimPO removes the reference model; neither removes the need for demonstrations, good pairs, a capable base policy, or evaluation of both task quality and preference behavior.
- **SFT is usually evaluated separately.** A recipe such as Tulu 3 runs SFT, then preference tuning (DPO), then an RLVR stage, and evaluates the stages with held-out and unseen suites. If a preference stage improves judge win rate while task correctness falls, the pipeline improved the wrong thing.

### Selected established variants: objective and data

| Method (primary source, year) | Objective in one line | Data requirements | Reference / reward-model dependence |
|---|---|---|---|
| **RLHF with PPO** (Christiano et al. 2017; Ouyang et al. 2022; Schulman et al. 2017) | Maximize a learned reward-model score while penalizing drift from a reference policy through online RL; PPO is the common optimizer | Prompts for reward-model training plus human comparisons/rankings; a prompt distribution for online rollouts; reviewer rubric | Explicit reward model and reference policy; online generation infrastructure |
| **DPO** (Rafailov et al. 2023) | Classification-style loss on chosen/rejected pairs relative to a frozen reference policy; the implicit reward is the policy's log-ratio to the reference | Prompt + chosen + rejected responses; offline pairs, no RL rollouts | Reference policy (usually the SFT checkpoint); no explicit reward model or RL loop; the reference is not needed at inference |
| **IPO** (Azar et al. 2023) | Identity-mapped preference objective; a squared, regression-style loss matches the implicit reward difference to preference probabilities, replacing DPO's unbounded transform and motivated by overfitting under deterministic preferences | Chosen/rejected pairs, including deterministic or near-deterministic preferences | Reference policy; no explicit reward model |
| **KTO** (Ethayarajh et al. 2024) | Prospect-theory utility on binary desirable/undesirable examples; raises the relative likelihood of desirable outputs and lowers undesirable ones | Prompt + single response + desirable/undesirable label; pairs are not required | No reward model; standard formulation uses a reference policy for the KL-like term; the paper reports a no-reference/no-SFT variant works less well |
| **ORPO** (Hong et al. 2024) | Single-stage SFT negative log-likelihood on chosen responses plus an odds-ratio penalty contrasting chosen against rejected style | Chosen/rejected pairs, with chosen demonstrations serving as SFT data | Reference-free: no reference model in the loss; combines SFT and preference alignment in one stage |
| **SimPO** (Meng et al. 2024) | Reference-free reward from length-normalized average log probability, with a target reward margin between chosen and rejected in a Bradley-Terry-style loss | Chosen/rejected pairs | No reference model and no reward model |
| **RLVR** (verifiable-reward RL; e.g., GRPO in Shao et al. 2024; Tulu 3 recipe, Lambert et al. 2024; DeepSeek-R1, 2025) | Maximize a verifiable outcome reward such as unit tests, exact answers, schema or tool-state checks; GRPO estimates a baseline from a group of sampled outputs instead of a learned value model, and other recipes use other RL optimizers | Prompts with reliably checkable outcomes plus a verifier; sampled generations/rollouts; sometimes SFT demonstrations for format first | No learned reward model for verifier-covered slices; reference/KL choices vary by recipe |

Contrastive preference optimization (CPO; Xu et al. 2024) is another reference-free family: it approximates a uniform reference policy and adds a behavior-cloning regularizer on preferred outputs, with a machine-translation focus. Treat it as a domain-specific option to test, not a default chat recipe.

### Stability, evaluation difficulty, and operational complexity

| Method | Stability and failure modes | Evaluation difficulty | Operational complexity |
|---|---|---|---|
| **RLHF with PPO** | High-touch: reward-model bias, reward over-optimization, KL coefficient, and RL hyperparameters; online rollouts can shift distribution | Hard to attribute errors among reward model, optimization, and data; needs held-out human/AI pairwise review, task tests, length controls, and reward-hacking probes | Highest: reward-model training, reference policy, rollout generation, RL loop, monitoring |
| **DPO** | Offline and comparatively simple to run; sensitive to pair quality/coverage, reference choice, β, and length/tone confounds; fixed pairs do not explore behavior they never show; overfitting risk when preferences are deterministic (motivation for IPO) | Held-out pairwise preference with human-calibrated judges, length control, correctness/factuality/safety slices, multiple seeds; offline win rate may not predict online behavior | Moderate: SFT checkpoint plus pair pipeline, reference policy in training, no RL rollouts |
| **IPO** | Motivated to reduce DPO overfitting under deterministic preferences; still inherits pair and data-quality issues; regularization and β need validation | Same as DPO, plus checks that deterministic-preference overfitting is actually controlled on held-out slices | Moderate; similar pipeline to DPO |
| **KTO** | No pair construction, but binary labels can be noisy or unbalanced; loss-aversion/risk hyperparameters matter; the paper's own conclusion is that no single loss is universally best | Needs calibrated desirable/undesirable labels and held-out preference/task evaluation; check label bias and coverage | Moderate; standard formulation keeps a reference policy |
| **ORPO** | One stage couples SFT and preference; tuning and attribution are harder; pairs are still required; the SFT signal can dominate or mask preference behavior | Evaluate both SFT/task quality and preference behavior; length-controlled pairwise review; separate ablations | Lower to moderate: one stage, no reference model; pair pipeline remains |
| **SimPO** | Reference-free and cheaper in training; length-normalized reward and target margin need tuning and validation; still offline pairs, with length and format biases to check | Length-controlled pairwise review plus factuality/safety slices; same pair-evaluation discipline as DPO | Lower to moderate: no reference model; pair pipeline remains |
| **RLVR** | Reward hacking and verifier overfitting (optimizing the proxy rather than the skill), sparse or noisy outcomes, high variance, and group-sampling effects; success depends on verifier coverage and correctness | Task success on held-out and unseen verifier cases, pass@k/generalization, and independent hack probes; check benchmark/verifier leakage | Highest: rollout generation, verifier execution, RL loop; no reward-model training for verifier-covered tasks |

Two failure modes are general, not method-specific. Optimizing a learned or programmatic proxy can **reward-hack** — Gao et al. document reward-model over-optimization, and Skalse et al. formalize reward hacking — so both RLHF reward models and RLVR verifiers need independent checks and held-out cases. Preference evaluation is also vulnerable to **length and style bias**: automatic judges can reward longer or more fluent answers, so pair your judge with human review and length-controlled comparisons ([Length-Controlled AlpacaEval](https://arxiv.org/abs/2404.04475), Dubois et al., 2024). For evaluation statistics, judge calibration, and slices, see [Evaluation & Metrics](ai-evaluation.md).

### Relationship to verifiable rewards

Verifiable rewards change the supervisory signal, not the need for evaluation. When an outcome can be checked by a program or trusted verifier — a unit test passes, a numeric answer matches, a schema validates, a tool state is correct — the reward can be rule-based and exact enough to avoid training a separate reward model for those slices. That makes RLVR (for example GRPO-style group-relative optimization or PPO-style RL) attractive for reasoning, coding, and math tasks where such checkers exist. Recipes differ: Tulu 3's RLVR stage trained against verifiers with PPO, while DeepSeek-R1 used GRPO with rule-based outcome and format rewards. A verifier does not make the reward trustworthy by definition: a weak verifier is a proxy, and the policy will find the holes; you still need held-out cases, tests for verifier-specific overfitting, and checks that the model generalizes beyond the patterns the verifier rewards.

Preference optimization and verifiable rewards are complementary. A verifier covers tasks with checkable outcomes; human or AI preference data covers qualities that are hard to verify, such as tone, helpfulness, refusal style, and handling ambiguity. Many modern recipes use both: SFT for format and behavior, preference tuning for subjective quality, and verifier-based RL for reasoning where a checker is available. For verifiers, process rewards, best-of-N/verifier-guided selection, test-time compute, and reward-hacking analysis, see [Reasoning, Verifiers & Modern Post-Training](ai-reasoning-post-training.md); for preference-data annotation, adjudication, and feedback bias, see [Data-Centric AI](ai-data-centric.md).

### Choosing in practice: a dated selection snapshot

**Snapshot (links checked 24 December 2026).** The order below is a starting heuristic, not a standard; reported method wins are benchmark- and data-dependent. Start from the simplest method that fits your data and constraints, and let your own held-out evaluation choose.

1. **Establish the SFT baseline and the evaluation before choosing an optimizer.** Train or select a strong SFT checkpoint (or a strong prompted baseline), define the target behavior, and freeze held-out slices: human-reviewed preference, length-controlled pairwise comparison, task correctness, factuality/grounding, safety, and regression tests. Without the SFT-only baseline, attribution is impossible.
2. **Check for a verifier before assuming a preference method.** If the target behavior has a reliable, cheap checker with enough coverage, evaluate verifier-based RLVR as a complement or alternative for those slices. It is not automatically better than SFT or preference training; verifier coverage, held-out verifier cases, and reward-hacking risk decide.
3. **With offline chosen/rejected pairs and a stable SFT checkpoint, DPO-family methods are the usual lower-ops starting point.** Choose among variants by constraint and treat each as a hypothesis: deterministic-preference overfitting motivates IPO; length normalization and a target margin motivate SimPO; folding SFT and preference into one reference-free stage motivates ORPO. Reference-free reduces training complexity, not the data or evaluation burden.
4. **With binary desirable/undesirable feedback instead of pairs, consider KTO.** Response-level thumbs do not naturally produce chosen/rejected pairs; KTO fits that shape, provided label quality, class balance, and the reference policy are handled.
5. **If the behavior is open-ended, needs exploration beyond the collected pairs, and you can operate online reward modeling, consider RLHF with PPO.** It offers the most control and the most infrastructure: reward-model training on reviewer comparisons, an online generation loop, reference/KL control, and monitoring for over-optimization. It is not required for most narrow SFT/DPO tasks.
6. **Do not compare methods by paper-reported wins, and do not default to the newest acronym.** Base model, SFT data, pair distribution, judge prompts, decoding, and compute differ across papers. In your comparison, keep the base checkpoint and SFT data fixed where possible, hold out the same evaluation, control length and style, run multiple seeds or paired tests, and report compute and operational cost.
7. **Keep correctness, retrieval, and safety separate from preference wins.** Preference optimization can raise perceived helpfulness while reducing factuality, increasing length or sycophancy, or encoding reviewer blind spots. A preference win is not a correctness win; keep policy and retrieval tests, human review of high-risk slices, and the [RAG Deep Dive](ai-rag.md) evaluation boundary in place.

**Illustrative selection scenario (synthetic; not a measured result).** A support team has 8,000 human-reviewed chosen/rejected pairs, a fixed SFT checkpoint, noisy thumbs-up/down logs, and policy answers whose correctness is checked separately. It starts with DPO because offline pairs match its data and the pipeline is simpler to operate than RLHF/PPO. If its held-out evaluation shows the policy favoring longer, apologetic responses that are less policy-correct, the team repairs the rubric and pairs to separate tone from correctness and tests a length-normalized variant such as SimPO or IPO; switching to a newer optimizer without fixing the data would not address the confound. If the only signal were per-response thumbs, KTO would match the data shape better; if the higher-value task were code or math with reliable unit tests, a verifier-based RLVR experiment would use the available signal more directly. The held-out evaluation and guardrails decide, not the method name.

**Selection checklist (for this optional section).**

- [ ] State the target behavior, the available data shape (pairs, binary labels, or verifiable outcomes), and the prompt/SFT/RAG baseline before choosing.
- [ ] State reference/reward-model dependence and the training and serving infrastructure the team can actually operate.
- [ ] Freeze length-controlled, human-reviewed, correctness, and safety evaluation slices; keep high-risk changes human-gated.
- [ ] Compare the chosen method against SFT-only at similar compute, and record negative results instead of adding methods until one looks best.

**Primary sources (links checked 24 December 2026).**

- RLHF foundations: Christiano et al., "Deep reinforcement learning from human preferences," [arXiv:1706.03741](https://arxiv.org/abs/1706.03741) (2017); Schulman et al., "Proximal Policy Optimization Algorithms," [arXiv:1707.06347](https://arxiv.org/abs/1707.06347) (2017); Ouyang et al., "Training language models to follow instructions with human feedback," [arXiv:2203.02155](https://arxiv.org/abs/2203.02155) (2022).
- Offline preference objectives: Rafailov et al., "Direct Preference Optimization: Your Language Model is Secretly a Reward Model," [arXiv:2305.18290](https://arxiv.org/abs/2305.18290) (2023); Azar et al., "A General Theoretical Paradigm to Understand Learning from Human Preferences," [arXiv:2310.12036](https://arxiv.org/abs/2310.12036) (2023); Ethayarajh et al., "KTO: Model Alignment as Prospect Theoretic Optimization," [arXiv:2402.01306](https://arxiv.org/abs/2402.01306) (ICML 2024); Hong et al., "ORPO: Monolithic Preference Optimization without Reference Model," [arXiv:2403.07691](https://arxiv.org/abs/2403.07691) (2024 preprint); Meng et al., "SimPO: Simple Preference Optimization with a Reference-Free Reward," [arXiv:2405.14734](https://arxiv.org/abs/2405.14734) (NeurIPS 2024); Xu et al., "Contrastive Preference Optimization: Pushing the Boundaries of LLM Performance in Machine Translation," [arXiv:2401.08417](https://arxiv.org/abs/2401.08417) (ICML 2024).
- Verifiable rewards and post-training recipes: Shao et al., "DeepSeekMath: Pushing the Limits of Mathematical Reasoning in Open Language Models," [arXiv:2402.03300](https://arxiv.org/abs/2402.03300) (2024) — introduces GRPO; Lambert et al., "Tulu 3: Pushing Frontiers in Open Language Model Post-Training," [arXiv:2411.15124](https://arxiv.org/abs/2411.15124) (2024); DeepSeek-AI, "DeepSeek-R1: Incentivizing Reasoning Capability in LLMs via Reinforcement Learning," [arXiv:2501.12948](https://arxiv.org/abs/2501.12948) (2025).
- Failure modes and evaluation: Gao et al., "Scaling Laws for Reward Model Overoptimization," [arXiv:2210.10760](https://arxiv.org/abs/2210.10760) (2022); Skalse et al., "Defining and Characterizing Reward Hacking," [arXiv:2209.13085](https://arxiv.org/abs/2209.13085) (2022); Dubois et al., "Length-Controlled AlpacaEval: A Simple Way to Debias Automatic Evaluators," [arXiv:2404.04475](https://arxiv.org/abs/2404.04475) (COLM 2024).

---

## Full fine-tuning vs parameter-efficient methods

**Full fine-tuning** updates all model weights. It offers maximum flexibility but requires weight gradients, optimizer states, and usually substantial accelerator memory. It also creates a complete model artifact per variant.

**Parameter-efficient fine-tuning (PEFT)** freezes most or all base weights and trains a smaller set of parameters.

| Method | Mechanism | Strengths | Tradeoffs |
|---|---|---|---|
| LoRA (Low-Rank Adaptation) | Learn low-rank updates to selected linear layers | Small artifacts; base can remain frozen; adapters can often be merged for serving | Rank/target modules matter; merging is not always desirable |
| QLoRA (quantized LoRA) | Backpropagate through a quantized frozen base into LoRA adapters | Reduces training memory versus higher-precision full/LoRA setups | Quantization and optimizer constraints; does not make training free |
| Adapters | Insert small trainable bottleneck modules | Modular task-specific components | Extra modules can add serving complexity or latency |
| Prefix tuning | Learn continuous prefix states used by attention | Very small trainable parameter set | Uses sequence capacity; optimization and capacity tradeoffs |
| Prompt tuning | Learn soft input prompt embeddings | Lightweight per-task artifact | Usually less expressive; depends on base model and task |

For LoRA, a layer update is represented conceptually as `W + ΔW`, where `ΔW` is low-rank rather than a full unrestricted matrix. Rank controls adapter capacity; scaling and dropout affect optimization. A higher rank is not automatically better.

**QLoRA is a training-memory technique, not a synonym for quantization.** A QLoRA-trained adapter can later be served in different precision configurations, subject to compatibility and quality testing.

---

## Dataset design, quality, and formatting

Start with a task specification: inputs, outputs, allowed uncertainty, style, safety constraints, and examples of unacceptable answers. Data should demonstrate the behavior you want, not merely contain domain text.

### Quality checklist

- **Correctness:** verify targets, especially calculations, labels, citations, and expert content.
- **Consistency:** resolve conflicting formatting and annotation instructions.
- **Coverage:** represent important languages, entities, difficulty levels, and edge cases.
- **Diversity:** avoid thousands of near-identical templates crowding out real variation.
- **Cleanliness:** deduplicate, remove corrupted examples, and decontaminate evaluation data.
- **Rights and privacy:** document provenance, licensing, consent, retention, and personally identifiable information (PII) handling.
- **Uncertainty:** include examples where clarification or refusal is correct; do not teach unsupported answers.

For SFT, use the exact chat template and special-token convention expected by the base model and serving stack. A typical record is:

```json
{
  "messages": [
    {"role": "system", "content": "Classify the ticket. Return only the label."},
    {"role": "user", "content": "I was charged twice for order A-1042."},
    {"role": "assistant", "content": "billing"}
  ]
}
```

Where supported, compute loss only on assistant completion tokens if prompt tokens should not be learned as output. Verify truncation: silently cutting off the target can teach incomplete responses. Keep raw data, cleaned data, template version, and preprocessing code reproducible.

For preference data, keep the prompt and both responses, record the rubric and reviewer provenance, and ensure chosen/rejected ordering is not learnable from position or formatting artifacts.

---

## Leakage-safe train, validation, and test splits

Fine-tuning is only credible if you evaluate on data the model never trained on: the training set teaches, the validation set guides decisions, and the test set gives a final unbiased grade. Leakage means information from validation or test data slipped into training, so the score looks better than production reality. **What counts as leakage depends on the deployment target.** If the system must generalize to unseen users, customers, or entities, rows from the same user or entity in both train and test are group leakage: the model can memorize that group's patterns instead of generalizing. If the system serves existing users over time and the evaluation is meant to predict their future behavior, holding out later interactions from those same users is the realistic test; sharing a user ID across time is expected, not inherently leakage, as long as the test rows are genuinely later and near-duplicates are handled. Same-user rows are therefore a deployment-split mismatch, not a universal leakage rule.

A random row split can overstate performance wherever it breaks the deployment boundary: it mixes users when unseen users are the target, mixes future rows into training when time is the target, or splits near-duplicates across partitions. Split according to the deployment question:

| Deployment question | Safer split | Leakage this split guards against |
|---|---|---|
| Will it generalize to **new** users/customers? | Group by user or tenant; keep each group in one partition | Same-user or same-tenant rows in both train and test (**group leakage**) |
| Will it predict **future behavior for existing users**? | Train on earlier data, validate/test on later periods | Future rows in train, or post-outcome fields used as inputs; shared user IDs across time are expected here |
| Will it generalize to new products/entities? | Hold out complete entities, not random rows | Held-out target entities appearing in training |
| Are documents templated or duplicated? | Group near-duplicates and source documents before splitting | Near-duplicate content across partitions, regardless of split style |
| Need unseen entities **and** future time? | Hold out both: group by entity and test only on later periods | Either shortcut alone invalidates the claim |

```python
# Framework-neutral example: evaluate generalization to unseen users -> user-disjoint split
train_users, val_users, test_users = disjoint_partition(all_user_ids)
train = rows[rows.user_id.isin(train_users)]
val = rows[rows.user_id.isin(val_users)]
test = rows[rows.user_id.isin(test_users)]

assert set(train.user_id).isdisjoint(test.user_id)
assert set(val.user_id).isdisjoint(test.user_id)
assert_no_near_duplicates_across_partitions(train, val, test)
```

```python
# For future behavior of existing users, a temporal split is the deployment match.
# Deduplicate first: keep a single representative occurrence (e.g., the earlier
# one) of each near-duplicate cluster so a copied row cannot land on both sides
# of a cutoff.
train_cutoff, test_cutoff = choose_time_cutoffs(rows)
rows_deduped = dedupe_near_duplicates(rows)
train = rows_deduped[rows_deduped.timestamp < train_cutoff]
val = rows_deduped[(rows_deduped.timestamp >= train_cutoff) & (rows_deduped.timestamp < test_cutoff)]
test = rows_deduped[rows_deduped.timestamp >= test_cutoff]

assert train.timestamp.max() < val.timestamp.min()
assert val.timestamp.max() < test.timestamp.min()
assert_no_near_duplicates_across_partitions(train, val, test)
```

Near-duplicate safeguards apply to **every** split style: templated documents, copied tickets, and augmented paraphrases can put the same content on both sides even when user IDs and timestamps are disjoint. Also guard against **target and label leakage**: do not let fields recorded only after the outcome enter model inputs, and do not let held-out answers or evaluation annotations enter training targets. Check feature availability at prediction time and label provenance.

Some evaluations need both temporal and entity holdout: future data from unseen entities. Whichever split you choose, prevent evaluation prompts, canonical answers, and synthetic variants derived from held-out items from leaking into training.

**Full fine-tuning does not replace retrieval.** If answers require current evidence, citations, access revocation, or provenance, keep retrieval in the serving path and evaluate it separately; weights cannot refresh a policy on demand or revoke a document per user (see [RAG Deep Dive](ai-rag.md) and [Cost, latency, and privacy tradeoffs](#cost-latency-and-privacy-tradeoffs)).

Use validation for model and hyperparameter selection. Touch the final test set sparingly; repeatedly tuning against it turns it into validation data.

---

## Forgetting, overfitting, and hyperparameters

Fine-tuning can improve your target task while quietly damaging something else. Catastrophic forgetting means losing general abilities the base model had; overfitting means memorizing training examples instead of learning a pattern that generalizes; and hyperparameters are the training settings that control how aggressively the model changes.

### Catastrophic forgetting

Updating on a narrow distribution can degrade general language, reasoning, safety, or previously supported tasks. Mitigations include a lower learning rate, fewer updates, PEFT, mixing in representative general data where licensing permits, and explicit regression evaluations. "The base model is frozen" reduces but does not eliminate behavioral surprises in the combined system.

### Overfitting

| Signal | Interpretation |
|---|---|
| Training loss falls while validation loss/quality worsens | The model is fitting training-specific patterns |
| Outputs reproduce rare training strings or entities | Possible memorization or excessive repetition |
| Excellent random-split score, weak new-entity score | Split mismatch or leakage |
| Style improves but factual/task accuracy falls | Objective or data balance is wrong |

Regularization, deduplication, more representative data, early stopping, and reduced update strength can help. More epochs are not free quality.

### Hyperparameters conceptually

| Knob | Why it matters |
|---|---|
| Learning rate | Often the most important stability/generalization choice; too high can damage behavior, too low can underfit |
| Epochs | Repeated passes can improve fit, then memorize or over-optimize |
| Effective batch size | Per-device batch × gradient accumulation × device count; interacts with learning rate and gradient noise |
| Sequence length | Must cover real examples; longer sequences increase memory/compute and can dilute useful signal |
| LoRA rank/targets/scaling | Control adapter capacity and which computations can change |
| Warmup/schedule/weight decay | Affect optimization stability and regularization |

There is no universally correct learning rate, rank, or epoch count. Run small, tracked sweeps using the same leakage-safe validation set; select on task quality and regression risk, not training loss alone.

---

## Evaluation before, during, and after training

Evaluation is not a single score at the end; it is a before, during, and after process. Before training, you establish baselines, meaning how well the base model, a strong prompt, or RAG already does, so you can tell whether fine-tuning added anything. During training, you watch for optimization going wrong, and afterward you prove the change on held-out task, safety, and operational tests.

### Before: establish baselines

- Evaluate the base model with a strong, versioned prompt and decoding configuration.
- Evaluate RAG if knowledge or citations are part of the requirement.
- Define task metrics, human rubrics, safety tests, general-capability regressions, and operational budgets.
- Freeze a representative test set and record dataset/model/tokenizer versions.

### During: diagnose optimization

- Track training and validation loss, but do not equate lower loss with better product behavior.
- Run periodic task evaluations on a stable validation subset.
- Inspect generations for formatting, refusal, memorization, and slice-specific regressions.
- Use checkpoint selection and early stopping based on predefined criteria.

### After: prove the change

| Layer | Examples |
|---|---|
| Task quality | Accuracy/F1, exact match, schema validity, extraction span quality |
| Generation quality | Groundedness, completeness, style rubric, human pairwise preference |
| Robustness | New entities, long inputs, adversarial cases, multilingual slices |
| Regression/safety | General capabilities, refusal behavior, privacy and policy tests |
| Operations | Latency, throughput, memory, adapter load time, cost per successful task |

Compare against the baseline with the same prompts and decoding settings where applicable. Use confidence intervals or repeated runs when samples are small or generation is variable. Calibrate any LLM judge against human review; do not use it as the sole release gate for high-risk behavior.

---

## Model merging, distillation, and quantization

These three techniques change a model after or alongside training without simply running more fine-tuning. Merging combines existing models, distillation transfers behavior from a larger teacher to a smaller student, and quantization stores the same model in lower-precision numbers to make it cheaper to serve. They solve different problems, and none of them rescues a model trained on bad data.

### Model merging

Merging combines weights or task-specific updates to seek a multi-capability model without serving separate artifacts. Methods include weight averaging and task-vector arithmetic. Success depends on compatible base models, architecture, tokenizer, and sufficiently compatible parameter geometry. Merging can cause interference, so evaluate every capability; a successful merge is empirical, not guaranteed.

### Distillation

Distillation trains a smaller/cheaper student using teacher outputs, distributions, or targeted synthetic examples. It can transfer a narrow behavior effectively, but the student can inherit teacher errors and bias. Check teacher terms of use, data rights, diversity, and performance on cases where the teacher is uncertain.

### Quantization

Quantization represents weights and/or activations with lower-precision numbers to reduce memory and potentially improve serving efficiency. Post-training quantization is primarily a serving transformation; quantization-aware training incorporates quantization effects into training.

| Technique | Primary purpose | Do not confuse it with |
|---|---|---|
| QLoRA | Memory-efficient adapter training | A guarantee of faster inference |
| Distillation | Transfer behavior to another model | Lossless compression |
| Quantization | Cheaper storage/inference | Automatic quality preservation |
| Merging | Combine capabilities/artifacts | A substitute for regression testing |

Always measure quality after optimization on the exact deployment runtime; kernel, hardware, batch size, and sequence length affect realized latency.

---

## Deployment, versioning, and rollback

A fine-tuned model is not a standalone product; its behavior depends on the base model, adapter, tokenizer, chat template, prompts, and decoding settings working together. Versioning the whole bundle is what lets you reproduce a result, and keeping the previous bundle ready is what lets you undo a bad release quickly.

Version the complete inference bundle, not just an adapter file:

- Base-model identifier and immutable revision/digest.
- Adapter or merged weights, target modules, and precision/runtime requirements.
- Tokenizer, chat template, system prompt, decoding defaults, and preprocessing code.
- Training-data snapshot or lineage, code revision, hyperparameters, and evaluation report.
- Safety policy, retrieval configuration, and tool/schema versions where applicable.

```mermaid
flowchart LR
    A[Registered model bundle] --> B[Offline quality and safety gates]
    B --> C[Shadow or canary deployment]
    C --> D{Meets task and operational targets?}
    D -->|Yes| E[Gradual rollout]
    D -->|No| F[Stop and diagnose]
    E --> G[Monitor drift and regressions]
    G -->|Rollback trigger| H[Restore previous known-good bundle]
```

Use shadow or canary releases when practical. Monitor task success, validation failures, refusal/unsafe behavior, latency, saturation, and cost. Keep the previous compatible bundle ready; rolling back only an adapter while changing the base, template, or prompt can create an untested combination.

For many tenant-specific adapters, enforce artifact access controls and test adapter loading/isolation. Do not let one tenant's adapter or cache serve another tenant accidentally. For adapter routing, residency, hot-swap, cache identity, and tenant-scoped deletion, see [Multi-LoRA & Adaptive Model Serving](ai-multi-lora-serving.md).

---

## Cost, latency, and privacy tradeoffs

The training bill is only part of the cost. A fine-tuned system also carries data-curation labor, failed experiments, evaluation, serving, and ongoing maintenance, and it changes the privacy picture because information learned into weights is hard to inspect or delete.

| Choice | Upfront/ongoing engineering | Inference impact | Privacy/governance consideration |
|---|---|---|---|
| Prompting | Lowest infrastructure; prompt/version maintenance | Long prompts add tokens and may add latency | Data remains in request context; provider/retention terms still matter |
| RAG | Ingestion, indexes, retrieval evaluation | Adds retrieval stages and evidence tokens | ACLs, document retention, and cache isolation are critical |
| LoRA/QLoRA | Data curation, training, adapter evaluation | Can be low overhead; depends on merging/runtime and adapter switching | Training data may be sensitive and memorization must be tested |
| Full fine-tuning | Highest training/artifact burden in this comparison | Full model serving; still needs a retrieval stage when answers require current evidence, citations, revocation, or provenance | Same data governance issues, with harder removal of learned information |

Fine-tuning can shorten prompts by teaching a repeated format, but it does not guarantee lower total cost. Include data labor, failed experiments, accelerator time, evaluation, deployment, and incident risk in the comparison.

Full fine-tuning does not replace retrieval. Weight updates cannot make a model aware of a policy that changed after training, honor a document-level access revocation at request time, or guarantee verifiable citations tied to a specific source version. When current evidence, citations, revocation, or provenance are requirements, keep retrieval in the serving path even if you also fine-tune; the fine-tune shapes how the model uses retrieved evidence, not what evidence exists.

Private training also creates governance obligations. Redaction can remove useful signal; synthetic data can leak source patterns; and deleting a source row does not reliably remove its influence from trained weights. Use data minimization, access controls, retention policies, and approved training environments. Evaluate membership/privacy risks appropriate to the application rather than assuming "private endpoint" means "no memorization."

---

## When not to fine-tune

Fine-tuning is often the wrong first move, not because it fails, but because a cheaper approach would have solved the problem with less operational risk. The common thread in the list below is a mismatch: the knowledge changes too fast, the data is too weak, or the requirement is really retrieval, exact computation, or clearer instructions.

- **The knowledge changes frequently:** prefer RAG or tools with explicit freshness and provenance.
- **You lack a reliable baseline or evaluation set:** you cannot tell whether training helped.
- **A prompt/schema/validator already meets the requirement:** avoid unnecessary training operations.
- **You have only a few unrepresentative examples:** collect better data or improve task definition first.
- **You need exact calculations, transactions, or current facts:** use deterministic tools, APIs, or retrieval.
- **The base model lacks the necessary capability:** more narrow SFT may not create it; evaluate another base model or task decomposition.
- **The target behavior is mostly tone with high factual risk:** consider prompting and constrained generation before preference training.
- **You cannot govern training-data rights, privacy, or rollback:** operational risk may outweigh quality gains.

Fine-tuning — including full fine-tuning — is also a poor substitute for retrieval when users need current evidence, inspectable citations, per-user access revocation, or provenance.

---

## Worked examples

### 1. Support tone

**Goal:** responses should be calm, concise, and empathetic while preserving policy facts. **Choice:** first optimize the prompt and rubric; add SFT if approved examples consistently demonstrate the desired style. Keep policy answers in RAG.

- **Data:** de-identified tickets with strong human-written responses; include angry, ambiguous, and escalation cases.
- **Split:** by customer and time to test new customers and future interactions.
- **Evaluation:** blinded style preference plus factuality, policy compliance, escalation accuracy, and verbosity.
- **Watch for:** reviewers preferring apologetic but incorrect answers. Never let tone preference override evidence correctness.

### 2. Ticket classification

**Goal:** map a ticket to one of 20 maintained labels with a strict output schema. **Choice:** compare a strong prompted LLM, a smaller classifier, and SFT; the cheapest model meeting slice-level quality may win.

- **Data:** verified labels, clear label definitions, hard negatives, and representative class imbalance.
- **Split:** group near-duplicate tickets and hold out entities/time as production requires.
- **Evaluation:** per-class precision/recall, macro-F1, confusion slices, calibration/abstention, schema validity, and cost.
- **Watch for:** accuracy hiding poor minority-class recall and labels changing without artifact versioning.

### 3. Domain style

**Goal:** convert engineering notes into the organization's architecture-review format with precise terminology. **Choice:** SFT on input/output demonstrations; consider continued pretraining only if broad domain-language adaptation is separately justified.

- **Data:** expert-approved pairs covering sections, uncertainty, constraints, and incomplete inputs.
- **Split:** by system/team and near-duplicate source document.
- **Evaluation:** required-section completeness, terminology, preservation of technical meaning, human expert review, and general regression tests.
- **Watch for:** fluent output inventing requirements. Keep source text available and validate that every material claim is supported.

### 4. Fresh knowledge

**Goal:** answer questions about policies that change weekly and cite the effective version. **Choice:** RAG, not weight updates as the primary knowledge mechanism.

- **Optional fine-tuning:** teach query formulation, concise response structure, or refusal behavior using stable examples.
- **Evaluation:** retrieval recall on current documents, effective-date handling, citation support, correctness, and unanswerable questions.
- **Deployment:** update the index independently from the model; invalidate stale caches.
- **Watch for:** claiming the model "knows" a new policy because it appeared in training. If current evidence is not retrieved or supplied, the system should acknowledge the gap rather than fabricate a citation.

---

## Common interview questions

1. **When would you choose RAG over fine-tuning?** For private/changing facts and provenance. Fine-tuning can complement RAG for behavior, but weights are not a clean source-of-truth update mechanism.
2. **Is instruction tuning different from SFT?** Instruction tuning is generally SFT organized around instruction/response tasks. Explain the data and objective rather than treating them as unrelated algorithms.
3. **Why use LoRA instead of full fine-tuning?** Lower trainable-state and storage requirements, modular artifacts, and often easier experimentation. Validate capacity and serving compatibility; it is not automatically higher quality.
4. **Does QLoRA mean the deployed model must be 4-bit?** No. QLoRA describes a memory-efficient training setup with a quantized frozen base and adapters. Deployment precision is a separate, evaluated choice.
5. **How do you prevent evaluation leakage?** Split by the deployment target: unseen users/tenants/entities need group holdout; future behavior for existing users needs a temporal split. Group near-duplicates, prevent answer/label leakage, decontaminate training, and keep the final test set untouched during tuning.
6. **What causes catastrophic forgetting and how do you detect it?** Narrow updates can shift general behavior. Detect it with broad regression suites; mitigate with gentler optimization, suitable PEFT, representative replay data, and checkpoint selection.
7. **Why not optimize only validation loss?** Loss may not track exact task success, factuality, calibration, style, or safety. Use task-specific metrics and inspect generations.
8. **RLHF vs DPO?** RLHF commonly learns a reward model and optimizes against it with RL; DPO directly learns from preference pairs with a simpler pipeline. Both inherit preference-data biases.
9. **Can quantization or merging recover a weak fine-tune?** No. Quantization changes representation and merging combines parameters; neither substitutes for good data. Both require fresh quality evaluation.
10. **What belongs in a rollback?** The complete compatible serving bundle: base revision, adapter/merged weights, tokenizer/template, prompts, decoding, preprocessing, and relevant retrieval/tool configuration.
11. **How do you choose among RLHF/PPO, DPO, IPO, KTO, ORPO, SimPO, and verifiable-reward RL?** Start from the data shape and the baseline: offline pairs suit DPO-family methods, binary desirable/undesirable labels suit KTO, and checkable outcomes suit verifier-based RLVR; RLHF/PPO is justified when online exploration and a reward model are worth the infrastructure. Compare with SFT-only on held-out, length-controlled, factuality, and safety slices; no variant is a default.
12. **Do reference-free methods remove the need for SFT, a reference policy, or good data?** They remove the reference model from the training loss, and some fold SFT into the objective, but they still need curated demonstrations or pairs and a base policy that can express the target behavior. Validate task quality and preference gains separately, and keep factual/correctness tests independent of preference wins.

---

## Final checklist

- [ ] State the failure and prove that prompting or RAG alone is insufficient where relevant.
- [ ] Define task, safety, regression, and operational metrics before training.
- [ ] Verify data correctness, provenance, privacy, diversity, formatting, and truncation.
- [ ] Choose the split from the deployment target (unseen users/entities vs future behavior of existing users); remove near-duplicate and target/label leakage.
- [ ] Establish prompted and retrieval baselines before attributing gains to fine-tuning.
- [ ] State why full fine-tuning does not replace retrieval when current evidence, citations, revocation, or provenance are required.
- [ ] Choose full fine-tuning, LoRA, QLoRA, adapters, or prefix/prompt tuning from measured constraints.
- [ ] Select checkpoints on task quality and regression tests, not training loss alone.
- [ ] Test forgetting, memorization, robustness, calibration, and important data slices.
- [ ] Version the entire inference bundle and rehearse a compatible rollback.
- [ ] Recalculate data, training, evaluation, serving, and maintenance costs after the experiment.
- [ ] When using preference optimization, choose the objective from the data shape (pairs, binary labels, or verifiable outcomes), reference/reward-model dependence, and operating capacity; compare against SFT-only on held-out, length-controlled, correctness, and safety slices; do not default to the newest variant.
- [ ] If outcomes are programmatically verifiable, evaluate verifier-based RL and its reward-hacking risk before adding a learned reward model; if only binary desirable/undesirable feedback exists, consider KTO rather than fabricating pairs.
