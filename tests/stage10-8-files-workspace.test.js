import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { initWorkspaceSearch } from '../apps/web/public/js/components/workspaceSearch.js';
import {
  buildSidebarStorageKey,
  initFolderTree,
} from '../apps/web/public/js/components/folderTree.js';
import {
  positionContextMenuAtPoint,
  initWorkspaceContextMenus,
} from '../apps/web/public/js/pages/files.js';
import { pathToFileURL } from 'node:url';
import {
  DEFAULT_WORKSPACE_SORT,
  FOLDER_ID_PATTERN,
  WORKSPACE_SORT_OPTIONS,
  duplicateFolder,
  formatFolderUrl,
  formatRelativeActivity,
  formatRelativeTime,
  isValidFolderIdentifier,
  normalizeWorkspaceSort,
  parseValidTimestamp,
  permanentlyDeleteFolder,
  resolveProjectActiveIn,
  restoreFolder,
  trashFolder,
} from '../apps/server/src/services/projectService.js';
import { resolveSafeStoragePath } from '../apps/server/src/storage/paths.js';
import { initAutosave } from '../apps/web/public/js/core/autosave.js';
import { createEventBus } from '../apps/web/public/js/core/eventBus.js';
import { createDocumentEngine } from '../packages/document-engine/src/index.js';
import { getDatabase } from '../apps/server/src/database/client.js';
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

async function createProject(client, title = 'Untitled', folderId = '') {
  await client.getHtml('/files');
  const res = await client.postForm('/files/new', {
    title,
    folderId,
    idempotencyKey: `key_${title}_${Math.random().toString(36).slice(2, 10)}`,
  });
  assert.equal(res.status, 302);
  const location = res.headers.get('location') || '';
  const match = location.match(/\/files\/frame\/([0-9a-f-]+)/i);
  assert.ok(match, `Expected canonical /files/frame/:uuid redirect, got: ${location}`);
  return `doc_${match[1]}`;
}

async function createFolder(client, name, parentId = '') {
  await client.getHtml('/files');
  const res = await client.postForm('/files/folder', {
    name,
    parentId,
    returnTo: '/files',
  });
  assert.equal(res.status, 302);
  const { text } = await client.getHtml('/files');
  const regex = new RegExp(`data-folder-id="(fld_[^"]+)"\\s+data-folder-slug="([^"]+)"\\s+data-folder-name="${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}"`);
  const m = text.match(regex);
  assert.ok(m, `Expected folder '${name}' to appear in /files`);
  return { id: m[1], uuid: m[1].replace(/^fld_/, ''), slug: m[2], name };
}

