// Small JSON-Schema-like validators for the lab's typed tools and structured
// model outputs. This is a deliberate minimal validator (object/string/integer/
// number/boolean, enum, min/max, required, additionalProperties:false), not a
// general JSON Schema implementation.

export function validateSchema(schema, value, path = '$') {
  const errors = [];
  validateNode(schema, value, path, errors);
  return errors;
}

function error(path, message, code = 'E_SCHEMA') {
  return { code, path, message };
}

function validateNode(schema, value, path, errors) {
  const type = schema.type;
  if (type === 'object') {
    if (value === null || typeof value !== 'object' || Array.isArray(value)) {
      errors.push(error(path, 'expected object'));
      return;
    }
    const props = schema.properties ?? {};
    for (const name of schema.required ?? []) {
      if (!(name in value)) errors.push(error(`${path}.${name}`, 'required property is missing'));
    }
    for (const [name, child] of Object.entries(value)) {
      if (!(name in props)) {
        if (schema.additionalProperties === false) errors.push(error(`${path}.${name}`, 'unknown property (additionalProperties is false)'));
        continue;
      }
      validateNode(props[name], child, `${path}.${name}`, errors);
    }
    return;
  }
  if (type === 'string') {
    if (typeof value !== 'string') {
      errors.push(error(path, 'expected string'));
      return;
    }
    if (schema.minLength !== undefined && value.length < schema.minLength) {
      errors.push(error(path, `string shorter than minLength ${schema.minLength}`));
    }
    if (schema.enum && !schema.enum.includes(value)) errors.push(error(path, `value ${JSON.stringify(value)} is not in enum`));
    return;
  }
  if (type === 'integer') {
    if (!Number.isInteger(value)) {
      errors.push(error(path, 'expected integer'));
      return;
    }
    if (schema.enum && !schema.enum.includes(value)) errors.push(error(path, `value ${value} is not in enum`));
    if (schema.minimum !== undefined && value < schema.minimum) errors.push(error(path, `value ${value} < minimum ${schema.minimum}`));
    if (schema.maximum !== undefined && value > schema.maximum) errors.push(error(path, `value ${value} > maximum ${schema.maximum}`));
    return;
  }
  if (type === 'number') {
    if (typeof value !== 'number' || !Number.isFinite(value)) {
      errors.push(error(path, 'expected finite number'));
      return;
    }
    if (schema.minimum !== undefined && value < schema.minimum) errors.push(error(path, `value ${value} < minimum ${schema.minimum}`));
    if (schema.maximum !== undefined && value > schema.maximum) errors.push(error(path, `value ${value} > maximum ${schema.maximum}`));
    return;
  }
  if (type === 'boolean') {
    if (typeof value !== 'boolean') {
      errors.push(error(path, 'expected boolean'));
      return;
    }
    if (schema.enum && !schema.enum.includes(value)) errors.push(error(path, 'value is not in enum'));
    return;
  }
  errors.push(error(path, `unsupported schema type ${JSON.stringify(type)}`));
}

// --- Typed tool argument schemas -------------------------------------------
export const ORDER_LOOKUP_ARGS_SCHEMA = Object.freeze({
  type: 'object',
  properties: {
    orderId: { type: 'string', minLength: 1 },
    userId: { type: 'string', minLength: 1 }
  },
  required: ['orderId', 'userId'],
  additionalProperties: false
});

export const POLICY_LOOKUP_ARGS_SCHEMA = Object.freeze({
  type: 'object',
  properties: {
    orderId: { type: 'string', minLength: 1 }
  },
  required: ['orderId'],
  additionalProperties: false
});

export const REFUND_TOOL_ARGS_SCHEMA = Object.freeze({
  type: 'object',
  properties: {
    orderId: { type: 'string', minLength: 1 },
    amountCents: { type: 'integer', minimum: 1, maximum: 10000000 },
    idempotencyKey: { type: 'string', minLength: 1 }
  },
  required: ['orderId', 'amountCents', 'idempotencyKey'],
  additionalProperties: false
});

// --- Structured model outputs ----------------------------------------------
export const CLASSIFICATION_SCHEMA = Object.freeze({
  type: 'object',
  properties: {
    intent: { type: 'string', enum: ['refund', 'other'] },
    orderId: { type: 'string', minLength: 1 },
    reason: { type: 'string', enum: ['damaged', 'late', 'billing_dispute', 'other'] },
    selfReportedConfidence: { type: 'number', minimum: 0, maximum: 1 }
  },
  required: ['intent', 'orderId', 'reason', 'selfReportedConfidence'],
  additionalProperties: false
});

export const PROPOSAL_SCHEMA = Object.freeze({
  type: 'object',
  properties: {
    recommendation: { type: 'string', enum: ['approve', 'deny', 'escalate'] },
    refundCents: { type: 'integer', minimum: 0, maximum: 10000000 },
    rationale: { type: 'string', minLength: 1 },
    selfReportedConfidence: { type: 'number', minimum: 0, maximum: 1 }
  },
  required: ['recommendation', 'refundCents', 'rationale', 'selfReportedConfidence'],
  additionalProperties: false
});

export const APPROVAL_SCHEMA = Object.freeze({
  type: 'object',
  properties: {
    decision: { type: 'string', enum: ['approve', 'deny'] },
    reviewerId: { type: 'string', minLength: 1 },
    orderId: { type: 'string', minLength: 1 },
    amountCents: { type: 'integer', minimum: 1, maximum: 10000000 },
    policyVersion: { type: 'string', minLength: 1 },
    note: { type: 'string' }
  },
  required: ['decision', 'reviewerId', 'orderId', 'amountCents', 'policyVersion'],
  additionalProperties: false
});
