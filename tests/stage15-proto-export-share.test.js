import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import {
  NODE_TYPES,
  createDocumentEngine,
} from '../packages/document-engine/src/index.js';
import {
  EXPORT_FORMATS,
  PROTOTYPE_ACTIONS,
  PROTOTYPE_DIRECTIONS,
  PROTOTYPE_SCROLL_MODES,
  PROTOTYPE_SCROLL_OPTIONS,
  PROTOTYPE_TRANSITIONS,
  PROTOTYPE_TRANSITION_OPTIONS,
  PROTOTYPE_TRIGGERS,
  addInteractionToNode,
  buildPdfFromJpegBytes,
  clampExportScale,
  collectPagePrototypeConnections,
  computeConnectionCurve,
  computeFrameScrollBounds,
  createPrototypeFlow,
  deletePrototypeFlow,
  generateSvgForExport,
  getDocumentFlows,
  getFramePrototypeScroll,
  getNodeExportSettings,
  getNodeInteractions,
  getPageExportSettings,
  normalizeExportSetting,
  reconcileFlowsAfterDeletion,
  removeNodeInteraction,
  resolveExportOutputDimensions,
  resolveExportTarget,
  resolvePreviewFlows,
  sanitizeExportFileName,
  sanitizeExternalUrl,
  setFramePrototypeScroll,
  setNodeExportSettings,
  setPageExportSettings,
  updateNodeInteraction,
  updatePrototypeFlow,
  validateInteractionTarget,
} from '../packages/editor-core/src/index.js';
import {
  TestHttpClient,
  bootstrapAdminClient,
  withIsolatedServer,
} from './helpers/testServer.js';

// Minimal valid 1x1 PNG binary
const TINY_PNG_BASE64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=';
// Minimal valid JPEG SOI/EOI markers (1x1 grayscale header-compatible bytes for magic byte verification)
const TINY_JPEG_BYTES = Buffer.from([
  0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01,
  0x01, 0x01, 0x00, 0x48, 0x00, 0x48, 0x00, 0x00, 0xff, 0xdb, 0x00, 0x43,
  0x00, 0x03, 0x02, 0x02, 0x03, 0x02, 0x02, 0x03, 0x03, 0x03, 0x03, 0x04,
  0x03, 0x03, 0x04, 0x05, 0x08, 0x05, 0x05, 0x04, 0x04, 0x05, 0x0a, 0x07,
  0x07, 0x06, 0x08, 0x0c, 0x0a, 0x0c, 0x0c, 0x0b, 0x0a, 0x0b, 0x0b, 0x0d,
  0x0e, 0x12, 0x10, 0x0d, 0x0e, 0x11, 0x0e, 0x0b, 0x0b, 0x10, 0x16, 0x10,
  0x11, 0x13, 0x14, 0x15, 0x15, 0x15, 0x0c, 0x0f, 0x17, 0x18, 0x16, 0x14,
  0x18, 0x12, 0x14, 0x15, 0x14, 0xff, 0xc0, 0x00, 0x0b, 0x08, 0x00, 0x01,
  0x00, 0x01, 0x01, 0x01, 0x11, 0x00, 0xff, 0xc4, 0x00, 0x14, 0x00, 0x01,
  0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00,
  0x00, 0x00, 0x00, 0x00, 0xff, 0xc4, 0x00, 0x14, 0x10, 0x01, 0x00, 0x00,
  0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00,
  0x00, 0x00, 0xff, 0xda, 0x00, 0x08, 0x01, 0x01, 0x00, 0x00, 0x3f, 0x00,
  0xbf, 0xff, 0xd9,
]);

function makeTwoFrameDocument() {
  const engine = createDocumentEngine();
  const doc = engine.createDocument({ name: 'Stage 15 Proto Test' });
  const page = engine.createPage(doc.id, { name: 'Main Page' });
  const frameA = engine.createNode(page.id, {
    type: NODE_TYPES.FRAME,
    name: 'Home',
    position: { x: 0, y: 0 },
    size: { width: 400, height: 600 },
    fills: [{ type: 'SOLID', color: '#1F2937', opacity: 1 }],
  });
  const btn = engine.createNode(page.id, {
    type: NODE_TYPES.RECTANGLE,
    name: 'CTA Button',
    parentId: frameA.id,
    position: { x: 40, y: 200 },
    size: { width: 160, height: 48 },
    fills: [{ type: 'SOLID', color: '#0D99FF', opacity: 1 }],
  });
  const label = engine.createNode(page.id, {
    type: NODE_TYPES.TEXT,
    name: 'Heading',
    parentId: frameA.id,
    position: { x: 40, y: 60 },
    size: { width: 280, height: 40 },
    text: { characters: 'Hello <SVG> & "World"', fontSize: 20, fontWeight: 600 },
  });
  const frameB = engine.createNode(page.id, {
    type: NODE_TYPES.FRAME,
    name: 'Details',
    position: { x: 520, y: 0 },
    size: { width: 400, height: 600 },
    fills: [{ type: 'SOLID', color: '#111827', opacity: 1 }],
  });
  return { engine, doc, page, frameA, frameB, btn, label };
}

