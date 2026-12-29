const HF_INTERNAL_CLIPBOARD_MIME = 'application/x-hf-frame-clipboard';
const SUPPORTED_PASTE_IMAGE_MIMES = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/avif',
  'image/svg+xml',
  'image/gif',
]);
const SUPPORTED_IMAGE_EXT_RE = /\.(png|jpe?g|webp|avif|svg|gif)$/i;

export function isEditableElementTarget(target, state = null) {
  if (state?.textEditor?.isEditing?.()) return true;
  if (!target) return false;
  if (target.dataset?.textEditorInput !== undefined) return true;
  const tag = typeof target.tagName === 'string' ? target.tagName.toUpperCase() : '';
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable) {
    return true;
  }
  if (typeof target.closest === 'function' && target.closest('[contenteditable="true"], [contenteditable=""]')) {
    return true;
  }
  return false;
}

export function isValidPoint(point) {
  return Boolean(
    point
    && typeof point === 'object'
    && Number.isFinite(Number(point.x))
    && Number.isFinite(Number(point.y)),
  );
}

/**
 * Extract external image files/blobs from a ClipboardEvent DataTransfer object
 * without duplicating entries when browsers mirror items into `files`.
 */
export function extractClipboardImageFiles(clipboardData) {
  if (!clipboardData) return [];
  const extracted = [];
  const seenKeys = new Set();

  const items = Array.from(clipboardData.items || []);
  for (const item of items) {
    if (!item || item.kind !== 'file') continue;
    const type = String(item.type || '').trim().toLowerCase();
    const file = typeof item.getAsFile === 'function' ? item.getAsFile() : null;
    if (!file) continue;
    const fileName = String(file.name || '').trim();
    const looksLikeImage = SUPPORTED_PASTE_IMAGE_MIMES.has(type)
      || SUPPORTED_PASTE_IMAGE_MIMES.has(String(file.type || '').trim().toLowerCase())
      || SUPPORTED_IMAGE_EXT_RE.test(fileName);
    if (!looksLikeImage && type && !type.startsWith('image/')) continue;
    const key = `${fileName}|${file.size}|${file.type || type}`;
    if (!seenKeys.has(key)) {
      seenKeys.add(key);
      extracted.push(file);
    }
  }

  if (extracted.length === 0) {
    for (const file of Array.from(clipboardData.files || [])) {
      if (!file) continue;
      const type = String(file.type || '').trim().toLowerCase();
      const fileName = String(file.name || '').trim();
      if (type.startsWith('image/') || SUPPORTED_IMAGE_EXT_RE.test(fileName) || !type) {
        const key = `${fileName}|${file.size}|${type}`;
        if (!seenKeys.has(key)) {
          seenKeys.add(key);
          extracted.push(file);
        }
      }
    }
  }

  if (extracted.length === 0 && typeof clipboardData.getData === 'function') {
    const svgText = clipboardData.getData('image/svg+xml');
    if (typeof svgText === 'string' && svgText.includes('<svg') && typeof File === 'function') {
      extracted.push(new File([svgText], 'pasted-vector.svg', { type: 'image/svg+xml' }));
    }
  }

  return extracted;
}

/**
 * Deterministic Clipboard Priority Resolver:
 * 1. Valid internal HF Frame clipboard (when prioritized via recent HF copy, explicit HF marker, or no external image)
 * 2. External image data available from system clipboard
 * 3. Native browser/editor text paste when typing or plain text
 */
