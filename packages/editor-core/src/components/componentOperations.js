import {
  NODE_TYPES,
  cloneValue,
  generateComponentId,
  generateId,
  normalizeOverrides,
} from '../../../document-engine/src/index.js';
import {
  HISTORY_COMMAND_TYPES,
  createCompositeCommand,
  createDeleteSubtreeCommand,
  createDocumentPatchCommand,
  createHistoryCommand,
  createInsertSubtreeCommand,
  createNodePatchCommand,
} from '../history/index.js';
import {
  captureDocumentPatchSnapshot,
  captureNodePatchSnapshots,
  captureSubtreeSnapshot,
  cloneHistoryValue,
  filterRootNodeIds,
  getNodeSiblingIndex,
  restoreSubtreeSnapshots,
} from '../history/historySnapshots.js';
import { cleanupDanglingPrototypeReferences } from '../prototype/prototypeOperations.js';

export class ComponentOperationError extends Error {
  /**
   * @param {string} code
   * @param {string} message
   * @param {Record<string, unknown>} [details]
   */
  constructor(code, message, details = {}) {
    super(message);
    this.name = 'ComponentOperationError';
    this.code = code;
    this.details = details;
  }
}

function getSelectionIds(selectionEngine) {
  if (!selectionEngine) return [];
  if (typeof selectionEngine.getSelectedNodeIds === 'function') {
    return [...selectionEngine.getSelectedNodeIds()];
  }
  if (typeof selectionEngine.getSelectedIds === 'function') {
    return [...selectionEngine.getSelectedIds()];
  }
  return [];
}

function restoreSelectionIds(selectionEngine, ids) {
  if (!selectionEngine || !Array.isArray(ids)) return;
  if (ids.length === 0 && typeof selectionEngine.clear === 'function') {
    selectionEngine.clear();
    return;
  }
  if (typeof selectionEngine.replace === 'function') {
    selectionEngine.replace(ids, { source: 'component' });
    return;
  }
  if (typeof selectionEngine.selectMultiple === 'function') {
    selectionEngine.selectMultiple(ids, { source: 'component' });
  }
}

function computeNodesAABB(nodes) {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const n of nodes) {
    const x = Number(n.position?.x ?? 0);
    const y = Number(n.position?.y ?? 0);
    const w = Math.max(0, Number(n.size?.width ?? 0));
    const h = Math.max(0, Number(n.size?.height ?? 0));
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (x + w > maxX) maxX = x + w;
    if (y + h > maxY) maxY = y + h;
  }
  if (!Number.isFinite(minX)) {
    return { x: 0, y: 0, width: 100, height: 100 };
  }
  return {
    x: minX,
    y: minY,
    width: Math.max(1, maxX - minX),
    height: Math.max(1, maxY - minY),
  };
}

/**
 * Resolve the effective visual node for an Instance (or return regular node as-is).
 */
export function resolveEffectiveNode(documentEngine, nodeOrId) {
  const node = typeof nodeOrId === 'string' ? documentEngine?.getNode?.(nodeOrId) : nodeOrId;
  if (!node) return null;
  if (node.type === NODE_TYPES.INSTANCE && typeof documentEngine?.resolveInstanceTree === 'function') {
    const resolved = documentEngine.resolveInstanceTree(node);
    if (resolved?.node) return resolved.node;
  }
  return node;
}

/**
 * Convert a single node or multi-selection into a Main Component with a stable componentId.
 *
 * - Single `FRAME`/`GROUP`/`SECTION` converts directly to `COMPONENT` preserving children & geometry.
 * - Single shape/text/vector wraps inside a `COMPONENT` container matching its bounds.
 * - Multiple selected nodes on the same page are grouped into a `COMPONENT` container in preserved DEC-010 order.
 *
 * Fully atomic with History Engine (`Undo` / `Redo`).
 */
