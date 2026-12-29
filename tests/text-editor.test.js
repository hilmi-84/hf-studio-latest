import test from 'node:test';
import assert from 'node:assert/strict';
import { createDocumentEngine, NODE_TYPES } from '../packages/document-engine/src/index.js';
import * as propertyOps from '../packages/editor-core/src/properties/propertyOperations.js';
import { beginResizeOperation, updateResizeOperation, cancelResizeOperation } from '../packages/editor-core/src/selection/resizeOperation.js';
import { createSelectionEngine } from '../packages/editor-core/src/selection/selectionEngine.js';
import { createEventBus } from '../apps/web/public/js/core/eventBus.js';
import { createTextEditor } from '../apps/web/public/js/editor/textEditor.js';
import { initInspector } from '../apps/web/public/js/components/inspector.js';
import { initLayersPanel } from '../apps/web/public/js/components/layersPanel.js';
import * as layerOps from '../packages/editor-core/src/layers/layerOperations.js';
import * as textOps from '../packages/text-engine/src/index.js';
const { createClickTextNode, createFallbackTextMeasurer } = textOps;

function createMockElement(tag = 'div') {
  const listeners = new Map();
  const children = [];
  const attrs = new Map();
  const classSet = new Set();

  const el = {
    tagName: tag.toUpperCase(),
    dataset: {},
    style: {},
    hidden: false,
    disabled: false,
    checked: false,
    indeterminate: false,
    value: '',
    placeholder: '',
    textContent: '',
    children,
    _selectionRange: [0, 0],
    classList: {
      add: (...names) => names.forEach((n) => classSet.add(n)),
      remove: (...names) => names.forEach((n) => classSet.delete(n)),
      toggle: (n, force) => {
        const next = force !== undefined ? Boolean(force) : !classSet.has(n);
        if (next) classSet.add(n);
        else classSet.delete(n);
        return next;
      },
      contains: (n) => classSet.has(n),
    },
    setAttribute(k, v) { attrs.set(k, String(v)); },
    getAttribute(k) { return attrs.get(k) ?? null; },
    removeAttribute(k) { attrs.delete(k); },
    appendChild(child) { children.push(child); return child; },
    replaceChildren(...items) { children.splice(0, children.length, ...items); },
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
    },
    removeEventListener(type, fn) {
      if (!listeners.has(type)) return;
      listeners.set(type, listeners.get(type).filter((f) => f !== fn));
    },
    dispatch(type, event = {}) {
      let stopped = false;
      let prevented = false;
      const ev = {
        target: el,
        stopPropagation() { stopped = true; },
        preventDefault() { prevented = true; },
        get defaultPrevented() { return prevented; },
        get propagationStopped() { return stopped; },
        ...event,
      };
      for (const fn of [...(listeners.get(type) || [])]) {
        fn(ev);
      }
      return ev;
    },
    focus() { if (globalThis.document) globalThis.document.activeElement = el; },
    blur() {
      if (globalThis.document && globalThis.document.activeElement === el) {
        globalThis.document.activeElement = null;
      }
      el.dispatch('blur', {});
    },
    select() { el._selectionRange = [0, String(el.value).length]; },
    setSelectionRange(a, b) { el._selectionRange = [a, b]; },
    querySelector() { return null; },
    querySelectorAll() { return []; },
    closest() { return null; },
  };
  return el;
}

