import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { registerHooks } from 'node:module';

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
  createViewport,
  renderGrid,
  renderPageTree,
  hitTestPage,
} = await import('../packages/canvas-engine/src/index.js');
const { createCanvasTextMeasurer } = await import('../packages/text-engine/src/index.js');
const {
  createSelectionEngine,
  createComponentFromSelection,
  createInstanceFromComponent,
  deleteComponentSafely,
} = await import('../packages/editor-core/src/index.js');
const { initPrototypeOverlay } = await import('../apps/web/public/js/editor/prototypeOverlay.js');
const { initLayersPanel } = await import('../apps/web/public/js/components/layersPanel.js');
const { bootstrapAdminClient, withIsolatedServer } = await import('./helpers/testServer.js');

function rawHttpGet(url, headers = {}) {
  return new Promise((resolve, reject) => {
    const req = http.get(url, { headers, agent: false }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        const body = Buffer.concat(chunks);
        resolve({ status: res.statusCode, headers: res.headers, body });
      });
    });
    req.setTimeout(5000, () => req.destroy(new Error(`Timeout GET ${url}`)));
    req.on('error', reject);
  });
}

function createSpyContext({ withPattern = false } = {}) {
  const calls = [];
  let patternCount = 0;
  const ctx = {
    fillStyle: '#000',
    strokeStyle: '#000',
    globalAlpha: 1,
    lineWidth: 1,
    font: '14px sans-serif',
    save() { calls.push({ op: 'save' }); },
    restore() { calls.push({ op: 'restore' }); },
    translate() {},
    scale() {},
    rotate() {},
    transform() {},
    setTransform() {},
    beginPath() { calls.push({ op: 'beginPath' }); },
    closePath() {},
    moveTo() {},
    lineTo() {},
    arc() {},
    rect() { calls.push({ op: 'rect' }); },
    roundRect() {},
    clip() {},
    fill() { calls.push({ op: 'fill' }); },
    stroke() { calls.push({ op: 'stroke' }); },
    fillRect(x, y, w, h) { calls.push({ op: 'fillRect', x, y, w, h, fillStyle: ctx.fillStyle }); },
    clearRect() {},
    fillText() {},
    measureText(text) { return { width: String(text || '').length * 8 }; },
    createPattern() {
      patternCount += 1;
      return { __patternId: patternCount };
    },
  };
  if (withPattern) {
    ctx.canvas = { width: 1280, height: 800 };
  }
  return { ctx, calls, getPatternCount: () => patternCount };
}

test('Stage 16.2 A1/A2: read-only tree cache & component lookup index invalidate safely on mutations and deletion', () => {
  const engine = createDocumentEngine();
  const doc = engine.createDocument({ name: 'Cache Doc' });
  const page = engine.createPage(doc.id, { name: 'Page 1' });
  engine.setActivePage(doc.id, page.id);

  const rect = engine.createNode(page.id, {
    type: NODE_TYPES.RECTANGLE,
    name: 'Card BG',
    position: { x: 20, y: 20 },
    size: { width: 180, height: 100 },
  });
  const created = createComponentFromSelection({
    documentEngine: engine,
    pageId: page.id,
    nodeIds: [rect.id],
    name: 'Card',
  });
  const comp = created.component;
  const compId = comp.componentId;
  const inst = createInstanceFromComponent({
    documentEngine: engine,
    pageId: page.id,
    componentId: compId,
    position: { x: 260, y: 20 },
  }).instance;

  const tree1 = engine.getReadonlyNodeTree(page.id);
  const tree2 = engine.getReadonlyNodeTree(page.id);
  assert.equal(tree1, tree2, 'Read-only tree should reuse cached snapshot when unchanged');
  assert.equal(Object.isFrozen(tree1), true, 'Read-only tree array must be frozen');
  assert.equal(Object.isFrozen(tree1[0]), true, 'Read-only tree nodes must be frozen');

  // Public API still returns independent mutable clone
  const pubNode = engine.getNode(rect.id);
  pubNode.name = 'MUTATED COPY';
  assert.notEqual(engine.getNode(rect.id).name, 'MUTATED COPY');

  // Mutation invalidates cached snapshot and component lookup
  engine.updateNode(rect.id, { name: 'Card BG Updated' });
  const tree3 = engine.getReadonlyNodeTree(page.id);
  assert.notEqual(tree3, tree1, 'Mutation must invalidate cached read-only tree');

  const hit = hitTestPage(engine, page.id, { x: 300, y: 60 });
  assert.ok(hit && hit.id === inst.id, 'Hit-test should still resolve component instance via index');

  // Component lookup index returns live record and clears on delete
  assert.ok(engine.findMainComponentById(doc.id, compId), 'Component lookup should return live component record');
  deleteComponentSafely({ documentEngine: engine, documentId: doc.id, componentId: compId, mode: 'detach' });
  assert.equal(engine.findMainComponentById(doc.id, compId), null);
});

