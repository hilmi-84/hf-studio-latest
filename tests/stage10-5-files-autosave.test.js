import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../apps/server/src/app.js';
import { ENV } from '../apps/server/src/config/env.js';
import { closeDatabase, getDatabase } from '../apps/server/src/database/client.js';
import { resetRateLimiters } from '../apps/server/src/middleware/rateLimit.js';
import { createDocumentEngine } from '../packages/document-engine/src/index.js';
import { createHistoryManager, recordCreateNode } from '../packages/editor-core/src/index.js';
import { createEventBus } from '../apps/web/public/js/core/eventBus.js';
import { initAutosave } from '../apps/web/public/js/core/autosave.js';
import {
  TestHttpClient,
  bootstrapAdminClient,
  withIsolatedServer,
} from './helpers/testServer.js';

async function provisionAndSignInUser(adminClient, baseUrl, { username, email, displayName, password }) {
  await adminClient.getHtml('/admin/users/create');
  const res = await adminClient.postForm('/admin/users/create', {
    username,
    email,
    displayName,
    role: 'user',
    temporaryPassword: `Init-${password}`,
  });
  assert.equal(res.status, 201);

  const client = new TestHttpClient(baseUrl);
  await client.refreshCsrf('/login');
  const loginRes = await client.postForm('/login', {
    identifier: username,
    password: `Init-${password}`,
  });
  assert.equal(loginRes.status, 302);

  await client.getHtml('/files/settings');
  const pwRes = await client.postForm('/files/settings/password', {
    currentPassword: `Init-${password}`,
    newPassword: password,
    confirmPassword: password,
  });
  assert.equal(pwRes.status, 200);
  await client.getHtml('/files');
  return client;
}

