# Reference error-slice memo (test operating point, synthetic data)

> Companion to `expected/report.v1.json` (`slices`), at the capacity-controlled
> operating point: logistic-regression threshold **0.3042**, **36/36** reviews,
> TP 23 / FP 13 / FN 32 / TN 296 (n = 364; 55 positives). All data are synthetic;
> small slices are noisy and several have only 5–12 positives. Slices with
> n < 25 or < 5 positives are excluded from rankings.

## Overall

- Recall **0.418** (23/55), precision **0.639** (23/36), F1 **0.505**.
- False negatives concentrate in the middle of the distribution:
  `prior_tickets 3–4` (19 of 32 FNs; 24 positives, recall 0.208), account age
  100–400 days (17 of 32; recall 0.320), `plan_tier=free` (15 of 32), refund
  ≥ $30 (15 of 32; recall 0.559).
- False positives concentrate in long-tenure accounts (> 400 days: 13 FPs,
  precision 0.480), rows with no missing fields (13 FPs), refund ≥ $30 (12 FPs),
  and `prior_tickets 5+` (9 FPs).

## Worst eligible slices (n ≥ 25, positives ≥ 5)

| Slice | n | Positives | TP | FN | Recall | Precision | Gap (obs − mean pred) |
|---|---:|---:|---:|---:|---:|---:|---:|
| `prior_tickets_30d` missing | 38 | 5 | 0 | 5 | **0.000** | 0.000 | +0.031 |
| `missing_fields` two_plus | 44 | 8 | 1 | 7 | **0.125** | 1.000 | +0.079 |
| `refund_band` missing | 32 | 8 | 1 | 7 | **0.125** | 1.000 | +0.124 |
| `account_age_band` short (<100) | 134 | 5 | 1 | 4 | 0.200 | 1.000 | −0.050 |
| `channel=partner` (unseen in train) | 52 | 12 | 4 | 8 | **0.333** | 0.800 | +0.056 |
| `prior_tickets_band` high (5+) | 54 | 25 | 18 | 7 | 0.720 | 0.667 | **+0.141** |

- **Missingness is the clearest failure cluster.** Rows missing
  `prior_tickets_30d` are 0/5 caught (16% of all FNs); rows with 2+ missing
  numeric cells are 1/8 caught (22% of FNs); rows missing refund are 1/8
  (22% of FNs). These rows are also under-scored (positive calibration gaps),
  so the model is not merely ranking them low — it is mis-calibrated on them.
- **The unseen channel under-ranks.** `channel=partner` (52 rows, 12 positives)
  has recall 0.333 at precision 0.800; it is encoded as `channel=__unseen__`
  (an all-zero/no-train-signal column), so partner tickets rely on other
  features. Partner rows account for 8 of 32 FNs (25%) and 12 of 55 positives;
  its calibration gap is +0.056.
- **High-prior-ticket rows are under-predicted.** `prior_tickets 5+` has recall
  0.72, but observed prevalence 46.3% vs mean predicted 32.2% → gap +0.141
  (the largest). This slice also contributes 9 FPs, so the fix is calibration
  and capacity reallocation, not simply "flag more".
- **Small slices are excluded:** channel missing (n=21), plan missing (n=20),
  account-age missing (n=20). Do not draw conclusions from their rates;
  missingness trends in the larger slices above are the reliable signal.

## What I would do first

1. **Fix missingness handling/data capture** for `prior_tickets_30d` and refund
   fields (and consider a missingness-aware fallback/route); add
   missing-indicator interactions or a separate scoring path for 2+ missing
   rows. This targets the largest FN concentration (0/5 and 1/8 recall slices).
2. **Route `partner` tickets explicitly** (known channel with unknown model
   behavior): either train with partner examples when available or keep them
   in human triage with a different priority rule; do not rely on the unseen
   indicator to rank them.
3. **Recalibrate before using scores for prioritization/cost**, especially for
   the high-prior-ticket and missingness slices (gaps up to +0.14); consider
   isotonic/Platt calibration on validation if the pilot requires absolute
   risk, and monitor ECE (0.018 → 0.059 under drift).
4. **Treat capacity-controlled ranking and slice monitoring as pilot gates:**
   at a 10% cap the overall recall is 0.418 (CI 0.242–0.609); any slice-level
   rule should be re-checked on a larger later cohort (5–12 positives here).

**Limitations of this memo:** synthetic data, one 364-row test split with 42
accounts and 55 positives; cluster-bootstrap intervals are wide; slice bands and
thresholds are analyst choices; missingness is not necessarily missing-at-random
in real data; no subgroup significance testing was performed. Numbers are
rounded from `expected/report.v1.json`.
