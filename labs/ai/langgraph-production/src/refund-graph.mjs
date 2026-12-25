// Refund graph — the complete version-pinned example for AP-20.
//
// State: typed channels with reducers (messages/audit/toolErrors append;
// attempts increments; other channels are last-value). Nodes:
//   classify -> lookup_order -> propose_refund -> check_policy
//     -> [approval_gate if required] -> execute_refund -> respond
//     -> respond on denial/failure paths
//
// Authority: the model only classifies and drafts a refund proposal. The
// deterministic `check_policy` node decides eligibility, amount (the order
// entitlement), and whether a human is required. `approval_gate` uses
// interrupt/resume. `execute_refund` calls the graph-only `issue_refund` tool
// with a code-created AuthorizationGrant, an idempotency key persisted in state,
// a write-ahead ledger intent, reconciliation by key, and idempotent replay.
// The model never sees or calls `issue_refund`.
import { readFileSync } from 'node:fs';
import {
  Annotation,
  Command,
  END,
  MemorySaver,
  START,
  StateGraph,
  interrupt
} from './langgraph-adapter.mjs';
import { RunEventLog } from './durable-events.mjs';
import { SimulatedCrashError } from './errors.mjs';
import { FakeChatModel } from './fake-model.mjs';
import {
  CLASSIFICATION_SCHEMA,
  PROPOSAL_SCHEMA,
  validateSchema
} from './schemas.mjs';
import { ToolRegistry, createRefundTools } from './tools.mjs';
import {
  createAuthorizationGrant,
  evaluatePolicy,
  makeApprovalRequest,
  makeIdempotencyKey,
  validateApprovalPayload
} from './policy.mjs';
import { FakePaymentProvider, RefundLedger } from './side-effects.mjs';

// --- State schema: channels with reducers -----------------------------------
export const RefundState = Annotation.Root({
  messages: Annotation({ reducer: (current, update) => (current ?? []).concat(update), default: () => [] }),
  audit: Annotation({ reducer: (current, update) => (current ?? []).concat(update), default: () => [] }),
  toolErrors: Annotation({ reducer: (current, update) => (current ?? []).concat(update), default: () => [] }),
  request: Annotation(), // last value: {requestId, userId, message, modelScript, orderId?, reason?}
  intent: Annotation(), // last value: "refund" | "other"
  order: Annotation(), // last value: looked-up order or null
  proposal: Annotation(), // last value: validated model proposal or null
  decision: Annotation(), // last value: deterministic policy decision
  idempotencyKey: Annotation(), // last value: deterministic key persisted before the write
  approval: Annotation(), // last value: validated human approval (or invalid marker)
  refund: Annotation(), // last value: committed refund (or undefined)
  response: Annotation(), // last value: user-facing template result
  status: Annotation() // last value: terminal/status label
});

export function loadLangGraphFixtures() {
  const read = (name) => JSON.parse(readFileSync(new URL(`../fixtures/${name}`, import.meta.url), 'utf8'));
  return {
    orders: read('orders.json'),
    requests: read('requests.json'),
    modelScripts: read('model-scripts.json'),
    approvals: read('approvals.json'),
    providerDifferences: read('provider-differences.json')
  };
}

/** Build the invoke input for a fixture request (thread id lives in config). */
export function requestInput(request) {
  return {
    request: {
      requestId: request.id,
      userId: request.userId,
      message: request.message,
      modelScript: request.modelScript
    }
  };
}

export function threadConfig(threadId, extra = {}) {
  return {
    ...extra,
    configurable: { ...(extra.configurable ?? {}), thread_id: threadId }
  };
}

/**
 * Assemble the refund graph.
 * @param {{orders:object, modelScripts:object, ledger?:RefundLedger, provider?:FakePaymentProvider,
 *   checkpointer?:object, eventLog?:RunEventLog}} options
 */
