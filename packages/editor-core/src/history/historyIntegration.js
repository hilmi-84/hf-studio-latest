import { HISTORY_COMMAND_TYPES } from './historyConstants.js';
import {
  createDeleteSubtreeCommand,
  createDocumentPatchCommand,
  createHierarchyMoveCommand,
  createInsertSubtreeCommand,
  createNodePatchCommand,
  createPagePatchCommand,
} from './historyCommand.js';
import {
  areHistoryValuesEqual,
  captureDocumentPatchSnapshot,
  captureNodePatchSnapshots,
  captureSubtreeSnapshot,
  convertPropertySnapshotToPatches,
  hasPatchSnapshotChanges,
} from './historySnapshots.js';

/**
 * Record an already-applied node patch mutation only if a real document change occurred.
 */
export function recordNodePatchIfChanged({
  historyManager,
  documentEngine,
  type = HISTORY_COMMAND_TYPES.UPDATE_PROPERTY,
  description,
  before,
  after,
  selectionBefore = null,
  selectionAfter = null,
  metadata = {},
  coalesceKey = null,
}) {
  if (!historyManager || historyManager.isApplying?.()) return null;
  const beforePatches = convertPropertySnapshotToPatches(before);
  const afterPatches = convertPropertySnapshotToPatches(after);
  if (!hasPatchSnapshotChanges(beforePatches, afterPatches)) return null;

  const cmd = createNodePatchCommand({
    documentEngine,
    type,
    description,
    before: beforePatches,
    after: afterPatches,
    selectionBefore,
    selectionAfter,
    metadata,
    coalesceKey,
  });

  return historyManager.record(cmd, { coalesce: Boolean(coalesceKey) });
}

/**
 * Record a completed node creation (shape draw, frame, section, or text create+edit).
 */
export function recordCreateNode({
  historyManager,
  documentEngine,
  nodeId,
  description = 'Create layer',
  selectionBefore = null,
  selectionAfter = null,
}) {
  if (!historyManager || historyManager.isApplying?.()) return null;
  const snap = captureSubtreeSnapshot(documentEngine, nodeId);
  if (!snap) return null;

  const cmd = createInsertSubtreeCommand({
    documentEngine,
    type: HISTORY_COMMAND_TYPES.CREATE_NODE,
    description,
    subtrees: [snap],
    selectionBefore,
    selectionAfter: selectionAfter ?? [nodeId],
  });
  return historyManager.record(cmd, { coalesce: false });
}

/**
 * Record a completed single or multi-node duplication as one atomic history command.
 */
export function recordDuplicateNode({
  historyManager,
  documentEngine,
  clonedNodeId = null,
  clonedNodeIds = null,
  description = 'Duplicate layer',
  selectionBefore = null,
  selectionAfter = null,
}) {
  if (!historyManager || historyManager.isApplying?.()) return null;
  const targetIds = Array.isArray(clonedNodeIds) && clonedNodeIds.length > 0
    ? clonedNodeIds
    : (clonedNodeId ? [clonedNodeId] : []);
  const subtrees = targetIds
    .map((id) => captureSubtreeSnapshot(documentEngine, id))
    .filter(Boolean);
  if (subtrees.length === 0) return null;

  const cmd = createInsertSubtreeCommand({
    documentEngine,
    type: HISTORY_COMMAND_TYPES.DUPLICATE_NODE,
    description,
    subtrees,
    selectionBefore,
    selectionAfter: selectionAfter ?? targetIds,
  });
  return historyManager.record(cmd, { coalesce: false });
}

/**
 * Record a completed clipboard paste operation as one atomic history command.
 */
