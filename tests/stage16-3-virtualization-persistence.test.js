import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import path from 'node:path';
import test from 'node:test';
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
const {
  MIXED_VALUE,
  applyPropertyUpdate,
  capturePropertySnapshot,
  computeLayerDropPlan,
  computeScrubbedValue,
  createHistoryManager,
  createInstanceFromComponent,
  createSelectionEngine,
  executeLayerDrop,
  formatPropertyNumber,
  getNodeProperty,
  getPrimaryStroke,
  getSharedPropertyState,
  getSharedPropertyStates,
  isAncestorHidden,
  isAncestorLocked,
  isEffectivelyHidden,
  isEffectivelyLocked,
  parseFiniteInput,
  restorePropertySnapshot,
  validateLayerName,
} = await import('../packages/editor-core/src/index.js');
const { createEventBus } = await import('../apps/web/public/js/core/eventBus.js');
const { initLayersPanel } = await import('../apps/web/public/js/components/layersPanel.js');
const { initInspector } = await import('../apps/web/public/js/components/inspector.js');
const { initCustomSelects, syncCustomSelect } = await import('../apps/web/public/js/components/dropdown.js');
const { getDatabase } = await import('../apps/server/src/database/client.js');
const {
  computeUserProductCounts,
  createFolder,
  createProject,
  getProjectForEditor,
  getTrashCounts,
  listTrashOverview,
  listUserProjects,
  saveProjectDocument,
  trashFolder,
  trashProject,
} = await import('../apps/server/src/services/projectService.js');
const {
  createSessionForUser,
  validateSessionToken,
} = await import('../apps/server/src/services/authService.js');
const {
  createManagedUser,
  getManagedUserDetail,
  listManagedUsers,
} = await import('../apps/server/src/services/adminService.js');
const { TestHttpClient, withIsolatedServer, bootstrapAdminClient } = await import('./helpers/testServer.js');

