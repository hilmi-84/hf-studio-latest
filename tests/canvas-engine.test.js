import test from 'node:test';
import assert from 'node:assert/strict';
import {
  NODE_TYPES,
  createDocumentEngine,
  createInitialDocument,
} from '../packages/document-engine/src/index.js';
import {
  CANVAS_ENGINE_INFO,
  CanvasEngineError,
  canvasPixelsToDocument,
  computeAdaptiveGridStep,
  createCamera,
  createCanvasEngine,
  documentToCanvasPixels,
  documentToViewport,
  getCanvasTransformMatrix,
  hitTestPage,
  viewportToDocument,
} from '../packages/canvas-engine/src/index.js';

function createSpyContext(options = {}) {
  const calls = [];
  const stateStack = [];
  let current = {
    globalAlpha: 1,
    fillStyle: '#000000',
    strokeStyle: '#000000',
    lineWidth: 1,
    font: '12px sans-serif',
    textAlign: 'left',
    textBaseline: 'alphabetic',
    lineCap: 'butt',
    lineDash: [],
    transform: [1, 0, 0, 1, 0, 0],
  };

  const ctx = {
    get globalAlpha() { return current.globalAlpha; },
    set globalAlpha(v) { current.globalAlpha = v; },
    get fillStyle() { return current.fillStyle; },
    set fillStyle(v) { current.fillStyle = v; },
    get strokeStyle() { return current.strokeStyle; },
    set strokeStyle(v) { current.strokeStyle = v; },
    get lineWidth() { return current.lineWidth; },
    set lineWidth(v) { current.lineWidth = v; },
    get font() { return current.font; },
    set font(v) { current.font = v; },
    get textAlign() { return current.textAlign; },
    set textAlign(v) { current.textAlign = v; },
    get textBaseline() { return current.textBaseline; },
    set textBaseline(v) { current.textBaseline = v; },
    get lineCap() { return current.lineCap; },
    set lineCap(v) { current.lineCap = v; },

    save() {
      stateStack.push({ ...current, lineDash: [...current.lineDash], transform: [...current.transform] });
      calls.push({ op: 'save', depth: stateStack.length });
    },
    restore() {
      const prev = stateStack.pop();
      if (prev) current = prev;
      calls.push({ op: 'restore', depth: stateStack.length });
    },
    setTransform(a, b, c, d, e, f) {
      current.transform = [a, b, c, d, e, f];
      calls.push({ op: 'setTransform', args: [a, b, c, d, e, f] });
    },
    translate(x, y) {
      calls.push({ op: 'translate', args: [x, y] });
    },
    rotate(rad) {
      calls.push({ op: 'rotate', args: [rad] });
    },
    clearRect(x, y, w, h) {
      calls.push({ op: 'clearRect', args: [x, y, w, h] });
    },
    fillRect(x, y, w, h) {
      calls.push({ op: 'fillRect', args: [x, y, w, h], fillStyle: current.fillStyle, alpha: current.globalAlpha });
    },
    beginPath() {
      calls.push({ op: 'beginPath' });
    },
    closePath() {
      calls.push({ op: 'closePath' });
    },
    moveTo(x, y) {
      calls.push({ op: 'moveTo', args: [x, y] });
    },
    lineTo(x, y) {
      calls.push({ op: 'lineTo', args: [x, y] });
    },
    arcTo(x1, y1, x2, y2, r) {
      calls.push({ op: 'arcTo', args: [x1, y1, x2, y2, r] });
    },
    quadraticCurveTo(cpx, cpy, x, y) {
      calls.push({ op: 'quadraticCurveTo', args: [cpx, cpy, x, y] });
    },
    bezierCurveTo(cp1x, cp1y, cp2x, cp2y, x, y) {
      calls.push({ op: 'bezierCurveTo', args: [cp1x, cp1y, cp2x, cp2y, x, y] });
    },
    rect(x, y, w, h) {
      calls.push({ op: 'rect', args: [x, y, w, h] });
    },
    clip() {
      calls.push({ op: 'clip' });
    },
    fill() {
      calls.push({ op: 'fill', fillStyle: current.fillStyle, alpha: current.globalAlpha });
    },
    stroke() {
      calls.push({ op: 'stroke', strokeStyle: current.strokeStyle, lineWidth: current.lineWidth, dash: [...current.lineDash], alpha: current.globalAlpha });
    },
    setLineDash(pattern) {
      current.lineDash = [...pattern];
      calls.push({ op: 'setLineDash', args: [[...pattern]] });
    },
    fillText(text, x, y) {
      if (options.throwOnText && text === options.throwOnText) {
        throw new Error('Injected fillText failure');
      }
      calls.push({ op: 'fillText', args: [text, x, y], fillStyle: current.fillStyle, font: current.font, alpha: current.globalAlpha });
    },
    measureText(text) {
      return { width: String(text).length * 8 };
    },
  };

  if (options.includeEllipse !== false) {
    ctx.ellipse = (cx, cy, rx, ry, rot, start, end) => {
      calls.push({ op: 'ellipse', args: [cx, cy, rx, ry, rot, start, end] });
    };
  }

  return {
    ctx,
    calls,
    getStackDepth: () => stateStack.length,
    clearCalls: () => {
      calls.length = 0;
    },
  };
}

