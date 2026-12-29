const SVG_NS = 'http://www.w3.org/2000/svg';

function createSvgIcon(iconId, className = 'icon') {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('class', className);
  svg.setAttribute('aria-hidden', 'true');
  const use = document.createElementNS(SVG_NS, 'use');
  use.setAttribute('href', `#${iconId}`);
  svg.appendChild(use);
  return svg;
}

export function initBottomToolbar({ state, bus, toolsModule }) {
  const {
    EDITOR_TOOLS,
    TOOLBAR_GROUPS,
    TOOL_CATEGORIES,
    computeToolbarGroupOverflowSplit,
    getToolById,
    getToolbarGroupForTool,
  } = toolsModule;

  const toolbarEl = document.querySelector('[data-component="bottom-toolbar"]');
  const viewportEl = document.querySelector('[data-component="canvas-viewport"]');
  const toolsWrap = toolbarEl?.querySelector('[data-toolbar-tools]');
  const moreBtn = toolbarEl?.querySelector('[data-action="toggle-toolbar-overflow"]');
  const modeSwitch = toolbarEl?.querySelector('.bottom-mode-switch');
  const quickZoomEl = viewportEl?.querySelector('.canvas-quick-zoom');
  const overflowMenuEl = document.querySelector('[data-component="toolbar-overflow-menu"]');
  const groupMenuEl = document.querySelector('[data-component="toolbar-group-menu"]');

  if (!toolbarEl || !toolsWrap || !moreBtn || !overflowMenuEl) {
    return { syncActiveTool() {}, recalculate() {}, closeMenu() {}, closeGroupMenu() {}, destroy() {} };
  }

  let currentOverflowIds = new Set();
  let openGroupId = null;
  let openGroupTrigger = null;

  const groupMap = new Map(TOOLBAR_GROUPS.map((g) => [g.id, g]));
  const categoryLabelMap = new Map(TOOL_CATEGORIES.map((c) => [c.id, c.label]));
  const activeToolByGroup = new Map(TOOLBAR_GROUPS.map((g) => [g.id, g.defaultToolId]));

  // Seed representative tool from initial active tool
  const initialGroup = getToolbarGroupForTool(state.activeTool);
  if (initialGroup) {
    activeToolByGroup.set(initialGroup.id, state.activeTool);
  }

  const getOverflowItems = () =>
    Array.from(overflowMenuEl.querySelectorAll('[role="menuitemradio"]:not(:disabled)'));

  const getGroupMenuItems = () =>
    groupMenuEl
      ? Array.from(groupMenuEl.querySelectorAll('[role="menuitemradio"]:not(:disabled)'))
      : [];

  function setGroupMainButtonTool(groupEl, tool) {
    const mainBtn = groupEl.querySelector('[data-tool]');
    if (!mainBtn || !tool) return;
    mainBtn.dataset.tool = tool.id;
    mainBtn.dataset.toolStatus = tool.status;
    mainBtn.dataset.tooltip = tool.tooltip;
    mainBtn.dataset.shortcut = tool.shortcut;
    mainBtn.setAttribute('aria-label', tool.label);

    const useEl = mainBtn.querySelector('use');
    if (useEl) {
      useEl.setAttribute('href', `#${tool.icon}`);
    }
  }

  function positionMenuAboveTrigger(menuEl, triggerEl, { align = 'center', maxHeightCap = 360 } = {}) {
    if (!menuEl || menuEl.hidden || !triggerEl) return;
    const triggerRect = triggerEl.getBoundingClientRect();
    const spaceAbove = Math.max(96, triggerRect.top - 12);
    menuEl.style.maxHeight = `${Math.min(maxHeightCap, spaceAbove)}px`;

    const menuRect = menuEl.getBoundingClientRect();
    const desiredTop = triggerRect.top - menuRect.height - 8;
    const clampedTop = Math.max(8, Math.min(window.innerHeight - menuRect.height - 8, desiredTop));
    const desiredLeft = align === 'left'
      ? triggerRect.left
      : triggerRect.left + triggerRect.width / 2 - menuRect.width / 2;
    const clampedLeft = Math.max(8, Math.min(window.innerWidth - menuRect.width - 8, desiredLeft));

    menuEl.style.top = `${Math.round(clampedTop)}px`;
    menuEl.style.left = `${Math.round(clampedLeft)}px`;
  }

  const isEffectivelyReadOnly = () => Boolean(state.isReadOnly || state.activeBottomMode === 'dev');
  const isToolAllowedInCurrentMode = (toolId) => !isEffectivelyReadOnly() || toolId === 'move' || toolId === 'hand';

  function syncActiveTool() {
    const activeId = state.activeTool;
    const activeGroup = getToolbarGroupForTool(activeId);
    if (activeGroup) {
      activeToolByGroup.set(activeGroup.id, activeId);
    }

    for (const groupEl of toolsWrap.querySelectorAll('[data-toolbar-group]')) {
      const groupId = groupEl.dataset.toolbarGroup;
      const groupDef = groupMap.get(groupId);
      if (!groupDef) continue;

      const repToolId = activeToolByGroup.get(groupId) || groupDef.defaultToolId;
      const repTool = getToolById(repToolId);
      if (repTool) {
        setGroupMainButtonTool(groupEl, repTool);
      }

      const isGroupActive = groupDef.tools.some((t) => t.id === activeId);
      const isAllowed = repTool ? isToolAllowedInCurrentMode(repTool.id) : false;
      const groupHasAllowed = groupDef.tools.some((t) => isToolAllowedInCurrentMode(t.id));
      groupEl.classList.toggle('is-active-group', isGroupActive);

      const mainBtn = groupEl.querySelector('[data-tool]');
      if (mainBtn) {
        mainBtn.classList.toggle('is-active', isGroupActive);
        mainBtn.classList.toggle('is-read-only-disabled', !isAllowed);
        mainBtn.disabled = !isAllowed;
        mainBtn.setAttribute('aria-disabled', String(!isAllowed));
        mainBtn.setAttribute('aria-pressed', String(isGroupActive));
      }

      const chevronBtn = groupEl.querySelector('[data-group-trigger]');
      if (chevronBtn) {
        const isThisOpen = openGroupId === groupId && groupMenuEl && !groupMenuEl.hidden;
        const chevronDisabled = isEffectivelyReadOnly() && !groupHasAllowed;
        chevronBtn.setAttribute('aria-expanded', String(Boolean(isThisOpen)));
        chevronBtn.classList.toggle('is-open', Boolean(isThisOpen));
        chevronBtn.classList.toggle('is-read-only-disabled', Boolean(isEffectivelyReadOnly()));
        chevronBtn.disabled = Boolean(isEffectivelyReadOnly() && chevronDisabled);
        chevronBtn.setAttribute('aria-disabled', String(Boolean(chevronBtn.disabled)));
      }
    }

    const isActiveInOverflow = currentOverflowIds.has(activeId);
    moreBtn.classList.toggle('has-active-tool', isActiveInOverflow);
    moreBtn.classList.toggle('is-active', isActiveInOverflow && !overflowMenuEl.hidden);

    for (const item of overflowMenuEl.querySelectorAll('[role="menuitemradio"]')) {
      const active = item.dataset.tool === activeId;
      item.classList.toggle('is-active', active);
      item.setAttribute('aria-checked', String(active));
    }

    if (groupMenuEl && !groupMenuEl.hidden) {
      for (const item of groupMenuEl.querySelectorAll('[role="menuitemradio"]')) {
        const active = item.dataset.tool === activeId;
        item.classList.toggle('is-active', active);
        item.setAttribute('aria-checked', String(active));
      }
    }
  }

  function renderToolMenuItem(tool, isActive) {
    const allowed = isToolAllowedInCurrentMode(tool.id);
    const item = document.createElement('button');
    item.type = 'button';
    item.className = 'toolbar-menu-item';
    item.setAttribute('role', 'menuitemradio');
    item.dataset.tool = tool.id;
    item.dataset.toolStatus = tool.status;
    item.disabled = !allowed;
    item.setAttribute('aria-disabled', String(!allowed));
    item.setAttribute('aria-checked', String(isActive));
    if (isActive) {
      item.classList.add('is-active');
    }

    const main = document.createElement('span');
    main.className = 'toolbar-item-main';

    const checkWrap = document.createElement('span');
    checkWrap.className = 'toolbar-item-check';
    if (isActive) {
      checkWrap.appendChild(createSvgIcon('ico-check', 'icon icon-xs'));
    }
    main.appendChild(checkWrap);

    main.appendChild(createSvgIcon(tool.icon, 'icon icon-sm'));

    const labelSpan = document.createElement('span');
    labelSpan.className = 'toolbar-item-label';
    labelSpan.textContent = tool.label;
    main.appendChild(labelSpan);

    const meta = document.createElement('span');
    meta.className = 'toolbar-item-meta';

    if (tool.status !== 'active') {
      const tag = document.createElement('span');
      tag.className = 'toolbar-item-tag';
      tag.textContent = 'Preview';
      meta.appendChild(tag);
    }

    if (tool.shortcut) {
      const shortcut = document.createElement('span');
      shortcut.className = 'menu-shortcut';
      shortcut.textContent = tool.shortcut;
      meta.appendChild(shortcut);
    }

    item.appendChild(main);
    item.appendChild(meta);
    return item;
  }

  function renderGroupMenu(groupDef) {
    if (!groupMenuEl) return;
    groupMenuEl.replaceChildren();
    groupMenuEl.setAttribute('aria-label', `${groupDef.label} tools`);

    for (const tool of groupDef.tools) {
      groupMenuEl.appendChild(renderToolMenuItem(tool, tool.id === state.activeTool));
    }
  }

  function renderOverflowMenu(overflowTools) {
    overflowMenuEl.replaceChildren();
    currentOverflowIds = new Set(overflowTools.map((t) => t.id));

    let prevCategory = null;
    for (const tool of overflowTools) {
      if (tool.category !== prevCategory) {
        const heading = document.createElement('div');
        heading.className = 'overflow-group-label';
        heading.setAttribute('role', 'presentation');
        heading.textContent = categoryLabelMap.get(tool.category) || tool.category;
        overflowMenuEl.appendChild(heading);
        prevCategory = tool.category;
      }
      overflowMenuEl.appendChild(renderToolMenuItem(tool, tool.id === state.activeTool));
    }

    syncActiveTool();
  }

  function closeGroupMenu({ restoreFocus = false } = {}) {
    if (!groupMenuEl) return;
    const wasOpen = !groupMenuEl.hidden;
    const prevTrigger = openGroupTrigger;
    groupMenuEl.hidden = true;
    openGroupId = null;
    openGroupTrigger = null;
    if (prevTrigger) {
      prevTrigger.setAttribute('aria-expanded', 'false');
      prevTrigger.classList.remove('is-open');
    }
    if (state.openMenu === 'toolbar-group-menu') {
      state.openMenu = null;
    }
    syncActiveTool();
    if (wasOpen && restoreFocus && prevTrigger) {
      prevTrigger.focus();
    }
  }

  function openGroupMenu(groupId, triggerEl, { focusEdge = 'none' } = {}) {
    if (!groupMenuEl) return;
    const groupDef = groupMap.get(groupId);
    if (!groupDef || !groupDef.hasDropdown) return;

    bus.emit('overlay:close-all');
    openGroupId = groupId;
    openGroupTrigger = triggerEl;
    renderGroupMenu(groupDef);
    groupMenuEl.hidden = false;
    state.openMenu = 'toolbar-group-menu';
    triggerEl.setAttribute('aria-expanded', 'true');
    triggerEl.classList.add('is-open');

    const groupEl = triggerEl.closest('[data-toolbar-group]') || triggerEl;
    positionMenuAboveTrigger(groupMenuEl, groupEl, { align: 'left', maxHeightCap: 320 });
    syncActiveTool();

    const items = getGroupMenuItems();
    if (items.length > 0) {
      if (focusEdge === 'last') {
        items[items.length - 1].focus();
      } else if (focusEdge === 'first') {
        const activeIdx = items.findIndex((item) => item.dataset.tool === state.activeTool);
        items[activeIdx >= 0 ? activeIdx : 0].focus();
      }
    }
  }

  function closeMenu({ restoreFocus = false } = {}) {
    const wasOpen = !overflowMenuEl.hidden;
    overflowMenuEl.hidden = true;
    moreBtn.setAttribute('aria-expanded', 'false');
    if (state.openMenu === 'toolbar-overflow-menu') {
      state.openMenu = null;
    }
    syncActiveTool();
    if (wasOpen && restoreFocus) {
      moreBtn.focus();
    }
  }

  function openMenu({ focusEdge = 'none' } = {}) {
    if (currentOverflowIds.size === 0) return;
    bus.emit('overlay:close-all');
    overflowMenuEl.hidden = false;
    state.openMenu = 'toolbar-overflow-menu';
    moreBtn.setAttribute('aria-expanded', 'true');
    syncActiveTool();
    positionMenuAboveTrigger(overflowMenuEl, moreBtn, { align: 'center', maxHeightCap: 360 });

    const items = getOverflowItems();
    if (items.length > 0) {
      if (focusEdge === 'last') {
        items[items.length - 1].focus();
      } else if (focusEdge === 'first') {
        items[0].focus();
      }
    }
  }

  function recalculate() {
    const vpWidth = viewportEl ? viewportEl.getBoundingClientRect().width : window.innerWidth;
    const quickZoomWidth = quickZoomEl ? quickZoomEl.getBoundingClientRect().width : 0;
    const modeWidth = modeSwitch ? modeSwitch.getBoundingClientRect().width : 104;

    const edgeReserve = Math.max(40, quickZoomWidth * 2 + 48);
    const chromeWidth = modeWidth + 24;
    const availableForGroups = Math.max(0, vpWidth - edgeReserve - chromeWidth);

    const { visibleGroupIds, overflowTools } = computeToolbarGroupOverflowSplit({
      groups: TOOLBAR_GROUPS,
      availableWidth: availableForGroups,
      singleWidth: 32,
      splitWidth: 48,
      groupGap: 4,
      moreButtonWidth: 35,
    });

    const visibleSet = new Set(visibleGroupIds);
    for (const groupEl of toolsWrap.querySelectorAll('[data-toolbar-group]')) {
      const show = visibleSet.has(groupEl.dataset.toolbarGroup);
      groupEl.hidden = !show;
      if (!show && groupEl.dataset.toolbarGroup === openGroupId) {
        closeGroupMenu();
      }
    }

    const hasOverflow = overflowTools.length > 0;
    moreBtn.hidden = !hasOverflow;
    renderOverflowMenu(overflowTools);

    if (!hasOverflow && !overflowMenuEl.hidden) {
      closeMenu();
    } else if (!overflowMenuEl.hidden) {
      positionMenuAboveTrigger(overflowMenuEl, moreBtn, { align: 'center', maxHeightCap: 360 });
    }

    if (groupMenuEl && !groupMenuEl.hidden && openGroupTrigger) {
      const groupEl = openGroupTrigger.closest('[data-toolbar-group]') || openGroupTrigger;
      positionMenuAboveTrigger(groupMenuEl, groupEl, { align: 'left', maxHeightCap: 320 });
    }
  }

  function handleMenuArrowKeys(event, items, onClose) {
    if (items.length === 0) return;
    const currentIdx = items.indexOf(document.activeElement);

    if (event.key === 'ArrowDown') {
      event.preventDefault();
      items[(currentIdx + 1) % items.length].focus();
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      items[(currentIdx - 1 + items.length) % items.length].focus();
    } else if (event.key === 'Home') {
      event.preventDefault();
      items[0].focus();
    } else if (event.key === 'End') {
      event.preventDefault();
      items[items.length - 1].focus();
    } else if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      onClose({ restoreFocus: true });
    } else if (event.key === 'Tab') {
      onClose();
    }
  }

  const onToolbarPointerDown = (event) => {
    // Prevent clicks on toolbar buttons/chevrons from bubbling into canvas selection handlers
    event.stopPropagation();
  };

  const onToolsWrapClick = (event) => {
    const target = event.target instanceof Element ? event.target : null;
    if (!target) return;

    const triggerBtn = target.closest('[data-group-trigger]');
    if (triggerBtn) {
      event.stopPropagation();
      if (triggerBtn.disabled) return;
      const groupId = triggerBtn.dataset.groupTrigger;
      if (openGroupId === groupId && groupMenuEl && !groupMenuEl.hidden) {
        closeGroupMenu();
      } else {
        openGroupMenu(groupId, triggerBtn, { focusEdge: event.detail === 0 ? 'first' : 'none' });
      }
      return;
    }

    const toolBtn = target.closest('[data-tool]');
    if (toolBtn) {
      event.stopPropagation();
      if (toolBtn.disabled) return;
      closeGroupMenu();
      closeMenu();
      const toolId = toolBtn.dataset.tool;
      if (toolId) {
        bus.emit('tool:select', { tool: toolId });
      }
    }
  };

  const onToolsWrapKeyDown = (event) => {
    const target = event.target instanceof Element ? event.target : null;
    const triggerBtn = target?.closest('[data-group-trigger]');
    if (!triggerBtn) return;
    const groupId = triggerBtn.dataset.groupTrigger;

    if (event.key === 'ArrowUp' || event.key === 'Enter' || event.key === ' ') {
      if (openGroupId !== groupId || !groupMenuEl || groupMenuEl.hidden) {
        event.preventDefault();
        openGroupMenu(groupId, triggerBtn, { focusEdge: event.key === 'ArrowUp' ? 'last' : 'first' });
      }
    } else if (event.key === 'Escape' && openGroupId === groupId) {
      event.preventDefault();
      closeGroupMenu({ restoreFocus: true });
    }
  };

  const onMoreClick = (event) => {
    event.stopPropagation();
    if (overflowMenuEl.hidden) {
      openMenu({ focusEdge: event.detail === 0 ? 'last' : 'none' });
    } else {
      closeMenu();
    }
  };

  const onMoreKeyDown = (event) => {
    if (event.key === 'ArrowUp' || event.key === 'Enter' || event.key === ' ') {
      if (overflowMenuEl.hidden) {
        event.preventDefault();
        openMenu({ focusEdge: event.key === 'ArrowUp' ? 'last' : 'first' });
      }
    } else if (event.key === 'Escape' && !overflowMenuEl.hidden) {
      event.preventDefault();
      closeMenu({ restoreFocus: true });
    }
  };

  const onOverflowMenuKeyDown = (event) => handleMenuArrowKeys(event, getOverflowItems(), closeMenu);
  const onGroupMenuKeyDown = (event) => handleMenuArrowKeys(event, getGroupMenuItems(), closeGroupMenu);

  const onOverflowMenuClick = (event) => {
    const target = event.target instanceof Element ? event.target : null;
    const item = target?.closest('[data-tool]');
    if (!item || item.disabled) return;
    const tool = item.dataset.tool;
    closeMenu({ restoreFocus: true });
    bus.emit('tool:select', { tool });
  };

  const onGroupMenuClick = (event) => {
    const target = event.target instanceof Element ? event.target : null;
    const item = target?.closest('[data-tool]');
    if (!item || item.disabled) return;
    const tool = item.dataset.tool;
    const restoreTrigger = openGroupTrigger;
    closeGroupMenu();
    if (restoreTrigger) restoreTrigger.focus();
    bus.emit('tool:select', { tool });
  };

  const onDocumentPointerDown = (event) => {
    const target = event.target instanceof Node ? event.target : null;
    if (!overflowMenuEl.hidden) {
      if (!overflowMenuEl.contains(target) && !moreBtn.contains(target)) {
        closeMenu();
      }
    }
    if (groupMenuEl && !groupMenuEl.hidden) {
      if (!groupMenuEl.contains(target) && !(openGroupTrigger && openGroupTrigger.contains(target))) {
        closeGroupMenu();
      }
    }
  };

  const onWindowResize = () => recalculate();

  toolbarEl.addEventListener('pointerdown', onToolbarPointerDown);
  toolsWrap.addEventListener('click', onToolsWrapClick);
  toolsWrap.addEventListener('keydown', onToolsWrapKeyDown);
  moreBtn.addEventListener('click', onMoreClick);
  moreBtn.addEventListener('keydown', onMoreKeyDown);
  overflowMenuEl.addEventListener('keydown', onOverflowMenuKeyDown);
  overflowMenuEl.addEventListener('click', onOverflowMenuClick);
  groupMenuEl?.addEventListener('keydown', onGroupMenuKeyDown);
  groupMenuEl?.addEventListener('click', onGroupMenuClick);
  document.addEventListener('pointerdown', onDocumentPointerDown, { capture: true });
  window.addEventListener('resize', onWindowResize);

  const resizeObserver = typeof ResizeObserver === 'function' && viewportEl
    ? new ResizeObserver(() => recalculate())
    : null;
  if (resizeObserver && viewportEl) {
    resizeObserver.observe(viewportEl);
  }

  const unsubs = [
    bus.on('overlay:close-all', () => {
      closeMenu();
      closeGroupMenu();
    }),
    bus.on('workspace:layout-changed', () => {
      if (typeof requestAnimationFrame === 'function') {
        requestAnimationFrame(recalculate);
      } else {
        recalculate();
      }
    }),
    bus.on('tabs:changed', ({ group }) => {
      if (group === 'leftnav' && typeof requestAnimationFrame === 'function') {
        requestAnimationFrame(recalculate);
      }
    }),
    bus.on('dev:mode-changed', () => {
      closeMenu();
      closeGroupMenu();
      syncActiveTool();
    }),
  ];

  recalculate();

  return {
    syncActiveTool,
    recalculate,
    openGroupMenu,
    closeGroupMenu,
    closeMenu,
    destroy() {
      toolbarEl.removeEventListener('pointerdown', onToolbarPointerDown);
      toolsWrap.removeEventListener('click', onToolsWrapClick);
      toolsWrap.removeEventListener('keydown', onToolsWrapKeyDown);
      moreBtn.removeEventListener('click', onMoreClick);
      moreBtn.removeEventListener('keydown', onMoreKeyDown);
      overflowMenuEl.removeEventListener('keydown', onOverflowMenuKeyDown);
      overflowMenuEl.removeEventListener('click', onOverflowMenuClick);
      groupMenuEl?.removeEventListener('keydown', onGroupMenuKeyDown);
      groupMenuEl?.removeEventListener('click', onGroupMenuClick);
      document.removeEventListener('pointerdown', onDocumentPointerDown, { capture: true });
      window.removeEventListener('resize', onWindowResize);
      if (resizeObserver) resizeObserver.disconnect();
      for (const unsub of unsubs) {
        if (typeof unsub === 'function') unsub();
      }
    },
  };
}
