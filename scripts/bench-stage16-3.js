import { performance } from 'node:perf_hooks';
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

const { NODE_TYPES, createDocumentEngine } = await import('../packages/document-engine/src/index.js');
const {
  MIXED_VALUE,
  applyPropertyUpdate,
  capturePropertySnapshot,
  computeLayerDropPlan,
  computeScrubbedValue,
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
const { withIsolatedServer, bootstrapAdminClient } = await import('../tests/helpers/testServer.js');
const {
  saveProjectDocument,
  createProject,
  createFolder,
  trashFolder,
  getProjectForEditor,
} = await import('../apps/server/src/services/projectService.js');
const { getDatabase } = await import('../apps/server/src/database/client.js');

const PHASE = process.argv[2] || 'SNAPSHOT';

function createBenchmarkDom() {
  let nodesCreated = 0;
  let nodesRemoved = 0;
  let subtreeReplacements = 0;
  let attrWrites = 0;
  let classToggles = 0;
  let textWrites = 0;
  let valueWrites = 0;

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
      scrollHeight: 0,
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
      set className(v) { classes.clear(); String(v || '').split(/\s+/).filter(Boolean).forEach((c) => classes.add(c)); },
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
        if (newChild._isFrag) {
          const items = [...newChild.children];
          newChild.children.length = 0;
          for (const item of items) el.insertBefore(item, refChild);
          return newChild;
        }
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
        }
        return c;
      },
      remove() { el.parentNode?.removeChild(el); },
      replaceChildren(...items) {
        subtreeReplacements += 1;
        nodesRemoved += children.length;
        for (const ch of children) ch.parentNode = null;
        children.length = 0;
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
      dispatch(type, evt = {}) {
        for (const fn of [...(listeners.get(type) || [])]) fn({ target: el, preventDefault() {}, stopPropagation() {}, ...evt });
      },
      focus() {},
      select() {},
      scrollIntoView() {},
      getBoundingClientRect() { return { left: 0, top: 0, width: 240, height: 28, right: 240, bottom: 28 }; },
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
    return el;
  }

  function matches(el, sel) {
    if (!sel) return false;
    if (sel.includes(',')) return sel.split(',').some((s) => matches(el, s.trim()));
    if (sel === '[data-layer-id]') return 'layerId' in (el.dataset || {});
    if (sel === '.layer-label') return el.classList.contains('layer-label');
    if (sel === '.layer-main') return el.classList.contains('layer-main');
    if (sel === '[data-action="toggle-expand"]') return el.dataset?.action === 'toggle-expand';
    if (sel === '[data-action="toggle-visibility"]') return el.dataset?.action === 'toggle-visibility';
    if (sel === '[data-action="toggle-lock"]') return el.dataset?.action === 'toggle-lock';
    if (sel === 'use') return el.tagName === 'USE';
    if (sel === '[role="option"]') return el.getAttribute('role') === 'option';
    if (sel === 'select') return el.tagName === 'SELECT';
    if (sel === 'select.dark-select') return el.tagName === 'SELECT' && el.classList.contains('dark-select');
    if (sel === 'option') return el.tagName === 'OPTION';
    if (sel === '.hf-select-option') return el.classList.contains('hf-select-option');
    if (sel === '.color-swatch-box') return el.classList.contains('color-swatch-box');
    if (sel === '.color-native-input') return el.classList.contains('color-native-input');
    if (sel === '.color-hex-input') return el.classList.contains('color-hex-input');
    if (sel === '[data-color-preset]') return 'colorPreset' in (el.dataset || {});
    if (sel === '[data-prop-choice]') return 'propChoice' in (el.dataset || {});
    if (sel === '.panel-section-body') return el.classList.contains('panel-section-body');
    if (sel === '.panel-section-title') return el.classList.contains('panel-section-title');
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

  return {
    makeEl,
    resetStats() {
      nodesCreated = 0;
      nodesRemoved = 0;
      subtreeReplacements = 0;
      attrWrites = 0;
      classToggles = 0;
      textWrites = 0;
      valueWrites = 0;
    },
    getStats() {
      return { nodesCreated, nodesRemoved, subtreeReplacements, attrWrites, classToggles, textWrites, valueWrites };
    },
  };
}

