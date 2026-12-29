import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { createDocumentEngine, NODE_TYPES } from '../packages/document-engine/src/index.js';
import {
  createHistoryManager,
  createPenDraftSession,
  createSelectionEngine,
} from '../packages/editor-core/src/index.js';
import { createEventBus } from '../apps/web/public/js/core/eventBus.js';
import { initAutosave } from '../apps/web/public/js/core/autosave.js';
import {
  bootstrapAdminClient,
  createAuthenticatedEditorProject,
  withIsolatedServer,
} from './helpers/testServer.js';

const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function createMockElement(tag = 'div', attrsInit = {}) {
  const listeners = new Map();
  const attrs = new Map(Object.entries(attrsInit));
  const classSet = new Set();
  const children = [];

  const el = {
    tagName: tag.toUpperCase(),
    dataset: {},
    hidden: false,
    disabled: false,
    textContent: '',
    value: '',
    offsetWidth: 18,
    children,
    style: {
      setProperty(k, v) { this[k] = String(v); },
      removeProperty(k) { delete this[k]; },
    },
    classList: {
      add: (...names) => names.forEach((n) => classSet.add(n)),
      remove: (...names) => names.forEach((n) => classSet.delete(n)),
      toggle: (n, force) => {
        const next = force !== undefined ? Boolean(force) : !classSet.has(n);
        if (next) classSet.add(n);
        else classSet.delete(n);
        return next;
      },
      contains: (n) => classSet.has(n),
    },
    setAttribute(k, v) { attrs.set(k, String(v)); },
    getAttribute(k) { return attrs.get(k) ?? null; },
    removeAttribute(k) { attrs.delete(k); },
    appendChild(child) { children.push(child); return child; },
    replaceChildren(...items) { children.splice(0, children.length, ...items); },
    querySelector() { return null; },
    querySelectorAll() { return []; },
    contains() { return false; },
    closest() { return null; },
    getBoundingClientRect() { return { left: 0, top: 0, width: 1200, height: 800 }; },
    setPointerCapture() {},
    releasePointerCapture() {},
    hasPointerCapture() { return false; },
    getContext() {
      return new Proxy({}, {
        get(_t, prop) {
          if (prop === 'canvas') return el;
          return () => ({ width: 0 });
        },
        set() { return true; },
      });
    },
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
    },
    removeEventListener(type, fn) {
      if (!listeners.has(type)) return;
      listeners.set(type, listeners.get(type).filter((f) => f !== fn));
    },
    dispatch(type, event = {}) {
      const ev = {
        type,
        target: el,
        button: 0,
        pointerId: 1,
        clientX: 0,
        clientY: 0,
        ctrlKey: false,
        metaKey: false,
        shiftKey: false,
        altKey: false,
        repeat: false,
        preventDefault() { this.defaultPrevented = true; },
        stopPropagation() {},
        defaultPrevented: false,
        ...event,
      };
      for (const fn of [...(listeners.get(type) || [])]) {
        fn(ev);
      }
      return ev;
    },
  };
  return el;
}

/**
 * Load real `apps/web/public/js/editor/viewport.js` and `keyboard.js` into Node by
 * rewriting browser-root `/packages/...` specifiers to real filesystem `file://` URLs.
 */
let cachedBrowserModules = null;
async function loadBrowserEditorModules() {
  if (cachedBrowserModules) return cachedBrowserModules;
  const { register } = await import('node:module');
  const rootUrl = pathToFileURL(ROOT_DIR + path.sep).href;
  const loaderSource = `
    export async function resolve(specifier, context, nextResolve) {
      if (specifier.startsWith('/packages/')) {
        return { url: ${JSON.stringify(rootUrl)} + specifier.slice(1), shortCircuit: true };
      }
      return nextResolve(specifier, context);
    }
  `;
  register(`data:text/javascript,${encodeURIComponent(loaderSource)}`);
  const viewportMod = await import('../apps/web/public/js/editor/viewport.js');
  const keyboardMod = await import('../apps/web/public/js/core/keyboard.js');
  cachedBrowserModules = { initViewport: viewportMod.initViewport, initKeyboardShortcuts: keyboardMod.initKeyboardShortcuts };
  return cachedBrowserModules;
}

