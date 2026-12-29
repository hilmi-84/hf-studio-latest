import { HISTORY_COMMAND_TYPES } from './historyConstants.js';
import { HistoryError } from './historyErrors.js';
import {
  applyDocumentPatchSnapshot,
  applyNodePatchSnapshots,
  applyPagePatchSnapshot,
  cloneHistoryValue,
  collectSubtreeSnapshotIds,
  restoreSubtreeSnapshots,
} from './historySnapshots.js';

let commandSeq = 0;

function nextCommandId(prefix = 'cmd') {
  commandSeq += 1;
  return `${prefix}-${Date.now().toString(36)}-${commandSeq.toString(36)}`;
}

/**
 * Validate and normalize a history command conforming to the Stage 10 contract.
 *
 * @param {{
 *   id?: string,
 *   type: string,
 *   description: string,
 *   execute?: () => any,
 *   undo: () => any,
 *   redo: () => any,
 *   affectedNodeIds?: string[],
 *   selectionBefore?: string[] | null,
 *   selectionAfter?: string[] | null,
 *   metadata?: Record<string, any>,
 *   coalesceKey?: string | null,
 *   timestamp?: number,
 * }} spec
 */
export function createHistoryCommand(spec) {
  if (!spec || typeof spec !== 'object') {
    throw new HistoryError('INVALID_COMMAND', 'History command must be an object.');
  }
  if (typeof spec.type !== 'string' || !spec.type.trim()) {
    throw new HistoryError('INVALID_COMMAND', 'History command requires a non-empty type.');
  }
  if (typeof spec.description !== 'string' || !spec.description.trim()) {
    throw new HistoryError('INVALID_COMMAND', 'History command requires a non-empty description.');
  }
  if (typeof spec.undo !== 'function') {
    throw new HistoryError('INVALID_COMMAND', `Command "${spec.type}" requires an undo() function.`);
  }
  if (typeof spec.redo !== 'function') {
    throw new HistoryError('INVALID_COMMAND', `Command "${spec.type}" requires a redo() function.`);
  }

  const executeFn = typeof spec.execute === 'function' ? spec.execute : spec.redo;

  return {
    id: typeof spec.id === 'string' && spec.id.trim() ? spec.id.trim() : nextCommandId(),
    type: spec.type.trim(),
    description: spec.description.trim(),
    execute: executeFn,
    undo: spec.undo,
    redo: spec.redo,
    affectedNodeIds: Array.isArray(spec.affectedNodeIds)
      ? Array.from(new Set(spec.affectedNodeIds.filter(Boolean)))
      : [],
    selectionBefore: Array.isArray(spec.selectionBefore) ? [...spec.selectionBefore] : null,
    selectionAfter: Array.isArray(spec.selectionAfter) ? [...spec.selectionAfter] : null,
    metadata: spec.metadata ? cloneHistoryValue(spec.metadata) : {},
    coalesceKey: typeof spec.coalesceKey === 'string' && spec.coalesceKey ? spec.coalesceKey : null,
    merge: typeof spec.merge === 'function' ? spec.merge : null,
    timestamp: Number.isFinite(spec.timestamp) ? spec.timestamp : null,
  };
}

/**
 * Create a minimal patch command reversing and reapplying node field snapshots.
 */
export function createNodePatchCommand({
  documentEngine,
  type = HISTORY_COMMAND_TYPES.UPDATE_PROPERTY,
  description,
  before,
  after,
  selectionBefore = null,
  selectionAfter = null,
  metadata = {},
  coalesceKey = null,
  timestamp,
}) {
  if (!documentEngine) {
    throw new HistoryError('INVALID_ENGINE', 'createNodePatchCommand requires documentEngine.');
  }
  const beforeSnap = cloneHistoryValue(before || {});
  const afterSnap = cloneHistoryValue(after || {});
  const affectedNodeIds = Array.from(new Set([...Object.keys(beforeSnap), ...Object.keys(afterSnap)]));

  return createHistoryCommand({
    type,
    description,
    affectedNodeIds,
    selectionBefore,
    selectionAfter,
    metadata: {
      ...metadata,
      before: beforeSnap,
      after: afterSnap,
    },
    coalesceKey,
    timestamp,
    merge: coalesceKey
      ? (nextCmd) => createNodePatchCommand({
          documentEngine,
          type,
          description: nextCmd.description || description,
          before: beforeSnap,
          after: nextCmd.metadata?.after || {},
          selectionBefore,
          selectionAfter: nextCmd.selectionAfter,
          metadata: {
            ...metadata,
            ...(nextCmd.metadata || {}),
            before: beforeSnap,
            after: nextCmd.metadata?.after || {},
          },
          coalesceKey,
          timestamp: nextCmd.timestamp,
        })
      : null,
    undo() {
      applyNodePatchSnapshots(documentEngine, beforeSnap, afterSnap);
    },
    redo() {
      applyNodePatchSnapshots(documentEngine, afterSnap, beforeSnap);
    },
  });
}

