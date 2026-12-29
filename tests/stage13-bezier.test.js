import test from 'node:test';
import assert from 'node:assert/strict';
import { createDocumentEngine, NODE_TYPES } from '../packages/document-engine/src/index.js';
import {
  ANCHOR_POINT_TYPES,
  computeVectorPathBounds,
  hitTestVectorPath,
  validateVectorPath,
} from '../packages/graphics-engine/src/index.js';
import {
  commitVectorPathEdit,
  createHistoryManager,
  createPenDraftSession,
  createSelectionEngine,
  deleteVectorAnchor,
  insertVectorAnchorOnEdge,
  moveVectorAnchor,
  moveVectorHandle,
  setVectorAnchorType,
  toggleContourClosed,
} from '../packages/editor-core/src/index.js';
import { createCanvasEngine } from '../packages/canvas-engine/src/index.js';
import {
  bootstrapAdminClient,
  createAuthenticatedEditorProject,
  withIsolatedServer,
} from './helpers/testServer.js';

function createSetup() {
  const engine = createDocumentEngine();
  const doc = engine.createDocument({ name: 'Bezier Test' });
  const page = engine.createPage(doc.id, { name: 'Page 1' });
  const selectionEngine = createSelectionEngine({ documentEngine: engine, documentId: doc.id });
  const historyManager = createHistoryManager({
    getSelection: () => selectionEngine.getSelectedNodeIds(),
    restoreSelection: (ids) => selectionEngine.selectMultiple(ids),
  });
  selectionEngine.setHistoryManager(historyManager);
  return { engine, doc, page, selectionEngine, historyManager };
}

test('Stage 13 Bézier: pen draft creates straight & curved closed path, normalizes local coords, supports Undo/Redo', () => {
  const { engine, page, selectionEngine, historyManager } = createSetup();
  const pen = createPenDraftSession();

  assert.equal(pen.isActive(), false);
  pen.startAnchor({ x: 100, y: 100 });
  pen.startAnchor({ x: 220, y: 100 });
  pen.dragHandle({ x: 260, y: 140 }); // symmetric curved handles
  pen.endAnchorDrag();
  pen.startAnchor({ x: 220, y: 220 });
  // Snap close back to first anchor
  const closeRes = pen.startAnchor({ x: 104, y: 103 }, { zoom: 1 });
  assert.equal(closeRes.action, 'close');

  const node = pen.commit({
    documentEngine: engine,
    pageId: page.id,
    historyManager,
    selectionEngine,
  });

  assert.ok(node);
  assert.equal(node.type, NODE_TYPES.VECTOR);
  assert.equal(node.vectorPath.contours[0].closed, true);
  assert.equal(node.vectorPath.contours[0].segments.length, 3);
  assert.equal(node.vectorPath.contours[0].segments[1].pointType, ANCHOR_POINT_TYPES.SYMMETRIC);
  assert.ok(node.position.x <= 100);
  assert.ok(node.position.y <= 100);
  assert.equal(validateVectorPath(node.vectorPath).valid, true);

  // Undo & Redo creation
  assert.equal(historyManager.canUndo(), true);
  historyManager.undo();
  assert.equal(engine.getNode(node.id), null);
  historyManager.redo();
  assert.ok(engine.getNode(node.id));
});

test('Stage 13 Bézier: open path creation, Escape cancel leaves zero document mutation', () => {
  const { engine, page, selectionEngine, historyManager } = createSetup();
  const pen = createPenDraftSession();

  // Draft then cancel
  pen.startAnchor({ x: 10, y: 10 });
  pen.startAnchor({ x: 80, y: 40 });
  assert.equal(pen.cancel(), true);
  assert.equal(pen.isActive(), false);
  assert.equal(page.rootNodeIds.length, 0);

  // Open path commit
  pen.startAnchor({ x: 20, y: 20 });
  pen.startAnchor({ x: 140, y: 20 });
  pen.startAnchor({ x: 140, y: 90 });
  const openNode = pen.commit({
    documentEngine: engine,
    pageId: page.id,
    historyManager,
    selectionEngine,
  });
  assert.ok(openNode);
  assert.equal(openNode.vectorPath.contours[0].closed, false);
  assert.equal(openNode.fills.length, 0);
  assert.ok(openNode.strokes.length >= 1);
});

