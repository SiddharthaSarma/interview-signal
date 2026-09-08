# Real-World Design: Ride-Sharing Service (Uber / Lyft)

## Table of Contents
1. [Problem Statement & Scope](#problem-statement--scope)
2. [Step 1: Requirements & Constraints](#step-1-requirements--constraints)
3. [Step 2: Capacity Estimation & Scale](#step-2-capacity-estimation--scale)
4. [Step 3: Geospatial Indexing: Geohash vs QuadTree vs Google S2](#step-3-geospatial-indexing-geohash-vs-quadtree-vs-google-s2)
5. [Step 4: End-to-End System Architecture](#step-4-end-to-end-system-architecture)
6. [Step 5: Driver Location Ingestion Pipeline](#step-5-driver-location-ingestion-pipeline)
7. [Step 6: Driver-Rider Matching Engine & Trip State Machine](#step-6-driver-rider-matching-engine--trip-state-machine)
8. [Step 7: Deep Dive: Surge Pricing & ETA Computation](#step-7-deep-dive-surge-pricing--eta-computation)
9. [Interview Summary & Trade-Off Matrix](#interview-summary--trade-off-matrix)

---

## Problem Statement & Scope
Design a location-based, real-time ride-hailing system like **Uber** or **Lyft**. The system coordinates millions of moving drivers and riders, continuously ingests real-time GPS locations, matches riders to nearby available drivers in $< 1\text{ second}$, calculates dynamic surge pricing, and tracks trips to completion.

---

## Step 1: Requirements & Constraints

### Functional Requirements
1. **Real-Time Driver Tracking**: Drivers broadcast their current latitude and longitude every 4 seconds.
2. **Find Nearby Drivers**: Riders can view available nearby drivers within a 3–5 km radius on a live map.
3. **Request & Match Ride**: Rider requests a pickup; the system finds and assigns the best nearby available driver.
4. **Trip State Management**: State machine tracking the trip lifecycle (*Requested $\rightarrow$ Accepted $\rightarrow$ Arrived $\rightarrow$ In Transit $\rightarrow$ Completed*).
5. **ETA & Fare Estimation**: Compute estimated time of arrival (ETA) and dynamic pricing (surge).

### Non-Functional Requirements
1. **Low Latency**: Driver discovery and dispatch matching must complete in $< 1\text{ second}$.
2. **High Write Throughput**: The system must handle hundreds of thousands of GPS location updates every second.
3. **High Availability**: System must remain operational even during city-wide cellular outages.
4. **Strong Consistency for Dispatch**: Two riders must never be matched to the same driver simultaneously.

---

## Step 2: Capacity Estimation & Scale

### GPS Location Ingestion (Extreme Write Scale)
- **Active Drivers**: 1 Million concurrent active drivers globally.
- **Update Frequency**: Each driver sends GPS coordinates once every 4 seconds.
  $$\text{GPS Ingestion QPS} = \frac{1,000,000}{4} = 250,000 \text{ writes/sec (Peak: } 500,000/\text{s)}$$
- Location record payload: `driver_id` (8B) + `latitude` (8B) + `longitude` (8B) + `status` (4B) + `timestamp` (8B) $\approx 36\text{ Bytes}$.
- **Network Ingress Bandwidth**:
  $$250,000 \times 36\text{ Bytes} \approx 9 \text{ MB/sec} \approx 72 \text{ Mbps}$$

### Ride Requests
- **Riders**: 10 Million active riders per day.
- **Ride Requests**: 1 Million completed trips/day.
  $$\text{Trip Request QPS} = \frac{1,000,000}{86,400} \approx 12 \text{ requests/sec (Peak: } 100/\text{s)}$$
- *Notice the extreme asymmetry: Location updates are massive ($250,000\text{ QPS}$), while ride dispatch requests are modest ($100\text{ QPS}$). Decoupling these two subsystems is critical!*

---

## Step 3: Geospatial Indexing: Geohash vs QuadTree vs Google S2

Relational databases using standard B-tree indexes cannot efficiently execute 2D geospatial queries (`SELECT * FROM drivers WHERE distance(lat, lon) < 3km`) at 250,000 QPS. We must map 2D coordinates into a 1D spatial index:

```mermaid
flowchart TD
    subgraph GeoIndexingOptions["Geospatial Partitioning Strategies"]
        G1["1. Geohash"]
        G2["2. QuadTree"]
        G3["3. Google S2 Cells (Uber's Choice)"]
    end

    G1 --> D1["Encodes lat/lng into base32 string (e.g. '9q8yy').<br/>Longer prefix = smaller cell.<br/>Simple, but boundary edge anomalies."]
    G2 --> D2["2D tree recursively dividing space into 4 quadrants.<br/>Adapts to density, but difficult to rebalance dynamically in memory."]
    G3 --> D3["Projects Earth onto a cube, divides into hierarchical Hilbert curve cells.<br/>Zero distortion, fast bitwise math, arbitrary shape coverings."]
```

### Why Google S2 / Geohash with Redis Geospatial?
- In modern system designs, **Redis GEO** (which internally uses 52-bit Geohash sorted sets) or **Google S2 libraries** allow querying nearby elements in sub-millisecond time:
  ```bash
  # Driver sends location update:
  GEOADD active_drivers:city_sf -122.4194 37.7749 "driver_4012"

  # Rider requests nearby drivers within 3km:
  GEORADIUS active_drivers:city_sf -122.4194 37.7749 3 km WITHDIST WITHCOORD COUNT 10
  ```

---

## Step 4: End-to-End System Architecture

```mermaid
flowchart TD
    DriverApp["Driver App (Mobile)"] -- "GPS updates (every 4s via WebSocket/gRPC)" --> LB_L["Location Ingestion LB"]
    RiderApp["Rider App (Mobile)"] -- "Ride Request (HTTPS/REST)" --> LB_R["API Gateway"]

    subgraph LocationPipeline["High-Throughput Location Ingestion"]
        LB_L --> LocGW["Location Gateway Fleet"]
        LocGW --> LocKafka["Kafka (location-stream)"]
        LocKafka --> LocWorker["Location Worker Fleet"]
        LocWorker --> RedisGeo[("Redis Geospatial Cluster (Current Driver Locations)")]
        LocWorker --> LocHistory[("Driver Location History (Cassandra / ClickHouse)")]
    end

    subgraph DispatchPipeline["Trip Dispatch & Matching Engine"]
        LB_R --> TripSvc["Trip Dispatch Service"]
        TripSvc <--> RedisGeo
        TripSvc --> MatchingEngine["Matching & Routing Engine"]
        MatchingEngine --> ETASvc["Routing & ETA Service (OSRM / Graphs)"]
        MatchingEngine <--> TripDB[("Trip State DB (PostgreSQL Strong Consistency)")]
        TripSvc --> NotificationSvc["Push / Socket Notification Service"]
    end

    NotificationSvc -. "Notify Driver of Trip Request" .-> DriverApp
```

---

## Step 5: Driver Location Ingestion Pipeline

To handle $250,000 \text{ updates/second}$ without overwhelming disk storage:
1. **Stateless Ingestion Gateway**: Driver apps stream coordinate packets over persistent gRPC / WebSocket connections.
2. **Buffer via Apache Kafka**: Kafka partitions location updates by `city_id` or `geohash_prefix`.
3. **In-Memory Ephemeral Storage (Redis)**: Workers consume Kafka and update the driver's current position in **Redis GEO**.
4. **Heartbeat & Availability Lease**:
   - Each driver has a TTL key in Redis: `SET driver:status:123 "AVAILABLE" EX 10`.
   - If a driver's app crashes or enters a subway tunnel, the 10-second TTL expires and the driver is automatically dropped from the dispatch pool.
5. **Historical Ingestion**: Raw GPS streams are batched and written to Cassandra or S3 for telemetry and driver payroll.

---

## Step 6: Driver-Rider Matching Engine & Trip State Machine

```mermaid
stateDiagram-v2
    [*] --> Requested: Rider clicks 'Request Ride'
    Requested --> Dispatched: System selects closest Driver
    Dispatched --> Accepted: Driver accepts in < 15s
    Dispatched --> Requested: Driver declines or 15s timeout (Try Next Driver)
    Accepted --> Arrived: Driver reaches pickup location
    Arrived --> InTransit: Rider enters car & ride begins
    InTransit --> Completed: Car reaches destination
    Completed --> [*]
    
    Requested --> Cancelled: Rider cancels before dispatch
    Dispatched --> Cancelled: Rider cancels with fee
```

### The Matching Algorithm: Preventing Race Conditions
What if two riders request a ride simultaneously and both select the same nearby driver?
1. The **Dispatch Service** queries Redis for top 5 candidates within 3 km.
2. The service attempts to acquire a distributed lock on the primary driver:
   ```bash
   SET lock:driver:4012 "trip_98124" NX EX 15
   ```
3. If the lock is acquired, the driver is locked for 15 seconds while their phone rings.
4. If the driver accepts, the trip status moves to `ACCEPTED`. If the driver declines or times out, the lock is released, and the system offers the trip to candidate #2.

---

## Step 7: Deep Dive: Surge Pricing & ETA Computation

### Dynamic Surge Pricing (Supply & Demand Balance)
When it rains in Manhattan, rider requests spike ($10\times$), while available drivers decrease.
- The city map is partitioned into **S2 cells** (Resolution 8 $\approx 1\text{ km}^2$).
- For each cell, background workers compute the ratio of active ride requests (Demand) to available drivers (Supply) every 15 seconds:
  $$\text{Surge Multiplier} = f\left(\frac{\text{Open Requests in Cell}}{\text{Available Drivers in Cell}}\right)$$
- If Demand > Supply, the surge multiplier increases to $1.5\times$ or $2.0\times$. This incentives offline drivers to enter the cell and moderates unneeded requests.

### Real-Time Routing & ETA Computation
Straight-line Euclidean distance is useless in cities with one-way streets, bridges, and traffic jams.
- The **Routing Service** maintains an in-memory graph of the road network (nodes = intersections, edges = road segments with live traffic weights).
- Algorithms like **Contraction Hierarchies** or **A* Search** compute realistic street-routing ETAs in $< 5\text{ms}$.

---

## Interview Summary & Trade-Off Matrix

| Component | Design Choice | Alternative | Justification |
|---|---|---|---|
| **Geospatial Indexing** | Google S2 / Redis GEO | PostgreSQL PostGIS | Microsecond in-memory bounding queries capable of supporting 250k write QPS |
| **Location Ingestion** | Kafka stream buffer | Direct DB synchronous write | Smooths burst traffic and decouples live tracking from persistence |
| **Trip State Machine** | PostgreSQL with Row-level Lock | NoSQL eventual consistency | Eliminates double-booking of drivers; guarantees ACID financial audit trails |
| **Driver Lock** | Redis Distributed Lock (`SET NX`) | Optimistic concurrency in DB | Prevents database write contention during high-density ride dispatch spikes |
