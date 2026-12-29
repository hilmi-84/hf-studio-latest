import {
  BOOLEAN_OPERATIONS,
  DEFAULT_VECTOR_FILL,
  FILL_TYPES,
  computeBooleanOperation,
  convertNodeToLocalVectorPath,
  createImageFill,
  createLinearGradientFill,
  createRadialGradientFill,
  isMaskEligibleNode,
  isMaskNode,
  validateBooleanInputs,
} from '../../../graphics-engine/src/index.js';
import { HISTORY_COMMAND_TYPES } from '../history/historyConstants.js';
import { createCompositeCommand, createDeleteSubtreeCommand, createInsertSubtreeCommand } from '../history/historyCommand.js';
import {
  captureNodePatchSnapshots,
  captureSubtreeSnapshot,
  cloneHistoryValue,
  filterRootNodeIds,
  getNodeSiblingIndex,
} from '../history/historySnapshots.js';
import { recordNodePatchIfChanged } from '../history/historyIntegration.js';

const OP_LABELS = Object.freeze({
  [BOOLEAN_OPERATIONS.UNION]: 'Union',
  [BOOLEAN_OPERATIONS.SUBTRACT]: 'Subtract',
  [BOOLEAN_OPERATIONS.INTERSECT]: 'Intersect',
  [BOOLEAN_OPERATIONS.EXCLUDE]: 'Exclude',
});

/**
 * Check whether the currently selected nodes can run a Boolean operation.
 */
export function canPerformBooleanOperation(documentEngine, nodeIds, operation = BOOLEAN_OPERATIONS.UNION) {
  if (!documentEngine || !Array.isArray(nodeIds) || nodeIds.length < 2) {
    return { valid: false, error: 'Select at least 2 shapes or closed vector paths.' };
  }
  const nodes = nodeIds.map((id) => documentEngine.getNode(id)).filter(Boolean);
  if (nodes.length < 2) {
    return { valid: false, error: 'Select at least 2 valid layers.' };
  }
  if (nodes.some((n) => n.locked)) {
    return { valid: false, error: 'Unlock selected layers before running a boolean operation.' };
  }
  return validateBooleanInputs(nodes, operation);
}

/**
 * Execute a real Boolean operation (`UNION`, `SUBTRACT`, `INTERSECT`, `EXCLUDE`) across 2+ nodes.
 * - For `SUBTRACT`, the visually bottommost node (highest sibling index in Layers order) is used
 *   as the base shape and all others are subtracted from it — matching Figma's intuitive subtraction order!
 *   (When callers pass an explicit `orderedNodeIds` from distinct parents, input order is honored.)
 * - Failure NEVER mutates or deletes any source node.
 * - Success creates a serializable `VECTOR` result node and replaces the sources inside ONE atomic
 *   composite Undo/Redo command.
 */
