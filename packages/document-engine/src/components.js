import {
  NODE_TYPES,
  cloneValue,
  generateId,
} from './constants.js';
import {
  deepFreeze,
  getComponentDefRevisionInStore,
  getComponentIndexForDoc,
  getInstanceIndexForDoc,
  getStoreMeta,
} from './storeCache.js';

export const OVERRIDABLE_ROOT_KEYS = Object.freeze([
  'name',
  'visible',
  'locked',
  'opacity',
  'size',
  'rotation',
  'fills',
  'strokes',
  'effects',
  'metadata',
  'text',
  'vectorPath',
]);

export const OVERRIDABLE_INNER_KEYS = Object.freeze([
  'name',
  'visible',
  'locked',
  'opacity',
  'position',
  'size',
  'rotation',
  'fills',
  'strokes',
  'effects',
  'metadata',
  'text',
  'vectorPath',
]);

const OVERRIDABLE_ROOT_SET = new Set(OVERRIDABLE_ROOT_KEYS);
const OVERRIDABLE_INNER_SET = new Set(OVERRIDABLE_INNER_KEYS);

function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

/**
 * Generate a stable unique identifier for a Main Component.
 * @returns {string}
 */
export function generateComponentId() {
  return generateId('cmp');
}

/**
 * @param {object | null | undefined} node
 * @returns {boolean}
 */
export function isComponentNode(node) {
  return Boolean(node) && node.type === NODE_TYPES.COMPONENT;
}

/**
 * @param {object | null | undefined} node
 * @returns {boolean}
 */
export function isInstanceNode(node) {
  return Boolean(node) && node.type === NODE_TYPES.INSTANCE;
}

/**
 * Normalize an instance overrides structure safely.
 * @param {unknown} raw
 * @returns {{ root: Record<string, any>, nodes: Record<string, Record<string, any>> }}
 */
export function normalizeOverrides(raw) {
  const root = {};
  const nodes = {};
  if (!isPlainObject(raw)) {
    return { root, nodes };
  }
  if (isPlainObject(raw.root)) {
    for (const [key, value] of Object.entries(raw.root)) {
      if (OVERRIDABLE_ROOT_SET.has(key) && value !== undefined) {
        root[key] = cloneValue(value);
      }
    }
  }
  if (isPlainObject(raw.nodes)) {
    for (const [pathKey, patch] of Object.entries(raw.nodes)) {
      if (!pathKey || !isPlainObject(patch)) continue;
      const cleaned = {};
      for (const [key, value] of Object.entries(patch)) {
        if (OVERRIDABLE_INNER_SET.has(key) && value !== undefined) {
          cleaned[key] = cloneValue(value);
        }
      }
      if (Object.keys(cleaned).length > 0) {
        nodes[pathKey] = cleaned;
      }
    }
  }
  return { root, nodes };
}

/**
 * Normalize Main Component metadata safely.
 * @param {unknown} raw
 * @returns {{ description: string, properties: Record<string, any> }}
 */
export function normalizeComponentMeta(raw) {
  if (!isPlainObject(raw)) {
    return { description: '', properties: {} };
  }
  return {
    description: typeof raw.description === 'string' ? raw.description : '',
    properties: isPlainObject(raw.properties) ? cloneValue(raw.properties) : {},
  };
}

/**
 * Remap slash-delimited override node path keys using a nodeIdMap (used during cloning).
 * @param {Record<string, Record<string, any>>} nodesOverrides
 * @param {Map<string, string>} nodeIdMap
 * @returns {Record<string, Record<string, any>>}
 */
export function remapOverrideNodePaths(nodesOverrides, nodeIdMap) {
  if (!isPlainObject(nodesOverrides) || !(nodeIdMap instanceof Map)) return {};
  const next = {};
  for (const [pathKey, patch] of Object.entries(nodesOverrides)) {
    const remappedKey = String(pathKey)
      .split('/')
      .map((seg) => nodeIdMap.get(seg) ?? seg)
      .join('/');
    next[remappedKey] = cloneValue(patch);
  }
  return next;
}

/**
 * Collect all Main Component nodes in a document.
 * @param {{ documentsById: Map, pagesById: Map, nodesById: Map }} store
 * @param {string} documentId
 * @returns {Array<object>}
 */
