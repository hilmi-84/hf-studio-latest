import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { getDatabase } from '../apps/server/src/database/client.js';
import { inspectDatabaseHealth } from '../apps/server/src/database/maintenance.js';
import { ENV } from '../apps/server/src/config/env.js';
import { createDocumentEngine } from '../packages/document-engine/src/index.js';
import { initAutosave } from '../apps/web/public/js/core/autosave.js';
import {
  TestHttpClient,
  bootstrapAdminClient,
  createAuthenticatedEditorProject,
  withIsolatedServer,
} from './helpers/testServer.js';

function createMiniBus() {
  const listeners = new Map();
  return {
    on(event, fn) {
      const list = listeners.get(event) || [];
      list.push(fn);
      listeners.set(event, list);
      return () => {
        const cur = listeners.get(event) || [];
        listeners.set(event, cur.filter((f) => f !== fn));
      };
    },
    emit(event, payload) {
      for (const fn of [...(listeners.get(event) || [])]) {
        fn(payload);
      }
    },
  };
}

function makeFakeElement(tagName = 'div', initialText = '') {
  const listeners = new Map();
  const attrs = new Map();
  const classes = new Set();
  return {
    tagName: tagName.toUpperCase(),
    textContent: initialText,
    value: '',
    hidden: false,
    disabled: false,
    focused: false,
    selected: false,
    dataset: {},
    classList: {
      toggle(name, force) {
        const shouldAdd = force === undefined ? !classes.has(name) : Boolean(force);
        if (shouldAdd) classes.add(name);
        else classes.delete(name);
        return shouldAdd;
      },
      contains(name) {
        return classes.has(name);
      },
      add(name) {
        classes.add(name);
      },
      remove(name) {
        classes.delete(name);
      },
    },
    setAttribute(k, v) {
      attrs.set(k, String(v));
    },
    getAttribute(k) {
      return attrs.has(k) ? attrs.get(k) : null;
    },
    addEventListener(type, fn) {
      const list = listeners.get(type) || [];
      list.push(fn);
      listeners.set(type, list);
    },
    dispatch(type, event = {}) {
      const evt = {
        key: event.key || '',
        prevented: false,
        stopped: false,
        preventDefault() { this.prevented = true; },
        stopPropagation() { this.stopped = true; },
        ...event,
      };
      for (const fn of [...(listeners.get(type) || [])]) {
        fn(evt);
      }
      return evt;
    },
    focus() {
      this.focused = true;
    },
    select() {
      this.selected = true;
    },
  };
}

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

function getAuditActions(sqlite, action = null) {
  const rows = action
    ? sqlite.prepare('SELECT action, actor_user_id AS actorUserId, target_user_id AS targetUserId, details_json AS detailsJson FROM audit_logs WHERE action = ? ORDER BY created_at ASC').all(action)
    : sqlite.prepare('SELECT action, actor_user_id AS actorUserId, target_user_id AS targetUserId, details_json AS detailsJson FROM audit_logs ORDER BY created_at ASC').all();
  return rows.map((row) => ({
    ...row,
    details: JSON.parse(row.detailsJson || '{}'),
  }));
}

function getDocumentRow(sqlite, id) {
  return sqlite
    .prepare('SELECT id, user_id AS userId, slug, title, folder_id AS folderId, metadata_json AS metadataJson, revision, is_trashed AS isTrashed, trashed_at AS trashedAt FROM documents WHERE id = ?')
    .get(id);
}

function writeTempAssetFile(relPath, content = 'png-bytes') {
  const fullPath = path.join(ENV.STORAGE_DIR, 'assets', relPath);
  fs.mkdirSync(path.dirname(fullPath), { recursive: true });
  fs.writeFileSync(fullPath, content);
  return fullPath;
}

function insertAssetRow(sqlite, { id, userId, documentId, storagePath, fileName = 'img.png' }) {
  sqlite
    .prepare(
      `INSERT INTO assets (id, user_id, document_id, file_name, mime_type, byte_size, storage_path, created_at)
       VALUES (?, ?, ?, ?, 'image/png', 9, ?, ?)`,
    )
    .run(id, userId, documentId, fileName, storagePath, Date.now());
}

