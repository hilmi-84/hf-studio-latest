import test from 'node:test';
import assert from 'node:assert/strict';
import {
  NODE_TYPES,
  createDocumentEngine,
} from '../packages/document-engine/src/index.js';
import {
  ComponentOperationError,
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
  createSelectionEngine,
  deleteComponentSafely,
  deleteLayersSafely,
  detachInstance,
  executeLayerDrop,
  filterRootNodeIds,
  formatPropertyNumber,
  getNodeProperty,
  getNodeSiblingIndex,
  getPrimaryStroke,
  getSharedPropertyState,
  inspectLayerDeletionImpact,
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
  resetInstanceOverride,
  restorePropertySnapshot,
  setInstanceOverride,
  updateComponentMeta,
  validateLayerName,
} from '../packages/editor-core/src/index.js';
import { flattenResolvedInstanceChildren } from '../packages/document-engine/src/index.js';
import { createEventBus } from '../apps/web/public/js/core/eventBus.js';
import { initModal } from '../apps/web/public/js/components/modal.js';
import { initLayersPanel } from '../apps/web/public/js/components/layersPanel.js';
import { initInspector } from '../apps/web/public/js/components/inspector.js';
import { initComponentInspector } from '../apps/web/public/js/components/componentInspector.js';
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

function getSelectedNodes(state) {
  return state.selectionEngine ? state.selectionEngine.getSelectedNodes() : [];
}

function getNodeIconId(type) {
  if (type === NODE_TYPES.COMPONENT) return 'ico-component';
  if (type === NODE_TYPES.INSTANCE) return 'ico-instance';
  if (type === NODE_TYPES.FRAME) return 'ico-frame';
  return 'ico-rect';
}

function makeEditorContext(title = 'Stage 14.1 Doc') {
  const engine = createDocumentEngine();
  const doc = engine.createDocument({ name: title });
  const page = engine.createPage(doc.id, { name: 'Page 1' });
  const selectionEngine = createSelectionEngine({ documentEngine: engine, documentId: doc.id });
  const historyManager = createHistoryManager({
    getSelection: () => selectionEngine.getSelectedNodeIds(),
    restoreSelection: (ids) => selectionEngine.selectMultiple(ids),
  });
  selectionEngine.setHistoryManager(historyManager);
  return { engine, doc, page, selectionEngine, historyManager };
}

class MockClassList {
  constructor(el) {
    this.el = el;
    this.set = new Set();
  }
  add(...names) {
    for (const n of names) {
      if (n) this.set.add(n);
    }
  }
  remove(...names) {
    for (const n of names) this.set.delete(n);
  }
  toggle(name, force) {
    if (force === true) {
      this.set.add(name);
      return true;
    }
    if (force === false) {
      this.set.delete(name);
      return false;
    }
    if (this.set.has(name)) {
      this.set.delete(name);
      return false;
    }
    this.set.add(name);
    return true;
  }
  contains(name) {
    return this.set.has(name);
  }
}

class MockElement {
  constructor(tagName = 'div', attrs = {}) {
    this.tagName = tagName.toUpperCase();
    this.children = [];
    this.parentElement = null;
    this.attributes = new Map();
    this.dataset = new Proxy({}, {
      get: (_target, prop) => {
        if (typeof prop !== 'string') return undefined;
        const kebab = prop.replace(/[A-Z]/g, (m) => `-${m.toLowerCase()}`);
        return this.attributes.has(`data-${kebab}`) ? this.attributes.get(`data-${kebab}`) : undefined;
      },
      set: (_target, prop, value) => {
        if (typeof prop === 'string') {
          const kebab = prop.replace(/[A-Z]/g, (m) => `-${m.toLowerCase()}`);
          this.attributes.set(`data-${kebab}`, String(value));
        }
        return true;
      },
      deleteProperty: (_target, prop) => {
        if (typeof prop === 'string') {
          const kebab = prop.replace(/[A-Z]/g, (m) => `-${m.toLowerCase()}`);
          this.attributes.delete(`data-${kebab}`);
        }
        return true;
      },
      ownKeys: () => {
        const keys = [];
        for (const k of this.attributes.keys()) {
          if (k.startsWith('data-')) {
            keys.push(k.slice(5).replace(/-([a-z])/g, (_, ch) => ch.toUpperCase()));
          }
        }
        return keys;
      },
      getOwnPropertyDescriptor: () => ({ enumerable: true, configurable: true }),
    });
    this.listeners = new Map();
    this.classList = new MockClassList(this);
    this.style = {};
    this.hidden = false;
    this.disabled = false;
    this.value = '';
    this.checked = false;
    this.indeterminate = false;
    this._textContent = '';

    for (const [k, v] of Object.entries(attrs)) {
      if (k === 'className') {
        for (const cls of String(v).split(/\s+/).filter(Boolean)) this.classList.add(cls);
      } else if (k === 'textContent') {
        this._textContent = String(v);
      } else if (k === 'hidden') {
        this.hidden = Boolean(v);
      } else if (k === 'disabled') {
        this.disabled = Boolean(v);
      } else if (k === 'dataset') {
        for (const [dk, dv] of Object.entries(v)) {
          this.dataset[dk] = dv;
        }
      } else {
        this.setAttribute(k, v);
      }
    }
  }
  get textContent() {
    if (this.children.length === 0) return this._textContent;
    return this._textContent + this.children.map((c) => c.textContent).join('');
  }
  set textContent(val) {
    this._textContent = String(val ?? '');
    if (this.children.length > 0) this.children = [];
  }
  appendChild(child) {
    child.parentElement = this;
    this.children.push(child);
    return child;
  }
  replaceChildren(...nodes) {
    for (const c of this.children) c.parentElement = null;
    this.children = [];
    this._textContent = '';
    for (const n of nodes) {
      if (n) this.appendChild(n);
    }
  }
  setAttribute(name, val) {
    this.attributes.set(name, String(val));
    if (name === 'class') {
      this.classList.set = new Set(String(val).split(/\s+/).filter(Boolean));
    } else if (name === 'hidden') {
      this.hidden = val !== 'false' && val !== false;
    } else if (name === 'disabled') {
      this.disabled = val !== 'false' && val !== false;
    }
  }
  getAttribute(name) {
    return this.attributes.has(name) ? this.attributes.get(name) : null;
  }
  removeAttribute(name) {
    this.attributes.delete(name);
    if (name === 'hidden') this.hidden = false;
    if (name === 'disabled') this.disabled = false;
  }
  addEventListener(type, fn) {
    if (!this.listeners.has(type)) this.listeners.set(type, new Set());
    this.listeners.get(type).add(fn);
  }
  removeEventListener(type, fn) {
    this.listeners.get(type)?.delete(fn);
  }
  dispatchEvent(event) {
    event.target = event.target || this;
    event.currentTarget = this;
    event.preventDefault = event.preventDefault || (() => {});
    event.stopPropagation = event.stopPropagation || (() => {});
    let cur = this;
    let reachedBody = false;
    while (cur) {
      if (cur === globalThis.document?.body) reachedBody = true;
      const set = cur.listeners.get(event.type);
      if (set) {
        for (const fn of [...set]) fn(event);
      }
      cur = cur.parentElement;
    }
    if (reachedBody && globalThis.document?.dispatchDocEvent) {
      globalThis.document.dispatchDocEvent(event);
    }
  }
  click() {
    if (this.disabled) return;
    this.dispatchEvent({ type: 'click', target: this });
  }
  focus() {
    if (globalThis.document) globalThis.document.activeElement = this;
  }
  getBoundingClientRect() {
    return { left: 0, top: 0, width: 200, height: 280 };
  }
  contains(node) {
    let cur = node;
    while (cur) {
      if (cur === this) return true;
      cur = cur.parentElement;
    }
    return false;
  }
  matches(selector) {
    return String(selector)
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
      .some((sel) => matchCompoundSelector(this, sel));
  }
  closest(selector) {
    let cur = this;
    while (cur) {
      if (cur.matches(selector)) return cur;
      cur = cur.parentElement;
    }
    return null;
  }
  querySelectorAll(selector) {
    const out = [];
    const parts = String(selector).split(',').map((s) => s.trim()).filter(Boolean);
    const visit = (node) => {
      for (const child of node.children) {
        if (parts.some((sel) => matchSelectorChain(child, sel))) out.push(child);
        visit(child);
      }
    };
    visit(this);
    return out;
  }
  querySelector(selector) {
    return this.querySelectorAll(selector)[0] || null;
  }
}