function createManualScheduler() {
  let nextId = 1;
  const queue = new Map();
  let canceledIds = [];

  return {
    adapter: {
      requestFrame(cb) {
        const id = nextId++;
        queue.set(id, cb);
        return id;
      },
      cancelFrame(id) {
        canceledIds.push(id);
        queue.delete(id);
      },
    },
    flushNext() {
      const first = queue.entries().next();
      if (first.done) return false;
      const [id, cb] = first.value;
      queue.delete(id);
      cb(performance.now());
      return true;
    },
    flushAll() {
      let count = 0;
      while (queue.size > 0) {
        this.flushNext();
        count += 1;
      }
      return count;
    },
    getPendingCount: () => queue.size,
    getCanceledIds: () => [...canceledIds],
  };
}

test('Canvas Engine metadata, factory validation, scheduler coalescing, and destroy lifecycle', () => {
  assert.equal(CANVAS_ENGINE_INFO.stage, 'STAGE-04');
  assert.equal(CANVAS_ENGINE_INFO.status, 'active');

  assert.throws(() => createCanvasEngine(null), CanvasEngineError);
  assert.throws(() => createCanvasEngine({ ctx: {} }), CanvasEngineError);
  assert.throws(() => createCanvasEngine({ documentEngine: {} }), CanvasEngineError);

  const spy = createSpyContext();
  const docEngine = createDocumentEngine();
  const doc = createInitialDocument(docEngine);
  const scheduler = createManualScheduler();
  const mockCanvas = { width: 0, height: 0 };

  let renderCallbackCount = 0;
  const engine = createCanvasEngine({
    ctx: spy.ctx,
    canvas: mockCanvas,
    documentEngine: docEngine,
    documentId: doc.id,
    viewport: { width: 1000, height: 700, dpr: 2 },
    schedulerAdapter: scheduler.adapter,
    onRender: () => {
      renderCallbackCount += 1;
    },
  });

  // Viewport backing store synced with DPR=2
  assert.equal(mockCanvas.width, 2000);
  assert.equal(mockCanvas.height, 1400);

  // Coalesce multiple requestRender() calls into 1 frame
  assert.equal(engine.requestRender(), true);
  assert.equal(engine.requestRender(), true);
  assert.equal(engine.requestRender(), true);
  assert.equal(scheduler.getPendingCount(), 1);

  assert.equal(scheduler.flushNext(), true);
  assert.equal(engine.getRenderStats().renderCount, 1);
  assert.equal(renderCallbackCount, 1);
  assert.equal(spy.getStackDepth(), 0);

  // Stop pauses queued scheduling until started again
  engine.stop();
  assert.equal(engine.requestRender(), false);
  assert.equal(scheduler.getPendingCount(), 0);

  assert.equal(engine.start(), true);
  assert.equal(engine.requestRender(), true);
  assert.equal(scheduler.getPendingCount(), 1);

  // Destroy cancels pending frames and prevents future frames
  engine.destroy();
  assert.equal(scheduler.getPendingCount(), 0);
  assert.equal(scheduler.getCanceledIds().length, 1);
  assert.equal(engine.isDestroyed(), true);
  assert.equal(engine.requestRender(), false);
  assert.equal(engine.renderNow(), false);
  assert.throws(() => engine.setViewportSize(800, 600, 1), CanvasEngineError);
});