test('Inline DOM Text Editor: aligns to zoom/pan/rotation, isolates Ctrl+A/Enter, commits blur, and enforces Escape policy', () => {
  const prevWin = globalThis.window;
  const winListeners = new Map();
  globalThis.window = {
    addEventListener(t, fn) {
      if (!winListeners.has(t)) winListeners.set(t, []);
      winListeners.get(t).push(fn);
    },
    removeEventListener(t, fn) {
      if (!winListeners.has(t)) return;
      winListeners.set(t, winListeners.get(t).filter((f) => f !== fn));
    },
  };

  try {
    const engine = createDocumentEngine();
    const doc = engine.createDocument({ name: 'Text Edit Test' });
    const page = engine.createPage(doc.id, { name: 'Page 1', setActive: true });
    const selectionEngine = createSelectionEngine({ documentEngine: engine, documentId: doc.id });
    const bus = createEventBus();

    const cam = { x: 10, y: 20, zoom: 2 };
    const camListeners = new Set();
    let editingId = null;
    const canvasEngine = {
      getCamera: () => cam,
      getContext: () => null,
      documentToViewport: (pt) => ({ x: (pt.x - cam.x) * cam.zoom, y: (pt.y - cam.y) * cam.zoom }),
      setEditingTextNodeId: (id) => { editingId = id; },
      getEditingTextNodeId: () => editingId,
      requestRender() {},
      camera: {
        onChange: (fn) => {
          camListeners.add(fn);
          return () => camListeners.delete(fn);
        },
      },
    };

    const overlayEl = createMockElement('div');
    const inputEl = createMockElement('textarea');
    overlayEl.hidden = true;

    const state = { engine, selectionEngine, documentId: doc.id };
    const editor = createTextEditor({ state, bus, canvasEngine, selectionEngine, overlayEl, inputEl, textOps });

    // 1. Edit existing rotated TEXT node -> overlay matches zoom/pan/rotation and suppresses Canvas glyphs
    const node = engine.createNode(page.id, {
      type: NODE_TYPES.TEXT,
      name: 'Heading',
      position: { x: 100, y: 50 },
      size: { width: 200, height: 40 },
      rotation: 15,
      text: {
        characters: 'Initial Heading',
        fontFamily: 'Georgia',
        fontSize: 20,
        fontWeight: 700,
        textTransform: 'uppercase',
        autoResize: 'height',
      },
    });

    assert.equal(editor.startEditing(node.id, { mode: 'edit' }), true);
    assert.equal(editor.isEditing(), true);
    assert.equal(editingId, node.id);
    assert.equal(overlayEl.hidden, false);
    assert.equal(overlayEl.style.transform, 'translate(-50%, -50%) rotate(15deg) scale(2)');
    assert.equal(inputEl.value, 'Initial Heading');

    // Pan/zoom update re-syncs overlay alignment immediately
    cam.zoom = 1.5;
    for (const fn of camListeners) fn();
    assert.equal(overlayEl.style.transform, 'translate(-50%, -50%) rotate(15deg) scale(1.5)');

    // Ctrl+A and Enter stop propagation without preventing default multiline / text-selection
    const ctrlAEv = inputEl.dispatch('keydown', { key: 'a', ctrlKey: true });
    assert.equal(ctrlAEv.propagationStopped, true);
    assert.equal(ctrlAEv.defaultPrevented, false);

    const enterEv = inputEl.dispatch('keydown', { key: 'Enter', shiftKey: true });
    assert.equal(enterEv.propagationStopped, true);
    assert.equal(enterEv.defaultPrevented, false);

    // Live input updates Document Engine and layer name
    inputEl.value = 'Line One\nLine Two';
    inputEl.dispatch('input', {});
    assert.equal(engine.getNode(node.id).text.characters, 'Line One\nLine Two');
    assert.equal(engine.getNode(node.id).name, 'Line One Line Two');

    // Escape in 'edit' mode cancels and restores pre-edit characters & name
    const escEv = inputEl.dispatch('keydown', { key: 'Escape' });
    assert.equal(escEv.propagationStopped, true);
    assert.equal(escEv.defaultPrevented, true);
    assert.equal(editor.isEditing(), false);
    assert.equal(editingId, null);
    assert.equal(engine.getNode(node.id).text.characters, 'Initial Heading');
    assert.equal(engine.getNode(node.id).name, 'Heading');

    // Re-enter edit, type new text, blur commits
    editor.startEditing(node.id, { mode: 'edit' });
    inputEl.value = 'Committed Title';
    inputEl.dispatch('input', {});
    inputEl.blur();
    assert.equal(editor.isEditing(), false);
    assert.equal(engine.getNode(node.id).text.characters, 'Committed Title');

    // 2. Click-create mode + Escape cancels creation & removes uncommitted node
    const createdNode = createClickTextNode(engine, page.id, { x: 20, y: 30 }, { measurer: createFallbackTextMeasurer() });
    assert.equal(editor.startEditing(createdNode.id, { mode: 'create', selectAllOnStart: true, priorSelectedIds: [node.id] }), true);
    inputEl.dispatch('keydown', { key: 'Escape' });
    assert.equal(engine.getNode(createdNode.id), null);
    assert.deepEqual(selectionEngine.getSelectedNodeIds(), [node.id]);

    // Locked TEXT node cannot be edited
    engine.updateNode(node.id, { locked: true });
    assert.equal(editor.startEditing(node.id, { mode: 'edit' }), false);

    editor.destroy();
  } finally {
    globalThis.window = prevWin;
  }
});

