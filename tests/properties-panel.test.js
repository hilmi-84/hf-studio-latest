import test from 'node:test';
import assert from 'node:assert/strict';
import {
  NODE_TYPES,
  createDocumentEngine,
  createInitialDocument,
} from '../packages/document-engine/src/index.js';
import {
  MIXED_VALUE,
  applyPropertyUpdate,
  beginRotateOperation,
  capturePropertySnapshot,
  clampPropertyValue,
  computeScrubbedValue,
  createSelectionEngine,
  formatPropertyNumber,
  getLineEndpointsInDoc,
  getNodeProperty,
  getPrimaryStroke,
  getSharedPropertyState,
  normalizeHexColor,
  parseFiniteInput,
  restorePropertySnapshot,
  rotatePointAround,
  supportsProperty,
  updateRotateOperation,
} from '../packages/editor-core/src/index.js';
import { hitTestPage } from '../packages/canvas-engine/src/index.js';
import { initInspector } from '../apps/web/public/js/components/inspector.js';
import { createEventBus } from '../apps/web/public/js/core/eventBus.js';

function createFixture() {
  const engine = createDocumentEngine();
  const doc = createInitialDocument(engine);
  const pageId = doc.activePageId;

  const rect = engine.createNode(pageId, {
    type: NODE_TYPES.RECTANGLE,
    name: 'Test Rect',
    position: { x: 100, y: 200 },
    size: { width: 160, height: 80 },
    rotation: 0,
    opacity: 0.75,
    fills: [{ type: 'SOLID', color: '#0D99FF', visible: true, opacity: 1 }],
    strokes: [{ type: 'SOLID', color: '#FFFFFF', width: 2, visible: true, opacity: 1, align: 'CENTER' }],
    metadata: { cornerRadius: 12 },
  });

  const rect2 = engine.createNode(pageId, {
    type: NODE_TYPES.RECTANGLE,
    name: 'Test Rect 2',
    position: { x: 300, y: 200 },
    size: { width: 160, height: 120 },
    rotation: 15,
    opacity: 0.75,
    fills: [{ type: 'SOLID', color: '#FF5500', visible: true, opacity: 1 }],
    strokes: [],
    metadata: { cornerRadius: 4 },
  });

  const ellipse = engine.createNode(pageId, {
    type: NODE_TYPES.ELLIPSE,
    name: 'Test Ellipse',
    position: { x: 50, y: 50 },
    size: { width: 80, height: 80 },
    fills: [{ type: 'SOLID', color: '#38B6FF', visible: true, opacity: 1 }],
  });

  const frame = engine.createNode(pageId, {
    type: NODE_TYPES.FRAME,
    name: 'Test Frame',
    position: { x: 400, y: 100 },
    size: { width: 300, height: 220 },
    fills: [{ type: 'SOLID', color: '#1D2127', visible: true, opacity: 1 }],
    metadata: { clipContent: true, cornerRadius: 8 },
  });

  const frameChild = engine.createNode(pageId, {
    type: NODE_TYPES.RECTANGLE,
    name: 'Frame Child',
    position: { x: 420, y: 130 },
    size: { width: 100, height: 50 },
    parentId: frame.id,
    fills: [{ type: 'SOLID', color: '#0D99FF', visible: true, opacity: 1 }],
  });

  const frameLockedChild = engine.createNode(pageId, {
    type: NODE_TYPES.RECTANGLE,
    name: 'Locked Child',
    position: { x: 430, y: 190 },
    size: { width: 80, height: 40 },
    parentId: frame.id,
    locked: true,
    fills: [{ type: 'SOLID', color: '#22C55E', visible: true, opacity: 1 }],
  });

  const section = engine.createNode(pageId, {
    type: NODE_TYPES.SECTION,
    name: 'Test Section',
    position: { x: 800, y: 100 },
    size: { width: 240, height: 180 },
    metadata: { cornerRadius: 8 },
  });

  const sectionChild = engine.createNode(pageId, {
    type: NODE_TYPES.RECTANGLE,
    name: 'Section Child',
    position: { x: 820, y: 120 },
    size: { width: 60, height: 60 },
    parentId: section.id,
  });

  const group = engine.createNode(pageId, {
    type: NODE_TYPES.GROUP,
    name: 'Test Group',
    position: { x: 500, y: 400 },
    size: { width: 120, height: 80 },
  });

  const groupChild = engine.createNode(pageId, {
    type: NODE_TYPES.RECTANGLE,
    name: 'Group Child',
    position: { x: 510, y: 410 },
    size: { width: 40, height: 40 },
    parentId: group.id,
  });

  const line = engine.createNode(pageId, {
    type: NODE_TYPES.LINE,
    name: 'Diagonal Line',
    position: { x: 100, y: 500 },
    size: { width: 120, height: 60 },
    strokes: [{ type: 'SOLID', color: '#E6E6E6', width: 2, visible: true, opacity: 1, align: 'CENTER' }],
    metadata: {
      variant: 'line',
      points: [{ x: 0, y: 60 }, { x: 120, y: 0 }],
      normalizedPoints: [{ x: 0, y: 1 }, { x: 1, y: 0 }],
    },
  });

  const arrow = engine.createNode(pageId, {
    type: NODE_TYPES.LINE,
    name: 'Connector Arrow',
    position: { x: 260, y: 500 },
    size: { width: 100, height: 50 },
    strokes: [{ type: 'SOLID', color: '#38B6FF', width: 2, visible: true, opacity: 1, align: 'CENTER' }],
    metadata: {
      variant: 'arrow',
      endCap: 'ARROW',
      points: [{ x: 0, y: 0 }, { x: 100, y: 50 }],
      normalizedPoints: [{ x: 0, y: 0 }, { x: 1, y: 1 }],
    },
  });

  const text = engine.createNode(pageId, {
    type: NODE_TYPES.TEXT,
    name: 'Heading',
    position: { x: 100, y: 600 },
    size: { width: 200, height: 32 },
    fills: [{ type: 'SOLID', color: '#FFFFFF', visible: true, opacity: 1 }],
    metadata: { text: 'Hello HF Fig' },
  });

  return {
    engine,
    doc,
    pageId,
    rect,
    rect2,
    ellipse,
    frame,
    frameChild,
    frameLockedChild,
    section,
    sectionChild,
    group,
    groupChild,
    line,
    arrow,
    text,
  };
}

test('Stage 08 parsing, formatting, hex normalization, and bounds validation', () => {
  assert.equal(parseFiniteInput('120'), 120);
  assert.equal(parseFiniteInput('-45.5'), -45.5);
  assert.equal(parseFiniteInput('32.75°'), 32.75);
  assert.equal(parseFiniteInput('85%'), 85);
  assert.equal(parseFiniteInput(''), null);
  assert.equal(parseFiniteInput('-'), null);
  assert.equal(parseFiniteInput('NaN'), null);
  assert.equal(parseFiniteInput('Infinity'), null);
  assert.equal(parseFiniteInput('12px'), null);
  assert.equal(parseFiniteInput(NaN), null);
  assert.equal(parseFiniteInput(Infinity), null);

  assert.equal(formatPropertyNumber(-0), '0');
  assert.equal(formatPropertyNumber(12.3456), '12.35');
  assert.equal(formatPropertyNumber(null), '');

  assert.equal(normalizeHexColor('0df'), '#00DDFF');
  assert.equal(normalizeHexColor('#38b6ff'), '#38B6FF');
  assert.equal(normalizeHexColor('invalid'), null);

  assert.equal(clampPropertyValue('w', -20, { type: 'RECTANGLE', size: { width: 10, height: 10 } }), 4);
  assert.equal(clampPropertyValue('h', 0, { type: 'FRAME', size: { width: 100, height: 100 } }), 4);
  assert.equal(clampPropertyValue('rotation', 370), 10);
  assert.equal(clampPropertyValue('rotation', -190), 170);
  assert.equal(clampPropertyValue('rotation', 180), 180);
  assert.equal(clampPropertyValue('rotation', -180), 180);
  assert.equal(clampPropertyValue('opacity', 150), 100);
  assert.equal(clampPropertyValue('opacity', -10), 0);
  assert.equal(clampPropertyValue('cornerRadius', -5), 0);
  assert.equal(clampPropertyValue('strokeWidth', -2), 0);
});

test('Stage 08 X/Y editing supports positive, negative, decimal values and moves unlocked container descendants', () => {
  const f = createFixture();

  // Single rectangle X/Y with negative and decimal values
  let res = applyPropertyUpdate(f.engine, [f.rect], 'x', -42.5);
  assert.equal(res.applied, true);
  assert.equal(f.engine.getNode(f.rect.id).position.x, -42.5);

  res = applyPropertyUpdate(f.engine, [f.rect], 'y', 18.25);
  assert.equal(res.applied, true);
  assert.equal(f.engine.getNode(f.rect.id).position.y, 18.25);

  // Frame X/Y translates unlocked child once, leaves locked child pinned
  res = applyPropertyUpdate(f.engine, [f.frame], 'x', 450);
  assert.equal(res.applied, true);
  assert.equal(f.engine.getNode(f.frame.id).position.x, 450);
  assert.equal(f.engine.getNode(f.frameChild.id).position.x, 470);
  assert.equal(f.engine.getNode(f.frameLockedChild.id).position.x, 430);

  // Selecting both Frame and its child does NOT double-move the child!
  const beforeChildY = f.engine.getNode(f.frameChild.id).position.y;
  applyPropertyUpdate(f.engine, [f.frame, f.frameChild], 'y', 150);
  assert.equal(f.engine.getNode(f.frame.id).position.y, 150);
  assert.equal(f.engine.getNode(f.frameChild.id).position.y, beforeChildY + 50);

  // Section and Group children follow container X/Y
  applyPropertyUpdate(f.engine, [f.section], 'x', 850);
  assert.equal(f.engine.getNode(f.sectionChild.id).position.x, 870);
  applyPropertyUpdate(f.engine, [f.group], 'y', 425);
  assert.equal(f.engine.getNode(f.groupChild.id).position.y, 435);

  assert.equal(f.engine.validateDocument(f.doc.id).valid, true);
});

