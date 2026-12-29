import assert from 'node:assert/strict';
import { webcrypto } from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import test from 'node:test';

import {
  NODE_TYPES,
  createDocumentEngine,
  validateSerializedDocument,
} from '../packages/document-engine/src/index.js';
import {
  collectDocumentMissingFonts,
  computeTextLayout,
  createCanvasTextMeasurer,
  deriveTextLayerName,
  doesFontDescriptorMatch,
  getNodeTextData,
  getStyleStateForRange,
  getTextNodeMissingFonts,
  getTextRangeMissingFonts,
  isFontDescriptorAvailable,
  MIXED_RUN_STYLE,
  normalizeTextData,
  normalizeTextRuns,
  registerCustomFontFamilies,
  resolveFontStack,
  resolveTextFill,
  splitTextSliceIntoStyledSegments,
  updateTextCharacters,
  updateTextRangeStyle,
  hexToRgba,
} from '../packages/text-engine/src/index.js';
import {
  capturePropertySnapshot,
  computeScrubbedValue,
  convertPropertySnapshotToPatches,
  formatPropertyNumber,
  getPrimaryStroke,
  getSharedPropertyState,
  getSharedPropertyStates,
  applyPropertyUpdate,
  restorePropertySnapshot,
  HISTORY_COMMAND_TYPES,
  captureNodePatchSnapshots,
  capturePagePatchSnapshot,
  recordNodePatchIfChanged,
  recordPagePatchIfChanged,
  mapCssFontFamily,
  reconstructWebToFrameDocument,
} from '../packages/editor-core/src/index.js';
import { createEventBus } from '../apps/web/public/js/core/eventBus.js';
import { createTextEditor } from '../apps/web/public/js/editor/textEditor.js';
import { initInspector } from '../apps/web/public/js/components/inspector.js';
import {
  DEMO_MAX_ASSET_BYTES,
  DemoStorageError,
  createDemoIndexedDbStore,
  detectFontMimeFromBytesClient,
  detectImageMimeFromBytesClient,
  sanitizeFontFamilyName,
} from '../apps/web/public/js/core/demoIndexedDb.js';
import {
  DEMO_PACKAGE_FORMAT,
  DEMO_PACKAGE_SCHEMA_VERSION,
  buildDemoPackagePayload,
  validateAndPrepareDemoPackageImport,
} from '../apps/web/public/js/core/demoPackage.js';
import { getDatabase } from '../apps/server/src/database/client.js';
import { detectBrowserAvailability } from '../apps/server/src/services/webToFrame/captureEngine.js';
import {
  clearAllWebToFramePreviewSessions,
  confirmWebToFrameImport,
  createDemoWebToFramePackage,
  createWebToFramePreview,
} from '../apps/server/src/services/webToFrame/importService.js';
import {
  TestHttpClient,
  bootstrapAdminClient,
  withIsolatedServer,
} from './helpers/testServer.js';

function makeMinimalFontBuffer(magic, totalLen = 72) {
  const buf = Buffer.alloc(totalLen, 0x11);
  magic.copy(buf, 0);
  buf.writeUInt16BE(12, 4);
  buf.writeUInt32BE(totalLen, 8);
  return buf;
}

const SAMPLE_WOFF2_A = makeMinimalFontBuffer(Buffer.from('wOF2', 'ascii'), 72);
const SAMPLE_WOFF2_B = makeMinimalFontBuffer(Buffer.from('wOF2', 'ascii'), 84);
const SAMPLE_TTF = makeMinimalFontBuffer(Buffer.from([0x00, 0x01, 0x00, 0x00]), 72);
const SAMPLE_PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52]);
const SAMPLE_SVG = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><rect width="24" height="24" fill="#3B82F6"/></svg>', 'utf8');
const BAD_SVG = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>', 'utf8');

function createMockClassList(el) {
  const classes = new Set();
  return {
    add(...names) { for (const n of names) if (n) classes.add(n); },
    remove(...names) { for (const n of names) classes.delete(n); },
    contains(n) { return classes.has(n); },
    toggle(n, force) {
      if (force === undefined) {
        if (classes.has(n)) { classes.delete(n); return false; }
        classes.add(n);
        return true;
      }
      if (force) classes.add(n);
      else classes.delete(n);
      return Boolean(force);
    },
    get value() { return [...classes].join(' '); },
  };
}

function createMockElement(tagName = 'div', attrs = {}) {
  const listeners = new Map();
  const attributes = new Map();
  const children = [];
  const el = {
    tagName: String(tagName).toUpperCase(),
    dataset: { ...(attrs.dataset || {}) },
    style: { setProperty(k, v) { this[k] = v; } },
    hidden: Boolean(attrs.hidden),
    disabled: Boolean(attrs.disabled),
    value: attrs.value ?? '',
    placeholder: '',
    textContent: '',
    checked: Boolean(attrs.checked),
    indeterminate: false,
    options: [],
    selectionStart: 0,
    selectionEnd: 0,
    scrollTop: 0,
    scrollLeft: 0,
    children,
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      listeners.get(type)?.delete(fn);
    },
    dispatchEvent(evt) {
      const event = evt || { type: '' };
      if (!event.target) event.target = el;
      for (const fn of listeners.get(event.type) || []) {
        fn(event);
      }
      return !event.defaultPrevented;
    },
    setAttribute(k, v) { attributes.set(k, String(v)); },
    getAttribute(k) { return attributes.get(k) ?? null; },
    appendChild(child) {
      children.push(child);
      if (el.tagName === 'SELECT' && child?.tagName === 'OPTION') {
        el.options.push(child);
      }
      return child;
    },
    replaceChildren(...items) {
      children.length = 0;
      for (const item of items) children.push(item);
    },
    closest() { return null; },
    querySelector() { return null; },
    querySelectorAll() { return []; },
    focus() {},
    select() {},
    setSelectionRange(s, e) {
      this.selectionStart = s;
      this.selectionEnd = e;
    },
  };
  el.classList = createMockClassList(el);
  return el;
}

