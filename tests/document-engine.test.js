import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DOCUMENT_SCHEMA_VERSION,
  DocumentEngineError,
  NODE_TYPES,
  createDocumentEngine,
  createEmptyDocument,
  createInitialDocument,
  getRegisteredNodeTypes,
  isContainerNodeType,
  registerNodeType,
} from '../packages/document-engine/src/index.js';

test('Document Engine isolates instances with zero shared mutable state and returns defensive clones', () => {
  const engineA = createDocumentEngine();
  const engineB = createDocumentEngine();

  const docA = engineA.createDocument({ id: 'doc-a', name: 'Alpha' });
  assert.equal(engineB.getDocument('doc-a'), null);

  docA.name = 'Mutated Outside';
  assert.equal(engineA.getDocument('doc-a').name, 'Alpha');
});

test('Document CRUD, rename, cloneDocument, deleteDocument, and duplicate ID rejection', () => {
  const engine = createDocumentEngine();
  const doc = engine.createDocument({ id: 'doc-1', name: 'Design System', metadata: { folder: 'Core' } });

  assert.equal(doc.schemaVersion, DOCUMENT_SCHEMA_VERSION);
  assert.equal(doc.name, 'Design System');

  assert.throws(
    () => engine.createDocument({ id: 'doc-1', name: 'Duplicate' }),
    (err) => err instanceof DocumentEngineError && err.code === 'DUPLICATE_ID',
  );

  const renamed = engine.renameDocument('doc-1', 'HF Fig System');
  assert.equal(renamed.name, 'HF Fig System');

  const page = engine.createPage('doc-1', { id: 'p-1', name: 'Cover', setActive: true });
  const frame = engine.createNode(page.id, { id: 'n-frame', type: NODE_TYPES.FRAME, name: 'Main Frame' });
  engine.createNode(page.id, { id: 'n-rect', type: NODE_TYPES.RECTANGLE, name: 'Box', parentId: frame.id });

  const cloned = engine.cloneDocument('doc-1', { name: 'Cloned Doc' });
  assert.notEqual(cloned.id, 'doc-1');
  assert.equal(cloned.name, 'Cloned Doc');
  assert.equal(cloned.pageIds.length, 1);
  assert.notEqual(cloned.pageIds[0], 'p-1');
  assert.equal(engine.validateDocument(cloned.id).valid, true);
  assert.equal(engine.flattenNodeTree(cloned.pageIds[0]).length, 2);

  engine.deleteDocument('doc-1');
  assert.equal(engine.getDocument('doc-1'), null);
  assert.equal(engine.getPage('p-1'), null);
  assert.equal(engine.getNode('n-rect'), null);
});

test('Page CRUD, duplicatePage, reorderPages, setActivePage, and ownership validation', () => {
  const engine = createDocumentEngine();
  const doc1 = engine.createDocument({ id: 'doc-one', name: 'Doc One' });
  const doc2 = engine.createDocument({ id: 'doc-two', name: 'Doc Two' });

  const p1 = engine.createPage(doc1.id, { id: 'p-one', name: 'Page One', backgroundColor: '#222222' });
  const p2 = engine.createPage(doc1.id, { id: 'p-two', name: 'Page Two' });
  const foreignPage = engine.createPage(doc2.id, { id: 'p-foreign', name: 'Foreign' });

  assert.equal(engine.getDocument(doc1.id).activePageId, p1.id);

  assert.throws(
    () => engine.setActivePage(doc1.id, foreignPage.id),
    (err) => err instanceof DocumentEngineError && err.code === 'INVALID_PAGE_OWNERSHIP',
  );

  engine.setActivePage(doc1.id, p2.id);
  assert.equal(engine.getDocument(doc1.id).activePageId, p2.id);

  engine.renamePage(p2.id, 'Components');
  assert.equal(engine.getPage(p2.id).name, 'Components');

  engine.createNode(p2.id, { type: NODE_TYPES.FRAME, name: 'Frame A' });
  const dup = engine.duplicatePage(p2.id, { name: 'Components Copy' });
  assert.equal(engine.flattenNodeTree(dup.id).length, 1);

  const reordered = engine.reorderPages(doc1.id, [dup.id, p2.id, p1.id]);
  assert.deepEqual(reordered.pageIds, [dup.id, p2.id, p1.id]);

  assert.throws(
    () => engine.reorderPages(doc1.id, [p1.id]),
    (err) => err instanceof DocumentEngineError && err.code === 'INVALID_PAGE_ORDER',
  );

  engine.deletePage(p2.id);
  assert.equal(engine.getDocument(doc1.id).activePageId, dup.id);
});

