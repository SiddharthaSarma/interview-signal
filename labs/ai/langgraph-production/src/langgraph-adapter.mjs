// Adapted LangGraph runtime for the AP-20 lab.
//
// ADAPTED, NOT THE REAL PACKAGE: the repository has no @langchain/langgraph /
// @langchain/core installed (pinned versions are in src/pinned-versions.mjs).
// This module mirrors the pinned JS API surface the example relies on:
//
//   Annotation / Annotation.Root        state schema with reducer channels
//   StateGraph(annotationRoot)          .addNode / .addEdge / .addConditionalEdges / .compile
//   START, END                          "__start__", "__end__"
//   MemorySaver                         getTuple/put checkpointer (thread_id keyed)
//   interrupt(value)                    pause a node; throws GraphInterrupt unless resumed
//   new Command({resume})               resume an interrupted node (standalone use supported)
//   graph.invoke(input, {configurable:{thread_id}, signal, ...})
//   graph.stream(input, {streamMode, configurable, signal})
//   graph.getState({configurable:{thread_id}})
//   graph.resume(threadId)              adapter convenience: continue from the latest checkpoint
//
// StreamMode values mirrored from @langchain/langgraph 1.8.2: values, updates,
// custom, messages, checkpoints (plus debug/tasks/tools are not implemented).
// For multiple modes, stream() yields [mode, payload] tuples; for a single mode it
// yields the payload directly. `messages` payload is [message, metadata]; `updates`
// payload is { [nodeName]: update }; `checkpoints` payload mirrors the checkpoint
// snapshot shape. These payload shapes are adapted/simplified relative to the real
// runtime (see README "What is real vs adapted" and the mapping table).
//
// What is intentionally simplified: sequential single-next-node execution (no
// parallel branches/Send), no subgraphs, no per-node retry policy, no store,
// in-memory checkpoint/event log so simulated crash+resume happens in one process.
import { AsyncLocalStorage } from 'node:async_hooks';
import {
  GraphInterrupt,
  SimulatedCrashError,
  ModelCancelledError,
  CommandResumeError
} from './errors.mjs';
import { RunEventLog } from './durable-events.mjs';

export const START = '__start__';
export const END = '__end__';

const interruptStorage = new AsyncLocalStorage();

/** Standalone interrupt(), mirroring `import { interrupt } from "@langchain/langgraph"`. */
export function interrupt(value, options = {}) {
  const context = interruptStorage.getStore();
  if (!context) throw new Error('E_INTERRUPT_OUTSIDE_NODE: interrupt() may only be called while a node is executing');
  if (context.hasResume && !context.consumed) {
    context.consumed = true;
    return context.resumeValue;
  }
  throw new GraphInterrupt(value, options);
}

/** Command used as graph input to resume an interrupt. */
export class Command {
  constructor({ resume, update, goto } = {}) {
    this.lg_name = 'Command';
    this.resume = resume;
    this.update = update;
    this.goto = goto;
  }
  static PARENT = '__parent__';
  toJSON() {
    return { lg_name: 'Command', resume: this.resume, update: this.update, goto: this.goto };
  }
}

export function isCommand(value) {
  return value instanceof Command || (value !== null && typeof value === 'object' && value.lg_name === 'Command');
}

/** Channel annotation helper; Annotation.Root({ key: Annotation({reducer, default}) }). */
export function Annotation(config) {
  if (config === undefined || config === null) return { reducer: null, default: undefined };
  if (typeof config === 'function') return { reducer: config, default: undefined };
  return { reducer: config.reducer ?? null, default: config.default };
}
Annotation.Root = (stateDefinition) => ({ __annotationRoot: true, spec: stateDefinition });

function initState(spec, input) {
  if (input === null || typeof input !== 'object' || Array.isArray(input)) {
    throw new Error('E_INPUT: graph input must be a plain object');
  }
  for (const key of Object.keys(input)) {
    if (!(key in spec)) throw new Error(`E_INPUT: unknown state key "${key}"`);
  }
  const state = {};
  for (const [key, channel] of Object.entries(spec)) {
    if (key in input) state[key] = input[key];
    else if (typeof channel.default === 'function') state[key] = channel.default();
    else state[key] = undefined;
  }
  return state;
}

