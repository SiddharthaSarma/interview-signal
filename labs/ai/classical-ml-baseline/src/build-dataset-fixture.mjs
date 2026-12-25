#!/usr/bin/env node
// Maintenance script: regenerate fixtures/dataset.synthetic.v1.json from the
// deterministic generator in dataset.mjs. Run only after an intentional
// generator change; then re-run tests and update expected outputs
// (node src/run-baseline.mjs --write-expected) and the README/memo numbers.
//
// Usage: node labs/ai/classical-ml-baseline/src/build-dataset-fixture.mjs

import { writeFileSync } from 'node:fs';
import { generateSyntheticDataset } from './dataset.mjs';

const { meta, rows } = generateSyntheticDataset();
const metaText = JSON.stringify(meta, null, 2)
  .split('\n')
  .map((line) => `  ${line}`)
  .join('\n');
const rowText = rows.map((row) => `    ${JSON.stringify(row)}`).join(',\n');
const text = `{\n  "meta": ${metaText.trimStart()},\n  "rows": [\n${rowText}\n  ]\n}\n`;
const target = new URL('../fixtures/dataset.synthetic.v1.json', import.meta.url);
writeFileSync(target, text);
process.stdout.write(`wrote ${rows.length} synthetic rows (${text.length} bytes) to fixtures/dataset.synthetic.v1.json\n`);
