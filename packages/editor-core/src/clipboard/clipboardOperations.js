import {
  NODE_TYPES,
  generateComponentId,
  generateId,
  isContainerNodeType,
  remapOverrideNodePaths,
} from '../../../document-engine/src/index.js';
import { isValidAssetId } from '../../../graphics-engine/src/index.js';
import {
  captureSubtreeSnapshot,
  cloneHistoryValue,
  filterRootNodeIds,
} from '../history/historySnapshots.js';
import {
  recordDuplicateNode,
  recordPasteNodes,
} from '../history/historyIntegration.js';
import {
  isEffectivelyHidden,
  isEffectivelyLocked,
} from '../layers/layerOperations.js';

export const CLIPBOARD_SCHEMA_VERSION = 1;
export const DEFAULT_CLIPBOARD_OFFSET = 16;

function sanitizeFillsForCopyOrPaste(fills, availableAssetIds = null) {
  if (!Array.isArray(fills)) return [];
  const next = cloneHistoryValue(fills);
  for (const fill of next) {
    if (!fill || fill.type !== 'IMAGE') continue;
    if (fill.assetId !== null && fill.assetId !== undefined) {
      if (!isValidAssetId(fill.assetId)) {
        fill.assetId = null;
      } else if (availableAssetIds instanceof Set && !availableAssetIds.has(String(fill.assetId).trim())) {
        fill.assetId = null;
      }
    }
  }
  return next;
}

function collectTreeOrderMap(documentEngine, pageId) {
  const rankMap = new Map();
  if (!documentEngine || !pageId) return rankMap;
  try {
    const flat = documentEngine.flattenNodeTree(pageId);
    for (let i = 0; i < flat.length; i += 1) {
      if (flat[i]?.node?.id) {
        rankMap.set(flat[i].node.id, i);
      }
    }
  } catch {
    // Page might not exist or be flattened; fallback to input order
  }
  return rankMap;
}

function collectDetachedFallbacksForTree(documentEngine, branch, fallbacks = {}) {
  if (!branch?.node) return fallbacks;
  const n = branch.node;
  if (n.type === NODE_TYPES.INSTANCE && typeof documentEngine.resolveInstanceTree === 'function') {
    try {
      const resolved = documentEngine.resolveInstanceTree(n);
      if (resolved && !resolved.missingComponent && !resolved.cycleDetected && resolved.node) {
        fallbacks[n.id] = cloneHistoryValue({
          node: resolved.node,
          children: resolved.children || [],
        });
      }
    } catch {
      // Safe fallback: skip if instance resolution fails
    }
  }
  for (const child of branch.children || []) {
    collectDetachedFallbacksForTree(documentEngine, child, fallbacks);
  }
  return fallbacks;
}

/**
 * Capture an independent, deep-cloned clipboard snapshot for the selected nodes.
 * Preserves hierarchy, properties, styles, transforms, text, vectorPath, component/instance refs,
 * asset refs, and detached fallbacks for instances whose Main Component might be deleted later.
 */
