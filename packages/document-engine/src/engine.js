import {
  DOCUMENT_SCHEMA_VERSION,
  DocumentEngineError,
  NODE_TYPES,
  cloneValue,
  generateId,
  isContainerNodeType,
  isValidNodeType,
} from './constants.js';
import {
  assertFiniteNumber,
  assertNonEmptyString,
  assertPlainObject,
  validateStoreDocument,
} from './validation.js';
import {
  deserializeDocument,
  exportPageNodesJson,
  importPageNodesJson,
  migrateDocumentSchema,
  serializeDocument,
  validateSerializedDocument,
} from './serialization.js';
import {
  normalizeTextData,
  normalizeTextFills,
} from '../../text-engine/src/index.js';
import {
  normalizeVectorPath,
  validateVectorPath,
} from '../../graphics-engine/src/index.js';
import {
  collectReferencedComponentIdsInSubtree,
  findEnclosingComponentInStore,
  findInstancesOfComponentInStore,
  findMainComponentByIdInStore,
  generateComponentId,
  listComponentsInStore,
  normalizeComponentMeta,
  normalizeOverrides,
  remapOverrideNodePaths,
  resolveInstanceTreeInStore,
  resolveInstanceTreeReadonlyInStore,
  wouldCreateComponentCycleInStore,
} from './components.js';
import {
  bumpStoreRevision,
  getComponentDefRevisionInStore,
  getDocumentRevisionInStore,
  getPageRevisionInStore,
  getReadonlyDocumentInStore,
  getReadonlyFlatNodeTreeInStore,
  getReadonlyNodeInStore,
  getReadonlyNodeTreeInStore,
  getReadonlyPageInStore,
  invalidateDocumentCaches,
  removeCachedNodesFromStore,
} from './storeCache.js';

function createStoreObject() {
  return {
    documentsById: new Map(),
    pagesById: new Map(),
    nodesById: new Map(),
  };
}

function resolveStore(store) {
  return store && store.documentsById && store.pagesById && store.nodesById ? store : null;
}

function touchDocument(store, documentId, timestamp) {
  const doc = store.documentsById.get(documentId);
  if (doc) doc.updatedAt = timestamp;
}

function isDescendant(store, candidateId, ancestorId) {
  let cursorId = candidateId;
  const visited = new Set();
  while (cursorId) {
    if (cursorId === ancestorId) return true;
    if (visited.has(cursorId)) break;
    visited.add(cursorId);
    const current = store.nodesById.get(cursorId);
    cursorId = current?.parentId ?? null;
  }
  return false;
}

function removeSubtree(store, nodeId, removedIds = null) {
  const node = store.nodesById.get(nodeId);
  if (!node) return;
  for (const childId of [...node.childIds]) {
    removeSubtree(store, childId, removedIds);
  }
  store.nodesById.delete(nodeId);
  if (removedIds) removedIds.push(nodeId);
}

/* =========================================================
   Document Operations
   ========================================================= */

/**
 * Create a normalized document record in the store.
 */
export function createDocument(store, options = {}) {
  const s = resolveStore(store);
  if (!s) throw new DocumentEngineError('INVALID_STORE', 'Valid Document Engine store is required.');

  const id = options.id ? assertNonEmptyString(options.id, 'document.id', 'INVALID_ID') : generateId('doc');
  if (s.documentsById.has(id)) {
    throw new DocumentEngineError('DUPLICATE_ID', `Document "${id}" already exists.`, { id });
  }

  const name = options.name !== undefined ? assertNonEmptyString(options.name, 'document.name') : 'Untitled';
  const now = options.createdAt ?? Date.now();
  const metadata = options.metadata ? cloneValue(assertPlainObject(options.metadata, 'document.metadata')) : {};

  const doc = {
    id,
    name,
    schemaVersion: DOCUMENT_SCHEMA_VERSION,
    activePageId: null,
    pageIds: [],
    metadata,
    createdAt: now,
    updatedAt: options.updatedAt ?? now,
  };

  s.documentsById.set(id, doc);
  bumpStoreRevision(s, { docId: id });
  return cloneValue(doc);
}

/**
 * Retrieve a cloned document record by ID.
 */
export function getDocument(store, documentId) {
  const s = resolveStore(store);
  if (!s) return null;
  const doc = s.documentsById.get(documentId);
  return doc ? cloneValue(doc) : null;
}

/**
 * Update document properties safely.
 */
export function updateDocument(store, documentId, patch = {}) {
  const s = resolveStore(store);
  const doc = s?.documentsById.get(documentId);
  if (!doc) {
    throw new DocumentEngineError('DOCUMENT_NOT_FOUND', `Document "${documentId}" does not exist.`, { documentId });
  }
  assertPlainObject(patch, 'document.patch');

  if (patch.name !== undefined) {
    doc.name = assertNonEmptyString(patch.name, 'document.name');
  }
  if (patch.metadata !== undefined) {
    const incomingMeta = cloneValue(assertPlainObject(patch.metadata, 'document.metadata'));
    const nextMeta = { ...doc.metadata };
    for (const [metaKey, metaValue] of Object.entries(incomingMeta)) {
      if (metaValue === undefined) {
        delete nextMeta[metaKey];
      } else {
        nextMeta[metaKey] = metaValue;
      }
    }
    doc.metadata = nextMeta;
  }
  if (patch.activePageId !== undefined) {
    setActivePage(s, documentId, patch.activePageId);
  }
  doc.updatedAt = Date.now();
  bumpStoreRevision(s, { docId: documentId });
  return cloneValue(doc);
}

/**
 * Rename a document.
 */
export function renameDocument(store, documentId, name) {
  return updateDocument(store, documentId, { name });
}

/**
 * Delete a document and all owned pages and nodes.
 */
export function deleteDocument(store, documentId) {
  const s = resolveStore(store);
  const doc = s?.documentsById.get(documentId);
  if (!doc) {
    throw new DocumentEngineError('DOCUMENT_NOT_FOUND', `Document "${documentId}" does not exist.`, { documentId });
  }

  const removedPageIds = [];
  const removedNodeIds = [];
  for (const pageId of [...doc.pageIds]) {
    const page = s.pagesById.get(pageId);
    if (page) {
      for (const rootId of [...page.rootNodeIds]) {
        removeSubtree(s, rootId, removedNodeIds);
      }
      s.pagesById.delete(pageId);
      removedPageIds.push(pageId);
    }
  }
  for (const [nodeId, node] of s.nodesById.entries()) {
    if (node.documentId === documentId) {
      s.nodesById.delete(nodeId);
      removedNodeIds.push(nodeId);
    }
  }
  s.documentsById.delete(documentId);
  invalidateDocumentCaches(s, documentId, { removedPageIds, removedNodeIds });
  return { deleted: true, id: documentId };
}

/**
 * Validate a document and its full hierarchy.
 */
export function validateDocument(store, documentId) {
  const s = resolveStore(store);
  if (!s) {
    return { valid: false, errors: ['Valid Document Engine store is required.'] };
  }
  return validateStoreDocument(s, documentId);
}

/**
 * Clone an existing document, all of its pages, and its entire node tree with fresh IDs.
 */