function createSyntheticDomEnv() {
  const prevDoc = globalThis.document;
  const prevWin = globalThis.window;
  const prevEvent = globalThis.Event;
  const prevCustomEvent = globalThis.CustomEvent;
  const docListeners = new Map();
  const winListeners = new Map();

  function addToMap(map, type, fn, capture = false) {
    if (!map.has(type)) map.set(type, []);
    map.get(type).push({ fn, capture: Boolean(capture) });
  }

  function removeFromMap(map, type, fn, capture = false) {
    if (!map.has(type)) return;
    map.set(
      type,
      map.get(type).filter((entry) => entry.fn !== fn || entry.capture !== Boolean(capture)),
    );
  }

  function makeClassList(el) {
    const set = new Set();
    return {
      _set: set,
      add(...names) {
        for (const n of names) if (n) set.add(n);
        el._className = Array.from(set).join(' ');
      },
      remove(...names) {
        for (const n of names) set.delete(n);
        el._className = Array.from(set).join(' ');
      },
      toggle(name, force) {
        const next = force !== undefined ? Boolean(force) : !set.has(name);
        if (next) set.add(name);
        else set.delete(name);
        el._className = Array.from(set).join(' ');
        return next;
      },
      contains(name) {
        return set.has(name);
      },
    };
  }

  function matchesSelector(el, selector) {
    const attrMatches = [...selector.matchAll(/\[([^\]=]+)(?:="([^"]*)")?\]/g)];
    const tagMatch = selector.match(/^([a-zA-Z0-9-]+)/);
    const classMatches = [...selector.matchAll(/\.([a-zA-Z0-9_-]+)/g)];

    if (tagMatch && el.tagName !== tagMatch[1].toUpperCase()) return false;
    for (const cm of classMatches) {
      if (!el.classList.contains(cm[1])) return false;
    }
    for (const am of attrMatches) {
      const attrName = am[1];
      const expected = am[2];
      const actual = el.getAttribute(attrName);
      if (expected === undefined) {
        if (actual === null) return false;
      } else if (actual !== expected) {
        return false;
      }
    }
    return true;
  }

  function walk(node, out = []) {
    for (const child of node.children || []) {
      out.push(child);
      walk(child, out);
    }
    return out;
  }

  function createEl(tag, initialClass = '') {
    const listeners = new Map();
    const attrs = new Map();
    const children = [];
    const el = {
      tagName: tag.toUpperCase(),
      id: '',
      type: tag === 'button' ? 'button' : '',
      name: '',
      value: '',
      href: '',
      disabled: false,
      hidden: false,
      action: '',
      textContent: '',
      parentNode: null,
      dataset: {},
      style: {},
      children,
      _rect: { left: 20, top: 100, right: 220, bottom: 132, width: 200, height: 32 },
      _focused: false,
      _clicked: 0,
      _className: '',
      classList: null,
      get className() {
        return this._className;
      },
      set className(val) {
        const next = String(val || '');
        this._className = next;
        this.classList._set.clear();
        for (const cls of next.split(/\s+/).filter(Boolean)) {
          this.classList._set.add(cls);
        }
      },
      get firstChild() {
        return children[0] || null;
      },
      getAttribute(k) {
        if (k === 'id') return this.id || null;
        if (k.startsWith('data-')) {
          const camel = k.slice(5).replace(/-([a-z])/g, (_, ch) => ch.toUpperCase());
          if (Object.prototype.hasOwnProperty.call(this.dataset, camel)) {
            return String(this.dataset[camel]);
          }
        }
        return attrs.get(k) ?? null;
      },
      setAttribute(k, v) {
        const str = String(v);
        if (k === 'id') this.id = str;
        if (k === 'class') {
          this.className = str;
          return;
        }
        if (k.startsWith('data-')) {
          const camel = k.slice(5).replace(/-([a-z])/g, (_, ch) => ch.toUpperCase());
          this.dataset[camel] = str;
        }
        attrs.set(k, str);
      },
      removeAttribute(k) {
        attrs.delete(k);
        if (k.startsWith('data-')) {
          const camel = k.slice(5).replace(/-([a-z])/g, (_, ch) => ch.toUpperCase());
          delete this.dataset[camel];
        }
      },
      getBoundingClientRect() {
        return { ...this._rect };
      },
      appendChild(child) {
        child.parentNode = this;
        children.push(child);
        return child;
      },
      removeChild(child) {
        const idx = children.indexOf(child);
        if (idx >= 0) {
          children.splice(idx, 1);
          child.parentNode = null;
        }
        return child;
      },
      replaceChildren(...nextChildren) {
        for (const c of children) c.parentNode = null;
        children.length = 0;
        for (const c of nextChildren) this.appendChild(c);
      },
      contains(target) {
        let cur = target;
        while (cur) {
          if (cur === this) return true;
          cur = cur.parentNode;
        }
        return false;
      },
      closest(selector) {
        let cur = this;
        while (cur && cur.tagName) {
          if (matchesSelector(cur, selector)) return cur;
          cur = cur.parentNode;
        }
        return null;
      },
      querySelectorAll(selector) {
        const parts = selector.split(',').map((s) => s.trim()).filter(Boolean);
        return walk(this).filter((node) => parts.some((p) => matchesSelector(node, p)));
      },
      querySelector(selector) {
        return this.querySelectorAll(selector)[0] || null;
      },
      addEventListener(type, fn, opts) {
        const capture = typeof opts === 'boolean' ? opts : Boolean(opts?.capture);
        if (!listeners.has(type)) listeners.set(type, []);
        listeners.get(type).push({ fn, capture });
      },
      removeEventListener(type, fn, opts) {
        const capture = typeof opts === 'boolean' ? opts : Boolean(opts?.capture);
        if (!listeners.has(type)) return;
        listeners.set(
          type,
          listeners.get(type).filter((entry) => entry.fn !== fn || entry.capture !== capture),
        );
      },
      dispatchEvent(ev) {
        ev.target = ev.target || this;
        const handlers = [...(listeners.get(ev.type) || [])];
        for (const h of handlers) {
          h.fn(ev);
          if (ev._stopped) return !ev.defaultPrevented;
        }
        if (ev.bubbles && this.parentNode && typeof this.parentNode.dispatchEvent === 'function') {
          return this.parentNode.dispatchEvent(ev);
        }
        return !ev.defaultPrevented;
      },
      focus() {
        this._focused = true;
        globalThis.document.activeElement = this;
      },
      click() {
        this._clicked += 1;
        this.dispatchEvent(makeEvent('click', { bubbles: true, target: this }));
      },
      scrollIntoView() {},
    };
    el.classList = makeClassList(el);
    if (initialClass) el.className = initialClass;
    return el;
  }

  function makeEvent(type, init = {}) {
    return {
      type,
      key: init.key || '',
      clientX: init.clientX ?? 0,
      clientY: init.clientY ?? 0,
      shiftKey: Boolean(init.shiftKey),
      bubbles: Boolean(init.bubbles),
      detail: init.detail ?? null,
      target: init.target || null,
      defaultPrevented: false,
      _stopped: false,
      preventDefault() {
        this.defaultPrevented = true;
      },
      stopPropagation() {
        this._stopped = true;
      },
    };
  }

  const body = createEl('body');
  const documentMock = {
    body,
    activeElement: null,
    createElement: (tag) => createEl(tag),
    createElementNS: (_ns, tag) => createEl(tag),
    querySelectorAll: (sel) => body.querySelectorAll(sel),
    querySelector: (sel) => body.querySelector(sel),
    addEventListener(type, fn, opts) {
      addToMap(docListeners, type, fn, typeof opts === 'boolean' ? opts : Boolean(opts?.capture));
    },
    removeEventListener(type, fn, opts) {
      removeFromMap(docListeners, type, fn, typeof opts === 'boolean' ? opts : Boolean(opts?.capture));
    },
    dispatchEvent(ev) {
      const list = [...(docListeners.get(ev.type) || [])];
      for (const entry of list) {
        entry.fn(ev);
        if (ev._stopped) break;
      }
      return !ev.defaultPrevented;
    },
  };

  const windowMock = {
    innerWidth: 1280,
    innerHeight: 720,
    location: { href: '/files/recent' },
    addEventListener(type, fn, opts) {
      addToMap(winListeners, type, fn, typeof opts === 'boolean' ? opts : Boolean(opts?.capture));
    },
    removeEventListener(type, fn, opts) {
      removeFromMap(winListeners, type, fn, typeof opts === 'boolean' ? opts : Boolean(opts?.capture));
    },
    dispatchEvent(ev) {
      const list = [...(winListeners.get(ev.type) || [])];
      for (const entry of list) entry.fn(ev);
    },
  };

  globalThis.document = documentMock;
  globalThis.window = windowMock;
  globalThis.Event = function Event(type, init = {}) {
    return makeEvent(type, init);
  };
  globalThis.CustomEvent = function CustomEvent(type, init = {}) {
    return makeEvent(type, init);
  };

  return {
    body,
    documentMock,
    windowMock,
    createEl,
    makeEvent,
    restore() {
      globalThis.document = prevDoc;
      globalThis.window = prevWin;
      globalThis.Event = prevEvent;
      globalThis.CustomEvent = prevCustomEvent;
    },
  };
}

test('Stage 10.8 Files Workspace UI renders 2-line Grid cards, List Active State column, sidebar live search, empty alignment, and zero permanent action bars', async () => {
  await withIsolatedServer(async ({ baseUrl }) => {
    const admin = await bootstrapAdminClient(baseUrl);

    // 1. Fresh user with zero folders verifies aligned empty folder state
    const { text: emptyHtml } = await admin.getHtml('/files');
    assert.ok(emptyHtml.includes('class="ws-empty-inline">No folders yet</p>'), 'Empty folder hint must use .ws-empty-inline');
    assert.ok(!emptyHtml.includes('class="ws-search-form"'), 'Old toolbar search form must be removed');
    assert.ok(!emptyHtml.includes('class="ws-project-actions"'), 'Permanent project action buttons must be removed');
    assert.ok(!emptyHtml.includes('class="ws-folder-actions"'), 'Permanent folder action buttons must be removed');

    // Stage 10.7 Account Dropdown intact and Live Search directly below it
    const accountIdx = emptyHtml.indexOf('data-dropdown-id="account-menu"');
    const searchIdx = emptyHtml.indexOf('data-workspace-search');
    const navIdx = emptyHtml.indexOf('aria-label="Workspace views"');
    assert.ok(accountIdx > 0 && searchIdx > accountIdx && navIdx > searchIdx, 'Live Search must sit directly below Account Dropdown and above Workspace views nav');

    // 2. Create folder + project
    const folder = await createFolder(admin, 'Brand Systems');
    const projectId = await createProject(admin, 'Landing Kit', folder.id);

    // 3. Grid View assertions (only Project Name + Relative Activity Time)
    const { text: gridHtml } = await admin.getHtml('/files');
    assert.ok(gridHtml.includes(`data-context-type="project"`), 'Grid cards must expose project context-menu hook');
    assert.ok(gridHtml.includes(`data-project-id="${projectId}"`), 'Grid card must expose canonical project ID');
    assert.ok(gridHtml.includes(`data-context-type="folder"`), 'Folder cards and sidebar folders must expose folder context-menu hook');
    assert.ok(gridHtml.includes('Landing Kit'), 'Grid must display Project Name');
    assert.ok(gridHtml.includes('class="ws-project-activity"'), 'Grid must display Relative Activity Time element');
    assert.match(gridHtml, /<p class="ws-project-activity">HF Frame · (Edited|Viewed) [^<]+<\/p>/, 'Grid card must show product label and human-readable Relative Activity Time');
    assert.ok(!gridHtml.includes('ws-project-meta-grid'), 'Grid cards must not render 3-row metadata grid');
    assert.ok(!gridHtml.includes('Active in File'), 'Grid cards must not display Active in File');
    assert.ok(!gridHtml.includes('Active State'), 'Grid cards must not display Active State');
    assert.ok(!gridHtml.includes('Page 1'), 'Grid cards must not display active page name Page 1');
    const projectGridSection = gridHtml.slice(gridHtml.indexOf('<div class="ws-project-grid"'));
    assert.ok(!projectGridSection.includes('Created'), 'Grid cards must not display Created metadata');
    assert.ok(!projectGridSection.includes('Last Modified'), 'Grid cards must not display Last Modified metadata label');
    assert.ok(!gridHtml.includes('status-tag'), 'Grid cards must not display status pills');
    assert.ok(!gridHtml.includes('class="ws-project-actions"'), 'Grid cards must have no permanent action buttons');
    assert.ok(!gridHtml.includes('class="ws-folder-actions"'), 'Folder cards must have no permanent action buttons');
    assert.ok(gridHtml.includes('data-ws-context-menu="project"'), 'Project context menu must be rendered');
    assert.ok(gridHtml.includes('data-ws-context-menu="folder"'), 'Folder context menu must be rendered');
    assert.ok(gridHtml.includes('data-ws-context-menu="multi"'), 'Multi-select context menu must be rendered');
    assert.ok(gridHtml.includes('data-site-modal="move-folder"'), 'Move Folder modal must be rendered');
    assert.ok(gridHtml.includes('class="ws-layout-icon"'), 'Grid/List toggle must include SVG icons');
    assert.ok(gridHtml.includes('aria-current="page"'), 'Active Grid/List link must mark aria-current="page"');

    // Folder workspace view must use /files/folder/<uuid> and have NO permanent header Rename/Delete Folder buttons
    assert.ok(FOLDER_ID_PATTERN.test(folder.id), `Folder ID must follow fld_ pattern: ${folder.id}`);
    assert.ok(gridHtml.includes(`href="/files/folder/${folder.uuid}"`), 'Workspace folder links must use canonical /files/folder/<uuid>');
    assert.ok(!gridHtml.includes('href="/files/f/'), 'Workspace HTML must never emit legacy /files/f/ href links');
    assert.ok(!gridHtml.includes('data-folder-href="/files/f/'), 'Workspace HTML must never emit legacy /files/f/ data-folder-href');

    const { text: folderHtml } = await admin.getHtml(`/files/folder/${folder.uuid}`);
    assert.ok(!folderHtml.includes('>Rename Folder</button>') || folderHtml.indexOf('>Rename Folder</button>') > folderHtml.indexOf('data-ws-context-menu="folder"'), 'Rename Folder button must only exist inside folder context menu, not in header');
    assert.ok(!folderHtml.includes('>Delete Folder</button>') || folderHtml.indexOf('>Delete Folder</button>') > folderHtml.indexOf('data-ws-context-menu="folder"'), 'Delete Folder button must only exist inside folder context menu, not in header');

    // 4. List View assertions (Name, Last Modified, Created, Type) with unified table (Folders first, then Designs)
    const { text: listHtml } = await admin.getHtml('/files?layout=list');
    assert.ok(listHtml.includes('<th>Name</th>'));
    assert.ok(listHtml.includes('<th>Last Modified</th>'));
    assert.ok(listHtml.includes('<th>Created</th>'));
    assert.ok(listHtml.includes('<th>Type</th>'), 'List view must render Type column header');
    assert.ok(!listHtml.includes('<th>Active in</th>'), 'List view must not render deprecated Active in column header');
    assert.ok(!listHtml.includes('<th>Active State</th>'), 'List view must not render legacy Active State header');
    assert.ok(!listHtml.includes('Active in File'), 'List view must not render Active in File');
    assert.ok(listHtml.includes('<td>Folder</td>'), 'List view Type must display Folder for folders');
    assert.ok(listHtml.includes('<td>HF Frame</td>'), 'List view Type must display HF Frame for projects');
    assert.ok(listHtml.indexOf('class="ws-folder-row') < listHtml.indexOf('class="ws-project-row'), 'Unified List table must list Folders before Designs');
    assert.ok(!listHtml.includes('<td>Draft</td>'), 'List view Type must never display document status Draft');
    assert.ok(!listHtml.includes('<td>Active</td>'), 'List view Type must never display document status Active');
    assert.ok(!listHtml.includes('<th>Actions</th>'), 'List view must remove permanent Actions column');
    assert.ok(!listHtml.includes('<th>Status</th>'), 'List view must remove Status column');
    assert.ok(!listHtml.includes('<th>Revision</th>'), 'List view must remove Revision column');
    assert.ok(listHtml.includes(`class="ws-project-row`), 'List rows must use .ws-project-row');

    // 5. Trash view renders trashed context hooks cleanly and displays Type = Design (never Trashed status)
    await admin.getHtml('/files');
    const trashRes = await admin.postForm(`/files/project/${projectId}/trash`, { returnTo: '/files' });
    assert.equal(trashRes.status, 302);
    const { text: trashHtml } = await admin.getHtml('/files/trash');
    assert.ok(trashHtml.includes('data-project-trashed="1"'), 'Trashed cards must mark data-project-trashed="1"');
    assert.ok(!trashHtml.includes('class="ws-project-actions"'), 'Trash cards must have no permanent action buttons');
    assert.ok(trashHtml.includes('data-ctx-group="trashed"'), 'Project context menu must include trashed actions');

    const { text: trashListHtml } = await admin.getHtml('/files/trash?layout=list');
    assert.ok(trashListHtml.includes('<th>Type</th>'));
    assert.ok(trashListHtml.includes('<td>HF Frame</td>'), 'Trash List view Type must show HF Frame');
    assert.ok(!trashListHtml.includes('<td>Trashed</td>'), 'Trash List view Type must never show document status Trashed');
  });
});

test('Stage 10.8 Live Search API enforces user isolation, excludes Trash, sets no-store, and returns real activePageName', async () => {
  await withIsolatedServer(async ({ baseUrl }) => {
    const admin = await bootstrapAdminClient(baseUrl);
    const userB = await provisionStandardUser(admin, baseUrl, {
      username: 'searchuserb',
      email: 'searchb@example.com',
      displayName: 'Search User B',
      password: 'PasswordB123!',
    });

    const alphaId = await createProject(admin, 'Alpha Marketing Kit');
    const trashedId = await createProject(admin, 'Alpha Secret Draft');
    await admin.postForm(`/files/project/${trashedId}/trash`, { returnTo: '/files' });
    await createProject(userB, 'Alpha User B Private');

    const res = await admin.request('/api/projects?view=all&limit=12&q=Alpha');
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('cache-control'), 'no-store');
    const data = await res.json();
    assert.equal(data.projects.length, 1);
    assert.equal(data.projects[0].id, alphaId);
    assert.equal(data.projects[0].title, 'Alpha Marketing Kit');
    assert.equal(data.projects[0].activePageName, 'Page 1');
    assert.equal(data.projects[0].editorUrl, `/files/frame/${alphaId.replace(/^doc_/, '')}`);

    const emptyRes = await admin.request('/api/projects?view=all&limit=12&q=NoSuchMatchXYZ');
    assert.equal(emptyRes.status, 200);
    const emptyData = await emptyRes.json();
    assert.deepEqual(emptyData.projects, []);

    const bRes = await userB.request('/api/projects?view=all&limit=12&q=Alpha');
    const bData = await bRes.json();
    assert.equal(bData.projects.length, 1);
    assert.equal(bData.projects[0].title, 'Alpha User B Private');
  });
});