function matchCompoundSelector(el, sel) {
  let rest = sel.trim();
  const notMatch = rest.match(/:not\(([^)]+)\)/);
  let negated = null;
  if (notMatch) {
    negated = notMatch[1];
    rest = rest.replace(notMatch[0], '');
  }
  const attrRegex = /\[([^\]=]+)(?:="([^"]*)")?\]/g;
  const attrs = [];
  rest = rest.replace(attrRegex, (_, k, v) => {
    attrs.push({ k, v });
    return '';
  });
  const classMatches = rest.match(/\.[a-zA-Z0-9_-]+/g) || [];
  rest = rest.replace(/\.[a-zA-Z0-9_-]+/g, '');
  const tag = rest.trim().toUpperCase();
  if (tag && el.tagName !== tag) return false;
  for (const cls of classMatches) {
    if (!el.classList.contains(cls.slice(1))) return false;
  }
  for (const { k, v } of attrs) {
    if (k === 'disabled') {
      if (!el.disabled) return false;
      continue;
    }
    const actual = el.getAttribute(k);
    if (actual === null) return false;
    if (v !== undefined && actual !== v) return false;
  }
  if (negated === ':disabled' && el.disabled) return false;
  return true;
}

function matchSelectorChain(el, sel) {
  const parts = sel.split(/\s+/).filter(Boolean);
  if (parts.length === 0) return false;
  if (!matchCompoundSelector(el, parts[parts.length - 1])) return false;
  let cur = el.parentElement;
  for (let i = parts.length - 2; i >= 0; i -= 1) {
    while (cur && !matchCompoundSelector(cur, parts[i])) {
      cur = cur.parentElement;
    }
    if (!cur) return false;
    cur = cur.parentElement;
  }
  return true;
}

