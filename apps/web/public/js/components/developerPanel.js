import {
  buildHandoffBundle,
  computeDevMeasurements,
  extractDesignTokens,
  extractNodeInspection,
  formatTokensCss,
  generateCssCode,
  generateEjsCode,
  generateHtmlCode,
  packageHandoffBundleAsZip,
  sanitizeExportFileName,
} from '/packages/editor-core/src/index.js';
import { getActivePage, getSelectedNodeIds } from '../core/state.js';
import { isDevModeActive } from '../core/modeController.js';
import { copyTextToClipboard } from '../core/clipboardCopy.js';
import { RESPONSIVE_VIEWPORT_PRESETS } from '../editor/developerOverlay.js';
import { initCustomDropdowns, setCustomDropdownValue } from './dropdown.js';

function readProjectMeta() {
  const el = typeof document !== 'undefined' ? document.getElementById('hf-frame-project-meta') : null;
  if (!el?.textContent) return {};
  try {
    return JSON.parse(el.textContent) || {};
  } catch {
    return {};
  }
}

function readCsrfToken() {
  return document.querySelector('meta[name="csrf-token"]')?.getAttribute('content') || '';
}

function clearAndRenderEmpty(container, text) {
  container.replaceChildren();
  const empty = document.createElement('p');
  empty.className = 'dev-empty-state';
  empty.textContent = text;
  container.appendChild(empty);
}

/**
 * Controller for HF Frame Developer Mode panel:
 * - Property inspection (Layout, Appearance, Typography, Measurements, Other) with click-to-copy
 * - Deterministic Code Inspection (CSS, HTML, EJS tabs) + Token CSS variable toggle
 * - Document Design Tokens view & copy
 * - Project Assets inspector (strict ownership / share endpoint URLs)
 * - Responsive viewport preview presets (non-mutating)
 * - Handoff Package ZIP download & Export Report
 */