test('Stage 08 W/H editing enforces min bounds, decimals, and optional aspect-ratio lock', () => {
  const f = createFixture();

  applyPropertyUpdate(f.engine, [f.rect], 'w', 200.5);
  assert.equal(f.engine.getNode(f.rect.id).size.width, 200.5);

  applyPropertyUpdate(f.engine, [f.rect], 'h', 1.2);
  assert.equal(f.engine.getNode(f.rect.id).size.height, 4);

  // Aspect ratio lock (rect2 starts 160x120 -> 4:3)
  applyPropertyUpdate(f.engine, [f.rect2], 'w', 320, { lockAspectRatio: true });
  assert.equal(f.engine.getNode(f.rect2.id).size.width, 320);
  assert.equal(f.engine.getNode(f.rect2.id).size.height, 240);

  // Invalid numeric text rejected safely
  const prevW = f.engine.getNode(f.rect.id).size.width;
  const bad = applyPropertyUpdate(f.engine, [f.rect], 'w', 'abc');
  assert.equal(bad.applied, false);
  assert.equal(bad.reason, 'invalid-number');
  assert.equal(f.engine.getNode(f.rect.id).size.width, prevW);
});

test('Stage 08 Rotation editing handles positive, negative, decimal, and normalization', () => {
  const f = createFixture();

  applyPropertyUpdate(f.engine, [f.rect], 'rotation', 45.25);
  assert.equal(f.engine.getNode(f.rect.id).rotation, 45.25);

  applyPropertyUpdate(f.engine, [f.rect], 'rotation', -30.5);
  assert.equal(f.engine.getNode(f.rect.id).rotation, -30.5);

  applyPropertyUpdate(f.engine, [f.rect], 'rotation', 400);
  assert.equal(f.engine.getNode(f.rect.id).rotation, 40);

  applyPropertyUpdate(f.engine, [f.rect], 'rotation', -200);
  assert.equal(f.engine.getNode(f.rect.id).rotation, 160);
});

test('Stage 08 Fill, Opacity, Stroke, Corner Radius, and Clip Content updates', () => {
  const f = createFixture();

  // Fill color
  applyPropertyUpdate(f.engine, [f.rect], 'fillColor', '#ff00aa');
  assert.equal(f.engine.getNode(f.rect.id).fills[0].color, '#FF00AA');

  // Opacity 0-100% <-> 0-1
  applyPropertyUpdate(f.engine, [f.rect], 'opacity', 40);
  assert.equal(f.engine.getNode(f.rect.id).opacity, 0.4);
  applyPropertyUpdate(f.engine, [f.rect], 'opacity', 180);
  assert.equal(f.engine.getNode(f.rect.id).opacity, 1);

  // Stroke color, width, visibility toggle
  applyPropertyUpdate(f.engine, [f.rect2], 'strokeColor', '12ab34');
  const createdStroke = f.engine.getNode(f.rect2.id).strokes[0];
  assert.equal(createdStroke.color, '#12AB34');
  assert.equal(createdStroke.width, 1);
  assert.equal(createdStroke.visible, true);

  applyPropertyUpdate(f.engine, [f.rect2], 'strokeWidth', 3.5);
  assert.equal(f.engine.getNode(f.rect2.id).strokes[0].width, 3.5);

  applyPropertyUpdate(f.engine, [f.rect2], 'strokeVisible', false);
  assert.equal(f.engine.getNode(f.rect2.id).strokes[0].visible, false);
  assert.equal(f.engine.getNode(f.rect2.id).strokes[0].color, '#12AB34');

  applyPropertyUpdate(f.engine, [f.rect2], 'strokeVisible', true);
  assert.equal(f.engine.getNode(f.rect2.id).strokes[0].visible, true);

  // Corner radius
  applyPropertyUpdate(f.engine, [f.rect], 'cornerRadius', 24.5);
  assert.equal(f.engine.getNode(f.rect.id).metadata.cornerRadius, 24.5);
  applyPropertyUpdate(f.engine, [f.rect], 'cornerRadius', -10);
  assert.equal(f.engine.getNode(f.rect.id).metadata.cornerRadius, 0);

  // Clip content only on FRAME
  applyPropertyUpdate(f.engine, [f.frame, f.rect], 'clipContent', false);
  assert.equal(f.engine.getNode(f.frame.id).metadata.clipContent, false);
  assert.equal(f.engine.getNode(f.rect.id).metadata.clipContent, undefined);
});

test('Stage 08 compatibility guards & multi-selection Mixed state', () => {
  const f = createFixture();

  // Corner radius only on RECTANGLE, FRAME, SECTION
  assert.equal(supportsProperty(f.rect, 'cornerRadius'), true);
  assert.equal(supportsProperty(f.frame, 'cornerRadius'), true);
  assert.equal(supportsProperty(f.section, 'cornerRadius'), true);
  assert.equal(supportsProperty(f.ellipse, 'cornerRadius'), false);
  assert.equal(supportsProperty(f.line, 'cornerRadius'), false);
  assert.equal(supportsProperty(f.arrow, 'cornerRadius'), false);
  assert.equal(supportsProperty(f.text, 'cornerRadius'), false);
  assert.equal(supportsProperty(f.group, 'cornerRadius'), false);

  // Fill excluded on LINE and GROUP
  assert.equal(supportsProperty(f.line, 'fillColor'), false);
  assert.equal(supportsProperty(f.group, 'fillColor'), false);
  assert.equal(supportsProperty(f.text, 'fillColor'), true);

  // Stroke included on LINE/Arrow, excluded on GROUP/TEXT
  assert.equal(supportsProperty(f.line, 'strokeColor'), true);
  assert.equal(supportsProperty(f.arrow, 'strokeWidth'), true);
  assert.equal(supportsProperty(f.group, 'strokeColor'), false);
  assert.equal(supportsProperty(f.text, 'strokeColor'), false);

  // Shared vs Mixed states
  const sharedW = getSharedPropertyState([f.rect, f.rect2], 'w', f.engine);
  assert.equal(sharedW.mixed, false);
  assert.equal(sharedW.value, 160);

  const mixedH = getSharedPropertyState([f.rect, f.rect2], 'h', f.engine);
  assert.equal(mixedH.mixed, true);
  assert.equal(mixedH.value, MIXED_VALUE);

  const sharedOp = getSharedPropertyState([f.rect, f.rect2], 'opacity', f.engine);
  assert.equal(sharedOp.mixed, false);
  assert.equal(sharedOp.value, 75);

  const mixedFill = getSharedPropertyState([f.rect, f.rect2], 'fillColor', f.engine);
  assert.equal(mixedFill.mixed, true);
  assert.equal(mixedFill.value, MIXED_VALUE);

  // Editing mixed selection updates all compatible unlocked nodes
  const outcome = applyPropertyUpdate(f.engine, [f.rect, f.rect2, f.ellipse], 'cornerRadius', 16);
  assert.deepEqual(outcome.updatedIds.sort(), [f.rect.id, f.rect2.id].sort());
  assert.deepEqual(outcome.skippedIds, [f.ellipse.id]);
  assert.equal(getNodeProperty(f.engine.getNode(f.rect.id), 'cornerRadius'), 16);
  assert.equal(getNodeProperty(f.engine.getNode(f.rect2.id), 'cornerRadius'), 16);

  // Locked child skipped & flagged lockedOnly
  const lockedState = getSharedPropertyState([f.frameLockedChild], 'x', f.engine);
  assert.equal(lockedState.editable, false);
  assert.equal(lockedState.lockedOnly, true);
  const lockedAttempt = applyPropertyUpdate(f.engine, [f.frameLockedChild], 'x', 999);
  assert.equal(lockedAttempt.applied, false);
  assert.equal(f.engine.getNode(f.frameLockedChild.id).position.x, 430);
});

test('Stage 08 Line & Arrow preserve normalizedPoints, points sync, and arrowhead orientation on X/Y/W/H edits', () => {
  const f = createFixture();

  // Move Arrow X/Y -> both endpoints translate by same delta, variant/endCap untouched
  const before = getLineEndpointsInDoc(f.engine.getNode(f.arrow.id));
  applyPropertyUpdate(f.engine, [f.arrow], 'x', 310);
  applyPropertyUpdate(f.engine, [f.arrow], 'y', 520);
  const afterMove = getLineEndpointsInDoc(f.engine.getNode(f.arrow.id));
  assert.equal(afterMove.isArrow, true);
  assert.equal(afterMove.start.x - before.start.x, 50);
  assert.equal(afterMove.start.y - before.start.y, 20);
  assert.equal(afterMove.end.x - before.end.x, 50);
  assert.equal(afterMove.end.y - before.end.y, 20);

  // Resize Arrow W/H -> normalizedPoints preserved, points resynced, arrowhead remains on end
  applyPropertyUpdate(f.engine, [f.arrow], 'w', 200);
  applyPropertyUpdate(f.engine, [f.arrow], 'h', 100);
  const resizedArrow = f.engine.getNode(f.arrow.id);
  assert.deepEqual(resizedArrow.metadata.normalizedPoints, [{ x: 0, y: 0 }, { x: 1, y: 1 }]);
  assert.deepEqual(resizedArrow.metadata.points, [{ x: 0, y: 0 }, { x: 200, y: 100 }]);
  assert.equal(resizedArrow.metadata.endCap, 'ARROW');

  // Straight line allows single-axis 0 (horizontal/vertical) when length >= 1
  applyPropertyUpdate(f.engine, [f.line], 'h', 0);
  const flatLine = f.engine.getNode(f.line.id);
  assert.equal(flatLine.size.height, 0);
  assert.deepEqual(flatLine.metadata.points, [{ x: 0, y: 0 }, { x: 120, y: 0 }]);

  // Trying to collapse both axes below MIN_LINE_LENGTH clamps to 1
  applyPropertyUpdate(f.engine, [f.line], 'w', 0);
  assert.equal(f.engine.getNode(f.line.id).size.width, 1);

  assert.equal(f.engine.validateDocument(f.doc.id).valid, true);
});

