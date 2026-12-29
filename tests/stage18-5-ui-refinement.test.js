import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { registerHooks } from 'node:module';
import path from 'node:path';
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

const PKG_VERSION = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'package.json'), 'utf8')).version;

const { NODE_TYPES, createDocumentEngine } = await import('../packages/document-engine/src/index.js');
const { createHistoryManager, createSelectionEngine } = await import('../packages/editor-core/src/index.js');
const { createEventBus } = await import('../apps/web/public/js/core/eventBus.js');
const { initCustomDropdowns, setCustomDropdownValue } = await import('../apps/web/public/js/components/dropdown.js');
const { initDeveloperPanel } = await import('../apps/web/public/js/components/developerPanel.js');
const { initModeController } = await import('../apps/web/public/js/core/modeController.js');
const {
  PANEL_LIMITS,
  WORKSPACE_PANEL_STORAGE_KEY,
  initWorkspacePanels,
} = await import('../apps/web/public/js/core/workspaceLayout.js');
const { initToolbar } = await import('../apps/web/public/js/components/toolbar.js');
const { initImageImporter } = await import('../apps/web/public/js/editor/imageImporter.js');
const { initAutosave } = await import('../apps/web/public/js/core/autosave.js');
const {
  bootstrapAdminClient,
  createAuthenticatedEditorProject,
  withIsolatedServer,
} = await import('./helpers/testServer.js');