function createEditorDomFixture() {
  const docRoot = new MockElement('div', { className: 'editor-shell' });
  const listeners = new Map();
  const winListeners = new Map();

  // Modal
  const modalBackdrop = new MockElement('div', { className: 'hf-fig-modal-backdrop', dataset: { component: 'modal' }, hidden: true });
  const modalBox = new MockElement('div', { className: 'hf-fig-modal' });
  const modalTitle = new MockElement('h2', { dataset: { modalTitle: '' } });
  const modalCloseTop = new MockElement('button', { dataset: { modalClose: '' } });
  const modalBody = new MockElement('div', { dataset: { modalBody: '' } });
  const modalFooter = new MockElement('div', { className: 'hf-fig-modal-footer' });
  const modalCancel = new MockElement('button', { dataset: { modalCancel: '' }, hidden: true });
  const modalConfirm = new MockElement('button', { dataset: { modalConfirm: '' }, hidden: true });
  const modalCloseFoot = new MockElement('button', { dataset: { modalClose: '' } });
  modalFooter.appendChild(modalCancel);
  modalFooter.appendChild(modalConfirm);
  modalFooter.appendChild(modalCloseFoot);
  modalBox.appendChild(modalTitle);
  modalBox.appendChild(modalCloseTop);
  modalBox.appendChild(modalBody);
  modalBox.appendChild(modalFooter);
  modalBackdrop.appendChild(modalBox);
  docRoot.appendChild(modalBackdrop);

  // Left sidebar (Pages + unified Layers — zero sidebar-components-section)
  const sidebar = new MockElement('aside', { dataset: { component: 'left-sidebar' } });
  const pageCount = new MockElement('span', { dataset: { field: 'page-count' } });
  const pagesList = new MockElement('div', { dataset: { pagesList: '' } });
  const layerCount = new MockElement('span', { dataset: { field: 'layer-count' } });
  const layersTree = new MockElement('div', { className: 'layers-scroll', dataset: { layersTree: '' } });
  sidebar.appendChild(pageCount);
  sidebar.appendChild(pagesList);
  sidebar.appendChild(layerCount);
  sidebar.appendChild(layersTree);
  docRoot.appendChild(sidebar);

  // Right Inspector sections
  const inspector = new MockElement('aside', { dataset: { component: 'right-inspector' } });
  const makeSection = (sectionId, { title = sectionId, bodyChild = null, initiallyHidden = false, selectionHeader = false } = {}) => {
    const sec = new MockElement('div', { className: 'panel-section', dataset: { component: 'panel-section', sectionId }, hidden: initiallyHidden });
    const head = new MockElement('div', { className: 'panel-section-head' });
    if (selectionHeader) {
      const ico = new MockElement('svg', { dataset: { field: 'selected-node-icon' }, hidden: true });
      ico.appendChild(new MockElement('use', { href: '#ico-component' }));
      head.appendChild(ico);
      const lbl = new MockElement('span', { className: 'panel-section-title', dataset: { field: 'selected-node-label' }, textContent: title });
      head.appendChild(lbl);
      const createBtn = new MockElement('button', { dataset: { action: 'comp-create-header' }, hidden: true });
      head.appendChild(createBtn);
    } else {
      head.appendChild(new MockElement('span', { className: 'panel-section-title', textContent: title }));
    }
    const body = new MockElement('div', { className: 'panel-section-body' });
    if (bodyChild) body.appendChild(bodyChild);
    sec.appendChild(head);
    sec.appendChild(body);
    inspector.appendChild(sec);
    return { sec, head, body };
  };

  makeSection('position', { title: 'Position', selectionHeader: true });

  const compRoot = new MockElement('div', { dataset: { componentInspector: '' } });
  const mainBlock = new MockElement('div', { dataset: { compState: 'main' }, hidden: true });
  mainBlock.appendChild(new MockElement('span', { dataset: { compInstanceCount: '' } }));
  mainBlock.appendChild(new MockElement('div', { dataset: { compIdDisplay: '' } }));
  mainBlock.appendChild(new MockElement('input', { dataset: { compDescriptionInput: '' } }));
  mainBlock.appendChild(new MockElement('button', { dataset: { action: 'comp-insert-instance' } }));
  mainBlock.appendChild(new MockElement('button', { dataset: { action: 'comp-delete-request' } }));

  const instBlock = new MockElement('div', { dataset: { compState: 'instance' }, hidden: true });
  instBlock.appendChild(new MockElement('span', { dataset: { compMainName: '' } }));
  instBlock.appendChild(new MockElement('span', { dataset: { compOverrideCount: '' } }));
  instBlock.appendChild(new MockElement('p', { dataset: { compMissingNote: '' }, hidden: true }));
  instBlock.appendChild(new MockElement('button', { dataset: { action: 'comp-go-main' } }));
  instBlock.appendChild(new MockElement('button', { dataset: { action: 'comp-detach' } }));
  instBlock.appendChild(new MockElement('button', { dataset: { action: 'comp-reset-all' }, disabled: true }));
  const innerBlock = new MockElement('div', { dataset: { compInnerBlock: '' }, hidden: true });
  const targetSelect = new MockElement('select', { dataset: { compTargetSelect: '' } });
  const ovrEditor = new MockElement('div', { dataset: { compOverrideEditor: '' }, hidden: true });
  ovrEditor.appendChild(new MockElement('input', { dataset: { compOvrName: '' } }));
  const ovrTextRow = new MockElement('div', { dataset: { compOvrTextRow: '' }, hidden: true });
  ovrTextRow.appendChild(new MockElement('input', { dataset: { compOvrText: '' } }));
  ovrEditor.appendChild(ovrTextRow);
  ovrEditor.appendChild(new MockElement('input', { dataset: { compOvrFill: '' } }));
  ovrEditor.appendChild(new MockElement('input', { dataset: { compOvrOpacity: '' } }));
  ovrEditor.appendChild(new MockElement('button', { dataset: { action: 'comp-apply-override' } }));
  ovrEditor.appendChild(new MockElement('button', { dataset: { action: 'comp-reset-target' } }));
  innerBlock.appendChild(targetSelect);
  innerBlock.appendChild(ovrEditor);
  instBlock.appendChild(innerBlock);
  const activeList = new MockElement('div', { dataset: { compActiveList: '' }, hidden: true });
  activeList.appendChild(new MockElement('div', { dataset: { compOverrideChips: '' } }));
  instBlock.appendChild(activeList);

  compRoot.appendChild(mainBlock);
  compRoot.appendChild(instBlock);
  makeSection('component', { title: 'Component', bodyChild: compRoot, initiallyHidden: true });
  makeSection('page-bg', { title: 'Page Background', initiallyHidden: true });
  for (const id of ['dimensions', 'constraints', 'appearance', 'fill', 'stroke', 'graphics', 'effects', 'export']) {
    makeSection(id, { title: id });
  }
  docRoot.appendChild(inspector);

  // Context Menu
  const contextMenu = new MockElement('div', { className: 'context-menu', dataset: { component: 'context-menu' }, hidden: true });
  const addMenuItem = (action, extra = {}) => {
    const item = new MockElement('button', { role: 'menuitem', dataset: { contextAction: action, ...extra } });
    contextMenu.appendChild(item);
    return item;
  };
  addMenuItem('delete', { requiresNode: 'true' });
  const compSep = new MockElement('div', { role: 'separator', dataset: { contextSeparator: 'component' } });
  contextMenu.appendChild(compSep);
  addMenuItem('create-component', { requiresNode: 'true' });
  addMenuItem('create-instance', { requiresComponent: 'true' });
  addMenuItem('go-to-main', { requiresInstance: 'true' });
  addMenuItem('reset-overrides', { requiresInstance: 'true' });
  addMenuItem('detach-instance', { requiresInstance: 'true' });
  docRoot.appendChild(contextMenu);

  const canvasViewport = new MockElement('div', { dataset: { component: 'canvas-viewport' } });
  canvasViewport.appendChild(new MockElement('div', { dataset: { canvasSurface: '' } }));
  docRoot.appendChild(canvasViewport);

  const prevDoc = globalThis.document;
  const prevWin = globalThis.window;
  const prevElement = globalThis.Element;
  const prevNode = globalThis.Node;

  globalThis.Element = MockElement;
  globalThis.Node = MockElement;
  globalThis.document = {
    activeElement: null,
    body: docRoot,
    createElement: (tag) => new MockElement(tag),
    createElementNS: (_ns, tag) => new MockElement(tag),
    querySelector: (sel) => docRoot.querySelector(sel),
    querySelectorAll: (sel) => docRoot.querySelectorAll(sel),
    addEventListener: (t, fn) => {
      if (!listeners.has(t)) listeners.set(t, new Set());
      listeners.get(t).add(fn);
    },
    removeEventListener: (t, fn) => listeners.get(t)?.delete(fn),
    dispatchDocEvent: (event) => {
      for (const fn of [...(listeners.get(event.type) || [])]) fn(event);
    },
  };
  globalThis.window = {
    innerWidth: 1280,
    innerHeight: 800,
    addEventListener: (t, fn) => {
      if (!winListeners.has(t)) winListeners.set(t, new Set());
      winListeners.get(t).add(fn);
    },
    removeEventListener: (t, fn) => winListeners.get(t)?.delete(fn),
  };

  return {
    docRoot,
    modalBackdrop,
    modalTitle,
    modalBody,
    modalCancel,
    modalConfirm,
    pagesList,
    layersTree,
    inspector,
    contextMenu,
    canvasViewport,
    cleanup() {
      globalThis.document = prevDoc;
      globalThis.window = prevWin;
      globalThis.Element = prevElement;
      globalThis.Node = prevNode;
    },
  };
}