test('Stage 16.2 B1/B2/B3: viewport culling, cached dot grid rendering, and text measurer reuse', () => {
  const engine = createDocumentEngine();
  const doc = engine.createDocument({ name: 'Render Perf' });
  const page = engine.createPage(doc.id, { name: 'Page 1' });
  engine.setActivePage(doc.id, page.id);

  // 1 visible frame, 20 far off-screen frames
  engine.createNode(page.id, {
    type: NODE_TYPES.FRAME,
    name: 'Visible',
    position: { x: 0, y: 0 },
    size: { width: 300, height: 200 },
  });
  for (let i = 1; i <= 20; i += 1) {
    engine.createNode(page.id, {
      type: NODE_TYPES.FRAME,
      name: `Offscreen ${i}`,
      position: { x: 5000 + i * 500, y: 5000 },
      size: { width: 300, height: 200 },
    });
  }

  const vp = createViewport({ width: 1280, height: 800, x: -50, y: -50, zoom: 1 });
  const spy = createSpyContext({ withPattern: true });
  renderPageTree(spy.ctx, {
    pageTree: engine.getReadonlyNodeTree(page.id),
    viewport: vp,
    documentEngine: engine,
    visibleBounds: { minX: -50, minY: -50, maxX: 1230, maxY: 750 },
  });
  const fillCalls = spy.calls.filter((c) => c.op === 'fill').length;
  assert.ok(fillCalls <= 2, `Off-screen frames should be culled (got ${fillCalls} fill calls)`);

  // Grid rendering: Tier-2 headless fallback uses grouped fillRect with zero ctx.fill() calls
  const gridSpy = createSpyContext({ withPattern: false });
  renderGrid(gridSpy.ctx, { x: -50, y: -50, zoom: 1 }, { width: 1280, height: 800, dpr: 1 }, { visible: true });
  assert.equal(gridSpy.calls.filter((c) => c.op === 'fill').length, 0);
  assert.ok(gridSpy.calls.some((c) => c.op === 'fillRect'));

  // Text measurer reuse caches identical font+text measurements
  let measureCalls = 0;
  const mockCtx = {
    font: '',
    measureText(text) {
      measureCalls += 1;
      return { width: String(text).length * 7 };
    },
  };
  const measurer = createCanvasTextMeasurer(mockCtx);
  const measurerAgain = createCanvasTextMeasurer(mockCtx);
  assert.equal(measurer, measurerAgain, 'Same Canvas 2D context should reuse cached text measurer instance');
  const cw1 = measurer.measureCharWidth('A', '16px Inter');
  const cw2 = measurer.measureCharWidth('A', '16px Inter');
  assert.equal(cw1, cw2);
  assert.equal(measureCalls, 1, 'Repeated identical character measurement should hit cache');
  const w1 = measurer.measureTextWidth('AAA', { fontString: '16px Inter', letterSpacing: 1 });
  assert.equal(w1, cw1 * 3 + 2);
  assert.equal(measureCalls, 1, 'Letter-spaced measurement should reuse cached glyph widths');
});

