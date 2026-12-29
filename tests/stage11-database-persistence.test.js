import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import Database from 'better-sqlite3';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import { ENV } from '../apps/server/src/config/env.js';
import { getDatabase } from '../apps/server/src/database/client.js';
import {
  createDatabaseBackup,
  inspectDatabaseHealth,
  pruneExpiredSessions,
  restoreDatabaseBackup,
  verifyDatabaseBackup,
} from '../apps/server/src/database/maintenance.js';
import {
  deleteUserAsset,
  uploadProjectAsset,
} from '../apps/server/src/services/assetService.js';
import { resolveSafeStoragePath } from '../apps/server/src/storage/paths.js';
import { createDocumentEngine } from '../packages/document-engine/src/index.js';
import {
  TestHttpClient,
  bootstrapAdminClient,
  withIsolatedServer,
} from './helpers/testServer.js';

// Minimal valid magic-byte binary buffers for supported raster image formats
const VALID_PNG_BASE64 = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
  0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
]).toString('base64');

const VALID_JPEG_BASE64 = Buffer.from([
  0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46,
  0x49, 0x46, 0x00, 0x01, 0x01, 0x00, 0x00, 0x01,
]).toString('base64');

const VALID_GIF_BASE64 = Buffer.from('GIF89a\x01\x00\x01\x00\x00\x00\x00;', 'binary').toString('base64');

const VALID_WEBP_BASE64 = Buffer.from([
  0x52, 0x49, 0x46, 0x46, 0x10, 0x00, 0x00, 0x00,
  0x57, 0x45, 0x42, 0x50, 0x56, 0x50, 0x38, 0x20,
]).toString('base64');