export function listComponentsInStore(store, documentId) {
  const doc = store?.documentsById?.get(documentId);
  if (!doc) return [];
  const results = [];
  for (const pageId of doc.pageIds || []) {
    const page = store.pagesById.get(pageId);
    if (!page) continue;
    const visit = (nodeId) => {
      const node = store.nodesById.get(nodeId);
      if (!node) return;
      if (node.type === NODE_TYPES.COMPONENT && typeof node.componentId === 'string') {
        results.push(cloneValue(node));
      }
      for (const childId of node.childIds || []) {
        visit(childId);
      }
    };
    for (const rootId of page.rootNodeIds || []) {
      visit(rootId);
    }
  }
  return results;
}

/**
 * Find a Main Component node by its stable componentId inside a document.
 * @param {{ documentsById: Map, pagesById: Map, nodesById: Map }} store
 * @param {string} documentId
 * @param {string} componentId
 * @returns {object | null}
 */
export function findMainComponentByIdInStore(store, documentId, componentId) {
  if (!store || !documentId || typeof componentId !== 'string' || !componentId.trim()) {
    return null;
  }
  const index = getComponentIndexForDoc(store, documentId);
  const nodeId = index.get(componentId);
  if (nodeId) {
    const indexed = store.nodesById.get(nodeId);
    if (
      indexed &&
      indexed.documentId === documentId &&
      indexed.type === NODE_TYPES.COMPONENT &&
      indexed.componentId === componentId
    ) {
      return indexed;
    }
  }
  // Fallback if store was mutated externally outside Document Engine APIs
  for (const node of store.nodesById.values()) {
    if (
      node.documentId === documentId &&
      node.type === NODE_TYPES.COMPONENT &&
      node.componentId === componentId
    ) {
      index.set(componentId, node.id);
      return node;
    }
  }
  return null;
}

/**
 * Find the nearest enclosing Main Component ancestor of a node (or the node itself if COMPONENT).
 * @param {{ nodesById: Map }} store
 * @param {string | null | undefined} nodeId
 * @returns {object | null}
 */
export function findEnclosingComponentInStore(store, nodeId) {
  let cursorId = nodeId ?? null;
  const visited = new Set();
  while (cursorId) {
    if (visited.has(cursorId)) break;
    visited.add(cursorId);
    const node = store?.nodesById?.get(cursorId);
    if (!node) break;
    if (node.type === NODE_TYPES.COMPONENT && typeof node.componentId === 'string') {
      return node;
    }
    cursorId = node.parentId ?? null;
  }
  return null;
}

/**
 * Find all INSTANCE nodes referencing a given componentId within a document.
 * @param {{ documentsById: Map, pagesById: Map, nodesById: Map }} store
 * @param {string} documentId
 * @param {string} componentId
 * @returns {Array<object>}
 */
export function findInstancesOfComponentInStore(store, documentId, componentId) {
  if (!store || !documentId || typeof componentId !== 'string' || !componentId.trim()) {
    return [];
  }
  const instIndex = getInstanceIndexForDoc(store, documentId);
  const idSet = instIndex?.get(componentId);
  if (!idSet || idSet.size === 0) {
    return [];
  }
  const results = [];
  for (const nid of idSet) {
    const node = store.nodesById.get(nid);
    if (
      node &&
      node.documentId === documentId &&
      node.type === NODE_TYPES.INSTANCE &&
      node.componentId === componentId
    ) {
      results.push(cloneValue(node));
    }
  }
  return results;
}

/**
 * Collect all componentIds directly referenced by INSTANCE nodes inside a node subtree.
 * @param {{ nodesById: Map }} store
 * @param {string} rootNodeId
 * @returns {Set<string>}
 */
export function collectReferencedComponentIdsInSubtree(store, rootNodeId) {
  const refs = new Set();
  const stack = [rootNodeId];
  const visited = new Set();
  while (stack.length > 0) {
    const nid = stack.pop();
    if (!nid || visited.has(nid)) continue;
    visited.add(nid);
    const node = store?.nodesById?.get(nid);
    if (!node) continue;
    if (node.type === NODE_TYPES.INSTANCE && typeof node.componentId === 'string') {
      refs.add(node.componentId);
    }
    for (const cid of node.childIds || []) {
      stack.push(cid);
    }
  }
  return refs;
}

