import {
  normalizeMarqueeRect,
  selectNodesInMarquee,
} from './marqueeSelection.js';
import {
  beginMoveOperation,
  cancelMoveOperation,
  commitMoveOperation,
  updateMoveOperation,
} from './moveOperation.js';
import {
  beginResizeOperation,
  cancelResizeOperation,
  commitResizeOperation,
  updateResizeOperation,
} from './resizeOperation.js';
import {
  beginEndpointOperation,
  cancelEndpointOperation,
  commitEndpointOperation,
  getLineEndpointsInDoc,
  isLineNode,
  updateEndpointOperation,
} from './endpointOperation.js';
import {
  beginRotateOperation,
  cancelRotateOperation,
  commitRotateOperation,
  updateRotateOperation,
} from './rotateOperation.js';
import {
  getSelectionHandlePoints,
  isPointInSelectionBounds,
} from './selectionBounds.js';
import {
  applyAddToSelection,
  applyClearSelection,
  applyReconcileSelection,
  applyRemoveFromSelection,
  applyReplaceSelection,
  applySelectSingle,
  applyToggleSelection,
  collectTransformTargetIds,
  nudgeSelectedNodes,
  resolveNodesByIds,
  resolveReadonlyNodesByIds,
} from './selectionOperations.js';
import {
  SELECTION_MODES,
  cloneSelectionState,
  createSelectionState,
  getActivePageId,
} from './selectionState.js';
import { MIN_NODE_SIZE } from './transformMath.js';
import { HISTORY_COMMAND_TYPES } from '../history/historyConstants.js';
import {
  captureNodePatchSnapshots,
  cloneHistoryValue,
} from '../history/historySnapshots.js';
import { recordNodePatchIfChanged } from '../history/historyIntegration.js';

/**
 * Create an isolated, framework-agnostic HF Fig Selection Engine.
 * All external dependencies (`documentEngine`, optional `canvasEngine`) are injected.
 * Zero DOM, Canvas, Express, or EJS dependencies.
 *
 * Note on Undo/Redo: Document Engine does not include Command History until Stage 10.
 * Selection Engine supports in-gesture rollback (`cancelMove`, `cancelResize`, `cancelRotate`,
 * `cancelTransform`) via pointer snapshots without implementing persistent Undo/Redo stacks.
 *
 * @param {{
 *   documentEngine: Record<string, any>,
 *   documentId: string,
 *   canvasEngine?: Record<string, any> | null,
 *   minSize?: number,
 *   onChange?: (payload: Record<string, any>) => void
 * }} options
 */
