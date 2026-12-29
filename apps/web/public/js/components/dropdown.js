const VIEWPORT_MARGIN = 8;
const OVERLAY_GAP = 6;
const DEFAULT_MAX_HEIGHT = 280;
const SVG_NS = 'http://www.w3.org/2000/svg';

// Module-level registries ensure single global listeners, zero duplicates,
// and mutually exclusive open state across all dropdowns and custom selects.
const dropdownRegistry = new Map();
const selectRegistry = new Map();
const customDropdownRegistry = new Map();
const activeBuses = new Set();
let activeOverlay = null; // { kind: 'menu' | 'select' | 'custom-dropdown', id, root, trigger, overlay, close: (opts) => void }
let globalListenersAttached = false;
let autoSelectIdCounter = 0;

function hasDom() {
  return typeof document !== 'undefined' && typeof window !== 'undefined';
}

function getViewportSize() {
  if (typeof window === 'undefined') {
    return { width: 1280, height: 720 };
  }
  return {
    width: window.innerWidth || 1280,
    height: window.innerHeight || 720,
  };
}

/**
 * Pure, deterministic floating overlay positioning helper.
 * Clamps within viewport bounds and flips upward when space below is tight.
 */
export function computeFloatingPosition({
  anchorRect,
  overlaySize,
  viewport,
  align = 'start',
  preferUp = false,
  gap = OVERLAY_GAP,
  margin = VIEWPORT_MARGIN,
  matchWidth = false,
  minWidth = 140,
  maxAllowedHeight = DEFAULT_MAX_HEIGHT,
}) {
  const vw = Math.max(200, viewport?.width || 1280);
  const vh = Math.max(200, viewport?.height || 720);
  const desiredWidth = matchWidth
    ? Math.max(minWidth, anchorRect.width || 0)
    : Math.max(minWidth, overlaySize?.width || 0);
  const maxWidth = Math.max(120, vw - margin * 2);
  const width = Math.min(desiredWidth, maxWidth);

  const spaceBelow = Math.max(0, vh - anchorRect.bottom - gap - margin);
  const spaceAbove = Math.max(0, anchorRect.top - gap - margin);
  const rawHeight = Math.max(0, overlaySize?.height || 0);
  const naturalHeight = Math.min(rawHeight || maxAllowedHeight, maxAllowedHeight);

  let openUp = false;
  if (preferUp) {
    openUp = spaceAbove >= Math.min(naturalHeight, 120) || spaceAbove >= spaceBelow;
  } else if (spaceBelow < naturalHeight && spaceAbove > spaceBelow) {
    openUp = true;
  }

  const availableVertical = openUp ? spaceAbove : spaceBelow;
  const maxHeight = Math.max(96, Math.min(maxAllowedHeight, availableVertical));
  const effectiveHeight = rawHeight > 0 ? Math.min(rawHeight, maxHeight) : maxHeight;

  let left = align === 'end'
    ? anchorRect.right - width
    : anchorRect.left;
  left = Math.max(margin, Math.min(vw - width - margin, left));

  let top = openUp
    ? anchorRect.top - gap - effectiveHeight
    : anchorRect.bottom + gap;
  top = Math.max(margin, Math.min(vh - effectiveHeight - margin, top));

  const placement = `${openUp ? 'top' : 'bottom'}-${align === 'end' ? 'end' : 'start'}`;
  return {
    left: Math.round(left),
    top: Math.round(top),
    width: Math.round(width),
    maxHeight: Math.round(maxHeight),
    placement,
  };
}

export function positionFloatingOverlay(anchorEl, overlayEl, options = {}) {
  if (!anchorEl || !overlayEl || typeof anchorEl.getBoundingClientRect !== 'function') {
    return null;
  }

  const anchorRect = anchorEl.getBoundingClientRect();
  const prevVis = overlayEl.style.visibility;
  overlayEl.style.visibility = 'hidden';
  if (options.matchWidth) {
    overlayEl.style.minWidth = `${Math.round(anchorRect.width)}px`;
  }
  overlayEl.style.maxHeight = `${options.maxAllowedHeight || DEFAULT_MAX_HEIGHT}px`;

  const overlayRect = typeof overlayEl.getBoundingClientRect === 'function'
    ? overlayEl.getBoundingClientRect()
    : { width: overlayEl.offsetWidth || 220, height: overlayEl.offsetHeight || 160 };

  const pos = computeFloatingPosition({
    anchorRect,
    overlaySize: { width: overlayRect.width, height: overlayRect.height },
    viewport: getViewportSize(),
    align: options.align || 'start',
    preferUp: Boolean(options.preferUp),
    gap: options.gap ?? OVERLAY_GAP,
    margin: options.margin ?? VIEWPORT_MARGIN,
    matchWidth: Boolean(options.matchWidth),
    minWidth: options.minWidth || 140,
    maxAllowedHeight: options.maxAllowedHeight || DEFAULT_MAX_HEIGHT,
  });

  overlayEl.style.left = `${pos.left}px`;
  overlayEl.style.top = `${pos.top}px`;
  overlayEl.style.maxHeight = `${pos.maxHeight}px`;
  if (options.matchWidth) {
    overlayEl.style.width = `${pos.width}px`;
  }
  overlayEl.dataset.placement = pos.placement;
  overlayEl.style.visibility = prevVis || '';
  return pos;
}

export function closeActiveDropdownOverlay({ restoreFocus = false } = {}) {
  closeActiveOverlay({ restoreFocus });
}

function closeActiveOverlay({ restoreFocus = false } = {}) {
  if (!activeOverlay) return;
  const current = activeOverlay;
  activeOverlay = null;
  current.close({ restoreFocus });
}

function emitOverlayCloseAll(bus = null) {
  if (hasDom() && typeof CustomEvent === 'function' && typeof document.dispatchEvent === 'function') {
    document.dispatchEvent(new CustomEvent('hf-fig:overlay-close-all', { detail: { source: 'dropdown' } }));
  }
  if (bus && typeof bus.emit === 'function') {
    bus.emit('overlay:close-all');
    return;
  }
  for (const registeredBus of activeBuses) {
    if (typeof registeredBus.emit === 'function') {
      registeredBus.emit('overlay:close-all');
    }
  }
}