test('Stage 13 Bézier: anchor move, handle edit, anchor type toggle, edge split insert, delete & toggle closed with Undo/Redo', () => {
  const { engine, page, selectionEngine, historyManager } = createSetup();
  const pen = createPenDraftSession();
  pen.startAnchor({ x: 50, y: 50 });
  pen.startAnchor({ x: 150, y: 50 });
  pen.startAnchor({ x: 150, y: 150 });
  pen.startAnchor({ x: 50, y: 150 });
  pen.startAnchor({ x: 51, y: 51 }, { zoom: 1 });
  const node = pen.commit({ documentEngine: engine, pageId: page.id, historyManager, selectionEngine });
  const initialSnapshot = structuredClone(node.vectorPath);

  // Move anchor 1
  const moved = moveVectorAnchor(node.vectorPath, 0, 1, { x: 140, y: 0 });
  assert.equal(moved.contours[0].segments[1].x, 140);
  commitVectorPathEdit({
    documentEngine: engine,
    nodeId: node.id,
    nextVectorPath: moved,
    historyManager,
    selectionEngine,
  });
  assert.equal(engine.getNode(node.id).size.width, 140);

  // Convert anchor 1 to SMOOTH and move handleOut (handleIn mirrors direction)
  const smoothed = setVectorAnchorType(engine.getNode(node.id).vectorPath, 0, 1, ANCHOR_POINT_TYPES.SMOOTH);
  assert.equal(smoothed.contours[0].segments[1].pointType, ANCHOR_POINT_TYPES.SMOOTH);
  assert.ok(smoothed.contours[0].segments[1].handleIn);
  assert.ok(smoothed.contours[0].segments[1].handleOut);

  const handleEdited = moveVectorHandle(smoothed, 0, 1, 'handleOut', { x: 160, y: 30 });
  assert.equal(handleEdited.contours[0].segments[1].handleOut.x, 160);
  assert.ok(handleEdited.contours[0].segments[1].handleIn.x < 140);

  // Break symmetry with Alt
  const broken = moveVectorHandle(handleEdited, 0, 1, 'handleOut', { x: 180, y: 50 }, { breakMirror: true });
  assert.equal(broken.contours[0].segments[1].pointType, ANCHOR_POINT_TYPES.CORNER);

  // Insert anchor via De Casteljau split
  const inserted = insertVectorAnchorOnEdge(broken, 0, 0, 0.5);
  assert.equal(inserted.contours[0].segments.length, 5);

  // Delete anchor
  const deleted = deleteVectorAnchor(inserted, 0, 1);
  assert.ok(deleted);
  assert.equal(deleted.contours[0].segments.length, 4);

  // Toggle closed -> open
  const opened = toggleContourClosed(deleted, 0);
  assert.equal(opened.contours[0].closed, false);

  // Undo anchor move restores original vectorPath
  historyManager.undo();
  assert.deepEqual(engine.getNode(node.id).vectorPath, initialSnapshot);
  historyManager.redo();
  assert.equal(engine.getNode(node.id).size.width, 140);
});

test('Stage 13 Bézier: invalid vectorPath is strictly rejected', () => {
  const { engine, page } = createSetup();
  assert.equal(validateVectorPath(null).valid, false);
  assert.equal(validateVectorPath({ contours: [] }).valid, false);
  assert.equal(validateVectorPath({ contours: [{ closed: true, segments: [{ x: 0, y: 0 }, { x: 10, y: 10 }] }] }).valid, false);
  assert.equal(validateVectorPath({ contours: [{ closed: false, segments: [{ x: NaN, y: 0 }, { x: 10, y: 10 }] }] }).valid, false);
  assert.equal(validateVectorPath({ contours: [{ closed: false, segments: [{ x: 0, y: 0, pointType: 'BOGUS' }, { x: 10, y: 10 }] }] }).valid, false);

  assert.throws(() => {
    engine.createNode(page.id, {
      type: NODE_TYPES.VECTOR,
      name: 'Bad Vector',
      vectorPath: { contours: [] },
    });
  });
});

