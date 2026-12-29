import { initCustomSelects, syncCustomSelect } from './dropdown.js';

function readCsrfToken() {
  if (typeof document === 'undefined' || typeof document.querySelector !== 'function') return '';
  return document.querySelector('meta[name="csrf-token"]')?.getAttribute('content') || '';
}

function readProjectMeta() {
  if (typeof document === 'undefined' || typeof document.getElementById !== 'function') return null;
  const el = document.getElementById('hf-frame-project-meta');
  if (!el || !el.textContent) return null;
  try {
    const parsed = JSON.parse(el.textContent);
    const key = (typeof parsed?.id === 'string' && parsed.id.trim())
      ? parsed.id.trim()
      : (typeof parsed?.slug === 'string' && parsed.slug.trim() ? parsed.slug.trim() : null);
    return key ? { ...parsed, key } : null;
  } catch {
    return null;
  }
}

function readProjectMetaKey() {
  return readProjectMeta()?.key || null;
}

function getPrimaryFill(node) {
  if (!node || !Array.isArray(node.fills) || node.fills.length === 0) return null;
  return node.fills[0] || null;
}

function getSelectedNodes(state) {
  return state.selectionEngine?.getSelectedNodes?.() || [];
}

function getSelectedNodeIds(state) {
  return state.selectionEngine?.getSelectedNodeIds?.() || [];
}

function readFileAsBase64(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || '');
      const commaIdx = result.indexOf(',');
      resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result);
    };
    reader.onerror = () => reject(new Error('Could not read file.'));
    reader.readAsDataURL(file);
  });
}

function setStatusNote(el, message, tone = 'info') {
  if (!el) return;
  if (!message) {
    el.textContent = '';
    el.hidden = true;
    el.classList?.remove('is-error', 'is-warning');
    return;
  }
  el.textContent = message;
  el.hidden = false;
  el.classList?.toggle('is-error', tone === 'error');
  el.classList?.toggle('is-warning', tone === 'warning');
}

/**
 * Modular Stage 13 Inspector controller for:
 * - Fill type switching (Solid / Linear Gradient / Radial Gradient / Image)
 * - Gradient angle/radius & color stops CRUD
 * - Image fill asset selection, upload via `/api/projects/:slug/assets`, mode/scale/offset
 * - Boolean operations (Union / Subtract / Intersect / Exclude)
 * - Mask toggle (`Use as mask` / `Remove mask`)
 * - Vector path editing, convert to vector, anchor point type, close/open path, delete anchor
 */
