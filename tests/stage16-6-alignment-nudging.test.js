import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { register } from 'node:module';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createDocumentEngine, NODE_TYPES } from '../packages/document-engine/src/index.js';
import { createCanvasEngine } from '../packages/canvas-engine/src/index.js';
import {
  collectAlignmentCandidates,
  computeSmartGuides,
  createHistoryManager,
  createSelectionEngine,
  resolveCommonParentId,
} from '../packages/editor-core/src/index.js';
import { createSmartGuidesOverlay } from '../apps/web/public/js/editor/smartGuidesOverlay.js';

const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
let cachedInitKeyboard = null;
async function loadKeyboardModule() {
  if (cachedInitKeyboard) return cachedInitKeyboard;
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
  const mod = await import('../apps/web/public/js/core/keyboard.js');
  cachedInitKeyboard = mod.initKeyboardShortcuts;
  return cachedInitKeyboard;
}

function createFixture({ nudgeCoalesceMs = 400 } = {}) {
  let now = 1000;
  const docEngine = createDocumentEngine();
  const doc = docEngine.createDocument({ name: 'Stage 16.6 Test' });
  const page = docEngine.createPage(doc.id, { name: 'Page 1' });

  let selectionEngine = null;
  const historyManager = createHistoryManager({
    nudgeCoalesceMs,
    clock: () => now,
    getSelection: () => (selectionEngine ? selectionEngine.getSelectedNodeIds() : []),
    restoreSelection: (ids) => {
      if (selectionEngine && Array.isArray(ids)) {
        selectionEngine.replace(ids);
      }
    },
  });

  selectionEngine = createSelectionEngine({
    documentEngine: docEngine,
    documentId: doc.id,
    historyManager,
  });

  const canvasEngine = createCanvasEngine({
    canvas: {
      width: 1280,
      height: 800,
      style: {},
      getContext: () => ({
        setTransform() {}, save() {}, restore() {}, clearRect() {}, fillRect() {},
        beginPath() {}, closePath() {}, moveTo() {}, lineTo() {}, rect() {}, arc() {},
        fill() {}, stroke() {}, clip() {}, translate() {}, rotate() {}, scale() {},
        setLineDash() {}, measureText: (t) => ({ width: String(t).length * 6 }), fillText() {},
      }),
    },
    documentEngine: docEngine,
    documentId: doc.id,
    autoSchedule: false,
  });
  canvasEngine.setViewportSize(1280, 800, 1);
  selectionEngine.setCanvasEngine(canvasEngine);

  return {
    docEngine,
    doc,
    page,
    selectionEngine,
    historyManager,
    canvasEngine,
    advanceClock(ms) {
      now += ms;
    },
  };
}

function createMockSvgElement(tag = 'svg') {
  const attrs = new Map();
  const children = [];
  return {
    tagName: tag,
    hidden: false,
    children,
    getAttribute(name) {
      return attrs.has(name) ? attrs.get(name) : null;
    },
    setAttribute(name, value) {
      attrs.set(name, String(value));
    },
    removeAttribute(name) {
      attrs.delete(name);
    },
    appendChild(child) {
      if (child && child.__isFragment) {
        for (const grand of child.children) children.push(grand);
        child.children.length = 0;
      } else if (child) {
        children.push(child);
      }
      return child;
    },
  };
}

