export {
  DEFAULT_HISTORY_LIMIT,
  DEFAULT_NUDGE_COALESCE_MS,
  HISTORY_COMMAND_TYPES,
  HISTORY_INFO,
  PATCHABLE_NODE_FIELDS,
} from './historyConstants.js';

export { HistoryError } from './historyErrors.js';

export {
  applyDocumentPatchSnapshot,
  applyNodePatchSnapshots,
  applyPagePatchSnapshot,
  areHistoryValuesEqual,
  captureDocumentPatchSnapshot,
  captureNodePatchSnapshots,
  capturePagePatchSnapshot,
  captureSubtreeSnapshot,
  cloneHistoryValue,
  collectSubtreeSnapshotIds,
  convertPropertySnapshotToPatches,
  filterRootNodeIds,
  getNodeSiblingIndex,
  hasPatchSnapshotChanges,
  restoreSubtreeSnapshots,
} from './historySnapshots.js';

export {
  createCompositeCommand,
  createDeleteSubtreeCommand,
  createDocumentPatchCommand,
  createHierarchyMoveCommand,
  createHistoryCommand,
  createInsertSubtreeCommand,
  createNodePatchCommand,
  createPagePatchCommand,
} from './historyCommand.js';

export { createTransactionController } from './historyTransaction.js';
export { createHistoryManager } from './historyManager.js';

export {
  recordCreateNode,
  recordDeletedSubtrees,
  recordDocumentPatchIfChanged,
  recordDuplicateNode,
  recordHierarchyChange,
  recordNodePatchIfChanged,
  recordPagePatchIfChanged,
  recordPasteNodes,
} from './historyIntegration.js';
