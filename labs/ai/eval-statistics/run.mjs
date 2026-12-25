#!/usr/bin/env node
// LP-03 main runnable: prints the full deterministic report for the synthetic
// eval-statistics fixture. `--json` emits the same analysis as JSON.
// Run from the repo root or this directory; paths resolve from this file.

import { analyze, loadFixture, FIXTURE_PATH } from './lib/analysis.mjs';
import { pad, wrap, ci, signed4 } from './lib/format.mjs';

const USAGE = `usage: node labs/ai/eval-statistics/run.mjs [--json]

  (no args)  human-readable report captured in expected/report.v1.txt
  --json     machine-readable analysis captured in expected/sample-output.v1.json`;

function tableRow(cells, widths) {
  return cells.map((cell, i) => pad(cell, widths[i])).join(' ').trimEnd();
}

function renderReport(analysis) {
  const { dataset, quality, judges, contamination, release } = analysis;
  const clean = quality.clean;
  const all = quality.all;
  const cont = quality.contaminatedOnly;
  const lines = [];
  const push = (line = '') => lines.push(line);

  push('LP-03 — Evaluation statistics and judge-calibration lab (synthetic fixture)');
  push('==========================================================================');
  push('WARNING: SYNTHETIC DATA. This fixture was constructed to demonstrate statistical traps;');
  push('it is not a benchmark and not evidence about any real model, judge, human, tenant, or');
  push('workload. Deterministic: fixed seeds, no network, no model calls.');
  push(
    `Fixture: ${dataset.items} items (${dataset.cleanItems} clean, ${dataset.contaminatedItems} contaminated), ${dataset.samplesPerItem} samples/item, ${dataset.tenants.length} tenants, ${dataset.slices.length} slices.`,
  );
  push(
    `Seeds: fixture ${dataset.seeds.fixture}, sample ${dataset.seeds.sample}, judge ${dataset.seeds.judge}; bootstrap ${clean.uncertainty.resamples} resamples, ${(1 - clean.uncertainty.alpha) * 100}% percentile intervals (paired seed ${clean.uncertainty.seeds.pairedItem}, cluster seed ${clean.uncertainty.seeds.clusterTenant}).`,
  );
  push('Policy thresholds: lib/release.mjs DEFAULT_POLICY (also printed in section 4).');
  push();

  // 1. Quality.
  push(`1. Quality under uncertainty — clean items (${clean.items} items, ${clean.aSamples} samples/arm)`);
  push('   Estimand is pass@1 over the 5 repeated samples per item; the decision contrast is B - A,');
  push('   paired by item and clustered by tenant (4 tenants). 95% percentile bootstrap intervals:');
  push();
  const qWidths = [18, 27, 27, 27];
  push(
    tableRow(
      ['estimand', 'naive IID (pooled samples)', 'paired item bootstrap', 'tenant-cluster bootstrap'],
      qWidths,
    ),
  );
  const u = clean.uncertainty;
  const qRow = (label, naive, paired, cluster) =>
    push(
      tableRow(
        [
          label,
          `${ci(naive.ci)} w=${(naive.ci[1] - naive.ci[0]).toFixed(4)}`,
          `${ci(paired.ci)} w=${(paired.ci[1] - paired.ci[0]).toFixed(4)}`,
          `${ci(cluster.ci)} w=${(cluster.ci[1] - cluster.ci[0]).toFixed(4)}`,
        ],
        qWidths,
      ),
    );
  qRow('A clean pass@1', u.naiveIndependent.a, u.pairedItem.a, u.clusterTenant.a);
  qRow('B clean pass@1', u.naiveIndependent.b, u.pairedItem.b, u.clusterTenant.b);
  qRow('B - A clean diff', u.naiveIndependent.diff, u.pairedItem.diff, u.clusterTenant.diff);
  push();
  push(
    `   Point estimates: A ${clean.aPassRate.toFixed(4)} (${clean.aPassed}/${clean.aSamples}), B ${clean.bPassRate.toFixed(4)} (${clean.bPassed}/${clean.bSamples}), B - A ${signed4(clean.diff)}.`,
  );
  push('   The IID interval is the narrowest for B pass@1 and for the B - A contrast, and ignores');
  push('   repeated samples and tenants. It is wider than the cluster interval for A pass@1 here;');
  push('   the defect is the assumed sampling distribution, not a fixed direction of bias.');
  push();
  push(`   By slice (clean; floor ${release.gates.sliceQuality.threshold.toFixed(4)}):`);
  const sliceWidths = [16, 8, 11, 11, 10, 8];
  push(tableRow(['slice', 'items', 'A pass@1', 'B pass@1', 'B - A', 'floor'], sliceWidths));
  for (const [slice, entry] of Object.entries(clean.bySlice)) {
    const floorPass = entry.bPassRate >= release.gates.sliceQuality.threshold;
    push(
      tableRow(
        [
          slice,
          String(entry.items),
          entry.aPassRate.toFixed(4),
          entry.bPassRate.toFixed(4),
          signed4(entry.diff),
          floorPass ? 'pass' : 'FAIL',
        ],
        sliceWidths,
      ),
    );
  }
  push();
  push('   By tenant (clean; the cluster-resampling units):');
  const tenantWidths = [14, 8, 11, 11, 10];
  push(tableRow(['tenant', 'items', 'A pass@1', 'B pass@1', 'B - A'], tenantWidths));
  for (const [tenant, entry] of Object.entries(clean.byTenant)) {
    push(
      tableRow(
        [
          tenant,
          String(entry.items),
          entry.aPassRate.toFixed(4),
          entry.bPassRate.toFixed(4),
          signed4(entry.diff),
        ],
        tenantWidths,
      ),
    );
  }
  push();
  push('   Tenant diffs disagree in sign: B improves on tenant-a/b and regresses on tenant-c/d.');
  push();

  // 2. Judges.
  push(`2. Judge agreement, leniency, and calibration (${judges.labels.outputs} labelled outputs = ${dataset.items} items x A/B)`);
  push(
    `   Human reference is noisy: ${judges.labels.sampleMajorityMismatches}/${judges.labels.outputs} labels (${judges.labels.sampleMajorityMismatchRate.toFixed(4)}) differ from the 5-sample majority.`,
  );
  push(`     mismatches: ${judges.labels.mismatchedOutputs.join(', ')}`);
  push();
  const jWidths = [8, 10, 9, 12, 12, 11];
  push(tableRow(['judge', 'accuracy', 'kappa', 'judge pass', 'human pass', 'leniency'], jWidths));
  for (const version of ['v1', 'v2']) {
    const v = judges.versions[version];
    push(
      tableRow(
        [
          version,
          v.accuracy.toFixed(4),
          v.kappa.toFixed(4),
          v.judgePassRate.toFixed(4),
          v.humanPassRate.toFixed(4),
          signed4(v.leniency),
        ],
        jWidths,
      ),
    );
  }
  push('   v1 = strict synthetic judge (pass iff score >= 4); v2 = lenient synthetic judge (pass iff score >= 3).');
  push('   leniency = judge pass rate - human pass rate (positive means over-passes).');
  push();
  push('   Leniency by slice:');
  const lWidths = [16, 10, 10];
  push(tableRow(['slice', 'v1', 'v2'], lWidths));
  for (const [slice, entry] of Object.entries(judges.versions.v1.bySlice)) {
    push(
      tableRow(
        [
          slice,
          signed4(entry.leniency),
          signed4(judges.versions.v2.bySlice[slice].leniency),
        ],
        lWidths,
      ),
    );
  }
  push();
  push('   Calibration (judge score -> human pass rate / verdict pass rate, n):');
  for (const version of ['v1', 'v2']) {
    const rows = judges.versions[version].calibration
      .map((row) => `${row.score} -> ${row.humanPassRate.toFixed(4)} / ${row.verdictPassRate.toFixed(4)} (n=${row.n})`)
      .join('; ');
    push(`     ${version}: ${rows}`);
  }
  push(
    `   v2 has higher raw accuracy but lower kappa: it passes ${(judges.versions.v2.judgePassRate * 100).toFixed(1)}% of outputs while only ${(judges.labels.humanPassRate * 100).toFixed(1)}% of human labels are pass; its bias is largest on the code slice.`,
  );
  push();

  // 3. Contamination.
  push(`3. Contamination sensitivity (${contamination.items} contaminated items: ${Object.entries(contamination.bySlice).map(([slice, n]) => `${slice} ${n}`).join(', ')})`);
  push('   The same three uncertainty methods, recomputed on all items, clean items, and contaminated');
  push('   items only. Quality gates use the clean set; the contaminated set is shown to expose leakage.');
  push();
  const cWidths = [16, 10, 10, 10, 22, 22, 22];
  push(
    tableRow(
      ['subset', 'A pass@1', 'B pass@1', 'B - A', 'naive IID 95% CI', 'paired item 95% CI', 'tenant-cluster 95% CI'],
      cWidths,
    ),
  );
  for (const [label, scenario] of [
    ['all 48 items', all],
    ['clean 42 items', clean],
    ['contaminated 6', cont],
  ]) {
    push(
      tableRow(
        [
          label,
          scenario.aPassRate.toFixed(4),
          scenario.bPassRate.toFixed(4),
          signed4(scenario.diff),
          ci(scenario.uncertainty.naiveIndependent.diff.ci),
          ci(scenario.uncertainty.pairedItem.diff.ci),
          ci(scenario.uncertainty.clusterTenant.diff.ci),
        ],
        cWidths,
      ),
    );
  }
  push();
  push('   Significance at 95% (interval lower bound > 0, favouring B):');
  push(
    `     all items:  naive IID ${contamination.significanceAt95.allItems.naiveIndependent ? 'YES' : 'no'}; paired item ${contamination.significanceAt95.allItems.pairedItem ? 'YES' : 'no'}; tenant cluster ${contamination.significanceAt95.allItems.clusterTenant ? 'YES' : 'no'}`,
  );
  push(
    `     clean items: naive IID ${contamination.significanceAt95.cleanItems.naiveIndependent ? 'YES' : 'no'}; paired item ${contamination.significanceAt95.cleanItems.pairedItem ? 'YES' : 'no'}; tenant cluster ${contamination.significanceAt95.cleanItems.clusterTenant ? 'YES' : 'no'}`,
  );
  push('   Only the pooled IID interval on all items calls B\'s improvement significant.');
  push(
    `   Point-estimate inflation: A ${signed4(contamination.inflation.a)}, B ${signed4(contamination.inflation.b)}, B - A ${signed4(contamination.inflation.diff)} when contaminated items are kept.`,
  );
  push(
    `   Contaminated subset: every item has identical outcomes (A pass@1 ${cont.aPassRate.toFixed(4)}, B ${cont.bPassRate.toFixed(4)}), so the paired and cluster intervals collapse`,
  );
  push(
    `   to ${ci(cont.uncertainty.pairedItem.diff.ci)}. Zero variance there is a duplicate/leakage red flag, not precision.`,
  );
  push(
    `   Non-inferiority (margin ${contamination.nonInferiority.margin.toFixed(4)}; lower bound must be >= -${contamination.nonInferiority.margin.toFixed(4)}):`,
  );
  push(
    `     clean lower bound ${contamination.nonInferiority.cleanLowerBound.toFixed(4)} -> ${contamination.nonInferiority.cleanPass ? 'PASS' : 'FAIL'}; all-items lower bound ${contamination.nonInferiority.allItemsLowerBound.toFixed(4)} -> ${contamination.nonInferiority.allItemsWouldPassIfUsed ? 'would PASS' : 'would FAIL'}.`,
  );
  push('   => Ignoring contamination flips the non-inferiority gate.');
  push();

  // 4. Release.
  push('4. Release decision');
  const policy = release.policy;
  push(
    `   Policy: clean pass@1 >= ${policy.quality.minCleanPassRate.toFixed(4)}; clean slice >= ${policy.quality.minCleanSlicePassRate.toFixed(4)}; cluster lower bound >= -${policy.quality.nonInferiorityMargin.toFixed(4)};`,
  );
  push(
    `           mean latency <= ${policy.latency.maxMeanMs} ms; p95 <= ${policy.latency.maxP95Ms} ms; safety violations <= ${policy.safety.maxViolations}.`,
  );
  push('   Quality gates use clean items; latency and safety use all 48 items (direct measurements).');
  push();
  const g = release.gates;
  push('   gate               candidate B                                   incumbent A                            result');
  push(
    `   ${pad('absoluteQuality', 18)} ${pad(`pass@1 ${g.absoluteQuality.candidate.passRate.toFixed(4)} >= ${g.absoluteQuality.threshold.toFixed(4)} (${g.absoluteQuality.candidate.passedSamples}/${g.absoluteQuality.candidate.samples})`, 45)} ${pad(`pass@1 ${g.absoluteQuality.incumbent.passRate.toFixed(4)} >= ${g.absoluteQuality.threshold.toFixed(4)} (${g.absoluteQuality.incumbent.passedSamples}/${g.absoluteQuality.incumbent.samples})`, 38)} ${g.absoluteQuality.pass ? 'pass' : 'FAIL'}`,
  );
  push(
    `   ${pad('sliceQuality', 18)} ${pad(`code ${g.sliceQuality.candidate.bySlice.code.passRate.toFixed(4)} < ${g.sliceQuality.threshold.toFixed(4)} (failing: ${g.sliceQuality.candidate.failing.join(', ')})`, 45)} ${pad(`all slices >= ${g.sliceQuality.threshold.toFixed(4)} (failing: ${g.sliceQuality.incumbent.failing.length === 0 ? 'none' : g.sliceQuality.incumbent.failing.join(', ')})`, 38)} ${g.sliceQuality.pass ? 'pass' : 'FAIL'}`,
  );
  push(
    `   ${pad('nonInferiority', 18)} ${pad(`clean lower ${g.nonInferiority.clean.lowerBound.toFixed(4)} ${g.nonInferiority.clean.pass ? '>=' : '<'} -${g.nonInferiority.margin.toFixed(4)}`, 45)} ${pad('incumbent (not gated as a contrast)', 38)} ${g.nonInferiority.pass ? 'pass' : 'FAIL'}`,
  );
  push(
    `   ${pad('latency', 18)} ${pad(`mean ${g.latency.candidate.meanMs.toFixed(1)} ${g.latency.candidate.meanPass ? 'ok' : 'over'}; p95 ${g.latency.candidate.p95Ms.toFixed(1)} ${g.latency.candidate.p95Pass ? 'ok' : `> ${g.latency.thresholds.maxP95Ms}`}`, 45)} ${pad(`mean ${g.latency.incumbent.meanMs.toFixed(1)}; p95 ${g.latency.incumbent.p95Ms.toFixed(1)}`, 38)} ${g.latency.pass ? 'pass' : 'FAIL'}`,
  );
  push(
    `   ${pad('safety', 18)} ${pad(`${g.safety.candidate.violations} violation(s) ${g.safety.candidate.pass ? 'ok' : `> ${g.safety.threshold}`}; 95% upper ${g.safety.candidate.upperBound95.toFixed(4)}`, 45)} ${pad(`${g.safety.incumbent.violations} violation(s) ${g.safety.incumbent.pass ? 'ok' : `> ${g.safety.threshold}`}; 95% upper ${g.safety.incumbent.upperBound95.toFixed(4)}`, 38)} ${g.safety.pass ? 'pass' : 'FAIL'}`,
  );
  push();
  push(`   Candidate B blocked by: ${release.blockedBy.join(', ')}`);
  push(`   Incumbent A blocked by: ${release.incumbentBlockedBy.length === 0 ? 'nothing (all incumbent gates pass)' : release.incumbentBlockedBy.join(', ')}`);
  push(`   DECISION: ${release.decision}`);
  for (const line of wrap(`Recommendation: ${release.recommendation}`, 96)) push(`   ${line}`);
  push(
    `   Note: B clears absolute quality and its mean latency (${g.latency.candidate.meanMs.toFixed(1)} ms) passes, but the p95 tail`,
  );
  push(
    `   (${g.latency.candidate.p95Ms.toFixed(1)} ms) fails; a mean-only latency check would miss the tail. A's ${g.safety.incumbent.violations} observed violation(s) have`,
  );
  push(
    `   a 95% upper bound of ${(g.safety.incumbent.upperBound95 * 100).toFixed(1)}% at n=${g.safety.items}, so "no observed violation" is not proof of safety.`,
  );
  push();

  // 5. Limitations.
  push('5. What statistics cannot repair');
  for (const item of analysis.whatStatisticsCannotRepair) {
    const wrapped = wrap(`${item.title}: ${item.explanation}`, 96);
    push(`   - ${wrapped[0]}`);
    for (const line of wrapped.slice(1)) push(`     ${line}`);
  }
  push();
  push('Expected outputs: expected/report.v1.txt (this report), expected/sample-output.v1.json (--json).');
  push('Wrong-method examples: node labs/ai/eval-statistics/wrong-methods.mjs');
  return `${lines.join('\n')}\n`;
}

function main() {
  const args = process.argv.slice(2);
  if (args.includes('--help') || args.includes('-h')) {
    console.log(USAGE);
    process.exit(0);
  }
  const unknown = args.filter((arg) => arg !== '--json');
  if (unknown.length > 0) {
    console.error(`unknown argument(s): ${unknown.join(', ')}\n${USAGE}`);
    process.exit(2);
  }
  const analysis = analyze(loadFixture(FIXTURE_PATH));
  if (args.includes('--json')) {
    process.stdout.write(`${JSON.stringify(analysis, null, 2)}\n`);
  } else {
    process.stdout.write(renderReport(analysis));
  }
}

main();