test('Stage 10.8 Project & Folder context-menu backend mutations enforce permanence, circular protection, and Trash policy', async () => {
  await withIsolatedServer(async ({ baseUrl }) => {
    const admin = await bootstrapAdminClient(baseUrl);
    const parentFolder = await createFolder(admin, 'Parent');
    const childFolder = await createFolder(admin, 'Child', parentFolder.id);
    const projectId = await createProject(admin, 'Original Title', parentFolder.id);

    // Rename preserves permanent ID URL
    await admin.getHtml('/files');
    const renameRes = await admin.postForm(`/files/project/${projectId}/rename`, {
      title: 'Renamed Title',
      returnTo: '/files',
    });
    assert.equal(renameRes.status, 302);
    const { res: openRes, text: editorHtml } = await admin.getHtml(`/files/frame/${projectId.replace(/^doc_/, '')}?from=/files/recent`);
    assert.equal(openRes.status, 200);
    assert.ok(editorHtml.includes('Renamed Title'));

    // Move folder circular check: moving parent into child must fail 400
    await admin.getHtml('/files');
    const circularRes = await admin.postForm(`/files/folder/${parentFolder.id}/move`, {
      parentId: childFolder.id,
      returnTo: '/files',
    });
    assert.equal(circularRes.status, 400);

    // Valid folder move: move child to root
    await admin.getHtml('/files');
    const validMoveRes = await admin.postForm(`/files/folder/${childFolder.id}/move`, {
      parentId: '',
      returnTo: '/files',
    });
    assert.equal(validMoveRes.status, 302);

    // Duplicate project
    const dupRes = await admin.postForm(`/files/project/${projectId}/duplicate`, { returnTo: '/files' });
    assert.equal(dupRes.status, 302);

    // Permanent delete blocked if not in Trash
    const listBefore = await (await admin.request('/api/projects?view=all')).json();
    assert.equal(listBefore.projects.length, 2);
    const nonTrashDel = await admin.postForm(`/files/project/${projectId}/delete`, { returnTo: '/files/trash' });
    assert.equal(nonTrashDel.status, 409);

    // Move to Trash -> Restore -> Trash -> Permanent Delete
    await admin.postForm(`/files/project/${projectId}/trash`, { returnTo: '/files' });
    await admin.postForm(`/files/project/${projectId}/restore`, { returnTo: '/files/trash' });
    await admin.postForm(`/files/project/${projectId}/trash`, { returnTo: '/files' });
    const permDel = await admin.postForm(`/files/project/${projectId}/delete`, { returnTo: '/files/trash' });
    assert.equal(permDel.status, 302);
    const listAfter = await (await admin.request('/api/projects?view=all')).json();
    assert.equal(listAfter.projects.length, 1);

    // Route refresh regression check
    for (const route of ['/files', '/files/recent', '/files/trash', '/files/settings', `/files/folder/${parentFolder.uuid}`]) {
      const { res } = await admin.getHtml(route);
      assert.equal(res.status, 200, `Route ${route} must render 200 directly on refresh`);
      assert.ok(!res.url.includes('#capabilities'), `Route ${route} must not include #capabilities`);
    }
  });
});

test('Stage 10.8 EJS templates contain zero inline style or inline event handler attributes', async () => {
  const root = path.resolve(process.cwd());
  for (const relPath of [
    'apps/web/views/pages/files.ejs',
    'apps/web/views/partials/workspace-sidebar.ejs',
  ]) {
    const content = await readFile(path.join(root, relPath), 'utf8');
    assert.ok(!/\sstyle\s*=/i.test(content), `${relPath} must not contain inline style=`);
    assert.ok(!/\son[a-z]+\s*=/i.test(content), `${relPath} must not contain inline on*= handler`);
  }
});

test('Stage 10.8 unit: initWorkspaceSearch supports live debounced search, empty/error states, keyboard nav, and overlay close', async () => {
  const env = createSyntheticDomEnv();
  try {
    const widget = env.createEl('div', 'ws-search-widget');
    widget.dataset.workspaceSearch = '';
    const trigger = env.createEl('button', 'ws-search-trigger');
    trigger.dataset.searchTrigger = '';
    const popup = env.createEl('div', 'ws-search-popup');
    popup.dataset.searchPopup = '';
    popup.hidden = true;
    const input = env.createEl('input', 'ws-search-input');
    input.dataset.searchInput = '';
    const status = env.createEl('div', 'ws-search-state');
    status.dataset.searchStatus = '';
    status.hidden = true;
    const results = env.createEl('div', 'ws-search-results');
    results.dataset.searchResults = '';

    popup.appendChild(input);
    popup.appendChild(status);
    popup.appendChild(results);
    widget.appendChild(trigger);
    widget.appendChild(popup);
    env.body.appendChild(widget);

    const calls = [];
    let shouldFail = false;
    const fakeFetch = async (url) => {
      calls.push(url);
      if (shouldFail) return { ok: false, status: 500 };
      const parsed = new URL(`http://localhost${url}`);
      const q = (parsed.searchParams.get('q') || '').toLowerCase();
      const all = [
        { id: 'doc_1', title: 'Alpha System', activePageName: 'Page 1', folderName: 'Core', editorUrl: '/files/project/doc_1' },
        { id: 'doc_2', title: 'Beta Kit', activePageName: null, folderName: null, editorUrl: '/files/project/doc_2' },
      ];
      const filtered = q ? all.filter((p) => p.title.toLowerCase().includes(q)) : all;
      return { ok: true, json: async () => ({ projects: filtered }) };
    };

    const ctrl = initWorkspaceSearch({ root: env.documentMock, fetchImpl: fakeFetch, debounceMs: 10 });

    // Open popup via click -> focuses input immediately & fetches recent projects
    trigger.click();
    assert.equal(popup.hidden, false);
    assert.equal(trigger.getAttribute('aria-expanded'), 'true');
    assert.equal(env.documentMock.activeElement, input);
    await new Promise((r) => setTimeout(r, 20));
    assert.equal(results.children.length, 2);
    assert.equal(status.textContent, 'Recent projects');

    // Typing updates results dynamically without confirm button
    input.value = 'Alpha';
    input.dispatchEvent(env.makeEvent('input', { bubbles: true }));
    await new Promise((r) => setTimeout(r, 30));
    assert.equal(results.children.length, 1);
    assert.ok(calls.some((u) => u.includes('q=Alpha')));
    assert.equal(status.textContent, '1 result');

    // ArrowDown highlights first result
    input.dispatchEvent(env.makeEvent('keydown', { key: 'ArrowDown' }));
    assert.ok(results.children[0].classList.contains('is-highlighted'));

    // Empty match state
    input.value = 'NoMatchZZZ';
    input.dispatchEvent(env.makeEvent('input', { bubbles: true }));
    await new Promise((r) => setTimeout(r, 30));
    assert.equal(results.children.length, 0);
    assert.equal(status.dataset.state, 'empty');

    // Error state
    shouldFail = true;
    input.value = 'Boom';
    input.dispatchEvent(env.makeEvent('input', { bubbles: true }));
    await new Promise((r) => setTimeout(r, 30));
    assert.equal(status.dataset.state, 'error');

    // Escape closes popup & restores focus to trigger
    input.dispatchEvent(env.makeEvent('keydown', { key: 'Escape' }));
    assert.equal(popup.hidden, true);
    assert.equal(env.documentMock.activeElement, trigger);

    // Overlay coordination closes popup
    trigger.click();
    assert.equal(popup.hidden, false);
    env.documentMock.dispatchEvent(env.makeEvent('hf-fig:overlay-close-all', { detail: { source: 'dropdown' } }));
    assert.equal(popup.hidden, true);

    // Outside pointerdown closes popup
    trigger.click();
    assert.equal(popup.hidden, false);
    const outsideEl = env.createEl('div');
    env.body.appendChild(outsideEl);
    env.documentMock.dispatchEvent(env.makeEvent('pointerdown', { target: outsideEl }));
    assert.equal(popup.hidden, true);

    ctrl.destroy();
  } finally {
    env.restore();
  }
});

test('Stage 10.8 unit: positionContextMenuAtPoint clamps within viewport and initWorkspaceContextMenus toggles normal/trashed groups', () => {
  const env = createSyntheticDomEnv();
  try {
    const projectMenu = env.createEl('div', 'context-menu');
    projectMenu.dataset.wsContextMenu = 'project';
    projectMenu._rect = { left: 0, top: 0, right: 220, bottom: 200, width: 220, height: 200 };
    projectMenu.hidden = true;

    const openLink = env.createEl('a', 'menu-item');
    openLink.setAttribute('role', 'menuitem');
    openLink.setAttribute('data-ctx-group', 'normal');
    openLink.setAttribute('data-ctx-project-open', '');
    projectMenu.appendChild(openLink);

    const dupForm = env.createEl('form', 'ws-menu-form');
    dupForm.setAttribute('data-ctx-group', 'normal');
    dupForm.setAttribute('data-ctx-project-duplicate-form', '');
    projectMenu.appendChild(dupForm);

    const restoreForm = env.createEl('form', 'ws-menu-form');
    restoreForm.setAttribute('data-ctx-group', 'trashed');
    restoreForm.setAttribute('data-ctx-project-restore-form', '');
    restoreForm.hidden = true;
    projectMenu.appendChild(restoreForm);

    env.body.appendChild(projectMenu);

    // Right-bottom corner clamping check
    env.windowMock.innerWidth = 800;
    env.windowMock.innerHeight = 600;
    const pos = positionContextMenuAtPoint(projectMenu, 790, 590);
    assert.ok(pos.left <= 800 - 220 - 8 + 1, `Expected left clamped inside viewport, got ${pos.left}`);
    assert.ok(pos.top <= 600 - 200 - 8 + 1, `Expected top clamped inside viewport, got ${pos.top}`);

    const ctxApi = initWorkspaceContextMenus({ root: env.documentMock });
    const trashedCard = env.createEl('article', 'ws-project-card');
    trashedCard.dataset.contextType = 'project';
    trashedCard.dataset.projectId = 'doc_trash_1';
    trashedCard.dataset.projectTrashed = '1';
    trashedCard.dataset.projectTitle = 'Deleted One';
    env.body.appendChild(trashedCard);

    ctxApi.openMenuForTarget(trashedCard, 120, 120);
    assert.equal(projectMenu.hidden, false);
    assert.equal(openLink.hidden, true);
    assert.equal(dupForm.hidden, true);
    assert.equal(restoreForm.hidden, false);
    assert.equal(restoreForm.action, '/files/project/doc_trash_1/restore');

    ctxApi.closeAll();
    assert.equal(projectMenu.hidden, true);
    ctxApi.destroy();
  } finally {
    env.restore();
  }
});

