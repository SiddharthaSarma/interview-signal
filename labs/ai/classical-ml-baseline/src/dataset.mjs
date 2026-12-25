// Deterministic synthetic dataset generator for the classical-ML baseline lab.
//
// ALL ROWS ARE SYNTHETIC. The generator encodes deliberately dirty tabular data
// for an escalation-review triage task ("should a human reviewer look at this
// support ticket?"). Dirty properties are by construction, not sampled from any
// real product, customer, or benchmark:
//
//   - group dependency: the same account submits several tickets; an account's
//     latent risk/activity factor affects both features and the label.
//   - time dependency / drift: accounts belong to three disjoint, consecutive
//     cohorts (train days 0-27, validation days 28-34, test days 35-41). Later
//     cohorts are newer accounts with more prior tickets, slower responses,
//     larger refunds, more negative sentiment, and higher escalation prevalence.
//     The test cohort also contains a channel ("partner") never seen in train.
//   - missing values: nulls and dirty sentinel tokens ("NA", "unknown", "",
//     -1 for non-negative counters) plus a few numeric values encoded as strings.
//   - imbalance: positive (escalation) rate is low and rises from train to test.
//   - near-duplicates: ~14% of base tickets are cloned within the same account
//     and cohort with small numeric perturbations and the same label. The
//     `near_dup_cluster` provenance field is synthetic audit metadata and must
//     never be used as a feature.
//
// The frozen evaluation protocol lives in fixtures/eval-protocol.v1.json; this
// module only generates the dirty rows. Regenerating with the same seed and
// configuration reproduces fixtures/dataset.synthetic.v1.json exactly.

import { mulberry32, standardNormals, shuffle } from './rng.mjs';

export const DATASET_SEED = 20261259;

// Cohort boundaries are frozen; split.mjs reads them from the protocol fixture
// and tests assert the two agree.
export const COHORTS = [
  { name: 'train', accountStart: 1, accountCount: 80, dayStart: 0, dayEnd: 27, targetPrevalence: 0.085, drift: 0 },
  { name: 'validation', accountStart: 81, accountCount: 26, dayStart: 28, dayEnd: 34, targetPrevalence: 0.11, drift: 1 },
  { name: 'test', accountStart: 107, accountCount: 42, dayStart: 35, dayEnd: 41, targetPrevalence: 0.15, drift: 2 },
];

export const FEATURE_FIELDS = [
  'channel',
  'plan_tier',
  'prior_tickets_30d',
  'account_age_days',
  'avg_response_latency_min',
  'refund_amount_usd',
  'links_in_message',
  'sentiment_score',
  'message_length_chars',
];

export const LABEL_FIELD = 'escalation';
export const PROVENANCE_FIELDS = ['record_id', 'account_id', 'received_day', 'near_dup_cluster'];

export const NUMERIC_FIELDS = [
  { name: 'prior_tickets_30d', nonNegative: true, missingRate: [0.07, 0.08, 0.1], dirty: 'sentinels' },
  { name: 'account_age_days', nonNegative: true, missingRate: [0.04, 0.05, 0.06], dirty: 'sentinels' },
  { name: 'avg_response_latency_min', nonNegative: true, missingRate: [0.09, 0.12, 0.15], dirty: 'sentinels' },
  { name: 'refund_amount_usd', nonNegative: true, missingRate: [0.06, 0.07, 0.09], dirty: 'refund' },
  { name: 'links_in_message', nonNegative: true, missingRate: [0.03, 0.04, 0.05], dirty: 'sentinels' },
  { name: 'sentiment_score', nonNegative: false, missingRate: [0.08, 0.1, 0.13], dirty: 'sentinels' },
  { name: 'message_length_chars', nonNegative: true, missingRate: [0.02, 0.025, 0.03], dirty: 'sentinels' },
];

export const CATEGORICAL_FIELDS = [
  { name: 'channel', missingRate: [0.035, 0.05, 0.07] },
  { name: 'plan_tier', missingRate: [0.025, 0.04, 0.06] },
];

export function cohortForDay(day) {
  for (const cohort of COHORTS) {
    if (day >= cohort.dayStart && day <= cohort.dayEnd) return cohort;
  }
  throw new RangeError(`day ${day} is outside the frozen cohort windows`);
}

function clamp(value, lo, hi) {
  return Math.min(hi, Math.max(lo, value));
}

