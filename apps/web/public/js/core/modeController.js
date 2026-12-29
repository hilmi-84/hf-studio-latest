export const EDITOR_MODES = Object.freeze({
  DESIGN: 'design',
  DEV: 'dev',
});

export function normalizeEditorMode(raw) {
  return String(raw || '').trim().toLowerCase() === EDITOR_MODES.DEV
    ? EDITOR_MODES.DEV
    : EDITOR_MODES.DESIGN;
}

export function parseEditorModeFromSearch(search = '') {
  try {
    const params = new URLSearchParams(String(search || '').replace(/^\?/, ''));
    return normalizeEditorMode(params.get('m'));
  } catch {
    return EDITOR_MODES.DESIGN;
  }
}

/**
 * Builds the canonical URL for switching between Frame Mode and Developer Mode
 * while preserving unrelated query parameters and any active URL fragment.
 */
export function buildEditorModeUrl(currentHref, nextMode, { stripDesignParam = true } = {}) {
  const normalized = normalizeEditorMode(nextMode);
  const url = new URL(String(currentHref || '/'), 'http://localhost');
  if (normalized === EDITOR_MODES.DEV) {
    url.searchParams.set('m', EDITOR_MODES.DEV);
  } else if (stripDesignParam) {
    url.searchParams.delete('m');
  } else {
    url.searchParams.set('m', EDITOR_MODES.DESIGN);
  }
  const search = url.searchParams.toString();
  return `${url.pathname}${search ? `?${search}` : ''}${url.hash || ''}`;
}

export function isDevModeActive(state) {
  return state?.activeBottomMode === EDITOR_MODES.DEV;
}

export function isEffectiveCanvasReadOnly(state) {
  return Boolean(state?.isReadOnly || state?.activeBottomMode === EDITOR_MODES.DEV);
}

/**
 * Initializes Frame / Dev mode switching on the existing HF Frame editor.
 * - Canonical URL query parameter `?m=dev` / `?m=design` / default Frame
 * - Preserves document, page, selection, camera, history, permissions, other query params, and hash
 * - Supports browser Back/Forward navigation (`popstate`) without pushing duplicate history
 * - Never marks the document dirty or triggers autosave
 */
export function initModeController({
  state,
  bus,
  win = globalThis.window,
  doc = globalThis.document,
} = {}) {
  const appRoot = doc?.querySelector?.('.hf-fig-app') || null;
  const modeButtons = doc ? Array.from(doc.querySelectorAll('[data-bottom-mode]')) : [];
  const inspectorTabsWrap = doc?.querySelector?.('[data-tab-group="inspector"]') || null;
  const designPanel = doc?.querySelector?.('[data-inspector-panel="design"]') || null;
  const prototypePanel = doc?.querySelector?.('[data-inspector-panel="prototype"]') || null;
  const devPanel = doc?.querySelector?.('[data-inspector-panel="dev"]') || null;
  const inspectorHeadingTabs = doc?.querySelector?.('#right-inspector-panel .panel-header [data-tabs]') || inspectorTabsWrap;
  const devHeaderBadge = doc?.querySelector?.('[data-dev-header-badge]') || null;

  let destroyed = false;

  function applyModeToUi(mode) {
    const normalized = normalizeEditorMode(mode);
    const isDev = normalized === EDITOR_MODES.DEV;
    state.activeBottomMode = normalized;

    if (appRoot) {
      appRoot.classList.toggle('is-dev-mode', isDev);
      appRoot.dataset.editorMode = normalized;
    }

    for (const btn of modeButtons) {
      const active = btn.dataset.bottomMode === normalized;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-pressed', String(active));
    }

    if (inspectorHeadingTabs) {
      inspectorHeadingTabs.hidden = isDev;
    }
    if (devHeaderBadge) {
      devHeaderBadge.hidden = !isDev;
    }

    if (isDev) {
      if (designPanel) designPanel.hidden = true;
      if (prototypePanel) prototypePanel.hidden = true;
      if (devPanel) devPanel.hidden = false;

      if (state.textEditor?.isEditing?.()) {
        state.textEditor.cancelEdit?.();
      }
      if (state.penDraftApi?.isActive?.()) {
        state.penDraftApi.cancel?.();
      }
      if (state.vectorEditApi?.isEditing?.()) {
        state.vectorEditApi.exit?.();
      }
      if (state.activeTool !== 'move' && state.activeTool !== 'hand') {
        state.activeTool = 'move';
        bus.emit('tool:select', { tool: 'move' });
      }
    } else {
      if (devPanel) devPanel.hidden = true;
      const activeTab = state.activeInspectorTab === 'prototype' ? 'prototype' : 'design';
      if (designPanel) designPanel.hidden = activeTab !== 'design';
      if (prototypePanel) prototypePanel.hidden = activeTab !== 'prototype';
    }

    bus.emit('dev:mode-changed', {
      mode: normalized,
      isDev,
      isReadOnly: isEffectiveCanvasReadOnly(state),
    });
    bus.emit('workspace:layout-changed', { reason: 'mode-switch', mode: normalized });
  }

  function setMode(nextMode, { pushHistory = true } = {}) {
    if (destroyed) return;
    const normalized = normalizeEditorMode(nextMode);
    const prevMode = normalizeEditorMode(state.activeBottomMode);

    if (pushHistory && win?.location && win?.history && typeof win.history.pushState === 'function') {
      const targetRelativeUrl = buildEditorModeUrl(win.location.href, normalized);
      const currentRelativeUrl = `${win.location.pathname || '/'}${win.location.search || ''}${win.location.hash || ''}`;
      if (targetRelativeUrl !== currentRelativeUrl) {
        win.history.pushState({ editorMode: normalized }, '', targetRelativeUrl);
      }
    }

    if (normalized !== prevMode || state._modeInitialized !== true) {
      state._modeInitialized = true;
      applyModeToUi(normalized);
    } else {
      applyModeToUi(normalized);
    }
  }

  function onModeButtonClick(event) {
    const btn = event.currentTarget;
    const targetMode = btn?.dataset?.bottomMode;
    if (!targetMode) return;
    setMode(targetMode, { pushHistory: true });
  }

  function onPopState() {
    if (!win?.location) return;
    const urlMode = parseEditorModeFromSearch(win.location.search);
    setMode(urlMode, { pushHistory: false });
  }

  for (const btn of modeButtons) {
    btn.addEventListener('click', onModeButtonClick);
  }
  win?.addEventListener?.('popstate', onPopState);

  const initialMode = win?.location
    ? parseEditorModeFromSearch(win.location.search)
    : normalizeEditorMode(state.activeBottomMode);

  setMode(initialMode, { pushHistory: false });

  return {
    getMode: () => normalizeEditorMode(state.activeBottomMode),
    setMode,
    destroy() {
      destroyed = true;
      for (const btn of modeButtons) {
        btn.removeEventListener('click', onModeButtonClick);
      }
      win?.removeEventListener?.('popstate', onPopState);
    },
  };
}