test('Camera controller: pan, zoom anchor preservation, bounds clamping, zoomToFit, reset, and invalid inputs', () => {
  const cam = createCamera({ x: 0, y: 0, zoom: 1, minZoom: 0.1, maxZoom: 8 });
  assert.deepEqual(cam.getState(), { x: 0, y: 0, zoom: 1 });

  cam.panBy(100, -50);
  assert.deepEqual(cam.getState(), { x: -100, y: 50, zoom: 1 });

  // Zoom at viewport point (400, 300) — document point under cursor must remain invariant
  const screenPt = { x: 400, y: 300 };
  const docBefore = viewportToDocument(screenPt, cam.getState());
  cam.zoomAt(screenPt.x, screenPt.y, 2);
  const docAfter = viewportToDocument(screenPt, cam.getState());
  assert.ok(Math.abs(docAfter.x - docBefore.x) < 1e-9);
  assert.ok(Math.abs(docAfter.y - docBefore.y) < 1e-9);
  assert.equal(cam.getState().zoom, 2);

  // Clamp zoom to [minZoom, maxZoom]
  cam.zoomToCenter(999, { width: 1000, height: 800 });
  assert.equal(cam.getState().zoom, 8);
  cam.zoomToCenter(0.0001, { width: 1000, height: 800 });
  assert.equal(cam.getState().zoom, 0.1);

  // zoomIn / zoomOut helpers
  cam.setState({ x: 0, y: 0, zoom: 1 });
  cam.zoomIn({ width: 800, height: 600 }, 1.5);
  assert.equal(cam.getState().zoom, 1.5);
  cam.zoomOut({ width: 800, height: 600 }, 0.5);
  assert.equal(cam.getState().zoom, 0.75);

  // zoomToFit centers bounds nicely
  const fitted = cam.zoomToFit({ x: 0, y: 0, width: 1440, height: 900 }, { width: 1000, height: 700 }, { padding: 100, maxZoom: 1 });
  assert.ok(fitted.zoom > 0.6 && fitted.zoom < 0.7);
  const centerViewport = documentToViewport({ x: 720, y: 450 }, fitted);
  assert.ok(Math.abs(centerViewport.x - 500) < 1e-6);
  assert.ok(Math.abs(centerViewport.y - 350) < 1e-6);

  cam.reset();
  assert.deepEqual(cam.getState(), { x: 0, y: 0, zoom: 1 });

  assert.throws(() => cam.panBy(Number.NaN, 0), CanvasEngineError);
  assert.throws(() => cam.zoomAt(0, 0, -2), CanvasEngineError);
  assert.throws(() => cam.setState({ zoom: Infinity }), CanvasEngineError);
});

test('Coordinate transforms: round-trip accuracy, DPR scaling, combined pan+zoom, and canvas matrix', () => {
  const camera = { x: -125.5, y: 48.25, zoom: 1.75 };
  const viewport = { width: 1200, height: 800, dpr: 2 };
  const docPt = { x: 312.4, y: 589.6 };

  const vpPt = documentToViewport(docPt, camera);
  const docFromVp = viewportToDocument(vpPt, camera);
  assert.ok(Math.abs(docFromVp.x - docPt.x) < 1e-9);
  assert.ok(Math.abs(docFromVp.y - docPt.y) < 1e-9);

  const pxPt = documentToCanvasPixels(docPt, camera, viewport);
  assert.ok(Math.abs(pxPt.x - vpPt.x * 2) < 1e-9);
  assert.ok(Math.abs(pxPt.y - vpPt.y * 2) < 1e-9);

  const docFromPx = canvasPixelsToDocument(pxPt, camera, viewport);
  assert.ok(Math.abs(docFromPx.x - docPt.x) < 1e-9);
  assert.ok(Math.abs(docFromPx.y - docPt.y) < 1e-9);

  const matrix = getCanvasTransformMatrix(camera, viewport);
  assert.deepEqual(matrix, [3.5, 0, 0, 3.5, 125.5 * 3.5, -48.25 * 3.5]);
});

