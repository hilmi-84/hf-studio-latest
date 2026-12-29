import test from 'node:test';
import assert from 'node:assert/strict';
import {
  PANEL_LIMITS,
  WORKSPACE_PANEL_STORAGE_KEY,
  clampPanelWidth,
  computeEffectivePanelWidths,
  initWorkspacePanels,
  loadWorkspacePanelWidths,
  saveWorkspacePanelWidths,
} from '../apps/web/public/js/core/workspaceLayout.js';
import {
  EDITOR_TOOLS,
  TOOLBAR_GROUPS,
  TOOL_CATEGORIES,
  computeToolbarGroupOverflowSplit,
  getToolById,
  getToolbarGroupForTool,
} from '../packages/shared/src/index.js';
import { initBottomToolbar } from '../apps/web/public/js/components/bottomToolbar.js';
import { createEventBus } from '../apps/web/public/js/core/eventBus.js';

function createMockStorage(initial = {}) {
  const map = new Map(Object.entries(initial));
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => { map.set(k, String(v)); },
    removeItem: (k) => { map.delete(k); },
    _map: map,
  };
}

function makeEmitter() {
  const map = new Map();
  return {
    addEventListener(type, fn, opts) {
      const key = `${type}:${opts?.capture ? 'c' : 'b'}`;
      if (!map.has(key)) map.set(key, []);
      map.get(key).push(fn);
    },
    removeEventListener(type, fn, opts) {
      const key = `${type}:${opts?.capture ? 'c' : 'b'}`;
      const list = map.get(key);
      if (!list) return;
      map.set(key, list.filter((f) => f !== fn));
    },
    dispatch(type, event, phase = 'both') {
      if (phase === 'capture' || phase === 'both') {
        for (const fn of [...(map.get(`${type}:c`) || [])]) fn(event);
      }
      if (phase === 'bubble' || phase === 'both') {
        for (const fn of [...(map.get(`${type}:b`) || [])]) fn(event);
      }
    },
  };
}

function createClassList() {
  const set = new Set();
  return {
    add: (...cls) => cls.forEach((c) => set.add(c)),
    remove: (...cls) => cls.forEach((c) => set.delete(c)),
    contains: (c) => set.has(c),
    toggle(c, force) {
      const next = force === undefined ? !set.has(c) : Boolean(force);
      if (next) set.add(c);
      else set.delete(c);
      return next;
    },
  };
}

function createStyle() {
  const vars = new Map();
  return {
    setProperty(k, v) { vars.set(k, v); },
    getPropertyValue(k) { return vars.get(k) || ''; },
    maxHeight: '',
    top: '',
    left: '',
  };
}