test('Stage 08 scrub calculation and snapshot rollback restore exact pre-edit state', () => {
  const f = createFixture();
  assert.equal(computeScrubbedValue({ startValue: 100, deltaPx: 25, prop: 'w' }), 125);
  assert.equal(computeScrubbedValue({ startValue: 100, deltaPx: -25, prop: 'w' }), 75);
  assert.equal(computeScrubbedValue({ startValue: 100, deltaPx: 10, shiftKey: true, shiftMultiplier: 5, prop: 'h' }), 150);
  assert.equal(computeScrubbedValue({ startValue: 10, deltaPx: -50, prop: 'w' }), 4);

  const snap = capturePropertySnapshot(f.engine, [f.frame]);
  applyPropertyUpdate(f.engine, [f.frame], 'x', 600, { snapshot: snap });
  applyPropertyUpdate(f.engine, [f.frame], 'w', 420, { snapshot: snap });
  assert.equal(f.engine.getNode(f.frame.id).position.x, 600);
  assert.equal(f.engine.getNode(f.frameChild.id).position.x, 620);

  restorePropertySnapshot(f.engine, snap);
  assert.equal(f.engine.getNode(f.frame.id).position.x, 400);
  assert.equal(f.engine.getNode(f.frame.id).size.width, 300);
  assert.equal(f.engine.getNode(f.frameChild.id).position.x, 420);
});

test('Stage 08 initInspector controller: live edit, W/H scrub drag, Shift, Escape/cancel/blur rollback, and preview events', () => {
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
      dispatch(type, event = {}, capture = false) {
        const list = [...(map.get(`${type}:${capture ? 'c' : 'b'}`) || [])];
        for (const fn of list) fn(event);
      },
    };
  }

  class MockClassList {
    constructor() { this._set = new Set(); }
    add(...names) { for (const n of names) this._set.add(n); }
    remove(...names) { for (const n of names) this._set.delete(n); }
    toggle(name, force) {
      const next = force === undefined ? !this._set.has(name) : Boolean(force);
      if (next) this._set.add(name);
      else this._set.delete(name);
      return next;
    }
    contains(name) { return this._set.has(name); }
  }

  class MockEl {
    constructor(tag = 'input', dataset = {}) {
      this.tagName = tag.toUpperCase();
      this.dataset = { ...dataset };
      this.value = '';
      this.placeholder = '';
      this.textContent = '';
      this.disabled = false;
      this.checked = false;
      this.indeterminate = false;
      this.style = {};
      this.classList = new MockClassList();
      this.attrs = {};
      this._emitter = makeEmitter();
      this._captured = false;
    }
    addEventListener(t, fn, o) { this._emitter.addEventListener(t, fn, o); }
    removeEventListener(t, fn, o) { this._emitter.removeEventListener(t, fn, o); }
    dispatch(t, e) { this._emitter.dispatch(t, e); }
    setAttribute(k, v) { this.attrs[k] = String(v); }
    getAttribute(k) { return this.attrs[k]; }
    focus() { globalThis.document.activeElement = this; this.dispatch('focus', {}); }
    blur() {
      if (globalThis.document.activeElement === this) globalThis.document.activeElement = null;
      this.dispatch('blur', {});
    }
    setPointerCapture() { this._captured = true; }
    hasPointerCapture() { return this._captured; }
    releasePointerCapture() { this._captured = false; }
    querySelector() { return null; }
    querySelectorAll() { return []; }
  }

  function makeColorControl(key) {
    const ctrl = new MockEl('div', { component: 'color-control', colorKey: key });
    const swatch = new MockEl('div', { propSwatch: key });
    const native = new MockEl('input');
    const hex = new MockEl('input');
    ctrl.querySelector = (sel) => {
      if (sel === '.color-swatch-box') return swatch;
      if (sel === '.color-native-input') return native;
      if (sel === '.color-hex-input') return hex;
      return null;
    };
    return { ctrl, swatch, native, hex };
  }

  const f = createFixture();
  const bySelector = new Map();
  const inputs = {};
  const wraps = {};
  for (const key of ['x', 'y', 'rotation', 'w', 'h', 'corner-radius', 'opacity', 'stroke-width']) {
    const input = new MockEl('input', { propInput: key });
    const wrap = new MockEl('div', { propWrap: key });
    inputs[key] = input;
    wraps[key] = wrap;
    bySelector.set(`[data-prop-input="${key}"]`, input);
    bySelector.set(`[data-prop-wrap="${key}"]`, wrap);
  }

  const scrubHandles = {};
  for (const key of ['x', 'y', 'rotation', 'w', 'h', 'corner-radius', 'opacity', 'stroke-width']) {
    const label = new MockEl('label', { scrubHandle: key, scrubAxis: 'x' });
    scrubHandles[key] = label;
    bySelector.set(`[data-scrub-handle="${key}"]`, label);
  }
  const scrubW = scrubHandles.w;
  const scrubH = scrubHandles.h;

  const clipInput = new MockEl('input', { propInput: 'clip-content' });
  const clipWrap = new MockEl('div', { propWrap: 'clip-content' });
  const strokeVisInput = new MockEl('input', { propInput: 'stroke-visible' });
  const strokeVisWrap = new MockEl('div', { propWrap: 'stroke-visible' });
  const aspectLockBtn = new MockEl('button', { action: 'toggle-aspect-lock' });
  const titleEl = new MockEl('span', { field: 'selected-node-label' });
  bySelector.set('[data-prop-input="clip-content"]', clipInput);
  bySelector.set('[data-prop-wrap="clip-content"]', clipWrap);
  bySelector.set('[data-prop-input="stroke-visible"]', strokeVisInput);
  bySelector.set('[data-prop-wrap="stroke-visible"]', strokeVisWrap);
  bySelector.set('[data-action="toggle-aspect-lock"]', aspectLockBtn);
  bySelector.set('[data-field="selected-node-label"]', titleEl);

  const fillCtrl = makeColorControl('fill');
  const strokeCtrl = makeColorControl('stroke');
  const pageBgCtrl = makeColorControl('page-bg');
  bySelector.set('[data-component="color-control"][data-color-key="fill"]', fillCtrl.ctrl);
  bySelector.set('[data-component="color-control"][data-color-key="stroke"]', strokeCtrl.ctrl);
  bySelector.set('[data-component="color-control"][data-color-key="page-bg"]', pageBgCtrl.ctrl);

  const docEmitter = makeEmitter();
  const winEmitter = makeEmitter();
  const body = new MockEl('body');

  const prevDoc = globalThis.document;
  const prevWin = globalThis.window;

  globalThis.document = {
    activeElement: null,
    body,
    querySelector: (sel) => bySelector.get(sel) || null,
    querySelectorAll: () => [],
    addEventListener: (t, fn, o) => docEmitter.addEventListener(t, fn, o),
    removeEventListener: (t, fn, o) => docEmitter.removeEventListener(t, fn, o),
  };
  globalThis.window = {
    addEventListener: (t, fn, o) => winEmitter.addEventListener(t, fn, o),
    removeEventListener: (t, fn, o) => winEmitter.removeEventListener(t, fn, o),
  };

  try {
    const bus = createEventBus();
    const previewEvents = [];
    let layersRebuildCount = 0;
    bus.on('node:preview-updated', (p) => previewEvents.push(p));
    bus.on('layer:structure-changed', () => { layersRebuildCount += 1; });

    const state = {
      engine: f.engine,
      documentId: f.doc.id,
      activePageId: f.pageId,
      selectedNodeIds: [f.rect.id],
    };

    const propertyOps = {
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
    };

    const controller = initInspector({ state, bus, propertyOps });

    // Initial sync reflects rect values
    assert.equal(inputs.x.value, '100');
    assert.equal(inputs.w.value, '160');
    assert.equal(inputs.h.value, '80');
    assert.equal(inputs.opacity.value, '75');
    assert.equal(clipInput.disabled, true);
    assert.equal(clipWrap.classList.contains('is-incompatible'), true);

    // 1. Live edit X + Escape rollback
    inputs.x.focus();
    inputs.x.value = '250';
    inputs.x.dispatch('input', {});
    assert.equal(f.engine.getNode(f.rect.id).position.x, 250);
    assert.ok(previewEvents.length >= 1);
    inputs.x.dispatch('keydown', { key: 'Escape', preventDefault() {}, stopPropagation() {} });
    assert.equal(f.engine.getNode(f.rect.id).position.x, 100);
    assert.equal(inputs.x.value, '100');

    // 2. W horizontal scrub drag right + commit
    scrubW.dispatch('pointerdown', { button: 0, pointerId: 1, clientX: 500, clientY: 100, preventDefault() {}, stopPropagation() {} });
    assert.equal(controller.isScrubbing(), true);
    assert.equal(body.classList.contains('is-scrubbing-x'), true);
    scrubW.dispatch('pointermove', { pointerId: 1, clientX: 530, clientY: 100, shiftKey: false });
    assert.equal(f.engine.getNode(f.rect.id).size.width, 190);
    scrubW.dispatch('pointerup', { pointerId: 1 });
    assert.equal(controller.isScrubbing(), false);
    assert.equal(body.classList.contains('is-scrubbing-x'), false);
    assert.equal(f.engine.getNode(f.rect.id).size.width, 190);

    // 3. H horizontal scrub drag with Shift + Escape rollback (vertical deltaY ignored!)
    scrubH.dispatch('pointerdown', { button: 0, pointerId: 2, clientX: 500, clientY: 200, preventDefault() {}, stopPropagation() {} });
    assert.equal(body.classList.contains('is-scrubbing-x'), true);
    assert.equal(body.classList.contains('is-scrubbing-y'), false);
    scrubH.dispatch('pointermove', { pointerId: 2, clientX: 500, clientY: 500, shiftKey: true });
    assert.equal(f.engine.getNode(f.rect.id).size.height, 80); // vertical drag has zero effect
    scrubH.dispatch('pointermove', { pointerId: 2, clientX: 510, clientY: 999, shiftKey: true });
    assert.equal(f.engine.getNode(f.rect.id).size.height, 130); // 80 + 10*5
    winEmitter.dispatch('keydown', { key: 'Escape', preventDefault() {}, stopPropagation() {} }, true);
    assert.equal(controller.isScrubbing(), false);
    assert.equal(f.engine.getNode(f.rect.id).size.height, 80);

    // 4. Scrub abort on pointercancel & window blur
    scrubW.dispatch('pointerdown', { button: 0, pointerId: 3, clientX: 100, clientY: 100, preventDefault() {}, stopPropagation() {} });
    scrubW.dispatch('pointermove', { pointerId: 3, clientX: 140, clientY: 100 });
    assert.equal(f.engine.getNode(f.rect.id).size.width, 230);
    scrubW.dispatch('pointercancel', { pointerId: 3 });
    assert.equal(f.engine.getNode(f.rect.id).size.width, 190);

    scrubH.dispatch('pointerdown', { button: 0, pointerId: 4, clientX: 100, clientY: 100, preventDefault() {}, stopPropagation() {} });
    scrubH.dispatch('pointermove', { pointerId: 4, clientX: 120, clientY: 999 });
    assert.equal(f.engine.getNode(f.rect.id).size.height, 100);
    winEmitter.dispatch('blur', {});
    assert.equal(f.engine.getNode(f.rect.id).size.height, 80);

    // 5. Bug A: ALL remaining numeric handles (X, Y, Rotation, Corner Radius, Opacity, Stroke Width) scrub horizontally only
    const allScrubChecks = [
      { key: 'x', read: () => f.engine.getNode(f.rect.id).position.x, deltaX: 25, expected: 125 },
      { key: 'y', read: () => f.engine.getNode(f.rect.id).position.y, deltaX: -15, expected: 185 },
      { key: 'rotation', read: () => f.engine.getNode(f.rect.id).rotation, deltaX: 30, expected: 30 },
      { key: 'corner-radius', read: () => f.engine.getNode(f.rect.id).metadata.cornerRadius, deltaX: 8, expected: 20 },
      { key: 'opacity', read: () => Math.round(f.engine.getNode(f.rect.id).opacity * 100), deltaX: -20, expected: 55 },
      { key: 'stroke-width', read: () => f.engine.getNode(f.rect.id).strokes[0].width, deltaX: 6, expected: 5 }, // 2 + 6*0.5
    ];
    for (let i = 0; i < allScrubChecks.length; i += 1) {
      const check = allScrubChecks[i];
      const before = check.read();
      const handle = scrubHandles[check.key];
      const pid = 10 + i;
      handle.dispatch('pointerdown', { button: 0, pointerId: pid, clientX: 300, clientY: 300, preventDefault() {}, stopPropagation() {} });
      assert.equal(body.classList.contains('is-scrubbing-x'), true);
      assert.equal(body.classList.contains('is-scrubbing-y'), false);
      // Pure vertical motion must NOT change value
      handle.dispatch('pointermove', { pointerId: pid, clientX: 300, clientY: 700, shiftKey: false });
      assert.equal(check.read(), before, `vertical drag must not affect ${check.key}`);
      // Horizontal motion adjusts value accurately
      handle.dispatch('pointermove', { pointerId: pid, clientX: 300 + check.deltaX, clientY: 50, shiftKey: false });
      assert.equal(check.read(), check.expected, `horizontal drag mismatch for ${check.key}`);
      handle.dispatch('pointerup', { pointerId: pid });
      assert.equal(body.classList.contains('is-scrubbing-x'), false);
    }

    // 6. Aspect ratio lock toggle writes shared state.aspectRatioLocked
    assert.equal(state.aspectRatioLocked, false);
    aspectLockBtn.dispatch('click', {});
    assert.equal(state.aspectRatioLocked, true);
    assert.equal(controller.isAspectRatioLocked(), true);
    aspectLockBtn.dispatch('click', {});
    assert.equal(state.aspectRatioLocked, false);

    // 7. Multi-selection shows Mixed placeholder for differing values & initializes mixed scrub cleanly
    state.selectedNodeIds = [f.rect.id, f.rect2.id];
    bus.emit('selection:changed', { selectedIds: state.selectedNodeIds });
    assert.equal(inputs.rotation.placeholder, 'Mixed');
    assert.equal(inputs.rotation.value, '');
    assert.equal(wraps.rotation.classList.contains('is-mixed'), true);
    assert.equal(inputs.opacity.placeholder, 'Mixed'); // rect=55, rect2=75 after horizontal scrub
    assert.equal(inputs.opacity.value, '');
    assert.equal(fillCtrl.hex.placeholder, 'Mixed');

    // Mixed scrub on rotation starts from editableNodes[0] (30), not 0!
    scrubHandles.rotation.dispatch('pointerdown', { button: 0, pointerId: 30, clientX: 200, clientY: 100, preventDefault() {}, stopPropagation() {} });
    scrubHandles.rotation.dispatch('pointermove', { pointerId: 30, clientX: 215, clientY: 999 });
    assert.equal(f.engine.getNode(f.rect.id).rotation, 45);
    assert.equal(f.engine.getNode(f.rect2.id).rotation, 45);
    scrubHandles.rotation.dispatch('pointerup', { pointerId: 30 });

    // 8. Layers Panel structure was NEVER rebuilt during property edits
    assert.equal(layersRebuildCount, 0);

    controller.destroy();
  } finally {
    globalThis.document = prevDoc;
    globalThis.window = prevWin;
  }
});

