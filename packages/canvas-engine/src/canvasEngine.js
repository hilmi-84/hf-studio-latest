import { createCamera } from './camera.js';
import { DEFAULT_GRID_OPTIONS } from './constants.js';
import {
  canvasPixelsToDocument,
  documentToCanvasPixels,
  documentToViewport,
  viewportToDocument,
} from './coordinateSystem.js';
import { CanvasEngineError } from './errors.js';
import { hitTestPage } from './hitTest.js';
import { createRenderScheduler } from './renderScheduler.js';
import { createRenderer } from './renderer.js';
import { createViewport } from './viewport.js';

function assertValidContext(ctx) {
  if (!ctx) return null;
  const required = ['save', 'restore', 'clearRect', 'fillRect', 'setTransform'];
  for (const fn of required) {
    if (typeof ctx[fn] !== 'function') {
      throw new CanvasEngineError(
        'INVALID_CONTEXT',
        `Canvas context is missing required 2D method "${fn}".`,
        { missingMethod: fn },
      );
    }
  }
  return ctx;
}

function assertValidDocumentEngine(docEngine) {
  if (!docEngine) return null;
  const required = ['getDocument', 'getPage', 'getNodeTree'];
  for (const fn of required) {
    if (typeof docEngine[fn] !== 'function') {
      throw new CanvasEngineError(
        'INVALID_DOCUMENT_ENGINE',
        `Document Engine instance is missing required method "${fn}".`,
        { missingMethod: fn },
      );
    }
  }
  return docEngine;
}

function computePageBounds(documentEngine, pageId) {
  if (!documentEngine || !pageId) return null;
  let tree;
  try {
    tree = typeof documentEngine.getReadonlyNodeTree === 'function'
      ? documentEngine.getReadonlyNodeTree(pageId)
      : documentEngine.getNodeTree(pageId);
  } catch {
    return null;
  }
  if (!Array.isArray(tree) || tree.length === 0) return null;

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  for (const branch of tree) {
    const node = branch?.node;
    if (!node || node.visible === false) continue;
    const x = Number(node.position?.x ?? 0);
    const y = Number(node.position?.y ?? 0);
    const w = Math.max(0, Number(node.size?.width ?? 0));
    const h = Math.max(0, Number(node.size?.height ?? 0));
    minX = Math.min(minX, x);
    minY = Math.min(minY, y);
    maxX = Math.max(maxX, x + w);
    maxY = Math.max(maxY, y + h);
  }

  if (!Number.isFinite(minX) || maxX <= minX || maxY <= minY) {
    return { x: 0, y: 0, width: 1440, height: 900 };
  }
  return {
    x: minX,
    y: minY,
    width: maxX - minX,
    height: maxY - minY,
  };
}

/**
 * Create an isolated, framework-agnostic HF Fig Canvas Engine instance.
 * All browser dependencies (`ctx`, `canvas`, `scheduler`, `documentEngine`) are injected.
 * @param {{
 *   ctx?: CanvasRenderingContext2D | null,
 *   canvas?: { width: number, height: number } | null,
 *   documentEngine?: Record<string, any> | null,
 *   documentId?: string | null,
 *   camera?: Record<string, any>,
 *   viewport?: Record<string, any>,
 *   grid?: Partial<typeof DEFAULT_GRID_OPTIONS>,
 *   schedulerAdapter?: { requestFrame: Function, cancelFrame: Function },
 *   showFrameLabels?: boolean,
 *   autoStart?: boolean,
 *   onRender?: (summary: Record<string, any> | null) => void,
 *   onError?: (err: Error, node?: Record<string, any>) => void
 * }} [options]
 */
