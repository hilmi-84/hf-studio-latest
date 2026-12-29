import { renderPageTree } from '/packages/canvas-engine/src/index.js';
import {
  DEFAULT_EXPORT_BACKGROUND,
  EXPORT_FORMATS,
  EXPORT_FORMAT_OPTIONS,
  EXPORT_SCALE_OPTIONS,
  getExportFormatMeta,
  getNodeExportSettings,
  getPageExportSettings,
  normalizeExportSetting,
  resolveExportOutputDimensions,
  resolveExportTarget,
  sanitizeExportFileName,
  setNodeExportSettings,
  setPageExportSettings,
} from '/packages/editor-core/src/index.js';
import { getActivePage, getSelectedNodeIds } from '../core/state.js';
import { awaitPendingCustomFonts } from '../core/fontLoader.js';
import { initCustomSelects } from './dropdown.js';

function readProjectMeta() {
  const el = document.getElementById('hf-frame-project-meta');
  if (!el?.textContent) return null;
  try {
    return JSON.parse(el.textContent);
  } catch {
    return null;
  }
}

function readCsrfToken() {
  return document.querySelector('meta[name="csrf-token"]')?.getAttribute('content') || '';
}

function makeSvgIcon(iconId, className = 'icon icon-sm') {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('class', className);
  svg.setAttribute('aria-hidden', 'true');
  const use = document.createElementNS('http://www.w3.org/2000/svg', 'use');
  use.setAttribute('href', `#${iconId}`);
  svg.appendChild(use);
  return svg;
}

function triggerBlobDownload(blob, fileName) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function collectRenderTree(engine, target) {
  const page = target.pageId ? engine.getPage(target.pageId) : null;
  const fullTree = target.pageId ? engine.getNodeTree(target.pageId) : [];

  if (target.kind === 'page' || target.nodeIds.length === 0) {
    return { page, renderTree: fullTree };
  }

  const idSet = new Set(target.nodeIds);
  const matched = [];
  const collect = (branches) => {
    for (const b of branches) {
      if (idSet.has(b?.node?.id)) {
        matched.push(b);
        continue;
      }
      collect(b.children || []);
    }
  };
  collect(fullTree);
  return { page, renderTree: matched };
}

function renderTargetToCanvas(canvas, engine, target, setting, { maxWidth = null, maxHeight = null, imageProvider = null } = {}) {
  const baseDims = resolveExportOutputDimensions(target.bounds, setting);
  let width = baseDims.width;
  let height = baseDims.height;

  if (maxWidth || maxHeight) {
    const bw = Math.max(1, target.bounds.width);
    const bh = Math.max(1, target.bounds.height);
    const capW = maxWidth || bw;
    const capH = maxHeight || bh;
    const fit = Math.min(capW / bw, capH / bh);
    const dpr = Math.min(2, Math.max(1, window.devicePixelRatio || 1));
    width = Math.max(1, Math.round(bw * fit * dpr));
    height = Math.max(1, Math.round(bh * fit * dpr));
  }

  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Canvas 2D context is unavailable for export.');
  }

  const formatMeta = getExportFormatMeta(setting.format);
  const wantsBg = !setting.transparent || !formatMeta?.supportsTransparency;
  if (wantsBg) {
    ctx.fillStyle = setting.backgroundColor || DEFAULT_EXPORT_BACKGROUND;
    ctx.fillRect(0, 0, width, height);
  } else {
    ctx.clearRect(0, 0, width, height);
  }

  const bw = Math.max(1, target.bounds.width);
  const bh = Math.max(1, target.bounds.height);
  const uniformScale = Math.min(width / bw, height / bh);
  const drawW = bw * uniformScale;
  const drawH = bh * uniformScale;
  const padX = (width - drawW) / 2;
  const padY = (height - drawH) / 2;

  const { page, renderTree } = collectRenderTree(engine, target);

  renderPageTree(ctx, {
    page,
    tree: renderTree,
    documentEngine: engine,
    camera: {
      x: target.bounds.x - padX / uniformScale,
      y: target.bounds.y - padY / uniformScale,
      zoom: uniformScale,
    },
    viewport: {
      width,
      height,
      dpr: 1,
    },
    showFrameLabels: false,
    imageProvider,
  });

  return baseDims;
}

