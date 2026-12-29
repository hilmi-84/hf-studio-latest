import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {
  bootstrapAdminClient,
  createAuthenticatedEditorProject,
  withIsolatedServer,
} from './helpers/testServer.js';
import {
  createDocumentEngine,
  createInitialDocument,
} from '../packages/document-engine/src/index.js';
import {
  createCanvasEngine,
  documentToViewport,
  hitTestPage,
  isPointInNode,
  renderLineShape,
  viewportToDocument,
} from '../packages/canvas-engine/src/index.js';
import {
  SELECTION_MODES,
  buildDrawnNodeInput,
  computeDrawnGeometry,
  createSelectionEngine,
  getHandleCursor,
  getLineEndpointsInDoc,
  getResizeHandleCursor,
  isArrowNode,
  isLineNode,
} from '../packages/editor-core/src/index.js';

function createLineRenderSpy() {
  const calls = [];
  const ctx = {
    strokeStyle: '#000',
    fillStyle: '#000',
    lineWidth: 1,
    lineCap: 'butt',
    lineJoin: 'miter',
    globalAlpha: 1,
    setLineDash() {},
    setTransform() {},
    translate() {},
    rotate() {},
    clearRect() {},
    fillRect() {},
    beginPath() { calls.push({ name: 'beginPath', args: [] }); },
    closePath() {},
    moveTo(x, y) { calls.push({ name: 'moveTo', args: [x, y] }); },
    lineTo(x, y) { calls.push({ name: 'lineTo', args: [x, y] }); },
    bezierCurveTo() {},
    ellipse() {},
    rect() {},
    clip() {},
    fill() {},
    stroke() { calls.push({ name: 'stroke', args: [] }); },
    fillText() {},
    measureText(str) { return { width: String(str).length * 7 }; },
    save() {},
    restore() {},
  };
  return { ctx, calls };
}

function setupWorkspace() {
  const engine = createDocumentEngine();
  const doc = createInitialDocument(engine);
  const pageId = doc.activePageId;
  const selectionEngine = createSelectionEngine({
    documentEngine: engine,
    documentId: doc.id,
  });
  return { doc, engine, pageId, selectionEngine };
}

function createLineNode(engine, pageId, toolId, startDoc, endDoc, overrides = {}) {
  const geom = computeDrawnGeometry(toolId, startDoc, endDoc);
  const input = buildDrawnNodeInput(toolId, geom, { index: 0, ...overrides });
  return engine.createNode(pageId, {
    ...input,
    rotation: overrides.rotation ?? 0,
  });
}

function assertPointNear(actual, expected, tolerance = 0.05, label = 'point') {
  assert.ok(
    Math.abs(actual.x - expected.x) <= tolerance && Math.abs(actual.y - expected.y) <= tolerance,
    `${label} mismatch: got (${actual.x}, ${actual.y}), expected (${expected.x}, ${expected.y})`,
  );
}



