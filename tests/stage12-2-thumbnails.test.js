import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { ENV } from '../apps/server/src/config/env.js';
import { getDatabase } from '../apps/server/src/database/client.js';
import { inspectDatabaseHealth } from '../apps/server/src/database/maintenance.js';
import {
  MAX_THUMBNAIL_BYTES,
  THUMBNAIL_HEIGHT,
  THUMBNAIL_WIDTH,
  detectThumbnailMimeFromMagicBytes,
  saveProjectThumbnail,
} from '../apps/server/src/services/thumbnailService.js';
import {
  createFolder,
  createProject,
  duplicateProject,
  duplicateProjectsBatch,
  emptyUserTrash,
  getProjectById,
  moveProject,
  moveProjectsBatch,
  permanentlyDeleteFolder,
  permanentlyDeleteProject,
  permanentlyDeleteTrashBatch,
  renameProject,
  restoreProject,
  saveProjectDocument,
  trashProject,
} from '../apps/server/src/services/projectService.js';
import {
  createManagedUser,
  deleteManagedUser,
} from '../apps/server/src/services/adminService.js';
import { createDocumentEngine } from '../packages/document-engine/src/index.js';
import {
  THUMBNAIL_DEFAULT_BACKGROUND,
  cloneDocumentSnapshot,
  computeThumbnailCamera,
  computeTreeBounds,
  createThumbnailScheduler,
  renderSnapshotThumbnail,
} from '../packages/canvas-engine/src/index.js';
import { initAutosave } from '../apps/web/public/js/core/autosave.js';
import {
  createProjectCardElement,
  initProjectThumbnailFallbacks,
} from '../apps/web/public/js/pages/files.js';
import {
  TestHttpClient,
  bootstrapAdminClient,
  createAuthenticatedEditorProject,
  withIsolatedServer,
} from './helpers/testServer.js';

function createValidPngBuffer(fillByte = 0x2a) {
  return Buffer.from([
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
    0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
    0x00, 0x00, 0x02, 0x80, 0x00, 0x00, 0x01, 0x90,
    fillByte, 0x06, 0x00, 0x00, 0x00, 0x11, 0x22, 0x33,
  ]);
}

function createValidWebpBuffer(tagByte = 0x41) {
  return Buffer.from([
    0x52, 0x49, 0x46, 0x46, // RIFF
    0x1c, 0x00, 0x00, 0x00,
    0x57, 0x45, 0x42, 0x50, // WEBP
    0x56, 0x50, 0x38, 0x20, // VP8
    0x10, 0x00, 0x00, 0x00,
    tagByte, 0x01, 0x02, 0x03, 0x04, 0x05, 0x06, 0x07,
    0x08, 0x09, 0x0a, 0x0b, 0x0c, 0x0d, 0x0e, 0x0f,
  ]);
}

function toDataUri(mime, buf) {
  return `data:${mime};base64,${buf.toString('base64')}`;
}

function createRecordingCtx() {
  const ops = [];
  let transform = [1, 0, 0, 1, 0, 0];
  const stateStack = [];
  return {
    ops,
    getTransform: () => transform,
    fillStyle: '#000000',
    strokeStyle: '#000000',
    lineWidth: 1,
    globalAlpha: 1,
    font: '12px sans-serif',
    textAlign: 'left',
    textBaseline: 'top',
    lineCap: 'butt',
    lineJoin: 'miter',
    save() {
      stateStack.push({
        transform: [...transform],
        fillStyle: this.fillStyle,
        strokeStyle: this.strokeStyle,
        lineWidth: this.lineWidth,
        globalAlpha: this.globalAlpha,
      });
    },
    restore() {
      const prev = stateStack.pop();
      if (prev) {
        transform = prev.transform;
        this.fillStyle = prev.fillStyle;
        this.strokeStyle = prev.strokeStyle;
        this.lineWidth = prev.lineWidth;
        this.globalAlpha = prev.globalAlpha;
      }
    },
    setTransform(a, b, c, d, e, f) {
      transform = [a, b, c, d, e, f];
      ops.push({ type: 'setTransform', args: [a, b, c, d, e, f] });
    },
    translate(x, y) {
      ops.push({ type: 'translate', args: [x, y] });
    },
    rotate(rad) {
      ops.push({ type: 'rotate', args: [rad] });
    },
    beginPath() {
      ops.push({ type: 'beginPath' });
    },
    closePath() {},
    moveTo(x, y) {
      ops.push({ type: 'moveTo', args: [x, y] });
    },
    lineTo(x, y) {
      ops.push({ type: 'lineTo', args: [x, y] });
    },
    bezierCurveTo() {},
    quadraticCurveTo() {},
    arcTo() {},
    rect(x, y, w, h) {
      ops.push({ type: 'rect', args: [x, y, w, h] });
    },
    fillRect(x, y, w, h) {
      ops.push({ type: 'fillRect', args: [x, y, w, h], fillStyle: this.fillStyle });
    },
    fill() {
      ops.push({ type: 'fill', fillStyle: this.fillStyle });
    },
    stroke() {
      ops.push({ type: 'stroke', strokeStyle: this.strokeStyle, lineWidth: this.lineWidth });
    },
    clip() {
      ops.push({ type: 'clip' });
    },
    setLineDash(dash) {
      ops.push({ type: 'setLineDash', args: [dash] });
    },
    ellipse() {
      ops.push({ type: 'ellipse' });
    },
    fillText(text, x, y) {
      ops.push({ type: 'fillText', text, x, y });
    },
    measureText(str) {
      return { width: String(str || '').length * 7 };
    },
  };
}