class MockNode {}
class MockElement extends MockNode {
  constructor(tag = 'div') {
    super();
    this.tagName = tag.toUpperCase();
    this.dataset = {};
    this.attrs = new Map();
    this.classList = createClassList();
    this.style = createStyle();
    this.children = [];
    this.parentNode = null;
    this.hidden = false;
    this.disabled = false;
    this.textContent = '';
    this._rect = { left: 0, top: 0, width: 100, height: 32 };
    this._emitter = makeEmitter();
  }
  setAttribute(k, v) {
    this.attrs.set(k, String(v));
    if (k.startsWith('data-')) {
      const camel = k.slice(5).replace(/-([a-z])/g, (_, ch) => ch.toUpperCase());
      this.dataset[camel] = String(v);
    }
  }
  getAttribute(k) { return this.attrs.has(k) ? this.attrs.get(k) : null; }
  addEventListener(t, fn, o) { this._emitter.addEventListener(t, fn, o); }
  removeEventListener(t, fn, o) { this._emitter.removeEventListener(t, fn, o); }
  dispatch(t, e, phase) { this._emitter.dispatch(t, e, phase); }
  appendChild(child) {
    child.parentNode = this;
    this.children.push(child);
    return child;
  }
  replaceChildren(...nodes) {
    this.children = [];
    for (const n of nodes) this.appendChild(n);
  }
  contains(target) {
    if (target === this) return true;
    return this.children.some((c) => c.contains?.(target));
  }
  getBoundingClientRect() { return this._rect; }
  focus() { globalThis.document.activeElement = this; }
  setPointerCapture(id) { this._capturedPointer = id; }
  hasPointerCapture(id) { return this._capturedPointer === id; }
  releasePointerCapture(id) {
    if (this._capturedPointer === id) this._capturedPointer = null;
  }
  querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
  querySelectorAll(sel) {
    const out = [];
    const matches = (el) => {
      if (sel === '[data-tool]') return el.dataset.tool !== undefined;
      if (sel === '[data-toolbar-group]') return el.dataset.toolbarGroup !== undefined;
      if (sel === '[data-group-trigger]') return el.dataset.groupTrigger !== undefined;
      if (sel === '[role="menuitemradio"]') return el.getAttribute('role') === 'menuitemradio';
      if (sel === '[role="menuitemradio"]:not(:disabled)') return el.getAttribute('role') === 'menuitemradio' && !el.disabled;
      if (sel === 'use') return el.tagName === 'USE';
      if (sel === '.bottom-mode-switch') return el.classList.contains('bottom-mode-switch');
      if (sel === '.canvas-quick-zoom') return el.classList.contains('canvas-quick-zoom');
      if (sel === '[data-toolbar-tools]') return el.dataset.toolbarTools !== undefined;
      if (sel === '[data-action="toggle-toolbar-overflow"]') return el.dataset.action === 'toggle-toolbar-overflow';
      return false;
    };
    const walk = (node) => {
      for (const ch of node.children) {
        if (matches(ch)) out.push(ch);
        walk(ch);
      }
    };
    walk(this);
    return out;
  }
  closest(sel) {
    let cur = this;
    while (cur) {
      if (sel === '[data-tool]' && cur.dataset?.tool !== undefined) return cur;
      if (sel === '[data-group-trigger]' && cur.dataset?.groupTrigger !== undefined) return cur;
      if (sel === '[data-toolbar-group]' && cur.dataset?.toolbarGroup !== undefined) return cur;
      cur = cur.parentNode;
    }
    return null;
  }
}

test('Workspace panel persistence: independent left/right widths, reload restore, and invalid fallback', () => {
  const storage = createMockStorage();

  // Defaults when empty
  assert.deepEqual(loadWorkspacePanelWidths(storage), {
    leftWidth: PANEL_LIMITS.left.defaultWidth,
    rightWidth: PANEL_LIMITS.right.defaultWidth,
  });

  // Save valid independent widths
  assert.equal(saveWorkspacePanelWidths(storage, { leftWidth: 310, rightWidth: 280 }), true);
  assert.deepEqual(loadWorkspacePanelWidths(storage), { leftWidth: 310, rightWidth: 280 });

  // Clamp out-of-range values independently
  assert.equal(clampPanelWidth(90, 180, 420, 240), 180);
  assert.equal(clampPanelWidth(999, 180, 420, 240), 420);
  assert.equal(clampPanelWidth('bad', 180, 420, 240), 240);

  // Corrupt JSON falls back safely
  storage.setItem(WORKSPACE_PANEL_STORAGE_KEY, '{corrupt');
  assert.deepEqual(loadWorkspacePanelWidths(storage), {
    leftWidth: PANEL_LIMITS.left.defaultWidth,
    rightWidth: PANEL_LIMITS.right.defaultWidth,
  });

  // Partial invalid fields preserve the valid side
  storage.setItem(WORKSPACE_PANEL_STORAGE_KEY, JSON.stringify({ leftWidth: 350, rightWidth: null }));
  assert.deepEqual(loadWorkspacePanelWidths(storage), {
    leftWidth: 350,
    rightWidth: PANEL_LIMITS.right.defaultWidth,
  });

  // Viewport clamping preserves minimum canvas width
  const clamped = computeEffectivePanelWidths({
    leftWidth: 420,
    rightWidth: 420,
    viewportWidth: 960,
    railWidth: 56,
    collapsed: false,
  });
  assert.ok(clamped.leftWidth + clamped.rightWidth <= 960 - 56 - PANEL_LIMITS.minCanvasWidth);
});

