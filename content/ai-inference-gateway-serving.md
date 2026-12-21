# Inference Gateways and Streaming — Control Plane, Data Plane, and the Last Mile

One model behind one process is a demo; tenants, models, GPU pools, failures, and streaming clients make it a system. An inference gateway turns many engine replicas into one dependable API: it authenticates, admits, routes, retries when safe, relays tokens, and meters usage. This chapter covers those responsibilities and ends with a runnable lab. It builds on [Life of an LLM Call](ai-inference-life-of-a-call.md) and pairs naturally with [KV Cache Management](ai-inference-kv-cache.md) for prefix caches, [Scheduling, Batching & Concurrency](ai-inference-scheduling-concurrency.md) for engine queues, [Distributed Inference & Parallelism](ai-inference-distributed.md) for KV transfer, [Observability & Profiling](ai-inference-observability-profiling.md) for metrics, and [Cluster & Fleet Engineering](ai-inference-cluster-fleet.md) for capacity. See the [AI Inference Infra overview](ai-inference-overview.md) for the full chapter map.

## Table of Contents
1. [Why a Gateway Exists](#why-a-gateway-exists)
2. [Control Plane and Data Plane](#control-plane-and-data-plane)
3. [The Request Lifecycle](#the-request-lifecycle)
4. [Managing Endpoints and Models](#managing-endpoints-and-models)
5. [Authentication Tenancy and Quotas](#authentication-tenancy-and-quotas)
6. [Routing and Load Balancing](#routing-and-load-balancing)
7. [KV Aware and Prefix Aware Routing](#kv-aware-and-prefix-aware-routing)
8. [Retries Timeouts and Fallbacks](#retries-timeouts-and-fallbacks)
9. [Streaming Transports Compared](#streaming-transports-compared)
10. [Buffering Backpressure and Cancellation](#buffering-backpressure-and-cancellation)
11. [Admission Control and Queueing](#admission-control-and-queueing)
12. [Health Checks and Autoscaling](#health-checks-and-autoscaling)
13. [A Minimal Python Gateway Lab](#a-minimal-python-gateway-lab)
14. [Failure Modes and Anti Patterns](#failure-modes-and-anti-patterns)
15. [Diagnostic Checklist and Interview Prompts](#diagnostic-checklist-and-interview-prompts)
16. [Sources and Further Reading](#sources-and-further-reading)

## Why a Gateway Exists

An inference gateway is a policy-enforcing reverse proxy for model calls. It rarely speeds up one token; it decides which requests enter, which replica sees them, what happens on failure, and how tokens return. Four properties make it harder than a classic API gateway:

- **Long, expensive calls.** A request can hold a connection and GPU for seconds to minutes; queueing, idle timeouts, and disconnects affect correctness.
- **Unknown output length.** Prompt tokens are knowable, output tokens are not; reserve against `max_tokens`, settle against usage.
- **Stateful backends.** Prefix caches, KV occupancy, and queue depth live inside each engine; round-robin ignores what determines TTFT.
- **Non-idempotent streaming.** After the first token reaches a client, a transparent retry duplicates text, tokens, and cost.

## Control Plane and Data Plane

The **control plane** owns configuration, inventory, and rollout: models, deployments, keys and quotas, routing policy, and health state. The **data plane** runs each request against the latest configuration: authenticate, admit, route, relay, meter.

| Layer | Owns | Failure behaviour to design for |
|---|---|---|
| Edge and ingress | TLS, WAF, coarse rate limits, size caps | Refuses traffic; keep model logic out |
| Gateway data plane | Auth, model lookup, admission, routing, relay, metering | Scales horizontally; serves cached policy if the control plane is down |
| Gateway control plane | Registry, quota and routing config, canaries, health | Version changes, push atomically, roll back by pointer switch |
| Engine frontend and scheduler | Template, tokenization, queue, KV admission, batching | Eject bad replicas ([Inference Engine Surgery](ai-inference-engine-surgery.md)) |
| Worker and GPU | Kernels, KV cache, sampling | Probes and draining ([Cluster & Fleet Engineering](ai-inference-cluster-fleet.md)) |

Two boundaries blur. The gateway is not a second scheduler: it sheds, prioritizes, and steers, leaving KV-aware batching to the engine ([Scheduling, Batching & Concurrency](ai-inference-scheduling-concurrency.md)). Tokenization can happen in both places—a gateway counting tokens needs the model's tokenizer and template, and the engine applies its own—so pin both with the deployment. Treat data-plane config as an immutable snapshot, not a per-token database lookup.

## The Request Lifecycle

```mermaid
flowchart LR
    C[Client] --> G["Gateway: auth, quota, admission"]
    G -->|reject| X["401, 429, or 503"]
    G -->|admit| R["Router: model pool, load, prefix affinity"]
    R --> A["Engine replica A"]
    R --> B["Engine replica B"]
    A --> K["GPU and KV cache"]
    B --> K
    A -.->|token chunks| G
    B -.->|token chunks| G
    G -.->|stream or final JSON| C
```

For each request the data plane (1) authenticates and resolves the tenant; (2) resolves the model alias and checks access; (3) validates the body and estimates prompt tokens; (4) reserves quota and passes admission; (5) picks a pool and replica; (6) forwards with request ID, deadline, and attempt count; (7) retries only before any byte reaches the client; (8) relays and watches for disconnect; and (9) settles usage, emits telemetry, and releases its slot. Steps 6–8 cause most incidents.

## Managing Endpoints and Models

Clients call a **logical model alias** such as `chat-small`. The gateway resolves it to deployments, each pinning weights and revision, quantization, tokenizer and chat template, engine version, LoRA adapters, GPU pool, limits, features, and lifecycle state.

vLLM's [Quickstart](https://docs.vllm.ai/en/stable/getting_started/quickstart/) notes its server hosts one model at a time and that `--served-model-name` sets the client-facing name. The gateway makes many such servers appear as one `/v1/models` catalog, forwarding the alias or mapping it to provider model IDs.

| Object | Example | Why it matters |
|---|---|---|
| Logical alias | `chat-small` | Stable contract for apps, quotas, evals |
| Deployment | `chat-small@2026-12-01`, TinyLlama BF16, pinned engine | Unit of canary, rollback, capacity |
| Replica | Engine URL serving that deployment | Unit of health, load, prefix residency |
| Policy | Limits, fallback chain, weights | Versioned in the control plane |

Rollouts are immutable: warm a new deployment, then shift traffic by tenant, request hash, or canary key while comparing errors, TTFT, TPOT, cost, and offline evals. Mark the old one unready, let in-flight streams finish or hit deadline, then retire it. Never mutate a live deployment; the same alias is not the same tokenizer, weights, or engine version ([MLOps for ML and LLM Systems](ai-mlops.md)).

## Authentication Tenancy and Quotas

External clients use bearer API keys; internal services may use OIDC/JWT or mutual TLS. The gateway verifies the credential, resolves a tenant or project, and checks scopes for models, operations, and rate tier. Hash keys at rest, support rotation and revocation, keep admin credentials separate, and redact `Authorization` headers and prompts from logs by default. The tenant is the unit for quotas, routing, isolation, and billing.

| Dimension | Protects | Note |
|---|---|---|
| Requests per minute or day | Fair access, queue pressure | Cheap, ignores prompt size |
| Tokens per minute or day | GPU time, KV consumption | Count prompt plus completion; reserve output |
| Concurrent streams | KV memory, tenant tail latency | Hard cap; the lab uses in-flight requests |
| Context and `max_tokens` | Single-request capacity | Bounds the reservation |
| Spend per day or month | Budget | Price reserved usage, settle actual |

A **token bucket** gives each tenant a burst capacity and refill rate. Admission removes estimated cost; if short, return 429 with `Retry-After` and rate-limit headers. Anthropic's [rate limits guide](https://docs.anthropic.com/en/api/rate-limits) illustrates the family: token-bucket accounting, 429 errors naming the exceeded limit, and `retry-after` headers when present. Add per-key sub-buckets so one leaked key cannot spend an organization's allowance.

**Worked reservation example (illustrative).** A plan allows 60,000 tokens/min—1,000 tokens/s—with a 12,000-token burst. A request estimating 2,000 prompt tokens with `max_tokens: 1000` reserves 3,000. Four concurrent requests reserve 12,000 and empty the bucket; a fifth gets 429 with `Retry-After: 3`, since a 3,000-token reservation refills in three seconds. If one finishes after 400 output tokens, actual usage is 2,400 and the unused 600 returns to the bucket. Reserve at admission, settle on completion or cancellation, and charge tokens generated before a disconnect; reconcile estimates from a different tokenizer against engine usage with a safety margin.

## Routing and Load Balancing

Routing takes three inputs: **who** (tier, region, allowlist, residency), **what** (alias, prompt length, streaming, tools, adapter), and **where** capacity exists (health, in-flight work, queue, KV utilization, prefix cache, recent latency). Pick a pool, then a replica.

| Strategy | Signal | Good for | Failure mode |
|---|---|---|---|
| Round-robin or random | None | Stateless replicas | Ignores queue and KV; stragglers get equal share |
| Least outstanding | Gateway in-flight count | Long streams | Blind to engine batch and KV pressure |
| Least loaded via engine | Waiting/running sequences | Bursty load | Stale scrapes; oscillation |
| Prefix or KV aware | Cached prefix plus load | Repeated prompts, RAG, tools | Hot replicas, stale residency, tenant leakage |
| Session or prefix hash | Tenant or conversation hash | Multi-turn warm caches | Imbalance under skew |
| Latency or cost aware | Recent TTFT/ITL, price, tier | SLO tiers, mixed pools | Feedback loops; needs smoothing |

Model-server-aware routing is becoming standard. The Kubernetes [Gateway API Inference Extension](https://gateway-api-inference-extension.sigs.k8s.io/) defines an Inference Gateway and Endpoint Picker that choose endpoints from metrics and capabilities reported by model servers, including prefix-cache status and adapter availability; it extends gateways such as Envoy via external processing and describes model-aware routing, serving priority, and traffic-split rollouts. You need not adopt that stack: score candidates from measured queue, KV pressure, and prefix residency. A practical default is power-of-two choices over the least-loaded signal, with prefix affinity as a bonus, not an absolute rule. Tenant-sticky sessions are a poor substitute: a large tenant pinned to one replica creates hot spots and defeats scale-out.

## KV Aware and Prefix Aware Routing

KV cache lives in one replica's HBM, and prefix caching skips recomputation when token blocks are already present. vLLM's [Automatic Prefix Caching](https://docs.vllm.ai/en/stable/design/prefix_caching.html) hashes each block from its token contents, parent prefix hash, and extra values such as LoRA identity, multimodal inputs, or cache salts for tenant isolation. A prefix-aware router sends a request to a replica already holding its prefix, weighing that benefit against load; if none does, it picks a least-loaded replica to compute and cache it.

| Concern | What happens | Design response |
|---|---|---|
| Prefix length | Short or changing prefixes save little; stable system prompts, few-shot blocks, tool schemas save most | Score by actual match length, not a boolean hit |
| Staleness | Cache status is probed asynchronously; blocks can be evicted before arrival | Treat affinity as a hint; measure misses |
| Hot spots | A popular prefix on one replica pulls traffic onto it | Cap affinity share; spill to warm a second copy |
| Scale-out | New replicas start cold; many tenants exceed aggregate cache | Expect partial residency; track per-replica hit rate and TTFT |
| Tenant isolation | Shared entries can expose timing or content across tenants | Salt or scope caches by tenant ([KV Cache Management](ai-inference-kv-cache.md)) |
| Output length | Prefix hits cut prefill, not decode, which still reads weights and growing KV | Do not expect large TPOT gains |

**Illustrative cache-affinity arithmetic.** Eight replicas serve long tenant prompts, each 4,000-token prompt resident on about 2 replicas. Random routing finds it ~25% of the time; prefix-aware routing nearly always while resident. For the illustrative 8B model introduced in [Life of an LLM Call](ai-inference-life-of-a-call.md), prefill weight compute for 4,000 tokens is `2 × 8.0e9 × 4,000 = 64 TFLOP`, about 160 ms at 400 TFLOP/s effective. Raising hits from 25% to 100% avoids that recomputation for 75% of requests—an upper-bound average near 120 ms of prefill work each, ignoring lookup, KV reads, and remaining tokens. Add load: if the prompt drives 30% of traffic, one holder gets 30% while the average replica gets 12.5%. Cap affinity and spill matching traffic to warm a second replica. New templates, tokenizers, or model versions invalidate every prefix, so warm-up matters after rollouts.

Instrument hit rate and residency per engine, prefill tokens actually computed, and TTFT by hit versus miss. vLLM metrics include `vllm:request_prefill_kv_computed_tokens` (new KV tokens computed during prefill, excluding cached) and `vllm:request_prefill_time_seconds` ([metrics reference](https://docs.vllm.ai/en/stable/usage/metrics/)). KV transfer and disaggregated pools change what "the replica holding the cache" means ([Distributed Inference & Parallelism](ai-inference-distributed.md)).

## Retries Timeouts and Fallbacks

| Failure | Observed when | Transparent retry? |
|---|---|---|
| Connection refused or DNS failure | Request never reached engine | Yes, another replica within budget |
| 503 or 504 from overloaded engine | Before any token | Usually, with jitter and another replica |
| 429 rate limit | Before any token | Only after `Retry-After`/backoff; never to bypass tenant quota |
| 400 or 422 invalid request | Before any token | No; the same body fails again |
| Timeout waiting for first token | Before any token, work may have started | Ambiguous: retry within budget and cancel the abandoned attempt |
| Reset or idle timeout mid-stream | Tokens already delivered | No; surface an error or resume with an application cursor |

Set explicit timeouts per phase: connect; first token (TTFT SLO minus gateway overhead); maximum gap between chunks (long enough for slow prefill or reasoning, short enough to catch a hung engine); overall deadline. Propagate the remaining deadline upstream so the engine can decline work it cannot finish.

**Retry at one layer only.** If SDKs, proxies, and the gateway all retry, attempts multiply: AWS's Builders' Library shows a five-level stack with three attempts per layer amplifying load `3⁵ = 243×` ([Timeouts, retries, and backoff with jitter](https://aws.amazon.com/builders-library/timeouts-retries-and-backoff-with-jitter/)). Retry at one point, cap attempts, back off with jitter, and stop when the dependency is unhealthy. Google SRE's [Handling Overload](https://sre.google/sre-book/handling-overload/) describes a three-attempt per-request budget plus a per-client budget capping retries at 10% of requests, limiting worst-case load growth to about 1.1×. Avoid the failed replica and eject replicas that keep failing.

**Amplification arithmetic (illustrative).** At 100 requests/s with 30% failure and up to two retries, expected attempts are `1 + 0.3 + 0.3² = 1.39` per request—139 attempts/s, +39%. At 60% failure, `1 + 0.6 + 0.36 = 1.96`, nearly doubling load on a system already struggling. Retry budgets and backoff must accompany any retry policy; early shedding is kinder than queueing.

**Idempotency and the streaming commit point.** Chat completions are not naturally idempotent: a retry may generate different text and bill twice. For non-streaming calls, accept a client request ID or `Idempotency-Key`, deduplicate within a window, and return the stored result ([Making retries safe with idempotent APIs](https://aws.amazon.com/builders-library/making-retries-safe-with-idempotent-APIs/)). For streaming, the first byte is the commit point: retry only before it. After it, end the stream with an error event or marked failure and let the client decide to resume or regenerate; never silently splice a second generation onto a partial answer. Propagate cancellation so abandoned attempts stop burning GPU.

**Fallbacks.** Try the same model in another replica or region, then a smaller, quantized, or previous-version model, an alternate provider, and finally a degraded mode—shorter `max_tokens`, tools off, or a cached answer. Each hop changes tokenizer, limits, tool support, JSON reliability, and style; record which model served the response and never fall back to one that cannot satisfy a tool or schema contract. Circuit breakers per deployment with half-open probes stop traffic to failing targets; canaries and automatic rollback mirror them on the release side.

## Streaming Transports Compared

Ask who must send what, in which direction, for how long. For one-way token delivery, SSE over HTTP is usually enough; WebSockets earn their complexity only when the client must also push events during generation.

| Transport | Shape | Resume | Strengths | Costs and when to avoid |
|---|---|---|---|---|
| Non-streaming JSON | One POST, one complete response | Client retries whole request; idempotency key makes it safe | Simplest; easy caching, retries, evals | No partial UX; timeouts exceed generation; all-or-nothing failure |
| Server-sent events | Long HTTP response, server to client; POST body via `fetch` | `EventSource` reconnects with `Last-Event-ID`; POST streams need application resume | Simple HTTP, ubiquitous, works through proxies when unbuffered | One-way; proxy buffering and idle timeouts; HTTP/1.1 connection limits |
| WebSocket | Full-duplex messages over an upgraded connection | Application-defined resume, sequence numbers, heartbeat | Barge-in voice, realtime agents, client events during generation | Stateful, sticky routing, custom auth and ordering; browser API lacks backpressure |
| Long polling | Client repeats a request; each poll returns events or waits, with a cursor | Natural: ask for everything after `after_id` | Works where long streams are blocked; simple recovery | Latency at poll boundaries, repeated overhead; poor for high-rate tokens |

The [WHATWG HTML standard](https://html.spec.whatwg.org/multipage/server-sent-events.html) defines `text/event-stream` as `field: value` lines with `data`, `event`, `id`, and `retry` fields; a blank line dispatches an event, and lines starting with `:` are comments. MDN's [Using server-sent events](https://developer.mozilla.org/en-US/docs/Web/API/Server-sent_events/Using_server-sent_events) shows the format and notes that `EventSource` reconnects automatically. `EventSource` takes only a URL, not a body, so chat POSTs use `fetch()` and a streaming response body; reconnect and resume become application concerns. Heartbeat comments such as `: keep-alive` prevent silence timeouts during long prefills or queue waits.

```http
HTTP/1.1 200 OK
Content-Type: text/event-stream
Cache-Control: no-cache
X-Accel-Buffering: no

data: {"object":"chat.completion.chunk","choices":[{"index":0,"delta":{"content":"A KV"},"finish_reason":null}]}

data: {"object":"chat.completion.chunk","choices":[{"index":0,"delta":{},"finish_reason":"stop"}]}

data: [DONE]
```

`[DONE]` and the JSON chunk schema are OpenAI-compatible conventions, not SSE itself; see [Life of an LLM Call](ai-inference-life-of-a-call.md) for chunk fields and usage. **WebSockets** fit when the client must speak while the model generates: MDN's [WebSocket API](https://developer.mozilla.org/en-US/docs/Web/API/WebSockets_API) describes a two-way session and warns the browser API lacks automatic backpressure, and OpenAI's [Realtime WebSockets](https://platform.openai.com/docs/guides/realtime-websocket) guide carries audio and JSON events both ways over a primary WebSocket. For text-only streaming, WebSockets add state without much benefit; long polling suits job status or restrictive networks.

## Buffering Backpressure and Cancellation

A stream can leave the engine promptly and still reach the user all at once. Check each hop:

- **Engine cadence.** First token waits for prefill; later tokens appear as decode steps finish, so gaps spike when prefills share iterations ([Scheduling, Batching & Concurrency](ai-inference-scheduling-concurrency.md)). Detokenizers hold incomplete UTF-8 or stop candidates; reasoning parsers may hide early tokens.
- **Gateway or app code.** `await response.json()` or collecting chunks defeats streaming; blocking calls stall the event loop; transforming or compressing middleware buffers.
- **Proxies and compression.** NGINX `proxy_buffering` defaults to `on`; turn it off for the route or return `X-Accel-Buffering: no`. Its `proxy_read_timeout` defaults to 60s, which can cut pauses between chunks ([ngx_http_proxy_module](https://nginx.org/en/docs/http/ngx_http_proxy_module.html)). Audit ingress, mesh, API manager, CDN, and gzip middleware.
- **Client or network.** `curl` buffers without `-N`; SDKs differ in yielding chunks; slow readers and flow-control windows add delay.

For intuition, 320 output tokens may be only 1–2 KB of JSON; a proxy buffering 8 KB before flushing holds the whole answer and releases it at the end—turning ~140 ms perceived TTFT into roughly the full 4 s call. Compare three timestamps: engine first token, gateway first bytes written, client first content chunk. Test direct to the engine, then through each proxy, with `curl -sN`. The lab gateway forwards raw bytes and sets `Cache-Control: no-cache` and `X-Accel-Buffering: no`, never parsing and rebuilding SSE events. Fix by disabling buffering and body-transforming compression on the stream route, flushing each event, and adding heartbeats where silence is legitimate.

**Backpressure.** If the client reads slower than the engine generates, socket buffers, proxy buffers, or the gateway absorb the difference. Raw async passthrough lets awaited writes slow upstream reads, pushing back through TCP; a gateway that queues tokens per connection in unbounded memory grows until killed and pins the upstream generation. Slow consumers are costly because KV blocks and GPU slots stay occupied until the stream ends or is cancelled. Bound per-connection and per-tenant buffers, enforce send timeouts, and cap concurrent streams. If a consumer lags badly, coalesce tokens into fewer, larger events or terminate; never silently drop mid-stream tokens, which corrupts output. For WebSockets, build application-level acknowledgements or windowing; MDN notes the browser API lacks backpressure.

**Cancellation.** When a user closes a tab, aborts `fetch`, or times out, the gateway should detect it, cancel upstream, and release its slot. Closing the upstream response signals the engine to abort, stop decoding, and free KV blocks. In the lab's `relay()`, `finally` awaits `upstream.aclose()` and decrements counters; closing a client after two events returned counters to zero, and the fake engine's active-stream count fell to zero. Verify on your stack: disconnect delivery and async-generator cleanup vary across ASGI servers and versions, engines differ in abort latency, and intermediaries that keep upstream connections alive can hide cancellation. Cancellation is idempotent, logged and metered, never retried; orphaned generations waste GPU and mislead autoscaling.

## Admission Control and Queueing

Admission decides who is served now, who waits, and who is rejected. It protects the gateway's and engine's queues and KV memory on the GPU. Keep the gateway queue bounded and deadline-aware; the engine owns sequence scheduling and KV-aware admission. Avoid queueing twice blindly: 10 s at the gateway plus 10 s in the engine has missed interactive SLOs, and the gateway's queue hides that from the engine's load signal.

A practical policy combines per-tenant concurrency limits and weighted shares; capacity reserved for interactive traffic while batch or evaluation work is sheddable; a bounded queue; and deadline checks. Estimate wait from queued work and service rate, compare with deadline minus estimated prefill and first-token time, and reject early with 429 or 503 and `Retry-After` if it cannot fit. Google SRE's overload chapter calls this criticality-aware shedding: reject low-criticality work first and fail fast so callers can retry elsewhere or degrade. Return 429 for rate or quota exhaustion and 503 for overloaded capacity; document the distinction and make clients honour `Retry-After`, or shedding becomes a storm.

**Illustrative queue sizing.** Suppose the pool starts about 10 requests/s and the TTFT SLO is 2.5 s, allowing 2 s of queueing after network and gateway overhead. By Little's Law the queue holds at most `10/s × 2 s = 20` waiting requests. If arrivals run 12/s while capacity stays 10/s, the queue grows 2/s, reaches 20 in 10 s, and later requests would wait beyond 2 s. Shedding at least the 2/s excess near the front keeps admitted work inside the SLO. With variable prompt lengths, count reserved tokens or estimated prefill work instead of requests, and carry the reservation upstream to protect KV.

## Health Checks and Autoscaling

**Health.** Readiness means "this replica can serve this model correctly now": weights loaded, engine warmed, API responding, not draining. A startup probe covers long model loads; liveness detects a dead or wedged process, not load; Kubernetes documents these roles in [Configure Liveness, Readiness and Startup Probes](https://kubernetes.io/docs/tasks/configure-pod-container/configure-liveness-readiness-startup-probes/). A `/health` returning 200 while the GPU is wedged is a common trap; a cheap synthetic generation ("reply OK") at low frequency per deployment probes kernels and KV allocation. Passive signals—errors, first-token timeouts, resets—should eject or deprioritize bad replicas, with a slow-start ramp for new ones. For streams, draining means stopping new routes, letting in-flight calls finish or hit deadline, then terminating, with enough spare capacity to keep SLOs.

**Autoscaling.** Inference autoscaling is slow and expensive: provisioning a node, pulling weights, building CUDA graphs, and warming up can take far longer than a queue builds. Scale on saturation tied to user pain and memory, not GPU utilization alone—which can be high while memory-bound decode delivers low throughput, or low while a scheduler or host bottleneck causes waits.

| Signal | Indicates | Trap |
|---|---|---|
| Waiting and running sequences | Engine backlog | Averages hide bursts; segment by model |
| Queue wait or age at gateway | Delay before work starts | An unbounded queue hides it from engines |
| TTFT p95/p99 versus SLO | User pain | Lags queue growth; pair with leading signals |
| KV block utilization | Memory pressure, admission headroom | Near-full cache triggers preemption or rejection |
| Goodput | SLO-satisfying completions/s | Tokens/s can rise while SLO compliance falls |
| Error, timeout, reset rates | Health and retry pressure | Retries make a struggling replica look busy |

Kubernetes' Horizontal Pod Autoscaler scales on custom or external metrics, not only CPU and memory ([HPA documentation](https://kubernetes.io/docs/tasks/run-application/horizontal-pod-autoscale/)); Prometheus-backed adapters or event-driven autoscalers such as KEDA commonly feed queue, KV, and latency signals. Scale out early on sustained queue or KV pressure with headroom, scale in slowly with stabilization windows, and keep a warm minimum for latency-critical models. Scale each model pool independently; shared GPU pools may need a cluster-level autoscaler ([Cluster & Fleet Engineering](ai-inference-cluster-fleet.md)). Pre-scheduled peak capacity often beats a clever threshold.

## A Minimal Python Gateway Lab

The gateway below is about 140 lines and was run against two CPU-only stub engines. It shows mechanics, not production hardening: bearer token to tenant; alias validation; per-tenant in-flight admission returning 429 with `Retry-After`; least-in-flight routing; pre-first-byte retry on transport errors or 502/503/504; raw SSE passthrough with anti-buffering headers; and cleanup on client disconnect.

```python
# gateway.py — minimal lab gateway. Run: uvicorn gateway:app --port 8080
import httpx
from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse, Response, StreamingResponse

# Logical model name -> engine base URLs already serving that name.
MODEL_BACKENDS = {
    "chat-small": ["http://127.0.0.1:9001", "http://127.0.0.1:9002"],
}
API_KEYS = {"sk-acme": "acme", "sk-beta": "beta"}  # lab only; store hashes at rest
MAX_INFLIGHT = {"acme": 3, "beta": 1}  # per-tenant admission cap
RETRYABLE = {502, 503, 504}
ATTEMPTS = 2  # one retry, only before any byte has been sent to the client

app = FastAPI()
client = httpx.AsyncClient(timeout=httpx.Timeout(120.0, connect=2.0))
tenant_inflight = {t: 0 for t in MAX_INFLIGHT}
backend_inflight = {b: 0 for pool in MODEL_BACKENDS.values() for b in pool}


def error(status, code, message, retry_after=None):
    headers = {"Retry-After": str(retry_after)} if retry_after is not None else None
    return JSONResponse({"error": {"code": code, "message": message}}, status_code=status, headers=headers)


def tenant_for(request):
    token = request.headers.get("authorization", "").removeprefix("Bearer ").strip()
    return API_KEYS.get(token)


def choose_backend(backends, exclude=()):
    candidates = [b for b in backends if b not in exclude] or list(backends)
    return min(candidates, key=lambda b: backend_inflight[b])


async def forward_json(url_path, body, backends):
    """Non-streaming: retry the whole request on a different engine if it is safe to do so."""
    tried, last_resp = set(), None
    for _ in range(min(ATTEMPTS, len(backends))):
        backend = choose_backend(backends, tried)
        tried.add(backend)
        backend_inflight[backend] += 1
        try:
            last_resp = await client.post(f"{backend}{url_path}", json=body)
        except httpx.TransportError:
            continue
        finally:
            backend_inflight[backend] -= 1
        if last_resp.status_code not in RETRYABLE:
            break
    if last_resp is None:
        return error(502, "upstream_unavailable", "all engines failed")
    return Response(last_resp.content, status_code=last_resp.status_code, media_type="application/json")


async def open_stream(url_path, body, backends):
    """Open a stream, retrying only while no bytes have reached the client."""
    tried = set()
    for _ in range(min(ATTEMPTS, len(backends))):
        backend = choose_backend(backends, tried)
        tried.add(backend)
        backend_inflight[backend] += 1
        try:
            upstream = await client.send(client.build_request("POST", f"{backend}{url_path}", json=body), stream=True)
        except httpx.TransportError:
            backend_inflight[backend] -= 1
            continue
        if upstream.status_code in RETRYABLE and len(tried) < min(ATTEMPTS, len(backends)):
            await upstream.aclose()
            backend_inflight[backend] -= 1
            continue
        return backend, upstream
    return None, None


@app.post("/v1/chat/completions")
async def chat(request: Request):
    tenant = tenant_for(request)
    if not tenant:
        return error(401, "invalid_api_key", "missing or invalid API key")
    if tenant_inflight[tenant] >= MAX_INFLIGHT[tenant]:
        return error(429, "tenant_concurrency_limit", "too many in-flight requests", retry_after=1)
    body = await request.json()
    backends = MODEL_BACKENDS.get(body.get("model"))
    if not backends:
        return error(404, "model_not_found", "unknown model alias")
    url_path = "/v1/chat/completions"
    tenant_inflight[tenant] += 1
    released = False

    def release():
        nonlocal released
        if not released:
            released = True
            tenant_inflight[tenant] -= 1

    if not body.get("stream", False):
        try:
            return await forward_json(url_path, body, backends)
        finally:
            release()

    try:
        backend, upstream = await open_stream(url_path, body, backends)
    except Exception:
        release()
        raise
    if upstream is None:
        release()
        return error(502, "upstream_unavailable", "all engines failed before streaming began")
    if upstream.status_code != 200:
        try:
            raw = await upstream.aread()
        finally:
            await upstream.aclose()
            backend_inflight[backend] -= 1
            release()
        return Response(raw, status_code=upstream.status_code, media_type="application/json")

    async def relay():
        try:
            async for chunk in upstream.aiter_bytes():
                yield chunk
        finally:
            await upstream.aclose()  # also runs when the client disconnects
            backend_inflight[backend] -= 1
            release()

    return StreamingResponse(
        relay(),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )


@app.get("/_lab/stats")
async def stats():  # lab-only observability; remove or protect in production
    return {"tenant_inflight": tenant_inflight, "backend_inflight": backend_inflight}
```

**Run it.** `pip install fastapi uvicorn httpx`, save the gateway as `gateway.py`, and run `uvicorn gateway:app --port 8080`. Backends can be two vLLM servers from the quickstart in [Life of an LLM Call](ai-inference-life-of-a-call.md) on ports 9001 and 9002 with `--served-model-name chat-small`; with one GPU, point `MODEL_BACKENDS` at one URL and skip spread and failover. For a CPU-only dry run, save this stub as `stub_engine.py` and start it on both ports:

```python
# stub_engine.py: CPU-only stand-in for a vLLM server. Run on ports 9001 and 9002:
#   uvicorn stub_engine:app --port 9001
#   uvicorn stub_engine:app --port 9002
import asyncio
import json

from fastapi import FastAPI, Request
from fastapi.responses import StreamingResponse

app = FastAPI()


@app.post("/v1/chat/completions")
async def chat(request: Request):
    body = await request.json()
    if not body.get("stream"):
        return {"choices": [{"message": {"role": "assistant", "content": "Hello from the stub."}}]}
    pieces = ["Hello", " from", " the", " stub", " engine"]

    async def gen():
        for piece in pieces:
            await asyncio.sleep(0.15)
            chunk = {"object": "chat.completion.chunk",
                     "choices": [{"index": 0, "delta": {"content": piece}, "finish_reason": None}]}
            yield f"data: {json.dumps(chunk)}\n\n"
        yield 'data: {"choices":[{"index":0,"delta":{},"finish_reason":"stop"}]}\n\n'
        yield "data: [DONE]\n\n"

    return StreamingResponse(gen(), media_type="text/event-stream")
```

Then exercise these cases and record what you see:

- **Auth and validation.** No header gives `401 invalid_api_key`; acme with `"model": "nope"` gives `404 model_not_found`.
- **Streaming.** With acme and `"stream": true`, expect `200`, `text/event-stream`, `Cache-Control: no-cache`, and `X-Accel-Buffering: no`. With the stub, the first event arrives around 0.15 s and the last around 0.75 s, ending in `data: [DONE]`.
- **Admission.** Beta's cap is one in-flight request. Hold one beta stream open and send a second: expect `429`, `Retry-After: 1`, `tenant_concurrency_limit`. Acme traffic should still pass.
- **Routing.** With concurrent acme streams, `/_lab/stats` should show `backend_inflight` spreading across 9001 and 9002.
- **Failover before first byte.** Stop the engine on 9001; new requests should still succeed through 9002 via `forward_json` or `open_stream` retry.
- **Cancellation.** Start a stream, read two events, and close the connection. After a short wait, `/_lab/stats` should show zeros. If counters stay non-zero, `finally` cleanup did not run on your stack—a real bug class.

**What the lab omits.** Counters are per process, so multiple gateway replicas need shared state or sticky admission; keys are plaintext; quotas are concurrency only, without token reservation, settlement, or an idempotency store; there is no deadline propagation, bounded queue, heartbeat, or usage metering; retries stop after the first byte by design; timeouts are one httpx setting; `/_lab/stats` is unauthenticated; and the httpx client is not closed on shutdown. Each omission corresponds to a production requirement discussed elsewhere in this chapter.

## Failure Modes and Anti Patterns

| Failure or anti-pattern | Mechanism | Better practice |
|---|---|---|
| Retry storm during overload | Immediate retries multiply load; failures persist | One retry layer, jittered backoff, retry budgets, circuit breakers |
| Retry after tokens sent | Duplicate or spliced output; upstream generates twice | Commit at first byte; error or resume protocol; idempotency for non-streaming |
| Unbounded gateway queue | Waiting looks like acceptance; requests time out; autoscaler blind | Bounded, deadline-aware admission with 429/503 and `Retry-After` |
| Hidden buffering | Engine fast; client sees one burst at the end | Disable proxy buffering and compression on the stream; flush each event; verify at client |
| Missing disconnect propagation | GPU decodes for gone clients; KV stays pinned | Cancel upstream on disconnect; verify cleanup; meter cancelled tokens |
| Quota race | Unbounded outputs or unsettled reservations let tenants overspend | Reserve prompt plus `max_tokens`; settle actual; charge on cancellation |
| Prefix-hot routing | Great hit rate while one replica saturates | Affinity plus load guardrails, share cap, spill to warm another replica |
| Scaling on GPU utilization | High util at low throughput, or low util while queues grow | Scale on queue, TTFT SLO, KV pressure, and goodput; keep warm headroom |
| In-place model change under one alias | Template and cache mismatch, quality regression, no rollback | Immutable deployments, canary, warm-up, pointer-switch rollback |
| Control-plane coupling on token path | Registry outage stalls every token | Versioned config snapshots cached in the data plane; atomic push |

## Diagnostic Checklist and Interview Prompts

When a gateway complaint arrives: (1) confirm the tenant, alias, and deployment used; (2) compare engine-side and client-side TTFT, queue time, and inter-token gaps; (3) check whether the request was queued, retried, or cancelled, and how many attempts occurred; (4) inspect streaming for buffering, headers, compression, and idle timeouts; (5) check per-replica load, prefix-hit rate, KV utilization, and error types; (6) test directly against an engine and through each hop; (7) verify rejection codes and `Retry-After`; (8) confirm probes and autoscaling signals reflect real user pain.

Use these prompts for interview or capstone practice:

1. **Design a multi-tenant gateway for three models on two GPU pools with a p95 TTFT SLO.** Cover planes, aliases and deployments, auth and reservation, routing guardrails, bounded admission, streaming, backpressure, and rollout.
2. **Where do you retry an inference request, and where do you refuse?** Only before first byte for streams; one retry layer; budgets, jitter, alternate replicas, idempotency for non-streaming; cancel abandoned attempts.
3. **Tokens arrive in bursts while the engine is smooth. Debug it.** Compare engine and client timing; proxy buffering, compression, full-body `await`, SDK buffering, detokenizer holdback.
4. **How would you use prefix caching in routing without hot spots?** Match length, residency, load guardrails, cap and spill, warm-up, eviction, tenant isolation, hit-rate metrics.
5. **What autoscales your pool, and why not GPU utilization?** Queue, TTFT SLO, KV pressure, goodput, cold-start time, headroom, scale-in stabilization, per-model pools.
6. **A client disconnects mid-answer. Trace what should happen and how you verify it.** Gateway detects close, cancels upstream, engine frees KV, slot released, generated tokens metered, counters confirm.
7. **Capstone extension:** add token quotas and idempotency records to the lab gateway, then load-test with a slow consumer and a killed replica. Report goodput, p95 TTFT, 429/503 rates, retry amplification, and orphaned generations before and after.

## Sources and Further Reading

- [WHATWG HTML Standard — Server-sent events](https://html.spec.whatwg.org/multipage/server-sent-events.html) — event-stream format, fields, comments, reconnection.
- [MDN — Using server-sent events](https://developer.mozilla.org/en-US/docs/Web/API/Server-sent_events/Using_server-sent_events) — EventSource usage, format, reconnection.
- [MDN — WebSocket API](https://developer.mozilla.org/en-US/docs/Web/API/WebSockets_API) — full-duplex sessions and missing browser backpressure.
- [NGINX — ngx_http_proxy_module](https://nginx.org/en/docs/http/ngx_http_proxy_module.html) — `proxy_buffering`, `X-Accel-Buffering`, `proxy_read_timeout`.
- [Gateway API Inference Extension](https://gateway-api-inference-extension.sigs.k8s.io/) — Inference Gateway, Endpoint Picker, model-aware routing.
- [AWS Builders' Library — Timeouts, retries, and backoff with jitter](https://aws.amazon.com/builders-library/timeouts-retries-and-backoff-with-jitter/) — retry amplification, backoff, jitter.
- [Google SRE Book — Handling Overload](https://sre.google/sre-book/handling-overload/) — criticality, retry budgets, throttling, shedding.