test('Renderer: shapes, adaptive grid, GROUP opacity, FRAME clipping, rotation, fallback, and error-safe save/restore', () => {
  const docEngine = createDocumentEngine();
  const doc = docEngine.createDocument({ id: 'doc-render', name: 'Render Test' });
  const page = docEngine.createPage(doc.id, {
    id: 'page-render',
    name: 'Test Page',
    backgroundColor: '#22262E',
    setActive: true,
  });

  const frame = docEngine.createNode(page.id, {
    id: 'frame-clip',
    type: NODE_TYPES.FRAME,
    name: 'Clip Frame',
    position: { x: 0, y: 0 },
    size: { width: 400, height: 300 },
    fills: [{ type: 'SOLID', color: '#111111', visible: true, opacity: 1 }],
    strokes: [{ type: 'SOLID', color: '#0D99FF', width: 2, align: 'INSIDE', dashPattern: [4, 2] }],
    metadata: { clipContent: true, cornerRadius: 8 },
  });

  const group = docEngine.createNode(page.id, {
    id: 'group-empty',
    type: NODE_TYPES.GROUP,
    name: 'Transparent Group',
    parentId: frame.id,
    position: { x: 10, y: 10 },
    size: { width: 200, height: 150 },
    opacity: 0.5,
  });

  docEngine.createNode(page.id, {
    id: 'rect-child',
    type: NODE_TYPES.RECTANGLE,
    name: 'Rotated Rect',
    parentId: group.id,
    position: { x: 20, y: 20 },
    size: { width: 100, height: 60 },
    rotation: 45,
    opacity: 0.5,
    fills: [
      { type: 'SOLID', color: '#FF0000', visible: true, opacity: 1 },
      { type: 'SOLID', color: '#00FF00', visible: true, opacity: 0.5 },
    ],
    strokes: [{ type: 'SOLID', color: '#FFFFFF', width: 2, align: 'OUTSIDE' }],
    metadata: { cornerRadius: 6 },
  });

  docEngine.createNode(page.id, {
    id: 'ellipse-node',
    type: NODE_TYPES.ELLIPSE,
    name: 'Circle',
    parentId: frame.id,
    position: { x: 220, y: 40 },
    size: { width: 80, height: 80 },
    fills: [{ type: 'SOLID', color: '#0D99FF', visible: true, opacity: 1 }],
  });

  docEngine.createNode(page.id, {
    id: 'line-node',
    type: NODE_TYPES.LINE,
    name: 'Diagonal Line',
    parentId: frame.id,
    position: { x: 20, y: 200 },
    size: { width: 180, height: 40 },
    strokes: [{ type: 'SOLID', color: '#38B6FF', width: 2 }],
  });

  docEngine.createNode(page.id, {
    id: 'hidden-node',
    type: NODE_TYPES.RECTANGLE,
    name: 'Hidden Rect',
    parentId: frame.id,
    position: { x: 50, y: 50 },
    size: { width: 50, height: 50 },
    visible: false,
    fills: [{ type: 'SOLID', color: '#FFCD29', visible: true, opacity: 1 }],
  });

  docEngine.createNode(page.id, {
    id: 'text-throws',
    type: NODE_TYPES.TEXT,
    name: 'Faulty Text',
    parentId: frame.id,
    position: { x: 20, y: 250 },
    size: { width: 120, height: 24 },
    metadata: { text: 'BOOM' },
  });

  const spy = createSpyContext({ throwOnText: 'BOOM', includeEllipse: false });
  const errors = [];
  const engine = createCanvasEngine({
    ctx: spy.ctx,
    documentEngine: docEngine,
    documentId: doc.id,
    viewport: { width: 800, height: 600, dpr: 1 },
    grid: { visible: true },
    onError: (err, node) => errors.push({ err, nodeId: node?.id }),
  });

  engine.renderNow();
  const stats = engine.getRenderStats();
  assert.equal(stats.lastRenderSummary.renderedNodes, 6); // hidden-node skipped cleanly
  assert.equal(stats.lastRenderSummary.errors.length, 1);
  assert.equal(errors[0].nodeId, 'text-throws');

  // Guaranteed save/restore balance even after node throw
  const saveCount = spy.calls.filter((c) => c.op === 'save').length;
  const restoreCount = spy.calls.filter((c) => c.op === 'restore').length;
  assert.equal(saveCount, restoreCount);
  assert.equal(spy.getStackDepth(), 0);

  // Page background rendered
  assert.ok(spy.calls.some((c) => c.op === 'fillRect' && c.fillStyle === '#22262E'));
  // Clipping applied for FRAME clipContent=true
  assert.ok(spy.calls.some((c) => c.op === 'clip'));
  // Rotation applied for rect-child (45 deg = PI/4 rad)
  assert.ok(spy.calls.some((c) => c.op === 'rotate' && Math.abs(c.args[0] - Math.PI / 4) < 1e-6));
  // Combined group (0.5) * child (0.5) alpha applied on rect-child fill
  assert.ok(spy.calls.some((c) => c.op === 'fill' && Math.abs(c.alpha - 0.25) < 1e-6));
  // Ellipse Bezier fallback works when ctx.ellipse is omitted
  assert.ok(spy.calls.some((c) => c.op === 'bezierCurveTo'));
  // Hidden rect yellow color never filled
  assert.equal(spy.calls.some((c) => c.op === 'fill' && c.fillStyle === '#FFCD29'), false);

  // Adaptive grid step shrinks cleanly as zoom increases
  assert.ok(computeAdaptiveGridStep(0.2) > computeAdaptiveGridStep(2));
});

