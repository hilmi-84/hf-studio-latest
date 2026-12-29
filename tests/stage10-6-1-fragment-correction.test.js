import test from 'node:test';
import assert from 'node:assert/strict';
import {
  sanitizeNextUrl,
  withEmptyFragment,
} from '../apps/server/src/middleware/auth.js';
import {
  LANDING_ONLY_FRAGMENTS,
  stripStaleLandingFragment,
} from '../apps/web/public/js/core/urlCleanup.js';
import {
  TestHttpClient,
  bootstrapAdminClient,
  withIsolatedServer,
} from './helpers/testServer.js';

/**
 * Simulates WHATWG Fetch Standard §4.4 (HTTP-redirect fetch) fragment propagation:
 * If `Location` has NO fragment (null), browsers inherit the request URL's fragment.
 * If `Location` has an explicit fragment (including empty "#"), the inherited fragment is replaced.
 */
function resolveRedirectLikeBrowser(originalUrlWithFragment, locationHeader) {
  const original = new URL(originalUrlWithFragment);
  const resolved = new URL(locationHeader, original);
  const hasExplicitFragment = locationHeader.includes('#');
  if (!hasExplicitFragment && original.hash) {
    resolved.hash = original.hash;
  }
  return resolved;
}

test('Stage 10.6.1 Unit: withEmptyFragment & sanitizeNextUrl prevent fragment injection and inheritance', () => {
  // Explicit empty fragment blocks RFC 9110 / Fetch Standard inheritance from /#capabilities
  assert.equal(withEmptyFragment('/files/recent'), '/files/recent#');
  assert.equal(withEmptyFragment('/files/recent#capabilities'), '/files/recent#');
  assert.equal(withEmptyFragment('/files/settings?forcePasswordChange=1'), '/files/settings?forcePasswordChange=1#');
  assert.equal(withEmptyFragment('/files/project/doc_123?from=%2Ffiles%2Frecent#capabilities'), '/files/project/doc_123?from=%2Ffiles%2Frecent#');

  // Verify browser-spec resolution: old Location WITHOUT "#" would inherit #capabilities
  const brokenRedirect = resolveRedirectLikeBrowser('https://app.example/#capabilities', '/files/recent');
  assert.equal(brokenRedirect.hash, '#capabilities');

  // Verify fixed Location WITH explicit empty "#" clears #capabilities completely
  const fixedRedirect = resolveRedirectLikeBrowser('https://app.example/#capabilities', '/files/recent#');
  assert.equal(fixedRedirect.pathname, '/files/recent');
  assert.equal(fixedRedirect.hash, '');

  // sanitizeNextUrl strips any fragment supplied via ?next= or form body
  assert.equal(sanitizeNextUrl('/files/recent#capabilities'), '/files/recent');
  assert.equal(sanitizeNextUrl('/files/recent?layout=list#capabilities'), '/files/recent?layout=list');
  assert.equal(sanitizeNextUrl('/files/f/fld_brand_123#deployment'), '/files/f/fld_brand_123');
  assert.equal(sanitizeNextUrl('/files/folder/brand-123#deployment'), '/files/folder/brand-123');
  assert.equal(sanitizeNextUrl('/files/trash#anything'), '/files/trash');
  assert.equal(sanitizeNextUrl('/#capabilities'), '/files/recent');
});

test('Stage 10.6.1 Client Cleanup: strips landing fragments & bare trailing # while preserving query and unrelated hashes', () => {
  function runCleanupFor(urlString) {
    const parsed = new URL(urlString);
    const hasTrailingEmptyHash = urlString.includes('#') && parsed.hash === '';
    const calls = [];
    const mockWin = {
      location: {
        href: parsed.href,
        pathname: parsed.pathname,
        search: parsed.search,
        hash: parsed.hash,
      },
      history: {
        replaceState(state, title, url) {
          calls.push({ state, title, url });
          const next = new URL(url, parsed.origin);
          mockWin.location.href = next.href;
          mockWin.location.pathname = next.pathname;
          mockWin.location.search = next.search;
          mockWin.location.hash = next.hash;
        },
      },
    };
    const stripped = stripStaleLandingFragment(mockWin);
    return { stripped, calls, finalUrl: `${mockWin.location.pathname}${mockWin.location.search}${mockWin.location.hash}`, hasTrailingEmptyHash };
  }

  assert.deepEqual(LANDING_ONLY_FRAGMENTS, ['#capabilities', '#architecture', '#deployment']);

  // Every workspace/editor/admin route with #capabilities is cleaned
  const routes = [
    '/files',
    '/files/recent',
    '/files/trash',
    '/files/f/fld_ui_kit_1234',
    '/files/project/doc_08ce88e1-a15a-4937-8375-773baf12058f?from=%2Ffiles%2Frecent',
    '/files/settings',
    '/admin',
    '/admin/users',
  ];

  for (const route of routes) {
    const res = runCleanupFor(`https://app.example${route}#capabilities`);
    assert.equal(res.stripped, true, `Expected #capabilities stripped on ${route}`);
    assert.equal(res.finalUrl, route);
    assert.equal(res.calls.length, 1);

    // Refreshing the now-clean URL is a no-op
    const refreshRes = runCleanupFor(`https://app.example${route}`);
    assert.equal(refreshRes.stripped, false);
    assert.equal(refreshRes.calls.length, 0);
  }

  // Empty trailing "#" from Location: /files/recent# is immediately cleaned to /files/recent
  const trailingRes = runCleanupFor('https://app.example/files/recent#');
  assert.equal(trailingRes.hasTrailingEmptyHash, true);
  assert.equal(trailingRes.stripped, true);
  assert.equal(trailingRes.finalUrl, '/files/recent');
  assert.equal(trailingRes.calls[0].url, '/files/recent');

  // Unrelated future editor fragment is NOT stripped
  const customRes = runCleanupFor('https://app.example/files/project/doc_abc#custom-editor-anchor');
  assert.equal(customRes.stripped, false);
  assert.equal(customRes.finalUrl, '/files/project/doc_abc#custom-editor-anchor');
});

