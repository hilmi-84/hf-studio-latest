import { isContainerNodeType } from '../../../document-engine/src/constants.js';

/**
 * Collect ordered ancestor IDs from immediate parent up to root.
 * Guards against malformed cycles defensively.
 *
 * @param {Record<string, any>} documentEngine
 * @param {string} nodeId
 * @returns {string[]}
 */
export function getAncestorIds(documentEngine, nodeId) {
  if (!documentEngine || !nodeId) return [];
  const ancestors = [];
  const visited = new Set([nodeId]);
  let current = documentEngine.getNode(nodeId);

  while (current && current.parentId) {
    if (visited.has(current.parentId)) break;
    visited.add(current.parentId);
    const parent = documentEngine.getNode(current.parentId);
    if (!parent) break;
    ancestors.push(parent.id);
    current = parent;
  }

  return ancestors;
}

/**
 * Return true if any ancestor of `nodeId` has `locked === true`.
 */
export function isAncestorLocked(documentEngine, nodeId) {
  const ancestors = getAncestorIds(documentEngine, nodeId);
  return ancestors.some((aid) => documentEngine.getNode(aid)?.locked === true);
}

/**
 * Return true if `nodeId` itself or any ancestor is locked.
 */
export function isEffectivelyLocked(documentEngine, nodeId) {
  const node = documentEngine?.getNode?.(nodeId);
  if (!node) return false;
  return node.locked === true || isAncestorLocked(documentEngine, nodeId);
}

/**
 * Return true if any ancestor of `nodeId` has `visible === false`.
 */
export function isAncestorHidden(documentEngine, nodeId) {
  const ancestors = getAncestorIds(documentEngine, nodeId);
  return ancestors.some((aid) => documentEngine.getNode(aid)?.visible === false);
}

/**
 * Return true if `nodeId` itself or any ancestor is hidden.
 */
export function isEffectivelyHidden(documentEngine, nodeId) {
  const node = documentEngine?.getNode?.(nodeId);
  if (!node) return false;
  return node.visible === false || isAncestorHidden(documentEngine, nodeId);
}

/**
 * Return true if `candidateId` is `ancestorId` or nested inside `ancestorId`.
 */
export function isDescendantOf(documentEngine, candidateId, ancestorId) {
  if (!documentEngine || !candidateId || !ancestorId) return false;
  if (candidateId === ancestorId) return true;
  return getAncestorIds(documentEngine, candidateId).includes(ancestorId);
}

/**
 * Validate a proposed layer name. Does not mutate Document Engine.
 *
 * @param {string} rawName
 * @returns {{ valid: boolean, name: string, reason: string | null }}
 */
export function validateLayerName(rawName) {
  if (typeof rawName !== 'string') {
    return { valid: false, name: '', reason: 'Layer name must be text' };
  }
  const trimmed = rawName.trim();
  if (!trimmed) {
    return { valid: false, name: '', reason: 'Layer name cannot be empty' };
  }
  return { valid: true, name: trimmed, reason: null };
}

function getContainerChildIds(documentEngine, pageId, parentId) {
  if (parentId === null) {
    return documentEngine.getPage(pageId)?.rootNodeIds || [];
  }
  return documentEngine.getNode(parentId)?.childIds || [];
}

/**
 * Compute a validated drag-and-drop reorder/reparent plan for the HF Fig Layers Panel.
 *
 * Stacking rule (DEC-010 revised — single source of truth):
 * - index 0 = top row in Layers Panel = visually frontmost on canvas
 * - last index = bottom row in Layers Panel = visually backmost on canvas
 *
 * Zones:
 * - `'before'`: insert as sibling immediately above `targetNodeId`
 * - `'after'`: insert as sibling immediately below `targetNodeId`
 * - `'inside'`: reparent into `targetNodeId` (must be FRAME/GROUP) at index 0 (top/frontmost)
 *
 * @param {Record<string, any>} documentEngine
 * @param {string} pageId
 * @param {string} draggedNodeId
 * @param {string} targetNodeId
 * @param {'before' | 'after' | 'inside'} zone
 * @returns {{
 *   valid: boolean,
 *   mode: 'reorder' | 'reparent' | 'noop' | 'invalid',
 *   reason: string | null,
 *   newParentId: string | null,
 *   targetIndex: number
 * }}
 */
