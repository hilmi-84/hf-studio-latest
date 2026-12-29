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

const {
  NODE_TYPES,
  createDocumentEngine,
} = await import('../packages/document-engine/src/index.js');
const {
  DEFAULT_CLIPBOARD_OFFSET,
  HISTORY_COMMAND_TYPES,
  MIXED_VALUE,
  applyPropertyUpdate,
  captureDocumentPatchSnapshot,
  captureNodePatchSnapshots,
  capturePagePatchSnapshot,
  capturePropertySnapshot,
  captureSubtreeSnapshot,
  computeLayerDropPlan,
  computeScrubbedValue,
  convertPropertySnapshotToPatches,
  copySelectionToClipboard,
  createComponentFromSelection,
  createHistoryManager,
  createInstanceFromComponent,
  createSelectionEngine,
  deleteLayersSafely,
  duplicateSelection,
  executeLayerDrop,
  filterRootNodeIds,
  formatPropertyNumber,
  getNodeProperty,
  getNodeSiblingIndex,
  getPrimaryStroke,
  getSharedPropertyState,
  getSharedPropertyStates,
  inspectLayerDeletionImpact,
  isAncestorHidden,
  isAncestorLocked,
  isEffectivelyHidden,
  isEffectivelyLocked,
  parseFiniteInput,
  pasteFromClipboard,
  recordCreateNode,
  recordDeletedSubtrees,
  recordDocumentPatchIfChanged,
  recordDuplicateNode,
  recordHierarchyChange,
  recordNodePatchIfChanged,
  recordPagePatchIfChanged,
  recordPasteNodes,
  restorePropertySnapshot,
  setInstanceOverride,
  validateLayerName,
} = await import('../packages/editor-core/src/index.js');
const {
  hitTestPage,
  renderPageTree,
} = await import('../packages/canvas-engine/src/index.js');
const { createCanvasTextMeasurer } = await import('../packages/text-engine/src/index.js');
const { createEventBus } = await import('../apps/web/public/js/core/eventBus.js');
const { createInitialState, getActivePage, getNodeIconId, getSelectedNodes } = await import('../apps/web/public/js/core/state.js');
const { initClipboard } = await import('../apps/web/public/js/core/clipboard.js');
const { initKeyboardShortcuts } = await import('../apps/web/public/js/core/keyboard.js');
const { initLayersPanel } = await import('../apps/web/public/js/components/layersPanel.js');
const { initInspector } = await import('../apps/web/public/js/components/inspector.js');
const { initContextMenu } = await import('../apps/web/public/js/components/contextMenu.js');
const { getDatabase } = await import('../apps/server/src/database/client.js');
const { createProject } = await import('../apps/server/src/services/projectService.js');
const { createManagedUser } = await import('../apps/server/src/services/adminService.js');
const { TestHttpClient, withIsolatedServer, bootstrapAdminClient } = await import('./helpers/testServer.js');

const layerOps = {
  computeLayerDropPlan,
  executeLayerDrop,
  isAncestorHidden,
  isAncestorLocked,
  isEffectivelyHidden,
  isEffectivelyLocked,
  validateLayerName,
};

const historyOps = {
  HISTORY_COMMAND_TYPES,
  captureDocumentPatchSnapshot,
  captureNodePatchSnapshots,
  capturePagePatchSnapshot,
  captureSubtreeSnapshot,
  convertPropertySnapshotToPatches,
  filterRootNodeIds,
  getNodeSiblingIndex,
  recordCreateNode,
  recordDeletedSubtrees,
  recordDocumentPatchIfChanged,
  recordDuplicateNode,
  recordHierarchyChange,
  recordNodePatchIfChanged,
  recordPagePatchIfChanged,
  recordPasteNodes,
};

const clipboardOps = {
  copySelectionToClipboard,
  duplicateSelection,
  pasteFromClipboard,
};

const propertyOps = {
  MIXED_VALUE,
  applyPropertyUpdate,
  capturePropertySnapshot,
  computeScrubbedValue,
  createCanvasTextMeasurer,
  formatPropertyNumber,
  getNodeProperty,
  getPrimaryStroke,
  getSharedPropertyState,
  getSharedPropertyStates,
  parseFiniteInput,
  restorePropertySnapshot,
};

const componentOps = {
  deleteLayersSafely,
  inspectLayerDeletionImpact,
};

