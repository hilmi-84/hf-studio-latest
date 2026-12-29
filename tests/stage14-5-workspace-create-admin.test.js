import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import {
  TestHttpClient,
  bootstrapAdminClient,
  withIsolatedServer,
} from './helpers/testServer.js';
import {
  initDropdowns,
  closeActiveDropdownOverlay,
} from '../apps/web/public/js/components/dropdown.js';

const STUDIO_LOGO = '/assets/hf-studio-logo.png';
const FRAME_LOGO = '/assets/aistudio/Glossy_Gradient_Ribbon_Emblem_5668a563.png';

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
  assert.ok(start >= 0 && end > start, 'Expected .ws-sidebar element');
  return html.slice(start, end + '</aside>'.length);
}

function extractMain(html) {
  const start = html.indexOf('<main class="ws-main"');
  const end = html.indexOf('</main>', start);
  assert.ok(start >= 0 && end > start, 'Expected .ws-main element');
  return html.slice(start, end + '</main>'.length);
}

function extractCreateDropdown(html) {
  const start = html.indexOf('data-dropdown-id="workspace-create"');
  assert.ok(start >= 0, 'Expected workspace-create dropdown');
  const menuStart = html.indexOf('id="dropdown-menu-workspace-create"', start);
  assert.ok(menuStart >= 0, 'Expected workspace-create menu');
  const menuEnd = html.indexOf('</div>', html.indexOf('data-menu-action="create-folder"', menuStart));
  assert.ok(menuEnd > menuStart, 'Expected closing div after Folder item');
  return html.slice(start, menuEnd + '</div>'.length);
}

test('Stage 14.5 sidebar removes only Products while keeping Workspace nav and Folders tree intact', async () => {
  await withIsolatedServer(async ({ baseUrl }) => {
    const admin = await bootstrapAdminClient(baseUrl);
    const alice = await provisionStandardUser(admin, baseUrl, {
      username: 'alice145',
      email: 'alice145@example.com',
      displayName: 'Alice 145',
      password: 'Password145!',
    });

    const folderRes = await alice.apiJson('/api/folders', {
      method: 'POST',
      json: { name: 'Studio Folder 145' },
    });
    assert.equal(folderRes.res.status, 201);
    const folderId = folderRes.data.folder.id;
    const folderUrlId = folderId.replace(/^fld_/, '');

    const views = [
      { url: '/files', activeHref: '/files', activeLabel: 'All Projects' },
      { url: '/files/recent', activeHref: '/files/recent', activeLabel: 'Recent' },
      { url: '/files/trash', activeHref: '/files/trash', activeLabel: 'Trash' },
      { url: '/files/frame/', activeHref: null, activeLabel: null },
      { url: '/files/cut/', activeHref: null, activeLabel: null },
      { url: `/files/folder/${folderUrlId}`, activeHref: null, activeLabel: null },
    ];

    for (const v of views) {
      const { res, text: html } = await alice.getHtml(v.url);
      assert.equal(res.status, 200, `${v.url} must return 200`);
      const sidebar = extractSidebar(html);

      // Products section fully removed
      assert.ok(!sidebar.includes('aria-label="Products"'), `${v.url} sidebar must not include Products nav`);
      assert.ok(!sidebar.includes('data-nav-product='), `${v.url} sidebar must not include product nav links`);
      assert.ok(!sidebar.includes('>Products<'), `${v.url} sidebar must not show Products heading`);

      // Workspace views preserved
      assert.ok(sidebar.includes('aria-label="Workspace views"'), `${v.url} sidebar must keep Workspace views`);
      assert.ok(sidebar.includes('href="/files"'), `${v.url} sidebar must link All Projects`);
      assert.ok(sidebar.includes('All Projects'), `${v.url} sidebar must label All Projects`);
      assert.ok(sidebar.includes('href="/files/recent"'), `${v.url} sidebar must link Recent`);
      assert.ok(sidebar.includes('Recent'), `${v.url} sidebar must label Recent`);
      assert.ok(sidebar.includes('href="/files/trash"'), `${v.url} sidebar must link Trash`);
      assert.ok(sidebar.includes('Trash'), `${v.url} sidebar must label Trash`);

      // Folders section preserved
      assert.ok(sidebar.includes('>Folders<'), `${v.url} sidebar must keep Folders heading`);
      assert.ok(sidebar.includes('Studio Folder 145'), `${v.url} sidebar must render created folder in tree`);
      assert.ok(sidebar.includes('data-open-modal="create-folder"'), `${v.url} sidebar must keep + New folder control`);

      if (v.activeHref) {
        const activeMatch = [...sidebar.matchAll(/<a[^>]*aria-current="page"[^>]*>([\s\S]*?)<\/a>/g)];
        assert.equal(activeMatch.length, 1, `${v.url} must mark exactly one active nav item`);
        assert.ok(activeMatch[0][0].includes(`href="${v.activeHref}"`));
        assert.ok(activeMatch[0][1].includes(v.activeLabel));
      }
    }
  });
});