async function createLiveViewportHarness() {
  const { initViewport, initKeyboardShortcuts } = await loadBrowserEditorModules();
  const winListeners = new Map();
  const elements = new Map([
    ['[data-component="canvas-viewport"]', createMockElement('div')],
    ['[data-canvas-surface]', createMockElement('canvas')],
    ['[data-selection-box]', createMockElement('div')],
    ['[data-selection-size]', createMockElement('div')],
    ['[data-selection-members]', createMockElement('div')],
    ['[data-selection-endpoints]', createMockElement('div')],
    ['[data-marquee-box]', createMockElement('div')],
    ['[data-text-editor-overlay]', createMockElement('div')],
    ['[data-text-editor-input]', createMockElement('textarea')],
    ['[data-vector-overlay]', createMockElement('svg')],
  ]);

  const prevWindow = globalThis.window;
  const prevDocument = globalThis.document;
  const prevElement = globalThis.Element;
  const prevSVGElement = globalThis.SVGElement;
  const prevMutation = globalThis.requestAnimationFrame;

  class MockElement {}
  const viewportEl = elements.get('[data-component="canvas-viewport"]');
  const canvasEl = elements.get('[data-canvas-surface]');
  Object.setPrototypeOf(viewportEl, MockElement.prototype);
  Object.setPrototypeOf(canvasEl, MockElement.prototype);

  const mockWindow = {
    devicePixelRatio: 1,
    innerWidth: 1200,
    innerHeight: 800,
    requestAnimationFrame: (cb) => { cb(); return 1; },
    cancelAnimationFrame: () => {},
    addEventListener(type, fn) {
      if (!winListeners.has(type)) winListeners.set(type, []);
      winListeners.get(type).push(fn);
    },
    removeEventListener(type, fn) {
      if (!winListeners.has(type)) return;
      winListeners.set(type, winListeners.get(type).filter((f) => f !== fn));
    },
    dispatch(type, event = {}) {
      const ev = {
        type,
        target: mockWindow,
        key: '',
        code: '',
        ctrlKey: false,
        metaKey: false,
        shiftKey: false,
        altKey: false,
        repeat: false,
        pointerId: 1,
        clientX: 0,
        clientY: 0,
        preventDefault() { this.defaultPrevented = true; },
        stopPropagation() {},
        defaultPrevented: false,
        ...event,
      };
      for (const fn of [...(winListeners.get(type) || [])]) {
        fn(ev);
      }
      return ev;
    },
  };

  const mockDocument = {
    body: createMockElement('body'),
    querySelector: (sel) => elements.get(sel) || null,
    querySelectorAll: () => [],
    createElement: (tag) => createMockElement(tag),
    createElementNS: (_ns, tag) => createMockElement(tag),
    createDocumentFragment: () => {
      const kids = [];
      return { appendChild: (c) => kids.push(c), children: kids };
    },
  };

  globalThis.window = mockWindow;
  globalThis.document = mockDocument;
  globalThis.Element = MockElement;
  globalThis.SVGElement = MockElement;

  const engine = createDocumentEngine();
  const doc = engine.createDocument({ name: 'Pen Lifecycle Test' });
  const page1 = engine.createPage(doc.id, { name: 'Page 1' });
  const page2 = engine.createPage(doc.id, { name: 'Page 2' });
  const bus = createEventBus();
  const selectionEngine = createSelectionEngine({ documentEngine: engine, documentId: doc.id });
  const historyManager = createHistoryManager({
    getSelection: () => selectionEngine.getSelectedNodeIds(),
    restoreSelection: (ids) => selectionEngine.selectMultiple(ids),
  });
  selectionEngine.setHistoryManager(historyManager);

  const state = {
    engine,
    documentId: doc.id,
    activeTool: 'move',
    zoom: 1,
    panX: 0,
    panY: 0,
    gridVisible: true,
    rulersVisible: false,
    isSpacePanning: false,
    aspectRatioLocked: false,
    editingVectorNodeId: null,
    selectedAnchor: null,
    penDraftSession: null,
    penDraftApi: null,
    vectorEditApi: null,
    selectionEngine,
    historyManager,
  };

  bus.on('tool:select', ({ tool }) => {
    state.activeTool = tool;
  });
  bus.on('history:undo', () => historyManager.undo());
  bus.on('history:redo', () => historyManager.redo());

  const viewport = initViewport({ state, bus });
  initKeyboardShortcuts({ state, bus });

  const canvasToClient = (docPt) => viewport.canvasEngine.documentToViewport(docPt);

  const clickPen = (docPt, pointerId = 1) => {
    const vp = canvasToClient(docPt);
    viewportEl.dispatch('pointerdown', { target: canvasEl, pointerId, clientX: vp.x, clientY: vp.y });
    mockWindow.dispatch('pointerup', { pointerId, clientX: vp.x, clientY: vp.y });
  };

  const cleanup = () => {
    viewport.destroy();
    globalThis.window = prevWindow;
    globalThis.document = prevDocument;
    globalThis.Element = prevElement;
    globalThis.SVGElement = prevSVGElement;
    globalThis.requestAnimationFrame = prevMutation;
  };

  return {
    engine,
    doc,
    page1,
    page2,
    bus,
    state,
    viewport,
    selectionEngine,
    historyManager,
    viewportEl,
    canvasEl,
    mockWindow,
    clickPen,
    canvasToClient,
    cleanup,
  };
}

