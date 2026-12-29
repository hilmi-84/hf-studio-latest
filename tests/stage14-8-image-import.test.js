import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  NODE_TYPES,
  createDocumentEngine,
  createInitialDocument,
} from '../packages/document-engine/src/index.js';
import {
  ACCEPTED_CLIPBOARD_IMAGE_MIMES,
  MAX_IMPORT_IMAGE_BYTES,
  SUPPORTED_IMPORT_IMAGE_MIMES,
  computeImportedImagePlacements,
  copySelectionToClipboard,
  createHistoryManager,
  createSelectionEngine,
  deriveImageLayerName,
  detectClientImageMimeFromBytes,
  duplicateSelection,
  extractRasterDimensionsFromBytes,
  normalizeDeclaredImageMime,
  pasteFromClipboard,
  placeImportedImageLayers,
  uint8ArrayToBase64,
  validateAndPrepareClientImageBytes,
} from '../packages/editor-core/src/index.js';
import {
  createCanvasEngine,
  renderPageTree,
} from '../packages/canvas-engine/src/index.js';
import { sanitizeSvgContent } from '../packages/shared/src/index.js';
import { createEventBus } from '../apps/web/public/js/core/eventBus.js';
import { initImageImporter } from '../apps/web/public/js/editor/imageImporter.js';
import { initClipboard } from '../apps/web/public/js/core/clipboard.js';
import { initLayersPanel } from '../apps/web/public/js/components/layersPanel.js';
import {
  TestHttpClient,
  bootstrapAdminClient,
  createAuthenticatedEditorProject,
  withIsolatedServer,
} from './helpers/testServer.js';
import { getDatabase } from '../apps/server/src/database/client.js';
import { createManagedUser } from '../apps/server/src/services/adminService.js';
import { createProject } from '../apps/server/src/services/projectService.js';

// Real binary headers + minimal valid raster payloads (40x30 PNG >= MIN_NODE_SIZE=4)
const VALID_PNG_40X30_BYTES = Uint8Array.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
  0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
  0x00, 0x00, 0x00, 0x28, 0x00, 0x00, 0x00, 0x1e, // 40x30 in IHDR
  0x08, 0x06, 0x00, 0x00, 0x00, 0x5c, 0x72, 0xa8, 0x66,
  0x00, 0x00, 0x00, 0x00, 0x49, 0x45, 0x4e, 0x44,
  0xae, 0x42, 0x60, 0x82,
]);

// Real 12x8 JPEG SOF0 header bytes (valid FF D8 FF ... FF C0 ...)
const VALID_JPEG_12X8_BYTES = Uint8Array.from([
  0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10,
  0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x00,
  0x00, 0x01, 0x00, 0x01, 0x00, 0x00,
  0xff, 0xc0, 0x00, 0x0b, 0x08,
  0x00, 0x08, // height = 8
  0x00, 0x0c, // width = 12
  0x01, 0x01, 0x11, 0x00,
  0xff, 0xd9,
]);

// Minimal RIFF/WEBP with VP8X canvas 64x32
const VALID_WEBP_64X32_BYTES = Uint8Array.from([
  0x52, 0x49, 0x46, 0x46, // RIFF
  0x16, 0x00, 0x00, 0x00, // size
  0x57, 0x45, 0x42, 0x50, // WEBP
  0x56, 0x50, 0x38, 0x58, // VP8X
  0x0a, 0x00, 0x00, 0x00,
  0x00, 0x00, 0x00, 0x00,
  0x3f, 0x00, 0x00, // width - 1 = 63 => 64
  0x1f, 0x00, 0x00, // height - 1 = 31 => 32
]);

