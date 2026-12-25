// Wrong-method examples for LP-03: concrete claims that a careless analysis
// would make on the same synthetic fixture, the numbers behind them, and what
// the paired/clustered/clean-set analysis says instead. The point is not that
// one method is "narrower" in every row; it is that each shortcut estimates the
// wrong sampling distribution or answers a different question.

import { round } from './stats.mjs';
import { DEFAULT_POLICY } from './release.mjs';

const widthOf = (ci) => round(ci[1] - ci[0], 4);

function sliceEvidence(rows, candidate, slice, { cleanOnly = true } = {}) {
  const subset = rows.filter(
    (row) => (!cleanOnly || !row.contaminated) && row.slice === slice,
  );
  const rate = (values) => values.reduce((acc, value) => acc + value, 0) / values.length;
  return {
    candidate,
    slice,
    cleanOnly,
    items: subset.length,
    samplePassAt1: round(rate(subset.map((row) => row[candidate === 'a' ? 'aRate' : 'bRate'])), 4),
    humanPassRate: round(rate(subset.map((row) => row.human[candidate])), 4),
    judgeV1PassRate: round(rate(subset.map((row) => row.judge.v1[candidate])), 4),
    judgeV2PassRate: round(rate(subset.map((row) => row.judge.v2[candidate])), 4),
  };
}