function createInspectorMockDom() {
  const registry = new Map();
  const reg = (selector, el) => {
    registry.set(selector, el);
    return el;
  };

  const propInputs = [
    ['x', 'x'],
    ['y', 'y'],
    ['rotation', 'rotation'],
    ['w', 'w'],
    ['h', 'h'],
    ['corner-radius', 'corner-radius'],
    ['opacity', 'opacity'],
    ['fill-opacity', 'fill-opacity'],
    ['stroke-width', 'stroke-width'],
    ['font-size', 'font-size'],
    ['line-height', 'line-height'],
    ['letter-spacing', 'letter-spacing'],
    ['paragraph-spacing', 'paragraph-spacing'],
  ];

  for (const [propInput] of propInputs) {
    reg(`[data-prop-input="${propInput}"]`, createMockElement('input', { dataset: { propInput } }));
    reg(`[data-prop-wrap="${propInput}"]`, createMockElement('div', { dataset: { propWrap: propInput } }));
  }

  for (const sel of ['font-family', 'font-weight', 'text-transform']) {
    const el = createMockElement('select', { dataset: { propSelect: sel } });
    if (sel === 'font-family') {
      for (const fam of ['Inter', 'Arial', 'sans-serif']) {
        el.appendChild(Object.assign(createMockElement('option'), { value: fam, textContent: fam }));
      }
    } else if (sel === 'font-weight') {
      for (const w of ['400', '500', '700']) {
        el.appendChild(Object.assign(createMockElement('option'), { value: w, textContent: w }));
      }
    } else {
      for (const t of ['none', 'uppercase']) {
        el.appendChild(Object.assign(createMockElement('option'), { value: t, textContent: t }));
      }
    }
    reg(`[data-prop-select="${sel}"]`, el);
  }

  for (const grp of ['auto-resize', 'font-style', 'text-align', 'vertical-align', 'text-decoration']) {
    const groupEl = createMockElement('div', { dataset: { propGroup: grp } });
    const btns = [];
    const values = grp === 'font-style' ? ['normal', 'italic'] : ['left', 'center'];
    for (const v of values) {
      btns.push(createMockElement('button', { dataset: { propChoice: `${grp.replace(/-([a-z])/g, (_, c) => c.toUpperCase())}:${v}` } }));
    }
    groupEl.querySelectorAll = () => btns;
    reg(`[data-prop-group="${grp}"]`, groupEl);
  }

  const fillControl = createMockElement('div', { dataset: { component: 'color-control', colorKey: 'fill' } });
  const strokeControl = createMockElement('div', { dataset: { component: 'color-control', colorKey: 'stroke' } });
  const pageBgControl = createMockElement('div', { dataset: { component: 'color-control', colorKey: 'page-bg' } });
  const hexMap = new Map([
    [fillControl, createMockElement('input', { dataset: { colorHex: '' } })],
    [strokeControl, createMockElement('input', { dataset: { colorHex: '' } })],
    [pageBgControl, createMockElement('input', { dataset: { colorHex: '' } })],
  ]);
  for (const [ctrl, hexInput] of hexMap) {
    ctrl.querySelector = (q) => (q === '.color-hex-input' || q === '[data-color-hex]' ? hexInput : null);
    ctrl.querySelectorAll = () => [];
    ctrl._hexInput = hexInput;
  }

  reg('[data-component="color-control"][data-color-key="fill"]', fillControl);
  reg('[data-component="color-control"][data-color-key="stroke"]', strokeControl);
  reg('[data-component="color-control"][data-color-key="page-bg"]', pageBgControl);

  reg('[data-missing-font-panel]', createMockElement('div', { hidden: true }));
  reg('[data-missing-font-summary]', createMockElement('span'));
  reg('[data-action="import-missing-font"]', createMockElement('button'));
  reg('[data-field="selected-node-label"]', createMockElement('span'));
  reg('[data-prop-input="stroke-visible"]', createMockElement('input'));
  reg('[data-prop-input="clip-content"]', createMockElement('input'));

  const prevDoc = globalThis.document;
  globalThis.document = {
    activeElement: null,
    hidden: false,
    body: createMockElement('body'),
    documentElement: { clientWidth: 1280, clientHeight: 800 },
    createElement(tag) { return createMockElement(tag); },
    createDocumentFragment() {
      return { children: [], appendChild(c) { this.children.push(c); return c; } };
    },
    createTextNode(t) { return { textContent: t }; },
    querySelector(sel) { return registry.get(sel) || null; },
    querySelectorAll(sel) {
      if (sel === '[data-text-only-section], [data-text-only-row]') return [];
      if (sel === '[data-section-id]') return [];
      if (sel === '[data-prop-field]') return [];
      if (sel === '[data-component="color-control"]') return [fillControl, strokeControl, pageBgControl];
      return [];
    },
    addEventListener() {},
    removeEventListener() {},
  };

  return {
    registry,
    fillControl,
    strokeControl,
    restore() {
      globalThis.document = prevDoc;
    },
  };
}

function createInMemoryIndexedDbFactory() {
  const databases = new Map();

  function cloneValue(val) {
    if (val === undefined || val === null || typeof val !== 'object') return val;
    if (val instanceof Uint8Array) return new Uint8Array(val);
    if (Array.isArray(val)) return val.map(cloneValue);
    const out = {};
    for (const [k, v] of Object.entries(val)) {
      out[k] = cloneValue(v);
    }
    return out;
  }

  function runRequest(fn) {
    const req = { result: undefined, error: null, onsuccess: null, onerror: null };
    queueMicrotask(() => {
      try {
        req.result = fn();
        req.onsuccess?.({ target: req });
      } catch (err) {
        req.error = err;
        req.onerror?.({ target: req });
      }
    });
    return req;
  }

  return {
    open(name, version = 1) {
      const req = { result: null, error: null, onupgradeneeded: null, onsuccess: null, onerror: null, onblocked: null };
      queueMicrotask(() => {
        let state = databases.get(name);
        const isUpgrade = !state || state.version < version;
        if (!state) {
          state = { version, stores: new Map() };
          databases.set(name, state);
        }

        const makeStoreApi = (storeDef) => ({
          indexNames: {
            contains: (idxName) => storeDef.indexes.has(idxName),
          },
          createIndex(idxName, keyPath, opts = {}) {
            storeDef.indexes.set(idxName, { keyPath, opts });
          },
          put(record) {
            return runRequest(() => {
              const copy = cloneValue(record);
              const key = copy[storeDef.keyPath];
              storeDef.rows.set(String(key), copy);
              return key;
            });
          },
          get(key) {
            return runRequest(() => cloneValue(storeDef.rows.get(String(key))));
          },
          getAll() {
            return runRequest(() => [...storeDef.rows.values()].map(cloneValue));
          },
          delete(key) {
            return runRequest(() => {
              storeDef.rows.delete(String(key));
              return undefined;
            });
          },
          index(idxName) {
            const idxDef = storeDef.indexes.get(idxName);
            return {
              getAll(matchVal) {
                return runRequest(() => {
                  const kp = idxDef?.keyPath;
                  return [...storeDef.rows.values()]
                    .filter((r) => r && r[kp] === matchVal)
                    .map(cloneValue);
                });
              },
            };
          },
        });

        const db = {
          objectStoreNames: {
            contains: (s) => state.stores.has(s),
          },
          createObjectStore(s, { keyPath = 'id' } = {}) {
            const def = { keyPath, rows: new Map(), indexes: new Map() };
            state.stores.set(s, def);
            return makeStoreApi(def);
          },
          transaction(storeNames) {
            const names = Array.isArray(storeNames) ? storeNames : [storeNames];
            const tx = {
              oncomplete: null,
              onabort: null,
              onerror: null,
              aborted: false,
              objectStore(s) {
                const def = state.stores.get(s);
                if (!def) throw new Error(`Missing object store ${s}`);
                return makeStoreApi(def);
              },
              abort() {
                tx.aborted = true;
                queueMicrotask(() => tx.onabort?.({ target: tx }));
              },
            };
            queueMicrotask(() => {
              setTimeout(() => {
                if (!tx.aborted) tx.oncomplete?.({ target: tx });
              }, 0);
            });
            return tx;
          },
        };

        req.result = db;
        if (isUpgrade) {
          state.version = version;
          req.onupgradeneeded?.({ target: req });
        }
        req.onsuccess?.({ target: req });
      });
      return req;
    },
  };
}

