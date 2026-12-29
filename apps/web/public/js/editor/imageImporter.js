function readCsrfToken() {
  if (typeof document === 'undefined' || typeof document.querySelector !== 'function') return '';
  return document.querySelector('meta[name="csrf-token"]')?.getAttribute('content') || '';
}

function readProjectMetaKey(state) {
  if (typeof state?.activeProjectKey === 'string' && state.activeProjectKey.trim()) {
    return state.activeProjectKey.trim();
  }
  if (typeof document === 'undefined' || typeof document.getElementById !== 'function') return null;
  const el = document.getElementById('hf-frame-project-meta');
  if (!el || !el.textContent) return null;
  try {
    const parsed = JSON.parse(el.textContent);
    const key = (typeof parsed?.id === 'string' && parsed.id.trim())
      ? parsed.id.trim()
      : (typeof parsed?.slug === 'string' && parsed.slug.trim() ? parsed.slug.trim() : null);
    if (key && state) state.activeProjectKey = key;
    return key;
  } catch {
    return null;
  }
}

async function readBlobAsUint8Array(file) {
  if (!file) return null;
  if (typeof file.arrayBuffer === 'function') {
    const buf = await file.arrayBuffer();
    return new Uint8Array(buf);
  }
  if (typeof FileReader === 'function') {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        if (reader.result instanceof ArrayBuffer) {
          resolve(new Uint8Array(reader.result));
          return;
        }
        resolve(null);
      };
      reader.onerror = () => reject(new Error('Could not read file bytes.'));
      reader.readAsArrayBuffer(file);
    });
  }
  return null;
}

async function measureRasterDimensions(bytes, mimeType, imageImportOps) {
  const headerDims = imageImportOps.extractRasterDimensionsFromBytes?.(bytes, mimeType);
  if (headerDims && headerDims.width > 0 && headerDims.height > 0) {
    return headerDims;
  }

  if (typeof Blob === 'function' && typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
    const blob = new Blob([bytes], { type: mimeType });
    if (typeof createImageBitmap === 'function') {
      try {
        const bitmap = await createImageBitmap(blob);
        const dims = { width: bitmap.width, height: bitmap.height };
        bitmap.close?.();
        if (dims.width > 0 && dims.height > 0) return dims;
      } catch {
        // Fallback to HTMLImageElement below
      }
    }
    if (typeof Image === 'function') {
      const objectUrl = URL.createObjectURL(blob);
      try {
        const dims = await new Promise((resolve) => {
          const img = new Image();
          img.onload = () => resolve({
            width: img.naturalWidth || img.width || 256,
            height: img.naturalHeight || img.height || 256,
          });
          img.onerror = () => resolve({ width: 256, height: 256 });
          img.src = objectUrl;
        });
        return dims;
      } finally {
        URL.revokeObjectURL?.(objectUrl);
      }
    }
  }

  return { width: 256, height: 256 };
}

/**
 * Dependency-injected HF Frame Image Importer controller (Stage 14.8).
 * Handles UI file picker, Canvas Drag & Drop, and External Clipboard image import
 * using the existing project asset API + DocumentEngine + Undo/Redo + SelectionEngine.
 */
