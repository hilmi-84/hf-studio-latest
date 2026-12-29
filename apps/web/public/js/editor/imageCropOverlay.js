import {
  CROP_ASPECT_PRESETS,
  CROP_HANDLE_IDS,
  applyCropAspectRatio,
  commitImageCrop,
  computeFullImageRectInNodeLocal,
  deriveInitialCropFromFill,
  getCustomResizeCursor,
  getPrimaryImageFill,
  isCroppableImageNode,
  panCropImage,
  resizeCropHandle,
} from '/packages/editor-core/src/index.js';
import { normalizeImageCrop } from '/packages/graphics-engine/src/index.js';

function cloneJson(val) {
  return JSON.parse(JSON.stringify(val));
}

function degToRad(deg) {
  return (Number(deg || 0) * Math.PI) / 180;
}

function rotateVec(dx, dy, rad) {
  if (!rad) return { x: dx, y: dy };
  const c = Math.cos(rad);
  const s = Math.sin(rad);
  return { x: dx * c - dy * s, y: dx * s + dy * c };
}

function areCropsEqual(a, b, eps = 0.0005) {
  if (!a || !b) return false;
  return (
    Math.abs(a.x - b.x) < eps
    && Math.abs(a.y - b.y) < eps
    && Math.abs(a.width - b.width) < eps
    && Math.abs(a.height - b.height) < eps
  );
}

/**
 * Interactive non-destructive Image Crop overlay controller for HF Frame.
 * - Full uncropped image ghost visible behind a darkened exterior scrim.
 * - 4 corner + 4 edge crop handles aligned across zoom, pan, and rotation.
 * - Drag inside crop frame to pan image beneath the crop boundary.
 * - Aspect ratio presets: Freeform, 1:1, 4:3, 3:2, 16:9 (zero image distortion).
 * - Apply commits ONE atomic Undo/Redo history entry; Cancel / Escape restores prior state with 0 entries.
 * - Pure DOM / CSSOM updates (zero inline HTML style= or event handler attributes for strict CSP).
 */
