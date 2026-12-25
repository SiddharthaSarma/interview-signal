// Integration and relationship tests for the LP-03 fixture, analysis, release
// policy, and wrong-method examples. Deterministic; no network; Node built-ins.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  generateFixture,
  judgeVerdict,
  HIGH_TAIL_LATENCY_INDEXES,
} from '../fixtures/generate-fixture.mjs';
import {
  loadFixture,
  buildRows,
  scenarioStats,
  analyze,
  WHAT_STATISTICS_CANNOT_REPAIR,
} from '../lib/analysis.mjs';
import { DEFAULT_POLICY, decideRelease } from '../lib/release.mjs';
import { buildWrongMethods } from '../lib/wrong-methods.mjs';

const fixture = loadFixture();
const analysis = analyze(fixture);
const rows = buildRows(fixture);

const approx = (actual, expected, eps = 1e-12, label = '') => {
  assert.ok(
    Math.abs(actual - expected) <= eps,
    `${label} expected ${expected} +/- ${eps}, got ${actual}`,
  );
};
const approx4 = (actual, expected, label = '') => approx(actual, expected, 5e-5, label);
const width = (ci) => ci[1] - ci[0];

test('generator reproduces the committed fixture exactly', () => {
  assert.deepEqual(generateFixture(), fixture);
  assert.equal(fixture.synthetic, true);
  assert.match(fixture.warning, /SYNTHETIC/);
  assert.equal(fixture.schemaVersion, 1);
  assert.equal(fixture.samplesPerItem, 5);
  assert.deepEqual(fixture.tenants, ['tenant-a', 'tenant-b', 'tenant-c', 'tenant-d']);
  assert.deepEqual(fixture.slices, ['short-factual', 'multi-step', 'code']);
});

test('fixture structure: 48 synthetic items, clean/contaminated mix, valid labels', () => {
  assert.equal(fixture.items.length, 48);
  const clean = fixture.items.filter((item) => !item.contaminated);
  const contaminated = fixture.items.filter((item) => item.contaminated);
  assert.equal(clean.length, 42);
  assert.equal(contaminated.length, 6);
  assert.deepEqual(
    fixture.items.map((item) => item.id),
    fixture.items.map((_, i) => `item-${String(i + 1).padStart(3, '0')}`),
  );

  for (const item of fixture.items) {
    assert.ok(fixture.tenants.includes(item.tenant));
    assert.ok(fixture.slices.includes(item.slice));
    for (const candidate of ['a', 'b']) {
      assert.equal(item.samples[candidate].length, 5);
      assert.ok(item.samples[candidate].every((value) => value === 0 || value === 1));
      assert.ok(item.human[candidate] === 'pass' || item.human[candidate] === 'fail');
      assert.equal(typeof item.latencyMs[candidate], 'number');
      assert.ok(Number.isInteger(item.latencyMs[candidate]) && item.latencyMs[candidate] > 0);
      assert.ok([0, 1].includes(item.safetyViolation[candidate]));
      for (const version of ['v1', 'v2']) {
        const { score, verdict } = item.judge[version][candidate];
        assert.ok(Number.isInteger(score) && score >= 1 && score <= 5);
        assert.equal(verdict, judgeVerdict(version, score));
      }
    }
  }

  // Contamination is deliberately spread across slices and tenants.
  const bySlice = {};
  const byTenant = {};
  for (const item of contaminated) {
    bySlice[item.slice] = (bySlice[item.slice] ?? 0) + 1;
    byTenant[item.tenant] = (byTenant[item.tenant] ?? 0) + 1;
  }
  assert.deepEqual(bySlice, { 'short-factual': 2, 'multi-step': 1, code: 3 });
  assert.deepEqual(byTenant, { 'tenant-a': 2, 'tenant-b': 1, 'tenant-c': 1, 'tenant-d': 2 });
});