function createTestEnvironment({ setupUi = false } = {}) {
  const windowListeners = new Map();
  const docListeners = new Map();
  let activeElement = null;

  function matchesSelector(el, sel) {
    if (!el || !sel) return false;
    if (sel.includes(',')) return sel.split(',').some((part) => matchesSelector(el, part.trim()));
    if (sel === '[data-layers-tree]') return 'layersTree' in (el.dataset || {});
    if (sel === '.layers-scroll') return el.classList.contains('layers-scroll');
    if (sel === '[data-layer-id]') return 'layerId' in (el.dataset || {});
    if (sel === '.layer-label') return el.classList.contains('layer-label');
    if (sel === '.layer-main') return el.classList.contains('layer-main');
    if (sel === '.layer-rename-input') return el.classList.contains('layer-rename-input');
    if (sel === '[role="menuitem"]:not(:disabled)') {
      return el.getAttribute('role') === 'menuitem' && !el.disabled;
    }
    if (sel === '[data-context-group="editor"][role="menuitem"]') {
      return el.dataset?.contextGroup === 'editor' && el.getAttribute('role') === 'menuitem';
    }
    if (sel === '[data-action="toggle-expand"]') return el.dataset?.action === 'toggle-expand';
    if (sel === '[data-action="toggle-visibility"]') return el.dataset?.action === 'toggle-visibility';
    if (sel === '[data-action="toggle-lock"]') return el.dataset?.action === 'toggle-lock';
    if (sel === 'use') return el.tagName === 'USE';
    if (sel === 'button') return el.tagName === 'BUTTON';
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

  function createEl(tag = 'div', ns = null) {
    const attrs = new Map();
    const classes = new Set();
    const children = [];
    const listeners = new Map();
    const styleProps = new Map();
    let _text = '';
    let _value = '';
    let _hidden = false;
    let _disabled = false;

    const style = new Proxy({}, {
      get(_, k) { return styleProps.get(k) || ''; },
      set(_, k, v) { styleProps.set(k, String(v)); return true; },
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
      scrollTop: 0,
      clientHeight: 560,
      draggable: false,
      isContentEditable: false,
      get hidden() { return _hidden; },
      set hidden(v) { _hidden = Boolean(v); },
      get disabled() { return _disabled; },
      set disabled(v) { _disabled = Boolean(v); },
      get textContent() { return _text; },
      set textContent(v) { _text = String(v ?? ''); },
      get value() { return _value; },
      set value(v) { _value = String(v ?? ''); },
      classList: {
        add: (...cs) => cs.forEach((c) => c && classes.add(c)),
        remove: (...cs) => cs.forEach((c) => classes.delete(c)),
        toggle: (c, f) => {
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
        attrs.set(k, String(v));
        if (k === 'id') el.id = String(v);
        if (k === 'class') el.className = v;
        if (k === 'contenteditable') {
          el.isContentEditable = v === 'true' || v === '';
        }
      },
      getAttribute(k) { return attrs.has(k) ? attrs.get(k) : null; },
      removeAttribute(k) {
        attrs.delete(k);
        if (k === 'contenteditable') el.isContentEditable = false;
      },
      append(...items) { items.forEach((i) => el.appendChild(i)); },
      appendChild(c) {
        if (c?._isFrag) {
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
        }
        return c;
      },
      remove() { el.parentNode?.removeChild(el); },
      replaceChildren(...items) {
        for (const ch of children) ch.parentNode = null;
        children.length = 0;
        for (const item of items) el.appendChild(item);
      },
      contains(target) {
        if (target === el) return true;
        return children.some((c) => c.contains?.(target));
      },
      focus() { activeElement = el; },
      blur() { if (activeElement === el) activeElement = null; },
      select() {},
      getBoundingClientRect() {
        return { top: 0, left: 0, width: 240, height: 560, right: 240, bottom: 560 };
      },
      addEventListener(type, fn) {
        if (!listeners.has(type)) listeners.set(type, []);
        listeners.get(type).push(fn);
      },
      removeEventListener(type, fn) {
        if (!listeners.has(type)) return;
        listeners.set(type, listeners.get(type).filter((f) => f !== fn));
      },
      dispatchEvent(evt) {
        evt.target = evt.target || el;
        evt.preventDefault = evt.preventDefault || (() => { evt.defaultPrevented = true; });
        evt.stopPropagation = evt.stopPropagation || (() => { evt.propagationStopped = true; });
        for (const fn of listeners.get(typeOfEvt(evt)) || []) fn(evt);
      },
      closest(sel) {
        let cur = el;
        while (cur) {
          if (matchesSelector(cur, sel)) return cur;
          cur = cur.parentNode;
        }
        return null;
      },
      querySelector(sel) {
        for (const ch of children) {
          if (matchesSelector(ch, sel)) return ch;
          const nested = ch.querySelector?.(sel);
          if (nested) return nested;
        }
        return null;
      },
      querySelectorAll(sel) {
        const res = [];
        const walk = (cur) => {
          for (const ch of cur.children || []) {
            if (matchesSelector(ch, sel)) res.push(ch);
            walk(ch);
          }
        };
        walk(el);
        return res;
      },
    };
    return el;
  }

  function typeOfEvt(e) { return e?.type || ''; }

  const root = createEl('body');
  const layersTree = createEl('div');
  layersTree.className = 'layers-scroll';
  layersTree.dataset.layersTree = '';
  root.appendChild(layersTree);

  const contextMenu = createEl('div');
  contextMenu.className = 'context-menu';
  contextMenu.dataset.component = 'context-menu';
  contextMenu.hidden = true;
  for (const [action, reqNode, group] of [
    ['rename', 'true', 'editor'],
    ['duplicate', 'true', 'editor'],
    ['delete', 'true', 'editor'],
    ['copy', 'true', 'editor'],
    ['paste', null, 'editor'],
  ]) {
    const btn = createEl('button');
    btn.setAttribute('role', 'menuitem');
    btn.dataset.contextAction = action;
    btn.dataset.contextGroup = group;
    if (reqNode) btn.dataset.requiresNode = reqNode;
    contextMenu.appendChild(btn);
  }
  root.appendChild(contextMenu);

  const inspectorSection = createEl('div');
  inspectorSection.dataset.component = 'inspector';
  const propXInput = createEl('input');
  propXInput.dataset.propInput = 'x';
  const propYInput = createEl('input');
  propYInput.dataset.propInput = 'y';
  inspectorSection.appendChild(propXInput);
  inspectorSection.appendChild(propYInput);
  root.appendChild(inspectorSection);

  const prevWindow = globalThis.window;
  const prevDocument = globalThis.document;
  const prevElement = globalThis.Element;
  const prevNode = globalThis.Node;

  class MockNode {}
  Object.defineProperty(MockNode, Symbol.hasInstance, {
    value: (inst) => Boolean(inst && typeof inst === 'object' && typeof inst.tagName === 'string'),
  });
  class MockElement extends MockNode {}
  Object.defineProperty(MockElement, Symbol.hasInstance, {
    value: (inst) => Boolean(inst && typeof inst === 'object' && typeof inst.tagName === 'string'),
  });
  globalThis.Element = MockElement;
  globalThis.Node = MockNode;

  globalThis.window = {
    innerWidth: 1280,
    innerHeight: 800,
    addEventListener(type, fn) {
      if (!windowListeners.has(type)) windowListeners.set(type, []);
      windowListeners.get(type).push(fn);
    },
    removeEventListener(type, fn) {
      if (!windowListeners.has(type)) return;
      windowListeners.set(type, windowListeners.get(type).filter((f) => f !== fn));
    },
  };

  globalThis.document = {
    get activeElement() { return activeElement; },
    set activeElement(el) { activeElement = el; },
    getElementById(id) {
      const findById = (cur) => {
        if (cur.id === id) return cur;
        for (const ch of cur.children || []) {
          const found = findById(ch);
          if (found) return found;
        }
        return null;
      };
      return findById(root);
    },
    createElement: (tag) => createEl(tag),
    createElementNS: (ns, tag) => createEl(tag, ns),
    createDocumentFragment: () => ({
      _isFrag: true,
      children: [],
      appendChild(c) { this.children.push(c); return c; },
    }),
    querySelector: (sel) => root.querySelector(sel),
    querySelectorAll: (sel) => root.querySelectorAll(sel),
    addEventListener(type, fn) {
      if (!docListeners.has(type)) docListeners.set(type, []);
      docListeners.get(type).push(fn);
    },
  };

  const bus = createEventBus();
  const state = createInitialState();
  const doc = state.engine.getDocument(state.documentId);
  const page = state.engine.getPage(doc.activePageId);

  // Clear default seed nodes so tests build deterministic fixtures cleanly
  for (const rid of [...page.rootNodeIds]) {
    state.engine.deleteNode(rid);
  }
  state.selectionEngine.clear();
  state.historyManager.clear();

  let layersPanel = null;
  let clipboardCtrl = null;
  let inspectorCtrl = null;

  if (setupUi) {
    state.historyManager.onChange((payload) => {
      bus.emit('history:changed', payload);
      if (payload.reason === 'undo' || payload.reason === 'redo') {
        bus.emit('history:applied', payload);
        if (payload.structureChanged) {
          bus.emit('layer:structure-changed', {
            action: payload.reason,
            affectedNodeIds: payload.affectedNodeIds,
          });
        }
      }
    });
    bus.on('history:undo', () => state.historyManager.undo());
    bus.on('history:redo', () => state.historyManager.redo());
    bus.on('selection:select', ({ id }) => {
      state.selectionEngine.select(id);
    });

    layersPanel = initLayersPanel({
      state,
      bus,
      getActivePage,
      getNodeIconId,
      layerOps,
      historyOps,
      componentOps,
    });
    inspectorCtrl = initInspector({
      state,
      bus,
      propertyOps,
      historyOps,
      getActivePage,
      getSelectedNodes,
    });
    initContextMenu({ state, bus });
    clipboardCtrl = initClipboard({ state, bus, clipboardOps });
    initKeyboardShortcuts({ state, bus });
  }

  function dispatchKey(key, opts = {}) {
    let defaultPrevented = false;
    const evt = {
      key,
      code: opts.code || '',
      ctrlKey: Boolean(opts.ctrlKey),
      metaKey: Boolean(opts.metaKey),
      altKey: Boolean(opts.altKey),
      shiftKey: Boolean(opts.shiftKey),
      repeat: Boolean(opts.repeat),
      target: opts.target || root,
      preventDefault() { defaultPrevented = true; },
      stopPropagation() {},
    };
    for (const fn of windowListeners.get('keydown') || []) {
      fn(evt);
    }
    return { defaultPrevented, event: evt };
  }

  function cleanup() {
    layersPanel?.destroy?.();
    clipboardCtrl?.destroy?.();
    globalThis.window = prevWindow;
    globalThis.document = prevDocument;
    globalThis.Element = prevElement;
    globalThis.Node = prevNode;
  }

  return {
    root,
    layersTree,
    contextMenu,
    propXInput,
    propYInput,
    bus,
    state,
    engine: state.engine,
    selectionEngine: state.selectionEngine,
    historyManager: state.historyManager,
    doc,
    page,
    layersPanel,
    clipboardCtrl,
    inspectorCtrl,
    createEl,
    dispatchKey,
    dispatchDocEvent(type, evt = {}) {
      const event = {
        type,
        target: evt.target || root,
        preventDefault() { event.defaultPrevented = true; },
        stopPropagation() {},
        defaultPrevented: false,
        ...evt,
      };
      for (const fn of docListeners.get(type) || []) {
        fn(event);
      }
      return event;
    },
    cleanup,
  };
}

function collectSubtreeIdsFromEngine(engine, rootId) {
  const out = [];
  const visit = (id) => {
    const node = engine.getNode(id);
    if (!node) return;
    out.push(id);
    for (const cid of node.childIds || []) visit(cid);
  };
  visit(rootId);
  return out;
}

function createSpyCanvasCtx() {
  const ops = [];
  const noop = () => {};
  return {
    ops,
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    globalAlpha: 1,
    font: '',
    textBaseline: 'top',
    textAlign: 'left',
    save: noop,
    restore: noop,
    clearRect: noop,
    fillRect: noop,
    setTransform: noop,
    translate: noop,
    rotate: noop,
    scale: noop,
    beginPath: noop,
    closePath: noop,
    moveTo: noop,
    lineTo: noop,
    bezierCurveTo: noop,
    ellipse: noop,
    rect: noop,
    arc: noop,
    clip: noop,
    stroke: noop,
    fillText: noop,
    measureText: (t) => ({ width: String(t || '').length * 8 }),
    fill() { ops.push(this.fillStyle); },
    createLinearGradient() { return { addColorStop: noop }; },
    createRadialGradient() { return { addColorStop: noop }; },
  };
}

test('Stage 16.4 (1): Duplicate 1 layer preserves properties, offset (+16,+16), selection, DEC-010 order, and Undo/Redo', () => {
  const env = createTestEnvironment({ setupUi: true });
  try {
    const r1 = env.engine.createNode(env.page.id, {
      id: 'rect-one',
      type: NODE_TYPES.RECTANGLE,
      name: 'Card',
      position: { x: 40, y: 60 },
      size: { width: 120, height: 80 },
      fills: [{ type: 'SOLID', color: '#0D99FF', visible: true, opacity: 1 }],
    });
    env.layersPanel.renderTree();
    env.selectionEngine.select(r1.id);

    const dup = env.layersPanel.duplicateLayer(r1.id);
    assert.ok(dup && dup.id !== r1.id);
    assert.equal(dup.name, 'Card (Copy)');
    assert.deepEqual(dup.position, { x: 56, y: 76 });
    assert.deepEqual(env.selectionEngine.getSelectedNodeIds(), [dup.id]);

    const updatedPage = env.engine.getPage(env.page.id);
    // DEC-010: r1 remains index 0, cloned sibling inserted immediately after at index 1
    assert.deepEqual(updatedPage.rootNodeIds, [r1.id, dup.id]);
    assert.equal(env.propXInput.value, '56');
    assert.equal(env.propYInput.value, '76');

    assert.ok(env.historyManager.undo());
    assert.equal(env.engine.getNode(dup.id), null);
    assert.deepEqual(env.engine.getPage(env.page.id).rootNodeIds, [r1.id]);
    assert.deepEqual(env.selectionEngine.getSelectedNodeIds(), [r1.id]);

    assert.ok(env.historyManager.redo());
    assert.ok(env.engine.getNode(dup.id));
    assert.deepEqual(env.engine.getPage(env.page.id).rootNodeIds, [r1.id, dup.id]);
    assert.deepEqual(env.selectionEngine.getSelectedNodeIds(), [dup.id]);
  } finally {
    env.cleanup();
  }
});

test('Stage 16.4 (2): Duplicate 2, 5, and many (30) layers duplicates ALL selected layers in one Undo/Redo transaction', () => {
  const env = createTestEnvironment({ setupUi: true });
  try {
    const batchCounts = [2, 5, 30];
    for (const count of batchCounts) {
      // Reset page cleanly for each count
      for (const rid of [...env.engine.getPage(env.page.id).rootNodeIds]) {
        env.engine.deleteNode(rid);
      }
      env.selectionEngine.clear();
      env.historyManager.clear();

      const createdIds = [];
      for (let i = 0; i < count; i += 1) {
        const node = env.engine.createNode(env.page.id, {
          type: NODE_TYPES.RECTANGLE,
          name: `Layer ${i}`,
          position: { x: 10 + i * 25, y: 20 + i * 10 },
          size: { width: 20, height: 20 },
        });
        createdIds.push(node.id);
      }
      // Select in arbitrary reverse order to verify DEC-010 sibling order preservation
      const reverseSelection = [...createdIds].reverse();
      env.selectionEngine.selectMultiple(reverseSelection);
      env.layersPanel.renderTree();

      env.dispatchKey('d', { ctrlKey: true });

      const afterPage = env.engine.getPage(env.page.id);
      assert.equal(afterPage.rootNodeIds.length, count * 2, `Expected ${count * 2} roots after duplicating ${count} layers`);

      const selectedAfter = env.selectionEngine.getSelectedNodeIds();
      assert.equal(selectedAfter.length, count, `All ${count} duplicated layers should be selected`);
      for (const sid of selectedAfter) {
        assert.equal(createdIds.includes(sid), false, 'Selection must move strictly to new cloned IDs');
      }
      // Exact DEC-010 relative order of cloned layers matches originals
      for (let i = 0; i < count; i += 1) {
        const clonedNode = env.engine.getNode(selectedAfter[i]);
        const origNode = env.engine.getNode(createdIds[i]);
        assert.equal(clonedNode.name, `${origNode.name} (Copy)`);
        assert.deepEqual(clonedNode.position, {
          x: origNode.position.x + 16,
          y: origNode.position.y + 16,
        });
      }

      // Must be recorded as 1 atomic history entry
      assert.equal(env.historyManager.getHistoryState().undoCount, 1);
      assert.ok(env.historyManager.undo());
      assert.deepEqual(env.engine.getPage(env.page.id).rootNodeIds, createdIds);
      assert.deepEqual(new Set(env.selectionEngine.getSelectedNodeIds()), new Set(reverseSelection));

      assert.ok(env.historyManager.redo());
      assert.equal(env.engine.getPage(env.page.id).rootNodeIds.length, count * 2);
      assert.deepEqual(env.selectionEngine.getSelectedNodeIds(), selectedAfter);
    }
  } finally {
    env.cleanup();
  }
});

test('Stage 16.4 (3): Duplicate layers across different parents/groups and mixed parent+descendant selection', () => {
  const env = createTestEnvironment({ setupUi: true });
  try {
    const groupA = env.engine.createNode(env.page.id, {
      id: 'group-a',
      type: NODE_TYPES.GROUP,
      name: 'Group A',
      position: { x: 0, y: 0 },
      size: { width: 200, height: 200 },
    });
    const aChild1 = env.engine.createNode(env.page.id, {
      id: 'a-c1',
      type: NODE_TYPES.RECTANGLE,
      name: 'A1',
      parentId: groupA.id,
      position: { x: 10, y: 10 },
      size: { width: 40, height: 40 },
    });
    const aChild2 = env.engine.createNode(env.page.id, {
      id: 'a-c2',
      type: NODE_TYPES.RECTANGLE,
      name: 'A2',
      parentId: groupA.id,
      position: { x: 60, y: 10 },
      size: { width: 40, height: 40 },
    });

    const frameB = env.engine.createNode(env.page.id, {
      id: 'frame-b',
      type: NODE_TYPES.FRAME,
      name: 'Frame B',
      position: { x: 300, y: 0 },
      size: { width: 200, height: 200 },
    });
    const bChild1 = env.engine.createNode(env.page.id, {
      id: 'b-c1',
      type: NODE_TYPES.ELLIPSE,
      name: 'B1',
      parentId: frameB.id,
      position: { x: 320, y: 20 },
      size: { width: 50, height: 50 },
    });

    // Multi-select across two different containers
    env.selectionEngine.selectMultiple([aChild2.id, bChild1.id, aChild1.id]);
    const clonedRoots = env.layersPanel.duplicateLayers();
    assert.equal(clonedRoots.length, 3);

    const groupAAfter = env.engine.getNode(groupA.id);
    const frameBAfter = env.engine.getNode(frameB.id);
    assert.equal(groupAAfter.childIds.length, 4);
    assert.equal(frameBAfter.childIds.length, 2);

    // Selected clones stay in their respective parents
    const clonedAC1 = env.engine.getNode(groupAAfter.childIds[2]);
    const clonedAC2 = env.engine.getNode(groupAAfter.childIds[3]);
    assert.equal(clonedAC1.parentId, groupA.id);
    assert.equal(clonedAC2.parentId, groupA.id);
    assert.equal(clonedAC1.name, 'A1 (Copy)');
    assert.equal(clonedAC2.name, 'A2 (Copy)');
    const clonedBC1 = env.engine.getNode(frameBAfter.childIds[1]);
    assert.equal(clonedBC1.parentId, frameB.id);
    assert.equal(clonedBC1.name, 'B1 (Copy)');

    // Undo and verify mixed parent+descendant selection doesn't double-clone descendants
    assert.ok(env.historyManager.undo());
    env.selectionEngine.selectMultiple([groupA.id, aChild1.id, bChild1.id]);
    const mixedClones = env.layersPanel.duplicateLayers();
    // Should clone Group A (with its children inside) and B1, NOT an extra A1 root!
    assert.equal(mixedClones.length, 2);
    assert.equal(mixedClones[0].name, 'Group A (Copy)');
    assert.equal(mixedClones[0].childIds.length, 2);
    assert.equal(mixedClones[1].name, 'B1 (Copy)');
    assert.equal(env.engine.getNode(groupA.id).childIds.length, 2);
  } finally {
    env.cleanup();
  }
});

test('Stage 16.4 (4): Duplicate nested groups & child layers preserves relative offsets, expanded state, and deep properties', () => {
  const env = createTestEnvironment({ setupUi: true });
  try {
    const outer = env.engine.createNode(env.page.id, {
      id: 'outer-frame',
      type: NODE_TYPES.FRAME,
      name: 'Outer Frame',
      position: { x: 100, y: 100 },
      size: { width: 320, height: 240 },
    });
    const innerGroup = env.engine.createNode(env.page.id, {
      id: 'inner-group',
      type: NODE_TYPES.GROUP,
      name: 'Inner Group',
      parentId: outer.id,
      position: { x: 120, y: 130 },
      size: { width: 200, height: 150 },
    });
    const leafText = env.engine.createNode(env.page.id, {
      id: 'leaf-text',
      type: NODE_TYPES.TEXT,
      name: 'Title',
      parentId: innerGroup.id,
      position: { x: 140, y: 155 },
      size: { width: 120, height: 28 },
      text: {
        characters: 'Nested Copy',
        fontFamily: 'Inter',
        fontSize: 18,
        fontWeight: 700,
        fills: [{ type: 'SOLID', color: '#AABBCC', visible: true, opacity: 1 }],
      },
    });
    const leafVec = env.engine.createNode(env.page.id, {
      id: 'leaf-vec',
      type: NODE_TYPES.VECTOR,
      name: 'Star Vector',
      parentId: innerGroup.id,
      position: { x: 145, y: 190 },
      size: { width: 40, height: 40 },
      vectorPath: {
        contours: [{
          closed: true,
          segments: [
            { x: 0, y: 0, pointType: 'CORNER' },
            { x: 40, y: 0, pointType: 'CORNER' },
            { x: 20, y: 40, pointType: 'CORNER' },
          ],
        }],
      },
    });

    env.state.expandedIds.add(outer.id);
    env.state.expandedIds.add(innerGroup.id);
    env.selectionEngine.select(outer.id);

    const [clonedOuter] = env.layersPanel.duplicateLayers();
    assert.ok(clonedOuter);
    assert.equal(clonedOuter.childIds.length, 1);
    assert.equal(env.state.expandedIds.has(clonedOuter.id), true);

    const clonedInner = env.engine.getNode(clonedOuter.childIds[0]);
    assert.equal(clonedInner.name, 'Inner Group');
    assert.equal(clonedInner.parentId, clonedOuter.id);
    assert.equal(clonedInner.childIds.length, 2);
    assert.equal(env.state.expandedIds.has(clonedInner.id), true);

    const clonedText = env.engine.getNode(clonedInner.childIds[0]);
    const clonedVec = env.engine.getNode(clonedInner.childIds[1]);
    assert.equal(clonedText.id !== leafText.id, true);
    assert.equal(clonedVec.id !== leafVec.id, true);
    assert.equal(clonedText.text.characters, 'Nested Copy');
    assert.equal(clonedText.text.fontWeight, 700);
    assert.equal(clonedVec.vectorPath.contours[0].segments.length, 3);

    // Check consistent offset (+16, +16) and preserved relative geometry
    assert.deepEqual(clonedOuter.position, { x: 116, y: 116 });
    assert.deepEqual(clonedInner.position, { x: 136, y: 146 });
    assert.deepEqual(clonedText.position, { x: 156, y: 171 });
    assert.deepEqual(clonedVec.position, { x: 161, y: 206 });
    assert.equal(clonedText.position.x - clonedOuter.position.x, leafText.position.x - outer.position.x);
    assert.equal(clonedVec.position.y - clonedOuter.position.y, leafVec.position.y - outer.position.y);
  } finally {
    env.cleanup();
  }
});

test('Stage 16.4 (5-7): Copy/Paste single, multi-selection, nested structures, repeated paste unique IDs, and Cmd/Ctrl shortcuts', () => {
  const env = createTestEnvironment({ setupUi: true });
  try {
    const gradientFill = {
      type: 'LINEAR_GRADIENT',
      visible: true,
      opacity: 0.9,
      gradient: {
        stops: [
          { offset: 0, color: '#FF0088', opacity: 1 },
          { offset: 1, color: '#00AAFF', opacity: 1 },
        ],
        start: { x: 0, y: 0 },
        end: { x: 1, y: 1 },
      },
    };
    const imageFill = {
      type: 'IMAGE',
      assetId: 'asset-hero-img-01',
      scaleMode: 'FILL',
      visible: true,
      opacity: 1,
    };

    const g1 = env.engine.createNode(env.page.id, {
      id: 'cp-group',
      type: NODE_TYPES.GROUP,
      name: 'Hero Group',
      position: { x: 50, y: 80 },
      size: { width: 220, height: 140 },
    });
    const imgRect = env.engine.createNode(env.page.id, {
      id: 'cp-img',
      type: NODE_TYPES.RECTANGLE,
      name: 'Photo',
      parentId: g1.id,
      position: { x: 60, y: 90 },
      size: { width: 100, height: 100 },
      fills: [imageFill, gradientFill],
      strokes: [{ color: '#FFFFFF', width: 3, visible: true }],
    });
    const soloText = env.engine.createNode(env.page.id, {
      id: 'cp-text',
      type: NODE_TYPES.TEXT,
      name: 'Heading',
      position: { x: 300, y: 80 },
      size: { width: 160, height: 40 },
      rotation: 12,
      text: {
        characters: 'Ship Fast',
        fontFamily: 'Inter',
        fontSize: 22,
        fontWeight: 600,
        letterSpacing: 1.5,
        fills: [{ type: 'SOLID', color: '#112233', visible: true, opacity: 1 }],
      },
    });

    // Single Copy/Paste first using macOS Cmd (metaKey)
    env.selectionEngine.select(soloText.id);
    const cmdCopy = env.dispatchKey('c', { metaKey: true });
    assert.equal(cmdCopy.defaultPrevented, true);
    assert.equal(env.state.clipboard.items.length, 1);

    const cmdPaste = env.dispatchKey('v', { metaKey: true });
    assert.equal(cmdPaste.defaultPrevented, true);
    const singlePasteSelected = env.selectionEngine.getSelectedNodeIds();
    assert.equal(singlePasteSelected.length, 1);
    const singlePasted = env.engine.getNode(singlePasteSelected[0]);
    assert.notEqual(singlePasted.id, soloText.id);
    assert.equal(singlePasted.rotation, 12);
    assert.equal(singlePasted.text.letterSpacing, 1.5);
    assert.deepEqual(singlePasted.position, {
      x: soloText.position.x + DEFAULT_CLIPBOARD_OFFSET,
      y: soloText.position.y + DEFAULT_CLIPBOARD_OFFSET,
    });

    // Undo single paste before testing multi-selection Copy & repeated Paste
    assert.ok(env.historyManager.undo());
    assert.equal(env.engine.getNode(singlePasted.id), null);

    // Multi-selection Copy using Ctrl+C
    env.selectionEngine.selectMultiple([g1.id, soloText.id]);
    env.dispatchKey('c', { ctrlKey: true });
    assert.equal(env.state.clipboard.items.length, 2);

    const allPastedIds = new Set([g1.id, imgRect.id, soloText.id]);
    const pasteBatches = [];
    for (let pasteNum = 1; pasteNum <= 3; pasteNum += 1) {
      env.dispatchKey('v', { ctrlKey: true });
      const activeIds = env.selectionEngine.getSelectedNodeIds();
      assert.equal(activeIds.length, 2, `Paste #${pasteNum} must select both pasted root layers`);
      pasteBatches.push(activeIds);

      for (const rootId of activeIds) {
        const subIds = collectSubtreeIdsFromEngine(env.engine, rootId);
        for (const sid of subIds) {
          assert.equal(allPastedIds.has(sid), false, `ID "${sid}" must be globally unique across pastes`);
          allPastedIds.add(sid);
        }
      }

      const pastedGroup = env.engine.getNode(activeIds[0]);
      const pastedText = env.engine.getNode(activeIds[1]);
      const expectedOffset = DEFAULT_CLIPBOARD_OFFSET * pasteNum;
      assert.equal(pastedGroup.name, 'Hero Group (Copy)');
      assert.deepEqual(pastedGroup.position, { x: 50 + expectedOffset, y: 80 + expectedOffset });
      assert.equal(pastedGroup.childIds.length, 1);

      const pastedImg = env.engine.getNode(pastedGroup.childIds[0]);
      assert.equal(pastedImg.fills[0].assetId, 'asset-hero-img-01');
      assert.equal(pastedImg.fills[1].type, 'LINEAR_GRADIENT');
      assert.equal(pastedImg.strokes[0].width, 3);
      assert.deepEqual(pastedImg.position, { x: 60 + expectedOffset, y: 90 + expectedOffset });
      assert.deepEqual(pastedText.position, { x: 300 + expectedOffset, y: 80 + expectedOffset });
    }

    // Undo/Redo each paste cleanly
    for (let i = 2; i >= 0; i -= 1) {
      assert.ok(env.historyManager.undo());
      for (const pid of pasteBatches[i]) {
        assert.equal(env.engine.getNode(pid), null);
      }
    }
    assert.equal(env.engine.getPage(env.page.id).rootNodeIds.length, 2);
    assert.ok(env.historyManager.redo());
    assert.equal(env.engine.getPage(env.page.id).rootNodeIds.length, 4);
  } finally {
    env.cleanup();
  }
});

test('Stage 16.4 (6, 8, 9): Clipboard survives selection change/source deletion, handles Components/Instances, empty clipboard & invalid nodes safely', () => {
  const env = createTestEnvironment({ setupUi: true });
  try {
    // Empty clipboard paste is safe no-op
    const emptyRes = env.clipboardCtrl.paste();
    assert.equal(emptyRes.pasted, false);
    assert.equal(emptyRes.reason, 'EMPTY_CLIPBOARD');
    assert.equal(env.historyManager.getHistoryState().undoCount, 0);

    // Build Component + child + overridden Instance
    const compRect = env.engine.createNode(env.page.id, {
      id: 'comp-bg',
      type: NODE_TYPES.RECTANGLE,
      name: 'Button BG',
      position: { x: 10, y: 10 },
      size: { width: 140, height: 44 },
      fills: [{ type: 'SOLID', color: '#3B82F6', visible: true, opacity: 1 }],
    });
    const compLabel = env.engine.createNode(env.page.id, {
      id: 'comp-lbl',
      type: NODE_TYPES.TEXT,
      name: 'Button Label',
      position: { x: 24, y: 20 },
      size: { width: 100, height: 24 },
      text: { characters: 'Save', fontFamily: 'Inter', fontSize: 14, fontWeight: 600 },
    });
    env.selectionEngine.selectMultiple([compRect.id, compLabel.id]);
    const { component: comp } = createComponentFromSelection({
      documentEngine: env.engine,
      documentId: env.doc.id,
      pageId: env.page.id,
      nodeIds: [compRect.id, compLabel.id],
      name: 'Primary Button',
    });
    const compChildTextId = env.engine.getNode(comp.id).childIds[1];

    const { instance: inst } = createInstanceFromComponent({
      documentEngine: env.engine,
      documentId: env.doc.id,
      pageId: env.page.id,
      componentId: comp.componentId,
      position: { x: 200, y: 10 },
    });
    setInstanceOverride({
      documentEngine: env.engine,
      instanceId: inst.id,
      path: compChildTextId,
      patch: { metadata: { text: 'Submit' } },
    });

    // 1) Copy both INSTANCE (earlier index) and COMPONENT (later index) -> intra-batch link remapping + overrides!
    const otherRect = env.engine.createNode(env.page.id, {
      id: 'unrelated',
      type: NODE_TYPES.RECTANGLE,
      name: 'Unrelated',
      position: { x: 0, y: 300 },
      size: { width: 50, height: 50 },
    });
    env.selectionEngine.selectMultiple([inst.id, comp.id]);
    env.clipboardCtrl.copy();

    // Change selection after Copy and delete nothing yet
    env.selectionEngine.select(otherRect.id);
    const batchPaste = env.clipboardCtrl.paste();
    assert.equal(batchPaste.pasted, true);
    assert.equal(batchPaste.nodes.length, 2);

    const pastedComp = batchPaste.nodes.find((n) => n.type === NODE_TYPES.COMPONENT);
    const pastedInst = batchPaste.nodes.find((n) => n.type === NODE_TYPES.INSTANCE);
    assert.ok(pastedComp && pastedInst);
    assert.notEqual(pastedComp.componentId, comp.componentId);
    assert.equal(pastedInst.componentId, pastedComp.componentId, 'Intra-batch instance must link to cloned Main Component');
    const pastedCompChildTextId = pastedComp.childIds[1];
    assert.equal(pastedInst.overrides.nodes[pastedCompChildTextId].metadata.text, 'Submit');

    // 2) Copy ONLY the original instance, change selection, then DELETE the original instance & Main Component before pasting!
    env.selectionEngine.select(inst.id);
    const instOnlyCopy = copySelectionToClipboard({
      documentEngine: env.engine,
      selectionEngine: env.selectionEngine,
    });
    assert.equal(instOnlyCopy.copied, true);
    env.selectionEngine.select(otherRect.id);
    env.engine.deleteNode(inst.id);
    env.engine.deleteNode(comp.id);

    const orphanPaste = pasteFromClipboard({
      documentEngine: env.engine,
      documentId: env.doc.id,
      targetPageId: env.page.id,
      clipboardPayload: instOnlyCopy.payload,
      selectionEngine: env.selectionEngine,
      historyManager: env.historyManager,
    });
    assert.equal(orphanPaste.pasted, true);
    assert.equal(orphanPaste.nodes[0].type, NODE_TYPES.FRAME, 'Missing Main Component should gracefully materialize detached fallback');
    assert.equal(orphanPaste.nodes[0].childIds.length, 2);

    // 3) Copy with nonexistent node IDs returns safe failure
    const invalidCopy = copySelectionToClipboard({
      documentEngine: env.engine,
      nodeIds: ['missing-node-1', 'missing-node-2'],
    });
    assert.equal(invalidCopy.copied, false);
    assert.equal(invalidCopy.payload, null);

    // 4) Cross-page paste clears missing parentId and pastes onto Page 2 cleanly
    const page2 = env.engine.createPage(env.doc.id, { id: 'page-2', name: 'Page 2', setActive: true });
    const crossPaste = pasteFromClipboard({
      documentEngine: env.engine,
      documentId: env.doc.id,
      targetPageId: page2.id,
      clipboardPayload: instOnlyCopy.payload,
      selectionEngine: env.selectionEngine,
    });
    assert.equal(crossPaste.pasted, true);
    assert.equal(crossPaste.nodes[0].pageId, page2.id);
    assert.equal(crossPaste.nodes[0].parentId, null);
  } finally {
    env.cleanup();
  }
});

test('Stage 16.4 (11): Context Menu Copy/Paste/Duplicate multi-selection & typing/editor shortcut isolation', () => {
  const env = createTestEnvironment({ setupUi: true });
  try {
    const a = env.engine.createNode(env.page.id, {
      id: 'ctx-a',
      type: NODE_TYPES.RECTANGLE,
      name: 'Ctx A',
      position: { x: 10, y: 10 },
      size: { width: 50, height: 50 },
    });
    const b = env.engine.createNode(env.page.id, {
      id: 'ctx-b',
      type: NODE_TYPES.RECTANGLE,
      name: 'Ctx B',
      position: { x: 80, y: 10 },
      size: { width: 50, height: 50 },
    });
    env.selectionEngine.selectMultiple([a.id, b.id]);
    env.layersPanel.renderTree();

    // Shortcuts must NOT fire in INPUT, TEXTAREA, contentEditable, or active textEditor
    const inputEl = env.createEl('input');
    const textareaEl = env.createEl('textarea');
    const ceEl = env.createEl('div');
    ceEl.setAttribute('contenteditable', 'true');

    env.root.appendChild(inputEl);
    env.root.appendChild(textareaEl);
    env.root.appendChild(ceEl);

    const beforeCount = env.engine.getPage(env.page.id).rootNodeIds.length;
    for (const target of [inputEl, textareaEl, ceEl]) {
      const dRes = env.dispatchKey('d', { ctrlKey: true, target });
      const cRes = env.dispatchKey('c', { ctrlKey: true, target });
      const vRes = env.dispatchKey('v', { ctrlKey: true, target });
      assert.equal(dRes.defaultPrevented, false);
      assert.equal(cRes.defaultPrevented, false);
      assert.equal(vRes.defaultPrevented, false);
      assert.equal(env.state.clipboard, null);
      assert.equal(env.engine.getPage(env.page.id).rootNodeIds.length, beforeCount);
    }

    // Inline textEditor active guard
    env.state.textEditor = { isEditing: () => true };
    const textEditRes = env.dispatchKey('d', { ctrlKey: true });
    assert.equal(textEditRes.defaultPrevented, false);
    assert.equal(env.engine.getPage(env.page.id).rootNodeIds.length, beforeCount);
    env.state.textEditor = null;

    // Inline rename guard
    env.layersPanel.startRename(a.id);
    const renameInput = env.layersTree.querySelector('.layer-rename-input');
    assert.ok(renameInput);
    const renameRes = env.dispatchKey('c', { ctrlKey: true, target: renameInput });
    assert.equal(renameRes.defaultPrevented, false);
    assert.equal(env.state.clipboard, null);
    renameInput.dispatchEvent({ type: 'keydown', key: 'Escape' });

    // Context menu multi-select Copy -> Paste -> Duplicate
    const rowA = env.layersTree.querySelector('[data-layer-id="ctx-a"]');
    globalThis.document.querySelector('[data-component="context-menu"]');
    // Simulate context menu open via right-click on already-selected layer A
    env.contextMenu.dataset.targetId = a.id;
    env.contextMenu.hidden = false;
    const copyBtn = env.contextMenu.querySelector('[data-context-action="copy"]');
    const pasteBtn = env.contextMenu.querySelector('[data-context-action="paste"]');
    const dupBtn = env.contextMenu.querySelector('[data-context-action="duplicate"]');
    assert.ok(rowA && copyBtn && pasteBtn && dupBtn);

    env.contextMenu.dispatchEvent({ type: 'click', target: copyBtn });
    assert.equal(env.state.clipboard.items.length, 2);

    env.contextMenu.dispatchEvent({ type: 'click', target: pasteBtn });
    assert.equal(env.engine.getPage(env.page.id).rootNodeIds.length, 4);
    assert.equal(env.selectionEngine.getSelectedNodeIds().length, 2);

    // Duplicate the newly pasted multi-selection via context menu
    const pastedPrimary = env.selectionEngine.getPrimarySelectedNodeId();
    env.contextMenu.dataset.targetId = pastedPrimary;
    env.contextMenu.dispatchEvent({ type: 'click', target: dupBtn });
    assert.equal(env.engine.getPage(env.page.id).rootNodeIds.length, 6);
    assert.equal(env.selectionEngine.getSelectedNodeIds().length, 2);
  } finally {
    env.cleanup();
  }
});

test('Stage 16.4 (12): Autosave, SQLite save/reload persistence, DEC-010 Canvas hit-test & rendering, and ownership isolation', async () => {
  const env = createTestEnvironment({ setupUi: true });
  let dirtyEvents = 0;
  env.bus.on('history:changed', (payload) => {
    if (payload && payload.reason !== 'clear') dirtyEvents += 1;
  });

  try {
    const back = env.engine.createNode(env.page.id, {
      id: 'dec-back',
      type: NODE_TYPES.RECTANGLE,
      name: 'Back Red',
      position: { x: 0, y: 0 },
      size: { width: 100, height: 100 },
      fills: [{ type: 'SOLID', color: '#FF0000', visible: true, opacity: 1 }],
    });
    const front = env.engine.createNode(env.page.id, {
      id: 'dec-front',
      type: NODE_TYPES.RECTANGLE,
      name: 'Front Blue',
      position: { x: 0, y: 0 },
      size: { width: 100, height: 100 },
      fills: [{ type: 'SOLID', color: '#0000FF', visible: true, opacity: 1 }],
    });
    // Reorder so Front Blue is index 0 (topmost) and Back Red is index 1 (behind)
    env.engine.reorderNode(front.id, 0);
    env.selectionEngine.selectMultiple([front.id, back.id]);

    // Duplicate overlapping layers via Ctrl+D -> DEC-010 preserves Front Blue (Copy) ahead of Back Red (Copy)
    env.dispatchKey('d', { ctrlKey: true });
    assert.ok(dirtyEvents >= 1, 'Duplicate must notify history:changed for autosave');
    const dupIds = env.selectionEngine.getSelectedNodeIds();
    assert.equal(dupIds.length, 2);
    assert.equal(env.engine.getNode(dupIds[0]).name, 'Front Blue (Copy)');
    assert.equal(env.engine.getNode(dupIds[1]).name, 'Back Red (Copy)');

    // Copy & Paste via Ctrl+C / Ctrl+V
    env.dispatchKey('c', { ctrlKey: true });
    env.dispatchKey('v', { ctrlKey: true });
    assert.ok(dirtyEvents >= 2, 'Paste must notify history:changed for autosave');
    const pasteIds = env.selectionEngine.getSelectedNodeIds();
    assert.equal(pasteIds.length, 2);
    assert.equal(env.engine.getNode(pasteIds[0]).name, 'Front Blue (Copy) (Copy)');

    // Hit-test at (35, 35) hits overlapping layers; DEC-010 must pick frontmost pasted layer index 0!
    const hit = hitTestPage(env.engine, env.page.id, { x: 35, y: 35 });
    assert.equal(hit?.id, pasteIds[0], 'DEC-010 hit test must pick topmost pasted layer first');

    const ctx = createSpyCanvasCtx();
    renderPageTree(ctx, {
      tree: env.engine.getReadonlyNodeTree(env.page.id),
      documentEngine: env.engine,
      camera: { x: 0, y: 0, zoom: 1 },
      viewport: { width: 800, height: 600 },
    });
    assert.equal(ctx.ops[ctx.ops.length - 1], '#0000FF', 'Topmost layer paints last visually');

    const serializedPayload = JSON.parse(env.engine.serializeDocument(env.doc.id));
    const serializedActivePage = serializedPayload.pages.find((p) => p.id === env.page.id);
    assert.equal(serializedActivePage.rootNodeIds.length, 6);

    await withIsolatedServer(async ({ baseUrl }) => {
      const admin = await bootstrapAdminClient(baseUrl);
      const { sqlite } = getDatabase();
      const adminId = sqlite.prepare("SELECT id FROM users WHERE role = 'admin' LIMIT 1").get().id;
      const otherUser = await createManagedUser({
        actorUserId: adminId,
        username: 'stage164_other',
        email: 'stage164@example.com',
        displayName: 'Other User',
        role: 'user',
        temporaryPassword: 'StrongPassword!123',
      });
      sqlite.prepare('UPDATE users SET must_change_password = 0 WHERE id = ?').run(otherUser.user.id);

      const proj = createProject({ userId: adminId, title: 'Clipboard Persist Test', template: 'blank' });
      const getInit = await admin.request(`/api/projects/${proj.slug}`);
      const initJson = await getInit.json();

      const serverEngine = createDocumentEngine();
      const { document: serverDoc } = serverEngine.deserializeDocument(JSON.stringify(initJson.document));
      const serverPageId = serverDoc.activePageId;
      for (const rid of [...serverEngine.getPage(serverPageId).rootNodeIds]) {
        serverEngine.deleteNode(rid);
      }
      const serverSel = createSelectionEngine({ documentEngine: serverEngine, documentId: serverDoc.id });
      const serverHistory = createHistoryManager();
      const sBack = serverEngine.createNode(serverPageId, {
        type: NODE_TYPES.RECTANGLE,
        name: 'Server Back',
        position: { x: 0, y: 0 },
        size: { width: 100, height: 100 },
      });
      const sFront = serverEngine.createNode(serverPageId, {
        type: NODE_TYPES.RECTANGLE,
        name: 'Server Front',
        position: { x: 0, y: 0 },
        size: { width: 100, height: 100 },
      });
      serverEngine.reorderNode(sFront.id, 0);
      serverSel.selectMultiple([sFront.id, sBack.id]);

      const dupRes = duplicateSelection({
        documentEngine: serverEngine,
        selectionEngine: serverSel,
        historyManager: serverHistory,
      });
      assert.equal(dupRes.count, 2);

      const copyRes = copySelectionToClipboard({
        documentEngine: serverEngine,
        selectionEngine: serverSel,
      });
      assert.equal(copyRes.copied, true);

      const pasteRes = pasteFromClipboard({
        documentEngine: serverEngine,
        documentId: serverDoc.id,
        targetPageId: serverPageId,
        clipboardPayload: copyRes.payload,
        selectionEngine: serverSel,
        historyManager: serverHistory,
      });
      assert.equal(pasteRes.pasted, true);
      assert.equal(pasteRes.count, 2);

      const snapshotToSave = JSON.parse(serverEngine.serializeDocument(serverDoc.id));

      // Save full document containing duplicated + pasted layers
      const saveRes = await admin.request(`/api/projects/${proj.slug}/document`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          'X-CSRF-Token': admin.csrfToken,
        },
        body: JSON.stringify({
          expectedRevision: initJson.project.revision,
          snapshot: snapshotToSave,
        }),
      });
      assert.equal(saveRes.status, 200);

      // Reload from DB and verify every duplicated & pasted node persisted intact
      const reloadedRes = await admin.request(`/api/projects/${proj.slug}`);
      assert.equal(reloadedRes.status, 200);
      const reloadedJson = await reloadedRes.json();

      const reloadedEngine = createDocumentEngine();
      const { document: importedDoc } = reloadedEngine.deserializeDocument(JSON.stringify(reloadedJson.document));
      const reloadedPage = reloadedEngine.getPage(importedDoc.activePageId);
      assert.equal(reloadedPage.rootNodeIds.length, 6);
      assert.equal(reloadedEngine.getNode(pasteRes.nodeIds[0]).name, 'Server Front (Copy) (Copy)');
      assert.deepEqual(reloadedEngine.getNode(dupRes.nodeIds[1]).position, { x: 16, y: 16 });
      assert.deepEqual(reloadedEngine.getNode(pasteRes.nodeIds[0]).position, { x: 32, y: 32 });

      // Ownership isolation check: another user cannot read/modify this project
      const otherClient = new TestHttpClient(baseUrl);
      await otherClient.refreshCsrf('/login');
      const loginRes = await otherClient.postForm('/login', {
        identifier: 'stage164_other',
        password: 'StrongPassword!123',
      });
      assert.equal(loginRes.status, 302);
      const forbiddenGet = await otherClient.request(`/api/projects/${proj.slug}`);
      assert.equal(forbiddenGet.status, 404);
    });
  } finally {
    env.cleanup();
  }
});

test('Stage 16.4 (13): Paste Here centers multi-selection on cursor coordinates across zoom/pan, updates on repeated paste, & falls back cleanly outside canvas', async () => {
  const { computeClipboardBounds } = await import('../packages/editor-core/src/index.js');
  const { createCanvasEngine } = await import('../packages/canvas-engine/src/index.js');
  const { initClipboard } = await import('../apps/web/public/js/core/clipboard.js');

  const env = createTestEnvironment({ setupUi: false });
  try {
    const a = env.engine.createNode(env.page.id, {
      id: 'ph-a',
      type: NODE_TYPES.RECTANGLE,
      name: 'Box A',
      position: { x: 100, y: 100 },
      size: { width: 80, height: 40 },
    });
    const b = env.engine.createNode(env.page.id, {
      id: 'ph-b',
      type: NODE_TYPES.RECTANGLE,
      name: 'Box B',
      position: { x: 220, y: 160 },
      size: { width: 40, height: 40 },
    });
    // Combined AABB: [100..260] x [100..200] => width 160, height 100, center (180, 150)
    env.selectionEngine.selectMultiple([a.id, b.id]);

    const copyRes = copySelectionToClipboard({
      documentEngine: env.engine,
      selectionEngine: env.selectionEngine,
    });
    assert.equal(copyRes.copied, true);

    const bounds = computeClipboardBounds(copyRes.payload.items);
    assert.deepEqual(bounds, { x: 100, y: 100, width: 160, height: 100, centerX: 180, centerY: 150 });

    // Simulate zoomed & panned CanvasEngine coordinate conversion
    const mockCtx = createSpyCanvasCtx();
    const ce = createCanvasEngine({
      ctx: mockCtx,
      canvas: { width: 800, height: 600, style: {} },
      documentEngine: env.engine,
      documentId: env.doc.id,
      camera: { x: -120, y: 80, zoom: 2 },
    });
    // Viewport pointer (640, 340) at zoom=2, cam=(-120, 80) -> doc (-120 + 320 = 200, 80 + 170 = 250)
    const zoomedCursorDoc = ce.viewportToDocument({ x: 640, y: 340 });
    assert.deepEqual(zoomedCursorDoc, { x: 200, y: 250 });

    const paste1 = pasteFromClipboard({
      documentEngine: env.engine,
      documentId: env.doc.id,
      targetPageId: env.page.id,
      clipboardPayload: copyRes.payload,
      selectionEngine: env.selectionEngine,
      historyManager: env.historyManager,
      targetPosition: zoomedCursorDoc,
    });
    assert.equal(paste1.pasted, true);
    const p1A = env.engine.getNode(paste1.nodeIds[0]);
    const p1B = env.engine.getNode(paste1.nodeIds[1]);
    // Centered on (200, 250) => delta = (+20, +100); sizes & relative offset untouched!
    assert.deepEqual(p1A.position, { x: 120, y: 200 });
    assert.deepEqual(p1B.position, { x: 240, y: 260 });
    assert.deepEqual(p1A.size, { width: 80, height: 40 });
    assert.deepEqual(p1B.size, { width: 40, height: 40 });
    assert.equal(p1B.position.x - p1A.position.x, 120);
    assert.equal(p1B.position.y - p1A.position.y, 60);

    // Repeated Paste Here at a brand new zoomed/panned cursor uses the latest cursor cleanly without cumulative drift
    ce.camera.setState({ x: 400, y: -200, zoom: 0.5 });
    const nextCursorDoc = ce.viewportToDocument({ x: 300, y: 250 }); // (400+600=1000, -200+500=300)
    assert.deepEqual(nextCursorDoc, { x: 1000, y: 300 });

    const paste2 = pasteFromClipboard({
      documentEngine: env.engine,
      documentId: env.doc.id,
      targetPageId: env.page.id,
      clipboardPayload: copyRes.payload,
      selectionEngine: env.selectionEngine,
      historyManager: env.historyManager,
      targetPosition: nextCursorDoc,
    });
    const p2A = env.engine.getNode(paste2.nodeIds[0]);
    const p2B = env.engine.getNode(paste2.nodeIds[1]);
    // Center at (1000, 300) => delta = (1000-180 = +820, 300-150 = +150)
    assert.deepEqual(p2A.position, { x: 920, y: 250 });
    assert.deepEqual(p2B.position, { x: 1040, y: 310 });

    // Outside-canvas fallback via clipboard controller when viewport center helper exists
    const clipCtrl = initClipboard({
      state: {
        engine: env.engine,
        documentId: env.doc.id,
        selectionEngine: env.selectionEngine,
        historyManager: env.historyManager,
        clipboard: copyRes.payload,
        isReadOnly: false,
        lastCanvasCursorDocPoint: null,
        getViewportCenterDocPoint: () => ({ x: 600, y: 500 }),
      },
      bus: env.bus,
      clipboardOps: { DEFAULT_CLIPBOARD_OFFSET: 16, copySelectionToClipboard, duplicateSelection, pasteFromClipboard },
    });
    const fallbackPaste = clipCtrl.paste();
    assert.equal(fallbackPaste.pasted, true);
    const pfA = env.engine.getNode(fallbackPaste.nodeIds[0]);
    // copyRes.payload.pasteCount was 2 before fallback => center offset +32 => target (632, 532) => delta (452, 382)
    assert.deepEqual(pfA.position, { x: 552, y: 482 });
    clipCtrl.destroy();
    ce.destroy();
  } finally {
    env.cleanup();
  }
});

test('Stage 16.4 (14): Clipboard Priority Resolution (Internal HF > External Image > Text Editor Native) without blocking screenshots', async () => {
  const { resolveClipboardPasteAction, extractClipboardImageFiles, initClipboard } = await import('../apps/web/public/js/core/clipboard.js');

  // Priority 1: Valid internal HF clipboard prioritized while focused inside HF Frame (even if stale image present)
  const p1 = resolveClipboardPasteAction({
    isTyping: false,
    hasValidInternalClipboard: true,
    internalClipboardPrioritized: true,
    clipboardImageFiles: [{ name: 'old-screenshot.png' }],
    hasPlainText: false,
  });
  assert.equal(p1.action, 'internal-paste');

  // Priority 2: User blurred HF Frame to copy screenshot elsewhere -> internalClipboardPrioritized=false -> external image wins!
  const p2 = resolveClipboardPasteAction({
    isTyping: false,
    hasValidInternalClipboard: true,
    internalClipboardPrioritized: false,
    clipboardImageFiles: [{ name: 'new-screenshot.png' }],
    hasPlainText: false,
  });
  assert.equal(p2.action, 'external-image-import');

  // Priority 2b: Empty internal clipboard + external image -> imports image
  const p2b = resolveClipboardPasteAction({
    isTyping: false,
    hasValidInternalClipboard: false,
    internalClipboardPrioritized: false,
    clipboardImageFiles: [{ name: 'clip.webp' }],
    hasPlainText: false,
  });
  assert.equal(p2b.action, 'external-image-import');

  // Priority 1 fallback: User blurred to copy plain text (not image), internal HF clipboard still valid -> pastes HF object
  const p1Fallback = resolveClipboardPasteAction({
    isTyping: false,
    hasValidInternalClipboard: true,
    internalClipboardPrioritized: false,
    clipboardImageFiles: [],
    hasPlainText: true,
  });
  assert.equal(p1Fallback.action, 'internal-paste');

  // Priority 3: Typing in input/textarea/text-editor -> native text paste never hijacked
  const p3 = resolveClipboardPasteAction({
    isTyping: true,
    hasValidInternalClipboard: true,
    internalClipboardPrioritized: true,
    clipboardImageFiles: [{ name: 'clip.png' }],
    hasPlainText: true,
  });
  assert.equal(p3.action, 'native-text');

  // Duplicate items in Chromium clipboardData (items + files mirror) deduplicated safely
  const pngFile = { name: 'screenshot.png', size: 123, type: 'image/png' };
  const extracted = extractClipboardImageFiles({
    items: [{ kind: 'file', type: 'image/png', getAsFile: () => pngFile }],
    files: [pngFile],
  });
  assert.equal(extracted.length, 1);

  // Full native paste event routing inside initClipboard
  const env = createTestEnvironment({ setupUi: false });
  try {
    const importedCalls = [];
    const clipCtrl = initClipboard({
      state: {
        engine: env.engine,
        documentId: env.doc.id,
        selectionEngine: env.selectionEngine,
        historyManager: env.historyManager,
        clipboard: null,
        internalClipboardPriority: false,
        isReadOnly: false,
        lastCanvasCursorDocPoint: { x: 450, y: 320 },
      },
      bus: env.bus,
      clipboardOps: { DEFAULT_CLIPBOARD_OFFSET: 16, copySelectionToClipboard, duplicateSelection, pasteFromClipboard },
      imageImporter: {
        importFiles: async (files, opts) => {
          importedCalls.push({ files, opts });
          return { imported: true };
        },
      },
    });

    let prevented = false;
    clipCtrl.handleNativePaste({
      target: { tagName: 'DIV' },
      clipboardData: {
        items: [{ kind: 'file', type: 'image/png', getAsFile: () => pngFile }],
        files: [pngFile],
        types: ['Files'],
        getData: () => '',
      },
      preventDefault() { prevented = true; },
    });
    assert.equal(prevented, true);
    assert.equal(importedCalls.length, 1);
    assert.deepEqual(importedCalls[0].opts.targetPosition, { x: 450, y: 320 });
    assert.equal(importedCalls[0].opts.source, 'clipboard');

    // Inside TEXTAREA: native paste is NOT prevented and does not import or paste HF layers
    let textPrevented = false;
    clipCtrl.handleNativePaste({
      target: { tagName: 'TEXTAREA' },
      clipboardData: {
        items: [{ kind: 'file', type: 'image/png', getAsFile: () => pngFile }],
        files: [pngFile],
        types: ['Files'],
        getData: () => 'hello',
      },
      preventDefault() { textPrevented = true; },
    });
    assert.equal(textPrevented, false);
    assert.equal(importedCalls.length, 1);

    clipCtrl.destroy();
  } finally {
    env.cleanup();
  }
});

test('Stage 16.4 (15): Context Menu Paste Here freezes right-click zoom/pan target & disables cleanly on empty clipboard', async () => {
  const { createCanvasEngine } = await import('../packages/canvas-engine/src/index.js');
  const env = createTestEnvironment({ setupUi: true });
  try {
    const canvasViewport = env.createEl('div');
    canvasViewport.dataset.component = 'canvas-viewport';
    const canvasSurface = env.createEl('canvas');
    canvasSurface.dataset.canvasSurface = '';
    canvasSurface.getBoundingClientRect = () => ({ left: 100, top: 50, width: 800, height: 600, right: 900, bottom: 650 });
    canvasViewport.appendChild(canvasSurface);
    env.root.appendChild(canvasViewport);

    const mockCtx = createSpyCanvasCtx();
    env.state.canvasEngine = createCanvasEngine({
      ctx: mockCtx,
      canvas: { width: 800, height: 600, style: {} },
      documentEngine: env.engine,
      documentId: env.doc.id,
      camera: { x: 100, y: 50, zoom: 2 },
    });

    const box = env.engine.createNode(env.page.id, {
      id: 'ctx-ph-box',
      type: NODE_TYPES.RECTANGLE,
      name: 'Box',
      position: { x: 20, y: 30 },
      size: { width: 80, height: 40 },
    });

    const pasteBtn = env.contextMenu.querySelector('[data-context-action="paste"]');
    assert.ok(pasteBtn);

    // Empty clipboard disables Paste Here on context menu open
    env.dispatchDocEvent('contextmenu', {
      target: canvasSurface,
      clientX: 300,
      clientY: 250,
    });
    assert.equal(env.contextMenu.hidden, false);
    assert.equal(pasteBtn.disabled, true);
    assert.equal(pasteBtn.getAttribute('aria-disabled'), 'true');
    env.dispatchDocEvent('keydown', { key: 'Escape' });
    assert.equal(env.contextMenu.hidden, true);

    // Copy box, then right-click Canvas at (500, 350) => vp (400, 300) at cam=(100,50), zoom=2 => doc (100+200=300, 50+150=200)
    env.selectionEngine.select(box.id);
    env.clipboardCtrl.copy();

    env.dispatchDocEvent('contextmenu', {
      target: canvasSurface,
      clientX: 500,
      clientY: 350,
    });
    assert.equal(env.contextMenu.hidden, false);
    assert.equal(pasteBtn.disabled, false);

    // Simulate cursor moving elsewhere while navigating to click Paste Here item
    env.state.lastCanvasCursorDocPoint = { x: 9999, y: 9999 };
    env.contextMenu.dispatchEvent({ type: 'click', target: pasteBtn });

    const pastedIds = env.selectionEngine.getSelectedNodeIds();
    assert.equal(pastedIds.length, 1);
    const pastedNode = env.engine.getNode(pastedIds[0]);
    // Centered on frozen right-click target (300, 200) => top-left (300 - 40 = 260, 200 - 20 = 180)
    assert.deepEqual(pastedNode.position, { x: 260, y: 180 });
    env.state.canvasEngine.destroy();
  } finally {
    env.cleanup();
  }
});

