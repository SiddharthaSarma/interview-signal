# Real-World Design: Photo Sharing & Feed Platform (Instagram / Pinterest)

## Table of Contents
1. [Problem Statement & Scope](#problem-statement--scope)
2. [Step 1: Requirements & Constraints](#step-1-requirements--constraints)
3. [Step 2: Capacity Estimation & Scale](#step-2-capacity-estimation--scale)
4. [Step 3: High-Level Architecture & End-to-End Flow](#step-3-high-level-architecture--end-to-end-flow)
5. [Step 4: Deep Dive: The Media Ingestion & Transcoding Pipeline](#step-4-deep-dive-the-media-ingestion--transcoding-pipeline)
6. [Step 5: Storage Architecture & The Haystack Needle Pattern](#step-5-storage-architecture--the-haystack-needle-pattern)
7. [Step 6: Photo Feed Generation & Redis Timeline Caching](#step-6-photo-feed-generation--redis-timeline-caching)
8. [Step 7: Client-Side Performance & Progressive Rendering](#step-7-client-side-performance--progressive-rendering)
9. [Interview Summary & Trade-Off Matrix](#interview-summary--trade-off-matrix)

---

## Problem Statement & Scope

Design a large-scale photo-sharing and social feed platform like **Instagram** or **Pinterest**. Users can upload high-resolution photos, apply tags and captions, follow other accounts, and scroll through an endless, responsive photo feed delivered with sub-second latency across global mobile devices.

---

## Step 1: Requirements & Constraints

### 1. Functional Requirements
1. **Photo Upload**: Users can upload high-resolution images from mobile or web devices with captions and hashtags.
2. **Photo Feed**: Users can browse an infinite scrolling feed of photos posted by followed users.
3. **Likes & Comments**: Users can like and comment on photos in real time.
4. **User Profile**: Users can view their own grid of uploaded photos and others' profiles.
5. **Search & Discovery**: Search photos by hashtag, username, or explore popular trending content.

### 2. Non-Functional Requirements
- **Low-Latency Reads**: Feed generation and first image render must occur in $< 200\text{ms}$ globally.
- **High Availability**: $99.99\%$ uptime. Photo feed must remain available even if recommendation clusters or transcoding workers lag.
- **Extreme Durability**: Uploaded media must achieve $99.999999999\%$ (11 nines) durability—zero media loss.
- **Reliable Mobile Ingestion**: Smooth photo uploads even on unstable, lossy $3\text{G}/4\text{G}$ mobile connections.

---

## Step 2: Capacity Estimation & Scale

### User & Traffic Scale
- **Daily Active Users (DAU)**: $500 \text{ Million}$
- **New Photos Uploaded**: $100 \text{ Million photos/day}$
- **Average Feed Reads**: Each user views $20 \text{ photos/day} \rightarrow 10 \text{ Billion photo views/day}$
- **Read-to-Write Ratio**: $100:1$ (Heavily read-intensive)

### QPS Estimations
- **Upload QPS**:
  $$\text{Upload QPS} = \frac{100,000,000 \text{ photos}}{86,400 \text{ s}} \approx 1,160 \text{ uploads/sec (Peak: } 2,500/\text{s)}$$
- **Read QPS (Photo Views)**:
  $$\text{Read QPS} = \frac{10,000,000,000 \text{ views}}{86,400 \text{ s}} \approx 116,000 \text{ views/sec (Peak: } 250,000/\text{s)}$$

### Storage Calculations
- Raw camera photo average size: $2 \text{ MB}$
- Daily raw ingestion:
  $$\text{Raw Ingestion} = 100\text{M} \times 2 \text{ MB} = 200 \text{ TB/day} \rightarrow 73 \text{ PB/year}$$
- Transcoded output: Transcoder workers generate 3 WebP/AVIF versions (Thumbnail $150\text{px}$, Feed $640\text{px}$, Full $1080\text{px}$), averaging $300 \text{ KB}$ total per photo.
  $$\text{Transcoded Storage} = 100\text{M} \times 300 \text{ KB} = 30 \text{ TB/day} \rightarrow 11 \text{ PB/year}$$

---

## Step 3: High-Level Architecture & End-to-End Flow

```mermaid
flowchart TD
    Client["Mobile Client / Browser"]
    CDN["Global CDN Edge (CloudFront/Fastly)"]
    GW["API Gateway / Envoy"]
    
    subgraph Ingestion["1. Media Ingestion Pipeline"]
        MediaSvc["Media Metadata Service"]
        RawS3[("S3 Raw Bucket")]
        SQS["SQS Transcoding Queue"]
        Transcoder["GPU Transcoder Fleet"]
        PublicS3[("S3 Public Media Bucket")]
    end

    subgraph CoreFeed["2. Feed & Post Services"]
        PostSvc["Post Metadata Service"]
        PostDB[("Post DB (PostgreSQL/Cassandra)")]
        FanoutWorker["Fan-out Workers"]
        TimelineCache[("Redis Timeline ZSETs")]
        FeedSvc["Feed Aggregation Service"]
    end

    Client -->|1. Get Pre-signed URL| GW
    GW --> MediaSvc
    Client -->|2. Direct Binary PUT| RawS3
    RawS3 -->|3. ObjectCreated Event| SQS
    SQS --> Transcoder
    Transcoder -->|4. WebP + BlurHash| PublicS3
    PublicS3 --> CDN

    Client -->|5. Publish Post| GW
    GW --> PostSvc
    PostSvc --> PostDB
    PostSvc --> FanoutWorker
    FanoutWorker --> TimelineCache

    Client -->|6. Fetch Feed| GW
    GW --> FeedSvc
    FeedSvc <--> TimelineCache
    FeedSvc <--> PostDB
    Client -->|7. Load Images| CDN
```

---

## Step 4: Deep Dive: The Media Ingestion & Transcoding Pipeline

### 1. Direct-to-Storage Pre-signed Uploads
Streaming multi-megabyte media binaries through API Gateway nodes ties up application sockets, causing thread starvation and memory leaks.
Instead, we decouple metadata from binary data:
1. Client requests an upload token: `POST /api/v1/media/presigned-url` with `{ mimeType: "image/jpeg", size: 3400120 }`.
2. Gateway verifies authentication and generates an Amazon S3 pre-signed `PUT` URL with a short expiration ($5\text{ minutes}$).
3. Client streams raw image bytes directly to the S3 Raw Ingest bucket.

### 2. Asynchronous Transcoding & Image Processing Fleet
Once S3 confirms the binary upload, an `s3:ObjectCreated` notification is dispatched to an AWS SQS queue:
- **Transcoder Fleet (Auto-scaled Docker / GPU instances)**:
  - **Downscaling**: Generates 3 standardized dimensions ($150\text{px}, 640\text{px}, 1080\text{px}$).
  - **Modern Codec Compression**: Converts images to **WebP** and **AVIF**, slashing bandwidth by up to $70\%$ compared to standard JPEG.
  - **BlurHash Calculation**: Generates an ultra-compact 30-character hash representing the image's blurred color profile.
  - **Content Moderation & Safety**: Runs ML-based NSFW and copyright classifiers before the asset is approved for public serving.
- Once finished, resized assets are saved to the public S3 bucket and marked as `READY` in the media database.

---

## Step 5: Storage Architecture & The Haystack Needle Pattern

### The Small-Files Problem in File Systems
Traditional file systems (POSIX, ext4) store metadata in **inodes**. Serving billions of small photos ($100\text{KB} - 400\text{KB}$) requires reading the disk inode first, then reading the file content—requiring **2 disk seeks per photo**. At scale, disk I/O bottlenecks crash storage nodes.

### The Facebook Haystack Solution
To solve this, photos are stored using the **Haystack Needle Pattern**:
- Multiple individual photos ("needles") are packed sequentially into a single giant multi-gigabyte volume file (e.g. $100\text{ GB}$).
- **In-Memory Directory Index**: A small in-memory index maps `photo_id` to `(volume_id, offset, length)`.
- When reading a photo, the storage server looks up the memory map and performs **exactly 1 sequential disk seek** to read the exact byte slice!

```
Volume File: [ Needle 1 (Photo A) | Needle 2 (Photo B) | Needle 3 (Photo C) ... ]
Memory Map:  photo_id 4021 -> Offset: 14,208,400 | Length: 284,500 bytes
```

---

## Step 6: Photo Feed Generation & Redis Timeline Caching

### Hybrid Fan-out Pattern
- **Standard Users ($< 25,000$ followers)**: **Fan-out on Write**. When an artist or regular user posts, workers push the new `post_id` into all active followers' Redis Sorted Sets (`timeline:{user_id}`).
- **Celebrities & Influencers ($> 25,000$ followers)**: **Fan-out on Read**. Celebrity posts are NOT pushed into millions of timelines. Instead, when a user requests their feed, the feed service pulls recent posts from followed celebrities and merges them into the timeline in memory.

### Timeline Data Structure in Redis
```bash
# Store timeline posts sorted by epoch timestamp
ZADD timeline:user_4521 1714589200000 "post_98124"

# Pagination: fetch 20 newest photos before a given timestamp
ZREVRANGEBYSCORE timeline:user_4521 1714589200000 -inf WITHSCORES LIMIT 0 20
```

---

## Step 7: Client-Side Performance & Progressive Rendering

1. **Aspect Ratio Preservation**: The backend returns exact image dimensions (`width: 1080, height: 1350`). The mobile/web client sets CSS `aspect-ratio: 1080 / 1350` to guarantee **zero Cumulative Layout Shift (CLS)**.
2. **BlurHash Instant Display**: Before any image bytes download, the client decodes the 30-byte BlurHash onto a local HTML `<canvas>` in $< 1\text{ms}$.
3. **Responsive `<picture>` with `srcset`**: The client requests the exact image variant matching the device's DPR (device pixel ratio) and screen width, saving gigabytes of mobile data.

---

## Interview Summary & Trade-Off Matrix

| Component | Selected Strategy | Alternative | Key Trade-off / Justification |
|---|---|---|---|
| **Media Upload** | Direct-to-S3 Pre-signed PUT | Streaming through API Gateway | Eliminates thread and memory starvation on backend API servers |
| **Transcoding** | Event-Driven Async SQS Fleet | Synchronous on-the-fly conversion | Guarantees fast upload responses; shields client from transcoding delay |
| **Media Format** | WebP / AVIF with Fallback | Standard JPEG | Reduces CDN egress bandwidth by $60-75\%$ |
| **Photo Storage** | Haystack / Object Storage + Memory Map | Individual files on POSIX disk | Eliminates double-disk inode seeks; supports petabyte scale |
| **Feed Delivery** | Edge CDN with `immutable` caching | Direct origin streaming | $98\%+$ edge cache hit ratio; origin S3 never receives read traffic spikes |
