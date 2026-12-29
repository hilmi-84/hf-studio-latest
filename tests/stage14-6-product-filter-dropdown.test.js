import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { getDatabase } from '../apps/server/src/database/client.js';
import {
  TestHttpClient,
  bootstrapAdminClient,
  withIsolatedServer,
} from './helpers/testServer.js';
import {
  initDropdowns,
  closeActiveDropdownOverlay,
} from '../apps/web/public/js/components/dropdown.js';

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

function insertSyntheticProductDoc(sqlite, { userId, title, product }) {
  const docId = `doc_${crypto.randomUUID()}`;
  const slug = `${product}-${crypto.randomBytes(4).toString('hex')}`;
  const now = Date.now();
  sqlite
    .prepare(
      `INSERT INTO documents (
        id, user_id, folder_id, slug, title, status, schema_version,
        active_page_id, metadata_json, revision, thumbnail_path,
        is_trashed, trashed_at, last_opened_at, created_at, updated_at
      ) VALUES (?, ?, NULL, ?, ?, 'draft', 1, NULL, ?, 1, NULL, 0, NULL, NULL, ?, ?)`,
    )
    .run(docId, userId, slug, title, JSON.stringify({ product }), now, now);
  return docId;
}

function extractMain(html) {
  const start = html.indexOf('<main class="ws-main"');
  const end = html.indexOf('</main>', start);
  assert.ok(start >= 0 && end > start, 'Expected .ws-main element');
  return html.slice(start, end + '</main>'.length);
}

function extractToolbar(html) {
  const start = html.indexOf('<div class="ws-toolbar">');
  const end = html.indexOf('<div\n      class="ws-content"', start);
  const altEnd = end >= 0 ? end : html.indexOf('class="ws-content"', start);
  assert.ok(start >= 0 && altEnd > start, 'Expected .ws-toolbar element');
  return html.slice(start, altEnd);
}

function extractProductFilterDropdown(toolbarHtml) {
  const start = toolbarHtml.indexOf('data-dropdown-id="workspace-product-filter"');
  assert.ok(start >= 0, 'Expected workspace-product-filter dropdown');
  const sortStart = toolbarHtml.indexOf('data-dropdown-id="workspace-sort"', start);
  assert.ok(sortStart > start, 'Product Filter dropdown must appear before Sort dropdown');
  return toolbarHtml.slice(start, sortStart);
}

function decodeHtmlAttr(val) {
  return val
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>');
}

function parseFilterItems(dropdownHtml) {
  const matches = [...dropdownHtml.matchAll(/<a\b[^>]*data-product-filter="([^"]+)"[^>]*>([\s\S]*?)<\/a>/g)];
  return matches.map((m) => {
    const tag = m[0].slice(0, m[0].indexOf('>') + 1);
    const hrefMatch = tag.match(/href="([^"]+)"/);
    return {
      key: m[1],
      tag,
      inner: m[2],
      href: hrefMatch ? decodeHtmlAttr(hrefMatch[1]) : '',
      isActive: /\baria-current="true"/.test(tag) && /\bis-active\b/.test(tag),
      isDisabled: /\bdisabled\b/.test(tag) || /aria-disabled="true"/.test(tag),
    };
  });
}

