export const SELECTION_MODES = Object.freeze({
  IDLE: 'idle',
  MARQUEE: 'marquee',
  MOVE: 'move',
  RESIZE: 'resize',
  ROTATE: 'rotate',
  ENDPOINT: 'endpoint',
});

/**
 * Create a clean default selection state object.
 */
export function createSelectionState() {
  return {
    selectedNodeIds: [],
    primarySelectedNodeId: null,
    selectionBounds: null,
    selectionMode: SELECTION_MODES.IDLE,
    isTransforming: false,
  };
}

/**
 * Return a defensive clone of selection state to prevent external mutation.
 */
export function cloneSelectionState(state) {
  return {
    selectedNodeIds: [...state.selectedNodeIds],
    primarySelectedNodeId: state.primarySelectedNodeId,
    selectionBounds: state.selectionBounds
      ? {
          ...state.selectionBounds,
          obb: state.selectionBounds.obb
            ? {
                ...state.selectionBounds.obb,
                corners: state.selectionBounds.obb.corners.map((pt) => ({ ...pt })),
              }
            : null,
        }
      : null,
    selectionMode: state.selectionMode,
    isTransforming: state.isTransforming,
  };
}

function getReadonlyDocSafe(documentEngine, documentId) {
  if (!documentEngine || !documentId) return null;
  return typeof documentEngine.getReadonlyDocument === 'function'
    ? documentEngine.getReadonlyDocument(documentId)
    : documentEngine.getDocument(documentId);
}

function getReadonlyNodeSafe(documentEngine, nodeId) {
  if (!documentEngine || !nodeId) return null;
  return typeof documentEngine.getReadonlyNode === 'function'
    ? documentEngine.getReadonlyNode(nodeId)
    : documentEngine.getNode(nodeId);
}

/**
 * Resolve the active page ID from a Document Engine instance and document ID.
 */
export function getActivePageId(documentEngine, documentId) {
  if (!documentEngine || !documentId) return null;
  const doc = getReadonlyDocSafe(documentEngine, documentId);
  return doc?.activePageId ?? null;
}

/**
 * Check whether a node record is eligible to be selected in the active document/page context.
 *
 * By default:
 * - Rejects missing/deleted nodes
 * - Rejects nodes from other documents or inactive pages
 * - Rejects hidden nodes (`visible === false`) unless `allowHidden: true`
 * - Rejects locked nodes (`locked === true`) unless `allowLocked: true`
 */
export function isNodeSelectable(node, context = {}) {
  if (!node || typeof node !== 'object' || typeof node.id !== 'string') {
    return false;
  }
  if (context.documentId && node.documentId !== context.documentId) {
    return false;
  }
  if (context.activePageId && node.pageId !== context.activePageId) {
    return false;
  }
  if (!context.allowHidden && node.visible === false) {
    return false;
  }
  if (!context.allowLocked && node.locked === true) {
    return false;
  }

  // Enforce inherited hidden/locked state from ancestor containers without mutating child flags.
  if (context.documentEngine && (!context.allowHidden || !context.allowLocked)) {
    const visited = new Set([node.id]);
    let parentId = node.parentId ?? null;
    while (parentId && !visited.has(parentId)) {
      visited.add(parentId);
      const parent = getReadonlyNodeSafe(context.documentEngine, parentId);
      if (!parent) break;
      if (!context.allowHidden && parent.visible === false) {
        return false;
      }
      if (!context.allowLocked && parent.locked === true) {
        return false;
      }
      parentId = parent.parentId ?? null;
    }
  }

  return true;
}

/**
 * Validate, deduplicate, and filter an ordered list of candidate node IDs against Document Engine.
 */
export function filterValidNodeIds(candidateIds, context = {}) {
  if (!Array.isArray(candidateIds) || !context.documentEngine) return [];
  const seen = new Set();
  const valid = [];

  for (const id of candidateIds) {
    if (typeof id !== 'string' || !id || seen.has(id)) continue;
    const node = getReadonlyNodeSafe(context.documentEngine, id);
    if (!isNodeSelectable(node, context)) continue;
    seen.add(id);
    valid.push(id);
  }

  return valid;
}

/**
 * Compare two ID arrays for exact ordered equality.
 */
export function areIdListsEqual(a, b) {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}
