import assert from 'node:assert/strict';
import fs from 'node:fs';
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
  buildHandoffBundle,
  computeDevMeasurements,
  createHistoryManager,
  createInstanceFromComponent,
  createSelectionEngine,
  extractDesignTokens,
  extractNodeInspection,
  formatTokensCss,
  generateCssCode,
  generateEjsCode,
  generateHtmlCode,
  packageHandoffBundleAsZip,
  parseZipArchive,
  sanitizeHandoffUrl,
  setInstanceOverride,
} = await import('../packages/editor-core/src/index.js');
const { createEventBus } = await import('../apps/web/public/js/core/eventBus.js');
const {
  buildEditorModeUrl,
  initModeController,
  parseEditorModeFromSearch,
} = await import('../apps/web/public/js/core/modeController.js');
const { copyTextToClipboard } = await import('../apps/web/public/js/core/clipboardCopy.js');
const { initKeyboardShortcuts } = await import('../apps/web/public/js/core/keyboard.js');
const { initLayersPanel } = await import('../apps/web/public/js/components/layersPanel.js');
const { initPagesPanel } = await import('../apps/web/public/js/components/pagesPanel.js');
const { createProject } = await import('../apps/server/src/services/projectService.js');
const { updateShareSettingsForOwner } = await import('../apps/server/src/services/shareService.js');
const { uploadProjectAsset } = await import('../apps/server/src/services/assetService.js');
const {
  TestHttpClient,
  bootstrapAdminClient,
  createAuthenticatedEditorProject,
  withIsolatedServer,
} = await import('./helpers/testServer.js');

function createDocWithPage(name = 'Test Doc') {
  const engine = createDocumentEngine();
  const docRecord = engine.createDocument({ name });
  const page = engine.createPage(docRecord.id, { name: 'Page 1', setActive: true });
  return { engine, docRecord, page };
}

const TINY_PNG_BASE64 = 'iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAYAAABytg0kAAAAFElEQVR42mP8z8BQzwAEjDAGMDAAX8wFA2n972kAAAAASUVORK5CYII=';

function createMockModeDom() {
  const classes = new Set();
  const makeNode = (dataset = {}, tag = 'DIV') => {
    const attrs = new Map();
    const listeners = new Map();
    const children = [];
    const node = {
      tagName: tag,
      hidden: false,
      disabled: false,
      draggable: false,
      value: '',
      textContent: '',
      dataset: { ...dataset },
      style: {},
      children,
      classList: {
        add: (...c) => c.forEach((x) => classes.add(x)),
        remove: (...c) => c.forEach((x) => classes.delete(x)),
        toggle: (c, f) => {
          const on = f === undefined ? !classes.has(c) : Boolean(f);
          if (on) classes.add(c); else classes.delete(c);
          return on;
        },
        contains: (c) => classes.has(c),
      },
      setAttribute: (k, v) => attrs.set(k, String(v)),
      getAttribute: (k) => (attrs.has(k) ? attrs.get(k) : null),
      removeAttribute: (k) => attrs.delete(k),
      appendChild: (c) => { children.push(c); return c; },
      replaceChildren: (...items) => { children.length = 0; children.push(...items); },
      querySelector: () => null,
      querySelectorAll: () => [],
      closest: () => null,
      addEventListener: (type, fn) => {
        if (!listeners.has(type)) listeners.set(type, []);
        listeners.get(type).push(fn);
      },
      removeEventListener: (type, fn) => {
        if (!listeners.has(type)) return;
        listeners.set(type, listeners.get(type).filter((f) => f !== fn));
      },
      dispatch(type, extra = {}) {
        for (const fn of listeners.get(type) || []) {
          fn({ currentTarget: node, target: node, preventDefault() {}, stopPropagation() {}, ...extra });
        }
      },
    };
    return node;
  };

  const appRoot = makeNode();
  const btnDesign = makeNode({ bottomMode: 'design' }, 'BUTTON');
  const btnDev = makeNode({ bottomMode: 'dev' }, 'BUTTON');
  const inspectorTabs = makeNode({ tabGroup: 'inspector' });
  const designPanel = makeNode({ inspectorPanel: 'design' });
  const prototypePanel = makeNode({ inspectorPanel: 'prototype' });
  const devPanel = makeNode({ inspectorPanel: 'dev' });
  const devBadge = makeNode({ devHeaderBadge: '' });

  const doc = {
    querySelector(sel) {
      if (sel === '.hf-fig-app') return appRoot;
      if (sel === '[data-tab-group="inspector"]') return inspectorTabs;
      if (sel === '[data-inspector-panel="design"]') return designPanel;
      if (sel === '[data-inspector-panel="prototype"]') return prototypePanel;
      if (sel === '[data-inspector-panel="dev"]') return devPanel;
      if (sel === '[data-dev-header-badge]') return devBadge;
      if (sel === '#right-inspector-panel .panel-header [data-tabs]') return inspectorTabs;
      return null;
    },
    querySelectorAll(sel) {
      if (sel === '[data-bottom-mode]') return [btnDesign, btnDev];
      return [];
    },
  };

  return { appRoot, btnDesign, btnDev, inspectorTabs, designPanel, prototypePanel, devPanel, devBadge, doc };
}