test('Stage 14.5 unified + Create dropdown replaces separate header buttons with exact ordered items and zero fake Import', async () => {
  await withIsolatedServer(async ({ baseUrl }) => {
    const admin = await bootstrapAdminClient(baseUrl);
    const alice = await provisionStandardUser(admin, baseUrl, {
      username: 'creator145',
      email: 'creator145@example.com',
      displayName: 'Creator 145',
      password: 'Password145!',
    });

    const folderRes = await alice.apiJson('/api/folders', {
      method: 'POST',
      json: { name: 'Target Folder 145' },
    });
    assert.equal(folderRes.res.status, 201);
    const folderId = folderRes.data.folder.id;
    const folderUrlId = folderId.replace(/^fld_/, '');

    for (const url of ['/files', '/files/frame/', `/files/folder/${folderUrlId}`]) {
      const { res, text: html } = await alice.getHtml(url);
      assert.equal(res.status, 200);
      const main = extractMain(html);
      const headerEnd = main.indexOf('</header>');
      const header = main.slice(0, headerEnd + '</header>'.length);

      // No separate old buttons
      assert.ok(!header.includes('+ New Folder'), `${url} header must not contain separate + New Folder button`);
      assert.ok(!header.includes('+ New Project'), `${url} header must not contain separate + New Project button`);

      // Exactly one unified + Create dropdown trigger
      const triggerCount = (header.match(/data-menu-trigger="workspace-create"/g) || []).length;
      assert.equal(triggerCount, 1, `${url} header must have exactly one + Create trigger`);
      assert.ok(header.includes('ws-create-trigger-plus'), `${url} trigger must have left plus icon`);
      assert.ok(header.includes('ws-create-trigger-chevron'), `${url} trigger must have right chevron icon`);
      assert.ok(header.includes('>Create<'), `${url} trigger must display Create label`);

      const createHtml = extractCreateDropdown(header);

      // Exact item order: HF Frame, HF Cut, HF Deck, HF Sketch, HF Doc, separator, Folder
      const positions = [
        createHtml.indexOf('data-create-product="frame"'),
        createHtml.indexOf('data-create-product="cut"'),
        createHtml.indexOf('data-create-product="deck"'),
        createHtml.indexOf('data-create-product="sketch"'),
        createHtml.indexOf('data-create-product="doc"'),
        createHtml.indexOf('role="separator"'),
        createHtml.indexOf('data-menu-action="create-folder"'),
      ];
      for (let i = 0; i < positions.length; i += 1) {
        assert.ok(positions[i] >= 0, `${url} Create menu missing item index ${i}`);
        if (i > 0) {
          assert.ok(positions[i] > positions[i - 1], `${url} Create menu item order mismatch at index ${i}`);
        }
      }

      // HF Frame uses actual HF Frame logo and posts to /files/new with product=frame and active folderId
      assert.ok(createHtml.includes(FRAME_LOGO), `${url} HF Frame item must use actual HF Frame logo`);
      assert.ok(!createHtml.includes(STUDIO_LOGO), `${url} HF Frame item must not use HF Studio umbrella logo`);
      assert.ok(createHtml.includes('action="/files/new"'), `${url} HF Frame must submit to /files/new`);
      assert.ok(createHtml.includes('name="product" value="frame"'), `${url} HF Frame must post product=frame`);
      assert.ok(createHtml.includes('data-idempotency-input'), `${url} HF Frame must retain idempotencyKey input`);
      const expectedFolderValue = url.includes(folderUrlId) ? folderId : '';
      assert.ok(
        createHtml.includes(`name="folderId" value="${expectedFolderValue}"`),
        `${url} HF Frame must keep active folderId`,
      );
      assert.ok(
        createHtml.includes(`data-parent-id="${expectedFolderValue}"`),
        `${url} Folder item must keep active parentId`,
      );

      // Coming soon items truly disabled
      for (const soonId of ['cut', 'deck', 'sketch', 'doc']) {
        const btnMatch = createHtml.match(new RegExp(`<button[^>]*data-create-product="${soonId}"[^>]*>`));
        assert.ok(btnMatch, `${url} missing button for ${soonId}`);
        assert.ok(btnMatch[0].includes('disabled'), `${url} ${soonId} must be disabled`);
        assert.ok(btnMatch[0].includes('aria-disabled="true"'), `${url} ${soonId} must set aria-disabled="true"`);
      }
      assert.equal((createHtml.match(/Coming Soon/g) || []).length, 4, `${url} must show Coming Soon on all 4 future products`);

      // No fake Import button
      assert.ok(!/Import/i.test(createHtml), `${url} Create menu must omit Import when not implemented`);
    }

    // Trash & Coming Soon routes must NOT show + Create dropdown
    for (const noCreateUrl of ['/files/trash', '/files/cut/', '/files/deck/', '/files/sketch/', '/files/doc/']) {
      const { res, text: html } = await alice.getHtml(noCreateUrl);
      assert.equal(res.status, 200);
      const main = extractMain(html);
      assert.ok(!main.includes('data-dropdown-id="workspace-create"'), `${noCreateUrl} must hide + Create`);
    }

    // Backend creation validation remains strictly enforced
    const invalidProd = await alice.apiJson('/api/projects', {
      method: 'POST',
      json: { title: 'Bad Product', product: 'unknown' },
    });
    assert.equal(invalidProd.res.status, 400);
    assert.equal(invalidProd.data.code, 'INVALID_PRODUCT');

    for (const soonId of ['cut', 'deck', 'sketch', 'doc']) {
      const soonRes = await alice.apiJson('/api/projects', {
        method: 'POST',
        json: { title: `Attempt ${soonId}`, product: soonId },
      });
      assert.equal(soonRes.res.status, 400);
      assert.equal(soonRes.data.code, 'PRODUCT_NOT_AVAILABLE');
    }
  });
});