test('Workspace collapse & resize controller: collapses both panels, preserves widths/selection, handles pointer cancel & keyboard resize', () => {
  const prevDoc = globalThis.document;
  const prevWin = globalThis.window;
  const prevNode = globalThis.Node;
  const prevElement = globalThis.Element;

  const winEmitter = makeEmitter();
  const workspaceEl = new MockElement('div');
  const railEl = new MockElement('nav');
  railEl._rect = { left: 0, top: 0, width: 56, height: 800 };
  const sidebarEl = new MockElement('aside');
  const inspectorEl = new MockElement('aside');
  const leftResizer = new MockElement('div');
  const rightResizer = new MockElement('div');
  const toggleBtn = new MockElement('button');
  const toggleIconUse = new MockElement('use');
  toggleIconUse.setAttribute('href', '#ico-sidebar');
  toggleBtn.appendChild(toggleIconUse);

  const queryMap = {
    '[data-component="workspace"]': workspaceEl,
    '[data-component="left-nav"]': railEl,
    '[data-component="left-sidebar"]': sidebarEl,
    '[data-component="right-inspector"]': inspectorEl,
    '[data-panel-resizer="left"]': leftResizer,
    '[data-panel-resizer="right"]': rightResizer,
    '[data-action="toggle-workspace"]': toggleBtn,
  };

  globalThis.Node = MockNode;
  globalThis.Element = MockElement;
  globalThis.document = {
    activeElement: null,
    querySelector: (sel) => queryMap[sel] || null,
    querySelectorAll: () => [],
  };
  globalThis.window = {
    innerWidth: 1440,
    innerHeight: 900,
    addEventListener: (t, fn, o) => winEmitter.addEventListener(t, fn, o),
    removeEventListener: (t, fn, o) => winEmitter.removeEventListener(t, fn, o),
  };

  try {
    const storage = createMockStorage();
    const bus = createEventBus();
    let layoutEvents = 0;
    let tooltipRefreshes = 0;
    bus.on('tooltip:refresh', ({ target }) => {
      if (target === toggleBtn) tooltipRefreshes += 1;
    });
    const state = {
      workspaceCollapsed: false,
      leftPanelWidth: 240,
      rightPanelWidth: 244,
      selectedLayerId: 'node-rect-primary-btn',
      zoom: 0.75,
      panX: 12,
      panY: -8,
    };

    const api = initWorkspacePanels({
      state,
      bus,
      storage,
      onLayoutChange: () => { layoutEvents += 1; },
    });

    // 1. Resize left panel via pointer drag (stopPropagation prevents canvas leak)
    let stopped = false;
    leftResizer.dispatch('pointerdown', {
      button: 0,
      pointerId: 1,
      clientX: 296,
      preventDefault() {},
      stopPropagation() { stopped = true; },
    });
    assert.equal(stopped, true);
    assert.equal(workspaceEl.classList.contains('is-resizing'), true);
    winEmitter.dispatch('pointermove', { pointerId: 1, clientX: 356, preventDefault() {} });
    winEmitter.dispatch('pointerup', { pointerId: 1 });
    assert.equal(state.leftPanelWidth, 300);
    assert.equal(state.rightPanelWidth, 244);
    assert.equal(workspaceEl.classList.contains('is-resizing'), false);

    // 2. Resize right panel independently
    rightResizer.dispatch('pointerdown', {
      button: 0,
      pointerId: 2,
      clientX: 1196,
      preventDefault() {},
      stopPropagation() {},
    });
    winEmitter.dispatch('pointermove', { pointerId: 2, clientX: 1126, preventDefault() {} });
    winEmitter.dispatch('pointerup', { pointerId: 2 });
    assert.equal(state.leftPanelWidth, 300);
    assert.equal(state.rightPanelWidth, 314);

    // Saved independently in storage
    assert.deepEqual(loadWorkspacePanelWidths(storage), { leftWidth: 300, rightWidth: 314 });

    // 3. Pointer cancel rolls back in-flight resize cleanly
    leftResizer.dispatch('pointerdown', {
      button: 0,
      pointerId: 3,
      clientX: 356,
      preventDefault() {},
      stopPropagation() {},
    });
    winEmitter.dispatch('pointermove', { pointerId: 3, clientX: 430, preventDefault() {} });
    winEmitter.dispatch('pointercancel', { pointerId: 3 });
    assert.equal(state.leftPanelWidth, 300);
    assert.equal(workspaceEl.classList.contains('is-resizing'), false);

    // 4. Single primary button click collapses rail, sidebar, inspector, and both resizers without losing widths/selection/camera
    const layoutBeforeCollapse = layoutEvents;
    const tooltipBeforeCollapse = tooltipRefreshes;
    toggleBtn.dispatch('click', {});
    assert.equal(state.workspaceCollapsed, true);
    assert.equal(workspaceEl.classList.contains('is-workspace-collapsed'), true);
    assert.equal(railEl.classList.contains('is-collapsed'), true);
    assert.equal(sidebarEl.classList.contains('is-collapsed'), true);
    assert.equal(inspectorEl.classList.contains('is-collapsed'), true);
    assert.equal(leftResizer.hidden, true);
    assert.equal(rightResizer.hidden, true);
    assert.equal(toggleBtn.getAttribute('aria-expanded'), 'false');
    assert.equal(toggleBtn.getAttribute('aria-label'), 'Expand workspace');
    assert.equal(toggleBtn.dataset.tooltip, 'Expand workspace');
    assert.equal(toggleBtn.dataset.tooltipPlacement, 'right');
    assert.equal(toggleIconUse.getAttribute('href'), '#ico-sidebar-expand');
    assert.ok(tooltipRefreshes > tooltipBeforeCollapse);
    assert.equal(state.selectedLayerId, 'node-rect-primary-btn');
    assert.equal(state.zoom, 0.75);
    assert.equal(state.panX, 12);
    assert.equal(state.panY, -8);
    assert.equal(state.leftPanelWidth, 300);
    assert.equal(state.rightPanelWidth, 314);
    assert.ok(layoutEvents > layoutBeforeCollapse);

    // 5. Same button click expands and restores both panels with last saved widths intact
    toggleBtn.dispatch('click', {});
    assert.equal(state.workspaceCollapsed, false);
    assert.equal(workspaceEl.classList.contains('is-workspace-collapsed'), false);
    assert.equal(leftResizer.hidden, false);
    assert.equal(rightResizer.hidden, false);
    assert.equal(workspaceEl.style.getPropertyValue('--hf-fig-sidebar-width'), '300px');
    assert.equal(workspaceEl.style.getPropertyValue('--hf-fig-inspector-width'), '314px');
    assert.equal(toggleBtn.getAttribute('aria-expanded'), 'true');
    assert.equal(toggleBtn.getAttribute('aria-label'), 'Collapse workspace');
    assert.equal(toggleBtn.dataset.tooltip, 'Collapse workspace');
    assert.equal(toggleBtn.dataset.tooltipPlacement, 'bottom');
    assert.equal(toggleIconUse.getAttribute('href'), '#ico-sidebar');

    // 6. Keyboard resize on left separator
    leftResizer.dispatch('keydown', { key: 'ArrowRight', shiftKey: false, preventDefault() {} });
    assert.equal(state.leftPanelWidth, 316);

    // 7. Re-initializing (simulated reload) restores persisted widths
    const stateReloaded = { workspaceCollapsed: false };
    const apiReloaded = initWorkspacePanels({ state: stateReloaded, bus, storage });
    assert.equal(stateReloaded.leftPanelWidth, 316);
    assert.equal(stateReloaded.rightPanelWidth, 314);

    // 8. Narrow viewport clamps rendered widths without overwriting saved preferences
    globalThis.window.innerWidth = 820;
    winEmitter.dispatch('resize', {});
    assert.equal(stateReloaded.leftPanelWidth, 316);
    assert.equal(stateReloaded.rightPanelWidth, 314);

    apiReloaded.destroy();
    api.destroy();
  } finally {
    globalThis.document = prevDoc;
    globalThis.window = prevWin;
    globalThis.Node = prevNode;
    globalThis.Element = prevElement;
  }
});