/** Apply a node's state update through channel reducers (or last-value overwrite). */
export function applyStateUpdate(spec, state, update, nodeName = 'node') {
  if (update === undefined || update === null) return { ...state };
  if (typeof update !== 'object' || Array.isArray(update)) {
    throw new Error(`E_INVALID_UPDATE: node "${nodeName}" must return an object state update`);
  }
  const next = { ...state };
  for (const [key, value] of Object.entries(update)) {
    if (!(key in spec)) throw new Error(`E_INVALID_UPDATE: node "${nodeName}" wrote unknown state key "${key}"`);
    const channel = spec[key];
    if (channel.reducer) {
      const current = next[key] !== undefined ? next[key] : (typeof channel.default === 'function' ? channel.default() : undefined);
      next[key] = channel.reducer(current, value);
    } else {
      next[key] = value;
    }
  }
  return next;
}

/**
 * Memory checkpointer mirroring the pinned checkpointer contract (getTuple/put)
 * for a single checkpoint namespace. Checkpoint fields are adapted: values,
 * next, step, runId, status, interrupt; put() assigns a deterministic id.
 */
export class MemorySaver {
  constructor() {
    this.threads = new Map(); // `${threadId}|${ns}` -> [{checkpoint, metadata, config}]
    this.counters = new Map();
    this.puts = [];
  }

  _key(config) {
    const threadId = config?.configurable?.thread_id;
    if (!threadId) throw new Error('E_CHECKPOINTER: configurable.thread_id is required');
    return `${threadId}|${config?.configurable?.checkpoint_ns ?? ''}`;
  }

  _cloneTuple(tuple) {
    if (!tuple) return undefined;
    return {
      config: { configurable: { ...tuple.config.configurable } },
      checkpoint: { ...tuple.checkpoint, values: { ...tuple.checkpoint.values }, metadata: { ...tuple.metadata } },
      metadata: { ...tuple.metadata }
    };
  }

  async getTuple(config) {
    const key = this._key(config);
    const list = this.threads.get(key) ?? [];
    const wanted = config?.configurable?.checkpoint_id;
    const tuple = wanted ? list.find((item) => item.checkpoint.id === wanted) : list[list.length - 1];
    if (!tuple) return undefined;
    const cloned = this._cloneTuple(tuple);
    if (tuple.checkpoint.parentCheckpointId) {
      cloned.parentConfig = { configurable: { thread_id: config.configurable.thread_id, checkpoint_ns: '', checkpoint_id: tuple.checkpoint.parentCheckpointId } };
    }
    return cloned;
  }

  async put(config, checkpoint, metadata = {}, newVersions = {}) {
    const key = this._key(config);
    const threadId = config.configurable.thread_id;
    const ns = config.configurable.checkpoint_ns ?? '';
    const counter = (this.counters.get(key) ?? 0) + 1;
    this.counters.set(key, counter);
    const id = checkpoint.id ?? `cp-${threadId}-${counter}`;
    const stored = {
      ...checkpoint,
      id,
      metadata: { ...metadata },
      parentCheckpointId: checkpoint.parentCheckpointId ?? config.configurable.checkpoint_id ?? null
    };
    const tuple = {
      checkpoint: stored,
      metadata: stored.metadata,
      config: { configurable: { thread_id: threadId, checkpoint_ns: ns, checkpoint_id: id } }
    };
    if (!this.threads.has(key)) this.threads.set(key, []);
    this.threads.get(key).push(tuple);
    this.puts.push({ threadId, checkpointId: id, metadata: stored.metadata, step: checkpoint.step, node: metadata.node ?? null });
    return { configurable: { thread_id: threadId, checkpoint_ns: ns, checkpoint_id: id } };
  }

  async list(config) {
    const list = this.threads.get(this._key(config)) ?? [];
    return list.map((tuple) => this._cloneTuple(tuple));
  }
}

export class StateGraph {
  constructor(annotationRoot) {
    if (!annotationRoot || annotationRoot.__annotationRoot !== true) {
      throw new Error('E_GRAPH: StateGraph requires an Annotation.Root(...) state schema');
    }
    this.spec = annotationRoot.spec;
    this.nodes = new Map();
    this.edges = new Map();
    this.conditionalEdges = new Map();
    this.startTarget = null;
  }