export function buildRefundGraph({ orders, modelScripts, ledger = null, provider = null, checkpointer = null, eventLog = null }) {
  const refundLedger = ledger ?? new RefundLedger();
  const paymentProvider = provider ?? new FakePaymentProvider();
  const runLog = eventLog ?? new RunEventLog();
  const saver = checkpointer ?? new MemorySaver();
  const model = new FakeChatModel({ scripts: modelScripts });
  const { lookup_order, get_refund_policy, issue_refund } = createRefundTools({ orders });
  const tools = [lookup_order, get_refund_policy, issue_refund];
  const registry = new ToolRegistry(tools);
  // The model is bound ONLY to read-only, model-visible tools.
  const boundModel = model.bindTools(registry.forModel());

  // --- Nodes ---------------------------------------------------------------
  async function classifyNode(state, runtime) {
    const script = state.request.modelScript;
    const response = await boundModel.invoke(
      [
        { role: 'system', content: 'Classify the support request. Return the structured classification only.' },
        { role: 'user', content: state.request.message }
      ],
      { modelKey: `${script}:classify`, signal: runtime.signal, onToken: (token) => runtime.emitToken(token) }
    );
    const structured = response.structured;
    const errors = validateSchema(CLASSIFICATION_SCHEMA, structured);
    if (errors.length > 0) {
      return {
        status: 'classification_failed',
        toolErrors: ['E_CLASSIFICATION'],
        audit: [{ node: 'classify', event: 'classification_failed', errors }],
        messages: [{ role: 'assistant', content: 'classification failed' }]
      };
    }
    return {
      intent: structured.intent,
      request: { ...state.request, orderId: structured.orderId, reason: structured.reason },
      audit: [
        {
          node: 'classify',
          event: 'classified',
          intent: structured.intent,
          orderId: structured.orderId,
          reason: structured.reason,
          selfReportedConfidence: structured.selfReportedConfidence
        }
      ],
      messages: [
        { role: 'user', content: state.request.message },
        { role: 'assistant', content: `classification: ${structured.intent} ${structured.orderId}` }
      ]
    };
  }

  async function lookupOrderNode(state, runtime) {
    runtime.writer({ type: 'progress', stage: 'lookup_order', orderId: state.request.orderId });
    try {
      const order = await registry.invoke('lookup_order', { orderId: state.request.orderId, userId: state.request.userId }, { orders });
      return { order, audit: [{ node: 'lookup_order', event: 'order_loaded', orderId: order.orderId, orderOwner: order.userId }] };
    } catch (error) {
      runtime.writer({ type: 'progress', stage: 'lookup_order', ok: false, code: error.code ?? 'E_TOOL' });
      return {
        order: null,
        status: 'order_lookup_failed',
        toolErrors: [error.code ?? 'E_TOOL'],
        audit: [{ node: 'lookup_order', event: 'lookup_failed', code: error.code ?? 'E_TOOL', message: error.message }]
      };
    }
  }

  async function proposeRefundNode(state, runtime) {
    const script = state.request.modelScript;
    const messages = [
      { role: 'system', content: 'Draft a refund recommendation. You may call read-only tools. You cannot execute refunds.' },
      { role: 'user', content: state.request.message },
      {
        role: 'context',
        content: JSON.stringify({
          order: state.order,
          request: { requestId: state.request.requestId, userId: state.request.userId, reason: state.request.reason }
        })
      }
    ];
    const localAudit = [];
    const localErrors = [];
    let proposal = null;
    const maxTurns = 3;
    for (let turn = 0; turn < maxTurns; turn++) {
      const response = await boundModel.invoke(messages, {
        modelKey: `${script}:propose`,
        signal: runtime.signal,
        onToken: (token) => runtime.emitToken(token)
      });
      messages.push({ role: 'assistant', content: response.content, tool_calls: response.tool_calls });
      if (response.tool_calls.length === 0) {
        proposal = response.structured;
        break;
      }
      for (const toolCall of response.tool_calls) {
        // Governed execution: read-only + model-visible only. A hallucinated
        // write tool call (issue_refund) is refused and a safe error is returned.
        const outcome = await registry.executeModelToolCall(toolCall, { orders });
        localAudit.push({
          node: 'propose_refund',
          event: outcome.ok ? 'model_tool_call_ok' : 'model_tool_call_rejected',
          tool: toolCall.name,
          code: outcome.ok ? null : outcome.error.code
        });
        if (!outcome.ok) localErrors.push(outcome.error.code);
        messages.push({
          role: 'tool',
          name: toolCall.name,
          tool_call_id: toolCall.id ?? `tc_${turn}_${toolCall.name}`,
          content: JSON.stringify(outcome.ok ? { result: outcome.result } : { error: outcome.error })
        });
      }
    }
    if (proposal === null) {
      return {
        proposal: null,
        toolErrors: localErrors,
        audit: [...localAudit, { node: 'propose_refund', event: 'proposal_missing', reason: 'tool loop finished without a structured proposal' }],
        messages: [{ role: 'assistant', content: 'proposal missing' }]
      };
    }
    const errors = validateSchema(PROPOSAL_SCHEMA, proposal);
    if (errors.length > 0) {
      return {
        proposal: null,
        toolErrors: [...localErrors, 'E_PROPOSAL_SCHEMA'],
        audit: [...localAudit, { node: 'propose_refund', event: 'proposal_invalid', errors }],
        messages: [{ role: 'assistant', content: 'proposal invalid' }]
      };
    }
    return {
      proposal,
      toolErrors: localErrors,
      audit: [
        ...localAudit,
        {
          node: 'propose_refund',
          event: 'proposal_received',
          recommendation: proposal.recommendation,
          refundCents: proposal.refundCents,
          selfReportedConfidence: proposal.selfReportedConfidence
        }
      ],
      messages: [{ role: 'assistant', content: `proposal: ${proposal.recommendation} ${proposal.refundCents} cents` }]
    };
  }

  async function checkPolicyNode(state, runtime) {
    const decision = evaluatePolicy({ order: state.order, request: state.request, proposal: state.proposal });
    // Persist the deterministic idempotency key in state before any write; a
    // resumed/retried execute node reuses it instead of creating a new logical refund.
    const idempotencyKey = makeIdempotencyKey({ orderId: state.order.orderId, requestId: state.request.requestId });
    runtime.writer({
      type: 'policy_decision',
      outcome: decision.outcome,
      requiresHumanApproval: decision.requiresHumanApproval,
      approvalTriggers: decision.approvalTriggers,
      reasons: decision.reasons
    });
    return {
      decision,
      idempotencyKey,
      audit: [
        {
          node: 'check_policy',
          event: 'policy_evaluated',
          outcome: decision.outcome,
          reasons: decision.reasons,
          requiresHumanApproval: decision.requiresHumanApproval,
          approvalTriggers: decision.approvalTriggers,
          authorizedCents: decision.authorizedCents,
          policyVersion: decision.policyVersion,
          modelAdvisory: decision.modelAdvisory
        }
      ]
    };
  }

  async function approvalGateNode(state, runtime) {
    const payload = makeApprovalRequest({ request: state.request, order: state.order, decision: state.decision });
    runtime.writer({
      type: 'approval_requested',
      requestId: payload.requestId,
      orderId: payload.orderId,
      amountCents: payload.amountCents,
      approvalTriggers: payload.approvalTriggers
    });
    // interrupt() pauses the run here; on resume with Command({resume}) it returns
    // the reviewer's payload. No side effect has occurred before this point.
    const resumeValue = interrupt(payload);
    const validation = validateApprovalPayload(resumeValue, payload);
    if (!validation.ok) {
      return {
        approval: validation.approval,
        audit: [{ node: 'approval_gate', event: 'approval_invalid', errors: validation.errors }]
      };
    }
    return {
      approval: validation.approval,
      audit: [{ node: 'approval_gate', event: 'approval_received', decision: validation.approval.decision, reviewerId: validation.approval.reviewerId }]
    };
  }

  async function executeRefundNode(state, runtime) {
    let grant;
    try {
      // Authorization is created here, in application code, from the
      // deterministic policy decision + validated approval. Model output cannot
      // produce a grant, change the amount, or bypass the approval gate.
      grant = createAuthorizationGrant({
        decision: state.decision,
        approval: state.approval,
        request: state.request,
        order: state.order,
        idempotencyKey: state.idempotencyKey
      });
    } catch (error) {
      return {
        status: 'write_blocked',
        toolErrors: [error.code ?? 'E_AUTHORIZATION'],
        audit: [{ node: 'execute_refund', event: 'write_blocked', code: error.code ?? 'E_AUTHORIZATION', message: error.message }]
      };
    }
    try {
      const refund = await registry.invoke(
        'issue_refund',
        { orderId: state.order.orderId, amountCents: state.decision.authorizedCents, idempotencyKey: state.idempotencyKey },
        { orders, grant, ledger: refundLedger, provider: paymentProvider, signal: runtime.signal }
      );
      runtime.writer({ type: 'refund_committed', refundId: refund.refundId, replayed: Boolean(refund.replayed || refund.reconciled) });
      return {
        refund,
        status: 'refunded',
        audit: [
          {
            node: 'execute_refund',
            event: refund.replayed ? 'refund_replayed' : refund.reconciled ? 'refund_reconciled' : 'refund_committed',
            refundId: refund.refundId,
            amountCents: refund.amountCents,
            orderId: refund.orderId,
            replayed: Boolean(refund.replayed),
            reconciled: Boolean(refund.reconciled)
          }
        ]
      };
    } catch (error) {
      if (error instanceof SimulatedCrashError) throw error; // simulated process crash: propagate
      return {
        status: error.code === 'E_PROVIDER_UNKNOWN' ? 'refund_unknown' : 'write_blocked',
        toolErrors: [error.code ?? 'E_WRITE'],
        audit: [{ node: 'execute_refund', event: 'refund_blocked', code: error.code ?? 'E_WRITE', message: error.message }]
      };
    }
  }

  async function respondNode(state) {
    let status = state.status ?? 'needs_review';
    let text;
    if (state.refund) {
      status = 'refunded';
      text = `Refund ${state.refund.refundId} for $${(state.refund.amountCents / 100).toFixed(2)} was issued for order ${state.refund.orderId}.`;
    } else if (state.status === 'order_lookup_failed') {
      text = `We could not issue a refund (${state.toolErrors.join(', ')}). No money was moved.`;
    } else if (state.status === 'classification_failed') {
      text = 'We could not classify the request. No money was moved; please review manually.';
    } else if (state.intent === 'other') {
      status = 'out_of_scope';
      text = 'This request is not a refund request. No money was moved.';
    } else if (state.approval?.valid === false || state.approval?.decision === 'invalid') {
      status = 'approval_invalid';
      text = 'The approval response was invalid or did not match the request. No refund was issued.';
    } else if (state.approval?.decision === 'deny') {
      status = 'approval_denied';
      text = 'A human reviewer denied the refund. No money was moved.';
    } else if (state.decision?.outcome === 'deny') {
      status = 'denied';
      text = `No refund was issued (${state.decision.reasons.join(', ')}).`;
    } else if (state.status === 'write_blocked' || state.status === 'refund_unknown') {
      status = state.status;
      text = `No refund was confirmed (${state.toolErrors.join(', ')}).`;
    } else {
      text = 'The refund request needs manual review; no money was moved.';
    }
    return {
      response: text,
      status,
      messages: [{ role: 'assistant', content: text }],
      audit: [{ node: 'respond', event: 'response', status }]
    };
  }

  // --- Graph wiring ---------------------------------------------------------
  const graph = new StateGraph(RefundState)
    .addNode('classify', classifyNode)
    .addNode('lookup_order', lookupOrderNode)
    .addNode('propose_refund', proposeRefundNode)
    .addNode('check_policy', checkPolicyNode)
    .addNode('approval_gate', approvalGateNode)
    .addNode('execute_refund', executeRefundNode)
    .addNode('respond', respondNode)
    .addEdge(START, 'classify')
    .addConditionalEdges(
      'classify',
      (state) => (state.intent === 'refund' && state.status !== 'classification_failed' ? 'lookup_order' : 'respond'),
      { lookup_order: 'lookup_order', respond: 'respond' }
    )
    .addConditionalEdges('lookup_order', (state) => (state.order ? 'propose_refund' : 'respond'), { propose_refund: 'propose_refund', respond: 'respond' })
    .addEdge('propose_refund', 'check_policy')
    .addConditionalEdges(
      'check_policy',
      (state) => {
        const decision = state.decision;
        if (!decision || decision.outcome !== 'authorized') return 'respond';
        return decision.requiresHumanApproval ? 'approval_gate' : 'execute_refund';
      },
      { respond: 'respond', approval_gate: 'approval_gate', execute_refund: 'execute_refund' }
    )
    .addConditionalEdges(
      'approval_gate',
      (state) => (state.approval?.valid === true && state.approval?.decision === 'approve' ? 'execute_refund' : 'respond'),
      { execute_refund: 'execute_refund', respond: 'respond' }
    )
    .addEdge('execute_refund', 'respond')
    .addEdge('respond', END);

  const compiled = graph.compile({ checkpointer: saver, eventLog: runLog });
  return {
    graph: compiled,
    model,
    boundModel,
    registry,
    tools,
    ledger: refundLedger,
    provider: paymentProvider,
    checkpointer: saver,
    eventLog: runLog
  };
}

export { Command, END, START, interrupt };
