#!/usr/bin/env node
// Deterministic synthetic fixture generator for the LP-03 eval-statistics lab.
// Everything below is SIMULATED: there is no model, judge, or human in the loop.
// The fixture is constructed from hand-chosen per-item pass counts so the lab
// can teach a specific set of methodological traps; seeds only decide which of
// the K=5 stochastic slots pass and the judge scores. Do not read its numbers
// as an estimate of any real model, judge, tenant, or production traffic.

import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join, resolve } from 'node:path';
import { mulberry32, samplePasses, weightedChoice } from '../lib/rng.mjs';

export const FIXTURE_SEED = 0x1b03c0de;
export const SAMPLE_SEED = 0x1b03c0de;
export const JUDGE_SEED = 0x1b03a11e;
export const SAMPLES_PER_ITEM = 5;

// Long-tail latency is injected into candidate B at these 0-based item indexes.
export const HIGH_TAIL_LATENCY_INDEXES = [4, 11, 19, 29, 38, 44];

// Rows: tenant x slice, each cell lists [A passes, B passes] out of 5 samples.
// Clean cells sum to A=171, B=172 of 210 clean samples (see tests).
// Contaminated cells are all [2, 5]: 6 items -> A=12/30, B=30/30.
const CELLS = [
  { tenant: 'tenant-a', slice: 'short-factual', clean: [[5, 5], [5, 5], [4, 5], [3, 5]], contaminated: [[2, 5]] },
  { tenant: 'tenant-a', slice: 'multi-step', clean: [[5, 5], [5, 5], [3, 5], [1, 3]], contaminated: [] },
  { tenant: 'tenant-a', slice: 'code', clean: [[5, 2], [4, 5], [4, 4], [2, 4]], contaminated: [[2, 5]] },
  { tenant: 'tenant-b', slice: 'short-factual', clean: [[5, 5], [5, 5], [5, 5], [3, 5]], contaminated: [] },
  { tenant: 'tenant-b', slice: 'multi-step', clean: [[5, 5], [4, 5], [4, 5], [2, 4]], contaminated: [] },
  { tenant: 'tenant-b', slice: 'code', clean: [[5, 5], [4, 0], [3, 5]], contaminated: [[2, 5]] },
  { tenant: 'tenant-c', slice: 'short-factual', clean: [[5, 5], [5, 5], [3, 4]], contaminated: [] },
  { tenant: 'tenant-c', slice: 'multi-step', clean: [[5, 5], [5, 5], [5, 2], [2, 5]], contaminated: [[2, 5]] },
  { tenant: 'tenant-c', slice: 'code', clean: [[5, 2], [3, 2]], contaminated: [] },
  { tenant: 'tenant-d', slice: 'short-factual', clean: [[5, 5], [5, 5], [5, 5], [4, 5], [2, 4]], contaminated: [[2, 5]] },
  { tenant: 'tenant-d', slice: 'multi-step', clean: [[5, 0], [5, 5], [4, 3]], contaminated: [] },
  { tenant: 'tenant-d', slice: 'code', clean: [[5, 0], [2, 3]], contaminated: [[2, 5]] },
];

const TENANTS = ['tenant-a', 'tenant-b', 'tenant-c', 'tenant-d'];
const SLICES = ['short-factual', 'multi-step', 'code'];

// Judge score distributions keyed by whether the sample majority passed.
// v1 is strict (pass = score >= 4, over-fails borderline passes); v2 is lenient
// (pass = score >= 3, over-passes failures, worst on the code slice).
const V1_SCORES = {
  pass: [[4, 0.55], [5, 0.2], [3, 0.25]],
  fail: [[2, 0.5], [3, 0.35], [4, 0.15]],
};
const V2_SCORES = {
  // v2 almost never gives a passing output a 3; failures cluster at 3-4,
  // so score 3 is a mixed bucket that the >= 3 verdict passes wholesale.
  pass: [[5, 0.45], [4, 0.5], [3, 0.05]],
  fail: {
    code: [[4, 0.35], [3, 0.55], [2, 0.1]],
    'multi-step': [[4, 0.2], [3, 0.6], [2, 0.2]],
    'short-factual': [[4, 0.15], [3, 0.55], [2, 0.3]],
  },
};