function getSqliteTableCounts(sqlite) {
  return {
    users: sqlite.prepare('SELECT COUNT(*) AS c FROM users').get().c,
    documents: sqlite.prepare('SELECT COUNT(*) AS c FROM documents').get().c,
    pages: sqlite.prepare('SELECT COUNT(*) AS c FROM pages').get().c,
    assets: sqlite.prepare('SELECT COUNT(*) AS c FROM assets').get().c,
    user_sessions: sqlite.prepare('SELECT COUNT(*) AS c FROM user_sessions').get().c,
    audit_logs: sqlite.prepare('SELECT COUNT(*) AS c FROM audit_logs').get().c,
  };
}

test('Stage 19.3 Part B1 — exact font preservation, descriptor matching, and missing-font metadata fidelity', () => {
  // Descriptor matching handles variable font weight ranges & style checks
  assert.equal(doesFontDescriptorMatch(
    { family: 'Acme Sans', weight: 600, style: 'normal' },
    { family: 'Acme Sans', weight: '400 700', style: 'normal' },
  ), true);
  assert.equal(doesFontDescriptorMatch(
    { family: 'Acme Sans', weight: 600, style: 'italic' },
    { family: 'Acme Sans', weight: '400 700', style: 'normal' },
  ), false);

  // preserveMissingFamily keeps unavailable brand family + records fallback + resolvedFontFamily
  const missingMap = mapCssFontFamily('"HF Display", Arial, sans-serif', [], {
    preserveMissingFamily: true,
    weight: 700,
    style: 'normal',
  });
  assert.equal(missingMap.fontFamily, 'HF Display');
  assert.equal(missingMap.isCustomFont, true);
  assert.equal(missingMap.missing, true);
  assert.equal(missingMap.missingReason, 'font_unavailable');
  assert.equal(missingMap.fallbackFontFamily, 'Arial');
  assert.ok(missingMap.declaredFontFamily.includes('HF Display'));

  // Weight mismatch against staged font triggers weight_or_style_mismatch
  const weightMismatch = mapCssFontFamily('"Brand Variable", sans-serif', ['Brand Variable'], {
    preserveMissingFamily: true,
    stagedFonts: [{ family: 'Brand Variable', weight: '400', style: 'normal' }],
    weight: 800,
    style: 'normal',
  });
  assert.equal(weightMismatch.fontFamily, 'Brand Variable');
  assert.equal(weightMismatch.missing, true);
  assert.equal(weightMismatch.missingReason, 'weight_or_style_mismatch');

  // Reconstruct Web to Frame document with 1 missing font heading & 1 healthy Inter body
  const capture = {
    finalUrl: 'https://typography.example.test/',
    pageTitle: 'Type Fidelity',
    pageBackgroundColor: '#FFFFFF',
    documentHeight: 600,
    rawDocumentHeight: 600,
    viewport: { id: 'desktop', label: 'Desktop (1440×900)', width: 1440, height: 900 },
    nodes: [
      {
        captureId: 'h1',
        parentCaptureId: '__ROOT__',
        tag: 'H1',
        rect: { x: 80, y: 60, width: 640, height: 72 },
        styles: {
          fontFamily: '"Missing Display", Georgia, serif',
          resolvedFontFamily: 'Missing Display',
          fontSize: '48px',
          fontWeight: '700',
          fontStyle: 'italic',
          lineHeight: '54px',
          letterSpacing: '-0.8px',
          fontVariationSettings: '"wght" 700, "opsz" 48',
          color: '#111827',
        },
        textRuns: [{ text: 'Missing Display Hero', rect: { x: 80, y: 60, width: 520, height: 54 } }],
      },
      {
        captureId: 'p1',
        parentCaptureId: '__ROOT__',
        tag: 'P',
        rect: { x: 80, y: 150, width: 560, height: 48 },
        styles: {
          fontFamily: 'Inter, sans-serif',
          resolvedFontFamily: 'Inter',
          fontSize: '16px',
          fontWeight: '400',
          fontStyle: 'normal',
          lineHeight: '24px',
          letterSpacing: '0px',
          color: '#374151',
        },
        textRuns: [{ text: 'Available Inter Paragraph', rect: { x: 80, y: 150, width: 220, height: 24 } }],
      },
    ],
  };

  const reconstructed = reconstructWebToFrameDocument({
    sourceUrl: 'https://typography.example.test/',
    desktopCapture: capture,
    assetIdByUrl: new Map(),
    failedAssetUrls: new Set(),
    importedFontFamilies: [],
    stagedFonts: [],
  });

  const engine = createDocumentEngine();
  engine.deserializeDocument(reconstructed.serializedSnapshot);
  const pageId = reconstructed.serializedSnapshot.document.activePageId;
  const nodes = engine.flattenNodeTree(pageId).map((e) => e.node);
  const headingNode = nodes.find((n) => n.type === NODE_TYPES.TEXT && n.text.characters.includes('Missing Display'));
  const bodyNode = nodes.find((n) => n.type === NODE_TYPES.TEXT && n.text.characters.includes('Available Inter'));

  assert.ok(headingNode);
  assert.equal(headingNode.text.fontFamily, 'Missing Display');
  assert.equal(headingNode.text.isCustomFont, true);
  assert.equal(headingNode.text.fontWeight, 700);
  assert.equal(headingNode.text.fontStyle, 'italic');
  assert.equal(headingNode.metadata.fontInfo.missing, true);
  assert.equal(headingNode.metadata.fontInfo.lineHeightPx, 54);
  assert.equal(headingNode.metadata.fontInfo.fontVariationSettings, '"wght" 700, "opsz" 48');
  assert.equal(headingNode.metadata.fontInfo.fallbackFontFamily, 'Georgia');

  assert.ok(bodyNode);
  assert.equal(bodyNode.text.fontFamily, 'Inter');
  assert.equal(bodyNode.metadata.fontInfo.missing, false);

  const docMissing = collectDocumentMissingFonts(engine, { documentId: reconstructed.serializedSnapshot.document.id });
  assert.equal(docMissing.length, 1);
  assert.equal(reconstructed.missingFonts.length, 1);
  assert.equal(docMissing[0].family, 'Missing Display');
  assert.equal(docMissing[0].weight, 700);
  assert.equal(docMissing[0].style, 'italic');
  assert.ok(docMissing[0].nodeIds.includes(headingNode.id));
});