export function cloneDocument(store, documentId, options = {}) {
  const s = resolveStore(store);
  const sourceDoc = s?.documentsById.get(documentId);
  if (!sourceDoc) {
    throw new DocumentEngineError('DOCUMENT_NOT_FOUND', `Document "${documentId}" does not exist.`, { documentId });
  }

  const newDocId = options.id ? assertNonEmptyString(options.id, 'document.id', 'INVALID_ID') : generateId('doc');
  if (s.documentsById.has(newDocId)) {
    throw new DocumentEngineError('DUPLICATE_ID', `Document "${newDocId}" already exists.`, { id: newDocId });
  }

  const now = Date.now();
  const pageIdMap = new Map();
  const nodeIdMap = new Map();
  const componentIdMap = new Map();
  const clonedNodeIds = [];
  const clonedPageIds = [];

  for (const oldPageId of sourceDoc.pageIds) {
    const oldPage = s.pagesById.get(oldPageId);
    if (!oldPage) continue;
    const newPageId = generateId('page');
    pageIdMap.set(oldPageId, newPageId);
    clonedPageIds.push(newPageId);

    const cloneNodeRecursive = (oldNodeId, newParentId) => {
      const oldNode = s.nodesById.get(oldNodeId);
      if (!oldNode) return null;
      const newNodeId = generateId('node');
      nodeIdMap.set(oldNodeId, newNodeId);

      const newChildIds = [];
      for (const oldChildId of oldNode.childIds) {
        const clonedChildId = cloneNodeRecursive(oldChildId, newNodeId);
        if (clonedChildId) newChildIds.push(clonedChildId);
      }

      const clonedNode = {
        ...cloneValue(oldNode),
        id: newNodeId,
        documentId: newDocId,
        pageId: newPageId,
        parentId: newParentId,
        childIds: newChildIds,
        createdAt: now,
        updatedAt: now,
      };
      if (clonedNode.type === NODE_TYPES.COMPONENT && typeof oldNode.componentId === 'string') {
        const newCompId = generateComponentId();
        componentIdMap.set(oldNode.componentId, newCompId);
        clonedNode.componentId = newCompId;
      }
      s.nodesById.set(newNodeId, clonedNode);
      clonedNodeIds.push(newNodeId);
      return newNodeId;
    };

    const newRootIds = [];
    for (const oldRootId of oldPage.rootNodeIds) {
      const clonedRootId = cloneNodeRecursive(oldRootId, null);
      if (clonedRootId) newRootIds.push(clonedRootId);
    }

    s.pagesById.set(newPageId, {
      ...cloneValue(oldPage),
      id: newPageId,
      documentId: newDocId,
      rootNodeIds: newRootIds,
      createdAt: now,
      updatedAt: now,
    });
  }

  // Pass 2: re-key componentId & override node path references across all pages
  for (const newNodeId of clonedNodeIds) {
    const clonedNode = s.nodesById.get(newNodeId);
    if (!clonedNode || clonedNode.type !== NODE_TYPES.INSTANCE) continue;
    if (typeof clonedNode.componentId === 'string' && componentIdMap.has(clonedNode.componentId)) {
      clonedNode.componentId = componentIdMap.get(clonedNode.componentId);
    }
    if (clonedNode.overrides && typeof clonedNode.overrides === 'object') {
      clonedNode.overrides = {
        root: cloneValue(clonedNode.overrides.root || {}),
        nodes: remapOverrideNodePaths(clonedNode.overrides.nodes || {}, nodeIdMap),
      };
    }
  }

  const clonedDoc = {
    ...cloneValue(sourceDoc),
    id: newDocId,
    name: options.name ? assertNonEmptyString(options.name, 'document.name') : `${sourceDoc.name} (Copy)`,
    activePageId: sourceDoc.activePageId ? (pageIdMap.get(sourceDoc.activePageId) ?? null) : null,
    pageIds: clonedPageIds,
    createdAt: now,
    updatedAt: now,
  };

  s.documentsById.set(newDocId, clonedDoc);
  bumpStoreRevision(s, {
    docId: newDocId,
    hierarchy: true,
    componentIndexDirty: true,
    componentDefDirty: true,
  });
  return cloneValue(clonedDoc);
}

/* =========================================================
   Page Operations
   ========================================================= */

/**
 * Create a page inside an existing document.
 */
export function createPage(store, documentId, options = {}) {
  const s = resolveStore(store);
  const doc = s?.documentsById.get(documentId);
  if (!doc) {
    throw new DocumentEngineError('DOCUMENT_NOT_FOUND', `Document "${documentId}" does not exist.`, { documentId });
  }

  const id = options.id ? assertNonEmptyString(options.id, 'page.id', 'INVALID_ID') : generateId('page');
  if (s.pagesById.has(id)) {
    throw new DocumentEngineError('DUPLICATE_ID', `Page "${id}" already exists.`, { id });
  }

  const name = options.name !== undefined ? assertNonEmptyString(options.name, 'page.name') : `Page ${doc.pageIds.length + 1}`;
  const backgroundColor = typeof options.backgroundColor === 'string' && options.backgroundColor.trim()
    ? options.backgroundColor.trim().toUpperCase()
    : '#3A3A3A';
  const metadata = options.metadata ? cloneValue(assertPlainObject(options.metadata, 'page.metadata')) : {};
  const now = options.createdAt ?? Date.now();

  const page = {
    id,
    documentId: doc.id,
    name,
    rootNodeIds: [],
    backgroundColor,
    metadata,
    createdAt: now,
    updatedAt: options.updatedAt ?? now,
  };

  s.pagesById.set(id, page);
  if (typeof options.index === 'number' && Number.isInteger(options.index)) {
    const idx = Math.max(0, Math.min(doc.pageIds.length, options.index));
    doc.pageIds.splice(idx, 0, id);
  } else {
    doc.pageIds.push(id);
  }

  if (doc.activePageId === null || options.setActive) {
    doc.activePageId = id;
  }
  doc.updatedAt = now;
  bumpStoreRevision(s, { docId: documentId, pageId: id, hierarchy: true });

  return cloneValue(page);
}

/**
 * Retrieve a cloned page record by ID.
 */
export function getPage(store, pageId) {
  const s = resolveStore(store);
  const page = s?.pagesById.get(pageId);
  return page ? cloneValue(page) : null;
}

/**
 * Update page properties.
 */
export function updatePage(store, pageId, patch = {}) {
  const s = resolveStore(store);
  const page = s?.pagesById.get(pageId);
  if (!page) {
    throw new DocumentEngineError('PAGE_NOT_FOUND', `Page "${pageId}" does not exist.`, { pageId });
  }
  assertPlainObject(patch, 'page.patch');

  if (patch.name !== undefined) {
    page.name = assertNonEmptyString(patch.name, 'page.name');
  }
  if (patch.backgroundColor !== undefined) {
    page.backgroundColor = assertNonEmptyString(patch.backgroundColor, 'page.backgroundColor').toUpperCase();
  }
  if (patch.metadata !== undefined) {
    page.metadata = { ...page.metadata, ...cloneValue(assertPlainObject(patch.metadata, 'page.metadata')) };
  }

  const now = Date.now();
  page.updatedAt = now;
  touchDocument(s, page.documentId, now);
  bumpStoreRevision(s, { docId: page.documentId, pageId });
  return cloneValue(page);
}

/**
 * Rename a page.
 */
export function renamePage(store, pageId, name) {
  return updatePage(store, pageId, { name });
}

/**
 * Delete a page and all nodes owned by it.
 */
export function deletePage(store, pageId) {
  const s = resolveStore(store);
  const page = s?.pagesById.get(pageId);
  if (!page) {
    throw new DocumentEngineError('PAGE_NOT_FOUND', `Page "${pageId}" does not exist.`, { pageId });
  }

  const doc = s.documentsById.get(page.documentId);
  const removedNodeIds = [];
  for (const rootId of [...page.rootNodeIds]) {
    removeSubtree(s, rootId, removedNodeIds);
  }
  s.pagesById.delete(pageId);

  if (doc) {
    doc.pageIds = doc.pageIds.filter((id) => id !== pageId);
    if (doc.activePageId === pageId) {
      doc.activePageId = doc.pageIds[0] ?? null;
    }
    doc.updatedAt = Date.now();
  }

  removeCachedNodesFromStore(s, removedNodeIds);
  bumpStoreRevision(s, {
    docId: page.documentId,
    pageId,
    hierarchy: true,
    componentIndexDirty: true,
    componentDefDirty: true,
  });

  return { deleted: true, id: pageId };
}

/**
 * Duplicate a page and its node hierarchy within the same document.
 */
