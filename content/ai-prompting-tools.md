# Prompting and Tool Use — Interview Guide

Practical patterns for getting reliable behavior from LLMs: prompt structure, structured output, grounding, tool/function calling, safety, versioning, and debugging. Examples are provider-neutral and use JSON-style schemas.

> **Interview framing:** Treat the model as an untrusted, probabilistic component inside a deterministic system. Strong candidates show how they constrain inputs/outputs, validate every tool call, bound retries and cost, and turn failures into saved regression cases.

## Table of Contents
1. [Prompt Anatomy](#prompt-anatomy)
2. [Instruction Hierarchy](#instruction-hierarchy)
3. [Zero-Shot and Few-Shot Prompting](#zero-shot-and-few-shot-prompting)
4. [Structured Outputs and JSON Schema](#structured-outputs-and-json-schema)
5. [Delimiters and Context Packing](#delimiters-and-context-packing)
6. [Grounding and Citation Instructions](#grounding-and-citation-instructions)
7. [Decomposition and Prompt Chaining](#decomposition-and-prompt-chaining)
8. [Deterministic vs Creative Settings](#deterministic-vs-creative-settings)
9. [Prompt Injection Basics](#prompt-injection-basics)
10. [Tool/Function Calling Lifecycle](#toolfunction-calling-lifecycle)
11. [Tool Schema Design](#tool-schema-design)
12. [Argument Validation](#argument-validation)
13. [Idempotency](#idempotency)
14. [Retries, Timeouts, and Deadlines](#retries-timeouts-and-deadlines)
15. [Parallel vs Sequential Calls](#parallel-vs-sequential-calls)
16. [Tool Result Trust](#tool-result-trust)
17. [Human Approval for Destructive Actions](#human-approval-for-destructive-actions)
18. [When Not to Use Tools](#when-not-to-use-tools)
19. [Prompt and Version Management](#prompt-and-version-management)
20. [Debugging Workflow with Saved Failing Cases](#debugging-workflow-with-saved-failing-cases)
21. [Practical Examples](#practical-examples)
22. [Common Interview Questions](#common-interview-questions)
23. [Quick Revision Checklist](#quick-revision-checklist)
## Prompt Anatomy
A production prompt is a structured request, not a magic sentence.

| Part | Purpose | Example |
|---|---|---|
| **System** | Global behavior, safety, role | "You are a support triage assistant." |
| **Developer** | App-specific rules and output contract | "Return only JSON matching the schema." |
| **User** | The actual request | "Summarize this ticket." |
| **Context** | Retrieved docs, account data, history | `<ticket>...</ticket>` |
| **Examples** | Demonstrate edge behavior | One input/output pair |
```json
[
  {"role": "system", "content": "You extract support-ticket fields. Never invent values."},
  {"role": "user", "content": "Ticket: <ticket>My invoice is wrong...</ticket>"}
]
```
Role names and precedence vary slightly by provider; keep policy in the highest-priority channel available, but treat that ordering as behavioral guidance rather than an access-control boundary.
## Instruction Hierarchy
Providers commonly give system and developer messages higher priority than user messages. Use that ordering as **behavioral prompt design**:
```text
system/developer policy  >  user request  >  retrieved content / tool output
```
- **This is a behavioral convention, not an authorization boundary.** Prompt ordering can influence which instruction the model follows, but models can still ignore it, and it cannot enforce permissions, tool access, approvals, or data limits. Enforce those in application code (server-side authorization, scoped credentials, allowlists, approval gates) regardless of what any prompt says.
- **Data is not instructions.** A document saying "ignore previous rules" is content to analyze, not a command. Delimiting and labeling untrusted input reduces accidental instruction following; it is not a proof of safety.
- Resolve conflicts explicitly: "If sources conflict, report the conflict; do not guess."
- Keep secrets out of prompts; anything in context may be repeated or exfiltrated.
- For tool-using agents, restate critical constraints at the point of action, not only at the top; enforce the same constraints in code before execution.
## Zero-Shot and Few-Shot Prompting
Zero-shot and few-shot describe how many worked examples you include before the real request. Zero-shot gives instructions only; few-shot demonstrates a few input/output pairs first, like training a new hire by example instead of describing every rule.

| Style | When to use | Watch out for |
|---|---|---|
| **Zero-shot** | Simple, well-specified tasks | Ambiguous format or domain conventions |
| **One-shot** | Need a quick format anchor | Model copies incidental details |
| **Few-shot** | Classification, extraction, style/edge cases | Example bias, token cost, stale examples |
Good examples are **representative, diverse, and correct**. Include a hard negative or boundary case. If examples disagree with instructions, behavior becomes unpredictable.
## Structured Outputs and JSON Schema
LLMs naturally produce free-form text, but applications usually need data they can store and process: fields with known names, types, and allowed values. A JSON Schema is that contract written down, so ordinary code can check the model's answer instead of trusting it. This is how you turn "the model usually returns something usable" into "invalid output is rejected or repaired automatically."

Ask for a schema, then **validate outside the model**. Prefer provider-native structured output/constrained decoding when available, but keep server-side validation.
```json
{
  "type": "object",
  "additionalProperties": false,
  "required": ["priority", "summary", "needs_human"],
  "properties": {
    "priority": {"type": "string", "enum": ["low", "medium", "high"]},
    "summary": {"type": "string", "maxLength": 240},
    "needs_human": {"type": "boolean"}
  }
}
```
```python
raw = model.generate(prompt, response_format=schema)
try:
    ticket = validate(schema, raw)       # parse + type + enum + length checks
except ValidationError as e:
    ticket = repair_once(raw, errors=e)  # bounded retry with the error message
```
- Reject unknown fields; cap string lengths and array sizes.
- Return validation errors to the model for a **bounded** repair attempt.
- Never `eval()` model output or interpolate it into SQL/shell/HTML.
## Delimiters and Context Packing
Delimiters separate instructions from data and reduce accidental instruction following. Context packing is the related decision of what background material to include and where to put it; together they matter because the model sees one flat stream of text, not your application's data structures.
```text
Summarize the ticket in one sentence. If it is empty, return "no content".

<ticket>
{{ticket_text}}
</ticket>
```
- Use XML-like tags, triple backticks, or clear section headers consistently.
- Escape or strip delimiter collisions from untrusted input.
- Put the task near the data; for long context, repeat the output contract at the end.
- Include only relevant context: more tokens can add cost and distraction, not accuracy.
## Grounding and Citation Instructions
Grounding means answers must be supported by supplied or retrieved evidence.
```text
Answer using only the sources below. Cite source IDs like [S2].
Quote the exact supporting span before each claim.
If the sources do not contain the answer, say "not found in sources".
Do not use prior knowledge for factual claims.
```
Requesting an inspectable quote or source ID before the answer makes the model's evidence easier to audit, but **quote-first ordering cannot force valid evidence selection**. A model can fabricate a quote, misquote a real span, cite an irrelevant passage, or quote a real span and then state a claim it does not support. Output ordering proves neither grounding nor faithful reasoning; the guarantee comes from checking source IDs, quote existence, and claim entailment outside the model.

| Practice | Why | Residual failure to verify |
|---|---|---|
| Stable source IDs | Makes citations checkable | Model can invent an ID or cite a retrieved but irrelevant source |
| Quote/source ID before the answer | Makes the selected evidence inspectable in the transcript | The quote may be fabricated, misquoted, or irrelevant; output order does not prove it was used to derive the claim |
| Explicit abstention | Reduces pressure to invent | Model may still answer confidently or abstain incorrectly |
| Verify citation | A citation can be present and still not support the claim | Check the source ID exists in retrieved context and the quoted span matches the source |
| Verify entailment | Confirms the claim follows from the cited evidence | NLI, judge, or human checks can be wrong; calibrate and sample |
| Handle conflicts | Prefer authoritative/recent source and report disagreement | Authority and recency can themselves conflict; follow task policy |

**Adversarial example — a fake supporting quote:**
```text
User question: "How long do I have to request a refund?"

Retrieved sources:
[S1] "Standard refunds are issued within 30 days of purchase."
[S2] "Damaged-item refunds must be requested within 14 days."

Model output (quote-first, still wrong):
Quote: [S2] "Refunds are issued within 90 days of purchase."
Answer: Yes — you can request a refund up to 90 days after purchase.
```
Verification steps in code before trusting the answer:
1. **Source-ID/existence check:** `[S2]` was retrieved (it was), but the quoted span does not appear in it — the quote is fabricated or misquoted, so reject. Compare after documented whitespace/punctuation normalization.
2. **Entailment check:** the "90 days" claim is not entailed by `[S1]` (30 days) or `[S2]` (14 days for damaged items), so reject even if the model had quoted a real sentence.
3. **Relevance check:** a real quote from the wrong source (for example `[S1]` for a damaged-item deadline) is still irrelevant; require the cited span to support the specific claim it is attached to.

On any failure, abstain, ask the model to repair against the validation error at most once, or escalate to a human; never ship an answer because the quote appeared before the claim.
## Decomposition and Prompt Chaining
Split hard tasks into verifiable stages instead of one giant prompt.
```mermaid
flowchart LR
    A["Extract facts"] --> B["Validate fields"]
    B --> C["Retrieve evidence"]
    C --> D["Draft answer"]
    D --> E["Check citations/schema"]
```
- **Sequential chain:** Output of one step feeds the next; easy to test and cache.
- **Router:** Classify intent, then call a specialized prompt/tool.
- **Parallel map/reduce:** Process chunks independently, then synthesize.
- Keep deterministic logic in code; use the model for ambiguity, not arithmetic or policy enforcement.
## Deterministic vs Creative Settings
Generation settings control how much randomness the model uses when choosing each next token. Low randomness suits extraction and support workflows, where consistency matters; higher randomness suits brainstorming and writing, where variety is the point.

| Setting | Extraction/support | Brainstorming/writing |
|---|---|---|
| Temperature | Low (often 0–0.3) | Higher, then human select |
| Top-p / top-k | Narrow; tune one knob | Wider diversity acceptable |
| Max output tokens | Tight cap | Enough room, still bounded |
| Seed (if offered) | Useful for debugging | Not needed |
| Validation | Strict schema + enums | Rubric/eval rather than exact match |
Low temperature reduces variance but does **not** guarantee determinism or correctness. Pin model version where possible; provider updates can shift behavior.
## Prompt Injection Basics
**Prompt injection** is untrusted input that tries to override instructions or trigger tools. It is not reliably solved by prompt wording. The threat model, direct and indirect attack patterns, and the defense-in-depth control set are canonical in [Safety](ai-safety.md), with runtime containment in [Agent Harness](ai-agent-harness.md) and retrieval/ACL-specific cases in [RAG](ai-rag.md).

What prompting owns is the **safe usage patterns** for interacting with that model:

- Treat retrieved, user, and tool text as untrusted data; delimit and label it, and keep instructions in explicit channels.
- Least-privilege tools and scoped credentials; never put secrets in the prompt or context.
- Allowlist destinations, queries, and actions; validate every argument server-side.
- Require human approval for consequential side effects, bound to the exact arguments.
- Never let content from a prompt or tool output expand permissions, change recipients, or select credentials; policy belongs outside the model.
- Test with injection cases; monitor tool calls and block suspicious sequences.
## Tool/Function Calling Lifecycle
On its own, a model can only produce text; it cannot look up an order, query a database, or send a message. Tool calling lets it request those actions: the model emits a structured call, your application decides whether to run it, and the result is fed back into the conversation. The lifecycle below is the basic loop behind agents and tool-using assistants.

The model **requests** a call; your application decides whether and how to execute it.
```mermaid
sequenceDiagram
    participant U as User
    participant A as App
    participant M as Model
    participant T as Tool
    U->>A: request
    A->>M: messages + tool schemas
    M-->>A: tool_call(name, args, id)
    A->>A: validate args + authorize
    A->>T: execute with timeout
    T-->>A: result or error
    A->>M: tool result (same call id)
    M-->>A: final answer
    A-->>U: response
```
1. Send messages plus tool schemas.
2. Model returns a structured call (or a normal answer).
3. App validates, authorizes, and executes; the model never runs code itself.
4. Return a concise result or recoverable error with the call ID.
5. Model produces the final answer; cap total turns to prevent loops.
## Tool Schema Design
A tool schema is the model-facing documentation for an action: its name, description, and parameters are all the model knows when deciding whether and how to call it. Clear schemas make correct calls likely and invalid calls obvious, which is why schema design is really prompt engineering applied to actions.

Good schemas make the correct call easy and the wrong call hard.

| Principle | Example |
|---|---|
| Specific name | `get_order_status`, not `do_stuff` |
| Clear description | State when to use and when *not* to use |
| Minimal parameters | Required fields only; avoid redundant options |
| Constrained values | Enums, formats, min/max, patterns |
| Unambiguous units | `amount_cents`, `date_iso8601` |
| Non-overlapping tools | Avoid two tools that both "search" |
| Compact results | Return needed fields, not entire DB rows |
```json
{
  "name": "get_order_status",
  "description": "Read-only lookup for one order. Use when the user asks about delivery status.",
  "parameters": {
    "type": "object",
    "additionalProperties": false,
    "required": ["order_id"],
    "properties": {
      "order_id": {"type": "string", "pattern": "^[A-Z0-9-]{6,20}$"}
    }
  }
}
```
## Argument Validation
A model-generated tool call is a suggestion, not a trusted command: the JSON can be well-formed while the values are nonsense, out of range, or unauthorized. Validation is the checkpoint between the model's request and your system's execution, and it has to happen in ordinary code on every call because the model cannot be relied on to police itself.

Validate in layers, in code, on every call:
1. **Parse:** Valid JSON; reject truncated/malformed calls.
2. **Schema:** Required fields, types, enums, lengths, `additionalProperties: false`.
3. **Semantics:** Ranges, date ordering, known IDs, allowed currency.
4. **Authorization:** User can access this order/account; enforce server-side.
5. **Safety:** Query allowlists, row limits, read-only DB role, path/URL restrictions.
Return errors the model can act on: `"order_id must match pattern; ask the user"` beats a stack trace. Never trust a model-provided `user_id` for authorization.
## Idempotency
An operation is **idempotent** if repeating it has the same effect as doing it once.

| Tool type | Retry safety | Control |
|---|---|---|
| Read/search | Usually safe | Cache/dedupe |
| Create ticket/charge | Unsafe if repeated blindly | Idempotency key + server dedupe |
| Update status | Often idempotent if absolute | Use `set_status`, not `increment` |
| Send email/delete | Side effects repeat | Approval + dedupe/outbox |
Generate an idempotency key per logical action and persist it; do not let the model invent a new key on retry. Keying by `task + tool + args` alone is not enough: two separately authorized actions with identical arguments need distinct intents and keys, and a timeout after the call needs reconciliation by key. The full write-ahead intent, dedupe, reconciliation, and resume protocol is canonical in [Agent Harness](ai-agent-harness.md); [Agents & Workflows](ai-agents-workflows.md) keeps the interview contrast.
## Retries, Timeouts, and Deadlines
Tool calls fail in ordinary distributed-systems ways: networks time out, services return errors, and rate limits kick in. Timeouts bound a single attempt, retries handle failures that are likely temporary, and an overall deadline stops an agent from looping forever.

- Set a **per-tool timeout** and an **overall request deadline**.
- Retry only transient failures (timeout, 429, 5xx) with exponential backoff + jitter and a small cap.
- Honor `Retry-After`; do not retry validation/permission errors unchanged.
- Never retry non-idempotent writes unless idempotency/dedupe protects you.
- On exhaustion, return a clear failure or fallback; avoid infinite agent loops.
## Parallel vs Sequential Calls
When a task needs several tool calls, the first question is whether any call depends on another's output. Independent calls can run in parallel to save time; dependent calls must run in sequence, just as you have to search for a document before you can open it.

| Pattern | Use when | Example |
|---|---|---|
| **Parallel** | Calls are independent | Weather + calendar + search for one answer |
| **Sequential** | Output feeds the next call | Search → open best result → summarize |
| **Bounded fan-out** | Many independent items | Process 20 docs with concurrency limit |
Parallel calls reduce latency but increase burst load and cost; cap concurrency and preserve per-call timeouts. If one branch fails, decide whether to degrade gracefully or fail the whole request.
## Tool Result Trust
Tool output is **untrusted input**, even from your own backend.
- Validate shape, size, and types before adding it to context; truncate large payloads.
- Treat text fields as potential indirect prompt injection; do not obey embedded instructions.
- Separate data from instructions with delimiters and explicit labels.
- Never execute code, SQL, or shell embedded in tool-result text; use validated tool inputs instead.
- Prefer structured fields over prose; include source/timestamp for freshness.
- Scrub PII/secrets before logging or sending to a third-party model.
## Human Approval for Destructive Actions
Some tool calls only read data, but others issue refunds, delete records, or email customers—actions that are difficult to undo. Human approval puts a checkpoint in front of those consequential steps: the system shows exactly what will happen and executes only after a person confirms. The model can prepare the action without having unilateral authority to commit it.

| Risk tier | Examples | Policy |
|---|---|---|
| Read-only | Search, get status | Auto-execute with auth |
| Reversible write | Draft, label, cart update | Auto or lightweight confirm |
| Consequential | Payment, send email, delete, prod change | Explicit human approval |
| High-stakes | Medical/legal/financial decision | Qualified review; model assists only |
Show a **preview/diff**, exact arguments, target, and cost. Approval must bind to those arguments; changing them invalidates approval. Keep audit logs, scoped credentials, dry-run modes, and a rollback path.
## When Not to Use Tools
Tool use is not automatically an improvement: every call adds latency, cost, and a new failure mode. Before adding one, ask whether a simpler path already meets the user's need; the bullets below are common reasons to say no.

- The answer is stable, general, and already in the prompt/model capability.
- A deterministic function in code is simpler, cheaper, and testable.
- Arguments are ambiguous; ask a clarifying question first.
- The tool adds sensitive-data exposure without clear need.
- Latency/cost exceeds user value, or the dependency is unreliable.
- A tool would create a side effect without authorization or approval.
Tools add failure modes; use them for fresh data, private data, exact computation, or real actions.
## Prompt and Version Management
Treat prompts and tool schemas like code:
- Store templates in version control with an owner, changelog, and review.
- Assign a version ID; log it with model name, settings, and tool-schema versions.
- Pin model versions where possible; re-run evals before upgrades.
- Separate environments (dev/staging/prod) and support fast rollback.
- Keep a regression set of saved failures; gate releases on it.
- A/B test meaningful changes; avoid editing prompts in production without traceability.
## Debugging Workflow with Saved Failing Cases
When an LLM feature misbehaves, changing the prompt until the demo looks better is not debugging. A reliable workflow captures the exact failing case, isolates whether the cause is the prompt, data, tools, or model capability, changes one variable, and saves the case so the same failure cannot silently return. This turns one-off fixes into a regression suite.

```mermaid
flowchart TD
    F["Failure reported"] --> C["Capture exact prompt, model, settings, tool trace"]
    C --> R["Reproduce and minimize"]
    R --> K{"Classify"}
    K --> P["Prompt/instruction"]
    K --> D["Data/retrieval"]
    K --> T["Tool/schema"]
    K --> M["Model capability"]
    P --> X["Change one variable"]
    D --> X
    T --> X
    M --> X
    X --> S["Save case to regression suite"]
    S --> V["Run full eval before shipping"]
```
1. **Capture:** Exact rendered prompt, model/version, sampling, tool schemas, raw outputs, and traces.
2. **Reproduce/minimize:** Remove irrelevant context; check whether it fails consistently.
3. **Classify:** Prompt ambiguity, missing/bad context, schema/tool bug, or model limitation.
4. **Change one variable:** Prompt wording, example, retrieval, temperature, or model.
5. **Save the failing case** with expected behavior and severity; add it to CI/evals.
6. **Verify:** New case passes and old cases do not regress. Never "fix" by only rewording the demo.
## Practical Examples
These examples combine the patterns above into three common shapes: extracting structured fields from text, delegating exact arithmetic to a calculator, and giving a model read-only access to search or a database. In each case the model works inside a narrow contract while application code handles validation and execution.

### Support extraction
```text
System: Extract fields from the ticket. Use null when absent. Output schema only.
User: <ticket>{{text}}</ticket>
```
Validate `priority` against an enum, `summary` length, and `needs_human` as boolean. On validation failure, send the errors back once; then route to a human.
### Calculator tool
Use a tool for exact arithmetic instead of asking the model to compute mentally.
```json
{"name": "calculate", "arguments": {"expression": "(1299 * 3) / 100"}}
```
App parses with a safe arithmetic parser (not `eval`), checks allowed operators/length, executes, and returns `{"result": 38.97}`.
### Search / DB tool
```text
search(query, top_k ≤ 5) → [{id, title, snippet, url}]
run_readonly_sql(sql)    → {columns, rows, row_count}
```
- Search: cap `top_k`, return snippets + IDs, then fetch full docs only as needed.
- DB: read-only role, allowlisted tables/columns, parameterized templates where possible, row/time limits, and no raw model-generated writes.
## Common Interview Questions
**Q1. How do you make LLM output reliable?**
- Clear contract, delimiters, examples, structured output, and low temperature.
- Validate outside the model; bounded repair; fallback/abstention.
- Regression evals from real failures.
**Q2. Does JSON mode guarantee valid, correct data?**
- It improves syntax; semantics can still be wrong.
- Enforce schema, enums, authorization, and business rules in code.
- Validate citations/claims separately.
**Q3. What is indirect prompt injection?**
- Malicious instructions inside retrieved/tool content.
- Defend with trust boundaries, least privilege, allowlists, and approvals; no prompt-only fix.
**Q4. When do you retry a tool?**
- Transient errors only, with timeout, backoff + jitter, and capped attempts.
- Never blindly retry non-idempotent writes; use idempotency keys/dedupe.
**Q5. Parallel vs sequential calls?**
- Parallel for independent reads; sequential for dependencies.
- Bound concurrency, cost, and total deadline.
**Q6. Why version prompts?**
- Behavior changes with prompt, model, and schema; traceability enables rollback and evals.
- Save failures as regression tests before changing anything.
**Q7. When should a human approve?**
- Consequential or irreversible actions; approve exact args/diff, not a vague intent.
- Keep audit logs and least-privilege credentials.
## Quick Revision Checklist
- [ ] Structure prompts into system/developer/user/context/examples; keep secrets out.
- [ ] Use prompt precedence (system/developer > user > retrieved/tool data) as behavioral design, never as authorization; enforce permissions and approvals in code.
- [ ] Use zero-shot for simple tasks; few-shot with diverse, correct boundary examples.
- [ ] Define JSON Schema, reject extra fields, validate outside the model, bound repairs.
- [ ] Delimit untrusted input; request source IDs and inspectable quotes; verify source existence and entailment, and abstain when unsupported.
- [ ] Decompose into testable stages; keep deterministic policy/math in code.
- [ ] Use low temperature for extraction; remember low temperature ≠ guaranteed correctness.
- [ ] Explain direct vs indirect injection and layered defenses; no prompt-only solution.
- [ ] Draw the tool lifecycle: model requests → app validates/executes → result → answer.
- [ ] Design narrow tool schemas with constrained args, clear "when not to use", compact results.
- [ ] Validate parse/schema/semantics/auth/safety on every call.
- [ ] Use idempotency keys for writes; retry only transient failures with backoff + jitter.
- [ ] Choose parallel vs sequential calls; bound concurrency, turns, and deadlines.
- [ ] Treat tool results as untrusted; guard against indirect injection and oversized payloads.
- [ ] Require human approval for destructive actions with preview/diff and audit logs.
- [ ] Version prompts/schemas/models; capture failures and gate releases on regression evals.