/**
 * Check whether placing an instance of `targetComponentId` inside `containerComponentId`
 * would create a circular component dependency (self-reference or indirect cycle).
 * @param {{ documentsById: Map, pagesById: Map, nodesById: Map }} store
 * @param {string} documentId
 * @param {string} containerComponentId
 * @param {string} targetComponentId
 * @returns {boolean}
 */
export function wouldCreateComponentCycleInStore(store, documentId, containerComponentId, targetComponentId) {
  if (!containerComponentId || !targetComponentId) return false;
  if (containerComponentId === targetComponentId) return true;

  const visited = new Set();
  const queue = [targetComponentId];
  while (queue.length > 0) {
    const cid = queue.shift();
    if (cid === containerComponentId) return true;
    if (visited.has(cid)) continue;
    visited.add(cid);
    const main = findMainComponentByIdInStore(store, documentId, cid);
    if (!main) continue;
    const refs = collectReferencedComponentIdsInSubtree(store, main.id);
    for (const refId of refs) {
      if (refId === containerComponentId) return true;
      if (!visited.has(refId)) queue.push(refId);
    }
  }
  return false;
}

/**
 * Merge a single override patch into a target node object (shallow-merging metadata and text).
 * @param {object} targetNode
 * @param {Record<string, any> | null | undefined} patch
 * @param {Set<string>} allowedKeys
 * @returns {object}
 */
export function applyOverridePatchToNode(targetNode, patch, allowedKeys) {
  if (!isPlainObject(patch)) return targetNode;
  const next = targetNode;
  for (const [key, rawValue] of Object.entries(patch)) {
    if (!allowedKeys.has(key) || rawValue === undefined) continue;
    if (key === 'metadata' && isPlainObject(rawValue)) {
      next.metadata = {
        ...(isPlainObject(next.metadata) ? next.metadata : {}),
        ...cloneValue(rawValue),
      };
    } else if (key === 'text' && isPlainObject(rawValue)) {
      const mergedText = {
        ...(isPlainObject(next.text) ? next.text : {}),
        ...cloneValue(rawValue),
      };
      next.text = mergedText;
      if (typeof mergedText.characters === 'string') {
        next.metadata = {
          ...(isPlainObject(next.metadata) ? next.metadata : {}),
          text: mergedText.characters,
        };
      }
      if (Array.isArray(rawValue.fills)) {
        next.fills = cloneValue(rawValue.fills);
      }
    } else if (key === 'position' && isPlainObject(rawValue)) {
      next.position = {
        x: Number.isFinite(rawValue.x) ? rawValue.x : next.position.x,
        y: Number.isFinite(rawValue.y) ? rawValue.y : next.position.y,
      };
    } else if (key === 'size' && isPlainObject(rawValue)) {
      next.size = {
        width: Number.isFinite(rawValue.width) && rawValue.width >= 0 ? rawValue.width : next.size.width,
        height: Number.isFinite(rawValue.height) && rawValue.height >= 0 ? rawValue.height : next.size.height,
      };
    } else {
      next[key] = cloneValue(rawValue);
      if (key === 'fills' && next.type === NODE_TYPES.TEXT && isPlainObject(next.text) && Array.isArray(rawValue)) {
        next.text = { ...next.text, fills: cloneValue(rawValue) };
      }
    }
  }
  return next;
}

function mergeOverrideMaps(innerMap, outerMap) {
  const merged = {};
  if (isPlainObject(innerMap)) {
    for (const [k, v] of Object.entries(innerMap)) {
      if (isPlainObject(v)) merged[k] = cloneValue(v);
    }
  }
  if (isPlainObject(outerMap)) {
    for (const [k, v] of Object.entries(outerMap)) {
      if (!isPlainObject(v)) continue;
      const base = isPlainObject(merged[k]) ? merged[k] : {};
      const combined = { ...base };
      for (const [pk, pv] of Object.entries(v)) {
        if (pk === 'metadata' && isPlainObject(pv) && isPlainObject(combined.metadata)) {
          combined.metadata = { ...combined.metadata, ...cloneValue(pv) };
        } else if (pk === 'text' && isPlainObject(pv) && isPlainObject(combined.text)) {
          combined.text = { ...combined.text, ...cloneValue(pv) };
        } else {
          combined[pk] = cloneValue(pv);
        }
      }
      merged[k] = combined;
    }
  }
  return merged;
}