test('Stage 10.8 unit: Relative Activity Time, Active in, and Folder Identity formatters handle edge cases safely', () => {
  const now = Date.UTC(2026, 5, 15, 12, 0, 0);

  // Relative time bucket checks
  assert.equal(formatRelativeTime(now - 20 * 1000, now), 'Just now');
  assert.equal(formatRelativeTime(now - 60 * 1000, now), '1 minute ago');
  assert.equal(formatRelativeTime(now - 5 * 60 * 1000, now), '5 minutes ago');
  assert.equal(formatRelativeTime(now - 60 * 60 * 1000, now), '1 hour ago');
  assert.equal(formatRelativeTime(now - 2 * 60 * 60 * 1000, now), '2 hours ago');
  assert.equal(formatRelativeTime(now - 24 * 60 * 60 * 1000, now), 'Yesterday');
  assert.equal(formatRelativeTime(now - 3 * 24 * 60 * 60 * 1000, now), '3 days ago');
  assert.equal(formatRelativeTime(now - 14 * 24 * 60 * 60 * 1000, now), '2 weeks ago');
  assert.equal(formatRelativeTime(now + 120 * 1000, now), 'Just now');

  for (const invalid of [null, undefined, '', '   ', 'not-a-date', NaN, Infinity, -1, 0, false, true]) {
    assert.equal(parseValidTimestamp(invalid), null);
    assert.equal(formatRelativeTime(invalid, now), '—');
  }

  // Precedence: updated_at vs last_opened_at
  assert.equal(
    formatRelativeActivity({
      updatedAt: now - 5 * 60 * 1000,
      lastOpenedAt: now - 30 * 60 * 1000,
    }, now),
    'Edited 5 minutes ago',
  );
  assert.equal(
    formatRelativeActivity({
      updatedAt: now - 4 * 60 * 60 * 1000,
      lastOpenedAt: now - 2 * 60 * 60 * 1000,
    }, now),
    'Viewed 2 hours ago',
  );
  assert.equal(
    formatRelativeActivity({
      updatedAt: now - 24 * 60 * 60 * 1000,
      lastOpenedAt: now - 24 * 60 * 60 * 1000,
    }, now),
    'Edited yesterday',
  );
  assert.equal(
    formatRelativeActivity({ updatedAt: now - 10 * 1000, lastOpenedAt: null }, now),
    'Edited just now',
  );
  assert.equal(
    formatRelativeActivity({ updatedAt: null, lastOpenedAt: now - 3 * 24 * 60 * 60 * 1000 }, now),
    'Viewed 3 days ago',
  );
  assert.equal(formatRelativeActivity({ updatedAt: null, lastOpenedAt: 'bad' }, now), 'No activity yet');

  // Active in resolution + fallback (never status, title, or placeholder)
  assert.equal(resolveProjectActiveIn({ activePageName: 'Cover Page' }), 'Cover Page');
  assert.equal(resolveProjectActiveIn({ activePageName: '  Design Tokens  ' }), 'Design Tokens');
  assert.equal(resolveProjectActiveIn({ activePageName: null }), '—');
  assert.equal(resolveProjectActiveIn({ activePageName: '' }), '—');
  assert.equal(resolveProjectActiveIn({ activePageName: '   ' }), '—');
  assert.equal(resolveProjectActiveIn({}), '—');

  // Permanent folder identifier validation & URL formatting
  assert.equal(isValidFolderIdentifier('fld_71233590'), true);
  assert.equal(isValidFolderIdentifier('fld_08ce88e1-a15a-4937-8375-773baf12058f'), true);
  assert.equal(isValidFolderIdentifier('brand-kit-123'), false);
  assert.equal(isValidFolderIdentifier('doc_123456'), false);
  assert.equal(isValidFolderIdentifier('fld_'), false);
  assert.equal(isValidFolderIdentifier(''), false);
  assert.equal(formatFolderUrl('fld_abc123'), '/files/folder/abc123');
  assert.equal(formatFolderUrl('fld_08ce88e1-a15a-4937-8375-773baf12058f'), '/files/folder/08ce88e1-a15a-4937-8375-773baf12058f');
  assert.equal(formatFolderUrl(''), '/files');
});

test('Stage 10.8 unit: folder context menu Open Folder resolves canonical /files/f/fld_<id> URL', () => {
  const env = createSyntheticDomEnv();
  try {
    const folderMenu = env.createEl('div', 'context-menu');
    folderMenu.dataset.wsContextMenu = 'folder';
    folderMenu._rect = { left: 0, top: 0, right: 200, bottom: 160, width: 200, height: 160 };
    folderMenu.hidden = true;

    const openLink = env.createEl('a', 'menu-item');
    openLink.setAttribute('role', 'menuitem');
    openLink.setAttribute('data-ctx-folder-open', '');
    folderMenu.appendChild(openLink);
    env.body.appendChild(folderMenu);

    const folderCard = env.createEl('div', 'ws-folder-card');
    folderCard.dataset.contextType = 'folder';
    folderCard.dataset.folderId = 'fld_99887766';
    folderCard.dataset.folderSlug = 'design-kit-99887766';
    folderCard.dataset.folderHref = '/files/folder/99887766';
    env.body.appendChild(folderCard);

    const ctxApi = initWorkspaceContextMenus({ root: env.documentMock });
    ctxApi.openMenuForTarget(folderCard, 100, 100);
    assert.equal(openLink.href, '/files/folder/99887766');

    // Fallback even without data-folder-href strips fld_ and uses /files/folder/
    delete folderCard.dataset.folderHref;
    ctxApi.openMenuForTarget(folderCard, 100, 100);
    assert.equal(openLink.href, '/files/folder/99887766');

    ctxApi.destroy();
  } finally {
    env.restore();
  }
});

test('Stage 10.8 unit: clicking a page in editor sidebar persists activePageId immediately without 700ms delay', async () => {
  const root = path.resolve(process.cwd());
  const stateSrc = await readFile(path.join(root, 'apps/web/public/js/core/state.js'), 'utf8');
  const rewrittenState = stateSrc
    .replace("'/packages/document-engine/src/index.js'", JSON.stringify(pathToFileURL(path.join(root, 'packages/document-engine/src/index.js')).href))
    .replace("'/packages/editor-core/src/index.js'", JSON.stringify(pathToFileURL(path.join(root, 'packages/editor-core/src/index.js')).href));
  const stateDataUrl = `data:text/javascript;base64,${Buffer.from(rewrittenState).toString('base64')}`;

  const sidebarSrc = await readFile(path.join(root, 'apps/web/public/js/components/sidebar.js'), 'utf8');
  const rewrittenSidebar = sidebarSrc
    .replace("'../core/state.js'", JSON.stringify(stateDataUrl))
    .replace("'/packages/editor-core/src/index.js'", JSON.stringify(pathToFileURL(path.join(root, 'packages/editor-core/src/index.js')).href))
    .replace("'./layersPanel.js'", JSON.stringify(pathToFileURL(path.join(root, 'apps/web/public/js/components/layersPanel.js')).href))
    .replace("'./pagesPanel.js'", JSON.stringify(pathToFileURL(path.join(root, 'apps/web/public/js/components/pagesPanel.js')).href));
  const { initSidebar } = await import(`data:text/javascript;base64,${Buffer.from(rewrittenSidebar).toString('base64')}`);

  const env = createSyntheticDomEnv();
  const prevFetch = globalThis.fetch;
  try {
    const engine = createDocumentEngine();
    const doc = engine.createDocument({ id: 'doc_page_switch', name: 'Switch Test' });
    const page1 = engine.createPage(doc.id, { id: 'page_1', name: 'Overview', setActive: true });
    const page2 = engine.createPage(doc.id, { id: 'page_2', name: 'Checkout', setActive: false });

    const metaEl = env.createEl('script');
    metaEl.id = 'hf-frame-project-meta';
    metaEl.textContent = JSON.stringify({ id: doc.id, slug: doc.id, revision: 1 });
    env.body.appendChild(metaEl);

    const prevGetById = env.documentMock.getElementById;
    env.documentMock.getElementById = (id) => (id === 'hf-frame-project-meta' ? metaEl : prevGetById?.(id) || null);

    const csrfMeta = env.createEl('meta');
    csrfMeta.setAttribute('name', 'csrf-token');
    csrfMeta.setAttribute('content', 'csrf-test');
    env.body.appendChild(csrfMeta);

    const pagesList = env.createEl('div', 'pages-list');
    pagesList.setAttribute('data-pages-list', '');
    const btn1 = env.createEl('button', 'page-row');
    btn1.setAttribute('data-page-id', page1.id);
    const btn2 = env.createEl('button', 'page-row');
    btn2.setAttribute('data-page-id', page2.id);
    pagesList.appendChild(btn1);
    pagesList.appendChild(btn2);
    env.body.appendChild(pagesList);

    const savedPayloads = [];
    globalThis.fetch = async (url, opts) => {
      savedPayloads.push({ url, body: JSON.parse(opts.body) });
      return {
        ok: true,
        status: 200,
        json: async () => ({ revision: savedPayloads.length + 1, title: doc.name }),
      };
    };

    const bus = createEventBus();
    const state = { documentId: doc.id, engine };
    initAutosave({ state, bus });
    initSidebar({ state, bus });

    // Clicking the already-active page is a no-op (zero PUT requests)
    btn1.click();
    await new Promise((r) => setTimeout(r, 20));
    assert.equal(savedPayloads.length, 0);

    // Clicking page 2 triggers immediate PUT (faster than 700ms debounce) with activePageId = page_2
    btn2.click();
    await new Promise((r) => setTimeout(r, 30));
    assert.equal(savedPayloads.length, 1);
    assert.equal(savedPayloads[0].body.snapshot.document.activePageId, page2.id);
    assert.equal(engine.getDocument(doc.id).activePageId, page2.id);
  } finally {
    globalThis.fetch = prevFetch;
    env.restore();
  }
});

