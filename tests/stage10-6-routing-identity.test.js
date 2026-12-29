import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { getDatabase } from '../apps/server/src/database/client.js';
import {
  sanitizeNextUrl,
  sanitizeWorkspaceReturnUrl,
} from '../apps/server/src/middleware/auth.js';
import { updateManagedUser } from '../apps/server/src/services/adminService.js';
import { createEventBus } from '../apps/web/public/js/core/eventBus.js';
import {
  TestHttpClient,
  bootstrapAdminClient,
  withIsolatedServer,
} from './helpers/testServer.js';

async function provisionUserAndLogin(adminClient, baseUrl, { username, email, displayName, password }) {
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
  await client.getHtml('/files/recent');
  return client;
}

test('Stage 10.6 Redirect Sanitization: allows safe internal paths and blocks open redirects & dangerous URLs', () => {
  // Valid internal paths
  assert.equal(sanitizeNextUrl('/files'), '/files');
  assert.equal(sanitizeNextUrl('/files/recent'), '/files/recent');
  assert.equal(sanitizeNextUrl('/files/trash?layout=list'), '/files/trash?layout=list');
  assert.equal(sanitizeNextUrl('/files/folder/brand-kit-12ab'), '/files/folder/brand-kit-12ab');
  assert.equal(sanitizeNextUrl('/files/project/doc_1234-abcd?from=%2Ffiles%2Frecent'), '/files/project/doc_1234-abcd?from=%2Ffiles%2Frecent');
  assert.equal(sanitizeNextUrl('/admin/users'), '/admin/users');

  // Fragment stripped cleanly (prevents /#capabilities-like bounce)
  assert.equal(sanitizeNextUrl('/files/recent#capabilities'), '/files/recent');

  // Invalid / external / protocol-relative / control-char / disallowed auth routes rejected
  const badUrls = [
    '',
    '   ',
    null,
    undefined,
    '/',
    '/#capabilities',
    '/?foo=bar',
    'https://evil.example/files',
    'http://evil.example',
    '//evil.example/files',
    '/\\evil.example',
    '/%2f/evil.example',
    '/%2Fevil.example',
    '/%5cevil.example',
    'javascript:alert(1)',
    'data:text/html,hi',
    '/files\r\nSet-Cookie: evil=1',
    '/files\nLocation: https://evil.example',
    '/login',
    '/login?next=/files',
    '/logout',
    '/setup',
    '/api/projects',
  ];

  for (const bad of badUrls) {
    assert.equal(sanitizeNextUrl(bad, '/files/recent'), '/files/recent', `Expected rejection for ${String(bad)}`);
  }

  // Workspace return URL strict whitelist
  assert.equal(sanitizeWorkspaceReturnUrl('/files'), '/files');
  assert.equal(sanitizeWorkspaceReturnUrl('/files/recent'), '/files/recent');
  assert.equal(sanitizeWorkspaceReturnUrl('/files/recent?layout=list'), '/files/recent?layout=list');
  assert.equal(sanitizeWorkspaceReturnUrl('/files/f/fld_71233590'), '/files/f/fld_71233590');
  assert.equal(sanitizeWorkspaceReturnUrl('/files/folder/test-71233590'), '/files/folder/test-71233590');
  assert.equal(sanitizeWorkspaceReturnUrl('/files/trash'), '/files/trash');
  assert.equal(sanitizeWorkspaceReturnUrl('/', '/files'), '/files');
  assert.equal(sanitizeWorkspaceReturnUrl('/admin', '/files'), '/files');
  assert.equal(sanitizeWorkspaceReturnUrl('https://evil.example', '/files'), '/files');
  assert.equal(sanitizeWorkspaceReturnUrl('/files/project/doc_abc', '/files'), '/files');
});