export function copySelectionToClipboard({
  documentEngine,
  selectionEngine = null,
  nodeIds = null,
  expandedIds = null,
} = {}) {
  if (!documentEngine) {
    return { copied: false, count: 0, payload: null };
  }

  const candidateIds = Array.isArray(nodeIds)
    ? nodeIds
    : (selectionEngine?.getSelectedNodeIds?.() || []);

  const uniqueValidIds = [];
  const seen = new Set();
  for (const rawId of candidateIds) {
    if (typeof rawId !== 'string' || !rawId || seen.has(rawId)) continue;
    if (!documentEngine.getNode(rawId)) continue;
    seen.add(rawId);
    uniqueValidIds.push(rawId);
  }

  if (uniqueValidIds.length === 0) {
    return { copied: false, count: 0, payload: null };
  }

  const rootIds = filterRootNodeIds(documentEngine, uniqueValidIds);
  if (rootIds.length === 0) {
    return { copied: false, count: 0, payload: null };
  }

  const firstNode = documentEngine.getNode(rootIds[0]);
  const rankMap = collectTreeOrderMap(documentEngine, firstNode?.pageId);
  const orderedRootIds = [...rootIds].sort((a, b) => {
    const ra = rankMap.has(a) ? rankMap.get(a) : Infinity;
    const rb = rankMap.has(b) ? rankMap.get(b) : Infinity;
    return ra - rb;
  });

  const items = [];
  for (const rootId of orderedRootIds) {
    const snap = captureSubtreeSnapshot(documentEngine, rootId);
    if (!snap) continue;
    const expandedSnapshotIds = [];
    if (expandedIds && typeof expandedIds.has === 'function') {
      const collectExp = (branch) => {
        if (!branch?.node?.id) return;
        if (expandedIds.has(branch.node.id)) expandedSnapshotIds.push(branch.node.id);
        for (const ch of branch.children || []) collectExp(ch);
      };
      collectExp(snap.tree);
    }
    const detachedFallbacks = collectDetachedFallbacksForTree(documentEngine, snap.tree);
    items.push({
      rootId: snap.rootId,
      sourceDocumentId: snap.tree.node.documentId,
      sourcePageId: snap.pageId,
      sourceParentId: snap.parentId ?? null,
      sourceIndex: snap.index,
      tree: snap.tree,
      detachedFallbacks,
      expandedNodeIds: expandedSnapshotIds,
    });
  }

  if (items.length === 0) {
    return { copied: false, count: 0, payload: null };
  }

  const payload = {
    schemaVersion: CLIPBOARD_SCHEMA_VERSION,
    documentId: firstNode?.documentId ?? null,
    sourcePageId: firstNode?.pageId ?? null,
    copiedAt: Date.now(),
    pasteCount: 0,
    items,
  };

  return {
    copied: true,
    count: items.length,
    payload,
  };
}

function wouldCreateCycleOnEngine(documentEngine, documentId, targetParentId, targetComponentId) {
  if (!targetParentId || !targetComponentId) return false;
  let cursor = documentEngine.getNode(targetParentId);
  let enclosingComp = null;
  const visited = new Set();
  while (cursor && !visited.has(cursor.id)) {
    visited.add(cursor.id);
    if (cursor.type === NODE_TYPES.COMPONENT && typeof cursor.componentId === 'string') {
      enclosingComp = cursor;
      break;
    }
    cursor = cursor.parentId ? documentEngine.getNode(cursor.parentId) : null;
  }
  if (!enclosingComp) return false;
  if (enclosingComp.componentId === targetComponentId) return true;

  const seenComp = new Set();
  const queue = [targetComponentId];
  while (queue.length > 0) {
    const cid = queue.shift();
    if (cid === enclosingComp.componentId) return true;
    if (seenComp.has(cid)) continue;
    seenComp.add(cid);
    const main = documentEngine.findMainComponentById?.(documentId, cid);
    if (!main) continue;
    const stack = [main.id];
    const visitedNodes = new Set();
    while (stack.length > 0) {
      const nid = stack.pop();
      if (!nid || visitedNodes.has(nid)) continue;
      visitedNodes.add(nid);
      const node = documentEngine.getNode(nid);
      if (!node) continue;
      if (node.type === NODE_TYPES.INSTANCE && typeof node.componentId === 'string') {
        if (node.componentId === enclosingComp.componentId) return true;
        if (!seenComp.has(node.componentId)) queue.push(node.componentId);
      }
      for (const ch of node.childIds || []) stack.push(ch);
    }
  }
  return false;
}

function subtreeContainsCyclicInstance(branch, componentIdMap, documentEngine, documentId, targetParentId) {
  if (!branch?.node) return false;
  const n = branch.node;
  if (n.type === NODE_TYPES.INSTANCE && typeof n.componentId === 'string') {
    const resolvedCompId = componentIdMap.get(n.componentId) ?? n.componentId;
    if (wouldCreateCycleOnEngine(documentEngine, documentId, targetParentId, resolvedCompId)) {
      return true;
    }
  }
  for (const ch of branch.children || []) {
    if (subtreeContainsCyclicInstance(ch, componentIdMap, documentEngine, documentId, targetParentId)) {
      return true;
    }
  }
  return false;
}