export function createComponentFromSelection({
  documentEngine,
  nodeIds,
  name,
  description = '',
  historyManager = null,
  selectionEngine = null,
}) {
  if (!documentEngine) {
    throw new ComponentOperationError('INVALID_ENGINE', 'documentEngine is required.');
  }
  const targetIds = Array.isArray(nodeIds) && nodeIds.length > 0
    ? filterRootNodeIds(documentEngine, nodeIds)
    : filterRootNodeIds(documentEngine, getSelectionIds(selectionEngine));

  if (targetIds.length === 0) {
    throw new ComponentOperationError('NO_SELECTION', 'Select at least one layer to create a component.');
  }

  const nodes = targetIds.map((id) => documentEngine.getNode(id)).filter(Boolean);
  if (nodes.length === 0) {
    throw new ComponentOperationError('NODE_NOT_FOUND', 'Selected nodes no longer exist.');
  }

  // Reject creating a component directly from an existing Main Component root alone
  if (nodes.length === 1 && nodes[0].type === NODE_TYPES.COMPONENT) {
    throw new ComponentOperationError('ALREADY_COMPONENT', 'Selected layer is already a Main Component.');
  }

  // Ensure all selected root nodes belong to the same page
  const pageId = nodes[0].pageId;
  if (nodes.some((n) => n.pageId !== pageId)) {
    throw new ComponentOperationError('INVALID_SELECTION', 'All selected layers must belong to the same page.');
  }

  // Reject creating a component inside an existing instance (virtual model)
  const commonParentId = nodes.every((n) => n.parentId === nodes[0].parentId) ? nodes[0].parentId : null;
  if (commonParentId) {
    const parentNode = documentEngine.getNode(commonParentId);
    if (parentNode?.type === NODE_TYPES.INSTANCE) {
      throw new ComponentOperationError('INVALID_PARENT', 'Cannot create a component inside an instance.');
    }
  }

  const selectionBefore = getSelectionIds(selectionEngine);
  const componentId = generateComponentId();
  const componentMeta = { description: typeof description === 'string' ? description : '', properties: {} };

  // Case 1: Single container node (FRAME, GROUP, SECTION) — convert in place keeping exact childIds & ID
  if (
    nodes.length === 1 &&
    (nodes[0].type === NODE_TYPES.FRAME || nodes[0].type === NODE_TYPES.GROUP || nodes[0].type === NODE_TYPES.SECTION)
  ) {
    const sourceNode = nodes[0];
    const beforeSnapshot = captureSubtreeSnapshot(documentEngine, sourceNode.id);
    const componentName = typeof name === 'string' && name.trim() ? name.trim() : sourceNode.name;

    // Replace node record in-place with COMPONENT type, keeping exact node ID and children IDs
    const afterSubtree = cloneHistoryValue(beforeSnapshot);
    afterSubtree.tree.node.type = NODE_TYPES.COMPONENT;
    afterSubtree.tree.node.name = componentName;
    afterSubtree.tree.node.componentId = componentId;
    afterSubtree.tree.node.componentMeta = componentMeta;

    const applyTree = (snap) => {
      if (documentEngine.getNode(snap.rootId)) {
        documentEngine.deleteNode(snap.rootId);
      }
      restoreSubtreeSnapshots(documentEngine, [snap]);
    };

    applyTree(afterSubtree);
    restoreSelectionIds(selectionEngine, [sourceNode.id]);

    const cmd = createHistoryCommand({
      type: HISTORY_COMMAND_TYPES.CREATE_COMPONENT,
      description: `Create component "${componentName}"`,
      affectedNodeIds: [sourceNode.id],
      selectionBefore,
      selectionAfter: [sourceNode.id],
      metadata: {
        structureChanged: true,
        componentId,
        componentNodeId: sourceNode.id,
      },
      undo() {
        applyTree(beforeSnapshot);
      },
      redo() {
        applyTree(afterSubtree);
      },
    });
    if (historyManager) historyManager.record(cmd);

    return {
      component: documentEngine.getNode(sourceNode.id),
      componentId,
      command: cmd,
    };
  }

  // Case 2: Single non-container node or multiple selected nodes -> wrap in a new COMPONENT container
  // Preserve sibling order inside container (DEC-010: ascending sibling index)
  const containerList = commonParentId !== null
    ? documentEngine.getNode(commonParentId)?.childIds || []
    : documentEngine.getPage(pageId)?.rootNodeIds || [];

  const orderedNodes = [...nodes].sort((a, b) => {
    const ia = containerList.indexOf(a.id);
    const ib = containerList.indexOf(b.id);
    return (ia >= 0 ? ia : Infinity) - (ib >= 0 ? ib : Infinity);
  });

  const bounds = computeNodesAABB(orderedNodes);
  const insertIndex = (() => {
    const firstIdx = containerList.indexOf(orderedNodes[0].id);
    return firstIdx >= 0 ? firstIdx : 0;
  })();

  const componentName = typeof name === 'string' && name.trim()
    ? name.trim()
    : orderedNodes.length === 1
      ? orderedNodes[0].name
      : 'Component';

  // Capture pre-move locations for atomic undo
  const preMoves = orderedNodes.map((n) => ({
    nodeId: n.id,
    oldParentId: n.parentId ?? null,
    oldIndex: getNodeSiblingIndex(documentEngine, n),
  }));

  const newNodeId = generateId('node');
  const created = documentEngine.createNode(pageId, {
    id: newNodeId,
    type: NODE_TYPES.COMPONENT,
    name: componentName,
    parentId: commonParentId,
    index: insertIndex,
    position: { x: bounds.x, y: bounds.y },
    size: { width: bounds.width, height: bounds.height },
    fills: [],
    strokes: [],
    metadata: {
      cornerRadius: 0,
      clipContent: false,
      blendMode: 'Normal',
      constraints: { horizontal: 'Left', vertical: 'Top' },
    },
    componentId,
    componentMeta,
  });

  for (let i = 0; i < orderedNodes.length; i += 1) {
    documentEngine.reparentNode(orderedNodes[i].id, created.id, i);
  }

  const createdSnapshot = captureSubtreeSnapshot(documentEngine, created.id);
  const childIdsAfter = orderedNodes.map((n) => n.id);
  const onlyComponentEmptySnap = cloneHistoryValue(createdSnapshot);
  onlyComponentEmptySnap.tree.children = [];

  restoreSelectionIds(selectionEngine, [created.id]);

  const cmd = createHistoryCommand({
    type: HISTORY_COMMAND_TYPES.CREATE_COMPONENT,
    description: `Create component "${componentName}"`,
    affectedNodeIds: [created.id, ...childIdsAfter],
    selectionBefore,
    selectionAfter: [created.id],
    metadata: {
      structureChanged: true,
      componentId,
      componentNodeId: created.id,
    },
    undo() {
      // Move original children back to their exact prior parents & sibling indices (ascending index order)
      const sortedRestore = [...preMoves].sort((a, b) => a.oldIndex - b.oldIndex);
      for (const m of sortedRestore) {
        if (documentEngine.getNode(m.nodeId)) {
          documentEngine.reparentNode(m.nodeId, m.oldParentId, m.oldIndex >= 0 ? m.oldIndex : 0);
        }
      }
      if (documentEngine.getNode(created.id)) {
        documentEngine.deleteNode(created.id);
      }
    },
    redo() {
      if (!documentEngine.getNode(created.id)) {
        restoreSubtreeSnapshots(documentEngine, [onlyComponentEmptySnap]);
      }
      for (let i = 0; i < childIdsAfter.length; i += 1) {
        if (documentEngine.getNode(childIdsAfter[i])) {
          documentEngine.reparentNode(childIdsAfter[i], created.id, i);
        }
      }
    },
  });
  if (historyManager) historyManager.record(cmd);

  return {
    component: documentEngine.getNode(created.id),
    componentId,
    command: cmd,
  };
}

