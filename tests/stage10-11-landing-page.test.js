import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  TestHttpClient,
  bootstrapAdminClient,
  withIsolatedServer,
} from './helpers/testServer.js';

const ROOT_DIR = path.resolve(import.meta.dirname, '..');

test('Stage 10.11 Landing Page: guest rendering, SEO metadata, assets, anchors, and dynamic copyright', async () => {
  await withIsolatedServer(async ({ baseUrl }) => {
    const res = await fetch(`${baseUrl}/`, { redirect: 'manual' });
    assert.equal(res.status, 200);
    assert.match(res.headers.get('cache-control') || '', /no-store/i);

    const html = await res.text();
    // Identity & stage marker
    assert.match(html, /data-stage="STAGE-14\.3"/);
    assert.match(html, /<h1[^>]*>[\s\S]*A creative workspace built for vector and interface design\./);
    assert.equal(html.includes('Figma'), false, 'Landing page must not reference third-party Figma branding');
    for (const futureApp of ['HF Deck', 'HF Sketch', 'HF Doc', 'HF Cut']) {
      assert.ok(html.includes(futureApp), `Expected planned product ${futureApp} in suite list`);
    }
    assert.ok(html.includes('HF_STUDIO_DB_PATH'));

    // CSP & zero inline styles/event handlers
    assert.equal(/\sstyle="/i.test(html), false, 'Landing page must have zero inline style attributes');
    assert.equal(/\son[a-z]+="/i.test(html), false, 'Landing page must have zero inline event handlers');
    const csp = res.headers.get('content-security-policy') || '';
    assert.match(csp, /script-src 'self'/);
    assert.equal(csp.includes('unsafe-inline'), false);
    assert.equal(csp.includes('unsafe-eval'), false);

    // SEO & Social Metadata (HF Studio umbrella brand + dedicated logo)
    assert.match(html, /<title>HF Studio — Creative Workspace Platform<\/title>/);
    assert.match(html, /<meta name="description" content="[^"]{50,}" \/>/);
    assert.match(html, /<meta property="og:type" content="website" \/>/);
    assert.match(html, /<meta property="og:site_name" content="HF Studio" \/>/);
    assert.match(html, /<meta property="og:title" content="HF Studio — Creative Workspace Platform" \/>/);
    assert.match(html, /<meta property="og:description" content="[^"]{50,}" \/>/);
    assert.match(html, /<meta property="og:image" content="\/assets\/hf-studio-logo\.png" \/>/);
    assert.match(html, /<meta name="twitter:card" content="summary_large_image" \/>/);
    assert.match(html, /<meta name="twitter:title" content="HF Studio — Creative Workspace Platform" \/>/);
    assert.match(html, /<script type="application\/ld\+json">[\s\S]*"@type":"WebApplication"[\s\S]*"name":"HF Studio"/);
    assert.match(html, /<link rel="icon" type="image\/png" href="\/assets\/hf-studio-logo\.png" \/>/);
    // Separate HF Frame emblem is retained in the HF Frame showcase/preview
    assert.ok(html.includes('/assets/aistudio/Glossy_Gradient_Ribbon_Emblem_5668a563.png'), 'Landing page must display separate HF Frame logo inside HF Frame showcase');

    // Scoped landing assets loaded; workspace bundles & urlCleanup excluded
    assert.match(html, /href="\/static\/css\/landing\.css"/);
    assert.match(html, /src="\/static\/js\/pages\/landing\.js"/);
    assert.equal(html.includes('/static/css/site.css'), false, 'Landing page should not load workspace site.css');
    assert.equal(html.includes('/static/css/editor.css'), false, 'Landing page should not load editor.css');
    assert.equal(html.includes('/static/js/core/urlCleanup.js'), false, 'Landing page must omit urlCleanup.js');
    assert.equal(html.includes('/static/js/core/dropdownBootstrap.js'), false, 'Landing page must omit dropdownBootstrap.js');

    // Anchors & accessibility
    for (const anchor of ['showcase', 'capabilities', 'workflow', 'vision', 'architecture', 'deployment']) {
      assert.ok(html.includes(`id="${anchor}"`), `Expected anchor id="${anchor}" on landing page`);
    }
    assert.ok(html.includes('href="#showcase"'));
    assert.ok(html.includes('href="#capabilities"'));
    assert.ok(html.includes('href="#workflow"'));
    assert.ok(html.includes('href="#architecture"'));
    assert.match(html, /role="tablist"/);
    assert.match(html, /data-lp-menu-toggle/);
    assert.match(html, /id="lp-mobile-drawer"/);
    assert.match(html, /class="lp-skip-link"/);

    // Dynamic copyright year & zero public registration links
    const currentYear = String(new Date().getFullYear());
    assert.ok(html.includes(`&copy; ${currentYear} HF Studio`), 'Footer must display dynamic current year for HF Studio');
    assert.equal(html.includes('href="/register"'), false, 'Landing page must not link to /register');
    assert.ok(html.includes('href="/login"'), 'Landing page must link to /login');
    assert.ok(html.includes('href="/setup"'), 'Landing page shows /setup when no admin exists');

    // Verify all landing assets resolve with 200 OK
    for (const assetPath of [
      '/static/css/tokens.css',
      '/static/css/reset.css',
      '/static/css/typography.css',
      '/static/css/landing.css',
      '/static/js/pages/landing.js',
      '/assets/hf-studio-logo.png',
      '/assets/aistudio/Glossy_Gradient_Ribbon_Emblem_5668a563.png',
    ]) {
      const assetRes = await fetch(`${baseUrl}${assetPath}`);
      assert.equal(assetRes.status, 200, `Expected 200 OK for ${assetPath}`);
    }

    // Verify /login and /register & auth gates remain intact
    const loginRes = await fetch(`${baseUrl}/login`);
    assert.equal(loginRes.status, 200);
    const loginHtml = await loginRes.text();
    assert.match(loginHtml, /\/static\/css\/site\.css/, 'Auth pages must continue loading site.css');
    assert.equal(loginHtml.includes('/static/css/landing.css'), false, 'Auth pages must not load landing.css');
    assert.equal((await fetch(`${baseUrl}/register`)).status, 404);
    assert.equal((await fetch(`${baseUrl}/files`, { redirect: 'manual' })).status, 302);
    assert.equal((await fetch(`${baseUrl}/admin`, { redirect: 'manual' })).status, 302);
  });
});

test('Stage 10.11 Routing & RBAC: post-setup guest hides /setup CTA, authenticated GET / redirects to workspace', async () => {
  await withIsolatedServer(async ({ baseUrl }) => {
    const adminClient = await bootstrapAdminClient(baseUrl);

    // Guest after admin bootstrap sees Log In CTA only (no /setup link)
    const guestRes = await fetch(`${baseUrl}/`, { redirect: 'manual' });
    assert.equal(guestRes.status, 200);
    const guestHtml = await guestRes.text();
    assert.ok(guestHtml.includes('href="/login"'));
    assert.equal(guestHtml.includes('href="/setup"'), false, 'Guest landing must hide /setup after admin exists');

    // Authenticated admin hitting GET / redirects to /files/recent#
    const authRoot = await adminClient.request('/', { redirect: 'manual' });
    assert.equal(authRoot.status, 302);
    assert.equal(authRoot.headers.get('location'), '/files/recent#');

    // Admin still accesses /admin and workspace still loads site.css without landing.css
    const { res: adminRes, text: adminHtml } = await adminClient.getHtml('/admin');
    assert.equal(adminRes.status, 200);
    assert.match(adminHtml, /\/static\/css\/site\.css/);
    assert.equal(adminHtml.includes('/static/css/landing.css'), false);

    const { res: filesRes, text: filesHtml } = await adminClient.getHtml('/files');
    assert.equal(filesRes.status, 200);
    assert.match(filesHtml, /\/static\/css\/site\.css/);
    assert.equal(filesHtml.includes('/static/css/landing.css'), false);

    // Non-admin user cannot access /admin
    await adminClient.getHtml('/admin/users/create');
    const createRes = await adminClient.postForm('/admin/users/create', {
      username: 'designer1',
      email: 'designer1@hf-fig.local',
      displayName: 'Designer One',
      role: 'user',
    });
    assert.equal(createRes.status, 201);
    const createHtml = await createRes.text();
    const tempPwMatch = createHtml.match(/class="secret-reveal-value"[^>]*>([^<]+)</);
    assert.ok(tempPwMatch, 'Expected temporary password in create response');
    const tempPassword = tempPwMatch[1].trim().replace(/&amp;/g, '&');

    const userClient = new TestHttpClient(baseUrl);
    await userClient.refreshCsrf('/login');
    const userLogin = await userClient.postForm('/login', {
      identifier: 'designer1',
      password: tempPassword,
    });
    assert.equal(userLogin.status, 302);
    assert.match(userLogin.headers.get('location') || '', /^\/files\/settings\?forcePasswordChange=1/);

    // Complete mandatory password change
    await userClient.getHtml('/files/settings?forcePasswordChange=1');
    const pwChange = await userClient.postForm('/files/settings/password', {
      currentPassword: tempPassword,
      newPassword: 'NewUserPass123!',
      confirmPassword: 'NewUserPass123!',
    });
    assert.equal(pwChange.status, 200);

    // Regular user GET / redirects to /files/recent# and GET /admin is 403
    const userRoot = await userClient.request('/', { redirect: 'manual' });
    assert.equal(userRoot.status, 302);
    assert.equal(userRoot.headers.get('location'), '/files/recent#');
    const userAdmin = await userClient.request('/admin', { redirect: 'manual' });
    assert.equal(userAdmin.status, 403);
  });
});

test('Stage 10.11 CSS Isolation: site.css removes obsolete .landing-* selectors and landing.css respects reduced motion', () => {
  const siteCss = fs.readFileSync(path.join(ROOT_DIR, 'apps/web/public/css/site.css'), 'utf8');
  assert.equal(/\.landing-[a-z0-9_-]+\s*[{,]/i.test(siteCss), false, 'site.css should not retain obsolete .landing-* rules');

  const landingCss = fs.readFileSync(path.join(ROOT_DIR, 'apps/web/public/css/landing.css'), 'utf8');
  assert.match(landingCss, /@media\s*\(prefers-reduced-motion:\s*reduce\)/);
  assert.match(landingCss, /overflow-x:\s*clip/);

  const landingJs = fs.readFileSync(path.join(ROOT_DIR, 'apps/web/public/js/pages/landing.js'), 'utf8');
  assert.match(landingJs, /initMobileMenu/);
  assert.match(landingJs, /initShowcaseTabs/);
  assert.match(landingJs, /prefersReducedMotion/);
});