function buildValidOverrideNodesForMain(documentEngine, documentId, mainComp, overridesNodes) {
  if (!overridesNodes || typeof overridesNodes !== 'object') return {};
  if (!mainComp) return {};
  const fakeStoreNodes = new Map();
  const collectSubtree = (nid) => {
    const node = documentEngine.getNode(nid);
    if (!node || fakeStoreNodes.has(nid)) return;
    fakeStoreNodes.set(nid, node);
    for (const cid of node.childIds || []) collectSubtree(cid);
  };
  collectSubtree(mainComp.id);
  // Also allow nested component subtrees referenced by instances inside mainComp
  const visitInstances = (nid, visitedComps = new Set()) => {
    const node = fakeStoreNodes.get(nid) || documentEngine.getNode(nid);
    if (!node) return;
    fakeStoreNodes.set(node.id, node);
    if (node.type === NODE_TYPES.INSTANCE && node.componentId && !visitedComps.has(node.componentId)) {
      visitedComps.add(node.componentId);
      const nestedMain = documentEngine.findMainComponentById?.(documentId, node.componentId);
      if (nestedMain) {
        const stack = [nestedMain.id];
        while (stack.length > 0) {
          const curId = stack.pop();
          const cur = documentEngine.getNode(curId);
          if (!cur || fakeStoreNodes.has(cur.id)) continue;
          fakeStoreNodes.set(cur.id, cur);
          for (const ch of cur.childIds || []) stack.push(ch);
          if (cur.type === NODE_TYPES.INSTANCE && cur.componentId && !visitedComps.has(cur.componentId)) {
            visitInstances(cur.id, visitedComps);
          }
        }
      }
    }
    for (const cid of node.childIds || []) visitInstances(cid, visitedComps);
  };
  visitInstances(mainComp.id);

  const fakeStore = { nodesById: fakeStoreNodes };
  const cleaned = {};
  for (const [pathKey, patch] of Object.entries(overridesNodes)) {
    if (!patch || typeof patch !== 'object') continue;
    // Fallback check against live main component descendants
    let valid = false;
    try {
      // Use direct path verification over fakeStore
      const segments = String(pathKey).split('/');
      if (segments.every(Boolean)) {
        valid = true;
        let curComp = mainComp;
        for (let i = 0; i < segments.length; i += 1) {
          const target = fakeStore.nodesById.get(segments[i]);
          if (!target || target.documentId !== documentId) {
            valid = false;
            break;
          }
          // Verify descendant of curComp
          let anc = target.parentId;
          let isDesc = false;
          const seenAnc = new Set();
          while (anc && !seenAnc.has(anc)) {
            if (anc === curComp.id) { isDesc = true; break; }
            seenAnc.add(anc);
            anc = fakeStore.nodesById.get(anc)?.parentId ?? null;
          }
          if (!isDesc) { valid = false; break; }
          if (i < segments.length - 1) {
            if (target.type !== NODE_TYPES.INSTANCE || !target.componentId) {
              valid = false;
              break;
            }
            curComp = documentEngine.findMainComponentById?.(documentId, target.componentId);
            if (!curComp) { valid = false; break; }
          }
        }
      }
    } catch {
      valid = false;
    }
    if (valid) {
      cleaned[pathKey] = cloneHistoryValue(patch);
    }
  }
  return cleaned;
}

/**
 * Compute combined axis-aligned bounding box across clipboard root items
 * so "Paste Here" anchors the copied selection center onto target cursor coordinates
 * while preserving exact relative distances, sizes, and aspect ratios.
 */
