// Application-side validation: structural (JSON + schema subset) and semantic.
// Constrained decoding only guarantees a syntactically valid object at an
// accepting state (when the decoder is correct); it does NOT validate semantics
// or policy. Every completed output must pass both layers before a commit.

function schemaError(path, message, code = 'E_SCHEMA') {
  return { code, path, message, repairable: true };
}

function validateValue(schema, value, path, errors) {
  const type = schema.type;
  switch (type) {
    case 'object': {
      if (value === null || typeof value !== 'object' || Array.isArray(value)) {
        errors.push(schemaError(path, 'expected object'));
        return;
      }
      const props = schema.properties ?? {};
      const required = schema.required ?? [];
      for (const name of required) {
        if (!(name in value)) errors.push(schemaError(`${path}.${name}`, 'required property is missing'));
      }
      for (const [name, child] of Object.entries(value)) {
        if (!(name in props)) {
          if (schema.additionalProperties === false) {
            errors.push(schemaError(`${path}.${name}`, 'additionalProperties is false; unknown property'));
          }
          continue;
        }
        validateValue(props[name], child, `${path}.${name}`, errors);
      }
      return;
    }
    case 'array': {
      if (!Array.isArray(value)) {
        errors.push(schemaError(path, 'expected array'));
        return;
      }
      const minItems = schema.minItems ?? 0;
      if (value.length < minItems) errors.push(schemaError(path, `array has ${value.length} items; minItems is ${minItems}`));
      if (schema.maxItems !== undefined && value.length > schema.maxItems) {
        errors.push(schemaError(path, `array has ${value.length} items; maxItems is ${schema.maxItems}`));
      }
      value.forEach((item, index) => validateValue(schema.items, item, `${path}[${index}]`, errors));
      return;
    }
    case 'string': {
      if (typeof value !== 'string') {
        errors.push(schemaError(path, 'expected string'));
        return;
      }
      if (schema.enum && !schema.enum.includes(value)) {
        errors.push(schemaError(path, `value ${JSON.stringify(value)} is not in enum`));
      }
      if (schema.pattern) {
        // The compiler restricts patterns to an anchored, bounded subset, so
        // anchoring the RegExp here matches the generated language.
        const re = new RegExp(schema.pattern);
        if (!re.test(value)) errors.push(schemaError(path, `value ${JSON.stringify(value)} does not match pattern ${schema.pattern}`));
      }
      return;
    }
    case 'integer': {
      if (!Number.isInteger(value)) {
        errors.push(schemaError(path, 'expected integer'));
        return;
      }
      if (schema.enum && !schema.enum.includes(value)) {
        errors.push(schemaError(path, `value ${value} is not in enum`));
      }
      if (schema.minimum !== undefined && value < schema.minimum) errors.push(schemaError(path, `value ${value} < minimum ${schema.minimum}`));
      if (schema.maximum !== undefined && value > schema.maximum) errors.push(schemaError(path, `value ${value} > maximum ${schema.maximum}`));
      return;
    }
    case 'boolean': {
      if (typeof value !== 'boolean') {
        errors.push(schemaError(path, 'expected boolean'));
        return;
      }
      if (schema.enum && !schema.enum.includes(value)) errors.push(schemaError(path, 'value is not in enum'));
      return;
    }
    default:
      errors.push(schemaError(path, `unsupported schema type ${JSON.stringify(type)}`));
  }
}

/** Structural validation of a parsed value against the schema subset. */
export function validateStructure(schema, value) {
  const errors = [];
  validateValue(schema, value, '$', errors);
  return errors;
}

// Semantic/application rules for the toy fixtures. These stand in for ID
// existence, entitlements, cross-field consistency and policy checks.
function validateSemantics(schemaId, value, rules) {
  const errors = [];
  const semanticError = (code, path, message) => errors.push({ code, path, message, repairable: true });
  switch (schemaId) {
    case 'range': {
      const limit = rules.range?.approvedMaxAmount ?? 5;
      if (value.approved === true && value.amount > limit) {
        semanticError('E_SEMANTIC_APPROVAL', '$.amount', `approved=true with amount=${value.amount} exceeds approvedMaxAmount=${limit}`);
      }
      break;
    }
    case 'nested': {
      const maxTotal = rules.nested?.maxTotalQty ?? 3;
      const total = value.items.reduce((sum, item) => sum + item.qty, 0);
      if (total > maxTotal) {
        semanticError('E_SEMANTIC_TOTAL_QTY', '$.items', `total quantity ${total} exceeds maxTotalQty=${maxTotal}`);
      }
      break;
    }
    case 'large_enum': {
      const allowed = rules.large_enum?.allowedRegions ?? [];
      if (!allowed.includes(value.region)) {
        semanticError('E_SEMANTIC_REGION', '$.region', `region ${JSON.stringify(value.region)} is not entitled for this tenant`);
      }
      break;
    }
    case 'ticket': {
      const known = rules.ticket?.knownTickets ?? [];
      if (!known.includes(value.ticket)) {
        semanticError('E_SEMANTIC_UNKNOWN_TICKET', '$.ticket', `ticket ${JSON.stringify(value.ticket)} does not exist in the known registry`);
      }
      if (rules.ticket?.requireUrgentForRetry && typeof value.ticket === 'string' && value.ticket.startsWith('retry-') && value.priority !== 'urgent') {
        semanticError('E_SEMANTIC_PRIORITY', '$.priority', 'retry-* tickets require priority="urgent"');
      }
      break;
    }
    default:
      break;
  }
  return errors;
}

/**
 * Validate a raw model output string end to end.
 * @param {{schema:object, schemaId:string, text:string, semanticRules:object}} input
 * @returns {{ok:boolean, value:unknown, errors:Array<{code,path,message,repairable}>}}
 */
export function validateOutput({ schema, schemaId, text, semanticRules = {} }) {
  let value;
  try {
    value = JSON.parse(text);
  } catch (error) {
    return { ok: false, value: undefined, errors: [{ code: 'E_PARSE', path: '$', message: `not valid JSON: ${error.message}`, repairable: true }] };
  }
  const structural = validateStructure(schema, value);
  if (structural.length > 0) return { ok: false, value, errors: structural };
  const semantic = validateSemantics(schemaId, value, semanticRules);
  return { ok: semantic.length === 0, value, errors: semantic };
}