async function loadToolbarHarness() {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hf-fig-toolbar-harness-'));
  const raw = fs.readFileSync(path.resolve('apps/web/public/js/components/toolbar.js'), 'utf8');
  const sharedUrl = pathToFileURL(path.resolve('packages/shared/src/index.js')).href;
  const shareUrlsUrl = pathToFileURL(path.resolve('apps/web/public/js/core/shareUrls.js')).href;
  const patched = raw
    .replace(
      "import { initDropdowns } from './dropdown.js';",
      'const initDropdowns = () => {};',
    )
    .replace(
      "import { initBottomToolbar } from './bottomToolbar.js';",
      'const initBottomToolbar = () => ({ syncActiveTool() {} });',
    )
    .replace("'/packages/shared/src/index.js'", JSON.stringify(sharedUrl))
    .replace("'../core/shareUrls.js'", JSON.stringify(shareUrlsUrl));
  const harnessFile = path.join(tmpDir, 'toolbar-harness.mjs');
  fs.writeFileSync(harnessFile, patched, 'utf8');
  const mod = await import(pathToFileURL(harnessFile).href);
  return {
    initToolbar: mod.initToolbar,
    cleanup: () => fs.rmSync(tmpDir, { recursive: true, force: true }),
  };
}

test('Stage 12.1: single lifecycle guards, revision semantics, audit parity, and forced delete', async () => {
  await withIsolatedServer(async ({ baseUrl }) => {
    const admin = await bootstrapAdminClient(baseUrl);
    const { sqlite } = getDatabase();

    // Create folder & project
    const folderRes = await admin.apiJson('/api/folders', {
      method: 'POST',
      json: { name: 'Alpha Folder' },
    });
    assert.equal(folderRes.res.status, 201);
    const folderId = folderRes.data.folder.id;

    const project = await createAuthenticatedEditorProject(admin, {
      title: 'Original Title',
      template: 'showcase',
    });
    const initialRow = getDocumentRow(sqlite, project.id);
    assert.equal(initialRow.revision, 1);

    // 1. Rename project success (metadata mutation does NOT increment revision)
    const renameRes = await admin.apiJson(`/api/projects/${project.id}`, {
      method: 'PATCH',
      json: { title: 'Renamed Title' },
    });
    assert.equal(renameRes.res.status, 200);
    assert.equal(renameRes.data.project.title, 'Renamed Title');
    assert.equal(getDocumentRow(sqlite, project.id).revision, 1, 'renameProject must not increment revision');

    // Move project success (metadata mutation does NOT increment revision)
    const moveRes = await admin.apiJson(`/api/projects/${project.id}`, {
      method: 'PATCH',
      json: { folderId },
    });
    assert.equal(moveRes.res.status, 200);
    assert.equal(moveRes.data.project.folderId, folderId);
    assert.equal(getDocumentRow(sqlite, project.id).revision, 1, 'moveProject must not increment revision');

    // Rename & move folder success
    const renameFolderRes = await admin.apiJson(`/api/folders/${folderId}`, {
      method: 'PATCH',
      json: { name: 'Beta Folder' },
    });
    assert.equal(renameFolderRes.res.status, 200);
    assert.equal(renameFolderRes.data.folder.name, 'Beta Folder');

    const parentFolderRes = await admin.apiJson('/api/folders', {
      method: 'POST',
      json: { name: 'Parent Folder' },
    });
    assert.equal(parentFolderRes.res.status, 201);
    const parentFolderId = parentFolderRes.data.folder.id;

    const moveFolderRes = await admin.apiJson(`/api/folders/${folderId}`, {
      method: 'PATCH',
      json: { parentId: parentFolderId },
    });
    assert.equal(moveFolderRes.res.status, 200);
    assert.equal(moveFolderRes.data.folder.parentId, parentFolderId);

    // 4. Restore active project -> 409 PROJECT_NOT_TRASHED
    const restoreActiveRes = await admin.apiJson(`/api/projects/${project.id}/restore`, {
      method: 'POST',
    });
    assert.equal(restoreActiveRes.res.status, 409);
    assert.equal(restoreActiveRes.data.code, 'PROJECT_NOT_TRASHED');

    // Trash project -> succeeds and does not bump revision
    const trashRes = await admin.apiJson(`/api/projects/${project.id}/trash`, {
      method: 'POST',
    });
    assert.equal(trashRes.res.status, 200);
    assert.equal(getDocumentRow(sqlite, project.id).revision, 1);

    // 2. Rename trashed project -> 409 PROJECT_TRASHED
    const renameTrashedRes = await admin.apiJson(`/api/projects/${project.id}`, {
      method: 'PATCH',
      json: { title: 'Should Fail' },
    });
    assert.equal(renameTrashedRes.res.status, 409);
    assert.equal(renameTrashedRes.data.code, 'PROJECT_TRASHED');

    // 3. Move trashed project -> 409 PROJECT_TRASHED
    const moveTrashedRes = await admin.apiJson(`/api/projects/${project.id}`, {
      method: 'PATCH',
      json: { folderId: null },
    });
    assert.equal(moveTrashedRes.res.status, 409);
    assert.equal(moveTrashedRes.data.code, 'PROJECT_TRASHED');

    // 5. Restore trashed project -> succeeds and does not bump revision
    const restoreRes = await admin.apiJson(`/api/projects/${project.id}/restore`, {
      method: 'POST',
    });
    assert.equal(restoreRes.res.status, 200);
    assert.equal(Boolean(getDocumentRow(sqlite, project.id).isTrashed), false);
    assert.equal(getDocumentRow(sqlite, project.id).revision, 1);

    // 6. All 6 single ops write audit_logs
    for (const action of [
      'project_renamed',
      'project_moved',
      'project_trashed',
      'project_restored',
      'folder_renamed',
      'folder_moved',
    ]) {
      const entries = getAuditActions(sqlite, action);
      assert.ok(entries.length >= 1, `Expected audit log entry for ${action}`);
    }

    // 7 & 12. Forced delete project (?force=true) logs project_deleted_permanently_forced
    const forcedProjDel = await admin.apiJson(`/api/projects/${project.id}?force=true`, {
      method: 'DELETE',
    });
    assert.equal(forcedProjDel.res.status, 200);
    const forcedProjAudits = getAuditActions(sqlite, 'project_deleted_permanently_forced');
    assert.equal(forcedProjAudits.length, 1);
    assert.equal(forcedProjAudits[0].details.forced, true);
    assert.equal(forcedProjAudits[0].details.wasTrashed, false);

    // 12. Forced delete folder (?permanent=true&force=true) logs folder_deleted_permanently_forced
    const forcedFolderDel = await admin.apiJson(`/api/folders/${parentFolderId}?permanent=true&force=true`, {
      method: 'DELETE',
    });
    assert.equal(forcedFolderDel.res.status, 200);
    const forcedFolderAudits = getAuditActions(sqlite, 'folder_deleted_permanently_forced');
    assert.equal(forcedFolderAudits.length, 1);
    assert.equal(forcedFolderAudits[0].details.forced, true);
    assert.equal(forcedFolderAudits[0].details.wasTrashed, false);

    // Anti-circular folder move & trashed folder guards
    const fParent = (await admin.apiJson('/api/folders', { method: 'POST', json: { name: 'Cycle Parent' } })).data.folder;
    const fChild = (await admin.apiJson('/api/folders', { method: 'POST', json: { name: 'Cycle Child', parentId: fParent.id } })).data.folder;
    const circularMove = await admin.apiJson(`/api/folders/${fParent.id}`, {
      method: 'PATCH',
      json: { parentId: fChild.id },
    });
    assert.equal(circularMove.res.status, 400);
    assert.equal(circularMove.data.code, 'CIRCULAR_FOLDER_HIERARCHY');

    await admin.apiJson(`/api/folders/${fParent.id}/trash`, { method: 'POST' });
    assert.equal((await admin.apiJson(`/api/folders/${fChild.id}`, { method: 'PATCH', json: { name: 'Nope' } })).res.status, 409);
    assert.equal((await admin.apiJson(`/api/folders/${fChild.id}`, { method: 'PATCH', json: { parentId: null } })).res.status, 409);

    // Forced delete on an already-trashed project records wasTrashed: true, forced: true
    const trashedProj = await createAuthenticatedEditorProject(admin, { title: 'Trashed Forced' });
    await admin.apiJson(`/api/projects/${trashedProj.id}/trash`, { method: 'POST' });
    const forcedTrashedDel = await admin.apiJson(`/api/projects/${trashedProj.id}?force=true`, { method: 'DELETE' });
    assert.equal(forcedTrashedDel.res.status, 200);
    const allForcedProjAudits = getAuditActions(sqlite, 'project_deleted_permanently_forced');
    assert.equal(allForcedProjAudits.length, 2);
    assert.equal(allForcedProjAudits[1].details.forced, true);
    assert.equal(allForcedProjAudits[1].details.wasTrashed, true);
  });
});

