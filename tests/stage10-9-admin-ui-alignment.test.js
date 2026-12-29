import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import {
  TestHttpClient,
  bootstrapAdminClient,
  withIsolatedServer,
} from './helpers/testServer.js';

async function provisionStandardUser(adminClient, baseUrl, { username, email, displayName, password }) {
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
  return client;
}

function extractSidebar(html) {
  const start = html.indexOf('<aside class="ws-sidebar"');
  const end = html.indexOf('</aside>', start);
  assert.ok(start >= 0 && end > start, 'Expected unified .ws-sidebar element');
  return html.slice(start, end);
}

test('Stage 10.9 Admin Console renders unified workspace shell, left sidebar, Account Dropdown, and exact active states across all routes', async () => {
  await withIsolatedServer(async ({ baseUrl }) => {
    const admin = await bootstrapAdminClient(baseUrl);
    await provisionStandardUser(admin, baseUrl, {
      username: 'member109',
      email: 'member109@example.com',
      displayName: 'Member 109',
      password: 'Password109!',
    });

    const { text: usersPageHtml } = await admin.getHtml('/admin/users');
    const detailMatch = [...usersPageHtml.matchAll(/<tr[^>]*>[\s\S]*?<\/tr>/g)]
      .find((m) => m[0].includes('member109'))?.[0]
      ?.match(/href="(\/admin\/users\/[^"]+)"/);
    assert.ok(detailMatch, 'Expected member109 detail link in /admin/users');
    const memberDetailPath = detailMatch[1];

    const routeChecks = [
      { path: '/admin', activeHref: '/admin', activeLabel: 'Dashboard' },
      { path: '/admin/users', activeHref: '/admin/users', activeLabel: 'Users' },
      { path: '/admin/users/create', activeHref: '/admin/users/create', activeLabel: 'Create User' },
      { path: memberDetailPath, activeHref: '/admin/users', activeLabel: 'Users' },
    ];

    for (const check of routeChecks) {
      const { res, text: html } = await admin.getHtml(check.path);
      assert.equal(res.status, 200, `${check.path} must render HTTP 200 for admin`);

      // Unified workspace shell & zero legacy header/shell classes
      assert.ok(html.includes('class="workspace-shell"'), `${check.path} must use .workspace-shell`);
      assert.ok(html.includes('class="ws-main"'), `${check.path} must use .ws-main`);
      assert.ok(html.includes('class="ws-header"'), `${check.path} must use .ws-header`);
      assert.ok(html.includes('class="ws-content"'), `${check.path} must use .ws-content`);
      assert.ok(!html.includes('class="admin-shell"'), `${check.path} must not use legacy .admin-shell`);
      assert.ok(!html.includes('class="admin-header"'), `${check.path} must not use legacy .admin-header`);

      // Shared dropdown bootstrap & Account Dropdown
      assert.ok(html.includes('dropdownBootstrap.js'), `${check.path} must load dropdownBootstrap.js`);
      assert.ok(html.includes('data-dropdown-id="account-menu"'), `${check.path} must render shared Account Dropdown`);
      assert.ok(html.includes('action="/logout"'), `${check.path} Account Dropdown must include POST /logout`);

      // Sidebar contains only valid implemented routes & marks exact active link
      const sidebar = extractSidebar(html);
      const accountMenuMatch = sidebar.match(/data-dropdown-id="account-menu"[\s\S]*?<nav class="ws-nav-group"/);
      assert.ok(accountMenuMatch, `${check.path} expected Account Dropdown block before Admin sections nav`);
      const accountMenuHtml = accountMenuMatch[0];
      assert.match(accountMenuHtml, /href="\/files\/recent"[^>]*>[\s\S]*?Workspace/, `${check.path} Account Dropdown must link Workspace to /files/recent`);
      assert.ok(!accountMenuHtml.includes('Admin Console'), `${check.path} Account Dropdown must not include Admin Console`);
      assert.ok(sidebar.includes('aria-label="Admin Console navigation"'));
      const hrefs = [...sidebar.matchAll(/href="([^"]+)"/g)].map((m) => m[1]);
      for (const href of hrefs) {
        assert.ok(
          ['/admin', '/admin/users', '/admin/users/create', '/files/settings', '/files/recent', '/files', '/files/trash'].includes(href),
          `Unexpected sidebar link on ${check.path}: ${href}`,
        );
      }

      const activeLinks = [...sidebar.matchAll(/<a[^>]*aria-current="page"[^>]*>([\s\S]*?)<\/a>/g)];
      assert.equal(activeLinks.length, 1, `${check.path} sidebar must have exactly one aria-current="page" link`);
      assert.ok(activeLinks[0][0].includes(`href="${check.activeHref}"`), `${check.path} active link must point to ${check.activeHref}`);
      assert.ok(activeLinks[0][1].includes(check.activeLabel), `${check.path} active link must label ${check.activeLabel}`);
    }
  });
});