  addNode(name, fn) {
    if (typeof name !== 'string' || name.length === 0 || name === START || name === END) throw new Error('E_GRAPH: invalid node name');
    if (typeof fn !== 'function') throw new Error(`E_GRAPH: node "${name}" must be a function`);
    if (this.nodes.has(name)) throw new Error(`E_GRAPH: duplicate node "${name}"`);
    this.nodes.set(name, fn);
    return this;
  }

  addEdge(start, end) {
    if (start === START) {
      if (this.startTarget !== null) throw new Error('E_GRAPH: duplicate START edge');
      if (end === END || !this.nodes.has(end)) throw new Error(`E_GRAPH: START must point to a declared node, got "${end}"`);
      this.startTarget = end;
      return this;
    }
    if (!this.nodes.has(start)) throw new Error(`E_GRAPH: edge source "${start}" is not a declared node`);
    if (end !== END && !this.nodes.has(end)) throw new Error(`E_GRAPH: edge target "${end}" is not a declared node`);
    this.edges.set(start, end);
    return this;
  }

  addConditionalEdges(source, router, mapping = null) {
    if (!this.nodes.has(source)) throw new Error(`E_GRAPH: conditional edge source "${source}" is not a declared node`);
    if (typeof router !== 'function') throw new Error('E_GRAPH: conditional router must be a function');
    this.conditionalEdges.set(source, { router, mapping });
    return this;
  }

  compile({ checkpointer = null, eventLog = null, maxSteps = 50 } = {}) {
    if (this.startTarget === null) throw new Error('E_GRAPH: missing START edge');
    if (this.nodes.size === 0) throw new Error('E_GRAPH: no nodes declared');
    for (const name of this.nodes.keys()) {
      if (!this.edges.has(name) && !this.conditionalEdges.has(name)) {
        throw new Error(`E_GRAPH: node "${name}" has no outgoing edge or conditional edge`);
      }
    }
    for (const [source, { mapping }] of this.conditionalEdges) {
      if (mapping === null) continue;
      for (const target of Object.values(mapping)) {
        if (target !== END && !this.nodes.has(target)) {
          throw new Error(`E_GRAPH: conditional mapping from "${source}" targets undeclared node "${target}"`);
        }
      }
    }
    return new CompiledGraph(this, { checkpointer: checkpointer ?? new MemorySaver(), eventLog: eventLog ?? new RunEventLog(), maxSteps });
  }
}

export class CompiledGraph {
  constructor(graph, { checkpointer, eventLog, maxSteps }) {
    this.graph = graph;
    this.checkpointer = checkpointer;
    this.eventLog = eventLog;
    this.maxSteps = maxSteps;
    this.runCounter = 0;
  }

  async invoke(input, options = {}) {
    return this._run(input, options, null);
  }

  /** Adapter convenience: continue a crashed run from its latest checkpoint (real API: invoke(null, config)). */
  async resume(threadId, options = {}) {
    return this._run(null, { ...options, configurable: { ...(options.configurable ?? {}), thread_id: threadId } }, null);
  }

  async *stream(input, options = {}) {
    const streamMode = options.streamMode ?? 'updates';
    const modes = Array.isArray(streamMode) ? [...streamMode] : [streamMode];
    const queue = [];
    const waiters = [];
    let finished = false;
    let runResult = null;
    let runError = null;
    const wake = () => {
      while (waiters.length > 0) waiters.shift()();
    };
    const emit = {};
    for (const mode of ['values', 'updates', 'custom', 'messages', 'checkpoints']) {
      emit[mode] = (payload) => {
        if (!modes.includes(mode)) return;
        queue.push([mode, payload]);
        wake();
      };
    }
    const promise = this._run(input, { ...options, emit }, emit)
      .then((result) => {
        runResult = result;
      })
      .catch((error) => {
        runError = error;
      })
      .finally(() => {
        finished = true;
        wake();
      });
    while (!finished || queue.length > 0) {
      if (queue.length === 0) await new Promise((resolve) => waiters.push(resolve));
      while (queue.length > 0) {
        const [mode, payload] = queue.shift();
        yield modes.length === 1 ? payload : [mode, payload];
      }
    }
    await promise;
    if (runError) throw runError;
    return runResult;
  }