test('Stage 08 Bug B: Aspect Ratio Lock enforces proportional anchor-pinned Canvas resize across all 8 handles', () => {
  const f = createFixture();
  const sel = createSelectionEngine({ documentEngine: f.engine, documentId: f.doc.id });
  const initialRatio = 160 / 80; // 2:1

  // All 8 handles preserve ratio and keep opposite anchor pinned
  const handleCases = [
    { handle: 'e', start: { x: 260, y: 240 }, end: { x: 340, y: 290 }, expectW: 240, expectH: 120, anchorCheck: (n) => [n.position.x, n.position.y + n.size.height / 2], expectAnchor: [100, 240] },
    { handle: 'w', start: { x: 100, y: 240 }, end: { x: 20, y: 310 }, expectW: 240, expectH: 120, anchorCheck: (n) => [n.position.x + n.size.width, n.position.y + n.size.height / 2], expectAnchor: [260, 240] },
    { handle: 's', start: { x: 180, y: 280 }, end: { x: 240, y: 320 }, expectW: 240, expectH: 120, anchorCheck: (n) => [n.position.x + n.size.width / 2, n.position.y], expectAnchor: [180, 200] },
    { handle: 'n', start: { x: 180, y: 200 }, end: { x: 250, y: 160 }, expectW: 240, expectH: 120, anchorCheck: (n) => [n.position.x + n.size.width / 2, n.position.y + n.size.height], expectAnchor: [180, 280] },
    { handle: 'se', start: { x: 260, y: 280 }, end: { x: 340, y: 290 }, expectW: 240, expectH: 120, anchorCheck: (n) => [n.position.x, n.position.y], expectAnchor: [100, 200] },
    { handle: 'nw', start: { x: 100, y: 200 }, end: { x: 20, y: 195 }, expectW: 240, expectH: 120, anchorCheck: (n) => [n.position.x + n.size.width, n.position.y + n.size.height], expectAnchor: [260, 280] },
    { handle: 'ne', start: { x: 260, y: 200 }, end: { x: 340, y: 190 }, expectW: 240, expectH: 120, anchorCheck: (n) => [n.position.x, n.position.y + n.size.height], expectAnchor: [100, 280] },
    { handle: 'sw', start: { x: 100, y: 280 }, end: { x: 20, y: 285 }, expectW: 240, expectH: 120, anchorCheck: (n) => [n.position.x + n.size.width, n.position.y], expectAnchor: [260, 200] },
  ];

  for (const tc of handleCases) {
    f.engine.updateNode(f.rect.id, { position: { x: 100, y: 200 }, size: { width: 160, height: 80 }, rotation: 0 });
    sel.select(f.rect.id);
    assert.equal(sel.startResize(tc.handle, tc.start, { lockAspectRatio: true }), true);
    sel.updateResize(tc.end, { lockAspectRatio: true });
    sel.endResize(tc.end, { lockAspectRatio: true });
    const updated = f.engine.getNode(f.rect.id);
    assert.equal(updated.size.width, tc.expectW, `${tc.handle} width mismatch`);
    assert.equal(updated.size.height, tc.expectH, `${tc.handle} height mismatch`);
    assert.ok(Math.abs(updated.size.width / updated.size.height - initialRatio) < 0.01, `${tc.handle} ratio drifted`);
    const anchor = tc.anchorCheck(updated);
    assert.ok(Math.abs(anchor[0] - tc.expectAnchor[0]) < 0.05, `${tc.handle} anchor X drifted`);
    assert.ok(Math.abs(anchor[1] - tc.expectAnchor[1]) < 0.05, `${tc.handle} anchor Y drifted`);
  }

  // Rotated node keeps ratio locked & opposite world corner pinned
  f.engine.updateNode(f.rect.id, { position: { x: 100, y: 200 }, size: { width: 160, height: 80 }, rotation: 30 });
  const rotCenter = { x: 180, y: 240 };
  const worldNWBefore = rotatePointAround({ x: 100, y: 200 }, rotCenter, 30);
  const worldSEBefore = rotatePointAround({ x: 260, y: 280 }, rotCenter, 30);
  sel.select(f.rect.id);
  sel.startResize('se', worldSEBefore, { lockAspectRatio: true });
  const dragTarget = rotatePointAround({ x: 340, y: 280 }, rotCenter, 30);
  sel.updateResize(dragTarget, { lockAspectRatio: true });
  sel.endResize(dragTarget, { lockAspectRatio: true });
  const rotAfter = f.engine.getNode(f.rect.id);
  const rotAfterCenter = {
    x: rotAfter.position.x + rotAfter.size.width / 2,
    y: rotAfter.position.y + rotAfter.size.height / 2,
  };
  const worldNWAfter = rotatePointAround(rotAfter.position, rotAfterCenter, 30);
  assert.ok(Math.abs(rotAfter.size.width / rotAfter.size.height - initialRatio) < 0.01);
  assert.ok(Math.abs(worldNWAfter.x - worldNWBefore.x) < 0.1);
  assert.ok(Math.abs(worldNWAfter.y - worldNWBefore.y) < 0.1);

  // Min size preserves ratio (for 2:1, minSize=4 => minW=8, minH=4)
  f.engine.updateNode(f.rect.id, { position: { x: 100, y: 200 }, size: { width: 160, height: 80 }, rotation: 0 });
  sel.select(f.rect.id);
  sel.startResize('e', { x: 260, y: 240 }, { lockAspectRatio: true });
  sel.updateResize({ x: 50, y: 240 }, { lockAspectRatio: true });
  sel.endResize({ x: 50, y: 240 }, { lockAspectRatio: true });
  assert.equal(f.engine.getNode(f.rect.id).size.width, 8);
  assert.equal(f.engine.getNode(f.rect.id).size.height, 4);

  // Multi-selection AABB resize preserves overall ratio when locked
  f.engine.updateNode(f.rect.id, { position: { x: 100, y: 100 }, size: { width: 100, height: 100 }, rotation: 0 });
  f.engine.updateNode(f.rect2.id, { position: { x: 300, y: 100 }, size: { width: 100, height: 100 }, rotation: 0 });
  sel.selectMultiple([f.rect.id, f.rect2.id]); // bounds: x=100, y=100, w=300, h=100 (3:1)
  const boundsBefore = sel.getSelectionBounds();
  sel.startResize('e', { x: 400, y: 150 }, { lockAspectRatio: true });
  sel.updateResize({ x: 550, y: 150 }, { lockAspectRatio: true }); // scale 1.5x -> w=450, h=150
  sel.endResize({ x: 550, y: 150 }, { lockAspectRatio: true });
  const boundsAfter = sel.getSelectionBounds();
  assert.ok(Math.abs(boundsAfter.width / boundsAfter.height - boundsBefore.width / boundsBefore.height) < 0.01);
  assert.equal(f.engine.getNode(f.rect.id).size.width, 150);
  assert.equal(f.engine.getNode(f.rect.id).size.height, 150);

  // Unlocked resize remains completely free
  f.engine.updateNode(f.rect.id, { position: { x: 100, y: 200 }, size: { width: 160, height: 80 }, rotation: 0 });
  sel.select(f.rect.id);
  sel.startResize('e', { x: 260, y: 240 }, { lockAspectRatio: false });
  sel.updateResize({ x: 340, y: 290 }, { lockAspectRatio: false });
  sel.endResize({ x: 340, y: 290 }, { lockAspectRatio: false });
  assert.equal(f.engine.getNode(f.rect.id).size.width, 240);
  assert.equal(f.engine.getNode(f.rect.id).size.height, 80);

  // Line/Arrow endpoint editing remains completely unaffected when aspectRatioLocked=true
  const beforeEnd = getLineEndpointsInDoc(f.engine.getNode(f.arrow.id));
  sel.select(f.arrow.id);
  assert.equal(sel.startEndpointEdit('end', beforeEnd.end), true);
  sel.updateEndpointEdit({ x: beforeEnd.end.x + 40, y: beforeEnd.end.y - 20 });
  sel.endEndpointEdit({ x: beforeEnd.end.x + 40, y: beforeEnd.end.y - 20 });
  const afterEnd = getLineEndpointsInDoc(f.engine.getNode(f.arrow.id));
  assert.equal(afterEnd.isArrow, true);
  assert.equal(afterEnd.end.x, beforeEnd.end.x + 40);
  assert.equal(afterEnd.end.y, beforeEnd.end.y - 20);
});