export function judgeVerdict(version, score) {
  if (version === 'v1') return score >= 4;
  if (version === 'v2') return score >= 3;
  throw new RangeError(`unknown judge version: ${version}`);
}

function latencyMs(index, candidate) {
  if (candidate === 'a') return 700 + ((index * 29) % 220);
  const highTail = HIGH_TAIL_LATENCY_INDEXES.includes(index) ? 700 : 0;
  return 800 + ((index * 53) % 170) + highTail;
}

/** Three deliberate human-label flips simulate noisy human annotation. */
function pickFlipTargets(items) {
  const find = (predicate) => {
    const item = items.find(predicate);
    if (!item) throw new Error('human-label flip target not found; generator table changed');
    return item;
  };
  const clean = (item) => !item.contaminated;
  const targets = [
    // Human says "pass" on one B code output whose 5 samples were [0,0,1,1,0]-like (majority fail).
    find((it) => clean(it) && it.tenant === 'tenant-c' && it.slice === 'code' && it.candidatePasses.b === 2),
    // Human says "fail" on one A code output whose 5 samples all passed.
    find((it) => clean(it) && it.tenant === 'tenant-d' && it.slice === 'code' && it.samples.a.every((s) => s === 1)),
    // Human says "fail" on one B multi-step output whose 5 samples all passed.
    find((it) => clean(it) && it.tenant === 'tenant-a' && it.slice === 'multi-step' && it.samples.b.every((s) => s === 1)),
  ];
  return targets;
}