function onGlobalPointerDown(event) {
  if (!activeOverlay) return;
  const target = event.target;
  if (target && typeof activeOverlay.root?.contains === 'function' && activeOverlay.root.contains(target)) {
    return;
  }
  if (target && typeof activeOverlay.overlay?.contains === 'function' && activeOverlay.overlay.contains(target)) {
    return;
  }
  closeActiveOverlay({ restoreFocus: false });
}

function onGlobalResize() {
  if (!activeOverlay) return;
  activeOverlay.reposition?.();
}

function onGlobalScroll(event) {
  if (!activeOverlay) return;
  const target = event.target;
  if (target && target !== document && typeof activeOverlay.overlay?.contains === 'function' && activeOverlay.overlay.contains(target)) {
    return;
  }
  activeOverlay.reposition?.();
}

function ensureGlobalListeners() {
  if (!hasDom() || globalListenersAttached) return;
  globalListenersAttached = true;
  document.addEventListener('pointerdown', onGlobalPointerDown, true);
  window.addEventListener('resize', onGlobalResize);
  window.addEventListener('scroll', onGlobalScroll, true);
}

function maybeDetachGlobalListeners() {
  if (!globalListenersAttached) return;
  if (dropdownRegistry.size > 0 || selectRegistry.size > 0 || customDropdownRegistry.size > 0) return;
  globalListenersAttached = false;
  if (hasDom()) {
    document.removeEventListener('pointerdown', onGlobalPointerDown, true);
    window.removeEventListener('resize', onGlobalResize);
    window.removeEventListener('scroll', onGlobalScroll, true);
  }
}

function registerBus(bus) {
  if (!bus || typeof bus.on !== 'function' || activeBuses.has(bus)) return;
  activeBuses.add(bus);
  bus.on('overlay:close-all', () => {
    closeActiveOverlay({ restoreFocus: false });
  });
}

function createInlineSvg(tag, attrs = {}) {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [key, value] of Object.entries(attrs)) {
    el.setAttribute(key, value);
  }
  return el;
}

function createChevronSvg() {
  const svg = createInlineSvg('svg', {
    class: 'dropdown-chevron-svg hf-select-chevron',
    viewBox: '0 0 16 16',
    fill: 'none',
    'aria-hidden': 'true',
  });
  svg.appendChild(createInlineSvg('path', {
    d: 'M4 6l4 4 4-4',
    stroke: 'currentColor',
    'stroke-width': '1.6',
    'stroke-linecap': 'round',
    'stroke-linejoin': 'round',
  }));
  return svg;
}

function createCheckSvg() {
  const svg = createInlineSvg('svg', {
    class: 'hf-select-option-check',
    viewBox: '0 0 16 16',
    fill: 'none',
    'aria-hidden': 'true',
  });
  svg.appendChild(createInlineSvg('path', {
    d: 'M3.5 8.5l3 3 6-7',
    stroke: 'currentColor',
    'stroke-width': '1.8',
    'stroke-linecap': 'round',
    'stroke-linejoin': 'round',
  }));
  return svg;
}

function isMenuItemDisabled(item) {
  return Boolean(item.disabled) || item.getAttribute?.('aria-disabled') === 'true';
}

/* =========================================================
   Menu Dropdown Controller
   ========================================================= */