test('Stage 10.6 Auth Routing & Refresh Consistency: /, /login, return URLs, refresh across all pages & expired/disabled sessions', async () => {
  await withIsolatedServer(async ({ baseUrl }) => {
    // 1. Unauthenticated visitor on / sees public landing page (no-store)
    const anonHome = await fetch(`${baseUrl}/`, { redirect: 'manual' });
    assert.equal(anonHome.status, 200);
    assert.match(anonHome.headers.get('cache-control') || '', /no-store/i);
    const anonHomeHtml = await anonHome.text();
    assert.match(anonHomeHtml, /A creative workspace built for vector and interface design/);

    // 2. Unauthenticated access to protected pages redirects to /login with safe return URL
    for (const protectedPath of ['/files', '/files/recent', '/files/trash', '/admin']) {
      const res = await fetch(`${baseUrl}${protectedPath}`, { redirect: 'manual' });
      assert.equal(res.status, 302);
      assert.equal(res.headers.get('location'), `/login?next=${encodeURIComponent(protectedPath)}#`);
    }

    // Bootstrap admin
    const admin = await bootstrapAdminClient(baseUrl);

    // 3. Authenticated admin opening / redirects straight to /files/recent# (never landing page, blocks fragment inheritance)
    const authHome = await admin.request('/', { redirect: 'manual' });
    assert.equal(authHome.status, 302);
    assert.equal(authHome.headers.get('location'), '/files/recent#');
    assert.match(authHome.headers.get('cache-control') || '', /no-store/i);

    // 4. Fresh login with no next param -> /files/recent#
    const freshLogin = new TestHttpClient(baseUrl);
    await freshLogin.refreshCsrf('/login');
    const loginNoNext = await freshLogin.postForm('/login', {
      identifier: 'admin',
      password: 'AdminPass123!',
    });
    assert.equal(loginNoNext.status, 302);
    assert.equal(loginNoNext.headers.get('location'), '/files/recent#');

    // 5. Login with valid internal return URL honors it (with explicit empty fragment)
    const validNextClient = new TestHttpClient(baseUrl);
    await validNextClient.refreshCsrf('/login?next=%2Ffiles%2Ftrash');
    const loginValidNext = await validNextClient.postForm('/login', {
      identifier: 'admin',
      password: 'AdminPass123!',
      next: '/files/trash',
    });
    assert.equal(loginValidNext.status, 302);
    assert.equal(loginValidNext.headers.get('location'), '/files/trash#');

    // 6. Login with malicious/external/protocol-relative return URL falls back to /files/recent#
    const evilNextClient = new TestHttpClient(baseUrl);
    await evilNextClient.refreshCsrf('/login?next=https%3A%2F%2Fevil.example');
    const loginEvilNext = await evilNextClient.postForm('/login', {
      identifier: 'admin',
      password: 'AdminPass123!',
      next: '//evil.example/phish',
    });
    assert.equal(loginEvilNext.status, 302);
    assert.equal(loginEvilNext.headers.get('location'), '/files/recent#');

    // Create a folder and a project to test refresh consistency across every route
    const { data: folderRes } = await admin.apiJson('/api/folders', {
      method: 'POST',
      json: { name: 'UI Systems' },
    });
    const folder = folderRes.folder;

    const { data: projRes } = await admin.apiJson('/api/projects', {
      method: 'POST',
      json: { title: 'Untitled', folderId: folder.id, template: 'blank' },
    });
    const project = projRes.project;

    // 7. Refreshing each route renders that exact page with HTTP 200 and no landing-page Home link
    const pagesToRefresh = [
      { url: '/files', pattern: /All Projects/ },
      { url: '/files/recent', pattern: /Recent/ },
      { url: '/files/trash', pattern: /Trash/ },
      { url: folder.url, pattern: /UI Systems/ },
      { url: project.editorUrl, pattern: /hf-frame-project-meta/ },
      { url: '/admin', pattern: /Admin Console/ },
      { url: '/admin/users', pattern: /Users/ },
    ];

    for (const check of pagesToRefresh) {
      for (let attempt = 0; attempt < 2; attempt += 1) {
        const { res, text } = await admin.getHtml(check.url);
        assert.equal(res.status, 200, `${check.url} refresh #${attempt + 1} must return 200`);
        assert.match(res.headers.get('cache-control') || '', /no-store/i);
        assert.match(text, check.pattern, `${check.url} refresh #${attempt + 1} must keep active page`);
        assert.equal(text.includes('href="/#capabilities"'), false);
        assert.equal(text.includes('href="#capabilities"'), false);
        if (check.url.startsWith('/files') && !check.url.startsWith('/files/frame/') && !check.url.startsWith('/files/project/')) {
          assert.equal(text.includes('>Home</a>'), false, 'Workspace sidebar must not link back to landing page');
        }
      }
    }

    // Opening project from Recent and Folder preserves exact backToFilesUrl
    const projectUrlId = project.urlId || project.id.replace(/^doc_/, '');
    const { text: recentHtml } = await admin.getHtml('/files/recent');
    assert.ok(
      recentHtml.includes(`/files/frame/${projectUrlId}?from=${encodeURIComponent('/files/recent')}`),
      'Recent list must preserve ?from=/files/recent on project links',
    );
    const { text: editorFromRecent } = await admin.getHtml(
      `/files/frame/${projectUrlId}?from=${encodeURIComponent('/files/recent')}`,
    );
    assert.equal(editorFromRecent.includes('class="topbar-back-link"'), false);
    assert.ok(editorFromRecent.includes('"backToFilesUrl":"/files/recent"'));

    const folderFrom = folder.url;
    const { text: folderHtml } = await admin.getHtml(folderFrom);
    assert.ok(
      folderHtml.includes(`/files/frame/${projectUrlId}?from=${encodeURIComponent(folderFrom)}`),
      'Folder view must preserve ?from=/files/folder/:uuid on project links',
    );
    const { text: editorFromFolder } = await admin.getHtml(
      `/files/frame/${projectUrlId}?from=${encodeURIComponent(folderFrom)}`,
    );
    assert.equal(editorFromFolder.includes('class="topbar-back-link"'), false);
    assert.ok(editorFromFolder.includes(`"backToFilesUrl":"${folderFrom}"`));

    // Malicious ?from= is neutralized to safe default folder/files path
    const { text: editorBadFrom } = await admin.getHtml(
      `/files/frame/${projectUrlId}?from=${encodeURIComponent('https://evil.example')}`,
    );
    assert.equal(editorBadFrom.includes('class="topbar-back-link"'), false);
    assert.ok(editorBadFrom.includes(`"backToFilesUrl":"${folderFrom}"`));

    // 8. Expired session cannot access protected pages or APIs
    const { sqlite } = getDatabase();
    const expiredClient = new TestHttpClient(baseUrl);
    await expiredClient.refreshCsrf('/login');
    await expiredClient.postForm('/login', {
      identifier: 'admin',
      password: 'AdminPass123!',
    });
    const adminRow = sqlite.prepare('SELECT id FROM users WHERE username = ?').get('admin');
    const latestSession = sqlite
      .prepare('SELECT id FROM user_sessions WHERE user_id = ? ORDER BY created_at DESC LIMIT 1')
      .get(adminRow.id);
    sqlite.prepare('UPDATE user_sessions SET expires_at = ? WHERE id = ?').run(Date.now() - 10_000, latestSession.id);

    const expiredWeb = await expiredClient.request('/files/recent', { redirect: 'manual' });
    assert.equal(expiredWeb.status, 302);
    assert.match(expiredWeb.headers.get('location') || '', /^\/login\?next=%2Ffiles%2Frecent/);
    const expiredApi = await expiredClient.apiJson('/api/projects');
    assert.equal(expiredApi.res.status, 401);

    // 9. Disabled user cannot access protected pages with an existing session
    const userClient = await provisionUserAndLogin(admin, baseUrl, {
      username: 'tempuser',
      email: 'tempuser@hf-fig.local',
      displayName: 'Temp User',
      password: 'TempPassword123!',
    });
    const tempRow = sqlite.prepare('SELECT id FROM users WHERE username = ?').get('tempuser');
    updateManagedUser({ actorUserId: adminRow.id, targetUserId: tempRow.id, status: 'disabled' });
    const disabledWeb = await userClient.request('/files', { redirect: 'manual' });
    assert.equal(disabledWeb.status, 302);
    assert.match(disabledWeb.headers.get('location') || '', /^\/login\?next=%2Ffiles/);
  });
});