function createMiniBus() {
  const listeners = new Map();
  return {
    on(event, fn) {
      const list = listeners.get(event) || [];
      list.push(fn);
      listeners.set(event, list);
      return () => listeners.set(event, (listeners.get(event) || []).filter((f) => f !== fn));
    },
    emit(event, payload) {
      for (const fn of [...(listeners.get(event) || [])]) {
        fn(payload);
      }
    },
  };
}

function createMockElement(tagName) {
  const listeners = new Map();
  const attrs = new Map();
  const classes = new Set();
  const children = [];
  const el = {
    tagName: String(tagName).toUpperCase(),
    children,
    parentNode: null,
    className: '',
    href: '',
    src: '',
    alt: '',
    loading: '',
    decoding: '',
    draggable: true,
    hidden: false,
    complete: true,
    naturalWidth: 640,
    textContent: '',
    dataset: {},
    setAttribute(k, v) {
      attrs.set(k, String(v));
    },
    getAttribute(k) {
      return attrs.has(k) ? attrs.get(k) : null;
    },
    appendChild(child) {
      child.parentNode = el;
      children.push(child);
      return child;
    },
    classList: {
      add(name) {
        classes.add(name);
      },
      contains(name) {
        if (classes.has(name)) return true;
        return String(el.className || '').split(/\s+/).includes(name);
      },
    },
    closest(selector) {
      if (selector.startsWith('.')) {
        const cls = selector.slice(1);
        let cur = el;
        while (cur) {
          if (cur.classList?.contains(cls)) return cur;
          cur = cur.parentNode;
        }
      }
      return null;
    },
    addEventListener(type, fn) {
      const list = listeners.get(type) || [];
      list.push(fn);
      listeners.set(type, list);
    },
    dispatchEvent(evt) {
      for (const fn of listeners.get(evt.type) || []) {
        fn(evt);
      }
    },
  };
  return el;
}

async function loginClientWithTempPassword(baseUrl, identifier, tempPassword, permanentPassword = 'NewUserPass123!') {
  const client = new TestHttpClient(baseUrl);
  await client.refreshCsrf('/login');
  const loginRes = await client.postForm('/login', { identifier, password: tempPassword });
  assert.equal(loginRes.status, 302);
  await client.getHtml('/files/settings');
  const pwRes = await client.postForm('/files/settings/password', {
    currentPassword: tempPassword,
    newPassword: permanentPassword,
    confirmPassword: permanentPassword,
  });
  assert.equal(pwRes.status, 200);
  await client.getHtml('/files');
  return client;
}

test('Stage 12.2 Unit (R01–R05): isolated snapshot cloning, zero editor side effects, fit-to-content bounds & empty-state preview', () => {
  const liveEngine = createDocumentEngine();
  const doc = liveEngine.createDocument({ id: 'doc_iso-1', name: 'Iso Test' });
  const page = liveEngine.createPage(doc.id, {
    id: 'page_iso-1',
    name: 'Canvas Page',
    backgroundColor: '#1E1E1E',
    setActive: true,
  });

  liveEngine.createNode(page.id, {
    type: 'RECTANGLE',
    name: 'Hero Card',
    position: { x: 100, y: 200 },
    size: { width: 400, height: 240 },
    rotation: 30,
    fills: [{ type: 'SOLID', color: '#0D99FF', opacity: 1, visible: true }],
  });
  liveEngine.createNode(page.id, {
    type: 'LINE',
    name: 'Arrow',
    position: { x: 520, y: 220 },
    size: { width: 120, height: 0 },
    strokes: [{ type: 'SOLID', color: '#FFFFFF', width: 2, opacity: 1, visible: true }],
    metadata: { variant: 'arrow' },
  });
  liveEngine.createNode(page.id, {
    type: 'RECTANGLE',
    name: 'Hidden Rect',
    visible: false,
    position: { x: 5000, y: 5000 },
    size: { width: 900, height: 900 },
  });
  liveEngine.createNode(page.id, {
    type: 'TEXT',
    name: 'Headline',
    position: { x: 120, y: 240 },
    size: { width: 180, height: 32 },
    text: { characters: 'HF Fig Thumbnail' },
  });

  const beforeJson = liveEngine.serializeDocument(doc.id);
  const cloned = cloneDocumentSnapshot(beforeJson);
  assert.ok(cloned);
  assert.notEqual(cloned, JSON.parse(beforeJson));

  const ctx = createRecordingCtx();
  const result = renderSnapshotThumbnail(ctx, beforeJson, {
    createEngine: createDocumentEngine,
    width: THUMBNAIL_WIDTH,
    height: THUMBNAIL_HEIGHT,
  });

  assert.equal(result.empty, false);
  assert.equal(result.width, 640);
  assert.equal(result.height, 400);
  assert.equal(result.background, '#1E1E1E');
  assert.equal(result.renderedNodes, 3, 'hidden node must be excluded from thumbnail render');
  assert.ok(result.bounds.maxX < 1000, 'bounds must ignore offscreen hidden node');
  assert.ok(result.camera.zoom > 0.02 && result.camera.zoom <= 4);

  // Verify live engine remains completely untouched
  assert.equal(liveEngine.serializeDocument(doc.id), beforeJson);

  // R04: Empty page renders consistent dark studio fallback without errors
  const emptyEngine = createDocumentEngine();
  const emptyDoc = emptyEngine.createDocument({ id: 'doc_empty-1', name: 'Empty Doc' });
  emptyEngine.createPage(emptyDoc.id, {
    id: 'page_empty-1',
    name: 'Empty',
    backgroundColor: 'not-a-color',
    setActive: true,
  });
  const emptyCtx = createRecordingCtx();
  const emptyRes = renderSnapshotThumbnail(emptyCtx, emptyEngine.serializeDocument(emptyDoc.id), {
    createEngine: createDocumentEngine,
  });
  assert.equal(emptyRes.empty, true);
  assert.equal(emptyRes.renderedNodes, 0);
  assert.equal(emptyRes.background, THUMBNAIL_DEFAULT_BACKGROUND);
  assert.ok(emptyCtx.ops.some((op) => op.type === 'fillRect' && op.fillStyle === THUMBNAIL_DEFAULT_BACKGROUND));

  const fitCam = computeThumbnailCamera({ minX: 100, minY: 100, maxX: 500, maxY: 300, width: 400, height: 200 });
  assert.ok(fitCam.zoom > 0.9 && fitCam.zoom <= 1.5);
  assert.equal(computeTreeBounds([]), null);
});

