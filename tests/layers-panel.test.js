import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DocumentEngineError,
  NODE_TYPES,
  createDocumentEngine,
} from '../packages/document-engine/src/index.js';
import {
  computeLayerDropPlan,
  createSelectionEngine,
  executeLayerDrop,
  isAncestorHidden,
  isAncestorLocked,
  isDescendantOf,
  isEffectivelyHidden,
  isEffectivelyLocked,
  selectNodesInMarquee,
  validateLayerName,
} from '../packages/editor-core/src/index.js';
import {
  hitTestPage,
  renderPageTree,
} from '../packages/canvas-engine/src/index.js';

function createHierarchyFixture() {
  const engine = createDocumentEngine();
  const doc = engine.createDocument({ id: 'doc-layers', name: 'Layers Fixture' });
  const page = engine.createPage(doc.id, { id: 'page-main', name: 'Main', setActive: true });

  const frameA = engine.createNode(page.id, {
    id: 'frame-a',
    type: NODE_TYPES.FRAME,
    name: 'Frame A',
    position: { x: 0, y: 0 },
    size: { width: 400, height: 300 },
    fills: [{ type: 'SOLID', color: '#222222', visible: true, opacity: 1 }],
  });
  const groupB = engine.createNode(page.id, {
    id: 'group-b',
    type: NODE_TYPES.GROUP,
    name: 'Group B',
    parentId: frameA.id,
    position: { x: 20, y: 20 },
    size: { width: 200, height: 120 },
  });
  const rectTop = engine.createNode(page.id, {
    id: 'rect-top',
    type: NODE_TYPES.RECTANGLE,
    name: 'Rect Top',
    parentId: groupB.id,
    position: { x: 40, y: 40 },
    size: { width: 100, height: 80 },
    fills: [{ type: 'SOLID', color: '#0D99FF', visible: true, opacity: 1 }],
  });
  const ellipseBottom = engine.createNode(page.id, {
    id: 'ellipse-bottom',
    type: NODE_TYPES.ELLIPSE,
    name: 'Ellipse Bottom',
    parentId: groupB.id,
    position: { x: 40, y: 40 },
    size: { width: 100, height: 80 },
    fills: [{ type: 'SOLID', color: '#FF5555', visible: true, opacity: 1 }],
  });
  const frameB = engine.createNode(page.id, {
    id: 'frame-b',
    type: NODE_TYPES.FRAME,
    name: 'Frame B',
    position: { x: 10, y: 10 },
    size: { width: 300, height: 200 },
    fills: [{ type: 'SOLID', color: '#333333', visible: true, opacity: 1 }],
  });
  const lineLeaf = engine.createNode(page.id, {
    id: 'line-leaf',
    type: NODE_TYPES.LINE,
    name: 'Line Leaf',
    position: { x: 500, y: 40 },
    size: { width: 120, height: 0 },
    strokes: [{ color: '#FFFFFF', width: 2, visible: true }],
  });
  const textLeaf = engine.createNode(page.id, {
    id: 'text-leaf',
    type: NODE_TYPES.TEXT,
    name: 'Text Leaf',
    parentId: frameB.id,
    position: { x: 30, y: 30 },
    size: { width: 140, height: 24 },
  });

  return {
    engine,
    doc,
    page,
    frameA,
    groupB,
    rectTop,
    ellipseBottom,
    frameB,
    lineLeaf,
    textLeaf,
  };
}

function createSpyCanvasCtx() {
  const paintedFills = [];
  const noop = () => {};
  return {
    paintedFills,
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    globalAlpha: 1,
    font: '',
    textBaseline: 'top',
    textAlign: 'left',
    save: noop,
    restore: noop,
    setTransform: noop,
    translate: noop,
    rotate: noop,
    scale: noop,
    beginPath: noop,
    closePath: noop,
    moveTo: noop,
    lineTo: noop,
    rect: noop,
    roundRect: noop,
    ellipse: noop,
    arc: noop,
    quadraticCurveTo: noop,
    bezierCurveTo: noop,
    clip: noop,
    stroke: noop,
    clearRect: noop,
    fillText: noop,
    measureText: (txt) => ({ width: String(txt).length * 7 }),
    setLineDash: noop,
    fill() {
      paintedFills.push(String(this.fillStyle).toUpperCase());
    },
    fillRect() {
      paintedFills.push(String(this.fillStyle).toUpperCase());
    },
  };
}