export function initDropdowns({ root = null, bus = null, onAction = null } = {}) {
  if (!hasDom()) {
    return { closeAll: () => {}, destroy: () => {} };
  }

  const scope = root || document;
  registerBus(bus);
  ensureGlobalListeners();

  const nodes = scope.querySelectorAll('[data-component="dropdown"]');
  const scopedRoots = [];

  for (const dropdownEl of nodes) {
    scopedRoots.push(dropdownEl);
    const existing = dropdownRegistry.get(dropdownEl);
    if (existing) {
      if (typeof onAction === 'function') {
        existing.onAction = onAction;
      }
      if (bus) {
        existing.bus = bus;
      }
      continue;
    }

    if (dropdownEl.dataset.initialized === 'true') continue;
    const trigger = dropdownEl.querySelector('[data-menu-trigger]');
    const menu = dropdownEl.querySelector('[data-dropdown-menu]');
    if (!trigger || !menu) continue;

    dropdownEl.dataset.initialized = 'true';

    const align = dropdownEl.dataset.dropdownAlign === 'right' || menu.classList.contains('is-right')
      ? 'end'
      : 'start';
    const preferUp = String(dropdownEl.dataset.dropdownPlacement || '').startsWith('top');

    const ctrl = {
      root: dropdownEl,
      trigger,
      menu,
      bus,
      onAction,
      align,
      preferUp,
      listeners: [],
    };

    const getItems = () =>
      Array.from(menu.querySelectorAll('[role="menuitem"]')).filter((item) => !isMenuItemDisabled(item));

    function reposition() {
      if (menu.hidden) return;
      menu.classList.add('is-fixed');
      positionFloatingOverlay(trigger, menu, {
        align: ctrl.align,
        preferUp: ctrl.preferUp,
        minWidth: Math.max(180, trigger.getBoundingClientRect?.().width || 180),
        maxAllowedHeight: 360,
      });
    }

    function close({ restoreFocus = false } = {}) {
      const wasOpen = !menu.hidden;
      menu.hidden = true;
      menu.classList.remove('is-fixed');
      menu.style.left = '';
      menu.style.top = '';
      menu.style.maxHeight = '';
      delete menu.dataset.placement;
      trigger.setAttribute('aria-expanded', 'false');
      if (activeOverlay && activeOverlay.root === dropdownEl) {
        activeOverlay = null;
      }
      if (wasOpen && restoreFocus) {
        trigger.focus();
      }
    }

    function open({ focusFirst = false, focusLast = false } = {}) {
      // Close context menus, tooltips, color pickers, and any other open dropdown/select.
      closeActiveOverlay({ restoreFocus: false });
      emitOverlayCloseAll(ctrl.bus);

      menu.hidden = false;
      trigger.setAttribute('aria-expanded', 'true');
      reposition();

      activeOverlay = {
        kind: 'menu',
        id: dropdownEl.dataset.dropdownId || '',
        root: dropdownEl,
        trigger,
        overlay: menu,
        close,
        reposition,
      };

      const items = getItems();
      if (focusFirst && items.length > 0) {
        items[0].focus();
      } else if (focusLast && items.length > 0) {
        items[items.length - 1].focus();
      }
    }

    function on(target, type, handler, opts) {
      target.addEventListener(type, handler, opts);
      ctrl.listeners.push(() => target.removeEventListener(type, handler, opts));
    }

    on(trigger, 'click', (event) => {
      event.stopPropagation();
      if (!menu.hidden) {
        close({ restoreFocus: false });
      } else {
        open({ focusFirst: event.detail === 0 });
      }
    });

    on(trigger, 'keydown', (event) => {
      if (event.key === 'ArrowDown' || event.key === 'Enter' || event.key === ' ') {
        if (menu.hidden) {
          event.preventDefault();
          open({ focusFirst: true });
        }
      } else if (event.key === 'ArrowUp') {
        if (menu.hidden) {
          event.preventDefault();
          open({ focusLast: true });
        }
      } else if (event.key === 'Escape' && !menu.hidden) {
        event.preventDefault();
        event.stopPropagation();
        close({ restoreFocus: true });
      } else if (event.key === 'Tab' && !menu.hidden) {
        close({ restoreFocus: false });
      }
    });

    on(menu, 'keydown', (event) => {
      const items = getItems();
      if (items.length === 0) {
        if (event.key === 'Escape') {
          event.preventDefault();
          event.stopPropagation();
          close({ restoreFocus: true });
        }
        return;
      }

      const currentIdx = items.indexOf(document.activeElement);
      if (event.key === 'ArrowDown') {
        event.preventDefault();
        items[currentIdx < 0 ? 0 : (currentIdx + 1) % items.length].focus();
      } else if (event.key === 'ArrowUp') {
        event.preventDefault();
        items[currentIdx <= 0 ? items.length - 1 : currentIdx - 1].focus();
      } else if (event.key === 'Home') {
        event.preventDefault();
        items[0].focus();
      } else if (event.key === 'End') {
        event.preventDefault();
        items[items.length - 1].focus();
      } else if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        close({ restoreFocus: true });
      } else if (event.key === 'Tab') {
        close({ restoreFocus: false });
      } else if ((event.key === 'Enter' || event.key === ' ') && currentIdx >= 0) {
        const activeItem = items[currentIdx];
        if (activeItem.tagName === 'A' && event.key === ' ') {
          event.preventDefault();
          activeItem.click();
        }
      }
    });

    on(menu, 'click', (event) => {
      const item = event.target.closest('[role="menuitem"]');
      if (!item) return;
      if (isMenuItemDisabled(item)) {
        event.preventDefault();
        return;
      }
      const isFormSubmit = item.tagName === 'BUTTON' && item.type === 'submit' && item.form;
      const isLink = item.tagName === 'A' && item.getAttribute('href');
      close({ restoreFocus: false });

      if (isFormSubmit || isLink) {
        return;
      }

      const action = item.dataset.menuAction;
      if (action && typeof ctrl.onAction === 'function') {
        ctrl.onAction(action, item);
      }
    });

    ctrl.close = close;
    dropdownRegistry.set(dropdownEl, ctrl);
  }

  return {
    closeAll({ restoreFocus = false } = {}) {
      for (const dropdownEl of scopedRoots) {
        dropdownRegistry.get(dropdownEl)?.close({ restoreFocus });
      }
    },
    destroy() {
      for (const dropdownEl of scopedRoots) {
        const ctrl = dropdownRegistry.get(dropdownEl);
        if (!ctrl) continue;
        ctrl.close({ restoreFocus: false });
        for (const off of ctrl.listeners) off();
        delete dropdownEl.dataset.initialized;
        dropdownRegistry.delete(dropdownEl);
      }
      maybeDetachGlobalListeners();
    },
  };
}

/* =========================================================
   Custom Select Controller (Backing <select> stays in DOM)
   ========================================================= */
function findLabelForSelect(selectEl) {
  if (!selectEl?.id || !hasDom()) return null;
  const labels = document.querySelectorAll('label[for]');
  for (const label of labels) {
    if (label.getAttribute('for') === selectEl.id) return label;
  }
  return null;
}

function getVisibleOptions(selectEl) {
  return Array.from(selectEl.options || []).filter((opt) => !opt.hidden);
}

export function syncCustomSelect(selectEl) {
  if (!selectEl || !hasDom()) return;
  const ctrl = selectRegistry.get(selectEl);
  if (!ctrl) return;
  ctrl.sync();
}

