import { NODE_TYPES, cloneValue } from '../../../document-engine/src/constants.js';
import { normalizeOverrides } from '../../../document-engine/src/components.js';
import { HISTORY_COMMAND_TYPES } from '../history/historyConstants.js';
import {
  createCompositeCommand,
  createHistoryCommand,
  createNodePatchCommand,
} from '../history/historyCommand.js';
import {
  captureNodePatchSnapshots,
  captureSubtreeSnapshot,
  cloneHistoryValue,
  restoreSubtreeSnapshots,
} from '../history/historySnapshots.js';
import {
  ComponentOperationError,
  buildDetachedCommandForInstance,
  inspectLayerDeletionImpact,
} from '../components/componentOperations.js';

export class PageOperationError extends Error {
  constructor(code, message, details = {}) {
    super(message);
    this.name = 'PageOperationError';
    this.code = code;
    this.details = details;
  }
}

/**
 * Validate a proposed Page name. Rejects non-string or blank/whitespace names.
 *
 * @param {unknown} rawName
 * @returns {{ valid: boolean, name: string, reason: string | null }}
 */
export function validatePageName(rawName) {
  if (typeof rawName !== 'string') {
    return { valid: false, name: '', reason: 'Page name must be text' };
  }
  const trimmed = rawName.trim();
  if (!trimmed) {
    return { valid: false, name: '', reason: 'Page name cannot be empty' };
  }
  return { valid: true, name: trimmed, reason: null };
}

/**
 * Generate a consistent, unique default Page name (`Page 1`, `Page 2`, ...).
 *
 * @param {Record<string, any>} documentEngine
 * @param {string} documentId
 * @returns {string}
 */
export function getNextDefaultPageName(documentEngineOrNames, documentId) {
  let existingNames;
  let count = 0;
  let maxNum = 0;
  if (Array.isArray(documentEngineOrNames)) {
    existingNames = new Set(documentEngineOrNames.map((n) => String(n || '').trim().toLowerCase()));
    count = documentEngineOrNames.length;
    for (const raw of documentEngineOrNames) {
      const match = String(raw || '').trim().match(/^page\s+(\d+)$/i);
      if (match) maxNum = Math.max(maxNum, parseInt(match[1], 10));
    }
  } else {
    const doc = documentEngineOrNames?.getDocument?.(documentId);
    if (!doc) return 'Page 1';
    existingNames = new Set(
      (doc.pageIds || [])
        .map((pid) => documentEngineOrNames.getPage(pid)?.name?.trim().toLowerCase())
        .filter(Boolean),
    );
    count = (doc.pageIds || []).length;
    for (const pid of doc.pageIds || []) {
      const name = documentEngineOrNames.getPage(pid)?.name || '';
      const match = name.trim().match(/^page\s+(\d+)$/i);
      if (match) maxNum = Math.max(maxNum, parseInt(match[1], 10));
    }
  }
  let num = Math.max(1, count + 1, maxNum + 1);
  while (existingNames.has(`page ${num}`)) {
    num += 1;
  }
  return `Page ${num}`;
}

/**
 * Generate a unique duplicate name for a Page (`Name (Copy)`, `Name (Copy 2)`, ...).
 */
export function getNextDuplicatePageName(documentEngineOrSource, documentIdOrNames, maybeSource) {
  let base;
  let existingNames;
  if (typeof documentEngineOrSource === 'string') {
    base = documentEngineOrSource.trim() || 'Page';
    const namesList = Array.isArray(documentIdOrNames) ? documentIdOrNames : [];
    existingNames = new Set(namesList.map((n) => String(n || '').trim().toLowerCase()));
  } else {
    base = String(maybeSource || 'Page').trim() || 'Page';
    const doc = documentEngineOrSource?.getDocument?.(documentIdOrNames);
    existingNames = new Set(
      (doc?.pageIds || [])
        .map((pid) => documentEngineOrSource.getPage(pid)?.name?.trim().toLowerCase())
        .filter(Boolean),
    );
  }
  const firstCandidate = `${base} (Copy)`;
  if (!existingNames.has(firstCandidate.toLowerCase())) {
    return firstCandidate;
  }
  let n = 2;
  while (existingNames.has(`${base} (Copy ${n})`.toLowerCase())) {
    n += 1;
  }
  return `${base} (Copy ${n})`;
}

