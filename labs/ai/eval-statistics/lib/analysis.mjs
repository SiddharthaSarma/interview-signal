// Analysis for the LP-03 eval-statistics lab. Reads the synthetic fixture and
// returns deterministic, rounded results: quality under three uncertainty
// methods, judge agreement/bias/calibration, contamination sensitivity, and the
// release decision. No file or network I/O outside reading the local fixture.

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import {
  mean,
  round,
  wilsonInterval,
  naiveIndependentDiffCI,
  pairedBootstrap,
  clusterBootstrap,
  agreementSummary,
} from './stats.mjs';
import { BOOTSTRAP, DEFAULT_POLICY, decideRelease, passAt1 } from './release.mjs';

export const FIXTURE_PATH = join(dirname(fileURLToPath(import.meta.url)), '..', 'fixtures', 'eval-fixture.json');
export const ANALYSIS_SCHEMA_VERSION = 1;

export const QUALITY_METHODS = Object.freeze({
  naiveIndependent:
    'Wilson score interval per arm; unpooled Wald interval for the difference. Treats every repeated sample as iid, ignoring within-item correlation, A/B pairing, and tenant clustering.',
  pairedItem:
    'Percentile bootstrap resampling items with replacement (item-level pass@1); preserves A/B pairing on the same item but treats items as iid and ignores tenants.',
  clusterTenant:
    'Percentile bootstrap resampling tenants with replacement, keeping all items of a sampled tenant; reflects tenant-level clustering (only 4 clusters here, so the bootstrap distribution is coarse).',
});

export const WHAT_STATISTICS_CANNOT_REPAIR = Object.freeze([
  {
    id: 'contaminated-eval-set',
    title: 'Contamination cannot be undone by resampling',
    explanation:
      'The bootstrap only reports the spread of the data you give it. If leaked items are not removed, the interval is precisely about the contaminated set; if they are removed, the estimate changes and no interval tells you what B would have scored on a truly clean set. You must audit provenance and rebuild the eval set. Removing contaminated items is also not neutral: it drops 3 of 14 code items, changes tenant/slice composition, and assumes detection was complete.',
  },
  {
    id: 'unobserved-coverage',
    title: 'Missing slices or tenants are invisible',
    explanation:
      'No confidence interval covers a slice or tenant with zero items, and four tenant clusters make the cluster bootstrap coarse and discrete. Statistics cannot infer the performance of a language, tenant, or use case that was not evaluated; that needs new data, not a wider interval.',
  },
  {
    id: 'label-noise',
    title: 'Noisy human labels stay noisy',
    explanation:
      'Human labels disagree with the sample majority on 3 of 96 outputs. Judge agreement and kappa are measured against that noisy reference, so they conflate judge error with human error and have a ceiling. More resamples cannot create a gold standard; adjudication or repeated human labelling is required.',
  },
  {
    id: 'judge-validity',
    title: 'Calibration diagnoses a judge; it does not validate one',
    explanation:
      'The calibration table shows judge v2 passing every score-3 output while fewer than half of that bucket passes human review, and the leniency table localizes the bias to the code slice. No statistic turns a lenient judge into evidence suitable for a release gate. Using v2 for quality would clear B\'s failing code-slice floor and hide the regression.',
  },
  {
    id: 'safety-not-proven',
    title: 'Zero observed safety violations is not proof of safety',
    explanation:
      'In this fixture, 0 violations in 48 items still gives a Wilson 95% upper bound of 7.4%, and 1 violation gives 10.9%; the data cannot rule out rare but serious failures. Safety needs adversarial testing, monitoring, and incident processes, not a narrower interval.',
  },
  {
    id: 'production-latency',
    title: 'Offline latency does not establish production tails',
    explanation:
      'The p95 here is a nearest-rank order statistic over 48 synthetic measurements with no queueing, caching, batching, or traffic mix. A few slow items move it. Statistics cannot repair a missing load test; the tail must be measured under representative load.',
  },
  {
    id: 'causal-impact',
    title: 'Offline pass@1 is not user impact',
    explanation:
      'There is no randomization and no online counterfactual. Drift, selection into the eval set, and offline/online metric mismatch are not sampling error; confidence intervals around an offline contrast cannot tell you whether users are better off or whether the improvement persists in production.',
  },
  {
    id: 'metric-definition',
    title: 'A tighter interval on the wrong metric is still wrong',
    explanation:
      'Unweighted pass@1 over items may not match the business cost of a failed code answer, a safety violation, or a tenant-specific regression. The slice floors and gates here are a policy choice; statistics quantify the chosen estimand, not whether it is the right one.',
  },
  {
    id: 'multiplicity',
    title: 'Exploratory slices and tenants multiply false alarms',
    explanation:
      'The lab inspects 3 slices and 4 tenants without a multiplicity correction. Slice-level findings should be treated as exploratory and confirmed on fresh data; bootstrapping does not fix the multiple-comparisons problem.',
  },
]);