export function duplicatePage(store, pageId, options = {}) {
  const s = resolveStore(store);
  const sourcePage = s?.pagesById.get(pageId);
  if (!sourcePage) {
    throw new DocumentEngineError('PAGE_NOT_FOUND', `Page "${pageId}" does not exist.`, { pageId });
  }
  const doc = s.documentsById.get(sourcePage.documentId);
  if (!doc) {
    throw new DocumentEngineError('DOCUMENT_NOT_FOUND', `Document "${sourcePage.documentId}" does not exist.`);
  }

  const newPageId = options.id ? assertNonEmptyString(options.id, 'page.id', 'INVALID_ID') : generateId('page');
  if (s.pagesById.has(newPageId)) {
    throw new DocumentEngineError('DUPLICATE_ID', `Page "${newPageId}" already exists.`, { id: newPageId });
  }

  const now = options.createdAt ?? Date.now();
  const nodeIdMap = new Map();
  const componentIdMap = new Map();
  const clonedNodeIds = [];

  // Pass 1: deep clone nodes and remap intra-page node IDs + Main Component componentIds
  const cloneNodeRecursive = (oldNodeId, newParentId) => {
    const oldNode = s.nodesById.get(oldNodeId);
    if (!oldNode) return null;
    const newNodeId = generateId('node');
    nodeIdMap.set(oldNodeId, newNodeId);

    const newChildIds = [];
    for (const oldChildId of oldNode.childIds) {
      const clonedChildId = cloneNodeRecursive(oldChildId, newNodeId);
      if (clonedChildId) newChildIds.push(clonedChildId);
    }

    const clonedNode = {
      ...cloneValue(oldNode),
      id: newNodeId,
      pageId: newPageId,
      parentId: newParentId,
      childIds: newChildIds,
      createdAt: now,
      updatedAt: now,
    };
    if (clonedNode.type === NODE_TYPES.COMPONENT && typeof oldNode.componentId === 'string') {
      const newCompId = generateComponentId();
      componentIdMap.set(oldNode.componentId, newCompId);
      clonedNode.componentId = newCompId;
    }
    s.nodesById.set(newNodeId, clonedNode);
    clonedNodeIds.push(newNodeId);
    return newNodeId;
  };

  const newRootIds = [];
  for (const oldRootId of sourcePage.rootNodeIds) {
    const clonedRootId = cloneNodeRecursive(oldRootId, null);
    if (clonedRootId) newRootIds.push(clonedRootId);
  }

  // Pass 2: remap intra-page INSTANCE componentId references & override node paths
  for (const newNodeId of clonedNodeIds) {
    const clonedNode = s.nodesById.get(newNodeId);
    if (!clonedNode || clonedNode.type !== NODE_TYPES.INSTANCE) continue;
    if (typeof clonedNode.componentId === 'string' && componentIdMap.has(clonedNode.componentId)) {
      clonedNode.componentId = componentIdMap.get(clonedNode.componentId);
    }
    if (clonedNode.overrides && typeof clonedNode.overrides === 'object') {
      clonedNode.overrides = {
        root: cloneValue(clonedNode.overrides.root || {}),
        nodes: remapOverrideNodePaths(clonedNode.overrides.nodes || {}, nodeIdMap),
      };
    }
  }

  const newPage = {
    ...cloneValue(sourcePage),
    id: newPageId,
    name: options.name ? assertNonEmptyString(options.name, 'page.name') : `${sourcePage.name} (Copy)`,
    rootNodeIds: newRootIds,
    createdAt: now,
    updatedAt: now,
  };

  s.pagesById.set(newPageId, newPage);
  if (typeof options.index === 'number' && Number.isInteger(options.index)) {
    const idx = Math.max(0, Math.min(doc.pageIds.length, options.index));
    doc.pageIds.splice(idx, 0, newPageId);
  } else {
    const srcIndex = doc.pageIds.indexOf(pageId);
    doc.pageIds.splice(srcIndex >= 0 ? srcIndex + 1 : doc.pageIds.length, 0, newPageId);
  }
  if (options.setActive) {
    doc.activePageId = newPageId;
  }
  doc.updatedAt = now;
  bumpStoreRevision(s, {
    docId: sourcePage.documentId,
    pageId: newPageId,
    hierarchy: true,
    componentIndexDirty: true,
    componentDefDirty: true,
  });

  return cloneValue(newPage);
}

/**
 * Reorder pages inside a document.
 */
export function reorderPages(store, documentId, orderedPageIds) {
  const s = resolveStore(store);
  const doc = s?.documentsById.get(documentId);
  if (!doc) {
    throw new DocumentEngineError('DOCUMENT_NOT_FOUND', `Document "${documentId}" does not exist.`, { documentId });
  }
  if (!Array.isArray(orderedPageIds)) {
    throw new DocumentEngineError('INVALID_PAGE_ORDER', 'orderedPageIds must be an array.');
  }
  if (orderedPageIds.length !== doc.pageIds.length) {
    throw new DocumentEngineError('INVALID_PAGE_ORDER', 'orderedPageIds must contain every page in the document.');
  }

  const expectedSet = new Set(doc.pageIds);
  const seen = new Set();
  for (const pid of orderedPageIds) {
    if (!expectedSet.has(pid) || seen.has(pid)) {
      throw new DocumentEngineError('INVALID_PAGE_ORDER', `Invalid or duplicate pageId "${pid}" in reorderPages.`);
    }
    seen.add(pid);
  }

  doc.pageIds = [...orderedPageIds];
  doc.updatedAt = Date.now();
  bumpStoreRevision(s, { docId: documentId });
  return cloneValue(doc);
}

/**
 * Set the active page of a document, validating ownership.
 */
export function setActivePage(store, documentId, pageId) {
  const s = resolveStore(store);
  const doc = s?.documentsById.get(documentId);
  if (!doc) {
    throw new DocumentEngineError('DOCUMENT_NOT_FOUND', `Document "${documentId}" does not exist.`, { documentId });
  }
  const page = s.pagesById.get(pageId);
  if (!page || page.documentId !== documentId || !doc.pageIds.includes(pageId)) {
    throw new DocumentEngineError(
      'INVALID_PAGE_OWNERSHIP',
      `Page "${pageId}" does not belong to document "${documentId}".`,
      { documentId, pageId },
    );
  }

  doc.activePageId = pageId;
  doc.updatedAt = Date.now();
  bumpStoreRevision(s, { docId: documentId });
  return cloneValue(doc);
}

/* =========================================================
   Node Operations
   ========================================================= */

/**
 * Create a node inside a page (optionally parented under a container node).
 */
export function createNode(store, pageId, options = {}) {
  const s = resolveStore(store);
  const page = s?.pagesById.get(pageId);
  if (!page) {
    throw new DocumentEngineError('PAGE_NOT_FOUND', `Page "${pageId}" does not exist.`, { pageId });
  }

  const id = options.id ? assertNonEmptyString(options.id, 'node.id', 'INVALID_ID') : generateId('node');
  if (s.nodesById.has(id)) {
    throw new DocumentEngineError('DUPLICATE_ID', `Node "${id}" already exists.`, { id });
  }

  const type = String(options.type || NODE_TYPES.RECTANGLE).toUpperCase();
  if (!isValidNodeType(type)) {
    throw new DocumentEngineError('INVALID_NODE_TYPE', `Unsupported node type "${type}".`, { type });
  }

  const parentId = options.parentId ?? null;
  if (parentId === id) {
    throw new DocumentEngineError('SELF_PARENTING', 'Node cannot be its own parent.', { id });
  }

  let parentNode = null;
  if (parentId !== null) {
    parentNode = s.nodesById.get(parentId);
    if (!parentNode) {
      throw new DocumentEngineError('PARENT_NOT_FOUND', `Parent node "${parentId}" does not exist.`, { parentId });
    }
    if (parentNode.pageId !== page.id || parentNode.documentId !== page.documentId) {
      throw new DocumentEngineError('INVALID_PARENT_OWNERSHIP', 'Parent node belongs to a different page or document.', {
        parentId,
        pageId,
      });
    }
    if (!isContainerNodeType(parentNode.type)) {
      throw new DocumentEngineError(
        'INVALID_PARENT_TYPE',
        `Node "${parentId}" of type "${parentNode.type}" cannot contain children.`,
        { parentId, parentType: parentNode.type },
      );
    }
  }

  const name = options.name !== undefined ? assertNonEmptyString(options.name, 'node.name') : type;
  const visible = options.visible !== undefined ? Boolean(options.visible) : true;
  const locked = options.locked !== undefined ? Boolean(options.locked) : false;
  const opacity = assertFiniteNumber(options.opacity ?? 1, 'node.opacity', { min: 0, max: 1 });
  const position = {
    x: assertFiniteNumber(options.position?.x ?? 0, 'node.position.x'),
    y: assertFiniteNumber(options.position?.y ?? 0, 'node.position.y'),
  };
  const size = {
    width: assertFiniteNumber(options.size?.width ?? 100, 'node.size.width', { min: 0 }),
    height: assertFiniteNumber(options.size?.height ?? 100, 'node.size.height', { min: 0 }),
  };
  const rotation = assertFiniteNumber(options.rotation ?? 0, 'node.rotation');
  const fills = Array.isArray(options.fills) ? cloneValue(options.fills) : [];
  const strokes = Array.isArray(options.strokes) ? cloneValue(options.strokes) : [];
  const effects = Array.isArray(options.effects) ? cloneValue(options.effects) : [];
  const metadata = options.metadata ? cloneValue(assertPlainObject(options.metadata, 'node.metadata')) : {};
  const now = options.createdAt ?? Date.now();

  let normalizedText;
  let resolvedFills = fills;
  if (type === NODE_TYPES.TEXT) {
    if (options.text !== undefined) {
      assertPlainObject(options.text, 'node.text');
    }
    resolvedFills = normalizeTextFills(
      fills.length > 0 ? fills : undefined,
      options.text?.fills,
    );
    normalizedText = normalizeTextData(options.text, {
      metadataText: metadata.text,
      fills: resolvedFills,
    });
    metadata.text = normalizedText.characters;
  }

  let normalizedVectorPath;
  if (type === NODE_TYPES.VECTOR) {
    const vpCheck = validateVectorPath(options.vectorPath);
    if (!vpCheck.valid) {
      throw new DocumentEngineError('INVALID_VECTOR_PATH', vpCheck.errors.join(' '), {
        errors: vpCheck.errors,
      });
    }
    normalizedVectorPath = normalizeVectorPath(options.vectorPath);
  }

  let componentId;
  let componentMeta;
  let overrides;
  if (type === NODE_TYPES.COMPONENT) {
    componentId = options.componentId !== undefined
      ? assertNonEmptyString(options.componentId, 'node.componentId', 'INVALID_COMPONENT_ID')
      : generateComponentId();
    if (findMainComponentByIdInStore(s, page.documentId, componentId)) {
      throw new DocumentEngineError(
        'DUPLICATE_COMPONENT_ID',
        `Component "${componentId}" already exists in this document.`,
        { componentId },
      );
    }
    componentMeta = normalizeComponentMeta(options.componentMeta);
  } else if (type === NODE_TYPES.INSTANCE) {
    componentId = assertNonEmptyString(options.componentId, 'node.componentId', 'INVALID_COMPONENT_ID');
    const mainComponent = findMainComponentByIdInStore(s, page.documentId, componentId);
    if (!mainComponent) {
      throw new DocumentEngineError(
        'COMPONENT_NOT_FOUND',
        `Main Component "${componentId}" does not exist in this document.`,
        { componentId },
      );
    }
    const enclosingComponent = parentId !== null ? findEnclosingComponentInStore(s, parentId) : null;
    if (
      enclosingComponent &&
      wouldCreateComponentCycleInStore(s, page.documentId, enclosingComponent.componentId, componentId)
    ) {
      throw new DocumentEngineError(
        'CIRCULAR_COMPONENT_REFERENCE',
        `Cannot place an instance of "${componentId}" inside "${enclosingComponent.componentId}" (circular reference).`,
        { containerComponentId: enclosingComponent.componentId, targetComponentId: componentId },
      );
    }
    overrides = normalizeOverrides(options.overrides);
  }

  const node = {
    id,
    documentId: page.documentId,
    pageId: page.id,
    type,
    name,
    parentId,
    childIds: [],
    visible,
    locked,
    opacity,
    position,
    size,
    rotation,
    fills: resolvedFills,
    strokes,
    effects,
    metadata,
    ...(normalizedText ? { text: normalizedText } : {}),
    ...(normalizedVectorPath ? { vectorPath: normalizedVectorPath } : {}),
    ...(type === NODE_TYPES.COMPONENT ? { componentId, componentMeta } : {}),
    ...(type === NODE_TYPES.INSTANCE ? { componentId, overrides } : {}),
    createdAt: now,
    updatedAt: options.updatedAt ?? now,
  };

  s.nodesById.set(id, node);

  const targetList = parentNode ? parentNode.childIds : page.rootNodeIds;
  if (typeof options.index === 'number' && Number.isInteger(options.index)) {
    const idx = Math.max(0, Math.min(targetList.length, options.index));
    targetList.splice(idx, 0, id);
  } else {
    targetList.push(id);
  }

  page.updatedAt = now;
  touchDocument(s, page.documentId, now);

  const isCompOrInst = type === NODE_TYPES.COMPONENT || type === NODE_TYPES.INSTANCE;
  const compDefDirty = isCompOrInst || Boolean(parentId !== null && findEnclosingComponentInStore(s, parentId));
  bumpStoreRevision(s, {
    docId: page.documentId,
    pageId: page.id,
    nodeIds: parentNode ? [id, parentNode.id] : [id],
    hierarchy: true,
    componentIndexDirty: isCompOrInst,
    componentDefDirty: compDefDirty,
  });

  return cloneValue(node);
}

