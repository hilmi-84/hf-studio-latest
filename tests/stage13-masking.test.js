import test from 'node:test';
import assert from 'node:assert/strict';
import { createDocumentEngine, NODE_TYPES } from '../packages/document-engine/src/index.js';
import {
  buildSiblingMaskRuns,
  collectMaskedSiblingIds,
  findMaskForSiblingIndex,
  isMaskNode,
} from '../packages/graphics-engine/src/index.js';
import {
  createHistoryManager,
  createSelectionEngine,
  toggleNodeAsMask,
} from '../packages/editor-core/src/index.js';
import { createCanvasEngine } from '../packages/canvas-engine/src/index.js';

function createSetup() {
  const engine = createDocumentEngine();
  const doc = engine.createDocument({ name: 'Mask Test' });
  const page = engine.createPage(doc.id, { name: 'Page 1' });
  const selectionEngine = createSelectionEngine({ documentEngine: engine, documentId: doc.id });
  const historyManager = createHistoryManager({
    getSelection: () => selectionEngine.getSelectedNodeIds(),
    restoreSelection: (ids) => selectionEngine.selectMultiple(ids),
  });
  selectionEngine.setHistoryManager(historyManager);
  return { engine, doc, page, selectionEngine, historyManager };
}

function createSpyContext() {
  const calls = [];
  const ctx = new Proxy({}, {
    get(_target, prop) {
      if (prop === 'canvas') return { width: 800, height: 600 };
      return (...args) => { calls.push([prop, ...args]); };
    },
    set(target, prop, value) {
      target[prop] = value;
      return true;
    },
  });
  return { ctx, calls };
}

test('Stage 13 Masking: mask runs follow DEC-010 revised stacking order (mask clips siblings above it)', () => {
  const { engine, page } = createSetup();
  // Create back-to-front via index 0: rootNodeIds = [top, mid, mask, below]
  const below = engine.createNode(page.id, { type: NODE_TYPES.RECTANGLE, name: 'Below Mask', index: 0, position: { x: 0, y: 0 }, size: { width: 100, height: 100 } });
  const mask = engine.createNode(page.id, { type: NODE_TYPES.ELLIPSE, name: 'Circle Mask', index: 0, position: { x: 100, y: 100 }, size: { width: 120, height: 120 } });
  const mid = engine.createNode(page.id, { type: NODE_TYPES.RECTANGLE, name: 'Masked A', index: 0, position: { x: 120, y: 120 }, size: { width: 80, height: 80 } });
  const top = engine.createNode(page.id, { type: NODE_TYPES.RECTANGLE, name: 'Masked B', index: 0, position: { x: 140, y: 140 }, size: { width: 80, height: 80 } });

  toggleNodeAsMask({ documentEngine: engine, nodeId: mask.id });
  assert.equal(isMaskNode(engine.getNode(mask.id)), true);

  const siblings = engine.getPage(page.id).rootNodeIds.map((id) => engine.getNode(id));
  const runs = buildSiblingMaskRuns(siblings.map((node) => ({ node })));
  assert.equal(runs.length, 2); // below unmasked, mask+mid+top grouped

  const maskedIds = collectMaskedSiblingIds(siblings);
  assert.equal(maskedIds.has(top.id), true);
  assert.equal(maskedIds.has(mid.id), true);
  assert.equal(maskedIds.has(mask.id), false);
  assert.equal(maskedIds.has(below.id), false);

  const topMask = findMaskForSiblingIndex(siblings, 0);
  assert.equal(topMask?.id, mask.id);
  assert.equal(findMaskForSiblingIndex(siblings, 3), null);
});