test('Stage 10.6 Permanent Project Identity: rename keeps URL stable, legacy slug opens via canonical redirect, isolation & autosave intact', async () => {
  await withIsolatedServer(async ({ baseUrl }) => {
    const admin = await bootstrapAdminClient(baseUrl);
    const alice = await provisionUserAndLogin(admin, baseUrl, {
      username: 'alice',
      email: 'alice@hf-fig.local',
      displayName: 'Alice',
      password: 'AlicePassword123!',
    });
    const bob = await provisionUserAndLogin(admin, baseUrl, {
      username: 'bob',
      email: 'bob@hf-fig.local',
      displayName: 'Bob',
      password: 'BobPassword123!',
    });

    // New project gets permanent doc_<uuid> URL independent of initial title "Untitled"
    const { res: createRes, data: created } = await alice.apiJson('/api/projects', {
      method: 'POST',
      json: { title: 'Untitled', template: 'blank' },
    });
    assert.equal(createRes.status, 201);
    const proj = created.project;
    assert.match(proj.id, /^doc_[0-9a-f-]+$/);
    const projUrlId = proj.id.replace(/^doc_/, '');
    assert.equal(proj.slug, proj.id);
    assert.equal(created.editorUrl, `/files/frame/${projUrlId}`);
    assert.equal(proj.editorUrl.includes('untitled'), false);

    // Rename project via form action -> title updates, permanent ID/slug/URL do NOT change
    await alice.getHtml('/files');
    const renameFormRes = await alice.postForm(`/files/project/${proj.id}/rename`, {
      title: 'HF Brand System',
      returnTo: '/files/recent',
    });
    assert.equal(renameFormRes.status, 302);
    assert.equal(renameFormRes.headers.get('location'), '/files/recent');

    const { res: afterRenameRes, data: afterRename } = await alice.apiJson(`/api/projects/${proj.id}`);
    assert.equal(afterRenameRes.status, 200);
    assert.equal(afterRename.project.title, 'HF Brand System');
    assert.equal(afterRename.project.id, proj.id);
    assert.equal(afterRename.project.slug, proj.id);
    assert.equal(afterRename.project.editorUrl, `/files/frame/${projUrlId}`);
    // Stage 12.1: rename is a metadata mutation and does NOT increment content revision.
    assert.equal(afterRename.project.revision, 1);

    // Autosave keeps working seamlessly after rename using permanent ID URL
    const { res: saveRes, data: saved } = await alice.apiJson(`/api/projects/${proj.id}/document`, {
      method: 'PUT',
      json: {
        expectedRevision: afterRename.project.revision,
        snapshot: afterRename.document,
      },
    });
    assert.equal(saveRes.status, 200);
    assert.equal(saved.id, proj.id);
    assert.equal(saved.revision, 2);
    assert.equal(saved.editorUrl, `/files/frame/${projUrlId}`);

    // Seed a legacy project with old title-based slug (e.g. untitled-49bbdd22) owned by Alice
    const { sqlite } = getDatabase();
    const aliceRow = sqlite.prepare('SELECT id FROM users WHERE username = ?').get('alice');
    const now = Date.now();
    const legacyUuid = '00000000-0000-4000-8000-000000000001';
    const legacyId = `doc_${legacyUuid}`;
    const legacySlug = 'untitled-49bbdd22';
    sqlite
      .prepare(
        `INSERT INTO documents (id, user_id, slug, title, status, schema_version, active_page_id, metadata_json, revision, is_trashed, created_at, updated_at)
         VALUES (?, ?, ?, 'HF Project', 'draft', 1, 'page_legacy_1', '{}', 4, 0, ?, ?)`,
      )
      .run(legacyId, aliceRow.id, legacySlug, now, now);
    sqlite
      .prepare(
        `INSERT INTO pages (id, document_id, name, sort_order, background_color, nodes_json, metadata_json, created_at, updated_at)
         VALUES ('page_legacy_1', ?, 'Page 1', 0, '#3A3A3A', '[]', '{}', ?, ?)`,
      )
      .run(legacyId, now, now);

    const beforeDocCount = sqlite.prepare('SELECT COUNT(*) AS c FROM documents').get().c;

    // Opening legacy slug URL canonicalizes via 302 to permanent /files/frame/<uuid> (preserving ?from= and clearing fragments)
    const legacyWeb = await alice.request(`/files/project/${legacySlug}?from=%2Ffiles%2Frecent`, { redirect: 'manual' });
    assert.equal(legacyWeb.status, 302);
    assert.equal(
      legacyWeb.headers.get('location'),
      `/files/frame/${legacyUuid}?from=${encodeURIComponent('/files/recent')}#`,
    );

    // Canonical URL renders cleanly with saved data and zero duplicate rows created
    const { res: canonRes, text: canonHtml } = await alice.getHtml(`/files/frame/${legacyUuid}?from=%2Ffiles%2Frecent`);
    assert.equal(canonRes.status, 200);
    assert.match(canonHtml, /HF Project/);
    assert.match(canonHtml, />Saved<\/span>/);
    assert.equal(/Saved · r4/.test(canonHtml), false);
    assert.equal(sqlite.prepare('SELECT COUNT(*) AS c FROM documents').get().c, beforeDocCount);

    // API lookup still accepts legacy slug for backward compatibility
    const { res: legacyApiRes, data: legacyApi } = await alice.apiJson(`/api/projects/${legacySlug}`);
    assert.equal(legacyApiRes.status, 200);
    assert.equal(legacyApi.project.id, legacyId);
    assert.equal(legacyApi.project.editorUrl, `/files/frame/${legacyUuid}`);

    // Cross-user ownership isolation enforced on BOTH permanent ID and legacy slug
    assert.equal((await bob.request(`/files/project/${proj.id}`)).status, 404);
    assert.equal((await bob.request(`/files/project/${legacyId}`)).status, 404);
    assert.equal((await bob.request(`/files/project/${legacySlug}`)).status, 404);
    assert.equal((await bob.apiJson(`/api/projects/${proj.id}`)).res.status, 404);
    assert.equal((await bob.apiJson(`/api/projects/${legacySlug}`)).res.status, 404);
    assert.equal(
      (await bob.apiJson(`/api/projects/${proj.id}`, { method: 'PATCH', json: { title: 'Nope' } })).res.status,
      404,
    );
  });
});