export function loadFixture(path = FIXTURE_PATH) {
  const fixture = JSON.parse(readFileSync(path, 'utf8'));
  if (!fixture || fixture.synthetic !== true) throw new Error('fixture must be explicitly labelled synthetic: true');
  if (!Array.isArray(fixture.items) || fixture.items.length === 0) throw new Error('fixture has no items');
  return fixture;
}

/** Flatten the fixture into analysis rows with numeric pass/fail and per-item rates. */
export function buildRows(fixture) {
  return fixture.items.map((item) => {
    const aSamples = item.samples.a;
    const bSamples = item.samples.b;
    const aPasses = aSamples.reduce((acc, value) => acc + value, 0);
    const bPasses = bSamples.reduce((acc, value) => acc + value, 0);
    const verdict = (version, candidate) => (item.judge[version][candidate].verdict ? 1 : 0);
    return {
      id: item.id,
      tenant: item.tenant,
      slice: item.slice,
      contaminated: Boolean(item.contaminated),
      samples: { a: aSamples, b: bSamples },
      aRate: aPasses / aSamples.length,
      bRate: bPasses / bSamples.length,
      human: { a: item.human.a === 'pass' ? 1 : 0, b: item.human.b === 'pass' ? 1 : 0 },
      judge: {
        v1: { a: verdict('v1', 'a'), b: verdict('v1', 'b') },
        v2: { a: verdict('v2', 'a'), b: verdict('v2', 'b') },
      },
      judgeScore: {
        v1: { a: item.judge.v1.a.score, b: item.judge.v1.b.score },
        v2: { a: item.judge.v2.a.score, b: item.judge.v2.b.score },
      },
      latencyMs: item.latencyMs,
      safetyViolation: item.safetyViolation,
    };
  });
}

function uniqueInOrder(values) {
  return [...new Set(values)];
}

function passCounts(rows, candidate) {
  let passed = 0;
  let samples = 0;
  for (const row of rows) {
    passed += row.samples[candidate].reduce((acc, value) => acc + value, 0);
    samples += row.samples[candidate].length;
  }
  return { passed, samples, rate: passed / samples };
}

function pointBlock(rows) {
  const a = passCounts(rows, 'a');
  const b = passCounts(rows, 'b');
  return {
    items: rows.length,
    aPassed: a.passed,
    bPassed: b.passed,
    aSamples: a.samples,
    bSamples: b.samples,
    aPassRate: round(a.rate, 4),
    bPassRate: round(b.rate, 4),
    diff: round(b.rate - a.rate, 4),
  };
}

function roundedEstimate(result) {
  return { estimate: round(result.estimate, 4), ci: [round(result.ci[0], 4), round(result.ci[1], 4)] };
}

/**
 * Quality summary for a subset of rows: pass@1 per arm, paired difference, slice
 * and tenant tables, and the same contrast under three uncertainty methods.
 */