export function computeClipboardBounds(items = []) {
  if (!Array.isArray(items) || items.length === 0) return null;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  const visitBranch = (branch) => {
    const n = branch?.node;
    if (!n) return;
    const x = Number(n.position?.x ?? 0);
    const y = Number(n.position?.y ?? 0);
    const w = Math.max(0, Number(n.size?.width ?? 0));
    const h = Math.max(0, Number(n.size?.height ?? 0));
    if (Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(w) && Number.isFinite(h)) {
      const rot = Number(n.rotation ?? 0);
      if (rot && w > 0 && h > 0) {
        const rad = (rot * Math.PI) / 180;
        const cos = Math.cos(rad);
        const sin = Math.sin(rad);
        const cx = x + w / 2;
        const cy = y + h / 2;
        const hw = w / 2;
        const hh = h / 2;
        const corners = [
          [-hw, -hh],
          [hw, -hh],
          [hw, hh],
          [-hw, hh],
        ];
        for (const [lx, ly] of corners) {
          const wx = cx + lx * cos - ly * sin;
          const wy = cy + lx * sin + ly * cos;
          if (wx < minX) minX = wx;
          if (wy < minY) minY = wy;
          if (wx > maxX) maxX = wx;
          if (wy > maxY) maxY = wy;
        }
      } else {
        if (x < minX) minX = x;
        if (y < minY) minY = y;
        if (x + w > maxX) maxX = x + w;
        if (y + h > maxY) maxY = y + h;
      }
    }
    for (const child of branch.children || []) {
      visitBranch(child);
    }
  };

  for (const item of items) {
    if (item?.tree) {
      visitBranch(item.tree);
    }
  }

  if (!Number.isFinite(minX) || !Number.isFinite(minY) || !Number.isFinite(maxX) || !Number.isFinite(maxY)) {
    return null;
  }

  const width = Math.max(0, maxX - minX);
  const height = Math.max(0, maxY - minY);
  return {
    x: minX,
    y: minY,
    width,
    height,
    centerX: minX + width / 2,
    centerY: minY + height / 2,
  };
}

/**
 * Paste clipboard items into the active page, generating fresh IDs, preserving hierarchy,
 * relative offsets, DEC-010 stacking order, styles/typography/fills/gradients/assets,
 * and component/instance semantics with full Undo/Redo & Selection integration.
 * When `targetPosition` (`{ x, y }` in Canvas document coordinates) is supplied,
 * performs "Paste Here" centered around `targetPosition`.
 */