test('Stage 19.3 Part B2 — descriptor-level missing font editing lock in textEditor and inspector', () => {
  registerCustomFontFamilies(['Locked Display', 'Loaded Custom']);
  const engine = createDocumentEngine();
  const doc = engine.createDocument({
    name: 'Missing Font Lock Test',
    metadata: {
      customFonts: [
        { assetId: 'ast_loaded', family: 'Loaded Custom', weight: '400', style: 'normal' },
      ],
    },
  });
  const page = engine.createPage(doc.id, { name: 'Page 1' });

  const wholeLockedNode = engine.createNode(page.id, {
    type: NODE_TYPES.TEXT,
    name: 'Missing Title',
    position: { x: 20, y: 20 },
    size: { width: 220, height: 48 },
    fills: [{ type: 'SOLID', visible: true, color: '#111111', opacity: 1 }],
    text: normalizeTextData({
      characters: 'Locked Headline',
      fontFamily: 'Missing Brand',
      isCustomFont: true,
      fontWeight: 700,
      fontStyle: 'italic',
      fontSize: 28,
    }, { allowCustomFont: true }),
  });

  const mixedNode = engine.createNode(page.id, {
    type: NODE_TYPES.TEXT,
    name: 'Mixed Node',
    position: { x: 20, y: 90 },
    size: { width: 260, height: 40 },
    fills: [{ type: 'SOLID', visible: true, color: '#111111', opacity: 1 }],
    text: normalizeTextData({
      characters: 'Brand Ready',
      fontFamily: 'Inter',
      fontSize: 18,
      runs: [
        { start: 0, end: 5, fontFamily: 'Missing Brand', isCustomFont: true, fontWeight: 700, color: '#FF0000' },
        { start: 5, end: 11, fontFamily: 'Inter', fontWeight: 400, color: '#111111' },
      ],
    }, { allowCustomFont: true }),
  });

  const healthyNode = engine.createNode(page.id, {
    type: NODE_TYPES.TEXT,
    name: 'Healthy Node',
    position: { x: 20, y: 150 },
    size: { width: 200, height: 32 },
    fills: [{ type: 'SOLID', visible: true, color: '#222222', opacity: 1 }],
    text: normalizeTextData({ characters: 'Fully Editable', fontFamily: 'Loaded Custom', isCustomFont: true }),
  });

  // Font status check handles failed FontFace status even if present in customFonts metadata
  const failedStatusCheck = isFontDescriptorAvailable(
    { family: 'Loaded Custom', weight: 400, style: 'normal' },
    [{ assetId: 'ast_loaded', family: 'Loaded Custom', weight: '400', style: 'normal' }],
    { getDescriptorStatus: () => 'failed' },
  );
  assert.equal(failedStatusCheck.available, false);
  assert.equal(failedStatusCheck.status, 'failed');

  // Mixed-run descriptor detection isolates missing vs healthy ranges
  const mixedWhole = getTextNodeMissingFonts(mixedNode, doc.metadata.customFonts);
  assert.equal(mixedWhole.locked, true);
  assert.deepEqual(mixedWhole.affectedRunIndices, [0]);
  assert.equal(getTextRangeMissingFonts(mixedNode, 0, 5, doc.metadata.customFonts).locked, true);
  assert.equal(getTextRangeMissingFonts(mixedNode, 5, 11, doc.metadata.customFonts).locked, false);

  // textEditor blocks whole-locked node and protects missing run inside mixed node
  const bus = createEventBus();
  const blockedEvents = [];
  bus.on('inspector:missing-font-blocked', (payload) => blockedEvents.push(payload));

  let selectedIds = [wholeLockedNode.id];
  const selectionEngine = {
    isSelected: (id) => selectedIds.includes(id),
    select: (id) => { selectedIds = [id]; bus.emit('selection:select', { selectedIds }); },
    selectMultiple: (ids) => { selectedIds = [...ids]; },
    clear: () => { selectedIds = []; },
    getSelectedNodeIds: () => [...selectedIds],
    getSelectedNodes: () => selectedIds.map((id) => engine.getNode(id)).filter(Boolean),
  };

  const fakeInput = createMockElement('textarea');
  const fakeOverlay = createMockElement('div', { hidden: true });
  const textEditor = createTextEditor({
    state: { engine, documentId: doc.id, activePageId: page.id, historyManager: null },
    bus,
    canvasEngine: {
      getCamera: () => ({ x: 0, y: 0, zoom: 1 }),
      documentToViewport: (p) => p,
      setEditingTextNodeId() {},
      requestRender() {},
    },
    selectionEngine,
    overlayEl: fakeOverlay,
    inputEl: fakeInput,
    textOps: {
      computeTextLayout,
      createCanvasTextMeasurer,
      deriveTextLayerName,
      getNodeTextData,
      getTextNodeMissingFonts,
      getTextRangeMissingFonts,
      hexToRgba,
      normalizeTextRuns,
      resolveFontStack,
      resolveTextFill,
      splitTextSliceIntoStyledSegments,
      updateTextCharacters,
    },
  });

  // Whole-locked node refuses startEditing
  assert.equal(textEditor.startEditing(wholeLockedNode.id), false);
  assert.equal(blockedEvents.length, 1);
  assert.equal(blockedEvents[0].missingDescriptors[0].family, 'Missing Brand');

  // Partially locked mixed node opens in healthy region, blocks beforeinput on missing range, allows edit in healthy range
  selectedIds = [mixedNode.id];
  assert.equal(textEditor.startEditing(mixedNode.id), true);
  fakeInput.setSelectionRange(1, 3);
  let prevented = false;
  fakeInput.dispatchEvent({
    type: 'beforeinput',
    inputType: 'insertText',
    preventDefault() { prevented = true; },
  });
  assert.equal(prevented, true, 'beforeinput inside missing-font run must be prevented');

  // Simulated direct value mutation overlapping missing range is rolled back by onInput diff guard
  fakeInput.value = 'Xrand Ready';
  fakeInput.dispatchEvent({ type: 'input' });
  assert.equal(engine.getNode(mixedNode.id).text.characters, 'Brand Ready');
  assert.equal(fakeInput.value, 'Brand Ready');

  // Editing healthy range (" Ready" -> " Ready!") succeeds cleanly
  fakeInput.setSelectionRange(11, 11);
  let healthyPrevented = false;
  fakeInput.dispatchEvent({
    type: 'beforeinput',
    inputType: 'insertText',
    preventDefault() { healthyPrevented = true; },
  });
  assert.equal(healthyPrevented, false);
  fakeInput.value = 'Brand Ready!';
  fakeInput.dispatchEvent({ type: 'input' });
  assert.equal(engine.getNode(mixedNode.id).text.characters, 'Brand Ready!');
  textEditor.commitEdit();

  // Inspector UI disables typography + fillColor/fillOpacity for locked node while leaving geometry & stroke editable
  const mockDom = createInspectorMockDom();
  try {
    const state = {
      engine,
      documentId: doc.id,
      activePageId: page.id,
      selectionEngine,
      selectedNodeIds: [wholeLockedNode.id],
      textEditor: null,
      isReadOnly: false,
    };
    selectedIds = [wholeLockedNode.id];

    const openFontEvents = [];
    bus.on('action:open-font-manager', (payload) => openFontEvents.push(payload));

    const inspector = initInspector({
      state,
      bus,
      propertyOps: {
        MIXED_VALUE: '__mixed__',
        MIXED_RUN_STYLE,
        applyPropertyUpdate,
        capturePropertySnapshot,
        computeScrubbedValue,
        formatPropertyNumber,
        getPrimaryStroke,
        getSharedPropertyState,
        getSharedPropertyStates,
        getStyleStateForRange,
        getTextNodeMissingFonts,
        getTextRangeMissingFonts,
        restorePropertySnapshot,
        updateTextRangeStyle,
      },
      historyOps: {
        HISTORY_COMMAND_TYPES,
        captureNodePatchSnapshots,
        capturePagePatchSnapshot,
        convertPropertySnapshotToPatches,
        recordNodePatchIfChanged,
        recordPagePatchIfChanged,
      },
    });

    const bannerEl = mockDom.registry.get('[data-missing-font-panel]');
    const summaryEl = mockDom.registry.get('[data-missing-font-summary]');
    const fontFamilySel = mockDom.registry.get('[data-prop-select="font-family"]');
    const fontSizeInput = mockDom.registry.get('[data-prop-input="font-size"]');
    const fillOpacityInput = mockDom.registry.get('[data-prop-input="fill-opacity"]');
    const xInput = mockDom.registry.get('[data-prop-input="x"]');
    const yInput = mockDom.registry.get('[data-prop-input="y"]');
    const wInput = mockDom.registry.get('[data-prop-input="w"]');
    const hInput = mockDom.registry.get('[data-prop-input="h"]');
    const rotationInput = mockDom.registry.get('[data-prop-input="rotation"]');
    const opacityInput = mockDom.registry.get('[data-prop-input="opacity"]');
    const importBtn = mockDom.registry.get('[data-action="import-missing-font"]');

    assert.equal(bannerEl.hidden, false);
    assert.ok(summaryEl.textContent.includes('Missing Brand'));
    assert.equal(fontFamilySel.disabled, true);
    assert.equal(fontSizeInput.disabled, true);
    assert.equal(fillOpacityInput.disabled, true);
    assert.equal(mockDom.fillControl._hexInput.disabled, true);

    // Transform geometry and overall opacity remain unlocked
    assert.equal(xInput.disabled, false);
    assert.equal(yInput.disabled, false);
    assert.equal(wInput.disabled, false);
    assert.equal(hInput.disabled, false);
    assert.equal(rotationInput.disabled, false);
    assert.equal(opacityInput.disabled, false);

    // Clicking Import Missing Font emits prefill descriptor
    importBtn.dispatchEvent({ type: 'click' });
    assert.equal(openFontEvents.length, 1);
    assert.equal(openFontEvents[0].family, 'Missing Brand');
    assert.equal(openFontEvents[0].weight, 700);
    assert.equal(openFontEvents[0].style, 'italic');

    // Selecting healthy node immediately unlocks all controls and hides missing font banner
    selectedIds = [healthyNode.id];
    bus.emit('selection:changed', { selectedIds });
    assert.equal(bannerEl.hidden, true);
    assert.equal(fontFamilySel.disabled, false);
    assert.equal(fontSizeInput.disabled, false);
    assert.equal(mockDom.fillControl._hexInput.disabled, false);

    // Installing Missing Brand font unlocks wholeLockedNode immediately on fonts:updated
    selectedIds = [wholeLockedNode.id];
    bus.emit('selection:changed', { selectedIds });
    assert.equal(fontSizeInput.disabled, true);

    const updatedDoc = engine.getDocument(doc.id);
    engine.updateDocument(doc.id, {
      metadata: {
        ...updatedDoc.metadata,
        customFonts: [
          ...updatedDoc.metadata.customFonts,
          { assetId: 'ast_missing_now_loaded', family: 'Missing Brand', weight: '700', style: 'italic' },
        ],
      },
    });
    bus.emit('fonts:updated');
    assert.equal(bannerEl.hidden, true);
    assert.equal(fontSizeInput.disabled, false);
    assert.equal(textEditor.startEditing(wholeLockedNode.id), true);
    textEditor.cancelEdit();
    inspector.destroy();
  } finally {
    textEditor.destroy();
    mockDom.restore();
  }
});

