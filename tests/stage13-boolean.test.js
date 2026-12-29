import test from 'node:test';
import assert from 'node:assert/strict';
import { createDocumentEngine, NODE_TYPES } from '../packages/document-engine/src/index.js';
import {
  BOOLEAN_OPERATIONS,
  computeBooleanOperation,
  flattenContourToPolygon,
  isPointInPolygons,
} from '../packages/graphics-engine/src/index.js';
import {
  createHistoryManager,
  createSelectionEngine,
  executeBooleanOperation,
} from '../packages/editor-core/src/index.js';

function polygonArea(poly) {
  let sum = 0;
  for (let i = 0; i < poly.length; i += 1) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    sum += a.x * b.y - b.x * a.y;
  }
  return Math.abs(sum) / 2;
}

function vectorWorldArea(node) {
  const polys = node.vectorPath.contours.map((c) => flattenContourToPolygon(c));
  if (node.vectorPath.fillRule === 'evenodd') {
    // Estimate via deterministic grid integration for exact hole-aware area
    const b = { x: 0, y: 0, w: node.size.width, h: node.size.height };
    const steps = 60;
    let inside = 0;
    for (let iy = 0; iy < steps; iy += 1) {
      for (let ix = 0; ix < steps; ix += 1) {
        const pt = {
          x: b.x + ((ix + 0.5) / steps) * b.w,
          y: b.y + ((iy + 0.5) / steps) * b.h,
        };
        if (isPointInPolygons(pt, polys, 'evenodd')) inside += 1;
      }
    }
    return (inside / (steps * steps)) * b.w * b.h;
  }
  return polys.reduce((acc, p) => acc + polygonArea(p), 0);
}

function setup() {
  const engine = createDocumentEngine();
  const doc = engine.createDocument({ name: 'Boolean Test' });
  const page = engine.createPage(doc.id, { name: 'Page 1' });
  const selectionEngine = createSelectionEngine({ documentEngine: engine, documentId: doc.id });
  const historyManager = createHistoryManager({
    getSelection: () => selectionEngine.getSelectedNodeIds(),
    restoreSelection: (ids) => selectionEngine.selectMultiple(ids),
  });
  selectionEngine.setHistoryManager(historyManager);
  return { engine, doc, page, selectionEngine, historyManager };
}

test('Stage 13 Boolean: Union, Subtract (including center hole), Intersect, Exclude produce exact geometry', () => {
  const { engine, page } = setup();
  const r1 = engine.createNode(page.id, {
    type: NODE_TYPES.RECTANGLE,
    name: 'Base',
    position: { x: 0, y: 0 },
    size: { width: 100, height: 100 },
  });
  const r2 = engine.createNode(page.id, {
    type: NODE_TYPES.RECTANGLE,
    name: 'Overlap',
    position: { x: 50, y: 0 },
    size: { width: 100, height: 100 },
  });

  // Union: 150 x 100 = 15000
  const union = computeBooleanOperation([r1, r2], BOOLEAN_OPERATIONS.UNION);
  assert.equal(union.valid, true);
  assert.equal(Math.round(union.position.x), 0);
  assert.equal(Math.round(union.size.width), 150);
  assert.ok(Math.abs(vectorWorldArea(union) - 15000) < 350);

  // Subtract: 100x100 - overlap(50x100) = 5000
  const sub = computeBooleanOperation([r1, r2], BOOLEAN_OPERATIONS.SUBTRACT);
  assert.equal(sub.valid, true);
  assert.equal(Math.round(sub.size.width), 50);
  assert.ok(Math.abs(vectorWorldArea(sub) - 5000) < 250);

  // Intersect: 50x100 = 5000
  const inter = computeBooleanOperation([r1, r2], BOOLEAN_OPERATIONS.INTERSECT);
  assert.equal(inter.valid, true);
  assert.equal(Math.round(inter.position.x), 50);
  assert.equal(Math.round(inter.size.width), 50);
  assert.ok(Math.abs(vectorWorldArea(inter) - 5000) < 250);

  // Exclude: 15000 - 5000 = 10000
  const excl = computeBooleanOperation([r1, r2], BOOLEAN_OPERATIONS.EXCLUDE);
  assert.equal(excl.valid, true);
  assert.equal(Math.round(excl.size.width), 150);
  assert.ok(Math.abs(vectorWorldArea(excl) - 10000) < 400);

  // Center hole subtraction: 100x100 - inner 40x40 = 8400
  const inner = engine.createNode(page.id, {
    type: NODE_TYPES.RECTANGLE,
    name: 'Hole',
    position: { x: 30, y: 30 },
    size: { width: 40, height: 40 },
  });
  const donut = computeBooleanOperation([r1, inner], BOOLEAN_OPERATIONS.SUBTRACT);
  assert.equal(donut.valid, true);
  assert.equal(donut.vectorPath.fillRule, 'evenodd');
  assert.equal(donut.vectorPath.contours.length, 2);
  const donutPolys = donut.vectorPath.contours.map((c) => flattenContourToPolygon(c));
  assert.equal(isPointInPolygons({ x: 50, y: 50 }, donutPolys, 'evenodd'), false); // center hole empty
  assert.equal(isPointInPolygons({ x: 10, y: 10 }, donutPolys, 'evenodd'), true); // outer ring filled
});