test('Stage 12.2 Unit (R06–R08, R25): scheduler debounces separately, enforces single-flight & AbortController, disposes cleanly, and never breaks autosave', async () => {
  const scheduledDelays = [];
  const callbacks = [];
  const uploaded = [];
  let abortedSignals = 0;

  const currentSnapshot = { document: { id: 'doc_sched' }, pages: [], nodes: [] };
  const scheduler = createThumbnailScheduler({
    projectKey: 'doc_sched',
    debounceMs: 2500,
    minIntervalMs: 100,
    initialCompletedRevision: 1,
    setTimeoutImpl: (fn, ms) => {
      scheduledDelays.push(ms);
      const id = callbacks.length + 1;
      callbacks.push({ id, fn });
      return id;
    },
    clearTimeoutImpl: (id) => {
      const idx = callbacks.findIndex((c) => c.id === id);
      if (idx >= 0) callbacks.splice(idx, 1);
    },
    getSnapshot: () => currentSnapshot,
    generatePayload: () => ({
      dataBase64: toDataUri('image/webp', createValidWebpBuffer()),
      mimeType: 'image/webp',
      width: 640,
      height: 400,
      byteSize: 32,
    }),
    onUpload: ({ sourceRevision, signal }) => new Promise((resolve) => {
      if (signal) {
        signal.addEventListener('abort', () => {
          abortedSignals += 1;
          resolve({ ok: false, aborted: true });
        });
      }
      setTimeout(() => {
        if (!signal?.aborted) {
          uploaded.push(sourceRevision);
          resolve({ ok: true });
        }
      }, 40);
    }),
  });

  scheduler.schedule(1);
  assert.equal(callbacks.length, 0);

  scheduler.schedule(2);
  scheduler.schedule(3);
  assert.equal(callbacks.length, 1);
  assert.ok(scheduledDelays[0] >= 2500);

  callbacks.shift().fn();
  assert.equal(scheduler.isInFlight(), true);
  scheduler.schedule(4);
  assert.equal(abortedSignals, 1, 'newer revision r4 must abort obsolete in-flight r3 upload');

  await new Promise((r) => setTimeout(r, 70));
  assert.equal(uploaded.includes(3), false, 'aborted r3 must not commit');
  assert.equal(callbacks.length, 1, 'r4 must be scheduled after r3 unwinds');

  scheduler.dispose();
  assert.equal(scheduler.isDisposed(), true);
  assert.equal(callbacks.length, 0);
  const completedAfterDispose = await scheduler.runNow(5);
  assert.equal(completedAfterDispose, false);

  const prevDoc = globalThis.document;
  const prevFetch = globalThis.fetch;
  const bus = createMiniBus();
  const autosavedEvents = [];
  bus.on('doc:autosaved', (ev) => autosavedEvents.push(ev));

  const engine = createDocumentEngine();
  const edDoc = engine.createDocument({ id: 'doc_auto-thumb', name: 'Auto' });
  engine.createPage(edDoc.id, { id: 'page_1', name: 'Page 1', setActive: true });

  globalThis.document = {
    getElementById: (id) => (id === 'hf-frame-project-meta'
      ? { textContent: JSON.stringify({ id: 'doc_auto-thumb', slug: 'doc_auto-thumb', revision: 1 }) }
      : null),
    querySelector: () => null,
    addEventListener: () => {},
  };
  globalThis.fetch = async () => ({
    ok: true,
    status: 200,
    json: async () => ({ revision: 2, title: 'Auto' }),
  });

  try {
    const autosave = initAutosave({ state: { engine, documentId: edDoc.id }, bus });
    const ok = await autosave.flush();
    assert.equal(ok, true);
    assert.equal(autosavedEvents.length, 1);
    assert.equal(autosavedEvents[0].revision, 2);
    assert.equal(autosave.isConflictLocked(), false);
  } finally {
    globalThis.document = prevDoc;
    globalThis.fetch = prevFetch;
  }
});