function getSelectionIds(selectionEngine) {
  return selectionEngine?.getSelectedNodeIds?.() ? [...selectionEngine.getSelectedNodeIds()] : [];
}

function restoreSelectionOnPage(selectionEngine, documentEngine, targetIds) {
  if (!selectionEngine) return;
  const doc = selectionEngine.getState?.() ? documentEngine.getDocument(selectionEngine.getState().documentId) : null;
  const activePageId = doc?.activePageId || null;
  const valid = (targetIds || []).filter((id) => {
    const node = documentEngine?.getNode?.(id);
    return Boolean(node && (!activePageId || node.pageId === activePageId));
  });
  if (valid.length > 0 && typeof selectionEngine.selectMultiple === 'function') {
    selectionEngine.selectMultiple(valid);
  } else if (typeof selectionEngine.clear === 'function') {
    selectionEngine.clear();
  }
}

function listAllInstancesInDocument(documentEngine, documentId) {
  const doc = documentEngine.getDocument(documentId);
  if (!doc) return [];
  const results = [];
  for (const pid of doc.pageIds || []) {
    const flat = documentEngine.flattenNodeTree(pid);
    for (const item of flat) {
      if (item?.node?.type === NODE_TYPES.INSTANCE) {
        results.push(item.node);
      }
    }
  }
  return results;
}

/**
 * Create a new Page with Undo/Redo support and immediately activate it by default.
 */
export function createPageWithHistory({
  documentEngine,
  documentId,
  name,
  backgroundColor,
  setActive = true,
  historyManager = null,
  selectionEngine = null,
} = {}) {
  if (!documentEngine || !documentId) {
    throw new PageOperationError('INVALID_ARGS', 'documentEngine and documentId are required.');
  }
  const docBefore = documentEngine.getDocument(documentId);
  if (!docBefore) {
    throw new PageOperationError('DOCUMENT_NOT_FOUND', `Document "${documentId}" does not exist.`);
  }

  let resolvedName;
  if (name !== undefined) {
    const check = validatePageName(name);
    if (!check.valid) {
      throw new PageOperationError('INVALID_PAGE_NAME', check.reason);
    }
    resolvedName = check.name;
  } else {
    resolvedName = getNextDefaultPageName(documentEngine, documentId);
  }

  const prevActivePageId = docBefore.activePageId;
  const selectionBefore = getSelectionIds(selectionEngine);
  const insertIndex = docBefore.pageIds.length;

  const created = documentEngine.createPage(documentId, {
    name: resolvedName,
    backgroundColor,
    setActive: Boolean(setActive),
  });

  if (setActive) {
    selectionEngine?.handlePageChange?.();
  }

  const docAfter = documentEngine.getDocument(documentId);
  const nextActivePageId = docAfter?.activePageId ?? created.id;

  const cmd = createHistoryCommand({
    type: HISTORY_COMMAND_TYPES.ADD_PAGE,
    description: `Add "${created.name}"`,
    affectedNodeIds: [],
    selectionBefore,
    selectionAfter: setActive ? [] : selectionBefore,
    metadata: {
      pageChanged: true,
      structureChanged: Boolean(setActive),
      pageId: created.id,
      prevActivePageId,
      nextActivePageId,
    },
    undo() {
      if (documentEngine.getPage(created.id)) {
        documentEngine.deletePage(created.id);
      }
      if (prevActivePageId && documentEngine.getPage(prevActivePageId)) {
        documentEngine.setActivePage(documentId, prevActivePageId);
      }
      restoreSelectionOnPage(selectionEngine, documentEngine, selectionBefore);
    },
    redo() {
      if (!documentEngine.getPage(created.id)) {
        documentEngine.createPage(documentId, {
          id: created.id,
          name: created.name,
          backgroundColor: created.backgroundColor,
          metadata: cloneHistoryValue(created.metadata || {}),
          index: insertIndex,
          setActive: Boolean(setActive),
        });
      }
      if (setActive && documentEngine.getPage(nextActivePageId)) {
        documentEngine.setActivePage(documentId, nextActivePageId);
        selectionEngine?.handlePageChange?.();
      }
    },
  });

  if (historyManager && !historyManager.isApplying?.()) {
    historyManager.record(cmd, { coalesce: false });
  }

  return {
    page: created,
    previousActivePageId: prevActivePageId,
    command: cmd,
  };
}

/**
 * Rename a Page with validation & Undo/Redo support.
 */
