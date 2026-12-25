# AI Product & Human Oversight Design — Interview Guide

AI product design is applied epistemics under business constraints. The hard part is not making the model sound confident; it is getting a probabilistic, sometimes-wrong component to improve a real decision without hiding its errors, exporting its uncertainty as fake precision, or turning a human reviewer into a decorative button. **Model capability sets what is possible; decision rights, evidence, interaction, and oversight determine what is safe to ship.**

> **Interview framing:** "Who decides, what do they see, what can they change, and who answers when it is wrong?" If you can answer those four questions with authority, evidence, timing, and an appeal path, you have an oversight design. If the answer is "a human approves it before it sends," you have a wireframe, not a control.

---

## Learning contract

**Role and level.** AI product engineers, full-stack+AI engineers, design-minded senior engineers, and product/tech leads shipping decision-support or semi-autonomous features into consequential workflows. Senior level (roughly 5+ years); comfortable with system design, evaluation, and queue operations. **Prerequisites:** [AI System Design](ai-system-design.md) for the human-review path and fallback ladder; [Evaluation & Metrics](ai-evaluation.md) for datasets, calibration, and experimental uncertainty; [MLOps & Production](ai-mlops.md) for review-queue operations and feedback loops. **Reading time:** 50–60 minutes plus the worked study design.

**Outcomes — you can, without notes:**

1. Choose an autonomy level per action from blast radius, reversibility, volume, measurement quality, and review capacity — and explain why a "recommendation" can still be autonomy in disguise.
2. Design evidence presentation that supports verification instead of anchoring, and explain why model rationales and confident citations are not verification.
3. Design uncertainty, abstention, clarification, editable-approval, partial-failure, and appeal flows with explicit user actions, state, and fallbacks.
4. Compute reviewer workload and design a usability/oversight evaluation that measures reviewer time, false-approve/false-reject rate on seeded wrong proposals, and automation-bias probes.
5. Define a product outcome metric tree with guardrails and counterfactual baselines, and name how each metric gets gamed.
6. Diagnose rubber-stamp oversight, automation bias, hidden auto-approval, and unreviewable edits from a trace.

**Non-goals.** Security threat modeling (see [Safety, Privacy & Reliability](ai-safety.md)); fairness metrics, representation harms, model/system documentation, and governance auditing (see [Responsible AI](ai-responsible-ai.md)); the durable approval state machine, idempotency, and edit-and-approve mechanics (see [Agent Harness](ai-agent-harness.md) and [Agents & Workflows](ai-agents-workflows.md)); reviewer headcount/staffing arithmetic beyond one queue example (see [MLOps & Production](ai-mlops.md)); serving architecture (see [AI System Design](ai-system-design.md)); modality evidence (see [Multimodal, Document & Voice AI](ai-multimodal-document-voice.md)). **Deliverable:** for a feature of your choice, produce a one-page decision-rights table, an approval/failure state list, and a two-week oversight evaluation plan with primary metrics and sample-size arithmetic.

---