test('Stage 06: renameNode validates input, preserves node ID & properties, and rejects empty names', () => {
  const { engine, rectTop } = createHierarchyFixture();

  assert.equal(validateLayerName('   ').valid, false);
  assert.equal(validateLayerName('  Hero CTA  ').name, 'Hero CTA');

  assert.throws(
    () => engine.renameNode(rectTop.id, '   '),
    (err) => err instanceof DocumentEngineError && err.code === 'VALIDATION_ERROR',
  );

  const renamed = engine.renameNode(rectTop.id, '  Primary Button  ');
  assert.equal(renamed.id, rectTop.id);
  assert.equal(renamed.name, 'Primary Button');
  assert.deepEqual(renamed.position, rectTop.position);
  assert.equal(renamed.parentId, rectTop.parentId);
});

test('Stage 06: ancestor visibility & lock propagate consistently without mutating child flags', () => {
  const { engine, doc, page, groupB, rectTop, ellipseBottom } = createHierarchyFixture();
  const selection = createSelectionEngine({ documentEngine: engine, documentId: doc.id });

  // Initially selectable
  selection.select(rectTop.id);
  assert.equal(selection.isSelected(rectTop.id), true);

  // Locking parent GROUP prevents selecting child & clears child from selection,
  // while leaving child's own `locked` flag untouched (`false`).
  engine.updateNode(groupB.id, { locked: true });
  assert.equal(engine.getNode(rectTop.id).locked, false);
  assert.equal(isAncestorLocked(engine, rectTop.id), true);
  assert.equal(isEffectivelyLocked(engine, rectTop.id), true);

  selection.sync();
  assert.deepEqual(selection.getSelectedNodeIds(), []);

  selection.select(ellipseBottom.id);
  assert.deepEqual(selection.getSelectedNodeIds(), []);

  // Marquee skips children of locked parent
  const lockedMarquee = selectNodesInMarquee(engine, page.id, { x: 35, y: 35 }, { x: 150, y: 130 });
  assert.equal(lockedMarquee.matchedIds.includes(rectTop.id), false);
  assert.equal(lockedMarquee.matchedIds.includes(ellipseBottom.id), false);

  // Unlock parent -> child is immediately selectable again
  engine.updateNode(groupB.id, { locked: false });
  assert.equal(isEffectivelyLocked(engine, rectTop.id), false);
  selection.select(rectTop.id);
  assert.deepEqual(selection.getSelectedNodeIds(), [rectTop.id]);

  // Hiding parent GROUP hides child effectively without mutating child's own `visible` flag (`true`)
  engine.updateNode(groupB.id, { visible: false });
  assert.equal(engine.getNode(rectTop.id).visible, true);
  assert.equal(isAncestorHidden(engine, rectTop.id), true);
  assert.equal(isEffectivelyHidden(engine, rectTop.id), true);

  selection.sync();
  assert.deepEqual(selection.getSelectedNodeIds(), []);

  // Showing parent restores child visibility automatically
  engine.updateNode(groupB.id, { visible: true });
  assert.equal(isEffectivelyHidden(engine, rectTop.id), false);
  selection.select(rectTop.id);
  assert.deepEqual(selection.getSelectedNodeIds(), [rectTop.id]);
});

