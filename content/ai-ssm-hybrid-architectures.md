# SSM & Hybrid Model Architectures

Most LLM serving assumes attention: each layer stores per-token keys and values, and that cache grows with context. State-space models (SSMs) and other linear recurrent architectures replace the growing cache with a fixed-size state per layer, and hybrid models keep a few attention layers for the exact recall that a compressed state handles poorly. This chapter compares the families through the questions that matter in practice: state size, recurrence and prefill behavior, retrieval and copying, training and serving kernels, memory, and task evaluation. It is an advanced, role-specific topic: the goal is to reason about tradeoffs and evidence, not to declare a winner or claim that linear recurrence replaces attention.

> **Who this is for.** Model-research and Applied Scientist roles that weigh architectures; inference/platform engineers who serve recurrent or hybrid models; senior/staff candidates who need to challenge architecture claims. Most application engineers need conceptual literacy only. **Prerequisites:** [Deep Learning](ai-deep-learning.md) (RNNs, attention, optimizer and GPU-memory basics), [LLM Fundamentals](ai-llm-fundamentals.md) (attention and KV cache), [KV Cache Management](ai-inference-kv-cache.md), and [Napkin Math](ai-inference-napkin-math.md). **Reading time:** about 35–45 minutes.

**Scope and non-goals.** This chapter compares attention, linear recurrence, and hybrids on mechanics and evidence. It is not a survey of every linear-attention variant, not a product recommendation, and not a substitute for running your own evaluation. It explicitly rejects three claims: that "linear" means proportionally faster wall-clock at every context and batch; that fixed-size state means serving state is free; and that recurrence alone solves state tracking. Dated methods and model reports are attributed to primary sources; all numeric examples are explicitly labeled illustrations, not measurements of a specific released model.

## Table of Contents

