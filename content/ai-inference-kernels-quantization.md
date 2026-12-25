# Kernel Engineering and Quantization for AI Inference

Two levers decide the cost of a token: how efficiently kernels turn GPU resources into work, and how many bytes and what numeric precision that work requires. Kernel engineering pushes achieved throughput toward the hardware ceiling; quantization cuts the bytes moved and, on some hardware, unlocks faster matrix-multiply modes. This chapter covers both through the prefill/decode split.

It builds on the roofline and byte arithmetic in [Napkin Math](ai-inference-napkin-math.md) and assumes the engine structures described in [Inference Engine Surgery](ai-inference-engine-surgery.md). It pairs with [KV Cache Management](ai-inference-kv-cache.md) for cache-level quantization and with [Observability and Profiling](ai-inference-observability-profiling.md) for measuring any kernel or format change; the [overview](ai-inference-overview.md) places the chapters in sequence.

## Table of Contents

1. [Why Kernels and Numeric Formats Decide Cost](#why-kernels-and-numeric-formats-decide-cost)
2. [Inside the GPU Execution Hierarchy](#inside-the-gpu-execution-hierarchy)
3. [GEMM and Attention Kernels](#gemm-and-attention-kernels)
4. [Fused Operators and PagedAttention](#fused-operators-and-pagedattention)
5. [CUDA Triton and CUTLASS](#cuda-triton-and-cutlass)
6. [Prefill and Decode Kernel Behavior](#prefill-and-decode-kernel-behavior)
7. [Quantization Formats and Notation](#quantization-formats-and-notation)
8. [Worked Byte Size Example](#worked-byte-size-example)
9. [Quantization Methods Compared](#quantization-methods-compared)
10. [Calibration and Accuracy Evaluation](#calibration-and-accuracy-evaluation)
11. [Kernel Support Dequantization and Pitfalls](#kernel-support-dequantization-and-pitfalls)
12. [Lab and Shipping Checklist](#lab-and-shipping-checklist)
13. [Practice Questions](#practice-questions)
14. [Sources and Further Reading](#sources-and-further-reading)

## Why Kernels and Numeric Formats Decide Cost

A forward pass is mostly matrix multiplications, attention, and element-wise operations executed as GPU kernels. Two implementations of the same math can differ several-fold in wall-clock time: one keeps Tensor Cores fed from on-chip memory, the other waits on HBM or launches thousands of tiny kernels. Quantization stores weights in eight or four bits instead of sixteen, cutting the bytes read each decode step and sometimes enabling faster Tensor Core modes, at the cost of approximation error and kernel-coverage risk.

The roofline from [Napkin Math](ai-inference-napkin-math.md) frames the trade: arithmetic intensity is FLOPs per byte moved, and a workload below the ridge point (peak FLOPs/s divided by peak bandwidth) is memory-bound. **Prefill** processes many prompt tokens per weight read and is usually compute-bound; **decode** rereads every weight per step and is usually memory-bandwidth-bound. Kernel engineering helps both. Weight-only quantization mainly attacks decode weight bandwidth and capacity, while W8A8 formats (INT8 or FP8 weights and activations) can also cut compute time on hardware and kernels that support them. A quantized model with a poor dequantization kernel can be slower than tuned BF16.

## Inside the GPU Execution Hierarchy

An NVIDIA data-center GPU is organized around **streaming multiprocessors (SMs)**. Each SM runs groups of threads called **warps** (32 threads on NVIDIA hardware); a **thread block** contains one or more warps, and a kernel launch is a **grid** of blocks. Threads execute in SIMT style with specialized units: Tensor Cores for matrix multiply-accumulate, vector units, and transcendental units. Performance depends on keeping enough warps resident to hide memory latency without exhausting registers or shared memory.

```mermaid
flowchart LR
    HBM["HBM global memory, tens of GB at TB/s"] -->|"load tiles"| L2["L2 cache, tens of MB"]
    L2 -->|"load tiles"| SRAM["Shared memory and registers per SM"]
    SRAM --> TC["Tensor Cores and vector units"]
    TC -->|"accumulate"| SRAM
    SRAM -->|"store output tiles"| HBM
```

The hierarchy trades capacity for speed: registers are fastest and smallest; shared memory and L1 are fast and explicitly managed; L2 is larger and shared across SMs; HBM is large and far slower per byte than on-chip storage. NVIDIA's Hopper tuning guide lists the H100 (compute capability 9.0) as having 64K 32-bit registers per SM (up to 255 per thread), 228 KB of shared memory per SM (227 KB maximum per block), a 50 MB L2 cache, and 256 KB of unified L1/shared memory. It also describes the Tensor Memory Accelerator (TMA) for asynchronous global-to-shared tensor transfers and thread-block clusters that can access each other's shared memory — primitives behind modern GEMM and attention kernels.

NVIDIA's published H100 SXM specifications list 80 GB of HBM3 at 3.35 TB/s, about 990 dense BF16/FP16 Tensor Core TFLOPS (0.99 PFLOPS) and roughly 1,979 dense FP8 TFLOPS (1.979 PFLOPS); the product page quotes 1,979 and 3,958 TFLOPS "with sparsity". Other listed ceilings are 900 GB/s NVLink and up to 700 W TDP. Treat these as nominal ceilings. The ratio gives an approximate ridge point near 295 FLOPs/byte for dense BF16 and 590 for dense FP8; real kernels reach a fraction of peak, so effective ridges are higher — use these to classify bottlenecks, not predict latency.

Three consequences follow. **Tiling** keeps a working set on chip so each loaded value feeds many multiply-adds; GEMM kernels are engineered tile schedules. **Occupancy** trades resident warps against registers and shared memory: more warps hide latency, though some fast kernels use fewer warps with more resources. **Launch overhead** matters when a step becomes thousands of tiny kernels. CUDA Graphs record a sequence of launches and replay it to cut host overhead, fusion cuts launches and memory traffic, and persistent kernels loop over tiles in one launch.

## GEMM and Attention Kernels

**GEMM** accounts for most weights and FLOPs: Q/K/V/output projections, feed-forward up/gate/down projections, and the language-model head. A linear layer multiplies activations `(tokens × hidden)` by weights `(hidden × output)`. In prefill, `tokens` is the prompt length and the operation is a large, compute-friendly GEMM; in decode, `tokens` is the batch and it becomes a skinny GEMM or near-GEMV. Vendor libraries such as cuBLAS and template libraries such as CUTLASS provide tuned families; engines add fused epilogues and grouped-expert kernels for MoE. Fast GEMMs tile the output, stage operands through shared memory, issue Tensor Core multiply-adds, and write the epilogue once.

**Attention** is the other distinctive kernel. For a query block it computes `S = QKᵀ / √d`, applies row-wise softmax over keys, and multiplies by values, `O = softmax(S)V`. A naive implementation materializes full `T × T` score and probability matrices in HBM. For 8,192 tokens, one head's BF16 score matrix is `8192² × 2 bytes = 128 MiB`; across heads and layers, writing and rereading those intermediates dominates even though the FLOPs are a small part of a long-context pass.

**FlashAttention** is an IO-aware, *exact* attention algorithm: it tiles queries, keys, and values into blocks that fit on-chip SRAM, computes softmax block by block with a running rescale, and never materializes the full score matrix in HBM. The original paper (Dao et al., 2022) reports fewer HBM accesses, memory growing linearly rather than quadratically in sequence length, and training speedups over optimized baselines. FlashAttention-2 (2023) improves work partitioning across thread blocks and warps, reporting 50–73% of theoretical peak FLOPs/s on A100 for attention; FlashAttention-3 (2024) targets Hopper asynchrony (TMA, warp specialization) and FP8. Speedups are hardware-, shape-, and version-specific; the durable idea is eliminating unnecessary HBM traffic.

The enabling algebra is **online softmax**. Softmax needs the row maximum and sum before normalizing, but both can be maintained incrementally as key/value blocks stream past. The pseudocode below shows the recurrence for one query row, with `m` the running maximum, `l` the running sum of exponentials, and `acc` the unnormalized weighted values. It assumes `zeros`, `exp`, `q`, `kv_blocks`, and `scale` are already defined; it is illustrative pseudocode rather than a runnable kernel.

```python
# Illustrative pseudocode: online-softmax recurrence for one query row over KV blocks.
m, l, acc = float("-inf"), 0.0, zeros(d_head)
for K_blk, V_blk in kv_blocks:
    scores = (q @ K_blk.T) * scale          # scores for this block
    m_new = max(m, scores.max())            # running maximum
    alpha = exp(m - m_new)                  # rescale previous state
    P = exp(scores - m_new)                 # unnormalized probabilities
    l = alpha * l + P.sum()
    acc = alpha * acc + P @ V_blk
    m = m_new
out = acc / l
```

This is mathematically identical to full softmax, reorganized for numerical stability and block locality. The same associativity enables **FlashDecoding** for decode. With query length typically one, FlashAttention-style kernels parallelize over query blocks and batch; at small batch and long context there may be too few blocks to occupy the GPU. FlashDecoding splits keys and values into chunks, computes partial attention per split in parallel while writing one log-sum-exp scalar per row per split, then combines partials with a weighted reduction. The authors report up to 8× faster generation for very long sequences in their benchmarks, noting gains depend on context length and batch. The extra partials and reduction pay off when decode attention is a large share of a long-context request at small batch.

## Fused Operators and PagedAttention

**Fusing** computes several logically separate operations in one kernel so intermediates stay in registers or shared memory: GEMM plus bias and activation; RMSNorm plus residual add; rotary embeddings folded into the QKV path; SwiGLU's gate, activation, and multiply; FlashAttention's score, softmax, and value product; and fused MoE kernels combining routing, permutation, grouped GEMMs, and combine. Fusion cuts kernel launches and HBM traffic, which matters most for memory-bound decode. The costs are real: larger kernels can spill registers or reduce occupancy, are harder to tune and debug, and produce slightly different floating-point results from unfused reference code. Fuse for measured bottlenecks.

**PagedAttention** is both a memory-management abstraction and a kernel interface. vLLM's original design divides each sequence's KV cache into fixed-size blocks; a *block table* maps logical to physical blocks, which need not be contiguous. The attention kernel receives those mappings and fetches K/V blocks by physical block index instead of assuming one contiguous tensor per sequence. The paper describes the kernel fetching KV blocks separately during block-wise attention, and notes kernels see only physical block IDs, not the sharing patterns managed above them. Block size is a kernel tradeoff: more tokens per block let the kernel process more KV positions in parallel and can reduce latency, while increasing internal fragmentation in the last block. The original design uses conventional self-attention for prefill and PagedAttention for decode; modern engines pair paged layouts with tiled FlashAttention-style, FlashInfer, or custom kernels, but the interface persists. Allocation, eviction, sharing, and copy-on-write belong to [KV Cache Management](ai-inference-kv-cache.md).

## CUDA Triton and CUTLASS

Kernel authoring spans three layers. **CUDA C++** gives explicit threads, warps, shared memory, and PTX intrinsics; vendor libraries (cuBLAS, cuDNN) cover standard operators, while custom CUDA is reserved for flagship or unusual kernels at the cost of a steep learning curve and architecture-specific tuning. **Triton** is a Python-like tile-level language and compiler using block programs, `tl.dot`, and automatic shared-memory management; it is fast to write and vary for fused attention, normalization, dequantization, and MoE kernels, with less low-level control than CUDA. **CUTLASS** supplies CUDA C++ template abstractions for GEMM and related kernels plus CuTe layout and data-movement abstractions; as of 24 December 2026 its README lists FP8 E4M3/E5M2, block-scaled NVFP4 and OCP MXFP4/MXFP6/MXFP8, narrow 4- and 8-bit integer, and binary types across supported NVIDIA architectures, with coverage depending on version and GPU.

Triton's official fused-attention tutorial is a readable bridge; production engines mix vendor libraries or CUTLASS for GEMM with Triton or CUDA for attention, dequantization, sampling, and MoE. Verify that the intended kernel is chosen at runtime and is faster at your batch and sequence shapes.

## Prefill and Decode Kernel Behavior

| Property | Prefill | Decode |
|---|---|---|
| Work per step | All prompt tokens; large GEMMs and `T × T` attention | One token per active sequence; skinny GEMMs and attention over cached KV |
| Arithmetic intensity | High for long enough prompts | Low at small batch; grows with batch size |
| Usual binding resource | Tensor Core compute for projections; attention traffic/compute for long prompts | HBM bandwidth reading weights and KV cache; launch overhead at small batch |
| Parallelism | Across query blocks, heads, batch; causal masking reduces later work | Across batch and heads; FlashDecoding adds KV-sequence splits for long context |
| Kernel priorities | Efficient GEMMs, tiled FlashAttention, chunked prefill, prefix-cache reuse | Fused dequant-GEMM, weight and KV quantization, paged KV access, CUDA Graphs, larger batch |
| What slows it | Long prompts, no prefix reuse, small prefill chunks, unfused attention paths | Reading weights and KV, low batch, many launches, collectives, KV pressure |

Two ideal anchors, ignoring attention, communication, and overhead: a 70B dense model needs about `2 × 70 × 10⁹ = 140 GFLOP` per token for its weights. A 1,000-token prefill is about 140 TFLOP; on four H100 SXM GPUs with roughly 3.96 dense BF16 PFLOPS aggregate, the ideal compute floor is near 35 ms. One decode step reads about 140 GB of BF16 weights; at 4 × 3.35 = 13.4 TB/s aggregate nominal bandwidth, the ideal weight-read floor is about 10.4 ms, while compute needs only about 0.035 ms at batch 1. Decode at small batch is therefore memory-bound, and batching — amortizing one weight read across sequences — is the primary throughput lever. Prefill-focused work such as FlashAttention moves TTFT more than TPOT. What **weight quantization** moves is a bottleneck prediction, not a universal rule:

- **Weight-only formats** (typically W4A16: 4-bit weights, 16-bit activations, as in GPTQ/AWQ) shrink stored and read weight bytes — the worked table below puts a group-128 INT4 scheme at 37.2 GB versus 140 GB for BF16, about 3.8× smaller — but still compute in BF16/FP16, so the decode gain depends on a kernel that fuses dequantization (unpack, apply scales/zeros, convert) into the GEMM and on the step being weight-bandwidth-bound. In that regime fewer weight bytes can lower TPOT; metadata, unquantized tensors, KV reads, and collective latency dilute the gain. Prefill remains a compute-bound BF16/FP16 GEMM that also has to unpack and scale the weights, so weight-only quantization usually does little for TTFT, can add dequantization overhead, and its decode advantage shrinks or reverses as batch grows into the compute-bound crossover (roughly batch 78 in the ideal 70B model; see the worked table below).
- **W8A8 formats** (8-bit weights and activations, INT8 or FP8) also halve weight bytes versus BF16 (70.0 GB for 70B; the worked table's ideal weight-read floor falls from 10.4 ms to about 5.2 ms) and, where the hardware and kernels support the precision, run GEMMs on faster lower-precision Tensor Cores. That makes them a candidate for **compute-bound prefill** as well as decode: with a supported FP8 path on Hopper-or-newer hardware, dense peak is roughly double BF16 (about 1,979 versus 989 TFLOPS on H100 SXM), so compute-bound prefill TTFT can improve; INT8 W8A8 uses INT8 Tensor Cores (Ampere and newer) and often needs calibration or smoothing for activation outliers, such as SmoothQuant-style per-channel smoothing. Both are conditional on supported kernels, hardware, and shapes: attention, norms, embeddings, and layers kept in higher precision may not speed up; small or awkward GEMM shapes may underutilize Tensor Cores or fall back; and accuracy after calibration must pass your quality gates (see [Calibration and Accuracy Evaluation](#calibration-and-accuracy-evaluation)) before any latency gain counts.

Tie every TPOT/TTFT claim to a benchmark at the production batch and context mix or to an explicit bottleneck analysis, and confirm the profiler shows the expected quantized kernel rather than a BF16 fallback. A weight-only checkpoint can cut TPOT while leaving TTFT flat or worse; a W8A8 format can cut compute-bound prefill TTFT and still show little decode gain if KV reads, collectives, or launch overhead dominate the step. [Observability and Profiling](ai-inference-observability-profiling.md) and [Optimization Playbook](ai-inference-optimization.md) cover measuring and sequencing these changes.

## Quantization Formats and Notation

Quantization maps high-precision numbers to a smaller representation plus metadata for scale. `W4A16` means 4-bit weights and 16-bit activations: each weight is packed into four bits, then dequantized to FP16 or BF16 for the multiply. `W8A8` means 8-bit weights and activations computed with INT8 or FP8 matrix instructions, typically accumulated in wider precision. Bit width alone does not determine speed; the format must match Tensor Core support and the kernel must fuse unpacking and scaling.

| Format | Bits | Notes and hardware requirements |
|---|---|---|
| **BF16 / FP16** | 16 | Baseline serving precision on NVIDIA Tensor Cores since Ampere; BF16 has FP32-like range, FP16 more mantissa |
| **FP8 E4M3 / E5M2** | 8 | 4-bit exponent with 3-bit mantissa, or 5-bit exponent with 2-bit mantissa; needs scaling to fit range. Native FP8 Tensor Cores on Hopper and newer; Ampere-class A100 has no native FP8 path |
| **INT8** | 8 | W8A8 or W8A16 with scales; INT8 Tensor Cores on Ampere and newer; activation outliers make W8A8 harder than weight-only quantization |
| **INT4** | 4 (0.5 B ideal) | Usually W4A16 with group scales/zeros, dequantized into FP16/BF16 GEMMs; packed layouts vary by engine. Higher accuracy and kernel risk |
| **FP4 block-scaled** | 4 plus block scales | NVIDIA NVFP4 and OCP MXFP4/MXFP6/MXFP8 in newer CUTLASS and hardware; micro-scaling improves accuracy, but support is architecture-, library-, and engine-specific as of 24 December 2026 |

**Granularity** matters as much as bit width. Per-tensor scaling uses one scale per matrix; per-channel scaling one per output row or column; group-wise or block-wise scaling one per small group (commonly 32, 64, or 128 elements), tracking local ranges better at the cost of metadata. A group-wise W4A16 scheme with group 128 and FP16 scale plus zero stores `0.5 + 4/128 = 0.53125` bytes per weight, about 6% over ideal 0.5; group 64 costs `0.5 + 4/64 = 0.5625`. Metadata, packing alignment, and layers kept at higher precision all affect real checkpoint size.

Quantization can also target the **KV cache**, written once per token per layer and read on every later decode step. FP8 halves its bytes. vLLM's docs as of 24 December 2026 support `fp8_e4m3` and `fp8_e5m2` KV cache with per-tensor scales, or per-attention-head scales using the FlashAttention backend and calibration via llm-compressor, noting uncalibrated scales default to 1.0. With the FlashAttention 3 backend and FP8 KV cache, attention runs in the FP8 domain and queries are quantized too. Lower-bit research — KIVI (2-bit, per-channel keys, per-token values) and KVQuant (3-bit, per-channel and pre-RoPE keys, non-uniform types, outlier isolation) — reports strong results on evaluated models but needs custom kernels and careful evaluation; treat these as research-grade until validated for your model and context lengths.

```mermaid
flowchart TD
    A["Start from the bottleneck and hardware"] --> B{"Weights, KV, or compute bound"}
    B -->|"Decode bandwidth or weight footprint"| C["Consider W4A16 or FP8 W8A8 on supported GPUs"]
    B -->|"Long context KV capacity"| D["Consider FP8 KV cache with calibration"]
    B -->|"Prefill compute bound"| E["First improve kernels and GEMM shapes, then FP8"]
    C --> F{"Engine and kernel support confirmed"}
    D --> F
    E --> F
    F -->|"No"| G["Pick a supported format or keep BF16 fallback"]
    F -->|"Yes"| H["Calibrate, then evaluate task quality against BF16"]
    H --> I{"Meets quality and latency gates at production load"}
    I -->|"No"| G
    I -->|"Yes"| J["Canary, monitor, and keep rollback"]
```

## Worked Byte Size Example

*Illustrative: a 70B dense model with 70 × 10⁹ parameters. Byte counts are decimal (1 GB = 10⁹ B); GiB conversions are shown for intuition. Exclude KV cache, activations, workspace, alignment padding, and any layers kept at higher precision unless noted.*

| Representation | Bytes per weight | Weight storage for 70B | Notes |
|---|---|---|---|
| BF16 / FP16 | 2 | 140.0 GB (130.4 GiB) | Baseline; on 80 GB H100 SXM needs at least two GPUs by capacity alone |
| FP8 / INT8 | 1 | 70.0 GB (65.2 GiB) | Plus scales; little headroom on a single 80 GB GPU once KV, activations, and workspace are added |
| INT4 W4A16, group 128, FP16 scale and zero | 0.53125 | 37.2 GB (34.6 GiB) | Plus any unquantized tensors (norms, embeddings/head if kept higher, biases, alignment) |
| INT4 W4A16, group 128, FP16 scale only | 0.515625 | 36.1 GB (33.6 GiB) | Symmetric scheme; metadata overhead still counts |
| INT4 W4A16, group 64, FP16 scale and zero | 0.5625 | 39.4 GB (36.7 GiB) | Finer groups usually help accuracy but grow metadata |

Now convert weight bytes to ideal decode-step time for tensor parallelism across four H100 SXM GPUs (nominal aggregate bandwidth 13.4 TB/s; each step reads all weights once and shares them across the batch):

| Representation | Weight bytes read per step | Ideal weight-read floor | Crossing to compute-bound in this ideal model |
|---|---|---|---|
| BF16 | 140.0 GB | ≈ 10.45 ms | Batch ≈ 295 |
| FP8 W8A8 | 70.0 GB | ≈ 5.22 ms | Batch ≈ 295 |
| INT4 W4A16 (37.2 GB, BF16 compute) | 37.2 GB | ≈ 2.78 ms | Batch ≈ 78 |

The batch crossing uses arithmetic intensity: BF16 is `B` FLOPs/byte against a ridge near 295; FP8 roughly doubles peak compute and halves weight bytes, so `2B` against ~590 still crosses near 295; W4A16 halves bytes again but computes in BF16, so `3.76B` against ~295 crosses near batch 78. Achieved bandwidth and compute, attention and KV traffic, collectives, launch overhead, and dequant ALU work shift these numbers. At typical batch sizes decode remains memory-bound even in BF16, while W4A16 can approach compute-bound territory much sooner, where dequant overhead hurts. These floors are sanity checks, not TPOT predictions. Capacity also differs: on four 80 GB H100s (320 GB total), BF16 weights at 140 GB leave 180 GB for KV and activations, FP8 at 70 GB leaves 250 GB, and INT4 at 37.2 GB leaves roughly 283 GB before overhead.

For the KV illustration used in the Observability and Profiling chapter: with 80 layers, 8 KV heads, head dimension 128, and BF16 KV, one token costs `2 × 80 × 8 × 128 × 2 = 327,680 B = 0.3125 MiB`; FP8 KV halves that to ~0.156 MiB, and 4-bit KV would be ~0.078 MiB before scales. At 128k tokens, BF16 KV is about 40 GiB per sequence versus about 20 GiB at FP8; KV capacity is covered in [KV Cache Management](ai-inference-kv-cache.md).

## Quantization Methods Compared

Methods differ in what they quantize (weights only, weights and activations, or KV cache), how they choose scales, what calibration they need, and which kernels consume the result.

| Method | What is quantized | Calibration and mechanism | Serving notes |
|---|---|---|---|
| **SmoothQuant** (2022) | Weights and activations, INT8 W8A8 | Training-free; offline calibration selects per-channel smoothing factors that migrate activation outliers into weights via an equivalent transformation | Enables INT8 Tensor Core GEMMs for all matrix multiplications; authors report up to 1.56× speedup and 2× memory reduction with negligible accuracy loss on evaluated models. Needs a W8A8 path and calibration |
| **GPTQ** (2022) | Weights only, typically 3–4 bit (W4A16/W3A16) | One-shot, layer-by-layer post-training quantization using approximate second-order (Hessian) information from calibration data; group-wise scales/zeros | GPU dequantization kernels. Authors report quantizing 175B in about four GPU hours with negligible degradation at 3–4 bits on evaluated models, and end-to-end FP16 speedups around 3.25× on A100 and 4.5× on A6000 in their 2022 setup. Accuracy varies by model, group size, and data |
| **AWQ** (2023) | Weights only, W4A16 | Activation-aware: offline activation statistics identify salient weight channels, and per-channel scaling protects them; authors find protecting roughly 1% of salient weights greatly reduces error, with no backpropagation or reconstruction | TinyChat kernels; authors report over 3× speedup over the Hugging Face FP16 implementation on desktop and mobile GPUs and strong generalization in their evaluation. Widely supported as of 24 December 2026 |
| **GGUF / llama.cpp quantizer** | Weights at mixed bit widths (for example Q4_K_M, Q5_K_M, Q8_0) | GGUF is a single-file binary container for GGML models with key-value metadata; llama.cpp's quantizer converts a high-precision GGUF into quantized tensors, optionally using an importance matrix from calibration data | Targets llama.cpp/GGML runtimes on CPUs and consumer GPUs; support in GPU serving engines varies. Not interchangeable with CUDA-packed W4A16 checkpoints; measure perplexity/KL divergence and task quality on the target runtime |
| **NF4 / QLoRA** (2023) | Frozen base weights in 4-bit NormalFloat; LoRA adapters trained in higher precision | NF4 targets normally distributed weights; QLoRA adds double quantization of constants and paged optimizers for fine-tuning under memory limits | QLoRA is a fine-tuning method, not a serving-speed guarantee. bitsandbytes supports 4-bit inference, but NF4 typically dequantizes for compute and may be slower than optimized W4A16 kernels; merge adapters or serve them alongside the frozen base |

**KV-cache quantization** composes with weight quantization. FP8 KV cache is the common production option as of 24 December 2026; vLLM's `kv_cache_dtype` supports `auto`, `fp8_e4m3`, and `fp8_e5m2`, with optional per-attention-head scaling and calibration, and `--kv-cache-dtype-skip-layers` leaves sensitive layers such as sliding-window attention in native precision. Lower-bit methods (KIVI, KVQuant, and newer block-scaled formats mentioned in vLLM's docs for dense MLA models on newer hardware) exist, but custom kernels, model-specific scale schemes, and accuracy risk put many in the research or early-adoption bucket. KV quantization reduces capacity pressure and KV bytes read per decode step; accuracy risk is highest on long contexts, retrieval-heavy workloads, and layers whose keys carry strong outliers.

## Calibration and Accuracy Evaluation

**Calibration** estimates ranges, scales, or reconstruction parameters from data. GPTQ-style methods use calibration samples to build layer-wise Hessian approximations and quantize sequentially; AWQ collects activation statistics to choose salient channels; SmoothQuant picks smoothing factors; llama.cpp's quantizer can use an importance matrix; FP8 KV per-head scaling uses calibration via llm-compressor. A small calibration set — commonly tens to a few hundred representative samples — suffices, but its *composition* matters: language, domain, chat template, prompt lengths, system prompts, code/math/reasoning content, and long-context samples should resemble production. Calibrating on short English chat and deploying on long code or multilingual prompts can shift activation ranges. Keep calibration data disjoint from evaluation data, and version the recipe with the checkpoint.

**Accuracy evaluation** compares the quantized artifact against the BF16/FP16 baseline of the same model, tokenizer, and chat template, on production-like prompts. Perplexity and KL divergence are sensitive, cheap checks — llama.cpp's quantize documentation uses them — but not sufficient: a model can show small perplexity change and still regress on code execution, tool-call formatting, long-context retrieval, arithmetic, refusal behavior, or non-English tasks. Build a layered gate:

- **Intrinsic:** perplexity or KL divergence versus baseline on held-out text.
- **Task level:** reasoning, math, coding, instruction-following, summarization, and structured-output validity with exact-match or execution checks; slice by task, not one average.
- **Context and robustness:** long-context QA, multi-turn consistency, and retrieval from thousands of tokens, plus multiple seeds/settings and deterministic checks paired with LLM-as-judge scores.
- **Production:** shadow or canary live traffic; monitor task success, refusal/format-error rates, retries, and length cutoffs; keep the prior precision runnable for rollback.

Set acceptance thresholds in advance. Cherry-picked prompts, calibration leakage into evaluation, or reporting only the mean can each hide a product-level regression. Quantization error is model-, layer-, and data-dependent; published results show a method *can* work, not that your model will pass.

## Kernel Support Dequantization and Pitfalls

**Format support is a three-way match** between checkpoint, engine kernel backend, and GPU. An AWQ checkpoint on an engine without AWQ kernels may fail to load, fall back to a slow generic path, or dequantize to BF16 at load — saving disk size but not decode bandwidth. FP8 needs Hopper-class or newer Tensor Cores for the fast path; INT8 paths differ across Ampere, Hopper, and newer parts; block-scaled FP4 types are newer and architecture-specific. Confirm that profiling shows the expected fused quantized kernels and that TTFT/TPOT and memory match expectations, not merely that the model starts.

**Dequantization overhead is the hidden tax of weight-only formats.** W4A16 stores weights packed and must unpack them, apply scales/zeros, and convert to FP16/BF16 before Tensor Core multiply. A fused dequant-GEMM kernel can hide that work while the step is bandwidth-bound, because ALUs are otherwise idle. As batch grows and the step becomes compute-bound (roughly batch 78 in the ideal 70B model, sooner with less efficient kernels), unpacking and scaling compete for issue slots and can erase the bandwidth win. W4A16 is therefore primarily a decode optimization: prefill is usually compute-bound and may see little gain or even a slowdown. GPTQ/AWQ speedup claims reflect specific models, batch regimes, and kernels; optimized kernels (Marlin-style in some engines, vendor-specific INT4 paths) matter as much as the algorithm.

**Pitfalls to avoid**

- **Assuming bit width equals speedup.** Four-bit weights do not halve TPOT unless the fused kernel is efficient and the workload is bandwidth-bound; measure with [Observability and Profiling](ai-inference-observability-profiling.md).
- **Forgetting metadata and unquantized layers.** Scale/zero overhead, embeddings, the LM head, norms, biases, and alignment all count; real checkpoints exceed ideal `params × bits / 8`.
- **Benchmarking at one batch size or on the calibration distribution.** A W4A16 win at batch 8 can shrink or reverse at batch 64; evaluate the production batch and length mix on held-out, in-domain and out-of-domain tasks, including long context when KV is quantized.
- **Using FP8 or INT8 without respecting scaling.** Overflow, underflow, or outlier channels can cause NaNs or quality cliffs; E4M3's range is narrower than E5M2's.
- **Changing weights and KV together, or mistaking NF4/QLoRA or GGUF for drop-in GPU serving formats.** Change one factor at a time; QLoRA targets fine-tuning memory and NF4 inference is typically slower than optimized W4A16; GGUF is a container for GGML runtimes, not interchangeable with an AWQ or GPTQ CUDA checkpoint.
- **Forgetting reruns and rollback.** Kernel and quantization changes affect numerics; rerun the quality gate, canary on a replica, and keep prior precision artifacts available.

## Lab and Shipping Checklist

### Lab Exercises

1. **Compute the byte and floor table yourself.** Reproduce the worked example's arithmetic for group size 64 and FP8 KV, and compare the ideal decode floor with measured TPOT at batch 1 and 32; explain the gap with achieved bandwidth, attention, collectives, and launch overhead.
2. **Inspect FlashAttention in Triton.** Run the fused-attention tutorial against a PyTorch scaled-dot-product-attention baseline, varying sequence length (short to several thousand tokens), causal versus non-causal, and batch. Note when the tiled kernel wins and why decode-shaped work needs FlashDecoding-style splits.
3. **Profile one kernel, then run a quantization bake-off.** Use Nsight Compute on a dominant GEMM or attention kernel for speed-of-light, memory workload, occupancy, and roofline. Then compare BF16, FP8 if supported, and a W4A16 checkpoint (AWQ or GPTQ) on the same prompts and load, recording checkpoint size, TTFT/TPOT at low and high batch, memory, accuracy, and whether the expected quantized kernels ran; add FP8 KV with and without calibration plus a long-context slice.

### Shipping Checklist

- [ ] The change targets a measured bottleneck: weight bandwidth or capacity for quantization, compute or launch overhead for kernels.
- [ ] Hardware, engine version, and kernel backend support the format; a profiler confirms the fused/quantized path is active.
- [ ] Weight bytes, metadata, unquantized layers, KV bytes, activations, and workspace are accounted for at the target batch and context length.
- [ ] Calibration data is representative, versioned, and disjoint from evaluation; quality gates cover task, long-context, and structured-output checks against BF16/FP16.
- [ ] Latency and goodput are measured at production-like batch and length mix, with prefill and decode effects reported separately; rollout is a canary or shadow with monitoring for format errors, refusals, retries, NaNs, and a tested rollback.
- [ ] Model revision, quantization recipe, calibration set, kernel backend, and flags are recorded. See [Optimization Playbook](ai-inference-optimization.md) and [MLOps for ML and LLM Systems](ai-mlops.md).

## Practice Questions

1. **Why is decode memory-bandwidth-bound while prefill is usually compute-bound? Use the 70B example.** Give both ideal floors and say what the gap to measured latency represents.
2. **Explain FlashAttention without saying "it is faster."** Cover tiling, online softmax, what is not materialized in HBM, exactness, and why wins depend on shape and hardware.
3. **When does FlashDecoding matter, and what does it cost?** Explain the parallelism gap at decode, KV splitting, per-split log-sum-exp, and the final reduction.
4. **A 70B model moves from BF16 to W4A16 with group 128 and FP16 scales/zeros. Estimate checkpoint size and explain why decode may not get 4× faster.** Account for metadata, unquantized tensors, dequant overhead, KV traffic, collectives, and the compute-bound crossover.
5. **Your FP8 KV cache passes short chat but fails long-context retrieval. What would you examine and change?** Discuss calibration and per-head scales, sensitive or sliding-window layers, FP8 attention with quantized queries, and fallback to BF16 KV for those workloads.

**Capstone tie-in:** take a capstone or production system and add a kernel and a quantization decision: compute weight and KV bytes for your model and GPU, identify prefill versus decode limits, choose one kernel optimization and one numeric format, name the matching kernels and fallback, and define the quality and latency gates before rollout.

## Sources and Further Reading

Reported speedups and accuracy claims reflect the authors' models, hardware, and benchmarks; tool support changes with version and GPU, so verify capabilities against the engine and hardware you run.

- **[FlashAttention: Fast and Memory-Efficient Exact Attention with IO-Awareness](https://arxiv.org/abs/2205.14135)** — Dao et al., 2022: tiling, online softmax, exact IO-aware attention.
- **[FlashDecoding for Long-Context Inference](https://crfm.stanford.edu/2023/10/12/flashdecoding.html)** — KV splits for decode, partial attention with log-sum-exp, final reduction.
- **[Efficient Memory Management for Large Language Model Serving with PagedAttention](https://arxiv.org/abs/2309.06180)** — Kwon et al., 2023: KV blocks, block tables, block-wise attention over non-contiguous blocks.
- **[Triton fused attention tutorial](https://triton-lang.org/main/getting-started/tutorials/06-fused-attention.html)** — worked tiled FlashAttention with online softmax state, causal masking, and FP8 on newer GPUs.
- **[GPTQ: Accurate Post-Training Quantization for Generative Pre-trained Transformers](https://arxiv.org/abs/2210.17323)** — Frantar et al., 2022: one-shot layer-wise weight quantization with approximate second-order information.
- **[AWQ: Activation-aware Weight Quantization for LLM Compression and Acceleration](https://arxiv.org/abs/2306.00978)** — Lin et al., 2023: activation-aware per-channel scaling, W4A16, TinyChat kernels.
- **[SmoothQuant: Accurate and Efficient Post-Training Quantization for Large Language Models](https://arxiv.org/abs/2211.10438)** — Xiao et al., 2022: training-free W8A8 INT8 via per-channel smoothing scales and calibration.