  async getState(config = {}) {
    const threadId = config?.configurable?.thread_id;
    if (!threadId) throw new CommandResumeError('E_CONFIG', 'getState requires configurable.thread_id');
    const tuple = await this.checkpointer.getTuple({ configurable: { thread_id: threadId, checkpoint_ns: config?.configurable?.checkpoint_ns ?? '' } });
    if (!tuple) {
      return { values: null, next: [], config: { configurable: { thread_id: threadId } }, metadata: undefined, createdAt: undefined, tasks: [], interrupt: null };
    }
    const cp = tuple.checkpoint;
    const tasks = [];
    if (cp.interrupt) {
      tasks.push({ name: cp.interrupt.node, interrupts: [{ value: cp.interrupt.value }], state: null, error: null });
    } else {
      for (const name of cp.next ?? []) tasks.push({ name, interrupts: [], state: null, error: null });
    }
    return {
      values: { ...cp.values },
      next: [...(cp.next ?? [])],
      config: { configurable: { ...tuple.config.configurable } },
      metadata: { ...(tuple.metadata ?? {}) },
      createdAt: null,
      tasks,
      // Adapted convenience field (real StateSnapshot exposes interrupts under tasks[]).
      interrupt: cp.interrupt ? { ...cp.interrupt } : null
    };
  }

