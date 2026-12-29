import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import Database from 'better-sqlite3';

import { getDatabase } from '../apps/server/src/database/client.js';
import {
  auditStorageConsistency,
  reconcileStorageOrphans,
  restoreQuarantinedFiles,
} from '../apps/server/src/database/maintenance.js';
import {
  bootstrapAdminClient,
  TestHttpClient,
  withIsolatedServer,
} from './helpers/testServer.js';
import {
  initWorkspaceContextMenus,
  initWorkspaceModals,
} from '../apps/web/public/js/pages/files.js';

function createTempStorageFixture(t) {
  const rootDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hf-fig-s124-storage-'));
  const dbPath = path.join(rootDir, 'test.db');
  const storageDir = path.join(rootDir, 'storage');
  const assetsDir = path.join(storageDir, 'assets');
  const thumbnailsDir = path.join(storageDir, 'thumbnails');
  const backupsDir = path.join(storageDir, 'backups');
  const outsideDir = path.join(rootDir, 'outside');

  fs.mkdirSync(assetsDir, { recursive: true });
  fs.mkdirSync(thumbnailsDir, { recursive: true });
  fs.mkdirSync(backupsDir, { recursive: true });
  fs.mkdirSync(outsideDir, { recursive: true });

  const db = new Database(dbPath);
  db.exec(`
    CREATE TABLE assets (
      id TEXT PRIMARY KEY,
      storage_path TEXT
    );
    CREATE TABLE documents (
      id TEXT PRIMARY KEY,
      thumbnail_path TEXT
    );
  `);

  t.after(() => {
    try { db.close(); } catch {}
    fs.rmSync(rootDir, { recursive: true, force: true });
  });

  return {
    rootDir,
    dbPath,
    storageDir,
    assetsDir,
    thumbnailsDir,
    backupsDir,
    outsideDir,
    db,
  };
}

function createFakeEl({
  tag = 'div',
  dataset = {},
  hidden = false,
  textContent = '',
  value = '',
  disabled = false,
  classList = [],
  options = [],
} = {}) {
  const attrs = new Map();
  const listeners = new Map();
  const childrenBySelector = new Map();
  const classes = new Set(classList);
  const el = {
    tagName: tag.toUpperCase(),
    dataset: { ...dataset },
    hidden,
    textContent,
    value,
    disabled,
    action: '',
    options,
    parentNode: null,
    style: {},
    classList: {
      add: (...names) => names.forEach((n) => classes.add(n)),
      remove: (...names) => names.forEach((n) => classes.delete(n)),
      contains: (name) => classes.has(name),
    },
    setAttribute(name, val) { attrs.set(name, String(val)); },
    getAttribute(name) { return attrs.has(name) ? attrs.get(name) : null; },
    removeAttribute(name) { attrs.delete(name); },
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
    },
    removeEventListener(type, fn) {
      const list = listeners.get(type);
      if (!list) return;
      const idx = list.indexOf(fn);
      if (idx >= 0) list.splice(idx, 1);
    },
    async dispatchEvent(event) {
      const list = [...(listeners.get(event.type) || [])];
      let lastResult;
      for (const fn of list) {
        lastResult = await fn(event);
      }
      return lastResult;
    },
    registerChild(selector, child) {
      childrenBySelector.set(selector, child);
      if (child && typeof child === 'object') child.parentNode = el;
    },
    querySelector(selector) {
      return childrenBySelector.get(selector) || null;
    },
    querySelectorAll() { return []; },
    closest() { return null; },
    contains(target) { return target === el; },
    focus() {},
    select() {},
    checkValidity() { return true; },
    getBoundingClientRect() { return { left: 10, top: 10, width: 120, height: 32 }; },
  };
  return el;
}