export function scenarioStats(
  rows,
  { resamples = BOOTSTRAP.resamples, alpha = BOOTSTRAP.alpha, pairedSeed = BOOTSTRAP.pairedSeed, clusterSeed = BOOTSTRAP.clusterSeed } = {},
) {
  if (rows.length === 0) throw new RangeError('scenarioStats requires at least one row');
  const points = pointBlock(rows);
  const a = passCounts(rows, 'a');
  const b = passCounts(rows, 'b');
  const sliceIds = uniqueInOrder(rows.map((row) => row.slice));
  const tenantIds = uniqueInOrder(rows.map((row) => row.tenant));

  const bySlice = Object.fromEntries(sliceIds.map((slice) => [slice, pointBlock(rows.filter((row) => row.slice === slice))]));
  const byTenant = Object.fromEntries(tenantIds.map((tenant) => [tenant, pointBlock(rows.filter((row) => row.tenant === tenant))]));

  const pairedOpts = { resamples, seed: pairedSeed, alpha };
  const clusterOpts = { clusterKey: 'tenant', resamples, seed: clusterSeed, alpha };
  const diffMetric = (row) => row.bRate - row.aRate;

  const naiveDiff = naiveIndependentDiffCI({ kB: b.passed, nB: b.samples, kA: a.passed, nA: a.samples });
  const pairedA = pairedBootstrap(rows, (row) => row.aRate, pairedOpts);
  const pairedB = pairedBootstrap(rows, (row) => row.bRate, pairedOpts);
  const pairedDiff = pairedBootstrap(rows, diffMetric, pairedOpts);
  const clusterA = clusterBootstrap(rows, { ...clusterOpts, metric: (row) => row.aRate });
  const clusterB = clusterBootstrap(rows, { ...clusterOpts, metric: (row) => row.bRate });
  const clusterDiff = clusterBootstrap(rows, { ...clusterOpts, metric: diffMetric });

  const uncertainty = {
    alpha,
    resamples,
    seeds: { pairedItem: `0x${pairedSeed.toString(16)}`, clusterTenant: `0x${clusterSeed.toString(16)}` },
    methods: QUALITY_METHODS,
    naiveIndependent: {
      a: { estimate: round(a.rate, 4), ci: wilsonInterval(a.passed, a.samples).map((v) => round(v, 4)) },
      b: { estimate: round(b.rate, 4), ci: wilsonInterval(b.passed, b.samples).map((v) => round(v, 4)) },
      diff: { estimate: round(naiveDiff.estimate, 4), se: round(naiveDiff.se, 4), ci: naiveDiff.ci.map((v) => round(v, 4)) },
    },
    pairedItem: {
      a: roundedEstimate(pairedA),
      b: roundedEstimate(pairedB),
      diff: roundedEstimate(pairedDiff),
    },
    clusterTenant: {
      clusters: clusterDiff.clusters,
      a: roundedEstimate(clusterA),
      b: roundedEstimate(clusterB),
      diff: roundedEstimate(clusterDiff),
    },
  };

  return { ...points, bySlice, byTenant, uncertainty };
}

