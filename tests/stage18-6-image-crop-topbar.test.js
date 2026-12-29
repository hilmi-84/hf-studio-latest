import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import ejs from 'ejs';

import {
  DEFAULT_IMAGE_CROP,
  IMAGE_SCALE_MODES,
  MIN_IMAGE_CROP_SIZE,
  computeImageDrawRects,
  createImageFill,
  normalizeImageCrop,
  validateFill,
  validateImageCrop,
} from '../packages/graphics-engine/src/index.js';
import { createDocumentEngine } from '../packages/document-engine/src/index.js';
import { renderSnapshotThumbnail } from '../packages/canvas-engine/src/index.js';
import {
  CROP_ASPECT_PRESETS,
  CROP_HANDLE_IDS,
  applyCropAspectRatio,
  buildCroppedFills,
  commitImageCrop,
  computeFullImageRectInNodeLocal,
  computeUndistortedNodeSize,
  copySelectionToClipboard,
  createHistoryManager,
  deriveInitialCropFromFill,
  duplicateSelection,
  getPrimaryImageFill,
  isCroppableImageNode,
  panCropImage,
  pasteFromClipboard,
  resizeCropHandle,
} from '../packages/editor-core/src/index.js';
import { APP_VERSION } from '../apps/server/src/services/workspaceService.js';

const ROOT = path.resolve(import.meta.dirname, '..');

function readText(relPath) {
  return fs.readFileSync(path.join(ROOT, relPath), 'utf8');
}

function makeImageDoc(overrides = {}) {
  const engine = createDocumentEngine();
  const doc = engine.createDocument({ name: overrides.docName || 'Stage 18.6 Crop Test' });
  const page = engine.createPage(doc.id, { name: 'Page 1' });
  const fill = createImageFill({
    assetId: overrides.assetId || 'asset_hero_001',
    scaleMode: overrides.scaleMode || IMAGE_SCALE_MODES.FILL,
    crop: overrides.crop || null,
  });
  const node = engine.createNode(page.id, {
    type: overrides.type || 'RECTANGLE',
    name: overrides.name || 'Hero Image',
    position: overrides.position || { x: 100, y: 80 },
    size: overrides.size || { width: 400, height: 300 },
    rotation: overrides.rotation || 0,
    fills: overrides.fills || [fill],
    metadata: overrides.metadata || { isImageLayer: true },
  });
  return { engine, doc, page, node, fill };
}

test('Stage 18.6: Version management & Node.js 26.15.1 migration configs are synchronized', () => {
  const pkg = JSON.parse(readText('package.json'));
  assert.equal(pkg.version, '0.16.0');
  assert.equal(APP_VERSION, '0.16.0');
  assert.equal(pkg.engines?.node, '>=26.15.1');
  assert.equal(readText('.nvmrc').trim(), '26.15.1');
  assert.equal(readText('.node-version').trim(), '26.15.1');
});

