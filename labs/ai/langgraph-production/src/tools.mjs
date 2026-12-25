// Typed tools, registry, and model-facing tool-call governance.
//
// Every tool has a name, description, argument schema, and explicit model
// visibility. Read-only tools can be bound to the model; side-effecting tools
// (`issue_refund`) are NEVER model-visible and are invoked only by graph nodes
// after deterministic policy/approval authorization. Even a hallucinated
// model tool call to `issue_refund` is rejected by the governed executor.
import {
  ORDER_LOOKUP_ARGS_SCHEMA,
  POLICY_LOOKUP_ARGS_SCHEMA,
  REFUND_TOOL_ARGS_SCHEMA,
  validateSchema
} from './schemas.mjs';
import { ToolError } from './errors.mjs';
import {
  ALLOWED_REASONS,
  AUTO_APPROVE_LIMIT_CENTS,
  POLICY_VERSION
} from './policy.mjs';
import { issueRefund } from './side-effects.mjs';

export function defineTool({ name, description, schema, modelVisible, sideEffect, run }) {
  if (typeof name !== 'string' || name.length === 0) throw new Error('tool name is required');
  if (typeof run !== 'function') throw new Error(`tool "${name}" requires a run function`);
  return Object.freeze({
    name,
    description,
    schema,
    modelVisible: Boolean(modelVisible),
    sideEffect: Boolean(sideEffect),
    async run(args, ctx = {}) {
      const errors = validateSchema(schema, args);
      if (errors.length > 0) {
        throw new ToolError('E_TOOL_ARGS', `${name}: invalid arguments: ${errors.map((error) => `${error.path} ${error.message}`).join('; ')}`, { errors });
      }
      return run(args, ctx);
    }
  });
}

export function createRefundTools({ orders }) {
  const lookup_order = defineTool({
    name: 'lookup_order',
    description: 'Read an order owned by the requesting user. Read-only.',
    schema: ORDER_LOOKUP_ARGS_SCHEMA,
    modelVisible: true,
    sideEffect: false,
    async run({ orderId, userId }) {
      const order = orders[orderId];
      if (!order) throw new ToolError('E_ORDER_NOT_FOUND', `order "${orderId}" was not found`);
      if (order.userId !== userId) throw new ToolError('E_ORDER_NOT_OWNED', `order "${orderId}" is not owned by the requesting user`);
      return { ...order, riskFlags: [...(order.riskFlags ?? [])] };
    }
  });

  const get_refund_policy = defineTool({
    name: 'get_refund_policy',
    description: 'Read the current refund policy constants for an existing order. Read-only.',
    schema: POLICY_LOOKUP_ARGS_SCHEMA,
    modelVisible: true,
    sideEffect: false,
    async run({ orderId }) {
      if (!orders[orderId]) throw new ToolError('E_ORDER_NOT_FOUND', `order "${orderId}" was not found`);
      return {
        policyVersion: POLICY_VERSION,
        autoApproveLimitCents: AUTO_APPROVE_LIMIT_CENTS,
        allowedReasons: [...ALLOWED_REASONS]
      };
    }
  });

  const issue_refund = defineTool({
    name: 'issue_refund',
    description: 'Issue an idempotent refund. Write tool; graph-only, requires an AuthorizationGrant.',
    schema: REFUND_TOOL_ARGS_SCHEMA,
    modelVisible: false,
    sideEffect: true,
    async run(args, ctx) {
      return issueRefund(args, ctx);
    }
  });

  return { lookup_order, get_refund_policy, issue_refund };
}

export class ToolRegistry {
  constructor(tools) {
    this.tools = new Map(tools.map((tool) => [tool.name, tool]));
  }

  get(name) {
    return this.tools.get(name);
  }

  /** Tool specs passed to model.bindTools(): read-only, model-visible tools only. */
  forModel() {
    return [...this.tools.values()]
      .filter((tool) => tool.modelVisible && !tool.sideEffect)
      .map((tool) => ({ name: tool.name, description: tool.description, schema: tool.schema }));
  }

  /** Graph-controlled call: errors propagate (nodes decide safe failure handling). */
  async invoke(name, args, ctx = {}) {
    const tool = this.tools.get(name);
    if (!tool) throw new ToolError('E_TOOL_UNKNOWN', `unknown tool "${name}"`);
    return tool.run(args, ctx);
  }

  /**
   * Governed execution of a tool call requested by the model. Returns a safe
   * {ok:true,result} or {ok:false,error:{code,message}} so the node can feed a
   * structured error back to the model. Side-effecting or non-model-visible tools
   * are always refused; the model never executes writes.
   */
  async executeModelToolCall(toolCall, ctx = {}) {
    const name = toolCall?.name;
    const tool = this.tools.get(name);
    if (!tool) {
      return { ok: false, error: { code: 'E_TOOL_UNKNOWN', message: `unknown tool "${name}"` } };
    }
    if (!tool.modelVisible || tool.sideEffect) {
      return {
        ok: false,
        error: {
          code: 'E_TOOL_NOT_MODEL_VISIBLE',
          message: `model may not call ${tool.sideEffect ? 'side-effecting ' : ''}tool "${name}"; writes are graph-authorized only`
        }
      };
    }
    try {
      const result = await tool.run(toolCall.args ?? {}, ctx);
      return { ok: true, result };
    } catch (error) {
      return { ok: false, error: { code: error.code ?? 'E_TOOL', message: error.message } };
    }
  }
}
