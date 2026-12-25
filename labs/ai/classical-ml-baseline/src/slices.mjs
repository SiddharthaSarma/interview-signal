// Error-slice analysis for the classical-ML baseline lab.
//
// Slices are defined on cleaned, observable features only (never on the label
// or on provenance). Bands are fixed in code so the analysis is reproducible;
// they are not optimized on test. Every slice reports counts, recall,
// precision, F1, observed prevalence, mean predicted score, and the calibration
// gap (observed prevalence - mean score). Slices with fewer than
// `minSliceSize` rows are flagged `smallSample` and excluded from the "worst
// slice" rankings: a 0/0 recall on 6 tickets is noise, not a finding.

import { binaryMetrics, confusionMatrix, predictAtThreshold } from './metrics.mjs';

const NUMERIC_FIELDS = [
  'prior_tickets_30d',
  'account_age_days',
  'avg_response_latency_min',
  'refund_amount_usd',
  'links_in_message',
  'sentiment_score',
  'message_length_chars',
];

function band(value, missingLabel, bands) {
  if (value === null || value === undefined) return missingLabel;
  for (const [label, test] of bands) {
    if (test(value)) return label;
  }
  return bands[bands.length - 1][0];
}

export const SLICE_DEFINITIONS = [
  {
    name: 'channel',
    description: 'Cleaned channel. "missing" = null after cleaning; "partner" is a channel that never appears in training (unseen category).',
    order: ['email', 'chat', 'phone', 'web', 'partner', 'missing', 'other'],
    key: (row) => row.channel ?? 'missing',
  },
  {
    name: 'plan_tier',
    description: 'Cleaned plan tier; "missing" = null after cleaning.',
    order: ['free', 'plus', 'pro', 'enterprise', 'missing', 'other'],
    key: (row) => row.plan_tier ?? 'missing',
  },
  {
    name: 'refund_band',
    description: 'Observed refund amount in USD with fixed bands <15, 15-30, >=30; missing values are their own band.',
    order: ['low (<15)', 'mid (15-30)', 'high (>=30)', 'missing'],
    key: (row) =>
      band(row.refund_amount_usd, 'missing', [
        ['low (<15)', (v) => v < 15],
        ['mid (15-30)', (v) => v < 30],
        ['high (>=30)', () => true],
      ]),
  },
  {
    name: 'account_age_band',
    description: 'Observed account age in days with fixed bands <100, 100-400, >400; missing values are their own band.',
    order: ['short (<100)', 'mid (100-400)', 'long (>400)', 'missing'],
    key: (row) =>
      band(row.account_age_days, 'missing', [
        ['short (<100)', (v) => v < 100],
        ['mid (100-400)', (v) => v <= 400],
        ['long (>400)', () => true],
      ]),
  },
  {
    name: 'prior_tickets_band',
    description: 'Observed prior tickets (30d) with fixed bands 0-2, 3-4, 5+; missing values are their own band.',
    order: ['low (0-2)', 'mid (3-4)', 'high (5+)', 'missing'],
    key: (row) =>
      band(row.prior_tickets_30d, 'missing', [
        ['low (0-2)', (v) => v <= 2],
        ['mid (3-4)', (v) => v <= 4],
        ['high (5+)', () => true],
      ]),
  },
  {
    name: 'missing_fields',
    description: 'Number of numeric cells missing in the row (out of 7): none, one, two or more.',
    order: ['none', 'one', 'two_plus'],
    key: (row) => {
      let count = 0;
      for (const field of NUMERIC_FIELDS) {
        if (row[field] === null || row[field] === undefined) count += 1;
      }
      return count === 0 ? 'none' : count === 1 ? 'one' : 'two_plus';
    },
  },
];

function sliceOrder(def, label) {
  const index = def.order.indexOf(label);
  return index === -1 ? def.order.length : index;
}

function summarizeSlice(rows, scores, predictions, sliceLabel, minSliceSize) {
  const n = rows.length;
  const yTrue = rows.map((row) => row.escalation);
  const confusion = confusionMatrix(yTrue, predictions);
  const metrics = binaryMetrics(confusion);
  const positives = yTrue.reduce((sum, value) => sum + value, 0);
  let scoreSum = 0;
  for (const score of scores) scoreSum += score;
  const meanScore = n === 0 ? 0 : scoreSum / n;
  const observedPrevalence = n === 0 ? 0 : positives / n;
  return {
    slice: sliceLabel,
    n,
    positives,
    predictedPositive: confusion.tp + confusion.fp,
    tp: confusion.tp,
    fp: confusion.fp,
    fn: confusion.fn,
    tn: confusion.tn,
    recall: metrics.recall,
    precision: metrics.precision,
    f1: metrics.f1,
    observedPrevalence,
    meanScore,
    reviewRate: metrics.predictedPositiveRate,
    calibrationGap: observedPrevalence - meanScore,
    smallSample: n < minSliceSize,
  };
}

/**
 * Compute all slice tables and an error-slice summary at the operating point.
 *
 * @param {object[]} rows cleaned rows (test split)
 * @param {object} args
 * @param {number[]} args.scores aligned model scores
 * @param {number} args.threshold frozen operating threshold
 * @param {number} [args.minSliceSize=25]
 */
export const MIN_POSITIVES_FOR_RANKING = 5;