test('Stage 10.9 preserves server-side RBAC, CSRF protection, session enforcement, and admin mutations', async () => {
  await withIsolatedServer(async ({ baseUrl }) => {
    // 1. Unauthenticated requests redirect to /login
    for (const protectedRoute of ['/admin', '/admin/users', '/admin/users/create']) {
      const res = await fetch(`${baseUrl}${protectedRoute}`, { redirect: 'manual' });
      assert.equal(res.status, 302, `${protectedRoute} must redirect unauthenticated users`);
      assert.match(res.headers.get('location') || '', /\/login/);
    }

    const admin = await bootstrapAdminClient(baseUrl);
    const stdUser = await provisionStandardUser(admin, baseUrl, {
      username: 'plain109',
      email: 'plain109@example.com',
      displayName: 'Plain 109',
      password: 'Password109!',
    });

    // 2. Account Dropdown hides /admin link from standard user in workspace, shows for admin
    const { text: adminFilesHtml } = await admin.getHtml('/files');
    const { text: userFilesHtml } = await stdUser.getHtml('/files');
    assert.ok(adminFilesHtml.includes('href="/admin"'));
    assert.ok(!userFilesHtml.includes('href="/admin"'));

    // 3. Server-side RBAC rejects standard user on all admin pages & summary API
    for (const adminRoute of ['/admin', '/admin/users', '/admin/users/create']) {
      const { res } = await stdUser.getHtml(adminRoute);
      assert.equal(res.status, 403, `Standard user must get 403 on ${adminRoute}`);
    }
    const summaryRes = await stdUser.request('/api/admin/summary');
    assert.equal(summaryRes.status, 403);

    // 4. CSRF rejection on admin mutation without valid token
    const badCsrfRes = await admin.postForm('/admin/users/create', {
      username: 'nocsrf109',
      email: 'nocsrf109@example.com',
      displayName: 'No CSRF',
      role: 'user',
    }, { csrfToken: 'invalid-token' });
    assert.equal(badCsrfRes.status, 403);

    // 5. End-to-end admin update, password reset, and safe delete still work
    const { text: usersHtml } = await admin.getHtml('/admin/users?q=plain109');
    const linkMatch = [...usersHtml.matchAll(/<tr[^>]*>[\s\S]*?<\/tr>/g)]
      .find((m) => m[0].includes('plain109'))?.[0]
      ?.match(/href="(\/admin\/users\/[^"]+)"/);
    assert.ok(linkMatch, 'Expected plain109 detail link in table row');
    const detailPath = linkMatch[1];

    await admin.getHtml(detailPath);
    const updateRes = await admin.postForm(detailPath, {
      username: 'plain109',
      email: 'plain109@example.com',
      displayName: 'Plain 109 Updated',
      role: 'user',
      status: 'active',
    });
    assert.equal(updateRes.status, 200);
    const updateBody = await updateRes.text();
    assert.ok(updateBody.includes('Plain 109 Updated'));
    assert.ok(updateBody.includes('User account updated.'));

    const resetRes = await admin.postForm(`${detailPath}/reset-password`, {});
    assert.equal(resetRes.status, 200);
    assert.ok((await resetRes.text()).includes('data-one-time-password-box'));

    const delRes = await admin.postForm(`${detailPath}/delete`, { projectPolicy: 'reject' });
    assert.equal(delRes.status, 302);
    assert.equal(delRes.headers.get('location'), '/admin/users?notice=user-deleted');

    // 6. Standard user logout CSRF works & rejects invalid token
    const logoutBad = await stdUser.postForm('/logout', {}, { csrfToken: 'wrong' });
    assert.equal(logoutBad.status, 403);
  });
});

