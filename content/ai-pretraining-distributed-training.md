# Pretraining, Scaling & Distributed Training

Pretraining is where a model's general capabilities—and most of its training cost—originate. It is also where infrastructure judgment matters most: a pretraining run is a plan for spending tokens, GPU-hours, memory, and failure budget, and the parallel layout is chosen so the model, optimizer state, and activations fit while communication stays tolerable. This chapter is for foundation-model, training-infrastructure, and research-engineering roles. It covers data mixtures and budgets, scaling laws and their limits, the training parallelism toolkit, mixed precision and memory accounting, checkpoints and recovery, MFU, and measured throughput—then contrasts all of it with inference parallelism so the serving chapters stay canonical.

> **Who this is for.** ML systems, training-infrastructure, foundation-model, and research-engineering roles; senior/staff candidates expected to reason about a training run, not only serve one. **Prerequisites:** [Deep Learning](ai-deep-learning.md) (GPU memory, optimizers, mixed precision), [LLM Fundamentals](ai-llm-fundamentals.md) (next-token pretraining), [Napkin Math](ai-inference-napkin-math.md) (FLOPs and bandwidth arithmetic), and [Distributed Inference and Parallelism](ai-inference-distributed.md) (collectives and the TP/PP/DP vocabulary). **Reading time:** about 40–50 minutes.

**Scope and non-goals.** This chapter covers *training* mechanics, memory, communication, and measurement. Serving layout, KV-cache capacity, batching, and inference SLOs belong to [Distributed Inference and Parallelism](ai-inference-distributed.md), [KV Cache Management](ai-inference-kv-cache.md), and [Napkin Math](ai-inference-napkin-math.md); post-training and verifier-driven RL belong to [Reasoning, Verifiers & Modern Post-Training](ai-reasoning-post-training.md); training kernels and recurrent-state models belong to [SSM & Hybrid Model Architectures](ai-ssm-hybrid-architectures.md). It is not a hardware procurement guide or a benchmark leaderboard. Dated claims are attributed to primary papers; every worked number is an explicitly labeled illustration, not a measurement of any cluster.

## Table of Contents

