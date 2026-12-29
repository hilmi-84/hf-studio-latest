import { NODE_TYPES, cloneValue } from './constants.js';

const storeMetaMap = new WeakMap();

/**
 * Recursively freeze plain objects and arrays to enforce read-only guarantees on cached snapshots.
 * @template T
 * @param {T} value
 * @param {WeakSet<object>} [seen]
 * @returns {T}
 */
export function deepFreeze(value, seen = new WeakSet()) {
  if (!value || typeof value !== 'object') return value;
  if (Object.isFrozen(value) || seen.has(value)) return value;
  seen.add(value);

  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i += 1) {
      deepFreeze(value[i], seen);
    }
  } else {
    const keys = Object.keys(value);
    for (let i = 0; i < keys.length; i += 1) {
      deepFreeze(value[keys[i]], seen);
    }
  }
  return Object.freeze(value);
}

/**
 * Retrieve or lazily initialize revision tracking and read-only cache metadata for a store.
 * @param {{ documentsById: Map, pagesById: Map, nodesById: Map }} store
 */
export function getStoreMeta(store) {
  let meta = storeMetaMap.get(store);
  if (!meta) {
    meta = {
      revision: 0,
      docRevisions: new Map(),
      pageRevisions: new Map(),
      pageHierarchyRevisions: new Map(),
      nodeRevisions: new Map(),
      componentDefRevisions: new Map(),
      readonlyDocs: new Map(),
      readonlyPages: new Map(),
      readonlyNodes: new Map(),
      readonlyPageTrees: new Map(),
      componentIndexByDoc: new Map(),
      instanceIndexByDoc: new Map(),
      resolvedInstanceCache: new Map(),
    };
    storeMetaMap.set(store, meta);
  }
  return meta;
}

export function getDocumentRevisionInStore(store, documentId) {
  const meta = getStoreMeta(store);
  return meta.docRevisions.get(documentId) || 0;
}

export function getPageRevisionInStore(store, pageId) {
  const meta = getStoreMeta(store);
  return meta.pageRevisions.get(pageId) || 0;
}

export function getComponentDefRevisionInStore(store, documentId) {
  const meta = getStoreMeta(store);
  return meta.componentDefRevisions.get(documentId) || 0;
}

/**
 * Increment revisions and invalidate only the affected read-only cache entries.
 */
export function bumpStoreRevision(store, options = {}) {
  if (!store) return;
  const {
    docId = null,
    pageId = null,
    nodeIds = null,
    hierarchy = false,
    componentIndexDirty = false,
    componentDefDirty = false,
  } = options;

  const meta = getStoreMeta(store);
  meta.revision += 1;

  if (docId) {
    meta.docRevisions.set(docId, (meta.docRevisions.get(docId) || 0) + 1);
    meta.readonlyDocs.delete(docId);
    if (componentIndexDirty) {
      meta.componentIndexByDoc.delete(docId);
      meta.instanceIndexByDoc.delete(docId);
    }
    if (componentDefDirty) {
      meta.componentDefRevisions.set(docId, (meta.componentDefRevisions.get(docId) || 0) + 1);
      meta.resolvedInstanceCache.delete(docId);
    }
  }

  if (pageId) {
    meta.pageRevisions.set(pageId, (meta.pageRevisions.get(pageId) || 0) + 1);
    meta.readonlyPages.delete(pageId);
    if (hierarchy) {
      meta.pageHierarchyRevisions.set(pageId, (meta.pageHierarchyRevisions.get(pageId) || 0) + 1);
      meta.readonlyPageTrees.delete(pageId);
    } else if (Array.isArray(nodeIds) && nodeIds.length > 0) {
      const treeEntry = meta.readonlyPageTrees.get(pageId);
      if (treeEntry) {
        for (const nid of nodeIds) {
          treeEntry.dirtyNodeIds.add(nid);
        }
        if (treeEntry.dirtyNodeIds.size > 32) {
          meta.readonlyPageTrees.delete(pageId);
        }
      }
    }
  }

  if (Array.isArray(nodeIds) && nodeIds.length > 0) {
    const instDocCache = docId ? meta.resolvedInstanceCache.get(docId) : null;
    for (const nid of nodeIds) {
      meta.nodeRevisions.set(nid, (meta.nodeRevisions.get(nid) || 0) + 1);
      meta.readonlyNodes.delete(nid);
      if (instDocCache) {
        instDocCache.byId.delete(nid);
      }
    }
  }
}