async function provisionUser(adminClient, baseUrl, { username, email, displayName, password }) {
  await adminClient.getHtml('/admin/users/create');
  const createRes = await adminClient.postForm('/admin/users/create', {
    username,
    email,
    displayName,
    role: 'user',
    temporaryPassword: `Init-${password}`,
  });
  assert.equal(createRes.status, 201);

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

test('Stage 11 Migration Upgrade: populated 0000 database upgrades cleanly through 0003 with indexes & data preserved', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hf-fig-s11-mig-'));
  const dbPath = path.join(tmpDir, 'legacy.db');
  const mig0000 = fs.readFileSync('database/migrations/0000_initial_foundation.sql', 'utf8');

  try {
    const sqlite = new Database(dbPath);
    sqlite.pragma('foreign_keys = ON');
    for (const stmt of mig0000.split('--> statement-breakpoint')) {
      const trimmed = stmt.trim();
      if (trimmed) sqlite.exec(trimmed);
    }

    const now = Date.now();
    const nodes = [
      {
        id: 'node_front',
        documentId: 'doc_legacy-1',
        pageId: 'page_legacy-1',
        type: 'TEXT',
        name: 'Front Label',
        parentId: null,
        childIds: [],
        position: { x: 10, y: 20 },
        size: { width: 120, height: 32 },
        text: { characters: 'DEC-010 Frontmost' },
        metadata: { text: 'DEC-010 Frontmost' },
      },
      {
        id: 'node_back',
        documentId: 'doc_legacy-1',
        pageId: 'page_legacy-1',
        type: 'RECTANGLE',
        name: 'Back Rect',
        parentId: null,
        childIds: [],
        position: { x: 0, y: 0 },
        size: { width: 200, height: 100 },
      },
    ];

    sqlite
      .prepare('INSERT INTO documents (id, title, schema_version, created_at, updated_at) VALUES (?, ?, 1, ?, ?)')
      .run('doc_legacy-1', 'Legacy Design', now, now);
    sqlite
      .prepare(
        'INSERT INTO pages (id, document_id, name, sort_order, background_color, nodes_json, created_at, updated_at) VALUES (?, ?, ?, 0, ?, ?, ?, ?)',
      )
      .run('page_legacy-1', 'doc_legacy-1', 'Page 1', '#3A3A3A', JSON.stringify(nodes), now, now);
    sqlite
      .prepare(
        'INSERT INTO assets (id, document_id, file_name, mime_type, byte_size, storage_path, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
      )
      .run('ast_legacy-1', 'doc_legacy-1', 'legacy.png', 'image/png', 16, 'legacy.png', now);

    // Apply 0001 -> 0002 -> 0003 incrementally on the populated 0000 database
    for (const file of [
      '0001_overrated_husk.sql',
      '0002_folder_trash_lifecycle.sql',
      '0003_stage11_persistence_indexes.sql',
    ]) {
      const sql = fs.readFileSync(path.join('database/migrations', file), 'utf8');
      for (const stmt of sql.split('--> statement-breakpoint')) {
        const trimmed = stmt.trim();
        if (trimmed) sqlite.exec(trimmed);
      }
    }

    const health = inspectDatabaseHealth(sqlite);
    assert.equal(health.integrityOk, true);
    assert.equal(health.foreignKeyViolations.length, 0);
    assert.equal(health.tableCount, 7);
    assert.equal(health.tableCounts.documents, 1);
    assert.equal(health.tableCounts.pages, 1);
    assert.equal(health.tableCounts.assets, 1);

    const docIndexes = new Set(health.indexesByTable.documents.map((i) => i.name));
    assert.equal(docIndexes.has('documents_user_trashed_folder_idx'), true);
    assert.equal(docIndexes.has('documents_user_trashed_opened_idx'), true);

    const assetIndexes = new Set(health.indexesByTable.assets.map((i) => i.name));
    assert.equal(assetIndexes.has('assets_storage_path_idx'), true);

    const savedPage = sqlite.prepare('SELECT id, nodes_json FROM pages WHERE id = ?').get('page_legacy-1');
    const savedNodes = JSON.parse(savedPage.nodes_json);
    assert.equal(savedNodes[0].id, 'node_front', 'DEC-010 index 0 frontmost order must survive migration');
    assert.equal(savedNodes[1].id, 'node_back');

    sqlite.close();

    // Also verify fresh Drizzle migrator reaches 4 applied migrations cleanly
    const freshPath = path.join(tmpDir, 'fresh.db');
    const freshSqlite = new Database(freshPath);
    freshSqlite.pragma('foreign_keys = ON');
    migrate(drizzle(freshSqlite), { migrationsFolder: 'database/migrations' });
    const freshHealth = inspectDatabaseHealth(freshSqlite);
    assert.equal(freshHealth.healthy, true);
    assert.equal(freshHealth.appliedMigrationCount, 4);
    freshSqlite.close();
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Stage 11 Backup, Verify, Tamper Detection, Restore & Expired Session Pruning', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hf-fig-s11-bak-'));
  const liveDbPath = path.join(tmpDir, 'live.db');
  const backupDir = path.join(tmpDir, 'backups');
  const restoredDbPath = path.join(tmpDir, 'restored.db');

  try {
    const sqlite = new Database(liveDbPath);
    sqlite.pragma('journal_mode = WAL');
    sqlite.pragma('foreign_keys = ON');
    migrate(drizzle(sqlite), { migrationsFolder: 'database/migrations' });

    const now = Date.now();
    sqlite
      .prepare(
        `INSERT INTO users (id, username, email, display_name, role, status, password_hash, must_change_password, created_at, updated_at)
         VALUES ('usr_1', 'maker', 'maker@hf-fig.local', 'Maker', 'user', 'active', 'hash', 0, ?, ?)`,
      )
      .run(now, now);
    sqlite
      .prepare(
        `INSERT INTO user_sessions (id, user_id, token_hash, csrf_token, expires_at, last_seen_at, created_at)
         VALUES ('ses_exp', 'usr_1', 'tok_exp', 'csrf_1', ?, ?, ?)`,
      )
      .run(now - 10_000, now - 20_000, now - 30_000);
    sqlite
      .prepare(
        `INSERT INTO user_sessions (id, user_id, token_hash, csrf_token, expires_at, last_seen_at, created_at)
         VALUES ('ses_ok', 'usr_1', 'tok_ok', 'csrf_2', ?, ?, ?)`,
      )
      .run(now + 60_000, now, now);

    // Inspect reports expired session cleanly
    const beforePrune = inspectDatabaseHealth(sqlite, { now });
    assert.equal(beforePrune.healthy, true);
    assert.equal(beforePrune.consistency.expiredSessionsCount, 1);

    const pruned = pruneExpiredSessions(sqlite, now);
    assert.equal(pruned, 1);
    const afterPrune = inspectDatabaseHealth(sqlite, { now });
    assert.equal(afterPrune.consistency.expiredSessionsCount, 0);
    assert.equal(afterPrune.tableCounts.user_sessions, 1);

    // Create online backup while live WAL connection is still open
    const backup = await createDatabaseBackup({
      sourcePath: liveDbPath,
      backupDir,
      label: 'stage11-test',
    });
    assert.ok(fs.existsSync(backup.backupPath));
    assert.ok(fs.existsSync(backup.manifestPath));
    assert.equal(backup.manifest.tableCounts.users, 1);
    assert.equal(backup.manifest.appliedMigrationCount, 4);

    // Verify backup passes checksum + row parity + integrity + FK checks
    const verified = verifyDatabaseBackup(backup.backupPath);
    assert.equal(verified.valid, true);
    assert.equal(verified.checksumMatch, true);
    assert.equal(verified.rowCountsMatch, true);

    // Restore into a new DB target
    const restoreNew = await restoreDatabaseBackup({
      backupPath: backup.backupPath,
      targetPath: restoredDbPath,
    });
    assert.equal(restoreNew.restored, true);
    assert.equal(restoreNew.health.integrityOk, true);
    assert.equal(restoreNew.health.tableCounts.users, 1);

    // Restoring over an existing DB automatically creates a pre-restore safety backup
    const restoreExisting = await restoreDatabaseBackup({
      backupPath: backup.backupPath,
      targetPath: restoredDbPath,
      safetyBackupDir: path.join(tmpDir, 'safety'),
    });
    assert.equal(restoreExisting.restored, true);
    assert.ok(restoreExisting.safetyBackupPath && fs.existsSync(restoreExisting.safetyBackupPath));

    // Tampering with manifest SHA-256 fails verification and blocks restore
    const manifest = JSON.parse(fs.readFileSync(backup.manifestPath, 'utf8'));
    manifest.sha256 = '0'.repeat(64);
    fs.writeFileSync(backup.manifestPath, JSON.stringify(manifest, null, 2));
    const tampered = verifyDatabaseBackup(backup.backupPath);
    assert.equal(tampered.valid, false);
    assert.equal(tampered.checksumMatch, false);
    await assert.rejects(
      () => restoreDatabaseBackup({ backupPath: backup.backupPath, targetPath: restoredDbPath }),
      /invalid or corrupted backup/i,
    );

    sqlite.close();
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Stage 11 Persistence Hardening: cross-doc page ID conflict, created_at preservation, 0-page fallback persistence & corrupt JSON guard', async () => {
  await withIsolatedServer(async ({ baseUrl }) => {
    const admin = await bootstrapAdminClient(baseUrl);
    const alice = await provisionUser(admin, baseUrl, {
      username: 'alice11',
      email: 'alice11@hf-fig.local',
      displayName: 'Alice 11',
      password: 'Alice11Password!',
    });

    const { data: docACreated } = await alice.apiJson('/api/projects', {
      method: 'POST',
      json: { title: 'Doc A', template: 'blank' },
    });
    const { data: docBCreated } = await alice.apiJson('/api/projects', {
      method: 'POST',
      json: { title: 'Doc B', template: 'blank' },
    });

    const { data: docALoaded } = await alice.apiJson(`/api/projects/${docACreated.project.id}`);
    const { data: docBLoaded } = await alice.apiJson(`/api/projects/${docBCreated.project.id}`);
    const docBPageId = docBLoaded.document.pages[0].id;

    // 1. Attempt to save Doc A with Doc B's page.id -> clean 409 PAGE_ID_CONFLICT & rollback
    const collidingSnapshot = structuredClone(docALoaded.document);
    collidingSnapshot.document.pageIds = [docBPageId];
    collidingSnapshot.document.activePageId = docBPageId;
    collidingSnapshot.pages = [
      { ...collidingSnapshot.pages[0], id: docBPageId, documentId: docACreated.project.id },
    ];
    const { res: conflictRes, data: conflictErr } = await alice.apiJson(
      `/api/projects/${docACreated.project.id}/document`,
      {
        method: 'PUT',
        json: { expectedRevision: 1, snapshot: collidingSnapshot },
      },
    );
    assert.equal(conflictRes.status, 409);
    assert.equal(conflictErr.code, 'PAGE_ID_CONFLICT');

    // Verify neither Doc A nor Doc B was mutated
    const { data: docAAfterConflict } = await alice.apiJson(`/api/projects/${docACreated.project.id}`);
    assert.equal(docAAfterConflict.project.revision, 1);
    const { data: docBAfterConflict } = await alice.apiJson(`/api/projects/${docBCreated.project.id}`);
    assert.equal(docBAfterConflict.document.pages[0].id, docBPageId);

    // 2. Preserve existing DB pages.created_at, sanitize invalid backgroundColor & non-object metadata
    const { sqlite } = getDatabase();
    const docAPageId = docALoaded.document.pages[0].id;
    const originalCreatedAt = Number(
      sqlite.prepare('SELECT created_at FROM pages WHERE id = ?').get(docAPageId).created_at,
    );

    const engine = createDocumentEngine();
    engine.deserializeDocument(docALoaded.document);
    const frame = engine.createNode(docAPageId, {
      type: 'FRAME',
      name: 'Hero Frame',
      position: { x: 20, y: 30 },
      size: { width: 400, height: 240 },
    });
    engine.createNode(docAPageId, {
      type: 'TEXT',
      name: 'Title Layer',
      parentId: frame.id,
      position: { x: 16, y: 16 },
      size: { width: 200, height: 40 },
      text: { characters: 'Stage 11 Persistence' },
    });
    const saveSnap = JSON.parse(engine.serializeDocument(docACreated.project.id));
    saveSnap.pages[0].createdAt = 123; // spoofed timestamp should be ignored
    saveSnap.pages[0].backgroundColor = 'not-a-hex;evil';
    saveSnap.pages[0].metadata = ['not', 'an', 'object'];
    saveSnap.document.metadata = 'invalid-string';

    const { res: saveOkRes, data: saveOkData } = await alice.apiJson(
      `/api/projects/${docACreated.project.id}/document`,
      {
        method: 'PUT',
        json: { expectedRevision: 1, snapshot: saveSnap },
      },
    );
    assert.equal(saveOkRes.status, 200);
    assert.equal(saveOkData.revision, 2);

    const updatedPageRow = sqlite
      .prepare('SELECT created_at, background_color, metadata_json, nodes_json FROM pages WHERE id = ?')
      .get(docAPageId);
    assert.equal(Number(updatedPageRow.created_at), originalCreatedAt);
    assert.equal(updatedPageRow.background_color, '#3A3A3A');
    assert.equal(updatedPageRow.metadata_json, '{}');
    const savedNodes = JSON.parse(updatedPageRow.nodes_json);
    assert.equal(savedNodes.length, 2);
    assert.ok(savedNodes.some((n) => n.parentId === frame.id && n.text?.characters === 'Stage 11 Persistence'));

    // 3. Zero-page document auto-persists fallback page atomically (no orphan active_page_id)
    sqlite.prepare('DELETE FROM pages WHERE document_id = ?').run(docBCreated.project.id);
    sqlite.prepare('UPDATE documents SET active_page_id = NULL WHERE id = ?').run(docBCreated.project.id);
    const { res: openZeroRes, data: openZeroData } = await alice.apiJson(`/api/projects/${docBCreated.project.id}`);
    assert.equal(openZeroRes.status, 200);
    assert.equal(openZeroData.document.pages.length, 1);
    const healthAfterZero = inspectDatabaseHealth(sqlite);
    assert.equal(healthAfterZero.consistency.orphanActivePageIds.length, 0);
    assert.equal(healthAfterZero.consistency.documentsWithoutPages.length, 0);

    // 4. Corrupt nodes_json blocks duplicate cleanly instead of silently wiping to []
    sqlite.prepare("UPDATE pages SET nodes_json = '{broken-json' WHERE id = ?").run(docAPageId);
    const { res: dupFailRes, data: dupFailData } = await alice.apiJson(
      `/api/projects/${docACreated.project.id}/duplicate`,
      { method: 'POST' },
    );
    assert.equal(dupFailRes.status, 500);
    assert.equal(dupFailData.code, 'CORRUPT_PAGE_DATA');
    // Confirm original project row count is still 2 (transaction rolled back cleanly)
    const docCount = Number(sqlite.prepare('SELECT COUNT(*) AS count FROM documents').get().count);
    assert.equal(docCount, 2);

    // Repair nodes_json so final DB health check passes
    sqlite.prepare('UPDATE pages SET nodes_json = ? WHERE id = ?').run(updatedPageRow.nodes_json, docAPageId);

    // 5. Transactional rename & move preserve ownership without incrementing content revision (Stage 12.1)
    const { res: folderRes, data: folderData } = await alice.apiJson('/api/folders', {
      method: 'POST',
      json: { name: 'Archive' },
    });
    assert.equal(folderRes.status, 201);
    const { res: patchRes, data: patchData } = await alice.apiJson(`/api/projects/${docACreated.project.id}`, {
      method: 'PATCH',
      json: { title: 'Doc A Renamed', folderId: folderData.folder.id },
    });
    assert.equal(patchRes.status, 200);
    assert.equal(patchData.project.title, 'Doc A Renamed');
    assert.equal(patchData.project.folderId, folderData.folder.id);
    assert.equal(patchData.project.revision, 2);

    assert.equal(inspectDatabaseHealth(sqlite).healthy, true);
  });
});