/**
 * Retrieve a cloned node record by ID.
 */
export function getNode(store, nodeId) {
  const s = resolveStore(store);
  const node = s?.nodesById.get(nodeId);
  return node ? cloneValue(node) : null;
}

/**
 * Update scalar, geometry, style, or metadata properties of an existing node.
 */
export function updateNode(store, nodeId, patch = {}) {
  const s = resolveStore(store);
  const node = s?.nodesById.get(nodeId);
  if (!node) {
    throw new DocumentEngineError('NODE_NOT_FOUND', `Node "${nodeId}" does not exist.`, { nodeId });
  }
  assertPlainObject(patch, 'node.patch');

  if (patch.name !== undefined) {
    node.name = assertNonEmptyString(patch.name, 'node.name');
  }
  if (patch.visible !== undefined) {
    if (typeof patch.visible !== 'boolean') {
      throw new DocumentEngineError('INVALID_BOOLEAN', 'node.visible must be a boolean.');
    }
    node.visible = patch.visible;
  }
  if (patch.locked !== undefined) {
    if (typeof patch.locked !== 'boolean') {
      throw new DocumentEngineError('INVALID_BOOLEAN', 'node.locked must be a boolean.');
    }
    node.locked = patch.locked;
  }
  if (patch.opacity !== undefined) {
    node.opacity = assertFiniteNumber(patch.opacity, 'node.opacity', { min: 0, max: 1 });
  }
  if (patch.position !== undefined) {
    assertPlainObject(patch.position, 'node.position');
    const nextX = patch.position.x !== undefined ? assertFiniteNumber(patch.position.x, 'node.position.x') : node.position.x;
    const nextY = patch.position.y !== undefined ? assertFiniteNumber(patch.position.y, 'node.position.y') : node.position.y;
    node.position = { x: nextX, y: nextY };
  }
  if (patch.size !== undefined) {
    assertPlainObject(patch.size, 'node.size');
    const nextW = patch.size.width !== undefined
      ? assertFiniteNumber(patch.size.width, 'node.size.width', { min: 0 })
      : node.size.width;
    const nextH = patch.size.height !== undefined
      ? assertFiniteNumber(patch.size.height, 'node.size.height', { min: 0 })
      : node.size.height;
    node.size = { width: nextW, height: nextH };
  }
  if (patch.rotation !== undefined) {
    node.rotation = assertFiniteNumber(patch.rotation, 'node.rotation');
  }
  if (patch.fills !== undefined) {
    if (!Array.isArray(patch.fills)) {
      throw new DocumentEngineError('INVALID_ARRAY', 'node.fills must be an array.');
    }
    node.fills = cloneValue(patch.fills);
  }
  if (patch.strokes !== undefined) {
    if (!Array.isArray(patch.strokes)) {
      throw new DocumentEngineError('INVALID_ARRAY', 'node.strokes must be an array.');
    }
    node.strokes = cloneValue(patch.strokes);
  }
  if (patch.effects !== undefined) {
    if (!Array.isArray(patch.effects)) {
      throw new DocumentEngineError('INVALID_ARRAY', 'node.effects must be an array.');
    }
    node.effects = cloneValue(patch.effects);
  }
  if (patch.metadata !== undefined) {
    const incomingMeta = cloneValue(assertPlainObject(patch.metadata, 'node.metadata'));
    const nextMeta = { ...node.metadata };
    for (const [metaKey, metaValue] of Object.entries(incomingMeta)) {
      if (metaValue === undefined) {
        delete nextMeta[metaKey];
      } else {
        nextMeta[metaKey] = metaValue;
      }
    }
    node.metadata = nextMeta;
  }
  if (patch.text !== undefined) {
    if (node.type !== NODE_TYPES.TEXT) {
      throw new DocumentEngineError('INVALID_NODE_TYPE', `Only TEXT nodes support node.text updates (got "${node.type}").`);
    }
    assertPlainObject(patch.text, 'node.text');
    const resolvedFills = patch.fills !== undefined
      ? normalizeTextFills(node.fills)
      : patch.text.fills !== undefined
        ? normalizeTextFills(patch.text.fills)
        : normalizeTextFills(node.fills, node.text?.fills);
    node.fills = resolvedFills;
    const clonedPatchText = cloneValue(patch.text);
    const isFullTextSnapshot = Object.prototype.hasOwnProperty.call(clonedPatchText, 'characters')
      && Object.prototype.hasOwnProperty.call(clonedPatchText, 'fontFamily')
      && !Object.prototype.hasOwnProperty.call(clonedPatchText, 'runs');
    node.text = normalizeTextData(
      {
        ...(node.text || {}),
        ...clonedPatchText,
        ...(isFullTextSnapshot ? { runs: undefined } : {}),
        fills: resolvedFills,
      },
      { metadataText: node.metadata?.text, fills: resolvedFills },
    );
    node.metadata = { ...(node.metadata || {}), text: node.text.characters };
  } else if (node.type === NODE_TYPES.TEXT && (patch.fills !== undefined || patch.metadata !== undefined)) {
    const resolvedFills = normalizeTextFills(node.fills, node.text?.fills);
    node.fills = resolvedFills;
    node.text = normalizeTextData(
      {
        ...(node.text || {}),
        ...(patch.metadata?.text !== undefined ? { characters: String(patch.metadata.text) } : {}),
        fills: resolvedFills,
      },
      { metadataText: node.metadata?.text, fills: resolvedFills },
    );
    node.metadata = { ...(node.metadata || {}), text: node.text.characters };
  }
  if (patch.vectorPath !== undefined) {
    if (node.type !== NODE_TYPES.VECTOR) {
      throw new DocumentEngineError('INVALID_NODE_TYPE', `Only VECTOR nodes support node.vectorPath updates (got "${node.type}").`);
    }
    const vpCheck = validateVectorPath(patch.vectorPath);
    if (!vpCheck.valid) {
      throw new DocumentEngineError('INVALID_VECTOR_PATH', vpCheck.errors.join(' '), {
        errors: vpCheck.errors,
      });
    }
    node.vectorPath = normalizeVectorPath(patch.vectorPath);
  }
  if (patch.componentId !== undefined) {
    if (node.type !== NODE_TYPES.COMPONENT && node.type !== NODE_TYPES.INSTANCE) {
      throw new DocumentEngineError(
        'INVALID_NODE_TYPE',
        `Only COMPONENT or INSTANCE nodes support componentId updates (got "${node.type}").`,
      );
    }
    const nextCompId = assertNonEmptyString(patch.componentId, 'node.componentId', 'INVALID_COMPONENT_ID');
    if (node.type === NODE_TYPES.COMPONENT) {
      const existing = findMainComponentByIdInStore(s, node.documentId, nextCompId);
      if (existing && existing.id !== node.id) {
        throw new DocumentEngineError(
          'DUPLICATE_COMPONENT_ID',
          `Component "${nextCompId}" already exists in this document.`,
          { componentId: nextCompId },
        );
      }
      node.componentId = nextCompId;
    } else {
      const main = findMainComponentByIdInStore(s, node.documentId, nextCompId);
      if (!main) {
        throw new DocumentEngineError(
          'COMPONENT_NOT_FOUND',
          `Main Component "${nextCompId}" does not exist in this document.`,
          { componentId: nextCompId },
        );
      }
      const enclosing = node.parentId ? findEnclosingComponentInStore(s, node.parentId) : null;
      if (enclosing && wouldCreateComponentCycleInStore(s, node.documentId, enclosing.componentId, nextCompId)) {
        throw new DocumentEngineError(
          'CIRCULAR_COMPONENT_REFERENCE',
          `Cannot reference "${nextCompId}" from inside "${enclosing.componentId}" (circular reference).`,
          { containerComponentId: enclosing.componentId, targetComponentId: nextCompId },
        );
      }
      node.componentId = nextCompId;
    }
  }
  if (patch.componentMeta !== undefined) {
    if (node.type !== NODE_TYPES.COMPONENT) {
      throw new DocumentEngineError(
        'INVALID_NODE_TYPE',
        `Only COMPONENT nodes support componentMeta updates (got "${node.type}").`,
      );
    }
    node.componentMeta = normalizeComponentMeta({
      ...(node.componentMeta || {}),
      ...assertPlainObject(patch.componentMeta, 'node.componentMeta'),
    });
  }
  if (patch.overrides !== undefined) {
    if (node.type !== NODE_TYPES.INSTANCE) {
      throw new DocumentEngineError(
        'INVALID_NODE_TYPE',
        `Only INSTANCE nodes support overrides updates (got "${node.type}").`,
      );
    }
    node.overrides = normalizeOverrides(assertPlainObject(patch.overrides, 'node.overrides'));
  }

  const now = Date.now();
  node.updatedAt = now;
  const page = s.pagesById.get(node.pageId);
  if (page) page.updatedAt = now;
  touchDocument(s, node.documentId, now);

  const isInsideComponent = node.type === NODE_TYPES.COMPONENT
    || (node.parentId !== null && Boolean(findEnclosingComponentInStore(s, node.parentId)));
  bumpStoreRevision(s, {
    docId: node.documentId,
    pageId: node.pageId,
    nodeIds: [nodeId],
    hierarchy: false,
    componentIndexDirty: patch.componentId !== undefined,
    componentDefDirty: isInsideComponent,
  });

  return cloneValue(node);
}