test('Stage 18.6: validateImageCrop and validateFill strictly reject malformed crop, scale, and offset values', () => {
  assert.equal(validateImageCrop(DEFAULT_IMAGE_CROP).valid, true);
  assert.equal(validateImageCrop({ x: 0.1, y: 0.2, width: 0.5, height: 0.4 }).valid, true);

  const badCases = [
    null,
    [],
    '0,0,1,1',
    { x: -0.1, y: 0, width: 0.5, height: 0.5 },
    { x: 0, y: -0.01, width: 0.5, height: 0.5 },
    { x: 0.8, y: 0, width: 0.5, height: 0.5 }, // x + w > 1
    { x: 0, y: 0.7, width: 0.5, height: 0.5 }, // y + h > 1
    { x: 0, y: 0, width: 0.001, height: 0.5 }, // below min size
    { x: 0, y: 0, width: 0.5, height: 0 }, // zero height
    { x: Number.NaN, y: 0, width: 0.5, height: 0.5 },
    { x: 0, y: Number.POSITIVE_INFINITY, width: 0.5, height: 0.5 },
    { x: '0.1', y: 0, width: 0.5, height: 0.5 },
    { x: 0, y: 0, width: 0.5, height: 0.5, storagePath: '/etc/passwd' },
    { x: 0, y: 0, width: 0.5, height: 0.5, filePath: '../secret.png' },
  ];

  for (const bad of badCases) {
    const res = validateImageCrop(bad);
    assert.equal(res.valid, false, `Expected invalid crop for ${JSON.stringify(bad)}`);
    if (bad !== null) {
      const fillCheck = validateFill({ type: 'IMAGE', assetId: 'asset_valid_1', scaleMode: 'CROP', crop: bad });
      assert.equal(fillCheck.valid, false, `Expected validateFill rejection for crop ${JSON.stringify(bad)}`);
    }
  }

  // Legacy IMAGE fills without crop (or crop: null) stay valid
  assert.equal(validateFill({ type: 'IMAGE', assetId: 'asset_legacy_1', scaleMode: 'FILL' }).valid, true);
  assert.equal(validateFill({ type: 'IMAGE', assetId: 'asset_legacy_2', scaleMode: 'FILL', crop: null }).valid, true);
  // Malformed scale / offset rejected
  assert.equal(validateFill({ type: 'IMAGE', assetId: 'asset_1', scale: 99 }).valid, false);
  assert.equal(validateFill({ type: 'IMAGE', assetId: 'asset_1', scale: Number.NaN }).valid, false);
  assert.equal(validateFill({ type: 'IMAGE', assetId: 'asset_1', offsetX: 12 }).valid, false);
  assert.equal(validateFill({ type: 'IMAGE', assetId: 'asset_1', offsetY: -12 }).valid, false);
});

test('Stage 18.6: normalizeImageCrop clamps safely into [0,1] without overflow', () => {
  const n1 = normalizeImageCrop({ x: 0.9, y: 0.9, width: 0.5, height: 0.5 });
  assert.ok(n1.x >= 0 && n1.y >= 0);
  assert.ok(n1.width >= MIN_IMAGE_CROP_SIZE && n1.height >= MIN_IMAGE_CROP_SIZE);
  assert.ok(n1.x + n1.width <= 1.0001);
  assert.ok(n1.y + n1.height <= 1.0001);
  assert.deepEqual(normalizeImageCrop(null), { x: 0, y: 0, width: 1, height: 1 });
});

test('Stage 18.6: isCroppableImageNode identifies image layers and rejects non-image / locked layers', () => {
  const { engine, page, node } = makeImageDoc();
  assert.equal(isCroppableImageNode(node), true);
  assert.ok(getPrimaryImageFill(node));

  const rectNoImg = engine.createNode(page.id, { type: 'RECTANGLE', name: 'Solid Box', fills: [{ type: 'SOLID', color: '#0D99FF' }] });
  const textNode = engine.createNode(page.id, { type: 'TEXT', name: 'Headline' });
  const lockedImg = engine.createNode(page.id, {
    type: 'RECTANGLE',
    name: 'Locked Image',
    locked: true,
    fills: [createImageFill({ assetId: 'asset_locked_1' })],
  });
  const emptyImg = engine.createNode(page.id, {
    type: 'RECTANGLE',
    name: 'Empty Image Fill',
    fills: [createImageFill({ assetId: null })],
  });

  assert.equal(isCroppableImageNode(rectNoImg), false);
  assert.equal(isCroppableImageNode(textNode), false);
  assert.equal(isCroppableImageNode(lockedImg), false);
  assert.equal(isCroppableImageNode(emptyImg), false);
});

test('Stage 18.6: deriveInitialCropFromFill avoids visual jump from FILL mode and preserves CROP mode', () => {
  // 1600x800 (2:1) image inside a 400x400 (1:1) box in FILL mode -> center 50% width visible
  const fill = createImageFill({ assetId: 'asset_wide', scaleMode: 'FILL' });
  const derived = deriveInitialCropFromFill(fill, { width: 400, height: 400 }, 1600, 800);
  assert.ok(Math.abs(derived.x - 0.25) < 0.001);
  assert.ok(Math.abs(derived.width - 0.5) < 0.001);
  assert.ok(Math.abs(derived.y - 0) < 0.001);
  assert.ok(Math.abs(derived.height - 1) < 0.001);

  const cropped = createImageFill({
    assetId: 'asset_wide',
    scaleMode: 'CROP',
    crop: { x: 0.1, y: 0.2, width: 0.4, height: 0.6 },
  });
  assert.deepEqual(deriveInitialCropFromFill(cropped, { width: 400, height: 400 }, 1600, 800), {
    x: 0.1,
    y: 0.2,
    width: 0.4,
    height: 0.6,
  });
});