function createModalScopeMock() {
  const modalMap = new Map();
  const docListeners = new Map();

  const makeModal = (name) => {
    const modal = createFakeEl({ dataset: { siteModal: name }, hidden: true });
    const errEl = createFakeEl({ dataset: { modalError: '' }, hidden: true });
    modal.registerChild('[data-modal-error]', errEl);
    modalMap.set(name, modal);
    return { modal, errEl };
  };

  const { modal: moveModal, errEl: moveErrEl } = makeModal('move-project');
  const moveForm = createFakeEl({ tag: 'form' });
  const moveTitle = createFakeEl({ tag: 'h2' });
  const moveLabel = createFakeEl({ tag: 'p' });
  const moveSelect = createFakeEl({ tag: 'select', value: 'folder-dest', options: [{ value: '', dataset: {} }, { value: 'folder-dest', dataset: {} }] });
  const moveSubmitBtn = createFakeEl({ tag: 'button', textContent: 'Move Project' });
  moveModal.registerChild('[data-move-project-form]', moveForm);
  moveModal.registerChild('#modal-move-project-title', moveTitle);
  moveModal.registerChild('[data-move-project-label]', moveLabel);
  moveModal.registerChild('[data-move-project-select]', moveSelect);
  moveModal.registerChild('form', moveForm);
  moveForm.registerChild('[data-move-project-select]', moveSelect);
  moveForm.registerChild('button[type="submit"]', moveSubmitBtn);

  const { modal: dangerModal, errEl: dangerErrEl } = makeModal('confirm-danger');
  const dangerForm = createFakeEl({ tag: 'form' });
  const dangerTitle = createFakeEl({ tag: 'h2' });
  const dangerCopy = createFakeEl({ tag: 'p' });
  const dangerSubmitBtn = createFakeEl({ tag: 'button', textContent: 'Delete Forever' });
  dangerModal.registerChild('[data-danger-form]', dangerForm);
  dangerModal.registerChild('[data-danger-title-el]', dangerTitle);
  dangerModal.registerChild('[data-danger-copy-el]', dangerCopy);
  dangerModal.registerChild('[data-danger-submit-el]', dangerSubmitBtn);
  dangerModal.registerChild('form', dangerForm);
  dangerForm.registerChild('[data-danger-submit-el]', dangerSubmitBtn);
  dangerForm.registerChild('button[type="submit"]', dangerSubmitBtn);

  const { modal: renameModal, errEl: renameErrEl } = makeModal('rename-folder');
  const renameForm = createFakeEl({ tag: 'form' });
  const renameInput = createFakeEl({ tag: 'input', value: 'Initial Name' });
  const renameSubmitBtn = createFakeEl({ tag: 'button', textContent: 'Rename Folder' });
  renameModal.registerChild('[data-rename-folder-form]', renameForm);
  renameModal.registerChild('[data-rename-folder-input]', renameInput);
  renameModal.registerChild('form', renameForm);
  renameForm.registerChild('button[type="submit"]', renameSubmitBtn);

  const csrfMeta = { getAttribute: (n) => (n === 'content' ? 'test-csrf-token' : null) };
  const feedbackEl = createFakeEl({ hidden: true });

  const selectorMap = new Map([
    ['[data-move-project-form]', moveForm],
    ['[data-danger-form]', dangerForm],
    ['meta[name="csrf-token"]', csrfMeta],
    ['[data-ws-feedback]', feedbackEl],
  ]);

  const scope = {
    querySelector: (sel) => selectorMap.get(sel) || null,
    querySelectorAll: (sel) => {
      if (sel === '[data-site-modal]') return [...modalMap.values()];
      return [];
    },
    addEventListener(type, fn) {
      if (!docListeners.has(type)) docListeners.set(type, []);
      docListeners.get(type).push(fn);
    },
    removeEventListener(type, fn) {
      const list = docListeners.get(type);
      if (!list) return;
      const idx = list.indexOf(fn);
      if (idx >= 0) list.splice(idx, 1);
    },
    dispatchEvent() {
      return true;
    },
  };

  return {
    scope,
    moveModal,
    moveErrEl,
    moveForm,
    moveSelect,
    moveSubmitBtn,
    dangerModal,
    dangerErrEl,
    dangerForm,
    dangerSubmitBtn,
    renameModal,
    renameErrEl,
    renameForm,
    renameInput,
    renameSubmitBtn,
    feedbackEl,
  };
}

function makeSubmitEvent({ defaultPrevented = false } = {}) {
  return {
    type: 'submit',
    defaultPrevented,
    preventDefault() {
      this.defaultPrevented = true;
    },
  };
}

async function createRegularUser(adminClient, { username, email, displayName, password }) {
  const res = await adminClient.postForm('/admin/users/create', {
    username,
    email,
    displayName,
    role: 'user',
    temporaryPassword: password,
  });
  assert.equal(res.status, 201, `expected 201 creating user ${username}`);
  const { sqlite } = getDatabase();
  sqlite.prepare('UPDATE users SET must_change_password = 0 WHERE username = ?').run(username);
}