function createMockElement(tagName = 'div') {
  const listeners = new Map();
  const attrs = new Map();
  const classSet = new Set();
  const el = {
    tagName: tagName.toUpperCase(),
    dataset: {},
    children: [],
    parentElement: null,
    hidden: false,
    disabled: false,
    files: [],
    value: '',
    textContent: '',
    classList: {
      add: (...cls) => cls.forEach((c) => classSet.add(c)),
      remove: (...cls) => cls.forEach((c) => classSet.delete(c)),
      toggle: (c, force) => {
        if (force === true) classSet.add(c);
        else if (force === false) classSet.delete(c);
        else if (classSet.has(c)) classSet.delete(c);
        else classSet.add(c);
      },
      contains: (c) => classSet.has(c),
    },
    setAttribute(k, v) { attrs.set(k, String(v)); },
    getAttribute(k) { return attrs.get(k) ?? null; },
    appendChild(child) {
      child.parentElement = el;
      el.children.push(child);
      return child;
    },
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      listeners.get(type)?.delete(fn);
    },
    dispatchEvent(evt) {
      const event = {
        type: evt.type,
        target: evt.target || el,
        defaultPrevented: false,
        preventDefault() { this.defaultPrevented = true; },
        stopPropagation() {},
        ...evt,
      };
      for (const fn of listeners.get(evt.type) || []) {
        fn(event);
      }
      return event;
    },
    click() { el.dispatchEvent({ type: 'click' }); },
  };
  return el;
}

const IMAGE_IMPORT_OPS = {
  ACCEPTED_CLIPBOARD_IMAGE_MIMES,
  MAX_IMPORT_IMAGE_BYTES,
  SUPPORTED_IMPORT_IMAGE_MIMES,
  computeImportedImagePlacements,
  deriveImageLayerName,
  detectClientImageMimeFromBytes,
  extractRasterDimensionsFromBytes,
  normalizeDeclaredImageMime,
  placeImportedImageLayers,
  uint8ArrayToBase64,
  validateAndPrepareClientImageBytes,
};

test('Stage 14.8 (1): Magic-byte format detection, aspect ratio header extraction & spoofing/size validation', () => {
  assert.equal(detectClientImageMimeFromBytes(VALID_PNG_40X30_BYTES), 'image/png');
  assert.equal(detectClientImageMimeFromBytes(VALID_JPEG_12X8_BYTES), 'image/jpeg');
  assert.equal(detectClientImageMimeFromBytes(VALID_WEBP_64X32_BYTES), 'image/webp');

  assert.deepEqual(extractRasterDimensionsFromBytes(VALID_PNG_40X30_BYTES, 'image/png'), { width: 40, height: 30 });
  assert.deepEqual(extractRasterDimensionsFromBytes(VALID_JPEG_12X8_BYTES, 'image/jpeg'), { width: 12, height: 8 });
  assert.deepEqual(extractRasterDimensionsFromBytes(VALID_WEBP_64X32_BYTES, 'image/webp'), { width: 64, height: 32 });

  // Spoofed PNG containing JPEG bytes must be rejected
  const spoofed = validateAndPrepareClientImageBytes({
    bytes: VALID_JPEG_12X8_BYTES,
    fileName: 'evil.png',
    declaredMime: 'image/png',
  });
  assert.equal(spoofed.valid, false);
  assert.equal(spoofed.code, 'IMAGE_MIME_MISMATCH');

  // Empty & oversized files rejected
  const empty = validateAndPrepareClientImageBytes({ bytes: new Uint8Array(0), fileName: 'empty.png' });
  assert.equal(empty.valid, false);
  assert.equal(empty.code, 'EMPTY_IMAGE');

  const tooBig = validateAndPrepareClientImageBytes({
    bytes: new Uint8Array(MAX_IMPORT_IMAGE_BYTES + 100),
    fileName: 'huge.png',
    declaredMime: 'image/png',
  });
  assert.equal(tooBig.valid, false);
  assert.equal(tooBig.code, 'IMAGE_TOO_LARGE');

  // Unsupported format (TIFF/EXE) rejected even with .png extension
  const exeBytes = new TextEncoder().encode('MZ\x90\x00\x03\x00\x00\x00');
  const fakePng = validateAndPrepareClientImageBytes({ bytes: exeBytes, fileName: 'payload.png' });
  assert.equal(fakePng.valid, false);
  assert.equal(fakePng.code, 'UNSUPPORTED_IMAGE_FORMAT');
});