test('Stage 07 UX: resize cursor mapping for all 8 handles at 0°, 45°, 90°, 135°, 180°, 270°, and -45°', () => {
  const expectedByAngle = {
    0: {
      nw: 'nwse-resize',
      se: 'nwse-resize',
      ne: 'nesw-resize',
      sw: 'nesw-resize',
      e: 'ew-resize',
      w: 'ew-resize',
      n: 'ns-resize',
      s: 'ns-resize',
    },
    45: {
      nw: 'ns-resize',
      se: 'ns-resize',
      ne: 'ew-resize',
      sw: 'ew-resize',
      e: 'nwse-resize',
      w: 'nwse-resize',
      n: 'nesw-resize',
      s: 'nesw-resize',
    },
    90: {
      nw: 'nesw-resize',
      se: 'nesw-resize',
      ne: 'nwse-resize',
      sw: 'nwse-resize',
      e: 'ns-resize',
      w: 'ns-resize',
      n: 'ew-resize',
      s: 'ew-resize',
    },
    135: {
      nw: 'ew-resize',
      se: 'ew-resize',
      ne: 'ns-resize',
      sw: 'ns-resize',
      e: 'nesw-resize',
      w: 'nesw-resize',
      n: 'nwse-resize',
      s: 'nwse-resize',
    },
    180: {
      nw: 'nwse-resize',
      se: 'nwse-resize',
      ne: 'nesw-resize',
      sw: 'nesw-resize',
      e: 'ew-resize',
      w: 'ew-resize',
      n: 'ns-resize',
      s: 'ns-resize',
    },
    270: {
      nw: 'nesw-resize',
      se: 'nesw-resize',
      ne: 'nwse-resize',
      sw: 'nwse-resize',
      e: 'ns-resize',
      w: 'ns-resize',
      n: 'ew-resize',
      s: 'ew-resize',
    },
    '-45': {
      nw: 'ew-resize',
      se: 'ew-resize',
      ne: 'ns-resize',
      sw: 'ns-resize',
      e: 'nesw-resize',
      w: 'nesw-resize',
      n: 'nwse-resize',
      s: 'nwse-resize',
    },
  };

  for (const [angle, mapping] of Object.entries(expectedByAngle)) {
    for (const [handle, expectedCursor] of Object.entries(mapping)) {
      assert.equal(
        getResizeHandleCursor(handle, Number(angle)),
        expectedCursor,
        `handle=${handle} rotation=${angle}`,
      );
    }
  }

  assert.equal(getResizeHandleCursor('invalid', 0), 'default');
  assert.equal(getHandleCursor('rotate', 0), 'grab');
  assert.equal(getHandleCursor('rotate', 45, { isTransforming: true }), 'grabbing');
  assert.equal(getHandleCursor('endpoint-start', 0), 'move');
  assert.equal(getHandleCursor('endpoint-end', 90), 'move');
});

test('Stage 07 UX: single Line and Arrow selections expose start/end endpoints; non-lines & curves do not', () => {
  const { engine, pageId, selectionEngine } = setupWorkspace();
  const line = createLineNode(engine, pageId, 'line', { x: 100, y: 100 }, { x: 240, y: 180 });
  const arrow = createLineNode(engine, pageId, 'arrow', { x: 300, y: 120 }, { x: 420, y: 120 });
  const rect = engine.createNode(pageId, {
    type: 'RECTANGLE',
    name: 'Box',
    position: { x: 10, y: 10 },
    size: { width: 80, height: 60 },
  });
  const curve = engine.createNode(pageId, {
    type: 'LINE',
    name: 'Curve',
    position: { x: 20, y: 200 },
    size: { width: 120, height: 60 },
    metadata: { variant: 'curve' },
  });

  assert.equal(isLineNode(line), true);
  assert.equal(isArrowNode(line), false);
  assert.equal(isLineNode(arrow), true);
  assert.equal(isArrowNode(arrow), true);
  assert.equal(isLineNode(rect), false);
  assert.equal(isLineNode(curve), false);

  selectionEngine.select(line.id);
  const lineEp = selectionEngine.getEndpointPositions();
  assert.ok(lineEp);
  assert.equal(lineEp.isArrow, false);
  assert.equal(lineEp.nodeId, line.id);
  assertPointNear(lineEp.start, { x: 100, y: 100 });
  assertPointNear(lineEp.end, { x: 240, y: 180 });

  selectionEngine.select(arrow.id);
  const arrowEp = selectionEngine.getEndpointPositions();
  assert.ok(arrowEp);
  assert.equal(arrowEp.isArrow, true);
  assertPointNear(arrowEp.start, { x: 300, y: 120 });
  assertPointNear(arrowEp.end, { x: 420, y: 120 });

  selectionEngine.select(rect.id);
  assert.equal(selectionEngine.getEndpointPositions(), null);

  selectionEngine.select(curve.id);
  assert.equal(selectionEngine.getEndpointPositions(), null);

  // Multi-selection disables single-line endpoint editing handles
  selectionEngine.selectMultiple([line.id, arrow.id]);
  assert.equal(selectionEngine.getEndpointPositions(), null);
});