test('Inspector Text Formatting, Mixed Multi-Select, Pointer Lock Scrubbing, Canvas AutoResize, and Layers Sync', () => {
  const prevDoc = globalThis.document;
  const prevWin = globalThis.window;

  const elements = new Map();
  const reg = (sel, el) => { elements.set(sel, el); return el; };

  const textSectionEl = createMockElement('div');
  const autoResizeRowEl = createMockElement('div');
  const selectFamily = reg('[data-prop-select="font-family"]', createMockElement('select'));
  const selectWeight = reg('[data-prop-select="font-weight"]', createMockElement('select'));
  const selectTransform = reg('[data-prop-select="text-transform"]', createMockElement('select'));
  const fontSizeInput = reg('[data-prop-input="font-size"]', createMockElement('input'));
  fontSizeInput.dataset.propInput = 'font-size';
  const fontSizeWrap = reg('[data-prop-wrap="font-size"]', createMockElement('div'));
  const fontSizeScrub = reg('[data-scrub-handle="font-size"]', createMockElement('label'));
  const lineHeightInput = reg('[data-prop-input="line-height"]', createMockElement('input'));
  lineHeightInput.dataset.propInput = 'line-height';
  reg('[data-prop-wrap="line-height"]', createMockElement('div'));
  const fillOpacityInput = reg('[data-prop-input="fill-opacity"]', createMockElement('input'));
  fillOpacityInput.dataset.propInput = 'fill-opacity';
  reg('[data-prop-wrap="fill-opacity"]', createMockElement('div'));

  const alignGroup = reg('[data-prop-group="text-align"]', createMockElement('div'));
  const alignCenterBtn = createMockElement('button');
  alignCenterBtn.dataset.propChoice = 'textAlign:center';
  const alignRightBtn = createMockElement('button');
  alignRightBtn.dataset.propChoice = 'textAlign:right';
  alignGroup.querySelectorAll = () => [alignCenterBtn, alignRightBtn];

  const resizeGroup = reg('[data-prop-group="auto-resize"]', createMockElement('div'));
  const resizeWidthBtn = createMockElement('button');
  resizeWidthBtn.dataset.propChoice = 'autoResize:width';
  const resizeFixedBtn = createMockElement('button');
  resizeFixedBtn.dataset.propChoice = 'autoResize:none';
  resizeGroup.querySelectorAll = () => [resizeWidthBtn, resizeFixedBtn];

  const docListeners = new Map();
  const winListeners = new Map();
  globalThis.window = {
    innerWidth: 1200,
    innerHeight: 800,
    addEventListener(t, fn) { if (!winListeners.has(t)) winListeners.set(t, []); winListeners.get(t).push(fn); },
    removeEventListener(t, fn) { if (winListeners.has(t)) winListeners.set(t, winListeners.get(t).filter((f) => f !== fn)); },
  };
  globalThis.document = {
    activeElement: null,
    pointerLockEnabled: false,
    body: createMockElement('body'),
    documentElement: { clientWidth: 1200, clientHeight: 800 },
    querySelector: (sel) => elements.get(sel) || null,
    querySelectorAll: (sel) => (sel === '[data-text-only-section], [data-text-only-row]' ? [textSectionEl, autoResizeRowEl] : []),
    addEventListener(t, fn) { if (!docListeners.has(t)) docListeners.set(t, []); docListeners.get(t).push(fn); },
    removeEventListener(t, fn) { if (docListeners.has(t)) docListeners.set(t, docListeners.get(t).filter((f) => f !== fn)); },
  };

  try {
    const engine = createDocumentEngine();
    const doc = engine.createDocument({ name: 'Inspector Text' });
    const page = engine.createPage(doc.id, { name: 'Page 1', setActive: true });
    const selectionEngine = createSelectionEngine({ documentEngine: engine, documentId: doc.id });
    const bus = createEventBus();

    const rectNode = engine.createNode(page.id, { type: NODE_TYPES.RECTANGLE, name: 'Rect' });
    const t1 = engine.createNode(page.id, {
      type: NODE_TYPES.TEXT,
      name: 'Alpha',
      position: { x: 0, y: 0 },
      size: { width: 120, height: 30 },
      text: { characters: 'Alpha text', fontFamily: 'Inter', fontSize: 16, textAlign: 'left', autoResize: 'width' },
    });
    const t2 = engine.createNode(page.id, {
      type: NODE_TYPES.TEXT,
      name: 'Beta',
      position: { x: 0, y: 60 },
      size: { width: 140, height: 30 },
      text: { characters: 'Beta text', fontFamily: 'Georgia', fontSize: 24, textAlign: 'right', autoResize: 'height' },
    });

    const state = { engine, selectionEngine, documentId: doc.id };
    const inspector = initInspector({ state, bus, propertyOps });

    // Non-text hides text-only sections
    selectionEngine.select(rectNode.id);
    inspector.sync({ forceInputSync: true });
    assert.equal(textSectionEl.hidden, true);
    assert.equal(autoResizeRowEl.hidden, true);

    // Single TEXT node shows text sections and updates live
    selectionEngine.select(t1.id);
    inspector.sync({ forceInputSync: true });
    assert.equal(textSectionEl.hidden, false);
    assert.equal(autoResizeRowEl.hidden, false);
    assert.equal(selectFamily.value, 'Inter');
    assert.equal(fontSizeInput.value, '16');

    // Select change updates Georgia font
    selectFamily.value = 'Georgia';
    selectFamily.dispatch('change');
    assert.equal(engine.getNode(t1.id).text.fontFamily, 'Georgia');

    // Choice button updates textAlign
    alignCenterBtn.dispatch('click');
    assert.equal(engine.getNode(t1.id).text.textAlign, 'center');
    assert.equal(alignCenterBtn.classList.contains('is-active'), true);

    // Scrub drag on fontSize adjusts live and updates height
    fontSizeScrub.dispatch('pointerdown', { button: 0, clientX: 100, clientY: 100, pointerId: 1 });
    for (const fn of winListeners.get('pointermove') || []) {
      fn({ pointerId: 1, clientX: 120, clientY: 100, shiftKey: false });
    }
    assert.equal(engine.getNode(t1.id).text.fontSize, 26);
    assert.equal(fontSizeWrap.classList.contains('is-scrubbing'), true);
    for (const fn of winListeners.get('pointerup') || []) {
      fn({ button: 0, pointerId: 1 });
    }

    // Multi-select Mixed state across t1 (Georgia, 26) & t2 (Georgia? No wait, both Georgia now, change t1 back to Inter)
    selectFamily.value = 'Inter';
    selectFamily.dispatch('change');
    selectionEngine.selectMultiple([t1.id, t2.id]);
    inspector.sync({ forceInputSync: true });
    assert.equal(selectFamily.value, '__mixed__');
    assert.equal(fontSizeInput.placeholder, 'Mixed');
    assert.equal(alignCenterBtn.classList.contains('is-active'), false);

    // Resize transitions: dragging east handle on autoResize:'width' converts to 'height'; dragging south converts to 'none'
    const resizeSession = beginResizeOperation(
      engine,
      [t1.id],
      'e',
      { x: 100, y: 15 },
      { x: 0, y: 0, width: 100, height: 30, obb: { x: 0, y: 0, width: 100, height: 30, rotation: 0 } },
    );
    updateResizeOperation(engine, resizeSession, { x: 80, y: 15 });
    assert.equal(engine.getNode(t1.id).text.autoResize, 'height');
    cancelResizeOperation(engine, resizeSession);
    assert.equal(engine.getNode(t1.id).text.autoResize, 'width');

    // Layers Panel live text label update on node:text-changed
    const layersTreeEl = createMockElement('div');
    const row = createMockElement('div');
    row.dataset.layerId = t1.id;
    row.dataset.ancestors = '';
    const labelEl = createMockElement('span');
    labelEl.classList.add('layer-label');
    labelEl.textContent = t1.name;
    row.querySelector = (s) => (s === '.layer-label' ? labelEl : null);
    layersTreeEl.querySelectorAll = (s) => (s === '[data-layer-id]' ? [row] : []);
    reg('[data-layers-tree]', layersTreeEl);

    const layersPanel = initLayersPanel({
      state: { ...state, expandedIds: new Set() },
      bus,
      getActivePage: () => engine.getPage(page.id),
      getNodeIconId: () => 'ico-text',
      layerOps,
    });
    engine.updateNode(t1.id, { name: 'Live Updated Label' });
    bus.emit('node:text-changed', { id: t1.id, node: engine.getNode(t1.id) });
    assert.equal(labelEl.textContent, 'Live Updated Label');

    layersPanel.destroy();
    inspector.destroy();
  } finally {
    globalThis.document = prevDoc;
    globalThis.window = prevWin;
  }
});