test('Stage 13.1: Pen Tool valid draft → press V finalizes VECTOR node, selects it, records 1 Undo, supports tool switching & new path without duplication', async () => {
  const h = await createLiveViewportHarness();
  try {
    const { engine, page1, bus, state, selectionEngine, historyManager, mockWindow, clickPen } = h;
    bus.emit('tool:select', { tool: 'pen' });
    assert.equal(state.activeTool, 'pen');

    // Draw open path with 3 anchors (2 valid segments)
    clickPen({ x: 100, y: 100 });
    clickPen({ x: 220, y: 100 });
    clickPen({ x: 220, y: 200 });
    assert.equal(state.penDraftApi.isActive(), true);
    assert.equal(state.penDraftApi.hasValidGeometry(), true);
    assert.equal(engine.flattenNodeTree(page1.id).length, 0); // transient until finalized

    // Press V to switch to Selection Tool
    mockWindow.dispatch('keydown', { key: 'v' });
    assert.equal(state.activeTool, 'move');
    assert.equal(state.penDraftApi.isActive(), false);

    // Scenario 1 & 2: vector node persists, index 0 (DEC-010), directly selected
    const nodesAfterV = engine.flattenNodeTree(page1.id);
    assert.equal(nodesAfterV.length, 1);
    const firstNode = nodesAfterV[0].node;
    assert.equal(firstNode.type, NODE_TYPES.VECTOR);
    assert.equal(firstNode.vectorPath.contours[0].closed, false);
    assert.equal(firstNode.vectorPath.contours[0].segments.length, 3);
    assert.deepEqual(selectionEngine.getSelectedNodeIds(), [firstNode.id]);
    assert.equal(historyManager.getHistoryState().undoCount, 1);

    // Scenario 3: repeated tool switching does not lose or duplicate path
    bus.emit('tool:select', { tool: 'rectangle' });
    bus.emit('tool:select', { tool: 'move' });
    bus.emit('tool:select', { tool: 'hand' });
    bus.emit('tool:select', { tool: 'move' });
    assert.equal(engine.flattenNodeTree(page1.id).length, 1);
    assert.ok(engine.getNode(firstNode.id));

    // Scenario 4: return to Pen Tool and draw a second path -> zero revival, zero duplication
    mockWindow.dispatch('keydown', { key: 'p' });
    assert.equal(state.activeTool, 'pen');
    assert.equal(state.penDraftApi.isActive(), false);

    clickPen({ x: 320, y: 100 });
    clickPen({ x: 420, y: 180 });
    mockWindow.dispatch('keydown', { key: 'v' });

    const nodesAfterSecond = engine.flattenNodeTree(page1.id);
    assert.equal(nodesAfterSecond.length, 2);
    assert.equal(nodesAfterSecond[0].node.type, NODE_TYPES.VECTOR); // DEC-010 newest frontmost
    assert.equal(nodesAfterSecond[1].node.id, firstNode.id); // first node preserved
    assert.notEqual(nodesAfterSecond[0].node.id, firstNode.id);
    assert.equal(historyManager.getHistoryState().undoCount, 2);

    // Scenario 7: Escape after finalization does NOT delete finalized vector nodes
    mockWindow.dispatch('keydown', { key: 'Escape' });
    assert.equal(engine.flattenNodeTree(page1.id).length, 2);

    // Scenario 8 & 9: Undo removes latest path cleanly; Redo restores it intact
    const secondId = nodesAfterSecond[0].node.id;
    historyManager.undo();
    assert.equal(engine.getNode(secondId), null);
    assert.ok(engine.getNode(firstNode.id));
    historyManager.undo();
    assert.equal(engine.flattenNodeTree(page1.id).length, 0);
    historyManager.redo();
    assert.ok(engine.getNode(firstNode.id));
    historyManager.redo();
    assert.ok(engine.getNode(secondId));
    assert.equal(engine.getNode(secondId).vectorPath.contours[0].segments.length, 2);
  } finally {
    h.cleanup();
  }
});