test('Stage 14.5 + Create dropdown controller handles open/close, outside click, Escape focus restore, keyboard navigation, and disabled item skipping', () => {
  const prevDoc = globalThis.document;
  const prevWin = globalThis.window;

  function makeEvent(type, props = {}) {
    let defaultPrevented = false;
    let propagationStopped = false;
    return {
      type,
      detail: 1,
      button: 0,
      ...props,
      get defaultPrevented() { return defaultPrevented; },
      get propagationStopped() { return propagationStopped; },
      preventDefault() { defaultPrevented = true; },
      stopPropagation() { propagationStopped = true; },
    };
  }

  function makeElement(tagName, attrs = {}) {
    const listeners = new Map();
    const classes = new Set((attrs.className || '').split(/\s+/).filter(Boolean));
    const el = {
      tagName: tagName.toUpperCase(),
      type: attrs.type || 'button',
      hidden: Boolean(attrs.hidden),
      disabled: Boolean(attrs.disabled),
      dataset: { ...(attrs.dataset || {}) },
      style: {},
      form: attrs.form || null,
      attributes: new Map(),
      children: [],
      parentNode: null,
      focused: false,
      classList: {
        add: (...names) => names.forEach((n) => classes.add(n)),
        remove: (...names) => names.forEach((n) => classes.delete(n)),
        contains: (n) => classes.has(n),
      },
      setAttribute(k, v) { this.attributes.set(k, String(v)); },
      getAttribute(k) { return this.attributes.has(k) ? this.attributes.get(k) : null; },
      removeAttribute(k) { this.attributes.delete(k); },
      addEventListener(type, fn) {
        if (!listeners.has(type)) listeners.set(type, []);
        listeners.get(type).push(fn);
      },
      removeEventListener(type, fn) {
        const list = listeners.get(type) || [];
        listeners.set(type, list.filter((x) => x !== fn));
      },
      dispatch(ev) {
        ev.target = ev.target || el;
        for (const fn of [...(listeners.get(ev.type) || [])]) fn(ev);
        if (!ev.propagationStopped && el.parentNode) el.parentNode.dispatch(ev);
      },
      focus() {
        document.activeElement = el;
        el.focused = true;
      },
      contains(target) {
        if (target === el) return true;
        return el.children.some((c) => c.contains(target));
      },
      closest(selector) {
        let cur = el;
        while (cur) {
          if (selector === '[role="menuitem"]' && cur.getAttribute?.('role') === 'menuitem') return cur;
          cur = cur.parentNode;
        }
        return null;
      },
      getBoundingClientRect() {
        return { left: 900, right: 1020, top: 20, bottom: 54, width: 120, height: 34 };
      },
    };
    if (attrs.role) el.setAttribute('role', attrs.role);
    if (attrs.ariaDisabled) el.setAttribute('aria-disabled', attrs.ariaDisabled);
    return el;
  }

  const docListeners = new Map();
  const winListeners = new Map();
  const root = makeElement('div', { dataset: { component: 'dropdown', dropdownId: 'workspace-create', dropdownAlign: 'right' } });
  const trigger = makeElement('button', { dataset: { menuTrigger: 'workspace-create' } });
  const menu = makeElement('div', { hidden: true, role: 'menu', dataset: { dropdownMenu: 'workspace-create' } });
  const formStub = { submitCount: 0 };
  const frameItem = makeElement('button', { type: 'submit', role: 'menuitem', form: formStub, dataset: { createProduct: 'frame' } });
  const cutItem = makeElement('button', { type: 'button', role: 'menuitem', disabled: true, ariaDisabled: 'true', dataset: { createProduct: 'cut' } });
  const deckItem = makeElement('button', { type: 'button', role: 'menuitem', disabled: true, ariaDisabled: 'true', dataset: { createProduct: 'deck' } });
  const folderItem = makeElement('button', { type: 'button', role: 'menuitem', dataset: { menuAction: 'create-folder', openModal: 'create-folder' } });

  const outsideEl = makeElement('div');
  menu.children = [frameItem, cutItem, deckItem, folderItem];
  for (const child of menu.children) child.parentNode = menu;
  root.children = [trigger, menu];
  trigger.parentNode = root;
  menu.parentNode = root;

  menu.querySelectorAll = (sel) => (sel === '[role="menuitem"]' ? menu.children : []);
  root.querySelector = (sel) => {
    if (sel === '[data-menu-trigger]') return trigger;
    if (sel === '[data-dropdown-menu]') return menu;
    return null;
  };
  root.querySelectorAll = (sel) => (sel === '[data-component="dropdown"]' ? [root] : []);

  const mockWindow = {
    innerWidth: 1280,
    innerHeight: 720,
    addEventListener(t, fn) {
      if (!winListeners.has(t)) winListeners.set(t, []);
      winListeners.get(t).push(fn);
    },
    removeEventListener(t, fn) {
      winListeners.set(t, (winListeners.get(t) || []).filter((x) => x !== fn));
    },
  };
  const mockDoc = {
    activeElement: trigger,
    querySelectorAll: (sel) => (sel === '[data-component="dropdown"]' ? [root] : []),
    addEventListener(t, fn) {
      if (!docListeners.has(t)) docListeners.set(t, []);
      docListeners.get(t).push(fn);
    },
    removeEventListener(t, fn) {
      docListeners.set(t, (docListeners.get(t) || []).filter((x) => x !== fn));
    },
    dispatchEvent: () => {},
  };

  globalThis.window = mockWindow;
  globalThis.document = mockDoc;

  const actions = [];
  const api = initDropdowns({
    root,
    onAction: (action) => actions.push(action),
  });

  try {
    // 1. Open on click
    trigger.dispatch(makeEvent('click', { detail: 1 }));
    assert.equal(menu.hidden, false);
    assert.equal(trigger.getAttribute('aria-expanded'), 'true');

    // 2. Outside click closes
    for (const fn of docListeners.get('pointerdown') || []) fn(makeEvent('pointerdown', { target: outsideEl }));
    assert.equal(menu.hidden, true);
    assert.equal(trigger.getAttribute('aria-expanded'), 'false');

    // 3. Keyboard ArrowDown opens & focuses first enabled item (HF Frame)
    trigger.dispatch(makeEvent('keydown', { key: 'ArrowDown' }));
    assert.equal(menu.hidden, false);
    assert.equal(mockDoc.activeElement, frameItem);

    // 4. ArrowDown skips disabled items (HF Cut, HF Deck) and lands on Folder
    menu.dispatch(makeEvent('keydown', { key: 'ArrowDown' }));
    assert.equal(mockDoc.activeElement, folderItem);

    // 5. Home jumps to HF Frame; End jumps to Folder
    menu.dispatch(makeEvent('keydown', { key: 'Home' }));
    assert.equal(mockDoc.activeElement, frameItem);
    menu.dispatch(makeEvent('keydown', { key: 'End' }));
    assert.equal(mockDoc.activeElement, folderItem);

    // 6. Escape closes and restores focus to trigger
    mockDoc.activeElement = folderItem;
    menu.dispatch(makeEvent('keydown', { key: 'Escape' }));
    assert.equal(menu.hidden, true);
    assert.equal(mockDoc.activeElement, trigger);

    // 7. Clicking disabled item keeps menu open and does nothing
    trigger.dispatch(makeEvent('click', { detail: 1 }));
    const disabledClick = makeEvent('click', { target: cutItem });
    cutItem.dispatch(disabledClick);
    assert.equal(disabledClick.defaultPrevented, true);
    assert.equal(menu.hidden, false);
    assert.equal(actions.length, 0);

    // 8. Clicking Folder closes menu and invokes onAction('create-folder')
    folderItem.dispatch(makeEvent('click', { target: folderItem }));
    assert.equal(menu.hidden, true);
    assert.deepEqual(actions, ['create-folder']);

    // 9. Clicking HF Frame closes menu without preventing form submit
    trigger.dispatch(makeEvent('click', { detail: 1 }));
    const frameClick = makeEvent('click', { target: frameItem });
    frameItem.dispatch(frameClick);
    assert.equal(frameClick.defaultPrevented, false);
    assert.equal(menu.hidden, true);

    closeActiveDropdownOverlay({ restoreFocus: false });
  } finally {
    api.destroy();
    globalThis.document = prevDoc;
    globalThis.window = prevWin;
  }
});