function sliceOverridesForPrefix(overridesMap, prefix) {
  const sliced = {};
  if (!isPlainObject(overridesMap) || !prefix) return sliced;
  const fullPrefix = `${prefix}/`;
  for (const [k, v] of Object.entries(overridesMap)) {
    if (k.startsWith(fullPrefix)) {
      sliced[k.slice(fullPrefix.length)] = cloneValue(v);
    }
  }
  return sliced;
}

/**
 * Pure virtual resolution of an INSTANCE node into its effective node + descendant tree
 * without mutating the store or duplicating Main Component definitions in storage.
 *
 * Uses `visitedComponentIds` as a runtime cycle guard.
 *
 * @param {{ documentsById: Map, pagesById: Map, nodesById: Map }} store
 * @param {object} instanceNode
 * @param {{
 *   visitedComponentIds?: Set<string>,
 *   ancestorNodeOverrides?: Record<string, Record<string, any>>,
 *   overridePathPrefix?: string,
 *   rootOverridePatch?: Record<string, any> | null,
 *   deltaX?: number,
 *   deltaY?: number,
 * }} [options]
 * @returns {{
 *   node: object,
 *   mainComponent: object | null,
 *   children: Array<object>,
 *   missingComponent: boolean,
 *   cycleDetected: boolean,
 *   overridePath: string,
 * }}
 */