test('Stage 10.8 refinement: Active in tracks real pages.name across switch, edit, refresh, re-login, fallback, cross-user isolation, and non-mutating views', async () => {
  await withIsolatedServer(async ({ baseUrl }) => {
    const admin = await bootstrapAdminClient(baseUrl);
    const userB = await provisionStandardUser(admin, baseUrl, {
      username: 'activepageuserb',
      email: 'activepageb@example.com',
      displayName: 'Active Page User B',
      password: 'PasswordB123!',
    });

    const folder = await createFolder(admin, 'Multi Page Space');
    const multiId = await createProject(admin, 'Multi Page App', folder.id);
    const editedId = await createProject(admin, 'Edited Card');
    const fallbackId = await createProject(admin, 'Fallback Card');
    const userBProjectId = await createProject(userB, 'User B Secret Project');

    // Load Multi Page App snapshot, add 2 extra pages ("Wireframes", "Checkout Flow"), switch activePageId to "Checkout Flow"
    const { data: multiLoaded } = await admin.apiJson(`/api/projects/${multiId}`);
    const snap1 = structuredClone(multiLoaded.document);
    snap1.document.pageIds.push('page_wireframes', 'page_checkout');
    snap1.document.activePageId = 'page_checkout';
    snap1.pages.push(
      { id: 'page_wireframes', documentId: multiId, name: 'Wireframes', backgroundColor: '#3A3A3A', rootNodeIds: [], metadata: {} },
      { id: 'page_checkout', documentId: multiId, name: 'Checkout Flow', backgroundColor: '#3A3A3A', rootNodeIds: [], metadata: {} },
    );

    const saveMultiRes = await admin.apiJson(`/api/projects/${multiId}/document`, {
      method: 'PUT',
      json: { expectedRevision: multiLoaded.project.revision, snapshot: snap1 },
    });
    assert.equal(saveMultiRes.res.status, 200);

    // Edit page "Inspector Spec" inside Edited Card
    const { data: editedLoaded } = await admin.apiJson(`/api/projects/${editedId}`);
    const snap2 = structuredClone(editedLoaded.document);
    snap2.pages[0].name = 'Inspector Spec';
    const saveEditedRes = await admin.apiJson(`/api/projects/${editedId}/document`, {
      method: 'PUT',
      json: { expectedRevision: editedLoaded.project.revision, snapshot: snap2 },
    });
    assert.equal(saveEditedRes.res.status, 200);

    const { sqlite } = getDatabase();
    const now = Date.now();
    // Test timestamps on Edited Card vs Viewed Card & Fallback NULL/cross-project active_page_id tamper check
    sqlite.prepare(
      'UPDATE documents SET updated_at = ?, last_opened_at = ? WHERE id = ?',
    ).run(now - 5 * 60 * 1000, now - 2 * 60 * 60 * 1000, editedId);

    const userBPageRow = sqlite.prepare('SELECT id, name FROM pages WHERE document_id = ? LIMIT 1').get(userBProjectId);
    sqlite.prepare("UPDATE pages SET name = 'User B Private Page' WHERE id = ?").run(userBPageRow.id);

    // Force fallbackId.active_page_id to point to User B's foreign page ID -> query MUST ignore foreign page and return '—'
    sqlite.prepare(
      'UPDATE documents SET updated_at = 0, last_opened_at = NULL, active_page_id = ? WHERE id = ?',
    ).run(userBPageRow.id, fallbackId);

    const expectedMultiBefore = sqlite.prepare('SELECT updated_at, last_opened_at, active_page_id FROM documents WHERE id = ?').get(multiId);

    // Check Grid View + List View across /files, /files/recent, and folder view
    const { text: gridHtml } = await admin.getHtml('/files');
    const { text: listAllHtml } = await admin.getHtml('/files?layout=list');
    const { text: listRecentHtml } = await admin.getHtml('/files/recent?layout=list');
    const { text: listFolderHtml } = await admin.getHtml(`/files/folder/${folder.uuid}?layout=list`);

    // Listing views MUST NEVER mutate updated_at, last_opened_at, or active_page_id
    const afterMulti = sqlite.prepare('SELECT updated_at, last_opened_at, active_page_id FROM documents WHERE id = ?').get(multiId);
    assert.deepEqual(afterMulti, expectedMultiBefore, 'Workspace views must NEVER mutate document timestamps or active_page_id');

    // Grid View stays strictly 2-line minimal (no Active in / page names)
    assert.ok(gridHtml.includes('Edited 5 minutes ago'));
    assert.ok(gridHtml.includes('No activity yet'));
    assert.ok(!gridHtml.includes('Checkout Flow'), 'Grid View must not render Active in page name');
    assert.ok(!gridHtml.includes('Inspector Spec'), 'Grid View must not render Active in page name');

    // List View displays Type column (Folder / Design) across All Files, Recent, and Folder views with zero — fallback
    for (const html of [listAllHtml, listRecentHtml, listFolderHtml]) {
      assert.ok(html.includes('<th>Type</th>'));
      assert.ok(!html.includes('<th>Active in</th>'));
      assert.ok(html.includes('<td>HF Frame</td>'));
      assert.ok(!/<td>—<\/td>\s*<\/tr>/.test(html), 'Type column must never fall back to —');
    }
    assert.ok(listAllHtml.includes('<td>Folder</td>'));
    assert.ok(!listAllHtml.includes('User B Private Page'), 'Cross-user page name must NEVER leak');

    // /api/projects still tracks real activePageName with strict ownership isolation
    const { data: apiList } = await admin.apiJson('/api/projects?view=all');
    const apiMulti = apiList.projects.find((p) => p.id === multiId);
    const apiEdited = apiList.projects.find((p) => p.id === editedId);
    const apiFallback = apiList.projects.find((p) => p.id === fallbackId);
    assert.equal(apiMulti?.activePageName, 'Checkout Flow');
    assert.equal(apiEdited?.activePageName, 'Inspector Spec');
    assert.equal(apiFallback?.activePageName, null, 'Invalid/foreign active_page_id must resolve null, never leak User B page');

    // Re-login preserves state across sessions
    const freshAdmin = new TestHttpClient(baseUrl);
    await freshAdmin.refreshCsrf('/login');
    await freshAdmin.postForm('/login', { identifier: 'admin', password: 'AdminPass123!' });
    const { data: reloginApiList } = await freshAdmin.apiJson('/api/projects?view=all');
    assert.equal(reloginApiList.projects.find((p) => p.id === multiId)?.activePageName, 'Checkout Flow');

    // Deleted active page resolves null safely
    sqlite.prepare("UPDATE documents SET active_page_id = 'page_deleted_xyz' WHERE id = ?").run(multiId);
    const { data: deletedPageApiList } = await freshAdmin.apiJson('/api/projects?view=all');
    assert.equal(deletedPageApiList.projects.find((p) => p.id === multiId)?.activePageName, null);
  });
});

test('Stage 10.8 refinement: Permanent Folder URL Identity (/files/f/fld_<id>) persists across rename/move/duplicate, isolates users, and preserves 302 legacy compat', async () => {
  await withIsolatedServer(async ({ baseUrl }) => {
    const admin = await bootstrapAdminClient(baseUrl);
    const userB = await provisionStandardUser(admin, baseUrl, {
      username: 'folderuserb',
      email: 'folderb@example.com',
      displayName: 'Folder User B',
      password: 'PasswordB123!',
    });

    const parent = await createFolder(admin, 'Product Specs');
    const child = await createFolder(admin, 'Mobile Flow', parent.id);
    const projectInChild = await createProject(admin, 'iOS Screens', child.id);
    const userBFolder = await createFolder(userB, 'User B Vault');

    // 1. Folder IDs use permanent fld_ format & differ per folder
    assert.match(parent.id, FOLDER_ID_PATTERN);
    assert.match(child.id, FOLDER_ID_PATTERN);
    assert.notEqual(parent.id, child.id);

    // 2. Direct open & refresh on nested /files/folder/<uuid>?layout=list preserves route, query, breadcrumbs, sidebar, and zero /files/f/ links
    const { res: childRes, text: childHtml } = await admin.getHtml(`/files/folder/${child.uuid}?layout=list`);
    assert.equal(childRes.status, 200);
    assert.ok(childHtml.includes(`href="/files/folder/${parent.uuid}"`), 'Breadcrumb & sidebar must link parent with /files/folder/<uuid>');
    assert.ok(childHtml.includes(`data-folder-href="/files/folder/${child.uuid}"`), 'Sidebar folder item must expose /files/folder/<uuid>');
    assert.ok(childHtml.includes(`data-project-href="/files/frame/${projectInChild.replace(/^doc_/, '')}?from=${encodeURIComponent(`/files/folder/${child.uuid}?layout=list`)}"`));
    assert.ok(!childHtml.includes('href="/files/f/'), 'No HTML link may emit legacy /files/f/ URL');
    assert.ok(!childHtml.includes('data-folder-href="/files/f/'), 'No data-folder-href may emit legacy /files/f/ URL');

    // 3. Editor default back destination metadata points to canonical /files/folder/<uuid>
    const { text: editorNoFromHtml } = await admin.getHtml(`/files/frame/${projectInChild.replace(/^doc_/, '')}`);
    assert.ok(editorNoFromHtml.includes(`"backToFilesUrl":"/files/folder/${child.uuid}"`));
    assert.equal(editorNoFromHtml.includes('class="topbar-back-link"'), false);

    // 4. Rename folder keeps exact same /files/folder/<uuid> URL and still works on refresh
    const renameRes = await admin.postForm(`/files/folder/${child.id}/rename`, {
      name: 'Mobile Flow v2',
      returnTo: `/files/folder/${child.uuid}?layout=list`,
    });
    assert.equal(renameRes.status, 302);
    assert.equal(renameRes.headers.get('location'), `/files/folder/${child.uuid}?layout=list`);
    const { res: renamedGetRes, text: renamedHtml } = await admin.getHtml(`/files/folder/${child.uuid}`);
    assert.equal(renamedGetRes.status, 200);
    assert.match(renamedHtml, /Mobile Flow v2/);
    assert.match(renamedHtml, /iOS Screens/);

    // 5. Move folder keeps exact same /files/folder/<uuid> URL
    const moveRes = await admin.postForm(`/files/folder/${child.id}/move`, {
      parentId: '',
      returnTo: `/files/folder/${child.uuid}`,
    });
    assert.equal(moveRes.status, 302);
    assert.equal(moveRes.headers.get('location'), `/files/folder/${child.uuid}`);

    // 6. Duplicate folder generates brand-new permanent fld_<id> without altering original
    const { sqlite } = getDatabase();
    const adminRow = sqlite.prepare('SELECT id FROM users WHERE username = ?').get('admin');
    const dupFolder = duplicateFolder({ userId: adminRow.id, folderId: parent.id });
    assert.match(dupFolder.id, FOLDER_ID_PATTERN);
    assert.notEqual(dupFolder.id, parent.id);
    assert.equal(dupFolder.url, `/files/folder/${dupFolder.id.replace(/^fld_/, '')}`);
    const { res: dupGetRes } = await admin.getHtml(dupFolder.url);
    assert.equal(dupGetRes.status, 200);

    // 7. Backward-compatible /files/folder/:slug and /files/f/fld_<id> redirect 302 -> /files/folder/<uuid># preserving query params
    const legacyRes = await admin.request(`/files/folder/${child.slug}?layout=list&sort=title`, { redirect: 'manual' });
    assert.equal(legacyRes.status, 302);
    assert.equal(legacyRes.headers.get('location'), `/files/folder/${child.uuid}?layout=list&sort=title#`);
    const legacyFldRes = await admin.request(`/files/f/${child.id}?layout=list&sort=title`, { redirect: 'manual' });
    assert.equal(legacyFldRes.status, 302);
    assert.equal(legacyFldRes.headers.get('location'), `/files/folder/${child.uuid}?layout=list&sort=title#`);

    // 8. Legacy URL must NOT match by display name and must return 404 for unknown or cross-user folders
    const guessByNameRes = await admin.request(`/files/folder/${encodeURIComponent('Product Specs')}`, { redirect: 'manual' });
    assert.equal(guessByNameRes.status, 404);
    const crossUserLegacyRes = await admin.request(`/files/folder/${userBFolder.slug}`, { redirect: 'manual' });
    assert.equal(crossUserLegacyRes.status, 404);

    // 9. Canonical /files/folder/:uuid and legacy /files/f/:id return 404 for invalid format, unknown ID, or other user's folder
    for (const badPath of [
      '/files/folder/invalid',
      '/files/folder/12345',
      '/files/folder/doc_abc123',
      '/files/folder/fld_does_not_exist_999',
      `/files/folder/${userBFolder.uuid}`,
      '/files/f/invalid',
      `/files/f/${userBFolder.id}`,
    ]) {
      const badRes = await admin.request(badPath, { redirect: 'manual' });
      assert.equal(badRes.status, 404, `Expected 404 for ${badPath}`);
    }
  });
});