test('Stage 19.3 Part C — Demo IndexedDB multi-doc CRUD, SHA-256 font/image storage, in-use delete protection, and portable .hf-frame.json security', async () => {
  const engine = createDocumentEngine();
  const makeSnapshot = ({ id, title }) => {
    const e = createDocumentEngine();
    const d = e.createDocument({ id, name: title });
    e.createPage(d.id, { name: 'Page 1' });
    return JSON.parse(e.serializeDocument(d.id));
  };

  const store = createDemoIndexedDbStore({
    indexedDB: createInMemoryIndexedDbFactory(),
    cryptoSubtle: webcrypto.subtle,
    dbName: 'hf-frame-demo-test',
  });

  // Starter creation & persistence
  const starter = await store.ensureStarterDocument({ snapshotFactory: makeSnapshot, starterTitle: 'HF Frame Demo' });
  assert.equal(starter.id, 'demo-workspace-1');
  assert.equal(starter.title, 'HF Frame Demo');

  // Create, duplicate, rename, list
  const doc2 = await store.createBlankDocument({ title: 'Landing Draft', snapshotFactory: makeSnapshot });
  const dup = await store.duplicateDocument(doc2.id);
  assert.ok(dup.title.includes('(Copy)'));
  const renamed = await store.renameDocument(dup.id, 'Renamed Demo');
  assert.equal(renamed.title, 'Renamed Demo');
  const allDocs = await store.listDocuments();
  assert.equal(allDocs.length, 3);

  // Image asset validation & SHA-256 deduplication
  assert.equal(detectImageMimeFromBytesClient(SAMPLE_PNG), 'image/png');
  assert.equal(detectImageMimeFromBytesClient(SAMPLE_SVG), 'image/svg+xml');
  const img1 = await store.putImageAsset(renamed.id, {
    fileName: 'hero.png',
    mimeType: 'image/png',
    bytes: SAMPLE_PNG,
    width: 320,
    height: 180,
  });
  assert.equal(img1.deduplicated, false);
  const imgDup = await store.putImageAsset(renamed.id, {
    fileName: 'hero-copy.png',
    mimeType: 'image/png',
    bytes: SAMPLE_PNG,
  });
  assert.equal(imgDup.deduplicated, true);
  assert.equal(imgDup.asset.id, img1.asset.id);

  await assert.rejects(
    () => store.putImageAsset(renamed.id, { fileName: 'fake.png', mimeType: 'image/png', bytes: SAMPLE_SVG }),
    (err) => err instanceof DemoStorageError && err.code === 'ASSET_MIME_MISMATCH',
  );

  // Custom font upload, SHA-256 dedup weight range merge, and in-use protection
  assert.equal(detectFontMimeFromBytesClient(SAMPLE_WOFF2_A), 'font/woff2');
  assert.equal(detectFontMimeFromBytesClient(SAMPLE_TTF), 'font/ttf');
  assert.equal(sanitizeFontFamilyName('"Bad;Font"'), 'Bad Font');

  const fontRes = await store.putFontAsset(renamed.id, {
    fileName: 'Acme-Regular.woff2',
    family: 'Acme Demo',
    weight: '400',
    style: 'normal',
    bytes: SAMPLE_WOFF2_A,
  });
  assert.equal(fontRes.deduplicated, false);
  const fontDup = await store.putFontAsset(renamed.id, {
    fileName: 'Acme-SemiBold.woff2',
    family: 'Acme Demo',
    weight: '600',
    style: 'normal',
    bytes: SAMPLE_WOFF2_A,
  });
  assert.equal(fontDup.deduplicated, true);
  assert.equal(fontDup.font.weight, '400 600');

  // Attach TEXT node referencing 'Acme Demo' -> removeFont must reject with ASSET_IN_USE
  const loadedDoc = await store.getDocument(renamed.id);
  loadedDoc.snapshot.nodes = loadedDoc.snapshot.nodes || [];
  const pId = loadedDoc.snapshot.pages[0].id;
  loadedDoc.snapshot.pages[0].rootNodeIds = ['n_demo_txt'];
  loadedDoc.snapshot.nodes.push({
    id: 'n_demo_txt',
    documentId: renamed.id,
    pageId: pId,
    parentId: null,
    childIds: [],
    type: 'TEXT',
    name: 'Title',
    visible: true,
    locked: false,
    opacity: 1,
    position: { x: 10, y: 10 },
    size: { width: 120, height: 32 },
    rotation: 0,
    fills: [{ type: 'SOLID', visible: true, color: '#FFFFFF', opacity: 1 }],
    strokes: [],
    effects: [],
    metadata: { text: 'Acme' },
    text: {
      characters: 'Acme',
      fontFamily: 'Acme Demo',
      isCustomFont: true,
      fontSize: 20,
      fontWeight: 400,
      fontStyle: 'normal',
      textAlign: 'left',
      verticalAlign: 'top',
      lineHeight: 1.25,
      letterSpacing: 0,
      paragraphSpacing: 0,
      textDecoration: 'none',
      textTransform: 'none',
      autoResize: 'width',
      runs: [],
    },
  });
  const savedDoc = await store.saveDocumentSnapshot(renamed.id, loadedDoc.snapshot);

  const fontList = await store.listFonts(renamed.id);
  assert.equal(fontList.custom[0].usedInDocument, true);
  await assert.rejects(
    () => store.removeFont(renamed.id, fontRes.font.assetId),
    (err) => err instanceof DemoStorageError && err.code === 'ASSET_IN_USE',
  );

  // Portable .hf-frame.json Export & Import round-trip
  await store.putImageAsset(savedDoc.id, { fileName: 'badge.svg', mimeType: 'image/svg+xml', bytes: SAMPLE_SVG });
  const latestSaved = await store.getDocument(savedDoc.id);
  const pkgPayload = await buildDemoPackagePayload({
    docRecord: latestSaved,
    assetRecords: await store.listAssetsByDoc(latestSaved.id),
    cryptoSubtle: webcrypto.subtle,
  });
  assert.equal(pkgPayload.format, DEMO_PACKAGE_FORMAT);
  assert.equal(pkgPayload.schemaVersion, DEMO_PACKAGE_SCHEMA_VERSION);
  assert.equal(pkgPayload.fonts.length, 1);
  assert.equal(pkgPayload.assets.length, 2);

  // Put malicious SVG payload check + checksum tamper check + unsafe URL sanitization
  const tamperedHashPkg = structuredClone(pkgPayload);
  tamperedHashPkg.assets[0].sha256 = '0'.repeat(64);
  await assert.rejects(
    () => validateAndPrepareDemoPackageImport(tamperedHashPkg, {
      validateSerializedDocument,
      cryptoSubtle: webcrypto.subtle,
    }),
    (err) => err instanceof DemoStorageError && err.code === 'PACKAGE_CORRUPT_HASH',
  );

  const evilSvgPkg = structuredClone(pkgPayload);
  evilSvgPkg.assets = [{
    assetId: 'ast_evil_svg',
    fileName: 'evil.svg',
    mimeType: 'image/svg+xml',
    dataBase64: BAD_SVG.toString('base64'),
  }];
  await assert.rejects(
    () => validateAndPrepareDemoPackageImport(evilSvgPkg, {
      validateSerializedDocument,
      cryptoSubtle: webcrypto.subtle,
    }),
    (err) => err instanceof DemoStorageError && err.code === 'INVALID_SVG_CONTENT',
  );

  // Clean import remaps IDs and sanitizes any javascript: URL strings inside metadata
  const safePkgWithUnsafeLink = structuredClone(pkgPayload);
  safePkgWithUnsafeLink.snapshot.nodes[0].metadata = {
    ...(safePkgWithUnsafeLink.snapshot.nodes[0].metadata || {}),
    externalUrl: 'javascript:alert(document.cookie)',
  };
  const prepared = await validateAndPrepareDemoPackageImport(JSON.stringify(safePkgWithUnsafeLink), {
    validateSerializedDocument,
    cryptoSubtle: webcrypto.subtle,
  });
  assert.notEqual(prepared.documentId, latestSaved.id);
  assert.equal(prepared.snapshot.nodes[0].metadata.externalUrl, '');
  const importedDoc = await store.importPreparedPackage(prepared, { setActive: true });
  const importedFonts = await store.listFonts(importedDoc.id);
  assert.equal(importedFonts.custom.length, 1);
  assert.equal(importedFonts.custom[0].family, 'Acme Demo');

  // Deleting all documents auto-creates a fallback blank document so workspace stays functional
  for (const d of await store.listDocuments()) {
    await store.deleteDocument(d.id, { snapshotFactory: makeSnapshot });
  }
  const afterDeleteDocs = await store.listDocuments();
  assert.equal(afterDeleteDocs.length, 1);
  assert.equal(afterDeleteDocs[0].title, 'HF Frame Demo');
});