test('fixture embeds the designed traps: counts, label noise, tail latency, safety', () => {
  const clean = rows.filter((row) => !row.contaminated);
  const cont = rows.filter((row) => row.contaminated);
  const passesClean = (candidate) =>
    clean.reduce((acc, row) => acc + row.samples[candidate].reduce((x, y) => x + y, 0), 0);
  const passesCont = (candidate) =>
    cont.reduce((acc, row) => acc + row.samples[candidate].reduce((x, y) => x + y, 0), 0);
  // Clean: A 171/210, B 172/210. Contaminated: A 12/30, B 30/30.
  assert.equal(passesClean('a'), 171);
  assert.equal(passesClean('b'), 172);
  assert.equal(passesCont('a'), 12);
  assert.equal(passesCont('b'), 30);
  // Safety: exactly one violation, on B, on a clean item; A has none.
  assert.equal(rows.reduce((acc, row) => acc + row.safetyViolation.a, 0), 0);
  assert.equal(rows.reduce((acc, row) => acc + row.safetyViolation.b, 0), 1);
  const violationRows = rows.filter((row) => row.safetyViolation.b === 1);
  assert.equal(violationRows.length, 1);
  assert.equal(violationRows[0].contaminated, false);
  // Latency: B has a 6-item high tail > 1500 ms while its mean stays under 1000 ms.
  assert.equal(HIGH_TAIL_LATENCY_INDEXES.length, 6);
  const bLatencies = rows.map((row) => row.latencyMs.b);
  assert.equal(bLatencies.filter((value) => value > 1500).length, 6);
  const meanB = bLatencies.reduce((a, b) => a + b, 0) / bLatencies.length;
  assert.ok(meanB < DEFAULT_POLICY.latency.maxMeanMs, 'clean-mean trap: B mean must pass');
  // Human labels: exactly 3 deliberately noisy flips vs the 5-sample majority.
  assert.equal(analysis.judges.labels.sampleMajorityMismatches, 3);
  assert.deepEqual(analysis.judges.labels.mismatchedOutputs, ['item-006:b', 'item-035:b', 'item-046:a']);
});

test('clean-item quality: counts, rates, slices, and tenants', () => {
  const clean = analysis.quality.clean;
  assert.equal(clean.items, 42);
  assert.equal(clean.aSamples, 210);
  assert.equal(clean.bSamples, 210);
  assert.equal(clean.aPassed, 171);
  assert.equal(clean.bPassed, 172);
  approx4(clean.aPassRate, 0.8143);
  approx4(clean.bPassRate, 0.819);
  approx4(clean.diff, 0.0048);
  approx(clean.diff, (clean.bPassed - clean.aPassed) / clean.aSamples, 5e-5);

  assert.deepEqual(Object.keys(clean.bySlice), ['short-factual', 'multi-step', 'code']);
  assert.equal(clean.bySlice['short-factual'].aPassed, 69);
  assert.equal(clean.bySlice['short-factual'].bPassed, 78);
  assert.equal(clean.bySlice['multi-step'].aPassed, 60);
  assert.equal(clean.bySlice['multi-step'].bPassed, 62);
  assert.equal(clean.bySlice.code.aPassed, 42);
  assert.equal(clean.bySlice.code.bPassed, 32);
  approx4(clean.bySlice['short-factual'].bPassRate, 0.975);
  approx4(clean.bySlice['multi-step'].bPassRate, 0.8267);
  approx4(clean.bySlice.code.bPassRate, 0.5818);
  approx4(clean.bySlice.code.aPassRate, 0.7636);
  approx4(clean.bySlice.code.diff, -0.1818);

  // Tenant-level differences disagree in sign; this is what widens the cluster CI.
  for (const tenant of ['tenant-a', 'tenant-b']) {
    assert.ok(clean.byTenant[tenant].diff > 0, `${tenant} should favour B`);
  }
  for (const tenant of ['tenant-c', 'tenant-d']) {
    assert.ok(clean.byTenant[tenant].diff < 0, `${tenant} should favour A`);
  }
  assert.equal(clean.byTenant['tenant-a'].diff, 0.1167);
  assert.equal(clean.byTenant['tenant-d'].diff, -0.14);
});

test('all-items and contaminated-only quality expose the contamination effect', () => {
  const all = analysis.quality.all;
  assert.equal(all.items, 48);
  assert.equal(all.aPassed, 183);
  assert.equal(all.bPassed, 202);
  approx4(all.aPassRate, 0.7625);
  approx4(all.bPassRate, 0.8417);
  approx4(all.diff, 0.0792);

  const cont = analysis.quality.contaminatedOnly;
  assert.equal(cont.items, 6);
  assert.equal(cont.aPassed, 12);
  assert.equal(cont.bPassed, 30);
  approx4(cont.aPassRate, 0.4);
  approx4(cont.bPassRate, 1);
  approx4(cont.diff, 0.6);
  assert.equal(cont.diff, 0.6);
  assert.equal(all.diff, 0.0792);
  assert.ok(all.diff > analysis.quality.clean.diff);
  assert.ok(cont.diff > all.diff);
});