test('Stage 18.1 — Mode Switching, URL/History Fidelity, State Preservation & Mutation Guards', () => {
  assert.equal(parseEditorModeFromSearch(''), 'design');
  assert.equal(parseEditorModeFromSearch('?m=design'), 'design');
  assert.equal(parseEditorModeFromSearch('?m=dev'), 'dev');
  assert.equal(parseEditorModeFromSearch('?foo=1&m=DEV'), 'dev');

  assert.equal(
    buildEditorModeUrl('http://localhost/files/frame/abc-123?from=%2Ffiles&foo=bar#anchor-1', 'dev'),
    '/files/frame/abc-123?from=%2Ffiles&foo=bar&m=dev#anchor-1',
  );
  assert.equal(
    buildEditorModeUrl('http://localhost/files/frame/abc-123?from=%2Ffiles&m=dev#anchor-1', 'design'),
    '/files/frame/abc-123?from=%2Ffiles#anchor-1',
  );

  const { engine, docRecord, page } = createDocWithPage('Handoff Doc');
  const frame = engine.createNode(page.id, {
    type: NODE_TYPES.FRAME,
    name: 'Card',
    position: { x: 40, y: 50 },
    size: { width: 300, height: 180 },
  });

  const historyManager = createHistoryManager({ maxEntries: 50 });
  const selectionEngine = createSelectionEngine({ documentEngine: engine, historyManager });
  selectionEngine.select(frame.id);
  const bus = createEventBus();

  let historyEvents = 0;
  bus.on('history:changed', () => { historyEvents += 1; });

  const camera = { x: 120, y: 80, zoom: 1.5 };
  const state = {
    engine,
    documentId: docRecord.id,
    historyManager,
    selectionEngine,
    canvasEngine: { getCamera: () => camera },
    activeInspectorTab: 'design',
    activeEditorMode: 'design',
    activeBottomMode: 'design',
    activeTool: 'move',
    isReadOnly: false,
    expandedIds: new Set(),
  };

  const dom = createMockModeDom();
  const pushedUrls = [];
  const winListeners = new Map();
  const win = {
    location: {
      href: 'http://localhost/files/frame/abc-123?from=%2Ffiles#frag',
      pathname: '/files/frame/abc-123',
      search: '?from=%2Ffiles',
      hash: '#frag',
    },
    history: {
      pushState(_s, _t, url) {
        pushedUrls.push(url);
        const parsed = new URL(url, 'http://localhost');
        win.location.href = parsed.href;
        win.location.pathname = parsed.pathname;
        win.location.search = parsed.search;
        win.location.hash = parsed.hash;
      },
    },
    addEventListener(type, fn) {
      if (!winListeners.has(type)) winListeners.set(type, []);
      winListeners.get(type).push(fn);
    },
    removeEventListener(type, fn) {
      if (!winListeners.has(type)) return;
      winListeners.set(type, winListeners.get(type).filter((f) => f !== fn));
    },
  };

  const ctrl = initModeController({ state, bus, win, doc: dom.doc });
  assert.equal(ctrl.getMode(), 'design');
  assert.equal(dom.devPanel.hidden, true);
  assert.equal(dom.designPanel.hidden, false);

  // Switch Design -> Dev
  dom.btnDev.dispatch('click');
  assert.equal(ctrl.getMode(), 'dev');
  assert.equal(pushedUrls.length, 1);
  assert.equal(pushedUrls[0], '/files/frame/abc-123?from=%2Ffiles&m=dev#frag');
  assert.equal(dom.devPanel.hidden, false);
  assert.equal(dom.designPanel.hidden, true);
  assert.equal(dom.devBadge.hidden, false);

  // Clicking Dev again must NOT push duplicate history entries
  dom.btnDev.dispatch('click');
  assert.equal(pushedUrls.length, 1);

  // Browser Back (popstate) returns to Design without pushing history
  win.location.search = '?from=%2Ffiles';
  win.location.href = 'http://localhost/files/frame/abc-123?from=%2Ffiles#frag';
  for (const fn of winListeners.get('popstate') || []) fn({});
  assert.equal(ctrl.getMode(), 'design');
  assert.equal(pushedUrls.length, 1);

  // Switch back to Dev and verify preservation + zero mutations
  ctrl.setMode('dev');
  assert.equal(state.documentId, docRecord.id);
  assert.equal(engine.getDocument(docRecord.id).activePageId, page.id);
  assert.deepEqual(selectionEngine.getSelectedNodeIds(), [frame.id]);
  assert.deepEqual(state.canvasEngine.getCamera(), { x: 120, y: 80, zoom: 1.5 });
  assert.equal(state.isReadOnly, false);
  assert.equal(historyEvents, 0);

  // Verify keyboard & layer/page mutation guards while in Dev Mode
  let createdPageEvent = 0;
  bus.on('tool:select', ({ tool }) => {
    if (tool === 'rect') createdPageEvent += 1;
  });
  const prevWindow = globalThis.window;
  globalThis.window = win;
  try {
    initKeyboardShortcuts({ state, bus });
    const dispatchKey = (key) => {
      for (const fn of winListeners.get('keydown') || []) {
        fn({ key, code: key, preventDefault() {}, stopPropagation() {}, target: null });
      }
    };
    const deletedBefore = engine.getNode(frame.id);
    assert.ok(deletedBefore);
    dispatchKey('r');
    dispatchKey('Delete');
    dispatchKey('ArrowRight');
    assert.equal(createdPageEvent, 0);
    assert.equal(engine.getNode(frame.id).position.x, 40);
  } finally {
    if (prevWindow === undefined) delete globalThis.window;
    else globalThis.window = prevWindow;
  }

  ctrl.destroy();
});