test('Stage 10.8 refinement A/B/C: cascading folder Trash, Restore (with parent fallback & isolation), Delete Forever (asset ref safety), and rollback', async () => {
  await withIsolatedServer(async ({ baseUrl }) => {
    const admin = await bootstrapAdminClient(baseUrl);
    const userB = await provisionStandardUser(admin, baseUrl, {
      username: 'cascadeuserb',
      email: 'cascadeb@example.com',
      displayName: 'Cascade User B',
      password: 'PasswordB123!',
    });

    const root = await createFolder(admin, 'Root Suite');
    const child = await createFolder(admin, 'Child Suite', root.id);
    const grand = await createFolder(admin, 'Grandchild Suite', child.id);
    const userBFolder = await createFolder(userB, 'User B Suite');

    const rootProj = await createProject(admin, 'Root Doc', root.id);
    const childProj = await createProject(admin, 'Child Doc', child.id);
    const grandProj = await createProject(admin, 'Grand Doc', grand.id);
    const otherActiveProj = await createProject(admin, 'Active Shared Asset Doc');
    const userBProj = await createProject(userB, 'User B Doc', userBFolder.id);

    const { sqlite } = getDatabase();
    const adminRow = sqlite.prepare('SELECT id FROM users WHERE username = ?').get('admin');

    // Attach 1 unique asset to grandProj and 1 shared asset to both grandProj and otherActiveProj
    const now = Date.now();
    const uniqueAssetName = `test-unique-${now}.png`;
    const sharedAssetName = `test-shared-${now}.png`;
    const uniquePath = resolveSafeStoragePath('assets', uniqueAssetName);
    const sharedPath = resolveSafeStoragePath('assets', sharedAssetName);
    fs.mkdirSync(path.dirname(uniquePath), { recursive: true });
    fs.writeFileSync(uniquePath, Buffer.from('unique-bytes'));
    fs.writeFileSync(sharedPath, Buffer.from('shared-bytes'));

    try {
      const insertAsset = sqlite.prepare(`
        INSERT INTO assets (id, user_id, document_id, file_name, mime_type, byte_size, storage_path, created_at)
        VALUES (?, ?, ?, ?, 'image/png', 12, ?, ?)
      `);
      insertAsset.run(`ast_u_${now}`, adminRow.id, grandProj, uniqueAssetName, uniqueAssetName, now);
      insertAsset.run(`ast_s1_${now}`, adminRow.id, grandProj, sharedAssetName, sharedAssetName, now);
      insertAsset.run(`ast_s2_${now}`, adminRow.id, otherActiveProj, sharedAssetName, sharedAssetName, now);

      // Permanent delete MUST fail 409 while folder is still active
      const activeDelRes = await admin.postForm(`/files/folder/${root.id}/delete`, { returnTo: '/files/trash' });
      assert.equal(activeDelRes.status, 409);

      // Cross-user Trash / Restore / Delete Forever MUST fail 404
      assert.equal((await userB.postForm(`/files/folder/${root.id}/trash`, { returnTo: '/files' })).status, 404);
      assert.equal((await userB.postForm(`/files/folder/${root.id}/restore`, { returnTo: '/files/trash' })).status, 404);
      assert.equal((await userB.postForm(`/files/folder/${root.id}/delete`, { returnTo: '/files/trash' })).status, 404);

      // A. Trash root -> cascades to child, grandchild, and ALL 3 projects while preserving parent_id & folder_id
      const trashRes = await admin.postForm(`/files/folder/${root.id}/trash`, { returnTo: `/files/folder/${root.uuid}` });
      assert.equal(trashRes.status, 302);
      assert.equal(trashRes.headers.get('location'), '/files?notice=folder-trashed');

      for (const fid of [root.id, child.id, grand.id]) {
        const fRow = sqlite.prepare('SELECT is_trashed, trashed_at, parent_id FROM folders WHERE id = ?').get(fid);
        assert.equal(fRow.is_trashed, 1, `Folder ${fid} must be trashed`);
        assert.ok(fRow.trashed_at > 0, `Folder ${fid} must set trashed_at`);
      }
      assert.equal(sqlite.prepare('SELECT parent_id FROM folders WHERE id = ?').get(child.id).parent_id, root.id);
      assert.equal(sqlite.prepare('SELECT parent_id FROM folders WHERE id = ?').get(grand.id).parent_id, child.id);

      for (const pid of [rootProj, childProj, grandProj]) {
        const pRow = sqlite.prepare('SELECT is_trashed, trashed_at, folder_id FROM documents WHERE id = ?').get(pid);
        assert.equal(pRow.is_trashed, 1, `Project ${pid} must be trashed`);
        assert.ok(pRow.trashed_at > 0, `Project ${pid} must set trashed_at`);
      }
      assert.equal(sqlite.prepare('SELECT folder_id FROM documents WHERE id = ?').get(grandProj).folder_id, grand.id);

      // Trashed folder returns 409 on /files/folder/:uuid, disappears from sidebar, search & active list
      assert.equal((await admin.getHtml(`/files/folder/${root.uuid}`)).res.status, 409);
      const { text: allAfterTrash } = await admin.getHtml('/files');
      assert.ok(!allAfterTrash.includes(`data-folder-id="${root.id}"`), 'Trashed root must disappear from active sidebar');
      assert.ok(!allAfterTrash.includes('Grand Doc'), 'Trashed descendant project must disappear from All Files');
      const searchAfterTrash = await (await admin.request('/api/projects?view=all&q=Grand')).json();
      assert.equal(searchAfterTrash.projects.length, 0);

      // Trash overview shows root trashed folder with subfolder/project counts, and canonical /files/trash/folder/:uuid browses contents
      const rootUuid = root.id.replace(/^fld_/, '');
      const rootTrashUrl = `/files/trash/folder/${rootUuid}`;
      const { res: trashOverviewRes, text: trashOverviewHtml } = await admin.getHtml('/files/trash');
      assert.equal(trashOverviewRes.status, 200);
      assert.ok(trashOverviewHtml.includes(`data-folder-id="${root.id}"`));
      assert.ok(trashOverviewHtml.includes(`data-folder-href="${rootTrashUrl}"`));
      assert.ok(trashOverviewHtml.includes('data-folder-trashed="1"'));
      assert.ok(trashOverviewHtml.includes('Empty Trash'));
      assert.ok(trashOverviewHtml.includes('Delete Forever'));

      // Legacy /files/trash/f/:id 302-redirects to canonical /files/trash/folder/:uuid preserving query
      const legacyTrashRes = await admin.request(`/files/trash/f/${root.id}?layout=list&q=Child`);
      assert.equal(legacyTrashRes.status, 302);
      assert.equal(legacyTrashRes.headers.get('location'), `${rootTrashUrl}?layout=list&q=Child#`);

      // Uppercase UUID normalizes once to lowercase canonical Trash folder URL
      const upperTrashRes = await admin.request(`/files/trash/folder/${rootUuid.toUpperCase()}?layout=list`);
      assert.equal(upperTrashRes.status, 302);
      assert.equal(upperTrashRes.headers.get('location'), `${rootTrashUrl}?layout=list#`);

      const { res: trashBrowseRes, text: trashBrowseHtml } = await admin.getHtml(rootTrashUrl);
      assert.equal(trashBrowseRes.status, 200);
      assert.ok(trashBrowseHtml.includes('Child Suite'));
      assert.ok(trashBrowseHtml.includes('Root Doc'));
      assert.ok(trashBrowseHtml.includes('Restore Folder'));

      // B. Parent fallback: restore grandchild while child & root are STILL trashed -> grandchild falls back to parent_id = NULL
      restoreFolder({ userId: adminRow.id, folderId: grand.id });
      const grandRestored = sqlite.prepare('SELECT is_trashed, trashed_at, parent_id FROM folders WHERE id = ?').get(grand.id);
      assert.equal(grandRestored.is_trashed, 0);
      assert.equal(grandRestored.trashed_at, null);
      assert.equal(grandRestored.parent_id, null, 'Restoring child whose parent is trashed must fall back to root');
      assert.equal(sqlite.prepare('SELECT is_trashed FROM documents WHERE id = ?').get(grandProj).is_trashed, 0);

      // Re-attach grandchild under child and restore full tree cleanly
      sqlite.prepare('UPDATE folders SET parent_id = ? WHERE id = ?').run(child.id, grand.id);
      trashFolder({ userId: adminRow.id, folderId: grand.id });
      const restoreRes = await admin.postForm(`/files/folder/${root.id}/restore`, { returnTo: rootTrashUrl });
      assert.equal(restoreRes.status, 302);
      assert.equal(restoreRes.headers.get('location'), '/files/trash?notice=folder-restored');

      for (const fid of [root.id, child.id, grand.id]) {
        const fRow = sqlite.prepare('SELECT is_trashed, trashed_at FROM folders WHERE id = ?').get(fid);
        assert.equal(fRow.is_trashed, 0);
        assert.equal(fRow.trashed_at, null);
      }
      assert.equal(sqlite.prepare('SELECT parent_id FROM folders WHERE id = ?').get(grand.id).parent_id, child.id);
      for (const pid of [rootProj, childProj, grandProj]) {
        assert.equal(sqlite.prepare('SELECT is_trashed FROM documents WHERE id = ?').get(pid).is_trashed, 0);
      }

      // Transaction rollback check on trashFolder failure (trigger aborts halfway through)
      sqlite.exec(`
        CREATE TEMP TRIGGER fail_doc_trash BEFORE UPDATE OF is_trashed ON documents
        WHEN NEW.id = '${grandProj}' AND NEW.is_trashed = 1
        BEGIN SELECT RAISE(ABORT, 'simulated trash failure'); END;
      `);
      assert.throws(() => trashFolder({ userId: adminRow.id, folderId: root.id }), /simulated trash failure/);
      sqlite.exec('DROP TRIGGER IF EXISTS fail_doc_trash;');
      assert.equal(sqlite.prepare('SELECT is_trashed FROM folders WHERE id = ?').get(root.id).is_trashed, 0, 'Rollback must leave root active');
      assert.equal(sqlite.prepare('SELECT is_trashed FROM documents WHERE id = ?').get(rootProj).is_trashed, 0, 'Rollback must leave rootProj active');

      // C. Trash again -> rollback test on permanentlyDeleteFolder -> then real permanent delete
      trashFolder({ userId: adminRow.id, folderId: root.id });
      sqlite.exec(`
        CREATE TEMP TRIGGER fail_folder_delete BEFORE DELETE ON folders
        WHEN OLD.id = '${root.id}'
        BEGIN SELECT RAISE(ABORT, 'simulated delete failure'); END;
      `);
      assert.throws(() => permanentlyDeleteFolder({ userId: adminRow.id, folderId: root.id, requireTrashed: true }), /simulated delete failure/);
      sqlite.exec('DROP TRIGGER IF EXISTS fail_folder_delete;');
      assert.ok(sqlite.prepare('SELECT id FROM folders WHERE id = ?').get(grand.id), 'Rollback must keep descendant folder');
      assert.ok(fs.existsSync(uniquePath), 'Rollback must NEVER unlink disk asset');

      // Real permanent delete removes subtree + unique asset, keeps shared asset referenced by otherActiveProj, keeps User B untouched
      const permDelRes = await admin.postForm(`/files/folder/${root.id}/delete`, { returnTo: rootTrashUrl });
      assert.equal(permDelRes.status, 302);
      assert.equal(permDelRes.headers.get('location'), '/files/trash?notice=folder-deleted-permanently');

      assert.equal(sqlite.prepare('SELECT id FROM folders WHERE id = ?').get(root.id), undefined);
      assert.equal(sqlite.prepare('SELECT id FROM folders WHERE id = ?').get(child.id), undefined);
      assert.equal(sqlite.prepare('SELECT id FROM folders WHERE id = ?').get(grand.id), undefined);
      assert.equal(sqlite.prepare('SELECT id FROM documents WHERE id = ?').get(rootProj), undefined);
      assert.equal(sqlite.prepare('SELECT id FROM documents WHERE id = ?').get(childProj), undefined);
      assert.equal(sqlite.prepare('SELECT id FROM documents WHERE id = ?').get(grandProj), undefined);
      assert.ok(sqlite.prepare('SELECT id FROM documents WHERE id = ?').get(otherActiveProj));
      assert.ok(sqlite.prepare('SELECT id FROM documents WHERE id = ?').get(userBProj));
      assert.equal(fs.existsSync(uniquePath), false, 'Unreferenced asset file must be deleted post-commit');
      assert.equal(fs.existsSync(sharedPath), true, 'Shared asset still referenced by active project must remain on disk');
    } finally {
      if (fs.existsSync(uniquePath)) fs.unlinkSync(uniquePath);
      if (fs.existsSync(sharedPath)) fs.unlinkSync(sharedPath);
    }
  });
});

