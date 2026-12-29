import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { registerHooks } from 'node:module';
import { pathToFileURL } from 'node:url';

const REPO_ROOT = path.resolve('.');
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith('/packages/')) {
      return {
        url: pathToFileURL(path.resolve(REPO_ROOT, specifier.slice(1))).href,
        shortCircuit: true,
      };
    }
    return nextResolve(specifier, context);
  },
});

const { NODE_TYPES, createDocumentEngine } = await import('../packages/document-engine/src/index.js');
const { createCanvasEngine, hitTestPage, renderPageTree } = await import('../packages/canvas-engine/src/index.js');
const {
  createHistoryManager,
  createSelectionEngine,
  buildSelectionLayerLabel,
  collectAlignmentCandidates,
  computeSelectionOverlayLayout,
  computeSmartGuides,
  formatOverlayDimension,
  rectsOverlap,
  resolveCommonParentId,
} = await import('../packages/editor-core/src/index.js');
const { createSelectionOverlay } = await import('../apps/web/public/js/editor/selectionOverlay.js');
const { createSmartGuidesOverlay } = await import('../apps/web/public/js/editor/smartGuidesOverlay.js');

function createMockElement(tag = 'div') {
  const attrs = new Map();
  const classes = new Set();
  const styleWrites = [];
  const attrWrites = [];
  const children = [];

  const styleProxy = new Proxy({}, {
    get(target, prop) {
      return target[prop] ?? '';
    },
    set(target, prop, value) {
      styleWrites.push([prop, value]);
      target[prop] = value;
      return true;
    },
  });

  const el = {
    tagName: tag.toUpperCase(),
    hidden: false,
    textContent: '',
    offsetWidth: 0,
    offsetHeight: 0,
    dataset: {},
    style: styleProxy,
    children,
    className: '',
    classList: {
      add: (c) => classes.add(c),
      remove: (c) => classes.delete(c),
      toggle: (c, force) => {
        const shouldHave = force === undefined ? !classes.has(c) : Boolean(force);
        if (shouldHave) classes.add(c);
        else classes.delete(c);
        return shouldHave;
      },
      contains: (c) => classes.has(c),
    },
    setAttribute(name, value) {
      attrWrites.push([name, String(value)]);
      attrs.set(name, String(value));
    },
    getAttribute(name) {
      return attrs.has(name) ? attrs.get(name) : null;
    },
    removeAttribute(name) {
      attrs.delete(name);
    },
    appendChild(child) {
      children.push(child);
      return child;
    },
    replaceChildren(...next) {
      children.length = 0;
      children.push(...next);
    },
    querySelector() { return null; },
    querySelectorAll() { return []; },
    _styleWrites: styleWrites,
    _attrWrites: attrWrites,
  };
  return el;
}

function createFixture() {
  const docEngine = createDocumentEngine();
  const doc = docEngine.createDocument({ name: 'Stage 16.5 Doc' });
  const page = docEngine.createPage(doc.id, { name: 'Page 1' });
  docEngine.setActivePage(doc.id, page.id);

  const canvasEngine = createCanvasEngine({
    ctx: null,
    canvas: { width: 1280, height: 800 },
    documentEngine: docEngine,
    documentId: doc.id,
    autoStart: false,
  });
  canvasEngine.setViewportSize(1280, 800, 1);
  canvasEngine.setCamera({ x: 0, y: 0, zoom: 1 });

  const historyManager = createHistoryManager({ maxEntries: 100 });
  const selectionEngine = createSelectionEngine({
    documentEngine: docEngine,
    documentId: doc.id,
    canvasEngine,
    historyManager,
  });

  return { docEngine, doc, page, canvasEngine, historyManager, selectionEngine };
}