export function recordPasteNodes({
  historyManager,
  documentEngine,
  pastedNodeIds,
  description = 'Paste layers',
  selectionBefore = null,
  selectionAfter = null,
}) {
  if (!historyManager || historyManager.isApplying?.()) return null;
  const targetIds = Array.isArray(pastedNodeIds) ? pastedNodeIds.filter(Boolean) : [];
  const subtrees = targetIds
    .map((id) => captureSubtreeSnapshot(documentEngine, id))
    .filter(Boolean);
  if (subtrees.length === 0) return null;

  const label = description || (subtrees.length > 1 ? `Paste ${subtrees.length} layers` : `Paste ${subtrees[0].tree?.node?.name || 'layer'}`);
  const cmd = createInsertSubtreeCommand({
    documentEngine,
    type: HISTORY_COMMAND_TYPES.PASTE_NODES,
    description: label,
    subtrees,
    selectionBefore,
    selectionAfter: selectionAfter ?? targetIds,
  });
  return historyManager.record(cmd, { coalesce: false });
}

/**
 * Record deletion of captured subtree snapshots.
 */
export function recordDeletedSubtrees({
  historyManager,
  documentEngine,
  subtrees,
  description,
  selectionBefore = null,
  selectionAfter = [],
}) {
  if (!historyManager || historyManager.isApplying?.()) return null;
  const list = Array.isArray(subtrees) ? subtrees.filter(Boolean) : [];
  if (list.length === 0) return null;

  const label = description || (list.length > 1 ? `Delete ${list.length} layers` : `Delete ${list[0].tree?.node?.name || 'layer'}`);
  const cmd = createDeleteSubtreeCommand({
    documentEngine,
    type: HISTORY_COMMAND_TYPES.DELETE_NODES,
    description: label,
    subtrees: list,
    selectionBefore,
    selectionAfter,
  });
  return historyManager.record(cmd, { coalesce: false });
}

/**
 * Record a Layers reorder or reparent operation.
 */
export function recordHierarchyChange({
  historyManager,
  documentEngine,
  nodeId,
  oldParentId,
  oldIndex,
  newParentId,
  newIndex,
  description,
  selectionBefore = null,
  selectionAfter = null,
}) {
  if (!historyManager || historyManager.isApplying?.()) return null;
  if (oldParentId === newParentId && oldIndex === newIndex) return null;

  const isReorder = oldParentId === newParentId;
  const cmd = createHierarchyMoveCommand({
    documentEngine,
    type: isReorder ? HISTORY_COMMAND_TYPES.REORDER_NODE : HISTORY_COMMAND_TYPES.REPARENT_NODE,
    description: description || (isReorder ? 'Reorder layer' : 'Reparent layer'),
    nodeId,
    oldParentId,
    oldIndex,
    newParentId,
    newIndex,
    selectionBefore,
    selectionAfter,
  });
  return historyManager.record(cmd, { coalesce: false });
}

/**
 * Record a page-level property change if meaningful.
 */
export function recordPagePatchIfChanged({
  historyManager,
  documentEngine,
  pageId,
  before,
  after,
  description = 'Change page background',
}) {
  if (!historyManager || historyManager.isApplying?.()) return null;
  if (!before || !after || areHistoryValuesEqual(before, after)) return null;

  const cmd = createPagePatchCommand({
    documentEngine,
    description,
    pageId,
    before,
    after,
  });
  return historyManager.record(cmd, { coalesce: false });
}

/**
 * Record a document-level metadata/property change if meaningful.
 */
export function recordDocumentPatchIfChanged({
  historyManager,
  documentEngine,
  documentId,
  type = HISTORY_COMMAND_TYPES.UPDATE_DOCUMENT,
  description = 'Update prototype flows',
  before,
  after,
  selectionBefore = null,
  selectionAfter = null,
  metadata = {},
}) {
  if (!historyManager || historyManager.isApplying?.()) return null;
  if (!before || !after || areHistoryValuesEqual(before, after)) return null;

  const cmd = createDocumentPatchCommand({
    documentEngine,
    type,
    description,
    documentId,
    before,
    after,
    selectionBefore,
    selectionAfter,
    metadata,
  });
  return historyManager.record(cmd, { coalesce: false });
}

/**
 * Capture minimal node snapshots for property/transform diffing before a gesture starts.
 */
export { captureDocumentPatchSnapshot, captureNodePatchSnapshots };