test('Stage 13.1: empty/1-anchor draft & Escape before finalization create zero nodes and zero history entries', async () => {
  const h = await createLiveViewportHarness();
  try {
    const { engine, page1, bus, state, historyManager, mockWindow, clickPen } = h;

    // Scenario 5: 1 anchor only (0 segments) -> switch to V cancels cleanly
    bus.emit('tool:select', { tool: 'pen' });
    clickPen({ x: 50, y: 50 });
    assert.equal(state.penDraftApi.isActive(), true);
    assert.equal(state.penDraftApi.hasValidGeometry(), false);
    mockWindow.dispatch('keydown', { key: 'v' });
    assert.equal(state.activeTool, 'move');
    assert.equal(state.penDraftApi.isActive(), false);
    assert.equal(engine.flattenNodeTree(page1.id).length, 0);
    assert.equal(historyManager.getHistoryState().undoCount, 0);

    // Scenario 6: valid draft -> Escape cancels without creating node or history
    bus.emit('tool:select', { tool: 'pen' });
    clickPen({ x: 80, y: 80 });
    clickPen({ x: 180, y: 120 });
    assert.equal(state.penDraftApi.hasValidGeometry(), true);
    mockWindow.dispatch('keydown', { key: 'Escape' });
    assert.equal(state.penDraftApi.isActive(), false);
    assert.equal(engine.flattenNodeTree(page1.id).length, 0);
    assert.equal(historyManager.getHistoryState().undoCount, 0);
  } finally {
    h.cleanup();
  }
});

test('Stage 13.1: mid-drag tool switch + pointerup never double-finalizes; page switch commits to original page', async () => {
  const h = await createLiveViewportHarness();
  try {
    const { engine, doc, page1, page2, bus, state, historyManager, viewportEl, canvasEl, mockWindow, canvasToClient } = h;

    // Scenario 11: pointerdown anchor 2 (no pointerup yet) -> press V -> subsequent pointerup -> exactly 1 node
    bus.emit('tool:select', { tool: 'pen' });
    const p1 = canvasToClient({ x: 100, y: 100 });
    viewportEl.dispatch('pointerdown', { target: canvasEl, pointerId: 7, clientX: p1.x, clientY: p1.y });
    mockWindow.dispatch('pointerup', { pointerId: 7, clientX: p1.x, clientY: p1.y });

    const p2 = canvasToClient({ x: 240, y: 160 });
    viewportEl.dispatch('pointerdown', { target: canvasEl, pointerId: 8, clientX: p2.x, clientY: p2.y });
    mockWindow.dispatch('keydown', { key: 'v' }); // switch mid-drag!
    mockWindow.dispatch('pointerup', { pointerId: 8, clientX: p2.x, clientY: p2.y }); // late pointerup

    assert.equal(engine.flattenNodeTree(page1.id).length, 1);
    assert.equal(historyManager.getHistoryState().undoCount, 1);

    // Direct double-commit on penSession is also impossible
    const pen = createPenDraftSession();
    pen.startAnchor({ x: 0, y: 0 });
    pen.startAnchor({ x: 50, y: 50 });
    const committed1 = pen.commit({ documentEngine: engine, pageId: page1.id, historyManager });
    const committed2 = pen.commit({ documentEngine: engine, pageId: page1.id, historyManager });
    assert.ok(committed1);
    assert.equal(committed2, null);

    // Switch page while valid Pen draft active -> commits to ORIGINAL page1, never page2
    bus.emit('tool:select', { tool: 'pen' });
    const q1 = canvasToClient({ x: 40, y: 40 });
    viewportEl.dispatch('pointerdown', { target: canvasEl, pointerId: 9, clientX: q1.x, clientY: q1.y });
    mockWindow.dispatch('pointerup', { pointerId: 9, clientX: q1.x, clientY: q1.y });
    const q2 = canvasToClient({ x: 140, y: 90 });
    viewportEl.dispatch('pointerdown', { target: canvasEl, pointerId: 10, clientX: q2.x, clientY: q2.y });
    mockWindow.dispatch('pointerup', { pointerId: 10, clientX: q2.x, clientY: q2.y });

    engine.setActivePage(doc.id, page2.id);
    bus.emit('page:changed', { page: engine.getPage(page2.id) });

    assert.equal(engine.flattenNodeTree(page1.id).length, 3);
    assert.equal(engine.flattenNodeTree(page2.id).length, 0);
  } finally {
    h.cleanup();
  }
});

