import test from 'node:test';
import assert from 'node:assert/strict';
import {
  NODE_TYPES,
  createDocumentEngine,
} from '../packages/document-engine/src/index.js';
import { createCanvasEngine } from '../packages/canvas-engine/src/index.js';
import {
  MIN_NODE_SIZE,
  SELECTION_HANDLE_IDS,
  computeSelectionBounds,
  createSelectionEngine,
  normalizeAngle,
  rotatePointAround,
  selectNodesInMarquee,
} from '../packages/editor-core/src/index.js';

function approx(actual, expected, tolerance = 0.05, msg = '') {
  assert.ok(
    Math.abs(actual - expected) <= tolerance,
    `${msg ? `${msg}: ` : ''}expected ${actual} to be within ±${tolerance} of ${expected}`,
  );
}

function createMockCanvasContext() {
  const noop = () => {};
  return {
    save: noop,
    restore: noop,
    clearRect: noop,
    fillRect: noop,
    strokeRect: noop,
    setTransform: noop,
    translate: noop,
    scale: noop,
    rotate: noop,
    beginPath: noop,
    closePath: noop,
    moveTo: noop,
    lineTo: noop,
    arc: noop,
    ellipse: noop,
    quadraticCurveTo: noop,
    bezierCurveTo: noop,
    rect: noop,
    clip: noop,
    fill: noop,
    stroke: noop,
    setLineDash: noop,
    fillText: noop,
    measureText: () => ({ width: 40 }),
  };
}

function createFixture() {
  const docEngine = createDocumentEngine();
  const doc = docEngine.createDocument({ id: 'doc-main', name: 'Main Doc' });
  const page1 = docEngine.createPage(doc.id, { id: 'page-1', name: 'Page 1', setActive: true });
  const page2 = docEngine.createPage(doc.id, { id: 'page-2', name: 'Page 2' });

  const otherDoc = docEngine.createDocument({ id: 'doc-other', name: 'Other Doc' });
  const otherPage = docEngine.createPage(otherDoc.id, { id: 'page-other', name: 'Other Page', setActive: true });
  const otherNode = docEngine.createNode(otherPage.id, {
    id: 'node-other-doc',
    type: NODE_TYPES.RECTANGLE,
    name: 'Other Doc Rect',
    position: { x: 0, y: 0 },
    size: { width: 100, height: 100 },
  });

  const rectA = docEngine.createNode(page1.id, {
    id: 'rect-a',
    type: NODE_TYPES.RECTANGLE,
    name: 'Rect A',
    position: { x: 100, y: 100 },
    size: { width: 200, height: 100 },
    fills: [{ type: 'SOLID', color: '#FF0000', visible: true, opacity: 1 }],
  });
  const rectB = docEngine.createNode(page1.id, {
    id: 'rect-b',
    type: NODE_TYPES.RECTANGLE,
    name: 'Rect B',
    position: { x: 350, y: 120 },
    size: { width: 150, height: 120 },
    fills: [{ type: 'SOLID', color: '#00FF00', visible: true, opacity: 1 }],
  });
  const hiddenRect = docEngine.createNode(page1.id, {
    id: 'rect-hidden',
    type: NODE_TYPES.RECTANGLE,
    name: 'Hidden Rect',
    visible: false,
    position: { x: 110, y: 110 },
    size: { width: 120, height: 80 },
  });
  const lockedRect = docEngine.createNode(page1.id, {
    id: 'rect-locked',
    type: NODE_TYPES.RECTANGLE,
    name: 'Locked Rect',
    locked: true,
    position: { x: 115, y: 115 },
    size: { width: 120, height: 80 },
  });
  const page2Rect = docEngine.createNode(page2.id, {
    id: 'rect-page2',
    type: NODE_TYPES.RECTANGLE,
    name: 'Page 2 Rect',
    position: { x: 50, y: 50 },
    size: { width: 100, height: 60 },
  });

  const canvasEngine = createCanvasEngine({
    ctx: createMockCanvasContext(),
    canvas: { width: 1000, height: 700 },
    documentEngine: docEngine,
    documentId: doc.id,
    autoStart: false,
  });

  const selection = createSelectionEngine({
    documentEngine: docEngine,
    documentId: doc.id,
    canvasEngine,
  });

  return {
    docEngine,
    canvasEngine,
    selection,
    doc,
    page1,
    page2,
    otherNode,
    rectA,
    rectB,
    hiddenRect,
    lockedRect,
    page2Rect,
  };
}

