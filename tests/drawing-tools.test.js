import test from 'node:test';
import assert from 'node:assert/strict';
import { withIsolatedServer } from './helpers/testServer.js';
import {
  NODE_TYPES,
  createDocumentEngine,
  createInitialDocument,
  isContainerNodeType,
} from '../packages/document-engine/src/index.js';
import {
  createCanvasEngine,
  viewportToDocument,
  hitTestPage,
  isPointInNode,
} from '../packages/canvas-engine/src/index.js';
import {
  DRAWING_TOOL_IDS,
  DEFAULT_MIN_DRAW_SIZE,
  LINE_SNAP_STEP_DEG,
  isDrawingTool,
  computeDrawnGeometry,
  isValidDrawnGeometry,
  getNextDrawnLayerName,
  buildDrawnNodeInput,
  buildDraftPreviewNode,
  createDrawingSession,
  createSelectionEngine,
} from '../packages/editor-core/src/index.js';
import { getToolById, isPlaceholderTool, matchToolShortcut } from '../packages/shared/src/index.js';

function createSpyContext() {
  const calls = [];
  const stateStack = [];
  let state = {
    globalAlpha: 1,
    fillStyle: '#000',
    strokeStyle: '#000',
    lineWidth: 1,
    lineCap: 'butt',
    lineJoin: 'miter',
    font: '12px sans-serif',
    textAlign: 'left',
    textBaseline: 'alphabetic',
  };

  const record = (name, args) => calls.push({ name, args, strokeStyle: state.strokeStyle, fillStyle: state.fillStyle, lineWidth: state.lineWidth });

  const ctx = {
    get globalAlpha() { return state.globalAlpha; },
    set globalAlpha(v) { state.globalAlpha = v; },
    get fillStyle() { return state.fillStyle; },
    set fillStyle(v) { state.fillStyle = v; },
    get strokeStyle() { return state.strokeStyle; },
    set strokeStyle(v) { state.strokeStyle = v; },
    get lineWidth() { return state.lineWidth; },
    set lineWidth(v) { state.lineWidth = v; },
    get lineCap() { return state.lineCap; },
    set lineCap(v) { state.lineCap = v; },
    get lineJoin() { return state.lineJoin; },
    set lineJoin(v) { state.lineJoin = v; },
    get font() { return state.font; },
    set font(v) { state.font = v; },
    get textAlign() { return state.textAlign; },
    set textAlign(v) { state.textAlign = v; },
    get textBaseline() { return state.textBaseline; },
    set textBaseline(v) { state.textBaseline = v; },
    save() { stateStack.push({ ...state }); record('save', []); },
    restore() { if (stateStack.length) state = stateStack.pop(); record('restore', []); },
    setTransform(...args) { record('setTransform', args); },
    translate(...args) { record('translate', args); },
    rotate(...args) { record('rotate', args); },
    clearRect(...args) { record('clearRect', args); },
    fillRect(...args) { record('fillRect', args); },
    strokeRect(...args) { record('strokeRect', args); },
    beginPath() { record('beginPath', []); },
    closePath() { record('closePath', []); },
    moveTo(...args) { record('moveTo', args); },
    lineTo(...args) { record('lineTo', args); },
    quadraticCurveTo(...args) { record('quadraticCurveTo', args); },
    bezierCurveTo(...args) { record('bezierCurveTo', args); },
    ellipse(...args) { record('ellipse', args); },
    rect(...args) { record('rect', args); },
    clip() { record('clip', []); },
    fill() { record('fill', []); },
    stroke() { record('stroke', []); },
    setLineDash(...args) { record('setLineDash', args); },
    fillText(...args) { record('fillText', args); },
    measureText(str) { return { width: String(str).length * 7 }; },
  };

  return { ctx, calls };
}



test('Stage 07 tool registry: drawing tools are active with canonical shortcuts', () => {
  assert.deepEqual(DRAWING_TOOL_IDS, ['rectangle', 'ellipse', 'line', 'arrow', 'frame', 'section']);
  for (const id of DRAWING_TOOL_IDS) {
    assert.equal(isDrawingTool(id), true);
    assert.equal(isPlaceholderTool(id), false);
    assert.equal(getToolById(id)?.status, 'active');
  }
  assert.equal(isDrawingTool('move'), false);
  assert.equal(isDrawingTool('hand'), false);
  assert.equal(isDrawingTool('text'), false);
  assert.equal(isDrawingTool('pen'), false);
  assert.equal(isDrawingTool('comment'), false);
  assert.equal(matchToolShortcut('r')?.id, 'rectangle');
  assert.equal(matchToolShortcut('o')?.id, 'ellipse');
  assert.equal(matchToolShortcut('l')?.id, 'line');
  assert.equal(matchToolShortcut('l', { shiftKey: true })?.id, 'arrow');
  assert.equal(matchToolShortcut('f')?.id, 'frame');
  assert.equal(matchToolShortcut('s', { shiftKey: true })?.id, 'section');
  assert.equal(isContainerNodeType(NODE_TYPES.SECTION), true);
  assert.equal(isContainerNodeType(NODE_TYPES.FRAME), true);
});