1. [Learning Contract and Non-Goals](#learning-contract-and-non-goals)
2. [Mental Model: Four Budgets and One Loop](#mental-model-four-budgets-and-one-loop)
3. [Data Mixtures, Quality, and Token Budgets](#data-mixtures-quality-and-token-budgets)
4. [Scaling Laws and Their Limits](#scaling-laws-and-their-limits)
5. [Training Parallelism: DDP, FSDP, ZeRO, TP, and PP](#training-parallelism-ddp-fsdp-zero-tp-and-pp)
6. [Mixed Precision and Optimizer Memory](#mixed-precision-and-optimizer-memory)
7. [Worked Example: 7B Model on Eight 80 GB GPUs](#worked-example-7b-model-on-eight-80-gb-gpus)
8. [Checkpointing, Recovery, and Failure Analysis](#checkpointing-recovery-and-failure-analysis)
9. [MFU and Measured Training Throughput](#mfu-and-measured-training-throughput)
10. [Security, Privacy, Reliability, and Cost Tradeoffs](#security-privacy-reliability-and-cost-tradeoffs)
11. [Changed-Constraint Exercises and a Negative Result](#changed-constraint-exercises-and-a-negative-result)
12. [Spoken Answer, Follow-Ups, and Red Flags](#spoken-answer-follow-ups-and-red-flags)
13. [Sources and Further Reading](#sources-and-further-reading)

## Learning Contract and Non-Goals

**Measurable outcomes.** After this chapter you should be able to:

- Explain how data mixture, unique token budget, model size, and compute budget interact, and why a compute-optimal training point is not automatically the production optimum.
- Account for training memory—parameters, gradients, optimizer states, activations, and workspace—derive the common mixed-precision AdamW figure of about 16 bytes per parameter, and explain BF16/FP16/FP8, master weights, loss scaling, and activation checkpointing tradeoffs.
- Select among DDP, FSDP/ZeRO stages, TP, PP, and hybrids for a described model, node, and sequence length, justifying the choice by memory and communication.
- Design checkpointing and recovery, estimate checkpoint overhead, and distinguish a resumable training checkpoint from weights exported for serving.
- Compute MFU from measured step time and tokens per second, and state the conventions and caveats that make the number comparable.
- Contrast training parallelism with inference parallelism and explain why the layouts, memory terms, and bottlenecks differ.

**Non-goals.** No serving design or KV-cache sizing; no post-training/RL pipeline design; no claim that a paper-reported MFU is a target for your cluster; no "more GPUs is faster" folklore without a memory/communication/MFU argument. This chapter does not cover procurement, power, or datacenter design; see [Cluster and Fleet Engineering](ai-inference-cluster-fleet.md) for the inference-fleet version of those constraints.


## Mental Model: Four Budgets and One Loop

A pretraining run is optimization under four coupled budgets:

1. **Data budget** — unique tokens, quality, mixture proportions, epochs/repetition, and rights. More tokens are not free once unique data runs out.
2. **Compute budget** — roughly `6 × N × D` FLOPs for `N` parameters and `D` training tokens for a dense Transformer (`2ND` forward, `4ND` backward); attention adds more at long sequence lengths, and recomputation adds hardware FLOPs without adding model FLOPs.
3. **Memory budget** — parameters, gradients, optimizer states, activations, and workspace, split across GPUs by the parallel layout.
4. **Reliability budget** — failures, stragglers, loss spikes, checkpoint time, and restart time over a job that may run for weeks.

The parallel layout is how you convert a model that does not fit on one GPU into a long-running job: each strategy shards some term, and each introduces communication whose cost depends on which link it crosses.

```mermaid
flowchart TD
    D["Curated data mixture"] --> P["Tokenize and pack sequences"] --> F["Forward: store activations"] --> B["Backward: compute gradients"] --> O["Optimizer step: shard states, update weights"] --> C["Checkpoint: weights, optimizer, RNG, data cursor"] --> E["Held-out evaluation and release"]
    C -.->|failure or loss spike| X["Restart from last valid checkpoint"] --> F
```

### Training Versus Inference: What Changes

The same collectives and the same strategy names appear in both worlds, which causes confusion in interviews. The workload, memory terms, and failure model are different:

| Dimension | Pretraining | Inference serving | Canonical coverage |
|---|---|---|---|
| Work per token | Forward + backward + optimizer step; ~`6N` FLOPs/token plus attention and recomputation | Forward only; ~`2N` FLOPs/token plus attention and KV reads | [Napkin Math](ai-inference-napkin-math.md) |
| Per-sequence state | No persistent KV cache; activations are stored for backward within a step; attention intermediates can be quadratic | KV cache or recurrent state per active sequence; persists across decode steps and grows with context | [KV Cache Management](ai-inference-kv-cache.md) |
| Per-parameter memory | Working weights, gradients, master weights, and AdamW moments (~16 bytes/parameter commonly) plus activations | Weights only (2 bytes BF16, ~1 byte FP8/INT8, sub-byte quantized) plus KV and workspace | This chapter; [KV Cache Management](ai-inference-kv-cache.md) |
| Communication | Gradient reduce-scatter/all-reduce, parameter all-gather, TP all-reduces forward *and* backward, PP activations, EP all-to-all | Weight and KV reads inside a replica; TP/EP collectives; P/D KV transfer; replica routing | [Distributed Inference and Parallelism](ai-inference-distributed.md) |
| Parallelism shape | A static job layout (DP × TP × PP × EP, FSDP/ZeRO); changing it usually restarts training | Replicas scale elastically behind a gateway; TP/PP chosen for a replica's latency and memory | [Distributed Inference and Parallelism](ai-inference-distributed.md); [Cluster and Fleet Engineering](ai-inference-cluster-fleet.md) |
| Steady-state bottleneck | Compute at large batch, memory at long sequence, collectives, data pipeline, stragglers, failures | Decode memory bandwidth at small batch; prefill compute; KV capacity; tail latency | [Napkin Math](ai-inference-napkin-math.md); [Life of an LLM Call](ai-inference-life-of-a-call.md) |
| Checkpoints | Full resumable state: weights, optimizer, scheduler, RNG, data cursor; recovery loses work since the last valid save | Model weights are static versioned artifacts; KV is ephemeral; rolling upgrades and draining | This chapter; [Cluster and Fleet Engineering](ai-inference-cluster-fleet.md) |

**The one-sentence distinction:** inference parallelism places one request's weights and KV to meet TTFT, TPOT, and concurrency; training parallelism places the full optimizer state and activations of a batch so a long-running job keeps making progress without failing. A training node has no KV-cache-sizing problem; an inference replica has no optimizer-state problem.

## Data Mixtures, Quality, and Token Budgets

**What the data pipeline does.** Before training, a corpus is assembled and transformed: collect sources with recorded provenance and rights; extract text (and code, math, multilingual, domain data); classify language and quality; deduplicate exact and near-duplicate documents; filter spam, boilerplate, toxicity, and PII; decontaminate against evaluation sets; set mixture weights; tokenize; and pack sequences for the target context length. Each step is a policy decision with an evaluation cost. [Data-Centric AI](ai-data-centric.md) covers deduplication, lineage, and decontamination in depth; [MLOps](ai-mlops.md) covers versioning and pipeline operations.

**Mixture and quality shape capability.** Web text, code, math, multilingual text, and specialist corpora teach different things; the proportions affect benchmark and task performance, not only loss. Small-scale mixture ablations are useful but can mislead when scaled: the best ratio at 100M parameters on 2B tokens is not guaranteed to be the best at 70B on 2T tokens. - **Deduplication:** Lee et al. (2021) reported that deduplicating training data improved language-model performance in their experiments. Duplicates waste tokens, amplify memorization, and skew mixtures toward scraped boilerplate.
- **Filtering and curation:** The FineWeb report (2024) documents curation and ablations for a 15-trillion-token web dataset and a 1.3-trillion-token educationally filtered subset (FineWeb-Edu); models trained on FineWeb-Edu performed better on knowledge- and reasoning-intensive benchmarks in their ablations. That is evidence for curation, not a universal filter.
- **Domain-specific quality can outweigh raw size:** The phi-1 report (2023) described a 1.3B code model trained on about 6B tokens of "textbook quality" web data plus about 1B tokens of synthetic textbooks and exercises; it reported 50.6% pass@1 on HumanEval and 55.5% on MBPP for their model. Small, clean, targeted data can go far for a narrow task; it does not establish general-purpose capability or replace broad pretraining.

**Token budget.** Tokens per parameter is the coarse knob. A 7B model trained on 2T tokens sees about 286 tokens per parameter; a 70B model trained on 1.4T tokens sees 20. Modern frontier models are often deliberately trained far beyond the compute-optimal ratio because serving cost depends on parameters, not training tokens.

| Run (illustrative or paper-reported) | Params | Tokens | Tokens/parameter | `6ND` FLOPs |
|---|---|---|---|---|
| 7B at the Chinchilla-style 20:1 ratio (arithmetic illustration) | 7B | 140B | 20 | 5.88e21 |
| 7B over-trained for serving (arithmetic illustration) | 7B | 2T | 286 | 8.40e22 |
| Chinchilla (Hoffmann et al., 2022; paper-reported) | 70B | 1.4T | 20 | 5.88e23 |
| Llama 3 flagship (Llama 3 herd, 2024; paper-reported) | 405B | 15.6T | 38.5 | 3.79e25 |

The last row is a useful sanity check on the `6ND` convention: `6 × 405e9 × 15.6e12 = 3.79e25`, and the Llama 3 report states the flagship was pre-trained using about `3.8e25` FLOPs. The paper also reports a corpus of roughly 15T multilingual tokens in total and says its smaller models were trained much longer than compute-optimal because they performed better at the same inference budget. That is the key production insight: **the right training budget depends on expected inference volume and quality targets, not on a scaling-law ratio alone.**


## Scaling Laws and Their Limits

**What the fits say.** Kaplan et al. (2020) found that cross-entropy loss scales as a power law with model size, dataset size, and compute over more than seven orders of magnitude, with width and depth details mattering less within a wide range; their fits suggested larger models are more sample-efficient and that compute-efficient training uses very large models on a relatively modest amount of data. Hoffmann et al. (2022), training over 400 models from 70M to 16B parameters on 5B–500B tokens, found that models of the time were significantly undertrained and that for compute-optimal training, model size and training tokens should be scaled equally; their 70B Chinchilla model used 1.4T tokens and outperformed larger models trained on less data. The two papers' prescriptions differ; practitioners commonly use the equal-scaling intuition while recognizing that fit details—learning-rate schedules, architectures, and data—change the constants.

**What scaling laws do not promise.**

- **Loss is not capability.** Held-out cross-entropy does not tell you calibration, robustness, factuality, safety, or performance on your task slice. Evaluate downstream behavior separately; see [Evaluation](ai-evaluation.md).
- **The fit is local, and extrapolation is an assumption.** Architecture (dense versus MoE), tokenizer, context length, data quality, mixture, and optimization recipe all move the constants; a power law fitted at small scale is a hypothesis at target scale. Do not extrapolate across families or scales without validation at intermediate points.
- **Data is finite.** Unique high-quality tokens are not unlimited, and repeating data changes the scaling behavior (below). "Train longer" is a data decision, not a free lever.
- **Training-optimal is not deployment-optimal.** Training compute buys capabilities; inference compute serves them. If a smaller model will be served billions of times, spending more training compute to make it better at the same inference cost can be rational even though it is "beyond compute-optimal." The Llama 3 report explicitly describes training smaller models longer than compute-optimal for this reason.

**Data-constrained scaling.** Muennighoff et al. (2023) studied repeated data across a large set of runs up to 900B tokens and 9B parameters. For a fixed compute budget, training with up to four epochs of repeated data yielded negligible loss changes compared with unique data in their experiments; beyond that, the value of adding compute decayed and eventually went to zero. They proposed a scaling law that accounts for the decreasing value of repeated tokens and excess parameters. The practical reading: if your plan needs 10 epochs of the same corpus, the scaling-law arithmetic that assumes fresh tokens is wrong, and a loss-only evaluation may hide downstream damage.

## Training Parallelism: DDP, FSDP, ZeRO, TP, and PP

**Choose by the term that does not fit.** Per-GPU memory is roughly:

`memory ≈ sharded(parameters + gradients + optimizer states) + activations + workspace`

where states are `bytes_per_parameter × N`. For mixed-precision AdamW, that is commonly about 16 bytes per parameter (next section). The first question is which term is too large: states, activations, or both. The second is which link carries the most frequent communication. The third is whether the job's failure and restart behavior is acceptable.

| Strategy | What is split | What is replicated per step | Main communication | Training-specific notes | Best fit |
|---|---|---|---|---|---|
| **DDP** | Data batch | Parameters, gradients, optimizer states | Gradient all-reduce, bucketed and overlapped with backward | Simplest; state memory per GPU is the full `16 B × N`; OOM if states exceed HBM | States fit one GPU; scale throughput |
| **ZeRO stage 1** | Optimizer states | Parameters, gradients | Reduce-scatter/all-gather as needed; gradient reduction | Shards the 8 B/parameter AdamW moments across ranks | Reduce state memory while keeping parameters |
| **ZeRO stage 2 / FSDP shard-grad-op** | Optimizer states + gradients | Parameters | Gradient reduce-scatter; parameter all-gather | Gradients sharded too | More memory savings; still replicate parameters |
| **ZeRO stage 3 / FSDP full shard** | Optimizer states + gradients + parameters | Nothing persistent; layers are materialized on demand | Parameter all-gather before forward/backward; gradient reduce-scatter | States approach `16 B × N / world_size`; transient layer all-gather; wrapping granularity and overlap matter | Full state does not fit DDP/ZeRO-2 |
| **Tensor parallelism (TP)** | Weight matrices and attention heads within each layer | Small buffers | All-reduce per layer, both forward and backward | Megatron-LM's column/row scheme uses two all-reduces forward and two backward per layer; sequence parallelism reduces activation memory | Per-layer compute across a fast NVLink node |
| **Pipeline parallelism (PP)** | Layers into stages | Each stage holds its layers once | Point-to-point activations between stages | Pipeline bubble; 1F1B and interleaved schedules; pipeline flush and optimizer semantics | Models too tall for one node; cross-node scaling |
| **Expert parallelism (EP)** | MoE experts | Dense and attention layers (often with DP attention) | All-to-all per MoE layer (dispatch and combine) | All experts resident; routing imbalance and stragglers; see inference MoE chapter for the serving analogue | Large sparse MoE |
| **Sequence/context parallel** | Sequence positions and their activations/KV | Weights | Attention exchange; sequence all-gather/reduce-scatter | Long-context training; cuts activation memory and attention work per rank | Long sequences where activations dominate |

**DDP** replicates the whole model and optimizer state on every rank and all-reduces gradients so each rank applies the same update. The all-reduce volume per step is roughly `2 × (p − 1) / p × S` for `S` bytes of gradients across `p` ranks; this is the same collective sizing used in [Distributed Inference and Parallelism](ai-inference-distributed.md). Gradients are bucketed and overlapped with backward so that, at large batch, communication hides behind compute; at small batch or on a slow link it binds. Effective global batch is `micro-batch × data-parallel ranks × gradient-accumulation steps` (times sequence length in tokens). DDP is the right default only when the full state fits comfortably with room for activations.

**ZeRO and FSDP** shard optimizer states and, at higher stages, gradients and parameters. The original ZeRO paper (Rajbhandari et al., 2019) introduced the three stages; PyTorch FSDP (Zhao et al., 2023) implements comparable sharding for parameters, gradients, and optimizer states, with modes that map to ZeRO-2/3-like and DDP-like behavior. Full-shard FSDP materializes a layer's parameters before its forward and backward, then releases them, and reduce-scatters gradients; the trade is memory for communication and synchronization. The FSDP paper reports near-linear TFLOPS scaling and performance comparable to DDP on supported models in their experiments; your wrapping policy, bucket sizes, and interconnect determine whether you see that. In interviews, name which state is sharded and what communication it adds; do not just say "FSDP saves memory."

**Tensor parallelism** splits each layer's matrices across ranks, exactly as in training-era Megatron-LM (Shoeybi et al., 2019). Training adds a backward pass, so the classic scheme has two all-reduces in the forward pass and two in the backward pass per transformer layer; weights, gradients, and optimizer states are also split along the TP dimension. TP cuts per-GPU state and layer compute, but its per-layer collectives must stay in the fastest domain—normally one NVLink node. Cross-node TP multiplies latency and straggler exposure. Sequence parallelism (Korthikanti et al., 2022) shards normalization, dropout, and related activations along the sequence dimension and adds all-gather/reduce-scatter around the attention and MLP regions; with selective activation recomputation it substantially reduces activation memory.

**Pipeline parallelism** assigns contiguous layer blocks to stages. Because training generates many independent microbatches, stages can overlap across microbatches; the GPipe-style fill/drain approximation in [Distributed Inference and Parallelism](ai-inference-distributed.md) gives a bubble fraction of about `(p − 1) / (m + p − 1)` for `p` equal-duration stages and `m` microbatches. The 1F1B schedule (forward/backward interleaving) reduces the number of in-flight activations, and interleaved 1F1B assigns multiple chunks per stage to shrink the bubble. Narayanan et al. (2021) reported that their interleaved schedule improved throughput by as much as 10% at comparable memory, and that a 1T-parameter model on 3,072 A100 GPUs reached 163 TFLOP/s per GPU end-to-end (502 petaFLOP/s aggregate, 52% of theoretical peak). PP's cost is the bubble, pipeline flush, and activation transfers; its benefit is memory reach across nodes.

**Combining them.** Real large jobs compose DP, TP, PP, EP, and often FSDP/ZeRO. Common patterns as of 24 December 2026: TP inside an NVLink node with PP across nodes for very large dense models; FSDP/ZeRO with DP for models that need state sharding; EP plus data-parallel attention for large MoE; sequence/context parallel for long contexts. The ordering heuristic is the same as inference: keep the most frequent communication in the fastest, most reliable domain, and do not add a dimension that costs more than it saves. MoE serving and inference TP/PP details are canonical in [Distributed Inference and Parallelism](ai-inference-distributed.md) and [Dense, Sparse and MoE Serving](ai-inference-dense-sparse-moe.md); this section does not re-derive them.

**Activation memory and recomputation.** Activations dominate training memory at long sequence lengths or large batches. Korthikanti et al. (2022) give a standard-transformer estimate for activations per layer, with no model parallelism, of `s × b × h × (34 + 5 × a × s / h)` bytes, where `s` is sequence length, `b` batch, `h` hidden size, and `a` attention heads. The `5as²b` term is the attention-probability/score storage; it is quadratic in sequence length. Full activation checkpointing stores only layer inputs and recomputes the rest during backward, which saves memory but adds forward compute—if every layer is recomputed, training FLOPs move from about `6ND` to about `8ND`, roughly +33%. Selective recomputation and FlashAttention-style IO-aware kernels (which avoid materializing the full attention matrix) reduce that cost. Korthikanti et al. reported a 5× activation-memory reduction and over 90% reduction in recomputation overhead for their method, with 54.2% MFU on a 530B-parameter model on 2,240 A100 GPUs versus 42.1% with recomputation. The mechanism is durable; the numbers are paper-reported for that setup.

## Mixed Precision and Optimizer Memory

**Formats.** FP32 (4 bytes) is the reference precision. **BF16** (2 bytes) has the same exponent range as FP32 and a shorter mantissa; it rarely needs loss scaling and is the common default for large-model training. **FP16** (2 bytes) has more mantissa bits but a much narrower exponent range, so small gradients can underflow; standard practice uses a loss scale and dynamic scaling (Micikevicius et al., 2017), and calls for care with reductions and norm computations. **FP8** (1 byte, E4M3 or E5M2) training requires per-tensor scaling, hardware support, and careful recipe choices; Micikevicius et al. (2022) describe the format design and its training implications. Precision choices are per-operation: softmax, layer norms, loss, and optimizer updates commonly need higher precision than matrix multiplies.

**Master weights and optimizer states.** In the standard mixed-precision AdamW setup:

- The forward and backward passes use BF16 (or FP16) *working* parameters, gradients, and activations.
- A FP32 *master* copy of the parameters is updated by the optimizer and then cast back to working precision.
- Adam's first and second moments (`m`, `v`) are stored in FP32 to preserve small update magnitudes.
- The optimizer update and most state math are in FP32.

That gives the common state-memory table:

| Component | Typical precision | Bytes per parameter (assumption) |
|---|---|---|
| Working weights | BF16/FP16 | 2 |
| Gradients | BF16/FP16 | 2 |
| Master weights | FP32 | 4 |
| AdamW first moment `m` | FP32 | 4 |
| AdamW second moment `v` | FP32 | 4 |
| **Total optimizer/state memory** | | **16** |

Caveats: plain SGD with momentum has no `m`/`v` and costs less (roughly 8 bytes/parameter with a FP32 master and BF16 working weights/gradients); factorized or 8-bit optimizers reduce state bytes; some frameworks keep optimizer states in lower precision; and activation memory is additional. Always state the optimizer, precision, and whether gradients or master weights are stored before quoting a bytes-per-parameter figure.

## Worked Example: 7B Model on Eight 80 GB GPUs

**Assumptions (illustrative, synthetic—not measurements).** A 7B dense decoder: 32 layers, hidden size 4,096, 32 attention heads with head dimension 128, FFN width 11,008, vocabulary 32,000. Mixed-precision AdamW: BF16 working weights/gradients/activations, FP32 master weights and `m`/`v` → 16 bytes/parameter. Hardware: 8 × 80 GB H100-class GPUs, 640 GB total; BF16 dense peak 989 TFLOP/s per GPU (vendor specification as of 24 December 2026; the sparse figure is not used). Sequence length 4,096; micro-batch 1 sequence per GPU; decimal GB; ignore fragmentation and small metadata. Base layout is data parallel with FSDP/ZeRO style state sharding; no TP/PP/sequence parallelism is assumed in the base case.

### Step 1: State memory

`states = 7e9 × 16 B = 112 GB` total across all parameters. What remains per GPU depends on what is sharded:

| Layout | State bytes per parameter per GPU | States per GPU | Headroom of 80 GB |
|---|---|---|---|
| DDP (nothing sharded) | 16 B replicated | **112 GB** | Does not fit; OOM before activations |
| ZeRO-1 / optimizer-state sharding | 2 + 2 + 8/8 = 5 B | 35 GB | 45 GB |
| ZeRO-2 / gradients also sharded | 2 + 2/8 + 8/8 = 3.25 B | 22.75 GB | 57.25 GB |
| ZeRO-3 / full-shard FSDP | 16/8 = 2 B | 14 GB | 66 GB |

A TP=8 layout would also divide states across the TP ranks, but it adds per-layer all-reduces and is a different design point; with data parallel plus FSDP the table above is the relevant comparison. The first conclusion is immediate: **DDP cannot train this 7B model on 80 GB GPUs even with zero activation memory** under these assumptions. The second is that full sharding leaves about 66 GB per GPU for activations, transient buffers, and workspace.

### Step 2: Activation memory and recomputation

Using the Korthikanti et al. standard-transformer estimate with `s = 4,096`, `b = 1`, `h = 4,096`, `a = 32`:

- `s × b × h = 4,096 × 1 × 4,096 = 16,777,216` hidden elements per layer.
- Non-attention term: `34 × 16,777,216 = 570.4 MB` per layer.
- Attention term: `5 × a × s / h = 5 × 32 × 4,096 / 4,096 = 160`; `160 × 16,777,216 = 2,684.4 MB` (2.68 GB) per layer.
- Per layer: `570.4 MB + 2,684.4 MB = 3,254.8 MB` (3.25 GB); across 32 layers: **104.2 GB per GPU**.

That estimate assumes no FlashAttention-style kernel, no activation checkpointing, and no model parallelism; it is why a 7B model at 4K sequence length can exhaust an 80 GB GPU even though its weights are only 14 GB. With FSDP only and a micro-batch of one sequence per GPU, 14 GB of states + 104 GB of activations does not fit. (Some attention and activation terms would be sharded under TP or sequence parallelism, which is one reason those strategies exist.)

With **full activation checkpointing**, store only each layer's input: `16,777,216 × 2 B = 33.55 MB` per layer, or **1.07 GB** across 32 layers per GPU, plus transient recomputation buffers and logits/workspace. The model then fits comfortably: 14 GB states + about 1.1 GB stored activations + a few GB of transient buffers, logits, and all-gather workspace, leaving tens of GB of headroom. The cost is recomputation: assuming every layer's forward is recomputed, FLOPs rise from about `6ND` to `8ND` (+33%), which reduces effective MFU on the `6ND` model-FLOPs basis by about 25% (0.40 → 0.30 in the arithmetic below). Selective recomputation and FlashAttention-style kernels are how large runs avoid paying the full 33% while still saving the quadratic activation storage.

### Step 3: FLOPs, step time, and token throughput

- Tokens per step: `8 GPUs × 4,096 tokens = 32,768`.
- Model FLOPs per step: `6 × 7e9 × 32,768 = 1.376e15` (1.38 PFLOP).
- Assumed achieved compute: `40% MFU × 8 GPUs × 989e12 FLOP/s = 3.165e15` FLOP/s.
- Ideal step time (no recomputation): `1.376e15 / 3.165e15 = 0.435 s`; tokens/second ≈ `32,768 / 0.435 = 75,350`.
- With full activation recomputation (+33% FLOPs/time at the same kernel efficiency): step time ≈ `0.58 s`; tokens/second ≈ `56,500`; the MFU computed against `6ND` model FLOPs falls to about `30%`, while hardware FLOP utilization (which includes the recomputed work) stays near `40%`.

A 2T-token run is `6 × 7e9 × 2e12 = 8.4e22` model FLOPs. On this one 8-GPU node at 40% MFU, that is `8.4e22 / 3.165e15 = 2.65e7 s`, about **307 days**; on 1,024 GPUs (128 nodes) it is about **2.4 days** at the same per-GPU MFU, or about 3.2 days with full recomputation. These are arithmetic projections under the stated assumptions, not measurements; real runs add failures, restarts, data stalls, and evaluation.

**Communication check (illustrative).** If the same model were trained with DDP instead of FSDP, the BF16 gradient all-reduce would carry `S = 14 GB`; per rank for `p = 8`, `2 × (7/8) × 14 = 24.5 GB` per step. At an assumed 350 GB/s effective NVLink, that is `70 ms` per step—about 12% of a 0.58 s step if not overlapped, and mostly hidden if bucketed and overlapped with backward. Under FSDP, the analogous traffic is per-layer parameter all-gathers and gradient reduce-scatters; the total volume is comparable, but it is interleaved with compute and sensitive to wrapping and link quality. Always measure; do not infer communication cost from volume alone.

## Checkpointing, Recovery, and Failure Analysis

**What a training checkpoint must contain.** A resumable checkpoint is not just weights. It includes:

- Model weights (working precision and any master copy) and optimizer states (`m`, `v`, and any scaler/scheduler state).
- Step/epoch, learning-rate schedule position, gradient scaler state (for FP16), and RNG states for dropout and data order.
- Data loader position or deterministic sample index for the packed dataset, plus the data mixture and tokenizer version.
- Parallel layout metadata (world size, TP/PP/DP/EP/FSDP sharding, rank mapping), model config, and code/container version so the job resumes identically.
- Checksums and a manifest written last, so partially written checkpoints are never treated as valid.

A **weights-only export** for serving is much smaller: for this 7B model, BF16 weights are 14 GB. A full resumable state excludes gradients but includes weights (2 B), master weights (4 B), and AdamW moments (8 B) = 14 B/parameter = **98 GB**, or 12.25 GB per GPU when sharded across 8. Saving 98 GB at an assumed aggregate 2 GB/s takes about **49 seconds**; writing weights only takes about 7 seconds.

**How often to checkpoint.** With save time `C`, checkpoint interval `T`, and job-level mean time between failures `MTBF`, and assuming failures are uniform, independent, and recoverable from the last valid checkpoint, the expected overhead fraction is approximately `C/T + T/(2 × MTBF)`: save time amortized over the interval, plus expected lost work (half an interval) per failure. Minimizing gives `T* = sqrt(2 × C × MTBF)` and overhead `≈ sqrt(2C / MTBF)`.

Illustration (hypothetical): `C = 49 s`, `MTBF = 86,400 s` (one job-level failure per day). Then `T* = sqrt(2 × 49 × 86,400) = 2,910 s` ≈ **48.5 minutes**, with overhead ≈ 3.4%. At 30 minutes, `49/1,800 + 1,800/172,800 = 2.7% + 1.0% = 3.8%`. At 5 minutes, `49/300 + 300/172,800 = 16.3% + 0.17% = 16.5%`—saving too often is worse. These assumptions omit restart/load time, correlated failures, and async-save contention; large jobs have lower MTBF and correlated failures are common, so measure your own failure and save times and revisit the interval. Asynchronous or sharded checkpointing overlaps saving with compute, reducing effective `C` at the cost of extra I/O bandwidth and, for in-flight saves, potentially more lost work; tiered storage (fast local NVMe plus slower durable storage) and incremental or optimizer-only checkpoints are common responses, because checkpoint frequency is ultimately a storage and network bandwidth problem.

**Write and reload safely.** Write shards to temporary paths, verify checksums, flush to durable storage, then atomically publish a manifest and rename; keep at least the last two valid checkpoints; never overwrite the only good copy. On load, verify checksums and metadata, confirm optimizer-state shapes and sharding, and run a short validation (a forward pass or a few steps on a fixed batch) before letting the job write over the latest checkpoint. When resharding to a different world size, use a format that supports it and test the reload path before the job depends on it.

| Failure | What you see | Response |
|---|---|---|
| Node/GPU loss, ECC/XID error, network partition | NCCL timeout or hang, missing rank, job abort | Restart from last valid checkpoint on healthy nodes; replace hardware; use gang scheduling and spares; measure restart time |
| OOM during a run | Allocator failure or crash | Reduce micro-batch or sequence length, increase activation checkpointing, shard more (FSDP/TP), or move to more memory; re-check the layout arithmetic |
| Loss spike or NaN | Loss spikes, gradient norm explodes, NaNs | Pause or roll back; inspect the data shard and step; lower LR, clip gradients, change warmup; reproduce deterministically before resuming |
| Checkpoint corruption or partial write | Checksum mismatch, load failure, shape mismatch | Manifest/checksum validation; fall back to previous checkpoint; never publish a checkpoint before validation |
| Silent corruption or drift | Eval results drift, loss behaves unexpectedly without a crash | Fixed validation batches, checksums, hardware health checks, deterministic reruns; compare against a clean baseline |
| Resume mismatch | Loss or optimizer behavior differs after restart | Version config, code, data mixture, RNG, and layout in the checkpoint; verify the exact optimizer state and data cursor; roll back if needed |

**Security and privacy.** Checkpoints and model weights may encode memorized training data and are high-value assets: restrict access, encrypt at rest where appropriate, and log reads/writes. Loading an untrusted checkpoint can execute arbitrary code in some serialization formats; prefer weights-only or safe tensor formats with integrity checks, and consume checkpoints only from trusted producers. Job configs often contain secrets and data paths; keep credentials out of logs and checkpoints. Training data may include personal or licensed material: track provenance and rights, retain deletion and retention policies, and document the mixture in the model card. See [Safety, Privacy, and Reliability](ai-safety.md) and [MLOps](ai-mlops.md).

## MFU and Measured Training Throughput

**Definitions.** Let `t_step` be measured steady-state wall-clock time per optimizer step, `T_step` the number of training tokens per step, and `P_peak` the vendor peak BF16 FLOP/s per GPU (dense, not sparse). Then:

- `tokens/s = T_step / t_step`
- `model FLOPs/s = 6 × N × tokens/s` (the common approximation)
- `MFU = model FLOPs/s / (P_peak × GPUs)`

`6ND` ignores attention FLOPs, embeddings/loss details, padding, and recomputation. Hardware FLOPs utilization (HFU) counts actual executed FLOPs, including recomputation: under full activation checkpointing, HFU can stay near the same value while MFU falls because extra work does not contribute to `6ND`. Define which convention you are using. MFU is a utilization metric, not a measure of model quality or a promise that the run is useful.

**Reference points (paper-reported, different setups).** Do not treat these as targets for your cluster, but they calibrate what "good" has looked like: Korthikanti et al. (2022) reported 54.2% MFU training a 530B GPT-3-style model on 2,240 A100 GPUs with sequence parallelism and selective recomputation, versus 42.1% with recomputation; Narayanan et al. (2021) reported 163 TFLOP/s per GPU end-to-end (502 petaFLOP/s aggregate, 52% of theoretical peak) for a 1T-parameter model on 3,072 A100 GPUs; and MegaScale (2024) reported 55.2% MFU training a 175B model on 12,288 GPUs, 1.34× the MFU of their Megatron-LM baseline.

**Measurement protocol.** A defensible training-throughput number states:

1. **Setup:** model parameters and architecture, sequence length, global batch in tokens, micro-batch, gradient accumulation, optimizer, precision, parallelism layout (DP/TP/PP/EP/FSDP), hardware and node count, interconnect, software/framework versions, and recomputation/checkpointing settings.
2. **Window:** steps after warmup, steady state; exclude or separately report evaluation pauses, checkpoint stalls, and known failure episodes; run long enough to include realistic straggler and data variability.
3. **Statistics:** median and p95 step time (and per-rank max/min); tokens/s and samples/s; MFU and, if relevant, HFU; GPU busy fraction; memory high-water mark; collective wait; data wait; retries.
4. **Diagnostics:** per-rank timing to separate compute from communication and data; NCCL logs and transport; clocks, power, temperature, ECC/XID counters; allocator behavior; sequence-length distribution and padding waste; for PP, bubble fraction and flush time.
5. **Reconciliation:** compare framework-reported MFU with your `6ND` arithmetic; differences usually come from attention FLOPs, padding, recomputation, or how peak is defined. Report the measured tokens/s as the primary number and MFU as a derived, convention-stated one.

**Low-throughput symptoms and likely causes.**

| Symptom | First checks |
|---|---|
| All ranks idle periodically | Data loader, tokenization, host CPU, checkpoint/eval pauses, barrier or flush |
| One rank consistently slower | Thermal/power throttling, ECC retries, degraded link, heterogeneous GPU, host jitter, straggler |
| Collective wait dominates | TP/PP crossing slow links, NCCL transport, congestion, poor topology placement, imbalanced pipeline stages |
| Low GPU utilization with high step time | Micro-batch too small, padding, Python/kernel launch overhead, recomputation, pipeline bubble |

**GPU-hours and cost.** `GPU-hours ≈ 6ND / (MFU × P_peak × 3,600)`. For 7B on 2T tokens at 50% MFU on 989 TFLOP/s GPUs, that is roughly **47,200 GPU-hours** (about 59,000 at 40% MFU), before failure/restart overhead, evaluation, and data-pipeline compute. At a hypothetical $2 per GPU-hour, that is roughly $94,000–$118,000 of accelerator time for the arithmetic scenario—illustrative, not a quote. Compare that total with the serving cost of a smaller/larger model: inference-aware training decisions often trade more training GPU-hours for fewer or cheaper serving GPU-hours. Add checkpoint storage and I/O, experiment re-runs, and engineering time.

## Security, Privacy, Reliability, and Cost Tradeoffs

- **Data supply chain.** Training data can contain PII, licensed content, malware, prompt-injection-like text, or benchmark answers. Track provenance and rights; audit and decontaminate; restrict who can access raw data; record the mixture in release documentation. Do not assume a public dataset is safe or license-clean. See [Data-Centric AI](ai-data-centric.md) and [Safety, Privacy, and Reliability](ai-safety.md).
- **Poisoning, memorization, and artifacts.** Web-scale data can be gamed; repeated or adversarial content can influence behavior, and models can memorize and later emit sensitive strings—test extraction risks, filter/deduplicate, and review before release. Deleting a document from the corpus does not remove its influence from weights, so plan retention and redaction before training. Untrusted images, packages, tokenizers, or checkpoints are code-execution and supply-chain risks: pin and verify software, restrict job permissions and network egress, isolate tenants, and protect weights and optimizer states as sensitive IP.
- **Reliability.** Long jobs fail; stragglers and correlated failures are normal; silent corruption is the worst case because it wastes weeks. Invest in observability, checkpoint validation, N+1 spares, gang scheduling, preemption/spot handling, restart rehearsals, and a rollback path to a known-good checkpoint. Budget recovery time into the schedule.
- **Cost.** The cost drivers are GPU-hours at achieved MFU, idle time from data or collective stalls, restart losses, checkpoint storage/network, experiment iteration, and serving. Optimize goodput—useful training progress per dollar—not peak utilization. A slightly lower-MFU run that never loses weeks to corruption may be cheaper.

## Changed-Constraint Exercises and a Negative Result

**Negative result: repeating data is not a substitute for new tokens.** A common argument is "if we run out of unique tokens, just train more epochs." Muennighoff et al. (2023) found that for a fixed compute budget, up to four epochs of repeated data yielded negligible loss changes versus unique data in their experiments, but with further repetition the value of adding compute eventually decayed to zero; they fit a scaling law that discounts repeated tokens and excess parameters. So "scale the token count" silently changes the data-regime, and a plan that assumes fresh-token scaling while repeating the same corpus by 10× is mis-specified. The mitigation is better data curation, additional sources, or a smaller model/data budget—not more epochs of the same data.

**Exercises.** Each changes one constraint; attempt the arithmetic before reading the hint.

1. **Sequence length increases from 4K to 32K on the same node.** What changes in memory, FLOPs, and layout? *Hint:* the `5as²b` activation term grows by 64× (from 2.68 GB to about 172 GB per layer at the same `b` in the estimate); attention FLOPs grow quadratically; use FlashAttention-style kernels, activation checkpointing, and sequence/context parallelism; recompute and communication budgets change. Revisit the micro-batch and layout rather than only adding GPUs.
2. **You must train a 70B model on the same 8 × 80 GB node.** Does it fit? *Hint:* 16 B/parameter × 70B = 1,120 GB of state; full sharding across 8 gives 140 GB per GPU, already above 80 GB before activations. You need more GPUs (at least 16–32 for state/activation headroom), TP/PP/ZeRO combinations, or lower-precision/sharded optimizer states—and the communication plan must change with them.
3. **Preemption every 2 hours; a full checkpoint takes 49 seconds.** What interval minimizes expected lost work, and what is the overhead? *Hint:* `T* = sqrt(2 × 49 × 7,200) ≈ 840 s` (14 minutes); overhead ≈ 11.7% under the uniform-failure model, versus `49/600 + 600/14,400 ≈ 12.4%` at 10 minutes. With correlated failures or restart time, measure and re-tune.
4. **Adding a second node for cross-node TP drops MFU from 40% to 25%.** What do you check? *Hint:* cross-node all-reduce latency and bandwidth, NCCL transport (`NET/IB/GDRDMA` versus sockets), per-rank collective wait, stragglers, topology/NIC rails, batch size, and whether PP/FSDP/DP would move less traffic. A compute-bound model does not become faster because a collective got slower.

## Spoken Answer, Follow-Ups, and Red Flags

**Concise spoken answer (~90 seconds).** "A pretraining run is four coupled budgets: data, compute, memory, and reliability. Data mixture and unique tokens bound quality; compute is roughly `6ND` FLOPs for `N` parameters and `D` tokens; memory for mixed-precision AdamW is commonly about 16 bytes per parameter—weights, gradients, master weights, and two FP32 moments—plus activations, which dominate at long sequence lengths and large batches. I choose the parallel layout by which term doesn't fit: DDP when full state fits a GPU, FSDP/ZeRO when optimizer state, gradients, or parameters must be sharded, TP inside a fast NVLink domain for per-layer compute, and PP across nodes for models too tall for one node, with sequence parallelism for long-context activations. Training is not inference: there is no KV cache, gradients and optimizer state exist, activations must be stored for backward, the steady-state bottleneck is compute plus collectives rather than decode bandwidth, and checkpoints must carry optimizer, RNG, and data-cursor state. I would estimate memory and FLOPs and GPU-hours, then measure steady-state step time, tokens/s, and MFU after warmup, report the full configuration, and include checkpoint and failure overhead. Finally, scaling laws describe loss for a family and data regime; they don't make a 20:1 token ratio the production optimum—Llama 3 deliberately trained smaller models far beyond compute-optimal because it improved the inference budget."

**Likely follow-ups.**

- *DDP versus FSDP/ZeRO?* DDP replicates everything and all-reduces gradients; FSDP/ZeRO shards states (and at higher stages gradients and parameters) and pays with all-gathers/reduce-scatters. Pick by whether full state fits.
- *Why not TP across nodes?* Per-layer all-reduces in both forward and backward are latency-sensitive; cross-node links are slower and less reliable. TP usually stays in one NVLink domain; PP or DP crosses nodes.
- *BF16 versus FP16?* BF16 has FP32's exponent range so it rarely needs loss scaling; FP16 has more mantissa but underflows without scaling. Follow the optimizer and kernel support on your hardware.
- *MFU versus HFU?* MFU counts model FLOPs (roughly `6ND`) over elapsed time and peak; HFU counts executed hardware FLOPs including recomputation. Recompute lowers MFU while HFU can stay flat.

**Red flags.**

- "Throughput scales linearly with GPUs" with no communication, MFU, or straggler analysis.
- "Weights-only checkpoints are enough to resume training."
- "KV-cache memory is the main training bottleneck."
- "BF16 and FP16 are interchangeable, so no loss-scaling discussion is needed."
- "Chinchilla says 20 tokens per parameter, so any model trained longer is wasted compute."
- "TP across nodes is fine; the network is fast."

## Sources and Further Reading

arXiv identifiers, first-submission dates, and titles were checked against the arXiv API on 24 December 2026. Paper-reported numbers apply to the authors' setups; re-verify versions before relying on them. Hardware figures are vendor specifications as of 24 December 2026.

- [Scaling Laws for Neural Language Models](https://arxiv.org/abs/2001.08361) — Kaplan et al., 2020. Power-law loss scaling with parameters, data, and compute; compute-efficient allocation discussion.
- [Training Compute-Optimal Large Language Models](https://arxiv.org/abs/2203.15556) — Hoffmann et al., 2022. Over 400 models; compute-optimal scaling of parameters and tokens; 70B Chinchilla on 1.4T tokens.
- [Scaling Data-Constrained Language Models](https://arxiv.org/abs/2305.16264) — Muennighoff et al., 2023. Repetition, epochs, and a scaling law for data-constrained compute budgets.
- [The Llama 3 Herd of Models](https://arxiv.org/abs/2407.21783) — Llama 3 team, 2024. About 15T tokens; 405B on 15.6T tokens; ~3.8e25 FLOPs; smaller models trained beyond compute-optimal for inference budgets.
- [The FineWeb Datasets: Decanting the Web for the Finest Text Data at Scale](https://arxiv.org/abs/2406.17557) — 2024. Curation, deduplication, filtering ablations; 15T-token FineWeb and 1.3T-token FineWeb-Edu.
- [Deduplicating Training Data Makes Language Models Better](https://arxiv.org/abs/2107.06499) — Lee et al., 2021. Deduplication and language-model performance in their experiments.
- [Textbooks Are All You Need](https://arxiv.org/abs/2306.11644) — Gunasekar et al., 2023. phi-1, ~6B curated plus ~1B synthetic code tokens; reported HumanEval and MBPP results.
- [ZeRO: Memory Optimizations Toward Training Trillion Parameter Models](https://arxiv.org/abs/1910.02054) — Rajbhandari et al., 2019. Optimizer-state, gradient, and parameter sharding stages.
- [PyTorch FSDP: Experiences on Scaling Fully Sharded Data Parallel](https://arxiv.org/abs/2304.11277) — Zhao et al., 2023. FSDP sharding modes and scaling experience.
- [Megatron-LM: Training Multi-Billion Parameter Language Models Using Model Parallelism](https://arxiv.org/abs/1909.08053) — Shoeybi et al., 2019. Column/row tensor parallelism; two all-reduces forward and two backward per layer.
- [Efficient Large-Scale Language Model Training on GPU Clusters Using Megatron-LM](https://arxiv.org/abs/2104.04473) — Narayanan et al., 2021. 3D parallelism, 1F1B and interleaved pipeline schedules; 1T parameters on 3,072 A100 GPUs at 163 TFLOP/s per GPU end-to-end.
- [Reducing Activation Recomputation in Large Transformer Models](https://arxiv.org/abs/2205.05198) — Korthikanti et al., 2022. Sequence parallelism, selective activation recomputation, activation-memory formula; 54.2% MFU on a 530B model on 2,240 A100 GPUs.
- [Mixed Precision Training](https://arxiv.org/abs/1710.03740) — Micikevicius et al., 2017. FP16 mixed precision, master weights, and loss scaling.
- [FP8 Formats for Deep Learning](https://arxiv.org/abs/2209.05433) — Micikevicius et al., 2022. E4M3/E5M2 formats and FP8 training considerations.
- [MegaScale: Scaling Large Language Model Training to More Than 10,000 GPUs](https://arxiv.org/abs/2402.15627) — 2024. Production training at scale; 55.2% MFU for a 175B model on 12,288 GPUs; failures, stragglers, and observability.

For inference-side parallelism and KV memory, see [Distributed Inference and Parallelism](ai-inference-distributed.md) and [KV Cache Management](ai-inference-kv-cache.md); for post-training/RL compute, see [Reasoning, Verifiers & Modern Post-Training](ai-reasoning-post-training.md); for recurrent and hybrid training/serving kernels, see [SSM & Hybrid Model Architectures](ai-ssm-hybrid-architectures.md).