test('Stage 18.2 — Inspector Accuracy, Instance Resolution & Empty/Mixed Handling', () => {
  const { engine, docRecord, page } = createDocWithPage('Inspect Doc');

  const comp = engine.createNode(page.id, {
    type: NODE_TYPES.COMPONENT,
    name: 'Primary Button',
    componentId: 'cmp_primary_btn',
    position: { x: 20, y: 20 },
    size: { width: 140, height: 44 },
    fills: [{ type: 'SOLID', color: '#356AE6', opacity: 1, visible: true }],
    strokes: [{ type: 'SOLID', color: '#1E40AF', width: 2, opacity: 1, visible: true }],
    metadata: {
      cornerRadius: 8,
      layoutMode: 'HORIZONTAL',
      itemSpacing: 10,
      padding: { top: 8, right: 16, bottom: 8, left: 16 },
      semanticRole: 'button',
    },
  });
  const labelChild = engine.createNode(page.id, {
    type: NODE_TYPES.TEXT,
    parentId: comp.id,
    name: 'Label',
    position: { x: 16, y: 10 },
    size: { width: 100, height: 24 },
    text: {
      characters: 'Save Changes',
      fontSize: 16,
      fontWeight: 600,
      lineHeight: 1.4,
      letterSpacing: 0.5,
    },
    fills: [{ type: 'SOLID', color: '#FFFFFF', opacity: 1, visible: true }],
  });
  const instRes = createInstanceFromComponent({
    documentEngine: engine,
    componentId: comp.componentId,
    pageId: page.id,
    position: { x: 220, y: 40 },
  });
  const inst = instRes.instance;
  setInstanceOverride({
    documentEngine: engine,
    instanceId: inst.id,
    path: `child:${labelChild.id}`,
    patch: { text: { characters: 'Deploy Now' } },
  });

  // Empty selection -> page inspection
  const emptyInspect = extractNodeInspection(engine, docRecord.id, page.id, []);
  assert.equal(emptyInspect.mode, 'empty');
  assert.ok(emptyInspect.sections.appearance.some((r) => r.label === 'Page Background'));

  // Instance selection -> resolves main component appearance & overrides read-only without fabricating unsupported margin
  const instInspect = extractNodeInspection(engine, docRecord.id, page.id, [inst.id]);
  assert.equal(instInspect.mode, 'single');
  assert.equal(instInspect.nodeType, 'INSTANCE');
  assert.equal(instInspect.sections.layout.some((r) => r.label === 'Margin'), false);
  assert.equal(instInspect.sections.layout.find((r) => r.label === 'Gap')?.value, '10px');
  assert.equal(instInspect.sections.layout.find((r) => r.label === 'Padding')?.value, '8px 16px 8px 16px');
  assert.equal(instInspect.sections.appearance.find((r) => r.label === 'Border')?.value, '2px solid #1E40AF');
  assert.ok(instInspect.sections.other.find((r) => r.label === 'Instance Of')?.value.includes('Primary Button'));

  // Text node typography inspection
  const textInspect = extractNodeInspection(engine, docRecord.id, page.id, [labelChild.id]);
  assert.equal(textInspect.sections.typography.find((r) => r.label === 'Font Size')?.value, '16px');
  assert.equal(textInspect.sections.typography.find((r) => r.label === 'Font Weight')?.value, '600');
  assert.equal(textInspect.sections.typography.find((r) => r.label === 'Letter Spacing')?.value, '0.5px');

  // Multi-selection Mixed handling
  const multiInspect = extractNodeInspection(engine, docRecord.id, page.id, [comp.id, inst.id]);
  assert.equal(multiInspect.mode, 'multi');
  assert.equal(multiInspect.sections.layout.find((r) => r.label === 'X')?.value, 'Mixed');
  assert.equal(multiInspect.sections.layout.find((r) => r.label === 'Width')?.value, '140px');
});

