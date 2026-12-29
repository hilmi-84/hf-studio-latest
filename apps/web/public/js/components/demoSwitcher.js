function formatUpdatedTime(ts) {
  const n = Number(ts || 0);
  if (!Number.isFinite(n) || n <= 0) return 'Just now';
  try {
    return new Date(n).toLocaleString([], {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return 'Saved locally';
  }
}

export function initDemoSwitcher({ state, bus } = {}) {
  const backdrop = document.querySelector('[data-component="demo-switcher-modal"]');
  if (!backdrop) return null;

  const backend = state?.workspaceBackend;
  if (!backend?.isDemoMode?.()) return null;

  const closeBtns = backdrop.querySelectorAll('[data-ds-close]');
  const newDocBtn = backdrop.querySelector('[data-ds-new-doc]');
  const importPkgBtn = backdrop.querySelector('[data-ds-import-pkg]');
  const importInput = backdrop.querySelector('[data-ds-import-input]');
  const exportPkgBtn = backdrop.querySelector('[data-ds-export-pkg]');
  const feedbackEl = backdrop.querySelector('[data-ds-feedback]');
  const listEl = backdrop.querySelector('[data-ds-doc-list]');

  let isOpen = false;
  let isBusy = false;
  let pendingDeleteId = null;

  function setFeedback(message = '', tone = 'info') {
    if (!feedbackEl) return;
    if (!message) {
      feedbackEl.textContent = '';
      feedbackEl.hidden = true;
      feedbackEl.removeAttribute('data-tone');
      return;
    }
    feedbackEl.textContent = message;
    feedbackEl.setAttribute('data-tone', tone);
    feedbackEl.hidden = false;
  }

  function setBusy(nextBusy) {
    isBusy = Boolean(nextBusy);
    if (newDocBtn) newDocBtn.disabled = isBusy;
    if (importPkgBtn) importPkgBtn.disabled = isBusy;
    if (exportPkgBtn) exportPkgBtn.disabled = isBusy;
  }

  async function renderList() {
    if (!listEl) return;
    const docs = await backend.listDemoDocuments();
    listEl.replaceChildren();

    if (!docs || docs.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'demo-switcher-empty';
      empty.textContent = 'No local documents found yet. Create a blank document or import a .hf-frame.json package.';
      listEl.appendChild(empty);
      return;
    }

    const frag = document.createDocumentFragment();
    for (const doc of docs) {
      const isCurrent = doc.id === state.documentId;
      const card = document.createElement('div');
      card.className = `demo-doc-card${isCurrent ? ' is-current' : ''}`;
      card.setAttribute('role', 'listitem');

      const thumbWrap = document.createElement('div');
      thumbWrap.className = 'demo-doc-thumb';
      if (doc.thumbnail?.dataBase64) {
        const img = document.createElement('img');
        img.src = doc.thumbnail.dataBase64;
        img.alt = `${doc.title || 'Demo'} preview`;
        img.className = 'demo-doc-thumb-img';
        thumbWrap.appendChild(img);
      } else {
        const placeholder = document.createElement('span');
        placeholder.className = 'demo-doc-thumb-placeholder';
        placeholder.textContent = 'HF';
        thumbWrap.appendChild(placeholder);
      }
      card.appendChild(thumbWrap);

      const info = document.createElement('div');
      info.className = 'demo-doc-info';

      const titleRow = document.createElement('div');
      titleRow.className = 'demo-doc-title-row';

      const title = document.createElement('span');
      title.className = 'demo-doc-title';
      title.textContent = doc.title || 'Untitled Demo';
      titleRow.appendChild(title);

      if (isCurrent) {
        const badge = document.createElement('span');
        badge.className = 'demo-doc-active-badge';
        badge.textContent = 'Active';
        titleRow.appendChild(badge);
      }
      info.appendChild(titleRow);

      const meta = document.createElement('span');
      meta.className = 'demo-doc-meta';
      const nodesCount = Number(doc.nodeCount || 0);
      const rev = Number(doc.revision || 1);
      meta.textContent = `${nodesCount} node${nodesCount === 1 ? '' : 's'} · r${rev} · ${formatUpdatedTime(doc.updatedAt)}`;
      info.appendChild(meta);
      card.appendChild(info);

      const actions = document.createElement('div');
      actions.className = 'demo-doc-actions';

      if (!isCurrent) {
        const openBtn = document.createElement('button');
        openBtn.type = 'button';
        openBtn.className = 'hf-fig-btn hf-fig-btn--primary demo-doc-btn';
        openBtn.textContent = 'Open';
        openBtn.disabled = isBusy;
        openBtn.addEventListener('click', async () => {
          setBusy(true);
          try {
            await backend.switchDemoDocument(doc.id);
            close();
            bus?.emit?.('toast:show', { message: `Opened "${doc.title || 'Demo Document'}"` });
          } catch (err) {
            setFeedback(err?.message || 'Could not switch document.', 'error');
          } finally {
            setBusy(false);
          }
        });
        actions.appendChild(openBtn);
      }

      const dupBtn = document.createElement('button');
      dupBtn.type = 'button';
      dupBtn.className = 'hf-fig-btn hf-fig-btn--secondary demo-doc-btn';
      dupBtn.textContent = 'Duplicate';
      dupBtn.disabled = isBusy;
      dupBtn.addEventListener('click', async () => {
        setBusy(true);
        try {
          const dup = await backend.duplicateDemoDocument(doc.id);
          await renderList();
          setFeedback(`Duplicated "${dup?.title || 'document'}".`, 'success');
        } catch (err) {
          setFeedback(err?.message || 'Could not duplicate document.', 'error');
        } finally {
          setBusy(false);
        }
      });
      actions.appendChild(dupBtn);

      const isConfirmDelete = pendingDeleteId === doc.id;
      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = `hf-fig-btn hf-fig-btn--secondary demo-doc-btn${isConfirmDelete ? ' is-danger' : ''}`;
      delBtn.textContent = isConfirmDelete ? 'Confirm Delete' : 'Delete';
      delBtn.disabled = isBusy;
      delBtn.addEventListener('click', async () => {
        if (pendingDeleteId !== doc.id) {
          pendingDeleteId = doc.id;
          await renderList();
          return;
        }
        pendingDeleteId = null;
        setBusy(true);
        try {
          await backend.deleteDemoDocument(doc.id);
          await renderList();
          setFeedback(`Deleted "${doc.title || 'document'}".`, 'success');
        } catch (err) {
          setFeedback(err?.message || 'Could not delete document.', 'error');
        } finally {
          setBusy(false);
        }
      });
      actions.appendChild(delBtn);

      card.appendChild(actions);
      frag.appendChild(card);
    }

    listEl.replaceChildren(frag);
  }

  function open() {
    isOpen = true;
    pendingDeleteId = null;
    setFeedback('');
    backdrop.hidden = false;
    void renderList();
  }

  function close() {
    isOpen = false;
    pendingDeleteId = null;
    backdrop.hidden = true;
  }

  newDocBtn?.addEventListener('click', async () => {
    if (isBusy) return;
    setBusy(true);
    setFeedback('');
    try {
      const created = await backend.createBlankDemoDocument('Untitled Demo');
      close();
      bus?.emit?.('toast:show', { message: `Created "${created?.title || 'Untitled Demo'}"` });
    } catch (err) {
      setFeedback(err?.message || 'Could not create blank document.', 'error');
    } finally {
      setBusy(false);
    }
  });

  exportPkgBtn?.addEventListener('click', async () => {
    if (isBusy) return;
    setBusy(true);
    setFeedback('');
    try {
      const res = await backend.exportActiveDemoPackage();
      setFeedback(`Exported "${res.fileName}".`, 'success');
    } catch (err) {
      setFeedback(err?.message || 'Could not export package.', 'error');
    } finally {
      setBusy(false);
    }
  });

  importPkgBtn?.addEventListener('click', () => {
    if (isBusy || !importInput) return;
    importInput.value = '';
    importInput.click();
  });

  importInput?.addEventListener('change', async () => {
    const file = importInput.files?.[0];
    importInput.value = '';
    if (!file || isBusy) return;
    setBusy(true);
    setFeedback('');
    try {
      const text = await file.text();
      const record = await backend.importDemoPackageFromText(text);
      close();
      bus?.emit?.('toast:show', { message: `Imported "${record?.title || file.name}"` });
    } catch (err) {
      setFeedback(err?.message || 'Could not import .hf-frame.json package.', 'error');
    } finally {
      setBusy(false);
    }
  });

  for (const btn of closeBtns) {
    btn.addEventListener('click', close);
  }
  backdrop.addEventListener('click', (e) => {
    if (e.target === backdrop) close();
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && isOpen) {
      e.preventDefault();
      e.stopPropagation();
      close();
    }
  });

  bus?.on?.('action:open-demo-switcher', open);
  bus?.on?.('action:export-demo-package', async () => {
    try {
      const res = await backend.exportActiveDemoPackage();
      bus?.emit?.('toast:show', { message: `Exported "${res.fileName}"` });
    } catch (err) {
      bus?.emit?.('toast:show', { message: err?.message || 'Failed to export Demo package.' });
    }
  });
  bus?.on?.('action:import-demo-package', () => {
    open();
    importPkgBtn?.click();
  });

  return { open, close, refresh: renderList };
}
