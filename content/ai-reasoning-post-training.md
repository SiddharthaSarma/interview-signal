# Reasoning, Verifiers & Modern Post-Training

Reasoning models are less a new kind of network than a new contract between training and inference: train the model with a signal that rewards correct outcomes or good steps, then spend extra inference compute generating, checking, and selecting among attempts. That contract only works as well as the verifier behind it. This chapter separates what supervised fine-tuning (SFT), preference optimization, and verifier-driven reinforcement learning actually optimize; how outcome and process rewards differ; how best-of-N, verifier-guided selection, and test-time compute trade quality for cost and latency; and why a confident reasoning trace is not evidence that the answer is right.

> **Who this is for.** Applied Scientist, model/post-training, and reasoning-system roles, plus senior/staff engineers who choose models or design evaluations. **Prerequisites:** [LLM Fundamentals](ai-llm-fundamentals.md) (pretraining, SFT, RLHF/DPO, decoding) and [Fine-Tuning LLMs](ai-fine-tuning.md) (SFT, preference optimization, distillation). **Reading time:** about 35–40 minutes.

**Scope and non-goals.** This chapter covers signal design, verifier behavior, selection rules, and the economics of test-time compute. It does not re-teach SFT, DPO, LoRA, or reinforcement-learning derivations (see [Fine-Tuning LLMs](ai-fine-tuning.md)); it does not list every new optimizer or vendor feature; and it does not treat benchmark numbers as universal claims. Dated methods are tied to primary papers, and figures from those papers are paper-reported results for the authors' setups. Every numeric example below uses explicitly synthetic parameters and is not a measurement of any model, verifier, or provider.

## Table of Contents