test('Stage 16.5 Fix 1: overlayLayout keeps labels horizontal, outside object bounds, clear of rotate handle, and viewport-clamped', () => {
  const vp = { width: 1280, height: 800 };

  // 1. Standard centered object: label above-left, badge below-center, zero overlap with object or rotate handle
  const box = { left: 300, top: 200, right: 558, bottom: 458, width: 258, height: 258 };
  const rotateHandle = { left: 419, top: 162, right: 439, bottom: 182 };
  const standard = computeSelectionOverlayLayout({
    screenAabb: box,
    viewport: vp,
    rotateHandleRect: rotateHandle,
    labelSize: { width: 90, height: 19 },
    badgeSize: { width: 68, height: 19 },
  });
  assert.equal(standard.overlaps, false);
  assert.equal(standard.label.dockedInside, false);
  assert.equal(standard.badge.dockedInside, false);
  assert.equal(standard.label.placement, 'above-left');
  assert.equal(standard.badge.placement, 'below');
  assert.equal(rectsOverlap(standard.label, box), false, 'label must not overlap object');
  assert.equal(rectsOverlap(standard.badge, box), false, 'badge must not overlap object');
  assert.equal(rectsOverlap(standard.label, rotateHandle), false, 'label must not overlap rotate handle');

  // 2. Object hugging top ruler: label uses fallback outside content
  const nearTop = { left: 300, top: 24, right: 540, bottom: 264, width: 240, height: 240 };
  const topLayout = computeSelectionOverlayLayout({
    screenAabb: nearTop,
    viewport: vp,
    rotateHandleRect: { left: 410, top: -4, right: 430, bottom: 16 },
    labelSize: { width: 96, height: 19 },
    badgeSize: { width: 68, height: 19 },
  });
  assert.equal(topLayout.overlaps, false);
  assert.equal(topLayout.label.dockedInside, false);
  assert.ok(topLayout.label.top >= 24, 'label must stay below ruler inset');
  assert.equal(rectsOverlap(topLayout.label, nearTop), false);
  assert.equal(rectsOverlap(topLayout.badge, nearTop), false);

  // 3. Object hugging bottom toolbar inset: badge switches to side/above outside content
  const nearBottom = { left: 300, top: 520, right: 540, bottom: 734, width: 240, height: 214 };
  const bottomLayout = computeSelectionOverlayLayout({
    screenAabb: nearBottom,
    viewport: vp,
    labelSize: { width: 88, height: 19 },
    badgeSize: { width: 72, height: 19 },
  });
  assert.equal(bottomLayout.overlaps, false);
  assert.equal(bottomLayout.badge.dockedInside, false);
  assert.notEqual(bottomLayout.badge.placement, 'below');
  assert.equal(rectsOverlap(bottomLayout.badge, nearBottom), false);

  // 4. Narrow box where above-left label collides with rotate handle
  const narrow = { left: 400, top: 200, right: 440, bottom: 260, width: 40, height: 60 };
  const narrowRotate = { left: 410, top: 162, right: 430, bottom: 182 };
  const narrowLayout = computeSelectionOverlayLayout({
    screenAabb: narrow,
    viewport: vp,
    rotateHandleRect: narrowRotate,
    labelSize: { width: 96, height: 19 },
    badgeSize: { width: 60, height: 19 },
  });
  assert.equal(narrowLayout.overlaps, false);
  assert.equal(rectsOverlap(narrowLayout.label, narrowRotate), false);
  assert.equal(rectsOverlap(narrowLayout.label, narrow), false);

  // 5. Full-viewport object: docks safely inside viewport without overlapping each other
  const huge = { left: -200, top: -150, right: 1500, bottom: 950, width: 1700, height: 1100 };
  const hugeLayout = computeSelectionOverlayLayout({
    screenAabb: huge,
    viewport: vp,
    labelSize: { width: 100, height: 19 },
    badgeSize: { width: 80, height: 19 },
  });
  assert.equal(hugeLayout.overlaps, false);
  assert.equal(hugeLayout.label.dockedInside, true);
  assert.equal(hugeLayout.badge.dockedInside, true);
  assert.ok(hugeLayout.label.left >= 24 && hugeLayout.label.top >= 24);
  assert.ok(hugeLayout.badge.left + hugeLayout.badge.width <= vp.width - 8);
  assert.ok(hugeLayout.badge.top + hugeLayout.badge.height <= vp.height - 64);

  // 6. Dimension & layer label formatting (eliminates noisy decimals like 237.34 × 256.15)
  assert.equal(formatOverlayDimension(237.34), '237');
  assert.equal(formatOverlayDimension(256.15), '256');
  assert.equal(formatOverlayDimension(258), '258');
  assert.equal(formatOverlayDimension(NaN), '0');
  assert.equal(buildSelectionLayerLabel([{ name: 'Frame 1', type: 'FRAME' }], false), 'Frame 1');
  assert.equal(buildSelectionLayerLabel([{ name: 'Button', type: 'COMPONENT' }], false), '❖ Button');
  assert.equal(buildSelectionLayerLabel([{ name: 'Button', type: 'INSTANCE' }], false), '◇ Button');
  assert.equal(buildSelectionLayerLabel([{ name: 'A' }, { name: 'B' }, { name: 'C' }], true), '3 items');
});

