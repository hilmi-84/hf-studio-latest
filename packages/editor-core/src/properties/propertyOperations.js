import {
  MIN_NODE_SIZE,
  normalizeAngle,
  rotatePointAround,
  roundCoord,
} from '../selection/transformMath.js';
import { MIN_LINE_LENGTH, isLineNode } from '../selection/endpointOperation.js';
import { collectTransformTargetIds } from '../selection/selectionOperations.js';
import { isEffectivelyLocked } from '../layers/layerOperations.js';
import {
  MAX_FONT_SIZE,
  MAX_LETTER_SPACING,
  MAX_LINE_HEIGHT,
  MAX_PARAGRAPH_SPACING,
  MIN_FONT_SIZE,
  MIN_LETTER_SPACING,
  MIN_LINE_HEIGHT,
  MIN_PARAGRAPH_SPACING,
  computeAutoResizedSize,
  getNodeTextData,
  normalizeAutoResize,
  normalizeFontFamily,
  normalizeFontSize,
  normalizeFontStyle,
  normalizeFontWeight,
  normalizeLetterSpacing,
  normalizeLineHeight,
  normalizeParagraphSpacing,
  normalizeTextAlign,
  normalizeTextData,
  normalizeTextDecoration,
  normalizeTextTransform,
  normalizeVerticalAlign,
} from '../../../text-engine/src/index.js';
import { scaleVectorPathToSize } from '../../../graphics-engine/src/index.js';

export const DEFAULT_FILL_COLOR = '#0D99FF';
export const DEFAULT_STROKE_COLOR = '#38B6FF';
export const DEFAULT_STROKE_WIDTH = 1;
export const MIXED_VALUE = 'Mixed';

const CORNER_RADIUS_TYPES = new Set(['RECTANGLE', 'FRAME', 'SECTION', 'COMPONENT', 'INSTANCE']);
const FILL_TYPES = new Set(['RECTANGLE', 'ELLIPSE', 'FRAME', 'SECTION', 'COMPONENT', 'INSTANCE', 'TEXT', 'VECTOR']);
const STROKE_TYPES = new Set(['RECTANGLE', 'ELLIPSE', 'FRAME', 'SECTION', 'COMPONENT', 'INSTANCE', 'LINE', 'VECTOR']);
const CLIP_CONTENT_TYPES = new Set(['FRAME', 'COMPONENT', 'INSTANCE']);
const TEXT_TYPES = new Set(['TEXT']);
const TEXT_PROPS = new Set([
  'fontFamily',
  'fontSize',
  'fontWeight',
  'fontStyle',
  'textAlign',
  'verticalAlign',
  'lineHeight',
  'letterSpacing',
  'paragraphSpacing',
  'textDecoration',
  'textTransform',
  'autoResize',
]);

export const PROPERTY_KEYS = Object.freeze([
  'x',
  'y',
  'w',
  'h',
  'rotation',
  'opacity',
  'fillColor',
  'fillOpacity',
  'strokeColor',
  'strokeWidth',
  'strokeVisible',
  'cornerRadius',
  'clipContent',
  'fontFamily',
  'fontSize',
  'fontWeight',
  'fontStyle',
  'textAlign',
  'verticalAlign',
  'lineHeight',
  'letterSpacing',
  'paragraphSpacing',
  'textDecoration',
  'textTransform',
  'autoResize',
]);

export const PROPERTY_LABELS = Object.freeze({
  x: 'X position',
  y: 'Y position',
  w: 'Width',
  h: 'Height',
  rotation: 'Rotation',
  opacity: 'Opacity',
  fillColor: 'Fill color',
  fillOpacity: 'Fill opacity',
  strokeColor: 'Stroke color',
  strokeWidth: 'Stroke width',
  strokeVisible: 'Stroke visibility',
  cornerRadius: 'Corner radius',
  clipContent: 'Clip content',
  fontFamily: 'Font family',
  fontSize: 'Font size',
  fontWeight: 'Font weight',
  fontStyle: 'Font style',
  textAlign: 'Text alignment',
  verticalAlign: 'Vertical alignment',
  lineHeight: 'Line height',
  letterSpacing: 'Letter spacing',
  paragraphSpacing: 'Paragraph spacing',
  textDecoration: 'Text decoration',
  textTransform: 'Text transform',
  autoResize: 'Text auto resize',
});

function cloneJson(value) {
  if (value === undefined) return undefined;
  return JSON.parse(JSON.stringify(value));
}

/**
 * Normalize a 3- or 6-digit hex color string to uppercase `#RRGGBB`.
 * @param {unknown} raw
 * @returns {string | null}
 */