test('Stage 10.6.1 HTTP Integration: /#capabilities redirect, login next injection guard, landing anchors intact & urlCleanup served on all workspace/admin routes', async () => {
  await withIsolatedServer(async ({ baseUrl }) => {
    // 1. Public landing page keeps #capabilities anchor and does NOT load urlCleanup.js
    const anonHome = await fetch(`${baseUrl}/`, { redirect: 'manual' });
    assert.equal(anonHome.status, 200);
    const anonHtml = await anonHome.text();
    assert.ok(anonHtml.includes('href="#capabilities"'));
    assert.ok(anonHtml.includes('id="capabilities"'));
    assert.equal(anonHtml.includes('/static/js/core/urlCleanup.js'), false);

    // 2. Client cleanup module is served cleanly with JS content-type
    const scriptRes = await fetch(`${baseUrl}/static/js/core/urlCleanup.js`);
    assert.equal(scriptRes.status, 200);
    assert.match(scriptRes.headers.get('content-type') || '', /javascript/i);

    // 3. Unauthenticated request to /files/recent does not inherit #capabilities on redirect to /login
    const unauthFiles = await fetch(`${baseUrl}/files/recent`, { redirect: 'manual' });
    assert.equal(unauthFiles.status, 302);
    const unauthLoc = unauthFiles.headers.get('location') || '';
    assert.equal(unauthLoc, '/login?next=%2Ffiles%2Frecent#');
    assert.equal(resolveRedirectLikeBrowser(`${baseUrl}/files/recent#capabilities`, unauthLoc).hash, '');

    // Bootstrap admin
    const admin = await bootstrapAdminClient(baseUrl);

    // 4. Authenticated user hitting /#capabilities redirects to /files/recent# (NO #capabilities inherited)
    const authHome = await admin.request('/', { redirect: 'manual' });
    assert.equal(authHome.status, 302);
    const authLoc = authHome.headers.get('location') || '';
    assert.equal(authLoc, '/files/recent#');
    assert.match(authHome.headers.get('cache-control') || '', /no-store/i);
    const resolvedAfterAuthHome = resolveRedirectLikeBrowser(`${baseUrl}/#capabilities`, authLoc);
    assert.equal(resolvedAfterAuthHome.pathname, '/files/recent');
    assert.equal(resolvedAfterAuthHome.hash, '');

    // 5. Login with next=/files/recent#capabilities strips fragment and sends explicit empty #
    const loginClient = new TestHttpClient(baseUrl);
    await loginClient.refreshCsrf('/login?next=%2Ffiles%2Frecent%23capabilities');
    const loginRes = await loginClient.postForm('/login', {
      identifier: 'admin',
      password: 'AdminPass123!',
      next: '/files/recent#capabilities',
    });
    assert.equal(loginRes.status, 302);
    const loginLoc = loginRes.headers.get('location') || '';
    assert.equal(loginLoc, '/files/recent#');
    assert.equal(resolveRedirectLikeBrowser(`${baseUrl}/login#capabilities`, loginLoc).hash, '');

    // 6. Authenticated GET /login?next=/files/trash#capabilities redirects without fragment
    const authLoginRes = await admin.request('/login?next=%2Ffiles%2Ftrash%23capabilities', { redirect: 'manual' });
    assert.equal(authLoginRes.status, 302);
    assert.equal(authLoginRes.headers.get('location'), '/files/trash#');
    assert.equal(resolveRedirectLikeBrowser(`${baseUrl}/login#capabilities`, authLoginRes.headers.get('location')).hash, '');

    // 7. Authenticated GET /setup redirects to /files/recent# without fragment
    const authSetupRes = await admin.request('/setup', { redirect: 'manual' });
    assert.equal(authSetupRes.status, 302);
    assert.equal(authSetupRes.headers.get('location'), '/files/recent#');

    // Create a folder and project
    const { data: folderData } = await admin.apiJson('/api/folders', {
      method: 'POST',
      json: { name: 'Brand Kit' },
    });
    const { data: projectData } = await admin.apiJson('/api/projects', {
      method: 'POST',
      json: { title: 'Main Canvas', folderId: folderData.folder.id, template: 'blank' },
    });

    // 8. Refreshing every workspace/editor/settings/admin route serves urlCleanup.js, no-store, and zero #capabilities
    const protectedRoutes = [
      '/files',
      '/files/recent',
      '/files/trash',
      folderData.folder.url,
      projectData.project.editorUrl,
      '/files/settings',
      '/admin',
      '/admin/users',
    ];
    for (const route of protectedRoutes) {
      const { res, text } = await admin.getHtml(route);
      assert.equal(res.status, 200, `${route} must return 200`);
      assert.match(res.headers.get('cache-control') || '', /no-store/i);
      assert.ok(text.includes('/static/js/core/urlCleanup.js'), `${route} must load urlCleanup.js`);
      assert.equal(text.includes('#capabilities'), false, `${route} must not contain #capabilities`);
    }
  });
});