export function createCanvasEngine(options = {}) {
  if (!options || typeof options !== 'object' || Array.isArray(options)) {
    throw new CanvasEngineError('INVALID_OPTIONS', 'createCanvasEngine options must be an object.');
  }

  let ctx = assertValidContext(options.ctx ?? null);
  let documentEngine = assertValidDocumentEngine(options.documentEngine ?? null);
  let documentId = options.documentId ?? null;
  let showFrameLabels = options.showFrameLabels !== false;
  let gridOptions = { ...DEFAULT_GRID_OPTIONS, ...(options.grid || {}) };
  let draftNode = null;
  let editingTextNodeId = null;
  let selectedNodeIds = new Set();
  let imageProvider = typeof options.imageProvider === 'function' ? options.imageProvider : null;
  let destroyed = false;
  let lastRenderSummary = null;

  const camera = createCamera(options.camera);
  const viewport = createViewport({
    ...(options.viewport || {}),
    canvas: options.canvas ?? options.viewport?.canvas ?? null,
  });
  const renderer = createRenderer();

  const renderListeners = new Set();
  if (typeof options.onRender === 'function') {
    renderListeners.add(options.onRender);
  }

  function performRender() {
    if (destroyed || !ctx) return null;
    const summary = renderer.renderFrame({
      ctx,
      documentEngine,
      documentId,
      camera: camera.getState(),
      viewport: viewport.getState(),
      grid: gridOptions,
      draftNode,
      showFrameLabels,
      selectedNodeIds,
      editingTextNodeId,
      imageProvider,
      onError: options.onError,
    });
    lastRenderSummary = summary;
    for (const listener of renderListeners) {
      listener(summary);
    }
    return summary;
  }

  const scheduler = createRenderScheduler(performRender, options.schedulerAdapter);
  if (options.autoStart === false) {
    scheduler.stop();
  }

  const unsubscribeCamera = camera.onChange(() => {
    if (!destroyed && scheduler.isRunning()) {
      scheduler.requestRender();
    }
  });

  function ensureAlive() {
    if (destroyed) {
      throw new CanvasEngineError('ENGINE_DESTROYED', 'Canvas Engine instance has been destroyed.');
    }
  }

  function requestRender() {
    if (destroyed) return false;
    return scheduler.requestRender();
  }

  function renderNow() {
    if (destroyed) return false;
    return scheduler.renderNow();
  }

  function start() {
    if (destroyed) return false;
    return scheduler.start();
  }

  function stop() {
    scheduler.stop();
  }

  function destroy() {
    if (destroyed) return;
    destroyed = true;
    unsubscribeCamera();
    camera.clearListeners();
    renderListeners.clear();
    scheduler.destroy();
    ctx = null;
    documentEngine = null;
  }

  function setContext(nextCtx, nextCanvas = null) {
    ensureAlive();
    ctx = assertValidContext(nextCtx);
    if (nextCanvas !== undefined) {
      viewport.setCanvas(nextCanvas);
    }
    requestRender();
  }

  function setDocumentEngine(nextDocEngine, nextDocId = documentId) {
    ensureAlive();
    documentEngine = assertValidDocumentEngine(nextDocEngine);
    documentId = nextDocId ?? null;
    requestRender();
  }

  function setDocumentId(nextDocId) {
    ensureAlive();
    documentId = nextDocId ?? null;
    requestRender();
  }

  function setViewportSize(width, height, dpr) {
    ensureAlive();
    const next = viewport.setSize(width, height, dpr);
    requestRender();
    return next;
  }

  function setGridOptions(patch = {}) {
    ensureAlive();
    gridOptions = { ...gridOptions, ...patch };
    requestRender();
    return { ...gridOptions };
  }

  function setDraftNode(nextDraftNode) {
    ensureAlive();
    draftNode = nextDraftNode ?? null;
    requestRender();
    return draftNode;
  }

  function setEditingTextNodeId(nodeId) {
    ensureAlive();
    editingTextNodeId = nodeId ?? null;
    requestRender();
    return editingTextNodeId;
  }

  function setImageProvider(nextProvider) {
    ensureAlive();
    imageProvider = typeof nextProvider === 'function' ? nextProvider : null;
    requestRender();
    return imageProvider;
  }

  function getActivePageBounds() {
    if (!documentEngine || !documentId) {
      return { x: 0, y: 0, width: 1440, height: 900 };
    }
    const doc = typeof documentEngine.getReadonlyDocument === 'function'
      ? documentEngine.getReadonlyDocument(documentId)
      : documentEngine.getDocument(documentId);
    if (!doc?.activePageId) {
      return { x: 0, y: 0, width: 1440, height: 900 };
    }
    return computePageBounds(documentEngine, doc.activePageId) || { x: 0, y: 0, width: 1440, height: 900 };
  }

  function fitActivePage(fitOptions = {}) {
    ensureAlive();
    const bounds = getActivePageBounds();
    const vp = viewport.getState();
    if (vp.width <= 0 || vp.height <= 0) {
      return camera.getState();
    }
    return camera.zoomToFit(bounds, vp, fitOptions);
  }

  function hitTestDocumentPoint(docPoint, hitOptions = {}) {
    if (destroyed || !documentEngine || !documentId) return null;
    const doc = typeof documentEngine.getReadonlyDocument === 'function'
      ? documentEngine.getReadonlyDocument(documentId)
      : documentEngine.getDocument(documentId);
    if (!doc?.activePageId) return null;
    return hitTestPage(documentEngine, doc.activePageId, docPoint, hitOptions);
  }

  function hitTest(viewportPoint, hitOptions = {}) {
    const docPoint = viewportToDocument(viewportPoint, camera.getState());
    return hitTestDocumentPoint(docPoint, hitOptions);
  }

  function onRender(listener) {
    if (typeof listener !== 'function') {
      throw new CanvasEngineError('INVALID_LISTENER', 'onRender listener must be a function.');
    }
    renderListeners.add(listener);
    return () => renderListeners.delete(listener);
  }

  return {
    camera,
    viewport,
    scheduler,
    start,
    stop,
    destroy,
    requestRender,
    renderNow,
    setContext,
    setDocumentEngine,
    setDocumentId,
    setViewportSize,
    setGridOptions,
    getGridOptions: () => ({ ...gridOptions }),
    setDraftNode,
    getDraftNode: () => draftNode,
    setEditingTextNodeId,
    getEditingTextNodeId: () => editingTextNodeId,
    setImageProvider,
    getContext: () => ctx,
    setShowFrameLabels: (visible) => {
      showFrameLabels = Boolean(visible);
      requestRender();
    },
    setSelectedNodeIds: (ids) => {
      const next = Array.isArray(ids) ? ids : (ids instanceof Set ? Array.from(ids) : []);
      if (next.length === selectedNodeIds.size && next.every((id) => selectedNodeIds.has(id))) {
        return;
      }
      selectedNodeIds = new Set(next);
      requestRender();
    },
    getCamera: () => camera.getState(),
    setCamera: (nextState) => {
      ensureAlive();
      return camera.setState(nextState);
    },
    getViewport: () => viewport.getState(),
    getActivePageBounds,
    fitActivePage,
    hitTest,
    hitTestDocumentPoint,
    documentToViewport: (pt) => documentToViewport(pt, camera.getState()),
    viewportToDocument: (pt) => viewportToDocument(pt, camera.getState()),
    documentToCanvasPixels: (pt) => documentToCanvasPixels(pt, camera.getState(), viewport.getState()),
    canvasPixelsToDocument: (pt) => canvasPixelsToDocument(pt, camera.getState(), viewport.getState()),
    onRender,
    isDestroyed: () => destroyed,
    getRenderStats: () => ({
      renderCount: scheduler.getRenderCount(),
      hasPendingFrame: scheduler.hasPendingFrame(),
      running: scheduler.isRunning(),
      destroyed,
      lastRenderSummary,
    }),
  };
}
