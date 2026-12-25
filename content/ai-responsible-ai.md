# Responsible AI: Fairness, Human Factors & Governance — Interview Guide

A practical, interview-focused guide to the non-model decisions that determine whether an AI system is fair enough, reviewable enough, contestable enough, and accountable enough for its context: representation and measurement bias, subgroup evaluation, incompatible fairness criteria, automation bias, meaningful human review, accessibility, appeals and redress, documentation, audit ownership, and risk-tiered governance. Worked numbers are **illustrative and synthetic**, not measured benchmarks.

> **Interview framing:** Responsible AI is not a policy PDF bolted onto a model. It is the set of design, measurement, and governance choices that decide who is harmed when the system is wrong, whether they can contest it, and who is accountable when it fails. "The model is fair" is never a complete answer; "this decision system chooses criterion X, makes tradeoff Y visible, gives people a route to contest it, and has an owner who can stop it" is.

> **Role, level, and prerequisites.** Applied scientist or ML/AI engineer working on consequential decisions, with product or governance owners; senior (L3) for fairness, human-review, and governance design, with staff extending the same reasoning across audit ownership and risk tiers. Read after [AI Safety](ai-safety.md) (trust boundaries and authorization), [Evaluation & Metrics](ai-evaluation.md) (slices, uncertainty, judge calibration), and [MLOps & Production](ai-mlops.md) (review-queue operations and feedback loops); [AI Product & Human Oversight Design](ai-product-human-oversight.md) covers the product surface. Allow 45–55 minutes.