export function executeBooleanOperation({
  documentEngine,
  nodeIds,
  operation,
  historyManager = null,
  selectionEngine = null,
} = {}) {
  const op = String(operation || '').toUpperCase();
  if (!documentEngine || !Array.isArray(nodeIds) || nodeIds.length < 2) {
    return { ok: false, error: 'Select at least 2 closed shapes or paths.' };
  }

  const rawNodes = nodeIds.map((id) => documentEngine.getNode(id)).filter(Boolean);
  if (rawNodes.length !== nodeIds.length || rawNodes.length < 2) {
    return { ok: false, error: 'One or more selected layers could not be found.' };
  }
  if (rawNodes.some((n) => n.locked)) {
    return { ok: false, error: 'Unlock all selected layers before running a boolean operation.' };
  }

  const pageId = rawNodes[0].pageId;
  if (rawNodes.some((n) => n.pageId !== pageId)) {
    return { ok: false, error: 'Boolean operations require layers on the same page.' };
  }

  // Order nodes: bottommost sibling (largest sibling index) is base shape when sharing parent.
  const orderedNodes = [...rawNodes];
  const allSameParent = orderedNodes.every((n) => n.parentId === orderedNodes[0].parentId);
  if (allSameParent) {
    orderedNodes.sort((a, b) => {
      const idxA = getNodeSiblingIndex(documentEngine, a);
      const idxB = getNodeSiblingIndex(documentEngine, b);
      return idxB - idxA; // backmost first
    });
  }

  const geomResult = computeBooleanOperation(orderedNodes, op);
  if (!geomResult.valid) {
    return { ok: false, error: geomResult.error };
  }

  const baseNode = orderedNodes[0];
  const targetParentId = baseNode.parentId ?? null;
  const insertIndex = Math.max(0, Math.min(...rawNodes.map((n) => {
    const idx = getNodeSiblingIndex(documentEngine, n);
    return idx >= 0 ? idx : 0;
  })));
  const selectionBefore = selectionEngine?.getSelectedNodeIds?.() || [...nodeIds];

  // Capture source subtrees before mutating
  const rootDeleteIds = filterRootNodeIds(documentEngine, rawNodes.map((n) => n.id));
  const sourceSubtrees = rootDeleteIds
    .map((id) => captureSubtreeSnapshot(documentEngine, id))
    .filter(Boolean)
    .sort((a, b) => a.index - b.index);

  const label = OP_LABELS[op] || op;
  const resultNode = documentEngine.createNode(pageId, {
    type: 'VECTOR',
    name: `${label}`,
    parentId: targetParentId,
    index: insertIndex,
    position: geomResult.position,
    size: geomResult.size,
    rotation: 0,
    opacity: baseNode.opacity ?? 1,
    fills: Array.isArray(baseNode.fills) && baseNode.fills.length > 0
      ? cloneHistoryValue(baseNode.fills)
      : [{ ...DEFAULT_VECTOR_FILL }],
    strokes: Array.isArray(baseNode.strokes) ? cloneHistoryValue(baseNode.strokes) : [],
    effects: Array.isArray(baseNode.effects) ? cloneHistoryValue(baseNode.effects) : [],
    vectorPath: geomResult.vectorPath,
    metadata: {
      blendMode: baseNode.metadata?.blendMode || 'Normal',
      constraints: { horizontal: 'Left', vertical: 'Top' },
      booleanOperation: op,
      booleanSourceCount: orderedNodes.length,
    },
  });

  const resultSnapshot = captureSubtreeSnapshot(documentEngine, resultNode.id);

  for (const id of rootDeleteIds) {
    if (documentEngine.getNode(id)) {
      documentEngine.deleteNode(id);
    }
  }

  if (selectionEngine?.select) {
    selectionEngine.select(resultNode.id);
  }
  const selectionAfter = selectionEngine?.getSelectedNodeIds?.() || [resultNode.id];

  if (historyManager && sourceSubtrees.length > 0 && resultSnapshot) {
    const composite = createCompositeCommand({
      type: HISTORY_COMMAND_TYPES.BOOLEAN_OPERATION,
      description: `Boolean ${label}`,
      commands: [
        createDeleteSubtreeCommand({
          documentEngine,
          subtrees: sourceSubtrees,
          description: `Remove ${label} sources`,
        }),
        createInsertSubtreeCommand({
          documentEngine,
          subtrees: [resultSnapshot],
          description: `Create ${label} result`,
        }),
      ],
      selectionBefore,
      selectionAfter,
    });
    historyManager.record(composite, { coalesce: false });
  }

  return {
    ok: true,
    node: documentEngine.getNode(resultNode.id),
    operation: op,
    removedIds: rootDeleteIds,
  };
}

/**
 * Toggle `metadata.isMask` on a single eligible shape/vector node with Undo/Redo support.
 */
export function toggleNodeAsMask({
  documentEngine,
  nodeId,
  forceValue = undefined,
  maskType = 'VECTOR',
  historyManager = null,
  selectionEngine = null,
} = {}) {
  if (!documentEngine || !nodeId) {
    return { ok: false, error: 'Select a shape or vector layer to toggle mask.' };
  }
  const node = documentEngine.getNode(nodeId);
  if (!node) {
    return { ok: false, error: 'Selected layer was not found.' };
  }
  if (node.locked) {
    return { ok: false, error: 'Unlock this layer before changing mask state.' };
  }
  if (!isMaskEligibleNode(node)) {
    return { ok: false, error: 'Only Rectangle, Ellipse, and Vector layers can be used as masks.' };
  }

  const currentlyMask = isMaskNode(node);
  const nextIsMask = typeof forceValue === 'boolean' ? forceValue : !currentlyMask;
  if (nextIsMask === currentlyMask) {
    return { ok: true, node, changed: false, isMask: currentlyMask };
  }

  const before = captureNodePatchSnapshots(documentEngine, [nodeId], ['metadata']);
  const updated = documentEngine.updateNode(nodeId, {
    metadata: {
      isMask: nextIsMask ? true : undefined,
      maskType: nextIsMask ? (String(maskType).toUpperCase() === 'ALPHA' ? 'ALPHA' : 'VECTOR') : undefined,
    },
  });

  if (historyManager) {
    const after = captureNodePatchSnapshots(documentEngine, [nodeId], ['metadata']);
    const sel = selectionEngine?.getSelectedNodeIds?.() || [nodeId];
    recordNodePatchIfChanged({
      historyManager,
      documentEngine,
      type: HISTORY_COMMAND_TYPES.MASK_CHANGE,
      description: nextIsMask ? `Use ${updated.name} as mask` : `Remove mask from ${updated.name}`,
      before,
      after,
      selectionBefore: sel,
      selectionAfter: sel,
    });
  }

  return { ok: true, node: updated, changed: true, isMask: nextIsMask };
}