export function initCustomSelects({ root = null, bus = null } = {}) {
  if (!hasDom()) {
    return { closeAll: () => {}, syncAll: () => {}, destroy: () => {} };
  }

  const scope = root || document;
  registerBus(bus);
  ensureGlobalListeners();

  for (const [existingSelect, existingCtrl] of Array.from(selectRegistry.entries())) {
    if ('isConnected' in existingSelect && existingSelect.isConnected === false) {
      existingCtrl.destroy();
    }
  }

  const selects = scope.querySelectorAll([
    'select.dark-select',
    'select.site-select',
    'select.proto-select',
    'select.proto-preview-select',
    'select.hf-fig-select',
    'select.comp-select',
    'select.share-ro-select',
    'select.export-select-native',
  ].join(', '));
  const managedSelects = [];

  for (const selectEl of selects) {
    if (selectEl.dataset.nativeSelect === 'true') continue;
    managedSelects.push(selectEl);

    if (selectRegistry.has(selectEl)) {
      selectRegistry.get(selectEl).sync();
      continue;
    }
    if (selectEl.dataset.customSelectInitialized === 'true') continue;
    selectEl.dataset.customSelectInitialized = 'true';

    autoSelectIdCounter += 1;
    const isSite = selectEl.classList.contains('site-select');
    const isCompact = !isSite;
    const baseId = selectEl.id || `hf-select-${autoSelectIdCounter}`;
    const listboxId = `${baseId}-listbox`;

    const wrapperClasses = ['hf-select', isCompact ? 'hf-select--compact' : 'hf-select--site'];
    if (selectEl.classList.contains('proto-select')) wrapperClasses.push('hf-select--proto');
    if (selectEl.classList.contains('proto-preview-select')) wrapperClasses.push('hf-select--preview');
    if (selectEl.classList.contains('export-select-native')) wrapperClasses.push('hf-select--export');
    if (selectEl.classList.contains('share-ro-select')) wrapperClasses.push('hf-select--share-ro');
    if (selectEl.classList.contains('comp-select')) wrapperClasses.push('hf-select--comp');
    if (selectEl.classList.contains('hf-fig-select')) wrapperClasses.push('hf-select--fig');

    const wrapper = document.createElement('div');
    wrapper.className = wrapperClasses.join(' ');
    wrapper.dataset.component = 'custom-select';
    wrapper.dataset.selectId = baseId;

    const trigger = document.createElement('button');
    trigger.type = 'button';
    trigger.className = 'hf-select-trigger';
    trigger.setAttribute('role', 'combobox');
    trigger.setAttribute('aria-haspopup', 'listbox');
    trigger.setAttribute('aria-expanded', 'false');
    trigger.setAttribute('aria-controls', listboxId);
    trigger.setAttribute('aria-autocomplete', 'none');

    const valueSpan = document.createElement('span');
    valueSpan.className = 'hf-select-value';
    trigger.appendChild(valueSpan);
    trigger.appendChild(createChevronSvg());

    const listbox = document.createElement('div');
    listbox.id = listboxId;
    listbox.className = `hf-select-listbox ${isCompact ? 'hf-select-listbox--compact' : ''}`;
    listbox.setAttribute('role', 'listbox');
    listbox.hidden = true;

    const ariaLabel = selectEl.getAttribute('aria-label');
    if (ariaLabel) {
      trigger.setAttribute('aria-label', ariaLabel);
      listbox.setAttribute('aria-label', ariaLabel);
    }

    const associatedLabel = findLabelForSelect(selectEl);
    if (associatedLabel && !ariaLabel) {
      if (!associatedLabel.id) {
        associatedLabel.id = `${baseId}-label`;
      }
      trigger.setAttribute('aria-labelledby', associatedLabel.id);
      listbox.setAttribute('aria-labelledby', associatedLabel.id);
    }

    const parent = selectEl.parentNode;
    if (!parent) continue;
    parent.insertBefore(wrapper, selectEl);
    wrapper.appendChild(selectEl);
    wrapper.appendChild(trigger);
    wrapper.appendChild(listbox);

    selectEl.classList.add('hf-select-native');
    selectEl.setAttribute('tabindex', '-1');
    selectEl.setAttribute('aria-hidden', 'true');

    let optionNodes = [];
    let highlightedIndex = -1;
    let typeaheadBuffer = '';
    let typeaheadTimer = null;
    const listeners = [];

    function on(target, type, handler, opts) {
      target.addEventListener(type, handler, opts);
      listeners.push(() => target.removeEventListener(type, handler, opts));
    }

    function setHighlighted(index, { scroll = true } = {}) {
      if (optionNodes.length === 0) {
        highlightedIndex = -1;
        trigger.removeAttribute('aria-activedescendant');
        return;
      }
      const clamped = Math.max(0, Math.min(optionNodes.length - 1, index));
      highlightedIndex = clamped;
      for (let i = 0; i < optionNodes.length; i += 1) {
        optionNodes[i].classList.toggle('is-highlighted', i === clamped);
      }
      const activeNode = optionNodes[clamped];
      if (activeNode) {
        trigger.setAttribute('aria-activedescendant', activeNode.id);
        if (scroll && typeof activeNode.scrollIntoView === 'function') {
          activeNode.scrollIntoView({ block: 'nearest' });
        }
      }
    }

    function moveHighlight(step) {
      if (optionNodes.length === 0) return;
      let next = highlightedIndex;
      for (let tries = 0; tries < optionNodes.length; tries += 1) {
        next = (next + step + optionNodes.length) % optionNodes.length;
        if (optionNodes[next].dataset.disabled !== 'true') {
          setHighlighted(next);
          return;
        }
      }
    }

    function findFirstEnabledIndex() {
      return optionNodes.findIndex((node) => node.dataset.disabled !== 'true');
    }

    function findLastEnabledIndex() {
      for (let i = optionNodes.length - 1; i >= 0; i -= 1) {
        if (optionNodes[i].dataset.disabled !== 'true') return i;
      }
      return -1;
    }

    let isSyncing = false;

    function setAttrIfChanged(el, name, value) {
      if (!el || typeof el.setAttribute !== 'function') return;
      const next = String(value);
      if (typeof el.getAttribute === 'function' && el.getAttribute(name) === next) return;
      el.setAttribute(name, next);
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
      if (typeof el.classList.contains === 'function' && el.classList.contains(className) === next) return;
      el.classList.toggle(className, next);
    }

    function createOptionNode(index) {
      const optEl = document.createElement('div');
      optEl.id = `${listboxId}-opt-${index}`;
      optEl.className = 'hf-select-option';
      optEl.setAttribute('role', 'option');
      const labelSpan = document.createElement('span');
      labelSpan.className = 'hf-select-option-label';
      optEl.appendChild(labelSpan);
      optEl.appendChild(createCheckSvg());
      return optEl;
    }

    function rebuildOptions() {
      const visibleOptions = getVisibleOptions(selectEl);
      const isMixed = selectEl.classList.contains('is-mixed');
      const currentValue = selectEl.value;
      const nextCount = visibleOptions.length;

      // Shrink excess option nodes in place without tearing down unchanged DOM
      while (optionNodes.length > nextCount) {
        const removed = optionNodes.pop();
        if (typeof removed.remove === 'function') {
          removed.remove();
        } else if (typeof listbox.removeChild === 'function') {
          listbox.removeChild(removed);
        }
      }

      for (let i = 0; i < nextCount; i += 1) {
        const opt = visibleOptions[i];
        let optEl = optionNodes[i];
        if (!optEl) {
          optEl = createOptionNode(i);
          listbox.appendChild(optEl);
          optionNodes.push(optEl);
        }

        const optId = `${listboxId}-opt-${i}`;
        if (optEl.id !== optId) optEl.id = optId;

        const isOptDisabled = Boolean(opt.disabled);
        const disabledStr = String(isOptDisabled);
        if (optEl.dataset.value !== opt.value) {
          optEl.dataset.value = opt.value;
        }
        if (optEl.dataset.disabled !== disabledStr) {
          optEl.dataset.disabled = disabledStr;
        }

        const isSelected = currentValue === opt.value && !isMixed;
        setAttrIfChanged(optEl, 'aria-selected', isSelected);
        if (isOptDisabled) {
          setAttrIfChanged(optEl, 'aria-disabled', 'true');
        } else if (typeof optEl.removeAttribute === 'function' && optEl.getAttribute?.('aria-disabled') !== null) {
          optEl.removeAttribute('aria-disabled');
        }
        toggleClassIfChanged(optEl, 'is-disabled', isOptDisabled);
        toggleClassIfChanged(optEl, 'is-selected', isSelected);

        const labelSpan = optEl.children?.[0] || optEl.querySelector?.('.hf-select-option-label');
        if (labelSpan) {
          setTextIfChanged(labelSpan, opt.textContent);
        }
      }
    }

    function sync() {
      if (isSyncing) return;
      isSyncing = true;
      try {
        const isDisabled = Boolean(selectEl.disabled);
        const isMixed = selectEl.classList.contains('is-mixed');
        const isIncompatible = selectEl.classList.contains('is-incompatible');

        if (trigger.disabled !== isDisabled) trigger.disabled = isDisabled;
        setAttrIfChanged(trigger, 'aria-disabled', isDisabled);
        toggleClassIfChanged(wrapper, 'is-disabled', isDisabled);
        toggleClassIfChanged(wrapper, 'is-mixed', isMixed);
        toggleClassIfChanged(wrapper, 'is-incompatible', isIncompatible);

        const selectedOpt = Array.from(selectEl.options || []).find((opt) => opt.value === selectEl.value);
        let nextLabel;
        if (isIncompatible) {
          nextLabel = '—';
        } else if (isMixed) {
          nextLabel = 'Mixed';
        } else if (selectedOpt) {
          nextLabel = selectedOpt.textContent;
        } else {
          nextLabel = 'Select...';
        }
        setTextIfChanged(valueSpan, nextLabel);

        rebuildOptions();
      } finally {
        isSyncing = false;
      }
    }

    function reposition() {
      if (listbox.hidden) return;
      const fallbackMin = selectEl.classList.contains('export-select-native') ? 96 : 120;
      positionFloatingOverlay(trigger, listbox, {
        align: 'start',
        matchWidth: true,
        minWidth: Math.max(fallbackMin, trigger.getBoundingClientRect?.().width || fallbackMin),
        maxAllowedHeight: 260,
      });
    }

    function close({ restoreFocus = false } = {}) {
      const wasOpen = !listbox.hidden;
      listbox.hidden = true;
      listbox.style.left = '';
      listbox.style.top = '';
      listbox.style.width = '';
      listbox.style.maxHeight = '';
      delete listbox.dataset.placement;
      trigger.setAttribute('aria-expanded', 'false');
      trigger.removeAttribute('aria-activedescendant');
      wrapper.classList.remove('is-open');
      highlightedIndex = -1;
      if (activeOverlay && activeOverlay.root === wrapper) {
        activeOverlay = null;
      }
      if (wasOpen && restoreFocus) {
        trigger.focus();
      }
    }

    function open() {
      if (selectEl.disabled) return;
      closeActiveOverlay({ restoreFocus: false });
      emitOverlayCloseAll(bus);
      sync();

      listbox.hidden = false;
      trigger.setAttribute('aria-expanded', 'true');
      wrapper.classList.add('is-open');
      reposition();

      activeOverlay = {
        kind: 'select',
        id: baseId,
        root: wrapper,
        trigger,
        overlay: listbox,
        close,
        reposition,
      };

      const selectedIdx = optionNodes.findIndex(
        (node) => node.dataset.value === selectEl.value && node.dataset.disabled !== 'true',
      );
      if (selectedIdx >= 0) {
        setHighlighted(selectedIdx);
      } else {
        const firstIdx = findFirstEnabledIndex();
        if (firstIdx >= 0) setHighlighted(firstIdx);
      }
    }

    function selectByNode(optEl) {
      if (!optEl || optEl.dataset.disabled === 'true') return;
      const nextValue = optEl.dataset.value ?? '';
      const changed = selectEl.value !== nextValue || selectEl.classList.contains('is-mixed');
      selectEl.value = nextValue;
      sync();
      close({ restoreFocus: true });

      if (changed) {
        selectEl.dispatchEvent(new Event('input', { bubbles: true }));
        selectEl.dispatchEvent(new Event('change', { bubbles: true }));
      }
    }

    function handleTypeahead(key) {
      if (key.length !== 1 || /\s/.test(key)) return false;
      typeaheadBuffer += key.toLowerCase();
      if (typeaheadTimer) clearTimeout(typeaheadTimer);
      typeaheadTimer = setTimeout(() => {
        typeaheadBuffer = '';
      }, 500);
      const matchIdx = optionNodes.findIndex(
        (node) => node.dataset.disabled !== 'true' && (node.textContent || '').trim().toLowerCase().startsWith(typeaheadBuffer),
      );
      if (matchIdx >= 0) {
        if (listbox.hidden) open();
        setHighlighted(matchIdx);
        return true;
      }
      return false;
    }

    on(trigger, 'click', (event) => {
      event.preventDefault();
      event.stopPropagation();
      if (selectEl.disabled) return;
      if (!listbox.hidden) {
        close({ restoreFocus: false });
      } else {
        open();
      }
    });

    on(trigger, 'keydown', (event) => {
      if (selectEl.disabled) return;
      if (listbox.hidden) {
        if (event.key === 'ArrowDown' || event.key === 'ArrowUp' || event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          open();
          return;
        }
        handleTypeahead(event.key);
        return;
      }

      if (event.key === 'ArrowDown') {
        event.preventDefault();
        moveHighlight(1);
      } else if (event.key === 'ArrowUp') {
        event.preventDefault();
        moveHighlight(-1);
      } else if (event.key === 'Home') {
        event.preventDefault();
        const firstIdx = findFirstEnabledIndex();
        if (firstIdx >= 0) setHighlighted(firstIdx);
      } else if (event.key === 'End') {
        event.preventDefault();
        const lastIdx = findLastEnabledIndex();
        if (lastIdx >= 0) setHighlighted(lastIdx);
      } else if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        if (highlightedIndex >= 0 && optionNodes[highlightedIndex]) {
          selectByNode(optionNodes[highlightedIndex]);
        }
      } else if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        close({ restoreFocus: true });
      } else if (event.key === 'Tab') {
        close({ restoreFocus: false });
      } else {
        handleTypeahead(event.key);
      }
    });

    on(listbox, 'mousemove', (event) => {
      const optEl = event.target.closest('[role="option"]');
      if (!optEl || optEl.dataset.disabled === 'true') return;
      const idx = optionNodes.indexOf(optEl);
      if (idx >= 0 && idx !== highlightedIndex) {
        setHighlighted(idx, { scroll: false });
      }
    });

    on(listbox, 'mousedown', (event) => {
      // Prevent blur flicker before click selection executes.
      event.preventDefault();
    });

    on(listbox, 'click', (event) => {
      const optEl = event.target.closest('[role="option"]');
      if (!optEl) return;
      event.stopPropagation();
      selectByNode(optEl);
    });

    on(selectEl, 'change', () => sync());
    on(selectEl, 'focus', () => {
      if (!selectEl.disabled && listbox.hidden) {
        trigger.focus();
      }
    });

    if (associatedLabel) {
      on(associatedLabel, 'click', (event) => {
        if (selectEl.disabled) return;
        event.preventDefault();
        trigger.focus();
      });
    }

    let observer = null;
    if (typeof MutationObserver !== 'undefined') {
      observer = new MutationObserver(() => {
        if (!isSyncing) sync();
      });
      observer.observe(selectEl, {
        attributes: true,
        attributeFilter: ['disabled', 'class'],
        childList: true,
        subtree: true,
      });
    }

    const ctrl = {
      selectEl,
      wrapper,
      trigger,
      listbox,
      sync,
      close,
      destroy() {
        close({ restoreFocus: false });
        if (typeaheadTimer) clearTimeout(typeaheadTimer);
        observer?.disconnect();
        for (const off of listeners) off();
        selectEl.classList.remove('hf-select-native');
        selectEl.removeAttribute('tabindex');
        selectEl.removeAttribute('aria-hidden');
        delete selectEl.dataset.customSelectInitialized;
        if (wrapper.parentNode) {
          wrapper.parentNode.insertBefore(selectEl, wrapper);
          wrapper.parentNode.removeChild(wrapper);
        }
        selectRegistry.delete(selectEl);
      },
    };

    selectRegistry.set(selectEl, ctrl);
    sync();
  }

  return {
    closeAll({ restoreFocus = false } = {}) {
      for (const selectEl of managedSelects) {
        selectRegistry.get(selectEl)?.close({ restoreFocus });
      }
    },
    syncAll() {
      for (const selectEl of managedSelects) {
        selectRegistry.get(selectEl)?.sync();
      }
    },
    destroy() {
      for (const selectEl of managedSelects) {
        selectRegistry.get(selectEl)?.destroy();
      }
      maybeDetachGlobalListeners();
    },
  };
}

