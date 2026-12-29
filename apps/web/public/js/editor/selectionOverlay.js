import {
  buildSelectionLayerLabel,
  computeSelectionOverlayLayout,
  formatOverlayDimension,
  getCustomHandleCursor,
  getCustomResizeCursor,
  getCustomRotateCursor,
} from '/packages/editor-core/src/index.js';

/**
 * Synchronizes HF Frame's HTML selection overlay (bounds box, 8 rotation-aware custom SVG resize
 * handles, custom SVG rotation handle, Line/Arrow endpoint handles, multi-selection member
 * outlines, unified horizontal layer name & dimension badge layout, and marquee box) using
 * pure DOM APIs and dirty-checked updates to prevent flicker and redundant layout writes.
 */
export function createSelectionOverlay({
  selectionBox,
  selectionLabelsLayer = null,
  selectionLayerLabel = null,
  selectionSizeBadge,
  membersLayer,
  endpointsLayer,
  marqueeBox,
  canvasEngine,
  selectionEngine,
}) {
  const resizeHandleEls = selectionBox
    ? Array.from(selectionBox.querySelectorAll('[data-resize-handle]'))
    : [];
  const rotateHandleEl = selectionBox
    ? selectionBox.querySelector('[data-rotate-handle]')
    : null;
  const startEndpointEl = endpointsLayer
    ? endpointsLayer.querySelector('[data-endpoint-handle="start"]')
    : null;
  const endEndpointEl = endpointsLayer
    ? endpointsLayer.querySelector('[data-endpoint-handle="end"]')
    : null;

  let lastCursorKey = '';
  let lastBadgeText = '';
  let lastLabelText = '';
  let lastBadgePlacement = '';
  let lastLabelPlacement = '';
  let lastEndpointStartCursor = '';
  let lastEndpointEndCursor = '';
  let lastEndpointAriaArrow = null;
  let lastEndpointBoxHidden = null;
  let lastLabelsHidden = null;
  const memberPool = [];

  function setStyleIfChanged(el, prop, value) {
    if (el && el.style[prop] !== value) {
      el.style[prop] = value;
    }
  }

  function setAttrIfChanged(el, name, value) {
    if (el && el.getAttribute?.(name) !== value) {
      el.setAttribute?.(name, value);
    }
  }

  function setHiddenIfChanged(el, hidden) {
    if (el && Boolean(el.hidden) !== Boolean(hidden)) {
      el.hidden = Boolean(hidden);
    }
  }

  function estimatePillWidth(text, minW, maxW, pxPerChar = 6.6, padX = 14) {
    const len = String(text || '').length;
    return Math.max(minW, Math.min(maxW, Math.round(len * pxPerChar + padX)));
  }

  function syncHandleCursors(rotationDeg, selectionMode) {
    const key = `${rotationDeg}|${selectionMode}`;
    if (key === lastCursorKey) return;
    lastCursorKey = key;

    for (const el of resizeHandleEls) {
      const handle = el.dataset.resizeHandle;
      const descriptor = getCustomResizeCursor(handle, rotationDeg, {
        active: selectionMode === 'resize',
      });
      setStyleIfChanged(el, 'cursor', descriptor.cssValue);
    }
    if (rotateHandleEl) {
      const descriptor = getCustomRotateCursor(rotationDeg, {
        active: selectionMode === 'rotate',
      });
      setStyleIfChanged(rotateHandleEl, 'cursor', descriptor.cssValue);
    }
  }

  function syncEndpoints(endpoints) {
    if (!endpointsLayer) return;
    if (!endpoints) {
      if (lastEndpointBoxHidden !== true) {
        endpointsLayer.hidden = true;
        lastEndpointBoxHidden = true;
      }
      return;
    }

    const startVp = canvasEngine.documentToViewport(endpoints.start);
    const endVp = canvasEngine.documentToViewport(endpoints.end);
    const isArrow = Boolean(endpoints.isArrow);

    if (lastEndpointBoxHidden !== false) {
      endpointsLayer.hidden = false;
      lastEndpointBoxHidden = false;
    }
    if (lastEndpointAriaArrow !== isArrow) {
      endpointsLayer.classList.toggle('is-arrow', isArrow);
      lastEndpointAriaArrow = isArrow;
    }

    if (startEndpointEl) {
      setStyleIfChanged(startEndpointEl, 'left', `${startVp.x}px`);
      setStyleIfChanged(startEndpointEl, 'top', `${startVp.y}px`);
      if (!lastEndpointStartCursor) {
        lastEndpointStartCursor = getCustomHandleCursor('endpoint-start').cssValue;
      }
      setStyleIfChanged(startEndpointEl, 'cursor', lastEndpointStartCursor);
      setAttrIfChanged(
        startEndpointEl,
        'aria-label',
        isArrow ? 'Move arrow start point' : 'Move line start point',
      );
    }

    if (endEndpointEl) {
      setStyleIfChanged(endEndpointEl, 'left', `${endVp.x}px`);
      setStyleIfChanged(endEndpointEl, 'top', `${endVp.y}px`);
      if (!lastEndpointEndCursor) {
        lastEndpointEndCursor = getCustomHandleCursor('endpoint-end').cssValue;
      }
      setStyleIfChanged(endEndpointEl, 'cursor', lastEndpointEndCursor);
      endEndpointEl.classList.toggle('is-arrow-end', isArrow);
      setAttrIfChanged(
        endEndpointEl,
        'aria-label',
        isArrow ? 'Move arrow end point (arrowhead)' : 'Move line end point',
      );
    }
  }

  function syncMembers(selectedNodes, primaryId, cam) {
    if (!membersLayer) return;
    const count = selectedNodes && selectedNodes.length > 1 ? selectedNodes.length : 0;
    if (count === 0) {
      for (let i = 0; i < memberPool.length; i += 1) {
        memberPool[i].hidden = true;
      }
      if (memberPool.length > 0 && membersLayer.children?.length > 0) {
        membersLayer.replaceChildren();
        memberPool.length = 0;
      }
      return;
    }

    let appendedAny = false;
    const frag = count > memberPool.length ? document.createDocumentFragment() : null;
    for (let i = 0; i < count; i += 1) {
      const node = selectedNodes[i];
      let outline = memberPool[i];
      if (!outline) {
        outline = document.createElement('div');
        outline.className = 'selection-member-outline';
        memberPool.push(outline);
        frag.appendChild(outline);
        appendedAny = true;
      }
      outline.hidden = false;
      const nextClass = node.id === primaryId
        ? 'selection-member-outline is-primary'
        : 'selection-member-outline';
      if (outline.className !== nextClass) {
        outline.className = nextClass;
      }
      if (outline.dataset.memberId !== node.id) {
        outline.dataset.memberId = node.id;
      }
      const topLeft = canvasEngine.documentToViewport(node.position);
      setStyleIfChanged(outline, 'left', `${topLeft.x}px`);
      setStyleIfChanged(outline, 'top', `${topLeft.y}px`);
      setStyleIfChanged(outline, 'width', `${Math.max(1, node.size.width * cam.zoom)}px`);
      setStyleIfChanged(outline, 'height', `${Math.max(1, node.size.height * cam.zoom)}px`);
      setStyleIfChanged(outline, 'transform', node.rotation ? `rotate(${node.rotation}deg)` : '');
    }
    if (appendedAny && frag) {
      membersLayer.appendChild(frag);
    }
    for (let i = count; i < memberPool.length; i += 1) {
      memberPool[i].hidden = true;
    }
  }

  function syncMarquee(cam) {
    if (!marqueeBox) return;
    const marquee = selectionEngine.getMarqueeRect();
    if (!marquee) {
      if (!marqueeBox.hidden) marqueeBox.hidden = true;
      return;
    }
    const topLeft = canvasEngine.documentToViewport({ x: marquee.x, y: marquee.y });
    if (marqueeBox.hidden) marqueeBox.hidden = false;
    setStyleIfChanged(marqueeBox, 'left', `${topLeft.x}px`);
    setStyleIfChanged(marqueeBox, 'top', `${topLeft.y}px`);
    setStyleIfChanged(marqueeBox, 'width', `${Math.max(1, marquee.width * cam.zoom)}px`);
    setStyleIfChanged(marqueeBox, 'height', `${Math.max(1, marquee.height * cam.zoom)}px`);
  }

  function computeScreenRotateHandleRect(box, isLineSelected) {
    if (isLineSelected) return null;
    const handlePts = typeof selectionEngine.getHandlePositions === 'function'
      ? selectionEngine.getHandlePositions({ rotateOffsetDoc: 28 / Math.max(0.05, canvasEngine.getCamera().zoom) })
      : null;
    if (!handlePts?.rotate) return null;
    const pt = canvasEngine.documentToViewport(handlePts.rotate);
    return {
      left: pt.x - 10,
      top: pt.y - 10,
      right: pt.x + 10,
      bottom: pt.y + 10,
    };
  }

  function syncLabels(bounds, box, selectedNodes, snap, endpoints, isLineSelected) {
    if (lastLabelsHidden !== false) {
      setHiddenIfChanged(selectionLabelsLayer, false);
      lastLabelsHidden = false;
    }

    let nextBadgeText = '';
    if (selectionSizeBadge) {
      if (snap.selectionMode === 'rotate' && !bounds.isMulti) {
        const primary = selectedNodes[0];
        nextBadgeText = `${Math.round((primary?.rotation ?? 0) * 10) / 10}°`;
      } else if (snap.selectionMode === 'endpoint' && endpoints) {
        const dx = endpoints.end.x - endpoints.start.x;
        const dy = endpoints.end.y - endpoints.start.y;
        const len = Math.round(Math.hypot(dx, dy));
        const angle = Math.round(((Math.atan2(dy, dx) * 180) / Math.PI) * 10) / 10;
        nextBadgeText = `${len} · ${angle}°`;
      } else {
        const w = formatOverlayDimension(box.width);
        const h = formatOverlayDimension(box.height);
        nextBadgeText = bounds.isMulti
          ? `${bounds.count} items · ${w} × ${h}`
          : `${w} × ${h}`;
      }
      if (nextBadgeText !== lastBadgeText) {
        selectionSizeBadge.textContent = nextBadgeText;
        lastBadgeText = nextBadgeText;
      }
      setHiddenIfChanged(selectionSizeBadge, false);
    }

    const nextLabelText = selectionLayerLabel
      ? buildSelectionLayerLabel(selectedNodes, bounds.isMulti)
      : '';
    if (selectionLayerLabel) {
      if (nextLabelText !== lastLabelText) {
        selectionLayerLabel.textContent = nextLabelText;
        lastLabelText = nextLabelText;
      }
      setHiddenIfChanged(selectionLayerLabel, !nextLabelText);
    }

    // Legacy fallback if labelsLayer container is not mounted (e.g. minimal mock DOM tests).
    if (!selectionLabelsLayer) return;

    const aabbTopLeft = canvasEngine.documentToViewport({ x: bounds.x, y: bounds.y });
    const aabbBottomRight = canvasEngine.documentToViewport({
      x: bounds.x + bounds.width,
      y: bounds.y + bounds.height,
    });
    const screenAabb = {
      left: Math.min(aabbTopLeft.x, aabbBottomRight.x),
      top: Math.min(aabbTopLeft.y, aabbBottomRight.y),
      right: Math.max(aabbTopLeft.x, aabbBottomRight.x),
      bottom: Math.max(aabbTopLeft.y, aabbBottomRight.y),
      width: Math.abs(aabbBottomRight.x - aabbTopLeft.x),
      height: Math.abs(aabbBottomRight.y - aabbTopLeft.y),
    };

    const vp = canvasEngine.getViewport();
    const isTransforming = Boolean(snap.isTransforming);
    selectionLabelsLayer.classList.toggle('is-transforming', isTransforming);

    const measuredBadgeW = selectionSizeBadge?.offsetWidth > 0
      ? selectionSizeBadge.offsetWidth
      : estimatePillWidth(nextBadgeText, 48, 220, 6.2, 14);
    const measuredBadgeH = selectionSizeBadge?.offsetHeight > 0
      ? selectionSizeBadge.offsetHeight
      : 19;

    const measuredLabelW = selectionLayerLabel?.offsetWidth > 0
      ? selectionLayerLabel.offsetWidth
      : estimatePillWidth(nextLabelText, 40, 220, 6.5, 14);
    const measuredLabelH = selectionLayerLabel?.offsetHeight > 0
      ? selectionLayerLabel.offsetHeight
      : 19;

    const layout = computeSelectionOverlayLayout({
      screenAabb,
      viewport: { width: vp?.width || 1280, height: vp?.height || 800 },
      rotateHandleRect: computeScreenRotateHandleRect(box, isLineSelected),
      labelSize: { width: measuredLabelW, height: measuredLabelH },
      badgeSize: { width: measuredBadgeW, height: measuredBadgeH },
    });

    if (!layout) return;

    if (selectionSizeBadge) {
      setStyleIfChanged(selectionSizeBadge, 'left', `${layout.badge.left}px`);
      setStyleIfChanged(selectionSizeBadge, 'top', `${layout.badge.top}px`);
      if (layout.badge.placement !== lastBadgePlacement) {
        selectionSizeBadge.dataset.placement = layout.badge.placement;
        selectionSizeBadge.classList.toggle('is-docked', layout.badge.dockedInside);
        lastBadgePlacement = layout.badge.placement;
      }
    }

    if (selectionLayerLabel && nextLabelText) {
      setStyleIfChanged(selectionLayerLabel, 'left', `${layout.label.left}px`);
      setStyleIfChanged(selectionLayerLabel, 'top', `${layout.label.top}px`);
      setStyleIfChanged(selectionLayerLabel, 'maxWidth', `${Math.min(260, layout.label.maxWidth)}px`);
      if (layout.label.placement !== lastLabelPlacement) {
        selectionLayerLabel.dataset.placement = layout.label.placement;
        selectionLayerLabel.classList.toggle('is-docked', layout.label.dockedInside);
        lastLabelPlacement = layout.label.placement;
      }
    }
  }

  function hideLabels() {
    if (lastLabelsHidden !== true) {
      setHiddenIfChanged(selectionLabelsLayer, true);
      lastLabelsHidden = true;
    }
    if (selectionLayerLabel) setHiddenIfChanged(selectionLayerLabel, true);
    if (selectionSizeBadge && selectionLabelsLayer) setHiddenIfChanged(selectionSizeBadge, true);
  }

  function sync() {
    const cam = canvasEngine.getCamera();
    syncMarquee(cam);

    if (!selectionBox) return;
    const snap = selectionEngine.getState();
    const bounds = snap.selectionBounds;
    const selectedNodes = typeof selectionEngine.getReadonlySelectedNodes === 'function'
      ? selectionEngine.getReadonlySelectedNodes()
      : selectionEngine.getSelectedNodes();

    if (!bounds || selectedNodes.length === 0) {
      if (!selectionBox.hidden) selectionBox.hidden = true;
      selectionBox.classList.remove('is-line-selected');
      syncMembers(null, null, cam);
      syncEndpoints(null);
      hideLabels();
      return;
    }

    const box = bounds.obb || {
      x: bounds.x,
      y: bounds.y,
      width: bounds.width,
      height: bounds.height,
      rotation: 0,
    };

    const endpoints = !bounds.isMulti && typeof selectionEngine.getEndpointPositions === 'function'
      ? selectionEngine.getEndpointPositions()
      : null;
    const isLineSelected = Boolean(endpoints);

    const topLeft = canvasEngine.documentToViewport({ x: box.x, y: box.y });
    if (selectionBox.hidden) selectionBox.hidden = false;
    selectionBox.classList.toggle('is-multi', bounds.isMulti);
    selectionBox.classList.toggle('is-transforming', snap.isTransforming);
    selectionBox.classList.toggle('is-line-selected', isLineSelected);
    if (selectionBox.dataset.mode !== snap.selectionMode) {
      selectionBox.dataset.mode = snap.selectionMode;
    }

    setStyleIfChanged(selectionBox, 'left', `${topLeft.x}px`);
    setStyleIfChanged(selectionBox, 'top', `${topLeft.y}px`);
    setStyleIfChanged(selectionBox, 'width', `${Math.max(1, box.width * cam.zoom)}px`);
    setStyleIfChanged(selectionBox, 'height', `${Math.max(1, box.height * cam.zoom)}px`);
    setStyleIfChanged(selectionBox, 'transform', box.rotation ? `rotate(${box.rotation}deg)` : '');

    syncHandleCursors(box.rotation, snap.selectionMode);
    syncEndpoints(endpoints);
    syncMembers(selectedNodes, snap.primarySelectedNodeId, cam);
    syncLabels(bounds, box, selectedNodes, snap, endpoints, isLineSelected);
  }

  return { sync, hideLabels };
}