test('Stage 19.3 Part C & D — public /demo/frame and /api/demo/web-to-frame/* security, CSP, visitor isolation & zero SQLite writes', async () => {
  await withIsolatedServer(async ({ baseUrl }) => {
    const admin = await bootstrapAdminClient(baseUrl);
    const { sqlite } = getDatabase();
    const countsBefore = getSqliteTableCounts(sqlite);

    // Public anonymous visitor hits `/` and `/demo/frame`
    const visitor = new TestHttpClient(baseUrl);
    const { res: landingRes, text: landingHtml } = await visitor.getHtml('/');
    assert.equal(landingRes.status, 200);
    assert.ok(landingHtml.includes('href="/demo/frame"'), 'Landing page must link to /demo/frame');

    const { res: demoRes, text: demoHtml } = await visitor.getHtml('/demo/frame');
    assert.equal(demoRes.status, 200);
    assert.ok(demoHtml.includes('data-stage="STAGE-10.5"'));
    assert.ok(demoHtml.includes('id="hf-frame-initial-document"'));
    assert.ok(demoHtml.includes('"isDemo":true'));
    assert.ok(demoHtml.includes('"storageMode":"demo"'));
    assert.ok(demoHtml.includes('data-field="demo-badge"'));
    assert.ok(!/\son[a-z]+\s*=/i.test(demoHtml), '/demo/frame must contain zero inline event handlers');
    assert.ok(!/\sstyle\s*=/i.test(demoHtml), '/demo/frame must contain zero inline style attributes');
    assert.ok(
      !/<script(?![^>]*\bsrc=)(?![^>]*\btype="application\/json")/i.test(demoHtml),
      '/demo/frame must contain zero executable inline <script> tags',
    );
    assert.match(demoRes.headers.get('content-security-policy') || '', /script-src 'self'/);

    // Status endpoint works without authentication
    const { res: statusRes, data: statusData } = await visitor.apiJson('/api/demo/web-to-frame/status');
    assert.equal(statusRes.status, 200);
    assert.equal(statusData.zeroAi, true);

    // CSRF required on POST /api/demo/web-to-frame/preview
    const noCsrfRes = await visitor.apiJson('/api/demo/web-to-frame/preview', {
      method: 'POST',
      csrfToken: '',
      json: { url: 'https://example.com' },
    });
    assert.equal(noCsrfRes.res.status, 403);

    // SSRF guard: localhost / private URLs strictly rejected over HTTP even in demo mode
    const ssrfRes = await visitor.apiJson('/api/demo/web-to-frame/preview', {
      method: 'POST',
      json: { url: 'http://127.0.0.1:8080/internal' },
    });
    assert.ok(ssrfRes.res.status === 400 || ssrfRes.res.status === 403, `Expected SSRF block status, got ${ssrfRes.res.status}`);

    // Another visitor without matching hf_demo_preview_tok gets 403
    const visitorB = new TestHttpClient(baseUrl);
    await visitorB.getHtml('/demo/frame');
    const crossPackageRes = await visitorB.apiJson('/api/demo/web-to-frame/package', {
      method: 'POST',
      json: { previewId: 'wtfp_nonexistent' },
    });
    assert.equal(crossPackageRes.res.status, 403);
    assert.equal(crossPackageRes.data.code, 'DEMO_VISITOR_TOKEN_INVALID');

    // Confirm SQLite DB had zero writes from all demo page + status + CSRF/SSRF requests
    const countsAfter = getSqliteTableCounts(sqlite);
    assert.deepEqual(countsAfter, countsBefore, 'Public demo routes must perform ZERO SQLite writes');

    // Admin reference ensures standard authenticated baseline unaffected
    const { res: filesRes } = await admin.getHtml('/files');
    assert.equal(filesRes.status, 200);
  });
});