test('Stage 07 geometry & modifiers: Shift 1:1 ratio, Alt center-origin, reversed drags, and 15° line snapping', () => {
  // Reversed rectangle drag (bottom-right to top-left)
  const rect = computeDrawnGeometry('rectangle', { x: 200, y: 150 }, { x: 100, y: 90 });
  assert.deepEqual(rect.position, { x: 100, y: 90 });
  assert.deepEqual(rect.size, { width: 100, height: 60 });

  // Shift forces 1:1 square preserving drag quadrant
  const square = computeDrawnGeometry('rectangle', { x: 100, y: 100 }, { x: 220, y: 150 }, { shiftKey: true });
  assert.deepEqual(square.position, { x: 100, y: 100 });
  assert.deepEqual(square.size, { width: 120, height: 120 });

  // Alt draws from center
  const centeredEllipse = computeDrawnGeometry('ellipse', { x: 300, y: 200 }, { x: 350, y: 230 }, { altKey: true });
  assert.deepEqual(centeredEllipse.position, { x: 250, y: 170 });
  assert.deepEqual(centeredEllipse.size, { width: 100, height: 60 });

  // Shift + Alt draws centered square
  const centeredSquare = computeDrawnGeometry('frame', { x: 300, y: 200 }, { x: 350, y: 220 }, { shiftKey: true, altKey: true });
  assert.deepEqual(centeredSquare.position, { x: 250, y: 150 });
  assert.deepEqual(centeredSquare.size, { width: 100, height: 100 });

  // Line snapping with Shift snaps to LINE_SNAP_STEP_DEG (15°)
  assert.equal(LINE_SNAP_STEP_DEG, 15);
  const snappedHoriz = computeDrawnGeometry('line', { x: 0, y: 0 }, { x: 100, y: 5 }, { shiftKey: true });
  assert.equal(snappedHoriz.start.x, 0);
  assert.equal(snappedHoriz.start.y, 0);
  assert.ok(Math.abs(snappedHoriz.end.y) < 0.01, `Expected horizontal snap, got y=${snappedHoriz.end.y}`);

  const snappedDiag = computeDrawnGeometry('arrow', { x: 100, y: 100 }, { x: 200, y: 192 }, { shiftKey: true });
  const angleDeg = (Math.atan2(snappedDiag.end.y - 100, snappedDiag.end.x - 100) * 180) / Math.PI;
  assert.ok(Math.abs(angleDeg - 45) < 0.5, `Expected ~45° snap, got ${angleDeg}`);

  // Reversed diagonal arrow preserves start/end via normalizedPoints
  const revArrow = computeDrawnGeometry('arrow', { x: 200, y: 200 }, { x: 100, y: 100 });
  assert.deepEqual(revArrow.position, { x: 100, y: 100 });
  assert.deepEqual(revArrow.size, { width: 100, height: 100 });
  assert.deepEqual(revArrow.normalizedPoints, [{ x: 1, y: 1 }, { x: 0, y: 0 }]);

  // Validation rejects degenerate zero-size & below-threshold gestures
  assert.equal(isValidDrawnGeometry('rectangle', computeDrawnGeometry('rectangle', { x: 10, y: 10 }, { x: 10, y: 10 })), false);
  assert.equal(isValidDrawnGeometry('rectangle', computeDrawnGeometry('rectangle', { x: 10, y: 10 }, { x: 12, y: 30 })), false);
  assert.equal(isValidDrawnGeometry('rectangle', computeDrawnGeometry('rectangle', { x: 10, y: 10 }, { x: 10 + DEFAULT_MIN_DRAW_SIZE, y: 10 + DEFAULT_MIN_DRAW_SIZE })), true);
  assert.equal(isValidDrawnGeometry('line', computeDrawnGeometry('line', { x: 0, y: 0 }, { x: 2, y: 0 })), false);
  assert.equal(isValidDrawnGeometry('line', computeDrawnGeometry('line', { x: 0, y: 0 }, { x: 40, y: 0 })), true); // horizontal line valid even with height=0!
  assert.equal(isValidDrawnGeometry('arrow', computeDrawnGeometry('arrow', { x: 0, y: 0 }, { x: 0, y: 40 })), true); // vertical arrow valid even with width=0!
});