test('Bottom toolbar group definitions & overflow split cover all 11 actual tools accurately', () => {
  const flatIds = TOOLBAR_GROUPS.flatMap((g) => g.tools.map((t) => t.id));
  assert.deepEqual(flatIds, EDITOR_TOOLS.map((t) => t.id));
  assert.equal(TOOLBAR_GROUPS.length, 6);
  assert.equal(TOOLBAR_GROUPS.find((g) => g.id === 'selection').hasDropdown, true);
  assert.equal(TOOLBAR_GROUPS.find((g) => g.id === 'containers').hasDropdown, true);
  assert.equal(TOOLBAR_GROUPS.find((g) => g.id === 'shapes').hasDropdown, true);
  assert.equal(TOOLBAR_GROUPS.find((g) => g.id === 'pen').hasDropdown, false);
  assert.equal(TOOLBAR_GROUPS.find((g) => g.id === 'text').hasDropdown, false);
  assert.equal(TOOLBAR_GROUPS.find((g) => g.id === 'comment').hasDropdown, false);

  const wide = computeToolbarGroupOverflowSplit({ availableWidth: 600 });
  assert.equal(wide.visibleGroupIds.length, 6);
  assert.equal(wide.overflowTools.length, 0);

  const narrow = computeToolbarGroupOverflowSplit({ availableWidth: 160 });
  assert.ok(narrow.visibleGroupIds.length > 0 && narrow.visibleGroupIds.length < 6);
  assert.ok(narrow.overflowTools.length > 0);
});