export function resolveClipboardPasteAction({
  isTyping = false,
  hasValidInternalClipboard = false,
  internalClipboardPrioritized = false,
  clipboardImageFiles = [],
  hasPlainText = false,
  hasInternalMarker = false,
} = {}) {
  if (isTyping) {
    return { action: 'native-text', reason: 'TYPING_TARGET' };
  }

  const imageCount = Array.isArray(clipboardImageFiles) ? clipboardImageFiles.length : 0;

  if (
    hasValidInternalClipboard
    && (internalClipboardPrioritized || hasInternalMarker || imageCount === 0)
  ) {
    return { action: 'internal-paste', reason: 'INTERNAL_PRIORITY' };
  }

  if (imageCount > 0) {
    return { action: 'external-image-import', reason: 'EXTERNAL_IMAGE' };
  }

  if (hasValidInternalClipboard) {
    return { action: 'internal-paste', reason: 'INTERNAL_FALLBACK' };
  }

  if (hasPlainText) {
    return { action: 'native-text', reason: 'PLAIN_TEXT' };
  }

  return { action: 'noop', reason: 'EMPTY' };
}

export function initClipboard({ state, bus, clipboardOps, imageImporter = null }) {
  if (!state || !bus || !clipboardOps) return null;

  function resolvePasteTargetPosition(explicitTargetPosition = null) {
    if (isValidPoint(explicitTargetPosition)) {
      return {
        x: Number(explicitTargetPosition.x),
        y: Number(explicitTargetPosition.y),
      };
    }
    if (isValidPoint(state.lastCanvasCursorDocPoint)) {
      return {
        x: Number(state.lastCanvasCursorDocPoint.x),
        y: Number(state.lastCanvasCursorDocPoint.y),
      };
    }
    if (typeof state.getViewportCenterDocPoint === 'function') {
      const center = state.getViewportCenterDocPoint();
      if (isValidPoint(center)) {
        const pasteCount = Number.isInteger(state.clipboard?.pasteCount) ? state.clipboard.pasteCount : 0;
        const step = (pasteCount > 0 ? pasteCount : 0) * (clipboardOps.DEFAULT_CLIPBOARD_OFFSET ?? 16);
        return {
          x: Number(center.x) + step,
          y: Number(center.y) + step,
        };
      }
    }
    return null;
  }

  function copy(nodeIds = null) {
    if (state.isReadOnly) {
      return { copied: false, count: 0, payload: null };
    }
    const result = clipboardOps.copySelectionToClipboard({
      documentEngine: state.engine,
      selectionEngine: state.selectionEngine,
      nodeIds,
      expandedIds: state.expandedIds,
    });
    if (result?.copied && result.payload) {
      state.clipboard = result.payload;
      state.internalClipboardPriority = true;
    }
    return result;
  }

  function paste({ targetPosition = null } = {}) {
    if (state.isReadOnly || state.activeBottomMode === 'dev') {
      return { pasted: false, reason: 'READ_ONLY', nodes: [], nodeIds: [] };
    }
    if (!state.clipboard || !Array.isArray(state.clipboard.items) || state.clipboard.items.length === 0) {
      return { pasted: false, reason: 'EMPTY_CLIPBOARD', nodes: [], nodeIds: [] };
    }
    const activeDoc = state.engine.getDocument(state.documentId);
    const targetPageId = activeDoc?.activePageId || null;
    const resolvedTarget = resolvePasteTargetPosition(targetPosition);
    const result = clipboardOps.pasteFromClipboard({
      documentEngine: state.engine,
      documentId: state.documentId,
      targetPageId,
      clipboardPayload: state.clipboard,
      historyManager: state.historyManager,
      selectionEngine: state.selectionEngine,
      targetPosition: resolvedTarget,
      onClone: (_oldId, newId, meta) => {
        if (meta?.wasExpanded && state.expandedIds) {
          state.expandedIds.add(newId);
        }
      },
    });
    if (result?.pasted) {
      bus.emit('layer:structure-changed', {
        action: 'paste',
        id: result.nodeIds[0] || null,
        ids: result.nodeIds,
      });
    }
    return result;
  }

  function handleWindowBlur() {
    // Switching windows/tabs means the user may copy external images or screenshots.
    state.internalClipboardPriority = false;
  }

  function handleNativeCopy(event) {
    const activeEl = typeof document !== 'undefined' ? document.activeElement : null;
    if (isEditableElementTarget(event?.target, state) || isEditableElementTarget(activeEl, state)) {
      return;
    }
    if (state.isReadOnly || state.prototypePreviewOpen || state.shareDialogOpen) return;
    if (!state.selectionEngine || state.selectionEngine.getCount() === 0) return;

    const res = copy(state.selectionEngine.getSelectedNodeIds());
    if (res?.copied && event?.clipboardData?.setData) {
      try {
        event.clipboardData.setData(HF_INTERNAL_CLIPBOARD_MIME, String(res.payload?.copiedAt || Date.now()));
        event.preventDefault();
      } catch {
        // Ignore restricted clipboardData mutations
      }
    }
  }

  function handleNativePaste(event) {
    const activeEl = typeof document !== 'undefined' ? document.activeElement : null;
    const isTyping = isEditableElementTarget(event?.target, state) || isEditableElementTarget(activeEl, state);
    if (isTyping || state.prototypePreviewOpen || state.shareDialogOpen) {
      return;
    }

    const clipboardData = event?.clipboardData || null;
    const imageFiles = extractClipboardImageFiles(clipboardData);
    const hasPlainText = Boolean(clipboardData?.getData?.('text/plain'));
    const typesList = Array.from(clipboardData?.types || []);
    const hasInternalMarker = typesList.includes(HF_INTERNAL_CLIPBOARD_MIME)
      || Boolean(clipboardData?.getData?.(HF_INTERNAL_CLIPBOARD_MIME));
    const hasValidInternalClipboard = Boolean(state.clipboard?.items?.length > 0);

    const decision = resolveClipboardPasteAction({
      isTyping: false,
      hasValidInternalClipboard,
      internalClipboardPrioritized: Boolean(state.internalClipboardPriority),
      clipboardImageFiles: imageFiles,
      hasPlainText,
      hasInternalMarker,
    });

    if (decision.action === 'native-text' || decision.action === 'noop') {
      return;
    }

    if (state.isReadOnly || state.activeBottomMode === 'dev') {
      return;
    }

    event.preventDefault();
    const targetPosition = resolvePasteTargetPosition(null);

    if (decision.action === 'internal-paste') {
      paste({ targetPosition });
      return;
    }

    if (decision.action === 'external-image-import') {
      state.internalClipboardPriority = false;
      if (imageImporter && typeof imageImporter.importFiles === 'function') {
        void imageImporter.importFiles(imageFiles, {
          targetPosition,
          allowGif: true,
          source: 'clipboard',
        });
      } else {
        bus.emit('image:import-files', {
          files: imageFiles,
          targetPosition,
          allowGif: true,
          source: 'clipboard',
        });
      }
    }
  }

  const canAttachWindowClipboard = typeof window !== 'undefined' && typeof window.addEventListener === 'function';
  if (canAttachWindowClipboard) {
    window.addEventListener('blur', handleWindowBlur);
    window.addEventListener('copy', handleNativeCopy);
    window.addEventListener('paste', handleNativePaste);
  }

  const unsubscribers = [
    bus.on('clipboard:copy', ({ ids } = {}) => copy(ids ?? null)),
    bus.on('clipboard:paste', ({ targetPosition = null } = {}) => paste({ targetPosition })),
  ];

  return {
    copy,
    paste,
    resolvePasteTargetPosition,
    handleNativePaste,
    handleNativeCopy,
    hasItems: () => Boolean(state.clipboard?.items?.length > 0),
    destroy() {
      if (canAttachWindowClipboard && typeof window.removeEventListener === 'function') {
        window.removeEventListener('blur', handleWindowBlur);
        window.removeEventListener('copy', handleNativeCopy);
        window.removeEventListener('paste', handleNativePaste);
      }
      for (const unsub of unsubscribers) {
        if (typeof unsub === 'function') unsub();
      }
    },
  };
}