test('Stage 07 UX: dragging Line start and end endpoints updates independently and keeps opposite point pinned', () => {
  const { engine, pageId, selectionEngine } = setupWorkspace();
  const line = createLineNode(engine, pageId, 'line', { x: 100, y: 100 }, { x: 260, y: 180 });
  selectionEngine.select(line.id);

  // Move start endpoint -> end must stay pinned at (260, 180)
  assert.equal(selectionEngine.startEndpointEdit('start', { x: 100, y: 100 }), true);
  assert.equal(selectionEngine.getSelectionMode(), SELECTION_MODES.ENDPOINT);
  selectionEngine.updateEndpointEdit({ x: 320, y: 90 });
  selectionEngine.endEndpointEdit({ x: 320, y: 90 });
  assert.equal(selectionEngine.getSelectionMode(), SELECTION_MODES.IDLE);

  let updated = engine.getNode(line.id);
  let eps = getLineEndpointsInDoc(updated);
  assertPointNear(eps.start, { x: 320, y: 90 }, 0.05, 'moved line start');
  assertPointNear(eps.end, { x: 260, y: 180 }, 0.05, 'pinned line end');

  // Move end endpoint -> start must stay pinned at (320, 90)
  assert.equal(selectionEngine.startEndpointEdit('end', { x: 260, y: 180 }), true);
  selectionEngine.updateEndpointEdit({ x: 150, y: 240 });
  selectionEngine.endEndpointEdit({ x: 150, y: 240 });

  updated = engine.getNode(line.id);
  eps = getLineEndpointsInDoc(updated);
  assertPointNear(eps.start, { x: 320, y: 90 }, 0.05, 'pinned line start');
  assertPointNear(eps.end, { x: 150, y: 240 }, 0.05, 'moved line end');
});

test('Stage 07 UX: dragging Arrow start or end keeps arrowhead anchored on end and re-orients accurately', () => {
  const { engine, pageId, selectionEngine } = setupWorkspace();
  const arrow = createLineNode(engine, pageId, 'arrow', { x: 100, y: 100 }, { x: 200, y: 100 });
  selectionEngine.select(arrow.id);

  // Move START past END (reverse direction) -> arrowhead MUST stay on END (200, 100)!
  selectionEngine.startEndpointEdit('start', { x: 100, y: 100 });
  selectionEngine.endEndpointEdit({ x: 300, y: 100 });

  let node = engine.getNode(arrow.id);
  let eps = getLineEndpointsInDoc(node);
  assert.equal(eps.isArrow, true);
  assertPointNear(eps.start, { x: 300, y: 100 }, 0.05, 'arrow start moved right of end');
  assertPointNear(eps.end, { x: 200, y: 100 }, 0.05, 'arrow end stayed pinned');

  let spy = createLineRenderSpy();
  renderLineShape(spy.ctx, node);
  const firstArrowTipCall = spy.calls.filter((c) => c.name === 'lineTo')[1];
  assert.ok(firstArrowTipCall, 'arrowhead stroke must be rendered');
  assertPointNear(
    { x: firstArrowTipCall.args[0], y: firstArrowTipCall.args[1] },
    { x: 200, y: 100 },
    0.05,
    'arrowhead tip after moving start',
  );

  // Move END upward -> arrowhead MUST move to new end (200, 20)!
  selectionEngine.startEndpointEdit('end', { x: 200, y: 100 });
  selectionEngine.endEndpointEdit({ x: 200, y: 20 });

  node = engine.getNode(arrow.id);
  eps = getLineEndpointsInDoc(node);
  assertPointNear(eps.start, { x: 300, y: 100 }, 0.05, 'arrow start stayed pinned');
  assertPointNear(eps.end, { x: 200, y: 20 }, 0.05, 'arrow end moved');

  spy = createLineRenderSpy();
  renderLineShape(spy.ctx, node);
  const secondArrowTipCall = spy.calls.filter((c) => c.name === 'lineTo')[1];
  assert.ok(secondArrowTipCall, 'arrowhead stroke must be rendered after end edit');
  assertPointNear(
    { x: secondArrowTipCall.args[0], y: secondArrowTipCall.args[1] },
    { x: 200, y: 20 },
    0.05,
    'arrowhead tip after moving end',
  );
});