/**
 * Create a linked Component Instance referencing a Main Component without duplicating its subtree.
 */
export function createInstanceFromComponent({
  documentEngine,
  componentId,
  pageId,
  parentId = null,
  position,
  name,
  historyManager = null,
  selectionEngine = null,
}) {
  if (!documentEngine) {
    throw new ComponentOperationError('INVALID_ENGINE', 'documentEngine is required.');
  }
  const activeDocId = (() => {
    if (pageId) return documentEngine.getPage(pageId)?.documentId ?? null;
    if (parentId) return documentEngine.getNode(parentId)?.documentId ?? null;
    return null;
  })();
  if (!activeDocId) {
    throw new ComponentOperationError('PAGE_NOT_FOUND', 'Valid target pageId is required to create an instance.');
  }

  const main = documentEngine.findMainComponentById(activeDocId, componentId);
  if (!main) {
    throw new ComponentOperationError('COMPONENT_NOT_FOUND', `Main Component "${componentId}" not found.`);
  }

  // Enforce circular component reference prevention
  if (parentId) {
    const enclosing = documentEngine.findEnclosingComponent(parentId);
    if (enclosing && documentEngine.wouldCreateComponentCycle(activeDocId, enclosing.componentId, componentId)) {
      throw new ComponentOperationError(
        'CIRCULAR_COMPONENT_REFERENCE',
        `Cannot place an instance of "${main.name}" inside "${enclosing.name}" because it would create a circular reference.`,
        { containerComponentId: enclosing.componentId, targetComponentId: componentId },
      );
    }
  }

  const targetPageId = pageId || main.pageId;
  const targetPos = position && Number.isFinite(position.x) && Number.isFinite(position.y)
    ? { x: position.x, y: position.y }
    : { x: main.position.x + main.size.width + 48, y: main.position.y };

  const selectionBefore = getSelectionIds(selectionEngine);
  const instance = documentEngine.createNode(targetPageId, {
    type: NODE_TYPES.INSTANCE,
    name: typeof name === 'string' && name.trim() ? name.trim() : main.name,
    parentId,
    index: 0, // DEC-010: place on top
    position: targetPos,
    size: { width: main.size.width, height: main.size.height },
    rotation: main.rotation ?? 0,
    opacity: main.opacity ?? 1,
    visible: main.visible !== false,
    locked: false,
    fills: [],
    strokes: [],
    effects: [],
    metadata: {},
    componentId: main.componentId,
    overrides: { root: {}, nodes: {} },
  });

  const snapshot = captureSubtreeSnapshot(documentEngine, instance.id);
  restoreSelectionIds(selectionEngine, [instance.id]);

  const cmd = createInsertSubtreeCommand({
    documentEngine,
    type: HISTORY_COMMAND_TYPES.CREATE_INSTANCE,
    description: `Insert instance of "${main.name}"`,
    subtrees: [snapshot],
    selectionBefore,
    selectionAfter: [instance.id],
    metadata: { componentId: main.componentId, instanceId: instance.id },
  });
  if (historyManager) historyManager.record(cmd);

  return { instance, command: cmd };
}

/**
 * Apply an override patch to an Instance root (`path = null`) or nested virtual node (`path = "childId"` or `"nestedInst/leafId"`).
 * Never mutates the Main Component.
 */