test('Stage 12.2 Integration (R09–R23, R25–R28): HTTP thumbnail upload/serve, stale-revision guard, security, metadata-only semantics & Grid rendering', async () => {
  await withIsolatedServer(async ({ baseUrl }) => {
    const adminClient = await bootstrapAdminClient(baseUrl);
    const project = await createAuthenticatedEditorProject(adminClient, {
      title: 'Thumb Spec Doc',
      template: 'showcase',
    });
    const userId = project.userId;

    // R14: Unauthenticated & missing CSRF blocked
    const unauthClient = new TestHttpClient(baseUrl);
    const unauthGet = await unauthClient.request(`/api/projects/${project.urlId}/thumbnail`);
    assert.equal(unauthGet.status, 401);

    const noCsrfPut = await adminClient.apiJson(`/api/projects/${project.urlId}/thumbnail`, {
      method: 'PUT',
      csrfToken: '',
      json: {
        sourceRevision: 1,
        mimeType: 'image/webp',
        dataBase64: toDataUri('image/webp', createValidWebpBuffer()),
      },
    });
    assert.equal(noCsrfPut.res.status, 403);
    assert.equal(noCsrfPut.data?.code, 'CSRF_INVALID');

    const beforeDoc = getProjectById(userId, project.id);
    assert.equal(beforeDoc.thumbnailUrl, null);
    assert.equal(beforeDoc.thumbnailRevision, null);

    // Advance document to revision 3
    const eng = createDocumentEngine();
    const doc = eng.createDocument({ id: project.id, name: project.title });
    eng.createPage(doc.id, { id: 'page_t1', name: 'Page 1', setActive: true });
    saveProjectDocument({ userId, id: project.id, expectedRevision: 1, snapshot: JSON.parse(eng.serializeDocument(doc.id)) });
    saveProjectDocument({ userId, id: project.id, expectedRevision: 2, snapshot: JSON.parse(eng.serializeDocument(doc.id)) });

    const preThumbProject = getProjectById(userId, project.id);
    assert.equal(preThumbProject.revision, 3);

    // R11: Reject SVG (415), unsupported JPEG (415), MIME spoofing (400), >512KiB (413)
    const svgRes = await adminClient.apiJson(`/api/projects/${project.urlId}/thumbnail`, {
      method: 'PUT',
      json: {
        sourceRevision: 3,
        mimeType: 'image/svg+xml',
        dataBase64: `data:image/svg+xml;base64,${Buffer.from('<svg></svg>').toString('base64')}`,
      },
    });
    assert.equal(svgRes.res.status, 415);

    const jpgRes = await adminClient.apiJson(`/api/projects/${project.urlId}/thumbnail`, {
      method: 'PUT',
      json: {
        sourceRevision: 3,
        mimeType: 'image/jpeg',
        dataBase64: Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 1, 2, 3, 4, 5, 6, 7]).toString('base64'),
      },
    });
    assert.equal(jpgRes.res.status, 415);

    const spoofRes = await adminClient.apiJson(`/api/projects/${project.urlId}/thumbnail`, {
      method: 'PUT',
      json: {
        sourceRevision: 3,
        mimeType: 'image/webp',
        dataBase64: toDataUri('image/webp', createValidPngBuffer()),
      },
    });
    assert.equal(spoofRes.res.status, 400);
    assert.equal(spoofRes.data?.code, 'THUMBNAIL_MIME_MISMATCH');

    const oversizedBuf = Buffer.concat([createValidWebpBuffer(), Buffer.alloc(MAX_THUMBNAIL_BYTES + 64, 0xaa)]);
    const bigRes = await adminClient.apiJson(`/api/projects/${project.urlId}/thumbnail`, {
      method: 'PUT',
      json: {
        sourceRevision: 3,
        mimeType: 'image/webp',
        dataBase64: oversizedBuf.toString('base64'),
      },
    });
    assert.equal(bigRes.res.status, 413);
    assert.equal(bigRes.data?.code, 'THUMBNAIL_TOO_LARGE');

    // R12: Reject invalid revisions (0, > current revision 3)
    const zeroRev = await adminClient.apiJson(`/api/projects/${project.urlId}/thumbnail`, {
      method: 'PUT',
      json: { sourceRevision: 0, mimeType: 'image/webp', dataBase64: createValidWebpBuffer().toString('base64') },
    });
    assert.equal(zeroRev.res.status, 400);

    const futureRev = await adminClient.apiJson(`/api/projects/${project.urlId}/thumbnail`, {
      method: 'PUT',
      json: { sourceRevision: 99, mimeType: 'image/webp', dataBase64: createValidWebpBuffer().toString('base64') },
    });
    assert.equal(futureRev.res.status, 400);
    assert.equal(futureRev.data?.code, 'INVALID_THUMBNAIL_REVISION');

    // R09: Upload valid WebP thumbnail for sourceRevision = 3
    const webpBuf = createValidWebpBuffer(0x55);
    const putWebp = await adminClient.apiJson(`/api/projects/${project.urlId}/thumbnail`, {
      method: 'PUT',
      json: {
        sourceRevision: 3,
        mimeType: 'image/webp',
        width: 640,
        height: 400,
        dataBase64: toDataUri('image/webp', webpBuf),
      },
    });
    assert.equal(putWebp.res.status, 200);
    assert.equal(putWebp.data?.thumbnail?.thumbnailRevision, 3);
    assert.equal(putWebp.data?.thumbnail?.mimeType, 'image/webp');
    assert.ok(putWebp.data?.thumbnail?.thumbnailUrl?.startsWith(`/api/projects/${encodeURIComponent(project.id)}/thumbnail?v=`));
    assert.equal('thumbnailPath' in (putWebp.data?.thumbnail || {}), false);

    // R26: Verify revision, updated_at, last_opened_at were NOT changed by thumbnail update
    const postThumbProject = getProjectById(userId, project.id);
    assert.equal(postThumbProject.revision, preThumbProject.revision);
    assert.equal(postThumbProject.updatedAt, preThumbProject.updatedAt);
    assert.equal(postThumbProject.lastOpenedAt, preThumbProject.lastOpenedAt);
    assert.equal(postThumbProject.thumbnailRevision, 3);
    assert.equal(postThumbProject.thumbnailUrl, putWebp.data.thumbnail.thumbnailUrl);

    // R16: GET thumbnail serves binary with nosniff + WebP content-type
    const getWebpRes = await adminClient.request(`/api/projects/${project.urlId}/thumbnail`);
    assert.equal(getWebpRes.status, 200);
    assert.equal(getWebpRes.headers.get('x-content-type-options'), 'nosniff');
    assert.ok(String(getWebpRes.headers.get('content-type') || '').includes('image/webp'));
    assert.deepEqual(Buffer.from(await getWebpRes.arrayBuffer()), webpBuf);

    // R17: Stale revision upload (sourceRevision = 2 < saved 3) is rejected 409 & keeps r3 WebP intact
    const stalePut = await adminClient.apiJson(`/api/projects/${project.urlId}/thumbnail`, {
      method: 'PUT',
      json: {
        sourceRevision: 2,
        mimeType: 'image/png',
        dataBase64: toDataUri('image/png', createValidPngBuffer()),
      },
    });
    assert.equal(stalePut.res.status, 409);
    assert.equal(stalePut.data?.code, 'STALE_THUMBNAIL_REVISION');

    const stillWebpRes = await adminClient.request(`/api/projects/${project.urlId}/thumbnail`);
    assert.equal(stillWebpRes.status, 200);
    assert.deepEqual(Buffer.from(await stillWebpRes.arrayBuffer()), webpBuf);

    // R10 & R20: Advance doc to r4, upload PNG fallback -> old WebP unlinked ONLY after commit
    saveProjectDocument({ userId, id: project.id, expectedRevision: 3, snapshot: JSON.parse(eng.serializeDocument(doc.id)) });
    const { sqlite } = getDatabase();
    const oldThumbRow = sqlite.prepare('SELECT thumbnail_path AS tp FROM documents WHERE id = ?').get(project.id);
    const oldThumbDiskPath = path.join(ENV.STORAGE_DIR, 'thumbnails', oldThumbRow.tp);
    assert.equal(fs.existsSync(oldThumbDiskPath), true);

    const pngBuf = createValidPngBuffer(0x77);
    const putPng = await adminClient.apiJson(`/api/projects/${project.urlId}/thumbnail`, {
      method: 'PUT',
      json: {
        sourceRevision: 4,
        mimeType: 'image/png',
        dataBase64: toDataUri('image/png', pngBuf),
      },
    });
    assert.equal(putPng.res.status, 200);
    assert.equal(putPng.data?.thumbnail?.mimeType, 'image/png');
    assert.equal(fs.existsSync(oldThumbDiskPath), false, 'old replaced thumbnail must be unlinked post-commit');

    const getPngRes = await adminClient.request(`/api/projects/${project.urlId}/thumbnail`);
    assert.equal(getPngRes.status, 200);
    assert.ok(String(getPngRes.headers.get('content-type') || '').includes('image/png'));
    assert.deepEqual(Buffer.from(await getPngRes.arrayBuffer()), pngBuf);

    // R22: No raw thumbnailPath exposed in JSON APIs or public project.metadata
    const apiListRes = await adminClient.apiJson('/api/projects');
    assert.equal(apiListRes.res.status, 200);
    const listed = apiListRes.data.projects.find((p) => p.id === project.id);
    assert.ok(listed);
    assert.equal('thumbnailPath' in listed, false);
    assert.equal('rawThumbnailPath' in listed, false);
    assert.equal(listed.thumbnailUrl, putPng.data.thumbnail.thumbnailUrl);

    const apiDetailRes = await adminClient.apiJson(`/api/projects/${project.urlId}`);
    assert.equal(apiDetailRes.res.status, 200);
    assert.equal('thumbnailPath' in apiDetailRes.data.project, false);
    assert.equal('_thumbnail' in (apiDetailRes.data.project.metadata || {}), false);

    // R23: SSR /files Grid & List views
    const filesGridHtml = await adminClient.getHtml('/files?layout=grid');
    assert.equal(filesGridHtml.res.status, 200);
    assert.ok(filesGridHtml.text.includes('class="ws-project-thumb-img"'));
    assert.ok(filesGridHtml.text.includes(putPng.data.thumbnail.thumbnailUrl));
    assert.equal(filesGridHtml.text.includes('storage/thumbnails'), false);

    const filesListHtml = await adminClient.getHtml('/files?layout=list');
    assert.equal(filesListHtml.res.status, 200);
    assert.equal(filesListHtml.text.includes('class="ws-project-thumb-img"'), false);
    assert.ok(filesListHtml.text.includes('<td>HF Frame</td>'));

    const recentGridHtml = await adminClient.getHtml('/files/recent?layout=grid');
    assert.equal(recentGridHtml.res.status, 200);
    assert.ok(recentGridHtml.text.includes('class="ws-project-thumb-img"'));
    assert.ok(recentGridHtml.text.includes(putPng.data.thumbnail.thumbnailUrl));

    // Verify DB health check remains clean with _thumbnail metadata persisted
    const health = inspectDatabaseHealth(sqlite);
    assert.equal(health.healthy, true);

    // R27: Metadata & content mutations preserve thumbnail
    const folder = createFolder({ userId, name: 'Brand Assets' });
    renameProject({ userId, id: project.id, title: 'Renamed With Thumb' });
    moveProject({ userId, id: project.id, folderId: folder.id });
    moveProjectsBatch({ userId, projectIds: [project.id], folderId: null });
    saveProjectDocument({ userId, id: project.id, expectedRevision: 4, snapshot: JSON.parse(eng.serializeDocument(doc.id)) });
    trashProject({ userId, id: project.id });

    // R13: Upload rejected while in Trash (409)
    const trashedPut = await adminClient.apiJson(`/api/projects/${project.urlId}/thumbnail`, {
      method: 'PUT',
      json: { sourceRevision: 5, mimeType: 'image/png', dataBase64: createValidPngBuffer().toString('base64') },
    });
    assert.equal(trashedPut.res.status, 409);
    assert.equal(trashedPut.data?.code, 'PROJECT_TRASHED');

    const restored = restoreProject({ userId, id: project.id });
    assert.equal(restored.thumbnailUrl, putPng.data.thumbnail.thumbnailUrl);
    assert.equal(restored.thumbnailRevision, 4);

    // R28: Duplicate & batch duplicate start cleanly with null thumbnail & null thumbnailRevision
    const dup = duplicateProject({ userId, id: project.id });
    assert.equal(dup.thumbnailUrl, null);
    assert.equal(dup.thumbnailRevision, null);
    assert.equal('_thumbnail' in (dup.metadata || {}), false);

    const batchDupRes = duplicateProjectsBatch({ userId, projectIds: [project.id], folderIds: [] });
    assert.equal(batchDupRes.projects.length, 1);
    assert.equal(batchDupRes.projects[0].thumbnailUrl, null);
    assert.equal(batchDupRes.projects[0].thumbnailRevision, null);
    assert.equal('_thumbnail' in (batchDupRes.projects[0].metadata || {}), false);

    // R15: Cross-user isolation on GET & PUT
    const otherUser = await createManagedUser({
      actorUserId: userId,
      username: 'otherthumbuser',
      email: 'otherthumb@hf-fig.local',
      displayName: 'Other User',
      role: 'user',
    });
    const otherClient = await loginClientWithTempPassword(
      baseUrl,
      'otherthumbuser',
      otherUser.temporaryPasswordOnce,
    );

    const crossGet = await otherClient.request(`/api/projects/${project.urlId}/thumbnail`);
    assert.equal(crossGet.status, 404);
    const crossPut = await otherClient.apiJson(`/api/projects/${project.urlId}/thumbnail`, {
      method: 'PUT',
      json: { sourceRevision: 1, mimeType: 'image/png', dataBase64: createValidPngBuffer().toString('base64') },
    });
    assert.equal(crossPut.res.status, 404);
  });
});