export function resolveInstanceTreeInStore(store, instanceNode, options = {}) {
  const visited = options.visitedComponentIds ? new Set(options.visitedComponentIds) : new Set();
  const ancestorNodeOverrides = isPlainObject(options.ancestorNodeOverrides) ? options.ancestorNodeOverrides : {};
  const overridePathPrefix = options.overridePathPrefix || '';
  const extraDeltaX = Number.isFinite(options.deltaX) ? options.deltaX : 0;
  const extraDeltaY = Number.isFinite(options.deltaY) ? options.deltaY : 0;

  const main = findMainComponentByIdInStore(store, instanceNode.documentId, instanceNode.componentId);
  if (!main) {
    return {
      node: cloneValue(instanceNode),
      mainComponent: null,
      children: [],
      missingComponent: true,
      cycleDetected: false,
      overridePath: overridePathPrefix,
    };
  }

  if (visited.has(main.componentId)) {
    return {
      node: cloneValue(instanceNode),
      mainComponent: cloneValue(main),
      children: [],
      missingComponent: false,
      cycleDetected: true,
      overridePath: overridePathPrefix,
    };
  }

  visited.add(main.componentId);

  const normalizedOverrides = normalizeOverrides(instanceNode.overrides);
  const resolvedRoot = {
    ...cloneValue(main),
    id: instanceNode.id,
    documentId: instanceNode.documentId,
    pageId: instanceNode.pageId,
    type: NODE_TYPES.INSTANCE,
    parentId: instanceNode.parentId,
    childIds: [],
    position: {
      x: instanceNode.position.x + extraDeltaX,
      y: instanceNode.position.y + extraDeltaY,
    },
    locked: Boolean(instanceNode.locked),
    componentId: instanceNode.componentId,
    overrides: normalizedOverrides,
    createdAt: instanceNode.createdAt,
    updatedAt: instanceNode.updatedAt,
  };
  delete resolvedRoot.componentMeta;

  // Apply this instance's own root overrides
  applyOverridePatchToNode(resolvedRoot, normalizedOverrides.root, OVERRIDABLE_ROOT_SET);
  // Apply any outer-instance override targeting this nested instance node itself
  if (options.rootOverridePatch) {
    applyOverridePatchToNode(resolvedRoot, options.rootOverridePatch, OVERRIDABLE_INNER_SET);
  }

  // Merge override maps: this instance's overrides apply first, outer instance overrides win on conflict
  const effectiveNodeOverrides = mergeOverrideMaps(normalizedOverrides.nodes, ancestorNodeOverrides);

  const totalDeltaX = resolvedRoot.position.x - main.position.x;
  const totalDeltaY = resolvedRoot.position.y - main.position.y;

  const resolveChild = (sourceNodeId, depth, ancestors, localParentId) => {
    const src = store.nodesById.get(sourceNodeId);
    if (!src) return null;

    const currentPath = sourceNodeId;
    const fullPath = overridePathPrefix ? `${overridePathPrefix}/${currentPath}` : currentPath;
    const nodeOverride = effectiveNodeOverrides[currentPath] ?? null;

    if (src.type === NODE_TYPES.INSTANCE) {
      const nestedOuterOverrides = sliceOverridesForPrefix(effectiveNodeOverrides, currentPath);
      const nestedResolved = resolveInstanceTreeInStore(store, src, {
        visitedComponentIds: visited,
        ancestorNodeOverrides: nestedOuterOverrides,
        overridePathPrefix: fullPath,
        rootOverridePatch: nodeOverride,
        deltaX: totalDeltaX,
        deltaY: totalDeltaY,
      });
      const virtualNode = {
        ...nestedResolved.node,
        id: `${instanceNode.id}::${fullPath}`,
        sourceNodeId: src.id,
        overridePath: fullPath,
        isVirtual: true,
        instanceId: instanceNode.id,
        parentId: localParentId,
      };
      return {
        node: virtualNode,
        sourceNodeId: src.id,
        overridePath: fullPath,
        instanceId: instanceNode.id,
        isVirtual: true,
        isNestedInstance: true,
        missingComponent: nestedResolved.missingComponent,
        cycleDetected: nestedResolved.cycleDetected,
        depth,
        ancestors: [...ancestors],
        hasChildren: nestedResolved.children.length > 0,
        children: redepthBranch(nestedResolved.children, depth + 1, [...ancestors, virtualNode.id], virtualNode.id),
      };
    }

    const cloned = cloneValue(src);
    cloned.position = {
      x: cloned.position.x + totalDeltaX,
      y: cloned.position.y + totalDeltaY,
    };
    if (nodeOverride) {
      applyOverridePatchToNode(cloned, nodeOverride, OVERRIDABLE_INNER_SET);
    }
    const virtualId = `${instanceNode.id}::${fullPath}`;
    cloned.id = virtualId;
    cloned.sourceNodeId = src.id;
    cloned.overridePath = fullPath;
    cloned.isVirtual = true;
    cloned.instanceId = instanceNode.id;
    cloned.parentId = localParentId;

    const nextAncestors = [...ancestors, virtualId];
    const children = (src.childIds || [])
      .map((cid) => resolveChild(cid, depth + 1, nextAncestors, virtualId))
      .filter(Boolean);

    return {
      node: cloned,
      sourceNodeId: src.id,
      overridePath: fullPath,
      instanceId: instanceNode.id,
      isVirtual: true,
      isNestedInstance: false,
      depth,
      ancestors: [...ancestors],
      hasChildren: children.length > 0,
      children,
    };
  };

  const redepthBranch = (branches, startDepth, startAncestors, parentVirtualId) =>
    (branches || []).map((b) => {
      const nextNode = {
        ...b.node,
        parentId: parentVirtualId,
      };
      const nextAnc = [...startAncestors, nextNode.id];
      const nextChildren = redepthBranch(b.children, startDepth + 1, nextAnc, nextNode.id);
      return {
        ...b,
        node: nextNode,
        depth: startDepth,
        ancestors: [...startAncestors],
        hasChildren: nextChildren.length > 0,
        children: nextChildren,
      };
    });

  const children = (main.childIds || [])
    .map((cid) => resolveChild(cid, 1, [resolvedRoot.id], resolvedRoot.id))
    .filter(Boolean);

  return {
    node: resolvedRoot,
    mainComponent: cloneValue(main),
    children,
    missingComponent: false,
    cycleDetected: false,
    overridePath: overridePathPrefix,
  };
}

/**
 * Revision-cached, deeply frozen read-only variant of `resolveInstanceTreeInStore`
 * for trusted rendering and hit-test engines.
 */
export function resolveInstanceTreeReadonlyInStore(store, instanceNode) {
  if (!store || !instanceNode || instanceNode.type !== NODE_TYPES.INSTANCE) {
    return null;
  }
  const docId = instanceNode.documentId;
  const meta = getStoreMeta(store);
  const compDefRev = getComponentDefRevisionInStore(store, docId);
  const instRev = meta.nodeRevisions.get(instanceNode.id) || 0;

  let docCache = meta.resolvedInstanceCache.get(docId);
  if (!docCache || docCache.compDefRev !== compDefRev) {
    docCache = { compDefRev, byId: new Map() };
    meta.resolvedInstanceCache.set(docId, docCache);
  }

  const cached = docCache.byId.get(instanceNode.id);
  if (cached && cached.instRev === instRev) {
    return cached.value;
  }

  const liveNode = store.nodesById.get(instanceNode.id) || instanceNode;
  const resolved = deepFreeze(resolveInstanceTreeInStore(store, liveNode));
  docCache.byId.set(instanceNode.id, { instRev, value: resolved });
  return resolved;
}

