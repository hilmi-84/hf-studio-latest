const SVG_NS = 'http://www.w3.org/2000/svg';
const MAX_CSS_DEPTH = 12;

// Virtualization geometry matching editor.css (.layer-row height: 28px, .layers-scroll gap: 1px)
const LAYER_ROW_HEIGHT = 28;
const LAYER_ROW_GAP = 1;
const LAYER_ROW_STRIDE = LAYER_ROW_HEIGHT + LAYER_ROW_GAP;
const LAYER_OVERSCAN_ROWS = 8;
const DEFAULT_VIEWPORT_HEIGHT = 560;
const DRAG_AUTOSCROLL_EDGE_PX = 28;
const DRAG_AUTOSCROLL_STEP_PX = 18;

function setAttrIfChanged(el, name, value) {
  if (!el || typeof el.setAttribute !== 'function') return;
  const next = String(value);
  if (typeof el.getAttribute === 'function' && el.getAttribute(name) === next) return;
  el.setAttribute(name, next);
}

function removeAttrIfPresent(el, name) {
  if (!el || typeof el.removeAttribute !== 'function') return;
  if (typeof el.getAttribute === 'function' && el.getAttribute(name) === null) return;
  el.removeAttribute(name);
}

function setTextIfChanged(el, value) {
  if (!el) return;
  const next = String(value ?? '');
  if (el.textContent === next) return;
  el.textContent = next;
}

function toggleClassIfChanged(el, className, force) {
  if (!el?.classList) return;
  const next = Boolean(force);
  if (typeof el.classList.contains === 'function' && el.classList.contains(className) === next) {
    return;
  }
  el.classList.toggle(className, next);
}

function setBoolPropIfChanged(el, prop, value) {
  if (!el) return;
  const next = Boolean(value);
  if (el[prop] === next) return;
  el[prop] = next;
}

function setDatasetIfChanged(el, key, value) {
  if (!el?.dataset) return;
  const next = String(value);
  if (el.dataset[key] === next) return;
  el.dataset[key] = next;
}

function createSvgIcon(iconId, className = 'icon icon-sm') {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('class', className);
  svg.setAttribute('aria-hidden', 'true');
  const use = document.createElementNS(SVG_NS, 'use');
  use.setAttribute('href', `#${iconId}`);
  svg.appendChild(use);
  return svg;
}

function setSvgIconHref(buttonEl, iconId) {
  const useEl = buttonEl?.querySelector?.('use');
  if (useEl) {
    setAttrIfChanged(useEl, 'href', `#${iconId}`);
  }
}

function clampCssDepth(depth) {
  const numeric = Number.isInteger(depth) ? depth : 0;
  return Math.max(0, Math.min(MAX_CSS_DEPTH, numeric));
}

function createVirtualSpacer(position) {
  if (typeof document?.createElement !== 'function') return null;
  const spacer = document.createElement('div');
  spacer.className = 'layers-virtual-spacer';
  spacer.dataset.virtualSpacer = position;
  spacer.setAttribute('aria-hidden', 'true');
  return spacer;
}

function setSpacerHeight(spacer, heightPx) {
  if (!spacer?.style) return;
  const next = `${Math.max(0, Math.round(heightPx))}px`;
  if (spacer.style.height !== next) {
    spacer.style.height = next;
  }
}

function cacheRowRefs(row) {
  const refs = {
    row,
    mainEl: row.querySelector?.('.layer-main') || null,
    labelEl: row.querySelector?.('.layer-label') || null,
    chevBtn: row.querySelector?.('[data-action="toggle-expand"]') || null,
    eyeBtn: row.querySelector?.('[data-action="toggle-visibility"]') || null,
    lockBtn: row.querySelector?.('[data-action="toggle-lock"]') || null,
  };
  return refs;
}

function buildLayerRowElement(entry, getNodeIconId) {
  const { node, depth, ancestors, hasChildren } = entry;
  const row = document.createElement('div');
  row.className = 'layer-row';
  if (node.type === 'COMPONENT') row.classList.add('is-component-node');
  if (node.type === 'INSTANCE') row.classList.add('is-instance-node');
  row.dataset.layerId = node.id;
  row.dataset.nodeType = node.type;
  row.dataset.depth = String(clampCssDepth(depth));
  row.dataset.ancestors = ancestors.join(',');
  row.setAttribute('role', 'treeitem');
  row.setAttribute('aria-level', String(depth + 1));
  row.setAttribute('aria-selected', 'false');
  row.setAttribute('tabindex', '-1');
  row.draggable = true;

  const main = document.createElement('div');
  main.className = 'layer-main';

  let chevBtn = null;
  if (hasChildren) {
    chevBtn = document.createElement('button');
    chevBtn.type = 'button';
    chevBtn.className = 'layer-chevron-btn';
    chevBtn.dataset.action = 'toggle-expand';
    chevBtn.setAttribute('aria-label', `Toggle ${node.name} children`);
    chevBtn.setAttribute('aria-expanded', 'true');
    chevBtn.appendChild(createSvgIcon('ico-chevron-down'));
    main.appendChild(chevBtn);
  } else {
    const spacer = document.createElement('span');
    spacer.className = 'layer-chevron-spacer';
    spacer.setAttribute('aria-hidden', 'true');
    main.appendChild(spacer);
  }

  main.appendChild(createSvgIcon(getNodeIconId(node.type), 'icon icon-sm layer-type-icon'));

  const labelEl = document.createElement('span');
  labelEl.className = 'layer-label';
  labelEl.textContent = node.name;
  labelEl.setAttribute('title', node.name);
  main.appendChild(labelEl);

  const actions = document.createElement('div');
  actions.className = 'layer-actions';

  const eyeBtn = document.createElement('button');
  eyeBtn.type = 'button';
  eyeBtn.className = 'layer-mini-btn';
  eyeBtn.dataset.action = 'toggle-visibility';
  eyeBtn.dataset.tooltip = 'Hide layer';
  eyeBtn.setAttribute('aria-label', `Hide ${node.name}`);
  eyeBtn.setAttribute('aria-pressed', 'false');
  eyeBtn.appendChild(createSvgIcon('ico-eye'));

  const lockBtn = document.createElement('button');
  lockBtn.type = 'button';
  lockBtn.className = 'layer-mini-btn';
  lockBtn.dataset.action = 'toggle-lock';
  lockBtn.dataset.tooltip = 'Lock layer';
  lockBtn.setAttribute('aria-label', `Lock ${node.name}`);
  lockBtn.setAttribute('aria-pressed', 'false');
  lockBtn.appendChild(createSvgIcon('ico-lock'));

  actions.appendChild(eyeBtn);
  actions.appendChild(lockBtn);

  row.appendChild(main);
  row.appendChild(actions);

  return {
    row,
    mainEl: main,
    labelEl,
    chevBtn,
    eyeBtn,
    lockBtn,
  };
}

function collectSubtreeIds(engine, rootId) {
  const collected = [];
  const visit = (id) => {
    const node = engine.getNode(id);
    if (!node) return;
    collected.push(id);
    for (const cid of node.childIds || []) {
      visit(cid);
    }
  };
  visit(rootId);
  return collected;
}

function computeDropZoneFromPointer(row, clientY) {
  const rect = row.getBoundingClientRect();
  const height = rect.height || LAYER_ROW_HEIGHT;
  const ratio = Math.max(0, Math.min(1, (clientY - rect.top) / height));
  const nodeType = row.dataset.nodeType || '';
  const isContainer = nodeType === 'FRAME' || nodeType === 'GROUP' || nodeType === 'SECTION' || nodeType === 'COMPONENT';

  if (isContainer) {
    if (ratio < 0.28) return 'before';
    if (ratio > 0.72) return 'after';
    return 'inside';
  }
  return ratio < 0.5 ? 'before' : 'after';
}

