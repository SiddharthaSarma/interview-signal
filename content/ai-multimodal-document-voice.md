# Multimodal, Document & Voice AI — Interview Guide

A multimodal system is a relay race of lossy conversions: **capture → normalize → encode → ground → deliver**. A scanned page, a café microphone, and a camera frame each throw away information before any model sees them, and every later stage faithfully propagates what survived. The model is one leg of the race; most production failures are introduced in the handoffs.

> **Interview framing:** "The model read it wrong" is almost never a complete diagnosis. Strong candidates name the modality stage that lost the information, the evidence artifact that proves it, the metric that would have caught it, and the latency or cost term it consumes. App design and evaluation live here; GPU serving, batching, and cache scheduling for these workloads live in [Multimodal & Realtime Serving](ai-multimodal-realtime-serving.md).

---

## Learning contract

**Role and level.** Document-AI, vision, speech, realtime-assistant, and full-stack+AI roles; senior level (roughly 5+ years), applied-ML or product-engineering background. **Prerequisites:** [RAG Deep Dive](ai-rag.md) for ingestion, chunking, and grounded answers; [LLM Fundamentals](ai-llm-fundamentals.md) for the multimodal encoder → projector → LLM picture; [Evaluation & Metrics](ai-evaluation.md) for datasets, judges, and uncertainty; [AI System Design](ai-system-design.md) for the request path and fallback ladder. **Reading time:** 55–70 minutes plus the two trace diagnoses.

**Outcomes — you can, without notes:**

1. Choose a pipeline and evidence contract for document QA or a voice assistant, and justify where visual or audio understanding is actually required.
2. Estimate visual-token, audio-minute, storage, and token-cost budgets with explicit assumptions and units, and route expensive modalities to the slices that need them.
3. Diagnose a multimodal failure trace and attribute each symptom to capture, layout/OCR, retrieval, VLM, ASR, diarization, TTS, transport, or turn management — and say what telemetry would have made it visible.
4. Design modality-specific datasets, metrics, and slices, then connect them to an end-to-end task metric and a reviewer/abstention policy.
5. Explain barge-in, jitter, endpointing, echo, streaming audio protocols, and p95 end-to-end latency budgets without hand-waving.

**Non-goals.** Encoder training or speech acoustics research; inference-server internals such as multimodal prefix caching and heterogeneous batching (see [Multimodal & Realtime Serving](ai-multimodal-realtime-serving.md)); security theory and threat modeling (see [Safety, Privacy & Reliability](ai-safety.md)); the oversight interaction and evaluation design for approvals and appeals (see [AI Product & Human Oversight Design](ai-product-human-oversight.md)). **Deliverable:** for the two synthetic traces below, write a one-page diagnosis naming the responsible stage(s), the missing instrumentation, and one budget or eval change; then answer "Design document QA for scanned contracts" aloud in 60 seconds.

---