function createDomEnv() {
  const prevDoc = globalThis.document;
  const prevWin = globalThis.window;
  const prevCustomEvent = globalThis.CustomEvent;
  const prevEvent = globalThis.Event;
  const prevNode = globalThis.Node;

  const docListeners = new Map();
  const winListeners = new Map();
  const rootCssVars = new Map();

  class FakeNode {}

  function addL(map, type, fn, opts) {
    const cap = Boolean(typeof opts === 'boolean' ? opts : opts?.capture);
    if (!map.has(type)) map.set(type, []);
    map.get(type).push({ fn, capture: cap });
  }
  function remL(map, type, fn, opts) {
    const cap = Boolean(typeof opts === 'boolean' ? opts : opts?.capture);
    if (!map.has(type)) return;
    map.set(type, map.get(type).filter((e) => e.fn !== fn || e.capture !== cap));
  }
  function dispatchMap(map, type, event, captureOnly = null) {
    for (const entry of [...(map.get(type) || [])]) {
      if (captureOnly !== null && entry.capture !== captureOnly) continue;
      entry.fn(event);
    }
  }

  function makeClassList(el) {
    const set = new Set();
    return {
      add: (...cls) => {
        cls.forEach((c) => c && set.add(c));
        el._className = Array.from(set).join(' ');
      },
      remove: (...cls) => {
        cls.forEach((c) => set.delete(c));
        el._className = Array.from(set).join(' ');
      },
      toggle: (c, f) => {
        const next = f === undefined ? !set.has(c) : Boolean(f);
        if (next) set.add(c);
        else set.delete(c);
        el._className = Array.from(set).join(' ');
        return next;
      },
      contains: (c) => set.has(c),
    };
  }

  function matchSelector(el, sel) {
    const parts = sel.split(',').map((s) => s.trim()).filter(Boolean);
    for (const part of parts) {
      if (part === '[data-component="custom-dropdown"]' && el.dataset?.component === 'custom-dropdown') return true;
      if (part === '[data-dropdown-role="dev-preset"]' && el.dataset?.dropdownRole === 'dev-preset') return true;
      if (part === '[data-dropdown-role="dev-view"]' && el.dataset?.dropdownRole === 'dev-view') return true;
      if (part === '[data-custom-dropdown-trigger]' && el.hasAttribute?.('data-custom-dropdown-trigger')) return true;
      if (part === '[data-custom-dropdown-listbox]' && el.hasAttribute?.('data-custom-dropdown-listbox')) return true;
      if (part === '[data-custom-dropdown-value]' && el.hasAttribute?.('data-custom-dropdown-value')) return true;
      if (part === '[data-custom-dropdown-option]' && el.hasAttribute?.('data-custom-dropdown-option')) return true;
      if (part === '[data-dev-tabpanel]' && el.hasAttribute?.('data-dev-tabpanel')) return true;
      if (part === '[data-dev-code-tab]' && el.hasAttribute?.('data-dev-code-tab')) return true;
      if (part === '[data-dev-scope]' && el.hasAttribute?.('data-dev-scope')) return true;
      if (part === '[data-dev-use-tokens]' && el.hasAttribute?.('data-dev-use-tokens')) return true;
      if (part === '[data-dev-preset-note]' && el.hasAttribute?.('data-dev-preset-note')) return true;
      if (part === '[data-dev-selection-title]' && el.hasAttribute?.('data-dev-selection-title')) return true;
      if (part === '[data-dev-props="layout"]' && el.dataset?.devProps === 'layout') return true;
      if (part === '[data-dev-props="appearance"]' && el.dataset?.devProps === 'appearance') return true;
      if (part === '[data-dev-props="typography"]' && el.dataset?.devProps === 'typography') return true;
      if (part === '[data-dev-section="typography"]' && el.dataset?.devSection === 'typography') return true;
      if (part === '[data-dev-props="measurements"]' && el.dataset?.devProps === 'measurements') return true;
      if (part === '[data-dev-props="other"]' && el.dataset?.devProps === 'other') return true;
      if (part === '[data-dev-code-output]' && el.hasAttribute?.('data-dev-code-output')) return true;
      if (part === '[data-dev-copy-code]' && el.hasAttribute?.('data-dev-copy-code')) return true;
      if (part === '[data-dev-feedback]' && el.hasAttribute?.('data-dev-feedback')) return true;
      if (part === '[data-dev-tokens-list]' && el.hasAttribute?.('data-dev-tokens-list')) return true;
      if (part === '[data-dev-copy-tokens]' && el.hasAttribute?.('data-dev-copy-tokens')) return true;
      if (part === '[data-dev-assets-list]' && el.hasAttribute?.('data-dev-assets-list')) return true;
      if (part === '[data-dev-refresh-assets]' && el.hasAttribute?.('data-dev-refresh-assets')) return true;
      if (part === '[data-dev-download-handoff]' && el.hasAttribute?.('data-dev-download-handoff')) return true;
      if (part === '[data-dev-handoff-report]' && el.hasAttribute?.('data-dev-handoff-report')) return true;
      if (part === '.hf-select-option-label' && el.classList?.contains('hf-select-option-label')) return true;
      if (part === '[role="option"]' && el.getAttribute?.('role') === 'option') return true;
      if (part === '[role="menuitem"]' && el.getAttribute?.('role') === 'menuitem') return true;
      if (part === '[data-menu-trigger]' && el.hasAttribute?.('data-menu-trigger')) return true;
      if (part === '[data-dropdown-menu]' && el.hasAttribute?.('data-dropdown-menu')) return true;
      if (part === '[data-menu-action]' && el.hasAttribute?.('data-menu-action')) return true;
      if (part.startsWith('[data-value="')) {
        const val = part.slice('[data-value="'.length, -2);
        if (el.dataset?.value === val || el.getAttribute?.('data-value') === val) return true;
      }
    }
    return false;
  }

  function createEl(tag = 'div', { id = '', className = '', attrs = {}, textContent = '' } = {}) {
    const attrMap = new Map();
    const listeners = new Map();
    const children = [];
    const el = new FakeNode();
    el.tagName = tag.toUpperCase();
    el.id = id;
    el.type = tag === 'button' ? 'button' : '';
    el.hidden = false;
    el.disabled = false;
    el.checked = false;
    el.textContent = textContent;
    el.parentNode = null;
    el.children = children;
    el.dataset = {};
    el.style = {
      _props: new Map(),
      setProperty(k, v) { this._props.set(k, v); },
      getPropertyValue(k) { return this._props.get(k) || ''; },
    };
    el.classList = makeClassList(el);
    if (className) {
      el.classList.add(...className.split(/\s+/).filter(Boolean));
    }
    el._rect = { left: 40, top: 80, right: 240, bottom: 110, width: 200, height: 30 };
    el._focused = false;
    el.setAttribute = (k, v) => {
      attrMap.set(k, String(v));
      if (k === 'id') el.id = String(v);
      if (k.startsWith('data-')) {
        const camel = k.slice(5).replace(/-([a-z])/g, (_, ch) => ch.toUpperCase());
        el.dataset[camel] = String(v);
      }
    };
    el.getAttribute = (k) => (attrMap.has(k) ? attrMap.get(k) : null);
    el.hasAttribute = (k) => attrMap.has(k);
    el.removeAttribute = (k) => attrMap.delete(k);
    for (const [k, v] of Object.entries(attrs)) {
      el.setAttribute(k, v);
    }
    el.appendChild = (child) => {
      child.parentNode = el;
      children.push(child);
      return child;
    };
    el.replaceChildren = (...nodes) => {
      children.length = 0;
      for (const n of nodes) el.appendChild(n);
    };
    el.contains = (target) => {
      let cur = target;
      while (cur) {
        if (cur === el) return true;
        cur = cur.parentNode;
      }
      return false;
    };
    el.closest = (sel) => {
      let cur = el;
      while (cur) {
        if (matchSelector(cur, sel)) return cur;
        cur = cur.parentNode;
      }
      return null;
    };
    el.querySelectorAll = (sel) => {
      const out = [];
      const walk = (node) => {
        for (const c of node.children || []) {
          if (matchSelector(c, sel)) out.push(c);
          walk(c);
        }
      };
      walk(el);
      return out;
    };
    el.querySelector = (sel) => el.querySelectorAll(sel)[0] || null;
    el.getBoundingClientRect = () => el._rect;
    el.focus = () => {
      el._focused = true;
      doc.activeElement = el;
    };
    el.scrollIntoView = () => {};
    el.addEventListener = (type, fn, opts) => addL(listeners, type, fn, opts);
    el.removeEventListener = (type, fn, opts) => remL(listeners, type, fn, opts);
    el.dispatchEvent = (evt) => {
      if (!evt.target) evt.target = el;
      evt.currentTarget = el;
      dispatchMap(listeners, evt.type, evt, true);
      dispatchMap(listeners, evt.type, evt, false);
      return true;
    };
    el.dispatch = (type, extra = {}) => {
      const evt = {
        type,
        target: extra.target || el,
        currentTarget: el,
        defaultPrevented: false,
        preventDefault() { this.defaultPrevented = true; },
        stopPropagation() {},
        ...extra,
      };
      if (type === 'click') {
        dispatchMap(docListeners, 'click', evt, true);
      }
      dispatchMap(listeners, type, evt, true);
      dispatchMap(listeners, type, evt, false);
      return evt;
    };
    return el;
  }

  const byId = new Map();
  const bySelector = new Map();
  const bySelectorAll = new Map();

  const documentElement = createEl('html');
  documentElement.style.setProperty = (k, v) => rootCssVars.set(k, v);
  documentElement.style.getPropertyValue = (k) => rootCssVars.get(k) || '';

  const doc = {
    activeElement: null,
    documentElement,
    body: createEl('body'),
    createElement: (tag) => createEl(tag),
    getElementById: (id) => byId.get(id) || null,
    querySelector: (sel) => bySelector.get(sel) || null,
    querySelectorAll: (sel) => bySelectorAll.get(sel) || [],
    addEventListener: (t, fn, o) => addL(docListeners, t, fn, o),
    removeEventListener: (t, fn, o) => remL(docListeners, t, fn, o),
  };

  const win = {
    innerWidth: 1280,
    innerHeight: 800,
    location: {
      href: 'http://localhost/files/frame/doc-123',
      pathname: '/files/frame/doc-123',
      search: '',
      hash: '',
    },
    history: {
      pushState(_s, _t, url) {
        const u = new URL(url, 'http://localhost');
        win.location.href = u.href;
        win.location.pathname = u.pathname;
        win.location.search = u.search;
        win.location.hash = u.hash;
      },
    },
    addEventListener: (t, fn, o) => addL(winListeners, t, fn, o),
    removeEventListener: (t, fn, o) => remL(winListeners, t, fn, o),
    dispatchResize(width, height = 800) {
      win.innerWidth = width;
      win.innerHeight = height;
      for (const entry of [...(winListeners.get('resize') || [])]) {
        entry.fn({ type: 'resize' });
      }
    },
    dispatchWinEvent(type, event = {}) {
      for (const entry of [...(winListeners.get(type) || [])]) {
        entry.fn({ type, preventDefault() {}, ...event });
      }
    },
  };

  class FakeCustomEvent {
    constructor(type, init = {}) {
      this.type = type;
      this.detail = init.detail;
      this.bubbles = Boolean(init.bubbles);
    }
  }
  class FakeEvent {
    constructor(type, init = {}) {
      this.type = type;
      this.bubbles = Boolean(init.bubbles);
    }
  }

  globalThis.Node = FakeNode;
  globalThis.document = doc;
  globalThis.window = win;
  globalThis.CustomEvent = FakeCustomEvent;
  globalThis.Event = FakeEvent;

  return {
    createEl,
    doc,
    win,
    byId,
    bySelector,
    bySelectorAll,
    rootCssVars,
    emitDocKeydown(key, extra = {}) {
      const evt = {
        type: 'keydown',
        key,
        target: doc.activeElement || doc.body,
        defaultPrevented: false,
        preventDefault() { this.defaultPrevented = true; },
        stopPropagation() {},
        ...extra,
      };
      dispatchMap(docListeners, 'keydown', evt, true);
      dispatchMap(docListeners, 'keydown', evt, false);
      return evt;
    },
    emitDocClick(target) {
      const evt = { type: 'click', target, preventDefault() {}, stopPropagation() {} };
      dispatchMap(docListeners, 'click', evt, true);
      dispatchMap(docListeners, 'click', evt, false);
    },
    restore() {
      globalThis.document = prevDoc;
      globalThis.window = prevWin;
      globalThis.CustomEvent = prevCustomEvent;
      globalThis.Event = prevEvent;
      globalThis.Node = prevNode;
    },
  };
}