test('Selection State: single, multi, toggle, dedupe, clear, invalid, hidden, locked, deleted, cross-page/doc', () => {
  const { docEngine, selection, page2, otherNode, rectA, rectB, hiddenRect, lockedRect, page2Rect } = createFixture();

  // Single select
  selection.select(rectA.id);
  assert.deepEqual(selection.getSelectedNodeIds(), [rectA.id]);
  assert.equal(selection.getPrimarySelectedNodeId(), rectA.id);
  assert.equal(selection.isSelected(rectA.id), true);
  assert.equal(selection.isPrimarySelected(rectA.id), true);

  // Add + dedupe
  selection.add([rectA.id, rectB.id, rectB.id]);
  assert.deepEqual(selection.getSelectedNodeIds(), [rectA.id, rectB.id]);
  assert.equal(selection.getPrimarySelectedNodeId(), rectB.id);

  // Toggle removes existing and updates primary
  selection.toggle(rectB.id);
  assert.deepEqual(selection.getSelectedNodeIds(), [rectA.id]);
  assert.equal(selection.getPrimarySelectedNodeId(), rectA.id);

  // Toggle adds back
  selection.toggle(rectB.id);
  assert.deepEqual(selection.getSelectedNodeIds(), [rectA.id, rectB.id]);

  // Invalid / hidden / locked / cross-page / cross-doc are rejected
  selection.select('does-not-exist');
  assert.deepEqual(selection.getSelectedNodeIds(), [rectA.id, rectB.id]);
  selection.add([hiddenRect.id, lockedRect.id, page2Rect.id, otherNode.id]);
  assert.deepEqual(selection.getSelectedNodeIds(), [rectA.id, rectB.id]);

  // Hiding or locking an already selected node prunes it on sync()
  docEngine.updateNode(rectB.id, { locked: true });
  selection.sync();
  assert.deepEqual(selection.getSelectedNodeIds(), [rectA.id]);

  // Deleting a selected node prunes stale ID safely
  docEngine.deleteNode(rectA.id);
  selection.sync();
  assert.deepEqual(selection.getSelectedNodeIds(), []);
  assert.equal(selection.getPrimarySelectedNodeId(), null);
  assert.equal(selection.getSelectionBounds(), null);

  // Page switch clears selection and accepts only active page nodes
  selection.select(page2Rect.id);
  assert.deepEqual(selection.getSelectedNodeIds(), []);
  docEngine.setActivePage('doc-main', page2.id);
  selection.handlePageChange();
  selection.select(page2Rect.id);
  assert.deepEqual(selection.getSelectedNodeIds(), [page2Rect.id]);
});

test('Selection Bounds: empty, single, multi, and rotated nodes', () => {
  assert.equal(computeSelectionBounds([]), null);

  const node = {
    position: { x: 100, y: 100 },
    size: { width: 100, height: 50 },
    rotation: 0,
  };
  const single = computeSelectionBounds([node]);
  assert.equal(single.isMulti, false);
  assert.equal(single.x, 100);
  assert.equal(single.y, 100);
  assert.equal(single.width, 100);
  assert.equal(single.height, 50);
  assert.ok(single.obb);

  // Rotated 90° around center (150, 125) -> world AABB becomes 50x100
  const rotated = {
    position: { x: 100, y: 100 },
    size: { width: 100, height: 50 },
    rotation: 90,
  };
  const rotBounds = computeSelectionBounds([rotated]);
  approx(rotBounds.x, 125, 0.1, 'rotated minX');
  approx(rotBounds.y, 75, 0.1, 'rotated minY');
  approx(rotBounds.width, 50, 0.1, 'rotated width');
  approx(rotBounds.height, 100, 0.1, 'rotated height');
  assert.equal(rotBounds.obb.rotation, 90);

  // Multi-selection combined AABB
  const node2 = {
    position: { x: 300, y: 200 },
    size: { width: 40, height: 60 },
    rotation: 0,
  };
  const multi = computeSelectionBounds([node, node2]);
  assert.equal(multi.isMulti, true);
  assert.equal(multi.count, 2);
  assert.equal(multi.x, 100);
  assert.equal(multi.y, 100);
  assert.equal(multi.width, 240);
  assert.equal(multi.height, 160);
  assert.equal(multi.obb, null);
});

test('Marquee Selection: intersection policy, Shift additive, hidden/locked skip, FRAME.clipContent', () => {
  const { docEngine, selection, page1, rectA, rectB, hiddenRect, lockedRect } = createFixture();

  const clippedFrame = docEngine.createNode(page1.id, {
    id: 'clipped-frame',
    type: NODE_TYPES.FRAME,
    name: 'Clipped Frame',
    position: { x: 600, y: 100 },
    size: { width: 100, height: 100 },
    metadata: { clipContent: true },
  });
  const protrudingChild = docEngine.createNode(page1.id, {
    id: 'protruding-child',
    type: NODE_TYPES.RECTANGLE,
    name: 'Protruding Child',
    parentId: clippedFrame.id,
    position: { x: 650, y: 120 },
    size: { width: 200, height: 40 }, // Extends to x=850 outside frame (x=700)
  });

  // Intersection marquee covers edge of rectA + hiddenRect + lockedRect -> only rectA returned
  const m1 = selectNodesInMarquee(docEngine, page1.id, { x: 90, y: 90 }, { x: 180, y: 180 });
  assert.deepEqual(m1.matchedIds, [rectA.id]);
  assert.equal(m1.matchedIds.includes(hiddenRect.id), false);
  assert.equal(m1.matchedIds.includes(lockedRect.id), false);

  // Marquee outside clipped frame boundary MUST NOT select protruding child
  const outsideClip = selectNodesInMarquee(docEngine, page1.id, { x: 720, y: 110 }, { x: 840, y: 170 });
  assert.equal(outsideClip.matchedIds.includes(protrudingChild.id), false);

  // Marquee inside clipped frame boundary DOES select both frame and child
  const insideClip = selectNodesInMarquee(docEngine, page1.id, { x: 660, y: 130 }, { x: 690, y: 150 });
  assert.ok(insideClip.matchedIds.includes(clippedFrame.id));
  assert.ok(insideClip.matchedIds.includes(protrudingChild.id));

  // Shift additive marquee preserves rectA while adding rectB
  selection.select(rectA.id);
  selection.startMarquee({ x: 340, y: 110 }, { additive: true });
  selection.updateMarquee({ x: 400, y: 180 });
  const endRes = selection.endMarquee();
  assert.ok(endRes.selectedNodeIds.includes(rectA.id));
  assert.ok(endRes.selectedNodeIds.includes(rectB.id));
});