/**
 * Create a command representing creation or duplication of one or more subtrees.
 * Undo deletes the inserted root nodes; Redo recreates them with exact IDs & sibling order.
 */
export function createInsertSubtreeCommand({
  documentEngine,
  type = HISTORY_COMMAND_TYPES.CREATE_NODE,
  description,
  subtrees,
  selectionBefore = null,
  selectionAfter = null,
  metadata = {},
}) {
  if (!documentEngine) {
    throw new HistoryError('INVALID_ENGINE', 'createInsertSubtreeCommand requires documentEngine.');
  }
  const snapList = cloneHistoryValue(Array.isArray(subtrees) ? subtrees.filter(Boolean) : [subtrees].filter(Boolean));
  const affectedNodeIds = collectSubtreeSnapshotIds(snapList);

  return createHistoryCommand({
    type,
    description,
    affectedNodeIds,
    selectionBefore,
    selectionAfter,
    metadata: {
      ...metadata,
      structureChanged: true,
    },
    undo() {
      for (let i = snapList.length - 1; i >= 0; i -= 1) {
        const rootId = snapList[i].rootId;
        if (documentEngine.getNode(rootId)) {
          documentEngine.deleteNode(rootId);
        }
      }
    },
    redo() {
      restoreSubtreeSnapshots(documentEngine, snapList);
    },
  });
}

/**
 * Create a command representing deletion of one or more subtrees.
 * Undo restores exact IDs, hierarchy, and sibling order; Redo deletes them again.
 */
export function createDeleteSubtreeCommand({
  documentEngine,
  type = HISTORY_COMMAND_TYPES.DELETE_NODES,
  description,
  subtrees,
  selectionBefore = null,
  selectionAfter = null,
  metadata = {},
}) {
  if (!documentEngine) {
    throw new HistoryError('INVALID_ENGINE', 'createDeleteSubtreeCommand requires documentEngine.');
  }
  const snapList = cloneHistoryValue(Array.isArray(subtrees) ? subtrees.filter(Boolean) : [subtrees].filter(Boolean));
  const affectedNodeIds = collectSubtreeSnapshotIds(snapList);

  return createHistoryCommand({
    type,
    description,
    affectedNodeIds,
    selectionBefore,
    selectionAfter,
    metadata: {
      ...metadata,
      structureChanged: true,
    },
    undo() {
      restoreSubtreeSnapshots(documentEngine, snapList);
    },
    redo() {
      for (let i = snapList.length - 1; i >= 0; i -= 1) {
        const rootId = snapList[i].rootId;
        if (documentEngine.getNode(rootId)) {
          documentEngine.deleteNode(rootId);
        }
      }
    },
  });
}

/**
 * Create a command for Layers reorder or reparent operations.
 */
export function createHierarchyMoveCommand({
  documentEngine,
  type,
  description,
  nodeId,
  oldParentId,
  oldIndex,
  newParentId,
  newIndex,
  selectionBefore = null,
  selectionAfter = null,
  metadata = {},
}) {
  if (!documentEngine || !nodeId) {
    throw new HistoryError('INVALID_COMMAND', 'createHierarchyMoveCommand requires documentEngine and nodeId.');
  }

  const resolvedType = type || (oldParentId === newParentId
    ? HISTORY_COMMAND_TYPES.REORDER_NODE
    : HISTORY_COMMAND_TYPES.REPARENT_NODE);

  return createHistoryCommand({
    type: resolvedType,
    description,
    affectedNodeIds: [nodeId],
    selectionBefore,
    selectionAfter,
    metadata: {
      ...metadata,
      structureChanged: true,
      oldParentId: oldParentId ?? null,
      oldIndex,
      newParentId: newParentId ?? null,
      newIndex,
    },
    undo() {
      if (!documentEngine.getNode(nodeId)) {
        throw new HistoryError('NODE_MISSING', `Cannot undo hierarchy move: node "${nodeId}" is missing.`, { nodeId });
      }
      if (oldParentId === newParentId) {
        documentEngine.reorderNode(nodeId, oldIndex);
      } else {
        documentEngine.reparentNode(nodeId, oldParentId ?? null, oldIndex);
      }
    },
    redo() {
      if (!documentEngine.getNode(nodeId)) {
        throw new HistoryError('NODE_MISSING', `Cannot redo hierarchy move: node "${nodeId}" is missing.`, { nodeId });
      }
      if (oldParentId === newParentId) {
        documentEngine.reorderNode(nodeId, newIndex);
      } else {
        documentEngine.reparentNode(nodeId, newParentId ?? null, newIndex);
      }
    },
  });
}

