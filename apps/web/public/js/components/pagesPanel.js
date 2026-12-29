import { initSidebarSearch } from './sidebarSearch.js';

const SVG_NS = 'http://www.w3.org/2000/svg';

function createPageIcon() {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('class', 'icon icon-sm page-row-icon');
  svg.setAttribute('aria-hidden', 'true');
  const use = document.createElementNS(SVG_NS, 'use');
  use.setAttribute('href', '#ico-page');
  svg.appendChild(use);
  return svg;
}

function buildPageRowElement(page, isActive, draggable) {
  const row = document.createElement('div');
  row.setAttribute('role', 'button');
  row.setAttribute('tabindex', '0');
  row.className = `page-row${isActive ? ' is-active' : ''}`;
  row.dataset.pageId = page.id;
  row.setAttribute('aria-current', isActive ? 'page' : 'false');
  row.draggable = Boolean(draggable);

  const main = document.createElement('span');
  main.className = 'page-row-main';
  main.appendChild(createPageIcon());

  const label = document.createElement('span');
  label.className = 'page-row-label';
  label.textContent = page.name;
  main.appendChild(label);

  row.appendChild(main);
  return row;
}

function computePageDropZone(row, clientY) {
  const rect = typeof row.getBoundingClientRect === 'function'
    ? row.getBoundingClientRect()
    : { top: 0, height: 28 };
  const height = rect.height || 28;
  const ratio = Math.max(0, Math.min(1, (clientY - rect.top) / height));
  return ratio < 0.5 ? 'before' : 'after';
}

function getEventTarget(event) {
  if (!event || !event.target) return null;
  if (typeof Element !== 'undefined') {
    return event.target instanceof Element ? event.target : null;
  }
  return typeof event.target === 'object' ? event.target : null;
}

export function commitPendingEditorSessions(state) {
  if (!state) return;
  if (state.textEditor?.isEditing?.()) {
    state.textEditor.commitEdit();
  }
  if (state.penDraftApi?.isActive?.()) {
    if (state.penDraftApi.hasValidGeometry?.()) {
      state.penDraftApi.commit({ switchToMove: false });
    } else {
      state.penDraftApi.cancel();
    }
  }
}

/**
 * Interactive Stage 14.2 Pages controller:
 * - Add Page
 * - Inline Rename (double-click or Page context menu)
 * - Live Search Pages (preserves engine order & active page; disables DnD while filtering)
 * - Duplicate Page
 * - Delete Page (blocks last remaining page + safe cross-page Component detach confirmation)
 * - Drag-and-drop Reorder Pages (with Undo/Redo + autosave)
 * - Safe active page switching (commits pending text/pen sessions on outgoing page first)
 */