test('Move Operation: single, multi, container descendants, zoom/pan accuracy, no drift, and cancel rollback', () => {
  const { docEngine, canvasEngine, selection, page1, rectA, rectB } = createFixture();

  // Add container with child to ensure descendants move rigidly without double-moving
  const frame = docEngine.createNode(page1.id, {
    id: 'group-frame',
    type: NODE_TYPES.FRAME,
    name: 'Parent Frame',
    position: { x: 50, y: 400 },
    size: { width: 200, height: 150 },
  });
  const child = docEngine.createNode(page1.id, {
    id: 'group-child',
    type: NODE_TYPES.RECTANGLE,
    name: 'Child Rect',
    parentId: frame.id,
    position: { x: 80, y: 430 },
    size: { width: 60, height: 40 },
  });

  // Apply non-trivial zoom & pan
  canvasEngine.camera.setState({ x: 120, y: -40, zoom: 2 });
  const startDoc = canvasEngine.viewportToDocument({ x: 100, y: 100 });
  const endDoc = canvasEngine.viewportToDocument({ x: 150, y: 130 }); // +25, +15 doc units

  // Move multi-selection including container + child selected simultaneously (no double move!)
  selection.selectMultiple([rectA.id, rectB.id, frame.id, child.id]);
  assert.equal(selection.startMove(startDoc), true);
  // Intermediate updates should never cause cumulative drift
  selection.updateMove({ x: startDoc.x + 7.3, y: startDoc.y + 4.1 });
  selection.updateMove({ x: startDoc.x + 19.9, y: startDoc.y - 3.2 });
  selection.endMove(endDoc);

  approx(docEngine.getNode(rectA.id).position.x, 125, 0.05, 'rectA x');
  approx(docEngine.getNode(rectA.id).position.y, 115, 0.05, 'rectA y');
  approx(docEngine.getNode(rectB.id).position.x, 375, 0.05, 'rectB x');
  approx(docEngine.getNode(rectB.id).position.y, 135, 0.05, 'rectB y');
  approx(docEngine.getNode(frame.id).position.x, 75, 0.05, 'frame x');
  approx(docEngine.getNode(child.id).position.x, 105, 0.05, 'child x (no double move)');

  // Cancel restores exact snapshot
  selection.startMove({ x: 100, y: 100 });
  selection.updateMove({ x: 250, y: 260 });
  assert.equal(selection.cancelMove(), true);
  approx(docEngine.getNode(rectA.id).position.x, 125, 0.05, 'rectA x rolled back');
  approx(docEngine.getNode(rectA.id).position.y, 115, 0.05, 'rectA y rolled back');
});