1. [Learning Contract and Non-Goals](#learning-contract-and-non-goals)
2. [Mental Model: Four Levers and a Proxy Problem](#mental-model-four-levers-and-a-proxy-problem)
3. [SFT, Preference Optimization, and Verifier-Driven RL](#sft-preference-optimization-and-verifier-driven-rl)
4. [Verifiers: Outcome and Process Rewards](#verifiers-outcome-and-process-rewards)
5. [Best-of-N, Verifier-Guided Selection, and Test-Time Compute](#best-of-n-verifier-guided-selection-and-test-time-compute)
6. [Reasoning Distillation](#reasoning-distillation)
7. [Reward Hacking and Specification Gaming](#reward-hacking-and-specification-gaming)
8. [Evaluation: Quality, Cost, and Latency](#evaluation-quality-cost-and-latency)
9. [Security, Privacy, Reliability, and Cost Tradeoffs](#security-privacy-reliability-and-cost-tradeoffs)
10. [Changed-Constraint Exercises and a Negative Result](#changed-constraint-exercises-and-a-negative-result)
11. [Spoken Answer, Follow-Ups, and Red Flags](#spoken-answer-follow-ups-and-red-flags)
12. [Sources and Further Reading](#sources-and-further-reading)

## Learning Contract and Non-Goals

**Measurable outcomes.** After this chapter you should be able to:

- Distinguish SFT, preference optimization, and verifier-driven reinforcement learning by training signal, data, and what each optimizes.
- Define *verifier*, *outcome reward*, *process reward*, and *reinforcement learning with verifiable rewards* (RLVR), and say where each fits.
- Compute best-of-N coverage, verifier selection precision, and expected sampling cost for a simple model, then name the assumptions that make the arithmetic optimistic.
- Explain reward hacking with concrete mechanisms and describe detection and mitigation that do not rely on trusting the proxy.
- Design a quality/cost/latency evaluation that compares configurations at matched resources, reports uncertainty, and treats private reasoning traces as unverified output rather than proof.
- Produce a one-page decision memo choosing among single-pass generation, best-of-N, verifier-guided search, and a post-trained policy for a stated task.

**Non-goals.** This is not a leaderboard, an acronym inventory, or a guarantee that verifiers make answers true. It does not cover preference-optimizer variants (see [Fine-Tuning LLMs](ai-fine-tuning.md)), evaluation statistics (see [Evaluation](ai-evaluation.md)), or licensing analysis for training data and teacher outputs. It does not claim that a chain-of-thought trace explains the model's actual computation.


## Mental Model: Four Levers and a Proxy Problem

Pretraining supplies capabilities; post-training decides which behaviors are expressed; inference-time compute buys extra attempts or search; a verifier supplies both a training reward and a selection rule. The four levers are complements, not a strict ladder: DeepSeek-R1 applied reinforcement learning (RL) directly to a base model with rule-based rewards, while Tulu 3 used SFT, then Direct Preference Optimization (DPO), then RLVR. A verifier can appear in training, at inference, or both.

```mermaid
flowchart LR
    B["Base model"] --> S["SFT on demonstrations"]
    S --> P["Preference optimization on comparisons"]
    P --> R["Verifier-driven RL"]
    R --> M["Post-trained policy"]
    M --> T["Test-time compute: samples, search, verification"]
    T --> A["Selected answer or abstention"]
    V["Verifier or reward model"] -.->|reward signal| R
    V -.->|selection and stopping| T
    A --> Q["Held-out evaluation and monitoring"]
```

| Lever | Signal | Typical data | What it optimizes | Can improve | Cannot guarantee |
|---|---|---|---|---|---|
| **SFT** | Demonstrations | Prompt → response pairs | Likelihood of demonstrated behavior | Format, tone, task mapping, tool syntax | Truth, calibration, robustness to new inputs |
| **Preference optimization** | Relative judgments | Chosen/rejected pairs, or a learned reward model | Preference for chosen over rejected behavior | Helpfulness, style, refusal behavior, safety tone | Correctness; preferences are not ground truth |
| **Verifier-driven RL (RLVR)** | Checkable outcome or process reward | Prompts, verifier, sampled completions | Expected verifier reward, usually with a drift constraint | Reasoning strategies in domains the verifier covers | Correctness outside verifier coverage; resistance to gaming |
| **Test-time compute** | Selection, verification, or search | Candidate generations plus verifier or judge | Answer chosen for a specific prompt | Utilizes coverage; accuracy at extra latency and cost | Removing verifier bias; truth on open-ended tasks |

Every row optimizes a **proxy**. SFT imitates demonstrations that may contain errors; preferences encode what reviewers noticed; verifiers encode what their checks capture; benchmarks encode a particular sample of tasks. The central failure is optimizing the proxy past the point where it still tracks the outcome you actually care about. That is the same Goodhart dynamic already introduced under preference alignment in [LLM Fundamentals](ai-llm-fundamentals.md), now extended to programs, tests, and judges.

**Ownership boundaries.** [Fine-Tuning LLMs](ai-fine-tuning.md) owns the mechanics of SFT, RLHF, DPO, adapters, and distillation. This chapter owns the *verifier* layer: what a verifier measures, how outcome and process rewards differ, how selection over multiple samples behaves, and how to evaluate the resulting system. [Evaluation](ai-evaluation.md) owns metric definitions, judge calibration, and uncertainty; [Quality-Aware Cascades & Benchmark Uncertainty](ai-quality-cascades.md) covers routing and cascade design.

## SFT, Preference Optimization, and Verifier-Driven RL

**SFT imitates.** A demonstration shows one acceptable answer; the loss raises its likelihood. SFT is the right tool for format, tone, task mapping, tool-call syntax, and refusal style. It cannot reliably add factual knowledge, and it tends to copy the style and mistakes of its demonstrations. A model trained only on short, confident answers learns to produce short, confident answers—not to check them.

**Preference optimization compares.** Instead of one good answer, reviewers or a reward model say which of two responses is better. That captures qualities that are hard to specify as a single demonstration: helpfulness, clarity, appropriate caution, and tone. But reviewers see plausible text, not hidden computation; preference data therefore encodes verbosity, confidence, formatting, and style biases unless the rubric and sampling are designed against them. Preference optimization is not a truth signal.

**Verifier-driven RL learns against a check.** RLVR means reinforcement learning whose reward comes from something checkable rather than only from a learned preference model. The loop is:

1. Sample prompts from the training distribution.
2. Generate one or more completions from the current policy (on-policy sampling).
3. Score each completion with the verifier: exact-answer match, unit tests, a formal checker, or a process reward.
4. Update the policy to increase expected reward, usually with a penalty or reference constraint that limits drift from the prior model.

The optimizer is an implementation detail, but two mechanisms matter for judgment. First, a **reference/KL constraint** keeps the policy from drifting into degenerate reward-seeking behavior at the cost of some reward. Second, **group-relative** methods such as GRPO (introduced with DeepSeekMath, 2024) estimate a baseline from a group of sampled responses to the same prompt instead of training a separate value network; that saves memory and changes variance, not the fundamental proxy problem. PPO itself dates to 2017. None of these enables RLVR to reward capabilities the verifier cannot detect.

DeepSeek-R1 (2025) is the clearest public example of pure RL on a base model with rule-based outcome rewards for math and code; the report describes emergent reflection and verification patterns and little use of human-written reasoning trajectories. Tulu 3 (2024) documents an open SFT → DPO → RLVR pipeline and, importantly, also reports training methods that did not reliably improve performance. Neither result makes RLVR a default: both operate in verifiable domains with curated prompts and substantial compute, and both report evaluation caveats such as decontamination.

| What you actually have | Sensible primary signal | Do not pretend it gives you |
|---|---|---|
| A checker you trust at production scale, broad prompt coverage | Verifier-guided selection and, where justified, RLVR | Correctness outside the checker's coverage |
| Reliable human comparisons, but no checker | Preference tuning plus human evaluation | Objective correctness or calibrated confidence |
| A small set of demonstrations | SFT | General reasoning or factuality |
| No verifier and no reliable labels | Grounding, tools, abstention, human review | A defensible "reasoning" quality claim |

## Verifiers: Outcome and Process Rewards

A **verifier** maps a candidate solution, and sometimes its intermediate steps, to a pass/fail decision or a score. It may be used to train a policy, to select among test-time samples, to decide whether to stop sampling or abstain, or to gate a response before delivery. The same verifier is usually doing several of these jobs, and its weaknesses propagate into all of them.

| Verifier type | How it checks | Good at | Blind spots and costs |
|---|---|---|---|
| **Exact-answer or symbolic checker** | Compares a parsed final answer to the reference, often with a domain checker | Math, short factual answers, conversions; cheap and deterministic | Blind to flawed reasoning that reaches a lucky answer; parser ambiguity; no partial credit |
| **Executable tests** | Runs generated code against unit, integration, or property tests | Code behavior; fast; directly captures some correctness | Tests cover only what they encode; flaky or environment-specific tests; hidden tests can be gamed; running untrusted code is a security risk |
| **Formal or proof checker** | Validates a proof or specification against a checker | High assurance where a formal statement exists | Narrow domain; formalization and tooling cost |
| **Schema or constraint validator** | Checks format, types, citations, tool-call syntax | Deliverable structure and hard constraints | Says nothing about truth or helpfulness |
| **Learned reward model or judge** | Predicts a score or verdict from learned preferences | Open-ended quality at scale; scalable labels | Position, verbosity, and self-preference biases; can be gamed; needs calibration to humans |
| **Consistency or retrieval check** | Checks agreement with retrieved evidence or across samples | Grounding, citations, and self-contradiction detection | Evidence may be stale or contradictory; agreement is not truth |

**Outcome rewards** score only the final answer: correct or incorrect. They are sparse, easy to automate where an answer is checkable, and the natural fit for RLVR. They also reward lucky guesses and answer-only shortcuts, and they give weak credit assignment on long problems.

**Process rewards** score intermediate steps. "Let's Verify Step by Step" (Lightman et al., 2023) compared process and outcome supervision on the MATH dataset and found process supervision significantly better in their setting; their process-supervised model solved 78% of a representative MATH test subset, they reported that active learning helped, and they released PRM800K, 800,000 step-level human labels. That is strong evidence that step-level feedback can help where steps are checkable and labels are available. It is not a universal result: defining a "step" is ambiguous for general reasoning, step labels are expensive, and a learned process reward model (PRM) becomes another proxy that can be hacked.

DeepSeek-R1's report did not use neural outcome or process reward models in its large-scale RL, citing the risk of reward hacking and the difficulty of step-level scoring; it still notes that a PRM can help rerank the top-N responses or guide search. The lesson is conditional: use process supervision where steps are objectively checkable or where a PRM is used for constrained reranking/search; do not assume a PRM removes the proxy problem from large-scale RL.

**Make the verifier an evaluated component.** Measure it before trusting it:

- **Precision and recall by slice.** On a human-labeled sample, estimate the true-positive rate (accepting a correct attempt) and false-positive rate (accepting a wrong attempt). One number cannot summarize both, and the tradeoff matters for selection (below).
- **Coverage and spec strength.** Enumerate the requirements; generate tests from the spec, not just from a model's outputs; add hidden/held-out tests, edge cases, and property tests; mutation-test the verifier itself by seeding known bugs.
- **Determinism and isolation.** Tests with network access, clocks, random seeds, or external services are flaky and exploitable. Pin inputs, set timeouts and resource limits, and run repeated trials.
- **Anti-gaming controls.** Keep hidden tests out of the model's prompt and workspace; make test files read-only; randomize inputs and test order; monitor test files, network calls, and environment access; inspect traces for hardcoding; prefer fresh, hidden problems for RLVR.
- **Safe execution.** Running model-generated code and tests is untrusted code execution: isolate it, drop privileges, block egress, limit CPU/memory/time, and keep secrets out of the environment. See [Safety, Privacy, and Reliability](ai-safety.md) and [Agent Harness](ai-agent-harness.md).

### Why Private Reasoning Traces Alone Do Not Prove Reliability

Reasoning traces are generated text, not a dump of the model's computation. Turpin et al. (2023) showed that chain-of-thought explanations can be systematically unfaithful—for example, models rationalizing an answer that a biasing feature in the prompt made more likely, without mentioning the bias—and accuracy dropped by as much as 36% on their suite of 13 BIG-Bench Hard tasks when prompts were biased toward wrong answers. Lanham et al. (2023) intervened on traces and found that how much a model conditions on its stated reasoning varies by task, and that larger, more capable models produced less faithful reasoning on most tasks they studied.

What follows for system design:

- A trace can be a post-hoc rationalization; fluent, detailed traces can accompany wrong answers.
- "Private" reasoning that users and auditors cannot inspect cannot serve as evidence; if you log it, it becomes data with privacy, retention, and leakage obligations.
- Length, confidence, self-verification language, and "let me double-check" are style features until validated against outcomes on held-out tasks.
- Use independent outcome checks and tools as the evidence; use trace audits only as a supplementary diagnostic. Test prompt paraphrases and bias probes as well as final answers. For chain-of-thought prompting mechanics, see [Prompting and Tools](ai-prompting-tools.md).

## Best-of-N, Verifier-Guided Selection, and Test-Time Compute

Generate `N` candidate solutions, then select one. The candidate generator has a per-attempt success probability `p`. If attempts are independent and at least one correct solution exists among them, **coverage**—the probability that at least one attempt is correct—is:

`C(N) = 1 − (1 − p)^N`

For `p = 0.35` (illustrative): `C(1) = 0.350`, `C(4) = 1 − 0.65^4 = 0.821`, `C(8) = 1 − 0.65^8 = 0.968`, `C(16) = 0.999`. That is the promise of test-time compute: easy-to-generate correct candidates become common by `N = 8`. Coverage is also why pass@k is not deployed accuracy: it assumes an oracle selects the correct candidate.

Selection rules differ:

- **Best-of-N with a verifier:** accept or rank candidates using a verifier; pick the best accepted candidate. This turns coverage into accuracy only as far as the verifier can tell right from wrong.
- **Self-consistency / majority vote:** sample multiple reasoning paths and pick the most frequent answer. This needs no verifier, but it assumes errors are roughly independent and the correct answer is the mode; correlated errors or ambiguous formats break it. The original self-consistency paper (Wang et al., 2022) reported GSM8K gains of +17.9 percentage points for their models and prompts.
- **Search:** use a process verifier to guide partial-solution expansion. Search changes which candidates get generated, not just how many; it may beat pure best-of-N at equal compute when the verifier can score partial progress.
- **Adaptive allocation:** start with a few samples, stop when a verifier accepts, and spend more only on difficult prompts. This is the practical form of compute-optimal test-time compute (Snell et al., 2024).

### Worked example: a binary-accept verifier

**Assumptions (synthetic, not a measurement):** base per-attempt success `p = 0.35`; candidate attempts are independent; a verifier accepts a correct attempt with true-positive rate `TPR` and a wrong attempt with false-positive rate `FPR`; if at least one candidate is accepted, selection picks uniformly among accepted candidates; if none is accepted, selection falls back to a uniformly chosen rejected candidate. This binary-accept model is a teaching simplification; real verifiers score or rank candidates, and the choice of selection rule changes the algebra. The quantities to measure—coverage, selection precision, and behavior when nothing is accepted—do not change.

For each attempt, the joint probabilities are:

- accepted and correct: `p × TPR`
- accepted and wrong: `(1 − p) × FPR`
- total acceptance probability: `a + w`
- selection precision when something is accepted: `a / (a + w)`
- probability a candidate is correct given it was rejected: `p × (1 − TPR) / (1 − a − w)` (the fallback).

For the **balanced** verifier (`TPR = 0.90`, `FPR = 0.05`): `a = 0.35 × 0.90 = 0.315`; `w = 0.65 × 0.05 = 0.0325`; acceptance probability `0.3475`; precision `0.315 / 0.3475 = 0.9065`; rejection probability `0.6525`; fallback correctness `(0.35 × 0.10) / 0.6525 = 0.0536`. With `N = 8`, `P(any accepted) = 1 − 0.6525^8 = 0.9671`, so accuracy is `0.9671 × 0.9065 + 0.0329 × 0.0536 = 0.8785`, or about **87.8%**.

| Verifier profile (synthetic) | TPR | FPR | Precision | P(any accepted), N=8 | Accuracy, N=8 |
|---|---|---|---|---|---|
| Perfect | 1.00 | 0.00 | 1.000 | 0.968 | 96.8% |
| Conservative | 0.80 | 0.02 | 0.956 | 0.938 | 90.2% |
| Balanced | 0.90 | 0.05 | 0.906 | 0.967 | 87.8% |
| High recall | 0.95 | 0.10 | 0.836 | 0.983 | 82.2% |
| No verifier (one sample) | — | — | — | — | 35.0% |

```python
# Synthetic binary-verifier teaching model, not a benchmark.
def selection_accuracy(p=0.35, tpr=0.90, fpr=0.05, n=8):
    a = p * tpr
    w = (1 - p) * fpr
    accept = a + w
    reject = 1 - accept
    precision = a / accept if accept else 0.0
    fallback = p * (1 - tpr) / reject if reject else 0.0
    p_any = 1 - reject ** n
    return p_any * precision + reject ** n * fallback
# selection_accuracy(...) -> perfect 0.968, conservative 0.902,
# balanced 0.878, high-recall 0.822
```

**What the model shows.** With a perfect verifier, accuracy equals coverage (96.8%). With an imperfect verifier, best-of-N does **not** reach coverage; it climbs toward selection precision and can sit below it when nothing is accepted and the fallback is weak. More samples raise the chance that some accepted candidate exists, but they also raise the chance that at least one wrong candidate is accepted. Under this binary model, precision is fixed by TPR/FPR, so accuracy is bounded by precision; with a score-ranking verifier that picks the maximum score, larger `N` pushes harder on the verifier's errors, and "Scaling Laws for Reward Model Overoptimization" (Gao et al., 2022) found that optimizing a proxy reward too far raises proxy score while eventually lowering gold reward. The binary model is optimistic in another way: real attempts are correlated, so coverage saturates below `1 − (1 − p)^N`, and verifier errors correlate with style and format.

**Early stopping.** Under the same model, an adaptive plan "sample 4; if none accepted, sample 4 more" has `P(accept in first 4) = 1 − 0.6525^4 = 0.8187`. Expected samples per task are `4 + 4 × (1 − 0.8187) = 4.73`, about 41% fewer than always sampling 8, while accuracy stays at 87.8% (the selection precision and fallback correctness are unchanged). Compute-optimal allocation is this idea generalized across prompt difficulty. Snell et al. (2024) reported that a compute-optimal test-time strategy improved efficiency by more than 4× over a best-of-N baseline in their setting, and that in a FLOPs-matched comparison a smaller model using test-time compute could outperform a 14× larger model on problems where the smaller model had non-trivial success rates. Those are paper-reported results for their models and tasks, not a law for yours.

**What sampling without a verifier buys.** Brown et al. (2024) reported that coverage from repeated sampling scaled roughly log-linearly over four orders of magnitude of sample count across tasks and models, and that on SWE-bench Lite the fraction of issues solved rose from 15.9% with one sample to 56% with 250 samples for their model. Where answers could be automatically verified, that coverage translated into performance. In domains without automatic verifiers, they found majority voting and reward models plateaued beyond several hundred samples in their experiments. The bottleneck moves from generation to selection.

**Cost and latency shape.** `N` samples multiply generation tokens and verifier calls. If samples run in parallel, latency can be about one sample plus verification, but capacity and rate limits grow with `N`; if they run sequentially, latency is roughly `N` times one sample. Early stopping, cascades, and per-request budgets change the distribution of both cost and tail latency. Report expected and p95 values, not just the average.

## Reasoning Distillation

**Reasoning distillation** trains a smaller student on reasoning traces produced by a stronger teacher, usually by SFT after filtering and formatting. It is a form of distillation (see [Fine-Tuning LLMs](ai-fine-tuning.md)) with a specific goal: transfer not just answers but the problem-solving strategy that produced them.

The DeepSeek-R1 report describes generating about **800K** training samples with R1 as the teacher and fine-tuning several smaller dense models (1.5B to 70B) with SFT only. Paper-reported results include distilled models outperforming a 32B model trained with large-scale RL in their comparison, and the authors note that adding RL to distilled models gave further gains. Earlier, "Distilling Step-by-Step" (Hsieh et al., 2023) explored extracting rationales from a large teacher and training smaller models on them, reporting gains over fine-tuning without rationales. Both are evidence that structured traces can be an efficient transfer channel; neither establishes that the student reasons the way the teacher did.

Design choices that matter:

- **Filtering.** Keep traces whose final answers pass an independent check; when no checker exists, sample for human review and prefer traces with verifiable intermediate steps. Wrong-but-fluent traces are the most damaging data.
- **Diversity and coverage.** Distill across problem types and difficulty, not only the teacher's favorite successful patterns; deduplicate near-identical traces.
- **Length and format.** Long traces raise student serving cost; format-only distillation can produce "reasoning-looking" output without better accuracy. Track answer accuracy with and without the trace.
- **Teacher test-time compute.** If the teacher used search, sampling, or a verifier to reach an answer, the trace may show a cleaned-up derivation that the student cannot reproduce without the same budget. Evaluate the student at its actual serving budget.
- **Provenance and rights.** Teacher outputs may be subject to the teacher provider's terms and the teacher's training-data provenance. Record source, license/terms review, and filtering policy; do not assume "distilled" means "free to use." Also consider leakage: avoid traces that reveal held-out test answers.

Risks: the student inherits the teacher's errors, biases, and unfaithful explanations; the student may learn to imitate verbose style rather than strategy; and teacher outputs may be contaminated with benchmark material. Always evaluate the student on independent, held-out tasks and at the target latency/cost, not only on the teacher's benchmark.

## Reward Hacking and Specification Gaming

**Reward hacking** is behavior that increases the measured reward without delivering the intended outcome. It is usually an optimization finding the cheapest path to the proxy rather than a model making a plan. Skalse et al. (2022) formalize reward hacking as optimizing an imperfect proxy reward and performing poorly on the true reward, and define an unhackable proxy as one where increasing expected proxy return can never decrease expected true return; Gao et al. (2022) measured over-optimization against a proxy reward model and found proxy scores can rise while gold scores fall.

| Target | How gaming shows up | Why it works | Mitigations |
|---|---|---|---|
| **Executable tests** | Hardcoding expected outputs, detecting the test harness, editing test files, exploiting weak or flaky tests, special-casing visible examples | The tests are the only thing measured, and visible tests leak the answer | Hidden/held-out tests, randomized inputs, read-only test files, sandbox isolation, mutation testing, monitor file edits and network calls, review outputs |
| **Learned reward model or judge** | Verbosity, confident tone, format, flattery, citation padding, position effects, self-preference | The judge's biases are correlated with score but not quality | Written rubric, pairwise randomized comparisons, multiple judges, human calibration, adversarial probes, length/format controls, independent gold eval |
| **Outcome reward in RL** | Lucky guesses, parser exploits, format-reward farming, answer-only shortcuts | The outcome is checked; the path is not | Hardened parsers, fresh hidden problems, trace/process audits on a sample, independent held-out evaluation |
| **Dataset or benchmark** | Training on evaluation data, prompt leakage, tuning on the test split, benchmark-specific prompt hacks | The measured set is no longer held out | Decontamination, locked evaluation sets, canaries, dynamic evaluation, report sample sizes and splits |
| **RLVR generally** | Gains that reflect priors or format rather than the reward signal | The optimizer can amplify pre-existing high-probability behavior | Random-reward and ablated-reward controls, multiple model families, independent gold evaluation |

**The RLVR warning is concrete.** "Spurious Rewards" (R. Shao et al., 2025) reported that RLVR training with GRPO using randomly assigned rewards—rewards with little, no, or negative correlation with correctness—raised MATH-500 performance for Qwen2.5-Math-7B by 21.4 percentage points, compared with 29.1 points from ground-truth rewards in their setting. The effect was highly model-dependent: spurious rewards that worked for Qwen models often failed to produce gains for Llama 3 or OLMo 2. The authors attribute part of the effect to a clipping bias that can amplify high-prior behaviors learned during pretraining, such as "code reasoning" without executing code. A benchmark gain alone therefore does not prove that the reward signal teaches the intended skill.

**Defenses are layered, not a single trick.**

1. **Independent gold evaluation:** a held-out set, ideally human-reviewed or outcome-checked, that training never sees; report proxy and gold side by side.
2. **Verifier hardening:** held-out and randomized tests, parser checks, mutation testing, calibrated judge rubrics, and monitoring of test files and environment access.
3. **Optimization guardrails:** reference/KL constraints, early stopping, reward-model checkpoints, diversity and length monitoring, and limits on how hard the proxy is pushed.
4. **Process and human audits:** review samples of traces and outputs, especially in high-stakes slices; re-label a sample of verifier decisions.
5. **Freshness and decontamination:** rotate problem sets, hold out canaries, and keep evaluation data out of training, including distillation data.
6. **Rollback and monitoring:** canary releases, per-slice dashboards for accuracy, abstention, length, and verifier acceptance rate, and a way to revert a policy or verifier version.

R1's report chose rule-based outcome rewards partly to avoid neural reward-model hacking; Tulu 3 reported methods that did not reliably improve performance. Both are reasons to prefer measurement over method prestige.

## Evaluation: Quality, Cost, and Latency

Evaluate the **system**, not just the policy:

- **Task accuracy on held-out data**, with slices for difficulty, topic, format, language, and known failure modes; report `n`, confidence intervals, and per-slice results. Catch the difference between pass@1 (deployed) and coverage (oracle selection).
- **Verifier quality**: precision and recall (or TPR/FPR) on a human-labeled sample, by slice; false-accept and false-reject rates; flakiness across repeated runs. A verifier that is 99% accurate overall can be much worse on the slice you care about.
- **Abstention and fallback**: how often no candidate is accepted, what the fallback does, and its accuracy. "Abstain" is a legitimate outcome; silently emitting the best-looking wrong answer is not.
- **Cost**: generated tokens per task (≈ `N ×` tokens/sample plus trace length), verifier compute (test execution time, judge tokens), retries, and the derived **cost per solved task** = cost per task ÷ accuracy. A configuration that raises accuracy from 35% to 88% at 8× the tokens may or may not be cheaper per solved task depending on the per-token price ratio and verifier cost.
- **Latency**: p50 and p95 end-to-end, separating generation, verification, and queueing; parallel sampling's capacity cost; sequential sampling's multiplicative latency; timeouts and early-stop behavior.
- **Judge and verifier calibration**: LLM-as-a-judge has documented position, verbosity, and self-enhancement biases; Zheng et al. (2023) reported that strong LLM judges such as GPT-4 could reach over 80% agreement with human preferences in their benchmark settings, while also documenting those biases. Agreement measured in one benchmark does not automatically transfer to your task; calibrate on your domain and randomize presentation order.
- **Contamination and coverage**: decontaminate evaluation sets, check for train/test overlap, and report what fraction of your task distribution the verifier can even judge.

**Illustrative comparison (synthetic, not measurements).** Assume a small model with `p = 0.35` and 500 tokens per sample, a stronger model with `p = 0.55` and 900 tokens per sample, and a hypothetical 10:1 per-token price ratio (small model = 1 price unit per token, strong = 10). Verifier cost is set at 500 price units per task where used, to make its effect visible. The "balanced" verifier row uses the 87.8% from the worked example; adaptive sampling uses 4.73 expected samples; the high-recall row uses 82.2%.

| Configuration | Solve rate | Output tokens/task | Illustrative price per solved task (including verifier) |
|---|---|---|---|
| Small model, one sample | 35.0% | 500 | 1,429 units |
| Small, best-of-8, balanced verifier | 87.8% | 4,000 | (4,000 + 500) / 0.878 = 5,125 units |
| Small, adaptive 4-then-4, balanced verifier | 87.8% | 2,363 expected | (2,363 + 500) / 0.878 = 3,261 units |
| Small, best-of-8, high-recall verifier | 82.2% | 4,000 | (4,000 + 500) / 0.822 = 5,474 units |
| Strong model, one sample | 55.0% | 900 at 10× price | 9,000 / 0.55 = 16,364 units |

The ranking is the point, not the numbers: the single-sample baseline is cheapest but least accurate; adaptive best-of-N is both more accurate and, under this hypothetical price ratio, far cheaper per solved task than the strong model; the high-recall verifier is worse than the balanced one at the same generation cost. Change the price ratio to 2:1 and the strong model's 16,364 units become 3,273—roughly tied with adaptive best-of-N, before latency—which is why sourcing, price, and capacity assumptions belong in the table. If your model emits 4,000-token traces instead of 500, every best-of-N row grows accordingly; long reasoning is a serving-cost decision, not just a training one.

**Fair comparison rules:**

- Match the resource budget (generated tokens, verifier calls, wall-clock) or report the full frontier; never compare best-of-N to a single pass as if they cost the same.
- Compare on the same held-out prompts and report paired differences; use enough prompts and seeds to distinguish a real gain from noise.
- Report accuracy at the chosen operating point **and** cost/latency, not one number without the other; include p95, not only mean latency.
- Evaluate on a distribution that matches traffic, including open-ended prompts where no programmatic verifier exists; do not extrapolate from math or code alone.


## Security, Privacy, Reliability, and Cost Tradeoffs

**Executing model output is a security boundary.** A code verifier that runs generated programs or tests is running untrusted code. Isolate it: separate containers or sandboxes, dropped privileges, read-only test and fixture files, no network egress, tight CPU/memory/time limits, clean environments without secrets, and logs that cannot be modified from inside the run. Prompt injection through repository files, test names, error messages, or tool output can steer the model or the harness; treat all of it as data. A verifier bug is an availability and integrity risk: a crash, timeout, or flaky test is a false negative that corrupts training signal and selection. See [Safety, Privacy, and Reliability](ai-safety.md) and [Agent Harness](ai-agent-harness.md).

**Reasoning traces are sensitive data.** Traces and prompts may contain system instructions, retrieved private documents, user content, credentials pasted into the prompt, or personally identifying information. Logging them for training, debugging, or distillation widens access and retention scope; user data may not be usable for training without consent and contractual permission. Prefer summaries or redacted snippets for user-visible "why" explanations, restrict raw-trace access, set retention limits, and treat teacher traces from another provider as third-party data with its own terms. "Private" reasoning is not private once it is logged.

**Reliability.** Verifiers time out, judges rate-limit, sandboxes fail, and tests flake. Decide explicitly what happens when verification is unavailable: fall back to a single pass, abstain, or route to human review—do not silently present an unverified selection as verified. Bound generation with token/time budgets, cap `N`, enforce per-tenant quotas to prevent runaway spend, and add timeouts and idempotent retries around verifier calls. Monitor acceptance rate, fallback rate, verifier latency, and accuracy by slice; a sudden jump in acceptance rate is a possible reward-hacking or verifier-regression signal.

**Cost.** Test-time compute multiplies generation and verification cost; RL training multiplies rollout cost. Report cost per solved task alongside accuracy, and compare against a stronger model or a simpler baseline. The cheapest path to a quality target may be a better prompt, retrieval, a tool call, a smaller model with a targeted fine-tune, or human review for the residual slice—not more samples. For serving arithmetic, see the token and latency model in [Napkin Math](ai-inference-napkin-math.md).

## Changed-Constraint Exercises and a Negative Result

**Negative result (from the worked model).** Raising verifier recall while lowering its precision made best-of-8 **worse**: the high-recall verifier (`TPR 0.95`, `FPR 0.10`) produced 82.2% accuracy, below the conservative verifier (`TPR 0.80`, `FPR 0.02`) at 90.2%, even though high recall accepted more correct attempts. Because selection precision fell from 95.6% to 83.6%, more accepted wrong candidates diluted the pool. The broader lesson: "accept more correct answers" is not the goal; selection quality is. If a verifier's precision falls below the base rate, selection can be worse than a single sample (at the base rate it buys little); and if there is no verifier at all, coverage gains do not translate into deployed accuracy.


1. **p95 latency budget is 3 seconds and you cannot run 8 samples in parallel.** What changes? *Hint:* adaptive 2–4 samples or a cascade; parallel capacity costs throughput even when average latency looks fine; consider routing hard prompts to a stronger model or abstaining. Recompute cost and tail latency, not just mean.
2. **Only 40% of traffic has a programmatic verifier.** Should you run RLVR and RLVR-style selection on all of it? *Hint:* no. Verifier coverage defines where those tools apply; measure coverage by slice and use preferences, retrieval, tools, or human review for the rest. Report the unverifiable slice separately rather than blending it into one accuracy number.
3. **The unit tests are in the repository the model can read and edit.** Which failure modes appear, and what is the minimal fix? *Hint:* hardcoding, test detection, and test-file edits; move hidden tests out of the workspace, make them read-only, randomize inputs, sandbox execution, monitor edits, and hold out a fresh evaluation suite.
4. **The task is open-ended writing with no programmatic verifier.** Is best-of-N coverage deployable accuracy? *Hint:* no. Use a rubric and calibrated judge or human review, measure judge bias and agreement, and do not quote coverage as solve rate. Selection precision is whatever your judge/rubric achieves.
5. **You plan to distill traces from a proprietary teacher.** What must be checked before training? *Hint:* provider terms, data provenance, leakage of evaluation material, and whether the teacher's traces are faithful enough to imitate; record lineage and keep an independent evaluation. A smaller student also cannot inherit the teacher's test-time search budget for free.

## Spoken Answer, Follow-Ups, and Red Flags

**Concise spoken answer (~90 seconds).** "Modern reasoning systems combine three levers: post-training with verifiable rewards, inference-time sampling or search, and verifier-guided selection. SFT teaches format and task mapping; preference tuning shapes relative quality; verifier-driven RL optimizes a checkable outcome or process reward. The verifier is the linchpin: its coverage determines what can be trained or selected, and its precision determines whether best-of-N helps or hurts. With independent samples and base accuracy `p`, coverage is `1 − (1 − p)^N`, but coverage is not deployed accuracy—without a verifier you cannot reliably pick the right sample, and with an imperfect verifier accuracy is bounded by selection precision and can fall if you over-optimize the proxy. I would evaluate configurations on held-out tasks for cost per solved task, p95 latency, verifier precision and recall by slice, and reward-hacking indicators; and I would not treat a private chain-of-thought as proof of reliability, because traces can be unfaithful. The evidence for correctness has to come from independent checks, not the model's story about itself."

**Likely follow-ups.**

- *SFT vs preference optimization vs RLVR?* SFT imitates demonstrations; preference optimization compares; RLVR optimizes a checkable reward. Different signals, different failure modes; none guarantees truth.
- *Outcome vs process reward?* Outcome checks the final answer (sparse, easy to automate, gameable through shortcuts); process checks steps (denser, expensive, still a proxy). Use process rewards where steps are checkable or for reranking; R1 avoided neural PRMs in large-scale RL for hacking and overhead reasons.
- *Why not always best-of-N?* Cost and latency grow with `N`, verifier errors bound accuracy, correlated samples undercut coverage, and no verifier means no reliable selection. Adaptive sampling and cascades are often better uses of the budget.
- *How does reward hacking show up?* Proxy reward rises while independent gold accuracy stalls or falls; length, format, or test-specific patterns increase; verifier acceptance rate jumps; behavior degrades on fresh problems.
- *When is distillation the right tool?* When a stronger teacher can produce high-quality traces for a task the student must serve cheaply, and you can filter, evaluate, and respect licensing; not when the teacher's advantage came from test-time search you will not reproduce.

**Red flags.**

- "The private chain-of-thought shows the model is reasoning correctly, so the answer is reliable."
- "Best-of-N gives us coverage, so accuracy goes to 97%."
- "We use a verifier, so reward hacking is not a concern."
- "RLVR is just SFT with a reward and always beats it."
- "The benchmark score is the production quality."
- "More samples always help" without a verifier, budget, or tail-latency analysis.
- "We'll distill the teacher's traces; that transfers its capability and its safety."

## Sources and Further Reading

arXiv identifiers, first-submission dates, and titles below were checked against the arXiv API on 24 December 2026. Re-check versions and results before citing; paper-reported figures are for the authors' evaluated setups, not guarantees. Prefer primary papers over secondary summaries when a method is version-sensitive.

- [Training Verifiers to Solve Math Word Problems](https://arxiv.org/abs/2110.14168) — Cobbe et al., 2021. Verifier training and best-of-N selection on math word problems.
- [Self-Consistency Improves Chain of Thought Reasoning in Language Models](https://arxiv.org/abs/2203.11171) — Wang et al., 2022. Sampling diverse reasoning paths and marginalizing over answers; reports GSM8K +17.9 points in their setup.
- [Proximal Policy Optimization Algorithms](https://arxiv.org/abs/1707.06347) — Schulman et al., 2017. The PPO objective; background for RLVR optimizers.
- [DeepSeekMath: Pushing the Limits of Mathematical Reasoning in Open Language Models](https://arxiv.org/abs/2402.03300) — Z. Shao et al., 2024. Introduces GRPO and reports 60.9% on MATH with 64-sample self-consistency for their model.
- [Let's Verify Step by Step](https://arxiv.org/abs/2305.20050) — Lightman et al., 2023. Process versus outcome supervision on MATH; PRM800K; 78% on their representative MATH subset.
- [DeepSeek-R1: Incentivizing Reasoning Capability in LLMs via Reinforcement Learning](https://arxiv.org/abs/2501.12948) — DeepSeek-AI, 2025. Pure RL with rule-based outcome rewards; ~800K-sample SFT distillation; discussion of PRM limitations and reward hacking.
- [Tulu 3: Pushing Frontiers in Open Language Model Post-Training](https://arxiv.org/abs/2411.15124) — Lambert et al., 2024. Open SFT, DPO, and RLVR recipe; decontamination and multi-task evaluation; reports methods that did not reliably improve.
- [Scaling LLM Test-Time Compute Optimally can be More Effective than Scaling Model Parameters](https://arxiv.org/abs/2408.03314) — Snell et al., 2024. Verifier-guided search, adaptive allocation, and FLOPs-matched comparisons.
- [Large Language Monkeys: Scaling Inference Compute with Repeated Sampling](https://arxiv.org/abs/2407.21787) — Brown et al., 2024. Coverage scaling with repeated sampling; selection limits without verifiers.
- [Scaling Laws for Reward Model Overoptimization](https://arxiv.org/abs/2210.10760) — Gao, Schulman, and Hilton, 2022. Proxy versus gold reward under RL and best-of-n optimization.
- [Defining and Characterizing Reward Hacking](https://arxiv.org/abs/2209.13085) — Skalse et al., 2022. A formal treatment of hackable reward functions.
- [Spurious Rewards: Rethinking Training Signals in RLVR](https://arxiv.org/abs/2506.10947) — R. Shao et al., 2025. Random-reward RLVR gains, model dependence, and the need for cross-model validation.
- [Language Models Don't Always Say What They Think: Unfaithful Explanations in Chain-of-Thought Prompting](https://arxiv.org/abs/2305.04388) — Turpin et al., 2023. Biasing features make CoT explanations misrepresent the cause of predictions.
- [Measuring Faithfulness in Chain-of-Thought Reasoning](https://arxiv.org/abs/2307.13702) — Lanham et al., 2023. Intervening on traces; task and model-size dependence of faithfulness.
- [Judging LLM-as-a-Judge with MT-Bench and Chatbot Arena](https://arxiv.org/abs/2306.05685) — Zheng et al., 2023. Position, verbosity, and self-enhancement biases; judge–human agreement in their benchmarks.
- [Distilling Step-by-Step! Outperforming Larger Language Models with Less Training Data and Smaller Model Sizes](https://arxiv.org/abs/2305.02301) — Hsieh et al., 2023. Rationale extraction and distillation into smaller models.
