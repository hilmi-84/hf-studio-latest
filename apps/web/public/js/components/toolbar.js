import { initDropdowns } from './dropdown.js';
import { initBottomToolbar } from './bottomToolbar.js';
import {
  EDITOR_TOOLS,
  TOOLBAR_GROUPS,
  TOOL_CATEGORIES,
  computeToolbarGroupOverflowSplit,
  getToolById,
  getToolbarGroupForTool,
  isPlaceholderTool,
} from '/packages/shared/src/index.js';
import {
  buildProtoUrlFromMeta,
  openUrlInNewTab,
  resolvePresentContext,
} from '../core/shareUrls.js';

export function initToolbar({ state, bus }) {
  const bottomModeButtons = document.querySelectorAll('[data-bottom-mode]');
  const statusBanner = document.querySelector('[data-field="file-status"]');
  const toastEl = document.querySelector('[data-component="status-toast"]');
  let toastTimer = null;
  let bottomToolbarApi = null;

  function showNotice(message) {
    if (!toastEl) return;
    toastEl.textContent = message;
    toastEl.hidden = false;
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      toastEl.hidden = true;
    }, 2400);
  }

  function syncToolButtons() {
    const viewport = document.querySelector('[data-component="canvas-viewport"]');
    if (viewport) {
      viewport.dataset.activeTool = state.activeTool;
    }

    bottomToolbarApi?.syncActiveTool();
  }

  async function flushAndNavigate(url) {
    if (state.autosave?.flushIfNeeded) {
      await state.autosave.flushIfNeeded({ keepalive: true });
    }
    window.location.href = url;
  }

  async function flushAndCreateNewProject() {
    if (state.autosave?.flushIfNeeded) {
      await state.autosave.flushIfNeeded({ keepalive: true });
    }
    if (state.workspaceBackend?.isDemoMode?.()) {
      await state.workspaceBackend.createBlankDemoDocument('Untitled Demo');
      showNotice('Created new Demo document');
      return;
    }
    const csrfToken = document.querySelector('meta[name="csrf-token"]')?.getAttribute('content') || '';
    const idempotencyKey = (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function')
      ? crypto.randomUUID()
      : `req_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;

    const form = document.createElement('form');
    form.method = 'POST';
    form.action = '/files/new';
    form.className = 'sr-only';

    const fields = {
      _csrf: csrfToken,
      title: 'Untitled',
      product: 'frame',
      idempotencyKey,
    };
    for (const [name, value] of Object.entries(fields)) {
      const input = document.createElement('input');
      input.type = 'hidden';
      input.name = name;
      input.value = value;
      form.appendChild(input);
    }
    document.body.appendChild(form);
    form.submit();
  }

  function resolveBackToFilesUrl() {
    const meta = readProjectMeta();
    if (typeof meta?.backToFilesUrl === 'string' && meta.backToFilesUrl.trim()) {
      return meta.backToFilesUrl.trim();
    }
    return state.workspaceBackend?.isDemoMode?.() ? '/' : '/files';
  }

  function resolveAppVersion() {
    const meta = readProjectMeta();
    const fromMeta = typeof meta?.appVersion === 'string' ? meta.appVersion.trim() : '';
    const fromDom = typeof statusBanner?.dataset?.appVersion === 'string' ? statusBanner.dataset.appVersion.trim() : '';
    return fromMeta || fromDom || '';
  }

  function handleMenuAction(action, actionEl) {
    if (action === 'toggle-grid') {
      bus.emit('view:toggle-grid');
    } else if (action === 'toggle-rulers') {
      bus.emit('view:toggle-rulers');
    } else if (action === 'zoom-in') {
      bus.emit('zoom:step', { direction: 1 });
    } else if (action === 'zoom-out') {
      bus.emit('zoom:step', { direction: -1 });
    } else if (action === 'zoom-100') {
      bus.emit('zoom:set', { zoom: 1 });
    } else if (action === 'zoom-fit') {
      bus.emit('zoom:fit');
    } else if (action === 'toggle-workspace') {
      bus.emit('workspace:toggle-collapse');
    } else if (action === 'save-snapshot') {
      if (!state.isReadOnly) {
        bus.emit('autosave:flush');
      }
    } else if (action === 'back-to-files') {
      void flushAndNavigate(resolveBackToFilesUrl());
    } else if (action === 'new-file') {
      if (!state.isReadOnly) {
        void flushAndCreateNewProject();
      }
    } else if (action === 'import-image') {
      if (!state.isReadOnly) {
        bus.emit('image:import-request');
      }
    } else if (action === 'open-web-to-frame') {
      bus.emit('web-to-frame:open');
    } else if (action === 'open-font-manager') {
      bus.emit('action:open-font-manager');
    } else if (action === 'open-demo-switcher') {
      bus.emit('action:open-demo-switcher');
    } else if (action === 'export-demo-package') {
      bus.emit('action:export-demo-package');
    } else if (action === 'import-demo-package') {
      bus.emit('action:import-demo-package');
    } else if (action === 'about-hf-frame') {
      const appVersion = resolveAppVersion();
      const versionLabel = appVersion ? ` v${appVersion}` : '';
      bus.emit('modal:open', {
        title: 'HF Frame — Design Editor',
        message: `HF Frame${versionLabel}: Multi-user authentication, project/folder management, transactional Undo/Redo, and persistent autosave.`,
      });
    } else if (actionEl) {
      showNotice(`"${actionEl.textContent.trim()}" triggered`);
    }
  }

  initDropdowns({ bus, onAction: handleMenuAction });
  bottomToolbarApi = initBottomToolbar({
    state,
    bus,
    toolsModule: {
      EDITOR_TOOLS,
      TOOLBAR_GROUPS,
      TOOL_CATEGORIES,
      computeToolbarGroupOverflowSplit,
      getToolById,
      getToolbarGroupForTool,
    },
  });

  const quickZoomWrap = document.querySelector('.canvas-quick-zoom');
  if (quickZoomWrap) {
    quickZoomWrap.addEventListener('click', (event) => {
      const actionEl = event.target.closest('[data-menu-action]');
      if (!actionEl) return;
      handleMenuAction(actionEl.dataset.menuAction, actionEl);
    });
  }

  const undoBtn = document.querySelector('[data-action="undo"]');
  const redoBtn = document.querySelector('[data-action="redo"]');

  function syncHistoryButtons(historyState = state.historyManager?.getHistoryState?.()) {
    const blocked = Boolean(state.isReadOnly || state.activeBottomMode === 'dev');
    const canUndo = !blocked && Boolean(historyState?.canUndo);
    const canRedo = !blocked && Boolean(historyState?.canRedo);
    const undoTip = canUndo && historyState?.undoDescription
      ? `Undo: ${historyState.undoDescription}`
      : 'Undo';
    const redoTip = canRedo && historyState?.redoDescription
      ? `Redo: ${historyState.redoDescription}`
      : 'Redo';

    if (undoBtn) {
      undoBtn.disabled = !canUndo;
      undoBtn.setAttribute('aria-disabled', String(!canUndo));
      undoBtn.dataset.tooltip = undoTip;
      undoBtn.setAttribute('aria-label', undoTip);
      bus.emit('tooltip:refresh', { target: undoBtn });
    }
    if (redoBtn) {
      redoBtn.disabled = !canRedo;
      redoBtn.setAttribute('aria-disabled', String(!canRedo));
      redoBtn.dataset.tooltip = redoTip;
      redoBtn.setAttribute('aria-label', redoTip);
      bus.emit('tooltip:refresh', { target: redoBtn });
    }
  }

  function performUndo() {
    if (state.isReadOnly || state.activeBottomMode === 'dev' || !state.historyManager) return;
    if (state.textEditor?.isEditing?.()) {
      state.textEditor.commitEdit();
    } else if (state.selectionEngine?.isTransforming?.()) {
      state.selectionEngine.cancelTransform();
    }
    state.historyManager.undo();
  }

  function performRedo() {
    if (state.isReadOnly || state.activeBottomMode === 'dev' || !state.historyManager) return;
    if (state.textEditor?.isEditing?.()) {
      state.textEditor.commitEdit();
    } else if (state.selectionEngine?.isTransforming?.()) {
      state.selectionEngine.cancelTransform();
    }
    state.historyManager.redo();
  }

  if (undoBtn) {
    undoBtn.addEventListener('click', performUndo);
  }
  if (redoBtn) {
    redoBtn.addEventListener('click', performRedo);
  }

  const shareBtn = document.querySelector('[data-action="open-share"]');
  if (shareBtn) {
    shareBtn.addEventListener('click', () => {
      bus.emit('share:open');
    });
  }

  const presentBtns = document.querySelectorAll('[data-action="present-prototype"]');
  for (const btn of presentBtns) {
    btn.addEventListener('click', () => {
      if (state.autosave?.flushIfNeeded) {
        void state.autosave.flushIfNeeded({ keepalive: true });
      }
      const meta = readProjectMeta();
      const ctx = resolvePresentContext({ meta, state });
      const protoUrl = buildProtoUrlFromMeta(meta, ctx);
      if (protoUrl) {
        openUrlInNewTab(protoUrl);
      } else {
        bus.emit('prototype:preview');
      }
    });
  }

  bus.on('tool:select', ({ tool }) => {
    const def = getToolById(tool);
    if (!def) return;
    if ((state.isReadOnly || state.activeBottomMode === 'dev') && def.id !== 'move' && def.id !== 'hand') {
      return;
    }
    state.activeTool = def.id;
    syncToolButtons();
    if (isPlaceholderTool(def.id)) {
      showNotice(`${def.label} tool selected (Placeholder — ${def.description})`);
    }
  });

  bus.on('dev:mode-changed', () => {
    syncToolButtons();
    syncHistoryButtons();
  });

  bus.on('history:changed', (payload) => syncHistoryButtons(payload));
  bus.on('history:undo', performUndo);
  bus.on('history:redo', performRedo);

  bus.on('toast:show', ({ message }) => showNotice(message));

  bus.on('health:updated', ({ ok, appVersion } = {}) => {
    if (statusBanner) {
      if (typeof appVersion === 'string' && appVersion.trim()) {
        statusBanner.dataset.appVersion = appVersion.trim();
      }
      const ver = (typeof appVersion === 'string' && appVersion.trim()) ? appVersion.trim() : resolveAppVersion();
      const label = ver ? `HF Frame v${ver}` : 'HF Frame';
      statusBanner.textContent = ok ? label : `Offline · ${label}`;
    }
  });

  function readProjectMeta() {
    if (typeof document === 'undefined' || typeof document.getElementById !== 'function') return null;
    const el = document.getElementById('hf-frame-project-meta');
    if (!el || !el.textContent) return null;
    try {
      const parsed = JSON.parse(el.textContent);
      const projectKey = (typeof parsed?.id === 'string' && parsed.id.trim() !== '')
        ? parsed.id.trim()
        : (typeof parsed?.slug === 'string' && parsed.slug.trim() !== '' ? parsed.slug.trim() : '');
      if (projectKey) {
        return { ...parsed, projectKey };
      }
    } catch {
      return null;
    }
    return null;
  }

  function readCsrfToken() {
    const meta = document.querySelector('meta[name="csrf-token"]');
    return meta?.getAttribute('content') || '';
  }

  function writeProjectMetaTitle(nextTitle) {
    if (typeof document === 'undefined' || typeof document.getElementById !== 'function') return;
    const el = document.getElementById('hf-frame-project-meta');
    if (!el || !el.textContent) return;
    try {
      const parsed = JSON.parse(el.textContent);
      if (parsed && typeof parsed === 'object') {
        parsed.title = nextTitle;
        el.textContent = JSON.stringify(parsed);
      }
    } catch {
      // Ignore malformed meta JSON safely
    }
  }

  function initInlineDocRename() {
    const triggerEl = document.querySelector('[data-action="doc-rename-trigger"]');
    const inputEl = document.querySelector('[data-field="doc-name-input"]');
    const feedbackEl = document.querySelector('[data-field="doc-name-feedback"]');
    const meta = readProjectMeta();
    if (!triggerEl || !inputEl || !meta) return;
    if (meta.isSharedEditor || meta.isReadOnly || meta.canEdit === false || state.isReadOnly) {
      triggerEl.disabled = true;
      triggerEl.removeAttribute('title');
      return;
    }

    let confirmedTitle = (triggerEl.textContent || meta.title || 'Untitled').trim() || 'Untitled';
    let isEditing = false;
    let isSaving = false;
    let cancelled = false;
    let feedbackTimer = null;

    function clearFeedback() {
      if (feedbackTimer) {
        clearTimeout(feedbackTimer);
        feedbackTimer = null;
      }
      if (feedbackEl) {
        feedbackEl.textContent = '';
        feedbackEl.hidden = true;
      }
    }

    function showFeedback(message) {
      if (feedbackEl) {
        feedbackEl.textContent = message;
        feedbackEl.hidden = false;
        if (feedbackTimer) clearTimeout(feedbackTimer);
        feedbackTimer = setTimeout(() => {
          feedbackEl.hidden = true;
        }, 4500);
      }
      showNotice(message);
    }

    function applyConfirmedTitle(nextTitle) {
      const clean = String(nextTitle || '').trim() || confirmedTitle;
      confirmedTitle = clean;
      triggerEl.textContent = clean;
      if (typeof document !== 'undefined') {
        document.title = `${clean} — HF Frame`;
      }
      writeProjectMetaTitle(clean);
    }

    function setSaving(saving) {
      isSaving = saving;
      triggerEl.classList.toggle('is-saving', saving);
      triggerEl.setAttribute('aria-busy', String(saving));
      inputEl.disabled = saving;
      inputEl.setAttribute('aria-busy', String(saving));
    }

    function closeEditor() {
      isEditing = false;
      inputEl.hidden = true;
      triggerEl.hidden = false;
    }

    function openEditor() {
      if (isEditing || isSaving) return;
      clearFeedback();
      isEditing = true;
      cancelled = false;
      inputEl.value = confirmedTitle;
      triggerEl.hidden = true;
      inputEl.hidden = false;
      inputEl.disabled = false;
      inputEl.focus();
      inputEl.select();
    }

    function formatRenameError(status, payload) {
      if (status === 409 && payload?.code === 'PROJECT_TRASHED') {
        return 'This project is in Trash and cannot be renamed.';
      }
      if (status === 401 || status === 403) {
        return 'Session expired or access denied. Please sign in again.';
      }
      if (status === 404) {
        return 'Project not found.';
      }
      if (typeof payload?.error === 'string' && payload.error.trim()) {
        return payload.error.trim();
      }
      return 'Could not rename project. Please try again.';
    }

    async function commitRename({ fromEnter = false } = {}) {
      if (!isEditing || isSaving) return;

      const raw = inputEl.value.trim().replace(/\s+/g, ' ');
      if (!raw) {
        if (fromEnter) {
          showFeedback('Project name cannot be empty.');
          inputEl.focus();
          return;
        }
        closeEditor();
        return;
      }

      const nextTitle = raw.slice(0, 120);
      if (nextTitle === confirmedTitle) {
        closeEditor();
        return;
      }

      const previousTitle = confirmedTitle;
      setSaving(true);
      clearFeedback();

      try {
        if (state.workspaceBackend?.isDemoMode?.()) {
          const result = await state.workspaceBackend.renameDocument(nextTitle);
          if (!result?.ok) {
            setSaving(false);
            closeEditor();
            triggerEl.textContent = confirmedTitle;
            showFeedback(result?.error || 'Could not rename Demo document.');
            return;
          }
          const savedTitle = result.title || nextTitle;
          setSaving(false);
          closeEditor();
          applyConfirmedTitle(savedTitle);
          state.engine?.renameDocument?.(state.documentId, savedTitle);
          bus.emit('doc:renamed', {
            id: state.documentId || meta.id || meta.projectKey,
            title: savedTitle,
            previousTitle,
          });
          showNotice(`Renamed to "${savedTitle}"`);
          return;
        }

        const currentMeta = readProjectMeta() || meta;
        const response = await fetch(`/api/projects/${encodeURIComponent(currentMeta.projectKey)}`, {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json',
            'X-CSRF-Token': readCsrfToken(),
          },
          body: JSON.stringify({ title: nextTitle }),
        });

        const payload = await response.json().catch(() => ({}));

        if (!response.ok) {
          setSaving(false);
          closeEditor();
          triggerEl.textContent = confirmedTitle;
          showFeedback(formatRenameError(response.status, payload));
          return;
        }

        const serverTitle = (
          typeof payload?.project?.title === 'string' && payload.project.title.trim()
            ? payload.project.title.trim()
            : (typeof payload?.title === 'string' && payload.title.trim() ? payload.title.trim() : nextTitle)
        );

        setSaving(false);
        closeEditor();
        applyConfirmedTitle(serverTitle);
        state.engine?.renameDocument?.(state.documentId, serverTitle);
        bus.emit('doc:renamed', {
          id: currentMeta.id || currentMeta.projectKey,
          title: serverTitle,
          previousTitle,
        });
        showNotice(`Renamed to "${serverTitle}"`);
      } catch {
        setSaving(false);
        closeEditor();
        triggerEl.textContent = confirmedTitle;
        showFeedback('Network error. Could not rename project.');
      }
    }

    triggerEl.addEventListener('click', openEditor);

    inputEl.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') {
        // Set cancelled and stopPropagation BEFORE blur so keyboard.js Escape->blur never submits.
        cancelled = true;
        event.preventDefault();
        event.stopPropagation();
        clearFeedback();
        closeEditor();
        triggerEl.focus();
        return;
      }
      if (event.key === 'Enter') {
        event.preventDefault();
        event.stopPropagation();
        void commitRename({ fromEnter: true });
      }
    });

    inputEl.addEventListener('blur', () => {
      if (cancelled || isSaving) {
        cancelled = false;
        return;
      }
      void commitRename({ fromEnter: false });
    });

    bus.on('doc:renamed', (payload) => {
      if (typeof payload?.title === 'string' && payload.title.trim()) {
        applyConfirmedTitle(payload.title.trim());
      }
    });

    bus.on('doc:title-synced', (payload) => {
      if (typeof payload?.title === 'string' && payload.title.trim()) {
        applyConfirmedTitle(payload.title.trim());
      }
    });
  }

  initInlineDocRename();
  syncHistoryButtons();
  syncToolButtons();
}