function createTestDom() {
  let nodesCreated = 0;
  let nodesRemoved = 0;
  let attrWrites = 0;
  let textWrites = 0;
  let valueWrites = 0;
  let classToggles = 0;
  let subtreeReplacements = 0;
  const docListeners = new Map();
  let activeElement = null;

  function matches(el, sel) {
    if (!sel) return false;
    if (sel.includes(',')) return sel.split(',').some((s) => matches(el, s.trim()));
    if (sel === '[data-layer-id]') return 'layerId' in (el.dataset || {});
    if (sel === '.layer-label') return el.classList.contains('layer-label');
    if (sel === '.layer-main') return el.classList.contains('layer-main');
    if (sel === '.layer-rename-input') return el.classList.contains('layer-rename-input');
    if (sel === '[data-action="toggle-expand"]') return el.dataset?.action === 'toggle-expand';
    if (sel === '[data-action="toggle-visibility"]') return el.dataset?.action === 'toggle-visibility';
    if (sel === '[data-action="toggle-lock"]') return el.dataset?.action === 'toggle-lock';
    if (sel === 'use') return el.tagName === 'USE';
    if (sel === 'button') return el.tagName === 'BUTTON';
    if (sel === 'select') return el.tagName === 'SELECT';
    if (sel === 'select.dark-select') return el.tagName === 'SELECT' && el.classList.contains('dark-select');
    if (sel === 'option') return el.tagName === 'OPTION';
    if (sel === '[role="option"]') return el.getAttribute('role') === 'option';
    if (sel === '.hf-select-option') return el.classList.contains('hf-select-option');
    if (sel === '.hf-select-option-label') return el.classList.contains('hf-select-option-label');
    if (sel === '.color-swatch-box') return el.classList.contains('color-swatch-box');
    if (sel === '.color-native-input') return el.classList.contains('color-native-input');
    if (sel === '.color-hex-input') return el.classList.contains('color-hex-input');
    if (sel === '[data-color-preset]') return 'colorPreset' in (el.dataset || {});
    if (sel === '[data-prop-choice]') return 'propChoice' in (el.dataset || {});
    if (sel.startsWith('[data-')) {
      const m = sel.match(/^\[data-([a-z-]+)(?:="([^"]*)")?\]$/);
      if (m) {
        const key = m[1].replace(/-([a-z])/g, (_, c) => c.toUpperCase());
        if (!(key in (el.dataset || {}))) return false;
        return m[2] === undefined ? true : el.dataset[key] === m[2];
      }
    }
    return false;
  }

  function makeEl(tag = 'div', ns = null) {
    nodesCreated += 1;
    const attrs = new Map();
    const children = [];
    const classes = new Set();
    const listeners = new Map();
    const styleProps = new Map();
    let _text = '';
    let _value = '';
    let _hidden = false;
    let _disabled = false;
    let _focusedCount = 0;

    const style = new Proxy({}, {
      get(_, k) { return styleProps.get(k) || ''; },
      set(_, k, v) { styleProps.set(k, String(v)); return true; },
      deleteProperty(_, k) { styleProps.delete(k); return true; },
    });

    const el = {
      tagName: String(tag).toUpperCase(),
      namespaceURI: ns,
      id: '',
      type: tag === 'button' ? 'button' : '',
      dataset: {},
      style,
      parentNode: null,
      children,
      options: [],
      scrollTop: 0,
      clientHeight: 560,
      draggable: false,
      indeterminate: false,
      checked: false,
      placeholder: '',
      get hidden() { return _hidden; },
      set hidden(v) { _hidden = Boolean(v); },
      get disabled() { return _disabled; },
      set disabled(v) { _disabled = Boolean(v); },
      get textContent() { return _text; },
      set textContent(v) { _text = String(v ?? ''); textWrites += 1; },
      get value() { return _value; },
      set value(v) { _value = String(v ?? ''); valueWrites += 1; },
      get focusedCount() { return _focusedCount; },
      classList: {
        add: (...cs) => cs.forEach((c) => { if (c) classes.add(c); }),
        remove: (...cs) => cs.forEach((c) => classes.delete(c)),
        toggle: (c, f) => {
          classToggles += 1;
          const next = f === undefined ? !classes.has(c) : Boolean(f);
          if (next) classes.add(c); else classes.delete(c);
          return next;
        },
        contains: (c) => classes.has(c),
      },
      get className() { return [...classes].join(' '); },
      set className(v) {
        classes.clear();
        String(v || '').split(/\s+/).filter(Boolean).forEach((c) => classes.add(c));
      },
      setAttribute(k, v) {
        attrWrites += 1;
        attrs.set(k, String(v));
        if (k === 'id') el.id = String(v);
        if (k === 'class') el.className = v;
      },
      getAttribute(k) { return attrs.has(k) ? attrs.get(k) : null; },
      removeAttribute(k) { attrs.delete(k); },
      append(...items) { items.forEach((x) => el.appendChild(x)); },
      appendChild(c) {
        if (c._isFrag) {
          for (const x of c.children) {
            x.parentNode = el;
            children.push(x);
          }
          c.children.length = 0;
        } else {
          if (c.parentNode && c.parentNode !== el) c.parentNode.removeChild(c);
          if (!children.includes(c)) {
            c.parentNode = el;
            children.push(c);
          }
        }
        if (el.tagName === 'SELECT' && c.tagName === 'OPTION' && !el.options.includes(c)) {
          el.options.push(c);
        }
        return c;
      },
      insertBefore(newChild, refChild) {
        if (newChild.parentNode) newChild.parentNode.removeChild(newChild);
        newChild.parentNode = el;
        const idx = children.indexOf(refChild);
        if (idx >= 0) children.splice(idx, 0, newChild);
        else children.push(newChild);
        return newChild;
      },
      removeChild(c) {
        const idx = children.indexOf(c);
        if (idx >= 0) {
          children.splice(idx, 1);
          c.parentNode = null;
          nodesRemoved += 1;
          if (el.tagName === 'SELECT' && c.tagName === 'OPTION') {
            el.options = el.options.filter((o) => o !== c);
          }
        }
        return c;
      },
      remove() { el.parentNode?.removeChild(el); },
      replaceChildren(...items) {
        subtreeReplacements += 1;
        nodesRemoved += children.length;
        for (const ch of children) ch.parentNode = null;
        children.length = 0;
        if (el.tagName === 'SELECT') el.options = [];
        for (const item of items) el.appendChild(item);
      },
      contains(target) {
        if (target === el) return true;
        return children.some((c) => c.contains?.(target));
      },
      addEventListener(type, fn) {
        if (!listeners.has(type)) listeners.set(type, []);
        listeners.get(type).push(fn);
      },
      removeEventListener(type, fn) {
        if (!listeners.has(type)) return;
        listeners.set(type, listeners.get(type).filter((f) => f !== fn));
      },
      listenerCount(type) {
        return (listeners.get(type) || []).length;
      },
      dispatch(type, evt = {}) {
        let stopped = false;
        const event = {
          target: el,
          currentTarget: el,
          preventDefault() {},
          stopPropagation() { stopped = true; },
          ...evt,
        };
        let cur = el;
        while (cur && !stopped) {
          event.currentTarget = cur;
          const curListeners = cur._getListeners?.(type) || [];
          for (const fn of [...curListeners]) {
            fn(event);
          }
          cur = cur.parentNode;
        }
        return event;
      },
      _getListeners(type) {
        return listeners.get(type) || [];
      },
      focus() {
        activeElement = el;
        _focusedCount += 1;
      },
      select() {},
      scrollIntoView() {},
      getBoundingClientRect() {
        return { left: 0, top: 0, width: 240, height: el.dataset?.layerId ? 28 : 560, right: 240, bottom: el.dataset?.layerId ? 28 : 560 };
      },
      closest(sel) {
        let cur = el;
        while (cur) {
          if (matches(cur, sel)) return cur;
          cur = cur.parentNode;
        }
        return null;
      },
      querySelector(sel) {
        for (const c of children) {
          if (matches(c, sel)) return c;
          const nested = c.querySelector?.(sel);
          if (nested) return nested;
        }
        return null;
      },
      querySelectorAll(sel) {
        const out = [];
        const walk = (n) => {
          for (const c of n.children || []) {
            if (matches(c, sel)) out.push(c);
            walk(c);
          }
        };
        walk(el);
        return out;
      },
    };
    if (typeof globalThis.Element === 'function') {
      Object.setPrototypeOf(el, globalThis.Element.prototype);
    }
    return el;
  }

  return {
    makeEl,
    setActiveElement(el) { activeElement = el; },
    getActiveElement() { return activeElement; },
    addDocListener(type, fn) {
      if (!docListeners.has(type)) docListeners.set(type, []);
      docListeners.get(type).push(fn);
    },
    removeDocListener(type, fn) {
      if (!docListeners.has(type)) return;
      docListeners.set(type, docListeners.get(type).filter((f) => f !== fn));
    },
    dispatchDoc(type, evt = {}) {
      const event = { preventDefault() {}, stopPropagation() {}, ...evt };
      for (const fn of [...(docListeners.get(type) || [])]) fn(event);
    },
    resetStats() {
      nodesCreated = 0;
      nodesRemoved = 0;
      attrWrites = 0;
      textWrites = 0;
      valueWrites = 0;
      classToggles = 0;
      subtreeReplacements = 0;
    },
    getStats() {
      return { nodesCreated, nodesRemoved, attrWrites, textWrites, valueWrites, classToggles, subtreeReplacements };
    },
  };
}

function attachQueryCounter(sqlite) {
  const origPrepare = sqlite.prepare.bind(sqlite);
  let count = 0;
  let pageInserts = 0;
  let pageUpdates = 0;
  let pageDeletes = 0;
  let pageMetaOnlyUpdates = 0;
  sqlite.prepare = (sql) => {
    const s = origPrepare(sql);
    const trimmed = String(sql).replace(/\s+/g, ' ').trim();
    const isPageInsert = /^INSERT INTO pages/i.test(trimmed);
    const isPageUpdate = /^UPDATE pages/i.test(trimmed);
    const isPageMetaOnly = isPageUpdate && !/nodes_json\s*=/i.test(trimmed);
    const isPageDelete = /^DELETE FROM pages/i.test(trimmed);
    const wrap = (fn) => (...args) => {
      count += 1;
      if (isPageInsert) pageInserts += 1;
      if (isPageUpdate) pageUpdates += 1;
      if (isPageMetaOnly) pageMetaOnlyUpdates += 1;
      if (isPageDelete) pageDeletes += 1;
      return fn.apply(s, args);
    };
    return new Proxy(s, {
      get(t, k) {
        const v = t[k];
        if (k === 'run' || k === 'get' || k === 'all') return wrap(v);
        return typeof v === 'function' ? v.bind(t) : v;
      },
    });
  };
  return {
    reset() {
      count = 0;
      pageInserts = 0;
      pageUpdates = 0;
      pageDeletes = 0;
      pageMetaOnlyUpdates = 0;
    },
    stats() {
      return { count, pageInserts, pageUpdates, pageMetaOnlyUpdates, pageDeletes };
    },
    restore() {
      sqlite.prepare = origPrepare;
    },
  };
}

// =============================================================================
// P2-A — Layers Panel Virtualization Tests
// =============================================================================

test('P2-A: Layers Panel virtualizes 1,600 nodes, preserves hierarchy, ARIA setsize/posinset, and scroll windowing', () => {
  const prevDoc = globalThis.document;
  const prevEl = globalThis.Element;
  const prevWin = globalThis.window;
  globalThis.Element = function Element() {};

  const dom = createTestDom();
  const layersTree = dom.makeEl('div');
  layersTree.dataset.layersTree = '';
  layersTree.dataset.layersTruncated = 'true';
  layersTree.clientHeight = 560;

  globalThis.document = {
    createElement: (t) => dom.makeEl(t),
    createElementNS: (_, t) => dom.makeEl(t),
    createDocumentFragment: () => ({ _isFrag: true, children: [], appendChild(c) { this.children.push(c); } }),
    querySelector: (sel) => (sel === '[data-layers-tree]' ? layersTree : null),
  };
  globalThis.window = { innerWidth: 1280, innerHeight: 800 };

  try {
    const engine = createDocumentEngine();
    const doc = engine.createDocument({ name: 'Big Tree' });
    const page = engine.createPage(doc.id, { name: 'Main', setActive: true });
    const expandedIds = new Set();
    let lastId = null;

    for (let i = 0; i < 100; i += 1) {
      const f = engine.createNode(page.id, { type: NODE_TYPES.FRAME, name: `Frame ${i}`, position: { x: 0, y: 0 }, size: { width: 100, height: 100 } });
      expandedIds.add(f.id);
      for (let j = 0; j < 15; j += 1) {
        lastId = engine.createNode(page.id, { type: NODE_TYPES.RECTANGLE, name: `Item ${i}-${j}`, parentId: f.id, position: { x: 0, y: 0 }, size: { width: 10, height: 10 } }).id;
      }
    }

    const bus = createEventBus();
    const selectionEngine = createSelectionEngine({ documentEngine: engine, documentId: doc.id });
    const state = { engine, documentId: doc.id, expandedIds, selectionEngine, isReadOnly: false };
    const panel = initLayersPanel({
      state,
      bus,
      getActivePage: () => engine.getPage(page.id),
      getNodeIconId: () => 'ico-rect',
      layerOps: { computeLayerDropPlan, executeLayerDrop, isAncestorHidden, isAncestorLocked, isEffectivelyHidden, isEffectivelyLocked, validateLayerName },
    });

    const stats = panel.getVirtualStats();
    assert.equal(stats.totalVisibleRows, 1600);
    const mountedRows = layersTree.querySelectorAll('[data-layer-id]');
    assert.ok(mountedRows.length > 0 && mountedRows.length < 50, `Expected <50 mounted rows, got ${mountedRows.length}`);
    assert.equal(mountedRows[0].getAttribute('aria-setsize'), '1600');
    assert.equal(mountedRows[0].getAttribute('aria-posinset'), '1');

    // Scroll to middle and confirm window moves & bottom spacer shrinks
    layersTree.scrollTop = 20000;
    layersTree.dispatch('scroll');
    const midRows = layersTree.querySelectorAll('[data-layer-id]');
    assert.ok(Number(midRows[0].getAttribute('aria-posinset')) > 600);
    assert.ok(midRows.length < 50);

    // Toggle collapse on first frame does NOT reset scrollTop to 0
    const firstFrameId = engine.getPage(page.id).rootNodeIds[0];
    panel.toggleExpand(firstFrameId, false);
    assert.ok(layersTree.scrollTop > 19000, 'scrollTop must be preserved on expand/collapse');

    // Selection persists even when selected node is offscreen
    selectionEngine.select(lastId);
    panel.syncTree();
    assert.equal(selectionEngine.getPrimarySelectedNodeId(), lastId);

    // Reveal offscreen nested layer expands ancestors and mounts it
    const lastParent = engine.getNode(lastId).parentId;
    panel.toggleExpand(lastParent, false);
    const revealedRow = panel.revealLayer(lastId);
    assert.ok(revealedRow, 'revealLayer must expand collapsed ancestors and mount offscreen target');
    assert.equal(revealedRow.dataset.layerId, lastId);
    assert.equal(revealedRow.classList.contains('is-selected'), true);

    panel.destroy();
  } finally {
    globalThis.document = prevDoc;
    globalThis.Element = prevEl;
    globalThis.window = prevWin;
  }
});

test('P2-A: Layers Panel preserves inline rename, visibility/lock, keyboard nav across virtual boundaries, and drag-and-drop', () => {
  const prevDoc = globalThis.document;
  const prevEl = globalThis.Element;
  const prevWin = globalThis.window;
  globalThis.Element = function Element() {};

  const dom = createTestDom();
  const layersTree = dom.makeEl('div');
  layersTree.dataset.layersTree = '';
  layersTree.dataset.layersTruncated = 'true';
  layersTree.clientHeight = 290; // ~10 visible rows

  globalThis.document = {
    createElement: (t) => dom.makeEl(t),
    createElementNS: (_, t) => dom.makeEl(t),
    createDocumentFragment: () => ({ _isFrag: true, children: [], appendChild(c) { this.children.push(c); } }),
    querySelector: (sel) => (sel === '[data-layers-tree]' ? layersTree : null),
  };
  globalThis.window = { innerWidth: 1280, innerHeight: 800 };

  try {
    const engine = createDocumentEngine();
    const doc = engine.createDocument({ name: 'Interact' });
    const page = engine.createPage(doc.id, { name: 'P1', setActive: true });
    const expandedIds = new Set();
    const ids = [];
    for (let i = 0; i < 60; i += 1) {
      ids.push(engine.createNode(page.id, { type: NODE_TYPES.RECTANGLE, name: `Layer ${i}`, position: { x: 0, y: i * 10 }, size: { width: 20, height: 20 } }).id);
    }

    const bus = createEventBus();
    const selectionEngine = createSelectionEngine({ documentEngine: engine, documentId: doc.id });
    const historyManager = createHistoryManager();
    const state = { engine, documentId: doc.id, expandedIds, selectionEngine, historyManager, isReadOnly: false };
    const panel = initLayersPanel({
      state,
      bus,
      getActivePage: () => engine.getPage(page.id),
      getNodeIconId: () => 'ico-rect',
      layerOps: { computeLayerDropPlan, executeLayerDrop, isAncestorHidden, isAncestorLocked, isEffectivelyHidden, isEffectivelyLocked, validateLayerName },
    });

    // engine.createNode appends to rootNodeIds when options.index is omitted.
    const topId = ids[0];
    const bottomId = ids[59];
    const thirdId = ids[2];

    // Pin renaming row even when scrolled far away
    assert.equal(panel.startRename(topId), true);
    layersTree.scrollTop = 1200;
    layersTree.dispatch('scroll');
    const pinnedRename = layersTree.querySelectorAll('[data-layer-id]').find((r) => r.dataset.layerId === topId);
    assert.ok(pinnedRename, 'Renaming row must remain mounted while scrolled offscreen');
    const input = pinnedRename.querySelector('.layer-rename-input');
    assert.ok(input);
    input.value = 'Renamed Hero';
    input.dispatch('keydown', { key: 'Enter' });
    assert.equal(engine.getNode(topId).name, 'Renamed Hero');

    // Visibility and lock toggles
    panel.toggleVisibility(bottomId);
    assert.equal(engine.getNode(bottomId).visible, false);
    panel.toggleLock(bottomId);
    assert.equal(engine.getNode(bottomId).locked, true);

    // Keyboard Home/End jumps cleanly across unmounted virtual rows
    layersTree.scrollTop = 0;
    layersTree.dispatch('scroll');
    const topRowBefore = layersTree.querySelectorAll('[data-layer-id]').find((r) => r.dataset.layerId === topId);
    assert.ok(topRowBefore, 'Top row must be mounted at scrollTop 0');
    topRowBefore.dispatch('keydown', { key: 'End', target: topRowBefore });
    assert.ok(layersTree.querySelectorAll('[data-layer-id]').some((r) => r.dataset.layerId === bottomId), 'End key must scroll and mount last layer');

    const lastMounted = layersTree.querySelectorAll('[data-layer-id]').find((r) => r.dataset.layerId === bottomId);
    lastMounted.dispatch('keydown', { key: 'Home', target: lastMounted });
    assert.ok(layersTree.querySelectorAll('[data-layer-id]').some((r) => r.dataset.layerId === topId), 'Home key must scroll and mount first layer');

    // Drag and drop reorder across mounted rows
    const row0 = layersTree.querySelectorAll('[data-layer-id]').find((r) => r.dataset.layerId === topId);
    const row2 = layersTree.querySelectorAll('[data-layer-id]').find((r) => r.dataset.layerId === thirdId);
    row0.dispatch('dragstart', { target: row0, dataTransfer: { effectAllowed: '', setData() {} } });
    row2.dispatch('dragover', { target: row2, clientY: 27, dataTransfer: { dropEffect: '' } });
    row2.dispatch('drop', { target: row2 });
    assert.equal(engine.getPage(page.id).rootNodeIds.indexOf(topId), 2);

    panel.destroy();
  } finally {
    globalThis.document = prevDoc;
    globalThis.Element = prevEl;
    globalThis.window = prevWin;
  }
});

// =============================================================================
// P2-B — Dirty-Page SQLite Persistence Tests
// =============================================================================

test('P2-B: Dirty-page persistence updates only changed pages, preserves timestamps, handles reorder/insert/delete/409/rollback/ownership', async () => {
  await withIsolatedServer(async ({ baseUrl }) => {
    const admin = await bootstrapAdminClient(baseUrl);
    const { sqlite } = getDatabase();
    const adminId = sqlite.prepare("SELECT id FROM users WHERE role = 'admin' LIMIT 1").get().id;
    const secondUser = await createManagedUser({
      actorUserId: adminId,
      username: 'otheruser',
      email: 'other@example.com',
      displayName: 'Other User',
      role: 'user',
      temporaryPassword: 'StrongPassword!123',
    });

    const proj = createProject({ userId: adminId, title: 'Dirty Save Test', template: 'blank' });
    const otherProj = createProject({ userId: secondUser.user.id, title: 'Other Project', template: 'blank' });
    const otherLoaded = getProjectForEditor({ userId: secondUser.user.id, id: otherProj.id });
    const foreignPageId = otherLoaded.pages[0].id;

    const loaded = getProjectForEditor({ userId: adminId, id: proj.id });
    const eng = loaded.engine;
    const docId = loaded.doc.id;
    for (let i = 1; i < 6; i += 1) {
      const pg = eng.createPage(docId, { name: `Page ${i + 1}` });
      eng.createNode(pg.id, { type: NODE_TYPES.RECTANGLE, name: `R${i}`, position: { x: i, y: i }, size: { width: 20, height: 20 } });
    }
    const snap0 = JSON.parse(eng.serializeDocument(docId));
    let saved = saveProjectDocument({ userId: adminId, id: proj.id, expectedRevision: proj.revision, snapshot: snap0 });
    let rev = saved.revision;

    const readPageTimestamps = () => new Map(
      sqlite.prepare('SELECT id, sort_order, created_at, updated_at, nodes_json FROM pages WHERE document_id = ?').all(docId)
        .map((r) => [r.id, r]),
    );
    const beforeTs = readPageTimestamps();
    const spy = attachQueryCounter(sqlite);

    // 1. Save completely unchanged document -> 0 page writes, timestamps untouched
    spy.reset();
    let stats = null;
    saved = saveProjectDocument({
      userId: adminId,
      id: proj.id,
      expectedRevision: rev,
      snapshot: snap0,
      onPersistenceStats: (s) => { stats = s; },
    });
    rev = saved.revision;
    assert.deepEqual(stats, { inserted: 0, updatedFull: 0, updatedMeta: 0, deleted: 0, unchanged: 6, totalPages: 6 });
    assert.equal(spy.stats().pageInserts, 0);
    assert.equal(spy.stats().pageUpdates, 0);
    assert.equal(spy.stats().pageDeletes, 0);

    // 2. Edit 1 page -> exactly 1 full UPDATE, 0 DELETE, 0 INSERT
    const p1Id = snap0.pages[0].id;
    eng.createNode(p1Id, { type: NODE_TYPES.ELLIPSE, name: 'New Dot', position: { x: 10, y: 10 }, size: { width: 15, height: 15 } });
    const snap1 = JSON.parse(eng.serializeDocument(docId));
    // Inject spoofed client dirty flags to prove server ignores them
    snap1.dirtyPageIds = [];
    spy.reset();
    saved = saveProjectDocument({
      userId: adminId,
      id: proj.id,
      expectedRevision: rev,
      snapshot: snap1,
      onPersistenceStats: (s) => { stats = s; },
    });
    rev = saved.revision;
    assert.equal(stats.updatedFull, 1);
    assert.equal(stats.unchanged, 5);
    assert.equal(spy.stats().pageUpdates, 1);
    assert.equal(spy.stats().pageInserts, 0);
    assert.equal(spy.stats().pageDeletes, 0);
    const afterOneEditTs = readPageTimestamps();
    for (let i = 1; i < 6; i += 1) {
      const pid = snap0.pages[i].id;
      assert.equal(afterOneEditTs.get(pid).created_at, beforeTs.get(pid).created_at);
      assert.equal(afterOneEditTs.get(pid).updated_at, beforeTs.get(pid).updated_at);
    }

    // 3. Reorder 2 pages -> 2 metadata-only UPDATEs (no nodes_json write)
    const ids = [...eng.getDocument(docId).pageIds];
    [ids[0], ids[1]] = [ids[1], ids[0]];
    eng.reorderPages(docId, ids);
    const snapReorder = JSON.parse(eng.serializeDocument(docId));
    spy.reset();
    saved = saveProjectDocument({
      userId: adminId,
      id: proj.id,
      expectedRevision: rev,
      snapshot: snapReorder,
      onPersistenceStats: (s) => { stats = s; },
    });
    rev = saved.revision;
    assert.equal(stats.updatedMeta, 2);
    assert.equal(stats.updatedFull, 0);
    assert.equal(stats.unchanged, 4);
    assert.equal(spy.stats().pageMetaOnlyUpdates, 2);

    // 4. Insert 1 page -> 1 INSERT
    const addedPg = eng.createPage(docId, { name: 'Page 7' });
    const snapAdd = JSON.parse(eng.serializeDocument(docId));
    spy.reset();
    saved = saveProjectDocument({
      userId: adminId,
      id: proj.id,
      expectedRevision: rev,
      snapshot: snapAdd,
      onPersistenceStats: (s) => { stats = s; },
    });
    rev = saved.revision;
    assert.equal(stats.inserted, 1);
    assert.equal(spy.stats().pageInserts, 1);
    assert.equal(spy.stats().pageDeletes, 0);

    // 5. Delete 1 page -> 1 targeted DELETE
    eng.deletePage(addedPg.id);
    const snapDel = JSON.parse(eng.serializeDocument(docId));
    spy.reset();
    saved = saveProjectDocument({
      userId: adminId,
      id: proj.id,
      expectedRevision: rev,
      snapshot: snapDel,
      onPersistenceStats: (s) => { stats = s; },
    });
    rev = saved.revision;
    assert.equal(stats.deleted, 1);
    assert.equal(spy.stats().pageDeletes, 1);
    assert.equal(spy.stats().pageInserts, 0);

    // 6. Revision conflict returns 409 and leaves DB intact
    assert.throws(
      () => saveProjectDocument({ userId: adminId, id: proj.id, expectedRevision: rev - 1, snapshot: snapDel }),
      (err) => err.status === 409 && err.code === 'REVISION_CONFLICT',
    );

    // 7. Cross-user ownership isolation
    assert.throws(
      () => saveProjectDocument({ userId: secondUser.user.id, id: proj.id, expectedRevision: rev, snapshot: snapDel }),
      (err) => err.status === 404 && err.code === 'PROJECT_NOT_FOUND',
    );

    // 8. Malicious foreign page ID attack rejected with 409 and transaction rolled back
    const evilSnap = structuredClone(snapDel);
    evilSnap.pages.push({
      id: foreignPageId,
      documentId: docId,
      name: 'Hijack',
      sortOrder: 99,
      backgroundColor: '#FFFFFF',
      rootNodeIds: [],
      nodes: {},
      metadata: {},
      createdAt: Date.now(),
      updatedAt: Date.now(),
    });
    evilSnap.document.pageIds.push(foreignPageId);
    assert.throws(
      () => saveProjectDocument({ userId: adminId, id: proj.id, expectedRevision: rev, snapshot: evilSnap }),
      (err) => err.status === 409 && err.code === 'PAGE_ID_CONFLICT',
    );
    const dbRevAfterRollback = sqlite.prepare('SELECT revision FROM documents WHERE id = ?').get(docId).revision;
    assert.equal(dbRevAfterRollback, rev, 'Failed transaction must roll back document revision');

    // 9. Verify HTTP PUT contract preserved
    const putRes = await admin.request(`/api/projects/${proj.slug}/document`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': admin.csrfToken },
      body: JSON.stringify({ expectedRevision: rev, snapshot: snapDel }),
    });
    assert.equal(putRes.status, 200);
    const putJson = await putRes.json();
    assert.equal(putJson.revision, rev + 1);

    spy.restore();
  });
});

