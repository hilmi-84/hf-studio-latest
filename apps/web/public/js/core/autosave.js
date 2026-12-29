const DEBOUNCE_MS = 700;

function readProjectMeta() {
  const el = typeof document !== 'undefined'
    ? document.getElementById('hf-frame-project-meta')
    : null;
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
  const meta = typeof document !== 'undefined'
    ? document.querySelector('meta[name="csrf-token"]')
    : null;
  return meta?.getAttribute('content') || '';
}

export function initAutosave({ state, bus }) {
  const meta = readProjectMeta();
  if (!meta) {
    return null;
  }

  let currentRevision = Number(meta.revision || 1);
  let dirty = false;
  let inFlight = false;
  let inFlightPromise = null;
  let queuedDuringSave = false;
  let flushRequestedDuringSave = false;
  let keepaliveRequestedDuringSave = false;
  let conflictLocked = false;
  let debounceTimer = null;

  const indicatorEl = document.querySelector('[data-component="autosave-indicator"]');
  const statusTextEl = document.querySelector('[data-field="autosave-status"]');
  const retryBtn = document.querySelector('[data-action="autosave-retry"]');
  const docNameEl = document.querySelector('[data-field="doc-name"]');

  function renderStatus(saveState, label, { showRetry = false, retryLabel = 'Retry' } = {}) {
    if (indicatorEl) {
      indicatorEl.dataset.saveState = saveState;
    }
    if (statusTextEl) {
      statusTextEl.textContent = label;
    }
    if (retryBtn) {
      retryBtn.hidden = !showRetry;
      retryBtn.textContent = retryLabel;
      retryBtn.dataset.retryMode = retryLabel.toLowerCase();
    }
  }

  const isReadOnly = Boolean(meta.isReadOnly === true || meta.canEdit === false || meta.saveEndpoint === null || state?.isReadOnly === true);
  if (isReadOnly) {
    renderStatus('readonly', 'View only · Read-only');
    return {
      getRevision: () => currentRevision,
      isDirty: () => false,
      isConflictLocked: () => false,
      isReadOnly: () => true,
      flush: async () => true,
      flushIfNeeded: async () => true,
      markDirty: () => {},
    };
  }

  function commitPendingEditorSession() {
    if (state?.textEditor?.isEditing?.()) {
      state.textEditor.commitEdit();
    }
    if (state?.penDraftApi?.isActive?.() && state?.penDraftApi?.hasValidGeometry?.()) {
      state.penDraftApi.commit({ switchToMove: false });
    }
  }

  async function saveNow({ keepalive = false, commitPending = false } = {}) {
    if (commitPending) {
      commitPendingEditorSession();
    }

    if (conflictLocked) {
      return false;
    }

    if (inFlight && inFlightPromise) {
      queuedDuringSave = true;
      flushRequestedDuringSave = true;
      keepaliveRequestedDuringSave = keepaliveRequestedDuringSave || keepalive;
      return inFlightPromise;
    }

    if (debounceTimer) {
      clearTimeout(debounceTimer);
      debounceTimer = null;
    }

    inFlight = true;
    queuedDuringSave = false;
    flushRequestedDuringSave = false;
    const useKeepalive = Boolean(keepalive || keepaliveRequestedDuringSave);
    keepaliveRequestedDuringSave = false;
    const isDemo = Boolean(state?.workspaceBackend?.isDemoMode?.() || meta.storageMode === 'demo' || meta.isDemo === true);
    renderStatus('saving', isDemo ? 'Saving locally...' : 'Saving...');

    const runSave = (async () => {
      let snapshot;
      try {
        snapshot = JSON.parse(state.engine.serializeDocument(state.documentId));
      } catch {
        inFlight = false;
        inFlightPromise = null;
        dirty = true;
        renderStatus('error', 'Serialize error', { showRetry: true, retryLabel: 'Retry' });
        return false;
      }

      try {
        let payload = {};
        let saveOk = false;
        let saveStatus = 200;

        if (isDemo && state?.workspaceBackend?.saveDocument) {
          payload = await state.workspaceBackend.saveDocument(snapshot, {
            expectedRevision: currentRevision,
            keepalive: useKeepalive,
          });
          saveOk = Boolean(payload?.ok);
        } else {
          const saveEndpoint = (typeof meta.saveEndpoint === 'string' && meta.saveEndpoint.startsWith('/api/'))
            ? meta.saveEndpoint
            : `/api/projects/${encodeURIComponent(meta.projectKey)}/document`;
          const response = await fetch(saveEndpoint, {
            method: 'PUT',
            headers: {
              'Content-Type': 'application/json',
              'X-CSRF-Token': readCsrfToken(),
            },
            body: JSON.stringify({
              expectedRevision: currentRevision,
              snapshot,
            }),
            keepalive: useKeepalive,
          });
          saveOk = response.ok;
          saveStatus = response.status;
          payload = await response.json().catch(() => ({}));
        }

        if (saveOk) {
          currentRevision = Number(payload.revision || currentRevision + 1);
          if (typeof payload.title === 'string' && payload.title.trim()) {
            const serverTitle = payload.title.trim();
            if (docNameEl) {
              docNameEl.textContent = serverTitle;
            }
            const currentDoc = state?.engine?.getDocument?.(state.documentId);
            if (!currentDoc || currentDoc.name !== serverTitle) {
              state?.engine?.renameDocument?.(state.documentId, serverTitle);
              if (typeof document !== 'undefined') {
                document.title = `${serverTitle} — HF Frame`;
              }
              bus.emit('doc:title-synced', {
                id: meta.id || meta.projectKey,
                title: serverTitle,
              });
            }
          }
          inFlight = false;
          inFlightPromise = null;

          if (queuedDuringSave) {
            const shouldFlushNow = flushRequestedDuringSave;
            const nextKeepalive = keepaliveRequestedDuringSave;
            queuedDuringSave = false;
            flushRequestedDuringSave = false;
            keepaliveRequestedDuringSave = false;
            dirty = true;
            bus?.emit?.('doc:autosaved', {
              id: meta.id || meta.projectKey,
              revision: currentRevision,
            });
            if (shouldFlushNow) {
              return saveNow({ keepalive: nextKeepalive });
            }
            scheduleSave();
          } else {
            dirty = false;
            renderStatus('saved', isDemo ? 'Saved locally' : 'Saved');
            bus?.emit?.('doc:autosaved', {
              id: meta.id || meta.projectKey,
              revision: currentRevision,
            });
          }
          return true;
        }

        inFlight = false;
        inFlightPromise = null;
        dirty = true;

        if (saveStatus === 409 && payload.code === 'REVISION_CONFLICT') {
          conflictLocked = true;
          queuedDuringSave = false;
          flushRequestedDuringSave = false;
          keepaliveRequestedDuringSave = false;
          renderStatus('conflict', 'Conflict detected', { showRetry: true, retryLabel: 'Reload' });
          bus.emit('toast:show', {
            message: 'Newer changes were saved elsewhere. Reload to inspect the latest revision before saving.',
          });
          return false;
        }

        if (saveStatus === 401 || saveStatus === 403) {
          renderStatus('error', 'Session expired', { showRetry: true, retryLabel: 'Sign in' });
          bus.emit('toast:show', {
            message: 'Your session expired or CSRF token is stale. Sign in in another tab before retrying.',
          });
          return false;
        }

        renderStatus('error', 'Save failed', { showRetry: true, retryLabel: 'Retry' });
        return false;
      } catch (err) {
        inFlight = false;
        inFlightPromise = null;
        dirty = true;
        if (err?.code === 'QUOTA_EXCEEDED') {
          renderStatus('error', 'Storage quota exceeded', { showRetry: true, retryLabel: 'Retry' });
          bus.emit('toast:show', {
            message: err.message || 'Browser storage quota exceeded. Export .hf-frame.json to back up your design.',
          });
          return false;
        }
        renderStatus('error', isDemo ? 'Local save failed' : 'Offline · Unsaved', { showRetry: true, retryLabel: 'Retry' });
        return false;
      }
    })();

    inFlightPromise = runSave;
    return runSave;
  }

  function scheduleSave() {
    if (conflictLocked) return;
    if (debounceTimer) clearTimeout(debounceTimer);
    debounceTimer = setTimeout(() => {
      debounceTimer = null;
      void saveNow();
    }, DEBOUNCE_MS);
  }

  function markDirty() {
    dirty = true;
    if (inFlight) {
      queuedDuringSave = true;
      return;
    }
    if (!conflictLocked) {
      renderStatus('dirty', 'Unsaved changes');
      scheduleSave();
    }
  }

  async function flushIfNeeded({ keepalive = false } = {}) {
    commitPendingEditorSession();
    if (conflictLocked) return false;
    if (!dirty && !inFlight && !queuedDuringSave) return true;
    return saveNow({ keepalive });
  }

  bus.on('history:changed', (payload) => {
    if (!payload || payload.reason === 'clear' || state?.activeBottomMode === 'dev') return;
    markDirty();
  });

  bus.on('page:changed', () => {
    if (state?.activeBottomMode === 'dev') return;
    dirty = true;
    if (!conflictLocked) {
      void saveNow();
    }
  });

  bus.on('doc:renamed', (payload) => {
    const nextTitle = typeof payload?.title === 'string' ? payload.title.trim() : '';
    if (!nextTitle) return;
    if (docNameEl) {
      docNameEl.textContent = nextTitle;
    }
    const currentDoc = state?.engine?.getDocument?.(state.documentId);
    if (!currentDoc || currentDoc.name !== nextTitle) {
      state?.engine?.renameDocument?.(state.documentId, nextTitle);
    }
  });

  bus.on('autosave:flush', () => {
    if (conflictLocked) {
      window.location.reload();
      return;
    }
    void saveNow({ commitPending: true });
  });

  if (retryBtn) {
    retryBtn.addEventListener('click', () => {
      const mode = retryBtn.dataset.retryMode;
      if (mode === 'reload') {
        window.location.reload();
        return;
      }
      if (mode === 'sign in') {
        const returnPath = `${window.location.pathname || '/files/recent'}${window.location.search || ''}`;
        window.location.href = `/login?next=${encodeURIComponent(returnPath)}`;
        return;
      }
      void saveNow({ commitPending: true });
    });
  }

  function flushOnBackgroundExit() {
    if (conflictLocked) return;
    if (dirty || queuedDuringSave || state?.textEditor?.isEditing?.()) {
      void flushIfNeeded({ keepalive: true });
    }
  }

  if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
    window.addEventListener('beforeunload', (event) => {
      if (dirty || inFlight || queuedDuringSave || state?.textEditor?.isEditing?.()) {
        event.preventDefault();
        event.returnValue = '';
      }
    });

    window.addEventListener('pagehide', () => {
      flushOnBackgroundExit();
    });
  }

  if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') {
        if (!conflictLocked && (dirty || queuedDuringSave)) {
          void saveNow({ keepalive: true });
        }
      }
    });
  }

  renderStatus('saved', 'Saved');

  return {
    getRevision: () => currentRevision,
    isDirty: () => dirty,
    isConflictLocked: () => conflictLocked,
    flush: (opts = {}) => saveNow({ commitPending: true, ...opts }),
    flushIfNeeded,
    markDirty,
  };
}