test('Stage 11 Protected Asset APIs: magic-byte upload, sanitization, isolation & reference-counted delete', async () => {
  await withIsolatedServer(async ({ baseUrl }) => {
    const admin = await bootstrapAdminClient(baseUrl);
    const alice = await provisionUser(admin, baseUrl, {
      username: 'asset_alice',
      email: 'asset_alice@hf-fig.local',
      displayName: 'Asset Alice',
      password: 'AlicePassword123!',
    });
    const bob = await provisionUser(admin, baseUrl, {
      username: 'asset_bob',
      email: 'asset_bob@hf-fig.local',
      displayName: 'Asset Bob',
      password: 'BobPassword123!',
    });

    const { data: created } = await alice.apiJson('/api/projects', {
      method: 'POST',
      json: { title: 'Brand Kit' },
    });
    const projectId = created.project.id;

    // Upload valid PNG (with traversal filename that must be sanitized), JPEG, GIF, WebP
    const { res: pngRes, data: pngData } = await alice.apiJson(`/api/projects/${projectId}/assets`, {
      method: 'POST',
      json: {
        fileName: '../../evil/path/logo.png',
        mimeType: 'image/png',
        dataBase64: VALID_PNG_BASE64,
      },
    });
    assert.equal(pngRes.status, 201);
    assert.equal(pngData.asset.fileName, 'logo.png');
    assert.equal(pngData.asset.mimeType, 'image/png');
    assert.equal('storagePath' in pngData.asset, false, 'Internal storagePath must never be exposed');

    const { res: jpgRes } = await alice.apiJson(`/api/projects/${projectId}/assets`, {
      method: 'POST',
      json: { fileName: 'photo.jpg', mimeType: 'image/jpeg', dataBase64: `data:image/jpeg;base64,${VALID_JPEG_BASE64}` },
    });
    assert.equal(jpgRes.status, 201);

    const { res: gifRes } = await alice.apiJson(`/api/projects/${projectId}/assets`, {
      method: 'POST',
      json: { fileName: 'anim.gif', mimeType: 'image/gif', dataBase64: VALID_GIF_BASE64 },
    });
    assert.equal(gifRes.status, 201);

    const { res: webpRes } = await alice.apiJson(`/api/projects/${projectId}/assets`, {
      method: 'POST',
      json: { fileName: 'card.webp', mimeType: 'image/webp', dataBase64: VALID_WEBP_BASE64 },
    });
    assert.equal(webpRes.status, 201);

    // Reject unsupported MIME (415), upload sanitized SVG (201, XSS stripped), reject MIME mismatch (400), invalid base64 (400), oversized payload (413)
    const { res: tiffBlocked } = await alice.apiJson(`/api/projects/${projectId}/assets`, {
      method: 'POST',
      json: {
        fileName: 'photo.tiff',
        mimeType: 'image/tiff',
        dataBase64: Buffer.from('II*\x00\x08\x00\x00\x00').toString('base64'),
      },
    });
    assert.equal(tiffBlocked.status, 415);

    const { res: svgSanitizedRes, data: svgSanitizedData } = await alice.apiJson(`/api/projects/${projectId}/assets`, {
      method: 'POST',
      json: {
        fileName: 'xss.svg',
        mimeType: 'image/svg+xml',
        dataBase64: Buffer.from('<svg width="40" height="40" onload="alert(1)"><script>alert(1)</script><rect width="40" height="40" fill="#0D99FF"/></svg>').toString('base64'),
      },
    });
    assert.equal(svgSanitizedRes.status, 201);
    assert.equal(svgSanitizedData.asset.mimeType, 'image/svg+xml');
    const fetchedSanitizedSvg = await alice.request(`/api/assets/${svgSanitizedData.asset.id}`);
    assert.equal(fetchedSanitizedSvg.status, 200);
    assert.match(fetchedSanitizedSvg.headers.get('content-security-policy') || '', /sandbox/i);
    const fetchedSvgText = await fetchedSanitizedSvg.text();
    assert.equal(/onload|<script/i.test(fetchedSvgText), false);

    const { res: mismatchBlocked } = await alice.apiJson(`/api/projects/${projectId}/assets`, {
      method: 'POST',
      json: {
        fileName: 'fake.png',
        mimeType: 'image/png',
        dataBase64: VALID_JPEG_BASE64,
      },
    });
    assert.equal(mismatchBlocked.status, 400);

    const { res: badB64 } = await alice.apiJson(`/api/projects/${projectId}/assets`, {
      method: 'POST',
      json: { fileName: 'bad.png', mimeType: 'image/png', dataBase64: '!!!not-base64!!!' },
    });
    assert.equal(badB64.status, 400);

    const { res: tooLarge } = await alice.apiJson(`/api/projects/${projectId}/assets`, {
      method: 'POST',
      json: {
        fileName: 'huge.png',
        mimeType: 'image/png',
        dataBase64: Buffer.alloc(2 * 1024 * 1024 + 16, 0x89).toString('base64'),
      },
    });
    assert.equal(tooLarge.status, 413);

    // List & fetch protected asset bytes
    const { res: listRes, data: listData } = await alice.apiJson(`/api/projects/${projectId}/assets`);
    assert.equal(listRes.status, 200);
    assert.equal(listData.count, 5);

    const served = await alice.request(pngData.asset.url);
    assert.equal(served.status, 200);
    assert.equal(served.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(Buffer.from(await served.arrayBuffer()).toString('base64'), VALID_PNG_BASE64);

    // Strict multi-user isolation
    assert.equal((await bob.apiJson(`/api/projects/${projectId}/assets`)).res.status, 404);
    assert.equal(
      (
        await bob.apiJson(`/api/projects/${projectId}/assets`, {
          method: 'POST',
          json: { fileName: 'intrude.png', mimeType: 'image/png', dataBase64: VALID_PNG_BASE64 },
        })
      ).res.status,
      404,
    );
    assert.equal((await bob.request(pngData.asset.url)).status, 403);
    assert.equal((await bob.apiJson(`/api/assets/${pngData.asset.id}`, { method: 'DELETE' })).res.status, 403);

    // Reference-counted deletion across duplicated project
    const { res: dupRes, data: dupData } = await alice.apiJson(`/api/projects/${projectId}/duplicate`, {
      method: 'POST',
    });
    assert.equal(dupRes.status, 201);
    const { data: dupAssets } = await alice.apiJson(`/api/projects/${dupData.project.id}/assets`);
    const dupPng = dupAssets.assets.find((a) => a.fileName === 'logo.png');
    assert.ok(dupPng);

    // Record underlying disk file path to verify ref-counting directly
    const { sqlite } = getDatabase();
    const diskRelPath = sqlite.prepare('SELECT storage_path FROM assets WHERE id = ?').get(pngData.asset.id).storage_path;
    const diskFullPath = path.join(ENV.STORAGE_DIR, 'assets', diskRelPath);
    assert.equal(fs.existsSync(diskFullPath), true);

    // Deleting original asset row keeps disk file alive because duplicate still references it
    const { res: del1Res, data: del1Data } = await alice.apiJson(`/api/assets/${pngData.asset.id}`, {
      method: 'DELETE',
    });
    assert.equal(del1Res.status, 200);
    assert.equal(del1Data.unlinkedFile, false);
    assert.equal(fs.existsSync(diskFullPath), true);

    // Duplicate can still serve the shared PNG bytes cleanly
    const dupServed = await alice.request(dupPng.url);
    assert.equal(dupServed.status, 200);
    assert.equal(Buffer.from(await dupServed.arrayBuffer()).toString('base64'), VALID_PNG_BASE64);

    // Deleting the last referencing asset row unlinks the disk file cleanly
    const { res: del2Res, data: del2Data } = await alice.apiJson(`/api/assets/${dupPng.id}`, {
      method: 'DELETE',
    });
    assert.equal(del2Res.status, 200);
    assert.equal(del2Data.unlinkedFile, true);
    assert.equal(fs.existsSync(diskFullPath), false);

    // Uploading into a trashed project is rejected with 409
    await alice.apiJson(`/api/projects/${projectId}/trash`, { method: 'POST' });
    const { res: trashedUpload } = await alice.apiJson(`/api/projects/${projectId}/assets`, {
      method: 'POST',
      json: { fileName: 'after-trash.png', mimeType: 'image/png', dataBase64: VALID_PNG_BASE64 },
    });
    assert.equal(trashedUpload.status, 409);

    assert.equal(inspectDatabaseHealth(sqlite).healthy, true);
  });
});

test('Stage 11.2 Asset API Security & Edge Coverage: auth/CSRF/password-change, 2 MiB boundary, MIME conflict, Windows traversal, legacy owner & DB rollback cleanup', async () => {
  await withIsolatedServer(async ({ baseUrl }) => {
    const admin = await bootstrapAdminClient(baseUrl);
    const alice = await provisionUser(admin, baseUrl, {
      username: 's112_alice',
      email: 's112_alice@hf-fig.local',
      displayName: 'S112 Alice',
      password: 'Alice112Password!',
    });
    const bob = await provisionUser(admin, baseUrl, {
      username: 's112_bob',
      email: 's112_bob@hf-fig.local',
      displayName: 'S112 Bob',
      password: 'Bob112Password!',
    });

    // Provision a user who has NOT changed temporary password yet
    await admin.getHtml('/admin/users/create');
    const tempCreateRes = await admin.postForm('/admin/users/create', {
      username: 's112_temp',
      email: 's112_temp@hf-fig.local',
      displayName: 'S112 Temp',
      role: 'user',
      temporaryPassword: 'Temp112Password!',
    });
    assert.equal(tempCreateRes.status, 201);
    const tempClient = new TestHttpClient(baseUrl);
    await tempClient.refreshCsrf('/login');
    const tempLoginRes = await tempClient.postForm('/login', {
      identifier: 's112_temp',
      password: 'Temp112Password!',
    });
    assert.equal(tempLoginRes.status, 302);
    await tempClient.getHtml('/files/settings');

    const { data: created } = await alice.apiJson('/api/projects', {
      method: 'POST',
      json: { title: 'Stage 11.2 Assets' },
    });
    const projectId = created.project.id;

    // 1. Unauthenticated requests return 401 across all asset endpoints
    const anon = new TestHttpClient(baseUrl);
    await anon.refreshCsrf('/login');
    assert.equal((await anon.apiJson(`/api/projects/${projectId}/assets`)).res.status, 401);
    assert.equal(
      (
        await anon.apiJson(`/api/projects/${projectId}/assets`, {
          method: 'POST',
          json: { fileName: 'anon.png', mimeType: 'image/png', dataBase64: VALID_PNG_BASE64 },
        })
      ).res.status,
      401,
    );
    assert.equal((await anon.request('/api/assets/ast_nonexistent')).status, 401);
    assert.equal((await anon.apiJson('/api/assets/ast_nonexistent', { method: 'DELETE' })).res.status, 401);

    // 2. Missing or invalid CSRF token returns 403 CSRF_INVALID on upload and delete
    const { res: missingCsrfUpload, data: missingCsrfUploadErr } = await alice.apiJson(
      `/api/projects/${projectId}/assets`,
      {
        method: 'POST',
        csrfToken: null,
        json: { fileName: 'nocsrf.png', mimeType: 'image/png', dataBase64: VALID_PNG_BASE64 },
      },
    );
    assert.equal(missingCsrfUpload.status, 403);
    assert.equal(missingCsrfUploadErr.code, 'CSRF_INVALID');

    const { res: badCsrfUpload, data: badCsrfUploadErr } = await alice.apiJson(
      `/api/projects/${projectId}/assets`,
      {
        method: 'POST',
        csrfToken: 'invalid-csrf-token',
        json: { fileName: 'badcsrf.png', mimeType: 'image/png', dataBase64: VALID_PNG_BASE64 },
      },
    );
    assert.equal(badCsrfUpload.status, 403);
    assert.equal(badCsrfUploadErr.code, 'CSRF_INVALID');

    const { res: badCsrfDelete, data: badCsrfDeleteErr } = await alice.apiJson(
      '/api/assets/ast_fake',
      { method: 'DELETE', csrfToken: 'invalid-csrf-token' },
    );
    assert.equal(badCsrfDelete.status, 403);
    assert.equal(badCsrfDeleteErr.code, 'CSRF_INVALID');

    // 3. Cross-origin Origin header returns 403 CSRF_ORIGIN_MISMATCH
    const { res: badOriginUpload, data: badOriginUploadErr } = await alice.apiJson(
      `/api/projects/${projectId}/assets`,
      {
        method: 'POST',
        origin: 'https://evil.example.com',
        json: { fileName: 'evil.png', mimeType: 'image/png', dataBase64: VALID_PNG_BASE64 },
      },
    );
    assert.equal(badOriginUpload.status, 403);
    assert.equal(badOriginUploadErr.code, 'CSRF_ORIGIN_MISMATCH');

    const { res: badOriginDelete, data: badOriginDeleteErr } = await alice.apiJson(
      '/api/assets/ast_fake',
      { method: 'DELETE', origin: 'https://evil.example.com' },
    );
    assert.equal(badOriginDelete.status, 403);
    assert.equal(badOriginDeleteErr.code, 'CSRF_ORIGIN_MISMATCH');

    // 4. User with mustChangePassword=1 is blocked with 403 PASSWORD_CHANGE_REQUIRED
    const tempGetList = await tempClient.apiJson(`/api/projects/${projectId}/assets`);
    assert.equal(tempGetList.res.status, 403);
    assert.equal(tempGetList.data.code, 'PASSWORD_CHANGE_REQUIRED');

    const tempUpload = await tempClient.apiJson(`/api/projects/${projectId}/assets`, {
      method: 'POST',
      json: { fileName: 'temp.png', mimeType: 'image/png', dataBase64: VALID_PNG_BASE64 },
    });
    assert.equal(tempUpload.res.status, 403);
    assert.equal(tempUpload.data.code, 'PASSWORD_CHANGE_REQUIRED');

    assert.equal((await tempClient.request('/api/assets/ast_fake')).status, 403);
    const tempDelete = await tempClient.apiJson('/api/assets/ast_fake', { method: 'DELETE' });
    assert.equal(tempDelete.res.status, 403);
    assert.equal(tempDelete.data.code, 'PASSWORD_CHANGE_REQUIRED');

    // 5. Upload exact 2 MiB PNG payload succeeds (201)
    const exactTwoMiB = Buffer.alloc(2 * 1024 * 1024, 0x00);
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(exactTwoMiB, 0);
    const { res: exactRes, data: exactData } = await alice.apiJson(`/api/projects/${projectId}/assets`, {
      method: 'POST',
      json: {
        fileName: 'exact-2mb.png',
        mimeType: 'image/png',
        dataBase64: exactTwoMiB.toString('base64'),
      },
    });
    assert.equal(exactRes.status, 201);
    assert.equal(exactData.asset.byteSize, 2 * 1024 * 1024);

    // 6. Upload 2 MiB + 1 byte is rejected with 413 ASSET_TOO_LARGE
    const overTwoMiB = Buffer.alloc(2 * 1024 * 1024 + 1, 0x00);
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(overTwoMiB, 0);
    const { res: overRes, data: overData } = await alice.apiJson(`/api/projects/${projectId}/assets`, {
      method: 'POST',
      json: {
        fileName: 'over-2mb.png',
        mimeType: 'image/png',
        dataBase64: overTwoMiB.toString('base64'),
      },
    });
    assert.equal(overRes.status, 413);
    assert.equal(overData.code, 'ASSET_TOO_LARGE');

    // 7. Empty payload (empty string, whitespace, and empty data URI) is rejected with 400
    for (const emptyPayload of ['', '   ', 'data:image/png;base64,']) {
      const { res: emptyRes } = await alice.apiJson(`/api/projects/${projectId}/assets`, {
        method: 'POST',
        json: { fileName: 'empty.png', mimeType: 'image/png', dataBase64: emptyPayload },
      });
      assert.equal(emptyRes.status, 400);
    }

    // 8. Conflicting mimeType and dataUriMime is rejected with 400 ASSET_MIME_MISMATCH
    const { res: conflictMimeRes, data: conflictMimeErr } = await alice.apiJson(
      `/api/projects/${projectId}/assets`,
      {
        method: 'POST',
        json: {
          fileName: 'conflict.png',
          mimeType: 'image/png',
          dataBase64: `data:image/jpeg;base64,${VALID_PNG_BASE64}`,
        },
      },
    );
    assert.equal(conflictMimeRes.status, 400);
    assert.equal(conflictMimeErr.code, 'ASSET_MIME_MISMATCH');

    // 9. Windows backslash traversal rejected in storage resolver & sanitized on upload
    assert.throws(() => resolveSafeStoragePath('assets', '..\\..\\secret.png'), /Invalid storage target/);
    const { sqlite } = getDatabase();
    const { res: winNameRes, data: winNameData } = await alice.apiJson(`/api/projects/${projectId}/assets`, {
      method: 'POST',
      json: {
        fileName: '..\\..\\windows\\system32\\icon.png',
        mimeType: 'image/png',
        dataBase64: VALID_PNG_BASE64,
      },
    });
    assert.equal(winNameRes.status, 201);
    assert.equal(winNameData.asset.fileName, 'icon.png');
    const winStoredPath = sqlite
      .prepare('SELECT storage_path FROM assets WHERE id = ?')
      .get(winNameData.asset.id).storage_path;
    assert.equal(winStoredPath.includes('\\'), false);
    assert.equal(winStoredPath.includes('..'), false);

    // Tampered DB storage_path using Windows backslash traversal is blocked on GET (400)
    const aliceId = sqlite.prepare('SELECT id FROM users WHERE username = ?').get('s112_alice').id;
    sqlite
      .prepare(
        `INSERT INTO assets (id, user_id, document_id, file_name, mime_type, byte_size, storage_path, created_at)
         VALUES ('ast_win_trav', ?, ?, 'trav.png', 'image/png', 16, '..\\..\\evil.png', ?)`,
      )
      .run(aliceId, projectId, Date.now());
    const winTravGet = await alice.request('/api/assets/ast_win_trav');
    assert.equal(winTravGet.status, 400);

    // 10. GET /api/projects/:slug/assets never exposes storagePath on any item
    const { res: listRes, data: listData } = await alice.apiJson(`/api/projects/${projectId}/assets`);
    assert.equal(listRes.status, 200);
    assert.ok(listData.count >= 2);
    for (const item of listData.assets) {
      assert.equal('storagePath' in item, false, 'GET asset list must never expose storagePath');
      assert.equal('storage_path' in item, false, 'GET asset list must never expose storage_path');
    }

    // 11. Legacy asset with user_id = NULL still enforces ownership via document_id owner
    const legacyFileName = 'legacy-null-owner.png';
    const legacyDiskPath = path.join(ENV.STORAGE_DIR, 'assets', legacyFileName);
    fs.writeFileSync(legacyDiskPath, Buffer.from(VALID_PNG_BASE64, 'base64'));
    sqlite
      .prepare(
        `INSERT INTO assets (id, user_id, document_id, file_name, mime_type, byte_size, storage_path, created_at)
         VALUES ('ast_legacy_null', NULL, ?, 'legacy.png', 'image/png', 16, ?, ?)`,
      )
      .run(projectId, legacyFileName, Date.now());

    // Bob cannot read or delete Alice's legacy NULL-user_id asset
    assert.equal((await bob.request('/api/assets/ast_legacy_null')).status, 403);
    assert.equal((await bob.apiJson('/api/assets/ast_legacy_null', { method: 'DELETE' })).res.status, 403);
    // Alice (document owner) can read and delete it cleanly
    assert.equal((await alice.request('/api/assets/ast_legacy_null')).status, 200);
    const { res: delLegacyRes, data: delLegacyData } = await alice.apiJson('/api/assets/ast_legacy_null', {
      method: 'DELETE',
    });
    assert.equal(delLegacyRes.status, 200);
    assert.equal(delLegacyData.unlinkedFile, true);
    assert.equal(fs.existsSync(legacyDiskPath), false);

    // 12. Simulated DB insert failure cleans up orphan uploaded file on disk
    const assetsDir = path.join(ENV.STORAGE_DIR, 'assets');
    const filesBeforeInsertFail = new Set(fs.readdirSync(assetsDir));
    sqlite.exec(
      `CREATE TRIGGER trg_fail_asset_insert BEFORE INSERT ON assets
       BEGIN SELECT RAISE(ABORT, 'simulated insert failure'); END;`,
    );
    try {
      assert.throws(
        () =>
          uploadProjectAsset({
            userId: aliceId,
            projectIdentifier: projectId,
            fileName: 'orphan-check.png',
            mimeType: 'image/png',
            dataBase64: VALID_PNG_BASE64,
          }),
        /simulated insert failure/,
      );
    } finally {
      sqlite.exec('DROP TRIGGER IF EXISTS trg_fail_asset_insert;');
    }
    const filesAfterInsertFail = new Set(fs.readdirSync(assetsDir));
    assert.deepEqual(
      [...filesAfterInsertFail].sort(),
      [...filesBeforeInsertFail].sort(),
      'Orphan uploaded file must be removed when DB insert rolls back',
    );

    // 13. Simulated DB delete transaction failure keeps physical disk file intact
    const targetDiskPath = path.join(assetsDir, winStoredPath);
    assert.equal(fs.existsSync(targetDiskPath), true);
    sqlite.exec(
      `CREATE TRIGGER trg_fail_asset_delete BEFORE DELETE ON assets
       BEGIN SELECT RAISE(ABORT, 'simulated delete failure'); END;`,
    );
    try {
      assert.throws(
        () => deleteUserAsset({ userId: aliceId, assetId: winNameData.asset.id }),
        /simulated delete failure/,
      );
    } finally {
      sqlite.exec('DROP TRIGGER IF EXISTS trg_fail_asset_delete;');
    }
    assert.equal(fs.existsSync(targetDiskPath), true, 'Disk file must remain intact when DB delete fails');
    const stillInDb = sqlite.prepare('SELECT id FROM assets WHERE id = ?').get(winNameData.asset.id);
    assert.ok(stillInDb, 'DB asset row must remain intact when delete transaction fails');

    // Clean up tampered traversal row in test DB before final health check
    sqlite.prepare("DELETE FROM assets WHERE id = 'ast_win_trav'").run();
    assert.equal(inspectDatabaseHealth(sqlite).healthy, true);
  });
});