test('Node CRUD, duplicateNode, moveNode, reparentNode, traversal, and invariant checks', () => {
  const engine = createDocumentEngine();
  const doc = engine.createDocument({ id: 'doc-nodes', name: 'Node Tests' });
  const page = engine.createPage(doc.id, { id: 'p-nodes', name: 'Canvas' });
  const otherPage = engine.createPage(doc.id, { id: 'p-other', name: 'Other' });

  const frameA = engine.createNode(page.id, {
    id: 'frame-a',
    type: NODE_TYPES.FRAME,
    name: 'Frame A',
    size: { width: 800, height: 600 },
  });
  const groupB = engine.createNode(page.id, {
    id: 'group-b',
    type: NODE_TYPES.GROUP,
    name: 'Group B',
    parentId: frameA.id,
  });
  const rectC = engine.createNode(page.id, {
    id: 'rect-c',
    type: NODE_TYPES.RECTANGLE,
    name: 'Rect C',
    parentId: groupB.id,
    position: { x: 20, y: 30 },
    size: { width: 120, height: 40 },
    fills: [{ type: 'SOLID', color: '#0D99FF', visible: true, opacity: 1 }],
  });
  const ellipseD = engine.createNode(page.id, {
    id: 'ellipse-d',
    type: NODE_TYPES.ELLIPSE,
    name: 'Ellipse D',
    parentId: frameA.id,
  });

  // Reject invalid node type
  assert.throws(
    () => engine.createNode(page.id, { type: 'INVALID_WIDGET' }),
    (err) => err instanceof DocumentEngineError && err.code === 'INVALID_NODE_TYPE',
  );

  // Reject leaf node as parent
  assert.throws(
    () => engine.createNode(page.id, { type: NODE_TYPES.TEXT, parentId: rectC.id }),
    (err) => err instanceof DocumentEngineError && err.code === 'INVALID_PARENT_TYPE',
  );

  // Reject cross-page parent
  assert.throws(
    () => engine.createNode(otherPage.id, { type: NODE_TYPES.RECTANGLE, parentId: frameA.id }),
    (err) => err instanceof DocumentEngineError && err.code === 'INVALID_PARENT_OWNERSHIP',
  );

  // Reject self-parenting and circular hierarchy
  assert.throws(
    () => engine.reparentNode(frameA.id, frameA.id),
    (err) => err instanceof DocumentEngineError && err.code === 'SELF_PARENTING',
  );
  assert.throws(
    () => engine.reparentNode(frameA.id, groupB.id),
    (err) => err instanceof DocumentEngineError && err.code === 'CIRCULAR_HIERARCHY',
  );

  // Update node validation
  assert.throws(
    () => engine.updateNode(rectC.id, { opacity: 1.5 }),
    (err) => err instanceof DocumentEngineError && err.code === 'OUT_OF_RANGE',
  );
  const updatedRect = engine.updateNode(rectC.id, {
    opacity: 0.75,
    visible: false,
    locked: true,
    metadata: { clipContent: true },
  });
  assert.equal(updatedRect.opacity, 0.75);
  assert.equal(updatedRect.visible, false);
  assert.equal(updatedRect.locked, true);
  assert.equal(updatedRect.metadata.clipContent, true);

  // Duplicate subtree
  const dupGroup = engine.duplicateNode(groupB.id, { offsetX: 50, offsetY: 10 });
  assert.equal(dupGroup.parentId, frameA.id);
  assert.equal(dupGroup.childIds.length, 1);

  // Move node coordinates and sibling index
  const moved = engine.moveNode(ellipseD.id, { x: 100, y: 200, index: 0 });
  assert.deepEqual(moved.position, { x: 100, y: 200 });
  assert.equal(engine.getChildren(frameA.id)[0].id, ellipseD.id);

  // Reorder node within container list (clamped to [0, length - 1])
  engine.reorderNode(ellipseD.id, 99);
  assert.equal(engine.getChildren(frameA.id).at(-1).id, ellipseD.id);
  engine.reorderNode(ellipseD.id, -5);
  assert.equal(engine.getChildren(frameA.id)[0].id, ellipseD.id);
  assert.throws(
    () => engine.reorderNode('nonexistent', 0),
    (err) => err instanceof DocumentEngineError && err.code === 'NODE_NOT_FOUND',
  );
  assert.throws(
    () => engine.reorderNode(ellipseD.id, '0'),
    (err) => err instanceof DocumentEngineError && err.code === 'INVALID_INDEX',
  );

  // Reparent to root & back
  engine.reparentNode(rectC.id, null);
  assert.equal(engine.getNode(rectC.id).parentId, null);
  assert.equal(engine.getChildren(page.id).some((n) => n.id === rectC.id), true);

  // Find & tree traversal
  assert.equal(engine.findNode(doc.id, { name: 'Ellipse D' }).id, ellipseD.id);
  const flat = engine.flattenNodeTree(page.id);
  assert.equal(flat.length, 6);

  // Delete parent removes entire descendant subtree
  engine.deleteNode(dupGroup.id);
  assert.equal(engine.flattenNodeTree(page.id).length, 4);
  assert.equal(engine.validateDocument(doc.id).valid, true);
});