test('Stage 18.3 — Geometry Measurements (Parent Insets, Sibling Gaps & Alignments)', () => {
  const { engine, docRecord, page } = createDocWithPage('Measure Doc');

  const container = engine.createNode(page.id, {
    type: NODE_TYPES.FRAME,
    name: 'Container',
    position: { x: 100, y: 100 },
    size: { width: 400, height: 300 },
  });
  const childA = engine.createNode(page.id, {
    type: NODE_TYPES.RECTANGLE,
    parentId: container.id,
    name: 'Left Box',
    position: { x: 120, y: 140 },
    size: { width: 80, height: 60 },
  });
  const childB = engine.createNode(page.id, {
    type: NODE_TYPES.RECTANGLE,
    parentId: container.id,
    name: 'Right Box',
    position: { x: 240, y: 140 },
    size: { width: 100, height: 60 },
  });

  const m = computeDevMeasurements(engine, page.id, [childA.id]);
  assert.equal(m.hasSelection, true);
  assert.deepEqual(m.selectionBounds, { x: 120, y: 140, width: 80, height: 60 });
  assert.deepEqual(m.parentDistances, {
    parentId: container.id,
    parentName: 'Container',
    left: 20,
    top: 40,
    right: 300,
    bottom: 200,
  });
  const rightGap = m.siblingDistances.find((g) => g.direction === 'right' && g.targetId === childB.id);
  assert.ok(rightGap);
  assert.equal(rightGap.distance, 40);
  assert.ok(m.alignments.some((a) => a.targetId === childB.id && a.relation === 'top'));
  assert.ok(m.guides.length > 0);
});