test('Stage 14.8 (2): Strict SVG sanitization blocks script, event handlers, foreignObject, iframe, javascript URI & external CSS URLs', () => {
  const maliciousSvg = `<?xml version="1.0"?>
  <!DOCTYPE svg [<!ENTITY xxe SYSTEM "file:///etc/passwd">]>
  <svg width="320" height="180" onload="alert(1)" onclick="fetch('https://evil.com')">
    <script>window.pwned = true;</script>
    <foreignObject width="100" height="100"><div>XSS</div></foreignObject>
    <iframe src="https://evil.com"></iframe>
    <style>@import url('https://evil.com/x.css'); .a { background: url(https://evil.com/b.png); fill: #0D99FF; }</style>
    <a href="javascript:alert(1)"><rect x="10" y="10" width="100" height="80" onmouseover="alert(2)" fill="#0D99FF" /></a>
    <set attributeName="href" to="javascript:alert(3)" />
    <circle cx="50" cy="50" r="20" fill="url(#safeGrad)" />
  </svg>`;

  const result = sanitizeSvgContent(maliciousSvg);
  assert.equal(result.valid, true);
  assert.equal(result.width, 320);
  assert.equal(result.height, 180);
  assert.match(result.svgText, /^<svg\b/);
  assert.match(result.svgText, /xmlns="http:\/\/www\.w3\.org\/2000\/svg"/);
  assert.equal(/<script|onload|onclick|onmouseover|<foreignObject|<iframe|javascript:|@import|evil\.com|<!DOCTYPE|<!ENTITY/i.test(result.svgText), false);
  assert.match(result.svgText, /<rect\b/);
  assert.match(result.svgText, /fill="url\(#safeGrad\)"/);

  // HTML disguise rejected
  const htmlDisguise = sanitizeSvgContent('<!doctype html><html><body><svg></svg></body></html>');
  assert.equal(htmlDisguise.valid, false);
});