  async _run(input, options, emit) {
    const cfg = options.configurable ?? {};
    const threadId = cfg.thread_id;
    if (!threadId) throw new CommandResumeError('E_CONFIG', 'configurable.thread_id is required (checkpointer requires it)');
    const checkpointNs = cfg.checkpoint_ns ?? '';
    const cpConfig = () => ({ configurable: { thread_id: threadId, checkpoint_ns: checkpointNs } });
    const signal = options.signal ?? null;
    const log = this.eventLog;
    const emitPayload = emit ?? {};
    const spec = this.graph.spec;

    let state;
    let nextNodes;
    let step;
    let runId;
    let lastCheckpointId = null;
    let pendingResume = { active: false, node: null, value: undefined };
    const latest = await this.checkpointer.getTuple(cpConfig());

    if (isCommand(input)) {
      if (!latest) throw new CommandResumeError('E_NO_CHECKPOINT', `no checkpoint to resume on thread "${threadId}"`);
      const cp = latest.checkpoint;
      if (!cp.interrupt) throw new CommandResumeError('E_NO_PENDING_INTERRUPT', `thread "${threadId}" has no pending interrupt to resume`);
      if (input.goto !== undefined || input.update !== undefined) {
        throw new CommandResumeError('E_UNSUPPORTED_COMMAND', 'this adapter supports Command({resume}) only');
      }
      state = { ...cp.values };
      nextNodes = [...cp.next];
      step = cp.step;
      runId = cp.runId;
      lastCheckpointId = latest.config.configurable.checkpoint_id;
      pendingResume = { active: true, node: cp.interrupt.node, value: input.resume };
      log.append(runId, threadId, 'run_resumed', { mode: 'interrupt', node: cp.interrupt.node, step });
    } else if (input === null || input === undefined) {
      if (!latest) throw new CommandResumeError('E_NO_CHECKPOINT', `no checkpoint to resume on thread "${threadId}"`);
      const cp = latest.checkpoint;
      if (cp.interrupt) {
        throw new CommandResumeError('E_PENDING_INTERRUPT', `thread "${threadId}" is interrupted at "${cp.interrupt.node}"; resume with new Command({ resume })`);
      }
      if ((cp.next ?? []).length === 0 || cp.status === 'completed') {
        // Idempotent duplicate resume: return the completed snapshot, no new events, no side effects.
        return {
          status: 'completed',
          state: { ...cp.values },
          threadId,
          runId: cp.runId,
          checkpointId: cp.id,
          next: [],
          interrupt: null,
          duplicateResume: true
        };
      }
      state = { ...cp.values };
      nextNodes = [...cp.next];
      step = cp.step;
      runId = cp.runId;
      lastCheckpointId = latest.config.configurable.checkpoint_id;
      log.append(runId, threadId, 'run_resumed', { mode: 'checkpoint', node: nextNodes[0] ?? null, step });
    } else {
      runId = `run-${threadId}-${++this.runCounter}`;
      state = initState(spec, input);
      nextNodes = [this.graph.startTarget];
      step = 0;
      log.append(runId, threadId, 'run_started', { step: 0 });
      const initialCheckpoint = { values: state, next: nextNodes, step: 0, runId, status: 'running', interrupt: null, parentCheckpointId: null };
      let initialConfig;
      try {
        initialConfig = await this.checkpointer.put(cpConfig(), initialCheckpoint, { source: 'input', node: START, step: 0 }, {});
      } catch (error) {
        log.append(runId, threadId, 'run_crashed', { node: START, step: 0, errorCode: error.code ?? 'E_CHECKPOINT', reason: 'initial_checkpoint_failed', message: error.message });
        throw error;
      }
      lastCheckpointId = initialConfig.configurable.checkpoint_id;
      emitPayload.checkpoints?.({
        values: state,
        next: nextNodes,
        config: initialConfig,
        metadata: { source: 'input', node: START, step: 0 },
        tasks: nextNodes.map((name) => ({ name, interrupts: [] }))
      });
      log.append(runId, threadId, 'checkpoint_saved', { checkpointId: lastCheckpointId, step: 0, next: nextNodes, node: START, initial: true });
    }

    const dummySignal = new AbortController().signal;

    for (let guard = 0; guard < this.maxSteps; guard++) {
      if (nextNodes.length === 0) {
        log.append(runId, threadId, 'run_completed', { status: state.status ?? 'completed', refundId: state.refund?.refundId ?? null, step });
        return { status: 'completed', state: { ...state }, threadId, runId, checkpointId: lastCheckpointId, next: [], interrupt: null };
      }
      if (signal?.aborted) {
        log.append(runId, threadId, 'run_cancelled', { node: nextNodes[0], step, reason: 'client_signal_aborted' });
        return { status: 'cancelled', state: { ...state }, threadId, runId, checkpointId: lastCheckpointId, next: [...nextNodes], interrupt: null };
      }
      if (nextNodes.length > 1) throw new Error('E_UNSUPPORTED_PARALLEL: this adapter executes a single next node per superstep');
      const nodeName = nextNodes[0];
      const nodeFn = this.graph.nodes.get(nodeName);
      if (!nodeFn) throw new Error(`E_GRAPH: next node "${nodeName}" is not declared`);
      log.append(runId, threadId, 'node_started', { node: nodeName, step });

      const runtime = {
        configurable: cfg,
        context: options.context,
        writer: (chunk) => {
          emitPayload.custom?.(chunk);
        },
        interrupt: (value, interruptOptions) => interrupt(value, interruptOptions),
        signal: signal ?? dummySignal,
        heartbeat: () => {},
        runId,
        threadId,
        node: nodeName,
        step,
        // Adapted bridge: a real model adapter emits message chunks through callbacks
        // that LangGraph's `messages` stream mode forwards. Here nodes call this
        // explicitly so `streamMode:'messages'` carries token deltas.
        emitToken: (token) => {
          emitPayload.messages?.([{ role: 'assistant', content: token }, { node: nodeName, step, runId, threadId }]);
        }
      };
      const taskContext = {
        node: nodeName,
        hasResume: pendingResume.active && pendingResume.node === nodeName,
        resumeValue: pendingResume.value,
        consumed: false
      };

      let update;
      try {
        update = await interruptStorage.run(taskContext, () => Promise.resolve(nodeFn(state, runtime)));
      } catch (error) {
        if (error instanceof GraphInterrupt || error?.isInterrupt === true) {
          const payload = error.payload;
          const checkpoint = {
            values: state,
            next: [nodeName],
            step,
            runId,
            status: 'interrupted',
            interrupt: { node: nodeName, value: payload, options: error.interruptOptions ?? {} },
            parentCheckpointId: lastCheckpointId
          };
          let cpConfigResult;
          try {
            cpConfigResult = await this.checkpointer.put(cpConfig(), checkpoint, { source: 'interrupt', node: nodeName, step }, {});
          } catch (saveError) {
            log.append(runId, threadId, 'run_crashed', { node: nodeName, step, errorCode: saveError.code ?? 'E_CHECKPOINT', reason: 'interrupt_checkpoint_failed', message: saveError.message });
            throw saveError;
          }
          lastCheckpointId = cpConfigResult.configurable.checkpoint_id;
          log.append(runId, threadId, 'interrupt', { node: nodeName, step, interrupt: payload });
          log.append(runId, threadId, 'checkpoint_saved', { checkpointId: lastCheckpointId, step, next: [nodeName], node: nodeName, interrupt: true });
          emitPayload.checkpoints?.({
            values: state,
            next: [nodeName],
            config: cpConfigResult,
            metadata: { source: 'interrupt', node: nodeName, step },
            tasks: [{ name: nodeName, interrupts: [{ value: payload }] }]
          });
          return {
            status: 'interrupted',
            state: { ...state },
            threadId,
            runId,
            checkpointId: lastCheckpointId,
            next: [nodeName],
            interrupt: { node: nodeName, value: payload, checkpointId: lastCheckpointId },
            tasks: [{ name: nodeName, interrupts: [{ value: payload }] }]
          };
        }
        if (error instanceof ModelCancelledError || (signal?.aborted && error?.code === 'E_MODEL_CANCELLED')) {
          log.append(runId, threadId, 'run_cancelled', { node: nodeName, step, reason: 'model_cancelled' });
          return { status: 'cancelled', state: { ...state }, threadId, runId, checkpointId: lastCheckpointId, next: [...nextNodes], interrupt: null };
        }
        log.append(runId, threadId, 'run_crashed', {
          node: nodeName,
          step,
          errorCode: error?.code ?? error?.name ?? 'E_NODE',
          reason: error instanceof SimulatedCrashError ? error.point : 'node_error',
          message: error?.message ?? String(error)
        });
        throw error;
      }

      pendingResume.active = false;
      let nextState;
      let resolvedNext;
      try {
        nextState = applyStateUpdate(spec, state, update, nodeName);
        emitPayload.updates?.({ [nodeName]: update ?? {} });
        if (this.graph.conditionalEdges.has(nodeName)) {
          const { router, mapping } = this.graph.conditionalEdges.get(nodeName);
          const route = await router(nextState);
          const mapped = mapping ? mapping[route] : route;
          if (mapped === undefined || mapped === null) throw new Error(`E_GRAPH: conditional router from "${nodeName}" returned unmapped route "${route}"`);
          resolvedNext = mapped === END ? [] : [mapped];
        } else {
          const target = this.graph.edges.get(nodeName);
          resolvedNext = target === END ? [] : [target];
        }
      } catch (error) {
        log.append(runId, threadId, 'run_crashed', { node: nodeName, step: step + 1, errorCode: error.code ?? 'E_NODE', reason: 'post_node_failed', message: error.message });
        throw error;
      }

      const newStep = step + 1;
      const checkpoint = {
        values: nextState,
        next: resolvedNext,
        step: newStep,
        runId,
        status: resolvedNext.length === 0 ? 'completed' : 'running',
        interrupt: null,
        parentCheckpointId: lastCheckpointId
      };
      let cpConfigResult;
      try {
        cpConfigResult = await this.checkpointer.put(cpConfig(), checkpoint, { source: 'node', node: nodeName, step: newStep }, {});
      } catch (error) {
        log.append(runId, threadId, 'run_crashed', {
          node: nodeName,
          step: newStep,
          errorCode: error.code ?? 'E_CHECKPOINT',
          reason: error instanceof SimulatedCrashError ? error.point : 'checkpoint_write_failed',
          message: error.message
        });
        throw error;
      }
      lastCheckpointId = cpConfigResult.configurable.checkpoint_id;
      state = nextState;
      step = newStep;
      nextNodes = resolvedNext;
      log.append(runId, threadId, 'node_finished', { node: nodeName, step, checkpointId: lastCheckpointId });
      log.append(runId, threadId, 'checkpoint_saved', { checkpointId: lastCheckpointId, step, next: nextNodes, node: nodeName });
      emitPayload.checkpoints?.({
        values: state,
        next: nextNodes,
        config: cpConfigResult,
        metadata: { source: 'node', node: nodeName, step },
        tasks: nextNodes.map((name) => ({ name, interrupts: [] }))
      });
      emitPayload.values?.(state);
    }
    log.append(runId, threadId, 'run_crashed', { node: null, step, errorCode: 'E_STEP_LIMIT', reason: 'max_steps_exceeded' });
    throw new Error(`E_STEP_LIMIT: graph exceeded maxSteps=${this.maxSteps}`);
  }
}