test('Stage 10.5 Files, Folders, Anti-Circular Guard, Trash & Safe /files/new Idempotency', async () => {
  await withIsolatedServer(async ({ baseUrl }) => {
    const adminClient = await bootstrapAdminClient(baseUrl);
    const alice = await provisionAndSignInUser(adminClient, baseUrl, {
      username: 'alice',
      email: 'alice@hf-fig.local',
      displayName: 'Alice',
      password: 'AlicePassword123!',
    });
    const bob = await provisionAndSignInUser(adminClient, baseUrl, {
      username: 'bob',
      email: 'bob@hf-fig.local',
      displayName: 'Bob',
      password: 'BobPassword123!',
    });

    // GET /files/new was removed (direct POST /files/new creates immediately)
    const { res: newGetRes } = await alice.getHtml('/files/new');
    assert.equal(newGetRes.status, 404);
    const beforeCount = (await alice.apiJson('/api/projects')).data.count;
    assert.equal(beforeCount, 0);

    // POST /files/new creates Untitled draft and redirects 302 to /files/project/:slug
    const idempotencyKey = 'double-click-guard-key-001';
    const postNew1 = await alice.postForm('/files/new', {
      title: 'Untitled',
      idempotencyKey,
    });
    assert.equal(postNew1.status, 302);
    const createdLocation = postNew1.headers.get('location') || '';
    assert.match(createdLocation, /^\/files\/frame\/[0-9a-f-]+$/);
    const firstSlug = `doc_${createdLocation.split('/').pop()}`;

    // Rapid repeat submit with same idempotencyKey does NOT create a duplicate row
    const postNew2 = await alice.postForm('/files/new', {
      title: 'Untitled',
      idempotencyKey,
    });
    assert.equal(postNew2.status, 302);
    assert.equal(postNew2.headers.get('location'), createdLocation);

    const afterCount = (await alice.apiJson('/api/projects')).data.count;
    assert.equal(afterCount, 1);

    // Folder creation, nesting, anti-circular move protection, and non-destructive delete
    const { res: f1Res, data: f1Data } = await alice.apiJson('/api/folders', {
      method: 'POST',
      json: { name: 'Design Systems' },
    });
    assert.equal(f1Res.status, 201);
    const folder1 = f1Data.folder;

    const { res: f2Res, data: f2Data } = await alice.apiJson('/api/folders', {
      method: 'POST',
      json: { name: 'Buttons', parentId: folder1.id },
    });
    assert.equal(f2Res.status, 201);
    const folder2 = f2Data.folder;

    // Anti-circular guard: moving parent folder into its child MUST fail with 400
    const { res: circularRes, data: circularErr } = await alice.apiJson(`/api/folders/${folder1.id}`, {
      method: 'PATCH',
      json: { parentId: folder2.id },
    });
    assert.equal(circularRes.status, 400);
    assert.equal(circularErr.code, 'CIRCULAR_FOLDER_HIERARCHY');

    // Move Alice's project into subfolder Buttons and verify folder view & breadcrumbs
    const { res: moveProjRes, data: movedProj } = await alice.apiJson(`/api/projects/${firstSlug}`, {
      method: 'PATCH',
      json: { title: 'Button Spec', folderId: folder2.id },
    });
    assert.equal(moveProjRes.status, 200);
    assert.equal(movedProj.project.title, 'Button Spec');
    assert.equal(movedProj.project.folderId, folder2.id);

    const folder2Uuid = folder2.id.replace(/^fld_/, '');
    const legacyFolderRes = await alice.request(`/files/folder/${folder2.slug}`, { redirect: 'manual' });
    assert.equal(legacyFolderRes.status, 302);
    assert.equal(legacyFolderRes.headers.get('location'), `/files/folder/${folder2Uuid}#`);

    const legacyFldRes = await alice.request(`/files/f/${folder2.id}`, { redirect: 'manual' });
    assert.equal(legacyFldRes.status, 302);
    assert.equal(legacyFldRes.headers.get('location'), `/files/folder/${folder2Uuid}#`);

    const { res: folderViewRes, text: folderViewHtml } = await alice.getHtml(`/files/folder/${folder2Uuid}`);
    assert.equal(folderViewRes.status, 200);
    assert.match(folderViewHtml, /Design Systems/);
    assert.match(folderViewHtml, /Buttons/);
    assert.match(folderViewHtml, /Button Spec/);

    // Deleting folder2 moves project up to folder1 without deleting the project
    const { res: delFolderRes } = await alice.apiJson(`/api/folders/${folder2.id}`, { method: 'DELETE' });
    assert.equal(delFolderRes.status, 200);

    const { data: reloadedProj } = await alice.apiJson(`/api/projects/${firstSlug}`);
    assert.equal(reloadedProj.project.folderId, folder1.id);

    // Multi-user isolation: Bob cannot read, rename, move, duplicate, or save Alice's project or folder
    const bobGetWeb = await bob.getHtml(`/files/frame/${firstSlug.replace(/^doc_/, '')}`);
    assert.equal(bobGetWeb.res.status, 404);
    const bobGetApi = await bob.apiJson(`/api/projects/${firstSlug}`);
    assert.equal(bobGetApi.res.status, 404);
    const bobPatchApi = await bob.apiJson(`/api/projects/${firstSlug}`, {
      method: 'PATCH',
      json: { title: 'Hacked Title' },
    });
    assert.equal(bobPatchApi.res.status, 404);
    const bobFolderMove = await bob.apiJson(`/api/projects/${firstSlug}`, {
      method: 'PATCH',
      json: { folderId: folder1.id },
    });
    assert.equal(bobFolderMove.res.status, 404);

    // Protected asset authorization & path traversal safety
    const { sqlite } = getDatabase();
    const aliceRow = sqlite.prepare('SELECT id FROM users WHERE username = ?').get('alice');
    fs.writeFileSync(path.join(ENV.STORAGE_DIR, 'assets', 'alice-asset.png'), 'PNGDATA');
    sqlite
      .prepare(
        `INSERT INTO assets (id, user_id, document_id, file_name, mime_type, byte_size, storage_path, created_at)
         VALUES ('ast-alice-1', ?, ?, 'alice.png', 'image/png', 7, 'alice-asset.png', ?)`,
      )
      .run(aliceRow.id, movedProj.project.id, Date.now());
    sqlite
      .prepare(
        `INSERT INTO assets (id, user_id, document_id, file_name, mime_type, byte_size, storage_path, created_at)
         VALUES ('ast-alice-traversal', ?, ?, 'evil.txt', 'text/plain', 4, '../../package.json', ?)`,
      )
      .run(aliceRow.id, movedProj.project.id, Date.now());

    const aliceAssetOk = await alice.request('/api/assets/ast-alice-1');
    assert.equal(aliceAssetOk.status, 200);
    assert.equal(await aliceAssetOk.text(), 'PNGDATA');

    const bobAssetForbidden = await bob.request('/api/assets/ast-alice-1');
    assert.equal(bobAssetForbidden.status, 403);

    const traversalBlocked = await alice.request('/api/assets/ast-alice-traversal');
    assert.equal(traversalBlocked.status, 400);

    // Duplicate -> Trash -> Restore -> Permanent Delete lifecycle
    const { res: dupRes, data: dupData } = await alice.apiJson(`/api/projects/${firstSlug}/duplicate`, {
      method: 'POST',
    });
    assert.equal(dupRes.status, 201);
    const copySlug = dupData.project.slug;
    assert.match(dupData.project.title, /Button Spec \(Copy\)/);

    const { res: trashRes } = await alice.apiJson(`/api/projects/${copySlug}/trash`, { method: 'POST' });
    assert.equal(trashRes.status, 200);

    // Opening a trashed project in editor returns 409 conflict guidance
    const openTrashed = await alice.getHtml(`/files/frame/${copySlug.replace(/^doc_/, '')}`);
    assert.equal(openTrashed.res.status, 409);

    const { res: trashPageRes, text: trashPageHtml } = await alice.getHtml('/files/trash');
    assert.equal(trashPageRes.status, 200);
    assert.match(trashPageHtml, /Button Spec \(Copy\)/);

    // Restore works cleanly
    const { res: restoreRes } = await alice.apiJson(`/api/projects/${copySlug}/restore`, { method: 'POST' });
    assert.equal(restoreRes.status, 200);

    // Cannot permanently delete an untrashed project unless forced
    const { res: delActiveBlocked } = await alice.apiJson(`/api/projects/${copySlug}`, { method: 'DELETE' });
    assert.equal(delActiveBlocked.status, 409);

    // Trash & permanent delete removes copy cleanly
    await alice.apiJson(`/api/projects/${copySlug}/trash`, { method: 'POST' });
    const { res: delPermOk } = await alice.apiJson(`/api/projects/${copySlug}`, { method: 'DELETE' });
    assert.equal(delPermOk.status, 200);

    const { res: copyGone } = await alice.apiJson(`/api/projects/${copySlug}`);
    assert.equal(copyGone.status, 404);
  });
});