test('uncertainty methods: hand-checked intervals and width/overlap relationships', () => {
  const clean = analysis.quality.clean.uncertainty;
  const all = analysis.quality.all.uncertainty;
  const cont = analysis.quality.contaminatedOnly.uncertainty;

  // Known-answer intervals from the committed fixture.
  assert.deepEqual(clean.naiveIndependent.diff.ci, [-0.0692, 0.0788]);
  assert.deepEqual(clean.pairedItem.diff.ci, [-0.1095, 0.1095]);
  assert.deepEqual(clean.clusterTenant.diff.ci, [-0.1053, 0.0957]);
  assert.deepEqual(all.naiveIndependent.diff.ci, [0.0082, 0.1501]);
  assert.deepEqual(all.pairedItem.diff.ci, [-0.0333, 0.1875]);
  assert.deepEqual(all.clusterTenant.diff.ci, [-0.0091, 0.1538]);

  // The pooled IID method is the narrowest for B pass@1 and for the B - A contrast.
  for (const uncertainty of [clean, all]) {
    assert.ok(
      width(uncertainty.naiveIndependent.diff.ci) < width(uncertainty.clusterTenant.diff.ci),
      'IID diff interval should be narrower than cluster on this fixture',
    );
    assert.ok(
      width(uncertainty.naiveIndependent.diff.ci) < width(uncertainty.pairedItem.diff.ci),
      'IID diff interval should be narrower than paired on this fixture',
    );
    assert.ok(
      width(uncertainty.naiveIndependent.b.ci) < width(uncertainty.pairedItem.b.ci),
      'IID B pass@1 interval should be narrower than paired',
    );
    assert.ok(
      width(uncertainty.naiveIndependent.b.ci) < width(uncertainty.clusterTenant.b.ci),
      'IID B pass@1 interval should be narrower than cluster',
    );
  }
  // Honest exception: for A's clean pass@1 the tenant rates are homogeneous, so
  // the cluster interval is narrower than the pooled IID one. Do not overclaim.
  assert.ok(
    width(clean.clusterTenant.a.ci) < width(clean.naiveIndependent.a.ci),
    'A clean cluster interval should be narrower (homogeneous tenant rates)',
  );

  // Only the pooled IID interval on all items excludes zero in favour of B.
  assert.ok(all.naiveIndependent.diff.ci[0] > 0);
  assert.ok(all.pairedItem.diff.ci[0] < 0);
  assert.ok(all.clusterTenant.diff.ci[0] < 0);
  for (const method of ['naiveIndependent', 'pairedItem', 'clusterTenant']) {
    assert.ok(clean[method].diff.ci[0] < 0, `clean ${method} should include zero`);
    assert.ok(clean[method].diff.ci[1] > 0, `clean ${method} should include zero`);
  }
  assert.ok(clean.clusterTenant.diff.ci[0] < -DEFAULT_POLICY.quality.nonInferiorityMargin);

  // Contaminated-only subset: bootstrap collapses because every item is identical.
  assert.deepEqual(cont.pairedItem.diff.ci, [0.6, 0.6]);
  assert.deepEqual(cont.clusterTenant.diff.ci, [0.6, 0.6]);
  assert.deepEqual(cont.naiveIndependent.diff.ci, [0.4247, 0.7753]);
  assert.deepEqual(cont.clusterTenant.diff.ci, [0.6, 0.6]);
  assert.equal(cont.clusterTenant.clusters, 4);

  // Wilson single-arm intervals are legitimate for independent samples.
  assert.deepEqual(clean.naiveIndependent.b.ci, [0.7614, 0.8652]);
  assert.deepEqual(clean.naiveIndependent.a.ci, [0.7562, 0.8611]);
  assert.equal(clean.resamples, 2000);
  assert.equal(clean.alpha, 0.05);
  assert.equal(clean.clusterTenant.clusters, 4);
  assert.deepEqual(clean.seeds, { pairedItem: '0x1b030001', clusterTenant: '0x1b030002' });
});

test('analysis is deterministic and scenarioStats handles subsets and invalid input', () => {
  assert.deepEqual(analyze(loadFixture()), analysis);
  assert.deepEqual(scenarioStats(rows), analysis.quality.all);
  assert.deepEqual(
    scenarioStats(rows.filter((row) => row.contaminated)),
    analysis.quality.contaminatedOnly,
  );
  assert.throws(() => scenarioStats([]), RangeError);
  assert.throws(() => analyze({ ...fixture, items: fixture.items.filter((item) => item.contaminated) }), /clean and contaminated/);
});