export function createImageCropOverlay({
  overlayEl,
  state,
  bus,
  canvasEngine,
  selectionEngine,
  imageCache,
  assetBaseUrl = '/api/assets',
  onStateChange = null,
} = {}) {
  if (!overlayEl || !state || !bus || !canvasEngine) {
    return {
      enter: () => false,
      apply: () => false,
      cancel: () => false,
      reset: () => false,
      isActive: () => false,
      getState: () => null,
      sync: () => {},
      destroy: () => {},
    };
  }

  let session = null;
  let drag = null;
  let destroyed = false;

  // Build reusable DOM nodes once (CSP-safe: no innerHTML, no inline handlers/styles)
  const stageEl = document.createElement('div');
  stageEl.className = 'image-crop-stage';

  const ghostImg = document.createElement('img');
  ghostImg.className = 'image-crop-ghost-img';
  ghostImg.alt = '';
  ghostImg.draggable = false;
  ghostImg.setAttribute('aria-hidden', 'true');

  const scrimTop = document.createElement('div');
  scrimTop.className = 'image-crop-scrim';
  const scrimRight = document.createElement('div');
  scrimRight.className = 'image-crop-scrim';
  const scrimBottom = document.createElement('div');
  scrimBottom.className = 'image-crop-scrim';
  const scrimLeft = document.createElement('div');
  scrimLeft.className = 'image-crop-scrim';

  const frameEl = document.createElement('div');
  frameEl.className = 'image-crop-frame';
  frameEl.dataset.cropFrame = 'true';

  const frameClipEl = document.createElement('div');
  frameClipEl.className = 'image-crop-frame-clip';

  const previewImg = document.createElement('img');
  previewImg.className = 'image-crop-preview-img';
  previewImg.alt = '';
  previewImg.draggable = false;
  previewImg.setAttribute('aria-hidden', 'true');
  frameClipEl.appendChild(previewImg);

  const gridEl = document.createElement('div');
  gridEl.className = 'image-crop-grid';
  gridEl.setAttribute('aria-hidden', 'true');
  for (let i = 0; i < 4; i += 1) {
    const line = document.createElement('span');
    line.className = i < 2 ? 'image-crop-grid-v' : 'image-crop-grid-h';
    line.dataset.gridIdx = String(i);
    gridEl.appendChild(line);
  }

  const handleEls = new Map();
  for (const id of CROP_HANDLE_IDS) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `image-crop-handle is-${id}`;
    btn.dataset.cropHandle = id;
    btn.setAttribute('aria-label', `Crop handle ${id}`);
    handleEls.set(id, btn);
    frameEl.appendChild(btn);
  }

  frameEl.appendChild(frameClipEl);
  frameEl.appendChild(gridEl);
  // Keep handles above the clip & grid
  for (const btn of handleEls.values()) {
    frameEl.appendChild(btn);
  }

  stageEl.appendChild(ghostImg);
  stageEl.appendChild(scrimTop);
  stageEl.appendChild(scrimRight);
  stageEl.appendChild(scrimBottom);
  stageEl.appendChild(scrimLeft);
  stageEl.appendChild(frameEl);

  const toolbarEl = document.createElement('div');
  toolbarEl.className = 'image-crop-toolbar';
  toolbarEl.setAttribute('role', 'toolbar');
  toolbarEl.setAttribute('aria-label', 'Image crop controls');

  const presetGroup = document.createElement('div');
  presetGroup.className = 'image-crop-presets';
  const presetBtns = new Map();
  for (const preset of CROP_ASPECT_PRESETS) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'image-crop-preset-btn';
    btn.dataset.cropAspect = preset.id;
    btn.textContent = preset.label;
    btn.setAttribute('aria-pressed', 'false');
    presetBtns.set(preset.id, btn);
    presetGroup.appendChild(btn);
  }

  const sep = document.createElement('span');
  sep.className = 'image-crop-toolbar-sep';
  sep.setAttribute('aria-hidden', 'true');

  const actionGroup = document.createElement('div');
  actionGroup.className = 'image-crop-actions';

  const resetBtn = document.createElement('button');
  resetBtn.type = 'button';
  resetBtn.className = 'image-crop-action-btn';
  resetBtn.dataset.cropAction = 'reset';
  resetBtn.textContent = 'Reset';

  const cancelBtn = document.createElement('button');
  cancelBtn.type = 'button';
  cancelBtn.className = 'image-crop-action-btn';
  cancelBtn.dataset.cropAction = 'cancel';
  cancelBtn.textContent = 'Cancel';

  const applyBtn = document.createElement('button');
  applyBtn.type = 'button';
  applyBtn.className = 'image-crop-action-btn is-primary';
  applyBtn.dataset.cropAction = 'apply';
  applyBtn.textContent = 'Apply';

  actionGroup.appendChild(resetBtn);
  actionGroup.appendChild(cancelBtn);
  actionGroup.appendChild(applyBtn);

  toolbarEl.appendChild(presetGroup);
  toolbarEl.appendChild(sep);
  toolbarEl.appendChild(actionGroup);

  overlayEl.replaceChildren(stageEl, toolbarEl);
  overlayEl.hidden = true;

  function computeNodeRectFromCrop(crop) {
    if (!session) return { x: 0, y: 0, width: 100, height: 100 };
    const { fullCenter, fullWidth, fullHeight, rotation } = session;
    const norm = normalizeImageCrop(crop);
    const cropW = Math.max(4, norm.width * fullWidth);
    const cropH = Math.max(4, norm.height * fullHeight);
    const localOffX = (norm.x + norm.width / 2 - 0.5) * fullWidth;
    const localOffY = (norm.y + norm.height / 2 - 0.5) * fullHeight;
    const rotated = rotateVec(localOffX, localOffY, degToRad(rotation));
    const cropCx = fullCenter.x + rotated.x;
    const cropCy = fullCenter.y + rotated.y;
    return {
      x: cropCx - cropW / 2,
      y: cropCy - cropH / 2,
      width: cropW,
      height: cropH,
    };
  }

  function syncToolbarState() {
    if (!session) return;
    for (const preset of CROP_ASPECT_PRESETS) {
      const btn = presetBtns.get(preset.id);
      if (!btn) continue;
      const active = session.aspectId === preset.id;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-pressed', String(active));
    }
  }

  function sync() {
    if (destroyed || !session) {
      overlayEl.hidden = true;
      return;
    }

    const liveNode = state.engine.getNode(session.nodeId);
    if (!liveNode) {
      cancel();
      return;
    }

    const cam = canvasEngine.getCamera();
    const vp = canvasEngine.getViewport();
    const zoom = Math.max(0.05, Number(cam.zoom) || 1);

    const { fullCenter, fullWidth, fullHeight, rotation } = session;
    const crop = normalizeImageCrop(session.workingCrop);

    const fullScreenW = fullWidth * zoom;
    const fullScreenH = fullHeight * zoom;
    const fullCenterScreen = canvasEngine.documentToViewport(fullCenter);

    overlayEl.hidden = false;
    overlayEl.classList.toggle('is-interacting', Boolean(drag));

    // Stage represents the rotated full uncropped image box in viewport coordinates
    stageEl.style.left = `${fullCenterScreen.x - fullScreenW / 2}px`;
    stageEl.style.top = `${fullCenterScreen.y - fullScreenH / 2}px`;
    stageEl.style.width = `${fullScreenW}px`;
    stageEl.style.height = `${fullScreenH}px`;
    stageEl.style.transform = rotation ? `rotate(${rotation}deg)` : 'none';

    const cropLeftPx = crop.x * fullScreenW;
    const cropTopPx = crop.y * fullScreenH;
    const cropWPx = Math.max(4, crop.width * fullScreenW);
    const cropHPx = Math.max(4, crop.height * fullScreenH);
    const cropRightPx = cropLeftPx + cropWPx;
    const cropBottomPx = cropTopPx + cropHPx;

    // 4 exterior scrim rectangles inside the full image stage
    scrimTop.style.left = '0px';
    scrimTop.style.top = '0px';
    scrimTop.style.width = `${fullScreenW}px`;
    scrimTop.style.height = `${Math.max(0, cropTopPx)}px`;

    scrimBottom.style.left = '0px';
    scrimBottom.style.top = `${Math.min(fullScreenH, cropBottomPx)}px`;
    scrimBottom.style.width = `${fullScreenW}px`;
    scrimBottom.style.height = `${Math.max(0, fullScreenH - cropBottomPx)}px`;

    scrimLeft.style.left = '0px';
    scrimLeft.style.top = `${cropTopPx}px`;
    scrimLeft.style.width = `${Math.max(0, cropLeftPx)}px`;
    scrimLeft.style.height = `${cropHPx}px`;

    scrimRight.style.left = `${Math.min(fullScreenW, cropRightPx)}px`;
    scrimRight.style.top = `${cropTopPx}px`;
    scrimRight.style.width = `${Math.max(0, fullScreenW - cropRightPx)}px`;
    scrimRight.style.height = `${cropHPx}px`;

    // Crop boundary frame positioned inside the stage
    frameEl.style.left = `${cropLeftPx}px`;
    frameEl.style.top = `${cropTopPx}px`;
    frameEl.style.width = `${cropWPx}px`;
    frameEl.style.height = `${cropHPx}px`;

    // Full-brightness preview image aligned identically with the ghost image behind the scrim
    previewImg.style.left = `${-cropLeftPx}px`;
    previewImg.style.top = `${-cropTopPx}px`;
    previewImg.style.width = `${fullScreenW}px`;
    previewImg.style.height = `${fullScreenH}px`;

    // Update rotation-aware resize handle cursors
    for (const [id, btn] of handleEls.entries()) {
      const cursor = getCustomResizeCursor(id, rotation) || 'default';
      btn.style.cursor = cursor;
    }

    // Position floating toolbar centered horizontally near the bottom of the full image / crop bounds
    const cropLocalCenter = {
      x: (crop.x + crop.width / 2 - 0.5) * fullWidth,
      y: (crop.y + crop.height / 2 - 0.5) * fullHeight,
    };
    const cropWorldOffset = rotateVec(cropLocalCenter.x, cropLocalCenter.y, degToRad(rotation));
    const cropCenterScreen = canvasEngine.documentToViewport({
      x: fullCenter.x + cropWorldOffset.x,
      y: fullCenter.y + cropWorldOffset.y,
    });

    // Estimate axis-aligned bottom of the rotated crop box
    const halfW = cropWPx / 2;
    const halfH = cropHPx / 2;
    const cos = Math.abs(Math.cos(degToRad(rotation)));
    const sin = Math.abs(Math.sin(degToRad(rotation)));
    const aabbHalfH = halfW * sin + halfH * cos;
    const preferredTop = cropCenterScreen.y + aabbHalfH + 16;
    const maxTop = Math.max(12, (vp.height || 600) - 56);
    const clampedTop = preferredTop > maxTop
      ? Math.max(12, cropCenterScreen.y - aabbHalfH - 48)
      : preferredTop;

    const minCenterX = 190;
    const maxCenterX = Math.max(minCenterX, (vp.width || 800) - 190);
    const clampedX = Math.max(minCenterX, Math.min(maxCenterX, cropCenterScreen.x));

    toolbarEl.style.left = `${clampedX}px`;
    toolbarEl.style.top = `${clampedTop}px`;
    syncToolbarState();
  }

  function finishSession(appliedResult = null) {
    if (drag) {
      drag = null;
    }
    const prevNodeId = session?.nodeId || null;
    session = null;
    state.croppingImageNodeId = null;
    overlayEl.hidden = true;
    overlayEl.classList.remove('is-interacting');
    if (typeof onStateChange === 'function') {
      onStateChange({ active: false, nodeId: prevNodeId, applied: Boolean(appliedResult) });
    }
    bus.emit('image:crop-changed', { active: false, nodeId: prevNodeId, applied: Boolean(appliedResult) });
    canvasEngine.requestRender();
  }

  function enter(nodeId) {
    if (destroyed) return false;
    if (state.isReadOnly || state.activeBottomMode === 'dev') return false;
    if (!nodeId) return false;

    const node = state.engine.getNode(nodeId);
    if (!isCroppableImageNode(node)) return false;

    const primary = getPrimaryImageFill(node);
    if (!primary || !primary.fill?.assetId) return false;

    // Exit any competing edit mode cleanly
    if (state.textEditor?.isEditing?.()) state.textEditor.commitEdit?.();
    if (state.vectorEditApi?.isEditing?.()) state.vectorEditApi.exit?.();
    if (state.penDraftApi?.isActive?.()) state.penDraftApi.cancel?.();

    const assetId = primary.fill.assetId.trim();
    const cacheEntry = imageCache?.getImageEntry?.(assetId) || null;
    const imageWidth = Number(cacheEntry?.width || cacheEntry?.image?.naturalWidth || node.size?.width || 100);
    const imageHeight = Number(cacheEntry?.height || cacheEntry?.image?.naturalHeight || node.size?.height || 100);

    const nodePos = { x: Number(node.position?.x ?? 0), y: Number(node.position?.y ?? 0) };
    const nodeSize = { width: Math.max(4, Number(node.size?.width ?? 100)), height: Math.max(4, Number(node.size?.height ?? 100)) };
    const rotation = Number(node.rotation ?? 0);

    function computeCropGeometry(imgWidth, imgHeight) {
      const nextInitialCrop = deriveInitialCropFromFill(primary.fill, nodeSize, imgWidth, imgHeight);
      const nextFullLocal = computeFullImageRectInNodeLocal(nextInitialCrop, nodeSize);
      const nodeCenter = { x: nodePos.x + nodeSize.width / 2, y: nodePos.y + nodeSize.height / 2 };
      const fullLocalCenterOffset = {
        x: nextFullLocal.x + nextFullLocal.width / 2 - nodeSize.width / 2,
        y: nextFullLocal.y + nextFullLocal.height / 2 - nodeSize.height / 2,
      };
      const worldOffset = rotateVec(fullLocalCenterOffset.x, fullLocalCenterOffset.y, degToRad(rotation));
      return {
        initialCrop: nextInitialCrop,
        fullLocal: nextFullLocal,
        fullCenter: {
          x: nodeCenter.x + worldOffset.x,
          y: nodeCenter.y + worldOffset.y,
        },
      };
    }

    const initialGeom = computeCropGeometry(imageWidth, imageHeight);
    const fallbackSrc = `${assetBaseUrl.replace(/\/+$/, '')}/${encodeURIComponent(assetId)}`;
    const cachedSrc = cacheEntry?.image?.src || null;
    const src = cachedSrc || fallbackSrc;

    session = {
      nodeId: node.id,
      fillIndex: primary.index,
      assetId,
      imageWidth: Math.max(1, imageWidth),
      imageHeight: Math.max(1, imageHeight),
      rotation,
      beforeFills: cloneJson(node.fills || []),
      beforePosition: cloneJson(nodePos),
      beforeSize: cloneJson(nodeSize),
      beforeScaleMode: String(primary.fill.scaleMode || 'FILL').toUpperCase(),
      initialCrop: cloneJson(initialGeom.initialCrop),
      workingCrop: cloneJson(initialGeom.initialCrop),
      fullCenter: initialGeom.fullCenter,
      fullWidth: Math.max(4, initialGeom.fullLocal.width),
      fullHeight: Math.max(4, initialGeom.fullLocal.height),
      aspectId: 'free',
      aspectRatio: null,
      hasUserEdited: false,
    };
    const currentSession = session;

    // If image was not yet loaded in cache, recompute natural dimensions (and initial crop if unedited) once decoded
    if (!cacheEntry || cacheEntry.status !== 'loaded') {
      const waitSrc = ghostImg;
      waitSrc.addEventListener('load', () => {
        if (destroyed || session !== currentSession || session.assetId !== assetId) return;
        const nw = Number(waitSrc.naturalWidth || 0);
        const nh = Number(waitSrc.naturalHeight || 0);
        if (nw > 0 && nh > 0 && (nw !== session.imageWidth || nh !== session.imageHeight)) {
          session.imageWidth = nw;
          session.imageHeight = nh;
          if (!session.hasUserEdited) {
            const recomputed = computeCropGeometry(nw, nh);
            session.initialCrop = cloneJson(recomputed.initialCrop);
            session.workingCrop = cloneJson(recomputed.initialCrop);
            session.fullCenter = recomputed.fullCenter;
            session.fullWidth = Math.max(4, recomputed.fullLocal.width);
            session.fullHeight = Math.max(4, recomputed.fullLocal.height);
          }
          sync();
        }
      }, { once: true });
    }

    if (!cachedSrc && state?.workspaceBackend?.isDemoMode?.()) {
      void state.workspaceBackend.getAssetObjectUrl(assetId).then((objUrl) => {
        if (!destroyed && session === currentSession && objUrl) {
          ghostImg.src = objUrl;
          previewImg.src = objUrl;
        }
      });
    } else {
      ghostImg.src = src;
      previewImg.src = src;
    }

    state.croppingImageNodeId = node.id;
    if (selectionEngine && !selectionEngine.isSelected(node.id)) {
      selectionEngine.select(node.id);
    }

    if (typeof onStateChange === 'function') {
      onStateChange({ active: true, nodeId: node.id, applied: false });
    }
    bus.emit('image:crop-changed', { active: true, nodeId: node.id, applied: false });
    sync();
    return true;
  }

  function applyPreset(presetId) {
    if (!session) return false;
    const preset = CROP_ASPECT_PRESETS.find((p) => p.id === presetId);
    if (!preset) return false;
    session.aspectId = preset.id;
    session.aspectRatio = preset.ratio;
    session.hasUserEdited = true;
    if (preset.ratio !== null) {
      session.workingCrop = applyCropAspectRatio(
        session.workingCrop,
        preset.ratio,
        session.imageWidth,
        session.imageHeight,
      );
    }
    sync();
    return true;
  }

  function reset() {
    if (!session) return false;
    session.aspectId = 'free';
    session.aspectRatio = null;
    session.hasUserEdited = true;
    session.workingCrop = { x: 0, y: 0, width: 1, height: 1 };
    sync();
    return true;
  }

  function apply() {
    if (!session) return false;
    const {
      nodeId,
      fillIndex,
      beforeFills,
      beforePosition,
      beforeSize,
      beforeScaleMode,
      initialCrop,
      workingCrop,
    } = session;

    const unchangedCrop = beforeScaleMode === 'CROP' && areCropsEqual(initialCrop, workingCrop);
    const nextRect = computeNodeRectFromCrop(workingCrop);
    const unchangedRect = (
      Math.abs(nextRect.x - beforePosition.x) < 0.05
      && Math.abs(nextRect.y - beforePosition.y) < 0.05
      && Math.abs(nextRect.width - beforeSize.width) < 0.05
      && Math.abs(nextRect.height - beforeSize.height) < 0.05
    );

    if (unchangedCrop && unchangedRect) {
      finishSession(null);
      return true;
    }

    const res = commitImageCrop({
      documentEngine: state.engine,
      historyManager: state.historyManager,
      nodeId,
      fillIndex,
      crop: workingCrop,
      beforeFills,
      beforePosition,
      beforeSize,
      nextPosition: { x: nextRect.x, y: nextRect.y },
      nextSize: { width: nextRect.width, height: nextRect.height },
      label: 'Crop image',
    });

    selectionEngine?.sync?.();
    const updatedNode = state.engine.getNode(nodeId);
    bus.emit('layer:updated', { id: nodeId, node: updatedNode, field: 'fills' });
    finishSession(res);
    return true;
  }

  function cancel() {
    if (!session) return false;
    finishSession(null);
    return true;
  }

  function onOverlayPointerDown(event) {
    if (!session || event.button !== 0) return;
    const targetEl = event.target instanceof Element ? event.target : null;
    if (!targetEl) return;

    if (targetEl.closest('.image-crop-toolbar')) {
      event.stopPropagation();
      return;
    }

    const handleEl = targetEl.closest('[data-crop-handle]');
    if (handleEl) {
      event.preventDefault();
      event.stopPropagation();
      session.hasUserEdited = true;
      drag = {
        mode: 'handle',
        handleId: handleEl.dataset.cropHandle,
        pointerId: event.pointerId,
        startClientX: event.clientX,
        startClientY: event.clientY,
        startCrop: cloneJson(session.workingCrop),
      };
      try {
        handleEl.setPointerCapture?.(event.pointerId);
      } catch {
        // ignore
      }
      overlayEl.classList.add('is-interacting');
      return;
    }

    if (targetEl.closest('[data-crop-frame]')) {
      event.preventDefault();
      event.stopPropagation();
      session.hasUserEdited = true;
      drag = {
        mode: 'pan',
        pointerId: event.pointerId,
        startClientX: event.clientX,
        startClientY: event.clientY,
        startCrop: cloneJson(session.workingCrop),
        startFullCenter: { ...session.fullCenter },
      };
      try {
        frameEl.setPointerCapture?.(event.pointerId);
      } catch {
        // ignore
      }
      overlayEl.classList.add('is-interacting');
    }
  }

  function onWindowPointerMove(event) {
    if (!session || !drag || event.pointerId !== drag.pointerId) return;
    event.preventDefault();
    const cam = canvasEngine.getCamera();
    const zoom = Math.max(0.05, Number(cam.zoom) || 1);
    const dxWorld = (event.clientX - drag.startClientX) / zoom;
    const dyWorld = (event.clientY - drag.startClientY) / zoom;
    const localDelta = rotateVec(dxWorld, dyWorld, -degToRad(session.rotation));
    const startRect = {
      width: Math.max(4, drag.startCrop.width * session.fullWidth),
      height: Math.max(4, drag.startCrop.height * session.fullHeight),
    };

    if (drag.mode === 'handle') {
      session.workingCrop = resizeCropHandle(
        drag.startCrop,
        drag.handleId,
        localDelta,
        startRect,
        {
          aspectRatio: session.aspectRatio,
          imageWidth: session.imageWidth,
          imageHeight: session.imageHeight,
        },
      );
      sync();
      return;
    }

    if (drag.mode === 'pan') {
      const nextCrop = panCropImage(drag.startCrop, localDelta, startRect);
      const shiftLocalX = (drag.startCrop.x - nextCrop.x) * session.fullWidth;
      const shiftLocalY = (drag.startCrop.y - nextCrop.y) * session.fullHeight;
      const shiftWorld = rotateVec(shiftLocalX, shiftLocalY, degToRad(session.rotation));
      session.workingCrop = nextCrop;
      session.fullCenter = {
        x: drag.startFullCenter.x + shiftWorld.x,
        y: drag.startFullCenter.y + shiftWorld.y,
      };
      sync();
    }
  }

  function onWindowPointerUp(event) {
    if (!drag || event.pointerId !== drag.pointerId) return;
    drag = null;
    overlayEl.classList.remove('is-interacting');
  }

  function onToolbarClick(event) {
    if (!session) return;
    const targetEl = event.target instanceof Element ? event.target : null;
    if (!targetEl) return;

    const aspectBtn = targetEl.closest('[data-crop-aspect]');
    if (aspectBtn) {
      event.preventDefault();
      event.stopPropagation();
      applyPreset(aspectBtn.dataset.cropAspect);
      return;
    }

    const actionBtn = targetEl.closest('[data-crop-action]');
    if (actionBtn) {
      event.preventDefault();
      event.stopPropagation();
      const action = actionBtn.dataset.cropAction;
      if (action === 'apply') apply();
      else if (action === 'cancel') cancel();
      else if (action === 'reset') reset();
    }
  }

  overlayEl.addEventListener('pointerdown', onOverlayPointerDown);
  toolbarEl.addEventListener('click', onToolbarClick);
  window.addEventListener('pointermove', onWindowPointerMove);
  window.addEventListener('pointerup', onWindowPointerUp);
  window.addEventListener('pointercancel', onWindowPointerUp);

  function destroy() {
    destroyed = true;
    if (session) {
      session = null;
      state.croppingImageNodeId = null;
    }
    drag = null;
    overlayEl.removeEventListener('pointerdown', onOverlayPointerDown);
    toolbarEl.removeEventListener('click', onToolbarClick);
    window.removeEventListener('pointermove', onWindowPointerMove);
    window.removeEventListener('pointerup', onWindowPointerUp);
    window.removeEventListener('pointercancel', onWindowPointerUp);
    overlayEl.hidden = true;
  }

  return {
    enter,
    apply,
    cancel,
    reset,
    applyPreset,
    isActive: () => Boolean(session),
    getState: () => (session ? {
      nodeId: session.nodeId,
      aspectId: session.aspectId,
      crop: cloneJson(session.workingCrop),
      nodeRect: computeNodeRectFromCrop(session.workingCrop),
    } : null),
    sync,
    destroy,
  };
}