test('Stage 14.6 replaces horizontal product filter bar with single toolbar Product Filter dropdown left of Alphabetical and Grid/List', async () => {
  await withIsolatedServer(async ({ baseUrl }) => {
    const admin = await bootstrapAdminClient(baseUrl);
    const alice = await provisionStandardUser(admin, baseUrl, {
      username: 'filter146',
      email: 'filter146@example.com',
      displayName: 'Filter 146',
      password: 'Password146!',
    });

    const { res, text: html } = await alice.getHtml('/files?layout=grid&sort=name-asc');
    assert.equal(res.status, 200);

    const main = extractMain(html);
    assert.ok(!main.includes('ws-product-filter-bar'), 'Horizontal product filter bar must be removed');
    assert.ok(!main.includes('ws-product-tab'), 'Horizontal product tabs must be removed');

    const toolbar = extractToolbar(main);
    const filterPos = toolbar.indexOf('data-dropdown-id="workspace-product-filter"');
    const sortPos = toolbar.indexOf('data-dropdown-id="workspace-sort"');
    const layoutPos = toolbar.indexOf('class="ws-layout-switch"');
    const gridPos = toolbar.indexOf('data-ws-layout-option="grid"');
    const listPos = toolbar.indexOf('data-ws-layout-option="list"');

    assert.ok(filterPos >= 0, 'Toolbar must include Product Filter dropdown');
    assert.ok(sortPos > filterPos, 'Product Filter dropdown must sit to the left of Alphabetical sort');
    assert.ok(layoutPos > sortPos, 'Grid/List switch must sit to the right of Alphabetical sort');
    assert.ok(gridPos > layoutPos && listPos > gridPos, 'Grid and List buttons must remain inside toolbar switch');

    // Exactly one Product Filter dropdown on page
    const count = (html.match(/data-dropdown-id="workspace-product-filter"/g) || []).length;
    assert.equal(count, 1, 'Expected exactly one Product Filter dropdown');

    // Trigger is secondary dark-neutral control (not primary blue button) and shows active label
    const dropdownHtml = extractProductFilterDropdown(toolbar);
    assert.ok(dropdownHtml.includes('class="ws-product-filter-trigger"'));
    assert.ok(!dropdownHtml.includes('site-btn--primary'), 'Product Filter trigger must not be primary blue action');
    assert.ok(dropdownHtml.includes('aria-haspopup="menu"'));
    assert.ok(dropdownHtml.includes('aria-expanded="false"'));
    assert.ok(dropdownHtml.includes('aria-controls="dropdown-menu-workspace-product-filter"'));
    assert.ok(dropdownHtml.includes('class="ws-product-filter-trigger-label">All Projects</span>'));

    // Exact 6 items in required order, all selectable (none disabled), HF Frame uses real logo
    const items = parseFilterItems(dropdownHtml);
    assert.deepEqual(
      items.map((i) => i.key),
      ['all', 'frame', 'cut', 'deck', 'sketch', 'doc'],
    );
    assert.ok(items.every((i) => !i.isDisabled), 'Coming Soon products must remain selectable as filters');
    assert.equal(items.filter((i) => i.isActive).length, 1, 'Exactly one item must be active');
    assert.equal(items[0].key, 'all');
    assert.ok(items[0].isActive);

    const frameItem = items.find((i) => i.key === 'frame');
    assert.ok(frameItem.inner.includes(FRAME_LOGO), 'HF Frame filter option must use actual HF Frame logo');

    for (const soonKey of ['cut', 'deck', 'sketch', 'doc']) {
      const item = items.find((i) => i.key === soonKey);
      assert.ok(item.inner.includes('Coming Soon'), `${soonKey} filter item must display Coming Soon`);
      assert.ok(!item.inner.includes(FRAME_LOGO), `${soonKey} must use monoline icon, not HF Frame logo`);
    }

    // + Create dropdown from Stage 14.5 stays untouched in header
    assert.equal((main.match(/data-dropdown-id="workspace-create"/g) || []).length, 1);

    // Sidebar workspace nav stays untouched without Products group
    assert.ok(!html.includes('aria-label="Products"'));
    assert.ok(html.includes('aria-label="Workspace views"'));
    assert.ok(html.includes('href="/files/recent"'));
    assert.ok(html.includes('href="/files/trash"'));
  });
});