## Table of Contents
1. [Mental model: the oversight loop](#mental-model-the-oversight-loop)
2. [Decision support versus autonomy](#decision-support-versus-autonomy)
3. [Evidence and source presentation](#evidence-and-source-presentation)
4. [Uncertainty, abstention, and clarification](#uncertainty-abstention-and-clarification)
5. [Editable approval that still means something](#editable-approval-that-still-means-something)
6. [Reviewer ergonomics and authority](#reviewer-ergonomics-and-authority)
7. [Partial failure, appeal, and redress](#partial-failure-appeal-and-redress)
8. [Adoption and trust calibration](#adoption-and-trust-calibration)
9. [Product outcome metrics](#product-outcome-metrics)
10. [Usability and oversight evaluation](#usability-and-oversight-evaluation)
11. [Security, privacy, reliability, and cost tradeoffs](#security-privacy-reliability-and-cost-tradeoffs)
12. [Changed-constraint exercises and a negative result](#changed-constraint-exercises-and-a-negative-result)
13. [Spoken answer, follow-ups, and red flags](#spoken-answer-follow-ups-and-red-flags)
14. [Primary references and revision date](#primary-references-and-revision-date)

---

## Mental model: the oversight loop

The product is not "model plus chat UI." It is a loop in which a proposal becomes an action only through the decision rights the product actually grants.

```mermaid
flowchart LR
    A["User / case"] --> B["Model proposal<br/>action + evidence + uncertainty"]
    B --> C{"Decision rights<br/>who acts?"}
    C -->|"auto within envelope"| D["Action executed"]
    C -->|"draft / approval"| E["Reviewer<br/>accept · edit · reject · escalate"]
    E --> D
    D --> F["Outcome<br/>resolved · error · complaint"]
    F --> G["Appeal and audit"]
    G --> H["Labels, eval, policy, thresholds"]
    H --> B
```

**Key principle:** human oversight is a job, and a job needs **authority, time, evidence, and accountability**. Remove any one and you have either rubber-stamp oversight (the human is a prop after the fact) or shadow autonomy (the human is nominally responsible but cannot realistically disagree). "Human in the loop" is not a safety property; it is a claim about a workflow that must be designed, staffed, instrumented, and evaluated.

Two corollaries shape the rest of this chapter:

- **Oversight quality is measured in decisions, not clicks.** A reviewer who clicks "approve" in 12 seconds on every case has not reviewed anything; a reviewer who takes 4 minutes to confirm the model is right every time is doing expensive redundancy. You want the reviewer's time spent where their judgment adds value: uncertain cases, conflicting evidence, new patterns, and high-impact actions.
- **The failure modes are symmetric.** Automation bias (misuse) and disuse (ignoring a useful system) are both product failures. Design for *appropriate reliance*, not maximum trust (Parasuraman & Riley, 1997; Lee & See, 2004).

## Decision support versus autonomy

Autonomy is not binary, and it is not a property of the product as a whole. It is granted **per action**, based on consequences and verifiability.

| Rung | Model does | Human does | Use when | Dominant failure |
|---|---|---|---|---|
| **Advise** (decision support) | suggests an answer, option, or draft; shows evidence | decides and acts; can ignore the suggestion | high stakes, novelty, ambiguous policy, low volume, licensed/regulated decisions | user over-trusts or ignores the advice; evidence presentation is the control |
| **Draft and approve** | prepares the complete proposed action, fields, and evidence; nothing executes until approved | accepts, edits, rejects, escalates; owns the decision | consequential or externally visible actions at manageable volume | rubber-stamping, anchoring, approval fatigue, stale approvals |
| **Act with veto/notice** | executes, then notifies; human can pause, correct, or undo within a window | monitors by exception; acts on alerts; owns the exceptions | high volume, reversible or compensable, notification read, correction window real | nobody watches the queue; the window is too short; alerts are ignored |
| **Autonomous with audit** | decides and acts; exceptions route to humans | reviews samples, appeals, and policy changes; audits residual error | low blast radius, reversible/compensable, measured quality, bounded error budget, visible appeal path | drift, unmeasured harms, appeals invisible, error budget unowned |

**Illustrative decision-rights table** (hypothetical product; labels are illustrative, not legal advice):

| Action | Blast radius / reversibility | Default rung | Oversight mechanism |
|---|---|---|---|
| FAQ answer with cited sources | low; can be corrected or retracted | autonomous with audit | sampled audit, complaint link, source shown, fast correction |
| Goodwill credit ≤ $25 | low–medium; ledger adjustment can be reversed | act with notice inside policy envelope | post-hoc audit, user notice, appeal, amount/velocity caps |
| Refund $25–$500 | medium; externally visible, time-sensitive | draft and approve | risk-based review queue, policy checks, structured reason codes |
| Account suspension / closure | high; removes access, hard to reverse | draft and approve + second reviewer | evidence display, four-eyes, independent appeal, remedy |
| Employment, credit, clinical decision | high; legal/regulatory exposure | advise only | licensed human decides, documented rationale, appeal/redress, counsel review |

**How to choose the rung.** Ask: (1) What is the blast radius if wrong — money, access, safety, legal status, public speech? (2) Is the action reversible or compensable, and how fast? (3) How good and how measurable is quality on the exact slice? (4) Can a human verify the action from the evidence in the time available? (5) What does policy, contract, or law require? (6) What is the appeal/redress story? (7) What volume must the oversight mechanism absorb?

**The "recommendation" trap.** If the UI pre-selects the model's suggestion, puts the default button under the reviewer's cursor, hides evidence behind a click, and times the queue at 20 seconds, you have built an autonomous system with an approval prompt attached. Call that what it is and evaluate it as autonomy: the real autonomy rung is set by the *defaults and friction* the user experiences, not by the label in the design doc. Conversely, calling a system "human-in-the-loop" does not make it safe if reviewers lack the authority to reject or the time to read.

**Graduated autonomy.** Start at a lower rung on a narrow slice, earn autonomy with a measured error budget, sampled audits, and an appeal path, then re-evaluate when the model, prompt, policy, population, or volume changes. A model upgrade is a new autonomy decision, not just a deployment. Tie the rung to the specific action class and risk tier; a support copilot can legitimately auto-send FAQ answers while requiring review for refunds and second review for account closure. "Same model, different rungs" is a sign of product judgment.

## Evidence and source presentation

**Show the evidence, not the model's description of the evidence.** A reviewer reading "Per policy §4.2, the customer is eligible" is reading the model's claim about a document; a reviewer seeing the actual clause, its version, and the extracted fields is verifying it. Model rationales are persuasive and can be wrong; they are not verification. Bansal et al. (2021) found that explanations increased the chance people accepted a recommendation *regardless of its correctness*, while not increasing complementary team performance. Treat an explanation as a persuasion surface that must be tested, not as a trust feature you switch on.

What a reviewer needs for a consequential case:

1. **The exact proposed action** — recipient, amount, date, fields, tool calls, side effects, and what happens on approve.
2. **Supporting evidence** — source excerpt/region/page/timestamp, document and policy version, retrieval or verification status.
3. **Contrary, missing, or uncertain evidence** — conflicting sources, gaps, what was not checked, the "not found" state, and field-level uncertainty only where calibrated (otherwise explicit rule-based flags such as "amount exceeds policy cap").
4. **Why this case is here, and what changed** — the rule/threshold/trigger that routed it, the SLA, and a diff from the prior decision or draft.
5. **Ownership and consequences** — who is accountable, what users see, what the edit/approve/reject does, how to undo or appeal.

**Presentation tactics that support verification:**

| Tactic | Makes verification easier | What to watch |
|---|---|---|
| Inverted pyramid: action/claim first, evidence directly under it | reviewer forms a hypothesis and checks it | if evidence is below the fold, reviewers may act before reading |
| Inline citation with exact supporting span, page/bbox, source version | reviewer checks the actual source, not a summary | a citation to the wrong passage is worse than none; measure **citation-support accuracy**, not citation count |
| Side-by-side extracted field and source region | detects OCR/value errors quickly | for scanned docs, show the crop (see [Multimodal, Document & Voice AI](ai-multimodal-document-voice.md)) |
| Conflict flag: source A vs source B with dates/versions | surfaces the real decision, not a silent averaging | conflicts need a policy precedence rule and a confirmation action |
| "Not found" and "unverified" states | prevents omission from looking like a clean answer | style them as steps to resolve, not as errors that block the workflow |
| Progressive disclosure for secondary detail, key evidence visible by default | reduces load without hiding the basis | for high-stakes actions, "on demand" evidence becomes "never opened" |
| Deterministic checks ("refund $1,240 > policy cap $1,000") | gives reviewer a concrete reason to disagree | verify the rule itself; stale policy is a wrong check |

**For end users:** show the source and a way to verify, distinguish "from your document" from "general knowledge," use plain language, and explain the limits ("this summary may miss amendments; check the signed copy"). Don't present a model's private chain of thought as evidence; show checkable artifacts and, where useful, a short faithful rationale that is labeled as model-generated. The same evidence shown for a reviewer can be a "sources" panel for an end user — different depth, same provenance discipline. See grounded citation patterns in [RAG Deep Dive](ai-rag.md).

**Measure the evidence design, not just ship it:** citation-support accuracy (does the cited span actually support the claim?), conflicting-evidence detection rate, evidence-open rate and time-to-first-evidence, edits triggered by evidence, and reviewer false-approve rate on cases with fabricated or misleading citations. If reviewers almost never open evidence, either the evidence is irrelevant or the task is being rubber-stamped; inspect both hypotheses.

## Uncertainty, abstention, and clarification

**Model confidence is not a probability you can print.** A self-reported "97% confident" is a token sequence, not a calibrated frequency. If you display a number or band, calibrate it on representative data (reliability by slice) and show it only where calibration holds; thresholds on log-probabilities or retrieval scores drift across intents and model versions. Where you cannot calibrate, use explicit rule-based flags and a validated routing score, and say what the system is checking rather than asserting precision. Case-specific confidence and explanation displays can affect trust calibration and joint accuracy, but the effects are design-dependent (Zhang et al., 2020) — test the display rather than assuming it calibrates. A calibrated threshold still needs a held-out check; see [Evaluation & Metrics](ai-evaluation.md).

Uncertainty is not one thing. Distinguish (a) **ambiguous input** (missing date, unclear referent), (b) **missing/unreadable evidence**, (c) **conflicting evidence**, (d) **model uncertainty** (no reliable answer from training or context), and (e) **policy or scope limits** (not allowed, out of domain). Each calls for a different UX.

| Situation | Good UX | Bad UX (and why) |
|---|---|---|
| Ambiguous request | one targeted clarifying question with options; keep the draft; show why you're asking | a wall of questions; asking for data the system already has; silently guessing |
| Missing or unreadable evidence | "I couldn't read page 3" or "the source doesn't state the cap"; offer upload/rescan, give the nearest evidence, route to a human | filling the gap with a best guess; "I couldn't find that" with no next step |
| Low-confidence field | highlight the specific field; show source and alternative candidates; ask to confirm; do not block unrelated work | highlighting the whole answer; showing a raw 0.73 that users read as truth; forcing confirmation on every field |
| Conflicting sources | show both, with dates/versions and which policy is authoritative; ask for confirmation | silently choosing one; averaging; hiding the conflict |
| High-stakes uncertain | hand off to a human with context and ETA; tell the user what happens next | pretending certainty; dropping the user into an unowned queue |

**Abstention is a product decision, not a model score.** It has costs in both directions. Over-abstention (clarifying too much, escalating everything) burns user patience and reviewer capacity; under-abstention ships silent errors. Tune the **coverage–risk curve**: coverage is the share of requests answered or acted on without human review; risk is the error rate among those. Choose the operating point from the harm asymmetry and available review capacity, then evaluate the chosen threshold on a held-out slice.

**Worked routing example (illustrative synthetic numbers — not measured):** 10,000 requests/day, ungated model error 8% → 800 wrong/day. A validation-derived policy sends 70% (7,000) to auto-answer at 2% error → 140 wrong; 20% (2,000) to a clarify step assumed to resolve the case (measure its abandonment separately); 10% (1,000) to human review at an assumed 1.5% residual error → 15 wrong. Total wrong = `140 + 15 = 155`, or **1.55%**, versus 8%. Review load = `1,000 × 4 min = 4,000 min = 66.7 reviewer-hours/day`; at a hypothetical $30/h loaded cost that is $2,000/day. If real review capacity is only 40 h/day (≈600 cases at 4 min), the design cannot route 10% to humans: expand capacity, shorten handle time, improve the auto band's error/coverage, or add a fast clarify/confirm band. What you must **not** do is let queue overflow auto-approve after an SLA — that silently raises autonomy at the exact moment error risk is highest. Instrument the hidden fallback (e.g., "auto-resolved on timeout") as an autonomy event, not as a queue metric. The 20% clarify band is not free either: measure abandonment and repeat rate; some users would rather get a best-effort answer with a verification button.

**UX rules:** make the fallback a path, not a dead end; never make the user re-enter what they already gave; ask one useful question at a time; an abstention should say *what would help*; keep a draft; don't expose a confidence percentage you can't defend.

## Editable approval that still means something

The mechanics of durable approvals — persisted intent, approve-once, edit-and-approve, scoped approval, rejection, expiry, and revalidation — belong in [Agent Harness](ai-agent-harness.md) and [Agents & Workflows](ai-agents-workflows.md). This section covers the product properties that make those mechanics real.

- **Approve the executable payload, not a summary.** The reviewer's approval must bind to the exact arguments that will execute (recipient, amount, message body, account ID, tool call, version). If the preview is a summary generated separately from the payload, the two can drift. Where an action is shown to a user, preview what the user will see.
- **Edits must execute.** A "reviewer note" field that is not applied to the action is not an edit; it is a comment on a system that will do what it planned. If a reviewer changes a field, the edited payload executes (after validation and re-authorization) or the action is not approved. Measure **edit-to-execution match rate**; if the system re-runs the model over the edit or silently keeps the original value, revert to a lower autonomy rung until fixed.
- **An edit can change the risk class.** Raising a goodwill credit from $20 to $5,000, changing the recipient, or removing a disclosure can need a fresh approval with higher authority. Validate edited arguments; re-run policy; route to a new approval if scope or authority is exceeded; never execute under the old approval.
- **Make approve a deliberate action.** Don't default focus to "Approve," don't make Enter approve while the reviewer is editing, and don't put "Approve all" on a reversible-looking bulk action with no bounds. High-impact or irreversible actions should need a confirm step, two-person review, or a short cooling-off window. "Reject" and "escalate" should be as easy as "approve" and capture a structured reason.
- **Bound batch approvals.** Batch only homogeneous, low-risk, in-policy actions with a maximum count/value, a preview of outliers, sampling or spot-check, and an expiry. A "batch approve" of 50 refunds is still 50 actions; if one is wrong, the rollback and appeal story must cover all 50.
- **Honor the approval over time.** Bind approvals to the payload, policy version, evidence version, actor, scope, and expiry. If the policy, evidence, or action changes after approval, the approval is stale: revalidate at execution and re-request when the change matters. An approval that times out is **not** an implicit yes. On expiry, close the action and re-route; never auto-approve the backlog.
- **Capture the decision as data.** The edit, the reject, the reason code, and whether the model was right become labels for evals and training — but with awareness of selection bias: reviewers only see routed cases (see [MLOps & Production](ai-mlops.md) and [Quality-Aware Cascades](ai-quality-cascades.md)).

**Approval anti-patterns:** a "review" screen showing only the model's summary; a pre-checked "I have verified this" checkbox; approval buttons that execute before the evidence finishes loading; edits stored as notes; an ad-hoc "override" that bypasses policy; and approval rates celebrated as if they measured quality. **Approval rate is not a quality metric.** A high approval rate can mean excellent model quality or a captive reviewer; a low one can mean a cautious good reviewer or a bad model. Pair it with seeded-case accuracy, edit quality, and revision history.

## Reviewer ergonomics and authority

**Design the job, then the UI.** A reviewer needs a manageable queue, enough time, the evidence, the authority to disagree, and a way to learn from outcomes. Without these, the best evidence panel produces "looked at the screen" compliance.

| Pressure | Symptom | Design response |
|---|---|---|
| Queue volume and SLA pressure | median decision time collapses; evidence never opened; approval rate ≈ 100% | route by risk and uncertainty; set SLAs around task time; batch low-risk; add capacity; don't measure only handle time |
| Approval fatigue | reviewer approves repetitive low-risk cases without reading; anomalies slip through | batch homogeneous safe cases under an explicit envelope; reserve judgment for anomalies; periodic breaks and rotation |
| Anchoring on the AI draft | reviewer edits little, accepts confidence wording, stops at first plausible answer | evidence visible before/with the draft; "state what you checked" or conflict flag; blind-first-pass option in high-stakes flows; train on the failure modes |
| Low authority | reviewer can only approve/reject, cannot edit, cannot overrule policy, cannot grant remedy | give editable fields, escalation paths, and a "hold" state; make the reviewer's decision binding within its scope |
| No feedback loop | reviewer never learns whether a call was overturned by appeal | share appeal outcomes and error findings with reviewers; feed appeal decisions into calibration |

**Ergonomics specifics:** keyboard-first triage, fast "next case," side-by-side evidence, clear diff from the previous decision, reason codes, templates for common responses, draft preservation, undo where the action is reversible, accessible contrast/language, and a visible case ID/URL. Avoid hiding evidence behind tabs for high-stakes actions; avoid endless scrolling; avoid auto-advancing before the verdict is saved. Show *why this case is here* and *what happens next*; a reviewer who cannot see the consequence cannot weigh it. Amershi et al.'s (2019) guidelines for human–AI interaction (make capabilities clear, support efficient correction and dismissal) and the Google PAIR guidebook are useful checklists, but neither replaces testing your queue with real reviewers.

**Measure the job, not just speed.** Track active handle time (excluding idle) separately from elapsed time and queue wait; evidence-open rate and time-to-first-action; edit/override rate; accuracy on seeded gold cases by tenure, time-in-shift, and queue position; inter-rater disagreement (and adjudication); NASA-TLX workload; and accessibility. Time is the capacity constraint, but **speed without error is not a win**: a 20-second SLA will be met by rubber-stamping. Design targets on both dimensions.

**Capacity is measured, not guessed.** `reviewer-hours/day = cases/day × review fraction × average handle time (h)`. In the illustrative queue from the next section, 20,000 cases/day × 15% routed × 4.0 min = 200 reviewer-hours/day. A 30-second change in handle time is `3,000 × 30 s = 90,000 s = 25 reviewer-hours/day` — UI changes measured in seconds are capacity changes in hours. Convert hours to staffed seats with utilization, shrinkage, peak coverage, and queueing as in [MLOps & Production](ai-mlops.md); do not re-derive headcount here, but do carry the peak window separately.

## Partial failure, appeal, and redress

### States to design explicitly

A consequential AI feature has more states than "success" and "error." Name them, icon them, and write copy for each:

- **No answer / not found** — evidence absent; offer next step.
- **Needs your input** — clarification; preserve state.
- **Needs human review** — with reason, SLA, and what the user should expect.
- **Blocked by policy or permission** — never disguised as a technical error ("something went wrong") and never leaked as policy detail the user shouldn't see; link [Safety, Privacy & Reliability](ai-safety.md).
- **Partial success** — some steps completed, others not. Show each step's state and receipt; explain what is safe to retry.
- **Outcome unknown** — the action may have happened but confirmation failed. Show "we're checking" and reconcile by idempotency key; do not present "failed, try again" (that invites a duplicate refund or double booking). Link [Agent Harness](ai-agent-harness.md).

**Never silently degrade.** If the primary model is down and the system falls back to a smaller model, or a reviewer queue times out, say so in the product and record it in the decision log. A fallback that silently changes the autonomy rung or the quality tier is an unreviewed product change. Link the fallback ladder in [AI System Design](ai-system-design.md).

### Appeal and redress

An appeal path is part of the control, not a customer-support afterthought. It is how a user (or an affected third party) contests a decision, corrects the record, and gets a remedy. Design it with the same rigor as the main flow:

- **Discoverability and access:** an in-product "appeal / ask for a human review" action on every consequential decision, not a buried support link; accessible language and channel; don't require the user to know model names, policy IDs, or internal jargon.
- **Explanation at the user's level:** the reason for the decision, the evidence or categories that drove it, and what new information would change it. Don't expose confidential scoring internals or other people's data; do give a faithful, checkable account.
- **Independence:** a different qualified reviewer (not the original reviewer, and not the same model's rerun) reassesses; new evidence is accepted; the reviewer has authority to reverse and remedy.
- **Timeline and status:** acknowledge, estimate, track, and communicate the outcome; don't leave users in an opaque loop or force them to re-explain across channels.
- **Remedy:** reverse the action, correct the record, refund/compensate, reset an account state, or change policy. A "we reviewed it and stand by it" is a valid outcome only when the user can see why and can escalate to a second level where warranted.
- **Learning and audit trail:** log appeal reasons, overturns, time-to-resolution, and root causes; feed them into evals, labels, policy, and model changes (an appeal overturn is a high-value error label; a cluster of appeals in one slice is a bug report the sampled audit missed). Keep the decision record — evidence references, model/prompt/policy versions, reviewer, exact payload, outcome, and appeal actions — under access controls and retention rules that allow a fair re-review.

**Illustrative arithmetic:** 10,000 decisions/day at a 1% appeal rate = 100 appeals/day; if 30% are overturned, that is 30 remediations/day. At 20 minutes of reviewer time per appeal, `100 × 20 min = 2,000 min = 33.3 reviewer-hours/day` before remediation and support handling. If a system shows a near-zero appeal rate, ask whether users can find the path; a hidden or intimidating appeal button is not evidence of quality. If appeal volume is high, it is a signal about the decision quality or the decision's legitimacy, and it belongs on the product dashboard.

**Legal and governance pointers (not legal advice):** where decisions are solely automated and produce legal or similarly significant effects, automated-decision rules and human-review rights can apply — for example, GDPR Article 22 and the WP29 guidance on automated decision-making and profiling (WP251rev.01, 2018); high-risk systems may also face human-oversight duties under the EU AI Act (Regulation (EU) 2024/1689, Article 14; check current implementation and guidance). The NIST AI Risk Management Framework (AI RMF 1.0, 2023) and its Generative AI Profile (NIST AI 600-1, 2024) provide a governance vocabulary. Work with counsel and governance owners; see [Responsible AI](ai-responsible-ai.md) for fairness, documentation, and accountability structure.

## Adoption and trust calibration

An AI product can fail twice: people trust it too much, or they never use it. Both are measurable.

**Trust calibration, not "trust."** Appropriate reliance means using the system when it is likely to help and overriding or ignoring it when it is not, including knowing when to check. Calibration is shaped by the model's accuracy *and* by expectations, evidence, controls, and incentive structure. Lee and See (2004) frame trust as a design variable to be calibrated; Parasuraman and Riley (1997) describe misuse (over-reliance), disuse (under-reliance), and abuse (inappropriate use). Skitka et al. (1999) showed that people can accept an automated recommendation even when available information contradicts it, especially under time pressure or high workload; Green and Chen (2019) found that an "algorithm-in-the-loop" risk assessment did not automatically improve decisions — participants struggled to judge the tool's accuracy, did not calibrate reliance to its performance, and exhibited interaction biases. Your design cannot assume the human will catch the model.

**End-user-side automation bias** deserves its own testing. Users read confident prose, see a polished recommendation card, and act. Countermeasures: present outputs as suggestions where they are suggestions; reserve final confirmation for consequential actions; make evidence and uncertainty easy to inspect; avoid trust cues (authoritative styling, "AI verified" badges) that imply more certainty than the eval supports; and give users a clear way to say "this is wrong" without fighting a chatbot. Where the product is advisory, the decision should remain visibly the user's.

**Adoption levers that are not just nudges:**

| Lever | What helps | What backfires |
|---|---|---|
| Expectation setting | tell users what the system is good at, where it fails, how accurate it has been; align wording with the eval | inflated demos and "fully automated" promises; first-error abandonment |
| Workflow fit | put the AI where the task already happens; reduce clicks and context switching; import existing context | a new portal that duplicates the workflow; copy/paste tax |
| Control and reversibility | easy edit, undo, hold, appeal; clear "you decide" moments | irreversible actions behind one emphatic button; no way back |
| Onboarding and practice | realistic failing examples; teach verification behavior; support champions and train-the-trainer | training that only shows happy paths; no time to learn |
| Appropriate incentives | reward accurate use and honest feedback; recognize reviewer judgment | surveillance that punishes disagreement or time; targets on approval rate or handle time alone |
| Value visibility | show time saved, errors avoided, better outcomes, user feedback | vague "AI transformation" narratives; unmeasured adoption targets |
| Trust repair | when wrong, notify affected users, explain, remedy, and describe the fix | quietly deleting complaints; "please try again" with no change |

Kocielnik et al. (2019) studied expectation-setting designs for an imperfect AI scheduling assistant: techniques that prepared users for imperfections improved acceptance, and different error-type tradeoffs changed subjective perceptions of accuracy. The lesson is not "lower expectations"; it is to **make the system's actual behavior legible before the first surprise** and to test how users respond to imperfect output, including how they react after the first error.

**Measure effective adoption:** eligible users completing the task with the tool, retention, time-to-task and error vs baseline, edits/overrides with reasons, abandonment after first error, workarounds/shadow use, and calibration surveys. "Monthly active users" and click-through are activity metrics; a tool that is used every day but causes silent harm is adopted, not effective. A tool that improves outcomes but sits unused at 20% activation has a product problem, not a model problem. Don't coerce adoption by removing the manual path for a task where the AI is not yet trustworthy.

## Product outcome metrics

A single metric will be optimized until it lies. Build a metric tree with a north star, guardrails, oversight/process signals, and lagging outcomes; then tie each layer to a counterfactual or baseline.

| Layer | Example metrics | What it tells you | How it gets gamed or misread |
|---|---|---|---|
| **Outcome (north star)** | correct resolution within SLA, time-to-resolution, decision accuracy on a judged sample, user task success, total cost to resolve | whether the decision got better or cheaper | "approval rate" and "AI usage" as proxies; cherry-picked happy path; no no-AI baseline |
| **Quality guardrails** | unsupported-claim rate, false-approve/false-reject on seeded cases, citation-support accuracy, correction/overturn rate, severity-weighted harm | whether errors are moving in a dangerous direction | seeded-set leakage or teaching to the gold cases; refusing hard cases to lift accuracy |
| **Oversight and process** | review coverage, reviewer active handle time, queue wait, gold-case accuracy, agreement, edits with reasons, hidden auto-approval rate | whether the human control is real and affordable | handle-time targets that incentivize rubber-stamping; reporting only averages; appeals hidden |
| **Trust and user experience** | calibrated reliance, comprehension of uncertainty, perceived control, appeal discoverability, abandonment, accessibility, satisfaction | whether users can use it well and recover from error | satisfaction-only studies; healthy approval from users who don't know they were wrong |
| **Cost and efficiency** | cost per successful outcome, reviewer hours per case, rework/retry cost, tool/LLM cost per case | whether the economics are real | cost per token/request that ignores failures and rework; offloading unpaid work to users |
| **Lagging and external** | appeals, complaints, chargebacks, churn/retention, audit findings, regulator/legal issues, worker wellbeing | the consequences that show up late | hidden or expensive appeal paths that suppress the signal; seasonality/confounding |

**Denominators and comparisons.** State what is in the denominator: "resolution rate" over all requests, over auto-routed requests, or over reviewed requests differ entirely; "review rate" = reviewed/total can fall because quality improved, because cases moved to an unreviewed fallback, or because the queue overflowed. Use a **no-AI or prior-workflow baseline** and a **human-alone baseline** where possible; the useful question is whether the AI+human combination beats both (complementary performance), not merely whether the AI alone looks good (Bansal et al., 2021). Run online comparisons with a randomized or staggered rollout, pre-register the primary metric, watch guardrails, and give the experiment enough time and sample for the decision; see [Evaluation & Metrics](ai-evaluation.md) for uncertainty and A/B design and [AI System Design](ai-system-design.md) for the metric-layering approach. Report trends with confidence intervals and slices (risk tier, case type, language, user group); averages over a mixed queue hide both the harm and the win.

**One rule:** the north star can move only if the guardrails hold. An efficiency gain that raises false approvals, appeals, or serious harm is not a win; a quality gain that consumes more reviewer time than the business can staff is not shippable. Make those tradeoffs explicit in the review, with the math.

## Usability and oversight evaluation

A good evaluation has three parts: a **moderated usability study** (can people do the job at acceptable time and workload?), a **seeded oversight accuracy audit** (does the human–AI system catch wrong proposals, or does it rubber-stamp them?), and **production telemetry** (what happens at scale, in the tail, over time?). Satisfaction surveys and SUS alone cannot detect automation bias; accuracy alone cannot detect unusable or unstaffable workflows.

### Worked study design (illustrative; adapt to your feature)

**Queue assumptions (synthetic):** 20,000 cases/day; 15% routed to human review = 3,000 cases/day; evidence-first, editable-approval design; mean active handle time 240 s/case → `3,000 × 240 s = 720,000 s = 200 reviewer-hours/day`. At a hypothetical loaded cost of $30/h, that is $6,000/day. A fast-approve redesign (collapsed evidence, pre-selected approve) has mean handle time 90 s → `3,000 × 90 s = 270,000 s = 75 reviewer-hours/day`, saving 125 reviewer-hours/day ($3,750/day at $30/h). The break-even and harm arithmetic for that redesign is the negative result below; this section is about how you would *know* which design is which.

**Part A — moderated usability study (formative, 8–12 reviewers, 24–30 cases each).** Within-subject, counterbalanced order, realistic seeded cases, think-aloud, no queue pressure. Tasks: review and decide; edit a field and approve; reject with a reason; escalate; find conflicting evidence; explain a decision in one sentence. Measures: task completion, errors, active time-on-task (not just elapsed), evidence-open rate, confidence ratings, NASA-TLX workload (Hart & Staveland, 1988), SUS usability (Brooke, 1996), and a short comprehension check. Include at least one plausible-but-wrong AI proposal per participant to watch anchoring directly; debrief on what they noticed. Keep it small enough to iterate weekly, but do not use it to estimate production false-approve rates — participants are observed, cases are few, and task sets are curated.

**Part B — seeded oversight accuracy audit (summative, production-like, randomized).** Populate the review queue with a blinded mix of: (1) AI correct and policy-clean; (2) **plausible wrong** AI proposals (confident tone, wrong amount/eligibility/recipient; validated by domain experts and hard enough not to be obvious); (3) correct proposals with **fabricated or misleading citations**; (4) missing or conflicting evidence that should trigger clarification/escalation; and (5) a comparison arm without the AI recommendation (or with the recommendation hidden until after the reviewer's first-pass judgment) for a subset. Randomize per reviewer/case, refresh seeds, and keep them out of training and examples. Primary measures: **false-approve rate on plausible-wrong proposals**, **false-reject rate on correct proposals**, accuracy delta versus the no-AI arm, and active handle time; secondary: evidence-open rate, edit rate, confidence, workload. Report proportions with confidence intervals (Wilson for small rates) and cluster by reviewer; pre-register primary outcomes and the analysis; don't stop early on a lucky run.

**Part C — production telemetry and user-side study.** Track review coverage, active time, queue wait, edit/override patterns, appeal/overturn rates, hidden auto-approval, and slice outcomes in production. For end users, run task-based usability sessions with 5–8 users per round: invoke the feature, read evidence, interpret uncertainty, correct a wrong answer, recover after a failure, find the appeal path. Measure comprehension, time-to-task, over-reliance (would they accept a wrong suggestion with AI shown vs hidden?), and accessibility. Automated probes in production (periodic unannounced gold cases, random audits of auto-approved decisions) complement the study; use them with care so they don't turn into distrust or gaming. See [MLOps & Production](ai-mlops.md) for gold-case operations and [Evaluation & Metrics](ai-evaluation.md) for sample-size and interval guidance.

**Sample-size arithmetic (illustrative).** To estimate a 6% false-approve rate on plausible-wrong proposals within ±3 percentage points at 95% confidence, a rough Wald calculation gives `n ≈ 0.06 × 0.94 × (1.96 / 0.03)² ≈ 241` seeded wrong proposals (use Wilson intervals for small rates; clustering by reviewer reduces effective n). At 10% wrong among 3,000 reviewed cases/day (300/day), that is under a day's worth of wrong proposals; at a 2% base rate (60/day), it takes about four days. This is why a low wrong-proposal rate makes automation bias hard to measure and why you need ongoing seeded audits and a random audit of auto-approved cases — not a one-off study. It also means a study with 20 wrong cases can miss a 6% vs 18% difference entirely.

### Automation-bias failure cases (synthetic, illustrative)

| Failure case | What happened | Probe that catches it | Design response |
|---|---|---|---|
| **Confident wrong draft accepted** | AI proposes a $4,000 refund citing an old policy; evidence collapsed; reviewer approves in 15 s | false-approve on plausible-wrong seeds with AI shown vs hidden/no-AI arm; approval-without-evidence-expansion rate | show current policy/conflict by default for high-value actions; explicit verification step; don't pre-focus Approve; make reject easy |
| **Fabricated citation passes** | AI cites "§4.2" that doesn't say what the answer claims; the link is dead or the reviewer never opens it | citation-support accuracy on seeded fabricated-citation cases; evidence-open and link-open telemetry | verify the cited span mechanically; show the exact quote/region and an "unverified" state; never style an unverified citation as authoritative |
| **Explanation increases reliance** | A fluent rationale makes a wrong proposal more persuasive; reviewers self-report higher confidence | A/B: evidence + rationale vs evidence only, on wrong seeds; measure false-approve and calibration, not satisfaction | label rationales as model-generated; show contrary evidence; test the display before shipping it; remember Bansal et al. (2021) |
| **Queue-pressure rubber stamp** | Median review time falls to 12 s under a 20 s SLA; accuracy on wrong seeds drops; evidence open rate 5% | accuracy on unannounced gold cases by time-in-shift and queue depth; handle-time distribution vs error | size SLAs to the task, route by risk, batch only low-risk cases, add capacity, don't tie incentives to speed alone |
| **Vigilance decrement and complacency** | After 90 minutes of correct AI suggestions, reviewers miss a seeded error; alert fatigue sets in | accuracy by time-in-shift/position-in-queue; periodic unannounced seeds; random audit of auto-approvals | breaks, rotation, shorter shifts, clear escalation triggers, periodic audit; measure fatigue and workload, not just throughput — complacency under automation is a well-documented risk (Parasuraman & Manzey, 2010) |

**Threats to validity:** seeded wrong cases are not the production distribution (a 10% wrong rate in the study may be 2% in production, changing the harm math); reviewers may recognize seeds; observed behavior differs from production; order and learning effects; reviewer selection (enthusiasts, not the real roster); the AI-correct arm can lull reviewers into complacency early; and user studies with 8 participants cannot establish rare-event rates. Pre-register what you will measure, report the limits, and triangulate with production audits.

## Security, privacy, reliability, and cost tradeoffs

Security theory lives in [Safety, Privacy & Reliability](ai-safety.md); this section names the product-oversight surfaces.

| Dimension | Oversight-specific surface | Control and tradeoff |
|---|---|---|
| Reviewer access | evidence includes PII/PHI, payment data, internal policy; reviewers may be contractors in another region | least privilege and need-to-know, redaction/field masking, access logging, secure review environment, retention limits; too little context produces bad verdicts, so define the minimum necessary evidence with privacy/legal |
| Separation of duties | self-approval, same-reviewer appeals, admin overrides, vendor staff access | four-eyes for high-value/irreversible actions; independent appeal pool; conflict-of-interest rules; tamper-evident decision log binding actor, exact payload, policy/evidence/model versions; separate duties for policy changes |
| Audit and records | reconstructed decisions for appeals, audits, and incidents; logs too rich become a privacy liability | log decision basis and references (not raw sensitive dumps unless needed); retention and deletion policy; access controls; test deletion across logs, caches, backups |
| Reliability | approval service/queue outage; stale policy or evidence between approval and execution; duplicate approvals/actions; partial side effects | fail closed for consequential actions; approvals expire and are revalidated at execution; idempotency + reconciliation for side effects; degrade autonomy **down** (more review/hold/async) not up; rehearse outage runbooks; see [Agent Harness](ai-agent-harness.md) and [AI System Design](ai-system-design.md) |
| Cost | reviewer time is the largest recurring cost; evidence retrieval, appeals, seeded audits, tooling, and queue idle time also cost | risk-tiered oversight, evidence-on-demand for low-risk cases, batched low-risk review, measured cost per successful outcome; don't "optimize" reviewer time without measuring error; quantify appeal cost |
| Fairness and accessibility | review quality may vary by language, accent, channel, disability, or user group; appeal path may be harder to find for some users | evaluate outcomes and oversight by slice; plain language, translation, accessible UI, multiple appeal channels; monitor reviewer disagreement across groups; see [Responsible AI](ai-responsible-ai.md) |
| Worker impact | handle-time targets and monitoring can incentivize speed over accuracy; reviewer privacy and wellbeing are product concerns | measure workload and fatigue; avoid punitive per-click surveillance; give break/rotation and escalation support; tie incentives to quality guardrails |

**Trust boundary:** the reviewer's view is a security-sensitive surface. If an attacker can inject content into a ticket or document that changes what the reviewer sees, or can trick a reviewer into approving an altered payload, the oversight control is bypassed. Treat reviewer-displayed evidence as untrusted content, bind approvals to exact payloads, and re-check authorization at execution (see [Safety, Privacy & Reliability](ai-safety.md) and [Agent Harness](ai-agent-harness.md)).

## Changed-constraint exercises and a negative result

1. **A regulator or enterprise contract requires no solely automated adverse decisions, plus a documented appeal.** Which actions move down the ladder? Who is the independent reviewer? What evidence and record must be retained? How does queue sizing change, and what do you promise about response time? What changes in product copy and user notice? (Check current law/guidance with counsel.)
2. **Reviewer capacity halves while case volume doubles.** Don't simply cut the review rate. Options: improve evidence UI and handle time; risk-tier so only uncertain/high-impact cases get full review; add a clarify/confirm band; raise the auto-test band only where a measured error budget supports it; add self-service remedy; escalate to leadership with the capacity math. What do you measure before and after?
3. **Users have low literacy or use a different language than the reviewers.** Evidence and error explanations need plain-language summaries, localized dates/currency/units, read-aloud, translated reason codes, and an accessible appeal path. What do you test with users, and which metrics by slice tell you the gap closed?
4. **The model provider ships a new version mid-queue.** Confidence calibration and error patterns shift; tool calls or citations may behave differently. What re-validation, re-calibration, re-training, and re-routing happens before the queue resumes? What happens to cases already reviewed under the old version?
5. **Users ignore the AI (disuse) even though it is measurably better on an offline eval.** Diagnose: expectations, workflow fit, trust repair after an error, incentives, awareness, or the eval's gap to real tasks. Would you force adoption by removing the manual path? Why not?

**Negative result — "the fast-approve redesign" (illustrative synthetic arithmetic, not a measured study).** A team replaces the evidence-first review screen with a one-click, pre-selected "Approve" and collapsed evidence. In the illustrative queue above, mean handle time falls from 4.0 min to 1.5 min: 200 → 75 reviewer-hours/day, saving **125 h/day** (≈ $3,750/day at a hypothetical $30/h loaded cost). Suppose a seeded audit with plausible-wrong proposals (10% of reviewed cases → 300/day) shows false-approve rising from 4% to 18%: `300 × 0.18 = 54` vs `300 × 0.04 = 12`, i.e., **+42 wrong approvals/day**. Break-even expected harm per wrong approval is `$3,750 / 42 ≈ $89`. If a wrong approval in this workflow costs $150 on average (remediation, customer harm, and appeal handling), the redesign loses `42 × $150 = $6,300/day` against $3,750 saved — a net **−$2,550/day** — and that is before trust damage and churn. The conclusion is not "never reduce reviewer time"; it is that **reviewer time saved is not a benefit until the error/harm increase is measured and priced.** The same arithmetic shows why base rate matters: at a 2% wrong-proposal rate (60/day), the same 14-point false-approve gap adds only 8.4 wrong approvals/day and break-even rises to ≈$446 per wrong action; at 20% (600/day), 84 extra wrong approvals/day and break-even falls to ≈$45. A design that is a clear win on low-stakes FAQ edits can be a clear loss on refunds or account closures. The fast-approve design passed the usability study (SUS and time looked great); it failed the oversight audit. That is why you run both.

## Spoken answer, follow-ups, and red flags

**60–90-second skeleton for "How would you design the product and human-oversight layer for this AI feature?"**

> "Start with the decision and who bears the harm. If the action is consequential or hard to reverse, the default is decision support or draft-and-approve, not autonomy; I'd grant autonomy per action class, starting low and earning it with measured error budgets, sampled audits, and an appeal path. The reviewer sees the exact proposed action, the supporting evidence with source/version/region, contrary or missing evidence, and the reason it was routed. Uncertainty is shown only when calibrated; otherwise I use rule-based flags, clarification, or handoff — with an explicit path rather than a dead end. Approvals bind to the executable payload; edits actually execute, revalidate, and can trigger re-approval if the risk class changes; batch approvals are bounded; timeouts never auto-approve. Failures and partial success are explicit states; appeals go to an independent reviewer with authority to remedy, and overturns feed labels and evals. I'd evaluate reviewer time and errors together: timed usability sessions, a seeded audit with plausible-wrong proposals and a no-AI arm to detect automation bias, plus production telemetry. For the numbers: reviewer-hours = cases/day × review fraction × handle time; time saved only counts if the harm-protection holds. The north star is correct resolution or task success, with guardrails on false approvals, appeals, and serious harm — not approval rate or handle time."

**Likely follow-ups:** "What if reviewers approve everything?" (measure seeded wrong-proposal false approvals, evidence-open, time; revisit rung/UI/incentives); "How do you know it's automation bias and not bad seeds?" (validate seeds with domain experts, compare with/without AI, blind first-pass, inspect reasoning); "What makes an approval real?" (exact payload binding, edits execute, expiry/revalidation, no self-approval, audit trail); "How do you set the abstention threshold?" (coverage–risk curve on validation, harm asymmetry, capacity, held-out check); "What happens on timeout?" (close/expire, never auto-approve; re-route or hold); "How do you handle a model version change?" (re-validate calibration, seeds, routing, and reviewer training before resuming); "How would you appeal 100k decisions/day?" (risk-tiered + independent pool + discoverability + timeline + remedy + labels); "What metric would tell you to kill the feature?" (harm/guardrail breach, appeal/overturn spike, no outcome benefit vs baseline, or unstaffable oversight cost).

**Red flags:** "human in the loop" as a compliance checkbox; approval rate or AI usage as the north star; handle-time targets without error guardrails; pre-selected approve/hidden evidence on high-stakes actions; reviewer edits stored as comments; fabricated or unverified citations styled as verified; showing an uncalibrated 97% confidence; abstention that says "I can't help with that" with no path; routing overflow auto-approves; appeals decided by the same reviewer or model; the appeal button is undiscoverable; batch-approve-all on irreversible actions; no no-AI or human-alone baseline; SUS/satisfaction used as the only oversight evaluation; no seeded wrong-case audit; treating reviewer cost as free.

## Primary references and revision date

**Chapter reviewed: 24 December 2026.** Research citations and governance documents below are dated; regulatory obligations, guidance, and platform capabilities change — verify current applicability with counsel and governance owners. The queue, cost, and break-even numbers in this chapter are **illustrative synthetic arithmetic**, not measured results or benchmarks.

- **Human-automation interaction:** Parasuraman & Riley, "Humans and Automation: Use, Misuse, Disuse, Abuse," *Human Factors* 39(2), 1997, doi:10.1518/001872097778543886; Lee & See, "Trust in Automation: Designing for Appropriate Reliance," *Human Factors* 46(1), 2004, doi:10.1518/hfes.46.1.50.30392; Skitka, Mosier & Burdick, "Does automation bias decision-making?" *International Journal of Human-Computer Studies* 51(5), 1999, doi:10.1006/ijhc.1999.0252; Parasuraman & Manzey, "Complacency and Bias in Human Use of Automation: An Attentional Integration," *Human Factors* 52(3), 2010, doi:10.1177/0018720810376055.
- **Human–AI decision making:** Green & Chen, "The Principles and Limits of Algorithm-in-the-Loop Decision Making," *PACM HCI* (CSCW), 2019, doi:10.1145/3359152; Bansal et al., "Does the Whole Exceed its Parts? The Effect of AI Explanations on Complementary Team Performance," CHI 2021, arXiv:2006.14779; Zhang et al., "Effect of confidence and explanation on accuracy and trust calibration in AI-assisted decision making," AIES 2020, doi:10.1145/3351095.3372852; Kocielnik et al., "Will You Accept an Imperfect AI? Exploring Designs for Adjusting End-user Expectations of AI Systems," CHI 2019, doi:10.1145/3290605.3300641.
- **Interaction and measurement instruments:** Amershi et al., "Guidelines for Human-AI Interaction," CHI 2019, doi:10.1145/3290605.3300233; Hart & Staveland, "Development of NASA-TLX (Task Load Index)," *Advances in Psychology* 52, 1988, doi:10.1016/S0166-4115(08)62386-9; Brooke, "SUS: A 'Quick and Dirty' Usability Scale," in *Usability Evaluation in Industry*, 1996, doi:10.1201/9781498710411-35.
- **Governance and legal snapshots (verify current status):** NIST, *AI Risk Management Framework (AI RMF 1.0)*, January 2023, doi:10.6028/NIST.AI.100-1; NIST, *AI 600-1: Generative AI Profile*, July 2024, doi:10.6028/NIST.AI.600-1; GDPR Article 22 and Article 29 Working Party, *Guidelines on Automated individual decision-making and Profiling*, WP251rev.01 (2018); Regulation (EU) 2024/1689 (EU AI Act), Article 14 human oversight, published OJ 12 July 2024 — check current implementation dates and guidance. Google PAIR, *People + AI Guidebook* (2019; check the site for updates), https://pair.withgoogle.com/guidebook/ — practical expectation-setting and feedback patterns.
- **Related chapters:** [AI System Design](ai-system-design.md) (human review and fallback), [MLOps & Production](ai-mlops.md) (review operations, staffing, gold cases), [Evaluation & Metrics](ai-evaluation.md) (calibration, uncertainty, experiments), [RAG Deep Dive](ai-rag.md) (grounded citations), [Agent Harness](ai-agent-harness.md) (approval mechanics), [Safety, Privacy & Reliability](ai-safety.md) (threat modeling), [Responsible AI](ai-responsible-ai.md) (fairness, governance, documentation), [Multimodal, Document & Voice AI](ai-multimodal-document-voice.md) (evidence in documents and voice).

**Follow-ups for the reader:** pick one real feature and write its decision-rights table, then test it against the failure cases in this chapter; replace the illustrative queue rates with measured handle times and seeded-case rates; and have a domain expert review the plausible-wrong seeds before you trust any automation-bias result.