function buildCustomDropdownDom(createEl, { id, role, value, options }) {
  const root = createEl('div', {
    className: `hf-select hf-custom-dropdown`,
    attrs: {
      'data-component': 'custom-dropdown',
      'data-dropdown-role': role,
      'data-custom-dropdown-id': id,
      'data-value': value,
    },
  });
  const activeOpt = options.find((o) => o.value === value) || options[0];
  const trigger = createEl('button', {
    className: 'hf-select-trigger',
    attrs: {
      id,
      type: 'button',
      role: 'combobox',
      'aria-haspopup': 'listbox',
      'aria-expanded': 'false',
      'aria-controls': `${id}-listbox`,
      'data-custom-dropdown-trigger': '',
    },
  });
  const valueSpan = createEl('span', {
    className: 'hf-select-value',
    attrs: { 'data-custom-dropdown-value': '' },
    textContent: activeOpt.label,
  });
  trigger.appendChild(valueSpan);

  const listbox = createEl('div', {
    className: 'hf-select-listbox hf-custom-dropdown-listbox',
    attrs: {
      id: `${id}-listbox`,
      role: 'listbox',
      tabindex: '-1',
      'data-custom-dropdown-listbox': '',
    },
  });
  listbox.hidden = true;

  for (let i = 0; i < options.length; i += 1) {
    const opt = options[i];
    const optEl = createEl('button', {
      className: `hf-select-option${opt.value === value ? ' is-selected' : ''}`,
      attrs: {
        id: `${id}-opt-${i}`,
        type: 'button',
        role: 'option',
        tabindex: '-1',
        'data-custom-dropdown-option': '',
        'data-value': opt.value,
        'aria-selected': opt.value === value ? 'true' : 'false',
      },
    });
    optEl.appendChild(createEl('span', { className: 'hf-select-option-label', textContent: opt.label }));
    listbox.appendChild(optEl);
  }

  root.appendChild(trigger);
  root.appendChild(listbox);
  return { root, trigger, valueSpan, listbox };
}