/**
 * Flatten the resolved virtual children of an instance for Inspector override editing.
 * @param {object} resolvedTree
 * @returns {Array<{ node: object, overridePath: string, sourceNodeId: string, depth: number, isNestedInstance: boolean }>}
 */
export function flattenResolvedInstanceChildren(resolvedTree) {
  const flat = [];
  const walk = (items) => {
    for (const item of items || []) {
      flat.push({
        node: item.node,
        overridePath: item.overridePath,
        sourceNodeId: item.sourceNodeId,
        depth: item.depth,
        isNestedInstance: Boolean(item.isNestedInstance),
      });
      if (item.children && item.children.length > 0) {
        walk(item.children);
      }
    }
  };
  walk(resolvedTree?.children);
  return flat;
}

/**
 * Collect all image asset IDs referenced inside instance fill overrides.
 * @param {Array<object>} nodes
 * @returns {Set<string>}
 */
export function collectComponentOverrideAssetIds(nodes) {
  const assetIds = new Set();
  const scanFills = (fills) => {
    if (!Array.isArray(fills)) return;
    for (const fill of fills) {
      if (fill && fill.type === 'IMAGE' && typeof fill.assetId === 'string' && fill.assetId.trim()) {
        assetIds.add(fill.assetId.trim());
      }
    }
  };
  for (const node of nodes || []) {
    if (!node || !isPlainObject(node.overrides)) continue;
    scanFills(node.overrides.root?.fills);
    if (isPlainObject(node.overrides.nodes)) {
      for (const patch of Object.values(node.overrides.nodes)) {
        if (isPlainObject(patch)) {
          scanFills(patch.fills);
        }
      }
    }
  }
  return assetIds;
}

/**
 * Verify that a slash-delimited override node path (`id` or `nestedInstId/innerId`) points
 * to an existing descendant node inside the Main Component (or nested Main Components).
 * @param {{ nodesById: Map }} store
 * @param {string} documentId
 * @param {object} mainComponentNode
 * @param {string} pathKey
 * @returns {boolean}
 */
export function isValidOverridePathInStore(store, documentId, mainComponentNode, pathKey) {
  if (!store?.nodesById || !mainComponentNode || typeof pathKey !== 'string' || !pathKey) {
    return false;
  }
  const segments = pathKey.split('/');
  if (segments.some((s) => !s)) return false;

  const isDescendantOf = (candidateNode, ancestorId) => {
    let cursor = candidateNode?.parentId ?? null;
    const seen = new Set();
    while (cursor) {
      if (cursor === ancestorId) return true;
      if (seen.has(cursor)) return false;
      seen.add(cursor);
      const parent = store.nodesById.get(cursor);
      if (!parent) return false;
      cursor = parent.parentId ?? null;
    }
    return false;
  };

  let currentComp = mainComponentNode;
  const visitedCompIds = new Set(currentComp.componentId ? [currentComp.componentId] : []);

  for (let i = 0; i < segments.length; i += 1) {
    const segId = segments[i];
    const targetNode = store.nodesById.get(segId);
    if (!targetNode || targetNode.documentId !== documentId) {
      return false;
    }
    if (!isDescendantOf(targetNode, currentComp.id)) {
      return false;
    }
    if (i < segments.length - 1) {
      if (targetNode.type !== NODE_TYPES.INSTANCE || typeof targetNode.componentId !== 'string') {
        return false;
      }
      if (visitedCompIds.has(targetNode.componentId)) {
        return false;
      }
      const nextComp = findMainComponentByIdInStore(store, documentId, targetNode.componentId);
      if (!nextComp) {
        return false;
      }
      visitedCompIds.add(targetNode.componentId);
      currentComp = nextComp;
    }
  }
  return true;
}