/**
 * Rename an existing node without altering its ID, parent, geometry, or other properties.
 */
export function renameNode(store, nodeId, name) {
  return updateNode(store, nodeId, { name });
}

/**
 * Delete a node and all of its descendants cleanly, updating parent/page child references.
 */
export function deleteNode(store, nodeId) {
  const s = resolveStore(store);
  const node = s?.nodesById.get(nodeId);
  if (!node) {
    throw new DocumentEngineError('NODE_NOT_FOUND', `Node "${nodeId}" does not exist.`, { nodeId });
  }

  const page = s.pagesById.get(node.pageId);
  if (node.parentId !== null) {
    const parent = s.nodesById.get(node.parentId);
    if (parent) {
      parent.childIds = parent.childIds.filter((cid) => cid !== nodeId);
      parent.updatedAt = Date.now();
    }
  } else if (page) {
    page.rootNodeIds = page.rootNodeIds.filter((rid) => rid !== nodeId);
  }

  const removedIds = [];
  removeSubtree(s, nodeId, removedIds);

  const now = Date.now();
  if (page) page.updatedAt = now;
  touchDocument(s, node.documentId, now);

  removeCachedNodesFromStore(s, removedIds);
  bumpStoreRevision(s, {
    docId: node.documentId,
    pageId: node.pageId,
    nodeIds: node.parentId !== null ? [node.parentId] : null,
    hierarchy: true,
    componentIndexDirty: true,
    componentDefDirty: true,
  });

  return { deleted: true, id: nodeId };
}

/**
 * Duplicate a node and its descendant subtree cleanly.
 */
export function duplicateNode(store, nodeId, options = {}) {
  const s = resolveStore(store);
  const source = s?.nodesById.get(nodeId);
  if (!source) {
    throw new DocumentEngineError('NODE_NOT_FOUND', `Node "${nodeId}" does not exist.`, { nodeId });
  }
  const page = s.pagesById.get(source.pageId);
  const now = Date.now();
  const nodeIdMap = new Map();
  const componentIdMap = new Map();
  const clonedAllIds = [];

  const cloneRecursive = (srcId, newParentId, isRootClone) => {
    const orig = s.nodesById.get(srcId);
    if (!orig) return null;
    const nextId = isRootClone && options.id ? assertNonEmptyString(options.id, 'node.id', 'INVALID_ID') : generateId('node');
    if (s.nodesById.has(nextId)) {
      throw new DocumentEngineError('DUPLICATE_ID', `Node "${nextId}" already exists.`, { id: nextId });
    }
    nodeIdMap.set(srcId, nextId);

    const childIds = [];
    for (const cid of orig.childIds) {
      const clonedChildId = cloneRecursive(cid, nextId, false);
      if (clonedChildId) childIds.push(clonedChildId);
    }

    const copyName = isRootClone
      ? (options.name ? assertNonEmptyString(options.name, 'node.name') : `${orig.name} (Copy)`)
      : orig.name;

    const applyOffset = isRootClone || options.offsetChildren !== false;
    const offsetX = applyOffset ? Number(options.offsetX ?? 0) : 0;
    const offsetY = applyOffset ? Number(options.offsetY ?? 0) : 0;

    const cloned = {
      ...cloneValue(orig),
      id: nextId,
      name: copyName,
      parentId: newParentId,
      childIds,
      position: {
        x: orig.position.x + offsetX,
        y: orig.position.y + offsetY,
      },
      createdAt: now,
      updatedAt: now,
    };
    if (cloned.type === NODE_TYPES.COMPONENT) {
      const nextCompId = generateComponentId();
      if (typeof orig.componentId === 'string') {
        componentIdMap.set(orig.componentId, nextCompId);
      }
      cloned.componentId = nextCompId;
    }
    if (cloned.metadata && typeof cloned.metadata === 'object' && options.preserveInteractions !== true) {
      delete cloned.metadata.interactions;
    }

    s.nodesById.set(nextId, cloned);
    clonedAllIds.push(nextId);
    options.onClone?.(srcId, nextId, { isRoot: isRootClone, orig, cloned });
    return nextId;
  };

  const clonedRootId = cloneRecursive(nodeId, source.parentId, true);

  // Pass 2: remap intra-subtree INSTANCE componentId references & override node paths
  for (const newId of clonedAllIds) {
    const clonedNode = s.nodesById.get(newId);
    if (!clonedNode || clonedNode.type !== NODE_TYPES.INSTANCE) continue;
    if (typeof clonedNode.componentId === 'string' && componentIdMap.has(clonedNode.componentId)) {
      clonedNode.componentId = componentIdMap.get(clonedNode.componentId);
    }
    if (clonedNode.overrides && typeof clonedNode.overrides === 'object') {
      clonedNode.overrides = {
        root: cloneValue(clonedNode.overrides.root || {}),
        nodes: remapOverrideNodePaths(clonedNode.overrides.nodes || {}, nodeIdMap),
      };
    }
  }

  const containerList = source.parentId !== null
    ? s.nodesById.get(source.parentId)?.childIds
    : page?.rootNodeIds;

  if (containerList) {
    const idx = containerList.indexOf(nodeId);
    containerList.splice(idx >= 0 ? idx + 1 : containerList.length, 0, clonedRootId);
  }

  if (page) page.updatedAt = now;
  touchDocument(s, source.documentId, now);
  bumpStoreRevision(s, {
    docId: source.documentId,
    pageId: source.pageId,
    nodeIds: source.parentId !== null ? [source.parentId] : null,
    hierarchy: true,
    componentIndexDirty: true,
    componentDefDirty: true,
  });

  return cloneValue(s.nodesById.get(clonedRootId));
}