export function pasteFromClipboard({
  documentEngine,
  documentId = null,
  targetPageId = null,
  clipboardPayload = null,
  historyManager = null,
  selectionEngine = null,
  targetPosition = null,
  offsetStep = DEFAULT_CLIPBOARD_OFFSET,
  preserveInteractions = false,
  availableAssetIds = null,
  onClone = null,
} = {}) {
  if (!documentEngine || !clipboardPayload || !Array.isArray(clipboardPayload.items) || clipboardPayload.items.length === 0) {
    return { pasted: false, reason: 'EMPTY_CLIPBOARD', nodes: [], nodeIds: [] };
  }

  const resolvedDocId = documentId || clipboardPayload.documentId || selectionEngine?.getState?.()?.documentId;
  const doc = resolvedDocId ? documentEngine.getDocument(resolvedDocId) : null;
  const pageId = targetPageId || doc?.activePageId;
  if (!doc || !pageId || !documentEngine.getPage(pageId)) {
    return { pasted: false, reason: 'PAGE_NOT_FOUND', nodes: [], nodeIds: [] };
  }

  const step = Number.isFinite(Number(offsetStep)) ? Number(offsetStep) : DEFAULT_CLIPBOARD_OFFSET;
  const nextPasteCount = (Number.isInteger(clipboardPayload.pasteCount) && clipboardPayload.pasteCount >= 0
    ? clipboardPayload.pasteCount
    : 0) + 1;

  const hasValidTarget = Boolean(
    targetPosition
    && typeof targetPosition === 'object'
    && Number.isFinite(Number(targetPosition.x))
    && Number.isFinite(Number(targetPosition.y)),
  );
  const clipboardBounds = hasValidTarget ? computeClipboardBounds(clipboardPayload.items) : null;

  const dx = clipboardBounds
    ? Math.round((Number(targetPosition.x) - clipboardBounds.centerX) * 100) / 100
    : step * nextPasteCount;
  const dy = clipboardBounds
    ? Math.round((Number(targetPosition.y) - clipboardBounds.centerY) * 100) / 100
    : step * nextPasteCount;

  // Pass 0: Pre-assign fresh nodeIds and componentIds across the whole clipboard batch
  // so intra-batch COMPONENT <-> INSTANCE links and override paths remap cleanly.
  const nodeIdMap = new Map();
  const componentIdMap = new Map();
  const preAssignIds = (branch) => {
    if (!branch?.node || typeof branch.node.id !== 'string') return;
    const newId = generateId('node');
    nodeIdMap.set(branch.node.id, newId);
    if (branch.node.type === NODE_TYPES.COMPONENT && typeof branch.node.componentId === 'string') {
      if (!componentIdMap.has(branch.node.componentId)) {
        componentIdMap.set(branch.node.componentId, generateComponentId());
      }
    }
    for (const child of branch.children || []) {
      preAssignIds(child);
    }
  };
  for (const item of clipboardPayload.items) {
    if (item?.tree) preAssignIds(item.tree);
  }

  if (nodeIdMap.size === 0) {
    return { pasted: false, reason: 'EMPTY_CLIPBOARD', nodes: [], nodeIds: [] };
  }

  const selectionBefore = selectionEngine?.getSelectedNodeIds?.() || [];
  const insertIndexByParent = new Map();
  const pastedRootIds = [];
  const deferredInstances = [];

  const getNextInsertIndex = (parentId) => {
    const key = parentId ?? '__ROOT__';
    const current = insertIndexByParent.has(key) ? insertIndexByParent.get(key) : 0;
    insertIndexByParent.set(key, current + 1);
    return current;
  };

  const resolveTargetParent = (item) => {
    const candidateParentId = item?.sourceParentId ?? null;
    if (!candidateParentId) return null;
    const parentNode = documentEngine.getNode(candidateParentId);
    if (
      !parentNode
      || parentNode.documentId !== doc.id
      || parentNode.pageId !== pageId
      || !isContainerNodeType(parentNode.type)
    ) {
      return null;
    }
    if (subtreeContainsCyclicInstance(item.tree, componentIdMap, documentEngine, doc.id, candidateParentId)) {
      return null;
    }
    return candidateParentId;
  };

  const materializeDetachedFallback = (fallbackBranch, parentId, targetIndex, isRootClone, fallbackName, expandedSet) => {
    const createFallbackBranch = (branch, curParentId, idx, isRoot) => {
      const src = branch?.node;
      if (!src) return null;
      const newId = generateId('node');
      const nodeType = isRoot
        ? NODE_TYPES.FRAME
        : (src.type === NODE_TYPES.INSTANCE || src.type === NODE_TYPES.COMPONENT ? NODE_TYPES.FRAME : src.type);

      const meta = cloneHistoryValue(src.metadata || {});
      if (!preserveInteractions && meta && typeof meta === 'object') {
        delete meta.interactions;
      }

      const payload = {
        id: newId,
        type: nodeType,
        name: isRoot ? (fallbackName || `${src.name} (Copy)`) : src.name,
        parentId: curParentId,
        index: idx,
        visible: src.visible !== false,
        locked: Boolean(src.locked),
        opacity: src.opacity ?? 1,
        position: {
          x: Number(src.position?.x ?? 0) + dx,
          y: Number(src.position?.y ?? 0) + dy,
        },
        size: cloneHistoryValue(src.size || { width: 100, height: 100 }),
        rotation: src.rotation ?? 0,
        fills: sanitizeFillsForCopyOrPaste(src.fills, availableAssetIds),
        strokes: cloneHistoryValue(Array.isArray(src.strokes) ? src.strokes : []),
        effects: cloneHistoryValue(Array.isArray(src.effects) ? src.effects : []),
        metadata: meta,
      };
      if (nodeType === NODE_TYPES.TEXT && src.text) {
        payload.text = cloneHistoryValue(src.text);
        payload.text.fills = sanitizeFillsForCopyOrPaste(payload.fills, availableAssetIds);
      }
      if (nodeType === NODE_TYPES.VECTOR && src.vectorPath) {
        payload.vectorPath = cloneHistoryValue(src.vectorPath);
      }
      const created = documentEngine.createNode(pageId, payload);
      const children = Array.isArray(branch.children) ? branch.children : [];
      for (let i = 0; i < children.length; i += 1) {
        createFallbackBranch(children[i], created.id, i, false);
      }
      if (isRoot && expandedSet?.has?.(src.id)) {
        onClone?.(src.id, created.id, { isRoot: true, wasExpanded: true });
      }
      return created.id;
    };
    return createFallbackBranch(fallbackBranch, parentId, targetIndex, isRootClone);
  };

  const insertBranch = (branch, parentId, targetIndex, isRootClone, itemContext) => {
    const src = branch?.node;
    if (!src || typeof src.type !== 'string') return null;

    const assignedId = nodeIdMap.get(src.id) || generateId('node');
    const meta = cloneHistoryValue(src.metadata || {});
    if (!preserveInteractions && meta && typeof meta === 'object') {
      delete meta.interactions;
    }

    const sanitizedFills = sanitizeFillsForCopyOrPaste(src.fills, availableAssetIds);
    const createPayload = {
      id: assignedId,
      type: src.type,
      name: isRootClone ? `${src.name} (Copy)` : src.name,
      parentId,
      index: targetIndex,
      visible: src.visible !== false,
      locked: Boolean(src.locked),
      opacity: src.opacity ?? 1,
      position: {
        x: Number(src.position?.x ?? 0) + dx,
        y: Number(src.position?.y ?? 0) + dy,
      },
      size: cloneHistoryValue(src.size || { width: 100, height: 100 }),
      rotation: src.rotation ?? 0,
      fills: sanitizedFills,
      strokes: cloneHistoryValue(Array.isArray(src.strokes) ? src.strokes : []),
      effects: cloneHistoryValue(Array.isArray(src.effects) ? src.effects : []),
      metadata: meta,
    };

    if (src.type === NODE_TYPES.TEXT && src.text) {
      const nextText = cloneHistoryValue(src.text);
      nextText.fills = sanitizeFillsForCopyOrPaste(
        Array.isArray(nextText.fills) && nextText.fills.length > 0 ? nextText.fills : sanitizedFills,
        availableAssetIds,
      );
      createPayload.text = nextText;
    }
    if (src.type === NODE_TYPES.VECTOR && src.vectorPath) {
      createPayload.vectorPath = cloneHistoryValue(src.vectorPath);
    }

    if (src.type === NODE_TYPES.COMPONENT) {
      createPayload.componentId = componentIdMap.get(src.componentId) || generateComponentId();
      if (src.componentMeta) {
        createPayload.componentMeta = cloneHistoryValue(src.componentMeta);
      }
    } else if (src.type === NODE_TYPES.INSTANCE) {
      const targetCompId = componentIdMap.get(src.componentId) ?? src.componentId;
      // If component is being created in this same paste batch but hasn't been inserted yet, defer instance
      const isPendingIntraBatchComponent = componentIdMap.has(src.componentId)
        && !documentEngine.findMainComponentById?.(doc.id, targetCompId);

      if (isPendingIntraBatchComponent) {
        deferredInstances.push({
          branch,
          parentId,
          targetIndex,
          isRootClone,
          itemContext,
        });
        return null;
      }

      const mainComp = documentEngine.findMainComponentById?.(doc.id, targetCompId);
      if (!mainComp) {
        // Safe fallback when source Main Component was deleted or belongs to another document
        const fallback = itemContext.detachedFallbacks?.[src.id];
        if (fallback) {
          return materializeDetachedFallback(
            fallback,
            parentId,
            targetIndex,
            isRootClone,
            isRootClone ? `${src.name} (Copy)` : src.name,
            itemContext.expandedSet,
          );
        }
        return null;
      }

      createPayload.componentId = targetCompId;
      if (src.overrides && typeof src.overrides === 'object') {
        const remappedNodes = remapOverrideNodePaths(src.overrides.nodes || {}, nodeIdMap);
        const validNodes = buildValidOverrideNodesForMain(documentEngine, doc.id, mainComp, remappedNodes);
        const rootOverrides = cloneHistoryValue(src.overrides.root || {});
        if (Array.isArray(rootOverrides.fills)) {
          rootOverrides.fills = sanitizeFillsForCopyOrPaste(rootOverrides.fills, availableAssetIds);
        }
        for (const patch of Object.values(validNodes)) {
          if (Array.isArray(patch.fills)) {
            patch.fills = sanitizeFillsForCopyOrPaste(patch.fills, availableAssetIds);
          }
        }
        createPayload.overrides = {
          root: rootOverrides,
          nodes: validNodes,
        };
      }
    }

    const created = documentEngine.createNode(pageId, createPayload);
    onClone?.(src.id, created.id, {
      isRoot: isRootClone,
      wasExpanded: itemContext.expandedSet.has(src.id),
    });

    const children = Array.isArray(branch.children) ? branch.children : [];
    for (let i = 0; i < children.length; i += 1) {
      insertBranch(children[i], created.id, i, false, itemContext);
    }

    return created.id;
  };

  // Track ordered root placeholders per parent so deferred instances land in exact DEC-010 order
  const rootSlotPlan = [];
  for (const item of clipboardPayload.items) {
    if (!item?.tree?.node) continue;
    const resolvedParentId = resolveTargetParent(item);
    const targetIndex = getNextInsertIndex(resolvedParentId);
    const expandedSet = new Set(Array.isArray(item.expandedNodeIds) ? item.expandedNodeIds : []);
    const itemContext = {
      detachedFallbacks: item.detachedFallbacks || {},
      expandedSet,
    };
    const createdId = insertBranch(item.tree, resolvedParentId, targetIndex, true, itemContext);
    if (createdId) {
      pastedRootIds.push(createdId);
      rootSlotPlan.push({ id: createdId, parentId: resolvedParentId, targetIndex });
    } else if (deferredInstances.some((d) => d.branch?.node?.id === item.tree.node.id && d.isRootClone)) {
      rootSlotPlan.push({
        id: nodeIdMap.get(item.tree.node.id),
        parentId: resolvedParentId,
        targetIndex,
        deferred: true,
      });
    }
  }

  if (deferredInstances.length > 0) {
    for (const defItem of deferredInstances) {
      const createdId = insertBranch(
        defItem.branch,
        defItem.parentId,
        defItem.targetIndex,
        defItem.isRootClone,
        defItem.itemContext,
      );
      if (createdId && defItem.isRootClone) {
        pastedRootIds.push(createdId);
      }
    }
    // Re-order any root slots that had deferred instances so DEC-010 order matches original clipboard order
    for (const slot of rootSlotPlan) {
      if (slot.id && documentEngine.getNode(slot.id)) {
        documentEngine.reorderNode(slot.id, slot.targetIndex);
      }
    }
  }

  // Order pastedRootIds to match original clipboard order
  const createdIdSet = new Set(pastedRootIds);
  const orderedPastedRootIds = rootSlotPlan
    .map((slot) => slot.id)
    .filter((id) => id && createdIdSet.has(id));

  if (orderedPastedRootIds.length === 0) {
    return { pasted: false, reason: 'NO_VALID_NODES', nodes: [], nodeIds: [] };
  }

  clipboardPayload.pasteCount = nextPasteCount;

  const selectableIds = orderedPastedRootIds.filter(
    (id) => !isEffectivelyLocked(documentEngine, id) && !isEffectivelyHidden(documentEngine, id),
  );
  if (selectionEngine) {
    if (selectableIds.length === 1 && typeof selectionEngine.select === 'function') {
      selectionEngine.select(selectableIds[0]);
    } else if (selectableIds.length > 0 && typeof selectionEngine.selectMultiple === 'function') {
      selectionEngine.selectMultiple(selectableIds);
    } else if (typeof selectionEngine.sync === 'function') {
      selectionEngine.sync();
    }
  }

  const pastedNodes = orderedPastedRootIds.map((id) => documentEngine.getNode(id)).filter(Boolean);
  if (historyManager) {
    const selectionAfter = selectionEngine?.getSelectedNodeIds?.() || selectableIds;
    const desc = pastedNodes.length === 1
      ? `Paste ${pastedNodes[0].name.replace(/ \(Copy\)$/, '')}`
      : `Paste ${pastedNodes.length} layers`;
    recordPasteNodes({
      historyManager,
      documentEngine,
      pastedNodeIds: orderedPastedRootIds,
      description: desc,
      selectionBefore,
      selectionAfter,
    });
  }

  return {
    pasted: true,
    count: pastedNodes.length,
    nodes: pastedNodes,
    nodeIds: orderedPastedRootIds,
    pasteCount: nextPasteCount,
  };
}

