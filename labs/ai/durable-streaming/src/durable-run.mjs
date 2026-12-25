import { argsHash, canonicalJson } from './canonical.mjs';
import { idempotencyKeyFor, intentIdFor, stepIdFor } from './ids.mjs';
import {
  CLOSED_WITHOUT_EFFECT,
  cancelRequested,
  committedEffects,
  completedCallIds,
  latestTerminal,
  projectIntents,
  rejectedCallIds,
  unsettledIntentRefs,
} from './projection.mjs';
import { ToolExecutionError, ToolUnknownError } from './fake-executor.mjs';
import { validateToolArgs } from './tools.mjs';

export class SimulatedCrash extends Error {
  constructor(where = 'unknown') {
    super(`simulated process crash at ${where}`);
    this.name = 'SimulatedCrash';
    this.where = where;
  }
}

/**
 * Event-sourced durable runner. Each side-effecting step:
 *   step.started -> tool_call.start -> fragmented args_delta* -> tool_call.assembled
 *   -> intent.persisted (write-ahead intent) -> intent.sent (atomic claim)
 *   -> external execute -> intent.completed | intent.unknown
 *   -> step.completed
 * Terminal events are run.completed | run.failed | run.cancelled.
 *
 * runToCompletion() is also the resume entry: it reconciles open intents before
 * continuing, skips steps whose call is already settled, and returns immediately if
 * the run is already terminal. It never re-executes a COMPLETED intent.
 */
export class DurableRunner {
  constructor({ store, tool, clock = () => 0, maxAttemptsPerIntent = 2 }) {
    if (!store) throw new TypeError('DurableRunner requires a store');
    if (!tool) throw new TypeError('DurableRunner requires a tool');
    if (!Number.isInteger(maxAttemptsPerIntent) || maxAttemptsPerIntent < 1) {
      throw new RangeError('maxAttemptsPerIntent must be a positive integer');
    }
    this.store = store;
    this.tool = tool;
    this.clock = clock;
    this.maxAttemptsPerIntent = maxAttemptsPerIntent;
  }

  /** Durable cancellation request: idempotent; ignored after a terminal event. */
  requestCancel(runId, { reason = 'user_cancel' } = {}) {
    const events = this.store.all(runId);
    if (latestTerminal(events)) return { requested: false, reason: 'terminal', run_id: runId };
    if (cancelRequested(events)) return { requested: false, reason: 'already_requested', run_id: runId };
    const event = this.store.append(runId, {
      type: 'cancel.requested',
      data: { reason },
    });
    return { requested: true, run_id: runId, event_id: event.event_id, seq: event.seq };
  }