test('Bottom toolbar upward group dropdown: open, select tool (icon/active sync), click-outside, Escape, and keyboard nav', () => {
  const prevDoc = globalThis.document;
  const prevWin = globalThis.window;
  const prevNode = globalThis.Node;
  const prevElement = globalThis.Element;

  const docEmitter = makeEmitter();
  const winEmitter = makeEmitter();

  const viewportEl = new MockElement('main');
  viewportEl._rect = { left: 0, top: 40, width: 1200, height: 800 };
  const toolbarEl = new MockElement('nav');
  const toolsWrap = new MockElement('div');
  toolsWrap.dataset.toolbarTools = '';

  const selGroup = new MockElement('div');
  selGroup.dataset.toolbarGroup = 'selection';
  selGroup._rect = { left: 500, top: 780, width: 48, height: 32 };
  const mainBtn = new MockElement('button');
  mainBtn.dataset.tool = 'move';
  const mainUse = new MockElement('use');
  mainUse.setAttribute('href', '#ico-move');
  mainBtn.appendChild(mainUse);
  const chevronBtn = new MockElement('button');
  chevronBtn.dataset.groupTrigger = 'selection';
  chevronBtn._rect = { left: 532, top: 780, width: 16, height: 32 };
  selGroup.appendChild(mainBtn);
  selGroup.appendChild(chevronBtn);
  toolsWrap.appendChild(selGroup);

  const moreBtn = new MockElement('button');
  moreBtn.dataset.action = 'toggle-toolbar-overflow';
  moreBtn.hidden = true;
  const modeSwitch = new MockElement('div');
  modeSwitch.classList.add('bottom-mode-switch');
  modeSwitch._rect = { left: 700, top: 780, width: 100, height: 32 };
  const quickZoomEl = new MockElement('div');
  quickZoomEl.classList.add('canvas-quick-zoom');
  quickZoomEl._rect = { left: 1080, top: 780, width: 100, height: 32 };

  toolbarEl.appendChild(toolsWrap);
  toolbarEl.appendChild(moreBtn);
  toolbarEl.appendChild(modeSwitch);
  viewportEl.appendChild(quickZoomEl);

  const overflowMenuEl = new MockElement('div');
  overflowMenuEl.hidden = true;
  const groupMenuEl = new MockElement('div');
  groupMenuEl.hidden = true;
  groupMenuEl._rect = { left: 0, top: 0, width: 196, height: 84 };
  const outsideEl = new MockElement('canvas');

  globalThis.Node = MockNode;
  globalThis.Element = MockElement;
  globalThis.document = {
    activeElement: null,
    createElement(tag) { return new MockElement(tag); },
    createElementNS(_ns, tag) { return new MockElement(tag); },
    querySelector(sel) {
      if (sel === '[data-component="bottom-toolbar"]') return toolbarEl;
      if (sel === '[data-component="canvas-viewport"]') return viewportEl;
      if (sel === '[data-component="toolbar-overflow-menu"]') return overflowMenuEl;
      if (sel === '[data-component="toolbar-group-menu"]') return groupMenuEl;
      return null;
    },
    addEventListener: (t, fn, o) => docEmitter.addEventListener(t, fn, o),
    removeEventListener: (t, fn, o) => docEmitter.removeEventListener(t, fn, o),
  };
  globalThis.window = {
    innerWidth: 1200,
    innerHeight: 840,
    addEventListener: (t, fn, o) => winEmitter.addEventListener(t, fn, o),
    removeEventListener: (t, fn, o) => winEmitter.removeEventListener(t, fn, o),
  };

  try {
    const bus = createEventBus();
    const state = { activeTool: 'move', openMenu: null };
    const selectedEvents = [];
    bus.on('tool:select', ({ tool }) => {
      state.activeTool = tool;
      selectedEvents.push(tool);
      api.syncActiveTool();
    });

    const api = initBottomToolbar({
      state,
      bus,
      toolsModule: {
        EDITOR_TOOLS,
        TOOLBAR_GROUPS,
        TOOL_CATEGORIES,
        computeToolbarGroupOverflowSplit,
        getToolById,
        getToolbarGroupForTool,
      },
    });

    // 1. Open upward dropdown via chevron click
    toolsWrap.dispatch('click', { target: chevronBtn, detail: 1, stopPropagation() {} });
    assert.equal(groupMenuEl.hidden, false);
    assert.equal(chevronBtn.getAttribute('aria-expanded'), 'true');
    assert.equal(state.openMenu, 'toolbar-group-menu');
    // Positioned ABOVE trigger button
    const topPx = Number.parseInt(groupMenuEl.style.top, 10);
    assert.ok(topPx < selGroup._rect.top, `Expected dropdown top (${topPx}) above trigger (${selGroup._rect.top})`);
    assert.equal(groupMenuEl.children.length, 2);

    // 2. Select Hand tool from dropdown -> updates activeTool, group icon, closes menu
    const handItem = groupMenuEl.children.find((el) => el.dataset.tool === 'hand');
    assert.ok(handItem);
    groupMenuEl.dispatch('click', { target: handItem });
    assert.equal(groupMenuEl.hidden, true);
    assert.deepEqual(selectedEvents, ['hand']);
    assert.equal(mainBtn.dataset.tool, 'hand');
    assert.equal(mainUse.getAttribute('href'), '#ico-hand');
    assert.equal(chevronBtn.getAttribute('aria-expanded'), 'false');

    // 3. Reopen via keyboard ArrowUp & close via Escape with focus restored
    toolsWrap.dispatch('keydown', { target: chevronBtn, key: 'ArrowUp', preventDefault() {} });
    assert.equal(groupMenuEl.hidden, false);
    groupMenuEl.dispatch('keydown', { key: 'Escape', preventDefault() {}, stopPropagation() {} });
    assert.equal(groupMenuEl.hidden, true);
    assert.equal(globalThis.document.activeElement, chevronBtn);

    // 4. Reopen and dismiss via capture-phase pointerdown outside
    toolsWrap.dispatch('click', { target: chevronBtn, detail: 1, stopPropagation() {} });
    assert.equal(groupMenuEl.hidden, false);
    docEmitter.dispatch('pointerdown', { target: outsideEl }, 'capture');
    assert.equal(groupMenuEl.hidden, true);

    api.destroy();
  } finally {
    globalThis.document = prevDoc;
    globalThis.window = prevWin;
    globalThis.Node = prevNode;
    globalThis.Element = prevElement;
  }
});