test('Stage 16.5 Fix 1: selectionOverlay keeps labels unrotated, dirty-checks DOM writes, and supports legacy fallback', () => {
  const { docEngine, page, canvasEngine, selectionEngine } = createFixture();
  const frame = docEngine.createNode(page.id, {
    type: NODE_TYPES.FRAME,
    name: 'Hero Card',
    position: { x: 200, y: 180 },
    size: { width: 237.34, height: 256.15 },
    rotation: 25,
  });
  const rect = docEngine.createNode(page.id, {
    type: NODE_TYPES.RECTANGLE,
    name: 'Chip',
    position: { x: 520, y: 180 },
    size: { width: 100, height: 60 },
  });

  const selectionBox = createMockElement('div');
  const rotateHandleEl = createMockElement('button');
  selectionBox.querySelector = (sel) => (sel === '[data-rotate-handle]' ? rotateHandleEl : null);
  const selectionLabelsLayer = createMockElement('div');
  const selectionLayerLabel = createMockElement('span');
  const selectionSizeBadge = createMockElement('span');
  const overlay = createSelectionOverlay({
    selectionBox,
    selectionLabelsLayer,
    selectionLayerLabel,
    selectionSizeBadge,
    membersLayer: null,
    endpointsLayer: null,
    marqueeBox: null,
    canvasEngine,
    selectionEngine,
  });

  selectionEngine.select(frame.id);
  overlay.sync();
  assert.ok(rotateHandleEl.style.cursor.includes('url('), 'rotate handle cursor synced cleanly');
  assert.equal(selectionLabelsLayer.hidden, false);
  assert.equal(selectionLayerLabel.textContent, 'Hero Card');
  assert.equal(selectionSizeBadge.textContent, '237 × 256');
  assert.equal(selectionBox.style.transform, 'rotate(25deg)');
  assert.equal(selectionLayerLabel.style.transform, '', 'layer label must remain horizontal');
  assert.equal(selectionSizeBadge.style.transform, '', 'dimension badge must remain horizontal');

  // Re-syncing identical state causes zero redundant style writes on label/badge
  const labelWritesBefore = selectionLayerLabel._styleWrites.length;
  const badgeWritesBefore = selectionSizeBadge._styleWrites.length;
  overlay.sync();
  assert.equal(selectionLayerLabel._styleWrites.length, labelWritesBefore);
  assert.equal(selectionSizeBadge._styleWrites.length, badgeWritesBefore);

  // Multi-selection uses single unified label & badge
  selectionEngine.selectMultiple([frame.id, rect.id]);
  overlay.sync();
  assert.equal(selectionLayerLabel.textContent, '2 items');
  assert.match(selectionSizeBadge.textContent, /^2 items · \d+ × \d+$/);

  // Clearing selection hides labels layer cleanly
  selectionEngine.clear();
  overlay.sync();
  assert.equal(selectionLabelsLayer.hidden, true);
  assert.equal(selectionLayerLabel.hidden, true);
  assert.equal(selectionSizeBadge.hidden, true);

  // Legacy mock DOM without selectionLabelsLayer still updates badge text
  const legacyBadge = createMockElement('span');
  const legacyOverlay = createSelectionOverlay({
    selectionBox: createMockElement('div'),
    selectionSizeBadge: legacyBadge,
    membersLayer: null,
    endpointsLayer: null,
    marqueeBox: null,
    canvasEngine,
    selectionEngine,
  });
  selectionEngine.select(rect.id);
  legacyOverlay.sync();
  assert.equal(legacyBadge.textContent, '100 × 60');
});