test('Hit testing: rect, rotated rect, ellipse, line, clipped frame bounds, hidden skip, and front-to-back order', () => {
  const docEngine = createDocumentEngine();
  const doc = docEngine.createDocument({ id: 'doc-hit', name: 'Hit Test' });
  const page = docEngine.createPage(doc.id, { id: 'page-hit', name: 'Hit', setActive: true });

  const frame = docEngine.createNode(page.id, {
    id: 'frame-bounds',
    type: NODE_TYPES.FRAME,
    name: 'Clipped Frame',
    position: { x: 0, y: 0 },
    size: { width: 200, height: 200 },
    metadata: { clipContent: true },
  });

  // Child partially extending outside frame bounds
  docEngine.createNode(page.id, {
    id: 'child-overflow',
    type: NODE_TYPES.RECTANGLE,
    name: 'Overflow Rect',
    parentId: frame.id,
    position: { x: 150, y: 50 },
    size: { width: 120, height: 60 },
  });

  // Rotated rect at (50, 50) 80x20 rotated 90 deg -> visually spans x=[80..100], y=[20..100]
  docEngine.createNode(page.id, {
    id: 'rot-rect',
    type: NODE_TYPES.RECTANGLE,
    name: 'Rotated',
    parentId: frame.id,
    position: { x: 50, y: 50 },
    size: { width: 80, height: 20 },
    rotation: 90,
  });

  docEngine.createNode(page.id, {
    id: 'circle-hit',
    type: NODE_TYPES.ELLIPSE,
    name: 'Circle',
    parentId: frame.id,
    position: { x: 0, y: 120 },
    size: { width: 60, height: 60 },
  });

  docEngine.createNode(page.id, {
    id: 'line-hit',
    type: NODE_TYPES.LINE,
    name: 'Line',
    parentId: frame.id,
    position: { x: 10, y: 10 },
    size: { width: 100, height: 0 },
  });

  // Hidden node covering whole area must be ignored
  docEngine.createNode(page.id, {
    id: 'hidden-blocker',
    type: NODE_TYPES.RECTANGLE,
    name: 'Hidden',
    parentId: frame.id,
    position: { x: 0, y: 0 },
    size: { width: 200, height: 200 },
    visible: false,
  });

  // Inside clipped portion of overflow child
  assert.equal(hitTestPage(docEngine, page.id, { x: 170, y: 70 })?.id, 'child-overflow');
  // Outside frame clip bounds -> child should NOT be hit
  assert.equal(hitTestPage(docEngine, page.id, { x: 240, y: 70 }), null);
  // Center-rotated rect check: (90, 30) is outside unrotated (50..130, 50..70) but INSIDE rotated 90deg!
  assert.equal(hitTestPage(docEngine, page.id, { x: 90, y: 30 })?.id, 'rot-rect');
  // Ellipse corner at (2, 122) is outside inscribed circle radius -> hits parent frame instead
  assert.equal(hitTestPage(docEngine, page.id, { x: 2, y: 122 })?.id, 'frame-bounds');
  assert.equal(hitTestPage(docEngine, page.id, { x: 30, y: 150 })?.id, 'circle-hit');
  // Line hit within tolerance
  assert.equal(hitTestPage(docEngine, page.id, { x: 50, y: 12 })?.id, 'line-hit');
});

test('Integration: Stage 03 initial document multi-page rendering and live Document Engine mutations', () => {
  const docEngine = createDocumentEngine();
  const doc = createInitialDocument(docEngine);
  const spy = createSpyContext();

  const engine = createCanvasEngine({
    ctx: spy.ctx,
    documentEngine: docEngine,
    documentId: doc.id,
    viewport: { width: 1280, height: 800, dpr: 1 },
  });

  engine.fitActivePage({ padding: 64, maxZoom: 1 });
  engine.renderNow();
  const nokStats = engine.getRenderStats().lastRenderSummary;
  assert.equal(nokStats.pageId, 'page-noktura');
  assert.ok(nokStats.renderedNodes >= 10);
  assert.ok(spy.calls.some((c) => c.op === 'fillText' && String(c.args[0]).startsWith('Hero Landing')));

  // Viewport hit test finds Primary Button on Noktura
  const btnScreen = engine.documentToViewport({ x: 180, y: 470 });
  assert.equal(engine.hitTest(btnScreen)?.id, 'node-rect-primary-btn');

  // Switch page to TikTok & re-render
  spy.clearCalls();
  docEngine.setActivePage(doc.id, 'page-tiktok');
  engine.fitActivePage();
  engine.renderNow();
  const tikStats = engine.getRenderStats().lastRenderSummary;
  assert.equal(tikStats.pageId, 'page-tiktok');
  assert.ok(spy.calls.some((c) => c.op === 'fillText' && String(c.args[0]).startsWith('Mobile Feed Frame')));

  // Mutate node fill & visibility via Document Engine and confirm Canvas renders updated state
  spy.clearCalls();
  docEngine.updateNode('node-rect-tiktok-card', {
    fills: [{ type: 'SOLID', color: '#14AE5C', visible: true, opacity: 1 }],
  });
  engine.renderNow();
  assert.ok(spy.calls.some((c) => c.op === 'fill' && c.fillStyle === '#14AE5C'));

  spy.clearCalls();
  docEngine.updateNode('node-rect-tiktok-card', { visible: false });
  engine.renderNow();
  assert.equal(spy.calls.some((c) => c.op === 'fill' && c.fillStyle === '#14AE5C'), false);

  engine.destroy();
});

