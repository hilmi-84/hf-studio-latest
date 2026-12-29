import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { getDatabase } from '../apps/server/src/database/client.js';
import { resolveSafeStoragePath } from '../apps/server/src/storage/paths.js';
import {
  buildHierarchicalFolders,
  createFolder,
  createProject,
  moveFoldersBatch,
  permanentlyDeleteTrashBatch,
  restoreTrashBatch,
  searchWorkspace,
  trashFolder,
  trashProject,
} from '../apps/server/src/services/projectService.js';
import { saveProjectThumbnail } from '../apps/server/src/services/thumbnailService.js';
import { initWorkspaceSearch } from '../apps/web/public/js/components/workspaceSearch.js';
import {
  buildHierarchicalFolderList,
  initWorkspaceContextMenus,
  initWorkspaceModals,
  initWorkspaceSelection,
  reconcileSidebarFolderTreeAndSelects,
} from '../apps/web/public/js/pages/files.js';
import {
  TestHttpClient,
  bootstrapAdminClient,
  withIsolatedServer,
} from './helpers/testServer.js';

function createValidPngBuffer(fillByte = 0x33) {
  return Buffer.from([
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
    0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
    0x00, 0x00, 0x02, 0x80, 0x00, 0x00, 0x01, 0x90,
    fillByte, 0x06, 0x00, 0x00, 0x00, 0x11, 0x22, 0x33,
  ]);
}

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

function getUserIdByUsername(username) {
  const { sqlite } = getDatabase();
  return sqlite.prepare('SELECT id FROM users WHERE username = ?').get(username)?.id || null;
}