test('Stage 19.3 Part E — real local headless Chromium Web to Frame capture, typography fidelity, and Demo package extraction', async (t) => {
  const browser = detectBrowserAvailability();
  if (!browser.available) {
    t.skip(`Chromium unavailable: ${browser.reason}`);
    return;
  }

  clearAllWebToFramePreviewSessions();
  const fixtureHtml = `<!DOCTYPE html>
  <html lang="en">
  <head>
    <meta charset="utf-8" />
    <title>Stage 19.3 Typography Fixture</title>
    <style>
      body { margin: 0; padding: 0; background: #0f172a; font-family: Arial, sans-serif; color: #f8fafc; }
      header { display: flex; justify-content: space-between; align-items: center; padding: 20px 48px; background: #1e293b; }
      nav a { font-family: 'Courier New', monospace; font-size: 14px; font-weight: 700; letter-spacing: 0.6px; color: #93c5fd; margin-left: 20px; text-decoration: none; }
      main { padding: 48px; max-width: 960px; }
      h1 { font-family: 'Acme Fixture Display', Georgia, serif; font-size: 44px; font-weight: 700; font-style: italic; line-height: 52px; letter-spacing: -0.5px; margin: 0 0 18px 0; }
      p.lead { font-family: Georgia, serif; font-size: 18px; font-weight: 400; line-height: 28px; color: #cbd5e1; margin: 0; }
    </style>
  </head>
  <body>
    <header>
      <span>HF Brand</span>
      <nav><a href="#one">Docs</a><a href="#two">Demo</a></nav>
    </header>
    <main>
      <h1>Editorial Typography Benchmark</h1>
      <p class="lead">Deterministic layout and exact font metadata preservation across desktop and mobile viewports.</p>
    </main>
  </body>
  </html>`;

  const fixtureServer = http.createServer((req, res) => {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(fixtureHtml);
  });
  await new Promise((resolve) => fixtureServer.listen(0, '127.0.0.1', resolve));
  const port = fixtureServer.address().port;

  await withIsolatedServer(async () => {
    try {
      const { sqlite } = getDatabase();
      const countsBefore = getSqliteTableCounts(sqlite);

      const visitorId = 'dv_stage193-test-visitor-01';
      const preview = await createWebToFramePreview({
        userId: `demo:${visitorId}`,
        url: `http://127.0.0.1:${port}/`,
        viewports: ['desktop', 'mobile'],
        allowLocalTestUrls: true,
        isDemo: true,
      });

      assert.equal(preview.sourceUrl, `http://127.0.0.1:${port}/`);
      assert.equal(preview.pagesSummary.length, 2);
      assert.ok(preview.totals.textCount >= 4);
      assert.ok(
        (preview.assets || []).every((a) => String(a.previewUrl || '').includes('/api/demo/web-to-frame/previews/')),
        'demo preview asset URLs must target /api/demo/web-to-frame/previews/*',
      );

      // Server-side SQLite confirm endpoint must reject demo: visitor keys
      assert.throws(
        () => confirmWebToFrameImport({
          userId: `demo:${visitorId}`,
          previewId: preview.previewId,
          mode: 'new-document',
        }),
        (err) => err?.status === 403 && err?.code === 'DEMO_SERVER_WRITE_BLOCKED',
      );

      // Package into self-contained Demo Workspace JSON payload without touching SQLite
      const pkg = createDemoWebToFramePackage({
        visitorId,
        previewId: preview.previewId,
      });
      assert.equal(pkg.mode, 'demo-package');
      assert.equal(pkg.importedPagesNodes.length, 2);
      const schemaCheck = validateSerializedDocument(pkg.snapshot);
      assert.equal(schemaCheck.valid, true);

      const reconEngine = createDocumentEngine();
      reconEngine.deserializeDocument(pkg.snapshot);
      const desktopPage = pkg.snapshot.pages[0];
      const desktopNodes = reconEngine.flattenNodeTree(desktopPage.id).map((e) => e.node);

      const h1Node = desktopNodes.find((n) => n.type === NODE_TYPES.TEXT && n.text.characters.includes('Editorial Typography Benchmark'));
      const leadNode = desktopNodes.find((n) => n.type === NODE_TYPES.TEXT && n.text.characters.includes('Deterministic layout'));
      assert.ok(h1Node, 'Headline node must be reconstructed');
      assert.ok(leadNode, 'Lead paragraph node must be reconstructed');

      // Exact typography preservation: missing unavailable custom family retained + Georgia fallback recorded
      assert.equal(h1Node.text.fontFamily, 'Acme Fixture Display');
      assert.equal(h1Node.text.fontWeight, 700);
      assert.equal(h1Node.text.fontStyle, 'italic');
      assert.equal(h1Node.text.fontSize, 44);
      assert.equal(h1Node.metadata.fontInfo.missing, true);
      assert.equal(h1Node.metadata.fontInfo.lineHeightPx, 52);

      // Healthy paragraph node has Georgia & valid bounding box strictly below heading
      assert.equal(leadNode.text.fontFamily, 'Georgia');
      assert.equal(leadNode.metadata.fontInfo.missing, false);
      assert.ok(h1Node.size.width > 100 && h1Node.size.height > 30);
      assert.ok(leadNode.position.y >= h1Node.position.y + 40, 'Paragraph must sit below heading without overlap');

      assert.ok(
        pkg.missingFonts.some((m) => m.family === 'Acme Fixture Display' && m.weight === 700 && m.style === 'italic'),
        'Document missingFonts summary must report Acme Fixture Display (700 italic)',
      );

      // Zero SQLite writes occurred during capture or demo packaging
      const countsAfter = getSqliteTableCounts(sqlite);
      assert.deepEqual(countsAfter, countsBefore, 'Demo capture and packaging must never write to SQLite');
    } finally {
      clearAllWebToFramePreviewSessions();
      await new Promise((resolve) => fixtureServer.close(resolve));
    }
  });
});