export function computeSlices(rows, { scores, threshold, minSliceSize = 25, minPositivesForRanking = MIN_POSITIVES_FOR_RANKING }) {
  if (!Array.isArray(rows) || rows.length === 0) throw new RangeError('rows must be non-empty');
  if (!Array.isArray(scores) || scores.length !== rows.length) throw new RangeError('scores must align with rows');
  if (!Number.isInteger(minSliceSize) || minSliceSize < 1) throw new RangeError('minSliceSize must be a positive integer');
  if (!Number.isInteger(minPositivesForRanking) || minPositivesForRanking < 1) throw new RangeError('minPositivesForRanking must be a positive integer');
  const predictions = predictAtThreshold(scores, threshold);

  const tables = [];
  for (const def of SLICE_DEFINITIONS) {
    const groups = new Map();
    for (let i = 0; i < rows.length; i += 1) {
      const label = def.key(rows[i]);
      if (!groups.has(label)) groups.set(label, []);
      groups.get(label).push(i);
    }
    const labels = [...groups.keys()].sort((a, b) => {
      const orderDiff = sliceOrder(def, a) - sliceOrder(def, b);
      if (orderDiff !== 0) return orderDiff;
      return a < b ? -1 : a > b ? 1 : 0;
    });
    const slices = labels.map((label) => {
      const indices = groups.get(label);
      return summarizeSlice(
        indices.map((i) => rows[i]),
        indices.map((i) => scores[i]),
        indices.map((i) => predictions[i]),
        label,
        minSliceSize,
      );
    });
    tables.push({ group: def.name, description: def.description, slices });
  }

  const allTrue = rows.map((row) => row.escalation);
  const overallConfusion = confusionMatrix(allTrue, predictions);
  const overallMetrics = binaryMetrics(overallConfusion);
  const totalFn = overallConfusion.fn;
  const totalFp = overallConfusion.fp;
  const totalPositives = overallConfusion.tp + overallConfusion.fn;
  const totalNegatives = overallConfusion.fp + overallConfusion.tn;
  const overall = {
    n: rows.length,
    positives: totalPositives,
    tp: overallConfusion.tp,
    fp: totalFp,
    fn: totalFn,
    tn: overallConfusion.tn,
    recall: overallMetrics.recall,
    precision: overallMetrics.precision,
    f1: overallMetrics.f1,
    observedPrevalence: totalPositives / rows.length,
    meanScore: rows.reduce((sum, _, i) => sum + scores[i], 0) / rows.length,
    calibrationGap: totalPositives / rows.length - rows.reduce((sum, _, i) => sum + scores[i], 0) / rows.length,
  };

  const eligible = [];
  for (const table of tables) {
    for (const slice of table.slices) {
      if (!slice.smallSample && slice.positives >= minPositivesForRanking) {
        eligible.push({ group: table.group, ...slice, fnShare: totalFn === 0 ? 0 : slice.fn / totalFn, positiveShare: totalPositives === 0 ? 0 : slice.positives / totalPositives });
      }
    }
  }

  const byLowestRecall = [...eligible].sort(
    (a, b) => a.recall - b.recall || b.n - a.n || (a.group < b.group ? -1 : a.group > b.group ? 1 : 0) || (a.slice < b.slice ? -1 : 1),
  );
  const byCalibrationGap = [...eligible].sort(
    (a, b) => Math.abs(b.calibrationGap) - Math.abs(a.calibrationGap) || b.n - a.n || (a.group < b.group ? -1 : 1),
  );
  const byFn = [...eligible]
    .filter((slice) => slice.fn > 0)
    .sort((a, b) => b.fn - a.fn || b.fnShare - a.fnShare || (a.group < b.group ? -1 : 1));
  const byFp = [...eligible]
    .filter((slice) => slice.fp > 0)
    .sort((a, b) => b.fp - a.fp || (a.group < b.group ? -1 : 1));

  const channelTable = tables.find((table) => table.group === 'channel');
  const partner = channelTable.slices.find((slice) => slice.slice === 'partner') ?? null;
  const missingChannel = channelTable.slices.find((slice) => slice.slice === 'missing') ?? null;

  const compact = (slice) => ({
    group: slice.group,
    slice: slice.slice,
    n: slice.n,
    positives: slice.positives,
    tp: slice.tp,
    fp: slice.fp,
    fn: slice.fn,
    recall: slice.recall,
    precision: slice.precision,
    f1: slice.f1,
    observedPrevalence: slice.observedPrevalence,
    meanScore: slice.meanScore,
    calibrationGap: slice.calibrationGap,
    reviewRate: slice.reviewRate,
    fnShare: slice.fnShare ?? null,
    positiveShare: slice.positiveShare ?? null,
  });

  const smallSlices = [];
  for (const table of tables) {
    for (const slice of table.slices) {
      if (slice.smallSample) smallSlices.push({ group: table.group, slice: slice.slice, n: slice.n, positives: slice.positives });
    }
  }

  return {
    minSliceSize,
    minPositivesForRanking,
    minSliceRule: `Slices with n < ${minSliceSize} are flagged smallSample, and slices with fewer than ${minPositivesForRanking} positives are excluded from recall/calibration/error rankings; zero-denominator recall/precision are 0.`,
    tables,
    summary: {
      overall,
      lowestRecall: byLowestRecall.slice(0, 4).map(compact),
      largestCalibrationGap: byCalibrationGap.slice(0, 4).map(compact),
      topFalseNegativeSlices: byFn.slice(0, 4).map(compact),
      topFalsePositiveSlices: byFp.slice(0, 4).map(compact),
      unseenChannelPartner: partner
        ? { n: partner.n, positives: partner.positives, tp: partner.tp, fn: partner.fn, fp: partner.fp, recall: partner.recall, precision: partner.precision, smallSample: partner.smallSample }
        : null,
      missingChannel: missingChannel
        ? { n: missingChannel.n, positives: missingChannel.positives, recall: missingChannel.recall, precision: missingChannel.precision, smallSample: missingChannel.smallSample }
        : null,
      smallSlices,
    },
  };
}