test('Stage 08 Bug C: Frame rotation from Inspector orbits unlocked descendants rigidly with Canvas parity', () => {
  const f = createFixture();
  // Add a nested GROUP inside frame with a grandchild rectangle
  const nestedGroup = f.engine.createNode(f.pageId, {
    type: NODE_TYPES.GROUP,
    name: 'Nested Group',
    position: { x: 560, y: 200 },
    size: { width: 80, height: 60 },
    parentId: f.frame.id,
  });
  const nestedChild = f.engine.createNode(f.pageId, {
    type: NODE_TYPES.RECTANGLE,
    name: 'Nested Grandchild',
    position: { x: 570, y: 210 },
    size: { width: 40, height: 30 },
    parentId: nestedGroup.id,
  });

  // Compute expected result using Canvas `rotateOperation.js` on a cloned engine!
  const canvasEngine = createDocumentEngine();
  canvasEngine.deserializeDocument(f.engine.serializeDocument(f.doc.id));
  const canvasFrame = canvasEngine.getNode(f.frame.id);
  const pivot = {
    x: canvasFrame.position.x + canvasFrame.size.width / 2,
    y: canvasFrame.position.y + canvasFrame.size.height / 2,
  };
  const rotSession = beginRotateOperation(
    canvasEngine,
    [f.frame.id],
    { x: pivot.x, y: pivot.y - 100 },
    { x: canvasFrame.position.x, y: canvasFrame.position.y, width: canvasFrame.size.width, height: canvasFrame.size.height, centerX: pivot.x, centerY: pivot.y },
  );
  // Rotate clockwise by +45 degrees
  const targetPoint = rotatePointAround({ x: pivot.x, y: pivot.y - 100 }, pivot, 45);
  updateRotateOperation(canvasEngine, rotSession, targetPoint);

  // Rotate using Inspector propertyOperations with snapshot
  const snap = capturePropertySnapshot(f.engine, [f.frame]);
  const res = applyPropertyUpdate(f.engine, [f.frame], 'rotation', 45, { snapshot: snap });
  assert.equal(res.applied, true);
  assert.ok(res.updatedIds.includes(f.frame.id));
  assert.ok(res.updatedIds.includes(f.frameChild.id));
  assert.ok(res.updatedIds.includes(nestedGroup.id));
  assert.ok(res.updatedIds.includes(nestedChild.id));
  assert.equal(res.updatedIds.includes(f.frameLockedChild.id), false);

  // Exact parity with Canvas rotateOperation for frame, child, nested group, and grandchild!
  for (const id of [f.frame.id, f.frameChild.id, nestedGroup.id, nestedChild.id]) {
    const a = f.engine.getNode(id);
    const b = canvasEngine.getNode(id);
    assert.equal(a.rotation, b.rotation, `rotation mismatch for ${id}`);
    assert.ok(Math.abs(a.position.x - b.position.x) < 0.05, `x mismatch for ${id}`);
    assert.ok(Math.abs(a.position.y - b.position.y) < 0.05, `y mismatch for ${id}`);
  }

  // clipContent preserved on frame; locked child untouched
  assert.equal(f.engine.getNode(f.frame.id).metadata.clipContent, true);
  assert.equal(f.engine.getNode(f.frameLockedChild.id).rotation, 0);
  assert.equal(f.engine.getNode(f.frameLockedChild.id).position.x, 430);

  // Hit-testing on a dedicated non-overlapping frame matches the rotated child's new document center
  const hitPage = f.engine.createPage(f.doc.id, 'Rotation HitTest Page');
  const hitFrame = f.engine.createNode(hitPage.id, {
    type: NODE_TYPES.FRAME,
    name: 'Hit Frame',
    position: { x: 400, y: 100 },
    size: { width: 300, height: 220 },
    metadata: { clipContent: true },
  });
  const hitChild = f.engine.createNode(hitPage.id, {
    type: NODE_TYPES.RECTANGLE,
    name: 'Hit Child',
    position: { x: 420, y: 130 },
    size: { width: 100, height: 50 },
    parentId: hitFrame.id,
  });
  applyPropertyUpdate(f.engine, [hitFrame], 'rotation', 45, { snapshot: capturePropertySnapshot(f.engine, [hitFrame]) });
  const rotatedChild = f.engine.getNode(hitChild.id);
  const rotatedChildCenter = {
    x: rotatedChild.position.x + rotatedChild.size.width / 2,
    y: rotatedChild.position.y + rotatedChild.size.height / 2,
  };
  const hit = hitTestPage(f.engine, hitPage.id, rotatedChildCenter);
  assert.equal(hit?.id, hitChild.id);

  // Repeated snapshot scrub updates (45 -> 90 -> -30 -> 0) return to exact original coordinates with zero drift
  applyPropertyUpdate(f.engine, [f.frame], 'rotation', 90, { snapshot: snap });
  applyPropertyUpdate(f.engine, [f.frame], 'rotation', -30, { snapshot: snap });
  applyPropertyUpdate(f.engine, [f.frame], 'rotation', 0, { snapshot: snap });
  assert.equal(f.engine.getNode(f.frame.id).rotation, 0);
  assert.equal(f.engine.getNode(f.frameChild.id).rotation, 0);
  assert.equal(f.engine.getNode(f.frameChild.id).position.x, 420);
  assert.equal(f.engine.getNode(f.frameChild.id).position.y, 130);
  assert.equal(f.engine.getNode(nestedChild.id).rotation, 0);
  assert.equal(f.engine.getNode(nestedChild.id).position.x, 570);
  assert.equal(f.engine.getNode(nestedChild.id).position.y, 210);

  // Selecting [child, frame] in reverse order does NOT double-rotate the child!
  const beforePos = { ...f.engine.getNode(f.frameChild.id).position };
  const bothSnap = capturePropertySnapshot(f.engine, [f.frameChild, f.frame]);
  applyPropertyUpdate(f.engine, [f.frameChild, f.frame], 'rotation', 90, { snapshot: bothSnap });
  assert.equal(f.engine.getNode(f.frame.id).rotation, 90);
  assert.equal(f.engine.getNode(f.frameChild.id).rotation, 90);
  const childCenterBefore = { x: beforePos.x + 50, y: beforePos.y + 25 };
  const expectedChildCenter = rotatePointAround(childCenterBefore, pivot, 90);
  assert.ok(Math.abs(f.engine.getNode(f.frameChild.id).position.x + 50 - expectedChildCenter.x) < 0.05);
  assert.ok(Math.abs(f.engine.getNode(f.frameChild.id).position.y + 25 - expectedChildCenter.y) < 0.05);

  // Rollback via snapshot restores entire hierarchy
  restorePropertySnapshot(f.engine, bothSnap);
  assert.equal(f.engine.getNode(f.frame.id).rotation, 0);
  assert.equal(f.engine.getNode(f.frameChild.id).rotation, 0);
  assert.equal(f.engine.getNode(f.frameChild.id).position.x, 420);
  assert.equal(f.engine.getNode(f.frameChild.id).position.y, 130);
});