export function initDeveloperPanel({ state, bus, devOverlay = null } = {}) {
  const panelEl = document.querySelector('[data-inspector-panel="dev"]');
  if (!panelEl) {
    return { refresh() {}, destroy() {} };
  }

  const customDropdownsApi = initCustomDropdowns({ root: panelEl, bus });
  const meta = readProjectMeta();
  const viewDropdownEl = panelEl.querySelector('[data-dropdown-role="dev-view"]');
  const subTabPanels = Array.from(panelEl.querySelectorAll('[data-dev-tabpanel]'));
  const codeTabButtons = Array.from(panelEl.querySelectorAll('[data-dev-code-tab]'));
  const presetDropdownEl = panelEl.querySelector('[data-dropdown-role="dev-preset"]');
  const presetNoteEl = panelEl.querySelector('[data-dev-preset-note]');
  const scopeButtons = Array.from(panelEl.querySelectorAll('[data-dev-scope]'));
  const useTokensCheckbox = panelEl.querySelector('[data-dev-use-tokens]');

  const selectionTitleEl = panelEl.querySelector('[data-dev-selection-title]');
  const layoutListEl = panelEl.querySelector('[data-dev-props="layout"]');
  const appearanceListEl = panelEl.querySelector('[data-dev-props="appearance"]');
  const typographyListEl = panelEl.querySelector('[data-dev-props="typography"]');
  const typographyWrapEl = panelEl.querySelector('[data-dev-section="typography"]');
  const measurementsListEl = panelEl.querySelector('[data-dev-props="measurements"]');
  const otherListEl = panelEl.querySelector('[data-dev-props="other"]');

  const codeOutputEl = panelEl.querySelector('[data-dev-code-output]');
  const copyCodeBtn = panelEl.querySelector('[data-dev-copy-code]');
  const statusFeedbackEl = panelEl.querySelector('[data-dev-feedback]');

  const tokensListEl = panelEl.querySelector('[data-dev-tokens-list]');
  const copyTokensBtn = panelEl.querySelector('[data-dev-copy-tokens]');

  const assetsListEl = panelEl.querySelector('[data-dev-assets-list]');
  const refreshAssetsBtn = panelEl.querySelector('[data-dev-refresh-assets]');

  const downloadZipBtn = panelEl.querySelector('[data-dev-download-handoff]');
  const reportListEl = panelEl.querySelector('[data-dev-handoff-report]');

  let activeSubTab = 'inspect';
  let activeCodeTab = 'css';
  let activeScope = 'selection';
  let useTokensInCss = false;
  let assetMetaMap = new Map();
  let fetchedAssetsList = [];
  let assetsLoadedOnce = false;
  let feedbackTimer = null;

  function showFeedback(message, { isError = false } = {}) {
    if (statusFeedbackEl) {
      statusFeedbackEl.textContent = message;
      statusFeedbackEl.classList.toggle('is-error', isError);
      statusFeedbackEl.hidden = false;
      if (feedbackTimer) clearTimeout(feedbackTimer);
      feedbackTimer = setTimeout(() => {
        statusFeedbackEl.hidden = true;
      }, 3200);
    }
    if (!isError) {
      bus?.emit?.('toast:show', { message });
    }
  }

  async function handleCopy(value, label) {
    const result = await copyTextToClipboard(value);
    if (result.ok) {
      showFeedback(`Copied ${label}`);
    } else {
      showFeedback(`Copy failed: ${result.error || 'Clipboard unavailable'}`, { isError: true });
    }
  }

  function buildPropertyRow(row) {
    const item = document.createElement('div');
    item.className = 'dev-prop-row';

    const labelEl = document.createElement('span');
    labelEl.className = 'dev-prop-label';
    labelEl.textContent = row.label;
    item.appendChild(labelEl);

    const valWrap = document.createElement('div');
    valWrap.className = 'dev-prop-value-wrap';

    if (row.swatch) {
      const swatch = document.createElement('span');
      swatch.className = 'dev-color-swatch';
      swatch.style.background = row.swatch;
      swatch.setAttribute('aria-hidden', 'true');
      valWrap.appendChild(swatch);
    }

    const valEl = document.createElement('code');
    valEl.className = `dev-prop-value${row.isMixed ? ' is-mixed' : ''}`;
    valEl.textContent = row.value;
    valEl.setAttribute('title', row.value);
    valWrap.appendChild(valEl);

    if (row.copyValue) {
      const copyBtn = document.createElement('button');
      copyBtn.type = 'button';
      copyBtn.className = 'dev-mini-copy-btn';
      copyBtn.textContent = 'Copy';
      copyBtn.setAttribute('aria-label', `Copy ${row.label}`);
      copyBtn.addEventListener('click', () => {
        void handleCopy(row.copyValue, row.label);
      });
      valWrap.appendChild(copyBtn);
    }

    item.appendChild(valWrap);
    return item;
  }

  function renderPropRows(container, rows, emptyText) {
    if (!container) return;
    if (!rows || rows.length === 0) {
      clearAndRenderEmpty(container, emptyText);
      return;
    }
    container.replaceChildren();
    for (const row of rows) {
      container.appendChild(buildPropertyRow(row));
    }
  }

  function getInspectionScope() {
    const page = getActivePage(state);
    const selectedIds = getSelectedNodeIds(state);
    const scopedIds = activeScope === 'selection' && selectedIds.length > 0 ? selectedIds : [];
    return {
      page,
      pageId: page?.id || null,
      selectedIds,
      scopedIds,
    };
  }

  function renderInspectTab() {
    const { pageId, selectedIds } = getInspectionScope();
    const model = extractNodeInspection(state.engine, state.documentId, pageId, selectedIds, assetMetaMap);
    const meas = pageId && selectedIds.length > 0
      ? computeDevMeasurements(state.engine, pageId, selectedIds)
      : null;

    if (selectionTitleEl) {
      if (model.mode === 'empty') {
        selectionTitleEl.textContent = `${model.pageName || 'Page'} · No selection`;
      } else if (model.mode === 'multi') {
        selectionTitleEl.textContent = `${model.selectionCount} layers selected`;
      } else {
        selectionTitleEl.textContent = `${model.nodeName} · ${model.nodeType}`;
      }
    }

    renderPropRows(layoutListEl, model.sections.layout, 'Select a layer to inspect layout geometry.');
    renderPropRows(appearanceListEl, model.sections.appearance, 'No visible fills, borders, or effects.');

    if (typographyWrapEl) {
      typographyWrapEl.hidden = model.sections.typography.length === 0;
    }
    renderPropRows(typographyListEl, model.sections.typography, 'Not a text layer.');

    const measRows = [];
    if (meas?.hasSelection) {
      measRows.push({
        key: 'boxSize',
        label: 'Box Size',
        value: `${meas.selectionBounds.width} × ${meas.selectionBounds.height}px`,
        copyValue: `width: ${meas.selectionBounds.width}px; height: ${meas.selectionBounds.height}px;`,
      });
      if (meas.parentDistances) {
        const pd = meas.parentDistances;
        const insetSummary = `${pd.top}px ${pd.right}px ${pd.bottom}px ${pd.left}px`;
        measRows.push({
          key: 'parentInsets',
          label: `To ${pd.parentName}`,
          value: insetSummary,
          copyValue: insetSummary,
        });
      }
      for (const gap of meas.siblingDistances) {
        measRows.push({
          key: `gap-${gap.direction}-${gap.targetId}`,
          label: `Gap ${gap.direction} (${gap.targetName})`,
          value: `${gap.distance}px`,
          copyValue: `${gap.distance}px`,
        });
      }
      if (meas.alignments.length > 0) {
        measRows.push({
          key: 'alignments',
          label: 'Aligned With',
          value: meas.alignments.slice(0, 3).map((a) => `${a.relation} → ${a.targetName}`).join(', '),
          copyValue: '',
        });
      }
    }
    renderPropRows(measurementsListEl, measRows, 'Select a layer to measure parent & sibling spacing.');
    renderPropRows(otherListEl, model.sections.other, 'No layer metadata available.');
  }

  function buildCodeOutput() {
    const { pageId, scopedIds } = getInspectionScope();
    if (activeCodeTab === 'html') {
      return generateHtmlCode(state.engine, state.documentId, {
        pageId,
        nodeIds: scopedIds,
        assetMetaMap,
      }).code;
    }
    if (activeCodeTab === 'ejs') {
      return generateEjsCode(state.engine, state.documentId, {
        pageId,
        nodeIds: scopedIds,
        assetMetaMap,
      }).code;
    }
    return generateCssCode(state.engine, state.documentId, {
      pageId,
      nodeIds: scopedIds,
      useTokens: useTokensInCss,
    }).code;
  }

  function renderCodeTab() {
    for (const btn of codeTabButtons) {
      const isActive = btn.dataset.devCodeTab === activeCodeTab;
      btn.classList.toggle('is-active', isActive);
      btn.setAttribute('aria-selected', String(isActive));
    }
    if (copyCodeBtn) {
      copyCodeBtn.textContent = `Copy ${activeCodeTab.toUpperCase()}`;
    }
    if (codeOutputEl) {
      codeOutputEl.textContent = buildCodeOutput();
    }
  }

  function renderTokensTab() {
    if (!tokensListEl) return;
    const { pageId, scopedIds } = getInspectionScope();
    const tokens = extractDesignTokens(state.engine, state.documentId, {
      pageId,
      nodeIds: scopedIds,
    });
    if (tokens.allTokens.length === 0) {
      clearAndRenderEmpty(tokensListEl, 'No reusable design tokens found in current scope.');
      return;
    }

    tokensListEl.replaceChildren();
    for (const tok of tokens.allTokens) {
      const row = document.createElement('div');
      row.className = 'dev-prop-row dev-token-row';

      const nameEl = document.createElement('code');
      nameEl.className = 'dev-token-name';
      nameEl.textContent = tok.name;
      row.appendChild(nameEl);

      const right = document.createElement('div');
      right.className = 'dev-prop-value-wrap';

      if (tok.category === 'color' || tok.category === 'gradient') {
        const swatch = document.createElement('span');
        swatch.className = 'dev-color-swatch';
        swatch.style.background = tok.value;
        swatch.setAttribute('aria-hidden', 'true');
        right.appendChild(swatch);
      }

      const valEl = document.createElement('code');
      valEl.className = 'dev-prop-value';
      valEl.textContent = tok.value;
      right.appendChild(valEl);

      const copyBtn = document.createElement('button');
      copyBtn.type = 'button';
      copyBtn.className = 'dev-mini-copy-btn';
      copyBtn.textContent = 'Copy';
      copyBtn.addEventListener('click', () => {
        void handleCopy(`var(${tok.name})`, tok.name);
      });
      right.appendChild(copyBtn);

      row.appendChild(right);
      tokensListEl.appendChild(row);
    }
  }

  async function loadProjectAssets() {
    if (state?.workspaceBackend?.isDemoMode?.()) {
      try {
        fetchedAssetsList = await state.workspaceBackend.listImageAssets();
        assetMetaMap = new Map(fetchedAssetsList.map((a) => [a.id, a]));
      } catch {
        fetchedAssetsList = [];
        assetMetaMap = new Map();
      }
      renderAssetsTab();
      return;
    }

    const currentMeta = readProjectMeta();
    if (!currentMeta?.id || currentMeta?.isSharedEditor) {
      renderAssetsTab();
      return;
    }
    try {
      const res = await fetch(`/api/projects/${encodeURIComponent(currentMeta.id)}/assets`, {
        headers: { Accept: 'application/json' },
      });
      if (!res.ok) {
        renderAssetsTab();
        return;
      }
      const data = await res.json();
      fetchedAssetsList = Array.isArray(data.assets) ? data.assets : [];
      assetMetaMap = new Map(fetchedAssetsList.map((a) => [a.id, a]));
      renderAssetsTab();
    } catch {
      renderAssetsTab();
    }
  }

  function renderAssetsTab() {
    if (!assetsListEl) return;
    const currentMeta = readProjectMeta();
    const { pageId } = getInspectionScope();
    const doc = state.engine.getReadonlyDocument?.(state.documentId) || state.engine.getDocument(state.documentId);
    const bundle = buildHandoffBundle(state.engine, state.documentId, {
      pageId: pageId || doc?.activePageId,
      assets: fetchedAssetsList,
      projectTitle: currentMeta.title || doc?.name || 'Untitled',
    });

    if (!bundle.assets || bundle.assets.length === 0) {
      clearAndRenderEmpty(assetsListEl, 'No image assets referenced in the active page.');
      return;
    }

    assetsListEl.replaceChildren();
    const assetBaseUrl = currentMeta.assetBaseUrl || '/api/assets';
    for (const asset of bundle.assets) {
      const card = document.createElement('div');
      card.className = 'dev-asset-card';

      const mappedMeta = assetMetaMap.get(asset.assetId);
      const rawUrl = asset.sourceUrl || mappedMeta?.url || '';
      const imgUrl = (rawUrl.startsWith('/api/') || rawUrl.startsWith('blob:'))
        ? rawUrl
        : `${assetBaseUrl.replace(/\/+$/, '')}/${encodeURIComponent(asset.assetId)}`;

      const thumb = document.createElement('img');
      thumb.className = 'dev-asset-thumb';
      thumb.src = imgUrl;
      thumb.alt = asset.fileName;
      thumb.loading = 'lazy';
      card.appendChild(thumb);

      const info = document.createElement('div');
      info.className = 'dev-asset-info';

      const title = document.createElement('span');
      title.className = 'dev-asset-name';
      title.textContent = asset.fileName;
      info.appendChild(title);

      const details = document.createElement('span');
      details.className = 'dev-asset-meta';
      const parts = [];
      if (asset.mimeType) parts.push(asset.mimeType);
      if (asset.width && asset.height) parts.push(`${asset.width}×${asset.height}`);
      if (Number.isFinite(asset.byteSize)) parts.push(`${Math.max(1, Math.round(asset.byteSize / 1024))} KB`);
      details.textContent = parts.join(' · ') || asset.assetId;
      info.appendChild(details);

      const actions = document.createElement('div');
      actions.className = 'dev-asset-actions';

      const dlLink = document.createElement('a');
      dlLink.className = 'dev-mini-copy-btn';
      dlLink.href = imgUrl;
      dlLink.setAttribute('download', asset.fileName || `${asset.assetId}`);
      dlLink.textContent = 'Download';
      actions.appendChild(dlLink);

      const copyUrlBtn = document.createElement('button');
      copyUrlBtn.type = 'button';
      copyUrlBtn.className = 'dev-mini-copy-btn';
      copyUrlBtn.textContent = 'Copy Ref';
      copyUrlBtn.addEventListener('click', () => {
        void handleCopy(imgUrl, asset.fileName || 'asset URL');
      });
      actions.appendChild(copyUrlBtn);

      info.appendChild(actions);
      card.appendChild(info);
      assetsListEl.appendChild(card);
    }
  }

  function renderHandoffTab() {
    if (!reportListEl) return;
    const { pageId, scopedIds } = getInspectionScope();
    const doc = state.engine.getReadonlyDocument?.(state.documentId) || state.engine.getDocument(state.documentId);
    const bundle = buildHandoffBundle(state.engine, state.documentId, {
      pageId: pageId || doc?.activePageId,
      nodeIds: scopedIds,
      assets: fetchedAssetsList,
      projectTitle: meta.title || doc?.name || 'Untitled',
    });

    reportListEl.replaceChildren();
    const summary = document.createElement('div');
    summary.className = 'dev-report-summary';
    summary.textContent = `Ready: ${bundle.report.nodeCount} nodes · ${bundle.report.tokenCount} tokens · ${bundle.report.assetCount} assets · ZIP (${bundle.files.length + bundle.assets.length} files)`;
    reportListEl.appendChild(summary);

    const addGroup = (heading, items) => {
      if (!items || items.length === 0) return;
      const h = document.createElement('h4');
      h.className = 'dev-report-heading';
      h.textContent = heading;
      reportListEl.appendChild(h);

      const ul = document.createElement('ul');
      ul.className = 'dev-report-list';
      for (const text of items) {
        const li = document.createElement('li');
        li.textContent = text;
        ul.appendChild(li);
      }
      reportListEl.appendChild(ul);
    };

    addGroup('Supported', bundle.report.supported);
    addGroup('Approximations', bundle.report.approximated);
    addGroup('Not Exported', bundle.report.unsupported);
  }

  async function downloadHandoffZip() {
    const currentMeta = readProjectMeta();
    const { pageId, scopedIds } = getInspectionScope();
    const doc = state.engine.getReadonlyDocument?.(state.documentId) || state.engine.getDocument(state.documentId);
    const projectTitle = currentMeta.title || doc?.name || 'hf-frame-handoff';
    const zipFilename = sanitizeExportFileName(`${projectTitle}-handoff`, { extension: 'zip' });

    if (state?.workspaceBackend?.isDemoMode?.()) {
      const blob = await state.workspaceBackend.buildDemoHandoffZipBlob(state.engine, state.documentId, {
        pageId,
        nodeIds: scopedIds,
        projectTitle,
        assetsList: fetchedAssetsList,
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = zipFilename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      showFeedback(`Downloaded ${zipFilename}`);
      return;
    }

    const endpoint = currentMeta.handoffEndpoint
      || (currentMeta.isSharedEditor
        ? `/api/share/frame/${encodeURIComponent(currentMeta.urlId || currentMeta.id)}/handoff`
        : (currentMeta.id ? `/api/projects/${encodeURIComponent(currentMeta.id)}/handoff` : null));

    let blob = null;
    if (endpoint) {
      try {
        const res = await fetch(endpoint, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-CSRF-Token': readCsrfToken(),
          },
          body: JSON.stringify({
            pageId,
            nodeIds: scopedIds,
          }),
        });
        if (res.ok) {
          blob = await res.blob();
        }
      } catch {
        // Fallback safely to client-side pure ZIP packaging when server unreachable
      }
    }

    if (!blob) {
      const bundle = buildHandoffBundle(state.engine, state.documentId, {
        pageId,
        nodeIds: scopedIds,
        assets: fetchedAssetsList,
        projectTitle,
      });
      const zipBytes = packageHandoffBundleAsZip(bundle, null);
      blob = new Blob([zipBytes], { type: 'application/zip' });
    }

    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = zipFilename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    showFeedback(`Downloaded ${zipFilename}`);
  }

  function renderActiveSubTab() {
    if (!isDevModeActive(state)) return;

    if (viewDropdownEl) {
      setCustomDropdownValue(viewDropdownEl, activeSubTab, { emitChange: false });
    }
    for (const panel of subTabPanels) {
      panel.hidden = panel.dataset.devTabpanel !== activeSubTab;
    }
    for (const sBtn of scopeButtons) {
      const isActive = sBtn.dataset.devScope === activeScope;
      sBtn.classList.toggle('is-active', isActive);
      sBtn.setAttribute('aria-pressed', String(isActive));
    }

    if (activeSubTab === 'inspect') renderInspectTab();
    else if (activeSubTab === 'code') renderCodeTab();
    else if (activeSubTab === 'tokens') renderTokensTab();
    else if (activeSubTab === 'assets') renderAssetsTab();
    else if (activeSubTab === 'handoff') renderHandoffTab();
  }

  function applyPresetSelection(presetId) {
    const resolved = presetId || 'canvas';
    devOverlay?.setViewportPreset?.(resolved);
    const spec = RESPONSIVE_VIEWPORT_PRESETS[resolved];
    if (presetNoteEl) {
      presetNoteEl.textContent = spec?.width
        ? `Non-mutating ${spec.width}×${spec.height}px preview guide`
        : 'Inspecting document canvas coordinates';
    }
  }

  const onViewDropdownChange = (event) => {
    const nextView = event?.detail?.value || viewDropdownEl?.dataset?.value || 'inspect';
    activeSubTab = nextView;
    if (activeSubTab === 'assets' && !assetsLoadedOnce) {
      assetsLoadedOnce = true;
      void loadProjectAssets();
    }
    renderActiveSubTab();
  };

  viewDropdownEl?.addEventListener('change', onViewDropdownChange);

  for (const btn of codeTabButtons) {
    btn.addEventListener('click', () => {
      activeCodeTab = btn.dataset.devCodeTab || 'css';
      renderCodeTab();
    });
  }

  for (const sBtn of scopeButtons) {
    sBtn.addEventListener('click', () => {
      activeScope = sBtn.dataset.devScope || 'selection';
      renderActiveSubTab();
    });
  }

  if (useTokensCheckbox) {
    useTokensCheckbox.addEventListener('change', () => {
      useTokensInCss = Boolean(useTokensCheckbox.checked);
      if (activeSubTab === 'code') renderCodeTab();
    });
  }

  const onPresetDropdownChange = (event) => {
    const presetId = event?.detail?.value || presetDropdownEl?.dataset?.value || 'canvas';
    applyPresetSelection(presetId);
  };

  presetDropdownEl?.addEventListener('change', onPresetDropdownChange);

  copyCodeBtn?.addEventListener('click', () => {
    const code = buildCodeOutput();
    void handleCopy(code, `${activeCodeTab.toUpperCase()} code`);
  });

  copyTokensBtn?.addEventListener('click', () => {
    const { pageId, scopedIds } = getInspectionScope();
    const tokens = extractDesignTokens(state.engine, state.documentId, { pageId, nodeIds: scopedIds });
    void handleCopy(formatTokensCss(tokens), 'CSS Design Tokens');
  });

  refreshAssetsBtn?.addEventListener('click', () => {
    void loadProjectAssets();
  });

  downloadZipBtn?.addEventListener('click', () => {
    void downloadHandoffZip();
  });

  const unsubs = [];
  if (bus) {
    unsubs.push(bus.on('dev:mode-changed', ({ isDev }) => {
      if (isDev) {
        if (!assetsLoadedOnce) {
          assetsLoadedOnce = true;
          void loadProjectAssets();
        }
        renderActiveSubTab();
      }
    }));
    unsubs.push(bus.on('selection:changed', renderActiveSubTab));
    unsubs.push(bus.on('page:changed', renderActiveSubTab));
    unsubs.push(bus.on('layer:updated', renderActiveSubTab));
    unsubs.push(bus.on('layer:structure-changed', renderActiveSubTab));
    unsubs.push(bus.on('history:applied', renderActiveSubTab));
  }

  return {
    refresh: renderActiveSubTab,
    destroy() {
      if (feedbackTimer) clearTimeout(feedbackTimer);
      viewDropdownEl?.removeEventListener('change', onViewDropdownChange);
      presetDropdownEl?.removeEventListener('change', onPresetDropdownChange);
      customDropdownsApi?.destroy?.();
      for (const unsub of unsubs) {
        if (typeof unsub === 'function') unsub();
      }
    },
  };
}