test('Stage 18.5.1 & 18.5.2 — Reusable Custom Dropdowns (Preview + Dev Section Selector): keyboard nav, ARIA & state retention', async () => {
  const env = createDomEnv();
  const prevFetch = globalThis.fetch;
  globalThis.fetch = async () => ({
    ok: true,
    status: 200,
    json: async () => ({ assets: [] }),
  });
  try {
    const panelEl = env.createEl('aside', { attrs: { 'data-inspector-panel': 'dev' } });
    const presetDd = buildCustomDropdownDom(env.createEl, {
      id: 'dev-viewport-preset',
      role: 'dev-preset',
      value: 'canvas',
      options: [
        { value: 'canvas', label: 'Canvas (Document)' },
        { value: 'desktop', label: 'Desktop (1440px)' },
        { value: 'tablet', label: 'Tablet (768px)' },
        { value: 'mobile', label: 'Mobile (375px)' },
      ],
    });
    const viewDd = buildCustomDropdownDom(env.createEl, {
      id: 'dev-view-select',
      role: 'dev-view',
      value: 'inspect',
      options: [
        { value: 'inspect', label: 'Inspect' },
        { value: 'code', label: 'Code' },
        { value: 'tokens', label: 'Tokens' },
        { value: 'assets', label: 'Assets' },
        { value: 'handoff', label: 'Export' },
      ],
    });

    panelEl.appendChild(presetDd.root);
    panelEl.appendChild(viewDd.root);

    const presetNoteEl = env.createEl('div', { attrs: { 'data-dev-preset-note': '' } });
    const tabPanels = ['inspect', 'code', 'tokens', 'assets', 'handoff'].map((name) => {
      const p = env.createEl('section', { attrs: { 'data-dev-tabpanel': name } });
      p.hidden = name !== 'inspect';
      panelEl.appendChild(p);
      return p;
    });

    const cssBtn = env.createEl('button', { attrs: { 'data-dev-code-tab': 'css' } });
    const htmlBtn = env.createEl('button', { attrs: { 'data-dev-code-tab': 'html' } });
    const useTokensCheckbox = env.createEl('input', { attrs: { 'data-dev-use-tokens': '' } });
    const scopePageBtn = env.createEl('button', { attrs: { 'data-dev-scope': 'page' } });
    const codeOut = env.createEl('pre', { attrs: { 'data-dev-code-output': '' } });
    const tokensList = env.createEl('div', { attrs: { 'data-dev-tokens-list': '' } });
    const assetsList = env.createEl('div', { attrs: { 'data-dev-assets-list': '' } });
    const reportList = env.createEl('div', { attrs: { 'data-dev-handoff-report': '' } });
    const layoutList = env.createEl('div', { attrs: { 'data-dev-props': 'layout' } });
    const appearanceList = env.createEl('div', { attrs: { 'data-dev-props': 'appearance' } });
    const typographyList = env.createEl('div', { attrs: { 'data-dev-props': 'typography' } });
    const typographyWrap = env.createEl('div', { attrs: { 'data-dev-section': 'typography' } });
    const measList = env.createEl('div', { attrs: { 'data-dev-props': 'measurements' } });
    const otherList = env.createEl('div', { attrs: { 'data-dev-props': 'other' } });
    const selTitle = env.createEl('div', { attrs: { 'data-dev-selection-title': '' } });

    for (const el of [
      presetNoteEl, cssBtn, htmlBtn, useTokensCheckbox, scopePageBtn, codeOut,
      tokensList, assetsList, reportList, layoutList, appearanceList,
      typographyList, typographyWrap, measList, otherList, selTitle,
    ]) {
      panelEl.appendChild(el);
    }

    env.bySelector.set('[data-inspector-panel="dev"]', panelEl);
    env.byId.set('hf-frame-project-meta', { textContent: JSON.stringify({ id: 'doc_185', title: 'Stage 18.5' }) });

    const engine = createDocumentEngine();
    const docRec = engine.createDocument({ name: 'Stage 18.5' });
    const page = engine.createPage(docRec.id, { name: 'Page 1', setActive: true });
    const box = engine.createNode(page.id, {
      type: NODE_TYPES.RECTANGLE,
      name: 'HeroCard',
      position: { x: 10, y: 20 },
      size: { width: 220, height: 100 },
      fills: [{ type: 'SOLID', color: '#356AE6', opacity: 1, visible: true }],
    });
    const historyManager = createHistoryManager();
    const selectionEngine = createSelectionEngine({ documentEngine: engine, historyManager });
    selectionEngine.select(box.id);

    const bus = createEventBus();
    const presetCalls = [];
    const devOverlay = { setViewportPreset: (id) => presetCalls.push(id) };
    const state = {
      engine,
      documentId: docRec.id,
      selectionEngine,
      activeEditorMode: 'dev',
      activeBottomMode: 'dev',
      activeInspectorTab: 'dev',
    };

    const devCtrl = initDeveloperPanel({ state, bus, devOverlay });

    // 1. Preview dropdown keyboard navigation (ArrowDown -> Desktop, ArrowDown -> Tablet, Enter selects)
    presetDd.trigger.focus();
    presetDd.trigger.dispatch('keydown', { key: 'ArrowDown' });
    assert.equal(presetDd.trigger.getAttribute('aria-expanded'), 'true');
    assert.equal(presetDd.listbox.hidden, false);

    // Clicking / opening view dropdown mutually closes preview dropdown
    viewDd.trigger.dispatch('click');
    assert.equal(presetDd.listbox.hidden, true);
    assert.equal(viewDd.listbox.hidden, false);
    assert.equal(viewDd.trigger.getAttribute('aria-expanded'), 'true');

    // Escape closes view dropdown & restores focus to trigger
    viewDd.trigger.dispatch('keydown', { key: 'Escape' });
    assert.equal(viewDd.listbox.hidden, true);
    assert.equal(viewDd.trigger.getAttribute('aria-expanded'), 'false');
    assert.equal(env.doc.activeElement, viewDd.trigger);

    // Re-open Preview dropdown and pick Tablet (index 2) via keyboard on trigger
    presetDd.trigger.dispatch('keydown', { key: 'Enter' });
    assert.equal(presetDd.listbox.hidden, false);
    presetDd.trigger.dispatch('keydown', { key: 'ArrowDown' }); // index 1 (desktop)
    presetDd.trigger.dispatch('keydown', { key: 'ArrowDown' }); // index 2 (tablet)
    presetDd.trigger.dispatch('keydown', { key: 'Enter' });
    assert.equal(presetDd.root.dataset.value, 'tablet');
    assert.equal(presetDd.valueSpan.textContent, 'Tablet (768px)');
    assert.equal(presetCalls.at(-1), 'tablet');
    assert.match(presetNoteEl.textContent, /768×1024px/);

    // Mouse click selects Mobile
    presetDd.trigger.dispatch('click');
    const mobileOpt = presetDd.listbox.querySelector('[data-value="mobile"]');
    presetDd.listbox.dispatch('click', { target: mobileOpt });
    assert.equal(presetCalls.at(-1), 'mobile');
    assert.equal(presetDd.valueSpan.textContent, 'Mobile (375px)');

    // 2. Section Dropdown switches across all 5 views (Inspect, Code, Tokens, Assets, Export) & preserves Code settings
    const expectedPanels = ['code', 'tokens', 'assets', 'handoff', 'inspect'];
    for (const targetView of expectedPanels) {
      viewDd.trigger.dispatch('click');
      const opt = viewDd.listbox.querySelector(`[data-value="${targetView}"]`);
      viewDd.listbox.dispatch('click', { target: opt });
      for (const p of tabPanels) {
        assert.equal(p.hidden, p.dataset.devTabpanel !== targetView, `Only ${targetView} panel should be visible`);
      }
      const selectedOpt = viewDd.listbox.querySelector(`[data-value="${targetView}"]`);
      assert.equal(selectedOpt.getAttribute('aria-selected'), 'true');
      assert.equal(selectedOpt.classList.contains('is-selected'), true);
    }

    // Switch to Code, switch sub-mode to HTML + enable tokens + page scope -> leave to Tokens -> return to Code -> state preserved!
    setCustomDropdownValue(viewDd.root, 'code');
    htmlBtn.dispatch('click');
    useTokensCheckbox.checked = true;
    useTokensCheckbox.dispatch('change');
    scopePageBtn.dispatch('click');
    assert.ok(codeOut.textContent.includes('<div') || codeOut.textContent.includes('<!DOCTYPE') || codeOut.textContent.length > 0);
    const savedHtml = codeOut.textContent;

    setCustomDropdownValue(viewDd.root, 'tokens');
    assert.ok(tokensList.children.length > 0);
    setCustomDropdownValue(viewDd.root, 'code');
    assert.equal(htmlBtn.classList.contains('is-active'), true);
    assert.equal(scopePageBtn.classList.contains('is-active'), true);
    assert.equal(useTokensCheckbox.checked, true);
    assert.equal(codeOut.textContent, savedHtml);

    await new Promise((resolve) => setTimeout(resolve, 10));
    devCtrl.destroy();
  } finally {
    globalThis.fetch = prevFetch;
    env.restore();
  }
});