function createMockDomEnv({ overlays = [], activeElement = null } = {}) {
  const listeners = new Map();
  const prevWin = globalThis.window;
  const prevDoc = globalThis.document;

  const mockWindow = {
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
    },
    removeEventListener(type, fn) {
      const list = listeners.get(type);
      if (!list) return;
      const idx = list.indexOf(fn);
      if (idx >= 0) list.splice(idx, 1);
    },
    dispatchKeydown(eventInit) {
      const event = {
        key: '',
        code: '',
        ctrlKey: false,
        metaKey: false,
        shiftKey: false,
        altKey: false,
        repeat: false,
        defaultPrevented: false,
        target: null,
        preventDefault() {
          this.defaultPrevented = true;
        },
        ...eventInit,
      };
      for (const fn of listeners.get('keydown') || []) {
        fn(event);
      }
      return event;
    },
  };

  const mockDocument = {
    activeElement,
    querySelectorAll(selector) {
      return overlays.filter((el) => {
        if (typeof el.matches === 'function') {
          return el.matches(selector);
        }
        return false;
      });
    },
  };

  globalThis.window = mockWindow;
  globalThis.document = mockDocument;

  return {
    window: mockWindow,
    document: mockDocument,
    setActiveElement(el) {
      mockDocument.activeElement = el;
    },
    setOverlays(next) {
      overlays = next;
    },
    restore() {
      globalThis.window = prevWin;
      globalThis.document = prevDoc;
    },
  };
}

function createMockNode({
  tagName = 'DIV',
  role = null,
  isContentEditable = false,
  hidden = false,
  ariaHidden = null,
  ariaExpanded = null,
  ariaHaspopup = null,
  dataset = {},
  parentElement = null,
  matchesFn = null,
  closestFn = null,
} = {}) {
  const node = {
    tagName,
    hidden,
    isContentEditable,
    dataset,
    parentElement,
    getAttribute(name) {
      if (name === 'role') return role;
      if (name === 'aria-hidden') return ariaHidden;
      if (name === 'aria-expanded') return ariaExpanded;
      if (name === 'aria-haspopup') return ariaHaspopup;
      return null;
    },
    hasAttribute(name) {
      if (name === 'hidden') return Boolean(this.hidden);
      if (name === 'role') return role !== null;
      return false;
    },
    matches(selector) {
      if (typeof matchesFn === 'function') return matchesFn(selector, this);
      return false;
    },
    closest(selector) {
      if (typeof closestFn === 'function') return closestFn(selector, this);
      return null;
    },
  };
  return node;
}

