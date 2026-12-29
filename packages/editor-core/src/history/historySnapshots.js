import { PATCHABLE_NODE_FIELDS } from './historyConstants.js';
import { HistoryError } from './historyErrors.js';

/**
 * Defensive deep clone for plain JSON-serializable engine data.
 * Never retains mutable object references to live Document Engine store entries.
 * @template T
 * @param {T} value
 * @returns {T}
 */
export function cloneHistoryValue(value) {
  if (value === undefined) return undefined;
  if (value === null || typeof value !== 'object') return value;
  if (typeof globalThis.structuredClone === 'function') {
    return globalThis.structuredClone(value);
  }
  return JSON.parse(JSON.stringify(value));
}

/**
 * Canonical JSON string for deterministic snapshot equality checks.
 * Strips `undefined` keys and sorts plain object keys.
 */
function stableSerialize(value) {
  if (value === undefined) return 'undefined';
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => (item === undefined ? 'null' : stableSerialize(item))).join(',')}]`;
  }
  const keys = Object.keys(value)
    .filter((k) => value[k] !== undefined)
    .sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${stableSerialize(value[k])}`).join(',')}}`;
}

/**
 * Deep deterministic equality check for command snapshots.
 */
export function areHistoryValuesEqual(a, b) {
  return stableSerialize(a) === stableSerialize(b);
}

/**
 * Return the sibling index of `nodeId` within its parent `childIds` or page `rootNodeIds`.
 * Returns `-1` if not found.
 */
export function getNodeSiblingIndex(documentEngine, node) {
  if (!documentEngine || !node) return -1;
  if (node.parentId !== null && node.parentId !== undefined) {
    const parent = documentEngine.getNode(node.parentId);
    return Array.isArray(parent?.childIds) ? parent.childIds.indexOf(node.id) : -1;
  }
  const page = documentEngine.getPage(node.pageId);
  return Array.isArray(page?.rootNodeIds) ? page.rootNodeIds.indexOf(node.id) : -1;
}

/**
 * Capture minimal patch snapshot for one or more nodes containing only the requested fields.
 *
 * @param {Record<string, any>} documentEngine
 * @param {string[]} nodeIds
 * @param {string[]} [fields=PATCHABLE_NODE_FIELDS]
 * @returns {Record<string, Record<string, any>>}
 */
export function captureNodePatchSnapshots(documentEngine, nodeIds, fields = PATCHABLE_NODE_FIELDS) {
  const snapshots = {};
  if (!documentEngine || !Array.isArray(nodeIds)) return snapshots;
  const fieldList = Array.isArray(fields) && fields.length > 0 ? fields : PATCHABLE_NODE_FIELDS;

  for (const id of nodeIds) {
    if (!id || snapshots[id]) continue;
    const node = documentEngine.getNode(id);
    if (!node) continue;
    const entry = {};
    for (const field of fieldList) {
      if (node[field] !== undefined) {
        entry[field] = cloneHistoryValue(node[field]);
      }
    }
    snapshots[id] = entry;
  }
  return snapshots;
}

/**
 * Build a patch object suitable for `documentEngine.updateNode`, explicitly clearing
 * metadata keys that were added in `oppositeSnapshot` so `updateNode`'s shallow merge
 * restores the exact prior metadata shape.
 */
function buildRestorePatch(targetSnapshot, oppositeSnapshot) {
  const patch = {};
  for (const [key, value] of Object.entries(targetSnapshot)) {
    if (key === 'metadata') {
      const targetMeta = value && typeof value === 'object' ? cloneHistoryValue(value) : {};
      const oppMeta = oppositeSnapshot?.metadata && typeof oppositeSnapshot.metadata === 'object'
        ? oppositeSnapshot.metadata
        : null;
      if (oppMeta) {
        for (const oppKey of Object.keys(oppMeta)) {
          if (!Object.prototype.hasOwnProperty.call(targetMeta, oppKey)) {
            targetMeta[oppKey] = undefined;
          }
        }
      }
      patch.metadata = targetMeta;
    } else {
      patch[key] = cloneHistoryValue(value);
    }
  }
  return patch;
}

/**
 * Apply captured node patch snapshots back to Document Engine.
 * Skips missing nodes safely only if `allowMissing` is true; otherwise throws HistoryError.
 */
export function applyNodePatchSnapshots(
  documentEngine,
  snapshots,
  oppositeSnapshots = null,
  { allowMissing = false } = {},
) {
  if (!documentEngine || !snapshots || typeof snapshots !== 'object') return [];
  const appliedIds = [];
  for (const [id, entry] of Object.entries(snapshots)) {
    if (!documentEngine.getNode(id)) {
      if (allowMissing) continue;
      throw new HistoryError(
        'NODE_MISSING',
        `Cannot apply history snapshot: node "${id}" no longer exists.`,
        { nodeId: id },
      );
    }
    const opposite = oppositeSnapshots ? oppositeSnapshots[id] : null;
    const patch = buildRestorePatch(entry, opposite);
    if (Object.keys(patch).length > 0) {
      documentEngine.updateNode(id, patch);
      appliedIds.push(id);
    }
  }
  return appliedIds;
}

/**
 * Check whether two node patch maps represent a real document change.
 */
export function hasPatchSnapshotChanges(beforeSnapshots, afterSnapshots) {
  const beforeIds = Object.keys(beforeSnapshots || {});
  const afterIds = Object.keys(afterSnapshots || {});
  if (beforeIds.length !== afterIds.length) return true;
  for (const id of beforeIds) {
    if (!Object.prototype.hasOwnProperty.call(afterSnapshots, id)) return true;
    if (!areHistoryValuesEqual(beforeSnapshots[id], afterSnapshots[id])) return true;
  }
  return false;
}

/**
 * Convert a Map-based `propertyOperations.capturePropertySnapshot()` result into a plain
 * serializable patch snapshot map scoped to the minimal fields.
 */
export function convertPropertySnapshotToPatches(snapshot) {
  if (!snapshot) return {};
  if (snapshot.entries instanceof Map) {
    const out = {};
    for (const [id, entry] of snapshot.entries.entries()) {
      const clean = {};
      for (const field of PATCHABLE_NODE_FIELDS) {
        if (entry[field] !== undefined) {
          clean[field] = cloneHistoryValue(entry[field]);
        }
      }
      out[id] = clean;
    }
    return out;
  }
  return cloneHistoryValue(snapshot);
}

/**
 * Capture a node and its full descendant subtree recursively with original parent & sibling index.
 * Preserves exact IDs, ordering, hierarchy, fills, strokes, effects, metadata, text, and timestamps.
 *
 * @param {Record<string, any>} documentEngine
 * @param {string} rootNodeId
 */
export function captureSubtreeSnapshot(documentEngine, rootNodeId) {
  if (!documentEngine || !rootNodeId) return null;
  const rootNode = documentEngine.getNode(rootNodeId);
  if (!rootNode) return null;

  const index = getNodeSiblingIndex(documentEngine, rootNode);
  const captureRecursive = (nodeId) => {
    const node = documentEngine.getNode(nodeId);
    if (!node) return null;
    const children = [];
    for (const childId of node.childIds || []) {
      const childSnap = captureRecursive(childId);
      if (childSnap) children.push(childSnap);
    }
    return {
      node: cloneHistoryValue(node),
      children,
    };
  };

  const tree = captureRecursive(rootNodeId);
  if (!tree) return null;

  return {
    rootId: rootNode.id,
    pageId: rootNode.pageId,
    parentId: rootNode.parentId ?? null,
    index: index >= 0 ? index : 0,
    tree,
  };
}

/**
 * Collect all node IDs inside a captured subtree snapshot (pre-order).
 */
export function collectSubtreeSnapshotIds(subtreeSnapshot) {
  const ids = [];
  const walk = (branch) => {
    if (!branch?.node?.id) return;
    ids.push(branch.node.id);
    for (const child of branch.children || []) {
      walk(child);
    }
  };
  if (Array.isArray(subtreeSnapshot)) {
    for (const item of subtreeSnapshot) walk(item?.tree);
  } else if (subtreeSnapshot?.tree) {
    walk(subtreeSnapshot.tree);
  }
  return ids;
}

/**
 * Filter a list of node IDs to only root-most nodes (drops descendants whose ancestor is also present).
 */
export function filterRootNodeIds(documentEngine, nodeIds) {
  const uniqueIds = Array.from(new Set((nodeIds || []).filter(Boolean)));
  const idSet = new Set(uniqueIds);
  return uniqueIds.filter((candidateId) => {
    let current = documentEngine.getNode(candidateId);
    while (current && current.parentId) {
      if (idSet.has(current.parentId)) return false;
      current = documentEngine.getNode(current.parentId);
    }
    return true;
  });
}

/**
 * Restore one or more captured subtree snapshots back into Document Engine preserving
 * exact original node IDs, parent-child hierarchy, and sibling order indices.
 *
 * Multiple subtrees sharing a parent are inserted in ascending original index order
 * so their exact prior sibling indices are recovered identically.
 */
export function restoreSubtreeSnapshots(documentEngine, subtreeSnapshots) {
  const list = Array.isArray(subtreeSnapshots) ? subtreeSnapshots.filter(Boolean) : [subtreeSnapshots].filter(Boolean);
  if (list.length === 0) return [];

  // Sort by ascending original index per parent so splices land at exact prior positions.
  const ordered = [...list].sort((a, b) => a.index - b.index);
  const restoredIds = [];
  const deferredInstances = [];

  const createSingleNode = (branch, parentId, targetIndex) => {
    const n = branch.node;
    if (documentEngine.getNode(n.id)) {
      throw new HistoryError(
        'DUPLICATE_NODE_ID',
        `Cannot restore node "${n.id}": node ID already exists in document.`,
        { nodeId: n.id },
      );
    }

    const createPayload = {
      id: n.id,
      type: n.type,
      name: n.name,
      parentId,
      index: targetIndex,
      visible: n.visible !== false,
      locked: Boolean(n.locked),
      opacity: n.opacity ?? 1,
      position: cloneHistoryValue(n.position),
      size: cloneHistoryValue(n.size),
      rotation: n.rotation ?? 0,
      fills: cloneHistoryValue(Array.isArray(n.fills) ? n.fills : []),
      strokes: cloneHistoryValue(Array.isArray(n.strokes) ? n.strokes : []),
      effects: cloneHistoryValue(Array.isArray(n.effects) ? n.effects : []),
      metadata: cloneHistoryValue(n.metadata || {}),
      createdAt: n.createdAt,
      updatedAt: n.updatedAt,
    };
    if (n.text !== undefined) {
      createPayload.text = cloneHistoryValue(n.text);
    }
    if (n.vectorPath !== undefined) {
      createPayload.vectorPath = cloneHistoryValue(n.vectorPath);
    }
    if (n.componentId !== undefined) {
      createPayload.componentId = n.componentId;
    }
    if (n.componentMeta !== undefined) {
      createPayload.componentMeta = cloneHistoryValue(n.componentMeta);
    }
    if (n.overrides !== undefined) {
      createPayload.overrides = cloneHistoryValue(n.overrides);
    }

    documentEngine.createNode(n.pageId, createPayload);
    restoredIds.push(n.id);
  };

  const insertBranch = (branch, parentId, targetIndex) => {
    const n = branch.node;
    if (
      n.type === 'INSTANCE' &&
      typeof documentEngine.findMainComponentById === 'function' &&
      !documentEngine.findMainComponentById(n.documentId, n.componentId)
    ) {
      deferredInstances.push({ branch, parentId, targetIndex });
      return;
    }

    createSingleNode(branch, parentId, targetIndex);

    const children = Array.isArray(branch.children) ? branch.children : [];
    for (let i = 0; i < children.length; i += 1) {
      insertBranch(children[i], n.id, i);
    }
  };

  for (const snap of ordered) {
    insertBranch(snap.tree, snap.parentId ?? null, snap.index);
  }

  // Restore deferred INSTANCE nodes in ascending targetIndex so sibling order matches prior layout
  if (deferredInstances.length > 0) {
    deferredInstances.sort((a, b) => a.targetIndex - b.targetIndex);
    for (const item of deferredInstances) {
      createSingleNode(item.branch, item.parentId, item.targetIndex);
    }
  }

  return restoredIds;
}

/**
 * Capture minimal page patch snapshot (`name`, `backgroundColor`, `metadata`).
 */
export function capturePagePatchSnapshot(documentEngine, pageId, fields = ['backgroundColor', 'name', 'metadata']) {
  const page = documentEngine?.getPage?.(pageId);
  if (!page) return null;
  const entry = {};
  for (const field of fields) {
    if (page[field] !== undefined) {
      entry[field] = cloneHistoryValue(page[field]);
    }
  }
  return entry;
}

/**
 * Apply minimal page patch snapshot back to Document Engine.
 */
export function applyPagePatchSnapshot(documentEngine, pageId, snapshot) {
  if (!documentEngine || !pageId || !snapshot) return null;
  if (!documentEngine.getPage(pageId)) {
    throw new HistoryError('PAGE_MISSING', `Cannot restore page "${pageId}": page does not exist.`, { pageId });
  }
  return documentEngine.updatePage(pageId, cloneHistoryValue(snapshot));
}

/**
 * Capture minimal document patch snapshot (`name`, `metadata`).
 */
export function captureDocumentPatchSnapshot(documentEngine, documentId, fields = ['metadata', 'name']) {
  const doc = documentEngine?.getDocument?.(documentId);
  if (!doc) return null;
  const entry = {};
  for (const field of fields) {
    if (doc[field] !== undefined) {
      entry[field] = cloneHistoryValue(doc[field]);
    }
  }
  return entry;
}

/**
 * Apply minimal document patch snapshot back to Document Engine, clearing removed metadata keys.
 */
export function applyDocumentPatchSnapshot(
  documentEngine,
  documentId,
  targetSnapshot,
  oppositeSnapshot = null,
) {
  if (!documentEngine || !documentId || !targetSnapshot) return null;
  if (!documentEngine.getDocument(documentId)) {
    throw new HistoryError('DOCUMENT_MISSING', `Cannot restore document "${documentId}": document does not exist.`, { documentId });
  }
  const patch = buildRestorePatch(targetSnapshot, oppositeSnapshot);
  return Object.keys(patch).length > 0
    ? documentEngine.updateDocument(documentId, patch)
    : null;
}