export function renamePageWithHistory({
  documentEngine,
  pageId,
  name,
  historyManager = null,
} = {}) {
  if (!documentEngine || !pageId) {
    throw new PageOperationError('INVALID_ARGS', 'documentEngine and pageId are required.');
  }
  const page = documentEngine.getPage(pageId);
  if (!page) {
    throw new PageOperationError('PAGE_NOT_FOUND', `Page "${pageId}" does not exist.`);
  }
  const validation = validatePageName(name);
  if (!validation.valid) {
    throw new PageOperationError('INVALID_PAGE_NAME', validation.reason);
  }
  if (validation.name === page.name) {
    return { page, changed: false, command: null };
  }

  const prevName = page.name;
  const updated = documentEngine.renamePage(pageId, validation.name);

  const cmd = createHistoryCommand({
    type: HISTORY_COMMAND_TYPES.RENAME_PAGE,
    description: `Rename page to "${updated.name}"`,
    affectedNodeIds: [],
    metadata: {
      pageChanged: true,
      pageId,
      beforeName: prevName,
      afterName: updated.name,
    },
    undo() {
      documentEngine.renamePage(pageId, prevName);
    },
    redo() {
      documentEngine.renamePage(pageId, updated.name);
    },
  });

  if (historyManager && !historyManager.isApplying?.()) {
    historyManager.record(cmd, { coalesce: false });
  }

  return { page: updated, changed: true, command: cmd };
}

/**
 * Duplicate a Page cleanly (two-pass Component/Instance remap + deep cloned content) with Undo/Redo.
 */
export function duplicatePageWithHistory({
  documentEngine,
  documentId,
  pageId,
  setActive = true,
  historyManager = null,
  selectionEngine = null,
} = {}) {
  if (!documentEngine || !documentId || !pageId) {
    throw new PageOperationError('INVALID_ARGS', 'documentEngine, documentId, and pageId are required.');
  }
  const docBefore = documentEngine.getDocument(documentId);
  const sourcePage = documentEngine.getPage(pageId);
  if (!docBefore || !sourcePage || sourcePage.documentId !== documentId) {
    throw new PageOperationError('PAGE_NOT_FOUND', `Page "${pageId}" does not exist in document "${documentId}".`);
  }

  const prevActivePageId = docBefore.activePageId;
  const selectionBefore = getSelectionIds(selectionEngine);
  const copyName = getNextDuplicatePageName(documentEngine, documentId, sourcePage.name);

  const duplicated = documentEngine.duplicatePage(pageId, {
    name: copyName,
    setActive: Boolean(setActive),
  });

  const validation = documentEngine.validateDocument(documentId);
  if (!validation.valid) {
    try {
      documentEngine.deletePage(duplicated.id);
      if (prevActivePageId && documentEngine.getPage(prevActivePageId)) {
        documentEngine.setActivePage(documentId, prevActivePageId);
      }
    } catch {}
    throw new PageOperationError(
      'DUPLICATE_PAGE_INVALID',
      validation.errors?.[0]?.message || 'Duplicated page failed document validation.',
      { errors: validation.errors },
    );
  }

  if (setActive) {
    selectionEngine?.handlePageChange?.();
  }

  const docAfter = documentEngine.getDocument(documentId);
  const insertIndex = docAfter.pageIds.indexOf(duplicated.id);
  const rootSnapshots = (duplicated.rootNodeIds || [])
    .map((rootId) => captureSubtreeSnapshot(documentEngine, rootId))
    .filter(Boolean);
  const nextActivePageId = docAfter.activePageId;

  const cmd = createHistoryCommand({
    type: HISTORY_COMMAND_TYPES.DUPLICATE_PAGE,
    description: `Duplicate "${sourcePage.name}"`,
    affectedNodeIds: [],
    selectionBefore,
    selectionAfter: setActive ? [] : selectionBefore,
    metadata: {
      pageChanged: true,
      structureChanged: Boolean(setActive),
      sourcePageId: pageId,
      pageId: duplicated.id,
      prevActivePageId,
      nextActivePageId,
    },
    undo() {
      if (documentEngine.getPage(duplicated.id)) {
        documentEngine.deletePage(duplicated.id);
      }
      if (prevActivePageId && documentEngine.getPage(prevActivePageId)) {
        documentEngine.setActivePage(documentId, prevActivePageId);
      }
      restoreSelectionOnPage(selectionEngine, documentEngine, selectionBefore);
    },
    redo() {
      if (!documentEngine.getPage(duplicated.id)) {
        documentEngine.createPage(documentId, {
          id: duplicated.id,
          name: duplicated.name,
          backgroundColor: duplicated.backgroundColor,
          metadata: cloneHistoryValue(duplicated.metadata || {}),
          index: insertIndex >= 0 ? insertIndex : undefined,
          setActive: Boolean(setActive),
        });
        if (rootSnapshots.length > 0) {
          restoreSubtreeSnapshots(documentEngine, rootSnapshots);
        }
      }
      if (nextActivePageId && documentEngine.getPage(nextActivePageId)) {
        documentEngine.setActivePage(documentId, nextActivePageId);
        if (setActive) selectionEngine?.handlePageChange?.();
      }
    },
  });

  if (historyManager && !historyManager.isApplying?.()) {
    historyManager.record(cmd, { coalesce: false });
  }

  return {
    page: documentEngine.getPage(duplicated.id),
    command: cmd,
  };
}