test('Stage 14.5 rebrands all /admin/* pages, titles, metadata, logo, and 403/404 pages to HF Studio while preserving RBAC', async () => {
  await withIsolatedServer(async ({ baseUrl }) => {
    const admin = await bootstrapAdminClient(baseUrl);
    const stdUser = await provisionStandardUser(admin, baseUrl, {
      username: 'member145',
      email: 'member145@example.com',
      displayName: 'Member 145',
      password: 'Password145!',
    });

    const { text: usersListHtml } = await admin.getHtml('/admin/users');
    const detailHref = [...usersListHtml.matchAll(/<tr[^>]*>[\s\S]*?<\/tr>/g)]
      .find((m) => m[0].includes('member145'))?.[0]
      ?.match(/href="(\/admin\/users\/[^"]+)"/)?.[1];
    assert.ok(detailHref, 'Expected member145 detail link');

    const adminRoutes = [
      { path: '/admin', expectedTitle: 'Admin Console — HF Studio' },
      { path: '/admin/users', expectedTitle: 'Users — Admin Console — HF Studio' },
      { path: '/admin/users/create', expectedTitle: 'Create User — Admin Console — HF Studio' },
      { path: detailHref, expectedTitle: 'Member 145 — User Detail — HF Studio' },
    ];

    for (const r of adminRoutes) {
      const { res, text: html } = await admin.getHtml(r.path);
      assert.equal(res.status, 200);
      assert.ok(html.includes(`<title>${r.expectedTitle}</title>`), `${r.path} title mismatch`);
      assert.ok(html.includes(STUDIO_LOGO), `${r.path} must use HF Studio logo`);
      assert.ok(html.includes('<meta property="og:site_name" content="HF Studio" />'), `${r.path} og:site_name must be HF Studio`);
      assert.ok(html.includes(`<link rel="icon" type="image/png" href="${STUDIO_LOGO}" />`), `${r.path} favicon must be HF Studio logo`);
      assert.ok(!html.includes(FRAME_LOGO), `${r.path} must NOT use HF Frame logo`);
      assert.ok(!html.includes('HF Frame'), `${r.path} must NOT contain stale HF Frame branding`);
      assert.ok(!html.includes('HF Fig'), `${r.path} must NOT contain stale HF Fig branding`);

      const sidebar = extractSidebar(html);
      assert.ok(sidebar.includes('<span>HF Studio</span>'), `${r.path} sidebar brand text must be HF Studio`);
      assert.ok(sidebar.includes('All Projects'), `${r.path} sidebar shortcut must say All Projects`);
      assert.ok(!sidebar.includes('All Files'), `${r.path} sidebar shortcut must not say All Files`);
    }

    // Admin 404 uses HF Studio
    const { res: nfRes, text: nfHtml } = await admin.getHtml('/admin/users/usr_does_not_exist');
    assert.equal(nfRes.status, 404);
    assert.ok(nfHtml.includes('<title>User Not Found — HF Studio</title>'));
    assert.ok(nfHtml.includes('does not exist in HF Studio'));
    assert.ok(nfHtml.includes(STUDIO_LOGO));

    // Standard user gets 403 branded as HF Studio (RBAC intact)
    const { res: fbRes, text: fbHtml } = await stdUser.getHtml('/admin');
    assert.equal(fbRes.status, 403);
    assert.ok(fbHtml.includes('<title>Access Denied — HF Studio</title>'));
    assert.ok(fbHtml.includes('HF STUDIO · ACCESS CONTROL'));
    assert.ok(fbHtml.includes(STUDIO_LOGO));
    assert.ok(!fbHtml.includes('HF FIG'));
  });
});

test('Stage 14.5 modified templates have zero inline style= or on*= handlers', async () => {
  const root = path.resolve(process.cwd());
  const files = [
    'apps/web/views/partials/workspace-sidebar.ejs',
    'apps/web/views/pages/files.ejs',
    'apps/web/views/partials/admin-sidebar.ejs',
    'apps/web/views/pages/admin-dashboard.ejs',
    'apps/web/views/pages/admin-users.ejs',
    'apps/web/views/pages/admin-user-create.ejs',
    'apps/web/views/pages/admin-user-detail.ejs',
    'apps/web/views/pages/forbidden.ejs',
    'apps/web/views/pages/not-found.ejs',
  ];
  for (const rel of files) {
    const src = await readFile(path.join(root, rel), 'utf8');
    assert.ok(!/\sstyle\s*=/i.test(src), `${rel} must not contain inline style=`);
    assert.ok(!/\son[a-z]+\s*=/i.test(src), `${rel} must not contain inline on*= handler`);
  }
});