test('Resize Operation: all 8 handles preserve opposite anchor, min size clamp, rotated resize, multi-select', () => {
  const { docEngine, selection, page1, rectA, rectB } = createFixture();
  assert.equal(SELECTION_HANDLE_IDS.length, 8);

  // Test every single handle preserves its opposite anchor
  const handleDeltas = {
    nw: { dx: -20, dy: -10, expX: 80, expY: 90, expW: 220, expH: 110 },
    n:  { dx: 15,  dy: -10, expX: 100, expY: 90, expW: 200, expH: 110 },
    ne: { dx: 30,  dy: -10, expX: 100, expY: 90, expW: 230, expH: 110 },
    e:  { dx: 40,  dy: 20,  expX: 100, expY: 100, expW: 240, expH: 100 },
    se: { dx: 25,  dy: 15,  expX: 100, expY: 100, expW: 225, expH: 115 },
    s:  { dx: -10, dy: 20,  expX: 100, expY: 100, expW: 200, expH: 120 },
    sw: { dx: -20, dy: 30,  expX: 80, expY: 100, expW: 220, expH: 130 },
    w:  { dx: -25, dy: 15,  expX: 75, expY: 100, expW: 225, expH: 100 },
  };

  for (const [handle, cfg] of Object.entries(handleDeltas)) {
    docEngine.updateNode(rectA.id, { position: { x: 100, y: 100 }, size: { width: 200, height: 100 }, rotation: 0 });
    selection.select(rectA.id);
    assert.equal(selection.startResize(handle, { x: 0, y: 0 }), true);
    selection.endResize({ x: cfg.dx, y: cfg.dy });
    const updated = docEngine.getNode(rectA.id);
    approx(updated.position.x, cfg.expX, 0.05, `${handle} x`);
    approx(updated.position.y, cfg.expY, 0.05, `${handle} y`);
    approx(updated.size.width, cfg.expW, 0.05, `${handle} w`);
    approx(updated.size.height, cfg.expH, 0.05, `${handle} h`);
  }

  // Minimum size clamp
  docEngine.updateNode(rectA.id, { position: { x: 100, y: 100 }, size: { width: 50, height: 50 } });
  selection.select(rectA.id);
  selection.startResize('se', { x: 150, y: 150 });
  selection.endResize({ x: 50, y: 50 }); // drag way past opposite corner
  const clamped = docEngine.getNode(rectA.id);
  assert.equal(clamped.size.width, MIN_NODE_SIZE);
  assert.equal(clamped.size.height, MIN_NODE_SIZE);

  // Rotation-aware single-node resize pins opposite world corner (NW stays fixed when dragging SE)
  const rotNode = docEngine.createNode(page1.id, {
    id: 'rot-resize',
    type: NODE_TYPES.RECTANGLE,
    name: 'Rotated Rect',
    position: { x: 200, y: 200 },
    size: { width: 100, height: 60 },
    rotation: 45,
  });
  const startCenter = { x: 250, y: 230 };
  const startNW = rotatePointAround({ x: 200, y: 200 }, startCenter, 45);
  const startSE = rotatePointAround({ x: 300, y: 260 }, startCenter, 45);
  const pullVec = rotatePointAround({ x: 340, y: 260 }, startCenter, 45); // +40 local width

  selection.select(rotNode.id);
  selection.startResize('se', startSE);
  selection.endResize(pullVec);
  const afterRot = docEngine.getNode(rotNode.id);
  const afterCenter = { x: afterRot.position.x + afterRot.size.width / 2, y: afterRot.position.y + afterRot.size.height / 2 };
  const afterNW = rotatePointAround(afterRot.position, afterCenter, 45);
  approx(afterRot.size.width, 140, 0.2, 'rotated resize width');
  approx(afterRot.size.height, 60, 0.2, 'rotated resize height');
  approx(afterNW.x, startNW.x, 0.2, 'rotated opposite NW corner X pinned');
  approx(afterNW.y, startNW.y, 0.2, 'rotated opposite NW corner Y pinned');

  // Multi-selection proportional resize
  docEngine.updateNode(rectA.id, { position: { x: 100, y: 100 }, size: { width: 100, height: 100 } });
  docEngine.updateNode(rectB.id, { position: { x: 200, y: 100 }, size: { width: 100, height: 100 } });
  selection.selectMultiple([rectA.id, rectB.id]); // Group bounds: x=100, y=100, w=200, h=100
  selection.startResize('e', { x: 300, y: 150 });
  selection.endResize({ x: 500, y: 150 }); // 2x width
  approx(docEngine.getNode(rectA.id).size.width, 200, 0.1, 'multi A width 2x');
  approx(docEngine.getNode(rectB.id).position.x, 300, 0.1, 'multi B shifted proportionally');
  approx(docEngine.getNode(rectB.id).size.width, 200, 0.1, 'multi B width 2x');
});

test('Rotate Operation: single, multi pivot, negative & >360 normalization, cancel rollback', () => {
  const { docEngine, selection, rectA, rectB } = createFixture();

  // Single rotation preserving position & size + angle normalization
  selection.select(rectA.id);
  const centerA = { x: rectA.position.x + rectA.size.width / 2, y: rectA.position.y + rectA.size.height / 2 };
  selection.startRotate({ x: centerA.x, y: centerA.y - 100 }); // top (-90 deg)
  selection.endRotate({ x: centerA.x + 100, y: centerA.y }); // right (0 deg) => +90 deg clockwise
  const rotatedA = docEngine.getNode(rectA.id);
  approx(rotatedA.rotation, 90, 0.1, 'single clockwise +90');
  assert.deepEqual(rotatedA.position, rectA.position);
  assert.deepEqual(rotatedA.size, rectA.size);

  // Normalization check for negative and >360 degrees
  assert.equal(normalizeAngle(450), 90);
  assert.equal(normalizeAngle(-270), 90);
  assert.equal(normalizeAngle(360), 0);
  assert.equal(normalizeAngle(-45), -45);

  // Multi-selection rotation orbits around shared group pivot
  docEngine.updateNode(rectA.id, { position: { x: 100, y: 100 }, size: { width: 100, height: 100 }, rotation: 0 });
  docEngine.updateNode(rectB.id, { position: { x: 300, y: 100 }, size: { width: 100, height: 100 }, rotation: 0 });
  selection.selectMultiple([rectA.id, rectB.id]); // pivot = (250, 150)
  const pivot = { x: 250, y: 150 };
  const initialDist = Math.hypot(150 - pivot.x, 150 - pivot.y); // 100

  selection.startRotate({ x: pivot.x, y: pivot.y - 80 });
  selection.updateRotate({ x: pivot.x + 80, y: pivot.y }); // +90 deg
  const rA = docEngine.getNode(rectA.id);
  const rB = docEngine.getNode(rectB.id);
  const cA = { x: rA.position.x + rA.size.width / 2, y: rA.position.y + rA.size.height / 2 };
  const cB = { x: rB.position.x + rB.size.width / 2, y: rB.position.y + rB.size.height / 2 };
  approx(rA.rotation, 90, 0.1, 'multi A rot');
  approx(rB.rotation, 90, 0.1, 'multi B rot');
  approx(Math.hypot(cA.x - pivot.x, cA.y - pivot.y), initialDist, 0.2, 'multi A preserved orbit radius');
  approx(Math.hypot(cB.x - pivot.x, cB.y - pivot.y), initialDist, 0.2, 'multi B preserved orbit radius');

  // Cancel restores exact positions & rotations
  selection.cancelRotate();
  approx(docEngine.getNode(rectA.id).position.x, 100, 0.05, 'multi A x rollback');
  approx(docEngine.getNode(rectA.id).rotation, 0, 0.05, 'multi A rot rollback');
});