export function setInstanceOverride({
  documentEngine,
  instanceId,
  path = null,
  patch,
  historyManager = null,
  selectionEngine = null,
  coalesceKey = null,
}) {
  if (!documentEngine || !instanceId) {
    throw new ComponentOperationError('INVALID_ARGS', 'documentEngine and instanceId are required.');
  }
  const instance = documentEngine.getNode(instanceId);
  if (!instance || instance.type !== NODE_TYPES.INSTANCE) {
    throw new ComponentOperationError('NOT_AN_INSTANCE', `Node "${instanceId}" is not a component instance.`);
  }
  if (!patch || typeof patch !== 'object' || Array.isArray(patch)) {
    throw new ComponentOperationError('INVALID_OVERRIDE', 'Override patch must be a plain object.');
  }

  const before = captureNodePatchSnapshots(documentEngine, [instanceId], ['overrides']);
  const nextOverrides = normalizeOverrides(instance.overrides);

  if (!path) {
    const nextRoot = { ...nextOverrides.root };
    for (const [key, value] of Object.entries(patch)) {
      if (value === undefined) {
        delete nextRoot[key];
      } else if (key === 'metadata' && value && typeof value === 'object' && !Array.isArray(value)) {
        nextRoot.metadata = { ...(nextRoot.metadata || {}), ...cloneValue(value) };
      } else if (key === 'text' && value && typeof value === 'object' && !Array.isArray(value)) {
        nextRoot.text = { ...(nextRoot.text || {}), ...cloneValue(value) };
      } else {
        nextRoot[key] = cloneValue(value);
      }
    }
    nextOverrides.root = nextRoot;
  } else {
    const cleanPath = String(path).trim();
    const existing = nextOverrides.nodes[cleanPath] ? { ...nextOverrides.nodes[cleanPath] } : {};
    for (const [key, value] of Object.entries(patch)) {
      if (value === undefined) {
        delete existing[key];
      } else if (key === 'metadata' && value && typeof value === 'object' && !Array.isArray(value)) {
        existing.metadata = { ...(existing.metadata || {}), ...cloneValue(value) };
      } else if (key === 'text' && value && typeof value === 'object' && !Array.isArray(value)) {
        existing.text = { ...(existing.text || {}), ...cloneValue(value) };
      } else {
        existing[key] = cloneValue(value);
      }
    }
    if (Object.keys(existing).length > 0) {
      nextOverrides.nodes[cleanPath] = existing;
    } else {
      delete nextOverrides.nodes[cleanPath];
    }
  }

  const normalized = normalizeOverrides(nextOverrides);
  const updated = documentEngine.updateNode(instanceId, { overrides: normalized });
  const after = captureNodePatchSnapshots(documentEngine, [instanceId], ['overrides']);

  const sel = getSelectionIds(selectionEngine);
  const cmd = createNodePatchCommand({
    documentEngine,
    type: HISTORY_COMMAND_TYPES.UPDATE_COMPONENT_OVERRIDE,
    description: path ? `Override layer in "${instance.name}"` : `Override "${instance.name}"`,
    before,
    after,
    selectionBefore: sel,
    selectionAfter: sel,
    coalesceKey,
    metadata: { instanceId, overridePath: path || null },
  });
  if (historyManager) historyManager.record(cmd);

  return { instance: updated, command: cmd };
}

/**
 * Reset overrides on an Instance:
 * - No `path` & no `keys` -> reset ALL root + nested node overrides.
 * - `path = null` & `keys = [...]` -> reset specific root override keys.
 * - `path = "childId"` & no `keys` -> reset all overrides for that nested node.
 * - `path = "childId"` & `keys = [...]` -> reset specific keys on that nested node.
 */
export function resetInstanceOverride({
  documentEngine,
  instanceId,
  path = null,
  keys = null,
  historyManager = null,
  selectionEngine = null,
}) {
  if (!documentEngine || !instanceId) {
    throw new ComponentOperationError('INVALID_ARGS', 'documentEngine and instanceId are required.');
  }
  const instance = documentEngine.getNode(instanceId);
  if (!instance || instance.type !== NODE_TYPES.INSTANCE) {
    throw new ComponentOperationError('NOT_AN_INSTANCE', `Node "${instanceId}" is not a component instance.`);
  }

  const before = captureNodePatchSnapshots(documentEngine, [instanceId], ['overrides']);
  const current = normalizeOverrides(instance.overrides);
  const next = cloneValue(current);

  if (!path && (!Array.isArray(keys) || keys.length === 0)) {
    next.root = {};
    next.nodes = {};
  } else if (!path && Array.isArray(keys)) {
    for (const k of keys) {
      delete next.root[k];
    }
  } else if (path) {
    const cleanPath = String(path).trim();
    if (!Array.isArray(keys) || keys.length === 0) {
      delete next.nodes[cleanPath];
    } else if (next.nodes[cleanPath]) {
      for (const k of keys) {
        delete next.nodes[cleanPath][k];
      }
      if (Object.keys(next.nodes[cleanPath]).length === 0) {
        delete next.nodes[cleanPath];
      }
    }
  }

  const normalized = normalizeOverrides(next);
  const updated = documentEngine.updateNode(instanceId, { overrides: normalized });
  const after = captureNodePatchSnapshots(documentEngine, [instanceId], ['overrides']);

  const sel = getSelectionIds(selectionEngine);
  const cmd = createNodePatchCommand({
    documentEngine,
    type: HISTORY_COMMAND_TYPES.RESET_COMPONENT_OVERRIDE,
    description: path ? `Reset override on "${instance.name}"` : `Reset all overrides on "${instance.name}"`,
    before,
    after,
    selectionBefore: sel,
    selectionAfter: sel,
    metadata: { instanceId, overridePath: path || null, keys: keys || null },
  });
  if (historyManager) historyManager.record(cmd);

  return { instance: updated, command: cmd };
}

/**
 * Materialize an Instance's resolved visual tree into independent regular nodes (`FRAME` root)
 * with fresh IDs, preserving exact appearance, hierarchy, overrides, and sibling order.
 * Fully atomic with Undo/Redo.
 */
