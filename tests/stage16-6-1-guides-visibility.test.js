import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createDocumentEngine, NODE_TYPES } from '../packages/document-engine/src/index.js';
import { createCanvasEngine } from '../packages/canvas-engine/src/index.js';
import {
  collectAlignmentCandidates,
  createHistoryManager,
  createSelectionEngine,
} from '../packages/editor-core/src/index.js';
import { createSmartGuidesOverlay } from '../apps/web/public/js/editor/smartGuidesOverlay.js';

const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/**
 * Strict W3C SVGElement mock:
 * - Starts with HTML `hidden=""` attribute when `initialHidden: true` (matching `canvas-viewport.ejs:47`).
 * - Setting `el.hidden = false` creates/updates ONLY an expando JS property and does NOT remove
 *   the `hidden` attribute (matching real browsers where `SVGElement.hidden` is not reflected).
 * - `isVisiblyHidden()` checks `hasAttribute('hidden')`, matching `reset.css` `[hidden] { display: none !important; }`.
 */
function createStrictSvgElement(tag = 'svg', { initialHidden = false } = {}) {
  const attrs = new Map();
  if (initialHidden) {
    attrs.set('hidden', '');
    attrs.set('aria-hidden', 'true');
  }
  const children = [];
  const el = {
    tagName: tag.toLowerCase(),
    children,
    // Intentionally NOT a getter/setter wired to `attrs`!
    hidden: initialHidden ? true : false,
    hasAttribute(name) {
      return attrs.has(String(name));
    },
    getAttribute(name) {
      const k = String(name);
      return attrs.has(k) ? attrs.get(k) : null;
    },
    setAttribute(name, value) {
      attrs.set(String(name), String(value));
    },
    removeAttribute(name) {
      attrs.delete(String(name));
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
    isVisiblyHidden() {
      return attrs.has('hidden');
    },
    getVisibleLines() {
      if (attrs.has('hidden')) return [];
      return children.filter((c) => c.tagName === 'line' && c.getAttribute('display') !== 'none');
    },
  };
  return el;
}

function createStrictSvgDocumentEnv() {
  const prevDoc = globalThis.document;
  let createdLines = 0;
  globalThis.document = {
    createElementNS(_ns, tag) {
      if (tag === 'line') createdLines += 1;
      return createStrictSvgElement(tag, { initialHidden: false });
    },
    createDocumentFragment() {
      const items = [];
      return {
        __isFragment: true,
        children: items,
        appendChild(node) {
          items.push(node);
        },
      };
    },
  };
  return {
    getCreatedLineCount: () => createdLines,
    restore() {
      globalThis.document = prevDoc;
    },
  };
}

function createPipelineFixture({ vpWidth = 1280, vpHeight = 800 } = {}) {
  let now = 1000;
  const docEngine = createDocumentEngine();
  const doc = docEngine.createDocument({ name: 'Stage 16.6.1 Test' });
  const page = docEngine.createPage(doc.id, { name: 'Page 1' });

  let selectionEngine = null;
  const historyManager = createHistoryManager({
    nudgeCoalesceMs: 400,
    clock: () => now,
    getSelection: () => (selectionEngine ? selectionEngine.getSelectedNodeIds() : []),
    restoreSelection: (ids) => {
      if (selectionEngine && Array.isArray(ids)) selectionEngine.replace(ids);
    },
  });

  selectionEngine = createSelectionEngine({
    documentEngine: docEngine,
    documentId: doc.id,
    historyManager,
  });

  const canvasEngine = createCanvasEngine({
    canvas: {
      width: Math.round(vpWidth),
      height: Math.round(vpHeight),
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
  canvasEngine.setViewportSize(vpWidth, vpHeight, 1);
  selectionEngine.setCanvasEngine(canvasEngine);

  const svgEl = createStrictSvgElement('svg', { initialHidden: true });
  const smartGuidesOverlay = createSmartGuidesOverlay({ svgEl, canvasEngine });

  const renderLog = [];

  // Mirror viewport.js `getSnapViewportOptions` exactly.
  function getSnapViewportOptions({ altKey = false } = {}) {
    const cam = canvasEngine.getCamera();
    const vp = canvasEngine.getViewport();
    const safeZoom = Math.max(0.05, Number(cam.zoom) || 1);
    const viewportDocRect = vp && vp.width > 0 && vp.height > 0
      ? {
          x: cam.x,
          y: cam.y,
          width: vp.width / safeZoom,
          height: vp.height / safeZoom,
        }
      : null;
    return {
      zoom: safeZoom,
      viewportDocRect,
      snap: !altKey,
    };
  }

  // Mirror viewport.js `unsubscribeSelection` exactly.
  const unsubscribeSelection = selectionEngine.onChange((payload) => {
    const guides = payload.guides ?? selectionEngine.getActiveGuides?.() ?? [];
    if (guides.length > 0 && (payload.reason === 'move:update' || payload.reason === 'resize:update')) {
      smartGuidesOverlay.sync(guides);
    } else {
      smartGuidesOverlay.clear();
    }
    renderLog.push({
      reason: payload.reason,
      activeGuideCount: guides.length,
      svgHiddenAttr: svgEl.hasAttribute('hidden'),
      visibleLineCount: svgEl.getVisibleLines().length,
      viewBox: svgEl.getAttribute('viewBox'),
    });
  });

  // Mirror viewport.js `syncAllOverlays` smart guides branch on camera change.
  const unsubscribeCamera = canvasEngine.camera.onChange(() => {
    const activeGuides = selectionEngine.getActiveGuides?.() || [];
    if (activeGuides.length > 0 && selectionEngine.isTransforming?.()) {
      smartGuidesOverlay.sync(activeGuides);
    } else {
      smartGuidesOverlay.clear();
    }
  });

  return {
    docEngine,
    doc,
    page,
    selectionEngine,
    historyManager,
    canvasEngine,
    svgEl,
    smartGuidesOverlay,
    renderLog,
    getSnapViewportOptions,
    advanceClock(ms) {
      now += ms;
    },
    cleanup() {
      unsubscribeSelection();
      unsubscribeCamera();
    },
  };
}

test('Stage 16.6.1 (1): Strict SVGElement hidden attribute contract — guides truly become visible during drag and hide on release/cancel/clear/page-change', () => {
  const dom = createStrictSvgDocumentEnv();
  const fx = createPipelineFixture({ vpWidth: 1280.6, vpHeight: 800.4 });
  try {
    assert.equal(fx.svgEl.hasAttribute('hidden'), true, 'initial HTML SVG starts hidden');
    assert.equal(fx.svgEl.getAttribute('preserveAspectRatio'), 'none');
    assert.equal(fx.svgEl.getAttribute('aria-hidden'), 'true');

    const parent = fx.docEngine.createNode(fx.page.id, {
      type: NODE_TYPES.FRAME,
      name: 'Parent Frame',
      position: { x: 100, y: 100 },
      size: { width: 600, height: 400 },
    });
    const child = fx.docEngine.createNode(fx.page.id, {
      type: NODE_TYPES.RECTANGLE,
      name: 'Child Box',
      parentId: parent.id,
      position: { x: 120, y: 120 },
      size: { width: 100, height: 80 },
    });

    // Parent center is (400, 300); moving child center to (400, 300) puts child at (350, 260)
    fx.selectionEngine.select(child.id);
    const snapOpts = fx.getSnapViewportOptions();
    fx.selectionEngine.startMove({ x: 170, y: 160 }, snapOpts);

    // Move close to horizontal center (X=398, within 6px threshold) -> vertical guide at X=400
    fx.selectionEngine.updateMove({ x: 398, y: 160 }, fx.getSnapViewportOptions());
    assert.equal(fx.svgEl.isVisiblyHidden(), false, 'SVG hidden attribute must be REMOVED when guide is active');
    assert.equal(fx.svgEl.hasAttribute('hidden'), false);
    assert.equal(fx.svgEl.getAttribute('viewBox'), '0 0 1280.6 800.4', 'fractional viewBox preserved without rounding drift');
    const visX = fx.svgEl.getVisibleLines();
    assert.equal(visX.length, 1);
    assert.equal(visX[0].getAttribute('data-guide-axis'), 'x');
    assert.equal(visX[0].getAttribute('data-guide-center'), 'true');
    assert.equal(visX[0].getAttribute('class'), 'smart-guide-line is-axis-x is-center');
    assert.equal(visX[0].getAttribute('x1'), '400.5');

    // Move to exact center of parent (X=402, Y=298) -> both X and Y center guides visible
    fx.selectionEngine.updateMove({ x: 402, y: 298 }, fx.getSnapViewportOptions());
    const visXY = fx.svgEl.getVisibleLines();
    assert.equal(visXY.length, 2);
    assert.ok(visXY.some((l) => l.getAttribute('class') === 'smart-guide-line is-axis-x is-center'));
    assert.ok(visXY.some((l) => l.getAttribute('class') === 'smart-guide-line is-axis-y is-center'));

    // Move away from any alignment -> guides disappear AND hidden attribute returns
    fx.selectionEngine.updateMove({ x: 245, y: 195 }, fx.getSnapViewportOptions());
    assert.equal(fx.svgEl.isVisiblyHidden(), true, 'SVG hidden attribute restored when no guide matches');
    assert.equal(fx.svgEl.getVisibleLines().length, 0);

    // Move back to center, then hold Alt -> snapping & guides disabled
    fx.selectionEngine.updateMove({ x: 400, y: 300 }, fx.getSnapViewportOptions({ altKey: true }));
    assert.equal(fx.svgEl.isVisiblyHidden(), true, 'Alt disables snapping and keeps SVG hidden');
    assert.equal(fx.svgEl.getVisibleLines().length, 0);

    // Release Alt -> guides immediately reappear without allocating new <line> elements
    const createdBefore = dom.getCreatedLineCount();
    fx.selectionEngine.updateMove({ x: 400, y: 300 }, fx.getSnapViewportOptions({ altKey: false }));
    assert.equal(fx.svgEl.isVisiblyHidden(), false);
    assert.equal(fx.svgEl.getVisibleLines().length, 2);
    assert.equal(dom.getCreatedLineCount(), createdBefore, 'SVG line pool reused across frames');

    // Pointer release -> endMove hides SVG and clears guides
    fx.selectionEngine.endMove({ x: 400, y: 300 }, fx.getSnapViewportOptions());
    assert.equal(fx.svgEl.isVisiblyHidden(), true);
    assert.equal(fx.svgEl.getVisibleLines().length, 0);
    assert.equal(fx.selectionEngine.getActiveGuides().length, 0);

    // Escape / Cancel -> cancelTransform hides SVG and restores position
    fx.selectionEngine.startMove({ x: 400, y: 300 }, fx.getSnapViewportOptions());
    fx.selectionEngine.updateMove({ x: 400, y: 300 }, fx.getSnapViewportOptions());
    assert.equal(fx.svgEl.isVisiblyHidden(), false);
    fx.selectionEngine.cancelTransform();
    assert.equal(fx.svgEl.isVisiblyHidden(), true);
    assert.equal(fx.selectionEngine.getActiveGuides().length, 0);

    // Selection change clears guides & hides SVG
    fx.selectionEngine.startMove({ x: 400, y: 300 }, fx.getSnapViewportOptions());
    fx.selectionEngine.updateMove({ x: 400, y: 300 }, fx.getSnapViewportOptions());
    assert.equal(fx.svgEl.isVisiblyHidden(), false);
    fx.selectionEngine.select(parent.id);
    assert.equal(fx.svgEl.isVisiblyHidden(), true);
    assert.equal(fx.selectionEngine.getActiveGuides().length, 0);

    // Page change clears guides & hides SVG
    fx.selectionEngine.select(child.id);
    fx.selectionEngine.startMove({ x: 400, y: 300 }, fx.getSnapViewportOptions());
    fx.selectionEngine.updateMove({ x: 400, y: 300 }, fx.getSnapViewportOptions());
    assert.equal(fx.svgEl.isVisiblyHidden(), false);
    fx.selectionEngine.handlePageChange();
    assert.equal(fx.svgEl.isVisiblyHidden(), true);
    assert.equal(fx.selectionEngine.getActiveGuides().length, 0);
  } finally {
    fx.cleanup();
    dom.restore();
  }
});

test('Stage 16.6.1 (2): Sibling centers, all 4 edges, root Frame viewport center, dedupe & deeply nested siblings (depth >= 3)', () => {
  const dom = createStrictSvgDocumentEnv();
  const fx = createPipelineFixture({ vpWidth: 1000, vpHeight: 800 });
  try {
    // Root frames: refA at (100,100)-(300,300) [center 200,200]; mover at (600,100)-(700,200)
    const refA = fx.docEngine.createNode(fx.page.id, {
      type: NODE_TYPES.FRAME,
      name: 'Ref A',
      position: { x: 100, y: 100 },
      size: { width: 200, height: 200 },
    });
    const refB = fx.docEngine.createNode(fx.page.id, {
      type: NODE_TYPES.FRAME,
      name: 'Ref B',
      position: { x: 100, y: 400 },
      size: { width: 200, height: 100 },
    });
    const mover = fx.docEngine.createNode(fx.page.id, {
      type: NODE_TYPES.FRAME,
      name: 'Mover',
      position: { x: 600, y: 100 },
      size: { width: 100, height: 100 },
    });

    // Two overlapping refs share X=100, X=200, X=300 -> must collapse to ONE vertical line
    fx.selectionEngine.select(mover.id);
    fx.selectionEngine.startMove({ x: 650, y: 150 }, fx.getSnapViewportOptions());
    // Align mover center X to 200 (refA & refB centerX) and center Y to 200 (refA centerY)
    const resCenter = fx.selectionEngine.updateMove({ x: 201, y: 199 }, fx.getSnapViewportOptions());
    assert.equal(resCenter.snappedX, true);
    assert.equal(resCenter.snappedY, true);
    const linesCenter = fx.svgEl.getVisibleLines();
    assert.equal(linesCenter.filter((l) => l.getAttribute('data-guide-axis') === 'x').length, 1, 'duplicate X center refs collapsed to 1 line');
    assert.equal(linesCenter.filter((l) => l.getAttribute('data-guide-axis') === 'y').length, 1);

    // Align left edge X=100, top edge Y=100
    fx.selectionEngine.updateMove({ x: 151, y: 149 }, fx.getSnapViewportOptions());
    const edgeLines = fx.svgEl.getVisibleLines();
    assert.ok(edgeLines.some((l) => l.getAttribute('data-guide-axis') === 'x' && l.getAttribute('x1') === '100.5'));
    assert.ok(edgeLines.some((l) => l.getAttribute('data-guide-axis') === 'y' && l.getAttribute('y1') === '100.5'));

    // Align right edge X=300, bottom edge Y=300
    fx.selectionEngine.updateMove({ x: 249, y: 251 }, fx.getSnapViewportOptions());
    const edgeRB = fx.svgEl.getVisibleLines();
    assert.ok(edgeRB.some((l) => l.getAttribute('data-guide-axis') === 'x' && l.getAttribute('x1') === '300.5'));
    assert.ok(edgeRB.some((l) => l.getAttribute('data-guide-axis') === 'y' && l.getAttribute('y1') === '300.5'));

    // Root frame to viewport center (500, 400). refB top=400 merges into Y=400 viewport center guide,
    // and mover bottom=450 aligns with refB center=450 (so verify exact viewport-center X & Y lines).
    const vpRes = fx.selectionEngine.updateMove({ x: 501, y: 399 }, fx.getSnapViewportOptions());
    assert.equal(vpRes.centeredInViewportX, true);
    assert.equal(vpRes.centeredInViewportY, true);
    const vpLines = fx.svgEl.getVisibleLines();
    const vpLineX = vpLines.find((l) => l.getAttribute('data-guide-axis') === 'x' && l.getAttribute('x1') === '500.5');
    const vpLineY = vpLines.find((l) => l.getAttribute('data-guide-axis') === 'y' && l.getAttribute('y1') === '400.5');
    assert.ok(vpLineX && vpLineX.getAttribute('class').includes('is-viewport-center'), 'viewport center X line visible and purple dashed');
    assert.ok(vpLineY && vpLineY.getAttribute('class').includes('is-viewport-center'), 'viewport center Y line visible and purple dashed');
    assert.equal(vpLines.filter((l) => l.getAttribute('data-guide-axis') === 'x').length, 1);
    assert.equal(vpLines.filter((l) => l.getAttribute('y1') === '400.5').length, 1, 'overlapping refB top=400 and viewport center Y=400 merged into 1 line');
    fx.selectionEngine.endMove(null, fx.getSnapViewportOptions());

    // Deeply nested (depth 3): GrandParent -> MidParent -> InnerFrame -> { deepA, deepB }
    const gp = fx.docEngine.createNode(fx.page.id, {
      type: NODE_TYPES.FRAME,
      name: 'GrandParent',
      position: { x: 0, y: 0 },
      size: { width: 900, height: 700 },
    });
    const mid = fx.docEngine.createNode(fx.page.id, {
      type: NODE_TYPES.FRAME,
      name: 'MidParent',
      parentId: gp.id,
      position: { x: 40, y: 40 },
      size: { width: 800, height: 600 },
    });
    const inner = fx.docEngine.createNode(fx.page.id, {
      type: NODE_TYPES.FRAME,
      name: 'InnerFrame',
      parentId: mid.id,
      position: { x: 80, y: 80 },
      size: { width: 600, height: 500 },
    });
    const deepA = fx.docEngine.createNode(fx.page.id, {
      type: NODE_TYPES.RECTANGLE,
      name: 'Deep A',
      parentId: inner.id,
      position: { x: 100, y: 120 },
      size: { width: 100, height: 80 },
    });
    const deepB = fx.docEngine.createNode(fx.page.id, {
      type: NODE_TYPES.RECTANGLE,
      name: 'Deep B',
      parentId: inner.id,
      position: { x: 400, y: 360 },
      size: { width: 100, height: 80 },
    });

    const deepCandidates = collectAlignmentCandidates(fx.docEngine, fx.page.id, [deepA.id], {
      viewportDocRect: fx.getSnapViewportOptions().viewportDocRect,
      zoom: 1,
    });
    assert.ok(deepCandidates.some((c) => c.id === inner.id && c.source === 'parent'), 'deep parent included');
    assert.ok(deepCandidates.some((c) => c.id === deepB.id && c.source === 'sibling'), 'depth-3 sibling deepB included');
    assert.ok(!deepCandidates.some((c) => c.id === refA.id), 'unrelated root frame excluded');
    assert.ok(!deepCandidates.some((c) => c.id === refB.id), 'unrelated root frame excluded');
  } finally {
    fx.cleanup();
    dom.restore();
  }
});

test('Stage 16.6.1 (3): Zoom 25%–400% & pan keep SVG lines aligned to screen pixels and re-sync on camera change', () => {
  const dom = createStrictSvgDocumentEnv();
  const fx = createPipelineFixture({ vpWidth: 1200, vpHeight: 800 });
  try {
    const parent = fx.docEngine.createNode(fx.page.id, {
      type: NODE_TYPES.FRAME,
      name: 'Frame',
      position: { x: 100, y: 100 },
      size: { width: 400, height: 400 },
    });
    const child = fx.docEngine.createNode(fx.page.id, {
      type: NODE_TYPES.RECTANGLE,
      name: 'Child',
      parentId: parent.id,
      position: { x: 120, y: 120 },
      size: { width: 80, height: 80 },
    });

    const zooms = [0.25, 0.5, 1, 2, 4];
    for (const zoom of zooms) {
      fx.docEngine.updateNode(child.id, { position: { x: 120, y: 120 } });
      fx.canvasEngine.camera.setState({ x: -120, y: -60, zoom });
      fx.selectionEngine.select(child.id);
      fx.selectionEngine.startMove({ x: 160, y: 160 }, fx.getSnapViewportOptions());
      // Move center near parent center (300, 300) within 2 screen pixels
      const offsetDoc = 2 / zoom;
      fx.selectionEngine.updateMove({ x: 300 + offsetDoc, y: 300 - offsetDoc }, fx.getSnapViewportOptions());
      assert.equal(fx.svgEl.isVisiblyHidden(), false, `SVG visible at zoom ${zoom}`);
      const expectedScreenX = Math.round((300 - (-120)) * zoom) + 0.5;
      const expectedScreenY = Math.round((300 - (-60)) * zoom) + 0.5;
      const lineX = fx.svgEl.getVisibleLines().find((l) => l.getAttribute('data-guide-axis') === 'x');
      const lineY = fx.svgEl.getVisibleLines().find((l) => l.getAttribute('data-guide-axis') === 'y');
      assert.equal(lineX.getAttribute('x1'), String(expectedScreenX), `X screen align at zoom ${zoom}`);
      assert.equal(lineY.getAttribute('y1'), String(expectedScreenY), `Y screen align at zoom ${zoom}`);

      // Pan camera mid-gesture -> camera listener re-syncs SVG line coordinates
      fx.canvasEngine.camera.setState({ x: 50, y: 20, zoom });
      const pannedScreenX = Math.round((300 - 50) * zoom) + 0.5;
      assert.equal(lineX.getAttribute('x1'), String(pannedScreenX), `X updates after pan at zoom ${zoom}`);

      fx.selectionEngine.endMove(null, fx.getSnapViewportOptions());
      assert.equal(fx.svgEl.isVisiblyHidden(), true);
    }
  } finally {
    fx.cleanup();
    dom.restore();
  }
});

test('Stage 16.6.1 (4): Multi-selection, keyboard nudge 1px / 10px, Undo/Redo, and real source DOM/CSS/cache contract', async () => {
  const dom = createStrictSvgDocumentEnv();
  const fx = createPipelineFixture({ vpWidth: 1200, vpHeight: 800 });
  try {
    const parent = fx.docEngine.createNode(fx.page.id, {
      type: NODE_TYPES.FRAME,
      name: 'Container',
      position: { x: 100, y: 100 },
      size: { width: 600, height: 400 },
    });
    const a = fx.docEngine.createNode(fx.page.id, {
      type: NODE_TYPES.RECTANGLE,
      name: 'A',
      parentId: parent.id,
      position: { x: 120, y: 150 },
      size: { width: 80, height: 80 },
    });
    const b = fx.docEngine.createNode(fx.page.id, {
      type: NODE_TYPES.RECTANGLE,
      name: 'B',
      parentId: parent.id,
      position: { x: 220, y: 150 },
      size: { width: 80, height: 80 },
    });

    // Multi-selection combined bounds: width 180 (120..300), center X = 210, parent center X = 400
    fx.selectionEngine.selectMultiple([a.id, b.id]);
    fx.selectionEngine.startMove({ x: 210, y: 190 }, fx.getSnapViewportOptions());
    fx.selectionEngine.updateMove({ x: 398, y: 299 }, fx.getSnapViewportOptions());
    assert.equal(fx.svgEl.isVisiblyHidden(), false);
    assert.equal(fx.svgEl.getVisibleLines().length, 2);
    fx.selectionEngine.endMove(null, fx.getSnapViewportOptions());
    assert.equal(fx.svgEl.isVisiblyHidden(), true);

    // Undo/Redo restores exact pre-drag positions cleanly
    assert.ok(fx.historyManager.undo());
    assert.equal(fx.docEngine.getNode(a.id).position.x, 120);
    assert.equal(fx.docEngine.getNode(b.id).position.x, 220);
    assert.ok(fx.historyManager.redo());
    assert.equal(fx.docEngine.getNode(a.id).position.x, 310);

    // Keyboard nudge 1px & 10px: exact delta, zero snap, guides stay hidden
    const axBefore = fx.docEngine.getNode(a.id).position.x;
    fx.selectionEngine.nudge(1, 0);
    assert.equal(fx.docEngine.getNode(a.id).position.x, axBefore + 1);
    assert.equal(fx.svgEl.isVisiblyHidden(), true);
    fx.advanceClock(500);
    fx.selectionEngine.nudge(10, 0);
    assert.equal(fx.docEngine.getNode(a.id).position.x, axBefore + 11);
    assert.equal(fx.svgEl.isVisiblyHidden(), true);

    // Static contract audit across EJS, CSS, JS cache-busting chain
    const [ejs, css, resetCss, viewportJs, appJs, indexEjs, overlayJs] = await Promise.all([
      fs.readFile(path.join(ROOT_DIR, 'apps/web/views/partials/canvas-viewport.ejs'), 'utf8'),
      fs.readFile(path.join(ROOT_DIR, 'apps/web/public/css/editor.css'), 'utf8'),
      fs.readFile(path.join(ROOT_DIR, 'apps/web/public/css/reset.css'), 'utf8'),
      fs.readFile(path.join(ROOT_DIR, 'apps/web/public/js/editor/viewport.js'), 'utf8'),
      fs.readFile(path.join(ROOT_DIR, 'apps/web/public/js/core/app.js'), 'utf8'),
      fs.readFile(path.join(ROOT_DIR, 'apps/web/views/pages/index.ejs'), 'utf8'),
      fs.readFile(path.join(ROOT_DIR, 'apps/web/public/js/editor/smartGuidesOverlay.js'), 'utf8'),
    ]);

    assert.match(ejs, /data-smart-guides-overlay[^>]*preserveAspectRatio="none"/);
    assert.match(resetCss, /\[hidden\]\s*\{[\s\S]*display:\s*none\s*!important;/);
    assert.match(css, /\.canvas-smart-guides-overlay\s*\{[\s\S]*pointer-events:\s*none;[\s\S]*z-index:\s*calc\(var\(--hf-fig-z-selection\)\s*\+\s*1\);/);
    assert.match(css, /\.smart-guide-line\.is-axis-x\s*\{[\s\S]*#ff3e7f;/);
    assert.match(css, /\.smart-guide-line\.is-axis-y\s*\{[\s\S]*#ff7849;/);
    assert.match(css, /\.smart-guide-line\.is-center\s*\{[\s\S]*stroke-width:\s*1\.5;/);
    assert.match(css, /\.smart-guide-line\.is-viewport-center\s*\{[\s\S]*#c084fc;[\s\S]*stroke-dasharray:\s*4 3;/);
    assert.match(overlayJs, /removeAttribute\(['"]hidden['"]\)/);
    assert.match(overlayJs, /setAttribute\(['"]hidden['"],\s*['"]['"]\)/);
    assert.match(indexEjs, /app\.js\?rev=\d+(?:\.\d+)+/);
    assert.match(appJs, /viewport\.js\?rev=\d+(?:\.\d+)+/);
    assert.match(viewportJs, /smartGuidesOverlay\.js\?rev=16\.6\.1/);
    assert.match(viewportJs, /selectionOverlay\.js\?rev=16\.6\.1/);
    assert.match(viewportJs, /smartGuidesOverlay\.sync\(activeGuides\)/);
    assert.match(viewportJs, /selectionEngine\.updateMove\(currentDoc,\s*getSnapViewportOptions\(event\)\)/);
    assert.match(viewportJs, /snap:\s*!event\?\.altKey/);
  } finally {
    fx.cleanup();
    dom.restore();
  }
});
