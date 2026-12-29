import test from 'node:test';
import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { createDocumentEngine, createInitialDocument } from '../packages/document-engine/src/index.js';
import {
  DEFAULT_HISTORY_LIMIT,
  HISTORY_COMMAND_TYPES,
  HistoryError,
  MIXED_VALUE,
  applyPropertyUpdate,
  captureNodePatchSnapshots,
  capturePagePatchSnapshot,
  capturePropertySnapshot,
  captureSubtreeSnapshot,
  computeScrubbedValue,
  convertPropertySnapshotToPatches,
  createDrawingSession,
  createHistoryManager,
  createSelectionEngine,
  filterRootNodeIds,
  formatPropertyNumber,
  getNextDrawnLayerName,
  getNodeProperty,
  getNodeSiblingIndex,
  getPrimaryStroke,
  getSharedPropertyState,
  parseFiniteInput,
  recordCreateNode,
  recordDeletedSubtrees,
  recordDuplicateNode,
  recordHierarchyChange,
  recordNodePatchIfChanged,
  recordPagePatchIfChanged,
  restorePropertySnapshot,
} from '../packages/editor-core/src/index.js';
import {
  computeTextLayout,
  createCanvasTextMeasurer,
  createClickTextNode,
  deriveTextLayerName,
  getNodeTextData,
  hexToRgba,
  resolveFontStack,
  resolveTextFill,
  updateTextCharacters,
} from '../packages/text-engine/src/index.js';
import { createEventBus } from '../apps/web/public/js/core/eventBus.js';
import { createTextEditor } from '../apps/web/public/js/editor/textEditor.js';
import { initInspector } from '../apps/web/public/js/components/inspector.js';

function createFixture({ maxEntries = DEFAULT_HISTORY_LIMIT, nudgeCoalesceMs = 400 } = {}) {
  let now = 1000;
  const engine = createDocumentEngine();
  const doc = createInitialDocument(engine);
  const pageId = doc.activePageId;
  const selectionEngine = createSelectionEngine({ documentEngine: engine, documentId: doc.id });
  const historyManager = createHistoryManager({
    maxEntries,
    nudgeCoalesceMs,
    clock: () => now,
    getSelection: () => selectionEngine.getSelectedNodeIds(),
    restoreSelection: (ids) => {
      const valid = (ids || []).filter((id) => Boolean(engine.getNode(id)));
      if (valid.length > 0) selectionEngine.selectMultiple(valid);
      else selectionEngine.clear();
    },
  });
  selectionEngine.setHistoryManager(historyManager);

  const bus = createEventBus();
  const state = {
    engine,
    documentId: doc.id,
    activePageId: pageId,
    selectionEngine,
    historyManager,
    aspectRatioLocked: false,
  };

  return {
    engine,
    doc,
    pageId,
    selectionEngine,
    historyManager,
    bus,
    state,
    advanceClock(ms) {
      now += ms;
    },
  };
}

function makeSimpleDom() {
  class MockClassList {
    constructor() { this.set = new Set(); }
    add(...names) { for (const n of names) if (n) this.set.add(n); }
    remove(...names) { for (const n of names) this.set.delete(n); }
    toggle(name, force) {
      const next = force === undefined ? !this.set.has(name) : Boolean(force);
      if (next) this.set.add(name); else this.set.delete(name);
      return next;
    }
    contains(name) { return this.set.has(name); }
  }

  class MockElement {
    constructor(tag = 'div') {
      this.tagName = tag.toUpperCase();
      this.dataset = {};
      this.style = {
        setProperty(k, v) { this[k] = v; },
        removeProperty(k) { delete this[k]; },
      };
      this.attributes = new Map();
      this.classList = new MockClassList();
      this.hidden = false;
      this.disabled = false;
      this.checked = false;
      this.indeterminate = false;
      this.value = '';
      this.placeholder = '';
      this.textContent = '';
      this._listeners = new Map();
      this._children = [];
    }
    addEventListener(type, fn) {
      if (!this._listeners.has(type)) this._listeners.set(type, []);
      this._listeners.get(type).push(fn);
    }
    removeEventListener(type, fn) {
      const list = this._listeners.get(type);
      if (!list) return;
      const idx = list.indexOf(fn);
      if (idx >= 0) list.splice(idx, 1);
    }
    dispatch(type, event = {}) {
      const evt = {
        target: this,
        currentTarget: this,
        preventDefault() { this.defaultPrevented = true; },
        stopPropagation() { this.stopped = true; },
        ...event,
      };
      for (const fn of [...(this._listeners.get(type) || [])]) {
        fn(evt);
      }
      return evt;
    }
    setAttribute(k, v) { this.attributes.set(k, String(v)); }
    getAttribute(k) { return this.attributes.get(k) ?? null; }
    focus() { globalThis.document.activeElement = this; }
    blur() {
      if (globalThis.document.activeElement === this) globalThis.document.activeElement = null;
      this.dispatch('blur');
    }
    select() {}
    setSelectionRange() {}
    querySelector() { return null; }
    querySelectorAll() { return []; }
    closest() { return null; }
    contains(t) { return t === this || this._children.includes(t); }
  }

  return { MockElement };
}