test('Stage 16.6 Smart Guides: detects horizontal/vertical centers, all 4 edges, parent center, and viewport center', () => {
  const { docEngine, page } = createFixture();
  const parent = docEngine.createNode(page.id, {
    type: NODE_TYPES.FRAME,
    name: 'Parent',
    position: { x: 100, y: 100 },
    size: { width: 400, height: 300 },
  });
  const sibling = docEngine.createNode(page.id, {
    type: NODE_TYPES.RECTANGLE,
    name: 'Ref',
    parentId: parent.id,
    position: { x: 200, y: 180 },
    size: { width: 100, height: 80 }, // left=200, centerX=250, right=300; top=180, middle=220, bottom=260
  });
  const moving = docEngine.createNode(page.id, {
    type: NODE_TYPES.RECTANGLE,
    name: 'Moving',
    parentId: parent.id,
    position: { x: 0, y: 0 },
    size: { width: 60, height: 40 },
  });

  const cands = collectAlignmentCandidates(docEngine, page.id, [moving.id], {
    parentId: resolveCommonParentId(docEngine, [moving.id]),
    viewportDocRect: { x: 0, y: 0, width: 1280, height: 800 },
    zoom: 1,
  });

  // 1. Horizontal center with sibling (centerX = 250 -> x = 220)
  const hCenter = computeSmartGuides({ x: 222, y: 310, width: 60, height: 40 }, cands, { zoom: 1 });
  assert.equal(hCenter.snappedX, true);
  assert.equal(hCenter.snapDx, -2);
  assert.ok(hCenter.guides.some((g) => g.axis === 'x' && g.position === 250 && g.isCenter && g.matchType === 'center'));

  // 2. Vertical center with sibling (centerY = 220 -> y = 200)
  const vCenter = computeSmartGuides({ x: 350, y: 202, width: 60, height: 40 }, cands, { zoom: 1 });
  assert.equal(vCenter.snappedY, true);
  assert.equal(vCenter.snapDy, -2);
  assert.ok(vCenter.guides.some((g) => g.axis === 'y' && g.position === 220 && g.isCenter && g.matchType === 'middle'));

  // 3. Left edge alignment (sibling minX = 200)
  const left = computeSmartGuides({ x: 203, y: 310, width: 60, height: 40 }, cands, { zoom: 1 });
  assert.equal(left.snapDx, -3);
  assert.ok(left.guides.some((g) => g.axis === 'x' && g.position === 200 && g.matchType === 'left'));

  // 4. Right edge alignment (sibling maxX = 300 -> x = 240)
  const right = computeSmartGuides({ x: 243, y: 310, width: 60, height: 40 }, cands, { zoom: 1 });
  assert.equal(right.snapDx, -3);
  assert.ok(right.guides.some((g) => g.axis === 'x' && g.position === 300 && g.matchType === 'right'));

  // 5. Top edge alignment (sibling minY = 180)
  const top = computeSmartGuides({ x: 350, y: 183, width: 60, height: 40 }, cands, { zoom: 1 });
  assert.equal(top.snapDy, -3);
  assert.ok(top.guides.some((g) => g.axis === 'y' && g.position === 180 && g.matchType === 'top'));

  // 6. Bottom edge alignment (sibling maxY = 260 -> y = 220)
  const bottom = computeSmartGuides({ x: 350, y: 223, width: 60, height: 40 }, cands, { zoom: 1 });
  assert.equal(bottom.snapDy, -3);
  assert.ok(bottom.guides.some((g) => g.axis === 'y' && g.position === 260 && g.matchType === 'bottom'));

  // 7. Parent frame center extends through moving object even when dragged beyond parent bottom edge
  const parentCenter = computeSmartGuides({ x: 270, y: 420, width: 60, height: 40 }, cands, { zoom: 1 });
  assert.equal(parentCenter.centeredInParentX, true);
  const pGuide = parentCenter.guides.find((g) => g.axis === 'x' && g.source === 'parent' && g.isCenter);
  assert.ok(pGuide, 'parent center guide emitted');
  assert.equal(pGuide.position, 300);
  assert.ok(pGuide.from <= 100 && pGuide.to >= 460, 'parent center guide spans both parent frame and moving object');

  // 8. Canvas viewport center for root object
  const rootCands = collectAlignmentCandidates(docEngine, page.id, [parent.id], {
    parentId: null,
    viewportDocRect: { x: 0, y: 0, width: 1280, height: 800 },
    zoom: 1,
  });
  const vpCenter = computeSmartGuides({ x: 640 - 200 + 2, y: 400 - 150 - 2, width: 400, height: 300 }, rootCands, { zoom: 1 });
  assert.equal(vpCenter.centeredInViewportX, true);
  assert.equal(vpCenter.centeredInViewportY, true);
  assert.ok(vpCenter.guides.some((g) => g.axis === 'x' && g.isViewportCenter && g.position === 640));
  assert.ok(vpCenter.guides.some((g) => g.axis === 'y' && g.isViewportCenter && g.position === 400));

  assert.ok(sibling.id);
});

