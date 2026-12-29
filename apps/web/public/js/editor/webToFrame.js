import { createDocumentEngine } from '/packages/document-engine/src/index.js';
import { createCanvasEngine } from '/packages/canvas-engine/src/index.js';
import { placeWebToFrameNodes } from '/packages/editor-core/src/index.js';
import { createImageCache } from './imageCache.js';
import { loadCustomFonts } from '../core/fontLoader.js';

function readCsrfToken() {
  return document.querySelector('meta[name="csrf-token"]')?.getAttribute('content') || '';
}

function readProjectMeta() {
  const el = document.getElementById('hf-frame-project-meta');
  if (!el || !el.textContent) return null;
  try {
    return JSON.parse(el.textContent);
  } catch {
    return null;
  }
}

function validateClientWebUrl(raw) {
  const trimmed = String(raw || '').trim();
  if (!trimmed) {
    return { valid: false, message: 'Enter a public website URL (e.g. https://example.com).' };
  }
  let parsed;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { valid: false, message: 'Invalid URL format. Include http:// or https://.' };
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return { valid: false, message: 'Only http:// and https:// URLs are supported.' };
  }
  if (parsed.username || parsed.password) {
    return { valid: false, message: 'URLs with embedded username/password credentials are not allowed.' };
  }
  const host = parsed.hostname.toLowerCase();
  if (
    host === 'localhost'
    || host === '127.0.0.1'
    || host === '::1'
    || host.endsWith('.local')
    || host.endsWith('.internal')
  ) {
    return { valid: false, message: 'Local or private network addresses cannot be captured.' };
  }
  return { valid: true, normalizedUrl: parsed.toString() };
}