test('Stage 18.5.3 — Developer Panel & Frame Mode share single resizable width source of truth across mode toggles', () => {
  const env = createDomEnv();
  try {
    const store = new Map();
    const storage = {
      getItem: (k) => (store.has(k) ? store.get(k) : null),
      setItem: (k, v) => store.set(k, String(v)),
    };

    const appRoot = env.createEl('div', { className: 'hf-fig-app' });
    const workspaceEl = env.createEl('div', { attrs: { 'data-component': 'workspace' } });
    const leftHandle = env.createEl('div', { attrs: { 'data-panel-resizer': 'left', 'aria-valuenow': '240' } });
    const rightHandle = env.createEl('div', { attrs: { 'data-panel-resizer': 'right', 'aria-valuenow': '244' } });
    const devOverlayEl = env.createEl('aside', { attrs: { 'data-inspector-panel': 'dev' } });
    const designPanelEl = env.createEl('section', { attrs: { 'data-inspector-panel': 'design' } });
    const protoPanelEl = env.createEl('section', { attrs: { 'data-inspector-panel': 'prototype' } });
    const btnDesign = env.createEl('button', { attrs: { 'data-bottom-mode': 'design' } });
    const btnDev = env.createEl('button', { attrs: { 'data-bottom-mode': 'dev' } });

    env.bySelector.set('.hf-fig-app', appRoot);
    env.bySelector.set('[data-component="workspace"]', workspaceEl);
    env.bySelector.set('[data-panel-resizer="left"]', leftHandle);
    env.bySelector.set('[data-panel-resizer="right"]', rightHandle);
    env.bySelector.set('[data-inspector-panel="dev"]', devOverlayEl);
    env.bySelector.set('[data-inspector-panel="design"]', designPanelEl);
    env.bySelector.set('[data-inspector-panel="prototype"]', protoPanelEl);
    env.bySelectorAll.set('[data-bottom-mode]', [btnDesign, btnDev]);

    const bus = createEventBus();
    const state = { activeBottomMode: 'design', activeEditorMode: 'design', activeInspectorTab: 'design' };

    const layoutApi = initWorkspacePanels({ state, bus, storage });
    const modeCtrl = initModeController({ state, bus, win: env.win, doc: env.doc });

    const getRightCssVar = () => workspaceEl.style.getPropertyValue('--hf-fig-inspector-width');
    assert.equal(getRightCssVar(), `${PANEL_LIMITS.right.defaultWidth}px`);

    // Drag right panel handle left by 100px in Frame Mode -> width increases to 344px
    rightHandle.dispatch('pointerdown', { button: 0, pointerId: 1, clientX: 1000 });
    env.win.dispatchWinEvent('pointermove', { pointerId: 1, clientX: 900 });
    env.win.dispatchWinEvent('pointerup', { pointerId: 1, clientX: 900 });
    assert.equal(getRightCssVar(), '344px');
    assert.equal(rightHandle.getAttribute('aria-valuenow'), '344');

    // Switch Frame -> Dev Mode: panel width MUST stay 344px (not reset)
    modeCtrl.setMode('dev');
    assert.equal(appRoot.classList.contains('is-dev-mode'), true);
    assert.equal(getRightCssVar(), '344px');
    assert.equal(state.rightPanelWidth, 344);

    // Resize via keyboard in Dev Mode (ArrowLeft grows right panel by 16px -> 360px, clamped at max)
    rightHandle.dispatch('keydown', { key: 'ArrowLeft' });
    assert.equal(getRightCssVar(), '360px');
    assert.equal(state.rightPanelWidth, 360);

    // Switch Dev -> Frame Mode: width remains 360px & persisted to shared localStorage
    modeCtrl.setMode('design');
    assert.equal(appRoot.classList.contains('is-dev-mode'), false);
    assert.equal(getRightCssVar(), '360px');
    const savedWidths = JSON.parse(store.get(WORKSPACE_PANEL_STORAGE_KEY));
    assert.equal(savedWidths.rightWidth, 360);

    // Narrow desktop viewport clamp retains canvas >= 320px without destroying saved preference
    env.win.dispatchResize(820, 720);
    const renderedNarrow = parseInt(getRightCssVar(), 10);
    assert.ok(renderedNarrow <= 304 && renderedNarrow >= PANEL_LIMITS.right.min);
    assert.equal(state.rightPanelWidth, 360);

    // Small mobile viewport (<= 740px) hides desktop right panel cleanly without crashing
    env.win.dispatchResize(360, 720);
    assert.equal(workspaceEl.classList.contains('is-right-narrow-hidden'), true);
    env.win.dispatchResize(1280, 800);
    assert.equal(workspaceEl.classList.contains('is-right-narrow-hidden'), false);
    assert.equal(getRightCssVar(), '360px');

    modeCtrl.destroy();
    layoutApi.destroy();
  } finally {
    env.restore();
  }
});