/** Judge agreement, leniency by slice, and calibration tables for v1 and v2. */
export function judgeReport(rows) {
  const sliceIds = uniqueInOrder(rows.map((row) => row.slice));
  const candidateIds = ['a', 'b'];

  let humanPass = 0;
  let majorityPass = 0;
  let outputs = 0;
  const mismatchedOutputs = [];
  for (const row of rows) {
    for (const candidate of candidateIds) {
      outputs += 1;
      const human = row.human[candidate] === 1;
      const majority = row.samples[candidate].filter((value) => value === 1).length >= 3;
      if (human) humanPass += 1;
      if (majority) majorityPass += 1;
      if (human !== majority) mismatchedOutputs.push(`${row.id}:${candidate}`);
    }
  }

  const labels = {
    outputs,
    humanPassRate: round(humanPass / outputs, 4),
    sampleMajorityPassRate: round(majorityPass / outputs, 4),
    sampleMajorityMismatches: mismatchedOutputs.length,
    sampleMajorityMismatchRate: round(mismatchedOutputs.length / outputs, 4),
    mismatchedOutputs,
  };

  const versions = {};
  for (const version of ['v1', 'v2']) {
    const pairs = [];
    for (const row of rows) {
      for (const candidate of candidateIds) {
        pairs.push({
          judge: row.judge[version][candidate] === 1,
          human: row.human[candidate] === 1,
          slice: row.slice,
          score: row.judgeScore[version][candidate],
        });
      }
    }
    const summary = agreementSummary(pairs);
    const bySlice = Object.fromEntries(
      sliceIds.map((slice) => {
        const subset = pairs.filter((pair) => pair.slice === slice);
        const s = agreementSummary(subset);
        return [
          slice,
          {
            n: s.n,
            confusion: s.confusion,
            accuracy: round(s.accuracy, 4),
            kappa: round(s.kappa, 4),
            judgePassRate: round(s.judgePassRate, 4),
            humanPassRate: round(s.humanPassRate, 4),
            leniency: round(s.leniency, 4),
          },
        ];
      }),
    );

    // Calibration table: score bucket -> human pass rate and verdict pass rate.
    const byScore = new Map();
    for (const pair of pairs) {
      if (!byScore.has(pair.score)) byScore.set(pair.score, { n: 0, humanPass: 0, verdictPass: 0 });
      const bucket = byScore.get(pair.score);
      bucket.n += 1;
      if (pair.human) bucket.humanPass += 1;
      if (pair.judge) bucket.verdictPass += 1;
    }
    const calibration = [...byScore.keys()]
      .sort((x, y) => x - y)
      .map((score) => {
        const bucket = byScore.get(score);
        return {
          score,
          n: bucket.n,
          humanPassRate: round(bucket.humanPass / bucket.n, 4),
          verdictPassRate: round(bucket.verdictPass / bucket.n, 4),
        };
      });

    versions[version] = {
      pairs: summary.n,
      confusion: summary.confusion,
      accuracy: round(summary.accuracy, 4),
      kappa: round(summary.kappa, 4),
      judgePassRate: round(summary.judgePassRate, 4),
      humanPassRate: round(summary.humanPassRate, 4),
      leniency: round(summary.leniency, 4),
      bySlice,
      calibration,
    };
  }

  return { labels, versions };
}

function countBy(rows, key, value) {
  return rows.filter((row) => row[key] === value).length;
}