export function initWebToFrame({ state, bus, tabsApi } = {}) {
  const panelRoot = document.querySelector('[data-web-to-frame-panel]');
  const modalBackdrop = document.querySelector('[data-component="web-to-frame-modal"]');
  if (!panelRoot && !modalBackdrop) return null;

  const formEl = panelRoot?.querySelector('[data-wtf-form]');
  const urlInput = panelRoot?.querySelector('[data-wtf-url-input]');
  const vpDesktopInput = panelRoot?.querySelector('[data-wtf-vp-desktop]');
  const vpMobileInput = panelRoot?.querySelector('[data-wtf-vp-mobile]');
  const errorBox = panelRoot?.querySelector('[data-wtf-error]');
  const submitBtn = panelRoot?.querySelector('[data-wtf-submit]');
  const progressCard = panelRoot?.querySelector('[data-wtf-progress]');
  const progressTitle = panelRoot?.querySelector('[data-wtf-progress-title]');
  const progressDetail = panelRoot?.querySelector('[data-wtf-progress-detail]');
  const reopenBtn = panelRoot?.querySelector('[data-wtf-reopen-preview]');
  const engineStatusEl = panelRoot?.querySelector('[data-wtf-engine-status]');

  const previewUrlEl = modalBackdrop?.querySelector('[data-wtf-preview-url]');
  const visualWorkspace = modalBackdrop?.querySelector('[data-wtf-visual-workspace]');
  const refImgEl = modalBackdrop?.querySelector('[data-wtf-ref-img]');
  const refMetaEl = modalBackdrop?.querySelector('[data-wtf-ref-meta]');
  const previewCanvas = modalBackdrop?.querySelector('[data-wtf-preview-canvas]');
  const canvasMetaEl = modalBackdrop?.querySelector('[data-wtf-canvas-meta]');
  const statNodesEl = modalBackdrop?.querySelector('[data-wtf-stat-nodes]');
  const statAssetsEl = modalBackdrop?.querySelector('[data-wtf-stat-assets]');
  const statTextEl = modalBackdrop?.querySelector('[data-wtf-stat-text]');
  const statImagesEl = modalBackdrop?.querySelector('[data-wtf-stat-images]');
  const layerTreeEl = modalBackdrop?.querySelector('[data-wtf-layer-tree]');
  const diagnosticsSummaryEl = modalBackdrop?.querySelector('[data-wtf-diag-summary]');
  const diagnosticsEl = modalBackdrop?.querySelector('[data-wtf-diagnostics]');
  const respSummaryEl = modalBackdrop?.querySelector('[data-wtf-resp-summary]');
  const responsiveEl = modalBackdrop?.querySelector('[data-wtf-responsive]');
  const titleInput = modalBackdrop?.querySelector('[data-wtf-title-input]');
  const confirmErrorEl = modalBackdrop?.querySelector('[data-wtf-confirm-error]');
  const confirmCurrentBtn = modalBackdrop?.querySelector('[data-wtf-confirm-current]');
  const confirmNewBtn = modalBackdrop?.querySelector('[data-wtf-confirm-new]');
  const vpSwitchButtons = Array.from(modalBackdrop?.querySelectorAll('[data-wtf-view-vp]') || []);
  const compareSwitchButtons = Array.from(modalBackdrop?.querySelectorAll('[data-wtf-compare-mode]') || []);
  const detailTabButtons = Array.from(modalBackdrop?.querySelectorAll('[data-wtf-detail-tab]') || []);
  const detailPanels = Array.from(modalBackdrop?.querySelectorAll('[data-wtf-detail-panel]') || []);

  let activePreview = null;
  let activePreviewViewport = 'desktop';
  let activeCompareMode = 'split';
  let activeDetailTab = 'layers';
  let previewCanvasEngine = null;
  let previewImageCache = null;
  let isCapturing = false;
  let isConfirming = false;

  const isDemoMode = () => Boolean(state?.workspaceBackend?.isDemoMode?.());
  const getWtfApiBase = () => (isDemoMode() ? '/api/demo/web-to-frame' : '/api/web-to-frame');

  function setPanelError(message = '') {
    if (!errorBox) return;
    if (!message) {
      errorBox.textContent = '';
      errorBox.hidden = true;
      return;
    }
    errorBox.textContent = message;
    errorBox.hidden = false;
  }

  function setConfirmError(message = '') {
    if (!confirmErrorEl) return;
    if (!message) {
      confirmErrorEl.textContent = '';
      confirmErrorEl.hidden = true;
      return;
    }
    confirmErrorEl.textContent = message;
    confirmErrorEl.hidden = false;
  }

  function setCapturingState(capturing, stepTitle = 'Capturing website...', stepDetail = 'Running isolated browser capture & style extraction') {
    isCapturing = capturing;
    if (submitBtn) submitBtn.disabled = capturing;
    if (urlInput) urlInput.disabled = capturing;
    if (progressCard) progressCard.hidden = !capturing;
    if (progressTitle) progressTitle.textContent = stepTitle;
    if (progressDetail) progressDetail.textContent = stepDetail;
  }

  function syncInsertCurrentAvailability() {
    if (!confirmCurrentBtn) return;
    const meta = readProjectMeta();
    const canInsertHere = Boolean(
      !state?.isReadOnly
      && state?.activeBottomMode !== 'dev'
      && state?.documentId
      && state?.engine?.getDocument?.(state.documentId)?.activePageId
      && meta?.canEdit !== false,
    );
    confirmCurrentBtn.disabled = !canInsertHere || isConfirming;
    confirmCurrentBtn.hidden = Boolean(state?.isReadOnly);
  }

  function renderLayerTree(previewData, viewportKey) {
    if (!layerTreeEl || !previewData?.snapshot) return;
    const tempEngine = createDocumentEngine();
    tempEngine.deserializeDocument(previewData.snapshot);
    const pageSummary = (previewData.pagesSummary || []).find((p) => p.key === viewportKey)
      || (previewData.pagesSummary || [])[0];
    if (!pageSummary) {
      layerTreeEl.replaceChildren();
      return;
    }

    const flattened = tempEngine.flattenNodeTree(pageSummary.pageId);
    const frag = document.createDocumentFragment();
    for (const entry of flattened.slice(0, 250)) {
      const row = document.createElement('div');
      row.className = 'wtf-layer-row';
      row.setAttribute('role', 'listitem');
      row.dataset.depth = String(Math.min(10, entry.depth || 0));

      const badge = document.createElement('span');
      badge.className = 'wtf-node-type-badge';
      badge.textContent = entry.node.type;

      const label = document.createElement('span');
      label.className = 'wtf-layer-name';
      label.textContent = entry.node.name;

      const dims = document.createElement('span');
      dims.className = 'wtf-layer-dims';
      dims.textContent = `${Math.round(entry.node.size.width)}×${Math.round(entry.node.size.height)}`;

      row.append(badge, label, dims);
      frag.appendChild(row);
    }

    if (flattened.length > 250) {
      const note = document.createElement('div');
      note.className = 'wtf-layer-more';
      note.textContent = `+ ${flattened.length - 250} more layers will be included on import`;
      frag.appendChild(note);
    }

    layerTreeEl.replaceChildren(frag);
  }

  function renderDiagnostics(previewData) {
    if (!diagnosticsEl) return;
    const list = Array.isArray(previewData?.diagnostics) ? previewData.diagnostics : [];
    const counts = {
      reconstructed: 0,
      approximated: 0,
      unsupported: 0,
      failedExtraction: 0,
    };
    for (const item of list) {
      if (counts[item.category] !== undefined) counts[item.category] += 1;
    }

    if (diagnosticsSummaryEl) {
      const aStats = previewData?.assetStats;
      const fmtParts = [];
      if (aStats?.formatCounts) {
        for (const [mime, cnt] of Object.entries(aStats.formatCounts)) {
          const short = mime.replace(/^image\/|^font\//, '').toUpperCase();
          fmtParts.push(`${cnt} ${short}`);
        }
      }
      const extra = fmtParts.length > 0 ? ` · Formats: ${fmtParts.join(', ')}` : '';
      diagnosticsSummaryEl.textContent = `${counts.reconstructed} Reconstructed · ${counts.approximated} Approximated · ${counts.unsupported} Unsupported · ${counts.failedExtraction} Failed Assets${extra}`;
    }

    const labelMap = {
      reconstructed: 'Reconstructed',
      approximated: 'Approximated',
      unsupported: 'Unsupported',
      failedExtraction: 'Failed Extraction',
    };

    const groupOrder = ['Fonts', 'Layout', 'Effects', 'Motion', 'Embedded Content', 'Assets', 'General'];
    const inferGroup = (item) => {
      if (item.group && groupOrder.includes(item.group)) return item.group;
      const code = String(item.code || '').toUpperCase();
      if (item.fontFamily || code.includes('FONT')) return 'Fonts';
      if (code.includes('TRANSITION') || code.includes('ANIMATION')) return 'Motion';
      if (code.includes('IFRAME') || code.includes('TAG_')) return 'Embedded Content';
      if (code.includes('GRADIENT') || code.includes('FILTER') || code.includes('BLUR') || code.includes('RADIUS')) return 'Effects';
      if (code.includes('IMAGE') || code.includes('SVG') || code.includes('ASSET')) return 'Assets';
      if (code.includes('GRID') || code.includes('STICKY') || code.includes('FIXED') || code.includes('HEIGHT') || code.includes('DOM_') || code.includes('DEPTH') || code.includes('VIEWPORT')) return 'Layout';
      return 'General';
    };

    const grouped = new Map();
    const seen = new Set();
    for (const item of list) {
      const groupName = inferGroup(item);
      const dedupeKey = `${groupName}:${item.category}:${item.code}:${item.selector || ''}:${item.message || ''}`;
      if (seen.has(dedupeKey)) continue;
      seen.add(dedupeKey);
      if (!grouped.has(groupName)) grouped.set(groupName, []);
      grouped.get(groupName).push(item);
    }

    const frag = document.createDocumentFragment();
    for (const groupName of groupOrder) {
      const items = grouped.get(groupName);
      if (!items || items.length === 0) continue;

      const section = document.createElement('div');
      section.className = 'wtf-diag-group';

      const head = document.createElement('div');
      head.className = 'wtf-diag-group-head';
      const title = document.createElement('span');
      title.className = 'wtf-diag-group-title';
      title.textContent = groupName;
      const badge = document.createElement('span');
      badge.className = 'wtf-diag-group-count';
      badge.textContent = String(items.length);
      head.append(title, badge);
      section.appendChild(head);

      for (const item of items.slice(0, 40)) {
        const row = document.createElement('div');
        row.className = `wtf-diag-row is-${item.category || 'approximated'}`;
        row.setAttribute('role', 'listitem');

        const pill = document.createElement('span');
        pill.className = 'wtf-diag-tag';
        pill.textContent = labelMap[item.category] || 'Notice';

        const msgWrap = document.createElement('div');
        msgWrap.className = 'wtf-diag-body';

        const msg = document.createElement('span');
        msg.className = 'wtf-diag-message';
        msg.textContent = item.message || item.code || '';
        msgWrap.appendChild(msg);

        if (item.selector) {
          const sel = document.createElement('span');
          sel.className = 'wtf-diag-selector';
          sel.textContent = item.selector;
          msgWrap.appendChild(sel);
        }

        row.append(pill, msgWrap);
        section.appendChild(row);
      }

      frag.appendChild(section);
    }

    if (list.length === 0) {
      const empty = document.createElement('p');
      empty.className = 'wtf-empty-hint';
      empty.textContent = 'No warnings or skipped elements reported.';
      frag.appendChild(empty);
    }

    diagnosticsEl.replaceChildren(frag);
  }

  function renderResponsiveDiff(previewData) {
    if (!responsiveEl) return;
    const resp = previewData?.responsive;
    if (respSummaryEl) {
      respSummaryEl.textContent = resp?.summary || 'Responsive summary unavailable.';
    }
    const diffs = Array.isArray(resp?.differences) ? resp.differences : [];
    const frag = document.createDocumentFragment();
    for (const d of diffs) {
      const row = document.createElement('div');
      row.className = 'wtf-resp-item';
      row.setAttribute('role', 'listitem');
      row.textContent = d.message || '';
      frag.appendChild(row);
    }
    if (diffs.length === 0) {
      const hint = document.createElement('p');
      hint.className = 'wtf-empty-hint';
      hint.textContent = 'Capture both Desktop and Mobile viewports to compare responsive layout differences.';
      frag.appendChild(hint);
    }
    responsiveEl.replaceChildren(frag);
  }

  function renderReconstructedPreviewCanvas(previewData, viewportKey) {
    if (!previewCanvas || !previewData?.snapshot) return;

    const ctx = previewCanvas.getContext('2d');
    if (!ctx) return;

    const tempEngine = createDocumentEngine();
    tempEngine.deserializeDocument(previewData.snapshot);
    const pageSummary = (previewData.pagesSummary || []).find((p) => p.key === viewportKey)
      || (previewData.pagesSummary || [])[0];
    if (!pageSummary) return;

    tempEngine.setActivePage(previewData.snapshot.document.id, pageSummary.pageId);
    const rootNode = tempEngine.getNode(pageSummary.rootFrameId);
    const docW = Math.max(200, Number(rootNode?.size?.width || 1440));
    const docH = Math.max(200, Number(rootNode?.size?.height || 900));

    const maxDisplayW = viewportKey === 'mobile' ? 390 : 560;
    const zoom = Math.min(1, maxDisplayW / docW);
    const pxW = Math.max(120, Math.round(docW * zoom));
    const pxH = Math.max(120, Math.round(docH * zoom));

    previewCanvas.width = pxW;
    previewCanvas.height = pxH;

    const assetBaseUrl = `${getWtfApiBase()}/previews/${encodeURIComponent(previewData.previewId)}/assets`;
    previewCanvasEngine?.destroy?.();
    previewImageCache = createImageCache({
      baseUrl: assetBaseUrl,
      onLoad: () => {
        previewCanvasEngine?.requestRender?.();
      },
    });
    previewImageCache.preloadAssets(previewData.assets || []);

    previewCanvasEngine = createCanvasEngine({
      ctx,
      canvas: previewCanvas,
      documentEngine: tempEngine,
      documentId: previewData.snapshot.document.id,
      camera: { x: 0, y: 0, zoom },
      viewport: { width: pxW, height: pxH, dpr: 1 },
      grid: { enabled: false },
      showFrameLabels: false,
      autoStart: false,
      imageProvider: (assetId) => previewImageCache.getImageEntry(assetId),
    });
    if (Array.isArray(previewData.fonts) && previewData.fonts.length > 0) {
      void loadCustomFonts(previewData.fonts, {
        baseUrl: assetBaseUrl,
        onLoad: () => previewCanvasEngine?.requestRender?.(),
      });
    }
    previewCanvasEngine.renderNow();

    if (canvasMetaEl) {
      canvasMetaEl.textContent = `${Math.round(docW)}×${Math.round(docH)}px · ${pageSummary.stats?.nodeCount || 0} nodes`;
    }
  }

  function updatePreviewViewport(viewportKey) {
    if (!activePreview) return;
    const hasDesktop = Boolean(activePreview.viewports?.desktop);
    const hasMobile = Boolean(activePreview.viewports?.mobile);
    let resolvedKey = viewportKey;
    if (resolvedKey === 'desktop' && !hasDesktop && hasMobile) resolvedKey = 'mobile';
    if (resolvedKey === 'mobile' && !hasMobile && hasDesktop) resolvedKey = 'desktop';
    activePreviewViewport = resolvedKey;

    for (const btn of vpSwitchButtons) {
      const key = btn.dataset.wtfViewVp;
      const available = key === 'desktop' ? hasDesktop : hasMobile;
      btn.disabled = !available;
      btn.classList.toggle('is-active', key === activePreviewViewport);
    }

    const shot = activePreview.screenshots?.[activePreviewViewport];
    if (refImgEl) {
      if (shot) {
        refImgEl.src = shot;
        refImgEl.hidden = false;
      } else {
        refImgEl.removeAttribute('src');
        refImgEl.hidden = true;
      }
    }
    const vpInfo = activePreview.viewports?.[activePreviewViewport];
    if (refMetaEl) {
      refMetaEl.textContent = vpInfo ? `${vpInfo.width}×${vpInfo.documentHeight}px` : '';
    }

    renderReconstructedPreviewCanvas(activePreview, activePreviewViewport);
    renderLayerTree(activePreview, activePreviewViewport);
  }

  function setCompareMode(mode) {
    activeCompareMode = mode;
    if (visualWorkspace) {
      visualWorkspace.dataset.compareMode = mode;
    }
    for (const btn of compareSwitchButtons) {
      btn.classList.toggle('is-active', btn.dataset.wtfCompareMode === mode);
    }
  }

  function setDetailTab(tabId) {
    activeDetailTab = tabId;
    for (const btn of detailTabButtons) {
      const active = btn.dataset.wtfDetailTab === tabId;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-selected', String(active));
    }
    for (const p of detailPanels) {
      p.hidden = p.dataset.wtfDetailPanel !== tabId;
    }
  }

  function openPreviewModal(previewData) {
    activePreview = previewData;
    if (reopenBtn) reopenBtn.hidden = false;
    if (!modalBackdrop) return;

    setConfirmError('');
    if (previewUrlEl) previewUrlEl.textContent = previewData.sourceUrl || '';
    if (titleInput) titleInput.value = previewData.defaultTitle || 'Web Import';

    if (statNodesEl) statNodesEl.textContent = String(previewData.totals?.nodeCount || 0);
    if (statAssetsEl) statAssetsEl.textContent = String(previewData.totals?.assetCount || 0);
    if (statTextEl) statTextEl.textContent = String(previewData.totals?.textCount || 0);
    if (statImagesEl) statImagesEl.textContent = String((previewData.totals?.imageCount || 0) + (previewData.totals?.svgCount || 0));

    renderDiagnostics(previewData);
    renderResponsiveDiff(previewData);
    setCompareMode(activeCompareMode);
    setDetailTab('layers');
    updatePreviewViewport(previewData.viewports?.desktop ? 'desktop' : 'mobile');
    syncInsertCurrentAvailability();

    modalBackdrop.hidden = false;
    titleInput?.focus();
  }

  async function cancelAndCloseModal() {
    const closingId = activePreview?.previewId || null;
    if (modalBackdrop) modalBackdrop.hidden = true;
    previewCanvasEngine?.destroy?.();
    previewCanvasEngine = null;
    previewImageCache = null;

    if (closingId) {
      activePreview = null;
      if (reopenBtn) reopenBtn.hidden = true;
      try {
        await fetch(`${getWtfApiBase()}/previews/${encodeURIComponent(closingId)}`, {
          method: 'DELETE',
          headers: { 'X-CSRF-Token': readCsrfToken() },
        });
      } catch {
        // ignore best-effort cleanup on close
      }
    }
  }

  async function confirmImport(mode) {
    if (!activePreview || isConfirming) return;
    isConfirming = true;
    setConfirmError('');
    if (confirmNewBtn) confirmNewBtn.disabled = true;
    if (confirmCurrentBtn) confirmCurrentBtn.disabled = true;

    try {
      const requestedTitle = titleInput?.value?.trim() || activePreview.defaultTitle || 'Web Import';

      if (isDemoMode()) {
        const res = await fetch('/api/demo/web-to-frame/package', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-CSRF-Token': readCsrfToken(),
          },
          body: JSON.stringify({
            previewId: activePreview.previewId,
          }),
        });

        const body = await res.json().catch(() => ({}));
        if (!res.ok) {
          setConfirmError(body?.error || 'Could not package Demo Web to Frame import.');
          return;
        }

        const committed = await state.workspaceBackend.commitDemoWebToFramePackage(body, {
          mode,
          title: requestedTitle,
        });

        activePreview = null;
        if (reopenBtn) reopenBtn.hidden = true;
        if (modalBackdrop) modalBackdrop.hidden = true;
        previewCanvasEngine?.destroy?.();
        previewCanvasEngine = null;

        tabsApi?.setActiveTab?.('leftnav', 'file');
        if (committed?.mode === 'new-document') {
          bus.emit('toast:show', {
            message: `Imported "${committed?.record?.title || requestedTitle}" into Demo storage`,
          });
        } else if (committed?.placed?.placed) {
          bus.emit('tool:select', { tool: 'move' });
          bus.emit('toast:show', {
            message: `Imported ${committed.placed.totalNodes} native nodes into current page`,
          });
        }
        return;
      }

      const meta = readProjectMeta();
      const targetDoc = state?.engine?.getDocument?.(state?.documentId);
      const payload = {
        previewId: activePreview.previewId,
        mode,
        title: requestedTitle,
        ...(mode === 'current-page'
          ? {
            targetProjectSlug: meta?.projectKey || meta?.id || meta?.slug || state?.activeProjectKey,
            targetPageId: targetDoc?.activePageId || '',
          }
          : {}),
      };

      const res = await fetch('/api/web-to-frame/confirm', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-CSRF-Token': readCsrfToken(),
        },
        body: JSON.stringify(payload),
      });

      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        setConfirmError(body?.error || 'Could not complete Web to Frame import.');
        return;
      }

      activePreview = null;
      if (reopenBtn) reopenBtn.hidden = true;
      if (modalBackdrop) modalBackdrop.hidden = true;
      previewCanvasEngine?.destroy?.();
      previewCanvasEngine = null;

      if (body.mode === 'new-document' && body.editorUrl) {
        if (state?.autosave?.flushIfNeeded) {
          await state.autosave.flushIfNeeded({ keepalive: true });
        }
        window.location.href = body.editorUrl;
        return;
      }

      if (body.mode === 'current-page') {
        if (Array.isArray(body.uploadedAssets) && body.uploadedAssets.length > 0) {
          state.projectAssets = [...body.uploadedAssets, ...(state.projectAssets || [])];
          state.imageCache?.preloadAssets?.(body.uploadedAssets);
          bus.emit('assets:updated', { assets: state.projectAssets });
        }
        if (Array.isArray(body.uploadedFonts) && body.uploadedFonts.length > 0) {
          const doc = state.engine?.getDocument?.(state.documentId);
          if (doc && typeof state.engine?.updateDocumentMetadata === 'function') {
            const existing = Array.isArray(doc.metadata?.customFonts) ? doc.metadata.customFonts : [];
            state.engine.updateDocumentMetadata(state.documentId, {
              ...(doc.metadata || {}),
              customFonts: [...existing, ...body.uploadedFonts],
            });
          } else if (doc) {
            doc.metadata = {
              ...(doc.metadata || {}),
              customFonts: [...(Array.isArray(doc.metadata?.customFonts) ? doc.metadata.customFonts : []), ...body.uploadedFonts],
            };
          }
          void loadCustomFonts(body.uploadedFonts, {
            baseUrl: '/api/assets',
            onLoad: () => state.canvasEngine?.requestRender?.(),
          });
          bus.emit('fonts:updated', { fonts: body.uploadedFonts });
        }

        const anchor = typeof state.getViewportCenterDocPoint === 'function'
          ? state.getViewportCenterDocPoint()
          : { x: 100, y: 100 };

        const placed = placeWebToFrameNodes({
          documentEngine: state.engine,
          documentId: state.documentId,
          targetPageId: targetDoc?.activePageId,
          importedPagesNodes: body.importedPagesNodes || [],
          anchorPosition: {
            x: Math.round((anchor?.x ?? 100) - 200),
            y: Math.round((anchor?.y ?? 100) - 120),
          },
          historyManager: state.historyManager,
          selectionEngine: state.selectionEngine,
        });

        if (placed.placed) {
          state.canvasEngine?.requestRender?.();
          bus.emit('layer:structure-changed', {
            action: 'web-to-frame',
            ids: placed.nodeIds,
          });
          bus.emit('tool:select', { tool: 'move' });
          tabsApi?.setActiveTab?.('leftnav', 'file');
          bus.emit('toast:show', {
            message: `Imported ${placed.totalNodes} native nodes into current page`,
          });
        }
      }
    } catch (err) {
      setConfirmError(err?.message || 'Network error while confirming Web to Frame import.');
    } finally {
      isConfirming = false;
      if (confirmNewBtn) confirmNewBtn.disabled = false;
      syncInsertCurrentAvailability();
    }
  }

  async function handleFormSubmit(event) {
    event.preventDefault();
    if (isCapturing) return;

    setPanelError('');
    const urlCheck = validateClientWebUrl(urlInput?.value || '');
    if (!urlCheck.valid) {
      setPanelError(urlCheck.message);
      urlInput?.focus();
      return;
    }

    const viewports = [];
    if (vpDesktopInput?.checked) viewports.push('desktop');
    if (vpMobileInput?.checked) viewports.push('mobile');
    if (viewports.length === 0) {
      setPanelError('Select at least one capture viewport (Desktop or Mobile).');
      return;
    }

    setCapturingState(
      true,
      'Capturing website...',
      `Loading ${new URL(urlCheck.normalizedUrl).hostname} in isolated browser (${viewports.join(' + ')})`,
    );

    try {
      const res = await fetch(`${getWtfApiBase()}/preview`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-CSRF-Token': readCsrfToken(),
        },
        body: JSON.stringify({
          url: urlCheck.normalizedUrl,
          viewports,
        }),
      });

      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        setPanelError(body?.error || 'Capture failed. Verify the URL is publicly reachable.');
        return;
      }

      openPreviewModal(body);
    } catch {
      setPanelError('Network or timeout error during website capture. Please try again.');
    } finally {
      setCapturingState(false);
    }
  }

  formEl?.addEventListener('submit', (e) => void handleFormSubmit(e));
  reopenBtn?.addEventListener('click', () => {
    if (activePreview) openPreviewModal(activePreview);
  });

  for (const btn of vpSwitchButtons) {
    btn.addEventListener('click', () => updatePreviewViewport(btn.dataset.wtfViewVp));
  }
  for (const btn of compareSwitchButtons) {
    btn.addEventListener('click', () => setCompareMode(btn.dataset.wtfCompareMode));
  }
  for (const btn of detailTabButtons) {
    btn.addEventListener('click', () => setDetailTab(btn.dataset.wtfDetailTab));
  }

  modalBackdrop?.querySelectorAll('[data-wtf-cancel]').forEach((btn) => {
    btn.addEventListener('click', () => void cancelAndCloseModal());
  });
  modalBackdrop?.addEventListener('click', (event) => {
    if (event.target === modalBackdrop) {
      void cancelAndCloseModal();
    }
  });
  confirmNewBtn?.addEventListener('click', () => void confirmImport('new-document'));
  confirmCurrentBtn?.addEventListener('click', () => void confirmImport('current-page'));

  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && modalBackdrop && !modalBackdrop.hidden) {
      event.preventDefault();
      void cancelAndCloseModal();
    }
  });

  const unsubOpen = bus.on('web-to-frame:open', () => {
    if (state?.workspaceCollapsed) {
      bus.emit('workspace:toggle-collapse');
    }
    tabsApi?.setActiveTab?.('leftnav', 'html-to-design');
    urlInput?.focus();
    urlInput?.select?.();
  });

  async function loadEngineStatus() {
    if (!engineStatusEl) return;
    try {
      const res = await fetch(`${getWtfApiBase()}/status`);
      const data = await res.json().catch(() => null);
      if (res.ok && data?.available) {
        engineStatusEl.textContent = 'Ready (Chromium Isolated)';
        engineStatusEl.classList.add('is-ready');
      } else {
        engineStatusEl.textContent = data?.reason ? 'Unavailable' : 'Not detected';
        engineStatusEl.classList.add('is-unavailable');
      }
    } catch {
      engineStatusEl.textContent = 'Status unknown';
    }
  }

  void loadEngineStatus();

  return {
    openPanel() {
      bus.emit('web-to-frame:open');
    },
    destroy() {
      unsubOpen?.();
      previewCanvasEngine?.destroy?.();
    },
  };
}