test('Stage 12.1: two-tab content save vs concurrent rename/move preserves title and detects real conflicts', async () => {
  await withIsolatedServer(async ({ baseUrl }) => {
    const admin = await bootstrapAdminClient(baseUrl);
    const { sqlite } = getDatabase();

    const folderRes = await admin.apiJson('/api/folders', {
      method: 'POST',
      json: { name: 'Target Folder' },
    });
    const folderId = folderRes.data.folder.id;

    const project = await createAuthenticatedEditorProject(admin, {
      title: 'Tab A Initial',
      template: 'showcase',
    });

    // Tab A loads snapshot at revision 1
    const getRes = await admin.apiJson(`/api/projects/${project.id}`);
    assert.equal(getRes.res.status, 200);
    const tabASnapshot = structuredClone(getRes.data.document);
    const tabARevision = getRes.data.project.revision;
    assert.equal(tabARevision, 1);

    // Tab B renames and moves project (metadata mutations do NOT bump revision)
    const renameB = await admin.apiJson(`/api/projects/${project.id}`, {
      method: 'PATCH',
      json: { title: 'Tab B Renamed' },
    });
    assert.equal(renameB.res.status, 200);

    const moveB = await admin.apiJson(`/api/projects/${project.id}`, {
      method: 'PATCH',
      json: { folderId },
    });
    assert.equal(moveB.res.status, 200);

    assert.equal(getDocumentRow(sqlite, project.id).revision, 1);

    // Tab A modifies real content + carries stale title/folder snapshot at revision 1 -> succeeds (no false 409)
    // AND does NOT overwrite Tab B's title or folder metadata!
    tabASnapshot.document.name = 'Tab A Stale Title';
    tabASnapshot.document.metadata = {
      ...(tabASnapshot.document.metadata || {}),
      folder: 'Stale Folder Label',
    };
    tabASnapshot.pages[0].name = 'Tab A Edited Page';

    const saveTabA = await admin.apiJson(`/api/projects/${project.id}/document`, {
      method: 'PUT',
      json: { expectedRevision: tabARevision, snapshot: tabASnapshot },
    });
    assert.equal(saveTabA.res.status, 200);
    assert.equal(saveTabA.data.revision, 2, 'content save MUST increment revision');
    assert.equal(saveTabA.data.title, 'Tab B Renamed', 'server response must return authoritative DB title');

    const afterRow = getDocumentRow(sqlite, project.id);
    assert.equal(afterRow.title, 'Tab B Renamed');
    assert.equal(afterRow.folderId, folderId);
    const parsedMeta = JSON.parse(afterRow.metadataJson || '{}');
    assert.equal(parsedMeta.folder, 'Target Folder');
    assert.notEqual(parsedMeta.folder, 'Stale Folder Label');

    // Verify Tab A's edited page content actually persisted
    const afterTabAGet = await admin.apiJson(`/api/projects/${project.id}`);
    assert.equal(afterTabAGet.res.status, 200);
    assert.equal(afterTabAGet.data.document.pages[0].name, 'Tab A Edited Page');

    // Genuine Two-Tab Content Conflict at same revision (revision 2):
    // Both Tab 1 and Tab 2 load revision 2; Tab 1 saves first (rev -> 3); Tab 2 tries saving rev 2 -> 409 without silent overwrite.
    const snap1 = structuredClone(afterTabAGet.data.document);
    const snap2 = structuredClone(afterTabAGet.data.document);
    snap1.pages[0].name = 'Tab 1 Winning Edit';
    snap2.pages[0].name = 'Tab 2 Conflicting Overwrite Attempt';

    const save1 = await admin.apiJson(`/api/projects/${project.id}/document`, {
      method: 'PUT',
      json: { expectedRevision: 2, snapshot: snap1 },
    });
    assert.equal(save1.res.status, 200);
    assert.equal(save1.data.revision, 3);

    const conflictSave = await admin.apiJson(`/api/projects/${project.id}/document`, {
      method: 'PUT',
      json: { expectedRevision: 2, snapshot: snap2 },
    });
    assert.equal(conflictSave.res.status, 409);
    assert.equal(conflictSave.data.code, 'REVISION_CONFLICT');

    // Confirm zero silent overwrite: DB still holds Tab 1's winning content at revision 3
    const verifyNoOverwrite = await admin.apiJson(`/api/projects/${project.id}`);
    assert.equal(verifyNoOverwrite.res.status, 200);
    assert.equal(verifyNoOverwrite.data.project.revision, 3);
    assert.equal(verifyNoOverwrite.data.document.pages[0].name, 'Tab 1 Winning Edit');
  });
});