## Table of Contents
1. [What Responsible AI Interviews Test](#what-responsible-ai-interviews-test)
2. [Learning Contract and Non-Goals](#learning-contract-and-non-goals)
3. [Mental Model: The Decision System](#mental-model-the-decision-system)
4. [Representation and Measurement Bias](#representation-and-measurement-bias)
5. [Subgroup and Intersectional Evaluation](#subgroup-and-intersectional-evaluation)
6. [Incompatible Fairness Criteria](#incompatible-fairness-criteria)
7. [Automation Bias and Meaningful Human Review](#automation-bias-and-meaningful-human-review)
8. [Accessibility](#accessibility)
9. [Appeals and Redress](#appeals-and-redress)
10. [Worked Review and Redress Scenario](#worked-review-and-redress-scenario)
11. [Documentation and Audit Evidence](#documentation-and-audit-evidence)
12. [Audit Ownership and Risk-Tiered Governance](#audit-ownership-and-risk-tiered-governance)
13. [Dated Legal Snapshots](#dated-legal-snapshots)
14. [Tradeoffs: Privacy, Security, Reliability, and Cost](#tradeoffs-privacy-security-reliability-and-cost)
15. [Changed-Constraint Exercises and a Negative Result](#changed-constraint-exercises-and-a-negative-result)
16. [Spoken Answer, Follow-Ups, and Red Flags](#spoken-answer-follow-ups-and-red-flags)
17. [Sources and Further Reading](#sources-and-further-reading)

---

## What Responsible AI Interviews Test

Responsible-AI interviews test judgment under ambiguity: whether you can name the affected people, the construct being measured, the errors that matter, the tradeoff you chose, and the process that catches failures. They rarely reward a list of principles; they reward a defensible decision process.

| Signal | What good looks like |
|---|---|
| Problem framing | Names the decision, who is affected, severity, reversibility, scale, and the human role |
| Measurement | Distinguishes construct from proxy, checks label validity, reports subgroup metrics with uncertainty |
| Tradeoff reasoning | Explains why one fairness criterion was chosen and what it costs the other criteria |
| Human factors | Treats review as a designed control with authority, evidence, time, and measured quality — not a click |
| Redress | Provides notice, a human reconsideration path that can change the outcome, and a remedy |
| Accountability | Names owners, an independent audit, a stop authority, and evidence retention |

## Learning Contract and Non-Goals

**By the end of this chapter you should be able to:** identify representation and measurement bias in a proposed AI decision; compute subgroup uncertainty and say what a test set cannot show; derive fairness-criterion tradeoffs from base rates using Bayes' rule; distinguish meaningful human review from rubber-stamp oversight; design an appeal and redress path; specify model, data, system, and audit documentation; assign audit ownership and risk tiers; and describe legal snapshots with dates and scope without promising compliance.

**Non-goals:** this is not legal advice, a compliance certification, or a complete survey of every jurisdiction; laws change and applicability is fact-specific, so involve counsel. It does not duplicate security theory ([AI Safety](ai-safety.md) owns threat modeling, injection, tenant isolation, and incident response), evaluation mechanics ([LLM Evaluation](ai-evaluation.md)), or review-queue staffing arithmetic ([MLOps](ai-mlops.md)); it links to them. It does not claim that one fairness metric proves fairness or that "human in the loop" fixes bias.

## Mental Model: The Decision System

Fairness and accountability attach to the **decision system**, not to the model weights. A model score becomes harm or benefit through a threshold, a human step, a notice, an appeal, and an audit. Change any of those and the responsible-AI properties change.

```mermaid
flowchart LR
    P["Problem formulation: who is affected, what decision"] --> D["Data + construct + label"]
    D --> M["Model + threshold + decision policy"]
    M --> H["Human review + override"]
    H --> A["Notice + appeal + remedy"]
    A --> AU["Independent audit + monitoring"]
    AU -. "findings, incidents" .-> P
    AU -. "label and feature fixes" .-> D
```

Four questions organize every answer:

1. **Who is affected, and how?** Which benefit or burden, at what severity, reversible or not, at what scale, and which groups may be under-measured?
2. **What construct is being measured?** The job performance, health need, fraud risk, or learning outcome the decision cares about — not just the label or feature available.
3. **What can the person do about it?** Notice, human reconsideration, correction of data, and a remedy that can actually change the outcome.
4. **Who is accountable and can stop it?** A named process owner, an independent audit, a stop authority, and evidence that survives turnover.

This is the **sociotechnical** view: a technical fix inside a broken decision process does not make the process fair, and "fairness" in isolation is an abstraction that hides who chose the target, the population, and the threshold ([Selbst et al. 2019](https://doi.org/10.1145/3287560.3287598); [Passi & Barocas 2019](https://arxiv.org/abs/1901.02547)). Fairness is a property of the decision system as deployed; the model is one input to it.

## Representation and Measurement Bias

**Representation bias** means the data does not represent the people the system will decide about: who was sampled, who was excluded by the sampling frame, who never had access to the service, and whose outcomes were never recorded. **Measurement bias** means the label or feature is a poor proxy for the construct: the data measures something easier to observe, and the gap between proxy and target differs across groups. Related failure modes: **feature proxies** (correlated stand-ins for protected traits), **aggregation bias** (one model or label imposed on heterogeneous groups whose construct differs), and **deployment feedback** (the model changes the behavior it later learns from; see feedback loops in [Data-Centric AI](ai-data-centric.md)).

| Construct | Common proxy or label | Who is mis-measured | Better move |
|---|---|---|---|
| Can do the job | "Passed the hiring manager interview"; prestige employer; no employment gaps | Candidates outside the manager's reference class: career changers, returners, non-traditional paths | Structured work sample plus post-hire performance; remove gap penalties; calibrate interviewers |
| Needs extra care | Historical health cost or utilization | People who under-use care at the same need level (the [Obermeyer et al.](https://doi.org/10.1126/science.aax2342) cost-proxy example) | Predict need or risk directly; validate against clinical outcomes |
| Will re-offend | Arrests or prior contact with police | Communities with different policing intensity, not different behavior | Measure the outcome you care about and its data-generation process |
| Creditworthiness | Postal code, device, employment gaps | People with thin files or non-standard income | Validate alternative features against repayment; check error rates by group |

Behavioral risk scores are not the only version of this: an LLM's labels or a fine-tuned classifier inherit the same questions. Ask **"what would I measure if I could observe the real target?"**, write the construct statement, then check whether the label and features approximate it. Measurement modeling ([Jacobs & Wallach 2021](https://arxiv.org/abs/1912.05511)) makes the chain explicit: construct → operationalization → data → inference. A high accuracy number on a biased construct tells you the proxy was predicted well, not that the decision is good.

**Removing the protected attribute is not a fix.** Zip code, school, name, language, device, schedule, and career gaps are proxies. Fairness through unawareness can leave disparities intact while removing the very fields you need for measurement — and it can make the model less accurate for the groups who most need accommodation. Measure groups with privacy-protected self-ID or aggregate records where lawful; do not infer protected traits.

## Subgroup and Intersectional Evaluation

Averages hide failure. Report metrics by the dimensions that change outcomes, including intersections (for example, a group × language or group × career-break cell), with sample size and uncertainty. But **small subgroups produce noisy estimates** — an honest responsible-AI answer says what the test can and cannot detect.

**Worked example (synthetic; binary correctness, accuracy 0.85 overall, normal approximation, `z = 1.96` for a 95% interval).** Standard error is `SE = sqrt(p(1 − p) / n)`; half-width is `1.96 × SE`.

| Slice | n | SE | 95% CI half-width |
|---|---|---|---|
| Overall test set | 5,000 | 0.0050 | ±1.0 pp |
| Group A, 20% of test | 1,000 | 0.0113 | ±2.2 pp |
| Group B, 2% of test | 100 | 0.0357 | ±7.0 pp |
| Intersection C, 0.4% of test | 20 | 0.0798 | ±15.6 pp |
| Difference between two groups of n = 100 each | — | 0.0505 | ±9.9 pp |

The difference SE is `sqrt(SE₁² + SE₂²) = sqrt(2 × 0.001275) ≈ 0.0505`. **Consequence:** with 5,000 test items, a 2% group has only 100 rows; a 5-point accuracy gap against another 100-row group is inside the noise band. "We found no disparity" from 20 intersectional rows is not evidence of parity; "we found a 10-point gap" may not replicate. State the minimum detectable difference, or report `n` and the interval and say the slice is underpowered. Assumptions matter: rows are independent (repeated decisions per person or session cluster, so use cluster bootstrap or hierarchical models — see [Experimentation & Causal Inference](ai-experimentation-causal-inference.md)); near rates of 0 or 1, use Wilson or exact intervals; 20 slices create false positives unless comparisons are predeclared or corrected.

**What to do about it:** oversample small groups in the test set and weight back to the population; pool repeated rounds; target data collection; add qualitative review and complaints for harm that metrics miss; and report a per-slice table with `n`, rate, and CI for selection, TPR, FPR, and PPV. Set worst-slice floors with owners, as in the slice-based evaluation section of [LLM Evaluation](ai-evaluation.md). **Screening heuristic:** under the US EEOC Uniform Guidelines (29 CFR 1607.4(D), 1978), a selection rate below four-fifths (80%) of the highest group's rate "will generally be regarded" as evidence of adverse impact. It is a trigger to investigate, not a legal verdict and not a fairness criterion. In the worked scenario, rates of 5.0% and 3.5% give `3.5 / 5.0 = 0.70 < 0.80` — investigate.

## Incompatible Fairness Criteria

There is no single "fair" model. Common criteria equalize different things:

| Criterion | What it equalizes | Typical use | Main risk |
|---|---|---|---|
| Demographic parity (independence) | Positive rate across groups | Equal access when base rates should not drive allocation | Can select less-qualified candidates or ignore real need differences |
| Equal opportunity | True positive rate (TPR) across groups | Equal chance of a benefit among those who qualify | Allows unequal false-positive rates |
| Equalized odds | TPR and FPR across groups | Equal error rates when both false positives and false negatives harm | Can require large accuracy tradeoffs; may conflict with calibration |
| Predictive parity (PPV) and calibration | Equal PPV at the decision threshold, or predicted risk matching observed risk across score levels | Scores treated as risk and thresholds set per context | Equal PPV can coexist with unequal TPR/FPR; thresholds may differ by group; calibration alone does not equal equal error rates |
| Individual or counterfactual fairness | Similar treatment of similar people; outcomes under a changed attribute | Rights-based or causal framing | Requires a similarity metric or causal model that is itself contestable |

**Impossibility, with arithmetic.** Suppose the true positive rate is 0.80 and the false positive rate is 0.10 in both groups, but base rates differ: 30% in Group A and 10% in Group B. Per 1,000 people:

| Group | Positives | TP | FN | Negatives | FP | TN | PPV = TP / (TP + FP) |
|---|---|---|---|---|---|---|---|
| A (30% base rate) | 300 | 240 | 60 | 700 | 70 | 630 | 240 / 310 = 0.774 |
| B (10% base rate) | 100 | 80 | 20 | 900 | 90 | 810 | 80 / 170 = 0.471 |

Equal TPR and FPR produce a **large PPV gap**. Alternatively, force equal PPV of 0.50 and equal FPR of 0.10: for A, `0.50 = 0.30t / (0.30t + 0.70 × 0.10)` gives `t ≈ 0.233`; for B, `0.50 = 0.10t / (0.10t + 0.90 × 0.10)` gives `t = 0.90`. Equal PPV and equal FPR therefore require TPRs of about 0.23 and 0.90. With unequal base rates you cannot generally have calibration (or equal PPV), equal TPR, and equal FPR at once ([Kleinberg et al. 2016](https://arxiv.org/abs/1609.05807); [Chouldechova 2017](https://arxiv.org/abs/1703.00056)); the criteria encode different value choices ([Friedler et al. 2021](https://doi.org/10.1145/3433949)).

**So how do you choose?** Start from the decision and who bears each error. For a benefit (interview, loan, scholarship), a false negative denies someone who would have succeeded, while a false positive spends a scarce slot on someone who would not; equal opportunity speaks to the first harm, PPV to the second. For a harm (fraud flag, benefits fraud, safety alert), a false positive wrongly penalizes an innocent person — often a larger harm — while a false negative misses a real case; equalized odds speaks to both. Calibration matters when a score is interpreted as a risk and thresholds are set by context, but "calibrated" does not mean "fair": at the same score, one group can be sicker or more qualified. Write down the choice, the error that matters, who bears it, the tradeoff accepted, and who approved it — then monitor it. Do not promise all criteria at once.

## Automation Bias and Meaningful Human Review

**Automation bias** is the tendency to over-trust an automated recommendation, miss errors, or fail to act on contradictory evidence. Related failures: **automation complacency** (less vigilance), **misuse** (over-reliance), and **disuse** (ignoring a useful system). Bainbridge's "ironies of automation" ([1983](https://doi.org/10.1016/0005-1098%2883%2990046-8)) notes that automating the easy parts leaves people with the hard residual tasks while eroding the skills to do them; Elish's "moral crumple zone" ([2019](https://doi.org/10.17351/ests2019.260)) describes responsibility being assigned to a human operator who had little actual control. Evidence that this is not hypothetical comes from human-factors research and reviews such as [Parasuraman & Riley](https://doi.org/10.1518/001872097778543886), [Skitka et al.](https://doi.org/10.1006/ijhc.1999.0252), and [Lyell & Coiera](https://doi.org/10.1093/jamia/ocw105).

A **"human in the loop"** is only a control if a person can realistically exercise judgment. Meaningful review is a designed property with six conditions ([Santoni de Sio & van den Hoven 2018](https://doi.org/10.3389/frobt.2018.00015) argue that meaningful human control requires more than a click — the reviewer must be able to track the relevant state and trace the decision):

| Condition | Question to ask | Failure mode |
|---|---|---|
| **Authority** | Can the reviewer override, reject, edit, escalate, or stop the action? | "Review" button approves only; no undo |
| **Information** | Are sources, extracted fields, known limits, and uncertainty shown — not just a score or model-written rationale? | Reviewer sees a persuasive summary and no evidence |
| **Time** | Is the handle-time budget compatible with the queue and SLA? | 5 seconds per case; defaults approve |
| **Competence** | Are reviewers trained, calibrated, and supported with gold cases and feedback? | Untrained staff; no error feedback |
| **Independence** | Is the reviewer separate from the model owner, with no pressure to hit approval targets? | Builder reviews own work; throughput bonus |
| **Accountability** | Is the verdict logged with reasons, audited, and tied to an owner? | No records; no sampling; no consequences |

**Design and measurement:** show evidence before the model recommendation where feasible (blind-first review), require a structured verdict and reason code, use seeded gold cases (known verdicts hidden in the queue) to measure false-approve and false-reject rates, audit a random sample of auto-approved cases, use a second reviewer for high-risk borderline cases, and track time per case, override rate, and — critically — cases where a confidently wrong model was caught. "Review rate 100%" and "override rate 0%" are not success metrics; they often mean the reviewer is a rubber stamp. **Capacity arithmetic (illustrative):** 10,000 decisions/day, 8% routed to review = 800; at 6 minutes each that is `800 × 6 = 4,800 minutes = 80 reviewer-hours/day`; at 5 productive hours per reviewer-day, about 16 reviewer-days/day. Staff 4 and the effective time is 1.5 minutes per case — the design, not the reviewer, has made review meaningless. Staffing and utilization are covered in [MLOps human review operations](ai-mlops.md); the product surface and uncertainty UX are in [AI Product & Human Oversight Design](ai-product-human-oversight.md); the security control surface is in the human oversight section of [AI Safety](ai-safety.md).

## Accessibility

An AI system that disabled people cannot use or contest is not responsible, however accurate the model. **Accessibility** must cover the end-user interface, the generated output, the evidence/review screen, and the appeal channel.

[WCAG 2.2](https://www.w3.org/TR/WCAG22/) (W3C Recommendation, 12 December 2024) organizes success criteria under **Perceivable, Operable, Understandable, Robust (POUR)** at levels A, AA, and AAA. AI-specific traps and practical responses:

- **Generated media and charts** need text alternatives and equivalent descriptions; an image or chart that carries decision evidence needs an accessible equivalent.
- **Streaming and dynamic output** must expose status messages to assistive technology (WCAG 4.1.3), keep keyboard focus predictable, and avoid moving or auto-updating content that cannot be paused. Streaming text must not pull focus or make the evidence disappear.
- **Review and appeal screens** need labels, error identification and suggestions (3.3.1, 3.3.2, 3.3.3), keyboard operation, visible focus, adequate target size (2.5.8), and timeouts that do not punish people who need longer to read evidence (2.2.6).
- **Plain language and alternatives:** offer an accessible alternate channel (phone, email, in-person), language support, and human help for people who cannot use the form — not as a second-class route.
- **Do not use an accessibility overlay as a fix.** Fix semantics in the product: headings, labels, roles, reading order, captions/transcripts for voice and video, accessible documents (not scanned PDFs alone), and accessible authentication (3.3.8).

Test with automated tools **and** keyboard-only and screen-reader sessions, and include disabled users in research; automated checkers catch only a fraction of barriers. Make accessibility criteria part of design review, acceptance, and evals rather than a launch-week retrofit; accessible design is usually cheaper, and it also improves usability for everyone. Legal snapshots (WCAG 2.2, the US ADA Title II web rule, the EU Accessibility Act) are in [Dated Legal Snapshots](#dated-legal-snapshots); scope varies by jurisdiction and sector, so verify with counsel.

## Appeals and Redress

Errors are inevitable, so a responsible system needs a route from "the decision was wrong" to "the decision was changed." An appeal is not a support ticket; it is a **contestability** mechanism.

| Stage | What it must provide | Failure mode |
|---|---|---|
| **Notice** | What was decided, the main factors or data used, how to correct data, how to appeal, deadline, language, accessible formats | "Decision: rejected"; no factors; appeal link buried in a footer |
| **Channel** | Human review, not a model; accessible and multi-channel; no retaliation; support to understand the process | Only a web form; phone staff cannot access the file |
| **Review** | A different reviewer with authority; original evidence plus corrections; no deference to the model score; documented reasoning | Same reviewer; rubber stamp; "the model said so" |
| **Remedy** | Overturn, re-run, reopen a slot, correct the record, compensate, apologize, fix the process | Overturn without any change to the decision or system |
| **Record and learn** | Appeal ID, reason codes, outcome, root cause, fix, aggregate reporting; appeal metrics reviewed by governance | Appeals closed without root-cause fixes; no reporting |

**Metrics** (with denominators): appeal rate (`appeals / adverse decisions`), overturn rate (`overturned / resolved`), share resolved within SLA, time to resolution, reason-code mix, root-cause fix closure, repeat-appeal rate, and subgroup differences in overturn or timeliness. A **low appeal rate is not proof of fairness** — it can mean notice is buried or the channel is inaccessible; a **high overturn rate is a quality signal** about the first-line decision. Track whether notice was delivered and reachable (accessibility, language), not only whether an appeal was filed.

GDPR Art. 22(3) is a useful design reference where it applies: for decisions based solely on automated processing with legal or similarly significant effects, the controller must safeguard the right to obtain human intervention, express a point of view, and contest the decision. It does not apply to every AI feature, and sector rules (for example, adverse-action notice rules for consumer credit in the US) differ; see [Dated Legal Snapshots](#dated-legal-snapshots). Design the appeal path so a human can genuinely change the outcome; a "human review" that always confirms the score is not redress. Link logs and evidence retention to the audit-log material in [AI Safety](ai-safety.md), and queue operations to [MLOps](ai-mlops.md).

## Worked Review and Redress Scenario

**Harbor Support (fictional company; synthetic and illustrative data).** Harbor uses an AI résumé screen for a customer-support specialist role: 4,000 applicants in Q3 2026; the screen ranks candidates; a recruiter reviews those above a threshold; advancing means a structured interview. Rejections below the threshold are auto-generated with a notice that links to an appeal form and a phone line. Policy ownership: VP Talent Acquisition (process owner), ML engineer (model owner), Internal Audit (independent), Privacy, Accessibility lead, and a separate appeals reviewer outside the hiring team.

**What the quarter showed.**

| Finding | Evidence | Arithmetic |
|---|---|---|
| Advancement gap by self-identified group | Group A: 140 of 2,800 advanced; Group B: 42 of 1,200 | A: `140 / 2,800 = 5.0%`; B: `42 / 1,200 = 3.5%`; ratio `3.5 / 5.0 = 0.70` (below the 0.80 four-fifths screening heuristic → investigate) |
| Candidate R (pseudonym) appealed | R's notice listed "recent role continuity" and "customer-facing years"; R's 3-year volunteer coordinator role and 18-month caregiving break were parsed as no experience | A reviewer corrected the record and advanced R; three more appeals showed the same parsing pattern |
| Appeal volume and speed | 18 appeals from 3,818 rejected applicants; 7 overturned; 14 resolved within the 10-business-day SLA | `18 / 3,818 = 0.47%`; `7 / 18 = 38.9%`; `14 / 18 = 77.8%` |
| Appeal root causes | 4 date/role parsing errors; 2 duplicate or merged profiles; 1 reviewer applied an outdated rubric | Root-cause fixes owned by the model owner and recruiting operations |
| Review quality (seeded audit) | 40 known-weak candidates inserted into the recruiter queue; 16 advanced when the model score was shown first; after an evidence-first step and reason codes, 6 advanced | `16 / 40 = 40%` → `6 / 40 = 15%` (illustrative; shows the anchoring risk, not a general rate) |

**Root-cause analysis.** A date parser misclassified volunteer, sabbatical, and caregiving entries as unemployment, and the model's "recent role continuity" feature penalized the resulting gaps. The parser affected 220 applications (150 in Group B, 70 in Group A). Re-scoring those 220 corrected records under the same model and threshold would have advanced 11 more candidates: 4 in Group A and 7 in Group B. Recompute: A `144 / 2,800 = 5.14%`; B `49 / 1,200 = 4.08%`; ratio `4.08 / 5.14 = 0.79` — still just below 0.80. So the data fix narrows the gap but does not close it; the "continuity" feature remains a proxy that mis-measures relevant experience. The label is also suspect: "recruiter advanced" measures a pre-hire decision, not job performance, and should be validated against structured interview and post-hire outcomes.

**Remediation and redress (what actually changed).**

- **Data and model:** fix the parser; remove the "recent role continuity" gap feature; retrain with the corrected cohort and validate on a time-based holdout; publish per-slice metrics with `n` and confidence intervals. Do not tune the threshold per group (see the negative result below).
- **Redress:** re-score the 220 affected applications and offer interviews to those who cross the threshold; the 7 appellants whose decisions were overturned receive a corrected decision and an apology; the other affected applicants are notified and given a priority reconsideration window. Findings feed the root-cause register.
- **Review design:** switch recruiter review to evidence-first; add reason codes; seed gold cases each week; sample-audit auto-rejections; when a rejection falls within a borderline band, route it to a human reviewer rather than auto-generating it. The audit's finding: review existed only for advances, so adverse decisions were effectively unreviewed unless appealed.
- **Notice and accessibility:** explain the main factors and the data-correction route in plain language; test the notice and appeal form with keyboard and screen-reader users; keep the phone/email alternative staffed. The notice's appeal link must survive a screen reader and a slow connection.
- **Governance:** process owner signs the remediation plan; model owner fixes; independent Internal Audit verifies closure through re-testing after 90 days; Privacy reviews the corrected data handling; the AI governance committee receives appeal metrics and the per-slice scorecard. The original threshold change was rejected because it closed the ratio while lowering the quality of advances and leaving the cause in place.

**What to say about the legal frame:** if Harbor recruits in the EU and the use is in scope, employment uses are among the AI Act's high-risk areas, with the amended obligations date shown below; if it operates in New York City, Local Law 144 may require an independent bias audit and candidate notice; other jurisdictions differ. The team asks counsel and records the applicability decision with dates — it does not announce "we are compliant."

## Documentation and Audit Evidence

Documentation is **evidence for a reviewer**, not marketing. It should be true, dated, versioned with the deployed bundle (see [MLOps registries](ai-mlops.md)), and explicit about what was not evaluated.

| Artefact | Questions it answers | Owner | Update trigger |
|---|---|---|---|
| **Data sheet / data statement** | What data, from whom, under what rights, collected how, known gaps and exclusions | Data owner | New source, taxonomy, or split |
| **Model card** | Intended use and out-of-scope uses; labels and features; metrics by slice with uncertainty; thresholds; limitations; version and owner ([Mitchell et al. 2019](https://arxiv.org/abs/1810.03993)) | Model owner | Retrain, feature, or threshold change |
| **System / decision card** | The decision, human role, notice and appeal path, guardrails, evaluation results, known failures, incident history | Process owner + product owner | Process or policy change |
| **Impact assessment** | Affected people, harms, risk tier, mitigations, tradeoffs, appeal and audit metrics, open risks | Governance/legal with process owner | Before launch; material change; annual review |
| **Audit report** | Scope, independence, sampling, findings, remediation, closure evidence | Independent audit | Per audit cycle; material incident |
| **Change log** | What changed, why, evals run, approver, date | Release owner | Every release |

For LLM applications the system card should also record provider and model pins, prompt version, retrieval/index version, tool set, guardrails, eval datasets, known failure modes, and the human review policy; [AI Safety](ai-safety.md) and [MLOps](ai-mlops.md) describe the versioned bundle and audit logs. Documentation reduces harm only when someone reads it, tests it, and can act on it — tie it to a review gate and an owner, not a wiki page.

## Audit Ownership and Risk-Tiered Governance

**Risk tiering** allocates controls by consequence rather than by enthusiasm. A workable design (a policy choice, not a legal classification — map it to applicable obligations with counsel):

| Tier | Illustrative uses | Minimum controls | Approval | Audit cadence |
|---|---|---|---|---|
| **Low** | Internal drafting or summarization; no consequential effect on people; no personal-data decisions | Named owner; model/system card; relevant evals; logging; acceptable-use policy | Product owner | Spot audit annually |
| **Medium** | Customer-facing advice; content ranking; limited account changes; recommendations people can ignore | Above, plus: human escalation for consequential actions, notice and appeal path for adverse decisions, subgroup evaluation, incident runbook | Business owner + risk/legal | Semiannual, and on material change |
| **High** | Employment, credit, insurance, housing, education, benefits, health, safety | Above, plus: impact assessment, meaningful human review of adverse decisions, appeals and redress with SLA, independent audit, monitoring and stop authority, vendor due diligence, committee sign-off | Accountable executive + governance committee | Annual, and after material change or incident |

Tiering criteria: severity of harm, reversibility, scale, reliance by vulnerable people, and legal or contractual triggers. A high tier is not a badge of virtue; it means the controls are real and resourced. If the resources do not exist, shrink the scope of the automation rather than pretending the tier is lower.

**Who owns what.** The common failure is that everyone "cares about fairness" and no one owns the audit or the remedy.

| Role | Accountable for | Independence check |
|---|---|---|
| **Process/accountable executive** | The decision, resources, sign-off, remediation, and the stop decision | Accountable to affected people and the board |
| **Model/technical owner** | Training, features, thresholds, evals, serving, model card, monitoring | Does not own the audit |
| **Data owner** | Lineage, rights, quality, deletion | Reports to data governance, not only the model team |
| **Independent audit** | Audit scope, sampling, findings, closure verification; access to data, models, logs, review records | Reports to the audit committee; not the builder ([Raji et al. 2020](https://doi.org/10.1145/3351095.3372873)) |
| **Privacy / DPO** | Lawful basis, data protection assessments, retention, sensitive-data handling in appeals | Independent reporting line where required |
| **Legal / compliance** | Obligations register, notices, contracts, vendor terms, regulator contact | Owns applicability decisions with counsel |
| **Accessibility lead** | WCAG conformance, user testing, procurement accessibility evidence | Can block launch on critical barriers |
| **Review operations manager** | Staffing, training, seeded gold cases, reviewer quality metrics, queue health | Does not set the model's threshold alone |
| **Appeals/remedy owner** | Independent reconsideration, SLA, remedy, root-cause handoff | Separate from original approvers where feasible |
| **Governance committee / board** | Tiering, risk acceptance, audit oversight, escalation | Receives metrics directly, not only summaries from the builder |

**Audit ownership questions to answer explicitly:** Who can access the data, model, logs, and review records without asking the model owner? What evidence is retained and for how long? Who tracks findings to closure, and what re-test proves it? Who can halt the system, and what happens when they do? Who talks to affected people? What happens to the audit when the vendor changes the model? For third-party systems, contract for audit rights, model-change notice, subprocessor disclosure, retention and training limits, and incident cooperation — the dependency is a governance risk, not an infrastructure detail.

## Dated Legal Snapshots

Legal and standards requirements move. The table below is **as checked on 24 December 2026**, is not legal advice, and is not a complete survey; scope, exemptions, and effective dates are fact-specific. Treat it as a dated obligations register: source, date, scope question, owner, review date.

| Snapshot (checked 2026-12-24) | What it provides, at a high level | Engineering implications | Primary source |
|---|---|---|---|
| **EU AI Act** (Regulation (EU) 2024/1689), as amended by the **AI Omnibus** (in force 27 Jul 2026) | Risk-tiered rules. Prohibitions 1–8 applied from 2 Feb 2025; the added ban on non-consensual intimate-content/nudification systems applies from 2 Dec 2026. GPAI obligations from 2 Aug 2025; general applicability 2 Aug 2026 with exceptions; transparency rules in Aug 2026. High-risk obligations for Annex III uses (including employment, credit, education) apply from **2 Dec 2027**; Annex I embedded-product uses from **2 Aug 2028**; enforcement by the AI Office and member-state authorities from 2 Aug 2026 | Risk classification, data governance, logging/traceability, technical documentation, human oversight, monitoring and incident reporting; the high-risk dates were extended in 2026, so verify the current text rather than relying on older timelines | [European Commission — AI Act](https://digital-strategy.ec.europa.eu/en/policies/regulatory-framework-ai) (page last updated 27 Nov 2026); [AI Omnibus, OJ L 2026/1744](https://eur-lex.europa.eu/legal-content/EN/TXT/?uri=OJ:L_202601744) |
| **EU GDPR**, Art. 22 (Regulation (EU) 2016/679, applicable since 25 May 2018) | Right not to be subject to a decision based solely on automated processing that produces legal or similarly significant effects, with exceptions; safeguards include human intervention, expressing a point of view, and contesting the decision; limits on special-category data | Meaningful (not nominal) human intervention, a contest path, records of logic and data, and a privacy basis for the fields measurement needs | [EUR-Lex — GDPR](https://eur-lex.europa.eu/eli/reg/2016/679/oj); text of Art. 22 mirrored at [gdpr-info.eu](https://gdpr-info.eu/art-22-gdpr/) |
| **US ADA Title II web and mobile rule** | Final rule published 24 Apr 2024; WCAG 2.1 AA is the technical standard for state and local government web content and mobile apps. An interim final rule published 20 Apr 2026 extended compliance to **26 Apr 2027** for entities with population ≥ 50,000 and **26 Apr 2028** for smaller entities and special districts. Applies to state/local government, not as a general private-sector web standard; private employment is covered by ADA Title I (reasonable accommodation), which is a different obligation | Accessibility requirements for public-sector AI interfaces, notices, and appeal screens; contract terms flow down to vendors; dates changed in 2026 | [ADA.gov fact sheet](https://www.ada.gov/resources/2024-03-08-web-rule/) (accessed 2026-12-24); [Federal Register IFR, 20 Apr 2026](https://www.federalregister.gov/documents/2026/04/20/2026-07663/extension-of-compliance-dates-for-nondiscrimination-on-the-basis-of-disability-accessibility-of-web) |
| **WCAG 2.2** (W3C Recommendation, 12 Dec 2024) | Testable success criteria under POUR at levels A, AA, AAA; extends WCAG 2.1; the ADA rule above still references WCAG 2.1 AA | Adopt WCAG 2.2 AA as the product target where feasible; map to sector requirements; test with users and assistive technology, not only automated checkers | [W3C — WCAG 2.2](https://www.w3.org/TR/WCAG22/) |
| **European Accessibility Act** (Directive (EU) 2019/882) | EU-wide accessibility requirements for specified products and services; transposition by June 2022 and application from **28 June 2025** for in-scope products and services, subject to transition rules | Accessibility acceptance criteria for in-scope digital services; verify product/service scope and national implementation | [European Commission — European Accessibility Act](https://ec.europa.eu/social/main.jsp?catId=1202&langId=en) (accessed 2026-12-24) |
| **New York City Local Law 144** (Int. 1894-2020, enacted 12 Dec 2021) | Automated employment decision tools: annual independent bias audit, publication of audit results, and candidate notice; enforced by the Department of Consumer and Worker Protection (enforcement began in 2023; check current rules and amendments) | Audit-ready hiring data, published summary, candidate notice, independent auditor; local scope is narrow and factual | [NYC Council Legistar — Int 1894-2020 / Local Law 2021/144](https://legistar.council.nyc.gov/LegislationDetail.aspx?ID=4344524&GUID=B051915D-A9AC-451E-81F8-6596032FA3F9) |
| **NIST AI RMF 1.0** (NIST AI 100-1, Jan 2023) and **NIST AI 600-1** (Generative AI Profile, Jul 2024) | Voluntary risk-management framework (Govern, Map, Measure, Manage) and playbook; a generative-AI profile adds suggested actions. NIST's page (accessed 2026-12-24) reports a draft revision, NIST SP 2400-101.ipd, released 9 Dec 2026 with comments through 8 Feb 2027 | Useful structure for a governance program, risk register, and documentation; voluntary guidance is not a compliance guarantee | [NIST AI RMF](https://www.nist.gov/itl/ai-risk-management-framework); [NIST AI 600-1](https://www.nist.gov/publications/artificial-intelligence-risk-management-framework-generative-artificial-intelligence) |

**What changed, and why dates belong in a register:** the ADA compliance dates were extended by a 2026 interim final rule; the EU high-risk dates were extended by the 2026 AI Omnibus; NIST has a draft revision in public comment. A design that hard-codes "the deadline is X" or an interview answer that promises "we are compliant" will be wrong or misleading. Capture the source, the checked date, the scope question, the owner, and the next review date; let counsel decide applicability. For a complete obligations picture, add sector rules (for example consumer-credit adverse-action requirements), contract terms, and local law — the table is a starting register, not exhaustive.

## Tradeoffs: Privacy, Security, Reliability, and Cost

| Dimension | Tradeoff | Practical control |
|---|---|---|
| **Accuracy vs fairness** | Equalizing error rates or selection rates may cost aggregate accuracy, or the "tradeoff" may be an artifact of a biased label | Try construct, feature, and label fixes first; if a tradeoff remains, state whose error increases, by how much, and who accepted it |
| **Privacy vs measurement** | Subgroup evaluation needs group data; collecting it creates risk, especially for small cells or inferred traits | Self-ID (not inference), minimum necessary fields, access limits, aggregation thresholds, purpose limitation; never use sensitive attributes for marketing or unrelated decisions |
| **Fairness vs security** | Fraud or abuse controls shift error rates across groups; adversaries adapt to thresholds | Measure false positives and false negatives by slice; keep security controls (see [AI Safety](ai-safety.md)) and fairness review of their error distribution; don't duplicate security theory in the fairness chapter |
| **Human review vs cost and capacity** | Review is labor, and understaffed review becomes rubber-stamp oversight | Budget reviewer-hours; cap queue and monitor time per case and gold-case accuracy; narrow automation before cutting review below the evidence needed |
| **Audit vs vendor opacity** | Third-party models and tools limit access to data, weights, and change history | Contract for audit rights, model-change notice, logs, subprocessors, retention/training limits; re-audit after material model changes; keep system-card pins |
| **Speed vs governance** | High-tier controls add review cycles | Tier the process: lightweight path for low-risk uses, mandatory gates for high-risk; governance theater — checklists nobody reads — is worse than none; audit the process itself |
| **Accessibility vs schedule** | Building accessible interfaces and alternatives takes design time | Treat it as an acceptance criterion with a budget; retrofits and legal exposure cost more; user testing is cheaper than remediation |

**Review capacity, once more with units (illustrative):** 10,000 decisions/day, 8% routed = 800 cases; 6 minutes each = 80 reviewer-hours/day; at 5 productive hours per reviewer-day, 16 reviewer-days/day. Staffing is a governance decision: if only 4 reviewer-days are funded, effective review time is `4 × 5 × 60 / 800 = 1.5 minutes` per case, and the "human review" is not the control it claims to be.

## Changed-Constraint Exercises and a Negative Result

**Exercise 1 — "Remove the protected attribute; then it's fair."** Proxies remain; removing the attribute also removes your measurement handle. Keep a privacy-protected self-ID for evaluation, audit the proxies and construct, and note that accuracy can fall for groups with non-traditional features. Do not infer sensitive traits.

**Exercise 2 — the appeals budget is cut and reviewers must handle 3,000 cases/day.** For a high-risk tier, that combination does not support automated adverse decisions. Narrow the scope of automation, keep a human channel for adverse decisions, or accept and document the risk at executive level with a remediation date. Removing notice is not a cost saving; it is a hidden harm.

**Exercise 3 — the legal snapshot moves.** The EU high-risk dates slipped to 2027/2028, the ADA web-rule dates moved to 2027/2028, and a local audit rule is added. Update the obligations register, re-check scope and tier, and tell stakeholders what changed and what did not. "The law is delayed, so we can deprioritize oversight" is the wrong inference: technical and reputational duties outlive deadlines.

**Exercise 4 — a subgroup has 40 rows in the test set and auditors demand subgroup accuracy.** Report the estimate with its interval and state that the slice is underpowered (at 85% accuracy and n = 40, the 95% half-width is about ±11 pp); oversample the slice in the next test version, pool rounds, or add qualitative review; do not claim parity or a specific gap from 40 rows.

**Negative result (hypothetical; illustrative; not a measured benchmark):** to close the `0.70` selection-rate gap in the scenario, a team lowers Group B's screening threshold so that 18 more Group B candidates advance. Group B becomes `60 / 1,200 = 5.0%`, matching Group A's 5.0%, and the ratio becomes `1.00`. But of those 18 additional advances only 4 met the structured interview bar (22%), against 21 of the original 42 (50%): Group B's PPV falls from `21 / 42 = 50.0%` to `(21 + 4) / 60 = 41.7%`. The audit also finds the change creates a different decision standard by group, invites legal and trust risk, and leaves the parser bug and the "continuity" proxy untouched. The fix that survived was repairing the parser, removing the biased feature, retraining, and re-auditing — after which the ratio was about 0.79, still monitored. **Lesson:** closing a ratio on paper is not redress; check which errors moved, whether the construct improved, and whether the root cause remains.

## Spoken Answer, Follow-Ups, and Red Flags

**Q: "You're asked to ship an AI screening feature for hiring. How do you make it responsible?"**

"First I'd clarify the decision and the risk tier: what the screen does, who sees it, and whether it merely ranks for human review or actually rejects. Then the construct: what 'will succeed in the role' means, whether the label is an interview decision or job performance, and which features are proxies. I'd audit representation and measurement, report subgroup and intersectional metrics with confidence intervals, and state the minimum detectable gap rather than claiming parity from small slices. I'd pick a fairness criterion from the error that matters — for hiring, false negatives deny candidates who would succeed, false positives waste interview slots — and show the tradeoff honestly. I'd make review meaningful: evidence before the score, authority to override, seeded gold cases, time per case, and an audit sample. Every rejected candidate gets a plain-language notice and an appeal to a human with authority and a remedy; I'd measure overturn rate and time to resolution. Then documentation, a named accountable owner, an independent audit, and a dated obligations register with counsel — not a compliance promise."

**Follow-ups:** Which fairness criterion, and why not the others? How do you know reviewers are not rubber-stamping? What would you do if a subgroup has only 30 test rows? Trace what happens after someone appeals. What would make you stop the rollout? Where does accountability sit when the model, vendor, recruiter, and review team all touched the decision?

**Red flags:** "we removed race and gender, so it's fair"; "human in the loop" with no authority, evidence, or time; announcing compliance or citing obsolete deadlines; "we'll add accessibility after launch"; appeals handled by the same team that owns the model; accuracy parity as proof of fairness; no collection of group data and therefore no measurement; audit owned by the model team; a model card written by marketing; treating efficiency gains from a biased proxy as progress.

## Sources and Further Reading

Links and dates checked 24 December 2026; legal snapshots are illustrative of scope and are not legal advice.

- **Fairness and measurement:** [Fairness and Machine Learning](https://fairmlbook.org/) (Barocas, Hardt & Narayanan, MIT Press, 2023); [Obermeyer et al., Dissecting racial bias in an algorithm used to manage the health of populations](https://doi.org/10.1126/science.aax2342), *Science* 366, 2019; [Chouldechova 2017](https://arxiv.org/abs/1703.00056); [Kleinberg, Mullainathan & Raghavan 2016](https://arxiv.org/abs/1609.05807); [Hardt, Price & Srebro 2016](https://arxiv.org/abs/1610.02413); [Corbett-Davies et al. 2017](https://arxiv.org/abs/1701.08230); [Friedler et al., The (Im)possibility of fairness](https://doi.org/10.1145/3433949), *CACM* 2021; [Dwork et al. 2012](https://arxiv.org/abs/1104.3913).
- **Measurement, framing, and auditing:** [Jacobs & Wallach, Measurement and Fairness](https://arxiv.org/abs/1912.05511); [Passi & Barocas, Problem Formulation and Fairness](https://arxiv.org/abs/1901.02547); [Selbst et al., Fairness and Abstraction in Sociotechnical Systems](https://doi.org/10.1145/3287560.3287598); [Buolamwini & Gebru, Gender Shades](https://proceedings.mlr.press/v81/buolamwini18a.html), 2018; [Raji & Buolamwini, Actionable Auditing](https://doi.org/10.1145/3306618.3314244), 2019; [Raji et al., Closing the AI Accountability Gap](https://doi.org/10.1145/3351095.3372873), 2020.
- **Human factors and control:** [Bainbridge, Ironies of automation](https://doi.org/10.1016/0005-1098%2883%2990046-8), 1983; [Parasuraman & Riley, Humans and Automation](https://doi.org/10.1518/001872097778543886), 1997; [Skitka et al., Does automation bias decision-making?](https://doi.org/10.1006/ijhc.1999.0252), 1999; [Lyell & Coiera, Automation bias and verification complexity](https://doi.org/10.1093/jamia/ocw105), *JAMIA* 2016; [Elish, Moral Crumple Zones](https://doi.org/10.17351/ests2019.260), 2019; [Santoni de Sio & van den Hoven, Meaningful Human Control over Autonomous Systems](https://doi.org/10.3389/frobt.2018.00015), 2018.
- **Documentation:** [Mitchell et al., Model Cards for Model Reporting](https://arxiv.org/abs/1810.03993), 2019; [Gebru et al., Datasheets for Datasets](https://arxiv.org/abs/1803.09010), 2018; [Bender & Friedman, Data Statements for NLP](https://aclanthology.org/Q18-1041/), *TACL* 2018; [Pushkarna et al., Data Cards](https://arxiv.org/abs/2204.01075), 2022.
- **Appeals and explanation:** [Goodman & Flaxman, EU regulations on algorithmic decision-making and a "right to explanation"](https://arxiv.org/abs/1606.08813), 2016/2017; [EUR-Lex — GDPR](https://eur-lex.europa.eu/eli/reg/2016/679/oj).
- **Standards, guidance, and legal snapshots:** [European Commission — AI Act](https://digital-strategy.ec.europa.eu/en/policies/regulatory-framework-ai) (last updated 27 Nov 2026); [AI Omnibus, OJ L 2026/1744](https://eur-lex.europa.eu/legal-content/EN/TXT/?uri=OJ:L_202601744); [ADA.gov web-rule fact sheet](https://www.ada.gov/resources/2024-03-08-web-rule/) and [Federal Register IFR, 20 Apr 2026](https://www.federalregister.gov/documents/2026/04/20/2026-07663/extension-of-compliance-dates-for-nondiscrimination-on-the-basis-of-disability-accessibility-of-web); [W3C WCAG 2.2](https://www.w3.org/TR/WCAG22/); [European Commission — European Accessibility Act](https://ec.europa.eu/social/main.jsp?catId=1202&langId=en); [NYC Council Legistar — Int 1894-2020](https://legistar.council.nyc.gov/LegislationDetail.aspx?ID=4344524&GUID=B051915D-A9AC-451E-81F8-6596032FA3F9); [NIST AI RMF](https://www.nist.gov/itl/ai-risk-management-framework) and [NIST AI 600-1](https://www.nist.gov/publications/artificial-intelligence-risk-management-framework-generative-artificial-intelligence); [EEOC Uniform Guidelines on Employee Selection Procedures, 29 CFR 1607.4(D)](https://www.ecfr.gov/current/title-29/subtitle-B/chapter-XIV/part-1607/subpart-A/section-1607.4). Management-system standards such as ISO/IEC 42001:2023 and ISO/IEC 23894:2023 also exist; verify current editions and scope.
