export function initContextMenu({ state, bus }) {
  const menuEl = document.querySelector('[data-component="context-menu"]');
  if (!menuEl || menuEl.dataset.initialized === 'true') return;
  menuEl.dataset.initialized = 'true';

  const getItems = () => Array.from(menuEl.querySelectorAll('[role="menuitem"]:not(:disabled)'))
    .filter((item) => !item.hidden);

  let capturedPasteTargetDoc = null;

  function closeMenu() {
    if (menuEl.hidden && !menuEl.dataset.targetId && !menuEl.dataset.targetPageId) return;
    menuEl.hidden = true;
    menuEl.dataset.targetId = '';
    menuEl.dataset.targetPageId = '';
    menuEl.dataset.contextMode = '';
    capturedPasteTargetDoc = null;
    if (state.openMenu === 'context-menu') {
      state.openMenu = null;
    }
  }

  function showMenuAt(x, y) {
    menuEl.hidden = false;
    state.openMenu = 'context-menu';
    const rect = menuEl.getBoundingClientRect();
    const clampedX = Math.max(8, Math.min(window.innerWidth - rect.width - 8, x));
    const clampedY = Math.max(8, Math.min(window.innerHeight - rect.height - 8, y));
    menuEl.style.left = `${clampedX}px`;
    menuEl.style.top = `${clampedY}px`;

    const items = getItems();
    if (items.length > 0) items[0].focus();
  }

  function openPageMenu(x, y, pageId) {
    menuEl.dataset.contextMode = 'page';
    menuEl.dataset.targetPageId = pageId || '';
    menuEl.dataset.targetId = '';

    for (const el of menuEl.querySelectorAll('[data-context-group="editor"]')) {
      el.hidden = true;
    }
    const doc = state.engine.getDocument(state.documentId);
    const totalPages = doc?.pageIds?.length || 0;
    for (const el of menuEl.querySelectorAll('[data-context-group="page"]')) {
      el.hidden = false;
      const isDelete = el.dataset.contextAction === 'page-delete';
      const isDisabled = Boolean(state.isReadOnly || state.activeBottomMode === 'dev') || (isDelete && totalPages <= 1);
      el.disabled = isDisabled;
      el.setAttribute('aria-disabled', String(isDisabled));
    }

    showMenuAt(x, y);
  }

  function openMenu(x, y, targetId) {
    menuEl.dataset.contextMode = 'editor';
    menuEl.dataset.targetPageId = '';
    menuEl.dataset.targetId = targetId || '';

    for (const el of menuEl.querySelectorAll('[data-context-group="page"]')) {
      el.hidden = true;
    }
    for (const el of menuEl.querySelectorAll('[data-context-group="editor"]')) {
      el.hidden = false;
    }

    const node = targetId ? state.engine.getNode(targetId) : null;
    const hasNode = Boolean(node);

    for (const item of menuEl.querySelectorAll('[data-requires-node="true"]')) {
      item.disabled = !hasNode;
      item.setAttribute('aria-disabled', String(!hasNode));
    }

    const visLabel = menuEl.querySelector('[data-context-label="visibility"]');
    if (visLabel && node) {
      visLabel.textContent = !node.visible ? 'Show layer' : 'Hide layer';
    }

    const selectedNodes = state.selectionEngine?.getSelectedNodes?.() || (node ? [node] : []);
    const canBool = selectedNodes.length >= 2
      && selectedNodes.every((n) => n && !n.locked && (n.type === 'RECTANGLE' || n.type === 'ELLIPSE' || n.type === 'VECTOR'));
    for (const item of menuEl.querySelectorAll('[data-requires-boolean="true"]')) {
      item.disabled = !canBool;
      item.setAttribute('aria-disabled', String(!canBool));
    }

    const maskLabel = menuEl.querySelector('[data-context-label="mask"]');
    if (maskLabel && node) {
      maskLabel.textContent = node.metadata?.isMask ? 'Remove mask' : 'Use as mask';
    }

    const editVecItem = menuEl.querySelector('[data-context-action="edit-vector"]');
    if (editVecItem) {
      const canEditVec = Boolean(node && node.type === 'VECTOR' && !node.locked);
      editVecItem.disabled = !canEditVec;
      editVecItem.setAttribute('aria-disabled', String(!canEditVec));
    }
    const convertVecItem = menuEl.querySelector('[data-context-action="convert-to-vector"]');
    if (convertVecItem) {
      const canConvert = Boolean(node && (node.type === 'RECTANGLE' || node.type === 'ELLIPSE') && !node.locked);
      convertVecItem.disabled = !canConvert;
      convertVecItem.setAttribute('aria-disabled', String(!canConvert));
    }
    const toggleMaskItem = menuEl.querySelector('[data-context-action="toggle-mask"]');
    if (toggleMaskItem) {
      const canMask = Boolean(node && (node.type === 'RECTANGLE' || node.type === 'ELLIPSE' || node.type === 'VECTOR') && !node.locked);
      toggleMaskItem.disabled = !canMask;
      toggleMaskItem.setAttribute('aria-disabled', String(!canMask));
    }

    const isComp = Boolean(node && node.type === 'COMPONENT');
    const isInst = Boolean(node && node.type === 'INSTANCE');
    for (const item of menuEl.querySelectorAll('[data-requires-component="true"]')) {
      item.hidden = !isComp;
      item.disabled = !isComp;
      item.setAttribute('aria-disabled', String(!isComp));
    }
    for (const item of menuEl.querySelectorAll('[data-requires-instance="true"]')) {
      item.hidden = !isInst;
      item.disabled = !isInst;
      item.setAttribute('aria-disabled', String(!isInst));
    }
    if (isInst) {
      const resetOvrItem = menuEl.querySelector('[data-context-action="reset-overrides"]');
      if (resetOvrItem) {
        let ovrCount = Object.keys(node.overrides?.root || {}).length;
        for (const p of Object.values(node.overrides?.nodes || {})) {
          ovrCount += Object.keys(p || {}).length;
        }
        resetOvrItem.disabled = ovrCount === 0;
        resetOvrItem.setAttribute('aria-disabled', String(ovrCount === 0));
      }
    }
    const createCompItem = menuEl.querySelector('[data-context-action="create-component"]');
    const canCreateComp = Boolean(hasNode && !(selectedNodes.length === 1 && isComp));
    if (createCompItem) {
      createCompItem.hidden = !canCreateComp;
      createCompItem.disabled = !canCreateComp;
      createCompItem.setAttribute('aria-disabled', String(!canCreateComp));
    }
    const compSeparator = menuEl.querySelector('[data-context-separator="component"]');
    if (compSeparator) {
      compSeparator.hidden = !hasNode;
    }

    const lockLabel = menuEl.querySelector('[data-context-label="lock"]');
    if (lockLabel && node) {
      lockLabel.textContent = node.locked ? 'Unlock layer' : 'Lock layer';
    }

    const pasteItem = menuEl.querySelector('[data-context-action="paste"]');
    const isEffectivelyReadOnly = Boolean(state.isReadOnly || state.activeBottomMode === 'dev');
    if (pasteItem) {
      const canPaste = Boolean(!isEffectivelyReadOnly && state.clipboard?.items?.length > 0);
      pasteItem.disabled = !canPaste;
      pasteItem.setAttribute('aria-disabled', String(!canPaste));
    }

    if (isEffectivelyReadOnly) {
      const readOnlyAllowed = new Set(['zoom-fit', 'zoom-100', 'toggle-grid', 'go-to-main', 'copy']);
      for (const item of menuEl.querySelectorAll('[data-context-group="editor"][role="menuitem"]')) {
        const act = item.dataset.contextAction || '';
        const keep = readOnlyAllowed.has(act) && (act !== 'go-to-main' || isInst) && (act !== 'copy' || hasNode);
        item.disabled = !keep;
        item.setAttribute('aria-disabled', String(!keep));
      }
    }

    showMenuAt(x, y);
  }

  document.addEventListener('contextmenu', (event) => {
    const targetEl = event.target instanceof Element ? event.target : null;
    const pageRow = targetEl?.closest('[data-page-id]') || null;
    if (pageRow) {
      event.preventDefault();
      bus.emit('overlay:close-all');
      openPageMenu(event.clientX, event.clientY, pageRow.dataset.pageId);
      return;
    }

    const canvasArea = targetEl?.closest('[data-component="canvas-viewport"]') || null;
    const layerRow = targetEl?.closest('[data-layer-id]') || null;
    if (!canvasArea && !layerRow) {
      // Right-clicking outside canvas/layers/pages closes any open HF Fig context menu.
      closeMenu();
      return;
    }

    event.preventDefault();
    bus.emit('overlay:close-all');

    let targetId = layerRow?.dataset.layerId || null;
    let frozenDocPoint = null;
    if (canvasArea) {
      const canvasSurface = canvasArea.querySelector('[data-canvas-surface]');
      if (canvasSurface && state.canvasEngine) {
        const rect = canvasSurface.getBoundingClientRect();
        const vpPoint = {
          x: event.clientX - rect.left,
          y: event.clientY - rect.top,
        };
        if (typeof state.canvasEngine.viewportToDocument === 'function') {
          frozenDocPoint = state.canvasEngine.viewportToDocument(vpPoint);
          if (frozenDocPoint && Number.isFinite(frozenDocPoint.x) && Number.isFinite(frozenDocPoint.y)) {
            state.lastCanvasCursorDocPoint = { x: frozenDocPoint.x, y: frozenDocPoint.y };
          }
        }
        if (!targetId && typeof state.canvasEngine.hitTest === 'function') {
          const hitNode = state.canvasEngine.hitTest(vpPoint);
          targetId = hitNode?.id || null;
        }
      }
    }
    if (!frozenDocPoint) {
      if (state.lastCanvasCursorDocPoint) {
        frozenDocPoint = { ...state.lastCanvasCursorDocPoint };
      } else if (typeof state.getViewportCenterDocPoint === 'function') {
        frozenDocPoint = state.getViewportCenterDocPoint();
      }
    }

    if (targetId && state.engine.getNode(targetId)) {
      // Only update selection when right-clicking an unselected layer; preserves multi-selection on right-click.
      const alreadySelected = state.selectionEngine?.isSelected?.(targetId);
      if (!alreadySelected) {
        bus.emit('selection:select', { id: targetId });
      }
    } else if (!layerRow) {
      bus.emit('selection:select', { id: null });
    }
    capturedPasteTargetDoc = frozenDocPoint;
    openMenu(event.clientX, event.clientY, targetId);
  });

  menuEl.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      closeMenu();
      return;
    }
    if (event.key === 'Tab') {
      closeMenu();
      return;
    }

    const items = getItems();
    if (items.length === 0) return;
    const idx = items.indexOf(document.activeElement);

    if (event.key === 'ArrowDown') {
      event.preventDefault();
      items[(idx + 1) % items.length].focus();
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      items[(idx - 1 + items.length) % items.length].focus();
    } else if (event.key === 'Home') {
      event.preventDefault();
      items[0].focus();
    } else if (event.key === 'End') {
      event.preventDefault();
      items[items.length - 1].focus();
    }
  });

  menuEl.addEventListener('click', (event) => {
    const targetEl = event.target instanceof Element ? event.target : null;
    const btn = targetEl?.closest('[data-context-action]');
    if (!btn || btn.disabled) return;

    const action = btn.dataset.contextAction;
    const targetId = menuEl.dataset.targetId;
    const targetPageId = menuEl.dataset.targetPageId;
    const targetPosition = capturedPasteTargetDoc ? { ...capturedPasteTargetDoc } : null;
    closeMenu();

    if (action === 'page-rename' && targetPageId) {
      bus.emit('page:rename-request', { pageId: targetPageId });
    } else if (action === 'page-duplicate' && targetPageId) {
      bus.emit('page:duplicate-request', { pageId: targetPageId });
    } else if (action === 'page-delete' && targetPageId) {
      bus.emit('page:delete-request', { pageId: targetPageId });
    } else if (action === 'rename' && targetId) {
      bus.emit('layer:rename-request', { id: targetId });
    } else if (action === 'duplicate' && targetId) {
      const selected = state.selectionEngine?.getSelectedNodeIds?.() || [];
      const ids = selected.includes(targetId) && selected.length > 1 ? selected : [targetId];
      bus.emit('layer:duplicate', { ids });
    } else if (action === 'copy' && targetId) {
      const selected = state.selectionEngine?.getSelectedNodeIds?.() || [];
      const ids = selected.includes(targetId) && selected.length > 1 ? selected : [targetId];
      bus.emit('clipboard:copy', { ids });
    } else if (action === 'paste') {
      bus.emit('clipboard:paste', { targetPosition, source: 'context-menu' });
    } else if (action === 'delete' && targetId) {
      const selected = state.selectionEngine?.getSelectedNodeIds?.() || [];
      const ids = selected.includes(targetId) && selected.length > 1 ? selected : [targetId];
      bus.emit('layer:delete', { ids });
    } else if (action === 'toggle-visibility' && targetId) {
      bus.emit('layer:toggle-visibility', { id: targetId });
    } else if (action === 'toggle-lock' && targetId) {
      bus.emit('layer:toggle-lock', { id: targetId });
    } else if (action === 'create-component' && targetId) {
      const selected = state.selectionEngine?.getSelectedNodeIds?.() || [];
      const ids = selected.includes(targetId) && selected.length > 0 ? selected : [targetId];
      bus.emit('component:create', { nodeIds: ids });
    } else if (action === 'create-instance' && targetId) {
      const compNode = state.engine.getNode(targetId);
      if (compNode?.componentId) {
        bus.emit('component:create-instance', { componentId: compNode.componentId });
      }
    } else if (action === 'go-to-main' && targetId) {
      bus.emit('component:go-main', { id: targetId });
    } else if (action === 'reset-overrides' && targetId) {
      bus.emit('component:reset-overrides', { id: targetId });
    } else if (action === 'detach-instance' && targetId) {
      bus.emit('component:detach', { id: targetId });
    } else if (action === 'edit-vector' && targetId) {
      state.vectorEditApi?.enter?.(targetId);
    } else if (action === 'convert-to-vector' && targetId) {
      bus.emit('graphics:convert-to-vector', { id: targetId });
    } else if (action === 'toggle-mask' && targetId) {
      bus.emit('graphics:toggle-mask', { id: targetId });
    } else if (action === 'boolean-union') {
      bus.emit('graphics:boolean', { operation: 'UNION' });
    } else if (action === 'boolean-subtract') {
      bus.emit('graphics:boolean', { operation: 'SUBTRACT' });
    } else if (action === 'boolean-intersect') {
      bus.emit('graphics:boolean', { operation: 'INTERSECT' });
    } else if (action === 'boolean-exclude') {
      bus.emit('graphics:boolean', { operation: 'EXCLUDE' });
    } else if (action === 'zoom-fit') {
      bus.emit('zoom:fit');
    } else if (action === 'zoom-100') {
      bus.emit('zoom:set', { zoom: 1 });
    } else if (action === 'toggle-grid') {
      bus.emit('view:toggle-grid');
    }
  });

  // Use capture-phase pointerdown so dismissal works even when canvas viewport calls
  // event.preventDefault() on pointerdown (which suppresses compatibility mousedown events).
  document.addEventListener('pointerdown', (event) => {
    if (menuEl.hidden) return;
    if (event.target instanceof Node && menuEl.contains(event.target)) return;
    closeMenu();
  }, { capture: true });

  document.addEventListener('keydown', (event) => {
    if (!menuEl.hidden && event.key === 'Escape') {
      closeMenu();
    }
  });

  window.addEventListener('resize', closeMenu);
  window.addEventListener('blur', closeMenu);

  bus.on('overlay:close-all', closeMenu);
}