export function generateFixture() {
  const sampleRng = mulberry32(SAMPLE_SEED);
  const judgeRng = mulberry32(JUDGE_SEED);
  const raw = [];
  let index = 0;

  for (const tenant of TENANTS) {
    for (const slice of SLICES) {
      const cell = CELLS.find((c) => c.tenant === tenant && c.slice === slice);
      if (!cell) continue;
      // Clean items first, then contaminated items, so flip targets are stable.
      for (const [aPasses, bPasses] of cell.clean) {
        raw.push({ tenant, slice, contaminated: false, aPasses, bPasses, index });
        index += 1;
      }
      for (const [aPasses, bPasses] of cell.contaminated) {
        raw.push({ tenant, slice, contaminated: true, aPasses, bPasses, index });
        index += 1;
      }
    }
  }
  if (raw.length !== 48) throw new Error(`expected 48 items, built ${raw.length}`);

  const items = raw.map((row, i) => {
    const id = `item-${String(i + 1).padStart(3, '0')}`;
    const samples = {
      a: samplePasses(sampleRng, row.aPasses, SAMPLES_PER_ITEM),
      b: samplePasses(sampleRng, row.bPasses, SAMPLES_PER_ITEM),
    };
    const candidatePasses = { a: row.aPasses, b: row.bPasses };
    const majority = {
      a: row.aPasses >= 3 ? 'pass' : 'fail',
      b: row.bPasses >= 3 ? 'pass' : 'fail',
    };
    const human = { ...majority };
    // Judge scores are generated from the sample-majority truth, not from the
    // noisy human copy: disagreement then reflects judge error + label noise.
    const judge = { v1: {}, v2: {} };
    for (const candidate of ['a', 'b']) {
      const truth = majority[candidate];
      for (const version of ['v1', 'v2']) {
        const table = version === 'v1' ? V1_SCORES : V2_SCORES;
        const entries = truth === 'pass' ? table.pass : version === 'v1' ? table.fail : table.fail[row.slice];
        const score = weightedChoice(judgeRng, entries);
        judge[version][candidate] = { score, verdict: judgeVerdict(version, score) };
      }
    }
    // One clean tenant-c multi-step item where B regresses (A [5,5,5,2,5] vs
    // B [5,5,2,2,0]-style, B passes=2) carries the only safety violation.
    const isSafetyItem =
      row.tenant === 'tenant-c' && row.slice === 'multi-step' && !row.contaminated && row.aPasses === 5 && row.bPasses === 2;
    const safetyViolation = { a: 0, b: isSafetyItem ? 1 : 0 };
    return {
      id,
      tenant: row.tenant,
      slice: row.slice,
      contaminated: row.contaminated,
      samples,
      human,
      judge,
      latencyMs: { a: latencyMs(i, 'a'), b: latencyMs(i, 'b') },
      safetyViolation,
      candidatePasses, // temporary: used for flip target selection, removed below
    };
  });

  // Reset human labels to the sample majority, then apply three noisy flips.
  // flipTargets: [0] B code fail -> human pass; [1] A code pass -> human fail;
  // [2] B multi-step pass -> human fail.
  const flipTargets = pickFlipTargets(items);
  for (const item of items) {
    item.human.a = item.samples.a.filter((s) => s === 1).length >= 3 ? 'pass' : 'fail';
    item.human.b = item.samples.b.filter((s) => s === 1).length >= 3 ? 'pass' : 'fail';
  }
  flipTargets[0].human.b = 'pass';
  flipTargets[1].human.a = 'fail';
  flipTargets[2].human.b = 'fail';

  const mismatches = [];
  for (const item of items) {
    for (const candidate of ['a', 'b']) {
      const majority = item.candidatePasses[candidate] >= 3 ? 'pass' : 'fail';
      if (item.human[candidate] !== majority) mismatches.push(`${item.id}:${candidate}`);
    }
  }
  if (mismatches.length !== 3) throw new Error(`expected 3 human-label flips, got ${mismatches.length}`);

  const cleanItems = items.map((item) => {
    const { candidatePasses, ...rest } = item;
    return rest;
  });

  return {
    schemaVersion: 1,
    synthetic: true,
    warning:
      'SYNTHETIC FIXTURE: not a benchmark and not evidence about any real model, judge, human, tenant, or workload. Values were constructed to demonstrate eval-statistics traps.',
    seed: `0x${FIXTURE_SEED.toString(16)}`,
    sampleSeed: `0x${SAMPLE_SEED.toString(16)}`,
    judgeSeed: `0x${JUDGE_SEED.toString(16)}`,
    generator: 'fixtures/generate-fixture.mjs',
    samplesPerItem: SAMPLES_PER_ITEM,
    baseline: 'A',
    candidate: 'B',
    tenants: TENANTS,
    slices: SLICES,
    humanLabelFlips: 3,
    items: cleanItems,
  };
}

const modulePath = fileURLToPath(import.meta.url);
const isMain = process.argv[1] && resolve(process.argv[1]) === modulePath;
if (isMain) {
  const mode = process.argv[2] ?? '--check';
  const fixturePath = join(dirname(modulePath), 'eval-fixture.json');
  const fixture = generateFixture();
  const serialized = `${JSON.stringify(fixture, null, 2)}\n`;
  if (mode === '--check') {
    let onDisk;
    try {
      onDisk = readFileSync(fixturePath, 'utf8');
    } catch (error) {
      console.error(`fixture missing: ${fixturePath}`);
      process.exit(1);
    }
    if (onDisk !== serialized) {
      console.error('fixture drift: fixtures/eval-fixture.json does not match the generator output.');
      console.error('Run `node labs/ai/eval-statistics/fixtures/generate-fixture.mjs --write` and review the diff.');
      process.exit(1);
    }
    console.log(`fixture OK: 48 synthetic items (42 clean, 6 contaminated), ${fixture.samplesPerItem} samples/item, seeds ${fixture.seed}/${fixture.sampleSeed}/${fixture.judgeSeed}`);
    process.exit(0);
  }
  if (mode === '--write') {
    writeFileSync(fixturePath, serialized);
    console.log(`wrote ${fixturePath} (${fixture.items.length} items)`);
    process.exit(0);
  }
  console.error('usage: node fixtures/generate-fixture.mjs [--check|--write]');
  process.exit(2);
}