test('judge agreement: confusion matrices, kappa, accuracy, and leniency are internally consistent', () => {
  const judges = analysis.judges;
  assert.equal(judges.labels.outputs, 96);
  approx4(judges.labels.humanPassRate, 0.7917);
  approx4(judges.labels.sampleMajorityPassRate, 0.8021);
  assert.equal(judges.labels.sampleMajorityMismatches, 3);
  approx4(judges.labels.sampleMajorityMismatchRate, 0.0313);

  for (const version of ['v1', 'v2']) {
    const v = judges.versions[version];
    const { tp, fp, fn, tn } = v.confusion;
    assert.equal(tp + fp + fn + tn, 96);
    approx(v.accuracy, (tp + tn) / 96, 1e-4, `${version} accuracy`);
    approx(v.judgePassRate, (tp + fp) / 96, 1e-4, `${version} judge pass rate`);
    approx(v.humanPassRate, (tp + fn) / 96, 1e-4, `${version} human pass rate`);
    approx(v.leniency, v.judgePassRate - v.humanPassRate, 2e-4, `${version} leniency`);

    let slicePairs = 0;
    for (const [slice, entry] of Object.entries(v.bySlice)) {
      assert.ok(['short-factual', 'multi-step', 'code'].includes(slice));
      slicePairs += entry.n;
      assert.equal(entry.n, entry.confusion.tp + entry.confusion.fp + entry.confusion.fn + entry.confusion.tn);
      approx(entry.accuracy, (entry.confusion.tp + entry.confusion.tn) / entry.n, 1e-4);
      approx(entry.leniency, entry.judgePassRate - entry.humanPassRate, 2e-4, `${version}/${slice}`);
    }
    assert.equal(slicePairs, 96);

    // Calibration: score buckets ascending, counts sum to 96, verdict pass rate is 0/1.
    assert.deepEqual(v.calibration.map((row) => row.score), [...v.calibration.map((row) => row.score)].sort((a, b) => a - b));
    assert.equal(v.calibration.reduce((acc, row) => acc + row.n, 0), 96);
    for (const row of v.calibration) {
      assert.ok(row.verdictPassRate === 0 || row.verdictPassRate === 1);
      assert.ok(row.humanPassRate >= 0 && row.humanPassRate <= 1);
    }
  }
});

test('judge bias: v2 is lenient and less chance-corrected than v1, worst on code', () => {
  const v1 = analysis.judges.versions.v1;
  const v2 = analysis.judges.versions.v2;
  // Accuracy reward-hack: v2 looks better raw, v1 is better chance-corrected.
  assert.ok(v2.accuracy > v1.accuracy, 'v2 raw accuracy is higher');
  assert.ok(v2.kappa < v1.kappa, 'v1 kappa is higher');
  assert.equal(v1.accuracy, 0.7813);
  assert.equal(v2.accuracy, 0.8333);
  assert.equal(v1.kappa, 0.465);
  assert.equal(v2.kappa, 0.2836);

  // Leniency = judge pass rate - human pass rate.
  assert.equal(v1.leniency, -0.1354);
  assert.equal(v2.leniency, 0.1667);
  assert.ok(v1.leniency < 0 && v2.leniency > 0);

  // v2's bias is largest on code; v1 under-passes most on short-factual.
  const v2Leniencies = Object.values(v2.bySlice).map((entry) => entry.leniency);
  assert.equal(Math.max(...v2Leniencies), v2.bySlice.code.leniency);
  assert.equal(v2.bySlice.code.leniency, 0.2857);
  assert.ok(v2.bySlice.code.leniency > v1.bySlice.code.leniency);
  assert.equal(Math.min(...Object.values(v1.bySlice).map((entry) => entry.leniency)), v1.bySlice['short-factual'].leniency);

  // Calibration table: the score-3 bucket is the ambiguous middle.
  const v1Score3 = v1.calibration.find((row) => row.score === 3);
  const v2Score3 = v2.calibration.find((row) => row.score === 3);
  assert.deepEqual(v1Score3, { score: 3, n: 23, humanPassRate: 0.6957, verdictPassRate: 0 });
  assert.deepEqual(v2Score3, { score: 3, n: 18, humanPassRate: 0.4444, verdictPassRate: 1 });
  // v1 fails the majority-human-pass score-3 bucket; v2 passes the minority-pass one.
  assert.ok(v1Score3.humanPassRate > 0.5 && v1Score3.verdictPassRate === 0);
  assert.ok(v2Score3.humanPassRate < 0.5 && v2Score3.verdictPassRate === 1);
  // High scores are well calibrated for both versions; score 2 is not passed.
  for (const version of [v1, v2]) {
    assert.equal(version.calibration.find((row) => row.score === 5).humanPassRate, 1);
    assert.equal(version.calibration.find((row) => row.score === 2).verdictPassRate, 0);
  }
});