test('Stage 12.2 Concurrency & Failure Recovery (R18–R21, R33): parallel uploads, DB rollback cleanup, missing/corrupt disk file & path traversal', async () => {
  await withIsolatedServer(async ({ baseUrl }) => {
    const adminClient = await bootstrapAdminClient(baseUrl);
    const project = await createAuthenticatedEditorProject(adminClient, {
      title: 'Failure Recovery Doc',
      template: 'showcase',
    });
    const userId = project.userId;

    const eng = createDocumentEngine();
    const doc = eng.createDocument({ id: project.id, name: project.title });
    eng.createPage(doc.id, { id: 'page_fr1', name: 'Page 1', setActive: true });
    saveProjectDocument({ userId, id: project.id, expectedRevision: 1, snapshot: JSON.parse(eng.serializeDocument(doc.id)) });
    saveProjectDocument({ userId, id: project.id, expectedRevision: 2, snapshot: JSON.parse(eng.serializeDocument(doc.id)) });

    saveProjectThumbnail({
      userId,
      projectIdentifier: project.id,
      sourceRevision: 2,
      mimeType: 'image/png',
      dataBase64: toDataUri('image/png', createValidPngBuffer(0x11)),
    });
    const { sqlite } = getDatabase();
    const thumbDir = path.join(ENV.STORAGE_DIR, 'thumbnails');
    const seedRow = sqlite.prepare('SELECT thumbnail_path AS tp FROM documents WHERE id = ?').get(project.id);
    const seedDiskPath = path.join(thumbDir, seedRow.tp);
    assert.equal(fs.existsSync(seedDiskPath), true);

    // R19: Simulated DB failure after temp file write rolls back & cleans orphan, keeping seed intact
    assert.throws(
      () => saveProjectThumbnail({
        userId,
        projectIdentifier: project.id,
        sourceRevision: 3,
        mimeType: 'image/webp',
        dataBase64: toDataUri('image/webp', createValidWebpBuffer(0x22)),
        onBeforeDbCommit: () => {
          throw new Error('SIMULATED_DB_WRITE_FAILURE');
        },
      }),
      /SIMULATED_DB_WRITE_FAILURE/,
    );

    const afterFailRow = sqlite.prepare('SELECT thumbnail_path AS tp FROM documents WHERE id = ?').get(project.id);
    assert.equal(afterFailRow.tp, seedRow.tp, 'DB thumbnail_path must remain pointing to old thumbnail');
    assert.equal(fs.existsSync(seedDiskPath), true, 'old thumbnail file must NOT be deleted on DB error');
    assert.deepEqual(fs.readdirSync(thumbDir), [seedRow.tp], 'orphan file from failed TX must be unlinked');

    // R18: Concurrent HTTP requests (r2 and r3) leave exactly 1 valid file without orphans
    const [resA, resB] = await Promise.all([
      adminClient.apiJson(`/api/projects/${project.urlId}/thumbnail`, {
        method: 'PUT',
        json: { sourceRevision: 2, mimeType: 'image/png', dataBase64: toDataUri('image/png', createValidPngBuffer(0x33)) },
      }),
      adminClient.apiJson(`/api/projects/${project.urlId}/thumbnail`, {
        method: 'PUT',
        json: { sourceRevision: 3, mimeType: 'image/webp', dataBase64: toDataUri('image/webp', createValidWebpBuffer(0x44)) },
      }),
    ]);

    assert.ok(
      resB.res.status === 200 || resA.res.status === 200,
      'at least one concurrent upload must succeed',
    );
    const winningRow = sqlite.prepare('SELECT thumbnail_path AS tp FROM documents WHERE id = ?').get(project.id);
    assert.deepEqual(fs.readdirSync(thumbDir), [winningRow.tp], 'concurrent writes must never leave orphan files behind');

    // R21: Corrupt disk file -> GET returns clean 404 without path leak
    const winningDiskPath = path.join(thumbDir, winningRow.tp);
    fs.writeFileSync(winningDiskPath, Buffer.from('not-an-image'));
    const corruptGet = await adminClient.apiJson(`/api/projects/${project.urlId}/thumbnail`);
    assert.equal(corruptGet.res.status, 404);
    assert.equal(corruptGet.data?.code, 'THUMBNAIL_CORRUPT');
    assert.equal(JSON.stringify(corruptGet.data).includes(thumbDir), false);

    // R21: Missing disk file -> GET returns clean 404 without path leak
    fs.unlinkSync(winningDiskPath);
    const missingGet = await adminClient.apiJson(`/api/projects/${project.urlId}/thumbnail`);
    assert.equal(missingGet.res.status, 404);
    assert.equal(missingGet.data?.code, 'THUMBNAIL_MISSING');
    assert.equal(JSON.stringify(missingGet.data).includes(thumbDir), false);

    // R33: Traversal thumbnail_path in DB is neutralized cleanly
    sqlite.prepare('UPDATE documents SET thumbnail_path = ? WHERE id = ?').run('../../outside.webp', project.id);
    const traversalGet = await adminClient.apiJson(`/api/projects/${project.urlId}/thumbnail`);
    assert.equal(traversalGet.res.status, 404);
  });
});

