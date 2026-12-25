# LLM Fundamentals — Interview Guide

A practical, self-contained guide to how large language models work and how to discuss them in interviews. It focuses on mechanisms, tradeoffs, and failure modes rather than product names.

> **Interview framing:** Strong answers connect four layers: *objective* (next-token prediction), *architecture* (Transformer), *adaptation* (Supervised Fine-Tuning [SFT] and preference tuning), and *serving* (decoding, key–value [KV] cache, cost). If you can explain why a model hallucinates and why long context is expensive, you are ahead of most candidates.

> **Going deeper:** For staff-level inference and architecture interviews—roofline math, Grouped-Query Attention (GQA), Multi-Query Attention (MQA), Multi-head Latent Attention (MLA), Mixture-of-Experts (MoE), quantization, speculative decoding, parallelism, and service-level objective (SLO)-driven serving—continue with [Staff LLM Inference & Architecture](ai-staff-llm-inference.md), which includes an abbreviations glossary. For post-training beyond SFT and RLHF—verifiers, verifiable rewards, best-of-N selection, test-time compute, reasoning distillation, and reward hacking—see [Reasoning, Verifiers & Modern Post-Training](ai-reasoning-post-training.md). For architectures that replace most attention with fixed-size recurrent state, see [SSM & Hybrid Model Architectures](ai-ssm-hybrid-architectures.md).

