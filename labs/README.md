# AI Interview Lab Kit — Index, Commands, and Expected Results

Fifteen deterministic, CPU-only labs live under `labs/ai/`. They turn the AI reference chapters and the interview banks into runnable evidence: a baseline and decision memo, a broken-trace diagnosis, a judge-calibration table, a durable-intent trace, a simulated scheduling comparison, a load-test critique, and so on.

**Everything here is synthetic, simulated, or adapted.** No lab needs a GPU, network, hosted model, API key, or package install: every test and evidence command runs on Node built-ins (`node:test`, `node:assert`, ESM `.mjs`) with fixed fixtures, seeded RNGs, and simulated clocks. Nothing printed by a lab is a production benchmark or a provider measurement; each lab README states what is real, what is simulated, and what the lab does **not** prove. Label lab output as synthetic/simulated whenever you cite it.

> **Source of truth:** each lab's own `README.md` owns its purpose, target role/level, prerequisites, time budget, exact commands, expected results, rubric, required evidence, residual limitations, and assumptions. This index maps cases to labs and records the commands and expected results that were verified on **24 December 2026** (Node v22.22.1). Labs are not scanned by `npm run validate`; a test count or output changes only when a lab's README and expected files are intentionally updated together.

## How to use the kit

1. **Pick the lab by case or by week.** The [case map](#case-to-lab-map) and [study-plan mapping](#study-plan-mapping) below point from cases and weeks to labs.
2. **Read the lab README first.** It states prerequisites, time budget, what is real vs simulated, and the evidence you must produce.
3. **Run from the repository root.** Commands below assume `cd /root/projects/interview-signal`. Quote the `eval-statistics` glob; the other test globs work unquoted.
4. **Run tests, then the evidence command(s).** Tests prove the stated contracts and pin outputs; the evidence CLI produces the table, trace, or report you attach to a project or answer.
5. **Produce the evidence, not just green tests.** Each README asks for a rubric/evidence artifact (trace, memo, calibration table, residual-risk note). A passing suite without that artifact is not interview evidence.
6. **State the limits.** Say which parts are synthetic, simulated, or adapted, and what a real measurement or production run would need.

### Case to lab map

| Case(s) | Lab ID(s) | Path | What it exercises |
|---|---|---|---|
| CP-10 | **CP-10** | `labs/ai/coding-fragments/` | From-scratch split/metrics/retrieval/batching/softmax/attention/retry contracts and a broken-artifact diagnosis |
| CP-39 | **CP-39** | `labs/ai/inference-load-test/` | Open-loop vs closed-loop load, offered vs achieved rate, timeout-inclusive goodput, TTFT/TPOT arithmetic, coordinated omission |
| LP-01 | **LP-01** | `labs/ai/classical-ml-baseline/` | Dirty tabular/time/group data, trivial vs logistic/GBDT baselines, leakage-safe preprocessing, calibration, thresholds under capacity, slices, drift, ship/no-ship memo |
| LP-02 | **LP-02** | `labs/ai/dl-llm-mechanics/` | Numerical gradient check, optimizer steps, causal attention + KV reuse, memory arithmetic, tokenizer/decoding, shape/mask edge tests, broken implementations |
| LP-03 | **LP-03** | `labs/ai/eval-statistics/` | Paired vs clustered intervals, slices, contamination flip, judge calibration/disagreement, release decision, wrong-method comparison |
| LP-04 | **LP-04** | `labs/ai/rag-debugging/` | BM25/dense/hybrid stub, stale/deleted/conflicting docs, ACL canaries, citation validation, abstention, first-causal-layer attribution |
| LP-05 | **LP-05** | `labs/ai/agent-fault-injection/` | Write-ahead intent, policy outside the model, approvals/edit/scoped approve, idempotency, duplicates, lease/fencing, crash/reconcile traces |
| LP-06 (+ AP-25, AP-26) | **LP-06** | `labs/ai/inference-simulator/` | Simulated reservation policies, best-of-N fan-out, fairness/deadlines/shed, continuous batching/fan-out, TTFT/ITL/goodput, KV high-water, seed/rollback comparisons |
| LP-07 + AP-17 | **LP-07 / AP-17** | `labs/ai/mcp-identity-streaming/` | MCP lifecycle, discovery, scoped authorization/step-up, revocation, token-passthrough refusal, reconnect/replay, subject+actor audit |
| LP-08 + AP-18 | **LP-08 / AP-18** | `labs/ai/sandbox-drills/` | Path/symlink escape, egress/DNS/metadata tricks, secret access, artifact export, process/memory limits, cleanup, residual-risk record |
| AP-15 | **AP-15** | `labs/ai/durable-streaming/` | Event-log reconnect/replay, fragmented tool arguments, unknown outcomes, commit-before-checkpoint recovery, broken client |
| AP-16 | **AP-16** | `labs/ai/context-memory/` | Slot accounting, supersession, TTL/deletion, tenant cache isolation, memory evals, long-horizon quality/cost/latency comparison |
| AP-19 | **AP-19** | `labs/ai/multi-agent-coordination/` | Single-agent vs coordinated experiment, budget attenuation, cancellation, fencing/joins, correlated-verifier failure |
| AP-20 | **AP-20** | `labs/ai/langgraph-production/` | Pinned LangGraph-style graph, typed tools, model-independent authorization, checkpoint/interrupt, crash matrix, provider differences |
| AP-22 | **AP-22** | `labs/ai/structured-output/` | Schema→mask compiler, prefix-closed token masks, streaming partial objects, compile cache, bounded repair/fallback, simulated load |

### Verification snapshot (24 December 2026, Node v22.22.1)

All test suites and the evidence commands in this index were run from the repository root and exited 0. Pinned-output diffs (agent golden summary, RAG report, eval reports, load-test sample suite, DL report, classical baseline summary) were empty. For per-lab details and interpretation, read the lab README.

| Lab | Tests verified | Evidence command(s) verified | Time budget (README) |
|---|---:|---|---|
| LP-01 | 92/92 | `run-baseline.mjs`, `run-leaky.mjs` | 2.5–4 h |
| LP-02 | 71/71 | `src/report.mjs` | 3–4 h |
| LP-03 | 33/33 | `run.mjs`, `wrong-methods.mjs`, `generate-fixture.mjs --check` | 60–75 min |
| LP-04 | 16/16 | `run.mjs`, `run.mjs --json` | 60–75 min |
| LP-05 | 14/14 | `run.mjs`, `run.mjs --json` | 30–40 min run + 45–60 min code/rubric (+30–45 min extension) |
| LP-06 | 27/27 | `run.mjs --scenario all`, `--scenario S1..S4`, `basic`, `--json` | 15 min run + 45–75 min rubric |
| LP-07 / AP-17 | 61/61 | `run.mjs` | 90–120 min |
| LP-08 / AP-18 | 31/31 | `drill-report.mjs` | 80–105 min |
| CP-10 | 70/70 | tests (no CLI) | 60–90 min |
| CP-39 | 12/12 | `loadgen.mjs`, `sample-suite.mjs` | 45–60 min |
| AP-15 | 49/49 | `demo.mjs` | 75–105 min |
| AP-16 | 44/44 | `simulate.mjs` | 80–115 min |
| AP-19 | 41/41 | `src/run-experiment.mjs` | 90–130 min |
| AP-20 | 34/34 | `demo.mjs` | 90–120 min |
| AP-22 | 43/43 | `demo.mjs` | 90–120 min |

---

## LP-01 — Classical ML baseline and decision lab

- **Path / README:** `labs/ai/classical-ml-baseline/` · `labs/ai/classical-ml-baseline/README.md`
- **Cases:** LP-01.
- **Role / level:** ML engineer, applied scientist, data scientist, AI product engineer, or backend/full-stack + AI candidate in an applied-ML or ML-system-design round. Mid-level for the end-to-end lab; senior/staff stretch for the ship/no-ship memo and monitoring gates.
- **Prerequisites:** Basic probability and classification metrics (confusion matrix, precision/recall, PR-AUC intuition); logistic regression and decision trees at a conceptual level; comfort reading JavaScript/Node ESM; basic statistics (bootstrap, calibration, PSI). No NumPy/pandas/scikit-learn/XGBoost, deep learning, GPU, or internet needed.
- **Time budget:** 2.5–4 hours.
- **Commands (from repo root, Node v22.22.1):**

```bash
node --test labs/ai/classical-ml-baseline/tests/*.test.mjs
node labs/ai/classical-ml-baseline/src/run-baseline.mjs
node labs/ai/classical-ml-baseline/src/run-leaky.mjs
```

- **Expected results (documented in README; pinned under `expected/`):**
  - Tests: **92/92 pass**, 0 fail/skip/cancelled/todo (roughly 15–25 s). Suite breakdown: data 12, split 11, preprocess 10, metrics 8, threshold 8, models 8, evaluate 4, drift-slices 9, run 13, broken 9.
  - `run-baseline.mjs`: prints the frozen-protocol report (`expected/summary.txt`; `--json` matches `expected/report.v1.json`). Header: `classical-ml-baseline | frozen-eval-v1 | SYNTHETIC DATA — not a production benchmark`; rows `1261 | train=678 validation=219 test=364`; prevalence `train=8.4% validation=11.0% test=15.1%`; account/near-dup grouping kept whole; trivials plus LR/GBDT in the baseline table; ends with the error-slice summary and the memo pointer (`memo/REFERENCE-MEMO.md`).
  - `run-leaky.mjs`: prints the **invalid-evidence** diagnostics (`expected/leaky-summary.txt`; `--json` matches `expected/leaky-report.v1.json`): random row split, leakage, target encoding, and test-tuned threshold optimism. Use it only for the negative-case diagnosis exercise; the ship/no-ship memo must cite the frozen-protocol report.
  - Deliverable: reproducible baseline run, held-out metrics with uncertainty, confusion matrix at the operating point, error-slice memo, and a ship/do-not-ship recommendation.
- **What it proves / does not prove:** proves the frozen protocol, metrics, threshold policy, and leaky diagnostics are deterministic and hand-checkable; does **not** provide production evidence or a real benchmark (data are synthetic and parameters are illustrative).

## LP-02 — From-scratch DL/LLM mechanics lab

- **Path / README:** `labs/ai/dl-llm-mechanics/` · `labs/ai/dl-llm-mechanics/README.md` · `KNOWN_ANSWERS.md`
- **Cases:** LP-02.
- **Role / level:** ML/AI engineer, applied scientist, LLM inference/platform engineer, research engineer, or strong full-stack + AI candidate in implementation/mechanics rounds. Mid-level (2–5 years) and up.
- **Prerequisites:** Node v22.22.1 built-ins; chapter sections on softmax, attention/KV, gradients, optimizers, memory; comfort with basic linear algebra/calculus/probability. No ML library, GPU, or network.
- **Time budget:** 3–4 hours.
- **Commands:**

```bash
node --test labs/ai/dl-llm-mechanics/tests/*.test.mjs
node labs/ai/dl-llm-mechanics/src/report.mjs
node labs/ai/dl-llm-mechanics/src/report.mjs --json
```

- **Expected results (README; pinned `expected/summary.txt` and `expected/report.v1.json`):**
  - Tests: **71/71 pass** (roughly 3–4 s): tensor 8, softmax 6, attention 9, gradient 8, optimizer 6, memory 7, tokenizer 8, decoding 7, broken 7, report 5.
  - `report.mjs` (about 0.2–0.4 s) prints the pinned known-answer report. Highlights: softmax `[1000,1001] -> [0.268941, 0.731059]` finite (naive exp overflows to NaN); causal attention hand check and `KV reuse matches full attention: true`; gradient check `passed=true` with max abs error ~`1.7e-11`, while the missing-`1/N` broken gradient fails (`maxAbs=0.921`); XOR loss `0.731 -> 0.009`; SGD/Adam known steps and a broken Adam step; illustrative 6.71B-style memory arithmetic (`107.28 GB / 99.91 GiB` training state, KV/attention figures, 80 GB budget exceeded); tokenizer 13/13 round-trips; all 12 decoding fixtures match; five broken implementations listed for diagnosis.
  - Deliverable: unit-test evidence, hand-checked examples, memory arithmetic with units, and a buggy-implementation diagnosis. All values are synthetic fixtures/arithmetic; see `KNOWN_ANSWERS.md`.
- **What it proves / does not prove:** proves the toy mechanics and contracts; does **not** measure hardware, real kernels, or production throughput.

## LP-03 — Evaluation statistics and judge-calibration lab

- **Path / README:** `labs/ai/eval-statistics/` · `labs/ai/eval-statistics/README.md`
- **Cases:** LP-03.
- **Role / level:** Evaluation engineer, applied scientist, ML/AI engineer, or AI quality/safety lead; intermediate (L2) and above. A measurement-and-judgment exercise, not proof-writing.
- **Prerequisites:** Node v22.22.1 built-ins; comfort with proportions, sampling error, confidence intervals, and bootstrap intuition; precision/recall, class imbalance, kappa, calibration, and pass@1 from [Evaluation & Metrics](../content/ai-evaluation.md).
- **Time budget:** 60–75 minutes.
- **Commands:**

```bash
node labs/ai/eval-statistics/fixtures/generate-fixture.mjs --check
node labs/ai/eval-statistics/run.mjs
node labs/ai/eval-statistics/run.mjs --json
node labs/ai/eval-statistics/wrong-methods.mjs
node labs/ai/eval-statistics/wrong-methods.mjs --json
node --test "labs/ai/eval-statistics/**/*.test.mjs"
```

- **Expected results (README; pinned under `expected/`):**
  - Tests: **33/33 pass** on the documented command (the README documents the full command, fixture check and suite roles; 33 is the observed total). `run.mjs` matches `expected/report.v1.txt` and `--json` matches `expected/sample-output.v1.json`; `wrong-methods.mjs` matches `expected/wrong-methods.v1.txt`/`.json`; `generate-fixture.mjs --check` verifies the fixture against the seeded generator without writing. Unknown flags exit `2`; `--help` prints usage.
  - Clean quality: A `0.8143`, B `0.8190`, B − A `+0.0048`; 95% intervals for B − A: naive IID `[-0.0692, 0.0788]`, paired item `[-0.1095, 0.1095]`, tenant cluster `[-0.1053, 0.0957]` — all include 0.
  - Hidden slice regression: code B `0.5818` vs A `0.7636` (diff `-0.1818`), below the `0.75` floor, masked by short-factual (`0.9750`) and multi-step (`0.8267`) slices.
  - Contamination flips the gate: all-items B − A `+0.0792` vs clean `+0.0048`; pooled IID all-items `[0.0082, 0.1501]` excludes 0 while paired/cluster include 0; the contaminated subset shows `+0.6000` with zero-width intervals (a leakage red flag). Clean non-inferiority lower bound `-0.1053` fails the `-0.02` margin; all-items `-0.0091` would pass.
  - Judges: `v1` accuracy `0.7813`, kappa `0.4650`, leniency `-0.1354`; `v2` accuracy `0.8333` (higher) but kappa `0.2836` (lower), leniency `+0.1667`, worst on code `+0.2857`; `v2` rates B's clean code `0.9091` vs sample pass@1 `0.5818`.
  - Release decision: **`keep-current`** — B blocked by `sliceQuality`, `nonInferiority`, `latency`, `safety`; A clears incumbent gates. `wrong-methods.mjs` prints the uncertainty table and four shortcut examples (pooled IID, pooled slices, ignoring contamination, trusting judge v2). All numbers are synthetic fixture values.
- **What it proves / does not prove:** proves the statistics and gate logic on a fixed synthetic fixture; does **not** repair leakage, missing coverage, noisy labels, an invalid judge, rare safety events, or production tails.

## LP-04 — RAG baseline and broken-trace debugging

- **Path / README:** `labs/ai/rag-debugging/` · `labs/ai/rag-debugging/README.md`
- **Cases:** LP-04.
- **Role / level:** AI/LLM Engineer, Applied Scientist, Full-stack + AI; L2 — implement/diagnose.
- **Prerequisites:** Read the RAG chapter's retrieval/rerank/context pipeline and the Evaluation chapter's separated retrieval/generation metrics; Node v22.22.1 built-ins; run from repo root. No installs/network/wall-clock assertions.
- **Time budget:** 60–75 minutes.
- **Commands:**

```bash
node --test labs/ai/rag-debugging/tests/*.test.mjs
node labs/ai/rag-debugging/run.mjs
node labs/ai/rag-debugging/run.mjs --json
```

- **Expected results (README; pinned `expected/report.v1.txt` and `expected/eval.v1.json`):**
  - Tests: **16/16 pass** (about 0.7 s): ranking, answer facts, ACL canary, conflict, abstention, citation validation, attribution, determinism, CLI golden output. Unknown args exit `2` with usage.
  - `run.mjs` prints the fixture report byte-for-byte: `corpus: 11 documents (tenants: acme, globex), 10 labeled queries`. Metrics across `broken / filtered-only / fixed`:
    - context recall@2 (answerable) `1 / 1 / 1`; context MRR `0.9286 / 1 / 1`; answer fact accuracy `0.7143 / 0.8571 / 1`; abstention accuracy `0.8 / 1 / 1`.
    - conflict surfaced `0/1 / 0/1 / 1/1`; forbidden-leak queries `3 / 0 / 0`; unauthorized docs in context `2 / 0 / 0`; stale/deleted docs in context `2 / 0 / 0`; unsupported citations `3 / 0 / 0`; queries with failures `5 / 1 / 0`.
    - Broken-config attribution by first causal layer: `q-refund-window` and `q-deleted-promo` → `status-filter`; `q-conflict-retention` → `conflict-detection`; `q-unauthorized-globex` and `q-globex-sla` → `authorization-filter`.
  - The fixed config is reached in two reviewed steps: (1) tenant ACL + active-only filtering before context assembly; (2) conflict detection + citation validation. Retrieval is measured over authorized, active context only; answer/citation quality is reported separately from policy invariants.
- **What it proves / does not prove:** proves the executable control flow, policy filters, citation checks, metrics, and first-causal-layer attribution around a deterministic extractive answer stub; the corpus, tenants, secrets, and expectations are synthetic; the "dense" scorer is a fake bag-of-words stand-in and the answer stub is not an LLM, so the lab says nothing about fluency, entailment, or a real embedding model.

## LP-05 — Agent fault-injection lab

- **Path / README:** `labs/ai/agent-fault-injection/` · `labs/ai/agent-fault-injection/README.md`
- **Cases:** LP-05.
- **Role / level:** AI/LLM engineer, applied AI engineer, or platform engineer owning tool-using agents in production; intermediate (comfortable with ESM and distributed failure concepts; no prior distributed-systems course required).
- **Prerequisites:** Node v22.22.1 built-ins (`node:test`, `node:assert`, `node:crypto`); no install/network; useful background in idempotency keys, write-ahead/checkpoint durability, at-least-once delivery + dedupe, and leases/fencing tokens.
- **Time budget:** 30–40 min read/run/traces + 45–60 min code/rubric (+30–45 min extension).
- **Commands:**

```bash
node --test labs/ai/agent-fault-injection/tests/*.test.mjs
node labs/ai/agent-fault-injection/run.mjs
node labs/ai/agent-fault-injection/run.mjs --json
diff <(node labs/ai/agent-fault-injection/run.mjs --json) labs/ai/agent-fault-injection/fixtures/expected-summary.json
```

- **Expected results (README; golden summary in `fixtures/expected-summary.json`):**
  - Tests: **14/14 pass**, 0 fail (3 scenario/golden tests + 11 unit tests; scenario tests assert all 146 checks).
  - `run.mjs` exits 0 and ends: `Summary: 14 scenarios, 14 passed, 0 failed; 14 effects; 15 downstream calls; 146/146 checks passed.` / `RESULT: PASS`. The 14 scenarios cover happy path, identical legitimate rewards, prompt injection/unauthorized calls, approve/reject/edit/scoped, timeout-after-commit, not-committed timeout, crashes before/after intent and after commit before checkpoint, duplicate delivery, and lease-expiry/fencing.
  - `--json` golden diff is empty. Shared invariants: one effect per completed intent, zero effects for non-completed intents, 1:1 effects/completed intents with unique keys, keys derived from intent ids, strictly increasing fencing tokens, no `SENT`/`UNKNOWN` intent left at scenario end.
  - Deliverable: trace lines for each failure/recovery path, the golden summary, unit-test evidence, and an explanation of why two identical authorized actions yield two effects while retries of one intent reuse its key.
- **What it proves / does not prove:** proves the harness contracts against a fake model, fake downstream, in-memory intent ledger, and simulated crash windows; it is a simulation, not a production durability guarantee.

## LP-06 — Inference measurement and scheduling simulator

- **Path / README:** `labs/ai/inference-simulator/` · `labs/ai/inference-simulator/README.md`
- **Cases:** LP-06; executable companion for AP-25 (unknown-output/fan-out scheduling) and AP-26 (quality-aware cascades and benchmark uncertainty).
- **Role / level:** Inference/platform, ML systems, or applied-scientist candidates (mid-to-senior) reasoning about KV budgets, unknown output lengths, continuous batching, fan-out, fair queueing, and timeout-inclusive goodput.
- **Prerequisites:** Case 1 in [Inference System Design](../content/ai-inference-system-design.md) (mean prompt 1,340, output 405, held 1,542.5 tokens, 320 KiB/token aggregate, 35 GB KV per GPU at TP=4), basic TTFT/TPOT/ITL/goodput vocabulary, and enough JavaScript to read an event loop. Node v22.22.1 built-ins only; no network/GPU/hosted model.
- **Time budget:** 15 min to run/read tables + 45–75 min for rubric questions and scenario probing.
- **Commands:**

```bash
node labs/ai/inference-simulator/run.mjs --scenario all        # S1-S4 tables + summary
node labs/ai/inference-simulator/run.mjs --scenario S1         # reservation policies
node labs/ai/inference-simulator/run.mjs --scenario S2         # best-of-N fan-out
node labs/ai/inference-simulator/run.mjs --scenario S3         # fairness / deadlines / shed
node labs/ai/inference-simulator/run.mjs --scenario S4         # Case-1-style summary
node labs/ai/inference-simulator/run.mjs --scenario basic      # hand-checkable golden trace
node labs/ai/inference-simulator/run.mjs --scenario all --json
node labs/ai/inference-simulator/run.mjs --scenario S1 --seed 7
node --test labs/ai/inference-simulator/tests/*.test.mjs       # 27 tests
```

- **Expected results (README; exact values pinned in `fixtures/golden/expected-digest.json` and `fixtures/golden/basic-trace.json`; all SIMULATED):**
  - Tests: **27/27 pass** (~2 s). Flags: `--scenario <all|S1|S2|S3|S4|basic>` (default `all`), `--json`, `--seed <n>` (default 0; offsets trace seeds, does not change scenario config), `--help`; `--json` prints only JSON.
  - S1 (pool 34,000, reservation policies): `base/P0-oracle` goodput `0.9753` (79/81), TTFT p50/95/99 `248/1,094/3,247` ms, KV high-water `30,360 (89.3%)`; `base/P1-mean` goodput `0.9877` (80/81), KV `33,558 (98.7%)`, 7 under-reserved; `stress/P1-mean` goodput `0.7903` (49/62), KV `34,003 (100.0%)`, 1 preemption, 19 under-reserved; `stress/P3-cap` goodput `0.4194` (26/62) at KV `22,262 (65.5%)`; `stress/P4-incremental` goodput `0.5968` (37/62), 22 preemptions on 14 requests, 62 under-reserved; `stress/P5-quantile-incremental` goodput `0.8710` (54/62), 6 preemptions on 3 requests.
  - S2 (pool 120,000, best-of-N fan-out): `independent-wait-all` goodput `0.375` (3/8), KV `67,964 (56.6%)`; `shared-early-exit` goodput `1.000` (8/8), KV `14,474 (12.1%)`, 8 exits; TTFT p95 `8,264` ms independent vs `567` ms shared.
  - S3 (pool 8,000, fairness/deadlines/shed): request-count goodput `0.2286` (40/175), 21 timeouts, max waits `3,415/11,775` ms; branch-weighted `0.4286` (75/175), 35 timeouts; branch-weighted-shed-early `0.4400` (77/175), 0 timeouts, 30 sheds; EDF `0.6057` (106/175), 21 timeouts; `request-count-first-branch` goodput `0.4114` (72/175), KV `8,037 (100.5%)`, 10 transient overflow events, 10 preemptions on 7 requests.
  - S4 summary: goodput `0.9524` (100/105; 2.955/s), 4 timeouts + 1 TTFT-SLO miss; TTFT committed p50/p95/p99 `335.2/1,417.2/1,659.3` ms; ITL per branch `5.4/21.2/21.3` ms; total p50/p95 `4,148.5/11,795.7` ms; KV high-water `42,348` tokens = `13.88 GB` aggregate = `3.47 GB/GPU-equiv` (88.2% of 48,000); goodput by class chat `1.0`, long-context `0.5` (4 timeouts), long-output `1.0`.
  - Deliverable: reproducible TTFT/ITL distributions, timeout-inclusive goodput, KV high-water, starvation/fairness measurements, a seed/rollback sensitivity comparison, and a residual-limitations note.
- **What it proves / does not prove:** proves the simulated scheduling/measurement invariants and assumption accounting; it is **not** a load test, kernel benchmark, or hardware measurement, and it omits real kernels, cache eviction, retries, speculative decoding, and selector calibration.

## LP-07 / AP-17 — MCP identity and streaming-resilience lab

- **Path / README:** `labs/ai/mcp-identity-streaming/` · `labs/ai/mcp-identity-streaming/README.md`
- **Cases:** LP-07 + AP-17.
- **Role / level:** AI/LLM platform engineer, agent infrastructure/backend engineer, security-minded full-stack + AI engineer, applied AI engineer owning MCP integrations; mid-level to senior (protocol plumbing is approachable; authorization/audit/delegation reasoning is staff-level).
- **Prerequisites:** Node v22.22.1 (validated; Node 20+ likely works); run from the repo root; no install step, env vars, or network calls. Read the MCP chapter's protocol/authorization sections. The lab models the `2025-06-18` handshake line with `2025-11-25` step-up behavior and labels revision-specific choices; re-verify wire details against the current spec before claiming provider/spec behavior.
- **Time budget:** 90–120 minutes.
- **Commands:**

```bash
node --test labs/ai/mcp-identity-streaming/tests/*.test.mjs
node labs/ai/mcp-identity-streaming/run.mjs
```

- **Expected results (README):**
  - Tests: **61/61 pass**, 0 fail/skip (~1–2 s). Suites cover auth, broken negative controls, lifecycle, primitives, streaming.
  - `run.mjs` exits 0 and prints the deterministic evidence run; the final line must be `OK — all demo expectations passed. See README.md for rubric, evidence and residual limitations.` Key expectations: unauthenticated `initialize` → HTTP 401 with `WWW-Authenticate` resource metadata; PKCE S256 challenge length 43; token `sub=user:alice`; `tools/list` returns six tools; structured `get_ticket` content validated against `outputSchema`; approval bound to exact argument hash + idempotency key; `update_ticket` gets `403 insufficient_scope` missing `tickets:write`, step-up consent adds it and retry succeeds with one downstream effect; revocation → `auth_required`, no tool execution/downstream call; no inbound MCP token forwarded downstream and no raw token in audit; timeout cancel, drop/replay, duplicate final response, and cancel-after-commit behave as specified; roots boundary, elicitation, sampling, and subject+actor audit pass; two token-passthrough/audience negative controls behave as expected.
  - Deliverable: contract tests, no-token-passthrough and revocation evidence, subject+actor audit trail, stream-state assertions, and residual limitations.
- **What it proves / does not prove:** proves the in-process simulated server/client controls and contracts; it is not a live network, credential, or hosted-model test and does not claim to implement every current MCP revision.

## LP-08 / AP-18 — Defensive sandbox incident drills

- **Path / README:** `labs/ai/sandbox-drills/` · `labs/ai/sandbox-drills/README.md`
- **Cases:** LP-08 + AP-18.
- **Role / level:** AI/agent platform engineer, security-minded backend engineer, ML infrastructure engineer, or SRE/incident-response engineer supporting code-execution agents. Mid-level for path/process/artifact controls; senior/staff for egress pinning, metadata/credential design, isolation tradeoffs, and residual-risk sign-off.
- **Prerequisites:** Read the Agent Harness note's security-isolation and sandbox-assurance sections; comfort with POSIX paths/symlinks, DNS/IP basics, processes/signals, and `node:test`; no Docker/VM administration required. Node v22.22.1; no installs/network. The live process-group test uses real OS processes and timers (POSIX; skipped on Windows).
- **Time budget:** 80–105 minutes.
- **Commands:**

```bash
node --test labs/ai/sandbox-drills/tests/*.test.mjs
node labs/ai/sandbox-drills/drill-report.mjs
```

- **Expected results (README):**
  - Tests: **31/31 pass** on POSIX (0 fail/skip/cancelled/todo; ~5 s including the live process-group test; 2 live tests on Windows reported skipped). Suite breakdown: path-traversal 5, egress-dns 5, metadata-secrets 3, artifact-export 3, process-limits 4, process-group-live 2, broken 5, assurance-record 4.
  - `drill-report.mjs` prints the synthetic containment report: `egress/DNS/metadata drills contained: 17/17`; `path/symlink drills contained: 9/9`; `artifact-export drills contained: 7/7`; process drills `spawned=3/3, 4th=denied:process_limit, cleanup killed=3, remaining=0`; memory drills `first=spawned 200MB, over=denied:memory_limit (used=200+requested=100 > 256), small=spawned 20MB, cleanup killed=2, remaining=0`; `residual risks recorded: 13; required host/runtime controls: 12; isolation options compared: 4 (reviewed 2026-12-24)`; live local POSIX process-group cleanup evidence is `tests/process-group-live.test.mjs`.
  - For `deny_redirect_to_metadata`, `transport_conns=1` is the allowlisted first hop; the redirect target is re-evaluated and denied, and the transport never sees the metadata hop.
  - Deliverable: containment tests, full process cleanup evidence, denied-egress proof, resource ceilings, residual-risk record, and an explanation of residual sandbox risk.
- **What it proves / does not prove:** proves the policy/containment model against a disposable mock sandbox; host controls, real container/microVM isolation, and production credential systems remain residual risks documented in the lab.

## CP-10 — Coding fragments self-test lab

- **Path / README:** `labs/ai/coding-fragments/` · `labs/ai/coding-fragments/README.md`
- **Cases:** CP-10.
- **Role / level:** AI/ML engineer, applied scientist, LLM platform/backend engineer, or full-stack + AI candidate in a coding-heavy loop. Algorithms sections at entry-to-mid level; retry/idempotency section is mid-to-senior.
- **Prerequisites:** Comfort reading JavaScript arrays/objects and Python/NumPy (chapter excerpts use Python 3.10+ syntax); basic probability; the chapter section for each fragment; no prior Node test-runner experience needed. Node v22.22.1 built-ins.
- **Time budget:** 60–90 minutes.
- **Commands:**

```bash
node --test labs/ai/coding-fragments/tests/*.test.mjs
# single suites while studying one fragment:
node --test labs/ai/coding-fragments/tests/retry.test.mjs
node --test labs/ai/coding-fragments/tests/metrics.test.mjs
```

- **Expected results (README):**
  - Tests: **70/70 pass** (~1–2 s): split 6, metrics 11, retrieval 6, batching 5, softmax 7, retry 30, broken 5. No evidence CLI; the assertions and fixtures are the artifact.
  - Contracts pinned: deterministic split partitions and half-even sizes; confusion-matrix/p/r/f1 and macro/micro/weighted semantics with zero-denominator and invalid-label cases; cosine top-k order/ties/errors; item batching/token-budget packing/oversized rejection; shift-invariant stable softmax and fully-masked rejection; deadline/per-attempt budgets, max attempts, backoff+jitter, Retry-After, cancellation, and the POST retry contract matrix.
  - Deliverable: run the suites, diagnose `src/broken.mjs` against `src/`, add one new edge case or fixture, and write the short retry/idempotency answer with residual limitations.
- **What it proves / does not prove:** proves the teaching implementations satisfy the documented contracts under deterministic fake transport/clock/RNG; it is not a live HTTP or production client, and its tokenizer is a Unicode-aware teaching approximation, not a model tokenizer.

## CP-39 — Inference load-test lab

- **Path / README:** `labs/ai/inference-load-test/` · `labs/ai/inference-load-test/README.md`
- **Cases:** CP-39.
- **Role / level:** Inference engineer, ML platform/infrastructure engineer, production AI engineer, or solutions/forward-deployed architect; mid-level through senior. A measurement-methodology exercise, not a kernel or scheduler implementation.
- **Prerequisites:** Node v22.22.1 built-ins; familiarity with TTFT, TPOT/ITL, end-to-end latency, Little's Law, and goodput from [Life of an LLM Call](../content/ai-inference-life-of-a-call.md), [Napkin Math](../content/ai-inference-napkin-math.md), and [Observability & Profiling](../content/ai-inference-observability-profiling.md); terminal + JSON viewing. GPU optional and out of scope; the lab never calls a model.
- **Time budget:** 45–60 minutes.
- **Commands:**

```bash
node --test labs/ai/inference-load-test/loadgen.test.mjs
node labs/ai/inference-load-test/loadgen.mjs --mode open --trace labs/ai/inference-load-test/fixtures/sample-trace.json
node labs/ai/inference-load-test/loadgen.mjs --mode open --trace labs/ai/inference-load-test/fixtures/sample-trace.json --rate 0.2
node labs/ai/inference-load-test/loadgen.mjs --mode closed --trace labs/ai/inference-load-test/fixtures/sample-trace.json --concurrency 2 --think-ms 0
node labs/ai/inference-load-test/sample-suite.mjs
node labs/ai/inference-load-test/sample-suite.mjs | diff -u labs/ai/inference-load-test/expected/sample-output.v1.json -
node labs/ai/inference-load-test/loadgen.mjs --help
```

- **Expected results (README; synthetic sample output pinned in `expected/sample-output.v1.json`, seed 42, jitter 0, SLO TTFT <= 2,000 ms and TPOT <= 60 ms):**
  - Tests: **12/12 pass**. `sample-suite.mjs` diff against the versioned expected file is empty. `--help` prints usage, including offered-rate and concurrency definitions.
  - Four sample scenarios: `open-trace-0.1rps` offered 0.100/s → achieved 0.089993/s, in-SLO 4/12, goodput 0.029998/s, TTFT p50/p95 13,071/25,691 ms, max in flight 4; `open-fixed-0.05rps` offered 0.050/s → achieved 0.050000/s, in-SLO 10/12, goodput 0.041667/s, TTFT 67/5,527 ms, max in flight 2; `open-fixed-0.20rps` offered 0.200/s → achieved 0.095256/s (48% of offered), in-SLO 1/12, goodput 0.007938/s, TTFT 30,703/63,499 ms, max in flight 8; `closed-concurrency-2` emergent 0.095256/s, in-SLO 1/12, goodput 0.007938/s, TTFT 7,611/25,527 ms, max in flight 2.
  - Hand-check: `prefill = 800 × 0.08 = 64 ms`; `TTFT = 0 + 64 + 3 = 67 ms`; `TPOT = 25 ms`; end-to-end = `67 + 299 × 25 + 2 = 7,544 ms`. Open 0.20 rps and closed concurrency 2 complete 12 requests in the same 125.976 s but have different tails (TTFT p95 63,499 vs 25,527 ms): coordinated omission and why the arrival process must be reported. None of this is a real benchmark.
  - Deliverable: short memo with the reproduction table, one hand-check, offered vs achieved rates, and limitations.
- **What it proves / does not prove:** proves the measurement boundaries and generator behavior on a deterministic toy model; does not model Poisson/bursty arrivals, retries, cancellations, timeouts, failures, or real hardware.

## AP-15 — Durable streaming and event-sourced resume lab

- **Path / README:** `labs/ai/durable-streaming/` · `labs/ai/durable-streaming/README.md`
- **Cases:** AP-15.
- **Role / level:** AI/agent platform engineer, backend/distributed-systems engineer on an LLM product, ML infrastructure engineer, senior AI engineer owning run orchestration; mid-level to senior (cancellation/unknown-outcome/recovery reasoning is staff-level signal).
- **Prerequisites:** Read the Agent Harness note's *Execution loop*, *Security isolation*, *Resumability and idempotency*, and *Streaming & durable execution* sections; comfort with JavaScript objects/Maps and synchronous control flow; basic idempotency-key and at-least-once delivery ideas; no prior `node:test` experience. Node v22.22.1 built-ins.
- **Time budget:** 75–105 minutes.
- **Commands:**

```bash
node --test labs/ai/durable-streaming/tests/*.test.mjs
node labs/ai/durable-streaming/demo.mjs
```

- **Expected results (README; deterministic fake executor/event store/clock):**
  - Tests: **49/49 pass** (~1–2 s): duplicate-delivery 8, fragmented-args 8, unknown-outcomes 6, cancellation 6, recovery 4, reconnect-replay 6, late-events 5, broken 6.
  - `demo.mjs` prints a 26-event trace for `refund_and_notify`, a disconnect/replay, and a commit-before-checkpoint recovery. Key lines: `run run_refund_01: status=completed, effects=2`; client disconnects at cursor 11; heartbeat last_seq=26 → `replay_needed`; reconnect cursor 11 → 26, pages=4, received=15, duplicates=0; client status=completed, calls=2, intents=2, assembly_gaps=0, integrity_errors=0; effects=2; intents `call_refund_a=COMPLETED, call_refund_b=COMPLETED`. After the simulated crash after external commit: `after crash: effects=1, terminal=false, intent_a=SENT`; client stream resume only leaves effects at 1 and executes no tool; durable run resume reaches `status=completed, effects=2`, `reconcile_calls=1`; client catches up to cursor=26 with reconciled `call_refund_a`.
  - Deliverable: persisted intent/outbox evidence, authoritative final state, one-effect-per-intent proof, replay/reconciliation traces, and client-vs-durable resume contrast.
- **What it proves / does not prove:** proves the in-process event-sourced harness and stream-client contracts; runs only synthetic plans and fake effects (no real payments, queues, networks, or model calls).

## AP-16 — Context and memory engineering lab

- **Path / README:** `labs/ai/context-memory/` · `labs/ai/context-memory/README.md`
- **Cases:** AP-16.
- **Role / level:** AI/agent platform engineer, applied AI engineer, ML infrastructure engineer, or product/security-minded engineer owning agent memory or personalization; mid-level for slot accounting/cache keys and up to staff for provenance/erasure/tenant isolation.
- **Prerequisites:** Read the Agent Harness note's context/memory sections; Node v22.22.1 built-ins; basic idea of slot/token accounting and cache keys. No installs/network.
- **Time budget:** 80–115 minutes.
- **Commands:**

```bash
node --test labs/ai/context-memory/tests/*.test.mjs
node labs/ai/context-memory/simulate.mjs
```

- **Expected results (README; synthetic six-question/five-session fixture; table pinned by `tests/long-horizon.test.mjs`):**
  - Tests: **44/44 pass** (~1–2 s): slot-accounting 9, supersession 7, compaction-provenance 4, ttl-deletion-artifacts 5, tenant-cache 6, memory-evals 6, long-horizon 7.
  - `simulate.mjs` prints assumptions and the pinned comparison: `no_long_term_memory` quality 3/6, tokens 1,190, input $0.002975, avg 249.17 ms; `summary_only` 2/6, 1,238, $0.003095, 278.17 ms; `memory_tight` 2/6, 1,062, $0.002655, 263.50 ms; `memory_standard` 6/6, 1,538, $0.003845, 303.17 ms; `memory_wide` 6/6, 2,603, $0.006507, 391.92 ms. (Input price `$2.5/1M` tokens, 2,000 tok/s synthetic prefill, 150 ms fixed step, 25 ms memory lookup; window 4096, output reserve 512.)
  - Negative results documented: summary-only costs more and answers less than baseline (summaries are non-authoritative); a 48-token memory budget fits no memory item while compaction still drops history; over-retrieval (`memory_wide`) roughly doubles cost/latency with no quality gain. Per-question outcomes show `q_addr_s2` and `q_order_s4` and `q_tone_s5` failing on baseline and passing with standard memory.
  - Deliverable: slot-accounting manifest, quality/cost/latency curve, supersession/TTL/deletion/tenant-cache evidence, and limitations.
- **What it proves / does not prove:** proves the memory accounting, provenance, supersession, deletion, cache-isolation, and eval contracts on synthetic data; no real users, model calls, or provider prices.

## AP-19 — Multi-agent coordination lab

- **Path / README:** `labs/ai/multi-agent-coordination/` · `labs/ai/multi-agent-coordination/README.md`
- **Cases:** AP-19.
- **Role / level:** AI/LLM engineer, agent-platform or orchestration engineer, backend engineer on agent systems, staff/principal candidates designing multi-agent or tool-heavy workflows; mid to senior (accounting/failure-mode judgment is staff-level).
- **Prerequisites:** Read the multi-agent, orchestration, task/artifact contracts, budgets/permissions, cancellation, join, shared-state, and correlated-verifier sections of `content/ai-agents-workflows.md` (Agent Harness is useful background); Node v22.22.1 built-ins; comfort reading small ESM modules and basic arithmetic; no prior multi-agent framework or Node test-runner experience.
- **Time budget:** 90–130 minutes.
- **Commands:**

```bash
node labs/ai/multi-agent-coordination/src/run-experiment.mjs
node labs/ai/multi-agent-coordination/src/run-experiment.mjs --json
node labs/ai/multi-agent-coordination/src/run-experiment.mjs --seed 7
node --test labs/ai/multi-agent-coordination/tests/*.test.mjs
```

- **Expected results (README; default experiment seed 20261224, 20 tasks × 4 fields = 80 field verdicts; pinned in `fixtures/expected-report.txt`):**
  - Tests: **41/41 pass** (~1–2 s): `coordination.test.mjs` 23 (budget attenuation/reservation/release/deadline, cancellation propagation, fencing/dedupe/conflict, required/optional joins); `experiment.test.mjs` 18 (determinism, pinned suite/headlines, common random numbers, verifier-independence subset, straggler/budget behavior, accounting identities, fixtures/CLI).
  - Default experiment headline (verified: single-agent verified 50.0%, false accepts 45.0%, unverified 5.0%, mean cost 12.06, mean 10,280 tokens, 8.9 calls, 5,340 ms, p95 6,000 ms; coordinated-independent 80.0% verified, 10.0% false accepts, 10.0% unverified, cost 14.38; coordinated-correlated 75.0%, 15.0%, cost 14.25; coordinated-straggler 70.0%, 5.0%, 25.0% unverified, cost 12.87; coordinated-tight-budget 65.0%, 10.0%, 25.0% unverified, cost 13.75). Stop reasons: single-agent `verified=19, verification_failed=1`; tight-budget `repair_budget_exhausted=5, verified=15`; straggler `join_timeout=4, verified=15`; correlated `verification_failed=2, verified=18`. `--json` adds per-task traces and assumptions.
  - All parameters are invented/simulated: not a benchmark or provider measurement. Deliverable: experiment report, one hand-checked task, mechanism drills, two changed-constraint exercises, and a "when would I coordinate?" answer with assumptions/limits.
- **What it proves / does not prove:** proves budget/cancellation/fencing/join/accounting mechanics and the synthetic experiment's determinism; does not model concurrent writers or duplicate delivery (covered by drills), and its cost/latency/token values are not real.

## AP-20 — LangGraph in production lab

- **Path / README:** `labs/ai/langgraph-production/` · `labs/ai/langgraph-production/README.md`
- **Cases:** AP-20.
- **Role / level:** Senior/staff AI platform or backend engineer, AI system-design candidate, or applied engineer owning agent workflows with side effects. Senior to staff for authorization/idempotency/recovery reasoning; mid-level can run tests and inspect graph/state.
- **Prerequisites:** Read the LangChain note's version-pinned example guide and appendix; Node v22.22.1; comfort with JavaScript/ESM, graph/state concepts, and side-effect protocols. No package install required: the lab ships a documented adapter mirroring the pinned API surface (`@langchain/langgraph@1.8.2`, `@langchain/core@1.5.7`, `@langchain/langgraph-checkpoint@1.2.3`, `langchain@1.6.14`, snapshot 2026-12-24); runtime/model/payment/persistence are adapted or simulated.
- **Time budget:** 90–120 minutes.
- **Commands:**

```bash
node --test labs/ai/langgraph-production/tests/*.test.mjs
node labs/ai/langgraph-production/demo.mjs
```

- **Expected results (README):**
  - Tests: **34/34 pass**: typed-tools 6, state-reducers 5, policy-authorization 7, checkpoint-interrupt 9, stream-durable 5, provider-differences 2.
  - `demo.mjs` prints the deterministic six-scenario demo (SIMULATED/ADAPTED runtime, no network or real provider): auto-approved small refund (dispatches=1, ledger intent_recorded → dispatch → committed); high-value refund with human approval (before approval: `status=interrupted`, `dispatches=0`, `ledger=0`; after approve `dispatches=1`; duplicate resume `duplicate=true`, still 1 dispatch); crash after refund commit before checkpoint (`execute_audit=refund_replayed`, 1 dispatch); crash after provider commit before ledger record (`execute_audit=refund_reconciled`, `provider_lookups=2`, 1 dispatch); crash after write-ahead intent before dispatch (intent reused, 1 dispatch); model says approve with 0.99 confidence on a shipped/ineligible order → denied by policy, 0 dispatches. Provider-differences matrix covers `openai, anthropic, google-gemini, vllm-self-hosted` (sources accessed 2026-12-24; see README and fixtures).
  - Deliverable: state/permission diagram, crash-matrix evidence, checkpoint/interrupt and stream-vs-durable tests, and residual-limitations note (adapter vs verbatim package path).
- **What it proves / does not prove:** proves the graph/policy/idempotency/checkpoint/streaming logic and pinned provider differences; framework runtime/provider/persistence are adapted or simulated, so install the exact versions in a scratch project for verbatim provider behavior.

## AP-22 — Structured-output lab

- **Path / README:** `labs/ai/structured-output/` · `labs/ai/structured-output/README.md`
- **Cases:** AP-22.
- **Role / level:** Inference/platform engineer owning structured outputs or reliability; applied AI engineer owning tool/JSON contracts; staff-level system-design candidate. Senior to staff for scheduling/cache/repair reasoning; mid-level can run tests and walk the mask table.
- **Prerequisites:** Read [Constrained & Structured Decoding](../content/ai-constrained-structured-decoding.md) (especially schema→mask, token masks/tries/FSM, compilation caching, streaming partial objects, bounded repair/fallback, load-test section); comfort with JavaScript objects/arrays and JSON; no prior Node test experience. Node v22.22.1 built-ins.
- **Time budget:** 90–120 minutes.
- **Commands:**

```bash
node --test labs/ai/structured-output/test/*.test.mjs
node labs/ai/structured-output/demo.mjs
```

- **Expected results (README; deterministic/simulated):**
  - Tests: **43/43 pass**: compiler 9, mask 6, decode-stream 8, cache-heterogeneous 6, repair 7, load 3, broken 4.
  - `demo.mjs` prints the simulated load report (`SIMULATED structured-output load run`; simulated clock + fixed trace; not throughput): `trace=simulated-structured-output-trace-v1 seed=20261224`; counts `requests=14 valid=7 valid_after_repair=3 final_valid=10 fallback=3 rejected=1 commits=10`; `attempts=19 generated_tokens=280 first_pass_valid=7 first_pass_invalid=6 repairs_attempted=6 repaired_valid=3`; `fallback_among_decoded=0.23076923076923078 fallback_overall=0.21428571428571427 rejected_overall=0.07142857142857142`; compile lookups=14 hits=9 misses=5 warm_compiles=2 run_compiles=4 total_compiles=6 compile_rejected=1 evictions=0 cache_size=6/8; simulated queue values (`cost_ms_per_compile=12 budget_ms=25 max_accepted_wait_ms=22 max_rejected_wait_ms=33 worker_free_at_ms=58`); 14 per-request outcomes (r06 rejected `compile_budget_exceeded`, r07/r09/r12 `valid_after_repair`, r08/r10/r13 `fallback`, others valid).
  - Deliverable: hand-checked mask table, stream/partial-object evidence, cache/repair tests, the simulated outcome counts, and an explicit list of what the toy does not prove (real engine compiler/tokenizer/mask, provider enforcement, latency/throughput/cost, full JSON Schema, speculation, mask-kernel performance).
- **What it proves / does not prove:** proves the toy compiler/mask/cache/repair/streaming invariants and deterministic simulated outcomes; it is not a hardware throughput report or a real-engine validation.

---

## Study-plan mapping

The week-by-week assignments (question IDs, labs, and behavioral evidence) are in [Study Plan & Projects](../content/ai-study-plan.md). At a glance:

| Week | 4-week intensive | 8-week standard |
|---|---|---|
| **W1** | LP-01, LP-02, CP-10 (`split`, `metrics`) | LP-01, CP-10 (`split`, `metrics`) |
| **W2** | LP-03, LP-04, AP-22, CP-10 (`retrieval`) | LP-02, CP-10 (`softmax`, `attention`/batching) |
| **W3** | LP-05, LP-07 or LP-08, AP-15, AP-16, AP-20, AP-19, CP-10 (`retry`) | AP-22, LP-04, CP-10 (`retrieval`) |
| **W4** | CP-39; platform: LP-06 + CP-39 + staff scenarios `ai-production-q26`–`q28` + Design Round 1 | LP-03, LP-04 (complete) |
| **W5** | — | LP-05, LP-07 or LP-08, AP-15, AP-16, AP-19, AP-20 |
| **W6** | — | AP-22 if not done, CP-10 (`retry`), data-centric audit |
| **W7** | — | CP-39; platform: LP-06 + CP-39 + `ai-production-q6`–`q10`, `q26`–`q28` + Design Round 1 |
| **W8** | — | Final verification pass: CP-10 suites, one lab rerun, platform second LP-06/CP-39 seed |

Labs are required evidence in the study plan, not optional extras; every lab row in the weekly assignment tables names the evidence to attach. When a week has more labs than time allows, use the route substitutions in the study plan and the "Substitutions by route" guidance above.

## Conventions, limitations, and maintenance

- **Runtime:** Node v22.22.1 is what the labs were validated on; Node 20+ likely works for most, but only v22.22.1 is documented. No lab requires an npm/pip install; keep it that way for the deterministic baseline.
- **Synthetic/simulated labels:** every fixture, tenant, member, reward, policy, secret, model output, trace, clock time, cost, and latency is invented or simulated unless a README explicitly names a measured source. Do not quote lab numbers as provider or hardware evidence.
- **Determinism:** tests use fixed seeds, simulated clocks, and pinned expected files; no wall-clock assertions (the sandbox lab's live process-group test is the only real-OS exception and is POSIX-only). If a test count or expected output differs, treat it as a contract change: update the lab README, expected files, and this index together.
- **Test commands:** quote the `eval-statistics` glob (`"labs/ai/eval-statistics/**/*.test.mjs"`); `node --test` from inside a lab directory discovers the same tests for labs whose README says so.
- **Not scanned by validate:** `npm run validate` gates the catalog, content, curriculum, and link/hub agreement; it does not run the labs. Run the lab commands from this index (and the QA pass in wave 6) explicitly.
- **Broken artifacts are intentional:** several labs ship `src/broken.mjs` or equivalent negative controls; use them for diagnosis exercises and never cite broken code as reference results.
- **No production-unsafe code:** snippets and harnesses are teaching/simulation code; production claims need the authorization, write-ahead intent, approval, idempotency, recovery, and validation controls the chapters describe (and the labs demonstrate only at their stated scope).
- **Adding or changing a lab:** keep it CPU/mockable, deterministic, Node-built-ins-only unless a dependency is already in the repo, add a README with purpose/role/prerequisites/time budget/exact commands/expected results/rubric/required evidence/limitations, keep at least one broken artifact and one negative result, and update this index and the study plan's weekly mapping.

### Primary references

- [AI Interview Study Plan](../content/ai-study-plan.md) — diagnostics, weekly question/lab mappings, projects, rubric, scorecard.
- [AI Interview Preparation](../content/ai-interview-prep.md) — roadmap, core order, role routes, evaluation/safety/coding threads by project stage.
- Lab READMEs under `labs/ai/<slug>/README.md` — authoritative per-lab commands, expected results, rubrics, and residual limitations.
- [AI Reference Content Review](../docs/ai-reference-content-review.md) section 7 (recommended executable lab pack) and the implementation plan — lab design rules and case mapping.