export function buildDetachedCommandForInstance(documentEngine, instanceId, selectionEngine) {
  const instance = documentEngine.getNode(instanceId);
  if (!instance || instance.type !== NODE_TYPES.INSTANCE) {
    throw new ComponentOperationError('NOT_AN_INSTANCE', `Node "${instanceId}" is not a component instance.`);
  }

  const resolved = documentEngine.resolveInstanceTree(instance.id);
  const instanceSnapshot = captureSubtreeSnapshot(documentEngine, instance.id);
  const selectionBefore = getSelectionIds(selectionEngine);

  // Materialize resolved tree as independent FRAME + child nodes with fresh IDs
  const materializeBranch = (branch, parentId, targetIndex) => {
    const src = branch.node;
    const isRoot = parentId === instance.parentId;
    const nodeType = isRoot
      ? NODE_TYPES.FRAME
      : src.type === NODE_TYPES.INSTANCE || src.type === NODE_TYPES.COMPONENT
        ? NODE_TYPES.FRAME
        : src.type;

    const createPayload = {
      id: generateId('node'),
      type: nodeType,
      name: src.name,
      parentId,
      index: targetIndex,
      visible: src.visible !== false,
      locked: Boolean(src.locked),
      opacity: src.opacity ?? 1,
      position: cloneValue(src.position),
      size: cloneValue(src.size),
      rotation: src.rotation ?? 0,
      fills: cloneValue(Array.isArray(src.fills) ? src.fills : []),
      strokes: cloneValue(Array.isArray(src.strokes) ? src.strokes : []),
      effects: cloneValue(Array.isArray(src.effects) ? src.effects : []),
      metadata: cloneValue(src.metadata || {}),
    };
    if (nodeType === NODE_TYPES.TEXT && src.text) {
      createPayload.text = cloneValue(src.text);
    }
    if (nodeType === NODE_TYPES.VECTOR && src.vectorPath) {
      createPayload.vectorPath = cloneValue(src.vectorPath);
    }

    const created = documentEngine.createNode(instance.pageId, createPayload);
    const children = Array.isArray(branch.children) ? branch.children : [];
    for (let i = 0; i < children.length; i += 1) {
      materializeBranch(children[i], created.id, i);
    }
    return created.id;
  };

  const targetIndex = getNodeSiblingIndex(documentEngine, instance);
  // Delete instance first so detached frame lands at exact sibling index without colliding
  let detachedRootId = null;
  documentEngine.deleteNode(instance.id);
  try {
    detachedRootId = materializeBranch(
      { node: resolved.node, children: resolved.children },
      instance.parentId ?? null,
      targetIndex >= 0 ? targetIndex : 0,
    );
  } catch (err) {
    if (detachedRootId && documentEngine.getNode(detachedRootId)) {
      try { documentEngine.deleteNode(detachedRootId); } catch {}
    }
    try { restoreSubtreeSnapshots(documentEngine, [instanceSnapshot]); } catch {}
    throw err;
  }
  const detachedSnapshot = captureSubtreeSnapshot(documentEngine, detachedRootId);

  const deleteInstCmd = createDeleteSubtreeCommand({
    documentEngine,
    description: `Remove instance "${instance.name}"`,
    subtrees: [instanceSnapshot],
    selectionBefore,
    selectionAfter: [detachedRootId],
  });
  const insertDetachedCmd = createInsertSubtreeCommand({
    documentEngine,
    description: `Insert detached "${instance.name}"`,
    subtrees: [detachedSnapshot],
    selectionBefore,
    selectionAfter: [detachedRootId],
  });

  const composite = createCompositeCommand({
    description: `Detach instance "${instance.name}"`,
    commands: [deleteInstCmd, insertDetachedCmd],
    selectionBefore,
    selectionAfter: [detachedRootId],
    metadata: {
      componentAction: HISTORY_COMMAND_TYPES.DETACH_INSTANCE,
      detachedNodeId: detachedRootId,
      originalInstanceId: instance.id,
      originalComponentId: instance.componentId,
    },
  });

  return {
    detachedRootId,
    command: composite,
  };
}

/**
 * Detach a Component Instance into independent regular nodes preserving visuals, hierarchy, and overrides.
 */
export function detachInstance({
  documentEngine,
  instanceId,
  historyManager = null,
  selectionEngine = null,
}) {
  if (!documentEngine || !instanceId) {
    throw new ComponentOperationError('INVALID_ARGS', 'documentEngine and instanceId are required.');
  }

  const { detachedRootId, command } = buildDetachedCommandForInstance(
    documentEngine,
    instanceId,
    selectionEngine,
  );
  restoreSelectionIds(selectionEngine, [detachedRootId]);
  if (historyManager) historyManager.record(command);

  return {
    node: documentEngine.getNode(detachedRootId),
    detachedNodeId: detachedRootId,
    command,
  };
}

/**
 * Update Main Component metadata (`description`, `properties`).
 */
export function updateComponentMeta({
  documentEngine,
  componentId,
  documentId,
  patch,
  historyManager = null,
  selectionEngine = null,
}) {
  if (!documentEngine || !componentId || !documentId) {
    throw new ComponentOperationError('INVALID_ARGS', 'documentEngine, documentId, and componentId are required.');
  }
  const main = documentEngine.findMainComponentById(documentId, componentId);
  if (!main) {
    throw new ComponentOperationError('COMPONENT_NOT_FOUND', `Main Component "${componentId}" not found.`);
  }
  const before = captureNodePatchSnapshots(documentEngine, [main.id], ['componentMeta', 'name']);
  const updatePayload = {};
  if (typeof patch?.name === 'string' && patch.name.trim()) {
    updatePayload.name = patch.name.trim();
  }
  const nextMeta = { ...(main.componentMeta || { description: '', properties: {} }) };
  if (typeof patch?.description === 'string') {
    nextMeta.description = patch.description;
  }
  if (patch?.properties && typeof patch.properties === 'object' && !Array.isArray(patch.properties)) {
    nextMeta.properties = cloneValue(patch.properties);
  }
  updatePayload.componentMeta = nextMeta;

  const updated = documentEngine.updateNode(main.id, updatePayload);
  const after = captureNodePatchSnapshots(documentEngine, [main.id], ['componentMeta', 'name']);
  const sel = getSelectionIds(selectionEngine);
  const cmd = createNodePatchCommand({
    documentEngine,
    type: HISTORY_COMMAND_TYPES.UPDATE_PROPERTY,
    description: `Update component "${updated.name}"`,
    before,
    after,
    selectionBefore: sel,
    selectionAfter: sel,
    metadata: { componentId },
  });
  if (historyManager) historyManager.record(cmd);
  return { component: updated, command: cmd };
}