export function initPagesPanel({
  state,
  bus,
  pageOps = null,
  layersApi = null,
  searchOps = null,
  getActivePage,
  getPages,
} = {}) {
  const pagesListEl = document.querySelector('[data-pages-list]');
  const searchToggleBtn = document.querySelector('[data-action="toggle-page-search"]');
  const addPageBtn = document.querySelector('[data-action="add-page"]');

  let renamingPageId = null;
  let activeRenameCleanup = null;
  let dragState = null;
  let isEmittingPageChange = false;
  let sidebarSearch = null;

  function isSearchModeActive() {
    return Boolean(sidebarSearch?.isOpen?.());
  }

  function getRows() {
    return pagesListEl ? Array.from(pagesListEl.querySelectorAll('[data-page-id]')) : [];
  }

  function getRowById(pageId) {
    if (!pageId) return null;
    return getRows().find((row) => row.dataset.pageId === pageId) || null;
  }

  function clearDropIndicators() {
    for (const row of getRows()) {
      row.classList.remove('is-dragging', 'is-drop-before', 'is-drop-after');
    }
  }

  function emitPageChanged(page, extra = {}) {
    isEmittingPageChange = true;
    try {
      bus.emit('page:changed', { page, ...extra });
    } finally {
      isEmittingPageChange = false;
    }
  }

  function syncPages({ rebuildIfChanged = true } = {}) {
    if (!pagesListEl || !state?.engine) return;
    const pages = getPages(state);
    const activePage = getActivePage(state);
    const activePageId = activePage?.id || null;

    const currentRows = getRows();
    const needsRebuild = rebuildIfChanged && !renamingPageId && (
      currentRows.length !== pages.length
      || currentRows.some((r, idx) => r.dataset.pageId !== pages[idx]?.id)
    );

    if (needsRebuild) {
      const frag = typeof document.createDocumentFragment === 'function'
        ? document.createDocumentFragment()
        : null;
      pagesListEl.replaceChildren();
      for (const page of pages) {
        const row = buildPageRowElement(page, page.id === activePageId, true);
        if (frag) frag.appendChild(row);
        else pagesListEl.appendChild(row);
      }
      if (frag) pagesListEl.appendChild(frag);
    }

    const isRo = Boolean(state.isReadOnly || state.activeBottomMode === 'dev');
    for (const row of getRows()) {
      const pid = row.dataset.pageId;
      const page = pages.find((p) => p.id === pid);
      const isActive = pid === activePageId;
      row.classList.toggle('is-active', isActive);
      row.setAttribute('aria-current', isActive ? 'page' : 'false');
      row.draggable = !isRo && renamingPageId !== pid;

      if (page) {
        const labelEl = row.querySelector('.page-row-label');
        if (labelEl && renamingPageId !== pid && labelEl.textContent !== page.name) {
          labelEl.textContent = page.name;
        }
        row.hidden = false;
      } else {
        row.hidden = true;
      }
    }

    if (addPageBtn) {
      const disableAdd = isRo && !isSearchModeActive();
      addPageBtn.disabled = disableAdd;
      addPageBtn.setAttribute('aria-disabled', String(disableAdd));
    }
  }

  function switchToPage(pageId) {
    if (!pageId || !state?.engine) return false;
    const pages = getPages(state);
    const targetPage = pages.find((p) => p.id === pageId);
    if (!targetPage) return false;

    const currentActivePage = getActivePage(state);
    if (currentActivePage?.id === targetPage.id) return false;

    if (activeRenameCleanup) {
      activeRenameCleanup(true);
    }
    commitPendingEditorSessions(state);

    state.engine.setActivePage(state.documentId, targetPage.id);
    if (state.selectionEngine) {
      state.selectionEngine.handlePageChange();
    } else {
      state.selectedLayerId = null;
    }

    syncPages();
    layersApi?.renderTree?.();
    emitPageChanged(state.engine.getPage(targetPage.id), { reason: 'switch' });
    return true;
  }

  function addPage() {
    if (state.isReadOnly || state.activeBottomMode === 'dev' || !state?.engine) return null;
    if (activeRenameCleanup) activeRenameCleanup(true);
    commitPendingEditorSessions(state);

    let created = null;
    if (pageOps?.createPageWithHistory) {
      const res = pageOps.createPageWithHistory({
        documentEngine: state.engine,
        documentId: state.documentId,
        setActive: true,
        historyManager: state.historyManager,
        selectionEngine: state.selectionEngine,
      });
      created = res.page;
    } else {
      created = state.engine.createPage(state.documentId, { setActive: true });
      state.selectionEngine?.handlePageChange?.();
    }

    syncPages();
    layersApi?.renderTree?.();
    emitPageChanged(created, { reason: 'add' });
    return created;
  }

  function startRename(pageId) {
    if (state.isReadOnly || state.activeBottomMode === 'dev') return false;
    const targetId = pageId || getActivePage(state)?.id;
    if (!targetId || !state?.engine) return false;
    const page = state.engine.getPage(targetId);
    if (!page) return false;

    if (activeRenameCleanup) {
      activeRenameCleanup(false);
    }

    const row = getRowById(targetId);
    if (!row) return false;
    const mainEl = row.querySelector('.page-row-main');
    const labelEl = row.querySelector('.page-row-label');
    if (!mainEl || !labelEl) return false;

    renamingPageId = targetId;
    row.draggable = false;
    row.classList.add('is-renaming');

    const input = document.createElement('input');
    input.type = 'text';
    input.className = 'page-rename-input';
    input.value = page.name;
    input.setAttribute('aria-label', `Rename page ${page.name}`);

    labelEl.hidden = true;
    mainEl.appendChild(input);

    let finished = false;
    const finish = (shouldSave, { restoreFocus = false } = {}) => {
      if (finished) return;
      finished = true;
      renamingPageId = null;
      activeRenameCleanup = null;

      const rawValue = input.value;
      input.removeEventListener('keydown', onInputKeyDown);
      input.removeEventListener('blur', onInputBlur);
      input.removeEventListener('click', onInputClick);
      input.remove();

      labelEl.hidden = false;
      row.classList.remove('is-renaming');

      if (shouldSave) {
        const check = pageOps?.validatePageName
          ? pageOps.validatePageName(rawValue)
          : { valid: rawValue.trim().length > 0, name: rawValue.trim(), reason: 'Page name cannot be empty' };
        if (!check.valid) {
          bus.emit('toast:show', { message: check.reason });
        } else if (check.name !== page.name) {
          let updated = null;
          if (pageOps?.renamePageWithHistory) {
            const res = pageOps.renamePageWithHistory({
              documentEngine: state.engine,
              pageId: targetId,
              name: check.name,
              historyManager: state.historyManager,
            });
            updated = res.page;
          } else {
            updated = state.engine.renamePage(targetId, check.name);
          }
          if (updated) {
            labelEl.textContent = updated.name;
            bus.emit('page:renamed', { pageId: targetId, name: updated.name, page: updated });
          }
        }
      }

      syncPages({ rebuildIfChanged: false });
      if (restoreFocus && typeof row.focus === 'function') {
        row.focus();
      }
    };

    const onInputClick = (e) => e.stopPropagation();
    const onInputKeyDown = (event) => {
      if (event.key === 'Enter') {
        event.preventDefault();
        event.stopPropagation();
        finish(true, { restoreFocus: true });
      } else if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        finish(false, { restoreFocus: true });
      }
    };
    const onInputBlur = () => finish(true, { restoreFocus: false });

    activeRenameCleanup = (commit) => finish(commit, { restoreFocus: false });

    input.addEventListener('click', onInputClick);
    input.addEventListener('keydown', onInputKeyDown);
    input.addEventListener('blur', onInputBlur);
    input.focus?.();
    input.select?.();
    return true;
  }

  function duplicatePage(pageId) {
    if (state.isReadOnly || state.activeBottomMode === 'dev') return null;
    const targetId = pageId || getActivePage(state)?.id;
    if (!targetId || !state?.engine) return null;
    if (activeRenameCleanup) activeRenameCleanup(true);
    commitPendingEditorSessions(state);

    try {
      let duplicated = null;
      if (pageOps?.duplicatePageWithHistory) {
        const res = pageOps.duplicatePageWithHistory({
          documentEngine: state.engine,
          documentId: state.documentId,
          pageId: targetId,
          setActive: true,
          historyManager: state.historyManager,
          selectionEngine: state.selectionEngine,
        });
        duplicated = res.page;
      } else {
        duplicated = state.engine.duplicatePage(targetId, { setActive: true });
        state.selectionEngine?.handlePageChange?.();
      }

      syncPages();
      layersApi?.renderTree?.();
      emitPageChanged(duplicated, { reason: 'duplicate' });
      return duplicated;
    } catch (err) {
      bus.emit('toast:show', { message: err?.message || 'Unable to duplicate page.' });
      return null;
    }
  }

  function executeSafePageDelete(pageId, mode = 'reject') {
    try {
      let result = null;
      if (pageOps?.deletePageSafely) {
        result = pageOps.deletePageSafely({
          documentEngine: state.engine,
          documentId: state.documentId,
          pageId,
          mode,
          historyManager: state.historyManager,
          selectionEngine: state.selectionEngine,
        });
      } else {
        const doc = state.engine.getDocument(state.documentId);
        if (!doc || doc.pageIds.length <= 1) {
          bus.emit('toast:show', { message: 'Cannot delete the last remaining page.' });
          return false;
        }
        state.engine.deletePage(pageId);
        state.selectionEngine?.handlePageChange?.();
        result = { deleted: true, deletedPageId: pageId };
      }

      if (!result?.deleted) return false;
      syncPages();
      layersApi?.renderTree?.();
      emitPageChanged(getActivePage(state), { reason: 'delete', deletedPageId: pageId });

      if (result.detachedCount > 0) {
        bus.emit('toast:show', {
          message: `Detached ${result.detachedCount} instance${result.detachedCount === 1 ? '' : 's'} & deleted page`,
        });
      } else {
        bus.emit('toast:show', { message: 'Page deleted' });
      }
      return true;
    } catch (err) {
      bus.emit('toast:show', { message: err?.message || 'Unable to delete page.' });
      return false;
    }
  }

  function requestDeletePage(pageId) {
    if (state.isReadOnly || state.activeBottomMode === 'dev') return false;
    const targetId = pageId || getActivePage(state)?.id;
    if (!targetId || !state?.engine) return false;
    if (activeRenameCleanup) activeRenameCleanup(false);

    const inspection = pageOps?.inspectPageDeletionImpact
      ? pageOps.inspectPageDeletionImpact({
          documentEngine: state.engine,
          documentId: state.documentId,
          pageId: targetId,
        })
      : {
          exists: Boolean(state.engine.getPage(targetId)),
          page: state.engine.getPage(targetId),
          canDelete: (getPages(state).length > 1),
          cannotDeleteReason: 'Cannot delete the last remaining page.',
          hasExternalInstances: false,
          componentImpact: { externalInstances: [], deletedComponents: [] },
        };

    if (!inspection.exists) return false;
    if (!inspection.canDelete) {
      bus.emit('toast:show', { message: inspection.cannotDeleteReason || 'Cannot delete the last remaining page.' });
      return false;
    }

    commitPendingEditorSessions(state);

    if (inspection.hasExternalInstances) {
      const instCount = inspection.componentImpact.externalInstances.length;
      const compCount = inspection.componentImpact.deletedComponents.length;
      bus.emit('modal:confirm', {
        title: `Delete "${inspection.page.name}"?`,
        message: `${compCount === 1 ? `Main Component "${inspection.componentImpact.deletedComponents[0].name}"` : `${compCount} Main Components`} on this page ${compCount === 1 ? 'is' : 'are'} used by ${instCount} instance${instCount === 1 ? '' : 's'} on other pages. Deleting this page will detach those instances cleanly while preserving their appearance.`,
        confirmLabel: 'Detach Instances & Delete',
        cancelLabel: 'Cancel',
        tone: 'danger',
        onConfirm() {
          executeSafePageDelete(targetId, 'detach');
        },
        onCancel() {},
      });
      return true;
    }

    bus.emit('modal:confirm', {
      title: `Delete "${inspection.page.name}"?`,
      message: `This will remove "${inspection.page.name}" and ${inspection.pageNodeCount === 0 ? 'its empty canvas' : `all ${inspection.pageNodeCount} layer${inspection.pageNodeCount === 1 ? '' : 's'} on it`}.`,
      confirmLabel: 'Delete Page',
      cancelLabel: 'Cancel',
      tone: 'danger',
      onConfirm() {
        executeSafePageDelete(targetId, 'reject');
      },
      onCancel() {},
    });
    return true;
  }

  function onPagesClick(event) {
    const targetEl = getEventTarget(event);
    if (targetEl?.classList?.contains('page-rename-input')) return;
    const row = targetEl?.closest?.('[data-page-id]');
    if (!row) return;
    switchToPage(row.dataset.pageId);
  }

  function onPagesDblClick(event) {
    if (state.isReadOnly || state.activeBottomMode === 'dev') return;
    const targetEl = getEventTarget(event);
    const row = targetEl?.closest?.('[data-page-id]');
    if (!row) return;
    event.preventDefault();
    startRename(row.dataset.pageId);
  }

  function onPagesKeyDown(event) {
    if (renamingPageId) return;
    const targetEl = getEventTarget(event);
    const row = targetEl?.closest?.('[data-page-id]');
    if (!row || targetEl.tagName === 'INPUT') return;
    const pageId = row.dataset.pageId;
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      switchToPage(pageId);
    } else if (event.key === 'F2' && !state.isReadOnly && state.activeBottomMode !== 'dev') {
      event.preventDefault();
      event.stopPropagation();
      startRename(pageId);
    }
  }

  function onDragStart(event) {
    if (state.isReadOnly || state.activeBottomMode === 'dev' || renamingPageId || isSearchModeActive()) {
      event.preventDefault();
      return;
    }
    const targetEl = getEventTarget(event);
    const row = targetEl?.closest?.('[data-page-id]');
    if (!row || !row.dataset.pageId) return;

    dragState = {
      draggedId: row.dataset.pageId,
      targetId: null,
      zone: null,
    };
    row.classList.add('is-dragging');
    if (event.dataTransfer) {
      event.dataTransfer.effectAllowed = 'move';
      event.dataTransfer.setData('text/plain', row.dataset.pageId);
    }
  }

  function onDragOver(event) {
    if (!dragState || isSearchModeActive()) return;
    const targetEl = getEventTarget(event);
    const row = targetEl?.closest?.('[data-page-id]');
    if (!row || row.dataset.pageId === dragState.draggedId) return;

    event.preventDefault();
    if (event.dataTransfer) event.dataTransfer.dropEffect = 'move';

    const zone = computePageDropZone(row, event.clientY);
    dragState.targetId = row.dataset.pageId;
    dragState.zone = zone;

    clearDropIndicators();
    const draggedRow = getRowById(dragState.draggedId);
    if (draggedRow) draggedRow.classList.add('is-dragging');
    row.classList.add(zone === 'before' ? 'is-drop-before' : 'is-drop-after');
  }

  function onDrop(event) {
    if (!dragState) return;
    event.preventDefault();
    const { draggedId, targetId, zone } = dragState;
    dragState = null;
    clearDropIndicators();

    if (state.isReadOnly || state.activeBottomMode === 'dev' || isSearchModeActive() || !draggedId || !targetId || draggedId === targetId) return;
    const doc = state.engine.getDocument(state.documentId);
    if (!doc) return;

    const remaining = doc.pageIds.filter((pid) => pid !== draggedId);
    const targetIndex = remaining.indexOf(targetId);
    if (targetIndex === -1) return;
    const insertIndex = zone === 'after' ? targetIndex + 1 : targetIndex;
    remaining.splice(insertIndex, 0, draggedId);

    commitPendingEditorSessions(state);
    if (pageOps?.reorderPagesWithHistory) {
      pageOps.reorderPagesWithHistory({
        documentEngine: state.engine,
        documentId: state.documentId,
        orderedPageIds: remaining,
        historyManager: state.historyManager,
      });
    } else {
      state.engine.reorderPages(state.documentId, remaining);
    }

    syncPages();
    bus.emit('pages:reordered', { pageIds: remaining });
  }

  function onDragEnd() {
    dragState = null;
    clearDropIndicators();
  }

  sidebarSearch = initSidebarSearch({
    state,
    bus,
    pagesApi: { switchToPage },
    layersApi,
    searchOps,
    getActivePage,
    commitPendingSessions: commitPendingEditorSessions,
  });

  function onSearchToggleClick(event) {
    if (!sidebarSearch.isOpen()) {
      sidebarSearch.open({ focusInput: true });
      if (addPageBtn && (state.isReadOnly || state.activeBottomMode === 'dev')) {
        addPageBtn.disabled = false;
        addPageBtn.setAttribute('aria-disabled', 'false');
      }
    } else {
      event?.stopPropagation?.();
      sidebarSearch.toggleFilterMenu({ focusActive: event?.detail === 0 });
    }
  }

  function onAddOrCloseClick() {
    if (sidebarSearch.isOpen()) {
      sidebarSearch.close({ restoreFocus: true });
      if (addPageBtn && (state.isReadOnly || state.activeBottomMode === 'dev')) {
        addPageBtn.disabled = true;
        addPageBtn.setAttribute('aria-disabled', 'true');
      }
    } else if (!state.isReadOnly && state.activeBottomMode !== 'dev') {
      addPage();
    }
  }

  pagesListEl?.addEventListener('click', onPagesClick);
  pagesListEl?.addEventListener('dblclick', onPagesDblClick);
  pagesListEl?.addEventListener('keydown', onPagesKeyDown);
  pagesListEl?.addEventListener('dragstart', onDragStart);
  pagesListEl?.addEventListener('dragover', onDragOver);
  pagesListEl?.addEventListener('drop', onDrop);
  pagesListEl?.addEventListener('dragend', onDragEnd);

  searchToggleBtn?.addEventListener('click', onSearchToggleClick);
  addPageBtn?.addEventListener('click', onAddOrCloseClick);

  const unsubscribers = [
    bus.on('page:changed', () => {
      if (isEmittingPageChange) return;
      syncPages();
      layersApi?.renderTree?.();
    }),
    bus.on('page:rename-request', ({ pageId } = {}) => startRename(pageId)),
    bus.on('page:duplicate-request', ({ pageId } = {}) => duplicatePage(pageId)),
    bus.on('page:delete-request', ({ pageId } = {}) => requestDeletePage(pageId)),
    bus.on('history:applied', (payload) => {
      if (payload?.pageChanged) {
        syncPages();
        layersApi?.renderTree?.();
      }
    }),
    bus.on('dev:mode-changed', () => {
      if (activeRenameCleanup) activeRenameCleanup(false);
      syncPages({ rebuildIfChanged: false });
    }),
  ];

  syncPages();

  return {
    syncPages,
    switchToPage,
    addPage,
    startRename,
    duplicatePage,
    requestDeletePage,
    searchApi: sidebarSearch,
    destroy() {
      if (activeRenameCleanup) activeRenameCleanup(false);
      sidebarSearch?.destroy?.();
      pagesListEl?.removeEventListener('click', onPagesClick);
      pagesListEl?.removeEventListener('dblclick', onPagesDblClick);
      pagesListEl?.removeEventListener('keydown', onPagesKeyDown);
      pagesListEl?.removeEventListener('dragstart', onDragStart);
      pagesListEl?.removeEventListener('dragover', onDragOver);
      pagesListEl?.removeEventListener('drop', onDrop);
      pagesListEl?.removeEventListener('dragend', onDragEnd);
      searchToggleBtn?.removeEventListener('click', onSearchToggleClick);
      addPageBtn?.removeEventListener('click', onAddOrCloseClick);
      for (const unsub of unsubscribers) {
        if (typeof unsub === 'function') unsub();
      }
    },
  };
}
