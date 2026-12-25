#!/usr/bin/env node
// LP-03 wrong-method examples: prints the shortcuts a careless analysis would
// take on the synthetic fixture, why they mislead, and what the paired/
// clustered clean-set analysis says instead. `--json` emits full numbers.

import { analyze, loadFixture } from './lib/analysis.mjs';
import { buildRows } from './lib/analysis.mjs';
import { buildWrongMethods } from './lib/wrong-methods.mjs';
import { ci, pad, signed4, wrap } from './lib/format.mjs';

const USAGE = `usage: node labs/ai/eval-statistics/wrong-methods.mjs [--json]

  (no args)  human-readable walkthrough captured in expected/wrong-methods.v1.txt
  --json     machine-readable evidence captured in expected/wrong-methods.v1.json`;

function tableRow(cells, widths) {
  return cells.map((cell, i) => pad(cell, widths[i])).join(' ').trimEnd();
}

function renderText(result) {
  const lines = [];
  const push = (line = '') => lines.push(line);
  push('LP-03 — Wrong-method examples (synthetic fixture)');
  push('==================================================');
  push('WARNING: SYNTHETIC DATA. Every number below comes from the constructed fixture in');
  push('fixtures/eval-fixture.json; it is not benchmark evidence about any real system.');
  push('All intervals are 95% percentile bootstrap intervals unless labelled naive IID.');
  push();

  const { cases, uncertaintyTable } = result;
  push('Uncertainty comparison (estimate [lower, upper] width)');
  const widths = [20, 30, 30, 30];
  push(tableRow(['estimand', 'naive IID (pooled samples)', 'paired item bootstrap', 'tenant-cluster bootstrap'], widths));
  for (const row of uncertaintyTable) {
    const cell = (entry) => `${entry.estimate.toFixed(4)} ${ci(entry.ci)} w=${entry.width.toFixed(4)}`;
    push(
      tableRow(
        [row.estimand, cell(row.naiveIID), cell(row.pairedItem), cell(row.clusterTenant)],
        widths,
      ),
    );
  }
  push();
  push('Reading the table: the pooled IID interval is the narrowest for B pass@1 and for the');
  push('B - A contrast, because it treats repeated samples as independent and ignores both');
  push('item pairing and tenant clustering. It is wider than the cluster interval for A pass@1');
  push('(A tenant rates happen to be homogeneous); the defect is the assumed sampling');
  push('distribution, not a universal direction of bias. Separately, the all-items rows are');
  push('contaminated: the +7.9 point B - A gap shrinks to +0.5 points on clean items.');
  push();

  cases.forEach((example, index) => {
    push(`Case ${index + 1} — ${example.title}`);
    push(`  Wrong method: ${example.wrongMethod}`);
    for (const line of wrap(`Claim: ${example.claim}`, 98)) push(`  ${line}`);
    push('  Why it is wrong:');
    for (const reason of example.whyItIsWrong) {
      const wrapped = wrap(reason, 96);
      push(`    - ${wrapped[0]}`);
      for (const line of wrapped.slice(1)) push(`      ${line}`);
    }
    for (const line of wrap(`Correct analysis: ${example.correctAnalysis}`, 98)) push(`  ${line}`);
    push();
  });

  push('Key numbers from the case evidence (full JSON in expected/wrong-methods.v1.json):');
  const caseById = Object.fromEntries(cases.map((example) => [example.id, example]));
  const c1 = caseById['pooled-iid-samples'];
  push(
    `  pooled IID: all-items B - A = ${signed4(c1.wrongNumbers.diff)}, CI ${ci(c1.wrongNumbers.ci)} (excludes 0: ${c1.wrongNumbers.excludesZero}); clean B - A = ${signed4(c1.correctNumbers.clean.diff)}, cluster CI ${ci(c1.correctNumbers.clean.clusterCI)}`,
  );
  const c2 = caseById['pooled-slices'];
  push(
    `  pooled slices: overall B ${c2.wrongNumbers.bPassRate.toFixed(4)} vs A ${c2.wrongNumbers.aPassRate.toFixed(4)}; code B ${c2.correctNumbers.code.bPassRate.toFixed(4)} vs A ${c2.correctNumbers.code.aPassRate.toFixed(4)} (floor ${c2.correctNumbers.sliceFloor.toFixed(4)}, pass: ${c2.correctNumbers.code.pass})`,
  );
  const c3 = caseById['ignore-contamination'];
  push(
    `  contamination: all-items diff ${signed4(c3.wrongNumbers.diff)} vs clean ${signed4(c3.correctNumbers.clean.diff)}; non-inferiority lower bound clean ${c3.correctNumbers.clean.clusterLowerBound.toFixed(4)} (pass: ${c3.correctNumbers.clean.nonInferiorityPass}) vs all items ${c3.wrongNumbers.clusterLowerBound.toFixed(4)} (pass: ${c3.wrongNumbers.nonInferiorityPass})`,
  );
  const c4 = caseById['trust-judge-v2'];
  push(
    `  judge v2: B clean code judge-v2 pass ${c4.wrongNumbers.bCleanCode.judgeV2PassRate.toFixed(4)} vs sample pass@1 ${c4.wrongNumbers.bCleanCode.samplePassAt1.toFixed(4)}; accuracy ${c4.wrongNumbers.overall.v2.accuracy.toFixed(4)} vs ${c4.wrongNumbers.overall.v1.accuracy.toFixed(4)}, kappa ${c4.wrongNumbers.overall.v2.kappa.toFixed(4)} vs ${c4.wrongNumbers.overall.v1.kappa.toFixed(4)}`,
  );
  push();

  push('What statistics cannot repair');
  for (const item of result.whatStatisticsCannotRepair) {
    const wrapped = wrap(`${item.title}: ${item.explanation}`, 96);
    push(`  - ${wrapped[0]}`);
    for (const line of wrapped.slice(1)) push(`    ${line}`);
  }
  push();
  push('Expected output: expected/wrong-methods.v1.txt (this report), expected/wrong-methods.v1.json (--json).');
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
  const analysis = analyze(loadFixture());
  const rows = buildRows(loadFixture());
  const result = buildWrongMethods(analysis, rows);
  if (args.includes('--json')) {
    process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
  } else {
    process.stdout.write(renderText(result));
  }
}

main();