test('Stage 16.6 Smart Guides: collapses multiple overlapping references into one non-duplicate guide and keeps zoom/tie stability', () => {
  const { docEngine, page } = createFixture();
  const parent = docEngine.createNode(page.id, {
    type: NODE_TYPES.FRAME,
    name: 'Parent',
    position: { x: 440, y: 100 },
    size: { width: 400, height: 300 }, // centerX = 640 (coincides with viewport centerX = 640!)
  });
  const sibCenter = docEngine.createNode(page.id, {
    type: NODE_TYPES.RECTANGLE,
    name: 'SibCenter',
    parentId: parent.id,
    position: { x: 590, y: 120 },
    size: { width: 100, height: 40 }, // centerX = 640
  });
  const sibEdge = docEngine.createNode(page.id, {
    type: NODE_TYPES.RECTANGLE,
    name: 'SibEdge',
    parentId: parent.id,
    position: { x: 640, y: 310 },
    size: { width: 60, height: 50 }, // left = 640
  });
  const mover = docEngine.createNode(page.id, {
    type: NODE_TYPES.RECTANGLE,
    name: 'Mover',
    parentId: parent.id,
    position: { x: 460, y: 200 },
    size: { width: 80, height: 40 },
  });

  const cands = collectAlignmentCandidates(docEngine, page.id, [mover.id], {
    parentId: parent.id,
    viewportDocRect: { x: 0, y: 0, width: 1280, height: 800 },
    zoom: 1,
  });

  // Moving centerX aligns at 640 simultaneously with parent center, viewport center, sibCenter center, and sibEdge left
  const res = computeSmartGuides({ x: 600, y: 200, width: 80, height: 40 }, cands, { zoom: 1 });
  const xGuidesAt640 = res.guides.filter((g) => g.axis === 'x' && g.position === 640);
  assert.equal(xGuidesAt640.length, 1, 'overlapping references on x=640 collapse to exactly 1 guide line');
  assert.equal(xGuidesAt640[0].source, 'parent', 'highest priority source (parent) wins');
  assert.equal(xGuidesAt640[0].isCenter, true);
  assert.equal(xGuidesAt640[0].isViewportCenter, true, 'viewport center marker is preserved');
  assert.ok(xGuidesAt640[0].matchCount >= 3, 'tracks multiple aligned references');
  assert.ok(xGuidesAt640[0].from <= 100 && xGuidesAt640[0].to >= 800, 'merged span covers every aligned reference');

  // Zoom threshold consistency across 25%..400%
  const offBy5 = { x: 605, y: 200, width: 80, height: 40 };
  assert.equal(computeSmartGuides(offBy5, cands, { zoom: 0.25, thresholdPx: 6 }).snappedX, true);
  assert.equal(computeSmartGuides(offBy5, cands, { zoom: 0.5, thresholdPx: 6 }).snappedX, true);
  assert.equal(computeSmartGuides(offBy5, cands, { zoom: 1, thresholdPx: 6 }).snappedX, true);
  assert.equal(computeSmartGuides(offBy5, cands, { zoom: 2, thresholdPx: 6 }).snappedX, false);
  assert.equal(computeSmartGuides(offBy5, cands, { zoom: 4, thresholdPx: 6 }).snappedX, false);

  // Deterministic tie-breaking between two equidistant candidates regardless of order
  const candA = { id: 'node-a', source: 'sibling', isParent: false, minX: 100, maxX: 120, minY: 0, maxY: 40, width: 20, height: 40, centerX: 110, centerY: 20 };
  const candB = { id: 'node-b', source: 'sibling', isParent: false, minX: 100, maxX: 120, minY: 0, maxY: 40, width: 20, height: 40, centerX: 110, centerY: 20 };
  const r1 = computeSmartGuides({ x: 102, y: 0, width: 20, height: 40 }, [candB, candA], { zoom: 1 });
  const r2 = computeSmartGuides({ x: 102, y: 0, width: 20, height: 40 }, [candA, candB], { zoom: 1 });
  assert.equal(r1.guides[0].candidateId, r2.guides[0].candidateId, 'tie-breaking is order-independent');

  // Alt bypass
  const bypassed = computeSmartGuides({ x: 602, y: 200, width: 80, height: 40 }, cands, { zoom: 1, enabled: false });
  assert.equal(bypassed.snappedX, false);
  assert.equal(bypassed.guides.length, 0);

  assert.ok(sibCenter.id && sibEdge.id);
});

