# Autocomplete — Frontend System Design

Follows the RADIO flow — Requirements exploration → Architecture → Data model → Interface → Optimizations and deep dive (see the [RADIO framework for Frontend](frontend-radio-framework.md)).

## Table of Contents
1. [Question](#question)
2. [Requirements exploration](#requirements-exploration)
3. [Architecture](#architecture)
4. [Data model](#data-model)
5. [Interface definition (API)](#interface-definition-api)
6. [Optimizations and deep dive](#optimizations-and-deep-dive)
7. [Driving the interview](#driving-the-interview)
8. [Summary](#summary)
9. [Real-world comparison](#real-world-comparison)
10. [References](#references)

---

## Question

Design an autocomplete UI component that allows users to enter a search term into a text box, shows a list of results in a popup, and lets the user select a result.

Real-life examples:

- **Google's search bar** — primarily text-based suggestions that complete your query.
- **Facebook's search input** — rich results mixing friends, pages, groups, and plain text completions.

**Given**: a back end search API that returns results for a query.

**Explicit requirements from the question**:

- The component should be **generic enough** to be reused across different websites/features.
- The **input field UI and results UI should be customizable**.

---

## Requirements exploration

Questions to ask the interviewer, and how each answer shapes the design:

### What kinds of results should be supported?

Text, image, and media (image + text) are the common shapes — but a *generic* component can't enumerate every result type its consumers will invent. **Design consequence**: results are opaque data; rendering is delegated to the consumer (see [Interface definition](#interface-definition-api)).

### Where does filtering happen — client or server?

- **Server-side** for large corpora (Google/Facebook scale): ranking lives near the data, client stays thin.
- **Client-side** for small, known sets (command palettes, docs search): zero latency, works offline.

**Design consequence**: the component takes a *results provider* — a URL or an async function — so both work without API changes.

### What devices must be supported?

All of them. **Design consequence**: touch-sized rows, mobile input attributes, and popup positioning aware of the viewport.

### Do we need fuzzy search?

Not in v1. If needed later: client-side edit distance (Levenshtein) when filtering locally; server-side otherwise — the API contract doesn't change.

### What about initial results before typing?

Google shows trending queries on focus; Facebook shows recents. **Design consequence**: the cache needs an `''` key, and the component needs an `initialResults` option (see [Initial results](#initial-results)).

### Non-functional requirements to pin down

| Concern | Target | Where it bites later |
|---------|--------|----------------------|
| Perceived latency | < 50ms keystroke→render | Cache hit path must be synchronous |
| Server p99 | < 100ms (given) | Out of our control — handle timeout |
| Stale data | Old response never renders for newer query | The race guard (deep dive #1) |
| Memory | Bounded on long-lived pages | Cache eviction (deep dive #2) |
| Accessibility | WAI-ARIA combobox pattern | Non-negotiable, spec-driven |

---

## Architecture

```mermaid
flowchart LR
    I["Input field UI"] -->|"query"| C["Controller<br/>(the brain)"]
    C -->|"check first"| Cache["Cache"]
    C -->|"on miss"| S["Server API"]
    C -->|"results"| R["Results UI (popup)"]
    C -->|"write-back"| Cache
    R -->|"selection"| C
```

Four components, one brain — MVC in miniature:

- **Input field UI** — captures keystrokes, forwards the query to the controller. Owns nothing else.
- **Results UI (popup)** — receives results from the controller and renders them; forwards selections back. Knows nothing about fetching or caching.
- **Cache** — stores results for previous queries; the controller checks it before every network call.
- **Controller** — the brain (the "C" in MVC). Everything flows through it: user input in, results out, cache reads/writes, request lifecycle. Because **all** state transitions happen here, race conditions and staleness have exactly one place to be resolved.

### Narrate one keystroke end-to-end (say this out loud in the interview)

User types `f` in "fac" — actually the full pipeline for any keystroke:

1. Input value changes → controller receives the new query.
2. Normalize (`trim`/lowercase) → if composing (IME) or under `minQueryLength`, stop.
3. Debounce timer resets (300ms default, with a `maxWait` cap).
4. On fire: **cache lookup** — hit? render synchronously, then optionally revalidate in the background.
5. Miss? fetch. Response arrives → **write to cache under its query key** → **render only if its key still equals the current query**.

Every optimization later in this page attaches to a step in this pipeline — that's the frame for the whole interview.

---

## Data model

### Controller state

```js
{
  query: 'fac',          // current search string
  activeIndex: -1,       // keyboard-highlighted result (-1 = none)
  isOpen: false,         // popup visibility
  status: 'idle',        // idle | loading | error | offline
}
```

Transient UI state only — the controller owns it, nobody else writes it.

### Cache: three candidate structures

**Option 1 — hash map: query → results**

```js
const cache = {
  fa:   [{ type: 'organization', text: 'Facebook' }, { type: 'text', text: 'face' }],
  fac:  [{ type: 'organization', text: 'Facebook' }, { type: 'text', text: 'face' }, { type: 'text', text: 'facebook messenger' }],
  face: [{ type: 'organization', text: 'Facebook' }, { type: 'text', text: 'face' }],
  // O(1) lookup, but 'Facebook' appears 3× — heavy duplication
};
```

✅ Simplest possible; O(1) lookup.
❌ Duplicates every entity per prefix — memory grows fast if the user types without debouncing.

**Option 2 — flat list + client-side filtering**

```js
const results = [
  { type: 'organization', text: 'Facebook' },
  { type: 'text', text: 'face' },
  { type: 'text', text: 'facebook messenger' },
];
```

✅ No duplication.
❌ Filtering on the client is O(n) per keystroke, blocks the main thread on large sets, and destroys the server's **ranking order** — the server already sorted these.

**Option 3 — normalized store (results by ID + query → ID lists)**

```js
const results = {
  1: { id: 1, type: 'organization', text: 'Facebook' },
  2: { id: 2, type: 'text', text: 'face' },
  3: { id: 3, type: 'text', text: 'facebook messenger' },
};
const cache = {
  fa:   [1, 2],
  fac:  [1, 2, 3],
  face: [1, 2],
};
```

✅ O(1) lookup **and** no duplication.
❌ Small pre-processing cost to map IDs → entities at render time (negligible for ~10 visible items).

### Which structure to use?

**Depends on the page's lifetime** — say this explicitly:

- **Short-lived pages** (Google search results page): Option 1. Duplicates don't matter — the page dies on navigation and the cache resets.
- **Long-lived SPAs** (Facebook): Option 3. Duplication pressures memory; normalized entities dedupe naturally.

The same entity-store trade-off reappears in the [news feed](frontend-newsfeed.md) — recognizing the pattern is the senior signal.

---

## Interface definition (API)

### Basic API

| Option | Purpose |
|--------|---------|
| `numResults` | Max results shown in the popup |
| `fetchResults` / `apiUrl` | The results provider — URL (simple) or async function (flexible) |
| Events: `input`, `focus`, `blur`, `change`, `select` | Lifecycle hooks for logging/analytics |

**Customized rendering** — the explicit requirement. Three techniques on a flexibility spectrum:

1. **Theming options object** — `{ textSize: '12px', textColor: 'red' }`. Easiest to use, least flexible.
2. **Class names** — consumer CSS classes applied to each sub-component. More flexible, still bound to your DOM structure.
3. **Render callback / slot** — full inversion of control: the component invokes consumer code with result data; the consumer owns the markup. Most flexible, most effort.

A production component offers all three (Vue: props → class props → scoped slots; React: props → classNames → render props).

### Advanced API

| Option | Purpose |
|--------|---------|
| `minQueryLength` | Don't search for 1–2 chars — noise dominates |
| `debounceDuration` | Wait for typing to pause (default ~300ms) + `maxWait` cap |
| `apiTimeoutDuration` | Give up + show error after N ms |
| `initialResults` | Results shown on focus before typing (cache key `''`) |
| `resultsSource` | `'network-only' \| 'network-and-cache' \| 'cache-only'` |
| `mergeResults` | Custom merge when cache and network both have entries |
| `cacheDuration` (TTL) | Entry freshness window |

### Server API (briefly)

```
GET /suggest?query=fac&limit=8&offset=0
→ { items: [{ id, type, text, subtitle?, imageUrl? }], hasMore }
```

- `query`, `limit`, `offset` — `limit`/`offset` support scrolling beyond the initial list.
- Ranking is the server's job; the client renders order as received.

---

## Optimizations and deep dive

### Network

#### Race conditions — trace the failure first, then fix it

Autocomplete fires a request per (debounced) keystroke, and responses can arrive **out of order**. Walk the interviewer through the failure before presenting the fix:

| t (ms) | Event | In flight | Popup shows |
|--------|-------|-----------|-------------|
| 0 | type `fa` | — | — |
| 300 | debounce fires → R1(`fa`) sent | R1 (slow, 1200ms on flaky 3G) | — |
| 350 | type `fac` | R1 | — |
| 650 | debounce fires → R2(`fac`) sent | R1, R2 | — |
| 850 | R2 arrives (fast, 200ms) | R1 | `fac` results ✓ |
| 1500 | **R1 arrives late** | — | naive impl: `fa` results ✗ |

The bug at t=1500: the user is looking at stale results for a query they typed 1.2s ago. Never trust **arrival order** — trust only **which query is current**.

**Two candidate guards:**

1. **Timestamp each request**; render only results from the latest *request* (not the latest *response*).
2. **Key results by query string**; render only the entry matching the current input.

**Option 2 wins** — because the cache is already query-keyed, storing every response under its key doubles as the race guard *and* the cache. A late response lands in the cache without ever rendering.

#### The controller, in code

This is the "hard path" the interviewer will make you write — ~15 lines:

```js
async function onQueryFire(query) {
  const key = normalize(query);                       // trim + lowercase
  const hit = cache.get(key);
  if (hit && !expired(hit)) {                         // 1. instant path
    render(key);
    return revalidateInBackground(key);               //    stale-while-revalidate
  }
  setStatus('loading');
  try {
    const results = await fetchWithRetry(key);        // 2. network path
    cache.set(key, { results, ts: Date.now() });      // 3. write-back — ALWAYS, any order
    if (key === normalize(state.query)) {             // 4. THE render guard
      render(key);
      setStatus('idle');
    }
  } catch {
    if (key === normalize(state.query)) setStatus('error');
  }
}
```

Two things to point out explicitly:

- **Step 3 has no ordering conditions.** Every response is written to the cache under its own query — a late R1 never hurts; it just pre-warms a prefix the user might revisit.
- **Step 4 is the only staleness check in the entire component.** If a key matches the current query, render; otherwise don't. No timestamps to compare, no version counters.

**Should we `AbortController` stale requests?** Usually **no**: the server already did the work, and the response is valuable cache content (the fat-finger trace below shows why). Aborting throws away pre-warmed prefixes. Abort only when responses are huge, the protocol is request-limited, or you're on a strict data budget.

#### Retries with exponential backoff

```js
async function fetchWithRetry(key, attempt = 0) {
  try {
    return await withTimeout(fetchResults(key), apiTimeoutDuration);
  } catch (e) {
    if (attempt >= 2 || !navigator.onLine) throw e;   // give up → error state
    await sleep(100 * 4 ** attempt);                  // 100 → 400 → 1600ms
    return fetchWithRetry(key, attempt + 1);
  }
}
```

Pair with a persistent **Retry button** in the error state — silent retries alone feel broken to users.

#### Offline — trace it

| t | Event | Component behavior |
|---|-------|--------------------|
| 0 | `navigator.onLine → false` | `status = 'offline'`; popup shows cached results + "offline" banner |
| 50 | user keeps typing | No fetches fired (wasted CPU, doomed); cache-only lookups continue |
| … | `online` event | Re-run `onQueryFire(currentQuery)` — one revalidation, back to `idle` |

Autocomplete is read-only, so there's nothing to queue — unlike the [collaborative editor](frontend-google-docs.md), where offline writes are the whole problem.

### Cache

#### Fat-finger trace — why query-keyed caching pays for itself

User means to type `foot` but fat-fingers an extra `r` (`footr`), then deletes it:

| t (ms) | Input | Action | Cache after |
|--------|-------|--------|-------------|
| 0–900 | `f`→`fo`→`foo`→`foot` | fetch + write each prefix | `{f, fo, foo, foot}` |
| 1000 | `footr` | fetch + write | `{…, foot, footr}` |
| 1100 | delete → `foot` | **cache hit → instant render** | unchanged |

The backspace is free — no request, no latency, no flicker. This is the payoff of write-back-anything-and-guard-the-render: every keystroke in the session makes the next one cheaper. (With a 300ms debounce the earliest prefixes may never fire; the guard logic is identical either way.)

#### Initial results

On focus with an empty query, show something useful — keyed as `''`:

- **Google**: trending queries of the day. **Facebook**: your recent searches (local, with a clear-history affordance). **Trading apps**: watchlist tickers.
- Facebook's classic move: prefetch friends/pages/groups so early keystrokes are served entirely client-side (see [The Life of a Typeahead Query](https://engineering.fb.com/2010/05/17/web/the-life-of-a-typeahead-query/)).

#### TTL by domain — say the numbers

Stale entries are worse than no entries. How fast the underlying data changes sets the TTL:

- **Google**: hours. **Facebook**: ~30 minutes. **Live stock tickers**: don't cache at all — prices change every minute.

Stamp entries with timestamps; evict lazily on read + sweep on `requestIdleCallback`.

#### Memory management

Long-lived pages accumulate prefixes forever. Evict when: entry count exceeds a threshold (LRU), or an idle sweep finds expired entries. Bound the cache — it's the only unbounded structure in the component.

### Performance

#### Debounce vs throttle — the reasoning, not just the rule

The rule everyone recites: debounce for typing, throttle for scrolling. The reasoning is what interviewers want:

- **Keystrokes are bursty with a natural pause** — a typist produces 5–10 events in 150ms, then stops to read. Debounce (fire after a quiet window) matches that shape: one request per *intent*, not per event.
- **Scroll is a continuous stream with no natural pause** — there's never a quiet window, so debounce would never fire. Throttle (bounded rate) matches: one update per frame budget.
- **The failure mode without `maxWait`**: a fast typist who never pauses > 300ms never triggers a fetch. `maxWait: 500ms` guarantees a request even mid-burst. This is the follow-up that catches people.

Real-world anchor: type slowly on google.com and watch the network panel — Google fires after a short pause, not per keystroke. The pause *is* the debounce, surfaced as a tunable prop in your component.

#### The instant path — where perceived latency actually comes from

You can't make the server faster, so the component's job is to make the *common case* not touch the network:

1. **Cache hit** → synchronous render, zero latency (the fat-finger trace above).
2. **Initial results** (`''` key) → instant content on focus, before any typing.
3. **Prefetch on idle** — `requestIdleCallback` warms trending prefixes so the first real query is often a hit.

The perceived-latency budget then reduces to: cache hit = ~0ms, cache miss = server p99 (given, 100ms) + paint. Everything else in this page exists to grow the hit rate.

#### Memory math (do the arithmetic in the interview)

- Option 1 cache, short-lived page: 50 prefixes × 10 results × ~300B ≈ **150KB** — irrelevant; the page dies on navigation anyway.
- Option 1 on a long-lived SPA: a heavy user generates thousands of prefixes with 90% duplicate entities → normalize (Option 3) + LRU cap (e.g. 200 entries) + idle sweep.
- The point isn't the exact numbers — it's *showing* the interviewer you quantify before choosing a structure.

#### Virtualization: when it applies, and when saying "no" is the senior answer

If `numResults` is 8–10, virtualization is pure cost — the DOM is smaller than the virtualization bookkeeping. When the popup paginates into hundreds/thousands of rows, window only what's visible (the same machinery as the [news feed](frontend-newsfeed.md) and [Pinterest grid](frontend-pinterest.md)). Two signals to cite: fixed popup height (no CLS) + recycle rows on scroll.

### User experience

#### Autofocus: when it helps — and the mobile catch

Autofocus is correct on **dedicated search surfaces** (google.com — the user's entire intent is the input) and wrong on pages with other primary actions (stealing focus breaks flows and screen-reader orientation).

The catch interviewers love: **iOS Safari ignores `autofocus` on page load** — it won't summon the keyboard without a user gesture (Android varies by vendor). So "just autofocus it" is not a mobile strategy; design for focus-on-first-tap and say so.

#### Every state is a design decision

| State | Naive | Correct |
|-------|-------|---------|
| Loading | Nothing changes → feels frozen | Keep previous results visible + subtle spinner (results jumping away and back is worse) |
| Error | Blank popup | Message + Retry button; cache stays visible underneath |
| Empty | Blank popup | "No results for *xqzv*" — helps the user reformulate, confirms the component works |
| Offline | Dead spinner | Offline banner + cache-only results (see the offline trace above) |

The meta-point: **empty and error are content, not absence** — each one is a designed state with its own copy and affordances.

#### Mobile specifics — why each attribute exists

`autocomplete="off"` — the browser's own autofill dropdown would stack on top of yours. `autocapitalize="off"` / `autocorrect="off"` / `spellcheck="false"` — OS heuristics rewriting a query mid-typing changes the input under the debounce timer, producing fetches for text the user didn't intend. Tap targets ≥ 44px (Apple HIG) / 48dp (Material) because autocomplete rows are mis-tap-prone. And when the mobile keyboard opens, `visualViewport` shrinks — the popup must reposition or the keyboard covers it (the follow-up that ends Chain D below).

#### Keyboard interaction map

| Key | Behavior | Note |
|-----|----------|------|
| ↓ / ↑ | Move highlight, wrap at ends | `aria-activedescendant` follows |
| Enter | Select highlighted, else submit query | Free via `<form>` wrapper |
| Esc | Close popup; second Esc clears input? | Pick an order, state it — X clears on first Esc |
| Tab | Blur → close popup | Blur ≠ dismiss the query |
| `/` (global) | Focus the input | Gmail, GitHub, YouTube, X all do this |

#### Typos: where fuzzy matching lives

- **Server-side** (the scalable default): send the query as-is; the index handles edit distance — this is what Google's "Showing results for *" does.
- **Client-side** (only for local corpora): Levenshtein distance over the known set — O(n×m) per candidate, fine at hundreds of items, wrong at Google scale.

### Accessibility

#### Why the combobox pattern — and not ad-hoc roles

Screen readers don't "support components", they implement **specs**. The WAI-ARIA combobox pattern is the contract they're built against: use it and announcement behavior comes for free; invent roles and every screen reader behaves differently. This is the same principle as the [collaborative editor](frontend-google-docs.md) choosing OT/CRDT math over ad-hoc merge rules — correctness by construction.

#### `aria-activedescendant` vs roving tabindex — the reasoning

The popup options must be "focusable" for screen readers, but **DOM focus must never leave the input** — if focus moved to an `<option>`, the next keystroke would type into the popup, not the query. `aria-activedescendant` solves this: the input keeps focus, and the attribute points at the highlighted option's ID. (Roving tabindex is the alternative pattern used where focus *should* move — menus, grids — not here.)

#### `aria-autocomplete` in the wild

- `aria-autocomplete="list"` — suggestions appear as a list to pick from (Facebook, X).
- `"inline"` — the completion appears inside the input itself (classic browser URL bars).
- `"both"` — Google does inline completion *and* a list — their input visually completes your query as you type.

Cite the real-world difference from the comparison table below: three top products, three different values — the spec allows all of them, so *justify yours*.

#### Announcing results without spamming

A polite `aria-live` region announces result counts ("8 results available"). Debounce the announcements alongside the fetches — announcing on every keystroke produces an unintelligible stream, which is worse than silence.

#### Screen-reader trace (the a11y equivalent of a network trace)

| User action | Screen reader announces |
|-------------|------------------------|
| Focus input | "Search, edit combo" |
| Type `fac` | "8 results available" |
| ↓ | "2 of 8, Facebook" |
| Enter | Selection event / form submit |

Walk this trace in the interview and the a11y section is done — it proves the attribute choices compose into a real experience.

---

## Driving the interview

### 45-minute plan

| Minutes | Stage | Goal / what to say |
|---------|-------|--------------------|
| 0–4 | Requirements | 5 questions (result types, client vs server filtering, devices, initial results, latency) — each with its design consequence |
| 4–10 | Architecture | 4 components + controller; **narrate the keystroke pipeline** |
| 10–16 | Data model | Controller state; cache options 1–3; pick by page lifetime |
| 16–22 | Interface | Basic options, the customization spectrum, server contract |
| 22–32 | Deep dive #1: races | The t=1500 trace, the guard, the code, "why not AbortController" |
| 32–38 | Deep dive #2: cache | Fat-finger trace, TTL by domain, eviction |
| 38–42 | Flex | A11y combobox pattern *or* follow-up chain the interviewer opened |
| 42–45 | Wrap | Edge-case scan + the 3-decision summary |

**If the interviewer interrupts a stage — follow them.** The plan is a default, not a script; the deep dives are where seniority shows, so protect minutes 22–38.

### Follow-up chains (escalation ladders)

Interviewers escalate. Walk each chain top-down; each link builds on the last:

**Chain A — result scale**
"10k results?" → `numResults` cap + `offset` pagination in the popup → "scrolling 10k DOM nodes?" → virtualize the list → "rows have different heights?" → measure-once/metadata + windowing (same machinery as the [Pinterest grid](frontend-pinterest.md)) → "does paginating break ranking order?" → no — the server owns order; the client never re-sorts.

**Chain B — traffic scale**
"1M QPS on the suggest API?" → GET responses are edge-cacheable → "prefixes are skewed (breaking news)?" → precompute top-k per prefix + stale-while-revalidate → "thundering herd on one hot prefix?" → request coalescing at the edge, degrade to cache-only → "what does the client contribute?" → debounce + cache + initial results cut QPS by orders of magnitude.

**Chain C — correctness**
"Two responses race" → key by query, guard the render → "cache grows unbounded?" → LRU + TTL → "how fresh is fresh enough?" → TTL by domain → "multiple tabs?" → per-tab caches are fine; a shared `localStorage` layer is optional (write conflicts are benign — same data).

**Chain D — UX/a11y pushback**
"Screen reader UX?" → combobox pattern → "why `aria-activedescendant` instead of moving DOM focus?" → the input must keep focus or typing breaks → "CJK keyboards?" → IME composition gates → "mobile keyboard covers the popup?" → `visualViewport`-aware positioning.

**Chain E — API pushback**
"Why accept a function, not just a URL?" → testability + local corpora → "who owns highlighting?" → the render callback (inversion of control) → "controlled or uncontrolled input?" → controlled by default; document the perf escape hatch.

### Edge-case inventory (rapid-fire scan before wrapping)

| Scenario | Naive behavior | Mitigation |
|----------|----------------|------------|
| Blur mid-flight | Popup unmounts, response "lost" | Write-back still happens; on refocus, render from cache |
| Continuous typing, never settles | Debounce never fires | `maxWait` cap forces a fetch |
| IME composition (CJK) | Fetch per composition step | Gate on `compositionstart…end` |
| Paste | Multiple change events | Treat as one input event → one fetch |
| Whitespace/emoji-only query | Junk request | Normalize; enforce `minQueryLength` on the normalized key |
| Very long query | Server 4xx | Cap length client-side (~100 chars) |
| Timeout while cache has a stale entry | Error screen despite usable data | Stale-while-revalidate: render cached, flag refresh |
| Double Enter | Double select | Debounce selection; close popup on first |
| Popup at viewport bottom | Clipped | Flip above the input |
| Result text from server | XSS via `innerHTML` | Render as text nodes / framework-escaped |
| Offline mid-typing | Dead spinner | Offline status + cache-only mode + `online` revalidate |

---

## Summary

Autocomplete looks like an input plus a popup, but the interview is won on three decisions, explained in this order:

1. **Centralize traffic through a controller.** Input UI, results UI, cache, and server all talk to one controller that owns `query`, `activeIndex`, and `isOpen`. Every concern — debounce, races, retries, offline — becomes a policy in one testable place.
2. **Key responses by query string and treat the cache as the view's source of truth.** The query-keyed store simultaneously solves out-of-order responses and serves repeat/backspace queries for free. Normalize to entities + ID lists when the page is long-lived; keep the simple map when it's short-lived.
3. **Lean on platform primitives for the rest.** A ~300ms debounce collapses keystrokes, the WAI-ARIA combobox pattern makes a11y correct by construction, and a form-wrapped input buys Enter-to-search for free.

The two traces to have ready cold: the **t=1500 stale-render race** and the **fat-finger backspace** — between them they justify the controller, the cache, and the guard.

---

## Real-world comparison

How Google, Facebook, and X wire up their search inputs (approximate, as of writing — the point is that **there's no single standard**):

| Attribute | Google | Facebook | X |
|-----------|--------|----------|---|
| Element | `<textarea>` | `<input>` | `<input>` |
| `role` | `combobox` | absent | `combobox` |
| `aria-expanded` | present | present | present |
| `aria-autocomplete` | `"both"` | `"list"` | `"list"` |
| `aria-activedescendant` | present | absent | present |
| `autocomplete` | `"off"` | `"off"` | `"off"` |
| `spellcheck` | `"false"` | `"false"` | `"false"` |
| `autocapitalize` | `"off"` | absent | `"sentence"` |
| Wrapped in `<form>` | yes | no | yes |

Takeaway: even the best front end teams disagree on details — what matters is that *you* can justify each attribute's semantics.

---

## References

**Case studies**

- [The Life of a Typeahead Query](https://engineering.fb.com/2010/05/17/web/the-life-of-a-typeahead-query/) — Facebook engineering on serving typeahead at scale.

**Accessibility**

- [Combobox pattern — WAI-ARIA Authoring Practices](https://www.w3.org/WAI/ARIA/apg/patterns/combobox/) — the authoritative pattern this component must follow.

**Browser APIs**

- [AbortController — MDN](https://developer.mozilla.org/en-US/docs/Web/API/AbortController) — and the argument above for why not to use it here.
- [Network Information API — MDN](https://developer.mozilla.org/en-US/docs/Web/API/Network_Information_API) — connection-aware tuning, if you go there.

**Related designs on this site**

- [News feed](frontend-newsfeed.md) — the same normalized-store and race-control ideas at app scale.
- [Pinterest grid](frontend-pinterest.md) — virtualization when result lists get large.
- [Collaborative editor](frontend-google-docs.md) — where offline becomes a write problem, not a read problem.
- [RADIO framework](hld-radio-framework.md) — the structure this page follows.
- Source of the format this page follows: [GreatFrontEnd — Autocomplete](https://www.greatfrontend.com/questions/system-design/autocomplete).
