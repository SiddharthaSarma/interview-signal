# Multimodal & Realtime Serving

A voice assistant that answers in 1.2 seconds, or a VLM that reads a dense page without blowing its TTFT budget, is rarely slow because of "the model". It is slow because an image became 1,024 visual tokens, an encoder ran on the same GPU that was decoding audio replies, a prefix cache missed because the image arrived at a different resolution, or a barge-in never reached the engine. This chapter is the **serving layer**: how media becomes tokens, where the stages run, what can be cached, what a realtime turn costs, and how cancellation and jitter are made explicit.

This is the infrastructure counterpart to [Multimodal, Document & Voice AI](ai-multimodal-document-voice.md), which owns application design and evaluation: OCR/layout choices, VLM app patterns, ASR/diarization/TTS quality, cross-modal grounding, and document-QA or voice-assistant traces. Read this chapter for how those pipelines are served, capacity-planned, cached, and kept inside realtime SLOs. It assumes the request path in [Life of an LLM Call](ai-inference-life-of-a-call.md) and the arithmetic in [Napkin Math](ai-inference-napkin-math.md), and builds on [KV Cache Management](ai-inference-kv-cache.md), [Scheduling, Batching & Concurrency](ai-inference-scheduling-concurrency.md), [Inference Gateways & Streaming](ai-inference-gateway-serving.md), [Distributed Inference & Parallelism](ai-inference-distributed.md), and [Cluster & Fleet Engineering](ai-inference-cluster-fleet.md). Every numeric example below is **illustrative arithmetic under stated assumptions**, not a benchmark or a vendor tokenizer.

> **Role, level, and prerequisites.** Senior or staff inference/platform engineer, or an application engineer who owns latency and cost for a multimodal or voice product. Read after [Life of an LLM Call](ai-inference-life-of-a-call.md), [Napkin Math](ai-inference-napkin-math.md), [KV Cache Management](ai-inference-kv-cache.md), and [Scheduling, Batching & Concurrency](ai-inference-scheduling-concurrency.md). Allow 45–60 minutes.

## Learning contract

| You should be able to | Evidence you can produce |
|---|---|
| Convert media into serving units before designing capacity | Visual tokens from resolution and patch/merge configuration, encoder and LLM FLOPs, KV per request, audio bitrate and token rate, all with units |
| Build a VLM memory and TTFT budget | A memory ledger, per-stage TTFT table across image sizes, the binding stage, and the arrival rate where the SLO breaks |
| Specify multimodal cache identity | A key diagram separating preprocessing, embedding, and prefix-KV caches, with model/encoder/preprocessing/tenant fields and invalidation rules |
| Choose batched placement for heterogeneous media | Colocated vs disaggregated encoder, admission by encoder and prefill work, why video or dense pages can starve decodes, and what to measure |
| Budget a realtime voice turn and barge-in | Stage-by-stage p50/p95 budget with measurement boundaries, cancellation propagation, and wasted-work accounting |
| Diagnose multimodal and voice failures | Stage-level metrics that separate fetch/decode, encode, prefill, decode, TTS, jitter, cancellation, and cache misses |

**Non-goals:** encoder training, OCR/layout algorithms, VLM or ASR quality evaluation, and product interaction design (see [Multimodal, Document & Voice AI](ai-multimodal-document-voice.md)); generic gateway, scheduling, KV, or capacity mechanics (linked, not re-taught); provider feature matrices and exact current tokenizers; acoustic DSP or codec implementation.

## Table of Contents