test('Stage 10 Purity: packages/editor-core/src/history has zero DOM, Canvas, Express, EJS, localStorage, or SQLite references', async () => {
  const historyDir = path.resolve('packages/editor-core/src/history');
  const files = (await readdir(historyDir)).filter((f) => f.endsWith('.js'));
  assert.ok(files.length >= 7);

  const forbidden = [
    /\bwindow\.[a-zA-Z_$]/,
    /\bdocument\.[a-zA-Z_$]/,
    /\blocalStorage\b/,
    /\bsessionStorage\b/,
    /\bbetter-sqlite3\b/,
    /\bdrizzle-orm\b/,
    /\bexpress\b/i,
    /\bejs\b/i,
    /getContext\(['"]2d['"]\)/,
  ];

  for (const file of files) {
    const src = await readFile(path.join(historyDir, file), 'utf8');
    // Strip comments so prose disclaimers like "Zero direct DOM, window, document..." are not false-flagged
    const codeOnly = src
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/\/\/.*$/gm, '');
    for (const pattern of forbidden) {
      assert.equal(pattern.test(codeOnly), false, `Forbidden reference ${pattern} found in ${file}`);
    }
  }
});

test('History Manager: execute, undo, redo, multi-step, redo invalidation, empty calls, limit 100, clear, destroy, error recovery', () => {
  const fx = createFixture({ maxEntries: 100 });
  const log = [];
  let counter = 0;

  assert.equal(fx.historyManager.canUndo(), false);
  assert.equal(fx.historyManager.canRedo(), false);
  assert.equal(fx.historyManager.undo(), null);
  assert.equal(fx.historyManager.redo(), null);
  assert.equal(fx.historyManager.getUndoDescription(), null);
  assert.equal(fx.historyManager.getRedoDescription(), null);

  const pushStep = (label) => {
    const n = ++counter;
    fx.historyManager.execute({
      type: HISTORY_COMMAND_TYPES.UPDATE_PROPERTY,
      description: label,
      execute: () => log.push(`do:${n}`),
      undo: () => log.push(`undo:${n}`),
      redo: () => log.push(`redo:${n}`),
    });
  };

  pushStep('Step 1');
  pushStep('Step 2');
  pushStep('Step 3');
  assert.equal(fx.historyManager.getHistoryState().undoCount, 3);
  assert.equal(fx.historyManager.getUndoDescription(), 'Step 3');

  fx.historyManager.undo();
  assert.equal(fx.historyManager.getHistoryState().undoCount, 2);
  assert.equal(fx.historyManager.getHistoryState().redoCount, 1);
  assert.equal(fx.historyManager.getRedoDescription(), 'Step 3');

  fx.historyManager.redo();
  assert.equal(fx.historyManager.getHistoryState().undoCount, 3);
  assert.equal(fx.historyManager.getHistoryState().redoCount, 0);

  // Redo invalidation on new commit
  fx.historyManager.undo();
  assert.equal(fx.historyManager.canRedo(), true);
  pushStep('Step 4');
  assert.equal(fx.historyManager.canRedo(), false);
  assert.equal(fx.historyManager.getUndoDescription(), 'Step 4');

  // Limit enforcement (default 100)
  fx.historyManager.clear();
  assert.equal(fx.historyManager.getHistoryState().undoCount, 0);
  for (let i = 1; i <= 115; i += 1) {
    pushStep(`Bulk ${i}`);
  }
  assert.equal(fx.historyManager.getHistoryState().undoCount, 100);
  assert.equal(fx.historyManager.getUndoDescription(), 'Bulk 115');

  // Error recovery: failing execute does not pollute undo stack
  assert.throws(() => {
    fx.historyManager.execute({
      type: HISTORY_COMMAND_TYPES.UPDATE_PROPERTY,
      description: 'Boom',
      execute: () => { throw new Error('boom'); },
      undo: () => {},
      redo: () => {},
    });
  }, /boom/);
  assert.equal(fx.historyManager.getHistoryState().undoCount, 100);

  // Error recovery: failing undo restores command to undo stack
  fx.historyManager.clear();
  let failUndo = true;
  fx.historyManager.execute({
    type: HISTORY_COMMAND_TYPES.UPDATE_PROPERTY,
    description: 'Fragile',
    execute: () => {},
    undo: () => { if (failUndo) throw new Error('undo-fail'); },
    redo: () => {},
  });
  assert.throws(() => fx.historyManager.undo(), /undo-fail/);
  assert.equal(fx.historyManager.getHistoryState().undoCount, 1);
  assert.equal(fx.historyManager.getHistoryState().redoCount, 0);
  failUndo = false;
  fx.historyManager.undo();
  assert.equal(fx.historyManager.getHistoryState().undoCount, 0);
  assert.equal(fx.historyManager.getHistoryState().redoCount, 1);

  // Destroy invalidates manager
  fx.historyManager.destroy();
  assert.equal(fx.historyManager.canUndo(), false);
  assert.equal(fx.historyManager.canRedo(), false);
  assert.throws(() => fx.historyManager.undo(), HistoryError);
});

test('Transactions: begin/commit/rollback, no-op commit, nested transactions, inner rollback unwinds outer', () => {
  const fx = createFixture();
  const rect = fx.engine.createNode(fx.pageId, {
    type: 'RECTANGLE',
    name: 'Box',
    position: { x: 10, y: 20 },
    size: { width: 100, height: 50 },
  });

  // No-op commit produces 0 entries
  fx.historyManager.beginTransaction({ description: 'Empty' });
  const emptyRes = fx.historyManager.commitTransaction();
  assert.equal(emptyRes.committed, false);
  assert.equal(fx.historyManager.getHistoryState().undoCount, 0);

  // Multi-mutation transaction groups into 1 entry
  fx.historyManager.beginTransaction({ description: 'Group move & resize' });
  fx.historyManager.execute({
    type: HISTORY_COMMAND_TYPES.MOVE_NODES,
    description: 'Move',
    execute: () => fx.engine.updateNode(rect.id, { position: { x: 50, y: 60 } }),
    undo: () => fx.engine.updateNode(rect.id, { position: { x: 10, y: 20 } }),
    redo: () => fx.engine.updateNode(rect.id, { position: { x: 50, y: 60 } }),
  });
  // Nested begin/commit
  fx.historyManager.beginTransaction({ description: 'Inner resize' });
  fx.historyManager.execute({
    type: HISTORY_COMMAND_TYPES.RESIZE_NODES,
    description: 'Resize',
    execute: () => fx.engine.updateNode(rect.id, { size: { width: 200, height: 120 } }),
    undo: () => fx.engine.updateNode(rect.id, { size: { width: 100, height: 50 } }),
    redo: () => fx.engine.updateNode(rect.id, { size: { width: 200, height: 120 } }),
  });
  const innerCommit = fx.historyManager.commitTransaction();
  assert.equal(innerCommit.committed, false);
  assert.equal(innerCommit.nested, true);
  assert.equal(fx.historyManager.getHistoryState().undoCount, 0);

  const outerCommit = fx.historyManager.commitTransaction();
  assert.equal(outerCommit.committed, true);
  assert.equal(fx.historyManager.getHistoryState().undoCount, 1);

  fx.historyManager.undo();
  assert.deepEqual(fx.engine.getNode(rect.id).position, { x: 10, y: 20 });
  assert.deepEqual(fx.engine.getNode(rect.id).size, { width: 100, height: 50 });

  fx.historyManager.redo();
  assert.deepEqual(fx.engine.getNode(rect.id).position, { x: 50, y: 60 });
  assert.deepEqual(fx.engine.getNode(rect.id).size, { width: 200, height: 120 });

  // Inner rollback aborts outer transaction and restores prior state with 0 entries
  fx.historyManager.beginTransaction({ description: 'Outer' });
  fx.historyManager.execute({
    type: HISTORY_COMMAND_TYPES.MOVE_NODES,
    description: 'Step A',
    execute: () => fx.engine.updateNode(rect.id, { position: { x: 300, y: 300 } }),
    undo: () => fx.engine.updateNode(rect.id, { position: { x: 50, y: 60 } }),
    redo: () => fx.engine.updateNode(rect.id, { position: { x: 300, y: 300 } }),
  });
  fx.historyManager.beginTransaction({ description: 'Inner abort' });
  fx.historyManager.execute({
    type: HISTORY_COMMAND_TYPES.MOVE_NODES,
    description: 'Step B',
    execute: () => fx.engine.updateNode(rect.id, { position: { x: 999, y: 999 } }),
    undo: () => fx.engine.updateNode(rect.id, { position: { x: 300, y: 300 } }),
    redo: () => fx.engine.updateNode(rect.id, { position: { x: 999, y: 999 } }),
  });
  fx.historyManager.rollbackTransaction();
  const abortCommit = fx.historyManager.commitTransaction();
  assert.equal(abortCommit.committed, false);
  assert.equal(abortCommit.rolledBack, true);
  assert.deepEqual(fx.engine.getNode(rect.id).position, { x: 50, y: 60 });
  assert.equal(fx.historyManager.getHistoryState().undoCount, 1);
});

test('Document Mutations: create, delete nested subtree, duplicate, move, resize, rotate, endpoint, reorder, reparent, visibility, lock, rename, page bg', () => {
  const fx = createFixture();
  const { engine, pageId, historyManager, selectionEngine } = fx;

  // 1. Create frame + child subtree
  const frame = engine.createNode(pageId, {
    type: 'FRAME',
    name: 'Card',
    index: 0,
    position: { x: 100, y: 100 },
    size: { width: 300, height: 200 },
  });
  recordCreateNode({ historyManager, documentEngine: engine, nodeId: frame.id, description: 'Create Card', selectionBefore: [], selectionAfter: [frame.id] });

  const childA = engine.createNode(pageId, {
    type: 'RECTANGLE',
    name: 'Child A',
    parentId: frame.id,
    index: 0,
    position: { x: 120, y: 120 },
    size: { width: 80, height: 40 },
  });
  const childB = engine.createNode(pageId, {
    type: 'ELLIPSE',
    name: 'Child B',
    parentId: frame.id,
    index: 1,
    position: { x: 220, y: 120 },
    size: { width: 60, height: 60 },
  });
  assert.deepEqual(engine.getNode(frame.id).childIds, [childA.id, childB.id]);

  // Undo & redo create frame (initially frame had no children at capture time)
  const originalSiblingOrder = [...engine.getPage(pageId).rootNodeIds];

  // 2. Delete nested subtree preserving exact IDs & sibling order
  const frameSnap = captureSubtreeSnapshot(engine, frame.id);
  engine.deleteNode(frame.id);
  recordDeletedSubtrees({
    historyManager,
    documentEngine: engine,
    subtrees: [frameSnap],
    selectionBefore: [frame.id],
    selectionAfter: [],
  });
  assert.equal(engine.getNode(frame.id), null);
  assert.equal(engine.getNode(childA.id), null);

  historyManager.undo();
  assert.ok(engine.getNode(frame.id));
  assert.ok(engine.getNode(childA.id));
  assert.ok(engine.getNode(childB.id));
  assert.deepEqual(engine.getNode(frame.id).childIds, [childA.id, childB.id]);
  assert.deepEqual(engine.getPage(pageId).rootNodeIds, originalSiblingOrder);
  assert.deepEqual(selectionEngine.getSelectedNodeIds(), [frame.id]);

  historyManager.redo();
  assert.equal(engine.getNode(frame.id), null);
  historyManager.undo();
  assert.ok(engine.getNode(frame.id));

  // 3. Duplicate
  const dup = engine.duplicateNode(childA.id);
  recordDuplicateNode({
    historyManager,
    documentEngine: engine,
    clonedNodeId: dup.id,
    description: `Duplicate ${childA.name}`,
    selectionBefore: [childA.id],
    selectionAfter: [dup.id],
  });
  assert.ok(engine.getNode(dup.id));
  historyManager.undo();
  assert.equal(engine.getNode(dup.id), null);
  historyManager.redo();
  assert.ok(engine.getNode(dup.id));

  // 4. Move / Resize / Rotate via Selection Engine
  selectionEngine.select(childA.id);
  const startPos = { ...engine.getNode(childA.id).position };
  selectionEngine.startMove({ x: 130, y: 130 });
  selectionEngine.updateMove({ x: 180, y: 160 });
  selectionEngine.endMove({ x: 180, y: 160 });
  assert.deepEqual(engine.getNode(childA.id).position, { x: startPos.x + 50, y: startPos.y + 30 });
  historyManager.undo();
  assert.deepEqual(engine.getNode(childA.id).position, startPos);
  historyManager.redo();
  assert.deepEqual(engine.getNode(childA.id).position, { x: startPos.x + 50, y: startPos.y + 30 });

  const startSize = { ...engine.getNode(childA.id).size };
  selectionEngine.startResize('se', { x: 250, y: 190 });
  selectionEngine.updateResize({ x: 280, y: 210 });
  selectionEngine.endResize({ x: 280, y: 210 });
  assert.ok(engine.getNode(childA.id).size.width > startSize.width);
  historyManager.undo();
  assert.deepEqual(engine.getNode(childA.id).size, startSize);

  selectionEngine.startRotate({ x: 200, y: 100 });
  selectionEngine.updateRotate({ x: 250, y: 150 });
  selectionEngine.endRotate({ x: 250, y: 150 });
  assert.notEqual(engine.getNode(childA.id).rotation, 0);
  historyManager.undo();
  assert.equal(engine.getNode(childA.id).rotation, 0);

  // 5. Reorder & Reparent
  const beforeOrder = [...engine.getNode(frame.id).childIds];
  const oldIdx = getNodeSiblingIndex(engine, engine.getNode(childB.id));
  engine.reorderNode(childB.id, 0);
  const newIdx = getNodeSiblingIndex(engine, engine.getNode(childB.id));
  recordHierarchyChange({
    historyManager,
    documentEngine: engine,
    nodeId: childB.id,
    oldParentId: frame.id,
    oldIndex: oldIdx,
    newParentId: frame.id,
    newIndex: newIdx,
  });
  assert.equal(engine.getNode(frame.id).childIds[0], childB.id);
  historyManager.undo();
  assert.deepEqual(engine.getNode(frame.id).childIds, beforeOrder);
  historyManager.redo();
  assert.equal(engine.getNode(frame.id).childIds[0], childB.id);

  // Reparent childB out to page root index 0
  const preReparentIdx = getNodeSiblingIndex(engine, engine.getNode(childB.id));
  engine.reparentNode(childB.id, null, 0);
  recordHierarchyChange({
    historyManager,
    documentEngine: engine,
    nodeId: childB.id,
    oldParentId: frame.id,
    oldIndex: preReparentIdx,
    newParentId: null,
    newIndex: 0,
  });
  assert.equal(engine.getNode(childB.id).parentId, null);
  historyManager.undo();
  assert.equal(engine.getNode(childB.id).parentId, frame.id);

  // 6. Visibility, Lock, Rename (including metadata cleanup)
  const visBefore = captureNodePatchSnapshots(engine, [childA.id], ['visible']);
  engine.updateNode(childA.id, { visible: false });
  recordNodePatchIfChanged({
    historyManager,
    documentEngine: engine,
    type: HISTORY_COMMAND_TYPES.TOGGLE_VISIBILITY,
    description: 'Hide Child A',
    before: visBefore,
    after: captureNodePatchSnapshots(engine, [childA.id], ['visible']),
  });
  assert.equal(engine.getNode(childA.id).visible, false);
  historyManager.undo();
  assert.equal(engine.getNode(childA.id).visible, true);

  const lockBefore = captureNodePatchSnapshots(engine, [childA.id], ['locked']);
  engine.updateNode(childA.id, { locked: true });
  recordNodePatchIfChanged({
    historyManager,
    documentEngine: engine,
    type: HISTORY_COMMAND_TYPES.TOGGLE_LOCK,
    description: 'Lock Child A',
    before: lockBefore,
    after: captureNodePatchSnapshots(engine, [childA.id], ['locked']),
  });
  assert.equal(engine.getNode(childA.id).locked, true);
  historyManager.undo();
  assert.equal(engine.getNode(childA.id).locked, false);

  const renameBefore = captureNodePatchSnapshots(engine, [childA.id], ['name', 'metadata']);
  engine.updateNode(childA.id, { name: 'Renamed Box', metadata: { customName: true } });
  recordNodePatchIfChanged({
    historyManager,
    documentEngine: engine,
    type: HISTORY_COMMAND_TYPES.RENAME_NODE,
    description: 'Rename to Renamed Box',
    before: renameBefore,
    after: captureNodePatchSnapshots(engine, [childA.id], ['name', 'metadata']),
  });
  assert.equal(engine.getNode(childA.id).name, 'Renamed Box');
  assert.equal(engine.getNode(childA.id).metadata.customName, true);
  historyManager.undo();
  assert.equal(engine.getNode(childA.id).name, 'Child A');
  assert.equal('customName' in (engine.getNode(childA.id).metadata || {}), false);

  // 7. Page background mutation
  const pageBefore = capturePagePatchSnapshot(engine, pageId, ['backgroundColor']);
  engine.updatePage(pageId, { backgroundColor: '#123456' });
  recordPagePatchIfChanged({
    historyManager,
    documentEngine: engine,
    pageId,
    before: pageBefore,
    after: capturePagePatchSnapshot(engine, pageId, ['backgroundColor']),
  });
  assert.equal(engine.getPage(pageId).backgroundColor, '#123456');
  historyManager.undo();
  assert.equal(engine.getPage(pageId).backgroundColor, pageBefore.backgroundColor);
  historyManager.redo();
  assert.equal(engine.getPage(pageId).backgroundColor, '#123456');

  // 8. Line endpoint edit
  const line = engine.createNode(pageId, {
    type: 'LINE',
    name: 'Arrow 1',
    position: { x: 10, y: 10 },
    size: { width: 100, height: 0 },
    metadata: {
      variant: 'arrow',
      endCap: 'ARROW',
      points: [{ x: 0, y: 0 }, { x: 100, y: 0 }],
      normalizedPoints: [{ x: 0, y: 0 }, { x: 1, y: 0 }],
    },
  });
  selectionEngine.select(line.id);
  const preLine = engine.getNode(line.id);
  selectionEngine.startEndpointEdit('end', { x: 110, y: 10 });
  selectionEngine.updateEndpointEdit({ x: 200, y: 80 });
  selectionEngine.endEndpointEdit({ x: 200, y: 80 });
  const editedLine = engine.getNode(line.id);
  assert.equal(editedLine.size.width, 190);
  assert.equal(editedLine.size.height, 70);
  historyManager.undo();
  assert.deepEqual(engine.getNode(line.id).size, preLine.size);
  assert.deepEqual(engine.getNode(line.id).position, preLine.position);
  historyManager.redo();
  assert.equal(engine.getNode(line.id).size.width, 190);
  assert.equal(engine.getNode(line.id).size.height, 70);

  // 9. Multi-delete root filtering preserves exact indices
  const rootIds = filterRootNodeIds(engine, [frame.id, childA.id]);
  assert.deepEqual(rootIds, [frame.id]);
  assert.equal(engine.validateDocument(fx.doc.id).valid, true);
});

test('Drawing tools: all 6 tools commit 1 CREATE_NODE entry and cancel commits 0', () => {
  const fx = createFixture();
  const { engine, pageId, historyManager } = fx;
  const drawing = createDrawingSession();
  const tools = ['rectangle', 'ellipse', 'line', 'arrow', 'frame', 'section'];

  for (const toolId of tools) {
    // Cancel produces 0 entries
    const beforeCount = historyManager.getHistoryState().undoCount;
    drawing.begin(toolId, { x: 10, y: 10 });
    drawing.update({ x: 80, y: 60 });
    drawing.cancel();
    assert.equal(historyManager.getHistoryState().undoCount, beforeCount);

    // Commit produces 1 entry
    drawing.begin(toolId, { x: 10, y: 10 });
    const name = getNextDrawnLayerName(engine, pageId, toolId);
    const committed = drawing.commit({ x: 120, y: 90 }, {}, { name, index: 0 });
    assert.equal(committed.committed, true);
    const node = engine.createNode(pageId, committed.input);
    recordCreateNode({
      historyManager,
      documentEngine: engine,
      nodeId: node.id,
      description: `Create ${node.name}`,
      selectionBefore: [],
      selectionAfter: [node.id],
    });
    assert.equal(historyManager.getHistoryState().undoCount, beforeCount + 1);
  }

  // Undo all 6 drawn nodes
  for (let i = 0; i < 6; i += 1) {
    historyManager.undo();
  }
  assert.equal(historyManager.getHistoryState().undoCount, 0);
  assert.equal(historyManager.getHistoryState().redoCount, 6);
  // Redo all 6 drawn nodes
  for (let i = 0; i < 6; i += 1) {
    historyManager.redo();
  }
  assert.equal(historyManager.getHistoryState().undoCount, 6);
  assert.equal(engine.validateDocument(fx.doc.id).valid, true);
});

test('Nudge coalescing: rapid nudges merge into 1 entry, timeout starts new entry, return-to-origin cancels', () => {
  const fx = createFixture({ nudgeCoalesceMs: 400 });
  const node = fx.engine.createNode(fx.pageId, {
    type: 'RECTANGLE',
    name: 'Nudged',
    position: { x: 50, y: 50 },
    size: { width: 40, height: 40 },
  });
  fx.selectionEngine.select(node.id);

  fx.selectionEngine.nudge(1, 0);
  fx.advanceClock(100);
  fx.selectionEngine.nudge(1, 0);
  fx.advanceClock(100);
  fx.selectionEngine.nudge(10, 0);
  assert.equal(fx.historyManager.getHistoryState().undoCount, 1);
  assert.deepEqual(fx.engine.getNode(node.id).position, { x: 62, y: 50 });

  // Return to original position cancels entry
  fx.advanceClock(50);
  fx.selectionEngine.nudge(-12, 0);
  assert.equal(fx.historyManager.getHistoryState().undoCount, 0);
  assert.deepEqual(fx.engine.getNode(node.id).position, { x: 50, y: 50 });

  // Timeout creates separate history entries
  fx.selectionEngine.nudge(5, 0);
  fx.advanceClock(500);
  fx.selectionEngine.nudge(5, 0);
  assert.equal(fx.historyManager.getHistoryState().undoCount, 2);
  fx.historyManager.undo();
  assert.deepEqual(fx.engine.getNode(node.id).position, { x: 55, y: 50 });
  fx.historyManager.undo();
  assert.deepEqual(fx.engine.getNode(node.id).position, { x: 50, y: 50 });
});

test('Text Editor: create+initial typing = 1 CREATE_NODE entry, edit = 1 TEXT_EDIT entry, Escape = 0 entries', () => {
  const { MockElement } = makeSimpleDom();
  const prevDoc = globalThis.document;
  const prevWin = globalThis.window;
  globalThis.document = { activeElement: null, addEventListener() {}, removeEventListener() {} };
  globalThis.window = { addEventListener() {}, removeEventListener() {} };

  try {
    const fx = createFixture();
    const overlayEl = new MockElement('div');
    const inputEl = new MockElement('textarea');
    const canvasEngine = {
      getContext: () => null,
      getCamera: () => ({ x: 0, y: 0, zoom: 1 }),
      documentToViewport: (p) => p,
      setEditingTextNodeId() {},
      requestRender() {},
    };
    const textEditor = createTextEditor({
      state: fx.state,
      bus: fx.bus,
      canvasEngine,
      selectionEngine: fx.selectionEngine,
      overlayEl,
      inputEl,
      textOps: {
        computeTextLayout,
        createCanvasTextMeasurer,
        deriveTextLayerName,
        getNodeTextData,
        hexToRgba,
        resolveFontStack,
        resolveTextFill,
        updateTextCharacters,
      },
      historyOps: {
        HISTORY_COMMAND_TYPES,
        captureNodePatchSnapshots,
        recordCreateNode,
        recordNodePatchIfChanged,
      },
    });

    // 1. Create + cancel with Escape -> deleted, 0 entries
    const cancelledNode = createClickTextNode(fx.engine, fx.pageId, { x: 40, y: 40 });
    textEditor.startEditing(cancelledNode.id, { mode: 'create', priorSelectedIds: [] });
    inputEl.value = 'Draft';
    inputEl.dispatch('input');
    textEditor.cancelEdit();
    assert.equal(fx.engine.getNode(cancelledNode.id), null);
    assert.equal(fx.historyManager.getHistoryState().undoCount, 0);

    // 2. Create + typing + commit -> 1 CREATE_NODE entry
    const createdNode = createClickTextNode(fx.engine, fx.pageId, { x: 60, y: 60 });
    textEditor.startEditing(createdNode.id, { mode: 'create', priorSelectedIds: [] });
    inputEl.value = 'H';
    inputEl.dispatch('input');
    inputEl.value = 'Hello World';
    inputEl.dispatch('input');
    textEditor.commitEdit();
    assert.equal(fx.historyManager.getHistoryState().undoCount, 1);
    assert.equal(fx.engine.getNode(createdNode.id).text.characters, 'Hello World');

    fx.historyManager.undo();
    assert.equal(fx.engine.getNode(createdNode.id), null);
    fx.historyManager.redo();
    assert.equal(fx.engine.getNode(createdNode.id).text.characters, 'Hello World');

    // 3. Edit + Escape -> restored, still 1 entry
    textEditor.startEditing(createdNode.id, { mode: 'edit' });
    inputEl.value = 'Abandoned Edit';
    inputEl.dispatch('input');
    textEditor.cancelEdit();
    assert.equal(fx.engine.getNode(createdNode.id).text.characters, 'Hello World');
    assert.equal(fx.historyManager.getHistoryState().undoCount, 1);

    // 4. Edit + typing + commit -> 1 TEXT_EDIT entry
    textEditor.startEditing(createdNode.id, { mode: 'edit' });
    inputEl.value = 'Updated Headline';
    inputEl.dispatch('input');
    textEditor.commitEdit();
    assert.equal(fx.historyManager.getHistoryState().undoCount, 2);
    assert.equal(fx.engine.getNode(createdNode.id).text.characters, 'Updated Headline');

    fx.historyManager.undo();
    assert.equal(fx.engine.getNode(createdNode.id).text.characters, 'Hello World');
    fx.historyManager.redo();
    assert.equal(fx.engine.getNode(createdNode.id).text.characters, 'Updated Headline');

    textEditor.destroy();
  } finally {
    globalThis.document = prevDoc;
    globalThis.window = prevWin;
  }
});

test('Inspector: scrub = 1 entry, typing Enter/blur = 1 entry, Escape rollback = 0 entries, page-bg & color commits', () => {
  const { MockElement } = makeSimpleDom();
  const prevDoc = globalThis.document;
  const prevWin = globalThis.window;

  const elements = new Map();
  const getOrCreate = (sel, tag = 'input') => {
    if (!elements.has(sel)) {
      const el = new MockElement(tag);
      elements.set(sel, el);
    }
    return elements.get(sel);
  };

  const xInput = getOrCreate('[data-prop-input="x"]', 'input');
  xInput.dataset.propInput = 'x';
  const xScrub = getOrCreate('[data-scrub-handle="x"]', 'label');
  xScrub.dataset.scrubHandle = 'x';
  const pageBgCtrl = getOrCreate('[data-component="color-control"][data-color-key="page-bg"]', 'div');
  pageBgCtrl.dataset.colorKey = 'page-bg';
  const pageBgHex = new MockElement('input');
  pageBgHex.className = 'color-hex-input';
  const pageBgNative = new MockElement('input');
  pageBgNative.className = 'color-native-input';
  const pageBgSwatch = new MockElement('div');
  pageBgSwatch.className = 'color-swatch-box';
  pageBgCtrl.querySelector = (s) => {
    if (s === '.color-hex-input') return pageBgHex;
    if (s === '.color-native-input') return pageBgNative;
    if (s === '.color-swatch-box') return pageBgSwatch;
    return null;
  };
  pageBgCtrl.querySelectorAll = () => [];

  globalThis.document = {
    activeElement: null,
    body: { classList: new MockElement('div').classList },
    pointerLockEnabled: false,
    pointerLockElement: null,
    querySelector: (sel) => {
      if (sel === '[data-prop-input="x"]') return xInput;
      if (sel === '[data-scrub-handle="x"]') return xScrub;
      if (sel === '[data-component="color-control"][data-color-key="page-bg"]') return pageBgCtrl;
      return null;
    },
    querySelectorAll: (sel) => {
      if (sel === '[data-component="color-control"]') return [pageBgCtrl];
      return [];
    },
    addEventListener() {},
    removeEventListener() {},
  };
  globalThis.window = {
    innerWidth: 1280,
    innerHeight: 800,
    addEventListener() {},
    removeEventListener() {},
  };

  try {
    const fx = createFixture();
    const box = fx.engine.createNode(fx.pageId, {
      type: 'RECTANGLE',
      name: 'Inspector Box',
      position: { x: 100, y: 100 },
      size: { width: 120, height: 80 },
    });
    fx.selectionEngine.select(box.id);

    const inspector = initInspector({
      state: fx.state,
      bus: fx.bus,
      propertyOps: {
        MIXED_VALUE,
        applyPropertyUpdate,
        capturePropertySnapshot,
        computeScrubbedValue,
        createCanvasTextMeasurer,
        formatPropertyNumber,
        getNodeProperty,
        getPrimaryStroke,
        getSharedPropertyState,
        parseFiniteInput,
        restorePropertySnapshot,
      },
      historyOps: {
        HISTORY_COMMAND_TYPES,
        captureNodePatchSnapshots,
        capturePagePatchSnapshot,
        convertPropertySnapshotToPatches,
        recordNodePatchIfChanged,
        recordPagePatchIfChanged,
      },
    });

    // 1. Numeric typing + Escape -> rollback, 0 entries
    xInput.dispatch('focus');
    xInput.value = '250';
    xInput.dispatch('input');
    xInput.dispatch('keydown', { key: 'Escape' });
    assert.equal(fx.engine.getNode(box.id).position.x, 100);
    assert.equal(fx.historyManager.getHistoryState().undoCount, 0);

    // 2. Numeric typing + Enter -> 1 entry
    xInput.dispatch('focus');
    xInput.value = '175';
    xInput.dispatch('input');
    xInput.dispatch('keydown', { key: 'Enter' });
    assert.equal(fx.engine.getNode(box.id).position.x, 175);
    assert.equal(fx.historyManager.getHistoryState().undoCount, 1);

    fx.historyManager.undo();
    assert.equal(fx.engine.getNode(box.id).position.x, 100);

    // 3. Scrub drag -> 1 entry even across multiple pointermove ticks
    xScrub.dispatch('pointerdown', { button: 0, pointerId: 1, clientX: 100, clientY: 100 });
    xScrub.dispatch('pointermove', { pointerId: 1, clientX: 110, clientY: 100 });
    xScrub.dispatch('pointermove', { pointerId: 1, clientX: 130, clientY: 100 });
    xScrub.dispatch('pointerup', { button: 0, pointerId: 1, clientX: 130, clientY: 100 });
    assert.equal(fx.engine.getNode(box.id).position.x, 130);
    assert.equal(fx.historyManager.getHistoryState().undoCount, 1);

    fx.historyManager.undo();
    assert.equal(fx.engine.getNode(box.id).position.x, 100);

    // 4. Page background hex color edit + Enter -> 1 entry
    const origBg = fx.engine.getPage(fx.pageId).backgroundColor;
    pageBgHex.dispatch('focus');
    pageBgHex.value = '112233';
    pageBgHex.dispatch('input');
    pageBgHex.dispatch('keydown', { key: 'Enter' });
    assert.equal(fx.engine.getPage(fx.pageId).backgroundColor, '#112233');
    assert.equal(fx.historyManager.getHistoryState().undoCount, 1);

    fx.historyManager.undo();
    assert.equal(fx.engine.getPage(fx.pageId).backgroundColor, origBg);

    inspector.destroy();
  } finally {
    globalThis.document = prevDoc;
    globalThis.window = prevWin;
  }
});

test('Keyboard Controller: Ctrl/Cmd+Z, Ctrl/Cmd+Shift+Z, Ctrl+Y emit history events and respect typing/editing guards', async () => {
  const { pathToFileURL } = await import('node:url');
  const rawSrc = await readFile(path.resolve('apps/web/public/js/core/keyboard.js'), 'utf8');
  const sharedUrl = pathToFileURL(path.resolve('packages/shared/src/index.js')).href;
  const rewritten = rawSrc.replace("'/packages/shared/src/index.js'", JSON.stringify(sharedUrl));
  const dataUrl = `data:text/javascript;base64,${Buffer.from(rewritten).toString('base64')}`;
  const { initKeyboardShortcuts } = await import(dataUrl);
  const winListeners = new Map();
  const prevWin = globalThis.window;
  globalThis.window = {
    addEventListener(type, fn) {
      if (!winListeners.has(type)) winListeners.set(type, []);
      winListeners.get(type).push(fn);
    },
  };

  try {
    const bus = createEventBus();
    const events = [];
    bus.on('history:undo', () => events.push('undo'));
    bus.on('history:redo', () => events.push('redo'));

    const state = {
      activeTool: 'move',
      isSpacePanning: false,
      textEditor: { isEditing: () => false },
    };
    initKeyboardShortcuts({ state, bus });

    const fireKey = (event) => {
      for (const fn of winListeners.get('keydown') || []) {
        fn({ preventDefault() {}, ...event });
      }
    };

    fireKey({ key: 'z', ctrlKey: true, metaKey: false, shiftKey: false, altKey: false });
    fireKey({ key: 'Z', ctrlKey: false, metaKey: true, shiftKey: true, altKey: false });
    fireKey({ key: 'y', ctrlKey: true, metaKey: false, shiftKey: false, altKey: false });
    assert.deepEqual(events, ['undo', 'redo', 'redo']);

    // Guard: ignored while typing inside INPUT
    fireKey({ key: 'z', ctrlKey: true, target: { tagName: 'INPUT' } });
    // Guard: ignored while inline text editor active
    state.textEditor.isEditing = () => true;
    fireKey({ key: 'z', ctrlKey: true });
    assert.deepEqual(events, ['undo', 'redo', 'redo']);
  } finally {
    globalThis.window = prevWin;
  }
});
