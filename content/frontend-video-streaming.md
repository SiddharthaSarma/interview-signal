# Video Streaming (Netflix-style) — Frontend System Design

Follows the RADIO flow — Requirements exploration → Architecture → Data model → Interface → Optimizations and deep dive (see the [RADIO framework for Frontend](frontend-radio-framework.md)).

## Table of Contents
1. [Question](#question)
2. [Requirements exploration](#requirements-exploration)
3. [Architecture](#architecture)
4. [Data model](#data-model)
5. [Interface definition (API)](#interface-definition-api)
6. [Optimizations and deep dive](#optimizations-and-deep-dive)
7. [Summary](#summary)
8. [Real-world comparison](#real-world-comparison)
9. [References](#references)

---

## Question

Design a video streaming service — a browsing/catalog experience plus a video player with adaptive streaming.

Real-life examples:

- **Netflix** — subscription catalog, adaptive bitrate player, continue-watching across devices.
- **YouTube** — massive catalog, live + VOD, quality selector.
- **Prime Video / Disney+** — same architecture, DRM-heavy.

**Given**: encoding/CDN infrastructure exists (segments + manifests are served); DRM license server exists.

**Explicit requirements from the question**:

- Browse the catalog (rows/carousels) and play titles with adaptive quality.
- Resume playback across devices.

---

## Requirements exploration

### What are we actually designing — one app or two?

Two, and saying so early scores points: a **browse app** (content-heavy, cache-friendly, SSR) and a **playback engine** (real-time, adaptive, DRM). They share almost no state. Interviews fail when the two get blurred into one blob.

### How does adaptive quality work?

Adaptive Bitrate (ABR): content is encoded into multiple renditions (240p…4K) split into 2–6s segments with a manifest; the client picks renditions based on throughput and buffer. Ask who decides: **client-side ABR** is the standard browser answer (the client knows its buffer and bandwidth best).

### What's the DRM story?

Premium content is encrypted (CENC) — the browser's **EME** API negotiates with a license server (Widevine/FairPlay/PlayReady per platform). Ask if DRM is in scope; if yes, name EME and hardware keys.

### What devices?

Desktop, mobile, **smart TVs** — TVs are the hard constraint: low memory, slow CPUs, no devtools, Wi-Fi variance. Device class must feed the quality caps.

### Non-functional requirements to pin down

| Concern | Target |
|---------|--------|
| Startup | < 2s click → first frame |
| Rebuffering | Rebuffer ratio < 0.5% of watch time |
| UI | 60fps scrolling artwork-heavy rows |
| Quality | Highest *sustainable* bitrate — no oscillation |
| Protection | EME/CDM DRM; signed short-lived playback URLs |

---

## Architecture

```mermaid
flowchart LR
    subgraph Browse["Browse app"]
        UI["Catalog UI (rows, detail)"] --> Store["Catalog store"]
        API["Catalog API"] --> Store
    end
    UI --> P["Player shell"]
    subgraph Player["Playback engine"]
        M["Manifest fetch (DASH/HLS)"] --> ABR["ABR controller"]
        ABR -->|"rendition"| Seg["Segment fetcher (CDN)"]
        Seg --> SB["SourceBuffers (MSE)"]
        SB --> V["video element"]
        DRM["License server (EME)"] -.-> V
    end
    T["QoE telemetry (batched)"] -.-> Player
```

**Components and responsibilities**:

- **Catalog UI + store** — SSR'd rows/detail; a normalized store (same pattern as the [news feed](frontend-newsfeed.md)); carousels are virtualized lists of artwork.
- **Player shell** — owns the `<video>` element, controls UI, and player state machine (`idle → loading → playing ⇄ buffering → ended`).
- **Manifest loader** — fetches/parses DASH MPD or HLS m3u8; exposes renditions, timelines, and trick-play data.
- **ABR controller** — the brain of playback: measures throughput + buffer, picks the next rendition per segment (the deep-dive star, below).
- **Segment fetcher** — requests segments from CDN with retries and edge fallback; feeds MSE.
- **MSE pipeline** — `SourceBuffer`s hold appended media; the `<video>` element plays assembled streams. MSE is what makes adaptive switching possible in the browser at all.
- **DRM module (EME)** — license negotiation with the CDM; keys never touch app code.
- **Telemetry** — startup time, rebuffer events, bitrate switches → batched `sendBeacon`.

---

## Data model

### Core state

```js
// Catalog (browse) — normalized like the news feed
{ entities: { titles: { t1: { id, title, art, match, synopsis } } },
  rows: { trending: { ids, cursor }, … },
  continueWatching: [{ titleId, positionSec, episodeId }] }

// Playback (engine-local, volatile)
{ position: 734.2, buffered: [[720, 900]],
  currentRendition: '1080p', bitrateKbps: 5000,
  throughputEwma: 8200, state: 'playing' }
```

### Player state: two candidates

**Option 1 — playback state in the global store**

✅ One store; devtools-friendly.
❌ `timeupdate` fires ~4×/sec and buffer ranges mutate constantly — a global store turns playback into a re-render storm and invites components to couple to it.

**Option 2 — engine-local state + projections** (recommended)

✅ The engine owns volatile playback state; the app subscribes to **low-frequency projections** (position every 1s for resume, state transitions, quality changes). UI stays 60fps; resume-sync is write-behind.
❌ Two sources of truth — mitigated by the projection contract.

### Which to use?

Option 2 — the general rule: **volatile time-driven state stays in its engine; durable facts sync out**. Resume position persists via `PATCH /progress` every 10s + on pause/seek/unload (losing 10s on a crash is acceptable).

---

## Interface definition (API)

### Basic API

| Option | Purpose |
|--------|---------|
| `manifest` / `drmConfig` | Playback source + EME configuration |
| `startPosition` | Resume point (continue watching) |
| Controls API: `play()`, `pause()`, `seekTo(sec)`, `setQuality('auto'\|'1080p')`, `setAudioTrack()`, `setTextTrack()` | Everything the custom controls call |
| Events: `timeupdate`, `rebuffer`, `qualityChange`, `ended` | Progress sync, QoE, autoplay-next |

### Advanced API

| Option | Purpose |
|--------|---------|
| `abrStrategy` | `'throughput' \| 'buffer' \| 'hybrid'` + params |
| `bufferTargets` | Ahead/behind buffer seconds (default ~30–60s ahead) |
| `bitrateCaps` | By device class, screen size, battery, connection type |
| `maxStartupRendition` | Cap the first segment's quality |
| `telemetrySampleRate` | QoE event sampling |

### Server API

| Endpoint | Purpose |
|----------|---------|
| `GET /catalog/rows?cursor=` | Carousel pages |
| `GET /title/:id` | Detail + episodes |
| `GET /title/:id/playback` | **Signed, short-lived** manifest URL + license endpoints + ABR config |
| `POST /license` | DRM license (EME flow) |
| `PATCH /progress` | Batched resume position |

**Entitlement design point**: the playback endpoint is the entitlement check; CDN bytes are served to anyone holding the signed token — that's why tokens are short-lived and scoped.

---

## Optimizations and deep dive

### ABR (the core deep-dive)

#### The decision walkthrough (renditions, numbers, hysteresis)

Renditions: [1.5, 3, 6, 10] Mbps. State: throughput EWMA = 6.2 Mbps, buffer = 18s (floor 10s), current = 3 Mbps.

| Check | Math | Decision |
|-------|------|----------|
| Up-switch candidate: 6 Mbps | headroom = 6.2/6 = 3% gain | **Stay at 3** — hysteresis threshold (10%) not met; 6 would rebuffer on the first throughput dip |
| Throughput rises to 9 | headroom = 9/6 = 33% | **Switch to 6** — real headroom now |
| Buffer check before switching | 18s > 10s floor | Safe to up-switch |

Then the counterfactual: without hysteresis, a client sitting at 6.2 Mbps oscillates between 3 and 6 every segment — each switch costs a re-buffer risk and a quality dip. **The hysteresis rule is what separates a demo ABR from a production one.**

#### The collapse trace (Wi-Fi → LTE handoff)

Throughput craters from 9 → 1 Mbps while playing at 6 Mbps:

| t (s) | Event | Buffer | Response |
|-------|-------|--------|----------|
| 0 | Handoff; segments now crawl | 18s | — |
| 3 | Buffer draining at ~5s per second (6 Mbps consumption vs 1 Mbps intake) | ~9s | **Down-switch immediately to 1.5** (down-switches are fast — no hysteresis) |
| 6 | Buffer stabilizing at 1.5 Mbps ≤ 1 Mbps? No — still draining slowly | ~4s | Accept brief rebuffer, or drop to lowest rendition |
| 12 | Throughput recovers to 8 | rebuilding | Ladder back up per the hysteresis rule |

The asymmetry to articulate: **down-switch aggressively (stall risk is user-visible pain), up-switch cautiously (quality gain is subtle, stall is not)**. Netflix's QoE work exists because rebuffer ratio correlates with churn far more than average bitrate does.

#### Startup: the first segment is a special case

Start 1–2 renditions low (1.5 Mbps → first frame in <2s), prefetch the manifest on detail-hover, fetch manifest **in parallel** with entitlement/license (sequential = double startup). Then ladder up as the buffer stabilizes. Frame it as: *startup is a UX metric, not a bitrate prize*.

### Buffer and segment management

#### The MSE lifecycle trace

What the engine actually does per segment:

1. Fetch segment (range request on seek) → `appendBuffer()` into SourceBuffer.
2. `buffered` ranges grow: `[[0–24s]]` — playback head consumes them.
3. **Evict behind the head**: MSE memory is finite — remove buffered ranges well behind playback (`sourceBuffer.remove(start, end)`), keeping the 30–60s ahead window.
4. On seek far ahead: fetch at the new position (never download the gap), flush stale ranges.

The eviction step is the one people forget — without it, a 2-hour movie buffers itself into an OOM on a TV.

### Startup (< 2s)

- Parallel manifest + license fetch; hover-prefetch on detail pages; CDN edge placement.
- `preload="metadata"` on the browse page — posters are images, never full preloads.
- First-frame budget: manifest (200ms) + license (300ms) + first segment (400ms) + decode (100ms) ≈ 1s — the trace that shows <2s is achievable.

### UX details that get remembered

- **Sprite-sheet seek previews** — one small metadata file, huge perceived quality; generated server-side, rendered client-side.
- **Next-episode autoplay + skip-intro** — metadata-driven markers; the "Skip Intro" button is a 30s retention win Netflix measured publicly.
- **Background tabs** — `visibilitychange` pauses decode; battery/connection APIs cap quality (`navigator.connection.saveData` respected).
- **Offline (mobile)** — downloaded segments + **persistent licenses** (the license binds to the device CDM); service worker for the app shell.

### Accessibility

- Captions/subtitles (WebVTT) with user styling; audio-description tracks where available — cite that captions are also a mainstream UX feature (sound-off browsing), not only an a11y checkbox.
- Fully keyboard-operable custom controls with visible focus; `aria-live` for state ("Buffering", "Playing at 1080p").
- `prefers-reduced-motion` respected for browse animations.

---

## Driving the interview

### 45-minute plan

| Minutes | Stage | Goal |
|---------|-------|------|
| 0–4 | Requirements | DRM? Offline? Devices (TV!)? Resume across devices? |
| 4–10 | Architecture | **Name the two sub-systems** (browse vs playback) + MSE/EME roles |
| 10–16 | Data model | Catalog store vs engine-local playback state; the timeupdate argument |
| 16–22 | Interface | Player API, entitlement via signed URLs, progress write-behind |
| 22–33 | Deep dive #1: ABR | Decision table with hysteresis + collapse trace |
| 33–39 | Deep dive #2: startup + buffer | Parallel fetches, first-frame budget, MSE eviction |
| 39–42 | Flex | DRM flow, TV constraints, a11y |
| 42–45 | Wrap | Edge cases + summary |

### Follow-up chains

**Chain A — ABR**: "How is quality picked?" → EWMA + buffer floor → "it oscillates?" → hysteresis (the 3%-headroom example) → "network collapses?" → fast down-switch trace → "why not server-driven?" → client knows buffer+device best; DASH allows server hints → "per-title?" → Netflix's per-title encoding changes the rendition ladder itself.

**Chain B — startup**: "2s budget?" → the first-frame trace → "license fetch is slow?" → parallelize; pre-warm CDM → "worst case?" → start at lowest rendition, never block on the ladder → "repeat visits?" → cached license bindings + prefetch manifests on browse.

**Chain C — DRM**: "How does DRM work?" → EME flow: CDM generates challenge → license server → keys stay in CDM → "can JS read the keys?" → no — that's the point (hardware-backed) → "offline downloads?" → persistent licenses bound to device → "what breaks on TVs?" → license pre-warm + memory-class caps.

**Chain D — device constraints**: "Smart TVs?" → low memory → shrink buffer window, cap bitrate by class, virtualize rows aggressively → "no devtools?" → telemetry-first development: QoE beacons are your console → "Wi-Fi variance?" → the collapse trace, tuned per device class.

### Edge-case inventory

| Scenario | Naive behavior | Mitigation |
|----------|----------------|------------|
| Signed playback URL expires mid-stream | Playback dies at 403 | Refresh token flow before expiry; seamless segment re-auth |
| Corrupted/poisoned segment | Player wedges | Discard buffer range, retry from alternate CDN edge |
| Seek far ahead | Downloads the gap | Range-request at target; flush stale ranges |
| Background tab | Decode + timers burn battery | `visibilitychange` pause; resume on visible |
| License renewal mid-playback | Hard stop at expiry | Renewal window before expiry (EME supports it) |
| Autoplay policy blocks sound-on start | Player error | Start muted + unmute affordance (YouTube/Netflix pattern) |
| TV memory class | OOM on long movies | Buffer window + rendition caps per device class |
| Caption toggle mid-playback | Restarts segment | Text tracks are side-channel — toggle without touching media buffers |

---

## Summary

Three decisions, in order:

1. **Split browse and playback into two subsystems.** A content-heavy SSR catalog and a real-time adaptive engine share almost nothing; pretending otherwise is the most common design failure.
2. **The playback engine owns volatile state; projections flow to the UI.** `timeupdate`-driven global state is a re-render storm — engine-local state with low-frequency projections keeps both the player and the app at 60fps.
3. **Client-side hybrid ABR with hysteresis and device caps.** Throughput + buffer + startup downgrade is what turns "plays somewhere" into "starts in <2s and never rebuffers".

MSE makes adaptation possible, EME makes it legal, telemetry makes it measurable.

---

## Real-world comparison

| | Netflix | YouTube | Disney+/Prime |
|---|---------|---------|----------------|
| Streaming | DASH, per-title encoding, per-device ABR profiles | DASH/HLS, server-guided + client ABR | DASH, DRM-heavy |
| Player | Custom engine per device class | Custom (Media3/ExoPlayer-class on Android) | Custom + platform players |
| Notable | Device-class ABR configs, QoE telemetry at massive scale | Live + VOD in one pipeline | Offline persistent licenses |

Netflix's device-class ABR profiles are the takeaway: **the same content, different decision policies per device** — exactly the `bitrateCaps`/`abrStrategy` API surface above.

---

## References

**Case studies**

- Netflix Technology Blog — per-title encoding and device-class ABR profiles (the reference for the ABR section).
- [Media Source Extensions spec](https://www.w3.org/TR/media-source/) — the browser primitive the playback engine is built on.
- [Encrypted Media Extensions spec](https://www.w3.org/TR/encrypted-media/) — the DRM flow.

**Browser APIs**

- [MSE — MDN](https://developer.mozilla.org/en-US/docs/Web/API/Media_Source_Extensions_API)
- [EME — MDN](https://developer.mozilla.org/en-US/docs/Web/API/Encrypted_Media_Extensions_API)
- [Network Information API — MDN](https://developer.mozilla.org/en-US/docs/Web/API/Network_Information_API) — connection-aware quality caps.

**Related designs on this site**

- [News feed](frontend-newsfeed.md) — the browse-side store/virtualization patterns.
- [RADIO framework](hld-radio-framework.md) — the structure this page follows.