export function computeLayerDropPlan(documentEngine, pageId, draggedNodeId, targetNodeId, zone) {
  if (!documentEngine || !pageId || !draggedNodeId || !targetNodeId) {
    return { valid: false, mode: 'invalid', reason: 'Missing drag source or target', newParentId: null, targetIndex: -1 };
  }

  const dragged = documentEngine.getNode(draggedNodeId);
  const target = documentEngine.getNode(targetNodeId);
  if (!dragged || !target) {
    return { valid: false, mode: 'invalid', reason: 'Layer no longer exists', newParentId: null, targetIndex: -1 };
  }

  if (dragged.pageId !== pageId || target.pageId !== pageId) {
    return { valid: false, mode: 'invalid', reason: 'Cannot move layers across different pages', newParentId: null, targetIndex: -1 };
  }

  if (dragged.id === target.id) {
    return { valid: false, mode: 'invalid', reason: 'Cannot drop a layer onto itself', newParentId: null, targetIndex: -1 };
  }

  if (isDescendantOf(documentEngine, target.id, dragged.id)) {
    return { valid: false, mode: 'invalid', reason: 'Cannot move a layer into its own descendant', newParentId: null, targetIndex: -1 };
  }

  if (zone === 'inside') {
    if (!isContainerNodeType(target.type)) {
      return { valid: false, mode: 'invalid', reason: `${target.type} cannot contain child layers`, newParentId: null, targetIndex: -1 };
    }
    const targetChildren = getContainerChildIds(documentEngine, pageId, target.id);
    if (dragged.parentId === target.id) {
      const currentIdx = targetChildren.indexOf(dragged.id);
      if (currentIdx === 0) {
        return { valid: true, mode: 'noop', reason: null, newParentId: target.id, targetIndex: 0 };
      }
      return { valid: true, mode: 'reorder', reason: null, newParentId: target.id, targetIndex: 0 };
    }
    return { valid: true, mode: 'reparent', reason: null, newParentId: target.id, targetIndex: 0 };
  }

  if (zone !== 'before' && zone !== 'after') {
    return { valid: false, mode: 'invalid', reason: 'Invalid drop position', newParentId: null, targetIndex: -1 };
  }

  const newParentId = target.parentId ?? null;
  const siblingIds = getContainerChildIds(documentEngine, pageId, newParentId);
  const targetIdx = siblingIds.indexOf(target.id);
  if (targetIdx === -1) {
    return { valid: false, mode: 'invalid', reason: 'Target layer is missing from its parent container', newParentId: null, targetIndex: -1 };
  }

  const rawInsertIndex = zone === 'before' ? targetIdx : targetIdx + 1;

  if (dragged.parentId === newParentId) {
    const currentIdx = siblingIds.indexOf(dragged.id);
    // `reorderNode` splices out `currentIdx` first, then inserts at `targetIndex`.
    const adjustedIndex = currentIdx < rawInsertIndex ? rawInsertIndex - 1 : rawInsertIndex;
    if (adjustedIndex === currentIdx) {
      return { valid: true, mode: 'noop', reason: null, newParentId, targetIndex: currentIdx };
    }
    return { valid: true, mode: 'reorder', reason: null, newParentId, targetIndex: adjustedIndex };
  }

  return { valid: true, mode: 'reparent', reason: null, newParentId, targetIndex: rawInsertIndex };
}

/**
 * Validate and execute a Layers Panel drag-and-drop operation using Document Engine APIs.
 * Uses `reorderNode()` for same-parent reordering and `reparentNode()` for cross-container moves.
 */
export function executeLayerDrop(documentEngine, pageId, draggedNodeId, targetNodeId, zone) {
  const plan = computeLayerDropPlan(documentEngine, pageId, draggedNodeId, targetNodeId, zone);
  if (!plan.valid || plan.mode === 'invalid') {
    return { applied: false, plan, node: null };
  }
  if (plan.mode === 'noop') {
    return { applied: false, plan, node: documentEngine.getNode(draggedNodeId) };
  }

  const node = plan.mode === 'reorder'
    ? documentEngine.reorderNode(draggedNodeId, plan.targetIndex)
    : documentEngine.reparentNode(draggedNodeId, plan.newParentId, plan.targetIndex);

  return { applied: true, plan, node };
}