// =============================================================================
// P2-C — Database Query Consolidation Tests
// =============================================================================

test('P2-C: Query consolidation cuts route queries, enforces session JOIN, eliminates trash N+1, and preserves user isolation', async () => {
  await withIsolatedServer(async ({ baseUrl }) => {
    const admin = await bootstrapAdminClient(baseUrl);
    const { sqlite } = getDatabase();
    const adminId = sqlite.prepare("SELECT id FROM users WHERE role = 'admin' LIMIT 1").get().id;
    const user2 = await createManagedUser({
      actorUserId: adminId,
      username: 'iso_user',
      email: 'iso@example.com',
      displayName: 'Iso User',
      role: 'user',
      temporaryPassword: 'StrongPassword!123',
    });
    sqlite.prepare('UPDATE users SET must_change_password = 0 WHERE id = ?').run(user2.user.id);

    const fRoot = createFolder({ userId: adminId, name: 'Root Folder' });
    const fChild = createFolder({ userId: adminId, name: 'Child Folder', parentId: fRoot.id });
    createProject({ userId: adminId, title: 'Active <Tag> Project', folderId: fRoot.id, template: 'blank' });
    const trashedProj = createProject({ userId: adminId, title: 'Trashed P1', folderId: fChild.id, template: 'blank' });
    trashProject({ userId: adminId, id: trashedProj.id });
    trashFolder({ userId: adminId, folderId: fRoot.id });
    const pIso = createProject({ userId: user2.user.id, title: 'Private User2 Project', template: 'blank' });
    const activeAdminProj = createProject({ userId: adminId, title: 'API <HTML> Safe', template: 'blank' });

    const spy = attachQueryCounter(sqlite);

    // 1. validateSessionToken executes exactly 1 INNER JOIN query
    const { rawToken } = createSessionForUser(adminId);
    spy.reset();
    const validated = validateSessionToken(rawToken);
    assert.ok(validated && validated.user.id === adminId);
    assert.equal(spy.stats().count, 1, 'validateSessionToken must run 1 INNER JOIN query');

    // 2. listTrashOverview uses grouped aggregate (constant query count, no N+1 per folder)
    spy.reset();
    const trashOverview = listTrashOverview(adminId);
    const beforeFolderCountQueries = spy.stats().count;
    const trashCounts = getTrashCounts(adminId);
    assert.equal(trashCounts.trashedCount, trashOverview.trashedCount);
    assert.equal(trashCounts.totalTrashedProjectsCount, trashOverview.totalTrashedProjectsCount);
    assert.ok(beforeFolderCountQueries <= 5, `listTrashOverview should run <=5 queries, got ${beforeFolderCountQueries}`);
    for (let i = 0; i < 6; i += 1) {
      const tf = createFolder({ userId: adminId, name: `Extra Trash Folder ${i}` });
      trashFolder({ userId: adminId, folderId: tf.id });
    }
    spy.reset();
    listTrashOverview(adminId);
    assert.equal(spy.stats().count, beforeFolderCountQueries, 'listTrashOverview query count must not grow with folder count');

    // 3. computeUserProductCounts matches full active list count
    const allActive = listUserProjects({ userId: adminId, view: 'all' });
    const prodCounts = computeUserProductCounts(adminId);
    assert.equal(Object.values(prodCounts).reduce((a, b) => a + b, 0), allActive.length);

    // 4. Route query budgets
    spy.reset();
    const filesRes = await admin.getHtml('/files');
    assert.equal(filesRes.res.status, 200);
    assert.ok(spy.stats().count <= 5, `GET /files exceeded budget: ${spy.stats().count}`);

    spy.reset();
    const settingsRes = await admin.getHtml('/files/settings');
    assert.equal(settingsRes.res.status, 200);
    assert.ok(spy.stats().count <= 5, `GET /files/settings exceeded budget: ${spy.stats().count}`);

    spy.reset();
    const adminRes = await admin.getHtml('/admin/users');
    assert.equal(adminRes.res.status, 200);
    assert.ok(spy.stats().count <= 3, `GET /admin/users exceeded budget: ${spy.stats().count}`);

    // 5. apiGetProject reuses serializedDocumentJson and unescapes < cleanly
    spy.reset();
    const apiGet = await admin.request(`/api/projects/${activeAdminProj.slug}`);
    assert.equal(apiGet.status, 200);
    const apiJson = await apiGet.json();
    assert.equal(apiJson.document.document.name, 'API <HTML> Safe');
    assert.ok(spy.stats().count <= 5, `GET /api/projects/:slug exceeded budget: ${spy.stats().count}`);

    // 6. Admin user list & detail aggregate counts accurately
    const managedUsers = listManagedUsers();
    const adminRow = managedUsers.find((u) => u.id === adminId);
    const user2Row = managedUsers.find((u) => u.id === user2.user.id);
    assert.equal(user2Row.projectCount, 1);
    assert.equal(getManagedUserDetail(adminId).trashedProjectCount, adminRow.projectCount - allActive.length);

    // 7. No cross-user leakage
    const user2Client = new TestHttpClient(baseUrl);
    await user2Client.refreshCsrf('/login');
    const loginRes = await user2Client.postForm('/login', { identifier: 'iso_user', password: 'StrongPassword!123' });
    assert.equal(loginRes.status, 302);
    const leakAttempt = await user2Client.request(`/api/projects/${activeAdminProj.slug}`);
    assert.equal(leakAttempt.status, 404);
    assert.equal(listUserProjects({ userId: adminId, view: 'all' }).some((p) => p.id === pIso.id), false);

    spy.restore();
  });
});