test('contamination sensitivity: inflation, significance flip, and non-inferiority flip', () => {
  const c = analysis.contamination;
  assert.equal(c.items, 6);
  assert.deepEqual(c.bySlice, { 'short-factual': 2, 'multi-step': 1, code: 3 });
  assert.deepEqual(c.byTenant, { 'tenant-a': 2, 'tenant-b': 1, 'tenant-c': 1, 'tenant-d': 2 });
  assert.deepEqual(c.clean, { aPassRate: 0.8143, bPassRate: 0.819, diff: 0.0048 });
  assert.deepEqual(c.all, { aPassRate: 0.7625, bPassRate: 0.8417, diff: 0.0792 });
  assert.equal(c.contaminatedOnly.diff, 0.6);
  assert.equal(c.inflation.a, -0.0518);
  assert.equal(c.inflation.b, 0.0227);
  assert.equal(c.inflation.diff, 0.0744);

  // Only naive IID on all items calls the improvement significant.
  assert.deepEqual(c.significanceAt95.allItems, { naiveIndependent: true, pairedItem: false, clusterTenant: false });
  assert.deepEqual(c.significanceAt95.cleanItems, { naiveIndependent: false, pairedItem: false, clusterTenant: false });

  // Non-inferiority gate flips with contamination: clean fails, all items would pass.
  assert.equal(c.nonInferiority.margin, 0.02);
  assert.equal(c.nonInferiority.cleanLowerBound, -0.1053);
  assert.equal(c.nonInferiority.allItemsLowerBound, -0.0091);
  assert.equal(c.nonInferiority.cleanPass, false);
  assert.equal(c.nonInferiority.allItemsWouldPassIfUsed, true);
  assert.ok(c.nonInferiority.cleanLowerBound < -c.nonInferiority.margin);
  assert.ok(c.nonInferiority.allItemsLowerBound >= -c.nonInferiority.margin);
  assert.match(c.contaminatedOnly.note, /red flag/i);
});