test('Stage 08.1 Continuous Numeric Scrubbing: Pointer Lock movementX, unbounded drag, Escape/lifecycle cleanup, and fallback', async () => {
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
      dispatch(type, event = {}, capture = false) {
        const list = [...(map.get(`${type}:${capture ? 'c' : 'b'}`) || [])];
        for (const fn of list) fn(event);
      },
    };
  }

  class MockClassList {
    constructor() { this._set = new Set(); }
    add(...names) { for (const n of names) this._set.add(n); }
    remove(...names) { for (const n of names) this._set.delete(n); }
    toggle(name, force) {
      const next = force === undefined ? !this._set.has(name) : Boolean(force);
      if (next) this._set.add(name);
      else this._set.delete(name);
      return next;
    }
    contains(name) { return this._set.has(name); }
  }

  const docEmitter = makeEmitter();
  const winEmitter = makeEmitter();
  let lockMode = 'sync'; // 'sync' | 'async-grant' | 'async-reject' | 'emit-error' | 'throw'
  let exitPointerLockCalls = 0;

  const mockDoc = {
    activeElement: null,
    hidden: false,
    pointerLockEnabled: true,
    pointerLockElement: null,
    body: null,
    querySelector: null,
    querySelectorAll: () => [],
    addEventListener: (t, fn, o) => docEmitter.addEventListener(t, fn, o),
    removeEventListener: (t, fn, o) => docEmitter.removeEventListener(t, fn, o),
    exitPointerLock() {
      exitPointerLockCalls += 1;
      if (this.pointerLockElement) {
        this.pointerLockElement = null;
        docEmitter.dispatch('pointerlockchange', {});
      }
    },
  };

  class LockableMockEl {
    constructor(tag = 'input', dataset = {}) {
      this.tagName = tag.toUpperCase();
      this.dataset = { ...dataset };
      this.value = '';
      this.placeholder = '';
      this.textContent = '';
      this.disabled = false;
      this.checked = false;
      this.indeterminate = false;
      this.style = {
        setProperty: (k, v) => { this.style[k] = String(v); },
      };
      this.hidden = false;
      this.classList = new MockClassList();
      this.attrs = {};
      this._emitter = makeEmitter();
      this._captured = false;
    }
    addEventListener(t, fn, o) { this._emitter.addEventListener(t, fn, o); }
    removeEventListener(t, fn, o) { this._emitter.removeEventListener(t, fn, o); }
    dispatch(t, e) { this._emitter.dispatch(t, e); }
    setAttribute(k, v) { this.attrs[k] = String(v); }
    getAttribute(k) { return this.attrs[k]; }
    focus() { mockDoc.activeElement = this; this.dispatch('focus', {}); }
    blur() {
      if (mockDoc.activeElement === this) mockDoc.activeElement = null;
      this.dispatch('blur', {});
    }
    setPointerCapture() { this._captured = true; }
    hasPointerCapture() { return this._captured; }
    releasePointerCapture() { this._captured = false; }
    requestPointerLock() {
      if (lockMode === 'throw') {
        throw new Error('Pointer Lock blocked');
      }
      if (lockMode === 'emit-error') {
        queueMicrotask(() => docEmitter.dispatch('pointerlockerror', {}));
        return undefined;
      }
      if (lockMode === 'async-reject') {
        return Promise.reject(new Error('Sandbox blocked pointer lock'));
      }
      if (lockMode === 'async-grant') {
        return Promise.resolve().then(() => {
          mockDoc.pointerLockElement = this;
          docEmitter.dispatch('pointerlockchange', {});
        });
      }
      mockDoc.pointerLockElement = this;
      docEmitter.dispatch('pointerlockchange', {});
      return Promise.resolve();
    }
    querySelector() { return null; }
    querySelectorAll() { return []; }
  }

  function makeColorControl(key) {
    const ctrl = new LockableMockEl('div', { component: 'color-control', colorKey: key });
    const swatch = new LockableMockEl('div', { propSwatch: key });
    const native = new LockableMockEl('input');
    const hex = new LockableMockEl('input');
    ctrl.querySelector = (sel) => {
      if (sel === '.color-swatch-box') return swatch;
      if (sel === '.color-native-input') return native;
      if (sel === '.color-hex-input') return hex;
      return null;
    };
    return { ctrl, swatch, native, hex };
  }

  const f = createFixture();
  const bySelector = new Map();
  const inputs = {};
  const wraps = {};
  const scrubHandles = {};

  for (const key of ['x', 'y', 'rotation', 'w', 'h', 'corner-radius', 'opacity', 'stroke-width']) {
    const input = new LockableMockEl('input', { propInput: key });
    const wrap = new LockableMockEl('div', { propWrap: key });
    const handle = new LockableMockEl('label', { scrubHandle: key, scrubAxis: 'x' });
    inputs[key] = input;
    wraps[key] = wrap;
    scrubHandles[key] = handle;
    bySelector.set(`[data-prop-input="${key}"]`, input);
    bySelector.set(`[data-prop-wrap="${key}"]`, wrap);
    bySelector.set(`[data-scrub-handle="${key}"]`, handle);
  }

  const clipInput = new LockableMockEl('input', { propInput: 'clip-content' });
  const clipWrap = new LockableMockEl('div', { propWrap: 'clip-content' });
  const strokeVisInput = new LockableMockEl('input', { propInput: 'stroke-visible' });
  const strokeVisWrap = new LockableMockEl('div', { propWrap: 'stroke-visible' });
  const aspectLockBtn = new LockableMockEl('button', { action: 'toggle-aspect-lock' });
  const titleEl = new LockableMockEl('span', { field: 'selected-node-label' });
  bySelector.set('[data-prop-input="clip-content"]', clipInput);
  bySelector.set('[data-prop-wrap="clip-content"]', clipWrap);
  bySelector.set('[data-prop-input="stroke-visible"]', strokeVisInput);
  bySelector.set('[data-prop-wrap="stroke-visible"]', strokeVisWrap);
  bySelector.set('[data-action="toggle-aspect-lock"]', aspectLockBtn);
  bySelector.set('[data-field="selected-node-label"]', titleEl);

  const fillCtrl = makeColorControl('fill');
  const strokeCtrl = makeColorControl('stroke');
  const pageBgCtrl = makeColorControl('page-bg');
  bySelector.set('[data-component="color-control"][data-color-key="fill"]', fillCtrl.ctrl);
  bySelector.set('[data-component="color-control"][data-color-key="stroke"]', strokeCtrl.ctrl);
  bySelector.set('[data-component="color-control"][data-color-key="page-bg"]', pageBgCtrl.ctrl);

  const scrubCursorEl = new LockableMockEl('div', { scrubCursor: '' });
  scrubCursorEl.hidden = true;
  bySelector.set('[data-scrub-cursor]', scrubCursorEl);

  const body = new LockableMockEl('body');
  mockDoc.body = body;
  mockDoc.documentElement = { clientWidth: 1200, clientHeight: 800 };
  mockDoc.querySelector = (sel) => bySelector.get(sel) || null;

  const prevDoc = globalThis.document;
  const prevWin = globalThis.window;
  globalThis.document = mockDoc;
  globalThis.window = {
    innerWidth: 1200,
    innerHeight: 800,
    addEventListener: (t, fn, o) => winEmitter.addEventListener(t, fn, o),
    removeEventListener: (t, fn, o) => winEmitter.removeEventListener(t, fn, o),
  };

  try {
    const bus = createEventBus();
    const state = {
      engine: f.engine,
      documentId: f.doc.id,
      activePageId: f.pageId,
      selectedNodeIds: [f.rect.id],
    };
    const propertyOps = {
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
    };

    const controller = initInspector({ state, bus, propertyOps });

    // 1. Unbounded multi-interval drag right (+5000px) & left (-6000px) while clientX stays frozen at screen edge!
    lockMode = 'sync';
    assert.equal(scrubCursorEl.hidden, true);
    scrubHandles.x.dispatch('pointerdown', { button: 0, pointerId: 1, clientX: 1190, clientY: 300, preventDefault() {}, stopPropagation() {} });
    assert.equal(controller.isScrubbing(), true);
    assert.equal(controller.getScrubMode(), 'locked');
    assert.equal(mockDoc.pointerLockElement, scrubHandles.x);
    assert.equal(body.classList.contains('is-scrubbing-virtual'), true);
    assert.equal(body.classList.contains('is-scrubbing-x'), false);
    assert.equal(scrubCursorEl.hidden, false);
    assert.equal(scrubCursorEl.classList.contains('is-visible'), true);

    // Pure vertical movementY & frozen/jumping clientX under Pointer Lock must be ignored
    docEmitter.dispatch('mousemove', { movementX: 0, movementY: 950, clientX: 0, shiftKey: false });
    assert.equal(f.engine.getNode(f.rect.id).position.x, 100);
    // Pointermove events with bogus clientX while locked must NOT corrupt or double-count movementX
    scrubHandles.x.dispatch('pointermove', { pointerId: 1, clientX: 100, movementX: 999 });
    assert.equal(f.engine.getNode(f.rect.id).position.x, 100);

    // 20 consecutive +250px right movements (clientX frozen at 1919 -> total +5000px far past 1920px viewport)
    for (let i = 0; i < 20; i += 1) {
      docEmitter.dispatch('mousemove', { movementX: 250, movementY: 12, clientX: 1919, shiftKey: false });
    }
    assert.equal(f.engine.getNode(f.rect.id).position.x, 5100);

    // 24 consecutive -250px left movements (clientX frozen at 0 -> total -6000px -> 5100 - 6000 = -900)
    for (let i = 0; i < 24; i += 1) {
      docEmitter.dispatch('mousemove', { movementX: -250, movementY: -15, clientX: 0, shiftKey: false });
    }
    assert.equal(f.engine.getNode(f.rect.id).position.x, -900);

    docEmitter.dispatch('mouseup', { button: 0 });
    assert.equal(controller.isScrubbing(), false);
    assert.equal(controller.getScrubMode(), null);
    assert.equal(mockDoc.pointerLockElement, null);
    assert.equal(body.classList.contains('is-scrubbing-x'), false);
    assert.equal(body.classList.contains('is-scrubbing-virtual'), false);
    assert.equal(scrubCursorEl.hidden, true);
    assert.equal(scrubCursorEl.classList.contains('is-visible'), false);
    assert.equal(f.engine.getNode(f.rect.id).position.x, -900);

    // 2. Shift 5x multiplier under Pointer Lock across all 8 numeric properties
    f.engine.updateNode(f.rect.id, { position: { x: 100, y: 200 }, size: { width: 160, height: 80 }, rotation: 0, opacity: 0.75 });
    bus.emit('selection:select', { ids: [f.rect.id] });
    const allProps = [
      { key: 'x', moveX: 40, shift: true, read: () => f.engine.getNode(f.rect.id).position.x, expected: 300 }, // 100 + 40*5
      { key: 'y', moveX: -20, shift: true, read: () => f.engine.getNode(f.rect.id).position.y, expected: 100 }, // 200 - 20*5
      { key: 'rotation', moveX: 9, shift: true, read: () => f.engine.getNode(f.rect.id).rotation, expected: 45 }, // 0 + 9*5
      { key: 'w', moveX: 10, shift: true, read: () => f.engine.getNode(f.rect.id).size.width, expected: 210 }, // 160 + 50
      { key: 'h', moveX: 4, shift: true, read: () => f.engine.getNode(f.rect.id).size.height, expected: 100 }, // 80 + 20
      { key: 'corner-radius', moveX: 12, shift: false, read: () => f.engine.getNode(f.rect.id).metadata.cornerRadius, expected: 24 }, // 12 + 12
      { key: 'opacity', moveX: 15, shift: false, read: () => Math.round(f.engine.getNode(f.rect.id).opacity * 100), expected: 90 }, // 75 + 15
      { key: 'stroke-width', moveX: 8, shift: false, read: () => f.engine.getNode(f.rect.id).strokes[0].width, expected: 6 }, // 2 + 8*0.5
    ];
    for (let i = 0; i < allProps.length; i += 1) {
      const tc = allProps[i];
      const handle = scrubHandles[tc.key];
      handle.dispatch('pointerdown', { button: 0, pointerId: 100 + i, clientX: 500, clientY: 200, preventDefault() {}, stopPropagation() {} });
      assert.equal(mockDoc.pointerLockElement, handle);
      docEmitter.dispatch('mousemove', { movementX: tc.moveX, movementY: 50, shiftKey: tc.shift });
      assert.equal(tc.read(), tc.expected, `continuous movementX failed for ${tc.key}`);
      winEmitter.dispatch('pointerup', { button: 0, pointerId: 100 + i });
      assert.equal(controller.isScrubbing(), false);
      assert.equal(mockDoc.pointerLockElement, null);
    }

    // 3. Browser-swallowed Escape rollback via external pointerlockchange (without keydown Escape!)
    const beforeRollbackW = f.engine.getNode(f.rect.id).size.width;
    scrubHandles.w.dispatch('pointerdown', { button: 0, pointerId: 201, clientX: 400, clientY: 100, preventDefault() {}, stopPropagation() {} });
    docEmitter.dispatch('mousemove', { movementX: 600, movementY: 0, shiftKey: false });
    assert.equal(f.engine.getNode(f.rect.id).size.width, beforeRollbackW + 600);
    // Browser intercepts Escape -> sets pointerLockElement = null & dispatches pointerlockchange
    mockDoc.pointerLockElement = null;
    docEmitter.dispatch('pointerlockchange', {});
    assert.equal(controller.isScrubbing(), false);
    assert.equal(f.engine.getNode(f.rect.id).size.width, beforeRollbackW);
    assert.equal(body.classList.contains('is-scrubbing-x'), false);

    // 4. keydown Escape rollback while locked releases Pointer Lock & rolls back
    scrubHandles.x.dispatch('pointerdown', { button: 0, pointerId: 202, clientX: 400, clientY: 100, preventDefault() {}, stopPropagation() {} });
    docEmitter.dispatch('mousemove', { movementX: 350, movementY: 0, shiftKey: false });
    assert.equal(f.engine.getNode(f.rect.id).position.x, 650);
    winEmitter.dispatch('keydown', { key: 'Escape', preventDefault() {}, stopPropagation() {} }, true);
    assert.equal(controller.isScrubbing(), false);
    assert.equal(mockDoc.pointerLockElement, null);
    assert.equal(f.engine.getNode(f.rect.id).position.x, 300);

    // 5. Fallback behavior on Promise rejection AND pointerlockerror event
    lockMode = 'async-reject';
    scrubHandles.x.dispatch('pointerdown', { button: 0, pointerId: 203, clientX: 400, clientY: 100, preventDefault() {}, stopPropagation() {} });
    await Promise.resolve();
    assert.equal(controller.getScrubMode(), 'fallback');
    assert.equal(scrubHandles.x.hasPointerCapture(203), true);
    assert.equal(mockDoc.pointerLockElement, null);
    scrubHandles.x.dispatch('pointermove', { pointerId: 203, clientX: 445, clientY: 999, shiftKey: false });
    assert.equal(f.engine.getNode(f.rect.id).position.x, 345);
    scrubHandles.x.dispatch('pointerup', { pointerId: 203 });
    assert.equal(scrubHandles.x.hasPointerCapture(203), false);
    assert.equal(controller.isScrubbing(), false);

    lockMode = 'emit-error';
    scrubHandles.y.dispatch('pointerdown', { button: 0, pointerId: 204, clientX: 400, clientY: 100, preventDefault() {}, stopPropagation() {} });
    await Promise.resolve();
    assert.equal(controller.getScrubMode(), 'fallback');
    assert.equal(scrubHandles.y.hasPointerCapture(204), true);
    scrubHandles.y.dispatch('pointermove', { pointerId: 204, clientX: 425, clientY: 200, shiftKey: false });
    assert.equal(f.engine.getNode(f.rect.id).position.y, 125);
    scrubHandles.y.dispatch('pointerup', { pointerId: 204 });

    // 6. Fast-click: user releases pointer BEFORE async requestPointerLock resolves -> immediately releases orphaned lock!
    lockMode = 'async-grant';
    scrubHandles.x.dispatch('pointerdown', { button: 0, pointerId: 205, clientX: 400, clientY: 100, preventDefault() {}, stopPropagation() {} });
    assert.equal(controller.getScrubMode(), 'pending');
    scrubHandles.x.dispatch('pointerup', { pointerId: 205 });
    assert.equal(controller.isScrubbing(), false);
    await Promise.resolve();
    await Promise.resolve();
    assert.equal(mockDoc.pointerLockElement, null, 'fast-click orphaned pointer lock must be released');

    // 7. Lifecycle cleanup on visibilitychange (hidden), workspace:layout-changed, page:changed, and destroy()
    lockMode = 'sync';
    scrubHandles.x.dispatch('pointerdown', { button: 0, pointerId: 206, clientX: 400, clientY: 100, preventDefault() {}, stopPropagation() {} });
    docEmitter.dispatch('mousemove', { movementX: 120, movementY: 0 });
    assert.equal(f.engine.getNode(f.rect.id).position.x, 465);
    mockDoc.hidden = true;
    docEmitter.dispatch('visibilitychange', {});
    mockDoc.hidden = false;
    assert.equal(controller.isScrubbing(), false);
    assert.equal(mockDoc.pointerLockElement, null);
    assert.equal(f.engine.getNode(f.rect.id).position.x, 345);

    scrubHandles.x.dispatch('pointerdown', { button: 0, pointerId: 207, clientX: 400, clientY: 100, preventDefault() {}, stopPropagation() {} });
    docEmitter.dispatch('mousemove', { movementX: 100, movementY: 0 });
    bus.emit('workspace:layout-changed', {});
    assert.equal(controller.isScrubbing(), false);
    assert.equal(mockDoc.pointerLockElement, null);
    assert.equal(f.engine.getNode(f.rect.id).position.x, 345);

    scrubHandles.x.dispatch('pointerdown', { button: 0, pointerId: 208, clientX: 400, clientY: 100, preventDefault() {}, stopPropagation() {} });
    docEmitter.dispatch('mousemove', { movementX: 100, movementY: 0 });
    controller.destroy();
    assert.equal(controller.isScrubbing(), false);
    assert.equal(mockDoc.pointerLockElement, null);
    assert.equal(scrubCursorEl.hidden, true);
    assert.equal(body.classList.contains('is-scrubbing-virtual'), false);
    assert.equal(f.engine.getNode(f.rect.id).position.x, 345);
    assert.ok(exitPointerLockCalls >= 4);

    // 8. Stage 08.2: Visible Virtual Cursor Edge Wrapping (right -> left, left -> right, multi-wrap, zero value jump, all 8 props)
    f.engine.updateNode(f.rect.id, { position: { x: 100, y: 200 }, size: { width: 160, height: 80 }, rotation: 0, opacity: 0.75 });
    bus.emit('selection:select', { ids: [f.rect.id] });
    const controller2 = initInspector({ state, bus, propertyOps });

    // Before scrubbing: virtual cursor hidden, no active body lock classes
    assert.equal(controller2.getVirtualCursorState().visible, false);
    assert.equal(body.classList.contains('is-scrubbing-virtual'), false);

    // Start near right edge (x = 1185 on 1200px viewport) -> drag right +30 -> wraps to 15 on left edge
    scrubHandles.x.dispatch('pointerdown', { button: 0, pointerId: 300, clientX: 1185, clientY: 250, preventDefault() {}, stopPropagation() {} });
    assert.equal(controller2.getVirtualCursorState().visible, true);
    assert.equal(controller2.getVirtualCursorState().x, 1185);
    assert.equal(scrubCursorEl.style['--hf-fig-scrub-x'], '1185px');

    docEmitter.dispatch('mousemove', { movementX: 30, movementY: 0 });
    assert.equal(controller2.getVirtualCursorState().x, 15);
    assert.equal(scrubCursorEl.style['--hf-fig-scrub-x'], '15px');
    assert.equal(scrubCursorEl.hidden, false, 'cursor must never flicker or hide while wrapping');
    assert.equal(f.engine.getNode(f.rect.id).position.x, 130, 'wrapping visual coordinate must not cause numeric jump');

    // Drag across another full viewport (+1220px) + vertical motion (must not alter numeric value)
    docEmitter.dispatch('mousemove', { movementX: 1220, movementY: 180 });
    assert.equal(controller2.getVirtualCursorState().x, 35);
    assert.equal(controller2.getVirtualCursorState().y, 430);
    assert.equal(f.engine.getNode(f.rect.id).position.x, 1350);

    // Reverse past left edge (-55px from 35 -> wraps to 1180 on right edge)
    docEmitter.dispatch('mousemove', { movementX: -55, movementY: -40 });
    assert.equal(controller2.getVirtualCursorState().x, 1180);
    assert.equal(scrubCursorEl.style['--hf-fig-scrub-x'], '1180px');
    assert.equal(scrubCursorEl.hidden, false);
    assert.equal(f.engine.getNode(f.rect.id).position.x, 1295);

    // Reverse across two full screens (-2400px -> wraps back to 1180, value drops by 2400 smoothly)
    docEmitter.dispatch('mousemove', { movementX: -1200, movementY: 0 });
    docEmitter.dispatch('mousemove', { movementX: -1200, movementY: 0 });
    assert.equal(controller2.getVirtualCursorState().x, 1180);
    assert.equal(f.engine.getNode(f.rect.id).position.x, -1105);

    docEmitter.dispatch('mouseup', { button: 0 });
    assert.equal(controller2.getVirtualCursorState().visible, false);
    assert.equal(scrubCursorEl.hidden, true);
    assert.equal(body.classList.contains('is-scrubbing-virtual'), false);

    // Verify ALL 8 properties wrap right -> left & left -> right identically without double counting or jump
    f.engine.updateNode(f.rect.id, {
      position: { x: 100, y: 200 },
      size: { width: 160, height: 80 },
      rotation: 0,
      opacity: 0.5,
      metadata: { ...f.engine.getNode(f.rect.id).metadata, cornerRadius: 20 },
      strokes: [{ type: 'SOLID', color: '#FFFFFF', width: 2, visible: true, opacity: 1, align: 'CENTER' }],
    });
    bus.emit('selection:select', { ids: [f.rect.id] });
    const wrapAll8 = [
      { key: 'x', read: () => f.engine.getNode(f.rect.id).position.x, stepRight: 25, stepLeft: -35, expectedRight: 125, expectedLeft: 90 },
      { key: 'y', read: () => f.engine.getNode(f.rect.id).position.y, stepRight: 25, stepLeft: -35, expectedRight: 225, expectedLeft: 190 },
      { key: 'rotation', read: () => f.engine.getNode(f.rect.id).rotation, stepRight: 25, stepLeft: -35, expectedRight: 25, expectedLeft: -10 },
      { key: 'w', read: () => f.engine.getNode(f.rect.id).size.width, stepRight: 25, stepLeft: -35, expectedRight: 185, expectedLeft: 150 },
      { key: 'h', read: () => f.engine.getNode(f.rect.id).size.height, stepRight: 25, stepLeft: -35, expectedRight: 105, expectedLeft: 70 },
      { key: 'corner-radius', read: () => f.engine.getNode(f.rect.id).metadata.cornerRadius, stepRight: 20, stepLeft: -25, expectedRight: 40, expectedLeft: 15 },
      { key: 'opacity', read: () => Math.round(f.engine.getNode(f.rect.id).opacity * 100), stepRight: 20, stepLeft: -30, expectedRight: 70, expectedLeft: 40 },
      { key: 'stroke-width', read: () => f.engine.getNode(f.rect.id).strokes[0].width, stepRight: 10, stepLeft: -12, expectedRight: 7, expectedLeft: 1 },
    ];
    for (let i = 0; i < wrapAll8.length; i += 1) {
      const tc = wrapAll8[i];
      const handle = scrubHandles[tc.key];
      handle.dispatch('pointerdown', { button: 0, pointerId: 400 + i, clientX: 1190, clientY: 200, preventDefault() {}, stopPropagation() {} });
      assert.equal(controller2.getVirtualCursorState().visible, true);
      assert.equal(body.classList.contains('is-scrubbing-virtual'), true);
      assert.equal(body.classList.contains('is-scrubbing-x'), false);

      // Wrap right -> left
      docEmitter.dispatch('mousemove', { movementX: tc.stepRight, movementY: 0 });
      const expectedWrapRight = (1190 + tc.stepRight) % 1200;
      assert.equal(controller2.getVirtualCursorState().x, expectedWrapRight);
      assert.equal(tc.read(), tc.expectedRight, `right wrap failed for ${tc.key}`);

      // Wrap left -> right
      docEmitter.dispatch('mousemove', { movementX: tc.stepLeft, movementY: 20 });
      assert.equal(controller2.getVirtualCursorState().x, (expectedWrapRight + tc.stepLeft + 1200) % 1200);
      assert.equal(tc.read(), tc.expectedLeft, `left wrap failed for ${tc.key}`);

      winEmitter.dispatch('pointerup', { button: 0, pointerId: 400 + i });
      assert.equal(controller2.getVirtualCursorState().visible, false);
      assert.equal(body.classList.contains('is-scrubbing-virtual'), false);
    }

    // Fallback mode (when Pointer Lock fails) MUST keep virtual cursor hidden so native + virtual never overlap!
    lockMode = 'async-reject';
    scrubHandles.x.dispatch('pointerdown', { button: 0, pointerId: 500, clientX: 400, clientY: 200, preventDefault() {}, stopPropagation() {} });
    await Promise.resolve();
    assert.equal(controller2.getScrubMode(), 'fallback');
    assert.equal(controller2.getVirtualCursorState().visible, false);
    assert.equal(body.classList.contains('is-scrubbing-x'), true);
    assert.equal(body.classList.contains('is-scrubbing-virtual'), false);
    winEmitter.dispatch('keydown', { key: 'Escape', preventDefault() {}, stopPropagation() {} }, true);
    assert.equal(controller2.isScrubbing(), false);
    assert.equal(body.classList.contains('is-scrubbing-x'), false);

    controller2.destroy();
  } finally {
    globalThis.document = prevDoc;
    globalThis.window = prevWin;
  }
});