test('Stage 16.5 Fix 1: Canvas pageRenderer suppresses duplicate root frame label for selected frames and rounds dimensions', () => {
  const { docEngine, page } = createFixture();
  const frameA = docEngine.createNode(page.id, {
    type: NODE_TYPES.FRAME,
    name: 'Frame 1',
    position: { x: 100, y: 100 },
    size: { width: 237.34, height: 256.15 },
    fills: [{ type: 'SOLID', color: '#333333', opacity: 1, visible: true }],
  });
  const frameB = docEngine.createNode(page.id, {
    type: NODE_TYPES.FRAME,
    name: 'Frame 2',
    position: { x: 420, y: 120 },
    size: { width: 180.4, height: 120.6 },
    rotation: 30,
    fills: [{ type: 'SOLID', color: '#444444', opacity: 1, visible: true }],
  });

  const drawnTexts = [];
  const ctx = {
    globalAlpha: 1,
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    font: '',
    textAlign: 'left',
    textBaseline: 'alphabetic',
    lineCap: 'butt',
    lineJoin: 'miter',
    save() {}, restore() {}, translate() {}, rotate() {}, scale() {},
    beginPath() {}, closePath() {}, moveTo() {}, lineTo() {}, arc() {}, ellipse() {}, arcTo() {},
    quadraticCurveTo() {}, bezierCurveTo() {}, fill() {}, stroke() {}, clip() {}, setLineDash() {},
    fillRect() {}, strokeRect() {}, setTransform() {},
    measureText: (txt) => ({ width: String(txt).length * 6 }),
    fillText: (text, x, y) => drawnTexts.push({ text, x, y }),
  };

  renderPageTree(ctx, {
    page: docEngine.getPage(page.id),
    tree: docEngine.getReadonlyNodeTree(page.id),
    documentEngine: docEngine,
    camera: { x: 0, y: 0, zoom: 1 },
    viewport: { width: 1280, height: 800, dpr: 1 },
    showFrameLabels: true,
    selectedNodeIds: new Set([frameA.id]),
  });

  assert.equal(
    drawnTexts.some((t) => String(t.text).includes('Frame 1')),
    false,
    'selected frame label must NOT be duplicated on Canvas 2D',
  );
  const frameBLabel = drawnTexts.find((t) => String(t.text).includes('Frame 2'));
  assert.ok(frameBLabel, 'unselected frame label still renders on Canvas 2D');
  assert.equal(frameBLabel.text, 'Frame 2 · 180 × 121');
  assert.ok(frameBLabel.y < frameB.position.y, 'rotated frame label anchors above visual AABB');
});

