import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import {
  NODE_TYPES,
  createDocumentEngine,
} from '../packages/document-engine/src/index.js';
import {
  SIDEBAR_SEARCH_FILTERS,
  computeLayerDropPlan,
  createComponentFromSelection,
  createHistoryManager,
  createInstanceFromComponent,
  createSelectionEngine,
  executeLayerDrop,
  getAncestorIds,
  getSidebarSearchFilterMeta,
  isAncestorHidden,
  isAncestorLocked,
  isEffectivelyHidden,
  isEffectivelyLocked,
  normalizeSidebarSearchFilter,
  searchDocumentContent,
  validateLayerName,
} from '../packages/editor-core/src/index.js';
import { createEventBus } from '../apps/web/public/js/core/eventBus.js';
import { initAutosave } from '../apps/web/public/js/core/autosave.js';
import { initLayersPanel } from '../apps/web/public/js/components/layersPanel.js';
import { initPagesPanel } from '../apps/web/public/js/components/pagesPanel.js';
import {
  bootstrapAdminClient,
  createAuthenticatedEditorProject,
  withIsolatedServer,
} from './helpers/testServer.js';

const searchOps = {
  SIDEBAR_SEARCH_FILTERS,
  getAncestorIds,
  getSidebarSearchFilterMeta,
  isEffectivelyHidden,
  isEffectivelyLocked,
  normalizeSidebarSearchFilter,
  searchDocumentContent,
};

const layerOps = {
  computeLayerDropPlan,
  executeLayerDrop,
  isAncestorHidden,
  isAncestorLocked,
  isEffectivelyHidden,
  isEffectivelyLocked,
  validateLayerName,
};

function getActivePage(state) {
  const doc = state.engine?.getDocument?.(state.documentId);
  return doc?.activePageId ? state.engine.getPage(doc.activePageId) : null;
}

function getPages(state) {
  const doc = state.engine?.getDocument?.(state.documentId);
  return doc?.pageIds?.map((pid) => state.engine.getPage(pid)).filter(Boolean) || [];
}

function getNodeIconId(type) {
  const map = {
    FRAME: 'ico-frame',
    SECTION: 'ico-section',
    GROUP: 'ico-group',
    COMPONENT: 'ico-component',
    INSTANCE: 'ico-instance',
    RECTANGLE: 'ico-rect',
    ELLIPSE: 'ico-ellipse',
    LINE: 'ico-line',
    TEXT: 'ico-text',
    VECTOR: 'ico-vector',
  };
  return map[type] || 'ico-rect';
}

class MockElement {
  constructor(tag = 'div', { id = '', className = '', dataset = {}, textContent = '', hidden = false, attrs = {} } = {}) {
    this.tagName = tag.toUpperCase();
    this.id = id;
    this.className = className;
    this.dataset = { ...dataset };
    this._textContent = textContent;
    this.value = '';
    this.hidden = hidden;
    this.disabled = false;
    this.draggable = false;
    this.style = {};
    this.children = [];
    this.parentNode = null;
    this._attrs = { ...attrs };
    this._listeners = new Map();
    this.scrollIntoViewCalls = [];
    this.focusCalls = 0;
  }

  get textContent() {
    if (this.children.length === 0) return this._textContent;
    return this.children.map((c) => c.textContent).join('') || this._textContent;
  }

  set textContent(val) {
    this._textContent = val == null ? '' : String(val);
    this.children = [];
  }