test('Keyboard Nudge & DEC-010 Revised Hit-Test Integration', () => {
  const { docEngine, selection, page1, rectA, rectB } = createFixture();

  // Overlapping stack following DEC-010 revised: index 0 is topmost/frontmost
  const backNode = docEngine.createNode(page1.id, {
    id: 'stack-back',
    type: NODE_TYPES.RECTANGLE,
    name: 'Back Layer',
    position: { x: 800, y: 400 },
    size: { width: 120, height: 120 },
  });
  const frontNode = docEngine.createNode(page1.id, {
    id: 'stack-front',
    type: NODE_TYPES.RECTANGLE,
    name: 'Front Layer',
    position: { x: 800, y: 400 },
    size: { width: 120, height: 120 },
    index: 0,
  });

  // Hit-testing at overlap selects index 0 (frontNode), NOT backNode
  const hitRes = selection.selectAtDocumentPoint({ x: 860, y: 460 });
  assert.equal(hitRes.hitNode?.id, frontNode.id);
  assert.deepEqual(selection.getSelectedNodeIds(), [frontNode.id]);
  assert.notEqual(hitRes.hitNode?.id, backNode.id);

  // Nudge single (1 unit) and multi (10 units)
  selection.nudge(1, 0);
  assert.equal(docEngine.getNode(frontNode.id).position.x, 801);
  selection.selectMultiple([rectA.id, rectB.id]);
  selection.nudge(0, 10);
  assert.equal(docEngine.getNode(rectA.id).position.y, 110);
  assert.equal(docEngine.getNode(rectB.id).position.y, 130);

  // Nudge with no selection is a safe no-op
  selection.clear();
  const emptyNudge = selection.nudge(10, 10);
  assert.deepEqual(emptyNudge.movedIds, []);

  // Do not collapse multi-selection on pointerdown of already-selected node
  selection.selectMultiple([rectA.id, rectB.id]);
  selection.selectAtDocumentPoint({ x: 150, y: 150 }, { preserveMultiOnSelected: true });
  assert.deepEqual(selection.getSelectedNodeIds(), [rectA.id, rectB.id]);
});

function createMatrixSpyContext() {
  // Tracks true 2D affine matrix [a, b, c, d, e, f] across save/restore/setTransform/translate/rotate
  const mul = (m1, m2) => [
    m1[0] * m2[0] + m1[2] * m2[1],
    m1[1] * m2[0] + m1[3] * m2[1],
    m1[0] * m2[2] + m1[2] * m2[3],
    m1[1] * m2[2] + m1[3] * m2[3],
    m1[0] * m2[4] + m1[2] * m2[5] + m1[4],
    m1[1] * m2[4] + m1[3] * m2[5] + m1[5],
  ];
  const applyPt = (m, x, y) => ({
    x: m[0] * x + m[2] * y + m[4],
    y: m[1] * x + m[3] * y + m[5],
  });
  const getAngleDeg = (m) => (Math.atan2(m[1], m[0]) * 180) / Math.PI;

  const stack = [];
  let matrix = [1, 0, 0, 1, 0, 0];
  let fillStyle = '#000';
  const paintedFills = [];
  const clips = [];
  const texts = [];

  const ctx = {
    get fillStyle() { return fillStyle; },
    set fillStyle(v) { fillStyle = v; },
    strokeStyle: '#000',
    lineWidth: 1,
    globalAlpha: 1,
    font: '12px sans-serif',
    textAlign: 'left',
    textBaseline: 'alphabetic',
    lineCap: 'butt',
    save() {
      stack.push({ matrix: [...matrix], fillStyle });
    },
    restore() {
      const prev = stack.pop();
      if (prev) {
        matrix = prev.matrix;
        fillStyle = prev.fillStyle;
      }
    },
    setTransform(a, b, c, d, e, f) {
      matrix = [a, b, c, d, e, f];
    },
    translate(x, y) {
      matrix = mul(matrix, [1, 0, 0, 1, x, y]);
    },
    rotate(rad) {
      const c = Math.cos(rad);
      const s = Math.sin(rad);
      matrix = mul(matrix, [c, s, -s, c, 0, 0]);
    },
    clearRect() {},
    fillRect() {},
    strokeRect() {},
    beginPath() {},
    closePath() {},
    moveTo() {},
    lineTo() {},
    arc() {},
    ellipse() {},
    quadraticCurveTo() {},
    bezierCurveTo() {},
    rect(x, y, w, h) {
      ctx._lastRect = { x, y, w, h };
    },
    clip() {
      clips.push({
        angleDeg: getAngleDeg(matrix),
        center: ctx._lastRect ? applyPt(matrix, ctx._lastRect.x + ctx._lastRect.w / 2, ctx._lastRect.y + ctx._lastRect.h / 2) : null,
      });
    },
    fill() {
      paintedFills.push({
        fillStyle,
        angleDeg: getAngleDeg(matrix),
        center: ctx._lastRect ? applyPt(matrix, ctx._lastRect.x + ctx._lastRect.w / 2, ctx._lastRect.y + ctx._lastRect.h / 2) : null,
      });
    },
    stroke() {},
    setLineDash() {},
    fillText(text, x, y) {
      texts.push({
        text,
        angleDeg: getAngleDeg(matrix),
        pt: applyPt(matrix, x, y),
      });
    },
    measureText: (t) => ({ width: String(t).length * 7 }),
  };

  return {
    ctx,
    paintedFills,
    clips,
    texts,
    getDepth: () => stack.length,
    reset() {
      paintedFills.length = 0;
      clips.length = 0;
      texts.length = 0;
    },
  };
}