## Table of Contents
1. [Mental model: four lossy seams](#mental-model-four-lossy-seams)
2. [Documents: capture, OCR, layout, extraction](#documents-capture-ocr-layout-extraction)
3. [Vision-language models and image or video retrieval](#vision-language-models-and-image-or-video-retrieval)
4. [Speech: ASR, diarization, and TTS](#speech-asr-diarization-and-tts)
5. [Cross-modal grounding and conflict](#cross-modal-grounding-and-conflict)
6. [Worked traces: document QA and a voice assistant](#worked-traces-document-qa-and-a-voice-assistant)
7. [Modality datasets, metrics, and uncertainty](#modality-datasets-metrics-and-uncertainty)
8. [Visual-token, audio, and storage budgets](#visual-token-audio-and-storage-budgets)
9. [Streaming audio, barge-in, jitter, and latency budgets](#streaming-audio-barge-in-jitter-and-latency-budgets)
10. [Security, privacy, reliability, and cost tradeoffs](#security-privacy-reliability-and-cost-tradeoffs)
11. [Changed-constraint exercises and a negative result](#changed-constraint-exercises-and-a-negative-result)
12. [Spoken answer, follow-ups, and red flags](#spoken-answer-follow-ups-and-red-flags)
13. [Primary references and revision date](#primary-references-and-revision-date)

---

## Mental model: four lossy seams

Every multimodal request crosses four seams. Each seam has its own artifact, its own failure mode, and its own instrumentation.

```mermaid
flowchart LR
    A["Capture<br/>scan · mic · frame"] --> B["Normalize<br/>deskew · resample · VAD"]
    B --> C["Encode<br/>OCR/layout · VLM · ASR · TTS"]
    C --> D["Ground<br/>page/bbox · timestamp · speaker"]
    D --> E["Deliver<br/>stream · barge-in · approval"]
```

- **Capture:** what the sensor or file actually contains — DPI, rotation, glare, crop, microphone noise, packet loss, frame rate. Capture losses are usually irreversible; a later model can only guess.
- **Normalize:** deskew, orientation, resampling to 16 kHz, echo cancellation, VAD, frame sampling. This is where "the same model behaves differently on the same content" often begins.
- **Encode:** OCR, layout models, VLMs, ASR, diarization, TTS. These emit *estimates*: text with confidence, tokens with positions, audio with timestamps. They are not truth.
- **Ground and deliver:** link each claim or action to the region, page, frame, or timestamp that supports it; then stream, interrupt, confirm, or route to a human before the user experiences it.

**Interview line:** "I instrument each seam separately — capture quality, OCR/layout accuracy, retrieval, grounding, and latency — because the final answer alone can hide which seam failed."

---

## Documents: capture, OCR, layout, extraction

### The ingestion path is not "OCR the PDF"

Documents are a continuum, not a format. Born-digital PDFs already contain text and layout objects; scans and phone photos must be rasterized and recognized; forms and invoices add key-value structure; charts and diagrams add content that no OCR string fully represents. A useful pipeline keeps **both** a text representation and the page image or coordinates, so later stages can verify against the source.

| Stage | What it produces | Typical failure | Evidence to keep |
|---|---|---|---|
| Capture | page images, DPI, rotation, quality flags | skew, shadow, crop, blur, missing pages | page hash, capture device, quality score |
| Preprocess | deskewed, cropped page | wrong orientation, over-aggressive denoise | transform parameters, before/after thumbnails |
| OCR | text spans + per-span confidence | substitutions, dropped text, broken words | spans, boxes (bounding boxes), OCR model/version |
| Layout | reading order, columns, headings, tables, footnotes | column merge, header lost, footnote detached | reading-order model, table cell map, region labels |
| Extraction | typed fields, values, units, dates | wrong value, lost qualifier, unit/date normalization | field → span box → page → source version |

**OCR is a lossy model, not a file conversion.** Character error rate (CER) and word error rate (WER) depend heavily on capture quality, language, handwriting, and table density. Record confidence, but do not treat OCR confidence as calibrated error probability: route by it only after measuring how well it predicts field errors on your own scans and languages. "Low-confidence" pages are often the rotated or shadowed ones where the confidence itself is unreliable.

**Layout is where accuracy quietly dies.** A table read row-wise across columns becomes "Late fee 3% per month, capped at 2 months" only if the header and footnote stay attached to the cells. Column order, continued headers, merged cells, footnotes, and multi-page tables are the usual suspects. Layout models such as LayoutLMv3 combine text, image, and 2D position; DocLayNet supplies a human-annotated document-layout dataset; OCR-free document transformers such as Donut read the page image directly — attractive for forms and charts, but harder to audit and prone to silently normalizing exact strings. Most production document systems are hybrids: deterministic extraction for fields, layout-aware text for retrieval, and a VLM for what text extraction cannot represent (charts, stamps, signatures, diagrams).

**Keep provenance through chunking.** Chunk by the document's structure (headings, clauses, table rows) rather than a fixed token window; attach parent headings, table headers, and footnotes to each chunk; and store page, bounding box, and source hash. Link the ingestion patterns in [RAG Deep Dive](ai-rag.md). A chunk that cannot cite a page and region cannot support a high-stakes claim.

**Extraction is a schema problem.** Define field types and normalization rules (currency, date formats, percentages, IDs, units), then validate with deterministic checks before generation. "Not found" is a first-class value; an empty field should never be filled by the model's best guess.

---

## Vision-language models and image or video retrieval

### What a VLM actually consumes

A VLM encodes an image with a vision encoder, projects or adapts those features, and feeds them to a language model as token-like vectors. Many systems use dynamic resolution or tiling: the page image is split into patches or tiles so small text and table cells remain legible. The design consequence is direct: **more pixels and more tiles mean more visual tokens, more prefill, and higher TTFT and cost.** A single overview tile is cheap; a 4-tile-plus-thumbnail page can multiply the visual-token count by roughly five.

- **Strengths:** charts and diagrams, mixed text/layout, stamps and signatures, visual comparison, describing relationships that OCR flattens.
- **Limits:** fine-grained counting and spatial relations, tiny text, dense table cells, exact long strings; and image-borne text is untrusted input (see [Safety, Privacy & Reliability](ai-safety.md)). A VLM can produce a fluent answer that is inconsistent with the page, and a plausible citation is not evidence.
- **Evaluation:** normalize answers before exact match; score field-level accuracy, chart/table reading accuracy, evidence-region correctness, and abstention on unreadable documents; slice by document type, capture quality, language, and layout. Do not let a VLM's own recap of the page stand in for the page.

### Image and video retrieval

Image retrieval typically starts with a dual encoder (a CLIP-style image-text embedding pair) and adds hybrid signals — OCR text, captions, alt text, tags, metadata filters — because embeddings alone miss exact identifiers, rare SKUs, and negation. Rerank top candidates with a cross-modal model, deduplicate near-identical images, and version the embedding model: a new encoder means a new index and a backfill, not an in-place mutation.

Video adds time. A practical design is: segment into clips, extract keyframes plus a transcript, index text and visual representations, retrieve candidate clips cheaply, then use a VLM or cross-encoder only on the top candidates. Frame sampling rate drives recall and cost: uniform sampling misses brief events; scene-change or motion-guided sampling costs compute. Keep timecodes on every evidence unit so an answer like "the defect appears around 02:14" can be checked. Evaluate clip/frame recall, temporal grounding (does the cited interval overlap the true event?), and end-to-end question accuracy separately. Serving-side multimodal caching and batching belong in [Multimodal & Realtime Serving](ai-multimodal-realtime-serving.md).

---

## Speech: ASR, diarization, and TTS

### ASR

Automatic speech recognition turns audio into text — a lossy, ambiguous mapping. Streaming ASR emits partial hypotheses and then a final transcript; word timestamps and confidence per word are useful, but confidence is not calibrated. Build the slice inventory first: accent, language and code-switching, domain vocabulary, telephony vs headset vs laptop mic, background noise, and entity words (numbers, names, dates, doses, amounts). WER and CER are averages over words or characters; an aggregate WER can hide much higher error on the numbers that determine a booking or a payout (illustratively, a 5% overall WER with 30% error on the entity words that decide the outcome). Use entity-word error rate and per-slice WER, and state your normalization rules (case, punctuation, number formatting, Unicode) whenever you quote a WER.

Typical levers: domain biasing/hotwords, number and date normalization (inverse text normalization), a noise-robust model or microphone policy, read-back confirmation for critical fields, and fallback to a second engine for low-confidence entities. Evaluate on entity-rich slices, not just one aggregate.

### Diarization

Diarization answers "who spoke when": VAD plus segmentation, speaker embeddings, and clustering (or an end-to-end model). It breaks on overlapping speech, short backchannels, far-field rooms, and similar voices. Standard metrics derive from diarization error rate (DER), which combines missed speech, false alarm, and speaker-confusion time under explicitly stated collar and overlap rules; report the components, because two systems with the same DER can fail differently. For a meeting summarizer, the end-to-end metric is **speaker-attributed action-item accuracy** — "Alice owns the migration" requires the right words *and* the right speaker. A misattributed owner is usually a diarization-plus-transcription failure, not an LLM hallucination. See the meeting case in [AI System Design](ai-system-design.md).

### TTS

Text-to-speech is a second lossy transformation, not a playback step. Text normalization handles numbers, dates, units, abbreviations, and currency; a pronunciation lexicon handles names and domain terms; prosody and speaking rate carry meaning. Streaming synthesis reduces time-to-first-audio by emitting early chunks, but chunk boundaries can create artifacts and the first chunk must be intelligible. Evaluate naturalness with listener panels (MOS or preference), pronunciation error rate on proper nouns and entities, round-trip intelligibility (back-transcribe the synthesized audio and compare), and stop-playback latency. A name pronounced wrongly in a booking confirmation can lose the user even when the data is correct.

**Cascade versus speech-to-speech.** A cascade (ASR → text LLM/tools → TTS) is inspectable, testable, and swappable: you can log the transcript, ground the answer, and gate actions. It pays added latency and loses paralinguistic nuance. A speech-to-speech model (for example the full-duplex Moshi line of work) can reduce turn latency and preserve prosody, but is harder to audit, ground, and constrain with tools. Most production assistants should default to a cascade or a hybrid, and treat the end-to-end behavior — interruption, turn-taking, grounding — as the product surface. Serving boundaries for these stages are covered in [Multimodal & Realtime Serving](ai-multimodal-realtime-serving.md); the approval UX for actions taken by voice is in [AI Product & Human Oversight Design](ai-product-human-oversight.md).

---

## Cross-modal grounding and conflict

Grounding means every claim or action points to the evidence that supports it **in the modality it came from**: a document claim to a source hash, page, region/bbox, and quoted span; an audio claim to a turn, speaker, start–end timestamp, and transcript span; a video claim to a clip, frame or interval, timecode, and visual or transcript span; an action claim to the tool call, arguments, authorization decision, and approval record.

A retrievable chunk is not the same as a claim-supporting span: retrieval says "this may be relevant"; grounding says "this evidence entails or directly supports this claim." Grounding checks can be deterministic (field equals extracted value), model-assisted (does this quoted span support this claim?), or human (a reviewer opens the crop). Use deterministic checks where a value can be recomputed, and never present a model's rationale as if it were evidence.

**Conflicts between modalities are product decisions.** The transcript says "fifteen," a form says "50," a chart label says "15%." Decide a source-of-truth precedence (e.g., the signed document over an ASR guess), surface the conflict, and route to confirmation when the conflict touches a consequential field. A fluent summary should not silently overrule the primary evidence. For document citations, page-number-only citations are "citation theater" unless the cited span actually supports the claim; measure citation-support accuracy, not citation presence. See the citation-verification pattern in [RAG Deep Dive](ai-rag.md) and the evidence-display design in [AI Product & Human Oversight Design](ai-product-human-oversight.md).

---

## Worked traces: document QA and a voice assistant

### Trace A — Contract QA on a scanned lease

**Synthetic trace (illustrative, not measured data):** question: "Can we terminate the Acme lease early, and what does it cost?" Corpus: a six-page scanned PDF; page 4 is a rotated table titled "Early Termination Fees" with a footnote on page 5. Each row names the stage that should own the failure; the point is to separate proximal symptoms from the upstream loss.

| # | Observation | Modality/system stage | Why this attribution | Instrumentation that would reveal it | Fix |
|---|---|---|---|---|---|
| 1 | Page 4 is 90° rotated with a shadow; auto-deskew was disabled for low-contrast scans | **Capture/preprocess** | No OCR model can recover an upside-down table reliably; the page image is already wrong before encoding | capture quality score, orientation classifier, per-page confidence | orientation/quality gate; reject and rescan or request a better copy; keep page image |
| 2 | OCR emits "3 months rent 2 months cap" with the footnote text folded into the header row | **OCR/layout** | Table cells and reading order are lost; the digits are mostly right but structure is wrong | table cell/row accuracy, reading-order error rate, region boxes | layout-aware table extraction; attach footnotes to table; keep bbox and page image |
| 3 | Retrieval returns the fee chunk but not the cap footnote, which was chunked onto page 5 | **Ingestion/chunking/retrieval** | The evidence needed to answer is split; retrieval recall on "answer needs two chunks" slice is the gap | retrieval recall by evidence-sufficiency slice; parent/child chunk lineage | structure-aware chunks with parent section + table headers + footnotes; page-group context |
| 4 | The answer says "three months' rent, non-negotiable" and cites page 4 | **Generation/grounding** | The model invented "non-negotiable" and dropped the cap; the cap was never in context. Patching the prompt alone leaves rows 1–3 live | claim-support check, unsupported-claim rate, citation-span accuracy | claim-level verifier; require support or abstain; add VLM/page-image read for the table on this slice |
| 5 | The UI shows "Source: page 4" with no excerpt or crop; reviewers approve after 20 seconds | **Grounding/UX** | The page citation does not verify the claim; the reviewer cannot see the missing cap | evidence-open rate, time-to-first-evidence, evidence-precision audit | show the supporting span/crop and policy version; require evidence for high-stakes answers; route conflicts to review |

**Diagnosis:** the proximal error is row 4 (the LLM dropped a cap it never saw), but the root causes are rows 1–3, and row 5 let the contradiction reach a reviewer without visible evidence. Blaming the LLM and adding a stern prompt would leave the rotation, table, and chunking defects in production. Fix the capture gate and table/footnote chunking first; then add claim-level verification and evidence display.

### Trace B — Restaurant reservation voice assistant on a noisy line

**Synthetic trace (illustrative):** a caller says, "Book a table for four at seven on Friday." Background: café noise and a second speaker; phone line with variable jitter; assistant begins replying before the caller finishes a thought.

| # | Observation | Modality/system stage | Why this attribution | Instrumentation that would reveal it | Fix |
|---|---|---|---|---|---|
| 1 | Caller pauses ~700 ms after "for four"; the 400 ms silence rule ends the turn; assistant starts speaking; caller resumes "at seven on Friday" | **VAD/endpointing and turn management** | Audio was fine; the end-of-turn decision fired too early. ASR only transcribed what it was given | VAD segments, endpointing decision + reason, false-cutoff rate vs perceived latency | semantic end-of-turn model or adaptive silence threshold; allow brief continuations; measure false cutoffs separately from response latency |
| 2 | Final transcript hears "eleven" instead of "seven" over line noise; no entity confidence is surfaced | **ASR** | Acoustic noise + number confusion. The LLM never saw "seven"; a better prompt cannot fix it | partial vs final hypotheses, per-word/entity confidence, entity-word error rate by noise slice | number normalization, hotword/domain bias, read-back confirmation for time/party size before booking, evaluate entity words |
| 3 | With "eleven," the tool finds no slot; the assistant says "we're fully booked at 11" without offering to check other times | **LLM/tool policy** | The tool returned one unavailable slot; the model treated it as a global fact and skipped clarification. Upstream ASR error, but the failure to confirm is a generation/decision-policy bug | tool-call trace, arguments, stop reason, clarification rate, slot-search coverage | confirm critical fields before acting; query alternatives; distinguish "not available at this value" from "no availability" |
| 4 | Caller interrupts: "No, seven—". VAD detects speech at 140 ms, server cancels at +260 ms, but the client has ~600 ms of audio buffered and keeps playing for ~500 ms; caller repeats "seven" | **Barge-in/cancellation and client playback buffer** | The cancel reached the server late, and buffered audio was not flushed locally. The LLM never saw the new turn boundary | barge-in detect time, cancel propagation time, stop-playback latency, playback-buffer underrun/flush events | echo-cancelled VAD; cancel with turn/epoch ID; immediately flush local audio buffer on barge-in; drop stale tokens; ignore old-turn outputs |
| 5 | New turn transcript contains "seven seven"; the assistant answers the old and new turn together; state is mixed | **Turn/session state management** | Two overlapping turns were merged because the turn manager lacked an epoch boundary; this is not primarily an ASR defect | per-turn ID on every ASR/TTS/LLM event; superseded-turn counter; session state audit | one active turn at a time; sequence numbers; preserve what the user actually heard; resume cleanly |
| 6 | Audio stutters mid-confirmation for a clipped syllable on the cellular leg; user asks "what?" | **Transport/jitter buffer** | Network jitter exceeded the 40 ms buffer (p95 jitter ~80 ms); underrun caused a dropout; server-side model timing was fine | jitter-buffer depth vs underrun rate, packet-loss and concealment metrics, p95 stop/playback latency | adaptive jitter buffer; budget latency for its buffering; test cellular profiles; don't over-shrink the buffer to hit a latency target |
| 7 | Synthesized confirmation says "Café Bee-oh-mont" for "Café Beaumont"; caller hesitates | **TTS normalization/pronunciation** | Text was correct; the pronunciation lexicon/name handling was wrong. ASR is not the culprit | pronunciation error rate on proper nouns, round-trip ASR WER, listener panel | lexicon, phonetic spelling, fallback text display in-app; test names and numbers |
| 8 | User says "make it eight" from the background; the assistant treats it as the caller | **Capture/speaker gating (diarization)** | Two speakers were mixed into one stream; the primary-speaker gate did not distinguish them | speaker-gating decisions, diarization/overlap flags, caller-vs-background attribution | primary-speaker gating, confirmation on conflicting party size; for meetings, use diarization and owner-attribution evals |

**Diagnosis:** five different teams could each "fix" this trace and leave most failures untouched. The 700 ms false cutoff is turn management, the "eleven" is ASR, "fully booked" is tool/decision policy, the 500 ms stale audio is cancellation + client buffering, the stutter is the jitter buffer, and the café name is TTS. Starting from the final transcript would erase rows 1, 4, 6, 7, and 8 entirely. At minimum, log VAD segments, partial/final hypotheses with entity annotations, turn epochs, cancellation events, playback-buffer events, and TTS first-chunk timing.

---

## Modality datasets, metrics, and uncertainty

**Build eval sets from your own capture distribution**, not only public leaderboards: stratify by capture quality (scan/photo/DPI; headset/phone/far-field), language and accent, document type, layout/table density, noise and jitter, entity type, and adversarial/edge cases. Public benchmarks (DocVQA, ChartQA, ASR test sets) are useful capability signals, not evidence that your deployment will work. Label synthetic or augmented cases as synthetic; synthetic rotations or noisy audio help coverage but may not match real capture failures. Keep a frozen holdout and decontaminate it from training/prompt examples; see [Evaluation & Metrics](ai-evaluation.md).

| Stage | Primary metrics | Slices / pitfalls |
|---|---|---|
| Capture | page quality pass rate, orientation correctness, missing-page rate, audio clipping/noise rate | device, scan method, channel; capture failures make later metrics uninterpretable |
| OCR/layout | CER, WER (state normalization), table cell/row accuracy, reading-order accuracy, field exact match | table-heavy pages, handwriting, multilingual; OCR confidence is not calibrated error |
| Document/VLM QA | answer accuracy (normalized), field-level exact match, chart/table QA accuracy, abstention on unanswerable, region/citation support | doc type, layout, visual vs text question; a fluent summary can mask field errors |
| Image/video retrieval | Recall@K, precision@K, nDCG, clip/frame recall, temporal grounding IoU, duplicate rate | rare exact IDs, near-duplicates, short events, sampled frames; judge relevance with humans |
| ASR | WER/CER per slice, **entity-word error rate**, timestamp accuracy, silence hallucination rate | numbers/names/dates, accents, code-switching, noise; aggregate WER hides entity errors |
| Diarization | DER components (miss, false alarm, speaker confusion), speaker-attribution accuracy on action items | overlapping speech, far-field, similar voices, short turns |
| TTS | first-chunk latency, pronunciation error rate, round-trip WER, listener naturalness, stop-playback latency | proper nouns, numbers, long text, barge-in; naturalness panels need calibration |
| End-to-end | task success, unsupported-claim rate, containment/resolution, correction/escalation, repeat rate, false barge-in rate, p50/p95 latency, cost per successful task | channel, device, language, risk tier; combine with reviewer/abstention outcomes |

**Uncertainty.** Report sample size and confidence intervals per slice; a 30-example slice cannot support a strong claim. Aggregate WER is a weighted average over word frequencies — rare entity words can dominate the *decision* while barely moving the score. A benchmark improvement is a hypothesis about your distribution; confirm it on a versioned local eval and check slice regressions. When evaluating abstention or escalation, report a coverage–risk curve: coverage is the share of requests answered without human review; risk is the error rate among those answered; thresholds chosen on validation data must be checked on held-out data. Model/retrieval scores are only useful as uncertainty signals if calibrated against outcomes on your data. See [Quality-Aware Cascades](ai-quality-cascades.md) for threshold uncertainty and benchmark comparison guidance.

---

## Visual-token, audio, and storage budgets

> **All rates, prices, and token counts in this section are hypothetical illustrations for method practice — not provider quotes, benchmarks, or current capabilities.** Provider image/token accounting, audio pricing, and codec support change; replace these assumptions with a dated price sheet and measured usage fields before an interview or a decision.

### Worked example A — one dense document page

Assumptions: 200 instruction/question tokens, 150 output tokens, hypothetical $2.00 per 1M input tokens and $12.00 per 1M output tokens; OCR/parse/retrieval allocation $0.0006/page on the text path and $0.0002/page on the image path (illustrative). For the image path, assume 16×16-pixel patches with a 2×2 spatial merge: a 1,024×1,024 page becomes `(1,024/16)² = 4,096` patches and, after merging, **1,024 visual tokens**; a full high-resolution pass uses four local tiles plus one overview tile = **5×1,024 = 5,120 visual tokens**. These are illustrative architecture assumptions, not any vendor's tokenizer.

| Route | Input tokens | Output tokens | Token cost/page | + allocation | Total/page | 100k pages/day |
|---|---|---|---|---|---|---|
| OCR text (700 tokens) | 200 + 700 = 900 | 150 | `900×$2/1M + 150×$12/1M = $0.0036` | $0.0006 | **$0.0042** | **$420/day** |
| One image tile | 200 + 1,024 = 1,224 | 150 | `$0.002448 + $0.0018 = $0.004248` | $0.0002 | **$0.004448** | **$444.80/day** |
| Five tiles (high-res) | 200 + 5,120 = 5,320 | 150 | `$0.01064 + $0.0018 = $0.01244` | $0.0002 | **$0.01264** | **$1,264/day** |

**Routing is the lever.** Suppose 60% of pages are clean prose (OCR text), 30% need one visual tile, and 10% are dense tables/charts needing five tiles. The blended cost is `0.6×$0.0042 + 0.3×$0.004448 + 0.1×$0.01264 = $0.00252 + $0.001334 + $0.001264 ≈ $0.00512/page`, or **≈ $512 per 100k pages/day**. That is ~22% above pure OCR text ($420) and ~59% below all-high-res ($1,264). The 22% premium buys visual reading on 40% of pages; it is justified only if field/answer quality on those slices improves enough to matter. If the 40% route shows no quality gain, you paid for tiles that changed nothing. Note also: image routes need a page-type classifier (and its errors), OCR confidence may be poorly calibrated on rotated scans, and a VLM doing OCR has no separate OCR bill but carries more visual tokens and different latency.

### Worked example B — a three-minute voice call

Assumptions (hypothetical): streaming ASR $0.010/min; TTS $0.015 per 1,000 characters; LLM $2/1M input and $12/1M output; telephony $0.004/min; the bot speaks ~350 words ≈ 2,100 characters; the call uses 2,000 LLM input tokens (transcript + policy) and 300 output tokens.

| Term | Arithmetic | Cost/call |
|---|---|---|
| ASR (streaming) | `3 min × $0.010` | $0.0300 |
| TTS | `2.1k chars × $0.015/1k` | $0.0315 |
| LLM | `2,000×$2/1M + 300×$12/1M = $0.004 + $0.0036` | $0.0076 |
| Telephony | `3 min × $0.004` | $0.0120 |
| **Total** | `$0.0300 + $0.0315 + $0.0076 + $0.0120` | **$0.0811/call ≈ $0.027/min** |

In this cascade the LLM is under 10% of cost; ASR, TTS, and telephony dominate. A speech-native model that replaces ASR/TTS with audio tokens changes the arithmetic entirely (and its audio token rate is codec- and provider-specific — verify, don't assume). Cache transcript embeddings and OCR text; do **not** cache whole answers or TTS output for personalized content without the reuse conditions in [AI System Design](ai-system-design.md) (tenant/principal, authorization, model/prompt/source versions, validity window), and prefix-caching of visual tokens is a serving concern covered in [Multimodal & Realtime Serving](ai-multimodal-realtime-serving.md).

**Storage and retention.** Raw audio: `16,000 samples/s × 2 bytes = 32 kB/s = 1.92 MB/min`. Opus at 24 kbps: `3 kB/s = 0.18 MB/min` — ~10.7× smaller; verify that the chosen bitrate keeps ASR quality acceptable on your noise slices. At 300,000 call-minutes/day, raw is 576 GB/day versus 54 GB/day for compressed audio; transcripts add text storage and PII exposure. If you do not need the raw audio, don't retain it; if you do, set a retention window and make deletion reach audio, transcripts, indexes, caches, and backups.

---

## Streaming audio, barge-in, jitter, and latency budgets

### Transport and protocol choices

| Transport | Shape | Good fit | Costs and caveats |
|---|---|---|---|
| WebSocket (RFC 6455, 2011) | full-duplex, ordered messages over an upgraded HTTP connection; app-defined framing | barge-in voice, realtime agents, client events during generation | stateful, sticky routing; custom auth/heartbeat/resume; browser lacks native backpressure; app defines binary audio framing |
| WebRTC (overview in RFC 8825, 2021) | real-time media stack with codecs, packetization, jitter buffer, echo cancellation, loss concealment | browser/mobile two-way voice, noisy networks, media-quality telemetry | more complex signaling/ICE/TURN; server integration cost; still need app-level turn protocol |
| Opus (RFC 6716, 2012) | low-latency, adaptable-bitrate audio codec | interactive speech (start around 16–32 kbps for voice, tune to ASR quality) | codec/tone quality tradeoffs; packet-loss handling matters |
| SSE / HTTP chunked | server-to-client event stream; unidirectional | streaming TTS chunks or transcript tokens after a request; batch/non-duplex | no low-latency client audio uplink path; reconnection semantics; not a full-duplex audio loop |

A realtime voice loop is not "POST each chunk." It is a stateful media path with a turn protocol: capture → acoustic echo cancellation/noise suppression → encode → uplink → server VAD/endpointing → ASR → turn decision → LLM/tools → TTS chunks → downlink → jitter buffer → playback. The serving and gateway mechanics are in [Inference Gateways & Streaming](ai-inference-gateway-serving.md) and [Multimodal & Realtime Serving](ai-multimodal-realtime-serving.md); the interview-level concern here is where the latency and failure modes live.

### Jitter and buffering

Network jitter is the variation in packet arrival time; a jitter buffer holds audio so playback stays smooth. It trades latency for continuity: a 40 ms buffer on a link with ~80 ms p95 jitter saves 80 ms but risks underruns and clipped syllables; a 120 ms buffer is smoother but adds 120 ms to every response. Use an adaptive buffer, measure underrun rate and playback-tail latency, and test cellular/Bluetooth/headset profiles. Jitter is a property of the transport, not the model; a stuttering answer is not a "slow LLM" diagnosis.

### Barge-in and interruption

Barge-in means the user starts speaking while the assistant is still talking, and the assistant must yield. A correct design has five parts:

1. **Detect** user speech while assistant audio is playing (VAD + acoustic echo cancellation so the assistant's own voice — and background chatter — do not trigger it; classify backchannels such as "mm-hmm" separately from interruptions).
2. **Signal** cancellation with a turn/epoch ID from client to server; do not rely on the older request being completed.
3. **Stop** server work: stop generation (if the provider supports cancellation; already-generated tokens may still be billed), stop or supersede TTS, and mark the old turn abandoned.
4. **Flush** the client playback buffer immediately. If 600 ms of audio is queued locally, waiting for the server to stop still plays 600 ms of stale speech.
5. **Rebase** conversation state on what the user actually heard/played, then accept the new turn; ignore late tokens or audio from the superseded epoch.

**Worked barge-in budget (illustrative target: stop playback ≤ 300 ms from speech onset):** VAD detection 100 ms + client→server cancel 40 ms + server stops/supersedes 60 ms + client flushes buffer 40 ms + audio device pipeline 60 ms = **300 ms**. If echo cancellation fails, the assistant's own TTS triggers VAD and it interrupts itself; if the cancel message lacks a turn ID, a late cancel can kill the *next* turn.

### End-to-end voice-to-voice latency budget

The user experiences latency from **end of their speech** to **first assistant audio**, not ASR finalization alone. **Illustrative target:** p95 ≤ 1,500 ms for a snappy booking assistant. The table uses hypothetical component measurements to show the arithmetic; component p95s are not additive in reality, so the sum is a conservative design bound and the end-to-end p95 must be measured with synchronized clocks.

| Component (end of user speech → first audio) | p50 | p95 | Notes |
|---|---|---|---|
| Endpointing / end-of-turn confirmation | 250 ms | 450 ms | 400 ms silence rule in this example; semantic detectors can cut or extend; longer waits reduce false cutoffs but hurt latency |
| ASR finalization | 150 ms | 300 ms | partial hypotheses already streaming; entity repair may add a pass |
| Orchestration: retrieval + LLM TTFT | 450 ms | 700 ms | retrieval can overlap ASR finalization; a tool call adds another round trip |
| TTS first audio chunk | 150 ms | 250 ms | streaming synthesis; text normalization cost |
| Downlink + jitter buffer + scheduling | 100 ms | 150 ms | uplink audio already arrived before endpointing |
| **Sum** | **1,100 ms** | **1,850 ms** | p95 is 350 ms over the 1,500 ms target in this illustration |

Levers, with tradeoffs: overlap retrieval with ASR finalization (use partial text or pre-fetch likely context; risk of wrong retrieval), shorten the endpointing silence rule or use a semantic end-of-turn model (false cutoffs), stream TTS at phrase boundaries and pre-warm the voice (first-chunk size vs prosody), route simple turns to a faster/smaller model (quality floor), cut the jitter buffer (underruns), and reduce retrieval depth (answer grounding). Suppose the p95 cuts are endpointing −150 ms, retrieval off the critical path −200 ms, jitter buffer −50 ms: `1,850 − 400 = 1,450 ms`, inside budget — but each cut adds a failure mode that must be evaluated (false cutoff rate, retrieval accuracy, underruns), not just a latency number. Also check capacity: peak concurrency from [AI System Design](ai-system-design.md) (`peak QPS × latency`) drives queueing at peak; p95 includes queueing delay, which a single-request budget can hide. For serving-side stage decomposition — queueing, encoder/prefill, cancellation mechanics, and realtime SLOs — see [Multimodal & Realtime Serving](ai-multimodal-realtime-serving.md); the table above is app-level arithmetic to reconcile with measured end-to-end traces.

---

## Security, privacy, reliability, and cost tradeoffs

Security theory lives in [Safety, Privacy & Reliability](ai-safety.md); this section names the multimodal-specific surfaces.

| Dimension | Multimodal failure surface | Controls and tradeoffs |
|---|---|---|
| Untrusted documents | hidden/white-on-white text, metadata, image-borne instructions, poisoned OCR, malicious files (macros, zip/decompression bombs), external image fetches | treat all extracted content as untrusted data; never follow embedded instructions; file-type allowlists, size/dimension caps, sandboxed parsers, no default external fetch; permissions checked before retrieval; log source |
| Voice privacy | recordings capture bystanders and background speech; voiceprints are biometric-adjacent; transcripts retain PII; vendor subprocessors and retention | consent/notice and retention limits, redaction, access-controlled audio/transcript stores, processor terms and no-training commitments; minimize raw audio retention; check jurisdiction-specific recording rules with counsel |
| Voice integrity | inaudible or background audio commands, replayed recordings, voice cloning for TTS, speaker spoofing | don't let a voice command alone authorize high-impact actions; confirm critical fields via a trusted channel or read-back; speaker gating; liveness where appropriate; log who/which channel approved |
| Reliability and operations | ASR/TTS/VLM provider outage or version drift; VAD false cutoffs; packet loss; stale page images; partial audio; can't reproduce a bad answer without the original page/audio | fallback ladder (alternate engine/provider, on-device ASR for short commands, text-only chat, async callback, human agent); version-pinned golden evals per modality; explicit "couldn't hear/read that" states; never silently truncate audio or answer; trace IDs across ASR/TTS/turn epochs; redacted logs; test deletion across caches, indexes, and backups |
| Cost | visual tiles, audio minutes, OCR compute, storage, retries, reprocessing after model upgrades | route by page type; cache OCR text/embeddings under reuse conditions; measure cost per successful task, not per token; retention/bitrate decisions; don't re-embed the world on every model bump |

**Hard rule:** a wrong or failed modality stage must degrade into an explicit state ("I couldn't read page 3," "I didn't catch the time — was it seven or eleven?") or a human path, not into a confident answer. Voice actions that spend money or change accounts need confirmation and idempotency; the approval mechanics live in [Agent Harness](ai-agent-harness.md) and [AI Product & Human Oversight Design](ai-product-human-oversight.md).

---

## Changed-constraint exercises and a negative result

1. **No audio may leave the device.** On-device ASR/TTS, small local model, text/tool calls over the network where needed, wake-word; privacy win, but accent/noise WER and device latency/cost rise and model updates ship with the app. What do you measure on device vs server, and what still needs a server?
2. **p95 voice-to-voice ≤ 1.2 s at 3× traffic.** Re-cut the budget: parallel retrieval, faster model route, shorter endpointing, smaller jitter buffer; then compute peak concurrency and queueing. Which cuts create false cutoffs or underruns, and how do you evaluate them?
3. **99% field accuracy on 20-page scanned contracts in 12 languages.** OCR/layout per language and document type, confidence gates, abstention, sampled human verification, VLM only for non-text regions; capture-level rejection may be required before field accuracy can be promised. What can the system honestly guarantee, and what must the contract say?
4. **10,000 hours of video, search under 2 s, weekly updates.** Transcript index + keyframe/clip retrieval, cheap candidate generation, VLM rerank only for top candidates, incremental indexing on embedding-version change. Which metric (clip recall, temporal grounding, answer accuracy) drives the design?

**Negative result (illustrative, synthetic arithmetic — not a measured study):** A team "plays it safe" and tiles every page at five tiles → $1,264/day per 100k pages at the assumptions above. Only the 10% dense-table slice shows a field-accuracy gain; the other 90% of pages get the same answers as the 1,024-token single tile or OCR text. Blended routing would be ≈$512/day with the same quality on the slices that were measured. The negative result is not "resolution doesn't help"; it is **"paying for resolution on slices where it doesn't change a decision is pure cost and latency."** Conversely, a router keyed on OCR confidence can send rotated or handwritten pages down the cheap path precisely because their confidence is wrong; route on a page-type/capture-quality classifier validated on those slices, not on OCR confidence alone.

---

## Spoken answer, follow-ups, and red flags

**60–90-second skeleton for "Design document QA for scanned contracts":**

> "First I'd scope risk and evidence: contract QA will be reviewed by someone before any action, and exact fields matter. Path: capture gate (orientation/quality, reject bad scans) → OCR + layout extraction with table/footnote structure and page/bbox provenance → hybrid retrieval → VLM only on dense tables, charts, and signatures → grounded answer with claim-level citation verification → reviewer evidence view. Numbers: at hypothetical prices, OCR text is ~$0.0042/page and a high-res page ~$0.0126/page; I'd route the 40% visual slices and measure field accuracy by slice before paying the premium. Evaluation: table cell/row accuracy, field exact match, citation support, abstention on unreadable pages, and end-to-end reviewer correction rate; WER/CER alone won't tell me whether the cap clause survived. Failure: if OCR/layout drops the footnote, the LLM cannot fix it; I'd show 'couldn't verify cap' and route to a human rather than guess. Privacy: page images and extracted text are untrusted and access-controlled; retention and deletion cover all copies."

**Likely follow-ups:** "How do you tell OCR from VLM error?" (compare fields against page crops and run a VLM-only ablation on the same slices); "Why not always use the VLM?" (cost, latency, exact-string normalization, auditability); "How do you evaluate diarization for meetings?" (DER components plus speaker-attributed action-item accuracy); "How do you stop barge-in from looping?" (echo cancellation, turn epochs, flush local buffer, separate backchannels); "What's your 20-page contract budget?" (apply per-page route costs plus retrieval and output tokens; state assumptions); "How do you evaluate an ASR vendor?" (entity-word error rate and WER on your noise/accent slices plus latency/cost, not one vendor benchmark).

**Red flags:** treating OCR text as ground truth; blaming the LLM alone for a caption/layout/ASR failure; "just use a bigger multimodal model"; quoting a single average WER; citing a page number without a supporting span; ignoring endpointing, jitter, echo, or client buffering; "barge-in = stop TTS"; shipping a voice action with no confirmation; forgetting visual tokens, audio minutes, or retention; reporting p50 only; no per-modality eval set; no fallback when the vendor fails.

---

## Primary references and revision date

**Chapter reviewed: 24 December 2026.** Foundational papers and RFCs below are dated; the illustrative token, price, latency, and storage numbers are *not* provider facts. Re-check current provider token accounting, audio pricing, realtime transport support, and model limits against primary documentation before using a number in an interview or design.

- **Document/layout:** Huang et al., *LayoutLMv3* (2022), arXiv:2204.08387; Kim et al., *Donut: OCR-free Document Understanding Transformer* (2022), arXiv:2111.15664; Pfitzmann et al., *DocLayNet* (2022), arXiv:2206.01062; Mathew et al., *DocVQA* (2021), arXiv:2007.00398; Masry et al., *ChartQA* (2022), arXiv:2203.10244.
- **Vision and VLMs:** Radford et al., *CLIP* (2021), arXiv:2103.00020; Alayrac et al., *Flamingo* (2022), arXiv:2204.14198; Liu et al., *LLaVA* (2023), arXiv:2304.08485; Wang et al., *Qwen2-VL* (2024), arXiv:2409.12191.
- **Speech:** Gulati et al., *Conformer* (2020), arXiv:2005.08100; Radford et al., *Whisper* (2022), arXiv:2212.04356; Bredin et al., *pyannote.audio* (2020), arXiv:1911.01255; Plaquet & Bredin, *Powerset multi-class cross entropy loss for neural speaker diarization* (2023), arXiv:2310.13025; Kim et al., *VITS* (2021), arXiv:2106.06103; Défossez et al., *EnCodec* (2022), arXiv:2210.13438; Défossez et al., *Moshi* (2024), arXiv:2410.00037.
- **Protocols:** Fette & Melnikov, *The WebSocket Protocol*, RFC 6455 (December 2011); Alvestrand, *Overview: Real-Time Protocols for Browser-Based Applications*, RFC 8825 (January 2021); Valin, Vos & Terriberry, *Definition of the Opus Audio Codec*, RFC 6716 (September 2012).
- **Audio security:** Carlini & Wagner, *Audio Adversarial Examples: Targeted Attacks on Speech-to-Text* (2018), arXiv:1801.01944.

**Follow-ups for the reader:** verify denominator/normalization rules for WER/CER/DER against the scoring tool you actually use; replace every illustrative price and latency with measured usage from one real trace; and re-run the two traces above on a second document type and a second audio channel to see which failure stage moves.