function collectSubtreeNodeIds(documentEngine, rootId, outSet) {
  const stack = [rootId];
  while (stack.length > 0) {
    const nid = stack.pop();
    if (!nid || outSet.has(nid)) continue;
    const node = documentEngine.getNode(nid);
    if (!node) continue;
    outSet.add(nid);
    for (const cid of node.childIds || []) {
      stack.push(cid);
    }
  }
}

function listAllInstancesInDocument(documentEngine, documentId) {
  const doc = documentEngine.getDocument(documentId);
  if (!doc) return [];
  const results = [];
  for (const pageId of doc.pageIds || []) {
    const flat = documentEngine.flattenNodeTree(pageId);
    for (const item of flat) {
      if (item?.node?.type === NODE_TYPES.INSTANCE) {
        results.push(item.node);
      }
    }
  }
  return results;
}

/**
 * Inspect the full lifecycle impact of deleting one or more layer/node IDs.
 * Scans across all pages in the document for any Main Components inside the deleted subtrees,
 * any surviving external Instances referencing them (including nested Instances inside other Components),
 * and any surviving Instances whose `overrides.nodes` reference nodes being removed or detached.
 */
export function inspectLayerDeletionImpact({
  documentEngine,
  documentId,
  nodeIds,
}) {
  if (!documentEngine || !documentId) {
    return {
      rootDeletes: [],
      deletingNodeIds: [],
      deletedComponents: [],
      externalInstances: [],
      affectedOverrideInstances: [],
    };
  }
  const candidateIds = Array.from(new Set((Array.isArray(nodeIds) ? nodeIds : [nodeIds]).filter(Boolean)))
    .filter((id) => {
      const node = documentEngine.getNode(id);
      return Boolean(node) && node.documentId === documentId;
    });

  if (candidateIds.length === 0) {
    return {
      rootDeletes: [],
      deletingNodeIds: [],
      deletedComponents: [],
      externalInstances: [],
      affectedOverrideInstances: [],
    };
  }

  const rootDeletes = filterRootNodeIds(documentEngine, candidateIds);
  const deletingSet = new Set();
  for (const rootId of rootDeletes) {
    collectSubtreeNodeIds(documentEngine, rootId, deletingSet);
  }

  const deletedComponents = [];
  const deletedCompIdSet = new Set();
  for (const nid of deletingSet) {
    const node = documentEngine.getNode(nid);
    if (node?.type === NODE_TYPES.COMPONENT && typeof node.componentId === 'string') {
      deletedComponents.push({
        id: node.id,
        componentId: node.componentId,
        name: node.name,
        pageId: node.pageId,
      });
      deletedCompIdSet.add(node.componentId);
    }
  }

  const externalInstances = [];
  const externalInstIdSet = new Set();
  if (deletedCompIdSet.size > 0) {
    for (const compId of deletedCompIdSet) {
      const matches = documentEngine.findInstancesOfComponent(documentId, compId);
      for (const inst of matches) {
        if (!deletingSet.has(inst.id) && !externalInstIdSet.has(inst.id)) {
          externalInstIdSet.add(inst.id);
          externalInstances.push({
            id: inst.id,
            name: inst.name,
            pageId: inst.pageId,
            componentId: inst.componentId,
          });
        }
      }
    }
  }

  const removedNodeIds = new Set([...deletingSet, ...externalInstIdSet]);
  const allInstances = listAllInstancesInDocument(documentEngine, documentId);
  const affectedOverrideInstances = [];
  for (const inst of allInstances) {
    if (removedNodeIds.has(inst.id)) continue;
    const nodeOverrides = inst.overrides?.nodes;
    if (!nodeOverrides || typeof nodeOverrides !== 'object') continue;
    const staleKeys = Object.keys(nodeOverrides).filter((pathKey) =>
      pathKey.split('/').some((seg) => removedNodeIds.has(seg)),
    );
    if (staleKeys.length > 0) {
      affectedOverrideInstances.push({
        id: inst.id,
        name: inst.name,
        pageId: inst.pageId,
        staleKeys,
      });
    }
  }

  return {
    rootDeletes,
    deletingNodeIds: [...deletingSet],
    deletedComponents,
    externalInstances,
    affectedOverrideInstances,
  };
}