/**
 * Pure helper to duplicate the active selection (or explicit nodeIds) with History & Selection updates.
 */
export function duplicateSelection({
  documentEngine,
  selectionEngine = null,
  historyManager = null,
  nodeIds = null,
  offsetX = DEFAULT_CLIPBOARD_OFFSET,
  offsetY = DEFAULT_CLIPBOARD_OFFSET,
  preserveInteractions = false,
  onClone = null,
} = {}) {
  if (!documentEngine) {
    return { duplicated: false, count: 0, nodes: [], nodeIds: [] };
  }
  const candidateIds = Array.isArray(nodeIds)
    ? nodeIds
    : (selectionEngine?.getSelectedNodeIds?.() || []);
  const uniqueValidIds = Array.from(
    new Set(candidateIds.filter((id) => typeof id === 'string' && documentEngine.getNode(id))),
  );
  if (uniqueValidIds.length === 0) {
    return { duplicated: false, count: 0, nodes: [], nodeIds: [] };
  }

  const selectionBefore = selectionEngine?.getSelectedNodeIds?.() || [];
  const clonedNodes = typeof documentEngine.duplicateNodes === 'function'
    ? documentEngine.duplicateNodes(uniqueValidIds, {
        offsetX,
        offsetY,
        preserveInteractions,
        onClone,
      })
    : uniqueValidIds
        .map((id) => documentEngine.duplicateNode(id, { offsetX, offsetY, preserveInteractions, onClone }))
        .filter(Boolean);

  if (!clonedNodes || clonedNodes.length === 0) {
    return { duplicated: false, count: 0, nodes: [], nodeIds: [] };
  }

  const clonedIds = clonedNodes.map((n) => n.id);
  const selectableIds = clonedIds.filter(
    (id) => !isEffectivelyLocked(documentEngine, id) && !isEffectivelyHidden(documentEngine, id),
  );
  if (selectionEngine) {
    if (selectableIds.length === 1 && typeof selectionEngine.select === 'function') {
      selectionEngine.select(selectableIds[0]);
    } else if (selectableIds.length > 0 && typeof selectionEngine.selectMultiple === 'function') {
      selectionEngine.selectMultiple(selectableIds);
    } else if (typeof selectionEngine.sync === 'function') {
      selectionEngine.sync();
    }
  }

  if (historyManager) {
    const selectionAfter = selectionEngine?.getSelectedNodeIds?.() || selectableIds;
    const desc = clonedNodes.length === 1
      ? `Duplicate ${clonedNodes[0].name.replace(/ \(Copy\)$/, '')}`
      : `Duplicate ${clonedNodes.length} layers`;
    recordDuplicateNode({
      historyManager,
      documentEngine,
      clonedNodeIds: clonedIds,
      description: desc,
      selectionBefore,
      selectionAfter,
    });
  }

  return {
    duplicated: true,
    count: clonedNodes.length,
    nodes: clonedNodes,
    nodeIds: clonedIds,
  };
}