test('Stage 15 Prototyping: triggers, actions, transitions (no Smart Animate), duplicates, flows, deletion safety & persistence', () => {
  const { engine, doc, page, frameA, frameB, btn } = makeTwoFrameDocument();

  // Verify Smart Animate is honestly omitted
  const transitionIds = PROTOTYPE_TRANSITION_OPTIONS.map((t) => t.id);
  assert.equal(transitionIds.includes('smart_animate'), false);
  assert.deepEqual(
    transitionIds.sort(),
    Object.values(PROTOTYPE_TRANSITIONS).sort(),
  );

  // External URL safety validation
  assert.equal(sanitizeExternalUrl('https://example.com/docs'), 'https://example.com/docs');
  assert.equal(sanitizeExternalUrl('mailto:team@example.com'), 'mailto:team@example.com');
  assert.equal(sanitizeExternalUrl('javascript:alert(1)'), null);
  assert.equal(sanitizeExternalUrl('data:text/html,<script>alert(1)</script>'), null);
  assert.equal(sanitizeExternalUrl('vbscript:msgbox(1)'), null);

  // Create interaction on button -> Frame B
  const addRes = addInteractionToNode(engine, btn.id, {
    trigger: PROTOTYPE_TRIGGERS.ON_CLICK,
    action: PROTOTYPE_ACTIONS.NAVIGATE_TO,
    destinationId: frameB.id,
    transition: {
      type: PROTOTYPE_TRANSITIONS.PUSH,
      direction: PROTOTYPE_DIRECTIONS.LEFT,
      durationMs: 350,
    },
  });
  assert.equal(addRes.ok, true);
  assert.equal(addRes.interaction.transition.type, 'push');
  assert.equal(addRes.interaction.transition.durationMs, 350);

  // Duplicate prevention
  const dupRes = addInteractionToNode(engine, btn.id, {
    trigger: PROTOTYPE_TRIGGERS.ON_CLICK,
    action: PROTOTYPE_ACTIONS.NAVIGATE_TO,
    destinationId: frameB.id,
  });
  assert.equal(dupRes.ok, false);

  // Reject unsafe external URL
  const unsafeLink = addInteractionToNode(engine, btn.id, {
    trigger: PROTOTYPE_TRIGGERS.WHILE_HOVERING,
    action: PROTOTYPE_ACTIONS.OPEN_EXTERNAL_LINK,
    externalUrl: 'javascript:alert(1)',
  });
  assert.equal(unsafeLink.ok, false);

  // Allow safe external link, scroll_to, open_overlay, close_overlay, back, on_drag, while_pressing
  assert.equal(addInteractionToNode(engine, frameA.id, {
    trigger: PROTOTYPE_TRIGGERS.WHILE_HOVERING,
    action: PROTOTYPE_ACTIONS.OPEN_EXTERNAL_LINK,
    externalUrl: 'https://hf.studio',
  }).ok, true);
  assert.equal(addInteractionToNode(engine, frameA.id, {
    trigger: PROTOTYPE_TRIGGERS.ON_DRAG,
    action: PROTOTYPE_ACTIONS.SCROLL_TO,
    destinationId: btn.id,
  }).ok, true);
  assert.equal(addInteractionToNode(engine, frameA.id, {
    trigger: PROTOTYPE_TRIGGERS.WHILE_PRESSING,
    action: PROTOTYPE_ACTIONS.OPEN_OVERLAY,
    destinationId: frameB.id,
    overlayPosition: 'center',
  }).ok, true);
  assert.equal(addInteractionToNode(engine, frameB.id, {
    trigger: PROTOTYPE_TRIGGERS.ON_CLICK,
    action: PROTOTYPE_ACTIONS.BACK,
  }).ok, true);

  // Update transition clamping
  const updRes = updateNodeInteraction(engine, btn.id, addRes.interaction.id, {
    transition: { type: 'slide_in', direction: 'top', durationMs: 99999 },
  });
  assert.equal(updRes.ok, true);
  assert.equal(updRes.interaction.transition.durationMs, 2500);

  // Connections & curve geometry
  const conns = collectPagePrototypeConnections(engine, page.id);
  assert.ok(conns.length >= 2);
  const curve = computeConnectionCurve(
    { x: 0, y: 0, width: 400, height: 600 },
    { x: 520, y: 0, width: 400, height: 600 },
  );
  assert.ok(curve.startX > 0 && curve.endX > curve.startX);

  // Multiple flows CRUD
  const flow1 = createPrototypeFlow(engine, doc.id, { startFrameId: frameA.id, name: 'Main Flow' });
  const flow2 = createPrototypeFlow(engine, doc.id, { startFrameId: frameB.id, name: 'Alt Flow' });
  assert.equal(flow1.ok, true);
  assert.equal(flow2.ok, true);
  assert.equal(getDocumentFlows(engine, doc.id).length, 2);

  const flowUpd = updatePrototypeFlow(engine, doc.id, flow1.flow.id, { name: 'Onboarding' });
  assert.equal(flowUpd.ok, true);
  assert.equal(flowUpd.flow.name, 'Onboarding');

  // Serialization round-trip preserves prototype flows and interactions
  const serialized = engine.serializeDocument(doc.id);
  const reloadedEngine = createDocumentEngine();
  const reloaded = reloadedEngine.deserializeDocument(serialized);
  assert.equal(getDocumentFlows(reloadedEngine, reloaded.document.id).length, 2);
  assert.equal(getNodeInteractions(reloadedEngine.getNode(btn.id)).length, 1);

  // Delete destination frame safely marks connection invalid and reconciles flows
  engine.deleteNode(frameB.id);
  const afterDeleteConns = collectPagePrototypeConnections(engine, page.id);
  const broken = afterDeleteConns.find((c) => c.interactionId === addRes.interaction.id);
  assert.equal(broken.valid, false);
  const btnValidation = validateInteractionTarget(
    engine,
    engine.getNode(btn.id),
    getNodeInteractions(engine.getNode(btn.id))[0],
  );
  assert.equal(btnValidation.valid, false);

  const previewFlows = resolvePreviewFlows(engine, doc.id);
  assert.equal(previewFlows.find((f) => f.id === flow2.flow.id).valid, false);
  reconcileFlowsAfterDeletion(engine, doc.id);
  assert.equal(getDocumentFlows(engine, doc.id).some((f) => f.id === flow2.flow.id), false);

  assert.equal(deletePrototypeFlow(engine, doc.id, flow1.flow.id).ok, true);
  assert.equal(removeNodeInteraction(engine, btn.id, addRes.interaction.id).ok, true);
});