function buildAppOps() {
  return {
    propertyOps: {
      MIXED_VALUE,
      applyPropertyUpdate,
      capturePropertySnapshot,
      computeScrubbedValue,
      formatPropertyNumber,
      getNodeProperty,
      getPrimaryStroke,
      getSharedPropertyState,
      parseFiniteInput,
      restorePropertySnapshot,
    },
    historyOps: {
      captureNodePatchSnapshots,
      capturePagePatchSnapshot,
      captureSubtreeSnapshot,
      convertPropertySnapshotToPatches,
      filterRootNodeIds,
      getNodeSiblingIndex,
      recordCreateNode,
      recordDeletedSubtrees,
      recordDuplicateNode,
      recordHierarchyChange,
      recordNodePatchIfChanged,
      recordPagePatchIfChanged,
    },
    componentOps: {
      countInstanceOverrides,
      createComponentFromSelection,
      createInstanceFromComponent,
      deleteComponentSafely,
      deleteLayersSafely,
      detachInstance,
      flattenResolvedInstanceChildren,
      inspectLayerDeletionImpact,
      resetInstanceOverride,
      setInstanceOverride,
      updateComponentMeta,
    },
  };
}

test('Stage 14.1 (1-6): Lifecycle delete scenarios — Instance, unused Main, in-use Main Confirm/Cancel, Cross-page Multi-instance & Undo/Redo', () => {
  const { engine, doc, page, selectionEngine, historyManager } = makeEditorContext();
  const page2 = engine.createPage(doc.id, { name: 'Page 2' });
  engine.setActivePage(doc.id, page.id);

  const btnFrame = engine.createNode(page.id, {
    type: NODE_TYPES.FRAME,
    name: 'Button',
    position: { x: 40, y: 40 },
    size: { width: 160, height: 48 },
    fills: [{ type: 'SOLID', color: '#0D99FF', opacity: 1, visible: true }],
  });
  const btnLabel = engine.createNode(page.id, {
    type: NODE_TYPES.TEXT,
    name: 'Label',
    parentId: btnFrame.id,
    position: { x: 56, y: 52 },
    size: { width: 100, height: 24 },
    text: { characters: 'Save' },
    fills: [{ type: 'SOLID', color: '#FFFFFF', opacity: 1, visible: true }],
  });
  const { component, componentId } = createComponentFromSelection({
    documentEngine: engine,
    nodeIds: [btnFrame.id],
    historyManager,
    selectionEngine,
  });

  // Unused Main Component deletes cleanly without Serialize Error + Undo restores intact
  const soloFrame = engine.createNode(page.id, {
    type: NODE_TYPES.FRAME,
    name: 'UnusedCard',
    position: { x: 300, y: 40 },
    size: { width: 120, height: 80 },
  });
  const unusedComp = createComponentFromSelection({
    documentEngine: engine,
    nodeIds: [soloFrame.id],
    historyManager,
    selectionEngine,
  });
  const delUnusedRes = deleteLayersSafely({
    documentEngine: engine,
    documentId: doc.id,
    nodeIds: [unusedComp.component.id],
    mode: 'reject',
    historyManager,
    selectionEngine,
  });
  assert.equal(delUnusedRes.deleted, true);
  assert.equal(delUnusedRes.detachedCount, 0);
  assert.equal(engine.getNode(unusedComp.component.id), null);
  assert.doesNotThrow(() => engine.serializeDocument(doc.id));
  historyManager.undo();
  assert.ok(engine.getNode(unusedComp.component.id));
  assert.doesNotThrow(() => engine.serializeDocument(doc.id));

  // Two Instances across Page 1 and Page 2 with overrides
  const inst1 = createInstanceFromComponent({
    documentEngine: engine,
    componentId,
    pageId: page.id,
    position: { x: 240, y: 200 },
    historyManager,
    selectionEngine,
  }).instance;
  setInstanceOverride({
    documentEngine: engine,
    instanceId: inst1.id,
    patch: { size: { width: 210, height: 52 }, fills: [{ type: 'SOLID', color: '#14AE5C', opacity: 1, visible: true }] },
    historyManager,
    selectionEngine,
  });
  setInstanceOverride({
    documentEngine: engine,
    instanceId: inst1.id,
    path: btnLabel.id,
    patch: { text: { characters: 'Confirm' } },
    historyManager,
    selectionEngine,
  });

  const inst2 = createInstanceFromComponent({
    documentEngine: engine,
    componentId,
    pageId: page2.id,
    position: { x: 60, y: 80 },
    historyManager,
    selectionEngine,
  }).instance;

  // Scenario 1: Deleting inst1 removes ONLY inst1; Main & inst2 unaffected; Undo restores inst1 + overrides
  deleteLayersSafely({
    documentEngine: engine,
    documentId: doc.id,
    nodeIds: [inst1.id],
    historyManager,
    selectionEngine,
  });
  assert.equal(engine.getNode(inst1.id), null);
  assert.ok(engine.getNode(component.id));
  assert.ok(engine.getNode(inst2.id));
  assert.doesNotThrow(() => engine.serializeDocument(doc.id));
  historyManager.undo();
  assert.ok(engine.getNode(inst1.id));
  assert.equal(engine.getNode(inst1.id).overrides.nodes[btnLabel.id].text.characters, 'Confirm');

  // Scenario 3: Serialize Error regression guard — reject mode blocks deleting Main while Instances exist
  const preJson = engine.serializeDocument(doc.id);
  assert.throws(
    () => deleteLayersSafely({
      documentEngine: engine,
      documentId: doc.id,
      nodeIds: [component.id],
      mode: 'reject',
      historyManager,
      selectionEngine,
    }),
    (err) => err instanceof ComponentOperationError && err.code === 'COMPONENT_IN_USE' && err.details.instanceCount === 2,
  );
  // Cancel / reject leaves document completely unchanged
  assert.equal(engine.serializeDocument(doc.id), preJson);

  // Scenario 4 & 5: Detach Instances & Delete materializes BOTH inst1 (Page 1) & inst2 (Page 2) preserving overrides
  const safeRes = deleteLayersSafely({
    documentEngine: engine,
    documentId: doc.id,
    nodeIds: [component.id],
    mode: 'detach',
    historyManager,
    selectionEngine,
  });
  assert.equal(safeRes.deleted, true);
  assert.equal(safeRes.detachedCount, 2);
  assert.equal(engine.getNode(component.id), null);
  assert.equal(engine.getNode(inst1.id), null);
  assert.equal(engine.getNode(inst2.id), null);
  assert.equal(engine.findInstancesOfComponent(doc.id, componentId).length, 0);

  const detPage1 = engine.getNode(safeRes.detachedIds.find((id) => engine.getNode(id)?.pageId === page.id));
  const detPage2 = engine.getNode(safeRes.detachedIds.find((id) => engine.getNode(id)?.pageId === page2.id));
  assert.equal(detPage1.type, NODE_TYPES.FRAME);
  assert.equal(detPage1.position.x, 240);
  assert.equal(detPage1.size.width, 210);
  assert.equal(detPage1.fills[0].color, '#14AE5C');
  assert.equal(engine.getNode(detPage1.childIds[0]).text.characters, 'Confirm');
  assert.equal(detPage2.type, NODE_TYPES.FRAME);
  assert.equal(detPage2.position.x, 60);
  assert.doesNotThrow(() => engine.serializeDocument(doc.id));

  // Scenario 13: Undo restores Main + both Instances + overrides atomically; Redo reapplies cleanly
  historyManager.undo();
  assert.ok(engine.getNode(component.id));
  assert.ok(engine.getNode(inst1.id));
  assert.ok(engine.getNode(inst2.id));
  assert.equal(engine.getNode(inst1.id).overrides.nodes[btnLabel.id].text.characters, 'Confirm');
  assert.doesNotThrow(() => engine.serializeDocument(doc.id));

  historyManager.redo();
  assert.equal(engine.getNode(component.id), null);
  assert.equal(engine.findInstancesOfComponent(doc.id, componentId).length, 0);
  assert.doesNotThrow(() => engine.serializeDocument(doc.id));
});