function buildLayersTreeDoc(tier) {
  const engine = createDocumentEngine();
  const doc = engine.createDocument({ name: `Layers ${tier}` });
  const page = engine.createPage(doc.id, { name: 'Main', setActive: true });
  const expandedIds = new Set();
  let lastId = null;

  if (tier === 'small') {
    for (let i = 0; i < 10; i += 1) {
      const f = engine.createNode(page.id, { type: NODE_TYPES.FRAME, name: `Frame ${i}`, position: { x: i * 100, y: 0 }, size: { width: 80, height: 80 } });
      expandedIds.add(f.id);
      lastId = engine.createNode(page.id, { type: NODE_TYPES.RECTANGLE, name: `Rect ${i}`, parentId: f.id, position: { x: 10, y: 10 }, size: { width: 40, height: 40 } }).id;
    }
  } else if (tier === 'medium') {
    for (let i = 0; i < 25; i += 1) {
      const f = engine.createNode(page.id, { type: NODE_TYPES.FRAME, name: `Frame ${i}`, position: { x: i * 100, y: 0 }, size: { width: 80, height: 80 } });
      expandedIds.add(f.id);
      for (let j = 0; j < 10; j += 1) {
        lastId = engine.createNode(page.id, { type: NODE_TYPES.RECTANGLE, name: `Rect ${i}-${j}`, parentId: f.id, position: { x: j * 8, y: 10 }, size: { width: 20, height: 20 } }).id;
      }
    }
  } else if (tier === 'large') {
    for (let i = 0; i < 100; i += 1) {
      const f = engine.createNode(page.id, { type: NODE_TYPES.FRAME, name: `Frame ${i}`, position: { x: i * 100, y: 0 }, size: { width: 80, height: 80 } });
      expandedIds.add(f.id);
      for (let j = 0; j < 15; j += 1) {
        lastId = engine.createNode(page.id, { type: NODE_TYPES.RECTANGLE, name: `Rect ${i}-${j}`, parentId: f.id, position: { x: j * 5, y: 10 }, size: { width: 12, height: 12 } }).id;
      }
    }
  } else if (tier === 'deep') {
    let parentId = null;
    for (let d = 0; d < 250; d += 1) {
      const f = engine.createNode(page.id, { type: NODE_TYPES.FRAME, name: `Depth ${d}`, parentId, position: { x: 0, y: 0 }, size: { width: 400, height: 400 } });
      expandedIds.add(f.id);
      parentId = f.id;
      lastId = f.id;
    }
  } else if (tier === 'siblings') {
    for (let i = 0; i < 2000; i += 1) {
      lastId = engine.createNode(page.id, { type: NODE_TYPES.RECTANGLE, name: `Sibling ${i}`, position: { x: 0, y: i }, size: { width: 20, height: 20 } }).id;
    }
  }

  const totalNodes = engine.flattenNodeTree(page.id).length;
  return { engine, doc, page, expandedIds, lastId, totalNodes };
}