test('Stage 07 coordinate conversion works across zoom 25%, 50%, 100%, 200% and pan offsets', () => {
  const zooms = [0.25, 0.5, 1, 2];
  for (const zoom of zooms) {
    const cam = { x: -120, y: 80, zoom };
    const startDoc = viewportToDocument({ x: 100, y: 200 }, cam);
    const endDoc = viewportToDocument({ x: 100 + 80 * zoom, y: 200 + 40 * zoom }, cam);
    const geom = computeDrawnGeometry('rectangle', startDoc, endDoc);
    assert.ok(Math.abs(geom.size.width - 80) < 0.01, `Width mismatch at zoom ${zoom}: ${geom.size.width}`);
    assert.ok(Math.abs(geom.size.height - 40) < 0.01, `Height mismatch at zoom ${zoom}: ${geom.size.height}`);
  }
});

test('Stage 07 drawing session lifecycle: preview, single commit, duplicate commit guard, cancel & too-small rejection', () => {
  const session = createDrawingSession();
  assert.equal(session.isActive(), false);
  assert.equal(session.begin('move', { x: 0, y: 0 }), false);

  assert.equal(session.begin('rectangle', { x: 10, y: 20 }), true);
  assert.equal(session.isActive(), true);
  session.update({ x: 110, y: 80 }, { shiftKey: false, altKey: false });
  const draft = session.getDraftNode({ name: 'Rectangle 1' });
  assert.equal(draft?.metadata?.isDraftPreview, true);
  assert.deepEqual(draft?.size, { width: 100, height: 60 });

  const commit1 = session.commit({ x: 110, y: 80 }, null, { name: 'Rectangle 1', index: 0 });
  assert.equal(commit1.committed, true);
  assert.equal(commit1.input.index, 0);
  assert.equal(commit1.input.type, 'RECTANGLE');
  assert.equal(session.isActive(), false);
  assert.equal(session.getDraftNode(), null);

  // Second commit on same gesture MUST NOT duplicate
  const commit2 = session.commit({ x: 110, y: 80 });
  assert.equal(commit2.committed, false);
  assert.equal(commit2.reason, 'NO_ACTIVE_SESSION');

  // Cancel rolls back cleanly
  assert.equal(session.begin('ellipse', { x: 50, y: 50 }), true);
  session.update({ x: 150, y: 150 });
  assert.equal(session.cancel(), true);
  assert.equal(session.isActive(), false);
  assert.equal(session.getDraftNode(), null);
  assert.equal(session.commit().committed, false);

  // Too-small click does not commit
  assert.equal(session.begin('frame', { x: 50, y: 50 }), true);
  const tiny = session.commit({ x: 51, y: 51 });
  assert.equal(tiny.committed, false);
  assert.equal(tiny.reason, 'TOO_SMALL');
});

