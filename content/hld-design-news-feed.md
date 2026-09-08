# Real-World Design: News Feed / Social Timeline (Twitter / Instagram)

## Table of Contents
1. [Problem Statement & Scope](#problem-statement--scope)
2. [Step 1: Requirements & Constraints](#step-1-requirements--constraints)
3. [Step 2: Capacity Estimation & Scale (Text & Media Math)](#step-2-capacity-estimation--scale-text--media-math)
4. [Step 3: API Design (Post Creation & Direct Image Upload)](#step-3-api-design-post-creation--direct-image-upload)
5. [Step 4: The Core Architectural Dilemma: Fan-out on Write vs Fan-out on Read](#step-4-the-core-architectural-dilemma-fan-out-on-write-vs-fan-out-on-read)
6. [Step 5: End-to-End System Architecture](#step-5-end-to-end-system-architecture)
7. [Step 6: Data Models & Timeline Cache Architecture](#step-6-data-models--timeline-cache-architecture)
8. [Step 7: Deep Dive: The Media Ingestion & Progressive Image Pipeline](#step-7-deep-dive-the-media-ingestion--progressive-image-pipeline)
9. [Step 8: Real-World Challenges & Edge Cases](#step-8-real-world-challenges--edge-cases)
10. [Interview Summary & Trade-Off Matrix](#interview-summary--trade-off-matrix)

---

## Problem Statement & Scope

Design a real-time social timeline or news feed service like **Twitter (X)**, **Instagram**, or **Facebook Feed**. Users can publish posts containing **text and high-resolution images**, follow other accounts, and scroll through an aggregated, continuously updated reverse-chronological or ranked feed of posts from followed users, delivered with sub-second latency globally.

---

## Step 1: Requirements & Constraints

### 1. Functional Requirements
1. **Publish Post with Text & Image Uploading**:
   - Users can create a post containing text (up to 500 characters) and attach one or more photos/images (JPEG, PNG, WebP up to 5MB each, up to 4 images per post).
   - Images must be uploaded directly to cloud object storage (S3/GCS) via **pre-signed URLs** to protect API Gateway and backend servers from connection pool starvation.
   - Images are automatically processed and transcoded asynchronously into multiple resolutions (thumbnail, feed view, full high-res) with modern compression (WebP/AVIF) and BlurHash placeholders.
2. **View News Feed with Hydrated Media**:
   - Users can view the latest 20 posts from all accounts they follow, complete with formatted text and optimized, responsive images.
   - Zero Cumulative Layout Shift (CLS) through aspect-ratio-preserved bounding boxes and instant progressive BlurHash rendering.
3. **Follow / Unfollow Graph**:
   - Users can follow and unfollow other accounts, immediately influencing subsequent feed generations.
4. **Cursor-Based Pagination**:
   - Seamless infinite scrolling using timestamp/post_id cursors rather than offset-based queries.

### 2. Non-Functional Requirements
1. **Ultra-Fast Feed Reads**: Feed API latency $p95 < 200\text{ms}$; first photo visible in $< 150\text{ms}$ via global edge CDN caching.
2. **High Media Durability**: 11 nines ($99.999999999\%$) durability for uploaded media in cloud object storage. Zero lost photos.
3. **Eventual Consistency**: New posts and uploaded images should appear in followers' timelines within 2–5 seconds.
4. **Fault Tolerance**: If background image transcoding or recommendation queues experience backpressure, text posts and cached feeds must continue serving uninterrupted.
5. **High Read-to-Write Ratio**: Feeds are heavily read-intensive (~$50:1$ to $100:1$).

---

## Step 2: Capacity Estimation & Scale (Text & Media Math)

### 1. Traffic Math (Text Posts vs Image Uploads)
- **Active Users**: 300 Million Daily Active Users (DAU).
- **Follow Graph**: Each user follows an average of 200 people.
- **Posting Volume**:
  - Average user posts $2\times$ per day $\rightarrow 600 \text{ Million posts/day}$.
  - **Image Attachment Ratio**: $\approx 20\%$ of all posts contain attached images $\rightarrow 120 \text{ Million images uploaded/day}$.
- **QPS Calculations**:
  $$\text{Post Creation QPS} = \frac{600,000,000}{86,400} \approx 7,000 \text{ writes/sec (Peak: } 15,000/\text{s)}$$
  $$\text{Image Upload QPS} = \frac{120,000,000}{86,400} \approx 1,400 \text{ uploads/sec (Peak: } 3,000/\text{s)}$$
  $$\text{Feed Read QPS} = \frac{3,000,000,000}{86,400} \approx 35,000 \text{ reads/sec (Peak: } 70,000/\text{s)}$$

### 2. Storage Sizing (Text vs Images)
- **Text & Post Metadata**:
  - Post ID (8B) + Author ID (8B) + Content (250B) + Media IDs (32B) + Timestamp (8B) $\approx 500\text{ Bytes}$.
  - Daily text metadata storage: $600\text{M} \times 500\text{ B} \approx 300\text{ GB/day} \rightarrow 110\text{ TB/year}$.
- **Raw Image Storage Ingestion**:
  - Average raw uploaded photo: $2 \text{ MB}$.
  $$\text{Raw Image Storage} = 120\text{M} \times 2 \text{ MB} = 240 \text{ TB/day} \rightarrow 87.6 \text{ PB/year}$$
- **Transcoded Optimized Storage (Multi-Resolution WebP/AVIF)**:
  - Transcoder workers generate 3 variants:
    - Thumbnail ($150\text{px}$): $\approx 25\text{ KB}$
    - Feed Card ($640\text{px}$): $\approx 125\text{ KB}$
    - High-Res ($1200\text{px}$): $\approx 200\text{ KB}$
  - Total transcoded storage per image: $\approx 350\text{ KB}$ (a **$82\%$ reduction** compared to raw camera binaries).
  $$\text{Transcoded Storage} = 120\text{M} \times 350 \text{ KB} \approx 42 \text{ TB/day} \rightarrow 15.3 \text{ PB/year}$$
- **Combined Annual Storage**: $\approx 15.5 \text{ PB/year}$ (stored in S3 Standard $\rightarrow$ S3 Infrequent Access after 60 days).

### 3. Bandwidth & Egress Calculations
- **Ingress Bandwidth (Uploads)**:
  $$\text{Ingress} = 120\text{M} \times 2\text{ MB} / 86,400 \approx 2.8\text{ GB/s} \approx 22.4 \text{ Gbps}$$
- **Egress Bandwidth (Feed Reads via CDN)**:
  - 3 Billion feed requests/day with ~20% containing images:
  - Total feed images served: $3\text{B} \times 20\% = 600\text{ Million images viewed/day}$.
  - Average feed image delivered: $150\text{ KB}$ (WebP).
  - Total Egress Volume: $600\text{M} \times 150\text{ KB} = 90 \text{ TB/day} \approx 104 \text{ Gbps}$.
  - With a **$98\%$ Edge CDN Cache Hit Ratio**, origin S3 egress is reduced to only $\approx 2.1\text{ Gbps}$!

### 4. Timeline Cache Sizing (Redis)
- Store the most recent **800 post IDs** per active user in Redis.
- Active users = 300M. Post ID + timestamp score = $16\text{ Bytes}$.
- Memory per user timeline: $800 \times 16\text{ B} \approx 12.8\text{ KB}$.
- Total Redis RAM required:
  $$300\text{M users} \times 12.8\text{ KB} \approx 3.84\text{ TB of RAM}$$
- A cluster of 16 Redis nodes with 256 GB RAM each comfortably holds all active timelines in memory.

---

## Step 3: API Design (Post Creation & Direct Image Upload)

Handling text and image uploads requires decoupling binary ingestion from post creation.

### 1. Step 1: Request Pre-signed S3 Upload URL
```http
POST /api/v1/media/upload-url
Authorization: Bearer <JWT>
Content-Type: application/json

{
  "content_type": "image/jpeg",
  "file_size": 3420100,
  "checksum_sha256": "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"
}

-> 200 OK
{
  "media_id": "m_981240",
  "upload_url": "https://s3.amazonaws.com/newsfeed-raw-uploads/users/u_42/m_981240.jpg?AWSAccessKeyId=AKIAIOSFODNN7EXAMPLE&Signature=vjbyPxybdZaNmGa%2ByT272YEAiv4%3D&Expires=1714590000",
  "expires_in_seconds": 300
}
```

### 2. Step 2: Client Direct Binary Upload to S3
```http
PUT https://s3.amazonaws.com/newsfeed-raw-uploads/users/u_42/m_981240.jpg?...
Content-Type: image/jpeg
Content-Length: 3420100

<binary byte stream>

-> 200 OK (ETag: "6805f2bbfc5244e45e7a7238c9c067e3")
```

### 3. Step 3: Publish Post with Text and Media IDs
```http
POST /api/v1/posts
Authorization: Bearer <JWT>
Content-Type: application/json

{
  "content": "Excited to launch our distributed cache pipeline! Check out the topology diagram below #systems #scale",
  "media_ids": ["m_981240"]
}

-> 201 Created
{
  "post_id": "p_772109",
  "author_id": "u_42",
  "content": "Excited to launch our distributed cache pipeline! Check out the topology diagram below #systems #scale",
  "media": [
    {
      "media_id": "m_981240",
      "status": "PROCESSING",
      "preview_url": "https://cdn.example.com/media/u_42/m_981240_feed.webp",
      "aspect_ratio": 1.5,
      "blurhash": "L6PZfSi_.AyE_3t7t7R**0o#DgR4"
    }
  ],
  "created_at": 1714589200
}
```

### 4. Step 4: Fetch Feed with Hydrated Media
```http
GET /api/v1/feed?cursor=p_772109&limit=20
Authorization: Bearer <JWT>

-> 200 OK
{
  "posts": [
    {
      "post_id": "p_772109",
      "author": {
        "user_id": "u_42",
        "name": "Alex Rivera",
        "handle": "alex_architect",
        "avatar_url": "https://cdn.example.com/avatars/u_42.webp"
      },
      "content": "Excited to launch our distributed cache pipeline!...",
      "media": [
        {
          "media_id": "m_981240",
          "urls": {
            "thumbnail": "https://cdn.example.com/media/m_981240_thumb.webp",
            "feed": "https://cdn.example.com/media/m_981240_feed.webp",
            "full": "https://cdn.example.com/media/m_981240_full.webp"
          },
          "width": 1200,
          "height": 800,
          "blurhash": "L6PZfSi_.AyE_3t7t7R**0o#DgR4"
        }
      ],
      "likes_count": 142,
      "created_at": 1714589200
    }
  ],
  "next_cursor": "p_772050",
  "has_more": true
}
```

---

## Step 4: The Core Architectural Dilemma: Fan-out on Write vs Fan-out on Read

```mermaid
flowchart TD
    subgraph PullModel["1. Pull Model (Fan-out on Read)"]
        ClientR["User loads feed"] --> SvcR["Feed Service"]
        SvcR --> Follows["Fetch who user follows (200 IDs)"]
        Follows --> PostDB["Query Post DB for top posts of 200 users"]
        PostDB --> Merge["Merge, sort & return top 20"]
    end

    subgraph PushModel["2. Push Model (Fan-out on Write)"]
        Author["User posts (Text + Image)"] --> PostSvc["Post Service"]
        PostSvc --> FanoutSvc["Fan-out Service"]
        FanoutSvc --> FollowerList["Fetch all 200 followers"]
        FollowerList --> TimelineCache["Write Post ID into 200 follower Redis caches"]
    end
```

### Deep Trade-off Comparison

| Dimension | Pull Model (Fan-out on Read) | Push Model (Fan-out on Write) |
|---|---|---|
| **Write Cost** | **$O(1)$**: Post metadata is simply saved to database once. | **$O(N)$**: If author has $N$ followers, requires $N$ cache writes. |
| **Read Cost** | **$O(K \log K)$**: Query 200 users' posts, merge-sort in memory. Very slow ($> 500\text{ms}$). | **$O(1)$**: Read directly from pre-computed user timeline cache ($< 10\text{ms}$). |
| **Celebrity Problem (The Justin Bieber problem)** | **No issue**: A post by an account with 50M followers causes only 1 DB write. | **Catastrophic Failure**: 1 tweet causes 50,000,000 write operations, crashing message queues. |
| **Inactive User Waste** | **Zero Waste**: Feeds are computed only when active users open the app. | **High Waste**: Spends resources updating timelines of users who haven't logged in for 6 months. |

### The Winning Solution: The Hybrid Fan-Out Architecture
Real-world systems (Twitter, Instagram, LinkedIn) use a **hybrid approach**:
1. **Normal Users ($< 10,000$ followers)**: Use **Fan-out on Write (Push)**. When a normal user posts, push their post ID into their followers' Redis timeline caches.
2. **Celebrities / High-Follower Accounts ($> 10,000$ followers)**: Use **Fan-out on Read (Pull)**. Do NOT fan out their posts to millions of caches. Instead, keep a small cache of the celebrity's recent posts.
3. **At Read Time**: The feed service reads the user's pre-computed timeline cache from Redis, pulls the latest posts of any followed celebrities, and merges them in memory.

---

## Step 5: End-to-End System Architecture

```mermaid
flowchart TD
    Client["Client App (Mobile / Web)"]
    CDN["Global CDN (CloudFront / Cloudflare)"]
    LB["Load Balancer"]
    GW["API Gateway"]

    subgraph MediaPipeline["1. Media Upload & Transcoding Pipeline"]
        MediaSvc["Media Metadata Service"]
        S3Raw[("S3 Raw Ingest Bucket")]
        SQS["SQS Transcode Queue"]
        Transcoder["GPU Transcoder Fleet"]
        S3Public[("S3 Public Media Bucket")]
    end

    subgraph WritePath["2. Write Path (Publish Text + Media)"]
        GW --> PostSvc["Post Service"]
        PostSvc --> PostDB[("Post & Media DB (Postgres/Cassandra)")]
        PostSvc --> Kafka["Kafka (Post Event Stream)"]
        Kafka --> FanoutWorker["Fan-out Workers"]
        FanoutWorker --> FollowGraph[("Follow Graph (Neo4j / Redis Sets)")]
        FanoutWorker --> TimelineCache[("Timeline Cache (Redis Sorted Sets)")]
    end

    subgraph ReadPath["3. Read Path (Load Feed)"]
        GW --> FeedSvc["Feed Service"]
        FeedSvc <--> TimelineCache
        FeedSvc <--> CelebCache["Celebrity Recent Posts Cache"]
        FeedSvc --> PostHydrator["Post Hydration Service"]
        PostHydrator <--> PostContentCache["Post & Media Cache (Memcached/Redis)"]
    end

    Client -->|1. Request Pre-signed URL| GW
    GW --> MediaSvc
    Client -->|2. Direct Binary PUT| S3Raw
    S3Raw -->|3. ObjectCreated Event| SQS
    SQS --> Transcoder
    Transcoder -->|4. Store WebP variants + BlurHash| S3Public
    S3Public --> CDN

    Client -->|5. Publish Post with media_ids| LB
    LB --> GW

    Client -->|6. Fetch Feed| LB
    Client -->|7. Load Images via Edge| CDN
```

### End-to-End Post Publishing with Image Walkthrough
1. User types post text and selects an image.
2. Client calls `POST /api/v1/media/upload-url` to obtain a temporary pre-signed S3 URL.
3. Client streams binary image bytes directly to **S3 Raw Ingest Bucket**. No application server memory is consumed.
4. S3 emits an `ObjectCreated` event to **SQS**.
5. **Transcoder Workers** pull the job, downsample the image to 3 standardized resolutions ($150\text{px}$, $640\text{px}$, $1200\text{px}$), compress to WebP/AVIF, extract dimensions ($w \times h$), compute BlurHash string, and write to **S3 Public Bucket**.
6. Client calls `POST /api/v1/posts` with text and `media_id`.
7. Post Service records the post in **Post DB** and emits a message to **Kafka**.
8. **Fan-out Workers** consume the event, query followers, and push the `post_id` into all active followers' **Redis Sorted Sets (`ZSET`)**.

---

## Step 6: Data Models & Timeline Cache Architecture

### Database Schema (Relational / NoSQL)

```sql
-- Posts Table
CREATE TABLE posts (
    post_id BIGINT PRIMARY KEY,
    author_id BIGINT NOT NULL,
    content VARCHAR(500),
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);
CREATE INDEX idx_author_created ON posts(author_id, created_at DESC);

-- Media Attachments Table
CREATE TABLE media_attachments (
    media_id VARCHAR(64) PRIMARY KEY,
    post_id BIGINT REFERENCES posts(post_id),
    author_id BIGINT NOT NULL,
    url_thumbnail VARCHAR(512),
    url_feed VARCHAR(512),
    url_full VARCHAR(512),
    width INT NOT NULL,
    height INT NOT NULL,
    aspect_ratio NUMERIC(4, 2),
    blurhash VARCHAR(64),
    status VARCHAR(20) DEFAULT 'READY', -- 'UPLOADING', 'PROCESSING', 'READY', 'FAILED'
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);
CREATE INDEX idx_media_post ON media_attachments(post_id);

-- Follow Graph Table
CREATE TABLE follows (
    follower_id BIGINT NOT NULL,
    followee_id BIGINT NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    PRIMARY KEY (follower_id, followee_id)
);
```

### Redis Timeline Data Structure
Each user's timeline is stored as a **Redis Sorted Set (`ZSET`)**:
- **Key**: `timeline:{user_id}`
- **Member**: `{post_id}`
- **Score**: Unix timestamp (milliseconds)

```bash
# Add post to follower's timeline
ZADD timeline:user_102 1714589200000 "p_772109"

# Keep only the newest 800 items (trim older posts)
ZREMRANGEBYRANK timeline:user_102 0 -801

# Fetch newest 20 posts for feed rendering (pagination via score)
ZREVRANGEBYSCORE timeline:user_102 1714589200000 -inf WITHSCORES LIMIT 0 20
```

---

## Step 7: Deep Dive: The Media Ingestion & Progressive Image Pipeline

### 1. Why Direct-to-Storage Upload is Mandatory
Streaming multi-megabyte image binaries through API Gateway nodes or application servers causes catastrophic failures:
- **Socket & Worker Thread Starvation**: An image upload over a cellular 3G/4G link takes 2–6 seconds. If 10,000 users upload photos concurrently, 10,000 backend threads/connection pools remain blocked, starving the API gateway of connections.
- **Garbage Collection Pressure**: Buffering large byte streams in application memory triggers frequent stop-the-world GC pauses.
- **Solution**: Decouple metadata from media binaries. The backend issues a cryptographically signed S3 URL, and the mobile client streams bytes directly to S3.

### 2. Eliminating Cumulative Layout Shift (CLS)
In mobile and web news feeds, images loading asynchronously must never push text or other posts down as they finish downloading:
1. **Aspect Ratio Preservation**: During upload, the server extracts image dimensions (e.g., $1200 \times 800 \rightarrow 1.5$ ratio). The client renders an empty placeholder box with CSS `aspect-ratio: 1200 / 800` before the image finishes downloading.
2. **BlurHash / LQIP (Low Quality Image Placeholder)**: The transcoder worker generates an ultra-compact 30-character hash (e.g. `L6PZfSi_.AyE_3t7t7R**0o#DgR4`) representing the color gradient of the image. The frontend renders this instantly on HTML Canvas ($< 1\text{ms}$), then smoothly fades in the full WebP image once cached by the browser.

### 3. Edge Caching & Cache Invalidation
- All transcoded images are named using immutable content-addressable hashes: `/media/{user_id}/{media_id}_640w.webp`.
- CDN Edge servers (CloudFront/Cloudflare) serve these assets with:
  `Cache-Control: public, max-age=31536000, immutable`
- Because URLs are immutable, edge servers never need to revalidate with origin S3, achieving a **$98\%+$ edge cache hit ratio**.

---

## Step 8: Real-World Challenges & Edge Cases

1. **Inactive User Policy**:
   Millions of accounts are abandoned or inactive for months. Fan-out workers check `last_active_timestamp`:
   - If an account has not been active in the last 14 days, **skip fan-out**.
   - When that user opens the app again, lazily rebuild their timeline from scratch on the fly.

2. **Failed Image Uploads & Ghost Posts**:
   If a user requests a pre-signed URL, uploads an image, but drops network connection before calling `POST /api/v1/posts`, orphan images remain in S3.
   - **S3 Lifecycle Rules**: Automatically delete objects in the `raw-uploads` bucket older than 24 hours if no corresponding post is registered in the database.

3. **Algorithmic Feeds vs Reverse-Chronological**:
   Real platforms score posts using ML recommendation models:
   $$\text{Score} = w_1 \cdot \text{Recency} + w_2 \cdot \text{Affinity(Author, User)} + w_3 \cdot \text{Engagement(Likes, Comments)} - w_4 \cdot \text{SpamRisk}$$
   - **Two-tier ranking pipeline**:
     1. **Retrieval Tier**: Fetch candidate top 500 recent posts from Redis in $< 20\text{ms}$.
     2. **Ranking Tier**: Lightweight ML scoring model re-ranks the 500 candidates down to the top 20 personalized posts in $< 50\text{ms}$.

---

## Interview Summary & Trade-Off Matrix

| Component | Design Choice | Alternative | Justification |
|---|---|---|---|
| **Image Upload** | Direct-to-S3 Pre-signed URL | Stream through API Gateway | Prevents thread starvation and memory leaks on application servers |
| **Media Transcoding** | Event-Driven Async SQS Fleet | Synchronous conversion | Keeps post publishing response fast ($< 100\text{ms}$) while decoupling compute-heavy image resizing |
| **Fan-out Architecture** | Hybrid Push/Pull | Pure Push or Pure Pull | Best of both worlds: $O(1)$ reads for 99% of posts while eliminating the celebrity write stampede |
| **Timeline Cache** | Redis Sorted Sets (`ZSET`) | Relational DB SQL JOIN | Sub-millisecond range queries and effortless cursor pagination on timestamps |
| **Media Delivery** | S3 + CloudFront Edge CDN | Direct origin streaming | $98\%+$ edge cache hit ratio; origin S3 never receives read traffic spikes |