/* =========================================================
   Reusable Custom Dropdown (No Native <select> Element)
   ========================================================= */
export function setCustomDropdownValue(rootEl, nextValue, { emitChange = false } = {}) {
  if (!rootEl) return false;
  const ctrl = customDropdownRegistry.get(rootEl);
  if (ctrl) {
    return ctrl.setValue(nextValue, { emitChange });
  }
  const valueStr = String(nextValue ?? '');
  const options = Array.from(rootEl.querySelectorAll('[role="option"]'));
  const matched = options.find((opt) => (opt.dataset?.value ?? '') === valueStr && opt.dataset?.disabled !== 'true');
  if (!matched) return false;
  rootEl.dataset.value = valueStr;
  const valueSpan = rootEl.querySelector('[data-custom-dropdown-value]');
  if (valueSpan) {
    const labelSpan = matched.querySelector('.hf-select-option-label');
    valueSpan.textContent = (labelSpan?.textContent ?? matched.textContent ?? '').trim();
  }
  for (const opt of options) {
    const isSel = opt === matched;
    opt.classList?.toggle('is-selected', isSel);
    opt.setAttribute?.('aria-selected', String(isSel));
  }
  return true;
}

export function initCustomDropdowns({ root = null, bus = null } = {}) {
  if (!hasDom()) {
    return { closeAll: () => {}, destroy: () => {} };
  }

  const scope = root || document;
  registerBus(bus);
  ensureGlobalListeners();

  for (const [existingRoot, existingCtrl] of Array.from(customDropdownRegistry.entries())) {
    if ('isConnected' in existingRoot && existingRoot.isConnected === false) {
      existingCtrl.destroy();
    }
  }

  const nodes = scope.querySelectorAll('[data-component="custom-dropdown"]');
  const managedRoots = [];

  for (const dropdownEl of nodes) {
    managedRoots.push(dropdownEl);
    if (customDropdownRegistry.has(dropdownEl)) {
      customDropdownRegistry.get(dropdownEl).sync();
      continue;
    }
    if (dropdownEl.dataset.initialized === 'true') continue;

    const trigger = dropdownEl.querySelector('[data-custom-dropdown-trigger]');
    const valueSpan = dropdownEl.querySelector('[data-custom-dropdown-value]');
    const listbox = dropdownEl.querySelector('[data-custom-dropdown-listbox]');
    if (!trigger || !listbox) continue;

    dropdownEl.dataset.initialized = 'true';
    autoSelectIdCounter += 1;
    const baseId = dropdownEl.id || dropdownEl.dataset.dropdownKey || `hf-custom-dd-${autoSelectIdCounter}`;

    let highlightedIndex = -1;
    let typeaheadBuffer = '';
    let typeaheadTimer = null;
    const listeners = [];

    function on(target, type, handler, opts) {
      target.addEventListener(type, handler, opts);
      listeners.push(() => target.removeEventListener(type, handler, opts));
    }

    function getOptionNodes() {
      return Array.from(listbox.querySelectorAll('[role="option"]'));
    }

    function getOptionLabel(optEl) {
      const labelSpan = optEl?.querySelector?.('.hf-select-option-label');
      return (labelSpan?.textContent ?? optEl?.textContent ?? '').trim();
    }

    function getCurrentValue() {
      return dropdownEl.dataset.value ?? '';
    }

    function sync() {
      const optionNodes = getOptionNodes();
      const currentValue = getCurrentValue();
      let selectedOpt = optionNodes.find((opt) => (opt.dataset?.value ?? '') === currentValue);
      if (!selectedOpt && optionNodes.length > 0) {
        selectedOpt = optionNodes[0];
        dropdownEl.dataset.value = selectedOpt.dataset?.value ?? '';
      }

      const activeVal = dropdownEl.dataset.value ?? '';
      for (const opt of optionNodes) {
        const isDisabled = opt.dataset?.disabled === 'true' || opt.getAttribute?.('aria-disabled') === 'true';
        const isSelected = !isDisabled && (opt.dataset?.value ?? '') === activeVal;
        opt.classList.toggle('is-disabled', isDisabled);
        opt.classList.toggle('is-selected', isSelected);
        opt.setAttribute('aria-selected', String(isSelected));
      }

      if (valueSpan && selectedOpt) {
        const nextText = getOptionLabel(selectedOpt);
        if (valueSpan.textContent !== nextText) {
          valueSpan.textContent = nextText;
        }
      }
    }

    function setHighlighted(index, { scroll = true } = {}) {
      const optionNodes = getOptionNodes();
      if (optionNodes.length === 0) {
        highlightedIndex = -1;
        trigger.removeAttribute('aria-activedescendant');
        return;
      }
      const clamped = Math.max(0, Math.min(optionNodes.length - 1, index));
      highlightedIndex = clamped;
      for (let i = 0; i < optionNodes.length; i += 1) {
        optionNodes[i].classList.toggle('is-highlighted', i === clamped);
      }
      const activeNode = optionNodes[clamped];
      if (activeNode) {
        if (activeNode.id) {
          trigger.setAttribute('aria-activedescendant', activeNode.id);
        }
        if (scroll && typeof activeNode.scrollIntoView === 'function') {
          activeNode.scrollIntoView({ block: 'nearest' });
        }
      }
    }

    function findFirstEnabledIndex() {
      return getOptionNodes().findIndex((node) => node.dataset?.disabled !== 'true');
    }

    function findLastEnabledIndex() {
      const optionNodes = getOptionNodes();
      for (let i = optionNodes.length - 1; i >= 0; i -= 1) {
        if (optionNodes[i].dataset?.disabled !== 'true') return i;
      }
      return -1;
    }

    function moveHighlight(step) {
      const optionNodes = getOptionNodes();
      if (optionNodes.length === 0) return;
      let next = highlightedIndex;
      for (let tries = 0; tries < optionNodes.length; tries += 1) {
        next = (next + step + optionNodes.length) % optionNodes.length;
        if (optionNodes[next].dataset?.disabled !== 'true') {
          setHighlighted(next);
          return;
        }
      }
    }

    function reposition() {
      if (listbox.hidden) return;
      positionFloatingOverlay(trigger, listbox, {
        align: 'start',
        matchWidth: true,
        minWidth: Math.max(132, trigger.getBoundingClientRect?.().width || 132),
        maxAllowedHeight: 260,
      });
    }

    function close({ restoreFocus = false } = {}) {
      const wasOpen = !listbox.hidden;
      listbox.hidden = true;
      listbox.style.left = '';
      listbox.style.top = '';
      listbox.style.width = '';
      listbox.style.maxHeight = '';
      delete listbox.dataset.placement;
      trigger.setAttribute('aria-expanded', 'false');
      trigger.removeAttribute('aria-activedescendant');
      dropdownEl.classList.remove('is-open');
      highlightedIndex = -1;
      for (const opt of getOptionNodes()) {
        opt.classList.remove('is-highlighted');
      }
      if (activeOverlay && activeOverlay.root === dropdownEl) {
        activeOverlay = null;
      }
      if (wasOpen && restoreFocus) {
        trigger.focus?.();
      }
    }

    function open() {
      if (trigger.disabled) return;
      closeActiveOverlay({ restoreFocus: false });
      emitOverlayCloseAll(bus);
      sync();

      listbox.hidden = false;
      trigger.setAttribute('aria-expanded', 'true');
      dropdownEl.classList.add('is-open');
      reposition();

      activeOverlay = {
        kind: 'custom-dropdown',
        id: baseId,
        root: dropdownEl,
        trigger,
        overlay: listbox,
        close,
        reposition,
      };

      const optionNodes = getOptionNodes();
      const currentValue = getCurrentValue();
      const selectedIdx = optionNodes.findIndex(
        (node) => (node.dataset?.value ?? '') === currentValue && node.dataset?.disabled !== 'true',
      );
      if (selectedIdx >= 0) {
        setHighlighted(selectedIdx);
      } else {
        const firstIdx = findFirstEnabledIndex();
        if (firstIdx >= 0) setHighlighted(firstIdx);
      }
    }

    function dispatchChangeEvent(value, label) {
      if (typeof dropdownEl.dispatchEvent !== 'function') return;
      const evt = typeof CustomEvent === 'function'
        ? new CustomEvent('change', { bubbles: true, detail: { value, label } })
        : { type: 'change', bubbles: true, detail: { value, label } };
      dropdownEl.dispatchEvent(evt);
    }

    function setValue(nextValue, { emitChange = false } = {}) {
      const valueStr = String(nextValue ?? '');
      const optionNodes = getOptionNodes();
      const matched = optionNodes.find(
        (opt) => (opt.dataset?.value ?? '') === valueStr && opt.dataset?.disabled !== 'true',
      );
      if (!matched) return false;
      const prevValue = getCurrentValue();
      dropdownEl.dataset.value = valueStr;
      sync();
      if (emitChange && prevValue !== valueStr) {
        dispatchChangeEvent(valueStr, getOptionLabel(matched));
      }
      return true;
    }

    function selectByNode(optEl) {
      if (!optEl || optEl.dataset?.disabled === 'true') return;
      const nextValue = optEl.dataset?.value ?? '';
      const changed = getCurrentValue() !== nextValue;
      dropdownEl.dataset.value = nextValue;
      sync();
      close({ restoreFocus: true });
      if (changed) {
        dispatchChangeEvent(nextValue, getOptionLabel(optEl));
      }
    }

    function handleTypeahead(key) {
      if (typeof key !== 'string' || key.length !== 1 || /\s/.test(key)) return false;
      typeaheadBuffer += key.toLowerCase();
      if (typeaheadTimer) clearTimeout(typeaheadTimer);
      typeaheadTimer = setTimeout(() => {
        typeaheadBuffer = '';
      }, 500);
      const optionNodes = getOptionNodes();
      const matchIdx = optionNodes.findIndex(
        (node) => node.dataset?.disabled !== 'true' && getOptionLabel(node).toLowerCase().startsWith(typeaheadBuffer),
      );
      if (matchIdx >= 0) {
        if (listbox.hidden) open();
        setHighlighted(matchIdx);
        return true;
      }
      return false;
    }

    on(trigger, 'click', (event) => {
      event.preventDefault();
      event.stopPropagation();
      if (trigger.disabled) return;
      if (!listbox.hidden) {
        close({ restoreFocus: false });
      } else {
        open();
      }
    });

    on(trigger, 'keydown', (event) => {
      if (trigger.disabled) return;
      if (listbox.hidden) {
        if (event.key === 'ArrowDown' || event.key === 'ArrowUp' || event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          open();
          return;
        }
        handleTypeahead(event.key);
        return;
      }

      const optionNodes = getOptionNodes();
      if (event.key === 'ArrowDown') {
        event.preventDefault();
        moveHighlight(1);
      } else if (event.key === 'ArrowUp') {
        event.preventDefault();
        moveHighlight(-1);
      } else if (event.key === 'Home') {
        event.preventDefault();
        const firstIdx = findFirstEnabledIndex();
        if (firstIdx >= 0) setHighlighted(firstIdx);
      } else if (event.key === 'End') {
        event.preventDefault();
        const lastIdx = findLastEnabledIndex();
        if (lastIdx >= 0) setHighlighted(lastIdx);
      } else if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        if (highlightedIndex >= 0 && optionNodes[highlightedIndex]) {
          selectByNode(optionNodes[highlightedIndex]);
        }
      } else if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        close({ restoreFocus: true });
      } else if (event.key === 'Tab') {
        close({ restoreFocus: false });
      } else {
        handleTypeahead(event.key);
      }
    });

    on(listbox, 'mousemove', (event) => {
      const optEl = event.target.closest?.('[role="option"]');
      if (!optEl || optEl.dataset?.disabled === 'true') return;
      const idx = getOptionNodes().indexOf(optEl);
      if (idx >= 0 && idx !== highlightedIndex) {
        setHighlighted(idx, { scroll: false });
      }
    });

    on(listbox, 'mousedown', (event) => {
      event.preventDefault();
    });

    on(listbox, 'click', (event) => {
      const optEl = event.target.closest?.('[role="option"]');
      if (!optEl) return;
      event.stopPropagation();
      selectByNode(optEl);
    });

    const triggerId = trigger.id;
    if (triggerId) {
      const assocLabel = document.querySelector(`label[for="${triggerId}"]`);
      if (assocLabel) {
        on(assocLabel, 'click', (event) => {
          if (trigger.disabled) return;
          event.preventDefault();
          trigger.focus?.();
        });
      }
    }

    const ctrl = {
      root: dropdownEl,
      trigger,
      listbox,
      getValue: getCurrentValue,
      setValue,
      sync,
      open,
      close,
      destroy() {
        close({ restoreFocus: false });
        if (typeaheadTimer) clearTimeout(typeaheadTimer);
        for (const off of listeners) off();
        delete dropdownEl.dataset.initialized;
        customDropdownRegistry.delete(dropdownEl);
      },
    };

    customDropdownRegistry.set(dropdownEl, ctrl);
    sync();
  }

  return {
    closeAll({ restoreFocus = false } = {}) {
      for (const dropdownEl of managedRoots) {
        customDropdownRegistry.get(dropdownEl)?.close({ restoreFocus });
      }
    },
    destroy() {
      for (const dropdownEl of managedRoots) {
        customDropdownRegistry.get(dropdownEl)?.destroy();
      }
      maybeDetachGlobalListeners();
    },
  };
}