test('Stage 15 Export Core: formats, bounds, filenames, SVG escaping, transparency, background & PDF 1.4 validity', () => {
  const { engine, page, frameA, btn, label } = makeTwoFrameDocument();

  assert.equal(clampExportScale(99), 4);
  assert.equal(clampExportScale(0.01), 0.25);

  const safeName = sanitizeExportFileName('../../etc/passwd<script>?.', { suffix: '@2x', extension: 'svg' });
  assert.equal(safeName.includes('..'), false);
  assert.equal(safeName.includes('/'), false);
  assert.equal(safeName.includes('<'), false);
  assert.ok(safeName.endsWith('.svg'));

  // Persist export configs on node & page
  const nodeCfg = setNodeExportSettings(engine, frameA.id, [
    { format: 'png', scale: 2, transparent: true },
    { format: 'svg', transparent: false, backgroundColor: '#123456' },
  ]);
  assert.equal(nodeCfg.ok, true);
  assert.equal(getNodeExportSettings(engine.getNode(frameA.id)).length, 2);

  const pageCfg = setPageExportSettings(engine, page.id, [{ format: 'pdf', scale: 1 }]);
  assert.equal(pageCfg.ok, true);
  assert.equal(getPageExportSettings(engine.getPage(page.id)).length, 1);

  // Target bounds: single frame, multi-selection, page
  const frameTarget = resolveExportTarget(engine, { pageId: page.id, nodeIds: [frameA.id] });
  assert.equal(frameTarget.kind, 'node');
  assert.equal(frameTarget.bounds.width, 400);
  assert.equal(frameTarget.bounds.height, 600);

  const dims2x = resolveExportOutputDimensions(frameTarget.bounds, normalizeExportSetting({ format: 'png', scale: 2 }));
  assert.equal(dims2x.width, 800);
  assert.equal(dims2x.height, 1200);

  const dimsCustom = resolveExportOutputDimensions(frameTarget.bounds, normalizeExportSetting({ format: 'png', customWidth: 1000 }));
  assert.equal(dimsCustom.width, 1000);
  assert.equal(dimsCustom.height, 1500);

  const multiTarget = resolveExportTarget(engine, { pageId: page.id, nodeIds: [btn.id, label.id] });
  assert.equal(multiTarget.kind, 'selection');
  assert.ok(multiTarget.bounds.width >= 200);

  const pageTarget = resolveExportTarget(engine, { pageId: page.id, nodeIds: [] });
  assert.equal(pageTarget.kind, 'page');

  // SVG output: valid XML, escaped text, zero <script>, solid background when transparent=false
  const svgOpaque = generateSvgForExport(engine, frameTarget, { format: 'svg', transparent: false, backgroundColor: '#123456' });
  assert.ok(svgOpaque.startsWith('<?xml version="1.0" encoding="UTF-8"?>'));
  assert.ok(svgOpaque.includes('<svg '));
  assert.equal(/<script/i.test(svgOpaque), false);
  assert.ok(svgOpaque.includes('#123456'));
  assert.ok(svgOpaque.includes('&lt;SVG&gt; &amp; &quot;World&quot;'));

  const svgTrans = generateSvgForExport(engine, frameTarget, { format: 'svg', transparent: true });
  assert.equal(svgTrans.includes('#123456'), false);

  // PDF 1.4 binary builder validation
  const pdfBytes = buildPdfFromJpegBytes({
    jpegBytes: new Uint8Array(TINY_JPEG_BYTES),
    pixelWidth: 400,
    pixelHeight: 600,
    pageWidthPt: 400,
    pageHeightPt: 600,
  });
  const pdfText = Buffer.from(pdfBytes).toString('latin1');
  assert.ok(pdfText.startsWith('%PDF-1.4'));
  assert.ok(pdfText.includes('/Subtype /Image'));
  assert.ok(pdfText.includes('/DCTDecode'));
  assert.ok(pdfText.includes('xref'));
  assert.ok(pdfText.includes('startxref'));
  assert.ok(pdfText.trimEnd().endsWith('%%EOF'));
});