test('Stacking order regression: index 0 renders last (frontmost), last index renders first (backmost), reorderNode syncs redraw and hit-test', () => {
  const docEngine = createDocumentEngine();
  const doc = docEngine.createDocument({ id: 'doc-stack', name: 'Stacking Order Test' });
  const page = docEngine.createPage(doc.id, {
    id: 'page-stack',
    name: 'Stack Page',
    backgroundColor: '#202020',
    setActive: true,
  });

  const getShapeFillOrder = (spy) =>
    spy.calls.filter((c) => c.op === 'fill').map((c) => c.fillStyle);

  // 1. Overlapping root layers:
  // Layers panel order (index 0 = top / visually frontmost; last index = bottom / visually backmost)
  docEngine.createNode(page.id, {
    id: 'layer-top-red',
    type: NODE_TYPES.RECTANGLE,
    name: 'Top Red',
    position: { x: 100, y: 100 },
    size: { width: 120, height: 120 },
    fills: [{ type: 'SOLID', color: '#FF0000', visible: true, opacity: 1 }],
  });
  docEngine.createNode(page.id, {
    id: 'layer-mid-green',
    type: NODE_TYPES.RECTANGLE,
    name: 'Mid Green',
    position: { x: 100, y: 100 },
    size: { width: 120, height: 120 },
    fills: [{ type: 'SOLID', color: '#00FF00', visible: true, opacity: 1 }],
  });
  docEngine.createNode(page.id, {
    id: 'layer-bottom-blue',
    type: NODE_TYPES.RECTANGLE,
    name: 'Bottom Blue',
    position: { x: 100, y: 100 },
    size: { width: 120, height: 120 },
    fills: [{ type: 'SOLID', color: '#0000FF', visible: true, opacity: 1 }],
  });

  const spy = createSpyContext();
  const engine = createCanvasEngine({
    ctx: spy.ctx,
    documentEngine: docEngine,
    documentId: doc.id,
    viewport: { width: 800, height: 600, dpr: 1 },
    showFrameLabels: false,
  });

  // Document Engine / Layers panel order remains untouched (single source of truth)
  assert.deepEqual(
    docEngine.flattenNodeTree(page.id).map((e) => e.node.id),
    ['layer-top-red', 'layer-mid-green', 'layer-bottom-blue'],
  );

  // Canvas draws bottommost first (#0000FF) through topmost last (#FF0000)
  engine.renderNow();
  assert.deepEqual(getShapeFillOrder(spy), ['#0000FF', '#00FF00', '#FF0000']);
  // Index 0 (visually frontmost) wins hit-test
  assert.equal(hitTestPage(docEngine, page.id, { x: 150, y: 150 })?.id, 'layer-top-red');
  assert.equal(engine.hitTest({ x: 150, y: 150 })?.id, 'layer-top-red');

  // Reorder topmost node to bottom (index 2) -> renders FIRST (behind); layer-mid-green becomes index 0 (frontmost)
  docEngine.reorderNode('layer-top-red', 2);
  assert.deepEqual(
    docEngine.flattenNodeTree(page.id).map((e) => e.node.id),
    ['layer-mid-green', 'layer-bottom-blue', 'layer-top-red'],
  );
  spy.clearCalls();
  engine.renderNow();
  assert.deepEqual(getShapeFillOrder(spy), ['#FF0000', '#0000FF', '#00FF00']);
  assert.equal(hitTestPage(docEngine, page.id, { x: 150, y: 150 })?.id, 'layer-mid-green');
  assert.equal(engine.hitTest({ x: 150, y: 150 })?.id, 'layer-mid-green');

  // Reorder layer-top-red back to top (index 0) -> renders LAST (frontmost) immediately with no stale cache
  docEngine.reorderNode('layer-top-red', 0);
  assert.deepEqual(
    docEngine.flattenNodeTree(page.id).map((e) => e.node.id),
    ['layer-top-red', 'layer-mid-green', 'layer-bottom-blue'],
  );
  spy.clearCalls();
  engine.renderNow();
  assert.deepEqual(getShapeFillOrder(spy), ['#0000FF', '#00FF00', '#FF0000']);
  assert.equal(hitTestPage(docEngine, page.id, { x: 150, y: 150 })?.id, 'layer-top-red');
  assert.equal(engine.hitTest({ x: 150, y: 150 })?.id, 'layer-top-red');

  // Error handling for reorderNode
  assert.throws(() => docEngine.reorderNode('missing-id', 0), (err) => err.code === 'NODE_NOT_FOUND');
  assert.throws(() => docEngine.reorderNode('layer-top-red', 1.5), (err) => err.code === 'INVALID_INDEX');

  engine.destroy();
});

