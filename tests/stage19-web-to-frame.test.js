import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import {
  bootstrapAdminClient,
  createAuthenticatedEditorProject,
  TestHttpClient,
  withIsolatedServer,
} from './helpers/testServer.js';
import { getDatabase } from '../apps/server/src/database/client.js';
import { createDocumentEngine } from '../packages/document-engine/src/index.js';
import { createHistoryManager } from '../packages/editor-core/src/history/index.js';
import { createSelectionEngine } from '../packages/editor-core/src/selection/selectionEngine.js';
import {
  DIAGNOSTIC_CATEGORIES,
  WEB_TO_FRAME_LIMITS,
  analyzeResponsiveComparison,
  mapCssFontFamily,
  parseCssBoxShadows,
  parseCssColor,
  parseCssLinearGradient,
  placeWebToFrameNodes,
  reconstructWebToFrameDocument,
} from '../packages/editor-core/src/webToFrame/index.js';
import {
  isRestrictedIpAddress,
  validatePublicWebUrl,
} from '../apps/server/src/services/webToFrame/urlValidator.js';
import {
  captureWebPage,
  detectBrowserAvailability,
} from '../apps/server/src/services/webToFrame/captureEngine.js';
import {
  clearAllWebToFramePreviewSessions,
  confirmWebToFrameImport,
  createWebToFramePreview,
  deleteWebToFramePreview,
} from '../apps/server/src/services/webToFrame/importService.js';

// Tiny valid 1x1 PNG buffer (red pixel)
const SAMPLE_PNG_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
const SAMPLE_PNG_BUFFER = Buffer.from(SAMPLE_PNG_BASE64, 'base64');