export function removeCachedNodesFromStore(store, nodeIds) {
  if (!store || !Array.isArray(nodeIds) || nodeIds.length === 0) return;
  const meta = getStoreMeta(store);
  for (const nid of nodeIds) {
    meta.readonlyNodes.delete(nid);
    meta.nodeRevisions.delete(nid);
  }
}

export function invalidateDocumentCaches(store, documentId, { removedPageIds = [], removedNodeIds = [] } = {}) {
  if (!store) return;
  const meta = getStoreMeta(store);
  meta.revision += 1;
  if (documentId) {
    meta.docRevisions.delete(documentId);
    meta.readonlyDocs.delete(documentId);
    meta.componentDefRevisions.delete(documentId);
    meta.componentIndexByDoc.delete(documentId);
    meta.instanceIndexByDoc.delete(documentId);
    meta.resolvedInstanceCache.delete(documentId);
  }
  for (const pid of removedPageIds) {
    meta.pageRevisions.delete(pid);
    meta.pageHierarchyRevisions.delete(pid);
    meta.readonlyPages.delete(pid);
    meta.readonlyPageTrees.delete(pid);
  }
  removeCachedNodesFromStore(store, removedNodeIds);
}

/**
 * Retrieve a cached, deeply frozen read-only snapshot of a document.
 */
export function getReadonlyDocumentInStore(store, documentId) {
  if (!store?.documentsById) return null;
  const doc = store.documentsById.get(documentId);
  if (!doc) return null;

  const meta = getStoreMeta(store);
  const rev = meta.docRevisions.get(documentId) || 0;
  const cached = meta.readonlyDocs.get(documentId);
  if (cached && cached.rev === rev) {
    return cached.value;
  }

  const frozen = deepFreeze(cloneValue(doc));
  meta.readonlyDocs.set(documentId, { rev, value: frozen });
  return frozen;
}

/**
 * Retrieve a cached, deeply frozen read-only snapshot of a page.
 */
export function getReadonlyPageInStore(store, pageId) {
  if (!store?.pagesById) return null;
  const page = store.pagesById.get(pageId);
  if (!page) return null;

  const meta = getStoreMeta(store);
  const rev = meta.pageRevisions.get(pageId) || 0;
  const cached = meta.readonlyPages.get(pageId);
  if (cached && cached.rev === rev) {
    return cached.value;
  }

  const frozen = deepFreeze(cloneValue(page));
  meta.readonlyPages.set(pageId, { rev, value: frozen });
  return frozen;
}

/**
 * Retrieve a cached, deeply frozen read-only snapshot of a single node.
 */
export function getReadonlyNodeInStore(store, nodeId) {
  if (!store?.nodesById) return null;
  const node = store.nodesById.get(nodeId);
  if (!node) return null;

  const meta = getStoreMeta(store);
  const rev = meta.nodeRevisions.get(nodeId) || 0;
  const cached = meta.readonlyNodes.get(nodeId);
  if (cached && cached.rev === rev) {
    return cached.value;
  }

  const frozen = deepFreeze(cloneValue(node));
  meta.readonlyNodes.set(nodeId, { rev, value: frozen });
  return frozen;
}

function patchReadonlyTreeBranches(store, entry, pageRev) {
  const dirtyNodes = entry.dirtyNodeIds;
  const dirtyAncestors = new Set();

  for (const nid of dirtyNodes) {
    let cursorId = nid;
    const seen = new Set();
    while (cursorId && !seen.has(cursorId)) {
      seen.add(cursorId);
      dirtyAncestors.add(cursorId);
      const liveNode = store.nodesById.get(cursorId);
      cursorId = liveNode?.parentId ?? null;
    }
  }

  const patchBranch = (branch) => {
    const id = branch.node.id;
    if (!dirtyAncestors.has(id)) {
      return branch;
    }
    const nextNode = dirtyNodes.has(id)
      ? getReadonlyNodeInStore(store, id)
      : branch.node;
    const nextChildren = branch.children.length > 0
      ? Object.freeze(branch.children.map(patchBranch))
      : branch.children;

    return Object.freeze({
      node: nextNode,
      depth: branch.depth,
      ancestors: branch.ancestors,
      hasChildren: branch.hasChildren,
      children: nextChildren,
    });
  };

  entry.tree = Object.freeze(entry.tree.map(patchBranch));
  entry.rev = pageRev;
  entry.dirtyNodeIds.clear();
  entry.flat = null;
}

/**
 * Build or return a cached frozen read-only page tree.
 * Reuses cached frozen nodes and performs O(depth) spine patching on single-node property edits.
 */