  /**
   * Run or resume the plan. `hooks` are deterministic injection points for tests:
   *   beforeClaim(ctx), afterClaim(ctx), afterExternalCommit(ctx)
   * A hook may call ctx.runner.requestCancel(ctx.runId, ...) or throw SimulatedCrash.
   */
  runToCompletion({ plan, hooks = {} } = {}) {
    if (!plan || typeof plan.run_id !== 'string' || plan.run_id.length === 0) {
      throw new TypeError('plan.run_id must be a non-empty string');
    }
    if (!Array.isArray(plan.steps) || plan.steps.length === 0) {
      throw new TypeError('plan.steps must be a non-empty array');
    }
    const runId = plan.run_id;
    this.store.ensureRun(runId);
    const initialEvents = this.store.all(runId);
    const initialTerminal = latestTerminal(initialEvents);
    if (initialTerminal) return this._result(runId, { resumed: true, executed: false });
    if (!initialEvents.some((event) => event.type === 'run.started')) {
      this.store.append(runId, {
        type: 'run.started',
        data: {
          run_id: runId,
          task: plan.task ?? null,
          plan_version: plan.plan_version ?? 'synthetic-v1',
        },
      });
    }

    // Resume path: settle every open intent before starting new work.
    const settled = this._reconcileIntents(runId, hooks);
    if (!settled.ok) {
      if (settled.failed) return this._result(runId, { resumed: true });
      return {
        run_id: runId,
        status: 'reconcile_required',
        unresolved: settled.unresolved,
        reason: settled.reason ?? 'unknown_outcome',
        effects_committed: committedEffects(this.store.all(runId)),
        unknown_intents: unsettledIntentRefs(this.store.all(runId)),
      };
    }
    if (this.store.cancelRequested(runId)) {
      return this._finishCancelled(runId, { reason: 'cancelled_before_step', resumed: true });
    }

    for (let index = 0; index < plan.steps.length; index += 1) {
      const step = plan.steps[index];
      if (step.kind === 'final') {
        if (this._stepDone(runId, step)) continue;
        const stepId = stepIdFor(runId, index);
        this.store.append(runId, {
          type: 'step.started',
          step_id: stepId,
          data: { index, kind: 'final' },
        });
        this.store.append(runId, {
          type: 'run.completed',
          step_id: stepId,
          data: {
            result: step.text ?? null,
            effects_committed: committedEffects(this.store.all(runId)),
            final_step_id: stepId,
          },
        });
        return this._result(runId, { resumed: this._wasResumed(initialEvents), executed: true });
      }
      if (step.kind !== 'tool') throw new Error(`unsupported step kind: ${String(step.kind)}`);
      if (this._stepDone(runId, step)) continue;
      if (this.store.cancelRequested(runId)) {
        return this._finishCancelled(runId, {
          reason: 'cancelled_before_step',
          resumed: this._wasResumed(initialEvents),
        });
      }
      const stepId = stepIdFor(runId, index);
      const outcome = this._runToolStep({ runId, step, stepId, index, hooks });
      if (outcome.status === 'continue') continue;
      if (outcome.status === 'reconcile_required') {
        return {
          run_id: runId,
          status: 'reconcile_required',
          unresolved: outcome.unresolved,
          reason: outcome.reason ?? 'unknown_outcome',
          effects_committed: committedEffects(this.store.all(runId)),
          unknown_intents: unsettledIntentRefs(this.store.all(runId)),
        };
      }
      if (outcome.status === 'failed') return this._result(runId, { resumed: this._wasResumed(initialEvents) });
      if (outcome.status === 'cancelled') return outcome.result;
      throw new Error(`unexpected tool-step status: ${outcome.status}`);
    }

    // No final step in the plan: finish once all tool steps are settled.
    const effects = committedEffects(this.store.all(runId));
    this.store.append(runId, {
      type: 'run.completed',
      data: { result: null, effects_committed: effects, final_step_id: null },
    });
    return this._result(runId, { resumed: this._wasResumed(initialEvents), executed: true });
  }

  /** Resume is the same entry point; exposed as an alias for readable tests/callers. */
  resume({ plan, hooks = {} } = {}) {
    return this.runToCompletion({ plan, hooks });
  }

  _wasResumed(initialEvents) {
    return initialEvents.length > 0;
  }