/**
 * Duplicate multiple selected nodes atomically while preserving hierarchy, parent-child
 * relationships, DEC-010 sibling stacking order, relative positions, and intra-batch
 * component/instance references.
 */
export function duplicateNodes(store, nodeIds, options = {}) {
  const s = resolveStore(store);
  if (!s) {
    throw new DocumentEngineError('INVALID_STORE', 'Valid Document Engine store is required.');
  }
  if (!Array.isArray(nodeIds)) {
    throw new DocumentEngineError('INVALID_INPUT', 'duplicateNodes requires an array of node IDs.');
  }

  const uniqueValidIds = [];
  const seen = new Set();
  for (const rawId of nodeIds) {
    if (typeof rawId !== 'string' || !rawId || seen.has(rawId)) continue;
    if (!s.nodesById.has(rawId)) continue;
    seen.add(rawId);
    uniqueValidIds.push(rawId);
  }
  if (uniqueValidIds.length === 0) return [];

  // Filter to root-most nodes so selecting both a parent and its descendant doesn't double-clone.
  const idSet = new Set(uniqueValidIds);
  const rootSourceIds = uniqueValidIds.filter((candidateId) => {
    let cursor = s.nodesById.get(candidateId);
    const visited = new Set([candidateId]);
    while (cursor && cursor.parentId !== null) {
      if (idSet.has(cursor.parentId)) return false;
      if (visited.has(cursor.parentId)) break;
      visited.add(cursor.parentId);
      cursor = s.nodesById.get(cursor.parentId);
    }
    return true;
  });

  // Group root sources by (pageId, parentId) so sibling stacking order per container is preserved.
  const groups = new Map();
  for (const srcId of rootSourceIds) {
    const srcNode = s.nodesById.get(srcId);
    if (!srcNode) continue;
    const key = `${srcNode.pageId}::${srcNode.parentId ?? ''}`;
    let group = groups.get(key);
    if (!group) {
      group = {
        documentId: srcNode.documentId,
        pageId: srcNode.pageId,
        parentId: srcNode.parentId ?? null,
        items: [],
      };
      groups.set(key, group);
    }
    group.items.push(srcNode);
  }

  const now = Date.now();
  const offsetX = Number.isFinite(Number(options.offsetX)) ? Number(options.offsetX) : 0;
  const offsetY = Number.isFinite(Number(options.offsetY)) ? Number(options.offsetY) : 0;
  const nodeIdMap = new Map();
  const componentIdMap = new Map();
  const clonedAllIds = [];
  const clonedRootIds = [];
  const touchedPages = new Map();

  const cloneRecursive = (srcId, newParentId, isRootClone) => {
    const orig = s.nodesById.get(srcId);
    if (!orig) return null;
    const nextId = generateId('node');
    nodeIdMap.set(srcId, nextId);

    const childIds = [];
    for (const cid of orig.childIds) {
      const clonedChildId = cloneRecursive(cid, nextId, false);
      if (clonedChildId) childIds.push(clonedChildId);
    }

    const applyOffset = isRootClone || options.offsetChildren !== false;
    const dx = applyOffset ? offsetX : 0;
    const dy = applyOffset ? offsetY : 0;

    const cloned = {
      ...cloneValue(orig),
      id: nextId,
      name: isRootClone ? `${orig.name} (Copy)` : orig.name,
      parentId: newParentId,
      childIds,
      position: {
        x: orig.position.x + dx,
        y: orig.position.y + dy,
      },
      createdAt: now,
      updatedAt: now,
    };
    if (cloned.type === NODE_TYPES.COMPONENT) {
      const nextCompId = generateComponentId();
      if (typeof orig.componentId === 'string') {
        componentIdMap.set(orig.componentId, nextCompId);
      }
      cloned.componentId = nextCompId;
    }
    if (cloned.metadata && typeof cloned.metadata === 'object' && options.preserveInteractions !== true) {
      delete cloned.metadata.interactions;
    }

    s.nodesById.set(nextId, cloned);
    clonedAllIds.push(nextId);
    options.onClone?.(srcId, nextId, { isRoot: isRootClone, orig, cloned });
    return nextId;
  };

  for (const group of groups.values()) {
    const page = s.pagesById.get(group.pageId);
    const parentNode = group.parentId !== null ? s.nodesById.get(group.parentId) : null;
    const containerList = parentNode ? parentNode.childIds : page?.rootNodeIds;

    // Sort siblings in DEC-010 ascending index order (0 = topmost/frontmost).
    if (Array.isArray(containerList)) {
      group.items.sort((a, b) => {
        const ia = containerList.indexOf(a.id);
        const ib = containerList.indexOf(b.id);
        return (ia >= 0 ? ia : Infinity) - (ib >= 0 ? ib : Infinity);
      });
    }

    const maxIdx = Array.isArray(containerList)
      ? Math.max(...group.items.map((item) => containerList.indexOf(item.id)))
      : -1;
    const insertAt = maxIdx >= 0 ? maxIdx + 1 : (containerList?.length ?? 0);

    const groupClonedRootIds = [];
    for (const item of group.items) {
      const clonedRootId = cloneRecursive(item.id, group.parentId, true);
      if (clonedRootId) {
        groupClonedRootIds.push(clonedRootId);
        clonedRootIds.push(clonedRootId);
      }
    }

    if (Array.isArray(containerList) && groupClonedRootIds.length > 0) {
      containerList.splice(insertAt, 0, ...groupClonedRootIds);
    }
    if (parentNode) parentNode.updatedAt = now;

    if (!touchedPages.has(group.pageId)) {
      touchedPages.set(group.pageId, { documentId: group.documentId, parentIds: new Set() });
    }
    if (group.parentId !== null) {
      touchedPages.get(group.pageId).parentIds.add(group.parentId);
    }
  }

  // Pass 2: remap intra-batch INSTANCE componentId references & override node paths
  for (const newId of clonedAllIds) {
    const clonedNode = s.nodesById.get(newId);
    if (!clonedNode || clonedNode.type !== NODE_TYPES.INSTANCE) continue;
    if (typeof clonedNode.componentId === 'string' && componentIdMap.has(clonedNode.componentId)) {
      clonedNode.componentId = componentIdMap.get(clonedNode.componentId);
    }
    if (clonedNode.overrides && typeof clonedNode.overrides === 'object') {
      clonedNode.overrides = {
        root: cloneValue(clonedNode.overrides.root || {}),
        nodes: remapOverrideNodePaths(clonedNode.overrides.nodes || {}, nodeIdMap),
      };
    }
  }

  const touchedDocIds = new Set();
  for (const [pageId, meta] of touchedPages.entries()) {
    const page = s.pagesById.get(pageId);
    if (page) page.updatedAt = now;
    touchedDocIds.add(meta.documentId);
    bumpStoreRevision(s, {
      docId: meta.documentId,
      pageId,
      nodeIds: meta.parentIds.size > 0 ? Array.from(meta.parentIds) : null,
      hierarchy: true,
      componentIndexDirty: true,
      componentDefDirty: true,
    });
  }
  for (const docId of touchedDocIds) {
    touchDocument(s, docId, now);
  }

  return clonedRootIds.map((id) => cloneValue(s.nodesById.get(id)));
}

function reorderInList(list, nodeId, targetIndex) {
  const currentIndex = list.indexOf(nodeId);
  if (currentIndex === -1) {
    throw new DocumentEngineError(
      'INVALID_INDEX',
      `Node "${nodeId}" is missing from its container child list.`,
      { nodeId },
    );
  }
  list.splice(currentIndex, 1);
  const clamped = Math.max(0, Math.min(list.length, targetIndex));
  list.splice(clamped, 0, nodeId);
  return clamped;
}