export function getReadonlyNodeTreeInStore(store, pageId, onPageMissing) {
  const page = store?.pagesById?.get(pageId);
  if (!page) {
    if (typeof onPageMissing === 'function') {
      onPageMissing(pageId);
    }
    return [];
  }

  const meta = getStoreMeta(store);
  const pageRev = meta.pageRevisions.get(pageId) || 0;
  const hierarchyRev = meta.pageHierarchyRevisions.get(pageId) || 0;
  const cached = meta.readonlyPageTrees.get(pageId);

  if (cached && cached.hierarchyRev === hierarchyRev) {
    if (cached.rev === pageRev && cached.dirtyNodeIds.size === 0) {
      return cached.tree;
    }
    if (cached.dirtyNodeIds.size > 0) {
      patchReadonlyTreeBranches(store, cached, pageRev);
      return cached.tree;
    }
  }

  const buildBranch = (nodeId, depth, ancestors) => {
    const roNode = getReadonlyNodeInStore(store, nodeId);
    if (!roNode) return null;
    const frozenAncestors = Object.freeze([...ancestors]);
    const nextAncestors = [...ancestors, roNode.id];
    const rawChildren = [];
    for (let i = 0; i < roNode.childIds.length; i += 1) {
      const childBranch = buildBranch(roNode.childIds[i], depth + 1, nextAncestors);
      if (childBranch) rawChildren.push(childBranch);
    }
    const frozenChildren = Object.freeze(rawChildren);
    return Object.freeze({
      node: roNode,
      depth,
      ancestors: frozenAncestors,
      hasChildren: frozenChildren.length > 0,
      children: frozenChildren,
    });
  };

  const rootBranches = [];
  for (let i = 0; i < page.rootNodeIds.length; i += 1) {
    const b = buildBranch(page.rootNodeIds[i], 0, []);
    if (b) rootBranches.push(b);
  }
  const tree = Object.freeze(rootBranches);
  meta.readonlyPageTrees.set(pageId, {
    rev: pageRev,
    hierarchyRev,
    tree,
    dirtyNodeIds: new Set(),
    flat: null,
  });
  return tree;
}

/**
 * Build or return a cached frozen read-only flattened page tree.
 */
export function getReadonlyFlatNodeTreeInStore(store, pageId, onPageMissing) {
  const tree = getReadonlyNodeTreeInStore(store, pageId, onPageMissing);
  const meta = getStoreMeta(store);
  const entry = meta.readonlyPageTrees.get(pageId);
  if (entry?.flat) {
    return entry.flat;
  }

  const flat = [];
  const walk = (items) => {
    for (let i = 0; i < items.length; i += 1) {
      const item = items[i];
      flat.push(Object.freeze({
        node: item.node,
        depth: item.depth,
        ancestors: item.ancestors,
        hasChildren: item.hasChildren,
      }));
      if (item.children.length > 0) {
        walk(item.children);
      }
    }
  };
  walk(tree);
  const frozenFlat = Object.freeze(flat);
  if (entry) {
    entry.flat = frozenFlat;
  }
  return frozenFlat;
}

/**
 * Build or retrieve the O(1) Main Component index (`componentId -> nodeId`) for a document.
 */
export function getComponentIndexForDoc(store, documentId) {
  const meta = getStoreMeta(store);
  let index = meta.componentIndexByDoc.get(documentId);
  if (!index) {
    index = new Map();
    const instIndex = new Map();
    for (const node of store.nodesById.values()) {
      if (node.documentId !== documentId) continue;
      if (node.type === NODE_TYPES.COMPONENT && typeof node.componentId === 'string' && node.componentId.trim()) {
        index.set(node.componentId, node.id);
      } else if (node.type === NODE_TYPES.INSTANCE && typeof node.componentId === 'string' && node.componentId.trim()) {
        let set = instIndex.get(node.componentId);
        if (!set) {
          set = new Set();
          instIndex.set(node.componentId, set);
        }
        set.add(node.id);
      }
    }
    meta.componentIndexByDoc.set(documentId, index);
    meta.instanceIndexByDoc.set(documentId, instIndex);
  }
  return index;
}

/**
 * Build or retrieve the O(1) Instance index (`componentId -> Set<nodeId>`) for a document.
 */
export function getInstanceIndexForDoc(store, documentId) {
  const meta = getStoreMeta(store);
  if (!meta.instanceIndexByDoc.has(documentId)) {
    getComponentIndexForDoc(store, documentId);
  }
  return meta.instanceIndexByDoc.get(documentId);
}