test('Stage 18.4 — Code Inspection Determinism, Escaping, URL Safety & Source File Protection', () => {
  const { engine, docRecord, page } = createDocWithPage('Code Gen Doc');

  const hero = engine.createNode(page.id, {
    type: NODE_TYPES.FRAME,
    name: 'Hero "Banner" <XSS>',
    position: { x: 0, y: 0 },
    size: { width: 600, height: 320 },
    metadata: { layoutMode: 'VERTICAL', itemSpacing: 16, cornerRadius: 12 },
  });
  engine.createNode(page.id, {
    type: NODE_TYPES.TEXT,
    parentId: hero.id,
    name: 'Main Title',
    position: { x: 24, y: 24 },
    size: { width: 400, height: 48 },
    text: {
      characters: '<script>alert(1)</script> Hello & Welcome',
      fontSize: 32,
      fontWeight: 700,
    },
  });
  engine.createNode(page.id, {
    type: NODE_TYPES.RECTANGLE,
    parentId: hero.id,
    name: 'Unsafe Link',
    position: { x: 24, y: 96 },
    size: { width: 140, height: 40 },
    metadata: { linkUrl: 'javascript:alert(1)' },
  });
  engine.createNode(page.id, {
    type: NODE_TYPES.RECTANGLE,
    parentId: hero.id,
    name: 'Safe Button',
    position: { x: 24, y: 160 },
    size: { width: 140, height: 40 },
    metadata: { linkUrl: 'https://example.com/docs?q=1&b=2' },
  });

  // URL sanitization unit assertions
  assert.equal(sanitizeHandoffUrl('javascript:alert(1)'), null);
  assert.equal(sanitizeHandoffUrl('data:text/html,<svg onload=alert(1)>'), null);
  assert.equal(sanitizeHandoffUrl('https://example.com/a'), 'https://example.com/a');

  // Determinism check
  const css1 = generateCssCode(engine, docRecord.id, { pageId: page.id, useTokens: true });
  const css2 = generateCssCode(engine, docRecord.id, { pageId: page.id, useTokens: true });
  assert.equal(css1.code, css2.code);
  assert.equal(css1.code.includes('hf-fig-'), false);
  assert.ok(css1.code.includes('display: flex;'));
  assert.ok(css1.code.includes('flex-direction: column;'));

  const html1 = generateHtmlCode(engine, docRecord.id, { pageId: page.id, classNameByNodeId: css1.classNameByNodeId });
  const html2 = generateHtmlCode(engine, docRecord.id, { pageId: page.id, classNameByNodeId: css1.classNameByNodeId });
  assert.equal(html1.code, html2.code);
  assert.equal(html1.code.includes('<script>alert(1)</script>'), false);
  assert.ok(html1.code.includes('&lt;script&gt;alert(1)&lt;/script&gt; Hello &amp; Welcome'));
  assert.equal(html1.code.includes('javascript:'), false);
  assert.ok(html1.code.includes('href="https://example.com/docs?q=1&amp;b=2"'));

  const ejs1 = generateEjsCode(engine, docRecord.id, { pageId: page.id, classNameByNodeId: css1.classNameByNodeId });
  assert.equal(ejs1.code.includes('<%-'), false);
  assert.equal(ejs1.code.includes('better-sqlite3'), false);
  assert.equal(ejs1.code.includes('window.'), false);
  assert.ok(ejs1.code.includes("<%= '"));

  // Verify source HF Frame product templates were not overwritten
  const productFrameEjs = fs.readFileSync(path.join(REPO_ROOT, 'apps/web/views/pages/products/frame.ejs'), 'utf8');
  assert.ok(productFrameEjs.includes('workspace-explorer'));
});

test('Stage 18.5 — Clipboard Helper & Design Token Extraction / Deduplication', async () => {
  // 1. Clipboard API success
  const okRes = await copyTextToClipboard('color: #356ae6;', {
    nav: { clipboard: { writeText: async () => {} } },
    doc: null,
  });
  assert.deepEqual(okRes, { ok: true, method: 'clipboard-api' });

  // 2. Clipboard API failure must NOT report success
  const errRes = await copyTextToClipboard('color: #356ae6;', {
    nav: { clipboard: { writeText: async () => { throw new Error('Permission denied'); } } },
    doc: null,
  });
  assert.equal(errRes.ok, false);
  assert.match(errRes.error, /Permission denied/);

  // 3. Legacy execCommand fallback
  const bodyChildren = [];
  const fakeDoc = {
    activeElement: null,
    body: { appendChild: (el) => bodyChildren.push(el) },
    createElement: () => ({
      value: '',
      className: '',
      setAttribute() {},
      remove() {},
    }),
    execCommand: () => true,
  };
  const fallbackRes = await copyTextToClipboard('hello', { nav: {}, doc: fakeDoc });
  assert.deepEqual(fallbackRes, { ok: true, method: 'execCommand' });

  // 4. Design tokens derived strictly from document and deduplicated
  const { engine, docRecord, page } = createDocWithPage('Token Doc');
  engine.createNode(page.id, {
    type: NODE_TYPES.RECTANGLE,
    position: { x: 0, y: 0 },
    size: { width: 100, height: 100 },
    fills: [{ type: 'SOLID', color: '#356AE6', opacity: 1, visible: true }],
    metadata: { cornerRadius: 12 },
  });
  engine.createNode(page.id, {
    type: NODE_TYPES.RECTANGLE,
    position: { x: 120, y: 0 },
    size: { width: 100, height: 100 },
    fills: [{ type: 'SOLID', color: '#356ae6', opacity: 1, visible: true }],
    metadata: { cornerRadius: 12 },
  });

  const tokens = extractDesignTokens(engine, docRecord.id, { pageId: page.id });
  const primaryMatches = tokens.colors.filter((c) => c.value.toLowerCase() === '#356ae6');
  assert.equal(primaryMatches.length, 1);
  assert.equal(primaryMatches[0].usageCount, 2);
  assert.equal(tokens.radii.length, 1);
  const rootCss = formatTokensCss(tokens);
  assert.ok(rootCss.startsWith(':root {'));
  assert.ok(rootCss.toLowerCase().includes('#356ae6;'));
});