test('Stage 12.1: cross-user ownership isolation across all single lifecycle ops', async () => {
  await withIsolatedServer(async ({ baseUrl }) => {
    const admin = await bootstrapAdminClient(baseUrl);
    const userB = await provisionAndSignInUser(admin, baseUrl, {
      username: 'userb121',
      email: 'userb121@hf-fig.local',
      displayName: 'User B',
      password: 'UserBPass123!',
    });

    const folderA = (await admin.apiJson('/api/folders', { method: 'POST', json: { name: 'Private A' } })).data.folder;
    const projectA = await createAuthenticatedEditorProject(admin, { title: 'Private Project A' });

    assert.equal((await userB.apiJson(`/api/projects/${projectA.id}`, { method: 'PATCH', json: { title: 'Hacked' } })).res.status, 404);
    assert.equal((await userB.apiJson(`/api/projects/${projectA.id}`, { method: 'PATCH', json: { folderId: null } })).res.status, 404);
    assert.equal((await userB.apiJson(`/api/projects/${projectA.id}/trash`, { method: 'POST' })).res.status, 404);
    assert.equal((await userB.apiJson(`/api/projects/${projectA.id}/restore`, { method: 'POST' })).res.status, 404);
    assert.equal((await userB.apiJson(`/api/projects/${projectA.id}?force=true`, { method: 'DELETE' })).res.status, 404);
    assert.equal((await userB.apiJson(`/api/folders/${folderA.id}`, { method: 'PATCH', json: { name: 'Hacked' } })).res.status, 404);
    assert.equal((await userB.apiJson(`/api/folders/${folderA.id}?permanent=true&force=true`, { method: 'DELETE' })).res.status, 404);

    // Confirm User A cannot move project into User B's folder
    const folderB = (await userB.apiJson('/api/folders', { method: 'POST', json: { name: 'Private B' } })).data.folder;
    const crossMove = await admin.apiJson(`/api/projects/${projectA.id}`, {
      method: 'PATCH',
      json: { folderId: folderB.id },
    });
    assert.equal(crossMove.res.status, 404);
  });
});