test('Stage 16.5 Fix 2: Smart Alignment Guides detect parent center, viewport center, sibling edges, and scale threshold by zoom', () => {
  const { docEngine, page } = createFixture();
  const parent = docEngine.createNode(page.id, {
    type: NODE_TYPES.FRAME,
    name: 'Parent Frame',
    position: { x: 100, y: 100 },
    size: { width: 400, height: 300 },
  });
  const child = docEngine.createNode(page.id, {
    type: NODE_TYPES.FRAME,
    name: 'Nested Frame',
    parentId: parent.id,
    position: { x: 120, y: 120 },
    size: { width: 80, height: 60 },
  });
  const nestedChild = docEngine.createNode(page.id, {
    type: NODE_TYPES.RECTANGLE,
    name: 'Nested Child',
    parentId: child.id,
    position: { x: 130, y: 130 },
    size: { width: 20, height: 20 },
  });
  const sibling = docEngine.createNode(page.id, {
    type: NODE_TYPES.RECTANGLE,
    name: 'Sibling',
    parentId: parent.id,
    position: { x: 350, y: 200 },
    size: { width: 100, height: 80 },
  });

  // Candidate collection excludes moving node + descendant & keeps parent highest priority
  assert.equal(resolveCommonParentId(docEngine, [child.id]), parent.id);
  const candidates = collectAlignmentCandidates(docEngine, page.id, [child.id, nestedChild.id], {
    parentId: parent.id,
    viewportDocRect: { x: 0, y: 0, width: 1280, height: 800 },
    zoom: 1,
  });
  const ids = candidates.map((c) => c.id);
  assert.ok(ids.includes(parent.id), 'includes parent container');
  assert.ok(ids.includes(sibling.id), 'includes sibling');
  assert.ok(ids.includes('__viewport_center__'), 'includes viewport center');
  assert.equal(ids.includes(child.id), false, 'excludes moving node');
  assert.equal(ids.includes(nestedChild.id), false, 'excludes descendant node');

  // Exact parent center snap (parent center = 300, 250 -> child top-left = 260, 220)
  const centered = computeSmartGuides(
    { x: 263, y: 217, width: 80, height: 60 },
    candidates,
    { zoom: 1, thresholdPx: 6 },
  );
  assert.equal(centered.snappedX, true);
  assert.equal(centered.snappedY, true);
  assert.equal(centered.snapDx, -3);
  assert.equal(centered.snapDy, 3);
  assert.equal(centered.centeredInParentX, true);
  assert.equal(centered.centeredInParentY, true);
  assert.ok(centered.guides.some((g) => g.axis === 'x' && g.source === 'parent' && g.isCenter));
  assert.ok(centered.guides.some((g) => g.axis === 'y' && g.source === 'parent' && g.isCenter));

  // Sibling left-edge alignment (sibling minX = 350)
  const edgeAlign = computeSmartGuides(
    { x: 353, y: 120, width: 80, height: 60 },
    candidates,
    { zoom: 1, thresholdPx: 6 },
  );
  assert.equal(edgeAlign.snappedX, true);
  assert.equal(edgeAlign.snapDx, -3);
  assert.ok(edgeAlign.guides.some((g) => g.axis === 'x' && g.source === 'sibling' && g.position === 350));

  // Screen-space threshold consistency: 4px doc offset snaps at 0.25x (24px doc threshold), misses at 4x (1.5px doc threshold)
  const zoomedOut = computeSmartGuides(
    { x: 354, y: 120, width: 80, height: 60 },
    candidates,
    { zoom: 0.25, thresholdPx: 6 },
  );
  const zoomedIn = computeSmartGuides(
    { x: 354, y: 120, width: 80, height: 60 },
    candidates,
    { zoom: 4, thresholdPx: 6 },
  );
  assert.equal(zoomedOut.snappedX, true);
  assert.equal(zoomedIn.snappedX, false);

  // Disabled (Alt key bypass) returns empty guides & zero delta
  const bypassed = computeSmartGuides(
    { x: 263, y: 217, width: 80, height: 60 },
    candidates,
    { zoom: 1, thresholdPx: 6, enabled: false },
  );
  assert.equal(bypassed.snappedX, false);
  assert.equal(bypassed.guides.length, 0);

  // Root-level viewport center snapping
  const rootCandidates = collectAlignmentCandidates(docEngine, page.id, [parent.id], {
    parentId: null,
    viewportDocRect: { x: 0, y: 0, width: 1280, height: 800 },
    zoom: 1,
  });
  const vpCentered = computeSmartGuides(
    { x: 640 - 200 + 2, y: 400 - 150 - 3, width: 400, height: 300 },
    rootCandidates,
    { zoom: 1, thresholdPx: 6 },
  );
  assert.equal(vpCentered.centeredInViewportX, true);
  assert.equal(vpCentered.centeredInViewportY, true);
  assert.equal(vpCentered.snapDx, -2);
  assert.equal(vpCentered.snapDy, 3);
});