/**
 * Convert a selected shape (`RECTANGLE` or `ELLIPSE`) into an editable `VECTOR` node atomically.
 */
export function convertShapeToVector({
  documentEngine,
  nodeId,
  historyManager = null,
  selectionEngine = null,
} = {}) {
  if (!documentEngine || !nodeId) return { ok: false, error: 'Select a shape to convert.' };
  const node = documentEngine.getNode(nodeId);
  if (!node || node.locked) return { ok: false, error: 'Layer cannot be converted.' };
  if (node.type === 'VECTOR') return { ok: true, node, converted: false };
  const vectorPath = convertNodeToLocalVectorPath(node);
  if (!vectorPath) return { ok: false, error: 'Only Rectangle or Ellipse shapes can be converted to vector paths.' };

  const selectionBefore = selectionEngine?.getSelectedNodeIds?.() || [nodeId];
  const oldSnapshot = captureSubtreeSnapshot(documentEngine, nodeId);
  const idx = Math.max(0, getNodeSiblingIndex(documentEngine, node));

  const vectorNode = documentEngine.createNode(node.pageId, {
    type: 'VECTOR',
    name: node.name,
    parentId: node.parentId ?? null,
    index: idx,
    position: cloneHistoryValue(node.position),
    size: cloneHistoryValue(node.size),
    rotation: node.rotation ?? 0,
    opacity: node.opacity ?? 1,
    fills: cloneHistoryValue(node.fills || []),
    strokes: cloneHistoryValue(node.strokes || []),
    effects: cloneHistoryValue(node.effects || []),
    metadata: cloneHistoryValue(node.metadata || {}),
    vectorPath,
  });
  const newSnapshot = captureSubtreeSnapshot(documentEngine, vectorNode.id);
  documentEngine.deleteNode(nodeId);

  if (selectionEngine?.select) selectionEngine.select(vectorNode.id);
  const selectionAfter = selectionEngine?.getSelectedNodeIds?.() || [vectorNode.id];

  if (historyManager && oldSnapshot && newSnapshot) {
    historyManager.record(createCompositeCommand({
      type: HISTORY_COMMAND_TYPES.VECTOR_EDIT,
      description: `Convert ${node.name} to vector`,
      commands: [
        createDeleteSubtreeCommand({ documentEngine, subtrees: [oldSnapshot], description: 'Remove source shape' }),
        createInsertSubtreeCommand({ documentEngine, subtrees: [newSnapshot], description: 'Insert vector path' }),
      ],
      selectionBefore,
      selectionAfter,
    }), { coalesce: false });
  }

  return { ok: true, node: vectorNode, converted: true };
}

/**
 * Switch primary fill type (`SOLID`, `GRADIENT_LINEAR`, `GRADIENT_RADIAL`, `IMAGE`) across
 * selected editable nodes with Undo/Redo support.
 */