test('Stage 15 Sharing, Access Matrix, Closed Account System & Server Export Endpoints', async () => {
  await withIsolatedServer(async ({ baseUrl }) => {
    const owner = await bootstrapAdminClient(baseUrl);
    await owner.refreshCsrf('/files');

    // Create a second authenticated user (closed account admin provisioning)
    await owner.refreshCsrf('/admin/users/create');
    const createUserRes = await owner.postForm('/admin/users/create', {
      username: 'editor2',
      email: 'editor2@hf-fig.local',
      displayName: 'Second Editor',
      temporaryPassword: 'EditorPass123!',
      role: 'user',
    });
    assert.equal(createUserRes.status, 201);

    const editor2 = new TestHttpClient(baseUrl);
    await editor2.refreshCsrf('/login');
    const loginRes = await editor2.postForm('/login', {
      identifier: 'editor2',
      password: 'EditorPass123!',
    });
    assert.ok([302, 303].includes(loginRes.status));
    // First clear mandatory password change if enabled
    const afterLoginLocation = loginRes.headers.get('location') || '';
    if (afterLoginLocation.includes('settings') || afterLoginLocation.includes('forcePasswordChange')) {
      await editor2.refreshCsrf('/files/settings?forcePasswordChange=1');
      await editor2.postForm('/files/settings/password', {
        currentPassword: 'EditorPass123!',
        newPassword: 'EditorPass456!',
        confirmPassword: 'EditorPass456!',
      });
    }
    await editor2.refreshCsrf('/files');

    // Verify closed account system: NO public registration routes
    const guest = new TestHttpClient(baseUrl);
    for (const badRoute of ['/register', '/signup', '/api/auth/register', '/api/register']) {
      const r = await guest.request(badRoute, { method: 'GET' });
      assert.equal(r.status, 404, `Expected 404 for ${badRoute}`);
    }

    // Owner creates project
    const createProj = await owner.apiJson('/api/projects', {
      method: 'POST',
      json: { title: 'Shared Design Spec', template: 'showcase' },
    });
    assert.equal(createProj.res.status, 201);
    const project = createProj.data.project;
    const uuid = project.id.replace(/^doc_/, '');

    // Verify owner editor renders live Stage 15 controls (no placeholder tags)
    const editorPage = await owner.getHtml(`/files/frame/${uuid}`);
    assert.equal(editorPage.res.status, 200);
    assert.equal(editorPage.res.headers.get('cache-control'), 'no-store');
    assert.ok(editorPage.text.includes('data-action="present-prototype"'));
    assert.ok(editorPage.text.includes('data-action="open-share"'));
    assert.ok(editorPage.text.includes('data-component="prototype-panel"'));
    assert.ok(editorPage.text.includes('data-component="export-panel"'));
    assert.equal(editorPage.text.includes('share-placeholder'), false);
    assert.equal(editorPage.text.includes('present-placeholder'), false);

    // Owner share GET defaults to private / view
    const shareInit = await owner.apiJson(`/api/projects/${project.id}/share`);
    assert.equal(shareInit.res.status, 200);
    assert.equal(shareInit.data.share.visibility, 'private');
    assert.equal(shareInit.data.share.accessLevel, 'view');
    assert.equal(shareInit.data.share.viewUrl, `/share/view/frame/${uuid}`);
    assert.equal(shareInit.data.share.editUrl, `/share/edit/frame/${uuid}`);

    // Non-owner cannot read/modify share settings
    const nonOwnerShare = await editor2.apiJson(`/api/projects/${project.id}/share`);
    assert.equal(nonOwnerShare.res.status, 404);

    // PRIVATE matrix: guest denied, non-owner denied, owner allowed
    assert.equal((await guest.request(`/share/view/frame/${uuid}`)).status, 404);
    assert.equal((await guest.request(`/share/edit/frame/${uuid}`)).status, 404);
    assert.equal((await editor2.request(`/share/view/frame/${uuid}`)).status, 404);
    assert.equal((await editor2.request(`/share/edit/frame/${uuid}`)).status, 404);
    assert.equal((await owner.request(`/share/edit/frame/${uuid}`)).status, 200);

    // Switch to Link + View
    const setLinkView = await owner.apiJson(`/api/projects/${project.id}/share`, {
      method: 'PUT',
      json: { visibility: 'link', accessLevel: 'view' },
    });
    assert.equal(setLinkView.res.status, 200);
    assert.equal(setLinkView.data.share.visibility, 'link');
    assert.equal(setLinkView.data.share.accessLevel, 'view');

    // Link + View: guest can view read-only, CANNOT save
    const guestViewHtml = await guest.getHtml(`/share/view/frame/${uuid}`);
    assert.equal(guestViewHtml.res.status, 200);
    assert.equal(guestViewHtml.res.headers.get('cache-control'), 'no-store');
    assert.ok(guestViewHtml.text.includes('Read-only'));
    const guestEditAttempt = await guest.apiJson(`/api/share/frame/${uuid}/document`, {
      method: 'PUT',
      json: { expectedRevision: 1, snapshot: {} },
    });
    assert.equal(guestEditAttempt.res.status, 401);

    const authViewAttempt = await editor2.apiJson(`/api/share/frame/${uuid}/document`, {
      method: 'PUT',
      json: { expectedRevision: 1, snapshot: {} },
    });
    assert.equal(authViewAttempt.res.status, 403);

    // CSRF rejection check on share mutation
    const badCsrf = await owner.apiJson(`/api/projects/${project.id}/share`, {
      method: 'PUT',
      csrfToken: 'invalid-token',
      json: { visibility: 'private', accessLevel: 'view' },
    });
    assert.equal(badCsrf.res.status, 403);

    // Switch to Link + Edit
    const setLinkEdit = await owner.apiJson(`/api/projects/${project.id}/share`, {
      method: 'PUT',
      json: { visibility: 'link', accessLevel: 'edit' },
    });
    assert.equal(setLinkEdit.res.status, 200);

    // Guest visiting /share/edit/frame/:uuid sees read-only + Sign in to edit CTA with safe ?next=
    const guestOnEdit = await guest.getHtml(`/share/edit/frame/${uuid}`);
    assert.equal(guestOnEdit.res.status, 200);
    assert.ok(guestOnEdit.text.includes('Sign in to edit'));
    assert.ok(guestOnEdit.text.includes(encodeURIComponent(`/share/edit/frame/${uuid}`)));

    // Authenticated non-owner gets FULL editor and can save changes (without spoofing _share)
    const authOnEdit = await editor2.getHtml(`/share/edit/frame/${uuid}`);
    assert.equal(authOnEdit.res.status, 200);
    assert.ok(authOnEdit.text.includes('Shared · Edit'));

    const loadedDoc = await editor2.apiJson(`/api/share/frame/${uuid}`);
    assert.equal(loadedDoc.res.status, 200);
    const spoofedSnapshot = structuredClone(loadedDoc.data.document);
    spoofedSnapshot.metadata = {
      ...(spoofedSnapshot.metadata || {}),
      _share: { visibility: 'private', accessLevel: 'view' },
    };
    const saveRes = await editor2.apiJson(`/api/share/frame/${uuid}/document`, {
      method: 'PUT',
      json: {
        expectedRevision: loadedDoc.data.project.revision,
        snapshot: spoofedSnapshot,
      },
    });
    assert.equal(saveRes.res.status, 200);

    // Verify _share was NOT spoofed by autosave
    const shareAfterSpoof = await owner.apiJson(`/api/projects/${project.id}/share`);
    assert.equal(shareAfterSpoof.data.share.visibility, 'link');
    assert.equal(shareAfterSpoof.data.share.accessLevel, 'edit');

    // Server Export endpoint tests (SVG, PNG, JPEG, PDF)
    await owner.refreshCsrf(`/files/frame/${uuid}`);
    const svgRes = await owner.request(`/api/projects/${project.id}/export`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-CSRF-Token': owner.csrfToken,
      },
      body: JSON.stringify({
        fileName: 'hero-export',
        setting: { format: 'svg', transparent: false, backgroundColor: '#FFFFFF' },
      }),
    });
    assert.equal(svgRes.status, 200);
    assert.ok(svgRes.headers.get('content-type').includes('image/svg+xml'));
    assert.equal(svgRes.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(svgRes.headers.get('cache-control'), 'no-store');
    assert.ok(svgRes.headers.get('content-disposition').startsWith('attachment; filename="'));
    const svgText = await svgRes.text();
    assert.ok(svgText.includes('<svg '));

    const pngRes = await owner.request(`/api/projects/${project.id}/export`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-CSRF-Token': owner.csrfToken,
      },
      body: JSON.stringify({
        fileName: 'hero-png',
        setting: { format: 'png', scale: 2 },
        rasterDataBase64: `data:image/png;base64,${TINY_PNG_BASE64}`,
      }),
    });
    assert.equal(pngRes.status, 200);
    assert.equal(pngRes.headers.get('content-type'), 'image/png');
    const pngBuf = Buffer.from(await pngRes.arrayBuffer());
    assert.equal(pngBuf[0], 0x89);
    assert.equal(pngBuf[1], 0x50);

    const pdfRes = await owner.request(`/api/projects/${project.id}/export`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-CSRF-Token': owner.csrfToken,
      },
      body: JSON.stringify({
        fileName: 'hero-pdf',
        setting: { format: 'pdf', scale: 1 },
        rasterDataBase64: `data:image/jpeg;base64,${TINY_JPEG_BYTES.toString('base64')}`,
        pixelWidth: 400,
        pixelHeight: 600,
      }),
    });
    assert.equal(pdfRes.status, 200);
    assert.equal(pdfRes.headers.get('content-type'), 'application/pdf');
    const pdfOut = await pdfRes.text();
    assert.ok(pdfOut.startsWith('%PDF-1.4'));
    assert.ok(pdfOut.trimEnd().endsWith('%%EOF'));

    // Reject forged PNG payload
    const badPng = await owner.request(`/api/projects/${project.id}/export`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-CSRF-Token': owner.csrfToken,
      },
      body: JSON.stringify({
        fileName: 'bad-png',
        setting: { format: 'png' },
        rasterDataBase64: 'data:image/png;base64,bm90YXBuZw==',
      }),
    });
    assert.equal(badPng.status, 400);

    // Guest SVG export works on shared link document
    await guest.refreshCsrf(`/share/view/frame/${uuid}`);
    const guestSvgRes = await guest.request(`/api/share/frame/${uuid}/export`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-CSRF-Token': guest.csrfToken,
      },
      body: JSON.stringify({
        fileName: 'shared-svg',
        setting: { format: 'svg', transparent: true },
      }),
    });
    assert.equal(guestSvgRes.status, 200);
    assert.ok(guestSvgRes.headers.get('content-type').includes('image/svg+xml'));

    // Duplicate resets share settings to Private
    const dupRes = await owner.apiJson(`/api/projects/${project.id}/duplicate`, { method: 'POST' });
    assert.equal(dupRes.res.status, 201);
    const dupShare = await owner.apiJson(`/api/projects/${dupRes.data.project.id}/share`);
    assert.equal(dupShare.data.share.visibility, 'private');

    // Immediate enforcement when reverting Link -> Private
    await owner.apiJson(`/api/projects/${project.id}/share`, {
      method: 'PUT',
      json: { visibility: 'private', accessLevel: 'view' },
    });
    assert.equal((await guest.request(`/share/view/frame/${uuid}`)).status, 404);
    assert.equal((await guest.request(`/share/edit/frame/${uuid}`)).status, 404);
    assert.equal((await editor2.request(`/share/edit/frame/${uuid}`)).status, 404);
    assert.equal((await guest.request(`/api/share/frame/${uuid}/export`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-CSRF-Token': guest.csrfToken,
      },
      body: JSON.stringify({ setting: { format: 'svg' } }),
    })).status, 404);
  });
});