test('Stage 12.2 Deletion Lifecycle Cleanup (R29–R32): project, folder, batch, empty trash & admin user purge unlink thumbnails post-commit', async () => {
  await withIsolatedServer(async ({ baseUrl }) => {
    const adminClient = await bootstrapAdminClient(baseUrl);
    const adminProject = await createAuthenticatedEditorProject(adminClient, { title: 'Admin Seed' });
    const targetUser = await createManagedUser({
      actorUserId: adminProject.userId,
      username: 'thumbcleanup',
      email: 'thumbcleanup@hf-fig.local',
      displayName: 'Cleanup User',
      role: 'user',
    });
    const userId = targetUser.user.id;

    const thumbDir = path.join(ENV.STORAGE_DIR, 'thumbnails');
    const makeThumbProject = (title, folderId = null) => {
      const p = createProject({ userId, title, folderId });
      const res = saveProjectThumbnail({
        userId,
        projectIdentifier: p.id,
        sourceRevision: 1,
        mimeType: 'image/webp',
        dataBase64: toDataUri('image/webp', createValidWebpBuffer(0x61)),
      });
      const { sqlite } = getDatabase();
      const tp = sqlite.prepare('SELECT thumbnail_path AS tp FROM documents WHERE id = ?').get(p.id).tp;
      const diskPath = path.join(thumbDir, tp);
      assert.equal(fs.existsSync(diskPath), true);
      return { project: p, diskPath, res };
    };

    // R29: Single project permanent delete
    const pSingle = makeThumbProject('Single Delete');
    trashProject({ userId, id: pSingle.project.id });
    permanentlyDeleteProject({ userId, id: pSingle.project.id, requireTrashed: true });
    assert.equal(fs.existsSync(pSingle.diskPath), false);

    // R30: Folder subtree permanent delete
    const parentFolder = createFolder({ userId, name: 'Parent Cleanup' });
    const childFolder = createFolder({ userId, name: 'Child Cleanup', parentId: parentFolder.id });
    const pInChild = makeThumbProject('Nested Folder Proj', childFolder.id);
    const { sqlite } = getDatabase();
    sqlite.prepare('UPDATE folders SET is_trashed = 1, trashed_at = ? WHERE id IN (?, ?)').run(Date.now(), parentFolder.id, childFolder.id);
    sqlite.prepare('UPDATE documents SET is_trashed = 1, trashed_at = ? WHERE id = ?').run(Date.now(), pInChild.project.id);
    permanentlyDeleteFolder({ userId, folderId: parentFolder.id, requireTrashed: true });
    assert.equal(fs.existsSync(pInChild.diskPath), false);

    // R31: Batch trash delete & emptyUserTrash
    const pBatch = makeThumbProject('Batch Delete Proj');
    trashProject({ userId, id: pBatch.project.id });
    permanentlyDeleteTrashBatch({ userId, projectIds: [pBatch.project.id], requireTrashed: true });
    assert.equal(fs.existsSync(pBatch.diskPath), false);

    const pEmpty = makeThumbProject('Empty Trash Proj');
    trashProject({ userId, id: pEmpty.project.id });
    emptyUserTrash({ userId });
    assert.equal(fs.existsSync(pEmpty.diskPath), false);

    // R32: Admin user purge deletes all user thumbnails post-commit
    const pAdminPurge = makeThumbProject('Admin Purge Proj');
    deleteManagedUser({ actorUserId: adminProject.userId, targetUserId: userId, projectPolicy: 'purge' });
    assert.equal(fs.existsSync(pAdminPurge.diskPath), false);

    assert.deepEqual(fs.readdirSync(thumbDir), []);
  });
});

