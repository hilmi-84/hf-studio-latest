import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import {
  NODE_TYPES,
  createDocumentEngine,
} from '../packages/document-engine/src/index.js';
import {
  MIXED_VALUE,
  applyPropertyUpdate,
  captureNodePatchSnapshots,
  capturePagePatchSnapshot,
  capturePropertySnapshot,
  captureSubtreeSnapshot,
  computeLayerDropPlan,
  computeScrubbedValue,
  convertPropertySnapshotToPatches,
  countInstanceOverrides,
  createComponentFromSelection,
  createHistoryManager,
  createInstanceFromComponent,
  createPageWithHistory,
  createSelectionEngine,
  deleteComponentSafely,
  deleteLayersSafely,
  deletePageSafely,
  detachInstance,
  duplicatePageWithHistory,
  executeBooleanOperation,
  executeLayerDrop,
  filterRootNodeIds,
  formatPropertyNumber,
  getNextDefaultPageName,
  getNextDuplicatePageName,
  getNodeProperty,
  getNodeSiblingIndex,
  getPrimaryStroke,
  getSharedPropertyState,
  inspectLayerDeletionImpact,
  inspectPageDeletionImpact,
  isAncestorHidden,
  isAncestorLocked,
  isEffectivelyHidden,
  isEffectivelyLocked,
  parseFiniteInput,
  recordCreateNode,
  recordDeletedSubtrees,
  recordDuplicateNode,
  recordHierarchyChange,
  recordNodePatchIfChanged,
  recordPagePatchIfChanged,
  renamePageWithHistory,
  reorderPagesWithHistory,
  resetInstanceOverride,
  restorePropertySnapshot,
  setInstanceOverride,
  updateComponentMeta,
  validateLayerName,
  validatePageName,
} from '../packages/editor-core/src/index.js';
import { createEventBus } from '../apps/web/public/js/core/eventBus.js';
import { initModal } from '../apps/web/public/js/components/modal.js';
import { initLayersPanel } from '../apps/web/public/js/components/layersPanel.js';
import { initPagesPanel, commitPendingEditorSessions } from '../apps/web/public/js/components/pagesPanel.js';
import { initInspector } from '../apps/web/public/js/components/inspector.js';
import { initContextMenu } from '../apps/web/public/js/components/contextMenu.js';
import {
  bootstrapAdminClient,
  createAuthenticatedEditorProject,
  withIsolatedServer,
} from './helpers/testServer.js';

function getActivePage(state) {
  const doc = state.engine?.getDocument?.(state.documentId);
  return doc?.activePageId ? state.engine.getPage(doc.activePageId) : null;
}

function getPages(state) {
  const doc = state.engine?.getDocument?.(state.documentId);
  return doc?.pageIds?.map((pid) => state.engine.getPage(pid)).filter(Boolean) || [];
}

function getSelectedNodes(state) {
  return state.selectionEngine ? state.selectionEngine.getSelectedNodes() : [];
}

function getNodeIconId(type) {
  return `ico-${String(type).toLowerCase()}`;
}

