# Inference Engine Surgery — Building, Reading, and Modifying LLM Serving Engines

An inference engine turns an API request into scheduled GPU work: tokenize, admit, batch, allocate key–value (KV) cache, run prefill or decode, sample, and stream. **Engine surgery** is tracing that path, instrumenting its decisions, changing one mechanism, and proving the change under a stated service-level objective (SLO). Building a small engine first makes the design of production engines legible: this chapter builds a runnable toy engine and then reads how vLLM and SGLang make the same decisions at scale.

**Prerequisites and next steps.** This chapter builds on [Life of an LLM Call](ai-inference-life-of-a-call.md) for the request path and introduces the paged KV memory that [KV Cache Management](ai-inference-kv-cache.md) examines in depth. [Scheduling, Batching & Concurrency](ai-inference-scheduling-concurrency.md) puts these mechanisms to work, and the [overview](ai-inference-overview.md) maps the full chapter sequence.

Engine internals move quickly. The engine-specific sections ("Inside vLLM", "Inside SGLang", and "The Rest of the Engine Landscape") are kept as an optional appendix snapshot checked 24 December 2026: details attributed there to vLLM, SGLang, and other engines follow their published documentation and source as of that date; pin the release you deploy, and re-check names, defaults, and flags against it.

## Table of Contents