export function initLayersPanel({
  state,
  bus,
  getActivePage,
  getNodeIconId,
  layerOps,
  historyOps = null,
  maskOps = null,
  componentOps = null,
}) {
  const {
    computeLayerDropPlan,
    executeLayerDrop,
    isCroppableImageNode = null,
    isEffectivelyHidden,
    isEffectivelyLocked,
    validateLayerName,
  } = layerOps;

  const layersScrollEl = document.querySelector('[data-layers-tree]') || document.querySelector('.layers-scroll');
  const collapseAllBtn = document.querySelector('[data-action="collapse-all-layers"]');

  if (!layersScrollEl) {
    return null;
  }

  let focusedLayerId = null;
  let renamingLayerId = null;
  let activeRenameCleanup = null;
  let dragState = null;

  // Stage 16.3 virtualization state
  const topSpacerEl = createVirtualSpacer('top');
  const bottomSpacerEl = createVirtualSpacer('bottom');
  const mountedRowById = new Map(); // id -> cached row refs object

  let lastFlatPageId = null;
  let lastFlatRevision = null;
  let lastFlatTree = [];
  let cachedMaskedIdSet = new Set();

  let visibleEntries = [];
  let entryById = new Map();
  let visibleIndexById = new Map();
  let hasExpandedOnActivePageCache = false;

  let windowStartIndex = 0;
  let windowEndIndex = 0;
  let totalVirtualHeight = 0;
  let scrollRafId = null;
  let resizeObserver = null;
  let destroyed = false;

  function getViewportHeight() {
    const h = Number(layersScrollEl.clientHeight);
    return Number.isFinite(h) && h > 0 ? h : DEFAULT_VIEWPORT_HEIGHT;
  }

  function getScrollTop() {
    const st = Number(layersScrollEl.scrollTop);
    return Number.isFinite(st) && st > 0 ? st : 0;
  }

  function setScrollTop(value) {
    const maxScroll = Math.max(0, totalVirtualHeight - getViewportHeight());
    const clamped = Math.max(0, Math.min(maxScroll, Number(value) || 0));
    layersScrollEl.scrollTop = clamped;
    return clamped;
  }

  function getRows() {
    return Array.from(layersScrollEl.querySelectorAll('[data-layer-id]'));
  }

  function getRowById(id) {
    if (!id) return null;
    const cached = mountedRowById.get(id);
    if (cached) return cached.row;
    return getRows().find((row) => row.dataset.layerId === id) || null;
  }

  function clearDropIndicators() {
    for (const refs of mountedRowById.values()) {
      const { row } = refs;
      toggleClassIfChanged(row, 'is-dragging', false);
      toggleClassIfChanged(row, 'is-drop-before', false);
      toggleClassIfChanged(row, 'is-drop-after', false);
      toggleClassIfChanged(row, 'is-drop-inside', false);
      toggleClassIfChanged(row, 'is-drop-invalid', false);
    }
  }

  function computeMaskedIds(activePage) {
    const maskedIdSet = new Set();
    if (!maskOps?.collectMaskedSiblingIds || !activePage) {
      return maskedIdSet;
    }
    const scanSiblings = (siblingIds) => {
      if (!Array.isArray(siblingIds) || siblingIds.length === 0) return;
      const nodes = siblingIds.map((sid) => state.engine.getNode(sid)).filter(Boolean);
      const maskedResult = maskOps.collectMaskedSiblingIds(nodes);
      const iter = maskedResult instanceof Map ? maskedResult.keys() : maskedResult;
      for (const mid of iter) {
        maskedIdSet.add(mid);
      }
      for (const n of nodes) {
        if (Array.isArray(n.childIds) && n.childIds.length > 0) {
          scanSiblings(n.childIds);
        }
      }
    };
    scanSiblings(activePage.rootNodeIds || []);
    return maskedIdSet;
  }

  function ensureFlatTree(activePage, forceRefresh = false) {
    if (!activePage || !state?.engine) {
      lastFlatPageId = null;
      lastFlatRevision = null;
      lastFlatTree = [];
      cachedMaskedIdSet = new Set();
      return lastFlatTree;
    }
    const pageRev = typeof state.engine.getPageRevision === 'function'
      ? state.engine.getPageRevision(activePage.id)
      : null;
    const revMatches = pageRev !== null && lastFlatRevision === pageRev;
    if (!forceRefresh && lastFlatPageId === activePage.id && revMatches) {
      return lastFlatTree;
    }
    lastFlatPageId = activePage.id;
    lastFlatRevision = pageRev;
    lastFlatTree = typeof state.engine.getReadonlyFlatNodeTree === 'function'
      ? state.engine.getReadonlyFlatNodeTree(activePage.id)
      : state.engine.flattenNodeTree(activePage.id);
    cachedMaskedIdSet = computeMaskedIds(activePage);
    return lastFlatTree;
  }

  /**
   * Single-pass O(N) projection from the Stage 16.2 read-only DFS flat tree.
   * Derives inherited visibility, inherited lock, collapse culling, and mask membership
   * without calling O(depth) ancestor walks per row.
   */
  function rebuildProjection(activePage, { forceFlat = false } = {}) {
    const flattened = ensureFlatTree(activePage, forceFlat);
    const expandedIds = state?.expandedIds || new Set();
    const nextVisible = [];
    const nextEntryById = new Map();
    const nextIndexById = new Map();
    let anyExpanded = false;

    // Depth-indexed stacks for O(1) parent state inheritance during DFS preorder traversal.
    const hiddenStack = [false];
    const lockedStack = [false];
    const collapsedStack = [false];

    for (let i = 0; i < flattened.length; i += 1) {
      const raw = flattened[i];
      const node = raw?.node;
      if (!node) continue;
      const depth = Number.isInteger(raw.depth) ? raw.depth : 0;
      const hasChildren = Boolean(raw.hasChildren || (Array.isArray(node.childIds) && node.childIds.length > 0));
      const isExpanded = hasChildren && expandedIds.has(node.id);
      if (isExpanded) anyExpanded = true;

      const parentHidden = Boolean(hiddenStack[depth]);
      const parentLocked = Boolean(lockedStack[depth]);
      const ancestorCollapsed = Boolean(collapsedStack[depth]);
      const isSelfHidden = node.visible === false;
      const isSelfLocked = node.locked === true;
      const isMaskLayer = Boolean(
        maskOps?.isMaskNode ? maskOps.isMaskNode(node) : node.metadata?.isMask === true,
      );

      const entry = {
        node,
        depth,
        ancestors: Array.isArray(raw.ancestors) ? raw.ancestors : [],
        hasChildren,
        isExpanded,
        isSelfHidden,
        parentHidden,
        isSelfLocked,
        parentLocked,
        isMaskLayer,
        isMaskedChild: !isMaskLayer && cachedMaskedIdSet.has(node.id),
      };

      nextEntryById.set(node.id, entry);
      if (!ancestorCollapsed) {
        nextIndexById.set(node.id, nextVisible.length);
        nextVisible.push(entry);
      }

      // Propagate state to immediate children (depth + 1)
      hiddenStack[depth + 1] = parentHidden || isSelfHidden;
      lockedStack[depth + 1] = parentLocked || isSelfLocked;
      collapsedStack[depth + 1] = ancestorCollapsed || (hasChildren && !isExpanded);
    }

    visibleEntries = nextVisible;
    entryById = nextEntryById;
    visibleIndexById = nextIndexById;
    hasExpandedOnActivePageCache = anyExpanded;
    totalVirtualHeight = visibleEntries.length > 0
      ? (visibleEntries.length * LAYER_ROW_HEIGHT + (visibleEntries.length - 1) * LAYER_ROW_GAP)
      : 0;
  }

  function resolveFocusedLayerId() {
    if (visibleEntries.length === 0) {
      focusedLayerId = null;
      return null;
    }
    if (focusedLayerId && visibleIndexById.has(focusedLayerId)) {
      return focusedLayerId;
    }
    const primaryId = state.selectionEngine?.getPrimarySelectedNodeId?.() || null;
    if (primaryId && visibleIndexById.has(primaryId)) {
      focusedLayerId = primaryId;
      return primaryId;
    }
    focusedLayerId = visibleEntries[0].node.id;
    return focusedLayerId;
  }

  function syncFocusTabindex() {
    const targetId = resolveFocusedLayerId();
    for (const [id, refs] of mountedRowById.entries()) {
      setAttrIfChanged(refs.row, 'tabindex', id === targetId ? '0' : '-1');
    }
  }

  function syncCollapseAllButton() {
    if (!collapseAllBtn) return;
    const shouldShow = hasExpandedOnActivePageCache;
    setBoolPropIfChanged(collapseAllBtn, 'hidden', !shouldShow);
    setAttrIfChanged(collapseAllBtn, 'aria-hidden', String(!shouldShow));
  }

  function syncRowElement(refs, entry, visibleIndex, totalVisible, targetFocusId) {
    const { row, labelEl, chevBtn, eyeBtn, lockBtn } = refs;
    const {
      node,
      depth,
      ancestors,
      hasChildren,
      isExpanded,
      isSelfHidden,
      parentHidden,
      isSelfLocked,
      parentLocked,
      isMaskLayer,
      isMaskedChild,
    } = entry;
    const id = node.id;

    const isSelected = state.selectionEngine
      ? state.selectionEngine.isSelected(id)
      : id === state.selectedLayerId;
    const isPrimary = state.selectionEngine
      ? state.selectionEngine.isPrimarySelected(id)
      : id === state.selectedLayerId;

    setDatasetIfChanged(row, 'nodeType', node.type);
    setDatasetIfChanged(row, 'depth', clampCssDepth(depth));
    setDatasetIfChanged(row, 'ancestors', ancestors.join(','));
    setBoolPropIfChanged(row, 'hidden', false);

    toggleClassIfChanged(row, 'is-selected', isSelected);
    toggleClassIfChanged(row, 'is-primary-selected', isPrimary);
    toggleClassIfChanged(row, 'is-node-hidden', isSelfHidden);
    toggleClassIfChanged(row, 'is-ancestor-hidden', !isSelfHidden && parentHidden);
    toggleClassIfChanged(row, 'is-node-locked', isSelfLocked);
    toggleClassIfChanged(row, 'is-ancestor-locked', !isSelfLocked && parentLocked);
    toggleClassIfChanged(row, 'is-mask-layer', isMaskLayer);
    toggleClassIfChanged(row, 'is-masked-child', isMaskedChild);
    toggleClassIfChanged(row, 'is-component-node', node.type === 'COMPONENT');
    toggleClassIfChanged(row, 'is-instance-node', node.type === 'INSTANCE');

    setAttrIfChanged(row, 'aria-level', depth + 1);
    setAttrIfChanged(row, 'aria-setsize', totalVisible);
    setAttrIfChanged(row, 'aria-posinset', visibleIndex + 1);
    setAttrIfChanged(row, 'aria-selected', isSelected);
    setAttrIfChanged(row, 'tabindex', id === targetFocusId ? '0' : '-1');

    if (hasChildren) {
      setAttrIfChanged(row, 'aria-expanded', isExpanded);
    } else {
      removeAttrIfPresent(row, 'aria-expanded');
    }

    if (labelEl && renamingLayerId !== id) {
      setTextIfChanged(labelEl, node.name);
      setAttrIfChanged(labelEl, 'title', node.name);
    }

    if (chevBtn) {
      toggleClassIfChanged(chevBtn, 'is-expanded', isExpanded);
      setAttrIfChanged(chevBtn, 'aria-expanded', isExpanded);
      setAttrIfChanged(chevBtn, 'aria-label', `${isExpanded ? 'Collapse' : 'Expand'} ${node.name}`);
    }

    setBoolPropIfChanged(row, 'draggable', !state.isReadOnly && state.activeBottomMode !== 'dev' && renamingLayerId !== id);

    const isReadOnly = Boolean(state.isReadOnly || state.activeBottomMode === 'dev');
    if (eyeBtn) {
      toggleClassIfChanged(eyeBtn, 'is-off', isSelfHidden);
      setBoolPropIfChanged(eyeBtn, 'disabled', isReadOnly);
      setAttrIfChanged(eyeBtn, 'aria-disabled', isReadOnly);
      setAttrIfChanged(eyeBtn, 'aria-pressed', isSelfHidden);
      setAttrIfChanged(eyeBtn, 'aria-label', `${isSelfHidden ? 'Show' : 'Hide'} ${node.name}`);
      setDatasetIfChanged(eyeBtn, 'tooltip', isSelfHidden ? 'Show layer' : 'Hide layer');
      setSvgIconHref(eyeBtn, isSelfHidden ? 'ico-eye-off' : 'ico-eye');
    }

    if (lockBtn) {
      toggleClassIfChanged(lockBtn, 'is-on', isSelfLocked);
      setBoolPropIfChanged(lockBtn, 'disabled', isReadOnly);
      setAttrIfChanged(lockBtn, 'aria-disabled', isReadOnly);
      setAttrIfChanged(lockBtn, 'aria-pressed', isSelfLocked);
      setAttrIfChanged(lockBtn, 'aria-label', `${isSelfLocked ? 'Unlock' : 'Lock'} ${node.name}`);
      setDatasetIfChanged(lockBtn, 'tooltip', isSelfLocked ? 'Unlock layer' : 'Lock layer');
      setSvgIconHref(lockBtn, isSelfLocked ? 'ico-lock' : 'ico-unlock');
    }

    if (dragState && dragState.draggedId === id) {
      toggleClassIfChanged(row, 'is-dragging', true);
    }
  }

  function ensureMountedRow(entry) {
    const id = entry.node.id;
    let refs = mountedRowById.get(id);
    // If a row switched between leaf and container (hasChildren toggled), rebuild just that row.
    if (refs && Boolean(refs.chevBtn) !== entry.hasChildren && renamingLayerId !== id) {
      mountedRowById.delete(id);
      refs = null;
    }
    if (!refs) {
      refs = buildLayerRowElement(entry, getNodeIconId);
      mountedRowById.set(id, refs);
    }
    return refs;
  }

  function clearTruncatedMarkers() {
    removeAttrIfPresent(layersScrollEl, 'data-layers-truncated');
    removeAttrIfPresent(layersScrollEl, 'data-layers-total');
    if (layersScrollEl.dataset) {
      delete layersScrollEl.dataset.layersTruncated;
      delete layersScrollEl.dataset.layersTotal;
    }
  }

  function reconcileChildren(desiredNodes) {
    const canIncremental = typeof layersScrollEl.insertBefore === 'function'
      && typeof layersScrollEl.removeChild === 'function';

    if (!canIncremental) {
      layersScrollEl.replaceChildren(...desiredNodes);
      return;
    }

    const desiredSet = new Set(desiredNodes);
    // Remove stale children first
    const existing = Array.from(layersScrollEl.children || []);
    for (const child of existing) {
      if (!desiredSet.has(child)) {
        layersScrollEl.removeChild(child);
      }
    }

    // Reconcile exact order with minimal DOM moves
    let cursor = layersScrollEl.children?.[0] || null;
    for (let i = 0; i < desiredNodes.length; i += 1) {
      const target = desiredNodes[i];
      if (target === cursor) {
        cursor = layersScrollEl.children?.[i + 1] || null;
      } else {
        layersScrollEl.insertBefore(target, cursor);
        cursor = layersScrollEl.children?.[i + 1] || null;
      }
    }
  }

  function renderWindow() {
    const totalVisible = visibleEntries.length;
    if (totalVisible === 0) {
      windowStartIndex = 0;
      windowEndIndex = 0;
      mountedRowById.clear();
      layersScrollEl.replaceChildren();
      return;
    }

    const viewportHeight = getViewportHeight();
    const maxScroll = Math.max(0, totalVirtualHeight - viewportHeight);
    let scrollTop = getScrollTop();
    if (scrollTop > maxScroll) {
      scrollTop = maxScroll;
      layersScrollEl.scrollTop = maxScroll;
    }

    const start = Math.max(0, Math.floor(scrollTop / LAYER_ROW_STRIDE) - LAYER_OVERSCAN_ROWS);
    const end = Math.min(totalVisible, Math.ceil((scrollTop + viewportHeight) / LAYER_ROW_STRIDE) + LAYER_OVERSCAN_ROWS);
    windowStartIndex = start;
    windowEndIndex = end;

    const targetFocusId = resolveFocusedLayerId();
    const desiredIds = new Set();
    const desiredNodes = [];

    // Keep an active inline rename or drag source mounted even if scrolled outside the window.
    const pinnedBefore = [];
    const pinnedAfter = [];
    const pinnedCandidates = [];
    if (renamingLayerId && visibleIndexById.has(renamingLayerId)) {
      pinnedCandidates.push(renamingLayerId);
    }
    if (dragState?.draggedId && dragState.draggedId !== renamingLayerId && visibleIndexById.has(dragState.draggedId)) {
      pinnedCandidates.push(dragState.draggedId);
    }
    for (const pid of pinnedCandidates) {
      const pIdx = visibleIndexById.get(pid);
      if (pIdx < start) pinnedBefore.push(pIdx);
      else if (pIdx >= end) pinnedAfter.push(pIdx);
    }
    pinnedBefore.sort((a, b) => a - b);
    pinnedAfter.sort((a, b) => a - b);

    const topHeight = start > 0 ? (start * LAYER_ROW_STRIDE - LAYER_ROW_GAP) : 0;
    const bottomHeight = end < totalVisible ? ((totalVisible - end) * LAYER_ROW_STRIDE - LAYER_ROW_GAP) : 0;

    if (topSpacerEl && topHeight > 0) {
      setSpacerHeight(topSpacerEl, topHeight);
      desiredNodes.push(topSpacerEl);
    }

    for (const pIdx of pinnedBefore) {
      const entry = visibleEntries[pIdx];
      const refs = ensureMountedRow(entry);
      setDatasetIfChanged(refs.row, 'virtualPinned', 'true');
      syncRowElement(refs, entry, pIdx, totalVisible, targetFocusId);
      desiredIds.add(entry.node.id);
      desiredNodes.push(refs.row);
    }

    for (let i = start; i < end; i += 1) {
      const entry = visibleEntries[i];
      const refs = ensureMountedRow(entry);
      if (refs.row.dataset?.virtualPinned) {
        delete refs.row.dataset.virtualPinned;
      }
      syncRowElement(refs, entry, i, totalVisible, targetFocusId);
      desiredIds.add(entry.node.id);
      desiredNodes.push(refs.row);
    }

    for (const pIdx of pinnedAfter) {
      const entry = visibleEntries[pIdx];
      const refs = ensureMountedRow(entry);
      setDatasetIfChanged(refs.row, 'virtualPinned', 'true');
      syncRowElement(refs, entry, pIdx, totalVisible, targetFocusId);
      desiredIds.add(entry.node.id);
      desiredNodes.push(refs.row);
    }

    if (bottomSpacerEl && bottomHeight > 0) {
      setSpacerHeight(bottomSpacerEl, bottomHeight);
      desiredNodes.push(bottomSpacerEl);
    }

    for (const id of Array.from(mountedRowById.keys())) {
      if (!desiredIds.has(id)) {
        mountedRowById.delete(id);
      }
    }

    reconcileChildren(desiredNodes);
  }

  function ensureVisibleIndexInView(index) {
    if (index < 0 || index >= visibleEntries.length) return false;
    const viewportHeight = getViewportHeight();
    const currentScroll = getScrollTop();
    const rowTop = index * LAYER_ROW_STRIDE;
    const rowBottom = rowTop + LAYER_ROW_HEIGHT;

    let nextScroll = currentScroll;
    if (rowTop < currentScroll) {
      nextScroll = rowTop;
    } else if (rowBottom > currentScroll + viewportHeight) {
      nextScroll = rowBottom - viewportHeight;
    }

    if (nextScroll !== currentScroll) {
      setScrollTop(nextScroll);
      return true;
    }
    return false;
  }

  function syncTree({ forceFlat = false } = {}) {
    const activePage = getActivePage(state);
    if (!activePage) {
      lastFlatPageId = null;
      lastFlatRevision = null;
      lastFlatTree = [];
      visibleEntries = [];
      entryById.clear();
      visibleIndexById.clear();
      hasExpandedOnActivePageCache = false;
      totalVirtualHeight = 0;
      mountedRowById.clear();
      layersScrollEl.replaceChildren();
      setAttrIfChanged(layersScrollEl, 'data-empty', 'true');
      syncCollapseAllButton();
      return;
    }

    rebuildProjection(activePage, { forceFlat });

    if (visibleEntries.length === 0) {
      setAttrIfChanged(layersScrollEl, 'data-empty', 'true');
    } else {
      removeAttrIfPresent(layersScrollEl, 'data-empty');
    }

    renderWindow();
    syncCollapseAllButton();
  }

  /**
   * Re-render the virtualized DOM tree strictly from Document Engine read-only snapshot.
   * Preserves `state.expandedIds` and scroll position whenever possible.
   */
  function renderTree() {
    if (activeRenameCleanup) {
      activeRenameCleanup(false);
    }

    clearTruncatedMarkers();
    const activePage = getActivePage(state);
    if (!activePage) {
      mountedRowById.clear();
      syncTree({ forceFlat: true });
      return;
    }

    syncTree({ forceFlat: true });
  }

  function toggleExpand(id, forceExpand) {
    if (!id) return false;
    const node = state.engine.getNode(id);
    if (!node || !Array.isArray(node.childIds) || node.childIds.length === 0) return false;

    const currentlyExpanded = state.expandedIds.has(id);
    const nextExpanded = typeof forceExpand === 'boolean' ? forceExpand : !currentlyExpanded;
    if (nextExpanded === currentlyExpanded) return false;

    if (nextExpanded) {
      state.expandedIds.add(id);
    } else {
      state.expandedIds.delete(id);
    }

    // Re-project and re-window without resetting scrollTop (only clamps if content shrank below scrollTop).
    if (typeof document?.createElement === 'function') {
      syncTree();
    }
    return true;
  }

  function collapseAllLayers() {
    const activePage = getActivePage(state);
    if (!activePage || !state?.engine || !state?.expandedIds) return false;
    const flattened = ensureFlatTree(activePage);
    let changed = false;
    for (const entry of flattened) {
      const nid = entry?.node?.id;
      if (nid && state.expandedIds.delete(nid)) {
        changed = true;
      }
    }
    if (!changed) {
      syncCollapseAllButton();
      return false;
    }
    syncTree();
    return true;
  }

  function toggleVisibility(id) {
    if (state.isReadOnly || state.activeBottomMode === 'dev') return null;
    const node = state.engine.getNode(id);
    if (!node) return null;
    const before = { [id]: { visible: node.visible !== false } };
    const updated = state.engine.updateNode(id, { visible: !node.visible });
    if (state.historyManager && historyOps?.recordNodePatchIfChanged) {
      const sel = state.selectionEngine?.getSelectedNodeIds?.() || [];
      historyOps.recordNodePatchIfChanged({
        historyManager: state.historyManager,
        documentEngine: state.engine,
        type: historyOps.HISTORY_COMMAND_TYPES.TOGGLE_VISIBILITY,
        description: updated.visible ? `Show ${updated.name}` : `Hide ${updated.name}`,
        before,
        after: { [id]: { visible: updated.visible !== false } },
        selectionBefore: sel,
        selectionAfter: sel,
      });
    }
    state.selectionEngine?.sync();
    syncTree();
    bus.emit('layer:updated', { id, node: updated, field: 'visible' });
    return updated;
  }

  function toggleLock(id) {
    if (state.isReadOnly || state.activeBottomMode === 'dev') return null;
    const node = state.engine.getNode(id);
    if (!node) return null;
    const before = { [id]: { locked: Boolean(node.locked) } };
    const updated = state.engine.updateNode(id, { locked: !node.locked });
    if (state.historyManager && historyOps?.recordNodePatchIfChanged) {
      const sel = state.selectionEngine?.getSelectedNodeIds?.() || [];
      historyOps.recordNodePatchIfChanged({
        historyManager: state.historyManager,
        documentEngine: state.engine,
        type: historyOps.HISTORY_COMMAND_TYPES.TOGGLE_LOCK,
        description: updated.locked ? `Lock ${updated.name}` : `Unlock ${updated.name}`,
        before,
        after: { [id]: { locked: Boolean(updated.locked) } },
        selectionBefore: sel,
        selectionAfter: sel,
      });
    }
    state.selectionEngine?.sync();
    syncTree();
    bus.emit('layer:updated', { id, node: updated, field: 'locked' });
    return updated;
  }

  function selectLayerFromPanel(id, { shiftKey = false } = {}) {
    const node = state.engine.getNode(id);
    if (!node) return false;

    focusedLayerId = id;
    if (isEffectivelyLocked(state.engine, id)) {
      bus.emit('toast:show', { message: 'Layer is locked' });
      syncFocusTabindex();
      return false;
    }
    if (isEffectivelyHidden(state.engine, id)) {
      bus.emit('toast:show', { message: 'Hidden layer cannot be selected on canvas' });
      syncFocusTabindex();
      return false;
    }

    if (!shiftKey && state.selectionEngine) {
      const selectedIds = state.selectionEngine.getSelectedNodeIds();
      if (selectedIds.length === 1 && selectedIds[0] === id) {
        syncFocusTabindex();
        return false;
      }
    }

    bus.emit('selection:select', {
      id,
      shiftKey: Boolean(shiftKey),
      toggle: Boolean(shiftKey),
    });
    return true;
  }

  function revealLayer(id, { expandAncestors = true, scroll = true } = {}) {
    if (!id || !state?.engine) return null;
    const node = state.engine.getNode(id);
    if (!node) return null;

    if (expandAncestors && state.expandedIds) {
      let parentId = node.parentId ?? null;
      const visited = new Set([id]);
      while (parentId && !visited.has(parentId)) {
        visited.add(parentId);
        state.expandedIds.add(parentId);
        parentId = state.engine.getNode(parentId)?.parentId ?? null;
      }
    }

    const activePage = getActivePage(state);
    if (!activePage) return null;

    rebuildProjection(activePage);
    if (!visibleIndexById.has(id)) {
      rebuildProjection(activePage, { forceFlat: true });
    }

    const targetIndex = visibleIndexById.get(id);
    if (targetIndex === undefined) {
      renderWindow();
      syncCollapseAllButton();
      return null;
    }

    focusedLayerId = id;
    if (scroll) {
      ensureVisibleIndexInView(targetIndex);
    }

    removeAttrIfPresent(layersScrollEl, 'data-empty');
    renderWindow();
    syncCollapseAllButton();

    const row = getRowById(id);
    if (row && scroll && typeof row.scrollIntoView === 'function') {
      row.scrollIntoView({ block: 'nearest' });
    }
    return row;
  }

  function startRename(id) {
    if (state.isReadOnly || state.activeBottomMode === 'dev' || !id) return false;
    const node = state.engine.getNode(id);
    if (!node) return false;

    if (activeRenameCleanup) {
      activeRenameCleanup(false);
    }

    let row = getRowById(id);
    if (!row || !visibleIndexById.has(id)) {
      row = revealLayer(id, { expandAncestors: true, scroll: true });
    }
    if (!row) return false;

    const refs = mountedRowById.get(id);
    const mainEl = refs?.mainEl || row.querySelector?.('.layer-main');
    const labelEl = refs?.labelEl || row.querySelector?.('.layer-label');
    if (!mainEl || !labelEl) return false;

    renamingLayerId = id;
    setBoolPropIfChanged(row, 'draggable', false);
    toggleClassIfChanged(row, 'is-renaming', true);

    const input = document.createElement('input');
    input.type = 'text';
    input.className = 'layer-rename-input';
    input.value = node.name;
    input.setAttribute('aria-label', `Rename ${node.name}`);

    labelEl.hidden = true;
    mainEl.appendChild(input);

    let finished = false;
    const finish = (shouldSave, { restoreFocus = false } = {}) => {
      if (finished) return;
      finished = true;
      renamingLayerId = null;
      activeRenameCleanup = null;

      const rawValue = input.value;
      input.removeEventListener('keydown', onInputKeyDown);
      input.removeEventListener('blur', onInputBlur);
      input.remove();

      labelEl.hidden = false;
      setBoolPropIfChanged(row, 'draggable', !state.isReadOnly && state.activeBottomMode !== 'dev');
      toggleClassIfChanged(row, 'is-renaming', false);

      if (shouldSave) {
        const validation = validateLayerName(rawValue);
        if (!validation.valid) {
          bus.emit('toast:show', { message: validation.reason });
        } else if (validation.name !== node.name) {
          const beforeSnap = state.historyManager && historyOps?.captureNodePatchSnapshots
            ? historyOps.captureNodePatchSnapshots(state.engine, [id], ['name', 'metadata'])
            : null;
          if (node.type === 'TEXT') {
            state.engine.updateNode(id, {
              metadata: { ...(node.metadata || {}), customName: true },
            });
          }
          const updated = state.engine.renameNode(id, validation.name);
          if (beforeSnap && state.historyManager && historyOps?.recordNodePatchIfChanged) {
            const afterSnap = historyOps.captureNodePatchSnapshots(state.engine, [id], ['name', 'metadata']);
            const sel = state.selectionEngine?.getSelectedNodeIds?.() || [];
            historyOps.recordNodePatchIfChanged({
              historyManager: state.historyManager,
              documentEngine: state.engine,
              type: historyOps.HISTORY_COMMAND_TYPES.RENAME_NODE,
              description: `Rename to ${updated.name}`,
              before: beforeSnap,
              after: afterSnap,
              selectionBefore: sel,
              selectionAfter: sel,
            });
          }
          setTextIfChanged(labelEl, updated.name);
          setAttrIfChanged(labelEl, 'title', updated.name);
          bus.emit('layer:renamed', { id, name: updated.name, node: updated });
        }
      }

      syncTree();
      if (restoreFocus) {
        const activeRow = getRowById(id);
        activeRow?.focus?.();
      }
    };

    const onInputKeyDown = (event) => {
      if (event.key === 'Enter') {
        event.preventDefault();
        event.stopPropagation();
        finish(true, { restoreFocus: true });
      } else if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        finish(false, { restoreFocus: true });
      }
    };

    const onInputBlur = () => {
      finish(true, { restoreFocus: false });
    };

    activeRenameCleanup = (commit) => finish(commit, { restoreFocus: false });

    input.addEventListener('keydown', onInputKeyDown);
    input.addEventListener('blur', onInputBlur);
    input.focus?.();
    input.select?.();
    return true;
  }

  function duplicateLayers(idOrIds) {
    if (state.isReadOnly || state.activeBottomMode === 'dev') return [];
    const rawIds = Array.isArray(idOrIds)
      ? idOrIds
      : (typeof idOrIds === 'string' && idOrIds
          ? [idOrIds]
          : (state.selectionEngine?.getSelectedNodeIds?.() || []));
    const uniqueIds = Array.from(
      new Set(rawIds.filter((nid) => typeof nid === 'string' && Boolean(state.engine.getNode(nid)))),
    );
    if (uniqueIds.length === 0) return [];

    const selectionBefore = state.selectionEngine?.getSelectedNodeIds?.() || [];
    const expandedToMirror = new Set();
    const onClone = (origId, nextId) => {
      if (state.expandedIds.has(origId)) {
        expandedToMirror.add(nextId);
      }
    };

    let clonedNodes = [];
    if (typeof state.engine.duplicateNodes === 'function') {
      clonedNodes = state.engine.duplicateNodes(uniqueIds, { offsetX: 16, offsetY: 16, onClone });
    } else {
      for (const sid of uniqueIds) {
        const cloned = state.engine.duplicateNode(sid, { offsetX: 16, offsetY: 16, onClone });
        if (cloned) clonedNodes.push(cloned);
      }
    }
    if (clonedNodes.length === 0) return [];

    for (const nextId of expandedToMirror) {
      const clonedNode = state.engine.getNode(nextId);
      if (clonedNode?.childIds?.length > 0) {
        state.expandedIds.add(nextId);
      }
    }

    const clonedIds = clonedNodes.map((n) => n.id);
    const selectableIds = clonedIds.filter(
      (cid) => !isEffectivelyLocked(state.engine, cid) && !isEffectivelyHidden(state.engine, cid),
    );
    if (selectableIds.length === 1 && typeof state.selectionEngine?.select === 'function') {
      state.selectionEngine.select(selectableIds[0]);
    } else if (selectableIds.length > 0 && typeof state.selectionEngine?.selectMultiple === 'function') {
      state.selectionEngine.selectMultiple(selectableIds);
    } else {
      state.selectionEngine?.sync?.();
    }

    if (state.historyManager && historyOps?.recordDuplicateNode) {
      const selectionAfter = state.selectionEngine?.getSelectedNodeIds?.() || selectableIds;
      const desc = clonedNodes.length === 1
        ? `Duplicate ${clonedNodes[0].name.replace(/ \(Copy\)$/, '')}`
        : `Duplicate ${clonedNodes.length} layers`;
      historyOps.recordDuplicateNode({
        historyManager: state.historyManager,
        documentEngine: state.engine,
        clonedNodeIds: clonedIds,
        description: desc,
        selectionBefore,
        selectionAfter,
      });
    }

    focusedLayerId = state.selectionEngine?.getPrimarySelectedNodeId?.() || clonedIds[0] || null;
    renderTree();
    bus.emit('layer:structure-changed', {
      action: 'duplicate',
      id: clonedIds[0] || null,
      ids: clonedIds,
    });
    return clonedNodes;
  }

  function duplicateLayer(idOrIds) {
    if (Array.isArray(idOrIds)) {
      return duplicateLayers(idOrIds);
    }
    if (typeof idOrIds === 'string' && idOrIds) {
      const cloned = duplicateLayers([idOrIds]);
      return cloned[0] || null;
    }
    const selected = state.selectionEngine?.getSelectedNodeIds?.() || [];
    const cloned = duplicateLayers(selected);
    return selected.length <= 1 ? (cloned[0] || null) : cloned;
  }

  function executeSafeDelete(uniqueIds, mode = 'reject') {
    try {
      const result = componentOps.deleteLayersSafely({
        documentEngine: state.engine,
        documentId: state.documentId,
        nodeIds: uniqueIds,
        mode,
        historyManager: state.historyManager,
        selectionEngine: state.selectionEngine,
      });
      if (!result?.deleted) return [];

      for (const sid of result.deletedIds) {
        state.expandedIds.delete(sid);
      }
      if (focusedLayerId && !state.engine.getNode(focusedLayerId)) {
        focusedLayerId = null;
      }
      if (state.selectedConnectionSource === 'canvas-noodle') {
        state.selectedConnectionSource = null;
      }

      state.selectionEngine?.sync();
      renderTree();
      bus.emit('layer:structure-changed', {
        action: 'delete',
        deletedIds: result.deletedIds,
        detachedIds: result.detachedIds || [],
      });

      if (result.detachedCount > 0) {
        bus.emit('toast:show', {
          message: `Detached ${result.detachedCount} instance${result.detachedCount === 1 ? '' : 's'} & deleted component`,
        });
      } else if (result.deletedComponents?.length === 1) {
        bus.emit('toast:show', {
          message: `Component "${result.deletedComponents[0].name}" deleted`,
        });
      }

      return result.deletedIds;
    } catch (err) {
      renderTree();
      bus.emit('toast:show', {
        message: err?.message || 'Unable to delete selection cleanly.',
      });
      return [];
    }
  }

  function deleteLayer(idOrIds) {
    if (state.isReadOnly || state.activeBottomMode === 'dev') return [];
    const rawIds = Array.isArray(idOrIds)
      ? idOrIds
      : (idOrIds ? [idOrIds] : (state.selectionEngine?.getSelectedNodeIds?.() || []));
    const uniqueIds = Array.from(new Set(rawIds.filter(Boolean)));
    if (uniqueIds.length === 0) return [];

    if (componentOps?.inspectLayerDeletionImpact && componentOps?.deleteLayersSafely) {
      const impact = componentOps.inspectLayerDeletionImpact({
        documentEngine: state.engine,
        documentId: state.documentId,
        nodeIds: uniqueIds,
      });
      if (impact.rootDeletes.length === 0) return [];

      if (impact.externalInstances.length > 0) {
        const instCount = impact.externalInstances.length;
        const singleComp = impact.deletedComponents.length === 1 ? impact.deletedComponents[0] : null;
        const title = singleComp
          ? `Delete "${singleComp.name}"?`
          : 'Delete selected components?';
        const message = singleComp
          ? `"${singleComp.name}" is still used by ${instCount} instance${instCount === 1 ? '' : 's'}. Deleting it will detach those instances into independent layers so their appearance is preserved.`
          : `${impact.deletedComponents.length} components in this selection are used by ${instCount} instance${instCount === 1 ? '' : 's'}. Deleting them will detach those instances into independent layers so their appearance is preserved.`;

        bus.emit('modal:confirm', {
          title,
          message,
          confirmLabel: 'Detach Instances & Delete',
          cancelLabel: 'Cancel',
          tone: 'danger',
          onConfirm() {
            executeSafeDelete(uniqueIds, 'detach');
          },
          onCancel() {},
        });
        return [];
      }

      return executeSafeDelete(uniqueIds, 'reject');
    }

    // Legacy fallback path when componentOps is not injected (isolated legacy unit tests)
    const idSet = new Set(uniqueIds);
    const rootDeletes = uniqueIds.filter((candidateId) => {
      let current = state.engine.getNode(candidateId);
      while (current && current.parentId) {
        if (idSet.has(current.parentId)) return false;
        current = state.engine.getNode(current.parentId);
      }
      return true;
    });

    const selectionBefore = state.selectionEngine?.getSelectedNodeIds?.() || [];
    const capturedSubtrees = [];
    if (state.historyManager && historyOps?.captureSubtreeSnapshot) {
      for (const delId of rootDeletes) {
        const snap = historyOps.captureSubtreeSnapshot(state.engine, delId);
        if (snap) capturedSubtrees.push(snap);
      }
      capturedSubtrees.sort((a, b) => a.index - b.index);
    }

    const deletedIds = [];
    for (const delId of rootDeletes) {
      if (!state.engine.getNode(delId)) continue;
      const subtreeIds = collectSubtreeIds(state.engine, delId);
      state.engine.deleteNode(delId);
      for (const sid of subtreeIds) {
        state.expandedIds.delete(sid);
        deletedIds.push(sid);
      }
    }

    if (deletedIds.length === 0) return [];

    if (focusedLayerId && deletedIds.includes(focusedLayerId)) {
      focusedLayerId = null;
    }

    state.selectionEngine?.sync();
    if (state.historyManager && historyOps?.recordDeletedSubtrees && capturedSubtrees.length > 0) {
      historyOps.recordDeletedSubtrees({
        historyManager: state.historyManager,
        documentEngine: state.engine,
        subtrees: capturedSubtrees,
        selectionBefore,
        selectionAfter: state.selectionEngine?.getSelectedNodeIds?.() || [],
      });
    }
    renderTree();
    bus.emit('layer:structure-changed', { action: 'delete', deletedIds });
    return deletedIds;
  }

  function onScroll() {
    if (destroyed) return;
    if (typeof window !== 'undefined' && typeof window.requestAnimationFrame === 'function') {
      if (scrollRafId !== null) return;
      scrollRafId = window.requestAnimationFrame(() => {
        scrollRafId = null;
        if (!destroyed) renderWindow();
      });
      return;
    }
    renderWindow();
  }

  function onClick(event) {
    const targetEl = event.target instanceof Element ? event.target : null;
    if (!targetEl) return;
    if (targetEl.classList?.contains('layer-rename-input')) return;

    const row = targetEl.closest('[data-layer-id]');
    if (!row) return;
    const id = row.dataset.layerId;
    if (!id) return;

    if (targetEl.closest('[data-action="toggle-expand"]')) {
      toggleExpand(id);
      return;
    }
    if (targetEl.closest('[data-action="toggle-visibility"]')) {
      toggleVisibility(id);
      return;
    }
    if (targetEl.closest('[data-action="toggle-lock"]')) {
      toggleLock(id);
      return;
    }

    selectLayerFromPanel(id, { shiftKey: Boolean(event.shiftKey) });
  }

  function isNodeCroppableImage(node) {
    if (!node || node.locked) return false;
    if (typeof isCroppableImageNode === 'function') {
      return Boolean(isCroppableImageNode(node));
    }
    return Boolean(
      Array.isArray(node.fills)
      && node.fills.some((f) => f && String(f.type || '').toUpperCase() === 'IMAGE' && f.visible !== false && f.assetId),
    );
  }

  function onDoubleClick(event) {
    if (state.isReadOnly || state.activeBottomMode === 'dev') return;
    const targetEl = event.target instanceof Element ? event.target : null;
    if (!targetEl) return;
    if (targetEl.closest('button')) return;

    const row = targetEl.closest('[data-layer-id]');
    if (!row) return;
    const layerId = row.dataset.layerId;
    const node = layerId ? state.engine.getNode(layerId) : null;

    if (node && isNodeCroppableImage(node)) {
      if (isEffectivelyLocked(state.engine, layerId)) {
        bus.emit('toast:show', { message: 'Layer is locked' });
        return;
      }
      event.preventDefault();
      state.selectionEngine?.select?.(layerId);
      bus.emit('image:crop-enter', { nodeId: layerId, source: 'layers-panel' });
      return;
    }

    const labelEl = targetEl.closest('.layer-label');
    if (!labelEl) return;

    event.preventDefault();
    startRename(layerId);
  }

  function onKeyDown(event) {
    if (renamingLayerId) return;
    const targetEl = event.target instanceof Element ? event.target : null;
    const row = targetEl?.closest?.('[data-layer-id]');
    if (!row) return;
    if (targetEl.tagName === 'INPUT' || targetEl.tagName === 'TEXTAREA') return;

    const id = row.dataset.layerId;
    const currentIndex = visibleIndexById.has(id) ? visibleIndexById.get(id) : -1;
    if (currentIndex === -1) return;

    const moveFocusByIndex = (nextIndex) => {
      if (nextIndex < 0 || nextIndex >= visibleEntries.length) return;
      const nextId = visibleEntries[nextIndex].node.id;
      focusedLayerId = nextId;
      ensureVisibleIndexInView(nextIndex);
      renderWindow();
      const nextRow = getRowById(nextId);
      nextRow?.focus?.();
    };

    if (event.key === 'ArrowDown') {
      event.preventDefault();
      moveFocusByIndex(Math.min(visibleEntries.length - 1, currentIndex + 1));
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      moveFocusByIndex(Math.max(0, currentIndex - 1));
    } else if (event.key === 'Home') {
      event.preventDefault();
      moveFocusByIndex(0);
    } else if (event.key === 'End') {
      event.preventDefault();
      moveFocusByIndex(visibleEntries.length - 1);
    } else if (event.key === 'ArrowRight') {
      const node = state.engine.getNode(id);
      if (node && node.childIds?.length > 0) {
        event.preventDefault();
        if (!state.expandedIds.has(id)) {
          toggleExpand(id, true);
        } else {
          moveFocusByIndex(currentIndex + 1);
        }
      }
    } else if (event.key === 'ArrowLeft') {
      const node = state.engine.getNode(id);
      if (node && node.childIds?.length > 0 && state.expandedIds.has(id)) {
        event.preventDefault();
        toggleExpand(id, false);
      } else if (node?.parentId && visibleIndexById.has(node.parentId)) {
        event.preventDefault();
        moveFocusByIndex(visibleIndexById.get(node.parentId));
      }
    } else if (event.key === 'Enter' || event.key === ' ') {
      if (targetEl.closest('button')) return;
      event.preventDefault();
      selectLayerFromPanel(id, { shiftKey: Boolean(event.shiftKey) });
    } else if (event.key === 'F2' && !state.isReadOnly && state.activeBottomMode !== 'dev') {
      event.preventDefault();
      event.stopPropagation();
      startRename(id);
    } else if ((event.key === 'Delete' || event.key === 'Backspace') && !state.isReadOnly && state.activeBottomMode !== 'dev') {
      if (targetEl.closest('button')) return;
      event.preventDefault();
      event.stopPropagation();
      const selected = state.selectionEngine?.getSelectedNodeIds?.() || [];
      deleteLayer(selected.includes(id) ? selected : [id]);
    }
  }

  function onDragStart(event) {
    if (state.isReadOnly || state.activeBottomMode === 'dev' || renamingLayerId) {
      event.preventDefault();
      return;
    }
    const targetEl = event.target instanceof Element ? event.target : null;
    const row = targetEl?.closest?.('[data-layer-id]');
    if (!row) return;
    if (targetEl.closest('button')) {
      event.preventDefault();
      return;
    }

    const id = row.dataset.layerId;
    if (!id || !state.engine.getNode(id)) {
      event.preventDefault();
      return;
    }

    dragState = {
      draggedId: id,
      targetId: null,
      zone: null,
      plan: null,
    };
    toggleClassIfChanged(row, 'is-dragging', true);
    if (event.dataTransfer) {
      event.dataTransfer.effectAllowed = 'move';
      event.dataTransfer.setData('text/plain', id);
    }
  }

  function onDragOver(event) {
    if (!dragState) return;
    const activePage = getActivePage(state);
    if (!activePage) return;

    // Edge auto-scroll so users can drop onto offscreen layers inside virtualized lists
    if (typeof layersScrollEl.getBoundingClientRect === 'function' && Number.isFinite(event.clientY)) {
      const containerRect = layersScrollEl.getBoundingClientRect();
      if (containerRect && containerRect.height > DRAG_AUTOSCROLL_EDGE_PX * 2) {
        const curScroll = getScrollTop();
        let nextScroll = curScroll;
        if (event.clientY < containerRect.top + DRAG_AUTOSCROLL_EDGE_PX) {
          nextScroll = curScroll - DRAG_AUTOSCROLL_STEP_PX;
        } else if (event.clientY > containerRect.bottom - DRAG_AUTOSCROLL_EDGE_PX) {
          nextScroll = curScroll + DRAG_AUTOSCROLL_STEP_PX;
        }
        if (nextScroll !== curScroll) {
          setScrollTop(nextScroll);
          renderWindow();
        }
      }
    }

    const targetEl = event.target instanceof Element ? event.target : null;
    const row = targetEl?.closest?.('[data-layer-id]');
    if (!row) return;

    const targetId = row.dataset.layerId;
    const zone = computeDropZoneFromPointer(row, event.clientY);
    const plan = computeLayerDropPlan(state.engine, activePage.id, dragState.draggedId, targetId, zone);

    clearDropIndicators();
    const draggedRow = getRowById(dragState.draggedId);
    if (draggedRow) toggleClassIfChanged(draggedRow, 'is-dragging', true);

    dragState.targetId = targetId;
    dragState.zone = zone;
    dragState.plan = plan;

    if (plan.valid) {
      event.preventDefault();
      if (event.dataTransfer) event.dataTransfer.dropEffect = 'move';
      if (zone === 'before') toggleClassIfChanged(row, 'is-drop-before', true);
      else if (zone === 'after') toggleClassIfChanged(row, 'is-drop-after', true);
      else if (zone === 'inside') toggleClassIfChanged(row, 'is-drop-inside', true);
    } else {
      if (event.dataTransfer) event.dataTransfer.dropEffect = 'none';
      toggleClassIfChanged(row, 'is-drop-invalid', true);
    }
  }

  function onDrop(event) {
    if (!dragState) return;
    event.preventDefault();

    const activePage = getActivePage(state);
    const { draggedId, targetId, zone } = dragState;
    dragState = null;
    clearDropIndicators();

    if (!activePage || !draggedId || !targetId || !zone) return;

    const beforeNode = state.engine.getNode(draggedId);
    const oldParentId = beforeNode?.parentId ?? null;
    const oldIndex = beforeNode && historyOps?.getNodeSiblingIndex
      ? historyOps.getNodeSiblingIndex(state.engine, beforeNode)
      : -1;
    const selectionBefore = state.selectionEngine?.getSelectedNodeIds?.() || [];

    const result = executeLayerDrop(state.engine, activePage.id, draggedId, targetId, zone);
    if (!result.applied) {
      if (result.plan?.mode === 'invalid' && result.plan.reason) {
        bus.emit('toast:show', { message: result.plan.reason });
      }
      renderWindow();
      return;
    }

    if (state.historyManager && historyOps?.recordHierarchyChange && oldIndex >= 0) {
      const afterNode = state.engine.getNode(draggedId);
      const newParentId = afterNode?.parentId ?? null;
      const newIndex = afterNode && historyOps?.getNodeSiblingIndex
        ? historyOps.getNodeSiblingIndex(state.engine, afterNode)
        : result.plan.targetIndex;
      historyOps.recordHierarchyChange({
        historyManager: state.historyManager,
        documentEngine: state.engine,
        nodeId: draggedId,
        oldParentId,
        oldIndex,
        newParentId,
        newIndex,
        description: result.plan.mode === 'reparent'
          ? `Reparent ${afterNode?.name || 'layer'}`
          : `Reorder ${afterNode?.name || 'layer'}`,
        selectionBefore,
        selectionAfter: selectionBefore,
      });
    }

    if (result.plan.mode === 'reparent' && result.plan.newParentId) {
      state.expandedIds.add(result.plan.newParentId);
    }

    state.selectionEngine?.sync();
    renderTree();
    bus.emit('layer:structure-changed', {
      action: result.plan.mode,
      id: draggedId,
      newParentId: result.plan.newParentId,
      targetIndex: result.plan.targetIndex,
    });
  }

  function onDragEnd() {
    dragState = null;
    clearDropIndicators();
    renderWindow();
  }

  const onCollapseAllClick = () => {
    collapseAllLayers();
  };

  collapseAllBtn?.addEventListener('click', onCollapseAllClick);
  layersScrollEl.addEventListener('scroll', onScroll, { passive: true });
  layersScrollEl.addEventListener('click', onClick);
  layersScrollEl.addEventListener('dblclick', onDoubleClick);
  layersScrollEl.addEventListener('keydown', onKeyDown);
  layersScrollEl.addEventListener('dragstart', onDragStart);
  layersScrollEl.addEventListener('dragover', onDragOver);
  layersScrollEl.addEventListener('drop', onDrop);
  layersScrollEl.addEventListener('dragend', onDragEnd);

  if (typeof ResizeObserver === 'function') {
    resizeObserver = new ResizeObserver(() => {
      if (!destroyed) renderWindow();
    });
    resizeObserver.observe(layersScrollEl);
  }

  const unsubscribers = [
    bus.on('selection:select', () => syncTree()),
    bus.on('selection:changed', (payload) => {
      const reason = payload?.reason;
      if (reason === 'move:update' || reason === 'resize:update' || reason === 'rotate:update') {
        return;
      }
      syncTree();
    }),
    bus.on('layer:toggle-visibility', ({ id }) => toggleVisibility(id)),
    bus.on('layer:toggle-lock', ({ id }) => toggleLock(id)),
    bus.on('layer:rename-request', ({ id }) => startRename(id || state.selectionEngine?.getPrimarySelectedNodeId?.())),
    bus.on('layer:duplicate', ({ id, ids } = {}) => duplicateLayers(ids ?? id)),
    bus.on('layer:delete', ({ id, ids } = {}) => deleteLayer(ids ?? id)),
    bus.on('node:text-changed', ({ id, node } = {}) => {
      if (!id) return;
      const liveNode = node || state.engine.getNode(id);
      const refs = mountedRowById.get(id);
      if (refs?.labelEl && liveNode && renamingLayerId !== id) {
        setTextIfChanged(refs.labelEl, liveNode.name);
        setAttrIfChanged(refs.labelEl, 'title', liveNode.name);
      }
    }),
    bus.on('layer:structure-changed', (payload) => {
      if (
        payload?.action === 'create'
        || payload?.action === 'delete'
        || payload?.action === 'paste'
        || payload?.action === 'undo'
        || payload?.action === 'redo'
      ) {
        renderTree();
        const focusTarget = payload.id || payload.ids?.[0];
        if (focusTarget) {
          focusedLayerId = focusTarget;
          syncFocusTabindex();
        }
      }
    }),
    bus.on('layer:updated', () => {
      syncTree();
    }),
    bus.on('history:sync-ui', () => {
      syncTree();
    }),
    bus.on('dev:mode-changed', () => {
      if (activeRenameCleanup) {
        activeRenameCleanup(false);
      }
      syncTree();
    }),
  ];

  // Adopt pre-rendered SSR rows into cache when not truncated so initial hydration avoids rebuild churn.
  const isTruncated = layersScrollEl.dataset?.layersTruncated === 'true'
    || layersScrollEl.getAttribute?.('data-layers-truncated') === 'true';
  if (isTruncated) {
    renderTree();
  } else {
    for (const row of getRows()) {
      const id = row.dataset?.layerId;
      if (id) {
        mountedRowById.set(id, cacheRowRefs(row));
      }
    }
    if (typeof document?.createElement === 'function') {
      syncTree();
    }
  }

  function getVirtualStats() {
    return {
      totalVisibleRows: visibleEntries.length,
      mountedRows: mountedRowById.size,
      startIndex: windowStartIndex,
      endIndex: windowEndIndex,
      scrollTop: getScrollTop(),
      viewportHeight: getViewportHeight(),
      totalHeight: totalVirtualHeight,
      rowStride: LAYER_ROW_STRIDE,
      overscanRows: LAYER_OVERSCAN_ROWS,
    };
  }

  function destroy() {
    destroyed = true;
    if (scrollRafId !== null && typeof window !== 'undefined' && typeof window.cancelAnimationFrame === 'function') {
      window.cancelAnimationFrame(scrollRafId);
      scrollRafId = null;
    }
    if (resizeObserver) {
      resizeObserver.disconnect();
      resizeObserver = null;
    }
    if (activeRenameCleanup) {
      activeRenameCleanup(false);
    }
    collapseAllBtn?.removeEventListener('click', onCollapseAllClick);
    layersScrollEl.removeEventListener('scroll', onScroll);
    layersScrollEl.removeEventListener('click', onClick);
    layersScrollEl.removeEventListener('dblclick', onDoubleClick);
    layersScrollEl.removeEventListener('keydown', onKeyDown);
    layersScrollEl.removeEventListener('dragstart', onDragStart);
    layersScrollEl.removeEventListener('dragover', onDragOver);
    layersScrollEl.removeEventListener('drop', onDrop);
    layersScrollEl.removeEventListener('dragend', onDragEnd);
    for (const unsub of unsubscribers) {
      if (typeof unsub === 'function') unsub();
    }
    mountedRowById.clear();
  }

  return {
    renderTree,
    syncTree,
    revealLayer,
    toggleExpand,
    collapseAllLayers,
    toggleVisibility,
    toggleLock,
    startRename,
    duplicateLayer,
    duplicateLayers,
    deleteLayer,
    getVirtualStats,
    destroy,
  };
}