test('Bug A Regression: Frame rotation transforms descendants ONCE (no double/N× rotation), preserves nested Frame/Group hierarchy, rotated clipContent, Shift-snap, move-after-rotate, and DEC-010 order', () => {
  const docEngine = createDocumentEngine();
  const doc = docEngine.createDocument({ id: 'doc-rot', name: 'Rot Doc' });
  const page = docEngine.createPage(doc.id, { id: 'page-rot', name: 'Page Rot', setActive: true });

  const outerFrame = docEngine.createNode(page.id, {
    id: 'outer-frame',
    type: NODE_TYPES.FRAME,
    name: 'Outer Frame',
    position: { x: 200, y: 100 },
    size: { width: 400, height: 300 },
    rotation: 0,
    fills: [{ type: 'SOLID', color: '#111111', visible: true, opacity: 1 }],
    metadata: { clipContent: true },
  });
  const nestedGroup = docEngine.createNode(page.id, {
    id: 'nested-group',
    type: NODE_TYPES.GROUP,
    name: 'Nested Group',
    parentId: outerFrame.id,
    position: { x: 240, y: 140 },
    size: { width: 200, height: 150 },
    rotation: 0,
  });
  const nestedFrame = docEngine.createNode(page.id, {
    id: 'nested-frame',
    type: NODE_TYPES.FRAME,
    name: 'Nested Frame',
    parentId: nestedGroup.id,
    position: { x: 260, y: 160 },
    size: { width: 120, height: 80 },
    rotation: 0,
    fills: [{ type: 'SOLID', color: '#222222', visible: true, opacity: 1 }],
    metadata: { clipContent: true },
  });
  const childRectFront = docEngine.createNode(page.id, {
    id: 'child-rect-front',
    type: NODE_TYPES.RECTANGLE,
    name: 'Child Rect Front',
    parentId: nestedFrame.id,
    position: { x: 280, y: 180 },
    size: { width: 60, height: 40 },
    rotation: 25, // Own pre-existing rotation
    fills: [{ type: 'SOLID', color: '#FF00AA', visible: true, opacity: 1 }],
    index: 0, // DEC-010 revised: index 0 = visually in front
  });
  const childRectBack = docEngine.createNode(page.id, {
    id: 'child-rect-back',
    type: NODE_TYPES.RECTANGLE,
    name: 'Child Rect Back',
    parentId: nestedFrame.id,
    position: { x: 280, y: 180 },
    size: { width: 60, height: 40 },
    rotation: 0,
    fills: [{ type: 'SOLID', color: '#00AAFF', visible: true, opacity: 1 }],
    index: 1, // Behind childRectFront
  });
  const childText = docEngine.createNode(page.id, {
    id: 'child-text',
    type: NODE_TYPES.TEXT,
    name: 'Child Text',
    parentId: outerFrame.id,
    position: { x: 460, y: 200 },
    size: { width: 100, height: 24 },
    fills: [{ type: 'SOLID', color: '#FFFFFF', visible: true, opacity: 1 }],
    metadata: { text: 'Hello HF Fig' },
  });

  const spy = createMatrixSpyContext();
  const canvasEngine = createCanvasEngine({
    ctx: spy.ctx,
    canvas: { width: 1000, height: 800 },
    documentEngine: docEngine,
    documentId: doc.id,
    camera: { x: 0, y: 0, zoom: 1 },
    viewport: { width: 1000, height: 800, dpr: 1 },
    autoStart: false,
  });
  const selection = createSelectionEngine({
    documentEngine: docEngine,
    documentId: doc.id,
    canvasEngine,
  });

  const frameCenter = { x: 400, y: 250 };
  const initialFrontCenter = { x: 310, y: 200 };
  const initialTextCenter = { x: 510, y: 212 };

  // 1. Select outer frame and rotate +90° (positive)
  selection.select(outerFrame.id);
  selection.startRotate({ x: frameCenter.x, y: frameCenter.y - 100 });
  selection.updateRotate({ x: frameCenter.x + 100, y: frameCenter.y });
  selection.endRotate();

  const fAfter = docEngine.getNode(outerFrame.id);
  const gAfter = docEngine.getNode(nestedGroup.id);
  const nfAfter = docEngine.getNode(nestedFrame.id);
  const frontAfter = docEngine.getNode(childRectFront.id);
  const textAfter = docEngine.getNode(childText.id);

  approx(fAfter.rotation, 90, 0.1, 'outerFrame rot');
  approx(gAfter.rotation, 90, 0.1, 'nestedGroup rot');
  approx(nfAfter.rotation, 90, 0.1, 'nestedFrame rot');
  approx(frontAfter.rotation, 115, 0.1, 'child with own 25° rotation -> 115°');
  approx(textAfter.rotation, 90, 0.1, 'childText rot');

  const expectedFrontCenter = rotatePointAround(initialFrontCenter, frameCenter, 90);
  const actualFrontCenter = {
    x: frontAfter.position.x + frontAfter.size.width / 2,
    y: frontAfter.position.y + frontAfter.size.height / 2,
  };
  approx(actualFrontCenter.x, expectedFrontCenter.x, 0.1, 'child front orbit x');
  approx(actualFrontCenter.y, expectedFrontCenter.y, 0.1, 'child front orbit y');

  // 2. Render & verify actual Canvas 2D affine matrices (MUST BE 1×, NOT 2× or 3×!)
  spy.reset();
  canvasEngine.renderNow();
  assert.equal(spy.getDepth(), 0, 'save/restore stack balanced after rotated nested render');

  const outerFill = spy.paintedFills.find((f) => f.fillStyle === '#111111');
  const nestedFrameFill = spy.paintedFills.find((f) => f.fillStyle === '#222222');
  const frontFill = spy.paintedFills.find((f) => f.fillStyle === '#FF00AA');
  const backFill = spy.paintedFills.find((f) => f.fillStyle === '#00AAFF');
  const helloText = spy.texts.find((t) => t.text === 'Hello HF Fig');

  assert.ok(outerFill && nestedFrameFill && frontFill && backFill && helloText);
  approx(outerFill.angleDeg, 90, 0.1, 'canvas outerFrame angle');
  approx(nestedFrameFill.angleDeg, 90, 0.1, 'canvas nestedFrame angle (NOT 180°/270°!)');
  approx(frontFill.angleDeg, 115, 0.1, 'canvas childRectFront angle (NOT 295°/385°!)');
  approx(frontFill.center.x, expectedFrontCenter.x, 0.2, 'canvas childRectFront center x');
  approx(frontFill.center.y, expectedFrontCenter.y, 0.2, 'canvas childRectFront center y');
  approx(helloText.angleDeg, 90, 0.1, 'canvas childText angle (NOT 180°!)');

  // Verify clipContent applied at exact rotated frame angles (outer 90°, nested 90°)
  assert.equal(spy.clips.length, 2, 'two clipped frames produce two clip calls');
  approx(spy.clips[0].angleDeg, 90, 0.1, 'outer frame clip angle');
  approx(spy.clips[1].angleDeg, 90, 0.1, 'nested frame clip angle');

  // DEC-010 revised: back child painted BEFORE front child, and hit-test returns front child!
  const backIdx = spy.paintedFills.findIndex((f) => f.fillStyle === '#00AAFF');
  const frontIdx = spy.paintedFills.findIndex((f) => f.fillStyle === '#FF00AA');
  assert.ok(backIdx < frontIdx, 'DEC-010: back layer painted before front layer inside rotated nested frame');
  const hit = canvasEngine.hitTestDocumentPoint(expectedFrontCenter);
  assert.equal(hit?.id, childRectFront.id, 'DEC-010: hit-test picks front child at exact rotated canvas center');

  // 3. Move rotated Frame, then rotate again (-30° negative)
  selection.startMove({ x: 400, y: 250 });
  selection.updateMove({ x: 500, y: 310 }); // dx=+100, dy=+60
  selection.endMove();
  const movedCenter = { x: 500, y: 310 };
  const frontAfterMove = docEngine.getNode(childRectFront.id);
  approx(frontAfterMove.position.x + frontAfterMove.size.width / 2, expectedFrontCenter.x + 100, 0.1, 'moved rotated child x');
  approx(frontAfterMove.position.y + frontAfterMove.size.height / 2, expectedFrontCenter.y + 60, 0.1, 'moved rotated child y');

  // Rotate -30° from 90° -> 60° around NEW center
  selection.startRotate({ x: movedCenter.x, y: movedCenter.y - 100 });
  selection.updateRotate({ x: movedCenter.x - 50, y: movedCenter.y - 86.6025 }); // -30°
  selection.endRotate();
  approx(docEngine.getNode(outerFrame.id).rotation, 60, 0.2, 'second rotate after move -> 60°');
  approx(docEngine.getNode(childRectFront.id).rotation, 85, 0.2, 'child rot follows to 85°');

  // 4. Shift+snap on a SINGLE Frame with children snaps Frame absolute angle to 15° steps
  docEngine.updateNode(outerFrame.id, { rotation: 7 });
  selection.sync();
  selection.startRotate({ x: movedCenter.x, y: movedCenter.y - 100 });
  selection.updateRotate({ x: movedCenter.x + 21, y: movedCenter.y - 97.7 }, { snap: true }); // ~12° delta -> 19° target -> snaps to 15°
  assert.equal(docEngine.getNode(outerFrame.id).rotation, 15, 'Shift+snap snaps single Frame absolute angle to 15°');

  // Cancel restores exact snapshot of entire hierarchy
  selection.cancelRotate();
  assert.equal(docEngine.getNode(outerFrame.id).rotation, 7, 'cancelRotate restores Frame rotation');
  approx(docEngine.getNode(childRectFront.id).rotation, 85, 0.2, 'cancelRotate restores descendant rotation');

  // 5. Marquee selection respects rotated clipped frame
  const textExpectedAfterRot = rotatePointAround(initialTextCenter, frameCenter, 90);
  const movedTextCenter = { x: textExpectedAfterRot.x + 100, y: textExpectedAfterRot.y + 60 };
  // Point strictly inside rotated outer frame hits outer frame / children cleanly
  const marqueeHit = selectNodesInMarquee(
    docEngine,
    page.id,
    { x: movedTextCenter.x - 10, y: movedTextCenter.y - 10 },
    { x: movedTextCenter.x + 10, y: movedTextCenter.y + 10 },
  );
  assert.ok(marqueeHit.matchedIds.includes(outerFrame.id), 'rotated frame matches marquee inside its rotated bounds');

  // 6. Frame with clipContent = false produces zero clip() calls
  docEngine.updateNode(outerFrame.id, { metadata: { clipContent: false } });
  docEngine.updateNode(nestedFrame.id, { metadata: { clipContent: false } });
  spy.reset();
  canvasEngine.renderNow();
  assert.equal(spy.clips.length, 0, 'clipContent=false does not call ctx.clip()');

  // Keep reference to avoid unused lint warning
  assert.ok(childRectBack.id);
});