test('Stage 10.8 refinement D: Left sidebar renders accessible root-only folder tree without projects or trashed folders', async () => {
  await withIsolatedServer(async ({ baseUrl }) => {
    const admin = await bootstrapAdminClient(baseUrl);
    const userB = await provisionStandardUser(admin, baseUrl, {
      username: 'treeuserb',
      email: 'treeb@example.com',
      displayName: 'Tree User B',
      password: 'PasswordB123!',
    });

    const rootA = await createFolder(admin, 'Design System');
    const childA = await createFolder(admin, 'Components', rootA.id);
    const grandA = await createFolder(admin, 'Buttons', childA.id);
    const trashedRoot = await createFolder(admin, 'Archived Branch');
    await createProject(admin, 'Secret Project Inside Root', rootA.id);
    await createFolder(userB, 'User B Hidden Root');
    await admin.postForm(`/files/folder/${trashedRoot.id}/trash`, { returnTo: '/files' });

    const { text: allHtml } = await admin.getHtml('/files');
    const treeStart = allHtml.indexOf('class="ws-folder-tree"');
    const treeEnd = allHtml.indexOf('</aside>', treeStart);
    assert.ok(treeStart > 0 && treeEnd > treeStart);
    const sidebarTreeHtml = allHtml.slice(treeStart, treeEnd);

    assert.ok(sidebarTreeHtml.includes('role="tree"'));
    assert.ok(sidebarTreeHtml.includes('role="treeitem"'));
    assert.ok(sidebarTreeHtml.includes(`href="/files/folder/${rootA.uuid}"`));
    assert.ok(sidebarTreeHtml.includes(`id="ws-tree-children-${rootA.id}"`));
    assert.match(sidebarTreeHtml, new RegExp(`id="ws-tree-children-${rootA.id}"[\\s\\S]*?hidden`), 'Nested child list must start collapsed (hidden)');
    assert.ok(!sidebarTreeHtml.includes('Secret Project Inside Root'), 'Sidebar tree must NEVER render projects');
    assert.ok(!sidebarTreeHtml.includes('Archived Branch'), 'Sidebar tree must NEVER render trashed folders');
    assert.ok(!sidebarTreeHtml.includes('User B Hidden Root'), 'Sidebar tree must isolate other users folders');

    // Active deeply nested folder auto-reveals its ancestor chain in SSR HTML without mutating DB
    const { text: grandHtml } = await admin.getHtml(`/files/folder/${grandA.uuid}`);
    const grandTreeHtml = grandHtml.slice(grandHtml.indexOf('data-folder-tree'), grandHtml.indexOf('</aside>'));
    assert.match(grandTreeHtml, new RegExp(`data-folder-id="${rootA.id}"[\\s\\S]*?aria-expanded="true"`));
    assert.match(grandTreeHtml, new RegExp(`data-folder-id="${childA.id}"[\\s\\S]*?aria-expanded="true"`));
    assert.ok(grandTreeHtml.includes(`aria-current="page"`));
  });
});