test('Stage 12.1: legacy user_id IS NULL assets cleaned safely while shared assets stay intact', async () => {
  await withIsolatedServer(async ({ baseUrl }) => {
    const admin = await bootstrapAdminClient(baseUrl);
    const { sqlite } = getDatabase();

    // 1. Single project permanent delete cleans legacy user_id IS NULL asset & leaves shared asset
    const p1 = await createAuthenticatedEditorProject(admin, { title: 'Asset Doc 1' });
    const pShared = await createAuthenticatedEditorProject(admin, { title: 'Shared Doc' });
    const legacyRel1 = 'legacy-p1.png';
    const sharedRel = 'shared-p1.png';
    const legacyPath1 = writeTempAssetFile(legacyRel1);
    const sharedPath = writeTempAssetFile(sharedRel);

    insertAssetRow(sqlite, { id: 'ast_leg_1', userId: null, documentId: p1.id, storagePath: legacyRel1 });
    insertAssetRow(sqlite, { id: 'ast_shr_1', userId: null, documentId: p1.id, storagePath: sharedRel });
    insertAssetRow(sqlite, { id: 'ast_shr_2', userId: null, documentId: pShared.id, storagePath: sharedRel });

    await admin.apiJson(`/api/projects/${p1.id}/trash`, { method: 'POST' });
    const delP1 = await admin.apiJson(`/api/projects/${p1.id}`, { method: 'DELETE' });
    assert.equal(delP1.res.status, 200);
    assert.equal(fs.existsSync(legacyPath1), false, 'unreferenced legacy asset file must be unlinked');
    assert.equal(fs.existsSync(sharedPath), true, 'shared asset file referenced by another doc must remain');

    // 2. Folder permanent delete cleans legacy user_id IS NULL asset
    const folder = (await admin.apiJson('/api/folders', { method: 'POST', json: { name: 'Legacy Folder' } })).data.folder;
    const p2 = await createAuthenticatedEditorProject(admin, { title: 'Asset Doc 2' });
    await admin.apiJson(`/api/projects/${p2.id}`, { method: 'PATCH', json: { folderId: folder.id } });
    const legacyRel2 = 'legacy-folder.png';
    const legacyPath2 = writeTempAssetFile(legacyRel2);
    insertAssetRow(sqlite, { id: 'ast_leg_2', userId: null, documentId: p2.id, storagePath: legacyRel2 });
    await admin.apiJson(`/api/folders/${folder.id}/trash`, { method: 'POST' });
    assert.equal((await admin.apiJson(`/api/folders/${folder.id}?permanent=true`, { method: 'DELETE' })).res.status, 200);
    assert.equal(fs.existsSync(legacyPath2), false);

    // 3. Batch trash delete cleans legacy user_id IS NULL asset
    const p3 = await createAuthenticatedEditorProject(admin, { title: 'Asset Doc 3' });
    const legacyRel3 = 'legacy-batch.png';
    const legacyPath3 = writeTempAssetFile(legacyRel3);
    insertAssetRow(sqlite, { id: 'ast_leg_3', userId: null, documentId: p3.id, storagePath: legacyRel3 });
    await admin.apiJson(`/api/projects/${p3.id}/trash`, { method: 'POST' });
    assert.equal((await admin.apiJson('/api/trash/delete', { method: 'POST', json: { projectIds: [p3.id], folderIds: [] } })).res.status, 200);
    assert.equal(fs.existsSync(legacyPath3), false);

    // 4. Empty trash cleans legacy user_id IS NULL asset
    const p4 = await createAuthenticatedEditorProject(admin, { title: 'Asset Doc 4' });
    const legacyRel4 = 'legacy-empty.png';
    const legacyPath4 = writeTempAssetFile(legacyRel4);
    insertAssetRow(sqlite, { id: 'ast_leg_4', userId: null, documentId: p4.id, storagePath: legacyRel4 });
    await admin.apiJson(`/api/projects/${p4.id}/trash`, { method: 'POST' });
    assert.equal((await admin.apiJson('/api/trash/empty', { method: 'POST' })).res.status, 200);
    assert.equal(fs.existsSync(legacyPath4), false);

    // Shared asset row on pShared is still alive
    const sharedRemaining = sqlite.prepare('SELECT COUNT(*) AS count FROM assets WHERE storage_path = ?').get(sharedRel);
    assert.equal(Number(sharedRemaining.count), 1);

    // 5. Simulated post-commit filesystem cleanup failure must NOT cause DB inconsistency
    const pFailCleanup = await createAuthenticatedEditorProject(admin, { title: 'Cleanup Fail Doc' });
    insertAssetRow(sqlite, {
      id: 'ast_bad_path',
      userId: null,
      documentId: pFailCleanup.id,
      storagePath: '../nonexistent-outside-root.png',
    });
    await admin.apiJson(`/api/projects/${pFailCleanup.id}/trash`, { method: 'POST' });
    const delFailRes = await admin.apiJson(`/api/projects/${pFailCleanup.id}`, { method: 'DELETE' });
    assert.equal(delFailRes.res.status, 200);
    assert.equal(sqlite.prepare('SELECT COUNT(*) AS c FROM documents WHERE id = ?').get(pFailCleanup.id).c, 0);
    assert.equal(sqlite.prepare('SELECT COUNT(*) AS c FROM assets WHERE id = ?').get('ast_bad_path').c, 0);
    assert.equal(inspectDatabaseHealth(sqlite).healthy, true);
  });
});