test('Bug C Regression: zoom/pan coordinate conversion produces exact drag deltas without drift across 50%, 100%, 200% zoom, and child drag does not move siblings', () => {
  const { docEngine, canvasEngine, selection, page1, rectA, rectB } = createFixture();

  const group = docEngine.createNode(page1.id, {
    id: 'drag-group',
    type: NODE_TYPES.GROUP,
    name: 'Drag Group',
    position: { x: 100, y: 300 },
    size: { width: 220, height: 100 },
  });
  const gChild1 = docEngine.createNode(page1.id, {
    id: 'drag-child-1',
    type: NODE_TYPES.RECTANGLE,
    name: 'Child 1',
    parentId: group.id,
    position: { x: 100, y: 300 },
    size: { width: 80, height: 80 },
  });
  const gChild2 = docEngine.createNode(page1.id, {
    id: 'drag-child-2',
    type: NODE_TYPES.RECTANGLE,
    name: 'Child 2',
    parentId: group.id,
    position: { x: 220, y: 300 },
    size: { width: 80, height: 80 },
  });

  // Test across 50%, 100%, and 200% zoom with non-zero camera pan
  for (const zoom of [0.5, 1, 2]) {
    canvasEngine.camera.setState({ x: 40, y: -25, zoom });
    const startX = docEngine.getNode(rectA.id).position.x;
    const startY = docEngine.getNode(rectA.id).position.y;
    const startVp = canvasEngine.documentToViewport({ x: startX + 20, y: startY + 20 });
    const endVp = { x: startVp.x + 60 * zoom, y: startVp.y - 30 * zoom };

    selection.select(rectA.id);
    selection.startMove(canvasEngine.viewportToDocument(startVp));
    selection.updateMove(canvasEngine.viewportToDocument(endVp));
    selection.endMove();

    approx(docEngine.getNode(rectA.id).position.x, startX + 60, 0.05, `drag x at zoom ${zoom}`);
    approx(docEngine.getNode(rectA.id).position.y, startY - 30, 0.05, `drag y at zoom ${zoom}`);
  }

  // Dragging child directly does NOT move sibling or parent
  selection.select(gChild1.id);
  selection.startMove({ x: 120, y: 320 });
  selection.updateMove({ x: 145, y: 335 });
  selection.endMove();
  assert.equal(docEngine.getNode(gChild1.id).position.x, 125);
  assert.equal(docEngine.getNode(gChild1.id).position.y, 315);
  assert.equal(docEngine.getNode(gChild2.id).position.x, 220, 'sibling untouched');
  assert.equal(docEngine.getNode(group.id).position.x, 100, 'parent untouched');

  // Dragging group moves both group and descendants ONCE (no double movement)
  selection.select(group.id);
  selection.startMove({ x: 100, y: 300 });
  selection.updateMove({ x: 120, y: 350 });
  selection.endMove();
  assert.equal(docEngine.getNode(group.id).position.x, 120);
  assert.equal(docEngine.getNode(gChild1.id).position.x, 145);
  assert.equal(docEngine.getNode(gChild2.id).position.x, 240);

  // Dragging both group AND child selected together STILL moves child only once
  selection.selectMultiple([group.id, gChild1.id]);
  selection.startMove({ x: 120, y: 350 });
  selection.updateMove({ x: 130, y: 350 });
  selection.endMove();
  assert.equal(docEngine.getNode(group.id).position.x, 130);
  assert.equal(docEngine.getNode(gChild1.id).position.x, 155, 'no double move when parent & child both selected');

  // Keep rectB referenced
  assert.ok(rectB.id);
});