/**
 * Safely and atomically delete one or more layer subtrees (`COMPONENT`, `INSTANCE`, or regular nodes).
 *
 * - Regular nodes & `INSTANCE` nodes delete cleanly in one History command.
 * - Deleting a child inside a Main Component atomically prunes stale `overrides.nodes` on surviving Instances.
 * - Deleting a Main Component (or a Frame/Group enclosing one) with NO surviving external Instances succeeds cleanly.
 * - If surviving external Instances depend on deleted Main Component(s):
 *   - `mode: 'reject'` (default): throws `COMPONENT_IN_USE` without modifying the document.
 *   - `mode: 'detach'`: atomically detaches all external dependent Instances (preserving visuals, hierarchy, overrides),
 *     prunes invalidated override target keys, and deletes the target subtrees inside a single Undo/Redo command.
 *     On any intermediate error, rolls back all mutations completely and restores prior selection.
 */
export function deleteLayersSafely({
  documentEngine,
  documentId,
  nodeIds,
  mode = 'reject',
  historyManager = null,
  selectionEngine = null,
}) {
  if (!documentEngine || !documentId) {
    throw new ComponentOperationError('INVALID_ARGS', 'documentEngine and documentId are required.');
  }

  const impact = inspectLayerDeletionImpact({ documentEngine, documentId, nodeIds });
  if (impact.rootDeletes.length === 0) {
    return {
      deleted: false,
      deletedIds: [],
      deletedComponents: [],
      detachedIds: [],
      detachedCount: 0,
      prunedOverrideInstancesCount: 0,
      command: null,
    };
  }

  if (impact.externalInstances.length > 0 && mode !== 'detach') {
    const primaryComp = impact.deletedComponents[0];
    const count = impact.externalInstances.length;
    throw new ComponentOperationError(
      'COMPONENT_IN_USE',
      primaryComp
        ? `Component "${primaryComp.name}" is still used by ${count} instance${count === 1 ? '' : 's'}.`
        : `${count} instance${count === 1 ? '' : 's'} still depend on components in this selection.`,
      {
        componentId: primaryComp?.componentId || null,
        deletedComponents: impact.deletedComponents,
        instanceCount: count,
        instances: impact.externalInstances,
      },
    );
  }

  const selectionBefore = getSelectionIds(selectionEngine);
  const executedCommands = [];
  const detachedIds = [];
  const deletedSnapshotsInProgress = [];

  try {
    // Phase 1: Detach all surviving external Instances while Main Components still exist intact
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

    // Phase 2: Prune stale overrides.nodes references on surviving Instances (e.g. deleted main child or detached nested instance)
    const removedIdSet = new Set([
      ...impact.deletingNodeIds,
      ...impact.externalInstances.map((i) => i.id),
    ]);
    const survivingInstances = listAllInstancesInDocument(documentEngine, documentId);
    let prunedOverrideInstancesCount = 0;

    for (const inst of survivingInstances) {
      if (removedIdSet.has(inst.id)) continue;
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
      const pruneCmd = createNodePatchCommand({
        documentEngine,
        type: HISTORY_COMMAND_TYPES.UPDATE_PROPERTY,
        description: `Prune removed layer overrides on "${inst.name}"`,
        before,
        after,
        selectionBefore,
        selectionAfter: [],
        metadata: { instanceId: inst.id, prunedKeys: staleKeys },
      });
      executedCommands.push(pruneCmd);
      prunedOverrideInstancesCount += 1;
    }

    // Phase 2.5: Clean up dangling prototype interactions & flows referencing deleted nodes so Undo restores them atomically
    const protoDocBefore = captureDocumentPatchSnapshot(documentEngine, documentId, ['metadata']);
    const survivingNodeIdsWithLinks = [];
    const docRecord = documentEngine.getDocument(documentId);
    for (const pid of docRecord?.pageIds || []) {
      const flat = documentEngine.flattenNodeTree(pid) || [];
      for (const entry of flat) {
        const candidate = entry?.node;
        if (!candidate || removedIdSet.has(candidate.id)) continue;
        const ixs = candidate.metadata?.interactions;
        if (Array.isArray(ixs) && ixs.some((ix) => ix?.destinationId && removedIdSet.has(ix.destinationId))) {
          survivingNodeIdsWithLinks.push(candidate.id);
        }
      }
    }
    const protoNodesBefore = survivingNodeIdsWithLinks.length > 0
      ? captureNodePatchSnapshots(documentEngine, survivingNodeIdsWithLinks, ['metadata'])
      : null;

    const protoCleanup = cleanupDanglingPrototypeReferences(documentEngine, documentId, removedIdSet);
    if (protoCleanup.cleanedNodeIds.length > 0 && protoNodesBefore) {
      const protoNodesAfter = captureNodePatchSnapshots(documentEngine, protoCleanup.cleanedNodeIds, ['metadata']);
      executedCommands.push(createNodePatchCommand({
        documentEngine,
        type: HISTORY_COMMAND_TYPES.PROTOTYPE_CHANGE,
        description: 'Clean up dangling prototype interactions',
        before: protoNodesBefore,
        after: protoNodesAfter,
        selectionBefore,
        selectionAfter: [],
        metadata: { prototypeChanged: true },
      }));
    }
    if (protoCleanup.removedFlowsCount > 0 && protoDocBefore) {
      const protoDocAfter = captureDocumentPatchSnapshot(documentEngine, documentId, ['metadata']);
      executedCommands.push(createDocumentPatchCommand({
        documentEngine,
        type: HISTORY_COMMAND_TYPES.PROTOTYPE_CHANGE,
        description: 'Clean up dangling prototype flows',
        documentId,
        before: protoDocBefore,
        after: protoDocAfter,
        selectionBefore,
        selectionAfter: [],
        metadata: { prototypeChanged: true },
      }));
    }

    // Phase 3: Capture all root subtree snapshots BEFORE deleting so sibling indices stay exact
    const rootSnapshots = impact.rootDeletes
      .map((rootId) => captureSubtreeSnapshot(documentEngine, rootId))
      .filter(Boolean);

    for (const snap of rootSnapshots) {
      documentEngine.deleteNode(snap.rootId);
      deletedSnapshotsInProgress.push(snap);
    }

    const isComponentDelete = impact.deletedComponents.length > 0;
    const cmdType = isComponentDelete
      ? HISTORY_COMMAND_TYPES.DELETE_COMPONENT
      : HISTORY_COMMAND_TYPES.DELETE_SUBTREE;
    const label = rootSnapshots.length === 1
      ? `Delete "${rootSnapshots[0]?.tree?.node?.name || 'layer'}"`
      : `Delete ${rootSnapshots.length} layers`;

    const deleteRootsCmd = createDeleteSubtreeCommand({
      documentEngine,
      type: cmdType,
      description: label,
      subtrees: rootSnapshots,
      selectionBefore,
      selectionAfter: [],
      metadata: {
        deletedComponentIds: impact.deletedComponents.map((c) => c.componentId),
        detachedCount: detachedIds.length,
      },
    });
    deletedSnapshotsInProgress.length = 0; // Ownership transferred cleanly to deleteRootsCmd
    executedCommands.push(deleteRootsCmd);

    const finalCmd = executedCommands.length === 1
      ? executedCommands[0]
      : createCompositeCommand({
          description: detachedIds.length > 0
            ? `Detach ${detachedIds.length} & ${label.toLowerCase()}`
            : label,
          commands: executedCommands,
          selectionBefore,
          selectionAfter: [],
          metadata: {
            componentAction: isComponentDelete ? HISTORY_COMMAND_TYPES.DELETE_COMPONENT : cmdType,
            deletedComponentIds: impact.deletedComponents.map((c) => c.componentId),
            detachedCount: detachedIds.length,
          },
        });

    restoreSelectionIds(selectionEngine, []);
    if (historyManager) historyManager.record(finalCmd);

    return {
      deleted: true,
      deletedIds: impact.rootDeletes,
      deletedComponents: impact.deletedComponents,
      detachedIds,
      detachedCount: detachedIds.length,
      prunedOverrideInstancesCount,
      command: finalCmd,
    };
  } catch (err) {
    // Atomic rollback: restore any Phase 3 partial deletions, then undo executedCommands in reverse
    if (deletedSnapshotsInProgress.length > 0) {
      try {
        restoreSubtreeSnapshots(documentEngine, deletedSnapshotsInProgress);
      } catch {}
    }
    for (let i = executedCommands.length - 1; i >= 0; i -= 1) {
      try {
        executedCommands[i].undo();
      } catch {}
    }
    restoreSelectionIds(selectionEngine, selectionBefore);
    throw err;
  }
}