## Table of Contents
1. [What Is an LLM?](#what-is-an-llm)
2. [Tokenization and BPE Intuition](#tokenization-and-bpe-intuition)
3. [Context Windows and Positional Information](#context-windows-and-positional-information)
4. [Embeddings](#embeddings)
5. [Transformer Architecture](#transformer-architecture)
6. [Decoder-Only vs Encoder-Only vs Encoder-Decoder](#decoder-only-vs-encoder-only-vs-encoder-decoder)
7. [Pretraining and Next-Token Prediction](#pretraining-and-next-token-prediction)
8. [Instruction Tuning (SFT)](#instruction-tuning-sft)
9. [Preference Alignment: RLHF and DPO](#preference-alignment-rlhf-and-dpo)
10. [Inference and Decoding](#inference-and-decoding)
11. [KV Cache, Latency, and Memory](#kv-cache-latency-and-memory)
12. [Prompt Tokens vs Completion Tokens](#prompt-tokens-vs-completion-tokens)
13. [Why Hallucinations Happen](#why-hallucinations-happen)
14. [Practical Limitations](#practical-limitations)
15. [Open vs Closed Model Tradeoffs](#open-vs-closed-model-tradeoffs)
16. [Model Selection](#model-selection)
17. [Quantization and Distillation](#quantization-and-distillation)
18. [Multimodal Basics](#multimodal-basics)
19. [Common Interview Questions](#common-interview-questions)
20. [Quick Revision Checklist](#quick-revision-checklist)
## What Is an LLM?
An LLM is, at heart, autocomplete scaled up: it reads the text so far and predicts what is likely to come next. Trained on enough text, that one mechanism supports question answering, coding, summarization, and translation—but predicting plausible text is not the same as checking facts.

A **large language model** is a neural network trained to model a probability distribution over token sequences. Given preceding tokens, it outputs scores for the next token. "Large" refers to parameters, training data, and compute; it does not imply a database of verified facts.

| Property | Practical meaning |
|---|---|
| **Next-token objective** | Fluency and broad knowledge emerge from predicting text at scale |
| **Parametric knowledge** | Facts live implicitly in weights; retrieval is not automatic |
| **Stateless by default** | Each API call is independent unless the app resends history or stores memory |
| **Probabilistic output** | The same prompt can produce different answers |
| **General-purpose interface** | One model can classify, extract, summarize, translate, and write code |
> **Key distinction:** A base model continues text. An assistant model is further trained to follow instructions and prefer helpful, safe responses.
## Tokenization and BPE Intuition
Models consume **tokens**, not characters or words. A token may be a word, subword, punctuation mark, or byte sequence.

**Byte Pair Encoding (BPE)** intuition:
1. Start with bytes or characters.
2. Repeatedly merge frequent adjacent pairs in a training corpus.
3. Keep a fixed vocabulary of common pieces; rare text splits into smaller pieces.
```text
Illustrative only: "unbelievable" -> ["un", "believ", "able"]
"ChatGPT" may split differently from a common English word.
Exact splits depend on the model's tokenizer.
```

| Interview implication | Why it matters |
|---|---|
| Tokens ≠ words | Pricing, context limits, and truncation are token-based |
| Rare words/code split more | Long identifiers and unusual strings cost more tokens |
| Arithmetic can be awkward | Digit grouping affects place-value patterns |
| Multilingual fertility varies | The same meaning may cost more tokens in some languages |
| Tokenizer is model-specific | Always count with the target model's tokenizer |
```python
# Conceptual usage; use the provider's tokenizer/API for real counts.
def fits(prompt_tokens, completion_tokens, context_window):
    return prompt_tokens + completion_tokens <= context_window
```
## Context Windows and Positional Information
The **context window** is the maximum tokens the model can attend to in one forward pass, typically including instructions, history, retrieved text, and the generated answer.
- It is **working memory, not durable memory**. Information outside it is invisible unless resent or retrieved.
- A larger window does not guarantee uniform use of every position; keep important instructions clear and near the task.
- Truncation strategy matters: dropping the oldest turns can remove constraints; summarize or retrieve instead.
**Positional information:** Self-attention alone is order-agnostic, so position must be injected.

| Method | Idea |
|---|---|
| **Sinusoidal / learned absolute** | Add a position vector to each token embedding |
| **RoPE (Rotary Position Embedding)** | Rotate query/key representations by position; common in modern LLMs |
| **ALiBi (Attention with Linear Biases)** | Bias attention by distance; can help length extrapolation |
## Embeddings
An **embedding** is a dense vector representing meaning. Similar items land near each other in vector space.
- **Token embeddings:** Input lookup vectors; contextual hidden states change with surrounding text.
- **Text embeddings:** One vector for a sentence/document, used for semantic search, clustering, deduplication, and Retrieval-Augmented Generation (RAG).
- **Similarity:** Cosine similarity or dot product; compare vectors from the *same* embedding model.
```text
"refund policy" ──embed──▶ [0.12, -0.44, ...] ─┐
                                               ├─ cosine similarity
"return policy" ──embed──▶ [0.10, -0.41, ...] ─┘   (usually high)
```
Embeddings retrieve candidates; they do not prove factual correctness. Evaluate recall on your own queries.
## Transformer Architecture
A decoder-only Transformer repeats one block: **masked self-attention → feed-forward network**, each wrapped in a residual connection and normalization; token embeddings plus position information feed the stack, and a final projection turns the last hidden state into next-token logits.
```mermaid
flowchart TD
    X["Token embeddings + position"] --> A["Masked multi-head self-attention"]
    A --> R1["Residual + normalization"]
    R1 --> F["Position-wise FFN"]
    F --> R2["Residual + normalization"]
    R2 --> Y["Next block or output projection"]
```

The mechanics—query/key/value attention, `1/√d_k` scaling, multi-head specialization, and why naive attention is quadratic in sequence length—are canonical in [Deep Learning](ai-deep-learning.md) ("Attention Intuition" and "Transformers at a High Level"). This guide keeps only the decoder-specific recap needed for LLM behavior and serving:

- **Causal mask:** each position attends only to earlier tokens, which is what makes next-token training and incremental decoding possible.
- **FFN and residuals:** the feed-forward network is applied per position, expands then contracts the hidden dimension, and carries much of the block's transformation capacity; residual connections preserve gradient flow and let blocks learn refinements.
- **Normalization:** LayerNorm stabilizes activations; pre-norm (normalize before the sublayer) is common in deep LLMs.
- **Position information:** attention alone is order-invariant, so position must be injected (learned embeddings, RoPE, and related schemes). Alternatives to full attention and their serving tradeoffs are in [SSM & Hybrid Model Architectures](ai-ssm-hybrid-architectures.md).
- **Cost:** baseline self-attention compares all token pairs, so compute and memory grow roughly quadratically with context length—the reason KV-cache management and long-context design matter ([KV Cache Management](ai-inference-kv-cache.md)).
## Decoder-Only vs Encoder-Only vs Encoder-Decoder
The same basic Transformer parts can be wired in three ways, and the wiring determines what the model is naturally good at. An encoder reads the whole input at once, a decoder generates text one piece at a time, and an encoder-decoder reads an input and then generates an output from it. Choosing among them is really choosing between understanding, generating, and transforming.

| Architecture | Attention | Strengths | Typical use |
|---|---|---|---|
| **Decoder-only** | Causal (past only) | Open-ended generation, in-context learning | Chat, code, general assistants |
| **Encoder-only** | Bidirectional | Rich representations of full input | Classification, NER, embeddings |
| **Encoder-decoder** | Encoder bidirectional; decoder causal + cross-attention | Input-to-output sequence mapping | Translation, summarization |
**Interview point:** Decoder-only models dominate general chat because one objective scales well and prompting unifies tasks. Encoder models remain efficient when you need representations rather than generation.
## Pretraining and Next-Token Prediction
Before a model can chat, it goes through pretraining: the long, expensive phase where it learns from huge amounts of text by repeatedly guessing what comes next. This is where most of its language ability and general knowledge comes from; the later tuning stages are small by comparison.

Pretraining is **self-supervised**: the label is the next token already present in text.
```text
Input:  The cat sat on the
Target: cat sat on the mat
Loss:   cross-entropy over vocabulary at every position
```
- **Teacher forcing:** During training, feed ground-truth previous tokens in parallel; at inference, feed the model's own outputs.
- **What it learns:** Grammar, facts, code patterns, and some reasoning regularities—without explicit task labels.
- **Data quality matters:** Deduplication, filtering, and mixture affect capability and memorization.
- **Output:** A **base model** that continues distributions; it may answer a question with another question.
## Instruction Tuning (SFT)
A pretrained model continues text; it does not inherently behave like an assistant. Instruction tuning closes that gap by showing it examples of requests paired with the kind of responses a good assistant should give, including format, tone, and refusals. Think of it as onboarding: the base capability is already there, and this step teaches the job's expected behavior.

**Supervised fine-tuning** trains on curated `(instruction, response)` demonstrations, often formatted with a chat template.

| SFT teaches | SFT does not guarantee |
|---|---|
| Follow task format and role | New reliable factual knowledge |
| Produce assistant-style answers | Perfect instruction hierarchy |
| Use tool-call syntax | Robustness to adversarial prompts |
| Refuse unsafe requests | Freedom from hallucination |
Small, high-quality datasets can change behavior substantially; excessive or narrow tuning can cause overfitting or forgetting.

For dataset design, training methods, leakage-safe splits, and evaluation, see [Fine-Tuning](ai-fine-tuning.md); this guide treats SFT as one stage of the model lifecycle.
## Preference Alignment: RLHF and DPO
After instruction tuning, a model can follow directions, but there are many possible "correct" answers—some clearer, safer, or more useful than others. Preference alignment teaches it which responses people actually prefer by comparing alternatives, rather than trying to write a rule for every situation. It is a major reason modern assistants feel helpful instead of merely obedient.

At the lifecycle level, preference optimization sits after (or alongside) SFT and learns from chosen/rejected pairs. **RLHF** (Reinforcement Learning from Human Feedback) trains a reward model on human comparisons and optimizes the policy against it, usually with a KL constraint to a reference model. **DPO** (Direct Preference Optimization) fits chosen/rejected pairs directly, without a separate reward model or RL loop. Implementation steps, data design, and evaluation are canonical in [Fine-Tuning](ai-fine-tuning.md) ("Preference optimization: RLHF and DPO"); what matters for model selection is the limit: preference data shapes judged style and helpfulness, not factual grounding.

| Limitation | What it means |
|---|---|
| **Reward hacking** | A learned reward proxy can be exploited by the policy; the proxy score rises while true quality falls |
| **Over-optimization** | Higher proxy reward can drift from human preference |
| **Preference bias** | The model mirrors annotator and style biases in the pair data |
| **KL trade-off** | Too little drift limits learning; too much can damage pretrained capabilities |
| **Not a truth guarantee** | Preferred is not the same as correct; keep correctness tests and retrieval evidence separate |

**Going further:** For post-training beyond SFT and preference tuning—verifier design, outcome versus process rewards, best-of-N and verifier-guided selection, test-time compute, reasoning distillation, and reward hacking—see [Reasoning, Verifiers & Modern Post-Training](ai-reasoning-post-training.md).
## Inference and Decoding
Inference is the act of using the trained model to generate a response. At each step the model scores every possible next token, and decoding is the rule that picks one; settings such as temperature control how adventurous that choice is. These choices explain why the same prompt can produce a crisp, repeatable answer in one setup and a varied answer in another.

The model outputs **logits** per vocabulary token; softmax converts them to probabilities. Decoding chooses the next token.

| Method | Behavior | Use |
|---|---|---|
| **Greedy** | Pick argmax each step | Fast, repeatable-ish; can be bland/repetitive |
| **Beam search** | Keep top B partial sequences | Structured tasks; less common for open chat |
| **Temperature** | Scale logits before softmax | Lower = sharper; higher = more diverse |
| **Top-k** | Sample from k highest tokens | Caps unlikely tail |
| **Top-p (nucleus)** | Sample from smallest set with cumulative mass ≥ p | Adapts candidate count to distribution |
```json
{
  "temperature": 0.2,
  "top_p": 0.9,
  "max_tokens": 300,
  "stop": ["\n\nSOURCES:"]
}
```
- Temperature `0` is often treated as greedy, but exact determinism can still vary by provider/infrastructure.
- Tune **one** sampling knob at a time; avoid extreme temperature with aggressive top-k/top-p.
- Beam search optimizes sequence likelihood, not factual correctness.
## KV Cache, Latency, and Memory
Generating text one token at a time would be painfully slow if the model re-read the entire conversation for every new token. The key–value (KV) cache saves earlier attention calculations so each step only processes the new token—like keeping a running total instead of re-adding the whole column. The catch is that this saved state occupies graphics processing unit (GPU) memory, which is why long prompts and long answers get expensive to serve.

Autoregressive decoding recomputes attention for each new token. The **KV cache** stores prior keys/values so each step only computes the new token's projections.

| Phase | What happens | Main metric |
|---|---|---|
| **Prefill** | Process prompt tokens, build KV cache | Time to first token (TTFT) |
| **Decode** | Generate one token per step using cache | Time per output token (TPOT) |
- **Benefit:** Avoids recomputing the whole prefix; essential for usable chat latency.
- **Cost:** KV memory grows with batch size, sequence length, layers, and KV dimensions; long prompts/outputs can exhaust GPU memory.
- **Serving levers:** Continuous batching, paged KV memory, prefix caching, shorter prompts, output caps, and smaller/quantized models.
- **Interview nuance:** Prompt tokens affect prefill and KV size; completion tokens drive sequential decode steps.

**Beyond attention:** SSMs and hybrid models replace most attention with a fixed-size recurrent state per layer, so serving memory no longer grows with context the same way; the cost, recall, and state-management tradeoffs are covered in [SSM & Hybrid Model Architectures](ai-ssm-hybrid-architectures.md).
## Prompt Tokens vs Completion Tokens
Every model call has an input side and an output side: the text you send and the text the model generates. They are counted and usually priced separately, and output is slower because it is produced one token at a time rather than processed in a batch. Knowing which side a cost or limit comes from is the first step in controlling an LLM bill or latency problem.

| Type | Contents | Why you care |
|---|---|---|
| **Prompt (input)** | System/instructions, history, context, user query | Billed and processed every call unless cached |
| **Completion (output)** | Generated answer, including tool-call arguments | Often priced differently; generated sequentially |
The context window is shared: `prompt_tokens + completion_tokens ≤ window`. Reserve output budget explicitly; a huge prompt can leave no room to answer.
## Why Hallucinations Happen
**Hallucination** = fluent output not supported by the input or reality.

| Cause | Explanation |
|---|---|
| Objective mismatch | Next-token likelihood rewards plausible text, not verified truth |
| Knowledge gaps/cutoff | Model fills missing facts with likely patterns |
| Weak grounding | No source supplied, retrieval missed, or sources conflict |
| Decoding randomness | Sampling can select a lower-quality tail continuation |
| Instruction pressure | User demands an answer; model rarely defaults to abstention |
| Long-context dilution | Relevant evidence is ignored or misread |
**Mitigations (reduce, not eliminate):** Ground in trusted sources, require citations, allow "I don't know", use tools for calculation/current facts, lower temperature, validate schemas/claims, and evaluate with adversarial cases.
## Practical Limitations
Even when a model is fluent and up to date, it has predictable weak spots that show up in production. The useful interview move is to pair each limitation with a mitigation: do not just say "LLMs make mistakes," say how you would design around the specific failure.

| Limitation | Practical response |
|---|---|
| **Reasoning errors** | Decompose tasks; verify with tools/tests; do not assume chain-of-thought is correct |
| **Arithmetic** | Use a calculator/code execution; ask the model to call it |
| **Stale knowledge** | Retrieve current data; state knowledge cutoff in product |
| **Context limits** | Retrieve, summarize, or chunk; track token budgets |
| **No persistent memory** | Store state explicitly with consent and access controls |
| **Sensitivity to wording** | Version prompts; test paraphrases and regression suites |
| **Bias and inconsistency** | Evaluate across slices; add policy and review for high-stakes uses |
## Open vs Closed Model Tradeoffs
When you build an LLM feature, one early decision is whether to call a hosted model API or run a model in your own environment. That build-versus-buy choice determines who controls the data, who operates the GPUs, and whether costs show up as usage fees or infrastructure.

"Open" often means **open-weight**; training data and full reproducibility may not be available.

| Dimension | Open-weight | Closed API |
|---|---|---|
| Control/customization | High; fine-tune, inspect deployment | Limited to exposed options |
| Privacy | Can run in your environment | Data leaves your boundary unless terms/architecture say otherwise |
| Ops burden | You own GPUs, scaling, upgrades | Provider operates serving |
| Cost shape | Infra + engineering; can suit steady high utilization | Usage-based; low upfront cost |
| Capability | Varies; strong options exist | Often frontier quality, but not guaranteed for your task |
| Compliance/license | Check model license and data obligations | Check retention, residency, and vendor terms |
Choose based on measured task quality and constraints, not ideology.
## Model Selection
Choosing a model is an engineering decision, not a popularity contest: the best choice is the one that meets your quality bar at acceptable latency, cost, and risk. A small evaluation set built from real tasks turns "this model feels better" into a measurement you can defend.

1. **Build a small eval set** from real tasks, including edge cases.
2. **Measure quality first**, then latency, cost, and failure severity.
3. Check context window, structured output/tool support, languages, and modality.
4. Check hosting, privacy, license, region, and vendor lock-in.
5. Prefer the smallest/cheapest model that passes your quality bar; route hard cases to stronger models.
## Quantization and Distillation
Serving a large model is expensive partly because every generated token has to read the model's weights from memory. Quantization reduces the size of those numbers; distillation trains a smaller model to imitate a larger one. Think of quantization as compressing a file and distillation as having an expert train an apprentice—both cut serving cost, with some risk to quality.

| Technique | What it does | Tradeoff |
|---|---|---|
| **Quantization** | Store/compute weights (and sometimes activations/KV) at lower precision, e.g. 8-bit or 4-bit | Less memory/bandwidth; possible quality loss |
| **PTQ** | Quantize after training | Cheap; may need calibration |
| **QAT** | Train with quantization awareness | Better recovery; more expensive |
| **Distillation** | Train a smaller student to match teacher outputs/logits | Smaller/faster model; inherits teacher errors |
They compose: distill to a smaller architecture, then quantize for serving. Always re-run task evals after compression.
## Multimodal Basics
Multimodal models map non-text inputs into representations the language model can use.
```mermaid
flowchart LR
    I["Image/audio"] --> E["Modality encoder"]
    E --> P["Projection/adapter"]
    T["Text tokens"] --> L["Language model"]
    P --> L
    L --> O["Text/tool output"]
```
- Images are commonly split into patches; audio into frames/features; both become token-like vectors.
- Uses: document understanding, chart QA, image captioning, voice interfaces.
- Limits: fine-grained spatial/counting errors, OCR mistakes, resolution/token cost, and the same hallucination risks as text.
## Common Interview Questions
**Q1. Why does next-token prediction produce useful capabilities?**
- At scale, predicting text requires learning syntax, facts, and task regularities.
- It is self-supervised and unifies many tasks into one objective.
- It optimizes plausibility, not truth; that gap explains hallucinations.
**Q2. Why can't an LLM just attend to an infinite context?**
- Naive attention cost grows roughly quadratically with sequence length.
- KV cache and memory grow with context; long-range utilization can degrade.
- Engineering extends context, but budget and evaluation still matter.
**Q3. What does the KV cache trade off?**
- Memory for speed: avoids recomputing prefix K/V during decode.
- Improves decode latency; cache size can limit batch/concurrency.
**Q4. Greedy vs top-p sampling?**
- Greedy picks the max; top-p samples from a high-probability nucleus.
- Greedy suits extraction; sampling suits diverse generation.
- Neither guarantees factuality.
**Q5. SFT vs RLHF/DPO?**
- SFT imitates demonstrations; preference methods optimize relative judgments.
- SFT is simple and stable; preference tuning shapes style/helpfulness/safety.
- Data quality and evals matter more than the acronym.
**Q6. When would you choose open-weight?**
- Data control, customization, predictable high utilization, or offline deployment.
- Accept serving/ops burden and validate license and quality.
**Q7. Does a bigger model always win?**
- No. Task fit, data, decoding, and retrieval can dominate.
- Larger models cost more and may still fail your domain evals.
**Q8. How do you reduce hallucinations in production?**
- Ground with trusted retrieval/tools; require citations and abstention.
- Constrain output; verify claims; monitor failures; use human review for high stakes.
## Quick Revision Checklist
- [ ] Explain an LLM as a token-sequence probability model, not a fact database.
- [ ] Describe BPE merges and why tokens affect cost, arithmetic, and multilingual behavior.
- [ ] State what shares the context window and how position is injected.
- [ ] Distinguish token embeddings from sentence embeddings and name cosine similarity.
- [ ] Explain Q/K/V attention, causal mask, multi-head purpose, FFN, residual, and LayerNorm.
- [ ] Compare decoder-only, encoder-only, and encoder-decoder with masking and use cases.
- [ ] Explain pretraining/teacher forcing, SFT, RLHF reward + KL, and DPO at a high level.
- [ ] Define logits, temperature, top-k, top-p, greedy, beam search, and stop/max tokens.
- [ ] Explain prefill vs decode, TTFT vs TPOT, and KV-cache memory growth.
- [ ] Separate prompt tokens from completion tokens and reserve output budget.
- [ ] Give at least four hallucination causes and mitigations that reduce—not eliminate—them.
- [ ] Discuss open-weight vs closed API across control, privacy, ops, cost, and license.
- [ ] Select a model using task evals, then latency/cost/context/compliance constraints.
- [ ] Explain quantization (PTQ/QAT) and distillation tradeoffs.
- [ ] Sketch a multimodal encoder → projection → LLM pipeline and its failure modes.