test('Stage 14.6 filters all 6 products accurately, preserves layout/sort/q query params, and reflects active state across refresh', async () => {
  await withIsolatedServer(async ({ baseUrl }) => {
    const admin = await bootstrapAdminClient(baseUrl);
    const alice = await provisionStandardUser(admin, baseUrl, {
      username: 'alice146',
      email: 'alice146@example.com',
      displayName: 'Alice 146',
      password: 'Password146!',
    });

    const { sqlite } = getDatabase();
    const userRow = sqlite.prepare('SELECT id FROM users WHERE username = ?').get('alice146');
    const createdFrame = await alice.apiJson('/api/projects', {
      method: 'POST',
      json: { title: 'Atlas Frame Kit', product: 'frame' },
    });
    assert.equal(createdFrame.res.status, 201);

    insertSyntheticProductDoc(sqlite, { userId: userRow.id, title: 'Atlas Cut Reel', product: 'cut' });
    insertSyntheticProductDoc(sqlite, { userId: userRow.id, title: 'Atlas Deck Slides', product: 'deck' });
    insertSyntheticProductDoc(sqlite, { userId: userRow.id, title: 'Atlas Sketch Board', product: 'sketch' });
    insertSyntheticProductDoc(sqlite, { userId: userRow.id, title: 'Atlas Doc Spec', product: 'doc' });

    const cases = [
      { key: 'all', param: '', label: 'All Projects', expectTitle: 'Atlas Frame Kit', mustIncludeAll: true },
      { key: 'frame', param: 'frame', label: 'HF Frame', expectTitle: 'Atlas Frame Kit', exclude: 'Atlas Cut Reel' },
      { key: 'cut', param: 'cut', label: 'HF Cut', expectTitle: 'Atlas Cut Reel', exclude: 'Atlas Frame Kit' },
      { key: 'deck', param: 'deck', label: 'HF Deck', expectTitle: 'Atlas Deck Slides', exclude: 'Atlas Frame Kit' },
      { key: 'sketch', param: 'sketch', label: 'HF Sketch', expectTitle: 'Atlas Sketch Board', exclude: 'Atlas Frame Kit' },
      { key: 'doc', param: 'doc', label: 'HF Doc', expectTitle: 'Atlas Doc Spec', exclude: 'Atlas Frame Kit' },
    ];

    for (const c of cases) {
      const qs = new URLSearchParams();
      if (c.param) qs.set('product', c.param);
      qs.set('layout', 'list');
      qs.set('sort', 'updated-desc');
      qs.set('q', 'Atlas');
      const url = `/files?${qs.toString()}`;

      // Simulate direct open + browser refresh
      for (const pass of [1, 2]) {
        const { res, text: html } = await alice.getHtml(url);
        assert.equal(res.status, 200, `${url} pass ${pass} must return 200`);
        const main = extractMain(html);
        const toolbar = extractToolbar(main);
        const dropdownHtml = extractProductFilterDropdown(toolbar);

        assert.ok(
          dropdownHtml.includes(`class="ws-product-filter-trigger-label">${c.label}</span>`),
          `${url} pass ${pass} trigger must display ${c.label}`,
        );
        if (c.key === 'frame') {
          assert.ok(
            dropdownHtml.includes(`class="ws-product-filter-emblem"`) && dropdownHtml.includes(FRAME_LOGO),
            'Active HF Frame trigger must show HF Frame logo emblem',
          );
        }

        const items = parseFilterItems(dropdownHtml);
        const active = items.find((i) => i.isActive);
        assert.equal(active?.key, c.key, `${url} pass ${pass} must mark ${c.key} active`);

        // Verify every item href preserves layout, sort, and q
        for (const item of items) {
          const parsed = new URL(item.href, baseUrl);
          assert.equal(parsed.pathname, '/files');
          assert.equal(parsed.searchParams.get('layout'), 'list', `layout lost on ${item.key} from ${url}`);
          assert.equal(parsed.searchParams.get('sort'), 'updated-desc', `sort lost on ${item.key} from ${url}`);
          assert.equal(parsed.searchParams.get('q'), 'Atlas', `q lost on ${item.key} from ${url}`);
          if (item.key === 'all') {
            assert.equal(parsed.searchParams.get('product'), null, 'All Projects must omit product param');
          } else {
            assert.equal(parsed.searchParams.get('product'), item.key);
          }
        }

        // Verify filtered results
        assert.ok(main.includes(c.expectTitle), `${url} must include ${c.expectTitle}`);
        if (c.mustIncludeAll) {
          assert.ok(main.includes('Atlas Cut Reel'));
          assert.ok(main.includes('Atlas Deck Slides'));
          assert.ok(main.includes('Atlas Sketch Board'));
          assert.ok(main.includes('Atlas Doc Spec'));
        }
        if (c.exclude) {
          assert.ok(!main.includes(c.exclude), `${url} must exclude ${c.exclude}`);
        }
      }
    }

    // Verify grid layout + sort preservation when no search query is set
    const gridPage = await alice.getHtml('/files?product=cut&layout=grid&sort=name-asc');
    assert.equal(gridPage.res.status, 200);
    const gridItems = parseFilterItems(extractProductFilterDropdown(extractToolbar(extractMain(gridPage.text))));
    assert.equal(gridItems.find((i) => i.key === 'all').href, '/files?layout=grid&sort=name-asc');
    assert.equal(gridItems.find((i) => i.key === 'frame').href, '/files?product=frame&layout=grid&sort=name-asc');
    assert.equal(gridItems.find((i) => i.key === 'deck').href, '/files?product=deck&layout=grid&sort=name-asc');

    // Dedicated /files/<soonId>/ routes keep honest Coming Soon panel
    const dedicatedCut = await alice.getHtml('/files/cut/');
    assert.equal(dedicatedCut.res.status, 200);
    assert.ok(dedicatedCut.text.includes('data-ws-coming-soon-panel'));
    assert.ok(!dedicatedCut.text.includes('Atlas Cut Reel'));
  });
});