test('Stage 16.5 Fix 2: selectionEngine drag/resize snapping, Alt bypass, multi-selection, Undo/Redo, and lifecycle cleanup', () => {
  const { docEngine, page, selectionEngine, historyManager } = createFixture();
  const frame = docEngine.createNode(page.id, {
    type: NODE_TYPES.FRAME,
    name: 'Card',
    position: { x: 100, y: 100 },
    size: { width: 400, height: 300 },
  });
  const itemA = docEngine.createNode(page.id, {
    type: NODE_TYPES.RECTANGLE,
    name: 'Item A',
    parentId: frame.id,
    position: { x: 120, y: 120 },
    size: { width: 80, height: 60 },
  });
  const itemB = docEngine.createNode(page.id, {
    type: NODE_TYPES.RECTANGLE,
    name: 'Item B',
    parentId: frame.id,
    position: { x: 120, y: 200 },
    size: { width: 80, height: 60 },
  });

  // 1. Single drag snaps to parent center (260, 220) when snap: true
  selectionEngine.select(itemA.id);
  const vpOpts = { zoom: 1, viewportDocRect: { x: 0, y: 0, width: 1280, height: 800 } };
  selectionEngine.startMove({ x: 160, y: 150 }, vpOpts);
  const snapped = selectionEngine.updateMove({ x: 160 + 143, y: 150 + 97 }, { ...vpOpts, snap: true });
  assert.equal(snapped.centeredInParentX, true);
  assert.equal(snapped.centeredInParentY, true);
  assert.equal(docEngine.getNode(itemA.id).position.x, 260);
  assert.equal(docEngine.getNode(itemA.id).position.y, 220);
  assert.ok(selectionEngine.getActiveGuides().length >= 2);

  // Dragging past alignment stays drift-free
  selectionEngine.updateMove({ x: 160 + 180, y: 150 + 120 }, { ...vpOpts, snap: true });
  assert.equal(docEngine.getNode(itemA.id).position.x, 300);
  assert.equal(docEngine.getNode(itemA.id).position.y, 240);

  // Alt bypass (`snap: false`) does NOT snap even right next to center
  const altMove = selectionEngine.updateMove({ x: 160 + 143, y: 150 + 97 }, { ...vpOpts, snap: false });
  assert.equal(docEngine.getNode(itemA.id).position.x, 263);
  assert.equal(docEngine.getNode(itemA.id).position.y, 217);
  assert.equal(altMove.guides.length, 0);
  assert.equal(selectionEngine.getActiveGuides().length, 0);

  // End move clears guides & supports single-step Undo/Redo
  selectionEngine.endMove(null, { ...vpOpts, snap: true });
  assert.equal(selectionEngine.getActiveGuides().length, 0);
  historyManager.undo();
  assert.equal(docEngine.getNode(itemA.id).position.x, 120);
  assert.equal(docEngine.getNode(itemA.id).position.y, 120);
  historyManager.redo();
  assert.equal(docEngine.getNode(itemA.id).position.x, 263);

  // Reset itemA
  historyManager.undo();

  // 2. Multi-selection drag snaps combined bounding box center to parent center
  // Combined bounds of itemA+itemB: x=120, y=120, w=80, h=140 -> center (160, 190). Parent center (300, 250).
  selectionEngine.selectMultiple([itemA.id, itemB.id]);
  selectionEngine.startMove({ x: 160, y: 190 }, vpOpts);
  const multiSnap = selectionEngine.updateMove({ x: 160 + 142, y: 190 + 58 }, { ...vpOpts, snap: true });
  assert.equal(multiSnap.centeredInParentX, true);
  assert.equal(multiSnap.centeredInParentY, true);
  assert.equal(docEngine.getNode(itemA.id).position.x, 260);
  assert.equal(docEngine.getNode(itemB.id).position.x, 260);
  selectionEngine.cancelMove();
  assert.equal(selectionEngine.getActiveGuides().length, 0);
  assert.equal(docEngine.getNode(itemA.id).position.x, 120);

  // 3. Single-node unrotated resize snaps right edge to parent right edge (500)
  selectionEngine.select(itemA.id);
  selectionEngine.startResize('e', { x: 200, y: 150 }, vpOpts);
  const resized = selectionEngine.updateResize({ x: 497, y: 150 }, { ...vpOpts, snap: true });
  assert.equal(docEngine.getNode(itemA.id).size.width, 380, 'right edge snapped to parent maxX=500');
  assert.ok(resized.guides.some((g) => g.axis === 'x' && g.position === 500));
  selectionEngine.endResize(null, vpOpts);
  assert.equal(selectionEngine.getActiveGuides().length, 0);

  // 4. Aspect-locked resize skips edge snapping cleanly
  selectionEngine.startResize('se', { x: 500, y: 180 }, { ...vpOpts, lockAspectRatio: true });
  const lockedResize = selectionEngine.updateResize({ x: 497, y: 190 }, { ...vpOpts, snap: true, lockAspectRatio: true });
  assert.equal(lockedResize.guides.length, 0);
  selectionEngine.cancelResize();
  assert.equal(selectionEngine.getActiveGuides().length, 0);

  // 5. Page change & clear guarantee zero lingering guides
  selectionEngine.startMove({ x: 160, y: 150 }, vpOpts);
  selectionEngine.updateMove({ x: 300, y: 247 }, { ...vpOpts, snap: true });
  selectionEngine.handlePageChange();
  assert.equal(selectionEngine.getActiveGuides().length, 0);
});