/**
 * Reorder pages inside a document with Undo/Redo support.
 */
export function reorderPagesWithHistory({
  documentEngine,
  documentId,
  orderedPageIds,
  historyManager = null,
} = {}) {
  if (!documentEngine || !documentId || !Array.isArray(orderedPageIds)) {
    throw new PageOperationError('INVALID_ARGS', 'documentEngine, documentId, and orderedPageIds are required.');
  }
  const docBefore = documentEngine.getDocument(documentId);
  if (!docBefore) {
    throw new PageOperationError('DOCUMENT_NOT_FOUND', `Document "${documentId}" does not exist.`);
  }
  const prevOrder = [...docBefore.pageIds];
  if (
    prevOrder.length === orderedPageIds.length
    && prevOrder.every((pid, idx) => pid === orderedPageIds[idx])
  ) {
    return { changed: false, pageIds: prevOrder, command: null };
  }

  const nextDoc = documentEngine.reorderPages(documentId, orderedPageIds);
  const nextOrder = [...nextDoc.pageIds];

  const cmd = createHistoryCommand({
    type: HISTORY_COMMAND_TYPES.REORDER_PAGES,
    description: 'Reorder pages',
    affectedNodeIds: [],
    metadata: {
      pageChanged: true,
      prevOrder,
      nextOrder,
    },
    undo() {
      documentEngine.reorderPages(documentId, prevOrder);
    },
    redo() {
      documentEngine.reorderPages(documentId, nextOrder);
    },
  });

  if (historyManager && !historyManager.isApplying?.()) {
    historyManager.record(cmd, { coalesce: false });
  }

  return {
    changed: true,
    pageIds: nextOrder,
    command: cmd,
  };
}

/**
 * Inspect whether a Page can be deleted and whether deleting it impacts cross-page Component Instances.
 */
export function inspectPageDeletionImpact({
  documentEngine,
  documentId,
  pageId,
} = {}) {
  const doc = documentEngine?.getDocument?.(documentId);
  const page = documentEngine?.getPage?.(pageId);
  if (!doc || !page || page.documentId !== documentId) {
    return {
      exists: false,
      page: null,
      canDelete: false,
      cannotDeleteReason: 'Page not found.',
      totalPages: doc?.pageIds?.length || 0,
      pageNodeCount: 0,
      hasExternalInstances: false,
      componentImpact: {
        rootDeletes: [],
        deletingNodeIds: [],
        deletedComponents: [],
        externalInstances: [],
        affectedOverrideInstances: [],
      },
    };
  }

  const totalPages = doc.pageIds.length;
  if (totalPages <= 1) {
    return {
      exists: true,
      page,
      canDelete: false,
      cannotDeleteReason: 'Cannot delete the last remaining page.',
      totalPages,
      pageNodeCount: documentEngine.flattenNodeTree(pageId).length,
      hasExternalInstances: false,
      componentImpact: {
        rootDeletes: [],
        deletingNodeIds: [],
        deletedComponents: [],
        externalInstances: [],
        affectedOverrideInstances: [],
      },
    };
  }

  const componentImpact = inspectLayerDeletionImpact({
    documentEngine,
    documentId,
    nodeIds: page.rootNodeIds || [],
  });

  return {
    exists: true,
    page,
    canDelete: true,
    cannotDeleteReason: null,
    totalPages,
    pageNodeCount: documentEngine.flattenNodeTree(pageId).length,
    hasExternalInstances: componentImpact.externalInstances.length > 0,
    componentImpact,
  };
}