test('Stage 06: computeLayerDropPlan & executeLayerDrop handle sibling reorder, container reparent, circularity, and invalid parents', () => {
  const { engine, page, frameA, groupB, rectTop, ellipseBottom, frameB, lineLeaf, textLeaf } = createHierarchyFixture();

  // Initial root order: [frame-a, frame-b, line-leaf]
  assert.deepEqual(engine.getPage(page.id).rootNodeIds, [frameA.id, frameB.id, lineLeaf.id]);

  // 1. Reorder sibling downward: move frame-a 'after' frame-b -> [frame-b, frame-a, line-leaf]
  const downPlan = computeLayerDropPlan(engine, page.id, frameA.id, frameB.id, 'after');
  assert.equal(downPlan.valid, true);
  assert.equal(downPlan.mode, 'reorder');
  assert.equal(downPlan.targetIndex, 1);
  executeLayerDrop(engine, page.id, frameA.id, frameB.id, 'after');
  assert.deepEqual(engine.getPage(page.id).rootNodeIds, [frameB.id, frameA.id, lineLeaf.id]);

  // 2. Reorder sibling upward: move line-leaf 'before' frame-b -> [line-leaf, frame-b, frame-a]
  const upPlan = computeLayerDropPlan(engine, page.id, lineLeaf.id, frameB.id, 'before');
  assert.equal(upPlan.valid, true);
  assert.equal(upPlan.mode, 'reorder');
  assert.equal(upPlan.targetIndex, 0);
  executeLayerDrop(engine, page.id, lineLeaf.id, frameB.id, 'before');
  assert.deepEqual(engine.getPage(page.id).rootNodeIds, [lineLeaf.id, frameB.id, frameA.id]);

  // 3. No-op reorder (already directly before target)
  const noopPlan = computeLayerDropPlan(engine, page.id, lineLeaf.id, frameB.id, 'before');
  assert.equal(noopPlan.valid, true);
  assert.equal(noopPlan.mode, 'noop');

  // 4. Reparent into valid container (FRAME) -> inserted at index 0 (frontmost inside container)
  const insideFrame = computeLayerDropPlan(engine, page.id, lineLeaf.id, frameB.id, 'inside');
  assert.equal(insideFrame.valid, true);
  assert.equal(insideFrame.mode, 'reparent');
  assert.equal(insideFrame.newParentId, frameB.id);
  assert.equal(insideFrame.targetIndex, 0);
  executeLayerDrop(engine, page.id, lineLeaf.id, frameB.id, 'inside');
  assert.equal(engine.getNode(lineLeaf.id).parentId, frameB.id);
  assert.equal(engine.getNode(frameB.id).childIds[0], lineLeaf.id);

  // 5. Reject self-drop
  const selfDrop = computeLayerDropPlan(engine, page.id, frameA.id, frameA.id, 'inside');
  assert.equal(selfDrop.valid, false);

  // 6. Reject circular hierarchy (frameA -> groupB or frameA -> rectTop)
  assert.equal(isDescendantOf(engine, rectTop.id, frameA.id), true);
  const circularGroup = computeLayerDropPlan(engine, page.id, frameA.id, groupB.id, 'inside');
  assert.equal(circularGroup.valid, false);
  const circularGrandchild = computeLayerDropPlan(engine, page.id, frameA.id, rectTop.id, 'before');
  assert.equal(circularGrandchild.valid, false);

  // 7. Reject invalid non-container parents (RECTANGLE, ELLIPSE, LINE, TEXT)
  for (const leaf of [rectTop, ellipseBottom, lineLeaf, textLeaf]) {
    const bad = computeLayerDropPlan(engine, page.id, frameB.id, leaf.id, 'inside');
    assert.equal(bad.valid, false, `Should reject dropping inside ${leaf.type}`);
  }

  // 8. Validate document graph integrity remains intact
  assert.equal(engine.validateDocument(engine.getPage(page.id).documentId).valid, true);
});

test('Stage 06: reorderNode directly updates Canvas DEC-010 paint order and hit-testing frontmost target', () => {
  const { engine, page, groupB, rectTop, ellipseBottom } = createHierarchyFixture();
  const camera = { x: 0, y: 0, zoom: 1 };
  const viewport = { width: 500, height: 400, dpr: 1 };

  // Initial order inside groupB: [rectTop (#0D99FF), ellipseBottom (#FF5555)]
  // Per DEC-010 revised: index 0 (rectTop) is painted LAST (visually in front) and hit FIRST.
  let ctx = createSpyCanvasCtx();
  renderPageTree(ctx, {
    page: engine.getPage(page.id),
    tree: engine.getNodeTree(page.id),
    camera,
    viewport,
    showFrameLabels: false,
  });
  assert.ok(ctx.paintedFills.indexOf('#FF5555') < ctx.paintedFills.indexOf('#0D99FF'));
  assert.equal(hitTestPage(engine, page.id, { x: 90, y: 80 })?.id, rectTop.id);

  // Move ellipseBottom to index 0 (top/frontmost)
  executeLayerDrop(engine, page.id, ellipseBottom.id, rectTop.id, 'before');
  assert.deepEqual(engine.getNode(groupB.id).childIds, [ellipseBottom.id, rectTop.id]);

  ctx = createSpyCanvasCtx();
  renderPageTree(ctx, {
    page: engine.getPage(page.id),
    tree: engine.getNodeTree(page.id),
    camera,
    viewport,
    showFrameLabels: false,
  });
  assert.ok(ctx.paintedFills.indexOf('#0D99FF') < ctx.paintedFills.indexOf('#FF5555'));
  assert.equal(hitTestPage(engine, page.id, { x: 90, y: 80 })?.id, ellipseBottom.id);
});

