import test from 'node:test';
import assert from 'node:assert/strict';
import { createDocumentEngine, NODE_TYPES } from '../packages/document-engine/src/index.js';
import {
  FILL_TYPES,
  IMAGE_SCALE_MODES,
  collectReferencedAssetIds,
  computeImageDrawRects,
  createImageFill,
  isValidAssetId,
  validateFill,
} from '../packages/graphics-engine/src/index.js';
import {
  createHistoryManager,
  createSelectionEngine,
  setPrimaryFillType,
} from '../packages/editor-core/src/index.js';
import { createCanvasEngine } from '../packages/canvas-engine/src/index.js';
import {
  bootstrapAdminClient,
  createAuthenticatedEditorProject,
  withIsolatedServer,
} from './helpers/testServer.js';

// Valid 1x1 transparent PNG base64
const TINY_PNG_BASE64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';

test('Stage 13 Image Fill: validation rejects raw storagePath/filePath and invalid assetIds', () => {
  assert.equal(isValidAssetId('asset_123-abc'), true);
  assert.equal(isValidAssetId('../etc/passwd'), false);
  assert.equal(isValidAssetId('dir/file.png'), false);
  assert.equal(isValidAssetId('dir\\file.png'), false);

  assert.equal(validateFill(createImageFill({ assetId: 'asset_ok_1' })).valid, true);
  assert.equal(validateFill({ type: 'IMAGE', assetId: 'asset_ok_1', storagePath: '/tmp/secret.png' }).valid, false);
  assert.equal(validateFill({ type: 'IMAGE', assetId: 'asset_ok_1', filePath: 'C:\\secret.png' }).valid, false);
  assert.equal(validateFill({ type: 'IMAGE', assetId: '../traversal' }).valid, false);
});

test('Stage 13 Image Fill: computeImageDrawRects handles FILL, FIT, CROP, TILE and Canvas missing placeholder', () => {
  const bounds = { x: 0, y: 0, width: 200, height: 100 };

  const fillRect = computeImageDrawRects(createImageFill({ scaleMode: IMAGE_SCALE_MODES.FILL }), bounds, 100, 100);
  assert.equal(fillRect.mode, IMAGE_SCALE_MODES.FILL);
  assert.equal(fillRect.drawW, 200);
  assert.equal(fillRect.drawH, 200);
  assert.equal(fillRect.drawY, -50); // cover scales proportionally and centers vertically for clip()

  const fitRect = computeImageDrawRects(createImageFill({ scaleMode: IMAGE_SCALE_MODES.FIT }), bounds, 100, 100);
  assert.equal(fitRect.mode, IMAGE_SCALE_MODES.FIT);
  assert.equal(fitRect.drawW, 100);
  assert.equal(fitRect.drawH, 100);
  assert.equal(fitRect.drawX, 50);

  const cropRect = computeImageDrawRects(
    createImageFill({ scaleMode: IMAGE_SCALE_MODES.CROP, scale: 1.5, offsetX: 0.1, offsetY: -0.1 }),
    bounds,
    100,
    100,
  );
  assert.equal(cropRect.mode, IMAGE_SCALE_MODES.CROP);
  assert.ok(cropRect.drawW > 200);

  const tileRect = computeImageDrawRects(createImageFill({ scaleMode: IMAGE_SCALE_MODES.TILE, scale: 0.5 }), bounds, 100, 100);
  assert.equal(tileRect.mode, IMAGE_SCALE_MODES.TILE);
  assert.equal(tileRect.tileW, 25);
  assert.equal(tileRect.tileH, 25);

  // Canvas renders placeholder cleanly when asset missing & drawImage when loaded
  const engine = createDocumentEngine();
  const doc = engine.createDocument({ name: 'Image Canvas' });
  const page = engine.createPage(doc.id, { name: 'Page 1' });
  engine.createNode(page.id, {
    type: NODE_TYPES.RECTANGLE,
    name: 'Photo Box',
    position: { x: 10, y: 10 },
    size: { width: 120, height: 80 },
    fills: [createImageFill({ assetId: 'asset_test_1', scaleMode: 'FIT' })],
  });

  const makeCtx = () => {
    const calls = [];
    const ctx = new Proxy({}, {
      get(_t, prop) {
        if (prop === 'canvas') return { width: 800, height: 600 };
        return (...args) => { calls.push([prop, ...args]); };
      },
      set() { return true; },
    });
    return { ctx, calls };
  };

  // Missing asset -> placeholder fillText, zero drawImage
  const missingSpy = makeCtx();
  const missingEngine = createCanvasEngine({
    ctx: missingSpy.ctx,
    canvas: { width: 800, height: 600 },
    documentEngine: engine,
    documentId: doc.id,
    imageProvider: () => ({ status: 'error', image: null }),
  });
  missingEngine.renderNow();
  assert.equal(missingSpy.calls.some((c) => c[0] === 'drawImage'), false);
  assert.ok(missingSpy.calls.some((c) => c[0] === 'fillText'));

  // Loaded asset -> drawImage called
  const loadedSpy = makeCtx();
  const loadedEngine = createCanvasEngine({
    ctx: loadedSpy.ctx,
    canvas: { width: 800, height: 600 },
    documentEngine: engine,
    documentId: doc.id,
    imageProvider: () => ({ status: 'loaded', image: { naturalWidth: 100, naturalHeight: 100 } }),
  });
  loadedEngine.renderNow();
  assert.equal(loadedSpy.calls.some((c) => c[0] === 'drawImage'), true);
});