  get classList() {
    const self = this;
    return {
      contains: (c) => self.className.split(/\s+/).filter(Boolean).includes(c),
      add: (...cls) => {
        for (const c of cls) {
          if (c && !self.classList.contains(c)) self.className = `${self.className} ${c}`.trim();
        }
      },
      remove: (...cls) => {
        const drop = new Set(cls);
        self.className = self.className.split(/\s+/).filter((x) => x && !drop.has(x)).join(' ');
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
    const str = String(v);
    this._attrs[k] = str;
    if (k === 'id') this.id = str;
    else if (k === 'class') this.className = str;
    else if (k === 'hidden') this.hidden = v !== null && v !== false;
    else if (k === 'disabled') this.disabled = Boolean(v);
    else if (k.startsWith('data-')) {
      const camel = k.replace(/^data-/, '').replace(/-([a-z])/g, (_, ch) => ch.toUpperCase());
      this.dataset[camel] = str;
    }
  }

  getAttribute(k) {
    if (k === 'id') return this.id || null;
    if (k === 'class') return this.className || null;
    if (k in this._attrs) return this._attrs[k];
    if (k.startsWith('data-')) {
      const camel = k.replace(/^data-/, '').replace(/-([a-z])/g, (_, ch) => ch.toUpperCase());
      return this.dataset[camel] ?? null;
    }
    return null;
  }

  removeAttribute(k) {
    delete this._attrs[k];
    if (k.startsWith('data-')) {
      const camel = k.replace(/^data-/, '').replace(/-([a-z])/g, (_, ch) => ch.toUpperCase());
      delete this.dataset[camel];
    }
  }

  contains(target) {
    let cur = target;
    while (cur) {
      if (cur === this) return true;
      cur = cur.parentNode;
    }
    return false;
  }

  focus() {
    this.focusCalls += 1;
    if (globalThis.document) {
      globalThis.document.activeElement = this;
    }
  }

  select() {}
  blur() {}

  scrollIntoView(opts) {
    this.scrollIntoViewCalls.push(opts || {});
  }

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
    const evt = {
      preventDefault() {},
      stopPropagation() {},
      detail: 0,
      ...event,
      target: event?.target || this,
    };
    const list = this._listeners.get(evt.type) || [];
    for (const fn of [...list]) fn(evt);
    // Bubble to ancestors if not stopped
    let cur = this.parentNode;
    let stopped = false;
    const origStop = evt.stopPropagation;
    evt.stopPropagation = () => {
      stopped = true;
      origStop?.();
    };
    while (cur && !stopped) {
      const parentList = cur._listeners.get(evt.type) || [];
      for (const fn of [...parentList]) fn(evt);
      cur = cur.parentNode;
    }
  }

  click() {
    if (this.disabled) return;
    this.dispatchEvent({ type: 'click', target: this, detail: 1 });
  }

  getBoundingClientRect() {
    return { top: 88, bottom: 112, left: 12, right: 160, width: 148, height: 24 };
  }

  _matches(sel) {
    if (sel.startsWith('.')) return this.classList.contains(sel.slice(1));
    if (sel.startsWith('#')) return this.id === sel.slice(1);
    if (sel.startsWith('[') && sel.endsWith(']')) {
      const inside = sel.slice(1, -1);
      const eq = inside.indexOf('=');
      if (eq === -1) {
        if (inside in this._attrs) return true;
        const camel = inside.replace(/^data-/, '').replace(/-([a-z])/g, (_, c) => c.toUpperCase());
        return this.dataset[camel] !== undefined;
      }
      const rawAttr = inside.slice(0, eq);
      const val = inside.slice(eq + 1).replace(/^["']|["']$/g, '');
      if (rawAttr in this._attrs) return String(this._attrs[rawAttr]) === val;
      const camel = rawAttr.replace(/^data-/, '').replace(/-([a-z])/g, (_, c) => c.toUpperCase());
      return String(this.dataset[camel]) === val;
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

function createIconUseElement(href) {
  const svg = new MockElement('svg', { className: 'icon icon-sm' });
  const use = new MockElement('use', { attrs: { href } });
  svg.appendChild(use);
  return { svg, use };
}

function createSidebarDomHarness() {
  const root = new MockElement('aside', { id: 'left-sidebar-panel', className: 'hf-fig-sidebar' });
  const fileBodyEl = new MockElement('div', { className: 'sidebar-file-body', dataset: { sidebarFileBody: '' } });
  const pagesSectionEl = new MockElement('section', { className: 'panel-section sidebar-pages-section', dataset: { pagesSection: '' } });
  const pagesHeadEl = new MockElement('div', { className: 'panel-section-head' });

  const pagesTriggerEl = new MockElement('button', {
    className: 'panel-section-trigger',
    dataset: { action: 'toggle-panel-section', pagesSectionTrigger: '' },
    attrs: { 'aria-expanded': 'true' },
  });
  const pagesTitleEl = new MockElement('span', { className: 'panel-section-title', textContent: 'Pages' });
  pagesTriggerEl.appendChild(pagesTitleEl);

  const searchInputWrapEl = new MockElement('div', {
    id: 'sidebar-search-input-wrap',
    className: 'sidebar-search-input-wrap',
    dataset: { sidebarSearchInputWrap: '' },
    hidden: true,
  });
  const searchInputEl = new MockElement('input', {
    className: 'sidebar-search-input',
    dataset: { sidebarSearchInput: '' },
    attrs: { placeholder: 'Find...' },
  });
  const searchClearBtn = new MockElement('button', {
    className: 'icon-btn sidebar-search-clear-btn',
    dataset: { action: 'clear-sidebar-search' },
    hidden: true,
  });
  searchClearBtn.appendChild(createIconUseElement('#ico-close').svg);
  searchInputWrapEl.appendChild(searchInputEl);
  searchInputWrapEl.appendChild(searchClearBtn);

  const actionsEl = new MockElement('div', { className: 'panel-section-actions' });
  const searchToggleBtn = new MockElement('button', {
    className: 'icon-btn panel-section-icon-btn',
    dataset: { action: 'toggle-page-search' },
    attrs: { 'aria-pressed': 'false', 'aria-expanded': 'false' },
  });
  const searchToggleIcon = createIconUseElement('#ico-search');
  searchToggleBtn.appendChild(searchToggleIcon.svg);

  const addPageBtn = new MockElement('button', {
    className: 'icon-btn panel-section-icon-btn',
    dataset: { action: 'add-page' },
  });
  const addPageIcon = createIconUseElement('#ico-plus');
  addPageBtn.appendChild(addPageIcon.svg);

  actionsEl.appendChild(searchToggleBtn);
  actionsEl.appendChild(addPageBtn);
  pagesHeadEl.appendChild(pagesTriggerEl);
  pagesHeadEl.appendChild(searchInputWrapEl);
  pagesHeadEl.appendChild(actionsEl);

  const pagesBodyEl = new MockElement('div', { className: 'panel-section-body', dataset: { pagesSectionBody: '' } });
  const pagesListEl = new MockElement('div', { className: 'pages-list', dataset: { pagesList: '' } });
  pagesBodyEl.appendChild(pagesListEl);

  const searchChipsEl = new MockElement('div', {
    className: 'sidebar-search-chips',
    dataset: { sidebarSearchChips: '' },
    hidden: true,
  });

  pagesSectionEl.appendChild(pagesHeadEl);
  pagesSectionEl.appendChild(searchChipsEl);
  pagesSectionEl.appendChild(pagesBodyEl);

  // Search panel
  const searchPanelEl = new MockElement('section', {
    id: 'sidebar-search-panel',
    className: 'sidebar-search-panel',
    dataset: { sidebarSearchPanel: '' },
    hidden: true,
  });

  const filterMenuEl = new MockElement('div', {
    id: 'sidebar-search-filter-menu',
    className: 'dropdown-menu sidebar-search-filter-menu',
    dataset: { searchFilterMenu: '' },
    hidden: true,
    attrs: { role: 'menu' },
  });

  const findModeItemEl = new MockElement('button', {
    className: 'menu-item sidebar-search-menu-item is-active',
    dataset: { searchModeItem: 'find' },
    attrs: { role: 'menuitemradio', 'aria-checked': 'true' },
  });
  findModeItemEl.appendChild(createIconUseElement('#ico-check').svg);
  findModeItemEl.appendChild(new MockElement('span', { className: 'menu-item-label', textContent: 'Find' }));
  filterMenuEl.appendChild(findModeItemEl);
  filterMenuEl.appendChild(new MockElement('div', { className: 'menu-separator', attrs: { role: 'separator' } }));

  const filterOptionEls = new Map();
  for (const f of SIDEBAR_SEARCH_FILTERS) {
    const optBtn = new MockElement('button', {
      className: `menu-item sidebar-search-filter-item${f.id === 'all' ? ' is-active' : ''}`,
      dataset: { searchFilterOption: f.id },
      attrs: { role: 'menuitemradio', 'aria-checked': f.id === 'all' ? 'true' : 'false' },
    });
    optBtn.appendChild(createIconUseElement('#ico-check').svg);
    optBtn.appendChild(createIconUseElement(`#${f.icon}`).svg);
    optBtn.appendChild(new MockElement('span', { className: 'menu-item-label', textContent: f.label }));
    filterMenuEl.appendChild(optBtn);
    filterOptionEls.set(f.id, optBtn);
  }

  filterMenuEl.appendChild(new MockElement('div', { className: 'menu-separator', attrs: { role: 'separator' } }));

  const matchCaseToggleEl = new MockElement('button', {
    className: 'menu-item sidebar-search-option-item',
    dataset: { searchOptionToggle: 'matchCase' },
    attrs: { role: 'menuitemcheckbox', 'aria-checked': 'false' },
  });
  matchCaseToggleEl.appendChild(createIconUseElement('#ico-check').svg);
  matchCaseToggleEl.appendChild(new MockElement('span', { className: 'menu-item-label', textContent: 'Match case' }));
  filterMenuEl.appendChild(matchCaseToggleEl);

  const wholeWordsToggleEl = new MockElement('button', {
    className: 'menu-item sidebar-search-option-item',
    dataset: { searchOptionToggle: 'wholeWords' },
    attrs: { role: 'menuitemcheckbox', 'aria-checked': 'false' },
  });
  wholeWordsToggleEl.appendChild(createIconUseElement('#ico-check').svg);
  wholeWordsToggleEl.appendChild(new MockElement('span', { className: 'menu-item-label', textContent: 'Whole words' }));
  filterMenuEl.appendChild(wholeWordsToggleEl);

  const searchMetaEl = new MockElement('div', { className: 'sidebar-search-meta', dataset: { sidebarSearchMeta: '' }, hidden: true });
  const searchCountEl = new MockElement('span', { className: 'sidebar-search-count', dataset: { sidebarSearchCount: '' }, hidden: true });
  searchMetaEl.appendChild(searchCountEl);
  const initialStateEl = new MockElement('div', { className: 'sidebar-search-initial', dataset: { sidebarSearchInitial: '' } });
  const emptyStateEl = new MockElement('div', { className: 'sidebar-search-empty', dataset: { sidebarSearchEmpty: '' }, hidden: true });
  const emptyTitleEl = new MockElement('p', { className: 'sidebar-search-empty-title', dataset: { sidebarSearchEmptyTitle: '' } });
  const emptyDescEl = new MockElement('p', { className: 'sidebar-search-empty-desc', dataset: { sidebarSearchEmptyDesc: '' } });
  emptyStateEl.appendChild(emptyTitleEl);
  emptyStateEl.appendChild(emptyDescEl);
  const resultsEl = new MockElement('div', { className: 'sidebar-search-results', dataset: { sidebarSearchResults: '' }, hidden: true });

  searchPanelEl.appendChild(filterMenuEl);
  searchPanelEl.appendChild(searchMetaEl);
  searchPanelEl.appendChild(initialStateEl);
  searchPanelEl.appendChild(emptyStateEl);
  searchPanelEl.appendChild(resultsEl);

  // Layers section
  const layersSectionEl = new MockElement('section', { className: 'panel-section sidebar-layers-section', dataset: { layersSection: '' } });
  const collapseAllBtn = new MockElement('button', { className: 'icon-btn panel-section-icon-btn', dataset: { action: 'collapse-all-layers' }, hidden: true });
  const layersTreeEl = new MockElement('div', { className: 'layers-scroll', dataset: { layersTree: '' } });
  layersSectionEl.appendChild(collapseAllBtn);
  layersSectionEl.appendChild(layersTreeEl);

  fileBodyEl.appendChild(pagesSectionEl);
  fileBodyEl.appendChild(searchPanelEl);
  fileBodyEl.appendChild(layersSectionEl);
  root.appendChild(fileBodyEl);

  // Extras for autosave & document mock
  const outsideEl = new MockElement('div', { className: 'canvas-outside' });
  const projectMetaEl = new MockElement('script', { id: 'hf-frame-project-meta' });
  const csrfMeta = new MockElement('meta', { attrs: { name: 'csrf-token', content: 'csrf_test' } });
  root.appendChild(outsideEl);
  root.appendChild(projectMetaEl);
  root.appendChild(csrfMeta);

  const docListeners = new Map();
  const winListeners = new Map();

  const prevDoc = globalThis.document;
  const prevWin = globalThis.window;
  const prevElement = globalThis.Element;
  const prevCustomEvent = globalThis.CustomEvent;

  globalThis.Element = MockElement;
  globalThis.CustomEvent = class MockCustomEvent {
    constructor(type, init = {}) {
      this.type = type;
      this.detail = init.detail;
    }
  };

  const docMock = {
    activeElement: null,
    title: 'HF Frame',
    visibilityState: 'visible',
    querySelector: (sel) => {
      if (sel === 'meta[name="csrf-token"]') return csrfMeta;
      return root.querySelector(sel);
    },
    querySelectorAll: (sel) => root.querySelectorAll(sel),
    getElementById: (id) => (id === 'hf-frame-project-meta' ? projectMetaEl : root.querySelector(`#${id}`)),
    createElement: (tag) => new MockElement(tag),
    createElementNS: (_ns, tag) => new MockElement(tag),
    createDocumentFragment: () => {
      const frag = new MockElement('#frag');
      frag._isFragment = true;
      return frag;
    },
    addEventListener: (type, fn) => {
      if (!docListeners.has(type)) docListeners.set(type, []);
      docListeners.get(type).push(fn);
    },
    removeEventListener: (type, fn) => {
      const list = docListeners.get(type) || [];
      const idx = list.indexOf(fn);
      if (idx >= 0) list.splice(idx, 1);
    },
    dispatchEvent: (evt) => {
      const list = docListeners.get(evt.type) || [];
      for (const fn of [...list]) fn(evt);
    },
  };

  const winMock = {
    innerWidth: 1280,
    innerHeight: 720,
    addEventListener: (type, fn) => {
      if (!winListeners.has(type)) winListeners.set(type, []);
      winListeners.get(type).push(fn);
    },
    removeEventListener: (type, fn) => {
      const list = winListeners.get(type) || [];
      const idx = list.indexOf(fn);
      if (idx >= 0) list.splice(idx, 1);
    },
  };

  globalThis.document = docMock;
  globalThis.window = winMock;

  return {
    root,
    fileBodyEl,
    pagesSectionEl,
    pagesTriggerEl,
    pagesBodyEl,
    pagesListEl,
    searchInputWrapEl,
    searchInputEl,
    searchClearBtn,
    searchChipsEl,
    searchToggleBtn,
    searchToggleIcon,
    addPageBtn,
    addPageIcon,
    searchPanelEl,
    filterMenuEl,
    findModeItemEl,
    filterOptionEls,
    matchCaseToggleEl,
    wholeWordsToggleEl,
    searchMetaEl,
    searchCountEl,
    initialStateEl,
    emptyStateEl,
    emptyTitleEl,
    emptyDescEl,
    resultsEl,
    layersSectionEl,
    layersTreeEl,
    outsideEl,
    projectMetaEl,
    dispatchDocPointerDown(target) {
      docMock.dispatchEvent({ type: 'pointerdown', target, preventDefault() {}, stopPropagation() {} });
    },
    dispatchDocKeyDown(key) {
      let stopped = false;
      docMock.dispatchEvent({
        type: 'keydown',
        key,
        preventDefault() {},
        stopPropagation() { stopped = true; },
      });
      return stopped;
    },
    restore() {
      globalThis.document = prevDoc;
      globalThis.window = prevWin;
      globalThis.Element = prevElement;
      globalThis.CustomEvent = prevCustomEvent;
    },
  };
}

function buildMultiCategoryDocument() {
  const engine = createDocumentEngine();
  const doc = engine.createDocument({ id: 'doc_search_14_7', name: 'Search Unified Spec' });
  const page1 = engine.createPage(doc.id, { id: 'page_landing', name: 'Landing Page', setActive: true });
  const page2 = engine.createPage(doc.id, { id: 'page_checkout', name: 'Checkout Flow', setActive: false });

  // Page 1 objects
  const sectionPromo = engine.createNode(page1.id, {
    id: 'sec_promo',
    type: NODE_TYPES.SECTION,
    name: 'Promo Section',
    position: { x: 0, y: 0 },
    size: { width: 900, height: 600 },
  });

  const heroFrame = engine.createNode(page1.id, {
    id: 'frm_hero',
    type: NODE_TYPES.FRAME,
    name: 'Hero Frame',
    parentId: sectionPromo.id,
    position: { x: 40, y: 40 },
    size: { width: 800, height: 480 },
  });

  const navGroup = engine.createNode(page1.id, {
    id: 'grp_nav',
    type: NODE_TYPES.GROUP,
    name: 'Header Nav',
    parentId: heroFrame.id,
    position: { x: 60, y: 60 },
    size: { width: 400, height: 48 },
  });

  const navText = engine.createNode(page1.id, {
    id: 'txt_nav_link',
    type: NODE_TYPES.TEXT,
    name: 'Nav Link',
    parentId: navGroup.id,
    position: { x: 70, y: 70 },
    size: { width: 180, height: 24 },
    text: { characters: 'Explore Pricing Plans' },
  });

  const ctaBase = engine.createNode(page1.id, {
    id: 'rect_cta_bg',
    type: NODE_TYPES.RECTANGLE,
    name: 'Button Base',
    position: { x: 100, y: 300 },
    size: { width: 160, height: 44 },
  });

  const compRes = createComponentFromSelection({
    documentEngine: engine,
    documentId: doc.id,
    pageId: page1.id,
    nodeIds: [ctaBase.id],
    name: 'Primary CTA',
  });
  engine.updateNode(compRes.component.id, {
    componentMeta: { description: 'Reusable call to action button' },
  });
  const mainComponent = engine.getNode(compRes.component.id);

  const heroImageShape = engine.createNode(page1.id, {
    id: 'img_hero_banner',
    type: NODE_TYPES.RECTANGLE,
    name: 'Hero Photo',
    parentId: heroFrame.id,
    position: { x: 320, y: 120 },
    size: { width: 320, height: 200 },
    fills: [{
      type: 'IMAGE',
      assetId: 'ast_hero',
      fileName: 'hero-banner.png',
      scaleMode: 'FILL',
      visible: true,
      opacity: 1,
      src: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJ',
    }],
  });

  const arrowNode = engine.createNode(page1.id, {
    id: 'line_arrow',
    type: NODE_TYPES.LINE,
    name: 'Connector Line',
    position: { x: 100, y: 500 },
    size: { width: 120, height: 2 },
    metadata: { variant: 'arrow', endCap: 'ARROW' },
  });

  const vecNode = engine.createNode(page1.id, {
    id: 'vec_badge',
    type: NODE_TYPES.VECTOR,
    name: 'Star Mark',
    position: { x: 500, y: 500 },
    size: { width: 32, height: 32 },
    vectorPath: {
      fillRule: 'nonzero',
      contours: [{
        closed: true,
        segments: [
          { x: 16, y: 0, handleIn: null, handleOut: null, pointType: 'CORNER' },
          { x: 32, y: 32, handleIn: null, handleOut: null, pointType: 'CORNER' },
          { x: 0, y: 32, handleIn: null, handleOut: null, pointType: 'CORNER' },
        ],
      }],
    },
  });

  // Page 2 objects (including deep nested layers & instance & XSS test name)
  const paymentFrame = engine.createNode(page2.id, {
    id: 'frm_payment',
    type: NODE_TYPES.FRAME,
    name: 'Payment Box',
    position: { x: 120, y: 80 },
    size: { width: 520, height: 420 },
  });

  const fieldsGroup = engine.createNode(page2.id, {
    id: 'grp_fields',
    type: NODE_TYPES.GROUP,
    name: 'Card Fields',
    parentId: paymentFrame.id,
    position: { x: 140, y: 140 },
    size: { width: 420, height: 180 },
  });

  const totalText = engine.createNode(page2.id, {
    id: 'txt_total',
    type: NODE_TYPES.TEXT,
    name: 'Total Label',
    parentId: fieldsGroup.id,
    position: { x: 160, y: 160 },
    size: { width: 240, height: 28 },
    text: { characters: 'Subtotal $99.00 due today' },
  });

  const instRes = createInstanceFromComponent({
    documentEngine: engine,
    componentId: mainComponent.componentId,
    pageId: page2.id,
    parentId: paymentFrame.id,
    name: 'Checkout CTA',
  });
  const ctaInstance = instRes.instance;

  const badgeEllipse = engine.createNode(page2.id, {
    id: 'ell_avatar',
    type: NODE_TYPES.ELLIPSE,
    name: 'Avatar Ring',
    parentId: fieldsGroup.id,
    position: { x: 160, y: 220 },
    size: { width: 40, height: 40 },
  });

  const xssRect = engine.createNode(page2.id, {
    id: 'rect_xss',
    type: NODE_TYPES.RECTANGLE,
    name: '<img src=x onerror=alert(1)> Card Surface',
    parentId: fieldsGroup.id,
    position: { x: 220, y: 220 },
    size: { width: 120, height: 40 },
  });

  const lockedNested = engine.createNode(page2.id, {
    id: 'rect_locked_seal',
    type: NODE_TYPES.RECTANGLE,
    name: 'Security Seal Locked',
    parentId: fieldsGroup.id,
    position: { x: 360, y: 220 },
    size: { width: 32, height: 32 },
    locked: true,
  });

  const projectAssets = [
    { id: 'ast_hero', fileName: 'hero-banner.png', mimeType: 'image/png' },
  ];

  return {
    engine,
    doc,
    page1,
    page2,
    projectAssets,
    nodes: {
      sectionPromo,
      heroFrame,
      navGroup,
      navText,
      mainComponent,
      heroImageShape,
      arrowNode,
      vecNode,
      paymentFrame,
      fieldsGroup,
      totalText,
      ctaInstance,
      badgeEllipse,
      xssRect,
      lockedNested,
    },
  };
}

test('Stage 14.7 template, SVG sprite & CSS structure verification (UI3 Dark, Find-only, zero inline CSP risks)', async () => {
  const root = path.resolve(process.cwd());
  const sidebarSrc = await readFile(path.join(root, 'apps/web/views/partials/left-sidebar.ejs'), 'utf8');
  const spriteSrc = await readFile(path.join(root, 'apps/web/views/partials/svg-sprite.ejs'), 'utf8');
  const cssSrc = await readFile(path.join(root, 'apps/web/public/css/editor.css'), 'utf8');

  // Monoline SVG symbols added cleanly
  assert.ok(spriteSrc.includes('id="ico-settings"'), 'svg-sprite must define #ico-settings');
  assert.ok(spriteSrc.includes('id="ico-filter-all"'), 'svg-sprite must define #ico-filter-all');
  assert.ok(spriteSrc.includes('id="ico-shape-filter"'), 'svg-sprite must define #ico-shape-filter');
  assert.ok(spriteSrc.includes('id="ico-other"'), 'svg-sprite must define #ico-other');

  // Exact filter order & labels (Find mode ONLY, NO Replace, plus Match case & Whole words)
  const optionMatches = [...sidebarSrc.matchAll(/data-search-filter-option="([^"]+)"/g)];
  assert.equal(optionMatches.length, 1, 'EJS renders single loop-based option template cleanly');
  const labelsExpected = ['All', 'Text', 'Frame / Group', 'Component', 'Instance', 'Image', 'Shape', 'Other'];
  for (const label of labelsExpected) {
    assert.ok(sidebarSrc.includes(`label: '${label}'`), `left-sidebar.ejs must define filter ${label}`);
  }
  let prevIdx = -1;
  for (const id of ['all', 'text', 'frame-group', 'component', 'instance', 'image', 'shape', 'other']) {
    const idx = sidebarSrc.indexOf(`id: '${id}'`);
    assert.ok(idx > prevIdx, `Filter ${id} must appear in exact specification order`);
    prevIdx = idx;
  }

  assert.ok(sidebarSrc.includes('data-search-mode-item="find"'), 'Menu includes Find mode item');
  assert.ok(sidebarSrc.includes('data-search-option-toggle="matchCase"'), 'Menu includes Match case option');
  assert.ok(sidebarSrc.includes('data-search-option-toggle="wholeWords"'), 'Menu includes Whole words option');
  assert.ok(sidebarSrc.includes('data-sidebar-search-chips'), 'Header includes active filter chips container');

  // Must NOT render old separate All toolbar dropdown trigger & must NOT add Replace UI
  assert.equal(sidebarSrc.includes('data-search-filter-trigger'), false, 'Separate [All v] toolbar trigger must not exist');
  assert.equal(sidebarSrc.includes('sidebar-search-toolbar'), false, 'Separate filter toolbar row must not exist');
  assert.equal(/\bReplace\b/i.test(sidebarSrc), false, 'Find mode only — no Replace text or control in left-sidebar.ejs');

  // CSP safety: no inline styles or inline event handlers in left-sidebar.ejs
  assert.equal(/\sstyle=/.test(sidebarSrc), false, 'No inline style attributes allowed in left-sidebar.ejs');
  assert.equal(/\son[a-z]+\s*=/.test(sidebarSrc), false, 'No inline event handlers allowed in left-sidebar.ejs');

  // Full-width search input, active Settings menu trigger, and chip CSS present
  assert.ok(cssSrc.includes('.sidebar-pages-section.is-search-mode'), 'Search mode header style present');
  assert.ok(cssSrc.includes('.sidebar-search-input-wrap'), 'Full-width search input wrap style present');
  assert.ok(cssSrc.includes('.sidebar-search-chips'), 'Active filter chips style present');
  assert.ok(cssSrc.includes('.sidebar-search-chip'), 'Individual chip style present');
  assert.ok(cssSrc.includes('.sidebar-search-filter-menu .menu-item-check--left'), 'Left-gutter checkmark style present');
});

test('Stage 14.7 editor-core searchDocumentContent covers all 8 filters, all pages, nested children, metadata & zero mutations', () => {
  const fixture = buildMultiCategoryDocument();
  const { engine, doc, projectAssets } = fixture;
  const revBefore = engine.getDocument(doc.id).revision;
  const snapshotBefore = engine.serializeDocument(doc.id);

  // Empty / whitespace queries produce clean empty result list
  assert.equal(searchDocumentContent({ documentEngine: engine, documentId: doc.id, query: '' }).results.length, 0);
  assert.equal(searchDocumentContent({ documentEngine: engine, documentId: doc.id, query: '   ', filter: 'all' }).results.length, 0);

  // 1. All combines Pages + all node categories across both pages with zero duplicates
  const allMatches = searchDocumentContent({
    documentEngine: engine,
    documentId: doc.id,
    query: 'flow',
    filter: 'all',
    projectAssets,
  });
  assert.equal(allMatches.results.some((r) => r.kind === 'page' && r.name === 'Checkout Flow'), true);

  // 2. Text category matches node name AND actual text characters across inactive pages
  const byChars = searchDocumentContent({
    documentEngine: engine,
    documentId: doc.id,
    query: 'subtotal $99',
    filter: 'text',
    projectAssets,
  });
  assert.equal(byChars.results.length, 1);
  assert.equal(byChars.results[0].nodeId, fixture.nodes.totalText.id);
  assert.equal(byChars.results[0].pageId, fixture.page2.id);
  assert.equal(byChars.results[0].contextLabel, 'Checkout Flow › Payment Box › Card Fields');
  assert.ok(byChars.results[0].matchedSnippet.includes('Subtotal $99.00'));

  // Text search excludes non-text nodes matching text keywords
  const textOnly = searchDocumentContent({
    documentEngine: engine,
    documentId: doc.id,
    query: 'cta',
    filter: 'text',
    projectAssets,
  });
  assert.equal(textOnly.results.length, 0);

  // 3. Frame / Group filter returns ONLY Frames and Groups
  const frameGroupRes = searchDocumentContent({
    documentEngine: engine,
    documentId: doc.id,
    query: 'nav',
    filter: 'frame-group',
    projectAssets,
  });
  assert.equal(frameGroupRes.results.length, 1);
  assert.equal(frameGroupRes.results[0].nodeId, fixture.nodes.navGroup.id);
  assert.equal(frameGroupRes.results[0].typeLabel, 'Group');

  // 4. Component filter matches name & componentMeta.description
  const compByDesc = searchDocumentContent({
    documentEngine: engine,
    documentId: doc.id,
    query: 'reusable call',
    filter: 'component',
    projectAssets,
  });
  assert.equal(compByDesc.results.length, 1);
  assert.equal(compByDesc.results[0].nodeId, fixture.nodes.mainComponent.id);
  assert.equal(compByDesc.results[0].typeLabel, 'Component');

  // 5. Instance filter matches instance name and main Component name
  const instRes = searchDocumentContent({
    documentEngine: engine,
    documentId: doc.id,
    query: 'primary cta',
    filter: 'instance',
    projectAssets,
  });
  assert.equal(instRes.results.length, 1);
  assert.equal(instRes.results[0].nodeId, fixture.nodes.ctaInstance.id);
  assert.equal(instRes.results[0].typeLabel, 'Instance');
  assert.equal(instRes.results[0].matchedSnippet, 'From Primary CTA');

  // 6. Image filter matches asset filename metadata and excludes inline base64 URIs
  const imgRes = searchDocumentContent({
    documentEngine: engine,
    documentId: doc.id,
    query: 'hero-banner.png',
    filter: 'image',
    projectAssets,
  });
  assert.equal(imgRes.results.length, 1);
  assert.equal(imgRes.results[0].nodeId, fixture.nodes.heroImageShape.id);
  assert.equal(imgRes.results[0].typeLabel, 'Image');

  const base64Query = searchDocumentContent({
    documentEngine: engine,
    documentId: doc.id,
    query: 'iVBORw0KGgo',
    filter: 'image',
    projectAssets,
  });
  assert.equal(base64Query.results.length, 0, 'Inline base64 image blobs must not match search queries');

  // 7. Shape filter returns Ellipse / Vector / Line-Arrow and matches shape subtype keywords
  const arrowRes = searchDocumentContent({
    documentEngine: engine,
    documentId: doc.id,
    query: 'arrow',
    filter: 'shape',
    projectAssets,
  });
  assert.equal(arrowRes.results.length, 1);
  assert.equal(arrowRes.results[0].nodeId, fixture.nodes.arrowNode.id);
  assert.equal(arrowRes.results[0].typeLabel, 'Arrow');

  const ellipseRes = searchDocumentContent({
    documentEngine: engine,
    documentId: doc.id,
    query: 'avatar',
    filter: 'shape',
    projectAssets,
  });
  assert.equal(ellipseRes.results.length, 1);
  assert.equal(ellipseRes.results[0].nodeId, fixture.nodes.badgeEllipse.id);
  assert.equal(ellipseRes.results[0].typeLabel, 'Ellipse');

  // Ensure image-filled rectangle is NOT duplicated under Shape when filtering All
  const allHeroPhoto = searchDocumentContent({
    documentEngine: engine,
    documentId: doc.id,
    query: 'hero',
    filter: 'all',
    projectAssets,
  });
  const heroIds = allHeroPhoto.results.map((r) => r.id);
  assert.equal(new Set(heroIds).size, heroIds.length, 'Zero duplicate results in All mode');

  // 8. Other filter matches Section nodes cleanly
  const otherRes = searchDocumentContent({
    documentEngine: engine,
    documentId: doc.id,
    query: 'promo',
    filter: 'other',
    projectAssets,
  });
  assert.equal(otherRes.results.length, 1);
  assert.equal(otherRes.results[0].nodeId, fixture.nodes.sectionPromo.id);
  assert.equal(otherRes.results[0].typeLabel, 'Section');

  // 9. Match case option strictly respects letter casing across Pages & Nodes
  const caseMiss = searchDocumentContent({
    documentEngine: engine,
    documentId: doc.id,
    query: 'checkout',
    filter: 'all',
    matchCase: true,
    projectAssets,
  });
  assert.equal(caseMiss.results.length, 0, 'matchCase:true must not match "Checkout" for lowercase "checkout"');

  const caseHit = searchDocumentContent({
    documentEngine: engine,
    documentId: doc.id,
    query: 'Checkout',
    filter: 'all',
    matchCase: true,
    projectAssets,
  });
  assert.equal(caseHit.results.some((r) => r.kind === 'page' && r.name === 'Checkout Flow'), true);
  assert.equal(caseHit.results.some((r) => r.nodeId === fixture.nodes.ctaInstance.id), true);

  // Synthetic lowercase keywords ('rect') must not bypass matchCase:true
  const syntheticCaseMiss = searchDocumentContent({
    documentEngine: engine,
    documentId: doc.id,
    query: 'rect',
    filter: 'shape',
    matchCase: true,
    projectAssets,
  });
  assert.equal(syntheticCaseMiss.results.length, 0);

  // 10. Whole words option requires word boundaries across names & text content
  const wordPartialMiss = searchDocumentContent({
    documentEngine: engine,
    documentId: doc.id,
    query: 'Plan',
    filter: 'text',
    wholeWords: true,
    projectAssets,
  });
  assert.equal(wordPartialMiss.results.length, 0, 'wholeWords:true must not match "Plans" when searching "Plan"');

  const wordFullHit = searchDocumentContent({
    documentEngine: engine,
    documentId: doc.id,
    query: 'Plans',
    filter: 'text',
    wholeWords: true,
    projectAssets,
  });
  assert.equal(wordFullHit.results.length, 1);
  assert.equal(wordFullHit.results[0].nodeId, fixture.nodes.navText.id);

  // Combined Match case + Whole words on numeric/currency phrase vs prefix
  const combinedMiss = searchDocumentContent({
    documentEngine: engine,
    documentId: doc.id,
    query: 'subtotal $99',
    filter: 'text',
    matchCase: true,
    wholeWords: true,
    projectAssets,
  });
  assert.equal(combinedMiss.results.length, 0);

  const combinedPartialDigitMiss = searchDocumentContent({
    documentEngine: engine,
    documentId: doc.id,
    query: 'Subtotal $9',
    filter: 'text',
    matchCase: true,
    wholeWords: true,
    projectAssets,
  });
  assert.equal(combinedPartialDigitMiss.results.length, 0);

  const combinedHit = searchDocumentContent({
    documentEngine: engine,
    documentId: doc.id,
    query: 'Subtotal $99',
    filter: 'text',
    matchCase: true,
    wholeWords: true,
    projectAssets,
  });
  assert.equal(combinedHit.results.length, 1);
  assert.equal(combinedHit.results[0].nodeId, fixture.nodes.totalText.id);

  // Document engine strictly untouched
  assert.equal(engine.getDocument(doc.id).revision, revBefore);
  assert.equal(engine.serializeDocument(doc.id), snapshotBefore);
});

test('Stage 14.7 Sidebar Search UI activation, icons, full-width mode, filter dropdown, live search, navigation, XSS safety & zero autosave', async () => {
  const dom = createSidebarDomHarness();
  const prevFetch = globalThis.fetch;

  try {
    const fixture = buildMultiCategoryDocument();
    const { engine, doc, page1, page2, projectAssets, nodes } = fixture;

    dom.projectMetaEl.textContent = JSON.stringify({ id: doc.id, slug: doc.id, revision: 3 });

    const savedRequests = [];
    globalThis.fetch = async (url, opts) => {
      savedRequests.push({ url, opts });
      return { ok: true, status: 200, json: async () => ({ revision: 4 }) };
    };

    const bus = createEventBus();
    const selectionEngine = createSelectionEngine({ documentEngine: engine, documentId: doc.id });
    const historyManager = createHistoryManager({
      maxEntries: 50,
      getSelection: () => selectionEngine.getSelectedNodeIds(),
      restoreSelection: (ids) => selectionEngine.selectMultiple(ids),
    });
    selectionEngine.setHistoryManager(historyManager);

    const historyEvents = [];
    const navEvents = [];
    const toastEvents = [];
    historyManager.onChange((p) => {
      historyEvents.push(p);
      bus.emit('history:changed', p);
    });
    bus.on('search:navigate', (p) => navEvents.push(p));
    bus.on('toast:show', (p) => toastEvents.push(p));

    const state = {
      engine,
      selectionEngine,
      historyManager,
      documentId: doc.id,
      projectAssets,
      expandedIds: new Set([nodes.sectionPromo.id]), // Note: Page 2 frames intentionally collapsed
    };

    initAutosave({ state, bus });

    const layersApi = initLayersPanel({
      state,
      bus,
      getActivePage,
      getNodeIconId,
      layerOps,
    });

    const pagesApi = initPagesPanel({
      state,
      bus,
      layersApi,
      searchOps,
      getActivePage,
      getPages,
    });

    const searchApi = pagesApi.searchApi;
    const revBefore = engine.getDocument(doc.id).revision;
    const snapBefore = engine.serializeDocument(doc.id);

    // Initial state: Search Mode closed, icons normal, Pages & Layers visible
    assert.equal(searchApi.isOpen(), false);
    assert.equal(dom.searchToggleIcon.use.getAttribute('href'), '#ico-search');
    assert.equal(dom.addPageIcon.use.getAttribute('href'), '#ico-plus');
    assert.equal(dom.pagesTriggerEl.hidden, false);
    assert.equal(dom.pagesBodyEl.hidden, false);
    assert.equal(dom.layersSectionEl.hidden, false);
    assert.equal(dom.searchInputWrapEl.hidden, true);
    assert.equal(dom.searchPanelEl.hidden, true);

    // 1. Click Search icon -> activates Search Mode
    dom.searchToggleBtn.click();
    assert.equal(searchApi.isOpen(), true);
    assert.equal(dom.pagesSectionEl.classList.contains('is-search-mode'), true);
    assert.equal(dom.searchInputWrapEl.hidden, false);
    assert.equal(dom.searchPanelEl.hidden, false);
    assert.equal(dom.pagesTriggerEl.hidden, true);
    assert.equal(dom.pagesBodyEl.hidden, true);
    assert.equal(dom.layersSectionEl.hidden, true);

    // 2. Search icon swapped to ACTIVE Settings/Filter icon; '+' swapped to Close 'X'
    assert.equal(dom.searchToggleIcon.use.getAttribute('href'), '#ico-settings');
    assert.equal(dom.searchToggleBtn.disabled, false);
    assert.equal(dom.searchToggleBtn.getAttribute('aria-disabled'), 'false');
    assert.equal(dom.searchToggleBtn.getAttribute('aria-haspopup'), 'menu');
    assert.equal(dom.searchToggleBtn.getAttribute('aria-expanded'), 'false');
    assert.equal(dom.addPageIcon.use.getAttribute('href'), '#ico-close');
    assert.equal(dom.addPageBtn.getAttribute('aria-label'), 'Close search');

    // Clean initial state when query is empty; chips row hidden when default ('all', no options)
    assert.equal(dom.initialStateEl.hidden, false);
    assert.equal(dom.emptyStateEl.hidden, true);
    assert.equal(dom.resultsEl.hidden, true);
    assert.equal(dom.searchChipsEl.hidden, true);

    // 3. Settings dropdown: Find-only mode, 8 options in order, Match case & Whole words toggles
    assert.equal(searchApi.getFilter(), 'all');
    assert.equal(searchApi.getMatchCase(), false);
    assert.equal(searchApi.getWholeWords(), false);
    assert.equal(dom.findModeItemEl.getAttribute('aria-checked'), 'true');
    assert.equal(dom.filterOptionEls.size, 8);
    assert.equal(dom.filterOptionEls.get('all').classList.contains('is-active'), true);
    assert.equal(dom.filterOptionEls.get('all').getAttribute('aria-checked'), 'true');
    assert.equal(dom.matchCaseToggleEl.getAttribute('aria-checked'), 'false');
    assert.equal(dom.wholeWordsToggleEl.getAttribute('aria-checked'), 'false');

    // Click Settings button -> opens dropdown, sets aria-expanded="true", outside click and Escape close it
    dom.searchToggleBtn.click();
    assert.equal(searchApi.isFilterMenuOpen(), true);
    assert.equal(dom.filterMenuEl.hidden, false);
    assert.equal(dom.filterMenuEl.classList.contains('is-fixed'), true);
    assert.equal(dom.searchToggleBtn.getAttribute('aria-expanded'), 'true');
    assert.equal(dom.searchToggleBtn.classList.contains('is-active'), true);

    dom.dispatchDocPointerDown(dom.outsideEl);
    assert.equal(searchApi.isFilterMenuOpen(), false);
    assert.equal(dom.searchToggleBtn.getAttribute('aria-expanded'), 'false');
    assert.equal(searchApi.isOpen(), true, 'Outside click closes filter menu, keeps Search Mode open');

    dom.searchToggleBtn.click();
    assert.equal(searchApi.isFilterMenuOpen(), true);
    dom.dispatchDocKeyDown('Escape');
    assert.equal(searchApi.isFilterMenuOpen(), false);
    assert.equal(searchApi.isOpen(), true, 'Escape closes filter menu, keeps Search Mode open');

    // 4. Live search without Enter (debounced) across all pages
    dom.searchInputEl.value = 'Subtotal $99';
    dom.searchInputEl.dispatchEvent({ type: 'input' });
    await new Promise((r) => setTimeout(r, 150));

    assert.equal(dom.initialStateEl.hidden, true);
    assert.equal(dom.emptyStateEl.hidden, true);
    assert.equal(dom.resultsEl.hidden, false);
    const resultButtons = dom.resultsEl.querySelectorAll('[data-search-result-index]');
    assert.equal(resultButtons.length, 1);
    assert.equal(resultButtons[0].dataset.searchResultNodeId, nodes.totalText.id);
    assert.ok(resultButtons[0].textContent.includes('Total Label'));
    assert.ok(resultButtons[0].textContent.includes('Checkout Flow › Payment Box › Card Fields'));

    // Switching filter to 'shape' excludes Text result, displays Shape chip & informative empty state
    dom.searchToggleBtn.click();
    dom.filterOptionEls.get('shape').click();
    assert.equal(searchApi.isFilterMenuOpen(), false, 'Selecting filter closes dropdown automatically');
    assert.equal(searchApi.getFilter(), 'shape');
    assert.equal(dom.searchChipsEl.hidden, false);
    assert.equal(dom.searchChipsEl.querySelectorAll('[data-search-chip]').length, 1);
    assert.ok(dom.searchChipsEl.textContent.includes('Shape'));
    assert.equal(dom.emptyStateEl.hidden, false);
    assert.equal(dom.resultsEl.hidden, true);

    // Switching filter to 'text' and enabling Match case & Whole words shows 3 chips ([Text x] [Match case x] [Whole words x])
    dom.searchToggleBtn.click();
    dom.filterOptionEls.get('text').click();
    dom.searchToggleBtn.click();
    dom.matchCaseToggleEl.click();
    dom.searchToggleBtn.click();
    dom.wholeWordsToggleEl.click();
    assert.equal(searchApi.getFilter(), 'text');
    assert.equal(searchApi.getMatchCase(), true);
    assert.equal(searchApi.getWholeWords(), true);
    assert.equal(dom.matchCaseToggleEl.getAttribute('aria-checked'), 'true');
    assert.equal(dom.wholeWordsToggleEl.getAttribute('aria-checked'), 'true');
    assert.equal(dom.searchToggleBtn.classList.contains('has-active-filters'), true);
    assert.equal(dom.searchChipsEl.querySelectorAll('[data-search-chip]').length, 3);
    assert.ok(dom.searchChipsEl.textContent.includes('Text'));
    assert.ok(dom.searchChipsEl.textContent.includes('Match case'));
    assert.ok(dom.searchChipsEl.textContent.includes('Whole words'));
    assert.equal(dom.resultsEl.querySelectorAll('[data-search-result-index]').length, 1);

    // Changing query to lowercase with Match case ON yields 0 matches; removing Match case chip restores match!
    dom.searchInputEl.value = 'subtotal $99';
    dom.searchInputEl.dispatchEvent({ type: 'input' });
    await new Promise((r) => setTimeout(r, 150));
    assert.equal(dom.emptyStateEl.hidden, false);
    assert.equal(dom.resultsEl.hidden, true);

    dom.searchChipsEl.querySelector('[data-search-chip-remove="matchCase"]').click();
    assert.equal(searchApi.getMatchCase(), false);
    assert.equal(dom.searchChipsEl.querySelectorAll('[data-search-chip]').length, 2);
    assert.equal(dom.emptyStateEl.hidden, true);
    assert.equal(dom.resultsEl.querySelectorAll('[data-search-result-index]').length, 1);

    // Removing remaining chips restores default ('all', no chips)
    dom.searchChipsEl.querySelector('[data-search-chip-remove="wholeWords"]').click();
    dom.searchChipsEl.querySelector('[data-search-chip-remove="filter"]').click();
    assert.equal(searchApi.getFilter(), 'all');
    assert.equal(searchApi.getWholeWords(), false);
    assert.equal(dom.searchChipsEl.hidden, true);
    assert.equal(dom.searchToggleBtn.classList.contains('has-active-filters'), false);

    // Verify no autosave requests or document mutations occurred during searching/filtering!
    assert.equal(savedRequests.length, 0, 'Searching & filtering must never trigger autosave');
    assert.equal(historyEvents.length, 0, 'Searching & filtering must never mutate history');
    assert.equal(engine.getDocument(doc.id).revision, revBefore, 'Searching & filtering must never increment document revision');
    assert.equal(engine.serializeDocument(doc.id), snapBefore, 'Searching & filtering must never mutate document snapshot');

    // 5. XSS payload check: node name with HTML tags renders strictly as plain text
    dom.searchInputEl.value = '<img src=x';
    dom.searchInputEl.dispatchEvent({ type: 'input' });
    await new Promise((r) => setTimeout(r, 150));
    assert.equal(dom.resultsEl.querySelectorAll('img').length, 0, 'HTML tags in node names must never be injected as DOM elements');
    assert.ok(dom.resultsEl.textContent.includes('<img src=x onerror=alert(1)> Card Surface'));

    // 6. Click nested result on Page 2 -> switches page, expands collapsed ancestors, selects object, syncs Layers & Canvas
    const xssResultBtn = dom.resultsEl.querySelectorAll('[data-search-result-index]')[0];
    const posBefore = { ...engine.getNode(nodes.xssRect.id).position };
    const sizeBefore = { ...engine.getNode(nodes.xssRect.id).size };

    xssResultBtn.click();
    assert.equal(engine.getDocument(doc.id).activePageId, page2.id, 'Result click switches to target page');
    assert.equal(state.expandedIds.has(nodes.paymentFrame.id), true, 'Outer frame ancestor expanded');
    assert.equal(state.expandedIds.has(nodes.fieldsGroup.id), true, 'Inner group ancestor expanded');
    assert.equal(selectionEngine.getPrimarySelectedNodeId(), nodes.xssRect.id, 'Result node selected in editor');

    const revealedLayerRow = dom.layersTreeEl.querySelector(`[data-layer-id="${nodes.xssRect.id}"]`);
    assert.ok(revealedLayerRow, 'Target layer exists in Layers DOM');
    assert.equal(revealedLayerRow.hidden, false, 'Revealed nested layer row is unhidden in Layers hierarchy');
    assert.equal(revealedLayerRow.classList.contains('is-selected'), true, 'Layers row is highlighted selected');
    assert.equal(navEvents.length, 1);
    assert.deepEqual(navEvents[0], { pageId: page2.id, nodeId: nodes.xssRect.id, selectable: true });

    // Position and size remain unmodified
    assert.deepEqual(engine.getNode(nodes.xssRect.id).position, posBefore);
    assert.deepEqual(engine.getNode(nodes.xssRect.id).size, sizeBefore);
    assert.equal(historyEvents.length, 0, 'Navigation must not record edit history');

    // Clicking a locked node reveals it without mutating locked flag and shows non-destructive toast
    dom.searchInputEl.value = 'Security Seal Locked';
    dom.searchInputEl.dispatchEvent({ type: 'input' });
    await new Promise((r) => setTimeout(r, 150));
    const lockedBtn = dom.resultsEl.querySelectorAll('[data-search-result-index]')[0];
    lockedBtn.click();
    assert.equal(engine.getNode(nodes.lockedNested.id).locked, true, 'Locked node stays locked');
    assert.ok(toastEvents.some((t) => /locked/i.test(t.message)));

    // 7. Click 'X' button (addPageBtn in Search Mode) -> closes Search Mode, resets filters/options, does NOT add a page, restores sidebar
    dom.searchToggleBtn.click();
    dom.matchCaseToggleEl.click();
    assert.equal(dom.searchChipsEl.hidden, false);

    const pageCountBeforeClose = engine.getDocument(doc.id).pageIds.length;
    dom.addPageBtn.click();
    assert.equal(searchApi.isOpen(), false);
    assert.equal(searchApi.getFilter(), 'all');
    assert.equal(searchApi.getMatchCase(), false);
    assert.equal(searchApi.getWholeWords(), false);
    assert.equal(dom.searchChipsEl.hidden, true);
    assert.equal(engine.getDocument(doc.id).pageIds.length, pageCountBeforeClose, 'Clicking X must NOT add a page');
    assert.equal(dom.pagesSectionEl.classList.contains('is-search-mode'), false);
    assert.equal(dom.searchInputWrapEl.hidden, true);
    assert.equal(dom.searchPanelEl.hidden, true);
    assert.equal(dom.pagesTriggerEl.hidden, false);
    assert.equal(dom.pagesBodyEl.hidden, false);
    assert.equal(dom.layersSectionEl.hidden, false);
    assert.equal(dom.searchToggleIcon.use.getAttribute('href'), '#ico-search');
    assert.equal(dom.searchToggleBtn.disabled, false);
    assert.equal(dom.addPageIcon.use.getAttribute('href'), '#ico-plus');
    assert.equal(dom.addPageBtn.getAttribute('aria-label'), 'Add page');

    // 8. Normal '+' button behavior restored after Search Mode exits
    dom.addPageBtn.click();
    assert.equal(engine.getDocument(doc.id).pageIds.length, pageCountBeforeClose + 1, 'Normal Add page restored after closing Search Mode');
    assert.equal(engine.getDocument(doc.id).pageIds[0], page1.id);

    pagesApi.destroy();
    layersApi.destroy();
  } finally {
    globalThis.fetch = prevFetch;
    dom.restore();
  }
});

test('Stage 14.7 live HTTP SSR check: editor view renders unified sidebar search markup, Find-only options & chips container cleanly', async () => {
  await withIsolatedServer(async ({ baseUrl }) => {
    const admin = await bootstrapAdminClient(baseUrl);
    const project = await createAuthenticatedEditorProject(admin, {
      title: 'Stage 14.7 Search SSR',
      template: 'blank',
    });

    const pageRes = await admin.getHtml(project.editorUrl);
    assert.equal(pageRes.res.status, 200);
    assert.ok(pageRes.text.includes('id="ico-settings"'));
    assert.ok(pageRes.text.includes('id="ico-filter-all"'));
    assert.ok(pageRes.text.includes('id="ico-shape-filter"'));
    assert.ok(pageRes.text.includes('id="ico-other"'));
    assert.ok(pageRes.text.includes('data-sidebar-search-panel'));
    assert.ok(pageRes.text.includes('data-sidebar-search-chips'));
    assert.ok(pageRes.text.includes('data-search-filter-menu'));
    assert.ok(pageRes.text.includes('data-search-mode-item="find"'));
    assert.ok(pageRes.text.includes('data-search-option-toggle="matchCase"'));
    assert.ok(pageRes.text.includes('data-search-option-toggle="wholeWords"'));
    assert.ok(pageRes.text.includes('data-sidebar-search-input'));
    assert.ok(pageRes.text.includes('Frame / Group'));
    assert.equal(pageRes.text.includes('data-search-filter-trigger'), false);
    assert.equal(/>Replace</i.test(pageRes.text), false);
  });
});
