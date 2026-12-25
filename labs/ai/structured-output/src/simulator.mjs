// Deterministic simulated-load runner for the structured-output lab.
//
// IMPORTANT: This is a SIMULATION. Arrival times, compile cost, compile budget
// and queue waits are simulated numbers (simulated milliseconds), driven by a
// fixed fixture trace and a single simulated compile worker. There is no wall
// clock, no network, no GPU and no model. Correctness assertions and exact
// counts are the point; do NOT quote these counts or waits as throughput or
// latency measurements. The runner deliberately does not compute requests/sec.
import { readFileSync } from 'node:fs';
import { getTokenizer } from './tokenizer.mjs';
import { compileSchema } from './grammar.mjs';
import { CompileCache, makeCacheKey } from './cache.mjs';
import { decodeConstrained, makeTargetPolicy } from './decoder.mjs';
import { validateOutput } from './validate.mjs';
import { runRepairLadder } from './repair.mjs';

const fixtureUrl = (name) => new URL(`../fixtures/${name}`, import.meta.url);
const readJson = (name) => JSON.parse(readFileSync(fixtureUrl(name), 'utf8'));

export function loadFixtures() {
  return {
    schemas: readJson('schemas.json'),
    semanticRules: readJson('semantic-rules.json'),
    trace: readJson('load-trace.json')
  };
}

function freshStats() {
  return {
    totalRequests: 0,
    valid: 0,
    validAfterRepair: 0,
    fallback: 0,
    rejected: 0,
    commits: 0,
    attempts: 0,
    generatedTokens: 0,
    repairsAttempted: 0,
    repairedValid: 0
  };
}

/**
 * Run the fixed simulated trace.
 * @param {object} [traceOverride] optional trace (default: fixtures/load-trace.json)
 * @param {{schemas?:object, semanticRules?:object}} [options]
 * @returns {Promise<object>} deterministic report
 */
