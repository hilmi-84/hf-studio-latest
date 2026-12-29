import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { registerHooks } from 'node:module';

// Resolve browser root-relative imports (/packages/...) directly to workspace files in Node tests.
const REPO_ROOT = path.resolve('.');
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith('/packages/')) {
      const fsPath = path.resolve(REPO_ROOT, specifier.slice(1));
      return {
        url: pathToFileURL(fsPath).href,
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
  PROTOTYPE_ACTIONS,
  PROTOTYPE_DIRECTIONS,
  PROTOTYPE_TRANSITIONS,
  PROTOTYPE_TRIGGERS,
  addInteractionToNode,
  captureDocumentPatchSnapshot,
  captureNodePatchSnapshots,
  cleanupDanglingPrototypeReferences,
  collectPagePrototypeConnections,
  computeConnectionCurve,
  createHistoryManager,
  createPrototypeFlow,
  createSelectionEngine,
  deleteLayersSafely,
  deletePrototypeFlow,
  getDocumentFlows,
  getNodeInteractions,
  normalizeOverlayPosition,
  recordDocumentPatchIfChanged,
  recordNodePatchIfChanged,
  removeNodeInteraction,
  updateNodeInteraction,
  validateInteractionTarget,
} = await import('../packages/editor-core/src/index.js');
const { hitTestPage } = await import('../packages/canvas-engine/src/index.js');
const { createEventBus } = await import('../apps/web/public/js/core/eventBus.js');
const { initKeyboardShortcuts } = await import('../apps/web/public/js/core/keyboard.js');
const { resolvePresentContext } = await import('../apps/web/public/js/core/shareUrls.js');
const { initPrototypePanel } = await import('../apps/web/public/js/components/prototypePanel.js');
const { initPrototypeOverlay } = await import('../apps/web/public/js/editor/prototypeOverlay.js');
const { initPrototypePreview } = await import('../apps/web/public/js/editor/prototypePreview.js');
const {
  TestHttpClient,
  bootstrapAdminClient,
  withIsolatedServer,
} = await import('./helpers/testServer.js');

// ---------------------------------------------------------------------------
// Lightweight Mock DOM Environment for Panel / Overlay / Preview / Player UI
// ---------------------------------------------------------------------------
function makeMockDomEnv() {
  const registryByAttr = new Map();
  const windowListeners = new Map();
  const docListeners = new Map();

  function createSpy2dCtx() {
    const noop = () => {};
    return {
      fillStyle: '#000',
      strokeStyle: '#000',
      lineWidth: 1,
      globalAlpha: 1,
      font: '12px sans-serif',
      textBaseline: 'top',
      textAlign: 'left',
      save: noop,
      restore: noop,
      setTransform: noop,
      translate: noop,
      rotate: noop,
      scale: noop,
      beginPath: noop,
      closePath: noop,
      moveTo: noop,
      lineTo: noop,
      rect: noop,
      roundRect: noop,
      ellipse: noop,
      arc: noop,
      quadraticCurveTo: noop,
      bezierCurveTo: noop,
      clip: noop,
      stroke: noop,
      fill: noop,
      fillRect: noop,
      clearRect: noop,
      fillText: noop,
      measureText: (txt) => ({ width: String(txt || '').length * 7 }),
      setLineDash: noop,
    };
  }

  class MockElement {
    constructor(tag = 'div', ns = null) {
      this.tagName = tag.toUpperCase();
      this.namespaceURI = ns;
      this.id = '';
      this.type = '';
      this.name = '';
      this.disabled = false;
      this.hidden = false;
      this.checked = false;
      this.tabIndex = -1;
      this.maxLength = 0;
      this.placeholder = '';
      this.selected = false;
      this.href = '';
      this.target = '';
      this.rel = '';
      this.width = 0;
      this.height = 0;
      this.clientWidth = 800;
      this.clientHeight = 600;
      this.textContent = '';
      this._className = '';
      this._classSet = new Set();
      this.dataset = {};
      this.style = {};
      this.attributes = new Map();
      this.children = [];
      this.parentNode = null;
      this._listeners = new Map();
      this._capturedPointerId = null;
      this._value = '';
      this._rect = { left: 0, top: 0, width: 1000, height: 700, right: 1000, bottom: 700 };
      const self = this;
      this.classList = {
        add(...names) {
          names.forEach((n) => {
            if (n) self._classSet.add(n);
          });
          self._className = Array.from(self._classSet).join(' ');
        },
        remove(...names) {
          names.forEach((n) => self._classSet.delete(n));
          self._className = Array.from(self._classSet).join(' ');
        },
        contains(name) {
          return self._classSet.has(name);
        },
        toggle(name, force) {
          const next = force === undefined ? !self._classSet.has(name) : Boolean(force);
          if (next) self._classSet.add(name);
          else self._classSet.delete(name);
          self._className = Array.from(self._classSet).join(' ');
          return next;
        },
      };
    }

    get className() {
      return this._className;
    }

    set className(val) {
      const str = String(val || '');
      this._className = str;
      this._classSet = new Set(str.split(/\s+/).filter(Boolean));
    }

    get isConnected() {
      let cur = this;
      while (cur) {
        if (cur === doc.body || cur === doc.documentElement || cur._isRoot) return true;
        cur = cur.parentNode;
      }
      return false;
    }

    get options() {
      return this.children.filter((c) => c.tagName === 'OPTION');
    }

    get value() {
      if (this.tagName === 'SELECT') {
        const sel = this.options.find((o) => o.selected);
        if (sel) return sel.value;
        return this._value || this.options[0]?.value || '';
      }
      return this._value ?? '';
    }

    set value(v) {
      const str = String(v ?? '');
      this._value = str;
      if (this.tagName === 'SELECT') {
        for (const opt of this.options) {
          opt.selected = opt.value === str;
        }
      }
    }

    setAttribute(k, v) {
      const str = String(v);
      this.attributes.set(k, str);
      if (k === 'class') this.className = str;
      if (k === 'id') this.id = str;
      if (k.startsWith('data-')) {
        const camel = k.slice(5).replace(/-([a-z])/g, (_, ch) => ch.toUpperCase());
        this.dataset[camel] = str;
      }
    }

    getAttribute(k) {
      if (k === 'class') return this.className || null;
      if (k === 'id') return this.id || null;
      if (k === 'type') return this.attributes.get('type') ?? (this.type || null);
      if (k.startsWith('data-')) {
        const camel = k.slice(5).replace(/-([a-z])/g, (_, ch) => ch.toUpperCase());
        if (this.dataset[camel] !== undefined) return String(this.dataset[camel]);
      }
      return this.attributes.has(k) ? this.attributes.get(k) : null;
    }

    removeAttribute(k) {
      this.attributes.delete(k);
      if (k.startsWith('data-')) {
        const camel = k.slice(5).replace(/-([a-z])/g, (_, ch) => ch.toUpperCase());
        delete this.dataset[camel];
      }
    }

    appendChild(child) {
      if (!child) return child;
      if (child._isFragment) {
        const items = [...child.children];
        for (const item of items) this.appendChild(item);
        return child;
      }
      if (child.parentNode) {
        child.parentNode.children = child.parentNode.children.filter((c) => c !== child);
      }
      child.parentNode = this;
      this.children.push(child);
      if (this.tagName === 'SELECT' && child.tagName === 'OPTION' && child.selected) {
        this._value = child.value;
      }
      return child;
    }

    append(...items) {
      for (const item of items) this.appendChild(item);
    }

    insertBefore(newNode, refNode) {
      if (!refNode) return this.appendChild(newNode);
      if (newNode.parentNode) {
        newNode.parentNode.children = newNode.parentNode.children.filter((c) => c !== newNode);
      }
      const idx = this.children.indexOf(refNode);
      if (idx === -1) return this.appendChild(newNode);
      newNode.parentNode = this;
      this.children.splice(idx, 0, newNode);
      return newNode;
    }

    removeChild(child) {
      if (!child) return child;
      this.children = this.children.filter((c) => c !== child);
      if (child.parentNode === this) child.parentNode = null;
      return child;
    }

    remove() {
      if (!this.parentNode) return;
      this.parentNode.children = this.parentNode.children.filter((c) => c !== this);
      this.parentNode = null;
    }

    replaceChildren(...items) {
      for (const c of this.children) c.parentNode = null;
      this.children = [];
      for (const item of items) this.appendChild(item);
    }

    contains(other) {
      let cur = other;
      while (cur) {
        if (cur === this) return true;
        cur = cur.parentNode;
      }
      return false;
    }

    addEventListener(type, fn) {
      if (!this._listeners.has(type)) this._listeners.set(type, []);
      this._listeners.get(type).push(fn);
    }

    removeEventListener(type, fn) {
      const list = this._listeners.get(type);
      if (!list) return;
      this._listeners.set(type, list.filter((f) => f !== fn));
    }

    dispatchEvent(event = {}) {
      return this.dispatch(event.type || 'click', event);
    }

    dispatch(type, eventInit = {}) {
      let stopped = false;
      let prevented = false;
      const ev = {
        type,
        target: eventInit.target || this,
        currentTarget: this,
        bubbles: eventInit.bubbles ?? true,
        cancelable: true,
        preventDefault() { prevented = true; },
        stopPropagation() { stopped = true; },
        get defaultPrevented() { return prevented; },
        get propagationStopped() { return stopped; },
        ...eventInit,
      };

      let cur = this;
      while (cur) {
        ev.currentTarget = cur;
        for (const fn of [...(cur._listeners.get(type) || [])]) {
          fn(ev);
        }
        if (stopped || !ev.bubbles) break;
        cur = cur.parentNode;
      }
      return ev;
    }

    click() {
      if (this.disabled) return;
      this.dispatch('click', { target: this });
    }

    focus() {
      doc.activeElement = this;
    }

    blur() {
      if (doc.activeElement === this) doc.activeElement = null;
      this.dispatch('blur', { target: this, bubbles: false });
    }

    select() {}

    getBoundingClientRect() {
      return { ...this._rect };
    }

    setPointerCapture(pointerId) {
      this._capturedPointerId = pointerId;
    }

    hasPointerCapture(pointerId) {
      return this._capturedPointerId === pointerId;
    }

    releasePointerCapture(pointerId) {
      if (this._capturedPointerId === pointerId) {
        this._capturedPointerId = null;
      }
    }

    getContext(kind) {
      if (kind === '2d') return createSpy2dCtx();
      return null;
    }

    animate() {
      return {
        cancel() {},
        set onfinish(fn) { if (typeof fn === 'function') fn(); },
      };
    }

    _matchesSingle(part) {
      const trimmed = part.trim();
      if (!trimmed) return false;
      let rest = trimmed;

      // Optional leading tag
      const tagMatch = rest.match(/^[a-zA-Z0-9_-]+/);
      if (tagMatch) {
        if (this.tagName !== tagMatch[0].toUpperCase()) return false;
        rest = rest.slice(tagMatch[0].length);
      }

      while (rest.length > 0) {
        if (rest.startsWith('#')) {
          const m = rest.match(/^#([a-zA-Z0-9_-]+)/);
          if (!m || this.id !== m[1]) return false;
          rest = rest.slice(m[0].length);
        } else if (rest.startsWith('.')) {
          const m = rest.match(/^\.([a-zA-Z0-9_-]+)/);
          if (!m || !this._classSet.has(m[1])) return false;
          rest = rest.slice(m[0].length);
        } else if (rest.startsWith('[')) {
          const m = rest.match(/^\[([a-zA-Z0-9_-]+)(?:=["']?([^"'\]]*)["']?)?\]/);
          if (!m) return false;
          const attrVal = this.getAttribute(m[1]);
          if (m[2] !== undefined) {
            if (attrVal !== m[2]) return false;
          } else if (attrVal === null) {
            return false;
          }
          rest = rest.slice(m[0].length);
        } else {
          return false;
        }
      }
      return true;
    }

    _matches(selector) {
      return selector.split(',').some((s) => this._matchesSingle(s));
    }

    querySelectorAll(selector) {
      const out = [];
      const walk = (el) => {
        for (const c of el.children) {
          if (c._matches(selector)) out.push(c);
          walk(c);
        }
      };
      walk(this);
      return out;
    }

    querySelector(selector) {
      return this.querySelectorAll(selector)[0] || null;
    }

    closest(selector) {
      let cur = this;
      while (cur) {
        if (cur._matches && cur._matches(selector)) return cur;
        cur = cur.parentNode;
      }
      return null;
    }
  }

  const body = new MockElement('body');
  body._isRoot = true;

  const doc = {
    body,
    documentElement: body,
    activeElement: null,
    createElement: (tag) => new MockElement(tag),
    createElementNS: (ns, tag) => new MockElement(tag, ns),
    createDocumentFragment: () => {
      const frag = new MockElement('#fragment');
      frag._isFragment = true;
      return frag;
    },
    getElementById(id) {
      if (registryByAttr.has(`#${id}`)) return registryByAttr.get(`#${id}`);
      return body.querySelector(`#${id}`);
    },
    querySelector(sel) {
      if (registryByAttr.has(sel)) return registryByAttr.get(sel);
      return body.querySelector(sel);
    },
    querySelectorAll(sel) {
      return body.querySelectorAll(sel);
    },
    contains(el) {
      return body.contains(el);
    },
    addEventListener(type, fn) {
      if (!docListeners.has(type)) docListeners.set(type, []);
      docListeners.get(type).push(fn);
    },
    removeEventListener(type, fn) {
      if (!docListeners.has(type)) return;
      docListeners.set(type, docListeners.get(type).filter((f) => f !== fn));
    },
    dispatchDoc(type, event = {}) {
      const ev = {
        target: body,
        preventDefault() {},
        stopPropagation() {},
        ...event,
      };
      for (const fn of [...(docListeners.get(type) || [])]) fn(ev);
    },
    registerRootElement(selector, tag = 'div') {
      const el = new MockElement(tag);
      body.appendChild(el);
      registryByAttr.set(selector, el);
      return el;
    },
  };

  const win = {
    innerWidth: 1280,
    innerHeight: 800,
    devicePixelRatio: 1,
    location: { pathname: '/share/proto/test', search: '', href: 'http://127.0.0.1/share/proto/test' },
    history: {
      replacedUrls: [],
      replaceState(_s, _t, url) {
        this.replacedUrls.push(url);
      },
    },
    addEventListener(type, fn) {
      if (!windowListeners.has(type)) windowListeners.set(type, []);
      windowListeners.get(type).push(fn);
    },
    removeEventListener(type, fn) {
      if (!windowListeners.has(type)) return;
      windowListeners.set(type, windowListeners.get(type).filter((f) => f !== fn));
    },
    dispatchWindow(type, event = {}) {
      const ev = {
        target: body,
        preventDefault() { this.defaultPrevented = true; },
        stopPropagation() {},
        ...event,
      };
      for (const fn of [...(windowListeners.get(type) || [])]) fn(ev);
      return ev;
    },
  };

  return { MockElement, doc, win };
}

function withMockBrowser(env, fn) {
  const prevDoc = globalThis.document;
  const prevWin = globalThis.window;
  const prevElement = globalThis.Element;
  globalThis.document = env.doc;
  globalThis.window = env.win;
  globalThis.Element = env.MockElement;
  try {
    return fn();
  } finally {
    globalThis.document = prevDoc;
    globalThis.window = prevWin;
    globalThis.Element = prevElement;
  }
}

async function withMockBrowserAsync(env, fn) {
  const prevDoc = globalThis.document;
  const prevWin = globalThis.window;
  const prevElement = globalThis.Element;
  globalThis.document = env.doc;
  globalThis.window = env.win;
  globalThis.Element = env.MockElement;
  try {
    return await fn();
  } finally {
    globalThis.document = prevDoc;
    globalThis.window = prevWin;
    globalThis.Element = prevElement;
  }
}

function makePrototypeDocumentFixture() {
  const engine = createDocumentEngine();
  const doc = engine.createDocument({ id: 'doc-proto', name: 'Stage 15 Regression Spec' });
  const page = engine.createPage(doc.id, { id: 'page-1', name: 'Screens', setActive: true });

  const frameA = engine.createNode(page.id, {
    id: 'frame-home',
    type: NODE_TYPES.FRAME,
    name: 'Home',
    position: { x: 0, y: 0 },
    size: { width: 400, height: 600 },
    fills: [{ type: 'SOLID', color: '#1F2937', visible: true, opacity: 1 }],
  });
  const btnCta = engine.createNode(page.id, {
    id: 'node-btn-cta',
    type: NODE_TYPES.RECTANGLE,
    name: 'CTA Button',
    parentId: frameA.id,
    position: { x: 40, y: 120 },
    size: { width: 160, height: 48 },
    fills: [{ type: 'SOLID', color: '#0D99FF', visible: true, opacity: 1 }],
  });
  const footerTarget = engine.createNode(page.id, {
    id: 'node-footer',
    type: NODE_TYPES.RECTANGLE,
    name: 'Footer Anchor',
    parentId: frameA.id,
    position: { x: 40, y: 480 },
    size: { width: 320, height: 60 },
    fills: [{ type: 'SOLID', color: '#374151', visible: true, opacity: 1 }],
  });
  const frameB = engine.createNode(page.id, {
    id: 'frame-details',
    type: NODE_TYPES.FRAME,
    name: 'Details',
    position: { x: 520, y: 0 },
    size: { width: 400, height: 600 },
    fills: [{ type: 'SOLID', color: '#111827', visible: true, opacity: 1 }],
  });
  const backBox = engine.createNode(page.id, {
    id: 'node-back-box',
    type: NODE_TYPES.RECTANGLE,
    name: 'Back Trigger',
    parentId: frameB.id,
    position: { x: 540, y: 40 },
    size: { width: 80, height: 40 },
    fills: [{ type: 'SOLID', color: '#4B5563', visible: true, opacity: 1 }],
  });
  const frameC = engine.createNode(page.id, {
    id: 'frame-modal',
    type: NODE_TYPES.FRAME,
    name: 'Confirm Modal',
    position: { x: 1040, y: 80 },
    size: { width: 300, height: 220 },
    fills: [{ type: 'SOLID', color: '#0F172A', visible: true, opacity: 1 }],
  });
  const closeOverlayBox = engine.createNode(page.id, {
    id: 'node-close-overlay',
    type: NODE_TYPES.RECTANGLE,
    name: 'Close Overlay Button',
    parentId: frameC.id,
    position: { x: 1280, y: 96 },
    size: { width: 40, height: 40 },
    fills: [{ type: 'SOLID', color: '#EF4444', visible: true, opacity: 1 }],
  });

  return {
    engine,
    doc,
    page,
    frameA,
    btnCta,
    footerTarget,
    frameB,
    backBox,
    frameC,
    closeOverlayBox,
  };
}

// ---------------------------------------------------------------------------
// 1. Root-Cause Engine Fixes: Delete Last Interaction, Duplicate Strip, Geometry & Cleanup
// ---------------------------------------------------------------------------
test('Stage 15 Regression Core: removing last interaction clears node.metadata.interactions permanently across serialize/deserialize', () => {
  const { engine, doc, btnCta, frameA, frameB, frameC } = makePrototypeDocumentFixture();

  const first = addInteractionToNode(engine, btnCta.id, {
    trigger: PROTOTYPE_TRIGGERS.ON_CLICK,
    action: PROTOTYPE_ACTIONS.NAVIGATE_TO,
    destinationId: frameB.id,
  });
  const second = addInteractionToNode(engine, btnCta.id, {
    trigger: PROTOTYPE_TRIGGERS.WHILE_HOVERING,
    action: PROTOTYPE_ACTIONS.OPEN_OVERLAY,
    destinationId: frameC.id,
    overlayPosition: 'top_right',
  });
  assert.equal(first.ok, true);
  assert.equal(second.ok, true);
  assert.equal(getNodeInteractions(engine.getNode(btnCta.id)).length, 2);
  assert.equal(second.interaction.overlayPosition, 'top_right');

  // Verify all 7 overlayPosition values are preserved
  for (const pos of ['center', 'top_center', 'bottom_center', 'top_left', 'top_right', 'bottom_left', 'bottom_right']) {
    assert.equal(normalizeOverlayPosition(pos), pos);
  }
  assert.equal(normalizeOverlayPosition('top'), 'top_center');
  assert.equal(normalizeOverlayPosition('bottom'), 'bottom_center');

  // Switch second interaction to scroll_to -> must drop old frame destinationId automatically
  const switched = updateNodeInteraction(engine, btnCta.id, second.interaction.id, {
    action: PROTOTYPE_ACTIONS.SCROLL_TO,
  });
  assert.equal(switched.ok, true);
  assert.equal(switched.interaction.destinationId, null);

  // Delete one interaction leaves the other
  const del1 = removeNodeInteraction(engine, btnCta.id, first.interaction.id);
  assert.equal(del1.ok, true);
  assert.equal(del1.interactions.length, 1);

  // Delete LAST interaction must unset node.metadata.interactions completely (previously stayed via object merge)
  const delLast = removeNodeInteraction(engine, btnCta.id, second.interaction.id);
  assert.equal(delLast.ok, true);
  assert.equal(delLast.interactions.length, 0);
  assert.equal(engine.getNode(btnCta.id).metadata.interactions, undefined);
  assert.equal('interactions' in engine.getNode(btnCta.id).metadata, false);

  // Survives JSON round-trip without resurrecting zombie interactions
  const roundTrip = createDocumentEngine();
  roundTrip.deserializeDocument(engine.serializeDocument(doc.id));
  assert.equal(getNodeInteractions(roundTrip.getNode(btnCta.id)).length, 0);

  // Duplicate Frame strips interactions on frame and nested children unless preserveInteractions=true
  addInteractionToNode(engine, btnCta.id, {
    trigger: PROTOTYPE_TRIGGERS.ON_CLICK,
    action: PROTOTYPE_ACTIONS.NAVIGATE_TO,
    destinationId: frameB.id,
  });
  addInteractionToNode(engine, frameA.id, {
    trigger: PROTOTYPE_TRIGGERS.WHILE_HOVERING,
    action: PROTOTYPE_ACTIONS.NAVIGATE_TO,
    destinationId: frameC.id,
  });

  const dupFrame = engine.duplicateNode(frameA.id, { offsetX: 50, offsetY: 50 });
  assert.equal(getNodeInteractions(engine.getNode(dupFrame.id)).length, 0);
  const dupBtn = dupFrame.childIds.map((id) => engine.getNode(id)).find((n) => n.name === 'CTA Button');
  assert.equal(getNodeInteractions(dupBtn).length, 0);

  const dupWithProto = engine.duplicateNode(frameA.id, { offsetX: 80, offsetY: 80, preserveInteractions: true });
  assert.equal(getNodeInteractions(engine.getNode(dupWithProto.id)).length, 1);
});

test('Stage 15 Regression Core: parallel connection fanning, self-loop Bezier routing & atomic deleteLayersSafely cleanup + Undo/Redo', () => {
  const { engine, doc, page, frameA, btnCta, frameB, backBox, frameC } = makePrototypeDocumentFixture();
  const historyManager = createHistoryManager();

  // Two parallel connections from Frame A -> Frame B + child btnCta -> Frame B
  addInteractionToNode(engine, frameA.id, {
    trigger: PROTOTYPE_TRIGGERS.ON_CLICK,
    action: PROTOTYPE_ACTIONS.NAVIGATE_TO,
    destinationId: frameB.id,
  });
  addInteractionToNode(engine, frameA.id, {
    trigger: PROTOTYPE_TRIGGERS.WHILE_HOVERING,
    action: PROTOTYPE_ACTIONS.OPEN_OVERLAY,
    destinationId: frameB.id,
  });
  addInteractionToNode(engine, btnCta.id, {
    trigger: PROTOTYPE_TRIGGERS.ON_CLICK,
    action: PROTOTYPE_ACTIONS.NAVIGATE_TO,
    destinationId: frameB.id,
  });
  // Self-loop scroll interaction on Frame A
  addInteractionToNode(engine, frameA.id, {
    trigger: PROTOTYPE_TRIGGERS.ON_DRAG,
    action: PROTOTYPE_ACTIONS.SCROLL_TO,
    destinationId: btnCta.id,
  });
  // Flow pointing at Frame B
  const flowRes = createPrototypeFlow(engine, doc.id, { startFrameId: frameB.id, name: 'Flow B' });
  assert.equal(flowRes.ok, true);

  const conns = collectPagePrototypeConnections(engine, page.id);
  assert.equal(conns.length, 4);
  const parallel = conns.filter((c) => c.sourceNodeId === frameA.id && c.destinationId === frameB.id);
  assert.equal(parallel.length, 2);
  assert.equal(parallel[0].siblingCount, 2);
  assert.notEqual(parallel[0].siblingIndex, parallel[1].siblingIndex);

  const curve0 = computeConnectionCurve(
    { x: 0, y: 0, width: 400, height: 600 },
    { x: 520, y: 0, width: 400, height: 600 },
    { offsetIndex: 0, totalSiblings: 2 },
  );
  const curve1 = computeConnectionCurve(
    { x: 0, y: 0, width: 400, height: 600 },
    { x: 520, y: 0, width: 400, height: 600 },
    { offsetIndex: 1, totalSiblings: 2 },
  );
  assert.notEqual(curve0.c1y, curve1.c1y);

  const selfCurve = computeConnectionCurve(
    { x: 0, y: 0, width: 400, height: 600 },
    { x: 40, y: 120, width: 160, height: 48 },
    { isSelfLoop: true },
  );
  assert.ok(selfCurve.c1y < selfCurve.startY);

  // Direct cleanup helper removes dangling interactions & flows
  const manualDel = cleanupDanglingPrototypeReferences(engine, doc.id, [frameC.id]);
  assert.equal(manualDel.cleanedNodeIds.length, 0);

  // Deleting Frame B via deleteLayersSafely must atomically delete connections targeting Frame B and flows starting at Frame B
  const selection = createSelectionEngine({ documentEngine: engine, documentId: doc.id });
  const delRes = deleteLayersSafely({
    documentEngine: engine,
    documentId: doc.id,
    nodeIds: [frameB.id],
    historyManager,
    selectionEngine: selection,
  });
  assert.equal(delRes.deleted, true);
  assert.deepEqual(delRes.deletedIds, [frameB.id]);
  assert.equal(engine.getNode(frameB.id), null);
  assert.equal(engine.getNode(backBox.id), null);
  assert.equal(getNodeInteractions(engine.getNode(frameA.id)).filter((i) => i.destinationId === frameB.id).length, 0);
  assert.equal(getNodeInteractions(engine.getNode(btnCta.id)).length, 0);
  assert.equal(getDocumentFlows(engine, doc.id).length, 0);
  // Self-loop scroll interaction inside Frame A survived!
  assert.equal(getNodeInteractions(engine.getNode(frameA.id)).length, 1);

  // Undo restores Frame B, its child, both connections, and Flow B atomically!
  assert.ok(historyManager.undo());
  assert.ok(engine.getNode(frameB.id));
  assert.equal(getNodeInteractions(engine.getNode(btnCta.id)).length, 1);
  assert.equal(getDocumentFlows(engine, doc.id).length, 1);
});

// ---------------------------------------------------------------------------
// 2. Full UI Lifecycle: prototypePanel.js (No blur race, no DOM rebuild on select/inline edit, Undo/Redo)
// ---------------------------------------------------------------------------
test('Stage 15 Regression Panel: select, inline/structural edit, blur-safe delete, last-interaction delete, flow CRUD & Undo/Redo', () => {
  const env = makeMockDomEnv();
  const {
    flowsListEl,
    interactionsListEl,
    selectionLabelEl,
    addFlowBtn,
    addInteractionBtn,
  } = withMockBrowser(env, () => {
    const flowsListEl = env.doc.registerRootElement('[data-proto-flows-list]', 'div');
    const interactionsListEl = env.doc.registerRootElement('[data-proto-interactions-list]', 'div');
    const selectionLabelEl = env.doc.registerRootElement('[data-proto-selection-label]', 'div');
    const addFlowBtn = env.doc.registerRootElement('[data-action="proto-add-flow"]', 'button');
    const addInteractionBtn = env.doc.registerRootElement('[data-action="proto-add-interaction"]', 'button');
    return { flowsListEl, interactionsListEl, selectionLabelEl, addFlowBtn, addInteractionBtn };
  });

  withMockBrowser(env, () => {
    const { engine, doc, frameA, btnCta, frameB } = makePrototypeDocumentFixture();
    const bus = createEventBus();
    const historyManager = createHistoryManager();
    const selectionEngine = createSelectionEngine({ documentEngine: engine, documentId: doc.id });
    let dirtyCount = 0;

    const state = {
      engine,
      documentId: doc.id,
      selectionEngine,
      historyManager,
      activeEditorMode: 'prototype',
      selectedInteractionId: null,
      selectedConnectionSource: null,
      selectedFlowId: null,
      isReadOnly: false,
      autosave: { markDirty: () => { dirtyCount += 1; } },
    };

    const panel = initPrototypePanel({
      state,
      bus,
      historyOps: {
        HISTORY_COMMAND_TYPES: { PROTOTYPE_CHANGE: 'PROTOTYPE_CHANGE' },
        captureDocumentPatchSnapshot,
        recordDocumentPatchIfChanged,
        captureNodePatchSnapshots,
        recordNodePatchIfChanged,
      },
    });

    selectionEngine.select(btnCta.id);
    bus.emit('selection:changed', { ids: [btnCta.id] });
    assert.ok(selectionLabelEl.textContent.includes('CTA Button'));

    // 1. Add interaction via UI button
    addInteractionBtn.click();
    assert.equal(getNodeInteractions(engine.getNode(btnCta.id)).length, 1);
    assert.equal(dirtyCount, 1);
    assert.equal(historyManager.getHistoryState().undoCount, 1);

    const card1 = interactionsListEl.querySelector('.proto-interaction-card');
    assert.ok(card1);
    assert.equal(card1.classList.contains('is-selected'), true);
    assert.equal(card1.getAttribute('aria-selected'), 'true');

    // 2. Add second interaction via core & re-render, verify clicking first card keeps SAME DOM node (no rebuild!)
    const ix2 = addInteractionToNode(engine, btnCta.id, {
      trigger: PROTOTYPE_TRIGGERS.WHILE_HOVERING,
      action: PROTOTYPE_ACTIONS.NAVIGATE_TO,
      destinationId: frameB.id,
    });
    assert.equal(ix2.ok, true);
    bus.emit('prototype:changed', { source: 'external' });

    const cardsBeforeSelect = interactionsListEl.querySelectorAll('.proto-interaction-card');
    assert.equal(cardsBeforeSelect.length, 2);
    const firstCardNode = cardsBeforeSelect[0];
    const secondCardNode = cardsBeforeSelect[1];

    firstCardNode.click();
    assert.equal(state.selectedInteractionId, cardsBeforeSelect[0].dataset.interactionId);
    assert.equal(interactionsListEl.querySelectorAll('.proto-interaction-card')[0], firstCardNode, 'Card click must NOT rebuild DOM');
    assert.equal(firstCardNode.classList.contains('is-selected'), true);
    assert.equal(secondCardNode.classList.contains('is-selected'), false);

    // 3. Non-structural edit (duration) updates title/validation in place WITHOUT destroying DOM elements
    const durInput = firstCardNode.querySelector('input[type="number"]');
    durInput.value = '650';
    durInput.dispatch('change');
    assert.equal(interactionsListEl.querySelectorAll('.proto-interaction-card')[0], firstCardNode, 'Inline edit must preserve card DOM node');
    assert.equal(getNodeInteractions(engine.getNode(btnCta.id))[0].transition.durationMs, 650);

    // 4. Focus number input, then mousedown+click Delete button -> mousedown preventDefault prevents blur race, removes first interaction
    durInput.focus();
    const removeBtn1 = firstCardNode.querySelector('[data-action="proto-remove-interaction"]');
    const mdEv = removeBtn1.dispatch('mousedown');
    assert.equal(mdEv.defaultPrevented, true);
    removeBtn1.click();
    assert.equal(getNodeInteractions(engine.getNode(btnCta.id)).length, 1);

    // 5. Structural edit on remaining interaction: switch Navigate To -> Open External Link
    const remainingCard = interactionsListEl.querySelector('.proto-interaction-card');
    const actionSelect = remainingCard.querySelector('select[aria-label="Interaction action"]');
    actionSelect.value = PROTOTYPE_ACTIONS.OPEN_EXTERNAL_LINK;
    actionSelect.dispatch('change');
    const urlCard = interactionsListEl.querySelector('.proto-interaction-card');
    const urlInput = urlCard.querySelector('input[type="url"]');
    assert.ok(urlInput, 'Structural rebuild must render External URL input');
    urlInput.value = 'https://hf.studio/docs';
    urlInput.dispatch('change');
    assert.equal(getNodeInteractions(engine.getNode(btnCta.id))[0].externalUrl, 'https://hf.studio/docs');

    // 6. Delete the LAST remaining interaction via card keyboard Delete -> empties interactions cleanly!
    const lastCard = interactionsListEl.querySelector('.proto-interaction-card');
    lastCard.dispatch('keydown', { key: 'Delete' });
    assert.equal(getNodeInteractions(engine.getNode(btnCta.id)).length, 0);
    assert.equal(interactionsListEl.querySelectorAll('.proto-interaction-card').length, 0);

    // 7. Undo restores deleted interaction
    assert.ok(historyManager.undo());
    bus.emit('history:applied', {});
    assert.equal(getNodeInteractions(engine.getNode(btnCta.id)).length, 1);
    assert.equal(interactionsListEl.querySelectorAll('.proto-interaction-card').length, 1);

    // 8. Flow CRUD + Undo/Redo
    selectionEngine.select(frameA.id);
    bus.emit('selection:changed', { ids: [frameA.id] });
    addFlowBtn.click();
    assert.equal(getDocumentFlows(engine, doc.id).length, 1);
    const flowCard = flowsListEl.querySelector('[data-flow-id]');
    const flowNameInput = flowCard.querySelector('input');
    flowNameInput.value = 'Main Checkout Flow';
    flowNameInput.dispatch('change');
    assert.equal(getDocumentFlows(engine, doc.id)[0].name, 'Main Checkout Flow');

    // Undo rename -> Undo create flow -> Redo create flow
    historyManager.undo();
    assert.notEqual(getDocumentFlows(engine, doc.id)[0].name, 'Main Checkout Flow');
    historyManager.undo();
    assert.equal(getDocumentFlows(engine, doc.id).length, 0);
    historyManager.redo();
    assert.equal(getDocumentFlows(engine, doc.id).length, 1);

    // 9. Read-only mode disables mutating controls
    state.isReadOnly = true;
    panel.render();
    assert.equal(addFlowBtn.disabled, true);
    assert.equal(addInteractionBtn.disabled, true);

    panel.destroy();
  });
});

// ---------------------------------------------------------------------------
// 3. Connection Map Overlay & Keyboard Integration (Drag-to-Connect, Retarget, Hover, Escape, Noodle-vs-Frame Delete)
// ---------------------------------------------------------------------------
test('Stage 15 Regression Overlay & Keyboard: Connection Map drag create, retarget, hover, zoom/pan, cancel, and safe Delete ownership', () => {
  const env = makeMockDomEnv();
  const { svgEl, badgesEl } = withMockBrowser(env, () => {
    const svgEl = env.doc.registerRootElement('[data-prototype-overlay]', 'svg');
    const badgesEl = env.doc.registerRootElement('[data-prototype-flow-badges]', 'div');
    svgEl.setAttribute('hidden', '');
    badgesEl.setAttribute('hidden', '');
    svgEl._rect = { left: 100, top: 50, width: 1200, height: 800, right: 1300, bottom: 850 };
    return { svgEl, badgesEl };
  });

  withMockBrowser(env, () => {
    const { engine, doc, frameA, frameB, frameC } = makePrototypeDocumentFixture();
    const bus = createEventBus();
    const historyManager = createHistoryManager();
    const selectionEngine = createSelectionEngine({ documentEngine: engine, documentId: doc.id });
    const cameraListeners = new Set();
    let zoom = 1;
    let panX = 0;
    let panY = 0;
    const canvasEngine = {
      camera: {
        onChange(fn) {
          cameraListeners.add(fn);
          return () => cameraListeners.delete(fn);
        },
        emit() {
          for (const fn of cameraListeners) fn();
        },
      },
      documentToViewport(pt) {
        return { x: (pt.x - panX) * zoom, y: (pt.y - panY) * zoom };
      },
      viewportToDocument(pt) {
        return { x: pt.x / zoom + panX, y: pt.y / zoom + panY };
      },
    };

    let deleteLayerEvents = 0;
    let deleteProtoEvents = 0;
    bus.on('layer:delete', () => { deleteLayerEvents += 1; });

    const state = {
      engine,
      documentId: doc.id,
      selectionEngine,
      historyManager,
      canvasEngine,
      activeEditorMode: 'prototype',
      prototypePreviewOpen: false,
      shareDialogOpen: false,
      isReadOnly: false,
      selectedInteractionId: null,
      selectedConnectionSource: null,
      selectedFlowId: null,
      autosave: { markDirty() {} },
    };

    initKeyboardShortcuts({ state, bus });
    const overlay = initPrototypeOverlay({ state, bus });
    state.prototypeOverlay = overlay;

    // Delete from keyboard deletes only interaction when wired to panel listener
    const panel = (() => {
      env.doc.registerRootElement('[data-proto-flows-list]', 'div');
      env.doc.registerRootElement('[data-proto-interactions-list]', 'div');
      env.doc.registerRootElement('[data-proto-selection-label]', 'div');
      env.doc.registerRootElement('[data-action="proto-add-flow"]', 'button');
      env.doc.registerRootElement('[data-action="proto-add-interaction"]', 'button');
      bus.on('prototype:delete-selected', () => { deleteProtoEvents += 1; });
      return initPrototypePanel({ state, bus });
    })();

    createPrototypeFlow(engine, doc.id, { startFrameId: frameA.id, name: 'Main' });
    selectionEngine.select(frameA.id);
    overlay.render();

    // Verify flow badge renders and '+' handles render
    assert.equal(badgesEl.querySelectorAll('.proto-flow-badge').length, 1);
    const connectHandle = svgEl.querySelectorAll('[data-proto-connect-source]').find((el) => el.getAttribute('data-proto-connect-source') === frameA.id);
    assert.ok(connectHandle, 'Source frame should render + drag-to-connect handle');

    // 1. Drag from Frame A handle -> over Frame B (client coords = rect.left + docX, rect.top + docY at zoom 1)
    svgEl.dispatch('pointerdown', {
      target: connectHandle,
      pointerId: 7,
      clientX: 100 + 400,
      clientY: 50 + 300,
    });
    assert.equal(overlay.isDragging(), true);
    assert.equal(svgEl.hasPointerCapture(7), true);

    env.win.dispatchWindow('pointermove', {
      pointerId: 7,
      clientX: 100 + 620,
      clientY: 50 + 250,
    });
    assert.ok(svgEl.querySelector('.proto-drop-ring'), 'Drop ring must highlight destination Frame B');
    assert.ok(svgEl.querySelector('.proto-noodle-path.is-draft'), 'Draft bezier line must render while dragging');

    // Escape cancels drag cleanly and releases pointer capture without creating interaction
    const escEv = env.win.dispatchWindow('keydown', { key: 'Escape' });
    assert.equal(escEv.defaultPrevented, true);
    assert.equal(overlay.isDragging(), false);
    assert.equal(svgEl.hasPointerCapture(7), false);
    assert.equal(getNodeInteractions(engine.getNode(frameA.id)).length, 0);

    // 2. Complete drag-to-connect Frame A -> Frame B
    const handle2 = svgEl.querySelectorAll('[data-proto-connect-source]').find((el) => el.getAttribute('data-proto-connect-source') === frameA.id);
    svgEl.dispatch('pointerdown', {
      target: handle2,
      pointerId: 8,
      clientX: 100 + 400,
      clientY: 50 + 300,
    });
    env.win.dispatchWindow('pointermove', { pointerId: 8, clientX: 100 + 650, clientY: 50 + 200 });
    env.win.dispatchWindow('pointerup', { pointerId: 8, clientX: 100 + 650, clientY: 50 + 200 });

    assert.equal(overlay.isDragging(), false);
    const createdIx = getNodeInteractions(engine.getNode(frameA.id));
    assert.equal(createdIx.length, 1);
    assert.equal(createdIx[0].destinationId, frameB.id);
    assert.equal(state.selectedInteractionId, createdIx[0].id);
    assert.equal(state.selectedConnectionSource, 'canvas-noodle');

    // Hover state toggles .is-hovered cleanly
    const noodleHit = svgEl.querySelector(`[data-proto-select-interaction="${createdIx[0].id}"]`);
    assert.ok(noodleHit);
    svgEl.dispatch('pointerover', { target: noodleHit });
    const noodleGroup = svgEl.querySelector(`[data-noodle-interaction-id="${createdIx[0].id}"]`);
    assert.equal(noodleGroup.classList.contains('is-hovered'), true);
    svgEl.dispatch('pointerout', { target: noodleHit, relatedTarget: null });
    assert.equal(noodleGroup.classList.contains('is-hovered'), false);

    // 3. Selected connection exposes retarget handle; drag retargets destination from Frame B -> Frame C
    const retargetHandle = svgEl.querySelector(`[data-proto-retarget-interaction="${createdIx[0].id}"]`);
    assert.ok(retargetHandle, 'Selected connection must render destination retarget handle');
    svgEl.dispatch('pointerdown', { target: retargetHandle, pointerId: 9, clientX: 100 + 520, clientY: 50 + 300 });
    env.win.dispatchWindow('pointermove', { pointerId: 9, clientX: 100 + 1150, clientY: 50 + 180 });
    env.win.dispatchWindow('pointerup', { pointerId: 9, clientX: 100 + 1150, clientY: 50 + 180 });
    assert.equal(getNodeInteractions(engine.getNode(frameA.id))[0].destinationId, frameC.id);

    // 4. Camera pan/zoom updates rendered Bezier coordinates accurately
    const pathBeforeZoom = svgEl.querySelector('.proto-noodle-path').getAttribute('d');
    zoom = 2;
    panX = 50;
    canvasEngine.camera.emit();
    const pathAfterZoom = svgEl.querySelector('.proto-noodle-path').getAttribute('d');
    assert.notEqual(pathBeforeZoom, pathAfterZoom);

    // 5. Selecting another node resets selectedConnectionSource -> Delete deletes layer; selecting noodle sets it -> Delete deletes ONLY connection!
    selectionEngine.select(frameB.id);
    bus.emit('selection:changed', { ids: [frameB.id] });
    assert.equal(state.selectedConnectionSource, null);

    // Click the noodle to select connection (across different node triggers _selectingNoodle protection!)
    const hit2 = svgEl.querySelector(`[data-proto-select-interaction="${createdIx[0].id}"]`);
    svgEl.dispatch('pointerdown', { target: hit2, pointerId: 10, clientX: 100, clientY: 50 });
    assert.equal(state.selectedConnectionSource, 'canvas-noodle');
    assert.equal(selectionEngine.getPrimarySelectedNodeId(), frameA.id);

    // Press Delete -> deletes connection, NOT Frame A!
    env.win.dispatchWindow('keydown', { key: 'Delete' });
    assert.equal(deleteProtoEvents, 1);
    assert.equal(deleteLayerEvents, 0);
    assert.equal(getNodeInteractions(engine.getNode(frameA.id)).length, 0);
    assert.ok(engine.getNode(frameA.id), 'Deleting connection must NOT delete Frame A');

    // Now click Frame A normally -> Delete emits layer:delete
    state.selectedConnectionSource = null;
    env.win.dispatchWindow('keydown', { key: 'Delete' });
    assert.equal(deleteLayerEvents, 1);

    // Switching mode cancels any active drag
    const handle3 = svgEl.querySelectorAll('[data-proto-connect-source]').find((el) => el.getAttribute('data-proto-connect-source') === frameA.id);
    svgEl.dispatch('pointerdown', { target: handle3, pointerId: 11, clientX: 100, clientY: 50 });
    assert.equal(overlay.isDragging(), true);
    state.activeEditorMode = 'design';
    bus.emit('mode:changed', { mode: 'design' });
    assert.equal(overlay.isDragging(), false);
    assert.equal(svgEl.hidden, true);
    assert.equal(svgEl.getAttribute('hidden'), '', 'Design mode must restore hidden attribute on SVG overlay');

    panel.destroy();
    overlay.destroy();
  });
});

test('Stage 15 Regression Handle Visibility: SVG hidden attribute, viewBox, zoom/pan, move/resize, hover (>24 frames), and invalid drop cancel', () => {
  const env = makeMockDomEnv();
  const { viewportEl, svgEl, badgesEl } = withMockBrowser(env, () => {
    const viewportEl = env.doc.registerRootElement('[data-component="canvas-viewport"]', 'main');
    const svgEl = env.doc.registerRootElement('[data-prototype-overlay]', 'svg');
    const badgesEl = env.doc.registerRootElement('[data-prototype-flow-badges]', 'div');
    svgEl.parentNode = viewportEl;
    svgEl.closest = (sel) => (sel === '[data-component="canvas-viewport"]' ? viewportEl : null);
    svgEl.setAttribute('hidden', '');
    svgEl.setAttribute('aria-hidden', 'true');
    badgesEl.setAttribute('hidden', '');
    svgEl._rect = { left: 100, top: 50, width: 1200, height: 800, right: 1300, bottom: 850 };
    return { viewportEl, svgEl, badgesEl };
  });

  withMockBrowser(env, () => {
    const { engine, doc, page, frameA, frameB } = makePrototypeDocumentFixture();
    const bus = createEventBus();
    const selectionEngine = createSelectionEngine({ documentEngine: engine, documentId: doc.id });
    const cameraListeners = new Set();
    let zoom = 1;
    let panX = 0;
    let panY = 0;
    const canvasEngine = {
      getViewport: () => ({ width: 1200, height: 800 }),
      camera: {
        onChange(fn) {
          cameraListeners.add(fn);
          return () => cameraListeners.delete(fn);
        },
        emit() {
          for (const fn of cameraListeners) fn();
        },
      },
      documentToViewport(pt) {
        return { x: (pt.x - panX) * zoom, y: (pt.y - panY) * zoom };
      },
      viewportToDocument(pt) {
        return { x: pt.x / zoom + panX, y: pt.y / zoom + panY };
      },
    };

    const state = {
      engine,
      documentId: doc.id,
      selectionEngine,
      canvasEngine,
      activeEditorMode: 'design',
      prototypePreviewOpen: false,
      isReadOnly: false,
      selectedInteractionId: null,
      selectedConnectionSource: null,
      autosave: { markDirty() {} },
    };

    const overlay = initPrototypeOverlay({ state, bus });

    // 1. Design mode: hidden attribute must remain set and no handles rendered
    selectionEngine.select(frameA.id);
    bus.emit('selection:changed', { ids: [frameA.id] });
    assert.equal(svgEl.getAttribute('hidden'), '');
    assert.equal(svgEl.getAttribute('aria-hidden'), 'true');
    assert.equal(svgEl.querySelectorAll('.proto-connect-handle').length, 0);

    // 2. Switch to Prototype Mode: hidden attribute MUST be removed (critical for real SVGSVGElement)
    state.activeEditorMode = 'prototype';
    bus.emit('mode:changed', { mode: 'prototype' });
    assert.equal(svgEl.getAttribute('hidden'), null);
    assert.equal(svgEl.getAttribute('aria-hidden'), 'false');
    assert.equal(svgEl.getAttribute('viewBox'), '0 0 1200 800');

    const getHandle = (id) =>
      svgEl.querySelectorAll('[data-proto-connect-source]').find((el) => el.getAttribute('data-proto-connect-source') === id);
    const getCoords = (el) => ({ cx: Number(el.getAttribute('cx')), cy: Number(el.getAttribute('cy')) });

    const hA = getHandle(frameA.id);
    assert.ok(hA, 'Selected frame must render connect handle in Prototype Mode');
    assert.equal(hA.classList.contains('is-selected'), true);
    // Offset +16px right of frame edge to clear east resize handle
    assert.equal(getCoords(hA).cx, frameA.position.x + frameA.size.width + 16);
    assert.equal(getCoords(hA).cy, frameA.position.y + frameA.size.height / 2);

    // 3. Zoom and pan update handle position accurately
    zoom = 1.5;
    panX = 40;
    panY = 20;
    canvasEngine.camera.emit();
    const hAZoom = getHandle(frameA.id);
    assert.equal(getCoords(hAZoom).cx, (frameA.position.x + frameA.size.width - panX) * zoom + 16);
    assert.equal(getCoords(hAZoom).cy, (frameA.position.y + frameA.size.height / 2 - panY) * zoom);

    // Reset camera to 1x
    zoom = 1;
    panX = 0;
    panY = 0;
    canvasEngine.camera.emit();

    // 4. Frame movement and resize update handle position
    engine.updateNode(frameA.id, {
      position: { x: 180, y: 120 },
      size: { width: 420, height: 640 },
    });
    bus.emit('layer:updated', { id: frameA.id });
    const hAMoved = getHandle(frameA.id);
    assert.equal(getCoords(hAMoved).cx, 180 + 420 + 16);
    assert.equal(getCoords(hAMoved).cy, 120 + 320);

    // 5. Invalid destinations (empty canvas and self) cancel safely without creating interactions
    svgEl.dispatch('pointerdown', { target: hAMoved, pointerId: 21, clientX: 100 + 616, clientY: 50 + 440 });
    env.win.dispatchWindow('pointermove', { pointerId: 21, clientX: 100 + 1150, clientY: 50 + 760 });
    assert.equal(svgEl.querySelector('.proto-drop-ring'), null);
    env.win.dispatchWindow('pointerup', { pointerId: 21, clientX: 100 + 1150, clientY: 50 + 760 });
    assert.equal(getNodeInteractions(engine.getNode(frameA.id)).length, 0);

    const hASelf = getHandle(frameA.id);
    svgEl.dispatch('pointerdown', { target: hASelf, pointerId: 22, clientX: 100 + 616, clientY: 50 + 440 });
    env.win.dispatchWindow('pointermove', { pointerId: 22, clientX: 100 + 300, clientY: 50 + 300 });
    assert.equal(svgEl.querySelector('.proto-drop-ring'), null);
    env.win.dispatchWindow('pointerup', { pointerId: 22, clientX: 100 + 300, clientY: 50 + 300 });
    assert.equal(getNodeInteractions(engine.getNode(frameA.id)).length, 0);

    // 6. Selection change updates .is-selected and hides handle when frame is hidden
    selectionEngine.select(frameB.id);
    bus.emit('selection:changed', { ids: [frameB.id] });
    assert.equal(getHandle(frameA.id).classList.contains('is-selected'), false);
    assert.equal(getHandle(frameB.id).classList.contains('is-selected'), true);

    engine.updateNode(frameA.id, { visible: false });
    bus.emit('layer:updated', { id: frameA.id });
    assert.equal(getHandle(frameA.id), undefined, 'Hidden frame must not display connect handle');
    engine.updateNode(frameA.id, { visible: true });
    bus.emit('layer:updated', { id: frameA.id });

    // 7. No duplicate handles on repeated renders
    overlay.render();
    overlay.render();
    const handlesForA = svgEl.querySelectorAll('[data-proto-connect-source]').filter((el) => el.getAttribute('data-proto-connect-source') === frameA.id);
    assert.equal(handlesForA.length, 1);

    // 8. Hover affordance works even when page has >24 frames
    const extraFrames = [];
    for (let i = 0; i < 24; i += 1) {
      extraFrames.push(engine.createNode(page.id, {
        id: `node-extra-${i}`,
        type: NODE_TYPES.FRAME,
        name: `Extra ${i}`,
        position: { x: 2000 + i * 50, y: 0 },
        size: { width: 40, height: 40 },
      }));
    }
    bus.emit('layer:structure-changed', { action: 'create' });
    assert.equal(getHandle(frameA.id), undefined, 'Unselected non-hovered frame hidden above 24 frames');

    viewportEl.dispatch('pointermove', { clientX: 100 + 250, clientY: 50 + 250 });
    const hAHovered = getHandle(frameA.id);
    assert.ok(hAHovered, 'Hovering valid frame above 24 frames must reveal its connect handle');
    assert.equal(hAHovered.classList.contains('is-hovered'), true);

    viewportEl.dispatch('pointerleave', {});
    assert.equal(getHandle(frameA.id), undefined, 'Leaving frame must hide hover-only handle');

    // 9. Deleted frame removes handle cleanly
    selectionEngine.select(frameA.id);
    bus.emit('selection:changed', { ids: [frameA.id] });
    assert.ok(getHandle(frameA.id));
    engine.deleteNode(frameA.id);
    selectionEngine.clear();
    bus.emit('layer:structure-changed', { action: 'delete' });
    assert.equal(getHandle(frameA.id), undefined);

    overlay.destroy();
  });
});

// ---------------------------------------------------------------------------
// 4. Hit-Test Branch Isolation, Preview Execution, Standalone Player & shareUrls
// ---------------------------------------------------------------------------
test('Stage 15 Regression Preview & Player: branch-scoped hit testing, all action schemas, drag-click suppression, and shareUrls', async () => {
  const {
    engine,
    doc,
    page,
    frameA,
    btnCta,
    footerTarget,
    frameB,
    frameC,
    closeOverlayBox,
  } = makePrototypeDocumentFixture();

  // Place overlapping rect directly inside Frame B overlapping coordinate check if full page were hit-tested,
  // verify `{ branches: [branchA] }` strictly isolates hit-testing to Frame A!
  const overlapInB = engine.createNode(page.id, {
    id: 'node-overlap-b',
    type: NODE_TYPES.RECTANGLE,
    name: 'Sibling Overlap',
    parentId: frameB.id,
    position: { x: 40, y: 120 }, // Same x/y coords placed inside frameB branch
    size: { width: 160, height: 48 },
  });
  assert.ok(overlapInB);
  const branchA = engine.getNodeTree(page.id).find((b) => b.node.id === frameA.id);
  const scopedHit = hitTestPage(engine, page.id, { x: 80, y: 140 }, { branches: [branchA] });
  assert.equal(scopedHit?.id, btnCta.id, 'Branch-scoped hitTestPage must only return nodes within active frame branch');

  // Wire prototype interactions:
  // btnCta on_click -> navigate_to Frame B
  addInteractionToNode(engine, btnCta.id, {
    trigger: PROTOTYPE_TRIGGERS.ON_CLICK,
    action: PROTOTYPE_ACTIONS.NAVIGATE_TO,
    destinationId: frameB.id,
    transition: { type: PROTOTYPE_TRANSITIONS.SLIDE_IN, direction: PROTOTYPE_DIRECTIONS.LEFT, durationMs: 250 },
  });
  // footerTarget on_drag -> scroll_to footerTarget
  addInteractionToNode(engine, frameA.id, {
    trigger: PROTOTYPE_TRIGGERS.ON_DRAG,
    action: PROTOTYPE_ACTIONS.OPEN_OVERLAY,
    destinationId: frameC.id,
    overlayPosition: 'bottom_right',
    closeOnOutsideClick: true,
  });
  addInteractionToNode(engine, closeOverlayBox.id, {
    trigger: PROTOTYPE_TRIGGERS.ON_CLICK,
    action: PROTOTYPE_ACTIONS.CLOSE_OVERLAY,
  });
  createPrototypeFlow(engine, doc.id, { startFrameId: frameA.id, name: 'Flow 1' });

  // Verify shareUrls.resolvePresentContext reads doc.metadata.prototype.flows + selectionEngine
  const selEngine = createSelectionEngine({ documentEngine: engine, documentId: doc.id });
  const ctxFlow = resolvePresentContext({
    state: { engine, documentId: doc.id, selectionEngine: selEngine },
  });
  assert.equal(ctxFlow.nodeId, frameA.id);
  assert.equal(ctxFlow.startingPointNodeId, frameA.id);

  selEngine.select(frameB.id);
  const ctxSelected = resolvePresentContext({
    state: { engine, documentId: doc.id, selectionEngine: selEngine },
  });
  assert.equal(ctxSelected.nodeId, frameB.id);

  // Test prototypePreview.js inside mock DOM
  const env = makeMockDomEnv();
  const previewRefs = withMockBrowser(env, () => {
    const overlayEl = env.doc.registerRootElement('[data-component="prototype-preview"]', 'div');
    overlayEl.hidden = true;
    const flowSelectEl = env.doc.registerRootElement('[data-preview-flow-select]', 'select');
    const frameNameEl = env.doc.registerRootElement('[data-preview-frame-name]', 'span');
    const backBtn = env.doc.registerRootElement('[data-action="preview-back"]', 'button');
    const restartBtn = env.doc.registerRootElement('[data-action="preview-restart"]', 'button');
    const closeBtn = env.doc.registerRootElement('[data-action="preview-close"]', 'button');
    const viewportSelectEl = env.doc.registerRootElement('[data-preview-viewport-select]', 'select');
    const stageEl = env.doc.registerRootElement('[data-preview-stage]', 'div');
    const deviceEl = env.doc.registerRootElement('[data-preview-device]', 'div');
    const hostEl = env.doc.registerRootElement('[data-preview-canvas-host]', 'div');
    const currentCanvas = env.doc.registerRootElement('[data-preview-canvas-current]', 'canvas');
    const outgoingCanvas = env.doc.registerRootElement('[data-preview-canvas-outgoing]', 'canvas');
    const overlayScrim = env.doc.registerRootElement('[data-preview-overlay-scrim]', 'div');
    const overlayCanvas = env.doc.registerRootElement('[data-preview-overlay-canvas]', 'canvas');
    env.doc.registerRootElement('[data-preview-empty]', 'div');
    env.doc.registerRootElement('[data-preview-toast]', 'div');

    stageEl._rect = { left: 0, top: 0, width: 1200, height: 800, right: 1200, bottom: 800 };
    currentCanvas._rect = { left: 0, top: 0, width: 400, height: 600, right: 400, bottom: 600 };
    return {
      overlayEl,
      flowSelectEl,
      frameNameEl,
      backBtn,
      restartBtn,
      closeBtn,
      viewportSelectEl,
      deviceEl,
      hostEl,
      currentCanvas,
      outgoingCanvas,
      overlayScrim,
      overlayCanvas,
    };
  });

  withMockBrowser(env, () => {
    const bus = createEventBus();
    const state = { engine, documentId: doc.id, prototypePreviewOpen: false };
    const preview = initPrototypePreview({ state, bus });
    assert.ok(preview);

    bus.emit('prototype:preview', {});
    assert.equal(preview.isOpen(), true);
    assert.equal(state.prototypePreviewOpen, true);
    assert.equal(previewRefs.frameNameEl.textContent, 'Home');

    // Click CTA button at (x=80, y=140) -> navigates to Details!
    previewRefs.currentCanvas.dispatch('click', { clientX: 80, clientY: 140 });
    assert.equal(previewRefs.frameNameEl.textContent, 'Details');
    assert.equal(previewRefs.backBtn.disabled, false);

    // Click Back -> returns to Home cleanly!
    previewRefs.backBtn.click();
    assert.equal(previewRefs.frameNameEl.textContent, 'Home');
    assert.equal(previewRefs.backBtn.disabled, true);

    // Trigger ON_DRAG on Frame A -> opens Confirm Modal overlay and suppresses trailing click
    previewRefs.currentCanvas.dispatch('pointerdown', { clientX: 10, clientY: 10 });
    previewRefs.currentCanvas.dispatch('pointermove', { clientX: 40, clientY: 10 });
    env.win.dispatchWindow('pointerup', {});
    assert.equal(previewRefs.overlayScrim.hidden, false);
    assert.equal(previewRefs.overlayScrim.dataset.overlayPosition, 'bottom_right');

    // Outside click scrim closes overlay
    previewRefs.overlayScrim.dispatch('click', { target: previewRefs.overlayScrim });
    assert.equal(previewRefs.overlayScrim.hidden, true);

    // Viewport preset switch updates dataset attribute
    const optMobile = env.doc.createElement('option');
    optMobile.value = 'mobile';
    optMobile.textContent = 'Mobile';
    previewRefs.viewportSelectEl.appendChild(optMobile);
    previewRefs.viewportSelectEl.value = 'mobile';
    previewRefs.viewportSelectEl.dispatch('change');
    assert.equal(previewRefs.deviceEl.dataset.viewportPreset, 'mobile');

    // Escape closes preview
    env.win.dispatchWindow('keydown', { key: 'Escape' });
    assert.equal(preview.isOpen(), false);
    assert.equal(state.prototypePreviewOpen, false);
  });

  // Test standalone prototypePlayer.js DOMContentLoaded bootstrap & flat interaction execution!
  const playerEnv = makeMockDomEnv();
  const initialJson = engine.serializeDocument(doc.id);
  const playerEls = withMockBrowser(playerEnv, () => {
    const docScript = playerEnv.doc.createElement('script');
    docScript.id = 'hf-proto-initial-document';
    docScript.textContent = JSON.stringify(initialJson);
    playerEnv.doc.body.appendChild(docScript);

    const metaScript = playerEnv.doc.createElement('script');
    metaScript.id = 'hf-proto-meta';
    metaScript.textContent = JSON.stringify({ protoBasePath: '/share/proto/test', assetBaseUrl: '/api/assets' });
    playerEnv.doc.body.appendChild(metaScript);

    const stageEl = playerEnv.doc.registerRootElement('[data-proto-stage]', 'div');
    stageEl._rect = { left: 0, top: 0, width: 1200, height: 800, right: 1200, bottom: 800 };
    const deviceEl = playerEnv.doc.registerRootElement('[data-proto-device]', 'div');
    const hostEl = playerEnv.doc.registerRootElement('[data-proto-canvas-host]', 'div');
    const currentCanvas = playerEnv.doc.registerRootElement('[data-proto-canvas-current]', 'canvas');
    currentCanvas._rect = { left: 0, top: 0, width: 400, height: 600, right: 400, bottom: 600 };
    const outgoingCanvas = playerEnv.doc.registerRootElement('[data-proto-canvas-outgoing]', 'canvas');
    const overlayScrim = playerEnv.doc.registerRootElement('[data-proto-overlay-scrim]', 'div');
    const overlayCanvas = playerEnv.doc.registerRootElement('[data-proto-overlay-canvas]', 'canvas');
    overlayCanvas._rect = { left: 0, top: 0, width: 300, height: 220, right: 300, bottom: 220 };
    playerEnv.doc.registerRootElement('[data-proto-empty]', 'div');
    playerEnv.doc.registerRootElement('[data-proto-toast]', 'div');
    const frameNameEl = playerEnv.doc.registerRootElement('[data-proto-frame-name]', 'span');
    const backBtn = playerEnv.doc.registerRootElement('[data-action="proto-back"]', 'button');
    const restartBtn = playerEnv.doc.registerRootElement('[data-action="proto-restart"]', 'button');
    const copyBtn = playerEnv.doc.registerRootElement('[data-action="proto-copy-link"]', 'button');
    const flowListEl = playerEnv.doc.registerRootElement('[data-proto-flow-list]', 'div');
    const flowCountEl = playerEnv.doc.registerRootElement('[data-proto-flow-count]', 'span');
    return { frameNameEl, backBtn, restartBtn, copyBtn, currentCanvas, overlayScrim, overlayCanvas, flowListEl, flowCountEl, deviceEl, hostEl, outgoingCanvas };
  });

  await withMockBrowserAsync(playerEnv, async () => {
    await import('../apps/web/public/js/pages/prototypePlayer.js');
    playerEnv.doc.dispatchDoc('DOMContentLoaded');

    assert.equal(playerEls.frameNameEl.textContent, 'Home');
    assert.equal(playerEls.flowCountEl.textContent, '1');

    // Trigger navigate_to on pointerup over CTA Button
    playerEls.currentCanvas.dispatch('pointerdown', { clientX: 80, clientY: 140 });
    playerEls.currentCanvas.dispatch('pointerup', { clientX: 80, clientY: 140 });
    assert.equal(playerEls.frameNameEl.textContent, 'Details');

    // Backspace shortcut navigates back in standalone player
    playerEnv.win.dispatchWindow('keydown', { key: 'Backspace' });
    assert.equal(playerEls.frameNameEl.textContent, 'Home');

    // Trigger ON_DRAG overlay in standalone player, then close_overlay via close button inside overlayCanvas!
    playerEls.currentCanvas.dispatch('pointerdown', { clientX: 10, clientY: 10 });
    playerEls.currentCanvas.dispatch('pointermove', { clientX: 35, clientY: 10 });
    assert.equal(playerEls.overlayScrim.hidden, false);
    assert.equal(playerEls.overlayScrim.dataset.overlayPosition, 'bottom_right');

    // closeOverlayBox in frameC is at local offset (1280-1040=240, 96-80=16), size 40x40
    playerEls.overlayCanvas.dispatch('pointerup', { clientX: 255, clientY: 30 });
    assert.equal(playerEls.overlayScrim.hidden, true);
  });
});

// ---------------------------------------------------------------------------
// 5. Server SQLite Persistence Round-Trip (Save -> Reopen -> Edit -> Delete Last -> Reopen)
// ---------------------------------------------------------------------------
test('Stage 15 Regression Server Persistence: interactions & flows survive save, reload, update, and final interaction deletion in SQLite', async () => {
  await withIsolatedServer(async ({ baseUrl }) => {
    const owner = await bootstrapAdminClient(baseUrl);
    await owner.refreshCsrf('/files');

    const created = await owner.apiJson('/api/projects', {
      method: 'POST',
      json: { title: 'Stage 15 Persistence Check', template: 'showcase' },
    });
    assert.equal(created.res.status, 201);
    const project = created.data.project;

    const load1 = await owner.apiJson(`/api/projects/${project.id}`);
    assert.equal(load1.res.status, 200);

    const engine = createDocumentEngine();
    const restored = engine.deserializeDocument(load1.data.document);
    const docId = restored.document.id;
    const pageId = restored.document.activePageId;

    const home = engine.createNode(pageId, {
      type: NODE_TYPES.FRAME,
      name: 'Landing',
      position: { x: 0, y: 0 },
      size: { width: 390, height: 844 },
    });
    const detail = engine.createNode(pageId, {
      type: NODE_TYPES.FRAME,
      name: 'Profile',
      position: { x: 460, y: 0 },
      size: { width: 390, height: 844 },
    });

    const addIx = addInteractionToNode(engine, home.id, {
      trigger: PROTOTYPE_TRIGGERS.ON_CLICK,
      action: PROTOTYPE_ACTIONS.NAVIGATE_TO,
      destinationId: detail.id,
      transition: { type: PROTOTYPE_TRANSITIONS.PUSH, direction: PROTOTYPE_DIRECTIONS.LEFT, durationMs: 320 },
    });
    assert.equal(addIx.ok, true);
    const addFlow = createPrototypeFlow(engine, docId, { startFrameId: home.id, name: 'Primary Flow' });
    assert.equal(addFlow.ok, true);

    await owner.refreshCsrf(`/files/frame/${project.id.replace(/^doc_/, '')}`);
    const save1 = await owner.apiJson(`/api/projects/${project.id}/document`, {
      method: 'PUT',
      json: {
        expectedRevision: load1.data.project.revision,
        snapshot: engine.serializeDocument(docId),
      },
    });
    assert.equal(save1.res.status, 200);

    // Reopen from fresh server load -> verify interaction & flow survived
    const load2 = await owner.apiJson(`/api/projects/${project.id}`);
    assert.equal(load2.res.status, 200);
    const engine2 = createDocumentEngine();
    engine2.deserializeDocument(load2.data.document);
    assert.equal(getNodeInteractions(engine2.getNode(home.id)).length, 1);
    assert.equal(getDocumentFlows(engine2, docId).length, 1);

    // Delete last interaction + flow, save to DB, reopen and confirm clean deletion!
    assert.equal(removeNodeInteraction(engine2, home.id, addIx.interaction.id).ok, true);
    assert.equal(deletePrototypeFlow(engine2, docId, addFlow.flow.id).ok, true);
    const save2 = await owner.apiJson(`/api/projects/${project.id}/document`, {
      method: 'PUT',
      json: {
        expectedRevision: load2.data.project.revision,
        snapshot: engine2.serializeDocument(docId),
      },
    });
    assert.equal(save2.res.status, 200);

    const load3 = await owner.apiJson(`/api/projects/${project.id}`);
    assert.equal(load3.res.status, 200);
    const engine3 = createDocumentEngine();
    engine3.deserializeDocument(load3.data.document);
    assert.equal(getNodeInteractions(engine3.getNode(home.id)).length, 0);
    assert.equal(engine3.getNode(home.id).metadata.interactions, undefined);
    assert.equal(getDocumentFlows(engine3, docId).length, 0);
  });
});