test('Stage 07 UX: moving Line/Arrow body translates both endpoints together', () => {
  const { engine, pageId, selectionEngine } = setupWorkspace();
  const arrow = createLineNode(engine, pageId, 'arrow', { x: 80, y: 120 }, { x: 220, y: 180 });
  selectionEngine.select(arrow.id);

  selectionEngine.startMove({ x: 150, y: 150 });
  selectionEngine.endMove({ x: 190, y: 125 }); // delta (+40, -25)

  const moved = engine.getNode(arrow.id);
  const eps = getLineEndpointsInDoc(moved);
  assertPointNear(eps.start, { x: 120, y: 95 });
  assertPointNear(eps.end, { x: 260, y: 155 });
  assert.equal(eps.isArrow, true);
});

test('Stage 07 UX: Shift modifier snaps endpoint angle to 15° increments', () => {
  const { engine, pageId, selectionEngine } = setupWorkspace();
  const line = createLineNode(engine, pageId, 'line', { x: 100, y: 100 }, { x: 200, y: 100 });
  selectionEngine.select(line.id);

  // Pull toward ~42° -> should snap to 45°
  selectionEngine.startEndpointEdit('end', { x: 200, y: 100 });
  const outcome = selectionEngine.endEndpointEdit({ x: 180, y: 172 }, { shiftKey: true });
  assert.ok(outcome);
  const eps = getLineEndpointsInDoc(engine.getNode(line.id));
  const angleDeg = (Math.atan2(eps.end.y - eps.start.y, eps.end.x - eps.start.x) * 180) / Math.PI;
  assert.ok(Math.abs(angleDeg - 45) <= 0.5, `Expected angle snapped to 45°, got ${angleDeg}`);
});

test('Stage 07 UX: cancel/Escape/pointercancel restores exact geometry including rotation and metadata', () => {
  const { engine, pageId, selectionEngine } = setupWorkspace();
  const arrow = createLineNode(
    engine,
    pageId,
    'arrow',
    { x: 100, y: 100 },
    { x: 220, y: 160 },
    { rotation: 30 },
  );
  const before = JSON.parse(JSON.stringify(engine.getNode(arrow.id)));
  const beforeEps = getLineEndpointsInDoc(before);

  selectionEngine.select(arrow.id);
  selectionEngine.startEndpointEdit('end', beforeEps.end);
  selectionEngine.updateEndpointEdit({ x: 400, y: 30 });
  assert.equal(selectionEngine.getSelectionMode(), SELECTION_MODES.ENDPOINT);

  // Simulate Escape / pointercancel / lostpointercapture rollback via cancelTransform()
  assert.equal(selectionEngine.cancelTransform(), true);
  assert.equal(selectionEngine.getSelectionMode(), SELECTION_MODES.IDLE);

  const after = engine.getNode(arrow.id);
  assert.deepEqual(after.position, before.position);
  assert.deepEqual(after.size, before.size);
  assert.equal(after.rotation, before.rotation);
  assert.deepEqual(after.metadata, before.metadata);
});

test('Stage 07 UX: rotated Line/Arrow endpoint edit pins exact world opposite endpoint and supports zoom levels', () => {
  const { engine, pageId, selectionEngine } = setupWorkspace();
  const arrow = createLineNode(
    engine,
    pageId,
    'arrow',
    { x: 100, y: 100 },
    { x: 200, y: 100 },
    { rotation: 90 },
  );

  // Rotated 90° around center (150, 100):
  // start (100, 100) -> (150, 50)
  // end   (200, 100) -> (150, 150)
  const initialEps = getLineEndpointsInDoc(arrow);
  assertPointNear(initialEps.start, { x: 150, y: 50 });
  assertPointNear(initialEps.end, { x: 150, y: 150 });

  selectionEngine.select(arrow.id);
  selectionEngine.startEndpointEdit('end', initialEps.end);
  selectionEngine.endEndpointEdit({ x: 250, y: 150 });

  const updated = engine.getNode(arrow.id);
  const updatedEps = getLineEndpointsInDoc(updated);
  assertPointNear(updatedEps.start, { x: 150, y: 50 }, 0.05, 'rotated start stays pinned');
  assertPointNear(updatedEps.end, { x: 250, y: 150 }, 0.05, 'rotated end moves accurately');

  // Verify viewport <-> document round-trip across 25%, 50%, 100%, 200% zoom with pan offset
  for (const zoom of [0.25, 0.5, 1, 2]) {
    const cam = { x: -120, y: -40, zoom };
    const startVp = documentToViewport(updatedEps.start, cam);
    const endVp = documentToViewport(updatedEps.end, cam);
    assertPointNear(viewportToDocument(startVp, cam), updatedEps.start, 0.01, `start @${zoom}`);
    assertPointNear(viewportToDocument(endVp, cam), updatedEps.end, 0.01, `end @${zoom}`);
  }
});