test('Stage 14.1 (7-12): Container-held Component, Co-delete Instance+Main Undo ordering, Nested override pruning, Validation & Atomic Rollback', () => {
  const { engine, doc, page, selectionEngine, historyManager } = makeEditorContext();

  // Outer Frame holding MainB
  const container = engine.createNode(page.id, {
    type: NODE_TYPES.FRAME,
    name: 'Container',
    position: { x: 0, y: 0 },
    size: { width: 300, height: 200 },
  });
  const bFrame = engine.createNode(page.id, {
    type: NODE_TYPES.FRAME,
    name: 'CompB',
    parentId: container.id,
    position: { x: 20, y: 20 },
    size: { width: 100, height: 40 },
    fills: [{ type: 'SOLID', color: '#FF9500', opacity: 1, visible: true }],
  });
  const bChild = engine.createNode(page.id, {
    type: NODE_TYPES.RECTANGLE,
    name: 'BInner',
    parentId: bFrame.id,
    position: { x: 30, y: 25 },
    size: { width: 40, height: 20 },
    fills: [{ type: 'SOLID', color: '#222222', opacity: 1, visible: true }],
  });
  const compB = createComponentFromSelection({
    documentEngine: engine,
    nodeIds: [bFrame.id],
    historyManager,
    selectionEngine,
  });

  // Surviving outer Frame containing an Instance of CompB
  const extInstB = createInstanceFromComponent({
    documentEngine: engine,
    componentId: compB.componentId,
    pageId: page.id,
    position: { x: 400, y: 20 },
    historyManager,
    selectionEngine,
  }).instance;
  setInstanceOverride({
    documentEngine: engine,
    instanceId: extInstB.id,
    path: bChild.id,
    patch: { fills: [{ type: 'SOLID', color: '#00AAFF', opacity: 1, visible: true }] },
    historyManager,
    selectionEngine,
  });

  // Scenario 7: Deleting parent Container detects enclosed Main Component dependency!
  const impact = inspectLayerDeletionImpact({
    documentEngine: engine,
    documentId: doc.id,
    nodeIds: [container.id],
  });
  assert.equal(impact.deletedComponents.length, 1);
  assert.equal(impact.externalInstances.length, 1);
  assert.equal(impact.externalInstances[0].id, extInstB.id);

  // Scenario 10: Deleting inner child `bChild` inside MainB prunes stale override on `extInstB` atomically
  const childDeleteRes = deleteLayersSafely({
    documentEngine: engine,
    documentId: doc.id,
    nodeIds: [bChild.id],
    historyManager,
    selectionEngine,
  });
  assert.equal(childDeleteRes.prunedOverrideInstancesCount, 1);
  assert.equal(engine.getNode(extInstB.id).overrides.nodes[bChild.id], undefined);
  assert.doesNotThrow(() => engine.serializeDocument(doc.id));
  historyManager.undo();
  assert.ok(engine.getNode(bChild.id));
  assert.equal(engine.getNode(extInstB.id).overrides.nodes[bChild.id].fills[0].color, '#00AAFF');

  // Scenario 11: Strict validateComponentReferences rejects injected orphaned override path!
  const snapshot = JSON.parse(engine.serializeDocument(doc.id));
  const instSnapshotNode = snapshot.nodes.find((n) => n.id === extInstB.id);
  instSnapshotNode.overrides.nodes['nonexistent-child-id'] = { opacity: 0.2 };
  const badEngine = createDocumentEngine();
  assert.throws(() => badEngine.deserializeDocument(snapshot), /overrides\.nodes references missing/i);

  // Scenario 8: Co-deleting Main Component + all its Instances in one batch needs NO detach & Undo restores both cleanly!
  const pageRootInst = createInstanceFromComponent({
    documentEngine: engine,
    componentId: compB.componentId,
    pageId: page.id,
    index: 0, // sits BEFORE container in page rootNodeIds so Undo would hit INSTANCE before COMPONENT without fix!
    position: { x: 520, y: 20 },
    historyManager,
    selectionEngine,
  }).instance;
  const coImpact = inspectLayerDeletionImpact({
    documentEngine: engine,
    documentId: doc.id,
    nodeIds: [pageRootInst.id, extInstB.id, container.id],
  });
  assert.equal(coImpact.externalInstances.length, 0);
  deleteLayersSafely({
    documentEngine: engine,
    documentId: doc.id,
    nodeIds: [pageRootInst.id, extInstB.id, container.id],
    mode: 'reject',
    historyManager,
    selectionEngine,
  });
  assert.equal(engine.getNode(compB.component.id), null);
  assert.equal(engine.getNode(pageRootInst.id), null);
  assert.doesNotThrow(() => engine.serializeDocument(doc.id));
  // Undo restores Component AND earlier-indexed Instance in one atomic step!
  historyManager.undo();
  assert.ok(engine.getNode(compB.component.id));
  assert.ok(engine.getNode(pageRootInst.id));
  assert.ok(engine.getNode(extInstB.id));
  assert.doesNotThrow(() => engine.serializeDocument(doc.id));

  // Scenario 12: Atomic Rollback if failure occurs mid-way through Detach & Delete
  const stripVolatile = (raw) => {
    const parsed = JSON.parse(raw);
    const clean = (obj) => {
      if (Array.isArray(obj)) return obj.map(clean);
      if (obj && typeof obj === 'object') {
        const out = {};
        for (const [k, v] of Object.entries(obj)) {
          if (k === 'updatedAt') continue;
          out[k] = clean(v);
        }
        return out;
      }
      return obj;
    };
    return clean(parsed);
  };
  const preRollbackState = stripVolatile(engine.serializeDocument(doc.id));
  const origDeleteNode = engine.deleteNode.bind(engine);
  engine.deleteNode = (id) => {
    // Fail when deleting the target container after external instances already detached
    if (id === container.id) {
      throw new Error('Simulated crash during delete');
    }
    return origDeleteNode(id);
  };
  assert.throws(
    () => deleteLayersSafely({
      documentEngine: engine,
      documentId: doc.id,
      nodeIds: [container.id],
      mode: 'detach',
      historyManager,
      selectionEngine,
    }),
    /Simulated crash during delete/,
  );
  engine.deleteNode = origDeleteNode;
  assert.doesNotThrow(() => engine.serializeDocument(doc.id));
  assert.deepEqual(stripVolatile(engine.serializeDocument(doc.id)), preRollbackState);
});