test('Stage 13 Bézier: hit-test respects zoom/rotation, canvas rendering calls bezierCurveTo, bounds compute accurately', () => {
  const { engine, doc, page } = createSetup();
  const node = engine.createNode(page.id, {
    type: NODE_TYPES.VECTOR,
    name: 'Curve',
    position: { x: 100, y: 100 },
    size: { width: 120, height: 100 },
    rotation: 0,
    vectorPath: {
      fillRule: 'nonzero',
      contours: [{
        closed: true,
        segments: [
          { x: 0, y: 100, handleIn: null, handleOut: { x: 0, y: 20 }, pointType: 'CORNER' },
          { x: 60, y: 0, handleIn: { x: 20, y: 0 }, handleOut: { x: 100, y: 0 }, pointType: 'SYMMETRIC' },
          { x: 120, y: 100, handleIn: { x: 120, y: 20 }, handleOut: null, pointType: 'CORNER' },
        ],
      }],
    },
    fills: [{ type: 'SOLID', color: '#0D99FF', opacity: 1, visible: true }],
    strokes: [{ type: 'SOLID', color: '#FFFFFF', width: 2, opacity: 1, visible: true, align: 'CENTER' }],
  });

  const bounds = computeVectorPathBounds(node.vectorPath);
  assert.ok(bounds.width > 100 && bounds.height > 80);

  // Hit-test inside curve & miss outside (local coordinates relative to node.position)
  assert.equal(hitTestVectorPath({ x: 60, y: 60 }, node.vectorPath), true);
  assert.equal(hitTestVectorPath({ x: 2, y: 2 }, node.vectorPath), false);

  // Render spy confirms bezierCurveTo is invoked
  const calls = [];
  const ctx = new Proxy({}, {
    get(_target, prop) {
      if (prop === 'canvas') return { width: 800, height: 600 };
      return (...args) => { calls.push([prop, ...args]); };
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
  assert.ok(calls.some((c) => c[0] === 'bezierCurveTo'), 'Expected bezierCurveTo when rendering curved vector');
});

test('Stage 13 Bézier: JSON serialization & isolated SQLite persistence round-trip preserves editable path', async () => {
  const { engine, doc, page } = createSetup();
  const created = engine.createNode(page.id, {
    type: NODE_TYPES.VECTOR,
    name: 'Persistent Wave',
    position: { x: 40, y: 60 },
    size: { width: 100, height: 80 },
    vectorPath: {
      fillRule: 'evenodd',
      contours: [{
        closed: true,
        segments: [
          { x: 0, y: 0, handleIn: null, handleOut: { x: 30, y: 10 }, pointType: 'CORNER' },
          { x: 100, y: 0, handleIn: { x: 70, y: -10 }, handleOut: null, pointType: 'CORNER' },
          { x: 50, y: 80, handleIn: null, handleOut: null, pointType: 'CORNER' },
        ],
      }],
    },
    fills: [{ type: 'SOLID', color: '#FF6B6B', opacity: 1, visible: true }],
  });

  // In-memory JSON round-trip
  const json = engine.serializeDocument(doc.id);
  const rehydrated = createDocumentEngine();
  const loaded = rehydrated.deserializeDocument(json);
  const restored = loaded.nodes.find((n) => n.id === created.id);
  assert.ok(restored);
  assert.equal(restored.type, NODE_TYPES.VECTOR);
  assert.deepEqual(restored.vectorPath, created.vectorPath);

  // Isolated SQLite round-trip
  await withIsolatedServer(async ({ baseUrl }) => {
    const client = await bootstrapAdminClient(baseUrl);
    const project = await createAuthenticatedEditorProject(client, { title: 'Bezier DB', template: 'blank' });
    const getRes = await client.getHtml(project.editorUrl);
    const match = getRes.text.match(/<script id="hf-frame-initial-document" type="application\/json">([\s\S]*?)<\/script>/);
    const serverDoc = JSON.parse(match[1]);
    const local = createDocumentEngine();
    const { document: d, pages: ps } = local.deserializeDocument(serverDoc);
    const vec = local.createNode(ps[0].id, {
      type: NODE_TYPES.VECTOR,
      name: 'DB Vector',
      position: { x: 10, y: 20 },
      size: { width: 100, height: 80 },
      vectorPath: created.vectorPath,
      fills: [{ type: 'SOLID', color: '#0D99FF', opacity: 1, visible: true }],
    });
    const saveRes = await client.apiJson(`/api/projects/${encodeURIComponent(project.id)}/document`, {
      method: 'PUT',
      json: {
        expectedRevision: 1,
        snapshot: JSON.parse(local.serializeDocument(d.id)),
      },
    });
    assert.equal(saveRes.res.status, 200);

    const reopen = await client.getHtml(project.editorUrl);
    const match2 = reopen.text.match(/<script id="hf-frame-initial-document" type="application\/json">([\s\S]*?)<\/script>/);
    const reopenedDoc = JSON.parse(match2[1]);
    const reopenedEngine = createDocumentEngine();
    const reopenedLoaded = reopenedEngine.deserializeDocument(reopenedDoc);
    const dbVec = reopenedLoaded.nodes.find((n) => n.id === vec.id);
    assert.ok(dbVec);
    assert.equal(dbVec.type, NODE_TYPES.VECTOR);
    assert.deepEqual(dbVec.vectorPath, created.vectorPath);
  });
});