/**
 * Safely delete a Main Component:
 * - `mode: 'reject'` (default): throws `COMPONENT_IN_USE` with referencing instance details if any instance exists.
 * - `mode: 'detach'`: atomically detaches ALL referencing instances (preserving their resolved appearance)
 *   and deletes the Main Component inside a single Undo/Redo composite command.
 */
export function deleteComponentSafely({
  documentEngine,
  documentId,
  componentId,
  mode = 'reject',
  historyManager = null,
  selectionEngine = null,
}) {
  if (!documentEngine || !documentId || !componentId) {
    throw new ComponentOperationError('INVALID_ARGS', 'documentEngine, documentId, and componentId are required.');
  }
  const main = documentEngine.findMainComponentById(documentId, componentId);
  if (!main) {
    throw new ComponentOperationError('COMPONENT_NOT_FOUND', `Main Component "${componentId}" not found.`);
  }

  const result = deleteLayersSafely({
    documentEngine,
    documentId,
    nodeIds: [main.id],
    mode,
    historyManager,
    selectionEngine,
  });

  return {
    deleted: result.deleted,
    componentId,
    detachedIds: result.detachedIds,
    detachedCount: result.detachedCount,
    command: result.command,
  };
}

/**
 * Count instances referencing each component in a document (used by sidebar & inspector).
 */
export function buildComponentSummaryList(documentEngine, documentId) {
  if (!documentEngine || !documentId) return [];
  const components = documentEngine.listComponents(documentId);
  return components.map((comp) => {
    const instances = documentEngine.findInstancesOfComponent(documentId, comp.componentId);
    return {
      id: comp.id,
      componentId: comp.componentId,
      name: comp.name,
      pageId: comp.pageId,
      description: comp.componentMeta?.description || '',
      width: comp.size?.width ?? 0,
      height: comp.size?.height ?? 0,
      instanceCount: instances.length,
      instances: instances.map((i) => ({ id: i.id, name: i.name, pageId: i.pageId })),
    };
  });
}

/**
 * Count total active override keys on an Instance (`root` + `nodes`).
 */
export function countInstanceOverrides(instanceNode) {
  if (!instanceNode || !instanceNode.overrides) return 0;
  const norm = normalizeOverrides(instanceNode.overrides);
  let count = Object.keys(norm.root).length;
  for (const patch of Object.values(norm.nodes)) {
    count += Object.keys(patch).length;
  }
  return count;
}