test('Stage 18.6 — Server Handoff ZIP Packaging, URL ?m=dev Routing, Auth/CSRF & Share Matrix', async () => {
  await withIsolatedServer(async ({ baseUrl }) => {
    const admin = await bootstrapAdminClient(baseUrl);
    const project = await createAuthenticatedEditorProject(admin, {
      title: 'Handoff Target Project',
      template: 'blank',
    });

    // Upload tiny PNG asset via authenticated API
    const assetUpload = await admin.apiJson(`/api/projects/${project.id}/assets`, {
      method: 'POST',
      json: {
        fileName: 'hero-photo.png',
        mimeType: 'image/png',
        dataBase64: TINY_PNG_BASE64,
      },
    });
    assert.equal(assetUpload.res.status, 201);
    const asset = assetUpload.data.asset;

    // Fetch current document
    const getRes = await admin.apiJson(`/api/projects/${project.id}`);
    assert.equal(getRes.res.status, 200);
    const snapshot = getRes.data.document;

    // Build schema-valid document snapshot using Document Engine
    const tempEngine = createDocumentEngine();
    const { document: docRecord } = tempEngine.deserializeDocument(snapshot);
    const pageId = docRecord.activePageId;
    tempEngine.createNode(pageId, {
      id: 'n_img',
      type: NODE_TYPES.RECTANGLE,
      name: 'Hero Photo',
      position: { x: 40, y: 40 },
      size: { width: 240, height: 160 },
      fills: [{ type: 'IMAGE', assetId: asset.id, scaleMode: 'FILL', opacity: 1, visible: true }],
      metadata: { cornerRadius: 10 },
    });
    tempEngine.createNode(pageId, {
      id: 'n_txt',
      type: NODE_TYPES.TEXT,
      name: 'Headline',
      position: { x: 40, y: 220 },
      size: { width: 240, height: 40 },
      text: { characters: 'Production Handoff', fontSize: 24, fontWeight: 700 },
      fills: [{ type: 'SOLID', color: '#111827', opacity: 1, visible: true }],
    });
    const updatedSnapshot = JSON.parse(tempEngine.serializeDocument(docRecord.id));

    // Save image layer + heading into document
    const saveRes = await admin.apiJson(`/api/projects/${project.id}/document`, {
      method: 'PUT',
      json: {
        expectedRevision: 1,
        snapshot: updatedSnapshot,
      },
    });
    assert.equal(saveRes.res.status, 200);

    // 1. Canonical uppercase UUID redirect preserves ?m=dev & ?from=
    const upperUrlId = project.urlId.toUpperCase();
    const redirRes = await admin.request(`/files/frame/${upperUrlId}?m=dev&from=%2Ffiles`, {
      redirect: 'manual',
    });
    assert.equal(redirRes.status, 302);
    assert.equal(redirRes.headers.get('location'), `/files/frame/${project.urlId}?m=dev&from=%2Ffiles#`);

    // 2. Editor page with ?m=dev serves integrated Developer Mode DOM & metadata
    const editorRes = await admin.getHtml(`/files/frame/${project.urlId}?m=dev`);
    assert.equal(editorRes.res.status, 200);
    assert.equal(editorRes.res.headers.get('cache-control'), 'no-store');
    assert.ok(editorRes.text.includes('data-inspector-panel="dev"'));
    assert.ok(editorRes.text.includes('data-bottom-mode="dev"'));
    assert.ok(editorRes.text.includes(`/api/projects/${encodeURIComponent(project.id)}/handoff`));

    // 3. CSRF/Origin guard on POST /handoff
    const badCsrf = await admin.apiJson(`/api/projects/${project.id}/handoff`, {
      method: 'POST',
      csrfToken: 'invalid-token',
      json: { pageId },
    });
    assert.equal(badCsrf.res.status, 403);

    // 4. Handoff preview JSON
    const previewRes = await admin.apiJson(`/api/projects/${project.id}/handoff`, {
      method: 'POST',
      json: { pageId, format: 'preview' },
    });
    assert.equal(previewRes.res.status, 200);
    assert.equal(previewRes.data.assets.length, 1);
    assert.equal(previewRes.data.assets[0].width, 2);
    assert.equal(previewRes.data.assets[0].height, 2);
    assert.equal(JSON.stringify(previewRes.data.manifest).includes('/app/'), false);
    assert.equal(JSON.stringify(previewRes.data.manifest).includes('storage/'), false);

    // 5. Handoff ZIP archive download + CRC-32 parsing verification
    const zipRawRes = await admin.request(`/api/projects/${project.id}/handoff`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-CSRF-Token': admin.csrfToken,
      },
      body: JSON.stringify({ pageId }),
    });
    assert.equal(zipRawRes.status, 200);
    assert.equal(zipRawRes.headers.get('content-type'), 'application/zip');
    assert.equal(zipRawRes.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(zipRawRes.headers.get('cache-control'), 'no-store');

    const zipBytes = new Uint8Array(await zipRawRes.arrayBuffer());
    const zipEntries = parseZipArchive(zipBytes);
    const byName = new Map(zipEntries.map((e) => [e.name, e]));
    assert.ok(byName.has('tokens.css'));
    assert.ok(byName.has('styles.css'));
    assert.ok(byName.has('index.html'));
    assert.ok(byName.has('index.ejs'));
    assert.ok(byName.has('manifest.json'));
    assert.ok(byName.has('REPORT.md'));
    assert.ok(byName.has('assets/hero-photo.png'));
    for (const entry of zipEntries) {
      assert.equal(entry.crcValid, true, `ZIP CRC valid for ${entry.name}`);
    }
    const embeddedPng = Buffer.from(byName.get('assets/hero-photo.png').data).toString('base64');
    assert.equal(embeddedPng, TINY_PNG_BASE64);

    // 6. Cross-tenant / Unauthenticated isolation
    const anon = new TestHttpClient(baseUrl);
    await anon.refreshCsrf('/login');
    const anonHandoff = await anon.apiJson(`/api/projects/${project.id}/handoff`, {
      method: 'POST',
      json: { pageId },
    });
    assert.equal(anonHandoff.res.status, 401);

    // Share route respects share visibility matrix (404 when private, 200 when link/view)
    const privateShareRes = await anon.apiJson(`/api/share/frame/${project.urlId}/handoff`, {
      method: 'POST',
      json: { format: 'preview' },
    });
    assert.equal(privateShareRes.res.status, 404);

    const shareEnable = await admin.apiJson(`/api/projects/${project.id}/share`, {
      method: 'PUT',
      json: { visibility: 'link', accessLevel: 'view' },
    });
    assert.equal(shareEnable.res.status, 200);

    const guestShareRes = await anon.apiJson(`/api/share/frame/${project.urlId}/handoff`, {
      method: 'POST',
      json: { format: 'preview' },
    });
    assert.equal(guestShareRes.res.status, 200);
    assert.equal(guestShareRes.data.assets[0].sourceUrl?.includes('storage'), false);
  });
});