test('Stage 14.6 global dropdown controller handles Product Filter open/close, keyboard nav, Escape, outside click, and mutual exclusivity with Create', () => {
  const prevDoc = globalThis.document;
  const prevWin = globalThis.window;

  function makeEvent(type, props = {}) {
    let defaultPrevented = false;
    let propagationStopped = false;
    return {
      type,
      detail: 0,
      key: '',
      target: null,
      ...props,
      get defaultPrevented() {
        return defaultPrevented;
      },
      get propagationStopped() {
        return propagationStopped;
      },
      preventDefault() {
        defaultPrevented = true;
      },
      stopPropagation() {
        propagationStopped = true;
      },
    };
  }

  function makeEl(tagName, attrs = {}) {
    const listeners = new Map();
    const attrMap = new Map(Object.entries(attrs));
    const classes = new Set();
    const el = {
      tagName: tagName.toUpperCase(),
      hidden: false,
      disabled: false,
      dataset: {},
      style: {},
      children: [],
      clicked: 0,
      classList: {
        add: (...names) => names.forEach((n) => classes.add(n)),
        remove: (...names) => names.forEach((n) => classes.delete(n)),
        contains: (n) => classes.has(n),
      },
      addEventListener(type, fn) {
        if (!listeners.has(type)) listeners.set(type, []);
        listeners.get(type).push(fn);
      },
      removeEventListener(type, fn) {
        const list = listeners.get(type) || [];
        listeners.set(type, list.filter((f) => f !== fn));
      },
      dispatch(ev) {
        ev.target = ev.target || el;
        for (const fn of listeners.get(ev.type) || []) {
          fn(ev);
        }
        return ev;
      },
      setAttribute(k, v) {
        attrMap.set(k, String(v));
      },
      getAttribute(k) {
        return attrMap.has(k) ? attrMap.get(k) : null;
      },
      getBoundingClientRect() {
        return { left: 100, right: 260, top: 80, bottom: 112, width: 160, height: 32 };
      },
      focus() {
        globalThis.document.activeElement = el;
      },
      click() {
        el.clicked += 1;
      },
      contains(target) {
        return target === el || el.children.some((c) => c === target || c.contains?.(target));
      },
      closest(sel) {
        if (sel === '[role="menuitem"]' && el.getAttribute('role') === 'menuitem') return el;
        return null;
      },
    };
    return el;
  }

  const docListeners = new Map();
  const winListeners = new Map();
  const makeBus = () => {
    const subs = new Map();
    return {
      on(evt, fn) {
        if (!subs.has(evt)) subs.set(evt, []);
        subs.get(evt).push(fn);
      },
      emit(evt) {
        for (const fn of subs.get(evt) || []) fn();
      },
    };
  };

  function makeDropdownNode(id, items) {
    const trigger = makeEl('button', { 'aria-expanded': 'false' });
    const menu = makeEl('div');
    menu.hidden = true;
    menu.children = items;
    menu.querySelectorAll = (sel) => (sel === '[role="menuitem"]' ? items : []);
    const root = makeEl('div');
    root.dataset = { dropdownId: id, dropdownAlign: 'left' };
    root.children = [trigger, menu];
    root.querySelector = (sel) => {
      if (sel === '[data-menu-trigger]') return trigger;
      if (sel === '[data-dropdown-menu]') return menu;
      return null;
    };
    return { root, trigger, menu, items };
  }

  const filterItems = ['all', 'frame', 'cut', 'deck', 'sketch', 'doc'].map((k) => {
    const a = makeEl('a', { role: 'menuitem', href: `/files?product=${k}` });
    a.dataset.productFilter = k;
    return a;
  });
  const createItems = [makeEl('button', { role: 'menuitem' })];
  const filterDd = makeDropdownNode('workspace-product-filter', filterItems);
  const createDd = makeDropdownNode('workspace-create', createItems);
  const outsideEl = makeEl('div');

  globalThis.document = {
    activeElement: null,
    querySelectorAll: (sel) => (sel === '[data-component="dropdown"]' ? [filterDd.root, createDd.root] : []),
    addEventListener(type, fn) {
      if (!docListeners.has(type)) docListeners.set(type, []);
      docListeners.get(type).push(fn);
    },
    removeEventListener(type, fn) {
      const list = docListeners.get(type) || [];
      docListeners.set(type, list.filter((f) => f !== fn));
    },
    dispatchEvent() {},
  };
  globalThis.window = {
    innerWidth: 1440,
    innerHeight: 900,
    addEventListener(type, fn) {
      if (!winListeners.has(type)) winListeners.set(type, []);
      winListeners.get(type).push(fn);
    },
    removeEventListener(type, fn) {
      const list = winListeners.get(type) || [];
      winListeners.set(type, list.filter((f) => f !== fn));
    },
  };

  const api = initDropdowns({ bus: makeBus() });
  try {
    // Open via click
    filterDd.trigger.dispatch(makeEvent('click', { detail: 1 }));
    assert.equal(filterDd.menu.hidden, false);
    assert.equal(filterDd.trigger.getAttribute('aria-expanded'), 'true');
    assert.equal(createDd.menu.hidden, true);

    // Mutual exclusivity: opening Create closes Product Filter
    createDd.trigger.dispatch(makeEvent('click', { detail: 1 }));
    assert.equal(createDd.menu.hidden, false);
    assert.equal(filterDd.menu.hidden, true);

    // Opening Product Filter closes Create
    filterDd.trigger.dispatch(makeEvent('click', { detail: 1 }));
    assert.equal(filterDd.menu.hidden, false);
    assert.equal(createDd.menu.hidden, true);

    // Outside click closes Product Filter
    for (const fn of docListeners.get('pointerdown') || []) {
      fn(makeEvent('pointerdown', { target: outsideEl }));
    }
    assert.equal(filterDd.menu.hidden, true);
    assert.equal(filterDd.trigger.getAttribute('aria-expanded'), 'false');

    // Open with ArrowDown focuses first item, ArrowDown moves to second, ArrowUp wraps back
    filterDd.trigger.dispatch(makeEvent('keydown', { key: 'ArrowDown' }));
    assert.equal(filterDd.menu.hidden, false);
    assert.equal(globalThis.document.activeElement, filterItems[0]);

    filterDd.menu.dispatch(makeEvent('keydown', { key: 'ArrowDown' }));
    assert.equal(globalThis.document.activeElement, filterItems[1]);

    filterDd.menu.dispatch(makeEvent('keydown', { key: 'ArrowDown' }));
    assert.equal(globalThis.document.activeElement, filterItems[2], 'HF Cut must be reachable by ArrowDown');

    filterDd.menu.dispatch(makeEvent('keydown', { key: 'ArrowUp' }));
    assert.equal(globalThis.document.activeElement, filterItems[1]);

    // Space activates link item in menu
    const spaceEv = filterDd.menu.dispatch(makeEvent('keydown', { key: ' ' }));
    assert.equal(spaceEv.defaultPrevented, true);
    assert.equal(filterItems[1].clicked, 1);

    // Escape closes and restores focus to trigger
    filterDd.menu.dispatch(makeEvent('keydown', { key: 'Escape' }));
    assert.equal(filterDd.menu.hidden, true);
    assert.equal(globalThis.document.activeElement, filterDd.trigger);
  } finally {
    closeActiveDropdownOverlay({ restoreFocus: false });
    api.destroy();
    globalThis.document = prevDoc;
    globalThis.window = prevWin;
  }
});

test('Stage 14.6 files.ejs and site.css keep zero inline styles/handlers and include responsive rules', async () => {
  const ejs = await readFile(path.resolve('apps/web/views/pages/files.ejs'), 'utf8');
  const css = await readFile(path.resolve('apps/web/public/css/site.css'), 'utf8');

  assert.ok(!/\sstyle\s*=/.test(ejs), 'files.ejs must not use inline style attributes');
  assert.ok(!/\son[a-z]+\s*=/.test(ejs), 'files.ejs must not use inline event handler attributes');
  assert.ok(css.includes('.ws-product-filter-trigger'));
  assert.ok(css.includes('.dropdown-menu--product-filter'));
  assert.ok(css.includes('@media (max-width: 1024px)'));
  assert.ok(css.includes('@media (max-width: 768px)'));
  assert.ok(css.includes('@media (max-width: 480px)'));
  assert.ok(css.includes('@media (max-width: 360px)'));
});