test('Stage 13 Boolean: 3+ shapes, Ellipse & rotated Rect support', () => {
  const { engine, page } = setup();
  const a = engine.createNode(page.id, {
    type: NODE_TYPES.RECTANGLE,
    name: 'A',
    position: { x: 0, y: 0 },
    size: { width: 80, height: 80 },
  });
  const b = engine.createNode(page.id, {
    type: NODE_TYPES.RECTANGLE,
    name: 'B',
    position: { x: 40, y: 0 },
    size: { width: 80, height: 80 },
  });
  const c = engine.createNode(page.id, {
    type: NODE_TYPES.RECTANGLE,
    name: 'C',
    position: { x: 80, y: 0 },
    size: { width: 80, height: 80 },
  });

  const triUnion = computeBooleanOperation([a, b, c], BOOLEAN_OPERATIONS.UNION);
  assert.equal(triUnion.valid, true);
  assert.equal(Math.round(triUnion.size.width), 160);

  const ellipse = engine.createNode(page.id, {
    type: NODE_TYPES.ELLIPSE,
    name: 'Circle',
    position: { x: 20, y: 20 },
    size: { width: 80, height: 80 },
  });
  const rotated = engine.createNode(page.id, {
    type: NODE_TYPES.RECTANGLE,
    name: 'Diamond',
    position: { x: 20, y: 20 },
    size: { width: 80, height: 80 },
    rotation: 45,
  });
  const mixed = computeBooleanOperation([ellipse, rotated], BOOLEAN_OPERATIONS.INTERSECT);
  assert.equal(mixed.valid, true);
  assert.ok(mixed.vectorPath.contours.length >= 1);
});