/**
 * Validate all Component and Instance invariants for a document inside the store.
 * @param {{ documentsById: Map, pagesById: Map, nodesById: Map }} store
 * @param {string} documentId
 * @returns {string[]}
 */
export function validateComponentReferences(store, documentId) {
  const errors = [];
  const mainByComponentId = new Map();
  const instances = [];

  for (const node of store.nodesById.values()) {
    if (node.documentId !== documentId) continue;

    if (node.type === NODE_TYPES.COMPONENT) {
      if (typeof node.componentId !== 'string' || node.componentId.trim() === '') {
        errors.push(`Component node "${node.id}" must define a non-empty componentId.`);
        continue;
      }
      if (mainByComponentId.has(node.componentId)) {
        errors.push(
          `Duplicate componentId "${node.componentId}" shared by nodes "${mainByComponentId.get(node.componentId).id}" and "${node.id}".`,
        );
      } else {
        mainByComponentId.set(node.componentId, node);
      }
      if (node.componentMeta !== undefined && !isPlainObject(node.componentMeta)) {
        errors.push(`Component node "${node.id}" componentMeta must be a plain object.`);
      }
    } else if (node.type === NODE_TYPES.INSTANCE) {
      if (typeof node.componentId !== 'string' || node.componentId.trim() === '') {
        errors.push(`Instance node "${node.id}" must define a non-empty componentId.`);
        continue;
      }
      if (Array.isArray(node.childIds) && node.childIds.length > 0) {
        errors.push(`Instance node "${node.id}" cannot own direct childIds (virtual reference model).`);
      }
      if (node.overrides !== undefined && !isPlainObject(node.overrides)) {
        errors.push(`Instance node "${node.id}" overrides must be a plain object.`);
      } else if (isPlainObject(node.overrides)) {
        if (node.overrides.root !== undefined && !isPlainObject(node.overrides.root)) {
          errors.push(`Instance node "${node.id}" overrides.root must be a plain object.`);
        }
        if (node.overrides.nodes !== undefined && !isPlainObject(node.overrides.nodes)) {
          errors.push(`Instance node "${node.id}" overrides.nodes must be a plain object.`);
        }
      }
      instances.push(node);
    }
  }

  // Verify instance references point to existing Main Components in the same document
  // and override target paths point to valid existing descendant nodes.
  for (const inst of instances) {
    const targetMain = mainByComponentId.get(inst.componentId);
    if (!targetMain) {
      errors.push(`Instance node "${inst.id}" references missing componentId "${inst.componentId}".`);
      continue;
    }
    if (isPlainObject(inst.overrides?.nodes)) {
      for (const pathKey of Object.keys(inst.overrides.nodes)) {
        if (!isValidOverridePathInStore(store, documentId, targetMain, pathKey)) {
          errors.push(
            `Instance node "${inst.id}" overrides.nodes references missing or invalid node path "${pathKey}".`,
          );
        }
      }
    }
  }

  // Build component dependency graph & detect circular component references
  const graph = new Map();
  for (const [componentId, mainNode] of mainByComponentId.entries()) {
    const refs = collectReferencedComponentIdsInSubtree(store, mainNode.id);
    if (refs.has(componentId)) {
      errors.push(`Circular component reference detected: component "${componentId}" contains an instance of itself.`);
    }
    graph.set(componentId, refs);
  }

  const state = new Map(); // 0=unvisited, 1=visiting, 2=done
  const reportedCycles = new Set();

  const dfs = (cid, trail) => {
    state.set(cid, 1);
    const deps = graph.get(cid);
    if (deps) {
      for (const depId of deps) {
        if (!mainByComponentId.has(depId)) continue;
        if (depId === cid) continue; // already reported self-cycle
        const depState = state.get(depId) || 0;
        if (depState === 1) {
          const key = [...trail, depId].sort().join('->');
          if (!reportedCycles.has(key)) {
            reportedCycles.add(key);
            errors.push(`Circular component reference detected: ${[...trail, depId].join(' -> ')}.`);
          }
        } else if (depState === 0) {
          dfs(depId, [...trail, depId]);
        }
      }
    }
    state.set(cid, 2);
  };

  for (const componentId of mainByComponentId.keys()) {
    if ((state.get(componentId) || 0) === 0) {
      dfs(componentId, [componentId]);
    }
  }

  return errors;
}