function runLayersBenchmarks() {
  const prevDoc = globalThis.document;
  const prevEl = globalThis.Element;
  const prevWin = globalThis.window;
  globalThis.Element = function Element() {};

  const results = {};
  for (const tier of ['small', 'medium', 'large', 'deep', 'siblings']) {
    const dom = createBenchmarkDom();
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

    const { engine, doc, page, expandedIds, lastId, totalNodes } = buildLayersTreeDoc(tier);
    const bus = createEventBus();
    const selectionEngine = createSelectionEngine({ documentEngine: engine, documentId: doc.id });
    const state = { engine, documentId: doc.id, expandedIds, selectionEngine, isReadOnly: false };

    dom.resetStats();
    const t0 = performance.now();
    const panel = initLayersPanel({
      state,
      bus,
      getActivePage: () => engine.getPage(page.id),
      getNodeIconId: () => 'ico-rect',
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
    const initMs = +(performance.now() - t0).toFixed(2);
    const initDom = dom.getStats();
    const mountedRows = layersTree.querySelectorAll('[data-layer-id]').length;

    // Expand/collapse benchmark
    const firstFrameId = engine.getPage(page.id).rootNodeIds[0];
    dom.resetStats();
    const tc0 = performance.now();
    panel.toggleExpand(firstFrameId, false);
    panel.toggleExpand(firstFrameId, true);
    const toggleMs = +(performance.now() - tc0).toFixed(2);

    // Scroll benchmark (simulate 5 scroll jumps)
    dom.resetStats();
    const ts0 = performance.now();
    for (let s = 0; s < 5; s += 1) {
      layersTree.scrollTop = Math.floor((totalNodes * 29) * (s / 5));
      layersTree.dispatch('scroll');
    }
    const scrollMs = +(performance.now() - ts0).toFixed(2);
    const scrollRowsMounted = layersTree.querySelectorAll('[data-layer-id]').length;

    // Reveal last layer
    dom.resetStats();
    const tr0 = performance.now();
    const revealed = panel.revealLayer(lastId);
    const revealMs = +(performance.now() - tr0).toFixed(2);

    // Selection sync benchmark
    dom.resetStats();
    const tsel0 = performance.now();
    for (let k = 0; k < 10; k += 1) {
      selectionEngine.select(lastId);
      panel.syncTree();
    }
    const sync10Ms = +(performance.now() - tsel0).toFixed(2);

    panel.destroy();
    results[tier] = {
      totalNodes,
      initMs,
      mountedRows,
      initNodesCreated: initDom.nodesCreated,
      toggleExpandPairMs: toggleMs,
      scroll5Ms: scrollMs,
      scrollRowsMounted,
      revealLastMs: revealMs,
      revealedOk: Boolean(revealed),
      sync10Ms,
    };
  }

  globalThis.document = prevDoc;
  globalThis.Element = prevEl;
  globalThis.window = prevWin;
  return results;
}

function runInspectorAndDropdownBenchmarks() {
  const prevDoc = globalThis.document;
  const prevEl = globalThis.Element;
  const prevWin = globalThis.window;
  const prevEvent = globalThis.Event;
  globalThis.Element = function Element() {};
  globalThis.Event = class Event { constructor(t) { this.type = t; } };

  const dom = createBenchmarkDom();
  const root = dom.makeEl('div');
  const fontSelect = dom.makeEl('select');
  fontSelect.classList.add('dark-select');
  fontSelect.dataset.propSelect = 'font-family';
  for (let i = 0; i < 12; i += 1) {
    const o = dom.makeEl('option');
    o.value = `Font${i}`;
    o.textContent = `Font ${i}`;
    fontSelect.appendChild(o);
  }
  root.appendChild(fontSelect);

  const bySelector = new Map();
  bySelector.set('[data-prop-select="font-family"]', fontSelect);
  const propInputs = ['x', 'y', 'rotation', 'w', 'h', 'corner-radius', 'opacity', 'fill-opacity', 'stroke-width', 'font-size', 'line-height', 'letter-spacing', 'paragraph-spacing'];
  for (const key of propInputs) {
    const input = dom.makeEl('input');
    input.dataset.propInput = key;
    const wrap = dom.makeEl('div');
    wrap.dataset.propWrap = key;
    wrap.appendChild(input);
    root.appendChild(wrap);
    bySelector.set(`[data-prop-input="${key}"]`, input);
    bySelector.set(`[data-prop-wrap="${key}"]`, wrap);
  }

  globalThis.document = {
    body: dom.makeEl('body'),
    activeElement: null,
    createElement: (t) => dom.makeEl(t),
    createElementNS: (_, t) => dom.makeEl(t),
    addEventListener() {},
    removeEventListener() {},
    getElementById: () => null,
    querySelector: (sel) => bySelector.get(sel) || null,
    querySelectorAll: (sel) => (sel.includes('select') ? [fontSelect] : []),
  };
  globalThis.window = { innerWidth: 1280, innerHeight: 800, addEventListener() {}, removeEventListener() {} };

  const bus = createEventBus();
  const selectApi = initCustomSelects({ root, bus });

  const engine = createDocumentEngine();
  const doc = engine.createDocument({ name: 'Inspector Bench' });
  const page = engine.createPage(doc.id, { name: 'P1', setActive: true });
  const rects = [];
  for (let i = 0; i < 20; i += 1) {
    rects.push(engine.createNode(page.id, {
      type: NODE_TYPES.RECTANGLE,
      name: `Rect ${i}`,
      position: { x: i * 10, y: i * 5 },
      size: { width: 100, height: 60 },
      fills: [{ type: 'SOLID', color: i % 2 === 0 ? '#0D99FF' : '#FF5500', visible: true, opacity: 1 }],
    }));
  }
  const selectionEngine = createSelectionEngine({ documentEngine: engine, documentId: doc.id });
  const state = { engine, documentId: doc.id, selectionEngine, isReadOnly: false };

  const inspectorApi = initInspector({
    state,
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

  // 20 selection switches
  selectionEngine.select(rects[0].id);
  dom.resetStats();
  const tSel0 = performance.now();
  for (let i = 0; i < 20; i += 1) {
    selectionEngine.select(rects[i].id);
    inspectorApi.sync();
  }
  const sel20Ms = +(performance.now() - tSel0).toFixed(2);
  const sel20Stats = dom.getStats();

  // 30 identical numeric property syncs on 20 multi-selected nodes
  selectionEngine.selectMultiple(rects.map((r) => r.id));
  inspectorApi.sync();
  dom.resetStats();
  const tUpd0 = performance.now();
  for (let i = 0; i < 30; i += 1) {
    engine.updateNode(rects[0].id, { position: { x: i, y: 0 } });
    inspectorApi.sync();
  }
  const prop30Ms = +(performance.now() - tUpd0).toFixed(2);
  const prop30Stats = dom.getStats();

  // 50 redundant syncCustomSelect calls
  dom.resetStats();
  const tDd0 = performance.now();
  for (let i = 0; i < 50; i += 1) {
    syncCustomSelect(fontSelect);
  }
  const dd50Ms = +(performance.now() - tDd0).toFixed(2);
  const dd50Stats = dom.getStats();

  selectApi.destroy();
  inspectorApi.destroy?.();
  globalThis.document = prevDoc;
  globalThis.Element = prevEl;
  globalThis.window = prevWin;
  globalThis.Event = prevEvent;

  return {
    selectionSwitch20: { ms: sel20Ms, ...sel20Stats },
    multiSelectPropUpdate30: { ms: prop30Ms, ...prop30Stats },
    redundantDropdownSync50: { ms: dd50Ms, ...dd50Stats },
  };
}

async function runServerBenchmarks() {
  return withIsolatedServer(async ({ baseUrl }) => {
    const admin = await bootstrapAdminClient(baseUrl);
    const { sqlite } = getDatabase();
    const userId = sqlite.prepare('SELECT id FROM users LIMIT 1').get().id;

    const folders = [];
    for (let i = 0; i < 10; i += 1) {
      folders.push(createFolder({ userId, name: `Folder ${i}` }));
    }
    const projects = [];
    for (let i = 0; i < 50; i += 1) {
      projects.push(createProject({
        userId,
        title: `Proj ${String(i).padStart(2, '0')}`,
        folderId: folders[i % 10].id,
        template: 'blank',
      }));
    }
    for (let i = 7; i < 10; i += 1) {
      trashFolder({ userId, folderId: folders[i].id });
    }

    const origPrepare = sqlite.prepare.bind(sqlite);
    let queryCount = 0;
    let writeOps = { insertPage: 0, updatePage: 0, deletePage: 0, selectPageOwner: 0 };
    sqlite.prepare = (sql) => {
      const stmt = origPrepare(sql);
      const s = String(sql).trim();
      const isPageInsert = /^INSERT\s+INTO\s+pages/i.test(s);
      const isPageUpdate = /^UPDATE\s+pages/i.test(s);
      const isPageDelete = /^DELETE\s+FROM\s+pages/i.test(s);
      const isPageOwner = /^SELECT\s+(?:id,\s*)?document_id\s+AS\s+documentId\s+FROM\s+pages/i.test(s);
      const wrap = (fn) => (...args) => {
        queryCount += 1;
        if (isPageInsert) writeOps.insertPage += 1;
        if (isPageUpdate) writeOps.updatePage += 1;
        if (isPageDelete) writeOps.deletePage += 1;
        if (isPageOwner) writeOps.selectPageOwner += 1;
        return fn.apply(stmt, args);
      };
      return new Proxy(stmt, {
        get(t, p) {
          const val = t[p];
          if (p === 'run' || p === 'get' || p === 'all') return wrap(val);
          return typeof val === 'function' ? val.bind(t) : val;
        },
      });
    };

    const measure = async (fn) => {
      queryCount = 0;
      writeOps = { insertPage: 0, updatePage: 0, deletePage: 0, selectPageOwner: 0 };
      const t0 = performance.now();
      const res = await fn();
      return { ms: +(performance.now() - t0).toFixed(2), queries: queryCount, ops: { ...writeOps }, res };
    };

    const files = await measure(() => admin.getHtml('/files'));
    const settings = await measure(() => admin.getHtml('/files/settings'));
    const trash = await measure(() => admin.getHtml('/files/trash'));
    const adminUsers = await measure(() => admin.getHtml('/admin/users'));

    // Build 20-page, 1,000-node document
    const bigProj = projects[0];
    const loaded = getProjectForEditor({ userId, id: bigProj.id });
    const eng = loaded.engine;
    const docId = loaded.doc.id;
    for (let p = 1; p < 20; p += 1) {
      const pg = eng.createPage(docId, { name: `Page ${p + 1}` });
      for (let n = 0; n < 50; n += 1) {
        eng.createNode(pg.id, {
          type: NODE_TYPES.RECTANGLE,
          name: `R${p}_${n}`,
          position: { x: n * 10, y: p * 10 },
          size: { width: 40, height: 30 },
        });
      }
    }
    const initialSnap = JSON.parse(eng.serializeDocument(docId));
    let saved = saveProjectDocument({ userId, id: bigProj.id, expectedRevision: bigProj.revision, snapshot: initialSnap });
    let rev = saved.revision;

    const projRef = bigProj.slug || bigProj.id;
    const editorSsr = await measure(() => admin.getHtml(`/files/frame/${bigProj.urlId || bigProj.id}`));
    const apiGet = await measure(() => admin.request(`/api/projects/${projRef}`, { method: 'GET' }));

    // Edit 1 node on 1 page of 20
    const page1Id = initialSnap.pages[0].id;
    eng.createNode(page1Id, { type: NODE_TYPES.RECTANGLE, name: 'Edited', position: { x: 0, y: 0 }, size: { width: 50, height: 50 } });
    const onePageSnap = JSON.parse(eng.serializeDocument(docId));
    const put1 = await measure(() => saveProjectDocument({ userId, id: bigProj.id, expectedRevision: rev, snapshot: onePageSnap }));
    rev = put1.res.revision;

    // Save unchanged 20-page doc
    const putUnchanged = await measure(() => saveProjectDocument({ userId, id: bigProj.id, expectedRevision: rev, snapshot: onePageSnap }));
    rev = putUnchanged.res.revision;

    // Reorder 2 pages of 20
    const ids = [...eng.getDocument(docId).pageIds];
    [ids[0], ids[1]] = [ids[1], ids[0]];
    eng.reorderPages(docId, ids);
    const reorderSnap = JSON.parse(eng.serializeDocument(docId));
    const putReorder = await measure(() => saveProjectDocument({ userId, id: bigProj.id, expectedRevision: rev, snapshot: reorderSnap }));
    rev = putReorder.res.revision;

    // Add 1 page
    const newPg = eng.createPage(docId, { name: 'Page 21' });
    eng.createNode(newPg.id, { type: NODE_TYPES.RECTANGLE, name: 'New', position: { x: 10, y: 10 }, size: { width: 30, height: 30 } });
    const addPageSnap = JSON.parse(eng.serializeDocument(docId));
    const putAdd = await measure(() => saveProjectDocument({ userId, id: bigProj.id, expectedRevision: rev, snapshot: addPageSnap }));
    rev = putAdd.res.revision;

    // Delete 1 page
    eng.deletePage(newPg.id);
    const delPageSnap = JSON.parse(eng.serializeDocument(docId));
    const putDel = await measure(() => saveProjectDocument({ userId, id: bigProj.id, expectedRevision: rev, snapshot: delPageSnap }));
    rev = putDel.res.revision;

    // HTTP PUT unchanged 20-page doc
    const httpPut = await measure(() => admin.request(`/api/projects/${projRef}/document`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        'X-CSRF-Token': admin.csrfToken,
      },
      body: JSON.stringify({ expectedRevision: rev, snapshot: delPageSnap }),
    }));

    return {
      routes: {
        files: { queries: files.queries, ms: files.ms, status: files.res.res?.status ?? files.res.status },
        settings: { queries: settings.queries, ms: settings.ms, status: settings.res.res?.status ?? settings.res.status },
        trash: { queries: trash.queries, ms: trash.ms, status: trash.res.res?.status ?? trash.res.status },
        adminUsers: { queries: adminUsers.queries, ms: adminUsers.ms, status: adminUsers.res.res?.status ?? adminUsers.res.status },
        editorSsr: { queries: editorSsr.queries, ms: editorSsr.ms, status: editorSsr.res.res?.status ?? editorSsr.res.status },
        apiGetProject: { queries: apiGet.queries, ms: apiGet.ms, status: apiGet.res.status },
      },
      persistence: {
        editOnePageOf20: { ms: put1.ms, queries: put1.queries, ops: put1.ops },
        saveUnchanged20Pages: { ms: putUnchanged.ms, queries: putUnchanged.queries, ops: putUnchanged.ops },
        reorder2Of20Pages: { ms: putReorder.ms, queries: putReorder.queries, ops: putReorder.ops },
        insertOnePageInto20: { ms: putAdd.ms, queries: putAdd.queries, ops: putAdd.ops },
        deleteOnePageFrom21: { ms: putDel.ms, queries: putDel.queries, ops: putDel.ops },
        httpPutUnchanged20Pages: { ms: httpPut.ms, queries: httpPut.queries, ops: httpPut.ops, status: httpPut.res.status },
      },
    };
  });
}

const layers = runLayersBenchmarks();
const inspector = runInspectorAndDropdownBenchmarks();
const server = await runServerBenchmarks();
console.log(JSON.stringify({ phase: PHASE, layers, inspector, server }, null, 2));