export async function simulateLoad(traceOverride, options = {}) {
  const fixtures = loadFixtures();
  const trace = traceOverride ?? fixtures.trace;
  const validSchemas = options.schemas ?? fixtures.schemas.valid;
  const semanticRules = options.semanticRules ?? fixtures.semanticRules;
  const tokenizer = getTokenizer(trace.tokenizer);
  const compilerVersion = trace.compilerVersion;
  if (trace.compile.workerCount !== 1) {
    throw new Error('simulateLoad: this toy models exactly one simulated compile worker');
  }

  const cache = new CompileCache({
    capacity: trace.compile.cacheCapacity,
    compileFn: ({ schema, schemaId, tokenizer: tok, compilerVersion: version, limits }) =>
      compileSchema(schema, tok, { schemaId, compilerVersion: version, limits })
  });

  // Deploy-time warm-up: precompile catalog schemas before arrivals. These are
  // counted separately from run-time compile jobs and do not consume the
  // simulated run-time worker.
  const warm = [];
  for (const schemaId of trace.warmSchemas ?? []) {
    const schema = validSchemas[schemaId];
    if (!schema) throw new Error(`warm schema "${schemaId}" is not in fixtures.schemas.valid`);
    const key = makeCacheKey({ schema, tokenizer, compilerVersion });
    if (cache.peek(key)) continue;
    const artifact = compileSchema(schema, tokenizer, { schemaId, compilerVersion });
    cache.put(key, { ok: true, artifact });
    warm.push(schemaId);
  }

  const stats = freshStats();
  let workerFreeAtMs = 0;
  let runCompiles = 0;
  const compileJobs = [];
  const rejectedCompileWaits = [];
  const perRequest = [];

  const ordered = trace.requests
    .map((request, index) => ({ request, index }))
    .sort((a, b) => a.request.arrivalMs - b.request.arrivalMs || a.index - b.index);

  for (const { request } of ordered) {
    stats.totalRequests++;
    const schema = validSchemas[request.schema];
    if (!schema) throw new Error(`request "${request.id}" references unknown schema "${request.schema}"`);
    const key = makeCacheKey({ schema, tokenizer, compilerVersion });
    const lookup = cache.lookup(key);
    let artifact;
    let cacheHit = lookup.hit;
    let decodeStartMs = request.arrivalMs;
    let simulatedCompileWaitMs = 0;

    if (cacheHit) {
      if (!lookup.entry.ok) {
        // Cached negative result: explicit rejection, no decode attempted.
        stats.rejected++;
        perRequest.push({
          id: request.id,
          schema: request.schema,
          arrivalMs: request.arrivalMs,
          cacheHit: true,
          simulatedCompileWaitMs: 0,
          outcome: 'rejected',
          reason: 'schema_compile_error',
          attempts: [],
          commit: false,
          finalValid: false
        });
        continue;
      }
      artifact = lookup.entry.artifact;
      decodeStartMs = request.arrivalMs;
    } else {
      // Cache miss: queue on the single simulated compile worker.
      const startMs = Math.max(request.arrivalMs, workerFreeAtMs);
      const waitMs = startMs - request.arrivalMs;
      const finishMs = startMs + trace.compile.costMsPerCompile;
      if (waitMs > trace.compile.budgetMs) {
        // Explicitly rejected at admission: do not enqueue, do not decode.
        stats.rejected++;
        rejectedCompileWaits.push({ requestId: request.id, waitMs });
        perRequest.push({
          id: request.id,
          schema: request.schema,
          arrivalMs: request.arrivalMs,
          cacheHit: false,
          simulatedCompileWaitMs: waitMs,
          outcome: 'rejected',
          reason: 'compile_budget_exceeded',
          attempts: [],
          commit: false,
          finalValid: false
        });
        continue;
      }
      let entry;
      try {
        artifact = compileSchema(schema, tokenizer, { schemaId: request.schema, compilerVersion });
        entry = { ok: true, artifact };
      } catch (error) {
        entry = { ok: false, error: { code: error.code ?? 'E_COMPILE', message: error.message } };
      }
      cache.put(key, entry);
      workerFreeAtMs = finishMs;
      runCompiles++;
      compileJobs.push({
        requestId: request.id,
        schema: request.schema,
        arrivalMs: request.arrivalMs,
        simulatedStartMs: startMs,
        simulatedFinishMs: finishMs,
        simulatedQueueWaitMs: waitMs
      });
      simulatedCompileWaitMs = waitMs;
      decodeStartMs = finishMs;
      if (!entry.ok) {
        stats.rejected++;
        perRequest.push({
          id: request.id,
          schema: request.schema,
          arrivalMs: request.arrivalMs,
          cacheHit: false,
          simulatedCompileWaitMs: waitMs,
          outcome: 'rejected',
          reason: 'schema_compile_error',
          attempts: [],
          commit: false,
          finalValid: false
        });
        continue;
      }
    }

    const decodeAttempt = async (spec, attemptIndex, feedback) => {
      const decoded = decodeConstrained({
        artifact,
        tokenizer,
        schema,
        policy: makeTargetPolicy(spec.target),
        maxTokens: spec.maxTokens ?? 64,
        dropAfterTokens: spec.dropAfterTokens ?? null,
        validate: (text) => validateOutput({ schema, schemaId: request.schema, text, semanticRules })
      });
      return { ...decoded, feedbackUsed: feedback, attemptIndex };
    };

    const result = await runRepairLadder({
      request,
      maxRepairs: trace.maxRepairs,
      decodeAttempt,
      commit: () => {
        // A side effect (e.g., delivering/acting on the structured object) may
        // commit only after a final completed + validated attempt. The ladder
        // guarantees commit is called at most once per request.
        stats.commits++;
        return true;
      },
      fallback: () => {
        // Safe fallback path (e.g., deterministic extractor / human queue):
        // no structured object is committed and no side effect fires.
        stats.fallback++;
      }
    });

    const attemptSummaries = result.attempts.map((attempt) => ({
      attempt: attempt.attempt,
      terminalStatus: attempt.terminalStatus,
      finishReason: attempt.finishReason,
      validationOk: attempt.validationOk,
      errorCodes: attempt.errorCodes,
      feedbackUsed: attempt.feedbackUsed,
      tokenCount: attempt.tokenCount
    }));
    for (const attempt of result.attempts) {
      stats.attempts++;
      stats.generatedTokens += attempt.tokenCount;
    }
    if (result.attempts.length > 1) stats.repairsAttempted++;
    if (result.outcome === 'valid') stats.valid++;
    else if (result.outcome === 'valid_after_repair') {
      stats.validAfterRepair++;
      stats.repairedValid++;
    }

    perRequest.push({
      id: request.id,
      schema: request.schema,
      arrivalMs: request.arrivalMs,
      cacheHit,
      simulatedCompileWaitMs,
      simulatedDecodeStartMs: decodeStartMs,
      outcome: result.outcome,
      reason: null,
      attempts: attemptSummaries,
      commit: result.commitDone,
      finalValid: result.finalValid
    });
  }

  // Derived counts (no wall-clock or throughput fields).
  const firstPassValid = perRequest.filter((req) => req.attempts[0]?.terminalStatus === 'completed' && req.attempts[0]?.validationOk).length;
  const decodedRequests = perRequest.filter((req) => req.outcome !== 'rejected');
  const report = {
    label: 'SIMULATED structured-output run — deterministic counts, NOT a throughput or latency measurement',
    simulated: true,
    trace: trace.label,
    seed: trace.seed,
    unit: 'counts and simulated milliseconds',
    counts: {
      totalRequests: stats.totalRequests,
      valid: stats.valid,
      validAfterRepair: stats.validAfterRepair,
      finalValid: stats.valid + stats.validAfterRepair,
      fallback: stats.fallback,
      rejected: stats.rejected,
      commits: stats.commits,
      attempts: stats.attempts,
      generatedTokens: stats.generatedTokens,
      firstPassValid,
      firstPassInvalid: decodedRequests.length - firstPassValid,
      repairsAttempted: stats.repairsAttempted,
      repairedValid: stats.repairedValid,
      fallbackRateAmongDecoded: stats.fallback / decodedRequests.length,
      fallbackRateOverall: stats.fallback / stats.totalRequests,
      rejectedRateOverall: stats.rejected / stats.totalRequests
    },
    compile: {
      lookups: cache.stats.lookups,
      hits: cache.stats.hits,
      misses: cache.stats.misses,
      errorHits: cache.stats.errorHits,
      evictions: cache.stats.evictions,
      cacheSize: cache.size,
      cacheCapacity: cache.capacity,
      warmCompiles: warm.length,
      runCompiles,
      totalCompiles: warm.length + runCompiles,
      compileRejected: rejectedCompileWaits.length,
      compileBudgetMs: trace.compile.budgetMs,
      simulatedCostMsPerCompile: trace.compile.costMsPerCompile,
      simulatedMaxQueueWaitMs: compileJobs.reduce((max, job) => Math.max(max, job.simulatedQueueWaitMs), 0),
      simulatedMaxRejectedWaitMs: rejectedCompileWaits.reduce((max, item) => Math.max(max, item.waitMs), 0),
      simulatedWorkerFreeAtMs: workerFreeAtMs,
      compileJobs
    },
    perRequest
  };
  return report;
}
