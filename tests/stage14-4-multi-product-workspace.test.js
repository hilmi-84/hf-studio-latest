import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {
  DEFAULT_PRODUCT_ID,
  HF_STUDIO_BRAND,
  STUDIO_PRODUCTS,
  getProductById,
  isProductAvailable,
  isValidProductId,
  normalizeProductId,
  parseExplicitProductId,
} from '../packages/shared/src/products.js';
import { getDatabase } from '../apps/server/src/database/client.js';
import { sanitizeWorkspaceReturnUrl } from '../apps/server/src/middleware/auth.js';
import {
  resolveProjectProduct,
  saveProjectDocument,
} from '../apps/server/src/services/projectService.js';
import {
  TestHttpClient,
  bootstrapAdminClient,
  withIsolatedServer,
} from './helpers/testServer.js';

async function provisionStandardUser(adminClient, baseUrl, {
  username,
  email,
  displayName,
  password,
}) {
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

const STUDIO_LOGO = '/assets/hf-studio-logo.png';
const FRAME_LOGO = '/assets/aistudio/Glossy_Gradient_Ribbon_Emblem_5668a563.png';

test('Stage 14.4 unit: shared product registry defines hierarchy, separate logos, and safe normalization', () => {
  assert.equal(HF_STUDIO_BRAND.name, 'HF Studio');
  assert.equal(HF_STUDIO_BRAND.logoUrl, STUDIO_LOGO);
  assert.equal(DEFAULT_PRODUCT_ID, 'frame');

  const ids = STUDIO_PRODUCTS.map((p) => p.id);
  assert.deepEqual(ids, ['frame', 'cut', 'deck', 'sketch', 'doc']);

  const frame = getProductById('frame');
  assert.equal(frame.name, 'HF Frame');
  assert.equal(frame.status, 'available');
  assert.equal(frame.isAvailable, true);
  assert.equal(frame.workspaceUrl, '/files/frame/');
  assert.equal(frame.logoUrl, FRAME_LOGO);
  assert.notEqual(frame.logoUrl, HF_STUDIO_BRAND.logoUrl, 'HF Studio and HF Frame must never share the same logo asset');

  for (const id of ['cut', 'deck', 'sketch', 'doc']) {
    const prod = getProductById(id);
    assert.equal(prod.status, 'coming_soon');
    assert.equal(prod.isAvailable, false);
    assert.equal(isProductAvailable(id), false);
    assert.equal(prod.workspaceUrl, `/files/${id}/`);
  }

  assert.equal(isValidProductId('frame'), true);
  assert.equal(isValidProductId('DECK'), true);
  assert.equal(isValidProductId('unknown'), false);
  assert.equal(parseExplicitProductId(''), null);
  assert.equal(parseExplicitProductId('bogus'), null);
  assert.equal(parseExplicitProductId('Sketch'), 'sketch');
  assert.equal(normalizeProductId(undefined), 'frame');
  assert.equal(normalizeProductId('invalid'), 'frame');
  assert.equal(normalizeProductId('cut'), 'cut');

  assert.equal(resolveProjectProduct('{}'), 'frame');
  assert.equal(resolveProjectProduct('{"folder":"Drafts"}'), 'frame');
  assert.equal(resolveProjectProduct('{"product":"deck"}'), 'deck');
  assert.equal(resolveProjectProduct('{"product":"invalid"}'), 'frame');
});

test('Stage 14.4 unit: sanitizeWorkspaceReturnUrl allows product workspace routes and blocks editor/external URLs', () => {
  assert.equal(sanitizeWorkspaceReturnUrl('/files'), '/files');
  assert.equal(sanitizeWorkspaceReturnUrl('/files/frame'), '/files/frame');
  assert.equal(sanitizeWorkspaceReturnUrl('/files/frame/'), '/files/frame/');
  assert.equal(sanitizeWorkspaceReturnUrl('/files/frame/?layout=list&sort=name-desc'), '/files/frame/?layout=list&sort=name-desc');
  assert.equal(sanitizeWorkspaceReturnUrl('/files/cut/'), '/files/cut/');
  assert.equal(sanitizeWorkspaceReturnUrl('/files/deck/'), '/files/deck/');
  assert.equal(sanitizeWorkspaceReturnUrl('/files/sketch/'), '/files/sketch/');
  assert.equal(sanitizeWorkspaceReturnUrl('/files/doc/'), '/files/doc/');

  // Must still reject editor routes & external origins
  const uuid = '11111111-2222-4333-8444-555555555555';
  assert.equal(sanitizeWorkspaceReturnUrl(`/files/frame/${uuid}`, '/files'), '/files');
  assert.equal(sanitizeWorkspaceReturnUrl('https://evil.example/files/frame/', '/files'), '/files');
  assert.equal(sanitizeWorkspaceReturnUrl('//evil.example/files', '/files'), '/files');
});

test('Stage 14.4 unit: modified EJS templates contain zero inline style= or on*= attributes', () => {
  const templates = [
    'apps/web/views/pages/files.ejs',
    'apps/web/views/partials/workspace-sidebar.ejs',
    'apps/web/views/pages/settings.ejs',
  ];
  for (const rel of templates) {
    const content = fs.readFileSync(path.resolve(rel), 'utf8');
    assert.doesNotMatch(content, /\bstyle\s*=/i, `${rel} must not contain inline style=`);
    assert.doesNotMatch(content, /\bon[a-z]+\s*=/i, `${rel} must not contain inline event handler on*=`);
  }
});

test('Stage 14.4 integration: unified /files hub, /files/frame/, Coming Soon routes, product identity, filtering, ownership, and redirects', async () => {
  await withIsolatedServer(async ({ baseUrl }) => {
    const admin = await bootstrapAdminClient(baseUrl, {
      username: 'studioadmin',
      email: 'admin@hf-studio.local',
      displayName: 'Studio Admin',
      password: 'AdminPassword123!',
    });

    const alice = await provisionStandardUser(admin, baseUrl, {
      username: 'alice',
      email: 'alice@hf-studio.local',
      displayName: 'Alice Designer',
      password: 'AlicePassword123!',
    });
    const bob = await provisionStandardUser(admin, baseUrl, {
      username: 'bob',
      email: 'bob@hf-studio.local',
      displayName: 'Bob Creator',
      password: 'BobPassword123!',
    });

    // 1. Create folder + HF Frame projects (including misleading names to prove NO title-based classification)
    const folderRes = await alice.apiJson('/api/folders', {
      method: 'POST',
      json: { name: 'Brand Systems' },
    });
    assert.equal(folderRes.res.status, 201);
    const folderId = folderRes.data.folder.id;

    const pTitleTrapRes = await alice.apiJson('/api/projects', {
      method: 'POST',
      json: { title: 'HF Cut Deck Doc Sketch Reel', folderId, template: 'blank' },
    });
    assert.equal(pTitleTrapRes.res.status, 201);
    const pTitleTrap = pTitleTrapRes.data.project;
    assert.equal(pTitleTrap.product, 'frame');
    assert.equal(pTitleTrap.productName, 'HF Frame');
    assert.equal(pTitleTrap.productLogoUrl, FRAME_LOGO);

    const pPostNew = await alice.postForm('/files/new', {
      title: 'Frame Web Kit',
      product: 'frame',
      folderId: '',
    });
    assert.equal(pPostNew.status, 302);
    const frameLocation = pPostNew.headers.get('location') || '';
    assert.match(frameLocation, /^\/files\/frame\/[0-9a-f-]{36}$/);
    const frameUuid = frameLocation.split('/').pop();

    const pBobRes = await bob.apiJson('/api/projects', {
      method: 'POST',
      json: { title: 'Bob Private Frame' },
    });
    assert.equal(pBobRes.res.status, 201);
    const pBob = pBobRes.data.project;

    // 2. Simulate legacy record without metadata_json.product AND a non-Frame record for strict filter isolation test
    const { sqlite } = getDatabase();
    sqlite
      .prepare('UPDATE documents SET metadata_json = ? WHERE id = ?')
      .run(JSON.stringify({ folder: 'Brand Systems' }), pTitleTrap.id);

    const fakeDeckId = 'doc_aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee';
    const now = Date.now();
    sqlite
      .prepare(
        `INSERT INTO documents (
          id, user_id, folder_id, slug, title, status, schema_version,
          active_page_id, metadata_json, revision, thumbnail_path,
          is_trashed, trashed_at, last_opened_at, created_at, updated_at
        ) VALUES (?, ?, NULL, ?, ?, 'draft', 1, NULL, ?, 1, NULL, 0, NULL, NULL, ?, ?)`,
      )
      .run(fakeDeckId, pTitleTrap.userId, fakeDeckId, 'Quarterly Deck Record', JSON.stringify({ product: 'deck' }), now, now);

    // 3. Reject invalid product and Coming Soon product on creation
    const invalidCreate = await alice.apiJson('/api/projects', {
      method: 'POST',
      json: { title: 'Bad', product: 'not-a-product' },
    });
    assert.equal(invalidCreate.res.status, 400);
    assert.equal(invalidCreate.data.code, 'INVALID_PRODUCT');

    for (const soonId of ['cut', 'deck', 'sketch', 'doc']) {
      const soonCreate = await alice.apiJson('/api/projects', {
        method: 'POST',
        json: { title: 'Should Fail', product: soonId },
      });
      assert.equal(soonCreate.res.status, 400);
      assert.equal(soonCreate.data.code, 'PRODUCT_NOT_AVAILABLE');
    }

    // 4. Reject invalid product query on /api/projects
    const invalidQuery = await alice.apiJson('/api/projects?product=invalid_x');
    assert.equal(invalidQuery.res.status, 400);
    assert.equal(invalidQuery.data.code, 'INVALID_PRODUCT');

    // 5. Legacy project resolves to 'frame' (never misclassified by title) & filtering excludes non-Frame from /files/frame/
    const allApi = await alice.apiJson('/api/projects?view=all');
    assert.equal(allApi.res.status, 200);
    assert.equal(allApi.data.projects.length, 3);
    const legacyFromApi = allApi.data.projects.find((p) => p.id === pTitleTrap.id);
    assert.equal(legacyFromApi.product, 'frame');
    assert.equal(legacyFromApi.productName, 'HF Frame');
    assert.ok(!allApi.data.projects.some((p) => p.id === pBob.id), 'Cross-user project must not leak');

    const frameApi = await alice.apiJson('/api/projects?view=all&product=frame');
    assert.equal(frameApi.res.status, 200);
    assert.equal(frameApi.data.projects.length, 2);
    assert.ok(frameApi.data.projects.every((p) => p.product === 'frame'));
    assert.ok(!frameApi.data.projects.some((p) => p.id === fakeDeckId), 'Non-Frame record must be excluded from product=frame');

    const deckApi = await alice.apiJson('/api/projects?view=all&product=deck');
    assert.equal(deckApi.res.status, 200);
    assert.deepEqual(deckApi.data.projects.map((p) => p.id), [fakeDeckId]);

    // 6. Autosave cannot overwrite or strip metadata_json.product
    const fetched = await alice.apiJson(`/api/projects/${pTitleTrap.id}`);
    assert.equal(fetched.res.status, 200);
    const spoofedSnapshot = structuredClone(fetched.data.document);
    spoofedSnapshot.document.metadata = { ...(spoofedSnapshot.document.metadata || {}), product: 'cut' };
    saveProjectDocument({
      userId: pTitleTrap.userId,
      id: pTitleTrap.id,
      expectedRevision: fetched.data.project.revision,
      snapshot: spoofedSnapshot,
    });
    const afterSaveRow = sqlite.prepare('SELECT metadata_json FROM documents WHERE id = ?').get(pTitleTrap.id);
    assert.equal(JSON.parse(afterSaveRow.metadata_json).product, 'frame');

    // 7. Duplication preserves product identity explicitly
    const dupRes = await alice.apiJson(`/api/projects/${pTitleTrap.id}/duplicate`, {
      method: 'POST',
    });
    assert.equal(dupRes.res.status, 201);
    assert.equal(dupRes.data.project.product, 'frame');
    const dupRow = sqlite.prepare('SELECT metadata_json FROM documents WHERE id = ?').get(dupRes.data.project.id);
    assert.equal(JSON.parse(dupRow.metadata_json).product, 'frame');

    // 8. Unified /files hub HTML assertions (grid & list)
    const filesGrid = await alice.getHtml('/files');
    assert.equal(filesGrid.res.status, 200);
    assert.ok(filesGrid.text.includes('All Projects'));
    assert.ok(filesGrid.text.includes(STUDIO_LOGO), 'Sidebar top brand must use HF Studio logo');
    assert.ok(filesGrid.text.includes(FRAME_LOGO), 'Cards must use actual HF Frame logo');
    assert.ok(!filesGrid.text.includes('ws-product-filter-bar'), 'Stage 14.6 replaced horizontal product filter bar with dropdown');
    assert.ok(filesGrid.text.includes('data-dropdown-id="workspace-product-filter"'), 'Unified /files must show Product Filter dropdown');
    assert.ok(!filesGrid.text.includes('aria-label="Products"'), 'Stage 14.5 removed Products navigation group from sidebar');
    assert.ok(filesGrid.text.includes('HF Cut Deck Doc Sketch Reel'));
    assert.ok(filesGrid.text.includes('Quarterly Deck Record'));
    assert.ok(!filesGrid.text.includes('Bob Private Frame'));

    const filesList = await alice.getHtml('/files?layout=list');
    assert.equal(filesList.res.status, 200);
    assert.ok(filesList.text.includes('<td>HF Frame</td>'));
    assert.ok(filesList.text.includes('<td>HF Deck</td>'));
    assert.ok(filesList.text.includes(FRAME_LOGO));

    // 9. /files/frame/ & /files/frame coexist cleanly with /files/frame/:uuid
    for (const framePath of ['/files/frame/', '/files/frame']) {
      const framePage = await alice.getHtml(framePath);
      assert.equal(framePage.res.status, 200);
      assert.ok(framePage.text.includes('HF Frame'));
      assert.ok(framePage.text.includes(FRAME_LOGO));
      assert.ok(framePage.text.includes('Frame Web Kit'));
      assert.ok(framePage.text.includes('HF Cut Deck Doc Sketch Reel'));
      assert.ok(!framePage.text.includes('Quarterly Deck Record'), 'Non-Frame record must NOT appear in /files/frame/');
      assert.ok(!framePage.text.includes('Bob Private Frame'));
      assert.ok(framePage.text.includes('name="product" value="frame"'));
      assert.ok(!framePage.text.includes('ws-product-filter-bar'), 'Dedicated /files/frame/ route omits hub filter bar');
      assert.ok(!framePage.text.includes('data-dropdown-id="workspace-product-filter"'), 'Dedicated /files/frame/ route omits hub product filter dropdown');
    }

    const editorPage = await alice.getHtml(`/files/frame/${frameUuid}`);
    assert.equal(editorPage.res.status, 200);
    assert.ok(editorPage.text.includes('hf-frame-project-meta'));
    assert.ok(editorPage.text.includes('"product":"frame"'));

    // 10. Legacy redirects stay intact
    const designRedirect = await fetch(`${baseUrl}/files/design/${frameUuid}`, {
      redirect: 'manual',
      headers: { Cookie: alice._cookieHeader() },
    });
    assert.equal(designRedirect.status, 302);
    assert.equal(designRedirect.headers.get('location'), `/files/frame/${frameUuid}#`);

    const projectRedirect = await fetch(`${baseUrl}/files/project/doc_${frameUuid}`, {
      redirect: 'manual',
      headers: { Cookie: alice._cookieHeader() },
    });
    assert.equal(projectRedirect.status, 302);
    assert.equal(projectRedirect.headers.get('location'), `/files/frame/${frameUuid}#`);

    // 11. Honest Coming Soon dedicated product routes — zero fake editor/creation controls
    for (const soonId of ['cut', 'deck', 'sketch', 'doc']) {
      const prod = getProductById(soonId);
      for (const routeUrl of [`/files/${soonId}/`, `/files/${soonId}`]) {
        const resPage = await alice.getHtml(routeUrl);
        assert.equal(resPage.res.status, 200, `${routeUrl} must return 200`);
        const mainStart = resPage.text.indexOf('<main class="ws-main"');
        const mainEnd = resPage.text.indexOf('</main>');
        const mainHtml = mainStart >= 0 && mainEnd > mainStart
          ? resPage.text.slice(mainStart, mainEnd + '</main>'.length)
          : resPage.text;
        assert.ok(mainHtml.includes('data-ws-coming-soon-panel'), `${routeUrl} must render honest Coming Soon panel`);
        assert.ok(mainHtml.includes(`${prod.name} is not available yet`));
        assert.ok(!mainHtml.includes('data-dropdown-id="workspace-create"'), `${routeUrl} must not show + Create dropdown`);
        assert.ok(!mainHtml.includes('+ New Project'), `${routeUrl} must not show + New Project`);
        assert.ok(!mainHtml.includes('data-open-modal="create-folder"'), `${routeUrl} main header must not encourage fake creation`);
        assert.ok(!mainHtml.includes('data-ws-layout-option="grid"'), `${routeUrl} must hide layout switch on Coming Soon`);
        assert.ok(!mainHtml.includes('data-dropdown-id="workspace-sort"'), `${routeUrl} must hide sort dropdown on Coming Soon`);
        assert.ok(!mainHtml.includes('Quarterly Deck Record'), `${routeUrl} must not fake-list projects as active editors`);
      }

      // Stage 14.6: /files?product=<soonId> remains filterable on the hub while preserving Coming Soon creation guard
      const hubFilterPage = await alice.getHtml(`/files?product=${soonId}&layout=grid&sort=name-asc`);
      assert.equal(hubFilterPage.res.status, 200, `/files?product=${soonId} must return 200`);
      const mainStart = hubFilterPage.text.indexOf('<main class="ws-main"');
      const mainEnd = hubFilterPage.text.indexOf('</main>');
      const hubMainHtml = mainStart >= 0 && mainEnd > mainStart
        ? hubFilterPage.text.slice(mainStart, mainEnd + '</main>'.length)
        : hubFilterPage.text;
      assert.ok(hubMainHtml.includes('data-dropdown-id="workspace-product-filter"'), `/files?product=${soonId} keeps Product Filter dropdown`);
      assert.ok(hubMainHtml.includes('data-dropdown-id="workspace-sort"'), `/files?product=${soonId} keeps sort dropdown`);
      assert.ok(hubMainHtml.includes('data-ws-layout-option="grid"'), `/files?product=${soonId} keeps layout switch`);
      assert.ok(!hubMainHtml.includes('Create First Project'), `/files?product=${soonId} must not offer HF Frame creation button in empty state`);
      if (soonId === 'deck') {
        assert.ok(hubMainHtml.includes('Quarterly Deck Record'), 'Hub filter product=deck surfaces matching real deck record');
      } else {
        assert.ok(!hubMainHtml.includes('Quarterly Deck Record'), `Hub filter product=${soonId} excludes deck record`);
        assert.ok(!hubMainHtml.includes('Frame Web Kit'), `Hub filter product=${soonId} excludes frame record`);
      }
    }
  });
});