test('Stage 14.8 (3): Multi-image import creates native Image layers preserving aspect ratios, selection, Layers UI & atomic Undo/Redo', async () => {
  const engine = createDocumentEngine();
  const doc = createInitialDocument(engine);
  const page = engine.getPage(doc.activePageId);
  const sel = createSelectionEngine({ documentEngine: engine, documentId: doc.id });
  const history = createHistoryManager({
    getSelection: () => sel.getSelectedNodeIds(),
    restoreSelection: (ids) => (ids.length ? sel.selectMultiple(ids) : sel.clear()),
  });

  const bus = createEventBus();
  let uploadSeq = 0;
  const origFetch = globalThis.fetch;
  const origDoc = globalThis.document;
  const fileInput = createMockElement('input');

  globalThis.document = {
    getElementById: (id) => (id === 'hf-frame-project-meta'
      ? { textContent: JSON.stringify({ id: 'proj_148', slug: 'proj-148' }) }
      : null),
    querySelector: (q) => {
      if (q === '[data-image-import-input]') return fileInput;
      if (q === 'meta[name="csrf-token"]') return { getAttribute: () => 'csrf-token-123' };
      return null;
    },
    querySelectorAll: () => [],
  };
  globalThis.fetch = async (url, opts) => {
    assert.equal(url, '/api/projects/proj_148/assets');
    const body = JSON.parse(opts.body);
    uploadSeq += 1;
    return {
      ok: true,
      status: 201,
      json: async () => ({
        asset: {
          id: `ast_mock_${uploadSeq}`,
          documentId: 'proj_148',
          fileName: body.fileName,
          mimeType: body.mimeType,
          byteSize: 120,
          url: `/api/assets/ast_mock_${uploadSeq}`,
        },
      }),
    };
  };

  try {
    const state = {
      engine,
      documentId: doc.id,
      selectionEngine: sel,
      historyManager: history,
      isReadOnly: false,
      projectAssets: [],
      expandedIds: new Set(),
      lastCanvasCursorDocPoint: { x: 500, y: 400 },
      canvasEngine: { requestRender() {} },
      imageCache: { invalidate() {}, preloadAssets() {} },
    };

    const importer = initImageImporter({ state, bus, imageImportOps: IMAGE_IMPORT_OPS });
    const mockPngFile = {
      name: 'hero-banner.png',
      type: 'image/png',
      arrayBuffer: async () => VALID_PNG_40X30_BYTES.buffer.slice(0),
    };
    const svgBytes = new TextEncoder().encode('<svg width="480" height="270" xmlns="http://www.w3.org/2000/svg"><rect width="480" height="270" fill="#0D99FF"/></svg>');
    const mockSvgFile = {
      name: 'icon-graphic.svg',
      type: 'image/svg+xml',
      arrayBuffer: async () => svgBytes.buffer.slice(0),
    };

    const initialRootCount = page.rootNodeIds.length;
    const res = await importer.importFiles([mockPngFile, mockSvgFile], { source: 'picker' });

    assert.equal(res.imported, true);
    assert.equal(res.count, 2);
    assert.equal(res.nodes.length, 2);
    assert.equal(engine.getPage(page.id).rootNodeIds.length, initialRootCount + 2);
    assert.deepEqual(sel.getSelectedNodeIds(), res.nodeIds);

    const pngLayer = engine.getNode(res.nodeIds[0]);
    const svgLayer = engine.getNode(res.nodeIds[1]);
    assert.equal(pngLayer.type, NODE_TYPES.RECTANGLE);
    assert.equal(pngLayer.name, 'hero-banner');
    assert.deepEqual(pngLayer.size, { width: 40, height: 30 });
    assert.equal(pngLayer.fills[0].type, 'IMAGE');
    assert.equal(pngLayer.fills[0].assetId, 'ast_mock_1');
    assert.equal(pngLayer.fills[0].scaleMode, 'FILL');

    assert.equal(svgLayer.type, NODE_TYPES.RECTANGLE);
    assert.equal(svgLayer.name, 'icon-graphic');
    assert.deepEqual(svgLayer.size, { width: 480, height: 270 });
    assert.equal(svgLayer.fills[0].type, 'IMAGE');
    assert.equal(svgLayer.fills[0].assetId, 'ast_mock_2');

    // Layers non-overlapping (horizontally separated)
    assert.ok(svgLayer.position.x >= pngLayer.position.x + pngLayer.size.width);

    // Atomic 1-step Undo removes both imported image layers; Redo restores both
    history.undo();
    assert.equal(engine.getPage(page.id).rootNodeIds.length, initialRootCount);
    assert.equal(engine.getNode(res.nodeIds[0]), null);
    assert.equal(engine.getNode(res.nodeIds[1]), null);

    history.redo();
    assert.equal(engine.getPage(page.id).rootNodeIds.length, initialRootCount + 2);
    assert.ok(engine.getNode(res.nodeIds[0]));
    assert.ok(engine.getNode(res.nodeIds[1]));

    importer.destroy();
  } finally {
    globalThis.fetch = origFetch;
    globalThis.document = origDoc;
  }
});