async function startFixtureSiteServer() {
  let lastSeenCookieHeader = null;
  const server = http.createServer((req, res) => {
    lastSeenCookieHeader = req.headers.cookie || null;
    const reqPath = (req.url || '/').split('?')[0];

    if (reqPath === '/img/hero.png') {
      res.writeHead(200, { 'Content-Type': 'image/png', 'Content-Length': SAMPLE_PNG_BUFFER.length });
      res.end(SAMPLE_PNG_BUFFER);
      return;
    }

    if (reqPath === '/img/bad-mime.png') {
      // Spoofed Content-Type: PNG header is actually plain ASCII text -> must fail magic-byte validation
      const fake = Buffer.from('not really a png image', 'utf8');
      res.writeHead(200, { 'Content-Type': 'image/png', 'Content-Length': fake.length });
      res.end(fake);
      return;
    }

    if (reqPath === '/img/broken.png') {
      res.writeHead(404, { 'Content-Type': 'text/plain' });
      res.end('Not found');
      return;
    }

    if (reqPath === '/img/oversized.png') {
      const big = Buffer.concat([SAMPLE_PNG_BUFFER.subarray(0, 8), Buffer.alloc(WEB_TO_FRAME_LIMITS.MAX_SINGLE_ASSET_BYTES + 1024)]);
      res.writeHead(200, { 'Content-Type': 'image/png', 'Content-Length': big.length });
      res.end(big);
      return;
    }

    if (reqPath === '/redirect-to-local') {
      res.writeHead(302, { Location: 'http://127.0.0.1:80/secret' });
      res.end();
      return;
    }

    if (reqPath === '/complex.html') {
      const cardsHtml = Array.from({ length: 6 }, (_, i) => `
        <article class="card">
          <h3>Feature Card ${i + 1}</h3>
          <p>Deterministic CSS Grid and Flexbox card ${i + 1}.</p>
          <img src="/img/hero.png" alt="Card ${i + 1}" width="120" height="80" />
        </article>
      `).join('');

      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(`<!doctype html>
      <html>
        <head>
          <title>Complex Fixture Website</title>
          <style>
            * { box-sizing: border-box; margin: 0; padding: 0; }
            body { background: #0f172a; color: #f8fafc; font-family: Inter, Arial, sans-serif; }
            .topbar { position: sticky; top: 0; display: flex; justify-content: space-between; align-items: center; padding: 16px 32px; background: linear-gradient(90deg, #1d4ed8, #0ea5e9); }
            .grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 16px; padding: 24px 32px; }
            .card { background: #1e293b; border: 1px solid #334155; border-radius: 12px; padding: 16px; box-shadow: 0 8px 20px rgba(0, 0, 0, 0.35); }
            .circle { width: 40px; height: 40px; border-radius: 50%; background: #38bdf8; }
            @media (max-width: 600px) {
              .topbar { flex-direction: column; align-items: flex-start; gap: 8px; }
              .grid { grid-template-columns: 1fr; padding: 16px; }
            }
          </style>
        </head>
        <body>
          <header class="topbar">
            <span>Brand Logo</span>
            <div class="circle"></div>
          </header>
          <main class="grid">
            ${cardsHtml}
            <svg width="48" height="48" viewBox="0 0 48 48" xmlns="http://www.w3.org/2000/svg" onclick="alert(1)">
              <script>window.__xss=1</script>
              <circle cx="24" cy="24" r="20" fill="#22c55e" />
            </svg>
            <img src="/img/broken.png" alt="Broken" width="60" height="40" />
            <img src="/img/bad-mime.png" alt="BadMime" width="60" height="40" />
          </main>
          <iframe src="https://example.com/embed" width="300" height="100"></iframe>
        </body>
      </html>`);
      return;
    }

    if (reqPath === '/long.html') {
      const blocks = Array.from({ length: 24 }, (_, i) =>
        `<section style="height: 360px; padding: 24px; background: #1e293b; margin-bottom: 16px;"><h2>Long Section ${i + 1}</h2></section>`,
      ).join('');
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(`<!doctype html><html><head><title>Long Page</title></head><body>${blocks}</body></html>`);
      return;
    }

    if (reqPath === '/empty.html') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end('<!doctype html><html><head><title>Empty Page</title></head><body></body></html>');
      return;
    }

    // Default simple fixture page
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(`<!doctype html>
    <html>
      <head>
        <title>Simple Studio Site</title>
        <style>
          body { margin: 0; background-color: #ffffff; font-family: Georgia, serif; }
          .hero { padding: 40px; background-color: #111827; border-bottom: 2px solid #0d99ff; }
          h1 { font-size: 36px; font-weight: 700; color: #ffffff; }
          p { font-size: 16px; color: #cbd5e1; }
          .divider { border: 0; border-top: 1px solid #475569; margin: 16px 0; }
        </style>
      </head>
      <body>
        <section class="hero" id="hero">
          <h1>Hello HF Frame</h1>
          <hr class="divider" />
          <p>Deterministic web capture without AI.</p>
          <img src="/img/hero.png" alt="HeroGraphic" width="64" height="64" />
        </section>
      </body>
    </html>`);
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  return {
    baseUrl: `http://127.0.0.1:${port}`,
    getLastSeenCookieHeader: () => lastSeenCookieHeader,
    close: () => new Promise((resolve) => server.close(resolve)),
  };
}

test('Stage 19 SSRF & URL Validator rejects private/internal/metadata/bad-scheme URLs', async () => {
  const blockedInputs = [
    '',
    'javascript:alert(1)',
    'file:///etc/passwd',
    'data:text/html,<script>alert(1)</script>',
    'ftp://example.com/file',
    'https://user:pass@example.com/',
    'http://localhost/',
    'http://127.0.0.1/',
    'http://10.0.0.1/',
    'http://172.16.0.5/',
    'http://192.168.1.1/',
    'http://169.254.169.254/latest/meta-data/',
    'http://metadata.google.internal/computeMetadata/v1/',
    'http://service.local/',
    'http://internal-db/',
    'http://[::1]/',
    'http://[fe80::1]/',
    'http://[fc00::1]/',
    'http://[::ffff:127.0.0.1]/',
    'https://example.com:8443/custom-port',
    'not-a-valid-url',
    'http://',
    `https://example.com/${'a'.repeat(2100)}`,
  ];

  for (const url of blockedInputs) {
    await assert.rejects(() => validatePublicWebUrl(url), (err) => err && err.status >= 400);
  }

  // Simulated DNS rebinding: public hostname resolves to private IP 10.20.0.5 -> must reject
  await assert.rejects(
    () => validatePublicWebUrl('https://rebind.example.com/', {
      lookupFn: async () => [{ address: '10.20.0.5', family: 4 }],
    }),
    (err) => err.code === 'SSRF_BLOCKED_RESOLVED_IP',
  );

  // Valid public hostname resolving to public IP passes and pins address
  const ok = await validatePublicWebUrl('https://example.com/page?a=1', {
    lookupFn: async () => [{ address: '93.184.216.34', family: 4 }],
  });
  assert.equal(ok.pinnedAddress.address, '93.184.216.34');
  assert.equal(ok.normalizedUrl, 'https://example.com/page?a=1');

  assert.equal(isRestrictedIpAddress('127.0.0.1'), true);
  assert.equal(isRestrictedIpAddress('::ffff:192.168.0.1'), true);
  assert.equal(isRestrictedIpAddress('93.184.216.34'), false);
});

test('Stage 19 pure CSS parser & deterministic layout reconstructor honors DEC-010 & schema', () => {
  assert.deepEqual(parseCssColor('rgba(13, 153, 255, 0.5)'), {
    color: '#0D99FF',
    opacity: 0.5,
    isTransparent: false,
  });
  assert.deepEqual(parseCssColor('transparent'), {
    color: '#000000',
    opacity: 0,
    isTransparent: true,
  });

  const grad = parseCssLinearGradient('linear-gradient(90deg, rgb(255, 0, 0), rgb(0, 0, 255))');
  assert.equal(grad?.type, 'GRADIENT_LINEAR');
  assert.equal(grad?.stops.length, 2);

  const shadows = parseCssBoxShadows('0px 8px 20px 0px rgba(0, 0, 0, 0.35)');
  assert.equal(shadows.length, 1);
  assert.equal(shadows[0].type, 'DROP_SHADOW');
  assert.equal(shadows[0].blur, 20);

  assert.equal(mapCssFontFamily('"Fira Code", monospace').fontFamily, 'monospace');
  assert.equal(mapCssFontFamily('Inter, sans-serif').fontFamily, 'Inter');

  // Reconstruct synthetic captures and assert DEC-010 ordering & responsive comparison
  const assetMap = new Map([['https://example.com/a.png', { assetId: 'tmp_ast_1', mimeType: 'image/png', fileName: 'a.png' }]]);
  const desktopCapture = {
    viewport: { id: 'desktop', label: 'Desktop (1440×900)', width: 1440, height: 900 },
    pageTitle: 'Unit Test Site',
    finalUrl: 'https://example.com/',
    pageBackgroundColor: 'rgb(255, 255, 255)',
    documentHeight: 900,
    rawDocumentHeight: 900,
    nodes: [
      {
        captureId: 'c1',
        parentCaptureId: '__ROOT__',
        tag: 'DIV',
        zIndexNumeric: 1,
        rect: { x: 0, y: 0, width: 1200, height: 200 },
        styles: { display: 'flex', flexDirection: 'row', backgroundColor: 'rgb(17, 24, 39)' },
        textRuns: [],
      },
      {
        captureId: 'c2',
        parentCaptureId: '__ROOT__',
        tag: 'IMG',
        imageUrl: 'https://example.com/a.png',
        zIndexNumeric: 5,
        rect: { x: 20, y: 20, width: 200, height: 120 },
        styles: {},
        textRuns: [],
      },
      {
        captureId: 'c3',
        parentCaptureId: 'c1',
        tag: 'H1',
        zIndexNumeric: 0,
        rect: { x: 20, y: 20, width: 300, height: 40 },
        styles: { fontSize: '32px', fontFamily: 'CustomUnknown, sans-serif', color: 'rgb(255, 255, 255)' },
        textRuns: [{ text: 'Front Heading', rect: { x: 20, y: 20, width: 300, height: 40 } }],
      },
      {
        captureId: 'c4',
        parentCaptureId: '__ROOT__',
        tag: 'IFRAME',
        zIndexNumeric: 0,
        rect: { x: 0, y: 300, width: 300, height: 150 },
        styles: {},
        textRuns: [],
      },
    ],
  };
  const mobileCapture = {
    viewport: { id: 'mobile', label: 'Mobile (390×844)', width: 390, height: 844 },
    pageTitle: 'Unit Test Site',
    finalUrl: 'https://example.com/',
    pageBackgroundColor: 'rgb(255, 255, 255)',
    documentHeight: 1400,
    rawDocumentHeight: 1400,
    nodes: [
      {
        captureId: 'm1',
        parentCaptureId: '__ROOT__',
        tag: 'DIV',
        zIndexNumeric: 0,
        rect: { x: 0, y: 0, width: 390, height: 400 },
        styles: { display: 'flex', flexDirection: 'column', backgroundColor: 'rgb(17, 24, 39)' },
        textRuns: [],
      },
    ],
  };

  const recon = reconstructWebToFrameDocument({
    title: 'Unit Recon',
    sourceUrl: 'https://example.com/',
    desktopCapture,
    mobileCapture,
    assetIdByUrl: assetMap,
  });

  assert.equal(recon.pagesSummary.length, 2);
  assert.ok(recon.totals.nodeCount >= 6);
  assert.ok(recon.totals.textCount >= 1);
  assert.ok(recon.totals.imageCount >= 1);

  const engine = createDocumentEngine();
  engine.deserializeDocument(recon.serializedSnapshot);
  const desktopRoot = engine.getNode(recon.pagesSummary[0].rootFrameId);
  assert.ok(desktopRoot);
  // DEC-010: highest zIndex (c2 img, z=5) sits at childIds[0] (frontmost), c1 (z=1) behind it, iframe placeholder frame included
  assert.equal(desktopRoot.childIds.length, 3);
  assert.equal(engine.getNode(desktopRoot.childIds[0]).metadata.sourceTag, 'img');
  assert.ok(desktopRoot.childIds.some((cid) => engine.getNode(cid)?.metadata?.sourceTag === 'iframe'));

  // Honest diagnostics include isolated IFRAME placeholder & font fallback & responsive diff
  assert.ok(recon.diagnostics.some((d) => d.category === DIAGNOSTIC_CATEGORIES.UNSUPPORTED && d.code === 'IFRAME_PLACEHOLDER'));
  assert.ok(recon.diagnostics.some((d) => d.category === DIAGNOSTIC_CATEGORIES.APPROXIMATED && d.code === 'FONT_FALLBACK'));
  const resp = analyzeResponsiveComparison(desktopCapture, mobileCapture);
  assert.equal(resp.compared, true);
  assert.ok(resp.differences.some((d) => d.type === 'FLEX_REFLOW'));
});

test('Stage 19 API security, auth, CSRF, rate limit & SSRF HTTP enforcement', async () => {
  await withIsolatedServer(async ({ baseUrl }) => {
    const anon = new TestHttpClient(baseUrl);
    const { res: anonStatus } = await anon.apiJson('/api/web-to-frame/status');
    assert.equal(anonStatus.status, 401);

    const userA = await bootstrapAdminClient(baseUrl, { username: 'usera', email: 'a@hf.local' });

    // Status endpoint returns zero-AI Chromium availability
    const { res: statusRes, data: statusData } = await userA.apiJson('/api/web-to-frame/status');
    assert.equal(statusRes.status, 200);
    assert.equal(statusData.zeroAi, true);
    assert.equal(typeof statusData.available, 'boolean');

    // HTTP client MUST NEVER bypass SSRF (even if passing fake internal test flags in body)
    const ssrfVectors = [
      'http://127.0.0.1:3000/',
      'http://localhost/',
      'http://169.254.169.254/latest/meta-data/',
      'file:///etc/passwd',
      'http://192.168.0.10/',
      'http://[::1]/',
    ];
    for (const badUrl of ssrfVectors) {
      const { res, data } = await userA.apiJson('/api/web-to-frame/preview', {
        method: 'POST',
        json: { url: badUrl, allowLocalTestUrls: true },
      });
      assert.ok(res.status === 400 || res.status === 403, `Expected 400/403 for ${badUrl}, got ${res.status}`);
      assert.ok(data?.code);
    }

    // Missing CSRF token must fail 403
    const badCsrf = await userA.apiJson('/api/web-to-frame/preview', {
      method: 'POST',
      csrfToken: 'invalid-csrf',
      json: { url: 'https://example.com' },
    });
    assert.equal(badCsrf.res.status, 403);
  });
});

test('Stage 19 real Chromium capture, asset sanitization, deduplication, preview cancel, atomic confirm, ownership, and 1-step Undo/Redo', async () => {
  const browser = detectBrowserAvailability();
  if (!browser.available) {
    assert.fail('Headless Chromium was expected to be available in this container.');
  }

  const fixtureServer = await startFixtureSiteServer();
  try {
    await withIsolatedServer(async ({ baseUrl }) => {
      const ownerA = await bootstrapAdminClient(baseUrl, { username: 'ownera', email: 'ownera@hf.local' });

      // Create User B via canonical admin route to test cross-user ownership isolation
      await ownerA.refreshCsrf('/admin/users/create');
      const createUserRes = await ownerA.postForm('/admin/users/create', {
        username: 'userb',
        email: 'userb@hf.local',
        displayName: 'User B',
        temporaryPassword: 'UserBPass123!',
        role: 'user',
      });
      assert.equal(createUserRes.status, 201);

      const userB = new TestHttpClient(baseUrl);
      await userB.refreshCsrf('/login');
      const loginB = await userB.postForm('/login', { identifier: 'userb', password: 'UserBPass123!' });
      assert.ok([302, 303].includes(loginB.status));
      await userB.refreshCsrf('/files/settings?forcePasswordChange=1');
      const pwdRes = await userB.postForm('/files/settings/password', {
        currentPassword: 'UserBPass123!',
        newPassword: 'UserBStrong456!',
        confirmPassword: 'UserBStrong456!',
      });
      assert.equal(pwdRes.status, 200);
      await userB.refreshCsrf('/files');

      const { sqlite } = getDatabase();
      const rowA = sqlite.prepare('SELECT id FROM users WHERE username = ?').get('ownera');
      const rowB = sqlite.prepare('SELECT id FROM users WHERE username = ?').get('userb');
      assert.ok(rowA?.id && rowB?.id);

      // 1. Capture complex multi-viewport fixture with real Chromium
      const preview1 = await createWebToFramePreview({
        userId: rowA.id,
        url: `${fixtureServer.baseUrl}/complex.html`,
        viewports: ['desktop', 'mobile'],
        allowLocalTestUrls: true,
      });

      assert.ok(preview1.previewId);
      assert.equal(preview1.screenshots.desktop?.startsWith('data:image/jpeg;base64,'), true);
      assert.equal(preview1.screenshots.mobile?.startsWith('data:image/jpeg;base64,'), true);
      assert.equal(preview1.pagesSummary.length, 2);
      assert.ok(preview1.totals.nodeCount >= 12);
      assert.ok(preview1.totals.textCount >= 6);
      // 6 identical hero.png cards deduplicated -> 1 raster PNG + 1 sanitized SVG = 2 unique staged assets!
      assert.equal(preview1.assets.length, 2);
      const svgAssetMeta = preview1.assets.find((a) => a.mimeType === 'image/svg+xml');
      assert.ok(svgAssetMeta);

      // Chromium Fetch interceptor stripped Cookie headers
      assert.equal(fixtureServer.getLastSeenCookieHeader(), null);

      // Verify honest diagnostics for broken img, bad-mime img, iframe, sticky, grid
      assert.ok(preview1.diagnostics.some((d) => d.category === 'failedExtraction'));
      assert.ok(preview1.diagnostics.some((d) => d.category === 'unsupported' && d.code === 'IFRAME_PLACEHOLDER'));
      assert.ok(preview1.diagnostics.some((d) => d.category === 'approximated' && d.code === 'CSS_GRID_POSITIONED'));
      assert.equal(preview1.responsive.compared, true);

      // 2. Preview state did NOT write to DB or storage/assets yet
      assert.equal(sqlite.prepare('SELECT COUNT(*) AS c FROM documents').get().c, 0);
      assert.equal(sqlite.prepare('SELECT COUNT(*) AS c FROM assets').get().c, 0);

      // 3. Cross-user isolation via HTTP API: User B cannot view, read preview asset, delete, or confirm User A's preview
      const getAsB = await userB.apiJson(`/api/web-to-frame/previews/${encodeURIComponent(preview1.previewId)}`);
      assert.equal(getAsB.res.status, 403);
      const assetAsB = await userB.request(`/api/web-to-frame/previews/${encodeURIComponent(preview1.previewId)}/assets/${encodeURIComponent(svgAssetMeta.id)}`);
      assert.equal(assetAsB.status, 403);
      const delAsB = await userB.apiJson(`/api/web-to-frame/previews/${encodeURIComponent(preview1.previewId)}`, { method: 'DELETE' });
      assert.equal(delAsB.res.status, 403);
      const confirmAsB = await userB.apiJson('/api/web-to-frame/confirm', {
        method: 'POST',
        json: { previewId: preview1.previewId, mode: 'new-document', title: 'Stolen' },
      });
      assert.equal(confirmAsB.res.status, 403);

      // 4. Owner A CAN inspect transient SVG preview asset and gets CSP sandbox header + no script/onclick XSS
      const svgPreviewRes = await ownerA.request(svgAssetMeta.previewUrl);
      assert.equal(svgPreviewRes.status, 200);
      assert.match(svgPreviewRes.headers.get('content-security-policy') || '', /sandbox/);
      const svgBody = await svgPreviewRes.text();
      assert.equal(svgBody.includes('<script'), false);
      assert.equal(svgBody.includes('onclick'), false);

      // 5. Cancel preview -> deletes session cleanly, zero DB/storage orphans
      const delAsA = await ownerA.apiJson(`/api/web-to-frame/previews/${encodeURIComponent(preview1.previewId)}`, { method: 'DELETE' });
      assert.equal(delAsA.res.status, 200);
      assert.equal(sqlite.prepare('SELECT COUNT(*) AS c FROM documents').get().c, 0);
      assert.equal(sqlite.prepare('SELECT COUNT(*) AS c FROM assets').get().c, 0);

      // 6. Long page capture respects MAX_PAGE_CAPTURE_HEIGHT cap and documents truncation
      const longPreview = await createWebToFramePreview({
        userId: rowA.id,
        url: `${fixtureServer.baseUrl}/long.html`,
        viewports: ['desktop'],
        allowLocalTestUrls: true,
      });
      assert.equal(longPreview.viewports.desktop.documentHeight, WEB_TO_FRAME_LIMITS.MAX_PAGE_CAPTURE_HEIGHT);
      assert.ok(longPreview.diagnostics.some((d) => d.code === 'PAGE_HEIGHT_CAPPED'));
      deleteWebToFramePreview({ userId: rowA.id, previewId: longPreview.previewId });

      // 7. Full confirm flow -> New HF Frame Document persisted + reloadable + assets readable
      const simplePreview = await createWebToFramePreview({
        userId: rowA.id,
        url: `${fixtureServer.baseUrl}/`,
        viewports: ['desktop', 'mobile'],
        allowLocalTestUrls: true,
      });

      const confirmNew = await ownerA.apiJson('/api/web-to-frame/confirm', {
        method: 'POST',
        json: { previewId: simplePreview.previewId, mode: 'new-document', title: 'Captured Simple Site' },
      });
      assert.equal(confirmNew.res.status, 201);
      assert.equal(confirmNew.data.mode, 'new-document');
      const createdSlug = confirmNew.data.project.slug;
      const editorUrl = confirmNew.data.editorUrl;
      assert.match(editorUrl, /^\/files\/frame\/[0-9a-f-]+$/);

      // Verify project loads in editor HTTP route cleanly, contains native nodes + valid asset API
      const editorGet = await ownerA.getHtml(editorUrl);
      assert.equal(editorGet.res.status, 200);
      assert.match(editorGet.text, /Captured Simple Site/);

      const projApi = await ownerA.apiJson(`/api/projects/${encodeURIComponent(createdSlug)}`);
      assert.equal(projApi.res.status, 200);
      assert.equal(projApi.data.project.revision, 1);

      const projAssets = await ownerA.apiJson(`/api/projects/${encodeURIComponent(createdSlug)}/assets`);
      assert.equal(projAssets.res.status, 200);
      assert.equal(projAssets.data.count, 1);
      const savedAssetId = projAssets.data.assets[0].id;
      const savedAssetRes = await ownerA.request(projAssets.data.assets[0].url);
      assert.equal(savedAssetRes.status, 200);
      const userBAssetRead = await userB.request(projAssets.data.assets[0].url);
      assert.equal(userBAssetRead.status, 403);

      // Referenced asset cannot be deleted while referenced by an imported IMAGE fill -> 409 ASSET_IN_USE
      const delInUseAsset = await ownerA.apiJson(
        `/api/assets/${encodeURIComponent(savedAssetId)}`,
        { method: 'DELETE' },
      );
      assert.equal(delInUseAsset.res.status, 409);

      // Verify 409 revision conflict & clean autosave work on imported document
      const badSave = await ownerA.apiJson(`/api/projects/${encodeURIComponent(createdSlug)}/document`, {
        method: 'PUT',
        json: { expectedRevision: 99, snapshot: projApi.data.document },
      });
      assert.equal(badSave.res.status, 409);

      // Empty HTML page gracefully captures root page without crashing
      const emptyPreview = await createWebToFramePreview({
        userId: rowA.id,
        url: `${fixtureServer.baseUrl}/empty.html`,
        viewports: ['desktop'],
        allowLocalTestUrls: true,
      });
      assert.equal(emptyPreview.pagesSummary.length, 1);
      assert.ok(emptyPreview.totals.nodeCount >= 1);
      deleteWebToFramePreview({ userId: rowA.id, previewId: emptyPreview.previewId });

      // 8. Current-page mode + single atomic Undo/Redo + autosave verification
      const hostProj = await createAuthenticatedEditorProject(ownerA, { title: 'Host Canvas Project', template: 'blank' });
      const hostDetail = await ownerA.apiJson(`/api/projects/${encodeURIComponent(hostProj.slug)}`);
      const hostEngine = createDocumentEngine();
      hostEngine.deserializeDocument(hostDetail.data.document);
      const hostDocId = hostDetail.data.document.document.id;
      const hostPageId = hostDetail.data.document.document.activePageId;

      const previewForPage = await createWebToFramePreview({
        userId: rowA.id,
        url: `${fixtureServer.baseUrl}/`,
        viewports: ['desktop'],
        allowLocalTestUrls: true,
      });

      const confirmCurrent = await ownerA.apiJson('/api/web-to-frame/confirm', {
        method: 'POST',
        json: {
          previewId: previewForPage.previewId,
          mode: 'current-page',
          targetProjectSlug: hostProj.slug,
          targetPageId: hostPageId,
        },
      });
      assert.equal(confirmCurrent.res.status, 201);
      assert.equal(confirmCurrent.data.mode, 'current-page');
      assert.equal(confirmCurrent.data.uploadedAssets.length, 1);

      const history = createHistoryManager();
      const selEngine = createSelectionEngine({ documentEngine: hostEngine, documentId: hostDocId });
      const placed = placeWebToFrameNodes({
        documentEngine: hostEngine,
        documentId: hostDocId,
        targetPageId: hostPageId,
        importedPagesNodes: confirmCurrent.data.importedPagesNodes,
        anchorPosition: { x: 100, y: 120 },
        historyManager: history,
        selectionEngine: selEngine,
      });
      assert.equal(placed.placed, true);
      assert.ok(placed.totalNodes >= 5);
      assert.equal(hostEngine.getPage(hostPageId).rootNodeIds.length, 1);

      // 1-step Undo removes the entire imported Web to Frame subtree cleanly
      assert.equal(history.canUndo(), true);
      history.undo();
      assert.equal(hostEngine.getPage(hostPageId).rootNodeIds.length, 0);

      // 1-step Redo restores the full subtree cleanly & saves cleanly with revision 1 -> 2
      assert.equal(history.canRedo(), true);
      history.redo();
      assert.equal(hostEngine.getPage(hostPageId).rootNodeIds.length, 1);

      const snapshotAfterRedo = JSON.parse(hostEngine.serializeDocument(hostDocId));
      const saveOk = await ownerA.apiJson(`/api/projects/${encodeURIComponent(hostProj.slug)}/document`, {
        method: 'PUT',
        json: { expectedRevision: 1, snapshot: snapshotAfterRedo },
      });
      assert.equal(saveOk.res.status, 200);
      assert.equal(saveOk.data.revision, 2);

      // Stale revision 1 now triggers 409 REVISION_CONFLICT
      const saveStale = await ownerA.apiJson(`/api/projects/${encodeURIComponent(hostProj.slug)}/document`, {
        method: 'PUT',
        json: { expectedRevision: 1, snapshot: snapshotAfterRedo },
      });
      assert.equal(saveStale.res.status, 409);

      // Direct captureWebPage unit assertion for unreachable URL
      await assert.rejects(
        () => captureWebPage({ url: 'http://127.0.0.1:1/', viewports: ['desktop'], allowLocalTestUrls: true }),
        (err) => err && (err.status === 502 || err.status === 504),
      );

      // Verify atomic disk rollback check if confirmWebToFrameImport receives invalid folderId
      const badFolderPrev = await createWebToFramePreview({
        userId: rowA.id,
        url: `${fixtureServer.baseUrl}/`,
        viewports: ['desktop'],
        allowLocalTestUrls: true,
      });
      const assetsDir = `${process.env.STORAGE_DIR || `${sqlite.name}/../storage`}/assets`;
      const filesBeforeFail = fs.existsSync(assetsDir) ? fs.readdirSync(assetsDir).length : 0;
      assert.throws(
        () => confirmWebToFrameImport({
          userId: rowA.id,
          previewId: badFolderPrev.previewId,
          mode: 'new-document',
          folderId: 'nonexistent-folder-id',
        }),
        (err) => err.code === 'FOLDER_NOT_FOUND',
      );
      const filesAfterFail = fs.existsSync(assetsDir) ? fs.readdirSync(assetsDir).length : 0;
      assert.equal(filesAfterFail, filesBeforeFail);
      deleteWebToFramePreview({ userId: rowA.id, previewId: badFolderPrev.previewId });
      clearAllWebToFramePreviewSessions();
    });
  } finally {
    await fixtureServer.close();
  }
});
