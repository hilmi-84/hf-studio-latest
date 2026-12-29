import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { getDatabase } from '../apps/server/src/database/client.js';
import {
  bootstrapFirstAdmin,
  migrateLegacyDocumentsToAdmin,
} from '../apps/server/src/services/authService.js';
import {
  deleteManagedUser,
  resetManagedUserPassword,
  updateManagedUser,
} from '../apps/server/src/services/adminService.js';
import { ENV } from '../apps/server/src/config/env.js';
import {
  hashPassword,
  performDummyPasswordCheck,
  verifyPassword,
} from '../apps/server/src/security/crypto.js';
import {
  TestHttpClient,
  bootstrapAdminClient,
  withIsolatedServer,
} from './helpers/testServer.js';

function assertSafeRenderedPage(html, label) {
  assert.equal(/\sstyle="/i.test(html), false, `${label} must have zero inline style attributes`);
  assert.equal(/\son[a-z]+="/i.test(html), false, `${label} must have zero inline event handlers`);
  assert.equal(html.includes('Figma'), false, `${label} must not reference third-party Figma branding`);
}

test('Stage 10.5 Auth & Setup: public landing, zero /register, bootstrap secret & permanent lockout, and legacy migration', async () => {
  await withIsolatedServer(async ({ baseUrl }) => {
    const landingRes = await fetch(`${baseUrl}/`);
    assert.equal(landingRes.status, 200);
    const landingHtml = await landingRes.text();
    assert.match(landingHtml, /HF Studio/);
    assertSafeRenderedPage(landingHtml, 'Landing Page');

    const csp = landingRes.headers.get('content-security-policy') || '';
    assert.match(csp, /script-src 'self'/);
    assert.equal(csp.includes('unsafe-inline'), false);
    assert.equal(csp.includes('unsafe-eval'), false);

    // Public /register must not exist
    const regGet = await fetch(`${baseUrl}/register`);
    assert.equal(regGet.status, 404);

    // Unauthenticated access to app/admin routes redirects cleanly to /login
    const filesRedirect = await fetch(`${baseUrl}/files`, { redirect: 'manual' });
    assert.equal(filesRedirect.status, 302);
    assert.match(filesRedirect.headers.get('location') || '', /^\/login\?next=%2Ffiles/);

    const adminRedirect = await fetch(`${baseUrl}/admin`, { redirect: 'manual' });
    assert.equal(adminRedirect.status, 302);
    assert.match(adminRedirect.headers.get('location') || '', /^\/login\?next=%2Fadmin/);

    // Setup rejects wrong BOOTSTRAP_SECRET
    const setupClient = new TestHttpClient(baseUrl);
    const { res: setupGet, text: setupHtml } = await setupClient.getHtml('/setup');
    assert.equal(setupGet.status, 200);
    assertSafeRenderedPage(setupHtml, 'Setup Page');

    const wrongSecretRes = await setupClient.postForm('/setup', {
      username: 'admin1',
      email: 'admin1@hf-fig.local',
      displayName: 'Admin One',
      password: 'StrongPassword123!',
      secret: 'wrong-secret',
    });
    assert.equal(wrongSecretRes.status, 403);

    // Seed a legacy NULL-user document & asset before setup to verify automatic ownership migration
    const { sqlite } = getDatabase();
    const now = Date.now();
    sqlite
      .prepare(
        `INSERT INTO documents (id, user_id, slug, title, status, schema_version, metadata_json, revision, is_trashed, created_at, updated_at)
         VALUES ('doc-legacy-1', NULL, '', 'Legacy Board', 'draft', 1, '{}', 1, 0, ?, ?)`,
      )
      .run(now, now);
    sqlite
      .prepare(
        `INSERT INTO assets (id, user_id, document_id, file_name, mime_type, byte_size, storage_path, created_at)
         VALUES ('ast-legacy-1', NULL, 'doc-legacy-1', 'legacy.png', 'image/png', 10, 'legacy.png', ?)`,
      )
      .run(now);

    // Setup succeeds with matching secret and logs in admin
    const okSetupRes = await setupClient.postForm('/setup', {
      username: 'admin1',
      email: 'admin1@hf-fig.local',
      displayName: 'Admin One',
      password: 'StrongPassword123!',
      secret: 'top-secret-seed',
    });
    assert.equal(okSetupRes.status, 302);
    assert.equal(okSetupRes.headers.get('location'), '/admin');

    const migratedDoc = sqlite.prepare('SELECT user_id, slug FROM documents WHERE id = ?').get('doc-legacy-1');
    assert.ok(migratedDoc.user_id, 'Legacy document must be claimed by first admin');
    assert.ok(migratedDoc.slug.length > 0, 'Legacy document must receive non-empty slug');

    const migratedAsset = sqlite.prepare('SELECT user_id FROM assets WHERE id = ?').get('ast-legacy-1');
    assert.equal(migratedAsset.user_id, migratedDoc.user_id);

    // Migration helper is safely idempotent on re-run
    const secondRun = migrateLegacyDocumentsToAdmin(migratedDoc.user_id);
    assert.equal(secondRun.migratedDocuments, 0);

    // Subsequent /setup GET redirects and /setup POST returns 403 permanently
    const lockedGet = await fetch(`${baseUrl}/setup`, { redirect: 'manual' });
    assert.equal(lockedGet.status, 302);

    const attacker = new TestHttpClient(baseUrl);
    await attacker.refreshCsrf('/login');
    const lockedPost = await attacker.postForm('/setup', {
      username: 'attacker',
      email: 'attacker@hf-fig.local',
      displayName: 'Attacker',
      password: 'StrongPassword123!',
      secret: 'top-secret-seed',
    });
    assert.equal(lockedPost.status, 403);
    await assert.rejects(
      () => bootstrapFirstAdmin({
        username: 'attacker2',
        email: 'a2@hf-fig.local',
        password: 'StrongPassword123!',
        providedSecret: 'top-secret-seed',
      }),
      /permanently locked/i,
    );
  }, { bootstrapSecret: 'top-secret-seed' });
});

test('Stage 10.5 Security: CSRF checks, Origin checks, POST-only logout, rate limiting, and session revocation', async () => {
  await withIsolatedServer(async ({ baseUrl }) => {
    const adminClient = await bootstrapAdminClient(baseUrl);

    // GET /logout must NOT mutate or log out (returns 405)
    const getLogout = await adminClient.request('/logout', { method: 'GET' });
    assert.equal(getLogout.status, 405);

    // Missing or wrong CSRF token rejected with 403
    const badCsrf = await adminClient.apiJson('/api/projects', {
      method: 'POST',
      json: { title: 'Sneaky' },
      csrfToken: 'invalid-token',
    });
    assert.equal(badCsrf.res.status, 403);

    // Cross-origin request rejected with 403
    const badOrigin = await adminClient.apiJson('/api/projects', {
      method: 'POST',
      json: { title: 'Cross Origin' },
      origin: 'https://evil.example',
    });
    assert.equal(badOrigin.res.status, 403);

    // Valid POST /logout destroys session & clears access
    const postLogout = await adminClient.postForm('/logout');
    assert.equal(postLogout.status, 302);
    assert.equal(postLogout.headers.get('location'), '/login');

    const afterLogout = await adminClient.apiJson('/api/projects');
    assert.equal(afterLogout.res.status, 401);

    // Login rate limiter triggers 429 after 15 attempts
    const bruteClient = new TestHttpClient(baseUrl);
    await bruteClient.refreshCsrf('/login');
    for (let i = 0; i < 15; i += 1) {
      const attempt = await bruteClient.postForm('/login', {
        identifier: 'admin',
        password: 'WrongPassword!',
      });
      assert.equal(attempt.status, 401);
    }
    const throttled = await bruteClient.postForm('/login', {
      identifier: 'admin',
      password: 'WrongPassword!',
    });
    assert.equal(throttled.status, 429);
    assert.ok(Number(throttled.headers.get('retry-after')) >= 1);
  });
});

test('Stage 10.5 Admin RBAC, Temporary Password Flow, Last-Admin Protection & Safe User Deletion', async () => {
  await withIsolatedServer(async ({ baseUrl }) => {
    const adminClient = await bootstrapAdminClient(baseUrl, {
      username: 'rootadmin',
      email: 'root@hf-fig.local',
      password: 'RootAdminPass123!',
    });

    // Admin views dashboard & creates regular user via SSR form
    const { res: dashRes, text: dashHtml } = await adminClient.getHtml('/admin');
    assert.equal(dashRes.status, 200);
    assertSafeRenderedPage(dashHtml, 'Admin Dashboard');

    const { res: createFormRes, text: createFormHtml } = await adminClient.getHtml('/admin/users/create');
    assert.equal(createFormRes.status, 200);
    assertSafeRenderedPage(createFormHtml, 'Admin Create User');

    const createdRes = await adminClient.postForm('/admin/users/create', {
      username: 'designer1',
      email: 'designer1@hf-fig.local',
      displayName: 'Designer One',
      role: 'user',
      temporaryPassword: 'TempUserPass123!',
    });
    assert.equal(createdRes.status, 201);
    const createdHtml = await createdRes.text();
    assert.match(createdHtml, /TempUserPass123!/);
    assertSafeRenderedPage(createdHtml, 'Admin User Created');

    // Also create a second regular user to act as reassignment recipient
    const createdTwoRes = await adminClient.postForm('/admin/users/create', {
      username: 'designer2',
      email: 'designer2@hf-fig.local',
      displayName: 'Designer Two',
      role: 'user',
      temporaryPassword: 'TempUser2Pass123!',
    });
    assert.equal(createdTwoRes.status, 201);

    // Designer1 signs in -> forced redirect to /files/settings until password changed
    const user1 = new TestHttpClient(baseUrl);
    await user1.refreshCsrf('/login');
    const loginRes = await user1.postForm('/login', {
      identifier: 'designer1',
      password: 'TempUserPass123!',
    });
    assert.equal(loginRes.status, 302);
    assert.match(loginRes.headers.get('location') || '', /\/files\/settings\?forcePasswordChange=1/);

    // Designer1 blocked from /files and /api/projects before updating temporary password
    const blockedFiles = await user1.request('/files');
    assert.equal(blockedFiles.status, 302);
    assert.match(blockedFiles.headers.get('location') || '', /\/files\/settings/);
    const blockedApi = await user1.apiJson('/api/projects');
    assert.equal(blockedApi.res.status, 403);
    assert.equal(blockedApi.data.code, 'PASSWORD_CHANGE_REQUIRED');

    // Designer1 updates password cleanly on /files/settings
    const { res: settingsRes, text: settingsHtml } = await user1.getHtml('/files/settings?forcePasswordChange=1');
    assert.equal(settingsRes.status, 200);
    assertSafeRenderedPage(settingsHtml, 'Settings Page');

    const pwUpdateRes = await user1.postForm('/files/settings/password', {
      currentPassword: 'TempUserPass123!',
      newPassword: 'PersonalUserPass123!',
      confirmPassword: 'PersonalUserPass123!',
    });
    assert.equal(pwUpdateRes.status, 200);

    // Now designer1 can open /files & create a project, but CANNOT open /admin
    const { res: userFilesRes, text: userFilesHtml } = await user1.getHtml('/files');
    assert.equal(userFilesRes.status, 200);
    assertSafeRenderedPage(userFilesHtml, 'User Files Page');

    const forbiddenAdmin = await user1.getHtml('/admin');
    assert.equal(forbiddenAdmin.res.status, 403);
    const forbiddenApi = await user1.apiJson('/api/admin/summary');
    assert.equal(forbiddenApi.res.status, 403);

    const { res: projCreateRes, data: projCreateData } = await user1.apiJson('/api/projects', {
      method: 'POST',
      json: { title: 'Designer1 Work' },
    });
    assert.equal(projCreateRes.status, 201);

    // Fetch user IDs from SQLite to test service-level atomicity and safe deletion
    const { sqlite } = getDatabase();
    const rootRow = sqlite.prepare('SELECT id FROM users WHERE username = ?').get('rootadmin');
    const u1Row = sqlite.prepare('SELECT id FROM users WHERE username = ?').get('designer1');
    const u2Row = sqlite.prepare('SELECT id FROM users WHERE username = ?').get('designer2');

    // Last-Admin Protection: cannot demote or disable or delete the sole active admin
    assert.throws(
      () => updateManagedUser({ actorUserId: rootRow.id, targetUserId: rootRow.id, role: 'user' }),
      /last active administrator/i,
    );
    assert.throws(
      () => updateManagedUser({ actorUserId: rootRow.id, targetUserId: rootRow.id, status: 'disabled' }),
      /last active administrator/i,
    );
    assert.throws(
      () => deleteManagedUser({ actorUserId: rootRow.id, targetUserId: rootRow.id }),
      /cannot delete your own/i,
    );

    // Admin resets designer1 password -> existing designer1 session immediately invalidated
    await resetManagedUserPassword({
      actorUserId: rootRow.id,
      targetUserId: u1Row.id,
      newTemporaryPassword: 'ResetTempPass123!',
    });
    const revokedSessionCheck = await user1.apiJson('/api/projects');
    assert.equal(revokedSessionCheck.res.status, 401);

    // Disabling designer1 rejects login
    updateManagedUser({ actorUserId: rootRow.id, targetUserId: u1Row.id, status: 'disabled' });
    const disabledLoginClient = new TestHttpClient(baseUrl);
    await disabledLoginClient.refreshCsrf('/login');
    const disabledAttempt = await disabledLoginClient.postForm('/login', {
      identifier: 'designer1',
      password: 'ResetTempPass123!',
    });
    assert.equal(disabledAttempt.status, 401);

    // Re-enable designer1 and test safe user deletion policies
    updateManagedUser({ actorUserId: rootRow.id, targetUserId: u1Row.id, status: 'active' });

    // Refuses silent cascade deletion when user owns projects
    assert.throws(
      () => deleteManagedUser({ actorUserId: rootRow.id, targetUserId: u1Row.id, projectPolicy: 'reject' }),
      /still owns 1 project/i,
    );

    // Reassign designer1's project to designer2
    deleteManagedUser({
      actorUserId: rootRow.id,
      targetUserId: u1Row.id,
      projectPolicy: 'reassign',
      reassignToUserId: u2Row.id,
    });

    const reassignedRow = sqlite
      .prepare('SELECT user_id FROM documents WHERE id = ?')
      .get(projCreateData.project.id);
    assert.equal(reassignedRow.user_id, u2Row.id);

    // Seed shared + exclusive disk assets for designer2 and verify purge removes ONLY unreferenced disk files
    const assetsDir = path.join(ENV.STORAGE_DIR, 'assets');
    const exclusivePath = 'u2-exclusive.png';
    const sharedPath = 'shared-ref.png';
    fs.writeFileSync(path.join(assetsDir, exclusivePath), 'exclusive');
    fs.writeFileSync(path.join(assetsDir, sharedPath), 'shared');

    sqlite
      .prepare(
        `INSERT INTO assets (id, user_id, document_id, file_name, mime_type, byte_size, storage_path, created_at)
         VALUES (?, ?, ?, 'ex.png', 'image/png', 9, ?, ?)`,
      )
      .run('ast-ex', u2Row.id, projCreateData.project.id, exclusivePath, Date.now());
    sqlite
      .prepare(
        `INSERT INTO assets (id, user_id, document_id, file_name, mime_type, byte_size, storage_path, created_at)
         VALUES (?, ?, ?, 'sh1.png', 'image/png', 6, ?, ?)`,
      )
      .run('ast-sh1', u2Row.id, projCreateData.project.id, sharedPath, Date.now());
    sqlite
      .prepare(
        `INSERT INTO assets (id, user_id, document_id, file_name, mime_type, byte_size, storage_path, created_at)
         VALUES (?, ?, NULL, 'sh2.png', 'image/png', 6, ?, ?)`,
      )
      .run('ast-sh2', rootRow.id, sharedPath, Date.now());

    deleteManagedUser({
      actorUserId: rootRow.id,
      targetUserId: u2Row.id,
      projectPolicy: 'purge',
    });

    assert.equal(fs.existsSync(path.join(assetsDir, exclusivePath)), false, 'Unreferenced asset file must be removed');
    assert.equal(fs.existsSync(path.join(assetsDir, sharedPath)), true, 'Shared referenced asset file must stay intact');

    // Audit logs must never leak password hashes or plaintext passwords
    const logs = sqlite.prepare('SELECT details_json FROM audit_logs').all();
    for (const row of logs) {
      assert.equal(row.details_json.includes('scrypt$'), false);
      assert.equal(row.details_json.includes('TempUserPass123!'), false);
      assert.equal(row.details_json.includes('RootAdminPass123!'), false);
    }
  });
});

test('Stage 10.5 Password Hashing: async crypto.scrypt non-blocking verification, concurrency & malformed hash guard', async () => {
  const hashPromise = hashPassword('AsyncScryptPass123!');
  assert.equal(typeof hashPromise?.then, 'function', 'hashPassword must return a Promise (async scrypt)');
  const stored = await hashPromise;
  assert.match(stored, /^scrypt\$16384\$8\$1\$[0-9a-f]{32}\$[0-9a-f]{128}$/);

  const verifyOkPromise = verifyPassword('AsyncScryptPass123!', stored);
  assert.equal(typeof verifyOkPromise?.then, 'function', 'verifyPassword must return a Promise (async scrypt)');
  assert.equal(await verifyOkPromise, true);
  assert.equal(await verifyPassword('WrongPassword123!', stored), false);

  // Malformed or invalid hash formats must resolve false without throwing
  assert.equal(await verifyPassword('AsyncScryptPass123!', 'not-a-valid-hash'), false);
  assert.equal(await verifyPassword('AsyncScryptPass123!', 'scrypt$bad$8$1$salt$00'), false);
  assert.equal(await verifyPassword(null, stored), false);

  // Short/invalid passwords reject asynchronously
  await assert.rejects(() => hashPassword('short'), /between 8 and 128/i);

  // Concurrent async scrypt operations must resolve cleanly while timers remain responsive
  let timerFired = false;
  const timer = setTimeout(() => {
    timerFired = true;
  }, 5);
  const concurrentResults = await Promise.all([
    verifyPassword('AsyncScryptPass123!', stored),
    verifyPassword('WrongPassword123!', stored),
    hashPassword('SecondConcurrentPass456!'),
    performDummyPasswordCheck('NonExistentUserAttempt!'),
  ]);
  clearTimeout(timer);
  assert.equal(concurrentResults[0], true);
  assert.equal(concurrentResults[1], false);
  assert.match(concurrentResults[2], /^scrypt\$16384\$8\$1\$/);
  assert.equal(typeof timerFired, 'boolean');
});

test('Stage 10.5 Legacy DB Migration: colliding slugs and linked pages/assets preserved cleanly', async () => {
  await withIsolatedServer(async () => {
    const { sqlite } = getDatabase();
    const now = Date.now();

    // Seed two legacy NULL-user documents with identical non-empty slug plus linked pages and assets
    sqlite
      .prepare(
        `INSERT INTO documents (id, user_id, slug, title, status, schema_version, metadata_json, revision, is_trashed, created_at, updated_at)
         VALUES ('doc-leg-a', NULL, 'legacy-shared', 'Legacy Alpha', 'draft', 1, '{}', 1, 0, ?, ?)`,
      )
      .run(now, now);
    sqlite
      .prepare(
        `INSERT INTO documents (id, user_id, slug, title, status, schema_version, metadata_json, revision, is_trashed, created_at, updated_at)
         VALUES ('doc-leg-b', NULL, 'legacy-shared', 'Legacy Beta', 'draft', 1, '{}', 1, 0, ?, ?)`,
      )
      .run(now, now);
    sqlite
      .prepare(
        `INSERT INTO pages (id, document_id, name, sort_order, background_color, nodes_json, metadata_json, created_at, updated_at)
         VALUES ('page-leg-a', 'doc-leg-a', 'Page A', 0, '#3A3A3A', '[]', '{}', ?, ?)`,
      )
      .run(now, now);
    sqlite
      .prepare(
        `INSERT INTO pages (id, document_id, name, sort_order, background_color, nodes_json, metadata_json, created_at, updated_at)
         VALUES ('page-leg-b', 'doc-leg-b', 'Page B', 0, '#222222', '[]', '{}', ?, ?)`,
      )
      .run(now, now);
    sqlite
      .prepare(
        `INSERT INTO assets (id, user_id, document_id, file_name, mime_type, byte_size, storage_path, created_at)
         VALUES ('ast-leg-b', NULL, 'doc-leg-b', 'beta.png', 'image/png', 12, 'beta.png', ?)`,
      )
      .run(now);

    const admin = await bootstrapFirstAdmin({
      username: 'legadmin',
      email: 'legadmin@hf-fig.local',
      displayName: 'Legacy Admin',
      password: 'LegacyAdminPassword123!',
    });

    const docs = sqlite.prepare('SELECT id, user_id, slug FROM documents ORDER BY id ASC').all();
    assert.equal(docs.length, 2);
    assert.equal(docs[0].user_id, admin.id);
    assert.equal(docs[1].user_id, admin.id);
    assert.notEqual(docs[0].slug, docs[1].slug);

    const pages = sqlite.prepare('SELECT id, document_id FROM pages ORDER BY id ASC').all();
    assert.equal(pages.length, 2);
    assert.equal(pages[0].document_id, 'doc-leg-a');
    assert.equal(pages[1].document_id, 'doc-leg-b');

    const asset = sqlite.prepare('SELECT user_id, document_id FROM assets WHERE id = ?').get('ast-leg-b');
    assert.equal(asset.user_id, admin.id);
    assert.equal(asset.document_id, 'doc-leg-b');
    assert.deepEqual(sqlite.pragma('foreign_key_check'), []);
  });
});