test('Stage 10.8 refinement D unit: initFolderTree toggles expand/collapse, persists per-user localStorage, and supports Arrow keys', () => {
  const env = createSyntheticDomEnv();
  const storeMap = new Map();
  const fakeStorage = {
    getItem: (k) => (storeMap.has(k) ? storeMap.get(k) : null),
    setItem: (k, v) => { storeMap.set(k, String(v)); },
  };
  try {
    const tree = env.createEl('ul', 'ws-folder-tree');
    tree.setAttribute('role', 'tree');
    tree.setAttribute('data-folder-tree', '');
    tree.setAttribute('data-user-id', 'usr_alpha');

    const rootItem = env.createEl('li', 'ws-tree-item');
    rootItem.setAttribute('role', 'treeitem');
    rootItem.setAttribute('data-tree-item', '');
    rootItem.setAttribute('data-folder-id', 'fld_root');
    rootItem.setAttribute('data-has-children', '1');
    rootItem.setAttribute('aria-expanded', 'false');

    const rootRow = env.createEl('div', 'ws-tree-row');
    const toggleBtn = env.createEl('button', 'ws-tree-toggle');
    toggleBtn.setAttribute('data-tree-toggle', '');
    toggleBtn.setAttribute('aria-expanded', 'false');
    const rootLink = env.createEl('a', 'ws-tree-link');
    rootLink.href = '/files/f/fld_root';
    rootRow.appendChild(toggleBtn);
    rootRow.appendChild(rootLink);

    const childList = env.createEl('ul', 'ws-tree-children');
    childList.setAttribute('data-tree-children', '');
    childList.hidden = true;

    const childItem = env.createEl('li', 'ws-tree-item');
    childItem.setAttribute('role', 'treeitem');
    childItem.setAttribute('data-tree-item', '');
    childItem.setAttribute('data-folder-id', 'fld_child');
    childItem.setAttribute('data-has-children', '0');
    const childRow = env.createEl('div', 'ws-tree-row');
    const childLink = env.createEl('a', 'ws-tree-link');
    childLink.href = '/files/f/fld_child';
    childRow.appendChild(childLink);
    childItem.appendChild(childRow);
    childList.appendChild(childItem);

    rootItem.appendChild(rootRow);
    rootItem.appendChild(childList);
    tree.appendChild(rootItem);
    env.body.appendChild(tree);

    // Patch :scope selector resolution cleanly for synthetic DOM
    const origQS = rootItem.querySelector.bind(rootItem);
    rootItem.querySelector = (sel) => {
      if (sel === ':scope > .ws-tree-row > [data-tree-toggle]') return toggleBtn;
      if (sel === ':scope > [data-tree-children]') return childList;
      if (sel === ':scope > .ws-tree-row > .ws-tree-link') return rootLink;
      if (sel === ':scope > [data-tree-children] > [data-tree-item] > .ws-tree-row > .ws-tree-link') return childLink;
      return origQS(sel);
    };
    const origChildQS = childItem.querySelector.bind(childItem);
    childItem.querySelector = (sel) => {
      if (sel === ':scope > .ws-tree-row > .ws-tree-link') return childLink;
      return origChildQS(sel);
    };

    const ctrl = initFolderTree({ root: env.documentMock, storage: fakeStorage });
    assert.equal(childList.hidden, true);
    assert.equal(toggleBtn.getAttribute('aria-expanded'), 'false');

    // Expand via chevron click persists under user-scoped key
    toggleBtn.click();
    assert.equal(childList.hidden, false);
    assert.equal(rootItem.getAttribute('aria-expanded'), 'true');
    assert.equal(toggleBtn.getAttribute('aria-expanded'), 'true');
    const savedKey = buildSidebarStorageKey('usr_alpha');
    assert.deepEqual(JSON.parse(storeMap.get(savedKey)), ['fld_root']);
    assert.equal(storeMap.has(buildSidebarStorageKey('usr_beta')), false);

    // Collapse via ArrowLeft, re-expand via ArrowRight
    rootLink.dispatchEvent(env.makeEvent('keydown', { key: 'ArrowLeft', bubbles: true }));
    assert.equal(childList.hidden, true);
    rootLink.dispatchEvent(env.makeEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    assert.equal(childList.hidden, false);

    ctrl.destroy();
  } finally {
    env.restore();
  }
});

test('Stage 10.8 refinement E/F: Recent locks last_opened_at DESC with zero sort UI; All Files & Folder expose exactly 6 sort options', async () => {
  await withIsolatedServer(async ({ baseUrl }) => {
    const admin = await bootstrapAdminClient(baseUrl);
    const folder = await createFolder(admin, 'Sort Space');
    const p10 = await createProject(admin, 'File 10', folder.id);
    const p2 = await createProject(admin, 'File 2', folder.id);
    const pAlpha = await createProject(admin, 'alpha', folder.id);
    const pUnopenedNew = await createProject(admin, 'Zeta Unopened Newer', folder.id);
    const pUnopenedOld = await createProject(admin, 'Beta Unopened Older', folder.id);

    const { sqlite } = getDatabase();
    const tBase = Date.UTC(2026, 5, 10, 12, 0, 0);
    // File 10: oldest created, newest updated, opened 2nd
    sqlite.prepare('UPDATE documents SET created_at = ?, updated_at = ?, last_opened_at = ? WHERE id = ?')
      .run(tBase + 1000, tBase + 9000, tBase + 5000, p10);
    // File 2: middle created, oldest updated, opened MOST RECENT
    sqlite.prepare('UPDATE documents SET created_at = ?, updated_at = ?, last_opened_at = ? WHERE id = ?')
      .run(tBase + 3000, tBase + 2000, tBase + 10000, p2);
    // alpha: newest created, middle updated, opened 3rd
    sqlite.prepare('UPDATE documents SET created_at = ?, updated_at = ?, last_opened_at = ? WHERE id = ?')
      .run(tBase + 5000, tBase + 6000, tBase + 3000, pAlpha);
    // Unopened projects (last_opened_at = NULL) fall after opened ones ordered by updated_at DESC
    sqlite.prepare('UPDATE documents SET created_at = ?, updated_at = ?, last_opened_at = NULL WHERE id = ?')
      .run(tBase + 2000, tBase + 8000, pUnopenedNew);
    sqlite.prepare('UPDATE documents SET created_at = ?, updated_at = ?, last_opened_at = NULL WHERE id = ?')
      .run(tBase + 4000, tBase + 1000, pUnopenedOld);

    // Verify exported sort options contract strictly has ONLY the 6 approved options
    assert.equal(DEFAULT_WORKSPACE_SORT, 'name-asc');
    assert.deepEqual(
      WORKSPACE_SORT_OPTIONS.map((o) => o.value),
      ['name-asc', 'name-desc', 'created-desc', 'created-asc', 'updated-desc', 'updated-asc'],
    );
    assert.equal(normalizeWorkspaceSort('recent'), 'name-asc');
    assert.equal(normalizeWorkspaceSort('last-viewed'), 'name-asc');
    assert.equal(normalizeWorkspaceSort('popular'), 'name-asc');

    // E. Recent page has ZERO sort UI, ignores ?sort= / ?order=, and preserves last_opened_at DESC + NULL last
    const snapshotBefore = sqlite.prepare('SELECT id, last_opened_at, updated_at FROM documents ORDER BY id').all();
    const { text: recentHtml } = await admin.getHtml('/files/recent?sort=name-asc&order=asc');
    assert.ok(!recentHtml.includes('data-dropdown-id="workspace-sort"'), 'Recent must have zero sort dropdown');
    assert.ok(!recentHtml.includes('name="sort"'), 'Recent must have zero sort form input');
    assert.ok(!recentHtml.includes('sort='), 'Recent links must not include sort= query param');
    assert.ok(recentHtml.includes('Projects you opened most recently across HF Studio.'));

    const extractOrder = (html) => [...html.matchAll(/data-project-id="(doc_[^"]+)"/g)].map((m) => m[1]);
    assert.deepEqual(extractOrder(recentHtml), [p2, p10, pAlpha, pUnopenedNew, pUnopenedOld]);

    // Trash also has ZERO sort UI
    const { text: trashHtml } = await admin.getHtml('/files/trash');
    assert.ok(!trashHtml.includes('data-dropdown-id="workspace-sort"'), 'Trash must have zero sort dropdown');
    assert.ok(!trashHtml.includes('name="sort"'), 'Trash must have zero sort input');

    // F. All Files & Folder views render Stage 10.7 grouped Sort dropdown with ONLY 6 options & zero Last Viewed
    const { text: defaultAllHtml } = await admin.getHtml('/files');
    assert.ok(defaultAllHtml.includes('data-dropdown-id="workspace-sort"'));
    assert.match(defaultAllHtml, /<span\s*>Alphabetical<\/span>/);
    assert.ok(!defaultAllHtml.includes('Name: A–Z'));
    assert.ok(!/Last Viewed|Recently Viewed|Popular/i.test(defaultAllHtml.slice(defaultAllHtml.indexOf('data-dropdown-id="workspace-sort"'), defaultAllHtml.indexOf('class="ws-layout-switch"'))));
    assert.deepEqual(extractOrder(defaultAllHtml), [pAlpha, pUnopenedOld, p2, p10, pUnopenedNew]);

    const { text: nameDescHtml } = await admin.getHtml(`/files/folder/${folder.uuid}?sort=name-desc`);
    assert.deepEqual(extractOrder(nameDescHtml), [pUnopenedNew, p10, p2, pUnopenedOld, pAlpha]);

    const { text: createdDescHtml } = await admin.getHtml('/files?sort=created-desc');
    assert.deepEqual(extractOrder(createdDescHtml), [pAlpha, pUnopenedOld, p2, pUnopenedNew, p10]);

    const { text: createdAscHtml } = await admin.getHtml('/files?sort=created-asc');
    assert.deepEqual(extractOrder(createdAscHtml), [p10, pUnopenedNew, p2, pUnopenedOld, pAlpha]);

    const { text: updatedDescHtml } = await admin.getHtml('/files?sort=updated-desc');
    assert.deepEqual(extractOrder(updatedDescHtml), [p10, pUnopenedNew, pAlpha, p2, pUnopenedOld]);

    const { text: updatedAscHtml } = await admin.getHtml('/files?sort=updated-asc');
    assert.deepEqual(extractOrder(updatedAscHtml), [pUnopenedOld, p2, pAlpha, pUnopenedNew, p10]);

    // Invalid sort param falls back safely to default Alphabetical (name-asc) without mutating DB
    const { text: invalidSortHtml } = await admin.getHtml('/files?sort=last-viewed');
    assert.deepEqual(extractOrder(invalidSortHtml), [pAlpha, pUnopenedOld, p2, p10, pUnopenedNew]);

    const snapshotAfter = sqlite.prepare('SELECT id, last_opened_at, updated_at FROM documents ORDER BY id').all();
    assert.deepEqual(snapshotAfter, snapshotBefore, 'Listing, Recent, and sorting must NEVER mutate last_opened_at or updated_at');

    // Only opening a project in editor updates last_opened_at
    const { res: openRes } = await admin.getHtml(`/files/frame/${pUnopenedOld.replace(/^doc_/, '')}`);
    assert.equal(openRes.status, 200);
    const openedRow = sqlite.prepare('SELECT last_opened_at FROM documents WHERE id = ?').get(pUnopenedOld);
    assert.ok(openedRow.last_opened_at > tBase + 10000, 'Opening project in editor must update last_opened_at');
  });
});

test('Stage 10.8 refinement unit: folder context menu toggles normal vs trashed groups and exact Delete Forever copy', () => {
  const env = createSyntheticDomEnv();
  try {
    const folderMenu = env.createEl('div', 'context-menu');
    folderMenu.dataset.wsContextMenu = 'folder';
    folderMenu._rect = { left: 0, top: 0, right: 200, bottom: 180, width: 200, height: 180 };
    folderMenu.hidden = true;

    const openLink = env.createEl('a', 'menu-item');
    openLink.setAttribute('data-ctx-folder-open', '');
    const dupForm = env.createEl('form');
    dupForm.setAttribute('data-ctx-group', 'normal');
    dupForm.setAttribute('data-ctx-folder-duplicate-form', '');
    const trashForm = env.createEl('form');
    trashForm.setAttribute('data-ctx-group', 'normal');
    trashForm.setAttribute('data-ctx-folder-trash-form', '');
    const restoreForm = env.createEl('form');
    restoreForm.setAttribute('data-ctx-group', 'trashed');
    restoreForm.setAttribute('data-ctx-folder-restore-form', '');
    restoreForm.hidden = true;
    const delForeverBtn = env.createEl('button');
    delForeverBtn.setAttribute('data-ctx-group', 'trashed');
    delForeverBtn.setAttribute('data-ctx-modal', 'confirm-danger');
    delForeverBtn.hidden = true;

    folderMenu.appendChild(openLink);
    folderMenu.appendChild(dupForm);
    folderMenu.appendChild(trashForm);
    folderMenu.appendChild(restoreForm);
    folderMenu.appendChild(delForeverBtn);
    env.body.appendChild(folderMenu);

    const capturedModal = [];
    const ctxApi = initWorkspaceContextMenus({
      root: env.documentMock,
      modalApi: { openModal: (name, payload) => capturedModal.push({ name, payload }) },
    });

    const trashedFolder = env.createEl('div', 'ws-folder-card');
    trashedFolder.dataset.contextType = 'folder';
    trashedFolder.dataset.folderId = 'fld_tr_1';
    trashedFolder.dataset.folderName = 'Old Folder';
    trashedFolder.dataset.folderTrashed = '1';
    env.body.appendChild(trashedFolder);

    ctxApi.openMenuForTarget(trashedFolder, 100, 100);
    assert.equal(openLink.href, '/files/trash/folder/tr_1');
    assert.equal(dupForm.hidden, true);
    assert.equal(trashForm.hidden, true);
    assert.equal(restoreForm.hidden, false);
    assert.equal(restoreForm.action, '/files/folder/fld_tr_1/restore');
    assert.equal(delForeverBtn.hidden, false);

    delForeverBtn.click();
    assert.equal(capturedModal.length, 1);
    assert.equal(capturedModal[0].name, 'confirm-danger');
    assert.equal(capturedModal[0].payload.dangerAction, '/files/folder/fld_tr_1/delete');
    assert.equal(
      capturedModal[0].payload.dangerCopy,
      'Delete this folder and all its contents permanently? This action cannot be undone.',
    );

    ctxApi.destroy();
  } finally {
    env.restore();
  }
});