test('Stage 16.5 Fix 2: smartGuidesOverlay pools SVG <line> elements, crisp-aligns coords, and clears cleanly', () => {
  const prevDoc = globalThis.document;
  let createdLines = 0;
  globalThis.document = {
    createElementNS: () => {
      createdLines += 1;
      return createMockElement('line');
    },
    createDocumentFragment: () => {
      const items = [];
      return {
        appendChild: (el) => items.push(el),
        _items: items,
      };
    },
  };

  try {
    const svgEl = createMockElement('svg');
    const origAppend = svgEl.appendChild.bind(svgEl);
    svgEl.appendChild = (node) => {
      if (node && Array.isArray(node._items)) {
        node._items.forEach((child) => origAppend(child));
      } else {
        origAppend(node);
      }
    };

    const { canvasEngine } = createFixture();
    const overlay = createSmartGuidesOverlay({ svgEl, canvasEngine });

    const twoGuides = [
      { axis: 'x', position: 300, from: 100, to: 400, source: 'parent', isCenter: true },
      { axis: 'y', position: 250, from: 0, to: 1280, source: 'viewport', isCenter: true },
    ];
    overlay.sync(twoGuides);
    assert.equal(svgEl.hidden, false);
    assert.equal(createdLines, 2);
    assert.equal(svgEl.children.length, 2);
    assert.equal(svgEl.children[0].getAttribute('class'), 'smart-guide-line is-axis-x is-center');
    assert.equal(svgEl.children[0].getAttribute('x1'), '300.5');
    assert.equal(svgEl.children[1].getAttribute('class'), 'smart-guide-line is-axis-y is-viewport-center');
    assert.equal(svgEl.children[1].getAttribute('y1'), '250.5');

    // Syncing same guides again performs zero DOM element creation & zero redundant attr writes
    const writes0Before = svgEl.children[0]._attrWrites.length;
    overlay.sync(twoGuides);
    assert.equal(createdLines, 2);
    assert.equal(svgEl.children[0]._attrWrites.length, writes0Before);

    // Syncing fewer guides reuses pool & hides unused line
    overlay.sync([twoGuides[0]]);
    assert.equal(createdLines, 2);
    assert.equal(svgEl.children[1].getAttribute('display'), 'none');

    // Clear hides SVG and all pooled lines
    overlay.clear();
    assert.equal(svgEl.hidden, true);
    assert.equal(svgEl.children[0].getAttribute('display'), 'none');
  } finally {
    globalThis.document = prevDoc;
  }
});