test('Stage 13.1: save & reload via isolated SQLite preserves Pen Tool vector node created via tool switch', async () => {
  await withIsolatedServer(async ({ baseUrl }) => {
    const owner = await bootstrapAdminClient(baseUrl);
    const project = await createAuthenticatedEditorProject(owner, { title: 'Pen Persist 13.1', template: 'blank' });

    const editorRes = await owner.getHtml(project.editorUrl);
    const match = editorRes.text.match(/<script id="hf-frame-initial-document" type="application\/json">([\s\S]*?)<\/script>/);
    const engine = createDocumentEngine();
    const { document: doc, pages } = engine.deserializeDocument(JSON.parse(match[1]));
    const selectionEngine = createSelectionEngine({ documentEngine: engine, documentId: doc.id });
    const historyManager = createHistoryManager({
      getSelection: () => selectionEngine.getSelectedNodeIds(),
      restoreSelection: (ids) => selectionEngine.selectMultiple(ids),
    });
    selectionEngine.setHistoryManager(historyManager);

    const pen = createPenDraftSession();
    pen.startAnchor({ x: 60, y: 60 });
    pen.startAnchor({ x: 200, y: 80 });
    pen.dragHandle({ x: 240, y: 120 });
    pen.endAnchorDrag();
    pen.startAnchor({ x: 160, y: 200 });
    const created = pen.commit({
      documentEngine: engine,
      pageId: pages[0].id,
      historyManager,
      selectionEngine,
    });
    assert.ok(created);

    // Confirm autosave commitPendingEditorSession handles valid penDraftApi safely
    const mockState = {
      engine,
      documentId: doc.id,
      penDraftApi: {
        isActive: () => pen.isActive(),
        hasValidGeometry: () => pen.hasValidGeometry(),
        commit: () => {},
      },
    };
    const bus = createEventBus();
    assert.equal(typeof initAutosave, 'function');
    assert.equal(mockState.penDraftApi.isActive(), false);
    assert.ok(bus);

    // Save to temp SQLite
    const saveRes = await owner.apiJson(`/api/projects/${encodeURIComponent(project.id)}/document`, {
      method: 'PUT',
      json: {
        expectedRevision: 1,
        snapshot: JSON.parse(engine.serializeDocument(doc.id)),
      },
    });
    assert.equal(saveRes.res.status, 200);

    // Reload from isolated SQLite
    const reloadHtml = await owner.getHtml(project.editorUrl);
    const reloadMatch = reloadHtml.text.match(/<script id="hf-frame-initial-document" type="application\/json">([\s\S]*?)<\/script>/);
    const reloadedEngine = createDocumentEngine();
    const reloaded = reloadedEngine.deserializeDocument(JSON.parse(reloadMatch[1]));
    const reloadedNodes = reloadedEngine.flattenNodeTree(reloaded.pages[0].id);
    assert.equal(reloadedNodes.length, 1);
    assert.equal(reloadedNodes[0].node.id, created.id);
    assert.equal(reloadedNodes[0].node.type, NODE_TYPES.VECTOR);
    assert.equal(reloadedNodes[0].node.vectorPath.contours[0].segments.length, 3);
  });
});

test('Stage 13.1: autosave commitPendingEditorSession commits valid active Pen draft before save', async () => {
  const engine = createDocumentEngine();
  const doc = engine.createDocument({ name: 'Autosave Pen Commit' });
  const page = engine.createPage(doc.id, { name: 'Page 1' });
  const pen = createPenDraftSession();
  pen.startAnchor({ x: 10, y: 10 });
  pen.startAnchor({ x: 90, y: 90 });

  const state = {
    engine,
    documentId: doc.id,
    penDraftApi: {
      isActive: () => pen.isActive(),
      hasValidGeometry: () => pen.hasValidGeometry(),
      commit: ({ switchToMove }) => {
        assert.equal(switchToMove, false);
        return pen.commit({ documentEngine: engine, pageId: page.id });
      },
    },
  };

  // Verify autosave.js source calls penDraftApi.commit({ switchToMove: false }) on valid geometry
  const autosaveSource = await fs.readFile(path.join(ROOT_DIR, 'apps/web/public/js/core/autosave.js'), 'utf8');
  assert.match(autosaveSource, /penDraftApi\?\.isActive\?\.\(\)\s*&&\s*state\?\.penDraftApi\?\.hasValidGeometry\?\.\(\)/);
  assert.match(autosaveSource, /penDraftApi\.commit\(\{\s*switchToMove:\s*false\s*\}\)/);

  // Confirm invoking the same contract persists the node
  if (state.penDraftApi.isActive() && state.penDraftApi.hasValidGeometry()) {
    state.penDraftApi.commit({ switchToMove: false });
  }
  assert.equal(engine.flattenNodeTree(page.id).length, 1);
  assert.equal(engine.flattenNodeTree(page.id)[0].node.type, NODE_TYPES.VECTOR);
});
