import test from 'node:test';
import assert from 'node:assert/strict';
import { createDocumentEngine } from '../packages/document-engine/src/index.js';
import {
  bootstrapAdminClient,
  createAuthenticatedEditorProject,
  withIsolatedServer,
} from './helpers/testServer.js';

test('HTTP regression: landing page is public, auth-gated editor renders HF Frame showcase project, and APIs enforce auth', async () => {
  await withIsolatedServer(async ({ baseUrl }) => {
    const landingRes = await fetch(`${baseUrl}/`);
    assert.equal(landingRes.status, 200);
    const landingHtml = await landingRes.text();
    assert.match(landingHtml, /HF Studio/);
    assert.equal(/\sstyle="/i.test(landingHtml), false);
    assert.equal(/\son[a-z]+="/i.test(landingHtml), false);

    // Unauthenticated /api/documents must require auth in Stage 10.5
    const unauthDocs = await fetch(`${baseUrl}/api/documents`);
    assert.equal(unauthDocs.status, 401);

    const client = await bootstrapAdminClient(baseUrl);
    const project = await createAuthenticatedEditorProject(client, { title: 'Content', template: 'showcase' });

    const { res, text: html } = await client.getHtml(project.editorUrl);
    assert.equal(res.status, 200);

    assert.match(html, /<title>Content — HF Frame — Design Editor<\/title>/);
    assert.match(html, /data-stage="STAGE-10\.5"/);
    assert.match(html, /data-component="autosave-indicator"/);
    assert.match(html, /data-action="undo"[\s\S]*?disabled/);
    assert.match(html, /data-action="redo"[\s\S]*?disabled/);
    assert.equal(html.includes('data-action="undo-preview"'), false);
    assert.equal(html.includes('data-action="redo-preview"'), false);
    assert.match(html, /<canvas[\s\S]*?data-canvas-surface/);
    assert.match(html, /data-marquee-box/);
    assert.match(html, /data-rotate-handle/);
    for (const handle of ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w']) {
      assert.match(html, new RegExp(`data-resize-handle="${handle}"`));
    }
    assert.equal(html.includes('canvas-grid-layer'), false);
    assert.equal(html.includes('data-page-artboard='), false);
    assert.match(html, /\/assets\/aistudio\/Glossy_Gradient_Ribbon_Emblem_5668a563\.png/);
    assert.match(html, /<link rel="icon" type="image\/png" href="\/assets\/aistudio\/Glossy_Gradient_Ribbon_Emblem_5668a563\.png" \/>/);
    assert.equal(html.includes('figmi-mark.svg'), false);
    assert.equal(html.includes('hf-fig-mark.svg'), false);

    // Verify Stage 06 SSR layer attributes & icons exist with zero inline style/handlers
    assert.match(html, /id="ico-eye-off"/);
    assert.match(html, /id="ico-unlock"/);
    assert.match(html, /data-context-action="rename"/);
    assert.match(html, /data-context-action="duplicate"/);
    assert.match(html, /data-context-action="delete"/);
    assert.match(html, /aria-level="1"/);
    assert.match(html, /draggable="true"/);

    // Verify Stage 08/09 Right Inspector live controls & all-horizontal scrub handles exist
    for (const propInput of ['x', 'y', 'rotation', 'w', 'h', 'corner-radius', 'opacity', 'fill-opacity', 'stroke-width', 'stroke-visible', 'clip-content', 'font-size', 'line-height', 'letter-spacing', 'paragraph-spacing']) {
      assert.match(html, new RegExp(`data-prop-input="${propInput}"`));
    }
    for (const scrubHandle of ['x', 'y', 'rotation', 'w', 'h', 'corner-radius', 'opacity', 'fill-opacity', 'stroke-width', 'font-size', 'line-height', 'letter-spacing', 'paragraph-spacing']) {
      assert.match(html, new RegExp(`data-scrub-handle="${scrubHandle}"\\s+data-scrub-axis="x"`));
    }
    assert.match(html, /data-text-editor-overlay/);
    assert.match(html, /data-text-editor-input/);
    assert.match(html, /data-prop-select="font-family"/);
    assert.match(html, /data-prop-select="font-weight"/);
    assert.match(html, /data-prop-group="auto-resize"/);
    assert.equal(html.includes('data-scrub-axis="y"'), false);
    assert.equal(html.includes('prop-scrub-y'), false);
    assert.match(html, /data-action="toggle-aspect-lock"/);
    assert.match(html, /id="hf-fig-scrub-cursor"[^>]*data-scrub-cursor/);

    // Verify no inline style= or on*= attributes in rendered HTML
    assert.equal(/\sstyle="/i.test(html), false);
    assert.equal(/\son[a-z]+="/i.test(html), false);

    const inputsCssRes = await fetch(`${baseUrl}/static/css/components/inputs.css`);
    assert.equal(inputsCssRes.status, 200);
    const inputsCss = await inputsCssRes.text();
    assert.match(inputsCss, /body\.is-scrubbing-virtual/);
    assert.match(inputsCss, /cursor:\s*none\s*!important/);
    assert.match(inputsCss, /\.hf-fig-scrub-cursor[\s\S]*pointer-events:\s*none\s*!important/);

    // Verify serialized Document Engine payload embedded in page is valid
    const match = html.match(/<script id="hf-frame-initial-document" type="application\/json">([\s\S]*?)<\/script>/);
    assert.ok(match, 'Expected embedded #hf-frame-initial-document script tag');

    const engine = createDocumentEngine();
    const deserialized = engine.deserializeDocument(JSON.parse(match[1]));
    assert.equal(deserialized.document.name, 'Content');
    assert.equal(deserialized.pages.length, 3);
    assert.equal(engine.validateDocument(deserialized.document.id).valid, true);

    // Check assets, packages static route, API endpoints, and 404 page
    const logoRes = await fetch(`${baseUrl}/assets/aistudio/Glossy_Gradient_Ribbon_Emblem_5668a563.png`);
    assert.equal(logoRes.status, 200);
    assert.match(logoRes.headers.get('content-type') || '', /^image\/png/i);
    const legacyLogoRes = await fetch(`${baseUrl}/static/icons/figmi-mark.svg`);
    assert.equal(legacyLogoRes.status, 404);
    const oldSvgLogoRes = await fetch(`${baseUrl}/static/icons/hf-fig-mark.svg`);
    assert.equal(oldSvgLogoRes.status, 404);

    for (const staticPath of [
      '/packages/document-engine/src/index.js',
      '/packages/canvas-engine/src/index.js',
      '/packages/editor-core/src/index.js',
      '/static/js/editor/selectionOverlay.js',
      '/static/js/components/layersPanel.js',
      '/packages/editor-core/src/layers/layerOperations.js',
      '/packages/editor-core/src/properties/propertyOperations.js',
      '/packages/text-engine/src/index.js',
      '/static/js/editor/textEditor.js',
      '/packages/editor-core/src/history/index.js',
      '/static/js/core/autosave.js',
    ]) {
      const assetRes = await fetch(`${baseUrl}${staticPath}`);
      assert.equal(assetRes.status, 200, `Expected 200 OK for ${staticPath}`);
    }

    const healthRes = await fetch(`${baseUrl}/api/health`);
    assert.equal(healthRes.status, 200);
    const health = await healthRes.json();
    assert.equal(health.status, 'ok');
    assert.equal(health.app, 'hf-studio');
    assert.equal(health.stage, 'STAGE-10.5');
    assert.equal(health.database.connected, true);
    assert.ok(health.database.tableCount >= 7);

    const { res: docsRes, data: docsPayload } = await client.apiJson('/api/documents');
    assert.equal(docsRes.status, 200);
    assert.equal(Array.isArray(docsPayload.documents), true);
    assert.equal(docsPayload.documents.length, 1);

    const notFoundRes = await fetch(`${baseUrl}/this-page-does-not-exist`);
    assert.equal(notFoundRes.status, 404);
    const notFoundHtml = await notFoundRes.text();
    assert.match(notFoundHtml, /HF Frame/);
  });
});

test('Bug B Regression: contextMenu dismisses on capture-phase pointerdown, Escape, Tab, action click, reopen, and resize/blur', async () => {
  const { initContextMenu } = await import('../apps/web/public/js/components/contextMenu.js');
  const { createEventBus } = await import('../apps/web/public/js/core/eventBus.js');
  const { createDocumentEngine: makeEngine, createInitialDocument } = await import('../packages/document-engine/src/index.js');

  function makeEventEmitter() {
    const map = new Map();
    return {
      addEventListener(type, fn, opts) {
        const key = `${type}:${opts?.capture ? 'c' : 'b'}`;
        if (!map.has(key)) map.set(key, []);
        map.get(key).push(fn);
      },
      dispatch(type, event, phase = 'both') {
        if (phase === 'capture' || phase === 'both') {
          for (const fn of map.get(`${type}:c`) || []) fn(event);
        }
        if (phase === 'bubble' || phase === 'both') {
          for (const fn of map.get(`${type}:b`) || []) fn(event);
        }
      },
    };
  }

  class MockNode {}
  class MockElement extends MockNode {
    constructor(tag = 'div') {
      super();
      this.tagName = tag.toUpperCase();
      this.dataset = {};
      this.style = {};
      this.hidden = true;
      this.disabled = false;
      this.textContent = '';
      this._emitter = makeEventEmitter();
      this._children = new Set();
    }
    addEventListener(t, fn, o) { this._emitter.addEventListener(t, fn, o); }
    dispatch(t, e) { this._emitter.dispatch(t, e); }
    contains(target) { return target === this || this._children.has(target); }
    focus() { globalThis.document.activeElement = this; }
    setAttribute() {}
    getBoundingClientRect() { return { left: 0, top: 0, width: 204, height: 180 }; }
    closest() { return null; }
    querySelector() { return null; }
    querySelectorAll() { return []; }
  }

  const menuEl = new MockElement('div');
  menuEl.hidden = true;
  const actionBtn = new MockElement('button');
  actionBtn.dataset.contextAction = 'zoom-100';
  actionBtn.textContent = 'Zoom to 100%';
  actionBtn.closest = (sel) => (sel === '[data-context-action]' ? actionBtn : null);
  menuEl._children.add(actionBtn);
  menuEl.querySelectorAll = (sel) => (sel === '[role="menuitem"]:not(:disabled)' ? [actionBtn] : []);

  const canvasSurface = new MockElement('canvas');
  canvasSurface.getBoundingClientRect = () => ({ left: 0, top: 0, width: 800, height: 600 });
  const canvasArea = new MockElement('main');
  canvasArea.querySelector = (sel) => (sel === '[data-canvas-surface]' ? canvasSurface : null);
  canvasSurface.closest = (sel) => (sel === '[data-component="canvas-viewport"]' ? canvasArea : null);
  const outsideEl = new MockElement('div');

  const docEmitter = makeEventEmitter();
  const winEmitter = makeEventEmitter();

  const prevDoc = globalThis.document;
  const prevWin = globalThis.window;
  const prevElement = globalThis.Element;
  const prevNode = globalThis.Node;

  globalThis.Node = MockNode;
  globalThis.Element = MockElement;
  globalThis.document = {
    activeElement: null,
    querySelector: (sel) => (sel === '[data-component="context-menu"]' ? menuEl : null),
    addEventListener: (t, fn, o) => docEmitter.addEventListener(t, fn, o),
  };
  globalThis.window = {
    innerWidth: 1000,
    innerHeight: 700,
    addEventListener: (t, fn, o) => winEmitter.addEventListener(t, fn, o),
  };

  try {
    const engine = makeEngine();
    const doc = createInitialDocument(engine);
    const bus = createEventBus();
    const emitted = [];
    bus.on('zoom:set', (p) => emitted.push({ type: 'zoom:set', ...p }));

    const state = {
      engine,
      documentId: doc.id,
      openMenu: null,
      canvasEngine: { hitTest: () => null },
    };

    initContextMenu({ state, bus });

    // 1. Open near right/bottom edge -> clamped inside viewport
    docEmitter.dispatch('contextmenu', {
      target: canvasSurface,
      clientX: 980,
      clientY: 680,
      preventDefault() {},
    });
    assert.equal(menuEl.hidden, false);
    assert.equal(state.openMenu, 'context-menu');
    assert.equal(menuEl.style.left, `${1000 - 204 - 8}px`);
    assert.equal(menuEl.style.top, `${700 - 180 - 8}px`);

    // 2. Pointerdown INSIDE menu keeps menu open
    docEmitter.dispatch('pointerdown', { target: actionBtn }, 'capture');
    assert.equal(menuEl.hidden, false);

    // 3. Pointerdown on canvas (even when viewport calls preventDefault, no mousedown!) closes menu
    docEmitter.dispatch('pointerdown', { target: canvasSurface }, 'capture');
    assert.equal(menuEl.hidden, true);
    assert.equal(state.openMenu, null);

    // 4. Reopen and click outside element -> closes menu
    docEmitter.dispatch('contextmenu', { target: canvasSurface, clientX: 120, clientY: 140, preventDefault() {} });
    assert.equal(menuEl.hidden, false);
    docEmitter.dispatch('pointerdown', { target: outsideEl }, 'capture');
    assert.equal(menuEl.hidden, true);

    // 5. Reopen and press Escape (document-level) -> closes menu
    docEmitter.dispatch('contextmenu', { target: canvasSurface, clientX: 120, clientY: 140, preventDefault() {} });
    assert.equal(menuEl.hidden, false);
    docEmitter.dispatch('keydown', { key: 'Escape' });
    assert.equal(menuEl.hidden, true);

    // 6. Reopen and press Tab inside menu -> closes menu
    docEmitter.dispatch('contextmenu', { target: canvasSurface, clientX: 120, clientY: 140, preventDefault() {} });
    menuEl.dispatch('keydown', { key: 'Tab', preventDefault() {}, stopPropagation() {} });
    assert.equal(menuEl.hidden, true);

    // 7. Reopen and click menu action -> executes action & closes menu
    docEmitter.dispatch('contextmenu', { target: canvasSurface, clientX: 120, clientY: 140, preventDefault() {} });
    menuEl.dispatch('click', { target: actionBtn });
    assert.equal(menuEl.hidden, true);
    assert.deepEqual(emitted, [{ type: 'zoom:set', zoom: 1 }]);

    // 8. Reopen and right-click outside canvas/layer -> closes menu
    docEmitter.dispatch('contextmenu', { target: canvasSurface, clientX: 120, clientY: 140, preventDefault() {} });
    assert.equal(menuEl.hidden, false);
    docEmitter.dispatch('contextmenu', { target: outsideEl, clientX: 10, clientY: 10, preventDefault() {} });
    assert.equal(menuEl.hidden, true);

    // 9. Window blur & resize close open menu
    docEmitter.dispatch('contextmenu', { target: canvasSurface, clientX: 120, clientY: 140, preventDefault() {} });
    winEmitter.dispatch('blur', {});
    assert.equal(menuEl.hidden, true);
    docEmitter.dispatch('contextmenu', { target: canvasSurface, clientX: 120, clientY: 140, preventDefault() {} });
    winEmitter.dispatch('resize', {});
    assert.equal(menuEl.hidden, true);
  } finally {
    globalThis.document = prevDoc;
    globalThis.window = prevWin;
    globalThis.Element = prevElement;
    globalThis.Node = prevNode;
  }
});

test('Bug C Regression: viewport.js guards ctrl+click, Shift-deselect, lostpointercapture, blur, and deferred pointer capture', async () => {
  const { readFile } = await import('node:fs/promises');
  const viewportSrc = await readFile(new URL('../apps/web/public/js/editor/viewport.js', import.meta.url), 'utf8');
  const contextMenuSrc = await readFile(new URL('../apps/web/public/js/components/contextMenu.js', import.meta.url), 'utf8');
  const nodeRendererSrc = await readFile(new URL('../packages/canvas-engine/src/nodeRenderer.js', import.meta.url), 'utf8');

  assert.match(viewportSrc, /event\.ctrlKey/);
  assert.match(viewportSrc, /if \(!selectionEngine\.isSelected\(hitNode\.id\)\)/);
  assert.match(viewportSrc, /lostpointercapture/);
  assert.match(viewportSrc, /window\.addEventListener\('blur', onWindowBlur\)/);
  assert.match(viewportSrc, /function acquireCapture\(/);
  assert.match(contextMenuSrc, /addEventListener\('pointerdown',[\s\S]*capture:\s*true/);
  assert.equal(contextMenuSrc.includes("addEventListener('mousedown'"), false);
  assert.match(nodeRendererSrc, /applyNodeRotation\(ctx, node, -1\)/);
});