export function buildWrongMethods(analysis, rows, { policy = DEFAULT_POLICY } = {}) {
  const { quality, judges, contamination } = analysis;
  const clean = quality.clean;
  const all = quality.all;
  const cont = quality.contaminatedOnly;
  const margin = policy.quality.nonInferiorityMargin;
  const sliceFloor = policy.quality.minCleanSlicePassRate;

  const uncertaintyTable = [
    {
      estimand: 'B clean pass@1',
      naiveIID: { method: 'Wilson score interval on 210 pooled samples', ...clean.uncertainty.naiveIndependent.b, width: widthOf(clean.uncertainty.naiveIndependent.b.ci) },
      pairedItem: { ...clean.uncertainty.pairedItem.b, width: widthOf(clean.uncertainty.pairedItem.b.ci) },
      clusterTenant: { ...clean.uncertainty.clusterTenant.b, width: widthOf(clean.uncertainty.clusterTenant.b.ci) },
    },
    {
      estimand: 'A clean pass@1',
      naiveIID: { method: 'Wilson score interval on 210 pooled samples', ...clean.uncertainty.naiveIndependent.a, width: widthOf(clean.uncertainty.naiveIndependent.a.ci) },
      pairedItem: { ...clean.uncertainty.pairedItem.a, width: widthOf(clean.uncertainty.pairedItem.a.ci) },
      clusterTenant: { ...clean.uncertainty.clusterTenant.a, width: widthOf(clean.uncertainty.clusterTenant.a.ci) },
    },
    {
      estimand: 'B - A clean diff',
      naiveIID: { method: 'unpooled Wald interval on 210 + 210 pooled samples', ...clean.uncertainty.naiveIndependent.diff, width: widthOf(clean.uncertainty.naiveIndependent.diff.ci) },
      pairedItem: { ...clean.uncertainty.pairedItem.diff, width: widthOf(clean.uncertainty.pairedItem.diff.ci) },
      clusterTenant: { ...clean.uncertainty.clusterTenant.diff, width: widthOf(clean.uncertainty.clusterTenant.diff.ci) },
    },
    {
      estimand: 'B - A all-items diff',
      naiveIID: { method: 'unpooled Wald interval on 240 + 240 pooled samples', ...all.uncertainty.naiveIndependent.diff, width: widthOf(all.uncertainty.naiveIndependent.diff.ci) },
      pairedItem: { ...all.uncertainty.pairedItem.diff, width: widthOf(all.uncertainty.pairedItem.diff.ci) },
      clusterTenant: { ...all.uncertainty.clusterTenant.diff, width: widthOf(all.uncertainty.clusterTenant.diff.ci) },
    },
  ];

  const codeClean = clean.bySlice.code;
  const nonCodeSlices = Object.entries(clean.bySlice).filter(([slice]) => slice !== 'code');
  const nonCodeAggregate = {
    aPassed: nonCodeSlices.reduce((acc, [, entry]) => acc + entry.aPassed, 0),
    bPassed: nonCodeSlices.reduce((acc, [, entry]) => acc + entry.bPassed, 0),
    aSamples: nonCodeSlices.reduce((acc, [, entry]) => acc + entry.aSamples, 0),
    bSamples: nonCodeSlices.reduce((acc, [, entry]) => acc + entry.bSamples, 0),
  };
  nonCodeAggregate.aPassRate = round(nonCodeAggregate.aPassed / nonCodeAggregate.aSamples, 4);
  nonCodeAggregate.bPassRate = round(nonCodeAggregate.bPassed / nonCodeAggregate.bSamples, 4);

  // Clean-set code-slice evidence for B and A (sample, human, and both judges).
  const bCodeEvidence = sliceEvidence(rows, 'b', 'code');
  const aCodeEvidence = sliceEvidence(rows, 'a', 'code');

  const contDiffSamples = cont.bPassed - cont.aPassed;
  const allDiffSamples = all.bPassed - all.aPassed;
  const contCodeItems = contamination.bySlice.code;
  const codeItems = analysis.dataset.slices.find((slice) => slice.id === 'code').items;
  const contSharePct = ((cont.items / all.items) * 100).toFixed(1);

  const allNaive = all.uncertainty.naiveIndependent.diff;
  const allPaired = all.uncertainty.pairedItem.diff;
  const allCluster = all.uncertainty.clusterTenant.diff;
  const cleanNaive = clean.uncertainty.naiveIndependent.diff;
  const cleanPaired = clean.uncertainty.pairedItem.diff;
  const cleanCluster = clean.uncertainty.clusterTenant.diff;

  const cases = [
    {
      id: 'pooled-iid-samples',
      title: 'Treat repeated samples as independent and keep contaminated items',
      wrongMethod:
        'Pool all K=5 samples per item into one two-proportion Wald test per arm (240 samples/arm, all 48 items) and report the B - A interval.',
      claim: `B improves pass@1 by ${all.diff} over A; the 95% CI ${JSON.stringify(allNaive.ci)} excludes 0, so B is a statistically significant improvement.`,
      wrongNumbers: {
        items: all.items,
        aPassRate: all.aPassRate,
        bPassRate: all.bPassRate,
        diff: all.diff,
        ci: allNaive.ci,
        width: widthOf(allNaive.ci),
        excludesZero: contamination.significanceAt95.allItems.naiveIndependent,
      },
      correctAnalysis:
        'Tenant-cluster bootstrap on the 42 clean items is the release basis: the lower 95% bound must be >= -margin. The paired item bootstrap is the item-level comparison. Both include zero on clean data; only the pooled IID interval on contaminated data excludes zero.',
      correctNumbers: {
        clean: {
          aPassRate: clean.aPassRate,
          bPassRate: clean.bPassRate,
          diff: clean.diff,
          naiveCI: cleanNaive.ci,
          pairedCI: cleanPaired.ci,
          clusterCI: cleanCluster.ci,
          clusterLowerBound: cleanCluster.ci[0],
          margin,
          nonInferiorityPass: cleanCluster.ci[0] >= -margin,
        },
        allItems: {
          diff: all.diff,
          pairedCI: allPaired.ci,
          clusterCI: allCluster.ci,
          clusterLowerBound: allCluster.ci[0],
          pooledIIDExcludesZero: allNaive.ci[0] > 0,
        },
      },
      whyItIsWrong: [
        'Repeated samples are not independent draws: the 5 samples of an item share that item\'s difficulty, so pooling treats 210 sample outcomes as if they were 210 unrelated items. For B clean pass@1 the pooled Wilson interval is 0.1038 wide vs 0.1764 for the paired item bootstrap and 0.1502 for the tenant-cluster bootstrap.',
        'The A and B outputs were measured on the same items and the same tenants. On the all-items contrast the pooled interval is 0.1419 wide and excludes zero, while the paired item interval is 0.2208 wide and the tenant-cluster interval is 0.1629 wide; both include zero.',
        'Be precise about direction: the pooled interval is not "always too narrow" for every estimand (for A\'s clean pass@1 the cluster interval is narrower because A\'s tenant rates happen to be homogeneous). The defect is that pooling estimates the wrong sampling distribution: it ignores within-item correlation and tenant clustering, and it silently includes leaked items.',
        'The decision contrast is the paired, tenant-clustered difference on clean items, so neither the pooling nor the contamination is a harmless simplification.',
      ],
    },
    {
      id: 'pooled-slices',
      title: 'Pool labels across slices and hide the code regression',
      wrongMethod:
        'Report only overall clean pass@1 (or weight by sample count) and compare it with the 0.80 absolute floor and with A.',
      claim: `B clean pass@1 is ${clean.bPassRate} vs A ${clean.aPassRate} (B - A = ${clean.diff}) and B clears the ${policy.quality.minCleanPassRate} absolute floor; the average hides no problem.`,
      wrongNumbers: {
        aPassRate: clean.aPassRate,
        bPassRate: clean.bPassRate,
        diff: clean.diff,
        absoluteFloor: policy.quality.minCleanPassRate,
        absoluteGatePass: clean.bPassRate >= policy.quality.minCleanPassRate,
      },
      correctAnalysis:
        'The policy also sets a per-slice clean floor. The code slice is a launch-critical slice and regresses sharply for B; pooled pass@1 is not the decision estimand when slice floors exist.',
      correctNumbers: {
        sliceFloor,
        code: {
          items: codeClean.items,
          aPassRate: codeClean.aPassRate,
          bPassRate: codeClean.bPassRate,
          diff: codeClean.diff,
          pass: codeClean.bPassRate >= sliceFloor,
        },
        short: {
          aPassRate: clean.bySlice['short-factual'].aPassRate,
          bPassRate: clean.bySlice['short-factual'].bPassRate,
          diff: clean.bySlice['short-factual'].diff,
        },
        multiStep: {
          aPassRate: clean.bySlice['multi-step'].aPassRate,
          bPassRate: clean.bySlice['multi-step'].bPassRate,
          diff: clean.bySlice['multi-step'].diff,
        },
        nonCodeAggregate,
        codeWeightOfCleanSamples: round(codeClean.bSamples / clean.bSamples, 4),
        failingSlices: clean.bPassRate >= 0 && codeClean.bPassRate < sliceFloor ? ['code'] : [],
      },
      whyItIsWrong: [
        `The pooled +${clean.diff} average combines a +${clean.bySlice['short-factual'].diff} short-factual gain and +${clean.bySlice['multi-step'].diff} multi-step gain with a ${codeClean.diff} code regression. Weighted by samples the code slice is ${round(codeClean.bSamples / clean.bSamples, 4) * 100}% of clean data, so a large regression is diluted by gains elsewhere.`,
        `Outside code, B clean pass@1 is ${nonCodeAggregate.bPassRate} vs A ${nonCodeAggregate.aPassRate}; inside code, B is ${codeClean.bPassRate} vs A ${codeClean.aPassRate}. The average is above A while the code slice is ${codeClean.bPassRate} < ${sliceFloor}.`,
        'A slice floor is a constraint, not a weight: strong performance on short-factual does not compensate for shipping a code regression unless the policy explicitly says it does. If code matters more than 26% of the eval, the pooled estimate is the wrong target.',
      ],
    },
    {
      id: 'ignore-contamination',
      title: 'Ignore contamination and trust the all-items estimate',
      wrongMethod:
        'Run every gate on all 48 items and read the non-inferiority gate from the all-items cluster interval (or the pooled IID interval).',
      claim: `All-items pass@1 is ${all.bPassRate} for B vs ${all.aPassRate} for A (B - A = ${all.diff}); the cluster lower bound ${allCluster.ci[0]} is >= -${margin}, so B is non-inferior, and the pooled IID interval ${JSON.stringify(allNaive.ci)} excludes 0.`,
      wrongNumbers: {
        items: all.items,
        diff: all.diff,
        clusterCI: allCluster.ci,
        clusterLowerBound: allCluster.ci[0],
        nonInferiorityPass: allCluster.ci[0] >= -margin,
        naiveCI: allNaive.ci,
        naiveExcludesZero: allNaive.ci[0] > 0,
      },
      correctAnalysis:
        'Leaked items must be excluded from quality gates. On the 42 clean items B - A is +0.5 points, every 95% interval includes 0, and the tenant-cluster lower bound fails the non-inferiority margin. The contaminated subset is a leakage red flag, not evidence.',
      correctNumbers: {
        clean: {
          aPassRate: clean.aPassRate,
          bPassRate: clean.bPassRate,
          diff: clean.diff,
          naiveCI: cleanNaive.ci,
          pairedCI: cleanPaired.ci,
          clusterCI: cleanCluster.ci,
          clusterLowerBound: cleanCluster.ci[0],
          nonInferiorityPass: cleanCluster.ci[0] >= -margin,
        },
        contaminatedOnly: {
          items: cont.items,
          aPassRate: cont.aPassRate,
          bPassRate: cont.bPassRate,
          diff: cont.diff,
          naiveCI: cont.uncertainty.naiveIndependent.diff.ci,
          pairedCI: cont.uncertainty.pairedItem.diff.ci,
          clusterCI: cont.uncertainty.clusterTenant.diff.ci,
        },
        inflation: contamination.inflation,
        significanceAt95: contamination.significanceAt95,
      },
      whyItIsWrong: [
        `The ${cont.items} contaminated items are ${contSharePct}% of the eval (${cont.items}/${all.items}) but supply +${contDiffSamples} of the +${allDiffSamples} sample-pass difference (B scores ${cont.bPassed}/${cont.bSamples}, A ${cont.aPassed}/${cont.aSamples} on them). Including them raises the apparent B - A gap from +${clean.diff} to +${all.diff} and lowers A's pass@1 from ${clean.aPassRate} to ${all.aPassRate}.`,
        `Only the pooled IID interval on all items excludes zero. The paired interval ${JSON.stringify(allPaired.ci)} and tenant-cluster interval ${JSON.stringify(allCluster.ci)} on all items both include zero; on clean items every method includes zero.`,
        `The non-inferiority gate flips with the contaminated set: clean lower bound ${cleanCluster.ci[0]} fails the -${margin} margin, all-items lower bound ${allCluster.ci[0]} would pass it.`,
        `The contaminated subset itself looks deceptively precise: every contaminated item has identical outcomes (A pass@1 ${cont.aPassRate.toFixed(4)}, B ${cont.bPassRate.toFixed(4)}), so the paired and cluster bootstrap intervals collapse to [${cont.uncertainty.pairedItem.diff.ci[0].toFixed(4)}, ${cont.uncertainty.pairedItem.diff.ci[1].toFixed(4)}]. Zero variance on a subset is a leakage/duplication red flag, not evidence of a reliable +${(cont.diff * 100).toFixed(0)}-point gain.`,
        `Removing contaminated items is not free either: it changes slice and tenant composition (${contCodeItems} of ${codeItems} code items are contaminated). The clean-set estimate is the right gate only if contamination detection is complete; statistics cannot tell you what was missed.`,
      ],
    },
    {
      id: 'trust-judge-v2',
      title: 'Trust the lenient judge instead of the calibrated quality gates',
      wrongMethod:
        'Use judge v2 pass/fail as the quality label for the slice floor and compare judge accuracy across versions.',
      claim: `Judge v2 passes ${bCodeEvidence.judgeV2PassRate} of B's clean code outputs (clearing the ${sliceFloor} floor) and has higher raw accuracy than v1 (${judges.versions.v2.accuracy} vs ${judges.versions.v1.accuracy}); quality is fine.`,
      wrongNumbers: {
        bCleanCode: bCodeEvidence,
        aCleanCode: aCodeEvidence,
        overall: {
          humanPassRate: judges.labels.humanPassRate,
          v1: {
            accuracy: judges.versions.v1.accuracy,
            kappa: judges.versions.v1.kappa,
            judgePassRate: judges.versions.v1.judgePassRate,
            leniency: judges.versions.v1.leniency,
          },
          v2: {
            accuracy: judges.versions.v2.accuracy,
            kappa: judges.versions.v2.kappa,
            judgePassRate: judges.versions.v2.judgePassRate,
            leniency: judges.versions.v2.leniency,
          },
        },
        score3Calibration: {
          v1: judges.versions.v1.calibration.find((row) => row.score === 3),
          v2: judges.versions.v2.calibration.find((row) => row.score === 3),
        },
      },
      correctAnalysis:
        'Judge v2 is lenient and miscalibrated at score 3; its agreement with the noisy human reference is worse by chance-corrected kappa, and its false passes concentrate on the code slice where B regressed. Quality gates use sample pass@1 on clean items, which shows the regression: B code 0.5818 vs A 0.7636.',
      correctNumbers: {
        bCleanCode: bCodeEvidence,
        aCleanCode: aCodeEvidence,
        sliceFloor,
        sampleGateOnCode: codeClean.bPassRate >= sliceFloor,
        judgeV2WouldClearFloor: bCodeEvidence.judgeV2PassRate >= sliceFloor,
        leniencyBySlice: {
          v1: Object.fromEntries(Object.entries(judges.versions.v1.bySlice).map(([slice, entry]) => [slice, entry.leniency])),
          v2: Object.fromEntries(Object.entries(judges.versions.v2.bySlice).map(([slice, entry]) => [slice, entry.leniency])),
        },
      },
      whyItIsWrong: [
        `Raw accuracy is misleading under class imbalance: ${judges.labels.humanPassRate} of human labels are pass, and v2 passes ${judges.versions.v2.judgePassRate} of outputs while never failing a true pass (FN=0). v2 raw accuracy ${judges.versions.v2.accuracy} beats v1 ${judges.versions.v1.accuracy}, but chance-corrected kappa is lower (${judges.versions.v2.kappa} vs ${judges.versions.v1.kappa}).`,
        `v2 is lenient overall (${judges.versions.v2.leniency} vs ${judges.versions.v1.leniency}) and the bias is largest on the code slice (+${judges.versions.v2.bySlice.code.leniency} vs +${judges.versions.v2.bySlice['short-factual'].leniency} short-factual).`,
        `The calibration table shows why: in the score-3 bucket, v2 passes every output (verdict pass rate 1.0) while only ${judges.versions.v2.calibration.find((row) => row.score === 3).humanPassRate} of those outputs pass human review. v1 fails every score-3 output while ${judges.versions.v1.calibration.find((row) => row.score === 3).humanPassRate} of them pass human review; the score-3 threshold is the problem for both versions, and v2 errs on the side that hides B's code regression.`,
        `Trusting v2 would clear the code slice: B judge-v2 pass rate ${bCodeEvidence.judgeV2PassRate} >= ${sliceFloor}, while the sample pass@1 gate is ${codeClean.bPassRate} < ${sliceFloor}. v2 also rates A's code outputs ${aCodeEvidence.judgeV2PassRate}, so it loses the ability to distinguish A from B. B would still be blocked by tail latency and safety, but the quality evidence would be wrong.`,
      ],
    },
  ];

  return {
    schemaVersion: 1,
    synthetic: true,
    warning:
      'SYNTHETIC FIXTURE: wrong-method examples are constructed from simulated data; do not present the numbers as benchmark evidence.',
    policy: {
      quality: policy.quality,
      latency: policy.latency,
      safety: policy.safety,
    },
    uncertaintyMethods: clean.uncertainty.methods,
    uncertaintyTable,
    cases,
    whatStatisticsCannotRepair: analysis.whatStatisticsCannotRepair,
  };
}