test('Stage 14.1 (9): Nested Component deletion preserves outer Instance & cleans nested override paths', () => {
  const { engine, doc, page, selectionEngine, historyManager } = makeEditorContext();

  const innerFrame = engine.createNode(page.id, {
    type: NODE_TYPES.FRAME,
    name: 'Badge',
    position: { x: 0, y: 0 },
    size: { width: 80, height: 28 },
    fills: [{ type: 'SOLID', color: '#E11D48', opacity: 1, visible: true }],
  });
  const innerText = engine.createNode(page.id, {
    type: NODE_TYPES.TEXT,
    name: 'BadgeText',
    parentId: innerFrame.id,
    position: { x: 8, y: 6 },
    size: { width: 64, height: 16 },
    text: { characters: 'NEW' },
  });
  const compB = createComponentFromSelection({
    documentEngine: engine,
    nodeIds: [innerFrame.id],
    historyManager,
    selectionEngine,
  });

  const outerFrame = engine.createNode(page.id, {
    type: NODE_TYPES.FRAME,
    name: 'Header',
    position: { x: 200, y: 0 },
    size: { width: 240, height: 80 },
  });
  const nestedInst = createInstanceFromComponent({
    documentEngine: engine,
    componentId: compB.componentId,
    pageId: page.id,
    parentId: outerFrame.id,
    position: { x: 210, y: 12 },
    historyManager,
    selectionEngine,
  }).instance;
  const compA = createComponentFromSelection({
    documentEngine: engine,
    nodeIds: [outerFrame.id],
    historyManager,
    selectionEngine,
  });

  const outerInstA = createInstanceFromComponent({
    documentEngine: engine,
    componentId: compA.componentId,
    pageId: page.id,
    position: { x: 200, y: 120 },
    historyManager,
    selectionEngine,
  }).instance;
  // Override inside nested instance path
  setInstanceOverride({
    documentEngine: engine,
    instanceId: outerInstA.id,
    path: `${nestedInst.id}/${innerText.id}`,
    patch: { text: { characters: 'HOT' } },
    historyManager,
    selectionEngine,
  });

  // Delete CompB with detach -> nestedInst inside CompA becomes regular Frame, stale nested path on outerInstA pruned
  const res = deleteLayersSafely({
    documentEngine: engine,
    documentId: doc.id,
    nodeIds: [compB.component.id],
    mode: 'detach',
    historyManager,
    selectionEngine,
  });
  assert.equal(res.deleted, true);
  assert.equal(res.detachedCount, 1);
  assert.equal(engine.getNode(compB.component.id), null);
  assert.equal(engine.getNode(nestedInst.id), null);
  assert.equal(Object.keys(engine.getNode(outerInstA.id).overrides.nodes).length, 0);
  const resolvedA = engine.resolveInstanceTree(outerInstA.id);
  assert.equal(resolvedA.children[0].node.type, NODE_TYPES.FRAME);
  assert.equal(resolvedA.children[0].node.fills[0].color, '#E11D48');
  assert.doesNotThrow(() => engine.serializeDocument(doc.id));
});