function renderTargetToDataUrl(engine, target, setting, imageProvider = null) {
  const canvas = document.createElement('canvas');
  const dims = renderTargetToCanvas(canvas, engine, target, setting, { imageProvider });
  if (setting.format === EXPORT_FORMATS.PNG) {
    return {
      dataUrl: canvas.toDataURL('image/png'),
      dims,
    };
  }
  const quality = Number.isFinite(setting.quality) ? setting.quality : 0.92;
  return {
    dataUrl: canvas.toDataURL('image/jpeg', quality),
    dims,
  };
}

export function initExportPanel({ state, bus }) {
  const listEl = document.querySelector('[data-export-configs-list]');
  const exportSectionEl = listEl?.closest?.('[data-section-id="export"]') || document.querySelector('[data-section-id="export"]');
  const addBtn = document.querySelector('[data-action="export-add-setting"]');
  const runBtn = document.querySelector('[data-action="export-run"]');
  const btnLabelEl = document.querySelector('[data-export-btn-label]');
  const statusEl = document.querySelector('[data-export-status]');
  const previewBlockEl = document.querySelector('[data-export-preview-block]');
  const previewToggleBtn = document.querySelector('[data-action="export-toggle-preview"]');
  const previewStageEl = document.querySelector('[data-export-preview-stage]');
  const previewFrameEl = document.querySelector('[data-export-preview-frame]');
  const previewCanvasEl = document.querySelector('[data-export-preview-canvas]');
  const previewEmptyEl = document.querySelector('[data-export-preview-empty]');

  if (!listEl || !runBtn) return null;

  let exporting = false;
  let statusTimer = null;
  let previewExpanded = false;
  let openOptionsIdx = -1;
  let previewRafId = null;

  if (previewBlockEl) previewBlockEl.classList.toggle('is-collapsed', !previewExpanded);
  if (previewToggleBtn) previewToggleBtn.setAttribute('aria-expanded', String(previewExpanded));
  if (previewStageEl) previewStageEl.hidden = !previewExpanded;

  function setStatus(message, isError = false, isSuccess = false) {
    if (!statusEl) return;
    if (statusTimer) {
      clearTimeout(statusTimer);
      statusTimer = null;
    }
    statusEl.textContent = message;
    statusEl.classList.toggle('is-error', isError);
    statusEl.classList.toggle('is-success', isSuccess);
    statusEl.hidden = !message;
    if (message && !isError) {
      statusTimer = setTimeout(() => {
        statusEl.hidden = true;
      }, 3600);
    }
  }

  function getCurrentTargetInfo() {
    const activePage = getActivePage(state);
    const nodeIds = getSelectedNodeIds(state);
    const target = resolveExportTarget(state.engine, {
      pageId: activePage?.id || null,
      nodeIds,
    });
    const isPageMode = !target || target.kind === 'page';
    const primaryNode = !isPageMode && nodeIds.length === 1 ? state.engine.getNode(nodeIds[0]) : null;
    const selectedNodes = nodeIds.map((id) => state.engine.getNode(id)).filter(Boolean);
    const isFrameSelection = selectedNodes.length > 0
      && selectedNodes.every((node) => String(node?.type || '').toUpperCase() === 'FRAME');
    return {
      activePage,
      nodeIds,
      target,
      isPageMode,
      primaryNode,
      isFrameSelection,
    };
  }

  function getSettingsForTarget(info) {
    if (info.primaryNode) {
      const existing = getNodeExportSettings(info.primaryNode);
      if (existing.length > 0) return existing;
    } else if (info.isPageMode && info.activePage) {
      const existing = getPageExportSettings(info.activePage);
      if (existing.length > 0) return existing;
    }
    return [normalizeExportSetting({ format: 'png', scale: 1, transparent: true, backgroundColor: '#FFFFFF' })];
  }

  function saveSettingsForTarget(info, nextList) {
    const canPersist = !state.isReadOnly;
    if (info.primaryNode) {
      setNodeExportSettings(state.engine, info.primaryNode.id, nextList);
      if (canPersist) state.autosave?.markDirty?.();
      return;
    }
    if (info.isPageMode && info.activePage) {
      setPageExportSettings(state.engine, info.activePage.id, nextList);
      if (canPersist) state.autosave?.markDirty?.();
      return;
    }
    for (const id of info.nodeIds) {
      setNodeExportSettings(state.engine, id, nextList);
    }
    if (canPersist) state.autosave?.markDirty?.();
  }

  function schedulePreviewRender(info, primarySetting) {
    if (!previewCanvasEl || !previewFrameEl || !previewStageEl) return;
    if (previewRafId) {
      cancelAnimationFrame(previewRafId);
      previewRafId = null;
    }
    if (!previewExpanded) return;

    previewRafId = requestAnimationFrame(() => {
      previewRafId = null;
      if (!info.target) {
        previewFrameEl.hidden = true;
        if (previewEmptyEl) previewEmptyEl.hidden = false;
        return;
      }

      previewFrameEl.hidden = false;
      if (previewEmptyEl) previewEmptyEl.hidden = true;

      const stageWidth = previewStageEl.clientWidth || 200;
      const maxWidth = Math.max(120, Math.min(220, stageWidth - 16));
      const maxHeight = 220;
      const formatMeta = getExportFormatMeta(primarySetting?.format);
      const isTransparent = Boolean(primarySetting?.transparent && formatMeta?.supportsTransparency);
      previewFrameEl.classList.toggle('is-transparent', isTransparent);

      try {
        const imageProvider = state.imageCache ? (id) => state.imageCache.getImageEntry(id) : null;
        renderTargetToCanvas(previewCanvasEl, state.engine, info.target, primarySetting, {
          maxWidth,
          maxHeight,
          imageProvider,
        });
      } catch {
        previewFrameEl.hidden = true;
        if (previewEmptyEl) {
          previewEmptyEl.textContent = 'Preview unavailable.';
          previewEmptyEl.hidden = false;
        }
      }
    });
  }

  function buildSelectShell({ ariaLabel, options, value, disabled = false, isSplit = false, onChange }) {
    const shell = document.createElement('div');
    shell.className = `export-select-shell${isSplit ? ' export-select-shell--scale' : ' export-select-shell--format'}`;
    if (disabled) shell.classList.add('is-disabled');

    const select = document.createElement('select');
    select.className = 'export-select-native';
    select.setAttribute('aria-label', ariaLabel);
    select.disabled = disabled;

    for (const optDef of options) {
      const opt = document.createElement('option');
      opt.value = optDef.value;
      opt.textContent = optDef.label;
      if (optDef.value === String(value)) opt.selected = true;
      select.appendChild(opt);
    }

    select.addEventListener('change', () => onChange(select.value));

    shell.append(select);
    return shell;
  }

  function render() {
    const info = getCurrentTargetInfo();
    const isFrameSelected = Boolean(info.isFrameSelection && info.target);
    if (exportSectionEl) {
      exportSectionEl.hidden = !isFrameSelected;
    }
    if (!isFrameSelected) {
      if (previewRafId) {
        cancelAnimationFrame(previewRafId);
        previewRafId = null;
      }
      runBtn.disabled = true;
      return;
    }

    const hasValidTarget = Boolean(info.target);
    const settings = getSettingsForTarget(info);

    if (openOptionsIdx >= settings.length) {
      openOptionsIdx = -1;
    }

    runBtn.disabled = exporting || !hasValidTarget;
    if (btnLabelEl) {
      if (!info.target) {
        btnLabelEl.textContent = 'Export';
      } else if (info.nodeIds.length > 1) {
        btnLabelEl.textContent = `Export ${info.nodeIds.length} layers`;
      } else {
        btnLabelEl.textContent = `Export ${info.target.name || (info.target.kind === 'page' ? 'Page' : 'Selection')}`;
      }
    }

    const frag = document.createDocumentFragment();

    settings.forEach((setting, idx) => {
      const formatMeta = getExportFormatMeta(setting.format) || EXPORT_FORMAT_OPTIONS[0];
      const rowWrap = document.createElement('div');
      rowWrap.className = 'export-config-wrap';

      const row = document.createElement('div');
      row.className = 'export-config-row';

      // Build scale options (include custom value if non-preset)
      const presetValues = EXPORT_SCALE_OPTIONS.map((o) => String(o.value));
      const scaleOptions = EXPORT_SCALE_OPTIONS.map((o) => ({
        value: String(o.value),
        label: o.label,
      }));
      if (!presetValues.includes(String(setting.scale))) {
        scaleOptions.push({
          value: String(setting.scale),
          label: `${setting.scale}x`,
        });
      }

      const updateAt = (patch) => {
        const next = settings.map((s, i) => (i === idx ? normalizeExportSetting({ ...s, ...patch }) : s));
        saveSettingsForTarget(info, next);
        render();
      };

      const scaleShell = buildSelectShell({
        ariaLabel: 'Export scale',
        options: scaleOptions,
        value: String(setting.scale),
        disabled: !formatMeta.supportsScale,
        isSplit: true,
        onChange: (val) => updateAt({ scale: Number(val) || 1 }),
      });

      const formatShell = buildSelectShell({
        ariaLabel: 'Export format',
        options: EXPORT_FORMAT_OPTIONS.map((o) => ({ value: o.id, label: o.label })),
        value: setting.format,
        disabled: false,
        isSplit: false,
        onChange: (val) => updateAt({ format: val }),
      });

      const moreBtn = document.createElement('button');
      moreBtn.type = 'button';
      moreBtn.className = `export-row-icon-btn${openOptionsIdx === idx ? ' is-active' : ''}`;
      moreBtn.title = 'Export settings';
      moreBtn.setAttribute('aria-label', 'More export settings');
      moreBtn.setAttribute('aria-expanded', String(openOptionsIdx === idx));
      moreBtn.appendChild(makeSvgIcon('ico-more', 'icon icon-sm'));
      moreBtn.addEventListener('click', (event) => {
        event.stopPropagation();
        openOptionsIdx = openOptionsIdx === idx ? -1 : idx;
        render();
      });

      const removeBtn = document.createElement('button');
      removeBtn.type = 'button';
      removeBtn.className = 'export-row-icon-btn';
      removeBtn.title = 'Remove export setting';
      removeBtn.setAttribute('aria-label', 'Remove export setting');
      removeBtn.disabled = settings.length <= 1;
      removeBtn.appendChild(makeSvgIcon('ico-minus', 'icon icon-sm'));
      removeBtn.addEventListener('click', () => {
        const next = settings.filter((_, i) => i !== idx);
        openOptionsIdx = -1;
        saveSettingsForTarget(info, next);
        render();
      });

      row.append(scaleShell, formatShell, moreBtn, removeBtn);
      rowWrap.appendChild(row);

      if (openOptionsIdx === idx) {
        const popover = document.createElement('div');
        popover.className = 'export-options-popover';
        popover.setAttribute('role', 'group');
        popover.setAttribute('aria-label', 'Advanced export settings');

        const sizeRow = document.createElement('div');
        sizeRow.className = 'export-config-sub';

        const wInput = document.createElement('input');
        wInput.type = 'number';
        wInput.className = 'proto-input';
        wInput.min = '1';
        wInput.max = '8192';
        wInput.placeholder = 'Width px';
        wInput.value = setting.customWidth ? String(setting.customWidth) : '';
        wInput.setAttribute('aria-label', 'Custom export width');
        wInput.addEventListener('change', () => updateAt({ customWidth: wInput.value ? Number(wInput.value) : null }));

        const hInput = document.createElement('input');
        hInput.type = 'number';
        hInput.className = 'proto-input';
        hInput.min = '1';
        hInput.max = '8192';
        hInput.placeholder = 'Height px';
        hInput.value = setting.customHeight ? String(setting.customHeight) : '';
        hInput.setAttribute('aria-label', 'Custom export height');
        hInput.addEventListener('change', () => updateAt({ customHeight: hInput.value ? Number(hInput.value) : null }));

        sizeRow.append(wInput, hInput);

        const suffixInput = document.createElement('input');
        suffixInput.type = 'text';
        suffixInput.className = 'proto-input';
        suffixInput.maxLength = 24;
        suffixInput.placeholder = 'Filename suffix (e.g. @2x)';
        suffixInput.value = setting.suffix || '';
        suffixInput.setAttribute('aria-label', 'Filename suffix');
        suffixInput.addEventListener('change', () => updateAt({ suffix: suffixInput.value }));

        const bgRow = document.createElement('div');
        bgRow.className = 'export-bg-row';

        const transLabel = document.createElement('label');
        transLabel.className = 'proto-checkbox-row';
        const transCheck = document.createElement('input');
        transCheck.type = 'checkbox';
        transCheck.checked = Boolean(setting.transparent && formatMeta.supportsTransparency);
        transCheck.disabled = !formatMeta.supportsTransparency;
        transCheck.addEventListener('change', () => updateAt({ transparent: transCheck.checked }));
        const transSpan = document.createElement('span');
        transSpan.textContent = 'Transparent';
        transLabel.append(transCheck, transSpan);

        const colorInput = document.createElement('input');
        colorInput.type = 'color';
        colorInput.className = 'export-color-input';
        colorInput.value = setting.backgroundColor || DEFAULT_EXPORT_BACKGROUND;
        colorInput.setAttribute('aria-label', 'Export background color');
        colorInput.disabled = Boolean(setting.transparent && formatMeta.supportsTransparency);
        colorInput.addEventListener('change', () => updateAt({ backgroundColor: colorInput.value }));

        bgRow.append(transLabel, colorInput);

        popover.append(sizeRow, suffixInput, bgRow);

        if (info.target) {
          const dims = resolveExportOutputDimensions(info.target.bounds, setting);
          const dimPreview = document.createElement('div');
          dimPreview.className = 'export-dim-preview';
          dimPreview.textContent = `Output: ${dims.width} × ${dims.height} px · ${formatMeta.label}`;
          popover.appendChild(dimPreview);
        }

        rowWrap.appendChild(popover);
      }

      frag.appendChild(rowWrap);
    });

    listEl.replaceChildren(frag);
    initCustomSelects({ root: listEl, bus });
    schedulePreviewRender(info, settings[0]);
  }

  async function runExport() {
    if (exporting) return;
    const info = getCurrentTargetInfo();
    if (!info.target) {
      setStatus('Select a frame, layer, or non-empty page to export.', true);
      return;
    }

    const isDemoMode = Boolean(state.workspaceBackend?.isDemoMode?.());
    const meta = readProjectMeta();
    const exportEndpoint = !isDemoMode
      ? ((typeof meta?.exportEndpoint === 'string' && meta.exportEndpoint.startsWith('/api/'))
        ? meta.exportEndpoint
        : (meta?.id ? `/api/projects/${encodeURIComponent(meta.id)}/export` : null))
      : null;

    if (!isDemoMode && !exportEndpoint) {
      setStatus('Export endpoint unavailable for this document.', true);
      return;
    }

    const settings = getSettingsForTarget(info);
    exporting = true;
    runBtn.disabled = true;
    setStatus('Preparing export…');

    try {
      await awaitPendingCustomFonts(2500);
      if (!state.isReadOnly && state.autosave?.flushIfNeeded) {
        await state.autosave.flushIfNeeded();
      }

      const imageProvider = state.imageCache ? (id) => state.imageCache.getImageEntry(id) : null;
      let exportedCount = 0;

      for (const setting of settings) {
        if (isDemoMode) {
          const exported = await state.workspaceBackend.exportTargetClientSide(
            state.engine,
            info.target,
            setting,
            { imageProvider },
          );
          triggerBlobDownload(exported.blob, exported.fileName);
          exportedCount += 1;
          continue;
        }

        const formatMeta = getExportFormatMeta(setting.format) || EXPORT_FORMAT_OPTIONS[0];
        const body = {
          pageId: info.activePage?.id || null,
          nodeIds: info.target.kind !== 'page' ? info.nodeIds : [],
          fileName: info.target.name,
          setting,
        };

        if (setting.format !== EXPORT_FORMATS.SVG) {
          const rendered = renderTargetToDataUrl(state.engine, info.target, setting, imageProvider);
          body.rasterDataBase64 = rendered.dataUrl;
          body.pixelWidth = rendered.dims.width;
          body.pixelHeight = rendered.dims.height;
          body.pageWidthPt = info.target.bounds.width;
          body.pageHeightPt = info.target.bounds.height;
        }

        const response = await fetch(exportEndpoint, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-CSRF-Token': readCsrfToken(),
          },
          body: JSON.stringify(body),
        });

        if (!response.ok) {
          const errPayload = await response.json().catch(() => ({}));
          throw new Error(errPayload?.error || `Export failed (${response.status}).`);
        }

        const blob = await response.blob();
        const safeName = sanitizeExportFileName(info.target.name, {
          suffix: setting.suffix,
          extension: formatMeta.extension,
        });
        triggerBlobDownload(blob, safeName);
        exportedCount += 1;
      }

      setStatus(`Exported ${exportedCount} file${exportedCount === 1 ? '' : 's'}.`, false, true);
    } catch (err) {
      setStatus(err?.message || 'Export failed.', true);
    } finally {
      exporting = false;
      render();
    }
  }

  if (addBtn) {
    addBtn.addEventListener('click', (event) => {
      event.stopPropagation();
      const info = getCurrentTargetInfo();
      if (!info.isFrameSelection) return;
      const current = getSettingsForTarget(info);
      const next = [...current, normalizeExportSetting({ format: 'png', scale: 2, suffix: '@2x' })];
      saveSettingsForTarget(info, next);
      // Ensure Export section expands when adding from header
      const sectionEl = addBtn.closest('[data-component="panel-section"]');
      if (sectionEl?.classList.contains('is-collapsed')) {
        sectionEl.classList.remove('is-collapsed');
        const trigger = sectionEl.querySelector('[data-action="toggle-panel-section"]');
        trigger?.setAttribute('aria-expanded', 'true');
      }
      render();
    });
  }

  previewToggleBtn?.addEventListener('click', () => {
    previewExpanded = !previewExpanded;
    previewToggleBtn.setAttribute('aria-expanded', String(previewExpanded));
    previewBlockEl?.classList.toggle('is-collapsed', !previewExpanded);
    if (previewStageEl) previewStageEl.hidden = !previewExpanded;
    if (previewExpanded) {
      const info = getCurrentTargetInfo();
      schedulePreviewRender(info, getSettingsForTarget(info)[0]);
    }
  });

  runBtn.addEventListener('click', () => {
    void runExport();
  });

  bus.on('selection:changed', () => {
    openOptionsIdx = -1;
    render();
  });
  bus.on('page:changed', () => {
    openOptionsIdx = -1;
    render();
  });
  bus.on('layer:structure-changed', render);
  bus.on('node:preview-updated', render);
  bus.on('history:applied', render);

  render();

  return { render };
}