export function initImageImporter({ state, bus, imageImportOps }) {
  if (!state || !bus || !imageImportOps) return null;

  const fileInput = typeof document !== 'undefined'
    ? document.querySelector('[data-image-import-input]')
    : null;

  let isImporting = false;

  function resolvePlacementPoint(explicitTargetPosition = null) {
    if (
      explicitTargetPosition
      && Number.isFinite(Number(explicitTargetPosition.x))
      && Number.isFinite(Number(explicitTargetPosition.y))
    ) {
      return {
        x: Number(explicitTargetPosition.x),
        y: Number(explicitTargetPosition.y),
      };
    }
    if (
      state.lastCanvasCursorDocPoint
      && Number.isFinite(Number(state.lastCanvasCursorDocPoint.x))
      && Number.isFinite(Number(state.lastCanvasCursorDocPoint.y))
    ) {
      return {
        x: Number(state.lastCanvasCursorDocPoint.x),
        y: Number(state.lastCanvasCursorDocPoint.y),
      };
    }
    if (typeof state.getViewportCenterDocPoint === 'function') {
      const center = state.getViewportCenterDocPoint();
      if (center && Number.isFinite(Number(center.x)) && Number.isFinite(Number(center.y))) {
        return center;
      }
    }
    return { x: 240, y: 180 };
  }

  async function importFiles(rawFiles, {
    targetPosition = null,
    allowGif = true,
    source = 'ui',
  } = {}) {
    if (state.isReadOnly || state.activeBottomMode === 'dev') {
      bus.emit('toast:show', { message: 'Switch to Frame mode to import images.' });
      return { imported: false, reason: 'READ_ONLY', nodes: [], nodeIds: [], errors: [] };
    }

    const activeDoc = state.engine?.getDocument?.(state.documentId);
    const targetPageId = activeDoc?.activePageId || null;
    if (!activeDoc || !targetPageId) {
      bus.emit('toast:show', { message: 'No active document page to place images.' });
      return { imported: false, reason: 'NO_ACTIVE_DOCUMENT', nodes: [], nodeIds: [], errors: [] };
    }

    const projectKey = readProjectMetaKey(state);
    if (!projectKey) {
      bus.emit('toast:show', { message: 'Open a saved project before importing images.' });
      return { imported: false, reason: 'NO_PROJECT', nodes: [], nodeIds: [], errors: [] };
    }

    const fileList = Array.from(rawFiles || []).filter(Boolean);
    if (fileList.length === 0) {
      return { imported: false, reason: 'NO_FILES', nodes: [], nodeIds: [], errors: [] };
    }

    isImporting = true;
    const preparedUploads = [];
    const errors = [];

    try {
      for (let idx = 0; idx < fileList.length; idx += 1) {
        const file = fileList[idx];
        const fallbackExt = file.type === 'image/jpeg'
          ? 'jpg'
          : (file.type === 'image/webp'
            ? 'webp'
            : (file.type === 'image/svg+xml' ? 'svg' : 'png'));
        const fileName = (typeof file.name === 'string' && file.name.trim())
          ? file.name.trim()
          : (source === 'clipboard' ? `Pasted image.${fallbackExt}` : `Image ${idx + 1}.${fallbackExt}`);

        const bytes = await readBlobAsUint8Array(file);
        const validation = imageImportOps.validateAndPrepareClientImageBytes({
          bytes,
          fileName,
          declaredMime: file.type || '',
          allowGif,
        });
        if (!validation.valid) {
          errors.push({ fileName, code: validation.code, message: validation.error });
          continue;
        }

        const dims = validation.svgDimensions
          ? validation.svgDimensions
          : await measureRasterDimensions(validation.bytes, validation.mimeType, imageImportOps);

        let payload = null;
        let uploadOk = false;
        if (state?.workspaceBackend?.isDemoMode?.()) {
          try {
            payload = await state.workspaceBackend.uploadImageAsset({
              fileName: validation.fileName,
              mimeType: validation.mimeType,
              bytes: validation.bytes,
              dataBase64: validation.base64,
              width: dims.width,
              height: dims.height,
            });
            uploadOk = Boolean(payload?.ok && payload?.asset?.id);
          } catch (uploadErr) {
            payload = { code: uploadErr?.code || 'UPLOAD_FAILED', error: uploadErr?.message };
          }
        } else {
          const uploadRes = await fetch(`/api/projects/${encodeURIComponent(projectKey)}/assets`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'X-CSRF-Token': readCsrfToken(),
            },
            body: JSON.stringify({
              fileName: validation.fileName,
              mimeType: validation.mimeType,
              dataBase64: validation.base64,
            }),
          });
          payload = await uploadRes.json().catch(() => ({}));
          uploadOk = Boolean(uploadRes.ok && payload?.asset?.id);
        }

        if (!uploadOk || !payload?.asset?.id) {
          errors.push({
            fileName,
            code: payload?.code || 'UPLOAD_FAILED',
            message: payload?.error || `Failed to upload "${fileName}".`,
          });
          continue;
        }

        state.projectAssets = [payload.asset, ...(state.projectAssets || [])];
        state.imageCache?.invalidate?.(payload.asset.id);
        state.imageCache?.preloadAssets?.([payload.asset]);

        preparedUploads.push({
          asset: payload.asset,
          fileName: payload.asset.fileName || validation.fileName,
          mimeType: payload.asset.mimeType || validation.mimeType,
          width: dims.width,
          height: dims.height,
        });
      }

      if (preparedUploads.length === 0) {
        const firstErr = errors[0]?.message || 'No valid images were imported.';
        bus.emit('toast:show', { message: firstErr });
        return {
          imported: false,
          reason: errors[0]?.code || 'IMPORT_FAILED',
          nodes: [],
          nodeIds: [],
          errors,
        };
      }

      const placementPoint = resolvePlacementPoint(targetPosition);
      const placed = imageImportOps.placeImportedImageLayers({
        documentEngine: state.engine,
        documentId: state.documentId,
        targetPageId,
        importedImages: preparedUploads,
        targetPosition: placementPoint,
        historyManager: state.historyManager,
        selectionEngine: state.selectionEngine,
      });

      if (!placed?.placed) {
        return { imported: false, reason: 'PLACEMENT_FAILED', nodes: [], nodeIds: [], errors };
      }

      state.canvasEngine?.requestRender?.();
      bus.emit('assets:updated', { assets: state.projectAssets });
      bus.emit('layer:structure-changed', {
        action: 'import-image',
        id: placed.nodeIds[0] || null,
        ids: placed.nodeIds,
      });
      bus.emit('tool:select', { tool: 'move' });

      const notice = preparedUploads.length === 1
        ? `Imported "${placed.nodes[0]?.name || preparedUploads[0].fileName}"`
        : `Imported ${preparedUploads.length} images`;
      const suffix = errors.length > 0 ? ` (${errors.length} skipped)` : '';
      bus.emit('toast:show', { message: `${notice}${suffix}` });

      return {
        imported: true,
        count: placed.count,
        nodes: placed.nodes,
        nodeIds: placed.nodeIds,
        assets: preparedUploads.map((p) => p.asset),
        errors,
      };
    } catch {
      bus.emit('toast:show', { message: 'Image import failed. Please try again.' });
      return { imported: false, reason: 'IMPORT_EXCEPTION', nodes: [], nodeIds: [], errors };
    } finally {
      isImporting = false;
    }
  }

  function openFilePicker() {
    if (state.isReadOnly || state.activeBottomMode === 'dev') {
      bus.emit('toast:show', { message: 'Switch to Frame mode to import images.' });
      return false;
    }
    if (!fileInput) return false;
    fileInput.value = '';
    fileInput.click();
    return true;
  }

  const onInputChange = () => {
    const files = Array.from(fileInput?.files || []);
    if (fileInput) fileInput.value = '';
    if (files.length === 0) return;
    void importFiles(files, { targetPosition: null, allowGif: true, source: 'picker' });
  };

  fileInput?.addEventListener('change', onInputChange);

  const unsubscribers = [
    bus.on('image:import-request', () => openFilePicker()),
    bus.on('image:import-files', ({ files, targetPosition = null, allowGif = true, source = 'drop' } = {}) => {
      void importFiles(files, { targetPosition, allowGif, source });
    }),
  ];

  return {
    importFiles,
    openFilePicker,
    isImporting: () => isImporting,
    destroy() {
      fileInput?.removeEventListener('change', onInputChange);
      for (const unsub of unsubscribers) {
        if (typeof unsub === 'function') unsub();
      }
    },
  };
}