test('Stage 16.2 C2: prototypeOverlay pools SVG nodes and preserves Stage 15.8 hidden/viewBox/+16px invariants', () => {
  let created = 0;
  function makeEl(tag, ns = null) {
    const attrs = new Map();
    const children = [];
    const classes = new Set();
    const styleProps = new Map();
    const style = new Proxy({}, {
      get(_, k) { return styleProps.get(k) || ''; },
      set(_, k, v) { styleProps.set(k, String(v)); return true; },
      deleteProperty(_, k) { styleProps.delete(k); return true; },
    });
    const el = {
      tagName: String(tag).toUpperCase(),
      namespaceURI: ns,
      hidden: false,
      textContent: '',
      style,
      dataset: {},
      children,
      classList: {
        add: (...cs) => cs.forEach((c) => classes.add(c)),
        remove: (...cs) => cs.forEach((c) => classes.delete(c)),
        toggle: (c, f) => (f === undefined ? (classes.has(c) ? (classes.delete(c), false) : (classes.add(c), true)) : (f ? (classes.add(c), true) : (classes.delete(c), false))),
        contains: (c) => classes.has(c),
      },
      get className() { return [...classes].join(' '); },
      set className(v) { classes.clear(); String(v).split(/\s+/).filter(Boolean).forEach((c) => classes.add(c)); },
      setAttribute(k, v) { attrs.set(k, String(v)); if (k === 'class') el.className = v; },
      getAttribute(k) { return attrs.has(k) ? attrs.get(k) : null; },
      removeAttribute(k) { attrs.delete(k); },
      append(...items) { items.forEach((x) => el.appendChild(x)); },
      appendChild(c) {
        if (c._isFrag) {
          c.children.forEach((x) => { x.parentNode = el; children.push(x); });
          c.children.length = 0;
        } else {
          c.parentNode = el;
          children.push(c);
        }
        return c;
      },
      removeChild(c) { const i = children.indexOf(c); if (i >= 0) children.splice(i, 1); },
      remove() { el.parentNode?.removeChild(el); },
      replaceChildren(...items) { children.length = 0; items.forEach((x) => el.appendChild(x)); },
      addEventListener() {},
      removeEventListener() {},
      getBoundingClientRect: () => ({ left: 0, top: 0, width: 1280, height: 800 }),
      closest: () => null,
      querySelector: () => null,
      querySelectorAll: () => [],
    };
    return el;
  }

  const prevDoc = globalThis.document;
  const prevWin = globalThis.window;
  const prevEl = globalThis.Element;
  const protoSvg = makeEl('svg', 'http://www.w3.org/2000/svg');
  const badgesEl = makeEl('div');
  const vpEl = makeEl('div');
  globalThis.Element = function Element() {};
  globalThis.document = {
    createElement: (t) => { created += 1; return makeEl(t); },
    createElementNS: (ns, t) => { created += 1; return makeEl(t, ns); },
    createDocumentFragment: () => ({ _isFrag: true, children: [], appendChild(c) { this.children.push(c); } }),
    querySelector: (s) => (
      s === '[data-prototype-overlay]' ? protoSvg
        : (s === '[data-prototype-flow-badges]' ? badgesEl
          : (s === '[data-component="canvas-viewport"]' ? vpEl : null))
    ),
    getElementById: () => null,
    body: makeEl('body'),
  };
  globalThis.window = { addEventListener() {}, removeEventListener() {} };

  try {
    const engine = createDocumentEngine();
    const doc = engine.createDocument({ name: 'Overlay Perf' });
    const page = engine.createPage(doc.id, { name: 'P1' });
    engine.setActivePage(doc.id, page.id);
    const f1 = engine.createNode(page.id, { type: NODE_TYPES.FRAME, name: 'A', position: { x: 0, y: 0 }, size: { width: 300, height: 400 } });
    const f2 = engine.createNode(page.id, { type: NODE_TYPES.FRAME, name: 'B', position: { x: 400, y: 0 }, size: { width: 300, height: 400 } });
    engine.updateNode(f1.id, {
      metadata: { interactions: [{ id: 'n1', trigger: 'ON_CLICK', action: 'NAVIGATE_TO', destinationId: f2.id, transition: { type: 'dissolve', durationMs: 300 } }] },
    });

    let cam = { x: 0, y: 0, zoom: 1 };
    const canvasEngine = {
      getCamera: () => cam,
      getViewport: () => ({ width: 1280, height: 800 }),
      documentToViewport: (pt) => ({ x: (pt.x - cam.x) * cam.zoom, y: (pt.y - cam.y) * cam.zoom }),
      viewportToDocument: (pt) => ({ x: pt.x / cam.zoom + cam.x, y: pt.y / cam.zoom + cam.y }),
      camera: { onChange: () => () => {} },
      requestRender() {},
    };
    const selEngine = createSelectionEngine({ documentEngine: engine, documentId: doc.id, canvasEngine });
    const bus = { on: () => () => {}, emit() {} };
    const state = {
      engine,
      documentId: doc.id,
      canvasEngine,
      selectionEngine: selEngine,
      activeEditorMode: 'design',
      prototypePreviewOpen: false,
      isReadOnly: false,
    };

    const ov = initPrototypeOverlay({ state, bus });
    assert.equal(protoSvg.getAttribute('hidden'), '', 'Hidden attribute must be empty string in design mode');

    state.activeEditorMode = 'prototype';
    ov.render();
    assert.equal(protoSvg.getAttribute('hidden'), null, 'Hidden attribute must be removed in prototype mode');
    assert.equal(protoSvg.getAttribute('viewBox'), '0 0 1280 800');

    const handleA = protoSvg.children.find((el) => el.getAttribute('data-proto-connect-source') === f1.id);
    assert.ok(handleA, 'Connect handle should exist for frame A');
    assert.equal(Number(handleA.getAttribute('cx')), 300 + 16, 'East connect handle must stay offset +16px');

    const warmedCreated = created;
    for (let i = 1; i <= 20; i += 1) {
      cam = { x: i * 15, y: i * 5, zoom: 1 };
      ov.render();
    }
    assert.equal(created, warmedCreated, 'Camera pan must reuse pooled SVG nodes without creating new elements');
    ov.destroy();
  } finally {
    globalThis.document = prevDoc;
    globalThis.window = prevWin;
    globalThis.Element = prevEl;
  }
});