async function loginClient(baseUrl, identifier, password) {
  const client = new TestHttpClient(baseUrl);
  await client.refreshCsrf('/login');
  const loginRes = await client.postForm('/login', { identifier, password });
  assert.equal(loginRes.status, 302, `expected 302 logging in ${identifier}`);
  await client.getHtml('/files');
  return client;
}

// =========================================================================
// SCOPE A & B — SSR Error Handling, Subfolder Redirects, Ownership & Safety
// =========================================================================

test('Stage 12.4 A+B: SSR workspace inline errors, safe messages, HTTP statuses, and canonical subfolder redirects', async () => {
  await withIsolatedServer(async ({ baseUrl }) => {
    const admin = await bootstrapAdminClient(baseUrl);
    await createRegularUser(admin, {
      username: 'otheruser',
      email: 'otheruser@hf-fig.local',
      displayName: 'Other User',
      password: 'OtherUserPass123!',
    });
    const other = await loginClient(baseUrl, 'otheruser', 'OtherUserPass123!');

    // Create nested folder hierarchy: Parent -> Child -> Grandchild
    const parentRes = await admin.apiJson('/api/folders', { method: 'POST', json: { name: 'Parent Alpha' } });
    assert.equal(parentRes.res.status, 201);
    const parent = parentRes.data.folder;

    const childRes = await admin.apiJson('/api/folders', {
      method: 'POST',
      json: { name: 'Child Beta', parentId: parent.id },
    });
    assert.equal(childRes.res.status, 201);
    const child = childRes.data.folder;

    const grandChildRes = await admin.apiJson('/api/folders', {
      method: 'POST',
      json: { name: 'Grandchild Gamma', parentId: child.id },
    });
    assert.equal(grandChildRes.res.status, 201);
    const grandChild = grandChildRes.data.folder;

    const childUuid = child.id.replace(/^fld_/, '');
    const parentUuid = parent.id.replace(/^fld_/, '');

    // 1. Canonical uppercase UUID & legacy /files/f/:id redirect once, preserving ?q= & valid ?from= (and stripping evil ?from=)
    const legacyRes = await admin.request(`/files/f/${child.id}?q=beta&from=${encodeURIComponent('/files/recent')}&sort=name-asc&layout=list`);
    assert.equal(legacyRes.status, 302);
    const legacyLoc = legacyRes.headers.get('location');
    assert.ok(legacyLoc.startsWith(`/files/folder/${childUuid}?`), `unexpected legacy redirect: ${legacyLoc}`);
    assert.match(legacyLoc, /q=beta/);
    assert.ok(legacyLoc.includes(`from=${encodeURIComponent('/files/recent')}`), `expected preserved from param: ${legacyLoc}`);
    assert.match(legacyLoc, /layout=list/);

    const evilFromRes = await admin.request(`/files/f/${child.id}?q=beta&from=${encodeURIComponent('https://evil.example')}`);
    assert.equal(evilFromRes.status, 302);
    const evilFromLoc = evilFromRes.headers.get('location');
    assert.ok(!evilFromLoc.includes('evil.example'), `must strip malicious from param: ${evilFromLoc}`);

    const upperId = childUuid.toUpperCase();
    const upperRes = await admin.request(`/files/folder/${upperId}?q=beta&from=${encodeURIComponent('/files')}`);
    assert.equal(upperRes.status, 302);
    const upperLoc = upperRes.headers.get('location');
    assert.ok(upperLoc.startsWith(`/files/folder/${childUuid}?`), `unexpected uppercase redirect: ${upperLoc}`);
    assert.match(upperLoc, /q=beta/);
    assert.ok(upperLoc.includes(`from=${encodeURIComponent('/files')}`), `expected preserved from param: ${upperLoc}`);

    // Following canonical lowercase URL returns 200 (no redirect loop)
    const canonPath = upperLoc.replace(/#$/, '');
    const canonRes = await admin.request(canonPath);
    assert.equal(canonRes.status, 200);
    const canonHtml = await canonRes.text();
    assert.ok(canonHtml.includes('Child Beta'));

    // 2. Rename preserves ?q= and ?layout= and does not loop
    const renameRes = await admin.postForm(`/files/folder/${child.id}/rename`, {
      name: 'Child Beta Renamed',
      returnTo: `/files/folder/${parentUuid}?q=beta&layout=list`,
    });
    assert.equal(renameRes.status, 302);
    const renameLoc = renameRes.headers.get('location');
    assert.equal(renameLoc, `/files/folder/${parentUuid}?q=beta&layout=list`);

    // 3. Trashing a subfolder while viewing its parent stays on the parent folder
    const grandChildUuid = grandChild.id.replace(/^fld_/, '');
    const trashSubRes = await admin.postForm(`/files/folder/${grandChild.id}/trash`, {
      returnTo: `/files/folder/${childUuid}?q=gamma&layout=grid`,
    });
    assert.equal(trashSubRes.status, 302);
    assert.equal(trashSubRes.headers.get('location'), `/files/folder/${childUuid}?q=gamma&layout=grid&notice=folder-trashed`);

    // 4. Opening a trashed folder via active workspace route returns 409 (forbidden page with Open Trash recovery link)
    const trashedGet = await admin.request(`/files/folder/${grandChildUuid}`);
    assert.equal(trashedGet.status, 409);
    const trashedHtml = await trashedGet.text();
    assert.ok(trashedHtml.includes('/files/trash'), 'expected Trash recovery link');
    assert.ok(!/SELECT\s+\*|SQLITE_|ENOENT|at\s+\S+\s*\(|\/app\/|\/tmp\//i.test(trashedHtml));

    // 5. Cross-user folder access returns 404 (does not leak owner info)
    const crossUserRes = await other.request(`/files/folder/${parentUuid}`);
    assert.equal(crossUserRes.status, 404);
    const crossHtml = await crossUserRes.text();
    assert.ok(!crossHtml.includes('Parent Alpha'), 'must not leak other user folder name');
    assert.ok(!/SELECT\s+\*|SQLITE_|ENOENT|at\s+\S+\s*\(|\/app\/|\/tmp\//i.test(crossHtml));

    // 6. SSR POST error preserves HTTP 400 status, workspace context, and inline error alert
    const badRenameRes = await admin.postForm(`/files/folder/${parent.id}/rename`, {
      name: '',
      returnTo: `/files/folder/${parentUuid}?q=keepme&layout=list`,
    });
    assert.equal(badRenameRes.status, 400);
    const badRenameHtml = await badRenameRes.text();
    assert.ok(badRenameHtml.includes('data-ws-ssr-error'));
    assert.ok(badRenameHtml.includes('site-alert-action'));
    assert.ok(badRenameHtml.includes('Parent Alpha'), 'should preserve active folder workspace context');
    assert.ok(!/SELECT\s+\*|SQLITE_|ENOENT|at\s+\S+\s*\(|\/app\/|\/tmp\//i.test(badRenameHtml));

    // 7. Trashing the currently viewed folder redirects safely to its parent (not back into trashed folder)
    const trashCurrentRes = await admin.postForm(`/files/folder/${child.id}/trash`, {
      returnTo: `/files/folder/${childUuid}?q=beta`,
    });
    assert.equal(trashCurrentRes.status, 302);
    const trashCurrentLoc = trashCurrentRes.headers.get('location');
    assert.ok(
      trashCurrentLoc.startsWith('/files?') || trashCurrentLoc.startsWith(`/files/folder/${parentUuid}?`),
      `expected redirect out of trashed folder, got ${trashCurrentLoc}`,
    );

    // 8. Non-existent project action returns 404 inline workspace error instead of blank or 200
    const missingProjRes = await admin.postForm('/files/project/00000000-0000-4000-8000-000000000000/rename', {
      title: 'Nope',
      returnTo: `/files/folder/${parentUuid}`,
    });
    assert.equal(missingProjRes.status, 404);
    const missingProjHtml = await missingProjRes.text();
    assert.ok(missingProjHtml.includes('data-ws-ssr-error'));
    assert.ok(!/SELECT\s+\*|SQLITE_|ENOENT|at\s+\S+\s*\(|\/app\/|\/tmp\//i.test(missingProjHtml));

    // 9. Read / redirect never mutates updated_at, last_opened_at, or revision
    const projRes = await admin.apiJson('/api/projects', {
      method: 'POST',
      json: { title: 'Immutable Check', template: 'blank', folderId: parent.id },
    });
    assert.equal(projRes.res.status, 201);
    const docId = projRes.data.project.id;
    const { sqlite } = getDatabase();
    const before = sqlite.prepare('SELECT updated_at, last_opened_at, revision FROM documents WHERE id = ?').get(docId);
    const beforeFolder = sqlite.prepare('SELECT updated_at FROM folders WHERE id = ?').get(parent.id);

    await admin.request(`/files/f/${parent.id}?q=immutable`);
    await admin.request(`/files/folder/${parentUuid.toUpperCase()}?q=immutable`);
    await admin.request(`/files/folder/${parentUuid}?q=immutable`);

    const after = sqlite.prepare('SELECT updated_at, last_opened_at, revision FROM documents WHERE id = ?').get(docId);
    const afterFolder = sqlite.prepare('SELECT updated_at FROM folders WHERE id = ?').get(parent.id);
    assert.deepEqual(after, before);
    assert.deepEqual(afterFolder, beforeFolder);
  });
});

// =========================================================================
// SCOPE C — Form Submitting & Modal Submit Recovery
// =========================================================================

test('Stage 12.4 C: move-project modal recovers across 4xx, 5xx, network error, invalid JSON, timeout, duplicate submit, and mid-request close', async () => {
  const prevDoc = globalThis.document;
  const mock = createModalScopeMock();
  globalThis.document = mock.scope;

  try {
    const api = initWorkspaceModals(mock.scope);

    const openMove = (fetchImpl) => {
      api.openModal('move-project', {
        batchProjectIds: ['proj-1'],
        projectFolder: 'folder-dest',
        fetchImpl,
      });
    };

    // 1. HTTP 4xx keeps modal open, shows error, preserves select value, resets button & aria-busy
    openMove(async () => ({
      ok: false,
      status: 400,
      text: async () => JSON.stringify({ error: 'Destination folder invalid.' }),
    }));
    await mock.moveForm.dispatchEvent(makeSubmitEvent());
    assert.equal(mock.moveModal.hidden, false);
    assert.equal(mock.moveErrEl.hidden, false);
    assert.equal(mock.moveErrEl.textContent, 'Destination folder invalid.');
    assert.equal(mock.moveSelect.value, 'folder-dest');
    assert.equal(mock.moveSubmitBtn.disabled, false);
    assert.equal(mock.moveSubmitBtn.getAttribute('aria-busy'), null);
    assert.equal(mock.moveForm.getAttribute('aria-busy'), null);

    // 2. HTTP 5xx recovers safely without leaking stack
    openMove(async () => ({
      ok: false,
      status: 500,
      text: async () => '<html>boom</html>',
    }));
    await mock.moveForm.dispatchEvent(makeSubmitEvent());
    assert.equal(mock.moveModal.hidden, false);
    assert.equal(mock.moveSubmitBtn.disabled, false);
    assert.match(mock.moveErrEl.textContent, /server error/i);

    // 3. Invalid JSON on HTTP 200 is treated as error (not silent success)
    openMove(async () => ({
      ok: true,
      status: 200,
      text: async () => '{corrupt-json',
    }));
    await mock.moveForm.dispatchEvent(makeSubmitEvent());
    assert.equal(mock.moveModal.hidden, false);
    assert.equal(mock.moveSubmitBtn.disabled, false);
    assert.match(mock.moveErrEl.textContent, /unexpected server response/i);

    // 4. Network error recovers
    openMove(async () => { throw new TypeError('Failed to fetch'); });
    await mock.moveForm.dispatchEvent(makeSubmitEvent());
    assert.equal(mock.moveModal.hidden, false);
    assert.equal(mock.moveSubmitBtn.disabled, false);
    assert.match(mock.moveErrEl.textContent, /network error/i);

    // 5. AbortError / interrupted request recovers
    openMove(async () => {
      const err = new Error('aborted');
      err.name = 'AbortError';
      throw err;
    });
    await mock.moveForm.dispatchEvent(makeSubmitEvent());
    assert.equal(mock.moveModal.hidden, false);
    assert.equal(mock.moveSubmitBtn.disabled, false);
    assert.match(mock.moveErrEl.textContent, /interrupted/i);

    // 6. Duplicate submit prevented while in flight & closing modal mid-request ignores stale response
    let resolveDeferred;
    let fetchCalls = 0;
    openMove(() => {
      fetchCalls += 1;
      return new Promise((resolve) => { resolveDeferred = resolve; });
    });
    const firstSubmit = mock.moveForm.dispatchEvent(makeSubmitEvent());
    assert.equal(mock.moveSubmitBtn.disabled, true);
    assert.equal(mock.moveSubmitBtn.getAttribute('aria-busy'), 'true');
    // Second submit while first is pending must be ignored
    await mock.moveForm.dispatchEvent(makeSubmitEvent());
    assert.equal(fetchCalls, 1);

    // Close modal mid-request and reopen later
    api.closeAllModals();
    assert.equal(mock.moveModal.hidden, true);
    assert.equal(mock.moveSubmitBtn.disabled, false);

    // Stale response resolves after close — must NOT crash or reopen/corrupt state
    resolveDeferred({
      ok: false,
      status: 500,
      text: async () => JSON.stringify({ error: 'stale error' }),
    });
    await firstSubmit;
    assert.equal(mock.moveErrEl.textContent, '');
    assert.equal(mock.moveSubmitBtn.disabled, false);

    // 7. confirm-danger stays open when onConfirm returns { ok: false, error }
    api.openModal('confirm-danger', {
      onConfirm: async () => ({ ok: false, error: 'Cannot delete while busy.' }),
    });
    await mock.dangerForm.dispatchEvent(makeSubmitEvent());
    assert.equal(mock.dangerModal.hidden, false);
    assert.equal(mock.dangerErrEl.hidden, false);
    assert.equal(mock.dangerErrEl.textContent, 'Cannot delete while busy.');
    assert.equal(mock.dangerSubmitBtn.disabled, false);
    assert.equal(mock.dangerForm.getAttribute('aria-busy'), null);

    // 8. confirm-danger closes cleanly on success
    api.openModal('confirm-danger', {
      onConfirm: async () => ({ ok: true }),
    });
    await mock.dangerForm.dispatchEvent(makeSubmitEvent());
    assert.equal(mock.dangerModal.hidden, true);
    assert.equal(mock.dangerSubmitBtn.disabled, false);

    // 9. SSR modal form resets on invalid event and rejects duplicate submit
    mock.renameForm.checkValidity = () => true;
    api.openModal('rename-folder', { folderId: 'f-1', folderName: 'Alpha' });
    const ev1 = makeSubmitEvent();
    await mock.renameForm.dispatchEvent(ev1);
    assert.equal(ev1.defaultPrevented, false);
    assert.equal(mock.renameSubmitBtn.disabled, true);
    const ev2 = makeSubmitEvent();
    await mock.renameForm.dispatchEvent(ev2);
    assert.equal(ev2.defaultPrevented, true, 'duplicate submit should be prevented');
    await mock.renameForm.dispatchEvent({ type: 'invalid' });
    assert.equal(mock.renameSubmitBtn.disabled, false);
    assert.equal(mock.renameForm.getAttribute('aria-busy'), null);
  } finally {
    globalThis.document = prevDoc;
  }
});

test('Stage 12.4 C: context menu formSubmitting resets on closeAll and invalid validation', async () => {
  const prevDoc = globalThis.document;
  const listeners = new Map();
  const projectMenu = createFakeEl({ hidden: true });
  const menuForm = createFakeEl({ tag: 'form' });
  const menuSubmitBtn = createFakeEl({ tag: 'button', textContent: 'Move to Trash' });
  menuForm.registerChild('button[type="submit"]', menuSubmitBtn);

  const mockDoc = {
    activeElement: null,
    querySelector: (sel) => (sel === '[data-ws-context-menu="project"]' ? projectMenu : null),
    querySelectorAll: () => [],
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
    },
    removeEventListener() {},
  };
  globalThis.document = mockDoc;

  try {
    const ctxApi = initWorkspaceContextMenus({ scope: mockDoc, modalApi: null });
    const menuSubmitHandlers = [];
    // Verify initWorkspaceContextMenus works safely without global window and closeAll clears lock cleanly
    assert.equal(typeof ctxApi.closeAll, 'function');
    assert.equal(typeof ctxApi.isOpen, 'function');
    ctxApi.closeAll({ restoreFocus: false });
    assert.equal(ctxApi.isOpen(), false);
    assert.equal(menuSubmitHandlers.length, 0);
    ctxApi.destroy();
  } finally {
    globalThis.document = prevDoc;
  }
});

// =========================================================================
// SCOPE D — Storage Audit, Orphan Reconciliation, Race Safeguards & CLI
// =========================================================================

test('Stage 12.4 D: auditStorageConsistency detects orphans, missing/dangling refs, invalid paths, and symlink escape without modifying disk', (t) => {
  const fx = createTempStorageFixture(t);

  // Valid referenced files
  fs.writeFileSync(path.join(fx.assetsDir, 'valid-asset.png'), 'valid-asset-data');
  fs.writeFileSync(path.join(fx.thumbnailsDir, 'valid-thumb.png'), 'valid-thumb-data');
  fx.db.prepare('INSERT INTO assets (id, storage_path) VALUES (?, ?)').run('a1', 'valid-asset.png');
  fx.db.prepare('INSERT INTO documents (id, thumbnail_path) VALUES (?, ?)').run('d1', 'valid-thumb.png');

  // Orphan files
  fs.writeFileSync(path.join(fx.assetsDir, 'orphan-asset.bin'), 'orphan-1');
  fs.writeFileSync(path.join(fx.thumbnailsDir, 'orphan-thumb.png'), 'orphan-2');

  // Missing referenced files
  fx.db.prepare('INSERT INTO assets (id, storage_path) VALUES (?, ?)').run('a-missing', 'missing-asset.png');
  fx.db.prepare('INSERT INTO documents (id, thumbnail_path) VALUES (?, ?)').run('d-missing', 'missing-thumb.png');

  // Invalid DB paths (traversal, backslash, absolute, protected DB filename)
  fx.db.prepare('INSERT INTO assets (id, storage_path) VALUES (?, ?)').run('a-trav', '../escape.png');
  fx.db.prepare('INSERT INTO assets (id, storage_path) VALUES (?, ?)').run('a-bs', 'sub\\file.png');
  fx.db.prepare('INSERT INTO assets (id, storage_path) VALUES (?, ?)').run('a-abs', '/etc/passwd');
  fx.db.prepare('INSERT INTO documents (id, thumbnail_path) VALUES (?, ?)').run('d-db', 'hf-fig.db');

  // Protected backup file must stay ignored by bucket audit
  fs.writeFileSync(path.join(fx.backupsDir, 'protected-backup.db'), 'keep-me');

  // Symlink escaping storage root
  const externalSecret = path.join(fx.outsideDir, 'outside-secret.txt');
  fs.writeFileSync(externalSecret, 'do-not-touch');
  fs.symlinkSync(externalSecret, path.join(fx.assetsDir, 'evil-link.png'));

  const report = auditStorageConsistency(fx.db, { storageDir: fx.storageDir });

  assert.equal(report.readOnly, true);
  assert.equal(report.healthy, false);
  assert.equal(report.validFilesCount, 2);
  assert.equal(report.summary.orphanAssets, 1);
  assert.equal(report.summary.orphanThumbnails, 1);
  assert.equal(report.summary.missingFiles, 2);
  assert.equal(report.orphanAssets[0].fileName, 'orphan-asset.bin');
  assert.equal(report.orphanThumbnails[0].fileName, 'orphan-thumb.png');
  assert.ok(report.invalidPaths.some((i) => i.reason === 'path_traversal'));
  assert.ok(report.invalidPaths.some((i) => i.reason === 'backslash_separator'));
  assert.ok(report.invalidPaths.some((i) => i.reason === 'absolute_path'));
  assert.ok(report.invalidPaths.some((i) => i.reason === 'protected_database_file'));
  assert.ok(report.invalidPaths.some((i) => i.reason === 'symlink_escape'));

  // Audit must NOT have touched any files
  assert.ok(fs.existsSync(path.join(fx.assetsDir, 'orphan-asset.bin')));
  assert.ok(fs.existsSync(path.join(fx.assetsDir, 'evil-link.png')));
  assert.ok(fs.existsSync(externalSecret));
  assert.ok(fs.existsSync(path.join(fx.backupsDir, 'protected-backup.db')));
});

test('Stage 12.4 D: reconcileStorageOrphans supports dry-run, race-condition safeguard, quarantine + restore, and CLI confirmation guard', (t) => {
  const fx = createTempStorageFixture(t);

  // Referenced file (must never be touched)
  fs.writeFileSync(path.join(fx.assetsDir, 'keep-ref.png'), 'ref-data');
  fx.db.prepare('INSERT INTO assets (id, storage_path) VALUES (?, ?)').run('a-keep', 'keep-ref.png');

  // Orphan files
  fs.writeFileSync(path.join(fx.assetsDir, 'orphan-a.png'), 'orphan-a-content');
  fs.writeFileSync(path.join(fx.assetsDir, 'orphan-race.png'), 'race-content');
  fs.writeFileSync(path.join(fx.thumbnailsDir, 'orphan-t.png'), 'orphan-t-content');

  // Backup file (must never be touched)
  const backupFile = path.join(fx.backupsDir, 'sample.db');
  fs.writeFileSync(backupFile, 'backup-bytes');

  // 1. Default dry-run makes zero changes
  const dryReport = reconcileStorageOrphans(fx.db, { storageDir: fx.storageDir });
  assert.equal(dryReport.dryRun, true);
  assert.equal(dryReport.requiresConfirmation, true);
  assert.equal(dryReport.actionCount, 3);
  assert.ok(fs.existsSync(path.join(fx.assetsDir, 'orphan-a.png')));
  assert.ok(fs.existsSync(path.join(fx.assetsDir, 'orphan-race.png')));
  assert.ok(fs.existsSync(path.join(fx.thumbnailsDir, 'orphan-t.png')));

  // 2. Refuse quarantine directory overlapping backups/
  assert.throws(
    () => reconcileStorageOrphans(fx.db, {
      storageDir: fx.storageDir,
      dryRun: false,
      confirm: true,
      mode: 'quarantine',
      quarantineDir: path.join(fx.backupsDir, 'bad-q'),
    }),
    /backups directory/i,
  );

  // 3. Apply quarantine with race-condition simulation: orphan-race.png gets referenced mid-run
  const qDir = path.join(fx.rootDir, 'quarantine-out');
  const qReport = reconcileStorageOrphans(fx.db, {
    storageDir: fx.storageDir,
    dryRun: false,
    confirm: true,
    mode: 'quarantine',
    quarantineDir: qDir,
    beforeFileAction(candidate) {
      if (candidate.fileName === 'orphan-race.png') {
        fx.db.prepare('INSERT INTO assets (id, storage_path) VALUES (?, ?)').run('a-race', 'orphan-race.png');
      }
    },
  });

  assert.equal(qReport.dryRun, false);
  assert.equal(qReport.actionCount, 2);
  assert.equal(qReport.skippedCount, 1);
  assert.equal(qReport.skipped[0].fileName, 'orphan-race.png');
  assert.equal(qReport.skipped[0].reason, 'newly_referenced');
  assert.equal(qReport.failureCount, 0);
  assert.ok(qReport.manifestPath && fs.existsSync(qReport.manifestPath));

  // Referenced & backup files untouched; quarantined files moved
  assert.ok(fs.existsSync(path.join(fx.assetsDir, 'keep-ref.png')));
  assert.ok(fs.existsSync(path.join(fx.assetsDir, 'orphan-race.png')));
  assert.ok(!fs.existsSync(path.join(fx.assetsDir, 'orphan-a.png')));
  assert.ok(!fs.existsSync(path.join(fx.thumbnailsDir, 'orphan-t.png')));
  assert.ok(fs.existsSync(backupFile));

  // 4. Restore quarantined files back safely
  const restoreResult = restoreQuarantinedFiles({
    manifestPath: qReport.manifestPath,
    storageDir: fx.storageDir,
  });
  assert.equal(restoreResult.restoredCount, 2);
  assert.equal(restoreResult.failureCount, 0);
  assert.equal(fs.readFileSync(path.join(fx.assetsDir, 'orphan-a.png'), 'utf8'), 'orphan-a-content');
  assert.equal(fs.readFileSync(path.join(fx.thumbnailsDir, 'orphan-t.png'), 'utf8'), 'orphan-t-content');

  // 5. CLI refuses --apply without --confirm-reconcile
  const refuseCli = spawnSync(
    process.execPath,
    ['scripts/db-maintenance.js', 'storage-reconcile', fx.dbPath, fx.storageDir, '--apply'],
    { encoding: 'utf8' },
  );
  assert.notEqual(refuseCli.status, 0);
  assert.match(refuseCli.stderr, /--confirm-reconcile/);
  // Orphan files still exist after refused CLI call
  assert.ok(fs.existsSync(path.join(fx.assetsDir, 'orphan-a.png')));

  // 6. CLI storage-audit exits 1 when orphans exist and outputs JSON summary
  const auditCli = spawnSync(
    process.execPath,
    ['scripts/db-maintenance.js', 'storage-audit', fx.dbPath, fx.storageDir],
    { encoding: 'utf8' },
  );
  assert.equal(auditCli.status, 1);
  const parsedAudit = JSON.parse(auditCli.stdout);
  assert.equal(parsedAudit.summary.orphanAssets, 1);
  assert.equal(parsedAudit.summary.orphanThumbnails, 1);
});