test('Stage 10.6 Editor Exit Navigation: awaits flushIfNeeded() and returns to preserved workspace origin', async () => {
  const rawToolbar = await readFile(path.resolve('apps/web/public/js/components/toolbar.js'), 'utf8');
  const sharedUrl = pathToFileURL(path.resolve('packages/shared/src/index.js')).href;
  const dropdownUrl = pathToFileURL(path.resolve('apps/web/public/js/components/dropdown.js')).href;
  const bottomToolbarUrl = pathToFileURL(path.resolve('apps/web/public/js/components/bottomToolbar.js')).href;
  const shareUrlsUrl = pathToFileURL(path.resolve('apps/web/public/js/core/shareUrls.js')).href;
  const rewritten = rawToolbar
    .replace("'/packages/shared/src/index.js'", JSON.stringify(sharedUrl))
    .replace("'./dropdown.js'", JSON.stringify(dropdownUrl))
    .replace("'./bottomToolbar.js'", JSON.stringify(bottomToolbarUrl))
    .replace("'../core/shareUrls.js'", JSON.stringify(shareUrlsUrl));
  const dataUrl = `data:text/javascript;base64,${Buffer.from(rewritten).toString('base64')}`;
  const { initToolbar } = await import(dataUrl);

  const prevDoc = globalThis.document;
  const prevWin = globalThis.window;

  const menuListeners = {};
  const triggerEl = {
    setAttribute: () => {},
    addEventListener: () => {},
    removeEventListener: () => {},
    focus: () => {},
    getBoundingClientRect: () => ({ left: 0, top: 0, right: 100, bottom: 32, width: 100, height: 32 }),
  };
  const backMenuItem = {
    dataset: { menuAction: 'back-to-files' },
    textContent: 'Back to workspace files',
    getAttribute: () => null,
    disabled: false,
  };
  const menuEl = {
    hidden: true,
    dataset: {},
    style: {},
    classList: { contains: () => false, add: () => {}, remove: () => {} },
    querySelectorAll: () => [backMenuItem],
    addEventListener: (type, fn) => {
      menuListeners[type] = fn;
    },
    removeEventListener: () => {},
    getBoundingClientRect: () => ({ width: 200, height: 120 }),
  };
  const dropdownEl = {
    dataset: { dropdownId: 'main-menu' },
    contains: () => false,
    querySelector: (sel) => {
      if (sel === '[data-menu-trigger]') return triggerEl;
      if (sel === '[data-dropdown-menu]') return menuEl;
      return null;
    },
  };
  const projectMetaEl = {
    textContent: JSON.stringify({
      id: 'doc_123',
      slug: 'doc-123',
      revision: 1,
      title: 'Initial',
      backToFilesUrl: '/files/f/fld_design_kit_abc',
    }),
  };

  globalThis.document = {
    getElementById: (id) => (id === 'hf-frame-project-meta' ? projectMetaEl : null),
    querySelector: () => null,
    querySelectorAll: (sel) => (sel === '[data-component="dropdown"]' ? [dropdownEl] : []),
    addEventListener: () => {},
    removeEventListener: () => {},
  };
  globalThis.window = {
    innerWidth: 1280,
    innerHeight: 720,
    location: { href: '/files/project/doc_123' },
    addEventListener: () => {},
    removeEventListener: () => {},
  };

  try {
    const events = [];
    const bus = createEventBus();
    const state = {
      activeTool: 'move',
      historyManager: { getHistoryState: () => ({ canUndo: false, canRedo: false }) },
      autosave: {
        flushIfNeeded: async (opts) => {
          events.push({ action: 'flush', opts });
          await new Promise((resolve) => setTimeout(resolve, 10));
          events.push({ action: 'flush-done' });
          return true;
        },
      },
    };

    initToolbar({ state, bus });
    assert.equal(typeof menuListeners.click, 'function');

    menuEl.hidden = false;
    menuListeners.click({
      preventDefault: () => {},
      target: {
        closest: (sel) => (sel.includes('menuitem') || sel.includes('data-menu-action') ? backMenuItem : null),
      },
    });
    assert.equal(globalThis.window.location.href, '/files/project/doc_123', 'Must wait for flush before navigating');

    await new Promise((resolve) => setTimeout(resolve, 35));
    assert.deepEqual(events, [
      { action: 'flush', opts: { keepalive: true } },
      { action: 'flush-done' },
    ]);
    assert.equal(globalThis.window.location.href, '/files/f/fld_design_kit_abc');
  } finally {
    globalThis.document = prevDoc;
    globalThis.window = prevWin;
  }
});
