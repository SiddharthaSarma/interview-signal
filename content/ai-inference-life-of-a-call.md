# Life of an LLM Call — From Prompt to Streamed Tokens

One chat request is a relay race through very different machines: an HTTP gateway, a tokenizer, a scheduler, GPU kernels, a KV-cache allocator, a sampler, a detokenizer, and a streaming response. This chapter traces one request end to end, attaches quantitative anchors to each stage, and closes with a 15-minute single-GPU quickstart. For the book's full chapter map, see the [AI Inference Infra overview](ai-inference-overview.md); the mental model built here carries directly into [Napkin Math](ai-inference-napkin-math.md), [KV Cache Management](ai-inference-kv-cache.md), and [Scheduling, Batching & Concurrency](ai-inference-scheduling-concurrency.md).

## Table of Contents
1. [The One-Sentence Mental Model](#the-one-sentence-mental-model)
2. [The Full Path at a Glance](#the-full-path-at-a-glance)
3. [Stage 0 The Request and Its Contract](#stage-0-the-request-and-its-contract)
4. [Stage 1 From Messages to Token IDs](#stage-1-from-messages-to-token-ids)
5. [Stage 2 Admission Routing and the Waiting Queue](#stage-2-admission-routing-and-the-waiting-queue)
6. [Stage 3 Prefill and the KV Cache](#stage-3-prefill-and-the-kv-cache)
7. [Stage 4 Decode One Token per Step](#stage-4-decode-one-token-per-step)
8. [Stage 5 Sampling and Detokenization](#stage-5-sampling-and-detokenization)
9. [Stage 6 Streaming the Response](#stage-6-streaming-the-response)
10. [A Worked End-to-End Latency Budget](#a-worked-end-to-end-latency-budget)
11. [Batching Changes the Whole Calculus](#batching-changes-the-whole-calculus)
12. [Quickstart Serve a Tiny Model on One GPU in 15 Minutes](#quickstart-serve-a-tiny-model-on-one-gpu-in-15-minutes)
13. [Failure Modes Along the Path](#failure-modes-along-the-path)
14. [Diagnostic Checklist and Mini Lab](#diagnostic-checklist-and-mini-lab)
15. [Interview and Capstone Prompts](#interview-and-capstone-prompts)
16. [Key Takeaways](#key-takeaways)
17. [Sources and Further Reading](#sources-and-further-reading)

## The One-Sentence Mental Model

An LLM call turns text into token IDs once, processes the prompt in one parallel pass called **prefill**, then produces the answer one token at a time in **decode** while appending to a growing key–value cache. Prompt length and queue wait dominate time to first token; output length and per-step memory traffic dominate the stream's duration and bill; and the KV cache is the shared GPU memory that limits how many calls can be in flight. Picture a factory with an expensive setup (prefill), a one-item-at-a-time assembly line (decode), and one shared shelf (GPU high-bandwidth memory, HBM).

## The Full Path at a Glance

```mermaid
sequenceDiagram
    autonumber
    participant C as Client
    participant G as Gateway and tokenizer
    participant S as Engine scheduler
    participant W as GPU worker and KV cache
    participant D as Detokenizer
    C->>G: POST chat completions, stream true
    G->>G: Auth, chat template, token IDs, admission
    G->>S: Submit tokens and sampling params
    S->>W: Schedule prefill for prompt tokens
    W-->>S: First-token logits and KV blocks written
    S->>D: Sample and detokenize first token
    D-->>C: First SSE content chunk ends TTFT
    loop Each decode step until stop
        S->>W: Run one decode iteration over cached KV
        W-->>S: Next-token logits and appended KV
        S->>D: Sample and detokenize
        D-->>C: SSE delta chunk
    end
    S-->>C: Finish reason, optional usage, done sentinel
```

The boundaries are logical, not always separate processes: one vLLM server contains the API frontend, tokenizer, scheduler, worker loop, detokenizer, and streaming response, while a gateway may sit in front and pre-compute token counts. See [Inference Gateways & Streaming](ai-inference-gateway-serving.md) for that outer layer and [Inference Engine Surgery](ai-inference-engine-surgery.md) for engine internals.

## Stage 0 The Request and Its Contract

A typical request is `POST /v1/chat/completions` with a bearer token and a JSON body. Each field is consumed at a different stage, which is why one malformed field can change cost, latency, or output without changing the model:

| Field | Consumed by | Effect on the call |
|---|---|---|
| `model` | Gateway or engine frontend | Selects deployment, tokenizer, chat template, limits |
| `messages` | Chat template, then tokenizer | Becomes the prompt tokens prefilled and cached |
| `stream` | Gateway and engine frontend | Chooses SSE relay versus one JSON response |
| `max_tokens` | Admission, scheduler, sampler | Caps decode steps; reserve against quota and KV capacity |
| `temperature`, `top_p`, `seed`, `stop` | Sampler, stopping criteria, detokenizer | Shape next-token choice and when generation ends; stop strings may require holding back text |
| `tools`, `response_format` | Chat template and constrained decoder | Adds prompt tokens and can restrict sampled tokens |

Client timeouts, proxy idle timeouts, and incremental reading are part of the contract too.

## Stage 1 From Messages to Token IDs

Models do not read JSON. The tokenizer's **chat template** renders the message list into one string with role markers and special tokens; `add_generation_prompt=True` appends the marker that starts the assistant turn, and tool schemas and system instructions are serialized into the same prompt. Hugging Face's [chat templating guide](https://huggingface.co/docs/transformers/main/en/chat_templating) warns that after rendering with `tokenize=False`, tokenizing with `add_special_tokens=False` avoids duplicate special tokens. A subword tokenizer (commonly byte-level byte-pair encoding, or BPE) maps the string to integer IDs from a fixed vocabulary; any text can be encoded, but token count is not word count.

The counts below use OpenAI's `cl100k_base` encoding via [tiktoken](https://github.com/openai/tiktoken); they are illustrative, since every model uses its own vocabulary and chat template.

| Input | Words | Characters | Tokens | What the split shows |
|---|---|---|---|---|
| "Our return policy lets customers return unopened items within 30 days of delivery." | 13 | 82 | 16 | Common words and pieces such as ` un` + `opened` |
| A 100-character JSON order payload | 1 | 100 | 31 | Punctuation, digits, and identifiers fragment heavily |
| "Could you summarize ticket #48213? The customer says, 'Unbelievable—it arrived damaged.'" | 11 | 88 | 20 | Ticket numbers, quotes, and the em dash cost tokens |

A 100-character JSON blob can cost twice the tokens of a longer English sentence; templates and tool schemas add hidden prompt tokens; and context limits count tokens, so `prompt_tokens + generated_tokens` must fit the window.

## Stage 2 Admission Routing and the Waiting Queue

Before any GPU work, the gateway authenticates the caller, enforces quotas, and picks a model pool; the engine frontend validates the request and places it in a **waiting queue**. A scheduler admits it when there is room for prompt KV and a plan for decode tokens; under memory pressure it may delay admission or preempt a running request and recompute or reload its KV later. Queueing time belongs inside **time to first token (TTFT)** when your clock starts at request arrival, as a user-facing SLO should. Gateway routing and admission are covered in [Inference Gateways & Streaming](ai-inference-gateway-serving.md); scheduling and preemption in [Scheduling, Batching & Concurrency](ai-inference-scheduling-concurrency.md).

## Stage 3 Prefill and the KV Cache

In a decoder-only Transformer, each layer projects token representations into **queries (Q), keys (K), and values (V)** per attention head. A causal mask lets position *i* attend only to positions up to *i*. Prefill runs all prompt tokens through the layers in parallel matrix multiplications, writes K and V for every layer into the **KV cache**, and emits logits at the last position for the first output token.

Why cache K and V? Recomputing them for every earlier token at every decode step would repeat most of the prompt's work hundreds of times. For standard multi-head, grouped-query, or multi-query attention with `L` layers, `H_kv` key/value heads, head dimension `d_head`, and `b` bytes per element:

`KV bytes per token = 2 × L × H_kv × d_head × b`

The 2 counts keys and values; prompt and generated tokens both occupy entries. Grouped-query attention (GQA) shares each KV head across query heads, shrinking `H_kv`; latent and linear-attention variants differ (see [KV Cache Management](ai-inference-kv-cache.md)). For our illustrative 8B model (32 layers, 8 KV heads, head dimension 128, BF16 cache), `2 × 32 × 8 × 128 × 2 = 131,072 bytes = 128 KiB` per token; an 1,850-token prompt holds about 231 MiB of KV before any answer token exists.

**PagedAttention** stores KV in fixed-size blocks referenced by per-sequence block tables, like virtual-memory pages, so sequences grow without contiguous reservations and can share blocks ([paper](https://arxiv.org/abs/2309.06180)). **FlashAttention** tiles attention through on-chip SRAM so the full `T × T` score matrix is never materialized in HBM, speeding long-prompt attention without approximating it ([paper](https://arxiv.org/abs/2205.14135); kernels in [Kernel Engineering & Quantization](ai-inference-kernels-quantization.md)). Prefix caching reuses KV blocks when a new request begins with already-cached tokens, skipping their recomputation.

| Property | Prefill | Decode |
|---|---|---|
| Tokens per step | All prompt tokens, or a chunk during chunked prefill | One new token per running sequence |
| Typical bottleneck | Compute (large matrix multiplications) | HBM bandwidth at modest batch, then compute at large batch |
| Attention work | Roughly quadratic in prompt length, causal-masked | Grows linearly with cached context per step |
| KV-cache effect | Allocates and fills prompt KV | Reads existing KV, appends one token per sequence |
| Main metric | TTFT | TPOT / inter-token latency and output throughput |

Approximate weight compute is `2 × N_active × T` FLOPs for `T` tokens, plus attention and overheads; effective FLOPs depend on kernels, masking, and precision. Our 8B model at 1,850 tokens needs about `2 × 8.0e9 × 1,850 ≈ 29.6 TFLOP` for weights plus roughly 0.9 TFLOP for causal attention—small here, quadratic for long contexts.

## Stage 4 Decode One Token per Step

After prefill, each running sequence contributes one new token per **decode iteration**. The worker embeds that token, projects its Q, K, and V, attends over its cached history, appends the new K and V, and produces logits for the next token. The loop is sequential per sequence: token *t+1* depends on token *t*, so output length, not just prompt length, sets the streaming duration.

The cost is easier to see as memory traffic. For a batch of `B` sequences at average context length `T_ctx`, one decode step reads the weights plus the KV cache of every active sequence:

`bytes per step ≈ N × bytes_per_param + B × T_ctx × KV_bytes_per_token`

With 8B BF16 weights (16.0 GB), `B = 32`, `T_ctx = 2,000`, and 128 KiB per token, the KV read is `32 × 2,000 × 131,072 ≈ 8.39 GB`, so the step moves about 24.4 GB. At an assumed achievable 2.8 TB/s (roughly 84% of the H100 SXM's 3.35 TB/s spec), that is a lower bound of 8.7 ms per step. The weight FLOPs for the same step are `2 × 8.0e9 × 32 ≈ 512 GFLOP`, only about 1.3 ms at an assumed 400 TFLOP/s effective compute, so the step is memory-bandwidth-bound. Real steps add attention reads, kernel launches, and scheduling overheads. Decode is usually memory-bound at small to moderate batch and becomes compute-bound as batch grows; the full roofline treatment is in [Napkin Math](ai-inference-napkin-math.md).

## Stage 5 Sampling and Detokenization

The forward pass returns **logits**, one score per vocabulary token. The sampler turns them into one chosen token ID:

1. Apply logit adjustments (for example repetition penalties) and temperature: divide logits by `T`. Lower temperature sharpens the distribution; higher flattens it; `T = 0` is commonly treated as greedy argmax.
2. Optionally truncate. **Top-k** keeps the `k` highest-probability tokens; **top-p (nucleus)** keeps the smallest set whose cumulative probability reaches `p`, then renormalizes. Some engines add `min-p`. Hugging Face's [How to generate text](https://huggingface.co/blog/how-to-generate) covers these strategies.
3. Draw a token ID (or take the argmax), then check stopping criteria: an end-of-sequence token, a stop string, a tool-call boundary, a grammar/JSON constraint, or the `max_tokens` cap.

Ordering and defaults vary. In vLLM the server applies the model repository's `generation_config.json` unless launched with `--generation-config vllm`. Temperature zero is not a determinism guarantee: floating-point order, batching, and kernels can shift logits.

**Detokenization** maps IDs back to text. Byte-level tokenizers store byte pieces, so one character or emoji can span several tokens. A correct streaming detokenizer holds incomplete trailing bytes, emits only valid UTF-8, and may hold back characters that could still become a stop sequence; decoding tokens independently corrupts characters. Special tokens are normally suppressed, tool calls may arrive as structured deltas, and reasoning models can emit reasoning tokens before the visible answer—those still consume decode steps, latency, and quota.

## Stage 6 Streaming the Response

With `stream: true`, an OpenAI-compatible server returns `text/event-stream` (SSE). Each event is a `data:` line followed by a blank line; the payload is a JSON chunk with incremental `delta` fields. A typical sequence looks like this illustrative example:

```text
data: {"object":"chat.completion.chunk","choices":[{"index":0,"delta":{"role":"assistant","content":"A KV"},"finish_reason":null}]}

data: {"object":"chat.completion.chunk","choices":[{"index":0,"delta":{},"finish_reason":"stop"}]}

data: [DONE]
```

`[DONE]` is an OpenAI-compatible convention, not part of SSE. Streaming usage is often omitted unless requested; in vLLM, `stream_options: {"include_usage": true}` adds a final usage chunk after the finish chunk. Without `stream: true`, the client waits for the whole generation and gets one JSON body. Transport, proxy buffering, heartbeats, and cancellation are covered in [Inference Gateways & Streaming](ai-inference-gateway-serving.md); the key point is that chunks follow the engine's decode cadence, so any buffering between engine and screen turns smooth delivery into a burst at the end.

## A Worked End-to-End Latency Budget

All numbers below are **illustrative**, with stated assumptions, not measurements of a specific product.

**Assumptions.** A dense 8.0B-parameter GQA model (32 layers, 32 query heads, 8 KV heads, head dimension 128) in BF16 on one NVIDIA H100 SXM: 80 GB HBM3, 3.35 TB/s, about 0.99 PFLOP/s dense BF16 (NVIDIA lists 1,979 teraFLOPS with sparsity) per [NVIDIA's H100 specifications](https://www.nvidia.com/en-us/data-center/h100/). Assume 2.8 TB/s achievable and 400 TFLOP/s effective prefill compute. The request has 1,850 prompt tokens after the template, asks for 320 output tokens, shares the GPU with 32 similar sequences near 2,000-token contexts, waits 25 ms, and misses prefix cache. The client clock runs from send to the first content-bearing chunk and the terminal chunk.

| Stage | Illustrative time | Basis |
|---|---|---|
| Client to gateway | 8 ms | Assumed TLS and network ingress |
| Gateway | 3 ms | Auth, validation, quota, route |
| Tokenizer | 12 ms | Chat template plus tokenization |
| Engine queue | 25 ms | Admission wait under moderate load |
| Prefill | 80 ms | ~30.5 TFLOP at ~400 TFLOP/s effective |
| First token | 3 ms | Sample, detokenize, package |
| Egress | 8 ms | First SSE bytes to client |
| **TTFT** | **~139 ms** | Send to first visible content token |
| Decode | 3,828 ms | 319 further tokens × 12 ms TPOT, from the bandwidth lower bound plus overhead |
| Tail | 20 ms | Finish chunk, usage, final delivery |
| **End to end** | **~3.99 s** | TTFT plus decode plus tail |

TTFT is about 140 ms and each stream gets roughly 80 output tokens/s (1,000 / 12 ms); the full call takes about 4.0 s. The identity is `end_to_end ≈ TTFT + (output_tokens - 1) × TPOT + tail`. The engine's own timer misses queue, tokenizer, and network, and could report ~80 ms TTFT while the user waits 139 ms; 400 ms of queueing instead of 25 ms adds 375 ms with no kernel getting slower.

## Batching Changes the Whole Calculus

The same assumptions show why engines batch. The table is a **memory-bandwidth lower bound** per decode step at 2,000-token average context, ignoring compute, attention, and overheads: a ceiling on what batching can deliver, not a benchmark. Aggregate throughput is `B` divided by that lower bound.

| Batch `B` | KV read per step | Weights plus KV | Bandwidth lower bound per step | Aggregate output ceiling |
|---|---|---|---|---|
| 1 | 0.26 GB | 16.3 GB | 5.8 ms | ~172 tokens/s |
| 8 | 2.10 GB | 18.1 GB | 6.5 ms | ~1,240 tokens/s |
| 32 | 8.39 GB | 24.4 GB | 8.7 ms | ~3,670 tokens/s |
| 64 | 16.78 GB | 32.8 GB | 11.7 ms | ~5,470 tokens/s |
| 128 | 33.55 GB | 49.6 GB | 17.7 ms | ~7,230 tokens/s |

Batching amortizes the 16 GB weight read, so aggregate throughput rises even as each sequence's step time grows. KV reads are not free: at batch 128 the cache alone is 33.6 GB per step, and longer contexts or larger models can make it dominant or exceed HBM. Continuous batching—iteration-level scheduling where sequences join and leave between decode steps—exploits this without making short requests wait for long ones. Chunked prefill, speculative decoding, and prefill/decode disaggregation change the mix; see [Scheduling, Batching & Concurrency](ai-inference-scheduling-concurrency.md) and [Optimization Playbook](ai-inference-optimization.md).

## Quickstart Serve a Tiny Model on One GPU in 15 Minutes

This quickstart serves a tiny model such as Phi-3-mini or TinyLlama on a single consumer GPU in about 15 minutes. It assumes Linux or WSL2 with one NVIDIA GPU visible to `nvidia-smi`. vLLM's [Quickstart](https://docs.vllm.ai/en/stable/getting_started/quickstart/) lists Linux and Python 3.11–3.14 and points macOS users to vLLM-Metal. First install and model download dominate wall-clock time; a warm environment needs only a few minutes.

1. **Check the GPU.** `nvidia-smi` should show the card and driver. An 8 GB card suffices for TinyLlama in BF16; 16 GB is comfortable for either model below.
2. **Create an environment and install vLLM** (the docs recommended `uv` as of 24 December 2026):
   ```bash
   uv venv --python 3.12 .venv && source .venv/bin/activate
   uv pip install vllm --torch-backend=auto
   ```
   Follow the Quickstart if your platform differs; `vllm download-kernels` is an optional step there for precompiled kernels on newer GPUs.
3. **Serve TinyLlama as `chat-small`.** The server applies the tokenizer's chat template.
   ```bash
   vllm serve TinyLlama/TinyLlama-1.1B-Chat-v1.0 \
     --served-model-name chat-small --max-model-len 2048 \
     --gpu-memory-utilization 0.85 --port 8000
   ```
   These flags are documented in the [engine arguments reference](https://docs.vllm.ai/en/stable/configuration/engine_args/); `--max-model-len` defaults to the model config. Wait for the startup log, then check `curl -s http://127.0.0.1:8000/v1/models`.
4. **Send a request twice: once non-streaming, once with `"stream": true`.**
   ```bash
   curl -s http://127.0.0.1:8000/v1/chat/completions -H "Content-Type: application/json" \
     -d '{"model":"chat-small","messages":[{"role":"user","content":"Hi"}],"max_tokens":32,"temperature":0}'
   curl -sN http://127.0.0.1:8000/v1/chat/completions -H "Content-Type: application/json" \
     -d '{"model":"chat-small","messages":[{"role":"user","content":"Hi"}],"max_tokens":32,"temperature":0,"stream":true}'
   ```
   `-N` disables curl buffering, so chunks appear as they arrive.
5. **Measure TTFT and TPOT at the client.** With `pip install openai`, this snippet timestamps content chunks against the local server:
   ```python
   import time
   from openai import OpenAI

   client = OpenAI(base_url="http://127.0.0.1:8000/v1", api_key="EMPTY", max_retries=0)
   t0 = time.perf_counter()
   stream = client.chat.completions.create(
       model="chat-small", stream=True, max_tokens=64, temperature=0,
       messages=[{"role": "user", "content": "In one sentence, explain prefill versus decode."}],
   )
   stamps = [time.perf_counter() for chunk in stream
             if chunk.choices and chunk.choices[0].delta.content]
   ttft = stamps[0] - t0
   tpot = (stamps[-1] - stamps[0]) / (len(stamps) - 1) if len(stamps) > 1 else 0.0
   print(f"TTFT={ttft * 1000:.0f} ms  TPOT={tpot * 1000:.1f} ms  chunks={len(stamps)}")
   ```
   It counts content-bearing SSE chunks; one token per chunk makes `chunks` equal output tokens, while a coalescing gateway does not.

Why the two models differ so much in headroom (configs from the [TinyLlama](https://huggingface.co/TinyLlama/TinyLlama-1.1B-Chat-v1.0) and [Phi-3-mini](https://huggingface.co/microsoft/Phi-3-mini-4k-instruct) model cards; BF16 weight size is `parameters × 2 bytes`, excluding workspace):

| Model | Layers | KV heads | Head dim | BF16 weights | KV per token | KV at full context |
|---|---|---|---|---|---|---|
| TinyLlama-1.1B-Chat | 22 | 4 | 64 | ~2.2 GB | 22 KiB | ~44 MiB at 2,048 |
| Phi-3-mini-4k-instruct | 32 | 32 | 96 | ~7.6 GB | 384 KiB | ~1.5 GiB at 4,096 |

TinyLlama's GQA cache is small: 22 KiB per token, 44 MiB for a full 2,048-token sequence, so many full-context streams fit beside 2.2 GB of weights. Phi-3-mini is a ~3.8B model with full multi-head KV; its 7.6 GB of BF16 weights plus up to 1.5 GiB of nominal full-attention KV wants roughly 10 GB or more of free VRAM. A 16 GB card is comfortable; on an 8 GB card, prefer TinyLlama or a quantized checkpoint with a shorter context. Treat the Phi-3 KV figure as nominal: its config declares a sliding-window setting and engines may cache fewer tokens, so verify actual KV usage in engine metrics.

## Failure Modes Along the Path

| Symptom | Likely stage | Diagnostic | Mitigation |
|---|---|---|---|
| Long silence, then normal streaming | Queue or prefill | Compare queue time, prompt tokens, prefill time | Shorten prompts, prefix-cache, add capacity or priority; check KV admission |
| First token fast, then stutters | Decode or buffering | Inter-token latency percentiles; client first-byte times | Chunk long prefills, separate prefill load, disable proxy buffering |
| Prompt tokens far above expectation | Chat template or tools | Count after `apply_chat_template`; compare tokenizer | Trim schemas or history; use the intended template |
| Output ends mid-sentence, no error | `max_tokens` or stop criteria | Read `finish_reason` and usage | Raise the cap, reserve output budget, fix stop strings |
| Garbled characters around emoji | Detokenization | Check whether bytes or partial UTF-8 are emitted individually | Use the engine's incremental detokenizer; never decode tokens one by one |
| KV out-of-memory at higher concurrency | Admission or KV cache | KV utilization, waiting queue, preemptions | Cap concurrency or context, quantize KV, add engines, use paged blocks |
| Temperature-zero output differs between runs | Sampling and kernels | Compare across replicas, batch shapes, engine versions | Accept small nondeterminism; pin engine/version; evaluate statistically |
| Duplicate text or double billing after a retry | Gateway or client retry | Correlate request IDs and retry counters | Retry only before any token is sent; use idempotency for non-streaming |

## Diagnostic Checklist and Mini Lab

Whenever a call is slower or stranger than expected: (1) record the request ID and model alias; (2) count prompt tokens after the template and note `max_tokens`; (3) split time into queue, prefill, first-chunk, and inter-token intervals; (4) measure at the client, not only the engine; (5) read `finish_reason`, usage, and KV metrics for the same request; (6) compare with a short-prompt, low-output control request.

Then run four small experiments against your quickstart server and write down the numbers:

- **Output length:** `max_tokens` 16 versus 256. TTFT should barely move; end-to-end should grow roughly with output tokens.
- **Prompt length:** an ~80-token versus ~1,800-token prompt. Watch TTFT and prefill time rise; a repeated long system prompt may benefit from prefix caching if enabled.
- **Concurrency:** 1 versus 8 identical streams. Per-stream TPOT usually rises while aggregate output throughput rises, as the batching table predicts.
- **Transport buffering:** compare `curl -sN` with your SDK. If the whole answer arrives at once, look for buffering in the SDK, gateway, or proxy before blaming the model.

## Interview and Capstone Prompts

1. **Walk me through one LLM call from HTTP to GPU and back.** A strong answer names prefill, decode, KV growth, sampling, detokenization, and streaming, and contrasts compute-bound prefill with bandwidth-bound decode.
2. **Why does a 1,850-token prompt cost about 231 MiB of KV, and how does that change at 8k context?** Show the formula and units; generated tokens accumulate too.
3. **A user reports 4-second responses. Where can the time go, and what would you measure first?** Expected: queue, prefill, TTFT, output tokens, TPOT, buffering; measure at the client by stage.
4. **Why is `temperature=0` not a reproducibility guarantee?** Expected: floating-point order, batch shape, kernels, engine version.
5. **TTFT is fine but inter-token latency has p99 spikes. Why?** Expected: long prefills sharing iterations with decode, preemption, queueing, host or network stalls, buffering.
6. **Capstone extension:** produce a one-page trace of one request on the quickstart server with client-side TTFT/TPOT, engine metrics, token counts, and KV math. Predict how doubling prompt length, output length, and concurrency changes the numbers—then test.

## Key Takeaways

- Text becomes token IDs once; prefill processes the prompt in parallel and fills KV; decode appends one token per step.
- TTFT is queue plus prefill plus first-token delivery; end-to-end adds roughly `(output_tokens - 1) × TPOT` plus tail.
- Decode at modest batch is usually memory-bandwidth-bound; batching raises aggregate throughput while KV reads and per-stream latency grow.
- Sampling and detokenization decide output quality, stop behavior, and character correctness; measure at the client and label every assumption.

## Sources and Further Reading

- [vLLM Quickstart](https://docs.vllm.ai/en/stable/getting_started/quickstart/) — installation, serving, and the OpenAI-compatible chat API.
- [vLLM Engine Arguments](https://docs.vllm.ai/en/stable/configuration/engine_args/) — `--max-model-len`, `--gpu-memory-utilization`, `--served-model-name`, and related flags.
- [TinyLlama-1.1B-Chat-v1.0 model card](https://huggingface.co/TinyLlama/TinyLlama-1.1B-Chat-v1.0) — config behind the 22 KiB/token figure.
- [Phi-3-mini-4k-instruct model card](https://huggingface.co/microsoft/Phi-3-mini-4k-instruct) — config behind the full-attention KV comparison.
- [PagedAttention paper](https://arxiv.org/abs/2309.06180) — paged KV cache and KV sharing in vLLM.
- [FlashAttention paper](https://arxiv.org/abs/2205.14135) — tiled, IO-aware exact attention.
- [NVIDIA H100 Tensor Core GPU](https://www.nvidia.com/en-us/data-center/h100/) — H100 SXM capacity, bandwidth, and compute used in the budget.