test('Stage 07 UX: hit-testing respects edited Line/Arrow segments and preserves DEC-010 layer stacking', () => {
  const { doc, engine, pageId, selectionEngine } = setupWorkspace();
  const rect = engine.createNode(pageId, {
    type: 'RECTANGLE',
    name: 'Back Rect',
    index: 0,
    position: { x: 100, y: 100 },
    size: { width: 200, height: 200 },
  });
  const line = createLineNode(engine, pageId, 'line', { x: 120, y: 120 }, { x: 280, y: 120 }); // index 0 = frontmost

  selectionEngine.select(line.id);
  selectionEngine.startEndpointEdit('end', { x: 280, y: 120 });
  selectionEngine.endEndpointEdit({ x: 280, y: 280 });

  const edited = engine.getNode(line.id);
  // New diagonal midpoint (200, 200) must hit the line first (index 0 frontmost per DEC-010)
  const hitMid = hitTestPage(engine, pageId, { x: 200, y: 200 });
  assert.equal(hitMid?.id, line.id);

  // Old top-right position (275, 120) must now miss the line and hit the rectangle behind it
  assert.equal(isPointInNode({ x: 275, y: 120 }, edited), false);
  const hitOld = hitTestPage(engine, pageId, { x: 275, y: 120 });
  assert.equal(hitOld?.id, rect.id);

  // Verify Canvas Engine instance picks up updated hit-test seamlessly
  const spy = createLineRenderSpy();
  const canvasEngine = createCanvasEngine({
    ctx: spy.ctx,
    documentEngine: engine,
    documentId: doc.id,
    viewport: { width: 800, height: 600, dpr: 1 },
    autoStart: false,
  });
  assert.equal(canvasEngine.hitTestDocumentPoint({ x: 200, y: 200 })?.id, line.id);
  canvasEngine.destroy();
});

test('Stage 07 UX: SSR viewport renders dedicated endpoint handles with no inline handlers or styles', async () => {
  const editorCss = await fs.readFile('apps/web/public/css/editor.css', 'utf8');
  assert.match(editorCss, /\.hf-fig-canvas-viewport\.is-dragging-cursor/);
  assert.match(editorCss, /\.selection-overlay\.is-line-selected/);
  assert.match(editorCss, /\.selection-endpoint-handle/);
  assert.match(editorCss, /cursor:\s*move/);

  await withIsolatedServer(async ({ baseUrl }) => {
    const client = await bootstrapAdminClient(baseUrl);
    const project = await createAuthenticatedEditorProject(client, { title: 'UX Check', template: 'blank' });
    const { res, text: html } = await client.getHtml(project.editorUrl);
    assert.equal(res.status, 200);
    assert.match(html, /data-selection-endpoints/);
    assert.match(html, /data-endpoint-handle="start"/);
    assert.match(html, /data-endpoint-handle="end"/);
    assert.doesNotMatch(html, /\sstyle="/);
    assert.doesNotMatch(html, /\son[a-z]+=/i);

    const modRes = await fetch(`${baseUrl}/packages/editor-core/src/selection/endpointOperation.js`);
    assert.equal(modRes.status, 200);
  });
});