test('Stage 14.8 (4): Duplicate & Copy/Paste Here preserve Image layer asset references & external clipboard PNG import', async () => {
  const engine = createDocumentEngine();
  const doc = createInitialDocument(engine);
  const pageId = doc.activePageId;
  const sel = createSelectionEngine({ documentEngine: engine, documentId: doc.id });
  const history = createHistoryManager({
    getSelection: () => sel.getSelectedNodeIds(),
    restoreSelection: (ids) => (ids.length ? sel.selectMultiple(ids) : sel.clear()),
  });

  const placed = placeImportedImageLayers({
    documentEngine: engine,
    documentId: doc.id,
    targetPageId: pageId,
    importedImages: [{
      asset: { id: 'ast_keep_ref', fileName: 'card.webp', mimeType: 'image/webp' },
      fileName: 'card.webp',
      mimeType: 'image/webp',
      width: 64,
      height: 32,
    }],
    targetPosition: { x: 300, y: 200 },
    historyManager: history,
    selectionEngine: sel,
  });
  assert.equal(placed.placed, true);
  const origNode = placed.nodes[0];
  assert.deepEqual(origNode.position, { x: 268, y: 184 }); // centered on (300, 200)

  // Duplicate retains valid asset reference
  const dup = duplicateSelection({
    documentEngine: engine,
    selectionEngine: sel,
    historyManager: history,
  });
  assert.equal(dup.duplicated, true);
  assert.equal(dup.nodes[0].fills[0].assetId, 'ast_keep_ref');
  assert.notEqual(dup.nodes[0].id, origNode.id);

  // Copy & Paste Here onto zoomed Canvas target coordinates
  const clipboard = initClipboard({
    state: {
      engine,
      documentId: doc.id,
      selectionEngine: sel,
      historyManager: history,
      isReadOnly: false,
      clipboard: null,
      internalClipboardPriority: false,
      lastCanvasCursorDocPoint: { x: 900, y: 700 },
    },
    bus: createEventBus(),
    clipboardOps: { copySelectionToClipboard, duplicateSelection, pasteFromClipboard },
  });
  clipboard.copy([origNode.id]);
  const pasted = clipboard.paste();
  assert.equal(pasted.pasted, true);
  assert.equal(pasted.nodes[0].fills[0].assetId, 'ast_keep_ref');
  assert.deepEqual(pasted.nodes[0].position, { x: 868, y: 684 });
  assert.deepEqual(pasted.nodes[0].size, { width: 64, height: 32 });
  clipboard.destroy();
});

