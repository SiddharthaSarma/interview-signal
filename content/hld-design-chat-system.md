# Real-World Design: Chat & Messaging System (WhatsApp / Slack)

## Table of Contents
1. [Problem Statement & Scope](#problem-statement--scope)
2. [Step 1: Requirements & Constraints](#step-1-requirements--constraints)
3. [Step 2: Capacity Estimation & Scale](#step-2-capacity-estimation--scale)
4. [Step 3: Communication Protocol: WebSockets vs Long Polling](#step-3-communication-protocol-websockets-vs-long-polling)
5. [Step 4: End-to-End High-Level Architecture](#step-4-end-to-end-high-level-architecture)
6. [Step 5: Message Ordering & Delivery Guarantees](#step-5-message-ordering--delivery-guarantees)
7. [Step 6: Data Models & Storage Tier](#step-6-data-models--storage-tier)
8. [Step 7: Deep Dive: Online Presence & Offline Push Notifications](#step-7-deep-dive-online-presence--offline-push-notifications)
9. [Interview Summary & Trade-Off Matrix](#interview-summary--trade-off-matrix)

---

## Problem Statement & Scope
Design a real-time messaging system like **WhatsApp**, **Telegram**, or **Slack**. The system must support instant 1:1 direct messaging, group chats, online presence (active/idle status), delivery/read receipts, and media message sharing with minimal battery consumption on mobile devices.

---

## Step 1: Requirements & Constraints

### Functional Requirements
1. **1:1 Chat**: Real-time bidirectional text messaging between two users.
2. **Group Chat**: Messaging in groups of up to 500 members.
3. **Delivery & Read Receipts**: Sent ($\checkmark$), Delivered ($\checkmark\checkmark$), and Read ($\color{blue}\checkmark\checkmark$).
4. **Online Presence**: Display whether friends are currently online or last seen timestamp.
5. **Offline Storage & Push**: Deliver messages when an offline recipient reconnects; trigger mobile push notifications (APNs/FCM) when offline.

### Non-Functional Requirements
1. **Low Latency**: Message delivery latency $< 100\text{ms}$ over decent networks.
2. **Strict In-Chat Ordering**: Messages within the same conversation must appear in exact sequential order across all devices.
3. **Zero Message Loss**: Messages must never be dropped once acknowledged by the server.
4. **End-to-End Security**: TLS in transit; optionally support End-to-End Encryption (E2EE).

---

## Step 2: Capacity Estimation & Scale

### Traffic & Concurrency
- **Daily Active Users (DAU)**: 500 Million users.
- **Concurrent Connected Users (Peak)**: 50 Million simultaneous persistent connections.
- **Message Volume**:
  - Average user sends 40 messages per day $\rightarrow 20 \text{ Billion messages/day}$.
  $$\text{Message QPS} = \frac{20,000,000,000}{86,400} \approx 230,000 \text{ msgs/sec (Peak: } 500,000/\text{s)}$$

### Bandwidth & Storage Math
- Message payload: Text (100B) + Metadata (IDs, timestamp, status) (100B) $\approx 200 \text{ Bytes}$.
- Daily storage:
  $$20 \text{ Billion} \times 200 \text{ Bytes} \approx 4 \text{ TB/day} \rightarrow 1.46 \text{ PB/year}$$
- Connection Memory at Edge:
  - 50 Million concurrent WebSocket connections.
  - Each connection requires ~10 KB of kernel TCP socket memory:
  $$50\text{M} \times 10 \text{ KB} \approx 500 \text{ GB of RAM across the gateway fleet}$$
  - 50 gateway servers with 16 GB RAM each can easily maintain all 50M connections!

---

## Step 3: Communication Protocol: WebSockets vs Long Polling

```mermaid
flowchart TD
    subgraph Polling["HTTP Long Polling (Legacy)"]
        C1["Client"] -->|"Periodic HTTP requests"| S1["Server"]
        S1 -->|"Heavy HTTP headers (800B overhead)"| C1
    end

    subgraph WS["WebSockets (Industry Standard)"]
        C2["Client"] -->|"Single HTTP Upgrade Handshake"| S2["Server"]
        C2 <-->|"Persistent, Full-Duplex, 2-byte frame overhead"| S2
    end
```

- **HTTP Request-Response**: Inefficient for chat; cannot push data from server to client without the client requesting first.
- **HTTP Long-Polling**: Client opens a request; server holds it until a message arrives. Inefficient because timeouts cause constant reconnects, re-transmitting HTTP headers.
- **WebSockets (Winner)**:
  - Persistent, bidirectional, full-duplex TCP connection established via an initial HTTP `101 Switching Protocols` handshake.
  - Minimal frame overhead (2 bytes vs 800+ bytes for HTTP headers).
  - Perfect for high-frequency, bidirectional chat and typing indicators.

---

## Step 4: End-to-End High-Level Architecture

```mermaid
flowchart TD
    UserA["User A (Sender)"] -- "WebSocket" --> GW_A["Chat Gateway Pod A"]
    UserB["User B (Online Recipient)"] -- "WebSocket" --> GW_B["Chat Gateway Pod B"]
    UserC["User C (Offline Recipient)"]

    subgraph GatewayTier["Chat Gateway Cluster (Stateless WebSocket Nodes)"]
        GW_A
        GW_B
    end

    subgraph RoutingTier["Session Registry & Broker"]
        RedisCluster["Session Registry (Redis Cluster)<br/>User -> Gateway Pod IP"]
        Kafka["Kafka Message Broker<br/>(Partition Key = Conversation_ID)"]
    end

    subgraph BackendTier["Internal Services"]
        MsgSvc["Message Service"]
        PresenceSvc["Presence Service"]
        PushSvc["Push Notification Service (APNs / FCM)"]
        MsgDB[("Message Store (Cassandra / ScyllaDB)")]
    end

    GW_A --> MsgSvc
    MsgSvc --> Kafka
    Kafka --> MsgDB
    MsgSvc <--> RedisCluster

    MsgSvc -->|"User B is on Pod B"| GW_B
    GW_B -- "Push over WebSocket" --> UserB

    MsgSvc -->|"User C is offline"| PushSvc
    PushSvc -->|"Push Alert"| UserC
```

### The Delivery Path Walkthrough
1. **User A** sends a message intended for **User B** over an active WebSocket connection to **Chat Gateway Pod A**.
2. **Gateway Pod A** assigns a server-side monotonically increasing sequence ID, sends an ACK back to User A (status: *Sent*), and forwards the payload to **Message Service**.
3. **Message Service** pushes the message to **Kafka** for persistent storage into **Cassandra**.
4. **Message Service** checks **Session Registry (Redis)** to locate User B's active connection:
   - **Case 1: User B is Online**: Redis indicates User B is connected to **Gateway Pod B**. Message Service routes the payload to Pod B, which immediately pushes it down the WebSocket to User B. User B sends a delivery ACK back (status: *Delivered*).
   - **Case 2: User B is Offline**: Redis shows no active connection. The system invokes **Push Notification Service** (Apple APNs / Google FCM) to wake the device.

---

## Step 5: Message Ordering & Delivery Guarantees

### 1. The Clock Drift Problem
Relying on client device timestamps causes messages to appear out of order because device clocks drift by seconds or minutes.
- **Solution**: The server assigns a **strictly increasing 64-bit sequence ID** (e.g., Twitter Snowflake or per-conversation monotonic counter) when the message enters the gateway.
- Client applications render messages sorted by `(conversation_id, sequence_id)`.

### 2. Delivery Semantics: At-Least-Once + Client Deduplication
In real-world cellular connections, a client may send a message, but the server's ACK packet is lost due to an elevator ride or subway tunnel. The client retries sending the message.
- To prevent duplicate messages:
  1. Client generates a unique UUID `client_message_id`.
  2. Server stores `(conversation_id, client_message_id)` in an idempotency cache.
  3. If a retried request arrives with the same `client_message_id`, the server recognizes it as a duplicate, ignores the write, and simply returns a success ACK.

---

## Step 6: Data Models & Storage Tier

### Why Apache Cassandra / ScyllaDB for Chat?
1. **Huge Append-Only Write Volume**: Chat messages are rarely modified; they are written once and read sequentially by conversation.
2. **LSM-Tree Storage Engine**: Cassandra converts random writes into sequential disk writes in memory (Memtable) and flushes to SSTables, making writes lightning fast.
3. **Partitioning by Conversation**: All messages in a chat are stored together on disk ordered by `sequence_id`.

```sql
-- Cassandra Schema
CREATE TABLE messages (
    conversation_id UUID,
    sequence_id BIGINT,
    message_id UUID,
    sender_id UUID,
    content TEXT,
    media_url TEXT,
    created_at TIMESTAMP,
    PRIMARY KEY ((conversation_id), sequence_id)
) WITH CLUSTERING ORDER BY (sequence_id DESC);
```
- **Partition Key**: `conversation_id` (distributes conversations evenly across cluster nodes).
- **Clustering Key**: `sequence_id DESC` (allows fetching the latest 50 messages in a chat with a single sequential disk seek!).

---

## Step 7: Deep Dive: Online Presence & Offline Push Notifications

```mermaid
sequenceDiagram
    autonumber
    actor Client
    participant GW as Chat Gateway
    participant Redis as Presence Redis (TTL Heartbeat)
    participant PubSub as Redis Pub/Sub

    Client->>GW: WebSocket Heartbeat (Ping every 15s)
    GW->>Redis: SET presence:user_123 "ONLINE" EX 30
    Note over Redis: Key auto-expires after 30s if no heartbeat arrives
    
    alt User goes offline (airplane mode or crash)
        Note over Redis: 30s TTL expires!
        Redis->>PubSub: Key expired event: user_123 is OFFLINE
        PubSub->>GW: Broadcast user_123 status to friends
    end
```

### 1. Presence Heartbeats
- Every mobile client sends a lightweight ping packet every 15 seconds.
- Gateway refreshes a Redis key: `SET presence:{user_id} "ONLINE" EX 30`.
- If the app terminates abruptly, the Redis TTL expires after 30 seconds, automatically transitioning the user's status to "Offline" or "Last seen at ...".

### 2. Group Chat Fan-Out (Small vs Large Groups)
- **Small Groups ($< 100$ members)**: When a message is sent to a group, the gateway reads member IDs from memory and copies the message to each member's queue.
- **Large Broadcast Channels ($> 10,000$ members)**: Do not copy messages 10,000 times. Instead, write the message to a single shared channel topic in Kafka. Members pull the message stream dynamically when they view the channel.

---

## Interview Summary & Trade-Off Matrix

| Component | Selected Strategy | Alternative | Justification |
|---|---|---|---|
| **Client Connection** | WebSockets | Long Polling | Persistent 2-way communication, 2-byte frame overhead, minimal battery drain |
| **Message Store** | Apache Cassandra / ScyllaDB | Relational SQL (Postgres) | Linear horizontal scale, append-only high write throughput, fast sequential reads |
| **Ordering Mechanism** | Per-conversation sequence IDs | Client timestamps | Prevents clock skew anomalies from corrupting message chronology |
| **Connection Tracking** | Redis Session Registry | Central ZooKeeper | Microsecond lookups mapping 50M users to specific gateway pod IP addresses |