// =============================================================================
// P2-D — Incremental Inspector & Dropdown DOM Tests
// =============================================================================

test('P2-D: getSharedPropertyStates resolves INSTANCE trees once per node and matches getSharedPropertyState', () => {
  const engine = createDocumentEngine();
  const doc = engine.createDocument({ name: 'Props' });
  const page = engine.createPage(doc.id, { name: 'P1', setActive: true });

  const comp = engine.createNode(page.id, { type: NODE_TYPES.COMPONENT, name: 'Btn', position: { x: 0, y: 0 }, size: { width: 120, height: 40 } });
  const { instance: inst } = createInstanceFromComponent({
    documentEngine: engine,
    componentId: comp.componentId,
    pageId: page.id,
    position: { x: 200, y: 50 },
  });
  const rect = engine.createNode(page.id, { type: NODE_TYPES.RECTANGLE, name: 'R', position: { x: 200, y: 80 }, size: { width: 120, height: 40 } });

  let resolveCalls = 0;
  const origResolve = engine.resolveInstanceTree.bind(engine);
  const wrappedEngine = {
    ...engine,
    resolveInstanceTreeReadonly: undefined,
    resolveInstanceTree: (n) => { resolveCalls += 1; return origResolve(n); },
  };

  const props = ['x', 'y', 'w', 'h', 'opacity', 'rotation', 'fillColor', 'strokeWidth'];
  const batched = getSharedPropertyStates([inst, rect], props, wrappedEngine);
  assert.equal(resolveCalls, 1, 'INSTANCE node must be resolved only once across all properties');

  for (const prop of props) {
    const single = getSharedPropertyState([inst, rect], prop, engine);
    assert.equal(batched[prop].mixed, single.mixed, `Mismatch mixed for ${prop}`);
    assert.equal(batched[prop].value, single.value, `Mismatch value for ${prop}`);
    assert.equal(batched[prop].editable, single.editable, `Mismatch editable for ${prop}`);
    assert.equal(batched[prop].someSupported, single.someSupported, `Mismatch supported for ${prop}`);
  }
});

