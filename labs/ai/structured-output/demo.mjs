// Deterministic demo: runs the SIMULATED load trace and prints exact counts.
// Run from the repository root with:
//   node labs/ai/structured-output/demo.mjs
// The output is simulated, deterministic and NOT a throughput/latency report.
import { simulateLoad } from './src/simulator.mjs';

const report = await simulateLoad();

const lines = [];
lines.push('SIMULATED structured-output load run');
lines.push('NOTE: simulated clock + fixed trace; counts are correctness/policy outcomes, NOT throughput.');
lines.push(`trace=${report.trace} seed=${report.seed}`);
lines.push(
  `counts: requests=${report.counts.totalRequests} valid=${report.counts.valid} valid_after_repair=${report.counts.validAfterRepair} ` +
    `final_valid=${report.counts.finalValid} fallback=${report.counts.fallback} rejected=${report.counts.rejected} commits=${report.counts.commits}`
);
lines.push(
  `counts: attempts=${report.counts.attempts} generated_tokens=${report.counts.generatedTokens} first_pass_valid=${report.counts.firstPassValid} ` +
    `first_pass_invalid=${report.counts.firstPassInvalid} repairs_attempted=${report.counts.repairsAttempted} repaired_valid=${report.counts.repairedValid}`
);
lines.push(
  `rates: fallback_among_decoded=${report.counts.fallbackRateAmongDecoded} fallback_overall=${report.counts.fallbackRateOverall} rejected_overall=${report.counts.rejectedRateOverall}`
);
lines.push(
  `compile: lookups=${report.compile.lookups} hits=${report.compile.hits} misses=${report.compile.misses} ` +
    `warm_compiles=${report.compile.warmCompiles} run_compiles=${report.compile.runCompiles} total_compiles=${report.compile.totalCompiles} ` +
    `compile_rejected=${report.compile.compileRejected} evictions=${report.compile.evictions} cache_size=${report.compile.cacheSize}/${report.compile.cacheCapacity}`
);
lines.push(
  `simulated_queue: cost_ms_per_compile=${report.compile.simulatedCostMsPerCompile} budget_ms=${report.compile.compileBudgetMs} ` +
    `max_accepted_wait_ms=${report.compile.simulatedMaxQueueWaitMs} max_rejected_wait_ms=${report.compile.simulatedMaxRejectedWaitMs} ` +
    `worker_free_at_ms=${report.compile.simulatedWorkerFreeAtMs}`
);
lines.push('per-request outcomes:');
for (const req of report.perRequest) {
  const attemptText = req.attempts.length
    ? req.attempts.map((a) => `#${a.attempt}:${a.terminalStatus}${a.validationOk ? ':valid' : `:${a.errorCodes.join('+')}`}`).join(' ')
    : '-';
  lines.push(
    `  ${req.id} schema=${req.schema} arrival_ms=${req.arrivalMs} cache=${req.cacheHit ? 'hit' : 'miss'} ` +
      `wait_ms=${req.simulatedCompileWaitMs} outcome=${req.outcome}${req.reason ? `(${req.reason})` : ''} ` +
      `attempts=[${attemptText}] commit=${req.commit}`
  );
}
console.log(lines.join('\n'));