1. [What Engine Surgery Means](#what-engine-surgery-means)
2. [The Minimal Engine](#the-minimal-engine)
3. [A Runnable Toy Engine](#a-runnable-toy-engine)
4. [Doing Surgery](#doing-surgery)
5. [Failure Modes and Anti-Patterns](#failure-modes-and-anti-patterns)
6. [Lab and Diagnostic Checklist](#lab-and-diagnostic-checklist)
7. [Optional Appendix: Engine Internals and Landscape (snapshot checked 24 December 2026)](#optional-appendix-engine-internals-and-landscape-snapshot-checked-24-december-2026)
    - [Inside vLLM](#inside-vllm)
    - [Inside SGLang](#inside-sglang)
    - [The Rest of the Engine Landscape](#the-rest-of-the-engine-landscape)
8. [Practice Questions](#practice-questions)
9. [Sources and Further Reading](#sources-and-further-reading)

---

## What Engine Surgery Means

A checkpoint is weights plus a forward function. An engine adds admission, scheduling, paged KV memory, prefix reuse, sampling, streaming, and cancellation. Surgery changes that machinery without guessing:

| Mode | Question | In the toy engine | In a production engine |
|---|---|---|---|
| **Trace** | What happens to one request? | Print each `step()` decision | Correlate one request ID across API, scheduler, worker, stream |
| **Instrument** | Where do time, memory, and budget go? | Count tokens, blocks, queue depth | Engine and per-request metrics, traces, profilers |
| **Modify** | What if one policy changes? | Add chunked prefill, prefix sharing, new queue order | Tune flags; then patch a pinned fork with tests |
| **Benchmark** | Did it help at the SLO? | Compare first-token step and block high-water mark | Realistic load tests; tails, goodput, quality checks |

Trace before you instrument, instrument before you modify, benchmark before claiming success: a microbenchmark win that breaks p95 inter-token latency or alters outputs is not an improvement.

## The Minimal Engine

Strip away kernels and parallelism: every engine runs the same loop. Tokens flow forward; KV blocks are read and written in place.

```mermaid
flowchart LR
    C["Client"] --> API["API loop"]
    API --> T["Tokenizer"]
    T --> S["Scheduler"]
    S --> B["KV block manager"]
    B --> M["Model runner"]
    M --> P["Sampler and detokenizer"]
    P --> API
    M --> K["Paged KV blocks in HBM"]
    K --> M
```

- **Tokenizer.** Text plus chat template, tools, multimodal placeholders, and special tokens becomes the model's token IDs. Template changes move prompt length and cache keys; reject over-limit requests before admission. Details: [Life of an LLM Call](ai-inference-life-of-a-call.md).
- **Scheduler.** Each iteration chooses which requests run and how many tokens each gets, bounded by a token budget, running cap, and free KV blocks; it orders requests and picks preemption victims. The toy is the simplest safe policy; see [Scheduling, Batching & Concurrency](ai-inference-scheduling-concurrency.md).
- **KV allocator and block manager.** A paged allocator hands out fixed-size physical **blocks** (commonly 16 tokens), mapping each request's logical positions through a **block table**. PagedAttention adds reference counts and block-level copy-on-write for shared prefixes; only a sequence's last partial block is wasted ([Kwon et al., 2023](https://arxiv.org/abs/2309.06180)). More: [KV Cache Management](ai-inference-kv-cache.md).
- **Model runner.** **Prefill** runs prompt tokens in parallel, writes their KV, and returns logits for the last position. **Decode** runs one token per active sequence, reads cached KV, appends new K/V, and returns logits. Runners map block tables to kernel slots and may use CUDA graphs or compilation. The runner does not decide termination.
- **Sampler and detokenizer.** Greedy or temperature/top-k/top-p sampling with a per-request random generator; streaming detokenization buffers partial UTF-8 and stop strings that span tokens. Stop conditions live in request state. Kernels: [Kernel Engineering & Quantization](ai-inference-kernels-quantization.md).
- **API loop.** Validates, enqueues, streams Server-Sent Events (SSE) or WebSocket deltas, and handles disconnects, cancellation, and errors with backpressure. vLLM V1 runs it in a separate process over ZeroMQ. Gateway concerns: [Inference Gateways & Streaming](ai-inference-gateway-serving.md).

## A Runnable Toy Engine

This runnable pure-Python engine uses a placeholder model that returns peaked logits, so text is nonsense but control flow is real.

```python
# Toy inference engine: pure Python, placeholder model. Illustrative, not a transformer.
import math
import random
from collections import deque

BLOCK = 4  # tokens per KV block; serving engines make page size configurable

class Request:
    def __init__(self, rid, prompt, max_new, temperature=0.0):
        self.rid, self.prompt, self.max_new = rid, prompt, max_new
        self.prompt_len, self.output = len(prompt), []
        self.last_token, self.temperature, self.done = prompt[-1], temperature, False

class ToyTokenizer:
    words = ["<eos>", "the", "cat", "sat", "on", "mat", "a", "dog", "ran", "fast", "and", "then", "slept"]
    def __init__(self): self.ids = {w: i for i, w in enumerate(self.words)}
    def encode(self, text): return [self.ids.get(w, 1) for w in text.split()]
    def decode(self, ids): return " ".join(self.words[i] for i in ids)

class BlockManager:
    """Physical KV blocks and per-request block tables; no sharing in this toy."""
    def __init__(self, num_blocks):
        self.free = deque(range(num_blocks))  # physical block IDs
        self.tables = {}                      # request ID -> list of physical block IDs
    def reserve(self, rid, total_tokens):
        table = self.tables.setdefault(rid, [])
        extra = (total_tokens + BLOCK - 1) // BLOCK - len(table)
        if extra > len(self.free):
            return False  # not enough KV: the scheduler must wait or preempt
        table.extend(self.free.popleft() for _ in range(extra))
        return True
    def release(self, rid): self.free.extend(self.tables.pop(rid, []))

class ToyRunner:
    """Same prefill/decode interface as a real runner; no weights and no attention."""
    def __init__(self, vocab_size): self.vocab_size = vocab_size
    def _logits(self, last):
        nxt = (last * 7 + 3) % self.vocab_size  # deterministic toy next-token rule
        return [12.0 if i == nxt else 0.0 for i in range(self.vocab_size)]
    def prefill(self, tokens, table):
        return self._logits(tokens[-1])  # real runner: forward prompt tokens; write K/V into table
    def decode(self, token, table):
        return self._logits(token)       # real runner: read K/V in table; append one K/V

def sample(logits, temperature, rng):
    if temperature <= 0.0:
        return max(range(len(logits)), key=logits.__getitem__)  # greedy
    weights = [math.exp(x / temperature - max(logits) / temperature) for x in logits]
    r = rng.random() * sum(weights)
    for i, w in enumerate(weights):
        if r <= w:
            return i
        r -= w
    return len(weights) - 1

class Engine:
    def __init__(self, runner, tok, bm, max_batch_tokens=16, max_running=4, seed=0):
        self.runner, self.tok, self.bm = runner, tok, bm
        self.max_batch_tokens, self.max_running = max_batch_tokens, max_running
        self.eos_id, self.next_rid, self.rng = 0, 0, random.Random(seed)
        self.waiting, self.running = deque(), []

    def submit(self, text, max_new=6, temperature=0.0):
        rid, self.next_rid = self.next_rid, self.next_rid + 1
        self.waiting.append(Request(rid, self.tok.encode(text), max_new, temperature))
        return rid

    def _commit(self, req, token, is_new):
        req.output.append(token)
        req.last_token = token
        if token == self.eos_id or len(req.output) >= req.max_new:  # finished
            self.bm.release(req.rid)
            req.done = True
            if not is_new:
                self.running.remove(req)
        elif is_new:
            self.running.append(req)
        return req.rid, token

    def step(self):
        """One iteration: decode running requests first, then admit waiting prefills in FCFS order."""
        events = []
        budget = max(0, self.max_batch_tokens - len(self.running))  # each decode costs 1 token
        for req in list(self.running):
            logits = self.runner.decode(req.last_token, self.bm.tables[req.rid])
            events.append(self._commit(req, sample(logits, req.temperature, self.rng), False))
        while self.waiting and len(self.running) < self.max_running and self.waiting[0].prompt_len <= budget:
            req = self.waiting[0]
            if not self.bm.reserve(req.rid, req.prompt_len + req.max_new):
                break  # KV exhausted: stay queued; a real engine may preempt running work
            self.waiting.popleft()
            budget -= req.prompt_len
            logits = self.runner.prefill(req.prompt, self.bm.tables[req.rid])
            events.append(self._commit(req, sample(logits, req.temperature, self.rng), True))
        return events

    def run(self, prompts):
        streams = {self.submit(p): [] for p in prompts}
        while self.running or self.waiting:
            for rid, token in self.step():
                streams[rid].append(token)
        return {rid: self.tok.decode(toks) for rid, toks in streams.items()}

if __name__ == "__main__":
    tok = ToyTokenizer()
    eng = Engine(ToyRunner(len(tok.words)), tok, BlockManager(num_blocks=7), max_batch_tokens=12, max_running=3)
    print(eng.run(["the cat sat", "a dog ran fast", "the cat slept"]))
```

Run it and notice four mechanics. **Admission is a memory decision:** with 7 blocks, two requests reserve 3 blocks each for prompt plus `max_new`; the third waits for blocks and a running slot. **Prefill and decode share one loop:** an admitted request enters through `prefill`, emits its first token, then joins `running` for one-token `decode` steps. **Decodes go first**, consuming budget before queued prompts. And **the block table is the runner interface:** `self.bm.tables[req.rid]` is what a real runner turns into attention metadata. It omits real tensors, incremental growth (it reserves prompt plus `max_new` up front and never preempts), block sharing, chunked prefill, top-k/top-p, streaming, cancellation, and auth — the features the optional appendix and the surgery sections cover.

## Doing Surgery

**Trace and baseline.** Start with a falsifiable question — "a 4,000-token prompt doubles p95 ITL for running chats" — and record the baseline: model and tokenizer revision, engine commit, hardware, precision, KV limits, scheduler flags, request mix, arrival pattern, and SLO. Attach one request ID and timestamp acceptance, tokenization complete, admission (queue wait), prefill and decode tokens per iteration, first token, streamed deltas, and finish or cancellation.

**Instrument the boundaries.** Instrument scheduler decisions first: tokens scheduled per iteration (prefill vs decode), running and waiting counts, KV blocks used, free, and high-water mark, preemptions, prefix-cache hit tokens, batch size and step time, sampler and detokenization time, TTFT and inter-token gaps, errors and cancellations. Production engines expose production and request-level metrics (the appendix below has the engine-specific snapshot). Keep labels low-cardinality — never by request ID or prompt — sample verbose traces, and measure hot-loop overhead. For slow steps, [Observability & Profiling](ai-inference-observability-profiling.md) covers the toolchain; [Kernel Engineering & Quantization](ai-inference-kernels-quantization.md) covers the GPU side.

**Modify one thing at a time.** In the toy: add a per-step **prefill token cap** so a long prompt is admitted over several iterations, and compare its first-token iteration with the uncapped baseline while decodes advance; add a **prefix cache** keyed by token-ID tuples with reference counts, checking shared blocks are pinned and released exactly once; replace FCFS with **shortest-prompt-first** and observe starvation. Each forces an invariant — budget conservation, reference counts, no starvation. In production, try flags first: `max_num_batched_tokens` and `max_num_seqs` in vLLM; policy, chunk size, mixed chunk, priority, and eviction policy in SGLang. Beyond flags, fork at a pinned commit, read the scheduler loop, patch minimally, and add a reproducing test. In the 24 December 2026 snapshot described in the [optional appendix](#optional-appendix-engine-internals-and-landscape-snapshot-checked-24-december-2026), start from `vllm/v1/core/sched/scheduler.py` and `vllm/v1/core/kv_cache_manager.py`; `python/sglang/srt/managers/scheduler.py` and `managers/schedule_policies/`; layout moves across releases.

**Benchmark against an SLO.** A benchmark is an experiment, not a screenshot: realistic prompt and output distributions, arrival model, prefix reuse, and SLO; warm up and repeat trials; report medians and p95/p99 tails for TTFT, time per output token (TPOT) or ITL, end-to-end latency, throughput, and **goodput** — SLO-satisfying completions per unit time — plus errors, preemptions, cache hits, and KV headroom. `vllm bench` and SGLang scripts under `python/sglang/benchmark/` help; hold GPU, precision, build, tokenizer, templates, and workload constant; add output-quality checks for sampling, caching, or kernel changes. Links: [Optimization Playbook](ai-inference-optimization.md), [Napkin Math](ai-inference-napkin-math.md).

## Failure Modes and Anti-Patterns

| Failure mode | What goes wrong | Catch and fix |
|---|---|---|
| **Stale engine claims** | Old flags or class names do not match the installed version | Pin versions; read the release's docs or `--help`; cite the verified tag |
| **Booking a toy as production** | The toy reserves up front and never preempts; conclusions do not transfer | Use it as a mechanism model; validate on the real engine and workload |
| **KV overcommit and preemption thrash** | Admission continues until blocks run out, then requests preempt and recompute repeatedly; TTFT and tail ITL spike | Watch preemption counters and KV high-water mark; lower `max_num_seqs` or budget; add KV headroom or tensor parallelism |
| **Unsafe prefix sharing** | Keys omit model, adapter, template, multimodal input, or tenant salt; one request reuses another's KV | Include every identity-bearing value in the key; use salts or separate caches; test isolation |
| **Instrumentation that changes results** | Per-token logs or high-cardinality metrics serialize the scheduler | Gate verbose logs; sample; measure with instrumentation on and off |
| **Block leak or admission deadlock** | A block is not released on cancel or error; or no request can ever fit, so the queue never drains (the toy spins forever if the pool is smaller than one request) | Assert every block returns under cancellations; reject with a clear error or reserve capacity |

## Lab and Diagnostic Checklist

**Lab: from toy to instrumented engine.** Run the toy and print its per-iteration schedule. Then: (1) add chunked prefill with a per-iteration prompt cap and compare the long prompt's first-token iteration with baseline; (2) add hash-keyed prefix sharing with reference counts, and verify a repeated prompt reuses blocks while the free pool returns to its initial size; (3) set `num_blocks` below one request's need, explain why the toy hangs, and write the admission check that prevents it; (4) run a vLLM or SGLang server with short chats plus one long prompt, measure TTFT and ITL at defaults, change exactly one scheduler knob, and repeat; (5) annotate the scheduler source for your version, from waiting request to first scheduled tokens and KV allocation.

- [ ] I can state what each component owns and which state it mutates.
- [ ] I can compute KV bytes per token and blocks for prompt plus output budget, saying what I excluded.
- [ ] I can explain why paging beats contiguous maximum-length buffers and when sharing needs copy-on-write.
- [ ] I can find the scheduler loop, token budget, and running cap in vLLM or SGLang for my version.
- [ ] I can list the fields in a prefix-cache key and the tenant-isolation mechanism.
- [ ] I can distinguish recompute from swap preemption and locate the preemption counter.
- [ ] I can show one request's trace with queue time, prefill chunks, first token, and decode steps.
- [ ] My benchmark fixes workload, versions, precision, and hardware, repeats trials, reports tails and goodput, and measures instrumentation overhead.

## Optional Appendix: Engine Internals and Landscape (snapshot checked 24 December 2026)

**Optional reading.** Nothing in the main path requires engine-specific names or flags below. This appendix is a point-in-time snapshot of vLLM, SGLang, and the broader engine landscape as documented on **24 December 2026**, not a recommendation or compatibility guarantee. Pin the release you deploy and verify names, defaults, and flags against it; the durable mechanisms are covered in the main sections and in [KV Cache Management](ai-inference-kv-cache.md), [Scheduling, Batching & Concurrency](ai-inference-scheduling-concurrency.md), and [Observability & Profiling](ai-inference-observability-profiling.md).

### Inside vLLM

vLLM's V1 architecture separates the control plane from execution. This section follows vLLM's architecture and prefix-caching documentation and its main-branch source as of 24 December 2026; pin your version, because names, defaults, and flags move.

**Processes.** An **API server** handles HTTP (including the OpenAI-compatible API), tokenization, and streaming, talking to engine cores over ZeroMQ; one exists by default, tracking data-parallel (DP) size unless `--api-server-count` overrides it. One **engine core** per DP rank runs the scheduler, KV cache manager, and dispatch loop; one **worker** per GPU holds weights and executes forwards (`PP × PCP × TP` workers per core); a **DP coordinator** balances ranks when DP > 1 and synchronizes forward passes where needed for mixture-of-experts (MoE) models. `vllm serve -tp=4` on four GPUs is 1 + 1 + 4 = 6 processes; `-tp=2 -dp=4` on eight is 4 + 4 + 8 + 1 = 17. Too few API servers can leave GPUs idle in tokenization or detokenization.

**Token-budget scheduler.** Each step fills a budget of `max_num_batched_tokens` across running and waiting requests. The docs describe one loop with no separate prefill and decode phases: each request tracks computed tokens, and the scheduler assigns tokens to close the gap, handling chunked prefill, prefix caching, and speculative decoding in the same loop. Running requests go first; `max_num_seqs` and free KV blocks bound admission. Chunked prefill is on by default in V1 "whenever possible": pending decodes batch first, leftover budget carries prefills, and a prefill that does not fit is chunked. The tuning docs say smaller budgets (for example 2,048) improve inter-token latency (ITL), larger budgets improve time to first token (TTFT), values above 8,192 are suggested for throughput, and disabling chunking requires a budget covering the maximum model length. With `--scheduling-policy priority`, smaller integer priorities run first, ties break by arrival, and the largest `(priority, arrival_time)` is preempted when KV runs out. Preemption defaults to **recompute**, not swap: free the victim's blocks, reset progress, requeue, and recompute on re-admission (prefix cache or a KV connector may restore some). **Async scheduling** overlaps CPU scheduling of step N+1 with GPU step N.

**Paged KV and prefix caching.** PagedAttention supplies the block pool, per-request block tables, and copy-on-write for shared prefixes ([Kwon et al., 2023](https://arxiv.org/abs/2309.06180)). V1 adds hash-based automatic prefix caching: a full block's hash combines its parent's hash, its exact tokens, and identity values — LoRA IDs, multimodal hashes, optional cache salts. Only full blocks are cached; an LRU-ordered free queue, hash-to-block map, per-request tables, and reference counts manage reuse and eviction. SHA-256 is the default hash as of v0.11, and a per-request `cache_salt` changes the first block's hash so only requests agreeing on the salt share cache.

**Worked example: blocks, sharing, and paging.** Assume a 70B dense model with grouped-query attention (GQA): 80 layers, 8 KV heads, head dimension 128, BF16 KV. Per token: `2 × 80 × 8 × 128 × 2 B = 327,680 B = 320 KiB`; a 16-token block is 5 MiB. Request A's 4,000-token prompt plus up to 1,024 generated tokens is 5,024 tokens: 314 blocks, about 1.53 GiB over its lifetime (250 blocks for the prompt alone). Reserving the model's full 32,768-token context contiguously would take 2,048 blocks = 10 GiB, roughly 8.5 GiB more than A uses — now available to others. If request B shares a 2,000-token prefix, the first `⌊2,000 / 16⌋ = 125` full blocks (625 MiB) are shared by raising their reference count; B computes only its suffix and new tokens, saving 2,000 prefill tokens. Illustrative; excludes workspace, allocator/table overhead, speculation lookahead, and model-specific layouts.

### Inside SGLang

The [SGLang paper](https://arxiv.org/abs/2312.07104) introduced a frontend language for structured LLM programs — generation plus parallelism and control-flow primitives — and a runtime built around **RadixAttention** and compressed finite-state machines for constrained decoding. It is now a full serving stack; this section follows the paper and SGLang's documentation as of 24 December 2026.

**RadixAttention and cache-aware scheduling.** RadixAttention keeps retained KV in a radix tree keyed by token prefixes. The paper describes an LRU cache of prompt and generation KV, so prefix search, reuse, insertion, and eviction are efficient and later calls — a follow-up turn, an agent branch, another request with the same system prompt — reuse earlier KV. Eviction removes the least-recently-used leaf first, keeping shared ancestors; reference counts protect nodes used by running requests, and a cache-aware scheduler prefers requests whose prefixes are cached. The paper notes compatibility with continuous batching, paged attention, and tensor parallelism. As of 24 December 2026, `--radix-eviction-policy` defaults to `lru` (alternatives include `lfu`, `slru`, `priority`, `tlru`, `state_cost`), and a tiered KV cache ("HiCache") spans GPU, CPU, and storage.

**Runtime features.**

- **Scheduling:** as of 24 December 2026, `--schedule-policy` defaults to `fcfs` in the reference, with `lpm`, `shortest-prefill-first`, `hrrn`, and `uniboost` as alternatives; verify against your version.
- **Priority and retraction:** `--enable-priority-scheduling` runs higher integer values first by default (`--schedule-low-priority-values-first` flips it); a threshold gates priority preemption; the KV-full retraction policy is `length` or `priority`.
- **Chunking and overlap:** `--chunked-prefill-size` bounds chunks (`-1` disables); `--enable-mixed-chunk` mixes prefill and decode; the overlap scheduler (CPU scheduler overlapped with GPU worker) is on by default.
- **Scale-out features:** EAGLE-2/3, native MTP, UNO, DFLASH, draft-model, n-gram, and adaptive speculation; P/D disaggregation over Mooncake, NIXL, or Mori; expert parallelism, DP attention, and the KV-aware `sgl-router`.

| Dimension | vLLM V1 | SGLang |
|---|---|---|
| Core memory | Block pool, block tables, hash-addressed prefix cache | Radix tree of token prefixes, LRU-style eviction, paged KV underneath, HiCache tiers |
| Scheduling | Token budget; decodes first; FCFS or integer priority (smaller first) | Configurable policy (`fcfs` default per the documentation; `lpm`, `shortest-prefill-first`, and others); optional priority |
| Chunked prefill | Default when possible; bounded by token budget | `--chunked-prefill-size`; mixed prefill/decode is explicit |
| Host overhead | Async scheduling | Overlap scheduler on by default |
| Constrained decoding | Structured outputs | Compressed finite-state machine (paper); structured outputs |
| Speculation | EAGLE, MTP, draft model, n-gram, suffix | EAGLE-2/3, MTP, UNO, DFLASH, draft, NGRAM, adaptive |
| Disaggregation | Experimental; KV connectors (NIXL, Mooncake, LMCache); docs say it does not improve throughput | P/D over Mooncake/NIXL/Mori with router support |

Both are strong defaults. Choose on model, quantization, and kernel coverage for your hardware; scheduler and routing controls you need; and measured latency and goodput at your SLO.

### The Rest of the Engine Landscape

Every engine is a set of bets about hardware, models, and workload. The table summarizes the main open-source families as of 24 December 2026; verify against the release you would deploy.

| Engine | Core approach | Key mechanisms | Fit and watch-outs |
|---|---|---|---|
| **TensorRT LLM** (NVIDIA) | NVIDIA kernels and runtime; PyTorch-native; Python LLM API | In-flight batching (packed context and generation requests), paged KV, speculative decoding (draft/target, EAGLE-3, dynamic trees), P/D disaggregation, wide expert parallelism, CUDA graphs, FP8/FP4; Dynamo and Triton integrations ([repo](https://github.com/NVIDIA/TensorRT-LLM), [IFB docs](https://nvidia.github.io/TensorRT-LLM/features/paged-attention-ifb-scheduler.html)) | Strong on supported NVIDIA GPUs; watch hardware, CUDA, and model support plus build cost |
| **TGI** (Hugging Face) | Rust, Python, and gRPC server; SSE streaming | Continuous batching; FlashAttention and PagedAttention; tensor parallelism; bitsandbytes, GPTQ, AWQ, Marlin, and FP8 quantization; OpenTelemetry and Prometheus; speculation ([repo](https://github.com/huggingface/text-generation-inference)) | Its README, as of 24 December 2026, marks TGI in maintenance mode and points new work to vLLM, SGLang, and llama.cpp |
| **llama.cpp** | C/C++ on ggml; GGUF quantized models; CPU, Metal, CUDA backends | `llama-server` with continuous batching, parallel slots, a unified KV pool that pauses and recomputes when full, quantized KV cache types, speculative decoding (draft models, EAGLE-3, MTP, n-gram), OpenAI-compatible endpoints ([repo](https://github.com/ggml-org/llama.cpp), [server docs](https://github.com/ggml-org/llama.cpp/blob/master/tools/server/README.md)) | Excellent for local, edge, CPU/Apple-silicon, and memory-constrained use; datacenter-GPU throughput generally trails GPU-native engines |
| **LMDeploy** (InternLM) | TurboMind C++ engine plus PyTorch engine; compression toolkit | Persistent batch (continuous batching), blocked KV cache, dynamic split-and-fuse, tensor parallelism, CUDA kernels, W4A16/AWQ and KV quantization, automatic prefix caching; Ascend via PyTorch engine ([repo](https://github.com/InternLM/lmdeploy), [docs](https://lmdeploy.readthedocs.io/en/latest/)) | Good for quantized serving of supported models (InternLM, Qwen, vision-language); narrower model and kernel coverage than vLLM |
| **MLC LLM** | ML compilation (TVM/MLC) per target; unified MLCEngine | One engine with an OpenAI-compatible API through REST, Python, JavaScript, iOS, and Android; NVIDIA, AMD, Apple, Intel, WebGPU/WASM, and Android backends ([repo](https://github.com/mlc-ai/mlc-llm), [docs](https://llm.mlc.ai/docs/)) | Best for cross-platform, browser, mobile, and on-device deployment; compile-per-target workflow and slower feature arrival |
| **Ollama** | Local-first CLI and server; README lists llama.cpp as its supported backend | Model pull/run workflow, Modelfile configuration, local REST API, plus OpenAI-compatible and Anthropic-compatible endpoints in the docs ([repo](https://github.com/ollama/ollama), [API docs](https://docs.ollama.com/api)) | Fastest local or edge endpoint; not a multi-tenant SLO platform — limited scheduling and fairness controls, concurrency depends on backend settings |

Above these sit **orchestration and serving layers** — NVIDIA Dynamo, Triton Inference Server, Ray Serve, KServe, llm-d, and vLLM's production stack — which handle routing, autoscaling, KV-aware placement, and P/D coordination. They decide where requests run; they do not replace the engine. See [Distributed Inference](ai-inference-distributed.md) and [Cluster & Fleet Engineering](ai-inference-cluster-fleet.md).

## Practice Questions

**1. Incremental growth and preemption.** The toy reserves prompt plus `max_new` at admission. Redesign the block manager and scheduler for incremental growth with preemption. *Strong answer:* allocate per decode step; fail explicitly when no block is free; pick a victim by policy; decide whether its KV survives; preserve reference-count and rollback invariants when allocation fails midway through a step; account for the victim's recompute cost.

**2. Prefix sharing across tenants.** Two tenants share a 10,000-token system prompt, and a third applies a LoRA adapter to the same base model. Design prefix reuse. *Strong answer:* key = parent hash plus tokens plus adapter and multimodal identity plus salt; why only full blocks are cached; how vLLM's `cache_salt` isolates tenants; why adapter or precision mismatch forbids reuse; eviction pressure from long prefixes; a test proving no cross-tenant hit.

**3. Diagnose an ITL spike.** After a launch, p95 inter-token latency doubles during business hours while throughput is stable. Using engine internals, tell whether the cause is scheduler mixing, KV pressure, processor overhead, or a model-side change. *Strong answer:* trace queue time, step composition, and prefill versus decode tokens per step; check preemption and KV high-water counters; compare arrival mix with the benchmark workload; look for long prompts or speculative drafts in decode batches; inspect CPU/tokenization overlap; test the cheapest knob first and state its TTFT or throughput cost.

## Sources and Further Reading

1. **Kwon et al., "Efficient Memory Management for Large Language Model Serving with PagedAttention" (SOSP 2023)** — [arXiv:2309.06180](https://arxiv.org/abs/2309.06180). Block tables, physical blocks, reference counts, copy-on-write.
2. **vLLM docs, "Architecture Overview"** — [docs.vllm.ai/en/latest/design/arch_overview/](https://docs.vllm.ai/en/latest/design/arch_overview/). V1 processes, token-budget scheduler, priorities, recompute preemption, async scheduling.
3. **vLLM docs, "Automatic Prefix Caching"** — [docs.vllm.ai/en/latest/design/prefix_caching/](https://docs.vllm.ai/en/latest/design/prefix_caching/). Hash-based keys, free queue and LRU eviction, `cache_salt`, SHA-256 default as of v0.11.
4. **Zheng et al., "SGLang: Efficient Execution of Structured Language Model Programs"** — [arXiv:2312.07104](https://arxiv.org/abs/2312.07104). RadixAttention, cache-aware scheduling, compressed finite-state machines; throughput figures are the paper's own.
5. **SGLang docs, "Server Arguments"** — [docs.sglang.ai/advanced_features/server_arguments.html](https://docs.sglang.ai/advanced_features/server_arguments.html). Scheduling policies, priority, chunked prefill, mixed chunk, overlap, retraction, radix eviction.
6. **TensorRT LLM docs, "Paged Attention, IFB, and Request Scheduling"** — [nvidia.github.io/TensorRT-LLM/features/paged-attention-ifb-scheduler.html](https://nvidia.github.io/TensorRT-LLM/features/paged-attention-ifb-scheduler.html). In-flight batching and `max_batch_size`, `max_seq_len`, `max_num_tokens`.
7. **Text Generation Inference repository** — [github.com/huggingface/text-generation-inference](https://github.com/huggingface/text-generation-inference). Feature list and maintenance-mode notice as of 24 December 2026.

Other official references are linked inline in the table above, including the [TensorRT-LLM repo](https://github.com/NVIDIA/TensorRT-LLM), [llama.cpp server docs](https://github.com/ggml-org/llama.cpp/blob/master/tools/server/README.md), [LMDeploy](https://github.com/InternLM/lmdeploy), [MLC LLM](https://github.com/mlc-ai/mlc-llm), [Ollama API docs](https://docs.ollama.com/api), and vLLM's [Optimization and Tuning](https://docs.vllm.ai/en/latest/configuration/optimization/) and [speculative decoding](https://docs.vllm.ai/en/latest/features/speculative_decoding/) pages.