test('Stage 16.5 Optimizations & CSP: serializeDocument determinism, hitTestPage mask parity, readonly selection, and clean EJS', () => {
  const { docEngine, doc, page, selectionEngine } = createFixture();
  const fill = [{ type: 'SOLID', color: '#0D99FF', opacity: 1, visible: true }];
  const maskGroup = docEngine.createNode(page.id, {
    type: NODE_TYPES.FRAME,
    name: 'Mask Group',
    position: { x: 80, y: 80 },
    size: { width: 220, height: 180 },
  });
  const maskRect = docEngine.createNode(page.id, {
    type: NODE_TYPES.RECTANGLE,
    name: 'Mask',
    parentId: maskGroup.id,
    position: { x: 100, y: 100 },
    size: { width: 100, height: 100 },
    fills: fill,
    metadata: { isMask: true },
  });
  const maskedShape = docEngine.createNode(page.id, {
    type: NODE_TYPES.RECTANGLE,
    name: 'Masked',
    parentId: maskGroup.id,
    position: { x: 120, y: 120 },
    size: { width: 160, height: 100 },
    fills: fill,
  });
  const frontUnmasked = docEngine.createNode(page.id, {
    type: NODE_TYPES.RECTANGLE,
    name: 'Front',
    position: { x: 20, y: 20 },
    size: { width: 60, height: 60 },
    fills: fill,
  });

  // DEC-010 order inside maskGroup: index 0 = maskedShape, index 1 = maskRect (below masked sibling)
  docEngine.reorderNode(maskRect.id, 1);
  docEngine.reorderNode(frontUnmasked.id, 0);

  // Hit-testing with mask: inside mask hits maskedShape; outside mask clips maskedShape and falls through to maskGroup
  assert.equal(hitTestPage(docEngine, page.id, { x: 150, y: 150 })?.id, maskedShape.id);
  assert.equal(hitTestPage(docEngine, page.id, { x: 250, y: 150 })?.id, maskGroup.id);
  assert.equal(hitTestPage(docEngine, page.id, { x: 30, y: 30 })?.id, frontUnmasked.id);
  assert.ok(maskRect.id);

  // Zero-clone serializeDocument determinism & immutability
  const s1 = docEngine.serializeDocument(doc.id);
  const s2 = docEngine.serializeDocument(doc.id);
  assert.equal(s1, s2);
  const parsed = JSON.parse(s1);
  assert.equal(parsed.document.id, doc.id);
  assert.equal(parsed.pages.length, 1);

  // Readonly selection getter returns active node metadata cleanly
  selectionEngine.select(frontUnmasked.id);
  const readonlyNodes = selectionEngine.getReadonlySelectedNodes();
  assert.equal(readonlyNodes.length, 1);
  assert.equal(readonlyNodes[0].id, frontUnmasked.id);

  // CSP check on modified canvas viewport EJS partial
  const ejsContent = fs.readFileSync(
    path.resolve(REPO_ROOT, 'apps/web/views/partials/canvas-viewport.ejs'),
    'utf8',
  );
  assert.ok(ejsContent.includes('data-selection-labels'));
  assert.ok(ejsContent.includes('data-selection-layer-label'));
  assert.ok(ejsContent.includes('data-smart-guides-overlay'));
  assert.equal(/\sstyle\s*=/i.test(ejsContent), false, 'no inline style attributes in canvas-viewport.ejs');
  assert.equal(/\son[a-z]+\s*=/i.test(ejsContent), false, 'no inline event handlers in canvas-viewport.ejs');
});
