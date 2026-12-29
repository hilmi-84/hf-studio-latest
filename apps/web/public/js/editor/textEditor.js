const INTERNAL_RICH_TEXT_MIME = 'application/x-hf-frame-richtext';

export function defaultIsLocked(documentEngine, nodeId) {
  let current = documentEngine?.getNode?.(nodeId);
  while (current) {
    if (current.locked) return true;
    current = current.parentId ? documentEngine.getNode(current.parentId) : null;
  }
  return false;
}

function isInspectorRelatedTarget(target) {
  if (!target || typeof target.closest !== 'function') return false;
  return Boolean(
    target.closest('[data-component="right-inspector"]')
    || target.closest('[data-component="color-control"]')
    || target.closest('[data-component="font-manager-modal"]')
    || target.closest('.custom-select-menu')
    || target.closest('[role="listbox"]'),
  );
}

export function createTextEditor({
  state,
  bus,
  canvasEngine,
  selectionEngine,
  overlayEl,
  inputEl,
  backdropEl = null,
  textOps,
  fontStatusChecker = null,
  historyOps = null,
  isNodeLocked = defaultIsLocked,
} = {}) {
  if (!textOps) {
    throw new Error('createTextEditor requires injected textOps from @hf-fig/text-engine.');
  }
  const {
    computeTextLayout,
    createCanvasTextMeasurer,
    deriveTextLayerName,
    getNodeTextData,
    getTextNodeMissingFonts = null,
    getTextRangeMissingFonts = null,
    hexToRgba,
    normalizeTextRuns,
    resolveFontStack,
    resolveTextFill,
    splitTextSliceIntoStyledSegments,
    updateTextCharacters,
  } = textOps;

  function getDocCustomFonts() {
    const doc = state?.engine?.getDocument?.(state?.documentId);
    return Array.isArray(doc?.metadata?.customFonts) ? doc.metadata.customFonts : [];
  }

  function getMissingFontOpts() {
    if (!fontStatusChecker) return {};
    const opts = {};
    if (typeof fontStatusChecker.isDescriptorLoaded === 'function') {
      opts.isDescriptorLoaded = fontStatusChecker.isDescriptorLoaded;
    }
    if (typeof fontStatusChecker.getDescriptorStatus === 'function') {
      opts.getDescriptorStatus = fontStatusChecker.getDescriptorStatus;
    }
    return opts;
  }

  function formatMissingLabel(descriptors = []) {
    if (!Array.isArray(descriptors) || descriptors.length === 0) return 'unknown font';
    return descriptors
      .slice(0, 2)
      .map((d) => `${d.family || 'Unknown'} (${d.weight || 400}${d.style === 'italic' ? ' italic' : ''})`)
      .join(', ');
  }

  function emitMissingFontBlocked(nodeId, missingDescriptors, actionDesc = 'Text editing locked') {
    const label = formatMissingLabel(missingDescriptors);
    bus?.emit?.('toast:show', {
      message: `${actionDesc}: missing font ${label}. Import the font in Font Manager to edit.`,
    });
    bus?.emit?.('inspector:missing-font-blocked', {
      id: nodeId,
      missingDescriptors: Array.isArray(missingDescriptors) ? missingDescriptors : [],
    });
  }

  function evaluateNodeMissingFontLock(node) {
    if (!node || node.type !== 'TEXT' || typeof getTextNodeMissingFonts !== 'function') {
      return { wholeLocked: false, partialLocked: false, healthyAnchor: null, missingDescriptors: [] };
    }
    const customFonts = getDocCustomFonts();
    const opts = getMissingFontOpts();
    const nodeCheck = getTextNodeMissingFonts(node, customFonts, opts);
    if (!nodeCheck.locked) {
      return { wholeLocked: false, partialLocked: false, healthyAnchor: null, missingDescriptors: [] };
    }

    const textData = getNodeTextData(node);
    const chars = String(textData?.characters ?? '');
    if (
      chars.length > 0
      && typeof splitTextSliceIntoStyledSegments === 'function'
      && typeof getTextRangeMissingFonts === 'function'
    ) {
      const segments = splitTextSliceIntoStyledSegments(textData, chars, 0);
      let firstHealthyEnd = null;
      for (const seg of segments) {
        const segCheck = getTextRangeMissingFonts(node, seg.start, seg.end, customFonts, opts);
        if (!segCheck.locked) {
          firstHealthyEnd = seg.end;
          break;
        }
      }
      if (firstHealthyEnd !== null) {
        return {
          wholeLocked: false,
          partialLocked: true,
          healthyAnchor: firstHealthyEnd,
          missingDescriptors: nodeCheck.missingDescriptors,
        };
      }
    }

    return {
      wholeLocked: true,
      partialLocked: false,
      healthyAnchor: null,
      missingDescriptors: nodeCheck.missingDescriptors,
    };
  }

  function checkEditRangeMissingFonts(node, start, end, op = 'insert') {
    if (!node || node.type !== 'TEXT') return { locked: false, missingDescriptors: [] };
    if (typeof getTextRangeMissingFonts !== 'function') return { locked: false, missingDescriptors: [] };

    const textData = getNodeTextData(node);
    const chars = String(textData?.characters ?? '');
    const customFonts = getDocCustomFonts();
    const opts = getMissingFontOpts();
    const s = Math.max(0, Math.min(chars.length, Math.floor(Number(start) || 0)));
    const e = Math.max(s, Math.min(chars.length, Math.floor(Number(end) || 0)));

    if (e > s) {
      return getTextRangeMissingFonts(node, s, e, customFonts, opts);
    }
    if (chars.length === 0) {
      if (typeof getTextNodeMissingFonts === 'function') {
        return getTextNodeMissingFonts(node, customFonts, opts);
      }
      return getTextRangeMissingFonts(node, 0, 0, customFonts, opts);
    }
    if (op === 'backspace') {
      if (s === 0) return { locked: false, missingDescriptors: [] };
      return getTextRangeMissingFonts(node, s - 1, s, customFonts, opts);
    }
    if (op === 'delete') {
      if (s >= chars.length) return { locked: false, missingDescriptors: [] };
      return getTextRangeMissingFonts(node, s, s + 1, customFonts, opts);
    }
    // Insertion at caret: inherits style of preceding character (or char 0 at start)
    const probeStart = s > 0 ? s - 1 : 0;
    const probeEnd = Math.min(chars.length, probeStart + 1);
    return getTextRangeMissingFonts(node, probeStart, probeEnd, customFonts, opts);
  }

  const resolvedBackdropEl = backdropEl || overlayEl?.querySelector?.('[data-text-editor-backdrop]') || null;
  let session = null;
  let suppressBlurCommit = false;
  let lastPointerInInspector = false;
  const domCleanups = [];
  const busUnsubscribers = [];

  function getMeasurer() {
    const ctx = canvasEngine?.getContext?.() || null;
    return ctx ? createCanvasTextMeasurer(ctx) : undefined;
  }

  function addListener(target, eventName, handler, options) {
    if (!target || typeof target.addEventListener !== 'function') return;
    target.addEventListener(eventName, handler, options);
    domCleanups.push(() => {
      if (typeof target.removeEventListener === 'function') {
        target.removeEventListener(eventName, handler, options);
      }
    });
  }

  function renderRichTextBackdrop(textData, nodeOpacity, baseColor, baseFill, targetHeight) {
    if (!resolvedBackdropEl || typeof document === 'undefined' || typeof document.createElement !== 'function') {
      return false;
    }
    const runs = Array.isArray(textData?.runs) ? textData.runs : [];
    const chars = String(textData?.characters ?? '');
    if (runs.length === 0 || typeof splitTextSliceIntoStyledSegments !== 'function') {
      resolvedBackdropEl.replaceChildren();
      resolvedBackdropEl.hidden = true;
      return false;
    }

    const segments = splitTextSliceIntoStyledSegments(textData, chars, 0);
    if (!segments || segments.length === 0) {
      resolvedBackdropEl.replaceChildren();
      resolvedBackdropEl.hidden = true;
      return false;
    }

    resolvedBackdropEl.hidden = false;
    if (resolvedBackdropEl.style) {
      resolvedBackdropEl.style.fontFamily = resolveFontStack(textData.fontFamily);
      resolvedBackdropEl.style.fontSize = `${textData.fontSize}px`;
      resolvedBackdropEl.style.fontWeight = String(textData.fontWeight);
      resolvedBackdropEl.style.fontStyle = textData.fontStyle;
      resolvedBackdropEl.style.lineHeight = String(textData.lineHeight);
      resolvedBackdropEl.style.letterSpacing = `${textData.letterSpacing}px`;
      resolvedBackdropEl.style.textAlign = textData.textAlign;
      resolvedBackdropEl.style.textDecoration = 'none';
      resolvedBackdropEl.style.textTransform = textData.textTransform;
      resolvedBackdropEl.style.color = baseColor;
      resolvedBackdropEl.style.whiteSpace = textData.autoResize === 'width' ? 'pre' : 'pre-wrap';
      resolvedBackdropEl.style.overflowWrap = textData.autoResize === 'width' ? 'normal' : 'break-word';
      resolvedBackdropEl.style.height = `${targetHeight}px`;
    }

    const frag = document.createDocumentFragment();
    for (const seg of segments) {
      const span = document.createElement('span');
      const st = seg.style || {};
      if (span.style) {
        if (st.fontFamily) span.style.fontFamily = resolveFontStack(st.fontFamily);
        if (st.fontSize) span.style.fontSize = `${st.fontSize}px`;
        if (st.fontWeight) span.style.fontWeight = String(st.fontWeight);
        if (st.fontStyle) span.style.fontStyle = st.fontStyle;
        if (st.letterSpacing !== undefined) span.style.letterSpacing = `${st.letterSpacing}px`;
        if (st.textDecoration && st.textDecoration !== 'none') {
          span.style.textDecoration = st.textDecoration === 'strikethrough' ? 'line-through' : st.textDecoration;
        }
        const segAlpha = Math.max(0, Math.min(1, Number(nodeOpacity ?? 1))) * (baseFill?.opacity ?? 1);
        span.style.color = st.color ? hexToRgba(st.color, segAlpha) : baseColor;
      }
      span.textContent = seg.text;
      frag.appendChild(span);
    }
    if (chars.endsWith('\n')) {
      frag.appendChild(document.createTextNode('\n'));
    }
    resolvedBackdropEl.replaceChildren(frag);
    return true;
  }

  function syncOverlay() {
    if (!session || !overlayEl || !inputEl || !state?.engine) return;
    const node = state.engine.getNode(session.nodeId);
    if (!node || node.type !== 'TEXT') {
      cancelEdit();
      return;
    }

    const textData = getNodeTextData(node);
    const measurer = getMeasurer();
    const layout = computeTextLayout(node, node.size, { measurer });
    const cam = canvasEngine?.getCamera?.() || { x: 0, y: 0, zoom: 1 };
    const docWidth = Math.max(4, Number(node.size?.width ?? 40));
    const docHeight = Math.max(4, Number(node.size?.height ?? 20));
    const centerDoc = {
      x: Number(node.position?.x ?? 0) + docWidth / 2,
      y: Number(node.position?.y ?? 0) + docHeight / 2,
    };
    const centerVp = canvasEngine?.documentToViewport
      ? canvasEngine.documentToViewport(centerDoc)
      : centerDoc;

    overlayEl.hidden = false;
    overlayEl.dataset.editingNodeId = node.id;
    overlayEl.dataset.verticalAlign = textData.verticalAlign;
    overlayEl.dataset.autoResize = textData.autoResize;

    if (overlayEl.style) {
      overlayEl.style.left = `${centerVp.x}px`;
      overlayEl.style.top = `${centerVp.y}px`;
      overlayEl.style.width = `${docWidth}px`;
      overlayEl.style.height = `${docHeight}px`;
      overlayEl.style.transform = `translate(-50%, -50%) rotate(${Number(node.rotation ?? 0)}deg) scale(${cam.zoom})`;
    }

    const fill = resolveTextFill(node);
    const nodeOpacity = Math.max(0, Math.min(1, Number(node.opacity ?? 1)));
    const effectiveOpacity = nodeOpacity * fill.opacity;
    const color = fill.visible
      ? hexToRgba(fill.color, effectiveOpacity)
      : 'rgba(255, 255, 255, 0.3)';
    const lineHeightPx = textData.fontSize * textData.lineHeight;
    const targetInputHeight = textData.verticalAlign === 'top'
      ? docHeight
      : Math.min(docHeight, Math.max(lineHeightPx, layout.contentHeight));
    const resolvedHeight = Math.max(lineHeightPx, targetInputHeight);

    const hasRichBackdrop = renderRichTextBackdrop(textData, nodeOpacity, color, fill, resolvedHeight);
    overlayEl.dataset.richText = hasRichBackdrop ? 'true' : 'false';

    if (inputEl.style) {
      inputEl.style.fontFamily = resolveFontStack(textData.fontFamily);
      inputEl.style.fontSize = `${textData.fontSize}px`;
      inputEl.style.fontWeight = String(textData.fontWeight);
      inputEl.style.fontStyle = textData.fontStyle;
      inputEl.style.lineHeight = String(textData.lineHeight);
      inputEl.style.letterSpacing = `${textData.letterSpacing}px`;
      inputEl.style.textAlign = textData.textAlign;
      inputEl.style.textDecoration = hasRichBackdrop
        ? 'none'
        : (textData.textDecoration === 'strikethrough' ? 'line-through' : textData.textDecoration);
      inputEl.style.textTransform = textData.textTransform;
      inputEl.style.color = hasRichBackdrop ? 'transparent' : color;
      inputEl.style.caretColor = fill.visible ? fill.color : '#ffffff';
      inputEl.style.whiteSpace = textData.autoResize === 'width' ? 'pre' : 'pre-wrap';
      inputEl.style.overflowWrap = textData.autoResize === 'width' ? 'normal' : 'break-word';
      inputEl.style.height = `${resolvedHeight}px`;
    }
    if (resolvedBackdropEl && inputEl) {
      resolvedBackdropEl.scrollTop = inputEl.scrollTop || 0;
      resolvedBackdropEl.scrollLeft = inputEl.scrollLeft || 0;
    }
  }

  function hideOverlay() {
    if (overlayEl) {
      overlayEl.hidden = true;
      delete overlayEl.dataset.editingNodeId;
      delete overlayEl.dataset.richText;
      if (overlayEl.style) {
        overlayEl.style.transform = '';
      }
    }
    if (resolvedBackdropEl) {
      resolvedBackdropEl.replaceChildren?.();
      resolvedBackdropEl.hidden = true;
    }
  }

  function recordSelectionSnapshot() {
    if (!session || !inputEl) return null;
    const rawStart = Number(inputEl.selectionStart ?? 0);
    const rawEnd = Number(inputEl.selectionEnd ?? rawStart);
    const start = Math.min(rawStart, rawEnd);
    const end = Math.max(rawStart, rawEnd);
    session.lastSelectionRange = { nodeId: session.nodeId, start, end };
    return session.lastSelectionRange;
  }

  function startEditing(nodeId, { mode = 'edit', selectAllOnStart = false, priorSelectedIds = null } = {}) {
    if (!state?.engine || !nodeId || !overlayEl || !inputEl) return false;
    const node = state.engine.getNode(nodeId);
    if (!node || node.type !== 'TEXT') return false;
    if (node.visible === false || isNodeLocked(state.engine, nodeId)) {
      bus?.emit?.('toast:show', { message: 'Layer is locked or hidden' });
      return false;
    }

    const missingEval = mode === 'create'
      ? { wholeLocked: false, partialLocked: false, healthyAnchor: null, missingDescriptors: [] }
      : evaluateNodeMissingFontLock(node);
    if (missingEval.wholeLocked) {
      emitMissingFontBlocked(nodeId, missingEval.missingDescriptors, 'Text editing locked');
      return false;
    }

    if (session && session.nodeId !== nodeId) {
      commitEdit();
    } else if (session && session.nodeId === nodeId) {
      inputEl.focus?.();
      return true;
    }

    const textData = getNodeTextData(node);
    const initialCaret = (!selectAllOnStart && missingEval.partialLocked && Number.isInteger(missingEval.healthyAnchor))
      ? missingEval.healthyAnchor
      : textData.characters.length;
    const snapshotPrior = Array.isArray(priorSelectedIds)
      ? [...priorSelectedIds]
      : (selectionEngine?.getSelectedNodeIds?.() || []);

    const beforeSnapshot = mode === 'edit' && historyOps?.captureNodePatchSnapshots
      ? historyOps.captureNodePatchSnapshots(state.engine, [nodeId], ['name', 'size', 'text', 'metadata'])
      : null;

    session = {
      nodeId,
      mode,
      previousCharacters: textData.characters,
      previousRuns: Array.isArray(textData.runs) ? textData.runs.map((r) => ({ ...r })) : [],
      previousSize: { ...node.size },
      previousName: node.name,
      previousMetadata: { ...(node.metadata || {}) },
      priorSelectedIds: snapshotPrior,
      beforeSnapshot,
      hasMissingFonts: Boolean(missingEval.partialLocked),
      lastSelectionRange: {
        nodeId,
        start: selectAllOnStart ? 0 : initialCaret,
        end: selectAllOnStart ? textData.characters.length : initialCaret,
      },
    };

    if (selectionEngine && !selectionEngine.isSelected(nodeId)) {
      selectionEngine.select(nodeId);
    }

    canvasEngine?.setEditingTextNodeId?.(nodeId);

    inputEl.value = textData.characters;
    syncOverlay();

    suppressBlurCommit = true;
    try {
      inputEl.focus?.();
      if (selectAllOnStart) {
        inputEl.select?.();
      } else if (typeof inputEl.setSelectionRange === 'function') {
        inputEl.setSelectionRange(initialCaret, initialCaret);
      }
      recordSelectionSnapshot();
    } finally {
      suppressBlurCommit = false;
    }

    bus?.emit?.('text-editor:started', { id: nodeId, mode });
    return true;
  }

  function commitEdit() {
    if (!session) return null;
    const current = session;
    session = null;

    const existing = state?.engine?.getNode?.(current.nodeId);
    let updated = existing || null;
    if (existing && existing.type === 'TEXT') {
      const nextCharacters = inputEl ? String(inputEl.value ?? '') : existing.text?.characters ?? '';
      updated = updateTextCharacters(state.engine, current.nodeId, nextCharacters, {
        measurer: getMeasurer(),
        syncLayerName: true,
      });
    }

    canvasEngine?.setEditingTextNodeId?.(null);
    hideOverlay();

    if (updated && historyOps && state?.historyManager && !state.historyManager.isApplying?.()) {
      if (current.mode === 'create' && historyOps.recordCreateNode) {
        historyOps.recordCreateNode({
          historyManager: state.historyManager,
          documentEngine: state.engine,
          nodeId: updated.id,
          description: `Create ${updated.name || 'Text'}`,
          selectionBefore: current.priorSelectedIds,
          selectionAfter: [updated.id],
        });
      } else if (
        current.mode === 'edit'
        && current.beforeSnapshot
        && historyOps.captureNodePatchSnapshots
        && historyOps.recordNodePatchIfChanged
      ) {
        const afterSnapshot = historyOps.captureNodePatchSnapshots(
          state.engine,
          [updated.id],
          ['name', 'size', 'text', 'metadata'],
        );
        historyOps.recordNodePatchIfChanged({
          historyManager: state.historyManager,
          documentEngine: state.engine,
          type: historyOps.HISTORY_COMMAND_TYPES.TEXT_EDIT,
          description: `Edit ${updated.name || 'Text'}`,
          before: current.beforeSnapshot,
          after: afterSnapshot,
          selectionBefore: current.priorSelectedIds,
          selectionAfter: selectionEngine?.getSelectedNodeIds?.() || [updated.id],
        });
      }
    }

    if (updated) {
      bus?.emit?.('node:text-changed', { id: updated.id, node: updated });
      bus?.emit?.('node:preview-updated', { id: updated.id, node: updated });
    }
    canvasEngine?.requestRender?.();
    bus?.emit?.('text-editor:committed', { id: current.nodeId, mode: current.mode, node: updated });
    return updated;
  }

  function cancelEdit() {
    if (!session) return { cancelled: false };
    const current = session;
    session = null;

    canvasEngine?.setEditingTextNodeId?.(null);
    hideOverlay();

    if (current.mode === 'create') {
      if (state?.engine?.getNode?.(current.nodeId)) {
        state.engine.deleteNode(current.nodeId);
      }
      const validPrior = current.priorSelectedIds.filter((id) => Boolean(state?.engine?.getNode?.(id)));
      if (selectionEngine) {
        if (validPrior.length > 0) {
          selectionEngine.selectMultiple(validPrior);
        } else {
          selectionEngine.clear();
        }
      }
      bus?.emit?.('layer:structure-changed', { action: 'delete', deletedIds: [current.nodeId] });
      canvasEngine?.requestRender?.();
      bus?.emit?.('text-editor:cancelled', { id: current.nodeId, mode: current.mode });
      return { cancelled: true, deleted: true, id: current.nodeId };
    }

    const existing = state?.engine?.getNode?.(current.nodeId);
    let restored = null;
    if (existing && existing.type === 'TEXT') {
      const restoredText = {
        ...getNodeTextData(existing),
        characters: current.previousCharacters,
        runs: current.previousRuns || [],
      };
      restored = state.engine.updateNode(current.nodeId, {
        name: current.previousName,
        size: { ...current.previousSize },
        text: restoredText,
        metadata: {
          ...current.previousMetadata,
          text: current.previousCharacters,
        },
      });
      bus?.emit?.('node:text-changed', { id: current.nodeId, node: restored });
      bus?.emit?.('node:preview-updated', { id: current.nodeId, node: restored });
    }

    canvasEngine?.requestRender?.();
    bus?.emit?.('text-editor:cancelled', { id: current.nodeId, mode: current.mode, node: restored });
    return { cancelled: true, deleted: false, id: current.nodeId, node: restored };
  }

  function onBeforeInput(event) {
    if (!session || !inputEl || !state?.engine) return;
    const node = state.engine.getNode(session.nodeId);
    if (!node || node.type !== 'TEXT') return;
    const start = Math.min(Number(inputEl.selectionStart ?? 0), Number(inputEl.selectionEnd ?? 0));
    const end = Math.max(Number(inputEl.selectionStart ?? 0), Number(inputEl.selectionEnd ?? 0));
    const inputType = String(event?.inputType || '');
    const op = inputType.includes('deleteContentBackward')
      ? 'backspace'
      : (inputType.includes('deleteContentForward') ? 'delete' : 'insert');
    const check = checkEditRangeMissingFonts(node, start, end, op);
    if (check.locked) {
      event?.preventDefault?.();
      emitMissingFontBlocked(node.id, check.missingDescriptors, 'Range editing locked');
    }
  }

  function onInput() {
    if (!session || !inputEl || !state?.engine) return;
    const existing = state.engine.getNode(session.nodeId);
    if (existing && existing.type === 'TEXT') {
      const prevChars = String(existing.text?.characters ?? '');
      const nextChars = String(inputEl.value ?? '');
      if (prevChars !== nextChars) {
        let diffStart = 0;
        const minLen = Math.min(prevChars.length, nextChars.length);
        while (diffStart < minLen && prevChars[diffStart] === nextChars[diffStart]) {
          diffStart += 1;
        }
        let prevEnd = prevChars.length;
        let nextEnd = nextChars.length;
        while (prevEnd > diffStart && nextEnd > diffStart && prevChars[prevEnd - 1] === nextChars[nextEnd - 1]) {
          prevEnd -= 1;
          nextEnd -= 1;
        }
        const op = nextChars.length < prevChars.length && prevEnd === diffStart + 1
          ? 'backspace'
          : 'insert';
        const diffCheck = checkEditRangeMissingFonts(existing, diffStart, prevEnd, op);
        if (diffCheck.locked) {
          inputEl.value = prevChars;
          inputEl.setSelectionRange?.(diffStart, prevEnd);
          emitMissingFontBlocked(existing.id, diffCheck.missingDescriptors, 'Range editing locked');
          return;
        }
      }
    }
    const updated = updateTextCharacters(state.engine, session.nodeId, inputEl.value, {
      measurer: getMeasurer(),
      syncLayerName: true,
    });
    if (updated) {
      recordSelectionSnapshot();
      syncOverlay();
      bus?.emit?.('node:text-changed', { id: updated.id, node: updated });
      bus?.emit?.('node:preview-updated', { id: updated.id, node: updated });
    }
  }

  function serializeSelectionForClipboard() {
    if (!session || !inputEl || !state?.engine) return null;
    const node = state.engine.getNode(session.nodeId);
    if (!node || node.type !== 'TEXT') return null;
    const start = Math.min(Number(inputEl.selectionStart ?? 0), Number(inputEl.selectionEnd ?? 0));
    const end = Math.max(Number(inputEl.selectionStart ?? 0), Number(inputEl.selectionEnd ?? 0));
    if (end <= start) return null;
    const textData = getNodeTextData(node);
    const slice = String(textData.characters || '').slice(start, end);
    const rawRuns = typeof splitTextSliceIntoStyledSegments === 'function'
      ? splitTextSliceIntoStyledSegments(textData, slice, start)
          .map((seg) => ({
            start: seg.start - start,
            end: seg.end - start,
            ...(seg.style?.color ? { color: seg.style.color } : {}),
            ...(seg.style?.fontFamily ? { fontFamily: seg.style.fontFamily } : {}),
            ...(seg.style?.fontSize !== undefined ? { fontSize: seg.style.fontSize } : {}),
            ...(seg.style?.fontWeight !== undefined ? { fontWeight: seg.style.fontWeight } : {}),
            ...(seg.style?.fontStyle ? { fontStyle: seg.style.fontStyle } : {}),
            ...(seg.style?.letterSpacing !== undefined ? { letterSpacing: seg.style.letterSpacing } : {}),
            ...(seg.style?.textDecoration ? { textDecoration: seg.style.textDecoration } : {}),
          }))
      : [];
    const runs = typeof normalizeTextRuns === 'function'
      ? normalizeTextRuns(rawRuns, slice.length, { allowCustomFont: true })
      : rawRuns;
    return { version: 1, text: slice, runs };
  }

  function onCopy(event) {
    if (!session || !event?.clipboardData) return;
    const payload = serializeSelectionForClipboard();
    if (!payload) return;
    event.preventDefault();
    event.clipboardData.setData('text/plain', payload.text);
    event.clipboardData.setData(INTERNAL_RICH_TEXT_MIME, JSON.stringify(payload));
  }

  function onCut(event) {
    if (!session || !event?.clipboardData || !inputEl || !state?.engine) return;
    const node = state.engine.getNode(session.nodeId);
    const start = Math.min(Number(inputEl.selectionStart ?? 0), Number(inputEl.selectionEnd ?? 0));
    const end = Math.max(Number(inputEl.selectionStart ?? 0), Number(inputEl.selectionEnd ?? 0));
    if (node) {
      const check = checkEditRangeMissingFonts(node, start, end, 'backspace');
      if (check.locked) {
        event.preventDefault();
        emitMissingFontBlocked(node.id, check.missingDescriptors, 'Cut locked');
        return;
      }
    }
    const payload = serializeSelectionForClipboard();
    if (!payload) return;
    event.preventDefault();
    event.clipboardData.setData('text/plain', payload.text);
    event.clipboardData.setData(INTERNAL_RICH_TEXT_MIME, JSON.stringify(payload));
    const nextValue = inputEl.value.slice(0, start) + inputEl.value.slice(end);
    inputEl.value = nextValue;
    inputEl.setSelectionRange?.(start, start);
    onInput();
    emitSelectionRange();
  }

  function onPaste(event) {
    if (!session || !event?.clipboardData || !inputEl || !state?.engine) return;
    const existing = state.engine.getNode(session.nodeId);
    const start = Math.min(Number(inputEl.selectionStart ?? 0), Number(inputEl.selectionEnd ?? 0));
    const end = Math.max(Number(inputEl.selectionStart ?? 0), Number(inputEl.selectionEnd ?? 0));
    if (existing) {
      const check = checkEditRangeMissingFonts(existing, start, end, 'insert');
      if (check.locked) {
        event.preventDefault();
        emitMissingFontBlocked(existing.id, check.missingDescriptors, 'Paste locked');
        return;
      }
    }
    const internalRaw = event.clipboardData.getData(INTERNAL_RICH_TEXT_MIME);
    // Strictly never trust or parse pasted HTML; handle only internal validated JSON or plain text.
    if (!internalRaw) return;
    let parsed = null;
    try {
      parsed = JSON.parse(internalRaw);
    } catch {
      return;
    }
    if (!parsed || parsed.version !== 1 || typeof parsed.text !== 'string') return;
    event.preventDefault();

    const pastedText = parsed.text.replace(/\r\n?/g, '\n');
    const nextValue = inputEl.value.slice(0, start) + pastedText + inputEl.value.slice(end);

    inputEl.value = nextValue;
    const caret = start + pastedText.length;
    inputEl.setSelectionRange?.(caret, caret);

    const updated = updateTextCharacters(state.engine, session.nodeId, nextValue, {
      measurer: getMeasurer(),
      syncLayerName: true,
    });
    if (updated && Array.isArray(parsed.runs) && parsed.runs.length > 0 && typeof normalizeTextRuns === 'function') {
      const safePastedRuns = normalizeTextRuns(parsed.runs, pastedText.length, { allowCustomFont: true });
      if (safePastedRuns.length > 0) {
        const currentTextData = getNodeTextData(updated);
        const existingRuns = Array.isArray(currentTextData.runs) ? currentTextData.runs : [];
        const before = [];
        const after = [];
        for (const r of existingRuns) {
          if (r.end <= start) before.push({ ...r });
          else if (r.start >= caret) after.push({ ...r });
          else {
            if (r.start < start) before.push({ ...r, end: start });
            if (r.end > caret) after.push({ ...r, start: caret });
          }
        }
        const shifted = safePastedRuns.map((r) => ({ ...r, start: r.start + start, end: r.end + start }));
        const mergedRuns = normalizeTextRuns([...before, ...shifted, ...after], nextValue.length, {
          allowCustomFont: true,
        });
        state.engine.updateNode(updated.id, {
          text: {
            ...currentTextData,
            runs: mergedRuns,
          },
        });
      }
    }

    recordSelectionSnapshot();
    syncOverlay();
    const finalNode = state.engine.getNode(session.nodeId);
    if (finalNode) {
      bus?.emit?.('node:text-changed', { id: finalNode.id, node: finalNode });
      bus?.emit?.('node:preview-updated', { id: finalNode.id, node: finalNode });
    }
    emitSelectionRange();
  }

  function onKeyDown(event) {
    if (!session) return;
    // Prevent global canvas/workspace shortcuts while user types inside DOM text editor.
    event.stopPropagation();

    if (event.key === 'Escape') {
      event.preventDefault();
      cancelEdit();
      return;
    }

    if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') {
      event.preventDefault();
      commitEdit();
      return;
    }

    if (!inputEl || !state?.engine) return;
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const mutatingKey = event.key === 'Backspace'
      || event.key === 'Delete'
      || event.key === 'Enter'
      || event.key.length === 1;
    if (!mutatingKey) return;

    const node = state.engine.getNode(session.nodeId);
    if (!node || node.type !== 'TEXT') return;
    const start = Math.min(Number(inputEl.selectionStart ?? 0), Number(inputEl.selectionEnd ?? 0));
    const end = Math.max(Number(inputEl.selectionStart ?? 0), Number(inputEl.selectionEnd ?? 0));
    const op = event.key === 'Backspace'
      ? 'backspace'
      : (event.key === 'Delete' ? 'delete' : 'insert');
    const check = checkEditRangeMissingFonts(node, start, end, op);
    if (check.locked) {
      event.preventDefault();
      emitMissingFontBlocked(node.id, check.missingDescriptors, 'Range editing locked');
    }
  }

  function onBlur(event) {
    if (!session || suppressBlurCommit) return;
    if (lastPointerInInspector || isInspectorRelatedTarget(event?.relatedTarget)) {
      recordSelectionSnapshot();
      lastPointerInInspector = false;
      return;
    }
    commitEdit();
  }

  function onPointerDownOverlay(event) {
    event.stopPropagation();
  }

  function onScrollInput() {
    if (resolvedBackdropEl && inputEl) {
      resolvedBackdropEl.scrollTop = inputEl.scrollTop || 0;
      resolvedBackdropEl.scrollLeft = inputEl.scrollLeft || 0;
    }
  }

  function emitSelectionRange() {
    const range = recordSelectionSnapshot();
    if (!range) return;
    bus?.emit?.('text-editor:selection-changed', {
      id: range.nodeId,
      start: range.start,
      end: range.end,
    });
  }

  addListener(overlayEl, 'pointerdown', onPointerDownOverlay);
  addListener(inputEl, 'beforeinput', onBeforeInput);
  addListener(inputEl, 'input', (e) => { onInput(e); emitSelectionRange(); });
  addListener(inputEl, 'select', emitSelectionRange);
  addListener(inputEl, 'keyup', emitSelectionRange);
  addListener(inputEl, 'mouseup', emitSelectionRange);
  addListener(inputEl, 'scroll', onScrollInput);
  addListener(inputEl, 'copy', onCopy);
  addListener(inputEl, 'cut', onCut);
  addListener(inputEl, 'paste', onPaste);
  addListener(inputEl, 'keydown', onKeyDown);
  addListener(inputEl, 'blur', onBlur);

  if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
    const onDocPointerDown = (event) => {
      if (!session) return;
      if (isInspectorRelatedTarget(event.target)) {
        lastPointerInInspector = true;
        recordSelectionSnapshot();
      } else {
        lastPointerInInspector = false;
        if (overlayEl && !overlayEl.contains?.(event.target) && document.activeElement !== inputEl) {
          commitEdit();
        }
      }
    };
    const onDocPointerUp = () => {
      if (lastPointerInInspector) {
        if (typeof window !== 'undefined' && typeof window.setTimeout === 'function') {
          window.setTimeout(() => { lastPointerInInspector = false; }, 120);
        } else {
          lastPointerInInspector = false;
        }
      }
    };
    document.addEventListener('pointerdown', onDocPointerDown, true);
    document.addEventListener('pointerup', onDocPointerUp, true);
    domCleanups.push(() => {
      document.removeEventListener('pointerdown', onDocPointerDown, true);
      document.removeEventListener('pointerup', onDocPointerUp, true);
    });
  }

  if (canvasEngine?.camera?.onChange) {
    busUnsubscribers.push(canvasEngine.camera.onChange(() => {
      if (session) syncOverlay();
    }));
  }

  if (bus?.on) {
    busUnsubscribers.push(
      bus.on('node:preview-updated', ({ id } = {}) => {
        if (session && id === session.nodeId) {
          syncOverlay();
        }
      }),
      bus.on('page:changed', () => {
        if (session) commitEdit();
      }),
      bus.on('tool:select', ({ tool } = {}) => {
        if (session && tool && tool !== 'text' && tool !== 'move') {
          commitEdit();
        }
      }),
      bus.on('layer:toggle-lock', ({ id } = {}) => {
        if (session && id === session.nodeId && isNodeLocked(state?.engine, id)) {
          commitEdit();
        }
      }),
      bus.on('overlay:close-all', () => {
        if (session) {
          cancelEdit();
        }
      }),
    );
  }

  if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
    const onWinBlur = () => {
      if (session && !lastPointerInInspector) commitEdit();
    };
    window.addEventListener('blur', onWinBlur);
    domCleanups.push(() => window.removeEventListener('blur', onWinBlur));
  }

  return {
    startEditing,
    commitEdit,
    cancelEdit,
    syncOverlay,
    isEditing: () => Boolean(session),
    getEditingNodeId: () => session?.nodeId || null,
    getSelectionRange: () => {
      if (!session || !inputEl) return null;
      if (typeof document !== 'undefined' && document.activeElement !== inputEl && session.lastSelectionRange) {
        return { ...session.lastSelectionRange };
      }
      const start = Number(inputEl.selectionStart ?? session.lastSelectionRange?.start ?? 0);
      const end = Number(inputEl.selectionEnd ?? session.lastSelectionRange?.end ?? start);
      return {
        nodeId: session.nodeId,
        start: Math.min(start, end),
        end: Math.max(start, end),
      };
    },
    getSession: () => (session ? { ...session } : null),
    destroy() {
      if (session) commitEdit();
      for (const cleanup of domCleanups) cleanup();
      for (const unsub of busUnsubscribers) {
        if (typeof unsub === 'function') unsub();
      }
      domCleanups.length = 0;
      busUnsubscribers.length = 0;
    },
  };
}