export function initGraphicsInspector({ state, bus, graphicsOps }) {
  if (!graphicsOps) return null;

  const fillTypeSelect = document.querySelector('[data-fill-type-select]');
  const solidWrap = document.querySelector('[data-solid-fill-controls]');
  const gradWrap = document.querySelector('[data-gradient-controls]');
  const gradLinearRow = document.querySelector('[data-gradient-linear-row]');
  const gradRadialRow = document.querySelector('[data-gradient-radial-row]');
  const gradAngleInput = document.querySelector('[data-gradient-angle-input]');
  const gradRadiusInput = document.querySelector('[data-gradient-radius-input]');
  const gradStopsEl = document.querySelector('[data-gradient-stops]');
  const gradAddBtns = Array.from(document.querySelectorAll('[data-action="gradient-add-stop"]'));

  const imgWrap = document.querySelector('[data-image-fill-controls]');
  const imgAssetSelect = document.querySelector('[data-image-asset-select]');
  const imgUploadInput = document.querySelector('[data-image-upload-input]');
  const imgUploadBtn = document.querySelector('[data-action="image-upload-trigger"]');
  const imgModeSelect = document.querySelector('[data-image-scale-mode]');
  const imgScaleInput = document.querySelector('[data-image-scale-input]');
  const imgOffsetXInput = document.querySelector('[data-image-offset-x-input]');
  const imgOffsetYInput = document.querySelector('[data-image-offset-y-input]');
  const imgCropBtn = document.querySelector('[data-action="image-crop-enter"]');
  const imgStatusEl = document.querySelector('[data-image-fill-status]');

  const boolButtons = Array.from(document.querySelectorAll('[data-boolean-op]'));
  const maskBtn = document.querySelector('[data-action="toggle-mask"]');
  const maskBtnLabel = document.querySelector('[data-mask-btn-label]');
  const vecEditBtn = document.querySelector('[data-action="toggle-vector-edit"]');
  const vecEditLabel = document.querySelector('[data-vector-edit-label]');
  const convertVecBtn = document.querySelector('[data-action="convert-to-vector"]');

  const anchorPanel = document.querySelector('[data-vector-anchor-panel]');
  const anchorStatusEl = document.querySelector('[data-anchor-status]');
  const anchorTypeButtons = Array.from(document.querySelectorAll('[data-anchor-type]'));
  const toggleClosedBtn = document.querySelector('[data-action="toggle-path-closed"]');
  const deleteAnchorBtn = document.querySelector('[data-action="delete-anchor"]');

  state.activeProjectKey = state.activeProjectKey || readProjectMetaKey();
  let assetsLoadedOnce = false;
  let isUploadingAsset = false;

  function emitUpdatedIds(ids) {
    for (const id of ids || []) {
      const node = state.engine.getNode(id);
      if (node) {
        bus.emit('layer:updated', { id, node, field: 'fills' });
      }
    }
  }

  let lastAssetSelectSig = null;

  function populateAssetSelect(selectedAssetId) {
    if (!imgAssetSelect) return;
    const assets = Array.isArray(state.projectAssets) ? state.projectAssets : [];
    const current = selectedAssetId || '';
    const isMissing = Boolean(current && !assets.some((a) => a?.id === current));
    const sig = `${assets.map((a) => `${a?.id || ''}:${a?.fileName || ''}`).join('|')}|missing:${isMissing ? current : ''}`;

    if (sig !== lastAssetSelectSig) {
      lastAssetSelectSig = sig;
      imgAssetSelect.replaceChildren();

      const emptyOpt = document.createElement('option');
      emptyOpt.value = '';
      emptyOpt.textContent = assets.length > 0 ? 'Select image...' : 'No uploaded images';
      imgAssetSelect.appendChild(emptyOpt);

      let foundCurrent = false;
      for (const asset of assets) {
        if (!asset?.id) continue;
        const opt = document.createElement('option');
        opt.value = asset.id;
        opt.textContent = asset.fileName || asset.id;
        if (asset.id === current) foundCurrent = true;
        imgAssetSelect.appendChild(opt);
      }

      if (current && !foundCurrent) {
        const missingOpt = document.createElement('option');
        missingOpt.value = current;
        missingOpt.textContent = `Missing asset (${current.slice(0, 8)})`;
        imgAssetSelect.appendChild(missingOpt);
      }
      if (imgAssetSelect.value !== current) imgAssetSelect.value = current;
      syncCustomSelect(imgAssetSelect);
    } else if (imgAssetSelect.value !== current) {
      imgAssetSelect.value = current;
      syncCustomSelect(imgAssetSelect);
    }

    if (isMissing) {
      setStatusNote(imgStatusEl, 'Referenced asset is missing or inaccessible.', 'warning');
    } else if (!isUploadingAsset) {
      setStatusNote(imgStatusEl, '');
    }
  }

  async function refreshProjectAssets() {
    const meta = readProjectMeta();
    const projectKey = state.activeProjectKey || meta?.key || null;
    if (!projectKey || typeof fetch !== 'function') return;
    if (meta && meta.isOwner === false) {
      assetsLoadedOnce = true;
      return;
    }
    state.activeProjectKey = projectKey;
    try {
      const res = await fetch(`/api/projects/${encodeURIComponent(projectKey)}/assets`);
      if (!res.ok) return;
      const payload = await res.json().catch(() => ({}));
      if (Array.isArray(payload.assets)) {
        state.projectAssets = payload.assets;
        assetsLoadedOnce = true;
        state.imageCache?.preloadAssets?.(payload.assets);
        syncUI();
      }
    } catch {
      // Keep UI usable offline
    }
  }

  const stopRowPool = [];
  let activeStopTargetIds = [];

  function createGradientStopRow(idx) {
    const row = document.createElement('div');
    row.className = 'gradient-stop-row';
    row.setAttribute('role', 'listitem');

    const colorInput = document.createElement('input');
    colorInput.type = 'color';
    colorInput.className = 'gradient-stop-color';
    colorInput.setAttribute('aria-label', `Stop ${idx + 1} color`);
    colorInput.addEventListener('input', () => {
      if (state.isReadOnly) return;
      const res = graphicsOps.updatePrimaryFill({
        documentEngine: state.engine,
        nodeIds: activeStopTargetIds,
        historyManager: state.historyManager,
        selectionEngine: state.selectionEngine,
        description: 'Edit gradient stop color',
        coalesceKey: `grad-stop-color:${idx}`,
        updater: (current) => ({ ...current, stops: graphicsOps.updateGradientStop(current.stops, idx, { color: colorInput.value }) }),
      });
      emitUpdatedIds(res.updatedIds);
    });

    const posInput = document.createElement('input');
    posInput.type = 'number';
    posInput.className = 'hf-fig-input gradient-stop-num';
    posInput.min = '0';
    posInput.max = '100';
    posInput.step = '1';
    posInput.setAttribute('aria-label', `Stop ${idx + 1} position percent`);
    posInput.addEventListener('change', () => {
      if (state.isReadOnly) return;
      const nextPos = Math.max(0, Math.min(1, (Number(posInput.value) || 0) / 100));
      const res = graphicsOps.updatePrimaryFill({
        documentEngine: state.engine,
        nodeIds: activeStopTargetIds,
        historyManager: state.historyManager,
        selectionEngine: state.selectionEngine,
        description: 'Move gradient stop',
        updater: (current) => ({ ...current, stops: graphicsOps.updateGradientStop(current.stops, idx, { position: nextPos }) }),
      });
      emitUpdatedIds(res.updatedIds);
      syncUI();
    });

    const opInput = document.createElement('input');
    opInput.type = 'number';
    opInput.className = 'hf-fig-input gradient-stop-num';
    opInput.min = '0';
    opInput.max = '100';
    opInput.step = '5';
    opInput.setAttribute('aria-label', `Stop ${idx + 1} opacity percent`);
    opInput.addEventListener('change', () => {
      if (state.isReadOnly) return;
      const nextOp = Math.max(0, Math.min(1, (Number(opInput.value) || 0) / 100));
      const res = graphicsOps.updatePrimaryFill({
        documentEngine: state.engine,
        nodeIds: activeStopTargetIds,
        historyManager: state.historyManager,
        selectionEngine: state.selectionEngine,
        description: 'Edit gradient stop opacity',
        updater: (current) => ({ ...current, stops: graphicsOps.updateGradientStop(current.stops, idx, { opacity: nextOp }) }),
      });
      emitUpdatedIds(res.updatedIds);
    });

    const delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.className = 'gradient-stop-del-btn';
    delBtn.textContent = '×';
    delBtn.setAttribute('aria-label', `Remove stop ${idx + 1}`);
    delBtn.addEventListener('click', () => {
      if (state.isReadOnly) return;
      const res = graphicsOps.updatePrimaryFill({
        documentEngine: state.engine,
        nodeIds: activeStopTargetIds,
        historyManager: state.historyManager,
        selectionEngine: state.selectionEngine,
        description: 'Remove gradient stop',
        updater: (current) => ({ ...current, stops: graphicsOps.removeGradientStop(current.stops, idx) }),
      });
      emitUpdatedIds(res.updatedIds);
      syncUI();
    });

    row.appendChild(colorInput);
    row.appendChild(posInput);
    row.appendChild(opInput);
    row.appendChild(delBtn);

    return { row, colorInput, posInput, opInput, delBtn };
  }

  function renderGradientStops(fill, targetIds) {
    if (!gradStopsEl) return;
    activeStopTargetIds = Array.isArray(targetIds) ? targetIds : [];
    const stops = Array.isArray(fill?.stops) ? fill.stops : [];
    const ro = Boolean(state?.isReadOnly);

    while (stopRowPool.length > stops.length) {
      const removed = stopRowPool.pop();
      removed.row.remove();
    }

    for (let idx = 0; idx < stops.length; idx += 1) {
      const stop = stops[idx];
      let refs = stopRowPool[idx];
      if (!refs) {
        refs = createGradientStopRow(idx);
        stopRowPool.push(refs);
        gradStopsEl.appendChild(refs.row);
      }

      const nextColor = /^#[0-9a-fA-F]{6}$/.test(stop.color) ? stop.color : '#0D99FF';
      const nextPos = String(Math.round((Number(stop.position) || 0) * 100));
      const nextOp = String(Math.round((stop.opacity ?? 1) * 100));
      const nextDelDisabled = ro || stops.length <= 2;
      const activeEl = typeof document !== 'undefined' ? document.activeElement : null;

      if (refs.colorInput.disabled !== ro) refs.colorInput.disabled = ro;
      if (activeEl !== refs.colorInput && refs.colorInput.value !== nextColor) refs.colorInput.value = nextColor;

      if (refs.posInput.disabled !== ro) refs.posInput.disabled = ro;
      if (activeEl !== refs.posInput && refs.posInput.value !== nextPos) refs.posInput.value = nextPos;

      if (refs.opInput.disabled !== ro) refs.opInput.disabled = ro;
      if (activeEl !== refs.opInput && refs.opInput.value !== nextOp) refs.opInput.value = nextOp;

      if (refs.delBtn.disabled !== nextDelDisabled) refs.delBtn.disabled = nextDelDisabled;
    }
  }

  function syncFillSection(nodes) {
    const ro = Boolean(state?.isReadOnly);
    const fillEligible = nodes.filter((n) => n && n.type !== 'LINE' && n.type !== 'GROUP');
    const hasEditable = !ro && fillEligible.some((n) => !n.locked);
    const primaryFill = fillEligible.length > 0 ? getPrimaryFill(fillEligible[0]) : null;
    const fillTypes = new Set(fillEligible.map((n) => getPrimaryFill(n)?.type || 'SOLID'));
    const isMixedType = fillTypes.size > 1;
    const activeType = isMixedType ? '' : (primaryFill?.type || 'SOLID');

    if (fillTypeSelect) {
      fillTypeSelect.disabled = ro || fillEligible.length === 0 || !hasEditable;
      if (isMixedType) {
        if (!fillTypeSelect.querySelector('option[value="__mixed__"]')) {
          const mixedOpt = document.createElement('option');
          mixedOpt.value = '__mixed__';
          mixedOpt.textContent = 'Mixed';
          fillTypeSelect.appendChild(mixedOpt);
        }
        fillTypeSelect.value = '__mixed__';
      } else {
        const mixedOpt = fillTypeSelect.querySelector('option[value="__mixed__"]');
        if (mixedOpt) mixedOpt.remove();
        fillTypeSelect.value = fillEligible.length > 0 ? activeType : 'SOLID';
      }
      syncCustomSelect(fillTypeSelect);
    }

    const isGradient = !isMixedType && (activeType === 'GRADIENT_LINEAR' || activeType === 'GRADIENT_RADIAL');
    const isImage = !isMixedType && activeType === 'IMAGE';
    if (solidWrap) solidWrap.hidden = isGradient || isImage;
    if (gradWrap) gradWrap.hidden = !isGradient;
    if (imgWrap) imgWrap.hidden = !isImage;

    if (isGradient && primaryFill) {
      const targetIds = fillEligible.filter((n) => !n.locked).map((n) => n.id);
      const isLinear = activeType === 'GRADIENT_LINEAR';
      if (gradLinearRow) gradLinearRow.hidden = !isLinear;
      if (gradRadialRow) gradRadialRow.hidden = isLinear;
      if (gradAngleInput) {
        gradAngleInput.disabled = ro;
        if (isLinear && document.activeElement !== gradAngleInput) {
          gradAngleInput.value = String(Math.round(graphicsOps.getLinearGradientAngleDeg(primaryFill)));
        }
      }
      if (gradRadiusInput) {
        gradRadiusInput.disabled = ro;
        if (!isLinear && document.activeElement !== gradRadiusInput) {
          gradRadiusInput.value = String(Math.round((Number(primaryFill.radius) || 0.5) * 100));
        }
      }
      for (const btn of gradAddBtns) btn.disabled = ro;
      renderGradientStops(primaryFill, targetIds);
    }

    if (isImage && primaryFill) {
      if (!assetsLoadedOnce) {
        void refreshProjectAssets();
      }
      populateAssetSelect(primaryFill.assetId);
      if (imgAssetSelect) {
        imgAssetSelect.disabled = ro;
        syncCustomSelect(imgAssetSelect);
      }
      if (imgUploadBtn) imgUploadBtn.disabled = ro;
      if (imgModeSelect) {
        imgModeSelect.disabled = ro;
        imgModeSelect.value = primaryFill.scaleMode || 'FILL';
        syncCustomSelect(imgModeSelect);
      }
      if (imgScaleInput) {
        imgScaleInput.disabled = ro;
        if (document.activeElement !== imgScaleInput) {
          imgScaleInput.value = String(Math.round((Number(primaryFill.scale) || 1) * 100));
        }
      }
      if (imgOffsetXInput) {
        imgOffsetXInput.disabled = ro;
        if (document.activeElement !== imgOffsetXInput) {
          imgOffsetXInput.value = String(Math.round((Number(primaryFill.offsetX) || 0) * 100));
        }
      }
      if (imgOffsetYInput) {
        imgOffsetYInput.disabled = ro;
        if (document.activeElement !== imgOffsetYInput) {
          imgOffsetYInput.value = String(Math.round((Number(primaryFill.offsetY) || 0) * 100));
        }
      }
      if (imgCropBtn) {
        const primaryNode = fillEligible[0] || null;
        imgCropBtn.disabled = ro || state?.activeBottomMode === 'dev' || !primaryNode || Boolean(primaryNode.locked) || !primaryFill.assetId;
      }
    }
  }

  function syncGraphicsSection(nodes) {
    const ro = Boolean(state?.isReadOnly);
    const ids = nodes.map((n) => n.id);
    const single = nodes.length === 1 ? nodes[0] : null;
    const boolCheck = graphicsOps.canPerformBooleanOperation(state.engine, ids, 'UNION');
    for (const btn of boolButtons) {
      btn.disabled = ro || !boolCheck.valid;
      btn.setAttribute('aria-disabled', String(ro || !boolCheck.valid));
    }

    const canMask = Boolean(!ro && single && !single.locked && graphicsOps.isMaskEligibleNode(single));
    if (maskBtn) {
      maskBtn.disabled = !canMask;
      maskBtn.classList?.toggle('is-active', Boolean(single && graphicsOps.isMaskNode(single)));
    }
    if (maskBtnLabel) {
      maskBtnLabel.textContent = single && graphicsOps.isMaskNode(single) ? 'Remove mask' : 'Use as mask';
    }

    const isVec = Boolean(!ro && single && single.type === 'VECTOR' && !single.locked);
    const isEditingThis = Boolean(isVec && state.editingVectorNodeId === single.id);
    if (vecEditBtn) {
      vecEditBtn.disabled = !isVec;
      vecEditBtn.classList?.toggle('is-active', isEditingThis);
    }
    if (vecEditLabel) {
      vecEditLabel.textContent = isEditingThis ? 'Done editing' : 'Edit path';
    }

    const canConvert = Boolean(!ro && single && !single.locked && (single.type === 'RECTANGLE' || single.type === 'ELLIPSE'));
    if (convertVecBtn) {
      convertVecBtn.disabled = !canConvert;
    }

    if (anchorPanel) {
      anchorPanel.hidden = !isEditingThis;
      if (isEditingThis && single.vectorPath) {
        const sel = state.selectedAnchor;
        const contour = sel ? single.vectorPath.contours?.[sel.contourIndex] : single.vectorPath.contours?.[0];
        const seg = sel && contour ? contour.segments?.[sel.segmentIndex] : null;
        if (anchorStatusEl) {
          anchorStatusEl.textContent = seg
            ? `Pt #${sel.segmentIndex + 1} · ${seg.pointType || 'CORNER'}`
            : 'Click an anchor';
        }
        for (const btn of anchorTypeButtons) {
          const typeKey = btn.dataset.anchorType;
          btn.disabled = !seg;
          btn.classList?.toggle('is-active', Boolean(seg && (seg.pointType || 'CORNER') === typeKey));
        }
        if (toggleClosedBtn) {
          toggleClosedBtn.disabled = !contour;
          toggleClosedBtn.textContent = contour?.closed ? 'Open path' : 'Close path';
        }
        if (deleteAnchorBtn) {
          deleteAnchorBtn.disabled = !seg;
        }
      }
    }
  }

  function syncUI() {
    const nodes = getSelectedNodes(state);
    syncFillSection(nodes);
    syncGraphicsSection(nodes);
  }

  function runBooleanOperation(operation) {
    if (state.isReadOnly) return;
    const ids = getSelectedNodeIds(state);
    const res = graphicsOps.executeBooleanOperation({
      documentEngine: state.engine,
      nodeIds: ids,
      operation,
      historyManager: state.historyManager,
      selectionEngine: state.selectionEngine,
    });
    if (!res.ok) {
      bus.emit('toast:show', { message: res.error || 'Boolean operation failed.' });
      return;
    }
    bus.emit('layer:structure-changed', { action: 'create', id: res.node.id, node: res.node });
    bus.emit('toast:show', { message: `${operation[0]}${operation.slice(1).toLowerCase()} created` });
    syncUI();
  }

  function runToggleMask(targetId) {
    if (state.isReadOnly) return;
    const id = targetId || state.selectionEngine?.getPrimarySelectedNodeId?.();
    const res = graphicsOps.toggleNodeAsMask({
      documentEngine: state.engine,
      nodeId: id,
      historyManager: state.historyManager,
      selectionEngine: state.selectionEngine,
    });
    if (!res.ok) {
      bus.emit('toast:show', { message: res.error || 'Could not toggle mask.' });
      return;
    }
    bus.emit('layer:updated', { id, node: res.node, field: 'metadata' });
    bus.emit('toast:show', { message: res.isMask ? 'Layer set as mask' : 'Mask removed' });
    syncUI();
  }

  function runConvertToVector(targetId) {
    if (state.isReadOnly) return;
    const id = targetId || state.selectionEngine?.getPrimarySelectedNodeId?.();
    const res = graphicsOps.convertShapeToVector({
      documentEngine: state.engine,
      nodeId: id,
      historyManager: state.historyManager,
      selectionEngine: state.selectionEngine,
    });
    if (!res.ok) {
      bus.emit('toast:show', { message: res.error || 'Could not convert to vector.' });
      return;
    }
    bus.emit('layer:structure-changed', { action: 'create', id: res.node.id, node: res.node });
    if (res.converted) {
      bus.emit('toast:show', { message: 'Converted to editable vector path' });
    }
    syncUI();
  }

  fillTypeSelect?.addEventListener('change', () => {
    if (state.isReadOnly) return;
    const val = fillTypeSelect.value;
    if (!val || val === '__mixed__') return;
    const ids = getSelectedNodeIds(state);
    const defaultAssetId = val === 'IMAGE' ? (state.projectAssets?.[0]?.id || null) : null;
    const res = graphicsOps.setPrimaryFillType({
      documentEngine: state.engine,
      nodeIds: ids,
      fillType: val,
      historyManager: state.historyManager,
      selectionEngine: state.selectionEngine,
      assetId: defaultAssetId,
    });
    emitUpdatedIds(res.updatedIds);
    syncUI();
  });

  gradAngleInput?.addEventListener('change', () => {
    const angle = Number(gradAngleInput.value);
    if (!Number.isFinite(angle)) return;
    const endpoints = graphicsOps.getLinearGradientEndpointsForAngle(angle);
    const res = graphicsOps.updatePrimaryFill({
      documentEngine: state.engine,
      nodeIds: getSelectedNodeIds(state),
      historyManager: state.historyManager,
      selectionEngine: state.selectionEngine,
      description: 'Change gradient angle',
      updater: (current) => (current.type === 'GRADIENT_LINEAR' ? { ...current, ...endpoints } : null),
    });
    emitUpdatedIds(res.updatedIds);
  });

  gradRadiusInput?.addEventListener('change', () => {
    const pct = Number(gradRadiusInput.value);
    if (!Number.isFinite(pct)) return;
    const radius = Math.max(0.05, Math.min(2, pct / 100));
    const res = graphicsOps.updatePrimaryFill({
      documentEngine: state.engine,
      nodeIds: getSelectedNodeIds(state),
      historyManager: state.historyManager,
      selectionEngine: state.selectionEngine,
      description: 'Change radial gradient radius',
      updater: (current) => (current.type === 'GRADIENT_RADIAL' ? { ...current, radius } : null),
    });
    emitUpdatedIds(res.updatedIds);
  });

  for (const btn of gradAddBtns) {
    btn.addEventListener('click', () => {
      const res = graphicsOps.updatePrimaryFill({
        documentEngine: state.engine,
        nodeIds: getSelectedNodeIds(state),
        historyManager: state.historyManager,
        selectionEngine: state.selectionEngine,
        description: 'Add gradient stop',
        updater: (current) => ({
          ...current,
          stops: graphicsOps.addGradientStop(current.stops, { position: 0.5, color: '#FFFFFF', opacity: 1 }),
        }),
      });
      emitUpdatedIds(res.updatedIds);
      syncUI();
    });
  }

  imgAssetSelect?.addEventListener('change', () => {
    const assetId = imgAssetSelect.value || null;
    if (assetId) state.imageCache?.invalidate?.(assetId);
    const res = graphicsOps.updatePrimaryFill({
      documentEngine: state.engine,
      nodeIds: getSelectedNodeIds(state),
      historyManager: state.historyManager,
      selectionEngine: state.selectionEngine,
      description: 'Select image fill asset',
      updater: (current) => (current.type === 'IMAGE' ? { ...current, assetId } : null),
    });
    emitUpdatedIds(res.updatedIds);
    syncUI();
  });

  imgUploadBtn?.addEventListener('click', () => {
    imgUploadInput?.click();
  });

  imgUploadInput?.addEventListener('change', async () => {
    const file = imgUploadInput.files?.[0];
    imgUploadInput.value = '';
    if (!file) return;
    const projectKey = state.activeProjectKey || readProjectMetaKey();
    if (!projectKey) {
      setStatusNote(imgStatusEl, 'Save or open a project before uploading images.', 'error');
      return;
    }
    if (!['image/png', 'image/jpeg', 'image/webp', 'image/avif', 'image/gif', 'image/svg+xml'].includes(file.type)) {
      setStatusNote(imgStatusEl, 'Use PNG, JPEG, WebP, AVIF, GIF, or SVG images only.', 'error');
      return;
    }
    isUploadingAsset = true;
    setStatusNote(imgStatusEl, 'Uploading image...', 'info');
    try {
      const dataBase64 = await readFileAsBase64(file);
      const res = await fetch(`/api/projects/${encodeURIComponent(projectKey)}/assets`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-CSRF-Token': readCsrfToken(),
        },
        body: JSON.stringify({
          fileName: file.name,
          mimeType: file.type,
          dataBase64,
        }),
      });
      const payload = await res.json().catch(() => ({}));
      if (!res.ok || !payload.asset?.id) {
        setStatusNote(imgStatusEl, payload.error || 'Image upload failed.', 'error');
        return;
      }
      state.projectAssets = [payload.asset, ...(state.projectAssets || [])];
      state.imageCache?.invalidate?.(payload.asset.id);
      const fillRes = graphicsOps.updatePrimaryFill({
        documentEngine: state.engine,
        nodeIds: getSelectedNodeIds(state),
        historyManager: state.historyManager,
        selectionEngine: state.selectionEngine,
        description: 'Apply uploaded image fill',
        updater: (current) => (current.type === 'IMAGE'
          ? { ...current, assetId: payload.asset.id }
          : null),
      });
      emitUpdatedIds(fillRes.updatedIds);
      setStatusNote(imgStatusEl, `Uploaded ${payload.asset.fileName}`, 'info');
      syncUI();
    } catch {
      setStatusNote(imgStatusEl, 'Network error during upload.', 'error');
    } finally {
      isUploadingAsset = false;
    }
  });

  imgModeSelect?.addEventListener('change', () => {
    const scaleMode = imgModeSelect.value;
    const res = graphicsOps.updatePrimaryFill({
      documentEngine: state.engine,
      nodeIds: getSelectedNodeIds(state),
      historyManager: state.historyManager,
      selectionEngine: state.selectionEngine,
      description: `Change image mode to ${scaleMode}`,
      updater: (current) => (current.type === 'IMAGE' ? { ...current, scaleMode } : null),
    });
    emitUpdatedIds(res.updatedIds);
  });

  function bindImageNumber(inputEl, key, divisor = 100, min = -5, max = 5) {
    inputEl?.addEventListener('change', () => {
      const raw = Number(inputEl.value);
      if (!Number.isFinite(raw)) return;
      const val = Math.max(min, Math.min(max, raw / divisor));
      const res = graphicsOps.updatePrimaryFill({
        documentEngine: state.engine,
        nodeIds: getSelectedNodeIds(state),
        historyManager: state.historyManager,
        selectionEngine: state.selectionEngine,
        description: `Adjust image ${key}`,
        updater: (current) => (current.type === 'IMAGE' ? { ...current, [key]: val } : null),
      });
      emitUpdatedIds(res.updatedIds);
    });
  }
  bindImageNumber(imgScaleInput, 'scale', 100, 0.1, 5);
  bindImageNumber(imgOffsetXInput, 'offsetX', 100, -5, 5);
  bindImageNumber(imgOffsetYInput, 'offsetY', 100, -5, 5);

  imgCropBtn?.addEventListener('click', () => {
    if (state?.isReadOnly || state?.activeBottomMode === 'dev') return;
    const id = state.selectionEngine?.getPrimarySelectedNodeId?.();
    if (!id || imgCropBtn.disabled) return;
    const node = state.engine?.getNode?.(id);
    if (!node || node.locked) return;
    bus.emit('image:crop-enter', { nodeId: id, source: 'inspector' });
  });

  for (const btn of boolButtons) {
    btn.addEventListener('click', () => {
      if (btn.disabled) return;
      runBooleanOperation(btn.dataset.booleanOp);
    });
  }

  maskBtn?.addEventListener('click', () => {
    if (!maskBtn.disabled) runToggleMask();
  });

  vecEditBtn?.addEventListener('click', () => {
    const id = state.selectionEngine?.getPrimarySelectedNodeId?.();
    if (!id) return;
    if (state.editingVectorNodeId === id) {
      state.vectorEditApi?.exit?.();
    } else {
      state.vectorEditApi?.enter?.(id);
    }
    syncUI();
  });

  convertVecBtn?.addEventListener('click', () => {
    if (!convertVecBtn.disabled) runConvertToVector();
  });

  for (const btn of anchorTypeButtons) {
    btn.addEventListener('click', () => {
      const nodeId = state.editingVectorNodeId;
      const sel = state.selectedAnchor;
      const node = nodeId ? state.engine.getNode(nodeId) : null;
      if (!node || !sel || !node.vectorPath) return;
      const nextPath = graphicsOps.setVectorAnchorType(
        node.vectorPath,
        sel.contourIndex,
        sel.segmentIndex,
        btn.dataset.anchorType,
      );
      if (nextPath) {
        graphicsOps.commitVectorPathEdit({
          documentEngine: state.engine,
          nodeId,
          nextVectorPath: nextPath,
          historyManager: state.historyManager,
          selectionEngine: state.selectionEngine,
          description: `Set anchor ${btn.dataset.anchorType}`,
        });
        bus.emit('layer:updated', { id: nodeId, node: state.engine.getNode(nodeId), field: 'vectorPath' });
        syncUI();
      }
    });
  }

  toggleClosedBtn?.addEventListener('click', () => {
    const nodeId = state.editingVectorNodeId;
    const node = nodeId ? state.engine.getNode(nodeId) : null;
    if (!node || !node.vectorPath) return;
    const contourIndex = state.selectedAnchor?.contourIndex ?? 0;
    const nextPath = graphicsOps.toggleContourClosed(node.vectorPath, contourIndex);
    if (nextPath) {
      graphicsOps.commitVectorPathEdit({
        documentEngine: state.engine,
        nodeId,
        nextVectorPath: nextPath,
        historyManager: state.historyManager,
        selectionEngine: state.selectionEngine,
        description: 'Toggle path closed',
      });
      bus.emit('layer:updated', { id: nodeId, node: state.engine.getNode(nodeId), field: 'vectorPath' });
      syncUI();
    }
  });

  deleteAnchorBtn?.addEventListener('click', () => {
    state.vectorEditApi?.deleteSelectedAnchor?.();
    syncUI();
  });

  const unsubscribers = [
    bus.on('selection:changed', (payload) => {
      const reason = payload?.reason;
      if (reason === 'move:update' || reason === 'resize:update' || reason === 'rotate:update') {
        return;
      }
      syncUI();
    }),
    bus.on('selection:select', syncUI),
    bus.on('layer:updated', syncUI),
    bus.on('layer:structure-changed', syncUI),
    bus.on('history:applied', syncUI),
    bus.on('vector:edit-changed', syncUI),
    bus.on('assets:updated', syncUI),
    bus.on('graphics:boolean', ({ operation }) => runBooleanOperation(operation)),
    bus.on('graphics:toggle-mask', ({ id }) => runToggleMask(id)),
    bus.on('graphics:convert-to-vector', ({ id }) => runConvertToVector(id)),
  ];

  initCustomSelects({ root: document.querySelector('[data-section-id="fill"]') || document, bus });
  void refreshProjectAssets();
  syncUI();

  return {
    sync: syncUI,
    refreshProjectAssets,
    destroy() {
      for (const unsub of unsubscribers) {
        if (typeof unsub === 'function') unsub();
      }
    },
  };
}
