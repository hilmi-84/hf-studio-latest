import {
  computeAdaptiveGridStep,
  createCanvasEngine,
} from '/packages/canvas-engine/src/index.js';
import {
  HISTORY_COMMAND_TYPES,
  captureNodePatchSnapshots,
  commitVectorPathEdit,
  computeDrawnGeometry,
  createDrawingSession,
  createPenDraftSession,
  deleteVectorAnchor,
  getCustomHandleCursor,
  getCustomResizeCursor,
  getCustomRotateCursor,
  getNextDrawnLayerName,
  insertVectorAnchorOnEdge,
  isCroppableImageNode,
  isDrawingTool,
  isEffectivelyHidden,
  isEffectivelyLocked,
  moveVectorAnchor,
  moveVectorHandle,
  recordCreateNode,
  recordNodePatchIfChanged,
  updatePrimaryFill,
} from '/packages/editor-core/src/index.js';
import {
  cloneVectorPath,
  distancePointToContourEdge,
} from '/packages/graphics-engine/src/index.js';
import {
  computeTextLayout,
  createCanvasTextMeasurer,
  createClickTextNode,
  createDragTextNode,
  deriveTextLayerName,
  getNodeTextData,
  getTextNodeMissingFonts,
  getTextRangeMissingFonts,
  hexToRgba,
  normalizeTextRuns,
  resolveFontStack,
  resolveTextFill,
  splitTextSliceIntoStyledSegments,
  updateTextCharacters,
} from '/packages/text-engine/src/index.js';
import {
  getFontDescriptorLoadStatus,
  isFontDescriptorLoaded,
} from '../core/fontLoader.js';

const textOps = {
  computeTextLayout,
  createCanvasTextMeasurer,
  deriveTextLayerName,
  getNodeTextData,
  getTextNodeMissingFonts,
  getTextRangeMissingFonts,
  hexToRgba,
  normalizeTextRuns,
  resolveFontStack,
  resolveTextFill,
  splitTextSliceIntoStyledSegments,
  updateTextCharacters,
};
import { getActivePage } from '../core/state.js';
import { initZoom } from './zoom.js';
import { initPan } from './pan.js';
import { createSelectionOverlay } from './selectionOverlay.js?rev=16.6.1';
import { createSmartGuidesOverlay } from './smartGuidesOverlay.js?rev=16.6.1';
import { createTextEditor } from './textEditor.js';
import { createImageCache } from './imageCache.js';
import { createImageCropOverlay } from './imageCropOverlay.js?rev=18.6';
import { createVectorOverlay, docToNodeLocalPoint } from './vectorOverlay.js';

const DRAG_THRESHOLD_PX = 3;
const TEXT_DRAG_THRESHOLD_PX = 6;

const rulerCache = new WeakMap();

function renderRulerTicks(rulerEl, orientation, cam, vp, offsetPx) {
  if (!rulerEl) return;

  const spanPx = orientation === 'horizontal' ? vp.width : vp.height;
  if (spanPx <= offsetPx) {
    const existing = rulerCache.get(rulerEl);
    if (!existing || existing.key !== 'empty') {
      if (existing) {
        for (const tick of existing.ticks) tick.hidden = true;
      } else {
        rulerEl.replaceChildren();
      }
      rulerCache.set(rulerEl, { key: 'empty', ticks: existing?.ticks || [] });
    }
    return;
  }

  let step = computeAdaptiveGridStep(cam.zoom);
  while (step * cam.zoom < 56) {
    step *= 2;
  }

  const camOrigin = orientation === 'horizontal' ? cam.x : cam.y;
  const sig = `${orientation}|${camOrigin.toFixed(2)}|${cam.zoom.toFixed(4)}|${Math.round(spanPx)}|${offsetPx}|${step}`;
  const cache = rulerCache.get(rulerEl) || { key: '', ticks: [] };
  if (cache.key === sig) return;
  cache.key = sig;

  const docMin = camOrigin;
  const docMax = camOrigin + spanPx / cam.zoom;
  const firstTick = Math.floor(docMin / step) * step;

  const entries = [];
  for (let docVal = firstTick; docVal <= docMax; docVal += step) {
    const screenCoord = (docVal - camOrigin) * cam.zoom;
    const localCoord = screenCoord - offsetPx;
    if (localCoord < -24 || localCoord > spanPx - offsetPx) continue;
    entries.push({
      coord: `${Math.round(localCoord)}px`,
      label: String(Math.round(docVal)),
    });
  }

  const styleProp = orientation === 'horizontal' ? 'left' : 'top';
  let added = false;
  const frag = document.createDocumentFragment();
  for (let i = 0; i < entries.length; i += 1) {
    let tick = cache.ticks[i];
    if (!tick) {
      tick = document.createElement('span');
      tick.className = 'ruler-tick';
      cache.ticks.push(tick);
      frag.appendChild(tick);
      added = true;
    }
    if (tick.hidden) tick.hidden = false;
    if (tick.style[styleProp] !== entries[i].coord) {
      tick.style[styleProp] = entries[i].coord;
    }
    if (tick.textContent !== entries[i].label) {
      tick.textContent = entries[i].label;
    }
  }
  for (let i = entries.length; i < cache.ticks.length; i += 1) {
    const unused = cache.ticks[i];
    if (!unused.hidden) unused.hidden = true;
  }
  if (added) {
    rulerEl.appendChild(frag);
  }
  rulerCache.set(rulerEl, cache);
}