test('P2-D: Custom dropdown reuses option DOM nodes, skips redundant writes, and Inspector preserves active focus', () => {
  const prevDoc = globalThis.document;
  const prevEl = globalThis.Element;
  const prevWin = globalThis.window;
  const prevEvent = globalThis.Event;
  globalThis.Element = function Element() {};
  globalThis.Event = class Event { constructor(t) { this.type = t; } };

  const dom = createTestDom();
  const root = dom.makeEl('div');
  const select = dom.makeEl('select');
  select.classList.add('dark-select');
  select.dataset.propSelect = 'font-family';
  for (let i = 0; i < 6; i += 1) {
    const o = dom.makeEl('option');
    o.value = `F${i}`;
    o.textContent = `Font ${i}`;
    select.appendChild(o);
  }
  root.appendChild(select);

  const xInput = dom.makeEl('input');
  xInput.dataset.propInput = 'x';
  const xWrap = dom.makeEl('div');
  xWrap.dataset.propWrap = 'x';
  xWrap.appendChild(xInput);
  root.appendChild(xWrap);

  globalThis.document = {
    body: dom.makeEl('body'),
    get activeElement() { return dom.getActiveElement(); },
    createElement: (t) => dom.makeEl(t),
    createElementNS: (_, t) => dom.makeEl(t),
    addEventListener: dom.addDocListener,
    removeEventListener: dom.removeDocListener,
    getElementById: () => null,
    querySelector: (sel) => {
      if (sel === '[data-prop-select="font-family"]') return select;
      if (sel === '[data-prop-input="x"]') return xInput;
      if (sel === '[data-prop-wrap="x"]') return xWrap;
      return null;
    },
    querySelectorAll: (sel) => (sel.includes('select') ? [select] : []),
  };
  globalThis.window = { innerWidth: 1280, innerHeight: 800, addEventListener() {}, removeEventListener() {} };

  try {
    const bus = createEventBus();
    const selectApi = initCustomSelects({ root, bus });

    // Redundant syncCustomSelect must create/remove 0 nodes and perform 0 writes
    dom.resetStats();
    for (let i = 0; i < 10; i += 1) {
      syncCustomSelect(select);
    }
    const ddStats = dom.getStats();
    assert.equal(ddStats.nodesCreated, 0);
    assert.equal(ddStats.nodesRemoved, 0);
    assert.equal(ddStats.subtreeReplacements, 0);
    assert.equal(ddStats.attrWrites, 0);
    assert.equal(ddStats.textWrites, 0);

    // Inspector preserves focused input value during sync
    const engine = createDocumentEngine();
    const doc = engine.createDocument({ name: 'Focus' });
    const page = engine.createPage(doc.id, { name: 'P1', setActive: true });
    const r = engine.createNode(page.id, { type: NODE_TYPES.RECTANGLE, name: 'R', position: { x: 42, y: 10 }, size: { width: 50, height: 50 } });
    const selectionEngine = createSelectionEngine({ documentEngine: engine, documentId: doc.id });
    selectionEngine.select(r.id);

    const inspectorApi = initInspector({
      state: { engine, documentId: doc.id, selectionEngine, isReadOnly: false },
      bus,
      propertyOps: {
        MIXED_VALUE,
        applyPropertyUpdate,
        capturePropertySnapshot,
        computeScrubbedValue,
        formatPropertyNumber,
        getNodeProperty,
        getPrimaryStroke,
        getSharedPropertyState,
        getSharedPropertyStates,
        parseFiniteInput,
        restorePropertySnapshot,
      },
    });
    assert.equal(xInput.value, '42');
    xInput.focus();
    xInput.value = '123';
    engine.updateNode(r.id, { position: { x: 99, y: 10 } });
    inspectorApi.sync();
    assert.equal(xInput.value, '123', 'Focused input must not be overwritten by background sync');

    // No redundant DOM writes on unchanged sync
    dom.setActiveElement(null);
    inspectorApi.sync();
    dom.resetStats();
    inspectorApi.sync();
    inspectorApi.sync();
    const inspStats = dom.getStats();
    assert.equal(inspStats.attrWrites, 0);
    assert.equal(inspStats.classToggles, 0);
    assert.equal(inspStats.valueWrites, 0);

    selectApi.destroy();
    inspectorApi.destroy?.();
  } finally {
    globalThis.document = prevDoc;
    globalThis.Element = prevEl;
    globalThis.window = prevWin;
    globalThis.Event = prevEvent;
  }
});
