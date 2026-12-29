import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { getDatabase } from '../apps/server/src/database/client.js';
import { resolveSafeStoragePath } from '../apps/server/src/storage/paths.js';
import {
  duplicateProjectsBatch,
  extractFolderUuid,
  extractProjectUuid,
  formatFolderUrl,
  formatProjectUrl,
  formatProjectUrlId,
  isValidUuid,
  moveFoldersBatch,
  moveProjectsBatch,
  permanentlyDeleteTrashBatch,
  restoreTrashBatch,
  toProjectDatabaseId,
  trashProjectsBatch,
} from '../apps/server/src/services/projectService.js';
import {
  computeMarqueeRect,
  initWorkspaceContextMenus,
  initWorkspaceDragAndDrop,
  initWorkspaceLayoutPersistence,
  initWorkspaceModals,
  initWorkspaceSelection,
  rectsIntersect,
} from '../apps/web/public/js/pages/files.js';
import {
  TestHttpClient,
  bootstrapAdminClient,
  withIsolatedServer,
} from './helpers/testServer.js';

function createClassList() {
  const set = new Set();
  return {
    add: (...names) => names.forEach((n) => set.add(n)),
    remove: (...names) => names.forEach((n) => set.delete(n)),
    toggle: (name, force) => {
      if (force === undefined) {
        if (set.has(name)) {
          set.delete(name);
          return false;
        }
        set.add(name);
        return true;
      }
      if (force) set.add(name);
      else set.delete(name);
      return Boolean(force);
    },
    contains: (name) => set.has(name),
  };
}

function createFakeElement(tag = 'div', attrs = {}) {
  const listeners = new Map();
  const children = [];
  const attrMap = new Map(Object.entries(attrs));
  const el = {
    tagName: tag.toUpperCase(),
    dataset: {},
    style: {},
    hidden: false,
    textContent: '',
    scrollLeft: 0,
    scrollTop: 0,
    scrollHeight: 1200,
    clientWidth: 800,
    clientHeight: 600,
    parentNode: null,
    classList: createClassList(),
    get className() {
      return el._className || '';
    },
    set className(val) {
      const next = String(val || '');
      el._className = next;
      for (const c of next.split(/\s+/).filter(Boolean)) el.classList.add(c);
    },
    _rect: { left: 0, top: 0, right: 800, bottom: 600, width: 800, height: 600 },
    _captured: new Set(),
    addEventListener(type, fn, opts) {
      const capture = typeof opts === 'boolean' ? opts : Boolean(opts?.capture);
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push({ fn, capture });
    },
    removeEventListener(type, fn, opts) {
      const capture = typeof opts === 'boolean' ? opts : Boolean(opts?.capture);
      const arr = listeners.get(type) || [];
      listeners.set(type, arr.filter((h) => h.fn !== fn || h.capture !== capture));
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
      for (const entry of [...(listeners.get(evt.type) || [])]) {
        entry.fn(evt);
        if (evt.stopped) break;
      }
      return evt;
    },
    appendChild(child) {
      if (child.parentNode && child.parentNode !== el) {
        child.parentNode.removeChild(child);
      }
      child.parentNode = el;
      if (!children.includes(child)) {
        children.push(child);
      }
      return child;
    },
    insertBefore(newChild, refChild) {
      if (newChild.parentNode) {
        newChild.parentNode.removeChild(newChild);
      }
      newChild.parentNode = el;
      const idx = refChild ? children.indexOf(refChild) : -1;
      if (idx >= 0) {
        children.splice(idx, 0, newChild);
      } else {
        children.push(newChild);
      }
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
    remove() {
      if (el.parentNode) el.parentNode.removeChild(el);
    },
    get children() {
      return children;
    },
    setAttribute(k, v) {
      attrMap.set(k, String(v));
      if (k === 'class') {
        for (const c of String(v).split(/\s+/).filter(Boolean)) el.classList.add(c);
      }
      if (k.startsWith('data-')) {
        const camel = k.slice(5).replace(/-([a-z])/g, (_, ch) => ch.toUpperCase());
        el.dataset[camel] = String(v);
      }
    },
    getAttribute(k) {
      if (k.startsWith('data-')) {
        const camel = k.slice(5).replace(/-([a-z])/g, (_, ch) => ch.toUpperCase());
        if (Object.prototype.hasOwnProperty.call(el.dataset, camel)) {
          return String(el.dataset[camel]);
        }
      }
      return attrMap.has(k) ? attrMap.get(k) : null;
    },
    getBoundingClientRect() {
      return { ...el._rect };
    },
    setPointerCapture(id) {
      el._captured.add(id);
    },
    releasePointerCapture(id) {
      el._captured.delete(id);
    },
    focus() {
      globalThis.document.activeElement = el;
    },
    contains(other) {
      if (other === el) return true;
      return children.some((c) => c === other || c.contains?.(other));
    },
    closest(selector) {
      const parts = selector.split(',').map((s) => s.trim()).filter(Boolean);
      let cur = el;
      while (cur) {
        for (const part of parts) {
          if (part === '[data-selectable="1"]' && cur.dataset?.selectable === '1') return cur;
          if (part === '[data-context-type="project"]' && cur.dataset?.contextType === 'project') return cur;
          if (part === '[data-context-type="folder"]' && cur.dataset?.contextType === 'folder') return cur;
          if (part === '[data-context-type]' && cur.dataset?.contextType) return cur;
          if (part === '[data-ws-context-menu]' && cur.dataset?.wsContextMenu) return cur;
          if (part === '[data-ctx-multi-action]' && cur.dataset?.ctxMultiAction) return cur;
          if (part === '[data-ctx-modal]' && cur.dataset?.ctxModal) return cur;
          if (part === '[data-ctx-group]' && cur.dataset?.ctxGroup) return cur;
          if (part === '[data-tree-item]' && cur.dataset?.treeItem !== undefined) return cur;
          if (part === '[data-tree-toggle]' && cur.dataset?.treeToggle !== undefined) return cur;
          if (part === 'a[role="menuitem"]' && cur.tagName === 'A' && cur.getAttribute?.('role') === 'menuitem') return cur;
          if (part === '.ws-tree-row[data-folder-id]' && cur.classList?.contains('ws-tree-row') && cur.dataset?.folderId) return cur;
          if (part === '.ws-folder-card[data-folder-id]' && cur.classList?.contains('ws-folder-card') && cur.dataset?.folderId) return cur;
          if (part === '.ws-folder-row[data-folder-id]' && cur.classList?.contains('ws-folder-row') && cur.dataset?.folderId) return cur;
          if (part === '[data-drop-folder-target="1"][data-folder-id]' && cur.dataset?.dropFolderTarget === '1' && cur.dataset?.folderId) return cur;
          if (part === '[data-drop-root-target="1"]' && cur.dataset?.dropRootTarget === '1') return cur;
          if (part === '.ws-tree-toggle' && cur.classList?.contains('ws-tree-toggle')) return cur;
          if (part === 'a' && cur.tagName === 'A') return cur;
          if (part === 'button' && cur.tagName === 'BUTTON') return cur;
          if (part === 'input' && cur.tagName === 'INPUT') return cur;
          if (part === 'select' && cur.tagName === 'SELECT') return cur;
          if (part === 'textarea' && cur.tagName === 'TEXTAREA') return cur;
          if (part === 'label' && cur.tagName === 'LABEL') return cur;
          if (part === 'form' && cur.tagName === 'FORM') return cur;
          if (part.startsWith('.') && cur.classList?.contains(part.slice(1))) return cur;
        }
        cur = cur.parentNode;
      }
      return null;
    },
    querySelectorAll(selector) {
      const results = [];
      const visit = (node) => {
        for (const child of node.children || []) {
          if (selector === '[data-selectable="1"]' && child.dataset?.selectable === '1') {
            results.push(child);
          } else if (selector === '[data-context-type="project"]' && child.dataset?.contextType === 'project') {
            results.push(child);
          } else if (selector === '[data-context-type="folder"]' && child.dataset?.contextType === 'folder') {
            results.push(child);
          } else if (selector === '[data-ctx-group]' && child.dataset?.ctxGroup) {
            results.push(child);
          } else if (selector === '[role="menuitem"]' && child.getAttribute?.('role') === 'menuitem') {
            results.push(child);
          } else if (selector === '[data-site-modal]' && child.dataset?.siteModal) {
            results.push(child);
          } else if (selector === '.ws-tree-row[data-folder-id]' && child.classList?.contains('ws-tree-row') && child.dataset?.folderId) {
            results.push(child);
          } else if (selector.startsWith('[data-context-type="project"][data-project-id="')) {
            const match = selector.match(/data-project-id="([^"]+)"/);
            if (match && child.dataset?.contextType === 'project' && child.dataset?.projectId === match[1]) {
              results.push(child);
            }
          } else if (selector.startsWith('[data-context-type="folder"][data-folder-id="')) {
            const match = selector.match(/data-folder-id="([^"]+)"/);
            if (match && child.dataset?.contextType === 'folder' && child.dataset?.folderId === match[1]) {
              results.push(child);
            }
          }
          visit(child);
        }
      };
      visit(el);
      return results;
    },
    querySelector(selector) {
      const map = {
        '.ws-content': () => el._contentEl || null,
        '[data-ws-selection-count]': () => el._countEl || null,
        '[data-ws-toolbar-hint]': () => el._hintEl || null,
        '[data-ws-feedback]': () => el._feedbackEl || null,
        '[data-ws-empty-state]': () => el._emptyStateEl || null,
        '[data-ws-folder-grid]': () => el._folderGridEl || null,
        '.ws-folder-grid': () => el._folderGridEl || null,
        '[data-ws-project-grid]': () => el._projectGridEl || null,
        '.ws-project-grid': () => el._projectGridEl || null,
        '[data-ws-project-list]': () => el._projectListEl || null,
        '.ws-project-list': () => el._projectListEl || null,
        '[data-ws-list-body]': () => el._listBodyEl || null,
        'meta[name="csrf-token"]': () => el._csrfMeta || null,
        '[data-ws-context-menu="project"]': () => el._projectMenu || null,
        '[data-ws-context-menu="folder"]': () => el._folderMenu || null,
        '[data-ws-context-menu="multi"]': () => el._multiMenu || null,
        '[data-ctx-project-open]': () => el._openLink || null,
        '[data-ctx-project-duplicate-form]': () => el._dupForm || null,
        '[data-ctx-project-trash-form]': () => el._trashForm || null,
        '[data-ctx-project-restore-form]': () => el._restoreForm || null,
        '[data-ctx-folder-open]': () => el._openLink || null,
        '[data-ctx-folder-duplicate-form]': () => el._dupForm || null,
        '[data-ctx-folder-trash-form]': () => el._trashForm || null,
        '[data-ctx-folder-restore-form]': () => el._restoreForm || null,
        '[data-ctx-multi-action="duplicate"]': () => el._multiDupBtn || null,
        '[data-ctx-multi-action="move"]': () => el._multiMoveBtn || null,
        '[data-ctx-multi-action="trash"]': () => el._multiTrashBtn || null,
        '[data-ctx-multi-action="restore"]': () => el._multiRestoreBtn || null,
        '[data-ctx-multi-action="delete-forever"]': () => el._multiDeleteBtn || null,
        '.ws-nav-item[href="/files/trash"]': () => el._trashNavItem || null,
        '[data-move-project-form]': () => el._moveProjectForm || null,
        '#modal-move-project-title': () => el._moveProjectTitle || null,
        '[data-move-project-label]': () => el._moveProjectLabel || null,
        '[data-move-project-select]': () => el._moveProjectSelect || null,
        '[data-danger-form]': () => el._dangerForm || null,
        '[data-danger-title-el]': () => el._dangerTitleEl || null,
        '[data-danger-copy-el]': () => el._dangerCopyEl || null,
        '[data-danger-submit-el]': () => el._dangerSubmitEl || null,
        'button[type="submit"]': () => el._submitBtn || null,
      };
      if (map[selector]) return map[selector]();
      if (selector === '[data-folder-tree]') return el._folderTreeEl || null;
      if (selector === '.ws-sidebar') return el._sidebarEl || null;
      if (selector === '[data-move-folder-select]') return el._moveFolderSelect || null;
      if (selector === '.ws-folder-count') return el._folderCountEl || null;
      const folderCardMatch = selector.match(/^\.ws-folder-card\[data-folder-id="([^"]+)"\]$/);
      if (folderCardMatch) {
        return el.querySelectorAll('[data-context-type="folder"]')
          .find((card) => card.classList?.contains('ws-folder-card') && card.dataset.folderId === folderCardMatch[1]) || null;
      }
      const rowMatch = selector.match(/^\.ws-tree-row\[data-folder-id="([^"]+)"\]$/);
      if (rowMatch) {
        return el.querySelectorAll('.ws-tree-row[data-folder-id]')
          .find((row) => row.dataset.folderId === rowMatch[1]) || null;
      }
      const countMatch = selector.match(/^\.ws-tree-row\[data-folder-id="([^"]+)"\] \.(ws-nav-count|ws-tree-count)$/);
      if (countMatch) {
        const treeRow = el.querySelectorAll('.ws-tree-row[data-folder-id]')
          .find((row) => row.dataset.folderId === countMatch[1]);
        return treeRow?._countEl || null;
      }
      if (selector === '.ws-nav-count' || selector === '.ws-tree-count') return el._countEl || null;
      return null;
    },
  };
  return el;
}

