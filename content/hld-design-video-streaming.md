# Real-World Design: Video Streaming Platform (YouTube / Netflix)

## Table of Contents
1. [Problem Statement & Scope](#problem-statement--scope)
2. [Step 1: Requirements & Constraints](#step-1-requirements--constraints)
3. [Step 2: Capacity Estimation & Scale](#step-2-capacity-estimation--scale)
4. [Step 3: Video Ingestion & Transcoding Pipeline](#step-3-video-ingestion--transcoding-pipeline)
5. [Step 4: Adaptive Bitrate Streaming (ABR) Protocols](#step-4-adaptive-bitrate-streaming-abr-protocols)
6. [Step 5: High-Level End-to-End Architecture](#step-5-high-level-end-to-end-architecture)
7. [Step 6: Global CDN Strategy & Edge Caching](#step-6-global-cdn-strategy--edge-caching)
8. [Step 7: Deep Dive: Resumable Uploads & Viral Video Scaling](#step-7-deep-dive-resumable-uploads--viral-video-scaling)
9. [Interview Summary & Trade-Off Matrix](#interview-summary--trade-off-matrix)

---

## Problem Statement & Scope
Design a global video streaming and sharing platform like **YouTube** or **Netflix**. The system supports uploading large multi-gigabyte video files, transcoding them into multiple resolutions and bitrates, and streaming them smoothly to millions of concurrent viewers across desktop, smart TVs, and erratic mobile networks without buffering.

---

## Step 1: Requirements & Constraints

### Functional Requirements
1. **Upload Video**: Content creators can upload videos (up to 4K resolution and 10 GB size).
2. **Smooth Streaming**: Viewers can stream videos smoothly with instant start time ($< 2\text{ seconds}$) and minimal buffering.
3. **Adaptive Bitrate**: Automatically adjust stream quality (360p, 720p, 1080p, 4K) based on the user's real-time network bandwidth.
4. **Search & Metadata**: Search videos by title, description, and tags; display view counts, likes, and comments.

### Non-Functional Requirements
1. **High Availability**: 99.99% uptime for video playback.
2. **Massive Throughput**: Global CDN distribution capable of serving Petabytes of video data every hour.
3. **Resilience & Fault Tolerance**: Interrupted uploads must be resumable without restarting from byte 0.

---

## Step 2: Capacity Estimation & Scale

### Traffic Math
- **Daily Active Users (DAU)**: 100 Million daily active viewers.
- **Viewing Volume**:
  - Each viewer watches an average of 30 minutes of video per day.
  - Average streaming bitrate: 3 Mbps (HD quality).
  $$\text{Concurrent Streams} = 100\text{M} \times \frac{30 \text{ min}}{1440 \text{ min/day}} \approx 2.08 \text{ Million concurrent streams}$$
- **Outbound Network Bandwidth (Egress)**:
  $$2,080,000 \text{ streams} \times 3 \text{ Mbps} \approx 6.24 \text{ Terabits per second (Tbps)!}$$
  *This staggering egress bandwidth proves that serving video directly from origin web servers is physically impossible; a globally distributed CDN is non-negotiable!*

### Ingestion & Storage Math
- Creators upload **1 Million new videos per day**.
- Average raw video size: 500 MB.
  $$\text{Raw Ingest Storage} = 1\text{M videos} \times 500 \text{ MB} = 500 \text{ TB of raw storage per day}$$
- Each raw video is transcoded into 5 resolutions (360p, 480p, 720p, 1080p, 4K). Transcoded versions add ~1.5x total storage:
  $$\text{Total Daily Storage} \approx 500\text{ TB} + 750\text{ TB} \approx 1.25 \text{ PB per day} \rightarrow \approx 450 \text{ PB per year}$$

---

## Step 3: Video Ingestion & Transcoding Pipeline

Uploading and encoding large video files is computationally intensive. It must be decoupled into asynchronous, distributed worker tasks using a **Directed Acyclic Graph (DAG)** workflow.

```mermaid
flowchart LR
    Client["Creator Browser"] -->|"1. Request Presigned URL"| API["Upload API"]
    API -->|"2. Presigned S3 URL"| Client
    Client -->|"3. Multipart Upload"| S3Raw[("Raw Video Bucket (S3)")]
    S3Raw -->|"4. ObjectCreated Event"| SQS["Transcode Task Queue (SQS)"]
    
    subgraph TranscodingFleet["Distributed Transcoder Fleet (GPU Nodes)"]
        Splitter["Video Chunk Splitter (Chunks of 6 sec)"]
        W1["Worker 1: 360p (H.264 / AV1)"]
        W2["Worker 2: 720p"]
        W3["Worker 3: 1080p"]
        W4["Worker 4: 4K"]
        Merger["HLS / DASH Manifest Packager (.m3u8)"]
    end

    SQS --> Splitter
    Splitter --> W1 & W2 & W3 & W4
    W1 & W2 & W3 & W4 --> Merger
    Merger --> S3Processed[("Processed Bucket (S3)")]
    Merger --> CDN["Global CDN Edge Nodes"]
```

### The Ingestion Steps
1. **Presigned Upload URL**: The creator requests an upload token. The API returns a signed S3 upload URL. The client streams chunks directly to S3 via **Multipart Upload**, bypassing the API server fleet.
2. **Chunking**: When S3 finishes receiving the file, an event triggers worker nodes to divide the video into 6-second atomic chunks (e.g., `chunk_001.ts`, `chunk_002.ts`).
3. **Parallel Transcoding**: Independent GPU workers transcode each chunk into various resolutions (H.264, VP9, AV1 codecs).
4. **Packaging**: A master **HLS manifest (`master.m3u8`)** is created, referencing sub-manifests and individual media chunks.

---

## Step 4: Adaptive Bitrate Streaming (ABR) Protocols

Modern video players do not download a single monolithic `.mp4` file. Instead, they use **Adaptive Bitrate Streaming (ABR)** via **HLS (HTTP Live Streaming)** or **MPEG-DASH**.

```mermaid
flowchart TD
    Player["Video Player (Web / Mobile)"] --> Master["1. Fetch master.m3u8"]
    Master --> SubManifest["2. Parse Available Streams:
    • 360p @ 800 kbps (low.m3u8)
    • 720p @ 2500 kbps (mid.m3u8)
    • 1080p @ 5000 kbps (high.m3u8)"]

    Player -->|"WiFi Fast: Request 1080p chunks"| C1["chunk_001_1080p.ts"]
    Player -->|"Network Slows: Instantly drop to 480p"| C2["chunk_002_480p.ts"]
    Player -->|"Network Recovers: Scale back to 1080p"| C3["chunk_003_1080p.ts"]
```

- Each video chunk represents **4 to 6 seconds** of playback.
- The client player measures real-time network throughput after every chunk download.
- If bandwidth drops (e.g., user walks into an elevator), the player automatically requests the next 6-second chunk in 480p, preventing any visual buffering pauses!

---

## Step 5: High-Level End-to-End Architecture

```mermaid
flowchart TD
    Viewer["Viewer Device"] --> AnycastDNS["Anycast DNS / GeoDNS"]
    AnycastDNS --> EdgeCDN["Nearest CDN Edge PoP"]
    
    subgraph CDNArchitecture["Content Delivery Network"]
        EdgeCDN -->|"Cache Miss"| OriginShield["CDN Origin Shield"]
    end

    OriginShield --> S3Processed[("Processed S3 Bucket")]

    subgraph MetadataTier["Metadata & Discovery (Private VPC)"]
        Viewer --> GW["API Gateway"]
        GW --> VideoSvc["Video Metadata Service"]
        VideoSvc <--> MetaDB[("Metadata DB (Postgres/Aurora)")]
        VideoSvc <--> SearchES[("Video Search (Elasticsearch)")]
        VideoSvc <--> UserCache["User & View Cache (Redis)"]
    end

    subgraph AnalyticsTier["View Count & Telemetry"]
        Viewer --> ViewTracker["View Tracking Service"]
        ViewTracker --> Kafka["Kafka Stream"]
        Kafka --> SparkViewWorker["Flink / Spark Aggregator"]
        SparkViewWorker --> MetaDB
    end
```

---

## Step 6: Global CDN Strategy & Edge Caching

Because video chunks are **immutable** (a 6-second `.ts` segment never changes once encoded), they can be cached with aggressive HTTP caching headers:
- `Cache-Control: public, max-age=31536000, immutable`

```mermaid
flowchart LR
    Edge1["Edge Node (New York)"]
    Edge2["Edge Node (London)"]
    Edge3["Edge Node (Tokyo)"]

    OriginShield["Origin Shield / Mid-Tier Cache (US East)"]
    S3Storage[("S3 Storage Origin")]

    Edge1 & Edge2 & Edge3 --> OriginShield --> S3Storage
```

### The Origin Shield Pattern
When a new viral video is published, thousands of global edge nodes might simultaneously request the first 10 seconds of chunks.
- If all edge nodes reach back to the primary S3 bucket, S3 is subjected to a massive **thundering herd / cache stampede**.
- An **Origin Shield** is an intermediate regional caching proxy sitting between edge PoPs and the S3 bucket. All edge nodes query the Origin Shield, ensuring S3 receives only a single request per video segment.

---

## Step 7: Deep Dive: Resumable Uploads & Viral Video Scaling

### 1. Resumable Uploads over Flaky Cellular Networks
Mobile connections frequently disconnect during a 2 GB video upload.
- **TUS Protocol or AWS S3 Multipart Upload**:
  - The client breaks the video into 5 MB parts.
  - Parts are uploaded independently and tagged with an incremental part number and MD5 checksum.
  - If the upload halts at 60%, the client asks the server: *"Which parts have been acknowledged?"*. The client only re-transmits the remaining 40%.

### 2. Live View Counter Under Extreme Load
Updating a relational database row with `UPDATE videos SET view_count = view_count + 1 WHERE id = 123` on a viral video with 50,000 views/sec locks the row and crashes the database.
- **Solution**:
  1. Stream view events into **Apache Kafka**.
  2. A streaming analytics worker (Apache Flink) aggregates views in memory over a **10-second sliding window**.
  3. Flush the aggregated delta (`+50,000`) into Redis and periodically sync to the primary database in bulk batches.

---

## Interview Summary & Trade-Off Matrix

| Component | Design Choice | Alternative | Justification |
|---|---|---|---|
| **Streaming Protocol** | HLS / MPEG-DASH | Single MP4 file | Allows dynamic bitrate switching, instant playback start, and fine-grained caching |
| **Ingestion Pipeline** | S3 Multipart + Async DAG GPU workers | Synchronous monolithic encoding | Enables parallel chunk processing, fault isolation, and horizontal auto-scaling |
| **Edge Delivery** | Multi-CDN with Origin Shielding | Serving from application servers | Cuts origin egress costs by 95% and provides sub-second video start times globally |
| **Video Search** | Elasticsearch inverted index | SQL `LIKE %query%` | Provides sub-50ms typo tolerance, full-text tokenization, and BM25 relevance scoring |