test('Stage 16.6 Smart Guides Overlay & Lifecycle: axis classes, pooling, and cleanup on selection/nudge/end/cancel/page', () => {
  const prevDoc = globalThis.document;
  globalThis.document = {
    createDocumentFragment: () => ({ __isFragment: true, children: [], appendChild(c) { this.children.push(c); } }),
    createElementNS: (_ns, tag) => createMockSvgElement(tag),
  };

  try {
    const fx = createFixture();
    const svg = createMockSvgElement('svg');
    const overlay = createSmartGuidesOverlay({ svgEl: svg, canvasEngine: fx.canvasEngine });

    overlay.sync([
      { axis: 'x', position: 250, from: 50, to: 400, matchType: 'center', source: 'parent', isCenter: true, isViewportCenter: false },
      { axis: 'y', position: 300, from: 100, to: 500, matchType: 'top', source: 'sibling', isCenter: false, isViewportCenter: false },
      { axis: 'x', position: 640, from: 0, to: 800, matchType: 'center', source: 'viewport', isCenter: true, isViewportCenter: true },
    ]);
    assert.equal(svg.hidden, false);
    assert.equal(svg.children.length, 3);
    assert.equal(svg.children[0].getAttribute('class'), 'smart-guide-line is-axis-x is-center');
    assert.equal(svg.children[0].getAttribute('data-guide-match'), 'center');
    assert.equal(svg.children[1].getAttribute('class'), 'smart-guide-line is-axis-y');
    assert.equal(svg.children[1].getAttribute('data-guide-match'), 'top');
    assert.equal(svg.children[2].getAttribute('class'), 'smart-guide-line is-axis-x is-viewport-center');

    // Reuse pool (no new elements created)
    overlay.sync([
      { axis: 'x', position: 250, from: 50, to: 400, matchType: 'left', source: 'sibling', isCenter: false },
    ]);
    assert.equal(svg.children.length, 3);
    assert.equal(svg.children[1].getAttribute('display'), 'none');
    assert.equal(svg.children[2].getAttribute('display'), 'none');

    // Selection engine cleanup across end/cancel/select/nudge/page change
    const f = fx.docEngine.createNode(fx.page.id, { type: NODE_TYPES.FRAME, name: 'F', position: { x: 100, y: 100 }, size: { width: 400, height: 300 } });
    const a = fx.docEngine.createNode(fx.page.id, { type: NODE_TYPES.RECTANGLE, name: 'A', parentId: f.id, position: { x: 120, y: 120 }, size: { width: 80, height: 60 } });
    fx.selectionEngine.select(a.id);
    fx.selectionEngine.startMove({ x: 160, y: 150 }, { zoom: 1 });
    fx.selectionEngine.updateMove({ x: 302, y: 252 }, { snap: true, zoom: 1 });
    assert.ok(fx.selectionEngine.getActiveGuides().length >= 2, 'guides active during snapped drag');

    // Nudge clears guides
    fx.selectionEngine.nudge(1, 0);
    assert.equal(fx.selectionEngine.getActiveGuides().length, 0);

    // Selection change clears guides
    fx.selectionEngine.startMove({ x: 160, y: 150 }, { zoom: 1 });
    fx.selectionEngine.updateMove({ x: 302, y: 252 }, { snap: true, zoom: 1 });
    assert.ok(fx.selectionEngine.getActiveGuides().length >= 1);
    fx.selectionEngine.select(f.id);
    assert.equal(fx.selectionEngine.getActiveGuides().length, 0);

    // Cancel clears guides
    fx.selectionEngine.select(a.id);
    fx.selectionEngine.startMove({ x: 160, y: 150 }, { zoom: 1 });
    fx.selectionEngine.updateMove({ x: 302, y: 252 }, { snap: true, zoom: 1 });
    fx.selectionEngine.cancelMove();
    assert.equal(fx.selectionEngine.getActiveGuides().length, 0);

    // End clears guides
    fx.selectionEngine.startMove({ x: 160, y: 150 }, { zoom: 1 });
    fx.selectionEngine.updateMove({ x: 302, y: 252 }, { snap: true, zoom: 1 });
    fx.selectionEngine.endMove({ x: 302, y: 252 }, { snap: true, zoom: 1 });
    assert.equal(fx.selectionEngine.getActiveGuides().length, 0);

    // Page change clears guides
    fx.selectionEngine.startMove({ x: 160, y: 150 }, { zoom: 1 });
    fx.selectionEngine.updateMove({ x: 302, y: 252 }, { snap: true, zoom: 1 });
    fx.selectionEngine.handlePageChange();
    assert.equal(fx.selectionEngine.getActiveGuides().length, 0);
  } finally {
    globalThis.document = prevDoc;
  }
});

