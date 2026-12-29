import {
  closeActiveDropdownOverlay,
  computeFloatingPosition,
  syncCustomSelect,
} from '../components/dropdown.js';
import {
  buildSidebarStorageKey,
  initFolderTree,
} from '../components/folderTree.js';

function makeIdempotencyKey() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `req_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

function dispatchCloseOthers(source) {
  if (typeof document === 'undefined' || typeof CustomEvent !== 'function') return;
  document.dispatchEvent(new CustomEvent('hf-fig:overlay-close-all', {
    detail: { source },
  }));
}

function collectDescendantFolderIds(selectEl, targetFolderId) {
  const blocked = new Set();
  if (!selectEl || !targetFolderId) return blocked;
  blocked.add(targetFolderId);

  const childrenMap = new Map();
  for (const opt of Array.from(selectEl.options || [])) {
    const id = opt.value;
    if (!id) continue;
    const parentId = opt.dataset?.folderParentId || '';
    if (!childrenMap.has(parentId)) {
      childrenMap.set(parentId, []);
    }
    childrenMap.get(parentId).push(id);
  }

  const stack = [targetFolderId];
  while (stack.length > 0) {
    const current = stack.pop();
    const children = childrenMap.get(current) || [];
    for (const childId of children) {
      if (!blocked.has(childId)) {
        blocked.add(childId);
        stack.push(childId);
      }
    }
  }
  return blocked;
}

function setButtonBusy(btn, busy, busyLabel = '') {
  if (!btn) return;
  const labelTarget = btn.querySelector?.('[data-submit-label]') || btn;
  if (busy) {
    if (btn.dataset && btn.dataset.origLabel === undefined) {
      btn.dataset.origLabel = labelTarget.textContent || '';
    }
    btn.disabled = true;
    btn.setAttribute?.('aria-busy', 'true');
    if (busyLabel) labelTarget.textContent = busyLabel;
  } else {
    btn.disabled = false;
    btn.removeAttribute?.('aria-busy');
    if (btn.dataset && btn.dataset.origLabel !== undefined) {
      labelTarget.textContent = btn.dataset.origLabel;
      delete btn.dataset.origLabel;
    }
  }
}

function setModalError(modalEl, message = '') {
  const errEl = modalEl?.querySelector?.('[data-modal-error]');
  if (!errEl) return;
  const text = typeof message === 'string' ? message.trim() : '';
  errEl.textContent = text;
  errEl.hidden = !text;
}

async function parseJsonResponseStrict(res) {
  const rawText = typeof res?.text === 'function' ? await res.text() : '';
  if (!rawText || !rawText.trim()) {
    if (typeof res?.json === 'function' && typeof res?.text !== 'function') {
      try {
        const direct = await res.json();
        return { ok: true, data: direct };
      } catch {
        return { ok: false, data: null };
      }
    }
    return { ok: false, data: null };
  }
  try {
    const parsed = JSON.parse(rawText);
    if (parsed === null || typeof parsed !== 'object') {
      return { ok: false, data: null };
    }
    return { ok: true, data: parsed };
  } catch {
    return { ok: false, data: null };
  }
}

async function fetchWithOptionalTimeout(doFetch, url, options, timeoutMs = 15000) {
  const controller = typeof AbortController === 'function' ? new AbortController() : null;
  let timer = null;
  let timedOut = false;
  if (controller && timeoutMs > 0) {
    timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, timeoutMs);
  }
  try {
    const res = await doFetch(url, {
      ...options,
      ...(controller ? { signal: controller.signal } : {}),
    });
    return { res, timedOut: false, aborted: false };
  } catch (err) {
    if (timedOut) {
      return { res: null, timedOut: true, aborted: true, error: err };
    }
    if (err && err.name === 'AbortError') {
      return { res: null, timedOut: false, aborted: true, error: err };
    }
    throw err;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

function initCreateProjectGuards() {
  const forms = document.querySelectorAll('[data-single-submit-form]');
  for (const form of forms) {
    const keyInput = form.querySelector('[data-idempotency-input]');
    if (keyInput && !keyInput.value) {
      keyInput.value = makeIdempotencyKey();
    }
    let submitted = false;
    let resetTimer = null;
    const resetGuard = () => {
      submitted = false;
      if (resetTimer) {
        clearTimeout(resetTimer);
        resetTimer = null;
      }
      const submitBtn = form.querySelector('[data-submit-btn]');
      setButtonBusy(submitBtn, false);
    };

    form.addEventListener('invalid', resetGuard, true);
    form.addEventListener('submit', (event) => {
      if (event.defaultPrevented || (typeof form.checkValidity === 'function' && !form.checkValidity())) {
        resetGuard();
        return;
      }
      if (submitted) {
        event.preventDefault();
        return;
      }
      submitted = true;
      const submitBtn = form.querySelector('[data-submit-btn]');
      setButtonBusy(submitBtn, true, 'Creating...');
      // Recover if navigation is cancelled/blocked (e.g., download or offline error)
      resetTimer = setTimeout(resetGuard, 15000);
    });

    if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
      window.addEventListener('pageshow', resetGuard);
    }
  }
}

function initAutoSubmitSelects() {
  const selects = document.querySelectorAll('[data-auto-submit-select]');
  for (const select of selects) {
    select.addEventListener('change', () => {
      const form = select.closest('[data-auto-submit-form]');
      form?.submit();
    });
  }
}

function initWorkspaceModals(scope = document) {
  const modals = new Map();
  for (const el of scope.querySelectorAll('[data-site-modal]')) {
    modals.set(el.dataset.siteModal, el);
  }

  let activeBatchMove = null;
  let activeDangerCallback = null;
  let moveRequestToken = 0;
  let moveSubmitting = false;
  let dangerRequestToken = 0;
  let dangerSubmitting = false;
  const ssrFormResetters = [];

  function resetAllModalButtons() {
    for (const reset of ssrFormResetters) {
      reset();
    }
    const moveBtn = scope.querySelector('[data-move-project-form] button[type="submit"]');
    setButtonBusy(moveBtn, false);
    moveSubmitting = false;
    const dangerBtn = scope.querySelector('[data-danger-form] [data-danger-submit-el]');
    setButtonBusy(dangerBtn, false);
    dangerSubmitting = false;
  }

  function closeAllModals() {
    moveRequestToken += 1;
    dangerRequestToken += 1;
    for (const modal of modals.values()) {
      modal.hidden = true;
      setModalError(modal, '');
    }
    activeBatchMove = null;
    activeDangerCallback = null;
    resetAllModalButtons();
  }

  function openModal(modalName, data = {}) {
    closeActiveDropdownOverlay({ restoreFocus: false });
    dispatchCloseOthers('workspace-modal');
    closeAllModals();
    const modal = modals.get(modalName);
    if (!modal) return;

    if (modalName === 'create-project') {
      modal.hidden = false;
      const firstAvailable = modal.querySelector('[data-create-product]:not(:disabled)');
      firstAvailable?.focus?.();
      return;
    }

    if (modalName === 'create-folder') {
      const parentSelect = modal.querySelector('[data-create-folder-parent]');
      const nameInput = modal.querySelector('input[name="name"]');
      if (parentSelect) {
        parentSelect.value = data.parentId || '';
        syncCustomSelect(parentSelect);
      }
      modal.hidden = false;
      nameInput?.focus();
      return;
    }

    if (modalName === 'rename-folder') {
      const form = modal.querySelector('[data-rename-folder-form]');
      const input = modal.querySelector('[data-rename-folder-input]');
      const folderId = data.folderId || '';
      if (form) form.action = `/files/folder/${encodeURIComponent(folderId)}/rename`;
      if (input) input.value = data.folderName || '';
      modal.hidden = false;
      input?.focus();
      input?.select();
      return;
    }

    if (modalName === 'move-folder') {
      const form = modal.querySelector('[data-move-folder-form]');
      const label = modal.querySelector('[data-move-folder-label]');
      const select = modal.querySelector('[data-move-folder-select]');
      const folderId = data.folderId || '';
      if (form) form.action = `/files/folder/${encodeURIComponent(folderId)}/move`;
      if (label) label.textContent = `Folder: ${data.folderName || ''}`;
      if (select) {
        const blocked = collectDescendantFolderIds(select, folderId);
        for (const opt of Array.from(select.options || [])) {
          opt.disabled = Boolean(opt.value && blocked.has(opt.value));
        }
        const nextVal = data.folderParentId && !blocked.has(data.folderParentId)
          ? data.folderParentId
          : '';
        select.value = nextVal;
        syncCustomSelect(select);
      }
      modal.hidden = false;
      select?.focus();
      return;
    }

    if (modalName === 'rename-project') {
      const form = modal.querySelector('[data-rename-project-form]');
      const input = modal.querySelector('[data-rename-project-input]');
      const projectKey = data.projectId || data.projectSlug || '';
      if (form) form.action = `/files/project/${encodeURIComponent(projectKey)}/rename`;
      if (input) input.value = data.projectTitle || '';
      modal.hidden = false;
      input?.focus();
      input?.select();
      return;
    }

    if (modalName === 'move-project') {
      const form = modal.querySelector('[data-move-project-form]');
      const titleEl = modal.querySelector('#modal-move-project-title');
      const label = modal.querySelector('[data-move-project-label]');
      const select = modal.querySelector('[data-move-project-select]');
      const submitBtn = form?.querySelector('button[type="submit"]');
      const batchProjectIds = Array.isArray(data.batchProjectIds) ? data.batchProjectIds : [];
      const batchFolderIds = Array.isArray(data.batchFolderIds) ? data.batchFolderIds : [];
      const hasBatch = batchProjectIds.length > 0 || batchFolderIds.length > 0;

      if (hasBatch) {
        activeBatchMove = {
          projectIds: batchProjectIds,
          folderIds: batchFolderIds,
          onBatchMoved: typeof data.onBatchMoved === 'function' ? data.onBatchMoved : null,
          fetchImpl: typeof data.fetchImpl === 'function' ? data.fetchImpl : null,
        };
        const totalCount = batchProjectIds.length + batchFolderIds.length;
        const isFoldersOnly = batchFolderIds.length > 0 && batchProjectIds.length === 0;
        const isProjectsOnly = batchProjectIds.length > 0 && batchFolderIds.length === 0;
        const itemWord = isFoldersOnly
          ? (totalCount === 1 ? 'folder' : 'folders')
          : isProjectsOnly
            ? (totalCount === 1 ? 'file' : 'files')
            : (totalCount === 1 ? 'item' : 'items');
        if (titleEl) titleEl.textContent = `Move ${totalCount} ${itemWord}`;
        if (label) label.textContent = `Moving ${totalCount} selected ${itemWord}`;
        if (submitBtn) submitBtn.textContent = `Move ${totalCount} ${itemWord}`;
        if (form) form.action = batchFolderIds.length > 0 ? '/api/folders/move' : '/api/projects/move';
      } else {
        activeBatchMove = null;
        const projectKey = data.projectId || data.projectSlug || '';
        if (titleEl) titleEl.textContent = 'Move Project';
        if (form) form.action = `/files/project/${encodeURIComponent(projectKey)}/move`;
        if (label) label.textContent = `Project: ${data.projectTitle || ''}`;
        if (submitBtn) submitBtn.textContent = 'Move Project';
      }

      if (select) {
        const blocked = new Set();
        for (const fid of batchFolderIds) {
          for (const id of collectDescendantFolderIds(select, fid)) {
            blocked.add(id);
          }
        }
        for (const opt of Array.from(select.options || [])) {
          opt.disabled = Boolean(opt.value && blocked.has(opt.value));
        }
        const initialVal = data.projectFolder || '';
        select.value = initialVal && !blocked.has(initialVal) ? initialVal : '';
        syncCustomSelect(select);
      }
      modal.hidden = false;
      select?.focus();
      return;
    }

    if (modalName === 'confirm-danger') {
      const form = modal.querySelector('[data-danger-form]');
      const titleEl = modal.querySelector('[data-danger-title-el]');
      const copyEl = modal.querySelector('[data-danger-copy-el]');
      const submitEl = modal.querySelector('[data-danger-submit-el]');
      activeDangerCallback = typeof data.onConfirm === 'function' ? data.onConfirm : null;
      if (form) form.action = data.dangerAction || '';
      if (titleEl) titleEl.textContent = data.dangerTitle || 'Confirm Action';
      if (copyEl) copyEl.textContent = data.dangerCopy || 'Are you sure?';
      if (submitEl) submitEl.textContent = data.dangerLabel || 'Confirm';
      modal.hidden = false;
      submitEl?.focus();
    }
  }

  const moveProjectForm = scope.querySelector('[data-move-project-form]');
  const moveProjectModal = modals.get('move-project') || null;
  moveProjectForm?.addEventListener?.('submit', async (event) => {
    if (!activeBatchMove) return;
    event.preventDefault();
    if (moveSubmitting) return;

    const { projectIds, folderIds = [], onBatchMoved, fetchImpl } = activeBatchMove;
    const select = moveProjectForm.querySelector('[data-move-project-select]');
    const submitBtn = moveProjectForm.querySelector('button[type="submit"]');
    const folderId = select?.value || null;
    const doFetch = fetchImpl || globalThis.fetch;
    if (typeof doFetch !== 'function') {
      const msg = 'Move service is unavailable right now. Please try again.';
      setModalError(moveProjectModal, msg);
      showWorkspaceFeedback(scope, msg, 'error');
      return;
    }

    const movingFolders = Array.isArray(folderIds) && folderIds.length > 0;
    const endpoint = movingFolders ? '/api/folders/move' : '/api/projects/move';
    const reqBody = movingFolders
      ? { folderIds, projectIds, parentId: folderId }
      : { projectIds, folderId };

    const token = ++moveRequestToken;
    moveSubmitting = true;
    setModalError(moveProjectModal, '');
    setButtonBusy(submitBtn, true, 'Moving...');
    moveProjectForm.setAttribute?.('aria-busy', 'true');

    try {
      const { res, timedOut, aborted } = await fetchWithOptionalTimeout(
        doFetch,
        endpoint,
        {
          method: 'POST',
          credentials: 'same-origin',
          headers: {
            'Content-Type': 'application/json',
            Accept: 'application/json',
            'X-CSRF-Token': readCsrfToken(scope),
          },
          body: JSON.stringify(reqBody),
        },
      );
      if (token !== moveRequestToken) return;
      if (timedOut) {
        const msg = 'Move request timed out. Please try again.';
        setModalError(moveProjectModal, msg);
        showWorkspaceFeedback(scope, msg, 'error');
        return;
      }
      if (aborted || !res) {
        const msg = 'Move request was interrupted. Please try again.';
        setModalError(moveProjectModal, msg);
        showWorkspaceFeedback(scope, msg, 'error');
        return;
      }

      const parsed = await parseJsonResponseStrict(res);
      if (token !== moveRequestToken) return;

      if (!res.ok) {
        const msg = parsed.ok && parsed.data?.error
          ? String(parsed.data.error)
          : (res.status >= 500
            ? 'Server error while moving selected items. Please try again.'
            : 'Could not move selected items.');
        setModalError(moveProjectModal, msg);
        showWorkspaceFeedback(scope, msg, 'error');
        return;
      }

      if (!parsed.ok) {
        const msg = 'Received an unexpected server response. Please refresh and try again.';
        setModalError(moveProjectModal, msg);
        showWorkspaceFeedback(scope, msg, 'error');
        return;
      }

      closeAllModals();
      onBatchMoved?.(parsed.data);
    } catch {
      if (token !== moveRequestToken) return;
      const msg = 'Network error while moving selected items. Please check your connection and try again.';
      setModalError(moveProjectModal, msg);
      showWorkspaceFeedback(scope, msg, 'error');
    } finally {
      if (token === moveRequestToken) {
        moveSubmitting = false;
        setButtonBusy(submitBtn, false);
        moveProjectForm.removeAttribute?.('aria-busy');
      }
    }
  });

  const dangerForm = scope.querySelector('[data-danger-form]');
  const dangerModal = modals.get('confirm-danger') || null;
  dangerForm?.addEventListener?.('submit', async (event) => {
    if (!activeDangerCallback) return;
    event.preventDefault();
    if (dangerSubmitting) return;

    const cb = activeDangerCallback;
    const submitBtn = dangerForm.querySelector('[data-danger-submit-el]');
    const token = ++dangerRequestToken;
    dangerSubmitting = true;
    setModalError(dangerModal, '');
    setButtonBusy(submitBtn, true, 'Working...');
    dangerForm.setAttribute?.('aria-busy', 'true');

    try {
      const result = await cb();
      if (token !== dangerRequestToken) return;
      if (result === false || (result && typeof result === 'object' && result.ok === false)) {
        const msg = (result && typeof result === 'object' && result.error)
          ? String(result.error)
          : 'Could not complete this action. Please try again.';
        setModalError(dangerModal, msg);
        return;
      }
      closeAllModals();
    } catch {
      if (token !== dangerRequestToken) return;
      const msg = 'Network error while completing this action. Please try again.';
      setModalError(dangerModal, msg);
      showWorkspaceFeedback(scope, msg, 'error');
    } finally {
      if (token === dangerRequestToken) {
        dangerSubmitting = false;
        setButtonBusy(submitBtn, false);
        dangerForm.removeAttribute?.('aria-busy');
      }
    }
  });

  // Protect standard SSR modal forms against duplicate submits & stuck buttons
  for (const modal of modals.values()) {
    const form = modal.querySelector?.('form');
    if (!form) continue;
    let ssrSubmitting = false;
    let ssrTimer = null;
    const resetSsrForm = () => {
      ssrSubmitting = false;
      if (ssrTimer) {
        clearTimeout(ssrTimer);
        ssrTimer = null;
      }
      form.removeAttribute?.('aria-busy');
      const submitBtn = form.querySelector?.('button[type="submit"]');
      setButtonBusy(submitBtn, false);
    };
    ssrFormResetters.push(resetSsrForm);

    form.addEventListener?.('invalid', () => {
      resetSsrForm();
    }, true);

    form.addEventListener?.('submit', (event) => {
      // Skip batch/async handlers which manage their own lifecycle
      if (form === moveProjectForm && activeBatchMove) return;
      if (form === dangerForm && activeDangerCallback) return;
      if (event.defaultPrevented || (typeof form.checkValidity === 'function' && !form.checkValidity())) {
        resetSsrForm();
        return;
      }
      if (ssrSubmitting) {
        event.preventDefault();
        return;
      }
      ssrSubmitting = true;
      setModalError(modal, '');
      const submitBtn = form.querySelector?.('button[type="submit"]');
      setButtonBusy(submitBtn, true);
      form.setAttribute?.('aria-busy', 'true');
      ssrTimer = setTimeout(resetSsrForm, 15000);
    });
  }

  if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
    window.addEventListener('pageshow', () => {
      resetAllModalButtons();
    });
  }

  document.addEventListener('click', (event) => {
    const opener = event.target.closest('[data-open-modal]');
    if (opener) {
      openModal(opener.dataset.openModal, opener.dataset);
      return;
    }

    if (event.target.closest('[data-close-site-modal]')) {
      closeAllModals();
      return;
    }

    if (event.target.classList?.contains?.('site-modal-backdrop')) {
      closeAllModals();
    }
  });

  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      closeAllModals();
    }
  });

  return { openModal, closeAllModals };
}

export function positionContextMenuAtPoint(menuEl, clientX, clientY) {
  if (!menuEl) return null;
  const prevVis = menuEl.style.visibility;
  menuEl.style.visibility = 'hidden';
  const rect = typeof menuEl.getBoundingClientRect === 'function'
    ? menuEl.getBoundingClientRect()
    : { width: 212, height: 180 };

  const pos = computeFloatingPosition({
    anchorRect: {
      left: clientX,
      right: clientX,
      top: clientY,
      bottom: clientY,
      width: 0,
      height: 0,
    },
    overlaySize: {
      width: rect.width || 212,
      height: rect.height || 180,
    },
    viewport: {
      width: window.innerWidth || 1280,
      height: window.innerHeight || 720,
    },
    align: 'start',
    gap: 2,
    margin: 8,
    minWidth: 204,
    maxAllowedHeight: 340,
  });

  menuEl.style.left = `${pos.left}px`;
  menuEl.style.top = `${pos.top}px`;
  menuEl.style.maxHeight = `${pos.maxHeight}px`;
  menuEl.dataset.placement = pos.placement;
  menuEl.style.visibility = prevVis || '';
  return pos;
}

function toProjectUrlId(rawId) {
  const id = String(rawId || '').trim();
  if (!id) return '';
  if (id.startsWith('doc_')) return id.slice(4);
  if (id.startsWith('design_')) return id.slice(7);
  return id;
}

function toFolderUrlId(rawId) {
  const id = String(rawId || '').trim();
  if (!id) return '';
  if (id.startsWith('fld_')) return id.slice(4);
  return id;
}

export function computeMarqueeRect(start, current) {
  const left = Math.min(start.x, current.x);
  const top = Math.min(start.y, current.y);
  const right = Math.max(start.x, current.x);
  const bottom = Math.max(start.y, current.y);
  return {
    left,
    top,
    right,
    bottom,
    width: right - left,
    height: bottom - top,
  };
}

export function rectsIntersect(a, b) {
  if (!a || !b) return false;
  return a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
}

function getSelectionKey(el, allowTrashed = false) {
  if (!el || !el.dataset) return '';
  const type = el.dataset.contextType;
  if (type === 'folder' && el.dataset.folderId && (allowTrashed || el.dataset.folderTrashed !== '1')) {
    return `folder:${el.dataset.folderId}`;
  }
  if (type === 'project' && el.dataset.projectId && (allowTrashed || el.dataset.projectTrashed !== '1')) {
    return `project:${el.dataset.projectId}`;
  }
  return '';
}

function getItemHref(el) {
  if (!el || !el.dataset) return '';
  if (el.dataset.contextType === 'project') {
    if (el.dataset.projectTrashed === '1') return '';
    return el.dataset.projectHref || '';
  }
  if (el.dataset.contextType === 'folder') {
    return el.dataset.folderHref || '';
  }
  return '';
}

const MARQUEE_THRESHOLD_PX = 4;
const AUTO_SCROLL_EDGE_PX = 40;
const AUTO_SCROLL_MAX_SPEED = 14;
const MARQUEE_IGNORE_SELECTOR = [
  '[data-selectable="1"]',
  'a',
  'button',
  'input',
  'select',
  'textarea',
  'label',
  'form',
  '[data-ws-context-menu]',
  '.dropdown-menu',
  '.hf-select-listbox',
  '.ws-search-popup',
  '.site-modal-backdrop',
  '.ws-header',
  '.ws-toolbar',
  '.ws-sidebar',
].join(', ');

function isEditableEventTarget(el) {
  if (!el) return false;
  const tag = String(el.tagName || '').toUpperCase();
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
  if (el.isContentEditable) return true;
  const attr = el.getAttribute?.('contenteditable');
  if (attr === '' || attr === 'true') return true;
  return Boolean(el.closest?.('input, textarea, select, [contenteditable="true"], [contenteditable=""]'));
}

export function initWorkspaceSelection({
  root = null,
  container = null,
  hasBlockingOverlay = null,
  onRequestRename = null,
} = {}) {
  const scope = root || document;
  const contentEl = container || scope.querySelector('.ws-content[data-ws-multiselect="1"]');
  const noopApi = {
    enabled: false,
    viewMode: 'trash',
    getSelectedKeys: () => [],
    getSelectedElements: () => [],
    getSelectedProjectElements: () => [],
    getSelectedFolderElements: () => [],
    getCount: () => 0,
    isSelected: () => false,
    isMarqueeActive: () => false,
    selectOnly: () => {},
    selectAll: () => {},
    clear: () => {},
    sync: () => {},
    suppressClick: () => {},
    destroy: () => {},
  };
  if (!contentEl || contentEl.dataset.wsMultiselect !== '1') {
    return noopApi;
  }

  const viewMode = contentEl.dataset.wsView || 'all';
  const isRecentView = viewMode === 'recent';
  const isTrashView = viewMode === 'trash';
  const countEl = scope.querySelector('[data-ws-selection-count]');
  const hintEl = scope.querySelector('[data-ws-toolbar-hint]');
  const selectedKeys = new Set();
  const listeners = [];

  let anchorKey = null;
  let activePointerId = null;
  let startContent = null;
  let startClient = null;
  let lastClient = null;
  let baseKeys = new Set();
  let isMarqueeActive = false;
  let marqueeEl = null;
  let suppressNextClick = false;
  let suppressTimer = null;
  let autoScrollRaf = null;
  let dragListenersAttached = false;

  function on(target, type, handler, opts) {
    target.addEventListener(type, handler, opts);
    listeners.push(() => target.removeEventListener(type, handler, opts));
  }

  function getSelectableItems() {
    return Array.from(contentEl.querySelectorAll('[data-selectable="1"]')).filter((el) => {
      if (!isTrashView && (el.dataset.projectTrashed === '1' || el.dataset.folderTrashed === '1')) {
        return false;
      }
      return Boolean(getSelectionKey(el, isTrashView));
    });
  }

  function syncSelectionDom() {
    const items = getSelectableItems();
    const validKeys = new Set(items.map((el) => getSelectionKey(el, isTrashView)).filter(Boolean));
    for (const key of Array.from(selectedKeys)) {
      if (!validKeys.has(key)) selectedKeys.delete(key);
    }

    for (const el of items) {
      const key = getSelectionKey(el, isTrashView);
      const isSel = selectedKeys.has(key);
      el.classList.toggle('is-selected', isSel);
      el.setAttribute('aria-selected', isSel ? 'true' : 'false');
    }

    const count = selectedKeys.size;
    if (countEl) {
      countEl.hidden = count === 0;
      countEl.textContent = count === 0 ? '' : `${count} selected`;
    }
    if (hintEl) {
      hintEl.hidden = count > 0;
    }
  }

  function selectOnly(el) {
    const key = getSelectionKey(el, isTrashView);
    selectedKeys.clear();
    if (key) selectedKeys.add(key);
    anchorKey = key || null;
    syncSelectionDom();
  }

  function toggleSelection(el) {
    const key = getSelectionKey(el, isTrashView);
    if (!key) return;
    if (selectedKeys.has(key)) {
      selectedKeys.delete(key);
      if (anchorKey === key) anchorKey = null;
    } else {
      selectedKeys.add(key);
      anchorKey = key;
    }
    syncSelectionDom();
  }

  function selectRangeTo(el, { additive = false } = {}) {
    const items = getSelectableItems();
    const targetIdx = items.indexOf(el);
    if (targetIdx === -1) return;
    const targetKey = getSelectionKey(el, isTrashView);
    if (!targetKey) return;

    let anchorIdx = anchorKey
      ? items.findIndex((item) => getSelectionKey(item, isTrashView) === anchorKey)
      : -1;
    if (anchorIdx === -1) {
      anchorIdx = items.findIndex((item) => selectedKeys.has(getSelectionKey(item, isTrashView)));
      if (anchorIdx >= 0) {
        anchorKey = getSelectionKey(items[anchorIdx], isTrashView);
      } else {
        anchorIdx = targetIdx;
        anchorKey = targetKey;
      }
    }

    const startIdx = Math.min(anchorIdx, targetIdx);
    const endIdx = Math.max(anchorIdx, targetIdx);
    if (!additive) {
      selectedKeys.clear();
    }
    for (let i = startIdx; i <= endIdx; i += 1) {
      const k = getSelectionKey(items[i], isTrashView);
      if (k) selectedKeys.add(k);
    }
    syncSelectionDom();
  }

  function selectAll() {
    const items = getSelectableItems();
    selectedKeys.clear();
    for (const el of items) {
      const k = getSelectionKey(el, isTrashView);
      if (k) selectedKeys.add(k);
    }
    if (!anchorKey && items.length > 0) {
      anchorKey = getSelectionKey(items[0], isTrashView) || null;
    }
    syncSelectionDom();
  }

  function clearSelection() {
    anchorKey = null;
    if (selectedKeys.size === 0) return;
    selectedKeys.clear();
    syncSelectionDom();
  }

  function clientToContent(clientX, clientY) {
    const rect = contentEl.getBoundingClientRect();
    return {
      x: clientX - rect.left + (contentEl.scrollLeft || 0),
      y: clientY - rect.top + (contentEl.scrollTop || 0),
    };
  }

  function getItemContentRect(el, containerRect) {
    const r = el.getBoundingClientRect();
    const sx = contentEl.scrollLeft || 0;
    const sy = contentEl.scrollTop || 0;
    return {
      left: r.left - containerRect.left + sx,
      top: r.top - containerRect.top + sy,
      right: r.right - containerRect.left + sx,
      bottom: r.bottom - containerRect.top + sy,
    };
  }

  function ensureMarqueeElement() {
    if (marqueeEl) return marqueeEl;
    marqueeEl = document.createElement('div');
    marqueeEl.className = 'ws-marquee-box';
    marqueeEl.dataset.wsMarqueeBox = '1';
    marqueeEl.setAttribute('aria-hidden', 'true');
    document.body.appendChild(marqueeEl);
    return marqueeEl;
  }

  function removeMarqueeElement() {
    if (marqueeEl && marqueeEl.parentNode) {
      marqueeEl.parentNode.removeChild(marqueeEl);
    }
    marqueeEl = null;
  }

  function applyMarqueeFrame() {
    if (!isMarqueeActive || !startContent || !lastClient) return;
    const containerRect = contentEl.getBoundingClientRect();
    const currentContent = clientToContent(lastClient.x, lastClient.y);
    const contentBox = computeMarqueeRect(startContent, currentContent);

    const sx = contentEl.scrollLeft || 0;
    const sy = contentEl.scrollTop || 0;
    const rawLeft = contentBox.left - sx + containerRect.left;
    const rawTop = contentBox.top - sy + containerRect.top;
    const rawRight = contentBox.right - sx + containerRect.left;
    const rawBottom = contentBox.bottom - sy + containerRect.top;

    // Clamp visual overlay inside visible content viewport so it never covers sidebar or topbar.
    const visLeft = Math.max(containerRect.left, Math.min(containerRect.right, rawLeft));
    const visTop = Math.max(containerRect.top, Math.min(containerRect.bottom, rawTop));
    const visRight = Math.max(containerRect.left, Math.min(containerRect.right, rawRight));
    const visBottom = Math.max(containerRect.top, Math.min(containerRect.bottom, rawBottom));

    const boxEl = ensureMarqueeElement();
    boxEl.style.left = `${visLeft}px`;
    boxEl.style.top = `${visTop}px`;
    boxEl.style.width = `${Math.max(0, visRight - visLeft)}px`;
    boxEl.style.height = `${Math.max(0, visBottom - visTop)}px`;

    selectedKeys.clear();
    for (const key of baseKeys) {
      selectedKeys.add(key);
    }
    for (const item of getSelectableItems()) {
      const itemRect = getItemContentRect(item, containerRect);
      if (rectsIntersect(contentBox, itemRect)) {
        const key = getSelectionKey(item, isTrashView);
        if (key) selectedKeys.add(key);
      }
    }
    syncSelectionDom();
  }

  function stopAutoScroll() {
    if (autoScrollRaf !== null && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(autoScrollRaf);
    }
    autoScrollRaf = null;
  }

  function stepAutoScroll() {
    autoScrollRaf = null;
    if (!isMarqueeActive || !lastClient) return;
    const rect = contentEl.getBoundingClientRect();
    let deltaY = 0;

    if (lastClient.y < rect.top + AUTO_SCROLL_EDGE_PX) {
      const ratio = Math.min(1, (rect.top + AUTO_SCROLL_EDGE_PX - lastClient.y) / AUTO_SCROLL_EDGE_PX);
      deltaY = -Math.ceil(ratio * AUTO_SCROLL_MAX_SPEED);
    } else if (lastClient.y > rect.bottom - AUTO_SCROLL_EDGE_PX) {
      const ratio = Math.min(1, (lastClient.y - (rect.bottom - AUTO_SCROLL_EDGE_PX)) / AUTO_SCROLL_EDGE_PX);
      deltaY = Math.ceil(ratio * AUTO_SCROLL_MAX_SPEED);
    }

    if (deltaY !== 0) {
      const maxScroll = Math.max(0, (contentEl.scrollHeight || 0) - (contentEl.clientHeight || 0));
      const nextScrollTop = Math.max(0, Math.min(maxScroll, (contentEl.scrollTop || 0) + deltaY));
      if (nextScrollTop !== contentEl.scrollTop) {
        contentEl.scrollTop = nextScrollTop;
        applyMarqueeFrame();
      }
      if (typeof requestAnimationFrame === 'function') {
        autoScrollRaf = requestAnimationFrame(stepAutoScroll);
      }
    }
  }

  function ensureAutoScroll() {
    if (!isMarqueeActive || autoScrollRaf !== null || typeof requestAnimationFrame !== 'function') return;
    const rect = contentEl.getBoundingClientRect();
    if (
      lastClient
      && (lastClient.y < rect.top + AUTO_SCROLL_EDGE_PX || lastClient.y > rect.bottom - AUTO_SCROLL_EDGE_PX)
    ) {
      autoScrollRaf = requestAnimationFrame(stepAutoScroll);
    }
  }

  function scheduleClearSuppressClick() {
    if (suppressTimer) clearTimeout(suppressTimer);
    suppressTimer = setTimeout(() => {
      suppressNextClick = false;
      suppressTimer = null;
    }, 0);
  }

  function suppressClick() {
    suppressNextClick = true;
    scheduleClearSuppressClick();
  }

  function detachDragListeners() {
    if (!dragListenersAttached) return;
    dragListenersAttached = false;
    window.removeEventListener('pointermove', onWindowPointerMove);
    window.removeEventListener('pointerup', onWindowPointerUp);
    window.removeEventListener('pointercancel', onWindowPointerCancel);
    window.removeEventListener('blur', onWindowBlur);
  }

  function cleanupMarquee({ releaseCapture = true } = {}) {
    stopAutoScroll();
    if (releaseCapture && activePointerId !== null && typeof contentEl.releasePointerCapture === 'function') {
      try {
        contentEl.releasePointerCapture(activePointerId);
      } catch {
        // Ignore if capture was already released by the browser
      }
    }
    removeMarqueeElement();
    delete contentEl.dataset.isMarquee;
    detachDragListeners();
    activePointerId = null;
    startContent = null;
    startClient = null;
    lastClient = null;
    isMarqueeActive = false;
    baseKeys = new Set();
  }

  function onWindowPointerMove(event) {
    if (activePointerId === null || (event.pointerId !== undefined && event.pointerId !== activePointerId)) return;
    lastClient = { x: event.clientX, y: event.clientY };

    if (!isMarqueeActive) {
      const dist = Math.hypot(event.clientX - startClient.x, event.clientY - startClient.y);
      if (dist < MARQUEE_THRESHOLD_PX) return;
      isMarqueeActive = true;
      contentEl.dataset.isMarquee = '1';
      try {
        globalThis.getSelection?.()?.removeAllRanges?.();
      } catch {
        // Ignore selection clear failures
      }
      if (typeof contentEl.setPointerCapture === 'function') {
        try {
          contentEl.setPointerCapture(activePointerId);
        } catch {
          // Synthetic pointer events in tests may not support capture
        }
      }
    }

    applyMarqueeFrame();
    ensureAutoScroll();
  }

  function onWindowPointerUp(event) {
    if (activePointerId === null || (event.pointerId !== undefined && event.pointerId !== activePointerId)) return;
    const wasMarquee = isMarqueeActive;
    const hadModifier = Boolean(event.ctrlKey || event.metaKey);
    if (wasMarquee) {
      lastClient = { x: event.clientX, y: event.clientY };
      applyMarqueeFrame();
      suppressClick();
    } else if (!hadModifier) {
      clearSelection();
    }
    cleanupMarquee({ releaseCapture: true });
  }

  function onWindowPointerCancel(event) {
    if (activePointerId === null || (event.pointerId !== undefined && event.pointerId !== activePointerId)) return;
    if (isMarqueeActive) {
      // Restore base selection safely when drag is cancelled by OS/browser
      selectedKeys.clear();
      for (const key of baseKeys) {
        selectedKeys.add(key);
      }
      syncSelectionDom();
    }
    cleanupMarquee({ releaseCapture: true });
  }

  function onWindowBlur() {
    if (activePointerId === null) return;
    cleanupMarquee({ releaseCapture: true });
  }

  function onContentPointerDown(event) {
    if (event.button !== 0) return;
    if (activePointerId !== null) {
      cleanupMarquee({ releaseCapture: true });
    }
    if (event.target?.closest?.(MARQUEE_IGNORE_SELECTOR)) return;

    // Ignore clicks on the container's native vertical scrollbar gutter
    const rect = contentEl.getBoundingClientRect();
    if (contentEl.clientWidth > 0 && event.clientX >= rect.left + contentEl.clientWidth) return;

    activePointerId = event.pointerId ?? 0;
    startClient = { x: event.clientX, y: event.clientY };
    lastClient = { x: event.clientX, y: event.clientY };
    startContent = clientToContent(event.clientX, event.clientY);
    baseKeys = (event.ctrlKey || event.metaKey) ? new Set(selectedKeys) : new Set();
    try {
      globalThis.getSelection?.()?.removeAllRanges?.();
    } catch {
      // Ignore selection clear failures
    }

    if (!dragListenersAttached) {
      dragListenersAttached = true;
      window.addEventListener('pointermove', onWindowPointerMove);
      window.addEventListener('pointerup', onWindowPointerUp);
      window.addEventListener('pointercancel', onWindowPointerCancel);
      window.addEventListener('blur', onWindowBlur);
    }
  }

  function onContentClick(event) {
    if (suppressNextClick) {
      suppressNextClick = false;
      if (suppressTimer) {
        clearTimeout(suppressTimer);
        suppressTimer = null;
      }
      event.preventDefault();
      event.stopPropagation();
      return;
    }

    if (event.button !== 0) return;
    if (event.target?.closest?.('[data-ws-context-menu], .dropdown-menu, .hf-select-listbox, .ws-search-popup, .site-modal-backdrop')) {
      return;
    }

    const item = event.target?.closest?.('[data-selectable="1"]');
    if (!item || !contentEl.contains(item)) {
      if (!event.ctrlKey && !event.metaKey && !event.target?.closest?.('a, button, input, select, textarea, label, form')) {
        clearSelection();
      }
      return;
    }

    if (!isTrashView && (item.dataset.projectTrashed === '1' || item.dataset.folderTrashed === '1')) return;

    const anchor = event.target?.closest?.('a');

    if (event.shiftKey) {
      if (anchor) event.preventDefault();
      selectRangeTo(item, { additive: Boolean(event.ctrlKey || event.metaKey) });
      if (typeof item.focus === 'function') {
        try {
          item.focus({ preventScroll: true });
        } catch {
          item.focus();
        }
      }
      return;
    }

    if (event.ctrlKey || event.metaKey) {
      if (anchor) event.preventDefault();
      toggleSelection(item);
      if (typeof item.focus === 'function') {
        try {
          item.focus({ preventScroll: true });
        } catch {
          item.focus();
        }
      }
      return;
    }

    if (isRecentView) {
      // On Recent, plain single-click keeps direct open behavior unless suppressed by marquee/drag.
      const href = getItemHref(item);
      if (!anchor && href) {
        window.location.href = href;
      }
      return;
    }

    if (anchor) {
      event.preventDefault();
    }
    selectOnly(item);

    if (typeof item.focus === 'function') {
      try {
        item.focus({ preventScroll: true });
      } catch {
        item.focus();
      }
    }
  }

  function onContentDoubleClick(event) {
    if (event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    const item = event.target?.closest?.('[data-selectable="1"]');
    if (!item || !contentEl.contains(item)) return;
    const href = getItemHref(item);
    if (!href) return;
    event.preventDefault();
    window.location.href = href;
  }

  function onContentDragStart(event) {
    if (event.target?.closest?.('[data-selectable="1"]')) {
      event.preventDefault();
    }
  }

  function getSelectedElementsList() {
    return getSelectableItems().filter((el) => selectedKeys.has(getSelectionKey(el, isTrashView)));
  }

  function onDocumentKeyDown(event) {
    if (event.key === 'Escape') {
      if (typeof hasBlockingOverlay === 'function' && hasBlockingOverlay()) return;
      if (selectedKeys.size > 0) {
        event.preventDefault();
        clearSelection();
      }
      return;
    }

    if ((event.ctrlKey || event.metaKey) && !event.altKey && (event.key === 'a' || event.key === 'A')) {
      if (typeof hasBlockingOverlay === 'function' && hasBlockingOverlay()) return;
      if (isEditableEventTarget(document.activeElement) || isEditableEventTarget(event.target)) return;
      const items = getSelectableItems();
      if (items.length === 0) return;
      event.preventDefault();
      selectAll();
      return;
    }

    if (event.key === 'F2' && !event.ctrlKey && !event.metaKey && !event.altKey && !event.shiftKey) {
      if (typeof hasBlockingOverlay === 'function' && hasBlockingOverlay()) return;
      if (isTrashView) return;
      if (isEditableEventTarget(document.activeElement) || isEditableEventTarget(event.target)) return;
      let targetEl = null;
      const selected = getSelectedElementsList();
      if (selected.length === 1) {
        targetEl = selected[0];
      } else if (selected.length === 0) {
        const focused = document.activeElement?.closest?.('[data-selectable="1"]');
        if (focused && contentEl.contains(focused)) {
          targetEl = focused;
        }
      }
      if (!targetEl) return;
      if (targetEl.dataset?.projectTrashed === '1' || targetEl.dataset?.folderTrashed === '1') return;
      if (typeof onRequestRename === 'function') {
        event.preventDefault();
        onRequestRename(targetEl);
      }
      return;
    }

    if (event.key === 'Enter') {
      const active = document.activeElement;
      if (!active || active.dataset?.selectable !== '1' || !contentEl.contains(active)) return;
      if (event.target !== active) return;
      const href = getItemHref(active);
      if (href) {
        event.preventDefault();
        window.location.href = href;
      }
    }
  }

  function onContentSelectStart(event) {
    if (event.target?.closest?.('input, textarea, select')) return;
    event.preventDefault();
  }

  on(contentEl, 'pointerdown', onContentPointerDown);
  on(contentEl, 'click', onContentClick);
  on(contentEl, 'dblclick', onContentDoubleClick);
  on(contentEl, 'dragstart', onContentDragStart);
  on(contentEl, 'selectstart', onContentSelectStart);
  on(document, 'keydown', onDocumentKeyDown);

  syncSelectionDom();

  return {
    enabled: true,
    viewMode,
    getSelectedKeys: () => Array.from(selectedKeys),
    getSelectedElements: getSelectedElementsList,
    getSelectedProjectElements: () => getSelectableItems().filter(
      (el) => el.dataset.contextType === 'project' && selectedKeys.has(getSelectionKey(el, isTrashView)),
    ),
    getSelectedFolderElements: () => getSelectableItems().filter(
      (el) => el.dataset.contextType === 'folder' && selectedKeys.has(getSelectionKey(el, isTrashView)),
    ),
    getCount: () => selectedKeys.size,
    isSelected: (el) => {
      const key = getSelectionKey(el, isTrashView);
      return Boolean(key && selectedKeys.has(key));
    },
    isMarqueeActive: () => isMarqueeActive,
    selectOnly,
    selectAll,
    clear: clearSelection,
    sync: syncSelectionDom,
    suppressClick,
    destroy() {
      cleanupMarquee({ releaseCapture: true });
      if (suppressTimer) {
        clearTimeout(suppressTimer);
        suppressTimer = null;
      }
      suppressNextClick = false;
      for (const off of listeners) off();
      selectedKeys.clear();
      anchorKey = null;
      syncSelectionDom();
    },
  };
}

const DRAG_THRESHOLD_PX = 6;
let feedbackTimer = null;

function readCsrfToken(scope = document) {
  const meta = scope.querySelector?.('meta[name="csrf-token"]');
  const metaContent = meta?.getAttribute?.('content') || meta?.content;
  if (metaContent) return metaContent;
  const input = scope.querySelector?.('input[name="_csrf"]');
  return input?.value || '';
}

function showWorkspaceFeedback(scope, message, kind = 'success', timeoutMs = 4200) {
  const banner = scope.querySelector?.('[data-ws-feedback]');
  if (!banner) return;
  if (feedbackTimer) {
    clearTimeout(feedbackTimer);
    feedbackTimer = null;
  }
  banner.textContent = message;
  banner.classList.remove('site-alert--success', 'site-alert--error');
  banner.classList.add(kind === 'error' ? 'site-alert--error' : 'site-alert--success');
  banner.setAttribute('role', kind === 'error' ? 'alert' : 'status');
  banner.hidden = false;

  if (timeoutMs > 0) {
    feedbackTimer = setTimeout(() => {
      banner.hidden = true;
      feedbackTimer = null;
    }, timeoutMs);
  }
}

function syncExplorerVisibility(scope = document) {
  const contentEl = scope.querySelector?.('.ws-content');
  if (!contentEl) return;
  const folderGrid = contentEl.querySelector?.('[data-ws-folder-grid]') || contentEl.querySelector?.('.ws-folder-grid');
  const projectGrid = contentEl.querySelector?.('[data-ws-project-grid]') || contentEl.querySelector?.('.ws-project-grid');
  const listWrap = contentEl.querySelector?.('[data-ws-project-list]') || contentEl.querySelector?.('.ws-project-list');
  const emptyState = contentEl.querySelector?.('[data-ws-empty-state]');

  const folderCount = contentEl.querySelectorAll('[data-context-type="folder"]').length;
  const projectCount = contentEl.querySelectorAll('[data-context-type="project"]').length;
  const totalCount = folderCount + projectCount;

  if (folderGrid) folderGrid.hidden = folderCount === 0;
  if (projectGrid) projectGrid.hidden = projectCount === 0;
  if (listWrap) listWrap.hidden = totalCount === 0;
  if (emptyState) emptyState.hidden = totalCount > 0;
}

function updateSidebarFolderCounts(scope, folderCounts) {
  if (!Array.isArray(folderCounts)) return;
  const contentEl = scope.querySelector?.('.ws-content');
  for (const entry of folderCounts) {
    const row = scope.querySelector?.(`.ws-tree-row[data-folder-id="${entry.id}"]`);
    if (row && entry.parentId !== undefined) {
      row.dataset.folderParentId = entry.parentId || '';
    }
    const countSpan = row?.querySelector?.('.ws-nav-count');
    if (countSpan) {
      countSpan.textContent = String(entry.projectCount);
    }
    const folderCardEl = contentEl?.querySelector?.(`.ws-folder-card[data-folder-id="${entry.id}"]`);
    if (folderCardEl) {
      const subCount = Number(entry.subfolderCount ?? folderCardEl.dataset?.subfolderCount ?? 0);
      if (folderCardEl.dataset) {
        folderCardEl.dataset.subfolderCount = String(subCount);
      }
      const folderCardCount = folderCardEl.querySelector?.('.ws-folder-count');
      if (folderCardCount) {
        const projLabel = `${entry.projectCount} project${entry.projectCount === 1 ? '' : 's'}`;
        folderCardCount.textContent = subCount > 0
          ? `${projLabel} · ${subCount} subfolder${subCount === 1 ? '' : 's'}`
          : projLabel;
      }
    }
  }
}

function findDirectChild(parentEl, predicate) {
  for (const child of Array.from(parentEl?.children || [])) {
    if (predicate(child)) return child;
  }
  return null;
}

function buildTreeChevronButton(folderId, folderName, isExpanded) {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'ws-tree-toggle';
  btn.dataset.treeToggle = '';
  btn.setAttribute('aria-expanded', isExpanded ? 'true' : 'false');
  btn.setAttribute('aria-controls', `ws-tree-children-${folderId}`);
  btn.setAttribute('aria-label', `Toggle ${folderName || 'folder'} subfolders`);
  const svg = createSvgElement('svg', {
    class: 'ws-tree-chevron',
    viewBox: '0 0 16 16',
    fill: 'none',
    'aria-hidden': 'true',
  });
  svg.appendChild(createSvgElement('path', {
    d: 'M6 4l4 4-4 4',
    stroke: 'currentColor',
    'stroke-width': '1.5',
    'stroke-linecap': 'round',
    'stroke-linejoin': 'round',
  }));
  btn.appendChild(svg);
  return btn;
}

function buildTreeSpacerSpan() {
  const span = document.createElement('span');
  span.className = 'ws-tree-spacer';
  span.setAttribute('aria-hidden', 'true');
  return span;
}

function syncTreeParentNode(itemEl, { expandIfChildren = false } = {}) {
  if (!itemEl) return;
  const row = findDirectChild(itemEl, (el) => el.classList?.contains?.('ws-tree-row'));
  const childList = findDirectChild(
    itemEl,
    (el) => el.dataset?.treeChildren !== undefined || el.classList?.contains?.('ws-tree-children'),
  );
  const childItems = Array.from(childList?.children || []).filter(
    (el) => el.dataset?.treeItem !== undefined || el.classList?.contains?.('ws-tree-item'),
  );
  const hasChildren = childItems.length > 0;
  if (itemEl.dataset) {
    itemEl.dataset.hasChildren = hasChildren ? '1' : '0';
  }

  if (!hasChildren) {
    itemEl.removeAttribute?.('aria-expanded');
    childList?.remove?.();
    if (row) {
      const toggle = findDirectChild(
        row,
        (el) => el.dataset?.treeToggle !== undefined || el.classList?.contains?.('ws-tree-toggle'),
      );
      if (toggle && typeof row.insertBefore === 'function' && typeof document.createElement === 'function') {
        const spacer = buildTreeSpacerSpan();
        row.insertBefore(spacer, toggle);
        toggle.remove?.();
      }
    }
    return;
  }

  const prevExpanded = itemEl.getAttribute?.('aria-expanded') === 'true';
  const isExpanded = expandIfChildren || prevExpanded;
  itemEl.setAttribute?.('aria-expanded', isExpanded ? 'true' : 'false');
  if (childList) childList.hidden = !isExpanded;

  if (row) {
    const toggle = findDirectChild(
      row,
      (el) => el.dataset?.treeToggle !== undefined || el.classList?.contains?.('ws-tree-toggle'),
    );
    const spacer = findDirectChild(row, (el) => el.classList?.contains?.('ws-tree-spacer'));
    if (toggle) {
      toggle.setAttribute?.('aria-expanded', isExpanded ? 'true' : 'false');
    } else if (spacer && typeof row.insertBefore === 'function' && typeof document.createElement === 'function') {
      const nextToggle = buildTreeChevronButton(
        itemEl.dataset?.folderId || row.dataset?.folderId || '',
        row.dataset?.folderName || 'folder',
        isExpanded,
      );
      row.insertBefore(nextToggle, spacer);
      spacer.remove?.();
    }
  }
}

function updateTreeSubtreeDepth(itemEl, depth) {
  if (!itemEl) return;
  const safeDepth = Math.min(4, depth);
  if (itemEl.dataset) itemEl.dataset.depth = String(safeDepth);
  const row = findDirectChild(itemEl, (el) => el.classList?.contains?.('ws-tree-row'));
  if (row?.dataset) row.dataset.depth = String(safeDepth);
  const childList = findDirectChild(
    itemEl,
    (el) => el.dataset?.treeChildren !== undefined || el.classList?.contains?.('ws-tree-children'),
  );
  for (const child of Array.from(childList?.children || [])) {
    if (child.dataset?.treeItem !== undefined || child.classList?.contains?.('ws-tree-item')) {
      updateTreeSubtreeDepth(child, depth + 1);
    }
  }
}

function relocateSidebarFolderItems(scope, movedFolderIds, targetParentId) {
  if (!movedFolderIds || movedFolderIds.size === 0) return;
  const treeEl = scope.querySelector?.('[data-folder-tree]');
  const allRows = Array.from(scope.querySelectorAll?.('.ws-tree-row[data-folder-id]') || []);
  const rowByFolderId = new Map();
  for (const row of allRows) {
    if (row.dataset?.folderId) {
      rowByFolderId.set(row.dataset.folderId, row);
    }
  }

  for (const fid of movedFolderIds) {
    const row = rowByFolderId.get(fid);
    if (row?.dataset) {
      row.dataset.folderParentId = targetParentId || '';
    }
    if (!treeEl) continue;

    const itemEl = row?.closest?.('[data-tree-item]') || null;
    if (!itemEl) continue;
    const oldParentItem = itemEl.parentNode?.closest?.('[data-tree-item]') || null;
    let destItem = null;

    if (!targetParentId) {
      treeEl.appendChild(itemEl);
      updateTreeSubtreeDepth(itemEl, 0);
    } else {
      const destRow = rowByFolderId.get(targetParentId);
      destItem = destRow?.closest?.('[data-tree-item]') || null;
      if (destItem && !itemEl.contains?.(destItem)) {
        let childList = findDirectChild(
          destItem,
          (el) => el.dataset?.treeChildren !== undefined || el.classList?.contains?.('ws-tree-children'),
        );
        if (!childList && typeof document.createElement === 'function') {
          childList = document.createElement('ul');
          childList.id = `ws-tree-children-${targetParentId}`;
          childList.className = 'ws-tree-children';
          childList.setAttribute('role', 'group');
          childList.dataset.treeChildren = '';
          destItem.appendChild(childList);
        }
        if (childList) {
          childList.appendChild(itemEl);
          const destDepth = Number(destItem.dataset?.depth || 0);
          updateTreeSubtreeDepth(itemEl, destDepth + 1);
          syncTreeParentNode(destItem, { expandIfChildren: true });
        }
      }
    }

    if (oldParentItem && oldParentItem !== destItem) {
      syncTreeParentNode(oldParentItem);
    }
  }
}

function updateFolderSelectParents(scope, movedFolderIds, targetParentId) {
  if (!movedFolderIds || movedFolderIds.size === 0) return;
  const moveSelect = scope.querySelector?.('[data-move-folder-select]');
  if (!moveSelect) return;
  for (const opt of Array.from(moveSelect.options || [])) {
    if (opt.value && movedFolderIds.has(opt.value) && opt.dataset) {
      opt.dataset.folderParentId = targetParentId || '';
    }
  }
}

function updateTrashNavBadge(scope, trashedCountTotal) {
  if (typeof trashedCountTotal !== 'number') return;
  const trashLink = scope.querySelector?.('.ws-nav-item[href="/files/trash"]');
  if (!trashLink) return;
  let badge = trashLink.querySelector?.('.ws-nav-count');
  if (trashedCountTotal > 0) {
    if (!badge && typeof document.createElement === 'function') {
      badge = document.createElement('span');
      badge.className = 'ws-nav-count';
      trashLink.appendChild(badge);
    }
    if (badge) badge.textContent = String(trashedCountTotal);
  } else if (badge) {
    badge.remove?.();
  }
}

function removeSidebarFoldersByIds(scope, folderIds) {
  if (!Array.isArray(folderIds) || folderIds.length === 0) return;
  for (const fid of folderIds) {
    const row = scope.querySelector?.(`.ws-tree-row[data-folder-id="${fid}"]`);
    const treeItem = row?.closest?.('[data-tree-item]') || row?.parentNode;
    if (treeItem && treeItem.classList?.contains?.('ws-tree-item')) {
      treeItem.remove?.();
    } else if (row) {
      row.remove?.();
    }
  }
}

export function buildHierarchicalFolderList(folders = []) {
  const list = Array.isArray(folders) ? folders.filter((f) => f && f.id && !f.isTrashed) : [];
  const byId = new Map();
  const childrenMap = new Map();
  for (const f of list) byId.set(f.id, f);
  for (const f of list) {
    const key = f.parentId && byId.has(f.parentId) ? f.parentId : '__root__';
    if (!childrenMap.has(key)) childrenMap.set(key, []);
    childrenMap.get(key).push(f);
  }
  const sortFn = (a, b) => String(a.name || '').localeCompare(String(b.name || ''), undefined, { sensitivity: 'base', numeric: true });
  for (const bucket of childrenMap.values()) {
    bucket.sort(sortFn);
  }

  const ordered = [];
  const visited = new Set();
  const visit = (nodes, depth) => {
    for (const node of nodes) {
      if (visited.has(node.id)) continue;
      visited.add(node.id);
      const safeDepth = Math.min(6, depth);
      const indentPrefix = safeDepth > 0 ? `${'\u00A0\u00A0'.repeat(safeDepth)}└ ` : '';
      ordered.push({
        ...node,
        depth: safeDepth,
        indentedLabel: `${indentPrefix}${node.name}`,
      });
      const children = childrenMap.get(node.id) || [];
      if (children.length > 0) visit(children, depth + 1);
    }
  };
  visit(childrenMap.get('__root__') || [], 0);
  for (const f of list) {
    if (!visited.has(f.id)) visit([f], 0);
  }
  return ordered;
}

function updateFolderModalSelects(scope, sidebarFolders) {
  if (!Array.isArray(sidebarFolders) || typeof document?.createElement !== 'function') return;
  const hierarchical = buildHierarchicalFolderList(sidebarFolders);
  const selectors = ['[data-create-folder-parent]', '[data-move-folder-select]', '[data-move-project-select]'];

  for (const sel of selectors) {
    const select = scope.querySelector?.(sel);
    if (!select) continue;
    const prevValue = select.value || '';
    const rootOpt = Array.from(select.options || []).find((o) => o.value === '') || null;
    const rootText = rootOpt?.textContent || (sel === '[data-move-project-select]' ? 'All Files (No Folder)' : 'Workspace Root');

    if (typeof select.replaceChildren === 'function') {
      select.replaceChildren();
    } else {
      while (select.firstChild) select.removeChild(select.firstChild);
    }

    const emptyOpt = document.createElement('option');
    emptyOpt.value = '';
    emptyOpt.textContent = rootText;
    select.appendChild(emptyOpt);

    const validIds = new Set();
    for (const f of hierarchical) {
      validIds.add(f.id);
      const opt = document.createElement('option');
      opt.value = f.id;
      opt.textContent = f.indentedLabel || f.name;
      if (opt.dataset) {
        opt.dataset.folderParentId = f.parentId || '';
        opt.dataset.folderName = f.name || '';
      }
      select.appendChild(opt);
    }

    select.value = prevValue && validIds.has(prevValue) ? prevValue : '';
    try {
      syncCustomSelect(select);
    } catch {
      // Synthetic selects without .closest('.hf-select') safely skip custom wrapper sync
    }
  }
}

function buildSidebarTreeItemDom(folder, depth, { childrenMap, activeFolderId, expandedIds, visited }) {
  const safeDepth = Math.min(4, depth);
  const nextVisited = new Set(visited);
  nextVisited.add(folder.id);

  const children = (childrenMap.get(folder.id) || []).filter((child) => !nextVisited.has(child.id));
  const hasChildren = children.length > 0;
  const isActive = Boolean(activeFolderId && activeFolderId === folder.id);
  const isExpanded = hasChildren && expandedIds.has(folder.id);
  const childListId = `ws-tree-children-${folder.id}`;
  const href = folder.canonicalUrl || folder.url || `/files/folder/${toFolderUrlId(folder.id)}`;

  const li = document.createElement('li');
  li.className = 'ws-tree-item';
  li.setAttribute('role', 'treeitem');
  li.dataset.treeItem = '';
  li.dataset.folderId = folder.id;
  li.dataset.depth = String(safeDepth);
  li.dataset.hasChildren = hasChildren ? '1' : '0';
  if (hasChildren) li.setAttribute('aria-expanded', isExpanded ? 'true' : 'false');
  li.setAttribute('aria-selected', isActive ? 'true' : 'false');

  const row = document.createElement('div');
  row.className = isActive ? 'ws-tree-row is-active' : 'ws-tree-row';
  row.dataset.depth = String(safeDepth);
  row.dataset.contextType = 'folder';
  row.dataset.folderId = folder.id;
  row.dataset.folderSlug = folder.slug || '';
  row.dataset.folderName = folder.name || '';
  row.dataset.folderParentId = folder.parentId || '';
  row.dataset.folderTrashed = '0';
  row.dataset.folderHref = href;
  row.dataset.dropFolderTarget = '1';

  row.appendChild(hasChildren ? buildTreeChevronButton(folder.id, folder.name, isExpanded) : buildTreeSpacerSpan());

  const link = document.createElement('a');
  link.className = isActive ? 'ws-tree-link is-active' : 'ws-tree-link';
  link.href = href;
  link.draggable = false;
  if (isActive) link.setAttribute('aria-current', 'page');

  const iconSvg = createSvgElement('svg', {
    class: 'ws-tree-folder-icon',
    viewBox: '0 0 16 16',
    fill: 'none',
    'aria-hidden': 'true',
  });
  iconSvg.appendChild(createSvgElement('path', {
    d: 'M2 4.25A1.25 1.25 0 0 1 3.25 3h2.8a1.25 1.25 0 0 1 .88.37l.94.93h4.88A1.25 1.25 0 0 1 14 5.55v6.2A1.25 1.25 0 0 1 12.75 13h-9.5A1.25 1.25 0 0 1 2 11.75v-7.5Z',
    stroke: 'currentColor',
    'stroke-width': '1.3',
    'stroke-linejoin': 'round',
  }));
  link.appendChild(iconSvg);

  const labelSpan = document.createElement('span');
  labelSpan.className = 'ws-nav-item-text';
  labelSpan.textContent = folder.name || '';
  link.appendChild(labelSpan);
  row.appendChild(link);

  const countSpan = document.createElement('span');
  countSpan.className = 'ws-nav-count';
  countSpan.textContent = String(folder.projectCount ?? 0);
  row.appendChild(countSpan);

  li.appendChild(row);

  if (hasChildren) {
    const childUl = document.createElement('ul');
    childUl.id = childListId;
    childUl.className = 'ws-tree-children';
    childUl.setAttribute('role', 'group');
    childUl.dataset.treeChildren = '';
    childUl.hidden = !isExpanded;
    for (const child of children) {
      childUl.appendChild(buildSidebarTreeItemDom(child, depth + 1, { childrenMap, activeFolderId, expandedIds, visited: nextVisited }));
    }
    li.appendChild(childUl);
  }

  return li;
}

export function reconcileSidebarFolderTreeAndSelects(scope, sidebarFolders) {
  if (!Array.isArray(sidebarFolders)) return;
  updateFolderModalSelects(scope, sidebarFolders);

  const scrollWrap = scope.querySelector?.('.ws-folders-scroll');
  let treeEl = scope.querySelector?.('[data-folder-tree]');
  if (!scrollWrap && !treeEl) return;
  if (typeof document?.createElement !== 'function') return;

  const contentEl = scope.querySelector?.('.ws-content');
  const activeFolderId = contentEl?.dataset?.wsActiveFolderId || '';
  const activeFolders = sidebarFolders.filter((f) => f && f.id && !f.isTrashed);

  if (activeFolders.length === 0) {
    treeEl?.remove?.();
    if (scrollWrap && !scrollWrap.querySelector?.('.ws-empty-inline')) {
      const emptyP = document.createElement('p');
      emptyP.className = 'ws-empty-inline';
      emptyP.textContent = 'No folders yet';
      scrollWrap.appendChild(emptyP);
    }
    return;
  }

  scrollWrap?.querySelector?.('.ws-empty-inline')?.remove?.();

  const expandedIds = new Set();
  const userId = treeEl?.dataset?.userId || 'anonymous';
  try {
    const raw = globalThis.window?.localStorage?.getItem?.(buildSidebarStorageKey(userId));
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        for (const id of parsed) {
          if (typeof id === 'string' && id) expandedIds.add(id);
        }
      }
    }
  } catch {
    // Ignore storage read failures
  }
  for (const el of Array.from(treeEl?.querySelectorAll?.('[data-tree-item][aria-expanded="true"]') || [])) {
    if (el.dataset?.folderId) expandedIds.add(el.dataset.folderId);
  }

  const byId = new Map();
  const childrenMap = new Map();
  for (const f of activeFolders) byId.set(f.id, f);
  for (const f of activeFolders) {
    const key = f.parentId && byId.has(f.parentId) ? f.parentId : '__root__';
    if (!childrenMap.has(key)) childrenMap.set(key, []);
    childrenMap.get(key).push(f);
  }
  const sortFn = (a, b) => String(a.name || '').localeCompare(String(b.name || ''), undefined, { sensitivity: 'base', numeric: true });
  for (const bucket of childrenMap.values()) bucket.sort(sortFn);

  if (activeFolderId && byId.has(activeFolderId)) {
    const guard = new Set();
    let cursor = byId.get(activeFolderId).parentId;
    while (cursor && byId.has(cursor) && !guard.has(cursor)) {
      guard.add(cursor);
      expandedIds.add(cursor);
      cursor = byId.get(cursor).parentId;
    }
  }

  let createdTree = false;
  if (!treeEl && scrollWrap) {
    treeEl = document.createElement('ul');
    treeEl.className = 'ws-folder-tree';
    treeEl.setAttribute('role', 'tree');
    treeEl.setAttribute('aria-label', 'Workspace folders');
    treeEl.dataset.folderTree = '';
    treeEl.dataset.userId = userId;
    scrollWrap.appendChild(treeEl);
    createdTree = true;
  }
  if (!treeEl) return;

  if (typeof treeEl.replaceChildren === 'function') {
    treeEl.replaceChildren();
  } else {
    while (treeEl.firstChild) treeEl.removeChild(treeEl.firstChild);
  }

  const roots = childrenMap.get('__root__') || [];
  for (const rootFolder of roots) {
    treeEl.appendChild(
      buildSidebarTreeItemDom(rootFolder, 0, { childrenMap, activeFolderId, expandedIds, visited: new Set() }),
    );
  }

  if (createdTree) {
    initFolderTree({ root: scope });
  }
}

function createSvgElement(tag, attrs = {}) {
  const el = typeof document.createElementNS === 'function'
    ? document.createElementNS('http://www.w3.org/2000/svg', tag)
    : document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    el.setAttribute(k, String(v));
  }
  return el;
}

function buildFolderSvgIcon(className = 'ws-item-icon-svg') {
  const svg = createSvgElement('svg', { viewBox: '0 0 16 16', fill: 'none', class: className, 'aria-hidden': 'true' });
  svg.appendChild(createSvgElement('path', {
    d: 'M2 4.25A1.25 1.25 0 0 1 3.25 3h2.8a1.25 1.25 0 0 1 .88.37l.94.93h4.88A1.25 1.25 0 0 1 14 5.55v6.2A1.25 1.25 0 0 1 12.75 13h-9.5A1.25 1.25 0 0 1 2 11.75v-7.5Z',
    stroke: 'currentColor',
    'stroke-width': '1.3',
    'stroke-linejoin': 'round',
  }));
  return svg;
}

function buildProjectThumbSvg() {
  const svg = createSvgElement('svg', {
    class: 'ws-project-thumb-svg',
    viewBox: '0 0 320 200',
  });
  svg.appendChild(createSvgElement('rect', { width: '320', height: '200', fill: '#1e1e1e' }));
  svg.appendChild(createSvgElement('rect', { x: '34', y: '28', width: '252', height: '144', rx: '6', fill: '#2c2c2c', stroke: '#3c3c3c' }));
  svg.appendChild(createSvgElement('rect', { x: '52', y: '46', width: '96', height: '14', rx: '3', fill: '#0d99ff', opacity: '0.88' }));
  svg.appendChild(createSvgElement('rect', { x: '52', y: '72', width: '112', height: '72', rx: '5', fill: '#333333', stroke: '#404040' }));
  svg.appendChild(createSvgElement('circle', { cx: '218', cy: '108', r: '34', fill: 'rgba(13,153,255,0.16)', stroke: '#0d99ff', 'stroke-width': '1.4' }));
  svg.appendChild(createSvgElement('rect', { x: '184', y: '74', width: '68', height: '68', fill: 'none', stroke: 'rgba(13,153,255,0.55)', 'stroke-width': '1' }));
  return svg;
}

function buildProductIconElement(project) {
  const wrap = document.createElement('span');
  wrap.className = 'ws-item-icon ws-item-icon--product';
  const productName = project?.productName || 'HF Frame';
  wrap.title = productName;

  const img = document.createElement('img');
  img.className = 'ws-product-emblem';
  img.src = project?.productLogoUrl || '/assets/aistudio/Glossy_Gradient_Ribbon_Emblem_5668a563.png';
  img.alt = project?.productLogoAlt || productName;
  img.width = 16;
  img.height = 16;
  img.loading = 'lazy';
  img.decoding = 'async';
  img.draggable = false;
  wrap.appendChild(img);
  return wrap;
}

function buildReturnToUrl(contentEl) {
  const viewMode = contentEl?.dataset?.wsView || 'all';
  const activeFolderId = contentEl?.dataset?.wsActiveFolderId || '';
  const activeProduct = contentEl?.dataset?.wsProduct || '';
  const isProductRoute = contentEl?.dataset?.wsProductRoute === '1';
  const isList = Boolean(contentEl?.querySelector?.('[data-ws-project-list]'));
  const basePath = viewMode === 'recent'
    ? '/files/recent'
    : viewMode === 'folder' && activeFolderId
      ? `/files/folder/${toFolderUrlId(activeFolderId)}`
      : (isProductRoute && activeProduct ? `/files/${activeProduct}/` : '/files');
  const params = new URLSearchParams();
  if (!isProductRoute && viewMode === 'all' && !activeFolderId && activeProduct) {
    params.set('product', activeProduct);
  }
  if (isList) {
    params.set('layout', 'list');
  }
  const qs = params.toString();
  return qs ? `${basePath}?${qs}` : basePath;
}

function createProjectCardElement(project, returnToUrl) {
  const uuid = project.urlId || toProjectUrlId(project.id);
  const href = `${project.editorUrl || `/files/frame/${uuid}`}?from=${encodeURIComponent(returnToUrl)}`;
  const card = document.createElement('article');
  card.className = 'ws-project-card';
  card.dataset.contextType = 'project';
  card.dataset.projectId = project.id;
  card.dataset.projectUrlId = uuid;
  card.dataset.projectSlug = project.slug || project.id;
  card.dataset.projectTitle = project.title;
  card.dataset.projectFolder = project.folderId || '';
  card.dataset.projectProduct = project.product || 'frame';
  card.dataset.projectTrashed = '0';
  card.dataset.projectHref = href;
  card.dataset.selectable = '1';
  card.setAttribute('aria-selected', 'false');
  card.setAttribute('tabindex', '0');

  const thumbLink = document.createElement('a');
  thumbLink.className = 'ws-project-thumb';
  thumbLink.href = href;
  thumbLink.draggable = false;
  thumbLink.setAttribute('aria-label', `Open ${project.title}`);
  if (typeof project.thumbnailUrl === 'string' && project.thumbnailUrl.trim() !== '') {
    const thumbImg = document.createElement('img');
    thumbImg.className = 'ws-project-thumb-img';
    thumbImg.src = project.thumbnailUrl;
    thumbImg.alt = '';
    thumbImg.loading = 'lazy';
    thumbImg.decoding = 'async';
    thumbImg.draggable = false;
    thumbLink.appendChild(thumbImg);
  }
  thumbLink.appendChild(buildProjectThumbSvg());
  card.appendChild(thumbLink);

  const body = document.createElement('div');
  body.className = 'ws-project-body';
  const titleRow = document.createElement('div');
  titleRow.className = 'ws-project-title-row';

  titleRow.appendChild(buildProductIconElement(project));

  const titleLink = document.createElement('a');
  titleLink.className = 'ws-project-title';
  titleLink.href = href;
  titleLink.draggable = false;
  titleLink.textContent = project.title;
  titleRow.appendChild(titleLink);
  body.appendChild(titleRow);

  const activity = document.createElement('p');
  activity.className = 'ws-project-activity';
  activity.textContent = `${project.productName || 'HF Frame'} · ${project.activityLabel || 'Edited just now'}`;
  body.appendChild(activity);

  card.appendChild(body);
  return card;
}

function createProjectRowElement(project, returnToUrl) {
  const uuid = project.urlId || toProjectUrlId(project.id);
  const href = `${project.editorUrl || `/files/frame/${uuid}`}?from=${encodeURIComponent(returnToUrl)}`;
  const row = document.createElement('tr');
  row.className = 'ws-project-row';
  row.dataset.contextType = 'project';
  row.dataset.projectId = project.id;
  row.dataset.projectUrlId = uuid;
  row.dataset.projectSlug = project.slug || project.id;
  row.dataset.projectTitle = project.title;
  row.dataset.projectFolder = project.folderId || '';
  row.dataset.projectProduct = project.product || 'frame';
  row.dataset.projectTrashed = '0';
  row.dataset.projectHref = href;
  row.dataset.selectable = '1';
  row.setAttribute('aria-selected', 'false');
  row.setAttribute('tabindex', '0');

  const nameTd = document.createElement('td');
  const cell = document.createElement('div');
  cell.className = 'ws-list-name-cell';
  cell.appendChild(buildProductIconElement(project));

  const link = document.createElement('a');
  link.className = 'ws-project-title';
  link.href = href;
  link.draggable = false;
  link.textContent = project.title;
  cell.appendChild(link);
  nameTd.appendChild(cell);
  row.appendChild(nameTd);

  const modTd = document.createElement('td');
  modTd.textContent = project.updatedLabel || 'Just now';
  row.appendChild(modTd);

  const createdTd = document.createElement('td');
  createdTd.textContent = project.createdLabel || 'Just now';
  row.appendChild(createdTd);

  const typeTd = document.createElement('td');
  typeTd.textContent = project.productName || 'HF Frame';
  row.appendChild(typeTd);

  return row;
}

function createFolderCardElement(folder) {
  const href = folder.canonicalUrl || folder.url || `/files/folder/${toFolderUrlId(folder.id)}`;
  const card = document.createElement('div');
  card.className = 'ws-folder-card';
  card.dataset.contextType = 'folder';
  card.dataset.folderId = folder.id;
  card.dataset.folderSlug = folder.slug || '';
  card.dataset.folderName = folder.name;
  card.dataset.folderParentId = folder.parentId || '';
  card.dataset.folderTrashed = '0';
  card.dataset.folderHref = href;
  card.dataset.subfolderCount = String(Number(folder.subfolderCount ?? 0));
  card.dataset.dropFolderTarget = '1';
  card.dataset.selectable = '1';
  card.setAttribute('aria-selected', 'false');
  card.setAttribute('tabindex', '0');

  const link = document.createElement('a');
  link.className = 'ws-folder-link';
  link.href = href;
  link.draggable = false;

  const iconWrap = document.createElement('span');
  iconWrap.className = 'ws-folder-icon';
  iconWrap.setAttribute('aria-hidden', 'true');
  iconWrap.appendChild(buildFolderSvgIcon('ws-folder-icon-svg'));
  link.appendChild(iconWrap);

  const meta = document.createElement('span');
  meta.className = 'ws-folder-meta';
  const nameSpan = document.createElement('span');
  nameSpan.className = 'ws-folder-name';
  nameSpan.textContent = folder.name;
  meta.appendChild(nameSpan);

  const countSpan = document.createElement('span');
  countSpan.className = 'ws-folder-count';
  const count = Number(folder.projectCount ?? 0);
  countSpan.textContent = `${count} project${count === 1 ? '' : 's'}`;
  meta.appendChild(countSpan);
  link.appendChild(meta);

  card.appendChild(link);
  return card;
}

function createFolderRowElement(folder) {
  const href = folder.canonicalUrl || folder.url || `/files/folder/${toFolderUrlId(folder.id)}`;
  const row = document.createElement('tr');
  row.className = 'ws-folder-row';
  row.dataset.contextType = 'folder';
  row.dataset.folderId = folder.id;
  row.dataset.folderSlug = folder.slug || '';
  row.dataset.folderName = folder.name;
  row.dataset.folderParentId = folder.parentId || '';
  row.dataset.folderTrashed = '0';
  row.dataset.folderHref = href;
  row.dataset.dropFolderTarget = '1';
  row.dataset.selectable = '1';
  row.setAttribute('aria-selected', 'false');
  row.setAttribute('tabindex', '0');

  const nameTd = document.createElement('td');
  const cell = document.createElement('div');
  cell.className = 'ws-list-name-cell';
  const iconWrap = document.createElement('span');
  iconWrap.className = 'ws-item-icon ws-item-icon--folder';
  iconWrap.setAttribute('aria-hidden', 'true');
  iconWrap.appendChild(buildFolderSvgIcon('ws-item-icon-svg'));
  cell.appendChild(iconWrap);

  const link = document.createElement('a');
  link.className = 'ws-project-title';
  link.href = href;
  link.draggable = false;
  link.textContent = folder.name;
  cell.appendChild(link);
  nameTd.appendChild(cell);
  row.appendChild(nameTd);

  const modTd = document.createElement('td');
  modTd.textContent = folder.updatedLabel || 'Just now';
  row.appendChild(modTd);

  const createdTd = document.createElement('td');
  createdTd.textContent = folder.createdLabel || 'Just now';
  row.appendChild(createdTd);

  const typeTd = document.createElement('td');
  typeTd.textContent = 'Folder';
  row.appendChild(typeTd);

  return row;
}

function insertDuplicatedItemsToDom(scope, payload) {
  const contentEl = scope.querySelector?.('.ws-content');
  if (!contentEl) return;
  const viewMode = contentEl.dataset.wsView || 'all';
  const activeFolderId = contentEl.dataset.wsActiveFolderId || '';
  const returnToUrl = buildReturnToUrl(contentEl);
  const listBody = contentEl.querySelector?.('[data-ws-list-body]');
  const folderGrid = contentEl.querySelector?.('[data-ws-folder-grid]');
  const projectGrid = contentEl.querySelector?.('[data-ws-project-grid]');

  const folders = Array.isArray(payload?.folders) ? payload.folders : [];
  const projects = Array.isArray(payload?.projects) ? payload.projects : [];

  for (const f of folders) {
    if (viewMode === 'recent') continue;
    if ((f.parentId || '') !== activeFolderId) continue;
    if (listBody) {
      const row = createFolderRowElement(f);
      const firstProjectRow = listBody.querySelector?.('.ws-project-row');
      if (firstProjectRow && typeof listBody.insertBefore === 'function') {
        listBody.insertBefore(row, firstProjectRow);
      } else {
        listBody.appendChild(row);
      }
    } else if (folderGrid) {
      folderGrid.appendChild(createFolderCardElement(f));
    }
  }

  for (const p of projects) {
    if (viewMode === 'folder' && activeFolderId && (p.folderId || '') !== activeFolderId) {
      continue;
    }
    if (listBody) {
      listBody.appendChild(createProjectRowElement(p, returnToUrl));
    } else if (projectGrid) {
      projectGrid.appendChild(createProjectCardElement(p, returnToUrl));
    }
  }
}

export function initWorkspaceDragAndDrop({
  root = null,
  container = null,
  selectionApi = null,
  fetchImpl = null,
  elementFromPointImpl = null,
} = {}) {
  const scope = root || document;
  const contentEl = container || scope.querySelector('.ws-content');
  const noop = { enabled: false, isDragging: () => false, applyMoveSuccessToDom: () => {}, destroy: () => {} };
  if (!contentEl) return noop;

  const viewMode = contentEl.dataset.wsView || 'all';
  if (viewMode === 'trash') return noop;

  const activeFolderId = contentEl.dataset.wsActiveFolderId || '';
  const sidebarTargetEl = scope.querySelector?.('[data-folder-tree]')
    || scope.querySelector?.('.ws-sidebar')
    || scope;
  const listeners = [];
  let pointerId = null;
  let startClient = null;
  let dragSourceEl = null;
  let draggedProjects = [];
  let draggedFolders = [];
  let isDragging = false;
  let dragBadgeEl = null;
  let hoveredRow = null;
  let isSubmitting = false;
  let clickBlockerCleanup = null;

  function on(target, type, handler, opts) {
    target.addEventListener(type, handler, opts);
    listeners.push(() => target.removeEventListener(type, handler, opts));
  }

  function clearDropHighlight() {
    if (hoveredRow) {
      hoveredRow.classList.remove('is-drop-target', 'is-drop-invalid');
      hoveredRow = null;
    }
  }

  function removeBadge() {
    if (dragBadgeEl && dragBadgeEl.parentNode) {
      dragBadgeEl.parentNode.removeChild(dragBadgeEl);
    }
    dragBadgeEl = null;
  }

  function createOrUpdateBadge(clientX, clientY) {
    if (!dragBadgeEl) {
      dragBadgeEl = document.createElement('div');
      dragBadgeEl.className = 'ws-drag-badge';
      dragBadgeEl.dataset.wsDragBadge = '1';
      dragBadgeEl.setAttribute('aria-hidden', 'true');
      const pCount = draggedProjects.length;
      const fCount = draggedFolders.length;
      const total = pCount + fCount;
      if (total === 1 && pCount === 1) {
        dragBadgeEl.textContent = draggedProjects[0].title || '1 project';
      } else if (total === 1 && fCount === 1) {
        dragBadgeEl.textContent = draggedFolders[0].name || '1 folder';
      } else if (fCount === 0) {
        dragBadgeEl.textContent = `${pCount} projects`;
      } else if (pCount === 0) {
        dragBadgeEl.textContent = `${fCount} folders`;
      } else {
        dragBadgeEl.textContent = `${total} items`;
      }
      document.body.appendChild(dragBadgeEl);
    }
    dragBadgeEl.style.left = `${clientX + 14}px`;
    dragBadgeEl.style.top = `${clientY + 12}px`;
  }

  function setSourceDraggingState(active) {
    for (const item of draggedProjects) {
      item.el?.classList?.toggle?.('is-dragging', active);
    }
    for (const item of draggedFolders) {
      item.el?.classList?.toggle?.('is-dragging', active);
    }
    document.body?.classList?.toggle?.('is-ws-dragging-projects', active);
    if (active && draggedProjects.length > 0) {
      contentEl.dataset.isDraggingProjects = '1';
    } else {
      delete contentEl.dataset.isDraggingProjects;
    }
    if (active && draggedFolders.length > 0) {
      contentEl.dataset.isDraggingFolders = '1';
    } else {
      delete contentEl.dataset.isDraggingFolders;
    }
  }

  function onWindowDragStart(event) {
    if (pointerId !== null) {
      event.preventDefault();
    }
  }

  function cleanupDrag() {
    clearDropHighlight();
    removeBadge();
    setSourceDraggingState(false);
    if (pointerId !== null && typeof dragSourceEl?.releasePointerCapture === 'function') {
      try {
        dragSourceEl.releasePointerCapture(pointerId);
      } catch {
        // Ignore if capture was already released
      }
    }
    window.removeEventListener('pointermove', onPointerMove);
    window.removeEventListener('pointerup', onPointerUp);
    window.removeEventListener('pointercancel', onPointerCancel);
    window.removeEventListener('dragstart', onWindowDragStart, true);
    window.removeEventListener('blur', onWindowBlur);
    pointerId = null;
    startClient = null;
    dragSourceEl = null;
    draggedProjects = [];
    draggedFolders = [];
    isDragging = false;
  }

  function installOneShotGlobalClickBlocker() {
    if (clickBlockerCleanup) {
      clickBlockerCleanup();
    }
    const winRef = window;
    const docRef = document;
    let timer = null;
    const cleanup = () => {
      if (timer) {
        clearTimeout(timer);
        timer = null;
      }
      winRef?.removeEventListener?.('click', blockOnce, true);
      docRef?.removeEventListener?.('click', blockOnce, true);
      if (clickBlockerCleanup === cleanup) {
        clickBlockerCleanup = null;
      }
    };
    const blockOnce = (ev) => {
      ev.preventDefault();
      ev.stopPropagation();
      cleanup();
    };
    winRef?.addEventListener?.('click', blockOnce, true);
    docRef?.addEventListener?.('click', blockOnce, true);
    timer = setTimeout(cleanup, 300);
    clickBlockerCleanup = cleanup;
  }

  function resolveDropRow(clientX, clientY) {
    const picker = elementFromPointImpl || (typeof document.elementFromPoint === 'function' ? (x, y) => document.elementFromPoint(x, y) : null);
    if (!picker) return null;
    const hit = picker(clientX, clientY);
    if (!hit || typeof hit.closest !== 'function') return null;
    const row = hit.closest(
      '.ws-tree-row[data-folder-id], .ws-folder-card[data-folder-id], .ws-folder-row[data-folder-id], [data-drop-folder-target="1"][data-folder-id], [data-drop-root-target="1"]',
    );
    return row || null;
  }

  function buildFolderParentMap() {
    const parentMap = new Map();
    const moveSelect = scope.querySelector?.('[data-move-folder-select]');
    if (moveSelect) {
      for (const opt of Array.from(moveSelect.options || [])) {
        if (opt.value) {
          parentMap.set(opt.value, opt.dataset?.folderParentId || '');
        }
      }
    }
    for (const row of Array.from(scope.querySelectorAll?.('.ws-tree-row[data-folder-id]') || [])) {
      const fid = row.dataset?.folderId;
      if (!fid) continue;
      if (row.dataset.folderParentId !== undefined) {
        parentMap.set(fid, row.dataset.folderParentId || '');
      } else {
        const parentTreeItem = row.closest?.('[data-tree-item]')?.parentNode?.closest?.('[data-tree-item]');
        if (parentTreeItem?.dataset?.folderId) {
          parentMap.set(fid, parentTreeItem.dataset.folderId);
        }
      }
    }
    for (const el of Array.from(contentEl.querySelectorAll?.('[data-context-type="folder"]') || [])) {
      const fid = el.dataset?.folderId;
      if (!fid) continue;
      if (el.dataset.folderParentId !== undefined) {
        parentMap.set(fid, el.dataset.folderParentId || '');
      } else if (!parentMap.has(fid) && activeFolderId) {
        parentMap.set(fid, activeFolderId);
      }
    }
    return parentMap;
  }

  function isTargetInsideDraggedSubtree(targetFolderId, draggedFolderIds, parentMap) {
    if (!targetFolderId || draggedFolderIds.size === 0) return { self: false, descendant: false };
    if (draggedFolderIds.has(targetFolderId)) {
      return { self: true, descendant: false };
    }
    const visited = new Set([targetFolderId]);
    let cursor = parentMap.get(targetFolderId) || '';
    while (cursor && !visited.has(cursor)) {
      if (draggedFolderIds.has(cursor)) {
        return { self: false, descendant: true };
      }
      visited.add(cursor);
      cursor = parentMap.get(cursor) || '';
    }
    return { self: false, descendant: false };
  }

  function evaluateTargetRow(row) {
    if (!row) return { valid: false, reason: '' };
    if (row.dataset?.dropRootTarget === '1') {
      const hasMovableProject = draggedProjects.some((p) => Boolean(p.folderId));
      const hasMovableFolder = draggedFolders.some((f) => Boolean(f.parentId));
      if (!hasMovableProject && !hasMovableFolder) {
        return {
          valid: false,
          sameFolder: true,
          reason: draggedFolders.length > 0 && draggedProjects.length === 0
            ? 'Selected folder(s) are already in All Files.'
            : 'Selected item(s) are already in All Files.',
        };
      }
      return { valid: true, folderId: null, folderName: 'All Files' };
    }
    const folderId = row.dataset.folderId || '';
    if (!folderId) return { valid: false, reason: 'Invalid destination folder.' };
    if (row.dataset.folderTrashed === '1') {
      return { valid: false, reason: 'Cannot move items into a trashed folder.' };
    }

    if (draggedFolders.length > 0) {
      const draggedFolderIds = new Set(draggedFolders.map((f) => f.id));
      const parentMap = buildFolderParentMap();
      const hierarchyCheck = isTargetInsideDraggedSubtree(folderId, draggedFolderIds, parentMap);
      if (hierarchyCheck.self) {
        if (row === dragSourceEl && draggedFolders.length === 1 && draggedProjects.length === 0) {
          return { valid: false, sameFolder: true, reason: '' };
        }
        return { valid: false, reason: 'Cannot move a folder into itself.' };
      }
      if (hierarchyCheck.descendant) {
        return { valid: false, reason: 'Cannot move a folder into one of its own subfolders.' };
      }
    }

    const hasMovableProject = draggedProjects.some((p) => (p.folderId || '') !== folderId);
    const hasMovableFolder = draggedFolders.some((f) => (f.parentId || '') !== folderId);
    if (!hasMovableProject && !hasMovableFolder) {
      return { valid: false, sameFolder: true, reason: 'Selected item(s) are already in this folder.' };
    }
    return { valid: true, folderId, folderName: row.dataset.folderName || 'folder' };
  }

  function toFolderDragItem(el) {
    if (!el?.dataset?.folderId || el.dataset.folderTrashed === '1') return null;
    const parentId = el.dataset.folderParentId !== undefined
      ? (el.dataset.folderParentId || '')
      : (contentEl.contains(el) ? activeFolderId : '');
    return {
      el,
      id: el.dataset.folderId,
      name: el.dataset.folderName || 'Folder',
      parentId,
    };
  }

  function buildDraggedItems(sourceEl) {
    const insideContent = contentEl.contains(sourceEl);
    if (!insideContent) {
      const sidebarFolder = toFolderDragItem(sourceEl);
      return {
        projects: [],
        folders: sidebarFolder ? [sidebarFolder] : [],
      };
    }

    const isSelected = Boolean(selectionApi?.enabled && selectionApi.isSelected(sourceEl));
    if (isSelected) {
      const selectedProjectEls = typeof selectionApi.getSelectedProjectElements === 'function'
        ? selectionApi.getSelectedProjectElements()
        : selectionApi.getSelectedElements().filter((el) => el.dataset.contextType === 'project');
      const selectedFolderEls = typeof selectionApi.getSelectedFolderElements === 'function'
        ? selectionApi.getSelectedFolderElements()
        : selectionApi.getSelectedElements().filter((el) => el.dataset.contextType === 'folder');

      const projects = selectedProjectEls
        .filter((el) => el.dataset.projectId && el.dataset.projectTrashed !== '1')
        .map((el) => ({
          el,
          id: el.dataset.projectId,
          title: el.dataset.projectTitle || 'Untitled',
          folderId: el.dataset.projectFolder || '',
        }));
      const folders = selectedFolderEls.map(toFolderDragItem).filter(Boolean);
      if (projects.length > 0 || folders.length > 0) {
        return { projects, folders };
      }
    }

    if (sourceEl?.dataset?.contextType === 'folder') {
      const singleFolder = toFolderDragItem(sourceEl);
      return { projects: [], folders: singleFolder ? [singleFolder] : [] };
    }
    if (!sourceEl?.dataset?.projectId || sourceEl.dataset.projectTrashed === '1') {
      return { projects: [], folders: [] };
    }
    return {
      projects: [{
        el: sourceEl,
        id: sourceEl.dataset.projectId,
        title: sourceEl.dataset.projectTitle || 'Untitled',
        folderId: sourceEl.dataset.projectFolder || '',
      }],
      folders: [],
    };
  }

  function onPointerMove(event) {
    if (pointerId === null || (event.pointerId !== undefined && event.pointerId !== pointerId)) return;
    if (!isDragging) {
      const dist = Math.hypot(event.clientX - startClient.x, event.clientY - startClient.y);
      if (dist < DRAG_THRESHOLD_PX) return;
      const items = buildDraggedItems(dragSourceEl);
      draggedProjects = items.projects;
      draggedFolders = items.folders;
      if (draggedProjects.length === 0 && draggedFolders.length === 0) {
        cleanupDrag();
        return;
      }
      isDragging = true;
      setSourceDraggingState(true);
      try {
        globalThis.getSelection?.()?.removeAllRanges?.();
      } catch {
        // Ignore selection clear failures
      }
      if (typeof dragSourceEl?.setPointerCapture === 'function') {
        try {
          dragSourceEl.setPointerCapture(pointerId);
        } catch {
          // Ignore synthetic events where pointer capture is unavailable
        }
      }
    }

    createOrUpdateBadge(event.clientX, event.clientY);

    const row = resolveDropRow(event.clientX, event.clientY);
    if (row !== hoveredRow) {
      clearDropHighlight();
      hoveredRow = row;
    }
    if (hoveredRow) {
      const check = evaluateTargetRow(hoveredRow);
      hoveredRow.classList.toggle('is-drop-target', check.valid);
      hoveredRow.classList.toggle('is-drop-invalid', !check.valid && !check.sameFolder);
    }
  }

  function applyMoveSuccessToDom(payload) {
    const targetFolderId = payload?.parentId !== undefined
      ? (payload.parentId || '')
      : (payload?.folderId || '');
    const movedProjectIds = new Set(
      Array.isArray(payload?.movedProjectIds)
        ? payload.movedProjectIds
        : (Array.isArray(payload?.movedIds) ? payload.movedIds : []),
    );
    const movedFolderIds = new Set(Array.isArray(payload?.movedFolderIds) ? payload.movedFolderIds : []);

    for (const id of movedProjectIds) {
      const els = contentEl.querySelectorAll(`[data-context-type="project"][data-project-id="${id}"]`);
      for (const el of els) {
        el.dataset.projectFolder = targetFolderId;
        if (viewMode === 'folder' && activeFolderId && targetFolderId !== activeFolderId) {
          el.remove();
        }
      }
    }

    if (movedFolderIds.size > 0) {
      for (const fid of movedFolderIds) {
        const els = contentEl.querySelectorAll(`[data-context-type="folder"][data-folder-id="${fid}"]`);
        for (const el of els) {
          el.dataset.folderParentId = targetFolderId;
          if ((viewMode === 'all' || viewMode === 'folder') && targetFolderId !== activeFolderId) {
            el.remove();
          }
        }
      }

      if ((viewMode === 'all' || viewMode === 'folder') && targetFolderId === activeFolderId && Array.isArray(payload?.folders)) {
        const listBody = contentEl.querySelector?.('[data-ws-list-body]');
        const folderGrid = contentEl.querySelector?.('[data-ws-folder-grid]');
        for (const f of payload.folders) {
          if (!movedFolderIds.has(f.id)) continue;
          const existing = contentEl.querySelectorAll?.(`[data-context-type="folder"][data-folder-id="${f.id}"]`) || [];
          if (existing.length > 0) continue;
          if (listBody) {
            const row = createFolderRowElement(f);
            const firstProjectRow = listBody.querySelector?.('.ws-project-row');
            if (firstProjectRow && typeof listBody.insertBefore === 'function') {
              listBody.insertBefore(row, firstProjectRow);
            } else {
              listBody.appendChild(row);
            }
          } else if (folderGrid) {
            folderGrid.appendChild(createFolderCardElement(f));
          }
        }
      }
    }

    if (Array.isArray(payload?.sidebarFolders)) {
      reconcileSidebarFolderTreeAndSelects(scope, payload.sidebarFolders);
    } else if (movedFolderIds.size > 0) {
      relocateSidebarFolderItems(scope, movedFolderIds, targetFolderId);
      updateFolderSelectParents(scope, movedFolderIds, targetFolderId);
    }

    updateSidebarFolderCounts(scope, payload?.folderCounts);
    syncExplorerVisibility(scope);
    selectionApi?.clear?.();
    selectionApi?.sync?.();
  }

  async function executeMove(projectIds, folderIds, targetFolderId, folderName) {
    if (isSubmitting) return;
    const doFetch = fetchImpl || globalThis.fetch;
    if (typeof doFetch !== 'function') {
      showWorkspaceFeedback(scope, 'Unable to move items right now.', 'error');
      return;
    }

    const movingFolders = Array.isArray(folderIds) && folderIds.length > 0;
    const endpoint = movingFolders ? '/api/folders/move' : '/api/projects/move';
    const requestBody = movingFolders
      ? { folderIds, projectIds, parentId: targetFolderId }
      : { projectIds, folderId: targetFolderId };

    isSubmitting = true;
    try {
      const res = await doFetch(endpoint, {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          'X-CSRF-Token': readCsrfToken(scope),
        },
        body: JSON.stringify(requestBody),
      });

      const payload = await res.json().catch(() => ({}));
      if (!res.ok) {
        showWorkspaceFeedback(scope, payload?.error || 'Could not move selected item(s).', 'error');
        return;
      }

      applyMoveSuccessToDom(payload);
      const movedCount = Number(payload?.movedCount ?? 0);
      const movedFoldersLen = Array.isArray(payload?.movedFolderIds) ? payload.movedFolderIds.length : 0;
      const movedProjectsLen = Array.isArray(payload?.movedProjectIds)
        ? payload.movedProjectIds.length
        : (Array.isArray(payload?.movedIds) ? payload.movedIds.length : movedCount);
      const destName = payload?.folderName || folderName || 'folder';

      if (movedCount > 0) {
        let label = `${movedProjectsLen} project${movedProjectsLen === 1 ? '' : 's'}`;
        if (movedFoldersLen > 0 && movedProjectsLen > 0) {
          label = `${movedCount} item${movedCount === 1 ? '' : 's'}`;
        } else if (movedFoldersLen > 0) {
          label = `${movedFoldersLen} folder${movedFoldersLen === 1 ? '' : 's'}`;
        }
        showWorkspaceFeedback(scope, `Moved ${label} to ${destName}.`, 'success');
      } else {
        showWorkspaceFeedback(scope, `Already in ${destName}.`, 'success');
      }
    } catch {
      showWorkspaceFeedback(scope, 'Network error while moving selected item(s).', 'error');
    } finally {
      isSubmitting = false;
    }
  }

  function onPointerUp(event) {
    if (pointerId === null || (event.pointerId !== undefined && event.pointerId !== pointerId)) return;
    const wasDragging = isDragging;
    const snapshotProjects = draggedProjects.slice();
    const snapshotFolders = draggedFolders.slice();
    const dropRow = wasDragging ? resolveDropRow(event.clientX, event.clientY) : null;
    const check = wasDragging ? evaluateTargetRow(dropRow) : { valid: false };

    cleanupDrag();

    if (wasDragging) {
      selectionApi?.suppressClick?.();
      installOneShotGlobalClickBlocker();
      if (dropRow) {
        if (check.valid) {
          const pIds = snapshotProjects.map((p) => p.id);
          const fIds = snapshotFolders.map((f) => f.id);
          executeMove(pIds, fIds, check.folderId, check.folderName);
        } else if (check.reason) {
          showWorkspaceFeedback(scope, check.reason, check.sameFolder ? 'success' : 'error');
        }
      }
    }
  }

  function onPointerCancel(event) {
    if (pointerId === null || (event.pointerId !== undefined && event.pointerId !== pointerId)) return;
    cleanupDrag();
  }

  function onWindowBlur() {
    if (pointerId === null) return;
    cleanupDrag();
  }

  function onItemDragStart(event) {
    if (event.target?.closest?.('[data-context-type="project"], [data-context-type="folder"], .ws-tree-row[data-folder-id]')) {
      event.preventDefault();
    }
  }

  function beginDragTracking(sourceEl, event) {
    if (pointerId !== null) {
      cleanupDrag();
    }
    clickBlockerCleanup?.();
    pointerId = event.pointerId ?? 0;
    startClient = { x: event.clientX, y: event.clientY };
    dragSourceEl = sourceEl;
    draggedProjects = [];
    draggedFolders = [];
    isDragging = false;

    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointercancel', onPointerCancel);
    window.addEventListener('dragstart', onWindowDragStart, true);
    window.addEventListener('blur', onWindowBlur);
  }

  function onContentPointerDown(event) {
    if (event.button !== 0 || isSubmitting) return;
    if (event.target?.closest?.('button, input, select, textarea, label, form, [data-ws-context-menu]')) return;

    const itemEl = event.target?.closest?.('[data-context-type="project"], [data-context-type="folder"]');
    if (!itemEl || !contentEl.contains(itemEl)) return;
    if (itemEl.dataset.projectTrashed === '1' || itemEl.dataset.folderTrashed === '1') return;

    beginDragTracking(itemEl, event);
  }

  function onSidebarPointerDown(event) {
    if (event.button !== 0 || isSubmitting) return;
    if (contentEl.contains(event.target)) return;
    if (event.target?.closest?.('.ws-tree-toggle, [data-tree-toggle], button, input, select, textarea, label, form, [data-ws-context-menu]')) return;

    const rowEl = event.target?.closest?.('.ws-tree-row[data-folder-id]');
    if (!rowEl || rowEl.dataset.folderTrashed === '1') return;

    beginDragTracking(rowEl, event);
  }

  function onDocumentKeyDown(event) {
    if (event.key === 'Escape' && isDragging) {
      event.preventDefault();
      event.stopPropagation();
      cleanupDrag();
    }
  }

  on(contentEl, 'dragstart', onItemDragStart);
  on(contentEl, 'pointerdown', onContentPointerDown);
  if (sidebarTargetEl) {
    on(sidebarTargetEl, 'dragstart', onItemDragStart);
    on(sidebarTargetEl, 'pointerdown', onSidebarPointerDown);
  }
  on(document, 'keydown', onDocumentKeyDown, true);

  return {
    enabled: true,
    isDragging: () => isDragging,
    applyMoveSuccessToDom,
    destroy() {
      clickBlockerCleanup?.();
      cleanupDrag();
      for (const off of listeners) off();
    },
  };
}

export function initWorkspaceContextMenus({
  modalApi = null,
  selectionApi = null,
  dragApi = null,
  fetchImpl = null,
  root = null,
} = {}) {
  const scope = root || document;
  const projectMenu = scope.querySelector('[data-ws-context-menu="project"]');
  const folderMenu = scope.querySelector('[data-ws-context-menu="folder"]');
  const multiMenu = scope.querySelector('[data-ws-context-menu="multi"]');
  if (!projectMenu && !folderMenu && !multiMenu) {
    return { closeAll: () => {}, isOpen: () => false, destroy: () => {} };
  }

  const contentEl = scope.querySelector?.('.ws-content');
  let activeMenu = null;
  let activePayload = null;
  let activeMultiBatch = null;
  let lastTriggerEl = null;
  let formSubmitting = false;
  let formSubmittingTimer = null;
  let batchBusy = false;
  const listeners = [];

  function resetFormSubmitting() {
    formSubmitting = false;
    if (formSubmittingTimer) {
      clearTimeout(formSubmittingTimer);
      formSubmittingTimer = null;
    }
    for (const menuEl of [projectMenu, folderMenu]) {
      if (!menuEl) continue;
      for (const btn of menuEl.querySelectorAll?.('form button[type="submit"]') || []) {
        setButtonBusy(btn, false);
      }
      for (const formEl of menuEl.querySelectorAll?.('form') || []) {
        formEl.removeAttribute?.('aria-busy');
      }
    }
  }

  function on(target, type, handler, opts) {
    target.addEventListener(type, handler, opts);
    listeners.push(() => target.removeEventListener(type, handler, opts));
  }

  function getFocusableItems(menuEl) {
    return Array.from(menuEl.querySelectorAll('[role="menuitem"]')).filter((item) => {
      if (item.hidden || item.disabled) return false;
      const groupHost = item.closest?.('[data-ctx-group]');
      if (groupHost && groupHost.hidden) return false;
      return true;
    });
  }

  function hideMenuEl(menuEl) {
    if (!menuEl) return;
    menuEl.hidden = true;
    menuEl.style.left = '';
    menuEl.style.top = '';
    menuEl.style.maxHeight = '';
  }

  function closeAll({ restoreFocus = false } = {}) {
    const prevTrigger = lastTriggerEl;
    hideMenuEl(projectMenu);
    hideMenuEl(folderMenu);
    hideMenuEl(multiMenu);
    const wasOpen = Boolean(activeMenu);
    activeMenu = null;
    activePayload = null;
    activeMultiBatch = null;
    lastTriggerEl = null;
    resetFormSubmitting();
    if (wasOpen && restoreFocus && typeof prevTrigger?.focus === 'function') {
      prevTrigger.focus();
    }
  }

  function populateProjectMenu(data) {
    if (!projectMenu) return;
    const isTrashed = data.projectTrashed === '1';
    for (const el of projectMenu.querySelectorAll('[data-ctx-group]')) {
      const group = el.dataset.ctxGroup;
      el.hidden = isTrashed ? group !== 'trashed' : group !== 'normal';
    }

    const projectId = encodeURIComponent(data.projectId || data.projectSlug || '');
    const projectUrlId = encodeURIComponent(data.projectUrlId || toProjectUrlId(data.projectId || data.projectSlug || ''));
    const openLink = projectMenu.querySelector('[data-ctx-project-open]');
    const dupForm = projectMenu.querySelector('[data-ctx-project-duplicate-form]');
    const trashForm = projectMenu.querySelector('[data-ctx-project-trash-form]');
    const restoreForm = projectMenu.querySelector('[data-ctx-project-restore-form]');

    if (openLink) openLink.href = data.projectHref || `/files/frame/${projectUrlId}`;
    if (dupForm) dupForm.action = `/files/project/${projectId}/duplicate`;
    if (trashForm) trashForm.action = `/files/project/${projectId}/trash`;
    if (restoreForm) restoreForm.action = `/files/project/${projectId}/restore`;
  }

  function populateFolderMenu(data) {
    if (!folderMenu) return;
    const isTrashed = data.folderTrashed === '1';
    for (const el of folderMenu.querySelectorAll('[data-ctx-group]')) {
      const group = el.dataset.ctxGroup;
      el.hidden = isTrashed ? group !== 'trashed' : group !== 'normal';
    }

    const folderId = encodeURIComponent(data.folderId || '');
    const folderUuid = encodeURIComponent(toFolderUrlId(data.folderId || ''));
    const openLink = folderMenu.querySelector('[data-ctx-folder-open]');
    const dupForm = folderMenu.querySelector('[data-ctx-folder-duplicate-form]');
    const trashForm = folderMenu.querySelector('[data-ctx-folder-trash-form]');
    const restoreForm = folderMenu.querySelector('[data-ctx-folder-restore-form]');

    if (openLink) {
      openLink.href = data.folderHref || (folderUuid ? (isTrashed ? `/files/trash/folder/${folderUuid}` : `/files/folder/${folderUuid}`) : (isTrashed ? '/files/trash' : '/files'));
    }
    if (dupForm) dupForm.action = `/files/folder/${folderId}/duplicate`;
    if (trashForm) trashForm.action = `/files/folder/${folderId}/trash`;
    if (restoreForm) restoreForm.action = `/files/folder/${folderId}/restore`;
  }

  function collectSelectedBatch() {
    const selectedEls = selectionApi?.enabled ? selectionApi.getSelectedElements() : [];
    const projectIds = [];
    const folderIds = [];
    for (const el of selectedEls) {
      if (el.dataset.contextType === 'project' && el.dataset.projectId) {
        projectIds.push(el.dataset.projectId);
      } else if (el.dataset.contextType === 'folder' && el.dataset.folderId) {
        folderIds.push(el.dataset.folderId);
      }
    }
    const viewMode = contentEl?.dataset?.wsView || 'all';
    const isTrash = viewMode === 'trash';
    return {
      isTrash,
      projectIds,
      folderIds,
      totalCount: projectIds.length + folderIds.length,
    };
  }

  function populateMultiMenu(batch) {
    if (!multiMenu) return;
    for (const el of multiMenu.querySelectorAll('[data-ctx-group]')) {
      const group = el.dataset.ctxGroup;
      el.hidden = batch.isTrash ? group !== 'multi-trash' : group !== 'multi-active';
    }

    const count = batch.totalCount;
    const dupBtn = multiMenu.querySelector('[data-ctx-multi-action="duplicate"]');
    const moveBtn = multiMenu.querySelector('[data-ctx-multi-action="move"]');
    const trashBtn = multiMenu.querySelector('[data-ctx-multi-action="trash"]');
    const restoreBtn = multiMenu.querySelector('[data-ctx-multi-action="restore"]');
    const deleteBtn = multiMenu.querySelector('[data-ctx-multi-action="delete-forever"]');

    if (dupBtn) dupBtn.textContent = `Duplicate ${count} files`;
    if (moveBtn) {
      const canBatchMove = !batch.isTrash && batch.totalCount >= 2;
      moveBtn.hidden = !canBatchMove;
      const moveWord = batch.folderIds.length === 0
        ? 'files'
        : batch.projectIds.length === 0
          ? 'folders'
          : 'items';
      moveBtn.textContent = `Move ${batch.totalCount} ${moveWord}`;
    }
    if (trashBtn) trashBtn.textContent = `Trash ${count} files`;
    if (restoreBtn) restoreBtn.textContent = `Restore ${count} files`;
    if (deleteBtn) deleteBtn.textContent = `Delete Forever ${count} files`;
  }

  function openMenuForSelection(targetEl, clientX, clientY, { focusFirst = false } = {}) {
    if (!multiMenu || !selectionApi?.enabled) return false;
    const batch = collectSelectedBatch();
    if (batch.totalCount < 2) return false;

    try {
      globalThis.getSelection?.()?.removeAllRanges?.();
    } catch {
      // Ignore selection clear failures
    }
    closeActiveDropdownOverlay({ restoreFocus: false });
    dispatchCloseOthers('workspace-context-menu');
    closeAll({ restoreFocus: false });

    populateMultiMenu(batch);
    activeMenu = multiMenu;
    activeMultiBatch = batch;
    lastTriggerEl = targetEl;
    multiMenu.hidden = false;
    positionContextMenuAtPoint(multiMenu, clientX, clientY);

    if (focusFirst) {
      const items = getFocusableItems(multiMenu);
      items[0]?.focus?.();
    }
    return true;
  }

  function openMenuForTarget(targetEl, clientX, clientY, { focusFirst = false } = {}) {
    const type = targetEl.dataset.contextType;
    if (type !== 'project' && type !== 'folder') return;
    const menuEl = type === 'project' ? projectMenu : folderMenu;
    if (!menuEl) return;

    try {
      globalThis.getSelection?.()?.removeAllRanges?.();
    } catch {
      // Ignore selection clear failures
    }
    closeActiveDropdownOverlay({ restoreFocus: false });
    dispatchCloseOthers('workspace-context-menu');
    closeAll({ restoreFocus: false });

    const data = {
      type,
      projectId: targetEl.dataset.projectId || '',
      projectUrlId: targetEl.dataset.projectUrlId || '',
      projectSlug: targetEl.dataset.projectSlug || '',
      projectTitle: targetEl.dataset.projectTitle || '',
      projectFolder: targetEl.dataset.projectFolder || '',
      projectTrashed: targetEl.dataset.projectTrashed || '0',
      projectHref: targetEl.dataset.projectHref || '',
      folderId: targetEl.dataset.folderId || '',
      folderSlug: targetEl.dataset.folderSlug || '',
      folderName: targetEl.dataset.folderName || '',
      folderParentId: targetEl.dataset.folderParentId || '',
      folderTrashed: targetEl.dataset.folderTrashed || '0',
      folderHref: targetEl.dataset.folderHref || '',
    };

    if (type === 'project') {
      populateProjectMenu(data);
    } else {
      populateFolderMenu(data);
    }

    activeMenu = menuEl;
    activePayload = data;
    lastTriggerEl = targetEl;
    menuEl.hidden = false;
    positionContextMenuAtPoint(menuEl, clientX, clientY);

    if (focusFirst) {
      const items = getFocusableItems(menuEl);
      items[0]?.focus?.();
    }
  }

  async function postBatchAction(url, body, fallbackErr) {
    const doFetch = fetchImpl || globalThis.fetch;
    if (typeof doFetch !== 'function') {
      showWorkspaceFeedback(scope, fallbackErr, 'error');
      return { ok: false, error: fallbackErr, data: null };
    }
    const { res, timedOut, aborted } = await fetchWithOptionalTimeout(doFetch, url, {
      method: 'POST',
      credentials: 'same-origin',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        'X-CSRF-Token': readCsrfToken(scope),
      },
      body: JSON.stringify(body),
    });
    if (timedOut) {
      const msg = 'Request timed out. Please try again.';
      showWorkspaceFeedback(scope, msg, 'error');
      return { ok: false, error: msg, data: null };
    }
    if (aborted || !res) {
      const msg = 'Request was interrupted. Please try again.';
      showWorkspaceFeedback(scope, msg, 'error');
      return { ok: false, error: msg, data: null };
    }
    const parsed = await parseJsonResponseStrict(res);
    if (!res.ok) {
      const msg = parsed.ok && parsed.data?.error
        ? String(parsed.data.error)
        : (res.status >= 500
          ? 'Server error while processing request. Please try again.'
          : fallbackErr);
      showWorkspaceFeedback(scope, msg, 'error');
      return { ok: false, error: msg, data: null };
    }
    if (!parsed.ok) {
      const msg = 'Received an unexpected server response. Please refresh and try again.';
      showWorkspaceFeedback(scope, msg, 'error');
      return { ok: false, error: msg, data: null };
    }
    return { ok: true, error: null, data: parsed.data };
  }

  function removeItemsFromContentDom(projectIds = [], folderIds = []) {
    if (!contentEl) return;
    for (const pid of projectIds) {
      const els = contentEl.querySelectorAll(`[data-context-type="project"][data-project-id="${pid}"]`);
      for (const el of els) el.remove();
    }
    for (const fid of folderIds) {
      const els = contentEl.querySelectorAll(`[data-context-type="folder"][data-folder-id="${fid}"]`);
      for (const el of els) el.remove();
    }
    syncExplorerVisibility(scope);
    selectionApi?.clear?.();
    selectionApi?.sync?.();
  }

  function setBatchBusy(active, statusText = '') {
    batchBusy = Boolean(active);
    if (contentEl) {
      if (active) {
        if (contentEl.dataset) contentEl.dataset.wsBatchBusy = '1';
        contentEl.setAttribute?.('aria-busy', 'true');
      } else {
        if (contentEl.dataset) delete contentEl.dataset.wsBatchBusy;
        contentEl.removeAttribute?.('aria-busy');
      }
    }
    const countEl = scope.querySelector?.('[data-ws-selection-count]');
    if (countEl && active && statusText) {
      countEl.hidden = false;
      countEl.textContent = statusText;
    } else if (!active) {
      selectionApi?.sync?.();
    }
  }

  async function executeMultiAction(action, batch) {
    if (batchBusy || !batch) return;
    const { projectIds, folderIds, totalCount } = batch;

    if (action === 'move') {
      if (!modalApi || (projectIds.length === 0 && folderIds.length === 0)) return;
      modalApi.openModal('move-project', {
        batchProjectIds: projectIds,
        batchFolderIds: folderIds,
        fetchImpl,
        onBatchMoved: (payload) => {
          if (dragApi?.applyMoveSuccessToDom) {
            dragApi.applyMoveSuccessToDom(payload);
          } else {
            const targetFolderId = payload?.parentId !== undefined
              ? (payload.parentId || '')
              : (payload?.folderId || '');
            const movedProjectIds = Array.isArray(payload?.movedProjectIds)
              ? payload.movedProjectIds
              : (Array.isArray(payload?.movedIds) ? payload.movedIds : []);
            const movedFolderIds = Array.isArray(payload?.movedFolderIds) ? payload.movedFolderIds : [];
            const viewMode = contentEl?.dataset?.wsView || 'all';
            const activeFolderId = contentEl?.dataset?.wsActiveFolderId || '';

            if (viewMode === 'folder' && activeFolderId && targetFolderId !== activeFolderId) {
              removeItemsFromContentDom(movedProjectIds, movedFolderIds);
            } else if (viewMode === 'all' && targetFolderId !== '') {
              for (const id of movedProjectIds) {
                for (const el of contentEl?.querySelectorAll?.(`[data-context-type="project"][data-project-id="${id}"]`) || []) {
                  el.dataset.projectFolder = targetFolderId;
                }
              }
              removeItemsFromContentDom([], movedFolderIds);
            } else {
              for (const id of movedProjectIds) {
                for (const el of contentEl?.querySelectorAll?.(`[data-context-type="project"][data-project-id="${id}"]`) || []) {
                  el.dataset.projectFolder = targetFolderId;
                }
              }
              for (const fid of movedFolderIds) {
                for (const el of contentEl?.querySelectorAll?.(`[data-context-type="folder"][data-folder-id="${fid}"]`) || []) {
                  el.dataset.folderParentId = targetFolderId;
                }
              }
              selectionApi?.clear?.();
              selectionApi?.sync?.();
            }
            if (Array.isArray(payload?.sidebarFolders)) {
              reconcileSidebarFolderTreeAndSelects(scope, payload.sidebarFolders);
            } else if (movedFolderIds.length > 0) {
              relocateSidebarFolderItems(scope, new Set(movedFolderIds), targetFolderId);
              updateFolderSelectParents(scope, new Set(movedFolderIds), targetFolderId);
            }
            updateSidebarFolderCounts(scope, payload?.folderCounts);
          }
          const movedCount = Number(payload?.movedCount ?? 0);
          const destName = payload?.folderName || 'folder';
          const movedWord = folderIds.length === 0 ? 'files' : projectIds.length === 0 ? 'folders' : 'items';
          showWorkspaceFeedback(
            scope,
            movedCount > 0 ? `Moved ${movedCount} ${movedWord} to ${destName}.` : `Already in ${destName}.`,
            'success',
          );
        },
      });
      return;
    }

    if (action === 'delete-forever') {
      if (!modalApi) return;
      modalApi.openModal('confirm-danger', {
        dangerTitle: `Delete ${totalCount} files permanently?`,
        dangerCopy: `All ${totalCount} selected trashed item(s) — including any nested folders, pages, and unused assets — will be permanently deleted and cannot be undone.`,
        dangerLabel: `Delete Forever ${totalCount} files`,
        onConfirm: async () => {
          if (batchBusy) return { ok: false, error: 'Another action is already in progress.' };
          setBatchBusy(true, 'Deleting...');
          try {
            const result = await postBatchAction(
              '/api/trash/delete',
              { projectIds, folderIds },
              'Could not permanently delete selected items.',
            );
            if (!result.ok) return { ok: false, error: result.error };
            const payload = result.data;
            removeItemsFromContentDom(
              payload.deletedProjectIds || projectIds,
              payload.deletedFolderIds || folderIds,
            );
            if (Array.isArray(payload.sidebarFolders)) {
              reconcileSidebarFolderTreeAndSelects(scope, payload.sidebarFolders);
            }
            updateSidebarFolderCounts(scope, payload.folderCounts);
            updateTrashNavBadge(scope, payload.trashedCountTotal);
            const count = Number(payload.deletedCount ?? totalCount);
            showWorkspaceFeedback(scope, `Permanently deleted ${count} files.`, 'success');
            return { ok: true };
          } catch {
            const msg = 'Network error while permanently deleting selected items.';
            showWorkspaceFeedback(scope, msg, 'error');
            return { ok: false, error: msg };
          } finally {
            setBatchBusy(false);
          }
        },
      });
      return;
    }

    const busyLabels = {
      duplicate: 'Duplicating...',
      trash: 'Moving to Trash...',
      restore: 'Restoring...',
    };
    setBatchBusy(true, busyLabels[action] || 'Working...');
    try {
      if (action === 'duplicate') {
        const result = await postBatchAction(
          '/api/projects/duplicate',
          { projectIds, folderIds },
          'Could not duplicate selected items.',
        );
        if (!result.ok) return;
        const payload = result.data;
        insertDuplicatedItemsToDom(scope, payload);
        if (Array.isArray(payload.sidebarFolders)) {
          reconcileSidebarFolderTreeAndSelects(scope, payload.sidebarFolders);
        }
        updateSidebarFolderCounts(scope, payload.folderCounts);
        syncExplorerVisibility(scope);
        selectionApi?.clear?.();
        selectionApi?.sync?.();
        const dupCount = Number(payload.duplicatedCount ?? totalCount);
        showWorkspaceFeedback(scope, `Duplicated ${dupCount} files.`, 'success');
      } else if (action === 'trash') {
        const result = await postBatchAction(
          '/api/projects/trash',
          { projectIds, folderIds },
          'Could not move selected items to Trash.',
        );
        if (!result.ok) return;
        const payload = result.data;
        removeItemsFromContentDom(
          payload.trashedProjectIds || projectIds,
          payload.trashedFolderIds || folderIds,
        );
        if (Array.isArray(payload.sidebarFolders)) {
          reconcileSidebarFolderTreeAndSelects(scope, payload.sidebarFolders);
        } else {
          removeSidebarFoldersByIds(scope, payload.trashedFolderIds || folderIds);
        }
        updateSidebarFolderCounts(scope, payload.folderCounts);
        updateTrashNavBadge(scope, payload.trashedCountTotal);
        const trashedCount = Number(payload.trashedCount ?? totalCount);
        showWorkspaceFeedback(scope, `Moved ${trashedCount} files to Trash.`, 'success');
      } else if (action === 'restore') {
        const result = await postBatchAction(
          '/api/trash/restore',
          { projectIds, folderIds },
          'Could not restore selected items.',
        );
        if (!result.ok) return;
        const payload = result.data;
        removeItemsFromContentDom(
          payload.restoredProjectIds || projectIds,
          payload.restoredFolderIds || folderIds,
        );
        if (Array.isArray(payload.sidebarFolders)) {
          reconcileSidebarFolderTreeAndSelects(scope, payload.sidebarFolders);
        }
        updateSidebarFolderCounts(scope, payload.folderCounts);
        updateTrashNavBadge(scope, payload.trashedCountTotal);
        const restoredCount = Number(payload.restoredCount ?? totalCount);
        showWorkspaceFeedback(scope, `Restored ${restoredCount} files from Trash.`, 'success');
      }
    } catch {
      showWorkspaceFeedback(scope, 'Network error while updating selected items.', 'error');
    } finally {
      setBatchBusy(false);
    }
  }

  on(document, 'contextmenu', (event) => {
    const target = event.target?.closest?.('[data-context-type]');
    if (!target) {
      closeAll({ restoreFocus: false });
      return;
    }
    const type = target.dataset.contextType;
    if (type !== 'project' && type !== 'folder') return;
    event.preventDefault();

    const insideContent = contentEl ? contentEl.contains(target) : true;
    const isSelectableTarget = insideContent && selectionApi?.enabled && target.dataset.selectable === '1';

    if (isSelectableTarget) {
      if (!selectionApi.isSelected(target)) {
        selectionApi.selectOnly(target);
      } else if (selectionApi.getCount() > 1 && openMenuForSelection(target, event.clientX, event.clientY, { focusFirst: false })) {
        return;
      }
    }

    openMenuForTarget(target, event.clientX, event.clientY, { focusFirst: false });
  });

  on(document, 'pointerdown', (event) => {
    if (!activeMenu) return;
    if (activeMenu.contains(event.target)) return;
    closeAll({ restoreFocus: false });
  }, true);

  on(document, 'hf-fig:overlay-close-all', (event) => {
    if (event.detail?.source === 'workspace-context-menu') return;
    closeAll({ restoreFocus: false });
  });

  if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
    on(window, 'resize', () => {
      closeAll({ restoreFocus: false });
    });

    on(window, 'scroll', () => {
      closeAll({ restoreFocus: false });
    }, true);
  }

  on(document, 'keydown', (event) => {
    if (activeMenu) {
      const items = getFocusableItems(activeMenu);
      const currentIdx = items.indexOf(document.activeElement);
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        closeAll({ restoreFocus: true });
      } else if (event.key === 'Tab') {
        closeAll({ restoreFocus: false });
      } else if (event.key === 'ArrowDown' && items.length > 0) {
        event.preventDefault();
        items[currentIdx < 0 ? 0 : (currentIdx + 1) % items.length].focus();
      } else if (event.key === 'ArrowUp' && items.length > 0) {
        event.preventDefault();
        items[currentIdx <= 0 ? items.length - 1 : currentIdx - 1].focus();
      } else if (event.key === 'Home' && items.length > 0) {
        event.preventDefault();
        items[0].focus();
      } else if (event.key === 'End' && items.length > 0) {
        event.preventDefault();
        items[items.length - 1].focus();
      }
      return;
    }

    // Keyboard context menu shortcut (Shift+F10 or ContextMenu key) on focused card/row/folder
    const focused = document.activeElement?.closest?.('[data-context-type]');
    if (!focused) return;
    if (event.key === 'ContextMenu' || (event.key === 'F10' && event.shiftKey)) {
      event.preventDefault();
      const rect = focused.getBoundingClientRect();
      const isSelected = Boolean(selectionApi?.enabled && selectionApi.isSelected(focused));
      if (isSelected && selectionApi.getCount() > 1 && openMenuForSelection(focused, rect.left + 20, rect.top + 20, { focusFirst: true })) {
        return;
      }
      openMenuForTarget(focused, rect.left + 20, rect.top + 20, { focusFirst: true });
    } else if (event.key === 'Enter' && focused === document.activeElement && focused.dataset.contextType === 'project') {
      if (focused.dataset.selectable === '1') return;
      if (focused.dataset.projectTrashed !== '1' && focused.dataset.projectHref) {
        window.location.href = focused.dataset.projectHref;
      }
    }
  });

  function handleMenuClick(menuEl, event) {
    const multiBtn = event.target.closest?.('[data-ctx-multi-action]');
    if (multiBtn && activeMultiBatch) {
      event.preventDefault();
      const action = multiBtn.dataset.ctxMultiAction;
      const batch = activeMultiBatch;
      closeAll({ restoreFocus: false });
      executeMultiAction(action, batch);
      return;
    }

    const modalBtn = event.target.closest?.('[data-ctx-modal]');
    if (modalBtn && activePayload) {
      event.preventDefault();
      const modalName = modalBtn.dataset.ctxModal;
      const payload = activePayload;
      closeAll({ restoreFocus: false });
      if (!modalApi) return;

      if (modalName === 'rename-project') {
        modalApi.openModal('rename-project', payload);
      } else if (modalName === 'move-project') {
        modalApi.openModal('move-project', payload);
      } else if (modalName === 'rename-folder') {
        modalApi.openModal('rename-folder', payload);
      } else if (modalName === 'move-folder') {
        modalApi.openModal('move-folder', payload);
      } else if (modalName === 'confirm-danger') {
        if (payload.type === 'project') {
          modalApi.openModal('confirm-danger', {
            dangerAction: `/files/project/${encodeURIComponent(payload.projectId || payload.projectSlug)}/delete`,
            dangerTitle: 'Delete Permanently?',
            dangerCopy: `Project '${payload.projectTitle}' and its pages will be permanently deleted.`,
            dangerLabel: 'Delete Forever',
          });
        } else {
          modalApi.openModal('confirm-danger', {
            dangerAction: `/files/folder/${encodeURIComponent(payload.folderId)}/delete`,
            dangerTitle: 'Delete Folder Permanently?',
            dangerCopy: 'Delete this folder and all its contents permanently? This action cannot be undone.',
            dangerLabel: 'Delete Forever',
          });
        }
      }
      return;
    }

    const link = event.target.closest?.('a[role="menuitem"]');
    if (link) {
      closeAll({ restoreFocus: false });
    }
  }

  function handleMenuSubmit(event) {
    const formEl = event?.target;
    if (event?.defaultPrevented || (typeof formEl?.checkValidity === 'function' && !formEl.checkValidity())) {
      resetFormSubmitting();
      return;
    }
    if (formSubmitting) {
      event.preventDefault();
      return;
    }
    formSubmitting = true;
    try {
      formEl?.setAttribute?.('aria-busy', 'true');
      const submitBtn = formEl?.querySelector?.('button[type="submit"]');
      setButtonBusy(submitBtn, true);
      if (formSubmittingTimer) clearTimeout(formSubmittingTimer);
      formSubmittingTimer = setTimeout(() => {
        resetFormSubmitting();
      }, 15000);
    } catch {
      resetFormSubmitting();
    }
  }

  if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
    on(window, 'pageshow', () => {
      resetFormSubmitting();
    });
  }

  if (projectMenu) {
    on(projectMenu, 'click', (event) => handleMenuClick(projectMenu, event));
    on(projectMenu, 'submit', handleMenuSubmit);
    on(projectMenu, 'invalid', resetFormSubmitting, true);
  }
  if (folderMenu) {
    on(folderMenu, 'click', (event) => handleMenuClick(folderMenu, event));
    on(folderMenu, 'submit', handleMenuSubmit);
    on(folderMenu, 'invalid', resetFormSubmitting, true);
  }
  if (multiMenu) {
    on(multiMenu, 'click', (event) => handleMenuClick(multiMenu, event));
  }

  return {
    openMenuForTarget,
    openMenuForSelection,
    closeAll,
    isOpen: () => Boolean(activeMenu),
    destroy() {
      closeAll({ restoreFocus: false });
      for (const off of listeners) off();
    },
  };
}

const WORKSPACE_LAYOUT_STORAGE_KEY = 'hf-fig:workspace-layout';
const WORKSPACE_LAYOUT_SESSION_SYNC_KEY = 'hf-fig:workspace-layout-synced';

function normalizeClientLayout(value) {
  return value === 'list' ? 'list' : value === 'grid' ? 'grid' : '';
}

function readStoredWorkspaceLayout(win) {
  try {
    return normalizeClientLayout(win?.localStorage?.getItem?.(WORKSPACE_LAYOUT_STORAGE_KEY) || '');
  } catch {
    return '';
  }
}

function writeStoredWorkspaceLayout(win, layout) {
  const normalized = normalizeClientLayout(layout);
  if (!normalized) return;
  try {
    win?.localStorage?.setItem?.(WORKSPACE_LAYOUT_STORAGE_KEY, normalized);
  } catch {
    // Ignore storage errors
  }
}

export function initWorkspaceLayoutPersistence({
  scope = typeof document !== 'undefined' ? document : null,
  fetchImpl = null,
  windowObj = typeof window !== 'undefined' ? window : null,
} = {}) {
  if (!scope) {
    return { destroy() {} };
  }

  const win = windowObj;
  const resolveFetch = () => fetchImpl || (typeof globalThis.fetch === 'function' ? globalThis.fetch : null);
  const contentEl = scope.querySelector?.('.ws-content');
  const layoutButtons = Array.from(scope.querySelectorAll?.('[data-ws-layout-option]') || []);
  const listeners = [];

  function on(target, type, handler, opts) {
    if (!target || typeof target.addEventListener !== 'function') return;
    target.addEventListener(type, handler, opts);
    listeners.push(() => target.removeEventListener(type, handler, opts));
  }

  async function persistLayoutToServer(layout, { keepalive = false } = {}) {
    const normalized = normalizeClientLayout(layout);
    const doFetch = resolveFetch();
    if (!normalized || typeof doFetch !== 'function') return false;
    const csrfToken = readCsrfToken(scope);
    try {
      const headers = { 'Content-Type': 'application/json' };
      if (csrfToken) {
        headers['X-CSRF-Token'] = csrfToken;
      }
      const res = await doFetch('/api/workspace/layout', {
        method: 'POST',
        credentials: 'same-origin',
        headers,
        body: JSON.stringify({ layout: normalized }),
        keepalive,
      });
      return Boolean(res?.ok);
    } catch {
      return false;
    }
  }

  for (const btn of layoutButtons) {
    on(btn, 'click', async (event) => {
      if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) {
        return;
      }
      const nextLayout = normalizeClientLayout(btn.dataset?.wsLayoutOption || '');
      if (!nextLayout) return;

      event.preventDefault();
      if (btn.dataset.wsLayoutPending === '1') return;
      btn.dataset.wsLayoutPending = '1';

      writeStoredWorkspaceLayout(win, nextLayout);
      try {
        await persistLayoutToServer(nextLayout);
      } finally {
        delete btn.dataset.wsLayoutPending;
      }

      const targetHref = btn.getAttribute?.('href') || btn.href || '';
      if (targetHref && win?.location) {
        win.location.href = targetHref;
      }
    });
  }

  const getUrlLayout = () => {
    try {
      const params = new URLSearchParams(win?.location?.search || '');
      return normalizeClientLayout(params.get('layout') || '');
    } catch {
      return '';
    }
  };

  const urlLayout = getUrlLayout();
  const renderedLayout = normalizeClientLayout(
    contentEl?.dataset?.wsDisplayMode
    || (contentEl?.querySelector?.('[data-ws-project-list]') ? 'list' : contentEl ? 'grid' : ''),
  );
  const savedCookieLayout = normalizeClientLayout(contentEl?.dataset?.wsSavedLayout || '');

  if (urlLayout) {
    writeStoredWorkspaceLayout(win, urlLayout);
    if (savedCookieLayout !== urlLayout) {
      persistLayoutToServer(urlLayout, { keepalive: true });
    }
  } else if (savedCookieLayout) {
    writeStoredWorkspaceLayout(win, savedCookieLayout);
  } else if (renderedLayout) {
    const storedLayout = readStoredWorkspaceLayout(win);
    if (storedLayout && storedLayout !== renderedLayout && win?.location) {
      let alreadySynced = false;
      try {
        alreadySynced = win.sessionStorage?.getItem?.(WORKSPACE_LAYOUT_SESSION_SYNC_KEY) === '1';
        if (!alreadySynced) {
          win.sessionStorage?.setItem?.(WORKSPACE_LAYOUT_SESSION_SYNC_KEY, '1');
        }
      } catch {
        alreadySynced = false;
      }
      if (!alreadySynced) {
        persistLayoutToServer(storedLayout).then((ok) => {
          if (ok && win?.location?.reload) {
            win.location.reload();
          }
        });
      }
    }
  }

  if (win) {
    on(win, 'pageshow', (event) => {
      if (!event?.persisted) return;
      if (getUrlLayout()) return;
      const storedLayout = readStoredWorkspaceLayout(win);
      if (storedLayout && renderedLayout && storedLayout !== renderedLayout && typeof win.location?.reload === 'function') {
        win.location.reload();
      }
    });
  }

  return {
    persistLayoutToServer,
    destroy() {
      for (const off of listeners) off();
    },
  };
}

export { initWorkspaceModals };

function initProjectCardClickNavigation() {
  document.addEventListener('click', (event) => {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    if (event.target.closest('a, button, input, select, form, [data-ws-context-menu]')) return;

    const card = event.target.closest('.ws-project-card, .ws-project-row');
    if (!card || card.dataset.projectTrashed === '1') return;
    if (card.closest('.ws-content[data-ws-multiselect="1"]')) return;
    const href = card.dataset.projectHref;
    if (href) {
      window.location.href = href;
    }
  });
}

export function initProjectThumbnailFallbacks(scope = document) {
  if (!scope || typeof scope.addEventListener !== 'function') return;
  const applyFallback = (target) => {
    if (!target || !target.classList || !target.classList.contains('ws-project-thumb-img')) return;
    target.hidden = true;
    const thumbWrap = target.closest?.('.ws-project-thumb');
    if (thumbWrap) {
      thumbWrap.classList.add('has-thumb-fallback');
    }
  };
  if (typeof scope.querySelectorAll === 'function') {
    for (const img of scope.querySelectorAll('.ws-project-thumb-img')) {
      if (img && img.complete && img.naturalWidth === 0) {
        applyFallback(img);
      }
    }
  }
  scope.addEventListener(
    'error',
    (event) => {
      applyFallback(event?.target);
    },
    true,
  );
}

function openRenameModalForElement(modalApi, el) {
  if (!modalApi || !el?.dataset) return;
  const type = el.dataset.contextType;
  if (type === 'project') {
    modalApi.openModal('rename-project', {
      projectId: el.dataset.projectId || '',
      projectSlug: el.dataset.projectSlug || '',
      projectTitle: el.dataset.projectTitle || '',
    });
  } else if (type === 'folder') {
    modalApi.openModal('rename-folder', {
      folderId: el.dataset.folderId || '',
      folderName: el.dataset.folderName || '',
    });
  }
}

export { createProjectCardElement };

if (typeof document !== 'undefined') {
  document.addEventListener('DOMContentLoaded', () => {
    initProjectThumbnailFallbacks(document);
    initCreateProjectGuards();
    initAutoSubmitSelects();
    initWorkspaceLayoutPersistence();
    const modalApi = initWorkspaceModals();
    let contextMenuApi = null;
    let dragApi = null;
    const selectionApi = initWorkspaceSelection({
      hasBlockingOverlay: () => Boolean(
        dragApi?.isDragging?.()
        || contextMenuApi?.isOpen?.()
        || document.querySelector('.site-modal-backdrop:not([hidden])'),
      ),
      onRequestRename: (el) => openRenameModalForElement(modalApi, el),
    });
    dragApi = initWorkspaceDragAndDrop({ selectionApi });
    contextMenuApi = initWorkspaceContextMenus({ modalApi, selectionApi, dragApi });
    initProjectCardClickNavigation();
  });
}