test('Serialization round-trip, malformed rejection, and SQLite nodes_json adapter', () => {
  const engine1 = createDocumentEngine();
  const initialDoc = createInitialDocument(engine1);
  assert.equal(engine1.validateDocument(initialDoc.id).valid, true);

  const json = engine1.serializeDocument(initialDoc.id);
  const engine2 = createDocumentEngine();
  const deserialized = engine2.deserializeDocument(json);

  assert.equal(deserialized.document.id, initialDoc.id);
  assert.deepEqual(deserialized.document.pageIds, initialDoc.pageIds);
  assert.equal(deserialized.document.activePageId, initialDoc.activePageId);
  assert.equal(engine2.validateDocument(initialDoc.id).valid, true);
  assert.equal(
    engine2.flattenNodeTree('page-noktura').length,
    engine1.flattenNodeTree('page-noktura').length,
  );

  // Reject malformed JSON and invalid schema
  assert.equal(engine2.validateSerializedDocument('{bad json').valid, false);
  assert.equal(engine2.validateSerializedDocument({ schemaVersion: 999, document: {}, pages: [], nodes: [] }).valid, false);
  assert.throws(
    () => engine2.deserializeDocument({ schemaVersion: 1, document: { id: 'x', name: 'X', pageIds: ['missing'] }, pages: [], nodes: [] }),
    (err) => err instanceof DocumentEngineError && err.code === 'INVALID_SERIALIZED_DOCUMENT',
  );

  // SQLite pages.nodes_json export & import adapter (plus legacy Stage 01 node migration)
  const exportedNodesJson = engine1.exportPageNodesJson('page-noktura');
  const engine3 = createDocumentEngine();
  const blankDoc = createEmptyDocument(engine3, { id: 'doc-sqlite', pageId: 'page-sqlite' });
  const imported = engine3.importPageNodesJson(blankDoc.activePageId, exportedNodesJson);
  assert.equal(imported.id, blankDoc.activePageId);
  assert.equal(engine3.flattenNodeTree(imported.id).length, 14);
  assert.equal(engine3.validateDocument(blankDoc.id).valid, true);

  // Legacy flat Stage 01 node migration compatibility
  const legacyPage = engine3.importPageNodesJson(blankDoc.activePageId, [
    { id: 'legacy-rect', name: 'Legacy Rect', type: 'rectangle', x: 10, y: 20, w: 100, h: 50, opacity: 80, fill: '#0D99FF' },
  ]);
  assert.equal(engine3.flattenNodeTree(legacyPage.id).length, 1);
  assert.equal(engine3.getNode('legacy-rect').opacity, 0.8);

  // Extensible node registration
  registerNodeType('STAR', { container: false });
  assert.equal(getRegisteredNodeTypes().includes('STAR'), true);
  assert.equal(isContainerNodeType('STAR'), false);
});