test('Stage 18.7 — Large-Document Performance Benchmark (100, 500, 1,600 nodes)', () => {
  const counts = [100, 500, 1600];
  for (const total of counts) {
    const { engine, docRecord, page } = createDocWithPage(`Perf-${total}`);

    const frameCount = Math.ceil(total / 10);
    let created = 0;
    let firstChildId = null;
    for (let f = 0; f < frameCount && created < total; f += 1) {
      const frame = engine.createNode(page.id, {
        type: NODE_TYPES.FRAME,
        name: `Section ${f}`,
        position: { x: (f % 10) * 320, y: Math.floor(f / 10) * 260 },
        size: { width: 300, height: 220 },
        fills: [{ type: 'SOLID', color: f % 2 === 0 ? '#1e293b' : '#356ae6', opacity: 1, visible: true }],
        metadata: { cornerRadius: 8, layoutMode: 'VERTICAL', itemSpacing: 8 },
      });
      created += 1;
      for (let c = 0; c < 9 && created < total; c += 1) {
        const isTxt = c % 3 === 0;
        const child = engine.createNode(page.id, {
          type: isTxt ? NODE_TYPES.TEXT : NODE_TYPES.RECTANGLE,
          parentId: frame.id,
          name: `Item ${f}-${c}`,
          position: { x: (f % 10) * 320 + 16, y: Math.floor(f / 10) * 260 + 16 + c * 20 },
          size: { width: 200, height: 16 },
          ...(isTxt ? { text: { characters: `Heading ${c}`, fontSize: 14 } } : {}),
          fills: [{ type: 'SOLID', color: '#ffffff', opacity: 1, visible: true }],
        });
        if (!firstChildId) firstChildId = child.id;
        created += 1;
      }
    }

    const t0 = performance.now();
    const inspect = extractNodeInspection(engine, docRecord.id, page.id, [firstChildId]);
    const meas = computeDevMeasurements(engine, page.id, [firstChildId]);
    const bundle = buildHandoffBundle(engine, docRecord.id, { pageId: page.id, projectTitle: `Perf-${total}` });
    const zipBytes = packageHandoffBundleAsZip(bundle, null);
    const elapsedMs = performance.now() - t0;

    assert.equal(inspect.mode, 'single');
    assert.equal(meas.hasSelection, true);
    assert.ok(bundle.files.length >= 6);
    assert.ok(zipBytes.length > 200);
    assert.ok(elapsedMs < 2500, `Dev handoff pipeline for ${total} nodes completed in ${elapsedMs.toFixed(1)}ms`);
  }
});