export function createSelectionEngine(options = {}) {
  if (!options || typeof options.documentEngine !== 'object' || !options.documentEngine) {
    throw new Error('createSelectionEngine requires a valid documentEngine instance.');
  }

  const documentEngine = options.documentEngine;
  let documentId = options.documentId ?? null;
  let canvasEngine = options.canvasEngine ?? null;
  let historyManager = options.historyManager ?? null;
  const minSize = Number.isFinite(options.minSize) ? options.minSize : MIN_NODE_SIZE;

  let state = createSelectionState();
  let activeMove = null;
  let activeResize = null;
  let activeRotate = null;
  let activeEndpoint = null;
  let activeMarquee = null;
  let activeGuides = [];

  const listeners = new Set();
  if (typeof options.onChange === 'function') {
    listeners.add(options.onChange);
  }

  function getContext() {
    return {
      documentEngine,
      documentId,
      activePageId: getActivePageId(documentEngine, documentId),
    };
  }

  function emit(reason, changed = true, extra = {}) {
    const snapshot = cloneSelectionState(state);
    const payload = {
      reason,
      changed,
      state: snapshot,
      selectedNodeIds: snapshot.selectedNodeIds,
      primarySelectedNodeId: snapshot.primarySelectedNodeId,
      selectionBounds: snapshot.selectionBounds,
      selectionMode: snapshot.selectionMode,
      isTransforming: snapshot.isTransforming,
      ...extra,
    };
    for (const listener of listeners) {
      listener(payload);
    }
    return payload;
  }

  function commitSelectionResult(reason, result, extra = {}) {
    state = result.nextState;
    if (result.changed || extra.forceEmit) {
      emit(reason, result.changed, extra);
    }
    return cloneSelectionState(state);
  }

  function cancelActiveTransforms({ silent = false } = {}) {
    let cancelled = false;
    if (activeMove) {
      cancelMoveOperation(documentEngine, activeMove);
      activeMove = null;
      cancelled = true;
    }
    if (activeResize) {
      cancelResizeOperation(documentEngine, activeResize);
      activeResize = null;
      cancelled = true;
    }
    if (activeRotate) {
      cancelRotateOperation(documentEngine, activeRotate);
      activeRotate = null;
      cancelled = true;
    }
    if (activeEndpoint) {
      cancelEndpointOperation(documentEngine, activeEndpoint);
      activeEndpoint = null;
      cancelled = true;
    }
    if (activeMarquee) {
      activeMarquee = null;
      cancelled = true;
    }
    if (cancelled) {
      activeGuides = [];
      state = {
        ...state,
        selectionMode: SELECTION_MODES.IDLE,
        isTransforming: false,
      };
      const reconciled = applyReconcileSelection(state, getContext());
      state = reconciled.nextState;
      if (!silent) emit('transform:cancelled', true, { guides: [] });
    }
    return cancelled;
  }

  return {
    // Lifecycle & DI wiring
    setDocumentId(nextDocumentId) {
      cancelActiveTransforms({ silent: true });
      activeGuides = [];
      documentId = nextDocumentId ?? null;
      return commitSelectionResult('document:changed', applyClearSelection(state, getContext()), { forceEmit: true, guides: [] });
    },

    setCanvasEngine(nextCanvasEngine) {
      canvasEngine = nextCanvasEngine ?? null;
    },

    setHistoryManager(nextHistoryManager) {
      historyManager = nextHistoryManager ?? null;
    },

    onChange(listener) {
      if (typeof listener !== 'function') {
        throw new Error('Selection Engine onChange listener must be a function.');
      }
      listeners.add(listener);
      return () => listeners.delete(listener);
    },

    // State getters (defensive clones)
    getState: () => cloneSelectionState(state),
    getSelectedNodeIds: () => [...state.selectedNodeIds],
    getPrimarySelectedNodeId: () => state.primarySelectedNodeId,
    getSelectedNodes: () => resolveNodesByIds(documentEngine, state.selectedNodeIds),
    getReadonlySelectedNodes: () => resolveReadonlyNodesByIds(documentEngine, state.selectedNodeIds),
    getPrimarySelectedNode: () => (state.primarySelectedNodeId ? documentEngine.getNode(state.primarySelectedNodeId) : null),
    getActiveGuides: () => activeGuides,
    getSelectionBounds: () => cloneSelectionState(state).selectionBounds,
    getSelectionMode: () => state.selectionMode,
    isTransforming: () => state.isTransforming,
    isSelected: (nodeId) => Boolean(nodeId && state.selectedNodeIds.includes(nodeId)),
    isPrimarySelected: (nodeId) => Boolean(nodeId && state.primarySelectedNodeId === nodeId),
    getCount: () => state.selectedNodeIds.length,
    getActivePageId: () => getActivePageId(documentEngine, documentId),
    getMarqueeRect: () => (activeMarquee?.rect ? { ...activeMarquee.rect } : null),
    getHandlePositions: (handleOptions = {}) => getSelectionHandlePoints(state.selectionBounds, handleOptions),
    isSingleLineSelected() {
      if (state.selectedNodeIds.length !== 1) return false;
      const node = documentEngine.getNode(state.selectedNodeIds[0]);
      return isLineNode(node);
    },
    getEndpointPositions() {
      if (state.selectedNodeIds.length !== 1) return null;
      const node = documentEngine.getNode(state.selectedNodeIds[0]);
      const endpoints = getLineEndpointsInDoc(node);
      if (!endpoints) return null;
      return {
        nodeId: node.id,
        ...endpoints,
      };
    },
    isPointInSelection: (docPoint, padding = 0) => isPointInSelectionBounds(docPoint, state.selectionBounds, padding),

    // Selection mutations
    select(nodeId, selectOptions = {}) {
      const result = applySelectSingle(state, getContext(), nodeId, selectOptions);
      if (result.rejected) {
        return cloneSelectionState(state);
      }
      activeGuides = [];
      return commitSelectionResult('select', result, { guides: [] });
    },

    selectMultiple(nodeIds, selectOptions = {}) {
      activeGuides = [];
      return commitSelectionResult('select-multiple', applyReplaceSelection(state, getContext(), nodeIds, selectOptions), { guides: [] });
    },

    replace(nodeIds, selectOptions = {}) {
      activeGuides = [];
      return commitSelectionResult('replace', applyReplaceSelection(state, getContext(), nodeIds, selectOptions), { guides: [] });
    },

    add(nodeIdOrIds, selectOptions = {}) {
      activeGuides = [];
      return commitSelectionResult('add', applyAddToSelection(state, getContext(), nodeIdOrIds, selectOptions), { guides: [] });
    },

    remove(nodeIdOrIds) {
      activeGuides = [];
      return commitSelectionResult('remove', applyRemoveFromSelection(state, getContext(), nodeIdOrIds), { guides: [] });
    },

    toggle(nodeId, selectOptions = {}) {
      activeGuides = [];
      return commitSelectionResult('toggle', applyToggleSelection(state, getContext(), nodeId, selectOptions), { guides: [] });
    },

    clear() {
      activeGuides = [];
      return commitSelectionResult('clear', applyClearSelection(state, getContext()), { guides: [] });
    },

    sync() {
      const result = applyReconcileSelection(state, getContext());
      return commitSelectionResult('sync', result);
    },

    handlePageChange() {
      cancelActiveTransforms({ silent: true });
      activeGuides = [];
      const result = applyClearSelection(state, getContext());
      return commitSelectionResult('page:changed', result, { forceEmit: true, guides: [] });
    },

    // Canvas Engine hit-testing bridge
    selectAtDocumentPoint(docPoint, hitOptions = {}) {
      if (!canvasEngine || typeof canvasEngine.hitTestDocumentPoint !== 'function') {
        return { hitNode: null, lockedHit: false, state: cloneSelectionState(state) };
      }
      const hitNode = canvasEngine.hitTestDocumentPoint(docPoint, hitOptions);
      if (!hitNode) {
        if (!hitOptions.shiftKey) {
          this.clear();
        }
        return { hitNode: null, lockedHit: false, state: cloneSelectionState(state) };
      }
      if (hitNode.locked) {
        return { hitNode, lockedHit: true, state: cloneSelectionState(state) };
      }
      if (hitOptions.shiftKey) {
        this.toggle(hitNode.id);
      } else if (hitOptions.preserveMultiOnSelected && this.isSelected(hitNode.id) && this.getCount() > 1) {
        // Keep multi-selection intact so dragging an already-selected item moves the whole group.
      } else {
        this.select(hitNode.id);
      }
      return { hitNode, lockedHit: false, state: cloneSelectionState(state) };
    },

    selectAtViewportPoint(viewportPoint, hitOptions = {}) {
      if (!canvasEngine || typeof canvasEngine.viewportToDocument !== 'function') {
        return { hitNode: null, lockedHit: false, state: cloneSelectionState(state) };
      }
      const docPoint = canvasEngine.viewportToDocument(viewportPoint);
      return this.selectAtDocumentPoint(docPoint, hitOptions);
    },

    // Marquee selection
    startMarquee(startDocPoint, marqueeOptions = {}) {
      if (!startDocPoint || !Number.isFinite(startDocPoint.x) || !Number.isFinite(startDocPoint.y)) {
        return null;
      }
      cancelActiveTransforms({ silent: true });
      const baseIds = marqueeOptions.additive ? [...state.selectedNodeIds] : [];
      activeMarquee = {
        startPoint: { x: startDocPoint.x, y: startDocPoint.y },
        currentPoint: { x: startDocPoint.x, y: startDocPoint.y },
        rect: normalizeMarqueeRect(startDocPoint, startDocPoint),
        additive: Boolean(marqueeOptions.additive),
        baseIds,
      };
      state = {
        ...state,
        selectionMode: SELECTION_MODES.MARQUEE,
        isTransforming: false,
      };
      emit('marquee:start', false, { marqueeRect: { ...activeMarquee.rect } });
      return { ...activeMarquee.rect };
    },

    updateMarquee(currentDocPoint) {
      if (!activeMarquee || !currentDocPoint) return null;
      activeMarquee.currentPoint = { x: currentDocPoint.x, y: currentDocPoint.y };
      const activePageId = getActivePageId(documentEngine, documentId);
      const outcome = selectNodesInMarquee(
        documentEngine,
        activePageId,
        activeMarquee.startPoint,
        activeMarquee.currentPoint,
        {
          additive: activeMarquee.additive,
          existingSelectedIds: activeMarquee.baseIds,
        },
      );
      activeMarquee.rect = outcome.rect;
      const result = applyReplaceSelection(state, getContext(), outcome.nextSelectedIds);
      state = result.nextState;
      emit('marquee:update', result.changed, {
        marqueeRect: { ...outcome.rect },
        matchedIds: outcome.matchedIds,
      });
      return outcome;
    },

    endMarquee() {
      if (!activeMarquee) return null;
      const finalRect = { ...activeMarquee.rect };
      activeMarquee = null;
      state = {
        ...state,
        selectionMode: SELECTION_MODES.IDLE,
        isTransforming: false,
      };
      emit('marquee:end', true, { marqueeRect: finalRect });
      return { rect: finalRect, selectedNodeIds: [...state.selectedNodeIds] };
    },

    cancelMarquee() {
      if (!activeMarquee) return false;
      const restoreIds = activeMarquee.baseIds;
      activeMarquee = null;
      state = {
        ...state,
        selectionMode: SELECTION_MODES.IDLE,
        isTransforming: false,
      };
      const result = applyReplaceSelection(state, getContext(), restoreIds);
      state = result.nextState;
      emit('marquee:cancel', result.changed);
      return true;
    },

    // Move transform
    startMove(startDocPoint, moveOptions = {}) {
      const reconciled = applyReconcileSelection(state, getContext());
      state = reconciled.nextState;
      if (state.selectedNodeIds.length === 0) return false;

      cancelActiveTransforms({ silent: true });
      const ctx = getContext();
      const session = beginMoveOperation(documentEngine, state.selectedNodeIds, startDocPoint, {
        pageId: ctx.activePageId,
        zoom: moveOptions.zoom,
        viewportDocRect: moveOptions.viewportDocRect,
      });
      if (!session) return false;

      activeMove = session;
      activeGuides = [];
      state = {
        ...state,
        selectionMode: SELECTION_MODES.MOVE,
        isTransforming: true,
      };
      emit('move:start', false, { guides: [] });
      return true;
    },

    updateMove(currentDocPoint, moveOptions = {}) {
      if (!activeMove) return null;
      const outcome = updateMoveOperation(documentEngine, activeMove, currentDocPoint, moveOptions);
      if (!outcome) return null;
      activeGuides = outcome.guides || [];
      const reconciled = applyReconcileSelection(state, getContext());
      state = reconciled.nextState;
      emit('move:update', true, { transform: outcome, guides: activeGuides });
      return outcome;
    },

    endMove(currentDocPoint, moveOptions = {}) {
      if (!activeMove) return null;
      const session = activeMove;
      const before = {};
      const ids = [];
      for (const snap of session.snapshots) {
        ids.push(snap.id);
        before[snap.id] = { position: { x: snap.position.x, y: snap.position.y } };
      }
      const selectedSnapshot = [...state.selectedNodeIds];
      const summary = commitMoveOperation(documentEngine, session, currentDocPoint, moveOptions);
      activeMove = null;
      activeGuides = [];
      state = {
        ...state,
        selectionMode: SELECTION_MODES.IDLE,
        isTransforming: false,
      };
      const reconciled = applyReconcileSelection(state, getContext());
      state = reconciled.nextState;
      if (historyManager && summary?.hasMoved) {
        const after = captureNodePatchSnapshots(documentEngine, ids, ['position']);
        recordNodePatchIfChanged({
          historyManager,
          documentEngine,
          type: HISTORY_COMMAND_TYPES.MOVE_NODES,
          description: ids.length > 1 ? `Move ${selectedSnapshot.length} layers` : 'Move layer',
          before,
          after,
          selectionBefore: selectedSnapshot,
          selectionAfter: selectedSnapshot,
        });
      }
      emit('move:end', true, { transform: summary, guides: [] });
      return summary;
    },

    cancelMove() {
      if (!activeMove) return false;
      cancelMoveOperation(documentEngine, activeMove);
      activeMove = null;
      activeGuides = [];
      state = {
        ...state,
        selectionMode: SELECTION_MODES.IDLE,
        isTransforming: false,
      };
      const reconciled = applyReconcileSelection(state, getContext());
      state = reconciled.nextState;
      emit('move:cancel', true, { guides: [] });
      return true;
    },

    // Resize transform
    startResize(handle, startDocPoint, resizeOptions = {}) {
      const reconciled = applyReconcileSelection(state, getContext());
      state = reconciled.nextState;
      if (state.selectedNodeIds.length === 0 || !state.selectionBounds) return false;

      cancelActiveTransforms({ silent: true });
      const ctx = getContext();
      const session = beginResizeOperation(
        documentEngine,
        state.selectedNodeIds,
        handle,
        startDocPoint,
        state.selectionBounds,
        {
          minSize,
          lockAspectRatio: Boolean(resizeOptions.lockAspectRatio),
          pageId: ctx.activePageId,
          zoom: resizeOptions.zoom,
          viewportDocRect: resizeOptions.viewportDocRect,
        },
      );
      if (!session) return false;

      activeResize = session;
      activeGuides = [];
      state = {
        ...state,
        selectionMode: SELECTION_MODES.RESIZE,
        isTransforming: true,
      };
      emit('resize:start', false, { handle, lockAspectRatio: session.lockAspectRatio, guides: [] });
      return true;
    },

    updateResize(currentDocPoint, resizeOptions = {}) {
      if (!activeResize) return null;
      const outcome = updateResizeOperation(documentEngine, activeResize, currentDocPoint, resizeOptions);
      if (!outcome) return null;
      activeGuides = outcome.guides || [];
      const reconciled = applyReconcileSelection(state, getContext());
      state = reconciled.nextState;
      emit('resize:update', true, { transform: outcome, handle: activeResize.handle, guides: activeGuides });
      return outcome;
    },

    endResize(currentDocPoint, resizeOptions = {}) {
      if (!activeResize) return null;
      const session = activeResize;
      const before = {};
      const ids = [];
      const hasText = session.snapshots.some((s) => s.text !== undefined);
      const hasMeta = session.snapshots.some((s) => s.metadata !== undefined);
      const hasVector = session.snapshots.some((s) => s.vectorPath !== undefined);
      for (const snap of session.snapshots) {
        ids.push(snap.id);
        before[snap.id] = {
          position: { x: snap.position.x, y: snap.position.y },
          size: { width: snap.size.width, height: snap.size.height },
          ...(snap.text !== undefined ? { text: cloneHistoryValue(snap.text) } : {}),
          ...(snap.vectorPath !== undefined ? { vectorPath: cloneHistoryValue(snap.vectorPath) } : {}),
          ...(snap.metadata !== undefined ? { metadata: cloneHistoryValue(snap.metadata) } : {}),
        };
      }
      const selectedSnapshot = [...state.selectedNodeIds];
      const summary = commitResizeOperation(documentEngine, session, currentDocPoint, resizeOptions);
      activeResize = null;
      activeGuides = [];
      state = {
        ...state,
        selectionMode: SELECTION_MODES.IDLE,
        isTransforming: false,
      };
      const reconciled = applyReconcileSelection(state, getContext());
      state = reconciled.nextState;
      if (historyManager && summary?.hasResized) {
        const fields = ['position', 'size'];
        if (hasText) fields.push('text');
        if (hasVector) fields.push('vectorPath');
        if (hasMeta) fields.push('metadata');
        const after = captureNodePatchSnapshots(documentEngine, ids, fields);
        recordNodePatchIfChanged({
          historyManager,
          documentEngine,
          type: HISTORY_COMMAND_TYPES.RESIZE_NODES,
          description: selectedSnapshot.length > 1 ? `Resize ${selectedSnapshot.length} layers` : 'Resize layer',
          before,
          after,
          selectionBefore: selectedSnapshot,
          selectionAfter: selectedSnapshot,
        });
      }
      emit('resize:end', true, { transform: summary, guides: [] });
      return summary;
    },

    cancelResize() {
      if (!activeResize) return false;
      cancelResizeOperation(documentEngine, activeResize);
      activeResize = null;
      activeGuides = [];
      state = {
        ...state,
        selectionMode: SELECTION_MODES.IDLE,
        isTransforming: false,
      };
      const reconciled = applyReconcileSelection(state, getContext());
      state = reconciled.nextState;
      emit('resize:cancel', true, { guides: [] });
      return true;
    },

    // Rotate transform
    startRotate(startDocPoint) {
      const reconciled = applyReconcileSelection(state, getContext());
      state = reconciled.nextState;
      if (state.selectedNodeIds.length === 0 || !state.selectionBounds) return false;

      cancelActiveTransforms({ silent: true });
      const session = beginRotateOperation(
        documentEngine,
        state.selectedNodeIds,
        startDocPoint,
        state.selectionBounds,
      );
      if (!session) return false;

      activeRotate = session;
      state = {
        ...state,
        selectionMode: SELECTION_MODES.ROTATE,
        isTransforming: true,
      };
      emit('rotate:start', false);
      return true;
    },

    updateRotate(currentDocPoint, rotateOptions = {}) {
      if (!activeRotate) return null;
      const outcome = updateRotateOperation(documentEngine, activeRotate, currentDocPoint, rotateOptions);
      if (!outcome) return null;
      const reconciled = applyReconcileSelection(state, getContext());
      state = reconciled.nextState;
      emit('rotate:update', true, { transform: outcome });
      return outcome;
    },

    endRotate(currentDocPoint, rotateOptions = {}) {
      if (!activeRotate) return null;
      const session = activeRotate;
      const before = {};
      const ids = [];
      for (const snap of session.snapshots) {
        ids.push(snap.id);
        before[snap.id] = {
          position: { x: snap.position.x, y: snap.position.y },
          rotation: snap.rotation,
        };
      }
      const selectedSnapshot = [...state.selectedNodeIds];
      const summary = commitRotateOperation(documentEngine, session, currentDocPoint, rotateOptions);
      activeRotate = null;
      state = {
        ...state,
        selectionMode: SELECTION_MODES.IDLE,
        isTransforming: false,
      };
      const reconciled = applyReconcileSelection(state, getContext());
      state = reconciled.nextState;
      if (historyManager && summary?.hasRotated) {
        const after = captureNodePatchSnapshots(documentEngine, ids, ['position', 'rotation']);
        recordNodePatchIfChanged({
          historyManager,
          documentEngine,
          type: HISTORY_COMMAND_TYPES.ROTATE_NODES,
          description: selectedSnapshot.length > 1 ? `Rotate ${selectedSnapshot.length} layers` : 'Rotate layer',
          before,
          after,
          selectionBefore: selectedSnapshot,
          selectionAfter: selectedSnapshot,
        });
      }
      emit('rotate:end', true, { transform: summary });
      return summary;
    },

    cancelRotate() {
      if (!activeRotate) return false;
      cancelRotateOperation(documentEngine, activeRotate);
      activeRotate = null;
      state = {
        ...state,
        selectionMode: SELECTION_MODES.IDLE,
        isTransforming: false,
      };
      const reconciled = applyReconcileSelection(state, getContext());
      state = reconciled.nextState;
      emit('rotate:cancel', true);
      return true;
    },

    // Line & Arrow endpoint editing
    startEndpointEdit(endpointKey, startDocPoint) {
      const reconciled = applyReconcileSelection(state, getContext());
      state = reconciled.nextState;
      if (state.selectedNodeIds.length !== 1) return false;

      const nodeId = state.selectedNodeIds[0];
      cancelActiveTransforms({ silent: true });
      const session = beginEndpointOperation(documentEngine, nodeId, endpointKey, startDocPoint);
      if (!session) return false;

      activeEndpoint = session;
      state = {
        ...state,
        selectionMode: SELECTION_MODES.ENDPOINT,
        isTransforming: true,
      };
      emit('endpoint:start', false, {
        nodeId,
        endpointKey,
        isArrow: session.isArrow,
      });
      return true;
    },

    updateEndpointEdit(currentDocPoint, endpointOptions = {}) {
      if (!activeEndpoint) return null;
      const outcome = updateEndpointOperation(documentEngine, activeEndpoint, currentDocPoint, endpointOptions);
      if (!outcome) return null;
      const reconciled = applyReconcileSelection(state, getContext());
      state = reconciled.nextState;
      emit('endpoint:update', true, { transform: outcome, endpointKey: activeEndpoint.endpointKey });
      return outcome;
    },

    endEndpointEdit(currentDocPoint, endpointOptions = {}) {
      if (!activeEndpoint) return null;
      const session = activeEndpoint;
      const nodeId = session.nodeId;
      const before = {
        [nodeId]: {
          position: { x: session.snapshot.position.x, y: session.snapshot.position.y },
          size: { width: session.snapshot.size.width, height: session.snapshot.size.height },
          rotation: session.snapshot.rotation,
          metadata: cloneHistoryValue(session.snapshot.metadata),
        },
      };
      const selectedSnapshot = [...state.selectedNodeIds];
      const summary = commitEndpointOperation(documentEngine, session, currentDocPoint, endpointOptions);
      activeEndpoint = null;
      state = {
        ...state,
        selectionMode: SELECTION_MODES.IDLE,
        isTransforming: false,
      };
      const reconciled = applyReconcileSelection(state, getContext());
      state = reconciled.nextState;
      if (historyManager && summary?.hasEdited) {
        const after = captureNodePatchSnapshots(documentEngine, [nodeId], ['position', 'size', 'rotation', 'metadata']);
        recordNodePatchIfChanged({
          historyManager,
          documentEngine,
          type: HISTORY_COMMAND_TYPES.ENDPOINT_EDIT,
          description: session.isArrow ? 'Edit arrow endpoint' : 'Edit line endpoint',
          before,
          after,
          selectionBefore: selectedSnapshot,
          selectionAfter: selectedSnapshot,
        });
      }
      emit('endpoint:end', true, { transform: summary });
      return summary;
    },

    cancelEndpointEdit() {
      if (!activeEndpoint) return false;
      cancelEndpointOperation(documentEngine, activeEndpoint);
      activeEndpoint = null;
      state = {
        ...state,
        selectionMode: SELECTION_MODES.IDLE,
        isTransforming: false,
      };
      const reconciled = applyReconcileSelection(state, getContext());
      state = reconciled.nextState;
      emit('endpoint:cancel', true);
      return true;
    },

    cancelTransform: () => cancelActiveTransforms(),

    // Keyboard nudge
    nudge(dx, dy) {
      activeGuides = [];
      const reconciled = applyReconcileSelection(state, getContext());
      state = reconciled.nextState;
      if (state.selectedNodeIds.length === 0) {
        return { movedIds: [], delta: { x: 0, y: 0 } };
      }
      const selectedSnapshot = [...state.selectedNodeIds];
      const targetIds = historyManager
        ? collectTransformTargetIds(documentEngine, selectedSnapshot)
        : [];
      const before = historyManager
        ? captureNodePatchSnapshots(documentEngine, targetIds, ['position'])
        : null;
      const outcome = nudgeSelectedNodes(documentEngine, selectedSnapshot, dx, dy);
      if (outcome.movedIds.length > 0) {
        if (historyManager && before) {
          const movedKey = [...outcome.movedIds].sort().join(',');
          const after = captureNodePatchSnapshots(documentEngine, outcome.movedIds, ['position']);
          recordNodePatchIfChanged({
            historyManager,
            documentEngine,
            type: HISTORY_COMMAND_TYPES.NUDGE_NODES,
            description: selectedSnapshot.length > 1 ? `Nudge ${selectedSnapshot.length} layers` : 'Nudge layer',
            before,
            after,
            selectionBefore: selectedSnapshot,
            selectionAfter: selectedSnapshot,
            coalesceKey: `nudge:${movedKey}`,
          });
        }
        const afterState = applyReconcileSelection(state, getContext());
        state = afterState.nextState;
        emit('nudge', true, { transform: outcome, guides: [] });
      }
      return outcome;
    },
  };
}