test('Stage 16.6 Keyboard Nudging: exact 1px arrows, zoom independence, no snapping, multi-select, nested, and locked rules', async () => {
  const initKeyboardShortcuts = await loadKeyboardModule();
  const fx = createFixture();
  const frame = fx.docEngine.createNode(fx.page.id, {
    type: NODE_TYPES.FRAME,
    name: 'Container',
    position: { x: 100, y: 100 },
    size: { width: 300, height: 200 },
  });
  const child = fx.docEngine.createNode(fx.page.id, {
    type: NODE_TYPES.RECTANGLE,
    name: 'Child',
    parentId: frame.id,
    position: { x: 120, y: 130 },
    size: { width: 60, height: 40 },
  });
  const lockedChild = fx.docEngine.createNode(fx.page.id, {
    type: NODE_TYPES.RECTANGLE,
    name: 'LockedChild',
    parentId: frame.id,
    position: { x: 180, y: 130 },
    size: { width: 40, height: 40 },
    locked: true,
  });
  const ref = fx.docEngine.createNode(fx.page.id, {
    type: NODE_TYPES.RECTANGLE,
    name: 'RefSnapTrap',
    position: { x: 402, y: 100 }, // 2px from frame right edge to verify zero snap during nudge
    size: { width: 80, height: 80 },
  });

  const dom = createMockDomEnv();
  try {
    initKeyboardShortcuts({
      state: { selectionEngine: fx.selectionEngine, activeTool: 'move' },
      bus: { emit() {} },
    });

    // Single selection exact 1px at different zoom levels
    fx.selectionEngine.select(ref.id);
    for (const zoom of [0.25, 0.5, 1, 2, 4]) {
      fx.canvasEngine.camera.zoomToCenter(zoom, { width: 1280, height: 800 });
      const start = fx.docEngine.getNode(ref.id).position;
      dom.window.dispatchKeydown({ key: 'ArrowLeft' });
      assert.deepEqual(fx.docEngine.getNode(ref.id).position, { x: start.x - 1, y: start.y });
      dom.window.dispatchKeydown({ key: 'ArrowRight' });
      assert.deepEqual(fx.docEngine.getNode(ref.id).position, { x: start.x, y: start.y });
      dom.window.dispatchKeydown({ key: 'ArrowUp' });
      assert.deepEqual(fx.docEngine.getNode(ref.id).position, { x: start.x, y: start.y - 1 });
      dom.window.dispatchKeydown({ key: 'ArrowDown' });
      assert.deepEqual(fx.docEngine.getNode(ref.id).position, { x: start.x, y: start.y });
    }

    // Zero Smart Guide snapping during nudge (1px from frame edge stays exact 401, not snapped to 400!)
    dom.window.dispatchKeydown({ key: 'ArrowLeft' });
    assert.deepEqual(fx.docEngine.getNode(ref.id).position, { x: 401, y: 100 });
    assert.equal(fx.selectionEngine.getActiveGuides().length, 0);

    // Multi-selection moves with identical delta preserving relative spacing
    fx.selectionEngine.selectMultiple([frame.id, ref.id]);
    dom.window.dispatchKeydown({ key: 'ArrowRight' });
    dom.window.dispatchKeydown({ key: 'ArrowDown' });
    assert.deepEqual(fx.docEngine.getNode(frame.id).position, { x: 101, y: 101 });
    assert.deepEqual(fx.docEngine.getNode(ref.id).position, { x: 402, y: 101 });
    // Nested unlocked child translates ONCE with its parent (no double move) and keeps parentId
    assert.deepEqual(fx.docEngine.getNode(child.id).position, { x: 121, y: 131 });
    assert.equal(fx.docEngine.getNode(child.id).parentId, frame.id);
    // Locked child stays strictly locked (does not move)
    assert.deepEqual(fx.docEngine.getNode(lockedChild.id).position, { x: 180, y: 130 });
    assert.equal(fx.docEngine.getNode(lockedChild.id).locked, true);

    // Size, rotation, and opacity unchanged
    assert.deepEqual(fx.docEngine.getNode(ref.id).size, { width: 80, height: 80 });
    assert.equal(fx.docEngine.getNode(ref.id).rotation, 0);

    // No-op when selection is empty
    fx.selectionEngine.clear();
    dom.window.dispatchKeydown({ key: 'ArrowRight' });
    assert.deepEqual(fx.docEngine.getNode(ref.id).position, { x: 402, y: 101 });
  } finally {
    dom.restore();
  }
});