test('Stage 07 full engine integration: create all 6 tools at index 0 (DEC-010), auto-select, move, resize, render & hit-test', () => {
  const engine = createDocumentEngine();
  const doc = createInitialDocument(engine);
  const pageId = doc.activePageId;
  const selectionEngine = createSelectionEngine({ documentEngine: engine, documentId: doc.id });
  const { ctx, calls } = createSpyContext();
  const canvasEngine = createCanvasEngine({
    ctx,
    documentEngine: engine,
    documentId: doc.id,
    viewport: { width: 1280, height: 720, dpr: 1 },
    autoStart: false,
  });
  selectionEngine.setCanvasEngine(canvasEngine);

  const initialCount = engine.getPage(pageId).rootNodeIds.length;
  const createdIds = [];

  for (const [toolId, start, end] of [
    ['rectangle', { x: 100, y: 100 }, { x: 240, y: 180 }],
    ['ellipse', { x: 300, y: 100 }, { x: 420, y: 200 }],
    ['frame', { x: 500, y: 100 }, { x: 700, y: 300 }],
    ['section', { x: 750, y: 100 }, { x: 980, y: 320 }],
    ['line', { x: 100, y: 400 }, { x: 300, y: 300 }], // bottom-left to top-right
    ['arrow', { x: 600, y: 450 }, { x: 400, y: 350 }], // reversed diagonal arrow
  ]) {
    const geom = computeDrawnGeometry(toolId, start, end);
    const name = getNextDrawnLayerName(engine, pageId, toolId);
    const input = buildDrawnNodeInput(toolId, geom, { name, index: 0 });
    const node = engine.createNode(pageId, input);
    createdIds.push({ toolId, node });

    // DEC-010: newest node is at index 0 (topmost in Layers & frontmost on Canvas)
    assert.equal(engine.getPage(pageId).rootNodeIds[0], node.id);
    assert.equal(engine.flattenNodeTree(pageId)[0].node.id, node.id);

    // Selection Engine can select newly created node
    selectionEngine.select(node.id);
    assert.equal(selectionEngine.getPrimarySelectedNodeId(), node.id);
  }

  assert.equal(engine.getPage(pageId).rootNodeIds.length, initialCount + 6);
  assert.equal(new Set(createdIds.map((c) => c.node.id)).size, 6);
  assert.equal(engine.validateDocument(doc.id).valid, true);

  // Sequential naming deduplicates
  assert.equal(getNextDrawnLayerName(engine, pageId, 'rectangle'), 'Rectangle 2');

  // Render live draft preview without mutating Document Engine
  const draft = buildDraftPreviewNode('arrow', computeDrawnGeometry('arrow', { x: 0, y: 0 }, { x: 120, y: 80 }));
  canvasEngine.setDraftNode(draft);
  calls.length = 0;
  canvasEngine.renderNow();
  const summary = canvasEngine.getRenderStats().lastRenderSummary;
  assert.equal(summary.hasDraftNode, true);
  assert.equal(engine.getPage(pageId).rootNodeIds.length, initialCount + 6);
  // Arrowhead draws at least two stroke calls (shaft + chevron)
  const strokeCount = calls.filter((c) => c.name === 'stroke').length;
  assert.ok(strokeCount >= 6, `Expected strokes for rendered lines/arrows, got ${strokeCount}`);

  // Hit-testing accurately matches bottom-left-to-top-right line and misses off-line corner
  const lineNode = createdIds.find((c) => c.toolId === 'line').node;
  assert.equal(isPointInNode({ x: 200, y: 350 }, lineNode), true); // exact midpoint of (100,400)-(300,300)
  assert.equal(isPointInNode({ x: 100, y: 300 }, lineNode), false); // empty opposite corner!

  // Hit-testing matches frontmost created arrow and reversed diagonal midpoint
  const arrowNode = createdIds.find((c) => c.toolId === 'arrow').node;
  const hitArrow = hitTestPage(engine, pageId, { x: 500, y: 400 });
  assert.equal(hitArrow?.id, arrowNode.id);

  // Move Tool works on newly created node and preserves normalizedPoints direction
  engine.moveNode(arrowNode.id, { x: arrowNode.position.x + 20, y: arrowNode.position.y + 10 });
  const movedArrow = engine.getNode(arrowNode.id);
  assert.equal(isPointInNode({ x: 520, y: 410 }, movedArrow), true);

  // Visibility & Lock work (hidden arrow falls through to background frame)
  engine.updateNode(arrowNode.id, { visible: false });
  assert.notEqual(hitTestPage(engine, pageId, { x: 520, y: 410 })?.id, arrowNode.id);
  engine.updateNode(arrowNode.id, { visible: true, locked: true });
  selectionEngine.sync();
  assert.equal(selectionEngine.isSelected(arrowNode.id), false);

  // Clear draft preview
  canvasEngine.setDraftNode(null);
  canvasEngine.renderNow();
  assert.equal(canvasEngine.getRenderStats().lastRenderSummary.hasDraftNode, false);

  // Resize preserves normalizedPoints scaling on line
  engine.updateNode(lineNode.id, { size: { width: 400, height: 200 } });
  const resizedLine = engine.getNode(lineNode.id);
  assert.equal(isPointInNode({ x: 300, y: 400 }, resizedLine), true); // midpoint of (100,500)-(500,300)
});

test('Stage 07 HTTP serving: drawing modules and updated assets respond 200 OK', async () => {
  await withIsolatedServer(async ({ baseUrl }) => {
    for (const url of [
      '/packages/editor-core/src/drawing/drawingOperations.js',
      '/packages/editor-core/src/index.js',
      '/packages/canvas-engine/src/shapeRenderer.js',
      '/packages/canvas-engine/src/hitTest.js',
      '/packages/document-engine/src/constants.js',
      '/packages/shared/src/tools.js',
      '/static/js/editor/viewport.js',
      '/static/js/components/layersPanel.js',
      '/static/css/editor.css',
    ]) {
      const res = await fetch(`${baseUrl}${url}`);
      assert.equal(res.status, 200, `Expected 200 OK for ${url}`);
    }
  });
});