test('Stage 10.5 Autosave, Optimistic Revision Conflict (409), Undo/Redo Compatibility & Restart Persistence', async () => {
  const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'hf-fig-restart-'));
  const prevDbPath = ENV.DB_PATH;
  const prevStorageDir = ENV.STORAGE_DIR;

  async function bootAppServer() {
    closeDatabase();
    resetRateLimiters();
    ENV.DB_PATH = path.join(tempRoot, 'restart-persist.db');
    ENV.STORAGE_DIR = path.join(tempRoot, 'storage');

    const app = createApp();
    const server = http.createServer(app);
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const port = server.address().port;
    return {
      baseUrl: `http://127.0.0.1:${port}`,
      close: async () => {
        const closePromise = new Promise((resolve) => server.close(resolve));
        server.closeIdleConnections?.();
        server.closeAllConnections?.();
        await closePromise;
        closeDatabase();
      },
    };
  }

  try {
    let srv = await bootAppServer();
    let projectSlug = '';

    // Server Run 1: bootstrap admin, create project, mutate canvas via Document Engine + History Undo/Redo, autosave, test 409
    try {
      const client = await bootstrapAdminClient(srv.baseUrl);
      const { res: createRes, data: created } = await client.apiJson('/api/projects', {
        method: 'POST',
        json: { title: 'Autosave Board', template: 'blank' },
      });
      assert.equal(createRes.status, 201);
      projectSlug = created.project.slug;
      assert.equal(created.project.revision, 1);

      const { res: openRes, data: loaded } = await client.apiJson(`/api/projects/${projectSlug}`);
      assert.equal(openRes.status, 200);

      const engine = createDocumentEngine();
      const deserialized = engine.deserializeDocument(loaded.document);
      const doc = engine.getDocument(deserialized.document.id);
      const historyManager = createHistoryManager({ maxEntries: 50 });

      // Simulate real editor node creation + property patch + Undo + Redo on Document Engine
      const rect = engine.createNode(doc.activePageId, {
        type: 'RECTANGLE',
        name: 'Hero Panel',
        position: { x: 40, y: 80 },
        size: { width: 320, height: 180 },
        fills: [{ type: 'SOLID', color: '#0D99FF', visible: true, opacity: 1 }],
      });
      recordCreateNode({
        historyManager,
        documentEngine: engine,
        nodeId: rect.id,
        description: 'Create Rectangle',
      });

      // Undo then Redo before saving -> resulting node stays cleanly restored
      historyManager.undo();
      assert.equal(engine.getNode(rect.id), null);
      historyManager.redo();
      assert.ok(engine.getNode(rect.id));

      const snapshotAfterRedo = JSON.parse(engine.serializeDocument(doc.id));
      const { res: save1Res, data: save1Data } = await client.apiJson(
        `/api/projects/${projectSlug}/document`,
        {
          method: 'PUT',
          json: {
            expectedRevision: 1,
            snapshot: snapshotAfterRedo,
          },
        },
      );
      assert.equal(save1Res.status, 200);
      assert.equal(save1Data.revision, 2);

      // Stale revision save MUST return 409 REVISION_CONFLICT without overwriting revision 2
      const { res: conflictRes, data: conflictData } = await client.apiJson(
        `/api/projects/${projectSlug}/document`,
        {
          method: 'PUT',
          json: {
            expectedRevision: 1,
            snapshot: loaded.document,
          },
        },
      );
      assert.equal(conflictRes.status, 409);
      assert.equal(conflictData.code, 'REVISION_CONFLICT');
      assert.equal(conflictData.details.serverRevision, 2);

      // Invalid malformed snapshot rejected with 400
      const { res: badSnapshotRes } = await client.apiJson(
        `/api/projects/${projectSlug}/document`,
        {
          method: 'PUT',
          json: {
            expectedRevision: 2,
            snapshot: { schemaVersion: 1, document: { id: doc.id }, pages: [], nodes: [] },
          },
        },
      );
      assert.equal(badSnapshotRes.status, 400);
    } finally {
      // Stop server completely to prove zero in-memory-only persistence
      await srv.close();
    }

    // Server Run 2: cold restart from SQLite file -> sign in -> confirm saved canvas nodes & revision survived
    srv = await bootAppServer();
    try {
      const client2 = new TestHttpClient(srv.baseUrl);
      await client2.refreshCsrf('/login');
      const loginRes = await client2.postForm('/login', {
        identifier: 'admin',
        password: 'AdminPass123!',
      });
      assert.equal(loginRes.status, 302);

      const { res: reloadApiRes, data: reloadedApi } = await client2.apiJson(`/api/projects/${projectSlug}`);
      assert.equal(reloadApiRes.status, 200);
      assert.equal(reloadedApi.project.revision, 2);
      assert.equal(reloadedApi.document.nodes.length, 1);
      assert.equal(reloadedApi.document.nodes[0].name, 'Hero Panel');
      assert.deepEqual(reloadedApi.document.nodes[0].position, { x: 40, y: 80 });

      const { res: editorHtmlRes, text: editorHtml } = await client2.getHtml(`/files/frame/${projectSlug.replace(/^doc_/, '')}`);
      assert.equal(editorHtmlRes.status, 200);
      assert.match(editorHtml, />Saved<\/span>/);
      assert.equal(/Saved · r\d+/.test(editorHtml), false);
      assert.match(editorHtml, /Hero Panel/);
    } finally {
      await srv.close();
    }
  } finally {
    closeDatabase();
    resetRateLimiters();
    ENV.DB_PATH = prevDbPath;
    ENV.STORAGE_DIR = prevStorageDir;
    fs.rmSync(tempRoot, { recursive: true, force: true });
  }
});