  _runToolStep({ runId, step, stepId, index, hooks }) {
    if (typeof step.call_id !== 'string' || step.call_id.length === 0) {
      throw new TypeError('tool step requires a non-empty call_id');
    }
    const callId = step.call_id;
    this.store.append(runId, {
      type: 'step.started',
      step_id: stepId,
      data: { index, kind: 'tool', call_id: callId, tool: step.tool },
    });
    this.store.append(runId, {
      type: 'tool_call.start',
      step_id: stepId,
      data: { call_id: callId, tool: step.tool, arg_mode: 'fragmented' },
    });
    const fragments = this._fragmentsFor(step);
    for (let fragmentIndex = 0; fragmentIndex < fragments.length; fragmentIndex += 1) {
      this.store.append(runId, {
        type: 'tool_call.args_delta',
        step_id: stepId,
        data: {
          call_id: callId,
          tool: step.tool,
          fragment_index: fragmentIndex,
          fragment: fragments[fragmentIndex],
          final: fragmentIndex === fragments.length - 1,
        },
      });
    }
    const joined = fragments.join('');
    let parsed;
    try {
      parsed = JSON.parse(joined);
    } catch (err) {
      this.store.append(runId, {
        type: 'tool_call.rejected',
        step_id: stepId,
        data: {
          call_id: callId,
          tool: step.tool,
          reason: 'json_parse_error',
          detail: err.message,
        },
      });
      this._markStepCompleted(runId, stepId, callId, 'rejected');
      return { status: 'continue' };
    }
    const validation = validateToolArgs(step.tool, parsed);
    if (!validation.ok) {
      this.store.append(runId, {
        type: 'tool_call.rejected',
        step_id: stepId,
        data: {
          call_id: callId,
          tool: step.tool,
          reason: validation.reason,
          detail: validation.detail,
        },
      });
      this._markStepCompleted(runId, stepId, callId, 'rejected');
      return { status: 'continue' };
    }
    const args = validation.args;
    const hash = argsHash(args);
    const intentId = intentIdFor(runId, callId);
    const key = idempotencyKeyFor(runId, callId);
    this.store.append(runId, {
      type: 'tool_call.assembled',
      step_id: stepId,
      data: {
        call_id: callId,
        tool: step.tool,
        args,
        args_hash: hash,
        fragment_count: fragments.length,
      },
    });
    this.store.append(runId, {
      type: 'intent.persisted',
      step_id: stepId,
      data: {
        intent_id: intentId,
        call_id: callId,
        tool: step.tool,
        args,
        args_hash: hash,
        idempotency_key: key,
        policy_decision: 'PENDING',
      },
    });
    const intent = projectIntents(this.store.all(runId)).get(intentId);

    // A cancellation observed before the claim linearizes as "no effect".
    hooks.beforeClaim?.({ runner: this, runId, intent, callId, step });
    if (this.store.cancelRequested(runId)) {
      this.store.append(runId, {
        type: 'intent.closed',
        step_id: stepId,
        data: {
          intent_id: intentId,
          call_id: callId,
          status: 'CANCELLED',
          reason: 'cancelled_before_dispatch',
        },
      });
      this._markStepCompleted(runId, stepId, callId, 'cancelled');
      return {
        status: 'cancelled',
        result: this._finishCancelled(runId, { reason: 'cancelled_before_dispatch' }),
      };
    }

    const sent = this.store.claimIntent(runId, intentId);
    if (!sent) {
      // Another worker owns the claim. Never execute from this path; settle instead.
      const settled = this._reconcileIntents(runId, hooks);
      if (!settled.ok) {
        if (settled.failed) return { status: 'failed' };
        return {
          status: 'reconcile_required',
          unresolved: settled.unresolved,
          reason: settled.reason ?? 'already_claimed',
        };
      }
      if (this.store.cancelRequested(runId)) {
        return {
          status: 'cancelled',
          result: this._finishCancelled(runId, { reason: 'cancelled_after_claim_race' }),
        };
      }
      return { status: 'continue' };
    }

    // PENDING -> SENT is the linearization point: from here the write is dispatched.
    hooks.afterClaim?.({ runner: this, runId, intent, callId, step });
    const executed = this._executeClaimed({ runId, intent, hooks });
    if (executed === 'completed') this._markStepCompleted(runId, stepId, callId, 'effect');
    if (executed === 'failed') return { status: 'failed' };

    const settled = this._reconcileIntents(runId, hooks);
    if (!settled.ok) {
      if (settled.failed) return { status: 'failed' };
      return {
        status: 'reconcile_required',
        unresolved: settled.unresolved,
        reason: settled.reason ?? 'unknown_outcome',
      };
    }
    if (this.store.cancelRequested(runId)) {
      return {
        status: 'cancelled',
        result: this._finishCancelled(runId, { reason: 'cancelled_after_dispatch' }),
      };
    }
    return { status: 'continue' };
  }