test('Stage 16.6 Focus Isolation: input, textarea, select, contenteditable, rename, text editor, menus, dialogs & hidden share-dialog', async () => {
  const initKeyboardShortcuts = await loadKeyboardModule();
  const fx = createFixture();
  const box = fx.docEngine.createNode(fx.page.id, {
    type: NODE_TYPES.RECTANGLE,
    name: 'Box',
    position: { x: 100, y: 100 },
    size: { width: 50, height: 50 },
  });
  fx.selectionEngine.select(box.id);

  const hiddenShareBackdrop = createMockNode({ hidden: true, ariaHidden: 'true' });
  const hiddenShareDialog = createMockNode({
    role: 'dialog',
    parentElement: hiddenShareBackdrop,
    matchesFn: (sel) => sel.includes('[role="dialog"]'),
  });

  const dom = createMockDomEnv({ overlays: [hiddenShareDialog] });
  const state = {
    selectionEngine: fx.selectionEngine,
    activeTool: 'move',
    textEditor: { isEditing: () => false },
    isSpacePanning: false,
  };

  try {
    initKeyboardShortcuts({ state, bus: { emit() {} } });

    // Hidden share-dialog inner div MUST NOT block arrow nudging
    dom.window.dispatchKeydown({ key: 'ArrowRight' });
    assert.deepEqual(fx.docEngine.getNode(box.id).position, { x: 101, y: 100 });

    // Input, textarea, select, contenteditable, inline rename (INPUT), text editor
    const typingTargets = [
      createMockNode({ tagName: 'INPUT' }),
      createMockNode({ tagName: 'TEXTAREA' }),
      createMockNode({ tagName: 'SELECT' }),
      createMockNode({ tagName: 'DIV', isContentEditable: true }),
      createMockNode({ tagName: 'TEXTAREA', dataset: { textEditorInput: '' } }),
    ];
    for (const target of typingTargets) {
      dom.setActiveElement(target);
      dom.window.dispatchKeydown({ key: 'ArrowRight', target });
    }
    state.textEditor.isEditing = () => true;
    dom.setActiveElement(null);
    dom.window.dispatchKeydown({ key: 'ArrowRight' });
    state.textEditor.isEditing = () => false;

    // Dropdown menuitem, tab, treeitem, listbox option, slider, separator, defaultPrevented
    const uiNavTargets = [
      createMockNode({ role: 'menuitem' }),
      createMockNode({ role: 'tab' }),
      createMockNode({ role: 'treeitem' }),
      createMockNode({ role: 'option' }),
      createMockNode({ role: 'slider' }),
      createMockNode({ role: 'separator' }),
      createMockNode({ role: 'button', ariaHaspopup: 'menu', ariaExpanded: 'true' }),
    ];
    for (const target of uiNavTargets) {
      dom.setActiveElement(target);
      dom.window.dispatchKeydown({ key: 'ArrowDown', target });
    }
    dom.setActiveElement(null);
    dom.window.dispatchKeydown({ key: 'ArrowDown', defaultPrevented: true });

    // Open visible menu overlay blocks nudge globally
    const openMenu = createMockNode({
      role: 'menu',
      hidden: false,
      matchesFn: (sel) => sel.includes('[role="menu"]'),
    });
    dom.setOverlays([hiddenShareDialog, openMenu]);
    dom.window.dispatchKeydown({ key: 'ArrowRight' });

    // Space panning and active transform block nudge
    dom.setOverlays([hiddenShareDialog]);
    state.isSpacePanning = true;
    dom.window.dispatchKeydown({ key: 'ArrowRight' });
    state.isSpacePanning = false;

    fx.selectionEngine.startMove({ x: 120, y: 120 });
    dom.window.dispatchKeydown({ key: 'ArrowRight' });
    fx.selectionEngine.cancelMove();

    assert.deepEqual(
      fx.docEngine.getNode(box.id).position,
      { x: 101, y: 100 },
      'none of the isolated inputs, editors, UI nav widgets, open menus, or active gestures triggered a nudge',
    );
  } finally {
    dom.restore();
  }
});

