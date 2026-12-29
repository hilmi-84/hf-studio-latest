export const DOCUMENT_SCHEMA_VERSION = 1;

export const NODE_TYPES = Object.freeze({
  DOCUMENT: 'DOCUMENT',
  PAGE: 'PAGE',
  FRAME: 'FRAME',
  SECTION: 'SECTION',
  GROUP: 'GROUP',
  COMPONENT: 'COMPONENT',
  INSTANCE: 'INSTANCE',
  RECTANGLE: 'RECTANGLE',
  ELLIPSE: 'ELLIPSE',
  LINE: 'LINE',
  TEXT: 'TEXT',
  VECTOR: 'VECTOR',
});

const nodeTypeRegistry = new Map([
  [NODE_TYPES.DOCUMENT, { isContainer: true, isCanvasNode: false }],
  [NODE_TYPES.PAGE, { isContainer: true, isCanvasNode: false }],
  [NODE_TYPES.FRAME, { isContainer: true, isCanvasNode: true }],
  [NODE_TYPES.SECTION, { isContainer: true, isCanvasNode: true }],
  [NODE_TYPES.GROUP, { isContainer: true, isCanvasNode: true }],
  [NODE_TYPES.COMPONENT, { isContainer: true, isCanvasNode: true }],
  [NODE_TYPES.INSTANCE, { isContainer: false, isCanvasNode: true }],
  [NODE_TYPES.RECTANGLE, { isContainer: false, isCanvasNode: true }],
  [NODE_TYPES.ELLIPSE, { isContainer: false, isCanvasNode: true }],
  [NODE_TYPES.LINE, { isContainer: false, isCanvasNode: true }],
  [NODE_TYPES.TEXT, { isContainer: false, isCanvasNode: true }],
  [NODE_TYPES.VECTOR, { isContainer: false, isCanvasNode: true }],
]);

/**
 * Structured error thrown by the HF Fig Document Engine.
 */
export class DocumentEngineError extends Error {
  /**
   * @param {string} code
   * @param {string} message
   * @param {Record<string, unknown>} [details]
   */
  constructor(code, message, details = {}) {
    super(message);
    this.name = 'DocumentEngineError';
    this.code = code;
    this.details = details;
  }
}

/**
 * Register an extensible node type for future editor stages.
 * @param {string} type
 * @param {{ isContainer?: boolean, isCanvasNode?: boolean }} [options]
 */
export function registerNodeType(type, options = {}) {
  if (typeof type !== 'string' || type.trim() === '') {
    throw new DocumentEngineError('INVALID_NODE_TYPE', 'Node type must be a non-empty string.');
  }
  const normalized = type.trim().toUpperCase();
  nodeTypeRegistry.set(normalized, {
    isContainer: Boolean(options.isContainer),
    isCanvasNode: options.isCanvasNode !== false,
  });
  return normalized;
}

/**
 * @param {string} type
 * @returns {boolean}
 */
export function isValidNodeType(type) {
  return typeof type === 'string' && nodeTypeRegistry.has(type);
}

/**
 * @param {string} type
 * @returns {boolean}
 */
export function isContainerNodeType(type) {
  return Boolean(nodeTypeRegistry.get(type)?.isContainer);
}

/**
 * @returns {string[]}
 */
export function getRegisteredNodeTypes() {
  return Array.from(nodeTypeRegistry.keys());
}

let fallbackIdCounter = 0;

/**
 * Generate a unique identifier using Web Crypto when available, with a safe monotonic fallback.
 * @param {string} prefix
 * @returns {string}
 */
export function generateId(prefix = 'id') {
  if (typeof globalThis.crypto?.randomUUID === 'function') {
    return `${prefix}-${globalThis.crypto.randomUUID()}`;
  }
  fallbackIdCounter += 1;
  return `${prefix}-${Date.now().toString(36)}-${fallbackIdCounter.toString(36)}`;
}

/**
 * Create a defensive deep clone of plain JSON/engine values.
 * @template T
 * @param {T} value
 * @returns {T}
 */
export function cloneValue(value) {
  if (typeof globalThis.structuredClone === 'function') {
    return globalThis.structuredClone(value);
  }
  return JSON.parse(JSON.stringify(value));
}