test('Stage 16.2 D1/D2/D3: route-scoped CSS, Brotli/gzip compression, safe Cache-Control/CSP, and large-doc SSR layer cap', async () => {
  await withIsolatedServer(async ({ baseUrl }) => {
    const admin = await bootstrapAdminClient(baseUrl);
    await admin.refreshCsrf('/files');
    const cookieHeader = { cookie: [...(admin.cookies?.entries?.() || [])].map(([k, v]) => `${k}=${v}`).join('; ') };

    // Create a large 120-node document (> 80 SSR cap)
    const createProj = await admin.apiJson('/api/projects', {
      method: 'POST',
      json: { title: 'SSR Cap Check', template: 'blank' },
    });
    assert.equal(createProj.res.status, 201);
    const project = createProj.data.project;
    const uuid = project.id.replace(/^doc_/, '');
    const editorPath = `/files/frame/${uuid}`;

    const initPage = await admin.getHtml(editorPath);
    const m = /<script id="hf-frame-initial-document" type="application\/json">([\s\S]*?)<\/script>/.exec(initPage.text);
    assert.ok(m);
    const engine = createDocumentEngine();
    const deserialized = engine.deserializeDocument(m[1]);
    const docId = deserialized.document?.id || deserialized.id;
    const pageId = deserialized.document?.activePageId || deserialized.pages?.[0]?.id;
    for (let i = 0; i < 120; i += 1) {
      engine.createNode(pageId, {
        type: NODE_TYPES.RECTANGLE,
        name: `Layer ${i}`,
        position: { x: (i % 10) * 40, y: Math.floor(i / 10) * 40 },
        size: { width: 32, height: 32 },
      });
    }
    const snap = JSON.parse(engine.serializeDocument(docId));
    const putRes = await admin.apiJson(`/api/projects/${project.id}/document`, {
      method: 'PUT',
      json: { expectedRevision: project.revision, snapshot: snap },
    });
    assert.equal(putRes.res.status, 200);

    // Enable share link so we can inspect /share/view and /share/proto CSS scoping
    const shareRes = await admin.apiJson(`/api/projects/${project.id}/share`, {
      method: 'PUT',
      json: { visibility: 'link', accessLevel: 'view' },
    });
    assert.equal(shareRes.res.status, 200);

    // D1: Workspace, login, landing, and share-proto skip editor.css; editor and shared editor load editor.css
    for (const [routePath, hdrs, expectEditorCss] of [
      ['/', {}, false],
      ['/login', {}, false],
      ['/files', cookieHeader, false],
      [`/share/view/frame/${uuid}`, {}, true],
      [`/share/proto/${uuid}`, {}, false],
      [editorPath, cookieHeader, true],
    ]) {
      const res = await rawHttpGet(`${baseUrl}${routePath}`, { ...hdrs, 'accept-encoding': 'identity' });
      assert.equal(res.status, 200, `${routePath} should return 200`);
      const html = res.body.toString('utf8');
      assert.equal(html.includes('/static/css/editor.css'), expectEditorCss, `${routePath} editor.css expectation`);
      assert.equal(res.headers['cache-control'], 'no-store', `${routePath} must keep Cache-Control: no-store`);
      assert.ok(res.headers['content-security-policy'], `${routePath} must keep strict CSP`);
    }

    // D2: Brotli & gzip compression, Vary: Accept-Encoding, conditional 304, safe static cache policy
    const rawCss = await rawHttpGet(`${baseUrl}/static/css/editor.css`, { 'accept-encoding': 'identity' });
    const brCss = await rawHttpGet(`${baseUrl}/static/css/editor.css`, { 'accept-encoding': 'br' });
    const gzCss = await rawHttpGet(`${baseUrl}/static/css/editor.css`, { 'accept-encoding': 'gzip' });
    assert.equal(brCss.headers['content-encoding'], 'br');
    assert.equal(gzCss.headers['content-encoding'], 'gzip');
    assert.match(brCss.headers['vary'] || '', /accept-encoding/i);
    assert.ok(brCss.body.length < rawCss.body.length * 0.3);
    assert.ok(gzCss.body.length < rawCss.body.length * 0.3);
    assert.equal(rawCss.headers['cache-control'], 'public, max-age=300, must-revalidate');

    const versionedCss = await rawHttpGet(`${baseUrl}/static/css/editor.css?v=16.2`, { 'accept-encoding': 'br' });
    assert.equal(versionedCss.headers['cache-control'], 'public, max-age=31536000, immutable');

    const cond304 = await rawHttpGet(`${baseUrl}/static/css/editor.css`, {
      'accept-encoding': 'br',
      'if-none-match': brCss.headers['etag'],
    });
    assert.equal(cond304.status, 304);

    // D3: Large document SSR caps initial layer rows at 80 and sets data-layers-truncated="true"
    const edRes = await rawHttpGet(`${baseUrl}${editorPath}`, { ...cookieHeader, 'accept-encoding': 'identity' });
    const edHtml = edRes.body.toString('utf8');
    const ssrRowCount = (edHtml.match(/class="layer-row /g) || []).length;
    assert.equal(ssrRowCount, 80);
    assert.ok(edHtml.includes('data-layers-truncated="true"'));
    assert.ok(edHtml.includes('data-layers-total="120"'));
  });
});

test('Stage 16.2 D3 client hydration: layersPanel expands truncated SSR markup to full tree on init', () => {
  const prevDoc = globalThis.document;
  const prevEl = globalThis.Element;
  function makeEl(tag) {
    const attrs = new Map();
    const children = [];
    const classes = new Set();
    const el = {
      tagName: String(tag).toUpperCase(),
      hidden: false,
      textContent: '',
      style: {},
      dataset: {},
      children,
      classList: {
        add: (...cs) => cs.forEach((c) => classes.add(c)),
        remove: (...cs) => cs.forEach((c) => classes.delete(c)),
        toggle: (c, f) => (f === undefined ? (classes.has(c) ? (classes.delete(c), false) : (classes.add(c), true)) : (f ? (classes.add(c), true) : (classes.delete(c), false))),
        contains: (c) => classes.has(c),
      },
      setAttribute(k, v) { attrs.set(k, String(v)); },
      getAttribute(k) { return attrs.has(k) ? attrs.get(k) : null; },
      removeAttribute(k) { attrs.delete(k); },
      appendChild(c) {
        if (c._isFrag) {
          c.children.forEach((x) => children.push(x));
          c.children.length = 0;
        } else {
          children.push(c);
        }
        return c;
      },
      replaceChildren(...items) { children.length = 0; items.forEach((x) => el.appendChild(x)); },
      addEventListener() {},
      removeEventListener() {},
      querySelector: () => null,
      querySelectorAll(sel) { return sel === '[data-layer-id]' ? children.filter((c) => c.dataset?.layerId) : []; },
      closest: () => null,
    };
    return el;
  }

  const layersTree = makeEl('div');
  layersTree.dataset.layersTruncated = 'true';
  layersTree.dataset.layersTotal = '120';
  layersTree.setAttribute('data-layers-truncated', 'true');
  layersTree.setAttribute('data-layers-total', '120');

  globalThis.Element = function Element() {};
  globalThis.document = {
    createElement: (t) => makeEl(t),
    createElementNS: (_, t) => makeEl(t),
    createDocumentFragment: () => ({ _isFrag: true, children: [], appendChild(c) { this.children.push(c); } }),
    querySelector: (sel) => (sel === '[data-layers-tree]' ? layersTree : null),
  };

  try {
    const engine = createDocumentEngine();
    const doc = engine.createDocument({ name: 'Hydrate' });
    const page = engine.createPage(doc.id, { name: 'P1' });
    engine.setActivePage(doc.id, page.id);
    for (let i = 0; i < 120; i += 1) {
      engine.createNode(page.id, {
        type: NODE_TYPES.RECTANGLE,
        name: `L${i}`,
        position: { x: 0, y: i * 10 },
        size: { width: 20, height: 20 },
      });
    }
    const bus = { on: () => () => {}, emit() {} };
    const state = { engine, documentId: doc.id, expandedIds: new Set(), isReadOnly: false };
    const panel = initLayersPanel({
      state,
      bus,
      getActivePage: () => engine.getPage(page.id),
      getNodeIconId: () => 'ico-rect',
      layerOps: {
        computeLayerDropPlan: () => ({ valid: false }),
        executeLayerDrop: () => ({ applied: false }),
        isAncestorHidden: () => false,
        isAncestorLocked: () => false,
        isEffectivelyHidden: () => false,
        isEffectivelyLocked: () => false,
        validateLayerName: (n) => ({ valid: true, name: n }),
      },
    });
    const stats = panel.getVirtualStats();
    assert.equal(stats.totalVisibleRows, 120, 'layersPanel must hydrate all 120 logical rows when SSR is truncated');
    assert.ok(layersTree.querySelectorAll('[data-layer-id]').length < 120, 'Stage 16.3 virtualization must mount only the visible window plus overscan');
    assert.equal(layersTree.getAttribute('data-layers-truncated'), null);
    panel.destroy();
  } finally {
    globalThis.document = prevDoc;
    globalThis.Element = prevEl;
  }
});