test('Stage 18.5.4–18.5.9 — Topbar version/Saved/Draft cleanup, Import & Files menu flows, Frame mode toast & CSP rules', async () => {
  const env = createDomEnv();
  const prevFetch = globalThis.fetch;
  try {
    // Prepare DOM elements for initToolbar + initImageImporter + createAutosaveController
    const statusPill = env.createEl('span', {
      className: 'file-status-pill',
      attrs: { 'data-field': 'file-status', 'data-app-version': PKG_VERSION },
      textContent: `HF Frame v${PKG_VERSION}`,
    });
    const autosaveStatus = env.createEl('span', {
      className: 'autosave-text',
      attrs: { 'data-field': 'autosave-status' },
      textContent: 'Saved',
    });
    const autosaveIndicator = env.createEl('div', {
      className: 'autosave-indicator is-saved',
      attrs: { 'data-component': 'autosave-indicator' },
    });
    const fileInput = env.createEl('input', { attrs: { 'data-image-import-input': '' } });
    fileInput.click = () => {
      fileInput._clicked = (fileInput._clicked || 0) + 1;
    };

    const metaScript = env.createEl('script', {
      id: 'hf-frame-project-meta',
      textContent: JSON.stringify({
        id: 'doc_meta_1',
        slug: 'doc-meta-1',
        revision: 3,
        title: 'Refined App',
        backToFilesUrl: '/files/recent',
        appVersion: PKG_VERSION,
      }),
    });

    env.byId.set('hf-frame-project-meta', metaScript);
    env.bySelector.set('[data-field="file-status"]', statusPill);
    env.bySelector.set('[data-field="autosave-status"]', autosaveStatus);
    env.bySelector.set('[data-component="autosave-indicator"]', autosaveIndicator);
    env.bySelector.set('[data-image-import-input]', fileInput);

    const bus = createEventBus();
    const openedModals = [];
    const notices = [];
    bus.on('modal:open', (payload) => openedModals.push(payload));
    bus.on('toast:show', (payload) => notices.push(payload.message));

    const state = {
      activeTool: 'move',
      activeEditorMode: 'dev',
      activeBottomMode: 'dev',
      isReadOnly: false,
      historyManager: { getHistoryState: () => ({ canUndo: false, canRedo: false }) },
    };

    initToolbar({ state, bus });
    initImageImporter({ state, bus, imageImportOps: {} });

    // health:updated never injects SQLite text & keeps app version up-to-date
    bus.emit('health:updated', { ok: true, appVersion: PKG_VERSION });
    assert.equal(statusPill.textContent, `HF Frame v${PKG_VERSION}`);
    assert.equal(statusPill.textContent.toLowerCase().includes('sqlite'), false);

    // About HF Frame displays dynamic version, zero SQLite mention
    const quickMenuWrap = env.createEl('div', { className: 'canvas-quick-zoom' });
    // Invoke About & Import directly through dropdown or menu click: test image importer in Dev mode first
    bus.emit('image:import-request');
    assert.equal(fileInput._clicked || 0, 0);
    assert.equal(notices.at(-1), 'Switch to Frame mode to import images.');

    state.activeEditorMode = 'design';
    state.activeBottomMode = 'design';
    bus.emit('image:import-request');
    assert.equal(fileInput._clicked, 1);

    // Verify About modal via dropdown controller
    const mainDropdown = env.createEl('div', {
      attrs: { 'data-component': 'dropdown', 'data-dropdown-id': 'main-menu' },
    });
    const mainTrigger = env.createEl('button', { attrs: { 'data-menu-trigger': '', 'aria-expanded': 'false' } });
    const mainMenu = env.createEl('div', { attrs: { 'data-dropdown-menu': '' } });
    mainMenu.hidden = true;
    const aboutItem = env.createEl('button', {
      attrs: { role: 'menuitem', 'data-menu-action': 'about-hf-frame' },
      textContent: 'About HF Frame',
    });
    mainMenu.appendChild(aboutItem);
    mainDropdown.appendChild(mainTrigger);
    mainDropdown.appendChild(mainMenu);
    env.bySelectorAll.set('[data-component="dropdown"]', [mainDropdown]);

    initToolbar({ state, bus });
    mainMenu.hidden = false;
    mainMenu.dispatch('click', { target: aboutItem });
    assert.equal(openedModals.length, 1);
    assert.ok(openedModals[0].message.includes(`HF Frame v${PKG_VERSION}`));
    assert.equal(openedModals[0].message.toLowerCase().includes('sqlite'), false);

    // Verify Autosave keeps internal revision while rendering clean "Saved" label (never "Saved · rN")
    globalThis.fetch = async (url, opts) => {
      const payload = JSON.parse(opts.body);
      assert.equal(payload.expectedRevision, 3);
      return {
        ok: true,
        status: 200,
        json: async () => ({ revision: 4, updatedAt: Date.now(), autosavedAt: Date.now() }),
      };
    };

    const engine = createDocumentEngine();
    const doc = engine.createDocument({ name: 'Clean Save' });
    const page = engine.createPage(doc.id, { name: 'Page 1', setActive: true });
    let lastAutosavedRev = null;
    bus.on('doc:autosaved', (ev) => {
      lastAutosavedRev = ev.revision;
    });

    const autosave = initAutosave({
      state: { engine, documentId: doc.id, isReadOnly: false },
      bus,
    });
    assert.equal(autosave.getRevision(), 3);
    assert.equal(autosaveStatus.textContent, 'Saved');

    engine.createNode(page.id, {
      type: NODE_TYPES.RECTANGLE,
      position: { x: 0, y: 0 },
      size: { width: 50, height: 50 },
    });
    bus.emit('layer:updated', { nodeId: 'n1' });
    await autosave.flush();
    assert.equal(lastAutosavedRev, 4);
    assert.equal(autosave.getRevision(), 4);
    assert.equal(autosaveStatus.textContent, 'Saved');
    assert.equal(/\br4\b/.test(autosaveStatus.textContent), false);
  } finally {
    globalThis.fetch = prevFetch;
    env.restore();
  }
});