test('Stage 10.5 Client Autosave Controller: mutation coverage, in-flight overlap race, text commit & 409 lock', async () => {
  const prevDoc = globalThis.document;
  const prevWin = globalThis.window;
  const prevFetch = globalThis.fetch;

  const indicatorEl = { dataset: {} };
  const statusTextEl = { textContent: '' };
  const retryBtn = { hidden: true, textContent: '', dataset: {}, addEventListener() {} };
  const docNameEl = { textContent: '' };
  const metaScript = {
    textContent: JSON.stringify({ slug: 'demo-proj', revision: 1, title: 'Demo' }),
  };
  const csrfMeta = { getAttribute: (name) => (name === 'content' ? 'csrf-test-123' : null) };

  const docListeners = {};
  const winListeners = {};

  globalThis.document = {
    visibilityState: 'visible',
    getElementById: (id) => (id === 'hf-frame-project-meta' ? metaScript : null),
    querySelector: (sel) => {
      if (sel === 'meta[name="csrf-token"]') return csrfMeta;
      if (sel === '[data-component="autosave-indicator"]') return indicatorEl;
      if (sel === '[data-field="autosave-status"]') return statusTextEl;
      if (sel === '[data-action="autosave-retry"]') return retryBtn;
      if (sel === '[data-field="doc-name"]') return docNameEl;
      return null;
    },
    addEventListener: (type, fn) => {
      docListeners[type] = docListeners[type] || [];
      docListeners[type].push(fn);
    },
  };
  globalThis.window = {
    location: { pathname: '/files/project/demo-proj', href: '', reload() {} },
    addEventListener: (type, fn) => {
      winListeners[type] = winListeners[type] || [];
      winListeners[type].push(fn);
    },
  };

  try {
    const engine = createDocumentEngine();
    const doc = engine.createDocument({ id: 'doc-auto', name: 'Demo' });
    const page1 = engine.createPage(doc.id, { id: 'p1', name: 'Page 1', setActive: true });
    const page2 = engine.createPage(doc.id, { id: 'p2', name: 'Page 2' });
    const bus = createEventBus();

    let textCommittedCount = 0;
    let isEditingText = false;
    const state = {
      engine,
      documentId: doc.id,
      textEditor: {
        isEditing: () => isEditingText,
        commitEdit: () => {
          isEditingText = false;
          textCommittedCount += 1;
          engine.createNode(page1.id, { id: 'text-from-flush', type: 'TEXT', name: 'Flushed Text' });
          bus.emit('history:changed', { reason: 'record', canUndo: true });
        },
      },
    };

    const requests = [];
    let releaseFirstFetch;
    const firstFetchGate = new Promise((resolve) => {
      releaseFirstFetch = resolve;
    });
    let serverRevision = 1;
    let forceConflict = false;

    globalThis.fetch = async (url, opts) => {
      const body = JSON.parse(opts.body);
      requests.push({ url, body, keepalive: Boolean(opts.keepalive) });
      if (requests.length === 1) {
        await firstFetchGate;
      }
      if (forceConflict) {
        return {
          ok: false,
          status: 409,
          json: async () => ({ code: 'REVISION_CONFLICT', details: { serverRevision } }),
        };
      }
      serverRevision += 1;
      return {
        ok: true,
        status: 200,
        json: async () => ({ revision: serverRevision, title: body.snapshot.document.name }),
      };
    };

    const autosave = initAutosave({ state, bus });
    assert.ok(autosave);
    assert.equal(autosave.getRevision(), 1);
    assert.equal(autosave.isDirty(), false);

    // history:changed 'clear' must NOT mark dirty
    bus.emit('history:changed', { reason: 'clear' });
    assert.equal(autosave.isDirty(), false);

    // history:changed 'record' marks dirty, and overlapping edit during in-flight flush chains to revision 3
    engine.createNode(page1.id, { id: 'n1', type: 'RECTANGLE', name: 'Rect 1' });
    bus.emit('history:changed', { reason: 'record', canUndo: true });
    assert.equal(autosave.isDirty(), true);

    const flushPromise = autosave.flush();
    assert.equal(requests.length, 1);
    assert.equal(requests[0].body.expectedRevision, 1);

    // Mutate again while first PUT is still in-flight, then request flushIfNeeded({ keepalive: true })
    engine.setActivePage(doc.id, page2.id);
    bus.emit('page:changed', { page: engine.getPage(page2.id) });
    const queuedFlushPromise = autosave.flushIfNeeded({ keepalive: true });

    releaseFirstFetch();
    assert.equal(await flushPromise, true);
    assert.equal(await queuedFlushPromise, true);

    assert.equal(requests.length, 2, 'Queued edit during in-flight save must immediately chain second PUT');
    assert.equal(requests[1].body.expectedRevision, 2);
    assert.equal(requests[1].body.snapshot.document.activePageId, page2.id);
    assert.equal(requests[1].keepalive, true);
    assert.equal(autosave.getRevision(), 3);
    assert.equal(autosave.isDirty(), false);

    // Active uncommitted text edit is committed and persisted on flushIfNeeded
    isEditingText = true;
    assert.equal(await autosave.flushIfNeeded({ keepalive: true }), true);
    assert.equal(textCommittedCount, 1);
    assert.equal(requests.length, 3);
    assert.equal(requests[2].body.expectedRevision, 3);
    assert.ok(requests[2].body.snapshot.nodes.some((n) => n.id === 'text-from-flush'));

    // 409 conflict locks further saves cleanly
    forceConflict = true;
    engine.renameDocument(doc.id, 'Renamed');
    bus.emit('doc:renamed', { title: 'Renamed' });
    assert.equal(await autosave.flush(), false);
    assert.equal(autosave.isConflictLocked(), true);
    assert.equal(indicatorEl.dataset.saveState, 'conflict');
  } finally {
    globalThis.document = prevDoc;
    globalThis.window = prevWin;
    globalThis.fetch = prevFetch;
  }
});