class MockNode {}
class MockElement extends MockNode {
  constructor(tag = 'div', { className = '', dataset = {}, textContent = '', hidden = false } = {}) {
    super();
    this.tagName = tag.toUpperCase();
    this.className = className;
    this.dataset = { ...dataset };
    this.textContent = textContent;
    this.hidden = hidden;
    this.disabled = false;
    this.draggable = false;
    this.style = {};
    this.children = [];
    this.parentNode = null;
    this._listeners = new Map();
  }
  get classList() {
    const self = this;
    return {
      contains: (c) => self.className.split(/\s+/).filter(Boolean).includes(c),
      add: (c) => {
        if (!self.classList.contains(c)) self.className = `${self.className} ${c}`.trim();
      },
      remove: (c) => {
        self.className = self.className.split(/\s+/).filter((x) => x && x !== c).join(' ');
      },
      toggle: (c, force) => {
        const has = self.classList.contains(c);
        const shouldHave = force !== undefined ? Boolean(force) : !has;
        if (shouldHave) self.classList.add(c);
        else self.classList.remove(c);
        return shouldHave;
      },
    };
  }
  appendChild(child) {
    if (!child) return child;
    if (child._isFragment) {
      for (const fChild of [...child.children]) {
        this.appendChild(fChild);
      }
      child.children = [];
      return child;
    }
    child.parentNode = this;
    this.children.push(child);
    return child;
  }
  removeChild(child) {
    const idx = this.children.indexOf(child);
    if (idx >= 0) {
      this.children.splice(idx, 1);
      child.parentNode = null;
    }
    return child;
  }
  replaceChildren(...newChildren) {
    for (const c of [...this.children]) c.parentNode = null;
    this.children = [];
    for (const nc of newChildren) this.appendChild(nc);
  }
  remove() {
    if (this.parentNode) this.parentNode.removeChild(this);
  }
  setAttribute(k, v) {
    if (k === 'hidden') this.hidden = v !== null && v !== false;
    else if (k === 'disabled') this.disabled = Boolean(v);
    else if (k === 'aria-current') this.dataset.ariaCurrent = String(v);
    else if (k === 'aria-pressed') this.dataset.ariaPressed = String(v);
    else if (k === 'aria-expanded') this.dataset.ariaExpanded = String(v);
    else if (k === 'aria-checked') this.dataset.ariaChecked = String(v);
    else if (k === 'aria-label') this.dataset.ariaLabel = String(v);
  }
  getAttribute(k) {
    if (k === 'aria-current') return this.dataset.ariaCurrent || null;
    if (k === 'aria-pressed') return this.dataset.ariaPressed || null;
    if (k === 'aria-expanded') return this.dataset.ariaExpanded || null;
    return null;
  }
  removeAttribute(k) {
    if (k.startsWith('data-')) {
      const key = k.replace(/^data-/, '').replace(/-([a-z])/g, (_, c) => c.toUpperCase());
      delete this.dataset[key];
    }
  }
  focus() {}
  select() {}
  blur() {}
  addEventListener(type, fn) {
    if (!this._listeners.has(type)) this._listeners.set(type, []);
    this._listeners.get(type).push(fn);
  }
  removeEventListener(type, fn) {
    const list = this._listeners.get(type) || [];
    const idx = list.indexOf(fn);
    if (idx >= 0) list.splice(idx, 1);
  }
  dispatchEvent(event) {
    event.target = event.target || this;
    const list = this._listeners.get(event.type) || [];
    for (const fn of [...list]) fn(event);
  }
  click() {
    this.dispatchEvent({ type: 'click', target: this, preventDefault() {}, stopPropagation() {} });
  }
  getBoundingClientRect() {
    return { top: 0, left: 0, width: 200, height: 28 };
  }
  _matches(sel) {
    if (sel.startsWith('.')) return this.classList.contains(sel.slice(1));
    if (sel.startsWith('#')) return this.id === sel.slice(1);
    if (sel.startsWith('[') && sel.endsWith(']')) {
      const inside = sel.slice(1, -1);
      const eq = inside.indexOf('=');
      if (eq === -1) {
        const key = inside.replace(/^data-/, '').replace(/-([a-z])/g, (_, c) => c.toUpperCase());
        return this.dataset[key] !== undefined;
      }
      const rawAttr = inside.slice(0, eq);
      const val = inside.slice(eq + 1).replace(/^["']|["']$/g, '');
      const key = rawAttr.replace(/^data-/, '').replace(/-([a-z])/g, (_, c) => c.toUpperCase());
      return String(this.dataset[key]) === val;
    }
    return this.tagName.toLowerCase() === sel.toLowerCase();
  }
  closest(sel) {
    let cur = this;
    while (cur) {
      if (cur._matches && cur._matches(sel)) return cur;
      cur = cur.parentNode;
    }
    return null;
  }
  querySelectorAll(sel) {
    const out = [];
    const walk = (el) => {
      for (const c of el.children) {
        if (c._matches && c._matches(sel)) out.push(c);
        walk(c);
      }
    };
    walk(this);
    return out;
  }
  querySelector(sel) {
    return this.querySelectorAll(sel)[0] || null;
  }
}

test('Stage 14.2 Workstream A: Page operations, history commands, and two-pass duplicate cloning', () => {
  const engine = createDocumentEngine();
  const doc = engine.createDocument({ id: 'doc_14_2', name: 'Page Ops Test' });
  const page1 = engine.createPage(doc.id, { id: 'page_1', name: 'Page 1', setActive: true });
  const selectionEngine = createSelectionEngine({ documentEngine: engine, documentId: doc.id });
  const historyManager = createHistoryManager();

  // 1. Default naming sequences
  assert.equal(getNextDefaultPageName(['Page 1']), 'Page 2');
  assert.equal(getNextDefaultPageName(['Page 1', 'Page 2']), 'Page 3');
  assert.equal(getNextDefaultPageName(['Page 1', 'Page 5']), 'Page 6');
  assert.equal(getNextDuplicatePageName('Page 1', ['Page 1']), 'Page 1 (Copy)');
  assert.equal(getNextDuplicatePageName('Page 1', ['Page 1', 'Page 1 (Copy)']), 'Page 1 (Copy 2)');

  // 2. Page name validation
  assert.equal(validatePageName('').valid, false);
  assert.equal(validatePageName('   ').valid, false);
  assert.equal(validatePageName('Valid Name').valid, true);
  assert.equal(validatePageName('  Trimmed Name  ').name, 'Trimmed Name');

  // 3. createPageWithHistory + Undo/Redo
  const { page: page2 } = createPageWithHistory({
    documentEngine: engine,
    documentId: doc.id,
    setActive: true,
    historyManager,
    selectionEngine,
  });
  assert.ok(page2);
  assert.equal(page2.name, 'Page 2');
  assert.equal(engine.getDocument(doc.id).activePageId, page2.id);

  historyManager.undo();
  assert.equal(engine.getDocument(doc.id).activePageId, page1.id);
  assert.equal(engine.getPage(page2.id), null);

  historyManager.redo();
  assert.equal(engine.getDocument(doc.id).activePageId, page2.id);
  assert.ok(engine.getPage(page2.id));

  // 4. renamePageWithHistory + Undo/Redo
  renamePageWithHistory({
    documentEngine: engine,
    pageId: page2.id,
    name: 'Dashboard',
    historyManager,
  });
  assert.equal(engine.getPage(page2.id).name, 'Dashboard');

  historyManager.undo();
  assert.equal(engine.getPage(page2.id).name, 'Page 2');

  historyManager.redo();
  assert.equal(engine.getPage(page2.id).name, 'Dashboard');

  // 5. Build component & instance on page 2
  const rect = engine.createNode(page2.id, {
    type: NODE_TYPES.RECTANGLE,
    name: 'BtnBox',
    position: { x: 10, y: 10 },
    size: { width: 120, height: 40 },
    fills: [{ type: 'SOLID', color: '#10B981', opacity: 1, visible: true }],
  });
  const comp = createComponentFromSelection({
    documentEngine: engine,
    nodeIds: [rect.id],
    historyManager,
    selectionEngine,
  });
  const instOnP2 = createInstanceFromComponent({
    documentEngine: engine,
    componentId: comp.componentId,
    pageId: page2.id,
    position: { x: 200, y: 10 },
    historyManager,
    selectionEngine,
  }).instance;

  setInstanceOverride({
    documentEngine: engine,
    instanceId: instOnP2.id,
    path: rect.id,
    patch: { opacity: 0.8 },
    historyManager,
    selectionEngine,
  });

  // 6. duplicatePageWithHistory deep clones nodes & re-links componentIdMap + overrides.nodes
  const { page: page3 } = duplicatePageWithHistory({
    documentEngine: engine,
    documentId: doc.id,
    pageId: page2.id,
    setActive: true,
    historyManager,
    selectionEngine,
  });
  assert.ok(page3);
  assert.equal(page3.name, 'Dashboard (Copy)');
  assert.equal(engine.getDocument(doc.id).activePageId, page3.id);

  const p3Nodes = engine.flattenNodeTree(page3.id).map((e) => e.node);
  const p3Comp = p3Nodes.find((n) => n.type === NODE_TYPES.COMPONENT);
  const p3Inst = p3Nodes.find((n) => n.type === NODE_TYPES.INSTANCE);
  assert.ok(p3Comp);
  assert.ok(p3Inst);
  assert.notEqual(p3Comp.id, comp.component.id);
  assert.notEqual(p3Comp.componentId, comp.componentId);
  assert.equal(p3Inst.componentId, p3Comp.componentId, 'Duplicate page instance re-points to duplicate page component');

  // Verify overrides.nodes remapped to duplicate rect ID
  const p3Rect = p3Nodes.find((n) => n.type === NODE_TYPES.RECTANGLE);
  assert.ok(p3Rect);
  assert.deepEqual(p3Inst.overrides.nodes[p3Rect.id], { opacity: 0.8 });

  // Serialization check passes cleanly
  assert.doesNotThrow(() => engine.serializeDocument(doc.id));

  // 7. reorderPagesWithHistory
  reorderPagesWithHistory({
    documentEngine: engine,
    documentId: doc.id,
    orderedPageIds: [page3.id, page1.id, page2.id],
    historyManager,
  });
  assert.deepEqual(engine.getDocument(doc.id).pageIds, [page3.id, page1.id, page2.id]);
  historyManager.undo();
  assert.deepEqual(engine.getDocument(doc.id).pageIds, [page1.id, page2.id, page3.id]);
});

test('Stage 14.2 Workstream A: inspectPageDeletionImpact & deletePageSafely cross-page component protection', () => {
  const engine = createDocumentEngine();
  const doc = engine.createDocument({ id: 'doc_del_test', name: 'Safe Delete Test' });
  const page1 = engine.createPage(doc.id, { id: 'p1', name: 'Main Library', setActive: true });
  const page2 = engine.createPage(doc.id, { id: 'p2', name: 'Usage Page', setActive: false });
  const selectionEngine = createSelectionEngine({ documentEngine: engine, documentId: doc.id });
  const historyManager = createHistoryManager();

  // Create component on page 1
  const box = engine.createNode(page1.id, {
    type: NODE_TYPES.RECTANGLE,
    name: 'Card',
    position: { x: 0, y: 0 },
    size: { width: 200, height: 100 },
    fills: [{ type: 'SOLID', color: '#3B82F6', opacity: 1, visible: true }],
  });
  const comp = createComponentFromSelection({
    documentEngine: engine,
    nodeIds: [box.id],
    historyManager,
    selectionEngine,
  });

  // Create instance on page 2 referencing comp on page 1
  const instOnP2 = createInstanceFromComponent({
    documentEngine: engine,
    componentId: comp.componentId,
    pageId: page2.id,
    position: { x: 40, y: 40 },
    historyManager,
    selectionEngine,
  }).instance;

  // 1. Inspect deletion of page 1
  const impactP1 = inspectPageDeletionImpact({
    documentEngine: engine,
    documentId: doc.id,
    pageId: page1.id,
  });
  assert.equal(impactP1.canDelete, true);
  assert.equal(impactP1.hasExternalInstances, true);
  assert.equal(impactP1.componentImpact.externalInstances.length, 1);
  assert.equal(impactP1.componentImpact.externalInstances[0].id, instOnP2.id);

  // 2. Reject mode blocks deletion
  assert.throws(() => {
    deletePageSafely({
      documentEngine: engine,
      documentId: doc.id,
      pageId: page1.id,
      mode: 'reject',
      historyManager,
      selectionEngine,
    });
  }, /contains Main Component.*still used by/);

  // 3. Detach mode materializes surviving instances and deletes page 1
  const delResult = deletePageSafely({
    documentEngine: engine,
    documentId: doc.id,
    pageId: page1.id,
    mode: 'detach',
    historyManager,
    selectionEngine,
  });
  assert.equal(delResult.deleted, true);
  assert.equal(delResult.detachedCount, 1);
  assert.equal(engine.getPage(page1.id), null);
  assert.equal(engine.getDocument(doc.id).activePageId, page2.id);

  // Surviving instance on page 2 became an independent FRAME
  const surviving = engine.getNode(delResult.detachedIds[0]);
  assert.ok(surviving);
  assert.equal(surviving.type, NODE_TYPES.FRAME);
  assert.equal(engine.getNode(instOnP2.id), null);
  assert.doesNotThrow(() => engine.serializeDocument(doc.id));

  // 4. Undo restores page 1, restores Main Component, and re-links instance!
  historyManager.undo();
  assert.ok(engine.getPage(page1.id));
  assert.equal(engine.getNode(delResult.detachedIds[0]), null);
  const restoredInst = engine.getNode(instOnP2.id);
  assert.equal(restoredInst.type, NODE_TYPES.INSTANCE);
  assert.equal(restoredInst.componentId, comp.componentId);

  // 5. Single remaining page cannot be deleted
  engine.deletePage(page2.id);
  const lastImpact = inspectPageDeletionImpact({
    documentEngine: engine,
    documentId: doc.id,
    pageId: page1.id,
  });
  assert.equal(lastImpact.canDelete, false);
  assert.match(lastImpact.cannotDeleteReason, /last remaining page/);
});

test('Stage 14.2 Workstream B: Context-sensitive Right Inspector section visibility', () => {
  const engine = createDocumentEngine();
  const doc = engine.createDocument({ id: 'doc_inspector', name: 'Inspector Test' });
  const page = engine.createPage(doc.id, { id: 'p_main', name: 'Main Page', setActive: true });
  const selectionEngine = createSelectionEngine({ documentEngine: engine, documentId: doc.id });
  const bus = createEventBus();

  const state = {
    engine,
    documentId: doc.id,
    selectionEngine,
  };

  // Mock Inspector DOM
  const makeSec = (id, hidden = true) => new MockElement('div', { dataset: { sectionId: id }, hidden });
  const sections = {
    'page-bg': makeSec('page-bg', false),
    position: makeSec('position', true),
    component: makeSec('component', true),
    dimensions: makeSec('dimensions', true),
    constraints: makeSec('constraints', true),
    appearance: makeSec('appearance', true),
    fill: makeSec('fill', true),
    stroke: makeSec('stroke', true),
    graphics: makeSec('graphics', true),
    effects: makeSec('effects', true),
    export: makeSec('export', true),
  };

  const posBody = new MockElement('div', { className: 'panel-section-body' });
  sections.position.appendChild(posBody);

  const prevDoc = globalThis.document;
  globalThis.document = {
    querySelector: (sel) => {
      const secMatch = sel.match(/\[data-section-id="([^"]+)"\]/);
      if (secMatch) return sections[secMatch[1]] || null;
      return null;
    },
    querySelectorAll: (sel) => {
      if (sel === '[data-section-id]') return Object.values(sections);
      return [];
    },
  };

  try {
    const inspector = initInspector({
      state,
      bus,
      propertyOps: {
        getSharedPropertyState(nodes, prop, eng) {
          return getSharedPropertyState(nodes, prop, eng);
        },
        getPrimaryStroke(node) {
          return getPrimaryStroke(node);
        },
        formatPropertyNumber,
        parseFiniteInput,
        MIXED_VALUE,
      },
      getActivePage,
      getSelectedNodes,
    });

    // 1. Zero selection: ONLY page-bg visible, position & all others hidden
    selectionEngine.clear();
    inspector.sync();
    assert.equal(sections['page-bg'].hidden, false, 'page-bg visible on empty selection');
    assert.equal(sections.position.hidden, true, 'position hidden on empty selection');
    assert.equal(sections.dimensions.hidden, true, 'dimensions hidden on empty selection');
    assert.equal(sections.fill.hidden, true, 'fill hidden on empty selection');
    assert.equal(sections.stroke.hidden, true, 'stroke hidden on empty selection');
    assert.equal(sections.graphics.hidden, true, 'graphics hidden on empty selection');
    assert.equal(sections.component.hidden, true, 'component hidden on empty selection');
    assert.equal(sections.constraints.hidden, true, 'placeholder constraints hidden');
    assert.equal(sections.effects.hidden, true, 'placeholder effects hidden');
    assert.equal(sections.export.hidden, true, 'placeholder export hidden');

    // 2. RECTANGLE selection: position, dimensions, appearance, fill, stroke, graphics visible; component & text hidden
    const rect = engine.createNode(page.id, {
      type: NODE_TYPES.RECTANGLE,
      name: 'Rect 1',
      position: { x: 0, y: 0 },
      size: { width: 100, height: 100 },
      fills: [{ type: 'SOLID', color: '#FF0000', opacity: 1, visible: true }],
      strokes: [{ type: 'SOLID', color: '#000000', width: 1, opacity: 1, visible: true }],
    });
    selectionEngine.select(rect.id);
    inspector.sync();
    assert.equal(sections['page-bg'].hidden, true, 'page-bg hidden when node selected');
    assert.equal(sections.position.hidden, false, 'position visible on node selection');
    assert.equal(sections.dimensions.hidden, false);
    assert.equal(sections.appearance.hidden, false);
    assert.equal(sections.fill.hidden, false);
    assert.equal(sections.stroke.hidden, false);
    assert.equal(sections.graphics.hidden, false, 'graphics visible for single rectangle');
    assert.equal(sections.component.hidden, true, 'component hidden for plain rectangle');
    assert.equal(sections.constraints.hidden, true);
    assert.equal(sections.effects.hidden, true);

    // 3. LINE selection: fill is hidden, stroke is visible, graphics is hidden
    const line = engine.createNode(page.id, {
      type: NODE_TYPES.LINE,
      name: 'Line 1',
      position: { x: 0, y: 0 },
      size: { width: 100, height: 0 },
      strokes: [{ type: 'SOLID', color: '#000000', width: 2, opacity: 1, visible: true }],
    });
    selectionEngine.select(line.id);
    inspector.sync();
    assert.equal(sections.fill.hidden, true, 'fill hidden for line');
    assert.equal(sections.stroke.hidden, false, 'stroke visible for line');
    assert.equal(sections.graphics.hidden, true, 'graphics hidden for line');

    // 4. TEXT selection: fill is visible, stroke is hidden, graphics is hidden
    const text = engine.createNode(page.id, {
      type: NODE_TYPES.TEXT,
      name: 'Text 1',
      position: { x: 0, y: 0 },
      size: { width: 80, height: 20 },
      text: { characters: 'Hello' },
      fills: [{ type: 'SOLID', color: '#111827', opacity: 1, visible: true }],
    });
    selectionEngine.select(text.id);
    inspector.sync();
    assert.equal(sections.fill.hidden, false, 'fill visible for text');
    assert.equal(sections.stroke.hidden, true, 'stroke hidden for text');
    assert.equal(sections.graphics.hidden, true, 'graphics hidden for text');

    // 5. COMPONENT selection: component section visible
    const comp = createComponentFromSelection({
      documentEngine: engine,
      nodeIds: [rect.id],
      selectionEngine,
    });
    selectionEngine.select(comp.component.id);
    inspector.sync();
    assert.equal(sections.component.hidden, false, 'component section visible for Component');

    // 6. Multi-selection of 2 rectangles: graphics visible (boolean eligible)
    const rect2 = engine.createNode(page.id, {
      type: NODE_TYPES.RECTANGLE,
      name: 'Rect 2',
      position: { x: 50, y: 50 },
      size: { width: 80, height: 80 },
    });
    selectionEngine.select(rect2.id);
    selectionEngine.toggle(rect.id);
    inspector.sync();
    assert.equal(sections.graphics.hidden, false, 'graphics visible for 2 rectangles');

    // 7. Multi-selection of rectangle + text: graphics hidden (not boolean eligible)
    selectionEngine.select(rect2.id);
    selectionEngine.toggle(text.id);
    inspector.sync();
    assert.equal(sections.graphics.hidden, true, 'graphics hidden when text is included in multi-selection');
  } finally {
    globalThis.document = prevDoc;
  }
});

test('Stage 14.2 Workstream C & D: Navigation vertical rail, collapse all layers, and SSR header badges removed', async () => {
  const root = path.resolve(process.cwd());

  // 1. Tool-rail template check: order Files -> Agent -> HTML
  const railSrc = await readFile(path.join(root, 'apps/web/views/partials/tool-rail.ejs'), 'utf8');
  const filesIdx = railSrc.indexOf('data-leftnav-tab="file"');
  const agentIdx = railSrc.indexOf('data-leftnav-tab="agent"');
  const htmlIdx = railSrc.indexOf('data-leftnav-tab="html-to-design"');
  assert.ok(filesIdx >= 0 && agentIdx >= 0 && htmlIdx >= 0);
  assert.ok(filesIdx < agentIdx && agentIdx < htmlIdx, 'Left rail vertical order must be Files -> Agent -> HTML');
  assert.match(railSrc, /Files<\/span>/, 'First rail tab label is Files');

  // 2. Header badges [data-field="page-count"] and [data-field="layer-count"] completely removed
  const sidebarSrc = await readFile(path.join(root, 'apps/web/views/partials/left-sidebar.ejs'), 'utf8');
  assert.equal(sidebarSrc.includes('data-field="page-count"'), false, 'page-count badge removed from SSR template');
  assert.equal(sidebarSrc.includes('data-field="layer-count"'), false, 'layer-count badge removed from SSR template');
  assert.ok(sidebarSrc.includes('data-action="toggle-page-search"'), 'Search toggle button present in Pages header');
  assert.ok(sidebarSrc.includes('data-action="add-page"'), 'Add page button present in Pages header');
  assert.ok(sidebarSrc.includes('data-action="collapse-all-layers"'), 'Collapse all layers button present in Layers header');

  // 3. Collapse All Layers button logic in layersPanel
  const engine = createDocumentEngine();
  const doc = engine.createDocument({ id: 'doc_collapse', name: 'Collapse Test' });
  const page = engine.createPage(doc.id, { id: 'p_col', name: 'Page 1', setActive: true });
  const frame = engine.createNode(page.id, {
    type: NODE_TYPES.FRAME,
    name: 'Frame 1',
    position: { x: 0, y: 0 },
    size: { width: 300, height: 200 },
  });
  const innerRect = engine.createNode(page.id, {
    type: NODE_TYPES.RECTANGLE,
    name: 'Inner Box',
    parentId: frame.id,
    position: { x: 10, y: 10 },
    size: { width: 80, height: 40 },
  });

  const bus = createEventBus();
  const state = {
    engine,
    documentId: doc.id,
    expandedIds: new Set(),
  };

  const collapseAllBtn = new MockElement('button', { dataset: { action: 'collapse-all-layers' }, hidden: true });
  const layersTreeEl = new MockElement('div', { dataset: { layersTree: '' } });

  const prevDoc = globalThis.document;
  globalThis.document = {
    querySelector: (sel) => {
      if (sel === '[data-action="collapse-all-layers"]') return collapseAllBtn;
      if (sel === '[data-layers-tree]') return layersTreeEl;
      return null;
    },
    createElement: (tag) => new MockElement(tag),
    createElementNS: (_, tag) => new MockElement(tag),
    createDocumentFragment: () => {
      const f = new MockElement('#frag');
      f._isFragment = true;
      return f;
    },
  };

  try {
    const layersPanel = initLayersPanel({
      state,
      bus,
      getActivePage,
      getNodeIconId,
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

    layersPanel.renderTree();
    // 0 nodes expanded on active page -> collapseAllBtn strictly hidden
    assert.equal(collapseAllBtn.hidden, true, 'Collapse all button hidden when 0 containers expanded');

    // Expand frame -> button becomes visible
    layersPanel.toggleExpand(frame.id);
    assert.equal(state.expandedIds.has(frame.id), true);
    assert.equal(collapseAllBtn.hidden, false, 'Collapse all button visible when container is expanded');

    // Click collapse all -> collapses frame on active page without affecting selection or history
    layersPanel.collapseAllLayers();
    assert.equal(state.expandedIds.has(frame.id), false, 'Frame collapsed');
    assert.equal(collapseAllBtn.hidden, true, 'Collapse all button hidden after all collapsed');
  } finally {
    globalThis.document = prevDoc;
  }
});

test('Stage 14.2 Isolated Server & DB Persistence: multi-page lifecycle round-trip', async () => {
  await withIsolatedServer(async ({ baseUrl }) => {
    const admin = await bootstrapAdminClient(baseUrl);
    const project = await createAuthenticatedEditorProject(admin, { title: 'Stage 14.2 MultiPage', template: 'blank' });

    // 1. Fetch initial document
    const getRes = await admin.getHtml(project.editorUrl);
    assert.equal(getRes.res.status, 200);
    const docMatch = getRes.text.match(/<script id="hf-frame-initial-document" type="application\/json">([\s\S]*?)<\/script>/);
    const initialSnapshot = JSON.parse(docMatch[1]);
    const engine = createDocumentEngine();
    const { document: doc, pages } = engine.deserializeDocument(initialSnapshot);
    const page1Id = pages[0].id;

    // 2. Add Page 2 (Dashboard), Page 3 (Settings), set Page 2 active, reorder to [page2, page1, page3]
    const p2 = engine.createPage(doc.id, { id: 'page_test_p2', name: 'Dashboard', setActive: true });
    const p3 = engine.createPage(doc.id, { id: 'page_test_p3', name: 'Settings' });
    engine.reorderPages(doc.id, [p2.id, page1Id, p3.id]);

    const putRes = await admin.apiJson(`/api/projects/${encodeURIComponent(project.id)}/document`, {
      method: 'PUT',
      json: {
        expectedRevision: 1,
        snapshot: JSON.parse(engine.serializeDocument(doc.id)),
      },
    });
    assert.equal(putRes.res.status, 200);

    // 3. Reload from server and verify sort_order & active_page_id in DB
    const reloadRes = await admin.getHtml(project.editorUrl);
    assert.equal(reloadRes.res.status, 200);
    const reloadMatch = reloadRes.text.match(/<script id="hf-frame-initial-document" type="application\/json">([\s\S]*?)<\/script>/);
    const reloadEngine = createDocumentEngine();
    const { document: reloadDoc } = reloadEngine.deserializeDocument(JSON.parse(reloadMatch[1]));
    assert.equal(reloadDoc.activePageId, p2.id);
    assert.deepEqual(reloadDoc.pageIds, [p2.id, page1Id, p3.id]);
    assert.equal(reloadEngine.getPage(p2.id).name, 'Dashboard');
    assert.equal(reloadEngine.getPage(p3.id).name, 'Settings');
  });
});