1. [Learning Contract and Non-Goals](#learning-contract-and-non-goals)
2. [Mental Model: Per-Token Memory Versus a Fixed Summary](#mental-model-per-token-memory-versus-a-fixed-summary)
3. [Attention and Recurrence: Mechanics and Cost Shapes](#attention-and-recurrence-mechanics-and-cost-shapes)
4. [Hybrid Designs in Practice](#hybrid-designs-in-practice)
5. [Worked Example: Serving State for a Hybrid Model](#worked-example-serving-state-for-a-hybrid-model)
6. [Retrieval, Copying, and State Tracking: What the Evidence Shows](#retrieval-copying-and-state-tracking-what-the-evidence-shows)
7. [Training and Serving Kernel Implications](#training-and-serving-kernel-implications)
8. [Security, Privacy, Reliability, and Cost Tradeoffs](#security-privacy-reliability-and-cost-tradeoffs)
9. [Changed-Constraint Exercises and a Negative Result](#changed-constraint-exercises-and-a-negative-result)
10. [Spoken Answer, Follow-Ups, and Red Flags](#spoken-answer-follow-ups-and-red-flags)
11. [Sources and Further Reading](#sources-and-further-reading)

## Learning Contract and Non-Goals

**Measurable outcomes.** After this chapter you should be able to:

- Explain how an attention layer's serving state differs from a recurrent layer's state, and what each can and cannot represent.
- Write the cost shape of attention and linear recurrence for training/prefill and decode, and explain why linear FLOP scaling does not imply linear wall-clock speedup.
- Compare hybrid designs by attention fraction, placement, and sharing, and describe what representative public models report (with dates and caveats).
- Compute KV and recurrent-state memory for a stated hybrid configuration, find the crossover context, and explain how prefix reuse, eviction, and branching semantics differ.
- Evaluate architecture claims with copying and associative-recall tasks, state-tracking tasks, long-context suites, and compute-matched training and serving measurements.
- Recommend a sensible architecture or fallback for a stated task—exact copying, very long context, state tracking, low-latency serving—and say what evidence would change your mind.

**Non-goals.** No "attention is obsolete" or "SSM is linear so it is always cheaper"; no full taxonomy of linear-attention and gated-convolution variants; no claim that fixed state means the model has no memory; no claims from an abstract or benchmark as universal truth. Where a paper reports a speed or quality result, treat it as paper-reported for that setup until reproduced at your scale.

**Role lens.**

- *Applied Scientist / model research:* design compute-matched ablations, choose task suites that separate recall from perplexity, and state limits honestly.
- *Inference/platform:* understand the two state types, how prefix caching and state rollback differ, and how kernels and quantization interact with recurrent state.
- *Application/product:* recognize when an architecture claim changes context, latency, memory, or exact-copying behavior; ask for measured evidence on your task rather than headline comparisons.

## Mental Model: Per-Token Memory Versus a Fixed Summary

Attention keeps a **per-token memory**. Every layer stores keys and values for every past token, and each new query retrieves by content—dot-product similarity over those stored tokens. The memory is exact and addressable, but its size grows with context, and reading it costs bandwidth at every decode step.

A linear recurrent layer keeps a **fixed-size state**. At each position it updates an internal state vector and emits an output from that state. The state summarizes the prefix in a learned, lossy way. It does not grow with context and cannot be indexed by content: anything the model needs later must survive the bottleneck, updated by learned dynamics. That makes the state compact and constant-cost, but it also bounds exact recall.

| Property | Attention layer | Linear recurrent / SSM layer |
|---|---|---|
| Serving state | KV per token per sequence; grows with context | Fixed state per layer per sequence; independent of context length (size set by configuration) |
| Access pattern | Content-based lookup over past tokens via queries and keys | Readout from a compressed state; no per-token addressing |
| Per-token decode work | Reads growing KV from memory; cost grows with context | Reads and updates a fixed state; cost grows with state size, not context |
| Training and prefill | Parallel over positions; attention work grows quadratically in sequence length | Sequential recurrence; parallel scan, convolution, or chunked algorithms give linear or near-linear sequence-mixing work |
| Exact copying and retrieval | Strong in principle: any past token can be attended and copied | Bounded by state capacity; known weak spot on exact copying and associative recall |
| State management | Paged KV blocks, prefix sharing, eviction, quantization, offload | Per-sequence state summary; branching and rollback need saved state copies or replay |
| Kernel ecosystem | Mature: FlashAttention-style kernels, paged attention, GQA/MQA/MLA | Scan, convolution, and chunked kernels; efficient but different shapes; hybrids run both |

Hybrids are the pragmatic middle: most layers recurrent, a few attention layers. They do not create a new magical property; they allocate a budget of exact, content-addressable memory to the layers that need it and a fixed-state budget to the rest.

```mermaid
flowchart LR
    T["Token stream"] --> A["Attention layers: per-token KV memory"] --> X["Exact recall, copying, in-context lookup"]
    T --> R["Recurrent layers: fixed-size state"] --> S["Compressed summary and long-range mixing"]
    X --> O["Next-token prediction"]
    S --> O
    A -.->|grows with context| K["Serving memory and bandwidth"]
    R -.->|fixed per sequence| K
```

**The questions to ask first.** Does the task require exact access to arbitrary earlier tokens—copying long identifiers, extracting a field from a long document, tracking locations, following precise references—or mostly broad integration and summarization? What context lengths, concurrency, and latency targets matter? What training and evaluation evidence exists at the target scale, and what is the fallback if the state drops something? The answers determine whether attention layers, retrieval, or a hybrid are worth their cost.

## Attention and Recurrence: Mechanics and Cost Shapes

**Attention, briefly.** Causal self-attention computes queries, keys, and values per token; scores are `Q·Kᵀ / √d_head`, normalized with softmax, and used to weight values. For grouped-query attention (GQA) with `H_kv` KV heads, head dimension `d_head`, and `b` bytes per element, KV bytes per token per layer are `2 × H_kv × d_head × b`; aggregate KV grows with active context length. Training and prefill do `O(S²)` score and value work per layer (causal masking roughly halves the arithmetic, though kernels may execute masked tiles), while decode reads growing KV per token. Attention is exact content-addressable memory in principle; long-context use is still uneven—position matters ("Lost in the Middle," Liu et al., 2023), and models that pass a simple needle-in-a-haystack test can degrade sharply on harder tasks at the same claimed context length (RULER, Hsieh et al., 2024). The [KV Cache Management](ai-inference-kv-cache.md) chapter owns the paging, prefix-caching, and eviction mechanics; here the relevant fact is that attention's serving state is per-token and grows.

**Linear recurrence, briefly.** A continuous-time linear state-space model is `x'(t) = Ax(t) + Bu(t)`, `y(t) = Cx(t) + Du(t)`. A discrete layer updates a state at each position:

`h_t = Ā h_{t−1} + B̄ x_t`, `y_t = C h_t + D x_t`

where `h_t` is the state, `x_t` the input at position `t`, and `y_t` the output. Structured choices of `A` and stable discretizations (S4; Gu et al., 2021) made these layers trainable and competitive on long-range tasks. **Selective** SSMs such as Mamba (Gu and Dao, 2023) make the transition and input/output parameters functions of the current token, so the model can selectively propagate or forget information; that input dependence rules out a single fixed convolution, so Mamba uses a hardware-aware parallel scan. Mamba-2 (Dao and Gu, 2024) develops a structured state-space duality with attention and chunked algorithms that use matrix multiplies; RetNet, RWKV, and Griffin explore related gated-linear-recurrence and retention mechanisms (Sun et al., 2023; Peng et al., 2023; De et al., 2024).

**What "linear" means—and does not mean.**

- The sequence-mixing term is linear in sequence length `S` (some scans add a log factor; chunked algorithms use blocks). Attention's mixing term is quadratic in `S`.
- Projections and MLPs are already linear in `S` for both families. At short sequences, the quadratic term is a small fraction of total prefill FLOPs, so replacing attention with recurrence saves little arithmetic.
- "Linear cost" usually counts FLOPs or ideal work, not wall-clock. Wall-clock depends on kernel efficiency, tensor-core utilization, state size, batch size, memory bandwidth, and how much of the sequence is attention versus recurrence. A hybrid with attention layers is not fully linear in sequence length.
- Fixed state is not free state. Each active sequence needs its state per recurrent layer resident in memory, read and updated every decode step. State size is a configuration choice: larger inner dimensions and state dimensions improve capacity but raise memory and per-token work.

| Cost term | Attention layer | Recurrent / SSM layer |
|---|---|---|
| Sequence-mixing FLOPs | `O(S² × d)` per layer | `O(S × d_inner × d_state)` per layer, or near-linear via scan/chunking |
| Training and prefill parallelism | Parallel over positions; FlashAttention-style tiling | Parallel scan, convolution, or chunked blocks; sequential recurrence at decode |
| Decode per token | Reads KV for all past tokens; grows with `S` | Reads/updates fixed state; independent of `S` |
| State memory per sequence | `O(S)` KV per layer | `O(1)` in `S`; fixed by `d_inner × d_state` and precision |
| Exact per-token recall | Content-addressable over context | Only through the learned state bottleneck |
| Kernel maturity | High; many optimized kernels and serving features | Growing; scan/chunk kernels, state layouts, and engine support vary |

## Hybrid Designs in Practice

Public designs span pure recurrence to hybrids with a small attention fraction. The table summarizes representative, dated reports; treat every number as paper-reported for the authors' setup.

| Design (date) | Structure | What the authors report | What it illustrates |
|---|---|---|---|
| **S4** (2021), **S5** (2022) | Structured SSM layers; S5 uses a multi-input, multi-output SSM with parallel scan | S4: state-of-the-art on Long Range Arena and generation 60× faster in their setup; S5: 87.4% average on LRA and 98.5% on Path-X | Recurrence can model long sequences, but these were not yet general LLM recipes |
| **RWKV** (2023), **RetNet** (2023) | Linear-attention/recurrence mechanisms with parallelizable training and constant-size inference state | RWKV scaled to 14B parameters and performed on par with similarly sized Transformers in their results; RetNet reports parallel, recurrent, and chunkwise forms | The "train parallel, infer recurrent" design pattern and its early LLM ambitions |
| **Mamba** (2023), **Mamba-2** (2024) | Selective SSM with no attention or MLP blocks; Mamba-2 adds structured state-space duality and chunked algorithms | Mamba: 5× higher throughput than Transformers in their setup and linear sequence scaling; Mamba-2: core layer 2–8× faster in their report | Pure recurrence can match Transformers at small/medium scale on many evaluations, with different cost shapes |
| **Mamba-2-Hybrid** (Waleffe et al., 2024) | 43% Mamba-2, 7% attention, 50% MLP layers; 8B models trained on up to 3.5T tokens | Exceeded the 8B Transformer on all 12 standard tasks evaluated (+2.65 points average), predicted up to 8× faster generation; matched or exceeded on average across 23 long-context tasks; pure Mamba/Mamba-2 lagged on copying, 5-shot MMLU, Phonebook, and long-context reasoning | A small attention fraction can recover recall-heavy weaknesses while keeping most layers recurrent |
| **Jamba** (AI21 Labs, 2024) | Interleaved Transformer and Mamba blocks with Mixture-of-Experts layers | Fits in a single 80 GB GPU; strong long-context results up to 256K tokens in their report | Hybrids can mix recurrence, attention, and sparse capacity in one model |
| **Zamba** (2024), **Hymba** (2024) | Zamba: Mamba backbone with a single shared attention module (7B, 1T tokens); Hymba: parallel attention and SSM heads with meta tokens | Zamba reports faster inference and less long-sequence memory than comparable Transformers; Hymba reports a much smaller cache and higher throughput than a comparable small Transformer | Attention can be shared, sparsified, or parallelized rather than repeated uniformly |
| **Griffin** (De et al., 2024) | Gated linear recurrences mixed with local attention | Griffin matched Llama-2 while trained on over 6× fewer tokens in their report; lower inference latency and higher throughput | Gated recurrence plus local attention is a competitive hybrid recipe, with sharding considerations for training |

**Design axes.**

- **Attention fraction and placement.** Moving from 0% to 100% attention trades exact recall and serving state for recurrence. Waleffe et al.'s 43% Mamba-2 / 7% attention / 50% MLP mix is one studied point; Jamba interleaves blocks; Zamba shares one attention module across the stack; Hymba runs attention and SSM heads in parallel. The ratio is an empirical tuning knob, evaluated at the target scale; a small-scale ablation does not automatically transfer.
- **What the attention layers are for.** In hybrids, attention layers are usually the exact-recall/retrieval path, while recurrent layers carry long-range integration and the bulk of the compute. If a task needs copying or precise in-context lookup, the fraction and placement of attention layers matter more than average perplexity.
- **Experts and conditional capacity.** Jamba combines hybrids with MoE; MoE changes active parameters and serving layout, which interacts with state memory. Do not attribute an MoE result to recurrence alone.
- **Scale and data.** The reported hybrids are mostly 7–14B-class models trained on 1–3.5T tokens; frontier-scale behavior may differ. Compare at matched compute, data, and tokenizer when making claims.

For training sharding, activation memory, and checkpointing of hybrid models, see [Pretraining, Scaling & Distributed Training](ai-pretraining-distributed-training.md); for attention basics see [LLM Fundamentals](ai-llm-fundamentals.md) and [Deep Learning](ai-deep-learning.md).

## Worked Example: Serving State for a Hybrid Model

**Assumptions (illustrative, synthetic; not a specific released model).** A 32-layer stack with 4 attention layers and 28 recurrent layers—one possible 1:7 attention ratio. Hidden size 4,096 (roughly a 4B-class model; parameter count is not the point). Attention layers use grouped-query attention with 8 KV heads, head dimension 128, BF16 KV: `2 × 8 × 128 × 2 = 4,096 B = 4 KiB` per token per attention layer, so 4 attention layers need **16 KiB per token**. A same-width, all-attention variant with 32 layers needs `32 × 4 KiB = 128 KiB per token`. Each recurrent layer is assumed to have inner dimension 8,192 and state dimension 16 per channel in BF16: `8,192 × 16 × 2 = 262,144 B = 256 KiB` per layer per sequence; 28 layers give **7 MiB per sequence**, independent of context (small convolution and bookkeeping buffers are ignored). Context lengths 1K, 8K, 32K, and 128K; one sequence; KV and state in MiB (1 MiB = 1,048,576 B); state is per active sequence and multiplies by batch size. These are accounting assumptions, not measured capacities.

| Context `S` | Hybrid attention KV | Recurrent state | Hybrid total | All-attention KV | Hybrid reduction |
|---|---|---|---|---|---|
| 1,024 | 16 MiB | 7 MiB | 23 MiB | 128 MiB | 5.6× |
| 8,192 | 128 MiB | 7 MiB | 135 MiB | 1,024 MiB | 7.6× |
| 32,768 | 512 MiB | 7 MiB | 519 MiB | 4,096 MiB | 7.9× |
| 131,072 | 2,048 MiB | 7 MiB | 2,055 MiB | 16,384 MiB | 8.0× |

At 32K context, the hybrid's attention KV is 512 MiB and its recurrent state is 7 MiB; the all-attention model needs 4 GiB of KV for the same sequence—about 8× more. The crossover is at `7 MiB / 16 KiB = 448 tokens`: past a few hundred tokens, growing KV dominates the hybrid's state. At very short contexts, the fixed state can be larger than the attention KV, and the all-attention model is already within ~6×; the state does not vanish, it is amortized.

**Decode read volume per step (illustrative).** At 32K context, every decode token at each attention layer reads that layer's KV: 512 MiB for the hybrid's 4 attention layers, plus about 7 MiB of recurrent state, versus 4 GiB for a 32-layer attention model with the same layout. The BF16 weights of a 4B model are about 8 GB and are read once per forward pass (approximately shared across sequences in a batch); the KV reads multiply by the number of active sequences. At batch 32, the hybrid reads `32 × 512 MiB ≈ 16 GiB` of attention KV plus `32 × 7 MiB ≈ 224 MiB` of state, while the all-attention model reads `32 × 4 GiB = 128 GiB` of KV for the same batch. This is why long-context decode is memory-bandwidth-bound and why hybrids can help capacity and throughput at long context—but at short context or small batch, the weight read dominates and the difference narrows. The roofline and batch arithmetic belong to [Napkin Math](ai-inference-napkin-math.md); this chapter is about the state terms.

**Training/prefill work per sequence (ideal causal arithmetic; illustrative).** For an attention layer at sequence length `S`, causal score and value work is approximately `4 × (S² / 2) × q_heads × d_head` FLOPs with `q_heads = 32`, `d_head = 128`—about `8.8 TFLOPs` per attention layer at 32K, so 4 layers need ~35 TFLOPs. Recurrent scan/update work is roughly `2 × S × d_inner × d_state` MACs per layer (state update plus readout), about `0.48 TFLOPs` across 28 layers at 32K (two FLOPs per MAC). The linear per-token terms—projections, MLPs, and output—are approximated by `2ND` with `N ≈ 4B`; the all-attention comparison holds width fixed, uses 32 attention layers, and applies the same `2ND` approximation (which understates an all-attention model with more parameters).

| Context `S` | 4 attention layers' score+value | 28 recurrent layers' scan | Linear term `2ND` (4B) | 32 attention layers' score+value | All-attention total vs hybrid total |
|---|---|---|---|---|---|
| 4,096 | 0.55 TFLOPs | 0.06 TFLOPs | 32.8 TFLOPs | 4.4 TFLOPs | ~37.2 vs ~33.4 TFLOPs |
| 32,768 | 35.2 TFLOPs | 0.48 TFLOPs | 262 TFLOPs | 281 TFLOPs | ~543 vs ~298 TFLOPs |
| 131,072 | 563 TFLOPs | 1.9 TFLOPs | 1,048 TFLOPs | 4,504 TFLOPs | ~5,552 vs ~1,613 TFLOPs |

Read the shape, not the decimal places. At 4K, attention's quadratic term is a small share of prefill work for either architecture, and the hybrid is only modestly cheaper in ideal FLOPs. At 32K, the hybrid's 4 attention layers are about 13% of its linear term; at 128K, the quadratic term grows 16× while linear work grows 4×, so even a hybrid with only 4 attention layers sees attention rise from about 13% of its linear term at 32K to about 54% at 128K—and an all-attention model's score+value work exceeds its linear term. The hybrid reduces ideal FLOPs by about 3.4× at 128K in this illustration (not 32×), and wall-clock speedup can be smaller or larger depending on kernel efficiency, state layout, batch, and hardware. "Linear" describes the recurrent layers' sequence-mixing work, not the whole hybrid.

**Serving-state semantics that genuinely differ from KV.** For attention layers, the paged KV, prefix-cache, eviction, and quantization machinery in [KV Cache Management](ai-inference-kv-cache.md) still applies. For recurrent layers, the state is a single summary per sequence: it has no per-token blocks to page, evict, or index. Reusing a shared prefix across requests requires storing recurrent state at block boundaries and copying or restoring it; branching a conversation or editing mid-prompt requires replay from a saved state (or recomputation); rolling back a speculative draft requires state versions; offloading a sequence's state means moving one large object rather than blocks. Engines must manage both state types with different lifetime and sharing rules; verify a serving engine's actual behavior for hybrid models in its pinned version rather than assuming it works like KV. [Inference Engine Surgery](ai-inference-engine-surgery.md) covers block managers and engine internals.

## Retrieval, Copying, and State Tracking: What the Evidence Shows

Perplexity and average benchmark scores do not separate exact recall from broad modeling. The informative evidence is on tasks that require a specific earlier token or a tracked state.

**Associative recall and copying.** Zoology (Arora et al., 2023) pretrained a suite of 17 attention and gated-convolution models and found that state-of-the-art gated-convolution models still underperformed attention by up to 2.1 perplexity points on the Pile; 82% of the gap was explained by associative recall—recovering information mentioned earlier in context. On that task, a 70M-parameter attention model outperformed a 1.4B-parameter gated-convolution model, and convolution-attention hybrids with input-dependent sparse attention closed 97.4% of the gap in their study. "Repeat After Me" (Jelassi et al., 2024) analyzes generalized state-space models with a fixed-size latent state: a two-layer transformer can copy strings of exponential length, while fixed-state models are fundamentally limited by their state; empirically, Transformers dramatically outperform state-space models at copying and retrieving from context. Waleffe et al. (2024) found at 8B scale that pure Mamba and Mamba-2 lagged Transformers on copying-heavy and in-context-learning tasks—5-shot MMLU, Phonebook—and long-context reasoning, while the Mamba-2-Hybrid exceeded the Transformer on their 12 standard tasks and closely matched or exceeded it on 23 long-context tasks. These are paper-reported results from different suites, not a single universal score, but they point the same way: fixed state is a lossy channel for exact recall.

**State tracking and expressivity.** "The Illusion of State in State-Space Models" (Merrill, Petty, and Sabharwal, 2024) argues that SSMs cannot express computation outside the complexity class TC⁰, much like Transformers; they cannot solve simple state-tracking problems such as permutation composition, and the authors report experiments showing Mamba-style SSMs struggle with state tracking. The recurrence is real, but a fixed-size state updated by learned dynamics does not by itself grant the tracking power an RNN's state might suggest. This is a theoretical limit under the paper's assumptions and small-scale experiments, not proof that no recurrent architecture can ever do better; it does mean "recurrent formulation" is not an argument for state-tracking ability.

**Long-context evaluation.** RULER (Hsieh et al., 2024) evaluated 17 long-context models on 13 tasks and found that nearly all degraded substantially as context length increased; many that achieved near-perfect accuracy on the vanilla needle-in-a-haystack test were much weaker at 32K on harder retrieval, multi-hop tracing, and aggregation tasks. "Lost in the Middle" (Liu et al., 2023) showed accuracy varies with where relevant information sits in the context, even for long-context models. Architecture claims need task suites that vary position, number of needles, and reasoning depth—not just a single retrieval probe or perplexity.

| Claim | What the evidence supports | Caveat |
|---|---|---|
| Pure SSMs match Transformers on language modeling | Many reports show competitive perplexity and downstream scores at small/medium scale | Copying, associative recall, few-shot in-context learning, and some long-context reasoning lag in the studies above |
| Hybrids recover the recall gap cheaply | Zoology hybrids close most of the associative-recall gap; Waleffe et al.'s hybrid beats the Transformer on 12 tasks and matches long-context suites | Ratios, placement, and scale are tuned; results at 8B and ≤3.5T tokens do not guarantee frontier behavior |
| Attention's quadratic cost dominates long context | Asymptotically true for score/value work, and it dominates at very long `S` | At 4K–8K, linear per-token work dominates ideal FLOPs; kernel efficiency, memory, and batch also bind |
| Recurrence solves state tracking | The recurrent formulation is real, but fixed-state SSMs remain limited in the analyses above | Theoretical assumptions matter; evaluate the specific task rather than trusting architectural labels |
| "Linear" means faster in production | Ideal FLOPs and state memory are lower at long context | Wall-clock depends on kernels, batch, state size, hardware, and how many attention layers remain |

**Baselines and metrics.** Compare against more than one baseline: a full-attention model at matched compute/data, a pure recurrent model, and—where relevant—a retrieval-augmented or tool-assisted system, plus the production attention engine with its tuned kernels for serving. Report quality (task accuracy with slices and uncertainty), state and KV memory, prefill and decode speed, throughput, and failure behavior. A hybrid that only beats a weak pure-SSM baseline says little; a pure SSM that only wins on perplexity says little about recall.

**What a fair evaluation looks like.** State what is matched—training FLOPs, training tokens, parameter count, or serving batch and context—and hold the tokenizer, data, and training recipe as constant as practical. Run multiple scales and seeds when making comparative claims. Include: exact copying of long random strings or identifiers; associative recall over long contexts; multi-hop tracing and aggregation; in-context learning (few-shot tasks); long-context QA at several lengths and positions; state-tracking tasks (entity tracking, permutation composition); and standard downstream language tasks. Then measure serving: prefill time to first token, decode time per output token, throughput, memory high-water mark, and behavior under prefix sharing and batching at the target context. Report the kernel and engine versions. For evaluation statistics, see [Evaluation](ai-evaluation.md).

## Training and Serving Kernel Implications

**Training.** Attention training commonly uses FlashAttention-style IO-aware kernels (Dao et al., 2022; FlashAttention-2, Dao, 2023), which tile the computation to avoid materializing the full attention matrix; tensor cores and causal masking shape memory and FLOPs. Recurrent families use different kernels: FFT convolution for time-invariant structured SSMs (S4), parallel scans (S5, Mamba), and chunked block-matrix algorithms (Mamba-2's state-space duality; RetNet's chunkwise form). Selective SSMs cannot use a single fixed convolution, so the scan is fused and hardware-aware. A hybrid trains both paths per layer, so throughput is not a simple average of pure-attention and pure-recurrent numbers; activation memory, state materialization, and recomputation policies differ. For model-parallel training—FSDP/ZeRO, TP/PP, sequence/context parallelism, and activation-memory accounting—see [Pretraining, Scaling & Distributed Training](ai-pretraining-distributed-training.md); for attention and RNN basics see [Deep Learning](ai-deep-learning.md).

**Serving.** Attention serving is built around paged KV, prefix caching, chunked prefill, continuous batching, and KV quantization; see [KV Cache Management](ai-inference-kv-cache.md) and [Inference Engine Surgery](ai-inference-engine-surgery.md). Recurrent serving is built around per-sequence state: prefill can use chunked/parallel scan work, while decode applies one recurrence step per token; state lives in device memory (or offloaded), and state precision affects long-horizon behavior. Attention and recurrent layers can use different kernels and scheduling constraints in the same model. Practical consequences:

- **Prefill** for the recurrent layers is linear work but may still be implemented as chunked scans; prefill for the attention layers retains quadratic work and, at extreme lengths, dominates. Profile both.
- **Decode** reads and updates state per active sequence; attention layers in a hybrid still read their KV. Long-context decode savings are real only when attention KV is a large share of bytes read—see the roofline in [Napkin Math](ai-inference-napkin-math.md).
- **Prefix reuse and branching** require state checkpointing/copying for recurrent layers, while attention layers can use paged prefix caches. Sharing logic must bind tenant, model, tokenizer, and layout versions.
- **Speculative decoding and tree search** interact awkwardly with recurrent state: verifying a draft may require maintaining or rolling back state for multiple candidate continuations, whereas attention KV can often be truncated and reused with less machinery. This is a design and verification burden for an engine, not an impossibility; test it.
- **Quantization** of KV and weights applies to both families; quantizing recurrent state is a separate decision with long-horizon stability risk. Measure on long prompts and exact-copying tasks, not only short generations.
- **Engine support** for hybrid and Mamba-family models, state caching, and prefix features has been evolving; capabilities and layouts vary by engine and version. Verify with the pinned version, read the state-management code path, and run load tests at the target context and batch.

## Security, Privacy, Reliability, and Cost Tradeoffs

**State isolation and leakage.** Every request's recurrent state and attention KV are derived from its prompt and history; they must never be visible to another request. A state-reuse or prefix-sharing bug can leak one user's context into another's output; this is high severity. Bind cache/state keys to tenant, model revision, tokenizer, and layout; copy-on-write for shared prefixes; test isolation and prefix sharing adversarially. Attention KV already has this risk class (see [KV Cache Management](ai-inference-kv-cache.md)); recurrent state adds different lifetime and sharing paths, so re-check it.

**Deletion and retention.** Attention KV can be evicted per token and freed with the sequence; a recurrent state is a compressed summary with no per-token handles, so you cannot selectively remove a token's influence from an active state. Deleting a conversation or user record from logs and durable storage is a separate, already-hard problem; do not assume the state is easier to sanitize. State dumps or debug logs are sensitive data: protect, minimize, and set retention. Models can memorize training data; checkpoints and state should be treated as sensitive assets. See [Safety, Privacy, and Reliability](ai-safety.md).

**Reliability.** Two state types mean two state managers, two allocators, and more ways for a scheduler to go wrong. Failure modes include OOM from long-context attention KV or large state × batch, corrupted or stale states after migration or restart, state/prefix mismatch after a rolling upgrade, and batch starvation when one long-context sequence holds disproportionate KV. Recovery usually means dropping in-flight sequences and re-prefilling; there is no general "resume a decode" across failures without durable state. Keep state ownership per request, validate versions, and canary any state-sharing or offload feature.

**Cost.** The savings are real at long context and high concurrency, but conditional: at short context the attention quadratic term is small, at small batch weight reads dominate, and recurrent kernels may achieve lower hardware utilization than mature attention kernels. Total cost includes training FLOPs/memory, serving memory/bandwidth, kernel availability, engineering complexity, and evaluation. Compare end-to-end quality and cost at your actual context and concurrency; do not choose an architecture from a single headline ratio. For capacity and cost modeling, see [Napkin Math](ai-inference-napkin-math.md) and [Cluster and Fleet Engineering](ai-inference-cluster-fleet.md).

## Changed-Constraint Exercises and a Negative Result

**Negative result: a fixed-size state is not equivalent to attention for exact recall.** The clearest evidence is not a single benchmark but a convergence of results. "Repeat After Me" (Jelassi et al., 2024) proves a length/copying limitation for generalized state-space models with fixed state while a two-layer transformer can copy strings of exponential length, and reports that pretrained Transformers dramatically outperform SSMs at copying and retrieval. Zoology (Arora et al., 2023) found a 70M attention model beating a 1.4B gated-convolution model on associative recall and traced most of a perplexity gap to that ability. Waleffe et al. (2024) found pure Mamba/Mamba-2 lagging on copying-heavy tasks and few-shot in-context learning at 8B, while a hybrid recovered competitive performance. Meanwhile, "The Illusion of State" (Merrill, Petty, and Sabharwal, 2024) shows that recurrence alone does not free SSMs from TC⁰ state-tracking limits. The negative result for the "replace attention entirely with linear recurrence" plan is therefore specific and repeatable: you lose exact-recall capacity and state-tracking expressivity that attention or a hybrid may provide; "linear" was a cost claim, not a capability equivalence. The caveat cuts both ways—hybrids retain some attention cost, and pure attention still has quadratic serving state—so the defensible conclusion is "match architecture to task evidence and cost," not "one family wins."

**Exercises.** Each changes one constraint; practice the accounting and the evaluation decision.

1. **You must copy 64-character identifiers exactly from a 100K-token prompt at 99.9% accuracy.** Pure recurrent, hybrid, or something else? *Hint:* exact copying/retrieval is the documented weak spot of fixed-state recurrence. Keep enough attention layers to attend to the source, or add retrieval/tool lookup and verification; test exact-copy accuracy at 100K, not only perplexity or a single needle probe. Report the failure slice.
2. **Context is 4K and latency matters; batch is small.** How much does a hybrid's linear advantage buy? *Hint:* in the worked example, attention score/value work at 4K is ~4.4 TFLOPs for all-attention versus ~32.8 TFLOPs of linear work—about 13% of the total—so kernel efficiency, state reads, weight reads, and scheduling dominate. Measure prefill and decode before choosing; a mature attention kernel may win at this shape.
3. **128K context, batch 16, limited HBM.** Estimate state and KV for the illustrative hybrid and all-attention variant. *Hint:* per sequence, hybrid ~2,055 MiB versus ~16 GiB all-attention; batch 16 multiplies both (`~32 GiB` versus `~256 GiB`), and attention layers still grow quadratically in prefill FLOPs. Consider more attention layers' cost, context/sequence parallelism for training, chunked prefill, prefix sharing, and KV/state precision; check the engine's actual capacity report.
4. **A long shared system prompt is reused across thousands of turns and branches.** How does prefix reuse differ? *Hint:* attention layers can share paged KV blocks; recurrent layers need a saved state at the prefix boundary, copied for branches, with replay from the nearest checkpoint after edits. Measure the cost of state copies/replay versus re-prefill, and verify tenant/layout binding.
5. **The task requires entity tracking across a long narrative and permutation-like state updates.** Will a pure SSM help because it is recurrent? *Hint:* not automatically—see "The Illusion of State"; recurrence does not by itself escape fixed-state limits. Evaluate on state-tracking tasks; consider attention, tools, explicit scratchpads, or hybrids; do not infer from architecture labels.
6. **You have one week to choose an architecture for a new product.** What evidence do you demand? *Hint:* compute-matched runs at your scale and data; copying/associative-recall, state-tracking, long-context, and standard task suites; serving TTFT/TPOT/throughput/memory at target context and concurrency; kernel/engine version; seeds and uncertainty; failure slices and fallback plan. Reject claims based only on perplexity, a single NIAH score, or a headline "linear" multiplier.

## Spoken Answer, Follow-Ups, and Red Flags

**Concise spoken answer (~90 seconds).** "Attention keeps per-token KV, so serving state grows with context; a linear recurrent or SSM layer keeps a fixed-size state per layer per sequence and updates it token by token, so its sequence-mixing compute is linear rather than quadratic. But that state is a compressed summary, not content-addressable memory, and the evidence shows the tradeoff: pure SSMs can be competitive on perplexity and many tasks, while Transformers outperform them on copying and associative recall—a 70M attention model beat a 1.4B gated-convolution model on associative recall in Zoology, and at 8B pure Mamba/Mamba-2 lagged on copying, five-shot MMLU, and long-context reasoning in Waleffe et al., while their Mamba-2-Hybrid—43% Mamba-2, 7% attention, 50% MLP—exceeded the 8B Transformer on 12 standard tasks and matched or exceeded on 23 long-context tasks. So hybrids keep a few attention layers for exact recall and use recurrence for the rest. I would compute state and KV at the target context: in an illustrative 4-attention/28-recurrent 32-layer config, 32K context is roughly 512 MiB of attention KV plus 7 MiB of state instead of 4 GiB of KV. But at 4K the quadratic attention term is a small share of prefill FLOPs, and wall-clock depends on kernels, batch, and state size, so 'linear' is not automatically faster. I would evaluate with copying, associative recall, state tracking, and long-context tasks at matched compute, then measure serving TTFT, TPOT, memory, and state/prefix behavior; and I would treat fixed state as a lossy channel, not a free replacement for attention."

**Likely follow-ups.**

- *Why not replace all attention?* Exact copying and associative recall degrade with a fixed-state bottleneck; recurrence alone doesn't grant state tracking. Hybrids keep attention where recall matters.
- *What exactly is the recurrent state?* A per-layer vector/matrix of size tied to inner and state dimensions, updated each token and read for output; it is independent of context length but not of configuration or batch.
- *How do you choose the attention fraction?* Empirically, at target scale and on recall-heavy tasks; placement and sharing matter; Waleffe et al.'s 7% attention is one studied point, not a universal ratio.
- *Does "linear" mean faster?* It means sequence-mixing FLOPs grow linearly and state memory is constant in context; wall-clock also depends on kernels, batch, state size, hardware, and the remaining attention layers. Measure TTFT and TPOT.
- *How does prefix caching work for recurrent layers?* Save state checkpoints at boundaries, copy for branches, replay from the nearest checkpoint after edits; attention layers use paged KV prefix sharing as usual.
- *How would you evaluate the claim?* Matched compute/data, multiple scales and seeds, copying/associative recall/state tracking/long-context and standard tasks, plus serving throughput and memory at target context; reject perplexity-only or single-NIAH evidence.
- *Is state tracking solved by recurrence?* No; the TC⁰ results and experiments in "The Illusion of State" show fixed-state SSMs struggle like Transformers on tasks such as permutation composition.

**Red flags.**

- "SSMs are linear, so attention is obsolete."
- "No KV cache means there is no serving state to manage."
- "State is fixed-size, so state memory is negligible."
- "Linear FLOPs means proportionally faster wall-clock at every context length and batch."
- "A hybrid with a few attention layers is as good as full attention on everything."
- "Mamba matches Transformers on every benchmark, so recall is solved."
- "It's recurrent, so it can track state and solve state-tracking tasks."
- "KV cache and SSM state are basically the same; just swap the buffer."
- "It passes needle-in-a-haystack at 128K, so long-context retrieval works."

## Sources and Further Reading

arXiv identifiers, first-submission dates, and titles were checked against the arXiv API on 24 December 2026. Every model or benchmark figure below is paper-reported for the authors' setup; re-check versions before citing. For vendor/engine claims, verify the pinned release and run your own tests.

- [Efficiently Modeling Long Sequences with Structured State Spaces](https://arxiv.org/abs/2111.00396) — Gu, Goel, and Ré, 2021. S4; structured SSM parameterization; Long Range Arena results; reported 60× faster generation in their setup.
- [Simplified State Space Layers for Sequence Modeling](https://arxiv.org/abs/2208.04933) — Smith, Warrington, and Linderman, 2022. S5; multi-input, multi-output SSM with parallel scan; reported 87.4% average on LRA and 98.5% on Path-X.
- [RWKV: Reinventing RNNs for the Transformer Era](https://arxiv.org/abs/2305.13048) — Peng et al., 2023. Linear-attention recurrence with parallel training and constant-size inference state; scaled to 14B.
- [Retentive Network: A Successor to Transformer for Large Language Models](https://arxiv.org/abs/2307.08621) — Sun et al., 2023. Retention mechanism with parallel, recurrent, and chunkwise forms.
- [Mamba: Linear-Time Sequence Modeling with Selective State Spaces](https://arxiv.org/abs/2312.00752) — Gu and Dao, 2023. Selective SSM, hardware-aware scan, no attention or MLP blocks; paper-reported 5× throughput and linear sequence scaling.
- [Transformers are SSMs: Generalized Models and Efficient Algorithms Through Structured State Space Duality](https://arxiv.org/abs/2405.21060) — Dao and Gu, 2024. Mamba-2; state-space duality and chunked algorithms; reported 2–8× faster core layer.
- [Griffin: Mixing Gated Linear Recurrences with Local Attention for Efficient Language Models](https://arxiv.org/abs/2402.19427) — De et al., 2024. Hawk and Griffin; gated linear recurrence plus local attention; reported matching Llama-2 with over 6× fewer training tokens.
- [An Empirical Study of Mamba-based Language Models](https://arxiv.org/abs/2406.07887) — Waleffe et al., 2024. Controlled 8B comparisons of Mamba, Mamba-2, Transformer, and Mamba-2-Hybrid up to 3.5T tokens; copying, in-context learning, and long-context findings.
- [Jamba: A Hybrid Transformer-Mamba Language Model](https://arxiv.org/abs/2403.19887) — Lieber et al. (AI21 Labs), 2024. Interleaved Transformer and Mamba blocks with MoE; 80 GB single-GPU fit and long-context claims.
- [Zamba: A Compact 7B SSM Hybrid Model](https://arxiv.org/abs/2405.16712) — Glorioso et al., 2024. Mamba backbone with a single shared attention module; 7B trained on 1T tokens.
- [Hymba: A Hybrid-head Architecture for Small Language Models](https://arxiv.org/abs/2411.13676) — Dong et al., 2024. Parallel attention and SSM heads with meta tokens and cache optimizations.
- [Zoology: Measuring and Improving Recall in Efficient Language Models](https://arxiv.org/abs/2312.04927) — Arora et al., 2023. Associative recall explains most of the attention versus gated-convolution gap; hybrid recall results.
- [Repeat After Me: Transformers are Better than State Space Models at Copying](https://arxiv.org/abs/2402.01032) — Jelassi et al., 2024. Fixed-state copying limits; empirical copying and retrieval comparisons.
- [The Illusion of State in State-Space Models](https://arxiv.org/abs/2404.08819) — Merrill, Petty, and Sabharwal, 2024. TC⁰ expressivity limits and state-tracking experiments for SSMs.
- [RULER: What's the Real Context Size of Your Long-Context Language Models?](https://arxiv.org/abs/2404.06654) — Hsieh et al., 2024. Nine-task long-context suite; degradation beyond simple needle-in-a-haystack retrieval.
- [Lost in the Middle: How Language Models Use Long Contexts](https://arxiv.org/abs/2307.03172) — Liu et al., 2023. Position effects in long-context use.
- [FlashAttention: Fast and Memory-Efficient Exact Attention with IO-Awareness](https://arxiv.org/abs/2205.14135) — Dao et al., 2022. IO-aware tiled attention; avoids materializing the full attention matrix.
- [FlashAttention-2: Faster Attention with Better Parallelism and Work Partitioning](https://arxiv.org/abs/2307.08691) — Dao, 2023. Improved work partitioning and parallelism.

For attention's serving-state machinery, see [KV Cache Management](ai-inference-kv-cache.md); for engine internals, see [Inference Engine Surgery](ai-inference-engine-surgery.md); for training parallel layouts and hybrid training memory, see [Pretraining, Scaling & Distributed Training](ai-pretraining-distributed-training.md).