export function normalizeHexColor(raw) {
  if (typeof raw !== 'string') return null;
  const cleaned = raw.trim().replace(/^#/, '');
  if (/^[0-9a-fA-F]{3}$/.test(cleaned)) {
    const expanded = cleaned
      .split('')
      .map((ch) => ch + ch)
      .join('');
    return `#${expanded.toUpperCase()}`;
  }
  if (/^[0-9a-fA-F]{6}$/.test(cleaned)) {
    return `#${cleaned.toUpperCase()}`;
  }
  return null;
}

/**
 * Parse a numeric user input string strictly. Rejects empty strings, partial tokens,
 * NaN, and Infinity. Accepts positive, negative, decimal numbers (with optional trailing `°` or `%`).
 * @param {unknown} raw
 * @returns {number | null}
 */
export function parseFiniteInput(raw) {
  if (typeof raw === 'number') {
    return Number.isFinite(raw) ? raw : null;
  }
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim().replace(/[°%]+$/, '').trim();
  if (trimmed === '') return null;
  if (!/^[+-]?(?:\d+\.?\d*|\.\d+)$/.test(trimmed)) return null;
  const parsed = Number(trimmed);
  return Number.isFinite(parsed) ? parsed : null;
}

/**
 * Format a numeric property value cleanly (rounds to 2 decimal places, eliminates `-0`).
 * @param {number | null | undefined} value
 * @returns {string}
 */
export function formatPropertyNumber(value) {
  if (value === null || value === undefined || typeof value !== 'number' || !Number.isFinite(value)) {
    return '';
  }
  const rounded = roundCoord(value, 2);
  return String(Object.is(rounded, -0) ? 0 : rounded);
}

/**
 * Check whether a given node type supports a specific Inspector property.
 * @param {Record<string, any> | null | undefined} node
 * @param {string} prop
 * @returns {boolean}
 */
export function supportsProperty(node, prop) {
  if (!node || typeof node.type !== 'string') return false;
  switch (prop) {
    case 'x':
    case 'y':
    case 'w':
    case 'h':
    case 'rotation':
    case 'opacity':
      return true;
    case 'cornerRadius':
      return CORNER_RADIUS_TYPES.has(node.type);
    case 'clipContent':
      return CLIP_CONTENT_TYPES.has(node.type);
    case 'fillColor':
    case 'fillOpacity':
      return FILL_TYPES.has(node.type);
    case 'strokeColor':
    case 'strokeWidth':
    case 'strokeVisible':
      return STROKE_TYPES.has(node.type);
    default:
      return TEXT_PROPS.has(prop) && TEXT_TYPES.has(node.type);
  }
}

/**
 * Return the primary solid fill object on a node (visible preferred, else first solid).
 * @param {Record<string, any>} node
 */
export function getPrimarySolidFill(node) {
  if (!node || !Array.isArray(node.fills)) return null;
  return (
    node.fills.find((f) => f && f.visible !== false && typeof f.color === 'string') ||
    node.fills.find((f) => f && typeof f.color === 'string') ||
    null
  );
}

/**
 * Return the primary stroke object on a node (first stroke object even if hidden so user can re-enable).
 * @param {Record<string, any>} node
 */
export function getPrimaryStroke(node) {
  if (!node || !Array.isArray(node.strokes)) return null;
  return node.strokes.find((s) => s && typeof s.color === 'string') || null;
}

/**
 * Read a single normalized property value from a node.
 * @param {Record<string, any>} node
 * @param {string} prop
 */
export function getNodeProperty(node, prop) {
  if (!node || !supportsProperty(node, prop)) return undefined;
  switch (prop) {
    case 'x':
      return roundCoord(Number(node.position?.x ?? 0), 2);
    case 'y':
      return roundCoord(Number(node.position?.y ?? 0), 2);
    case 'w':
      return roundCoord(Number(node.size?.width ?? 0), 2);
    case 'h':
      return roundCoord(Number(node.size?.height ?? 0), 2);
    case 'rotation':
      return normalizeAngle(Number(node.rotation ?? 0));
    case 'opacity': {
      const raw = Number(node.opacity ?? 1);
      const clamped = Number.isFinite(raw) ? Math.max(0, Math.min(1, raw)) : 1;
      return roundCoord(clamped * 100, 2);
    }
    case 'fillColor': {
      const fill = getPrimarySolidFill(node);
      if (!fill || fill.visible === false) return 'None';
      return normalizeHexColor(fill.color) || fill.color.toUpperCase();
    }
    case 'fillOpacity': {
      const fill = getPrimarySolidFill(node);
      if (!fill || fill.visible === false) return 0;
      const raw = Number(fill.opacity ?? 1);
      const clamped = Number.isFinite(raw) ? Math.max(0, Math.min(1, raw)) : 1;
      return roundCoord(clamped * 100, 2);
    }
    case 'strokeColor': {
      const stroke = getPrimaryStroke(node);
      if (!stroke) return 'None';
      return normalizeHexColor(stroke.color) || stroke.color.toUpperCase();
    }
    case 'strokeWidth': {
      const stroke = getPrimaryStroke(node);
      if (!stroke) return 0;
      const w = Number(stroke.width ?? DEFAULT_STROKE_WIDTH);
      return Number.isFinite(w) && w >= 0 ? roundCoord(w, 2) : 0;
    }
    case 'strokeVisible': {
      const stroke = getPrimaryStroke(node);
      return Boolean(stroke && stroke.visible !== false);
    }
    case 'cornerRadius': {
      const raw = Number(node.metadata?.cornerRadius ?? 0);
      return Number.isFinite(raw) && raw >= 0 ? roundCoord(raw, 2) : 0;
    }
    case 'clipContent':
      return Boolean(node.metadata?.clipContent);
    default: {
      if (TEXT_PROPS.has(prop) && node.type === 'TEXT') {
        const textData = getNodeTextData(node);
        return textData[prop];
      }
      return undefined;
    }
  }
}

/**
 * Determine whether a node is effectively locked (either directly or via an ancestor container).
 * Works safely with or without a `documentEngine`.
 */
export function isNodePropertyLocked(documentEngine, node) {
  if (!node) return true;
  if (node.locked) return true;
  if (documentEngine && typeof isEffectivelyLocked === 'function') {
    return isEffectivelyLocked(documentEngine, node.id);
  }
  return false;
}

/**
 * Resolve shared Inspector state across 0, 1, or N selected nodes for a single property.
 *
 * @param {Array<Record<string, any>>} nodes
 * @param {string} prop
 * @param {Record<string, any> | null} [documentEngine=null]
 */
export function getSharedPropertyState(nodes, prop, documentEngine = null) {
  const list = Array.isArray(nodes) ? nodes.filter(Boolean) : [];
  if (list.length === 0) {
    return {
      prop,
      supported: false,
      allSupported: false,
      someSupported: false,
      editable: false,
      mixed: false,
      value: null,
      compatibleNodes: [],
      editableNodes: [],
      lockedOnly: false,
    };
  }

  const compatibleNodes = list.filter((node) => supportsProperty(node, prop));
  const someSupported = compatibleNodes.length > 0;
  const allSupported = compatibleNodes.length === list.length;
  const editableNodes = compatibleNodes.filter((node) => !isNodePropertyLocked(documentEngine, node));
  const lockedOnly = someSupported && editableNodes.length === 0;

  if (!someSupported) {
    return {
      prop,
      supported: false,
      allSupported: false,
      someSupported: false,
      editable: false,
      mixed: false,
      value: null,
      compatibleNodes,
      editableNodes,
      lockedOnly: false,
    };
  }

  const resolveForRead = (n) => {
    if (n?.type === 'INSTANCE' && typeof documentEngine?.resolveInstanceTree === 'function') {
      const resolved = documentEngine.resolveInstanceTree(n);
      if (resolved?.node) return resolved.node;
    }
    return n;
  };

  const first = getNodeProperty(resolveForRead(compatibleNodes[0]), prop);
  let mixed = false;
  for (let i = 1; i < compatibleNodes.length; i += 1) {
    if (getNodeProperty(resolveForRead(compatibleNodes[i]), prop) !== first) {
      mixed = true;
      break;
    }
  }

  return {
    prop,
    supported: true,
    allSupported,
    someSupported,
    editable: editableNodes.length > 0,
    mixed,
    value: mixed ? MIXED_VALUE : first,
    compatibleNodes,
    editableNodes,
    lockedOnly,
  };
}

/**
 * Batch-resolve shared Inspector states for multiple properties in a single pass.
 * Resolves INSTANCE trees (preferring read-only cache) and effective lock status once per node
 * instead of repeating those lookups for every property binding.
 *
 * @param {Array<Record<string, any>>} nodes
 * @param {Array<string>} props
 * @param {Record<string, any> | null} [documentEngine=null]
 * @returns {Record<string, Record<string, any>>}
 */
export function getSharedPropertyStates(nodes, props, documentEngine = null) {
  const list = Array.isArray(nodes) ? nodes.filter(Boolean) : [];
  const propList = Array.isArray(props) ? props : [];
  const out = {};

  if (list.length === 0) {
    for (const prop of propList) {
      out[prop] = {
        prop,
        supported: false,
        allSupported: false,
        someSupported: false,
        editable: false,
        mixed: false,
        value: null,
        compatibleNodes: [],
        editableNodes: [],
        lockedOnly: false,
      };
    }
    return out;
  }

  // Resolve lock status & INSTANCE read views once per selected node.
  const lockedFlags = new Array(list.length);
  const resolvedNodes = new Array(list.length);
  for (let i = 0; i < list.length; i += 1) {
    const n = list[i];
    lockedFlags[i] = isNodePropertyLocked(documentEngine, n);
    if (n?.type === 'INSTANCE') {
      if (typeof documentEngine?.resolveInstanceTreeReadonly === 'function') {
        const resolved = documentEngine.resolveInstanceTreeReadonly(n);
        resolvedNodes[i] = resolved?.node || n;
      } else if (typeof documentEngine?.resolveInstanceTree === 'function') {
        const resolved = documentEngine.resolveInstanceTree(n);
        resolvedNodes[i] = resolved?.node || n;
      } else {
        resolvedNodes[i] = n;
      }
    } else {
      resolvedNodes[i] = n;
    }
  }

  for (const prop of propList) {
    const compatibleNodes = [];
    const editableNodes = [];
    let firstValue;
    let hasFirst = false;
    let mixed = false;

    for (let i = 0; i < list.length; i += 1) {
      const node = list[i];
      if (!supportsProperty(node, prop)) continue;
      compatibleNodes.push(node);
      if (!lockedFlags[i]) {
        editableNodes.push(node);
      }
      if (!mixed) {
        const val = getNodeProperty(resolvedNodes[i], prop);
        if (!hasFirst) {
          firstValue = val;
          hasFirst = true;
        } else if (val !== firstValue) {
          mixed = true;
        }
      }
    }

    if (compatibleNodes.length === 0) {
      out[prop] = {
        prop,
        supported: false,
        allSupported: false,
        someSupported: false,
        editable: false,
        mixed: false,
        value: null,
        compatibleNodes,
        editableNodes,
        lockedOnly: false,
      };
      continue;
    }

    out[prop] = {
      prop,
      supported: true,
      allSupported: compatibleNodes.length === list.length,
      someSupported: true,
      editable: editableNodes.length > 0,
      mixed,
      value: mixed ? MIXED_VALUE : firstValue,
      compatibleNodes,
      editableNodes,
      lockedOnly: editableNodes.length === 0,
    };
  }

  return out;
}

/**
 * Clamp and validate a numeric value for a given property and target node.
 *
 * @param {string} prop
 * @param {number} value
 * @param {Record<string, any>} [node]
 * @returns {number}
 */
export function clampPropertyValue(prop, value, node) {
  if (!Number.isFinite(value)) return 0;
  switch (prop) {
    case 'x':
    case 'y':
      return roundCoord(value, 2);
    case 'w':
    case 'h': {
      const nonNeg = Math.max(0, value);
      if (node && isLineNode(node)) {
        const otherDim = prop === 'w'
          ? Math.max(0, Number(node.size?.height ?? 0))
          : Math.max(0, Number(node.size?.width ?? 0));
        if (Math.hypot(nonNeg, otherDim) < MIN_LINE_LENGTH) {
          return roundCoord(Math.max(nonNeg, MIN_LINE_LENGTH), 2);
        }
        return roundCoord(nonNeg, 2);
      }
      return roundCoord(Math.max(MIN_NODE_SIZE, nonNeg), 2);
    }
    case 'rotation':
      return normalizeAngle(value);
    case 'opacity':
    case 'fillOpacity':
      return roundCoord(Math.max(0, Math.min(100, value)), 2);
    case 'strokeWidth':
    case 'cornerRadius':
      return roundCoord(Math.max(0, value), 2);
    case 'fontSize':
      return normalizeFontSize(value);
    case 'fontWeight':
      return normalizeFontWeight(value);
    case 'lineHeight':
      return normalizeLineHeight(value);
    case 'letterSpacing':
      return normalizeLetterSpacing(value);
    case 'paragraphSpacing':
      return normalizeParagraphSpacing(value);
    default:
      return value;
  }
}

/**
 * Recompute `metadata.points` on a LINE/Arrow node from `metadata.normalizedPoints` (or current
 * line endpoints) after its bounding box size `(width, height)` changes. Preserves endpoint
 * identity (`start` -> `end`) and arrowhead orientation strictly.
 */
function syncLineMetadataForSize(baseMetadata, prevSize, nextSize) {
  const metadata = cloneJson(baseMetadata || {});
  const nextW = Math.max(0, Number(nextSize.width ?? 0));
  const nextH = Math.max(0, Number(nextSize.height ?? 0));

  if (Array.isArray(metadata.normalizedPoints) && metadata.normalizedPoints.length >= 2) {
    metadata.points = metadata.normalizedPoints.map((pt) => ({
      x: roundCoord(Number(pt?.x ?? 0) * nextW, 2),
      y: roundCoord(Number(pt?.y ?? 0) * nextH, 2),
    }));
    return metadata;
  }

  if (Array.isArray(metadata.points) && metadata.points.length >= 2) {
    const prevW = Number(prevSize?.width ?? 0);
    const prevH = Number(prevSize?.height ?? 0);
    const normalizedPoints = metadata.points.map((pt) => ({
      x: prevW > 0 ? roundCoord(Number(pt?.x ?? 0) / prevW, 4) : 0,
      y: prevH > 0 ? roundCoord(Number(pt?.y ?? 0) / prevH, 4) : 0,
    }));
    metadata.normalizedPoints = normalizedPoints;
    metadata.points = normalizedPoints.map((pt) => ({
      x: roundCoord(pt.x * nextW, 2),
      y: roundCoord(pt.y * nextH, 2),
    }));
    return metadata;
  }

  return metadata;
}

/**
 * Capture a reversible snapshot of target nodes AND all unique unlocked descendants
 * (needed when translating X/Y of FRAME, SECTION, or GROUP containers).
 * Snapshot shape is designed to be cleanly reusable by Stage 10 Undo/Redo.
 *
 * @param {Record<string, any>} documentEngine
 * @param {Array<Record<string, any>>} targetNodes
 */
export function capturePropertySnapshot(documentEngine, targetNodes) {
  const nodes = Array.isArray(targetNodes) ? targetNodes.filter(Boolean) : [];
  const primaryIds = nodes.map((n) => n.id);
  const transformIds = documentEngine
    ? collectTransformTargetIds(documentEngine, primaryIds)
    : primaryIds;

  const entries = new Map();
  const addEntry = (node) => {
    if (!node || entries.has(node.id)) return;
    entries.set(node.id, {
      id: node.id,
      type: node.type,
      name: node.name,
      position: { x: Number(node.position?.x ?? 0), y: Number(node.position?.y ?? 0) },
      size: { width: Number(node.size?.width ?? 0), height: Number(node.size?.height ?? 0) },
      rotation: Number(node.rotation ?? 0),
      opacity: Number(node.opacity ?? 1),
      fills: cloneJson(Array.isArray(node.fills) ? node.fills : []),
      strokes: cloneJson(Array.isArray(node.strokes) ? node.strokes : []),
      text: node.text !== undefined ? cloneJson(node.text) : undefined,
      vectorPath: node.vectorPath !== undefined ? cloneJson(node.vectorPath) : undefined,
      overrides: node.overrides !== undefined ? cloneJson(node.overrides) : undefined,
      metadata: cloneJson(node.metadata || {}),
    });
  };

  for (const node of nodes) addEntry(node);
  if (documentEngine) {
    for (const id of transformIds) {
      const desc = documentEngine.getNode(id);
      if (desc) addEntry(desc);
    }
  }

  return {
    primaryIds,
    transformIds,
    entries,
    createdAt: Date.now(),
  };
}

/**
 * Restore all nodes in a snapshot back to their exact pre-edit state.
 * @param {Record<string, any>} documentEngine
 * @param {ReturnType<typeof capturePropertySnapshot> | null} snapshot
 * @returns {{ restoredIds: string[] }}
 */
export function restorePropertySnapshot(documentEngine, snapshot) {
  if (!documentEngine || !snapshot || !(snapshot.entries instanceof Map)) {
    return { restoredIds: [] };
  }

  const restoredIds = [];
  for (const [id, entry] of snapshot.entries.entries()) {
    if (!documentEngine.getNode(id)) continue;
    const patch = {
      name: entry.name,
      position: { x: entry.position.x, y: entry.position.y },
      size: { width: entry.size.width, height: entry.size.height },
      rotation: entry.rotation,
      opacity: entry.opacity,
      fills: cloneJson(entry.fills),
      strokes: cloneJson(entry.strokes),
      metadata: cloneJson(entry.metadata),
    };
    if (entry.text !== undefined) {
      patch.text = cloneJson(entry.text);
    }
    if (entry.vectorPath !== undefined) {
      patch.vectorPath = cloneJson(entry.vectorPath);
    }
    if (entry.overrides !== undefined) {
      patch.overrides = cloneJson(entry.overrides);
    }
    documentEngine.updateNode(id, patch);
    restoredIds.push(id);
  }
  return { restoredIds };
}

/**
 * Compute updated value for a horizontal numeric scrub drag gesture.
 * All numeric properties scrub strictly along the X axis:
 * moving right (`+deltaPx`/`+deltaX`) increases value, left (`-deltaPx`/`-deltaX`) decreases value.
 * Vertical movement is ignored by design.
 */
export function computeScrubbedValue({
  startValue,
  deltaPx,
  deltaX,
  sensitivity = 1,
  shiftKey = false,
  shiftMultiplier = 5,
  prop = 'w',
  node = null,
}) {
  const base = Number.isFinite(startValue) ? startValue : 0;
  const rawDelta = deltaPx !== undefined ? deltaPx : deltaX;
  const delta = Number.isFinite(rawDelta) ? rawDelta : 0;
  const stepFactor = (Number.isFinite(sensitivity) && sensitivity > 0 ? sensitivity : 1)
    * (shiftKey ? shiftMultiplier : 1);
  return clampPropertyValue(prop, base + delta * stepFactor, node);
}

/**
 * Apply a property update to one or more target nodes using the Document Engine.
 * - Strictly respects node compatibility (`supportsProperty`) and effective lock state.
 * - Translating `x` or `y` on containers (`FRAME`, `SECTION`, `GROUP`) also translates unique
 *   unlocked descendants once via `collectTransformTargetIds` (preserving absolute coords!).
 * - Rotating `rotation` on containers (`FRAME`, `SECTION`, `GROUP`) orbits unique unlocked
 *   descendants rigidly around the container's center pivot (matching Canvas `rotateOperation.js`).
 * - Resizing `w` or `h` on `LINE`/`Arrow` keeps `metadata.normalizedPoints` & `metadata.points`
 *   synchronized and preserves endpoint identity and arrowhead direction.
 * - Optional `snapshot` ensures scrub drags and live edits compute exact deltas without drift.
 *
 * @param {Record<string, any>} documentEngine
 * @param {Array<Record<string, any>>} targetNodes
 * @param {string} prop
 * @param {unknown} rawValue
 * @param {{ snapshot?: ReturnType<typeof capturePropertySnapshot> | null, lockAspectRatio?: boolean }} [options={}]
 */
export function applyPropertyUpdate(documentEngine, targetNodes, prop, rawValue, options = {}) {
  const emptyResult = {
    prop,
    applied: false,
    updatedIds: [],
    skippedIds: [],
    reason: null,
  };
  if (!documentEngine || !Array.isArray(targetNodes) || targetNodes.length === 0) {
    return { ...emptyResult, reason: 'no-targets' };
  }

  const snapshot = options.snapshot || null;
  const lockAspectRatio = Boolean(options.lockAspectRatio);
  const updatedSet = new Set();
  const skippedIds = [];

  // Parse/validate rawValue once for shared types
  let parsedNumber = null;
  let parsedColor = null;
  let parsedBool = null;
  let parsedTextEnum = null;

  const NUMERIC_PROPS = new Set([
    'x',
    'y',
    'w',
    'h',
    'rotation',
    'opacity',
    'fillOpacity',
    'strokeWidth',
    'cornerRadius',
    'fontSize',
    'fontWeight',
    'lineHeight',
    'letterSpacing',
    'paragraphSpacing',
  ]);
  const TEXT_ENUM_PROPS = new Set([
    'fontFamily',
    'fontStyle',
    'textAlign',
    'verticalAlign',
    'textDecoration',
    'textTransform',
    'autoResize',
  ]);

  if (NUMERIC_PROPS.has(prop)) {
    parsedNumber = parseFiniteInput(rawValue);
    if (parsedNumber === null) {
      return { ...emptyResult, reason: 'invalid-number' };
    }
  } else if (prop === 'fillColor' || prop === 'strokeColor') {
    parsedColor = normalizeHexColor(rawValue);
    if (!parsedColor) {
      return { ...emptyResult, reason: 'invalid-color' };
    }
  } else if (prop === 'strokeVisible' || prop === 'clipContent') {
    if (typeof rawValue !== 'boolean') {
      return { ...emptyResult, reason: 'invalid-boolean' };
    }
    parsedBool = rawValue;
  } else if (TEXT_ENUM_PROPS.has(prop)) {
    if (typeof rawValue !== 'string' || !rawValue.trim()) {
      return { ...emptyResult, reason: 'invalid-value' };
    }
    parsedTextEnum = rawValue.trim();
  } else {
    return { ...emptyResult, reason: 'unknown-property' };
  }

  // Handle X / Y translations with container descendant propagation (zero double-move!)
  if (prop === 'x' || prop === 'y') {
    const movedIds = new Set();
    const axis = prop;
    const nextCoord = roundCoord(parsedNumber, 2);

    // Filter editable targets first
    const editableTargets = [];
    for (const node of targetNodes) {
      const liveNode = documentEngine.getNode(node?.id);
      if (!liveNode || !supportsProperty(liveNode, prop) || isNodePropertyLocked(documentEngine, liveNode)) {
        if (node?.id) skippedIds.push(node.id);
        continue;
      }
      editableTargets.push(liveNode);
    }

    if (editableTargets.length === 0) {
      return { ...emptyResult, skippedIds, reason: 'no-editable-targets' };
    }

    for (const node of editableTargets) {
      const snapEntry = snapshot?.entries?.get(node.id) || null;
      const basePos = snapEntry ? snapEntry.position : node.position;
      const delta = nextCoord - Number(basePos[axis] ?? 0);

      // Move this node + its unique unlocked descendants (without double-moving nested selections)
      const branchIds = collectTransformTargetIds(documentEngine, [node.id]);
      for (const targetId of branchIds) {
        if (movedIds.has(targetId)) continue;
        const targetNode = documentEngine.getNode(targetId);
        if (!targetNode || isNodePropertyLocked(documentEngine, targetNode)) continue;

        const targetBase = snapshot?.entries?.get(targetId)?.position || targetNode.position;
        const nextPosition = {
          x: axis === 'x' ? roundCoord(Number(targetBase.x) + delta, 2) : Number(targetNode.position.x),
          y: axis === 'y' ? roundCoord(Number(targetBase.y) + delta, 2) : Number(targetNode.position.y),
        };

        documentEngine.updateNode(targetId, { position: nextPosition });
        movedIds.add(targetId);
        updatedSet.add(targetId);
      }
    }

    return {
      prop,
      applied: updatedSet.size > 0,
      updatedIds: [...updatedSet],
      skippedIds,
      reason: null,
    };
  }

  // Handle rotation with rigid container descendant orbiting around parent center pivot
  // (matches Canvas `rotateOperation.js` & DEC-008/DEC-011 absolute document coordinate model).
  if (prop === 'rotation') {
    const rotatedIds = new Set();
    const nextRotation = clampPropertyValue('rotation', parsedNumber, null);

    const editableTargets = [];
    for (const node of targetNodes) {
      const liveNode = documentEngine.getNode(node?.id);
      if (!liveNode || !supportsProperty(liveNode, prop) || isNodePropertyLocked(documentEngine, liveNode)) {
        if (node?.id) skippedIds.push(node.id);
        continue;
      }
      editableTargets.push(liveNode);
    }

    if (editableTargets.length === 0) {
      return { ...emptyResult, skippedIds, reason: 'no-editable-targets' };
    }

    // Deduplicate order-independently so selecting both a container and its child never double-rotates.
    const editableIdSet = new Set(editableTargets.map((n) => n.id));
    const rootEditableTargets = editableTargets.filter((node) => {
      let cur = node;
      while (cur && cur.parentId) {
        if (editableIdSet.has(cur.parentId)) return false;
        cur = documentEngine.getNode(cur.parentId);
      }
      return true;
    });

    for (const node of rootEditableTargets) {
      const snapEntry = snapshot?.entries?.get(node.id) || null;
      const basePos = snapEntry ? snapEntry.position : node.position;
      const baseSize = snapEntry ? snapEntry.size : node.size;
      const baseRotation = Number(snapEntry ? snapEntry.rotation : node.rotation ?? 0);
      const deltaDeg = nextRotation - baseRotation;
      const pivot = {
        x: Number(basePos.x ?? 0) + Number(baseSize.width ?? 0) / 2,
        y: Number(basePos.y ?? 0) + Number(baseSize.height ?? 0) / 2,
      };

      const branchIds = collectTransformTargetIds(documentEngine, [node.id]);
      for (const targetId of branchIds) {
        if (rotatedIds.has(targetId)) continue;
        const targetNode = documentEngine.getNode(targetId);
        if (!targetNode || isNodePropertyLocked(documentEngine, targetNode)) continue;

        if (targetId === node.id) {
          const nextRot = normalizeAngle(baseRotation + deltaDeg);
          const rotPatch = { rotation: nextRot };
          if (targetNode.type === 'INSTANCE') {
            const prevOv = targetNode.overrides && typeof targetNode.overrides === 'object'
              ? cloneJson(targetNode.overrides)
              : { root: {}, nodes: {} };
            prevOv.root = { ...(prevOv.root || {}), rotation: nextRot };
            rotPatch.overrides = prevOv;
          }
          documentEngine.updateNode(targetId, rotPatch);
          rotatedIds.add(targetId);
          updatedSet.add(targetId);
          continue;
        }

        const targetSnap = snapshot?.entries?.get(targetId) || null;
        const targetBasePos = targetSnap ? targetSnap.position : targetNode.position;
        const targetBaseSize = targetSnap ? targetSnap.size : targetNode.size;
        const targetBaseRot = Number(targetSnap ? targetSnap.rotation : targetNode.rotation ?? 0);

        const targetCenter = {
          x: Number(targetBasePos.x ?? 0) + Number(targetBaseSize.width ?? 0) / 2,
          y: Number(targetBasePos.y ?? 0) + Number(targetBaseSize.height ?? 0) / 2,
        };
        const nextCenter = rotatePointAround(targetCenter, pivot, deltaDeg);
        const nextPosition = {
          x: roundCoord(nextCenter.x - Number(targetBaseSize.width ?? 0) / 2, 2),
          y: roundCoord(nextCenter.y - Number(targetBaseSize.height ?? 0) / 2, 2),
        };

        documentEngine.updateNode(targetId, {
          position: nextPosition,
          rotation: normalizeAngle(targetBaseRot + deltaDeg),
        });
        rotatedIds.add(targetId);
        updatedSet.add(targetId);
      }
    }

    return {
      prop,
      applied: updatedSet.size > 0,
      updatedIds: [...updatedSet],
      skippedIds,
      reason: null,
    };
  }

  for (const node of targetNodes) {
    const liveNode = documentEngine.getNode(node?.id);
    if (!liveNode || !supportsProperty(liveNode, prop) || isNodePropertyLocked(documentEngine, liveNode)) {
      if (node?.id) skippedIds.push(node.id);
      continue;
    }

    const snapEntry = snapshot?.entries?.get(liveNode.id) || null;
    const isInst = liveNode.type === 'INSTANCE';
    const resolvedInst = isInst && typeof documentEngine.resolveInstanceTree === 'function'
      ? documentEngine.resolveInstanceTree(liveNode)?.node || liveNode
      : liveNode;

    const commitNodePatch = (patchObj) => {
      if (!isInst) {
        documentEngine.updateNode(liveNode.id, patchObj);
        return;
      }
      const prevOverrides = liveNode.overrides && typeof liveNode.overrides === 'object'
        ? cloneJson(liveNode.overrides)
        : { root: {}, nodes: {} };
      const nextRoot = { ...(prevOverrides.root || {}) };
      const topPatch = {};
      for (const [k, v] of Object.entries(patchObj)) {
        if (k === 'metadata' && v && typeof v === 'object') {
          nextRoot.metadata = { ...(nextRoot.metadata || {}), ...cloneJson(v) };
        } else {
          nextRoot[k] = cloneJson(v);
        }
        // Keep size synced on the raw instance record for fast hit/selection bounds fallback
        if (k === 'size' || k === 'rotation' || k === 'visible' || k === 'opacity' || k === 'name') {
          topPatch[k] = cloneJson(v);
        }
      }
      topPatch.overrides = { root: nextRoot, nodes: prevOverrides.nodes || {} };
      documentEngine.updateNode(liveNode.id, topPatch);
    };

    if (prop === 'w' || prop === 'h') {
      const baseSize = snapEntry ? snapEntry.size : resolvedInst.size;
      const baseMeta = snapEntry ? snapEntry.metadata : resolvedInst.metadata;
      const clampedPrimary = clampPropertyValue(prop, parsedNumber, {
        ...resolvedInst,
        size: baseSize,
      });

      let nextWidth = prop === 'w' ? clampedPrimary : Number(baseSize.width ?? 0);
      let nextHeight = prop === 'h' ? clampedPrimary : Number(baseSize.height ?? 0);

      if (lockAspectRatio && Number(baseSize.width) > 0 && Number(baseSize.height) > 0) {
        const ratio = Number(baseSize.width) / Number(baseSize.height);
        if (prop === 'w') {
          nextHeight = clampPropertyValue('h', clampedPrimary / ratio, resolvedInst);
        } else {
          nextWidth = clampPropertyValue('w', clampedPrimary * ratio, resolvedInst);
        }
      }

      const patch = {
        size: {
          width: roundCoord(nextWidth, 2),
          height: roundCoord(nextHeight, 2),
        },
      };

      if (isLineNode(liveNode)) {
        patch.metadata = syncLineMetadataForSize(baseMeta, baseSize, patch.size);
      } else if (liveNode.type === 'VECTOR') {
        const basePath = snapEntry?.vectorPath || liveNode.vectorPath;
        if (basePath) {
          patch.vectorPath = scaleVectorPathToSize(basePath, baseSize, patch.size);
        }
      } else if (liveNode.type === 'TEXT') {
        const baseText = snapEntry?.text
          ? getNodeTextData({ ...liveNode, text: snapEntry.text })
          : getNodeTextData(liveNode);
        let nextAutoResize = baseText.autoResize;
        if (prop === 'h' && !lockAspectRatio) {
          nextAutoResize = 'none';
        } else if (prop === 'w' && nextAutoResize === 'width') {
          nextAutoResize = lockAspectRatio ? 'none' : 'height';
        }
        const nextText = normalizeTextData({ ...baseText, autoResize: nextAutoResize });
        patch.text = nextText;
        if (nextAutoResize === 'height') {
          const autoSize = computeAutoResizedSize(
            { ...liveNode, text: nextText },
            patch.size,
            { measurer: options.measurer },
          );
          patch.size.height = roundCoord(autoSize.height, 2);
        }
      }

      commitNodePatch(patch);
      updatedSet.add(liveNode.id);
      continue;
    }

    if (prop === 'opacity') {
      const nextPct = clampPropertyValue('opacity', parsedNumber, resolvedInst);
      commitNodePatch({ opacity: roundCoord(nextPct / 100, 4) });
      updatedSet.add(liveNode.id);
      continue;
    }

    if (prop === 'fillColor') {
      const baseFills = Array.isArray(resolvedInst.fills) ? resolvedInst.fills : [];
      const rest = baseFills.slice(1);
      const firstOpacity = typeof baseFills[0]?.opacity === 'number' && Number.isFinite(baseFills[0].opacity)
        ? baseFills[0].opacity
        : 1;
      commitNodePatch({
        fills: [{ type: 'SOLID', color: parsedColor, visible: true, opacity: firstOpacity }, ...rest],
      });
      updatedSet.add(liveNode.id);
      continue;
    }

    if (prop === 'fillOpacity') {
      const nextPct = clampPropertyValue('fillOpacity', parsedNumber, resolvedInst);
      const nextOpacity = roundCoord(nextPct / 100, 4);
      const baseFills = Array.isArray(resolvedInst.fills) ? cloneJson(resolvedInst.fills) : [];
      const rest = baseFills.slice(1);
      const existingColor = baseFills[0]?.color
        ? (normalizeHexColor(baseFills[0].color) || baseFills[0].color)
        : (liveNode.type === 'TEXT' ? '#FFFFFF' : DEFAULT_FILL_COLOR);
      commitNodePatch({
        fills: [{ type: 'SOLID', color: existingColor, visible: true, opacity: nextOpacity }, ...rest],
      });
      updatedSet.add(liveNode.id);
      continue;
    }

    if (prop === 'strokeColor') {
      const baseStrokes = Array.isArray(resolvedInst.strokes) ? cloneJson(resolvedInst.strokes) : [];
      if (baseStrokes.length > 0 && baseStrokes[0] && typeof baseStrokes[0] === 'object') {
        baseStrokes[0] = {
          ...baseStrokes[0],
          type: 'SOLID',
          color: parsedColor,
          width: Number.isFinite(Number(baseStrokes[0].width)) && Number(baseStrokes[0].width) > 0
            ? Number(baseStrokes[0].width)
            : DEFAULT_STROKE_WIDTH,
          visible: true,
        };
      } else {
        baseStrokes.push({
          type: 'SOLID',
          color: parsedColor,
          width: DEFAULT_STROKE_WIDTH,
          visible: true,
          opacity: 1,
          align: 'CENTER',
        });
      }
      commitNodePatch({ strokes: baseStrokes });
      updatedSet.add(liveNode.id);
      continue;
    }

    if (prop === 'strokeWidth') {
      const nextWidth = clampPropertyValue('strokeWidth', parsedNumber, resolvedInst);
      const baseStrokes = Array.isArray(resolvedInst.strokes) ? cloneJson(resolvedInst.strokes) : [];
      if (baseStrokes.length > 0 && baseStrokes[0] && typeof baseStrokes[0] === 'object') {
        baseStrokes[0] = {
          ...baseStrokes[0],
          type: 'SOLID',
          color: normalizeHexColor(baseStrokes[0].color) || baseStrokes[0].color || DEFAULT_STROKE_COLOR,
          width: nextWidth,
          visible: nextWidth > 0 ? baseStrokes[0].visible !== false : false,
        };
      } else if (nextWidth > 0) {
        baseStrokes.push({
          type: 'SOLID',
          color: DEFAULT_STROKE_COLOR,
          width: nextWidth,
          visible: true,
          opacity: 1,
          align: 'CENTER',
        });
      }
      commitNodePatch({ strokes: baseStrokes });
      updatedSet.add(liveNode.id);
      continue;
    }

    if (prop === 'strokeVisible') {
      const baseStrokes = Array.isArray(resolvedInst.strokes) ? cloneJson(resolvedInst.strokes) : [];
      if (baseStrokes.length > 0 && baseStrokes[0] && typeof baseStrokes[0] === 'object') {
        baseStrokes[0] = {
          ...baseStrokes[0],
          visible: parsedBool,
          width: parsedBool && Number(baseStrokes[0].width ?? 0) <= 0
            ? DEFAULT_STROKE_WIDTH
            : Number(baseStrokes[0].width ?? DEFAULT_STROKE_WIDTH),
        };
      } else if (parsedBool) {
        baseStrokes.push({
          type: 'SOLID',
          color: DEFAULT_STROKE_COLOR,
          width: DEFAULT_STROKE_WIDTH,
          visible: true,
          opacity: 1,
          align: 'CENTER',
        });
      }
      commitNodePatch({ strokes: baseStrokes });
      updatedSet.add(liveNode.id);
      continue;
    }

    if (prop === 'cornerRadius') {
      const nextRadius = clampPropertyValue('cornerRadius', parsedNumber, resolvedInst);
      commitNodePatch({
        metadata: { cornerRadius: nextRadius },
      });
      updatedSet.add(liveNode.id);
      continue;
    }

    if (prop === 'clipContent') {
      commitNodePatch({
        metadata: { clipContent: parsedBool },
      });
      updatedSet.add(liveNode.id);
      continue;
    }

    if (TEXT_PROPS.has(prop) && liveNode.type === 'TEXT') {
      const baseText = snapEntry?.text
        ? getNodeTextData({ ...liveNode, text: snapEntry.text })
        : getNodeTextData(liveNode);
      const baseSize = snapEntry ? snapEntry.size : liveNode.size;

      let nextPropVal = parsedTextEnum !== null ? parsedTextEnum : parsedNumber;
      if (prop === 'fontFamily') nextPropVal = normalizeFontFamily(nextPropVal);
      else if (prop === 'fontSize') nextPropVal = normalizeFontSize(nextPropVal);
      else if (prop === 'fontWeight') nextPropVal = normalizeFontWeight(nextPropVal);
      else if (prop === 'fontStyle') nextPropVal = normalizeFontStyle(nextPropVal);
      else if (prop === 'textAlign') nextPropVal = normalizeTextAlign(nextPropVal);
      else if (prop === 'verticalAlign') nextPropVal = normalizeVerticalAlign(nextPropVal);
      else if (prop === 'lineHeight') nextPropVal = normalizeLineHeight(nextPropVal);
      else if (prop === 'letterSpacing') nextPropVal = normalizeLetterSpacing(nextPropVal);
      else if (prop === 'paragraphSpacing') nextPropVal = normalizeParagraphSpacing(nextPropVal);
      else if (prop === 'textDecoration') nextPropVal = normalizeTextDecoration(nextPropVal);
      else if (prop === 'textTransform') nextPropVal = normalizeTextTransform(nextPropVal);
      else if (prop === 'autoResize') nextPropVal = normalizeAutoResize(nextPropVal);

      const nextText = normalizeTextData({
        ...baseText,
        [prop]: nextPropVal,
      });

      const nextSize = computeAutoResizedSize(
        { ...liveNode, text: nextText },
        baseSize,
        { measurer: options.measurer },
      );

      documentEngine.updateNode(liveNode.id, {
        text: nextText,
        size: {
          width: roundCoord(nextSize.width, 2),
          height: roundCoord(nextSize.height, 2),
        },
        metadata: {
          ...(liveNode.metadata || {}),
          text: nextText.characters,
        },
      });
      updatedSet.add(liveNode.id);
    }
  }

  return {
    prop,
    applied: updatedSet.size > 0,
    updatedIds: [...updatedSet],
    skippedIds,
    reason: updatedSet.size === 0 ? 'no-editable-targets' : null,
  };
}