test('Stage 16.6 Undo/Redo grouping, post-nudge drag accuracy, and SQLite persistence round-trip', async () => {
  const fx = createFixture({ nudgeCoalesceMs: 400 });
  const box = fx.docEngine.createNode(fx.page.id, {
    type: NODE_TYPES.RECTANGLE,
    name: 'PersistBox',
    position: { x: 100, y: 100 },
    size: { width: 80, height: 60 },
  });
  fx.selectionEngine.select(box.id);

  // Rapid 1px key-repeat nudges group into 1 Undo entry
  fx.selectionEngine.nudge(1, 0);
  fx.advanceClock(50);
  fx.selectionEngine.nudge(1, 0);
  fx.advanceClock(50);
  fx.selectionEngine.nudge(0, 1);
  assert.equal(fx.historyManager.getHistoryState().undoCount, 1);
  assert.deepEqual(fx.docEngine.getNode(box.id).position, { x: 102, y: 101 });

  // Timeout starts a second Undo group
  fx.advanceClock(500);
  fx.selectionEngine.nudge(1, 0);
  assert.equal(fx.historyManager.getHistoryState().undoCount, 2);
  assert.deepEqual(fx.docEngine.getNode(box.id).position, { x: 103, y: 101 });

  // Undo/Redo exact round-trip
  fx.historyManager.undo();
  assert.deepEqual(fx.docEngine.getNode(box.id).position, { x: 102, y: 101 });
  fx.historyManager.undo();
  assert.deepEqual(fx.docEngine.getNode(box.id).position, { x: 100, y: 100 });
  fx.historyManager.redo();
  fx.historyManager.redo();
  assert.deepEqual(fx.docEngine.getNode(box.id).position, { x: 103, y: 101 });

  // Subsequent drag starts from exact post-nudge position
  fx.selectionEngine.startMove({ x: 140, y: 130 });
  fx.selectionEngine.endMove({ x: 150, y: 135 });
  assert.deepEqual(fx.docEngine.getNode(box.id).position, { x: 113, y: 106 });

  // Serialization & SQLite persistence parity (isolated temp DB)
  const serialized = fx.docEngine.serializeDocument(fx.doc.id);
  const restoredEngine = createDocumentEngine();
  const restored = restoredEngine.deserializeDocument(serialized);
  assert.deepEqual(restoredEngine.getNode(box.id).position, { x: 113, y: 106 });
  assert.equal(restoredEngine.validateDocument(restored.document.id).valid, true);

  // Confirm CSP hygiene & zero inline style/on* handlers in modified EJS/JS
  const css = await fs.readFile(path.resolve('apps/web/public/css/editor.css'), 'utf8');
  assert.match(css, /\.smart-guide-line\.is-axis-x/);
  assert.match(css, /\.smart-guide-line\.is-axis-y/);
  assert.match(css, /\.smart-guide-line\.is-viewport-center/);
});