test('Stage 13 Masking: rendering applies clip inside save/restore, hidden mask hides masked content, hit-test respects mask bounds', () => {
  const { engine, doc, page } = createSetup();
  const mask = engine.createNode(page.id, {
    type: NODE_TYPES.RECTANGLE,
    name: 'Mask Rect',
    index: 0,
    position: { x: 100, y: 100 },
    size: { width: 100, height: 100 },
    fills: [{ type: 'SOLID', color: '#FFFFFF', opacity: 1, visible: true }],
  });
  const content = engine.createNode(page.id, {
    type: NODE_TYPES.RECTANGLE,
    name: 'Large Content',
    index: 0,
    position: { x: 50, y: 50 },
    size: { width: 300, height: 300 },
    fills: [{ type: 'SOLID', color: '#FF0000', opacity: 1, visible: true }],
  });
  toggleNodeAsMask({ documentEngine: engine, nodeId: mask.id });

  const spy = createSpyContext();
  const canvasEngine = createCanvasEngine({
    ctx: spy.ctx,
    canvas: { width: 800, height: 600 },
    documentEngine: engine,
    documentId: doc.id,
  });
  canvasEngine.renderNow();
  assert.ok(spy.calls.some((c) => c[0] === 'clip'), 'Expected ctx.clip() to be called for mask');

  // Hit-test inside mask hits content; outside mask returns null (no leak)
  assert.equal(canvasEngine.hitTestDocumentPoint({ x: 150, y: 150 })?.id, content.id);
  assert.equal(canvasEngine.hitTestDocumentPoint({ x: 300, y: 300 }), null);

  // Move mask -> hit-test follows mask transform
  engine.updateNode(mask.id, { position: { x: 250, y: 250 } });
  assert.equal(canvasEngine.hitTestDocumentPoint({ x: 150, y: 150 }), null);
  assert.equal(canvasEngine.hitTestDocumentPoint({ x: 300, y: 300 })?.id, content.id);

  // Hidden mask hides both mask and masked content
  engine.updateNode(mask.id, { visible: false });
  assert.equal(canvasEngine.hitTestDocumentPoint({ x: 300, y: 300 }), null);
});

test('Stage 13 Masking: nested nodes inside Frame, mask removal, delete, Undo/Redo, and serialization round-trip', () => {
  const { engine, doc, page, selectionEngine, historyManager } = createSetup();
  const frame = engine.createNode(page.id, {
    type: NODE_TYPES.FRAME,
    name: 'Card',
    position: { x: 20, y: 20 },
    size: { width: 300, height: 300 },
  });
  const nestedMask = engine.createNode(page.id, {
    type: NODE_TYPES.ELLIPSE,
    name: 'Avatar Mask',
    parentId: frame.id,
    index: 0,
    position: { x: 50, y: 50 },
    size: { width: 80, height: 80 },
  });
  const photo = engine.createNode(page.id, {
    type: NODE_TYPES.RECTANGLE,
    name: 'Photo',
    parentId: frame.id,
    index: 0,
    position: { x: 20, y: 20 },
    size: { width: 200, height: 200 },
  });

  // Set mask with Undo/Redo
  const res = toggleNodeAsMask({
    documentEngine: engine,
    nodeId: nestedMask.id,
    historyManager,
    selectionEngine,
  });
  assert.equal(res.ok, true);
  assert.equal(isMaskNode(engine.getNode(nestedMask.id)), true);

  // Serialization round-trip
  const json = engine.serializeDocument(doc.id);
  const reloaded = createDocumentEngine();
  const loaded = reloaded.deserializeDocument(json);
  const loadedMask = loaded.nodes.find((n) => n.id === nestedMask.id);
  assert.equal(isMaskNode(loadedMask), true);

  // Undo mask creation -> sibling unmasked
  historyManager.undo();
  assert.equal(isMaskNode(engine.getNode(nestedMask.id)), false);
  historyManager.redo();
  assert.equal(isMaskNode(engine.getNode(nestedMask.id)), true);

  // Remove mask leaves photo unmasked
  engine.deleteNode(nestedMask.id);
  const remaining = engine.getNode(frame.id).childIds.map((id) => engine.getNode(id));
  assert.equal(collectMaskedSiblingIds(remaining).size, 0);
  assert.ok(engine.getNode(photo.id));
});