test('Stage 12.2 Workspace UI Module (R24): createProjectCardElement and CSP-safe error fallback in files.js', () => {
  const prevDoc = globalThis.document;
  globalThis.document = {
    createElement: (tag) => createMockElement(tag),
    createElementNS: (_ns, tag) => createMockElement(tag),
  };

  try {
    const withThumbCard = createProjectCardElement(
      {
        id: 'doc_ui-1',
        urlId: 'ui-1',
        slug: 'doc_ui-1',
        title: 'UI Card',
        thumbnailUrl: '/api/projects/doc_ui-1/thumbnail?v=123',
      },
      '/files',
    );
    const thumbLink = withThumbCard.children[0];
    assert.equal(thumbLink.children[0].tagName, 'IMG');
    assert.equal(thumbLink.children[0].src, '/api/projects/doc_ui-1/thumbnail?v=123');
    assert.equal(thumbLink.children[1].tagName, 'SVG');

    const noThumbCard = createProjectCardElement(
      {
        id: 'doc_ui-2',
        urlId: 'ui-2',
        slug: 'doc_ui-2',
        title: 'Fallback Card',
        thumbnailUrl: null,
      },
      '/files',
    );
    assert.equal(noThumbCard.children[0].children.length, 1);
    assert.equal(noThumbCard.children[0].children[0].tagName, 'SVG');

    const mockScope = createMockElement('div');
    const brokenImg = thumbLink.children[0];
    brokenImg.naturalWidth = 0;
    mockScope.querySelectorAll = () => [brokenImg];
    initProjectThumbnailFallbacks(mockScope);
    assert.equal(brokenImg.hidden, true);
    assert.equal(thumbLink.classList.contains('has-thumb-fallback'), true);
  } finally {
    globalThis.document = prevDoc;
  }
});

test('Stage 12.2 Magic-Byte Detector Sanity', () => {
  assert.equal(detectThumbnailMimeFromMagicBytes(createValidWebpBuffer()), 'image/webp');
  assert.equal(detectThumbnailMimeFromMagicBytes(createValidPngBuffer()), 'image/png');
  assert.equal(detectThumbnailMimeFromMagicBytes(Buffer.from('<svg></svg>')), null);
  assert.equal(detectThumbnailMimeFromMagicBytes(Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4, 5, 6, 7, 8])), null);
});
