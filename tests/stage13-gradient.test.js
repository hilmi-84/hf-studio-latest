import test from 'node:test';
import assert from 'node:assert/strict';
import { createDocumentEngine, NODE_TYPES } from '../packages/document-engine/src/index.js';
import {
  FILL_TYPES,
  addGradientStop,
  createLinearGradientFill,
  createRadialGradientFill,
  getLinearGradientAngleDeg,
  getLinearGradientEndpointsForAngle,
  removeGradientStop,
  updateGradientStop,
  validateFill,
} from '../packages/graphics-engine/src/index.js';
import {
  createHistoryManager,
  createSelectionEngine,
  setPrimaryFillType,
  updatePrimaryFill,
} from '../packages/editor-core/src/index.js';
import { createCanvasEngine } from '../packages/canvas-engine/src/index.js';

function createSetup() {
  const engine = createDocumentEngine();
  const doc = engine.createDocument({ name: 'Gradient Test' });
  const page = engine.createPage(doc.id, { name: 'Page 1' });
  const selectionEngine = createSelectionEngine({ documentEngine: engine, documentId: doc.id });
  const historyManager = createHistoryManager({
    getSelection: () => selectionEngine.getSelectedNodeIds(),
    restoreSelection: (ids) => selectionEngine.selectMultiple(ids),
  });
  selectionEngine.setHistoryManager(historyManager);
  return { engine, doc, page, selectionEngine, historyManager };
}

test('Stage 13 Gradient: linear & radial creation, multi-stop CRUD, angle math, and validation', () => {
  const linear = createLinearGradientFill({
    stops: [
      { position: 0, color: '#0D99FF', opacity: 1 },
      { position: 1, color: '#7B61FF', opacity: 0.8 },
    ],
  });
  assert.equal(linear.type, FILL_TYPES.GRADIENT_LINEAR);
  assert.equal(validateFill(linear).valid, true);

  const withMid = { ...linear, stops: addGradientStop(linear.stops, { position: 0.5, color: '#FFFFFF', opacity: 1 }) };
  assert.equal(withMid.stops.length, 3);
  assert.equal(withMid.stops[1].color, '#FFFFFF');

  const edited = { ...withMid, stops: updateGradientStop(withMid.stops, 1, { position: 0.25, opacity: 0.5 }) };
  assert.equal(edited.stops[0].color, '#0D99FF');
  assert.equal(edited.stops[1].position, 0.25);
  assert.equal(edited.stops[1].opacity, 0.5);

  const removed = { ...edited, stops: removeGradientStop(edited.stops, 1) };
  assert.equal(removed.stops.length, 2);
  // Cannot drop below 2 stops
  assert.equal(removeGradientStop(removed.stops, 0).length, 2);

  const endpoints = getLinearGradientEndpointsForAngle(90);
  const roundTripAngle = Math.round(getLinearGradientAngleDeg(endpoints));
  assert.equal(roundTripAngle, 90);

  const radial = createRadialGradientFill({ center: { x: 0.5, y: 0.5 }, radius: 0.6 });
  assert.equal(radial.type, FILL_TYPES.GRADIENT_RADIAL);
  assert.equal(validateFill(radial).valid, true);
});

test('Stage 13 Gradient: Canvas rendering uses createLinearGradient / createRadialGradient & preserves solid fills', () => {
  const { engine, doc, page } = createSetup();
  engine.createNode(page.id, {
    type: NODE_TYPES.RECTANGLE,
    name: 'Solid Legacy',
    position: { x: 0, y: 0 },
    size: { width: 100, height: 100 },
    fills: [{ type: 'SOLID', color: '#112233', opacity: 1, visible: true }],
  });
  engine.createNode(page.id, {
    type: NODE_TYPES.RECTANGLE,
    name: 'Linear',
    position: { x: 120, y: 0 },
    size: { width: 100, height: 100 },
    fills: [createLinearGradientFill()],
  });
  engine.createNode(page.id, {
    type: NODE_TYPES.ELLIPSE,
    name: 'Radial',
    position: { x: 240, y: 0 },
    size: { width: 100, height: 100 },
    fills: [createRadialGradientFill()],
  });

  const stopsAdded = [];
  let linearCalls = 0;
  let radialCalls = 0;
  const ctx = new Proxy({}, {
    get(_target, prop) {
      if (prop === 'canvas') return { width: 800, height: 600 };
      if (prop === 'createLinearGradient') {
        return () => {
          linearCalls += 1;
          return { addColorStop: (pos, color) => stopsAdded.push([pos, color]) };
        };
      }
      if (prop === 'createRadialGradient') {
        return () => {
          radialCalls += 1;
          return { addColorStop: (pos, color) => stopsAdded.push([pos, color]) };
        };
      }
      return () => {};
    },
    set() { return true; },
  });

  const canvasEngine = createCanvasEngine({
    ctx,
    canvas: { width: 800, height: 600 },
    documentEngine: engine,
    documentId: doc.id,
  });
  canvasEngine.renderNow();
  assert.equal(linearCalls, 1);
  assert.equal(radialCalls, 1);
  assert.ok(stopsAdded.length >= 4);
});

test('Stage 13 Gradient: multi-selection switch, Undo/Redo, and serialization round-trip', () => {
  const { engine, doc, page, selectionEngine, historyManager } = createSetup();
  const a = engine.createNode(page.id, {
    type: NODE_TYPES.RECTANGLE,
    name: 'A',
    position: { x: 0, y: 0 },
    size: { width: 100, height: 100 },
    fills: [{ type: 'SOLID', color: '#0D99FF', opacity: 1, visible: true }],
  });
  const b = engine.createNode(page.id, {
    type: NODE_TYPES.ELLIPSE,
    name: 'B',
    position: { x: 150, y: 0 },
    size: { width: 100, height: 100 },
    fills: [{ type: 'SOLID', color: '#FF0000', opacity: 1, visible: true }],
  });

  selectionEngine.selectMultiple([a.id, b.id]);
  const res = setPrimaryFillType({
    documentEngine: engine,
    nodeIds: [a.id, b.id],
    fillType: FILL_TYPES.GRADIENT_LINEAR,
    historyManager,
    selectionEngine,
  });
  assert.equal(res.ok, true);
  assert.equal(engine.getNode(a.id).fills[0].type, FILL_TYPES.GRADIENT_LINEAR);
  assert.equal(engine.getNode(b.id).fills[0].type, FILL_TYPES.GRADIENT_LINEAR);

  updatePrimaryFill({
    documentEngine: engine,
    nodeIds: [a.id],
    historyManager,
    selectionEngine,
    description: 'Add stop',
    updater: (f) => ({ ...f, stops: addGradientStop(f.stops, { position: 0.5, color: '#00FF88', opacity: 1 }) }),
  });
  assert.equal(engine.getNode(a.id).fills[0].stops.length, 3);

  // Serialization round-trip
  const json = engine.serializeDocument(doc.id);
  const reloaded = createDocumentEngine();
  const loaded = reloaded.deserializeDocument(json);
  const restoredA = loaded.nodes.find((n) => n.id === a.id);
  assert.equal(restoredA.fills[0].type, FILL_TYPES.GRADIENT_LINEAR);
  assert.equal(restoredA.fills[0].stops.length, 3);

  // Undo stop add, then undo fill type switch -> solid preserved
  historyManager.undo();
  assert.equal(engine.getNode(a.id).fills[0].stops.length, 2);
  historyManager.undo();
  assert.equal(engine.getNode(a.id).fills[0].type, FILL_TYPES.SOLID);
  assert.equal(engine.getNode(b.id).fills[0].type, FILL_TYPES.SOLID);
});