test('Stage 15 templates keep zero inline style=, zero on*= handlers, and zero executable inline scripts', async () => {
  const templates = [
    'apps/web/views/partials/topbar.ejs',
    'apps/web/views/partials/right-inspector.ejs',
    'apps/web/views/partials/inspector/prototype.ejs',
    'apps/web/views/partials/inspector/export.ejs',
    'apps/web/views/partials/canvas-viewport.ejs',
    'apps/web/views/components/share-dialog.ejs',
    'apps/web/views/components/prototype-preview.ejs',
    'apps/web/views/pages/share-view.ejs',
    'apps/web/views/pages/prototype-player.ejs',
    'apps/web/views/pages/index.ejs',
  ];

  for (const relPath of templates) {
    const content = await readFile(path.resolve(relPath), 'utf8');
    assert.equal(/\sstyle\s*=/i.test(content), false, `Inline style= found in ${relPath}`);
    assert.equal(/\son[a-z]+\s*=/i.test(content), false, `Inline event handler found in ${relPath}`);
    const scriptTags = content.match(/<script\b[^>]*>[\s\S]*?<\/script>/gi) || [];
    for (const tag of scriptTags) {
      const isJson = /type\s*=\s*["']application\/json["']/i.test(tag);
      const isExternal = /\ssrc\s*=/i.test(tag);
      assert.ok(isJson || isExternal, `Unexpected inline script in ${relPath}: ${tag.slice(0, 80)}`);
    }
  }
});

test('Stage 15.1: Share dialog uses custom accessible dropdowns and single unified link without native select elements', async () => {
  const shareTpl = await readFile(path.resolve('apps/web/views/components/share-dialog.ejs'), 'utf8');
  assert.equal(/<select\b/i.test(shareTpl), false, 'Share dialog must use custom dropdowns, not native <select>');
  assert.ok(shareTpl.includes('data-share-dd="visibility"'));
  assert.ok(shareTpl.includes('data-share-dd="accessLevel"'));
  assert.ok(shareTpl.includes('role="listbox"'));
  assert.ok(shareTpl.includes('role="option"'));
  assert.equal(shareTpl.includes('data-share-link-tab="proto"'), false, 'Share dialog should only share the frame link');
  assert.ok(shareTpl.includes('hf-fig-btn share-done-btn'));

  const exportTpl = await readFile(path.resolve('apps/web/views/partials/inspector/export.ejs'), 'utf8');
  assert.ok(exportTpl.includes('data-export-configs-list'));
  assert.ok(exportTpl.includes('data-action="export-run"'));
  assert.ok(exportTpl.includes('data-action="export-toggle-preview"'));
  assert.ok(exportTpl.includes('data-export-preview-canvas'));

  const rightInspectorTpl = await readFile(path.resolve('apps/web/views/partials/right-inspector.ejs'), 'utf8');
  assert.ok(rightInspectorTpl.includes("action: 'export-add-setting'"));
});

test('Stage 15.1 integration: remove /design & /proto routes, enforce /share/frame & /share/proto, and Create Project modal popup', async () => {
  await withIsolatedServer(async ({ baseUrl }) => {
    const admin = await bootstrapAdminClient(baseUrl, {
      username: 'uxowner',
      email: 'uxowner@hf-studio.local',
      displayName: 'UX Owner',
      password: 'OwnerPassword123!',
    });

    // Empty /files and /files/recent show Create First Project opening create-project modal popup
    for (const route of ['/files', '/files/recent']) {
      const { res, text } = await admin.getHtml(route);
      assert.equal(res.status, 200, `${route} should render 200`);
      assert.ok(text.includes('data-open-modal="create-project"'), `${route} should open create-project modal`);
      assert.ok(text.includes('data-site-modal="create-project"'), `${route} should include create-project modal`);
      assert.ok(text.includes('Create First Project'), `${route} should show Create First Project CTA`);
      assert.ok(text.includes('HF Frame'), `${route} modal should list HF Frame`);
      assert.ok(text.includes('Coming Soon'), `${route} modal should list Coming Soon products`);
    }

    // GET /files/new is removed (404), POST /files/new redirects directly to editor
    const removedNew = await admin.request('/files/new', { redirect: 'manual' });
    assert.equal(removedNew.status, 404);

    const created = await admin.postForm('/files/new', {
      title: 'My Figma Project',
      product: 'frame',
      idempotencyKey: 'figma-style-urls-001',
    });
    assert.equal(created.status, 302);
    const editorLocation = created.headers.get('location') || '';
    const uuid = editorLocation.split('/').pop();
    assert.ok(uuid);

    const shareGet = await admin.apiJson(`/api/projects/doc_${uuid}/share`);
    assert.equal(shareGet.res.status, 200);
    assert.equal(shareGet.data.share.shareFrameUrl, `/share/frame/${uuid}`);
    assert.equal(shareGet.data.share.shareProtoUrl, `/share/proto/${uuid}`);
    assert.equal(shareGet.data.share.designUrl, undefined);
    assert.equal(shareGet.data.share.protoUrl, undefined);

    // Removed /design/*, /proto/*, and /share/view/proto/* routes MUST return 404 even for owner
    for (const removedRoute of [
      `/design/${uuid}`,
      `/design/${uuid}/My-Figma-Project?node-id=page_1&p=f&t=abc`,
      `/proto/${uuid}`,
      `/proto/${uuid}/My-Figma-Project?node-id=page_1`,
      `/share/view/proto/${uuid}`,
    ]) {
      const ownerRemoved = await admin.request(removedRoute, { redirect: 'manual' });
      assert.equal(ownerRemoved.status, 404, `Owner request to removed route ${removedRoute} must be 404`);
    }

    // Owner can open both /share/frame/:uuid and /share/proto/:uuid even while Private
    const ownerFrame = await admin.getHtml(`/share/frame/${uuid}`);
    assert.equal(ownerFrame.res.status, 200);
    assert.ok(ownerFrame.text.includes('data-component="share-dialog"'));

    const ownerProto = await admin.getHtml(`/share/proto/${uuid}`);
    assert.equal(ownerProto.res.status, 200);
    assert.ok(ownerProto.text.includes('data-component="prototype-player-app"'));
    assert.ok(ownerProto.text.includes('/static/js/pages/prototypePlayer.js'));

    // Guest cannot access private /share/frame/..., /share/proto/..., or removed /design/* & /proto/* (404, no leak)
    const guest = new TestHttpClient(baseUrl);
    for (const blockedRoute of [
      `/design/${uuid}`,
      `/design/${uuid}/My-Figma-Project?node-id=page_1&p=f&t=abc`,
      `/proto/${uuid}`,
      `/proto/${uuid}/My-Figma-Project`,
      `/share/frame/${uuid}`,
      `/share/proto/${uuid}`,
      `/share/view/proto/${uuid}`,
    ]) {
      const res = await guest.request(blockedRoute);
      assert.equal(res.status, 404, `Guest request to ${blockedRoute} must be 404`);
    }

    // Enable link + view -> guest can open read-only /share/frame/:uuid and /share/proto/:uuid, while /design/* and /proto/* stay 404
    const pubUpdate = await admin.apiJson(`/api/projects/doc_${uuid}/share`, {
      method: 'PUT',
      json: { visibility: 'link', accessLevel: 'view' },
    });
    assert.equal(pubUpdate.res.status, 200);
    assert.equal(pubUpdate.data.share.shareFrameUrl, `/share/frame/${uuid}`);
    assert.equal(pubUpdate.data.share.shareProtoUrl, `/share/proto/${uuid}`);

    assert.equal((await guest.request(`/design/${uuid}/My-Figma-Project?node-id=page_1&p=f&t=abc`)).status, 404);
    assert.equal((await guest.request(`/proto/${uuid}`)).status, 404);
    assert.equal((await guest.request(`/share/view/proto/${uuid}`)).status, 404);

    const guestUnifiedFrame = await guest.getHtml(`/share/frame/${uuid}`);
    assert.equal(guestUnifiedFrame.res.status, 200);
    assert.ok(guestUnifiedFrame.text.includes('hf-fig-app is-read-only'));
    assert.ok(guestUnifiedFrame.text.includes('data-component="left-sidebar"'));
    assert.ok(guestUnifiedFrame.text.includes('data-layers-tree'));
    assert.ok(guestUnifiedFrame.text.includes('data-component="right-inspector"'));
    assert.ok(guestUnifiedFrame.text.includes('data-component="export-panel"'));
    assert.ok(guestUnifiedFrame.text.includes('data-action="present-prototype"'));
    assert.ok(guestUnifiedFrame.text.includes(`"shareProtoUrl":"/share/proto/${uuid}"`));
    assert.ok(guestUnifiedFrame.text.includes('View only'));

    const guestUnifiedProto = await guest.getHtml(`/share/proto/${uuid}`);
    assert.equal(guestUnifiedProto.res.status, 200);
    assert.ok(guestUnifiedProto.text.includes('data-component="prototype-player-app"'));
    assert.ok(guestUnifiedProto.text.includes(`href="/share/frame/${uuid}"`));
    assert.ok(guestUnifiedProto.text.includes('Open design'));
    assert.ok(guestUnifiedProto.text.includes('#ico-eye'));

    const guestShareView = await guest.getHtml(`/share/view/frame/${uuid}`);
    assert.equal(guestShareView.res.status, 200);
    assert.ok(guestShareView.text.includes('hf-fig-app is-read-only'));
    assert.ok(guestShareView.text.includes(`"shareProtoUrl":"/share/proto/${uuid}"`));

    // Link + edit: guest on /share/frame/:uuid sees read-only unified editor + Sign in to edit
    const editUpdate = await admin.apiJson(`/api/projects/doc_${uuid}/share`, {
      method: 'PUT',
      json: { visibility: 'link', accessLevel: 'edit' },
    });
    assert.equal(editUpdate.res.status, 200);

    const guestEditFrame = await guest.getHtml(`/share/frame/${uuid}`);
    assert.equal(guestEditFrame.res.status, 200);
    assert.ok(guestEditFrame.text.includes('hf-fig-app is-read-only'));
    assert.ok(guestEditFrame.text.includes('Sign in to edit'));
    assert.ok(guestEditFrame.text.includes('data-component="left-sidebar"'));

    // Authenticated non-owner on Link + Edit gets editable unified editor on /share/frame/:uuid
    await admin.refreshCsrf('/admin/users/create');
    const createMemberRes = await admin.postForm('/admin/users/create', {
      username: 'unifiedmember',
      email: 'unifiedmember@hf-fig.local',
      displayName: 'Unified Share Editor',
      temporaryPassword: 'MemberPass123!',
      role: 'user',
    });
    assert.equal(createMemberRes.status, 201);
    const member = new TestHttpClient(baseUrl);
    await member.refreshCsrf('/login');
    const memberLogin = await member.postForm('/login', {
      identifier: 'unifiedmember',
      password: 'MemberPass123!',
    });
    assert.ok([302, 303].includes(memberLogin.status));
    const memberLoc = memberLogin.headers.get('location') || '';
    if (memberLoc.includes('settings') || memberLoc.includes('forcePasswordChange')) {
      await member.refreshCsrf('/files/settings?forcePasswordChange=1');
      await member.postForm('/files/settings/password', {
        currentPassword: 'MemberPass123!',
        newPassword: 'MemberPass456!',
        confirmPassword: 'MemberPass456!',
      });
    }
    const memberEditFrame = await member.getHtml(`/share/frame/${uuid}`);
    assert.equal(memberEditFrame.res.status, 200);
    assert.ok(!memberEditFrame.text.includes('hf-fig-app is-read-only'));
    assert.ok(memberEditFrame.text.includes('Shared · Edit'));

    // Link + edit: guest on /share/proto/:uuid sees BOTH Open design and Sign in to edit
    const guestEditProto = await guest.getHtml(`/share/proto/${uuid}`);
    assert.equal(guestEditProto.res.status, 200);
    assert.ok(guestEditProto.text.includes('Open design'));
    assert.ok(guestEditProto.text.includes('Sign in to edit'));
    assert.ok(guestEditProto.text.includes(`href="/share/frame/${uuid}"`));
  });
});

test('Stage 15.2 consistency: Export shows only on Frame selection, preview defaults collapsed, and all selects use unified custom dropdowns', async () => {
  const [
    rightInspectorTpl,
    exportInspectorTpl,
    editorCss,
    inspectorJs,
    exportPanelJs,
    shareViewJs,
    dropdownJs,
    dropdownsCss,
    prototypePanelJs,
    prototypePreviewJs,
    prototypePlayerJs,
    graphicsInspectorJs,
    componentInspectorJs,
  ] = await Promise.all([
    readFile(path.resolve('apps/web/views/partials/right-inspector.ejs'), 'utf8'),
    readFile(path.resolve('apps/web/views/partials/inspector/export.ejs'), 'utf8'),
    readFile(path.resolve('apps/web/public/css/editor.css'), 'utf8'),
    readFile(path.resolve('apps/web/public/js/components/inspector.js'), 'utf8'),
    readFile(path.resolve('apps/web/public/js/components/exportPanel.js'), 'utf8'),
    readFile(path.resolve('apps/web/public/js/pages/shareView.js'), 'utf8'),
    readFile(path.resolve('apps/web/public/js/components/dropdown.js'), 'utf8'),
    readFile(path.resolve('apps/web/public/css/components/dropdowns.css'), 'utf8'),
    readFile(path.resolve('apps/web/public/js/components/prototypePanel.js'), 'utf8'),
    readFile(path.resolve('apps/web/public/js/editor/prototypePreview.js'), 'utf8'),
    readFile(path.resolve('apps/web/public/js/pages/prototypePlayer.js'), 'utf8'),
    readFile(path.resolve('apps/web/public/js/components/graphicsInspector.js'), 'utf8'),
    readFile(path.resolve('apps/web/public/js/components/componentInspector.js'), 'utf8'),
  ]);

  // Export panel starts hidden in templates and toggles strictly on FRAME selection
  assert.match(rightInspectorTpl, /sectionId:\s*'export'[\s\S]*initiallyHidden:\s*true/);
  assert.ok(inspectorJs.includes("sectionsById.get('export')"));
  assert.ok(inspectorJs.includes("=== 'FRAME'"));
  assert.ok(exportPanelJs.includes("=== 'FRAME'"));
  assert.ok(exportPanelJs.includes('exportSectionEl.hidden = !isFrameSelected'));

  // Export preview defaults collapsed and Export button stays compact (28px)
  assert.ok(exportInspectorTpl.includes('export-preview-block is-collapsed'));
  assert.ok(exportInspectorTpl.includes('aria-expanded="false"'));
  assert.ok(exportInspectorTpl.includes('id="export-preview-stage" class="export-preview-stage" data-export-preview-stage hidden'));
  assert.ok(exportPanelJs.includes('let previewExpanded = false;'));
  assert.match(editorCss, /\.export-run-btn\s*\{[\s\S]*height:\s*28px;/);

  // Unified custom dropdown system covers every select variant including proto, preview, export, fill, component, share
  for (const selectorClass of [
    'select.dark-select',
    'select.site-select',
    'select.proto-select',
    'select.proto-preview-select',
    'select.hf-fig-select',
    'select.comp-select',
    'select.share-ro-select',
    'select.export-select-native',
  ]) {
    assert.ok(dropdownJs.includes(selectorClass), `dropdown.js must manage ${selectorClass}`);
  }

  assert.ok(prototypePanelJs.includes('initCustomSelects({ root: flowsListEl'));
  assert.ok(prototypePanelJs.includes('initCustomSelects({ root: interactionsListEl'));
  assert.ok(exportPanelJs.includes('initCustomSelects({ root: listEl'));
  assert.ok(prototypePreviewJs.includes('syncCustomSelect(flowSelectEl)'));
  assert.ok(prototypePlayerJs.includes('syncCustomSelect(scalingSelectEl)'));
  assert.ok(shareViewJs.includes('initCustomSelects()'));
  assert.ok(graphicsInspectorJs.includes('syncCustomSelect(fillTypeSelect)'));
  assert.ok(componentInspectorJs.includes('syncCustomSelect(targetSelect)'));
  assert.match(dropdownsCss, /\.hf-select-listbox[\s\S]*z-index:\s*1450;/);
});

test('Stage 15.8+ per-frame Prototype Preferences: Scroll overflow persistence, bounds, and player wiring', async () => {
  const { engine, page, frameA, frameB } = makeTwoFrameDocument();

  assert.deepEqual(
    PROTOTYPE_SCROLL_OPTIONS.map((o) => o.label),
    ['No scrolling', 'Horizontal', 'Vertical', 'Both directions'],
  );
  assert.deepEqual(
    Object.values(PROTOTYPE_SCROLL_MODES),
    ['none', 'horizontal', 'vertical', 'both'],
  );

  // Default is 'none' and independent per frame
  assert.equal(getFramePrototypeScroll(engine.getNode(frameA.id)), 'none');
  assert.equal(getFramePrototypeScroll(engine.getNode(frameB.id)), 'none');

  const setVert = setFramePrototypeScroll(engine, frameA.id, 'vertical');
  assert.equal(setVert.ok, true);
  assert.equal(getFramePrototypeScroll(engine.getNode(frameA.id)), 'vertical');
  assert.equal(getFramePrototypeScroll(engine.getNode(frameB.id)), 'none');

  // Clearing back to 'none' removes prototypeScroll key cleanly
  const setNone = setFramePrototypeScroll(engine, frameA.id, 'none');
  assert.equal(setNone.ok, true);
  assert.equal(engine.getNode(frameA.id).metadata?.prototypeScroll, undefined);

  // Scroll overflow bounds traverse childIds (world coordinates relative to frame)
  engine.createNode(page.id, {
    type: NODE_TYPES.RECTANGLE,
    name: 'Overflow Child',
    parentId: frameA.id,
    position: { x: 460, y: 780 },
    size: { width: 140, height: 120 },
  });
  assert.deepEqual(
    computeFrameScrollBounds(engine, engine.getNode(frameA.id)),
    { maxX: 200, maxY: 300 },
  );

  // Unknown mode normalizes safely to 'none'; non-FRAME nodes are rejected
  const invalidMode = setFramePrototypeScroll(engine, frameA.id, 'diagonal');
  assert.equal(invalidMode.ok, true);
  assert.equal(invalidMode.scroll, 'none');
  const rectChild = engine.createNode(page.id, {
    type: NODE_TYPES.RECTANGLE,
    name: 'Not A Frame',
    position: { x: 0, y: 0 },
    size: { width: 40, height: 40 },
  });
  assert.equal(setFramePrototypeScroll(engine, rectChild.id, 'vertical').ok, false);

  const [protoTpl, protoPanelJs, protoPreviewJs, protoPlayerJs] = await Promise.all([
    readFile(path.resolve('apps/web/views/partials/inspector/prototype.ejs'), 'utf8'),
    readFile(path.resolve('apps/web/public/js/components/prototypePanel.js'), 'utf8'),
    readFile(path.resolve('apps/web/public/js/editor/prototypePreview.js'), 'utf8'),
    readFile(path.resolve('apps/web/public/js/pages/prototypePlayer.js'), 'utf8'),
  ]);

  assert.ok(protoTpl.includes('data-proto-preferences-section'));
  assert.ok(protoTpl.includes('data-proto-scroll-select'));
  assert.ok(protoPanelJs.includes("payload?.source === 'frame-scroll-pref'"));
  assert.ok(protoPreviewJs.includes('computeFrameScrollBounds'));
  assert.ok(protoPlayerJs.includes('computeFrameScrollBounds'));
});

test('Stage 15.8+ 1 flow per frame: creating or moving a flow onto a frame overwrites its previous flow', () => {
  const { engine, doc, frameA, frameB } = makeTwoFrameDocument();

  const firstA = createPrototypeFlow(engine, doc.id, { startFrameId: frameA.id, name: 'Flow Old A' });
  assert.equal(firstA.ok, true);
  assert.equal(firstA.replacedFlows.length, 0);

  const flowB = createPrototypeFlow(engine, doc.id, { startFrameId: frameB.id, name: 'Flow B' });
  assert.equal(flowB.ok, true);
  assert.equal(getDocumentFlows(engine, doc.id).length, 2);

  // Creating a new flow on frameA overwrites Flow Old A, leaving 1 flow on frameA and 1 on frameB
  const secondA = createPrototypeFlow(engine, doc.id, { startFrameId: frameA.id, name: 'Flow New A' });
  assert.equal(secondA.ok, true);
  assert.equal(secondA.replacedFlows.length, 1);
  assert.equal(secondA.replacedFlows[0].id, firstA.flow.id);

  let flows = getDocumentFlows(engine, doc.id);
  assert.equal(flows.length, 2);
  assert.equal(flows.some((f) => f.id === firstA.flow.id), false);
  assert.equal(flows.find((f) => f.startFrameId === frameA.id)?.name, 'Flow New A');
  assert.equal(flows.find((f) => f.startFrameId === frameB.id)?.name, 'Flow B');

  // Reassigning Flow New A to frameB via updatePrototypeFlow overwrites Flow B on frameB
  const moved = updatePrototypeFlow(engine, doc.id, secondA.flow.id, { startFrameId: frameB.id });
  assert.equal(moved.ok, true);
  assert.equal(moved.replacedFlows.length, 1);
  assert.equal(moved.replacedFlows[0].id, flowB.flow.id);

  flows = getDocumentFlows(engine, doc.id);
  assert.equal(flows.length, 1);
  assert.equal(flows[0].id, secondA.flow.id);
  assert.equal(flows[0].startFrameId, frameB.id);
});