test('Stage 10.9 Admin Console templates and sidebar have zero inline styles or inline event handlers', async () => {
  const root = path.resolve(process.cwd());
  const files = [
    'apps/web/views/partials/admin-sidebar.ejs',
    'apps/web/views/pages/admin-dashboard.ejs',
    'apps/web/views/pages/admin-users.ejs',
    'apps/web/views/pages/admin-user-create.ejs',
    'apps/web/views/pages/admin-user-detail.ejs',
  ];

  for (const relPath of files) {
    const content = await readFile(path.join(root, relPath), 'utf8');
    assert.ok(!/\sstyle\s*=/i.test(content), `${relPath} must not contain inline style=`);
    assert.ok(!/\son[a-z]+\s*=/i.test(content), `${relPath} must not contain inline on*= handler`);
  }
});

test('Stage 10.9 shared workspace layout enforces independent desktop scrolling and unlocks cleanly below 960px', async () => {
  const css = await readFile(path.join(process.cwd(), 'apps/web/public/css/site.css'), 'utf8');

  assert.match(css, /@media \(min-width: 961px\)\s*\{\s*html:has\(\.workspace-shell\),\s*html:has\(\.workspace-shell\) body\s*\{[\s\S]*?overflow:\s*hidden;/);
  assert.match(css, /\.workspace-shell\s*\{[\s\S]*?height:\s*100vh;[\s\S]*?height:\s*100dvh;[\s\S]*?grid-template-rows:\s*minmax\(0,\s*1fr\);[\s\S]*?overflow:\s*hidden;/);
  assert.match(css, /\.ws-sidebar\s*\{[\s\S]*?min-height:\s*0;[\s\S]*?height:\s*100%;[\s\S]*?overflow-y:\s*auto;[\s\S]*?overflow-x:\s*hidden;/);
  assert.match(css, /\.ws-sidebar-footer\s*\{[\s\S]*?flex-shrink:\s*0;/);
  assert.match(css, /\.ws-main\s*\{[\s\S]*?min-height:\s*0;[\s\S]*?height:\s*100%;[\s\S]*?overflow:\s*hidden;/);
  assert.match(css, /\.ws-header\s*\{[\s\S]*?flex-shrink:\s*0;/);
  assert.match(css, /\.ws-toolbar\s*\{[\s\S]*?flex-shrink:\s*0;/);
  assert.match(css, /\.ws-content\s*\{[\s\S]*?flex:\s*1 1 auto;[\s\S]*?min-height:\s*0;[\s\S]*?overflow-y:\s*auto;[\s\S]*?overflow-x:\s*hidden;/);
  assert.match(css, /\.ws-content > \*\s*\{\s*flex-shrink:\s*0;\s*\}/);
  assert.match(css, /\.admin-table-wrap\s*\{[\s\S]*?overflow-x:\s*auto;/);

  const mobileBlockMatch = css.match(/@media \(max-width: 960px\)\s*\{[\s\S]*?\n\}/);
  assert.ok(mobileBlockMatch, 'Expected @media (max-width: 960px) responsive block');
  const mobileBlock = mobileBlockMatch[0];
  assert.match(mobileBlock, /\.workspace-shell\s*\{[\s\S]*?height:\s*auto;[\s\S]*?overflow:\s*visible;/);
  assert.match(mobileBlock, /\.ws-sidebar\s*\{[\s\S]*?height:\s*auto;[\s\S]*?overflow:\s*visible;/);
  assert.match(mobileBlock, /\.ws-main\s*\{[\s\S]*?height:\s*auto;[\s\S]*?overflow:\s*visible;/);
  assert.match(mobileBlock, /\.ws-content\s*\{[\s\S]*?overflow:\s*visible;/);
});