  /** Execute an intent already claimed (status SENT) against the fake external world. */
  _executeClaimed({ runId, intent, hooks }) {
    let receipt;
    try {
      receipt = this.tool.execute({
        intent_id: intent.intent_id,
        idempotency_key: intent.idempotency_key,
        tool: intent.tool,
        args: intent.args,
        args_hash: intent.args_hash,
        call_id: intent.call_id,
      });
    } catch (err) {
      if (err instanceof ToolUnknownError) {
        // Effect may or may not have committed: record ambiguity, never guess.
        this.store.append(runId, {
          type: 'intent.unknown',
          step_id: intent.step_id,
          data: {
            intent_id: intent.intent_id,
            call_id: intent.call_id,
            idempotency_key: intent.idempotency_key,
            reason: err.kind,
          },
        });
        return 'unknown';
      }
      if (err instanceof ToolExecutionError) {
        // A definite, non-ambiguous tool failure: no effect committed. Close the
        // claimed intent as FAILED before emitting the terminal run.failed event so no
        // open intent is left behind at a terminal state.
        this.store.append(runId, {
          type: 'intent.closed',
          step_id: intent.step_id,
          data: {
            intent_id: intent.intent_id,
            call_id: intent.call_id,
            status: 'FAILED',
            reason: 'tool_error',
          },
        });
        this.store.append(runId, {
          type: 'run.failed',
          step_id: intent.step_id,
          data: {
            reason: 'tool_error',
            intent_id: intent.intent_id,
            call_id: intent.call_id,
            error: { kind: err.kind, message: err.message },
            effects_committed: committedEffects(this.store.all(runId)),
          },
        });
        return 'failed';
      }
      throw err;
    }
    // Crash can be injected here: the external effect committed, but no completion
    // event has been appended yet (the classic commit-before-checkpoint window).
    hooks.afterExternalCommit?.({ runner: this, runId, intent, callId: intent.call_id, receipt });
    this.store.append(runId, {
      type: 'intent.completed',
      step_id: intent.step_id,
      data: {
        intent_id: intent.intent_id,
        call_id: intent.call_id,
        receipt,
        reconciled: false,
      },
    });
    return 'completed';
  }

  /**
   * Settle open intents (PENDING/SENT/UNKNOWN) in stable creation order until none
   * remain or an outcome is indeterminate / retry budget is exhausted.
   * - committed: record receipt, never re-execute.
   * - not committed + idempotent: retry with the SAME intent id and key.
   * - indeterminate: stop; escalate; never mint a new key or silently continue.
   */
  _reconcileIntents(runId, hooks) {
    for (let guard = 0; guard < 100; guard += 1) {
      const events = this.store.all(runId);
      const intents = [...projectIntents(events).values()];
      let progressed = false;
      for (const intent of intents) {
        if (intent.status === 'COMPLETED' || CLOSED_WITHOUT_EFFECT.has(intent.status)) continue;
        if (intent.status === 'PENDING') {
          hooks.beforeClaim?.({ runner: this, runId, intent, callId: intent.call_id, step: null });
          if (this.store.cancelRequested(runId)) {
            this.store.append(runId, {
              type: 'intent.closed',
              step_id: intent.step_id,
              data: {
                intent_id: intent.intent_id,
                call_id: intent.call_id,
                status: 'CANCELLED',
                reason: 'cancelled_before_dispatch',
              },
            });
            this._ensureStepCompletedForIntent(runId, intent, 'cancelled');
            progressed = true;
            break;
          }
          const sent = this.store.claimIntent(runId, intent.intent_id);
          if (!sent) {
            progressed = true;
            break;
          }
          hooks.afterClaim?.({ runner: this, runId, intent, callId: intent.call_id, step: null });
          const executed = this._executeClaimed({ runId, intent, hooks });
          if (executed === 'completed') this._ensureStepCompletedForIntent(runId, intent, 'effect');
          if (executed === 'failed') return { ok: false, failed: true, unresolved: [], reason: 'tool_error' };
          progressed = true;
          break;
        }
        if (intent.status === 'SENT' || intent.status === 'UNKNOWN') {
          const reconciled = this.tool.reconcile(intent);
          if (reconciled.indeterminate) {
            return {
              ok: false,
              failed: false,
              unresolved: [intent.intent_id],
              reason: 'indeterminate_outcome',
            };
          }
          if (reconciled.committed) {
            this.store.append(runId, {
              type: 'intent.completed',
              step_id: intent.step_id,
              data: {
                intent_id: intent.intent_id,
                call_id: intent.call_id,
                receipt: reconciled.receipt,
                reconciled: true,
              },
            });
            this._ensureStepCompletedForIntent(runId, intent, 'effect');
            progressed = true;
            break;
          }
          // Definitively not committed. A cancellation observed before retry closes
          // the intent with no effect; otherwise retry only with the same key.
          if (this.store.cancelRequested(runId)) {
            this.store.append(runId, {
              type: 'intent.closed',
              step_id: intent.step_id,
              data: {
                intent_id: intent.intent_id,
                call_id: intent.call_id,
                status: 'CANCELLED',
                reason: 'cancelled_before_retry',
              },
            });
            this._ensureStepCompletedForIntent(runId, intent, 'cancelled');
            progressed = true;
            break;
          }
          if (this.tool.attemptsFor(intent.call_id) >= this.maxAttemptsPerIntent) {
            return {
              ok: false,
              failed: false,
              unresolved: [intent.intent_id],
              reason: 'max_attempts_exhausted',
            };
          }
          this.store.append(runId, {
            type: 'intent.retry',
            step_id: intent.step_id,
            data: {
              intent_id: intent.intent_id,
              call_id: intent.call_id,
              idempotency_key: intent.idempotency_key,
              from_status: intent.status,
            },
          });
          progressed = true;
          break;
        }
        if (intent.status === 'AWAITING_APPROVAL') {
          return {
            ok: false,
            failed: false,
            unresolved: [intent.intent_id],
            reason: 'awaiting_approval',
          };
        }
      }
      if (!progressed) return { ok: true, failed: false, unresolved: [] };
    }
    throw new Error('reconcile loop guard exceeded');
  }