test('Stage 12.1: page IDs use page_ prefix consistently and canonical/legacy editor URLs stay intact', async () => {
  await withIsolatedServer(async ({ baseUrl }) => {
    const admin = await bootstrapAdminClient(baseUrl);
    const { sqlite } = getDatabase();

    const pShowcase = await createAuthenticatedEditorProject(admin, { title: 'Showcase Page ID', template: 'showcase' });
    const pEmpty = await createAuthenticatedEditorProject(admin, { title: 'Empty Page ID', template: 'empty' });
    const dupRes = await admin.apiJson(`/api/projects/${pShowcase.id}/duplicate`, { method: 'POST' });
    assert.equal(dupRes.res.status, 201);
    const pDup = dupRes.data.project;

    for (const proj of [pShowcase, pEmpty, pDup]) {
      const pageRows = sqlite.prepare('SELECT id FROM pages WHERE document_id = ?').all(proj.id);
      assert.ok(pageRows.length >= 1);
      for (const row of pageRows) {
        assert.match(row.id, /^page_/, `Expected page_ prefix, got ${row.id}`);
      }
    }

    // Save cloned doc round-trip succeeds
    const dupData = (await admin.apiJson(`/api/projects/${pDup.id}`)).data;
    const saveDup = await admin.apiJson(`/api/projects/${pDup.id}/document`, {
      method: 'PUT',
      json: { expectedRevision: dupData.project.revision, snapshot: dupData.document },
    });
    assert.equal(saveDup.res.status, 200);

    // Canonical URL /files/frame/:uuid returns 200 and contains inline rename markup
    const pShowcaseUuid = pShowcase.id.replace(/^doc_/, '');
    const editorPage = await admin.getHtml(`/files/frame/${pShowcaseUuid}`);
    assert.equal(editorPage.res.status, 200);
    assert.match(editorPage.text, /data-action="doc-rename-trigger"/);
    assert.match(editorPage.text, /data-field="doc-name-input"/);
    assert.match(editorPage.text, /data-field="doc-name-feedback"/);
    assert.doesNotMatch(editorPage.text, /class="doc-name[^>]*\sstyle="/);

    // Legacy project URL redirects 302 to canonical /files/frame/:uuid
    const legacyRedirect = await admin.request(`/files/project/${pShowcase.slug}`, { method: 'GET', redirect: 'manual' });
    assert.equal(legacyRedirect.status, 302);
    assert.match(legacyRedirect.headers.get('location') || '', new RegExp(`^/files/frame/${pShowcaseUuid}(#|$|\\?)`));
  });
});

