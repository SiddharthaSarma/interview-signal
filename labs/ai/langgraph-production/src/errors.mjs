// Error types used across the AP-20 lab. Plain Error subclasses with stable
// `code` fields so tests and logs can distinguish failure classes.

export class GraphInterrupt extends Error {
  constructor(payload, options = {}) {
    super('GraphInterrupt');
    this.name = 'GraphInterrupt';
    this.code = 'GRAPH_INTERRUPT';
    this.payload = payload;
    this.interruptOptions = options;
    this.isInterrupt = true;
  }
}

export class CommandResumeError extends Error {
  constructor(code, message) {
    super(`${code}: ${message}`);
    this.name = 'CommandResumeError';
    this.code = code;
  }
}

export class SimulatedCrashError extends Error {
  constructor(point) {
    super(`SimulatedCrashError: ${point}`);
    this.name = 'SimulatedCrashError';
    this.code = 'SIMULATED_CRASH';
    this.point = point;
  }
}

export class ToolError extends Error {
  constructor(code, message, details = {}) {
    super(`${code}: ${message}`);
    this.name = 'ToolError';
    this.code = code;
    this.details = details;
  }
}

export class AuthorizationError extends Error {
  constructor(code, message, details = {}) {
    super(`${code}: ${message}`);
    this.name = 'AuthorizationError';
    this.code = code;
    this.details = details;
  }
}

export class ModelCancelledError extends Error {
  constructor(message = 'model stream aborted') {
    super(`E_MODEL_CANCELLED: ${message}`);
    this.name = 'ModelCancelledError';
    this.code = 'E_MODEL_CANCELLED';
  }
}

export class ModelScriptError extends Error {
  constructor(code, message) {
    super(`${code}: ${message}`);
    this.name = 'ModelScriptError';
    this.code = code;
  }
}