test('Stage 06: duplicateNode shifts container descendants cleanly with fresh IDs and leaves original untouched', () => {
  const { engine, doc, page, groupB, rectTop, ellipseBottom } = createHierarchyFixture();
  const origGroupPos = { ...groupB.position };
  const origRectPos = { ...rectTop.position };
  const origChildren = [...engine.getNode(groupB.id).childIds];

  const dup = engine.duplicateNode(groupB.id, { offsetX: 16, offsetY: 20 });
  assert.notEqual(dup.id, groupB.id);
  assert.deepEqual(dup.position, { x: origGroupPos.x + 16, y: origGroupPos.y + 20 });
  assert.equal(dup.childIds.length, origChildren.length);
  assert.notEqual(dup.childIds[0], rectTop.id);
  assert.notEqual(dup.childIds[1], ellipseBottom.id);

  // Descendant also shifted by exact same offset so absolute coordinates remain aligned
  const dupRect = engine.getNode(dup.childIds[0]);
  assert.deepEqual(dupRect.position, { x: origRectPos.x + 16, y: origRectPos.y + 20 });
  assert.equal(dupRect.parentId, dup.id);

  // Original completely unchanged
  assert.deepEqual(engine.getNode(groupB.id).position, origGroupPos);
  assert.deepEqual(engine.getNode(rectTop.id).position, origRectPos);
  assert.deepEqual(engine.getNode(groupB.id).childIds, origChildren);
  assert.equal(engine.validateDocument(doc.id).valid, true);
  assert.ok(engine.flattenNodeTree(page.id).length > 0);
});