export function initViewport({ state, bus }) {
  const viewportEl = document.querySelector('[data-component="canvas-viewport"]');
  const canvasEl = document.querySelector('[data-canvas-surface]');
  const rulerCorner = document.querySelector('.canvas-ruler-corner');
  const rulerH = document.querySelector('[data-canvas-ruler="horizontal"]');
  const rulerV = document.querySelector('[data-canvas-ruler="vertical"]');
  const selectionBox = document.querySelector('[data-selection-box]');
  const selectionLabelsLayer = document.querySelector('[data-selection-labels]');
  const selectionLayerLabel = document.querySelector('[data-selection-layer-label]');
  const selectionSizeBadge = document.querySelector('[data-selection-size]');
  const membersLayer = document.querySelector('[data-selection-members]');
  const endpointsLayer = document.querySelector('[data-selection-endpoints]');
  const marqueeBox = document.querySelector('[data-marquee-box]');
  const smartGuidesSvg = document.querySelector('[data-smart-guides-overlay]');
  const textEditorOverlay = document.querySelector('[data-text-editor-overlay]');
  const textEditorInput = document.querySelector('[data-text-editor-input]');

  if (!viewportEl || !canvasEl) return null;
  const ctx = canvasEl.getContext('2d');
  if (!ctx) return null;

  const canvasEngine = createCanvasEngine({
    ctx,
    canvas: canvasEl,
    documentEngine: state.engine,
    documentId: state.documentId,
    grid: { visible: state.gridVisible },
    schedulerAdapter: {
      requestFrame: (cb) => window.requestAnimationFrame(cb),
      cancelFrame: (id) => window.cancelAnimationFrame(id),
    },
  });

  state.canvasEngine = canvasEngine;
  const selectionEngine = state.selectionEngine;
  selectionEngine.setCanvasEngine(canvasEngine);
  const textMeasurer = createCanvasTextMeasurer(ctx);

  const overlay = createSelectionOverlay({
    selectionBox,
    selectionLabelsLayer,
    selectionLayerLabel,
    selectionSizeBadge,
    membersLayer,
    endpointsLayer,
    marqueeBox,
    canvasEngine,
    selectionEngine,
  });

  const smartGuidesOverlay = createSmartGuidesOverlay({
    svgEl: smartGuidesSvg,
    canvasEngine,
  });

  function getSnapViewportOptions(event) {
    const cam = canvasEngine.getCamera();
    const vp = canvasEngine.getViewport();
    const safeZoom = Math.max(0.05, Number(cam.zoom) || 1);
    const viewportDocRect = vp && vp.width > 0 && vp.height > 0
      ? {
          x: cam.x,
          y: cam.y,
          width: vp.width / safeZoom,
          height: vp.height / safeZoom,
        }
      : null;
    return {
      zoom: safeZoom,
      viewportDocRect,
      snap: !event?.altKey,
    };
  }

  const textEditor = createTextEditor({
    state,
    bus,
    canvasEngine,
    selectionEngine,
    overlayEl: textEditorOverlay,
    inputEl: textEditorInput,
    backdropEl: textEditorOverlay?.querySelector?.('[data-text-editor-backdrop]') || null,
    textOps,
    fontStatusChecker: {
      isDescriptorLoaded: isFontDescriptorLoaded,
      getDescriptorStatus: getFontDescriptorLoadStatus,
    },
    historyOps: {
      HISTORY_COMMAND_TYPES,
      captureNodePatchSnapshots,
      recordCreateNode,
      recordNodePatchIfChanged,
    },
    isNodeLocked: isEffectivelyLocked,
  });
  state.textEditor = textEditor;

  const vectorOverlayEl = document.querySelector('[data-vector-overlay]');
  let assetBaseUrl = '/api/assets';
  try {
    const metaEl = document.getElementById('hf-frame-project-meta');
    if (metaEl?.textContent) {
      const parsedMeta = JSON.parse(metaEl.textContent);
      if (typeof parsedMeta?.assetBaseUrl === 'string' && parsedMeta.assetBaseUrl.startsWith('/api/')) {
        assetBaseUrl = parsedMeta.assetBaseUrl;
      }
    }
  } catch {
    assetBaseUrl = '/api/assets';
  }
  const imageCache = createImageCache({
    baseUrl: assetBaseUrl,
    loadAssetBytes: (assetId) => (
      state?.workspaceBackend?.isDemoMode?.()
        ? state.workspaceBackend.getAssetBytes(assetId)
        : null
    ),
    onLoad: () => canvasEngine.requestRender(),
  });
  state.imageCache = imageCache;
  canvasEngine.setImageProvider((assetId) => imageCache.getImageEntry(assetId));

  const imageCropOverlayEl = document.querySelector('[data-image-crop-overlay]');
  const imageCropApi = createImageCropOverlay({
    overlayEl: imageCropOverlayEl,
    state,
    bus,
    canvasEngine,
    selectionEngine,
    imageCache,
    assetBaseUrl,
    onStateChange: () => {
      syncAllOverlays();
    },
  });
  state.imageCropApi = imageCropApi;

  let zoomApi = null;
  let hasInitialFit = false;
  let gesture = null;
  const drawingSession = createDrawingSession();
  const penSession = createPenDraftSession();
  state.penDraftSession = penSession;

  const vectorOverlay = createVectorOverlay({
    svgEl: vectorOverlayEl,
    state,
    canvasEngine,
    selectionEngine,
    getPenOverlayState: () => {
      const ov = penSession.getOverlayState();
      const cam = canvasEngine.getCamera();
      return {
        ...ov,
        snapClose: Boolean(ov.hoverPoint && penSession.isNearFirstAnchor(ov.hoverPoint, cam.zoom)),
      };
    },
  });
  state.vectorOverlay = vectorOverlay;

  let penDraftPageId = null;
  let isFinalizingPenDraft = false;

  function releaseActivePenDragGesture() {
    if (gesture && gesture.kind === 'pen-drag') {
      const current = gesture;
      gesture = null;
      releaseCapture(current.pointerId, current.captureTarget);
      clearActiveGestureCursor();
      penSession.endAnchorDrag();
    }
  }

  function syncPenDraftCanvas() {
    const cam = canvasEngine.getCamera();
    canvasEngine.setDraftNode(penSession.buildDraftNode({ zoom: cam.zoom }));
    vectorOverlay.sync();
  }

  function commitPenDraft({ switchToMove = true, pageId = null } = {}) {
    if (isFinalizingPenDraft) return null;
    releaseActivePenDragGesture();
    const targetPageId = pageId || penDraftPageId || getActivePage(state)?.id || null;
    penDraftPageId = null;
    if (!targetPageId || !penSession.isActive()) {
      penSession.reset();
      canvasEngine.setDraftNode(null);
      vectorOverlay.sync();
      return null;
    }
    let created = null;
    isFinalizingPenDraft = true;
    try {
      created = penSession.commit({
        documentEngine: state.engine,
        pageId: targetPageId,
        historyManager: state.historyManager,
        selectionEngine,
      });
    } finally {
      isFinalizingPenDraft = false;
    }
    canvasEngine.setDraftNode(null);
    if (created) {
      bus.emit('layer:structure-changed', { action: 'create', id: created.id, node: created });
      if (switchToMove) {
        bus.emit('tool:select', { tool: 'move' });
      }
      overlay.sync();
    } else {
      canvasEngine.requestRender();
    }
    vectorOverlay.sync();
    return created;
  }

  function cancelPenDraft() {
    releaseActivePenDragGesture();
    penDraftPageId = null;
    const had = penSession.cancel();
    canvasEngine.setDraftNode(null);
    vectorOverlay.sync();
    canvasEngine.requestRender();
    return had;
  }

  function enterVectorEditMode(nodeId) {
    const node = nodeId ? state.engine.getNode(nodeId) : null;
    if (!node || node.type !== 'VECTOR' || !node.vectorPath) return false;
    if (isEffectivelyLocked(state.engine, nodeId)) {
      bus.emit('toast:show', { message: 'Layer is locked' });
      return false;
    }
    selectionEngine.select(nodeId);
    state.editingVectorNodeId = nodeId;
    state.selectedAnchor = null;
    if (selectionBox) selectionBox.hidden = true;
    vectorOverlay.sync();
    bus.emit('vector:edit-changed', { nodeId, selectedAnchor: null });
    return true;
  }

  function exitVectorEditMode() {
    if (!state.editingVectorNodeId) return false;
    state.editingVectorNodeId = null;
    state.selectedAnchor = null;
    overlay.sync();
    vectorOverlay.sync();
    bus.emit('vector:edit-changed', { nodeId: null, selectedAnchor: null });
    return true;
  }

  function deleteSelectedVectorAnchor() {
    if (!state.editingVectorNodeId || !state.selectedAnchor) return false;
    const node = state.engine.getNode(state.editingVectorNodeId);
    if (!node || node.type !== 'VECTOR' || !node.vectorPath) return false;
    const { contourIndex, segmentIndex } = state.selectedAnchor;
    const nextPath = deleteVectorAnchor(node.vectorPath, contourIndex, segmentIndex);
    if (!nextPath) {
      bus.emit('toast:show', { message: 'Cannot delete anchor point (minimum points reached)' });
      return false;
    }
    commitVectorPathEdit({
      documentEngine: state.engine,
      nodeId: node.id,
      nextVectorPath: nextPath,
      historyManager: state.historyManager,
      selectionEngine,
      description: 'Delete anchor point',
    });
    state.selectedAnchor = null;
    canvasEngine.requestRender();
    vectorOverlay.sync();
    bus.emit('vector:edit-changed', { nodeId: node.id, selectedAnchor: null });
    return true;
  }

  state.penDraftApi = {
    commit: commitPenDraft,
    cancel: cancelPenDraft,
    isActive: () => penSession.isActive(),
    hasValidGeometry: () => penSession.hasValidGeometry(),
  };
  state.vectorEditApi = {
    enter: enterVectorEditMode,
    exit: exitVectorEditMode,
    isEditing: () => Boolean(state.editingVectorNodeId),
    deleteSelectedAnchor: deleteSelectedVectorAnchor,
  };

  function toViewportPoint(event) {
    const rect = canvasEl.getBoundingClientRect();
    return {
      x: event.clientX - rect.left,
      y: event.clientY - rect.top,
    };
  }

  function toDocPoint(event) {
    return canvasEngine.viewportToDocument(toViewportPoint(event));
  }

  function updateTrackedCanvasCursor(event) {
    if (!event || !Number.isFinite(event.clientX) || !Number.isFinite(event.clientY)) return null;
    const docPt = toDocPoint(event);
    if (docPt && Number.isFinite(docPt.x) && Number.isFinite(docPt.y)) {
      state.lastCanvasCursorDocPoint = { x: docPt.x, y: docPt.y };
      return state.lastCanvasCursorDocPoint;
    }
    return null;
  }

  state.getViewportCenterDocPoint = () => {
    const vp = canvasEngine.getViewport();
    return canvasEngine.viewportToDocument({
      x: (vp.width || 0) / 2,
      y: (vp.height || 0) / 2,
    });
  };

  function syncCameraToState() {
    const cam = canvasEngine.getCamera();
    state.zoom = cam.zoom;
    state.panX = cam.x;
    state.panY = cam.y;
    zoomApi?.updateZoomReadouts();
  }

  function syncRulers() {
    if (rulerCorner) rulerCorner.hidden = !state.rulersVisible;
    if (rulerH) rulerH.hidden = !state.rulersVisible;
    if (rulerV) rulerV.hidden = !state.rulersVisible;
    if (!state.rulersVisible) return;

    const cam = canvasEngine.getCamera();
    const vp = canvasEngine.getViewport();
    const cornerSize = rulerCorner?.offsetWidth || 18;
    renderRulerTicks(rulerH, 'horizontal', cam, vp, cornerSize);
    renderRulerTicks(rulerV, 'vertical', cam, vp, cornerSize);
  }

  function syncAllOverlays() {
    syncCameraToState();
    overlay.sync();
    if ((state.editingVectorNodeId || imageCropApi.isActive()) && selectionBox) {
      selectionBox.hidden = true;
    }
    if (imageCropApi.isActive() && selectionLabelsLayer) {
      selectionLabelsLayer.hidden = true;
    }
    vectorOverlay.sync();
    imageCropApi.sync();
    const activeGuides = selectionEngine.getActiveGuides?.() || [];
    if (activeGuides.length > 0 && selectionEngine.isTransforming?.()) {
      smartGuidesOverlay.sync(activeGuides);
    } else {
      smartGuidesOverlay.clear();
    }
    syncRulers();
  }

  function measureAndResize() {
    const rect = viewportEl.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;

    const dpr = Math.min(2, Math.max(1, window.devicePixelRatio || 1));
    canvasEngine.setViewportSize(rect.width, rect.height, dpr);

    if (!hasInitialFit) {
      hasInitialFit = true;
      canvasEngine.fitActivePage({ padding: 72, maxZoom: 1 });
    }
    syncAllOverlays();
  }

  function acquireCapture(pointerId, target) {
    if (target && typeof target.setPointerCapture === 'function') {
      try {
        target.setPointerCapture(pointerId);
      } catch {
        // Fallback smoothly if pointer capture unavailable
      }
    }
  }

  function releaseCapture(pointerId, target) {
    if (target && typeof target.releasePointerCapture === 'function') {
      try {
        if (target.hasPointerCapture?.(pointerId)) {
          target.releasePointerCapture(pointerId);
        }
      } catch {
        // Ignore if pointer capture already released by browser
      }
    }
  }

  function setActiveGestureCursor(cursor) {
    if (!cursor) {
      clearActiveGestureCursor();
      return;
    }
    viewportEl.classList.add('is-dragging-cursor');
    viewportEl.style.setProperty('--hf-fig-active-cursor', cursor);
    viewportEl.style.cursor = cursor;
    if (document.body) {
      document.body.style.cursor = cursor;
    }
  }

  function clearActiveGestureCursor() {
    viewportEl.classList.remove('is-dragging-cursor');
    viewportEl.style.removeProperty('--hf-fig-active-cursor');
    viewportEl.style.cursor = '';
    if (document.body) {
      document.body.style.cursor = '';
    }
  }

  function onPointerDown(event) {
    if (event.button !== 0 || event.ctrlKey || state.activeTool === 'hand' || state.isSpacePanning) return;

    const targetEl = event.target instanceof Element ? event.target : null;
    if (!targetEl) return;

    if (targetEl.closest('[data-text-editor-overlay]') || targetEl.closest('[data-image-crop-overlay]')) {
      return;
    }

    if (imageCropApi.isActive()) {
      imageCropApi.apply();
    }

    if (textEditor.isEditing()) {
      textEditor.commitEdit();
    }

    const gradHandleEl = targetEl.closest('[data-grad-handle]');
    const vecHandleEl = targetEl.closest('[data-vec-handle]');
    const vecAnchorEl = targetEl.closest('[data-vec-anchor]');
    const endpointHandleEl = targetEl.closest('[data-endpoint-handle]');
    const rotateHandleEl = targetEl.closest('[data-rotate-handle]');
    const resizeHandleEl = targetEl.closest('[data-resize-handle]');
    const isCanvasBackground = targetEl === canvasEl || targetEl === viewportEl;
    const isCanvasReadOnly = Boolean(state.isReadOnly || state.activeBottomMode === 'dev');
    if (isCanvasReadOnly) {
      if (!isCanvasBackground) return;
    } else if (!gradHandleEl && !vecHandleEl && !vecAnchorEl && !endpointHandleEl && !rotateHandleEl && !resizeHandleEl && !isCanvasBackground) {
      return;
    }

    // Ensure no stale gesture survives when a fresh primary pointerdown begins.
    if (gesture) {
      finishGesture(null, true);
    }

    event.preventDefault();
    const startClient = { x: event.clientX, y: event.clientY };
    const startDoc = updateTrackedCanvasCursor(event) || toDocPoint(event);
    const captureTarget = targetEl;

    if (isCanvasReadOnly) {
      const hitNode = canvasEngine.hitTestDocumentPoint(startDoc);
      if (hitNode) {
        if (isEffectivelyLocked(state.engine, hitNode.id)) {
          bus.emit('toast:show', { message: 'Layer is locked' });
          return;
        }
        const wasAlreadySelected = selectionEngine.isSelected(hitNode.id);
        if (event.shiftKey) {
          selectionEngine.toggle(hitNode.id);
          return;
        }
        const isMulti = selectionEngine.getCount() > 1;
        if (!wasAlreadySelected) {
          selectionEngine.select(hitNode.id);
        }
        gesture = {
          kind: 'pending-move',
          pointerId: event.pointerId,
          captureTarget,
          startClient,
          startDoc,
          hitNodeId: hitNode.id,
          collapseMultiOnClick: wasAlreadySelected && isMulti,
          hasStarted: false,
        };
        acquireCapture(event.pointerId, captureTarget);
        return;
      }
      gesture = {
        kind: 'pending-marquee',
        pointerId: event.pointerId,
        captureTarget,
        startClient,
        startDoc,
        shiftKey: Boolean(event.shiftKey),
        hasStarted: false,
      };
      acquireCapture(event.pointerId, captureTarget);
      return;
    }

    if (gradHandleEl) {
      const gradNodeId = gradHandleEl.dataset.gradNode;
      const handleKey = gradHandleEl.dataset.gradHandle;
      const node = gradNodeId ? state.engine.getNode(gradNodeId) : null;
      if (node && !isEffectivelyLocked(state.engine, node.id)) {
        const beforeSnap = captureNodePatchSnapshots(state.engine, [node.id], ['fills']);
        gesture = {
          kind: 'gradient-handle',
          nodeId: node.id,
          handleKey,
          pointerId: event.pointerId,
          captureTarget,
          startClient,
          startDoc,
          beforeSnap,
          hasChanged: false,
        };
        acquireCapture(event.pointerId, captureTarget);
      }
      return;
    }

    if (state.editingVectorNodeId && (vecHandleEl || vecAnchorEl)) {
      const node = state.engine.getNode(state.editingVectorNodeId);
      if (!node || node.type !== 'VECTOR' || !node.vectorPath) {
        exitVectorEditMode();
        return;
      }
      const contourIndex = Number(vecHandleEl?.dataset.vecContour ?? vecAnchorEl?.dataset.vecContour);
      const segmentIndex = Number(vecHandleEl?.dataset.vecSegment ?? vecAnchorEl?.dataset.vecSegment);
      const handleKey = vecHandleEl?.dataset.vecHandle || null;
      if (!Number.isInteger(contourIndex) || !Number.isInteger(segmentIndex)) return;

      state.selectedAnchor = { contourIndex, segmentIndex };
      vectorOverlay.sync();
      bus.emit('vector:edit-changed', { nodeId: node.id, selectedAnchor: state.selectedAnchor });

      gesture = {
        kind: handleKey ? 'vector-handle' : 'vector-anchor',
        nodeId: node.id,
        contourIndex,
        segmentIndex,
        handleKey,
        pointerId: event.pointerId,
        captureTarget,
        startClient,
        startDoc,
        originalNode: structuredClone({ position: node.position, size: node.size, vectorPath: node.vectorPath }),
        liveVectorPath: cloneVectorPath(node.vectorPath),
        hasChanged: false,
      };
      acquireCapture(event.pointerId, captureTarget);
      return;
    }

    if (state.activeTool === 'pen') {
      const activePage = getActivePage(state);
      if (!activePage) return;
      const cam = canvasEngine.getCamera();
      const res = penSession.startAnchor(startDoc, { zoom: cam.zoom });
      if (res.action === 'close') {
        commitPenDraft();
        return;
      }
      if (res.action === 'add-anchor') {
        if (!penDraftPageId) {
          penDraftPageId = activePage.id;
        }
        gesture = {
          kind: 'pen-drag',
          pointerId: event.pointerId,
          captureTarget,
          startClient,
          startDoc,
        };
        syncPenDraftCanvas();
        acquireCapture(event.pointerId, captureTarget);
      }
      return;
    }

    if (state.editingVectorNodeId && isCanvasBackground) {
      exitVectorEditMode();
    }

    if (state.activeTool === 'text') {
      const activePage = getActivePage(state);
      if (!activePage) return;
      gesture = {
        kind: 'text-create',
        pageId: activePage.id,
        pointerId: event.pointerId,
        captureTarget,
        startClient,
        startDoc,
        hasDragged: false,
        priorSelectedIds: selectionEngine.getSelectedNodeIds(),
      };
      acquireCapture(event.pointerId, captureTarget);
      return;
    }

    if (isDrawingTool(state.activeTool)) {
      const activePage = getActivePage(state);
      if (!activePage) return;
      if (drawingSession.begin(state.activeTool, startDoc)) {
        gesture = {
          kind: 'draw',
          toolId: state.activeTool,
          pageId: activePage.id,
          pointerId: event.pointerId,
          captureTarget,
          startClient,
          startDoc,
          priorSelectedIds: selectionEngine.getSelectedNodeIds(),
        };
        canvasEngine.setDraftNode(drawingSession.getDraftNode());
        acquireCapture(event.pointerId, captureTarget);
      }
      return;
    }

    if (endpointHandleEl && selectionEngine.getCount() === 1) {
      const primaryId = selectionEngine.getPrimarySelectedNodeId();
      if (primaryId && isEffectivelyLocked(state.engine, primaryId)) {
        bus.emit('toast:show', { message: 'Layer is locked' });
        return;
      }
      const endpointKey = endpointHandleEl.dataset.endpointHandle;
      if (endpointKey && selectionEngine.startEndpointEdit(endpointKey, startDoc)) {
        gesture = {
          kind: 'endpoint',
          endpointKey,
          pointerId: event.pointerId,
          captureTarget,
          startClient,
          startDoc,
        };
        setActiveGestureCursor(getCustomHandleCursor(`endpoint-${endpointKey}`).cssValue);
        acquireCapture(event.pointerId, captureTarget);
      }
      return;
    }

    if (rotateHandleEl && selectionEngine.getCount() > 0) {
      const bounds = selectionEngine.getSelectionBounds();
      const rotationDeg = bounds?.obb?.rotation ?? 0;
      if (selectionEngine.startRotate(startDoc)) {
        gesture = {
          kind: 'rotate',
          rotationDeg,
          pointerId: event.pointerId,
          captureTarget,
          startClient,
          startDoc,
        };
        setActiveGestureCursor(getCustomRotateCursor(rotationDeg, { active: true }).cssValue);
        acquireCapture(event.pointerId, captureTarget);
      }
      return;
    }

    if (resizeHandleEl && selectionEngine.getCount() > 0) {
      const handle = resizeHandleEl.dataset.resizeHandle;
      const bounds = selectionEngine.getSelectionBounds();
      const rotationDeg = bounds?.obb?.rotation ?? 0;
      const snapOpts = getSnapViewportOptions(event);
      if (handle && selectionEngine.startResize(handle, startDoc, { lockAspectRatio: Boolean(state.aspectRatioLocked), ...snapOpts })) {
        gesture = {
          kind: 'resize',
          handle,
          rotationDeg,
          pointerId: event.pointerId,
          captureTarget,
          startClient,
          startDoc,
        };
        setActiveGestureCursor(getCustomResizeCursor(handle, rotationDeg, { active: true }).cssValue);
        acquireCapture(event.pointerId, captureTarget);
      }
      return;
    }

    // Canvas pointerdown: hit-test respecting DEC-010 revised (index 0 visually in front).
    const hitNode = canvasEngine.hitTestDocumentPoint(startDoc);
    if (hitNode) {
      if (isEffectivelyLocked(state.engine, hitNode.id)) {
        bus.emit('toast:show', { message: 'Layer is locked' });
        return;
      }

      const wasAlreadySelected = selectionEngine.isSelected(hitNode.id);
      if (event.shiftKey) {
        selectionEngine.toggle(hitNode.id);
        // Only allow drag-to-move if Shift+Click added/kept the node selected.
        if (!selectionEngine.isSelected(hitNode.id)) {
          return;
        }
        gesture = {
          kind: 'pending-move',
          pointerId: event.pointerId,
          captureTarget,
          startClient,
          startDoc,
          hitNodeId: hitNode.id,
          collapseMultiOnClick: false,
          hasStarted: false,
        };
        acquireCapture(event.pointerId, captureTarget);
      } else {
        const isMulti = selectionEngine.getCount() > 1;
        if (!wasAlreadySelected) {
          selectionEngine.select(hitNode.id);
        }
        gesture = {
          kind: 'pending-move',
          pointerId: event.pointerId,
          captureTarget,
          startClient,
          startDoc,
          hitNodeId: hitNode.id,
          // Do not collapse multi-selection on pointerdown so dragging moves the whole group.
          collapseMultiOnClick: wasAlreadySelected && isMulti,
          hasStarted: false,
        };
        acquireCapture(event.pointerId, captureTarget);
      }
      return;
    }

    // Empty canvas pointerdown: start marquee only after drag threshold; click clears unless Shift held.
    gesture = {
      kind: 'pending-marquee',
      pointerId: event.pointerId,
      captureTarget,
      startClient,
      startDoc,
      shiftKey: Boolean(event.shiftKey),
      hasStarted: false,
    };
    acquireCapture(event.pointerId, captureTarget);
  }

  let moveRafId = null;
  let pendingMoveEvent = null;

  function cancelPendingMove() {
    if (moveRafId !== null && typeof window?.cancelAnimationFrame === 'function') {
      window.cancelAnimationFrame(moveRafId);
    }
    moveRafId = null;
    pendingMoveEvent = null;
  }

  function applyPointerMove(event) {
    if (!gesture) {
      if (state.activeTool === 'pen' && penSession.isActive()) {
        penSession.setHoverPoint(toDocPoint(event));
        syncPenDraftCanvas();
      }
      return;
    }
    if (event.pointerId !== gesture.pointerId) return;
    const currentDoc = toDocPoint(event);
    const dist = Math.hypot(
      event.clientX - gesture.startClient.x,
      event.clientY - gesture.startClient.y,
    );

    if (gesture.kind === 'pen-drag') {
      penSession.dragHandle(currentDoc);
      syncPenDraftCanvas();
      return;
    }

    if (gesture.kind === 'vector-anchor' || gesture.kind === 'vector-handle') {
      const node = state.engine.getNode(gesture.nodeId);
      if (!node) return;
      const localPt = docToNodeLocalPoint(
        { position: gesture.originalNode.position, size: gesture.originalNode.size, rotation: node.rotation || 0 },
        currentDoc,
      );
      if (gesture.kind === 'vector-anchor') {
        const res = moveVectorAnchor(gesture.originalNode.vectorPath, gesture.contourIndex, gesture.segmentIndex, localPt);
        if (res) {
          gesture.liveVectorPath = res;
          gesture.hasChanged = true;
          state.engine.updateNode(node.id, { vectorPath: res });
          canvasEngine.requestRender();
          vectorOverlay.sync();
        }
      } else {
        const res = moveVectorHandle(
          gesture.originalNode.vectorPath,
          gesture.contourIndex,
          gesture.segmentIndex,
          gesture.handleKey,
          localPt,
          { breakMirror: Boolean(event.altKey) },
        );
        if (res) {
          gesture.liveVectorPath = res;
          gesture.hasChanged = true;
          state.engine.updateNode(node.id, { vectorPath: res });
          canvasEngine.requestRender();
          vectorOverlay.sync();
        }
      }
      return;
    }

    if (gesture.kind === 'gradient-handle') {
      const node = state.engine.getNode(gesture.nodeId);
      if (!node || !Array.isArray(node.fills) || !node.fills[0]) return;
      const size = node.size || { width: 1, height: 1 };
      const localPt = docToNodeLocalPoint(node, currentDoc);
      const nx = Math.max(-0.5, Math.min(1.5, localPt.x / Math.max(1, size.width)));
      const ny = Math.max(-0.5, Math.min(1.5, localPt.y / Math.max(1, size.height)));
      const fill = node.fills[0];
      const nextFill = { ...fill };
      if (gesture.handleKey === 'start') {
        nextFill.start = { x: Math.round(nx * 1000) / 1000, y: Math.round(ny * 1000) / 1000 };
      } else if (gesture.handleKey === 'end') {
        nextFill.end = { x: Math.round(nx * 1000) / 1000, y: Math.round(ny * 1000) / 1000 };
      } else if (gesture.handleKey === 'center') {
        nextFill.center = { x: Math.round(nx * 1000) / 1000, y: Math.round(ny * 1000) / 1000 };
      } else if (gesture.handleKey === 'radius') {
        const center = fill.center || { x: 0.5, y: 0.5 };
        const baseDim = Math.max(1, Math.max(size.width, size.height));
        const dx = localPt.x - center.x * size.width;
        const dy = localPt.y - center.y * size.height;
        nextFill.radius = Math.max(0.05, Math.min(2, Math.round((Math.hypot(dx, dy) / baseDim) * 1000) / 1000));
      }
      gesture.hasChanged = true;
      state.engine.updateNode(node.id, { fills: [nextFill, ...node.fills.slice(1)] });
      canvasEngine.requestRender();
      vectorOverlay.sync();
      bus.emit('node:preview-updated', { id: node.id, node: state.engine.getNode(node.id) });
      return;
    }

    if (gesture.kind === 'text-create') {
      if (!gesture.hasDragged && dist >= TEXT_DRAG_THRESHOLD_PX) {
        gesture.hasDragged = true;
      }
      if (gesture.hasDragged) {
        const geom = computeDrawnGeometry('rectangle', gesture.startDoc, currentDoc, {
          shiftKey: false,
          altKey: Boolean(event.altKey),
        });
        if (geom) {
          canvasEngine.setDraftNode({
            id: '__hf-fig-text-draft__',
            type: 'TEXT',
            position: geom.position,
            size: {
              width: Math.max(8, geom.size.width),
              height: Math.max(24, geom.size.height),
            },
          });
        }
      }
      return;
    }

    if (gesture.kind === 'draw') {
      drawingSession.update(currentDoc, {
        shiftKey: Boolean(event.shiftKey),
        altKey: Boolean(event.altKey),
      });
      canvasEngine.setDraftNode(drawingSession.getDraftNode());
      return;
    }

    if (gesture.kind === 'endpoint') {
      selectionEngine.updateEndpointEdit(currentDoc, {
        shiftKey: Boolean(event.shiftKey),
      });
      canvasEngine.requestRender();
      return;
    }

    if (gesture.kind === 'rotate') {
      selectionEngine.updateRotate(currentDoc, { snap: Boolean(event.shiftKey) });
      const liveRotation = selectionEngine.getSelectionBounds()?.obb?.rotation ?? gesture.rotationDeg ?? 0;
      setActiveGestureCursor(getCustomRotateCursor(liveRotation, { active: true }).cssValue);
      canvasEngine.requestRender();
      return;
    }

    if (gesture.kind === 'resize') {
      selectionEngine.updateResize(currentDoc, {
        lockAspectRatio: Boolean(state.aspectRatioLocked),
        ...getSnapViewportOptions(event),
      });
      canvasEngine.requestRender();
      return;
    }

    if (gesture.kind === 'pending-move') {
      if (state.isReadOnly || state.activeBottomMode === 'dev') return;
      if (!gesture.hasStarted && dist >= DRAG_THRESHOLD_PX) {
        if (selectionEngine.startMove(gesture.startDoc, getSnapViewportOptions(event))) {
          gesture.hasStarted = true;
          gesture.collapseMultiOnClick = false;
        }
      }
      if (gesture.hasStarted) {
        selectionEngine.updateMove(currentDoc, getSnapViewportOptions(event));
        canvasEngine.requestRender();
      }
      return;
    }

    if (gesture.kind === 'pending-marquee') {
      if (!gesture.hasStarted && dist >= DRAG_THRESHOLD_PX) {
        selectionEngine.startMarquee(gesture.startDoc, { additive: gesture.shiftKey });
        gesture.hasStarted = true;
      }
      if (gesture.hasStarted) {
        selectionEngine.updateMarquee(currentDoc);
      }
    }
  }

  function flushPendingMove() {
    if (moveRafId !== null && typeof window?.cancelAnimationFrame === 'function') {
      window.cancelAnimationFrame(moveRafId);
    }
    moveRafId = null;
    const evt = pendingMoveEvent;
    pendingMoveEvent = null;
    if (evt) {
      applyPointerMove(evt);
    }
  }

  function onViewportPointerMove(event) {
    updateTrackedCanvasCursor(event);
  }

  function onViewportPointerLeave() {
    state.lastCanvasCursorDocPoint = null;
  }

  function isFileDragEvent(event) {
    const dt = event?.dataTransfer;
    if (!dt) return false;
    if (dt.types && typeof dt.types.includes === 'function' && dt.types.includes('Files')) {
      return true;
    }
    if (dt.types && typeof dt.types.contains === 'function' && dt.types.contains('Files')) {
      return true;
    }
    return Boolean(dt.files && dt.files.length > 0);
  }

  let dragDepth = 0;

  function onCanvasDragEnter(event) {
    if (state.isReadOnly || state.activeBottomMode === 'dev' || !isFileDragEvent(event)) return;
    event.preventDefault();
    dragDepth += 1;
    viewportEl.classList.add('is-file-drop-target');
    updateTrackedCanvasCursor(event);
  }

  function onCanvasDragOver(event) {
    if (state.isReadOnly || state.activeBottomMode === 'dev' || !isFileDragEvent(event)) return;
    event.preventDefault();
    if (event.dataTransfer) {
      event.dataTransfer.dropEffect = 'copy';
    }
    viewportEl.classList.add('is-file-drop-target');
    updateTrackedCanvasCursor(event);
  }

  function onCanvasDragLeave(event) {
    if (!isFileDragEvent(event)) return;
    dragDepth = Math.max(0, dragDepth - 1);
    if (dragDepth === 0) {
      viewportEl.classList.remove('is-file-drop-target');
    }
  }

  function onCanvasDrop(event) {
    if (!isFileDragEvent(event)) return;
    dragDepth = 0;
    viewportEl.classList.remove('is-file-drop-target');
    if (state.isReadOnly || state.activeBottomMode === 'dev') return;
    event.preventDefault();
    event.stopPropagation();
    const dropDoc = updateTrackedCanvasCursor(event) || toDocPoint(event);
    const files = Array.from(event.dataTransfer?.files || []);
    if (files.length === 0) return;
    bus.emit('image:import-files', {
      files,
      targetPosition: dropDoc,
      allowGif: true,
      source: 'drop',
    });
  }

  function onPointerMove(event) {
    if (!gesture) {
      if (state.activeTool !== 'pen' || !penSession.isActive()) return;
    } else if (event.pointerId !== gesture.pointerId) {
      return;
    }
    pendingMoveEvent = {
      pointerId: event.pointerId,
      clientX: event.clientX,
      clientY: event.clientY,
      shiftKey: Boolean(event.shiftKey),
      altKey: Boolean(event.altKey),
    };
    if (typeof window?.requestAnimationFrame === 'function') {
      if (moveRafId === null) {
        moveRafId = window.requestAnimationFrame(() => {
          moveRafId = null;
          const evt = pendingMoveEvent;
          pendingMoveEvent = null;
          if (evt) applyPointerMove(evt);
        });
      }
      return;
    }
    const evt = pendingMoveEvent;
    pendingMoveEvent = null;
    applyPointerMove(evt);
  }

  function finishGesture(event, cancelled = false) {
    if (!gesture || (event && event.pointerId !== gesture.pointerId)) return;
    if (cancelled) {
      cancelPendingMove();
    } else {
      flushPendingMove();
    }
    if (!gesture) return;
    const current = gesture;
    gesture = null;
    releaseCapture(current.pointerId, current.captureTarget);
    clearActiveGestureCursor();

    if (cancelled) {
      if (current.kind === 'pen-drag') {
        penSession.endAnchorDrag();
        syncPenDraftCanvas();
        return;
      }
      if (current.kind === 'vector-anchor' || current.kind === 'vector-handle') {
        state.engine.updateNode(current.nodeId, current.originalNode);
        canvasEngine.requestRender();
        vectorOverlay.sync();
        return;
      }
      if (current.kind === 'gradient-handle') {
        const origFills = current.beforeSnap?.[current.nodeId]?.fills;
        if (origFills) {
          state.engine.updateNode(current.nodeId, { fills: origFills });
        }
        canvasEngine.requestRender();
        vectorOverlay.sync();
        return;
      }
      if (current.kind === 'text-create') {
        canvasEngine.setDraftNode(null);
      }
      if (current.kind === 'draw') {
        drawingSession.cancel();
        canvasEngine.setDraftNode(null);
      }
      selectionEngine.cancelTransform();
      smartGuidesOverlay.clear();
      canvasEngine.requestRender();
      overlay.sync();
      vectorOverlay.sync();
      return;
    }

    const endDoc = event ? toDocPoint(event) : current.startDoc;

    if (current.kind === 'pen-drag') {
      penSession.endAnchorDrag();
      syncPenDraftCanvas();
      return;
    }

    if (current.kind === 'vector-anchor' || current.kind === 'vector-handle') {
      if (current.hasChanged) {
        // Restore original momentarily so commitVectorPathEdit captures exact before-snapshot for Undo/Redo.
        state.engine.updateNode(current.nodeId, current.originalNode);
        commitVectorPathEdit({
          documentEngine: state.engine,
          nodeId: current.nodeId,
          nextVectorPath: current.liveVectorPath,
          historyManager: state.historyManager,
          selectionEngine,
          description: current.kind === 'vector-anchor' ? 'Move anchor point' : 'Adjust Bézier handle',
        });
      }
      canvasEngine.requestRender();
      overlay.sync();
      if (state.editingVectorNodeId && selectionBox) selectionBox.hidden = true;
      vectorOverlay.sync();
      bus.emit('vector:edit-changed', { nodeId: current.nodeId, selectedAnchor: state.selectedAnchor });
      return;
    }

    if (current.kind === 'gradient-handle') {
      if (current.hasChanged && current.beforeSnap) {
        const afterSnap = captureNodePatchSnapshots(state.engine, [current.nodeId], ['fills']);
        const sel = selectionEngine.getSelectedNodeIds();
        recordNodePatchIfChanged({
          historyManager: state.historyManager,
          documentEngine: state.engine,
          type: HISTORY_COMMAND_TYPES.UPDATE_PROPERTY,
          description: 'Adjust gradient handle',
          before: current.beforeSnap,
          after: afterSnap,
          selectionBefore: sel,
          selectionAfter: sel,
        });
        bus.emit('layer:updated', { id: current.nodeId, node: state.engine.getNode(current.nodeId), field: 'fills' });
      }
      vectorOverlay.sync();
      return;
    }

    if (current.kind === 'text-create') {
      canvasEngine.setDraftNode(null);
      let created = null;
      if (current.hasDragged) {
        const geom = computeDrawnGeometry('rectangle', current.startDoc, endDoc, {
          shiftKey: false,
          altKey: Boolean(event?.altKey),
        });
        if (geom && geom.size.width >= 12) {
          created = createDragTextNode(
            state.engine,
            current.pageId,
            {
              x: geom.position.x,
              y: geom.position.y,
              width: geom.size.width,
              height: Math.max(24, geom.size.height),
            },
            { index: 0, measurer: textMeasurer },
          );
        }
      }
      if (!created) {
        created = createClickTextNode(
          state.engine,
          current.pageId,
          current.startDoc,
          { index: 0, measurer: textMeasurer },
        );
      }
      if (created) {
        selectionEngine.select(created.id);
        bus.emit('layer:structure-changed', { action: 'create', id: created.id, node: created });
        bus.emit('tool:select', { tool: 'move' });
        textEditor.startEditing(created.id, {
          mode: 'create',
          selectAllOnStart: true,
          priorSelectedIds: current.priorSelectedIds,
        });
      }
      return;
    }

    if (current.kind === 'draw') {
      const name = getNextDrawnLayerName(state.engine, current.pageId, current.toolId);
      const result = drawingSession.commit(
        endDoc,
        {
          shiftKey: Boolean(event?.shiftKey),
          altKey: Boolean(event?.altKey),
        },
        { name, index: 0 },
      );
      canvasEngine.setDraftNode(null);
      if (result.committed && result.input) {
        const created = state.engine.createNode(current.pageId, result.input);
        selectionEngine.select(created.id);
        recordCreateNode({
          historyManager: state.historyManager,
          documentEngine: state.engine,
          nodeId: created.id,
          description: `Create ${created.name}`,
          selectionBefore: current.priorSelectedIds,
          selectionAfter: [created.id],
        });
        bus.emit('layer:structure-changed', { action: 'create', id: created.id, node: created });
        bus.emit('tool:select', { tool: 'move' });
      } else {
        canvasEngine.requestRender();
      }
      return;
    }

    if (current.kind === 'endpoint') {
      selectionEngine.endEndpointEdit(endDoc, {
        shiftKey: Boolean(event?.shiftKey),
      });
      canvasEngine.requestRender();
      return;
    }

    if (current.kind === 'rotate') {
      selectionEngine.endRotate(endDoc, { snap: Boolean(event?.shiftKey) });
      canvasEngine.requestRender();
      return;
    }

    if (current.kind === 'resize') {
      selectionEngine.endResize(endDoc, {
        lockAspectRatio: Boolean(state.aspectRatioLocked),
        ...getSnapViewportOptions(event),
      });
      smartGuidesOverlay.clear();
      canvasEngine.requestRender();
      return;
    }

    if (current.kind === 'pending-move') {
      if (current.hasStarted) {
        selectionEngine.endMove(endDoc, getSnapViewportOptions(event));
        smartGuidesOverlay.clear();
        canvasEngine.requestRender();
      } else if (current.collapseMultiOnClick) {
        selectionEngine.select(current.hitNodeId);
      }
      return;
    }

    if (current.kind === 'pending-marquee') {
      if (current.hasStarted) {
        selectionEngine.endMarquee();
      } else if (!current.shiftKey) {
        selectionEngine.clear();
      }
    }
  }

  const onPointerUp = (event) => finishGesture(event, false);
  const onPointerCancel = (event) => finishGesture(event, true);
  const onLostPointerCapture = (event) => {
    if (gesture && event.pointerId === gesture.pointerId) {
      finishGesture(event, true);
    }
  };
  const onWindowBlur = () => {
    if (gesture) {
      finishGesture(null, true);
    }
  };

  function onDoubleClick(event) {
    if (state.isReadOnly || state.activeBottomMode === 'dev') return;
    if (state.activeTool === 'hand' || state.isSpacePanning) return;
    if (state.activeTool === 'pen') {
      if (penSession.isActive() && penSession.getSegmentCount() >= 2) {
        event.preventDefault();
        commitPenDraft();
      }
      return;
    }

    const targetEl = event.target instanceof Element ? event.target : null;
    if (!targetEl || targetEl.closest('[data-text-editor-overlay]')) return;
    if (targetEl !== canvasEl && targetEl !== viewportEl) return;

    const docPoint = toDocPoint(event);

    // Double-clicking a vector contour edge inserts a new anchor point via De Casteljau split.
    if (state.editingVectorNodeId) {
      const node = state.engine.getNode(state.editingVectorNodeId);
      if (node && node.type === 'VECTOR' && node.vectorPath) {
        const localPt = docToNodeLocalPoint(node, docPoint);
        const tol = 8 / Math.max(0.2, canvasEngine.getCamera().zoom);
        let best = null;
        for (let ci = 0; ci < node.vectorPath.contours.length; ci += 1) {
          const contour = node.vectorPath.contours[ci];
          const segs = contour.segments || [];
          const edgeCount = contour.closed ? segs.length : segs.length - 1;
          for (let ei = 0; ei < edgeCount; ei += 1) {
            const dist = distancePointToContourEdge(localPt, segs[ei], segs[(ei + 1) % segs.length]);
            if (Number.isFinite(dist) && dist <= tol && (!best || dist < best.distance)) {
              best = { contourIndex: ci, edgeIndex: ei, distance: dist };
            }
          }
        }
        if (best) {
          event.preventDefault();
          const nextPath = insertVectorAnchorOnEdge(node.vectorPath, best.contourIndex, best.edgeIndex, 0.5);
          if (nextPath) {
            commitVectorPathEdit({
              documentEngine: state.engine,
              nodeId: node.id,
              nextVectorPath: nextPath,
              historyManager: state.historyManager,
              selectionEngine,
              description: 'Add anchor point',
            });
            state.selectedAnchor = { contourIndex: best.contourIndex, segmentIndex: best.edgeIndex + 1 };
            canvasEngine.requestRender();
            vectorOverlay.sync();
            bus.emit('vector:edit-changed', { nodeId: node.id, selectedAnchor: state.selectedAnchor });
          }
          return;
        }
      }
    }

    const hitNode = canvasEngine.hitTestDocumentPoint(docPoint);
    if (!hitNode) return;
    if (isEffectivelyLocked(state.engine, hitNode.id)) {
      bus.emit('toast:show', { message: 'Layer is locked' });
      return;
    }

    if (isCroppableImageNode(hitNode)) {
      event.preventDefault();
      selectionEngine.select(hitNode.id);
      imageCropApi.enter(hitNode.id);
      return;
    }

    if (hitNode.type === 'VECTOR') {
      event.preventDefault();
      enterVectorEditMode(hitNode.id);
      return;
    }
    if (hitNode.type !== 'TEXT') return;

    event.preventDefault();
    textEditor.startEditing(hitNode.id, { mode: 'edit', selectAllOnStart: false });
  }

  viewportEl.addEventListener('pointerdown', onPointerDown);
  viewportEl.addEventListener('pointermove', onViewportPointerMove);
  viewportEl.addEventListener('pointerleave', onViewportPointerLeave);
  viewportEl.addEventListener('dragenter', onCanvasDragEnter);
  viewportEl.addEventListener('dragover', onCanvasDragOver);
  viewportEl.addEventListener('dragleave', onCanvasDragLeave);
  viewportEl.addEventListener('drop', onCanvasDrop);
  viewportEl.addEventListener('dblclick', onDoubleClick);
  window.addEventListener('pointermove', onPointerMove);
  window.addEventListener('pointerup', onPointerUp);
  window.addEventListener('pointercancel', onPointerCancel);
  window.addEventListener('lostpointercapture', onLostPointerCapture, { capture: true });
  window.addEventListener('blur', onWindowBlur);

  zoomApi = initZoom({ state, bus, viewportEl, canvasEngine });
  const panApi = initPan({ state, bus, viewportEl, canvasEngine });

  const unsubscribeCamera = canvasEngine.camera.onChange(syncAllOverlays);
  const unsubscribeSelection = selectionEngine.onChange((payload) => {
    if (state.editingVectorNodeId && !selectionEngine.isSelected(state.editingVectorNodeId)) {
      state.editingVectorNodeId = null;
      state.selectedAnchor = null;
      bus.emit('vector:edit-changed', { nodeId: null, selectedAnchor: null });
    }
    canvasEngine.setSelectedNodeIds?.(payload.selectedNodeIds || []);
    overlay.sync();
    if (state.editingVectorNodeId && selectionBox) selectionBox.hidden = true;
    vectorOverlay.sync();
    const guides = payload.guides ?? selectionEngine.getActiveGuides?.() ?? [];
    if (guides.length > 0 && (payload.reason === 'move:update' || payload.reason === 'resize:update')) {
      smartGuidesOverlay.sync(guides);
    } else {
      smartGuidesOverlay.clear();
    }
    if (payload.reason === 'nudge' || payload.reason === 'transform:cancelled') {
      canvasEngine.requestRender();
    }
    bus.emit('selection:changed', payload);
  });

  const resizeObserver = typeof ResizeObserver === 'function'
    ? new ResizeObserver(() => measureAndResize())
    : null;
  if (resizeObserver) {
    resizeObserver.observe(viewportEl);
  }
  window.addEventListener('resize', measureAndResize);

  function navigateViewportToTarget({ pageId, nodeId } = {}) {
    if (!nodeId) return;
    const doc = state.engine.getDocument(state.documentId);
    if (pageId && doc && doc.activePageId !== pageId) {
      if (textEditor.isEditing()) {
        textEditor.commitEdit();
      }
      if (penSession.isActive()) {
        if (penSession.hasValidGeometry()) {
          commitPenDraft({ switchToMove: false, pageId: penDraftPageId });
        } else {
          cancelPenDraft();
        }
      }
      state.engine.setActivePage(state.documentId, pageId);
      bus.emit('page:changed', { pageId });
    }
    const target = state.engine.getNode(nodeId);
    if (!target) return;

    const hidden = isEffectivelyHidden(state.engine, target.id);
    const locked = isEffectivelyLocked(state.engine, target.id);
    if (!hidden && !locked) {
      selectionEngine.select(target.id);
    }

    const vp = canvasEngine.getViewport();
    const cam = canvasEngine.getCamera();
    const zoom = Math.max(0.25, Math.min(2, cam.zoom || 1));
    const cx = Number(target.position?.x ?? 0) + Number(target.size?.width ?? 0) / 2;
    const cy = Number(target.position?.y ?? 0) + Number(target.size?.height ?? 0) / 2;
    canvasEngine.camera.setState({
      x: cx - (vp.width / 2) / zoom,
      y: cy - (vp.height / 2) / zoom,
      zoom,
    });
    canvasEngine.requestRender();
    syncAllOverlays();
  }

  const unsubscribers = [
    bus.on('selection:select', ({ id, shiftKey, toggle }) => {
      if (toggle || shiftKey) {
        if (id) selectionEngine.toggle(id);
      } else {
        selectionEngine.select(id ?? null);
      }
    }),
    bus.on('image:crop-enter', ({ nodeId } = {}) => {
      if (state.isReadOnly || state.activeBottomMode === 'dev') return;
      if (nodeId) {
        imageCropApi.enter(nodeId);
      }
    }),
    bus.on('dev:mode-changed', ({ mode } = {}) => {
      if (mode === 'dev' && imageCropApi.isActive()) {
        imageCropApi.cancel();
      }
    }),
    bus.on('overlay:close-all', () => {
      if (imageCropApi.isActive()) {
        imageCropApi.cancel();
        return;
      }
      if (gesture) {
        finishGesture(null, true);
      } else if (selectionEngine.isTransforming() || selectionEngine.getSelectionMode() !== 'idle') {
        selectionEngine.cancelTransform();
        canvasEngine.requestRender();
      }
    }),
    bus.on('layer:toggle-visibility', () => {
      selectionEngine.sync();
      canvasEngine.requestRender();
      overlay.sync();
    }),
    bus.on('layer:toggle-lock', () => {
      selectionEngine.sync();
      overlay.sync();
    }),
    bus.on('tool:select', ({ tool }) => {
      if (tool !== 'pen' && penSession.isActive()) {
        if (penSession.hasValidGeometry()) {
          commitPenDraft({ switchToMove: false });
        } else {
          cancelPenDraft();
        }
      }
      if (tool !== 'move' && state.editingVectorNodeId) {
        exitVectorEditMode();
      }
      overlay.sync();
      vectorOverlay.sync();
    }),
    bus.on('vector:edit-changed', () => {
      if (state.editingVectorNodeId && selectionBox) selectionBox.hidden = true;
      vectorOverlay.sync();
    }),
    bus.on('layer:updated', () => {
      selectionEngine.sync();
      canvasEngine.requestRender();
      overlay.sync();
      if (state.editingVectorNodeId && selectionBox) selectionBox.hidden = true;
      vectorOverlay.sync();
    }),
    bus.on('layer:structure-changed', () => {
      if (imageCropApi.isActive() && !state.engine.getNode(state.croppingImageNodeId)) {
        imageCropApi.cancel();
      }
      if (state.editingVectorNodeId && !state.engine.getNode(state.editingVectorNodeId)) {
        state.editingVectorNodeId = null;
        state.selectedAnchor = null;
      }
      selectionEngine.sync();
      canvasEngine.requestRender();
      overlay.sync();
      if ((state.editingVectorNodeId || imageCropApi.isActive()) && selectionBox) selectionBox.hidden = true;
      vectorOverlay.sync();
      imageCropApi.sync();
    }),
    bus.on('node:preview-updated', () => {
      selectionEngine.sync();
      canvasEngine.requestRender();
      overlay.sync();
      if ((state.editingVectorNodeId || imageCropApi.isActive()) && selectionBox) selectionBox.hidden = true;
      vectorOverlay.sync();
      imageCropApi.sync();
    }),
    bus.on('history:applied', () => {
      if (imageCropApi.isActive()) {
        imageCropApi.cancel();
      }
      if (state.editingVectorNodeId && !state.engine.getNode(state.editingVectorNodeId)) {
        state.editingVectorNodeId = null;
        state.selectedAnchor = null;
      }
      selectionEngine.sync();
      canvasEngine.requestRender();
      overlay.sync();
      if (state.editingVectorNodeId && selectionBox) selectionBox.hidden = true;
      vectorOverlay.sync();
    }),
    bus.on('canvas:background-changed', () => {
      canvasEngine.requestRender();
    }),
    bus.on('page:changed', () => {
      if (imageCropApi.isActive()) {
        imageCropApi.cancel();
      }
      if (penSession.isActive()) {
        if (penSession.hasValidGeometry()) {
          commitPenDraft({ switchToMove: false, pageId: penDraftPageId });
        } else {
          cancelPenDraft();
        }
      }
      if (state.editingVectorNodeId) {
        exitVectorEditMode();
      }
      selectionEngine.handlePageChange();
      canvasEngine.fitActivePage({ padding: 72, maxZoom: 1 });
      canvasEngine.requestRender();
      syncAllOverlays();
    }),
    bus.on('component:navigate', (payload) => {
      navigateViewportToTarget(payload);
    }),
    bus.on('search:navigate', (payload) => {
      navigateViewportToTarget(payload);
    }),
    bus.on('view:toggle-grid', () => {
      state.gridVisible = !state.gridVisible;
      canvasEngine.setGridOptions({ visible: state.gridVisible });
    }),
    bus.on('view:toggle-rulers', () => {
      state.rulersVisible = !state.rulersVisible;
      syncRulers();
    }),
    bus.on('workspace:layout-changed', () => {
      if (!gesture) {
        clearActiveGestureCursor();
      }
      measureAndResize();
    }),
  ];

  measureAndResize();

  function destroy() {
    cancelPendingMove();
    smartGuidesOverlay.clear();
    clearActiveGestureCursor();
    viewportEl.classList.remove('is-file-drop-target');
    viewportEl.removeEventListener('pointerdown', onPointerDown);
    viewportEl.removeEventListener('pointermove', onViewportPointerMove);
    viewportEl.removeEventListener('pointerleave', onViewportPointerLeave);
    viewportEl.removeEventListener('dragenter', onCanvasDragEnter);
    viewportEl.removeEventListener('dragover', onCanvasDragOver);
    viewportEl.removeEventListener('dragleave', onCanvasDragLeave);
    viewportEl.removeEventListener('drop', onCanvasDrop);
    viewportEl.removeEventListener('dblclick', onDoubleClick);
    window.removeEventListener('pointermove', onPointerMove);
    window.removeEventListener('pointerup', onPointerUp);
    window.removeEventListener('pointercancel', onPointerCancel);
    window.removeEventListener('lostpointercapture', onLostPointerCapture, { capture: true });
    window.removeEventListener('blur', onWindowBlur);
    window.removeEventListener('resize', measureAndResize);
    window.removeEventListener('beforeunload', destroy);
    if (resizeObserver) resizeObserver.disconnect();
    unsubscribeCamera();
    unsubscribeSelection();
    for (const unsub of unsubscribers) {
      if (typeof unsub === 'function') unsub();
    }
    state.lastCanvasCursorDocPoint = null;
    state.getViewportCenterDocPoint = null;
    imageCropApi.destroy();
    if (state.imageCropApi === imageCropApi) {
      state.imageCropApi = null;
    }
    textEditor.destroy();
    if (state.textEditor === textEditor) {
      state.textEditor = null;
    }
    zoomApi?.destroy();
    panApi?.destroy();
    selectionEngine.setCanvasEngine(null);
    canvasEngine.destroy();
    if (state.canvasEngine === canvasEngine) {
      state.canvasEngine = null;
    }
  }

  window.addEventListener('beforeunload', destroy);

  return { canvasEngine, textEditor, imageCropApi, destroy };
}
