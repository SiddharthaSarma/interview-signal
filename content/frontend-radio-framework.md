# The RADIO Framework for Frontend — Interview Guide

Follows the RADIO flow — Requirements exploration → Architecture → Data model → Interface → Optimizations and deep dive.

## Table of Contents
1. [What is Frontend RADIO?](#what-is-frontend-radio)
2. [R — Requirements](#r--requirements)
3. [A — Architecture](#a--architecture)
4. [D — Data Model](#d--data-model)
5. [I — Interface (API & Props)](#i--interface-api--props)
6. [O — Optimizations & Deep Dives](#o--optimizations--deep-dives)
7. [RADIO for Frontend vs. HLD](#radio-for-frontend-vs-hld)
8. [Common Frontend Patterns](#common-frontend-patterns)

---

## What is Frontend RADIO?

While the standard [RADIO framework](hld-radio-framework.md) is great for HLD, Frontend System Design requires a shift in focus from servers and databases to **components, state, and user experience**.

```
  R - Requirements     (UX, devices, scale, accessibility)
  A - Architecture     (Component tree, State management, Controller/View split)
  D - Data Model       (Client-side store, Normalized entities, Cache)
  I - Interface        (Component API, Props/Events, Server API contract)
  O - Optimizations    (Rendering, Network races, Bundle size, UX details)
```

---

## R - Requirements

**Clarify the UX and constraints before drawing components.**

### Functional (UX)
- **Core actions**: What can the user *do*? (e.g., "Type to search", "Infinite scroll", "Like a post").
- **Real-time**: Do we need WebSockets/SSE or just polling/manual refresh?
- **Device Support**: Mobile-first? Desktop-only? Smart TVs?
- **Offline**: Does it need to work without a connection? (PWA, CRDTs).

### Non-Functional (Performance & A11y)
- **Latency budget**: Keystroke-to-render (< 50ms), First Meaningful Paint (< 2s).
- **Accessibility**: WCAG level (AA/AAA), Keyboard navigation, Screen readers.
- **Scale**: How many items in a list? (10 vs. 10k → Virtualization).
- **SEO**: Does it need Server-Side Rendering (SSR)?

---

## A - Architecture

**Define the high-level component structure and state flow.**

Instead of Load Balancers and Databases, think about:
- **Component Tree**: Who owns whom?
- **State Management**: Local component state vs. Global store (Redux/Pinia/Context).
- **Controller vs. View**: Separate data fetching/logic from presentational components.

```mermaid
flowchart TD
    Store["Global Store<br/>(Entities, Auth, UI)"] --> C["Controller Component<br/>(The Brain)"]
    C --> V1["Presentational View A"]
    C --> V2["Presentational View B"]
    C --> API["API Layer<br/>(Fetch/Axios/GQL)"]
    API --> Server["Backend API"]
```

---

## D - Data Model

**Design the client-side state schema.**

The #1 senior signal in frontend interviews is **Normalization**.

### Normalized Store
Instead of nested arrays, store entities by ID to avoid duplicates and simplify updates.
```js
{
  posts: { 'p1': { id: 'p1', authorId: 'u1', text: '...' } },
  users: { 'u1': { id: 'u1', name: 'Alice' } },
  feed: ['p1', 'p2']
}
```

### Cache Strategy
- **Query-keyed**: Store results by the query string (e.g., `cache['face'] = [...]`).
- **TTL/Eviction**: When do we throw away data? (LRU, Time-based).

---

## I - Interface (API & Props)

**Define the contracts between your components and with the server.**

### Component API (Props & Events)
- **Props**: What inputs does the component take? (Configuration vs. Render Props).
- **Events**: What does it signal back? (Callbacks vs. Emitters).
- **Composition**: Can users nest their own content? (Slots/Children).

### Server API Contract
- **REST/GraphQL**: What does the payload look like?
- **Pagination**: Offset vs. **Cursor-based** (crucial for infinite scroll).
- **Versioning**: `/v1/`, `/v2/`.

---

## O - Optimizations & Deep Dives

**This is where the interview is won.**

### Network
- **Race Conditions**: Ensuring a late response for query "A" doesn't overwrite a fast response for query "AB".
- **Debouncing/Throttling**: Collapsing rapid inputs.
- **Retry Logic**: Exponential backoff.

### Rendering
- **Virtualization**: Rendering only what's on screen (e.g., for News Feeds).
- **Lazy Loading**: Code splitting and image lazy loading.
- **CLS (Cumulative Layout Shift)**: Reserving space for images/videos.

### UX & A11y
- **Optimistic Updates**: Showing a "Like" immediately before the server confirms.
- **Focus Management**: Moving focus after a Modal closes.
- **Loading States**: Skeletons vs. Spinners.

---

## RADIO for Frontend vs. HLD

| Letter | HLD Focus | Frontend Focus |
|--------|-----------|----------------|
| **R** | QPS, Throughput, Storage | UX, Latency, Devices, A11y |
| **A** | Load Balancers, Microservices | Component Tree, State Flow |
| **D** | SQL vs NoSQL, Sharding | Store Normalization, Caching |
| **I** | Service Endpoints, gRPC | Component Props, Server Payload |
| **O** | Caching, Replication, CDNs | Rendering, Network Races, UX Details |

---

## Common Frontend Patterns

- **The Controller Pattern**: One "brain" component handles logic, children are "dumb" views.
- **Standard Pagination Trace**: Walk through what happens when you scroll to the bottom.
- **Keystroke Trace**: Walk through the 16ms budget from keydown to pixel change.
- **The Normalization Payoff**: Explain why `posts[id].liked = true` is better than searching an array.

---

## References

- [RADIO Framework (HLD)](hld-radio-framework.md)
- [Autocomplete Design](frontend-autocomplete.md)
- [News Feed Design](frontend-newsfeed.md)
- [Design System Design](frontend-design-system.md)
