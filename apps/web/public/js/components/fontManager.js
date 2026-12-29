import { uint8ArrayToBase64 } from '/packages/editor-core/src/index.js';
import { getFontDescriptorLoadStatus, loadCustomFonts } from '../core/fontLoader.js';
import { syncCustomSelect } from './dropdown.js';

const MAX_FONT_UPLOAD_BYTES = 2 * 1024 * 1024;
const ALLOWED_FONT_EXTENSIONS = new Set(['woff2', 'woff', 'ttf', 'otf']);

function readCsrfToken() {
  if (typeof document === 'undefined' || typeof document.querySelector !== 'function') return '';
  return document.querySelector('meta[name="csrf-token"]')?.getAttribute('content') || '';
}

function readProjectMeta() {
  if (typeof document === 'undefined' || typeof document.getElementById !== 'function') return null;
  const el = document.getElementById('hf-frame-project-meta');
  if (!el?.textContent) return null;
  try {
    const parsed = JSON.parse(el.textContent);
    const key = (typeof parsed?.id === 'string' && parsed.id.trim())
      ? parsed.id.trim()
      : (typeof parsed?.slug === 'string' && parsed.slug.trim() ? parsed.slug.trim() : '');
    return key ? { ...parsed, projectKey: key } : null;
  } catch {
    return null;
  }
}