test('Stage 18.6: All 8 crop handles, pan inside crop viewport, and aspect presets preserve bounds without distortion', () => {
  assert.deepEqual(CROP_HANDLE_IDS, ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w']);
  assert.deepEqual(CROP_ASPECT_PRESETS.map((p) => p.label), ['Freeform', '1:1', '4:3', '3:2', '16:9']);

  const start = { x: 0.2, y: 0.2, width: 0.6, height: 0.6 };
  const nodeSize = { width: 300, height: 300 };

  for (const handle of CROP_HANDLE_IDS) {
    const moved = resizeCropHandle(start, handle, { x: 25, y: 20 }, nodeSize, {
      aspectRatio: null,
      imageWidth: 1600,
      imageHeight: 900,
    });
    assert.equal(validateImageCrop(moved).valid, true, `Handle ${handle} produced invalid crop`);
  }

  // Pan image inside crop boundary clamps cleanly to [0, 1 - size]
  const pannedRight = panCropImage(start, { x: 9999, y: 0 }, nodeSize);
  assert.equal(pannedRight.x, 0);
  const pannedLeft = panCropImage(start, { x: -9999, y: 0 }, nodeSize);
  assert.ok(Math.abs(pannedLeft.x + pannedLeft.width - 1) < 0.001);

  // Aspect ratio presets keep exact image-pixel aspect ratio (no stretching)
  const iw = 1600;
  const ih = 900;
  for (const preset of CROP_ASPECT_PRESETS) {
    if (!preset.ratio) continue;
    const c = applyCropAspectRatio({ x: 0, y: 0, width: 1, height: 1 }, preset.ratio, iw, ih);
    assert.equal(validateImageCrop(c).valid, true);
    const actualRatio = (c.width * iw) / (c.height * ih);
    assert.ok(Math.abs(actualRatio - preset.ratio) < 0.01, `Ratio mismatch for ${preset.label}: ${actualRatio} vs ${preset.ratio}`);
    const undistorted = computeUndistortedNodeSize({ width: 400, height: 300 }, c, iw, ih);
    assert.ok(Math.abs(undistorted.width / undistorted.height - preset.ratio) < 0.01);
  }

  const fullRect = computeFullImageRectInNodeLocal({ x: 0.25, y: 0.2, width: 0.5, height: 0.5 }, { width: 200, height: 100 });
  assert.equal(fullRect.width, 400);
  assert.equal(fullRect.height, 200);
  assert.equal(fullRect.x, -100);
  assert.equal(fullRect.y, -40);
});

test('Stage 18.6: commitImageCrop records 1 atomic history entry, supports Undo/Redo, and leaves original assetId untouched', () => {
  const { engine, doc, node } = makeImageDoc({
    assetId: 'asset_original_99',
    scaleMode: IMAGE_SCALE_MODES.FILL,
    position: { x: 100, y: 100 },
    size: { width: 400, height: 300 },
  });
  const history = createHistoryManager({ documentEngine: engine, documentId: doc.id });

  const nextCrop = { x: 0.15, y: 0.1, width: 0.5, height: 0.7 };
  const result = commitImageCrop({
    documentEngine: engine,
    historyManager: history,
    nodeId: node.id,
    crop: nextCrop,
    nextPosition: { x: 140, y: 120 },
    nextSize: { width: 320, height: 240 },
  });

  assert.equal(result.ok, true);
  assert.equal(result.recorded, true);
  assert.equal(history.getHistoryState().undoCount, 1);

  const after = engine.getNode(node.id);
  assert.equal(after.fills[0].assetId, 'asset_original_99'); // non-destructive asset reference
  assert.equal(after.fills[0].scaleMode, 'CROP');
  assert.deepEqual(after.fills[0].crop, nextCrop);
  assert.deepEqual(after.size, { width: 320, height: 240 });

  // Undo restores original fill & size
  history.undo();
  const undone = engine.getNode(node.id);
  assert.equal(undone.fills[0].scaleMode, 'FILL');
  assert.deepEqual(undone.size, { width: 400, height: 300 });
  assert.equal(undone.fills[0].assetId, 'asset_original_99');

  // Redo reapplies cropped fill & size
  history.redo();
  const redone = engine.getNode(node.id);
  assert.equal(redone.fills[0].scaleMode, 'CROP');
  assert.deepEqual(redone.fills[0].crop, nextCrop);

  // Serialization & reload preserve crop metadata accurately
  const serialized = engine.serializeDocument(doc.id);
  const reloadedEngine = createDocumentEngine();
  const { document: reloadedDoc } = reloadedEngine.deserializeDocument(serialized);
  const reloadedNode = reloadedEngine.getNode(node.id);
  assert.deepEqual(reloadedNode.fills[0].crop, nextCrop);
  assert.equal(reloadedNode.fills[0].assetId, 'asset_original_99');
  assert.equal(reloadedEngine.validateDocument(reloadedDoc.id).valid, true);

  // Duplicate & copy/paste preserve crop metadata
  const dup = duplicateSelection({ documentEngine: reloadedEngine, nodeIds: [reloadedNode.id] });
  assert.equal(dup.nodeIds.length, 1);
  const dupNode = reloadedEngine.getNode(dup.nodeIds[0]);
  assert.deepEqual(dupNode.fills[0].crop, nextCrop);

  const clip = copySelectionToClipboard({ documentEngine: reloadedEngine, nodeIds: [reloadedNode.id] });
  const pasted = pasteFromClipboard({ documentEngine: reloadedEngine, documentId: reloadedDoc.id, targetPageId: reloadedDoc.activePageId, clipboardPayload: clip.payload || clip });
  assert.equal(pasted.nodeIds.length, 1);
  const pastedNode = reloadedEngine.getNode(pasted.nodeIds[0]);
  assert.deepEqual(pastedNode.fills[0].crop, nextCrop);
});

test('Stage 18.6: buildCroppedFills throws on invalid crop and rejects non-IMAGE fill', () => {
  const solid = [{ type: 'SOLID', color: '#FFFFFF' }];
  assert.throws(() => buildCroppedFills(solid, 0, { x: 0, y: 0, width: 1, height: 1 }));
  const img = [createImageFill({ assetId: 'asset_a' })];
  const valid = buildCroppedFills(img, 0, { x: 0.2, y: 0.1, width: 0.6, height: 0.8 });
  assert.equal(valid[0].scaleMode, 'CROP');
  assert.equal(valid[0].assetId, 'asset_a');
  assert.deepEqual(valid[0].crop, { x: 0.2, y: 0.1, width: 0.6, height: 0.8 });
});

test('Stage 18.6: computeImageDrawRects and renderSnapshotThumbnail forward cropped image draw rects consistently', () => {
  const crop = { x: 0.2, y: 0.1, width: 0.5, height: 0.6 };
  const fill = createImageFill({ assetId: 'asset_thumb_1', scaleMode: 'CROP', crop });
  const rects = computeImageDrawRects(fill, { x: 0, y: 0, width: 200, height: 120 }, 1000, 500);
  assert.equal(rects.sx, 200);
  assert.equal(rects.sy, 50);
  assert.equal(rects.sw, 500);
  assert.equal(rects.sh, 300);

  const { engine, doc } = makeImageDoc({
    assetId: 'asset_thumb_1',
    scaleMode: 'CROP',
    crop,
    size: { width: 200, height: 120 },
  });
  const snapshot = engine.serializeDocument(doc.id);
  const drawCalls = [];
  const noop = () => {};
  const mockCtx = {
    save: noop,
    restore: noop,
    setTransform: noop,
    fillRect: noop,
    beginPath: noop,
    moveTo: noop,
    lineTo: noop,
    arcTo: noop,
    quadraticCurveTo: noop,
    bezierCurveTo: noop,
    closePath: noop,
    fill: noop,
    stroke: noop,
    clip: noop,
    rect: noop,
    transform: noop,
    translate: noop,
    rotate: noop,
    scale: noop,
    setLineDash: noop,
    measureText: () => ({ width: 20 }),
    drawImage: (...args) => drawCalls.push(args),
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    globalAlpha: 1,
    font: '',
  };

  const renderErrors = [];
  renderSnapshotThumbnail(mockCtx, snapshot, {
    createEngine: createDocumentEngine,
    imageProvider: (id) => (id === 'asset_thumb_1'
      ? { status: 'loaded', image: { naturalWidth: 1000, naturalHeight: 500 }, width: 1000, height: 500 }
      : null),
    onError: (err) => renderErrors.push(err),
  });

  assert.deepEqual(renderErrors, []);
  assert.equal(drawCalls.length, 1);
  assert.equal(drawCalls[0][1], 200); // sx
  assert.equal(drawCalls[0][2], 50);  // sy
  assert.equal(drawCalls[0][3], 500); // sw
  assert.equal(drawCalls[0][4], 300); // sh
});

test('Stage 18.6: Topbar renders exact order [HF Frame dropdown] [Undo] [Redo] | [Title] [Saved] [HF Frame v0.16.0] without · Drafts or .topbar-center', async () => {
  const topbarPath = path.join(ROOT, 'apps', 'web', 'views', 'partials', 'topbar.ejs');
  const html = await ejs.renderFile(topbarPath, {
    health: { appVersion: APP_VERSION },
    docTitle: 'Draft Spec Landing Page',
    isOwner: true,
    isReadOnly: false,
  });

  assert.doesNotMatch(html, /class="topbar-center"/);
  assert.doesNotMatch(html, /data-field="doc-folder"/);
  assert.doesNotMatch(html, /·\s*Drafts/);
  assert.doesNotMatch(html, /·\s*All Files/);
  assert.doesNotMatch(html, /\sstyle="/i);
  assert.doesNotMatch(html, /\son[a-z]+=/i);

  // Project titles that naturally include the word "Draft" remain untouched
  assert.match(html, /Draft Spec Landing Page/);
  assert.match(html, new RegExp(`HF Frame v${APP_VERSION.replace(/\./g, '\\.')}`));

  const idxMenu = html.indexOf('id="main-menu"');
  const idxUndo = html.indexOf('data-action="undo"');
  const idxRedo = html.indexOf('data-action="redo"');
  const idxDivider = html.indexOf('class="topbar-divider"');
  const idxTitle = html.indexOf('data-field="doc-name"');
  const idxSaved = html.indexOf('data-field="autosave-status"');
  const idxVersion = html.indexOf('data-field="file-status"');

  assert.ok(idxMenu >= 0 && idxUndo > idxMenu && idxRedo > idxUndo);
  assert.ok(idxDivider > idxRedo && idxTitle > idxDivider);
  assert.ok(idxSaved > idxTitle && idxVersion > idxSaved);
});

test('Stage 18.6: Strict CSP checks on canvas-viewport and imageCropOverlay (no inline handlers or style attributes in EJS)', () => {
  const viewportEjs = readText('apps/web/views/partials/canvas-viewport.ejs');
  const fillEjs = readText('apps/web/views/partials/inspector/fill.ejs');
  assert.match(viewportEjs, /data-image-crop-overlay/);
  assert.match(fillEjs, /data-action="image-crop-enter"/);
  assert.doesNotMatch(viewportEjs, /\sstyle="/i);
  assert.doesNotMatch(viewportEjs, /\son[a-z]+=/i);
  assert.doesNotMatch(fillEjs, /\sstyle="/i);
  assert.doesNotMatch(fillEjs, /\son[a-z]+=/i);

  const layoutCss = readText('apps/web/public/css/layout.css');
  const editorCss = readText('apps/web/public/css/editor.css');
  assert.doesNotMatch(layoutCss, /\.topbar-center/);
  assert.doesNotMatch(layoutCss, /\.doc-folder/);
  assert.doesNotMatch(editorCss, /\.doc-folder/);
});

test('Stage 18.6: Isolated server validates crop persistence (400 malformed, 200 valid), reports v0.16.0 health, and renders clean topbar SSR', async () => {
  const os = await import('node:os');
  const { execFileSync } = await import('node:child_process');

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hf-stage18-6-'));
  const tmpDb = path.join(tmpDir, 'test.db');

  const childScript = `
    import assert from 'node:assert/strict';
    import { createApp } from './apps/server/src/app.js';
    import { bootstrapFirstAdmin, createSessionForUser } from './apps/server/src/services/authService.js';
    import { SESSION_COOKIE_NAME } from './apps/server/src/middleware/auth.js';
    import { createDocumentEngine } from './packages/document-engine/src/index.js';
    import { createImageFill } from './packages/graphics-engine/src/index.js';

    const app = createApp();
    let server;
    await new Promise((resolve) => {
      server = app.listen(0, '127.0.0.1', resolve);
    });
    const base = 'http://127.0.0.1:' + server.address().port;
    try {
      const healthRes = await fetch(base + '/api/health');
      assert.equal(healthRes.status, 200);
      const healthJson = await healthRes.json();
      assert.equal(healthJson.appVersion || healthJson.version, '0.16.0');

      const boot = await bootstrapFirstAdmin({
        email: 'stage186@example.com',
        password: 'StrongPassword186!',
        displayName: 'Stage186 Tester',
        username: 'stage186',
      });
      const userId = boot?.user?.id || boot?.id;
      const session = createSessionForUser(userId);
      const token = session?.rawToken || session?.token || '';
      const cookieHeader = (SESSION_COOKIE_NAME || 'hf_session') + '=' + encodeURIComponent(token);

      const filesRes = await fetch(base + '/files', { headers: { Cookie: cookieHeader } });
      assert.equal(filesRes.status, 200);
      const filesHtml = await filesRes.text();
      const csrfMatch = filesHtml.match(/name="csrf-token"\\s+content="([^"]+)"/);
      const csrf = csrfMatch ? csrfMatch[1] : '';
      const extraCookies = (filesRes.headers.getSetCookie?.() || []).map((c) => c.split(';')[0]).join('; ');
      const fullCookies = extraCookies ? cookieHeader + '; ' + extraCookies : cookieHeader;

      const createRes = await fetch(base + '/api/projects', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrf, Cookie: fullCookies },
        body: JSON.stringify({ title: 'Draft Crop Spec' }),
      });
      assert.ok(createRes.status === 200 || createRes.status === 201, 'create project failed: ' + createRes.status);
      const created = await createRes.json();
      const projectId = created.project?.id || created.id;
      const getProjRes = await fetch(base + '/api/projects/' + encodeURIComponent(projectId), {
        headers: { Cookie: fullCookies },
      });
      assert.equal(getProjRes.status, 200);
      const projPayload = await getProjRes.json();
      const baseSnap = projPayload.document;
      const initialRev = projPayload.project?.revision || created.project?.revision || 1;

      const makeSnap = (crop) => {
        const engine = createDocumentEngine();
        const { document: doc } = engine.deserializeDocument(baseSnap);
        const page = engine.getPage(doc.activePageId);
        engine.createNode(page.id, {
          type: 'RECTANGLE',
          name: 'Hero',
          position: { x: 10, y: 10 },
          size: { width: 200, height: 150 },
          fills: [createImageFill({ assetId: 'asset_server_1', scaleMode: 'CROP', crop })],
        });
        return JSON.parse(engine.serializeDocument(doc.id));
      };

      const badSnap = makeSnap({ x: 0.1, y: 0.1, width: 0.5, height: 0.5 });
      const badNodesList = Object.values(badSnap.nodes || badSnap.nodesById);
      const firstBadNode = badNodesList.find((n) => n?.name === 'Hero' && Array.isArray(n.fills) && n.fills[0]?.type === 'IMAGE');
      firstBadNode.fills[0].crop = { x: 0.9, y: 0.2, width: 0.5, height: 0.5 };

      const badSaveRes = await fetch(base + '/api/projects/' + encodeURIComponent(projectId) + '/document', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrf, Cookie: fullCookies },
        body: JSON.stringify({ expectedRevision: initialRev, snapshot: badSnap }),
      });
      assert.equal(badSaveRes.status, 400);
      const badSaveJson = await badSaveRes.json();
      assert.equal(badSaveJson.code, 'INVALID_DOCUMENT_SNAPSHOT');
      assert.match(JSON.stringify(badSaveJson), /crop/i);

      const okSnap = makeSnap({ x: 0.1, y: 0.2, width: 0.5, height: 0.6 });
      const okSaveRes = await fetch(base + '/api/projects/' + encodeURIComponent(projectId) + '/document', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrf, Cookie: fullCookies },
        body: JSON.stringify({ expectedRevision: initialRev, snapshot: okSnap }),
      });
      const okSaveText = await okSaveRes.text();
      assert.equal(okSaveRes.status, 200, 'okSave failed: ' + okSaveText);

      const canonicalUuid = String(projectId).replace(/^(design|doc)_/, '');
      const ssrPath = created.project?.canonicalUrl || ('/files/frame/' + encodeURIComponent(canonicalUuid));
      const ssrRes = await fetch(base + ssrPath, {
        headers: { Cookie: fullCookies },
      });
      assert.equal(ssrRes.status, 200);
      const ssrHtml = await ssrRes.text();
      assert.match(ssrHtml, /Draft Crop Spec/);
      assert.match(ssrHtml, /HF Frame v0\\.16\\.0/);
      assert.doesNotMatch(ssrHtml, /class="topbar-center"/);
      assert.doesNotMatch(ssrHtml, /data-field="doc-folder"/);
      assert.doesNotMatch(ssrHtml, /·\\s*Drafts/);
      assert.match(ssrHtml, /data-image-crop-overlay/);
      console.log('STAGE186_ISOLATED_OK');
    } finally {
      await new Promise((resolve) => server.close(resolve));
    }
  `;

  try {
    const out = execFileSync(process.execPath, ['--input-type=module', '-e', childScript], {
      cwd: ROOT,
      env: {
        ...process.env,
        NODE_ENV: 'test',
        HF_STUDIO_DB_PATH: tmpDb,
        HF_STUDIO_STORAGE_DIR: tmpDir,
      },
      encoding: 'utf8',
    });
    assert.match(out, /STAGE186_ISOLATED_OK/);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Stage 18.6 BUG-18.6-01 regression: late image decode recomputes FILL crop geometry when unedited and preserves edits once modified', async () => {
  const { registerHooks } = await import('node:module');
  const { pathToFileURL } = await import('node:url');
  registerHooks({
    resolve(specifier, context, nextResolve) {
      if (specifier.startsWith('/packages/')) {
        return {
          url: pathToFileURL(path.resolve(ROOT, specifier.slice(1))).href,
          shortCircuit: true,
        };
      }
      return nextResolve(specifier, context);
    },
  });
  const { createImageCropOverlay } = await import('../apps/web/public/js/editor/imageCropOverlay.js');
  const { createEventBus } = await import('../apps/web/public/js/core/eventBus.js');

  const prevDoc = globalThis.document;
  const prevWin = globalThis.window;
  const prevElement = globalThis.Element;

  class FakeEl {
    constructor(tag) {
      this.tagName = String(tag || 'div').toUpperCase();
      this.className = '';
      this.dataset = {};
      this.hidden = false;
      this.children = [];
      this.style = {};
      this.attrs = new Map();
      this.listeners = new Map();
      this.naturalWidth = 0;
      this.naturalHeight = 0;
      this.src = '';
      this.classList = {
        add: () => {},
        remove: () => {},
        toggle: () => {},
        contains: () => false,
      };
    }
    setAttribute(k, v) { this.attrs.set(k, String(v)); }
    getAttribute(k) { return this.attrs.get(k) || null; }
    appendChild(child) { this.children.push(child); return child; }
    replaceChildren(...nodes) { this.children = nodes; }
    addEventListener(type, fn, opts) {
      if (!this.listeners.has(type)) this.listeners.set(type, []);
      this.listeners.get(type).push({ fn, once: Boolean(opts?.once) });
    }
    removeEventListener(type, fn) {
      if (!this.listeners.has(type)) return;
      this.listeners.set(type, this.listeners.get(type).filter((l) => l.fn !== fn));
    }
    dispatch(type) {
      const list = [...(this.listeners.get(type) || [])];
      for (const entry of list) {
        if (entry.once) this.removeEventListener(type, entry.fn);
        entry.fn({ type });
      }
    }
  }

  globalThis.Element = FakeEl;
  globalThis.document = {
    createElement: (tag) => new FakeEl(tag),
  };
  globalThis.window = {
    addEventListener: () => {},
    removeEventListener: () => {},
  };

  try {
    const overlayEl = new FakeEl('div');
    const { engine, node } = makeImageDoc({
      assetId: 'asset_late_1',
      scaleMode: IMAGE_SCALE_MODES.FILL,
      size: { width: 400, height: 400 },
    });
    const bus = createEventBus();
    const state = {
      engine,
      isReadOnly: false,
      activeBottomMode: 'design',
      croppingImageNodeId: null,
      historyManager: createHistoryManager({ documentEngine: engine, documentId: node.documentId }),
    };
    const canvasEngine = {
      getCamera: () => ({ zoom: 1, x: 0, y: 0 }),
      getViewport: () => ({ width: 1200, height: 800 }),
      documentToViewport: (pt) => ({ ...pt }),
      requestRender: () => {},
    };
    const api = createImageCropOverlay({
      overlayEl,
      canvasEngine,
      imageCache: { getImageEntry: () => null }, // uncached image triggers fallback to node.size initially
      state,
      bus,
    });

    // Case 1: unedited session recomputes initial FILL crop once 1600x800 natural image decodes
    assert.equal(api.enter(node.id), true);
    assert.deepEqual(api.getState().crop, { x: 0, y: 0, width: 1, height: 1 });
    const stageEl = overlayEl.children[0];
    const ghostImg = stageEl.children[0];
    ghostImg.naturalWidth = 1600;
    ghostImg.naturalHeight = 800;
    ghostImg.dispatch('load');
    const afterLoad = api.getState().crop;
    assert.ok(Math.abs(afterLoad.x - 0.25) < 0.001, `Expected recomputed x=0.25, got ${afterLoad.x}`);
    assert.ok(Math.abs(afterLoad.width - 0.5) < 0.001, `Expected recomputed width=0.5, got ${afterLoad.width}`);
    api.cancel();

    // Case 2: user preset edit before load must NOT be overwritten when image finishes decoding
    assert.equal(api.enter(node.id), true);
    const stageEl2 = overlayEl.children[0];
    const ghostImg2 = stageEl2.children[0];
    api.applyPreset('16:9');
    const editedCrop = api.getState().crop;
    ghostImg2.naturalWidth = 1600;
    ghostImg2.naturalHeight = 800;
    ghostImg2.dispatch('load');
    assert.deepEqual(api.getState().crop, editedCrop);
    api.destroy();
  } finally {
    globalThis.document = prevDoc;
    globalThis.window = prevWin;
    globalThis.Element = prevElement;
  }
});

test('Stage 18.6 BUG-18.6-02 regression: graphicsInspector disables Crop image button in Dev Mode and for locked layers', () => {
  const src = readText('apps/web/public/js/components/graphicsInspector.js');
  assert.match(src, /const primaryNode = fillEligible\[0\] \|\| null;/);
  assert.match(
    src,
    /imgCropBtn\.disabled\s*=\s*ro\s*\|\|\s*state\?\.activeBottomMode === 'dev'\s*\|\|\s*!primaryNode\s*\|\|\s*Boolean\(primaryNode\.locked\)\s*\|\|\s*!primaryFill\.assetId;/,
  );
  assert.match(src, /if \(state\?\.isReadOnly \|\| state\?\.activeBottomMode === 'dev'\) return;/);
  assert.match(src, /if \(!node \|\| node\.locked\) return;/);
});