1. [The serving pipeline is three different machines](#the-serving-pipeline-is-three-different-machines)
2. [Images: resolution is a budget you choose](#images-resolution-is-a-budget-you-choose)
3. [Encoders, LLM stages, and caches](#encoders-llm-stages-and-caches)
4. [Multimodal prefix identity](#multimodal-prefix-identity)
5. [Heterogeneous batching and placement](#heterogeneous-batching-and-placement)
6. [Worked example: VLM memory and TTFT budget](#worked-example-vlm-memory-and-ttft-budget)
7. [Audio codec and token economics](#audio-codec-and-token-economics)
8. [ASR, TTS, and LLM boundaries](#asr-tts-and-llm-boundaries)
9. [Worked example: audio latency and barge-in budgets](#worked-example-audio-latency-and-barge-in-budgets)
10. [Jitter, cancellation, and realtime SLOs](#jitter-cancellation-and-realtime-slos)
11. [Baselines, metrics, and failure analysis](#baselines-metrics-and-failure-analysis)
12. [Security, privacy, reliability, and cost tradeoffs](#security-privacy-reliability-and-cost-tradeoffs)
13. [Changed-constraint exercises and one negative result](#changed-constraint-exercises-and-one-negative-result)
14. [Spoken answer, follow-ups, and red flags](#spoken-answer-follow-ups-and-red-flags)
15. [Primary references](#primary-references)

---

## The serving pipeline is three different machines

A multimodal request is a pipeline of stages with different clocks, units, and failure modes. Only the middle of it is "an LLM request".

```mermaid
flowchart LR
    M["Media ingest<br/>validate, fetch, decode, resize, cap"] --> E["Encoder + connector<br/>patches → embeddings → LLM space"]
    T["Text<br/>template + tokenize"] --> P["Prompt assembly<br/>text + visual/audio positions"]
    E --> P
    P --> L["LLM prefill → decode"]
    L --> S["Stream / TTS / audio out"]
    E -. "media digest cache" .-> C1[(Embedding cache)]
    P -. "prefix identity" .-> C2[(KV prefix cache)]
    S -. "turn epoch + cancel" .-> X["Cancellation"]
```

Four mental models carry the design:

- **Media is converted into a token budget before prefill.** Resolution, tile count, frame rate, and codec settings are serving decisions, not just quality settings; they move TTFT, KV, and cost together.
- **Encoder and LLM are heterogeneous stages.** The encoder runs a prefill-like pass once per media item; the LLM then runs prefill over the resulting visual tokens plus text and decodes output. They have different compute shapes, memory needs, and caching lifetimes, so batching and placement can be chosen separately.
- **Realtime is a turn budget, not a token budget.** Users experience end-of-speech to first audio; that span includes endpointing, ASR, retrieval/LLM, TTS, network, and playout buffer. Server-side TTFT is one term.
- **Cancellation is a correctness feature.** A barge-in or disconnect must stop LLM decode, TTS, and queued audio work; otherwise the user hears stale speech, the model thinks it said something it did not, and the fleet bills GPU time for audio nobody heard.

## Images: resolution is a budget you choose

Image preprocessing sits on the critical path before any model work: fetch or receive bytes, validate type and dimensions, decode, EXIF-orient, resize/crop, normalize, then patchify. It is CPU- and memory-heavy, unbounded in the worst case, and a classic source of p99 TTFT spikes when a 20 MP photo hits a shared worker pool.

| Step | What it decides | Serving hazard |
|---|---|---|
| Validate and fetch | Dimensions, bytes, content type, trusted source | Decompression bombs, huge pixel counts, SSRF via remote URLs, slow object-store reads |
| Decode and orient | RGB pixels, EXIF rotation, color profile | CPU spikes and memory per request; inconsistent orientation changes what the model sees |
| Resize/crop/tile | Effective resolution and crop grid | Different choices produce different token counts and therefore different cache keys |
| Normalize/patchify | Patch grid and pixel statistics | Tokenizer/preprocessor revision mismatch invalidates embeddings and prefixes |

**Token arithmetic.** For a ViT-style patch grid with patch size `p` and an `m × m` spatial merge before the LLM, one visual token covers `m × p` pixels per side, so `visual_tokens ≈ ceil(H/(m·p)) × ceil(W/(m·p))` (plus any special tokens such as row separators or a tile thumbnail). Using the illustrative model shared with the application chapter — 16-pixel patches and a 2×2 merge, so one token covers 32×32 pixels, `visual_tokens ≈ (H/32) × (W/32)`. Cost is quadratic in side length: doubling both dimensions quadruples visual tokens, LLM prefill and KV grow linearly in those tokens, and encoder self-attention over patches can grow quadratically unless bounded (omitted from the weight-FLOP estimates below).

| Image or tile | Patches before merge | Visual tokens | Relative tokens |
|---|---:|---:|---:|
| 512 × 512 | 32 × 32 = 1,024 | 256 | 1× |
| 896 × 896 | 56 × 56 = 3,136 | 784 | 3.1× |
| 1,024 × 1,024 | 64 × 64 = 4,096 | 1,024 | 4× |
| 2,048 × 2,048 | 128 × 128 = 16,384 | 4,096 | 16× |

**Dynamic resolution is a budget policy.** Fixed-resolution systems resize everything to one grid: predictable batching, wasted tokens on small images, lost detail on dense pages. Dynamic-resolution systems (for example the NaViT patch-packing line and Qwen2-VL's any-resolution approach; see [Primary references](#primary-references)) keep resolution variable and emit variable token counts. A production policy chooses an effective resolution or tile grid under a **visual-token cap**:

- Cap tokens per request and per tenant (for example, 1,024 tokens for chat images, up to 5,120 for a five-tile document pass), and make the cap an admission input, not an afterthought.
- Prefer a tile grid for documents: four local tiles plus an overview tile is a common illustrative pattern, and it multiplies both visual tokens and encoder patches by the tile count.
- Route by page type or capture quality to decide when high resolution is worth paying for (the application chapter's negative result examines the cost side). Video multiplies the budget by frames: 10 seconds at 1 frame/s and 1,024 tokens/frame is 10,240 visual tokens before audio or text — a KV and prefill problem, not a clip-quality choice alone.

## Encoders, LLM stages, and caches

**Encoder stage.** A vision tower runs its own forward pass over patches, and a connector/projector maps the outputs into the LLM's hidden dimension. Using weight-FLOP arithmetic `2 × N_encoder × patches` (attention and overheads added separately), the illustrative 0.6B-parameter encoder costs `2 × 0.6e9 × 4,096 = 4.9 TFLOP` for a 1,024 × 1,024 image at 16-pixel patches. The encoder is a prefill-shaped job: it runs once per image, not once per generated token, and its activations spike with patch count.

**LLM stage.** Visual tokens then enter the prompt at placeholder positions and are prefilled and cached like text tokens; they consume the same KV and prefill FLOPs per token. At 8B parameters, a 1,024-token image adds `2 × 8e9 × 1,024 = 16.4 TFLOP` of prefill and `1,024 × 0.131 MB = 0.134 GB` of BF16 KV under the 128 KiB/token layout — before the text prompt and output.

**Three caches, three identities.** Do not talk about "the multimodal cache". Separate them:

| Cache | Key includes | Saves | Miss or stale risk |
|---|---|---|---|
| **Preprocessing cache** | Media digest + size caps + decode/resize config | CPU decode/resize time and memory spikes | Orientation or resize config change yields different pixels but same key if omitted |
| **Embedding cache** | Media digest + preprocessing config + encoder revision + connector revision + model revision + tenant scope | Encoder FLOPs, activation memory, and encoder queue delay | Reusing embeddings across a model/connector or preprocessing change; private images leaking across tenants |
| **KV prefix cache** | Exact token prefix after template + visual/audio identity (hashes or placeholders) + model, adapter, positional config, KV precision, tenant salt | LLM prefill of visual and text prefix; KV writes and memory duplication | Any change before the image (system prompt, instruction, previous turn), or a different image resolution/token count, shifts prefix and invalidates reuse |

A practical decomposition is: preprocessing/embedding caches live where the encoder runs, keyed by media content and encoder configuration; the KV prefix cache lives inside the LLM engine, keyed by the exact token stream plus multimodal identity. The engine's prefix hashing already includes extra values such as multimodal hashes and cache salts ([Engine Surgery](ai-inference-engine-surgery.md), [KV Cache Management](ai-inference-kv-cache.md)); the serving job is to make sure the gateway/router and the engine agree on those identity fields and that the full prefix really is stable.

**Embedding cache economics.** One 1,024-visual-token image embedded at hidden size 4,096 in BF16 is `1,024 × 4,096 × 2 B ≈ 8.4 MB` (`0.0084 GB`). Encoder recomputation for that image is about 12 ms at 400 TFLOP/s effective and 4.9 TFLOP; at 25 GB/s network, shipping an 8.4 MB embedding takes about 0.34 ms, so disaggregating the encoder is attractive when compute or HBM contention dominates, not because transfer is expensive. Caching 10,000 hot embeddings at 8.4 MB each is 84 GB of host memory — size the cache against expected reuse, not wishful hit rates, and require tenant scoping and purge.

## Multimodal prefix identity

A multimodal prefix is identified by everything that determines the hidden states of the prefix, not just the image bytes:

```text
prefix identity =
  model weights revision + tokenizer + chat template + positional config
  + encoder/connector revision + preprocessing config (resolution, tiles, crop, normalization)
  + exact image/audio content digest (or embedding hash) + audio codec/features config
  + exact token sequence and positions around the media placeholders
  + adapters + KV precision/cache version + tenant namespace/salt
```

The same photo at 896×896 and 1,024×1,024 produces different visual-token counts, so the text after it starts at different positions and the whole downstream prefix differs. A changed system prompt, a different instruction before the image, or a new template invalidates reuse even if the image is byte-identical. Two turns of the same conversation can reuse the KV prefix only when the prefix tokens and positions match; the new user text still prefills. Conversely, an image-only embedding cache hit does **not** imply a KV hit — the LLM may still have to prefill the visual tokens.

On privacy: user photos, medical images, recorded audio, and documents are private data. Scope embedding and KV caches by tenant and session policy, purge on deletion or revocation, avoid cross-tenant reuse of private media, and treat a cache hit as an optimization, never as authorization ([KV Cache Management](ai-inference-kv-cache.md), [Safety, Privacy & Reliability](ai-safety.md)). Do not log raw media or embeddings by default; embeddings may still be sensitive derived data and retention applies.

## Heterogeneous batching and placement

A multimodal pool is heterogeneous long before the LLM sees it: text-only chat, single-image questions, multi-image pages, video clips, audio turns, and batch document jobs all share capacity. Low-background tasks from [Scheduling, Batching & Concurrency](ai-inference-scheduling-concurrency.md) apply, with media-specific twists.

**Encoder work is not chunked like text prefill.** A 1,024 × 1,024 image runs a full encoder pass (4.9 TFLOP in the example) before the LLM sees a token. If long text prefills are chunked to protect decode ITL, an image encoder job still behaves like a large indivisible prefill block unless the implementation can split or defer it. Large images, multi-tile pages, and video frames can therefore cause TTFT and ITL spikes that a text-only token budget never reveals.

**Batching the encoder.** Fixed-resolution images batch cleanly; dynamic-resolution images vary in patch count, so batching needs padding, bucketing, or sequence packing to avoid wasting compute. The encoder batch's shapes and padding are a real throughput lever: a batch padded to the largest image in the batch pays for pixels that request does not have.

**Batching the LLM.** Once visuals are tokens, the LLM side is ordinary prefill and decode: admission reserves visual plus text prompt tokens and output KV, and chunked prefill protects running decodes from long image prefills. Heterogeneous image sizes make the prompt-length distribution heavier-tailed than text chat; cap visual tokens per request and per batch, or schedule image-heavy requests in a separate fair queue. [Scheduling, Batching & Concurrency](ai-inference-scheduling-concurrency.md) covers the budget mechanics. Measure encoder queue/service time separately from LLM queue/prefill/decode; visual tokens per request; padding waste; TTFT by image count and resolution; ITL during image-heavy batches; KV high-water mark; and per-tenant visual token consumption.

**Placement options.** Colocating encoder and LLM on the same GPU is simplest: one pool, one failure domain, shared HBM, no embedding transfer. It also means encoder weights and activations compete with LLM weights and KV, and one high-resolution encode can stall decode steps. Disaggregating the encoder onto its own pool (engines such as vLLM document a disaggregated encoder example; verify current support and maturity for your version) isolates compute shapes and lets each pool scale independently, at the cost of a network hop for embeddings, a second queue, and a second failure domain. For a small VLM with a 1–2 MP image, colocation is usually the right first design; for high-resolution document or video traffic with mixed text chat, separate pools or separate queues with explicit work budgets are easier to reason about.

## Worked example: VLM memory and TTFT budget

**Assumptions (illustrative, not measured).** One H100 SXM 80 GB (3.35 TB/s HBM; 989 TFLOPS dense BF16 peak). Assume 400 TFLOP/s effective for encoder and prefill compute (≈40% of peak) and 2.68 TB/s effective bandwidth (80% of peak). An 8B-class VLM: 32 layers, 8 KV heads, head dimension 128, BF16 KV → `2 × 32 × 8 × 128 × 2 = 131,072 B/token` = **0.131072 MB/token** (128 KiB); LLM BF16 weights 16 GB. Vision encoder 0.6B parameters BF16 ≈ 1.2 GB; connector ≈ 0.1 GB. Workspace/activations 4 GB; reserve 4 GB (lower than the 10 GB/GPU used for 70B multi-GPU examples; this is a single-GPU 8B assumption). KV budget = `80 − 16 − 1.3 − 4 − 4 = 54.7 GB`, about **417,000 token slots**.

Each request has 300 text prompt tokens and 300 output tokens. Fixed per-request overhead is assumed 50 ms: gateway/auth/validate 10 ms, media fetch + decode + resize 25 ms (for images up to about 2 MP; larger images will cost more), template/tokenize 5 ms, first-token sampling/detokenize/delivery 10 ms. Encoder FLOPs = `2 × 0.6e9 × patches`; LLM prefill FLOPs = `2 × 8e9 × (visual_tokens + 300)`; connector ≈ 1 ms per image. Attention, kernel overhead, network outside the 10 ms, queueing, and decode interference are omitted here and addressed below.

| Image or pass | Visual tokens | Encoder FLOPs | LLM prefill FLOPs | Est. TTFT | Max KV per request | In-flight at KV limit |
|---|---:|---:|---:|---:|---:|---:|
| Text-only (300 prompt) | 0 | — | 4.8 TFLOP | **62 ms** | 0.079 GB | 696 |
| 512 × 512 | 256 | 1.2 TFLOP | 8.9 TFLOP | **76 ms** | 0.112 GB | 487 |
| 896 × 896 | 784 | 3.8 TFLOP | 17.3 TFLOP | **104 ms** | 0.181 GB | 302 |
| 1,024 × 1,024 | 1,024 | 4.9 TFLOP | 21.2 TFLOP | **116 ms** | 0.213 GB | 257 |
| 2,048 × 2,048 | 4,096 | 19.7 TFLOP | 70.3 TFLOP | **276 ms** | 0.616 GB | 89 |
| Five 1,024 tiles | 5,120 | 24.6 TFLOP | 86.7 TFLOP | **333 ms** | 0.750 GB | 73 |

*TTFT arithmetic for 1,024 × 1,024:* encoder `4.9 TFLOP / 400 TFLOP/s = 12.3 ms`; prefill `21.2 / 400 = 53.0 ms`; total `50 + 12.3 + 1 + 53.0 = 116.3 ms`. *KV:* `(1,024 + 300 + 300) × 0.131072 MB = 0.213 GB`. The table assumes one image per request unless stated; connector time is 5 ms in the five-tile row.

**Reading the budget.** At low load, TTFT is small and the image more than doubles it (62 → 116 ms) while adding 16.4 TFLOP of prefill and 0.134 GB of KV. KV is *not* the binding resource: 257 concurrent 1,024-token-image requests fit at their maximum footprint, far above any realistic concurrency at this arrival rate. **Compute is.** At 10 requests/s with 300 output tokens each (3,000 output tokens/s), encoder plus prefill demand is `10 × (4.9 + 21.2) = 261 TFLOP/s` — **65% of one GPU's assumed effective compute** before any decode step runs. Decode at 10 req/s with 40 ms TPOT would keep roughly `10 × 300 × 0.040 = 120` sequences in decode, holding `120 × (1,324 + 150) × 0.131 MB ≈ 23 GB` of KV (well under 54.7 GB). Time-sharing the remaining compute gives a step time near `(16 GB + 23 GB) / 2.68 TB/s ÷ (1 − 0.65) ≈ 41 ms`, already at the edge of a 40–50 ms TPOT target. At 20 requests/s, encoder plus prefill alone would want 130% of the GPU. The lever order is therefore: cut visual tokens per request, add a replica, or reduce encoder/prefill interference — not "buy more KV".

**Sensitivity.** Moving from 1,024² to a five-tile page raises prefill-plus-encoder compute by `(24.6 + 86.7) / (4.9 + 21.2) ≈ 4.3×` and KV by 3.5×; one GPU can prefill only about `400 / 111.3 ≈ 3.6` five-tile requests/s before decode. A 2,048² single image is cheaper than five tiles only because it carries 4,096 rather than 5,120 visual tokens. Routing dense-page traffic to OCR text (the cheap path in the application chapter) is often a serving decision: it cuts visual tokens to zero on the 90% of pages where resolution does not change the answer.

## Audio codec and token economics

Audio has two cost curves: the transport cost of moving waveforms, and the model cost of the tokens or text that represent them.

| Representation | Rate | Per minute | What it affects |
|---|---|---|---|
| 16 kHz mono PCM16 | 256 kbit/s = 32 kB/s | 1.92 MB | Uplink/downlink bandwidth, storage, raw-audio retention |
| 48 kHz stereo PCM16 | 1,536 kbit/s = 192 kB/s | 11.52 MB | Media quality; mobile/network budget |
| Opus at 24 kbit/s (RFC 6716) | 24 kbit/s = 3 kB/s | 0.18 MB | About 10.7× smaller than 16 kHz PCM; codec delay and loss concealment matter |
| Text transcript | ~3–4 tokens/s of English speech (illustrative) | ~200 tokens | LLM prefill/KV; inspectable, auditable, cheap to store |
| Audio-native codec tokens (e.g., EnCodec-style neural codecs) | ~100 tokens/s (illustrative: 12.5 frames/s × 8 codebooks) | ~6,000 tokens | LLM prefill/KV and generation cadence; 30× the transcript's token count |

*Assumptions:* 16 kHz mono PCM16 is `16,000 × 2 B = 32,000 B/s`; Opus 24 kbit/s is `3,000 B/s`; English token rates vary by language, domain, and tokenizer. Opus spans 6–510 kbit/s with algorithmic delays from 5 ms to 65.2 ms (RFC 6716, 2012), and its LP/MDCT layers use different frame durations; frame size and jitter-buffer policy are latency choices. The audio-native row is a **hypothetical codec setting**, not a specific product: at 100 tokens/s, a 60-second call is 6,000 tokens and `6,000 × 0.131 MB ≈ 0.786 GB` of KV under the 8B layout above; a three-minute call is 18,000 tokens and 2.36 GB, versus 0.079 GB for a ~600-token transcript.

The ordering conclusion is durable even though the exact numbers vary: **cascade voice systems** (ASR → text LLM → TTS) pay a transcript-sized token budget and a multi-hop latency chain, while **audio-native** systems remove hops and preserve prosody but turn every second of audio into many tokens, growing context and KV by roughly 30× in this illustration. Full-duplex speech-to-speech research systems such as Moshi report a 160 ms theoretical / 200 ms practical latency in their own setup; that is a research result for a different architecture, not a target you can assume for a cascaded product. Choose the architecture against your latency, auditability, grounding, and context-length constraints ([Multimodal, Document & Voice AI](ai-multimodal-document-voice.md)).

## ASR, TTS, and LLM boundaries

A cascaded voice turn crosses four serving boundaries. Each boundary needs a contract for data, latency, cancellation, and failure.

| Stage | Streaming unit | Clock starts / ends | Serving concern | Failure behavior |
|---|---|---|---|---|
| Capture → transport | 20 ms audio frames, encoded | Client speech onset / server receipt | Jitter, packet loss, echo cancellation, uplink bandwidth | Underruns, dropped syllables; reconnect with sequence numbers |
| VAD / endpointing | Frames + silence rule | Speech end / end-of-turn decision | False cutoffs vs latency; ruining echo cancellation causes self-barge-in | Re-prompt, longer wait, or client-side fallback |
| ASR | Partial hypotheses → final transcript | Audio arrival / final transcript | Model pool size, finalization pass, punctuation/entity repair, diarization | Retry/partial handling, human handoff, or ask user to repeat |
| Retrieval + LLM | Text tokens / events | Final transcript / first LLM token | Queueing, prefill, decode; prompt/cache identity across turns | Fallback model or cached/grounded answer; explicit error event |
| TTS | Phrase/clause audio chunks | First text available / first audio chunk, then continuous | First-chunk size vs prosody, pre-warmed voice, synthesis rate vs playback rate | Fallback voice, text response, or end call with an error event |

**Partial transcripts are not final.** An ASR partial can change the last words; starting retrieval or a side-effecting tool call on a partial transcript is a correctness risk, not just a latency win. Overlapping retrieval with ASR finalization is a legitimate lever when the retrieval is read-only and cheap to redo; the application chapter lists its tradeoff (wrong retrieval vs latency). The LLM boundary should know whether it is answering a partial or final hypothesis.

**Text tokens are the TTS prompt, and TTS is a streaming consumer.** If the LLM emits one token every 30 ms and TTS needs a clause before it can produce natural prosody, first-audio latency is `TTFT + time to first clause + TTS first-chunk time`, not `TTFT + one token`. Buffering more text gives better prosody and fewer audible joins; buffering less lowers latency and risks choppy speech. Pre-warm the TTS voice so first-chunk time does not include model load. At the serving layer, TTS is another model with its own queue, real-time factor, and failure domain; it can fall behind playback, in which case the client hears gaps or the server must have generated ahead.

**Where the boundaries are measured.** Put monotonic timestamps on audio arrival, endpointing decision, final transcript, retrieval done, LLM first token, first TTS chunk, first audio packet sent, and first audio played. Server-side metrics cannot see endpointing or device playout; client-side metrics cannot separate engine prefill from gateway queue. A realtime SLO needs both and a shared trace ID, or every team will blame the stage it cannot see.

## Worked example: audio latency and barge-in budgets

This budget reuses the illustrative assumptions from [Multimodal, Document & Voice AI](ai-multimodal-document-voice.md) so the two chapters describe the same system at different layers.

**Assumptions (illustrative, not measured).** A cascaded voice assistant. Target: p95 ≤ 1,500 ms from end of user speech to first assistant audio. Component figures are hypothetical; p95s are not additive, so the p95 sum is a conservative bound and the end-to-end p95 must be measured with synchronized clocks.

| Component (end of user speech → first audio) | p50 | p95 | Serving notes |
|---|---:|---:|---|
| Endpointing / end-of-turn confirmation | 250 ms | 450 ms | 400 ms silence rule in this example; semantic detectors trade false cutoffs for latency |
| ASR finalization | 150 ms | 300 ms | Partials already stream; entity repair may add a pass |
| **Orchestration: retrieval + LLM TTFT** | **450 ms** | **700 ms** | Decomposed below; retrieval can overlap ASR |
| TTS first audio chunk | 150 ms | 250 ms | Phrase-boundary streaming; text normalization, voice warm-up |
| Downlink + jitter buffer + playout scheduling | 100 ms | 150 ms | Buffer size vs underrun; uplink arrived before endpointing |
| **Sum** | **1,100 ms** | **1,850 ms** | Conservative bound; p95 is 350 ms over target if stage tails align |

**Serving-side decomposition of the 450/700 ms orchestration term** (illustrative, and consistent with the row above):

| Sub-stage | p50 | p95 | What moves it |
|---|---:|---:|---|
| Gateway auth, admission, queue wait | 50 ms | 120 ms | Capacity reserved for voice; admission policy; tenant priority |
| Retrieval / tool round trip | 100 ms | 200 ms | Index latency, depth, whether overlapped with ASR |
| Encode + prefill + first LLM token | 250 ms | 310 ms | Prompt length, prefix-cache hit, prefill interference, model size |
| Detokenize + handoff to TTS | 50 ms | 70 ms | Tokenizer/detokenizer stalls, event-loop blocking, buffering |
| **Orchestration total** | **450 ms** | **700 ms** | Prefill+queue is the serving lever; retrieval is the app lever |

At p50 the turn is 1,100 ms, leaving 400 ms of headroom to the 1,500 ms target. At p95 the conservative bound is 1,850 ms; to close a 350 ms gap, a team might combine a semantic end-of-turn detector (endpointing 450 → 350 ms, −100), overlapping retrieval with ASR finalization (−200), and reserving a voice pool that cuts queue p95 from 120 to 60 ms (−60): `1,850 − 360 = 1,490 ms`, just inside. Every cut adds a failure mode to evaluate: false cutoffs, stale retrieval, or over-reservation that idles GPUs. If the actual p95 of the sum is lower because stage tails are not correlated, measure rather than assume; conversely, a single shared GPU pool can make queue time and prefill time correlate, which makes the conservative bound closer to reality.

**Barge-in budget (illustrative target: stop playback ≤ 300 ms from speech onset).** The application chapter's timeline is: VAD detection 100 ms + client→server cancel 40 ms + server stops/supersedes 60 ms + client flushes buffer 40 ms + audio device pipeline 60 ms = **300 ms**. The serving-side obligations inside that budget are:

1. **Cancel reaches the right turn and stops work.** Every generated token and audio chunk carries a turn/epoch ID; a cancel names the epoch, and a late cancel must be a no-op for a newer turn. Propagate cancel to the LLM engine (abort decode, release KV), TTS (drop queued chunks), and any tool/retrieval work within the 60 ms slice; abort latency is engine- and framework-specific, so verify it on your stack.
2. **Count the waste.** Tokens generated before cancellation, TTS audio synthesized but never played, and queued audio flushed on the client are real cost. Track "generated audio seconds vs played audio seconds" and tokens billed vs heard; do not bill or claim usage you cannot attribute, and do not treat cancellation as a free no-op in capacity planning.
3. **Rebase history on what was heard.** The conversation record should reflect what actually played before playback stopped (plus a marker for the interrupted assistant turn), not the full text the LLM generated. Otherwise later turns reason about sentences the user never heard. Precise boundaries require client timestamps/acknowledgements of played audio; make this a protocol field, not a guess.

## Jitter, cancellation, and realtime SLOs

**Jitter is end-to-end.** Packet jitter comes from the transport, but perceived choppiness also comes from LLM token cadence, prefill interference, TTS chunk boundaries, and server scheduling. A 40 ms jitter buffer on a link with ~80 ms p95 jitter saves latency but risks underruns; a 120 ms buffer is smoother but adds 120 ms to every turn and narrows the 1,500 ms budget (the application chapter works this tradeoff). Server-side, smoothness means: keep audio chunks at a stable cadence, avoid blocking the event loop during detokenization or TTS handoff, generate TTS ahead of real-time when there is slack, and decouple audio chunking from LLM token boundaries. A stuttering answer is a pipeline diagnosis, not automatically an LLM diagnosis.

**Cancellation scopes.** There are four different cancels, and they are not interchangeable: client audio abort (new turn), client disconnect (close socket/HTTP), server timeout/deadline (budget exhausted), and policy stop (safety or content action). Each should stop a defined set of work: LLM decode, TTS synthesis, encoder jobs for not-yet-started media, queued audio, and downstream tools. Cancellation is idempotent and logged with turn ID and reason; it is never retried. For text streams, the first byte is the commit point; for voice, the **first audible sample** is the commit point — audio already in the client buffer has been "sent" even if the server has not sent the last chunk.

**Realtime SLOs should be split by what the serving team controls.**

| SLO (illustrative) | Definition | Measurement boundary | Why separate |
|---|---|---|---|
| Turn latency | p95 end-of-speech → first assistant audio ≤ 1,500 ms | Client capture/playback clocks + server stage timestamps | Product-level; includes endpointing, ASR, network, and TTS |
| Server response path | p95 final transcript → first TTS chunk ≤ 700 ms | Server stage timestamps | Directly movable by capacity, caching, model routing |
| Barge-in stop | p95 speech onset → assistant audio silent ≤ 300 ms | Client VAD/playout + server cancel ack | Correctness and UX; depends on client buffer flush and server cancel |
| Server cancel stop | p95 cancel receipt → engine/TTS stopped ≤ 100 ms | Gateway/engine timestamps | Wasted-work and stale-audio control |
| Audio continuity | Underrun events per 1,000 call-minutes; p95 max gap | Client playout telemetry | Jitter buffer and TTS cadence; not an LLM metric |
| Abandonment | Calls ended by user within N seconds of assistant speech onset | Client events | The signal that latency or interruption is hurting users |

Use high-percentile targets and enough samples: a 99th percentile from a handful of calls is noise. Track per-tenant and per-device/network slices; a fleet p95 can hide a bad cellular slice or low-traffic route ([SLO, Error Budgets & Overload Economics](ai-sla-error-budgets.md) covers burn-rate and low-traffic measurement).

## Baselines, metrics, and failure analysis

Start with two baselines: the same request with **text only** (or OCR text instead of the image), and the same model with a **fixed image size** (for example 896×896). They separate "multimodal is expensive" from "this resolution, tile count, or cache state is expensive".

| Metric | Why it matters | Segment by |
|---|---|---|
| TTFT p50/p95/p99 | User-visible first token/audio | Image count, resolution/tile bucket, text length, cache hit/miss, tenant |
| Stage latencies: fetch/decode/resize, encoder queue + encode, prefill, decode, TTS first chunk | Finds the earliest causal stage | Pool, model/encoder revision, replica |
| Visual tokens per request; encoder patches; padding waste | Explains compute and KV | Image type, tenant, route |
| KV high-water mark; prefix hit rate; embedding cache hit rate | Capacity and cache health | Replica, tenant, prefix class |
| TPOT/ITL p95 and tail gaps | Decode interference from image prefills | Image batch, chunk budget |
| Audio: underrun rate, max gap, cancel-to-stop, generated vs played seconds | Realtime quality and waste | Device, network, turn type |

**Uncertainty and failure analysis.** Tail latency for image requests is driven by the largest images and the busiest batches; a mean over a uniform benchmark hides both. Report distributions and sample counts; compare configurations on the same arrival process and image mix; include cold cache and cold encoder states; and validate with a representative page-type mix rather than a single stock photo. Common earliest failures in this stack:

| Symptom | Likely stage | Evidence to collect |
|---|---|---|
| TTFT high after a template deploy | Multimodal prefix miss | Prefix token diff, cache hit rate by replica, visual token count |
| ITL spikes when image traffic arrives | Long image prefill on a shared GPU | Batch composition, per-step token budget, preemptions |
| Encoder cache shows hits but TTFT barely improves | LLM prefix still misses; visual tokens still prefill | Embedding vs KV hit rates separately; prefill token count |
| Audio choppy but LLM TPOT is normal | TTS queue/rate or jitter buffer | TTS first-chunk and inter-chunk timing, underrun events, buffer size |
| Assistant interrupts itself | Echo cancellation failure; self-triggered VAD | AEC state, VAD triggers during TTS, barge-in epoch IDs |
| User hears stale sentence after interruption | Client buffer not flushed or cancel lost | Turn IDs on chunks/cancel, last-played timestamp, late-chunk count |
| KV pressure from long calls | Audio-native tokens or long video frames | Tokens per call over time, context length, codec settings |

## Security, privacy, reliability, and cost tradeoffs

| Dimension | Serving-specific surface | Controls and tradeoffs |
|---|---|---|
| Untrusted media | Image decompression bombs, malformed audio/video, oversized dimensions, remote-fetch SSRF, hidden text/instructions in images or audio | Validate type/dimensions/bytes before decode where possible; sandbox decoders; size caps; no default external fetch; signed object-store URLs; treat media as untrusted data and keep authority in application code ([Safety, Privacy & Reliability](ai-safety.md)) |
| Private media | Photos, documents, medical images, recordings, transcripts, voiceprints; embeddings and KV derived from them | Tenant-scoped embedding/KV caches with purge and deletion propagation; encrypt at rest/in transit; redact logs/traces; retention and consent policy; no cross-tenant cache reuse without approved shared-prefix policy |
| Cache leakage | A cache hit can reveal that another tenant sent the same image; cache keys omitting tenant/encoder fields can return wrong or stale media | Tenant salts/namespaces, explicit key schema, isolate caches by trust domain, test for cross-tenant hits, invalidate on model/encoder/preprocessing release |
| Realtime reliability | Encoder pool outage, TTS failure, ASR failure, client disconnect, jitter, cancellation races | Timeouts and fallbacks at each boundary (text-only answer, OCR path, alternate TTS, explicit error event); idempotent turn IDs; cancel propagation; reserve voice capacity; shed batch before voice; rehearse barge-in and disconnect drills |
| Capacity and cost | Encoder HBM and compute, visual/audio token KV, media egress, TTS GPU, wasted generated audio | Cap visual/audio tokens per request and tenant; choose colocated vs separate encoder pool by measured contention; cache hot media with measured reuse; price per request and per audio minute including wasted audio and retries; report cost per good outcome, not just per token |

**Illustrative cost note.** At an assumed $3 per H100 GPU-hour, one 8B VLM replica costs $0.05/min. Serving 1,024² single-image requests at 10 req/s means 36,000 requests/hour on roughly one GPU's worth of encoder+prefill work, or about `$3 / 36,000 ≈ $0.000083` per request in allocated GPU cost before decode and failed-request overhead — about $83 per million requests. The same request as text-only uses roughly one fifth of the prefill-plus-encoder FLOPs, which is why the resolution policy is a margin decision as well as a latency decision. Cloud rates and utilization vary; treat these as arithmetic assumptions, not quotes.

## Changed-constraint exercises and one negative result

Answer each as a diff to your design, naming the first metric that moves and the first stage that breaks:

1. **Traffic doubles to 20 req/s at 1,024² per image.** Encoder+prefill demand hits ~130% of one GPU's assumed effective compute before decode; add a replica, cut visual tokens (resolution/tiles), or route some pages to OCR; KV is still only ~40% of the 54.7 GB budget, so buying KV would not fix it.
2. **Pages become 4K scans.** Visual tokens grow quadratically; cap effective resolution and tile count, add OCR fallback for text-heavy pages, and expect encoder attention plus prefill to dominate. Do not raise the cap without measuring the accuracy gain per slice.
3. **The encoder moves to a separate GPU pool.** Embedding transfer is tiny (about 8.4 MB and 0.34 ms at 25 GB/s in the example), so the win is isolating compute and HBM contention; the cost is a second queue and failure domain. Add timeouts and a text-only/OCR fallback when the encoder pool is down.
4. **Calls last 10 minutes instead of 3.** Audio-native context grows to about 60,000 tokens and 7.9 GB of KV under the illustrative codec and 8B layout; cap call/context duration, summarize or truncate older audio, or use a cascade transcript. A cascade transcript for 10 minutes is only a few thousand tokens.
5. **Barge-in must stop audio in 100 ms instead of 300 ms.** Local detection + flush + device pipeline already approach 200 ms in the illustrative timeline; generate less lookahead audio, shrink the client buffer, and accept more underruns or faster cancel detection. Server cancel still must be fast and idempotent.
6. **The system prompt or instruction before the image changes every turn.** The embedding cache may still hit, but the KV prefix misses every time; expect visual-token prefill and KV allocation on every turn. Move stable instructions before the media and keep per-turn text after it if you want prefix reuse.
**Negative result (illustrative arithmetic, not a measured study).** A team adds a per-image embedding cache and reports "90% image cache hit rate". But the KV prefix cache still misses because the per-turn instruction precedes the image and the template changed last week. On the 1,024² example, the cache saves the encoder's 4.9 TFLOP and ~12 ms, while the LLM still prefills all 1,024 visual tokens: prefill-plus-encoder demand at 10 req/s falls only from 261 to 212 TFLOP/s (65% → 53% of effective compute), and TTFT falls from about 116 ms to about 104 ms — a ~10% improvement despite the headline hit rate. The general lesson: **stage caches are not end-to-end prefix caches.** Attribute cache improvements with two counters — embedding-cache hits and KV-prefix hits — and compute TTFT saved from each; never infer prefix reuse from an encoder or media cache hit.

## Spoken answer, follow-ups, and red flags

**60–90 second spoken answer.** "For multimodal and realtime serving, I first convert media into serving units: visual tokens from resolution and patch merge, encoder FLOPs, LLM prefill and KV, and for audio the codec bitrate and token rate. I separate three caches — preprocessing, embedding, and KV prefix — because their keys differ and a hit in one does not imply a hit in the other; prefix identity includes media digest, preprocessing, encoder/connector revision, model/tokenizer, positions, and tenant scope. I budget TTFT as fetch/decode, encoder, connector, LLM prefill, and delivery, and check which resource binds: in an 8B VLM example, a 1,024² image adds about 21 TFLOP of prefill and 0.13 GB of KV; at 10 requests/s encoder plus prefill is about 65% of one H100, so compute binds before KV. For voice, I treat turn latency as end-of-speech to first audio across endpointing, ASR, retrieval and LLM, TTS, and jitter buffer, and I keep barge-in and cancellation as correctness features: turn epochs, cancel propagation to LLM and TTS, flush client audio, count wasted generated audio, and rebase history on what was actually heard. I would instrument each stage separately and validate with representative image sizes and device/network profiles before promising a realtime SLO."

**Likely follow-ups.**

- *Why not just resize everything to 896×896?* Predictable tokens and batching, but dense pages and small text lose accuracy; dynamic resolution lets you spend tokens where they matter. Use a token cap and route by page type or confidence, and evaluate accuracy per slice against the extra cost.
- *Why three caches instead of one?* Preprocessing depends on decode/resize config, embeddings depend on encoder/connector, KV depends on exact prefix and LLM state. Conflating them produces wrong-key hits or misses that look like model regressions.
- *Where does an image go in the prompt for prefix reuse?* Put stable instructions and the media in the stable prefix; put per-turn text after it. Otherwise every turn invalidates the KV prefix even when the image is identical.
- *How do you choose colocated vs separate encoder?* Measure encoder queue, HBM, and ITL interference on the target mix; colocated is simpler for small images, separate pools help when high-resolution encodes or mixed text/vision traffic interfere with decode. Embedding transfer is usually small; queueing and failure domains are the main costs.
- *What is the realtime SLO?* End-of-speech to first audio p95 (1,500 ms in the illustrative example), with separate server-side sub-SLOs, barge-in stop, and audio continuity. p95s of components are not additive; measure end-to-end with synchronized clocks and sufficient samples.
- *What happens on disconnect or barge-in?* Cancel by turn epoch, stop LLM decode and TTS, drop queued audio, settle usage from what was generated, and rebase history on what was played. Cancellation is idempotent and logged; verify engine/TTS abort latency on your stack.
- *How do you keep one tenant from hurting others?* Per-tenant visual/audio token budgets and queue weights, isolated or reserved voice capacity, cache namespaces, and per-tenant stage metrics; a noisy high-resolution job should not consume shared voice capacity.
**Red flags:** Treating an image as a single "input" with no token/FLOP/KV arithmetic; assuming embedding-cache hits give prefix-cache hits; ignoring encoder compute or HBM weight residency; claiming realtime speech-to-speech latency from a cascade budget or vice versa; no barge-in epoch or history-rebase rule; letting client buffers absorb unlimited stale audio; measuring only server TTFT for a product SLO; ignoring low-traffic tail measurement; caching user media across tenants; forgetting that video frames and audio-native tokens grow KV over a long call.

## Primary references

All numeric examples are illustrative. References below are primary sources for mechanisms; engine features, tokenizer details, and codec behavior are version-sensitive and should be verified against the versions you run.

1. **Dosovitskiy et al., "An Image Is Worth 16x16 Words: Transformers for Image Recognition at Scale" (ViT), ICLR 2021** — patch-based vision encoding and attention cost. <https://arxiv.org/abs/2010.11929>
2. **Dehghani et al., "Patch n' Pack: NaViT, a Vision Transformer for any Aspect Ratio and Resolution," NeurIPS 2023** — sequence packing for variable resolutions and the test-time cost/performance tradeoff. <https://arxiv.org/abs/2307.06304>
3. **Wang et al., "Qwen2-VL: Enhancing Vision-Language Model's Perception of the World at Any Resolution," 2024** — naive dynamic resolution, M-RoPE, and variable visual-token counts. <https://arxiv.org/abs/2409.12191>
4. **Valin, Vos, and Terriberry, "Definition of the Opus Audio Codec," RFC 6716, September 2012** — 6–510 kbit/s, 5–65.2 ms algorithmic delay, frame durations and packet-loss concealment. <https://www.rfc-editor.org/rfc/rfc6716.html>
5. **Défossez et al., "High Fidelity Neural Audio Compression" (EnCodec), 2022** — streaming neural audio codec and residual quantization. <https://arxiv.org/abs/2210.13438>
6. **Défossez et al., "Moshi: a speech-text foundation model for real-time dialogue," 2024** — full-duplex speech-to-speech framing; authors report 160 ms theoretical / 200 ms practical latency in their setup. <https://arxiv.org/abs/2410.00037>
7. **vLLM documentation: Multimodal Inputs, Automatic Prefix Caching, and Disaggregated Encoder** (accessed December 2026; features and flags change by release) — engine-side multimodal processing, cache identity, and encoder placement examples. <https://docs.vllm.ai/en/stable/features/multimodal_inputs/>
8. **App-layer companion:** [Multimodal, Document & Voice AI](ai-multimodal-document-voice.md) — OCR/layout, VLM application patterns, ASR/diarization/TTS quality, cross-modal grounding, app-level latency/cost arithmetic, and voice-assistant traces.