/**
 * Safely and atomically delete a Page:
 * - Forbids deleting the last remaining page.
 * - Detects cross-page Component -> Instance dependencies:
 *   - `mode: 'reject'`: throws `COMPONENT_IN_USE` without modifying the document.
 *   - `mode: 'detach'`: atomically detaches all surviving external Instances first, prunes invalidated overrides,
 *     captures full page & subtree snapshots, deletes the page, switches activePageId deterministically,
 *     and records a single atomic Undo/Redo composite command that restores everything intact.
 */
export function deletePageSafely({
  documentEngine,
  documentId,
  pageId,
  mode = 'reject',
  historyManager = null,
  selectionEngine = null,
} = {}) {
  if (!documentEngine || !documentId || !pageId) {
    throw new PageOperationError('INVALID_ARGS', 'documentEngine, documentId, and pageId are required.');
  }

  const inspection = inspectPageDeletionImpact({ documentEngine, documentId, pageId });
  if (!inspection.exists) {
    throw new PageOperationError('PAGE_NOT_FOUND', `Page "${pageId}" does not exist.`);
  }
  if (!inspection.canDelete) {
    throw new PageOperationError('CANNOT_DELETE_LAST_PAGE', inspection.cannotDeleteReason);
  }

  const impact = inspection.componentImpact;
  if (impact.externalInstances.length > 0 && mode !== 'detach') {
    const primaryComp = impact.deletedComponents[0];
    const count = impact.externalInstances.length;
    throw new ComponentOperationError(
      'COMPONENT_IN_USE',
      primaryComp
        ? `Page "${inspection.page.name}" contains Main Component "${primaryComp.name}" still used by ${count} instance${count === 1 ? '' : 's'} on other pages.`
        : `Page "${inspection.page.name}" contains components used by ${count} instance${count === 1 ? '' : 's'} on other pages.`,
      {
        pageId,
        deletedComponents: impact.deletedComponents,
        instanceCount: count,
        instances: impact.externalInstances,
      },
    );
  }

  const docBefore = documentEngine.getDocument(documentId);
  const pageBefore = documentEngine.getPage(pageId);
  const pageIndex = docBefore.pageIds.indexOf(pageId);
  const prevActivePageId = docBefore.activePageId;
  const fallbackActivePageId = prevActivePageId === pageId
    ? (docBefore.pageIds[pageIndex > 0 ? pageIndex - 1 : pageIndex + 1] ?? null)
    : prevActivePageId;
  const selectionBefore = getSelectionIds(selectionEngine);
  const executedCommands = [];
  const detachedIds = [];

  try {
    // Phase 1: Detach surviving external Instances on OTHER pages before removing Main Components
    if (impact.externalInstances.length > 0 && mode === 'detach') {
      for (const instInfo of impact.externalInstances) {
        if (!documentEngine.getNode(instInfo.id)) continue;
        const { detachedRootId, command } = buildDetachedCommandForInstance(
          documentEngine,
          instInfo.id,
          selectionEngine,
        );
        executedCommands.push(command);
        detachedIds.push(detachedRootId);
      }
    }

    // Phase 2: Prune stale overrides.nodes references on other surviving Instances
    const removedIdSet = new Set([
      ...impact.deletingNodeIds,
      ...impact.externalInstances.map((i) => i.id),
    ]);
    const survivingInstances = listAllInstancesInDocument(documentEngine, documentId);
    for (const inst of survivingInstances) {
      if (inst.pageId === pageId || removedIdSet.has(inst.id)) continue;
      const norm = normalizeOverrides(inst.overrides);
      const staleKeys = Object.keys(norm.nodes).filter((pathKey) =>
        pathKey.split('/').some((seg) => removedIdSet.has(seg)),
      );
      if (staleKeys.length === 0) continue;

      const before = captureNodePatchSnapshots(documentEngine, [inst.id], ['overrides']);
      const nextNodes = {};
      for (const [k, v] of Object.entries(norm.nodes)) {
        if (!staleKeys.includes(k)) nextNodes[k] = v;
      }
      documentEngine.updateNode(inst.id, {
        overrides: { root: cloneValue(norm.root), nodes: nextNodes },
      });
      const after = captureNodePatchSnapshots(documentEngine, [inst.id], ['overrides']);
      executedCommands.push(createNodePatchCommand({
        documentEngine,
        type: HISTORY_COMMAND_TYPES.UPDATE_PROPERTY,
        description: `Prune removed component overrides on "${inst.name}"`,
        before,
        after,
        selectionBefore,
        selectionAfter: [],
        metadata: { instanceId: inst.id, prunedKeys: staleKeys },
      }));
    }

    // Phase 3: Capture full page + root subtrees snapshot and delete the page
    const rootSnapshots = (pageBefore.rootNodeIds || [])
      .map((rootId) => captureSubtreeSnapshot(documentEngine, rootId))
      .filter(Boolean);
    const pageSnapshot = {
      id: pageBefore.id,
      name: pageBefore.name,
      backgroundColor: pageBefore.backgroundColor,
      metadata: cloneHistoryValue(pageBefore.metadata || {}),
      index: pageIndex >= 0 ? pageIndex : 0,
    };

    documentEngine.deletePage(pageId);
    if (fallbackActivePageId && documentEngine.getPage(fallbackActivePageId)) {
      documentEngine.setActivePage(documentId, fallbackActivePageId);
    }

    if (prevActivePageId === pageId) {
      selectionEngine?.handlePageChange?.();
    } else {
      restoreSelectionOnPage(selectionEngine, documentEngine, selectionBefore);
    }

    const deletePageCmd = createHistoryCommand({
      type: HISTORY_COMMAND_TYPES.DELETE_PAGE,
      description: `Delete "${pageSnapshot.name}"`,
      affectedNodeIds: [],
      selectionBefore,
      selectionAfter: prevActivePageId === pageId ? [] : selectionBefore,
      metadata: {
        pageChanged: true,
        structureChanged: true,
        pageId,
        deletedComponentIds: impact.deletedComponents.map((c) => c.componentId),
        detachedCount: detachedIds.length,
      },
      undo() {
        if (!documentEngine.getPage(pageSnapshot.id)) {
          documentEngine.createPage(documentId, {
            id: pageSnapshot.id,
            name: pageSnapshot.name,
            backgroundColor: pageSnapshot.backgroundColor,
            metadata: cloneHistoryValue(pageSnapshot.metadata || {}),
            index: pageSnapshot.index,
            setActive: false,
          });
          if (rootSnapshots.length > 0) {
            restoreSubtreeSnapshots(documentEngine, rootSnapshots);
          }
        }
        if (prevActivePageId && documentEngine.getPage(prevActivePageId)) {
          documentEngine.setActivePage(documentId, prevActivePageId);
        }
        restoreSelectionOnPage(selectionEngine, documentEngine, selectionBefore);
      },
      redo() {
        if (documentEngine.getPage(pageSnapshot.id)) {
          documentEngine.deletePage(pageSnapshot.id);
        }
        if (fallbackActivePageId && documentEngine.getPage(fallbackActivePageId)) {
          documentEngine.setActivePage(documentId, fallbackActivePageId);
        }
        if (prevActivePageId === pageId) {
          selectionEngine?.handlePageChange?.();
        }
      },
    });
    executedCommands.push(deletePageCmd);

    const finalCmd = executedCommands.length === 1
      ? executedCommands[0]
      : createCompositeCommand({
          description: detachedIds.length > 0
            ? `Detach ${detachedIds.length} & delete "${pageSnapshot.name}"`
            : `Delete "${pageSnapshot.name}"`,
          commands: executedCommands,
          selectionBefore,
          selectionAfter: prevActivePageId === pageId ? [] : selectionBefore,
          metadata: {
            pageChanged: true,
            structureChanged: true,
            pageAction: HISTORY_COMMAND_TYPES.DELETE_PAGE,
            pageId,
            detachedCount: detachedIds.length,
          },
        });

    if (historyManager && !historyManager.isApplying?.()) {
      historyManager.record(finalCmd, { coalesce: false });
    }

    return {
      deleted: true,
      deletedPageId: pageId,
      activePageId: documentEngine.getDocument(documentId)?.activePageId ?? fallbackActivePageId,
      activePageChanged: prevActivePageId === pageId,
      detachedIds,
      detachedCount: detachedIds.length,
      command: finalCmd,
    };
  } catch (err) {
    for (let i = executedCommands.length - 1; i >= 0; i -= 1) {
      try {
        executedCommands[i].undo();
      } catch {}
    }
    restoreSelectionOnPage(selectionEngine, documentEngine, selectionBefore);
    throw err;
  }
}