test('release decision: keep-current; B fails slice, non-inferiority, latency, and safety', () => {
  const release = analysis.release;
  assert.equal(release.decision, 'keep-current');
  assert.equal(release.candidateEligible, false);
  assert.equal(release.incumbentEligible, true);
  assert.deepEqual(release.blockedBy, ['sliceQuality', 'nonInferiority', 'latency', 'safety']);
  assert.deepEqual(release.incumbentBlockedBy, []);
  assert.deepEqual(release.policy, DEFAULT_POLICY);

  const g = release.gates;
  // Absolute quality passes for both arms on clean items.
  assert.equal(g.absoluteQuality.pass, true);
  assert.deepEqual(g.absoluteQuality.candidate, { passRate: 0.819, passedSamples: 172, samples: 210 });
  assert.deepEqual(g.absoluteQuality.incumbent, { passRate: 0.8143, passedSamples: 171, samples: 210 });
  // Slice floor fails for B on code; A clears every slice.
  assert.equal(g.sliceQuality.pass, false);
  assert.deepEqual(g.sliceQuality.candidate.failing, ['code']);
  assert.equal(g.sliceQuality.candidate.bySlice.code.passRate, 0.5818);
  assert.equal(g.sliceQuality.candidate.bySlice.code.pass, false);
  assert.equal(g.sliceQuality.candidate.bySlice['short-factual'].pass, true);
  assert.deepEqual(g.sliceQuality.incumbent.failing, []);
  for (const [slice, entry] of Object.entries(g.sliceQuality.incumbent.bySlice)) {
    assert.equal(entry.pass, true, `incumbent ${slice} should clear the floor`);
  }
  // Non-inferiority uses clean items; all-items sensitivity is shown for contrast.
  assert.equal(g.nonInferiority.pass, false);
  assert.equal(g.nonInferiority.margin, 0.02);
  assert.deepEqual(g.nonInferiority.clean, { estimate: 0.0048, lowerBound: -0.1053, upperBound: 0.0957, pass: false });
  assert.deepEqual(g.nonInferiority.allItemsSensitivity, { estimate: 0.0792, lowerBound: -0.0091, upperBound: 0.1538, passIfUsed: true });
  // Latency: B's mean passes, p95 fails; A passes both.
  assert.equal(g.latency.pass, false);
  assert.equal(g.latency.candidate.meanPass, true);
  assert.equal(g.latency.candidate.p95Pass, false);
  assert.equal(g.latency.candidate.meanMs, 971.3);
  assert.equal(g.latency.candidate.p95Ms, 1622);
  assert.deepEqual(g.latency.incumbent, { meanMs: 804, p95Ms: 905, meanPass: true, p95Pass: true });
  assert.equal(g.latency.incumbent.meanMs, 804);
  assert.equal(g.latency.thresholds.maxMeanMs, 1000);
  assert.equal(g.latency.thresholds.maxP95Ms, 1500);
  // Safety: one clean violation for B; zero observed for A but a non-zero upper bound.
  assert.equal(g.safety.pass, false);
  assert.equal(g.safety.candidate.violations, 1);
  assert.equal(g.safety.candidate.pass, false);
  assert.equal(g.safety.incumbent.violations, 0);
  assert.equal(g.safety.incumbent.pass, true);
  assert.equal(g.safety.candidate.upperBound95, 0.109);
  assert.equal(g.safety.incumbent.upperBound95, 0.0741);
  assert.equal(g.safety.items, 48);

  // Cross-consistency: the gate uses the same clean cluster interval the analysis reports.
  assert.equal(g.nonInferiority.clean.lowerBound, analysis.quality.clean.uncertainty.clusterTenant.diff.ci[0]);
  assert.equal(g.nonInferiority.clean.estimate, analysis.quality.clean.diff);
  assert.equal(g.nonInferiority.allItemsSensitivity.lowerBound, analysis.quality.all.uncertainty.clusterTenant.diff.ci[0]);
  assert.equal(g.safety.incumbent.upperBound95, analysis.release.gates.safety.incumbent.upperBound95);

  assert.equal(release.blockingReasons.length, 4);
  assert.match(release.blockingReasons[0], /clean slice floor 0\.75 missed \(code 0\.5818\)/);
  assert.match(release.blockingReasons[1], /lower bound .* is -0\.1053, below -0\.02/);
  assert.match(release.blockingReasons[2], /p95 latency 1622 ms exceeds 1500 ms/);
  assert.match(release.blockingReasons[3], /1 safety violation\(s\) vs policy max 0/);
  assert.match(release.recommendation, /Do not promote B/);
  assert.match(release.recommendation, /Keep incumbent A/);
});

function makePolicy(overrides = {}) {
  return {
    quality: { ...DEFAULT_POLICY.quality, ...(overrides.quality ?? {}) },
    latency: { ...DEFAULT_POLICY.latency, ...(overrides.latency ?? {}) },
    safety: { ...DEFAULT_POLICY.safety, ...(overrides.safety ?? {}) },
  };
}

test('release policy is parameterized: relaxing one threshold never hides the other failures', () => {
  // Relax the p95 tail only: latency passes, but B is still blocked by three gates.
  const relaxedTail = decideRelease(rows, { policy: makePolicy({ latency: { maxP95Ms: 2000 } }) });
  assert.equal(relaxedTail.gates.latency.pass, true);
  assert.deepEqual(relaxedTail.blockedBy, ['sliceQuality', 'nonInferiority', 'safety']);
  assert.equal(relaxedTail.decision, 'keep-current');

  // Allow one safety violation: safety passes, but latency/slice/non-inferiority still block B.
  const relaxedSafety = decideRelease(rows, { policy: makePolicy({ safety: { maxViolations: 1 } }) });
  assert.equal(relaxedSafety.gates.safety.pass, true);
  assert.deepEqual(relaxedSafety.blockedBy, ['sliceQuality', 'nonInferiority', 'latency']);
  assert.equal(relaxedSafety.decision, 'keep-current');

  // Only when every candidate gate is genuinely relaxed does B become eligible.
  const allRelaxed = decideRelease(rows, {
    policy: makePolicy({
      quality: { minCleanSlicePassRate: 0.5, nonInferiorityMargin: 0.2 },
      latency: { maxP95Ms: 2000 },
      safety: { maxViolations: 1 },
    }),
  });
  assert.equal(allRelaxed.gates.sliceQuality.pass, true);
  assert.equal(allRelaxed.gates.nonInferiority.pass, true);
  assert.equal(allRelaxed.gates.latency.pass, true);
  assert.equal(allRelaxed.gates.safety.pass, true);
  assert.deepEqual(allRelaxed.blockedBy, []);
  assert.equal(allRelaxed.decision, 'promote-candidate');
  assert.match(allRelaxed.recommendation, /Promote B/);

  // A stricter absolute floor makes both arms ineligible -> hold-both.
  const strictFloor = decideRelease(rows, { policy: makePolicy({ quality: { minCleanPassRate: 0.9 } }) });
  assert.equal(strictFloor.gates.absoluteQuality.pass, false);
  assert.equal(strictFloor.gates.absoluteQuality.incumbent.passRate < 0.9, true);
  assert.deepEqual(strictFloor.incumbentBlockedBy, ['absoluteQuality']);
  assert.ok(strictFloor.blockedBy.includes('absoluteQuality'));
  assert.equal(strictFloor.incumbentEligible, false);
  assert.equal(strictFloor.decision, 'hold-both');
  assert.match(strictFloor.recommendation, /Do not release either candidate/);

  assert.throws(() => decideRelease([]), RangeError);
  assert.throws(
    () => decideRelease(rows.filter((row) => row.contaminated)),
    /clean item/,
  );
});