test('Stage 14.1 (14, 16, 17): DOM UI integration — Safe Delete modal flow, unified Layers, contextual Inspector, and Context Menu parity', () => {
  const dom = createEditorDomFixture();
  try {
    const { engine, doc, page, selectionEngine, historyManager } = makeEditorContext();
    const page2 = engine.createPage(doc.id, { name: 'Page 2' });
    engine.setActivePage(doc.id, page.id);

    const rect = engine.createNode(page.id, {
      type: NODE_TYPES.RECTANGLE,
      name: 'Box',
      position: { x: 20, y: 20 },
      size: { width: 100, height: 60 },
      fills: [{ type: 'SOLID', color: '#0D99FF', opacity: 1, visible: true }],
    });
    const bus = createEventBus();
    bus.on('selection:select', ({ id } = {}) => {
      if (id) selectionEngine.select(id);
      else selectionEngine.clear();
      bus.emit('selection:changed', { ids: selectionEngine.getSelectedNodeIds() });
    });
    const state = {
      engine,
      documentId: doc.id,
      selectionEngine,
      historyManager,
      expandedIds: new Set(),
      openMenu: null,
    };
    const { propertyOps, historyOps, componentOps } = buildAppOps();

    initModal({ bus });
    const layersApi = initLayersPanel({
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
      historyOps,
      componentOps,
    });
    initInspector({ state, bus, propertyOps, historyOps, getActivePage, getSelectedNodes });
    initComponentInspector({ state, bus, componentOps });
    initContextMenu({ state, bus });

    // No separate sidebar components section exists; unified layers tree renders
    assert.equal(dom.docRoot.querySelector('[data-components-list]'), null);

    // Scenario 16A: Empty selection -> Page Background shown, Component & selection-only sections hidden
    selectionEngine.clear();
    bus.emit('selection:changed', { ids: [] });
    assert.equal(dom.docRoot.querySelector('[data-section-id="page-bg"]').hidden, false);
    assert.equal(dom.docRoot.querySelector('[data-section-id="component"]').hidden, true);
    assert.equal(dom.docRoot.querySelector('[data-section-id="dimensions"]').hidden, true);
    assert.equal(dom.docRoot.querySelector('[data-action="comp-create-header"]').hidden, true);

    // Scenario 16B: Regular selection -> Component section hidden, header Create Component button shown
    selectionEngine.select(rect.id);
    bus.emit('selection:changed', { ids: [rect.id] });
    assert.equal(dom.docRoot.querySelector('[data-section-id="page-bg"]').hidden, true);
    assert.equal(dom.docRoot.querySelector('[data-section-id="component"]').hidden, true);
    assert.equal(dom.docRoot.querySelector('[data-section-id="dimensions"]').hidden, false);
    assert.equal(dom.docRoot.querySelector('[data-action="comp-create-header"]').hidden, false);
    assert.equal(dom.docRoot.querySelector('[data-field="selected-node-icon"]').hidden, true);

    // Create Component via header icon button -> Component appears in unified Layers & Component Inspector shows
    dom.docRoot.querySelector('[data-action="comp-create-header"]').click();
    const comps = engine.listComponents(doc.id);
    assert.equal(comps.length, 1);
    const mainComp = comps[0];
    const mainLayerRow = dom.layersTree.querySelector(`[data-layer-id="${mainComp.id}"]`);
    assert.ok(mainLayerRow);
    assert.equal(mainLayerRow.classList.contains('is-component-node'), true);
    assert.equal(dom.docRoot.querySelector('[data-section-id="component"]').hidden, false);
    assert.equal(dom.docRoot.querySelector('[data-comp-state="main"]').hidden, false);
    assert.equal(dom.docRoot.querySelector('[data-field="selected-node-icon"]').hidden, false);

    // Insert Instance via Inspector button -> Instance renders in Layers with is-instance-node
    dom.docRoot.querySelector('[data-action="comp-insert-instance"]').click();
    const instances = engine.findInstancesOfComponent(doc.id, mainComp.componentId);
    assert.equal(instances.length, 1);
    const inst = instances[0];
    const instRow = dom.layersTree.querySelector(`[data-layer-id="${inst.id}"]`);
    assert.ok(instRow);
    assert.equal(instRow.classList.contains('is-instance-node'), true);
    assert.equal(dom.docRoot.querySelector('[data-comp-state="instance"]').hidden, false);

    // Scenario 17: Context menu parity
    instRow.dispatchEvent({ type: 'contextmenu', clientX: 20, clientY: 20 });
    assert.equal(dom.contextMenu.hidden, false);
    assert.equal(dom.contextMenu.querySelector('[data-context-action="go-to-main"]').hidden, false);
    assert.equal(dom.contextMenu.querySelector('[data-context-action="detach-instance"]').hidden, false);
    assert.equal(dom.contextMenu.querySelector('[data-context-action="reset-overrides"]').disabled, true);
    assert.equal(dom.contextMenu.querySelector('[data-context-action="create-instance"]').hidden, true);

    const freshMainRow = dom.layersTree.querySelector(`[data-layer-id="${mainComp.id}"]`);
    assert.ok(freshMainRow);
    freshMainRow.dispatchEvent({ type: 'contextmenu', clientX: 20, clientY: 20 });
    assert.equal(dom.contextMenu.querySelector('[data-context-action="create-instance"]').hidden, false);
    assert.equal(dom.contextMenu.querySelector('[data-context-action="go-to-main"]').hidden, true);
    assert.equal(dom.contextMenu.querySelector('[data-context-action="create-component"]').hidden, true);

    // Scenario 14: Deleting Main Component from Layers while Instance exists -> opens UI3 modal
    selectionEngine.select(mainComp.id);
    bus.emit('layer:delete', { ids: [mainComp.id] });
    assert.equal(dom.modalBackdrop.hidden, false);
    assert.equal(dom.modalConfirm.textContent, 'Detach Instances & Delete');
    assert.equal(dom.modalCancel.textContent, 'Cancel');

    // Click Cancel -> nothing deleted, modal closed, document intact
    dom.modalCancel.click();
    assert.equal(dom.modalBackdrop.hidden, true);
    assert.ok(engine.getNode(mainComp.id));
    assert.ok(engine.getNode(inst.id));

    // Delete again and Confirm "Detach Instances & Delete" -> Instance detached, Main deleted, serialize succeeds!
    bus.emit('layer:delete', { ids: [mainComp.id] });
    assert.equal(dom.modalBackdrop.hidden, false);
    dom.modalConfirm.click();
    assert.equal(dom.modalBackdrop.hidden, true);
    assert.equal(engine.getNode(mainComp.id), null);
    assert.equal(engine.getNode(inst.id), null);
    assert.doesNotThrow(() => engine.serializeDocument(doc.id));

    // Cross-page re-render reflects empty Page 2 cleanly
    engine.setActivePage(doc.id, page2.id);
    layersApi.renderTree();
    assert.equal(dom.layersTree.querySelectorAll('[data-layer-id]').length, 0);
  } finally {
    dom.cleanup();
  }
});