function setupWorkspaceHarness({
  view = 'all',
  multiselect = '1',
  layout = 'grid',
  activeFolderId = '',
  fetchImpl = null,
} = {}) {
  const prevDocument = globalThis.document;
  const prevWindow = globalThis.window;

  const docEl = createFakeElement('document');
  const bodyEl = createFakeElement('body');
  const windowEl = createFakeElement('window');
  windowEl.innerWidth = 1280;
  windowEl.innerHeight = 720;
  const baseHref = view === 'recent'
    ? 'http://localhost/files/recent'
    : view === 'trash'
      ? 'http://localhost/files/trash'
      : view === 'folder'
        ? `http://localhost/files/folder/${activeFolderId.replace(/^fld_/, '')}`
        : 'http://localhost/files';
  windowEl.location = { href: baseHref };

  const root = createFakeElement('div');
  const countEl = createFakeElement('span');
  countEl.hidden = true;
  const hintEl = createFakeElement('span');
  const feedbackEl = createFakeElement('div');
  feedbackEl.hidden = true;
  const emptyStateEl = createFakeElement('div');
  emptyStateEl.hidden = true;
  const csrfMeta = createFakeElement('meta');
  csrfMeta.setAttribute('name', 'csrf-token');
  csrfMeta.setAttribute('content', 'csrf-stage1010-test');

  const trashNavItem = createFakeElement('a');
  trashNavItem.classList.add('ws-nav-item');
  trashNavItem.href = '/files/trash';
  const trashBadgeEl = createFakeElement('span');
  trashBadgeEl.classList.add('ws-nav-count');
  trashBadgeEl.textContent = '4';
  trashNavItem._countEl = trashBadgeEl;
  trashNavItem.appendChild(trashBadgeEl);

  root._countEl = countEl;
  root._hintEl = hintEl;
  root._feedbackEl = feedbackEl;
  root._emptyStateEl = emptyStateEl;
  root._csrfMeta = csrfMeta;
  root._trashNavItem = trashNavItem;

  const content = createFakeElement('div');
  content.classList.add('ws-content');
  content.dataset.wsMultiselect = multiselect;
  content.dataset.wsView = view;
  content.dataset.wsActiveFolderId = activeFolderId;
  content._emptyStateEl = emptyStateEl;
  content._rect = { left: 200, top: 100, right: 1000, bottom: 700, width: 800, height: 600 };
  root._contentEl = content;

  const folderGridEl = createFakeElement('div');
  folderGridEl.dataset.wsFolderGrid = '';
  const projectGridEl = createFakeElement('div');
  projectGridEl.dataset.wsProjectGrid = '';
  const listWrapEl = createFakeElement('div');
  listWrapEl.dataset.wsProjectList = '';
  const listBodyEl = createFakeElement('tbody');
  listBodyEl.dataset.wsListBody = '';
  if (layout === 'list') {
    listWrapEl.appendChild(listBodyEl);
    content.appendChild(listWrapEl);
    content._projectListEl = listWrapEl;
    content._listBodyEl = listBodyEl;
    root._projectListEl = listWrapEl;
    root._listBodyEl = listBodyEl;
  } else {
    content.appendChild(folderGridEl);
    content.appendChild(projectGridEl);
    content._folderGridEl = folderGridEl;
    content._projectGridEl = projectGridEl;
    root._folderGridEl = folderGridEl;
    root._projectGridEl = projectGridEl;
  }
  content.appendChild(emptyStateEl);

  const isTrash = view === 'trash';
  const makeFolder = (id, name, rect, trashed = isTrash) => {
    const uuid = id.replace(/^fld_/, '');
    const f = createFakeElement(layout === 'list' ? 'tr' : 'div');
    f.classList.add(layout === 'list' ? 'ws-folder-row' : 'ws-folder-card');
    f.dataset.contextType = 'folder';
    f.dataset.folderId = id;
    f.dataset.folderName = name;
    f.dataset.folderTrashed = trashed ? '1' : '0';
    f.dataset.folderHref = trashed ? `/files/trash/folder/${uuid}` : `/files/folder/${uuid}`;
    if (multiselect === '1') f.dataset.selectable = '1';
    f._rect = rect;
    const link = createFakeElement('a');
    link.href = f.dataset.folderHref;
    f.appendChild(link);
    f._link = link;
    (layout === 'list' ? listBodyEl : folderGridEl).appendChild(f);
    return f;
  };

  const makeProject = (id, title, rect, trashed = isTrash) => {
    const uuid = id.replace(/^doc_/, '');
    const p = createFakeElement(layout === 'list' ? 'tr' : 'article');
    p.classList.add(layout === 'list' ? 'ws-project-row' : 'ws-project-card');
    p.dataset.contextType = 'project';
    p.dataset.projectId = id;
    p.dataset.projectUrlId = uuid;
    p.dataset.projectTitle = title;
    p.dataset.projectFolder = activeFolderId || '';
    p.dataset.projectTrashed = trashed ? '1' : '0';
    const fromPath = view === 'recent' ? '%2Ffiles%2Frecent' : '%2Ffiles';
    p.dataset.projectHref = `/files/frame/${uuid}?from=${fromPath}`;
    if (multiselect === '1') p.dataset.selectable = '1';
    p._rect = rect;
    const link = createFakeElement('a');
    link.href = p.dataset.projectHref;
    p.appendChild(link);
    p._link = link;
    (layout === 'list' ? listBodyEl : projectGridEl).appendChild(p);
    return p;
  };

  const makeSidebarFolder = (id, name, count, trashed = false) => {
    const row = createFakeElement('div');
    row.classList.add('ws-tree-row');
    row.dataset.folderId = id;
    row.dataset.folderName = name;
    row.dataset.folderTrashed = trashed ? '1' : '0';
    const cEl = createFakeElement('span');
    cEl.classList.add('ws-nav-count');
    cEl.textContent = String(count);
    row._countEl = cEl;
    row.appendChild(cEl);
    root.appendChild(row);
    return row;
  };

  const f1 = makeFolder('fld_aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'Alpha', { left: 220, top: 120, right: 420, bottom: 180, width: 200, height: 60 });
  const f2 = makeFolder('fld_bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 'Beta', { left: 450, top: 120, right: 650, bottom: 180, width: 200, height: 60 });
  const p1 = makeProject('doc_11111111-1111-4111-8111-111111111111', 'Landing',
    layout === 'list'
      ? { left: 220, top: 220, right: 960, bottom: 264, width: 740, height: 44 }
      : { left: 220, top: 220, right: 480, bottom: 380, width: 260, height: 160 });
  const p2 = makeProject('doc_22222222-2222-4222-8222-222222222222', 'Dashboard',
    layout === 'list'
      ? { left: 220, top: 270, right: 960, bottom: 314, width: 740, height: 44 }
      : { left: 500, top: 220, right: 760, bottom: 380, width: 260, height: 160 });
  const p3 = makeProject('doc_33333333-3333-4333-8333-333333333333', 'Mobile',
    layout === 'list'
      ? { left: 220, top: 520, right: 960, bottom: 564, width: 740, height: 44 }
      : { left: 220, top: 440, right: 480, bottom: 600, width: 260, height: 160 });

  const sideAlpha = makeSidebarFolder(f1.dataset.folderId, 'Alpha', 0);
  const sideBeta = makeSidebarFolder(f2.dataset.folderId, 'Beta', 1);
  const sideTrashed = makeSidebarFolder('fld_cccccccc-cccc-4ccc-8ccc-cccccccccccc', 'Old Trash', 0, true);

  const projectMenu = createFakeElement('div');
  projectMenu.dataset.wsContextMenu = 'project';
  projectMenu.hidden = true;
  projectMenu._openLink = createFakeElement('a');
  projectMenu._dupForm = createFakeElement('form');
  projectMenu._trashForm = createFakeElement('form');
  projectMenu._restoreForm = createFakeElement('form');

  const folderMenu = createFakeElement('div');
  folderMenu.dataset.wsContextMenu = 'folder';
  folderMenu.hidden = true;
  folderMenu._openLink = createFakeElement('a');
  folderMenu._dupForm = createFakeElement('form');
  folderMenu._trashForm = createFakeElement('form');
  folderMenu._restoreForm = createFakeElement('form');

  const multiMenu = createFakeElement('div');
  multiMenu.dataset.wsContextMenu = 'multi';
  multiMenu.hidden = true;
  const multiDupBtn = createFakeElement('button');
  multiDupBtn.setAttribute('role', 'menuitem');
  multiDupBtn.dataset.ctxGroup = 'multi-active';
  multiDupBtn.dataset.ctxMultiAction = 'duplicate';
  const multiMoveBtn = createFakeElement('button');
  multiMoveBtn.setAttribute('role', 'menuitem');
  multiMoveBtn.dataset.ctxGroup = 'multi-active';
  multiMoveBtn.dataset.ctxMultiAction = 'move';
  const multiTrashBtn = createFakeElement('button');
  multiTrashBtn.setAttribute('role', 'menuitem');
  multiTrashBtn.dataset.ctxGroup = 'multi-active';
  multiTrashBtn.dataset.ctxMultiAction = 'trash';
  const multiRestoreBtn = createFakeElement('button');
  multiRestoreBtn.setAttribute('role', 'menuitem');
  multiRestoreBtn.dataset.ctxGroup = 'multi-trash';
  multiRestoreBtn.dataset.ctxMultiAction = 'restore';
  multiRestoreBtn.hidden = true;
  const multiDeleteBtn = createFakeElement('button');
  multiDeleteBtn.setAttribute('role', 'menuitem');
  multiDeleteBtn.dataset.ctxGroup = 'multi-trash';
  multiDeleteBtn.dataset.ctxMultiAction = 'delete-forever';
  multiDeleteBtn.hidden = true;
  multiMenu.appendChild(multiDupBtn);
  multiMenu.appendChild(multiMoveBtn);
  multiMenu.appendChild(multiTrashBtn);
  multiMenu.appendChild(multiRestoreBtn);
  multiMenu.appendChild(multiDeleteBtn);
  multiMenu._multiDupBtn = multiDupBtn;
  multiMenu._multiMoveBtn = multiMoveBtn;
  multiMenu._multiTrashBtn = multiTrashBtn;
  multiMenu._multiRestoreBtn = multiRestoreBtn;
  multiMenu._multiDeleteBtn = multiDeleteBtn;

  const moveProjectModal = createFakeElement('div');
  moveProjectModal.dataset.siteModal = 'move-project';
  moveProjectModal.hidden = true;
  const moveProjectForm = createFakeElement('form');
  moveProjectForm.dataset.moveProjectForm = '';
  const moveProjectTitle = createFakeElement('h2');
  const moveProjectLabel = createFakeElement('p');
  const moveProjectSelect = createFakeElement('select');
  moveProjectSelect.value = f1.dataset.folderId;
  const moveProjectSubmit = createFakeElement('button');
  moveProjectForm.appendChild(moveProjectSelect);
  moveProjectForm.appendChild(moveProjectSubmit);
  moveProjectForm._moveProjectSelect = moveProjectSelect;
  moveProjectForm._submitBtn = moveProjectSubmit;
  moveProjectModal.appendChild(moveProjectTitle);
  moveProjectModal.appendChild(moveProjectLabel);
  moveProjectModal.appendChild(moveProjectForm);
  moveProjectModal._moveProjectForm = moveProjectForm;
  moveProjectModal._moveProjectTitle = moveProjectTitle;
  moveProjectModal._moveProjectLabel = moveProjectLabel;
  moveProjectModal._moveProjectSelect = moveProjectSelect;

  const dangerModal = createFakeElement('div');
  dangerModal.dataset.siteModal = 'confirm-danger';
  dangerModal.hidden = true;
  const dangerForm = createFakeElement('form');
  dangerForm.dataset.dangerForm = '';
  const dangerTitleEl = createFakeElement('h2');
  const dangerCopyEl = createFakeElement('p');
  const dangerSubmitEl = createFakeElement('button');
  dangerForm.appendChild(dangerSubmitEl);
  dangerForm._dangerSubmitEl = dangerSubmitEl;
  dangerModal.appendChild(dangerTitleEl);
  dangerModal.appendChild(dangerCopyEl);
  dangerModal.appendChild(dangerForm);
  dangerModal._dangerForm = dangerForm;
  dangerModal._dangerTitleEl = dangerTitleEl;
  dangerModal._dangerCopyEl = dangerCopyEl;
  dangerModal._dangerSubmitEl = dangerSubmitEl;

  root._projectMenu = projectMenu;
  root._folderMenu = folderMenu;
  root._multiMenu = multiMenu;
  root._moveProjectForm = moveProjectForm;
  root._dangerForm = dangerForm;
  root.appendChild(moveProjectModal);
  root.appendChild(dangerModal);
  root.appendChild(trashNavItem);
  root.appendChild(content);

  let currentHoverTarget = null;
  docEl.body = bodyEl;
  docEl.activeElement = bodyEl;
  docEl.createElement = (tag) => createFakeElement(tag);
  docEl.createElementNS = (_ns, tag) => createFakeElement(tag);
  docEl.querySelector = (sel) => root.querySelector(sel);
  docEl.querySelectorAll = (sel) => root.querySelectorAll(sel);
  docEl.elementFromPoint = () => currentHoverTarget;

  globalThis.document = docEl;
  globalThis.window = windowEl;

  const modalApi = initWorkspaceModals(root);
  let ctxApi = null;
  let dragApi = null;
  const selectionApi = initWorkspaceSelection({
    root,
    container: content,
    hasBlockingOverlay: () => Boolean(ctxApi?.isOpen?.() || dragApi?.isDragging?.()),
  });
  dragApi = initWorkspaceDragAndDrop({
    root,
    container: content,
    selectionApi,
    fetchImpl: fetchImpl || undefined,
    elementFromPointImpl: () => currentHoverTarget,
  });
  ctxApi = initWorkspaceContextMenus({
    modalApi,
    selectionApi,
    dragApi,
    fetchImpl: fetchImpl || undefined,
    root,
  });

  return {
    root,
    content,
    countEl,
    hintEl,
    feedbackEl,
    emptyStateEl,
    folderGridEl,
    projectGridEl,
    listBodyEl,
    bodyEl,
    docEl,
    windowEl,
    projectMenu,
    folderMenu,
    multiMenu,
    moveProjectModal,
    moveProjectForm,
    moveProjectSelect,
    dangerModal,
    dangerForm,
    dangerCopyEl,
    trashBadgeEl,
    items: { f1, f2, p1, p2, p3 },
    sidebar: { sideAlpha, sideBeta, sideTrashed },
    setHoverTarget(target) { currentHoverTarget = target; },
    modalApi,
    selectionApi,
    ctxApi,
    dragApi,
    teardown() {
      dragApi.destroy();
      ctxApi.destroy();
      selectionApi.destroy();
      globalThis.document = prevDocument;
      globalThis.window = prevWindow;
    },
  };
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

test('Stage 10.10 refinement unit: canonical raw-UUID helpers for project & folder URLs keep DB prefixes intact', () => {
  const uuid = '3eeabab9-bcb9-4e9a-9063-246d266a0686';
  const docId = `doc_${uuid}`;
  const fldId = `fld_${uuid}`;

  assert.equal(isValidUuid(uuid), true);
  assert.equal(isValidUuid(`doc_${uuid}`), false);
  assert.equal(isValidUuid(`fld_${uuid}`), false);
  assert.equal(isValidUuid('not-a-uuid'), false);

  assert.equal(extractProjectUuid(docId), uuid);
  assert.equal(extractProjectUuid(`design_${uuid}`), uuid);
  assert.equal(extractProjectUuid(uuid), uuid);
  assert.equal(extractFolderUuid(fldId), uuid);
  assert.equal(extractFolderUuid(uuid), uuid);

  assert.equal(formatProjectUrlId(docId), uuid);
  assert.equal(formatProjectUrlId(`design_${uuid}`), uuid);
  assert.equal(toProjectDatabaseId(`design_${uuid}`), docId);
  assert.equal(toProjectDatabaseId(uuid), docId);
  assert.equal(toProjectDatabaseId(docId), docId);

  assert.equal(formatProjectUrl(docId), `/files/frame/${uuid}`);
  assert.equal(
    formatProjectUrl(docId, { from: '/files/recent' }),
    `/files/frame/${uuid}?from=%2Ffiles%2Frecent`,
  );
  assert.equal(formatFolderUrl(fldId), `/files/folder/${uuid}`);

  assert.deepEqual(
    computeMarqueeRect({ x: 300, y: 200 }, { x: 100, y: 50 }),
    { left: 100, top: 50, right: 300, bottom: 200, width: 200, height: 150 },
  );
  assert.equal(rectsIntersect({ left: 0, top: 0, right: 10, bottom: 10 }, { left: 5, top: 5, right: 15, bottom: 15 }), true);
  assert.equal(rectsIntersect({ left: 0, top: 0, right: 10, bottom: 10 }, { left: 10, top: 0, right: 20, bottom: 10 }), false);
});

test('Stage 10.10 refinement unit: All Files/Folder single click, Ctrl/Cmd toggle, double-click open, Escape & context menu', () => {
  const h = setupWorkspaceHarness({ view: 'all', layout: 'grid' });
  try {
    const { content, countEl, hintEl, docEl, windowEl, projectMenu, multiMenu, items, selectionApi } = h;

    const p1Click = content.dispatchEvent({ type: 'click', button: 0, target: items.p1._link });
    assert.equal(p1Click.defaultPrevented, true);
    assert.deepEqual(selectionApi.getSelectedKeys(), [`project:${items.p1.dataset.projectId}`]);
    assert.equal(countEl.hidden, false);
    assert.equal(countEl.textContent, '1 selected');
    assert.equal(hintEl.hidden, true);

    content.dispatchEvent({ type: 'click', button: 0, target: items.f1._link });
    assert.deepEqual(selectionApi.getSelectedKeys(), [`folder:${items.f1.dataset.folderId}`]);

    content.dispatchEvent({ type: 'click', button: 0, ctrlKey: true, target: items.p1 });
    content.dispatchEvent({ type: 'click', button: 0, metaKey: true, target: items.p2 });
    assert.equal(selectionApi.getCount(), 3);
    assert.equal(countEl.textContent, '3 selected');

    content.dispatchEvent({ type: 'click', button: 0, ctrlKey: true, target: items.p1 });
    assert.equal(selectionApi.getCount(), 2);

    // Right-click selected item preserves group selection & opens multi-select menu
    docEl.dispatchEvent({ type: 'contextmenu', clientX: 550, clientY: 260, target: items.p2 });
    assert.equal(selectionApi.getCount(), 2);
    assert.equal(multiMenu.hidden, false);
    assert.equal(projectMenu.hidden, true);

    // Escape closes context menu first, then clears selection
    docEl.dispatchEvent({ type: 'keydown', key: 'Escape' });
    assert.equal(multiMenu.hidden, true);
    assert.equal(selectionApi.getCount(), 2);

    docEl.dispatchEvent({ type: 'keydown', key: 'Escape' });
    assert.equal(selectionApi.getCount(), 0);
    assert.equal(countEl.hidden, true);

    // Right-click unselected item while 2 selected resets selection to that single item and opens single menu
    selectionApi.selectOnly(items.p1);
    content.dispatchEvent({ type: 'click', button: 0, ctrlKey: true, target: items.p2 });
    assert.equal(selectionApi.getCount(), 2);
    docEl.dispatchEvent({ type: 'contextmenu', clientX: 280, clientY: 460, target: items.p3 });
    assert.deepEqual(selectionApi.getSelectedKeys(), [`project:${items.p3.dataset.projectId}`]);
    assert.equal(projectMenu.hidden, false);
    assert.equal(multiMenu.hidden, true);

    // Right-click empty area closes open context menu
    docEl.dispatchEvent({ type: 'contextmenu', clientX: 10, clientY: 10, target: content });
    assert.equal(projectMenu.hidden, true);

    // Double-click opens canonical raw-UUID URLs
    content.dispatchEvent({ type: 'dblclick', button: 0, target: items.p1 });
    assert.equal(windowEl.location.href, `/files/frame/${items.p1.dataset.projectUrlId}?from=%2Ffiles`);
    content.dispatchEvent({ type: 'dblclick', button: 0, target: items.f2 });
    assert.equal(windowEl.location.href, `/files/folder/${items.f2.dataset.folderId.replace(/^fld_/, '')}`);
  } finally {
    h.teardown();
  }
});

test('Stage 10.10 refinement unit: Recent multi-select preserves single-click open, supports Ctrl/Cmd, marquee, Escape, and drag click suppression', () => {
  const h = setupWorkspaceHarness({ view: 'recent', layout: 'grid' });
  try {
    const { content, countEl, docEl, windowEl, items, selectionApi } = h;

    // 1. Plain single click on Recent project is NOT prevented (allows opening project directly)
    const plainClick = content.dispatchEvent({ type: 'click', button: 0, target: items.p1._link });
    assert.equal(plainClick.defaultPrevented, false, 'Plain click on Recent must still open project');
    assert.equal(selectionApi.getCount(), 0);

    // 2. Ctrl+click toggles selection WITHOUT opening project
    const ctrlAdd1 = content.dispatchEvent({ type: 'click', button: 0, ctrlKey: true, target: items.p1._link });
    assert.equal(ctrlAdd1.defaultPrevented, true);
    assert.equal(selectionApi.isSelected(items.p1), true);
    assert.equal(countEl.textContent, '1 selected');

    // 3. Cmd+click (metaKey) adds second project
    const metaAdd2 = content.dispatchEvent({ type: 'click', button: 0, metaKey: true, target: items.p2._link });
    assert.equal(metaAdd2.defaultPrevented, true);
    assert.equal(selectionApi.getCount(), 2);
    assert.equal(countEl.textContent, '2 selected');

    // 4. Ctrl+click removes already selected project
    content.dispatchEvent({ type: 'click', button: 0, ctrlKey: true, target: items.p1._link });
    assert.equal(selectionApi.getCount(), 1);
    assert.equal(selectionApi.isSelected(items.p2), true);

    // 5. Escape clears selection
    docEl.dispatchEvent({ type: 'keydown', key: 'Escape' });
    assert.equal(selectionApi.getCount(), 0);
    assert.equal(countEl.hidden, true);

    // 6. Marquee selection on empty area selects multiple Recent projects
    content.dispatchEvent({ type: 'pointerdown', button: 0, pointerId: 1, clientX: 210, clientY: 210, target: content });
    windowEl.dispatchEvent({ type: 'pointermove', pointerId: 1, clientX: 780, clientY: 390 });
    assert.equal(content.dataset.isMarquee, '1');
    assert.deepEqual(
      selectionApi.getSelectedKeys().sort(),
      [`project:${items.p1.dataset.projectId}`, `project:${items.p2.dataset.projectId}`].sort(),
    );
    windowEl.dispatchEvent({ type: 'pointerup', pointerId: 1, clientX: 780, clientY: 390 });
    assert.equal(selectionApi.getCount(), 2);

    // 7. Drag starting on a project suppresses single-click navigation
    selectionApi.suppressClick();
    const afterDragClick = content.dispatchEvent({ type: 'click', button: 0, target: items.p1._link });
    assert.equal(afterDragClick.defaultPrevented, true, 'Click immediately after drag must be suppressed');

    // 8. Double-click still opens when no drag occurred
    content.dispatchEvent({ type: 'dblclick', button: 0, target: items.p3 });
    assert.equal(windowEl.location.href, `/files/frame/${items.p3.dataset.projectUrlId}?from=%2Ffiles%2Frecent`);
  } finally {
    h.teardown();
  }
});

test('Stage 10.10 refinement unit: marquee selection works in Grid & List views, respects scroll, and cleans up on pointercancel', () => {
  const grid = setupWorkspaceHarness({ view: 'all', layout: 'grid' });
  try {
    const { content, windowEl, bodyEl, items, selectionApi } = grid;
    content.dispatchEvent({ type: 'pointerdown', button: 0, pointerId: 1, clientX: 210, clientY: 110, target: content });
    windowEl.dispatchEvent({ type: 'pointermove', pointerId: 1, clientX: 700, clientY: 300 });
    assert.equal(content.dataset.isMarquee, '1');
    assert.equal(bodyEl.children.length, 1);
    assert.equal(selectionApi.getCount(), 4);
    assert.equal(selectionApi.isSelected(items.p3), false);

    windowEl.dispatchEvent({ type: 'pointerup', pointerId: 1, clientX: 700, clientY: 300 });
    assert.equal(bodyEl.children.length, 0);
    content.dispatchEvent({ type: 'click', button: 0, target: content });
    assert.equal(selectionApi.getCount(), 4);

    // Pointercancel restores prior selection
    selectionApi.selectOnly(items.p1);
    content.dispatchEvent({ type: 'pointerdown', button: 0, pointerId: 2, ctrlKey: true, clientX: 210, clientY: 110, target: content });
    windowEl.dispatchEvent({ type: 'pointermove', pointerId: 2, clientX: 700, clientY: 300 });
    windowEl.dispatchEvent({ type: 'pointercancel', pointerId: 2 });
    assert.deepEqual(selectionApi.getSelectedKeys(), [`project:${items.p1.dataset.projectId}`]);
    assert.equal(bodyEl.children.length, 0);
  } finally {
    grid.teardown();
  }

  const list = setupWorkspaceHarness({ view: 'all', layout: 'list' });
  try {
    const { content, windowEl, items, selectionApi } = list;
    content.dispatchEvent({ type: 'pointerdown', button: 0, pointerId: 10, clientX: 205, clientY: 215, target: content });
    windowEl.dispatchEvent({ type: 'pointermove', pointerId: 10, clientX: 500, clientY: 320 });
    windowEl.dispatchEvent({ type: 'pointerup', pointerId: 10, clientX: 500, clientY: 320 });
    assert.deepEqual(
      selectionApi.getSelectedKeys().sort(),
      [`project:${items.p1.dataset.projectId}`, `project:${items.p2.dataset.projectId}`].sort(),
    );
  } finally {
    list.teardown();
  }

  const trash = setupWorkspaceHarness({ view: 'trash', multiselect: '1' });
  try {
    assert.equal(trash.selectionApi.enabled, true, 'Trash view must enable multi-select');
    assert.equal(trash.dragApi.enabled, false, 'Trash view must disable project drag & drop');
  } finally {
    trash.teardown();
  }
});

test('Stage 10.10 refinement unit: drag & drop carries single or selected projects, highlights targets, rejects invalid drops, updates DOM live, and cleans up', async () => {
  const fetchCalls = [];
  const fakeFetch = async (url, opts) => {
    const body = JSON.parse(opts.body);
    fetchCalls.push({ url, method: opts.method, headers: opts.headers, body });
    return {
      ok: true,
      status: 200,
      json: async () => ({
        folderId: body.folderId,
        folderName: 'Alpha',
        movedIds: body.projectIds,
        movedCount: body.projectIds.length,
        skippedCount: 0,
        folderCounts: [
          { id: 'fld_aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', projectCount: body.projectIds.length },
          { id: 'fld_bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', projectCount: 1 },
        ],
      }),
    };
  };

  // Folder view removes moved project cards from DOM without reload
  const h = setupWorkspaceHarness({
    view: 'folder',
    activeFolderId: 'fld_bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
    fetchImpl: fakeFetch,
  });
  try {
    const { docEl, content, bodyEl, windowEl, feedbackEl, emptyStateEl, items, sidebar, setHoverTarget, selectionApi } = h;

    // 0. Native dragstart on project link/card is prevented cleanly so browser HTML5 drag cannot kill pointer DnD
    const nativeDragEv = content.dispatchEvent({ type: 'dragstart', target: items.p1._link });
    assert.equal(nativeDragEv.defaultPrevented, true, 'Native dragstart on project links must be prevented');

    // 1. Select p1 and p2 via Ctrl+click; dragging p1 carries BOTH projects onto Alpha
    selectionApi.selectOnly(items.p1);
    content.dispatchEvent({ type: 'click', button: 0, ctrlKey: true, target: items.p2 });

    content.dispatchEvent({ type: 'pointerdown', button: 0, pointerId: 21, clientX: 260, clientY: 260, target: items.p1._link });
    setHoverTarget(sidebar.sideAlpha);
    windowEl.dispatchEvent({ type: 'pointermove', pointerId: 21, clientX: 90, clientY: 160 });

    assert.equal(content.dataset.isDraggingProjects, '1');
    assert.equal(sidebar.sideAlpha.classList.contains('is-drop-target'), true);
    assert.equal(items.p1.classList.contains('is-dragging'), true);
    assert.equal(items.p2.classList.contains('is-dragging'), true);
    const dragBadge = bodyEl.children.find((c) => c.classList.contains('ws-drag-badge'));
    assert.ok(dragBadge, 'Expected floating drag badge element');
    assert.equal(dragBadge.textContent, '2 projects');

    // Hovering trashed folder shows invalid highlight
    setHoverTarget(sidebar.sideTrashed);
    windowEl.dispatchEvent({ type: 'pointermove', pointerId: 21, clientX: 90, clientY: 260 });
    assert.equal(sidebar.sideTrashed.classList.contains('is-drop-invalid'), true);
    assert.equal(sidebar.sideAlpha.classList.contains('is-drop-target'), false);

    // Escape cancels drag cleanly with zero fetch call
    docEl.dispatchEvent({ type: 'keydown', key: 'Escape' });
    assert.equal(content.dataset.isDraggingProjects, undefined);
    assert.equal(fetchCalls.length, 0);
    assert.equal(bodyEl.children.some((c) => c.classList.contains('ws-drag-badge')), false);

    // Re-drag p1+p2 and drop onto Alpha
    content.dispatchEvent({ type: 'pointerdown', button: 0, pointerId: 22, clientX: 260, clientY: 260, target: items.p1._link });
    setHoverTarget(sidebar.sideAlpha);
    windowEl.dispatchEvent({ type: 'pointermove', pointerId: 22, clientX: 90, clientY: 160 });
    windowEl.dispatchEvent({ type: 'pointerup', pointerId: 22, clientX: 90, clientY: 160 });

    // One-shot global capture click immediately after drag-drop must be blocked
    const leakedWinClick = windowEl.dispatchEvent({ type: 'click', target: sidebar.sideAlpha });
    assert.equal(leakedWinClick.defaultPrevented, true);

    await new Promise((r) => setTimeout(r, 10));
    assert.equal(fetchCalls.length, 1);
    assert.equal(fetchCalls[0].url, '/api/projects/move');
    assert.equal(fetchCalls[0].method, 'POST');
    assert.equal(fetchCalls[0].headers['X-CSRF-Token'], 'csrf-stage1010-test');
    assert.deepEqual(fetchCalls[0].body.projectIds.sort(), [
      items.p1.dataset.projectId,
      items.p2.dataset.projectId,
    ].sort());
    assert.equal(fetchCalls[0].body.folderId, sidebar.sideAlpha.dataset.folderId);

    // Live DOM update: p1 & p2 removed from source folder view, counts synced, feedback shown
    assert.equal(items.p1.parentNode, null);
    assert.equal(items.p2.parentNode, null);
    assert.equal(items.p3.parentNode, h.projectGridEl);
    assert.equal(content.querySelectorAll('[data-context-type="project"]').length, 1);
    assert.equal(emptyStateEl.hidden, true);
    assert.equal(sidebar.sideAlpha._countEl.textContent, '2');
    assert.equal(feedbackEl.hidden, false);
    assert.match(feedbackEl.textContent, /Moved 2 projects to Alpha/);
    assert.equal(selectionApi.getCount(), 0);

    // 2. Dragging an unselected project (p3) onto same folder (Beta) is a no-op without calling API
    content.dispatchEvent({ type: 'pointerdown', button: 0, pointerId: 23, clientX: 260, clientY: 480, target: items.p3 });
    setHoverTarget(sidebar.sideBeta);
    windowEl.dispatchEvent({ type: 'pointermove', pointerId: 23, clientX: 90, clientY: 220 });
    assert.equal(sidebar.sideBeta.classList.contains('is-drop-target'), false);
    windowEl.dispatchEvent({ type: 'pointerup', pointerId: 23, clientX: 90, clientY: 220 });
    await new Promise((r) => setTimeout(r, 10));
    assert.equal(fetchCalls.length, 1, 'Same-folder drop must not fire network request');
    assert.match(feedbackEl.textContent, /already in this folder/i);

    // 3. Pointercancel & blur clean up active drag state safely
    content.dispatchEvent({ type: 'pointerdown', button: 0, pointerId: 24, clientX: 260, clientY: 480, target: items.p3 });
    setHoverTarget(sidebar.sideAlpha);
    windowEl.dispatchEvent({ type: 'pointermove', pointerId: 24, clientX: 90, clientY: 160 });
    windowEl.dispatchEvent({ type: 'blur' });
    assert.equal(content.dataset.isDraggingProjects, undefined);
    assert.equal(sidebar.sideAlpha.classList.contains('is-drop-target'), false);

    // 4. Dragging a FOLDER card must NOT start project drag
    content.dispatchEvent({ type: 'pointerdown', button: 0, pointerId: 25, clientX: 260, clientY: 140, target: items.f1 });
    windowEl.dispatchEvent({ type: 'pointermove', pointerId: 25, clientX: 90, clientY: 160 });
    assert.equal(content.dataset.isDraggingProjects, undefined);

    // 5. Dropping a project onto an explorer folder card (f1._link) moves the project cleanly
    content.dispatchEvent({ type: 'pointerdown', button: 0, pointerId: 26, clientX: 260, clientY: 480, target: items.p3._link });
    setHoverTarget(items.f1._link);
    windowEl.dispatchEvent({ type: 'pointermove', pointerId: 26, clientX: 300, clientY: 150 });
    assert.equal(items.f1.classList.contains('is-drop-target'), true);
    windowEl.dispatchEvent({ type: 'pointerup', pointerId: 26, clientX: 300, clientY: 150 });
    await new Promise((r) => setTimeout(r, 10));
    assert.equal(fetchCalls.length, 2);
    assert.equal(fetchCalls[1].body.folderId, items.f1.dataset.folderId);
    assert.deepEqual(fetchCalls[1].body.projectIds, [items.p3.dataset.projectId]);
    assert.equal(items.p3.parentNode, null);
    assert.equal(h.projectGridEl.hidden, true);
    assert.equal(emptyStateEl.hidden, true);
  } finally {
    h.teardown();
  }

  // List-view explorer folder row + All Files root drop target
  const listFetchCalls = [];
  const listHarness = setupWorkspaceHarness({
    view: 'all',
    layout: 'list',
    fetchImpl: async (url, opts) => {
      const body = JSON.parse(opts.body);
      listFetchCalls.push({ url, body });
      return {
        ok: true,
        status: 200,
        json: async () => ({
          folderId: body.folderId,
          folderName: body.folderId ? 'Alpha' : 'All Files',
          movedIds: body.projectIds,
          movedCount: body.projectIds.length,
          skippedCount: 0,
          folderCounts: [{ id: listHarness.items.f1.dataset.folderId, projectCount: body.folderId ? 1 : 0 }],
        }),
      };
    },
  });
  try {
    const { content, windowEl, root, items, setHoverTarget } = listHarness;
    const allFilesRootNav = createFakeElement('a');
    allFilesRootNav.classList.add('ws-nav-item');
    allFilesRootNav.dataset.dropRootTarget = '1';
    root.appendChild(allFilesRootNav);

    // Drag p1 onto explorer folder row (f1._link) in List View
    content.dispatchEvent({ type: 'pointerdown', button: 0, pointerId: 31, clientX: 250, clientY: 235, target: items.p1._link });
    setHoverTarget(items.f1._link);
    windowEl.dispatchEvent({ type: 'pointermove', pointerId: 31, clientX: 250, clientY: 140 });
    assert.equal(items.f1.classList.contains('is-drop-target'), true);
    windowEl.dispatchEvent({ type: 'pointerup', pointerId: 31, clientX: 250, clientY: 140 });
    await new Promise((r) => setTimeout(r, 10));
    assert.equal(listFetchCalls.length, 1);
    assert.equal(listFetchCalls[0].body.folderId, items.f1.dataset.folderId);
    assert.equal(items.p1.dataset.projectFolder, items.f1.dataset.folderId);

    // Now drag p1 (in Alpha) onto All Files root nav item -> moves to folderId: null
    content.dispatchEvent({ type: 'pointerdown', button: 0, pointerId: 32, clientX: 250, clientY: 235, target: items.p1._link });
    setHoverTarget(allFilesRootNav);
    windowEl.dispatchEvent({ type: 'pointermove', pointerId: 32, clientX: 80, clientY: 140 });
    assert.equal(allFilesRootNav.classList.contains('is-drop-target'), true);
    windowEl.dispatchEvent({ type: 'pointerup', pointerId: 32, clientX: 80, clientY: 140 });
    await new Promise((r) => setTimeout(r, 10));
    assert.equal(listFetchCalls.length, 2);
    assert.equal(listFetchCalls[1].body.folderId, null);
    assert.equal(items.p1.dataset.projectFolder, '');
  } finally {
    listHarness.teardown();
  }
});

test('Stage 10.10 refinement integration: /files/frame/:uuid, /files/folder/:uuid, legacy 302 redirects, Recent multi-select, and atomic POST /api/projects/move', async () => {
  await withIsolatedServer(async ({ baseUrl }) => {
    const admin = await bootstrapAdminClient(baseUrl);
    const bob = await provisionStandardUser(admin, baseUrl, {
      username: 'bob1010ref',
      email: 'bob1010ref@example.com',
      displayName: 'Bob Ref',
      password: 'PasswordRef1010!',
    });

    const { data: folderARes } = await admin.apiJson('/api/folders', { method: 'POST', json: { name: 'Systems' } });
    const { data: folderBRes } = await admin.apiJson('/api/folders', { method: 'POST', json: { name: 'Archive' } });
    const { data: bobFolderRes } = await bob.apiJson('/api/folders', { method: 'POST', json: { name: 'Bob Private' } });
    const folderA = folderARes.folder;
    const folderB = folderBRes.folder;
    const bobFolder = bobFolderRes.folder;
    const folderAUuid = folderA.id.replace(/^fld_/, '');
    const folderBUuid = folderB.id.replace(/^fld_/, '');

    assert.match(folderA.id, /^fld_[0-9a-f-]+$/);
    assert.equal(folderA.url, `/files/folder/${folderAUuid}`);

    const { res: c1Res, data: c1 } = await admin.apiJson('/api/projects', {
      method: 'POST',
      json: { title: 'Kit One', folderId: folderA.id, template: 'blank' },
    });
    const { res: c2Res, data: c2 } = await admin.apiJson('/api/projects', {
      method: 'POST',
      json: { title: 'Kit Two', template: 'blank' },
    });
    const { data: cTrashed } = await admin.apiJson('/api/projects', {
      method: 'POST',
      json: { title: 'Trashed Kit', template: 'blank' },
    });
    const { data: bobProj } = await bob.apiJson('/api/projects', {
      method: 'POST',
      json: { title: 'Bob Doc', template: 'blank' },
    });
    assert.equal(c1Res.status, 201);
    assert.equal(c2Res.status, 201);

    const p1Id = c1.project.id;
    const p1Uuid = p1Id.replace(/^doc_/, '');
    const p2Id = c2.project.id;
    const p2Uuid = p2Id.replace(/^doc_/, '');
    assert.match(p1Id, /^doc_[0-9a-f-]+$/);
    assert.equal(c1.project.slug, p1Id);
    assert.equal(c1.project.urlId, p1Uuid);
    assert.equal(c1.editorUrl, `/files/frame/${p1Uuid}`);

    // Trash one project and verify folder trashed checks later
    await admin.apiJson(`/api/projects/${cTrashed.project.id}/trash`, { method: 'POST' });

    const { sqlite } = getDatabase();
    const adminRow = sqlite.prepare('SELECT id FROM users WHERE username = ?').get('admin');
    const now = Date.now();
    sqlite.prepare('UPDATE documents SET last_opened_at = ? WHERE id = ?').run(now - 5000, p1Id);
    sqlite.prepare('UPDATE documents SET last_opened_at = ? WHERE id = ?').run(now - 1000, p2Id);

    // Record snapshot before batch move (to prove id, slug, pages, assets, revision, last_opened_at are preserved)
    const beforeP1 = sqlite.prepare('SELECT id, slug, revision, last_opened_at FROM documents WHERE id = ?').get(p1Id);
    const beforeP2 = sqlite.prepare('SELECT id, slug, revision, last_opened_at FROM documents WHERE id = ?').get(p2Id);
    const p1PagesBefore = sqlite.prepare('SELECT id FROM pages WHERE document_id = ?').all(p1Id);

    // 0. Check Recent order BEFORE opening p1 in editor (p2 was opened more recently)
    const { text: preOpenRecent } = await admin.getHtml('/files/recent');
    assert.deepEqual(
      [...preOpenRecent.matchAll(/data-project-id="(doc_[^"]+)"/g)].map((m) => m[1]),
      [p2Id, p1Id],
      'Recent must show most recently opened project first before editor open',
    );

    // 1. Canonical /files/frame/:uuid opens 200 OK with zero redirect loop (and promotes p1 to top of Recent)
    const canonProjRes = await admin.request(`/files/frame/${p1Uuid}?from=${encodeURIComponent('/files/recent')}`, { redirect: 'manual' });
    assert.equal(canonProjRes.status, 200);
    assert.equal(canonProjRes.headers.get('location'), null);
    const canonProjHtml = await canonProjRes.text();
    assert.ok(canonProjHtml.includes('"backToFilesUrl":"/files/recent"'));
    assert.equal(canonProjHtml.includes('class="topbar-back-link"'), false);
    assert.ok(canonProjHtml.includes(`"editorUrl":"/files/frame/${p1Uuid}"`));

    // Capture updated timestamps after legitimately opening p1 in editor
    const afterOpenP1 = sqlite.prepare('SELECT id, slug, revision, last_opened_at FROM documents WHERE id = ?').get(p1Id);
    assert.ok(afterOpenP1.last_opened_at >= beforeP1.last_opened_at);

    // 2. Legacy project URLs (/files/project/design_:uuid, /files/project/doc_:uuid) 302-redirect cleanly
    const legacyDesignRes = await admin.request(`/files/project/design_${p1Uuid}?from=${encodeURIComponent(folderA.url)}`, { redirect: 'manual' });
    assert.equal(legacyDesignRes.status, 302);
    assert.equal(
      legacyDesignRes.headers.get('location'),
      `/files/frame/${p1Uuid}?from=${encodeURIComponent(folderA.url)}#`,
    );

    // 2b. Backward-compatible /files/design/:uuid redirects 302 to canonical /files/frame/:uuid (preserving ?from=)
    const oldRouteRes = await admin.request(`/files/design/${p1Uuid}?from=${encodeURIComponent(folderA.url)}`, { redirect: 'manual' });
    assert.equal(oldRouteRes.status, 302);
    assert.equal(
      oldRouteRes.headers.get('location'),
      `/files/frame/${p1Uuid}?from=${encodeURIComponent(folderA.url)}#`,
    );

    const oldRouteUpperRes = await admin.request(`/files/design/${p1Uuid.toUpperCase()}?from=${encodeURIComponent('/files/recent')}`, { redirect: 'manual' });
    assert.equal(oldRouteUpperRes.status, 302);
    assert.equal(
      oldRouteUpperRes.headers.get('location'),
      `/files/frame/${p1Uuid}?from=${encodeURIComponent('/files/recent')}#`,
    );

    const oldRouteEvilFrom = await admin.request(`/files/design/${p1Uuid}?from=${encodeURIComponent('https://evil.example')}`, { redirect: 'manual' });
    assert.equal(oldRouteEvilFrom.status, 302);
    assert.equal(oldRouteEvilFrom.headers.get('location'), `/files/frame/${p1Uuid}#`);

    const legacyDocRes = await admin.request(`/files/project/${p1Id}?from=${encodeURIComponent('/files/recent')}`, { redirect: 'manual' });
    assert.equal(legacyDocRes.status, 302);
    assert.equal(
      legacyDocRes.headers.get('location'),
      `/files/frame/${p1Uuid}?from=${encodeURIComponent('/files/recent')}#`,
    );

    // Malicious ?from= is stripped
    const evilFromRes = await admin.request(`/files/project/${p1Id}?from=${encodeURIComponent('https://evil.example')}`, { redirect: 'manual' });
    assert.equal(evilFromRes.status, 302);
    assert.equal(evilFromRes.headers.get('location'), `/files/frame/${p1Uuid}#`);

    // 3. Canonical /files/folder/:uuid opens 200 OK; legacy /files/f/fld_:uuid & slug redirect 302
    const canonFolderRes = await admin.request(`/files/folder/${folderAUuid}?layout=list`, { redirect: 'manual' });
    assert.equal(canonFolderRes.status, 200);
    assert.equal(canonFolderRes.headers.get('location'), null);

    const legacyFldRes = await admin.request(`/files/f/${folderA.id}?layout=list`, { redirect: 'manual' });
    assert.equal(legacyFldRes.status, 302);
    assert.equal(legacyFldRes.headers.get('location'), `/files/folder/${folderAUuid}?layout=list#`);

    const legacySlugFolderRes = await admin.request(`/files/folder/${folderA.slug}?layout=list`, { redirect: 'manual' });
    assert.equal(legacySlugFolderRes.status, 302);
    assert.equal(legacySlugFolderRes.headers.get('location'), `/files/folder/${folderAUuid}?layout=list#`);

    // 4. All workspace views emit canonical /files/frame/:uuid and /files/folder/:uuid,
    //    enable multi-select on All Files, Folder, Recent AND Trash, keep Recent sort-free & ordered,
    //    and remove group count headings
    for (const viewUrl of ['/files', '/files?layout=list', folderA.url, '/files/recent', '/files/trash']) {
      const { res, text: html } = await admin.getHtml(viewUrl);
      assert.equal(res.status, 200);
      assert.ok(!html.includes('href="/files/project/'), `${viewUrl} must never emit /files/project/ href`);
      assert.ok(!html.includes('data-project-href="/files/project/'), `${viewUrl} must never emit /files/project/ data-project-href`);
      assert.ok(!html.includes('href="/files/f/'), `${viewUrl} must never emit /files/f/ href`);
      assert.ok(!html.includes('data-folder-href="/files/f/'), `${viewUrl} must never emit /files/f/ data-folder-href`);
      assert.ok(!html.includes('ws-section-header'), `${viewUrl} must not render group count section headers`);
      assert.ok(html.includes('data-ws-multiselect="1"'), `${viewUrl} must enable multi-select`);
      assert.ok(html.includes('data-ws-selection-count'));
      assert.ok(html.includes('data-ws-context-menu="multi"'));

      if (viewUrl === '/files/recent') {
        assert.ok(!html.includes('data-dropdown-id="workspace-sort"'), 'Recent must have zero sort UI');
        const order = [...html.matchAll(/data-project-id="(doc_[^"]+)"/g)].map((m) => m[1]);
        assert.deepEqual(order, [p1Id, p2Id], 'Recent must promote p1 to top after opening it in editor');
      }
    }

    // Sidebar folder rows expose drop target attributes & canonical URLs
    const { text: allHtml } = await admin.getHtml('/files');
    assert.ok(allHtml.includes(`data-folder-id="${folderB.id}"`));
    assert.ok(allHtml.includes('data-drop-folder-target="1"'));
    assert.ok(allHtml.includes(`href="/files/folder/${folderBUuid}"`));

    // 5. Batch move API: multi-project atomic move preserves revision, last_opened_at, id, slug, pages
    const { res: moveRes, data: moveData } = await admin.apiJson('/api/projects/move', {
      method: 'POST',
      json: { projectIds: [p1Id, p2Id], folderId: folderB.id },
    });
    assert.equal(moveRes.status, 200);
    assert.equal(moveData.folderId, folderB.id);
    assert.equal(moveData.folderUrl, `/files/folder/${folderBUuid}`);
    assert.equal(moveData.movedCount, 2);
    assert.equal(moveData.skippedCount, 0);
    const folderBCount = moveData.folderCounts.find((f) => f.id === folderB.id);
    assert.equal(folderBCount?.projectCount, 2);

    const afterP1 = sqlite.prepare('SELECT id, slug, folder_id, revision, last_opened_at FROM documents WHERE id = ?').get(p1Id);
    const afterP2 = sqlite.prepare('SELECT id, slug, folder_id, revision, last_opened_at FROM documents WHERE id = ?').get(p2Id);
    assert.equal(afterP1.folder_id, folderB.id);
    assert.equal(afterP2.folder_id, folderB.id);
    assert.equal(afterP1.id, beforeP1.id);
    assert.equal(afterP1.slug, beforeP1.slug);
    assert.equal(afterP1.revision, afterOpenP1.revision, 'Move must preserve revision');
    assert.equal(afterP1.last_opened_at, afterOpenP1.last_opened_at, 'Move must preserve last_opened_at');
    assert.equal(afterP2.revision, beforeP2.revision);
    assert.equal(afterP2.last_opened_at, beforeP2.last_opened_at);
    assert.deepEqual(sqlite.prepare('SELECT id FROM pages WHERE document_id = ?').all(p1Id), p1PagesBefore);

    // 6. Same-folder move is a no-op (skippedCount = 1, movedCount = 0)
    const { res: noopRes, data: noopData } = await admin.apiJson('/api/projects/move', {
      method: 'POST',
      json: { projectIds: [p1Id], folderId: folderB.id },
    });
    assert.equal(noopRes.status, 200);
    assert.equal(noopData.movedCount, 0);
    assert.equal(noopData.skippedCount, 1);

    // 7. Reject trashed project move (409) & rollback atomicity when combined with a valid project
    const { res: partialFailRes } = await admin.apiJson('/api/projects/move', {
      method: 'POST',
      json: { projectIds: [p1Id, cTrashed.project.id], folderId: folderA.id },
    });
    assert.equal(partialFailRes.status, 409);
    assert.equal(
      sqlite.prepare('SELECT folder_id FROM documents WHERE id = ?').get(p1Id).folder_id,
      folderB.id,
      'Atomic batch move must roll back p1 when batch contains a trashed project',
    );

    // 8. Reject cross-user destination folder (404) & cross-user project (404)
    assert.equal(
      (await admin.apiJson('/api/projects/move', {
        method: 'POST',
        json: { projectIds: [p1Id], folderId: bobFolder.id },
      })).res.status,
      404,
    );
    assert.equal(
      (await admin.apiJson('/api/projects/move', {
        method: 'POST',
        json: { projectIds: [bobProj.project.id], folderId: folderA.id },
      })).res.status,
      404,
    );

    // 9. Reject trashed destination folder (409)
    await admin.apiJson(`/api/folders/${folderA.id}/trash`, { method: 'POST' });
    assert.equal(
      (await admin.apiJson('/api/projects/move', {
        method: 'POST',
        json: { projectIds: [p1Id], folderId: folderA.id },
      })).res.status,
      409,
    );

    // 10. Direct DB trigger rollback check on moveProjectsBatch
    const tempResult = moveProjectsBatch({ userId: adminRow.id, projectIds: [p1Id], folderId: null });
    assert.equal(tempResult.movedCount, 1);
    assert.equal(sqlite.prepare('SELECT folder_id FROM documents WHERE id = ?').get(p1Id).folder_id, null);

    // 11. Invalid UUIDs return 404 safely on both /files/design and /files/folder
    for (const invalid of ['invalid', 'design_abc', 'doc_123', 'not-a-real-uuid']) {
      assert.equal((await admin.request(`/files/frame/${invalid}`, { redirect: 'manual' })).status, 404);
      assert.equal((await admin.request(`/files/folder/${invalid}`, { redirect: 'manual' })).status, 404);
    }

    // 12. Trashed folder returns 409 on canonical /files/folder/:uuid
    assert.equal((await admin.request(`/files/folder/${folderAUuid}`, { redirect: 'manual' })).status, 409);

    // 13. Cross-user isolation on canonical project & folder URLs
    assert.equal((await bob.request(`/files/frame/${p1Uuid}`)).status, 404);
    assert.equal((await bob.request(`/files/folder/${folderBUuid}`)).status, 404);

    // 14. Zero inline style/event handlers in updated EJS templates
    for (const rel of ['apps/web/views/pages/files.ejs', 'apps/web/views/partials/workspace-sidebar.ejs']) {
      const tpl = await readFile(path.join(process.cwd(), rel), 'utf8');
      assert.ok(!/\sstyle\s*=/i.test(tpl), `${rel} must not contain inline style=`);
      assert.ok(!/\son[a-z]+\s*=/i.test(tpl), `${rel} must not contain inline on*= handler`);
    }
  });
});

test('Stage 10.10 refinement 2 unit: Active multi-select context menu runs Duplicate, Move modal, and Trash batch live without reload', async () => {
  const requests = [];
  const fakeFetch = async (url, opts) => {
    const body = JSON.parse(opts.body);
    requests.push({ url, body });
    if (url === '/api/projects/duplicate') {
      return {
        ok: true,
        status: 201,
        json: async () => ({
          duplicatedCount: body.projectIds.length,
          projects: body.projectIds.map((pid, idx) => ({
            id: `doc_copy_${idx}`,
            urlId: `copy-${idx}`,
            slug: `doc_copy_${idx}`,
            title: `Copy ${idx + 1}`,
            folderId: '',
            editorUrl: `/files/frame/copy-${idx}`,
            activityLabel: 'Edited just now',
          })),
          folders: [],
          folderCounts: [],
        }),
      };
    }
    if (url === '/api/projects/move') {
      return {
        ok: true,
        status: 200,
        json: async () => ({
          folderId: body.folderId,
          folderName: 'Alpha',
          movedIds: body.projectIds,
          movedCount: body.projectIds.length,
          folderCounts: [{ id: body.folderId, projectCount: body.projectIds.length }],
        }),
      };
    }
    if (url === '/api/projects/trash') {
      return {
        ok: true,
        status: 200,
        json: async () => ({
          trashedProjectIds: body.projectIds,
          trashedFolderIds: body.folderIds,
          trashedCount: body.projectIds.length + body.folderIds.length,
          trashedCountTotal: 6,
          folderCounts: [],
        }),
      };
    }
    throw new Error(`Unexpected fetch ${url}`);
  };

  const h = setupWorkspaceHarness({ view: 'all', layout: 'grid', fetchImpl: fakeFetch });
  try {
    const {
      content,
      docEl,
      multiMenu,
      moveProjectModal,
      moveProjectForm,
      trashBadgeEl,
      emptyStateEl,
      feedbackEl,
      items,
      selectionApi,
    } = h;

    selectionApi.selectOnly(items.p1);
    content.dispatchEvent({ type: 'click', button: 0, ctrlKey: true, target: items.p2 });
    assert.equal(selectionApi.getCount(), 2);

    // Open multi-select context menu -> exact 3 actions for 2 projects
    docEl.dispatchEvent({ type: 'contextmenu', clientX: 300, clientY: 250, target: items.p1 });
    assert.equal(multiMenu.hidden, false);
    assert.equal(multiMenu._multiDupBtn.textContent, 'Duplicate 2 files');
    assert.equal(multiMenu._multiMoveBtn.hidden, false);
    assert.equal(multiMenu._multiMoveBtn.textContent, 'Move 2 files');
    assert.equal(multiMenu._multiTrashBtn.textContent, 'Trash 2 files');
    assert.equal(multiMenu._multiRestoreBtn.hidden, true);
    assert.equal(multiMenu._multiDeleteBtn.hidden, true);

    // 1. Duplicate 2 files -> appends live cards and clears selection
    multiMenu.dispatchEvent({ type: 'click', target: multiMenu._multiDupBtn });
    await new Promise((r) => setTimeout(r, 15));
    assert.equal(requests[0].url, '/api/projects/duplicate');
    assert.equal(content.querySelectorAll('[data-context-type="project"]').length, 5);
    assert.equal(selectionApi.getCount(), 0);
    assert.match(feedbackEl.textContent, /Duplicated 2 files/);

    // 2. Move 2 files -> opens Move modal in batch mode -> submits POST /api/projects/move
    selectionApi.selectOnly(items.p1);
    content.dispatchEvent({ type: 'click', button: 0, ctrlKey: true, target: items.p2 });
    docEl.dispatchEvent({ type: 'contextmenu', clientX: 300, clientY: 250, target: items.p1 });
    multiMenu.dispatchEvent({ type: 'click', target: multiMenu._multiMoveBtn });
    assert.equal(moveProjectModal.hidden, false);
    assert.equal(moveProjectModal._moveProjectTitle.textContent, 'Move 2 files');
    h.moveProjectSelect.value = items.f1.dataset.folderId;
    moveProjectForm.dispatchEvent({ type: 'submit' });
    await new Promise((r) => setTimeout(r, 15));
    assert.equal(requests[1].url, '/api/projects/move');
    assert.equal(moveProjectModal.hidden, true);
    assert.equal(items.p1.dataset.projectFolder, h.items.f1.dataset.folderId);
    assert.match(feedbackEl.textContent, /Moved 2 files to Alpha/);

    // 3. Trash all remaining items -> reveals empty state live & updates Trash badge
    const allItems = [
      ...content.querySelectorAll('[data-context-type="folder"]'),
      ...content.querySelectorAll('[data-context-type="project"]'),
    ];
    selectionApi.selectOnly(allItems[0]);
    for (const extra of allItems.slice(1)) {
      content.dispatchEvent({ type: 'click', button: 0, ctrlKey: true, target: extra });
    }
    docEl.dispatchEvent({ type: 'contextmenu', clientX: 300, clientY: 250, target: allItems[0] });
    // Stage 12.3 enables batch Move for mixed folder+project selections via POST /api/folders/move
    assert.equal(multiMenu._multiMoveBtn.hidden, false);
    assert.equal(multiMenu._multiMoveBtn.textContent, 'Move 7 items');
    multiMenu.dispatchEvent({ type: 'click', target: multiMenu._multiTrashBtn });
    await new Promise((r) => setTimeout(r, 15));
    assert.equal(requests[2].url, '/api/projects/trash');
    assert.equal(content.querySelectorAll('[data-context-type="project"]').length, 0);
    assert.equal(content.querySelectorAll('[data-context-type="folder"]').length, 0);
    assert.equal(emptyStateEl.hidden, false);
    assert.equal(trashBadgeEl.textContent, '6');
  } finally {
    h.teardown();
  }
});

test('Stage 10.10 refinement 2 unit: Trash multi-select supports marquee, Ctrl/Cmd, Escape, folder double-click, Restore & Delete Forever confirmation', async () => {
  const requests = [];
  const fakeFetch = async (url, opts) => {
    const body = JSON.parse(opts.body);
    requests.push({ url, body });
    if (url === '/api/trash/restore') {
      return {
        ok: true,
        status: 200,
        json: async () => ({
          restoredProjectIds: body.projectIds,
          restoredFolderIds: body.folderIds,
          restoredCount: body.projectIds.length + body.folderIds.length,
          trashedCountTotal: 3,
          folderCounts: [],
        }),
      };
    }
    if (url === '/api/trash/delete') {
      return {
        ok: true,
        status: 200,
        json: async () => ({
          deleted: true,
          deletedProjectIds: body.projectIds,
          deletedFolderIds: body.folderIds,
          deletedCount: body.projectIds.length + body.folderIds.length,
          trashedCountTotal: 0,
        }),
      };
    }
    throw new Error(`Unexpected fetch ${url}`);
  };

  const h = setupWorkspaceHarness({ view: 'trash', multiselect: '1', layout: 'grid', fetchImpl: fakeFetch });
  try {
    const {
      content,
      docEl,
      windowEl,
      countEl,
      multiMenu,
      dangerModal,
      dangerForm,
      dangerCopyEl,
      emptyStateEl,
      trashBadgeEl,
      items,
      selectionApi,
    } = h;

    // 1. Ctrl/Cmd + Click works on trashed folders and trashed projects
    content.dispatchEvent({ type: 'click', button: 0, ctrlKey: true, target: items.f1._link });
    content.dispatchEvent({ type: 'click', button: 0, metaKey: true, target: items.p1 });
    assert.equal(selectionApi.getCount(), 2);
    assert.equal(countEl.textContent, '2 selected');

    // Escape clears Trash selection
    docEl.dispatchEvent({ type: 'keydown', key: 'Escape' });
    assert.equal(selectionApi.getCount(), 0);
    assert.equal(countEl.hidden, true);

    // Double-click trashed project does nothing; double-click trashed folder opens /files/trash/folder/:uuid
    const prevHref = windowEl.location.href;
    content.dispatchEvent({ type: 'dblclick', button: 0, target: items.p1 });
    assert.equal(windowEl.location.href, prevHref);
    content.dispatchEvent({ type: 'dblclick', button: 0, target: items.f1 });
    assert.equal(windowEl.location.href, `/files/trash/folder/${items.f1.dataset.folderId.replace(/^fld_/, '')}`);

    // Marquee selection in Trash selects multiple trashed items
    content.dispatchEvent({ type: 'pointerdown', button: 0, pointerId: 30, clientX: 210, clientY: 110, target: content });
    windowEl.dispatchEvent({ type: 'pointermove', pointerId: 30, clientX: 700, clientY: 300 });
    windowEl.dispatchEvent({ type: 'pointerup', pointerId: 30, clientX: 700, clientY: 300 });
    assert.equal(selectionApi.getCount(), 4);
    await new Promise((r) => setTimeout(r, 10));

    // Right-click selected in Trash opens multiMenu with ONLY Restore & Delete Forever
    docEl.dispatchEvent({ type: 'contextmenu', clientX: 300, clientY: 250, target: items.p1 });
    assert.equal(multiMenu.hidden, false);
    assert.equal(multiMenu._multiDupBtn.hidden, true);
    assert.equal(multiMenu._multiMoveBtn.hidden, true);
    assert.equal(multiMenu._multiTrashBtn.hidden, true);
    assert.equal(multiMenu._multiRestoreBtn.hidden, false);
    assert.equal(multiMenu._multiDeleteBtn.hidden, false);
    assert.equal(multiMenu._multiRestoreBtn.textContent, 'Restore 4 files');
    assert.equal(multiMenu._multiDeleteBtn.textContent, 'Delete Forever 4 files');

    // Test Restore action on 2 items (f2 + p2)
    selectionApi.selectOnly(items.f2);
    content.dispatchEvent({ type: 'click', button: 0, ctrlKey: true, target: items.p2 });
    docEl.dispatchEvent({ type: 'contextmenu', clientX: 300, clientY: 250, target: items.p2 });
    multiMenu.dispatchEvent({ type: 'click', target: multiMenu._multiRestoreBtn });
    await new Promise((r) => setTimeout(r, 15));
    assert.equal(requests[0].url, '/api/trash/restore');
    assert.equal(items.f2.parentNode, null);
    assert.equal(items.p2.parentNode, null);
    assert.equal(trashBadgeEl.textContent, '3');

    // Test Delete Forever on remaining 3 items -> MUST open confirm-danger modal first
    selectionApi.selectOnly(items.f1);
    content.dispatchEvent({ type: 'click', button: 0, ctrlKey: true, target: items.p1 });
    content.dispatchEvent({ type: 'click', button: 0, ctrlKey: true, target: items.p3 });
    docEl.dispatchEvent({ type: 'contextmenu', clientX: 300, clientY: 250, target: items.p1 });
    multiMenu.dispatchEvent({ type: 'click', target: multiMenu._multiDeleteBtn });
    assert.equal(dangerModal.hidden, false, 'Delete Forever must require confirmation dialog');
    assert.match(dangerCopyEl.textContent, /permanently deleted/i);
    assert.equal(requests.length, 1, 'No delete call before user confirms dialog');

    dangerForm.dispatchEvent({ type: 'submit' });
    await new Promise((r) => setTimeout(r, 15));
    assert.equal(requests.length, 2);
    assert.equal(requests[1].url, '/api/trash/delete');
    assert.equal(dangerModal.hidden, true);
    assert.equal(content.querySelectorAll('[data-context-type="project"]').length, 0);
    assert.equal(content.querySelectorAll('[data-context-type="folder"]').length, 0);
    assert.equal(emptyStateEl.hidden, false);
    assert.equal(trashBadgeEl.parentNode, null);
  } finally {
    h.teardown();
  }
});

test('Stage 10.10 refinement 2 integration: Explorer UI ordering/icons/Type column and atomic batch Duplicate/Trash/Restore/Delete APIs + asset cleanup', async () => {
  await withIsolatedServer(async ({ baseUrl, storageDir }) => {
    const admin = await bootstrapAdminClient(baseUrl);
    const bob = await provisionStandardUser(admin, baseUrl, {
      username: 'bob1010ref2',
      email: 'bob1010ref2@example.com',
      displayName: 'Bob Ref2',
      password: 'PasswordRef2!',
    });

    const { data: f1Res } = await admin.apiJson('/api/folders', { method: 'POST', json: { name: 'Folder Bravo' } });
    const { data: f2Res } = await admin.apiJson('/api/folders', { method: 'POST', json: { name: 'Folder Alpha' } });
    const f1 = f1Res.folder;
    const f2 = f2Res.folder;

    const { data: p1Res } = await admin.apiJson('/api/projects', { method: 'POST', json: { title: 'Design One', template: 'blank' } });
    const { data: p2Res } = await admin.apiJson('/api/projects', { method: 'POST', json: { title: 'Design Two', template: 'blank' } });
    const { data: bobRes } = await bob.apiJson('/api/projects', { method: 'POST', json: { title: 'Bob Design', template: 'blank' } });
    const p1Id = p1Res.project.id;
    const p2Id = p2Res.project.id;
    const bobProjId = bobRes.project.id;

    // 1. Explorer UI verification: Folders before Designs, unified List Table with Type column, no group headings, SVG icons
    for (const url of ['/files', '/files?layout=list', '/files/recent', '/files/recent?layout=list']) {
      const { res, text: html } = await admin.getHtml(url);
      assert.equal(res.status, 200);
      assert.ok(!html.includes('ws-section-header'));
      assert.ok(!html.includes('Folders ('));
      assert.ok(!html.includes('>Projects ('));
      assert.ok(html.includes('Glossy_Gradient_Ribbon_Emblem_5668a563.png'), `${url} must render HF Frame logo emblem`);
      if (url.includes('layout=list')) {
        assert.ok(html.includes('<th>Type</th>'));
        assert.ok(!html.includes('<th>Active in</th>'));
        assert.ok(html.includes('<td>HF Frame</td>'));
      }
    }

    const { text: allGridHtml } = await admin.getHtml('/files');
    assert.ok(allGridHtml.indexOf('ws-folder-grid') < allGridHtml.indexOf('ws-project-grid'));
    assert.ok(allGridHtml.indexOf('Folder Alpha') < allGridHtml.indexOf('Folder Bravo'), 'Folders must respect alphabetical sort');

    const { text: allListHtml } = await admin.getHtml('/files?layout=list');
    assert.ok(allListHtml.indexOf('class="ws-folder-row') < allListHtml.indexOf('class="ws-project-row'));
    assert.ok(allListHtml.includes('<td>Folder</td>'));
    assert.ok(allListHtml.includes('<td>HF Frame</td>'));
    assert.ok(allListHtml.includes('ws-item-icon--folder'));

    // 2. Batch Duplicate preserves source last_opened_at & copies document cleanly without polluting Recent
    const { sqlite } = getDatabase();
    const adminRow = sqlite.prepare('SELECT id FROM users WHERE username = ?').get('admin');
    const fixedOpenedAt = Date.now() - 10_000;
    sqlite.prepare('UPDATE documents SET last_opened_at = ? WHERE id = ?').run(fixedOpenedAt, p1Id);

    const { res: dupRes, data: dupData } = await admin.apiJson('/api/projects/duplicate', {
      method: 'POST',
      json: { projectIds: [p1Id, p2Id], folderIds: [] },
    });
    assert.equal(dupRes.status, 201);
    assert.equal(dupData.duplicatedCount, 2);
    assert.equal(
      sqlite.prepare('SELECT last_opened_at FROM documents WHERE id = ?').get(p1Id).last_opened_at,
      fixedOpenedAt,
      'Batch duplicate must not mutate source last_opened_at',
    );
    const copiedId = dupData.projects[0].id;
    assert.equal(
      sqlite.prepare('SELECT last_opened_at FROM documents WHERE id = ?').get(copiedId).last_opened_at,
      null,
      'Duplicated projects start with last_opened_at = NULL',
    );

    // 3. Batch Trash preserves pages & assets and rejects active permanent delete (409)
    const now = Date.now();
    const uniqueRel = `test-ref2-unique-${now}.png`;
    const sharedRel = `test-ref2-shared-${now}.png`;
    const uniqueAbs = resolveSafeStoragePath('assets', uniqueRel);
    const sharedAbs = resolveSafeStoragePath('assets', sharedRel);
    fs.mkdirSync(path.dirname(uniqueAbs), { recursive: true });
    fs.writeFileSync(uniqueAbs, Buffer.from('unique-png'));
    fs.writeFileSync(sharedAbs, Buffer.from('shared-png'));

    const insertAsset = sqlite.prepare(`
      INSERT INTO assets (id, user_id, document_id, file_name, mime_type, byte_size, storage_path, created_at)
      VALUES (?, ?, ?, ?, 'image/png', 10, ?, ?)
    `);
    insertAsset.run(`ast_ref2_u_${now}`, adminRow.id, copiedId, 'unique.png', uniqueRel, now);
    insertAsset.run(`ast_ref2_s1_${now}`, adminRow.id, copiedId, 'shared.png', sharedRel, now);
    insertAsset.run(`ast_ref2_s2_${now}`, adminRow.id, p2Id, 'shared.png', sharedRel, now);

    // Reject active delete forever
    const { res: activeDelRes } = await admin.apiJson('/api/trash/delete', {
      method: 'POST',
      json: { projectIds: [copiedId], folderIds: [] },
    });
    assert.equal(activeDelRes.status, 409);

    // Trash folder + projects atomically
    const { res: trashBatchRes, data: trashBatchData } = await admin.apiJson('/api/projects/trash', {
      method: 'POST',
      json: { projectIds: [p1Id, copiedId], folderIds: [f1.id] },
    });
    assert.equal(trashBatchRes.status, 200);
    assert.equal(trashBatchData.trashedCount, 3);
    assert.ok(sqlite.prepare('SELECT COUNT(*) AS count FROM pages WHERE document_id = ?').get(copiedId).count >= 1);

    // Trash view renders multi-select, no section headings, and folder double-click targets /files/trash/folder/:uuid
    const { text: trashHtml } = await admin.getHtml('/files/trash');
    assert.ok(trashHtml.includes('data-ws-multiselect="1"'));
    assert.ok(!trashHtml.includes('Trashed Folders ('));
    assert.ok(!trashHtml.includes('Trashed Projects ('));
    assert.ok(trashHtml.includes(`data-folder-href="/files/trash/folder/${f1.id.replace(/^fld_/, '')}"`));

    // Restore folder + p1 atomically
    const { res: restoreRes, data: restoreData } = await admin.apiJson('/api/trash/restore', {
      method: 'POST',
      json: { projectIds: [p1Id], folderIds: [f1.id] },
    });
    assert.equal(restoreRes.status, 200);
    assert.equal(restoreData.restoredCount, 2);
    assert.equal(sqlite.prepare('SELECT is_trashed FROM documents WHERE id = ?').get(p1Id).is_trashed, 0);
    assert.equal(sqlite.prepare('SELECT is_trashed FROM folders WHERE id = ?').get(f1.id).is_trashed, 0);

    // Permanent delete copiedId from Trash -> deletes unique disk file, preserves shared disk file still used by p2Id
    const { res: permDelRes, data: permDelData } = await admin.apiJson('/api/trash/delete', {
      method: 'POST',
      json: { projectIds: [copiedId], folderIds: [] },
    });
    assert.equal(permDelRes.status, 200);
    assert.equal(permDelData.deletedCount, 1);
    assert.equal(sqlite.prepare('SELECT id FROM documents WHERE id = ?').get(copiedId), undefined);
    assert.equal(sqlite.prepare('SELECT COUNT(*) AS count FROM assets WHERE document_id = ?').get(copiedId).count, 0);
    assert.equal(fs.existsSync(uniqueAbs), false, 'Unused unique asset file must be unlinked post-commit');
    assert.equal(fs.existsSync(sharedAbs), true, 'Shared asset still referenced by active document must stay on disk');

    // 4. Ownership isolation & transactional rollback on invalid mixed batch
    for (const [ep, payload] of [
      ['/api/projects/duplicate', { projectIds: [p1Id, bobProjId], folderIds: [] }],
      ['/api/projects/trash', { projectIds: [p1Id, bobProjId], folderIds: [] }],
      ['/api/trash/restore', { projectIds: [bobProjId], folderIds: [] }],
      ['/api/trash/delete', { projectIds: [bobProjId], folderIds: [] }],
    ]) {
      const { res } = await admin.apiJson(ep, { method: 'POST', json: payload });
      assert.equal(res.status, 404, `${ep} must reject cross-user IDs with 404`);
    }
    assert.equal(sqlite.prepare('SELECT is_trashed FROM documents WHERE id = ?').get(p1Id).is_trashed, 0, 'Batch trash must roll back cleanly');

    // Direct service helper export sanity
    assert.equal(typeof duplicateProjectsBatch, 'function');
    assert.equal(typeof trashProjectsBatch, 'function');
    assert.equal(typeof restoreTrashBatch, 'function');
    assert.equal(typeof permanentlyDeleteTrashBatch, 'function');
    assert.equal(typeof moveFoldersBatch, 'function');
  });
});

test('Stage 10.10 folder DnD unit: drags folders and subfolders into other folders or root without navigating away, updates sidebar tree & blocks cycle drops', async () => {
  const fetchCalls = [];
  const fakeFetch = async (url, opts) => {
    const body = JSON.parse(opts.body);
    fetchCalls.push({ url, method: opts.method, headers: opts.headers, body });
    return {
      ok: true,
      status: 200,
      json: async () => ({
        parentId: body.parentId ?? null,
        folderId: body.parentId ?? null,
        folderName: body.parentId ? 'Beta' : 'All Files',
        movedFolderIds: body.folderIds || [],
        movedProjectIds: body.projectIds || [],
        movedIds: body.projectIds || [],
        movedCount: (body.folderIds?.length || 0) + (body.projectIds?.length || 0),
        skippedCount: 0,
        folders: [
          {
            id: 'fld_aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
            name: 'Alpha',
            parentId: body.parentId ?? null,
            projectCount: 0,
            subfolderCount: 1,
          },
        ],
        folderCounts: [
          { id: 'fld_aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', parentId: body.parentId ?? null, projectCount: 0, subfolderCount: 1 },
          { id: 'fld_bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', parentId: null, projectCount: 1, subfolderCount: body.parentId ? 1 : 0 },
          { id: 'fld_dddddddd-dddd-4ddd-8ddd-dddddddddddd', parentId: 'fld_aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', projectCount: 0, subfolderCount: 0 },
        ],
      }),
    };
  };

  const h = setupWorkspaceHarness({ view: 'all', layout: 'grid', fetchImpl: fakeFetch });
  try {
    const {
      root,
      content,
      docEl,
      windowEl,
      feedbackEl,
      items,
      sidebar,
      setHoverTarget,
      selectionApi,
    } = h;

    // Attach real-like sidebar tree structure with a nested child folder (subDelta inside Alpha)
    const folderTreeEl = createFakeElement('ul');
    folderTreeEl.dataset.folderTree = '';
    root._folderTreeEl = folderTreeEl;
    root.appendChild(folderTreeEl);

    const makeTreeNode = (rowEl, id, depth, children = []) => {
      const li = createFakeElement('li');
      li.classList.add('ws-tree-item');
      li.dataset.treeItem = '';
      li.dataset.folderId = id;
      li.dataset.depth = String(depth);
      li.dataset.hasChildren = children.length > 0 ? '1' : '0';
      if (children.length > 0) li.setAttribute('aria-expanded', 'true');
      rowEl.dataset.depth = String(depth);
      if (children.length > 0) {
        const toggle = createFakeElement('button');
        toggle.classList.add('ws-tree-toggle');
        toggle.dataset.treeToggle = '';
        rowEl.insertBefore(toggle, rowEl._countEl);
      } else {
        const spacer = createFakeElement('span');
        spacer.classList.add('ws-tree-spacer');
        rowEl.insertBefore(spacer, rowEl._countEl);
      }
      li.appendChild(rowEl);
      if (children.length > 0) {
        const ul = createFakeElement('ul');
        ul.classList.add('ws-tree-children');
        ul.dataset.treeChildren = '';
        for (const childLi of children) ul.appendChild(childLi);
        li.appendChild(ul);
      }
      return li;
    };

    const subId = 'fld_dddddddd-dddd-4ddd-8ddd-dddddddddddd';
    const sideSub = createFakeElement('div');
    sideSub.classList.add('ws-tree-row');
    sideSub.dataset.folderId = subId;
    sideSub.dataset.folderName = 'Sub Delta';
    sideSub.dataset.folderParentId = items.f1.dataset.folderId;
    sideSub.dataset.folderTrashed = '0';
    const subCountEl = createFakeElement('span');
    subCountEl.classList.add('ws-nav-count');
    subCountEl.textContent = '0';
    sideSub._countEl = subCountEl;
    sideSub.appendChild(subCountEl);

    const subLi = makeTreeNode(sideSub, subId, 1, []);
    const alphaLi = makeTreeNode(sidebar.sideAlpha, items.f1.dataset.folderId, 0, [subLi]);
    const betaLi = makeTreeNode(sidebar.sideBeta, items.f2.dataset.folderId, 0, []);
    folderTreeEl.appendChild(alphaLi);
    folderTreeEl.appendChild(betaLi);

    const f2CountEl = createFakeElement('span');
    f2CountEl.classList.add('ws-folder-count');
    f2CountEl.textContent = '1 project';
    items.f2._folderCountEl = f2CountEl;
    items.f2.appendChild(f2CountEl);

    const allFilesRootNav = createFakeElement('a');
    allFilesRootNav.classList.add('ws-nav-item');
    allFilesRootNav.dataset.dropRootTarget = '1';
    root.appendChild(allFilesRootNav);

    const initialHref = windowEl.location.href;

    // 1. Cycle protection: dragging Alpha onto its own descendant subfolder Sub Delta shows .is-drop-invalid & makes NO API call
    content.dispatchEvent({ type: 'pointerdown', button: 0, pointerId: 51, clientX: 250, clientY: 140, target: items.f1._link });
    setHoverTarget(sideSub);
    windowEl.dispatchEvent({ type: 'pointermove', pointerId: 51, clientX: 80, clientY: 200 });
    assert.equal(content.dataset.isDraggingProjects, undefined, 'Folder drag must NOT set isDraggingProjects');
    assert.equal(content.dataset.isDraggingFolders, '1');
    assert.equal(sideSub.classList.contains('is-drop-invalid'), true);
    windowEl.dispatchEvent({ type: 'pointerup', pointerId: 51, clientX: 80, clientY: 200 });
    await new Promise((r) => setTimeout(r, 10));
    assert.equal(fetchCalls.length, 0);
    assert.match(feedbackEl.textContent, /own subfolders/i);
    assert.equal(windowEl.location.href, initialHref);

    // 2. Self-drop across views: dragging Alpha explorer card onto sidebar Alpha row is rejected cleanly
    content.dispatchEvent({ type: 'pointerdown', button: 0, pointerId: 52, clientX: 250, clientY: 140, target: items.f1._link });
    setHoverTarget(sidebar.sideAlpha);
    windowEl.dispatchEvent({ type: 'pointermove', pointerId: 52, clientX: 80, clientY: 160 });
    assert.equal(sidebar.sideAlpha.classList.contains('is-drop-invalid'), true);
    windowEl.dispatchEvent({ type: 'pointerup', pointerId: 52, clientX: 80, clientY: 160 });
    await new Promise((r) => setTimeout(r, 10));
    assert.equal(fetchCalls.length, 0);

    // 3. Valid folder drag: drag Alpha card onto Beta card -> moves via /api/folders/move, stays on /files, blocks stray click
    content.dispatchEvent({ type: 'pointerdown', button: 0, pointerId: 53, clientX: 250, clientY: 140, target: items.f1._link });
    setHoverTarget(items.f2._link);
    windowEl.dispatchEvent({ type: 'pointermove', pointerId: 53, clientX: 500, clientY: 150 });
    assert.equal(items.f2.classList.contains('is-drop-target'), true);
    windowEl.dispatchEvent({ type: 'pointerup', pointerId: 53, clientX: 500, clientY: 150 });

    // Stray click on target anchor or document after drop MUST be prevented & NOT navigate
    const strayDocClick = docEl.dispatchEvent({ type: 'click', target: items.f2._link });
    assert.equal(strayDocClick.defaultPrevented, true, 'Post-drop click on target folder link must be blocked');
    assert.equal(windowEl.location.href, initialHref, 'Workspace must stay on current URL after drop');

    await new Promise((r) => setTimeout(r, 10));
    assert.equal(fetchCalls.length, 1);
    assert.equal(fetchCalls[0].url, '/api/folders/move');
    assert.deepEqual(fetchCalls[0].body, {
      folderIds: [items.f1.dataset.folderId],
      projectIds: [],
      parentId: items.f2.dataset.folderId,
    });
    assert.equal(items.f1.parentNode, null, 'Moved root folder card must be removed from All Files explorer');
    assert.equal(alphaLi.parentNode.parentNode, betaLi, 'Sidebar tree must move Alpha under Beta');
    assert.equal(betaLi.dataset.hasChildren, '1');
    assert.equal(alphaLi.dataset.depth, '1');
    assert.equal(subLi.dataset.depth, '2');
    assert.match(f2CountEl.textContent, /1 subfolder/);
    assert.match(feedbackEl.textContent, /Moved 1 folder to Beta/);

    // 4. Dragging nested subfolder (alphaLi in sidebar or Alpha) back onto All Files root target sets parentId: null & re-inserts into All Files
    root.dispatchEvent({ type: 'pointerdown', button: 0, pointerId: 54, clientX: 80, clientY: 180, target: sidebar.sideAlpha });
    setHoverTarget(allFilesRootNav);
    windowEl.dispatchEvent({ type: 'pointermove', pointerId: 54, clientX: 80, clientY: 100 });
    assert.equal(allFilesRootNav.classList.contains('is-drop-target'), true);
    windowEl.dispatchEvent({ type: 'pointerup', pointerId: 54, clientX: 80, clientY: 100 });
    await new Promise((r) => setTimeout(r, 10));

    assert.equal(fetchCalls.length, 2);
    assert.equal(fetchCalls[1].url, '/api/folders/move');
    assert.deepEqual(fetchCalls[1].body, {
      folderIds: [items.f1.dataset.folderId],
      projectIds: [],
      parentId: null,
    });
    assert.equal(alphaLi.parentNode, folderTreeEl, 'Moved folder must return to root level of sidebar tree');
    assert.equal(alphaLi.dataset.depth, '0');
    assert.equal(betaLi.dataset.hasChildren, '0');
    assert.equal(windowEl.location.href, initialHref);

    // 5. Mixed multi-select drag (folder + project together) calls /api/folders/move atomically
    const liveAlphaCard = content.querySelectorAll('[data-context-type="folder"]')
      .find((el) => el.dataset.folderId === items.f1.dataset.folderId);
    assert.ok(liveAlphaCard, 'Moved folder must be re-inserted into All Files explorer when moved back to root');
    selectionApi.selectOnly(liveAlphaCard);
    content.dispatchEvent({ type: 'click', button: 0, ctrlKey: true, target: items.p1 });
    content.dispatchEvent({ type: 'pointerdown', button: 0, pointerId: 55, clientX: 250, clientY: 140, target: liveAlphaCard });
    setHoverTarget(items.f2);
    windowEl.dispatchEvent({ type: 'pointermove', pointerId: 55, clientX: 500, clientY: 150 });
    windowEl.dispatchEvent({ type: 'pointerup', pointerId: 55, clientX: 500, clientY: 150 });
    await new Promise((r) => setTimeout(r, 10));
    assert.equal(fetchCalls.length, 3);
    assert.equal(fetchCalls[2].url, '/api/folders/move');
    assert.deepEqual(fetchCalls[2].body, {
      folderIds: [items.f1.dataset.folderId],
      projectIds: [items.p1.dataset.projectId],
      parentId: items.f2.dataset.folderId,
    });
  } finally {
    h.teardown();
  }
});

test('Stage 10.10 folder DnD integration: POST /api/folders/move moves folders/subfolders + projects atomically and rejects cycles/trash/cross-user', async () => {
  await withIsolatedServer(async ({ baseUrl }) => {
    const admin = await bootstrapAdminClient(baseUrl);
    const bob = await provisionStandardUser(admin, baseUrl, {
      username: 'bob1010flddnd',
      email: 'bob1010flddnd@example.com',
      displayName: 'Bob FolderDnD',
      password: 'PasswordFolderDnD!',
    });

    const { data: fParentRes } = await admin.apiJson('/api/folders', { method: 'POST', json: { name: 'Parent Folder' } });
    const { data: fSub1Res } = await admin.apiJson('/api/folders', {
      method: 'POST',
      json: { name: 'Sub One', parentId: fParentRes.folder.id },
    });
    const { data: fSub2Res } = await admin.apiJson('/api/folders', {
      method: 'POST',
      json: { name: 'Sub Two', parentId: fParentRes.folder.id },
    });
    const { data: fDeepRes } = await admin.apiJson('/api/folders', {
      method: 'POST',
      json: { name: 'Deep Child', parentId: fSub1Res.folder.id },
    });
    const { data: fTrashedRes } = await admin.apiJson('/api/folders', { method: 'POST', json: { name: 'Trashed Dest' } });
    const { data: bobFolderRes } = await bob.apiJson('/api/folders', { method: 'POST', json: { name: 'Bob Folder' } });
    const { data: projRes } = await admin.apiJson('/api/projects', { method: 'POST', json: { title: 'Moved Together', template: 'blank' } });

    const fParent = fParentRes.folder;
    const fSub1 = fSub1Res.folder;
    const fSub2 = fSub2Res.folder;
    const fDeep = fDeepRes.folder;
    const fTrashed = fTrashedRes.folder;
    const bobFolder = bobFolderRes.folder;
    const projId = projRes.project.id;

    await admin.apiJson(`/api/folders/${fTrashed.id}/trash`, { method: 'POST' });

    const { sqlite } = getDatabase();
    const fixedOpenedAt = Date.now() - 25_000;
    sqlite.prepare('UPDATE documents SET last_opened_at = ? WHERE id = ?').run(fixedOpenedAt, projId);
    const revBefore = sqlite.prepare('SELECT revision FROM documents WHERE id = ?').get(projId).revision;

    // 1. Move subfolder Sub One + project atomically into sibling subfolder Sub Two
    const { res: moveSubRes, data: moveSubData } = await admin.apiJson('/api/folders/move', {
      method: 'POST',
      json: { folderIds: [fSub1.id], projectIds: [projId], parentId: fSub2.id },
    });
    assert.equal(moveSubRes.status, 200);
    assert.equal(moveSubData.parentId, fSub2.id);
    assert.deepEqual(moveSubData.movedFolderIds, [fSub1.id]);
    assert.deepEqual(moveSubData.movedProjectIds, [projId]);
    assert.equal(moveSubData.movedCount, 2);

    assert.equal(sqlite.prepare('SELECT parent_id FROM folders WHERE id = ?').get(fSub1.id).parent_id, fSub2.id);
    const projRow = sqlite.prepare('SELECT folder_id, revision, last_opened_at FROM documents WHERE id = ?').get(projId);
    assert.equal(projRow.folder_id, fSub2.id);
    assert.equal(projRow.revision, revBefore);
    assert.equal(projRow.last_opened_at, fixedOpenedAt);
    assert.equal(moveSubData.folderCounts.find((c) => c.id === fSub2.id)?.subfolderCount, 1);
    assert.equal(moveSubData.folderCounts.find((c) => c.id === fSub2.id)?.projectCount, 1);

    // 2. Reject self-move and descendant cycle (400 CIRCULAR_FOLDER_HIERARCHY)
    const { res: selfRes, data: selfData } = await admin.apiJson('/api/folders/move', {
      method: 'POST',
      json: { folderIds: [fParent.id], parentId: fParent.id },
    });
    assert.equal(selfRes.status, 400);
    assert.equal(selfData.code, 'CIRCULAR_FOLDER_HIERARCHY');

    const { res: cycleRes, data: cycleData } = await admin.apiJson('/api/folders/move', {
      method: 'POST',
      json: { folderIds: [fParent.id], parentId: fDeep.id },
    });
    assert.equal(cycleRes.status, 400);
    assert.equal(cycleData.code, 'CIRCULAR_FOLDER_HIERARCHY');
    assert.equal(sqlite.prepare('SELECT parent_id FROM folders WHERE id = ?').get(fParent.id).parent_id, null);

    // 3. Reject moving into trashed folder (409) & reject moving trashed folder (409)
    assert.equal(
      (await admin.apiJson('/api/folders/move', {
        method: 'POST',
        json: { folderIds: [fSub1.id], parentId: fTrashed.id },
      })).res.status,
      409,
    );
    assert.equal(
      (await admin.apiJson('/api/folders/move', {
        method: 'POST',
        json: { folderIds: [fTrashed.id], parentId: fSub2.id },
      })).res.status,
      409,
    );

    // 4. Cross-user isolation & full atomic rollback if any ID belongs to another user
    const { res: crossRes } = await admin.apiJson('/api/folders/move', {
      method: 'POST',
      json: { folderIds: [fSub1.id, bobFolder.id], parentId: null },
    });
    assert.equal(crossRes.status, 404);
    assert.equal(
      sqlite.prepare('SELECT parent_id FROM folders WHERE id = ?').get(fSub1.id).parent_id,
      fSub2.id,
      'Valid folder in batch must roll back when batch contains another user folder',
    );

    // 5. Move subfolder back to All Files root (parentId: null)
    const { res: rootRes, data: rootData } = await admin.apiJson('/api/folders/move', {
      method: 'POST',
      json: { folderIds: [fSub1.id], parentId: null },
    });
    assert.equal(rootRes.status, 200);
    assert.equal(rootData.parentId, null);
    assert.equal(sqlite.prepare('SELECT parent_id FROM folders WHERE id = ?').get(fSub1.id).parent_id, null);
  });
});

test('Stage 10.10 layout persistence unit: clicking List/Grid persists preference, syncs query params, and refreshes stale bfcache pages', async () => {
  const prevDocument = globalThis.document;
  const prevWindow = globalThis.window;

  const store = new Map();
  const sessionStore = new Map();
  const requests = [];
  let reloaded = false;

  const winListeners = new Map();
  const fakeWindow = {
    location: { href: '/files', search: '', reload() { reloaded = true; } },
    localStorage: {
      getItem: (k) => (store.has(k) ? store.get(k) : null),
      setItem: (k, v) => store.set(k, String(v)),
    },
    sessionStorage: {
      getItem: (k) => (sessionStore.has(k) ? sessionStore.get(k) : null),
      setItem: (k, v) => sessionStore.set(k, String(v)),
    },
    addEventListener(type, fn) {
      if (!winListeners.has(type)) winListeners.set(type, []);
      winListeners.get(type).push(fn);
    },
    removeEventListener(type, fn) {
      winListeners.set(type, (winListeners.get(type) || []).filter((h) => h !== fn));
    },
    dispatchEvent(evt) {
      for (const fn of [...(winListeners.get(evt.type) || [])]) fn(evt);
    },
  };

  const csrfMeta = createFakeElement('meta');
  csrfMeta.content = 'csrf-layout-token';
  const contentEl = createFakeElement('div');
  contentEl.dataset.wsDisplayMode = 'grid';
  contentEl.dataset.wsSavedLayout = '';

  const gridBtn = createFakeElement('a', { href: '/files?layout=grid' });
  gridBtn.dataset.wsLayoutOption = 'grid';
  const listBtn = createFakeElement('a', { href: '/files?layout=list' });
  listBtn.dataset.wsLayoutOption = 'list';

  const fakeScope = {
    querySelector(sel) {
      if (sel === 'meta[name="csrf-token"]') return csrfMeta;
      if (sel === '.ws-content') return contentEl;
      return null;
    },
    querySelectorAll(sel) {
      if (sel === '[data-ws-layout-option]') return [gridBtn, listBtn];
      return [];
    },
  };

  globalThis.document = fakeScope;
  globalThis.window = fakeWindow;

  const fakeFetch = async (url, opts) => {
    requests.push({ url, opts, body: JSON.parse(opts.body) });
    return { ok: true, status: 200, json: async () => ({ layout: JSON.parse(opts.body).layout }) };
  };

  const ctrl = initWorkspaceLayoutPersistence({
    scope: fakeScope,
    fetchImpl: fakeFetch,
    windowObj: fakeWindow,
  });

  try {
    // 1. Clicking List button prevents immediate link jump, saves localStorage + POSTs preference, then navigates
    const clickEvt = listBtn.dispatchEvent({
      type: 'click',
      button: 0,
      metaKey: false,
      ctrlKey: false,
      shiftKey: false,
      altKey: false,
    });
    assert.equal(clickEvt.defaultPrevented, true);
    await new Promise((r) => setTimeout(r, 10));
    assert.equal(store.get('hf-fig:workspace-layout'), 'list');
    assert.equal(requests.length, 1);
    assert.equal(requests[0].url, '/api/workspace/layout');
    assert.equal(requests[0].opts.headers['X-CSRF-Token'], 'csrf-layout-token');
    assert.deepEqual(requests[0].body, { layout: 'list' });
    assert.equal(fakeWindow.location.href, '/files?layout=list');

    // 2. Modified Ctrl+click leaves browser tab behavior alone without intercepting
    const ctrlEvt = gridBtn.dispatchEvent({
      type: 'click',
      button: 0,
      ctrlKey: true,
      metaKey: false,
      shiftKey: false,
      altKey: false,
    });
    assert.equal(ctrlEvt.defaultPrevented, false);

    // 3. bfcache pageshow when stored layout ('list') differs from rendered layout ('grid') reloads
    fakeWindow.dispatchEvent({ type: 'pageshow', persisted: true });
    assert.equal(reloaded, true);

    // 4. Direct URL ?layout=list with stale saved layout syncs keepalive POST
    ctrl.destroy();
    fakeWindow.location.search = '?layout=list';
    contentEl.dataset.wsDisplayMode = 'list';
    contentEl.dataset.wsSavedLayout = 'grid';
    const ctrl2 = initWorkspaceLayoutPersistence({
      scope: fakeScope,
      fetchImpl: fakeFetch,
      windowObj: fakeWindow,
    });
    await new Promise((r) => setTimeout(r, 10));
    assert.equal(requests.length, 2);
    assert.deepEqual(requests[1].body, { layout: 'list' });
    assert.equal(requests[1].opts.keepalive, true);
    ctrl2.destroy();
  } finally {
    ctrl.destroy();
    globalThis.document = prevDocument;
    globalThis.window = prevWindow;
  }
});

test('Stage 10.10 layout persistence integration: POST /api/workspace/layout persists list/grid across All Files, Recent, Folder, Subfolder, and Trash', async () => {
  await withIsolatedServer(async ({ baseUrl }) => {
    const admin = await bootstrapAdminClient(baseUrl);

    const { data: parentRes } = await admin.apiJson('/api/folders', { method: 'POST', json: { name: 'Parent Layout' } });
    const parent = parentRes.folder;
    const { data: childRes } = await admin.apiJson('/api/folders', {
      method: 'POST',
      json: { name: 'Sub Layout', parentId: parent.id },
    });
    const child = childRes.folder;
    const { data: trashFolderRes } = await admin.apiJson('/api/folders', { method: 'POST', json: { name: 'Trashed Layout Folder' } });
    const trashedFolder = trashFolderRes.folder;
    await admin.apiJson(`/api/folders/${trashedFolder.id}/trash`, { method: 'POST' });

    const { data: projRes } = await admin.apiJson('/api/projects', {
      method: 'POST',
      json: { title: 'Layout Design', template: 'blank', folderId: child.id },
    });
    const project = projRes.project;
    await admin.getHtml(`/files/frame/${project.id.replace(/^doc_/, '')}`);

    // 1. Default workspace layout is Grid
    const { text: initialAllHtml } = await admin.getHtml('/files');
    assert.ok(initialAllHtml.includes('data-ws-display-mode="grid"'));
    assert.ok(initialAllHtml.includes('data-ws-project-grid'));
    assert.ok(!initialAllHtml.includes('data-ws-project-list'));

    // 2. Reject invalid layout payload
    const { res: badRes } = await admin.apiJson('/api/workspace/layout', {
      method: 'POST',
      json: { layout: 'compact' },
    });
    assert.equal(badRes.status, 400);

    // 3. Switch to List via POST /api/workspace/layout -> persists across all workspace routes without ?layout=list in URL
    const { res: listPrefRes, data: listPrefData } = await admin.apiJson('/api/workspace/layout', {
      method: 'POST',
      json: { layout: 'list' },
    });
    assert.equal(listPrefRes.status, 200);
    assert.equal(listPrefData.layout, 'list');

    for (const url of [
      '/files',
      '/files/recent',
      parent.url,
      child.url,
      '/files/trash',
      `/files/trash/folder/${trashedFolder.id.replace(/^fld_/, '')}`,
    ]) {
      const { res, text: html } = await admin.getHtml(url);
      assert.equal(res.status, 200, `${url} should return 200`);
      assert.ok(html.includes('data-ws-display-mode="list"'), `${url} must stay in list mode after switching to list`);
      assert.ok(html.includes('data-ws-saved-layout="list"'), `${url} must expose saved layout list`);
      assert.ok(html.includes('data-ws-project-list'), `${url} must render list view`);
      assert.ok(!html.includes('data-ws-project-grid'), `${url} must not revert to grid view`);
    }

    // Canonical folder URLs remain clean and Sort links preserve layout=list
    const { text: folderListHtml } = await admin.getHtml(parent.url);
    assert.ok(folderListHtml.includes(`href="${child.url}"`), 'Folder link must remain canonical without query pollution');
    assert.ok(folderListHtml.includes(`href="${parent.url}?layout=list&amp;sort=updated-desc"`), 'Sort links must preserve active list layout');

    // Explicit ?layout=grid preview does not break cookie preference on subsequent navigation
    const { text: overrideGridHtml } = await admin.getHtml('/files?layout=grid');
    assert.ok(overrideGridHtml.includes('data-ws-project-grid'));
    const { text: stillListHtml } = await admin.getHtml('/files/recent');
    assert.ok(stillListHtml.includes('data-ws-project-list'));

    // 4. Switch back to Grid via POST /api/workspace/layout -> persists across all workspace routes
    const { res: gridPrefRes, data: gridPrefData } = await admin.apiJson('/api/workspace/layout', {
      method: 'POST',
      json: { layout: 'grid' },
    });
    assert.equal(gridPrefRes.status, 200);
    assert.equal(gridPrefData.layout, 'grid');

    for (const url of ['/files', '/files/recent', parent.url, child.url, '/files/trash']) {
      const { res, text: html } = await admin.getHtml(url);
      assert.equal(res.status, 200);
      assert.ok(html.includes('data-ws-display-mode="grid"'), `${url} must stay in grid mode after switching back to grid`);
      assert.ok(html.includes('data-ws-project-grid'), `${url} must render grid view`);
      assert.ok(!html.includes('data-ws-project-list'), `${url} must not render list view`);
    }
  });
});