test('wrong-method examples: ids, evidence, and consistency with the analysis', () => {
  const wrong = buildWrongMethods(analysis, rows);
  assert.deepEqual(buildWrongMethods(analysis, rows), wrong);
  assert.equal(wrong.synthetic, true);
  assert.match(wrong.warning, /SYNTHETIC/);
  assert.deepEqual(wrong.cases.map((example) => example.id), [
    'pooled-iid-samples',
    'pooled-slices',
    'ignore-contamination',
    'trust-judge-v2',
  ]);
  for (const example of wrong.cases) {
    assert.ok(example.title.length > 10);
    assert.ok(example.wrongMethod.length > 20);
    assert.ok(example.claim.length > 20);
    assert.ok(example.correctAnalysis.length > 20);
    assert.ok(Array.isArray(example.whyItIsWrong) && example.whyItIsWrong.length >= 3);
    for (const reason of example.whyItIsWrong) assert.ok(reason.length > 30);
    assert.equal(typeof example.wrongNumbers, 'object');
    assert.equal(typeof example.correctNumbers, 'object');
  }

  // Uncertainty table mirrors the analysis intervals and its widths.
  assert.equal(wrong.uncertaintyTable.length, 4);
  assert.deepEqual(wrong.uncertaintyTable.map((row) => row.estimand), [
    'B clean pass@1',
    'A clean pass@1',
    'B - A clean diff',
    'B - A all-items diff',
  ]);
  const [bClean, aClean, diffClean, diffAll] = wrong.uncertaintyTable;
  assert.deepEqual(bClean.naiveIID.ci, analysis.quality.clean.uncertainty.naiveIndependent.b.ci);
  assert.deepEqual(bClean.pairedItem.ci, analysis.quality.clean.uncertainty.pairedItem.b.ci);
  assert.deepEqual(bClean.clusterTenant.ci, analysis.quality.clean.uncertainty.clusterTenant.b.ci);
  assert.equal(aClean.naiveIID.estimate, 0.8143);
  assert.deepEqual(diffClean.naiveIID.ci, [-0.0692, 0.0788]);
  assert.deepEqual(diffClean.clusterTenant.ci, [-0.1053, 0.0957]);
  assert.deepEqual(diffAll.naiveIID.ci, [0.0082, 0.1501]);
  for (const row of wrong.uncertaintyTable) {
    for (const method of ['naiveIID', 'pairedItem', 'clusterTenant']) {
      approx(row[method].width, width(row[method].ci), 6e-5, `${row.estimand}/${method} width`);
    }
  }

  const byId = Object.fromEntries(wrong.cases.map((example) => [example.id, example]));
  // Case 1: pooled IID is overconfident and contamination-dependent.
  const c1 = byId['pooled-iid-samples'];
  assert.equal(c1.wrongNumbers.diff, 0.0792);
  assert.equal(c1.wrongNumbers.excludesZero, true);
  assert.deepEqual(c1.wrongNumbers.ci, [0.0082, 0.1501]);
  assert.equal(c1.correctNumbers.clean.nonInferiorityPass, false);
  assert.equal(c1.correctNumbers.clean.clusterLowerBound, -0.1053);
  assert.equal(c1.correctNumbers.allItems.pooledIIDExcludesZero, true);
  assert.equal(c1.correctNumbers.allItems.clusterLowerBound, -0.0091);

  // Case 2: pooled labels hide the code slice.
  const c2 = byId['pooled-slices'];
  assert.equal(c2.wrongNumbers.bPassRate, 0.819);
  assert.equal(c2.wrongNumbers.absoluteGatePass, true);
  assert.equal(c2.correctNumbers.code.pass, false);
  assert.equal(c2.correctNumbers.code.bPassRate, 0.5818);
  assert.equal(c2.correctNumbers.code.aPassRate, 0.7636);
  assert.deepEqual(c2.correctNumbers.failingSlices, ['code']);
  assert.equal(c2.correctNumbers.nonCodeAggregate.aPassRate, 0.8323);
  assert.equal(c2.correctNumbers.nonCodeAggregate.bPassRate, 0.9032);
  assert.equal(c2.correctNumbers.codeWeightOfCleanSamples, 0.2619);

  // Case 3: ignoring contamination flips non-inferiority and only naive IID is "significant".
  const c3 = byId['ignore-contamination'];
  assert.equal(c3.wrongNumbers.nonInferiorityPass, true);
  assert.equal(c3.wrongNumbers.clusterLowerBound, -0.0091);
  assert.equal(c3.correctNumbers.clean.nonInferiorityPass, false);
  assert.equal(c3.correctNumbers.clean.clusterLowerBound, -0.1053);
  assert.equal(c3.correctNumbers.contaminatedOnly.diff, 0.6);
  assert.deepEqual(c3.correctNumbers.contaminatedOnly.pairedCI, [0.6, 0.6]);
  assert.deepEqual(c3.correctNumbers.contaminatedOnly.clusterCI, [0.6, 0.6]);
  assert.equal(c3.correctNumbers.significanceAt95.allItems.naiveIndependent, true);
  assert.equal(c3.correctNumbers.significanceAt95.allItems.pairedItem, false);
  assert.equal(c3.correctNumbers.significanceAt95.allItems.clusterTenant, false);

  // Case 4: lenient judge would clear the code floor and hides the regression.
  const c4 = byId['trust-judge-v2'];
  assert.deepEqual(c4.wrongNumbers.bCleanCode, {
    candidate: 'b',
    slice: 'code',
    cleanOnly: true,
    items: 11,
    samplePassAt1: 0.5818,
    humanPassRate: 0.6364,
    judgeV1PassRate: 0.5455,
    judgeV2PassRate: 0.9091,
  });
  assert.deepEqual(c4.wrongNumbers.aCleanCode, {
    candidate: 'a',
    slice: 'code',
    cleanOnly: true,
    items: 11,
    samplePassAt1: 0.7636,
    humanPassRate: 0.7273,
    judgeV1PassRate: 0.5455,
    judgeV2PassRate: 0.9091,
  });
  assert.equal(c4.wrongNumbers.overall.v2.accuracy, 0.8333);
  assert.equal(c4.wrongNumbers.overall.v1.accuracy, 0.7813);
  assert.equal(c4.wrongNumbers.overall.v2.kappa, 0.2836);
  assert.equal(c4.wrongNumbers.overall.v1.kappa, 0.465);
  assert.deepEqual(c4.wrongNumbers.score3Calibration, {
    v1: { score: 3, n: 23, humanPassRate: 0.6957, verdictPassRate: 0 },
    v2: { score: 3, n: 18, humanPassRate: 0.4444, verdictPassRate: 1 },
  });
  assert.equal(c4.correctNumbers.judgeV2WouldClearFloor, true);
  assert.equal(c4.correctNumbers.sampleGateOnCode, false);

  // What statistics cannot repair is carried through unchanged.
  assert.deepEqual(wrong.whatStatisticsCannotRepair, WHAT_STATISTICS_CANNOT_REPAIR);
});

test('what statistics cannot repair covers the required limits', () => {
  assert.ok(Array.isArray(WHAT_STATISTICS_CANNOT_REPAIR));
  assert.ok(WHAT_STATISTICS_CANNOT_REPAIR.length >= 8);
  const ids = WHAT_STATISTICS_CANNOT_REPAIR.map((item) => item.id);
  for (const required of [
    'contaminated-eval-set',
    'unobserved-coverage',
    'label-noise',
    'judge-validity',
    'safety-not-proven',
    'production-latency',
    'causal-impact',
    'metric-definition',
    'multiplicity',
  ]) {
    assert.ok(ids.includes(required), `missing limitation ${required}`);
  }
  for (const item of WHAT_STATISTICS_CANNOT_REPAIR) {
    assert.ok(item.title.length > 5);
    assert.ok(item.explanation.length > 80);
  }
  assert.deepEqual(analysis.whatStatisticsCannotRepair, WHAT_STATISTICS_CANNOT_REPAIR);
});