test('Stage 18 BUG-18-01 regression — Dev Mode CSS generator handles uppercase FIT/FILL/CROP image scaleMode case-insensitively', () => {
  const engine = createDocumentEngine();
  const docRecord = engine.createDocument({ name: 'ScaleMode Regression' });
  const page = engine.createPage(docRecord.id, { name: 'Page 1', setActive: true });

  const fitFrame = engine.createNode(page.id, {
    id: 'frame_fit',
    type: NODE_TYPES.FRAME,
    name: 'FitCard',
    position: { x: 0, y: 0 },
    size: { width: 320, height: 180 },
    fills: [{ type: 'IMAGE', assetId: 'asset_fit_1', scaleMode: 'FIT', opacity: 1, visible: true }],
  });
  engine.createNode(page.id, {
    id: 'fit_label',
    type: NODE_TYPES.TEXT,
    parentId: fitFrame.id,
    name: 'Caption',
    position: { x: 12, y: 12 },
    size: { width: 120, height: 24 },
    text: { characters: 'Fit Label', fontSize: 14 },
    fills: [{ type: 'SOLID', color: '#111827', opacity: 1, visible: true }],
  });

  const fillFrame = engine.createNode(page.id, {
    id: 'frame_fill',
    type: NODE_TYPES.FRAME,
    name: 'FillCard',
    position: { x: 360, y: 0 },
    size: { width: 320, height: 180 },
    fills: [{ type: 'IMAGE', assetId: 'asset_fill_1', scaleMode: 'FILL', opacity: 1, visible: true }],
  });
  engine.createNode(page.id, {
    id: 'fill_label',
    type: NODE_TYPES.TEXT,
    parentId: fillFrame.id,
    name: 'Caption',
    position: { x: 12, y: 12 },
    size: { width: 120, height: 24 },
    text: { characters: 'Fill Label', fontSize: 14 },
    fills: [{ type: 'SOLID', color: '#111827', opacity: 1, visible: true }],
  });

  const fitCss = generateCssCode(engine, docRecord.id, { scope: 'selection', pageId: page.id, nodeIds: [fitFrame.id] });
  const fillCss = generateCssCode(engine, docRecord.id, { scope: 'selection', pageId: page.id, nodeIds: [fillFrame.id] });
  assert.match(fitCss.code, /background-size:\s*contain;/);
  assert.match(fillCss.code, /background-size:\s*cover;/);
});