function createSyntheticDom() {
  const prevDoc = globalThis.document;
  const prevWin = globalThis.window;
  const prevNav = globalThis.navigator;
  const prevCustomEvent = globalThis.CustomEvent;
  const docListeners = new Map();
  const winListeners = new Map();
  const storageMap = new Map();

  function addTo(map, type, fn, opts) {
    const capture = typeof opts === 'boolean' ? opts : Boolean(opts?.capture);
    if (!map.has(type)) map.set(type, []);
    map.get(type).push({ fn, capture });
  }

  function removeFrom(map, type, fn, opts) {
    const capture = typeof opts === 'boolean' ? opts : Boolean(opts?.capture);
    const arr = map.get(type) || [];
    map.set(type, arr.filter((e) => e.fn !== fn || e.capture !== capture));
  }

  function dispatchFrom(map, event, defaultTarget) {
    const evt = {
      preventDefault() { this.defaultPrevented = true; },
      stopPropagation() { this.stopped = true; },
      defaultPrevented: false,
      stopped: false,
      target: defaultTarget,
      ...event,
    };
    for (const entry of [...(map.get(evt.type) || [])]) {
      entry.fn(evt);
      if (evt.stopped) break;
    }
    return evt;
  }

  function matchesSimple(el, sel) {
    const tagMatch = sel.match(/^([a-zA-Z0-9-]+)/);
    const idMatches = [...sel.matchAll(/#([a-zA-Z0-9_-]+)/g)];
    const classMatches = [...sel.matchAll(/\.([a-zA-Z0-9_-]+)/g)];
    const attrMatches = [...sel.matchAll(/\[([^\]=]+)(?:="([^"]*)")?\]/g)];
    if (tagMatch && el.tagName !== tagMatch[1].toUpperCase()) return false;
    for (const im of idMatches) {
      if (el.id !== im[1]) return false;
    }
    for (const cm of classMatches) {
      if (!el.classList.contains(cm[1])) return false;
    }
    for (const am of attrMatches) {
      const k = am[1];
      const expected = am[2];
      const actual = el.getAttribute(k);
      if (expected === undefined) {
        if (actual === null) return false;
      } else if (actual !== expected) {
        return false;
      }
    }
    return true;
  }

  function matchesSelector(el, selector) {
    if (!selector) return false;
    if (selector.includes(',')) {
      return selector.split(',').some((part) => matchesSelector(el, part.trim()));
    }
    if (selector.startsWith(':scope > ')) {
      return false;
    }
    return matchesSimple(el, selector);
  }

  function createClassList(el) {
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
      contains: (name) => set.has(name),
    };
  }

  function createEl(tag, initialClass = '') {
    const listeners = new Map();
    const attrs = new Map();
    const children = [];
    const el = {
      _listeners: listeners,
      tagName: tag.toUpperCase(),
      id: '',
      type: tag === 'button' ? 'button' : '',
      name: '',
      value: '',
      href: '',
      action: '',
      disabled: false,
      hidden: false,
      draggable: false,
      isContentEditable: false,
      textContent: '',
      scrollLeft: 0,
      scrollTop: 0,
      scrollHeight: 1200,
      clientWidth: 800,
      clientHeight: 600,
      parentNode: null,
      get parentElement() {
        return this.parentNode;
      },
      dataset: {},
      style: {},
      children,
      _rect: { left: 0, top: 0, right: 200, bottom: 40, width: 200, height: 40 },
      _className: '',
      classList: null,
      get className() {
        return this._className;
      },
      set className(val) {
        const next = String(val || '');
        this._className = next;
        this.classList._set.clear();
        for (const c of next.split(/\s+/).filter(Boolean)) this.classList._set.add(c);
      },
      get firstChild() {
        return children[0] || null;
      },
      get options() {
        return children.filter((c) => c.tagName === 'OPTION');
      },
      select() {},
      scrollIntoView() {},
      focus() {
        globalThis.document.activeElement = el;
      },
      getAttribute(k) {
        if (k === 'id') return this.id || null;
        if (k.startsWith('data-')) {
          const camel = k.slice(5).replace(/-([a-z])/g, (_, ch) => ch.toUpperCase());
          if (Object.prototype.hasOwnProperty.call(this.dataset, camel)) {
            return String(this.dataset[camel]);
          }
        }
        return attrs.has(k) ? attrs.get(k) : null;
      },
      setAttribute(k, v) {
        const s = String(v);
        if (k === 'id') this.id = s;
        if (k === 'class') {
          this.className = s;
          return;
        }
        if (k.startsWith('data-')) {
          const camel = k.slice(5).replace(/-([a-z])/g, (_, ch) => ch.toUpperCase());
          this.dataset[camel] = s;
        }
        attrs.set(k, s);
      },
      removeAttribute(k) {
        attrs.delete(k);
        if (k.startsWith('data-')) {
          const camel = k.slice(5).replace(/-([a-z])/g, (_, ch) => ch.toUpperCase());
          delete this.dataset[camel];
        }
      },
      getBoundingClientRect() {
        return { ...el._rect };
      },
      appendChild(child) {
        if (child.parentNode && child.parentNode !== el) {
          child.parentNode.removeChild(child);
        }
        child.parentNode = el;
        if (!children.includes(child)) children.push(child);
        if (el.tagName === 'SELECT' && child.tagName === 'OPTION' && !el.value) {
          el.value = child.value;
        }
        return child;
      },
      insertBefore(newChild, refChild) {
        if (newChild.parentNode) newChild.parentNode.removeChild(newChild);
        newChild.parentNode = el;
        const idx = refChild ? children.indexOf(refChild) : -1;
        if (idx >= 0) children.splice(idx, 0, newChild);
        else children.push(newChild);
        return newChild;
      },
      removeChild(child) {
        const idx = children.indexOf(child);
        if (idx >= 0) {
          children.splice(idx, 1);
          child.parentNode = null;
        }
        return child;
      },
      replaceChildren(...nodes) {
        for (const c of [...children]) c.parentNode = null;
        children.length = 0;
        for (const n of nodes) el.appendChild(n);
      },
      remove() {
        if (el.parentNode) el.parentNode.removeChild(el);
      },
      contains(other) {
        if (other === el) return true;
        return children.some((c) => c === other || c.contains?.(other));
      },
      addEventListener(type, fn, opts) {
        addTo(listeners, type, fn, opts);
      },
      removeEventListener(type, fn, opts) {
        removeFrom(listeners, type, fn, opts);
      },
      dispatchEvent(event) {
        const evt = {
          preventDefault() { this.defaultPrevented = true; },
          stopPropagation() { this.stopped = true; },
          defaultPrevented: false,
          stopped: false,
          target: el,
          ...event,
        };
        let cur = el;
        while (cur && !evt.stopped) {
          const curListeners = cur._listeners?.get(evt.type) || [];
          for (const entry of [...curListeners]) {
            entry.fn(evt);
            if (evt.stopped) break;
          }
          cur = cur.parentNode;
        }
        return evt;
      },
      click() {
        return el.dispatchEvent({ type: 'click', button: 0, target: el });
      },
      closest(selector) {
        let cur = el;
        while (cur) {
          if (matchesSelector(cur, selector)) return cur;
          cur = cur.parentNode;
        }
        return null;
      },
      querySelectorAll(selector) {
        if (selector.startsWith(':scope > ')) {
          const chain = selector.slice(':scope > '.length).split('>').map((s) => s.trim()).filter(Boolean);
          let level = [el];
          for (const part of chain) {
            const next = [];
            for (const host of level) {
              for (const child of host.children || []) {
                if (matchesSimple(child, part)) next.push(child);
              }
            }
            level = next;
          }
          return level;
        }
        const results = [];
        const walk = (node) => {
          for (const child of node.children || []) {
            if (matchesSelector(child, selector)) results.push(child);
            walk(child);
          }
        };
        walk(el);
        return results;
      },
      querySelector(selector) {
        return el.querySelectorAll(selector)[0] || null;
      },
    };
    el.classList = createClassList(el);
    if (initialClass) el.className = initialClass;
    return el;
  }

  const body = createEl('body');
  const doc = {
    body,
    activeElement: body,
    createElement: (tag) => createEl(tag),
    createElementNS: (_ns, tag) => createEl(tag),
    querySelector: (sel) => body.querySelector(sel),
    querySelectorAll: (sel) => body.querySelectorAll(sel),
    addEventListener: (type, fn, opts) => addTo(docListeners, type, fn, opts),
    removeEventListener: (type, fn, opts) => removeFrom(docListeners, type, fn, opts),
    dispatchEvent: (evt) => dispatchFrom(docListeners, evt, evt.target || body),
  };

  const win = {
    innerWidth: 1280,
    innerHeight: 800,
    location: { href: 'http://127.0.0.1:3000/files', search: '', reload() {} },
    localStorage: {
      getItem: (k) => (storageMap.has(k) ? storageMap.get(k) : null),
      setItem: (k, v) => storageMap.set(k, String(v)),
      removeItem: (k) => storageMap.delete(k),
    },
    addEventListener: (type, fn, opts) => addTo(winListeners, type, fn, opts),
    removeEventListener: (type, fn, opts) => removeFrom(winListeners, type, fn, opts),
    dispatchEvent: (evt) => dispatchFrom(winListeners, evt, win),
  };

  class FakeCustomEvent {
    constructor(type, init = {}) {
      this.type = type;
      this.detail = init.detail || {};
    }
  }

  globalThis.document = doc;
  globalThis.window = win;
  globalThis.CustomEvent = FakeCustomEvent;
  if (!globalThis.navigator) {
    Object.defineProperty(globalThis, 'navigator', { value: { platform: 'Linux' }, configurable: true });
  }

  return {
    createEl,
    body,
    doc,
    win,
    storageMap,
    restore() {
      globalThis.document = prevDoc;
      globalThis.window = prevWin;
      globalThis.CustomEvent = prevCustomEvent;
      if (prevNav === undefined) {
        delete globalThis.navigator;
      } else {
        Object.defineProperty(globalThis, 'navigator', { value: prevNav, configurable: true });
      }
    },
  };
}

test('Stage 12.3: buildHierarchicalFolders handles depth, sorting, and corrupt parent cycles safely', () => {
  const ordered = buildHierarchicalFolders([
    { id: 'fld_b', name: 'Bravo', parentId: null, isTrashed: false },
    { id: 'fld_a', name: 'Alpha', parentId: null, isTrashed: false },
    { id: 'fld_a2', name: 'Sub Two', parentId: 'fld_a', isTrashed: false },
    { id: 'fld_a1', name: 'Sub One', parentId: 'fld_a', isTrashed: false },
    { id: 'fld_cycle1', name: 'Cycle 1', parentId: 'fld_cycle2', isTrashed: false },
    { id: 'fld_cycle2', name: 'Cycle 2', parentId: 'fld_cycle1', isTrashed: false },
    { id: 'fld_trashed', name: 'Trashed', parentId: null, isTrashed: true },
  ]);

  assert.deepEqual(
    ordered.map((f) => ({ id: f.id, depth: f.depth })),
    [
      { id: 'fld_b', depth: 0 },
      { id: 'fld_a', depth: 0 },
      { id: 'fld_a2', depth: 1 },
      { id: 'fld_a1', depth: 1 },
      { id: 'fld_cycle1', depth: 0 },
      { id: 'fld_cycle2', depth: 1 },
    ],
  );
  assert.ok(ordered[2].indentedLabel.includes('└ Sub Two'));
  assert.ok(ordered[3].indentedLabel.includes('└ Sub One'));
  assert.equal(ordered.some((f) => f.id === 'fld_trashed'), false);
});

test('Stage 12.3: Scoped search (All/Recent/Folder/Trash), read-only invariant, cross-user isolation, and SSR parity', async () => {
  await withIsolatedServer(async ({ baseUrl }) => {
    const admin = await bootstrapAdminClient(baseUrl);
    const alice = await provisionStandardUser(admin, baseUrl, {
      username: 'alice123',
      email: 'alice123@hf-fig.local',
      displayName: 'Alice Search',
      password: 'AlicePassword123!',
    });
    const bob = await provisionStandardUser(admin, baseUrl, {
      username: 'bob123',
      email: 'bob123@hf-fig.local',
      displayName: 'Bob Other',
      password: 'BobPassword123!',
    });

    const aliceId = getUserIdByUsername('alice123');
    const bobId = getUserIdByUsername('bob123');
    assert.ok(aliceId && bobId);

    // Alice workspace hierarchy
    const designRoot = createFolder({ userId: aliceId, name: 'Design Systems' });
    const iconsSub = createFolder({ userId: aliceId, name: 'Icon Kit', parentId: designRoot.id });
    const marketingRoot = createFolder({ userId: aliceId, name: 'Marketing' });
    const trashedTree = createFolder({ userId: aliceId, name: 'Archive Alpha' });
    const trashedChild = createFolder({ userId: aliceId, name: 'Legacy Icons', parentId: trashedTree.id });

    const pRoot = createProject({ userId: aliceId, title: 'Token Guide' });
    const pParent = createProject({ userId: aliceId, title: 'Button Spec', folderId: designRoot.id });
    const pNested = createProject({ userId: aliceId, title: 'Vector Icon Pack', folderId: iconsSub.id });
    const pOther = createProject({ userId: aliceId, title: 'Banner Icon Draft', folderId: marketingRoot.id });
    const pTrashedNested = createProject({ userId: aliceId, title: 'Old Icon Export', folderId: trashedChild.id });

    // Bob private items with matching term "Icon"
    const bobFolder = createFolder({ userId: bobId, name: 'Secret Icon Vault' });
    const bobProj = createProject({ userId: bobId, title: 'Confidential Icon Sheet', folderId: bobFolder.id });

    trashFolder({ userId: aliceId, folderId: trashedTree.id });

    // Record timestamps before running searches to verify read-only guarantee
    const { sqlite } = getDatabase();
    const beforeTimestamps = sqlite
      .prepare('SELECT id, last_opened_at AS lastOpenedAt, updated_at AS updatedAt FROM documents WHERE user_id = ?')
      .all(aliceId);

    // 1. All / Recent scope matches active projects & active folders, excludes trashed and Bob's data
    const allRes = await alice.apiJson('/api/projects?view=all&q=Icon&limit=12');
    assert.equal(allRes.res.status, 200);
    assert.equal(allRes.res.headers.get('cache-control'), 'no-store');
    assert.equal(allRes.data.scope.view, 'all');
    assert.deepEqual(
      allRes.data.folders.map((f) => f.id).sort(),
      [iconsSub.id].sort(),
    );
    assert.deepEqual(
      allRes.data.projects.map((p) => p.id).sort(),
      [pOther.id, pNested.id].sort(),
    );
    assert.equal(allRes.data.projects.some((p) => p.id === bobProj.id || p.id === pTrashedNested.id), false);

    // 2. Folder scope includes active folder & nested descendants, excludes Marketing & Trash
    const folderRes = await alice.apiJson(`/api/projects?view=folder&folderId=${encodeURIComponent(designRoot.id)}&q=Icon&limit=12`);
    assert.equal(folderRes.res.status, 200);
    assert.equal(folderRes.data.scope.view, 'folder');
    assert.equal(folderRes.data.scope.folderId, designRoot.id);
    assert.deepEqual(folderRes.data.folders.map((f) => f.id), [iconsSub.id]);
    assert.deepEqual(folderRes.data.projects.map((p) => p.id), [pNested.id]);

    // 3. Trash scope matches trashed folders & trashed projects inside subtree, with safe Trash links only
    const trashRes = await alice.apiJson('/api/projects?view=trash&q=Icon&limit=12');
    assert.equal(trashRes.res.status, 200);
    assert.equal(trashRes.data.scope.view, 'trash');
    assert.deepEqual(trashRes.data.folders.map((f) => f.id), [trashedChild.id]);
    assert.equal(trashRes.data.folders[0].workspaceHref, `/files/trash/folder/${trashedChild.id.replace(/^fld_/, '')}`);
    assert.deepEqual(trashRes.data.projects.map((p) => p.id), [pTrashedNested.id]);
    assert.equal(trashRes.data.projects[0].workspaceHref, `/files/trash/folder/${trashedChild.id.replace(/^fld_/, '')}`);
    assert.ok(!String(trashRes.data.projects[0].workspaceHref).includes('/files/frame/'));

    // 4. Cross-user folderId rejection without data leak
    const crossUserRes = await bob.apiJson(`/api/projects?view=folder&folderId=${encodeURIComponent(designRoot.id)}&q=Icon`);
    assert.equal(crossUserRes.res.status, 404);
    assert.equal(crossUserRes.data.code, 'FOLDER_NOT_FOUND');

    // Trashed folder queried in active folder view -> 404
    const trashedAsActiveRes = await alice.apiJson(`/api/projects?view=folder&folderId=${encodeURIComponent(trashedTree.id)}&q=Icon`);
    assert.equal(trashedAsActiveRes.res.status, 404);

    // Unauthenticated API search -> 401
    const anon = new TestHttpClient(baseUrl);
    const anonRes = await anon.apiJson('/api/projects?view=all&q=Icon');
    assert.equal(anonRes.res.status, 401);

    // Verify search did NOT mutate last_opened_at or updated_at
    const afterTimestamps = sqlite
      .prepare('SELECT id, last_opened_at AS lastOpenedAt, updated_at AS updatedAt FROM documents WHERE user_id = ?')
      .all(aliceId);
    assert.deepEqual(afterTimestamps, beforeTimestamps);

    // 5. SSR routes parity (/files/folder/:uuid?q=Icon, /files/trash?q=Icon, /files/settings)
    const ssrFolder = await alice.getHtml(`${designRoot.canonicalUrl}?q=Icon`);
    assert.equal(ssrFolder.res.status, 200);
    assert.ok(ssrFolder.text.includes('Vector Icon Pack'));
    assert.ok(!ssrFolder.text.includes('Banner Icon Draft'));
    assert.ok(ssrFolder.text.includes('data-ws-view="folder"'));
    assert.ok(ssrFolder.text.includes(`data-ws-active-folder-id="${designRoot.id}"`));

    const ssrTrash = await alice.getHtml('/files/trash?q=Icon');
    assert.equal(ssrTrash.res.status, 200);
    assert.ok(ssrTrash.text.includes('Old Icon Export'));
    assert.ok(ssrTrash.text.includes('Legacy Icons'));
    assert.ok(!ssrTrash.text.includes('Button Spec'));

    const ssrSettings = await alice.getHtml('/files/settings');
    assert.equal(ssrSettings.res.status, 200);
    assert.ok(ssrSettings.text.includes('Search projects &amp; folders...') || ssrSettings.text.includes('Search projects & folders...'));

    // Also keep pRoot and pParent referenced so unused warnings never apply
    assert.ok(pRoot.id && pParent.id);
  });
});

test('Stage 12.3: Batch parity (mixed move, __thumbnail preservation, circular guard, child-first restore, asset cleanup & rollback)', async () => {
  await withIsolatedServer(async ({ baseUrl }) => {
    const admin = await bootstrapAdminClient(baseUrl);
    const alice = await provisionStandardUser(admin, baseUrl, {
      username: 'alicebatch',
      email: 'alicebatch@hf-fig.local',
      displayName: 'Alice Batch',
      password: 'AlicePassword123!',
    });
    const bob = await provisionStandardUser(admin, baseUrl, {
      username: 'bobbatch',
      email: 'bobbatch@hf-fig.local',
      displayName: 'Bob Batch',
      password: 'BobPassword123!',
    });

    const aliceId = getUserIdByUsername('alicebatch');
    const bobId = getUserIdByUsername('bobbatch');

    const rootA = createFolder({ userId: aliceId, name: 'Root A' });
    const subA = createFolder({ userId: aliceId, name: 'Sub A', parentId: rootA.id });
    const destB = createFolder({ userId: aliceId, name: 'Dest B' });
    const trashedDest = createFolder({ userId: aliceId, name: 'Trashed Dest' });
    trashFolder({ userId: aliceId, folderId: trashedDest.id });

    const projWithThumb = createProject({ userId: aliceId, title: 'Thumb Preserved' });
    const thumbSaved = saveProjectThumbnail({
      userId: aliceId,
      projectIdentifier: projWithThumb.id,
      sourceRevision: projWithThumb.revision,
      mimeType: 'image/png',
      dataBase64: `data:image/png;base64,${createValidPngBuffer(0x55).toString('base64')}`,
    });
    assert.ok(thumbSaved.thumbnailUrl);
    const { sqlite } = getDatabase();
    const initialThumbRow = sqlite.prepare('SELECT thumbnail_path AS thumbnailPath FROM documents WHERE id = ?').get(projWithThumb.id);
    assert.ok(initialThumbRow?.thumbnailPath);

    // 1. Mixed batch move (rootA folder + projWithThumb) into destB
    const mixedMoveRes = await alice.apiJson('/api/folders/move', {
      method: 'POST',
      json: {
        folderIds: [rootA.id],
        projectIds: [projWithThumb.id],
        parentId: destB.id,
      },
    });
    assert.equal(mixedMoveRes.res.status, 200);
    assert.deepEqual(mixedMoveRes.data.movedFolderIds, [rootA.id]);
    assert.deepEqual(mixedMoveRes.data.movedProjectIds, [projWithThumb.id]);
    assert.equal(mixedMoveRes.data.movedCount, 2);
    assert.ok(Array.isArray(mixedMoveRes.data.sidebarFolders));
    assert.ok(Array.isArray(mixedMoveRes.data.folderCounts));

    // Confirm raw metadata_json still retains _thumbnail and revision stayed 1
    const docRowAfterMove = sqlite
      .prepare('SELECT folder_id AS folderId, metadata_json AS metadataJson, revision FROM documents WHERE id = ?')
      .get(projWithThumb.id);
    assert.equal(docRowAfterMove.folderId, destB.id);
    assert.equal(Number(docRowAfterMove.revision), 1);
    const parsedMeta = JSON.parse(docRowAfterMove.metadataJson);
    assert.ok(parsedMeta._thumbnail && parsedMeta._thumbnail.revision === 1);

    // 2. Circular move (rootA into its child subA) -> 400 + atomic rollback (projWithThumb untouched if included)
    const circularRes = await alice.apiJson('/api/folders/move', {
      method: 'POST',
      json: {
        folderIds: [rootA.id],
        projectIds: [projWithThumb.id],
        parentId: subA.id,
      },
    });
    assert.equal(circularRes.res.status, 400);
    assert.equal(circularRes.data.code, 'CIRCULAR_FOLDER_HIERARCHY');
    const docStillInDestB = sqlite.prepare('SELECT folder_id AS folderId FROM documents WHERE id = ?').get(projWithThumb.id);
    assert.equal(docStillInDestB.folderId, destB.id);

    // 3. Move into trashed folder -> 409 + rollback
    const trashedTargetRes = await alice.apiJson('/api/folders/move', {
      method: 'POST',
      json: {
        folderIds: [rootA.id],
        projectIds: [],
        parentId: trashedDest.id,
      },
    });
    assert.equal(trashedTargetRes.res.status, 409);

    // 4. Cross-user target/item -> 404 + atomic rollback
    const bobProj = createProject({ userId: bobId, title: 'Bob Only' });
    const crossUserMove = await alice.apiJson('/api/folders/move', {
      method: 'POST',
      json: {
        folderIds: [destB.id],
        projectIds: [bobProj.id],
        parentId: null,
      },
    });
    assert.equal(crossUserMove.res.status, 404);
    const destBStillAtRoot = sqlite.prepare('SELECT parent_id AS parentId FROM folders WHERE id = ?').get(destB.id);
    assert.equal(destBStillAtRoot.parentId, null);

    // 5. Batch duplicate + batch trash + child-before-parent batch restore parity
    const dupRes = await alice.apiJson('/api/projects/duplicate', {
      method: 'POST',
      json: { projectIds: [projWithThumb.id], folderIds: [rootA.id] },
    });
    assert.equal(dupRes.res.status, 201);
    assert.ok(Array.isArray(dupRes.data.sidebarFolders));
    assert.ok(Array.isArray(dupRes.data.folderCounts));

    // Trash rootA (also trashes subA subtree) and projWithThumb
    const trashRes = await alice.apiJson('/api/projects/trash', {
      method: 'POST',
      json: { projectIds: [projWithThumb.id], folderIds: [rootA.id] },
    });
    assert.equal(trashRes.res.status, 200);
    assert.ok(Array.isArray(trashRes.data.sidebarFolders));
    assert.equal(trashRes.data.sidebarFolders.some((f) => f.id === rootA.id), false);

    // Restore subA BEFORE rootA in folderIds array -> subA MUST still have parentId === rootA.id!
    const restoreRes = await alice.apiJson('/api/trash/restore', {
      method: 'POST',
      json: { projectIds: [projWithThumb.id], folderIds: [subA.id, rootA.id] },
    });
    assert.equal(restoreRes.res.status, 200);
    assert.ok(Array.isArray(restoreRes.data.sidebarFolders));
    const subARow = sqlite.prepare('SELECT parent_id AS parentId, is_trashed AS isTrashed FROM folders WHERE id = ?').get(subA.id);
    const rootARow = sqlite.prepare('SELECT parent_id AS parentId, is_trashed AS isTrashed FROM folders WHERE id = ?').get(rootA.id);
    assert.equal(Number(subARow.isTrashed), 0);
    assert.equal(Number(rootARow.isTrashed), 0);
    assert.equal(subARow.parentId, rootA.id);

    // 6. Permanent delete batch removes trashed item and unreferenced thumbnail file
    trashProject({ userId: aliceId, id: projWithThumb.id });
    const thumbAbsPath = resolveSafeStoragePath('thumbnails', initialThumbRow.thumbnailPath);
    assert.equal(fs.existsSync(thumbAbsPath), true);

    const delRes = await alice.apiJson('/api/trash/delete', {
      method: 'POST',
      json: { projectIds: [projWithThumb.id], folderIds: [trashedDest.id] },
    });
    assert.equal(delRes.res.status, 200);
    assert.ok(Array.isArray(delRes.data.sidebarFolders));
    assert.equal(fs.existsSync(thumbAbsPath), false);

    // Audit logs recorded for batch operations
    const auditActions = sqlite
      .prepare('SELECT action FROM audit_logs WHERE actor_user_id = ?')
      .all(aliceId)
      .map((r) => r.action);
    assert.ok(auditActions.includes('folders_moved'));
    assert.ok(auditActions.includes('projects_duplicated'));
    assert.ok(auditActions.includes('projects_trashed'));
    assert.ok(auditActions.includes('trash_batch_restored'));
    assert.ok(auditActions.includes('trash_batch_deleted_permanently'));

    assert.ok(moveFoldersBatch && restoreTrashBatch && permanentlyDeleteTrashBatch);
  });
});

test('Stage 12.3: Frontend workspaceSearch honors folder/trash scope, renders folder+project results, and uses safe Trash links', async () => {
  const dom = createSyntheticDom();
  try {
    const widget = dom.createEl('div', 'ws-search');
    widget.dataset.workspaceSearch = '';
    widget.dataset.wsView = 'folder';
    widget.dataset.wsActiveFolderId = 'fld_11111111-1111-4111-8111-111111111111';
    widget.dataset.wsActiveFolderName = 'Design Systems';

    const trigger = dom.createEl('button');
    trigger.dataset.searchTrigger = '';
    const popup = dom.createEl('div');
    popup.dataset.searchPopup = '';
    popup.hidden = true;
    const input = dom.createEl('input');
    input.dataset.searchInput = '';
    const status = dom.createEl('div');
    status.dataset.searchStatus = '';
    const results = dom.createEl('div');
    results.dataset.searchResults = '';

    widget.appendChild(trigger);
    widget.appendChild(popup);
    popup.appendChild(input);
    popup.appendChild(status);
    popup.appendChild(results);
    dom.body.appendChild(widget);

    const requestedUrls = [];
    const searchCtrl = initWorkspaceSearch({
      root: dom.body,
      debounceMs: 0,
      fetchImpl: async (url) => {
        requestedUrls.push(url);
        if (url.includes('view=trash')) {
          return {
            ok: true,
            json: async () => ({
              folders: [{ id: 'fld_222', name: 'Old Folder', isTrashed: true }],
              projects: [{ id: 'doc_333', title: 'Trashed Card', isTrashed: true, folderId: 'fld_222', folderIsTrashed: true }],
            }),
          };
        }
        return {
          ok: true,
          json: async () => ({
            folders: [{ id: 'fld_sub1', name: 'Subfolder One', canonicalUrl: '/files/folder/sub1', parentName: 'Design Systems' }],
            projects: [{ id: 'doc_proj1', title: 'Nested File', editorUrl: '/files/frame/proj1', activePageName: 'Page 1', folderName: 'Subfolder One' }],
          }),
        };
      },
    });

    searchCtrl.open();
    await new Promise((r) => setTimeout(r, 10));

    assert.equal(requestedUrls.length, 1);
    assert.ok(requestedUrls[0].includes('view=folder'));
    assert.ok(requestedUrls[0].includes('folderId=fld_11111111-1111-4111-8111-111111111111'));
    assert.equal(results.children.length, 2);
    assert.equal(results.children[0].dataset.resultType, 'folder');
    assert.equal(results.children[0].href, '/files/folder/sub1');
    assert.equal(results.children[1].dataset.resultType, 'project');
    assert.equal(results.children[1].href, '/files/frame/proj1');

    // Switch scope to trash and verify trashed items never link to /files/frame/*
    searchCtrl.close();
    widget.dataset.wsView = 'trash';
    delete widget.dataset.wsActiveFolderId;
    searchCtrl.open();
    await new Promise((r) => setTimeout(r, 10));

    assert.ok(requestedUrls[1].includes('view=trash'));
    assert.equal(results.children.length, 2);
    assert.equal(results.children[0].href, '/files/trash/folder/222');
    assert.equal(results.children[1].href, '/files/trash/folder/222');
    assert.ok(!results.children[1].href.includes('/files/frame/'));

    searchCtrl.destroy();
  } finally {
    dom.restore();
  }
});

test('Stage 12.3: Explorer keyboard shortcuts (Shift+Click range, Ctrl/Cmd+A, F2 rename), Recent click behavior, mixed batch Move & live tree sync', async () => {
  const dom = createSyntheticDom();
  try {
    const content = dom.createEl('main', 'ws-content');
    content.dataset.wsMultiselect = '1';
    content.dataset.wsView = 'all';

    const countEl = dom.createEl('span');
    countEl.dataset.wsSelectionCount = '';
    const hintEl = dom.createEl('span');
    hintEl.dataset.wsToolbarHint = '';
    const feedbackEl = dom.createEl('div');
    feedbackEl.dataset.wsFeedback = '';
    feedbackEl.hidden = true;
    const csrfMeta = dom.createEl('meta');
    csrfMeta.setAttribute('name', 'csrf-token');
    csrfMeta.setAttribute('content', 'test-csrf');

    const folderGrid = dom.createEl('div', 'ws-folder-grid');
    folderGrid.dataset.wsFolderGrid = '';
    const f1 = dom.createEl('div', 'ws-folder-card');
    f1.dataset.contextType = 'folder';
    f1.dataset.folderId = 'fld_root1';
    f1.dataset.folderName = 'Alpha';
    f1.dataset.folderParentId = '';
    f1.dataset.folderTrashed = '0';
    f1.dataset.selectable = '1';
    const f1Link = dom.createEl('a');
    f1Link.href = '/files/folder/root1';
    f1.appendChild(f1Link);

    const projectGrid = dom.createEl('div', 'ws-project-grid');
    projectGrid.dataset.wsProjectGrid = '';
    const p1 = dom.createEl('article', 'ws-project-card');
    p1.dataset.contextType = 'project';
    p1.dataset.projectId = 'doc_p1';
    p1.dataset.projectSlug = 'doc_p1';
    p1.dataset.projectTitle = 'One';
    p1.dataset.projectTrashed = '0';
    p1.dataset.projectHref = '/files/frame/p1';
    p1.dataset.selectable = '1';
    const p1Link = dom.createEl('a');
    p1Link.href = '/files/frame/p1';
    p1.appendChild(p1Link);

    const p2 = dom.createEl('article', 'ws-project-card');
    p2.dataset.contextType = 'project';
    p2.dataset.projectId = 'doc_p2';
    p2.dataset.projectSlug = 'doc_p2';
    p2.dataset.projectTitle = 'Two';
    p2.dataset.projectTrashed = '0';
    p2.dataset.projectHref = '/files/frame/p2';
    p2.dataset.selectable = '1';
    const p2Link = dom.createEl('a');
    p2Link.href = '/files/frame/p2';
    p2.appendChild(p2Link);

    const p3 = dom.createEl('article', 'ws-project-card');
    p3.dataset.contextType = 'project';
    p3.dataset.projectId = 'doc_p3';
    p3.dataset.projectSlug = 'doc_p3';
    p3.dataset.projectTitle = 'Three';
    p3.dataset.projectTrashed = '0';
    p3.dataset.projectHref = '/files/frame/p3';
    p3.dataset.selectable = '1';

    folderGrid.appendChild(f1);
    projectGrid.appendChild(p1);
    projectGrid.appendChild(p2);
    projectGrid.appendChild(p3);
    content.appendChild(folderGrid);
    content.appendChild(projectGrid);

    // Sidebar with .ws-folders-scroll initially empty, plus all 3 folder selects & modals
    const scrollWrap = dom.createEl('div', 'ws-folders-scroll');
    const emptyP = dom.createEl('p', 'ws-empty-inline');
    emptyP.textContent = 'No folders yet';
    scrollWrap.appendChild(emptyP);

    const createParentSel = dom.createEl('select');
    createParentSel.dataset.createFolderParent = '';
    const moveFolderSel = dom.createEl('select');
    moveFolderSel.dataset.moveFolderSelect = '';
    const moveProjectModal = dom.createEl('div', 'site-modal-backdrop');
    moveProjectModal.dataset.siteModal = 'move-project';
    moveProjectModal.hidden = true;
    const moveProjectForm = dom.createEl('form');
    moveProjectForm.dataset.moveProjectForm = '';
    const moveProjectTitle = dom.createEl('h3');
    moveProjectTitle.id = 'modal-move-project-title';
    const moveProjectLabel = dom.createEl('p');
    moveProjectLabel.dataset.moveProjectLabel = '';
    const moveProjectSel = dom.createEl('select');
    moveProjectSel.dataset.moveProjectSelect = '';
    const moveSubmitBtn = dom.createEl('button');
    moveSubmitBtn.type = 'submit';
    moveProjectForm.appendChild(moveProjectTitle);
    moveProjectForm.appendChild(moveProjectLabel);
    moveProjectForm.appendChild(moveProjectSel);
    moveProjectForm.appendChild(moveSubmitBtn);
    moveProjectModal.appendChild(moveProjectForm);

    const renameProjectModal = dom.createEl('div', 'site-modal-backdrop');
    renameProjectModal.dataset.siteModal = 'rename-project';
    renameProjectModal.hidden = true;
    const renameProjectForm = dom.createEl('form');
    renameProjectForm.dataset.renameProjectForm = '';
    const renameProjectInput = dom.createEl('input');
    renameProjectInput.dataset.renameProjectInput = '';
    renameProjectForm.appendChild(renameProjectInput);
    renameProjectModal.appendChild(renameProjectForm);

    const renameFolderModal = dom.createEl('div', 'site-modal-backdrop');
    renameFolderModal.dataset.siteModal = 'rename-folder';
    renameFolderModal.hidden = true;

    const multiMenu = dom.createEl('div');
    multiMenu.dataset.wsContextMenu = 'multi';
    multiMenu.hidden = true;
    const multiGroup = dom.createEl('div');
    multiGroup.dataset.ctxGroup = 'multi-active';
    const multiMoveBtn = dom.createEl('button');
    multiMoveBtn.setAttribute('role', 'menuitem');
    multiMoveBtn.dataset.ctxMultiAction = 'move';
    const multiTrashBtn = dom.createEl('button');
    multiTrashBtn.setAttribute('role', 'menuitem');
    multiTrashBtn.dataset.ctxMultiAction = 'trash';
    multiGroup.appendChild(multiMoveBtn);
    multiGroup.appendChild(multiTrashBtn);
    multiMenu.appendChild(multiGroup);

    const editableInput = dom.createEl('input');

    dom.body.appendChild(csrfMeta);
    dom.body.appendChild(countEl);
    dom.body.appendChild(hintEl);
    dom.body.appendChild(feedbackEl);
    dom.body.appendChild(scrollWrap);
    dom.body.appendChild(createParentSel);
    dom.body.appendChild(moveFolderSel);
    dom.body.appendChild(moveProjectModal);
    dom.body.appendChild(renameProjectModal);
    dom.body.appendChild(renameFolderModal);
    dom.body.appendChild(multiMenu);
    dom.body.appendChild(editableInput);
    dom.body.appendChild(content);

    const renameCalls = [];
    const modalApi = initWorkspaceModals(dom.body);
    const selApi = initWorkspaceSelection({
      root: dom.body,
      container: content,
      hasBlockingOverlay: () => !moveProjectModal.hidden || !renameProjectModal.hidden,
      onRequestRename: (el) => {
        renameCalls.push(el.dataset.projectId || el.dataset.folderId);
        modalApi.openModal(el.dataset.contextType === 'project' ? 'rename-project' : 'rename-folder', el.dataset);
      },
    });
    const ctxApi = initWorkspaceContextMenus({
      root: dom.body,
      modalApi,
      selectionApi: selApi,
      fetchImpl: async () => ({
        ok: true,
        json: async () => ({
          movedCount: 2,
          movedFolderIds: ['fld_root1'],
          movedProjectIds: ['doc_p1'],
          folderName: 'Beta',
          parentId: 'fld_dest',
          sidebarFolders: [
            { id: 'fld_dest', name: 'Beta', parentId: null, projectCount: 1, subfolderCount: 1 },
            { id: 'fld_root1', name: 'Alpha', parentId: 'fld_dest', projectCount: 0, subfolderCount: 0 },
          ],
          folderCounts: [
            { id: 'fld_dest', parentId: null, projectCount: 1, subfolderCount: 1 },
            { id: 'fld_root1', parentId: 'fld_dest', projectCount: 0, subfolderCount: 0 },
          ],
        }),
      }),
    });

    // 1. Shift+Click range selection: select f1, Shift+Click p2 -> selects f1, p1, p2
    f1Link.dispatchEvent({ type: 'click', button: 0, target: f1Link });
    assert.deepEqual(selApi.getSelectedKeys(), ['folder:fld_root1']);
    p2Link.dispatchEvent({ type: 'click', button: 0, shiftKey: true, target: p2Link });
    assert.deepEqual(selApi.getSelectedKeys(), ['folder:fld_root1', 'project:doc_p1', 'project:doc_p2']);

    // 2. Ctrl/Cmd+A selectAll works outside inputs, ignored inside editable inputs
    selApi.clear();
    editableInput.focus();
    dom.doc.dispatchEvent({ type: 'keydown', key: 'a', ctrlKey: true, target: editableInput });
    assert.equal(selApi.getCount(), 0);

    dom.body.focus();
    dom.doc.dispatchEvent({ type: 'keydown', key: 'a', ctrlKey: true, target: dom.body });
    assert.equal(selApi.getCount(), 4);

    // 3. F2 ignored on multi-select, triggers rename when single non-trashed item selected
    dom.doc.dispatchEvent({ type: 'keydown', key: 'F2', target: dom.body });
    assert.equal(renameCalls.length, 0);

    selApi.selectOnly(p1);
    dom.doc.dispatchEvent({ type: 'keydown', key: 'F2', target: dom.body });
    assert.deepEqual(renameCalls, ['doc_p1']);
    assert.equal(renameProjectModal.hidden, false);
    assert.equal(renameProjectInput.value, 'One');
    modalApi.closeAllModals();

    // 4. Reconcile empty -> hierarchical tree -> empty + selects update
    const hierarchicalList = buildHierarchicalFolderList([
      { id: 'fld_dest', name: 'Beta', parentId: null },
      { id: 'fld_root1', name: 'Alpha', parentId: 'fld_dest' },
    ]);
    assert.equal(hierarchicalList[1].depth, 1);

    reconcileSidebarFolderTreeAndSelects(dom.body, [
      { id: 'fld_dest', name: 'Beta', parentId: null, projectCount: 1 },
      { id: 'fld_root1', name: 'Alpha', parentId: 'fld_dest', projectCount: 2 },
    ]);
    const treeEl = dom.body.querySelector('[data-folder-tree]');
    assert.ok(treeEl);
    assert.equal(scrollWrap.querySelector('.ws-empty-inline'), null);
    assert.equal(moveProjectSel.options.length, 3); // root + Beta + Alpha

    // 5. Mixed batch Move enabled in multiMenu, disables circular option, submits to /api/folders/move
    selApi.clear();
    f1Link.dispatchEvent({ type: 'click', button: 0, target: f1Link });
    p1Link.dispatchEvent({ type: 'click', button: 0, ctrlKey: true, target: p1Link });
    assert.equal(ctxApi.openMenuForSelection(p1, 20, 20), true);
    assert.equal(multiMoveBtn.hidden, false);
    assert.equal(multiMoveBtn.textContent, 'Move 2 items');

    multiMoveBtn.click();
    assert.equal(moveProjectModal.hidden, false);
    assert.equal(moveProjectTitle.textContent, 'Move 2 items');
    assert.ok(moveProjectForm.action.endsWith('/api/folders/move'));
    const alphaOpt = moveProjectSel.options.find((o) => o.value === 'fld_root1');
    const betaOpt = moveProjectSel.options.find((o) => o.value === 'fld_dest');
    assert.equal(alphaOpt.disabled, true);
    assert.equal(betaOpt.disabled, false);
    modalApi.closeAllModals();

    // Batch action error recovery: clears data-ws-batch-busy/aria-busy and preserves selection
    const failCtxApi = initWorkspaceContextMenus({
      root: dom.body,
      modalApi,
      selectionApi: selApi,
      fetchImpl: async () => ({
        ok: false,
        status: 500,
        json: async () => ({ error: 'Simulated batch error.' }),
      }),
    });
    assert.equal(failCtxApi.openMenuForSelection(p1, 20, 20), true);
    const trashBtn = multiMenu.querySelector('[data-ctx-multi-action="trash"]');
    trashBtn.click();
    await new Promise((r) => setTimeout(r, 15));
    assert.equal(content.dataset.wsBatchBusy, undefined);
    assert.equal(content.getAttribute('aria-busy'), null);
    assert.equal(selApi.getCount(), 2);
    assert.equal(feedbackEl.textContent, 'Simulated batch error.');
    failCtxApi.destroy();

    // Reconcile back to empty removes tree and restores .ws-empty-inline
    reconcileSidebarFolderTreeAndSelects(dom.body, []);
    assert.equal(dom.body.querySelector('[data-folder-tree]'), null);
    assert.ok(scrollWrap.querySelector('.ws-empty-inline'));

    // 6. Recent view plain click still allows direct link navigation without preventDefault
    const recentContent = dom.createEl('main', 'ws-content');
    recentContent.dataset.wsMultiselect = '1';
    recentContent.dataset.wsView = 'recent';
    const rCard = dom.createEl('article', 'ws-project-card');
    rCard.dataset.contextType = 'project';
    rCard.dataset.projectId = 'doc_recent1';
    rCard.dataset.projectHref = '/files/frame/recent1';
    rCard.dataset.selectable = '1';
    const rLink = dom.createEl('a');
    rLink.href = '/files/frame/recent1';
    rCard.appendChild(rLink);
    recentContent.appendChild(rCard);
    dom.body.appendChild(recentContent);

    const recentSel = initWorkspaceSelection({ root: dom.body, container: recentContent });
    const clickEvt = rLink.dispatchEvent({ type: 'click', button: 0, target: rLink });
    assert.equal(clickEvt.defaultPrevented, false);

    recentSel.destroy();
    ctxApi.destroy();
    selApi.destroy();
  } finally {
    dom.restore();
  }
});

test('Stage 12.3: Static security check — no inline styles or event handlers introduced in Stage 12.3 EJS templates', async () => {
  const workspaceRoot = path.resolve(import.meta.dirname, '..');
  const [filesEjs, sidebarEjs] = await Promise.all([
    readFile(path.join(workspaceRoot, 'apps/web/views/pages/files.ejs'), 'utf8'),
    readFile(path.join(workspaceRoot, 'apps/web/views/partials/workspace-sidebar.ejs'), 'utf8'),
  ]);
  for (const [label, src] of [['files.ejs', filesEjs], ['workspace-sidebar.ejs', sidebarEjs]]) {
    assert.equal(/\sstyle="/i.test(src), false, `Found inline style attribute in ${label}`);
    assert.equal(/\son[a-z]+=/i.test(src), false, `Found inline event handler in ${label}`);
  }
});
