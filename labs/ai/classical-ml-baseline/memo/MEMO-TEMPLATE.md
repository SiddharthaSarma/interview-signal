# Ship / do-not-ship memo — exercise template

Copy this template into your submission, fill every bracket from the pinned
outputs and your own run, and keep it to one page. Use the frozen-protocol
report only; the leaky diagnostics belong in the negative-case section of your
notes, not as evidence here.

- **Decision (one line, unambiguous):** SHIP / DO NOT SHIP / CONDITIONAL PILOT —
  and exactly what is being shipped or not shipped (automated action? fixed
  cutoff? review-queue ranking? which model?).
- **What is being decided:** task, reviewer capacity and scope, cost model,
  operational constraint, what is out of scope.
- **Evidence (numbers, not adjectives):**
  - Protocol/split and why it is leakage-safe (accounts, near-dups, time, adaptive categories).
  - Selected model and why (validation PR-AUC + tie-break); note the losing baseline and any negative result.
  - Held-out operating point: confusion matrix, precision, recall, F1, PR-AUC, and the account-clustered 95% intervals; why cluster intervals, not just Wilson.
  - Cost and capacity: actual cost at the capacity-controlled point vs never-review, always-review (capacity violation?), and oracle ceiling; savings; flagged/capacity.
  - Fixed validation cutoff drift check: what would happen if the fixed cutoff were deployed, and why capacity control matters.
  - Calibration: ECE/Brier validation vs test, mean predicted vs observed, what the reliability table shows.
  - Drift: label shift, score PSI, top feature PSI/unseen category/missing-rate shifts.
  - Error slices: worst recall slice, missingness-heavy rows, unseen channel, calibration gap slice, FN/FP concentration. Flag small samples.
- **Negative result / limitations:** at least two things the evidence does not establish (synthetic data, small n, cost assumptions, single split, unmodeled harm, no fairness/legal review, etc.).
- **Leaky-diagnostics diagnosis (optional but required for full marks):** one sentence per broken variant on what it would have inflated or hidden, and why it is invalid evidence.
- **Recommendation and gates:** if "do not ship", what would change the decision; if "conditional pilot", pre-register the success bar, operating rule (capacity-controlled queue), monitoring triggers, rollback, owner, and review date.
- **Residual risks accepted / not accepted:** explicit list; anything that requires human review, legal, privacy, or security sign-off.