test('Stage 18.5.10 — CSS, EJS CSP & Live Isolated Server SSR Contract', async () => {
  // 1. CSS & Template cleanup checks (structural removals, not display:none)
  const devCss = fs.readFileSync(path.join(REPO_ROOT, 'apps/web/public/css/developer-mode.css'), 'utf8');
  const devCssDesktop = devCss.split('@media (max-width: 740px)')[0];
  assert.equal(/\.hf-fig-app\.is-dev-mode\s+\.hf-fig-inspector\s*\{/.test(devCssDesktop), false);
  assert.equal(devCss.includes('clamp(268px'), false);
  assert.equal(devCss.includes('.dev-preset-select'), false);
  assert.equal(devCss.includes('.dev-subtab'), false);

  const editorCss = fs.readFileSync(path.join(REPO_ROOT, 'apps/web/public/css/editor.css'), 'utf8');
  for (const removedSelector of ['.doc-draft-tag', '.topbar-back-link', '.topbar-import-btn', '.canvas-bottom-hint']) {
    assert.equal(editorCss.includes(removedSelector), false, `${removedSelector} must be removed from editor.css`);
  }

  const siteCss = fs.readFileSync(path.join(REPO_ROOT, 'apps/web/public/css/site.css'), 'utf8');
  for (const removedSelector of ['.doc-draft-tag', '.topbar-back-link']) {
    assert.equal(siteCss.includes(removedSelector), false, `${removedSelector} must be removed from site.css`);
  }
  assert.equal(siteCss.includes('.autosave-indicator'), true, '.autosave-indicator must stay in site.css');

  // Strictly check all .ejs templates for CSP compliance (no inline style, no inline event handlers, no <%- unescaped HTML)
  const viewsRoot = path.join(REPO_ROOT, 'apps/web/views');
  const walkViews = (dir) => {
    const out = [];
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) out.push(...walkViews(full));
      else if (entry.name.endsWith('.ejs')) out.push(full);
    }
    return out;
  };
  for (const tplPath of walkViews(viewsRoot)) {
    const raw = fs.readFileSync(tplPath, 'utf8');
    assert.equal(/\sstyle="/i.test(raw), false, `${tplPath} must contain zero inline styles`);
    assert.equal(/\son[a-z]+="/i.test(raw), false, `${tplPath} must contain zero inline event handlers`);
    const sanitizedForIncludes = raw
      .replace(/<%-\s*include\([\s\S]*?%>/g, '')
      .replace(/<script[^>]*type="application\/(?:ld\+)?json"[^>]*><%-.*?%><\/script>/g, '');
    assert.equal(/<%-/.test(sanitizedForIncludes), false, `${tplPath} must not contain raw <%- HTML interpolation`);
  }

  // 2. Live SSR & API Health check in isolated test server
  await withIsolatedServer(async ({ baseUrl }) => {
    const admin = await bootstrapAdminClient(baseUrl);
    const project = await createAuthenticatedEditorProject(admin, {
      title: 'Stage 18.5 Verification Doc',
      template: 'blank',
    });

    const healthRes = await admin.apiJson('/api/health');
    assert.equal(healthRes.res.status, 200);
    assert.equal(healthRes.data.appVersion, PKG_VERSION);
    assert.equal(healthRes.data.version, PKG_VERSION);

    const { res, text: html } = await admin.getHtml(`${project.editorUrl}?from=${encodeURIComponent('/files/recent')}`);
    assert.equal(res.status, 200);

    // Zero native <select> in developer panel; both Preview & View use reusable custom-dropdown
    assert.equal(/<select[^>]+dev-viewport-preset/i.test(html), false);
    const devPanelStart = html.indexOf('data-inspector-panel="dev"');
    assert.ok(devPanelStart > 0);
    const devPanelHtml = html.slice(devPanelStart, html.indexOf('</aside>', devPanelStart));
    assert.equal(/<select\b/i.test(devPanelHtml), false, 'Developer panel must contain zero native <select> tags');
    assert.ok(devPanelHtml.includes('data-dropdown-role="dev-preset"'));
    assert.ok(devPanelHtml.includes('data-dropdown-role="dev-view"'));
    assert.ok(devPanelHtml.includes('Canvas (Actual)'));
    assert.ok(devPanelHtml.includes('Desktop · 1440×900'));
    assert.ok(devPanelHtml.includes('Tablet · 768×1024'));
    assert.ok(devPanelHtml.includes('Mobile · 375×812'));
    for (const viewLabel of ['Inspect', 'Code', 'Tokens', 'Assets', 'Export']) {
      assert.ok(devPanelHtml.includes(viewLabel), `Dev view dropdown must include ${viewLabel}`);
    }

    // Design mode renamed to Frame consistently
    assert.ok(html.includes('data-tooltip="Frame Mode"'));
    assert.ok(html.includes('aria-label="Frame mode"'));
    assert.match(html, /data-bottom-mode="design"[^>]*>\s*Frame\s*<\/button>/);
    assert.match(html, /data-tab-target="design"[^>]*>\s*Frame\s*<\/button>/);
    assert.ok(html.includes('Includes both Frame view and interactive Prototype Player.'));

    // Removed chrome
    assert.equal(html.includes('doc-draft-tag'), false);
    assert.equal(/>\s*Draft\s*</i.test(html), false);
    assert.equal(/Saved · r\d+/.test(html), false);
    assert.match(html, />Saved<\/span>/);
    assert.equal(html.includes('SQLite'), false);
    assert.ok(html.includes(`HF Frame v${PKG_VERSION}`));
    assert.equal(html.includes('canvas-bottom-hint'), false);
    assert.equal(html.includes('topbar-import-btn'), false);
    assert.equal(html.includes('topbar-back-link'), false);
    assert.ok(html.includes('data-menu-action="import-image"'));
    assert.ok(html.includes('data-menu-action="back-to-files"'));
    assert.ok(html.includes(`"appVersion":"${PKG_VERSION}"`));
    assert.ok(html.includes('"backToFilesUrl":"/files/recent"'));

    // Zero inline style or handlers on full rendered HTML
    assert.equal(/\sstyle="/i.test(html), false);
    assert.equal(/\son[a-z]+="/i.test(html), false);
  });
});