export function setPrimaryFillType({
  documentEngine,
  nodeIds,
  fillType,
  historyManager = null,
  selectionEngine = null,
  assetId = null,
} = {}) {
  if (!documentEngine || !Array.isArray(nodeIds) || nodeIds.length === 0) {
    return { ok: false, updatedIds: [] };
  }
  const type = String(fillType || FILL_TYPES.SOLID).toUpperCase();
  const editableIds = nodeIds.filter((id) => {
    const n = documentEngine.getNode(id);
    return n && !n.locked && n.type !== 'LINE' && n.type !== 'GROUP';
  });
  if (editableIds.length === 0) {
    return { ok: false, updatedIds: [] };
  }

  const before = captureNodePatchSnapshots(documentEngine, editableIds, ['fills']);
  const updatedIds = [];

  for (const id of editableIds) {
    const node = documentEngine.getNode(id);
    if (!node) continue;
    const baseFills = Array.isArray(node.fills) ? cloneHistoryValue(node.fills) : [];
    const current = baseFills[0] || {};
    const rest = baseFills.slice(1);
    const baseOpacity = Number.isFinite(Number(current.opacity)) ? Number(current.opacity) : 1;

    let nextPrimary;
    if (type === FILL_TYPES.GRADIENT_LINEAR) {
      const startColor = current.color || current.stops?.[0]?.color || '#0D99FF';
      const endColor = current.stops?.[current.stops.length - 1]?.color || '#7B61FF';
      nextPrimary = createLinearGradientFill({
        start: current.start,
        end: current.end,
        stops: current.stops || [
          { position: 0, color: startColor, opacity: 1 },
          { position: 1, color: endColor, opacity: 1 },
        ],
        opacity: baseOpacity,
      });
    } else if (type === FILL_TYPES.GRADIENT_RADIAL) {
      const startColor = current.color || current.stops?.[0]?.color || '#0D99FF';
      const endColor = current.stops?.[current.stops.length - 1]?.color || '#7B61FF';
      nextPrimary = createRadialGradientFill({
        center: current.center,
        radius: current.radius,
        stops: current.stops || [
          { position: 0, color: startColor, opacity: 1 },
          { position: 1, color: endColor, opacity: 1 },
        ],
        opacity: baseOpacity,
      });
    } else if (type === FILL_TYPES.IMAGE) {
      nextPrimary = createImageFill({
        assetId: assetId ?? current.assetId ?? null,
        scaleMode: current.scaleMode || 'FILL',
        scale: current.scale ?? 1,
        offsetX: current.offsetX ?? 0,
        offsetY: current.offsetY ?? 0,
        crop: current.crop,
        opacity: baseOpacity,
      });
    } else {
      const color = current.color || current.stops?.[0]?.color || '#0D99FF';
      nextPrimary = { type: FILL_TYPES.SOLID, color, opacity: baseOpacity, visible: true };
    }

    documentEngine.updateNode(id, { fills: [nextPrimary, ...rest] });
    updatedIds.push(id);
  }

  if (historyManager && updatedIds.length > 0) {
    const after = captureNodePatchSnapshots(documentEngine, updatedIds, ['fills']);
    const sel = selectionEngine?.getSelectedNodeIds?.() || [...nodeIds];
    recordNodePatchIfChanged({
      historyManager,
      documentEngine,
      type: HISTORY_COMMAND_TYPES.UPDATE_PROPERTY,
      description: `Set fill type ${type}`,
      before,
      after,
      selectionBefore: sel,
      selectionAfter: sel,
    });
  }

  return { ok: updatedIds.length > 0, updatedIds };
}

/**
 * Replace primary fill object directly on selected editable nodes (e.g., gradient stops/angle or image controls)
 * with Undo/Redo support.
 */
export function updatePrimaryFill({
  documentEngine,
  nodeIds,
  updater,
  historyManager = null,
  selectionEngine = null,
  description = 'Update fill',
  coalesceKey = null,
} = {}) {
  if (!documentEngine || !Array.isArray(nodeIds) || typeof updater !== 'function') {
    return { ok: false, updatedIds: [] };
  }
  const editableIds = nodeIds.filter((id) => {
    const n = documentEngine.getNode(id);
    return n && !n.locked && n.type !== 'LINE' && n.type !== 'GROUP';
  });
  if (editableIds.length === 0) return { ok: false, updatedIds: [] };

  const before = captureNodePatchSnapshots(documentEngine, editableIds, ['fills']);
  const updatedIds = [];
  for (const id of editableIds) {
    const node = documentEngine.getNode(id);
    if (!node) continue;
    const baseFills = Array.isArray(node.fills) ? cloneHistoryValue(node.fills) : [];
    const current = baseFills[0] || { type: FILL_TYPES.SOLID, color: '#0D99FF', opacity: 1, visible: true };
    const nextPrimary = updater(current, node);
    if (!nextPrimary) continue;
    documentEngine.updateNode(id, { fills: [nextPrimary, ...baseFills.slice(1)] });
    updatedIds.push(id);
  }

  if (historyManager && updatedIds.length > 0) {
    const after = captureNodePatchSnapshots(documentEngine, updatedIds, ['fills']);
    const sel = selectionEngine?.getSelectedNodeIds?.() || [...nodeIds];
    recordNodePatchIfChanged({
      historyManager,
      documentEngine,
      type: HISTORY_COMMAND_TYPES.UPDATE_PROPERTY,
      description,
      before,
      after,
      selectionBefore: sel,
      selectionAfter: sel,
      coalesceKey,
    });
  }

  return { ok: updatedIds.length > 0, updatedIds };
}