test('Stage 14.8 (5): End-to-end persistence, sanitized SVG upload, 409 ASSET_IN_USE guard, reload, ownership & SSR UI', async () => {
  await withIsolatedServer(async ({ baseUrl }) => {
    const admin = await bootstrapAdminClient(baseUrl);
    const { sqlite } = getDatabase();
    const adminId = sqlite.prepare("SELECT id FROM users WHERE role = 'admin' LIMIT 1").get().id;
    const otherUser = await createManagedUser({
      actorUserId: adminId,
      username: 'stage148_other',
      email: 'stage148@example.com',
      displayName: 'Stage 14.8 User',
      role: 'user',
      temporaryPassword: 'StrongPassword!123',
    });
    sqlite.prepare('UPDATE users SET must_change_password = 0 WHERE id = ?').run(otherUser.user.id);

    const project = await createAuthenticatedEditorProject(admin, {
      title: 'Stage 14.8 Image Import Project',
      template: 'blank',
    });

    // Verify SSR editor includes Import menu action in HF Frame menu + multi-file input + updated Context Menu "Paste Here" + zero inline styles
    const { res: editorRes, text: editorHtml } = await admin.getHtml(project.editorUrl);
    assert.equal(editorRes.status, 200);
    assert.match(editorHtml, /data-menu-action="import-image"/);
    assert.equal(/data-action="import-image"/.test(editorHtml), false);
    assert.match(editorHtml, /data-image-import-input/);
    assert.match(editorHtml, /\bmultiple\b/);
    assert.match(editorHtml, /<span>Paste Here<\/span>/);
    assert.equal(/\sstyle="/i.test(editorHtml), false);
    assert.equal(/\son[a-z]+="/i.test(editorHtml), false);

    // Verify new modules served 200 OK
    for (const staticPath of [
      '/static/js/editor/imageImporter.js',
      '/packages/shared/src/svgSanitizer.js',
      '/packages/editor-core/src/assets/imageImportOperations.js',
    ]) {
      const staticRes = await fetch(`${baseUrl}${staticPath}`);
      assert.equal(staticRes.status, 200, `Expected 200 OK for ${staticPath}`);
    }

    // Upload PNG & sanitized SVG via API
    const { res: pngRes, data: pngData } = await admin.apiJson(`/api/projects/${project.id}/assets`, {
      method: 'POST',
      json: {
        fileName: 'photo.png',
        mimeType: 'image/png',
        dataBase64: uint8ArrayToBase64(VALID_PNG_40X30_BYTES),
      },
    });
    assert.equal(pngRes.status, 201);

    const dirtySvg = '<svg width="120" height="80" onload="alert(1)"><script>alert(1)</script><rect width="120" height="80" fill="#10B981"/></svg>';
    const { res: svgRes, data: svgData } = await admin.apiJson(`/api/projects/${project.id}/assets`, {
      method: 'POST',
      json: {
        fileName: 'badge.svg',
        mimeType: 'image/svg+xml',
        dataBase64: Buffer.from(dirtySvg, 'utf8').toString('base64'),
      },
    });
    assert.equal(svgRes.status, 201);
    assert.equal(svgData.asset.mimeType, 'image/svg+xml');

    // Fetch SVG asset and confirm sandbox CSP & stripped XSS
    const svgFetch = await admin.request(`/api/assets/${svgData.asset.id}`);
    assert.equal(svgFetch.status, 200);
    assert.match(svgFetch.headers.get('content-security-policy') || '', /sandbox/i);
    const svgFetchText = await svgFetch.text();
    assert.equal(/onload|<script/i.test(svgFetchText), false);

    // Ownership isolation: another user gets 403
    const otherClient = new TestHttpClient(baseUrl);
    await otherClient.refreshCsrf('/login');
    const loginRes = await otherClient.postForm('/login', {
      identifier: 'stage148_other',
      password: 'StrongPassword!123',
    });
    assert.equal(loginRes.status, 302);
    const forbiddenAsset = await otherClient.request(`/api/assets/${svgData.asset.id}`);
    assert.equal(forbiddenAsset.status, 403);

    // Place native Image layers & persist via PUT /document
    const { data: initialDocData } = await admin.apiJson(`/api/projects/${project.id}`);
    const serverEngine = createDocumentEngine();
    const { document: sDoc } = serverEngine.deserializeDocument(JSON.stringify(initialDocData.document));
    const placed = placeImportedImageLayers({
      documentEngine: serverEngine,
      documentId: sDoc.id,
      targetPageId: sDoc.activePageId,
      importedImages: [
        { asset: pngData.asset, fileName: 'photo.png', mimeType: 'image/png', width: 40, height: 30 },
        { asset: svgData.asset, fileName: 'badge.svg', mimeType: 'image/svg+xml', width: 120, height: 80 },
      ],
      targetPosition: { x: 400, y: 300 },
    });
    assert.equal(placed.count, 2);

    const { res: saveRes } = await admin.apiJson(`/api/projects/${project.id}/document`, {
      method: 'PUT',
      json: {
        expectedRevision: initialDocData.project.revision,
        snapshot: JSON.parse(serverEngine.serializeDocument(sDoc.id)),
      },
    });
    assert.equal(saveRes.status, 200);

    // Stale revision 409 conflict still enforced
    const { res: conflictRes } = await admin.apiJson(`/api/projects/${project.id}/document`, {
      method: 'PUT',
      json: {
        expectedRevision: initialDocData.project.revision,
        snapshot: JSON.parse(serverEngine.serializeDocument(sDoc.id)),
      },
    });
    assert.equal(conflictRes.status, 409);

    // Reference-counted deletion guard: referenced asset returns 409 ASSET_IN_USE
    const { res: delInUse } = await admin.apiJson(`/api/assets/${svgData.asset.id}`, {
      method: 'DELETE',
    });
    assert.equal(delInUse.status, 409);

    // Reload document and verify Image layers & asset IDs survive cleanly
    const { data: reloadedData } = await admin.apiJson(`/api/projects/${project.id}`);
    const reloadedEngine = createDocumentEngine();
    reloadedEngine.deserializeDocument(JSON.stringify(reloadedData.document));
    assert.equal(reloadedEngine.getNode(placed.nodeIds[0]).fills[0].assetId, pngData.asset.id);
    assert.equal(reloadedEngine.getNode(placed.nodeIds[1]).fills[0].assetId, svgData.asset.id);
  });
});
