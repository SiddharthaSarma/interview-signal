# Fine-Tuning LLMs (Large Language Models) — Interview Guide

Fine-tuning changes model weights to improve a defined behavior: task performance, output format, terminology, style, or alignment. It is not automatically the best way to add changing knowledge, and it should be justified against strong prompting and retrieval baselines.

> **Interview framing:** Start with the failure you are solving. Prompting supplies instructions and examples, Retrieval-Augmented Generation (RAG) supplies request-time evidence, and fine-tuning changes learned behavior. The best production systems often combine them, but each adds a different cost and failure surface.

> **Abbreviations used below:** SFT = Supervised Fine-Tuning; RLHF = Reinforcement Learning from Human Feedback; DPO = Direct Preference Optimization; PEFT = Parameter-Efficient Fine-Tuning; LoRA = Low-Rank Adaptation; QLoRA = Quantized Low-Rank Adaptation; PII = Personally Identifiable Information.

---

## Table of Contents
1. [Prompting vs RAG vs fine-tuning](#prompting-vs-rag-vs-fine-tuning)
2. [Continued pretraining, SFT, and instruction tuning](#continued-pretraining-sft-and-instruction-tuning)
3. [Preference optimization: RLHF and DPO](#preference-optimization-rlhf-and-dpo)
4. [Full fine-tuning vs parameter-efficient methods](#full-fine-tuning-vs-parameter-efficient-methods)
5. [Dataset design, quality, and formatting](#dataset-design-quality-and-formatting)
6. [Leakage-safe train, validation, and test splits](#leakage-safe-train-validation-and-test-splits)
7. [Forgetting, overfitting, and hyperparameters](#forgetting-overfitting-and-hyperparameters)
8. [Evaluation before, during, and after training](#evaluation-before-during-and-after-training)
9. [Model merging, distillation, and quantization](#model-merging-distillation-and-quantization)
10. [Deployment, versioning, and rollback](#deployment-versioning-and-rollback)
11. [Cost, latency, and privacy tradeoffs](#cost-latency-and-privacy-tradeoffs)
12. [When not to fine-tune](#when-not-to-fine-tune)
13. [Worked examples](#worked-examples)
14. [Common interview questions](#common-interview-questions)
15. [Final checklist](#final-checklist)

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

Fine-tuning is only credible if you evaluate on data the model never trained on: the training set teaches, the validation set guides decisions, and the test set gives a final unbiased grade. Leakage means information from validation or test data slipped into training, like testing on tickets from the same customers the model trained on, so the score looks better than production reality.

A random row split can overstate performance when the same user, customer, document template, or near-duplicate appears in train and test. Split according to the deployment question.

| Deployment question | Safer split |
|---|---|
| Will it generalize to new users/customers? | Group by user or tenant; keep each group in one partition |
| Will it predict future behavior? | Train on earlier data, validate/test on later periods |
| Will it generalize to new products/entities? | Hold out complete entities, not random rows |
| Are documents templated or duplicated? | Group near-duplicates and source documents before splitting |

```python
# Framework-neutral example for user-disjoint evaluation
train_users, val_users, test_users = disjoint_partition(all_user_ids)
train = rows[rows.user_id.isin(train_users)]
val = rows[rows.user_id.isin(val_users)]
test = rows[rows.user_id.isin(test_users)]

assert set(train.user_id).isdisjoint(test.user_id)
assert set(val.user_id).isdisjoint(test.user_id)
assert_no_near_duplicates_across_partitions(train, val, test)
```

For a system serving existing users in the future, a temporal split may be more representative than a user-disjoint split. Some evaluations need both: future data from unseen entities. Also prevent evaluation prompts, canonical answers, and synthetic variants from leaking into training.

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

For many tenant-specific adapters, enforce artifact access controls and test adapter loading/isolation. Do not let one tenant's adapter or cache serve another tenant accidentally.

---

## Cost, latency, and privacy tradeoffs

The training bill is only part of the cost. A fine-tuned system also carries data-curation labor, failed experiments, evaluation, serving, and ongoing maintenance, and it changes the privacy picture because information learned into weights is hard to inspect or delete.

| Choice | Upfront/ongoing engineering | Inference impact | Privacy/governance consideration |
|---|---|---|---|
| Prompting | Lowest infrastructure; prompt/version maintenance | Long prompts add tokens and may add latency | Data remains in request context; provider/retention terms still matter |
| RAG | Ingestion, indexes, retrieval evaluation | Adds retrieval stages and evidence tokens | ACLs, document retention, and cache isolation are critical |
| LoRA/QLoRA | Data curation, training, adapter evaluation | Can be low overhead; depends on merging/runtime and adapter switching | Training data may be sensitive and memorization must be tested |
| Full fine-tuning | Highest training/artifact burden in this comparison | Full model serving; no retrieval stage required | Same data governance issues, with harder removal of learned information |

Fine-tuning can shorten prompts by teaching a repeated format, but it does not guarantee lower total cost. Include data labor, failed experiments, accelerator time, evaluation, deployment, and incident risk in the comparison.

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

Fine-tuning is also a poor substitute for retrieval when users need to inspect the exact source supporting a claim.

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
5. **How do you prevent evaluation leakage?** Split by the deployment boundary: user/tenant/entity and/or time, group near-duplicates, decontaminate training, and keep the final test set untouched during tuning.
6. **What causes catastrophic forgetting and how do you detect it?** Narrow updates can shift general behavior. Detect it with broad regression suites; mitigate with gentler optimization, suitable PEFT, representative replay data, and checkpoint selection.
7. **Why not optimize only validation loss?** Loss may not track exact task success, factuality, calibration, style, or safety. Use task-specific metrics and inspect generations.
8. **RLHF vs DPO?** RLHF commonly learns a reward model and optimizes against it with RL; DPO directly learns from preference pairs with a simpler pipeline. Both inherit preference-data biases.
9. **Can quantization or merging recover a weak fine-tune?** No. Quantization changes representation and merging combines parameters; neither substitutes for good data. Both require fresh quality evaluation.
10. **What belongs in a rollback?** The complete compatible serving bundle: base revision, adapter/merged weights, tokenizer/template, prompts, decoding, preprocessing, and relevant retrieval/tool configuration.

---

## Final checklist

- [ ] State the failure and prove that prompting or RAG alone is insufficient where relevant.
- [ ] Define task, safety, regression, and operational metrics before training.
- [ ] Verify data correctness, provenance, privacy, diversity, formatting, and truncation.
- [ ] Split by user/tenant/entity and/or time to match deployment; remove near-duplicate leakage.
- [ ] Establish prompted and retrieval baselines before attributing gains to fine-tuning.
- [ ] Choose full fine-tuning, LoRA, QLoRA, adapters, or prefix/prompt tuning from measured constraints.
- [ ] Select checkpoints on task quality and regression tests, not training loss alone.
- [ ] Test forgetting, memorization, robustness, calibration, and important data slices.
- [ ] Version the entire inference bundle and rehearse a compatible rollback.
- [ ] Recalculate data, training, evaluation, serving, and maintenance costs after the experiment.