test('Stage 12.1: autosave doc:renamed syncs title without marking dirty or sending content PUT', async () => {
  const prevDocument = globalThis.document;
  const prevWindow = globalThis.window;
  const prevFetch = globalThis.fetch;

  const docNameEl = makeFakeElement('button', 'Initial');
  const indicatorEl = makeFakeElement('div');
  const statusTextEl = makeFakeElement('span', 'Saved');
  const retryBtn = makeFakeElement('button');
  const projectMetaEl = makeFakeElement('script', JSON.stringify({ id: 'doc_123', slug: 'doc-123', revision: 1, title: 'Initial' }));
  const csrfMetaEl = makeFakeElement('meta');
  csrfMetaEl.setAttribute('content', 'csrf-test');

  const selectors = {
    '[data-component="autosave-indicator"]': indicatorEl,
    '[data-field="autosave-status"]': statusTextEl,
    '[data-action="autosave-retry"]': retryBtn,
    '[data-field="doc-name"]': docNameEl,
    'meta[name="csrf-token"]': csrfMetaEl,
  };

  globalThis.document = {
    title: 'Initial — HF Frame',
    visibilityState: 'visible',
    getElementById(id) {
      return id === 'hf-frame-project-meta' ? projectMetaEl : null;
    },
    querySelector(sel) {
      return selectors[sel] || null;
    },
    addEventListener() {},
  };
  globalThis.window = {
    location: { pathname: '/files/frame/doc_123', search: '', reload() {} },
    addEventListener() {},
  };

  let fetchCalls = 0;
  globalThis.fetch = async () => {
    fetchCalls += 1;
    return {
      ok: true,
      status: 200,
      async json() {
        return { revision: 2, title: 'Renamed Elsewhere' };
      },
    };
  };

  try {
    const engine = createDocumentEngine();
    const doc = engine.createDocument({ id: 'doc_123', name: 'Initial' });
    const bus = createMiniBus();
    const state = { engine, documentId: doc.id };
    const autosave = initAutosave({ state, bus });

    // Emit doc:renamed -> must NOT mark dirty or call fetch
    bus.emit('doc:renamed', { id: doc.id, title: 'Renamed Locally' });
    assert.equal(autosave.isDirty(), false);
    assert.equal(docNameEl.textContent, 'Renamed Locally');
    assert.equal(engine.getDocument(doc.id).name, 'Renamed Locally');
    assert.equal(fetchCalls, 0);

    // Content PUT returns server authoritative title -> syncs engine & UI
    const syncedEvents = [];
    bus.on('doc:title-synced', (e) => syncedEvents.push(e));
    const saved = await autosave.flush();
    assert.equal(saved, true);
    assert.equal(fetchCalls, 1);
    assert.equal(docNameEl.textContent, 'Renamed Elsewhere');
    assert.equal(engine.getDocument(doc.id).name, 'Renamed Elsewhere');
    assert.equal(globalThis.document.title, 'Renamed Elsewhere — HF Frame');
    assert.equal(syncedEvents.length, 1);
    assert.equal(syncedEvents[0].title, 'Renamed Elsewhere');
  } finally {
    globalThis.document = prevDocument;
    globalThis.window = prevWindow;
    globalThis.fetch = prevFetch;
  }
});