  _finishCancelled(runId, { reason = 'cancelled', resumed = false } = {}) {
    const events = this.store.all(runId);
    const existing = latestTerminal(events);
    if (existing) return this._result(runId, { resumed, executed: false });
    const effects = committedEffects(events);
    this.store.append(runId, {
      type: 'run.cancelled',
      data: {
        reason,
        effects_committed: effects,
        // Cancellation stops future work; it does not roll back effects that already
        // linearized at the claim point. Compensation would be a separate action.
      },
    });
    return this._result(runId, { resumed, executed: false });
  }

  _result(runId, { resumed = false, executed = false } = {}) {
    const events = this.store.all(runId);
    const terminal = latestTerminal(events);
    if (!terminal) throw new Error(`run ${runId} has no terminal event`);
    let status;
    if (terminal.type === 'run.completed') status = 'completed';
    else if (terminal.type === 'run.failed') status = 'failed';
    else status = 'cancelled';
    return {
      run_id: runId,
      status,
      resumed,
      executed,
      terminal_event_id: terminal.event_id,
      terminal_seq: terminal.seq,
      result: terminal.data.result ?? null,
      effects_committed: committedEffects(events),
      reason: terminal.data.reason ?? null,
      terminal,
    };
  }

  _stepDone(runId, step) {
    const events = this.store.all(runId);
    if (step.kind === 'final') {
      return latestTerminal(events)?.type === 'run.completed';
    }
    if (typeof step.call_id !== 'string') return false;
    if (rejectedCallIds(events).has(step.call_id)) return true;
    if (completedCallIds(events).has(step.call_id)) return true;
    for (const intent of projectIntents(events).values()) {
      if (intent.call_id === step.call_id && (intent.status === 'COMPLETED' || CLOSED_WITHOUT_EFFECT.has(intent.status))) {
        return true;
      }
    }
    return false;
  }

  _markStepCompleted(runId, stepId, callId, outcome) {
    if (completedCallIds(this.store.all(runId)).has(callId)) return;
    this.store.append(runId, {
      type: 'step.completed',
      step_id: stepId,
      data: { call_id: callId, outcome },
    });
  }

  _ensureStepCompletedForIntent(runId, intent, outcome) {
    this._markStepCompleted(runId, intent.step_id, intent.call_id, outcome);
  }

  _fragmentsFor(step) {
    if (Array.isArray(step.arg_fragments)) {
      if (step.arg_fragments.length === 0) throw new Error('arg_fragments must be non-empty');
      if (step.arg_fragments.some((fragment) => typeof fragment !== 'string')) {
        throw new TypeError('every arg_fragments entry must be a string');
      }
      return [...step.arg_fragments];
    }
    if (step.args === undefined) throw new Error('tool step requires args or arg_fragments');
    const json = canonicalJson(step.args);
    if (json.length === 0) throw new Error('serialized args must be non-empty');
    const sizes = step.fragment_sizes ?? [json.length];
    if (!Array.isArray(sizes) || sizes.length === 0) throw new TypeError('fragment_sizes must be a non-empty array');
    if (sizes.some((size) => !Number.isInteger(size) || size < 1)) {
      throw new RangeError('fragment_sizes entries must be positive integers');
    }
    const fragments = [];
    let position = 0;
    for (const size of sizes) {
      if (position >= json.length) break;
      fragments.push(json.slice(position, position + size));
      position += size;
    }
    if (position < json.length) fragments.push(json.slice(position));
    return fragments;
  }
}