test('Stage 14.1 (15, 18): SSR unified Layers HTML check & isolated DB persistence after Detach Instances & Delete', async () => {
  await withIsolatedServer(async ({ baseUrl }) => {
    const owner = await bootstrapAdminClient(baseUrl);
    const project = await createAuthenticatedEditorProject(owner, { title: 'Stage 14.1 Persist', template: 'blank' });

    const firstRes = await owner.getHtml(project.editorUrl);
    assert.equal(firstRes.res.status, 200);
    // Unified Pages & Layers without separate Components section
    assert.equal(firstRes.text.includes('data-components-list'), false);
    assert.equal(firstRes.text.includes('sidebar-components-section'), false);
    assert.ok(firstRes.text.includes('data-layers-tree'));
    assert.ok(firstRes.text.includes('data-modal-confirm'));
    assert.ok(firstRes.text.includes('data-action="comp-create-header"'));

    const docMatch = firstRes.text.match(/<script id="hf-frame-initial-document" type="application\/json">([\s\S]*?)<\/script>/);
    const engine = createDocumentEngine();
    const { document: doc, pages } = engine.deserializeDocument(JSON.parse(docMatch[1]));
    const historyManager = createHistoryManager();

    const card = engine.createNode(pages[0].id, {
      type: NODE_TYPES.FRAME,
      name: 'SSRCard',
      position: { x: 20, y: 20 },
      size: { width: 140, height: 60 },
      fills: [{ type: 'SOLID', color: '#9747FF', opacity: 1, visible: true }],
    });
    const comp = createComponentFromSelection({ documentEngine: engine, nodeIds: [card.id], historyManager });
    const inst = createInstanceFromComponent({
      documentEngine: engine,
      componentId: comp.componentId,
      pageId: pages[0].id,
      position: { x: 200, y: 20 },
      historyManager,
    }).instance;

    // Save initial Component + Instance
    const put1 = await owner.apiJson(`/api/projects/${encodeURIComponent(project.id)}/document`, {
      method: 'PUT',
      json: { expectedRevision: 1, snapshot: JSON.parse(engine.serializeDocument(doc.id)) },
    });
    assert.equal(put1.res.status, 200);

    // Scenario 15: Reload SSR renders Component & Instance rows inside unified Layers with purple classes
    const ssrWithComp = await owner.getHtml(project.editorUrl);
    assert.ok(ssrWithComp.text.includes('is-component-node'));
    assert.ok(ssrWithComp.text.includes('is-instance-node'));

    // Perform Detach Instances & Delete via deleteLayersSafely -> Save -> Reload
    const delRes = deleteLayersSafely({
      documentEngine: engine,
      documentId: doc.id,
      nodeIds: [comp.component.id],
      mode: 'detach',
      historyManager,
    });
    assert.equal(delRes.deleted, true);
    assert.equal(delRes.detachedCount, 1);

    const put2 = await owner.apiJson(`/api/projects/${encodeURIComponent(project.id)}/document`, {
      method: 'PUT',
      json: { expectedRevision: 2, snapshot: JSON.parse(engine.serializeDocument(doc.id)) },
    });
    assert.equal(put2.res.status, 200);

    // Reload after safe delete -> Main gone, detached Frame persisted with exact color
    const reloaded = await owner.getHtml(project.editorUrl);
    const reloadMatch = reloaded.text.match(/<script id="hf-frame-initial-document" type="application\/json">([\s\S]*?)<\/script>/);
    const reloadEngine = createDocumentEngine();
    const { document: reloadDoc } = reloadEngine.deserializeDocument(JSON.parse(reloadMatch[1]));
    assert.equal(reloadEngine.listComponents(reloadDoc.id).length, 0);
    const detachedNode = reloadEngine.getNode(delRes.detachedIds[0]);
    assert.equal(detachedNode?.type, NODE_TYPES.FRAME);
    assert.equal(detachedNode?.fills?.[0]?.color, '#9747FF');
    assert.equal(reloadEngine.getNode(inst.id), null);

    // Undo Detach & Delete -> Save revision 3 -> Reload restores Main + Instance cleanly
    historyManager.undo();
    const put3 = await owner.apiJson(`/api/projects/${encodeURIComponent(project.id)}/document`, {
      method: 'PUT',
      json: { expectedRevision: 3, snapshot: JSON.parse(engine.serializeDocument(doc.id)) },
    });
    assert.equal(put3.res.status, 200);

    const reloadedUndo = await owner.getHtml(project.editorUrl);
    const undoMatch = reloadedUndo.text.match(/<script id="hf-frame-initial-document" type="application\/json">([\s\S]*?)<\/script>/);
    const undoEngine = createDocumentEngine();
    const { document: undoDoc } = undoEngine.deserializeDocument(JSON.parse(undoMatch[1]));
    assert.equal(undoEngine.listComponents(undoDoc.id).length, 1);
    assert.equal(undoEngine.findInstancesOfComponent(undoDoc.id, comp.componentId).length, 1);
  });
});