/**
 * Reorder a node within its current parent's childIds (or page rootNodeIds).
 * HF Fig Layers convention: index 0 is the topmost layer (rendered LAST / visually in front),
 * and the last index is the bottommost layer (rendered FIRST / visually behind).
 */
export function reorderNode(store, nodeId, targetIndex) {
  const s = resolveStore(store);
  const node = s?.nodesById.get(nodeId);
  if (!node) {
    throw new DocumentEngineError('NODE_NOT_FOUND', `Node "${nodeId}" does not exist.`, { nodeId });
  }
  if (typeof targetIndex !== 'number' || !Number.isInteger(targetIndex)) {
    throw new DocumentEngineError('INVALID_INDEX', 'reorderNode targetIndex must be an integer.');
  }

  const page = s.pagesById.get(node.pageId);
  const parent = node.parentId !== null ? s.nodesById.get(node.parentId) : null;
  const list = parent ? parent.childIds : page?.rootNodeIds;
  if (!list) {
    throw new DocumentEngineError(
      'INVALID_PARENT_OWNERSHIP',
      `Container list for node "${nodeId}" could not be resolved.`,
      { nodeId, parentId: node.parentId, pageId: node.pageId },
    );
  }

  reorderInList(list, nodeId, targetIndex);

  const now = Date.now();
  node.updatedAt = now;
  if (parent) parent.updatedAt = now;
  if (page) page.updatedAt = now;
  touchDocument(s, node.documentId, now);

  bumpStoreRevision(s, {
    docId: node.documentId,
    pageId: node.pageId,
    nodeIds: parent ? [nodeId, parent.id] : [nodeId],
    hierarchy: true,
    componentDefDirty: true,
  });

  return cloneValue(node);
}

/**
 * Move a node's coordinates and/or order index within its current parent/root.
 */
export function moveNode(store, nodeId, options = {}) {
  const s = resolveStore(store);
  const node = s?.nodesById.get(nodeId);
  if (!node) {
    throw new DocumentEngineError('NODE_NOT_FOUND', `Node "${nodeId}" does not exist.`, { nodeId });
  }
  assertPlainObject(options, 'moveNode.options');

  if (options.x !== undefined || options.y !== undefined || options.position !== undefined) {
    const pos = options.position ?? { x: options.x, y: options.y };
    updateNode(s, nodeId, { position: pos });
  }

  let didReorder = false;
  if (options.index !== undefined) {
    if (typeof options.index !== 'number' || !Number.isInteger(options.index)) {
      throw new DocumentEngineError('INVALID_INDEX', 'moveNode index must be an integer.');
    }
    const page = s.pagesById.get(node.pageId);
    const parent = node.parentId !== null ? s.nodesById.get(node.parentId) : null;
    const list = parent ? parent.childIds : page?.rootNodeIds;
    if (list && list.includes(nodeId)) {
      reorderInList(list, nodeId, options.index);
      didReorder = true;
    }
  }

  const now = Date.now();
  node.updatedAt = now;
  const page = s.pagesById.get(node.pageId);
  if (page) page.updatedAt = now;
  touchDocument(s, node.documentId, now);

  const isInsideComponent = node.type === NODE_TYPES.COMPONENT
    || (node.parentId !== null && Boolean(findEnclosingComponentInStore(s, node.parentId)));
  bumpStoreRevision(s, {
    docId: node.documentId,
    pageId: node.pageId,
    nodeIds: didReorder && node.parentId !== null ? [nodeId, node.parentId] : [nodeId],
    hierarchy: didReorder,
    componentDefDirty: didReorder || isInsideComponent,
  });

  return cloneValue(node);
}

/**
 * Reparent a node under another container node or to page root (`newParentId = null`).
 */
export function reparentNode(store, nodeId, newParentId = null, index) {
  const s = resolveStore(store);
  const node = s?.nodesById.get(nodeId);
  if (!node) {
    throw new DocumentEngineError('NODE_NOT_FOUND', `Node "${nodeId}" does not exist.`, { nodeId });
  }
  if (newParentId === nodeId) {
    throw new DocumentEngineError('SELF_PARENTING', 'A node cannot be reparented to itself.', { nodeId });
  }

  const page = s.pagesById.get(node.pageId);
  if (!page) {
    throw new DocumentEngineError('PAGE_NOT_FOUND', `Page "${node.pageId}" does not exist.`);
  }

  let newParent = null;
  if (newParentId !== null) {
    newParent = s.nodesById.get(newParentId);
    if (!newParent) {
      throw new DocumentEngineError('PARENT_NOT_FOUND', `Target parent "${newParentId}" does not exist.`, { newParentId });
    }
    if (newParent.pageId !== node.pageId || newParent.documentId !== node.documentId) {
      throw new DocumentEngineError(
        'INVALID_PARENT_OWNERSHIP',
        'Target parent must belong to the same page and document.',
        { nodeId, newParentId },
      );
    }
    if (!isContainerNodeType(newParent.type)) {
      throw new DocumentEngineError(
        'INVALID_PARENT_TYPE',
        `Target parent "${newParentId}" of type "${newParent.type}" cannot contain children.`,
        { newParentId, parentType: newParent.type },
      );
    }
    if (isDescendant(s, newParentId, nodeId)) {
      throw new DocumentEngineError(
        'CIRCULAR_HIERARCHY',
        `Cannot reparent node "${nodeId}" into its own descendant "${newParentId}".`,
        { nodeId, newParentId },
      );
    }
    const enclosingComponent = findEnclosingComponentInStore(s, newParentId);
    if (enclosingComponent) {
      const referencedCompIds = collectReferencedComponentIdsInSubtree(s, nodeId);
      for (const refCompId of referencedCompIds) {
        if (wouldCreateComponentCycleInStore(s, node.documentId, enclosingComponent.componentId, refCompId)) {
          throw new DocumentEngineError(
            'CIRCULAR_COMPONENT_REFERENCE',
            `Cannot move instance of "${refCompId}" into component "${enclosingComponent.componentId}" (circular reference).`,
            { containerComponentId: enclosingComponent.componentId, targetComponentId: refCompId },
          );
        }
      }
    }
  }

  const oldParentId = node.parentId;
  // Detach from old parent/page root
  if (oldParentId !== null) {
    const oldParent = s.nodesById.get(oldParentId);
    if (oldParent) {
      oldParent.childIds = oldParent.childIds.filter((id) => id !== nodeId);
      oldParent.updatedAt = Date.now();
    }
  } else {
    page.rootNodeIds = page.rootNodeIds.filter((id) => id !== nodeId);
  }

  // Attach to new parent/page root
  node.parentId = newParentId;
  const targetList = newParent ? newParent.childIds : page.rootNodeIds;
  if (typeof index === 'number' && Number.isInteger(index)) {
    const clamped = Math.max(0, Math.min(targetList.length, index));
    targetList.splice(clamped, 0, nodeId);
  } else {
    targetList.push(nodeId);
  }

  const now = Date.now();
  node.updatedAt = now;
  if (newParent) newParent.updatedAt = now;
  page.updatedAt = now;
  touchDocument(s, node.documentId, now);

  bumpStoreRevision(s, {
    docId: node.documentId,
    pageId: node.pageId,
    nodeIds: [nodeId, oldParentId, newParentId].filter(Boolean),
    hierarchy: true,
    componentDefDirty: true,
  });

  return cloneValue(node);
}

/**
 * Get ordered direct children of either a page ID or a parent node ID.
 */
export function getChildren(store, pageOrNodeId) {
  const s = resolveStore(store);
  if (!s) return [];

  const page = s.pagesById.get(pageOrNodeId);
  if (page) {
    return page.rootNodeIds
      .map((id) => s.nodesById.get(id))
      .filter(Boolean)
      .map((n) => cloneValue(n));
  }

  const parentNode = s.nodesById.get(pageOrNodeId);
  if (parentNode) {
    return parentNode.childIds
      .map((id) => s.nodesById.get(id))
      .filter(Boolean)
      .map((n) => cloneValue(n));
  }

  return [];
}

/**
 * Build a deterministic ordered tree traversal for a page, returning cloned nodes with depth and ancestor metadata.
 */
export function getNodeTree(store, pageId) {
  const s = resolveStore(store);
  const page = s?.pagesById.get(pageId);
  if (!page) {
    throw new DocumentEngineError('PAGE_NOT_FOUND', `Page "${pageId}" does not exist.`, { pageId });
  }

  const buildBranch = (nodeId, depth, ancestors) => {
    const node = s.nodesById.get(nodeId);
    if (!node) return null;
    const nextAncestors = [...ancestors, node.id];
    const children = node.childIds
      .map((cid) => buildBranch(cid, depth + 1, nextAncestors))
      .filter(Boolean);

    return {
      node: cloneValue(node),
      depth,
      ancestors: [...ancestors],
      hasChildren: children.length > 0,
      children,
    };
  };

  return page.rootNodeIds
    .map((rid) => buildBranch(rid, 0, []))
    .filter(Boolean);
}

