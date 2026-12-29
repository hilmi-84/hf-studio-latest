export const WORKSPACE_PANEL_STORAGE_KEY = 'hf-fig.workspace.panels';

export const PANEL_LIMITS = {
  left: { defaultWidth: 240, min: 180, max: 420 },
  right: { defaultWidth: 244, min: 200, max: 420 },
  minCanvasWidth: 320,
  desktopRailWidth: 56,
  compactRailWidth: 44,
  smallViewportBreakpoint: 740,
};

export function clampPanelWidth(value, min, max, fallback) {
  if (value === null || value === undefined || typeof value === 'boolean') return fallback;
  if (typeof value === 'string' && value.trim() === '') return fallback;
  const num = Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.round(Math.max(min, Math.min(max, num)));
}

export function loadWorkspacePanelWidths(storage) {
  const defaults = {
    leftWidth: PANEL_LIMITS.left.defaultWidth,
    rightWidth: PANEL_LIMITS.right.defaultWidth,
  };
  if (!storage || typeof storage.getItem !== 'function') {
    return defaults;
  }

  try {
    const raw = storage.getItem(WORKSPACE_PANEL_STORAGE_KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return defaults;

    return {
      leftWidth: clampPanelWidth(
        parsed.leftWidth,
        PANEL_LIMITS.left.min,
        PANEL_LIMITS.left.max,
        defaults.leftWidth,
      ),
      rightWidth: clampPanelWidth(
        parsed.rightWidth,
        PANEL_LIMITS.right.min,
        PANEL_LIMITS.right.max,
        defaults.rightWidth,
      ),
    };
  } catch {
    return defaults;
  }
}

export function saveWorkspacePanelWidths(storage, { leftWidth, rightWidth }) {
  if (!storage || typeof storage.setItem !== 'function') return false;
  try {
    const safeLeft = clampPanelWidth(
      leftWidth,
      PANEL_LIMITS.left.min,
      PANEL_LIMITS.left.max,
      PANEL_LIMITS.left.defaultWidth,
    );
    const safeRight = clampPanelWidth(
      rightWidth,
      PANEL_LIMITS.right.min,
      PANEL_LIMITS.right.max,
      PANEL_LIMITS.right.defaultWidth,
    );
    storage.setItem(
      WORKSPACE_PANEL_STORAGE_KEY,
      JSON.stringify({ leftWidth: safeLeft, rightWidth: safeRight }),
    );
    return true;
  } catch {
    return false;
  }
}

/**
 * Computes rendered left/right panel widths clamped to the available viewport
 * so the canvas always retains a usable minimum width without mutating saved preferences.
 */
export function computeEffectivePanelWidths({
  leftWidth = PANEL_LIMITS.left.defaultWidth,
  rightWidth = PANEL_LIMITS.right.defaultWidth,
  viewportWidth = 1280,
  railWidth = PANEL_LIMITS.desktopRailWidth,
  collapsed = false,
} = {}) {
  const safeLeft = clampPanelWidth(
    leftWidth,
    PANEL_LIMITS.left.min,
    PANEL_LIMITS.left.max,
    PANEL_LIMITS.left.defaultWidth,
  );
  const safeRight = clampPanelWidth(
    rightWidth,
    PANEL_LIMITS.right.min,
    PANEL_LIMITS.right.max,
    PANEL_LIMITS.right.defaultWidth,
  );

  if (collapsed) {
    return {
      leftWidth: 0,
      rightWidth: 0,
      maxLeft: PANEL_LIMITS.left.max,
      maxRight: PANEL_LIMITS.right.max,
      minLeft: PANEL_LIMITS.left.min,
      minRight: PANEL_LIMITS.right.min,
      hideRightOnNarrow: false,
    };
  }

  const safeViewport = Number.isFinite(viewportWidth) && viewportWidth > 0 ? viewportWidth : 1280;
  const safeRail = Number.isFinite(railWidth) && railWidth >= 0 ? railWidth : PANEL_LIMITS.desktopRailWidth;
  const hideRightOnNarrow = safeViewport <= PANEL_LIMITS.smallViewportBreakpoint;

  if (hideRightOnNarrow) {
    const maxLeftNarrow = Math.max(
      140,
      Math.min(PANEL_LIMITS.left.max, safeViewport - safeRail - 220),
    );
    const minLeftNarrow = Math.min(PANEL_LIMITS.left.min, maxLeftNarrow);
    return {
      leftWidth: Math.round(Math.max(minLeftNarrow, Math.min(maxLeftNarrow, safeLeft))),
      rightWidth: 0,
      maxLeft: Math.round(maxLeftNarrow),
      maxRight: PANEL_LIMITS.right.max,
      minLeft: Math.round(minLeftNarrow),
      minRight: PANEL_LIMITS.right.min,
      hideRightOnNarrow: true,
    };
  }

  const availableForPanels = Math.max(
    PANEL_LIMITS.left.min + PANEL_LIMITS.right.min,
    safeViewport - safeRail - PANEL_LIMITS.minCanvasWidth,
  );

  let effectiveLeft = safeLeft;
  let effectiveRight = safeRight;

  if (effectiveLeft + effectiveRight > availableForPanels) {
    const overflow = effectiveLeft + effectiveRight - availableForPanels;
    const total = effectiveLeft + effectiveRight || 1;
    const leftReduction = Math.round(overflow * (effectiveLeft / total));
    const rightReduction = overflow - leftReduction;

    effectiveLeft = Math.max(PANEL_LIMITS.left.min, effectiveLeft - leftReduction);
    effectiveRight = Math.max(PANEL_LIMITS.right.min, effectiveRight - rightReduction);

    if (effectiveLeft + effectiveRight > availableForPanels) {
      const rem = effectiveLeft + effectiveRight - availableForPanels;
      if (effectiveLeft - PANEL_LIMITS.left.min >= rem) {
        effectiveLeft -= rem;
      } else {
        effectiveRight = Math.max(160, effectiveRight - rem);
      }
    }
  }

  const maxLeft = Math.max(
    PANEL_LIMITS.left.min,
    Math.min(PANEL_LIMITS.left.max, safeViewport - safeRail - effectiveRight - PANEL_LIMITS.minCanvasWidth),
  );
  const maxRight = Math.max(
    PANEL_LIMITS.right.min,
    Math.min(PANEL_LIMITS.right.max, safeViewport - safeRail - effectiveLeft - PANEL_LIMITS.minCanvasWidth),
  );

  return {
    leftWidth: Math.round(effectiveLeft),
    rightWidth: Math.round(effectiveRight),
    maxLeft: Math.round(maxLeft),
    maxRight: Math.round(maxRight),
    minLeft: PANEL_LIMITS.left.min,
    minRight: PANEL_LIMITS.right.min,
    hideRightOnNarrow: false,
  };
}

function getSafeStorage(explicitStorage) {
  if (explicitStorage !== undefined) return explicitStorage;
  try {
    return typeof window !== 'undefined' ? window.localStorage : null;
  } catch {
    return null;
  }
}

export function initWorkspacePanels({
  state,
  bus,
  storage,
  onLayoutChange,
} = {}) {
  const workspaceEl = document.querySelector('[data-component="workspace"]');
  const railEl = document.querySelector('[data-component="left-nav"]');
  const sidebarEl = document.querySelector('[data-component="left-sidebar"]');
  const inspectorEl = document.querySelector('[data-component="right-inspector"]');
  const leftResizer = document.querySelector('[data-panel-resizer="left"]');
  const rightResizer = document.querySelector('[data-panel-resizer="right"]');
  const toggleButton = document.querySelector('[data-action="toggle-workspace"]');

  const safeStorage = getSafeStorage(storage);
  const saved = loadWorkspacePanelWidths(safeStorage);
  state.leftPanelWidth = saved.leftWidth;
  state.rightPanelWidth = saved.rightWidth;
  if (typeof state.workspaceCollapsed !== 'boolean') {
    state.workspaceCollapsed = false;
  }

  let activeDrag = null;
  let lastViewportWidth = typeof window !== 'undefined' ? window.innerWidth : 1280;

  function getRailWidth() {
    if (railEl && typeof railEl.getBoundingClientRect === 'function') {
      const w = railEl.getBoundingClientRect().width;
      if (Number.isFinite(w) && w > 0) return w;
    }
    return lastViewportWidth <= 640 ? PANEL_LIMITS.compactRailWidth : PANEL_LIMITS.desktopRailWidth;
  }

  function notifyLayoutChange() {
    if (typeof onLayoutChange === 'function') {
      onLayoutChange();
    }
    bus?.emit('workspace:layout-changed', {
      collapsed: state.workspaceCollapsed,
      leftWidth: state.leftPanelWidth,
      rightWidth: state.rightPanelWidth,
    });
  }

  function applyWidths() {
    lastViewportWidth = typeof window !== 'undefined' ? window.innerWidth : lastViewportWidth;
    const effective = computeEffectivePanelWidths({
      leftWidth: state.leftPanelWidth,
      rightWidth: state.rightPanelWidth,
      viewportWidth: lastViewportWidth,
      railWidth: getRailWidth(),
      collapsed: state.workspaceCollapsed,
    });

    if (workspaceEl && workspaceEl.style && typeof workspaceEl.style.setProperty === 'function') {
      if (!state.workspaceCollapsed) {
        workspaceEl.style.setProperty('--hf-fig-sidebar-width', `${effective.leftWidth}px`);
        if (!effective.hideRightOnNarrow) {
          workspaceEl.style.setProperty('--hf-fig-inspector-width', `${effective.rightWidth}px`);
        }
      }
      workspaceEl.classList.toggle('is-right-narrow-hidden', !state.workspaceCollapsed && effective.hideRightOnNarrow);
    }

    if (leftResizer) {
      leftResizer.setAttribute('aria-valuemin', String(effective.minLeft));
      leftResizer.setAttribute('aria-valuemax', String(effective.maxLeft));
      leftResizer.setAttribute('aria-valuenow', String(state.workspaceCollapsed ? state.leftPanelWidth : effective.leftWidth));
    }

    if (rightResizer) {
      rightResizer.setAttribute('aria-valuemin', String(effective.minRight));
      rightResizer.setAttribute('aria-valuemax', String(effective.maxRight));
      rightResizer.setAttribute('aria-valuenow', String(state.workspaceCollapsed ? state.rightPanelWidth : effective.rightWidth));
    }

    return effective;
  }

  function syncCollapseState({ notify = true } = {}) {
    const collapsed = Boolean(state.workspaceCollapsed);

    workspaceEl?.classList.toggle('is-workspace-collapsed', collapsed);
    railEl?.classList.toggle('is-collapsed', collapsed);
    sidebarEl?.classList.toggle('is-collapsed', collapsed);
    inspectorEl?.classList.toggle('is-collapsed', collapsed);

    if (leftResizer) leftResizer.hidden = collapsed;
    if (rightResizer) rightResizer.hidden = collapsed;

    const label = collapsed ? 'Expand workspace' : 'Collapse workspace';
    const iconHref = collapsed ? '#ico-sidebar-expand' : '#ico-sidebar';
    if (toggleButton) {
      toggleButton.setAttribute('aria-expanded', String(!collapsed));
      toggleButton.setAttribute('aria-label', label);
      toggleButton.dataset.tooltip = label;
      toggleButton.dataset.tooltipPlacement = collapsed ? 'right' : 'bottom';
      const useEl = toggleButton.querySelector?.('use');
      if (useEl && typeof useEl.setAttribute === 'function') {
        useEl.setAttribute('href', iconHref);
      }
      bus?.emit('tooltip:refresh', { target: toggleButton });
    }

    applyWidths();
    if (notify) {
      notifyLayoutChange();
    }
  }

  function setCollapsed(nextCollapsed) {
    const target = Boolean(nextCollapsed);
    if (state.workspaceCollapsed === target) return;
    if (activeDrag) finishDrag(null, true);
    state.workspaceCollapsed = target;
    syncCollapseState({ notify: true });
  }

  function toggleCollapsed() {
    setCollapsed(!state.workspaceCollapsed);
  }

  function setPanelWidth(side, nextWidth, { persist = true } = {}) {
    const effective = computeEffectivePanelWidths({
      leftWidth: state.leftPanelWidth,
      rightWidth: state.rightPanelWidth,
      viewportWidth: typeof window !== 'undefined' ? window.innerWidth : lastViewportWidth,
      railWidth: getRailWidth(),
      collapsed: false,
    });

    if (side === 'left') {
      state.leftPanelWidth = clampPanelWidth(
        nextWidth,
        effective.minLeft,
        effective.maxLeft,
        PANEL_LIMITS.left.defaultWidth,
      );
    } else if (side === 'right') {
      state.rightPanelWidth = clampPanelWidth(
        nextWidth,
        effective.minRight,
        effective.maxRight,
        PANEL_LIMITS.right.defaultWidth,
      );
    }

    applyWidths();
    if (persist) {
      saveWorkspacePanelWidths(safeStorage, {
        leftWidth: state.leftPanelWidth,
        rightWidth: state.rightPanelWidth,
      });
    }
    notifyLayoutChange();
  }

  function acquireCapture(target, pointerId) {
    if (target && typeof target.setPointerCapture === 'function') {
      try {
        target.setPointerCapture(pointerId);
      } catch {
        // Fallback smoothly when capture is unavailable
      }
    }
  }

  function releaseCapture(target, pointerId) {
    if (target && typeof target.releasePointerCapture === 'function') {
      try {
        if (target.hasPointerCapture?.(pointerId)) {
          target.releasePointerCapture(pointerId);
        }
      } catch {
        // Already released
      }
    }
  }

  function finishDrag(event, cancelled = false) {
    if (!activeDrag) return;
    if (event && event.pointerId !== activeDrag.pointerId) return;

    const drag = activeDrag;
    activeDrag = null;
    releaseCapture(drag.handle, drag.pointerId);
    drag.handle.classList.remove('is-active');
    workspaceEl?.classList.remove('is-resizing');

    if (cancelled) {
      if (drag.side === 'left') {
        state.leftPanelWidth = drag.startWidth;
      } else {
        state.rightPanelWidth = drag.startWidth;
      }
      applyWidths();
      notifyLayoutChange();
      return;
    }

    saveWorkspacePanelWidths(safeStorage, {
      leftWidth: state.leftPanelWidth,
      rightWidth: state.rightPanelWidth,
    });
    notifyLayoutChange();
  }

  function startDrag(side, handle, event) {
    if (event.button !== 0 || state.workspaceCollapsed) return;
    event.preventDefault();
    event.stopPropagation();

    if (activeDrag) finishDrag(null, true);

    const startWidth = side === 'left' ? state.leftPanelWidth : state.rightPanelWidth;
    activeDrag = {
      side,
      handle,
      pointerId: event.pointerId,
      startX: event.clientX,
      startWidth,
    };

    handle.classList.add('is-active');
    workspaceEl?.classList.add('is-resizing');
    acquireCapture(handle, event.pointerId);
  }

  const onPointerMove = (event) => {
    if (!activeDrag || event.pointerId !== activeDrag.pointerId) return;
    event.preventDefault();
    const deltaX = event.clientX - activeDrag.startX;
    const rawNext = activeDrag.side === 'left'
      ? activeDrag.startWidth + deltaX
      : activeDrag.startWidth - deltaX;
    setPanelWidth(activeDrag.side, rawNext, { persist: false });
  };

  const onPointerUp = (event) => finishDrag(event, false);
  const onPointerCancel = (event) => finishDrag(event, true);
  const onLostPointerCapture = (event) => {
    if (activeDrag && event.pointerId === activeDrag.pointerId) {
      finishDrag(event, true);
    }
  };
  const onWindowBlur = () => {
    if (activeDrag) finishDrag(null, true);
  };
  const onWindowResize = () => {
    applyWidths();
    notifyLayoutChange();
  };

  const onResizerKeyDown = (side) => (event) => {
    if (state.workspaceCollapsed) return;
    const step = event.shiftKey ? 48 : 16;
    const current = side === 'left' ? state.leftPanelWidth : state.rightPanelWidth;
    const limits = PANEL_LIMITS[side];
    if (event.key === 'ArrowLeft') {
      event.preventDefault();
      setPanelWidth(side, side === 'left' ? current - step : current + step);
    } else if (event.key === 'ArrowRight') {
      event.preventDefault();
      setPanelWidth(side, side === 'left' ? current + step : current - step);
    } else if (event.key === 'Home') {
      event.preventDefault();
      setPanelWidth(side, limits.min);
    } else if (event.key === 'End') {
      event.preventDefault();
      setPanelWidth(side, limits.max);
    }
  };

  const onLeftDown = (e) => startDrag('left', leftResizer, e);
  const onRightDown = (e) => startDrag('right', rightResizer, e);
  const onLeftDblClick = () => setPanelWidth('left', PANEL_LIMITS.left.defaultWidth);
  const onRightDblClick = () => setPanelWidth('right', PANEL_LIMITS.right.defaultWidth);
  const onLeftKey = onResizerKeyDown('left');
  const onRightKey = onResizerKeyDown('right');
  const onToggleClick = () => bus?.emit('workspace:toggle-collapse');

  leftResizer?.addEventListener('pointerdown', onLeftDown);
  leftResizer?.addEventListener('dblclick', onLeftDblClick);
  leftResizer?.addEventListener('keydown', onLeftKey);
  rightResizer?.addEventListener('pointerdown', onRightDown);
  rightResizer?.addEventListener('dblclick', onRightDblClick);
  rightResizer?.addEventListener('keydown', onRightKey);

  toggleButton?.addEventListener('click', onToggleClick);

  window.addEventListener('pointermove', onPointerMove);
  window.addEventListener('pointerup', onPointerUp);
  window.addEventListener('pointercancel', onPointerCancel);
  window.addEventListener('lostpointercapture', onLostPointerCapture, { capture: true });
  window.addEventListener('blur', onWindowBlur);
  window.addEventListener('resize', onWindowResize);

  const onTransitionEnd = (event) => {
    if (event.propertyName === 'width' || event.propertyName === 'opacity') {
      notifyLayoutChange();
    }
  };
  workspaceEl?.addEventListener('transitionend', onTransitionEnd);

  const unsubs = [
    bus?.on('workspace:toggle-collapse', toggleCollapsed),
    bus?.on('workspace:set-collapsed', ({ collapsed } = {}) => setCollapsed(collapsed)),
    bus?.on('tabs:changed', ({ group } = {}) => {
      if (group === 'leftnav' && state.workspaceCollapsed) {
        setCollapsed(false);
      }
    }),
  ].filter(Boolean);

  syncCollapseState({ notify: false });

  function destroy() {
    leftResizer?.removeEventListener('pointerdown', onLeftDown);
    leftResizer?.removeEventListener('dblclick', onLeftDblClick);
    leftResizer?.removeEventListener('keydown', onLeftKey);
    rightResizer?.removeEventListener('pointerdown', onRightDown);
    rightResizer?.removeEventListener('dblclick', onRightDblClick);
    rightResizer?.removeEventListener('keydown', onRightKey);
    toggleButton?.removeEventListener('click', onToggleClick);
    window.removeEventListener('pointermove', onPointerMove);
    window.removeEventListener('pointerup', onPointerUp);
    window.removeEventListener('pointercancel', onPointerCancel);
    window.removeEventListener('lostpointercapture', onLostPointerCapture, { capture: true });
    window.removeEventListener('blur', onWindowBlur);
    window.removeEventListener('resize', onWindowResize);
    workspaceEl?.removeEventListener('transitionend', onTransitionEnd);
    for (const unsub of unsubs) {
      if (typeof unsub === 'function') unsub();
    }
  }

  return {
    toggleCollapsed,
    setCollapsed,
    setPanelWidth,
    applyWidths,
    destroy,
  };
}