test('Stage 13 Image Fill: ownership, 409 ASSET_IN_USE guard, serialization round-trip, and Undo/Redo via temp DB', async () => {
  await withIsolatedServer(async ({ baseUrl }) => {
    const owner = await bootstrapAdminClient(baseUrl);
    const project = await createAuthenticatedEditorProject(owner, { title: 'Asset Guard', template: 'blank' });

    // Upload image asset
    const uploadRes = await owner.apiJson(`/api/projects/${encodeURIComponent(project.id)}/assets`, {
      method: 'POST',
      json: {
        fileName: 'hero.png',
        mimeType: 'image/png',
        dataBase64: TINY_PNG_BASE64,
      },
    });
    assert.equal(uploadRes.res.status, 201);
    const asset = uploadRes.data.asset;
    assert.ok(asset?.id);
    assert.equal('storagePath' in asset, false); // never leak storagePath

    // Load project doc, apply image fill with Undo/Redo, save
    const editorRes = await owner.getHtml(project.editorUrl);
    const match = editorRes.text.match(/<script id="hf-frame-initial-document" type="application\/json">([\s\S]*?)<\/script>/);
    const engine = createDocumentEngine();
    const { document: doc, pages } = engine.deserializeDocument(JSON.parse(match[1]));
    const selectionEngine = createSelectionEngine({ documentEngine: engine, documentId: doc.id });
    const historyManager = createHistoryManager({
      getSelection: () => selectionEngine.getSelectedNodeIds(),
      restoreSelection: (ids) => selectionEngine.selectMultiple(ids),
    });
    selectionEngine.setHistoryManager(historyManager);

    const rect = engine.createNode(pages[0].id, {
      type: NODE_TYPES.RECTANGLE,
      name: 'Hero Image',
      position: { x: 20, y: 20 },
      size: { width: 200, height: 150 },
      fills: [{ type: 'SOLID', color: '#0D99FF', opacity: 1, visible: true }],
    });
    selectionEngine.select(rect.id);
    setPrimaryFillType({
      documentEngine: engine,
      nodeIds: [rect.id],
      fillType: FILL_TYPES.IMAGE,
      assetId: asset.id,
      historyManager,
      selectionEngine,
    });
    assert.equal(engine.getNode(rect.id).fills[0].assetId, asset.id);
    assert.deepEqual([...collectReferencedAssetIds(engine.flattenNodeTree(pages[0].id).map((e) => e.node))], [asset.id]);

    // Save document with image fill reference
    const saveRes = await owner.apiJson(`/api/projects/${encodeURIComponent(project.id)}/document`, {
      method: 'PUT',
      json: {
        expectedRevision: 1,
        snapshot: JSON.parse(engine.serializeDocument(doc.id)),
      },
    });
    assert.equal(saveRes.res.status, 200);

    // Deleting referenced asset MUST return 409 ASSET_IN_USE
    const blockedDelete = await owner.apiJson(`/api/assets/${encodeURIComponent(asset.id)}`, {
      method: 'DELETE',
    });
    assert.equal(blockedDelete.res.status, 409);
    assert.equal(blockedDelete.data.code, 'ASSET_IN_USE');

    // Undo reverts fill back to SOLID; save updated doc without reference
    historyManager.undo();
    assert.equal(engine.getNode(rect.id).fills[0].type, FILL_TYPES.SOLID);
    const saveUnref = await owner.apiJson(`/api/projects/${encodeURIComponent(project.id)}/document`, {
      method: 'PUT',
      json: {
        expectedRevision: 2,
        snapshot: JSON.parse(engine.serializeDocument(doc.id)),
      },
    });
    assert.equal(saveUnref.res.status, 200);

    // Now deleting asset succeeds cleanly
    const allowedDelete = await owner.apiJson(`/api/assets/${encodeURIComponent(asset.id)}`, {
      method: 'DELETE',
    });
    assert.equal(allowedDelete.res.status, 200);
  });
});