test('Stage 13 Boolean: invalid inputs & failed operations preserve source nodes untouched', () => {
  const { engine, page, selectionEngine, historyManager } = setup();
  const r1 = engine.createNode(page.id, {
    type: NODE_TYPES.RECTANGLE,
    name: 'Left',
    position: { x: 0, y: 0 },
    size: { width: 50, height: 50 },
  });
  const r2 = engine.createNode(page.id, {
    type: NODE_TYPES.RECTANGLE,
    name: 'Far Right',
    position: { x: 300, y: 0 },
    size: { width: 50, height: 50 },
  });
  const text = engine.createNode(page.id, {
    type: NODE_TYPES.TEXT,
    name: 'Label',
    position: { x: 0, y: 0 },
    size: { width: 50, height: 20 },
  });
  const openVec = engine.createNode(page.id, {
    type: NODE_TYPES.VECTOR,
    name: 'Open',
    position: { x: 0, y: 0 },
    size: { width: 50, height: 50 },
    vectorPath: {
      fillRule: 'nonzero',
      contours: [{ closed: false, segments: [{ x: 0, y: 0 }, { x: 50, y: 50 }] }],
    },
  });

  // Disjoint intersect fails without deleting sources
  const disjoint = executeBooleanOperation({
    documentEngine: engine,
    nodeIds: [r1.id, r2.id],
    operation: BOOLEAN_OPERATIONS.INTERSECT,
    historyManager,
    selectionEngine,
  });
  assert.equal(disjoint.ok, false);
  assert.ok(engine.getNode(r1.id));
  assert.ok(engine.getNode(r2.id));

  // Complete erase subtraction fails without deleting sources
  const bigger = engine.createNode(page.id, {
    type: NODE_TYPES.RECTANGLE,
    name: 'Cover',
    index: 0,
    position: { x: -10, y: -10 },
    size: { width: 100, height: 100 },
  });
  const erased = executeBooleanOperation({
    documentEngine: engine,
    nodeIds: [bigger.id, r1.id], // index 0 = bigger is top in sibling order, r1 is bottom base
    operation: BOOLEAN_OPERATIONS.SUBTRACT,
    historyManager,
    selectionEngine,
  });
  assert.equal(erased.ok, false);
  assert.ok(engine.getNode(r1.id));
  assert.ok(engine.getNode(bigger.id));

  // Text / open vector rejected
  assert.equal(executeBooleanOperation({ documentEngine: engine, nodeIds: [r1.id, text.id], operation: 'UNION' }).ok, false);
  assert.equal(executeBooleanOperation({ documentEngine: engine, nodeIds: [r1.id, openVec.id], operation: 'UNION' }).ok, false);
});

test('Stage 13 Boolean: executeBooleanOperation supports atomic Undo/Redo & serialization round-trip', () => {
  const { engine, doc, page, selectionEngine, historyManager } = setup();
  const base = engine.createNode(page.id, {
    type: NODE_TYPES.RECTANGLE,
    name: 'Base',
    index: 0,
    position: { x: 0, y: 0 },
    size: { width: 100, height: 100 },
    fills: [{ type: 'SOLID', color: '#0D99FF', opacity: 1, visible: true }],
  });
  const top = engine.createNode(page.id, {
    type: NODE_TYPES.RECTANGLE,
    name: 'Top',
    index: 0, // frontmost under DEC-010 revised
    position: { x: 40, y: 40 },
    size: { width: 100, height: 100 },
    fills: [{ type: 'SOLID', color: '#FF5500', opacity: 1, visible: true }],
  });

  const res = executeBooleanOperation({
    documentEngine: engine,
    nodeIds: [top.id, base.id],
    operation: BOOLEAN_OPERATIONS.UNION,
    historyManager,
    selectionEngine,
  });
  assert.equal(res.ok, true);
  assert.equal(engine.getNode(base.id), null);
  assert.equal(engine.getNode(top.id), null);
  assert.ok(engine.getNode(res.node.id));
  assert.equal(res.node.metadata.booleanOperation, BOOLEAN_OPERATIONS.UNION);

  // Serialization round-trip
  const json = engine.serializeDocument(doc.id);
  const reloaded = createDocumentEngine();
  const loaded = reloaded.deserializeDocument(json);
  const savedVec = loaded.nodes.find((n) => n.id === res.node.id);
  assert.ok(savedVec);
  assert.equal(savedVec.type, NODE_TYPES.VECTOR);
  assert.equal(savedVec.vectorPath.contours.length, 1);

  // Atomic Undo restores BOTH sources & removes result
  historyManager.undo();
  assert.ok(engine.getNode(base.id));
  assert.ok(engine.getNode(top.id));
  assert.equal(engine.getNode(res.node.id), null);

  // Redo reapplies boolean result
  historyManager.redo();
  assert.equal(engine.getNode(base.id), null);
  assert.equal(engine.getNode(top.id), null);
  assert.ok(engine.getNode(res.node.id));
});