/**
 * Create a command for page-level mutations (e.g., backgroundColor, name, metadata).
 */
export function createPagePatchCommand({
  documentEngine,
  description,
  pageId,
  before,
  after,
  metadata = {},
}) {
  if (!documentEngine || !pageId) {
    throw new HistoryError('INVALID_COMMAND', 'createPagePatchCommand requires documentEngine and pageId.');
  }
  const beforeSnap = cloneHistoryValue(before || {});
  const afterSnap = cloneHistoryValue(after || {});

  return createHistoryCommand({
    type: HISTORY_COMMAND_TYPES.UPDATE_PAGE,
    description,
    affectedNodeIds: [],
    metadata: {
      ...metadata,
      pageId,
    },
    undo() {
      applyPagePatchSnapshot(documentEngine, pageId, beforeSnap);
    },
    redo() {
      applyPagePatchSnapshot(documentEngine, pageId, afterSnap);
    },
  });
}

/**
 * Create a command for document-level mutations (e.g., prototype flows in doc.metadata).
 */
export function createDocumentPatchCommand({
  documentEngine,
  type = HISTORY_COMMAND_TYPES.UPDATE_DOCUMENT,
  description,
  documentId,
  before,
  after,
  selectionBefore = null,
  selectionAfter = null,
  metadata = {},
}) {
  if (!documentEngine || !documentId) {
    throw new HistoryError('INVALID_COMMAND', 'createDocumentPatchCommand requires documentEngine and documentId.');
  }
  const beforeSnap = cloneHistoryValue(before || {});
  const afterSnap = cloneHistoryValue(after || {});

  return createHistoryCommand({
    type,
    description,
    affectedNodeIds: [],
    selectionBefore,
    selectionAfter,
    metadata: {
      ...metadata,
      documentId,
      before: beforeSnap,
      after: afterSnap,
    },
    undo() {
      applyDocumentPatchSnapshot(documentEngine, documentId, beforeSnap, afterSnap);
    },
    redo() {
      applyDocumentPatchSnapshot(documentEngine, documentId, afterSnap, beforeSnap);
    },
  });
}

/**
 * Compose multiple sequential commands into a single atomic history entry.
 * Undo executes in strict reverse order; Redo executes in forward order.
 */
export function createCompositeCommand({
  description,
  commands,
  selectionBefore = null,
  selectionAfter = null,
  metadata = {},
}) {
  const list = Array.isArray(commands) ? commands.filter(Boolean) : [];
  if (list.length === 0) {
    throw new HistoryError('INVALID_COMMAND', 'Composite command requires at least one sub-command.');
  }

  const affected = [];
  let structureChanged = false;
  let pageChanged = false;
  for (const cmd of list) {
    for (const id of cmd.affectedNodeIds || []) affected.push(id);
    if (cmd.metadata?.structureChanged) structureChanged = true;
    if (
      cmd.metadata?.pageChanged
      || cmd.type === HISTORY_COMMAND_TYPES.UPDATE_PAGE
      || cmd.type === HISTORY_COMMAND_TYPES.ADD_PAGE
      || cmd.type === HISTORY_COMMAND_TYPES.RENAME_PAGE
      || cmd.type === HISTORY_COMMAND_TYPES.DELETE_PAGE
      || cmd.type === HISTORY_COMMAND_TYPES.DUPLICATE_PAGE
      || cmd.type === HISTORY_COMMAND_TYPES.REORDER_PAGES
    ) {
      pageChanged = true;
    }
  }

  return createHistoryCommand({
    type: HISTORY_COMMAND_TYPES.COMPOSITE,
    description: description || list[0].description,
    affectedNodeIds: affected,
    selectionBefore: selectionBefore ?? list[0].selectionBefore,
    selectionAfter: selectionAfter ?? list[list.length - 1].selectionAfter,
    metadata: {
      ...metadata,
      structureChanged,
      pageChanged,
      commandCount: list.length,
    },
    execute() {
      for (const cmd of list) cmd.execute();
    },
    undo() {
      for (let i = list.length - 1; i >= 0; i -= 1) {
        list[i].undo();
      }
    },
    redo() {
      for (let i = 0; i < list.length; i += 1) {
        list[i].redo();
      }
    },
  });
}