test('Stage 12.1: topbar inline rename handles Escape, Enter, blur, loading, and never fakes local title on failure', async () => {
  const prevDocument = globalThis.document;
  const prevWindow = globalThis.window;
  const prevFetch = globalThis.fetch;

  const triggerEl = makeFakeElement('button', 'Initial Title');
  const inputEl = makeFakeElement('input');
  inputEl.hidden = true;
  const feedbackEl = makeFakeElement('span');
  feedbackEl.hidden = true;
  const toastEl = makeFakeElement('div');
  toastEl.hidden = true;
  const projectMetaEl = makeFakeElement('script', JSON.stringify({ id: 'doc_ui', slug: 'doc-ui', revision: 1, title: 'Initial Title' }));
  const csrfMetaEl = makeFakeElement('meta');
  csrfMetaEl.setAttribute('content', 'csrf-ui');

  const selectors = {
    '[data-action="doc-rename-trigger"]': triggerEl,
    '[data-field="doc-name-input"]': inputEl,
    '[data-field="doc-name-feedback"]': feedbackEl,
    '[data-component="status-toast"]': toastEl,
    'meta[name="csrf-token"]': csrfMetaEl,
  };

  globalThis.document = {
    title: 'Initial Title — HF Frame',
    getElementById(id) {
      return id === 'hf-frame-project-meta' ? projectMetaEl : null;
    },
    querySelector(sel) {
      return selectors[sel] || null;
    },
    querySelectorAll() {
      return [];
    },
  };
  globalThis.window = { location: { href: '' } };

  const calls = [];
  let nextFetchImpl = async () => ({ ok: true, status: 200, async json() { return { project: { title: 'Server Confirmed' } }; } });
  globalThis.fetch = async (url, opts) => {
    calls.push({ url, opts });
    return nextFetchImpl(url, opts);
  };

  const harness = await loadToolbarHarness();
  try {
    const engine = createDocumentEngine();
    const doc = engine.createDocument({ id: 'doc_ui', name: 'Initial Title' });
    const bus = createMiniBus();
    const renamedEvents = [];
    bus.on('doc:renamed', (e) => renamedEvents.push(e));

    harness.initToolbar({ state: { engine, documentId: doc.id, activeTool: 'move' }, bus });

    // 1. Escape cancels without calling API even if blur fires immediately afterward
    triggerEl.dispatch('click');
    assert.equal(inputEl.hidden, false);
    assert.equal(triggerEl.hidden, true);
    inputEl.value = 'Canceled Name';
    const escEvent = inputEl.dispatch('keydown', { key: 'Escape' });
    assert.equal(escEvent.stopped, true);
    inputEl.dispatch('blur');
    assert.equal(calls.length, 0);
    assert.equal(triggerEl.textContent, 'Initial Title');
    assert.equal(inputEl.hidden, true);

    // 2. Failed rename (409 PROJECT_TRASHED) must NOT fake local title
    nextFetchImpl = async () => ({
      ok: false,
      status: 409,
      async json() { return { code: 'PROJECT_TRASHED', error: 'Project is in Trash.' }; },
    });
    triggerEl.dispatch('click');
    inputEl.value = 'Should Not Stick';
    inputEl.dispatch('keydown', { key: 'Enter' });
    await new Promise((r) => setTimeout(r, 10));
    assert.equal(calls.length, 1);
    assert.equal(triggerEl.textContent, 'Initial Title');
    assert.equal(engine.getDocument(doc.id).name, 'Initial Title');
    assert.equal(renamedEvents.length, 0);
    assert.equal(feedbackEl.hidden, false);
    assert.match(feedbackEl.textContent, /Trash/i);

    // 3. Successful rename confirms server title and emits doc:renamed
    nextFetchImpl = async () => ({
      ok: true,
      status: 200,
      async json() { return { project: { title: 'Server Confirmed' } }; },
    });
    triggerEl.dispatch('click');
    inputEl.value = 'Client Requested';
    inputEl.dispatch('keydown', { key: 'Enter' });
    await new Promise((r) => setTimeout(r, 10));
    assert.equal(calls.length, 2);
    assert.equal(triggerEl.textContent, 'Server Confirmed');
    assert.equal(globalThis.document.title, 'Server Confirmed — HF Frame');
    assert.equal(engine.getDocument(doc.id).name, 'Server Confirmed');
    assert.equal(renamedEvents.length, 1);
    assert.equal(renamedEvents[0].title, 'Server Confirmed');

    // 4. Blur saves ONLY if changed & non-empty; unchanged/empty blur does NOT call fetch
    triggerEl.dispatch('click');
    inputEl.value = '   Server Confirmed   ';
    inputEl.dispatch('blur');
    assert.equal(calls.length, 2, 'unchanged title on blur must not call API');
    assert.equal(inputEl.hidden, true);

    triggerEl.dispatch('click');
    inputEl.value = '   ';
    inputEl.dispatch('blur');
    assert.equal(calls.length, 2, 'empty title on blur must close without calling API');
    assert.equal(triggerEl.textContent, 'Server Confirmed');

    // 5. Blur with valid changed title shows loading state and awaits server before updating confirmed title
    let resolveDelayed;
    nextFetchImpl = () => new Promise((resolve) => {
      resolveDelayed = resolve;
    });
    triggerEl.dispatch('click');
    inputEl.value = 'Blur Updated Title';
    inputEl.dispatch('blur');
    assert.equal(calls.length, 3);
    assert.equal(triggerEl.textContent, 'Server Confirmed', 'local confirmed title must NOT change before server 200 OK');
    assert.equal(triggerEl.classList.contains('is-saving'), true);
    assert.equal(inputEl.disabled, true);
    assert.equal(inputEl.getAttribute('aria-busy'), 'true');

    resolveDelayed({
      ok: true,
      status: 200,
      json: async () => ({ project: { title: 'Blur Server Confirmed' } }),
    });
    await new Promise((r) => setTimeout(r, 10));
    assert.equal(triggerEl.classList.contains('is-saving'), false);
    assert.equal(inputEl.disabled, false);
    assert.equal(triggerEl.textContent, 'Blur Server Confirmed');
    assert.equal(engine.getDocument(doc.id).name, 'Blur Server Confirmed');

    // 6. Network rejection keeps confirmed title intact and displays inline feedback
    nextFetchImpl = async () => {
      throw new Error('ECONNRESET');
    };
    triggerEl.dispatch('click');
    inputEl.value = 'Offline Rename Attempt';
    inputEl.dispatch('keydown', { key: 'Enter' });
    await new Promise((r) => setTimeout(r, 10));
    assert.equal(calls.length, 4);
    assert.equal(triggerEl.textContent, 'Blur Server Confirmed');
    assert.equal(engine.getDocument(doc.id).name, 'Blur Server Confirmed');
    assert.equal(feedbackEl.hidden, false);
    assert.match(feedbackEl.textContent, /Network error/i);
  } finally {
    harness.cleanup();
    globalThis.document = prevDocument;
    globalThis.window = prevWindow;
    globalThis.fetch = prevFetch;
  }
});