test('Stacking order regression: nested FRAME and GROUP render parent-before-children, bottom-to-top siblings, and front-to-back hit-test', () => {
  const docEngine = createDocumentEngine();
  const doc = docEngine.createDocument({ id: 'doc-nested-stack', name: 'Nested Stack Test' });
  const page = docEngine.createPage(doc.id, {
    id: 'page-nested-stack',
    name: 'Nested',
    backgroundColor: '#202020',
    setActive: true,
  });

  const getShapeFillOrder = (spy) =>
    spy.calls.filter((c) => c.op === 'fill').map((c) => c.fillStyle);

  const outerFrame = docEngine.createNode(page.id, {
    id: 'outer-frame',
    type: NODE_TYPES.FRAME,
    name: 'Outer Frame',
    position: { x: 50, y: 50 },
    size: { width: 300, height: 300 },
    fills: [{ type: 'SOLID', color: '#111111', visible: true, opacity: 1 }],
    metadata: { clipContent: true },
  });

  docEngine.createNode(page.id, {
    id: 'rect-first',
    type: NODE_TYPES.RECTANGLE,
    name: 'First Child',
    parentId: outerFrame.id,
    position: { x: 80, y: 80 },
    size: { width: 150, height: 150 },
    fills: [{ type: 'SOLID', color: '#AA0000', visible: true, opacity: 1 }],
  });

  const groupMid = docEngine.createNode(page.id, {
    id: 'group-mid',
    type: NODE_TYPES.GROUP,
    name: 'Middle Group',
    parentId: outerFrame.id,
    position: { x: 80, y: 80 },
    size: { width: 150, height: 150 },
  });

  docEngine.createNode(page.id, {
    id: 'group-child-top',
    type: NODE_TYPES.RECTANGLE,
    name: 'Group Top Child',
    parentId: groupMid.id,
    position: { x: 80, y: 80 },
    size: { width: 150, height: 150 },
    fills: [{ type: 'SOLID', color: '#BBBB00', visible: true, opacity: 1 }],
  });

  docEngine.createNode(page.id, {
    id: 'group-child-bottom',
    type: NODE_TYPES.RECTANGLE,
    name: 'Group Bottom Child',
    parentId: groupMid.id,
    position: { x: 80, y: 80 },
    size: { width: 150, height: 150 },
    fills: [{ type: 'SOLID', color: '#00BBBB', visible: true, opacity: 1 }],
  });

  const innerFrame = docEngine.createNode(page.id, {
    id: 'inner-frame',
    type: NODE_TYPES.FRAME,
    name: 'Inner Frame',
    parentId: outerFrame.id,
    position: { x: 80, y: 80 },
    size: { width: 150, height: 150 },
    fills: [{ type: 'SOLID', color: '#333333', visible: true, opacity: 1 }],
    metadata: { clipContent: true },
  });

  docEngine.createNode(page.id, {
    id: 'inner-frame-child',
    type: NODE_TYPES.RECTANGLE,
    name: 'Inner Frame Child',
    parentId: innerFrame.id,
    position: { x: 80, y: 80 },
    size: { width: 150, height: 150 },
    fills: [{ type: 'SOLID', color: '#00AA00', visible: true, opacity: 1 }],
  });

  const spy = createSpyContext();
  const engine = createCanvasEngine({
    ctx: spy.ctx,
    documentEngine: docEngine,
    documentId: doc.id,
    viewport: { width: 800, height: 600, dpr: 1 },
    showFrameLabels: false,
  });

  // 1. Document Engine order remains exact Layers top-to-bottom order
  assert.deepEqual(
    docEngine.flattenNodeTree(page.id).map((e) => e.node.id),
    [
      'outer-frame',
      'rect-first',
      'group-mid',
      'group-child-top',
      'group-child-bottom',
      'inner-frame',
      'inner-frame-child',
    ],
  );
  // Parent renders before children; siblings draw bottom-to-top (inner-frame -> group-mid -> rect-first)
  engine.renderNow();
  assert.deepEqual(getShapeFillOrder(spy), ['#111111', '#333333', '#00AA00', '#00BBBB', '#BBBB00', '#AA0000']);
  // Index 0 sibling (rect-first) is visually frontmost and wins hit-test
  assert.equal(hitTestPage(docEngine, page.id, { x: 120, y: 120 })?.id, 'rect-first');

  // 2. Move inner-frame to index 0 of outer-frame -> draws LAST (frontmost); child wins over parent surface
  docEngine.reorderNode('inner-frame', 0);
  spy.clearCalls();
  engine.renderNow();
  assert.deepEqual(getShapeFillOrder(spy), ['#111111', '#00BBBB', '#BBBB00', '#AA0000', '#333333', '#00AA00']);
  assert.equal(hitTestPage(docEngine, page.id, { x: 120, y: 120 })?.id, 'inner-frame-child');

  // 3. Swap children inside nested GROUP -> group-child-bottom moves to index 0 of group-mid & draws after group-child-top
  docEngine.reorderNode('group-child-top', 1);
  spy.clearCalls();
  engine.renderNow();
  assert.deepEqual(getShapeFillOrder(spy), ['#111111', '#BBBB00', '#00BBBB', '#AA0000', '#333333', '#00AA00']);
  assert.equal(hitTestPage(docEngine, page.id, { x: 120, y: 120 })?.id, 'inner-frame-child');

  // 4. Move group-mid to index 0 of outer-frame -> group-child-bottom (index 0 in group-mid) renders LAST & wins hit-test
  docEngine.reorderNode('group-mid', 0);
  spy.clearCalls();
  engine.renderNow();
  assert.deepEqual(getShapeFillOrder(spy), ['#111111', '#AA0000', '#333333', '#00AA00', '#BBBB00', '#00BBBB']);
  assert.equal(hitTestPage(docEngine, page.id, { x: 120, y: 120 })?.id, 'group-child-bottom');

  // 5. Verify hit outside outer-frame clipped bounds does not match nested children
  assert.equal(hitTestPage(docEngine, page.id, { x: 10, y: 10 }), null);

  // 6. Clipped child extending beyond a frontmost frame must NOT block hit on a sibling underneath outside frame bounds
  const clipPage = docEngine.createPage(doc.id, {
    id: 'page-clip-overlap',
    name: 'Clip Overlap',
    backgroundColor: '#202020',
  });
  const clipFrame = docEngine.createNode(clipPage.id, {
    id: 'clip-host-frame',
    type: NODE_TYPES.FRAME,
    name: 'Clip Host Frame',
    position: { x: 100, y: 100 },
    size: { width: 100, height: 100 },
    fills: [{ type: 'SOLID', color: '#444444', visible: true, opacity: 1 }],
    metadata: { clipContent: true },
  });
  docEngine.createNode(clipPage.id, {
    id: 'clipped-overflow-child',
    type: NODE_TYPES.RECTANGLE,
    name: 'Clipped Overflow Child',
    parentId: clipFrame.id,
    position: { x: 150, y: 120 },
    size: { width: 150, height: 60 },
    fills: [{ type: 'SOLID', color: '#FF5500', visible: true, opacity: 1 }],
  });
  docEngine.createNode(clipPage.id, {
    id: 'behind-outside-sibling',
    type: NODE_TYPES.RECTANGLE,
    name: 'Behind Outside Sibling',
    position: { x: 220, y: 120 },
    size: { width: 80, height: 60 },
    fills: [{ type: 'SOLID', color: '#0055FF', visible: true, opacity: 1 }],
  });

  // Inside clipFrame -> clipped-overflow-child (frontmost) wins
  assert.equal(hitTestPage(docEngine, clipPage.id, { x: 170, y: 150 })?.id, 'clipped-overflow-child');
  // Outside clipFrame -> clipped child is ignored, so sibling underneath is hit
  assert.equal(hitTestPage(docEngine, clipPage.id, { x: 240, y: 150 })?.id, 'behind-outside-sibling');

  engine.destroy();
});