function roundTo(value, digits) {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

// Raw dirty encoding of a numeric value. `missing` controls whether the value
// is absent; the dirty token is chosen deterministically from the injected
// stream. The cleaned "true" value stays available to the label generator
// because labels are sampled from the latent pre-dirtiness features.
function dirtyNumeric(value, field, cohort, rng, missing) {
  const missingRate = field.missingRate[cohort.drift];
  const isMissing = missing ?? rng() < missingRate;
  if (isMissing) {
    if (field.dirty === 'refund' && rng() < 0.35) return -1; // -1 sentinel
    const r = rng();
    if (r < 0.55) return null;
    if (r < 0.75) return 'NA';
    if (r < 0.9) return 'unknown';
    return '';
  }
  // Occasionally store a present numeric as a string; the loader coerces it.
  const stringifyRate = field.dirty === 'refund' ? 0.04 : 0.015;
  if (rng() < stringifyRate) {
    return field.name === 'refund_amount_usd' ? value.toFixed(2) : String(value);
  }
  return value;
}

function dirtyCategorical(value, missingRate, rng, cohort) {
  const isMissing = rng() < missingRate;
  if (isMissing) {
    return rng() < 0.3 ? 'unknown' : null;
  }
  // Dirty case/whitespace variants. The loader trims and lowercases.
  const dirtyChance = 0.06 + 0.01 * cohort.drift;
  if (rng() < dirtyChance) {
    const variants = {
      email: 'Email',
      chat: ' chat ',
      phone: 'PHONE',
      web: 'Web',
      free: 'Free',
      plus: 'plus ',
      pro: 'PRO',
      enterprise: 'Enterprise',
      partner: 'Partner ',
    };
    return variants[value] ?? value;
  }
  return value;
}

function drawChannel(rng, cohort) {
  const weights =
    cohort.drift === 0
      ? [['email', 0.4], ['chat', 0.28], ['phone', 0.16], ['web', 0.16]]
      : cohort.drift === 1
        ? [['email', 0.37], ['chat', 0.29], ['phone', 0.16], ['web', 0.18]]
        : [['email', 0.3], ['chat', 0.3], ['phone', 0.14], ['web', 0.14], ['partner', 0.12]];
  let r = rng();
  for (const [value, weight] of weights) {
    if (r < weight) return value;
    r -= weight;
  }
  return weights[weights.length - 1][0];
}

function drawPlan(rng, cohort) {
  const weights =
    cohort.drift === 0
      ? [['free', 0.42], ['plus', 0.26], ['pro', 0.21], ['enterprise', 0.11]]
      : cohort.drift === 1
        ? [['free', 0.46], ['plus', 0.25], ['pro', 0.19], ['enterprise', 0.1]]
        : [['free', 0.52], ['plus', 0.23], ['pro', 0.17], ['enterprise', 0.08]];
  let r = rng();
  for (const [value, weight] of weights) {
    if (r < weight) return value;
    r -= weight;
  }
  return weights[weights.length - 1][0];
}

// Latent label logit before the per-cohort intercept shift. Features are the
// pre-missingness values, so the observed signal is learnable but dirty.
function labelLogit(trueFeatures, accountLatent, cohort) {
  const s = trueFeatures.sentiment_score;
  const refund = trueFeatures.refund_amount_usd;
  const prior = trueFeatures.prior_tickets_30d;
  const links = trueFeatures.links_in_message;
  const latency = trueFeatures.avg_response_latency_min;
  let logit = -2.9;
  logit += 0.95 * Math.max(0, -s - 0.05);
  logit += 1.1 * Math.log1p(refund / 40);
  logit += 0.35 * links;
  logit += 0.16 * prior;
  logit += 0.012 * Math.max(0, latency - 25);
  // Nonlinear interactions that a linear model cannot represent directly:
  // large refund + negative sentiment, and repeat contact + many links.
  if (refund > 90 && s < -0.2) logit += 1.5;
  if (prior >= 5 && links >= 2) logit += 0.8;
  if (trueFeatures.plan_tier === 'enterprise') logit -= 0.45;
  if (trueFeatures.channel === 'phone') logit += 0.3;
  if (trueFeatures.channel === 'partner') logit += 0.25;
  logit += 0.35 * accountLatent;
  logit += 0.1 * (cohort.drift === 1 ? 1 : 0);
  return logit;
}

function sigmoid(z) {
  if (z >= 0) {
    const e = Math.exp(-z);
    return 1 / (1 + e);
  }
  const e = Math.exp(z);
  return e / (1 + e);
}

// Find the intercept shift that makes the mean predicted probability equal the
// cohort target prevalence. Deterministic bisection on a monotone function.
function calibrateIntercept(logits, targetPrevalence) {
  let lo = -20;
  let hi = 20;
  for (let i = 0; i < 80; i += 1) {
    const mid = (lo + hi) / 2;
    let total = 0;
    for (const z of logits) total += sigmoid(z + mid);
    const mean = total / logits.length;
    if (mean < targetPrevalence) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}

function makeBaseRow({ accounts, account, cohort, day, rng }) {
  const drift = cohort.drift;
  const u = account.latent;
  // Account-level values + per-ticket noise. Normal(0,1) draws come from
  // account.normal / per-row draws so the stream is fully deterministic.
  const n = (k) => account.normals[account.normalCursor + k];
  const priorTickets = Math.max(0, Math.round(2.2 + 1.0 * u + 0.7 * n(0) + 0.6 * drift));
  const accountAge = clamp(Math.round(360 + 240 * u + 180 * n(1) - 90 * drift), 14, 1600);
  const latency = roundTo(clamp(12 + Math.exp(2.3 + 0.28 * u + 0.25 * n(2) + 0.18 * drift), 5, 600), 1);
  const refund = roundTo(clamp(Math.exp(2.8 + 0.45 * u + 0.55 * n(3) + 0.28 * drift), 0, 900), 2);
  const links = clamp(Math.round(0.8 + 0.5 * u + 0.6 * n(4) + 0.3 * drift), 0, 5);
  const sentiment = roundTo(clamp(-0.05 - 0.3 * u + 0.45 * n(5) - 0.12 * drift, -1, 1), 3);
  const messageLength = clamp(Math.round(Math.exp(5.3 + 0.15 * u + 0.25 * n(6) + 0.05 * drift)), 40, 2000);
  account.normalCursor += 7;

  const channel = drawChannel(rng, cohort);
  const planTier = drawPlan(rng, cohort);

  return {
    account_id: `A-${String(account.index).padStart(3, '0')}`,
    received_day: day,
    channel,
    plan_tier: planTier,
    prior_tickets_30d: priorTickets,
    account_age_days: accountAge,
    avg_response_latency_min: latency,
    refund_amount_usd: refund,
    links_in_message: links,
    sentiment_score: sentiment,
    message_length_chars: messageLength,
    _true: { channel, plan_tier: planTier, prior_tickets_30d: priorTickets, account_age_days: accountAge, avg_response_latency_min: latency, refund_amount_usd: refund, links_in_message: links, sentiment_score: sentiment, message_length_chars: messageLength },
    _accountLatent: u,
  };
}

function applyDirty(baseRow, cohort, rng) {
  const out = {
    account_id: baseRow.account_id,
    received_day: baseRow.received_day,
    channel: dirtyCategorical(baseRow.channel, CATEGORICAL_FIELDS[0].missingRate[cohort.drift], rng, cohort),
    plan_tier: dirtyCategorical(baseRow.plan_tier, CATEGORICAL_FIELDS[1].missingRate[cohort.drift], rng, cohort),
  };
  for (const field of NUMERIC_FIELDS) {
    const value = baseRow[field.name];
    const missingRate = field.missingRate[cohort.drift];
    out[field.name] = dirtyNumeric(value, field, cohort, rng, rng() < missingRate);
  }
  out.escalation = baseRow.escalation;
  out.near_dup_cluster = baseRow.near_dup_cluster;
  return out;
}

function makeAccounts(rng, cohort) {
  const accounts = [];
  for (let i = 0; i < cohort.accountCount; i += 1) {
    accounts.push({
      index: cohort.accountStart + i,
      latent: standardNormals(rng, 1)[0],
      normals: standardNormals(rng, 80),
      normalCursor: 0,
    });
  }
  return accounts;
}

/**
 * Generate the synthetic dirty dataset rows and metadata.
 *
 * @returns {{ meta: object, rows: object[] }}
 */
export function generateSyntheticDataset({ seed = DATASET_SEED, cohorts = COHORTS } = {}) {
  const rng = mulberry32(seed);
  const baseRows = [];
  let clusterCounter = 0;

  for (const cohort of cohorts) {
    const accounts = makeAccounts(rng, cohort);
    const cohortRows = [];
    for (const account of accounts) {
      const nRows = 6 + Math.floor(rng() * 4); // 6..9 tickets per account
      for (let r = 0; r < nRows; r += 1) {
        // Spread an account's tickets across its cohort window, biased toward
        // the start; some accounts have multiple tickets on the same day.
        const span = cohort.dayEnd - cohort.dayStart + 1;
        const day = cohort.dayStart + Math.floor(rng() * rng() * span);
        cohortRows.push(makeBaseRow({ account, cohort, day, rng }));
      }
    }

    // Sample labels from latent features with a calibrated intercept so the
    // cohort's expected prevalence matches its target.
    const logits = cohortRows.map((row) => labelLogit(row._true, row._accountLatent, cohort));
    const shift = calibrateIntercept(logits, cohort.targetPrevalence);
    for (const row of cohortRows) {
      row.escalation = rng() < sigmoid(labelLogit(row._true, row._accountLatent, cohort) + shift) ? 1 : 0;
    }

    // Near-duplicates: clone a deterministic ~14% subset of base rows inside
    // the same account and cohort, with tiny numeric perturbations and the
    // same label. Every row gets a cluster id; singleton rows have a unique
    // cluster, cloned rows share their base row's cluster.
    const nBase = cohortRows.length;
    const cloneFlags = cohortRows.map(() => rng() < 0.14);
    const rows = [];
    for (let i = 0; i < nBase; i += 1) {
      const base = cohortRows[i];
      clusterCounter += 1;
      const clusterId = `C-${String(clusterCounter).padStart(4, '0')}`;
      base.near_dup_cluster = clusterId;
      rows.push(base);
      if (cloneFlags[i]) {
        const perturb = standardNormals(rng, 4);
        const cloneTrue = {
          ...base._true,
          avg_response_latency_min: roundTo(clamp(base._true.avg_response_latency_min * (1 + 0.03 * perturb[0]), 5, 600), 1),
          refund_amount_usd: roundTo(clamp(base._true.refund_amount_usd * (1 + 0.04 * perturb[1]), 0, 900), 2),
          sentiment_score: roundTo(clamp(base._true.sentiment_score + 0.02 * perturb[2], -1, 1), 3),
        };
        // Clones keep the same day or the next day inside the cohort window.
        let cloneDay = base.received_day;
        if (base.received_day < cohort.dayEnd && rng() < 0.5) cloneDay += 1;
        rows.push({
          account_id: base.account_id,
          received_day: cloneDay,
          channel: base._true.channel,
          plan_tier: base._true.plan_tier,
          prior_tickets_30d: base._true.prior_tickets_30d,
          account_age_days: base._true.account_age_days,
          ...cloneTrue,
          links_in_message: base._true.links_in_message,
          message_length_chars: base._true.message_length_chars,
          escalation: base.escalation,
          near_dup_cluster: clusterId,
          _true: cloneTrue,
          _accountLatent: base._accountLatent,
          _isClone: true,
        });
      }
    }
    for (const row of rows) baseRows.push({ ...row, cohort: cohort.name });
  }

  // Apply dirtiness after label generation/cloning, shuffle, and assign record
  // ids. `clean` values are not stored; the loader must clean the dirty rows.
  const dirtyRows = baseRows.map((row) => {
    const cohort = cohorts.find((c) => c.name === row.cohort);
    const dirty = applyDirty(row, cohort, rng);
    return { ...dirty, _cohort: row.cohort, _isClone: Boolean(row._isClone) };
  });

  const shuffled = shuffle(dirtyRows, rng);
  const rows = shuffled.map((row, index) => ({
    record_id: `T-${String(index + 1).padStart(4, '0')}`,
    account_id: row.account_id,
    received_day: row.received_day,
    channel: row.channel,
    plan_tier: row.plan_tier,
    prior_tickets_30d: row.prior_tickets_30d,
    account_age_days: row.account_age_days,
    avg_response_latency_min: row.avg_response_latency_min,
    refund_amount_usd: row.refund_amount_usd,
    links_in_message: row.links_in_message,
    sentiment_score: row.sentiment_score,
    message_length_chars: row.message_length_chars,
    escalation: row.escalation,
    near_dup_cluster: row.near_dup_cluster,
  }));

  return {
    meta: {
      synthetic: true,
      generator: 'labs/ai/classical-ml-baseline/src/dataset.mjs',
      seed,
      label: 'escalation',
      task: 'predict whether a support ticket should be reviewed by a human escalation specialist',
      cohorts: cohorts.map((c) => ({
        name: c.name,
        day_start: c.dayStart,
        day_end: c.dayEnd,
        account_start: c.accountStart,
        account_count: c.accountCount,
        target_prevalence: c.targetPrevalence,
      })),
      note: 'Synthetic dirty data for a teaching lab. No real customers, tickets, or measurements. near_dup_cluster is provenance only and must never be used as a feature.',
    },
    rows,
  };
}