function formatBytes(bytes) {
  const n = Number(bytes || 0);
  if (!Number.isFinite(n) || n <= 0) return '—';
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(2)} MB`;
}

function inferWeightFromFileName(fileName) {
  const lower = String(fileName || '').toLowerCase();
  if (lower.includes('variable') || lower.includes('vf')) return '100 900';
  if (lower.includes('thin') || lower.includes('hairline')) return '100';
  if (lower.includes('extralight') || lower.includes('extra-light') || lower.includes('ultralight')) return '200';
  if (lower.includes('light')) return '300';
  if (lower.includes('medium')) return '500';
  if (lower.includes('semibold') || lower.includes('semi-bold') || lower.includes('demibold')) return '600';
  if (lower.includes('extrabold') || lower.includes('extra-bold') || lower.includes('ultrabold')) return '800';
  if (lower.includes('black') || lower.includes('heavy')) return '900';
  if (lower.includes('bold')) return '700';
  return '';
}

function inferStyleFromFileName(fileName) {
  const lower = String(fileName || '').toLowerCase();
  return lower.includes('italic') || lower.includes('oblique') ? 'italic' : '';
}

function inferFamilyFromFileName(fileName) {
  const base = String(fileName || '')
    .replace(/\\/g, '/')
    .split('/')
    .pop()
    .replace(/\.(woff2|woff|ttf|otf)$/i, '')
    .replace(/[-_]+(variable|vf|regular|normal|bold|italic|oblique|thin|hairline|extralight|ultralight|light|medium|semibold|demibold|extrabold|ultrabold|black|heavy|\d{3})+/gi, ' ')
    .replace(/[-_]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return base || 'Custom Font';
}

function createBadge(text, variant = '') {
  const span = document.createElement('span');
  span.className = variant ? `font-manager-badge font-manager-badge--${variant}` : 'font-manager-badge';
  span.textContent = text;
  return span;
}

export function initFontManager({ state, bus } = {}) {
  const backdrop = document.querySelector('[data-component="font-manager-modal"]');
  if (!backdrop) return null;

  const closeBtns = backdrop.querySelectorAll('[data-fm-close]');
  const pickFilesBtn = backdrop.querySelector('[data-fm-pick-files]');
  const fileInput = backdrop.querySelector('[data-fm-file-input]');
  const familyInput = backdrop.querySelector('[data-fm-family-input]');
  const weightSelect = backdrop.querySelector('[data-fm-weight-select]');
  const styleSelect = backdrop.querySelector('[data-fm-style-select]');
  const feedbackEl = backdrop.querySelector('[data-fm-feedback]');
  const customCountEl = backdrop.querySelector('[data-fm-custom-count]');
  const customListEl = backdrop.querySelector('[data-fm-custom-list]');
  const builtInCountEl = backdrop.querySelector('[data-fm-builtin-count]');
  const builtInListEl = backdrop.querySelector('[data-fm-builtin-list]');

  let isOpen = false;
  let isBusy = false;
  let lastCustomFonts = [];
  let lastBuiltInFonts = [];

  function setFeedback(message, tone = 'info') {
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
    if (pickFilesBtn) pickFilesBtn.disabled = isBusy;
    if (fileInput) fileInput.disabled = isBusy;
    if (customListEl) {
      for (const btn of customListEl.querySelectorAll('button[data-fm-remove]')) {
        btn.disabled = isBusy || btn.dataset.fmInUse === 'true';
      }
    }
  }

  function syncDocumentCustomFonts(customFonts) {
    const doc = state?.engine?.getDocument?.(state?.documentId);
    if (!doc) return;
    const nextMeta = {
      ...(doc.metadata || {}),
      customFonts: Array.isArray(customFonts) ? customFonts.map((f) => ({ ...f })) : [],
    };
    if (typeof state.engine.updateDocument === 'function') {
      state.engine.updateDocument(state.documentId, { metadata: nextMeta });
    } else {
      doc.metadata = nextMeta;
    }
    bus?.emit?.('fonts:updated', { customFonts: nextMeta.customFonts });
  }

  function renderLists() {
    if (customCountEl) customCountEl.textContent = String(lastCustomFonts.length);
    if (builtInCountEl) builtInCountEl.textContent = String(lastBuiltInFonts.length);

    if (customListEl) {
      customListEl.replaceChildren();
      if (lastCustomFonts.length === 0) {
        const empty = document.createElement('div');
        empty.className = 'font-manager-empty';
        empty.textContent = 'No custom fonts imported in this document yet. Import WOFF2, WOFF, TTF, or OTF files above.';
        customListEl.appendChild(empty);
      } else {
        for (const font of lastCustomFonts) {
          const row = document.createElement('div');
          row.className = 'font-manager-row';
          row.setAttribute('role', 'listitem');

          const main = document.createElement('div');
          main.className = 'font-manager-row-main';

          const name = document.createElement('span');
          name.className = 'font-manager-family';
          name.textContent = font.family || 'Unknown Font';
          main.appendChild(name);

          const meta = document.createElement('div');
          meta.className = 'font-manager-meta';
          meta.appendChild(createBadge(font.format || 'FONT', 'format'));
          meta.appendChild(createBadge(`Weight ${font.weight || '400'}`));
          if (font.style === 'italic') {
            meta.appendChild(createBadge('Italic'));
          }
          meta.appendChild(createBadge(font.origin === 'web-to-frame' ? 'Web Import' : 'Custom', 'source'));
          if (font.usedInDocument) {
            meta.appendChild(createBadge('In use', 'in-use'));
          }
          const loadStatus = getFontDescriptorLoadStatus(font.family, font.weight || '400', font.style || 'normal');
          if (loadStatus === 'loaded') {
            meta.appendChild(createBadge('Loaded', 'in-use'));
          } else if (loadStatus === 'loading') {
            meta.appendChild(createBadge('Loading'));
          } else if (loadStatus === 'failed') {
            meta.appendChild(createBadge('Load failed', 'error'));
          }
          const sizeSpan = document.createElement('span');
          sizeSpan.className = 'font-manager-size';
          sizeSpan.textContent = formatBytes(font.byteSize);
          meta.appendChild(sizeSpan);

          main.appendChild(meta);
          row.appendChild(main);

          const actions = document.createElement('div');
          actions.className = 'font-manager-row-actions';
          const projectMeta = readProjectMeta();
          const isReadOnly = projectMeta?.isReadOnly === true || projectMeta?.canEdit === false;
          if (!isReadOnly && font.assetId) {
            const removeBtn = document.createElement('button');
            removeBtn.type = 'button';
            removeBtn.className = 'hf-fig-btn hf-fig-btn--secondary font-manager-remove-btn';
            removeBtn.dataset.fmRemove = font.assetId;
            removeBtn.dataset.fmInUse = font.usedInDocument ? 'true' : 'false';
            removeBtn.textContent = 'Remove';
            removeBtn.title = font.usedInDocument
              ? 'This font is currently used by text layers in this document.'
              : `Remove ${font.family}`;
            removeBtn.disabled = isBusy || Boolean(font.usedInDocument);
            removeBtn.addEventListener('click', () => {
              void handleRemoveFont(font);
            });
            actions.appendChild(removeBtn);
          }
          row.appendChild(actions);
          customListEl.appendChild(row);
        }
      }
    }

    if (builtInListEl) {
      builtInListEl.replaceChildren();
      for (const font of lastBuiltInFonts) {
        const row = document.createElement('div');
        row.className = 'font-manager-row font-manager-row--builtin';
        row.setAttribute('role', 'listitem');

        const main = document.createElement('div');
        main.className = 'font-manager-row-main';

        const name = document.createElement('span');
        name.className = 'font-manager-family';
        name.textContent = font.family;
        main.appendChild(name);

        const meta = document.createElement('div');
        meta.className = 'font-manager-meta';
        meta.appendChild(createBadge('Built-in'));
        if (font.usedInDocument) {
          meta.appendChild(createBadge('In use', 'in-use'));
        }
        main.appendChild(meta);
        row.appendChild(main);
        builtInListEl.appendChild(row);
      }
    }
  }

  async function refreshFonts() {
    const projectMeta = readProjectMeta();
    const backend = state?.workspaceBackend;
    const isDemo = Boolean(backend?.isDemoMode?.());
    if (!isDemo && !projectMeta?.projectKey) {
      setFeedback('Save or open a project to manage document fonts.', 'error');
      return;
    }
    try {
      let data = {};
      if (backend?.listFonts) {
        const res = await backend.listFonts();
        if (!res?.ok) {
          setFeedback(res?.error || 'Could not load document fonts.', 'error');
          return;
        }
        data = res;
      } else {
        const res = await fetch(`/api/projects/${encodeURIComponent(projectMeta.projectKey)}/fonts`, {
          method: 'GET',
          headers: { Accept: 'application/json' },
        });
        data = await res.json().catch(() => ({}));
        if (!res.ok) {
          setFeedback(data?.error || 'Could not load document fonts.', 'error');
          return;
        }
      }
      lastCustomFonts = Array.isArray(data.custom) ? data.custom : [];
      lastBuiltInFonts = Array.isArray(data.builtIn) ? data.builtIn : [];
      renderLists();
      if (lastCustomFonts.length > 0) {
        await loadCustomFonts(lastCustomFonts, {
          baseUrl: '/api/assets',
          assetBytesLoader: isDemo ? (id) => backend.getAssetBytes(id) : null,
          onLoad: () => {
            state?.canvasEngine?.requestRender?.();
            bus?.emit?.('fonts:loaded', { families: lastCustomFonts.map((f) => f.family) });
            renderLists();
          },
          onError: () => {
            renderLists();
          },
        });
      }
    } catch (err) {
      setFeedback(err?.message || 'Network error while loading document fonts.', 'error');
    }
  }

  async function handleRemoveFont(font) {
    const projectMeta = readProjectMeta();
    const backend = state?.workspaceBackend;
    const isDemo = Boolean(backend?.isDemoMode?.());
    if ((!isDemo && !projectMeta?.projectKey) || !font?.assetId || isBusy) return;
    setBusy(true);
    setFeedback('');
    try {
      let data = {};
      if (backend?.removeFont) {
        const res = await backend.removeFont(font.assetId);
        if (!res?.ok) {
          setFeedback(res?.error || 'Could not remove font.', 'error');
          return;
        }
        data = res;
      } else {
        const res = await fetch(
          `/api/projects/${encodeURIComponent(projectMeta.projectKey)}/fonts/${encodeURIComponent(font.assetId)}`,
          {
            method: 'DELETE',
            headers: {
              Accept: 'application/json',
              'X-CSRF-Token': readCsrfToken(),
            },
          },
        );
        data = await res.json().catch(() => ({}));
        if (!res.ok) {
          setFeedback(data?.error || 'Could not remove font.', 'error');
          return;
        }
      }
      syncDocumentCustomFonts(data.customFonts || []);
      await refreshFonts();
      setFeedback(`Removed "${font.family}".`, 'success');
    } catch (err) {
      setFeedback(err?.message || 'Network error while removing font.', 'error');
    } finally {
      setBusy(false);
    }
  }

  async function handleImportFiles(fileList) {
    const files = Array.from(fileList || []);
    if (files.length === 0 || isBusy) return;
    const projectMeta = readProjectMeta();
    const backend = state?.workspaceBackend;
    const isDemo = Boolean(backend?.isDemoMode?.());
    if (!isDemo && !projectMeta?.projectKey) {
      setFeedback('Open a saved project before importing fonts.', 'error');
      return;
    }

    setBusy(true);
    const manualFamily = familyInput?.value?.trim() || '';
    const manualWeight = weightSelect?.value || '400';
    const manualStyle = styleSelect?.value || 'normal';

    let imported = 0;
    let deduplicated = 0;
    const errors = [];
    let latestCustomFonts = null;

    for (const file of files) {
      const extMatch = /\.([a-z0-9]+)$/i.exec(file.name || '');
      const ext = extMatch ? extMatch[1].toLowerCase() : '';
      if (!ALLOWED_FONT_EXTENSIONS.has(ext)) {
        errors.push(`${file.name}: unsupported extension (use WOFF2, WOFF, TTF, or OTF).`);
        continue;
      }
      if (file.size > MAX_FONT_UPLOAD_BYTES) {
        errors.push(`${file.name}: exceeds 2 MB limit.`);
        continue;
      }
      try {
        const buffer = new Uint8Array(await file.arrayBuffer());
        const dataBase64 = uint8ArrayToBase64(buffer);
        const inferredWeight = inferWeightFromFileName(file.name);
        const inferredStyle = inferStyleFromFileName(file.name);
        const family = manualFamily || inferFamilyFromFileName(file.name);
        const weight = files.length > 1 && inferredWeight ? inferredWeight : (manualWeight || inferredWeight || '400');
        const style = files.length > 1 && inferredStyle ? inferredStyle : (manualStyle || inferredStyle || 'normal');

        let data = {};
        if (backend?.uploadFont) {
          const res = await backend.uploadFont({
            fileName: file.name,
            family,
            weight,
            style,
            mimeType: file.type || '',
            bytes: buffer,
            dataBase64,
          });
          if (!res?.ok) {
            errors.push(`${file.name}: ${res?.error || `failed (${res?.status || 'error'})`}`);
            continue;
          }
          data = res;
        } else {
          const res = await fetch(`/api/projects/${encodeURIComponent(projectMeta.projectKey)}/fonts`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Accept: 'application/json',
              'X-CSRF-Token': readCsrfToken(),
            },
            body: JSON.stringify({
              fileName: file.name,
              family,
              weight,
              style,
              mimeType: file.type || '',
              dataBase64,
            }),
          });
          data = await res.json().catch(() => ({}));
          if (!res.ok) {
            errors.push(`${file.name}: ${data?.error || `failed (${res.status})`}`);
            continue;
          }
        }
        latestCustomFonts = data.customFonts || latestCustomFonts;
        if (data.deduplicated) deduplicated += 1;
        else imported += 1;
      } catch (err) {
        errors.push(`${file.name}: ${err?.message || 'failed to read or upload file.'}`);
      }
    }

    if (fileInput) fileInput.value = '';
    if (latestCustomFonts) {
      syncDocumentCustomFonts(latestCustomFonts);
    }
    await refreshFonts();
    setBusy(false);

    const summaryParts = [];
    if (imported > 0) summaryParts.push(`Imported ${imported} font file${imported === 1 ? '' : 's'}`);
    if (deduplicated > 0) summaryParts.push(`${deduplicated} duplicate${deduplicated === 1 ? '' : 's'} merged`);
    if (errors.length > 0) {
      const prefix = summaryParts.length > 0 ? `${summaryParts.join(', ')}. ` : '';
      setFeedback(`${prefix}${errors.join(' ')}`, imported > 0 ? 'info' : 'error');
    } else if (summaryParts.length > 0) {
      setFeedback(`${summaryParts.join(', ')}.`, 'success');
    }
  }

  function applyPrefill(prefill) {
    if (!prefill || typeof prefill !== 'object') return;
    if (typeof prefill.family === 'string' && prefill.family.trim() && familyInput) {
      familyInput.value = prefill.family.trim();
    }
    if (prefill.weight !== undefined && weightSelect) {
      const targetWeight = String(Math.round(Number(prefill.weight) || 400));
      const hasOption = Array.from(weightSelect.options || []).some((opt) => opt.value === targetWeight);
      if (hasOption) {
        weightSelect.value = targetWeight;
        syncCustomSelect(weightSelect);
      }
    }
    if (typeof prefill.style === 'string' && styleSelect) {
      const normStyle = prefill.style.trim().toLowerCase() === 'italic' ? 'italic' : 'normal';
      styleSelect.value = normStyle;
      syncCustomSelect(styleSelect);
    }
  }

  function open(prefill = null) {
    isOpen = true;
    backdrop.hidden = false;
    setFeedback('');
    applyPrefill(prefill);
    const projectMeta = readProjectMeta();
    const isReadOnly = projectMeta?.isReadOnly === true || projectMeta?.canEdit === false;
    if (pickFilesBtn) pickFilesBtn.disabled = isReadOnly;
    if (fileInput) fileInput.disabled = isReadOnly;
    void refreshFonts();
    window.setTimeout(() => {
      pickFilesBtn?.focus?.();
    }, 0);
  }

  function close() {
    isOpen = false;
    backdrop.hidden = true;
  }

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
  pickFilesBtn?.addEventListener('click', () => {
    fileInput?.click();
  });
  fileInput?.addEventListener('change', () => {
    void handleImportFiles(fileInput.files);
  });

  bus?.on?.('action:open-font-manager', (payload) => open(payload || null));

  return { open, close, refresh: refreshFonts };
}