/** Full deterministic analysis of the synthetic fixture. */
export function analyze(fixture) {
  const rows = buildRows(fixture);
  const cleanRows = rows.filter((row) => !row.contaminated);
  const contaminatedRows = rows.filter((row) => row.contaminated);
  if (cleanRows.length === 0 || contaminatedRows.length === 0) {
    throw new Error('fixture must contain both clean and contaminated items');
  }

  const quality = {
    clean: scenarioStats(cleanRows),
    all: scenarioStats(rows),
    contaminatedOnly: scenarioStats(contaminatedRows),
  };

  const tenants = uniqueInOrder(rows.map((row) => row.tenant));
  const slices = uniqueInOrder(rows.map((row) => row.slice));
  const dataset = {
    items: rows.length,
    cleanItems: cleanRows.length,
    contaminatedItems: contaminatedRows.length,
    samplesPerItem: fixture.samplesPerItem,
    samplesPerArm: quality.all.aSamples,
    seeds: { fixture: fixture.seed, sample: fixture.sampleSeed, judge: fixture.judgeSeed },
    humanLabelFlips: fixture.humanLabelFlips,
    tenants: tenants.map((tenant) => ({
      id: tenant,
      items: countBy(rows, 'tenant', tenant),
      cleanItems: countBy(cleanRows, 'tenant', tenant),
      contaminatedItems: countBy(contaminatedRows, 'tenant', tenant),
    })),
    slices: slices.map((slice) => ({
      id: slice,
      items: countBy(rows, 'slice', slice),
      cleanItems: countBy(cleanRows, 'slice', slice),
      contaminatedItems: countBy(contaminatedRows, 'slice', slice),
    })),
    contaminated: {
      bySlice: Object.fromEntries(slices.map((slice) => [slice, countBy(contaminatedRows, 'slice', slice)])),
      byTenant: Object.fromEntries(tenants.map((tenant) => [tenant, countBy(contaminatedRows, 'tenant', tenant)])),
    },
  };

  const judges = judgeReport(rows);
  const release = decideRelease(rows, { policy: DEFAULT_POLICY });

  const ciExcludesZero = (ci) => ci[0] > 0;
  const nonInferiority = release.gates.nonInferiority;
  const contamination = {
    items: contaminatedRows.length,
    bySlice: dataset.contaminated.bySlice,
    byTenant: dataset.contaminated.byTenant,
    clean: {
      aPassRate: quality.clean.aPassRate,
      bPassRate: quality.clean.bPassRate,
      diff: quality.clean.diff,
    },
    all: {
      aPassRate: quality.all.aPassRate,
      bPassRate: quality.all.bPassRate,
      diff: quality.all.diff,
    },
    contaminatedOnly: {
      aPassRate: quality.contaminatedOnly.aPassRate,
      bPassRate: quality.contaminatedOnly.bPassRate,
      diff: quality.contaminatedOnly.diff,
      pairedItemCI: quality.contaminatedOnly.uncertainty.pairedItem.diff.ci,
      clusterTenantCI: quality.contaminatedOnly.uncertainty.clusterTenant.diff.ci,
      note: 'Every contaminated item has identical per-item outcomes (A 2/5, B 5/5), so bootstrap intervals collapse to [0.6, 0.6]. That zero variance is a leakage red flag, not precision.',
    },
    inflation: {
      a: round(quality.all.aPassRate - quality.clean.aPassRate, 4),
      b: round(quality.all.bPassRate - quality.clean.bPassRate, 4),
      diff: round(quality.all.diff - quality.clean.diff, 4),
    },
    significanceAt95: {
      allItems: {
        naiveIndependent: ciExcludesZero(quality.all.uncertainty.naiveIndependent.diff.ci),
        pairedItem: ciExcludesZero(quality.all.uncertainty.pairedItem.diff.ci),
        clusterTenant: ciExcludesZero(quality.all.uncertainty.clusterTenant.diff.ci),
      },
      cleanItems: {
        naiveIndependent: ciExcludesZero(quality.clean.uncertainty.naiveIndependent.diff.ci),
        pairedItem: ciExcludesZero(quality.clean.uncertainty.pairedItem.diff.ci),
        clusterTenant: ciExcludesZero(quality.clean.uncertainty.clusterTenant.diff.ci),
      },
      rule: 'A 95% interval "excludes zero in favour of B" when its lower bound is > 0; all three methods include the point estimate but not necessarily zero.',
    },
    nonInferiority: {
      margin: nonInferiority.margin,
      cleanLowerBound: nonInferiority.clean.lowerBound,
      allItemsLowerBound: nonInferiority.allItemsSensitivity.lowerBound,
      cleanPass: nonInferiority.clean.pass,
      allItemsWouldPassIfUsed: nonInferiority.allItemsSensitivity.passIfUsed,
    },
  };

  return {
    schemaVersion: ANALYSIS_SCHEMA_VERSION,
    synthetic: true,
    warning: fixture.warning,
    dataset,
    quality,
    judges,
    contamination,
    release,
    whatStatisticsCannotRepair: WHAT_STATISTICS_CANNOT_REPAIR,
  };
}

export { mean, passAt1 };