export function getReadonlyDocument(store, documentId) {
  const s = resolveStore(store);
  return s ? getReadonlyDocumentInStore(s, documentId) : null;
}

export function getReadonlyPage(store, pageId) {
  const s = resolveStore(store);
  return s ? getReadonlyPageInStore(s, pageId) : null;
}

export function getReadonlyNode(store, nodeId) {
  const s = resolveStore(store);
  return s ? getReadonlyNodeInStore(s, nodeId) : null;
}

export function getReadonlyNodeTree(store, pageId) {
  const s = resolveStore(store);
  if (!s || !s.pagesById.has(pageId)) {
    throw new DocumentEngineError('PAGE_NOT_FOUND', `Page "${pageId}" does not exist.`, { pageId });
  }
  return getReadonlyNodeTreeInStore(s, pageId, (pid) => {
    throw new DocumentEngineError('PAGE_NOT_FOUND', `Page "${pid}" does not exist.`, { pageId: pid });
  });
}

export function getReadonlyFlatNodeTree(store, pageId) {
  const s = resolveStore(store);
  if (!s || !s.pagesById.has(pageId)) {
    throw new DocumentEngineError('PAGE_NOT_FOUND', `Page "${pageId}" does not exist.`, { pageId });
  }
  return getReadonlyFlatNodeTreeInStore(s, pageId, (pid) => {
    throw new DocumentEngineError('PAGE_NOT_FOUND', `Page "${pid}" does not exist.`, { pageId: pid });
  });
}

/**
 * Flatten a page's hierarchical node tree into ordered layer entries for sidebar/tree rendering.
 */
export function flattenNodeTree(store, pageId) {
  const tree = getNodeTree(store, pageId);
  const flat = [];
  const walk = (items) => {
    for (const item of items) {
      flat.push({
        node: item.node,
        depth: item.depth,
        ancestors: item.ancestors,
        hasChildren: item.hasChildren,
      });
      if (item.children.length > 0) {
        walk(item.children);
      }
    }
  };
  walk(tree);
  return flat;
}

/**
 * Find the first node matching a predicate or query object within a document or page.
 */
export function findNode(store, documentOrPageId, predicateOrQuery) {
  const s = resolveStore(store);
  if (!s) return null;

  const isDoc = s.documentsById.has(documentOrPageId);
  const isPage = s.pagesById.has(documentOrPageId);
  if (!isDoc && !isPage) return null;

  const matches = (node) => {
    if (typeof predicateOrQuery === 'function') {
      return Boolean(predicateOrQuery(cloneValue(node)));
    }
    if (typeof predicateOrQuery === 'string') {
      return node.id === predicateOrQuery || node.name === predicateOrQuery;
    }
    if (predicateOrQuery && typeof predicateOrQuery === 'object') {
      return Object.entries(predicateOrQuery).every(([k, v]) => node[k] === v);
    }
    return false;
  };

  const docPages = isPage
    ? [s.pagesById.get(documentOrPageId)]
    : (s.documentsById.get(documentOrPageId)?.pageIds || []).map((pid) => s.pagesById.get(pid)).filter(Boolean);

  for (const page of docPages) {
    const stack = [...page.rootNodeIds];
    while (stack.length > 0) {
      const nid = stack.shift();
      const node = s.nodesById.get(nid);
      if (!node) continue;
      if (matches(node)) return cloneValue(node);
      if (node.childIds.length > 0) {
        stack.unshift(...node.childIds);
      }
    }
  }

  return null;
}

/**
 * Create an isolated Document Engine instance with bound store operations and zero global mutable state.
 */
export function createDocumentEngine() {
  const store = createStoreObject();

  return {
    // Document ops
    createDocument: (options) => createDocument(store, options),
    getDocument: (docId) => getDocument(store, docId),
    updateDocument: (docId, patch) => updateDocument(store, docId, patch),
    renameDocument: (docId, name) => renameDocument(store, docId, name),
    deleteDocument: (docId) => deleteDocument(store, docId),
    validateDocument: (docId) => validateDocument(store, docId),
    cloneDocument: (docId, options) => cloneDocument(store, docId, options),

    // Page ops
    createPage: (docId, options) => createPage(store, docId, options),
    getPage: (pageId) => getPage(store, pageId),
    updatePage: (pageId, patch) => updatePage(store, pageId, patch),
    renamePage: (pageId, name) => renamePage(store, pageId, name),
    deletePage: (pageId) => deletePage(store, pageId),
    duplicatePage: (pageId, options) => duplicatePage(store, pageId, options),
    reorderPages: (docId, orderedPageIds) => reorderPages(store, docId, orderedPageIds),
    setActivePage: (docId, pageId) => setActivePage(store, docId, pageId),

    // Node ops
    createNode: (pageId, options) => createNode(store, pageId, options),
    getNode: (nodeId) => getNode(store, nodeId),
    updateNode: (nodeId, patch) => updateNode(store, nodeId, patch),
    renameNode: (nodeId, name) => renameNode(store, nodeId, name),
    deleteNode: (nodeId) => deleteNode(store, nodeId),
    duplicateNode: (nodeId, options) => duplicateNode(store, nodeId, options),
    duplicateNodes: (nodeIds, options) => duplicateNodes(store, nodeIds, options),
    moveNode: (nodeId, options) => moveNode(store, nodeId, options),
    reorderNode: (nodeId, targetIndex) => reorderNode(store, nodeId, targetIndex),
    reparentNode: (nodeId, newParentId, index) => reparentNode(store, nodeId, newParentId, index),
    getChildren: (pageOrNodeId) => getChildren(store, pageOrNodeId),
    getNodeTree: (pageId) => getNodeTree(store, pageId),
    getReadonlyDocument: (docId) => getReadonlyDocument(store, docId),
    getReadonlyPage: (pageId) => getReadonlyPage(store, pageId),
    getReadonlyNode: (nodeId) => getReadonlyNode(store, nodeId),
    getReadonlyNodeTree: (pageId) => getReadonlyNodeTree(store, pageId),
    getReadonlyFlatNodeTree: (pageId) => getReadonlyFlatNodeTree(store, pageId),
    getDocumentRevision: (docId) => getDocumentRevisionInStore(store, docId),
    getPageRevision: (pageId) => getPageRevisionInStore(store, pageId),
    getComponentDefRevision: (docId) => getComponentDefRevisionInStore(store, docId),
    flattenNodeTree: (pageId) => flattenNodeTree(store, pageId),
    findNode: (scopeId, query) => findNode(store, scopeId, query),

    // Serialization & SQLite adapter
    serializeDocument: (docId) => serializeDocument(store, docId),
    deserializeDocument: (input) => deserializeDocument(input, store),
    validateSerializedDocument: (input) => validateSerializedDocument(input),
    migrateDocumentSchema: (snapshot) => migrateDocumentSchema(snapshot),
    exportPageNodesJson: (pageId) => exportPageNodesJson(store, pageId),
    importPageNodesJson: (pageId, nodesJson) => importPageNodesJson(store, pageId, nodesJson),

    // Component ops
    listComponents: (docId) => listComponentsInStore(store, docId),
    findMainComponentById: (docId, componentId) => {
      const main = findMainComponentByIdInStore(store, docId, componentId);
      return main ? cloneValue(main) : null;
    },
    findInstancesOfComponent: (docId, componentId) => findInstancesOfComponentInStore(store, docId, componentId),
    findEnclosingComponent: (nodeId) => {
      const main = findEnclosingComponentInStore(store, nodeId);
      return main ? cloneValue(main) : null;
    },
    wouldCreateComponentCycle: (docId, containerComponentId, targetComponentId) =>
      wouldCreateComponentCycleInStore(store, docId, containerComponentId, targetComponentId),
    resolveInstanceTree: (instanceOrId, options) => {
      const inst = typeof instanceOrId === 'string' ? store.nodesById.get(instanceOrId) : instanceOrId;
      if (!inst || inst.type !== NODE_TYPES.INSTANCE) return null;
      return resolveInstanceTreeInStore(store, inst, options);
    },
    resolveInstanceTreeReadonly: (instanceOrId) => {
      const inst = typeof instanceOrId === 'string' ? store.nodesById.get(instanceOrId) : instanceOrId;
      if (!inst || inst.type !== NODE_TYPES.INSTANCE) return null;
      return resolveInstanceTreeReadonlyInStore(store, inst);
    },

    // Store inspection (read-only snapshot counts)
    getStats: () => ({
      documents: store.documentsById.size,
      pages: store.pagesById.size,
      nodes: store.nodesById.size,
    }),
  };
}