test('Stage 06: initLayersPanel mock-DOM integration covers tree render, expand preservation, selection, rename, visibility, lock, duplicate, and delete', async () => {
  const { createEventBus } = await import('../apps/web/public/js/core/eventBus.js');
  const { initLayersPanel } = await import('../apps/web/public/js/components/layersPanel.js');

  function makeClassList() {
    const set = new Set();
    return {
      add: (...names) => names.forEach((n) => set.add(n)),
      remove: (...names) => names.forEach((n) => set.delete(n)),
      contains: (n) => set.has(n),
      toggle: (n, force) => {
        if (force === undefined) {
          if (set.has(n)) { set.delete(n); return false; }
          set.add(n); return true;
        }
        if (force) set.add(n); else set.delete(n);
        return Boolean(force);
      },
    };
  }

  class MockElement {
    constructor(tag = 'div') {
      this.tagName = tag.toUpperCase();
      this.className = '';
      this.classList = makeClassList();
      this.dataset = {};
      this.attributes = new Map();
      this.children = [];
      this.parentNode = null;
      this.hidden = false;
      this.draggable = false;
      this.textContent = '';
      this.value = '';
      this._listeners = new Map();
    }
    setAttribute(k, v) {
      this.attributes.set(k, String(v));
      if (k === 'class') {
        this.className = String(v);
      }
    }
    getAttribute(k) { return this.attributes.get(k) ?? null; }
    removeAttribute(k) { this.attributes.delete(k); }
    appendChild(child) {
      if (child && child._isFragment) {
        for (const c of child.children) this.appendChild(c);
        return child;
      }
      child.parentNode = this;
      this.children.push(child);
      return child;
    }
    remove() {
      if (!this.parentNode) return;
      this.parentNode.children = this.parentNode.children.filter((c) => c !== this);
      this.parentNode = null;
    }
    replaceChildren(...items) {
      this.children = [];
      for (const item of items) this.appendChild(item);
    }
    addEventListener(type, fn) {
      if (!this._listeners.has(type)) this._listeners.set(type, []);
      this._listeners.get(type).push(fn);
    }
    removeEventListener(type, fn) {
      const list = this._listeners.get(type);
      if (!list) return;
      this._listeners.set(type, list.filter((f) => f !== fn));
    }
    dispatch(type, event = {}) {
      const fullEvent = {
        target: this,
        preventDefault() { this.defaultPrevented = true; },
        stopPropagation() {},
        ...event,
      };
      for (const fn of this._listeners.get(type) || []) fn(fullEvent);
      return fullEvent;
    }
    focus() {}
    select() {}
    getBoundingClientRect() { return { top: 0, left: 0, width: 220, height: 28 }; }
    _matches(sel) {
      if (sel === '[data-layer-id]') return 'layerId' in this.dataset;
      if (sel === '.layer-label') return this.className.split(' ').includes('layer-label') || this.classList.contains('layer-label');
      if (sel === '.layer-main') return this.className.split(' ').includes('layer-main') || this.classList.contains('layer-main');
      if (sel === '[data-action="toggle-expand"]') return this.dataset.action === 'toggle-expand';
      if (sel === '[data-action="toggle-visibility"]') return this.dataset.action === 'toggle-visibility';
      if (sel === '[data-action="toggle-lock"]') return this.dataset.action === 'toggle-lock';
      if (sel === 'use') return this.tagName === 'USE';
      if (sel === 'button') return this.tagName === 'BUTTON';
      return false;
    }
    querySelectorAll(sel) {
      const out = [];
      const walk = (el) => {
        for (const c of el.children) {
          if (c._matches(sel)) out.push(c);
          walk(c);
        }
      };
      walk(this);
      return out;
    }
    querySelector(sel) {
      return this.querySelectorAll(sel)[0] || null;
    }
    closest(sel) {
      let cur = this;
      while (cur) {
        if (cur._matches && cur._matches(sel)) return cur;
        cur = cur.parentNode;
      }
      return null;
    }
  }

  const layersTreeEl = new MockElement('div');

  const prevDoc = globalThis.document;
  const prevElement = globalThis.Element;
  globalThis.Element = MockElement;
  globalThis.document = {
    createElement: (tag) => new MockElement(tag),
    createElementNS: (_ns, tag) => new MockElement(tag),
    createDocumentFragment: () => {
      const frag = new MockElement('#fragment');
      frag._isFragment = true;
      return frag;
    },
    querySelector: (sel) => {
      if (sel === '[data-layers-tree]') return layersTreeEl;
      return null;
    },
  };

  try {
    const { engine, doc, page, frameA, groupB, rectTop } = createHierarchyFixture();
    const selectionEngine = createSelectionEngine({ documentEngine: engine, documentId: doc.id });
    const bus = createEventBus();
    const events = [];

    bus.on('selection:select', (p) => {
      events.push({ type: 'selection:select', ...p });
      if (p.toggle || p.shiftKey) selectionEngine.toggle(p.id);
      else selectionEngine.select(p.id);
    });
    bus.on('layer:renamed', (p) => events.push({ type: 'layer:renamed', id: p.id, name: p.name }));
    bus.on('layer:structure-changed', (p) => events.push({ type: 'layer:structure-changed', action: p.action }));
    bus.on('toast:show', (p) => events.push({ type: 'toast:show', message: p.message }));

    const state = {
      engine,
      selectionEngine,
      documentId: doc.id,
      expandedIds: new Set([frameA.id, groupB.id]),
    };

    const panel = initLayersPanel({
      state,
      bus,
      getActivePage: (s) => {
        const d = s.engine.getDocument(s.documentId);
        return d?.activePageId ? s.engine.getPage(d.activePageId) : null;
      },
      getNodeIconId: (type) => `ico-${String(type).toLowerCase()}`,
      layerOps: {
        computeLayerDropPlan,
        executeLayerDrop,
        isAncestorHidden,
        isAncestorLocked,
        isEffectivelyHidden,
        isEffectivelyLocked,
        validateLayerName,
      },
    });
    panel.renderTree();

    // 1. Hierarchical render matches expanded flattenNodeTree order (collapsed frame-b descendants are unmounted)
    const expectedIds = engine.flattenNodeTree(page.id)
      .filter((e) => e.node.parentId !== 'frame-b')
      .map((e) => e.node.id);
    assert.deepEqual(layersTreeEl.querySelectorAll('[data-layer-id]').map((r) => r.dataset.layerId), expectedIds);

    // 2. Collapse groupB unmounts rectTop & ellipseBottom (virtualization) without changing selection
    selectionEngine.select(frameA.id);
    const beforeCollapseCount = layersTreeEl.querySelectorAll('[data-layer-id]').length;
    assert.equal(panel.toggleExpand(groupB.id), true);
    assert.equal(layersTreeEl.querySelectorAll('[data-layer-id]').length, beforeCollapseCount - 2);
    assert.equal(selectionEngine.getPrimarySelectedNodeId(), frameA.id);
    const rectRow = layersTreeEl.querySelectorAll('[data-layer-id]').find((r) => r.dataset.layerId === rectTop.id);
    assert.equal(rectRow, undefined);

    // 3. Re-render preserves collapsed state of groupB!
    panel.renderTree();
    assert.equal(state.expandedIds.has(groupB.id), false);
    const rectRowAfter = layersTreeEl.querySelectorAll('[data-layer-id]').find((r) => r.dataset.layerId === rectTop.id);
    assert.equal(rectRowAfter, undefined);

    // 4. Redundant single-click on already-selected node emits zero selection:select event
    const frameARow = layersTreeEl.querySelectorAll('[data-layer-id]').find((r) => r.dataset.layerId === frameA.id);
    const prevSelectEvents = events.filter((e) => e.type === 'selection:select').length;
    layersTreeEl.dispatch('click', { target: frameARow });
    assert.equal(events.filter((e) => e.type === 'selection:select').length, prevSelectEvents);

    // 5. Inline rename via Enter commits & preserves ID; empty input rejected; Escape cancels
    assert.equal(panel.startRename(rectTop.id), true);
    const refreshedRectRow = layersTreeEl.querySelectorAll('[data-layer-id]').find((r) => r.dataset.layerId === rectTop.id);
    const renameInput = refreshedRectRow.querySelector('.layer-main').children.find((c) => c.tagName === 'INPUT');
    assert.ok(renameInput);
    renameInput.value = 'Renamed Box';
    renameInput.dispatch('keydown', { key: 'Enter' });
    assert.equal(engine.getNode(rectTop.id).name, 'Renamed Box');
    assert.ok(events.some((e) => e.type === 'layer:renamed' && e.id === rectTop.id && e.name === 'Renamed Box'));

    panel.startRename(rectTop.id);
    const row2 = layersTreeEl.querySelectorAll('[data-layer-id]').find((r) => r.dataset.layerId === rectTop.id);
    const input2 = row2.querySelector('.layer-main').children.find((c) => c.tagName === 'INPUT');
    input2.value = '   ';
    input2.dispatch('keydown', { key: 'Enter' });
    assert.equal(engine.getNode(rectTop.id).name, 'Renamed Box');
    assert.ok(events.some((e) => e.type === 'toast:show' && /empty/i.test(e.message)));

    panel.startRename(rectTop.id);
    const row3 = layersTreeEl.querySelectorAll('[data-layer-id]').find((r) => r.dataset.layerId === rectTop.id);
    const input3 = row3.querySelector('.layer-main').children.find((c) => c.tagName === 'INPUT');
    input3.value = 'Should Cancel';
    input3.dispatch('keydown', { key: 'Escape' });
    assert.equal(engine.getNode(rectTop.id).name, 'Renamed Box');

    // 6. Toggle visibility & lock update engine + icon hrefs
    panel.toggleVisibility(groupB.id);
    assert.equal(engine.getNode(groupB.id).visible, false);
    assert.equal(engine.getNode(rectTop.id).visible, true);
    const groupRowVis = layersTreeEl.querySelectorAll('[data-layer-id]').find((r) => r.dataset.layerId === groupB.id);
    assert.equal(groupRowVis.querySelector('[data-action="toggle-visibility"]').querySelector('use').getAttribute('href'), '#ico-eye-off');
    panel.toggleVisibility(groupB.id);

    panel.toggleLock(groupB.id);
    assert.equal(engine.getNode(groupB.id).locked, true);
    const groupRowLock = layersTreeEl.querySelectorAll('[data-layer-id]').find((r) => r.dataset.layerId === groupB.id);
    assert.equal(groupRowLock.querySelector('[data-action="toggle-lock"]').querySelector('use').getAttribute('href'), '#ico-lock');
    panel.toggleLock(groupB.id);

    // 7. Duplicate container duplicates subtree & selects copy
    const dup = panel.duplicateLayer(groupB.id);
    assert.ok(dup && dup.id !== groupB.id);
    assert.equal(selectionEngine.getPrimarySelectedNodeId(), dup.id);
    assert.equal(engine.getNode(dup.id).childIds.length, 2);

    // 8. Delete container removes subtree cleanly & clears stale selection
    const deleted = panel.deleteLayer(dup.id);
    assert.equal(deleted.length, 3);
    assert.equal(engine.getNode(dup.id), null);
    assert.deepEqual(selectionEngine.getSelectedNodeIds(), []);
    assert.equal(engine.validateDocument(doc.id).valid, true);

    panel.destroy();
  } finally {
    globalThis.document = prevDoc;
    globalThis.Element = prevElement;
  }
});
